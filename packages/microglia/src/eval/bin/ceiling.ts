/**
 * R299: price the in-fold ceiling, and ask whether a gate that cannot see an outcome does as well.
 *
 * Reads two committed records and the store R298 exported, calls no model, and writes one artefact. Every
 * number in `experiments/r299/ceiling.json` comes from `eval/ceiling.ts`, which the unit tests fix; this file
 * only decides which population is which and in what order the grid is swept.
 *
 * The populations are not the same size and the artefact says so:
 *
 *  - **baseline** is every case of the fold that was served a pack (1,534 dev, 7,000 train). This is the
 *    number that answers "does the memory layer earn anything today", and it is the only reading in this
 *    record that has no selection in it at all.
 *  - **store** is the cases the R298 write path actually covered, which on train is the stride-5 sample. The
 *    stability reading needs the store, so it is reported on the smaller population and the two counts sit
 *    beside each other.
 *
 * Cost: zero model calls.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { queryCoverage } from '../../protocol/similarity.js';
import {
  thresholdGateOf,
  signStabilityOf,
  sweepOf,
  strataOf,
  transferThreshold,
  type Citation,
  type GateCase,
  type ItemRecord,
} from '../ceiling.js';
import { repoRoot } from './lib.js';

const REPO = repoRoot('.');
const RESULTS = join(REPO, 'eval', 'results');
const STORE = join(RESULTS, 'r298-identity.json');
const OUT = join(REPO, 'experiments', 'r299', 'ceiling.json');

/** The share of the corpus a gate has to keep before it is a product rather than a refusal. */
const MIN_KEPT_SHARE = 0.1;

const COVERAGE_GRID = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3] as const;
const TOKEN_GRID = [0, 6, 8, 10, 12, 14, 16] as const;

type CaseRow = {
  readonly id: string;
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
  readonly question: string;
  readonly injected?: readonly string[];
  readonly difficulty?: string;
  readonly coverage?: number;
};

type Record_ = { readonly per_case: readonly CaseRow[] };

/**
 * How much the store has to say, and whether what it says names anything.
 *
 * The write path's output is counted here rather than inferred from the item table, because the two answer
 * different questions: 186 items is a store size, and 68 distinct sentences is a *supply*. A claim that names
 * a column can be matched against a question that mentions it; a claim that names nothing can only be matched
 * on the words every question shares, which is why "generic advice reused 44 times" and "no-op" are the same
 * finding seen from two sides.
 */
const REFERENT = /`[^`]+`|"[^"]+"|\b[a-z]{2,}_[a-z_]{2,}\b/;

function supplyOf(rows: readonly CaseRow[]): {
  cases: number;
  injections: number;
  statements: number;
  injectionsPerStatement: number;
  namingReferent: number;
  namingReferentShare: number;
} {
  const statements = new Set<string>();
  let injections = 0;
  for (const row of rows) {
    for (const text of row.injected ?? []) {
      if (text.trim().length === 0) continue;
      statements.add(text);
      injections += 1;
    }
  }
  const named = [...statements].filter((text) => REFERENT.test(text)).length;
  return {
    cases: rows.length,
    injections,
    statements: statements.size,
    // Rounded at six places: the artefact is compared byte for byte by the gate, and a float that depends on
    // the order of a division is a diff nobody can read.
    injectionsPerStatement: Number((injections / statements.size).toFixed(6)),
    namingReferent: named,
    namingReferentShare: Number((named / statements.size).toFixed(6)),
  };
}

function casesWithPack(fold: string): readonly CaseRow[] {
  const document = JSON.parse(readFileSync(join(RESULTS, `poc-sota-bird-${fold}.json`), 'utf8')) as Record_;
  return document.per_case.filter((entry) => (entry.injected ?? []).length > 0);
}

const tokensOf = (question: string): number => question.split(/\s+/).filter((word) => word.length > 0).length;

function gateCaseOf(entry: CaseRow): GateCase {
  const items = entry.injected ?? [];
  const covs = items.map((text) => queryCoverage(entry.question, text));
  return {
    id: entry.id,
    correct: entry.correct,
    withoutMemoryCorrect: entry.withoutMemoryCorrect,
    // The record's own `coverage` is the maximum; it is used when present so this reading and R28's strata
    // describe the same quantity rather than two implementations of it.
    coverageMax: entry.coverage ?? (covs.length === 0 ? 0 : Math.max(...covs)),
    coverageMin: covs.length === 0 ? 0 : Math.min(...covs),
    tokens: tokensOf(entry.question),
    difficulty: entry.difficulty === undefined || entry.difficulty === '' ? 'unstated' : entry.difficulty,
  };
}

function baselineOf(cases: readonly GateCase[]): {
  helped: number;
  harmed: number;
  deltaPp: number;
  deltaOfCorpusPp: number;
  minDetectablePp: number;
} {
  // The whole fold is the "gate that keeps everything", so it is read through the same function as every
  // other gate: one definition of the paired difference in this artefact.
  const reading = thresholdGateOf(cases, Number.NEGATIVE_INFINITY, () => 0);
  return {
    helped: reading.helped,
    harmed: reading.harmed,
    deltaPp: reading.deltaPp,
    deltaOfCorpusPp: reading.deltaOfCorpusPp,
    minDetectablePp: reading.minDetectablePp,
  };
}

type ExportedItem = {
  readonly id: string;
  readonly caseIds: readonly string[];
};

function itemsOf(fold: string, arm: string): readonly ItemRecord[] {
  const store = JSON.parse(readFileSync(STORE, 'utf8')) as {
    folds: Record<string, { arms: Record<string, { store: readonly ExportedItem[] }> }>;
  };
  const exported = store.folds[fold]?.arms[arm]?.store ?? [];
  const outcomes = new Map(
    casesWithPack(fold).map((entry) => [
      entry.id,
      {
        helped: entry.correct && !entry.withoutMemoryCorrect,
        harmed: entry.withoutMemoryCorrect && !entry.correct,
      },
    ]),
  );
  return exported.map((item) => ({
    id: item.id,
    citations: item.caseIds
      .filter((caseId) => outcomes.has(caseId))
      .map((caseId) => {
        const outcome = outcomes.get(caseId) as { helped: boolean; harmed: boolean };
        return { caseId, helped: outcome.helped, harmed: outcome.harmed } satisfies Citation;
      }),
  }));
}

const arms = ['statement', 'family', 'family_shape_only'] as const;

function main(): void {
  const folds: Record<string, unknown> = {};
  const gateCases: Record<string, readonly GateCase[]> = {};
  const strata: Record<string, unknown> = {};

  for (const fold of ['dev', 'train'] as const) {
    const cases = casesWithPack(fold).map(gateCaseOf);
    gateCases[fold] = cases;

    const stability: Record<string, unknown> = {};
    for (const arm of arms) {
      const items = itemsOf(fold, arm);
      if (items.length === 0) continue;
      stability[arm] = {
        items: items.length,
        strict: signStabilityOf(items),
        loose: signStabilityOf(items, { strict: false }),
      };
    }

    folds[fold] = {
      cases: cases.length,
      supply: supplyOf(casesWithPack(fold)),
      baseline: baselineOf(cases),
      store: {
        cases: new Set(itemsOf(fold, 'family').flatMap((item) => item.citations.map((entry) => entry.caseId)))
          .size,
      },
      stability,
    };
    strata[fold] = strataOf(cases, (entry) => entry.difficulty);

    process.stderr.write(`${fold}: ${String(cases.length)} cases with a pack\n`);
  }

  const gates: Record<string, unknown> = {};
  const sweeps: Record<string, unknown> = {};
  const families = [
    { name: 'coverageMax', value: (entry: GateCase): number => entry.coverageMax, grid: COVERAGE_GRID },
    { name: 'coverageMin', value: (entry: GateCase): number => entry.coverageMin, grid: COVERAGE_GRID },
    // Short questions were the strongest dev separation the citation strata produced and the one that
    // reversed on train. It is in the grid because it was pre-registered there, not because it held.
    { name: 'questionTokens', value: (entry: GateCase): number => entry.tokens, grid: TOKEN_GRID },
  ];
  for (const family of families) {
    const transfer = transferThreshold(
      gateCases['dev'] ?? [],
      gateCases['train'] ?? [],
      [...family.grid],
      family.value,
      MIN_KEPT_SHARE,
    );
    const devSweep = sweepOf(gateCases['dev'] ?? [], [...family.grid], family.value);
    const trainSweep = sweepOf(gateCases['train'] ?? [], [...family.grid], family.value);
    // The best setting dev could have chosen *with hindsight* — no kept-share floor, no sign floor. If this
    // is not positive, no choice of threshold on this signal can be a product, and the transfer question is
    // answered before it is asked.
    const bestOnDev = devSweep.reduce(
      (best, reading) => (reading.deltaPp > best.deltaPp ? reading : best),
      devSweep[0] as (typeof devSweep)[number],
    );
    gates[family.name] = {
      grid: [...family.grid],
      minKeptShare: MIN_KEPT_SHARE,
      chosenThreshold: transfer.chosen === null ? null : transfer.chosen.threshold,
      dev: transfer.chosen,
      train: transfer.train,
      verdict: transfer.verdict,
      reading: transfer.reading,
      bestOnDev: { threshold: bestOnDev.threshold, saved: bestOnDev.deltaPp, kept: bestOnDev.kept },
      trainAtBestOnDev: trainSweep.find((reading) => reading.threshold === bestOnDev.threshold) ?? null,
    };
    sweeps[family.name] = { dev: devSweep, train: trainSweep };
    process.stderr.write(
      `${family.name}: ${transfer.verdict} (${transfer.reading})\n`,
    );
  }

  const report = {
    schema: 'microglia/r299/ceiling/1',
    note:
      'the in-fold ceiling of the R294/R297/R298 admission readings, and the ceiling of an outcome-blind ' +
      'read-time gate; both are recomputed from committed records with zero model calls',
    generator: 'packages/microglia/src/eval/bin/ceiling.ts',
    store: 'eval/results/r298-identity.json',
    sources: ['eval/results/poc-sota-bird-dev.json', 'eval/results/poc-sota-bird-train.json'],
    minKeptShare: MIN_KEPT_SHARE,
    folds,
    gates,
    sweeps,
    strata,
  };
  mkdirSync(join(REPO, 'experiments', 'r299'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${OUT}\n`);
}

main();

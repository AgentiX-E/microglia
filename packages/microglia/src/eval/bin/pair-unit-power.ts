/**
 * Pair-unit power command: the six committed folds, two cached arm pairs and the LongMemEval lane in,
 * one recomputable record of what the lane can and cannot resolve out.
 *
 *   pnpm eval:pair-unit-power -- --derive
 *   pnpm eval:pair-unit-power -- --record poc-pair-unit-power-r484 --write
 *   pnpm eval:pair-unit-power -- --check --record poc-pair-unit-power-r484
 *
 * `--derive` reads the committed pair artefacts for `comparison.paired`, `foldSplit.evaluated`,
 * `metrics.k` and the gained/lost counts, the per-task rows of the two cached arm pairs (r152,
 * r152c — `.cache` is not committed, so the fixture embeds them), R481's pooled counts and
 * LongMemEval's committed cortex-gain pair. `--check` rebuilds the record from the fixture bytes,
 * refuses a drifted record, and re-hashes every fold record the fixture names.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  PAIR_UNIT_POWER_SCHEMA,
  buildPairUnitPower,
  checkPairUnitPower,
  pairUnitPowerLines,
  type DesignRow,
  type PairUnitInput,
  type RepeatFold,
  type RepeatTask,
  type UnitFold,
} from '../pair-unit-power.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_PAIRUNIT_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_PAIRUNIT_FIXTURE'] ?? repoRoot('eval/fixtures/pair-unit-power.json');
const FIXTURE_REL = 'eval/fixtures/pair-unit-power.json';
const RECORD_NAME = 'poc-pair-unit-power-r484';
const POWER_RECORD = repoRoot('eval/results/poc-read-gate-power-r481.json');
const GAIN_RECORD = repoRoot('eval/results/history/cortex-gain-r428.json');

/** The folds this round audits, in the order R480-R483 already read them. */
const FOLD_FILES = [
  'poc-l4-pair-official',
  'poc-l4-pair-r152',
  'poc-l4-pair-r152c',
  'poc-l4-pair-r198',
  'poc-l4-pair-swapped',
  'poc-l4-pair',
] as const;

/** The two arm pairs whose per-task rows are cached locally (`.cache` is gitignored). */
const REPEAT_TAGS = ['r152', 'r152c'] as const;

const ASSUMPTIONS = {
  discordance: 0.2131,
  perTrajectoryUsd: 0.00558,
  cnyPerUsd: 7.2,
  replications: 4000,
  seed: 484,
} as const;

const DESIGNS: readonly DesignRow[] = [
  {
    id: 'official-40x1',
    label: 'official split, one trial — the configuration every committed fold ran',
    tasks: 40,
    trials: 1,
    rho: 0,
  },
  {
    id: 'official-40x6',
    label: 'official split, six trials on the same 40 tasks',
    tasks: 40,
    trials: 6,
    rho: 0.2,
  },
  {
    id: 'crossfit-114x1',
    label: 'cross-fit over both official halves, one trial each',
    tasks: 114,
    trials: 1,
    rho: 0,
  },
  {
    id: 'crossfit-114x6',
    label: 'the R483 planned design: cross-fit over 114 tasks, six trials, rho 0',
    tasks: 114,
    trials: 6,
    rho: 0,
  },
  {
    id: 'crossfit-114x6-rho02',
    label: 'the same design at within-task correlation 0.2',
    tasks: 114,
    trials: 6,
    rho: 0.2,
  },
  {
    id: 'crossfit-114x6-rho03',
    label: 'the same design at within-task correlation 0.3',
    tasks: 114,
    trials: 6,
    rho: 0.3,
  },
];

/** Which fold of the LongMemEval cortex-gain record the lane discordance is read from. */
const LANE_PAIR = { from: 'r391', to: 'r395' } as const;

type PairArtefact = {
  readonly id?: string;
  readonly comparison: {
    readonly paired: number;
    readonly gained: number;
    readonly lost: number;
    readonly deltaPp: number;
  };
  readonly foldSplit?: { readonly evaluated?: readonly string[] };
  readonly first: { readonly k?: number };
  readonly second: { readonly k?: number };
};

type ArmArtefact = {
  readonly per_task: readonly { readonly id: string; readonly passed_all: boolean }[];
};

type GainRecord = {
  readonly arms: Readonly<Record<string, { readonly total: number }>>;
  readonly pairs: readonly {
    readonly from: string;
    readonly to: string;
    readonly paired: number;
    readonly gains: number;
    readonly losses: number;
  }[];
};

function fail(message: string): never {
  process.stderr.write(`[pair-unit-power] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function foldOf(id: string): UnitFold {
  const rel = `eval/results/${id}.json`;
  const text = readText(join(repoRoot('.'), rel), `fold record ${id}`);
  const artefact = parseJson(text, `fold record ${id}`) as PairArtefact;
  const k = artefact.first.k ?? artefact.second.k ?? null;
  return {
    id,
    record: rel,
    recordSha256: sha256(text),
    paired: artefact.comparison.paired,
    evaluated: artefact.foldSplit?.evaluated ?? [],
    k,
    gained: artefact.comparison.gained,
    lost: artefact.comparison.lost,
    deltaPp: artefact.comparison.deltaPp,
  };
}

type RepeatSource = {
  readonly fold: RepeatFold;
  readonly provenance: readonly { readonly path: string; readonly sha256: string }[];
};

function repeatFoldOf(tag: string): RepeatSource {
  const memoryPath = `.cache/${tag}-arms/memory.json`;
  const referencePath = `.cache/${tag}-arms/reference.json`;
  const memoryText = readText(join(repoRoot('.'), memoryPath), `cached arm ${memoryPath}`);
  const referenceText = readText(join(repoRoot('.'), referencePath), `cached arm ${referencePath}`);
  const memory = parseJson(memoryText, memoryPath) as ArmArtefact;
  const reference = parseJson(referenceText, referencePath) as ArmArtefact;
  const passed = (rows: readonly { readonly id: string; readonly passed_all: boolean }[]) =>
    new Map(rows.map((row) => [row.id, row.passed_all] as const));
  const memoryPassed = passed(memory.per_task);
  const referencePassed = passed(reference.per_task);
  const tasks: RepeatTask[] = [...memoryPassed.keys()].sort().map((id) => ({
    id,
    memory: memoryPassed.get(id) === true,
    reference: referencePassed.get(id) === true,
  }));
  return {
    fold: { id: tag, tasks },
    provenance: [
      { path: memoryPath, sha256: sha256(memoryText) },
      { path: referencePath, sha256: sha256(referenceText) },
    ],
  };
}

function deriveFixture(): void {
  const powerText = readText(POWER_RECORD, 'R481 record');
  const power = parseJson(powerText, 'R481 record') as {
    readonly arms: {
      readonly baseline: {
        readonly kept: number;
        readonly broke: number;
        readonly netPp: number;
        readonly mcnemarP: number;
      };
    };
    readonly corpus: { readonly discordantRate: number; readonly pairs: number };
  };
  const folds = FOLD_FILES.map(foldOf);
  const repeats = REPEAT_TAGS.map(repeatFoldOf);
  const gainText = readText(GAIN_RECORD, 'cortex-gain record');
  const gain = parseJson(gainText, 'cortex-gain record') as GainRecord;
  const pair = gain.pairs.find((row) => row.from === LANE_PAIR.from && row.to === LANE_PAIR.to);
  if (pair === undefined) fail(`the cortex-gain record has no ${LANE_PAIR.from} -> ${LANE_PAIR.to} pair`);
  const pairs = gain.arms[LANE_PAIR.from]?.total ?? 0;
  if (pairs !== pair.paired) fail(`the cortex-gain record's arms and pair disagree about the question count`);
  const body = {
    schema: PAIR_UNIT_POWER_SCHEMA,
    assumptions: { ...ASSUMPTIONS, discordance: power.corpus.discordantRate },
    pooled: {
      kept: power.arms.baseline.kept,
      broke: power.arms.baseline.broke,
      deltaPp: power.arms.baseline.netPp,
      p: power.arms.baseline.mcnemarP,
    },
    folds,
    repeats: {
      provenance: repeats.flatMap((entry) => entry.provenance),
      folds: repeats.map((entry) => entry.fold),
    },
    designs: DESIGNS,
    lanes: [{ id: 'longmemeval', pairs, discordant: pair.gains + pair.losses }],
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[pair-unit-power] derived ${FIXTURE} from six folds, two cached arm pairs and the cortex-gain record\n`);
}

function inputFromFixture(): PairUnitInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<PairUnitInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function verifyFoldHashes(folds: readonly UnitFold[]): void {
  for (const fold of folds) {
    const path = join(repoRoot('.'), fold.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`fold record ${fold.record} named by the fixture is missing`);
    }
    if (sha256(text) !== fold.recordSha256) {
      fail(`fold record ${fold.record} changed since the fixture was derived; re-derive it`);
    }
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();
  verifyFoldHashes(input.folds);

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as ReturnType<typeof buildPairUnitPower>;
    if (record.schema !== PAIR_UNIT_POWER_SCHEMA) {
      fail(`'${recordFile}' is not a ${PAIR_UNIT_POWER_SCHEMA} record`);
    }
    try {
      checkPairUnitPower(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[pair-unit-power] ${name}: the unit audit recomputes to itself\n`);
    return;
  }

  let record: ReturnType<typeof buildPairUnitPower>;
  try {
    record = buildPairUnitPower(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of pairUnitPowerLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[pair-unit-power] wrote ${recordFile}\n`);
  }
}

await main();

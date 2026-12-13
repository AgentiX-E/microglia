/**
 * R300: what the aggregate screen would do to a store built from the recordings.
 *
 * The screen is a write-side rule (`rejectAggregates`), and R299 established that a write-side rule is
 * the only kind left: the sign of an item's effect does not survive being fitted on half of its own
 * record, so no read-time gate can separate a harmful claim from a helpful one.
 *
 * Two readings, and they answer different questions:
 *
 *  - **The partition.** R294 split the corpus by whether any claim in a question's pack is an aggregate,
 *    and both folds agreed on the sign. This re-reads that split under two markers — R294's narrow one and
 *    a wide one that catches aggregates phrased as prose — because a rule can only be as good as the
 *    predicate it ships with, and the predicate's sensitivity is a fact about the rule.
 *  - **The store.** The product write path over the same recordings, once with the screen off and once
 *    with each marker on. That gives the number a host cares about: how many questions still have a pack,
 *    and what the served population did. It is a *prediction*, not a measurement: the answers in the
 *    recording were produced under the unfiltered pack, so a question whose pack the screen empties is
 *    scored as its recorded answer, which is what the no-memory arm did.
 *
 * Cost: zero model calls. The interpreter is the recording itself.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { AGGREGATE_MARKER, isAggregateClaim } from '../../distill/index.js';
import {
  loadRecording,
  replayArm,
  type RecordedCase,
  type RecordingDocument,
} from '../recording-store.js';
import { repoRoot } from './lib.js';

const TERMS = { task: 'bird.answer', namespace: 'bird' } as const;

const REPO = repoRoot('.');
const RESULT_DIR = join(REPO, 'eval', 'results');
const OUT = join(REPO, 'experiments', 'r300', 'aggregate-screen.json');

/**
 * The wide marker: the aggregates the narrow one misses because they are written as prose.
 *
 * Declared here rather than in `distill/aggregate.ts` on purpose. The narrow marker is the shipped
 * predicate and lives with the rule; this one exists to say how much a rule with a wider predicate would
 * withdraw, and putting it beside the rule would invite someone to ship it without the reading.
 */
const WIDE_MARKER =
  /\b(count|counts|counting|sum|sums|total|avg|average|mean|min|minimum|max|maximum|ratio|percentage|proportion)\b/i;

type CaseOutcome = {
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
};

type Fold = {
  readonly cases: readonly RecordedCase[];
  readonly outcomes: ReadonlyMap<string, CaseOutcome>;
};

function loadFold(file: string, stride: number): Fold {
  const document = JSON.parse(readFileSync(join(RESULT_DIR, file), 'utf8')) as RecordingDocument & {
    per_case: readonly { id: string; correct: boolean; withoutMemoryCorrect: boolean; injected?: readonly string[] }[];
  };
  const outcomes = new Map<string, CaseOutcome>();
  for (const entry of document.per_case) {
    outcomes.set(entry.id, {
      correct: entry.correct,
      withoutMemoryCorrect: entry.withoutMemoryCorrect,
    });
  }
  return { cases: loadRecording(document, stride), outcomes };
}

type Cell = {
  readonly cases: number;
  readonly helped: number;
  readonly harmed: number;
  readonly deltaPp: number;
  readonly baselineAccuracy: number;
};

function cellOf(cases: readonly RecordedCase[], outcomes: ReadonlyMap<string, CaseOutcome>): Cell {
  let helped = 0;
  let harmed = 0;
  let withoutMemory = 0;
  for (const entry of cases) {
    const outcome = outcomes.get(entry.id);
    if (outcome === undefined) continue;
    // Without memory, not with it: the baseline is the control every delta on this page is paired
    // against, and a group's own treatment accuracy cannot say whether the group was harder.
    if (outcome.withoutMemoryCorrect) withoutMemory += 1;
    if (outcome.correct && !outcome.withoutMemoryCorrect) helped += 1;
    if (!outcome.correct && outcome.withoutMemoryCorrect) harmed += 1;
  }
  return {
    cases: cases.length,
    helped,
    harmed,
    // Rounded at six places: the artefact is compared by the gate and a float whose last digits depend
    // on the order of a division is a diff nobody can read.
    deltaPp: Number((((helped - harmed) / cases.length) * 100).toFixed(6)),
    baselineAccuracy: Number((withoutMemory / cases.length).toFixed(6)),
  };
}

function partitionOf(
  fold: Fold,
  matches: (statement: string) => boolean,
): { agg: Cell; rest: Cell } {
  const agg: RecordedCase[] = [];
  const rest: RecordedCase[] = [];
  for (const entry of fold.cases) {
    (entry.texts.some((text) => matches(text)) ? agg : rest).push(entry);
  }
  return { agg: cellOf(agg, fold.outcomes), rest: cellOf(rest, fold.outcomes) };
}

type StoreReading = {
  readonly items: number;
  readonly active: number;
  readonly retired: number;
  readonly rejected: number;
  /** Cases with at least one active item citing them. */
  readonly covered: number;
  readonly coveredShare: number;
  /**
   * The recorded delta over the cases that still carry an active item.
   *
   * **Not a reading of the screen.** The answers in the recording were produced under the unfiltered
   * pack, so a question whose pack the screen shortens is scored as if nothing had changed. The number
   * is therefore the baseline restricted to a subset, and it moves only because the subset moved. It is
   * kept because a reader who computes it will get this value, and a reader who is not told why will
   * mistake it for a prediction.
   */
  readonly recordedDeltaPp: number;
};

async function storeOf(
  fold: Fold,
  spec: { name: string; rejectAggregates?: boolean },
): Promise<StoreReading> {
  const result = await replayArm(fold.cases, {
    name: spec.name,
    identity: 'family',
    terms: TERMS,
    ...(spec.rejectAggregates === undefined ? {} : { rejectAggregates: spec.rejectAggregates }),
  });
  const active = result.items.filter((item) => item.status === 'active');
  const citing = new Set<string>();
  for (const item of active) for (const id of item.caseIds) citing.add(id);
  const served: RecordedCase[] = [];
  for (const entry of fold.cases) if (citing.has(entry.id)) served.push(entry);
  const cell = cellOf(served, fold.outcomes);
  return {
    items: result.items.length,
    active: active.length,
    retired: result.retired,
    rejected: result.report.rejectedAggregate,
    covered: served.length,
    coveredShare: Number((served.length / fold.cases.length).toFixed(6)),
    recordedDeltaPp: cell.deltaPp,
  };
}

/**
 * What the screen does to the pack a question receives.
 *
 * The screen changes two things at once: which rules a pack carries, and how many. R294 measured the
 * first half as a partition of the corpus; this measures the second, because the two have to be
 * separated before any causal arm can attribute a change to content. A pack of two that becomes a pack
 * of one is the `full-one` arm, not the screen.
 */
function packShapesOf(
  cases: readonly RecordedCase[],
  matches: (statement: string) => boolean,
): { before: Record<string, number>; after: Record<string, number> } {
  const before: Record<string, number> = {};
  const after: Record<string, number> = {};
  for (const entry of cases) {
    const was = String(entry.texts.length);
    const now = String(entry.texts.filter((text) => !matches(text)).length);
    before[was] = (before[was] ?? 0) + 1;
    after[now] = (after[now] ?? 0) + 1;
  }
  return { before, after };
}

const folds: Record<string, unknown> = {};
for (const [name, file, stride] of [
  ['dev', 'poc-sota-bird-dev.json', 1],
  ['train', 'poc-sota-bird-train.json', 5],
] as const) {
  const fold = loadFold(file, stride);
  const statements = new Set<string>();
  for (const entry of fold.cases) for (const text of entry.texts) statements.add(text);
  const narrowHits = [...statements].filter((text) => isAggregateClaim(text)).length;
  const wideHits = [...statements].filter((text) => WIDE_MARKER.test(text)).length;
  const wideResult = await replayArm(fold.cases, { name: 'wide', identity: 'family', terms: TERMS });
  const wideKept = wideResult.items.filter(
    (item) => item.status === 'active' && !WIDE_MARKER.test(item.statement),
  );
  const wideCiting = new Set<string>();
  for (const item of wideKept) for (const id of item.caseIds) wideCiting.add(id);
  const wideServed: RecordedCase[] = [];
  for (const entry of fold.cases) if (wideCiting.has(entry.id)) wideServed.push(entry);
  const wideCell = cellOf(wideServed, fold.outcomes);
  folds[name] = {
    cases: fold.cases.length,
    statements: statements.size,
    markers: {
      narrow: { hits: narrowHits, share: Number((narrowHits / statements.size).toFixed(6)) },
      wide: { hits: wideHits, share: Number((wideHits / statements.size).toFixed(6)) },
    },
    partitions: {
      narrow: partitionOf(fold, isAggregateClaim),
      wide: partitionOf(fold, (text) => WIDE_MARKER.test(text)),
    },
    packs: {
      narrow: packShapesOf(fold.cases, isAggregateClaim),
      wide: packShapesOf(fold.cases, (text) => WIDE_MARKER.test(text)),
    },
    stores: {
      off: await storeOf(fold, { name: 'off' }),
      narrow: await storeOf(fold, { name: 'narrow', rejectAggregates: true }),
    },
    // The wide marker as a rule: the same store, a wider predicate. The write path has one screen by
    // design, so the wide arm is read off the unfiltered store rather than by a second option — the
    // items it keeps are exactly the ones a wide screen would have left.
    wideStore: {
      items: wideKept.length,
      covered: wideServed.length,
      coveredShare: Number((wideServed.length / fold.cases.length).toFixed(6)),
      recordedDeltaPp: wideCell.deltaPp,
    },
  };
  process.stderr.write(`${name}: cases=${String(fold.cases.length)}\n`);
}

const report = {
  schema: 'microglia/r300/aggregate-screen/1',
  note:
    'the aggregate partition and what the write-side screen would leave; the served population is a ' +
    'prediction from recorded answers, not a re-run',
  generator: 'packages/microglia/src/eval/bin/aggregate-screen.ts',
  markers: {
    narrow: AGGREGATE_MARKER.source,
    narrowSource: 'R294 memory_composition.py, unchanged',
    wide: WIDE_MARKER.source,
  },
  folds,
};
mkdirSync(join(REPO, 'experiments', 'r300'), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${OUT}\n`);

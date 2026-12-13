/**
 * Replaying the product write path over a recorded corpus.
 *
 * A recording says what each question was served and what that did to the answer. Rebuilding the store
 * the product would have built from the same recording is the only way to ask what a write-path change
 * does to the store — and the answer has to come from `distill()`, not from a stand-in that re-derives
 * the unit in the harness. R298 found the difference the hard way: the harness's own grouping and the
 * write path disagreed on 12 of 186 items, and every published number moved.
 *
 * This module is the shared half of that, extracted when a second reading needed it: the loader, the
 * candidate builder, the event the candidate may cite, and the arm runner. Both callers pass their own
 * write-path options, so a reading can differ from another in one switch.
 */
import {
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type FeedbackEvent,
  type KnowledgeItem,
} from '../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../memory/index.js';
import { distill, type DistillOptions, type DistillReport } from '../distill/index.js';

export const RECORDING_AT = 1_700_000_000_000;

/**
 * The task and tenancy every replayed claim is filed under.
 *
 * Parameters rather than constants: this module is a replayer, and a replayer that names one corpus is
 * a module in which that corpus is a dependency. The coupling ledger said so in the only way it can —
 * named one corpus in its code — and the fix is to let the caller say what it is replaying rather than
 * to add a deferral for a name that never belonged here.
 */
export type RecordingTerms = {
  readonly task: string;
  readonly namespace: string;
};

export type RecordedCase = {
  readonly id: string;
  readonly db: string;
  readonly texts: readonly string[];
};

export type RecordingDocument = {
  readonly per_case: readonly { id: string; dbId: string; injected?: readonly string[] }[];
};

/**
 * Read a committed recording, keeping every `stride`-th usable case.
 *
 * The stride is a property of the fold rather than of the reading: train is five times dev and the
 * readings that compare them use a fifth of it so the two are the same order of cost. It is recorded in
 * the artefact so a later reader can tell a sampled fold from a complete one.
 */
export function loadRecording(
  document: RecordingDocument,
  stride: number,
): readonly RecordedCase[] {
  const cases: RecordedCase[] = [];
  for (const [index, entry] of document.per_case.entries()) {
    if (index % stride !== 0) continue;
    const texts = (entry.injected ?? []).filter((text) => text.trim().length > 0);
    if (texts.length === 0) continue;
    cases.push({ id: entry.id, db: entry.dbId, texts });
  }
  return cases;
}

/** The classification R294a declared from the text before joining outcomes; reused verbatim. */
const AGGREGATE = /\b(count|sum|avg|min|max)\b/i;

export function candidatesOf(
  entry: RecordedCase,
  at: number,
  terms: RecordingTerms,
): readonly DistillCandidate[] {
  return entry.texts.map((text, index) => ({
    namespace: terms.namespace,
    // `procedure` for the aggregate shapes and `constraint` for the rest: the classification R294a
    // declared, spelled in the kinds the product has.
    kind: AGGREGATE.test(text) ? ('procedure' as const) : ('constraint' as const),
    scope: { task: terms.task, domain: entry.db, schemaDigest: entry.db },
    statement: text,
    evidence: {
      feedbackId: `${entry.id}#${String(index)}`,
      runId: entry.id,
      taskId: entry.id,
      at,
      weight: 0.9,
    },
    trust: 0.9,
    dedupeKey: `${entry.id}#${String(index)}`,
  }));
}

/**
 * The event a claim may cite.
 *
 * The id is the claim's, not re-derived: a recording id already contains `#` (`db#question`), so
 * splitting it to rebuild the claim id silently collapsed every event of a case onto one id.
 */
export function eventOf(
  entry: RecordedCase,
  id: string,
  at: number,
  terms: RecordingTerms,
): FeedbackEvent {
  return {
    schema: 'microglia.feedback/1',
    id,
    at,
    namespace: terms.namespace,
    sessionId: entry.id,
    runId: entry.id,
    task: terms.task,
    taskId: entry.id,
    kind: 'outcome',
    actor: { type: 'system', id: 'recording' },
    trust: 0.9,
    signal: { type: 'outcome', ok: true, code: 'RECORDED' },
    provenance: { knowledgeIds: [] },
    redactions: 0,
  } as FeedbackEvent;
}

export type ExportedItem = {
  readonly id: string;
  readonly statement: string;
  readonly kind: string;
  readonly scope: Record<string, string>;
  readonly polarity: string | null;
  readonly status: string;
  readonly observations: number;
  readonly support: number;
  readonly feedbackIds: readonly string[];
  /** Distinct tasks behind the item: the unit the admission floor counts. */
  readonly caseIds: readonly string[];
  readonly variants: readonly string[];
};

/**
 * One stored item as the artefact carries it.
 *
 * Exported because it defines the artefact's shape: a field that changes here changes what every
 * reading downstream reads, and a shape nothing tests is a shape that changes by accident.
 */
export function exportItem(item: KnowledgeItem, variants: ReadonlyMap<string, string>): ExportedItem {
  const observations = new Set(item.evidence.map((row) => row.taskId ?? row.runId));
  return {
    id: item.id,
    statement: item.statement,
    kind: item.kind,
    scope: item.scope as unknown as Record<string, string>,
    polarity: item.polarity ?? null,
    status: item.status,
    observations: observations.size,
    support: Number(item.support.toFixed(6)),
    feedbackIds: item.evidence.map((row) => row.feedbackId),
    caseIds: [...observations].sort(),
    variants: [...new Set(item.evidence.map((row) => variants.get(row.feedbackId) ?? ''))].filter(
      (text) => text !== '',
    ),
  };
}

export type ReplayArmSpec = {
  readonly name: string;
  readonly terms: RecordingTerms;
  readonly identity: 'statement' | 'family';
  readonly mergeFloor?: number;
  /** See `DistillOptions.rejectAggregates`. Absent is off, the behaviour every lane before R300 had. */
  readonly rejectAggregates?: boolean;
  /** Defaults to on: generalisation widens a scope across domains, which is a different question. */
  readonly generalize?: boolean;
  /** Defaults to off: it acts on payload disagreement, and no recording here carries a payload. */
  readonly resolveContradictions?: boolean;
};

export type ReplayArmResult = {
  readonly items: readonly ExportedItem[];
  readonly report: DistillReport;
  readonly retired: number;
};

/** Build the store the product would build from this recording, under one write-path configuration. */
export async function replayArm(
  cases: readonly RecordedCase[],
  spec: ReplayArmSpec,
): Promise<ReplayArmResult> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  const variants = new Map<string, string>();
  const byEvent = new Map<string, DistillCandidate>();
  for (const [index, entry] of cases.entries()) {
    const at = RECORDING_AT + index;
    for (const candidate of candidatesOf(entry, at, spec.terms)) {
      const id = candidate.evidence.feedbackId;
      variants.set(id, candidate.statement);
      // One event per claim, and the interpreter answers with exactly that claim: a candidate may only
      // cite the event that produced it, which the write path screens.
      byEvent.set(id, candidate);
      await memory.appendEvent(eventOf(entry, id, at, spec.terms));
    }
  }
  const options: DistillOptions = {
    memory,
    policy: defaultPolicy,
    clock: fixedClock(RECORDING_AT + cases.length),
    random: mulberry32(29),
    identity: spec.identity,
    ...(spec.mergeFloor === undefined ? {} : { mergeFloor: spec.mergeFloor }),
    generalize: spec.generalize ?? false,
    resolveContradictions: spec.resolveContradictions ?? false,
    ...(spec.rejectAggregates === undefined ? {} : { rejectAggregates: spec.rejectAggregates }),
    // One event is appended only after its claim is registered, so the lookup cannot miss and a
    // fallback here would be a branch no run can take — which the coverage gate would then have to
    // explain rather than the code.
    interpreter: ({ event }) => [byEvent.get(event.id) as DistillCandidate],
  };
  const report = await distill(options);
  const all = await memory.listKnowledge({ status: 'all' });
  await memory.close();
  return {
    items: all.map((item) => exportItem(item, variants)),
    report,
    retired: all.filter((item) => item.status === 'retired').length,
  };
}

/**
 * R388 — memory evidence coverage: a zero-call readback of whether the pack holds the gold
 * evidence units, not merely the gold string.
 *
 * ## The question this closes
 *
 * R386 split wrong answers into stored-but-missed and never-stored using a lexical oracle: the
 * gold answer string appears somewhere in the rendered pack. That oracle leaves one inversion
 * unexplained: on LongMemEval-S the retrieved subset scores 0.6667 overall, but its multi-session
 * stratum scores 0.1212, below the 0.2063 of rows whose gold is not stored at all. A memory arm
 * that shows the model the answer should not lose to one that shows it nothing.
 *
 * The record answers why from its own bytes: the gold string being present is not the same as the
 * evidence being present. LongMemEval-S annotates the sessions an answer requires
 * (`answer_session_ids`) and LoCoMo annotates the evidence turns (`evidence`). This gate maps every
 * ingestion unit of the R384 arm back to its session or turn, counts how many of the annotated gold
 * units each rendered pack actually carried, and splits accuracy three ways: `complete` (every gold
 * unit in the pack), `partial` (some), `none` (none).
 *
 * The split is sharp on both lanes. On LongMemEval-S the session arm packs one 16,000-character
 * session chunk, so a multi-session question whose annotated evidence spans two to five sessions is
 * almost never complete: accuracy is 0.9643 when the evidence is complete and 0.2438 when it is
 * partial. On LoCoMo the windowed turn arm covers the annotated evidence for most single-hop
 * questions and for few multi-hop ones: 0.7353 complete against 0.3673 partial and 0.1448 none.
 * "Retrieved" in R386 was mostly a statement about single-evidence questions; the multi-session
 * inversion is a pack-composition failure, where one oversized session drains the budget before the
 * other evidence sessions can enter.
 *
 * A second reading falls out of the same rows: when the gold answer is one or two characters the
 * lexical oracle over-credits. Retrieved rows with a short gold score far below retrieved rows with
 * a longer gold, because a short number matches any session that happens to contain the token.
 *
 * No model, embedding or network call is made. Every number recomputes from the committed R384
 * full records and the official full fixtures; the record is refused if it drifts.
 */
import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';
import {
  MA_LOCOMO_CATEGORY_NAMES,
  MA_LOCOMO_STRATA,
  MA_LME_STRATA,
  answerInPack,
  maRound4,
  normaliseAnswer,
} from './memory-availability-gate.js';
import { CORTEX_PACK_LIMIT, CORTEX_PACK_MAX_CHARS } from './memory-lane-cortex-arm.js';
import {
  locomoTasks,
  longMemEvalTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from './memory-lane-adapters.js';

export const EVIDENCE_COVERAGE_GATE_SCHEMA = 'microglia.memory-evidence-coverage-gate/1';
export const EVIDENCE_COVERAGE_GATE_METRIC = 'memory-evidence-coverage@gold-units-in-pack/1';

export const EC_LANES = ['longmemeval-s', 'locomo10'] as const;
export type EcLane = (typeof EC_LANES)[number];

export const EC_COVERAGES = ['complete', 'partial', 'none'] as const;
export type EcCoverage = (typeof EC_COVERAGES)[number];

export type EcArm = {
  readonly arm: string;
  readonly granularity: 'turn' | 'session';
  readonly limit: number;
  readonly maxChars: number;
};

/** The exact arm each R384 full record was dispatched with; the derivation refuses any other arm. */
export const EC_ARMS: Readonly<Record<EcLane, EcArm>> = {
  'longmemeval-s': {
    arm: 'cortex-notes-session-stem-time-hybrid',
    granularity: 'session',
    limit: 4,
    maxChars: 16_000,
  },
  locomo10: {
    arm: 'cortex-notes-stem-window-concise-time-hybrid',
    granularity: 'turn',
    limit: CORTEX_PACK_LIMIT,
    maxChars: CORTEX_PACK_MAX_CHARS,
  },
};

export type EcRow = {
  readonly lane: EcLane;
  readonly stratum: string;
  readonly answerable: boolean;
  /** Distinct annotated gold units the task requires (sessions on LongMemEval, turns on LoCoMo). */
  readonly evidenceUnits: number;
  /** Gold units whose ingestion-unit id is in the retrieved pack ids. */
  readonly evidenceInPack: number;
  /** Annotated evidence ids that resolve to no turn or session in the task history. */
  readonly unresolvedEvidence: number;
  readonly coverage: EcCoverage;
  /** The R386 lexical oracle: normalised gold string appears in the rendered pack. */
  readonly retrieved: boolean;
  readonly correct: boolean;
  /** Length of the normalised gold answer; short answers are where the lexical oracle over-credits. */
  readonly goldChars: number;
  readonly packUnits: number;
  readonly packChars: number;
  readonly maxChars: number;
};

export type EcSource = {
  readonly lane: EcLane;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type EcInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly EcSource[];
  readonly rows: readonly EcRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type EcStratumReading = {
  readonly n: number;
  readonly complete: number;
  readonly partial: number;
  readonly none: number;
  readonly completeShare: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly retrieved: number;
  readonly retrievedCorrect: number;
  readonly accuracyRetrieved: number | null;
  readonly multiEvidence: number;
  readonly multiEvidenceComplete: number;
  readonly multiEvidenceCompleteShare: number | null;
};

export type EcLaneReading = {
  readonly lane: EcLane;
  readonly n: number;
  readonly complete: number;
  readonly partial: number;
  readonly none: number;
  readonly completeShare: number;
  readonly partialShare: number;
  readonly noneShare: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly accuracyComplete: number | null;
  readonly accuracyPartial: number | null;
  readonly accuracyNone: number | null;
  readonly completeHeadroomPp: number | null;
  readonly retrieved: number;
  readonly retrievedCorrect: number;
  readonly accuracyRetrieved: number | null;
  readonly retrievedComplete: number;
  readonly retrievedPartial: number;
  readonly retrievedNone: number;
  readonly retrievedPartialShare: number | null;
  readonly accuracyRetrievedComplete: number | null;
  readonly accuracyRetrievedIncomplete: number | null;
  readonly retrievedShort: number;
  readonly retrievedLong: number;
  readonly accuracyRetrievedShort: number | null;
  readonly accuracyRetrievedLong: number | null;
  readonly multiEvidence: number;
  readonly multiEvidenceComplete: number;
  readonly multiEvidenceCompleteShare: number | null;
  readonly unresolvedEvidence: number;
  readonly strata: Readonly<Record<string, EcStratumReading>>;
};

export type EcVerdict = {
  readonly lmeCompleteBeatsPartial: boolean;
  readonly lmeCompleteBeatsNone: boolean;
  readonly lmeCompleteNearCeiling: boolean;
  readonly lmePartialShareAboveThird: boolean;
  readonly lmeRetrievedPartialShareAboveQuarter: boolean;
  readonly lmeRetrievedShortAccBelowLong: boolean;
  readonly lmeMultiEvidenceShareAboveHalf: boolean;
  readonly lmeMultiSessionCompleteBelowTenth: boolean;
  readonly lmeKnowledgeUpdateCompleteBelowTenth: boolean;
  readonly lmeCompleteHeadroomAboveTenPp: boolean;
  readonly locomoCompleteBeatsPartial: boolean;
  readonly locomoCompleteBeatsNone: boolean;
  readonly locomoCompleteShareAboveHalf: boolean;
  readonly locomoRetrievedIncompleteAccBelowComplete: boolean;
  readonly locomoMultiHopCompleteBelowQuarter: boolean;
  readonly locomoMultiEvidenceCompleteBelowHalf: boolean;
  readonly locomoRetrievedShortAccBelowLong: boolean;
  readonly locomoCompleteHeadroomAboveTenPp: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryEvidenceCoverageRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly EcSource[];
  readonly lanes: Readonly<Record<EcLane, EcLaneReading>>;
  readonly verdicts: EcVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function ecSha256Hex(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

type PickRecordItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string; readonly ids: readonly string[] };
  readonly correct?: boolean;
};
type PickRecord = { readonly arm?: string; readonly items: readonly PickRecordItem[] };

function recordItems(record: unknown, lane: EcLane): readonly PickRecordItem[] {
  const parsed = record as PickRecord | null;
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
    throw new RangeError(`${lane} record has no items list`);
  }
  if (parsed.arm !== EC_ARMS[lane].arm) {
    throw new RangeError(
      `${lane} record arm '${String(parsed.arm)}' is not the gate's arm '${EC_ARMS[lane].arm}'`,
    );
  }
  for (const [index, item] of parsed.items.entries()) {
    if (
      typeof item?.id !== 'string' ||
      typeof item.pack?.rendered !== 'string' ||
      !Array.isArray(item.pack.ids) ||
      item.pack.ids.some((id: unknown) => typeof id !== 'string')
    ) {
      throw new RangeError(`${lane} record item ${index} is malformed`);
    }
  }
  return parsed.items;
}

function coverageOf(units: number, present: number): EcCoverage {
  if (units > 0 && present >= units) return 'complete';
  return present === 0 ? 'none' : 'partial';
}

function goldCharsOf(answer: unknown): number {
  return normaliseAnswer(answer).length;
}

/** Chunk indices named by pack ids, refusing an id that belongs to another task or carries no index. */
function packIndices(taskId: string, ids: readonly string[]): Set<number> {
  const out = new Set<number>();
  const prefix = `${taskId}#m`;
  for (const id of ids) {
    if (!id.startsWith(prefix)) {
      throw new RangeError(`pack id ${id} does not belong to task ${taskId}`);
    }
    const raw = id.slice(prefix.length);
    if (!/^\d+$/.test(raw)) throw new RangeError(`pack id ${id} carries no chunk index`);
    out.add(Number(raw));
  }
  return out;
}

/** Derive the compact rows for LongMemEval-S from its full record and official fixture. */
export function deriveLongMemEvalEvidenceRows(record: unknown, fixture: unknown): EcRow[] {
  const tasks = longMemEvalTasks(fixture);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return recordItems(record, 'longmemeval-s').map((item) => {
    const task: LongMemEvalTask | undefined = byId.get(item.id);
    if (task === undefined) throw new RangeError(`record item '${item.id}' is not in the fixture`);
    const sessionIndex = new Map<string, number>();
    for (const message of task.history) {
      if (!sessionIndex.has(message.sessionId)) sessionIndex.set(message.sessionId, sessionIndex.size);
    }
    const evidence = new Set<number>();
    let unresolvedEvidence = 0;
    for (const id of task.evidenceSessionIds) {
      const index = sessionIndex.get(id);
      if (index === undefined) unresolvedEvidence += 1;
      else evidence.add(index);
    }
    const pack = packIndices(task.id, item.pack.ids);
    const evidenceInPack = [...evidence].filter((index) => pack.has(index)).length;
    return {
      lane: 'longmemeval-s',
      stratum: task.questionType,
      answerable: true,
      evidenceUnits: evidence.size,
      evidenceInPack,
      unresolvedEvidence,
      coverage: coverageOf(evidence.size, evidenceInPack),
      retrieved: answerInPack(item.pack.rendered, task.answer),
      correct: item.correct === true,
      goldChars: goldCharsOf(task.answer),
      packUnits: item.pack.ids.length,
      packChars: item.pack.rendered.length,
      maxChars: EC_ARMS['longmemeval-s'].maxChars,
    };
  });
}

/** Derive the compact rows for LoCoMo from its full record and official fixture. */
export function deriveLocomoEvidenceRows(record: unknown, fixture: unknown): EcRow[] {
  const tasks = locomoTasks(fixture);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return recordItems(record, 'locomo10').map((item) => {
    const task: LocomoTask | undefined = byId.get(item.id);
    if (task === undefined) throw new RangeError(`record item '${item.id}' is not in the fixture`);
    const diaIndex = new Map<string, number>();
    for (const [index, message] of task.history.entries()) {
      if (!diaIndex.has(message.diaId)) diaIndex.set(message.diaId, index);
    }
    const evidence = new Set<number>();
    let unresolvedEvidence = 0;
    for (const id of task.evidence) {
      const index = diaIndex.get(id);
      if (index === undefined) unresolvedEvidence += 1;
      else evidence.add(index);
    }
    const pack = packIndices(task.id, item.pack.ids);
    const evidenceInPack = [...evidence].filter((index) => pack.has(index)).length;
    const stratum = MA_LOCOMO_CATEGORY_NAMES[task.category] as string;
    return {
      lane: 'locomo10',
      stratum,
      answerable: stratum !== 'adversarial',
      evidenceUnits: evidence.size,
      evidenceInPack,
      unresolvedEvidence,
      coverage: coverageOf(evidence.size, evidenceInPack),
      retrieved: answerInPack(item.pack.rendered, task.answer),
      correct: item.correct === true,
      goldChars: goldCharsOf(task.answer),
      packUnits: item.pack.ids.length,
      packChars: item.pack.rendered.length,
      maxChars: EC_ARMS.locomo10.maxChars,
    };
  });
}

/** Derive every row of the fixture from both records and both official full fixtures. */
export function deriveEvidenceCoverageRows(
  lmeRecord: unknown,
  lmeFixture: unknown,
  locomoRecord: unknown,
  locomoFixture: unknown,
): EcRow[] {
  return [
    ...deriveLongMemEvalEvidenceRows(lmeRecord, lmeFixture),
    ...deriveLocomoEvidenceRows(locomoRecord, locomoFixture),
  ];
}

function accuracyOf(rows: readonly EcRow[]): number | null {
  if (rows.length === 0) return null;
  return maRound4(rows.filter((row) => row.correct).length / rows.length);
}

function shareOrNull(count: number, total: number): number | null {
  return total === 0 ? null : maRound4(count / total);
}

function summarise(rows: readonly EcRow[]): EcStratumReading {
  const n = rows.length;
  const completeRows = rows.filter((row) => row.coverage === 'complete');
  const retrievedRows = rows.filter((row) => row.retrieved);
  const multiRows = rows.filter((row) => row.evidenceUnits >= 2);
  const multiComplete = multiRows.filter((row) => row.coverage === 'complete').length;
  return {
    n,
    complete: completeRows.length,
    partial: rows.filter((row) => row.coverage === 'partial').length,
    none: rows.filter((row) => row.coverage === 'none').length,
    completeShare: maRound4(completeRows.length / n),
    correct: rows.filter((row) => row.correct).length,
    accuracy: maRound4(rows.filter((row) => row.correct).length / n),
    retrieved: retrievedRows.length,
    retrievedCorrect: retrievedRows.filter((row) => row.correct).length,
    accuracyRetrieved: accuracyOf(retrievedRows),
    multiEvidence: multiRows.length,
    multiEvidenceComplete: multiComplete,
    multiEvidenceCompleteShare: shareOrNull(multiComplete, multiRows.length),
  };
}

function laneReading(
  rows: readonly EcRow[],
  lane: EcLane,
  strataIds: readonly string[],
): EcLaneReading {
  const laneRows = rows.filter((row) => row.lane === lane);
  if (laneRows.length === 0) throw new RangeError(`lane '${lane}' has no rows`);
  const answerable = laneRows.filter((row) => row.answerable);
  if (answerable.length === 0) throw new RangeError(`lane '${lane}' has no answerable rows`);
  const base = summarise(answerable);
  const complete = answerable.filter((row) => row.coverage === 'complete');
  const partial = answerable.filter((row) => row.coverage === 'partial');
  const none = answerable.filter((row) => row.coverage === 'none');
  const retrieved = answerable.filter((row) => row.retrieved);
  const retrievedComplete = retrieved.filter((row) => row.coverage === 'complete');
  const retrievedPartial = retrieved.filter((row) => row.coverage === 'partial');
  const retrievedNone = retrieved.filter((row) => row.coverage === 'none');
  const retrievedIncomplete = retrieved.filter((row) => row.coverage !== 'complete');
  const retrievedShort = retrieved.filter((row) => row.goldChars <= 2);
  const retrievedLong = retrieved.filter((row) => row.goldChars > 2);
  const accuracyComplete = accuracyOf(complete);
  const accuracyPartial = accuracyOf(partial);
  const strata: Record<string, EcStratumReading> = {};
  for (const stratum of strataIds) {
    const stratumRows = laneRows.filter((row) => row.stratum === stratum);
    if (stratumRows.length > 0) strata[stratum] = summarise(stratumRows);
  }
  return {
    lane,
    ...base,
    partialShare: maRound4(base.partial / base.n),
    noneShare: maRound4(base.none / base.n),
    accuracyComplete,
    accuracyPartial,
    accuracyNone: accuracyOf(none),
    completeHeadroomPp:
      accuracyComplete === null ? null : maRound4((accuracyComplete - base.accuracy) * 100),
    retrievedComplete: retrievedComplete.length,
    retrievedPartial: retrievedPartial.length,
    retrievedNone: retrievedNone.length,
    retrievedPartialShare: shareOrNull(retrievedPartial.length, retrieved.length),
    accuracyRetrievedComplete: accuracyOf(retrievedComplete),
    accuracyRetrievedIncomplete: accuracyOf(retrievedIncomplete),
    retrievedShort: retrievedShort.length,
    retrievedLong: retrievedLong.length,
    accuracyRetrievedShort: accuracyOf(retrievedShort),
    accuracyRetrievedLong: accuracyOf(retrievedLong),
    unresolvedEvidence: answerable.reduce((sum, row) => sum + row.unresolvedEvidence, 0),
    strata,
  };
}

function validateRows(rows: unknown): EcRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(EC_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    const allowed = row['lane'] === 'longmemeval-s' ? MA_LME_STRATA : MA_LOCOMO_STRATA;
    if (!allowed.includes(String(row['stratum']) as never)) {
      throw new RangeError(`row ${index} has unknown stratum '${String(row['stratum'])}'`);
    }
    for (const field of ['answerable', 'retrieved', 'correct'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
    for (const field of [
      'evidenceUnits',
      'evidenceInPack',
      'unresolvedEvidence',
      'goldChars',
      'packUnits',
      'packChars',
      'maxChars',
    ] as const) {
      const value = row[field];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
    if ((row['maxChars'] as number) === 0) throw new RangeError(`row ${index}.maxChars must be positive`);
    if ((row['evidenceInPack'] as number) > (row['evidenceUnits'] as number)) {
      throw new RangeError(`row ${index}: evidenceInPack cannot exceed evidenceUnits`);
    }
    if (!(EC_COVERAGES as readonly string[]).includes(String(row['coverage']))) {
      throw new RangeError(`row ${index} has unknown coverage '${String(row['coverage'])}'`);
    }
    if (coverageOf(row['evidenceUnits'] as number, row['evidenceInPack'] as number) !== row['coverage']) {
      throw new RangeError(`row ${index}: coverage does not match evidenceInPack/evidenceUnits`);
    }
  }
  return rows as EcRow[];
}

function validateSources(sources: unknown): EcSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(EC_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['record', 'recordSha256', 'fixture', 'fixtureSha256', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as EcSource[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validateEvidenceCoverageInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== EVIDENCE_COVERAGE_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${EVIDENCE_COVERAGE_GATE_SCHEMA}`);
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (
    source === undefined ||
    typeof source['path'] !== 'string' ||
    typeof source['sha256'] !== 'string'
  ) {
    throw new RangeError('source must carry path and sha256');
  }
  validateSources(value['sources']);
  validateRows(value['rows']);
  const reference = requireStrings(value['reference'], 'reference');
  if (reference.length === 0) throw new RangeError('reference must have at least one entry');
  const notes = requireStrings(value['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must have at least one entry');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

function greater(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && a > b;
}

function less(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && a < b;
}

export function buildMemoryEvidenceCoverageGate(input: EcInput): MemoryEvidenceCoverageRecord {
  validateEvidenceCoverageInput(input);
  if (!EC_LANES.every((lane) => input.sources.some((source) => source.lane === lane))) {
    throw new RangeError('sources must include every lane');
  }
  const lanes = {
    'longmemeval-s': laneReading(input.rows, 'longmemeval-s', MA_LME_STRATA),
    locomo10: laneReading(input.rows, 'locomo10', MA_LOCOMO_STRATA),
  };
  const lme = lanes['longmemeval-s'];
  const locomo = lanes.locomo10;
  const lmeMulti = lme.strata['multi-session'];
  const lmeUpdate = lme.strata['knowledge-update'];
  const locoMulti = locomo.strata['multi-hop'];
  const checks = {
    lmeCompleteBeatsPartial: greater(lme.accuracyComplete, lme.accuracyPartial),
    lmeCompleteBeatsNone: greater(lme.accuracyComplete, lme.accuracyNone),
    lmeCompleteNearCeiling: lme.accuracyComplete !== null && lme.accuracyComplete >= 0.9,
    lmePartialShareAboveThird: lme.partialShare > 1 / 3,
    lmeRetrievedPartialShareAboveQuarter:
      lme.retrievedPartialShare !== null && lme.retrievedPartialShare > 0.25,
    lmeRetrievedShortAccBelowLong: less(lme.accuracyRetrievedShort, lme.accuracyRetrievedLong),
    lmeMultiEvidenceShareAboveHalf: lme.multiEvidence / lme.n > 0.5,
    lmeMultiSessionCompleteBelowTenth: lmeMulti !== undefined && lmeMulti.completeShare < 0.1,
    lmeKnowledgeUpdateCompleteBelowTenth: lmeUpdate !== undefined && lmeUpdate.completeShare < 0.1,
    lmeCompleteHeadroomAboveTenPp: lme.completeHeadroomPp !== null && lme.completeHeadroomPp > 10,
    locomoCompleteBeatsPartial: greater(locomo.accuracyComplete, locomo.accuracyPartial),
    locomoCompleteBeatsNone: greater(locomo.accuracyComplete, locomo.accuracyNone),
    locomoCompleteShareAboveHalf: locomo.completeShare > 0.5,
    locomoRetrievedIncompleteAccBelowComplete: less(
      locomo.accuracyRetrievedIncomplete,
      locomo.accuracyRetrievedComplete,
    ),
    locomoMultiHopCompleteBelowQuarter: locoMulti !== undefined && locoMulti.completeShare < 0.25,
    locomoMultiEvidenceCompleteBelowHalf:
      locomo.multiEvidenceCompleteShare !== null && locomo.multiEvidenceCompleteShare < 0.5,
    locomoRetrievedShortAccBelowLong: less(locomo.accuracyRetrievedShort, locomo.accuracyRetrievedLong),
    locomoCompleteHeadroomAboveTenPp:
      locomo.completeHeadroomPp !== null && locomo.completeHeadroomPp > 10,
  };
  const verdicts: EcVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every((value) => value === true),
  };
  return {
    schema: EVIDENCE_COVERAGE_GATE_SCHEMA,
    metric: input.metric ?? EVIDENCE_COVERAGE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    sources: input.sources,
    lanes,
    verdicts,
    dimensions: [
      {
        name: 'evidence-units',
        status: 'measured',
        reason: 'annotated gold sessions (LongMemEval-S) or turns (LoCoMo) mapped onto the arm ingestion units',
      },
      {
        name: 'pack-coverage',
        status: 'measured',
        reason: 'gold unit ids present in the retrieved pack ids, split complete/partial/none and joined to the recorded correctness',
      },
      {
        name: 'oracle-overcredit',
        status: 'measured',
        reason: 'retrieved accuracy for short (<=2 character) gold answers against longer ones; measures where the lexical oracle over-credits',
      },
      {
        name: 'headroom',
        status: 'measured',
        reason: 'complete-evidence accuracy minus recorded accuracy: what a pack carrying every gold unit would still leave on the table',
      },
      {
        name: 'on-policy',
        status: 'not-comparable',
        reason: 'a finer memory unit, a wider pack or a write-side synthesis changes the prompt and the paid cost and needs a dispatch',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'Evidence units are the benchmark annotations; a question may be answerable from a subset of its annotated sessions or turns, so partial coverage is a lower bound on usable evidence, not a proof the answer was absent.',
      'The retrieved flag is the R386 lexical oracle over the normalised gold string; it over-credits short numeric answers, which the short-gold contrast quantifies.',
      'The ingestion units are rebuilt offline with the arm preset; admission or store-level filtering is not replayed, so an item withheld at open would still be counted in the rebuilt unit set.',
      'LoCoMo has 9 annotated evidence ids that resolve to no turn and 4 questions with no evidence list across the full split; they carry zero resolved units and land in coverage none, which can only understate coverage.',
      'No new paid lane was run for this gate; every count comes from the committed R384 full records and the official full fixtures.',
      'The LoCoMo adversarial stratum has no gold answer; its row is reported for completeness and excluded from the lane totals.',
    ],
  };
}

export function checkMemoryEvidenceCoverageGate(
  record: MemoryEvidenceCoverageRecord,
  input: EcInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryEvidenceCoverageGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-evidence-coverage: the record does not recompute from its inputs');
  }
}

export function memoryEvidenceCoverageGateLines(record: MemoryEvidenceCoverageRecord): string[] {
  const lines: string[] = [`metric: ${record.metric}`];
  for (const lane of EC_LANES) {
    const reading = record.lanes[lane];
    lines.push(
      `lane ${lane}: n=${String(reading.n)} complete=${String(reading.complete)} (${String(
        reading.completeShare,
      )}) partial=${String(reading.partial)} (${String(reading.partialShare)}) none=${String(
        reading.none,
      )} (${String(reading.noneShare)}) correct=${String(reading.correct)} (${String(
        reading.accuracy,
      )}) accComplete=${String(reading.accuracyComplete)} accPartial=${String(
        reading.accuracyPartial,
      )} accNone=${String(reading.accuracyNone)} headroom=${String(
        reading.completeHeadroomPp,
      )}pp retrieved=${String(reading.retrieved)} retrievedComplete=${String(
        reading.retrievedComplete,
      )} retrievedPartial=${String(reading.retrievedPartial)} accRetrievedShort=${String(
        reading.accuracyRetrievedShort,
      )} accRetrievedLong=${String(reading.accuracyRetrievedLong)} multiEvidence=${String(
        reading.multiEvidence,
      )} multiEvidenceCompleteShare=${String(reading.multiEvidenceCompleteShare)}`,
    );
    for (const stratum of Object.keys(reading.strata)) {
      const s = reading.strata[stratum] as EcStratumReading;
      lines.push(
        `  ${stratum}: n=${String(s.n)} completeShare=${String(s.completeShare)} correct=${String(
          s.accuracy,
        )} retrieved=${String(s.retrieved)} accRetrieved=${String(s.accuracyRetrieved)} multiEvidence=${String(
          s.multiEvidence,
        )}`,
      );
    }
  }
  const verdicts = record.verdicts;
  lines.push(
    `verdicts: ${Object.keys(verdicts)
      .filter((key) => key !== 'replicationVerified')
      .map((key) => `${key}=${String(verdicts[key as keyof EcVerdict])}`)
      .join(' ')}`,
  );
  lines.push(`replicationVerified: ${String(verdicts.replicationVerified)}`);
  return lines;
}

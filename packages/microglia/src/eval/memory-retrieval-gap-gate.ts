/**
 * R386 — memory retrieval gap: a zero-call readback of whether the evidence was *written* and not
 * *retrieved*, or never written verbatim at all.
 *
 * ## The gap this closes
 *
 * R385 showed that the gold answer is absent from the rendered pack on most wrong answers (86.1%
 * LongMemEval-S, 89.4% LoCoMo) and called the bottleneck "retrieval". That label still merges two
 * different failures:
 *
 *  - the evidence was ingested into a memory unit and the retriever never put that unit in the pack
 *    (`stored && !retrieved`), which a better ranker or a wider pack can fix;
 *  - the gold string is not in any ingested unit at all (`!stored`), which no reranker reaches: it
 *    requires multi-turn synthesis or a write-side extraction step.
 *
 * This gate rebuilds the exact ingestion units the R384 arms wrote (`laneChunks` with the arm's
 * granularity and relative-time normalisation) from the official full fixtures, joins them by id to
 * the committed R384 records, and splits every answerable row into `stored x retrieved x available
 * x correct`. It calls no model, no embedding and no network: every number recomputes from fixture
 * bytes, and the record is refused if it drifts.
 *
 * `stored` and `available` share the normalised lexical oracle of R385 (`answerInPack`), so the two
 * gates read the same haystack. A paraphrase undercounts both; a coincidental short number
 * overcounts both. The readback therefore reports floors and headroom, never a leaderboard claim.
 */
import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';
import {
  MA_LOCOMO_STRATA,
  MA_LME_STRATA,
  MA_LOCOMO_CATEGORY_NAMES,
  answerInPack,
  maRound4,
} from './memory-availability-gate.js';
import { laneChunkId, laneChunks, type CortexLaneTask, type LaneChunk } from './memory-lane-cortex-arm.js';
import {
  longMemEvalTasks,
  locomoTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from './memory-lane-adapters.js';
import { CORTEX_PACK_LIMIT, CORTEX_PACK_MAX_CHARS } from './memory-lane-cortex-arm.js';

export const RETRIEVAL_GAP_GATE_SCHEMA = 'microglia.memory-retrieval-gap-gate/1';
export const RETRIEVAL_GAP_GATE_METRIC = 'memory-retrieval-gap@stored-vs-retrieved/1';

export const RG_LANES = ['longmemeval-s', 'locomo10'] as const;
export type RgLane = (typeof RG_LANES)[number];

/** Share of the character budget at or above which a pack is called saturated. */
export const RG_SATURATION_FRACTION = 0.95;

export type RgArm = {
  readonly arm: string;
  readonly granularity: 'turn' | 'session';
  readonly limit: number;
  readonly maxChars: number;
};

/** The exact arm each R384 full record was dispatched with; the derivation refuses any other arm. */
export const RG_ARMS: Readonly<Record<RgLane, RgArm>> = {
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

export type RgRow = {
  readonly lane: RgLane;
  readonly stratum: string;
  readonly answerable: boolean;
  readonly available: boolean;
  readonly correct: boolean;
  /** Gold string appears in at least one ingestion unit the arm wrote. */
  readonly stored: boolean;
  /** At least one gold-bearing unit id was in the retrieved pack ids. */
  readonly retrieved: boolean;
  readonly goldChunks: number;
  readonly packUnits: number;
  readonly packChars: number;
  readonly maxChars: number;
};

export type RgSource = {
  readonly lane: RgLane;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type RgInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly RgSource[];
  readonly rows: readonly RgRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type RgStratumReading = {
  readonly n: number;
  readonly stored: number;
  readonly retrieved: number;
  readonly available: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly storedRate: number;
  readonly retrievedRate: number;
  readonly availabilityRate: number;
  readonly retrievedGivenStored: number | null;
  readonly missedStored: number;
  readonly missedStoredShareOfStored: number | null;
  readonly missedStoredShareOfWrong: number | null;
  readonly notStoredShareOfWrong: number | null;
  readonly wrongStoredRetrievedShare: number | null;
  readonly accuracyRetrieved: number | null;
  readonly accuracyMissedStored: number | null;
  readonly accuracyNotStored: number | null;
  readonly retrievalHeadroomPp: number;
  readonly useHeadroomPp: number;
  readonly packCharsMean: number;
  readonly packUnitsMean: number;
  readonly emptyPackShare: number;
  readonly budgetSaturatedShare: number;
};

export type RgLaneReading = RgStratumReading & {
  readonly lane: RgLane;
  readonly strata: Readonly<Record<string, RgStratumReading>>;
};

export type RgVerdict = {
  readonly lmeStoredExceedsAvailable: boolean;
  readonly locomoStoredExceedsAvailable: boolean;
  readonly lmeMissedStoredAboveQuarterOfStored: boolean;
  readonly locomoMissedStoredAboveTenthOfStored: boolean;
  readonly lmeRetrievalHeadroomExceedsUse: boolean;
  readonly locomoRetrievalHeadroomExceedsUse: boolean;
  readonly lmeSynthesisNeededShareAboveTenth: boolean;
  readonly locomoSynthesisNeededShareAboveTenth: boolean;
  readonly lmePackSaturationBelowHalf: boolean;
  readonly locomoPackSaturationAboveHalf: boolean;
  readonly lmeKnowledgeUpdateStoredAboveHalf: boolean;
  readonly lmeKnowledgeUpdateRetrievalMissAboveHalf: boolean;
  readonly lmeTemporalStoredBelowHalf: boolean;
  readonly locomoMultiHopStoredBelowHalf: boolean;
  readonly locomoOpenDomainStoredBelowHalf: boolean;
  readonly lmeAvailableEqualsRetrieved: boolean;
  readonly locomoAvailableEqualsRetrieved: boolean;
  readonly lmeRetrievedAccuracyBeatsMissed: boolean;
  readonly locomoRetrievedAccuracyBeatsMissed: boolean;
  readonly lmeEmptyPackShareAboveQuarter: boolean;
  readonly lmeMultiSessionRetrievedBelowNotStored: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryRetrievalGapRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly RgSource[];
  readonly lanes: Readonly<Record<RgLane, RgLaneReading>>;
  readonly verdicts: RgVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function rgSha256Hex(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

type PickRecordItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string; readonly ids: readonly string[] };
  readonly correct?: boolean;
};
type PickRecord = { readonly arm?: string; readonly items: readonly PickRecordItem[] };

function recordItems(record: unknown, lane: RgLane): readonly PickRecordItem[] {
  const parsed = record as PickRecord | null;
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
    throw new RangeError(`${lane} record has no items list`);
  }
  if (parsed.arm !== RG_ARMS[lane].arm) {
    throw new RangeError(
      `${lane} record arm '${String(parsed.arm)}' is not the gate's arm '${RG_ARMS[lane].arm}'`,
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

function chunksFor(
  task: CortexLaneTask,
  granularity: 'turn' | 'session',
  cache: WeakMap<object, readonly LaneChunk[]>,
): readonly LaneChunk[] {
  const key = task.history as unknown as object;
  const existing = cache.get(key);
  if (existing !== undefined) return existing;
  const chunks = laneChunks(task, granularity, true);
  cache.set(key, chunks);
  return chunks;
}

function rowOf(
  lane: RgLane,
  task: CortexLaneTask,
  stratum: string,
  answerable: boolean,
  item: PickRecordItem,
  cache: WeakMap<object, readonly LaneChunk[]>,
): RgRow {
  const arm = RG_ARMS[lane];
  const chunks = chunksFor(task, arm.granularity, cache);
  const goldChunkIds: string[] = [];
  for (let index = 0; index < chunks.length; index += 1) {
    if (answerInPack(chunks[index]!.statement, task.answer)) {
      goldChunkIds.push(laneChunkId(task.id, index));
    }
  }
  const ids = new Set(item.pack.ids);
  return {
    lane,
    stratum,
    answerable,
    available: answerInPack(item.pack.rendered, task.answer),
    correct: item.correct === true,
    stored: goldChunkIds.length > 0,
    retrieved: goldChunkIds.some((id) => ids.has(id)),
    goldChunks: goldChunkIds.length,
    packUnits: item.pack.ids.length,
    packChars: item.pack.rendered.length,
    maxChars: arm.maxChars,
  };
}

function lmeStratumOf(task: LongMemEvalTask): string {
  return task.questionType;
}

function locomoStratumOf(task: LocomoTask): string {
  return MA_LOCOMO_CATEGORY_NAMES[task.category] as string;
}

/** Derive the compact rows for LongMemEval-S from its full record and official fixture. */
export function deriveLongMemEvalRetrievalRows(record: unknown, fixture: unknown): RgRow[] {
  const tasks = longMemEvalTasks(fixture);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const cache = new WeakMap<object, readonly LaneChunk[]>();
  return recordItems(record, 'longmemeval-s').map((item) => {
    const task = byId.get(item.id);
    if (task === undefined) throw new RangeError(`record item '${item.id}' is not in the fixture`);
    return rowOf('longmemeval-s', task, lmeStratumOf(task), true, item, cache);
  });
}

/** Derive the compact rows for LoCoMo from its full record and official fixture. */
export function deriveLocomoRetrievalRows(record: unknown, fixture: unknown): RgRow[] {
  const tasks = locomoTasks(fixture);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const cache = new WeakMap<object, readonly LaneChunk[]>();
  return recordItems(record, 'locomo10').map((item) => {
    const task = byId.get(item.id);
    if (task === undefined) throw new RangeError(`record item '${item.id}' is not in the fixture`);
    const stratum = locomoStratumOf(task);
    return rowOf('locomo10', task, stratum, stratum !== 'adversarial', item, cache);
  });
}

/** Derive every row of the fixture from both records and both official full fixtures. */
export function deriveRetrievalGapRows(
  lmeRecord: unknown,
  lmeFixture: unknown,
  locomoRecord: unknown,
  locomoFixture: unknown,
): RgRow[] {
  return [
    ...deriveLongMemEvalRetrievalRows(lmeRecord, lmeFixture),
    ...deriveLocomoRetrievalRows(locomoRecord, locomoFixture),
  ];
}

function roundRatio(numerator: number, denominator: number): number {
  return maRound4(numerator / denominator);
}

function summarise(rows: readonly RgRow[]): RgStratumReading {
  const n = rows.length;
  const stored = rows.filter((row) => row.stored).length;
  const retrieved = rows.filter((row) => row.retrieved).length;
  const available = rows.filter((row) => row.available).length;
  const correct = rows.filter((row) => row.correct).length;
  const correctAbsent = rows.filter((row) => !row.available && row.correct).length;
  const missedStored = rows.filter((row) => row.stored && !row.retrieved).length;
  const wrong = n - correct;
  const wrongMissedStored = rows.filter((row) => !row.correct && row.stored && !row.retrieved).length;
  const wrongNotStored = rows.filter((row) => !row.correct && !row.stored).length;
  const wrongStoredRetrieved = rows.filter((row) => !row.correct && row.stored && row.retrieved).length;
  const retrievedRows = rows.filter((row) => row.retrieved);
  const missedRows = rows.filter((row) => row.stored && !row.retrieved);
  const notStoredRows = rows.filter((row) => !row.stored);
  const accuracy = roundRatio(correct, n);
  const availabilityRate = roundRatio(available, n);
  const potentialAvailable = rows.filter((row) => row.available || row.stored).length;
  const potentialAvailableRate = roundRatio(potentialAvailable, n);
  const oracleCeiling = roundRatio(available + correctAbsent, n);
  const packChars = rows.reduce((sum, row) => sum + row.packChars, 0);
  const packUnits = rows.reduce((sum, row) => sum + row.packUnits, 0);
  return {
    n,
    stored,
    retrieved,
    available,
    correct,
    accuracy,
    storedRate: roundRatio(stored, n),
    retrievedRate: roundRatio(retrieved, n),
    availabilityRate,
    retrievedGivenStored: stored === 0 ? null : roundRatio(retrieved, stored),
    missedStored,
    missedStoredShareOfStored: stored === 0 ? null : roundRatio(missedStored, stored),
    missedStoredShareOfWrong: wrong === 0 ? null : roundRatio(wrongMissedStored, wrong),
    notStoredShareOfWrong: wrong === 0 ? null : roundRatio(wrongNotStored, wrong),
    wrongStoredRetrievedShare: wrong === 0 ? null : roundRatio(wrongStoredRetrieved, wrong),
    accuracyRetrieved: retrievedRows.length === 0 ? null : roundRatio(retrievedRows.filter((r) => r.correct).length, retrievedRows.length),
    accuracyMissedStored: missedRows.length === 0 ? null : roundRatio(missedRows.filter((r) => r.correct).length, missedRows.length),
    accuracyNotStored: notStoredRows.length === 0 ? null : roundRatio(notStoredRows.filter((r) => r.correct).length, notStoredRows.length),
    retrievalHeadroomPp: maRound4((potentialAvailableRate - availabilityRate) * 100),
    useHeadroomPp: maRound4((oracleCeiling - accuracy) * 100),
    packCharsMean: maRound4(packChars / n),
    packUnitsMean: maRound4(packUnits / n),
    emptyPackShare: roundRatio(rows.filter((row) => row.packUnits === 0).length, n),
    budgetSaturatedShare: roundRatio(
      rows.filter((row) => row.packChars >= row.maxChars * RG_SATURATION_FRACTION).length,
      n,
    ),
  };
}

function laneReading(rows: readonly RgRow[], lane: RgLane, strataIds: readonly string[]): RgLaneReading {
  const laneRows = rows.filter((row) => row.lane === lane);
  if (laneRows.length === 0) throw new RangeError(`lane '${lane}' has no rows`);
  const answerableRows = laneRows.filter((row) => row.answerable);
  if (answerableRows.length === 0) throw new RangeError(`lane '${lane}' has no answerable rows`);
  const strata: Record<string, RgStratumReading> = {};
  for (const stratum of strataIds) {
    const stratumRows = laneRows.filter((row) => row.stratum === stratum);
    if (stratumRows.length > 0) strata[stratum] = summarise(stratumRows);
  }
  return { lane, ...summarise(answerableRows), strata };
}

function validateRows(rows: unknown): RgRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(RG_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    const allowed = row['lane'] === 'longmemeval-s' ? MA_LME_STRATA : MA_LOCOMO_STRATA;
    if (!allowed.includes(String(row['stratum']) as never)) {
      throw new RangeError(`row ${index} has unknown stratum '${String(row['stratum'])}'`);
    }
    for (const field of ['answerable', 'available', 'correct', 'stored', 'retrieved'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
    for (const field of ['goldChunks', 'packUnits', 'packChars', 'maxChars'] as const) {
      const value = row[field];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
    if ((row['maxChars'] as number) === 0) throw new RangeError(`row ${index}.maxChars must be positive`);
    if (row['retrieved'] === true && row['stored'] !== true) {
      throw new RangeError(`row ${index}: retrieved requires stored`);
    }
  }
  return rows as RgRow[];
}

function validateSources(sources: unknown): RgSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(RG_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['record', 'recordSha256', 'fixture', 'fixtureSha256', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as RgSource[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validateRetrievalGapInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== RETRIEVAL_GAP_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${RETRIEVAL_GAP_GATE_SCHEMA}`);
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

function bool(value: boolean | undefined): boolean {
  return value === true;
}

export function buildMemoryRetrievalGapGate(input: RgInput): MemoryRetrievalGapRecord {
  validateRetrievalGapInput(input);
  if (!RG_LANES.every((lane) => input.sources.some((source) => source.lane === lane))) {
    throw new RangeError('sources must include every lane');
  }
  const lanes = {
    'longmemeval-s': laneReading(input.rows, 'longmemeval-s', MA_LME_STRATA),
    locomo10: laneReading(input.rows, 'locomo10', MA_LOCOMO_STRATA),
  };
  const lme = lanes['longmemeval-s'];
  const locomo = lanes.locomo10;
  const lmeUpdate = lme.strata['knowledge-update'];
  const lmeMulti = lme.strata['multi-session'];
  const lmeTemporal = lme.strata['temporal-reasoning'];
  const locoMulti = locomo.strata['multi-hop'];
  const locoOpen = locomo.strata['open-domain'];
  const checks = {
    lmeStoredExceedsAvailable: lme.stored > lme.available,
    locomoStoredExceedsAvailable: locomo.stored > locomo.available,
    lmeMissedStoredAboveQuarterOfStored:
      lme.missedStoredShareOfStored !== null && lme.missedStoredShareOfStored > 0.25,
    locomoMissedStoredAboveTenthOfStored:
      locomo.missedStoredShareOfStored !== null && locomo.missedStoredShareOfStored > 0.1,
    lmeRetrievalHeadroomExceedsUse: lme.retrievalHeadroomPp > lme.useHeadroomPp,
    locomoRetrievalHeadroomExceedsUse: locomo.retrievalHeadroomPp > locomo.useHeadroomPp,
    lmeSynthesisNeededShareAboveTenth:
      lme.notStoredShareOfWrong !== null && lme.notStoredShareOfWrong > 0.1,
    locomoSynthesisNeededShareAboveTenth:
      locomo.notStoredShareOfWrong !== null && locomo.notStoredShareOfWrong > 0.1,
    lmePackSaturationBelowHalf: lme.budgetSaturatedShare < 0.5,
    locomoPackSaturationAboveHalf: locomo.budgetSaturatedShare > 0.5,
    lmeKnowledgeUpdateStoredAboveHalf:
      lmeUpdate !== undefined && lmeUpdate.storedRate > 0.5,
    lmeKnowledgeUpdateRetrievalMissAboveHalf:
      lmeUpdate !== undefined &&
      lmeUpdate.missedStoredShareOfStored !== null &&
      lmeUpdate.missedStoredShareOfStored > 0.5,
    lmeTemporalStoredBelowHalf: lmeTemporal !== undefined && lmeTemporal.storedRate < 0.5,
    locomoMultiHopStoredBelowHalf: locoMulti !== undefined && locoMulti.storedRate < 0.5,
    locomoOpenDomainStoredBelowHalf: locoOpen !== undefined && locoOpen.storedRate < 0.5,
    lmeAvailableEqualsRetrieved: lme.available === lme.retrieved,
    locomoAvailableEqualsRetrieved: locomo.available === locomo.retrieved,
    lmeRetrievedAccuracyBeatsMissed:
      lme.accuracyRetrieved !== null &&
      lme.accuracyMissedStored !== null &&
      lme.accuracyRetrieved > lme.accuracyMissedStored,
    locomoRetrievedAccuracyBeatsMissed:
      locomo.accuracyRetrieved !== null &&
      locomo.accuracyMissedStored !== null &&
      locomo.accuracyRetrieved > locomo.accuracyMissedStored,
    lmeEmptyPackShareAboveQuarter: lme.emptyPackShare > 0.25,
    lmeMultiSessionRetrievedBelowNotStored:
      lmeMulti !== undefined &&
      lmeMulti.accuracyRetrieved !== null &&
      lmeMulti.accuracyNotStored !== null &&
      lmeMulti.accuracyRetrieved < lmeMulti.accuracyNotStored,
  };
  const verdicts: RgVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every(bool),
  };
  return {
    schema: RETRIEVAL_GAP_GATE_SCHEMA,
    metric: input.metric ?? RETRIEVAL_GAP_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    sources: input.sources,
    lanes,
    verdicts,
    dimensions: [
      {
        name: 'storage',
        status: 'measured',
        reason: 'gold string in at least one ingestion unit the R384 arm wrote, rebuilt from the full fixture',
      },
      {
        name: 'retrieval',
        status: 'measured',
        reason: 'gold-bearing unit id in the retrieved pack ids; a lexical oracle, not an annotator',
      },
      {
        name: 'headroom',
        status: 'measured',
        reason: 'retrieval headroom (stored or available minus available) against the R385 use headroom',
      },
      {
        name: 'budget',
        status: 'measured',
        reason: 'share of packs at or above 95% of the arm character budget; capacity is not a cause of rank miss',
      },
      {
        name: 'on-policy',
        status: 'not-comparable',
        reason: 'a wider pack, a reranker or a write-side extractor changes the prompt and needs a paid dispatch',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'Stored and available share one lexical oracle over the normalised gold string; paraphrases undercount both and coincidental short numbers overcount both.',
      'Retrieved is defined by gold-bearing unit ids, not by token overlap; a pack can contain the answer through a neighbouring unit and still miss the gold unit id.',
      'The ingestion units are rebuilt offline with the arm preset; admission or store-level filtering is not replayed, so an item withheld at open would still count as stored.',
      'No new paid lane was run for R386; every count comes from the committed R384 full records and the official full fixtures.',
      'The LoCoMo adversarial stratum has no gold answer; its row is reported for completeness and excluded from the lane totals.',
    ],
  };
}

export function checkMemoryRetrievalGapGate(
  record: MemoryRetrievalGapRecord,
  input: RgInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryRetrievalGapGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-retrieval-gap: the record does not recompute from its inputs');
  }
}

export function memoryRetrievalGapGateLines(record: MemoryRetrievalGapRecord): string[] {
  const lines: string[] = [`metric: ${record.metric}`];
  for (const lane of RG_LANES) {
    const reading = record.lanes[lane];
    lines.push(
      `lane ${lane}: n=${String(reading.n)} stored=${String(reading.stored)} (${String(
        reading.storedRate,
      )}) retrieved=${String(reading.retrieved)} (${String(reading.retrievedRate)}) available=${String(
        reading.available,
      )} (${String(reading.availabilityRate)}) correct=${String(reading.correct)} (${String(
        reading.accuracy,
      )}) missedStored=${String(reading.missedStored)} retrievalHeadroom=${String(
        reading.retrievalHeadroomPp,
      )}pp useHeadroom=${String(reading.useHeadroomPp)}pp saturated=${String(
        reading.budgetSaturatedShare,
      )} notStoredShareOfWrong=${String(reading.notStoredShareOfWrong)}`,
    );
    for (const stratum of Object.keys(reading.strata)) {
      const s = reading.strata[stratum] as RgStratumReading;
      lines.push(
        `  ${stratum}: n=${String(s.n)} stored=${String(s.storedRate)} retrieved=${String(
          s.retrievedRate,
        )} available=${String(s.availabilityRate)} correct=${String(s.accuracy)}`,
      );
    }
  }
  const v = record.verdicts;
  lines.push(
    `verdicts: ${Object.keys(v)
      .filter((key) => key !== 'replicationVerified')
      .map((key) => `${key}=${String(v[key as keyof RgVerdict])}`)
      .join(' ')}`,
  );
  lines.push(`replicationVerified: ${String(v.replicationVerified)}`);
  return lines;
}

/**
 * R392 — lexical prefilter for semantic retrieval: a zero-call upper bound on what embedding a
 * BM25 shortlist can still recall.
 *
 * ## The question this closes
 *
 * The semantic arms embed every active memory item in the task namespace before they can rank by
 * cosine. That is where the hybrid full-split bill went: LongMemEval-S R384 paid CNY 32.66 in
 * embedding tokens for the session arm, against CNY 0.80 in LLM calls. A lexical prefilter (BM25
 * first, embed only the top-K shortlist) is the obvious way to cut that bill, but it trades recall
 * for cost: an evidence unit ranked below K is gone before cosine ever sees it.
 *
 * This gate measures that trade offline on the official full splits. For each task it ingests the
 * current window unit (1,600 characters, Porter stemming, relative-time normalisation) into the
 * cortex store, asks the lexical retriever for its top-K hits at K in {4, 8, 16, 32}, and checks
 * whether the annotated gold evidence refs fall inside the union of those K chunks. It reports the
 * evidence recall, the complete-pack share, and the share of embedding characters the shortlist
 * would need against embedding the whole task pool. No model, embedding or network call is made.
 */
import { createHash } from 'node:crypto';
import { EmbeddedMemory, MemoryJournal } from '../memory/index.js';
import {
  CORTEX_LANE_TASK,
  CORTEX_WINDOW_CHARS,
  ingestLaneTask,
  laneChunks,
  type CortexLaneTask,
  type LaneChunk,
} from './memory-lane-cortex-arm.js';
import {
  LONG_MEM_EVAL_LANE,
  LOCOMO_LANE,
  locomoTasks,
  longMemEvalTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from './memory-lane-adapters.js';

export const PREFILTER_GATE_SCHEMA = 'microglia.memory-lexical-prefilter-gate/1';
export const PREFILTER_GATE_METRIC = 'memory-lexical-prefilter@shortlist-recall/1';

export const PREFILTER_LANES = [LONG_MEM_EVAL_LANE, LOCOMO_LANE] as const;
export type PrefilterLane = (typeof PREFILTER_LANES)[number];

export const PREFILTER_KS = [4, 8, 16, 32] as const;

export type PrefilterConfig = {
  readonly granularity: 'window';
  readonly windowChars: number;
  readonly stemming: boolean;
  readonly time: boolean;
  readonly ks: readonly number[];
};

export const PREFILTER_CONFIG: PrefilterConfig = {
  granularity: 'window',
  windowChars: CORTEX_WINDOW_CHARS,
  stemming: true,
  time: true,
  ks: PREFILTER_KS,
};

export type PrefilterKRow = {
  readonly k: number;
  readonly hits: number;
  readonly candidateChars: number;
  readonly coveredRefs: number;
  readonly complete: boolean;
};

export type PrefilterRow = {
  readonly lane: PrefilterLane;
  readonly taskId: string;
  readonly chunkCount: number;
  readonly chunkChars: number;
  readonly evidenceRefs: number;
  readonly fullCoveredRefs: number;
  readonly readings: readonly PrefilterKRow[];
};

export type PrefilterLaneManifest = {
  readonly lane: PrefilterLane;
  readonly fixture: { readonly sha256: string; readonly tasks: number };
};

export type PrefilterInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrefilterConfig;
  readonly lanes: readonly PrefilterLaneManifest[];
  readonly rows: readonly PrefilterRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PrefilterKSummary = {
  readonly k: number;
  readonly applicable: number;
  readonly evidenceRefs: number;
  readonly evidenceCovered: number;
  readonly coverage: number;
  readonly complete: number;
  readonly completeShare: number;
  readonly meanHits: number;
  readonly meanCandidateChars: number;
  readonly charShare: number;
};

export type PrefilterLaneSummary = {
  readonly lane: PrefilterLane;
  readonly tasks: number;
  readonly applicable: number;
  readonly evidenceRefs: number;
  readonly fullCoveredRefs: number;
  readonly fullCoverage: number;
  readonly meanChunks: number;
  readonly meanChunkChars: number;
  readonly ks: readonly PrefilterKSummary[];
};

export type PrefilterVerdicts = {
  readonly coverageNonDecreasing: boolean;
  readonly completeNonDecreasing: boolean;
  readonly charShareNonDecreasing: boolean;
  readonly hitsBounded: boolean;
  readonly charsBounded: boolean;
  readonly fullPoolCoverageAboveNinetyNine: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryLexicalPrefilterRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrefilterConfig;
  readonly lanes: readonly PrefilterLaneSummary[];
  readonly verdicts: PrefilterVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const PREFILTER_LIMITATIONS: readonly string[] = [
  'the recall is an upper bound on what a semantic reranker can recover after the lexical shortlist: it never measures the cosine reranker itself',
  'a shortlist of K chunks is the lexical retriever\'s own top-K under the same cortex store the dispatch arm opens, so the reading describes the treatment the record names',
  'evidence refs are annotated gold units (sessions for LongMemEval-S, dia ids for LoCoMo); a task with no annotated refs is excluded from the denominator',
  'embedding-character share prices candidate text only; provider tokenisation and batch discounts are not modelled',
];

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function meanOf(total: number, count: number): number {
  return count === 0 ? 0 : round4(total / count);
}

function refOfTurn(task: CortexLaneTask): { readonly refs: readonly string[]; readonly refAt: (index: number) => string } {
  if (task.benchmark === LONG_MEM_EVAL_LANE) {
    const lme = task as LongMemEvalTask;
    return {
      refs: lme.evidenceSessionIds,
      refAt: (index) => lme.history[index]!.sessionId,
    };
  }
  const locomo = task as LocomoTask;
  return {
    refs: locomo.evidence,
    refAt: (index) => locomo.history[index]!.diaId,
  };
}

/** The chunk index a stored memory id names; any other id is a contract defect. */
export function prefilterChunkIndexOf(taskId: string, id: string): number {
  const prefix = `${taskId}#m`;
  const index = Number(id.startsWith(prefix) ? id.slice(prefix.length) : Number.NaN);
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`hit id ${id} names no chunk of task ${taskId}`);
  }
  return index;
}

export function prefilterRefsInChunks(
  chunks: readonly LaneChunk[],
  indexes: Iterable<number>,
  refAt: (index: number) => string,
): Set<string> {
  const refs = new Set<string>();
  for (const index of indexes) {
    const chunk = chunks[index];
    if (chunk === undefined) throw new RangeError(`chunk index ${String(index)} is out of range`);
    for (const turn of chunk.turns) refs.add(refAt(turn));
  }
  return refs;
}

/**
 * Derive one task's prefilter row from the fixture and the cortex store.
 *
 * The store ingests the same window unit the default arm uses; each K is one lexical search with
 * the same stemmed query, so the readings differ only in the shortlist width.
 */
export async function derivePrefilterRow(
  lane: PrefilterLane,
  task: CortexLaneTask,
  config: PrefilterConfig = PREFILTER_CONFIG,
): Promise<PrefilterRow> {
  if (config.granularity !== 'window') {
    throw new RangeError(`prefilter granularity must be window, not ${String(config.granularity)}`);
  }
  const chunks = laneChunks(task, config.granularity, config.time, config.windowChars);
  const chunkChars = chunks.reduce((sum, chunk) => sum + chunk.statement.length, 0);
  const { refs, refAt } = refOfTurn(task);
  const pool = prefilterRefsInChunks(
    chunks,
    Array.from({ length: chunks.length }, (_, index) => index),
    refAt,
  );
  const fullCoveredRefs = refs.filter((ref) => pool.has(ref)).length;
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  const readings: PrefilterKRow[] = [];
  try {
    await ingestLaneTask(memory, task, config.granularity, config.time, config.windowChars);
    for (const k of config.ks) {
      const hits = await memory.search({
        task: CORTEX_LANE_TASK,
        text: task.question,
        namespace: task.id,
        limit: k,
        ...(config.stemming ? { stemming: true } : {}),
      });
      const indexes = hits.map((hit) => prefilterChunkIndexOf(task.id, hit.item.id));
      const covered = prefilterRefsInChunks(chunks, indexes, refAt);
      const coveredRefs = refs.filter((ref) => covered.has(ref)).length;
      readings.push({
        k,
        hits: hits.length,
        candidateChars: indexes.reduce((sum, index) => sum + chunks[index]!.statement.length, 0),
        coveredRefs,
        complete: refs.length > 0 && coveredRefs === refs.length,
      });
    }
  } finally {
    await memory.close();
  }
  return {
    lane,
    taskId: task.id,
    chunkCount: chunks.length,
    chunkChars,
    evidenceRefs: refs.length,
    fullCoveredRefs,
    readings,
  };
}

export async function derivePrefilterRows(
  lane: PrefilterLane,
  fixtureText: string,
  config: PrefilterConfig = PREFILTER_CONFIG,
): Promise<PrefilterRow[]> {
  const document = JSON.parse(fixtureText) as unknown;
  const tasks: readonly CortexLaneTask[] =
    lane === LONG_MEM_EVAL_LANE ? longMemEvalTasks(document) : locomoTasks(document);
  const rows: PrefilterRow[] = [];
  for (const task of tasks) rows.push(await derivePrefilterRow(lane, task, config));
  return rows;
}

function validateConfig(config: unknown): void {
  if (config === null || typeof config !== 'object') throw new RangeError('config must be an object');
  const value = config as Record<string, unknown>;
  if (value['granularity'] !== 'window') throw new RangeError('config.granularity must be window');
  if (!Number.isInteger(value['windowChars']) || (value['windowChars'] as number) < 1) {
    throw new RangeError('config.windowChars must be a positive integer');
  }
  if (typeof value['stemming'] !== 'boolean' || typeof value['time'] !== 'boolean') {
    throw new RangeError('config.stemming and config.time must be booleans');
  }
  const ks = value['ks'];
  if (
    !Array.isArray(ks) ||
    ks.length === 0 ||
    ks.some((k) => !Number.isInteger(k) || (k as number) < 1) ||
    ks.some((k, index) => index > 0 && (k as number) <= (ks[index - 1] as number))
  ) {
    throw new RangeError('config.ks must be strictly increasing positive integers');
  }
}

function validateLanes(lanes: unknown): void {
  if (!Array.isArray(lanes) || lanes.length === 0) throw new RangeError('lanes must be a non-empty list');
  for (const [index, raw] of lanes.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`lane ${index} must be an object`);
    const lane = raw as Record<string, unknown>;
    if (!(PREFILTER_LANES as readonly string[]).includes(String(lane['lane']))) {
      throw new RangeError(`lane ${index} has unknown lane '${String(lane['lane'])}'`);
    }
    const fixture = lane['fixture'] as Record<string, unknown> | undefined;
    if (
      fixture === undefined ||
      typeof fixture['sha256'] !== 'string' ||
      fixture['sha256'].length === 0 ||
      !Number.isInteger(fixture['tasks']) ||
      (fixture['tasks'] as number) < 1
    ) {
      throw new RangeError(`lane ${index}.fixture must carry sha256 and a positive task count`);
    }
  }
}

function validateRows(rows: unknown): readonly PrefilterRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(PREFILTER_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    if (typeof row['taskId'] !== 'string' || row['taskId'].length === 0) {
      throw new RangeError(`row ${index}.taskId must be a non-empty string`);
    }
    for (const field of ['chunkCount', 'chunkChars', 'evidenceRefs', 'fullCoveredRefs'] as const) {
      if (!Number.isInteger(row[field]) || (row[field] as number) < 0) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
    if ((row['fullCoveredRefs'] as number) > (row['evidenceRefs'] as number)) {
      throw new RangeError(`row ${index} covers more refs than it names`);
    }
    const readings = row['readings'];
    if (!Array.isArray(readings) || readings.length === 0) {
      throw new RangeError(`row ${index}.readings must be a non-empty list`);
    }
    for (const [readingIndex, rawReading] of readings.entries()) {
      if (rawReading === null || typeof rawReading !== 'object') {
        throw new RangeError(`row ${index}.readings[${readingIndex}] must be an object`);
      }
      const reading = rawReading as Record<string, unknown>;
      for (const field of ['k', 'hits', 'candidateChars', 'coveredRefs'] as const) {
        if (!Number.isInteger(reading[field]) || (reading[field] as number) < 0) {
          throw new RangeError(`row ${index}.readings[${readingIndex}].${field} must be a non-negative integer`);
        }
      }
      if (typeof reading['complete'] !== 'boolean') {
        throw new RangeError(`row ${index}.readings[${readingIndex}].complete must be a boolean`);
      }
    }
  }
  return rows as PrefilterRow[];
}

function requireStrings(value: unknown, name: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
}

export function validatePrefilterInput(input: unknown, expectedSha: string): PrefilterInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PREFILTER_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${PREFILTER_GATE_SCHEMA}`);
  }
  if (value['metric'] !== undefined && (typeof value['metric'] !== 'string' || value['metric'].length === 0)) {
    throw new RangeError('metric must be a non-empty string when present');
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (source === undefined || source === null || typeof source !== 'object') {
    throw new RangeError('source must be an object');
  }
  if (typeof source['path'] !== 'string' || source['path'].length === 0) {
    throw new RangeError('source.path must be a non-empty string');
  }
  if (source['sha256'] !== expectedSha) throw new RangeError('source.sha256 does not match fixture bytes');
  validateConfig(value['config']);
  validateLanes(value['lanes']);
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as PrefilterInput;
}

function laneSummary(lane: PrefilterLane, rows: readonly PrefilterRow[], ks: readonly number[]): PrefilterLaneSummary {
  const laneRows = rows.filter((row) => row.lane === lane);
  if (laneRows.length === 0) throw new RangeError(`lane '${lane}' has no rows`);
  const applicable = laneRows.filter((row) => row.evidenceRefs > 0);
  const evidenceRefs = applicable.reduce((sum, row) => sum + row.evidenceRefs, 0);
  const fullCoveredRefs = applicable.reduce((sum, row) => sum + row.fullCoveredRefs, 0);
  const chunkChars = applicable.reduce((sum, row) => sum + row.chunkChars, 0);
  const summaries: PrefilterKSummary[] = [];
  for (const k of ks) {
    let covered = 0;
    let complete = 0;
    let hits = 0;
    let candidateChars = 0;
    for (const row of applicable) {
      const reading = row.readings.find((entry) => entry.k === k);
      if (reading === undefined) throw new RangeError(`row ${row.taskId} carries no reading for k=${String(k)}`);
      covered += reading.coveredRefs;
      if (reading.complete) complete += 1;
      hits += reading.hits;
      candidateChars += reading.candidateChars;
    }
    summaries.push({
      k,
      applicable: applicable.length,
      evidenceRefs,
      evidenceCovered: covered,
      coverage: evidenceRefs === 0 ? 0 : round4(covered / evidenceRefs),
      complete,
      completeShare: meanOf(complete, applicable.length),
      meanHits: meanOf(hits, applicable.length),
      meanCandidateChars: Math.round(meanOf(candidateChars, applicable.length)),
      charShare: chunkChars === 0 ? 0 : round4(candidateChars / chunkChars),
    });
  }
  return {
    lane,
    tasks: laneRows.length,
    applicable: applicable.length,
    evidenceRefs,
    fullCoveredRefs,
    fullCoverage: evidenceRefs === 0 ? 0 : round4(fullCoveredRefs / evidenceRefs),
    meanChunks: meanOf(laneRows.reduce((sum, row) => sum + row.chunkCount, 0), laneRows.length),
    meanChunkChars: Math.round(
      meanOf(laneRows.reduce((sum, row) => sum + row.chunkChars, 0), laneRows.length),
    ),
    ks: summaries,
  };
}

export function buildMemoryLexicalPrefilterGate(input: PrefilterInput, expectedSha: string): MemoryLexicalPrefilterRecord {
  validatePrefilterInput(input, expectedSha);
  const configuredKs = PREFILTER_LANES.map((lane) => input.lanes.find((entry) => entry.lane === lane));
  if (configuredKs.some((entry) => entry === undefined)) {
    throw new RangeError('lanes must include every prefilter lane');
  }
  const lanes = PREFILTER_LANES.map((lane) => laneSummary(lane, input.rows, input.config.ks));
  const monotone = (values: readonly number[]): boolean =>
    values.every((value, index) => index === 0 || value >= values[index - 1]!);
  const coverageNonDecreasing = lanes.every((lane) => monotone(lane.ks.map((entry) => entry.coverage)));
  const completeNonDecreasing = lanes.every((lane) => monotone(lane.ks.map((entry) => entry.complete)));
  const charShareNonDecreasing = lanes.every((lane) => monotone(lane.ks.map((entry) => entry.charShare)));
  const hitsBounded = input.rows.every((row) =>
    row.readings.every((reading) => reading.hits <= Math.min(reading.k, row.chunkCount)),
  );
  const charsBounded = input.rows.every((row) =>
    row.readings.every((reading) => reading.candidateChars <= row.chunkChars),
  );
  const fullPoolCoverageAboveNinetyNine = lanes.every((lane) => lane.fullCoverage >= 0.99);
  const checks = {
    coverageNonDecreasing,
    completeNonDecreasing,
    charShareNonDecreasing,
    hitsBounded,
    charsBounded,
    fullPoolCoverageAboveNinetyNine,
  };
  return {
    schema: PREFILTER_GATE_SCHEMA,
    metric: input.metric ?? PREFILTER_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      granularity: input.config.granularity,
      windowChars: input.config.windowChars,
      stemming: input.config.stemming,
      time: input.config.time,
      ks: [...input.config.ks],
    },
    lanes,
    verdicts: {
      ...checks,
      replicationVerified: Object.values(checks).every((value) => value === true),
    },
    reference: input.reference,
    notes: input.notes,
    limitations: PREFILTER_LIMITATIONS,
  };
}

export function checkMemoryLexicalPrefilterGate(
  record: MemoryLexicalPrefilterRecord,
  input: PrefilterInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryLexicalPrefilterGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-lexical-prefilter: the record does not recompute from its inputs');
  }
}

export function memoryLexicalPrefilterLines(record: MemoryLexicalPrefilterRecord): string[] {
  const lines = record.lanes.map(
    (lane) =>
      `[memory-lexical-prefilter] lane=${lane.lane} tasks=${String(lane.tasks)} applicable=${String(lane.applicable)} chunksMean=${lane.meanChunks.toFixed(2)} chunkCharsMean=${String(lane.meanChunkChars)} fullCoverage=${lane.fullCoverage.toFixed(4)}`,
  );
  for (const lane of record.lanes) {
    for (const entry of lane.ks) {
      lines.push(
        `[memory-lexical-prefilter] lane=${lane.lane} k=${String(entry.k)} coverage=${entry.coverage.toFixed(4)} complete=${String(entry.complete)}/${String(entry.applicable)} completeShare=${entry.completeShare.toFixed(4)} meanHits=${entry.meanHits.toFixed(2)} charShare=${entry.charShare.toFixed(4)} meanCandidateChars=${String(entry.meanCandidateChars)}`,
      );
    }
  }
  lines.push(
    `[memory-lexical-prefilter] verdicts coverageNonDecreasing=${String(record.verdicts.coverageNonDecreasing)} completeNonDecreasing=${String(record.verdicts.completeNonDecreasing)} charShareNonDecreasing=${String(record.verdicts.charShareNonDecreasing)} hitsBounded=${String(record.verdicts.hitsBounded)} charsBounded=${String(record.verdicts.charsBounded)} fullPoolCoverageAboveNinetyNine=${String(record.verdicts.fullPoolCoverageAboveNinetyNine)} replicationVerified=${String(record.verdicts.replicationVerified)}`,
  );
  return lines;
}

export function prefilterSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}

/**
 * R394 — prefiltered semantic arm: what the lexical shortlist buys and what it costs on the full
 * LongMemEval-S split.
 *
 * ## The question this closes
 *
 * R392 measured the lexical prefilter offline: a stemmed BM25 top-32 shortlist holds 0.9652 of the
 * annotated evidence refs while naming 9.69% of the pool's characters. R384 measured what embedding
 * the whole pool costs: CNY 32.6643 for 500 tasks, against CNY 0.8014 of LLM calls. This gate
 * compares the paid full-split treatment that actually runs the prefilter
 * (`cortex-notes-window-stem-time-hybrid-pre32`: window default plus cosine at weight 0.5, embedding
 * only the top-32 lexical shortlist) against the lexical window default (R391) and the dense-pool
 * session hybrid reference (R384).
 *
 * The readings are computed from committed records, so a record whose accuracy, paired table, or
 * spend does not recompute from its fixture bytes is refused. No model, embedding or network call
 * is made.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const PREFILTER_ARM_GATE_SCHEMA = 'microglia.memory-prefilter-arm-gate/1';
export const PREFILTER_ARM_GATE_METRIC = 'memory-prefilter-arm@paired-accuracy-embedding-cost/1';

export const PREFILTER_ARM_CONFIG = {
  lane: 'longmemeval-s',
  baselineArm: 'cortex-notes-window-stem-time',
  treatmentArm: 'cortex-notes-window-stem-time-hybrid-pre32',
  denseArm: 'cortex-notes-session-stem-time-hybrid',
  prefilterK: 32,
  embeddingRateCnyPerMillionTokens: 0.5,
} as const;

export type PrefilterArmConfig = {
  readonly lane: string;
  readonly baselineArm: string;
  readonly treatmentArm: string;
  readonly denseArm: string;
  readonly prefilterK: number;
  readonly embeddingRateCnyPerMillionTokens: number;
};

export type PrefilterArmBilling = {
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCalls: number;
  readonly embeddingCny: number;
};

export type PrefilterArmRow = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly treatmentCorrect: boolean;
  readonly denseCorrect: boolean;
  readonly baselinePackChars: number;
  readonly baselinePackIds: number;
  readonly treatmentPackChars: number;
  readonly treatmentPackIds: number;
};

export type PrefilterProjection = {
  readonly record: string;
  readonly sha256: string;
  readonly lane: string;
  readonly k: number;
  readonly coverage: number;
  readonly completeShare: number;
  readonly charShare: number;
};

export type PrefilterArmGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrefilterArmConfig;
  readonly arms: {
    readonly baseline: PrefilterArmBilling;
    readonly treatment: PrefilterArmBilling;
    readonly dense: PrefilterArmBilling;
  };
  readonly prefilter: PrefilterProjection;
  readonly rows: readonly PrefilterArmRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PrefilterArmSummary = {
  readonly arm: string;
  readonly record: string;
  readonly planned: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly meanPackChars: number;
  readonly meanPackIds: number;
  readonly llmCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCny: number;
  readonly totalCny: number;
  readonly cnyPerTask: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
};

export type PrefilterPairedSummary = {
  readonly bothCorrect: number;
  readonly baselineOnly: number;
  readonly treatmentOnly: number;
  readonly bothWrong: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
  readonly baselineAccuracy: number;
  readonly treatmentAccuracy: number;
  readonly denseAccuracy: number;
};

export type PrefilterCostSummary = {
  readonly charShare: number;
  readonly denseEmbeddingTokens: number;
  readonly projectedTokens: number;
  readonly measuredTokens: number;
  readonly measuredOverProjected: number;
  readonly denseEmbeddingCny: number;
  readonly treatmentEmbeddingCny: number;
  readonly embeddingSavingCny: number;
  readonly savingMultiple: number;
  readonly denseTotalCny: number;
  readonly treatmentTotalCny: number;
  readonly baselineTotalCny: number;
};

export type PrefilterArmVerdicts = {
  readonly treatmentAccuracyAboveBaseline: boolean;
  readonly pairedDeltaSignificant: boolean;
  readonly embeddingBelowDenseReference: boolean;
  readonly totalBelowDenseTotal: boolean;
  readonly projectionWithinTwentyFivePercent: boolean;
  readonly coverageAboveNinety: boolean;
  readonly rowsAligned: boolean;
  readonly countsConsistent: boolean;
  readonly spendConsistent: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPrefilterArmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrefilterArmConfig;
  readonly prefilter: PrefilterProjection;
  readonly arms: {
    readonly baseline: PrefilterArmSummary;
    readonly treatment: PrefilterArmSummary;
    readonly dense: PrefilterArmSummary;
  };
  readonly paired: PrefilterPairedSummary;
  readonly cost: PrefilterCostSummary;
  readonly verdicts: PrefilterArmVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const PREFILTER_ARM_LIMITATIONS: readonly string[] = [
  'the baseline and treatment are full-split records scored through the harness judge arm; the dense reference is a different granularity (session) and a different round, so it calibrates spend rather than forming a second paired test',
  'the projection applies the R392 window-pool character share to the R384 session-granularity embedding bill: both pool the same transcript text but label chunks differently, so the ratio is a first-order model of token spend, not an exact identity',
  'the comparison is a mechanism reading on committed records, not an official leaderboard submission',
];

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function meanOf(total: number, count: number): number {
  return round4(total / count);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validateBilling(raw: unknown, name: string): PrefilterArmBilling {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${name} must be an object`);
  const value = raw as Record<string, unknown>;
  for (const field of ['record', 'sha256', 'arm'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`${name}.${field} must be a non-empty string`);
    }
  }
  for (const field of ['calls', 'promptTokens', 'completionTokens', 'embeddingTokens', 'embeddingCalls'] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`${name}.${field} must be a non-negative integer`);
  }
  for (const field of ['llmCny', 'embeddingCny'] as const) {
    if (!isNonNegativeNumber(value[field])) throw new RangeError(`${name}.${field} must be a non-negative number`);
  }
  return value as unknown as PrefilterArmBilling;
}

function validateConfig(raw: unknown): PrefilterArmConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['lane', 'baselineArm', 'treatmentArm', 'denseArm'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`config.${field} must be a non-empty string`);
    }
  }
  if (!isNonNegativeInteger(value['prefilterK']) || (value['prefilterK'] as number) < 1) {
    throw new RangeError('config.prefilterK must be a positive integer');
  }
  if (!isNonNegativeNumber(value['embeddingRateCnyPerMillionTokens']) || value['embeddingRateCnyPerMillionTokens'] === 0) {
    throw new RangeError('config.embeddingRateCnyPerMillionTokens must be a positive number');
  }
  return value as unknown as PrefilterArmConfig;
}

function validateProjection(raw: unknown): PrefilterProjection {
  if (raw === null || typeof raw !== 'object') throw new RangeError('prefilter must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['record', 'sha256', 'lane'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`prefilter.${field} must be a non-empty string`);
    }
  }
  if (!isNonNegativeInteger(value['k']) || (value['k'] as number) < 1) {
    throw new RangeError('prefilter.k must be a positive integer');
  }
  for (const field of ['coverage', 'completeShare', 'charShare'] as const) {
    const rate = value[field];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1) {
      throw new RangeError(`prefilter.${field} must be a rate in [0, 1]`);
    }
  }
  return value as unknown as PrefilterProjection;
}

function validateRows(raw: unknown): readonly PrefilterArmRow[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (seen.has(row['id'])) throw new RangeError(`row ${index} repeats id ${row['id']}`);
    seen.add(row['id']);
    for (const field of ['baselineCorrect', 'treatmentCorrect', 'denseCorrect'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
    for (const field of ['baselinePackChars', 'baselinePackIds', 'treatmentPackChars', 'treatmentPackIds'] as const) {
      if (!isNonNegativeInteger(row[field])) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
  }
  return raw as PrefilterArmRow[];
}

function requireStrings(value: unknown, name: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
}

export function validatePrefilterArmInput(input: unknown, expectedSha: string): PrefilterArmGateInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PREFILTER_ARM_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${PREFILTER_ARM_GATE_SCHEMA}`);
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
  const arms = value['arms'] as Record<string, unknown> | undefined;
  if (arms === undefined || arms === null || typeof arms !== 'object') {
    throw new RangeError('arms must be an object');
  }
  validateBilling(arms['baseline'], 'arms.baseline');
  validateBilling(arms['treatment'], 'arms.treatment');
  validateBilling(arms['dense'], 'arms.dense');
  validateProjection(value['prefilter']);
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as PrefilterArmGateInput;
}

function armSummary(
  billing: PrefilterArmBilling,
  rows: readonly PrefilterArmRow[],
  field: 'baseline' | 'treatment' | 'dense',
): PrefilterArmSummary {
  const planned = rows.length;
  const correct = rows.filter((row) =>
    field === 'baseline' ? row.baselineCorrect : field === 'treatment' ? row.treatmentCorrect : row.denseCorrect,
  ).length;
  const packChars = rows.map((row) =>
    field === 'baseline' ? row.baselinePackChars : field === 'treatment' ? row.treatmentPackChars : 0,
  );
  const packIds = rows.map((row) =>
    field === 'baseline' ? row.baselinePackIds : field === 'treatment' ? row.treatmentPackIds : 0,
  );
  const totalCny = round4(billing.llmCny + billing.embeddingCny);
  return {
    arm: billing.arm,
    record: billing.record,
    planned,
    correct,
    accuracy: round4(correct / planned),
    meanPackChars: meanOf(packChars.reduce((sum, value) => sum + value, 0), planned),
    meanPackIds: meanOf(packIds.reduce((sum, value) => sum + value, 0), planned),
    llmCny: billing.llmCny,
    embeddingTokens: billing.embeddingTokens,
    embeddingCny: billing.embeddingCny,
    totalCny,
    cnyPerTask: round4(totalCny / planned),
    calls: billing.calls,
    promptTokens: billing.promptTokens,
    completionTokens: billing.completionTokens,
  };
}

function pairedSummary(rows: readonly PrefilterArmRow[]): PrefilterPairedSummary {
  let bothCorrect = 0;
  let baselineOnly = 0;
  let treatmentOnly = 0;
  let bothWrong = 0;
  let denseCorrect = 0;
  for (const row of rows) {
    if (row.denseCorrect) denseCorrect += 1;
    if (row.baselineCorrect && row.treatmentCorrect) bothCorrect += 1;
    else if (row.baselineCorrect) baselineOnly += 1;
    else if (row.treatmentCorrect) treatmentOnly += 1;
    else bothWrong += 1;
  }
  const n = rows.length;
  const baselineAccuracy = round4((bothCorrect + baselineOnly) / n);
  const treatmentAccuracy = round4((bothCorrect + treatmentOnly) / n);
  return {
    bothCorrect,
    baselineOnly,
    treatmentOnly,
    bothWrong,
    gains: treatmentOnly,
    losses: baselineOnly,
    deltaPp: round4(((treatmentOnly - baselineOnly) / n) * 100),
    mcnemarP: round4(mcnemarExact(treatmentOnly, baselineOnly)),
    baselineAccuracy,
    treatmentAccuracy,
    denseAccuracy: round4(denseCorrect / n),
  };
}

function costSummary(input: PrefilterArmGateInput): PrefilterCostSummary {
  const denseEmbeddingTokens = input.arms.dense.embeddingTokens;
  const measuredTokens = input.arms.treatment.embeddingTokens;
  const projectedTokens = Math.round(denseEmbeddingTokens * input.prefilter.charShare);
  const denseEmbeddingCny = input.arms.dense.embeddingCny;
  const treatmentEmbeddingCny = input.arms.treatment.embeddingCny;
  const denseTotalCny = round4(input.arms.dense.llmCny + denseEmbeddingCny);
  const treatmentTotalCny = round4(input.arms.treatment.llmCny + treatmentEmbeddingCny);
  const baselineTotalCny = round4(input.arms.baseline.llmCny + input.arms.baseline.embeddingCny);
  return {
    charShare: input.prefilter.charShare,
    denseEmbeddingTokens,
    projectedTokens,
    measuredTokens,
    measuredOverProjected: projectedTokens === 0 ? 0 : round4(measuredTokens / projectedTokens),
    denseEmbeddingCny,
    treatmentEmbeddingCny,
    embeddingSavingCny: round4(denseEmbeddingCny - treatmentEmbeddingCny),
    savingMultiple: treatmentEmbeddingCny === 0 ? 0 : round4(denseEmbeddingCny / treatmentEmbeddingCny),
    denseTotalCny,
    treatmentTotalCny,
    baselineTotalCny,
  };
}

export function buildMemoryPrefilterArmGate(
  input: PrefilterArmGateInput,
  expectedSha: string,
): MemoryPrefilterArmRecord {
  validatePrefilterArmInput(input, expectedSha);
  const rows = input.rows;
  const baseline = armSummary(input.arms.baseline, rows, 'baseline');
  const treatment = armSummary(input.arms.treatment, rows, 'treatment');
  const dense = armSummary(input.arms.dense, rows, 'dense');
  const paired = pairedSummary(rows);
  const cost = costSummary(input);
  const rowsAligned =
    input.arms.baseline.arm === input.config.baselineArm &&
    input.arms.treatment.arm === input.config.treatmentArm &&
    input.arms.dense.arm === input.config.denseArm &&
    input.prefilter.k === input.config.prefilterK &&
    input.prefilter.lane === input.config.lane &&
    paired.bothCorrect + paired.baselineOnly + paired.treatmentOnly + paired.bothWrong === rows.length;
  const countsConsistent =
    baseline.correct === paired.bothCorrect + paired.baselineOnly &&
    treatment.correct === paired.bothCorrect + paired.treatmentOnly &&
    baseline.accuracy === paired.baselineAccuracy &&
    treatment.accuracy === paired.treatmentAccuracy &&
    dense.accuracy === paired.denseAccuracy;
  const spendConsistent =
    baseline.totalCny === cost.baselineTotalCny &&
    treatment.totalCny === cost.treatmentTotalCny &&
    dense.totalCny === cost.denseTotalCny &&
    round4((treatment.embeddingTokens * input.config.embeddingRateCnyPerMillionTokens) / 1_000_000) <=
      treatment.embeddingCny + 1;
  const projectionWithinTwentyFivePercent =
    cost.projectedTokens > 0 &&
    Math.abs(cost.measuredTokens - cost.projectedTokens) / cost.projectedTokens <= 0.25;
  const checks = {
    rowsAligned,
    countsConsistent,
    spendConsistent,
  };
  return {
    schema: PREFILTER_ARM_GATE_SCHEMA,
    metric: input.metric ?? PREFILTER_ARM_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      lane: input.config.lane,
      baselineArm: input.config.baselineArm,
      treatmentArm: input.config.treatmentArm,
      denseArm: input.config.denseArm,
      prefilterK: input.config.prefilterK,
      embeddingRateCnyPerMillionTokens: input.config.embeddingRateCnyPerMillionTokens,
    },
    prefilter: {
      record: input.prefilter.record,
      sha256: input.prefilter.sha256,
      lane: input.prefilter.lane,
      k: input.prefilter.k,
      coverage: input.prefilter.coverage,
      completeShare: input.prefilter.completeShare,
      charShare: input.prefilter.charShare,
    },
    arms: { baseline, treatment, dense },
    paired,
    cost,
    verdicts: {
      treatmentAccuracyAboveBaseline: paired.deltaPp > 0,
      pairedDeltaSignificant: paired.mcnemarP < 0.05,
      embeddingBelowDenseReference: treatment.embeddingCny < dense.embeddingCny,
      totalBelowDenseTotal: treatment.totalCny < dense.totalCny,
      projectionWithinTwentyFivePercent,
      coverageAboveNinety: input.prefilter.coverage >= 0.9,
      ...checks,
      replicationVerified: Object.values(checks).every((value) => value === true),
    },
    reference: [...input.reference],
    notes: [...input.notes],
    limitations: [...PREFILTER_ARM_LIMITATIONS],
  };
}

export function checkMemoryPrefilterArmGate(
  record: MemoryPrefilterArmRecord,
  input: PrefilterArmGateInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== PREFILTER_ARM_GATE_SCHEMA) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPrefilterArmGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-prefilter-arm: the record does not recompute from its inputs');
  }
}

export function memoryPrefilterArmLines(record: MemoryPrefilterArmRecord): string[] {
  const lines: string[] = [];
  for (const arm of [record.arms.baseline, record.arms.treatment, record.arms.dense]) {
    lines.push(
      `[memory-prefilter-arm] arm=${arm.arm} correct=${String(arm.correct)}/${String(arm.planned)} accuracy=${arm.accuracy.toFixed(4)} meanPackChars=${arm.meanPackChars.toFixed(2)} llmCny=${arm.llmCny.toFixed(4)} embeddingTokens=${String(arm.embeddingTokens)} embeddingCny=${arm.embeddingCny.toFixed(4)} totalCny=${arm.totalCny.toFixed(4)}`,
    );
  }
  lines.push(
    `[memory-prefilter-arm] paired bothCorrect=${String(record.paired.bothCorrect)} baselineOnly=${String(record.paired.baselineOnly)} treatmentOnly=${String(record.paired.treatmentOnly)} bothWrong=${String(record.paired.bothWrong)} deltaPp=${record.paired.deltaPp.toFixed(4)} mcnemarP=${record.paired.mcnemarP.toFixed(4)} denseAccuracy=${record.paired.denseAccuracy.toFixed(4)}`,
  );
  lines.push(
    `[memory-prefilter-arm] cost charShare=${record.cost.charShare.toFixed(4)} projectedTokens=${String(record.cost.projectedTokens)} measuredTokens=${String(record.cost.measuredTokens)} measuredOverProjected=${record.cost.measuredOverProjected.toFixed(4)} savingCny=${record.cost.embeddingSavingCny.toFixed(4)} savingMultiple=${record.cost.savingMultiple.toFixed(4)}`,
  );
  const v = record.verdicts;
  lines.push(
    `[memory-prefilter-arm] verdicts treatmentAccuracyAboveBaseline=${String(v.treatmentAccuracyAboveBaseline)} pairedDeltaSignificant=${String(v.pairedDeltaSignificant)} embeddingBelowDenseReference=${String(v.embeddingBelowDenseReference)} totalBelowDenseTotal=${String(v.totalBelowDenseTotal)} projectionWithinTwentyFivePercent=${String(v.projectionWithinTwentyFivePercent)} coverageAboveNinety=${String(v.coverageAboveNinety)} rowsAligned=${String(v.rowsAligned)} countsConsistent=${String(v.countsConsistent)} spendConsistent=${String(v.spendConsistent)} replicationVerified=${String(v.replicationVerified)}`,
  );
  return lines;
}

export function prefilterArmSourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}

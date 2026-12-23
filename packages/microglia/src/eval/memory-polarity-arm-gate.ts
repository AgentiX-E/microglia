/**
 * R395 — read-side polarity arm: paired accuracy on the full LongMemEval-S split.
 *
 * ## What this gate grades
 *
 * R395 ships the read-side polarity policy (`memory/polarity-read.ts`) and the cortex arm preset
 * `cortex-notes-window-stem-time-polarity` that applies it to the LongMemEval-S window default. The
 * offline gate (`memory-polarity-read-gate`) proved the policy parses every dated line, frames every
 * question and lifts the gold-bearing note's rank; this gate is the paid counterpart: the
 * full 500-task record of the treatment arm paired against the committed R391 default-arm record,
 * with the `knowledge-update` stratum reported separately.
 *
 * The pairing is exact McNemar on the 2x2 table, recomputed from per-task booleans; `stratum` rows
 * are the 78 knowledge-update tasks the R393 fixture names. Cost is the recorded LLM bill of each
 * record (no embedding in either arm). No model, embedding or network call is made.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const POLARITY_ARM_GATE_SCHEMA = 'microglia.memory-polarity-arm-gate/1';
export const POLARITY_ARM_GATE_METRIC = 'memory-polarity-arm@paired-accuracy-stratum/1';

export type PolarityArmConfig = {
  readonly lane: string;
  readonly baselineArm: string;
  readonly treatmentArm: string;
  readonly stratum: string;
};

export const POLARITY_ARM_CONFIG: PolarityArmConfig = {
  lane: 'longmemeval-s',
  baselineArm: 'cortex-notes-window-stem-time',
  treatmentArm: 'cortex-notes-window-stem-time-polarity',
  stratum: 'knowledge-update',
};

/** The embedding rate both records are checked against when any embedding is billed. */
export const POLARITY_EMBEDDING_RATE_CNY_PER_MILLION_TOKENS = 0.5;

export type PolarityArmBilling = {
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

export type PolarityArmRow = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly treatmentCorrect: boolean;
  readonly stratum: boolean;
};

export type PolarityArmGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityArmConfig;
  readonly arms: { readonly baseline: PolarityArmBilling; readonly treatment: PolarityArmBilling };
  readonly rows: readonly PolarityArmRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PolarityArmSummary = {
  readonly arm: string;
  readonly record: string;
  readonly planned: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCny: number;
  readonly totalCny: number;
  readonly cnyPerTask: number;
};

export type PolarityPairedSummary = {
  readonly n: number;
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
};

export type PolarityStratumSummary = PolarityPairedSummary & { readonly stratum: string };

export type PolarityCostSummary = {
  readonly baselineTotalCny: number;
  readonly treatmentTotalCny: number;
  readonly extraCny: number;
  readonly extraCnyPerTask: number;
  readonly promptGrowthShare: number;
  readonly completionGrowthShare: number;
};

export type PolarityArmVerdicts = {
  readonly treatmentAccuracyAboveBaseline: boolean;
  readonly pairedDeltaSignificant: boolean;
  readonly stratumAccuracyAboveBaseline: boolean;
  readonly stratumDeltaSignificant: boolean;
  readonly strataConsistent: boolean;
  readonly noEmbeddingBilled: boolean;
  readonly promptOverheadBelowFivePercent: boolean;
  readonly rowsAligned: boolean;
  readonly spendConsistent: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPolarityArmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityArmConfig;
  readonly arms: {
    readonly baseline: PolarityArmSummary;
    readonly treatment: PolarityArmSummary;
  };
  readonly paired: PolarityPairedSummary;
  readonly stratum: PolarityStratumSummary;
  readonly cost: PolarityCostSummary;
  readonly verdicts: PolarityArmVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const POLARITY_ARM_LIMITATIONS: readonly string[] = [
  'the baseline and treatment are full-split records scored through the harness judge arm on the same fixture, model and ceiling; a delta is a mechanism reading, not an official leaderboard submission',
  'the treatment changes only the read side (frame line and order of up to three dated notes); ingestion, retrieval depth, budget and the retrieved rows are the default arm\'s',
  'the stratum is the 78 knowledge-update tasks named by the R393 fixture; its McNemar test has low power at that size and is reported with the overall test rather than alone',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validateBilling(raw: unknown, name: string): PolarityArmBilling {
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
  return value as unknown as PolarityArmBilling;
}

function validateConfig(raw: unknown): PolarityArmConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['lane', 'baselineArm', 'treatmentArm', 'stratum'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`config.${field} must be a non-empty string`);
    }
  }
  return value as unknown as PolarityArmConfig;
}

function validateRows(raw: unknown): readonly PolarityArmRow[] {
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
    for (const field of ['baselineCorrect', 'treatmentCorrect', 'stratum'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
  }
  return raw as PolarityArmRow[];
}

function requireStrings(value: unknown, name: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
}

export function validatePolarityArmInput(input: unknown, expectedSha: string): PolarityArmGateInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== POLARITY_ARM_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${POLARITY_ARM_GATE_SCHEMA}`);
  }
  if (value['metric'] !== undefined && (typeof value['metric'] !== 'string' || value['metric'].length === 0)) {
    throw new RangeError('metric must be a non-empty string when present');
  }
  const source = value['source'];
  if (source === null || typeof source !== 'object') throw new RangeError('source must be an object');
  const sourceValue = source as Record<string, unknown>;
  if (typeof sourceValue['path'] !== 'string' || sourceValue['path'].length === 0) {
    throw new RangeError('source.path must be a non-empty string');
  }
  if (sourceValue['sha256'] !== expectedSha) throw new RangeError('source.sha256 does not match fixture bytes');
  validateConfig(value['config']);
  const arms = value['arms'];
  if (arms === null || typeof arms !== 'object') throw new RangeError('arms must be an object');
  const armValue = arms as Record<string, unknown>;
  validateBilling(armValue['baseline'], 'arms.baseline');
  validateBilling(armValue['treatment'], 'arms.treatment');
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as PolarityArmGateInput;
}

function armSummary(billing: PolarityArmBilling, rows: readonly PolarityArmRow[], field: 'baseline' | 'treatment'): PolarityArmSummary {
  const wanted = field === 'baseline' ? 'baselineCorrect' : 'treatmentCorrect';
  const correct = rows.filter((row) => row[wanted]).length;
  const totalCny = round4(billing.llmCny + billing.embeddingCny);
  return {
    arm: billing.arm,
    record: billing.record,
    planned: rows.length,
    correct,
    accuracy: round4(correct / rows.length),
    calls: billing.calls,
    promptTokens: billing.promptTokens,
    completionTokens: billing.completionTokens,
    llmCny: billing.llmCny,
    embeddingTokens: billing.embeddingTokens,
    embeddingCny: billing.embeddingCny,
    totalCny,
    cnyPerTask: round4(totalCny / rows.length),
  };
}

function pairedSummary(rows: readonly PolarityArmRow[]): PolarityPairedSummary {
  const bothCorrect = rows.filter((row) => row.baselineCorrect && row.treatmentCorrect).length;
  const baselineOnly = rows.filter((row) => row.baselineCorrect && !row.treatmentCorrect).length;
  const treatmentOnly = rows.filter((row) => !row.baselineCorrect && row.treatmentCorrect).length;
  const bothWrong = rows.length - bothCorrect - baselineOnly - treatmentOnly;
  const baselineCorrect = bothCorrect + baselineOnly;
  const treatmentCorrect = bothCorrect + treatmentOnly;
  return {
    n: rows.length,
    bothCorrect,
    baselineOnly,
    treatmentOnly,
    bothWrong,
    gains: treatmentOnly,
    losses: baselineOnly,
    deltaPp: round4(((treatmentCorrect - baselineCorrect) / rows.length) * 100),
    mcnemarP: round4(mcnemarExact(treatmentOnly, baselineOnly)),
    baselineAccuracy: round4(baselineCorrect / rows.length),
    treatmentAccuracy: round4(treatmentCorrect / rows.length),
  };
}

export function buildMemoryPolarityArmGate(input: PolarityArmGateInput, expectedSha: string): MemoryPolarityArmRecord {
  validatePolarityArmInput(input, expectedSha);
  const baseline = armSummary(input.arms.baseline, input.rows, 'baseline');
  const treatment = armSummary(input.arms.treatment, input.rows, 'treatment');
  const paired = pairedSummary(input.rows);
  const stratumRows = input.rows.filter((row) => row.stratum);
  const stratum: PolarityStratumSummary = {
    stratum: input.config.stratum,
    ...(stratumRows.length === 0
      ? {
          n: 0,
          bothCorrect: 0,
          baselineOnly: 0,
          treatmentOnly: 0,
          bothWrong: 0,
          gains: 0,
          losses: 0,
          deltaPp: 0,
          mcnemarP: 1,
          baselineAccuracy: 0,
          treatmentAccuracy: 0,
        }
      : pairedSummary(stratumRows)),
  };
  const cost: PolarityCostSummary = {
    baselineTotalCny: baseline.totalCny,
    treatmentTotalCny: treatment.totalCny,
    extraCny: round4(treatment.totalCny - baseline.totalCny),
    extraCnyPerTask: round4((treatment.totalCny - baseline.totalCny) / input.rows.length),
    promptGrowthShare: round4((treatment.promptTokens - baseline.promptTokens) / baseline.promptTokens),
    completionGrowthShare: round4(
      (treatment.completionTokens - baseline.completionTokens) / baseline.completionTokens,
    ),
  };
  const rowsAligned = input.arms.baseline.arm === input.config.baselineArm &&
    input.arms.treatment.arm === input.config.treatmentArm;
  const spendConsistent =
    round4(input.arms.baseline.llmCny + input.arms.baseline.embeddingCny) === baseline.totalCny &&
    round4(input.arms.treatment.llmCny + input.arms.treatment.embeddingCny) === treatment.totalCny;
  const strataConsistent = paired.n === stratum.n + input.rows.filter((row) => !row.stratum).length;
  const verdicts: PolarityArmVerdicts = {
    treatmentAccuracyAboveBaseline: treatment.accuracy > baseline.accuracy,
    pairedDeltaSignificant: paired.mcnemarP < 0.05,
    stratumAccuracyAboveBaseline: stratum.treatmentAccuracy > stratum.baselineAccuracy,
    stratumDeltaSignificant: stratum.mcnemarP < 0.05,
    strataConsistent,
    noEmbeddingBilled: treatment.embeddingTokens === 0 && treatment.embeddingCny === 0,
    promptOverheadBelowFivePercent: cost.promptGrowthShare < 0.05,
    rowsAligned,
    spendConsistent,
    replicationVerified: rowsAligned && spendConsistent && strataConsistent,
  };
  return {
    schema: POLARITY_ARM_GATE_SCHEMA,
    metric: input.metric ?? POLARITY_ARM_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: { ...input.config },
    arms: { baseline, treatment },
    paired,
    stratum,
    cost,
    verdicts,
    reference: input.reference,
    notes: input.notes,
    limitations: POLARITY_ARM_LIMITATIONS,
  };
}

export function checkMemoryPolarityArmGate(
  record: MemoryPolarityArmRecord,
  input: PolarityArmGateInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPolarityArmGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-polarity-arm: the record does not recompute from its inputs');
  }
}

export function memoryPolarityArmLines(record: MemoryPolarityArmRecord): string[] {
  const baseline = record.arms.baseline;
  const treatment = record.arms.treatment;
  const paired = record.paired;
  const stratum = record.stratum;
  const cost = record.cost;
  const lines = [
    `[memory-polarity-arm] baseline=${baseline.arm} correct=${String(baseline.correct)}/${String(baseline.planned)}=${baseline.accuracy.toFixed(4)} llmCny=${baseline.llmCny.toFixed(4)} totalCny=${baseline.totalCny.toFixed(4)}`,
    `[memory-polarity-arm] treatment=${treatment.arm} correct=${String(treatment.correct)}/${String(treatment.planned)}=${treatment.accuracy.toFixed(4)} llmCny=${treatment.llmCny.toFixed(4)} embeddingCny=${treatment.embeddingCny.toFixed(4)} totalCny=${treatment.totalCny.toFixed(4)}`,
    `[memory-polarity-arm] paired n=${String(paired.n)} bothCorrect=${String(paired.bothCorrect)} baselineOnly=${String(paired.baselineOnly)} treatmentOnly=${String(paired.treatmentOnly)} bothWrong=${String(paired.bothWrong)} deltaPp=${paired.deltaPp.toFixed(2)} mcnemarP=${String(paired.mcnemarP)}`,
    `[memory-polarity-arm] stratum=${stratum.stratum} n=${String(stratum.n)} baseline=${stratum.baselineAccuracy.toFixed(4)} treatment=${stratum.treatmentAccuracy.toFixed(4)} bothCorrect=${String(stratum.bothCorrect)} baselineOnly=${String(stratum.baselineOnly)} treatmentOnly=${String(stratum.treatmentOnly)} bothWrong=${String(stratum.bothWrong)} deltaPp=${stratum.deltaPp.toFixed(2)} mcnemarP=${String(stratum.mcnemarP)}`,
    `[memory-polarity-arm] cost baselineTotal=${cost.baselineTotalCny.toFixed(4)} treatmentTotal=${cost.treatmentTotalCny.toFixed(4)} extra=${cost.extraCny.toFixed(4)} extraPerTask=${cost.extraCnyPerTask.toFixed(6)} promptGrowthShare=${cost.promptGrowthShare.toFixed(4)} completionGrowthShare=${cost.completionGrowthShare.toFixed(4)}`,
  ];
  const v = record.verdicts;
  lines.push(
    `[memory-polarity-arm] verdicts treatmentAccuracyAboveBaseline=${String(v.treatmentAccuracyAboveBaseline)} pairedDeltaSignificant=${String(v.pairedDeltaSignificant)} stratumAccuracyAboveBaseline=${String(v.stratumAccuracyAboveBaseline)} stratumDeltaSignificant=${String(v.stratumDeltaSignificant)} strataConsistent=${String(v.strataConsistent)} noEmbeddingBilled=${String(v.noEmbeddingBilled)} promptOverheadBelowFivePercent=${String(v.promptOverheadBelowFivePercent)} rowsAligned=${String(v.rowsAligned)} spendConsistent=${String(v.spendConsistent)} replicationVerified=${String(v.replicationVerified)}`,
  );
  return lines;
}

export function polarityArmSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

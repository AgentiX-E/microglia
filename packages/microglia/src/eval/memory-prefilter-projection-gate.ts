/**
 * R396 — prefilter cost projections for the two lanes that do not have a paid prefilter reading.
 *
 * ## Why a gate instead of two more paid runs
 *
 * R394 measured the prefiltered semantic arm on LongMemEval-S: the top-32 lexical shortlist raised
 * accuracy by 2pp over the lexical window default (396 vs 386 of 500, exact McNemar p = 0.1214, not
 * significant) and cost CNY 5.5809 against the dense session arm's CNY 33.4657. Two candidates were
 * left open as cheap follow-ups:
 *
 *   - **LongMemEval-S at K=16**. R392 measured the top-16 shortlist at 0.9241 evidence recall for
 *     4.79% of the pool's characters against the top-32's 0.9652 for 9.69%. A smaller shortlist would
 *     trim the embedding bill further, but its recall ceiling is lower and the K=32 tier's accuracy
 *     gain was not significant.
 *   - **LoCoMo with the prefilter**. The committed R384 full-split hybrid record embedded only
 *     410,340 tokens (CNY 0.2052) because the LoCoMo conversation pool is small; prefilters would
 *     act on a bill that is already a few percent of the run, and R384's semantic arm answered 948 of
 *     1,986 (0.4773) against the R392 lexical default's 1,047 (0.5272).
 *
 * This gate joins the committed records (R392 lexical readings, R394 prefilter arm, R384 hybrid
 * LoCoMo, R392 window LoCoMo) and projects the cheaper tier and the LoCoMo prefilter from the
 * measured character shares. It makes no model, embedding or network call; its verdicts decide
 * whether either paid follow-up is worth buying. The character share is a linear proxy for the
 * embedding bill — it assumes tokens track characters across the shortlist — and that limitation is
 * carried in the record.
 */
import { createHash } from 'node:crypto';

export const PROJECTION_GATE_SCHEMA = 'microglia.memory-prefilter-projection-gate/1';
export const PROJECTION_GATE_METRIC = 'memory-prefilter-projection@cost-saving/1';

export type ProjectionConfig = {
  /** The embedding rate both paid records were billed at, CNY per million tokens. */
  readonly embeddingRateCnyPerMillionTokens: number;
  /** The saving share below which a cheaper arm is not worth another paid run. */
  readonly maxSavingShare: number;
};

export const PROJECTION_CONFIG: ProjectionConfig = {
  embeddingRateCnyPerMillionTokens: 0.5,
  maxSavingShare: 0.05,
};

export type ProjectionSource = {
  readonly label: string;
  readonly path: string;
  readonly sha256: string;
};

export type ProjectionKsInput = {
  readonly k: number;
  readonly coverage: number;
  readonly charShare: number;
};

export type LmeProjectionInput = {
  readonly lane: 'longmemeval-s';
  readonly tasks: number;
  readonly paidK: number;
  readonly paidCharShare: number;
  readonly paidCoverage: number;
  readonly paidSemanticAccuracy: number;
  readonly baselineAccuracy: number;
  readonly paidPairedP: number;
  readonly paidEmbeddingTokens: number;
  readonly paidEmbeddingCny: number;
  readonly paidLlmCny: number;
  readonly cheaperK: number;
  readonly cheaperCharShare: number;
  readonly cheaperCoverage: number;
};

export type LocomoProjectionInput = {
  readonly lane: 'locomo10';
  readonly tasks: number;
  readonly defaultAccuracy: number;
  readonly semanticAccuracy: number;
  readonly poolEmbeddingTokens: number;
  readonly poolEmbeddingCny: number;
  readonly llmCny: number;
  readonly ks: readonly ProjectionKsInput[];
};

export type ProjectionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ProjectionConfig;
  readonly sources: readonly ProjectionSource[];
  readonly longmemeval: LmeProjectionInput;
  readonly locomo: LocomoProjectionInput;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type LmeProjectionReading = {
  readonly paidTotalCny: number;
  readonly cheaperEmbeddingTokens: number;
  readonly cheaperEmbeddingCny: number;
  readonly cheaperTotalCny: number;
  readonly savingCny: number;
  readonly savingShare: number;
  readonly coverageLossPp: number;
  readonly deltaAccuracyPp: number;
};

export type LocomoKsReading = {
  readonly k: number;
  readonly coverage: number;
  readonly charShare: number;
  readonly projectedEmbeddingCny: number;
  readonly totalCny: number;
  readonly savingCny: number;
  readonly savingShare: number;
};

export type LocomoProjectionReading = {
  readonly fullPoolTotalCny: number;
  readonly semanticGapPp: number;
  readonly maxSavingCny: number;
  readonly maxSavingShare: number;
  readonly ks: readonly LocomoKsReading[];
};

export type ProjectionVerdicts = {
  readonly paidTierGainSignificant: boolean;
  readonly cheaperTierSavesCost: boolean;
  readonly cheaperTierLosesCoverage: boolean;
  readonly cheaperTierWorthPaying: boolean;
  readonly semanticArmTrailsDefault: boolean;
  readonly maxSavingBelowOneCny: boolean;
  readonly maxSavingShareBelowThreshold: boolean;
  readonly paidPrefilterJustified: boolean;
  readonly rateMatchesBilling: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPrefilterProjectionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ProjectionConfig;
  readonly sources: readonly ProjectionSource[];
  readonly readings: {
    readonly longmemeval: LmeProjectionReading;
    readonly locomo: LocomoProjectionReading;
  };
  readonly verdicts: ProjectionVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const PROJECTION_LIMITATIONS: readonly string[] = [
  'character share is a linear proxy for the embedding token bill; a shortlist whose notes are denser or sparser than the pool average moves the projection',
  'the LongMemEval-S K=16 accuracy is unmeasured: the projection bounds its recall ceiling only, by the R392 lexical coverage',
  'the LoCoMo comparison is across two different records and arms (R392 lexical window default vs R384 semantic window arm), not a same-record paired ablation',
  'no model, embedding or network call is made; this gate only decides whether a paid follow-up is worth buying',
];

const SHA256 = /^[0-9a-f]{64}$/;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function validateConfig(config: unknown): void {
  if (config === null || typeof config !== 'object') throw new RangeError('config must be an object');
  const value = config as Record<string, unknown>;
  if (value['embeddingRateCnyPerMillionTokens'] !== PROJECTION_CONFIG.embeddingRateCnyPerMillionTokens) {
    throw new RangeError('config.embeddingRateCnyPerMillionTokens must match the committed rate');
  }
  if (value['maxSavingShare'] !== PROJECTION_CONFIG.maxSavingShare) {
    throw new RangeError('config.maxSavingShare must match the committed threshold');
  }
}

function validateSources(sources: unknown): readonly ProjectionSource[] {
  if (!Array.isArray(sources) || sources.length === 0) throw new RangeError('sources must be a non-empty list');
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`sources[${index}] must be an object`);
    const source = raw as Record<string, unknown>;
    for (const field of ['label', 'path'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`sources[${index}].${field} must be a non-empty string`);
      }
    }
    if (typeof source['sha256'] !== 'string' || !SHA256.test(source['sha256'] as string)) {
      throw new RangeError(`sources[${index}].sha256 must be a sha256 hex digest`);
    }
  }
  return sources as ProjectionSource[];
}

function unitNumber(value: unknown, label: string, options: { readonly open?: boolean } = {}): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  if (value < 0 || value > 1 || (options.open === true && value === 0)) {
    throw new RangeError(`${label} must be in (0, 1]`);
  }
}

function positiveNumber(value: unknown, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive number`);
  }
}

function validateLongmemeval(value: unknown): void {
  if (value === null || typeof value !== 'object') throw new RangeError('longmemeval must be an object');
  const lme = value as Record<string, unknown>;
  if (lme['lane'] !== 'longmemeval-s') throw new RangeError("longmemeval.lane must be 'longmemeval-s'");
  for (const field of ['tasks', 'paidK', 'cheaperK'] as const) {
    if (typeof lme[field] !== 'number' || !Number.isInteger(lme[field]) || (lme[field] as number) < 1) {
      throw new RangeError(`longmemeval.${field} must be a positive integer`);
    }
  }
  for (const field of ['paidCharShare', 'cheaperCharShare'] as const) {
    unitNumber(lme[field], `longmemeval.${field}`, { open: true });
  }
  for (const field of ['paidCoverage', 'cheaperCoverage', 'paidSemanticAccuracy', 'baselineAccuracy', 'paidPairedP'] as const) {
    unitNumber(lme[field], `longmemeval.${field}`);
  }
  for (const field of ['paidEmbeddingTokens', 'paidEmbeddingCny', 'paidLlmCny'] as const) {
    positiveNumber(lme[field], `longmemeval.${field}`);
  }
}

function validateLocomo(value: unknown): void {
  if (value === null || typeof value !== 'object') throw new RangeError('locomo must be an object');
  const locomo = value as Record<string, unknown>;
  if (locomo['lane'] !== 'locomo10') throw new RangeError("locomo.lane must be 'locomo10'");
  if (typeof locomo['tasks'] !== 'number' || !Number.isInteger(locomo['tasks']) || locomo['tasks'] < 1) {
    throw new RangeError('locomo.tasks must be a positive integer');
  }
  unitNumber(locomo['defaultAccuracy'], 'locomo.defaultAccuracy');
  unitNumber(locomo['semanticAccuracy'], 'locomo.semanticAccuracy');
  for (const field of ['poolEmbeddingTokens', 'poolEmbeddingCny', 'llmCny'] as const) {
    positiveNumber(locomo[field], `locomo.${field}`);
  }
  const ks = locomo['ks'];
  if (!Array.isArray(ks) || ks.length === 0) throw new RangeError('locomo.ks must be a non-empty list');
  for (const [index, raw] of ks.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`locomo.ks[${index}] must be an object`);
    const row = raw as Record<string, unknown>;
    if (typeof row['k'] !== 'number' || !Number.isInteger(row['k']) || row['k'] < 1) {
      throw new RangeError(`locomo.ks[${index}].k must be a positive integer`);
    }
    unitNumber(row['coverage'], `locomo.ks[${index}].coverage`);
    unitNumber(row['charShare'], `locomo.ks[${index}].charShare`, { open: true });
  }
}

function validateStringList(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

export function validateProjectionInput(input: unknown, expectedSha: string): ProjectionInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PROJECTION_GATE_SCHEMA) throw new RangeError(`schema must be ${PROJECTION_GATE_SCHEMA}`);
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
  validateSources(value['sources']);
  validateLongmemeval(value['longmemeval']);
  validateLocomo(value['locomo']);
  validateStringList(value['reference'], 'reference');
  validateStringList(value['notes'], 'notes');
  return value as ProjectionInput;
}

function lmeReading(lme: LmeProjectionInput): LmeProjectionReading {
  const ratio = lme.cheaperCharShare / lme.paidCharShare;
  const paidTotalCny = round4(lme.paidEmbeddingCny + lme.paidLlmCny);
  const cheaperEmbeddingTokens = Math.round(lme.paidEmbeddingTokens * ratio);
  const cheaperEmbeddingCny = round4(lme.paidEmbeddingCny * ratio);
  const cheaperTotalCny = round4(cheaperEmbeddingCny + lme.paidLlmCny);
  const savingCny = round4(paidTotalCny - cheaperTotalCny);
  return {
    paidTotalCny,
    cheaperEmbeddingTokens,
    cheaperEmbeddingCny,
    cheaperTotalCny,
    savingCny,
    savingShare: round4(savingCny / paidTotalCny),
    coverageLossPp: round4((lme.paidCoverage - lme.cheaperCoverage) * 100),
    deltaAccuracyPp: round4((lme.paidSemanticAccuracy - lme.baselineAccuracy) * 100),
  };
}

function locomoReading(locomo: LocomoProjectionInput): LocomoProjectionReading {
  const fullPoolTotalCny = round4(locomo.poolEmbeddingCny + locomo.llmCny);
  const rows: LocomoKsReading[] = locomo.ks.map((row) => {
    const projectedEmbeddingCny = round4(locomo.poolEmbeddingCny * row.charShare);
    const savingCny = round4(locomo.poolEmbeddingCny - projectedEmbeddingCny);
    return {
      k: row.k,
      coverage: row.coverage,
      charShare: row.charShare,
      projectedEmbeddingCny,
      totalCny: round4(projectedEmbeddingCny + locomo.llmCny),
      savingCny,
      savingShare: round4(savingCny / fullPoolTotalCny),
    };
  });
  const savings = rows.map((row) => row.savingCny);
  const shares = rows.map((row) => row.savingShare);
  return {
    fullPoolTotalCny,
    semanticGapPp: round4((locomo.defaultAccuracy - locomo.semanticAccuracy) * 100),
    maxSavingCny: Math.max(...savings),
    maxSavingShare: Math.max(...shares),
    ks: rows,
  };
}

function rateMatches(rate: number, tokens: number, cny: number): boolean {
  return round4((tokens * rate) / 1_000_000) === cny;
}

export function buildMemoryPrefilterProjectionGate(
  input: ProjectionInput,
  expectedSha: string,
): MemoryPrefilterProjectionRecord {
  validateProjectionInput(input, expectedSha);
  const lme = lmeReading(input.longmemeval);
  const locomo = locomoReading(input.locomo);
  const paidTierGainSignificant = input.longmemeval.paidPairedP < 0.05;
  const cheaperTierSavesCost = lme.savingCny > 0;
  const cheaperTierLosesCoverage = lme.coverageLossPp > 0;
  const semanticArmTrailsDefault = locomo.semanticGapPp > 0;
  const maxSavingBelowOneCny = locomo.maxSavingCny < 1;
  const maxSavingShareBelowThreshold = locomo.maxSavingShare < input.config.maxSavingShare;
  const rateMatchesBilling =
    rateMatches(
      input.config.embeddingRateCnyPerMillionTokens,
      input.longmemeval.paidEmbeddingTokens,
      input.longmemeval.paidEmbeddingCny,
    ) &&
    rateMatches(
      input.config.embeddingRateCnyPerMillionTokens,
      input.locomo.poolEmbeddingTokens,
      input.locomo.poolEmbeddingCny,
    );
  const cheaperTierWorthPaying = cheaperTierSavesCost && !cheaperTierLosesCoverage && paidTierGainSignificant;
  const paidPrefilterJustified =
    !semanticArmTrailsDefault && !maxSavingShareBelowThreshold;
  const integrity = rateMatchesBilling && lme.cheaperEmbeddingTokens <= input.longmemeval.paidEmbeddingTokens;
  return {
    schema: PROJECTION_GATE_SCHEMA,
    metric: input.metric ?? PROJECTION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: { ...input.config },
    sources: input.sources,
    readings: { longmemeval: lme, locomo },
    verdicts: {
      paidTierGainSignificant,
      cheaperTierSavesCost,
      cheaperTierLosesCoverage,
      cheaperTierWorthPaying,
      semanticArmTrailsDefault,
      maxSavingBelowOneCny,
      maxSavingShareBelowThreshold,
      paidPrefilterJustified,
      rateMatchesBilling,
      replicationVerified: integrity,
    },
    reference: input.reference,
    notes: input.notes,
    limitations: PROJECTION_LIMITATIONS,
  };
}

export function checkMemoryPrefilterProjectionGate(
  record: MemoryPrefilterProjectionRecord,
  input: ProjectionInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPrefilterProjectionGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-prefilter-projection: the record does not recompute from its inputs');
  }
}

export function memoryPrefilterProjectionLines(record: MemoryPrefilterProjectionRecord): string[] {
  const lme = record.readings.longmemeval;
  const locomo = record.readings.locomo;
  const lines = [
    `[memory-prefilter-projection] lme paidTotal=${lme.paidTotalCny.toFixed(4)} cheaperK16Total=${lme.cheaperTotalCny.toFixed(4)} cheaperEmbeddingCny=${lme.cheaperEmbeddingCny.toFixed(4)} cheaperTokens=${String(lme.cheaperEmbeddingTokens)} saving=${lme.savingCny.toFixed(4)} share=${lme.savingShare.toFixed(4)} coverageLossPp=${lme.coverageLossPp.toFixed(2)} deltaAccuracyPp=${lme.deltaAccuracyPp.toFixed(2)}`,
    `[memory-prefilter-projection] locomo fullPoolTotal=${locomo.fullPoolTotalCny.toFixed(4)} semanticGapPp=${locomo.semanticGapPp.toFixed(2)} maxSaving=${locomo.maxSavingCny.toFixed(4)} maxSavingShare=${locomo.maxSavingShare.toFixed(4)}`,
  ];
  for (const row of locomo.ks) {
    lines.push(
      `[memory-prefilter-projection] locomo k=${String(row.k)} coverage=${row.coverage.toFixed(4)} charShare=${row.charShare.toFixed(4)} projectedEmbedding=${row.projectedEmbeddingCny.toFixed(4)} total=${row.totalCny.toFixed(4)} saving=${row.savingCny.toFixed(4)} savingShare=${row.savingShare.toFixed(4)}`,
    );
  }
  const v = record.verdicts;
  lines.push(
    `[memory-prefilter-projection] verdicts paidTierGainSignificant=${String(v.paidTierGainSignificant)} cheaperTierSavesCost=${String(v.cheaperTierSavesCost)} cheaperTierLosesCoverage=${String(v.cheaperTierLosesCoverage)} cheaperTierWorthPaying=${String(v.cheaperTierWorthPaying)} semanticArmTrailsDefault=${String(v.semanticArmTrailsDefault)} maxSavingBelowOneCny=${String(v.maxSavingBelowOneCny)} maxSavingShareBelowThreshold=${String(v.maxSavingShareBelowThreshold)} paidPrefilterJustified=${String(v.paidPrefilterJustified)} rateMatchesBilling=${String(v.rateMatchesBilling)} replicationVerified=${String(v.replicationVerified)}`,
  );
  return lines;
}

export function projectionSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

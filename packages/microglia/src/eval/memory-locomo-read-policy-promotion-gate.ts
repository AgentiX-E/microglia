/**
 * R419 — promotion gate for the LoCoMo staged premise-rescue read policy.
 *
 * ## What this gate decides
 *
 * R418 bought the full-split staged read-policy dispatch on the R392 default arm: 1,986 LoCoMo
 * questions, 667 rows attribution-flagged, 89 check-SUPPORTED, 578 check-UNSUPPORTED, 144 released
 * and 434 abstained, scoring 1,195/1,986 = 0.6017 for CNY 6.4382. Before a number like that is
 * allowed to move the product default, this gate applies a promotion rule fixed before the readout
 * was looked at:
 *
 *   - statistical evidence: exact two-sided McNemar p on the discordant pairs (policy-only correct
 *     251 against base-only correct 87) below 0.001;
 *   - net effect: at least +5 percentage points over the same replies scored without the policy;
 *   - stage integrity: check and rescue parse failures at most 1% of stage calls;
 *   - cost: the policy increment at most CNY 0.01 per net correct answer and its recorded bill
 *     matching the dispatch record;
 *   - harm guard: no answerable category loses more than 20% of its base-correct rows, and no
 *     answerable category ends net-negative.
 *
 * The gate recomputes all of those from the per-row outcomes and token usage of the R418 record with
 * no model, embedding or network call. The decision is `promote` when every criterion holds,
 * `conditional` when every criterion except the per-answerable-category net guard holds, and `hold`
 * otherwise.
 *
 * ## The reading this record carries
 *
 * The R418 record lands on `conditional`: the headline gain is real and significant (p ≈ 1.4e-19,
 * +8.26pp) but it is entirely category 5 (+251 adversarial rows turned correct) while every
 * answerable category drops (cat1 -19, cat2 -12, cat3 -5, cat4 -51, 87 base-correct rows lost to
 * abstention). The default therefore stays `none`; the recorded blocking criterion is
 * `perCategoryNetNonNegative`, and R420 takes up the precision guard this decision asks for.
 *
 * ## What it is not
 *
 * The rows are derived from one dispatch record on one answer sample; the gate does not re-measure
 * a fresh dispatch and does not claim the LoCoMo adversarial share transfers to another dataset.
 * Cold cost (prompt tokens priced at the cache-miss rate) is reported beside the warm recorded bill
 * because 93.4% of the R418 prompt tokens were served from the prefix cache.
 */
import { createHash } from 'node:crypto';
import { billOf, type BandedUsage, type TokenUsage } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';

export const READ_PROMOTION_SCHEMA = 'microglia.memory-locomo-read-policy-promotion-gate/1';
export const READ_PROMOTION_METRIC = 'memory-locomo-read-policy@promotion-decision/1';

export const READ_PROMOTION_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPromotionCategory = (typeof READ_PROMOTION_CATEGORIES)[number];
export const READ_PROMOTION_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadPromotionOutcome = (typeof READ_PROMOTION_OUTCOMES)[number];
export const READ_PROMOTION_LABELS = ['supported', 'unsupported', 'unparsed'] as const;
export type ReadPromotionLabel = (typeof READ_PROMOTION_LABELS)[number];
export const READ_PROMOTION_BANDS = ['peak', 'off_peak'] as const;
export type ReadPromotionBand = (typeof READ_PROMOTION_BANDS)[number];
export const READ_PROMOTION_DECISIONS = ['promote', 'conditional', 'hold'] as const;
export type ReadPromotionDecision = (typeof READ_PROMOTION_DECISIONS)[number];

/** The promotion rule and the R418 readout it is applied to. */
export type ReadPromotionConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly flaggedTasks: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
  readonly outsideFlagged: number;
  readonly recordCny: number;
  readonly answerCny: number;
  readonly policyCny: number;
  readonly mcnemarAlpha: number;
  readonly minNetGainPp: number;
  readonly maxPolicyCnyPerNetCorrect: number;
  readonly maxUnparsedRate: number;
  readonly maxAnswerableLossShare: number;
  readonly expectedDecision: ReadPromotionDecision;
  readonly expectedFailedCriteria: readonly string[];
  readonly sotaReferenceAccuracy: number;
};

export const READ_PROMOTION_CONFIG: ReadPromotionConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  finalCorrect: 1195,
  flaggedTasks: 667,
  checkSupported: 89,
  checkUnsupported: 578,
  checkUnparsed: 0,
  rescueSupported: 144,
  rescueUnsupported: 434,
  rescueUnparsed: 0,
  released: 144,
  abstained: 434,
  outsideFlagged: 89,
  recordCny: 6.4382,
  answerCny: 5.9184,
  policyCny: 0.5198,
  mcnemarAlpha: 0.001,
  minNetGainPp: 5,
  maxPolicyCnyPerNetCorrect: 0.01,
  maxUnparsedRate: 0.01,
  maxAnswerableLossShare: 0.2,
  expectedDecision: 'conditional',
  expectedFailedCriteria: ['perCategoryNetNonNegative'],
  sotaReferenceAccuracy: 0.947,
};

export const READ_PROMOTION_LIMITATIONS: readonly string[] = [
  'the rows replay one R418 full-split dispatch record on one answer sample; the gate makes no model or embedding call and does not re-measure a fresh dispatch',
  'the answerable harm guard is a within-category loss share and net guard; it does not test whether the adversarial share of another benchmark would make the same trade worthwhile',
  'cold cost prices every prompt token at the cache-miss rate and is reported beside the warm bill because cache hit rate is an artefact of the dispatch schedule',
  'the SOTA accuracy is an externally reported reference registered for the gap reading and is not re-measured',
];

/** One row of the R418 read-policy readout: the paired outcome, the staged labels and the tokens. */
export type ReadPromotionRow = {
  readonly id: string;
  readonly category: ReadPromotionCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly finalCorrect: boolean;
  readonly flagged: boolean;
  readonly checkLabel: ReadPromotionLabel | null;
  readonly rescueLabel: ReadPromotionLabel | null;
  readonly outcome: ReadPromotionOutcome;
  readonly answerBand: ReadPromotionBand;
  readonly answerPromptTokens: number;
  readonly answerCachedTokens: number;
  readonly answerCompletionTokens: number;
  readonly answerCalls: number;
  readonly policyPeakPromptTokens: number;
  readonly policyPeakCachedTokens: number;
  readonly policyPeakCompletionTokens: number;
  readonly policyPeakCalls: number;
  readonly policyOffPeakPromptTokens: number;
  readonly policyOffPeakCachedTokens: number;
  readonly policyOffPeakCompletionTokens: number;
  readonly policyOffPeakCalls: number;
};

export type ReadPromotionSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPromotionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPromotionConfig;
  readonly sources: readonly ReadPromotionSource[];
  readonly rows: readonly ReadPromotionRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPromotionPaired = {
  readonly bothCorrect: number;
  readonly policyOnlyCorrect: number;
  readonly baseOnlyCorrect: number;
  readonly bothWrong: number;
};

export type ReadPromotionCategoryReading = {
  readonly category: ReadPromotionCategory;
  readonly n: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly delta: number;
  readonly gains: number;
  readonly losses: number;
  readonly lossShareOfBaseCorrect: number;
  readonly netNonNegative: boolean;
};

export type ReadPromotionCost = {
  readonly answerUsd: number;
  readonly answerCny: number;
  readonly policyUsd: number;
  readonly policyCny: number;
  readonly totalUsd: number;
  readonly totalCny: number;
  readonly coldAnswerUsd: number;
  readonly coldAnswerCny: number;
  readonly coldPolicyUsd: number;
  readonly coldPolicyCny: number;
  readonly coldTotalUsd: number;
  readonly coldTotalCny: number;
  readonly policyCnyPerNetCorrect: number | null;
  readonly policyShareOfTotal: number;
  readonly policyCalls: number;
  readonly policyPeakCalls: number;
  readonly policyOffPeakCalls: number;
  readonly policyPeakShare: number;
};

export type ReadPromotionCriteria = {
  readonly mcnemarSignificant: boolean;
  readonly netGainAtLeastTarget: boolean;
  readonly gainsExceedLosses: boolean;
  readonly unparsedRateWithinBound: boolean;
  readonly costMatchesRecorded: boolean;
  readonly costEfficient: boolean;
  readonly answerableHarmBounded: boolean;
  readonly perCategoryNetNonNegative: boolean;
};

export type ReadPromotionReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly finalCorrect: number;
  readonly finalAccuracy: number;
  readonly netGain: number;
  readonly netGainPp: number;
  readonly paired: ReadPromotionPaired;
  readonly mcnemarP: number;
  readonly unparsedRate: number;
  readonly flagged: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
  readonly outsideFlagged: number;
  readonly answerableBaseCorrect: number;
  readonly answerableFinalCorrect: number;
  readonly answerableDelta: number;
  readonly adversarialBaseCorrect: number;
  readonly adversarialFinalCorrect: number;
  readonly adversarialDelta: number;
  readonly categories: readonly ReadPromotionCategoryReading[];
  readonly cost: ReadPromotionCost;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly criteria: ReadPromotionCriteria;
  readonly decision: ReadPromotionDecision;
  readonly failedCriteria: readonly string[];
};

export type ReadPromotionVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecorded: boolean;
  readonly finalMatchesRecorded: boolean;
  readonly stageCountsMatchRecorded: boolean;
  readonly pairedPartitionsRows: boolean;
  readonly mcnemarSignificant: boolean;
  readonly netGainAtLeastTarget: boolean;
  readonly gainsExceedLosses: boolean;
  readonly unparsedRateWithinBound: boolean;
  readonly costMatchesRecorded: boolean;
  readonly costEfficient: boolean;
  readonly answerableHarmBounded: boolean;
  readonly perCategoryNetNonNegative: boolean;
  readonly decisionMatchesRegistered: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPromotionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPromotionConfig;
  readonly sources: readonly ReadPromotionSource[];
  readonly rows: readonly ReadPromotionRow[];
  readonly readings: ReadPromotionReadings;
  readonly verdicts: ReadPromotionVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const SHA256 = /^[0-9a-f]{64}$/;
const MODEL = 'deepseek-flash';
const CRITERIA_ORDER = [
  'mcnemarSignificant',
  'netGainAtLeastTarget',
  'gainsExceedLosses',
  'unparsedRateWithinBound',
  'costMatchesRecorded',
  'costEfficient',
  'answerableHarmBounded',
  'perCategoryNetNonNegative',
] as const;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round6(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be boolean`);
  return value;
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function isCategory(value: unknown): value is ReadPromotionCategory {
  return typeof value === 'number' && READ_PROMOTION_CATEGORIES.includes(value as ReadPromotionCategory);
}

function isLabel(value: unknown): value is ReadPromotionLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function isOutcome(value: unknown): value is ReadPromotionOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isBand(value: unknown): value is ReadPromotionBand {
  return value === 'peak' || value === 'off_peak';
}

function stringArraysEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

function validateConfig(raw: unknown): ReadPromotionConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  const registered = READ_PROMOTION_CONFIG as unknown as Record<string, unknown>;
  for (const key of Object.keys(registered)) {
    if (key === 'expectedFailedCriteria') {
      if (!Array.isArray(value[key]) || !stringArraysEqual(value[key] as string[], READ_PROMOTION_CONFIG.expectedFailedCriteria)) {
        throw new RangeError('config does not match the registered read-policy promotion constants');
      }
      continue;
    }
    if (value[key] !== registered[key]) {
      throw new RangeError('config does not match the registered read-policy promotion constants');
    }
  }
  return { ...(value as unknown as ReadPromotionConfig) };
}

function validateRow(raw: unknown): ReadPromotionRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (!isCategory(category)) throw new RangeError(`row ${id}.category must be 1..5`);
  const adversarial = requireBoolean(value['adversarial'], `row ${id}.adversarial`);
  if (adversarial !== (category === 5)) {
    throw new RangeError(`row ${id}.adversarial must agree with category 5`);
  }
  const baseCorrect = requireBoolean(value['baseCorrect'], `row ${id}.baseCorrect`);
  const finalCorrect = requireBoolean(value['finalCorrect'], `row ${id}.finalCorrect`);
  const flagged = requireBoolean(value['flagged'], `row ${id}.flagged`);
  const checkLabel = value['checkLabel'] === null ? null : value['checkLabel'];
  const rescueLabel = value['rescueLabel'] === null ? null : value['rescueLabel'];
  if (checkLabel !== null && !isLabel(checkLabel)) throw new RangeError(`row ${id}.checkLabel is invalid`);
  if (rescueLabel !== null && !isLabel(rescueLabel)) throw new RangeError(`row ${id}.rescueLabel is invalid`);
  const outcome = value['outcome'];
  if (!isOutcome(outcome)) throw new RangeError(`row ${id}.outcome must be outside, released or abstained`);
  if (!flagged) {
    if (outcome !== 'outside' || checkLabel !== null || rescueLabel !== null) {
      throw new RangeError(`row ${id} is unflagged and must stay outside with no probe label`);
    }
  } else if (checkLabel === null) {
    throw new RangeError(`row ${id} is flagged and must carry a check label`);
  } else if (checkLabel !== 'unsupported') {
    if (outcome !== 'outside' || rescueLabel !== null) {
      throw new RangeError(`row ${id} has a non-unsupported check and must stay outside without a rescue label`);
    }
  } else if (rescueLabel === null) {
    throw new RangeError(`row ${id} is check-unsupported and must carry a rescue label`);
  } else if (outcome !== (rescueLabel === 'supported' ? 'released' : 'abstained')) {
    throw new RangeError(`row ${id}.outcome disagrees with its rescue label`);
  }
  if (finalCorrect !== (outcome === 'abstained' ? adversarial : baseCorrect)) {
    throw new RangeError(`row ${id}.finalCorrect disagrees with its staged outcome`);
  }
  const answerBand = value['answerBand'];
  if (!isBand(answerBand)) throw new RangeError(`row ${id}.answerBand must be peak or off_peak`);
  const answerPromptTokens = requireNonNegativeInteger(value['answerPromptTokens'], `row ${id}.answerPromptTokens`);
  const answerCachedTokens = requireNonNegativeInteger(value['answerCachedTokens'], `row ${id}.answerCachedTokens`);
  const answerCompletionTokens = requireNonNegativeInteger(
    value['answerCompletionTokens'],
    `row ${id}.answerCompletionTokens`,
  );
  const answerCalls = requireNonNegativeInteger(value['answerCalls'], `row ${id}.answerCalls`);
  const policyPeakPromptTokens = requireNonNegativeInteger(
    value['policyPeakPromptTokens'],
    `row ${id}.policyPeakPromptTokens`,
  );
  const policyPeakCachedTokens = requireNonNegativeInteger(
    value['policyPeakCachedTokens'],
    `row ${id}.policyPeakCachedTokens`,
  );
  const policyPeakCompletionTokens = requireNonNegativeInteger(
    value['policyPeakCompletionTokens'],
    `row ${id}.policyPeakCompletionTokens`,
  );
  const policyPeakCalls = requireNonNegativeInteger(value['policyPeakCalls'], `row ${id}.policyPeakCalls`);
  const policyOffPeakPromptTokens = requireNonNegativeInteger(
    value['policyOffPeakPromptTokens'],
    `row ${id}.policyOffPeakPromptTokens`,
  );
  const policyOffPeakCachedTokens = requireNonNegativeInteger(
    value['policyOffPeakCachedTokens'],
    `row ${id}.policyOffPeakCachedTokens`,
  );
  const policyOffPeakCompletionTokens = requireNonNegativeInteger(
    value['policyOffPeakCompletionTokens'],
    `row ${id}.policyOffPeakCompletionTokens`,
  );
  const policyOffPeakCalls = requireNonNegativeInteger(value['policyOffPeakCalls'], `row ${id}.policyOffPeakCalls`);
  if (answerCalls < 1) throw new RangeError(`row ${id}.answerCalls must count at least one call`);
  const policyCalls = policyPeakCalls + policyOffPeakCalls;
  const policyTokens =
    policyPeakPromptTokens + policyOffPeakPromptTokens + policyPeakCompletionTokens + policyOffPeakCompletionTokens;
  if (!flagged) {
    if (policyCalls !== 0 || policyTokens !== 0) {
      throw new RangeError(`row ${id} is unflagged and must carry no policy usage`);
    }
  } else {
    const stages = 1 + (rescueLabel === null ? 0 : 1);
    if (policyCalls < stages || policyTokens === 0) {
      throw new RangeError(`row ${id} is flagged and must carry policy usage for its stages`);
    }
  }
  return {
    id,
    category,
    adversarial,
    baseCorrect,
    finalCorrect,
    flagged,
    checkLabel,
    rescueLabel,
    outcome,
    answerBand,
    answerPromptTokens,
    answerCachedTokens,
    answerCompletionTokens,
    answerCalls,
    policyPeakPromptTokens,
    policyPeakCachedTokens,
    policyPeakCompletionTokens,
    policyPeakCalls,
    policyOffPeakPromptTokens,
    policyOffPeakCachedTokens,
    policyOffPeakCompletionTokens,
    policyOffPeakCalls,
  };
}

function validateSource(raw: unknown): ReadPromotionSource {
  if (raw === null || typeof raw !== 'object') throw new RangeError('source must be an object');
  const value = raw as Record<string, unknown>;
  const record = requireString(value['record'], 'source.record');
  const recordSha256 = requireString(value['recordSha256'], 'source.recordSha256');
  const fixture = requireString(value['fixture'], 'source.fixture');
  const fixtureSha256 = requireString(value['fixtureSha256'], 'source.fixtureSha256');
  const derivedBy = requireString(value['derivedBy'], 'source.derivedBy');
  if (!SHA256.test(recordSha256)) throw new RangeError('source.recordSha256 must be a sha256 hex digest');
  if (!SHA256.test(fixtureSha256)) throw new RangeError('source.fixtureSha256 must be a sha256 hex digest');
  return { record, recordSha256, fixture, fixtureSha256, derivedBy };
}

export function validateReadPromotionInput(input: ReadPromotionInput, expectedSha: string): void {
  if (input.schema !== READ_PROMOTION_SCHEMA) {
    throw new RangeError(`schema must be ${READ_PROMOTION_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) validateSource(source);
  if (!Array.isArray(input.rows) || input.rows.length !== input.config.splitTasks) {
    throw new RangeError(`rows must carry ${String(input.config.splitTasks)} rows of the official split`);
  }
  if (
    !Array.isArray(input.reference) ||
    input.reference.length === 0 ||
    !input.reference.every((entry) => typeof entry === 'string' && entry.length > 0)
  ) {
    throw new RangeError('reference must name at least one source');
  }
  if (
    !Array.isArray(input.notes) ||
    input.notes.length === 0 ||
    !input.notes.every((entry) => typeof entry === 'string' && entry.length > 0)
  ) {
    throw new RangeError('notes must state the reading context');
  }
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row id ${row.id}`);
    seen.add(row.id);
  }
}

function logGamma(x: number): number {
  const coefficients = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  // Callers pass positive integers (binomial coefficients), so the reflection step for x < 0.5
  // is unreachable here and is not carried as dead code.
  const shifted = x - 1;
  let sum = coefficients[0]!;
  const t = shifted + 7 + 0.5;
  for (let index = 1; index < coefficients.length; index += 1) {
    sum += coefficients[index]! / (shifted + index);
  }
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(sum);
}

function logChoose(n: number, k: number): number {
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/**
 * Exact two-sided McNemar p value on the discordant pairs (binomial, p = 0.5).
 *
 * The published tail is rounded to six decimal digits of its scientific notation so the derived
 * record is byte-stable across platforms; the verdict only compares it with the registered alpha.
 */
export function exactMcNemarP(policyOnlyCorrect: number, baseOnlyCorrect: number): number {
  const discordant = policyOnlyCorrect + baseOnlyCorrect;
  if (discordant === 0) return 1;
  const high = Math.max(policyOnlyCorrect, baseOnlyCorrect);
  let tail = 0;
  for (let k = high; k <= discordant; k += 1) {
    tail += Math.exp(logChoose(discordant, k) - discordant * Math.log(2));
  }
  const p = Math.min(1, 2 * tail);
  return Number(p.toExponential(6));
}

function usageOf(promptTokens: number, cachedTokens: number, completionTokens: number): TokenUsage {
  return { promptTokens, cachedTokens, completionTokens };
}

function addUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    cachedTokens: left.cachedTokens + right.cachedTokens,
    completionTokens: left.completionTokens + right.completionTokens,
  };
}

function coldBanded(banded: BandedUsage): BandedUsage {
  return {
    peak: { ...banded.peak, cachedTokens: 0 },
    off_peak: { ...banded.off_peak, cachedTokens: 0 },
  };
}

function costOfRows(rows: readonly ReadPromotionRow[], netGain: number): ReadPromotionCost {
  const answer: { peak: TokenUsage; off_peak: TokenUsage } = {
    peak: usageOf(0, 0, 0),
    off_peak: usageOf(0, 0, 0),
  };
  const policy: { peak: TokenUsage; off_peak: TokenUsage } = {
    peak: usageOf(0, 0, 0),
    off_peak: usageOf(0, 0, 0),
  };
  for (const row of rows) {
    const answerUsage = usageOf(row.answerPromptTokens, row.answerCachedTokens, row.answerCompletionTokens);
    const answerSide = row.answerBand === 'peak' ? 'peak' : 'off_peak';
    answer[answerSide] = addUsage(answer[answerSide], answerUsage);
    policy.peak = addUsage(policy.peak, usageOf(row.policyPeakPromptTokens, row.policyPeakCachedTokens, row.policyPeakCompletionTokens));
    policy.off_peak = addUsage(policy.off_peak, usageOf(row.policyOffPeakPromptTokens, row.policyOffPeakCachedTokens, row.policyOffPeakCompletionTokens));
  }
  const total: BandedUsage = {
    peak: addUsage(answer.peak, policy.peak),
    off_peak: addUsage(answer.off_peak, policy.off_peak),
  };
  const answerBill = billOf(answer, MODEL);
  const policyBill = billOf(policy, MODEL);
  const totalBill = billOf(total, MODEL);
  const coldAnswerBill = billOf(coldBanded(answer), MODEL);
  const coldPolicyBill = billOf(coldBanded(policy), MODEL);
  const coldTotalBill = billOf(coldBanded(total), MODEL);
  const policyCalls = rows.reduce((sum, row) => sum + row.policyPeakCalls + row.policyOffPeakCalls, 0);
  const policyPeakCalls = rows.reduce((sum, row) => sum + row.policyPeakCalls, 0);
  return {
    answerUsd: answerBill.usd,
    answerCny: round4(answerBill.usd * CNY_PER_USD),
    policyUsd: policyBill.usd,
    policyCny: round4(policyBill.usd * CNY_PER_USD),
    totalUsd: totalBill.usd,
    totalCny: round4(totalBill.usd * CNY_PER_USD),
    coldAnswerUsd: coldAnswerBill.usd,
    coldAnswerCny: round4(coldAnswerBill.usd * CNY_PER_USD),
    coldPolicyUsd: coldPolicyBill.usd,
    coldPolicyCny: round4(coldPolicyBill.usd * CNY_PER_USD),
    coldTotalUsd: coldTotalBill.usd,
    coldTotalCny: round4(coldTotalBill.usd * CNY_PER_USD),
    policyCnyPerNetCorrect: netGain > 0 ? round6((policyBill.usd * CNY_PER_USD) / netGain) : null,
    policyShareOfTotal: totalBill.usd > 0 ? round4(policyBill.usd / totalBill.usd) : 0,
    policyCalls,
    policyPeakCalls,
    policyOffPeakCalls: policyCalls - policyPeakCalls,
    policyPeakShare: policyCalls > 0 ? round4(policyPeakCalls / policyCalls) : 0,
  };
}

function readingsOf(rows: readonly ReadPromotionRow[], config: ReadPromotionConfig): ReadPromotionReadings {
  const n = rows.length;
  let bothCorrect = 0;
  let policyOnlyCorrect = 0;
  let baseOnlyCorrect = 0;
  let bothWrong = 0;
  for (const row of rows) {
    if (row.baseCorrect && row.finalCorrect) bothCorrect += 1;
    else if (!row.baseCorrect && row.finalCorrect) policyOnlyCorrect += 1;
    else if (row.baseCorrect && !row.finalCorrect) baseOnlyCorrect += 1;
    else bothWrong += 1;
  }
  const baseCorrect = bothCorrect + baseOnlyCorrect;
  const finalCorrect = bothCorrect + policyOnlyCorrect;
  const flagged = rows.filter((row) => row.flagged).length;
  const countLabel = (label: ReadPromotionLabel): number => rows.filter((row) => row.checkLabel === label).length;
  const countRescue = (label: ReadPromotionLabel): number => rows.filter((row) => row.rescueLabel === label).length;
  const released = rows.filter((row) => row.outcome === 'released').length;
  const abstained = rows.filter((row) => row.outcome === 'abstained').length;
  const outsideFlagged = rows.filter((row) => row.flagged && row.outcome === 'outside').length;
  const checkSupported = countLabel('supported');
  const checkUnsupported = countLabel('unsupported');
  const checkUnparsed = countLabel('unparsed');
  const rescueSupported = countRescue('supported');
  const rescueUnsupported = countRescue('unsupported');
  const rescueUnparsed = countRescue('unparsed');
  const stageCalls = checkSupported + checkUnsupported + checkUnparsed + rescueSupported + rescueUnsupported + rescueUnparsed;
  const unparsed = checkUnparsed + rescueUnparsed;
  const categories: ReadPromotionCategoryReading[] = READ_PROMOTION_CATEGORIES.map((category) => {
    const members = rows.filter((row) => row.category === category);
    const base = members.filter((row) => row.baseCorrect).length;
    const final = members.filter((row) => row.finalCorrect).length;
    const gains = members.filter((row) => row.finalCorrect && !row.baseCorrect).length;
    const losses = members.filter((row) => row.baseCorrect && !row.finalCorrect).length;
    return {
      category,
      n: members.length,
      baseCorrect: base,
      finalCorrect: final,
      delta: final - base,
      gains,
      losses,
      lossShareOfBaseCorrect: base > 0 ? round4(losses / base) : 0,
      netNonNegative: final >= base,
    };
  });
  const answerable = categories.filter((entry) => entry.category !== 5);
  const adversarial = categories[categories.length - 1]!;
  const answerableBaseCorrect = answerable.reduce((sum, entry) => sum + entry.baseCorrect, 0);
  const answerableFinalCorrect = answerable.reduce((sum, entry) => sum + entry.finalCorrect, 0);
  const netGain = finalCorrect - baseCorrect;
  const netGainPp = round4((netGain / n) * 100);
  const mcnemarP = exactMcNemarP(policyOnlyCorrect, baseOnlyCorrect);
  const unparsedRate = stageCalls > 0 ? round4(unparsed / stageCalls) : 0;
  const cost = costOfRows(rows, netGain);
  const criteria: ReadPromotionCriteria = {
    mcnemarSignificant: mcnemarP < config.mcnemarAlpha,
    netGainAtLeastTarget: netGainPp >= config.minNetGainPp,
    gainsExceedLosses: policyOnlyCorrect > baseOnlyCorrect,
    unparsedRateWithinBound: unparsedRate <= config.maxUnparsedRate,
    costMatchesRecorded:
      Math.abs(cost.totalCny - config.recordCny) < 1e-9 &&
      Math.abs(cost.answerCny - config.answerCny) < 1e-9 &&
      Math.abs(cost.policyCny - config.policyCny) < 1e-9,
    costEfficient: cost.policyCnyPerNetCorrect !== null && cost.policyCnyPerNetCorrect <= config.maxPolicyCnyPerNetCorrect,
    answerableHarmBounded: answerable.every((entry) => entry.lossShareOfBaseCorrect <= config.maxAnswerableLossShare),
    perCategoryNetNonNegative: answerable.every((entry) => entry.netNonNegative),
  };
  const failedCriteria = CRITERIA_ORDER.filter((name) => !criteria[name]);
  const decision: ReadPromotionDecision =
    failedCriteria.length === 0
      ? 'promote'
      : failedCriteria.length === 1 && failedCriteria[0] === 'perCategoryNetNonNegative'
        ? 'conditional'
        : 'hold';
  return {
    n,
    baseCorrect,
    baseAccuracy: round4(baseCorrect / n),
    finalCorrect,
    finalAccuracy: round4(finalCorrect / n),
    netGain,
    netGainPp,
    paired: { bothCorrect, policyOnlyCorrect, baseOnlyCorrect, bothWrong },
    mcnemarP,
    unparsedRate,
    flagged,
    checkSupported,
    checkUnsupported,
    checkUnparsed,
    rescueSupported,
    rescueUnsupported,
    rescueUnparsed,
    released,
    abstained,
    outsideFlagged,
    answerableBaseCorrect,
    answerableFinalCorrect,
    answerableDelta: answerableFinalCorrect - answerableBaseCorrect,
    adversarialBaseCorrect: adversarial.baseCorrect,
    adversarialFinalCorrect: adversarial.finalCorrect,
    adversarialDelta: adversarial.finalCorrect - adversarial.baseCorrect,
    categories,
    cost,
    sotaReferenceAccuracy: config.sotaReferenceAccuracy,
    gapToSotaPp: round4((config.sotaReferenceAccuracy - finalCorrect / n) * 100),
    criteria,
    decision,
    failedCriteria,
  };
}

function verdictsOf(readings: ReadPromotionReadings, config: ReadPromotionConfig): ReadPromotionVerdicts {
  const paired = readings.paired;
  const totalGains = readings.categories.reduce((sum, entry) => sum + entry.gains, 0);
  const totalLosses = readings.categories.reduce((sum, entry) => sum + entry.losses, 0);
  const criteria = readings.criteria;
  const base = {
    rowsAligned: readings.n === config.splitTasks,
    baseMatchesRecorded: readings.baseCorrect === config.baseCorrect,
    finalMatchesRecorded: readings.finalCorrect === config.finalCorrect,
    stageCountsMatchRecorded:
      readings.flagged === config.flaggedTasks &&
      readings.checkSupported === config.checkSupported &&
      readings.checkUnsupported === config.checkUnsupported &&
      readings.checkUnparsed === config.checkUnparsed &&
      readings.rescueSupported === config.rescueSupported &&
      readings.rescueUnsupported === config.rescueUnsupported &&
      readings.rescueUnparsed === config.rescueUnparsed &&
      readings.released === config.released &&
      readings.abstained === config.abstained &&
      readings.outsideFlagged === config.outsideFlagged,
    pairedPartitionsRows:
      paired.bothCorrect + paired.policyOnlyCorrect + paired.baseOnlyCorrect + paired.bothWrong === readings.n &&
      paired.policyOnlyCorrect === totalGains &&
      paired.baseOnlyCorrect === totalLosses,
    mcnemarSignificant: criteria.mcnemarSignificant,
    netGainAtLeastTarget: criteria.netGainAtLeastTarget,
    gainsExceedLosses: criteria.gainsExceedLosses,
    unparsedRateWithinBound: criteria.unparsedRateWithinBound,
    costMatchesRecorded: criteria.costMatchesRecorded,
    costEfficient: criteria.costEfficient,
    answerableHarmBounded: criteria.answerableHarmBounded,
    perCategoryNetNonNegative: criteria.perCategoryNetNonNegative,
    decisionMatchesRegistered:
      readings.decision === config.expectedDecision &&
      stringArraysEqual(readings.failedCriteria, config.expectedFailedCriteria),
  };
  // `perCategoryNetNonNegative` is the finding that blocks a default promotion, not a replication
  // failure: the record is expected to show the answerable regression and the conditional verdict.
  const replicationVerified =
    base.rowsAligned &&
    base.baseMatchesRecorded &&
    base.finalMatchesRecorded &&
    base.stageCountsMatchRecorded &&
    base.pairedPartitionsRows &&
    base.mcnemarSignificant &&
    base.netGainAtLeastTarget &&
    base.gainsExceedLosses &&
    base.unparsedRateWithinBound &&
    base.costMatchesRecorded &&
    base.costEfficient &&
    base.answerableHarmBounded &&
    base.decisionMatchesRegistered;
  return { ...base, replicationVerified };
}

export function buildReadPromotionGate(input: ReadPromotionInput, expectedSha: string): MemoryReadPromotionRecord {
  validateReadPromotionInput(input, expectedSha);
  const config = validateConfig(input.config);
  const readings = readingsOf(input.rows, config);
  return {
    schema: READ_PROMOTION_SCHEMA,
    metric: input.metric ?? READ_PROMOTION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config,
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, config),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_PROMOTION_LIMITATIONS,
  };
}

export function checkReadPromotionGate(record: MemoryReadPromotionRecord, input: ReadPromotionInput, expectedSha: string): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPromotionGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-promotion: the record does not recompute from its inputs');
  }
}

export function readPromotionGateLines(record: MemoryReadPromotionRecord): string[] {
  const readings = record.readings;
  const cost = readings.cost;
  const categoryLine = readings.categories
    .map(
      (entry) =>
        `cat${String(entry.category)}=n${String(entry.n)}/base${String(entry.baseCorrect)}/final${String(entry.finalCorrect)}/delta${String(entry.delta)}/loss${String(entry.losses)}/gain${String(entry.gains)}/lossShare${entry.lossShareOfBaseCorrect.toFixed(4)}/nonNeg${String(entry.netNonNegative)}`,
    )
    .join(' ');
  const criteriaLine = CRITERIA_ORDER.map((name) => `${name}=${String(readings.criteria[name])}`).join(' ');
  const verdicts = record.verdicts;
  const perNet = cost.policyCnyPerNetCorrect === null ? 'n/a' : cost.policyCnyPerNetCorrect.toFixed(6);
  return [
    `[memory-read-promotion] n=${String(readings.n)} base=${String(readings.baseCorrect)}(${readings.baseAccuracy.toFixed(4)}) final=${String(readings.finalCorrect)}(${readings.finalAccuracy.toFixed(4)}) net=${String(readings.netGain)}(${readings.netGainPp.toFixed(4)}pp) paired both=${String(readings.paired.bothCorrect)} policyOnly=${String(readings.paired.policyOnlyCorrect)} baseOnly=${String(readings.paired.baseOnlyCorrect)} bothWrong=${String(readings.paired.bothWrong)} mcnemarP=${readings.mcnemarP.toExponential(3)}`,
    `[memory-read-promotion] stages flagged=${String(readings.flagged)} checkSupported=${String(readings.checkSupported)} checkUnsupported=${String(readings.checkUnsupported)} checkUnparsed=${String(readings.checkUnparsed)} rescueSupported=${String(readings.rescueSupported)} rescueUnsupported=${String(readings.rescueUnsupported)} rescueUnparsed=${String(readings.rescueUnparsed)} released=${String(readings.released)} abstained=${String(readings.abstained)} outsideFlagged=${String(readings.outsideFlagged)} unparsedRate=${readings.unparsedRate.toFixed(4)}`,
    `[memory-read-promotion] answerable base=${String(readings.answerableBaseCorrect)} final=${String(readings.answerableFinalCorrect)} delta=${String(readings.answerableDelta)} adversarial base=${String(readings.adversarialBaseCorrect)} final=${String(readings.adversarialFinalCorrect)} delta=${String(readings.adversarialDelta)}`,
    `[memory-read-promotion] categories ${categoryLine}`,
    `[memory-read-promotion] cost warm answerCny=${cost.answerCny.toFixed(4)} policyCny=${cost.policyCny.toFixed(4)} totalCny=${cost.totalCny.toFixed(4)} cold answerCny=${cost.coldAnswerCny.toFixed(4)} policyCny=${cost.coldPolicyCny.toFixed(4)} totalCny=${cost.coldTotalCny.toFixed(4)} policyPerNetCorrect=${perNet} share=${cost.policyShareOfTotal.toFixed(4)} calls=${String(cost.policyCalls)} peakShare=${cost.policyPeakShare.toFixed(4)}`,
    `[memory-read-promotion] criteria ${criteriaLine} decision=${readings.decision} failed=[${readings.failedCriteria.join(',')}] gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    `[memory-read-promotion] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecorded=${String(verdicts.baseMatchesRecorded)} finalMatchesRecorded=${String(verdicts.finalMatchesRecorded)} stageCountsMatchRecorded=${String(verdicts.stageCountsMatchRecorded)} pairedPartitionsRows=${String(verdicts.pairedPartitionsRows)} mcnemarSignificant=${String(verdicts.mcnemarSignificant)} netGainAtLeastTarget=${String(verdicts.netGainAtLeastTarget)} gainsExceedLosses=${String(verdicts.gainsExceedLosses)} unparsedRateWithinBound=${String(verdicts.unparsedRateWithinBound)} costMatchesRecorded=${String(verdicts.costMatchesRecorded)} costEfficient=${String(verdicts.costEfficient)} answerableHarmBounded=${String(verdicts.answerableHarmBounded)} perCategoryNetNonNegative=${String(verdicts.perCategoryNetNonNegative)} decisionMatchesRegistered=${String(verdicts.decisionMatchesRegistered)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}

export { sha256Hex as readPromotionSha256 };

/**
 * R495: the budget arm priced from token components, at zero calls.
 *
 * R494 measured that the only write-form configuration recovering truncated facts is a doubled pack
 * budget (`window-1600-budget32k`: window 1,600, limit 32, budget 32,000): 12 of 66 truncated tasks
 * recovered, net +19 `full`, projected +1.72 pp, and priced the arm by scaling the R486 baseline
 * bill by the prompt ratio 2.0608 (arm CNY 4.46, pair CNY 6.63). That scaling treats the bill as one
 * number proportional to the prompt. It is three priced components — uncached prompt tokens at the
 * miss rate, cached prompt tokens at the hit rate, completion tokens at the out rate — and the five
 * committed runs of the same ~15k-character window family carry the same prompt size while their
 * cache-hit share spans 0.41% to 86.34%.
 *
 * This round recomposes the committed bills from the rate card, detects the band each run was
 * billed in, projects the budget arm under each observed cache regime at both bands, and derives the
 * ceiling and the dispatch window for the next paid pair. No model is called: every number is
 * arithmetic over committed records. `dispatchRecommended` is always false; the pair is bought only
 * after the user names the ceiling.
 */
import { billOf, EMPTY_USAGE, RATE_CARD, type RateBand, type TokenUsage } from './cost.js';
import {
  CNY_PER_USD,
  MEMORY_LANE_ANSWER_MAX_TOKENS,
  worstCaseCallCny,
} from './memory-lane-dispatch.js';
import { cortexArmPresetOf } from './memory-lane-cortex-arm.js';

export const LME_BUDGET_ARM_SCHEMA = 'microglia.longmemeval-budget-arm/1';
export const LME_BUDGET_ARM_METRIC = 'longmemeval-budget-arm@price-under-cache-regimes/1';

/** The candidate arm's name, and the baseline it differs from in two fields only. */
export const LME_BUDGET_ARM_NAME = 'cortex-notes-window-stem-time-budget32k';
export const LME_BUDGET_ARM_BASELINE = 'cortex-notes-window-stem-time';

/** The model the committed rate card prices for these runs. */
export const LME_BUDGET_ARM_MODEL = 'deepseek-flash';

/** The question and instructions an answer prompt adds to the pack; used only in the per-call bound. */
export const LME_BUDGET_ARM_PROMPT_ALLOWANCE_CHARS = 1024;

/** The window size every window arm of the family ingests with. */
export const LME_BUDGET_ARM_WINDOW_CHARS = 1600;

export type LmeBudgetArmSpec = {
  readonly name: string;
  readonly granularity: string;
  readonly stemming: boolean;
  readonly time: boolean;
  readonly evidence: string;
  readonly limit: number;
  readonly maxChars: number;
  readonly windowChars: number;
};

/** The budget arm as a configuration: the baseline treatment with a doubled limit and budget. */
export const LME_BUDGET_ARM_SPEC: LmeBudgetArmSpec = {
  name: LME_BUDGET_ARM_NAME,
  granularity: 'window',
  stemming: true,
  time: true,
  evidence: 'memory-only',
  limit: 32,
  maxChars: 32000,
  windowChars: LME_BUDGET_ARM_WINDOW_CHARS,
};

export const LME_BUDGET_ARM_GATES = {
  /** USD tolerance for a recorded bill to count as reproduced from its token components. */
  billToleranceUsd: 1e-4,
  /** Off-peak bill spread below which the cache regime does not dominate the band factor of two. */
  cacheSpreadFactor: 2,
  /** The smallest number of committed regimes a price range needs to be quoted. */
  minRegimes: 5,
} as const;

export type LmeBudgetRunInput = {
  readonly id: string;
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly meanPackChars: number;
  readonly usage: TokenUsage;
  readonly usd: number;
};

export type LmeBudgetShadowInput = {
  readonly record: string;
  readonly sha256: string;
  readonly config: string;
  readonly promptRatio: number;
  readonly recoveredTruncated: number;
  readonly truncatedTasks: number;
  readonly netFull: number;
  readonly projectedDeltaPp: number;
  readonly budgetMeanChars: number;
  readonly baselineMeanChars: number;
  readonly projectedArmCny: number;
  readonly baselineArmCny: number;
};

export type LmeBudgetArmInput = {
  readonly runs: readonly LmeBudgetRunInput[];
  readonly shadow: LmeBudgetShadowInput;
};

export type LmeBudgetRange = { readonly min: number; readonly median: number; readonly max: number };

export type LmeBudgetRunReading = {
  readonly id: string;
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly meanPackChars: number;
  readonly band: RateBand | null;
  readonly billCny: number;
  readonly offPeakCny: number;
  readonly hitShare: number;
  readonly reproduced: boolean;
};

export type LmeBudgetProjection = {
  readonly id: string;
  readonly cacheFixed: { readonly peakCny: number; readonly offPeakCny: number };
  readonly cacheScaled: { readonly peakCny: number; readonly offPeakCny: number };
};

export type LmeBudgetCeilings = {
  readonly perCallWorstCny: { readonly budget: number; readonly baseline: number };
  readonly budgetCny: number;
  readonly baselineCny: number;
  readonly pairCny: number;
  /** Room between the arm ceiling and the worst off-peak regime plus one call's bound. */
  readonly headroomCny: number;
};

export type LmeBudgetArmGates = {
  readonly billsReproduce: boolean;
  readonly bandsDetected: boolean;
  readonly regimesEnough: boolean;
  readonly cacheSwampsBand: boolean;
  readonly specExecutable: boolean;
  readonly r494WithinRange: boolean;
  readonly r494CoversWorst: boolean;
  readonly ceilingCoversWorst: boolean;
};

export type LmeBudgetArmVerdict = LmeBudgetArmGates & {
  readonly dispatchRecommended: false;
  readonly expectedPairCny: number;
  readonly worstPairCny: number;
  readonly confirmationCny: number;
  readonly reason: string;
};

export type LmeBudgetArmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly arm: {
    readonly candidate: LmeBudgetArmSpec;
    readonly registered: boolean;
    readonly changedFields: readonly string[];
    readonly executable: boolean;
  };
  readonly rateCard: {
    readonly name: string;
    readonly model: string;
    readonly cnyPerUsd: number;
    readonly peak: { readonly miss: number; readonly hit: number; readonly out: number };
    readonly offPeak: { readonly miss: number; readonly hit: number; readonly out: number };
  };
  readonly source: { readonly record: string; readonly sha256: string; readonly config: string };
  readonly runs: readonly LmeBudgetRunReading[];
  readonly projections: readonly LmeBudgetProjection[];
  readonly price: {
    readonly offPeakFixed: LmeBudgetRange;
    readonly offPeakScaled: LmeBudgetRange;
    readonly peakFixed: LmeBudgetRange;
    readonly peakScaled: LmeBudgetRange;
    readonly baselineOffPeak: LmeBudgetRange;
    readonly pairBestCny: number;
    readonly pairMedianCny: number;
    readonly pairWorstCny: number;
    readonly pricePerPointCny: number;
  };
  readonly r494: {
    readonly promptRatio: number;
    readonly recoveredTruncated: number;
    readonly truncatedTasks: number;
    readonly netFull: number;
    readonly projectedDeltaPp: number;
    readonly armCny: number;
    readonly pairCny: number;
    readonly baselineCny: number;
  };
  readonly ceiling: LmeBudgetCeilings;
  readonly gates: LmeBudgetArmGates;
  readonly verdict: LmeBudgetArmVerdict;
  readonly cost: { readonly calls: number; readonly cny: number };
  readonly limitations: readonly string[];
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round6(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}

/** The bill, in USD, of one token triple at one band, on the committed rate card. */
export function billUsdOf(usage: TokenUsage, band: RateBand): number {
  const banded =
    band === 'peak'
      ? { peak: usage, off_peak: EMPTY_USAGE }
      : { peak: EMPTY_USAGE, off_peak: usage };
  return billOf(banded, LME_BUDGET_ARM_MODEL).usd;
}

/** The bill, in CNY, at the record's fixed 7.2 conversion. */
export function billCnyOf(usage: TokenUsage, band: RateBand): number {
  return round4(billUsdOf(usage, band) * CNY_PER_USD);
}

/** The band whose bill equals the recorded `usd`, or null when neither does. */
export function detectBand(usage: TokenUsage, recordedUsd: number): RateBand | null {
  const matches: RateBand[] = [];
  for (const band of ['peak', 'off_peak'] as const) {
    if (Math.abs(billUsdOf(usage, band) - recordedUsd) <= LME_BUDGET_ARM_GATES.billToleranceUsd) {
      matches.push(band);
    }
  }
  return matches.length === 1 ? (matches[0] as RateBand) : null;
}

/** A token triple widened by the prompt ratio, under one cache assumption. */
export function projectUsage(
  usage: TokenUsage,
  promptRatio: number,
  cache: 'fixed' | 'scaled',
): TokenUsage {
  return {
    promptTokens: Math.round(usage.promptTokens * promptRatio),
    cachedTokens: cache === 'fixed' ? usage.cachedTokens : Math.round(usage.cachedTokens * promptRatio),
    completionTokens: usage.completionTokens,
  };
}

/** Min, lower-median and max of a non-empty list, rounded by the caller's rounding. */
export function priceRangeOf(values: readonly number[], round: (value: number) => number): LmeBudgetRange {
  if (values.length === 0) throw new RangeError('a price range needs at least one value');
  const sorted = [...values].sort((left, right) => left - right);
  return {
    min: round(sorted[0] as number),
    median: round(sorted[Math.floor((sorted.length - 1) / 2)] as number),
    max: round(sorted[sorted.length - 1] as number),
  };
}

/** Round a ceiling up to the next CNY 0.1 so the stated bound is never below the number it bounds. */
export function ceilingOf(value: number): number {
  if (!(value > 0)) return 0;
  return Math.ceil(value * 10 - 1e-9) / 10;
}

function cleanUsage(usage: TokenUsage, label: string): TokenUsage {
  const { promptTokens, cachedTokens, completionTokens } = usage;
  for (const [name, value] of Object.entries({ promptTokens, cachedTokens, completionTokens })) {
    if (!Number.isInteger(value) || value < 0) {
      throw new RangeError(`${label}: ${name} must be a non-negative integer`);
    }
  }
  if (cachedTokens > promptTokens) throw new RangeError(`${label}: cachedTokens exceeds promptTokens`);
  return usage;
}

function cleanRuns(runs: readonly LmeBudgetRunInput[]): readonly LmeBudgetRunInput[] {
  if (runs.length < 2) throw new RangeError('the price needs at least two committed runs');
  const ids = new Set<string>();
  return runs.map((run) => {
    if (run.id === '') throw new RangeError('run id must be a non-empty string');
    if (ids.has(run.id)) throw new RangeError(`duplicate run id ${run.id}`);
    ids.add(run.id);
    if (run.arm === '') throw new RangeError(`run ${run.id}: arm must be a non-empty string`);
    if (!(run.meanPackChars > 0)) throw new RangeError(`run ${run.id}: meanPackChars must be positive`);
    return { ...run, usage: cleanUsage(run.usage, `run ${run.id}`) };
  });
}

function cleanShadow(shadow: LmeBudgetShadowInput): LmeBudgetShadowInput {
  if (!(shadow.promptRatio > 1)) throw new RangeError('shadow: promptRatio must be above 1');
  if (!(shadow.budgetMeanChars > 0)) throw new RangeError('shadow: budgetMeanChars must be positive');
  if (!(shadow.baselineMeanChars > 0)) {
    throw new RangeError('shadow: baselineMeanChars must be positive');
  }
  if (!(shadow.projectedArmCny > 0)) throw new RangeError('shadow: projectedArmCny must be positive');
  if (!(shadow.baselineArmCny > 0)) throw new RangeError('shadow: baselineArmCny must be positive');
  if (!(shadow.projectedDeltaPp > 0)) throw new RangeError('shadow: projectedDeltaPp must be positive');
  if (!Number.isInteger(shadow.recoveredTruncated) || shadow.recoveredTruncated < 0) {
    throw new RangeError('shadow: recoveredTruncated must be a non-negative integer');
  }
  if (!Number.isInteger(shadow.truncatedTasks) || shadow.truncatedTasks < 0) {
    throw new RangeError('shadow: truncatedTasks must be a non-negative integer');
  }
  if (shadow.recoveredTruncated > shadow.truncatedTasks) {
    throw new RangeError('shadow: recoveredTruncated exceeds truncatedTasks');
  }
  if (!Number.isInteger(shadow.netFull)) throw new RangeError('shadow: netFull must be an integer');
  return shadow;
}

/** How the registered candidate preset compares with the baseline preset and with the spec. */
export function armSpecState(spec: LmeBudgetArmSpec): {
  readonly registered: boolean;
  readonly changedFields: readonly string[];
  readonly executable: boolean;
} {
  const candidate = cortexArmPresetOf(spec.name);
  const baseline = cortexArmPresetOf(LME_BUDGET_ARM_BASELINE);
  if (candidate === undefined || baseline === undefined) {
    return { registered: false, changedFields: [], executable: false };
  }
  const changed: string[] = [];
  const fields = ['granularity', 'stemming', 'time', 'evidence', 'limit', 'maxChars'] as const;
  for (const field of fields) {
    const candidateValue = candidate[field as keyof typeof candidate];
    const baselineValue = baseline[field as keyof typeof baseline];
    if (candidateValue !== baselineValue) changed.push(field);
  }
  const matchesSpec =
    candidate.name === spec.name &&
    candidate.granularity === spec.granularity &&
    candidate.stemming === spec.stemming &&
    candidate.time === spec.time &&
    candidate.evidence === spec.evidence &&
    candidate.limit === spec.limit &&
    candidate.maxChars === spec.maxChars;
  const changedSet = new Set(changed);
  const onlyBudget =
    changed.length === 2 && changedSet.has('limit') && changedSet.has('maxChars');
  return {
    registered: true,
    changedFields: [...changed].sort(),
    executable: matchesSpec && onlyBudget,
  };
}

/** Build the R495 record from the committed runs and the R494 shadow. */
export function buildBudgetArmRecord(input: LmeBudgetArmInput): LmeBudgetArmRecord {
  const runs = cleanRuns(input.runs);
  const shadow = cleanShadow(input.shadow);
  const specState = armSpecState(LME_BUDGET_ARM_SPEC);

  const readings: LmeBudgetRunReading[] = runs.map((run) => {
    const band = detectBand(run.usage, run.usd);
    return {
      id: run.id,
      record: run.record,
      sha256: run.sha256,
      arm: run.arm,
      meanPackChars: round1(run.meanPackChars),
      band,
      billCny: round4(run.usd * CNY_PER_USD),
      offPeakCny: billCnyOf(run.usage, 'off_peak'),
      hitShare: round4(run.usage.cachedTokens / run.usage.promptTokens),
      reproduced: band !== null,
    };
  });

  const projections: LmeBudgetProjection[] = runs.map((run) => {
    const fixed = projectUsage(run.usage, shadow.promptRatio, 'fixed');
    const scaled = projectUsage(run.usage, shadow.promptRatio, 'scaled');
    return {
      id: run.id,
      cacheFixed: {
        peakCny: billCnyOf(fixed, 'peak'),
        offPeakCny: billCnyOf(fixed, 'off_peak'),
      },
      cacheScaled: {
        peakCny: billCnyOf(scaled, 'peak'),
        offPeakCny: billCnyOf(scaled, 'off_peak'),
      },
    };
  });

  const offPeakFixed = priceRangeOf(projections.map((row) => row.cacheFixed.offPeakCny), round2);
  const offPeakScaled = priceRangeOf(projections.map((row) => row.cacheScaled.offPeakCny), round2);
  const peakFixed = priceRangeOf(projections.map((row) => row.cacheFixed.peakCny), round2);
  const peakScaled = priceRangeOf(projections.map((row) => row.cacheScaled.peakCny), round2);
  const baselineOffPeak = priceRangeOf(readings.map((row) => row.offPeakCny), round2);

  const perCallWorstBudget = round6(
    worstCaseCallCny(
      Math.ceil(shadow.budgetMeanChars) + LME_BUDGET_ARM_PROMPT_ALLOWANCE_CHARS,
      MEMORY_LANE_ANSWER_MAX_TOKENS,
      LME_BUDGET_ARM_MODEL,
    ),
  );
  const perCallWorstBaseline = round6(
    worstCaseCallCny(
      Math.ceil(Math.max(...runs.map((run) => run.meanPackChars))) + LME_BUDGET_ARM_PROMPT_ALLOWANCE_CHARS,
      MEMORY_LANE_ANSWER_MAX_TOKENS,
      LME_BUDGET_ARM_MODEL,
    ),
  );

  const budgetCeilingCny = ceilingOf(offPeakFixed.max + perCallWorstBudget);
  const baselineCeilingCny = ceilingOf(baselineOffPeak.max + perCallWorstBaseline);
  const ceilings: LmeBudgetCeilings = {
    perCallWorstCny: { budget: perCallWorstBudget, baseline: perCallWorstBaseline },
    budgetCny: budgetCeilingCny,
    baselineCny: baselineCeilingCny,
    pairCny: ceilingOf(budgetCeilingCny + baselineCeilingCny),
    headroomCny: round4(budgetCeilingCny - (offPeakFixed.max + perCallWorstBudget)),
  };
  const pairCeiling = ceilings.pairCny;

  const pairBestCny = round2(offPeakFixed.min + baselineOffPeak.min);
  const pairMedianCny = round2(offPeakFixed.median + baselineOffPeak.median);
  const pairWorstCny = round2(offPeakFixed.max + baselineOffPeak.max);
  const pricePerPointCny = round2(pairMedianCny / shadow.projectedDeltaPp);

  const r494ArmCny = round2(shadow.projectedArmCny);
  const r494PairCny = round2(shadow.projectedArmCny + shadow.baselineArmCny);
  const gates: LmeBudgetArmGates = {
    billsReproduce: readings.every((row) => row.reproduced),
    bandsDetected: readings.every((row) => row.band !== null),
    regimesEnough: readings.length >= LME_BUDGET_ARM_GATES.minRegimes,
    cacheSwampsBand: baselineOffPeak.max / baselineOffPeak.min > LME_BUDGET_ARM_GATES.cacheSpreadFactor,
    specExecutable: specState.executable,
    r494WithinRange: r494ArmCny >= offPeakFixed.min && r494ArmCny <= offPeakFixed.max,
    r494CoversWorst: r494ArmCny >= offPeakFixed.max,
    ceilingCoversWorst: ceilings.budgetCny + 1e-9 >= peakFixed.max + perCallWorstBudget,
  };

  const verdict: LmeBudgetArmVerdict = {
    ...gates,
    dispatchRecommended: false,
    expectedPairCny: pairMedianCny,
    worstPairCny: pairWorstCny,
    confirmationCny: pairCeiling,
    reason:
      `off-peak fixed-cache budget arm spans CNY ${String(offPeakFixed.min)}-${String(offPeakFixed.max)} ` +
      `(median ${String(offPeakFixed.median)}), R494 priced CNY ${String(r494ArmCny)}; ` +
      `pair median CNY ${String(pairMedianCny)}, ceiling CNY ${String(pairCeiling)}; ` +
      `no paid arm dispatched`,
  };

  return {
    schema: LME_BUDGET_ARM_SCHEMA,
    metric: LME_BUDGET_ARM_METRIC,
    arm: {
      candidate: LME_BUDGET_ARM_SPEC,
      registered: specState.registered,
      changedFields: specState.changedFields,
      executable: specState.executable,
    },
    rateCard: {
      name: RATE_CARD.name,
      model: LME_BUDGET_ARM_MODEL,
      cnyPerUsd: CNY_PER_USD,
      peak: { ...RATE_CARD.prices[LME_BUDGET_ARM_MODEL]!.peak },
      offPeak: { ...RATE_CARD.prices[LME_BUDGET_ARM_MODEL]!.off_peak },
    },
    source: { record: shadow.record, sha256: shadow.sha256, config: shadow.config },
    runs: readings,
    projections,
    price: {
      offPeakFixed,
      offPeakScaled,
      peakFixed,
      peakScaled,
      baselineOffPeak,
      pairBestCny,
      pairMedianCny,
      pairWorstCny,
      pricePerPointCny,
    },
    r494: {
      promptRatio: shadow.promptRatio,
      recoveredTruncated: shadow.recoveredTruncated,
      truncatedTasks: shadow.truncatedTasks,
      netFull: shadow.netFull,
      projectedDeltaPp: shadow.projectedDeltaPp,
      armCny: r494ArmCny,
      pairCny: r494PairCny,
      baselineCny: round2(shadow.baselineArmCny),
    },
    ceiling: ceilings,
    gates,
    verdict,
    cost: { calls: 0, cny: 0 },
    limitations: [
      'every price is arithmetic over five committed token totals and the committed rate card; no model and no embedder was called this round',
      'the two cache projections bracket the unknown: cache fixed holds cachedTokens at the run observed while the prompt grows, cache scaled grows them with it; the real provider behavior lies between and is not controlled by this repository',
      'the pair estimate sums per-regime medians and sums per-regime extremes, which treats the two dispatches as independent draws from the observed regime set; the pair ceiling is the sum of the two arm ceilings',
      'the per-call worst bound is the committed worstCaseCallCny of the mean pack characters plus a 1,024-character allowance for the question and instructions; the exact rendered prompt length is only known at dispatch time',
      'the projected gain +1.72 pp and the 12 of 66 recovery are the R494 shadow numbers, a projection from class accuracy and token coverage, not an accuracy measurement',
      'the band of a future dispatch is a function of the wall-clock hour UTC; the ceiling is set off-peak so a peak dispatch would stop at the cost ceiling rather than complete',
      'no paid arm is dispatched this round and no outcome authorises a purchase without the user naming the ceiling',
    ],
  };
}

/** Rebuild the record from the same input and require the stored bytes to match. */
export function checkBudgetArmRecord(record: LmeBudgetArmRecord, input: LmeBudgetArmInput): void {
  if (record.schema !== LME_BUDGET_ARM_SCHEMA) {
    throw new RangeError(`record schema must be ${LME_BUDGET_ARM_SCHEMA}`);
  }
  const rebuilt = buildBudgetArmRecord(input);
  if (JSON.stringify(record) !== JSON.stringify(rebuilt)) {
    throw new RangeError('record does not recompute to itself from the committed runs and shadow');
  }
}

/** One readback line per fact, in the order the round reports them. */
export function budgetArmLines(record: LmeBudgetArmRecord): readonly string[] {
  const lines: string[] = [];
  for (const run of record.runs) {
    lines.push(
      `[budget-arm] run=${run.id} chars=${String(run.meanPackChars)} band=${run.band ?? 'undetected'} ` +
        `hitShare=${run.hitShare.toFixed(4)} billCny=${String(run.billCny)} offPeakCny=${String(run.offPeakCny)}`,
    );
  }
  for (const row of record.projections) {
    lines.push(
      `[budget-arm] projection=${row.id} fixedPeak=${String(row.cacheFixed.peakCny)} fixedOffPeak=${String(row.cacheFixed.offPeakCny)} ` +
        `scaledPeak=${String(row.cacheScaled.peakCny)} scaledOffPeak=${String(row.cacheScaled.offPeakCny)}`,
    );
  }
  const price = record.price;
  lines.push(
    `[budget-arm] offPeakFixed=${String(price.offPeakFixed.min)}/${String(price.offPeakFixed.median)}/${String(price.offPeakFixed.max)} ` +
      `offPeakScaled=${String(price.offPeakScaled.min)}/${String(price.offPeakScaled.median)}/${String(price.offPeakScaled.max)} ` +
      `r494Arm=${String(record.r494.armCny)} r494Pair=${String(record.r494.pairCny)}`,
  );
  lines.push(
    `[budget-arm] pair best/median/worst CNY ${String(price.pairBestCny)}/${String(price.pairMedianCny)}/${String(price.pairWorstCny)} ` +
      `ceilings arm=${String(record.ceiling.budgetCny)} baseline=${String(record.ceiling.baselineCny)} pair=${String(record.ceiling.pairCny)} ` +
      `perPoint=${String(price.pricePerPointCny)}`,
  );
  lines.push(
    `[budget-arm] gates billsReproduce=${String(record.gates.billsReproduce)} cacheSwampsBand=${String(record.gates.cacheSwampsBand)} ` +
      `specExecutable=${String(record.gates.specExecutable)} r494CoversWorst=${String(record.gates.r494CoversWorst)} ` +
      `ceilingCoversWorst=${String(record.gates.ceilingCoversWorst)} dispatchRecommended=${String(record.verdict.dispatchRecommended)}`,
  );
  lines.push(`[budget-arm] ${record.verdict.reason}`);
  return lines;
}

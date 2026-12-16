/**
 * R335b models the conservative stacking of three billing levers — a fixed prompt prefix served from
 * the disk cache, the batch API, and off-peak scheduling — and refuses to claim the absurd saving a
 * naive multiplication of their headline discounts would produce. The question this answers is: if
 * each lever is advertised as 90% / 50% / 50% off, what does an honest combined bill look like?
 *
 * The load-bearing distinction is between token pools and schedule factors:
 *   - the prefix cache price applies ONLY to the stable prefix tokens; variable tokens still pay
 *     the peak input rate (a cached prefix that starts at token 0 is what earns the hit rate);
 *   - batch and off-peak are schedule multipliers on the WHOLE call. They do not stack by default:
 *     a provider honours one schedule discount, so two 0.5 levers give 0.5, not 0.25. A naiveStack
 *     switch exists only as a labelled counterexample showing where the ~1% folklore comes from.
 *
 * Every figure is arithmetic over a committed fixture's rate card and workload. Published discounts
 * live only in a reference field and never decide a verdict. No model, embedding or network call.
 */
import { createHash } from 'node:crypto';

export const PREFIX_BATCH_SCHEDULE_SCHEMA = 'microglia.prefix-batch-schedule/1';
export const PREFIX_BATCH_SCHEDULE_METRIC = 'prefix-batch-schedule@cache+batch+offpeak@fixture@1';

export type RateCard = {
  readonly inputPerM: number;
  readonly cachedInputPerM: number;
  readonly outputPerM: number;
};

export type Workload = {
  readonly prefixTokens: number;
  readonly variableTokens: number;
  readonly outputTokens: number;
};

export type Levers = {
  readonly cache: boolean;
  readonly batch: boolean;
  readonly offpeak: boolean;
  /** Labelled counterexample: multiply the schedule factors instead of capping at the best one. */
  readonly naiveStack: boolean;
};

export type PrefixBatchScheduleInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reportedCacheInputSavingPct: number;
    readonly reportedBatchDiscount: number;
    readonly reportedOffPeakDiscount: number;
  };
  readonly rateCard: RateCard;
  readonly workload: Workload;
  readonly levers: Levers;
  readonly verdictThresholds: {
    readonly minSavingPct: number;
    readonly maxSavingPct: number;
  };
};

export type ScheduleCost = {
  readonly baselineCost: number;
  readonly optimizedCost: number;
  readonly conservativeSavingPct: number;
  readonly naiveStackedCost: number;
  readonly naiveStackedSavingPct: number;
  readonly scheduleFactor: number;
  readonly prefixInputCost: number;
  readonly uncachedInputCost: number;
  readonly outputCost: number;
};

export type ScheduleVerdict = {
  readonly prefixCacheEffective: boolean;
  readonly scheduleDiscountCapped: boolean;
  readonly savingInConservativeBand: boolean;
  readonly monotoneInPrefix: boolean;
  readonly replicationVerified: boolean;
};

export type PrefixBatchScheduleRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly levers: Levers;
  readonly cost: ScheduleCost;
  readonly verdict: ScheduleVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round(value: number, dp: number): number {
  const m = 10 ** dp;
  return Math.round(value * m) / m;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be non-negative`);
  return value;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

/** Percentage reduction from a positive baseline to a non-negative optimized cost. */
export function savingPct(baseline: number, optimized: number): number {
  if (!(baseline > 0)) throw new RangeError('baseline must be positive');
  if (!(optimized >= 0)) throw new RangeError('optimized must be non-negative');
  return round(((baseline - optimized) / baseline) * 100, 2);
}

/** Input cost in currency units; the prefix is billed at the cache-hit rate only when caching is on. */
export function inputCost(prefixTokens: number, variableTokens: number, rates: RateCard, cache: boolean): number {
  const prefixRate = cache ? rates.cachedInputPerM : rates.inputPerM;
  return round((prefixTokens * prefixRate + variableTokens * rates.inputPerM) / 1e6, 6);
}

/**
 * Schedule multiplier. Batch and off-peak do not stack by default: the best single schedule discount
 * wins (0.5). Only the labelled naiveStack counterexample multiplies them into 0.25.
 */
export function effectiveScheduleFactor(batch: boolean, offpeak: boolean, naiveStack: boolean): number {
  if (!batch && !offpeak) return 1;
  if (naiveStack && batch && offpeak) return 0.25;
  return 0.5;
}

/** sha256 of a fixture's bytes. */
export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateInput(input: PrefixBatchScheduleInput): void {
  if (input.schema !== PREFIX_BATCH_SCHEDULE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const r = input.rateCard;
  const peak = finite(r.inputPerM, 'inputPerM');
  if (!(peak > 0)) throw new RangeError('inputPerM must be positive');
  const cached = finite(r.cachedInputPerM, 'cachedInputPerM');
  if (!(cached > 0)) throw new RangeError('cachedInputPerM must be positive');
  if (cached > peak) throw new RangeError('cachedInputPerM must not exceed inputPerM');
  finite(r.outputPerM, 'outputPerM');
  if (!(r.outputPerM > 0)) throw new RangeError('outputPerM must be positive');
  const w = input.workload;
  nonNegative(w.prefixTokens, 'prefixTokens');
  nonNegative(w.variableTokens, 'variableTokens');
  nonNegative(w.outputTokens, 'outputTokens');
  bool(input.levers.cache, 'cache');
  bool(input.levers.batch, 'batch');
  bool(input.levers.offpeak, 'offpeak');
  bool(input.levers.naiveStack, 'naiveStack');
  const lo = finite(input.verdictThresholds.minSavingPct, 'minSavingPct');
  const hi = finite(input.verdictThresholds.maxSavingPct, 'maxSavingPct');
  if (lo > hi) throw new RangeError('minSavingPct must not exceed maxSavingPct');
}

export function buildPrefixBatchSchedule(input: PrefixBatchScheduleInput): PrefixBatchScheduleRecord {
  validateInput(input);
  const { rateCard: r, workload: w, levers: l } = input;
  const uncachedInputCost = inputCost(w.prefixTokens, w.variableTokens, r, false);
  const prefixInputCost = inputCost(w.prefixTokens, w.variableTokens, r, l.cache);
  const outputCost = round((w.outputTokens * r.outputPerM) / 1e6, 6);

  const baselineCost = round(uncachedInputCost + outputCost, 6);
  const scheduleFactor = effectiveScheduleFactor(l.batch, l.offpeak, l.naiveStack);
  const optimizedCost = round((prefixInputCost + outputCost) * scheduleFactor, 6);
  const conservativeSavingPct = savingPct(baselineCost, optimizedCost);

  // Naive counterexample: cache EVERY input token at the hit rate and multiply both schedule factors.
  const naiveInputCost = round(((w.prefixTokens + w.variableTokens) * r.cachedInputPerM) / 1e6, 6);
  const naiveFactor = effectiveScheduleFactor(true, true, true);
  const naiveStackedCost = round((naiveInputCost + outputCost) * naiveFactor, 6);
  const naiveStackedSavingPct = savingPct(baselineCost, naiveStackedCost);

  const cost: ScheduleCost = {
    baselineCost, optimizedCost, conservativeSavingPct, naiveStackedCost, naiveStackedSavingPct,
    scheduleFactor, prefixInputCost, uncachedInputCost, outputCost,
  };

  // Monotonicity: doubling the stable prefix can only widen the cached-vs-peak gap (cache on).
  const doubledPrefixInput = inputCost(w.prefixTokens * 2, w.variableTokens, r, l.cache);
  const doubledBaseline = round(uncachedInputCost + w.prefixTokens * r.inputPerM / 1e6 + outputCost, 6);
  const doubledOptimized = round((doubledPrefixInput + outputCost) * scheduleFactor, 6);
  const monotoneInPrefix = savingPct(doubledBaseline, doubledOptimized) >= conservativeSavingPct;

  const prefixCacheEffective = l.cache && prefixInputCost < uncachedInputCost;
  const scheduleDiscountCapped = scheduleFactor >= 0.5;
  const savingInConservativeBand = conservativeSavingPct >= input.verdictThresholds.minSavingPct
    && conservativeSavingPct <= input.verdictThresholds.maxSavingPct;
  const verdict: ScheduleVerdict = {
    prefixCacheEffective,
    scheduleDiscountCapped,
    savingInConservativeBand,
    monotoneInPrefix,
    replicationVerified: prefixCacheEffective && scheduleDiscountCapped && savingInConservativeBand && monotoneInPrefix,
  };

  return {
    schema: PREFIX_BATCH_SCHEDULE_SCHEMA,
    metric: PREFIX_BATCH_SCHEDULE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    levers: l,
    cost,
    verdict,
    dimensions: [
      { name: 'within-fixture lever comparison', status: 'comparable', reason: 'Baseline, conservative and naive bills use one rate card and one workload from the same fixture.' },
      { name: 'published 90/50/50 discounts', status: 'not-comparable', reason: 'Headline vendor discounts are reference only and are not remeasured against a live bill.' },
      { name: 'naive stacked saving as an achievable rate', status: 'not-comparable', reason: 'The naive product is a labelled counterexample, not a bill a provider honours.' },
    ],
    notes: [
      'The prefix cache price applies only to stable prefix tokens; variable tokens pay the peak input rate.',
      'Batch and off-peak do not stack by default: two 0.5 schedule levers give 0.5, not 0.25.',
      'naiveStack is a labelled counterexample showing where the ~1% multiplication folklore comes from.',
    ],
    limitations: [
      'The rate card and workload are teaching fixtures, not a live provider bill.',
      'Cache-hit eligibility (a truly identical token-0 prefix) is assumed by the fixture boolean.',
      'No model, embedding or network call is made; this audits billing arithmetic, not a real invoice.',
    ],
  };
}

export function checkPrefixBatchSchedule(record: PrefixBatchScheduleRecord, input: PrefixBatchScheduleInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildPrefixBatchSchedule(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function prefixBatchScheduleLines(record: PrefixBatchScheduleRecord): string[] {
  const v = record.verdict;
  const c = record.cost;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `prefix cache effective: ${status(v.prefixCacheEffective)}`,
    `schedule discount capped: ${status(v.scheduleDiscountCapped)}`,
    `saving in conservative band: ${status(v.savingInConservativeBand)}`,
    `monotone in prefix: ${status(v.monotoneInPrefix)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `baseline cost: ${c.baselineCost}`,
    `optimized cost: ${c.optimizedCost}`,
    `schedule factor: ${c.scheduleFactor}`,
    `conservative saving: ${c.conservativeSavingPct}%`,
    `naive stacked saving: ${c.naiveStackedSavingPct}%`,
  ];
}

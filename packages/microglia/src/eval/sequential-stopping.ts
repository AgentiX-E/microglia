/**
 * R334 implements the three sequential-stopping strategies behind one runtime switch and adds a
 * zero-call validation harness driven entirely by a committed fixture. The question this answers
 * is: can we stop an evaluation as soon as the statistics allow, instead of always paying for the
 * full fixed sample — and which of the three rules is appropriate in which scenario?
 *
 * Three strategies, one interface (stopDecision returns a StopDecision for any of them):
 *   - wilson:   single-score precision stopping. Stop when the Wilson score CI half-width (in
 *               percentage points) falls to epsilonPp. This is NOT anytime-valid: it assumes a
 *               pre-registered look schedule. Reported honestly as an unvalidated boundary.
 *   - msprt:    mixture sequential probability ratio test (Beta-Bernoulli mixture likelihood
 *               ratio against a point null p0). Stop when log Lambda > log(1/alpha). Ville's
 *               inequality makes it anytime-valid: repeated peeking does not inflate type-I error.
 *               This is the Optimizely/Statsig production construction.
 *   - eprocess: e-process / test martingale against a COMPOSITE null [p0-delta, p0+delta]. Stop
 *               when the log e-value exceeds log(1/alpha). Also anytime-valid, more conservative
 *               than the point-null mSPRT, and the Celeus (NeurIPS 2026) construction.
 *
 * The validation harness replays four committed 0/1 trajectories (null, effect, mixed, peek):
 *   - anytimeValidity:    neither anytime-valid rule fires efficacy on a null trajectory;
 *   - essSaving:          on the effect trajectory a rule stops before maxSamples, saving calls;
 *   - naivePeekInflation: the adversarial peek trajectory fools a naive fixed-horizon z peek but
 *                         not the anytime-valid rules (a real, deterministic counterexample);
 *   - selectorCorrect:    a deterministic, pure selectStopper(scenario) maps every scenario to
 *                         its expected strategy. No LLM is in the control plane.
 *
 * Every verdict is arithmetic over fixture bytes. No model, embedding or network call is made;
 * published savings appear only in a reference field and never decide a verdict.
 */
import { createHash } from 'node:crypto';

export const SEQUENTIAL_STOPPING_SCHEMA = 'microglia.sequential-stopping/1';
export const SEQUENTIAL_STOPPING_METRIC = 'sequential-stopping@3strategy@fixture@1';

export const STOPPER_STRATEGIES = ['wilson', 'msprt', 'eprocess'] as const;
export type StopperStrategy = (typeof STOPPER_STRATEGIES)[number];
export type StopReason = 'precision' | 'efficacy' | 'exhausted';

export type Trial = readonly (0 | 1)[];

export type Scenario = {
  readonly id: string;
  readonly goal: 'single-score' | 'paired-compare';
  readonly monitoring: 'continuous' | 'scheduled';
  readonly nullType: 'point' | 'composite';
  readonly preRegisteredLooks: boolean;
  readonly expected: StopperStrategy;
};

export type SequentialStoppingInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reportedSavingsPct: readonly number[];
    readonly reportedNaivePeekFprPct: number;
  };
  readonly alpha: number;
  readonly epsilonPp: number;
  readonly maxSamples: number;
  readonly batch: number;
  readonly p0: number;
  readonly compositeDelta: number;
  readonly trials: {
    readonly null: Trial;
    readonly effect: Trial;
    readonly mixed: Trial;
    readonly peek: Trial;
  };
  readonly scenarios: readonly Scenario[];
  readonly verdictThresholds: {
    readonly typeIMaxPct: number;
    readonly minEssSavingPct: number;
    readonly minAgreementPct: number;
  };
};

export type StopDecision = {
  readonly stop: boolean;
  readonly reason: StopReason;
  readonly n: number;
  readonly evidence: number;
  readonly threshold: number;
};

export type StrategyMeta = {
  readonly strategy: StopperStrategy;
  readonly anytimeValid: boolean;
  readonly purpose: string;
  readonly nullType: 'point' | 'composite' | 'none';
};

export type TrialReading = {
  readonly trial: string;
  readonly strategy: StopperStrategy;
  readonly stop: boolean;
  readonly reason: StopReason;
  readonly n: number;
  readonly essSavingPct: number;
};

export type SelectorReading = {
  readonly id: string;
  readonly chosen: StopperStrategy;
  readonly expected: StopperStrategy;
  readonly correct: boolean;
  readonly reason: string;
};

export type SequentialStoppingRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly alpha: number;
  readonly epsilonPp: number;
  readonly batch: number;
  readonly maxSamples: number;
  readonly strategies: readonly StrategyMeta[];
  readonly trials: {
    readonly null: { readonly readings: readonly TrialReading[] };
    readonly effect: { readonly readings: readonly TrialReading[] };
    readonly mixed: { readonly readings: readonly TrialReading[] };
    readonly peek: {
      readonly readings: readonly TrialReading[];
      readonly naivePeekRejectAt: number | null;
    };
  };
  readonly selector: readonly SelectorReading[];
  readonly verdict: {
    readonly anytimeValidity: boolean;
    readonly essSaving: boolean;
    readonly naivePeekInflation: boolean;
    readonly selectorCorrect: boolean;
    readonly replicationVerified: boolean;
  };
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

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

/** log B(a,b) via log-gamma. */
function lbeta(a: number, b: number): number {
  return lgamma(a) + lgamma(b) - lgamma(a + b);
}

/**
 * Lanczos log-gamma for z >= 1, the only range lbeta uses here (a=1+s, b=1+n-s, a+b>=2).
 * The reflection branch for z<0.5 is deliberately omitted: it is unreachable from lbeta and a
 * defensive branch that can never fire is dead code.
 */
function lgamma(z: number): number {
  const g = 7;
  const c = [
    0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.323428777653,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6,
    1.5056327351493116e-7,
  ];
  const zz = z - 1;
  let x = c[0]!;
  for (let i = 1; i < g + 2; i++) x += c[i]! / (zz + i);
  const t = zz + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Wilson score interval half-width, in percentage points. `z` is the normal critical value.
 * This is the precision statistic for the wilson strategy; it is not anytime-valid.
 */
export function wilsonHalfWidthPp(successes: number, n: number, z: number): number {
  if (!(n > 0)) throw new RangeError('n must be positive');
  const p = successes / n;
  const den = 1 + (z * z) / n;
  const ctr = (z / den) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return round(ctr * 100, 6);
}

/**
 * Log of the Beta(a,b)-mixture Bernoulli likelihood ratio against point null p0:
 *   log [ B(a+s, b+n-s) / (B(a,b) p0^s (1-p0)^(n-s)) ].
 * This is the mSPRT statistic; exp of it is a test martingale under the null.
 */
export function mixtureLogLikelihoodRatio(successes: number, n: number, p0: number, a: number, b: number): number {
  if (!(p0 > 0 && p0 < 1)) throw new RangeError('p0 must be in (0,1)');
  return lbeta(a + successes, b + n - successes) - lbeta(a, b)
    - successes * Math.log(p0) - (n - successes) * Math.log(1 - p0);
}

/**
 * Log e-value against a composite null [p0-delta, p0+delta]: the mixture likelihood ratio is
 * evaluated at the null point closest to the observed proportion (the least favourable null),
 * which takes the infimum over the null and keeps the value valid but conservative.
 */
export function eprocessLogValue(
  successes: number, n: number, p0: number, delta: number, a: number, b: number,
): number {
  if (!(p0 > 0 && p0 < 1)) throw new RangeError('p0 must be in (0,1)');
  if (!(delta >= 0 && delta < 1)) throw new RangeError('delta must be in [0,1)');
  const ph = successes / n;
  const lo = Math.max(1e-9, p0 - delta);
  const hi = Math.min(1 - 1e-9, p0 + delta);
  const nearest = Math.min(Math.max(ph, lo), hi);
  return mixtureLogLikelihoodRatio(successes, n, nearest, a, b);
}

/** Standard normal upper quantile for a two-sided level alpha, via bisection on erf-free tail. */
function zForAlpha(alpha: number): number {
  // Abramowitz-Stegun upper-tail approximation, accurate to ~1e-7. The bisection only ever
  // evaluates x > 0, so the sign branch and Math.abs are deliberately omitted as dead code.
  const upperTailToCdf = (x: number): number => {
    const t = 1 / (1 + 0.2316419 * x);
    const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
    const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return 1 - p;
  };
  let lo = 0;
  let hi = 10;
  const target = 1 - alpha / 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (upperTailToCdf(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Naive fixed-horizon z test peeked every `batch`; returns the first n that (wrongly) rejects. */
export function naivePeekRejectAt(trial: Trial, p0: number, batch: number, alpha: number): number | null {
  const z = zForAlpha(alpha);
  let s = 0;
  for (let n = 1; n <= trial.length; n++) {
    s += trial[n - 1]!;
    if (n % batch !== 0) continue;
    const ph = s / n;
    const se = Math.sqrt((p0 * (1 - p0)) / n);
    if (se > 0 && (ph - p0) / se > z) return n;
  }
  return null;
}

/**
 * Run one strategy over a trajectory, checking every `batch` samples. Returns the decision at
 * the first stopping point, or an exhausted decision at maxSamples.
 */
export function stopDecision(
  strategy: StopperStrategy, trial: Trial, cfg: Pick<SequentialStoppingInput, 'alpha' | 'epsilonPp' | 'batch' | 'maxSamples' | 'p0' | 'compositeDelta'>,
): StopDecision {
  const z = 1.959963984540054;
  const logThreshold = Math.log(1 / cfg.alpha);
  const nCap = Math.min(cfg.maxSamples, trial.length);
  let s = 0;
  for (let n = 1; n <= nCap; n++) {
    s += trial[n - 1]!;
    if (n % cfg.batch !== 0) continue;
    if (strategy === 'wilson') {
      const hw = wilsonHalfWidthPp(s, n, z);
      if (hw <= cfg.epsilonPp) return { stop: true, reason: 'precision', n, evidence: hw, threshold: cfg.epsilonPp };
    } else if (strategy === 'msprt') {
      const ll = mixtureLogLikelihoodRatio(s, n, cfg.p0, 1, 1);
      if (ll > logThreshold) return { stop: true, reason: 'efficacy', n, evidence: round(ll, 6), threshold: round(logThreshold, 6) };
    } else if (strategy === 'eprocess') {
      const ll = eprocessLogValue(s, n, cfg.p0, cfg.compositeDelta, 1, 1);
      if (ll > logThreshold) return { stop: true, reason: 'efficacy', n, evidence: round(ll, 6), threshold: round(logThreshold, 6) };
    } else {
      throw new RangeError('unknown strategy');
    }
  }
  return { stop: false, reason: 'exhausted', n: nCap, evidence: 0, threshold: 0 };
}

/**
 * Pure, deterministic scenario -> strategy mapping. No LLM, no state, no network.
 * Pre-registered few-look designs and single-score goals use wilson; a composite null uses the
 * e-process; a continuous point-null paired comparison uses mSPRT.
 */
export function selectStopper(scenario: Scenario): { strategy: StopperStrategy; reason: string } {
  if (scenario.goal === 'single-score') return { strategy: 'wilson', reason: 'single-score precision stopping needs a CI width, not a hypothesis test' };
  if (scenario.monitoring === 'scheduled' && scenario.preRegisteredLooks) return { strategy: 'wilson', reason: 'few pre-registered looks make a group-style width rule appropriate' };
  if (scenario.nullType === 'composite') return { strategy: 'eprocess', reason: 'a composite null needs an anytime-valid e-process taking the infimum over the null' };
  return { strategy: 'msprt', reason: 'a continuous point-null paired comparison is the mSPRT setting' };
}

/** sha256 of a fixture's bytes. */
export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateInput(input: SequentialStoppingInput): void {
  if (input.schema !== SEQUENTIAL_STOPPING_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const alpha = finite(input.alpha, 'alpha');
  if (!(alpha > 0 && alpha < 1)) throw new RangeError('alpha must be in (0,1)');
  const p0 = finite(input.p0, 'p0');
  if (!(p0 > 0 && p0 < 1)) throw new RangeError('p0 must be in (0,1)');
  const delta = finite(input.compositeDelta, 'compositeDelta');
  if (!(delta >= 0 && delta < 1)) throw new RangeError('compositeDelta must be in [0,1)');
  finite(input.epsilonPp, 'epsilonPp');
  const max = finite(input.maxSamples, 'maxSamples');
  if (!Number.isInteger(max) || max <= 0) throw new RangeError('maxSamples must be a positive integer');
  const batch = finite(input.batch, 'batch');
  if (!Number.isInteger(batch) || batch <= 0) throw new RangeError('batch must be a positive integer');
  for (const name of ['null', 'effect', 'mixed', 'peek'] as const) {
    const trial = input.trials[name];
    if (!Array.isArray(trial)) throw new RangeError(`trials.${name} must be an array`);
    if (trial.length > max) throw new RangeError(`trials.${name} too long`);
    for (const v of trial) {
      if (v !== 0 && v !== 1) throw new RangeError(`trials.${name} must be 0/1`);
    }
  }
  for (const s of input.scenarios) {
    nonEmpty(s.id, 'scenario.id');
    if (!(STOPPER_STRATEGIES as readonly string[]).includes(s.expected)) throw new RangeError('unknown expected strategy');
  }
  finite(input.verdictThresholds.typeIMaxPct, 'typeIMaxPct');
  finite(input.verdictThresholds.minEssSavingPct, 'minEssSavingPct');
  finite(input.verdictThresholds.minAgreementPct, 'minAgreementPct');
}

const STRATEGY_META: readonly StrategyMeta[] = [
  { strategy: 'wilson', anytimeValid: false, purpose: 'single-score precision stopping', nullType: 'none' },
  { strategy: 'msprt', anytimeValid: true, purpose: 'point-null efficacy stopping', nullType: 'point' },
  { strategy: 'eprocess', anytimeValid: true, purpose: 'composite-null efficacy stopping', nullType: 'composite' },
];

function essSavingPct(n: number, max: number): number {
  return round(((max - n) / max) * 100, 2);
}

function reading(trial: string, strategy: StopperStrategy, trialData: Trial, cfg: SequentialStoppingInput): TrialReading {
  const d = stopDecision(strategy, trialData, cfg);
  return {
    trial, strategy, stop: d.stop, reason: d.reason, n: d.n,
    essSavingPct: essSavingPct(d.n, cfg.maxSamples),
  };
}

export function buildSequentialStopping(input: SequentialStoppingInput): SequentialStoppingRecord {
  validateInput(input);
  const cfg = input;
  const readSet = (name: 'null' | 'effect' | 'mixed' | 'peek'): readonly TrialReading[] =>
    STOPPER_STRATEGIES.map((s) => reading(name, s, input.trials[name], cfg));

  const nullReadings = readSet('null');
  const effectReadings = readSet('effect');
  const mixedReadings = readSet('mixed');
  const peekReadings = readSet('peek');
  const naiveReject = naivePeekRejectAt(input.trials.peek, input.p0, input.batch, input.alpha);

  // Only the anytime-valid rules (msprt, eprocess) are subject to type-I error on a null; wilson
  // is a CI-width rule that may legitimately precision-stop on a null trajectory.
  const avOnNull = nullReadings.filter((r) => r.strategy !== 'wilson');
  const anytimeValidity = avOnNull.every((r) => r.reason === 'exhausted');
  const msprtEffect = effectReadings.find((r) => r.strategy === 'msprt')!;
  const essSaving = msprtEffect.essSavingPct >= input.verdictThresholds.minEssSavingPct;
  const avOnPeek = peekReadings.filter((r) => r.strategy !== 'wilson');
  const naivePeekInflation = naiveReject !== null
    && avOnPeek.every((r) => r.reason === 'exhausted');
  const selector = input.scenarios.map((s) => {
    const chosen = selectStopper(s);
    return { id: s.id, chosen: chosen.strategy, expected: s.expected, correct: chosen.strategy === s.expected, reason: chosen.reason };
  });
  const selectorCorrect = selector.every((r) => r.correct);
  const replicationVerified = anytimeValidity && essSaving && naivePeekInflation && selectorCorrect;

  return {
    schema: SEQUENTIAL_STOPPING_SCHEMA,
    metric: SEQUENTIAL_STOPPING_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    alpha: input.alpha,
    epsilonPp: input.epsilonPp,
    batch: input.batch,
    maxSamples: input.maxSamples,
    strategies: STRATEGY_META,
    trials: {
      null: { readings: nullReadings },
      effect: { readings: effectReadings },
      mixed: { readings: mixedReadings },
      peek: { readings: peekReadings, naivePeekRejectAt: naiveReject },
    },
    selector,
    verdict: { anytimeValidity, essSaving, naivePeekInflation, selectorCorrect, replicationVerified },
    dimensions: [
      { name: 'within-fixture strategy comparison', status: 'comparable', reason: 'All strategies replay the same committed trajectories under one alpha, batch and maxSamples.' },
      { name: 'published savings percentages', status: 'not-comparable', reason: 'Reported 80%/54-62% come from other harnesses and are reference only, never a verdict input.' },
      { name: 'wilson precision stop as type-I evidence', status: 'not-comparable', reason: 'Wilson is a CI-width rule, not anytime-valid; a precision stop on a null trajectory is not a false rejection.' },
    ],
    notes: [
      'msprt and eprocess are anytime-valid: repeated peeking does not inflate type-I error (Ville inequality).',
      'wilson is a pre-registered precision rule and is honestly reported as not anytime-valid.',
      'selectStopper is a pure deterministic map; there is no LLM in the runtime control plane.',
      'The peek trajectory is a real adversarial null where naive z-peeking rejects but anytime-valid rules do not.',
    ],
    limitations: [
      'The trajectories are deterministic teaching fixtures, not LoCoMo / SWE-bench runs.',
      'The 80/54-62/70% literature savings are a reference field and are not remeasured here.',
      'No model, embedding or network call is made; this audits the stopping arithmetic and selector, not a live model run.',
    ],
  };
}

export function checkSequentialStopping(record: SequentialStoppingRecord, input: SequentialStoppingInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildSequentialStopping(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function sequentialStoppingLines(record: SequentialStoppingRecord): string[] {
  const v = record.verdict;
  const ms = record.trials.effect.readings.find((r) => r.strategy === 'msprt')!;
  return [
    `metric: ${record.metric}`,
    `anytime validity: ${v.anytimeValidity}`,
    `ess saving: ${v.essSaving}`,
    `naive peek inflation: ${v.naivePeekInflation}`,
    `selector correct: ${v.selectorCorrect}`,
    `replication verified: ${v.replicationVerified}`,
    `msprt ESS saving: ${ms.essSavingPct}%`,
    `naive peek reject at: ${record.trials.peek.naivePeekRejectAt}`,
    ...record.trials.effect.readings.map((r) => `  effect ${r.strategy}: stop ${r.stop} at n=${r.n} (${r.reason}) saving ${r.essSavingPct}%`),
    ...record.selector.map((s) => `  scenario ${s.id}: ${s.chosen} (${s.correct ? 'ok' : 'MISMATCH'}) - ${s.reason}`),
  ];
}

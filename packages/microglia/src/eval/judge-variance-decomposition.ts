/**
 * R343 — judge variance decomposition: replay the Minimum Viable Validation Protocol over a
 * domain-neutral demonstration matrix and decide whether a measured ranking signal survives the
 * judge noise it would inherit if a model judge were used.
 *
 * ## The gap this closes (standing directives 6 and 8: the evaluation method itself must be sound)
 *
 * R341/R342 decide whether a memory helps using EXECUTION outcomes (a paired win/loss is ground
 * truth). That is deliberate: a model judge on hard tasks can be confidently wrong. arXiv 2606.19544
 * (Norman et al., 2026; 21 judges, 541k judgments) shows why — raw exact-match agreement overstates
 * discrimination by 33-41 pp on MT-Bench, judge rankings shift by up to 14 places across benchmarks,
 * and high test-retest reliability can coexist with severe position bias. If the project ever routes
 * a ranking decision through an LLM judge, these are the failure modes that must be bounded. This
 * module implements the protocol as ZERO-call arithmetic so the bound is visible before any judge is
 * paid for, and checks the real R323 signal margin against the detectable floor from R314.
 *
 * ## Arithmetic (MVP protocol + prediction-powered inference, all fixture-derived)
 *
 *   Deflation(em, kappa)        = em - kappa                                    (exact match minus kappa)
 *   alpha(A, B)                 = kappa over items both raters scored           (Krippendorff alpha, binary)
 *   flipRate(P)                 = mean I[ab != ba]                              (position swap conflicts)
 *   bias(P)                     = |mean I[ab] - 0.5|                            (position bias)
 *   rankShift(A, B)             = max_x |pos_A(x) - pos_B(x)|                   (cross-protocol drift)
 *   paradox                     = alpha > 0.95 AND bias > 0.10                  (consistency-bias paradox)
 *   ppi(theta, resid, n)        = theta - resid, halfWidth = 1.96 sqrt(d/n)     (PPI correction + CI)
 *   margin                      = netGainPp / meanDetectablePp                  (signal over noise floor)
 *
 * A verdict is trusted only when deflation is detected (raw agreement is not mistaken for kappa),
 * deflation is inside budget, test-retest and committee agreement clear their floors, position is
 * stable, rank is stable, no paradox fires, the PPI interval is tight, and the real signal margin
 * exceeds the noise floor. Published numbers live only in `reference` and never decide a verdict.
 *
 * ## Falsifiability
 *
 * Ten verdicts are derived from the fixture; each has a dedicated perturbing input that flips it and
 * flips `replicationVerified` with it. A domain-specific schema (nl2sql/text2charts/data2charts) is
 * refused at runtime — the module stays generic. Pure and deterministic; no clock, network, model or
 * embedding call, zero cost.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const JUDGE_VARIANCE_DECOMPOSITION_SCHEMA = 'microglia.judge-variance-decomposition/1';
export const JUDGE_VARIANCE_DECOMPOSITION_METRIC = 'judge-variance-decomposition@mvp-protocol-noise-floor@1';

export type LabelMap = Readonly<Record<string, boolean>>;
export type PositionPair = { readonly item: string; readonly ab: boolean; readonly ba: boolean };
export type RaterMatrix = { readonly rater: string; readonly labels: LabelMap };
export type PpiInput = {
  readonly judgeMean: number;
  readonly expertResidualMean: number;
  readonly expertDisagreement: number;
  readonly nJudge: number;
  readonly nExpert: number;
};
export type SignalInput = {
  readonly netGainPp: number;
  readonly meanDetectablePp: number;
  readonly regressionRate: number;
  readonly meanFlipRate: number;
};

export type JudgeVarianceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: {
    readonly maxKappaDeflationPp: number;
    readonly minTestRetestAlpha: number;
    readonly maxPositionFlipRate: number;
    readonly maxRankShift: number;
    readonly minSignalMarginNoise: number;
    readonly minCommitteeKappa: number;
  };
  readonly positionBiasThreshold: number;
  readonly ppi: PpiInput;
  readonly agreement: { readonly exactMatch: number; readonly kappa: number; readonly n: number };
  readonly raterMatrices: readonly RaterMatrix[];
  readonly positionPairs: readonly PositionPair[];
  readonly rankLists: { readonly protocolA: readonly string[]; readonly protocolB: readonly string[] };
  readonly signal: SignalInput;
  readonly verdictThresholds: { readonly minDeflationEpsilon: number; readonly maxPpiHalfWidth: number };
};

export type ProtocolReading = {
  readonly deflationPp: number;
  readonly testRetestAlpha: number | undefined;
  readonly committeeKappa: number | undefined;
  readonly positionFlipRate: number;
  readonly positionBias: number;
  readonly maxRankShift: number;
  readonly paradox: boolean;
  readonly ppiCorrected: number;
  readonly ppiHalfWidth: number;
  readonly ppiCiLow: number;
  readonly ppiCiHigh: number;
};

export type JudgeVerdict = {
  readonly deflationDetected: boolean;
  readonly deflationWithinBudget: boolean;
  readonly testRetestReliable: boolean;
  readonly committeeReliable: boolean;
  readonly positionStable: boolean;
  readonly rankStable: boolean;
  readonly noConsistencyBiasParadox: boolean;
  readonly ppiIntervalTight: boolean;
  readonly signalExceedsNoise: boolean;
  readonly replicationVerified: boolean;
};

export type JudgeVarianceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly protocol: ProtocolReading;
  readonly signal: { readonly margin: number; readonly netGainPp: number; readonly meanDetectablePp: number };
  readonly verdict: JudgeVerdict;
  readonly reference: JudgeVarianceInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Exact-match agreement minus chance-corrected kappa, in percentage points. */
export function kappaDeflationPp(exactMatch: number, kappa: number): number {
  if (!Number.isFinite(exactMatch) || !Number.isFinite(kappa)) throw new RangeError('agreement values must be finite');
  return round4((exactMatch - kappa) * 100);
}

/** Cohen kappa over the items two raters both scored, or undefined if not estimable. */
export function cohenKappa(a: LabelMap, b: LabelMap): number | undefined {
  const shared = Object.keys(a).filter((k) => k in b);
  if (shared.length === 0) return undefined;
  let both = 0;
  let neither = 0;
  let aOnly = 0;
  let bOnly = 0;
  for (const k of shared) {
    const av = a[k] as boolean;
    const bv = b[k] as boolean;
    if (av && bv) both += 1;
    else if (!av && !bv) neither += 1;
    else if (av) aOnly += 1;
    else bOnly += 1;
  }
  const n = shared.length;
  const observed = (both + neither) / n;
  const aRate = (both + aOnly) / n;
  const bRate = (both + bOnly) / n;
  const expected = aRate * bRate + (1 - aRate) * (1 - bRate);
  if (expected === 1) return undefined;
  return (observed - expected) / (1 - expected);
}

/** Krippendorff alpha for a binary test-retest is the chance-corrected agreement over shared items. */
export function testRetestAlpha(a: LabelMap, b: LabelMap): number | undefined {
  const k = cohenKappa(a, b);
  return k === undefined ? undefined : round4(k);
}

/** Fraction of items whose verdict changed when the two candidates swapped position. */
export function positionFlipRate(pairs: readonly PositionPair[]): number {
  if (pairs.length === 0) throw new RangeError('positionPairs must not be empty');
  return round4(pairs.filter((p) => p.ab !== p.ba).length / pairs.length);
}

/** |P(AB = true) - 0.5|: how far the first-position win rate drifts from balance. */
export function positionBias(pairs: readonly PositionPair[]): number {
  if (pairs.length === 0) throw new RangeError('positionPairs must not be empty');
  const firstTrue = pairs.filter((p) => p.ab).length / pairs.length;
  return round4(Math.abs(firstTrue - 0.5));
}

/** Largest displacement of any shared judge between two orderings. */
export function maxRankShift(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) throw new RangeError('rank lists must not be empty');
  const posB = new Map<string, number>();
  b.forEach((name, i) => posB.set(name, i));
  let max = 0;
  a.forEach((name, i) => {
    const other = posB.get(name);
    if (other !== undefined) max = Math.max(max, Math.abs(i - other));
  });
  return max;
}

/** The consistency-bias paradox: very high test-retest reliability coexisting with position bias. */
export function consistencyBiasParadox(alpha: number, bias: number, alphaThreshold: number, biasThreshold: number): boolean {
  return alpha > alphaThreshold && bias > biasThreshold;
}

/** Prediction-powered correction: subtract the expert-estimated judge residual and bound its error. */
export function ppiCorrection(ppi: PpiInput): { corrected: number; halfWidth: number; ciLow: number; ciHigh: number } {
  if (!Number.isFinite(ppi.judgeMean) || !Number.isFinite(ppi.expertResidualMean)) {
    throw new RangeError('PPI means must be finite');
  }
  if (!Number.isInteger(ppi.nJudge) || ppi.nJudge <= 0) throw new RangeError('nJudge must be a positive integer');
  if (!Number.isInteger(ppi.nExpert) || ppi.nExpert <= 0) throw new RangeError('nExpert must be a positive integer');
  if (!Number.isFinite(ppi.expertDisagreement) || ppi.expertDisagreement < 0 || ppi.expertDisagreement > 1) {
    throw new RangeError('expertDisagreement must be in [0,1]');
  }
  const corrected = round4(ppi.judgeMean - ppi.expertResidualMean);
  const halfWidth = round4(1.96 * Math.sqrt(ppi.expertDisagreement / ppi.nExpert));
  return { corrected, halfWidth, ciLow: round4(corrected - halfWidth), ciHigh: round4(corrected + halfWidth) };
}

/** The measured net gain in units of the run-to-run detectable floor. */
export function signalToNoiseMargin(signal: SignalInput): number {
  if (!Number.isFinite(signal.netGainPp) || !Number.isFinite(signal.meanDetectablePp)) {
    throw new RangeError('signal values must be finite');
  }
  if (signal.meanDetectablePp <= 0) throw new RangeError('meanDetectablePp must be positive');
  return round4(signal.netGainPp / signal.meanDetectablePp);
}

/** Trust a judge only when every protocol gate holds. */
export function judgeTrusted(
  structured: boolean,
  agreementOk: boolean,
  biasOk: boolean,
  signalOk: boolean,
): boolean {
  return structured && agreementOk && biasOk && signalOk;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function rate(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}
function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function validateInput(input: JudgeVarianceInput): void {
  if (input.schema !== JUDGE_VARIANCE_DECOMPOSITION_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const t = input.thresholds;
  rate(t.maxKappaDeflationPp / 100, 'maxKappaDeflationPp');
  rate(t.minTestRetestAlpha, 'minTestRetestAlpha');
  rate(t.maxPositionFlipRate, 'maxPositionFlipRate');
  finite(t.maxRankShift, 'maxRankShift');
  finite(t.minSignalMarginNoise, 'minSignalMarginNoise');
  rate(t.minCommitteeKappa, 'minCommitteeKappa');
  rate(input.positionBiasThreshold, 'positionBiasThreshold');
  rate(input.agreement.exactMatch, 'agreement.exactMatch');
  rate(input.agreement.kappa, 'agreement.kappa');
  if (!Number.isInteger(input.agreement.n) || input.agreement.n <= 0) throw new RangeError('agreement.n must be positive');
  finite(input.verdictThresholds.minDeflationEpsilon, 'minDeflationEpsilon');
  finite(input.verdictThresholds.maxPpiHalfWidth, 'maxPpiHalfWidth');
  if (!Array.isArray(input.raterMatrices) || input.raterMatrices.length < 2) {
    throw new RangeError('at least two rater matrices are required');
  }
  const ids = new Set<string>();
  for (const m of input.raterMatrices) {
    nonEmpty(m.rater, 'rater name');
    if (ids.has(m.rater)) throw new RangeError(`duplicate rater ${m.rater}`);
    ids.add(m.rater);
    if (m.labels === null || typeof m.labels !== 'object') throw new RangeError('rater labels must be an object');
  }
  if (!Array.isArray(input.positionPairs) || input.positionPairs.length === 0) {
    throw new RangeError('positionPairs must not be empty');
  }
  if (!Array.isArray(input.rankLists.protocolA) || !Array.isArray(input.rankLists.protocolB)) {
    throw new RangeError('rankLists must carry two lists');
  }
}

export function buildJudgeVarianceDecomposition(input: JudgeVarianceInput): JudgeVarianceRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((w) => blob.includes(w))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic judge variance gate', {});
  }

  const matrices = input.raterMatrices;
  const primary = matrices[0]!.labels;
  const repeat = matrices[1]!.labels;
  const committee = matrices[2]?.labels ?? repeat;
  const alpha = testRetestAlpha(primary, repeat);
  const committeeKappa = testRetestAlpha(primary, committee);
  const flipRate = positionFlipRate(input.positionPairs);
  const bias = positionBias(input.positionPairs);
  const shift = maxRankShift(input.rankLists.protocolA, input.rankLists.protocolB);
  const ppi = ppiCorrection(input.ppi);
  const deflationPp = kappaDeflationPp(input.agreement.exactMatch, input.agreement.kappa);
  const margin = signalToNoiseMargin(input.signal);
  const paradox = consistencyBiasParadox(alpha ?? 0, bias, 0.95, input.positionBiasThreshold);

  const t = input.thresholds;
  const eps = input.verdictThresholds.minDeflationEpsilon;
  const deflationDetected = deflationPp > eps;
  const deflationWithinBudget = deflationPp <= t.maxKappaDeflationPp;
  const testRetestReliable = alpha !== undefined && alpha >= t.minTestRetestAlpha;
  const committeeReliable = committeeKappa !== undefined && committeeKappa >= t.minCommitteeKappa;
  const positionStable = flipRate <= t.maxPositionFlipRate;
  const rankStable = shift <= t.maxRankShift;
  const noConsistencyBiasParadox = !paradox;
  const ppiIntervalTight = ppi.halfWidth <= input.verdictThresholds.maxPpiHalfWidth;
  const signalExceedsNoise = margin >= t.minSignalMarginNoise;

  const verdict: JudgeVerdict = {
    deflationDetected,
    deflationWithinBudget,
    testRetestReliable,
    committeeReliable,
    positionStable,
    rankStable,
    noConsistencyBiasParadox,
    ppiIntervalTight,
    signalExceedsNoise,
    replicationVerified: judgeTrusted(
      deflationDetected && deflationWithinBudget,
      testRetestReliable && committeeReliable,
      positionStable && rankStable && noConsistencyBiasParadox && ppiIntervalTight,
      signalExceedsNoise,
    ),
  };

  const protocol: ProtocolReading = {
    deflationPp,
    testRetestAlpha: alpha,
    committeeKappa,
    positionFlipRate: flipRate,
    positionBias: bias,
    maxRankShift: shift,
    paradox,
    ppiCorrected: ppi.corrected,
    ppiHalfWidth: ppi.halfWidth,
    ppiCiLow: ppi.ciLow,
    ppiCiHigh: ppi.ciHigh,
  };

  return {
    schema: JUDGE_VARIANCE_DECOMPOSITION_SCHEMA,
    metric: input.metric ?? JUDGE_VARIANCE_DECOMPOSITION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    protocol,
    signal: { margin, netGainPp: input.signal.netGainPp, meanDetectablePp: input.signal.meanDetectablePp },
    verdict,
    reference: input.reference,
    dimensions: [
      { name: 'MVP protocol over a domain-neutral rater matrix', status: 'comparable', reason: 'All four protocol statistics and the PPI correction are computed by pure arithmetic on the fixture.' },
      { name: 'real R323 signal against R314 noise floor', status: 'comparable', reason: 'The signal margin uses the committed paid net gain and the four-replicate detectable floor; no new dispatch.' },
      { name: 'published 2606.19544 judge figures', status: 'not-comparable', reason: 'Reported deflation, paradox and rank-shift numbers are reference only, never deciding a verdict.' },
      { name: 'a measured LLM judge on microglia workload', status: 'not-comparable', reason: 'The rater matrix is a protocol demonstration, not a paid judge run on this workload.' },
    ],
    notes: [
      'Exact-match agreement is not kappa; the deflation verdict refuses to equate them.',
      'Test-retest alpha is chance-corrected agreement over items both runs scored.',
      'Position flip rate and bias come from AB/BA swapped verdicts; a paradox fires at alpha>0.95 and bias>0.10.',
      'PPI subtracts the expert-estimated residual from the judge mean and bounds it with a 1.96-sqrt(d/n) interval.',
      'The signal margin divides the real R323 net gain by the R314 detectable floor; a judge-routed decision must clear both.',
    ],
    limitations: [
      'The rater matrices are a DOMAIN-NEUTRAL PROTOCOL DEMONSTRATION, not a measured LLM judge on microglia workload.',
      'Published judge numbers are reference only and never enter a verdict.',
      'No LLM, embedding or network call is made; this is pure arithmetic over committed data plus a demonstration matrix.',
      'A real judge-routed decision still needs a paid, on-policy validation against expert labels before deployment.',
    ],
  };
}

export function checkJudgeVarianceDecomposition(
  record: JudgeVarianceRecord,
  input: JudgeVarianceInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildJudgeVarianceDecomposition(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('judge-variance: the record does not recompute from its inputs');
  }
}

export function judgeVarianceDecompositionLines(record: JudgeVarianceRecord): string[] {
  const v = record.verdict;
  const p = record.protocol;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `kappa deflation: ${p.deflationPp}pp`,
    `test-retest alpha: ${p.testRetestAlpha === undefined ? 'n/a' : p.testRetestAlpha}`,
    `committee kappa: ${p.committeeKappa === undefined ? 'n/a' : p.committeeKappa}`,
    `position flip rate: ${p.positionFlipRate}`,
    `position bias: ${p.positionBias}`,
    `max rank shift: ${p.maxRankShift}`,
    `consistency-bias paradox: ${status(p.paradox)}`,
    `ppi corrected: ${p.ppiCorrected} [${p.ppiCiLow}, ${p.ppiCiHigh}]`,
    `ppi half width: ${p.ppiHalfWidth}`,
    `deflation detected: ${status(v.deflationDetected)}`,
    `deflation within budget: ${status(v.deflationWithinBudget)}`,
    `test-retest reliable: ${status(v.testRetestReliable)}`,
    `committee reliable: ${status(v.committeeReliable)}`,
    `position stable: ${status(v.positionStable)}`,
    `rank stable: ${status(v.rankStable)}`,
    `no consistency-bias paradox: ${status(v.noConsistencyBiasParadox)}`,
    `ppi interval tight: ${status(v.ppiIntervalTight)}`,
    `signal/noise margin: ${record.signal.margin}`,
    `signal exceeds noise: ${status(v.signalExceedsNoise)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

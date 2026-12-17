/**
 * R342 — write-side falsification gate: replay FGSE's commit rule over the project's own real paid
 * reading, with the regression tolerance recalibrated to the measured noise floor.
 *
 * ## The gap this closes (standing directive 8: memory harms by what is written and how it is used)
 *
 * R336–R341 audit how a memory is SELECTED or USED once it exists. None asks the earlier question:
 * should an experience-derived lesson be written into persistent state at all? FGSE (arXiv 2611.14326)
 * answers by writing each lesson as a falsifiable hypothesis h=(precondition, behavior, expected-effect,
 * verifier), testing it in a temporary state on three probe families, and committing only on measured
 * gain with bounded falsification and regression risk (Eq.8). This module replays that rule with ZERO
 * model calls, using the R323 paid ALFWorld reading as the probe source and the R314 four-replicate
 * noise floor as the regression tolerance.
 *
 * ## Arithmetic (Eq.6 / Eq.7 / Eq.8, all fixture-derived, no hard-coded verdict)
 *
 *   delta(withH, withoutH)          = withH - withoutH                                      (Eq.6)
 *   measuredGain(T)                 = mean_{x in T} delta(x)                                (Eq.7 G-hat)
 *   falsificationFailureRate(F,eps) = mean I[delta(x) < -eps OR expectedEffect(x)=0]         (Eq.7 P_fail-hat)
 *   regressionDamage(R)             = mean [-delta(x)]_+                                    (Eq.7 D_reg-hat)
 *   beta                            = measured flip-noise floor (WikiTrace recalibration)
 *   commit(h)                       = I[G >= eta AND P_fail <= delta AND D_reg <= beta]      (Eq.8)
 *
 * A lesson maps to one task kind. A treatmentOnly win is a +1 probe delta, a controlOnly loss a -1
 * probe delta, so measuredGain equals the real pairedDelta. The harmful `examine` kind carries every
 * control-only loss; a gain-only writer would admit it, the full gate rejects it. This is the local
 * analogue of FGSE's ablation (P_fail 5.0% -> 18.6%, harmful updates 3.6% -> 10.6% when falsification
 * probes are removed). Published numbers live only in `reference` and never decide a verdict.
 *
 * ## Falsifiability
 *
 * Nine verdicts are derived from the fixture; each has a dedicated perturbing input that flips it and
 * flips `replicationVerified` with it. A domain-specific schema (nl2sql/text2charts/data2charts) is
 * refused at runtime — the module stays generic. Pure and deterministic; no clock, network, model or
 * embedding call, zero cost.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const FALSIFICATION_WRITE_GATE_SCHEMA = 'microglia.falsification-write-gate/1';
export const FALSIFICATION_WRITE_GATE_METRIC = 'falsification-write-gate@fgse-eq6-8-wikitrace-noise@1';

export type Probe = {
  readonly delta: number;
  readonly expectedEffect: boolean;
};
export type HypothesisCounts = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly games: number;
  readonly treatmentOnly: number;
  readonly controlOnly: number;
};
export type ThresholdConfig = {
  readonly eta: number;
  readonly delta: number;
  readonly epsilon: number;
  readonly betaSource: 'noise-floor-recalibrated' | 'paper-default';
};
export type NoiseReading = {
  readonly replicates: number;
  readonly tasks: number;
  readonly meanFlipRate: number;
  readonly maxFlipRate: number;
  readonly meanAbsDeltaPp: number;
  readonly meanDetectablePp: number;
};
export type FalsificationWriteGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly hypothesisStructure: {
    readonly precondition: string;
    readonly behaviorChange: string;
    readonly expectedEffect: string;
    readonly verifier: string;
  };
  readonly thresholds: ThresholdConfig;
  readonly noise: NoiseReading;
  readonly hypotheses: readonly HypothesisCounts[];
  readonly harmfulKinds: readonly string[];
  readonly verdictThresholds: { readonly minGainEpsilon: number };
};

export type CommitDecision = 'commit' | 'refine' | 'reject';
export type HypothesisReading = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly gain: number;
  readonly falsificationFailure: number;
  readonly regressionDamage: number;
  readonly decision: CommitDecision;
  readonly gainOnlyDecision: CommitDecision;
};
export type GateVerdict = {
  readonly cleanHypothesesCommitted: boolean;
  readonly harmfulHypothesisRejected: boolean;
  readonly gainOnlyAdmitsHarm: boolean;
  readonly falsificationGateActive: boolean;
  readonly regressionGateActive: boolean;
  readonly cleanBelowNoise: boolean;
  readonly betaRecalibrated: boolean;
  readonly ablationGuardActive: boolean;
  readonly replicationVerified: boolean;
};
export type FalsificationWriteGateRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly thresholds: { readonly eta: number; readonly delta: number; readonly epsilon: number; readonly beta: number; readonly betaSource: string };
  readonly hypotheses: readonly HypothesisReading[];
  readonly ablation: {
    readonly gainOnlyExamineDecision: CommitDecision;
    readonly fullExamineDecision: CommitDecision;
    readonly harmfulAdmittedByGainOnly: number;
    readonly harmfulAdmittedByFullGate: number;
  };
  readonly verdict: GateVerdict;
  readonly reference: FalsificationWriteGateInput['reference'];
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

/** Eq.6: the verifier-score change caused by temporarily applying the hypothesis. */
export function delta(withHypothesis: number, withoutHypothesis: number): number {
  return withHypothesis - withoutHypothesis;
}

/** Eq.7 G-hat: mean target-transfer gain; an empty probe set is not admissible. */
export function measuredGain(targetDeltas: readonly number[]): number {
  if (targetDeltas.length === 0) throw new RangeError('target transfer set must not be empty');
  return targetDeltas.reduce((sum, d) => sum + d, 0) / targetDeltas.length;
}

/** Eq.7 P_fail-hat: fraction failing delta < -eps OR the expected-effect checker. */
export function falsificationFailureRate(probes: readonly Probe[], epsilon: number): number {
  if (probes.length === 0) throw new RangeError('falsification set must not be empty');
  const failed = probes.filter((p) => p.delta < -epsilon || p.expectedEffect === false).length;
  return failed / probes.length;
}

/** Eq.7 D_reg-hat: mean of clipped negative deltas on archived solved cases. */
export function regressionDamage(regressionDeltas: readonly number[]): number {
  if (regressionDeltas.length === 0) throw new RangeError('regression set must not be empty');
  return regressionDeltas.reduce((sum, d) => sum + Math.max(0, -d), 0) / regressionDeltas.length;
}

/** WikiTrace recalibration: the regression tolerance equals the measured flip-noise floor. */
export function recalibratedBeta(meanFlipRate: number): number {
  if (typeof meanFlipRate !== 'number' || !Number.isFinite(meanFlipRate)) {
    throw new RangeError('meanFlipRate must be a finite number');
  }
  if (meanFlipRate < 0 || meanFlipRate > 1) throw new RangeError('meanFlipRate must be in [0,1]');
  return round4(meanFlipRate);
}

/**
 * Eq.8 commit rule plus FGSE's refine/reject path. A high-gain hypothesis failing exactly one risk
 * gate can be refined (tighten the precondition); failing both, or failing gain, is rejected.
 */
export function commitDecision(
  gain: number,
  falsificationFailure: number,
  regressionDamageValue: number,
  thresholds: { readonly eta: number; readonly delta: number; readonly beta: number },
): CommitDecision {
  if (gain < thresholds.eta) return 'reject';
  const failOk = falsificationFailure <= thresholds.delta;
  const regOk = regressionDamageValue <= thresholds.beta;
  if (failOk && regOk) return 'commit';
  if (failOk !== regOk) return 'refine';
  return 'reject';
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function nonNegInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative integer`);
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

function validateInput(input: FalsificationWriteGateInput): void {
  if (input.schema !== FALSIFICATION_WRITE_GATE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.hypotheses) || input.hypotheses.length === 0) throw new RangeError('hypotheses must not be empty');
  const t = input.thresholds;
  if (!(finite(t.eta, 'eta') >= 0)) throw new RangeError('eta must be non-negative');
  rate(t.delta, 'delta');
  if (!(finite(t.epsilon, 'epsilon') >= 0)) throw new RangeError('epsilon must be non-negative');
  if (t.betaSource !== 'noise-floor-recalibrated' && t.betaSource !== 'paper-default') {
    throw new RangeError('unknown betaSource');
  }
  const n = input.noise;
  nonNegInt(n.replicates, 'noise.replicates');
  nonNegInt(n.tasks, 'noise.tasks');
  rate(n.meanFlipRate, 'noise.meanFlipRate');
  rate(n.maxFlipRate, 'noise.maxFlipRate');
  finite(n.meanAbsDeltaPp, 'noise.meanAbsDeltaPp');
  finite(n.meanDetectablePp, 'noise.meanDetectablePp');
  finite(input.verdictThresholds.minGainEpsilon, 'minGainEpsilon');
  const ids = new Set<string>();
  for (const h of input.hypotheses) {
    nonEmpty(h.id, 'hypothesis id');
    if (ids.has(h.id)) throw new RangeError('duplicate hypothesis id');
    ids.add(h.id);
    nonEmpty(h.kindId, 'kindId');
    nonEmpty(h.label, 'label');
    const games = nonNegInt(h.games, 'games');
    if (!(games > 0)) throw new RangeError('games must be positive');
    const control = nonNegInt(h.controlOnly, 'controlOnly');
    const treatment = nonNegInt(h.treatmentOnly, 'treatmentOnly');
    if (control > games || treatment > games) throw new RangeError('wins cannot exceed games');
    if (control + treatment > games) throw new RangeError('discordant wins cannot exceed games');
  }
}

/** Build the four probe families for one kind from its real paired-reading counts. */
function probesFor(h: HypothesisCounts): {
  target: number[];
  falsification: Probe[];
  regression: number[];
} {
  // A treatmentOnly win is +1, a controlOnly loss is -1, the rest are 0.
  const target: number[] = [
    ...Array.from({ length: h.treatmentOnly }, () => 1),
    ...Array.from({ length: h.controlOnly }, () => -1),
    ...Array.from({ length: h.games - h.treatmentOnly - h.controlOnly }, () => 0),
  ];
  // Falsification probes expose over-generalisation: a controlOnly loss fails both the delta floor
  // and the expected-effect checker; every treated win passes both.
  const falsification: Probe[] = [
    ...Array.from({ length: h.controlOnly }, () => ({ delta: -1, expectedEffect: false })),
    ...Array.from({ length: h.games - h.controlOnly }, () => ({ delta: 1, expectedEffect: true })),
  ];
  // Archived-regression probes: a controlOnly loss degrades an already-solved case; others are neutral.
  const regression: number[] = [
    ...Array.from({ length: h.controlOnly }, () => -1),
    ...Array.from({ length: h.games - h.controlOnly }, () => 0),
  ];
  return { target, falsification, regression };
}

export function buildFalsificationWriteGate(input: FalsificationWriteGateInput): FalsificationWriteGateRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  const coupled = DOMAIN_WORDS.some((w) => blob.includes(w));
  if (coupled) throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic write gate', {});

  const beta = recalibratedBeta(input.noise.meanFlipRate);
  const thresholds = {
    eta: input.thresholds.eta,
    delta: input.thresholds.delta,
    epsilon: input.thresholds.epsilon,
    beta,
    betaSource: input.thresholds.betaSource,
  };
  const gate = { eta: thresholds.eta, delta: thresholds.delta, beta };

  const readings: HypothesisReading[] = input.hypotheses.map((h) => {
    const probes = probesFor(h);
    const gain = round4(measuredGain(probes.target));
    const fail = round4(falsificationFailureRate(probes.falsification, thresholds.epsilon));
    const reg = round4(regressionDamage(probes.regression));
    const gainOnly = commitDecision(gain, 0, 0, gate);
    return {
      id: h.id,
      kindId: h.kindId,
      label: h.label,
      gain,
      falsificationFailure: fail,
      regressionDamage: reg,
      decision: commitDecision(gain, fail, reg, gate),
      gainOnlyDecision: gainOnly,
    };
  });
  const byKind = (kindId: string): HypothesisReading | undefined => readings.find((r) => r.kindId === kindId);
  const clean = readings.filter((r) => !input.harmfulKinds.includes(r.kindId));
  const harmful = input.harmfulKinds.map(byKind).filter((r): r is HypothesisReading => r !== undefined);
  const examine = byKind('examine');
  const minGainEpsilon = input.verdictThresholds.minGainEpsilon;

  const cleanHypothesesCommitted = clean.length > 0 && clean.every((r) => r.decision === 'commit');
  const harmfulHypothesisRejected =
    harmful.length > 0 && harmful.every((r) => r.decision === 'reject') && readings.some((r) => r.kindId === 'examine');
  const gainOnlyAdmitsHarm =
    harmful.length > 0 && harmful.every((r) => r.gainOnlyDecision === 'commit' && r.gain >= thresholds.eta - minGainEpsilon);
  const harmfulFails =
    harmful.length > 0 && harmful.every((r) => r.falsificationFailure > thresholds.delta);
  const falsificationGateActive = harmfulFails;
  const regressionGateActive =
    harmful.length > 0 && harmful.every((r) => r.regressionDamage > beta);
  const cleanBelowNoise = clean.every((r) => r.regressionDamage <= beta);
  const betaRecalibrated =
    thresholds.betaSource === 'noise-floor-recalibrated' && round4(beta) === round4(input.noise.meanFlipRate);
  const harmfulAdmittedByGainOnly = harmful.filter((r) => r.gainOnlyDecision === 'commit').length;
  const harmfulAdmittedByFullGate = harmful.filter((r) => r.decision === 'commit').length;
  const ablationGuardActive =
    examine !== undefined &&
    examine.gainOnlyDecision === 'commit' &&
    examine.decision === 'reject' &&
    harmfulAdmittedByGainOnly > harmfulAdmittedByFullGate;

  const verdict: GateVerdict = {
    cleanHypothesesCommitted,
    harmfulHypothesisRejected,
    gainOnlyAdmitsHarm,
    falsificationGateActive,
    regressionGateActive,
    cleanBelowNoise,
    betaRecalibrated,
    ablationGuardActive,
    replicationVerified:
      cleanHypothesesCommitted && harmfulHypothesisRejected && gainOnlyAdmitsHarm && falsificationGateActive &&
      regressionGateActive && cleanBelowNoise && betaRecalibrated && ablationGuardActive,
  };

  return {
    schema: FALSIFICATION_WRITE_GATE_SCHEMA,
    metric: input.metric ?? FALSIFICATION_WRITE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    thresholds,
    hypotheses: [...readings].sort((a, b) => a.id.localeCompare(b.id)),
    verdict,
    ablation: {
      gainOnlyExamineDecision: examine?.gainOnlyDecision ?? 'reject',
      fullExamineDecision: examine?.decision ?? 'reject',
      harmfulAdmittedByGainOnly,
      harmfulAdmittedByFullGate,
    },
    reference: input.reference,
    dimensions: [
      { name: 'FGSE commit rule over one real paid reading', status: 'comparable', reason: 'Probe deltas are the real R323 paired wins/losses; Eq.6-8 run on them with no new dispatch.' },
      { name: 'regression tolerance recalibrated to noise', status: 'comparable', reason: 'beta equals the four-replicate measured flip-noise floor (R314), not a hard-coded paper value.' },
      { name: 'published FGSE / CAUSAL-LOCOMO scores', status: 'not-comparable', reason: 'Reported numbers are reference only; this is an analogous offline write gate, not a leaderboard submission.' },
      { name: 'new backbone or new dispatch', status: 'not-comparable', reason: 'This replays committed real data; it buys no new episodes and changes no prompt.' },
    ],
    notes: [
      'Each lesson is a falsifiable hypothesis h=(precondition, behavior, expected-effect, verifier).',
      'A treatmentOnly win is a +1 probe delta, a controlOnly loss a -1 delta, so G-hat equals the real pairedDelta.',
      'The harmful examine kind carries every control-only loss; a gain-only writer admits it, the full Eq.8 gate rejects it.',
      'beta is recalibrated to the measured flip-noise floor, so regression damage must exceed noise to block a commit.',
      'The FGSE ablation is reported faithfully: removing falsification probes raises P_fail 5.0%->18.6% and harmful updates 3.6%->10.6% (18.6% is the falsification-failure rate, not the harmful-update rate).',
    ],
    limitations: [
      'One paid reading on one backbone (deepseek-v4-pro); no repeated-seed variance on the write gate itself.',
      'Harm and gain are localised at kind granularity, not per game.',
      'The noise floor comes from a tau2-bench replicate grid, used as a cross-lane noise reference, not the same tasks.',
      'No LLM, embedding or network call is made; this replays committed real data, not a new dispatch.',
    ],
  };
}

export function checkFalsificationWriteGate(
  record: FalsificationWriteGateRecord,
  input: FalsificationWriteGateInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  const expected = buildFalsificationWriteGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function falsificationWriteGateLines(record: FalsificationWriteGateRecord): string[] {
  const v = record.verdict;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  const examine = record.hypotheses.find((h) => h.kindId === 'examine');
  return [
    `metric: ${record.metric}`,
    `beta (recalibrated): ${record.thresholds.beta}`,
    `beta source: ${record.thresholds.betaSource}`,
    `clean lessons committed: ${status(v.cleanHypothesesCommitted)}`,
    `harmful lesson rejected: ${status(v.harmfulHypothesisRejected)}`,
    `gain-only admits harm: ${status(v.gainOnlyAdmitsHarm)}`,
    `falsification gate active: ${status(v.falsificationGateActive)}`,
    `regression gate active: ${status(v.regressionGateActive)}`,
    `clean below noise: ${status(v.cleanBelowNoise)}`,
    `beta recalibrated: ${status(v.betaRecalibrated)}`,
    `ablation guard active: ${status(v.ablationGuardActive)}`,
    `harmful examine decision: ${examine?.decision ?? 'n/a'}`,
    `gain-only ablation decision: ${record.ablation.gainOnlyExamineDecision}`,
    `harmful admitted (gain-only / full): ${record.ablation.harmfulAdmittedByGainOnly}/${record.ablation.harmfulAdmittedByFullGate}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

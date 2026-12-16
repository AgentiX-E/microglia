/**
 * R336 replicates PreCoMem's (NeurIPS 2026, arXiv 2610.29467) predictive-coding memory-update gate
 * as deterministic arithmetic over a committed fixture. The negative-effect claim this audits is
 * the user's own: memory harms when it is updated from noisy evidence. PreCoMem's answer is a
 * reliability-aware prediction-error signal — Effective Surprisal — that gates every turn into one
 * of three closed-form updates.
 *
 *   retrieval reliability  rho = 1 - H(p),  p = softmax-normalised smoothed top-K retrieval scores
 *   raw surprisal          S_raw = lambda * d_sem + (1 - lambda) * d_conf
 *   effective surprisal    x = rho * S_raw
 *   two-threshold gate     x <= theta_low -> MAINTAIN; <= theta_high -> PROFILE; else CORRECT
 *
 * The harm-avoidance mechanism is the contrast pair: two turns with identical raw surprisal but
 * different retrieval concentration. A diffuse retrieval (low rho) suppresses the update signal and
 * downgrades CORRECT to PROFILE — avoiding an over-correction driven by noisy evidence. PROFILE is a
 * low-confidence waiting room; its hypothesis is initialised strictly below the FACT promotion
 * threshold, so a single ambiguous turn cannot become a stable fact.
 *
 * Six falsifiable verdicts are derived from the fixture, never hard-coded:
 *   - reliabilityOrdering, threeRegimesPresent, diffuseDowngradesCorrect,
 *   - hypothesisBelowPromotion, correctTargetsOnlyContradicted, maintainStaysBounded.
 * replicationVerified is true only when all six hold; a degraded fixture flips it to false. The
 * published paper numbers live in a reference field and never decide a verdict. No model, embedding
 * or network call is made: this audits the update rule, not a live dialogue run.
 */
import { createHash } from 'node:crypto';

export const PREDICTIVE_SURPRISAL_GATE_SCHEMA = 'microglia.predictive-surprisal-gate/1';
export const PREDICTIVE_SURPRISAL_GATE_METRIC = 'predictive-surprisal-gate@precomem@fixture@1';

export type GateAction = 'MAINTAIN' | 'PROFILE' | 'CORRECT';
export type HypothesisCategory = 'explicit' | 'latent';

export type MaintainBelief = {
  readonly id: string;
  readonly weight: number;
  readonly evidenceStrength: number;
};
export type CorrectBelief = {
  readonly id: string;
  readonly weight: number;
  readonly contradictionSeverity: number;
};
export type Hypothesis = {
  readonly id: string;
  readonly category: HypothesisCategory;
  readonly initialConfidence: number;
};
export type TurnInput = {
  readonly id: string;
  readonly scores: readonly number[];
  readonly dSem: number;
  readonly dConf: number;
  readonly maintainBeliefs: readonly MaintainBelief[];
  readonly hypotheses: readonly Hypothesis[];
  readonly correctBeliefs: readonly CorrectBelief[];
};

export type PredictiveSurprisalGateConfig = {
  readonly thetaLow: number;
  readonly thetaHigh: number;
  readonly lambda: number;
  readonly beta: number;
  readonly gamma: number;
  readonly epsilon: number;
  readonly promote: number;
  readonly explicitInterval: readonly [number, number];
  readonly latentInterval: readonly [number, number];
};

export type PredictiveSurprisalGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly config: PredictiveSurprisalGateConfig;
  readonly contrastPair: { readonly concentrated: string; readonly diffuse: string };
  readonly turns: readonly TurnInput[];
  readonly verdictThresholds: { readonly minReliabilityGap: number };
};

export type MaintainReading = {
  readonly id: string;
  readonly before: number;
  readonly after: number;
  readonly delta: number;
};
export type HypothesisReading = {
  readonly id: string;
  readonly category: HypothesisCategory;
  readonly weight: number;
};
export type CorrectReading = {
  readonly id: string;
  readonly before: number;
  readonly after: number;
  readonly delta: number;
  readonly contradictionSeverity: number;
};
export type TurnReading = {
  readonly id: string;
  readonly reliability: number;
  readonly rawSurprisal: number;
  readonly effectiveSurprisal: number;
  readonly action: GateAction;
  readonly maintainUpdates: readonly MaintainReading[];
  readonly hypothesisWeights: readonly HypothesisReading[];
  readonly correctUpdates: readonly CorrectReading[];
};

export type GateVerdict = {
  readonly reliabilityOrdering: boolean;
  readonly threeRegimesPresent: boolean;
  readonly diffuseDowngradesCorrect: boolean;
  readonly hypothesisBelowPromotion: boolean;
  readonly correctTargetsOnlyContradicted: boolean;
  readonly maintainStaysBounded: boolean;
  readonly replicationVerified: boolean;
};

export type PredictiveSurprisalGateRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PredictiveSurprisalGateConfig;
  readonly contrastPair: { readonly concentrated: string; readonly diffuse: string };
  readonly turns: readonly TurnReading[];
  readonly totals: {
    readonly reliabilityGap: number;
    readonly minReliabilityGap: number;
    readonly regimeCounts: Readonly<Record<GateAction, number>>;
  };
  readonly verdict: GateVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const ACTION_RANK: Readonly<Record<GateAction, number>> = { MAINTAIN: 0, PROFILE: 1, CORRECT: 2 };

export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function unit(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}

/** Retrieval reliability rho = 1 - normalised entropy of the smoothed top-K score distribution. */
export function retrievalReliability(scores: readonly number[], epsilon: number): number {
  if (!Array.isArray(scores) || scores.length === 0) throw new RangeError('scores must not be empty');
  if (!(epsilon > 0)) throw new RangeError('epsilon must be positive');
  const smoothed = scores.map((s) => {
    const v = finite(s, 'scores must be finite');
    if (v < 0) throw new RangeError('scores must be non-negative');
    return v + epsilon;
  });
  const total = smoothed.reduce((a, b) => a + b, 0);
  const probs = smoothed.map((s) => s / total);
  const entropy = -probs.reduce((acc, p) => acc + p * Math.log(p), 0) / Math.log(Math.max(probs.length, 2));
  return 1 - entropy;
}

/** Raw surprisal: lambda-weighted mix of semantic deviation and contradiction evidence. */
export function rawSurprisal(dSem: number, dConf: number, lambda: number): number {
  const d = unit(dSem, 'dSem');
  const c = unit(dConf, 'dConf');
  const l = unit(lambda, 'lambda');
  return l * d + (1 - l) * c;
}

/** Effective surprisal: reliability-gated prediction error. */
export function effectiveSurprisal(reliability: number, raw: number): number {
  return reliability * raw;
}

/** Two-threshold gate; low bound inclusive, high bound belongs to PROFILE. */
export function gateAction(x: number, thetaLow: number, thetaHigh: number): GateAction {
  const lo = unit(thetaLow, 'thetaLow');
  const hi = unit(thetaHigh, 'thetaHigh');
  if (!(lo < hi)) throw new RangeError('thetaLow must be less than thetaHigh');
  if (x <= lo) return 'MAINTAIN';
  if (x <= hi) return 'PROFILE';
  return 'CORRECT';
}

/** MAINTAIN: w <- w + eta * (1 - w), reinforcing supported beliefs toward one. */
export function maintainUpdate(weight: number, eta: number): number {
  const w = unit(weight, 'weight');
  const e = unit(eta, 'eta');
  return w + e * (1 - w);
}

/** CORRECT: w <- w * exp(-beta * x * zeta), softly decaying only contradicted beliefs. */
export function correctUpdate(weight: number, surprisal: number, zeta: number, beta: number): number {
  const w = unit(weight, 'weight');
  if (!(surprisal >= 0)) throw new RangeError('surprisal must be non-negative');
  const z = unit(zeta, 'zeta');
  if (!(beta > 0)) throw new RangeError('beta must be positive');
  return w * Math.exp(-beta * surprisal * z);
}

/** PROFILE initialisation: half category-baseline plus half clipped agent confidence. */
export function profileInit(x: number, initialConfidence: number, interval: readonly [number, number]): number {
  const [min, max] = interval;
  if (!(min < max)) throw new RangeError('interval min must be less than max');
  const q = finite(initialConfidence, 'initialConfidence');
  const baseline = min + sigmoid(x) * (max - min);
  return 0.5 * baseline + 0.5 * clamp(q, min, max);
}

function validateInput(input: PredictiveSurprisalGateInput): void {
  if (input.schema !== PREDICTIVE_SURPRISAL_GATE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.turns) || input.turns.length === 0) throw new RangeError('turns must not be empty');
  const c = input.config;
  const lo = unit(c.thetaLow, 'thetaLow');
  const hi = unit(c.thetaHigh, 'thetaHigh');
  if (!(lo < hi)) throw new RangeError('thetaLow must be less than thetaHigh');
  unit(c.lambda, 'lambda');
  if (!(c.beta > 0)) throw new RangeError('beta must be positive');
  if (!(c.gamma > 0)) throw new RangeError('gamma must be positive');
  if (!(c.epsilon > 0)) throw new RangeError('epsilon must be positive');
  unit(c.promote, 'promote');
  if (!(c.explicitInterval[0] < c.explicitInterval[1])) throw new RangeError('explicitInterval min must be less than max');
  if (!(c.latentInterval[0] < c.latentInterval[1])) throw new RangeError('latentInterval min must be less than max');
  finite(input.verdictThresholds.minReliabilityGap, 'minReliabilityGap must be a finite number');
  const ids = new Set<string>();
  for (const t of input.turns) {
    const id = nonEmpty(t.id, 'turn id must be a non-empty string');
    if (ids.has(id)) throw new RangeError('duplicate turn id');
    ids.add(id);
  }
  if (!ids.has(input.contrastPair.concentrated) || !ids.has(input.contrastPair.diffuse)) {
    throw new RangeError('contrast id not found in turns');
  }
}

function readTurn(t: TurnInput, c: PredictiveSurprisalGateConfig): TurnReading {
  const reliability = retrievalReliability(t.scores, c.epsilon);
  const raw = rawSurprisal(t.dSem, t.dConf, c.lambda);
  const eff = effectiveSurprisal(reliability, raw);
  const action = gateAction(eff, c.thetaLow, c.thetaHigh);
  const intervalFor = (category: HypothesisCategory): readonly [number, number] =>
    category === 'explicit' ? c.explicitInterval : c.latentInterval;
  return {
    id: t.id,
    reliability: round4(reliability),
    rawSurprisal: round4(raw),
    effectiveSurprisal: round4(eff),
    action,
    maintainUpdates: t.maintainBeliefs.map((b) => {
      const after = maintainUpdate(b.weight, b.evidenceStrength);
      return { id: b.id, before: round4(b.weight), after: round4(after), delta: round4(after - b.weight) };
    }),
    hypothesisWeights: t.hypotheses.map((h) => ({
      id: h.id,
      category: h.category,
      weight: round4(profileInit(eff, h.initialConfidence, intervalFor(h.category))),
    })),
    correctUpdates: t.correctBeliefs.map((b) => {
      const after = correctUpdate(b.weight, eff, b.contradictionSeverity, c.beta);
      return {
        id: b.id,
        before: round4(b.weight),
        after: round4(after),
        delta: round4(after - b.weight),
        contradictionSeverity: round4(b.contradictionSeverity),
      };
    }),
  };
}

export function buildPredictiveSurprisalGate(input: PredictiveSurprisalGateInput): PredictiveSurprisalGateRecord {
  validateInput(input);
  const c = input.config;
  const turns = input.turns.map((t) => readTurn(t, c));
  const byId = (id: string): TurnReading => turns.find((t) => t.id === id)!;
  const conc = byId(input.contrastPair.concentrated);
  const diff = byId(input.contrastPair.diffuse);
  const reliabilityGap = round4(conc.reliability - diff.reliability);

  const regimeCounts: Record<GateAction, number> = { MAINTAIN: 0, PROFILE: 0, CORRECT: 0 };
  for (const t of turns) regimeCounts[t.action] += 1;

  const reliabilityOrdering = reliabilityGap >= input.verdictThresholds.minReliabilityGap;
  const threeRegimesPresent = regimeCounts.MAINTAIN >= 1 && regimeCounts.PROFILE >= 1 && regimeCounts.CORRECT >= 1;
  const diffuseDowngradesCorrect = conc.action === 'CORRECT'
    && conc.rawSurprisal === diff.rawSurprisal
    && conc.reliability > diff.reliability
    && ACTION_RANK[diff.action] < ACTION_RANK[conc.action];
  const hypothesisWeights = turns.flatMap((t) => t.hypothesisWeights);
  const hypothesisBelowPromotion = hypothesisWeights.length > 0
    && hypothesisWeights.every((h) => h.weight < c.promote);
  const correctUpdates = turns.flatMap((t) => t.correctUpdates);
  const correctTargetsOnlyContradicted = correctUpdates.length > 0
    && correctUpdates.some((b) => b.contradictionSeverity > 0 && b.delta < 0)
    && correctUpdates.every((b) => (b.contradictionSeverity > 0 ? b.delta < 0 : b.delta === 0));
  const maintainUpdates = turns.flatMap((t) => t.maintainUpdates);
  const maintainStaysBounded = maintainUpdates.length > 0
    && maintainUpdates.some((b) => b.delta > 0)
    && maintainUpdates.every((b) => b.delta >= 0 && b.after >= b.before && b.after <= 1);

  const verdict: GateVerdict = {
    reliabilityOrdering,
    threeRegimesPresent,
    diffuseDowngradesCorrect,
    hypothesisBelowPromotion,
    correctTargetsOnlyContradicted,
    maintainStaysBounded,
    replicationVerified: reliabilityOrdering && threeRegimesPresent && diffuseDowngradesCorrect
      && hypothesisBelowPromotion && correctTargetsOnlyContradicted && maintainStaysBounded,
  };

  return {
    schema: PREDICTIVE_SURPRISAL_GATE_SCHEMA,
    metric: PREDICTIVE_SURPRISAL_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: c,
    contrastPair: input.contrastPair,
    turns,
    totals: {
      reliabilityGap,
      minReliabilityGap: input.verdictThresholds.minReliabilityGap,
      regimeCounts,
    },
    verdict,
    dimensions: [
      { name: 'within-fixture PreCoMem update rule', status: 'comparable', reason: 'All turns are computed under one config and one gate from the same fixture bytes.' },
      { name: 'published LoCoMo/DiMoBench accuracies', status: 'not-comparable', reason: 'Reported benchmark numbers are reference only and never a verdict input.' },
      { name: 'effective-surprisal vs live dialogue quality', status: 'not-comparable', reason: 'This audits the update arithmetic, not answer accuracy on a live workload.' },
    ],
    notes: [
      'rho = 1 - normalised entropy of the smoothed top-K retrieval scores; diffuse retrieval lowers the update signal.',
      'x = rho * (lambda*dSem + (1-lambda)*dConf) gates MAINTAIN/PROFILE/CORRECT at theta_low=0.2, theta_high=0.6.',
      'The contrast pair shares raw surprisal; only retrieval reliability differs, so the downgrade isolates the harm-avoidance mechanism.',
    ],
    limitations: [
      'Turns are deterministic teaching fixtures, not a live PreCoMem run on LoCoMo or DiMoBench.',
      'The published paper numbers are a reference field and are not remeasured here.',
      'No LLM, embedding or network call is made; hypothesis generation and NLI scores are supplied by the fixture.',
    ],
  };
}

export function checkPredictiveSurprisalGate(
  record: PredictiveSurprisalGateRecord,
  input: PredictiveSurprisalGateInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildPredictiveSurprisalGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function predictiveSurprisalGateLines(record: PredictiveSurprisalGateRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `reliability ordering: ${status(v.reliabilityOrdering)}`,
    `three regimes present: ${status(v.threeRegimesPresent)}`,
    `diffuse downgrades correct: ${status(v.diffuseDowngradesCorrect)}`,
    `hypothesis below promotion: ${status(v.hypothesisBelowPromotion)}`,
    `correct targets only contradicted: ${status(v.correctTargetsOnlyContradicted)}`,
    `maintain stays bounded: ${status(v.maintainStaysBounded)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `reliability gap: ${t.reliabilityGap} (min ${t.minReliabilityGap})`,
    `regimes: MAINTAIN=${t.regimeCounts.MAINTAIN} PROFILE=${t.regimeCounts.PROFILE} CORRECT=${t.regimeCounts.CORRECT}`,
    `turns: ${record.turns.length}`,
  ];
}

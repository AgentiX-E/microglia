/**
 * R337 replicates the proactive-interference harm mechanism reported by "Unable to Forget"
 * (ICML 2025), MINTEval (2026) and SleepGate (arXiv 2603.14517) as deterministic arithmetic
 * over a committed fixture. The user's claim this audits is that memory harms when it is used
 * wrongly — specifically when a system keeps inserting new versions for the same key instead of
 * updating or deleting, so competing versions accumulate. The literature's answer is a
 * reliability curve, an error-stage shift and an insertion-bias signal:
 *
 *   log-linear reliability   R(d) = clamp(base - slope * log2(1 + d), 0, 1)
 *   error-stage share        P_primacy(d) = sigmoid((d - midpoint) / temperature)
 *   insertion bias           b = inserts / (inserts + updates + deletes)
 *   forget rescue            gain = honor ? claim : 0   (natural-language "forget" is inert)
 *   compaction gain          G(d) = R(min(d, target)) - R(d)
 *
 * The harm-avoidance mechanism is the contrast pair: a shallow-depth key stays RECENCY-dominant
 * and reliable, while a deep-depth key drifts to PRIMACY-dominant and loses reliability. The
 * intervention is compaction (update/delete instead of insert), which recovers reliability; a
 * "forget the old values" instruction is modelled as inert, matching the paper's finding that it
 * is ineffective and can act as a fresh anchor.
 *
 * Six falsifiable verdicts are derived from the fixture, never hard-coded:
 *   - logLinearFit, errorStageShift, insertionBiasHoarding,
 *   - forgetNoRescue, compactionGainMonotone, contrastReliabilityOrdering.
 * replicationVerified is true only when all six hold; a degraded fixture flips it to false. The
 * published paper numbers live in a reference field and never decide a verdict. No model,
 * embedding or network call is made: this audits the interference arithmetic, not a live memory
 * system on LoCoMo or MINTEval.
 */
import { createHash } from 'node:crypto';

export const PROACTIVE_INTERFERENCE_GATE_SCHEMA = 'microglia.proactive-interference-gate/1';
export const PROACTIVE_INTERFERENCE_GATE_METRIC = 'proactive-interference-gate@pi-llm@fixture@1';

export type ErrorStage = 'RECENCY' | 'PRIMACY';

export type GateKey = {
  readonly id: string;
  readonly updateDepth: number;
  readonly measuredReliability: number;
  readonly forgetClaimGain: number;
};
export type Ops = {
  readonly inserts: number;
  readonly updates: number;
  readonly deletes: number;
};
export type ProactiveInterferenceGateConfig = {
  readonly baseReliability: number;
  readonly decaySlope: number;
  readonly stageMidpoint: number;
  readonly stageTemperature: number;
  readonly compactionTargetDepth: number;
  readonly honorForgetInstruction: boolean;
  readonly ops: Ops;
};
export type ProactiveInterferenceGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly config: ProactiveInterferenceGateConfig;
  readonly keys: readonly GateKey[];
  readonly contrastPair: { readonly shallow: string; readonly deep: string };
  readonly verdictThresholds: {
    readonly fitTolerance: number;
    readonly insertionCeiling: number;
    readonly minCompactionGain: number;
    readonly minContrastGap: number;
  };
};

export type KeyReading = {
  readonly id: string;
  readonly updateDepth: number;
  readonly measuredReliability: number;
  readonly predictedReliability: number;
  readonly fitAbsDelta: number;
  readonly primacyShare: number;
  readonly errorStage: ErrorStage;
  readonly forgetClaimGain: number;
  readonly forgetActualGain: number;
  readonly compactedReliability: number;
  readonly compactionGain: number;
};

export type GateVerdict = {
  readonly logLinearFit: boolean;
  readonly errorStageShift: boolean;
  readonly insertionBiasHoarding: boolean;
  readonly forgetNoRescue: boolean;
  readonly compactionGainMonotone: boolean;
  readonly contrastReliabilityOrdering: boolean;
  readonly replicationVerified: boolean;
};

export type ProactiveInterferenceGateRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ProactiveInterferenceGateConfig;
  readonly keys: readonly KeyReading[];
  readonly totals: {
    readonly insertionBias: number;
    readonly insertionCeiling: number;
    readonly contrastReliabilityGap: number;
    readonly minContrastGap: number;
    readonly deepKeyCount: number;
  };
  readonly verdict: GateVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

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

function nonNegInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative integer`);
  return value;
}

/** R(d) = clamp(base - slope * log2(1 + d), 0, 1): log-linear recall decay with same-key updates. */
export function logLinearReliability(depth: number, base: number, slope: number): number {
  const d = nonNegInt(depth, 'depth');
  const b = unit(base, 'base');
  if (!(slope > 0)) throw new RangeError('slope must be positive');
  return clamp(b - slope * Math.log2(1 + d), 0, 1);
}

/** P_primacy(d): sigmoid share of earliest-value errors; grows with interference depth. */
export function primacyShare(depth: number, midpoint: number, temperature: number): number {
  const d = finite(depth, 'depth');
  if (d < 0) throw new RangeError('depth must be non-negative');
  finite(midpoint, 'midpoint');
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return sigmoid((depth - midpoint) / temperature);
}

/** RECENCY below the midpoint, PRIMACY at or above it. */
export function errorStage(depth: number, midpoint: number, temperature: number): ErrorStage {
  return primacyShare(depth, midpoint, temperature) > 0.5 ? 'PRIMACY' : 'RECENCY';
}

/** b = inserts / total mutating operations. Insertion-heavy maintenance is the harm source. */
export function insertionBias(ops: Ops): number {
  const inserts = nonNegInt(ops.inserts, 'inserts');
  const updates = nonNegInt(ops.updates, 'updates');
  const deletes = nonNegInt(ops.deletes, 'deletes');
  const total = inserts + updates + deletes;
  if (!(total > 0)) throw new RangeError('no mutating operations');
  return inserts / total;
}

/** A natural-language "forget the old values" gain: inert unless explicitly honored. */
export function forgetGain(claimGain: number, honor: boolean): number {
  const c = finite(claimGain, 'claimGain');
  if (c < 0) throw new RangeError('claimGain must be non-negative');
  if (typeof honor !== 'boolean') throw new RangeError('honor must be a boolean');
  return honor ? c : 0;
}

/** G(d) = R(min(d, target)) - R(d): reliability recovered by compacting competing versions. */
export function compactionGain(depth: number, base: number, slope: number, target: number): number {
  const d = nonNegInt(depth, 'depth');
  if (target > d) throw new RangeError('targetDepth must not exceed depth');
  return logLinearReliability(target, base, slope) - logLinearReliability(d, base, slope);
}

function validateInput(input: ProactiveInterferenceGateInput): void {
  if (input.schema !== PROACTIVE_INTERFERENCE_GATE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.keys) || input.keys.length === 0) throw new RangeError('keys must not be empty');
  const c = input.config;
  unit(c.baseReliability, 'base');
  if (!(c.decaySlope > 0)) throw new RangeError('slope must be positive');
  finite(c.stageMidpoint, 'midpoint');
  if (!(c.stageTemperature > 0)) throw new RangeError('temperature must be positive');
  nonNegInt(c.compactionTargetDepth, 'compactionTargetDepth');
  if (typeof c.honorForgetInstruction !== 'boolean') throw new RangeError('honorForgetInstruction must be a boolean');
  insertionBias(c.ops);
  const t = input.verdictThresholds;
  if (!(t.fitTolerance > 0)) throw new RangeError('fitTolerance must be positive');
  unit(t.insertionCeiling, 'insertionCeiling');
  if (!(t.minCompactionGain >= 0)) throw new RangeError('minCompactionGain must be non-negative');
  if (!(t.minContrastGap >= 0)) throw new RangeError('minContrastGap must be non-negative');
  const ids = new Set<string>();
  for (const k of input.keys) {
    const id = nonEmpty(k.id, 'key id must be a non-empty string');
    if (ids.has(id)) throw new RangeError('duplicate key id');
    ids.add(id);
    nonNegInt(k.updateDepth, 'updateDepth');
    unit(k.measuredReliability, 'measuredReliability');
    finite(k.forgetClaimGain, 'forgetClaimGain');
    if (k.forgetClaimGain < 0) throw new RangeError('forgetClaimGain must be non-negative');
  }
  if (!ids.has(input.contrastPair.shallow) || !ids.has(input.contrastPair.deep)) {
    throw new RangeError('contrast id not found in keys');
  }
}

function readKey(k: GateKey, c: ProactiveInterferenceGateConfig): KeyReading {
  const predicted = logLinearReliability(k.updateDepth, c.baseReliability, c.decaySlope);
  const share = primacyShare(k.updateDepth, c.stageMidpoint, c.stageTemperature);
  const compacted = logLinearReliability(Math.min(k.updateDepth, c.compactionTargetDepth), c.baseReliability, c.decaySlope);
  return {
    id: k.id,
    updateDepth: k.updateDepth,
    measuredReliability: round4(k.measuredReliability),
    predictedReliability: round4(predicted),
    fitAbsDelta: round4(Math.abs(predicted - k.measuredReliability)),
    primacyShare: round4(share),
    errorStage: errorStage(k.updateDepth, c.stageMidpoint, c.stageTemperature),
    forgetClaimGain: round4(k.forgetClaimGain),
    forgetActualGain: round4(forgetGain(k.forgetClaimGain, c.honorForgetInstruction)),
    compactedReliability: round4(compacted),
    compactionGain: round4(compactionGain(k.updateDepth, c.baseReliability, c.decaySlope, Math.min(k.updateDepth, c.compactionTargetDepth))),
  };
}

export function buildProactiveInterferenceGate(input: ProactiveInterferenceGateInput): ProactiveInterferenceGateRecord {
  validateInput(input);
  const c = input.config;
  const t = input.verdictThresholds;
  const keys = input.keys.map((k) => readKey(k, c));
  const byId = (id: string): KeyReading => keys.find((k) => k.id === id)!;
  const shallow = byId(input.contrastPair.shallow);
  const deep = byId(input.contrastPair.deep);

  const bias = insertionBias(c.ops);
  const contrastGap = round4(shallow.predictedReliability - deep.predictedReliability);
  const deepKeys = keys.filter((k) => k.updateDepth > c.compactionTargetDepth);

  const logLinearFit = keys.every((k) => k.fitAbsDelta <= t.fitTolerance + 1e-9);
  const errorStageShift = shallow.errorStage === 'RECENCY' && deep.errorStage === 'PRIMACY'
    && deep.primacyShare > shallow.primacyShare;
  const insertionBiasHoarding = bias >= t.insertionCeiling;
  const forgetNoRescue = keys.some((k) => k.forgetClaimGain > 0)
    && keys.every((k) => k.forgetActualGain === 0);
  const compactionGainMonotone = deepKeys.length > 0
    && deepKeys.every((k) => k.compactionGain >= t.minCompactionGain)
    && deepKeys.every((k, i) => i === 0 || k.compactionGain >= deepKeys[i - 1]!.compactionGain);
  const contrastReliabilityOrdering = contrastGap >= t.minContrastGap
    && shallow.predictedReliability > deep.predictedReliability;

  const verdict: GateVerdict = {
    logLinearFit,
    errorStageShift,
    insertionBiasHoarding,
    forgetNoRescue,
    compactionGainMonotone,
    contrastReliabilityOrdering,
    replicationVerified: logLinearFit && errorStageShift && insertionBiasHoarding
      && forgetNoRescue && compactionGainMonotone && contrastReliabilityOrdering,
  };

  return {
    schema: PROACTIVE_INTERFERENCE_GATE_SCHEMA,
    metric: PROACTIVE_INTERFERENCE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: c,
    keys,
    totals: {
      insertionBias: round4(bias),
      insertionCeiling: t.insertionCeiling,
      contrastReliabilityGap: contrastGap,
      minContrastGap: t.minContrastGap,
      deepKeyCount: deepKeys.length,
    },
    verdict,
    dimensions: [
      { name: 'within-fixture proactive-interference arithmetic', status: 'comparable', reason: 'All keys are computed under one config from the same fixture bytes.' },
      { name: 'published LoCoMo/MINTEval accuracies', status: 'not-comparable', reason: 'Reported benchmark numbers are reference only and never a verdict input.' },
      { name: 'reliability curve vs live memory-system accuracy', status: 'not-comparable', reason: 'This audits the interference arithmetic, not accuracy on a live workload.' },
    ],
    notes: [
      'R(d) = base - slope*log2(1+d): recall decays log-linearly with same-key update depth, independent of context length.',
      'P_primacy = sigmoid((d-midpoint)/temperature): errors drift from the second-newest value toward the earliest value as interference grows.',
      'b = inserts/(inserts+updates+deletes): insertion-heavy maintenance accumulates competing versions and is the harm source.',
      'A natural-language "forget the previous values" gain is inert unless honorForgetInstruction is set; compaction (update/delete) is the intervention.',
    ],
    limitations: [
      'Keys are deterministic teaching fixtures, not a live PI-LLM or MINTEval run.',
      'The published paper numbers are a reference field and are not remeasured here.',
      'No LLM, embedding or network call is made; reliability measurements are supplied by the fixture.',
    ],
  };
}

export function checkProactiveInterferenceGate(
  record: ProactiveInterferenceGateRecord,
  input: ProactiveInterferenceGateInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildProactiveInterferenceGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function proactiveInterferenceGateLines(record: ProactiveInterferenceGateRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `log-linear fit: ${status(v.logLinearFit)}`,
    `error stage shift: ${status(v.errorStageShift)}`,
    `insertion-bias hoarding: ${status(v.insertionBiasHoarding)}`,
    `forget no rescue: ${status(v.forgetNoRescue)}`,
    `compaction gain monotone: ${status(v.compactionGainMonotone)}`,
    `contrast reliability ordering: ${status(v.contrastReliabilityOrdering)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `insertion bias: ${t.insertionBias} (ceiling ${t.insertionCeiling})`,
    `contrast reliability gap: ${t.contrastReliabilityGap} (min ${t.minContrastGap})`,
    `deep keys: ${t.deepKeyCount}`,
  ];
}

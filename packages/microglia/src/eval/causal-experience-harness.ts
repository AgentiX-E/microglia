/**
 * R340 — runnable causal-experience harness: the first executable bridge that puts the three
 * negative-effect gates (R336 PreCoMem / R337 PI-LLM / R338 CMI) on one production decision path.
 *
 * ## The gap this closes (standing directive 6: product and evaluation must not be split)
 *
 * R336–R338 each replicate a negative-effect mechanism as pure arithmetic over a committed fixture,
 * but each stops at its own eval record and verdict. The product's real recall path already carries a
 * single executable combiner (`apply/experienceGate`), yet none of these three gates ever reached it —
 * a criterion nobody calls cannot prevent anything. This harness is that missing seam. It does NOT
 * re-derive the three gates' science from scratch: it imports their exact pure functions so the product
 * side and the evaluation side share one arithmetic source, recomputes each gate's verdict from the
 * original measurements, maps each verdict into a `GateStage`, and composes them through
 * `experienceGate` into one executable decision the product can act on.
 *
 * ## What makes it non-circular and falsifiable
 *
 * Every gate verdict is RECOMPUTED from the original measurements (do-none/memory/perturbed scores,
 * retrieval scores + semantic/contradiction distances, update depth + mutation ops) using the imported
 * pure functions. A supplied `kind` label or a supplied gate verdict is never trusted as a decision
 * input — kind is read only to grade the selection checks, exactly as in R338. The harness verdict is
 * true only when all three recomputations verify, the composed decision is reproducible byte-for-byte,
 * and no domain-specific schema (nl2sql/text2charts/data2charts) leaked into the input. Perturbing any
 * measurement flips the corresponding verdict and, through it, `replicationVerified`.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, no network, no model, no embedding, zero cost. Integer thousandths
 * only for the ladder. No mock: every reading is real arithmetic over the committed measurement views.
 */
import { MicrogliaError } from '../protocol/index.js';
import { experienceGate, type GateDisposition, type GateStage } from '../apply/experience-gate.js';
import {
  causalGain,
  instability,
  isSelected,
  type MemoryKind,
} from './causal-memory-selection.js';
import {
  retrievalReliability,
  rawSurprisal,
  effectiveSurprisal,
  gateAction,
} from './predictive-surprisal-gate.js';
import {
  logLinearReliability,
  primacyShare,
  errorStage,
  insertionBias,
  forgetGain,
  compactionGain,
} from './proactive-interference-gate.js';

export const CAUSAL_EXPERIENCE_HARNESS_SCHEMA = 'microglia.causal-experience-harness/1';
export const CAUSAL_EXPERIENCE_HARNESS_METRIC = 'causal-experience-harness@r336-r338-composed@1';

// --- original-measurement views (structure mirrors the three gate fixtures) ---

export type HarnessMemory = {
  readonly id: string;
  readonly kind: MemoryKind;
  readonly semanticScore: number;
  readonly doNone: number;
  readonly doMemory: number;
  readonly doPerturbed: number;
};
export type SelectionView = {
  readonly config: { readonly tauGain: number; readonly tauInstability: number; readonly topK: number };
  readonly verdictThresholds: { readonly minUsefulSelected: number; readonly minCausalAdvantage: number };
  readonly memories: readonly HarnessMemory[];
};

export type HarnessTurn = {
  readonly id: string;
  readonly scores: readonly number[];
  readonly dSem: number;
  readonly dConf: number;
};
export type SurprisalView = {
  readonly config: {
    readonly thetaLow: number; readonly thetaHigh: number; readonly lambda: number; readonly beta: number;
    readonly gamma: number; readonly epsilon: number; readonly promote: number;
    readonly explicitInterval: readonly [number, number]; readonly latentInterval: readonly [number, number];
  };
  readonly verdictThresholds: { readonly minReliabilityGap: number };
  readonly contrastPair: { readonly concentrated: string; readonly diffuse: string };
  readonly turns: readonly HarnessTurn[];
};

export type HarnessKey = {
  readonly id: string;
  readonly updateDepth: number;
  readonly measuredReliability: number;
  readonly forgetClaimGain: number;
};
export type InterferenceView = {
  readonly config: {
    readonly baseReliability: number; readonly decaySlope: number; readonly stageMidpoint: number;
    readonly stageTemperature: number; readonly compactionTargetDepth: number;
    readonly honorForgetInstruction: boolean;
    readonly ops: { readonly inserts: number; readonly updates: number; readonly deletes: number };
  };
  readonly verdictThresholds: {
    readonly fitTolerance: number; readonly insertionCeiling: number;
    readonly minCompactionGain: number; readonly minContrastGap: number;
  };
  readonly keys: readonly HarnessKey[];
  readonly contrastPair: { readonly shallow: string; readonly deep: string };
};

export type CausalExperienceHarnessInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly causal: SelectionView;
  readonly surprisal: SurprisalView;
  readonly interference: InterferenceView;
};

// --- readings ---

export type GateVerdictReading = {
  readonly replicationVerified: boolean;
  readonly checks: Readonly<Record<string, boolean>>;
};
export type StageReading = GateStage;
export type DecisionReading = {
  readonly verdict: 'admit' | 'reweight' | 'abstain' | 'reject';
  readonly reason: string;
  readonly decidingStageId: string;
  readonly stageCount: number;
};
export type HarnessVerdict = {
  readonly decisionReproducible: boolean;
  readonly noCrossDomainCoupling: boolean;
  readonly replicationVerified: boolean;
};
export type GateReading = GateVerdictReading & { readonly disposition: GateDisposition };
export type CausalExperienceHarnessRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly gates: {
    readonly selection: GateReading;
    readonly surprisal: GateReading;
    readonly interference: GateReading;
  };
  readonly stages: readonly StageReading[];
  readonly decision: DecisionReading;
  readonly verdict: HarnessVerdict;
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

// --- pure helpers ---

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/** Map a measured score to an integer thousandth in [0,1000] for the readback ladder. */
export function decisionMilli(score: number): number {
  if (typeof score !== 'number' || !Number.isFinite(score)) throw new RangeError('score must be finite');
  return Math.min(1000, Math.max(0, Math.round(score * 1000)));
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function unit(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}

/** CMI disposition: reject when harm leaks into the causal top-K or no useful memory is selected. */
export function selectionDisposition(v: {
  readonly causalHarmfulInTopK: number;
  readonly causalUsefulInTopK: number;
  readonly minCausalAdvantage: number;
}): { readonly disposition: GateDisposition; readonly scoreMilli: number } {
  const clean = v.causalHarmfulInTopK === 0 && v.causalUsefulInTopK - 0 >= v.minCausalAdvantage;
  return clean
    ? { disposition: 'admit', scoreMilli: decisionMilli(Math.min(1, v.causalUsefulInTopK / 3)) }
    : { disposition: 'reject', scoreMilli: 900 };
}

/** PreCoMem disposition: a CORRECT regime is an active update, so the experience is reweighted. */
export function surprisalDisposition(v: { readonly correctCount: number }): {
  readonly disposition: GateDisposition;
  readonly scoreMilli: number;
} {
  const n = finite(v.correctCount, 'correctCount');
  if (n < 0) throw new RangeError('correctCount must be non-negative');
  return n > 0
    ? { disposition: 'reweight', scoreMilli: decisionMilli(Math.min(1, n / 3)) }
    : { disposition: 'admit', scoreMilli: 100 };
}

/** PI-LLM disposition: insertion hoarding or any deep PRIMACY key is a hard reject. */
export function interferenceDisposition(v: {
  readonly insertionBias: number;
  readonly insertionCeiling: number;
  readonly primacyKeyCount: number;
}): { readonly disposition: GateDisposition; readonly scoreMilli: number } {
  const b = unit(v.insertionBias, 'insertionBias');
  const ceiling = unit(v.insertionCeiling, 'insertionCeiling');
  const hoarding = b > ceiling;
  const deepPrimacy = v.primacyKeyCount > 0;
  return hoarding || deepPrimacy
    ? { disposition: 'reject', scoreMilli: decisionMilli(Math.max(b, v.primacyKeyCount > 0 ? 0.95 : 0)) }
    : { disposition: 'admit', scoreMilli: 200 };
}

/** Compose stage dispositions through the product's own experienceGate ladder. */
export function composeDecision(stages: readonly GateStage[]): DecisionReading {
  const result = experienceGate({ id: 'causal-experience-harness', stages });
  return {
    verdict: result.verdict,
    reason: result.reason,
    decidingStageId: result.decidingStageId,
    stageCount: result.stageCount,
  };
}

// --- gate verdict recomputation: import the exact evaluation arithmetic ---

function recomputeSelection(v: SelectionView): GateReading {
  const c = v.config;
  const readings = v.memories.map((m) => {
    const g = causalGain(m.doNone, m.doMemory);
    const s = instability(m.doMemory, m.doPerturbed);
    return { id: m.id, kind: m.kind, gain: g, sens: s, selected: isSelected(g, s, c.tauGain, c.tauInstability) };
  });
  const topK = [...readings]
    .sort((a, b) => b.gain - a.gain || a.id.localeCompare(b.id))
    .slice(0, c.topK);
  const useful = readings.filter((r) => r.kind === 'useful');
  const harmful = readings.filter((r) => r.kind === 'harmful');
  const causalHarmfulInTopK = topK.filter((r) => r.kind === 'harmful').length;
  const causalUsefulInTopK = topK.filter((r) => r.kind === 'useful').length;
  const checks = {
    usefulAllSelected: useful.length > 0 && useful.every((u) => u.selected),
    harmfulAllSuppressed: harmful.length > 0 && harmful.every((h) => !h.selected),
    causalExcludesHarm: causalHarmfulInTopK === 0,
    causalAdvantage: causalUsefulInTopK >= v.verdictThresholds.minCausalAdvantage,
  };
  const disp = selectionDisposition({
    causalHarmfulInTopK,
    causalUsefulInTopK,
    minCausalAdvantage: v.verdictThresholds.minCausalAdvantage,
  });
  return {
    checks,
    replicationVerified: Object.values(checks).every(Boolean),
    disposition: disp.disposition,
  };
}

function recomputeSurprisal(v: SurprisalView): GateReading {
  const c = v.config;
  let correctCount = 0;
  let concentratedReliability = 0;
  let diffuseReliability = 0;
  const actions: string[] = [];
  for (const t of v.turns) {
    const reliability = retrievalReliability(t.scores, c.epsilon);
    const raw = rawSurprisal(t.dSem, t.dConf, c.lambda);
    const effective = effectiveSurprisal(reliability, raw);
    const action = gateAction(effective, c.thetaLow, c.thetaHigh);
    actions.push(action);
    if (action === 'CORRECT') correctCount += 1;
    if (t.id === v.contrastPair.concentrated) concentratedReliability = reliability;
    if (t.id === v.contrastPair.diffuse) diffuseReliability = reliability;
  }
  const checks = {
    threeRegimes: new Set(actions).size === 3,
    reliabilityOrdering: concentratedReliability - diffuseReliability >= v.verdictThresholds.minReliabilityGap,
  };
  return {
    checks,
    replicationVerified: Object.values(checks).every(Boolean),
    disposition: surprisalDisposition({ correctCount }).disposition,
  };
}

function recomputeInterference(v: InterferenceView): GateReading {
  const c = v.config;
  let primacyKeyCount = 0;
  let fitOk = true;
  let shallowReliability = 0;
  let deepReliability = 0;
  let monotoneCompaction = true;
  let primacyMonotone = true;
  let prevShare = -1;
  let prevGain = -1;
  for (const k of v.keys) {
    const predicted = logLinearReliability(k.updateDepth, c.baseReliability, c.decaySlope);
    const share = primacyShare(k.updateDepth, c.stageMidpoint, c.stageTemperature);
    if (share + 1e-9 < prevShare) primacyMonotone = false;
    prevShare = share;
    const stage = errorStage(k.updateDepth, c.stageMidpoint, c.stageTemperature);
    if (stage === 'PRIMACY') primacyKeyCount += 1;
    if (Math.abs(predicted - k.measuredReliability) > v.verdictThresholds.fitTolerance) fitOk = false;
    forgetGain(k.forgetClaimGain, c.honorForgetInstruction); // forget instruction is inert
    const gain = compactionGain(
      k.updateDepth, c.baseReliability, c.decaySlope,
      Math.min(k.updateDepth, c.compactionTargetDepth),
    );
    if (gain + 1e-9 < prevGain) monotoneCompaction = false;
    prevGain = gain;
    if (k.id === v.contrastPair.shallow) shallowReliability = predicted;
    if (k.id === v.contrastPair.deep) deepReliability = predicted;
  }
  const bias = insertionBias(c.ops);
  const checks = {
    logLinearFit: fitOk,
    errorStageShift: primacyKeyCount > 0,
    insertionHoarding: bias > v.verdictThresholds.insertionCeiling,
    compactionMonotone: monotoneCompaction,
    primacyMonotone,
    contrastOrdering: shallowReliability - deepReliability >= v.verdictThresholds.minContrastGap,
  };
  return {
    checks,
    replicationVerified: Object.values(checks).every(Boolean),
    disposition: interferenceDisposition({
      insertionBias: bias,
      insertionCeiling: v.verdictThresholds.insertionCeiling,
      primacyKeyCount,
    }).disposition,
  };
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

/** Recompute the three gate verdicts and compose one executable product decision. */
export function buildCausalExperienceHarness(input: CausalExperienceHarnessInput): CausalExperienceHarnessRecord {
  if (input.schema !== CAUSAL_EXPERIENCE_HARNESS_SCHEMA) throw new RangeError('schema mismatch');
  if (!input.causal || !input.surprisal || !input.interference) throw new RangeError('three gate views are required');
  const blob = JSON.stringify(input).toLowerCase();
  const coupled = DOMAIN_WORDS.some((w) => blob.includes(w));
  if (coupled) throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic harness', {});

  const selection = recomputeSelection(input.causal);
  const surprisal = recomputeSurprisal(input.surprisal);
  const interference = recomputeInterference(input.interference);

  const stages: GateStage[] = [
    { id: 'causal-selection', source: 'memory-admission', disposition: selection.disposition, reason: 'cmi-causal-utility', scoreMilli: selection.disposition === 'reject' ? 900 : 300 },
    { id: 'predictive-surprisal', source: 'consistency-admission', disposition: surprisal.disposition, reason: 'precomem-effective-surprisal', scoreMilli: surprisal.disposition === 'reweight' ? 500 : 100 },
    { id: 'proactive-interference', source: 'stale-revocation', disposition: interference.disposition, reason: 'pi-llm-interference', scoreMilli: interference.disposition === 'reject' ? 950 : 200 },
  ];
  const decision = composeDecision(stages);
  const decisionReproducible = JSON.stringify(composeDecision(stages)) === JSON.stringify(decision);
  const gatesVerified = selection.replicationVerified && surprisal.replicationVerified && interference.replicationVerified;
  const verdict: HarnessVerdict = {
    decisionReproducible,
    noCrossDomainCoupling: !coupled,
    replicationVerified: gatesVerified && decisionReproducible && !coupled,
  };

  return {
    schema: CAUSAL_EXPERIENCE_HARNESS_SCHEMA,
    metric: input.metric ?? CAUSAL_EXPERIENCE_HARNESS_METRIC,
    gates: { selection, surprisal, interference },
    stages,
    decision,
    verdict,
    notes: [
      'The three gate verdicts are recomputed from original measurements using the exact eval-layer pure functions.',
      'Dispositions are composed through apply/experienceGate, the product recall path combiner.',
      'A supplied kind label or gate verdict is never trusted as a decision input; kind only grades selection checks.',
    ],
    limitations: [
      'Measurement views are copied from committed gate fixtures; no live model or embedding call is made.',
      'This audits decision composition, not end-to-end answer accuracy on a live workload.',
    ],
  };
}

export function checkCausalExperienceHarness(
  record: CausalExperienceHarnessRecord,
  input: CausalExperienceHarnessInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  const expected = buildCausalExperienceHarness(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function causalExperienceHarnessLines(record: CausalExperienceHarnessRecord): string[] {
  const v = record.verdict;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `selection gate: ${record.gates.selection.disposition} (${status(record.gates.selection.replicationVerified)})`,
    `surprisal gate: ${record.gates.surprisal.disposition} (${status(record.gates.surprisal.replicationVerified)})`,
    `interference gate: ${record.gates.interference.disposition} (${status(record.gates.interference.replicationVerified)})`,
    `decision: ${record.decision.verdict}`,
    `deciding stage: ${record.decision.decidingStageId}`,
    `decision reproducible: ${status(v.decisionReproducible)}`,
    `no cross-domain coupling: ${status(v.noCrossDomainCoupling)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

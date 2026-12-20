/**
 * R349 — revocable evidence: replay the keyed-precedent lifecycle that retires stale memories
 * under conflict, and quantify when an agent without revocation scores below no memory at all.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R324-R348 covered what to write, when to recall, which memory is causal, whom to evict, which
 * field a decision depends on, how a host wires the lifecycle, how a written claim keeps its
 * authority, and how to repair state after a failed run. One failure mode sits one step earlier:
 * the world changes, a conflict key still holds its old value, and append-only or last-write-wins
 * memory keeps that stale precedent retrievable. arXiv 2608.07429v2 (TEPA) names this memory
 * pollution and reports that after a full regime reversal append-only and last-write-wins agents
 * score 0.210 against 0.309 for an agent with no memory at all, while a keyed precedent lifecycle
 * that revokes the contradicted value, archives it for audit and promotes replacements only after
 * posterior or trial support holds 0.950; the executable file/tool setting reproduces the pattern
 * (0.203 vs 0.298 vs 0.950), preference updates need trial validation (0.910), clean single-hop
 * fact replacement is a tie with last-write-wins (0.890), and multi-hop or 262k contexts stay a
 * retrieval-planner ceiling (0.040 / 0.000).
 *
 * ## Mechanism held by this gate
 *
 *   precedent          = (key, value, support, conflict, state, created order) with states
 *                        Hypothesis, Active and Revoked; only Active entries are retrieved and
 *                        Revoked entries stay in the audit archive
 *   conflict           = same key, different asserted value
 *   posterior          = (support + alpha) / (support + conflict + alpha + beta), alpha = beta = 1
 *   revocation         = posterior below theta_revoke after at least n_min observations, or fewer
 *                        than theta_rec of the last n_rec outcomes succeeded
 *   promotion          = support reaches theta_prop and the posterior reaches theta_pro or a
 *                        held-out trial passes (positive share and at least one support success)
 *   pollution index    = (no-memory rate - memory rate) / no-memory rate; positive means worse
 *                        than having no memory at all
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture that
 * leaks a domain-specific schema is refused at runtime so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const REVOCABLE_EVIDENCE_GATE_SCHEMA = 'microglia.revocable-evidence-gate/1';
export const REVOCABLE_EVIDENCE_GATE_METRIC = 'revocable-evidence@stale-memory-revocation@1';

export const PRECEDENT_STATES = ['hypothesis', 'active', 'revoked'] as const;
export type PrecedentState = (typeof PRECEDENT_STATES)[number];

export const DRIFT_METHOD_NAMES = [
  'appendOnly',
  'lastWriteWins',
  'noMemory',
  'tepa',
  'reactiveForgetting',
  'oracleReset',
  'withoutRevocation',
] as const;
export type DriftMethodName = (typeof DRIFT_METHOD_NAMES)[number];

export const STABLE_METHOD_NAMES = ['appendOnly', 'lastWriteWins', 'noMemory', 'tepa'] as const;
export type StableMethodName = (typeof STABLE_METHOD_NAMES)[number];

export const EXECUTABLE_METHOD_NAMES = [
  'appendOnly',
  'lastWriteWins',
  'noMemory',
  'tepa',
  'reactiveForgetting',
] as const;
export type ExecutableMethodName = (typeof EXECUTABLE_METHOD_NAMES)[number];

export const PREFERENCE_METHOD_NAMES = [
  'appendOnly',
  'lastWriteWins',
  'noMemory',
  'tepaFull',
  'tepaWithoutTrial',
] as const;
export type PreferenceMethodName = (typeof PREFERENCE_METHOD_NAMES)[number];

export const ABLATION_METHOD_NAMES = [
  'full',
  'withoutRevocation',
  'reactiveForgetting',
  'oracleReset',
] as const;
export type AblationMethodName = (typeof ABLATION_METHOD_NAMES)[number];

export const SINGLE_HOP_METHOD_NAMES = [
  'appendOnly',
  'temporalRecency',
  'noRevocation',
  'lastWriteWins',
  'tepa',
] as const;
export type SingleHopMethodName = (typeof SINGLE_HOP_METHOD_NAMES)[number];

export const NOISE_METHOD_NAMES = ['tepa', 'appendOnly', 'lastWriteWins', 'reactiveForgetting'] as const;
export type NoiseMethodName = (typeof NOISE_METHOD_NAMES)[number];

export const NOISE_LEVELS = [0, 5, 10, 20] as const;

export const SCALE_METHOD_NAMES = ['appendScan', 'lastWriteWins', 'tepaLifecycle'] as const;
export type ScaleMethodName = (typeof SCALE_METHOD_NAMES)[number];

export type LifecyclePolicy = {
  readonly alpha: number;
  readonly beta: number;
  readonly thetaRevoke: number;
  readonly thetaPromote: number;
  readonly proposalSupport: number;
  readonly minObservations: number;
  readonly recentWindow: number;
  readonly recentFloor: number;
};

export type TrialPolicy = {
  readonly trialBudget: number;
  readonly trialPositiveShare: number;
  readonly trialSupportSuccesses: number;
};

export const DEFAULT_LIFECYCLE_POLICY: LifecyclePolicy = {
  alpha: 1,
  beta: 1,
  thetaRevoke: 0.3,
  thetaPromote: 0.6,
  proposalSupport: 3,
  minObservations: 5,
  recentWindow: 3,
  recentFloor: 0.34,
};

export const DEFAULT_TRIAL_POLICY: TrialPolicy = {
  trialBudget: 3,
  trialPositiveShare: 0.6,
  trialSupportSuccesses: 1,
};

export type Precedent = {
  readonly key: string;
  readonly value: string;
  readonly support: number;
  readonly conflict: number;
  readonly state: PrecedentState;
};

export type PrecedentStore = {
  readonly active: readonly Precedent[];
  readonly revoked: readonly Precedent[];
  readonly hypotheses: readonly Precedent[];
  readonly recent: Readonly<Record<string, readonly boolean[]>>;
};

export type EvidenceEvent = {
  readonly key: string;
  readonly value: string;
  readonly outcome: boolean;
  readonly trialPassed?: boolean;
};

export type TrialOutcome = {
  readonly positive: number;
  readonly of: number;
  readonly supportSuccesses: number;
};

export type ReversedReading = { readonly reversed: number };
export type SolvedReading = { readonly solved: number };
export type MatchedReading = { readonly matched: number };

export type CountGroup<TName extends string, TReading> = {
  readonly of: number;
  readonly methods: Record<TName, TReading>;
};

export type DriftInput = CountGroup<DriftMethodName, ReversedReading> & {
  readonly stable: CountGroup<StableMethodName, SolvedReading>;
};

export type ExecutableInput = CountGroup<ExecutableMethodName, ReversedReading>;

export type PreferenceInput = CountGroup<PreferenceMethodName, ReversedReading> & {
  readonly trialValidation: TrialOutcome;
};

export type AblationInput = CountGroup<AblationMethodName, ReversedReading>;
export type SingleHopInput = CountGroup<SingleHopMethodName, MatchedReading>;

export type BoundaryInput = {
  readonly of: number;
  readonly multiHop: { readonly tepa: number; readonly appendOnly: number; readonly temporalRecency: number };
  readonly longContext32k: { readonly tepa: number };
  readonly longContext262k: { readonly tepa: number };
};

export type KeyNoiseInput = {
  readonly levels: readonly number[];
  readonly of: number;
  readonly methods: Record<NoiseMethodName, readonly number[]>;
};

export type CostCell = { readonly update: number; readonly query: number };
export type ScaleReading = Record<ScaleMethodName, CostCell>;
export type ScalabilityInput = { readonly at100k: ScaleReading; readonly at1M: ScaleReading };

export type RevocableEvidenceLifecycle = LifecyclePolicy & TrialPolicy;

export type RevocableEvidenceThresholds = {
  readonly minPollutionMpi: number;
  readonly minReversalGainPp: number;
  readonly minOverNoMemoryPp: number;
  readonly minExecutableGainPp: number;
  readonly minExecutableRatePct: number;
  readonly minRevocationCollapsePp: number;
  readonly maxWithoutRevocationSlackPp: number;
  readonly minSelectiveOverResetPp: number;
  readonly minFreshMemoryAdvantagePp: number;
  readonly minPreferenceOverLastWritePp: number;
  readonly minPreferenceTrialGainPp: number;
  readonly maxCleanParityGapPp: number;
  readonly minCleanOverNoRevocationPp: number;
  readonly maxMultiHopPct: number;
  readonly minLongContextRatePct: number;
  readonly maxLongContextRatePct: number;
  readonly maxLongContextFloorPct: number;
  readonly minNoiseAdvantagePp: number;
  readonly maxNoiseDegradationPp: number;
  readonly maxUpdateCostPremiumPct: number;
  readonly maxQueryCostRatio: number;
  readonly minAppendQueryBlowupRatio: number;
};

export type RevocableEvidenceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: RevocableEvidenceThresholds;
  readonly lifecycle: RevocableEvidenceLifecycle;
  readonly drift: DriftInput;
  readonly executable: ExecutableInput;
  readonly preference: PreferenceInput;
  readonly ablations: AblationInput;
  readonly singleHop: SingleHopInput;
  readonly boundary: BoundaryInput;
  readonly keyNoise: KeyNoiseInput;
  readonly scalability: ScalabilityInput;
  readonly notes: readonly string[];
};

export type RevocableEvidenceVerdict = {
  readonly staleMemoryWorseThanNoMemory: boolean;
  readonly revocationBeatsBaselines: boolean;
  readonly revocationBeatsNoMemory: boolean;
  readonly executableDriftReplicates: boolean;
  readonly withoutRevocationCollapses: boolean;
  readonly selectiveRevocationBeatsGlobalReset: boolean;
  readonly freshMemoryRetainedValue: boolean;
  readonly preferenceTrialValidationHelps: boolean;
  readonly cleanSingleHopParity: boolean;
  readonly keyNoiseDurability: boolean;
  readonly boundaryMultiHopCeilingDisclosed: boolean;
  readonly longContextDegradesDisclosed: boolean;
  readonly lifecycleCostBounded: boolean;
  readonly replicationVerified: boolean;
};

export type RevocableEvidenceReading = {
  readonly lifecyclePolicy: LifecyclePolicy;
  readonly driftReversalPct: Record<DriftMethodName, number>;
  readonly driftStablePct: Record<StableMethodName, number>;
  readonly executablePct: Record<ExecutableMethodName, number>;
  readonly preferencePct: Record<PreferenceMethodName, number>;
  readonly ablationPct: Record<AblationMethodName, number>;
  readonly singleHopPct: Record<SingleHopMethodName, number>;
  readonly boundaryPct: {
    readonly multiHopTepa: number;
    readonly multiHopAppendOnly: number;
    readonly multiHopTemporal: number;
    readonly long32kTepa: number;
    readonly long262kTepa: number;
  };
  readonly keyNoisePct: Record<NoiseMethodName, readonly number[]>;
  readonly pollution: {
    readonly controlledAppend: number;
    readonly controlledLastWrite: number;
    readonly executableAppend: number;
  };
  readonly trialValidation: {
    readonly positive: number;
    readonly of: number;
    readonly supportSuccesses: number;
    readonly share: number;
    readonly passes: boolean;
  };
  readonly scalability: {
    readonly updatePremium100kPct: number;
    readonly updatePremium1MPct: number;
    readonly queryRatio100k: number;
    readonly queryRatio1M: number;
    readonly appendBlowup100k: number;
    readonly appendBlowup1M: number;
  };
  readonly gains: {
    readonly reversalGainPp: number;
    readonly reversalOverNoMemoryPp: number;
    readonly executableGainPp: number;
    readonly revocationCollapsePp: number;
    readonly withoutRevocationSlackPp: number;
    readonly selectiveOverReactivePp: number;
    readonly selectiveOverOraclePp: number;
    readonly freshMemoryAdvantagePp: number;
    readonly preferenceOverNoMemoryPp: number;
    readonly preferenceOverLastWritePp: number;
    readonly preferenceTrialGainPp: number;
    readonly cleanParityPp: number;
    readonly cleanOverNoRevocationPp: number;
    readonly multiHopTepaMinusAppendPp: number;
    readonly noiseAdvantageAt20Pp: number;
    readonly noiseDegradationPp: number;
  };
};

export type RevocableEvidenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: RevocableEvidenceReading;
  readonly verdict: RevocableEvidenceVerdict;
  readonly reference: RevocableEvidenceInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function ratio4(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return round4(numerator / denominator);
}

export function ratePct(count: number, of: number): number {
  if (of === 0) return 0;
  return round4((100 * count) / of);
}

export function isKeyConflict(aKey: string, aValue: string, bKey: string, bValue: string): boolean {
  return aKey === bKey && aValue !== bValue;
}

export function posteriorMean(
  precedent: { readonly support: number; readonly conflict: number },
  policy: LifecyclePolicy = DEFAULT_LIFECYCLE_POLICY,
): number {
  const numerator = precedent.support + policy.alpha;
  const denominator = precedent.support + precedent.conflict + policy.alpha + policy.beta;
  return numerator / denominator;
}

export function recentSuccessRate(recent: readonly boolean[]): number {
  if (recent.length === 0) return 0;
  return recent.filter(Boolean).length / recent.length;
}

export function shouldRevoke(
  precedent: { readonly support: number; readonly conflict: number },
  recent: readonly boolean[],
  policy: LifecyclePolicy = DEFAULT_LIFECYCLE_POLICY,
): boolean {
  const observations = precedent.support + precedent.conflict;
  const posteriorClause =
    observations >= policy.minObservations && posteriorMean(precedent, policy) < policy.thetaRevoke;
  const recentClause = recent.length >= policy.recentWindow && recentSuccessRate(recent) < policy.recentFloor;
  return posteriorClause || recentClause;
}

export function promotionReady(
  precedent: { readonly support: number; readonly conflict: number },
  policy: LifecyclePolicy = DEFAULT_LIFECYCLE_POLICY,
  trialPassed = false,
): boolean {
  return (
    precedent.support >= policy.proposalSupport &&
    (trialPassed || posteriorMean(precedent, policy) >= policy.thetaPromote)
  );
}

export function trialValidationPasses(
  trial: TrialOutcome,
  policy: TrialPolicy = DEFAULT_TRIAL_POLICY,
): boolean {
  if (trial.of === 0) return false;
  return (
    trial.positive / trial.of >= policy.trialPositiveShare &&
    trial.supportSuccesses >= policy.trialSupportSuccesses
  );
}

export function monotoneNonIncreasing(values: readonly number[]): boolean {
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] as number) > (values[index - 1] as number)) return false;
  }
  return true;
}

export function memoryPollutionIndex(noMemoryRate: number, memoryRate: number): number {
  if (noMemoryRate <= 0) return 0;
  return (noMemoryRate - memoryRate) / noMemoryRate;
}

export function retrieveActive(store: PrecedentStore, key: string): readonly Precedent[] {
  return store.active.filter((precedent) => precedent.key === key);
}

export function replayLifecycle(
  events: readonly EvidenceEvent[],
  policy: LifecyclePolicy = DEFAULT_LIFECYCLE_POLICY,
): PrecedentStore {
  let active: Precedent[] = [];
  let revoked: Precedent[] = [];
  let hypotheses: Precedent[] = [];
  const recent: Record<string, boolean[]> = {};

  for (const event of events) {
    const history = recent[event.key] ?? [];
    history.push(event.outcome);
    const window = history.slice(-policy.recentWindow);
    recent[event.key] = window;

    active = active.map((precedent) => {
      if (precedent.key !== event.key) return precedent;
      return precedent.value === event.value
        ? { ...precedent, support: precedent.support + 1 }
        : { ...precedent, conflict: precedent.conflict + 1 };
    });

    const remaining: Precedent[] = [];
    for (const precedent of active) {
      if (precedent.key === event.key && shouldRevoke(precedent, window, policy)) {
        revoked = [...revoked, { ...precedent, state: 'revoked' }];
      } else {
        remaining.push(precedent);
      }
    }
    active = remaining;

    if (event.outcome && !active.some((p) => p.key === event.key && p.value === event.value)) {
      const existing = hypotheses.find((h) => h.key === event.key && h.value === event.value);
      const candidate: Precedent = existing
        ? { ...existing, support: existing.support + 1 }
        : { key: event.key, value: event.value, support: 1, conflict: 0, state: 'hypothesis' };
      if (promotionReady(candidate, policy, event.trialPassed === true)) {
        active = [...active, { ...candidate, state: 'active' }];
        hypotheses = existing ? hypotheses.filter((h) => h !== existing) : hypotheses;
      } else if (existing) {
        hypotheses = hypotheses.map((h) => (h === existing ? candidate : h));
      } else {
        hypotheses = [...hypotheses, candidate];
      }
    }
  }

  return { active, revoked, hypotheses, recent };
}

const THRESHOLD_KEYS: readonly (keyof RevocableEvidenceThresholds)[] = [
  'minPollutionMpi',
  'minReversalGainPp',
  'minOverNoMemoryPp',
  'minExecutableGainPp',
  'minExecutableRatePct',
  'minRevocationCollapsePp',
  'maxWithoutRevocationSlackPp',
  'minSelectiveOverResetPp',
  'minFreshMemoryAdvantagePp',
  'minPreferenceOverLastWritePp',
  'minPreferenceTrialGainPp',
  'maxCleanParityGapPp',
  'minCleanOverNoRevocationPp',
  'maxMultiHopPct',
  'minLongContextRatePct',
  'maxLongContextRatePct',
  'maxLongContextFloorPct',
  'minNoiseAdvantagePp',
  'maxNoiseDegradationPp',
  'maxUpdateCostPremiumPct',
  'maxQueryCostRatio',
  'minAppendQueryBlowupRatio',
];

const LIFECYCLE_KEYS: readonly (keyof LifecyclePolicy)[] = [
  'alpha',
  'beta',
  'thetaRevoke',
  'thetaPromote',
  'proposalSupport',
  'minObservations',
  'recentWindow',
  'recentFloor',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function finiteNonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number`);
  }
  return value;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function positiveNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number`);
  }
  return value;
}

function countIn(value: unknown, of: number, label: string): number {
  const count = nonNegativeInt(value, label);
  if (count > of) throw new RangeError(`${label} must be in [0, ${of}]`);
  return count;
}

function validateCountTable<TName extends string>(
  group: unknown,
  names: readonly TName[],
  readingKey: string,
  label: string,
): number {
  if (!isObject(group)) throw new RangeError(`${label} must be an object`);
  const of = positiveInt(group['of'], `${label}.of`);
  const table = group['methods'];
  if (!isObject(table)) throw new RangeError(`${label}.methods must be an object`);
  for (const name of names) {
    const reading = table[name];
    if (!isObject(reading)) throw new RangeError(`missing ${label}.methods.${name}`);
    countIn(reading[readingKey], of, `${label}.methods.${name}.${readingKey}`);
  }
  return of;
}

function validateInput(input: RevocableEvidenceInput): void {
  if (!isObject(input) || input.schema !== REVOCABLE_EVIDENCE_GATE_SCHEMA) throw new RangeError('schema mismatch');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference) || !isObject(input.thresholds)) {
    throw new RangeError('reference and thresholds are required');
  }
  nonEmpty(input.reference.note, 'reference.note');
  nonEmpty(input.reference.paper, 'reference.paper');
  if (!isObject(input.reference.reported)) throw new RangeError('reference.reported must be an object');
  for (const key of THRESHOLD_KEYS) finiteNonNegative(input.thresholds[key], `thresholds.${key}`);

  if (!isObject(input.lifecycle)) throw new RangeError('lifecycle must be an object');
  for (const key of LIFECYCLE_KEYS) finiteNonNegative(input.lifecycle[key], `lifecycle.${key}`);
  positiveInt(input.lifecycle.trialBudget, 'lifecycle.trialBudget');
  finiteNonNegative(input.lifecycle.trialPositiveShare, 'lifecycle.trialPositiveShare');
  countIn(
    input.lifecycle.trialSupportSuccesses,
    input.lifecycle.trialBudget,
    'lifecycle.trialSupportSuccesses',
  );

  validateCountTable(input.drift, DRIFT_METHOD_NAMES, 'reversed', 'drift');
  validateCountTable(input.drift.stable, STABLE_METHOD_NAMES, 'solved', 'drift.stable');
  validateCountTable(input.executable, EXECUTABLE_METHOD_NAMES, 'reversed', 'executable');
  validateCountTable(input.preference, PREFERENCE_METHOD_NAMES, 'reversed', 'preference');
  if (!isObject(input.preference.trialValidation)) {
    throw new RangeError('preference.trialValidation must be an object');
  }
  const trialOf = positiveInt(input.preference.trialValidation.of, 'preference.trialValidation.of');
  countIn(input.preference.trialValidation.positive, trialOf, 'preference.trialValidation.positive');
  countIn(
    input.preference.trialValidation.supportSuccesses,
    trialOf,
    'preference.trialValidation.supportSuccesses',
  );
  validateCountTable(input.ablations, ABLATION_METHOD_NAMES, 'reversed', 'ablations');
  validateCountTable(input.singleHop, SINGLE_HOP_METHOD_NAMES, 'matched', 'singleHop');

  if (!isObject(input.boundary)) throw new RangeError('boundary must be an object');
  const boundaryOf = positiveInt(input.boundary.of, 'boundary.of');
  if (!isObject(input.boundary.multiHop)) throw new RangeError('boundary.multiHop must be an object');
  countIn(input.boundary.multiHop.tepa, boundaryOf, 'boundary.multiHop.tepa');
  countIn(input.boundary.multiHop.appendOnly, boundaryOf, 'boundary.multiHop.appendOnly');
  countIn(input.boundary.multiHop.temporalRecency, boundaryOf, 'boundary.multiHop.temporalRecency');
  if (!isObject(input.boundary.longContext32k)) {
    throw new RangeError('boundary.longContext32k must be an object');
  }
  countIn(input.boundary.longContext32k.tepa, boundaryOf, 'boundary.longContext32k.tepa');
  if (!isObject(input.boundary.longContext262k)) {
    throw new RangeError('boundary.longContext262k must be an object');
  }
  countIn(input.boundary.longContext262k.tepa, boundaryOf, 'boundary.longContext262k.tepa');

  if (!isObject(input.keyNoise)) throw new RangeError('keyNoise must be an object');
  if (
    !Array.isArray(input.keyNoise.levels) ||
    input.keyNoise.levels.length !== NOISE_LEVELS.length ||
    input.keyNoise.levels.some((level, index) => level !== NOISE_LEVELS[index])
  ) {
    throw new RangeError('keyNoise.levels must equal [0, 5, 10, 20]');
  }
  const noiseOf = positiveInt(input.keyNoise.of, 'keyNoise.of');
  if (!isObject(input.keyNoise.methods)) throw new RangeError('keyNoise.methods must be an object');
  for (const name of NOISE_METHOD_NAMES) {
    const row = input.keyNoise.methods[name];
    if (!Array.isArray(row) || row.length !== NOISE_LEVELS.length) {
      throw new RangeError(`keyNoise.methods.${name} must have ${NOISE_LEVELS.length} readings`);
    }
    for (let index = 0; index < row.length; index += 1) {
      countIn(row[index], noiseOf, `keyNoise.methods.${name}[${index}]`);
    }
  }

  if (!isObject(input.scalability)) throw new RangeError('scalability must be an object');
  for (const scale of ['at100k', 'at1M'] as const) {
    const table = input.scalability[scale];
    if (!isObject(table)) throw new RangeError(`scalability.${scale} must be an object`);
    for (const name of SCALE_METHOD_NAMES) {
      const cell = table[name];
      if (!isObject(cell)) throw new RangeError(`scalability.${scale}.${name} must be an object`);
      positiveNumber(cell['update'], `scalability.${scale}.${name}.update`);
      positiveNumber(cell['query'], `scalability.${scale}.${name}.query`);
    }
  }

  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  for (const note of input.notes) nonEmpty(note, 'notes[]');
}

export function buildRevocableEvidenceGate(input: RevocableEvidenceInput): RevocableEvidenceRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic revocable-evidence gate', {});
  }

  const t = input.thresholds;
  const driftReversalPct = Object.fromEntries(
    DRIFT_METHOD_NAMES.map((name) => [name, ratePct(input.drift.methods[name].reversed, input.drift.of)]),
  ) as Record<DriftMethodName, number>;
  const driftStablePct = Object.fromEntries(
    STABLE_METHOD_NAMES.map((name) => [
      name,
      ratePct(input.drift.stable.methods[name].solved, input.drift.stable.of),
    ]),
  ) as Record<StableMethodName, number>;
  const executablePct = Object.fromEntries(
    EXECUTABLE_METHOD_NAMES.map((name) => [
      name,
      ratePct(input.executable.methods[name].reversed, input.executable.of),
    ]),
  ) as Record<ExecutableMethodName, number>;
  const preferencePct = Object.fromEntries(
    PREFERENCE_METHOD_NAMES.map((name) => [
      name,
      ratePct(input.preference.methods[name].reversed, input.preference.of),
    ]),
  ) as Record<PreferenceMethodName, number>;
  const ablationPct = Object.fromEntries(
    ABLATION_METHOD_NAMES.map((name) => [
      name,
      ratePct(input.ablations.methods[name].reversed, input.ablations.of),
    ]),
  ) as Record<AblationMethodName, number>;
  const singleHopPct = Object.fromEntries(
    SINGLE_HOP_METHOD_NAMES.map((name) => [
      name,
      ratePct(input.singleHop.methods[name].matched, input.singleHop.of),
    ]),
  ) as Record<SingleHopMethodName, number>;
  const boundaryPct = {
    multiHopTepa: ratePct(input.boundary.multiHop.tepa, input.boundary.of),
    multiHopAppendOnly: ratePct(input.boundary.multiHop.appendOnly, input.boundary.of),
    multiHopTemporal: ratePct(input.boundary.multiHop.temporalRecency, input.boundary.of),
    long32kTepa: ratePct(input.boundary.longContext32k.tepa, input.boundary.of),
    long262kTepa: ratePct(input.boundary.longContext262k.tepa, input.boundary.of),
  };
  const keyNoisePct = Object.fromEntries(
    NOISE_METHOD_NAMES.map((name) => [
      name,
      input.keyNoise.methods[name].map((count) => ratePct(count, input.keyNoise.of)),
    ]),
  ) as unknown as Record<NoiseMethodName, readonly number[]>;

  const pollution = {
    controlledAppend: round4(
      memoryPollutionIndex(driftReversalPct.noMemory / 100, driftReversalPct.appendOnly / 100),
    ),
    controlledLastWrite: round4(
      memoryPollutionIndex(driftReversalPct.noMemory / 100, driftReversalPct.lastWriteWins / 100),
    ),
    executableAppend: round4(memoryPollutionIndex(executablePct.noMemory / 100, executablePct.appendOnly / 100)),
  };

  const reversalGainPp = round4(
    driftReversalPct.tepa - Math.max(driftReversalPct.appendOnly, driftReversalPct.lastWriteWins),
  );
  const reversalOverNoMemoryPp = round4(driftReversalPct.tepa - driftReversalPct.noMemory);
  const executableGainPp = round4(
    executablePct.tepa - Math.max(executablePct.appendOnly, executablePct.lastWriteWins),
  );
  const revocationCollapsePp = round4(ablationPct.full - ablationPct.withoutRevocation);
  const withoutRevocationSlackPp = round4(
    Math.abs(ablationPct.withoutRevocation - driftReversalPct.appendOnly),
  );
  const selectiveOverReactivePp = round4(driftReversalPct.tepa - driftReversalPct.reactiveForgetting);
  const selectiveOverOraclePp = round4(driftReversalPct.tepa - driftReversalPct.oracleReset);
  const freshMemoryAdvantagePp = round4(
    Math.min(driftStablePct.appendOnly, driftStablePct.lastWriteWins, driftStablePct.tepa) -
      driftStablePct.noMemory,
  );
  const preferenceOverNoMemoryPp = round4(preferencePct.tepaFull - preferencePct.noMemory);
  const preferenceOverLastWritePp = round4(preferencePct.tepaFull - preferencePct.lastWriteWins);
  const preferenceTrialGainPp = round4(preferencePct.tepaFull - preferencePct.tepaWithoutTrial);
  const cleanParityPp = round4(Math.abs(singleHopPct.tepa - singleHopPct.lastWriteWins));
  const cleanOverNoRevocationPp = round4(singleHopPct.tepa - singleHopPct.noRevocation);
  const multiHopTepaMinusAppendPp = round4(boundaryPct.multiHopTepa - boundaryPct.multiHopAppendOnly);
  const tepaNoise = keyNoisePct.tepa as readonly number[];
  const appendNoise = keyNoisePct.appendOnly as readonly number[];
  const noiseAdvantageAt20Pp = round4((tepaNoise[3] as number) - (appendNoise[3] as number));
  const noiseDegradationPp = round4((tepaNoise[0] as number) - (tepaNoise[3] as number));

  const scale = input.scalability;
  const updatePremium100kPct = round4(
    ((scale.at100k.tepaLifecycle.update - scale.at100k.lastWriteWins.update) /
      scale.at100k.lastWriteWins.update) *
      100,
  );
  const updatePremium1MPct = round4(
    ((scale.at1M.tepaLifecycle.update - scale.at1M.lastWriteWins.update) /
      scale.at1M.lastWriteWins.update) *
      100,
  );
  const queryRatio100k = round4(scale.at100k.tepaLifecycle.query / scale.at100k.lastWriteWins.query);
  const queryRatio1M = round4(scale.at1M.tepaLifecycle.query / scale.at1M.lastWriteWins.query);
  const appendBlowup100k = round4(scale.at100k.appendScan.query / scale.at100k.tepaLifecycle.query);
  const appendBlowup1M = round4(scale.at1M.appendScan.query / scale.at1M.tepaLifecycle.query);

  const trial = input.preference.trialValidation;
  const trialValidation = {
    positive: trial.positive,
    of: trial.of,
    supportSuccesses: trial.supportSuccesses,
    share: ratio4(trial.positive, trial.of),
    passes: trialValidationPasses(trial, input.lifecycle),
  };

  const flags = {
    staleMemoryWorseThanNoMemory:
      pollution.controlledAppend >= t.minPollutionMpi && pollution.controlledLastWrite >= t.minPollutionMpi,
    revocationBeatsBaseline:
      reversalGainPp >= t.minReversalGainPp && driftReversalPct.tepa > driftReversalPct.noMemory,
    revocationBeatsNoMemory: reversalOverNoMemoryPp >= t.minOverNoMemoryPp,
    executableDriftReplicates:
      executableGainPp >= t.minExecutableGainPp &&
      executablePct.tepa >= t.minExecutableRatePct &&
      pollution.executableAppend >= t.minPollutionMpi,
    withoutRevocationCollapses:
      revocationCollapsePp >= t.minRevocationCollapsePp &&
      withoutRevocationSlackPp <= t.maxWithoutRevocationSlackPp,
    selectiveRevocationBeatsGlobalReset:
      selectiveOverReactivePp >= t.minSelectiveOverResetPp &&
      selectiveOverOraclePp >= t.minSelectiveOverResetPp,
    freshMemoryRetainedValue: freshMemoryAdvantagePp >= t.minFreshMemoryAdvantagePp,
    preferenceTrialValidationHelps:
      trialValidation.passes &&
      preferenceTrialGainPp >= t.minPreferenceTrialGainPp &&
      preferenceOverLastWritePp >= t.minPreferenceOverLastWritePp &&
      preferencePct.tepaFull >= preferencePct.noMemory,
    cleanSingleHopParity:
      cleanParityPp <= t.maxCleanParityGapPp && cleanOverNoRevocationPp >= t.minCleanOverNoRevocationPp,
    keyNoiseDurability:
      noiseAdvantageAt20Pp >= t.minNoiseAdvantagePp &&
      noiseDegradationPp <= t.maxNoiseDegradationPp &&
      monotoneNonIncreasing(tepaNoise),
    boundaryMultiHopCeilingDisclosed:
      multiHopTepaMinusAppendPp < 0 && boundaryPct.multiHopTepa <= t.maxMultiHopPct,
    longContextDegradesDisclosed:
      boundaryPct.long32kTepa >= t.minLongContextRatePct &&
      boundaryPct.long32kTepa <= t.maxLongContextRatePct &&
      boundaryPct.long262kTepa <= t.maxLongContextFloorPct,
    lifecycleCostBounded:
      updatePremium100kPct <= t.maxUpdateCostPremiumPct &&
      updatePremium1MPct <= t.maxUpdateCostPremiumPct &&
      queryRatio100k <= t.maxQueryCostRatio &&
      queryRatio1M <= t.maxQueryCostRatio &&
      appendBlowup1M >= t.minAppendQueryBlowupRatio,
  };
  const verdict: RevocableEvidenceVerdict = {
    staleMemoryWorseThanNoMemory: flags.staleMemoryWorseThanNoMemory,
    revocationBeatsBaselines: flags.revocationBeatsBaseline,
    revocationBeatsNoMemory: flags.revocationBeatsNoMemory,
    executableDriftReplicates: flags.executableDriftReplicates,
    withoutRevocationCollapses: flags.withoutRevocationCollapses,
    selectiveRevocationBeatsGlobalReset: flags.selectiveRevocationBeatsGlobalReset,
    freshMemoryRetainedValue: flags.freshMemoryRetainedValue,
    preferenceTrialValidationHelps: flags.preferenceTrialValidationHelps,
    cleanSingleHopParity: flags.cleanSingleHopParity,
    keyNoiseDurability: flags.keyNoiseDurability,
    boundaryMultiHopCeilingDisclosed: flags.boundaryMultiHopCeilingDisclosed,
    longContextDegradesDisclosed: flags.longContextDegradesDisclosed,
    lifecycleCostBounded: flags.lifecycleCostBounded,
    replicationVerified:
      flags.staleMemoryWorseThanNoMemory &&
      flags.revocationBeatsBaseline &&
      flags.revocationBeatsNoMemory &&
      flags.executableDriftReplicates &&
      flags.withoutRevocationCollapses &&
      flags.selectiveRevocationBeatsGlobalReset &&
      flags.freshMemoryRetainedValue &&
      flags.preferenceTrialValidationHelps &&
      flags.cleanSingleHopParity &&
      flags.keyNoiseDurability &&
      flags.boundaryMultiHopCeilingDisclosed &&
      flags.longContextDegradesDisclosed &&
      flags.lifecycleCostBounded,
  };

  return {
    schema: REVOCABLE_EVIDENCE_GATE_SCHEMA,
    metric: input.metric ?? REVOCABLE_EVIDENCE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      lifecyclePolicy: {
        alpha: input.lifecycle.alpha,
        beta: input.lifecycle.beta,
        thetaRevoke: input.lifecycle.thetaRevoke,
        thetaPromote: input.lifecycle.thetaPromote,
        proposalSupport: input.lifecycle.proposalSupport,
        minObservations: input.lifecycle.minObservations,
        recentWindow: input.lifecycle.recentWindow,
        recentFloor: input.lifecycle.recentFloor,
      },
      driftReversalPct,
      driftStablePct,
      executablePct,
      preferencePct,
      ablationPct,
      singleHopPct,
      boundaryPct,
      keyNoisePct,
      pollution,
      trialValidation,
      scalability: {
        updatePremium100kPct,
        updatePremium1MPct,
        queryRatio100k,
        queryRatio1M,
        appendBlowup100k,
        appendBlowup1M,
      },
      gains: {
        reversalGainPp,
        reversalOverNoMemoryPp,
        executableGainPp,
        revocationCollapsePp,
        withoutRevocationSlackPp,
        selectiveOverReactivePp,
        selectiveOverOraclePp,
        freshMemoryAdvantagePp,
        preferenceOverNoMemoryPp,
        preferenceOverLastWritePp,
        preferenceTrialGainPp,
        cleanParityPp,
        cleanOverNoRevocationPp,
        multiHopTepaMinusAppendPp,
        noiseAdvantageAt20Pp,
        noiseDegradationPp,
      },
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'revocable-evidence arithmetic over a domain-neutral demonstration set',
        status: 'comparable',
        reason:
          'Recovery rates, pollution indices, revocation and trial effects, boundary rates and update/query cost ratios are recomputed from committed counts; the precedent lifecycle is pure code over explicit keyed evidence streams; no model call is made.',
      },
      {
        name: 'published 2608.07429v2 benchmark, ablation, noise and scalability figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured revocation gate on microglia own workload',
        status: 'not-comparable',
        reason:
          'The demonstration set is domain-neutral; an on-policy revocation run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The demonstration set is DOMAIN-NEUTRAL and its counts are committed, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'Revocation assumes useful conflict keys can be extracted upstream; open-ended implicit conflict is a harder retrieval problem.',
      'Fact-level revocation does not solve multi-hop chain construction or extreme long-context selection; the boundary readings keep that ceiling visible.',
      'No token-consumption column is reported by the source paper; cost evidence here is the update/query micro-benchmark and the zero-call gate itself.',
      'A production gate still needs on-policy validation against the real cortex memory layer.',
    ],
  };
}

export function checkRevocableEvidenceGate(
  record: RevocableEvidenceRecord,
  input: RevocableEvidenceInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRevocableEvidenceGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('revocable-evidence: the record does not recompute from its inputs');
  }
}

export function revocableEvidenceGateLines(record: RevocableEvidenceRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const g = r.gains;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const noise = (values: readonly number[]): string =>
    NOISE_LEVELS.map((level, index) => `${level}% ${values[index]}%`).join(' ');
  return [
    `metric: ${record.metric}`,
    `controlled reversal: append ${r.driftReversalPct.appendOnly}% lww ${r.driftReversalPct.lastWriteWins}% nomem ${r.driftReversalPct.noMemory}% tepa ${r.driftReversalPct.tepa}% reactive ${r.driftReversalPct.reactiveForgetting}% oracle ${r.driftReversalPct.oracleReset}%`,
    `pollution mpi: append ${r.pollution.controlledAppend} lww ${r.pollution.controlledLastWrite} executable ${r.pollution.executableAppend}`,
    `revocation gains: vs baselines ${g.reversalGainPp}pp vs nomem ${g.reversalOverNoMemoryPp}pp executable ${g.executableGainPp}pp`,
    `without revocation: ${r.ablationPct.withoutRevocation}% collapse ${g.revocationCollapsePp}pp slack ${g.withoutRevocationSlackPp}pp`,
    `global reset: reactive ${r.driftReversalPct.reactiveForgetting}% oracle ${r.driftReversalPct.oracleReset}% selective over reactive ${g.selectiveOverReactivePp}pp over oracle ${g.selectiveOverOraclePp}pp`,
    `fresh memory: stable append ${r.driftStablePct.appendOnly}% lww ${r.driftStablePct.lastWriteWins}% tepa ${r.driftStablePct.tepa}% nomem ${r.driftStablePct.noMemory}% advantage ${g.freshMemoryAdvantagePp}pp`,
    `preference: tepaFull ${r.preferencePct.tepaFull}% nomem ${r.preferencePct.noMemory}% lww ${r.preferencePct.lastWriteWins}% append ${r.preferencePct.appendOnly}% without trial ${r.preferencePct.tepaWithoutTrial}% trial gain ${g.preferenceTrialGainPp}pp`,
    `trial validation: positive ${r.trialValidation.positive}/${r.trialValidation.of} share ${r.trialValidation.share} support successes ${r.trialValidation.supportSuccesses} passes ${status(r.trialValidation.passes)}`,
    `clean single hop: tepa ${r.singleHopPct.tepa}% lww ${r.singleHopPct.lastWriteWins}% noRevocation ${r.singleHopPct.noRevocation}% append ${r.singleHopPct.appendOnly}% parity ${g.cleanParityPp}pp gain over noRev ${g.cleanOverNoRevocationPp}pp`,
    `boundary multi-hop: tepa ${r.boundaryPct.multiHopTepa}% append ${r.boundaryPct.multiHopAppendOnly}% temporal ${r.boundaryPct.multiHopTemporal}% delta ${g.multiHopTepaMinusAppendPp}pp`,
    `boundary long context: 32k ${r.boundaryPct.long32kTepa}% 262k ${r.boundaryPct.long262kTepa}%`,
    `key noise tepa: ${noise(r.keyNoisePct.tepa as readonly number[])}`,
    `key noise append: ${noise(r.keyNoisePct.appendOnly as readonly number[])}`,
    `noise durability: advantage at 20% ${g.noiseAdvantageAt20Pp}pp degradation ${g.noiseDegradationPp}pp`,
    `scalability 100k: update premium ${r.scalability.updatePremium100kPct}% query ratio ${r.scalability.queryRatio100k}`,
    `scalability 1M: update premium ${r.scalability.updatePremium1MPct}% query ratio ${r.scalability.queryRatio1M} append query blowup ${r.scalability.appendBlowup1M}x`,
    `stale memory worse than no memory: ${status(v.staleMemoryWorseThanNoMemory)}`,
    `revocation beats baselines: ${status(v.revocationBeatsBaselines)}`,
    `revocation beats no memory: ${status(v.revocationBeatsNoMemory)}`,
    `executable drift replicates: ${status(v.executableDriftReplicates)}`,
    `without revocation collapses: ${status(v.withoutRevocationCollapses)}`,
    `selective revocation beats global reset: ${status(v.selectiveRevocationBeatsGlobalReset)}`,
    `fresh memory retained value: ${status(v.freshMemoryRetainedValue)}`,
    `preference trial validation helps: ${status(v.preferenceTrialValidationHelps)}`,
    `clean single hop parity: ${status(v.cleanSingleHopParity)}`,
    `key noise durability: ${status(v.keyNoiseDurability)}`,
    `boundary multi-hop ceiling disclosed: ${status(v.boundaryMultiHopCeilingDisclosed)}`,
    `long context degrades disclosed: ${status(v.longContextDegradesDisclosed)}`,
    `lifecycle cost bounded: ${status(v.lifecycleCostBounded)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

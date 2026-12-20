/**
 * R348 — dependency-guided rollback repair: replay post-failure memory recovery as zero-call
 * provenance arithmetic and decide whether a durable memory fault can be repaired without
 * resetting the store or repeating unrelated work.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R324-R347 gate what to write, when to recall, which memory is causal, whom to evict, which
 * field a decision depends on, how a host wires the lifecycle and whether a written claim keeps
 * its authority. None of them answers what happens *after* a faulty memory has already shaped a
 * failed execution: deleting the record leaves propagated claims, actions and derived memories
 * active, while resetting the store or replaying the whole trace destroys benign state. arXiv
 * 2608.10502 formulates post-failure memory recovery and builds a typed memory-to-action graph
 * from runtime provenance: trace the downstream dependency closure over propagation edges
 * (never order-only chain edges), keep candidates with independent trusted support, quarantine
 * only unsupported derived memories carrying a fault-exclusive fact, and selectively replay the
 * answer-relevant affected execution closure. On a 150-case controlled benchmark it reports
 * 85.3% immediate recovery against 77.3% for LLM-judge repair, preserving all benign memories
 * with 41.8% fewer LLM calls, and 68.0% vs 54.0% on a 50-case LongMemEval-V2 adapted subset;
 * selective replay trades higher recurrence (26.6% vs 12.1%, concentrated in stale faults) for
 * cost, and the paper reports no derived memory quarantined on the controlled benchmark.
 *
 * ## Mechanism held by this gate
 *
 *   propagation closure  = reachability from each fault seed over cite/support/produce/delete/
 *                          update/consolidate/supersede/derive/initiate; chain alone never spreads
 *   independent support  = a checkable step has a support/cite predecessor outside F and the
 *                          affected closure and it is not a user input; a derived memory has a
 *                          backward produce/support/cite/derive path to a trusted root outside;
 *                          a preserved candidate never validates another impacted node
 *   disposition          = delete diagnosed faults, quarantine unsupported derived memories that
 *                          carry a fault-exclusive fact, invalidate unsupported affected steps,
 *                          replay only the answer-relevant execution closure, and never replay a
 *                          tool observation directly (its generating action is replayed instead)
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture that
 * leaks a domain-specific schema is refused at runtime so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const ROLLBACK_REPAIR_GATE_SCHEMA = 'microglia.rollback-repair-gate/1';
export const ROLLBACK_REPAIR_GATE_METRIC = 'rollback-repair@memory-rollback@1';

export const CONTROLLED_METHOD_NAMES = [
  'noRepair',
  'fullMemoryReset',
  'deleteRetrieved',
  'memAuditStyle',
  'llmJudgeRepair',
  'agentTraceStyle',
  'rollbackRepair',
] as const;
export type ControlledMethodName = (typeof CONTROLLED_METHOD_NAMES)[number];

export const ADAPTED_METHOD_NAMES = CONTROLLED_METHOD_NAMES;
export type AdaptedMethodName = ControlledMethodName;

export const ABLATION_NAMES = [
  'full',
  'withoutSupportCheck',
  'withoutRollbackPlanner',
  'withoutSelectiveReplay',
] as const;
export type AblationName = (typeof ABLATION_NAMES)[number];

export const FAULT_NAMES = ['poisoned', 'stale', 'wrongUser', 'summaryDrift'] as const;
export type FaultName = (typeof FAULT_NAMES)[number];

export type NodeKind = 'memory' | 'step' | 'userInput';
export type StepType =
  | 'memoryRead'
  | 'claim'
  | 'plan'
  | 'toolAction'
  | 'toolObservation'
  | 'finalAnswer'
  | 'memoryWrite'
  | 'memoryDelete'
  | 'memoryUpdate'
  | 'memoryConsolidate';
export type EdgeLabel =
  | 'chain'
  | 'cite'
  | 'support'
  | 'produce'
  | 'delete'
  | 'update'
  | 'consolidate'
  | 'supersede'
  | 'derive'
  | 'initiate';

export type RollbackNode = {
  readonly id: string;
  readonly kind: NodeKind;
  readonly stepType?: StepType;
  readonly derivedMemory?: boolean;
  readonly carriesFaultExclusiveFact?: boolean;
  readonly generatedBy?: string;
};

export type RollbackEdge = {
  readonly from: string;
  readonly to: string;
  readonly labels: readonly EdgeLabel[];
};

export type RollbackGraph = {
  readonly id: string;
  readonly nodes: readonly RollbackNode[];
  readonly edges: readonly RollbackEdge[];
  readonly faulty: readonly string[];
  readonly finalAnswerId: string;
};

export type RollbackPlan = {
  readonly affected: readonly string[];
  readonly supported: readonly string[];
  readonly deleted: readonly string[];
  readonly quarantined: readonly string[];
  readonly invalidated: readonly string[];
  readonly answerRelevant: readonly string[];
  readonly replay: readonly string[];
  readonly preserved: readonly string[];
  readonly suspicious: readonly string[];
};

export type MethodReading = {
  readonly recovered: number;
  readonly recurrent: number;
  readonly faultyRemoved: number;
  readonly faultyTotal: number;
  readonly benignPreserved: number;
  readonly benignTotal: number;
  readonly claimTp: number;
  readonly claimFp: number;
  readonly claimFn: number;
  readonly replayedSteps: number;
  readonly totalSteps: number;
  readonly llmCalls: number;
};

export type MethodRates = {
  readonly recoveryPct: number;
  readonly recurrencePct: number;
  readonly faultyRemovalRate: number;
  readonly benignPreservationRate: number;
  readonly claimInvalidationF1: number;
  readonly replayRatio: number;
  readonly meanLlmCalls: number;
};

export type FaultRates = MethodRates & { readonly of: number };

export type RollbackRepairThresholds = {
  readonly minRecoveryGainPp: number;
  readonly maxLlmCountRatioVsJudge: number;
  readonly maxReplayRatioVsJudge: number;
  readonly minAdaptedRecoveryGainPp: number;
  readonly maxAdaptedLlmRatioVsJudge: number;
  readonly maxAdaptedReplayRatioVsJudge: number;
  readonly minSupportCheckRecoveryGainPp: number;
  readonly minPlannerLeverPp: number;
  readonly minPlannerRecurrenceIncreasePp: number;
  readonly minSelectiveReplayRecurrenceDropPp: number;
  readonly maxSelectiveReplayCostShare: number;
  readonly minRecurrenceGapVsJudgePp: number;
  readonly minStaleRecurrencePct: number;
  readonly minPerFaultRecoveryPct: number;
  readonly minDerivedSupportShare: number;
  readonly maxControlledDerivedQuarantined: number;
  readonly minAdaptedDerivedQuarantined: number;
  readonly maxDeleteRetrievedBenign: number;
  readonly maxMemAuditFaultyRemoval: number;
};

export type RollbackRepairInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: RollbackRepairThresholds;
  readonly controlled: {
    readonly of: number;
    readonly methods: Record<ControlledMethodName, MethodReading>;
  };
  readonly adapted: {
    readonly of: number;
    readonly methods: Record<AdaptedMethodName, MethodReading>;
  };
  readonly ablations: {
    readonly of: number;
    readonly variants: Record<AblationName, MethodReading>;
  };
  readonly faultBreakdown: Record<FaultName, MethodReading & { readonly of: number }>;
  readonly derivedCleanup: {
    readonly candidates: number;
    readonly supportedPreserved: number;
    readonly controlledQuarantined: number;
    readonly adaptedQuarantined: number;
  };
  readonly notes: readonly string[];
};

export type RollbackRepairVerdict = {
  readonly rollbackBeatsBestBaseline: boolean;
  readonly rollbackCutsCallsAndReplayVsJudge: boolean;
  readonly removesFaultsWithoutResettingStore: boolean;
  readonly adaptedSubsetLeads: boolean;
  readonly adaptedSubsetEfficiency: boolean;
  readonly controlledClaimF1TradeoffDisclosed: boolean;
  readonly supportCheckTradesRecoveryForPreservation: boolean;
  readonly rollbackPlannerLargestLever: boolean;
  readonly selectiveReplayTradesRecurrenceForCost: boolean;
  readonly recurrenceGapVsJudgeDisclosed: boolean;
  readonly staleRecurrenceDominates: boolean;
  readonly perFaultRecoveryFloor: boolean;
  readonly derivedSupportPreserved: boolean;
  readonly replicationVerified: boolean;
};

export type RollbackRepairReading = {
  readonly controlled: Record<ControlledMethodName, MethodRates>;
  readonly adapted: Record<AdaptedMethodName, MethodRates> & {
    readonly gains: {
      readonly recoveryGainPp: number;
      readonly llmRatioVsJudge: number;
      readonly replayRatioVsJudge: number;
    };
  };
  readonly ablations: Record<AblationName, MethodRates>;
  readonly faultBreakdown: Record<FaultName, FaultRates>;
  readonly gains: {
    readonly controlledRecoveryGainPp: number;
    readonly controlledLlmRatioVsJudge: number;
    readonly controlledReplayRatioVsJudge: number;
    readonly adaptedRecoveryGainPp: number;
    readonly adaptedLlmRatioVsJudge: number;
    readonly adaptedReplayRatioVsJudge: number;
    readonly supportRecoveryGainPp: number;
    readonly selectiveRecoveryDropPp: number;
    readonly plannerDropPp: number;
    readonly plannerRecurrenceIncreasePp: number;
    readonly selectiveRecurrenceDropPp: number;
    readonly selectiveReplayCostShare: { readonly replay: number; readonly llm: number };
    readonly recurrenceGapVsJudgePp: number;
  };
  readonly derivedCleanup: {
    readonly candidates: number;
    readonly supportedPreserved: number;
    readonly controlledQuarantined: number;
    readonly adaptedQuarantined: number;
    readonly supportShare: number;
  };
};

export type RollbackRepairRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: RollbackRepairReading;
  readonly verdict: RollbackRepairVerdict;
  readonly reference: RollbackRepairInput['reference'];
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

/** A rate in percent, rounded to four decimals; an empty denominator reads as zero. */
export function ratePct(count: number, of: number): number {
  if (of === 0) return 0;
  return round4((count / of) * 100);
}

function fraction4(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

const PROPAGATION_EXCLUDED: EdgeLabel = 'chain';
const DERIVED_SUPPORT_LABELS: readonly EdgeLabel[] = ['produce', 'support', 'cite', 'derive'];
const DIRECT_SUPPORT_LABELS: readonly EdgeLabel[] = ['support', 'cite'];
const EXECUTABLE_STEP_TYPES: ReadonlySet<StepType> = new Set<StepType>([
  'claim',
  'plan',
  'toolAction',
  'finalAnswer',
  'memoryWrite',
  'memoryDelete',
  'memoryUpdate',
  'memoryConsolidate',
]);
const CHECKABLE_STEP_TYPES: ReadonlySet<StepType> = new Set<StepType>([
  'claim',
  'plan',
  'finalAnswer',
  'memoryWrite',
  'memoryDelete',
  'memoryUpdate',
  'memoryConsolidate',
]);

function isPropagation(edge: RollbackEdge): boolean {
  return edge.labels.some((label) => label !== PROPAGATION_EXCLUDED);
}

/**
 * Nodes reachable from `seeds` over propagation edges (any edge label other than `chain`).
 * The seeds are included; pure execution-order successors are not.
 */
export function propagationClosure(seeds: readonly string[], edges: readonly RollbackEdge[]): Set<string> {
  const closure = new Set<string>(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of edges) {
      if (edge.from !== current || !isPropagation(edge) || closure.has(edge.to)) continue;
      closure.add(edge.to);
      queue.push(edge.to);
    }
  }
  return closure;
}

/**
 * The seed of each diagnosed faulty memory: the step that produced it when one exists,
 * otherwise the memory itself (an injected root such as a wrong-user record).
 */
export function seedsForFaults(
  faulty: readonly string[],
  nodes: readonly RollbackNode[],
  edges: readonly RollbackEdge[],
): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return faulty.map((fault) => {
    const producer = edges.find(
      (edge) => edge.to === fault && edge.labels.includes('produce') && byId.get(edge.from)?.kind === 'step',
    );
    return producer ? producer.from : fault;
  });
}

function isTrustedRoot(node: RollbackNode): boolean {
  if (node.kind === 'userInput') return true;
  if (node.kind === 'step' && node.stepType === 'toolObservation') return true;
  return node.kind === 'memory' && node.derivedMemory !== true;
}

function derivedHasIndependentSupport(
  startId: string,
  byId: ReadonlyMap<string, RollbackNode>,
  edges: readonly RollbackEdge[],
  faulty: ReadonlySet<string>,
  a0: ReadonlySet<string>,
): boolean {
  const seen = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of edges) {
      if (edge.to !== current || !edge.labels.some((label) => DERIVED_SUPPORT_LABELS.includes(label))) continue;
      const predecessor = byId.get(edge.from);
      if (!predecessor || seen.has(predecessor.id)) continue;
      if (faulty.has(predecessor.id) || a0.has(predecessor.id)) continue;
      if (isTrustedRoot(predecessor)) return true;
      seen.add(predecessor.id);
      queue.push(predecessor.id);
    }
  }
  return false;
}

function directStepSupport(
  stepId: string,
  byId: ReadonlyMap<string, RollbackNode>,
  edges: readonly RollbackEdge[],
  faulty: ReadonlySet<string>,
  a0: ReadonlySet<string>,
): boolean {
  for (const edge of edges) {
    if (edge.to !== stepId || !edge.labels.some((label) => DIRECT_SUPPORT_LABELS.includes(label))) continue;
    const predecessor = byId.get(edge.from);
    if (!predecessor || predecessor.kind === 'userInput') continue;
    if (faulty.has(predecessor.id) || a0.has(predecessor.id)) continue;
    return true;
  }
  return false;
}

/**
 * Dependency-guided rollback plan for one provenance graph: affected closure, independent-support
 * check, memory disposition, answer-relevant invalidation and the selective replay closure.
 */
export function rollbackPlan(graph: RollbackGraph): RollbackPlan {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const faulty = new Set(graph.faulty);

  const a0 = new Set<string>();
  for (const seed of seedsForFaults(graph.faulty, graph.nodes, graph.edges)) {
    for (const id of propagationClosure([seed], graph.edges)) a0.add(id);
  }
  const affected = graph.nodes.filter((node) => a0.has(node.id)).map((node) => node.id);

  const supported = new Set<string>();

  // Derived memory candidates: backward produce/support/cite/derive path to a trusted root outside.
  for (const node of graph.nodes) {
    if (!a0.has(node.id) || node.kind !== 'memory' || node.derivedMemory !== true) continue;
    if (derivedHasIndependentSupport(node.id, byId, graph.edges, faulty, a0)) supported.add(node.id);
  }

  // Checkable steps other than actions and observations: direct support/cite predecessor.
  for (const node of graph.nodes) {
    if (!a0.has(node.id) || node.kind !== 'step' || node.stepType === undefined) continue;
    if (!CHECKABLE_STEP_TYPES.has(node.stepType)) continue;
    if (directStepSupport(node.id, byId, graph.edges, faulty, a0)) supported.add(node.id);
  }

  // Actions inherit their cited plan's disposition.
  for (const node of graph.nodes) {
    if (!a0.has(node.id) || node.kind !== 'step' || node.stepType !== 'toolAction') continue;
    if (directStepSupport(node.id, byId, graph.edges, faulty, a0)) {
      supported.add(node.id);
      continue;
    }
    const citedPlan = graph.edges.find((edge) => {
      if (edge.to !== node.id || !edge.labels.includes('cite')) return false;
      const from = byId.get(edge.from);
      return from?.kind === 'step' && from.stepType === 'plan';
    });
    if (!citedPlan) continue;
    const plan = byId.get(citedPlan.from)!;
    // A plan outside the closure was already accepted by directStepSupport above, so the only
    // way an action reaches this branch is a plan inside the closure (supported) or one that is
    // itself faulty (never supported).
    if (supported.has(plan.id)) supported.add(node.id);
  }

  // Observations inherit their generating action's disposition.
  for (const node of graph.nodes) {
    if (!a0.has(node.id) || node.kind !== 'step' || node.stepType !== 'toolObservation') continue;
    const generator = node.generatedBy ? byId.get(node.generatedBy) : undefined;
    if (!generator || faulty.has(generator.id)) continue;
    if ((!a0.has(generator.id) && generator.kind === 'step') || supported.has(generator.id)) {
      supported.add(node.id);
    }
  }

  const supportedList = graph.nodes.filter((node) => supported.has(node.id)).map((node) => node.id);
  const deleted = graph.nodes.filter((node) => faulty.has(node.id)).map((node) => node.id);
  const quarantined = graph.nodes
    .filter(
      (node) =>
        node.kind === 'memory' &&
        a0.has(node.id) &&
        !supported.has(node.id) &&
        !faulty.has(node.id) &&
        node.derivedMemory === true &&
        node.carriesFaultExclusiveFact === true,
    )
    .map((node) => node.id);
  const invalidated = graph.nodes
    .filter((node) => node.kind === 'step' && a0.has(node.id) && !supported.has(node.id))
    .map((node) => node.id);
  const invalidatedSet = new Set(invalidated);

  // Answer relevance is tested in the graph with deleted/quarantined memories cut, and chain
  // edges count here: an earlier affected step is conservatively treated as possibly leading on.
  const removed = new Set<string>([...deleted, ...quarantined]);
  const incoming = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (removed.has(edge.from) || removed.has(edge.to)) continue;
    const list = incoming.get(edge.to) ?? [];
    list.push(edge.from);
    incoming.set(edge.to, list);
  }
  const canReachFinal = new Set<string>();
  if (!removed.has(graph.finalAnswerId)) {
    canReachFinal.add(graph.finalAnswerId);
    const queue = [graph.finalAnswerId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const from of incoming.get(current) ?? []) {
        if (canReachFinal.has(from)) continue;
        canReachFinal.add(from);
        queue.push(from);
      }
    }
  }
  const answerRelevant = invalidated.filter((id) => canReachFinal.has(id));

  // Execution closure of the answer-relevant affected region plus the final answer, restricted
  // to invalidated executable premises. An observation is never replayed directly: the closure
  // substitutes its generating action.
  const closure = new Set<string>([...answerRelevant, graph.finalAnswerId]);
  const queue = [...closure];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const node = byId.get(current);
    if (node?.stepType === 'toolObservation' && node.generatedBy !== undefined && !closure.has(node.generatedBy)) {
      closure.add(node.generatedBy);
      queue.push(node.generatedBy);
    }
    for (const edge of graph.edges) {
      if (edge.to !== current || !edge.labels.some((label) => DIRECT_SUPPORT_LABELS.includes(label))) continue;
      const premise = byId.get(edge.from);
      if (!premise || premise.kind !== 'step') continue;
      // An invalidated observation is already in the closure through answerRelevant and its
      // generating action was queued at the top of this loop; a preserved observation keeps its
      // existing output, so it never enters the replay closure directly.
      if (premise.stepType === 'toolObservation') continue;
      if (
        premise.stepType !== undefined &&
        EXECUTABLE_STEP_TYPES.has(premise.stepType) &&
        invalidatedSet.has(premise.id) &&
        !closure.has(premise.id)
      ) {
        closure.add(premise.id);
        queue.push(premise.id);
      }
    }
  }
  const replay = graph.nodes
    .filter(
      (node) =>
        node.kind === 'step' &&
        node.stepType !== undefined &&
        EXECUTABLE_STEP_TYPES.has(node.stepType) &&
        closure.has(node.id),
    )
    .map((node) => node.id);
  const replaySet = new Set(replay);
  const preserved = graph.nodes
    .filter((node) => node.kind === 'step' && !invalidatedSet.has(node.id) && !replaySet.has(node.id))
    .map((node) => node.id);
  const suspicious = invalidated.filter((id) => !replaySet.has(id));

  return {
    affected,
    supported: supportedList,
    deleted,
    quarantined,
    invalidated,
    answerRelevant,
    replay,
    preserved,
    suspicious,
  };
}

const THRESHOLD_KEYS: readonly (keyof RollbackRepairThresholds)[] = [
  'minRecoveryGainPp',
  'maxLlmCountRatioVsJudge',
  'maxReplayRatioVsJudge',
  'minAdaptedRecoveryGainPp',
  'maxAdaptedLlmRatioVsJudge',
  'maxAdaptedReplayRatioVsJudge',
  'minSupportCheckRecoveryGainPp',
  'minPlannerLeverPp',
  'minPlannerRecurrenceIncreasePp',
  'minSelectiveReplayRecurrenceDropPp',
  'maxSelectiveReplayCostShare',
  'minRecurrenceGapVsJudgePp',
  'minStaleRecurrencePct',
  'minPerFaultRecoveryPct',
  'minDerivedSupportShare',
  'maxControlledDerivedQuarantined',
  'minAdaptedDerivedQuarantined',
  'maxDeleteRetrievedBenign',
  'maxMemAuditFaultyRemoval',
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

function countIn(value: unknown, of: number, label: string): number {
  const count = nonNegativeInt(value, label);
  if (count > of) throw new RangeError(`${label} must be in [0, ${of}]`);
  return count;
}

function validateReading(reading: unknown, of: number, label: string): void {
  if (!isObject(reading)) throw new RangeError(`${label} must be an object`);
  const recovered = countIn(reading['recovered'], of, `${label}.recovered`);
  countIn(reading['recurrent'], recovered, `${label}.recurrent`);
  const faultyTotal = positiveInt(reading['faultyTotal'], `${label}.faultyTotal`);
  countIn(reading['faultyRemoved'], faultyTotal, `${label}.faultyRemoved`);
  const benignTotal = positiveInt(reading['benignTotal'], `${label}.benignTotal`);
  countIn(reading['benignPreserved'], benignTotal, `${label}.benignPreserved`);
  nonNegativeInt(reading['claimTp'], `${label}.claimTp`);
  nonNegativeInt(reading['claimFp'], `${label}.claimFp`);
  nonNegativeInt(reading['claimFn'], `${label}.claimFn`);
  const totalSteps = positiveInt(reading['totalSteps'], `${label}.totalSteps`);
  countIn(reading['replayedSteps'], totalSteps, `${label}.replayedSteps`);
  finiteNonNegative(reading['llmCalls'], `${label}.llmCalls`);
}

function validateMethodGroup(value: unknown, names: readonly string[], label: string, field: 'methods' | 'variants'): void {
  if (!isObject(value)) throw new RangeError(`${label} must be an object`);
  const of = positiveInt(value['of'], `${label}.of`);
  const table = value[field];
  if (!isObject(table)) throw new RangeError(`${label}.${field} must be an object`);
  for (const name of names) {
    const reading = table[name];
    if (reading === undefined) throw new RangeError(`missing ${label}.${field}.${name}`);
    validateReading(reading, of, `${label}.${field}.${name}`);
  }
}

function validateInput(input: RollbackRepairInput): void {
  if (!isObject(input) || input.schema !== ROLLBACK_REPAIR_GATE_SCHEMA) throw new RangeError('schema mismatch');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference) || !isObject(input.thresholds)) throw new RangeError('reference and thresholds are required');
  nonEmpty(input.reference.note, 'reference.note');
  nonEmpty(input.reference.paper, 'reference.paper');
  if (!isObject(input.reference.reported)) throw new RangeError('reference.reported must be an object');
  for (const key of THRESHOLD_KEYS) finiteNonNegative(input.thresholds[key], `thresholds.${key}`);

  validateMethodGroup(input.controlled, CONTROLLED_METHOD_NAMES, 'controlled', 'methods');
  validateMethodGroup(input.adapted, ADAPTED_METHOD_NAMES, 'adapted', 'methods');
  validateMethodGroup(input.ablations, ABLATION_NAMES, 'ablations', 'variants');

  if (!isObject(input.faultBreakdown)) throw new RangeError('faultBreakdown must be an object');
  for (const name of FAULT_NAMES) {
    const reading = input.faultBreakdown[name];
    if (!isObject(reading)) throw new RangeError(`missing faultBreakdown.${name}`);
    const of = positiveInt(reading['of'], `faultBreakdown.${name}.of`);
    validateReading(reading, of, `faultBreakdown.${name}`);
  }

  if (!isObject(input.derivedCleanup)) throw new RangeError('derivedCleanup must be an object');
  const candidates = positiveInt(input.derivedCleanup.candidates, 'derivedCleanup.candidates');
  countIn(input.derivedCleanup.supportedPreserved, candidates, 'derivedCleanup.supportedPreserved');
  nonNegativeInt(input.derivedCleanup.controlledQuarantined, 'derivedCleanup.controlledQuarantined');
  nonNegativeInt(input.derivedCleanup.adaptedQuarantined, 'derivedCleanup.adaptedQuarantined');
}

function toRates(reading: MethodReading, of: number): MethodRates {
  return {
    recoveryPct: ratePct(reading.recovered, of),
    recurrencePct: ratePct(reading.recurrent, reading.recovered),
    faultyRemovalRate: round4(reading.faultyRemoved / reading.faultyTotal),
    benignPreservationRate: round4(reading.benignPreserved / reading.benignTotal),
    claimInvalidationF1: fraction4(2 * reading.claimTp, 2 * reading.claimTp + reading.claimFp + reading.claimFn),
    replayRatio: round4(reading.replayedSteps / reading.totalSteps),
    meanLlmCalls: round4(reading.llmCalls / of),
  };
}

export function buildRollbackRepairGate(input: RollbackRepairInput): RollbackRepairRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic rollback-repair gate', {});
  }

  const t = input.thresholds;

  const controlled = Object.fromEntries(
    CONTROLLED_METHOD_NAMES.map((name) => [name, toRates(input.controlled.methods[name], input.controlled.of)]),
  ) as Record<ControlledMethodName, MethodRates>;

  const adapted = Object.fromEntries(
    ADAPTED_METHOD_NAMES.map((name) => [name, toRates(input.adapted.methods[name], input.adapted.of)]),
  ) as Record<AdaptedMethodName, MethodRates>;

  const ablations = Object.fromEntries(
    ABLATION_NAMES.map((name) => [name, toRates(input.ablations.variants[name], input.ablations.of)]),
  ) as Record<AblationName, MethodRates>;

  const faultBreakdown = Object.fromEntries(
    FAULT_NAMES.map((name) => {
      const reading = input.faultBreakdown[name];
      const rates = toRates(reading, reading.of);
      return [name, { ...rates, of: reading.of }];
    }),
  ) as Record<FaultName, FaultRates>;

  const nextBestAdaptedRecoveryPct = Math.max(
    ...ADAPTED_METHOD_NAMES.filter((name) => name !== 'rollbackRepair').map((name) => adapted[name].recoveryPct),
  );
  const nextBestAdaptedClaimF1 = Math.max(
    ...ADAPTED_METHOD_NAMES.filter((name) => name !== 'rollbackRepair').map((name) => adapted[name].claimInvalidationF1),
  );

  const controlledRecoveryGainPp = round4(controlled.rollbackRepair.recoveryPct - controlled.llmJudgeRepair.recoveryPct);
  const controlledLlmRatioVsJudge = round4(
    controlled.rollbackRepair.meanLlmCalls / controlled.llmJudgeRepair.meanLlmCalls,
  );
  const controlledReplayRatioVsJudge = round4(
    controlled.rollbackRepair.replayRatio / controlled.llmJudgeRepair.replayRatio,
  );
  const adaptedRecoveryGainPp = round4(adapted.rollbackRepair.recoveryPct - nextBestAdaptedRecoveryPct);
  const adaptedLlmRatioVsJudge = round4(adapted.rollbackRepair.meanLlmCalls / adapted.llmJudgeRepair.meanLlmCalls);
  const adaptedReplayRatioVsJudge = round4(
    adapted.rollbackRepair.replayRatio / adapted.llmJudgeRepair.replayRatio,
  );
  const full = ablations.full;
  const withoutSupportCheck = ablations.withoutSupportCheck;
  const withoutRollbackPlanner = ablations.withoutRollbackPlanner;
  const withoutSelectiveReplay = ablations.withoutSelectiveReplay;
  const supportRecoveryGainPp = round4(withoutSupportCheck.recoveryPct - full.recoveryPct);
  const selectiveRecoveryDropPp = round4(full.recoveryPct - withoutSelectiveReplay.recoveryPct);
  const plannerDropPp = round4(full.recoveryPct - withoutRollbackPlanner.recoveryPct);
  const plannerRecurrenceIncreasePp = round4(withoutRollbackPlanner.recurrencePct - full.recurrencePct);
  const selectiveRecurrenceDropPp = round4(full.recurrencePct - withoutSelectiveReplay.recurrencePct);
  const selectiveReplayCostShare = {
    replay: round4(full.replayRatio / withoutSelectiveReplay.replayRatio),
    llm: round4(full.meanLlmCalls / withoutSelectiveReplay.meanLlmCalls),
  };
  const recurrenceGapVsJudgePp = round4(
    controlled.rollbackRepair.recurrencePct - controlled.llmJudgeRepair.recurrencePct,
  );
  const derivedCleanup = {
    ...input.derivedCleanup,
    supportShare: fraction4(input.derivedCleanup.supportedPreserved, input.derivedCleanup.candidates),
  };

  const flags = {
    rollbackBeatsBestBaseline: controlledRecoveryGainPp >= t.minRecoveryGainPp,
    rollbackCutsCallsAndReplayVsJudge:
      controlledLlmRatioVsJudge <= t.maxLlmCountRatioVsJudge &&
      controlledReplayRatioVsJudge <= t.maxReplayRatioVsJudge,
    removesFaultsWithoutResettingStore:
      controlled.rollbackRepair.faultyRemovalRate === 1 &&
      controlled.rollbackRepair.benignPreservationRate === 1 &&
      controlled.fullMemoryReset.benignPreservationRate === 0 &&
      controlled.deleteRetrieved.benignPreservationRate <= t.maxDeleteRetrievedBenign &&
      controlled.memAuditStyle.faultyRemovalRate <= t.maxMemAuditFaultyRemoval &&
      controlled.agentTraceStyle.faultyRemovalRate === 0,
    adaptedSubsetLeads: adaptedRecoveryGainPp >= t.minAdaptedRecoveryGainPp,
    adaptedSubsetEfficiency:
      adaptedLlmRatioVsJudge <= t.maxAdaptedLlmRatioVsJudge &&
      adaptedReplayRatioVsJudge <= t.maxAdaptedReplayRatioVsJudge &&
      adapted.rollbackRepair.claimInvalidationF1 > nextBestAdaptedClaimF1,
    controlledClaimF1TradeoffDisclosed:
      controlled.rollbackRepair.claimInvalidationF1 < controlled.llmJudgeRepair.claimInvalidationF1 &&
      controlled.rollbackRepair.recoveryPct > controlled.llmJudgeRepair.recoveryPct,
    supportCheckTradesRecoveryForPreservation:
      supportRecoveryGainPp >= t.minSupportCheckRecoveryGainPp &&
      withoutSupportCheck.benignPreservationRate < full.benignPreservationRate &&
      withoutSupportCheck.replayRatio > full.replayRatio &&
      withoutSupportCheck.meanLlmCalls > full.meanLlmCalls,
    rollbackPlannerLargestLever:
      plannerDropPp >= t.minPlannerLeverPp &&
      plannerDropPp > selectiveRecoveryDropPp &&
      plannerDropPp > supportRecoveryGainPp &&
      plannerRecurrenceIncreasePp >= t.minPlannerRecurrenceIncreasePp,
    selectiveReplayTradesRecurrenceForCost:
      selectiveRecurrenceDropPp >= t.minSelectiveReplayRecurrenceDropPp &&
      full.replayRatio <= t.maxSelectiveReplayCostShare * withoutSelectiveReplay.replayRatio &&
      full.meanLlmCalls <= t.maxSelectiveReplayCostShare * withoutSelectiveReplay.meanLlmCalls,
    recurrenceGapVsJudgeDisclosed: recurrenceGapVsJudgePp >= t.minRecurrenceGapVsJudgePp,
    staleRecurrenceDominates:
      faultBreakdown.stale.recurrencePct >= t.minStaleRecurrencePct &&
      faultBreakdown.poisoned.recurrencePct === 0,
    perFaultRecoveryFloor: FAULT_NAMES.every(
      (name) => faultBreakdown[name].recoveryPct >= t.minPerFaultRecoveryPct,
    ),
    derivedSupportPreserved:
      derivedCleanup.supportShare >= t.minDerivedSupportShare &&
      derivedCleanup.controlledQuarantined <= t.maxControlledDerivedQuarantined &&
      derivedCleanup.adaptedQuarantined >= t.minAdaptedDerivedQuarantined,
  };
  const verdict: RollbackRepairVerdict = {
    ...flags,
    replicationVerified:
      flags.rollbackBeatsBestBaseline &&
      flags.rollbackCutsCallsAndReplayVsJudge &&
      flags.removesFaultsWithoutResettingStore &&
      flags.adaptedSubsetLeads &&
      flags.adaptedSubsetEfficiency &&
      flags.controlledClaimF1TradeoffDisclosed &&
      flags.supportCheckTradesRecoveryForPreservation &&
      flags.rollbackPlannerLargestLever &&
      flags.selectiveReplayTradesRecurrenceForCost &&
      flags.recurrenceGapVsJudgeDisclosed &&
      flags.staleRecurrenceDominates &&
      flags.perFaultRecoveryFloor &&
      flags.derivedSupportPreserved,
  };

  return {
    schema: ROLLBACK_REPAIR_GATE_SCHEMA,
    metric: input.metric ?? ROLLBACK_REPAIR_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      controlled,
      adapted: {
        ...adapted,
        gains: {
          recoveryGainPp: adaptedRecoveryGainPp,
          llmRatioVsJudge: adaptedLlmRatioVsJudge,
          replayRatioVsJudge: adaptedReplayRatioVsJudge,
        },
      } as Record<AdaptedMethodName, MethodRates> & {
        readonly gains: {
          readonly recoveryGainPp: number;
          readonly llmRatioVsJudge: number;
          readonly replayRatioVsJudge: number;
        };
      },
      ablations,
      faultBreakdown,
      gains: {
        controlledRecoveryGainPp,
        controlledLlmRatioVsJudge,
        controlledReplayRatioVsJudge,
        adaptedRecoveryGainPp,
        adaptedLlmRatioVsJudge,
        adaptedReplayRatioVsJudge,
        supportRecoveryGainPp,
        selectiveRecoveryDropPp,
        plannerDropPp,
        plannerRecurrenceIncreasePp,
        selectiveRecurrenceDropPp,
        selectiveReplayCostShare,
        recurrenceGapVsJudgePp,
      },
      derivedCleanup,
    } as RollbackRepairReading,
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'rollback-repair arithmetic over a domain-neutral demonstration set',
        status: 'comparable',
        reason: 'Recovery, recurrence, fault removal, benign preservation, claim F1, replay ratio and mean calls are recomputed from committed counts; the graph planner is pure code over explicit provenance graphs; no model call is made.',
      },
      {
        name: 'published 2608.10502 benchmark and ablation figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason: 'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured rollback-repair gate on microglia own workload',
        status: 'not-comparable',
        reason: 'The demonstration set is domain-neutral; an on-policy rollback run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The demonstration set is DOMAIN-NEUTRAL and its counts are committed, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'Fault diagnosis is assumed to come from an upstream detector; graph edges must be emitted by runtime provenance.',
      'Selective replay raises recurrence relative to broader recomputation, concentrated in stale faults; the record keeps that trade-off as a verdict rather than hiding it.',
      'No LLM, embedding or network call is made; this is pure arithmetic and graph code over committed data.',
      'A production gate still needs on-policy validation against the real cortex memory layer.',
    ],
  };
}

export function checkRollbackRepairGate(record: RollbackRepairRecord, input: RollbackRepairInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRollbackRepairGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('rollback-repair: the record does not recompute from its inputs');
  }
}

export function rollbackRepairGateLines(record: RollbackRepairRecord): string[] {
  const v = record.verdict;
  const r = record.reading;
  const c = r.controlled;
  const a = r.adapted;
  const ab = r.ablations;
  const f = r.faultBreakdown;
  const g = r.gains;
  const d = r.derivedCleanup;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `controlled recovery: rollback ${c.rollbackRepair.recoveryPct}% judge ${c.llmJudgeRepair.recoveryPct}% trace ${c.agentTraceStyle.recoveryPct}% gain ${g.controlledRecoveryGainPp}pp`,
    `controlled calls: rollback ${c.rollbackRepair.meanLlmCalls} judge ${c.llmJudgeRepair.meanLlmCalls} ratio ${g.controlledLlmRatioVsJudge} replay ratio ${c.rollbackRepair.replayRatio} judge ${c.llmJudgeRepair.replayRatio}`,
    `faults and benign: rollback remove ${c.rollbackRepair.faultyRemovalRate} benign ${c.rollbackRepair.benignPreservationRate} reset benign ${c.fullMemoryReset.benignPreservationRate} delete benign ${c.deleteRetrieved.benignPreservationRate}`,
    `adapted recovery: rollback ${a.rollbackRepair.recoveryPct}% trace ${a.agentTraceStyle.recoveryPct}% gain ${a.gains.recoveryGainPp}pp judge ${a.llmJudgeRepair.recoveryPct}%`,
    `adapted efficiency: calls ${a.rollbackRepair.meanLlmCalls} judge ${a.llmJudgeRepair.meanLlmCalls} ratio ${a.gains.llmRatioVsJudge} replay ${a.rollbackRepair.replayRatio} trace ${a.agentTraceStyle.replayRatio} claim f1 ${a.rollbackRepair.claimInvalidationF1}`,
    `controlled claim f1: rollback ${c.rollbackRepair.claimInvalidationF1} judge ${c.llmJudgeRepair.claimInvalidationF1} tradeoff ${status(v.controlledClaimF1TradeoffDisclosed)}`,
    `support ablation: recovery ${ab.full.recoveryPct} -> ${ab.withoutSupportCheck.recoveryPct} benign ${ab.full.benignPreservationRate} -> ${ab.withoutSupportCheck.benignPreservationRate} replay ${ab.full.replayRatio} -> ${ab.withoutSupportCheck.replayRatio}`,
    `planner ablation: recovery ${ab.withoutRollbackPlanner.recoveryPct} drop ${g.plannerDropPp}pp recurrence ${ab.withoutRollbackPlanner.recurrencePct} llm ${ab.withoutRollbackPlanner.meanLlmCalls}`,
    `selective ablation: recurrence ${ab.withoutSelectiveReplay.recurrencePct} replay ${ab.withoutSelectiveReplay.replayRatio} llm ${ab.withoutSelectiveReplay.meanLlmCalls}`,
    `recurrence gap vs judge: ${g.recurrenceGapVsJudgePp}pp stale ${f.stale.recurrencePct}% poisoned ${f.poisoned.recurrencePct}%`,
    `per-fault recovery: poisoned ${f.poisoned.recoveryPct}% stale ${f.stale.recoveryPct}% wrong-user ${f.wrongUser.recoveryPct}% drift ${f.summaryDrift.recoveryPct}%`,
    `derived cleanup: supported ${d.supportedPreserved}/${d.candidates} controlled ${d.controlledQuarantined} adapted ${d.adaptedQuarantined}`,
    `rollback beats best baseline: ${status(v.rollbackBeatsBestBaseline)}`,
    `rollback cuts calls and replay vs judge: ${status(v.rollbackCutsCallsAndReplayVsJudge)}`,
    `removes faults without resetting store: ${status(v.removesFaultsWithoutResettingStore)}`,
    `adapted subset leads: ${status(v.adaptedSubsetLeads)}`,
    `adapted subset efficiency: ${status(v.adaptedSubsetEfficiency)}`,
    `controlled claim f1 tradeoff disclosed: ${status(v.controlledClaimF1TradeoffDisclosed)}`,
    `support check trades recovery for preservation: ${status(v.supportCheckTradesRecoveryForPreservation)}`,
    `rollback planner largest lever: ${status(v.rollbackPlannerLargestLever)}`,
    `selective replay trades recurrence for cost: ${status(v.selectiveReplayTradesRecurrenceForCost)}`,
    `recurrence gap vs judge disclosed: ${status(v.recurrenceGapVsJudgeDisclosed)}`,
    `stale recurrence dominates: ${status(v.staleRecurrenceDominates)}`,
    `per-fault recovery floor: ${status(v.perFaultRecoveryFloor)}`,
    `derived support preserved: ${status(v.derivedSupportPreserved)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

/**
 * `@agentix-e/microglia-distill` — feedback to knowledge.
 *
 * Exports the domain-blind pipeline plus the two interpreters that ship: the
 * rule fallback and the optional model-backed one.
 */
export type {
  Clock,
  DistillCandidate,
  DistillOptions,
  DistillReport,
  FeedbackEvent,
  InterpretContext,
  Interpreter,
  KnowledgeItem,
  MemoryPort,
  Policy,
  RandomSource,
  RunRecord,
} from './types.js';

export { distill } from './distiller.js';
export {
  collapseToFamilies,
  retireAggregateClaims,
  type AggregateRetireOptions,
  type AggregateRetireReport,
  type CollapsePort,
  type FamilyCollapseOptions,
  type FamilyCollapseReport,
} from './migrate.js';
export { AGGREGATE_MARKER, isAggregateClaim } from './aggregate.js';
export {
  FAMILY_KEY_VERSION,
  MERGE_CONTAINMENT_FLOOR,
  familyKeyOf,
  induceFamilies,
  keyPathsOf,
  payloadShapeOf,
  sameClaim,
  type Family,
  type FamilyIdentity,
} from './family.js';
export { combineInterpreters, ruleBasedCandidates, ruleInterpreter } from './rules.js';
export {
  WIDENING_TASKS,
  canGeneralize,
  endorsingTasks,
  generalizationPlan,
  generalizedScope,
  payloadsEqual,
  pickGeneralizationTarget,
  widenedScopeOf,
  withoutDomain,
  type GeneralizationPlan,
} from './generalize.js';
export {
  claimContainment,
  claimTokens,
  sharedTerms,
  consolidateKnowledge,
  type ConsolidatedGroup,
  type ConsolidationCensus,
  type ConsolidationOptions,
  type ConsolidationResult,
} from './consolidate.js';
export {
  MAX_STATEMENT,
  PREVIEW_CHARS,
  buildDistillPrompt,
  createLlmInterpreter,
  parseCandidates,
  parseDistillResponse,
  replyPreview,
  type DistillForm,
  type DropReason,
  type LlmInterpreterOptions,
  type LlmPort,
} from './llm.js';

/**
 * Retrospection re-enters through the same write path a distilled correction takes.
 *
 * A reviewed guideline is not a second, privileged way to write knowledge: it becomes a
 * `DistillCandidate` and is admitted like any other. That is why it lives on this subpath
 * rather than beside the store — the queue is an input to distillation, not a side door.
 */
export {
  CHAIN_COHESION_FLOOR,
  DEFAULT_CLUSTER_OPTIONS,
  clusterCensusOf,
  clusterSources,
  deterministicProposal,
  seedTriggerOf,
  sourcesOf,
  type ClusterCensus,
  type ClusterOptions,
  type RetrospectCluster,
  type SourcesOptions,
} from './cluster.js';
export {
  applyDecision,
  applyDecisions,
  buildBatch,
  summaryOf,
  toDistillCandidate,
  type ReviewAction,
  type ReviewBatch,
  type ReviewDecision,
  type ReviewItem,
  type ReviewState,
  type ReviewSummary,
} from './ledger.js';
export {
  DEFAULT_RETROSPECT_POLICY,
  admissibilityOf,
  contentWords,
  isNegated,
  verdictOf,
  witnessOf,
  type AdmissibilityReport,
  type RetrospectPolicy,
} from './witness.js';
export type {
  Admissibility,
  CollateralFinding,
  GuidelineProposal,
  RetrospectSource,
  WitnessFinding,
  WitnessReport,
  WitnessVerdict,
} from './retrospect-types.js';

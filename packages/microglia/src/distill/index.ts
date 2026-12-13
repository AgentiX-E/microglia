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
export * from '../retrospect/index.js';

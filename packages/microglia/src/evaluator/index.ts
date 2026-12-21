/**
 * `@agentix-e/microglia/evaluator` — host-facing evaluator programs, scoring, and preference mining.
 *
 * A product subpath, not part of the benchmark instrument: the layer speaks only about tasks,
 * fields, observations, preference pairs, evaluator programs and digests. It has no dependency on
 * `/eval`, on storage, or on any model provider — proposal loops and persistence arrive as injected
 * ports in a later layer, so this entry stays pure data in and pure data out.
 */
export {
  scoreEvaluatorProgram,
  compareCandidates,
  type CandidateObservation,
  type Comparison,
  type FieldObservation,
  type ObservationValue,
  type RuleScore,
  type ScoreBreakdown,
  type ScoreResult,
} from './score.js';

export {
  EVALUATOR_MINING_SCHEMA,
  groupVotes,
  scoreSignals,
  selectHardPairs,
  type GroupTally,
  type GroupVote,
  type MiningOptions,
  type MiningReport,
  type MiningSelection,
  type PreferenceSignal,
  type SignalScore,
  type SignalVerdict,
} from './mining.js';


export {
  applyDeclaredEdit,
  checkImplementation,
  checkEffectiveness,
  judgePair,
  pairMoves,
  splitPairs,
  splitOverlap,
  splitDigestOf,
  validateCandidate,
  type EffectivenessInput,
  type PairMoves,
  type PairVerdict,
  type SliceSpec,
  type ValidationInput,
} from './verify.js';

export {
  EVOLUTION_STATE_SCHEMA,
  DIRECTION_ORDER,
  EvaluatorEvolver,
  evolutionEvidence,
  type DirectionKind,
  type DirectionRecord,
  type EvolutionBudget,
  type EvolutionReport,
  type EvolutionState,
  type EvolutionVersion,
  type EvaluatorProposer,
  type EvolverConfig,
  type EvolverInit,
  type LessonRecord,
  type ProposalOutcome,
  type ProposerInput,
  type SplitTables,
  type TableRow,
} from './evolve.js';

export {
  buildProposalPrompt,
  parseProposalReply,
  createProviderProposer,
  type ParseResult,
  type ProposalModelProvider,
  type ProposalModelRequest,
  type ProposalModelResponse,
  type ProviderProposerOptions,
} from './propose.js';

export {
  evaluatorGateList,
} from './gates.js';

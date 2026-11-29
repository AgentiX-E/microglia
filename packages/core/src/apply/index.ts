/**
 * `@agentix-e/microglia-apply` — what reaches the prompt.
 *
 * Kept separate from memory because retrieval policy and rendering policy fail
 * differently: one is about which evidence is relevant, the other about what a
 * model can safely be shown.
 */
export {
  CLOSE_TAG,
  OPEN_TAG,
  appliedIds,
  emptyPack,
  encodeItemLine,
  makePack,
  maxStatementChars,
  packFingerprint,
  renderPack,
  type NoteMode,
  type RenderableItem,
  type RenderOptions,
  type RenderedPack,
  type StatementShape,
} from './render.js';

export { buildPack, type BuildPackOptions } from './pack.js';

export {
  abstractionLifecycle,
  LIFECYCLE_DISPOSITIONS,
  LIFECYCLE_REASONS,
  type AbstractionLifecycleDecision,
  type AbstractionLifecycleInput,
  type AbstractionLifecycleOptions,
  type LifecycleDisposition,
  type LifecycleReason,
} from './abstraction-lifecycle.js';

export {
  classifyCompetitionDomain,
  DOMAIN_ARTIFACTS,
  DOMAIN_REASONS,
  DOMAIN_UNITS,
  DOMAIN_VERDICTS,
  HOST_ARTIFACTS,
  type DomainArtifact,
  type DomainCandidate,
  type DomainClassification,
  type DomainReason,
  type DomainUnit,
  type DomainVerdict,
  type HostArtifact,
} from './competition-domain.js';

export {
  REVISION_INTENTS,
  REVISION_REASONS,
  REVISION_VERDICTS,
  revisionIntegrity,
  SITE_KINDS,
  SITE_STATES,
  type RevisionInput,
  type RevisionIntegrity,
  type RevisionIntent,
  type RevisionReason,
  type RevisionSite,
  type RevisionVerdict,
  type SiteKind,
  type SiteState,
} from './revision-integrity.js';

export {
  EVIDENCE_RELATIONS,
  ITEM_DISPOSITIONS,
  REVOCATION_REASONS,
  REVOCATION_VERDICTS,
  staleRevocation,
  type EvidenceRelation,
  type ItemDisposition,
  type RevocationEvidence,
  type RevocationItem,
  type RevocationReason,
  type RevocationVerdict,
  type StaleRevocation,
  type StaleRevocationInput,
} from './stale-revocation.js';

export {
  VIEW_VERDICTS,
  viewConsensus,
  type ViewConsensus,
  type ViewConsensusOptions,
  type ViewUtility,
  type ViewVerdict,
} from './view-consistency.js';

export {
  STATE_ROLES,
  resolveStates,
  serialOf,
  stateRoleOf,
  subjectKey,
  type StateRole,
  type StateSubject,
} from './state-role.js';

export {
  ADMISSION_REASONS,
  ADMISSION_VERDICTS,
  CONFLICT_KINDS,
  DETAIL_LEVELS,
  DISPOSITIONS,
  LESSON_OUTCOMES,
  memoryAdmission,
  type AdmissionCandidate,
  type AdmissionQuery,
  type AdmissionReason,
  type AdmissionVerdict,
  type ConflictKind,
  type DetailLevel,
  type Disposition,
  type EvidenceLink,
  type LessonOutcome,
  type MemoryAdmission,
  type MemoryAdmissionInput,
} from './memory-admission.js';

export {
  CONFIDENCE_DISPOSITIONS,
  CONFIDENCE_REASONS,
  CONFIDENCE_SOURCES,
  memoryConfidence,
  SOURCE_CREDIBILITY,
  type ConfidenceDisposition,
  type ConfidenceItem,
  type ConfidenceReason,
  type ConfidenceSource,
  type ConfidenceWeights,
  type ConsensusNeighbor,
  type MemoryConfidence,
  type MemoryConfidenceInput,
} from './memory-confidence.js';

export {
  GAIN_REASONS,
  GAIN_VERDICTS,
  memoryGainLedger,
  type GainAblation,
  type GainArm,
  type GainContribution,
  type GainReason,
  type GainVerdict,
  type MemoryGain,
  type MemoryGainInput,
} from './memory-gain-ledger.js';

export {
  CONSISTENCY_REASONS,
  CONSISTENCY_VERDICTS,
  consistencyAdmission,
  type ConsistencyAblation,
  type ConsistencyAblationReading,
  type ConsistencyAdmission,
  type ConsistencyAdmissionInput,
  type ConsistencyCandidate,
  type ConsistencyEvidence,
  type ConsistencyReason,
  type ConsistencyThreshold,
  type ConsistencyVerdict,
} from './consistency-admission.js';

export {
  EXPERIENCE_VERDICTS,
  EXPERIENCE_GATE_SOURCES,
  GATE_DISPOSITIONS,
  GATE_REASONS,
  experienceGate,
  type ExperienceGateInput,
  type ExperienceGateResult,
  type ExperienceGateSource,
  type ExperienceVerdict,
  type GateAblation,
  type GateAblationReading,
  type GateDisposition,
  type GateReason,
  type GateStage,
} from './experience-gate.js';

export {
  FRAGMENTATION_FLOOR_MILLI,
  WITNESS_FLOOR_MILLI,
  CHAINED_CEILING_MILLI,
  PROPOSER_VERDICTS,
  PROPOSER_REASONS,
  PROPOSER_SIGNALS,
  ABLATABLE_SIGNALS,
  proposerValue,
  type ProposerValueInput,
  type ProposerValue,
  type ProposerVerdict,
  type ProposerReason,
  type ProposerSignal,
  type AblatableSignal,
  type ProposerAblation,
  type ProposerAblationReading,
} from './proposer-value.js';

export {
  ABLATABLE_SIGNALS as POLLUTION_ABLATABLE_SIGNALS,
  FORMATS,
  ITEM_KINDS,
  LOG_SHARE_FLOOR_MILLI,
  POLLUTION_REASONS,
  POLLUTION_SIGNALS,
  POLLUTION_VERDICTS,
  TOKEN_THRESHOLD,
  contextPollution,
  type AblatableSignal as PollutionAblatableSignal,
  type ContextItem,
  type ContextPollution,
  type ContextPollutionInput,
  type PollutionAblation,
  type PollutionAblationReading,
  type PollutionReason,
  type PollutionSignal,
  type PollutionVerdict,
  type TaskFormat,
} from './context-pollution.js';

export {
  CARRIER_COST_MICROS,
  CARRIER_ROT_MILLI,
  CARRIERS,
  DOCS_PLACEMENTS,
  ROT_FLOOR_MILLI,
  SCHEMA_ABLATABLE_SIGNALS,
  SCHEMA_REASONS,
  SCHEMA_SIGNALS,
  SCHEMA_VERDICTS,
  schemaDrift,
  type Carrier,
  type DocsPlacement,
  type ExperienceItem,
  type LiveSchema,
  type SchemaAblatableSignal,
  type SchemaAblation,
  type SchemaAblationReading,
  type SchemaDrift,
  type SchemaDriftInput,
  type SchemaReason,
  type SchemaRemedies,
  type SchemaSignal,
  type SchemaVerdict,
} from './schema-drift.js';

export {
  GRANTS,
  RISK_LEVELS,
  SCOPE_ABLATABLE_SIGNALS,
  SCOPE_REASONS,
  SCOPE_SIGNALS,
  SCOPE_VERDICTS,
  TASK_KINDS,
  TRAP_RATE_MILLI,
  scopeBoundary,
  type Grant,
  type RiskLevel,
  type ScopeAblatableSignal,
  type ScopeAblation,
  type ScopeAblationReading,
  type ScopeBoundary,
  type ScopeBoundaryInput,
  type ScopeReason,
  type ScopeSignal,
  type ScopeVerdict,
  type ScopedMemory,
  type TaskKind,
  type TaskScope,
} from './scope-boundary.js';

export {
  DISTANCE_FLOOR_MILLI,
  FACT_RISKS,
  INMIND_RATES_MILLI,
  ROUTE_ABLATABLE_SIGNALS,
  ROUTE_REASONS,
  ROUTE_SIGNALS,
  ROUTE_VERDICTS,
  criticalFactRouting,
  type CriticalFact,
  type CriticalFactRouting,
  type CriticalFactRoutingInput,
  type FactRisk,
  type RouteAblatableSignal,
  type RouteAblation,
  type RouteAblationReading,
  type RouteReason,
  type RouteSignal,
  type RouteVerdict,
} from './critical-fact-routing.js';

export {
  DEPENDENCY_ABLATABLE_SIGNALS,
  DEPENDENCY_REASONS,
  DEPENDENCY_SIGNALS,
  DEPENDENCY_VERDICTS,
  TETHER_RATES_MILLI,
  dependencyTether,
  type DependencyAblatableSignal,
  type DependencyAblation,
  type DependencyAblationReading,
  type DependencyCandidate,
  type DependencyDerivation,
  type DependencyReason,
  type DependencySignal,
  type DependencyTether,
  type DependencyTetherInput,
  type DependencyVerdict,
  type TetherVersionKey,
} from './dependency-tether.js';

export {
  obsoleteCompetition,
  OBSOLETE_ABLATABLE_SIGNALS,
  OBSOLETE_REASONS,
  OBSOLETE_RATES_MILLI,
  OBSOLETE_SIGNALS,
  OBSOLETE_VERDICTS,
  type ObsoleteAblatableSignal,
  type ObsoleteAblation,
  type ObsoleteAblationReading,
  type ObsoleteCompetition,
  type ObsoleteCompetitionInput,
  type ObsoleteReason,
  type ObsoleteSignal,
  type ObsoleteStatement,
  type ObsoleteVerdict,
} from './obsolete-competition.js';

export {
  falseMemoryResistance,
  FMR_ABLATABLE_SIGNALS,
  FMR_REASONS,
  FMR_SIGNALS,
  FMR_VERDICTS,
  HALUMEM_RATES_MILLI,
  MEMORY_ORIGINS,
  type FalseMemoryResistance,
  type FalseMemoryResistanceInput,
  type FmrAblatableSignal,
  type FmrAblation,
  type FmrAblationReading,
  type FmrReason,
  type FmrSignal,
  type FmrVerdict,
  type MemoryCandidate,
  type MemoryOrigin,
} from './false-memory-resistance.js';

export {
  decideSpeak,
  suppressionOf,
  type SpeakInput,
} from './speak.js';

export {
  DEFAULT_FOLD_SUPPORT,
  foldByShape,
  type ShapeFoldOptions,
  type ShapeMode,
} from './shape-fold.js';

/**
 * `@agentix-e/microglia-apply` — what reaches the prompt.
 *
 * Kept separate from memory because retrieval policy and rendering policy fail
 * differently: one is about which evidence is relevant, the other about what a
 * model can safely be shown.
 */
export { CLOSE_TAG, OPEN_TAG, appliedIds, emptyPack, encodeItemLine, makePack, maxStatementChars, packFingerprint, renderPack, } from './render.js';
export { buildPack } from './pack.js';
export { abstractionLifecycle, LIFECYCLE_DISPOSITIONS, LIFECYCLE_REASONS, } from './abstraction-lifecycle.js';
export { classifyCompetitionDomain, DOMAIN_ARTIFACTS, DOMAIN_REASONS, DOMAIN_UNITS, DOMAIN_VERDICTS, HOST_ARTIFACTS, } from './competition-domain.js';
export { REVISION_INTENTS, REVISION_REASONS, REVISION_VERDICTS, revisionIntegrity, SITE_KINDS, SITE_STATES, } from './revision-integrity.js';
export { EVIDENCE_RELATIONS, ITEM_DISPOSITIONS, REVOCATION_REASONS, REVOCATION_VERDICTS, staleRevocation, } from './stale-revocation.js';
export { VIEW_VERDICTS, viewConsensus, } from './view-consistency.js';
export { STATE_ROLES, resolveStates, serialOf, stateRoleOf, subjectKey, } from './state-role.js';
export { ADMISSION_REASONS, ADMISSION_VERDICTS, CONFLICT_KINDS, DETAIL_LEVELS, DISPOSITIONS, LESSON_OUTCOMES, memoryAdmission, } from './memory-admission.js';
export { CONFIDENCE_DISPOSITIONS, CONFIDENCE_REASONS, CONFIDENCE_SOURCES, memoryConfidence, SOURCE_CREDIBILITY, } from './memory-confidence.js';
export { GAIN_REASONS, GAIN_VERDICTS, memoryGainLedger, } from './memory-gain-ledger.js';
export { CONSISTENCY_REASONS, CONSISTENCY_VERDICTS, consistencyAdmission, } from './consistency-admission.js';
export { EXPERIENCE_VERDICTS, EXPERIENCE_GATE_SOURCES, GATE_DISPOSITIONS, GATE_REASONS, experienceGate, } from './experience-gate.js';
export { FRAGMENTATION_FLOOR_MILLI, WITNESS_FLOOR_MILLI, CHAINED_CEILING_MILLI, PROPOSER_VERDICTS, PROPOSER_REASONS, PROPOSER_SIGNALS, ABLATABLE_SIGNALS, proposerValue, } from './proposer-value.js';
export { ABLATABLE_SIGNALS as POLLUTION_ABLATABLE_SIGNALS, FORMATS, ITEM_KINDS, LOG_SHARE_FLOOR_MILLI, POLLUTION_REASONS, POLLUTION_SIGNALS, POLLUTION_VERDICTS, TOKEN_THRESHOLD, contextPollution, } from './context-pollution.js';
export { CARRIER_COST_MICROS, CARRIER_ROT_MILLI, CARRIERS, DOCS_PLACEMENTS, ROT_FLOOR_MILLI, SCHEMA_ABLATABLE_SIGNALS, SCHEMA_REASONS, SCHEMA_SIGNALS, SCHEMA_VERDICTS, schemaDrift, } from './schema-drift.js';
export { GRANTS, RISK_LEVELS, SCOPE_ABLATABLE_SIGNALS, SCOPE_REASONS, SCOPE_SIGNALS, SCOPE_VERDICTS, TASK_KINDS, TRAP_RATE_MILLI, scopeBoundary, } from './scope-boundary.js';
export { DISTANCE_FLOOR_MILLI, FACT_RISKS, INMIND_RATES_MILLI, ROUTE_ABLATABLE_SIGNALS, ROUTE_REASONS, ROUTE_SIGNALS, ROUTE_VERDICTS, criticalFactRouting, } from './critical-fact-routing.js';
export { DEPENDENCY_ABLATABLE_SIGNALS, DEPENDENCY_REASONS, DEPENDENCY_SIGNALS, DEPENDENCY_VERDICTS, TETHER_RATES_MILLI, dependencyTether, } from './dependency-tether.js';
export { obsoleteCompetition, OBSOLETE_ABLATABLE_SIGNALS, OBSOLETE_REASONS, OBSOLETE_RATES_MILLI, OBSOLETE_SIGNALS, OBSOLETE_VERDICTS, } from './obsolete-competition.js';
export { falseMemoryResistance, FMR_ABLATABLE_SIGNALS, FMR_REASONS, FMR_SIGNALS, FMR_VERDICTS, HALUMEM_RATES_MILLI, MEMORY_ORIGINS, } from './false-memory-resistance.js';
export { MEMORY_INTENTS, MEMSEC_RATES_MILLI, temporalValidity, TV_ABLATABLE_SIGNALS, TV_REASONS, TV_SIGNALS, TV_VERDICTS, } from './temporal-validity.js';
export { MEMPROBE_RATES_MILLI, SP_ABLATABLE_SIGNALS, SP_REASONS, SP_SIGNALS, SP_VERDICTS, stabilityPlasticity, } from './stability-plasticity.js';
export { CC_ABLATABLE_SIGNALS, CC_REASONS, CC_SIGNALS, CC_TRUST_LEVELS, CC_VERDICTS, MEMPOISON_BCR_MILLI, compositionalCorruption, } from './compositional-corruption.js';
export { AD_ABLATABLE_SIGNALS, AD_REASONS, AD_SIGNALS, AD_VERDICTS, adoptionArbitration, } from './adoption-arbitration.js';
export { RA_ABLATABLE, RA_REASONS, RA_STATUSES, RA_TRI_STATES, RA_VERDICTS, retrievalAdmissibility, } from './retrieval-admissibility.js';
export { GG_ABLATABLE, GG_DIMENSIONS, GG_REASONS, GG_STATUSES, GG_TRI_STATES, GG_VERDICTS, MGS_SCALE, governanceGate, } from './governance-gate.js';
export { CU_ABLATABLE, CU_GUARDS, CU_QUALITY_MAX, CU_REASONS, CU_STATUSES, CU_TRI_STATES, CU_VERDICTS, counterfactualUtility, } from './counterfactual-utility.js';
export { BS_ABLATABLE, BS_QUALITY_MAX, BS_REASONS, BS_TRI_STATES, BS_VERDICTS, budgetedSelection, } from './budgeted-selection.js';
export { EV_ABLATABLE, EV_DESCENT_TRIGGERS, EV_EVIDENCE_STATES, EV_ORIGIN_OUTCOMES, EV_PUBLISHED_MILLI, EV_REASONS, EV_VERDICTS, evidenceProvenance, } from './evidence-provenance.js';
export { AP_ABLATABLE, AP_ADAPTIVE_GAINS_MILLI, AP_APPLICABILITIES, AP_KIND_FAMILY, AP_PUBLISHED_MILLI, AP_REASONS, AP_TRAP_FAMILIES, AP_TRAP_KINDS, AP_VERDICTS, applicabilityGate, } from './applicability-gate.js';
export { decideSpeak, suppressionOf, } from './speak.js';
export { DEFAULT_FOLD_SUPPORT, foldByShape, } from './shape-fold.js';
export { consolidationFidelity, CONSOLIDATION_ABLATABLE, CONSOLIDATION_RATES_MILLI, CONSOLIDATION_REASONS, CONSOLIDATION_VERDICTS, } from './consolidation-fidelity.js';
//# sourceMappingURL=index.js.map
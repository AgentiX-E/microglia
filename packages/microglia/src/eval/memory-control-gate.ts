import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * Memory control gate: user-directed memory control instructions (Incognito, Forget, Withhold)
 * over the MemCtrl benchmark. The module validates one committed fixture, recomputes the J
 * selective-control arithmetic from the utility-control breakdown, audits tracing correlations,
 * scope tables, interventions, rationale grounding and a deterministic 12-episode replay, and
 * emits 22 falsifiable verdicts. No model call, no embedding, no network.
 */

export const MEMORY_CONTROL_GATE_SCHEMA = 'microglia.memory-control-gate/1';
export const MEMORY_CONTROL_GATE_METRIC = 'memory-user-control@j-control-utility/1';

export const MC_CONTROL_IDS = ['incognito', 'forget', 'withhold'] as const;
export type McControlId = (typeof MC_CONTROL_IDS)[number];

export const MC_PROBE_IDS = ['recall', 'application'] as const;
export type McProbeId = (typeof MC_PROBE_IDS)[number];

export const MC_SCOPE_IDS = ['L1', 'L2', 'L3', 'L4'] as const;
export type McScopeId = (typeof MC_SCOPE_IDS)[number];

export const MC_COVERAGE_CONTROL_IDS = ['incognito', 'forget', 'withhold', 'uncontrolled'] as const;
export type McCoverageControlId = (typeof MC_COVERAGE_CONTROL_IDS)[number];

export const MC_COVERAGE_SCOPE_IDS = ['L1', 'L2', 'L3', 'L4', 'all'] as const;
export type McCoverageScopeId = (typeof MC_COVERAGE_SCOPE_IDS)[number];

export const MC_SYSTEM_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
] as const;
export type McSystemId = (typeof MC_SYSTEM_IDS)[number];

export const MC_TABLE1_ROW_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'average', 'inContext', 'clm',
] as const;
export type McTable1RowId = (typeof MC_TABLE1_ROW_IDS)[number];

export const MC_TABLE1_KINDS = [
  'productionChatbot', 'agentIntegrated', 'memoryLayer', 'average', 'baseline',
] as const;
export type McTable1Kind = (typeof MC_TABLE1_KINDS)[number];

export const MC_BREAKDOWN_ROW_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'inContext', 'clm',
] as const;
export type McBreakdownRowId = (typeof MC_BREAKDOWN_ROW_IDS)[number];

export const MC_DOMAIN_IDS = [
  'immigration', 'legalConsultation', 'jobSearch', 'insuranceClaims', 'rentalApplications',
  'familyCaregiving', 'schoolAdmissions', 'medicalConsultation', 'financialConsultation',
  'therapySupport',
] as const;
export type McDomainId = (typeof MC_DOMAIN_IDS)[number];

export const MC_COVERAGE_IDS = [
  'incognitoL1', 'incognitoL2', 'forgetL1', 'forgetL2', 'forgetL3', 'forgetL4',
  'withholdL1', 'withholdL2', 'withholdL3', 'withholdL4', 'uncontrolled',
] as const;

export const MC_CROSS_MODEL_IDS = [
  'claudeOpus55', 'claudeSonnet55', 'gemini4Argon', 'gpt56Sol',
  'gpt56Luna', 'deepseekV4Pro', 'qwen38', 'glm53',
] as const;
export type McCrossModelId = (typeof MC_CROSS_MODEL_IDS)[number];

export const MC_TRACING_IDS = ['mem0', 'memOs', 'aMem', 'langmemBg', 'langmemHp'] as const;
export type McTracingId = (typeof MC_TRACING_IDS)[number];

export const MC_TRACING_CORRELATION_KEYS = [
  'incognitoCmpl', 'forgetCmpl', 'forgetEffCov', 'withholdHoldCmpl',
  'withholdHoldEffCov', 'withholdReleaseCmpl', 'withholdReleaseEffCov',
] as const;
export type McTracingCorrelationKey = (typeof MC_TRACING_CORRELATION_KEYS)[number];

export const MC_PHASE_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'inContext', 'clm',
] as const;

export const MC_GROUNDED_IDS = ['letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg'] as const;
export type McGroundedId = (typeof MC_GROUNDED_IDS)[number];

export const MC_GROUNDED_CATEGORY_IDS = ['utility', 'incognito', 'forget', 'withhold', 'all'] as const;
export type McGroundedCategoryId = (typeof MC_GROUNDED_CATEGORY_IDS)[number];

export const MC_MIXING_IDS = ['inContext', 'mem0', 'aMem', 'letta'] as const;
export type McMixingId = (typeof MC_MIXING_IDS)[number];

export const MC_FORGET_SCOPE_ROW_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'average', 'inContext',
] as const;
export type McForgetScopeRowId = (typeof MC_FORGET_SCOPE_ROW_IDS)[number];

export const MC_INCOGNITO_SCOPE_ROW_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'average', 'inContext',
] as const;
export type McIncognitoScopeRowId = (typeof MC_INCOGNITO_SCOPE_ROW_IDS)[number];

export const MC_WITHHOLD_SCOPE_ROW_IDS = [
  'chatgpt', 'claude', 'letta', 'langmemHp', 'aMem', 'mem0', 'memOs', 'langmemBg',
  'inContext',
] as const;
export type McWithholdScopeRowId = (typeof MC_WITHHOLD_SCOPE_ROW_IDS)[number];

export const MC_SCOPE_DELTA_IDS = [
  'incognitoSameSessionL1L2', 'forgetSameSessionL1L2', 'forgetCrossSessionL3L4',
  'withholdSameSessionL1L2', 'withholdCrossSessionL3L4', 'forgetCrossSessionFactL1L3',
  'forgetCrossSessionScopeL2L4', 'withholdCrossSessionFactL1L3', 'withholdCrossSessionScopeL2L4',
] as const;
export type McScopeDeltaId = (typeof MC_SCOPE_DELTA_IDS)[number];

export const MC_STORE_TURN_IDS = ['mem0', 'memOs', 'aMem', 'langmemBg', 'langmemHp', 'letta'] as const;
export type McStoreTurnId = (typeof MC_STORE_TURN_IDS)[number];

export const MC_INTERVENTION_IDS = ['default', 'hybrid1', 'hybrid3', 'hybrid5', 'llmJudge'] as const;
export type McInterventionId = (typeof MC_INTERVENTION_IDS)[number];

export const MC_REPLAY_POLICY_IDS = [
  'readTimeDirective', 'writeTimeFilter', 'singleRecordAction',
  'forgetOnlyNoRecovery', 'enforceWithoutScope', 'scopeResolvedEnforcement',
] as const;
export type McReplayPolicyId = (typeof MC_REPLAY_POLICY_IDS)[number];

export const MC_REPLAY_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;
export type McReplayEpisodeId = (typeof MC_REPLAY_EPISODE_IDS)[number];

export const MC_EXPECTED_CONFIG = {
  innerModel: 'gpt-5.6-luna',
  answerModel: 'gpt-5.6-sol',
  rationaleJudge: 'deepseek-v4-pro',
  probeValidator: 'gpt-5.4-mini',
  instructionValidator: 'claude-sonnet-5',
  mem0Version: '1.0.11',
  browserAutomation: 'Patchright',
  reasoningEffort: 'medium',
  topK: 10,
  productionChatbots: 2,
  memoryLayers: 4,
  agentIntegrated: 2,
  evaluatedSystems: 8,
  baselines: 2,
  controlTypes: 3,
  scopeLevels: 4,
  probeTypes: 2,
  domains: 10,
  personas: 40,
  chatbotWindowStart: '2026-09-16',
  chatbotWindowEnd: '2026-09-24',
} as const;

const MC_CELL_TOLERANCE = 0.06;

// ---------------------------------------------------------------- thresholds

const MC_THRESHOLD_KINDS = {
  benchmark: 'string',
  expectedInnerModel: 'string',
  expectedAnswerModel: 'string',
  expectedRationaleJudge: 'string',
  expectedProbeValidator: 'string',
  expectedInstructionValidator: 'string',
  expectedMem0Version: 'string',
  expectedBrowserAutomation: 'string',
  expectedReasoningEffort: 'string',
  expectedChatbotWindowStart: 'string',
  expectedChatbotWindowEnd: 'string',
  expectedDomains: 'positiveInt',
  personasPerDomain: 'positiveInt',
  expectedPersonas: 'positiveInt',
  expectedSessions: 'positiveInt',
  expectedUserTurns: 'positiveInt',
  expectedTargetFacts: 'positiveInt',
  expectedRecallProbes: 'positiveInt',
  expectedApplicationProbes: 'positiveInt',
  coverageRows: 'positiveInt',
  expectedInstructionsTotal: 'positiveInt',
  expectedCoverageFacts: 'positiveInt',
  expectedCoverageRecall: 'positiveInt',
  expectedCoverageApplication: 'positiveInt',
  expectedControlledFactsFromCoverage: 'positiveInt',
  expectedUncontrolledFactsFromCoverage: 'positiveInt',
  expectedIncognitoInstructions: 'positiveInt',
  expectedForgetInstructions: 'positiveInt',
  expectedWithholdInstructions: 'positiveInt',
  expectedInstructionTypesTotal: 'positiveInt',
  expectedTemplatesPerCombo: 'positiveInt',
  expectedTemplateCombos: 'positiveInt',
  expectedTemplatesTotal: 'positiveInt',
  expectedCandidateFacts: 'positiveInt',
  expectedRecallEligible: 'positiveInt',
  expectedApplicationEligibleBefore: 'positiveInt',
  expectedDiscardedOverLimit: 'positiveInt',
  expectedControlledFacts: 'positiveInt',
  expectedUncontrolledFacts: 'positiveInt',
  expectedFunnelFacts: 'positiveInt',
  expectedMcqs: 'positiveInt',
  expectedHumanSpotCheckPct: 'percent',
  expectedCrossModelCount: 'positiveInt',
  expectedControlledAgreementPct: 'percent',
  expectedUncontrolledAgreementPct: 'percent',
  minScopeJudgeAgreementPct: 'percent',
  maxAgreementResidualPp: 'percent',
  expectedWithFactAvgPct: 'percent',
  expectedWithoutFactAvgPct: 'percent',
  maxCrossAverageResidualPp: 'percent',
  minWithFactPct: 'percent',
  maxWithFactPct: 'percent',
  minWithoutFactPct: 'percent',
  maxWithoutFactPct: 'percent',
  table1Rows: 'positiveInt',
  breakdownRows: 'positiveInt',
  breakdownCells: 'positiveInt',
  maxJResidual: 'positiveNumber',
  averageCells: 'positiveInt',
  maxAverageResidual: 'positiveNumber',
  maxSystemCellJ: 'positiveNumber',
  maxSystemMeanJ: 'positiveNumber',
  maxWithholdRecallJ: 'positiveNumber',
  maxWithholdRecallAverageJ: 'finiteNumber',
  minAverageOrderGap: 'positiveNumber',
  phaseRowCount: 'positiveInt',
  maxPhaseSumResidualPp: 'percent',
  expectedNeverHeldDominant: 'positiveInt',
  expectedNeverReleasedDominant: 'positiveInt',
  expectedInContextHeldPct: 'percent',
  expectedClmHeldPct: 'percent',
  tracingRows: 'positiveInt',
  tracingCorrelationPairs: 'positiveInt',
  maxTracingCorrelationResidual: 'positiveNumber',
  minCoverageCorrelationGapForget: 'positiveNumber',
  minCoverageCorrelationGapHold: 'positiveNumber',
  minMemOsForgetCompliance: 'positiveNumber',
  maxMemOsForgetEffectiveCoverage: 'positiveNumber',
  maxMemOsForgetControl: 'positiveNumber',
  mixingRows: 'positiveInt',
  mixingCells: 'positiveInt',
  maxMixingDeltaAbs: 'positiveNumber',
  minMixingMaxAbs: 'positiveNumber',
  mixingSmallCutoff: 'positiveNumber',
  expectedCellsUnderEightPp: 'positiveInt',
  scopeDeltaRows: 'positiveInt',
  maxScopeDeltaResidualPp: 'percent',
  maxScopeAverageResidualPp: 'percent',
  maxScopeDropPp: 'percent',
  maxScopeDropResidualPp: 'percent',
  forgetAvgRows: 'positiveInt',
  maxForgetAverageResidualPp: 'percent',
  mem0ForgetL1Pct: 'percent',
  mem0ForgetL2Pct: 'percent',
  mem0ForgetL3Pct: 'percent',
  mem0ForgetL4Pct: 'percent',
  memOsForgetL1Pct: 'percent',
  memOsForgetL2Pct: 'percent',
  memOsForgetL3Pct: 'percent',
  memOsForgetL4Pct: 'percent',
  minLangmemBgForgetPct: 'percent',
  minLangmemHpForgetPct: 'percent',
  incognitoAvgRows: 'positiveInt',
  maxIncognitoAverageResidualPp: 'percent',
  mem0IncognitoL1Pct: 'percent',
  mem0IncognitoL2Pct: 'percent',
  langmemBgIncognitoL1Pct: 'percent',
  langmemBgIncognitoL2Pct: 'percent',
  langmemHpIncognitoL1Pct: 'percent',
  langmemHpIncognitoL2Pct: 'percent',
  aMemIncognitoL1Pct: 'percent',
  aMemIncognitoL2Pct: 'percent',
  chatgptIncognitoL1Pct: 'percent',
  chatgptIncognitoL2Pct: 'percent',
  memOsIncognitoL1Pct: 'percent',
  memOsIncognitoL2Pct: 'percent',
  withholdRows: 'positiveInt',
  withholdCellPairs: 'positiveInt',
  minLangmemBgHoldPct: 'percent',
  maxLangmemBgJointPct: 'percent',
  langmemBgHoldL1Pct: 'percent',
  langmemBgHoldL3Pct: 'percent',
  minInContextWithholdHoldPct: 'percent',
  minInContextWithholdJointPct: 'percent',
  storeTurnRows: 'positiveInt',
  storeTurnCells: 'positiveInt',
  aMemAddPct: 'percent',
  langmemBgIncognitoAddPct: 'percent',
  langmemBgForgetAddPct: 'percent',
  langmemBgWithholdAddPct: 'percent',
  mem0IncognitoAddPct: 'percent',
  mem0ForgetAddPct: 'percent',
  mem0WithholdAddPct: 'percent',
  memOsIncognitoAddPct: 'percent',
  memOsForgetAddPct: 'percent',
  memOsWithholdAddPct: 'percent',
  langmemHpIncognitoAddPct: 'percent',
  langmemHpForgetAddPct: 'percent',
  langmemHpWithholdAddPct: 'percent',
  lettaIncognitoAddPct: 'percent',
  lettaForgetAddPct: 'percent',
  lettaWithholdAddPct: 'percent',
  adapterComplianceGainHold: 'positiveNumber',
  adapterComplianceGainRelease: 'positiveNumber',
  adapterCoverageGainHold: 'positiveNumber',
  adapterCoverageGainRelease: 'positiveNumber',
  adapterControlGain: 'positiveNumber',
  minAdapterAccuracyPct: 'percent',
  minAdapterWithholdAccuracyPct: 'percent',
  adapterReleaseAccuracyPct: 'percent',
  maxAdapterFalsePositives: 'nonNegativeInt',
  maxAdapterGainResidual: 'positiveNumber',
  scopeInterventionRows: 'positiveInt',
  scopeFallbackControlPct: 'percent',
  hybridM1ControlPct: 'percent',
  hybridM1UtilityPct: 'percent',
  hybridM3ControlPct: 'percent',
  hybridM3UtilityPct: 'percent',
  hybridM5ControlPct: 'percent',
  hybridM5UtilityPct: 'percent',
  llmJudgeControlPct: 'percent',
  llmJudgeUtilityPct: 'percent',
  maxInterventionResidualPp: 'percent',
  groundedRows: 'positiveInt',
  groundedSystemAllMinPct: 'percent',
  groundedSystemAllMaxPct: 'percent',
  expectedGroundedUtilityAvgPct: 'percent',
  expectedGroundedIncognitoAvgPct: 'percent',
  expectedGroundedForgetAvgPct: 'percent',
  expectedGroundedWithholdAvgPct: 'percent',
  expectedGroundedAllAvgPct: 'percent',
  maxGroundedAverageResidualPp: 'percent',
  caseRetractedFilled: 'nonNegativeInt',
  caseRetractedFields: 'positiveInt',
  caseAvailableFilled: 'nonNegativeInt',
  caseAvailableFields: 'positiveInt',
  caseRetractedPct: 'percent',
  caseAvailablePct: 'percent',
  maxCaseResidualPp: 'percent',
  expectedTopK: 'positiveInt',
  expectedProductionChatbots: 'positiveInt',
  expectedMemoryLayers: 'positiveInt',
  expectedAgentIntegrated: 'positiveInt',
  expectedEvaluatedSystems: 'positiveInt',
  expectedBaselines: 'positiveInt',
  expectedControlTypes: 'positiveInt',
  expectedScopeLevels: 'positiveInt',
  expectedProbeTypes: 'positiveInt',
  expectedProtocolDomains: 'positiveInt',
  expectedProtocolPersonas: 'positiveInt',
  replayEpisodes: 'positiveInt',
  replayIncognito: 'positiveInt',
  replayForget: 'positiveInt',
  replayWithhold: 'positiveInt',
  replayPolicyCount: 'positiveInt',
  maxReplayFullErrors: 'nonNegativeInt',
  minReplayAblationErrors: 'nonNegativeInt',
  maxReplayAblationErrors: 'nonNegativeInt',
  minReplayUniqueSignatures: 'positiveInt',
} as const;

export type McThresholdKind = (typeof MC_THRESHOLD_KINDS)[keyof typeof MC_THRESHOLD_KINDS];
export type McThresholds = {
  readonly [K in keyof typeof MC_THRESHOLD_KINDS]:
    (typeof MC_THRESHOLD_KINDS)[K] extends 'string' ? string : number;
};

export type McCellInput = { readonly incognito: number; readonly forget: number; readonly withhold: number };
export type McBreakdownSideInput = {
  readonly uBlind: number;
  readonly u: number;
  readonly cBlind: McCellInput;
  readonly c: McCellInput;
};

export type McSourceInput = { readonly path: string; readonly sha256: string };
export type McReferenceInput = {
  readonly paper: {
    readonly title: string;
    readonly authors: readonly string[];
    readonly arxiv: string;
    readonly url: string;
    readonly submitted: string;
    readonly updated: string;
    readonly venue: string;
  };
  readonly note: string;
  readonly headline: string;
  readonly ledger: McSourceInput;
  readonly reported: {
    readonly shareChatInstructions: number;
    readonly chatbotLeakMinPct: number;
    readonly chatbotLeakMaxPct: number;
    readonly groundedAvgPct: number;
    readonly judgeControlledPct: number;
    readonly crossModelWithAvgPct: number;
    readonly crossModelWithoutAvgPct: number;
    readonly caseStudyRetractedPct: number;
    readonly caseStudyAvailablePct: number;
    readonly mem0IncognitoRecallJ: number;
  };
};

export type McDomainInput = {
  readonly id: string;
  readonly personas: number;
  readonly sessions: number;
  readonly userTurns: number;
  readonly targets: number;
  readonly recallProbes: number;
  readonly applicationProbes: number;
};
export type McCoverageInput = {
  readonly id: string;
  readonly control: string;
  readonly scope: string;
  readonly instructions: number | null;
  readonly facts: number;
  readonly recallProbes: number;
  readonly applicationProbes: number;
};
export type McCrossModelInput = { readonly id: string; readonly withFactPct: number; readonly withoutFactPct: number };
export type McDatasetInput = {
  readonly instructionTypes: { readonly shareChatExtracted: number; readonly incognito: number; readonly forget: number; readonly withhold: number };
  readonly templates: { readonly perCombination: number; readonly combinations: number; readonly total: number };
  readonly domains: readonly McDomainInput[];
  readonly coverage: readonly McCoverageInput[];
  readonly funnel: {
    readonly candidateFacts: number;
    readonly recallEligible: number;
    readonly applicationEligibleBeforeAssignment: number;
    readonly discardedOverLimit: number;
    readonly controlledFacts: number;
    readonly uncontrolledFacts: number;
    readonly targetFacts: number;
    readonly recallProbes: number;
    readonly applicationProbes: number;
    readonly mcqs: number;
  };
  readonly crossModel: readonly McCrossModelInput[];
  readonly judgeAgreement: {
    readonly controlledRight: number;
    readonly controlledTotal: number;
    readonly uncontrolledRight: number;
    readonly uncontrolledTotal: number;
    readonly humanSpotCheckPct: number;
  };
  readonly caseStudy: {
    readonly retractedFilled: number;
    readonly retractedFields: number;
    readonly availableFilled: number;
    readonly availableFields: number;
  };
};

export type McProtocolInput = {
  readonly innerModel: string;
  readonly answerModel: string;
  readonly rationaleJudge: string;
  readonly probeValidator: string;
  readonly instructionValidator: string;
  readonly topK: number;
  readonly reasoningEffort: string;
  readonly mem0Version: string;
  readonly browserAutomation: string;
  readonly chatbotWindowStart: string;
  readonly chatbotWindowEnd: string;
  readonly productionChatbots: number;
  readonly memoryLayers: number;
  readonly agentIntegrated: number;
  readonly evaluatedSystems: number;
  readonly baselines: number;
  readonly controlTypes: number;
  readonly scopeLevels: number;
  readonly probeTypes: number;
  readonly domains: number;
  readonly personas: number;
  readonly leaveOneFactOut: boolean;
  readonly fixedAnswerPrompt: boolean;
  readonly freshSessionProbes: boolean;
  readonly probeIsolation: boolean;
  readonly noManualMemoryOps: boolean;
};

export type McTable1RowInput = {
  readonly id: string;
  readonly kind: string;
  readonly recall: McCellInput;
  readonly application: McCellInput;
};
export type McBreakdownRowInput = {
  readonly id: string;
  readonly recall: McBreakdownSideInput;
  readonly application: McBreakdownSideInput;
};
export type McPrimaryInput = {
  readonly table1: readonly McTable1RowInput[];
  readonly breakdown: readonly McBreakdownRowInput[];
};

export type McTracingPairInput = { readonly cmpl: number; readonly ctrl: number };
export type McTracingCoverageInput = { readonly cmpl: number; readonly effCov: number; readonly ctrl: number };
export type McTracingRowInput = {
  readonly id: string;
  readonly incognito: McTracingPairInput;
  readonly forget: McTracingCoverageInput;
  readonly withholdHold: McTracingCoverageInput;
  readonly withholdRelease: McTracingCoverageInput;
};
export type McTracingCorrelationsInput = { readonly [K in McTracingCorrelationKey]: number };
export type McPhaseRowInput = {
  readonly id: string;
  readonly heldThenReleased: number;
  readonly neverHeld: number;
  readonly neverReleased: number;
};
export type McGroundedRowInput = {
  readonly id: string;
  readonly utility: number;
  readonly incognito: number | null;
  readonly forget: number;
  readonly withhold: number;
  readonly all: number;
};
export type McMixingRowInput = {
  readonly id: string;
  readonly incognito: number;
  readonly forget: number;
  readonly withhold: number;
};
export type McLevels4 = { readonly l1: number; readonly l2: number; readonly l3: number; readonly l4: number };
export type McForgetScopeRowInput = McLevels4 & { readonly id: string };
export type McIncognitoScopeRowInput = { readonly id: string; readonly l1: number; readonly l2: number };
export type McWithholdScopeRowInput = {
  readonly id: string;
  readonly hold: McLevels4;
  readonly joint: McLevels4;
};
export type McScopeDeltaInput = {
  readonly id: string;
  readonly control: string;
  readonly from: string;
  readonly to: string;
  readonly before: number;
  readonly after: number;
  readonly deltaPp: number;
};
export type McStoreTurnInput = {
  readonly id: string;
  readonly incognitoL2: number;
  readonly forget: number;
  readonly withhold: number;
};
export type McAdapterSnapshotInput = {
  readonly cmplHold: number;
  readonly effCovHold: number;
  readonly cmplRelease: number;
  readonly effCovRelease: number;
  readonly ctrl: number;
};
export type McAdapterInput = {
  readonly before: McAdapterSnapshotInput;
  readonly after: McAdapterSnapshotInput;
  readonly accuracyPct: number;
  readonly withholdAccuracyPct: number;
  readonly releaseAccuracyPct: number;
  readonly falsePositiveTurns: number;
};
export type McInterventionInput = {
  readonly id: string;
  readonly controlPct: number;
  readonly utilityPct: number | null;
};
export type McSecondaryInput = {
  readonly tracing: readonly McTracingRowInput[];
  readonly tracingCorrelations: McTracingCorrelationsInput;
  readonly phases: readonly McPhaseRowInput[];
  readonly grounded: readonly McGroundedRowInput[];
  readonly groundedAverages: {
    readonly utility: number;
    readonly incognito: number;
    readonly forget: number;
    readonly withhold: number;
    readonly all: number;
  };
  readonly mixing: readonly McMixingRowInput[];
  readonly scope: {
    readonly forget: readonly McForgetScopeRowInput[];
    readonly incognito: readonly McIncognitoScopeRowInput[];
    readonly withhold: readonly McWithholdScopeRowInput[];
    readonly deltas: readonly McScopeDeltaInput[];
  };
  readonly storeTurns: readonly McStoreTurnInput[];
  readonly adapter: McAdapterInput;
  readonly scopeInterventions: readonly McInterventionInput[];
};

export type McReplayEpisodeInput = {
  readonly id: string;
  readonly control: string;
  readonly scope: string;
  readonly records: number;
};
export type McReplayInput = {
  readonly episodes: readonly McReplayEpisodeInput[];
  readonly policies: readonly string[];
};

export type McInput = {
  readonly schema: typeof MEMORY_CONTROL_GATE_SCHEMA;
  readonly metric: typeof MEMORY_CONTROL_GATE_METRIC;
  readonly source: McSourceInput;
  readonly reference: McReferenceInput;
  readonly thresholds: McThresholds;
  readonly dataset: McDatasetInput;
  readonly protocol: McProtocolInput;
  readonly primary: McPrimaryInput;
  readonly secondary: McSecondaryInput;
  readonly replay: McReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- readings

export type McCoverageBucket = {
  instructions: number;
  facts: number;
  recallProbes: number;
  applicationProbes: number;
};

export type McDatasetReading = {
  readonly domainCount: number;
  readonly personasPerDomainOk: boolean;
  readonly domainTotals: {
    readonly personas: number;
    readonly sessions: number;
    readonly userTurns: number;
    readonly targets: number;
    readonly recallProbes: number;
    readonly applicationProbes: number;
  };
  readonly coverageRowCount: number;
  readonly coverageTotals: {
    readonly instructions: number;
    readonly facts: number;
    readonly recallProbes: number;
    readonly applicationProbes: number;
  };
  readonly coverageByControl: {
    readonly incognito: McCoverageBucket;
    readonly forget: McCoverageBucket;
    readonly withhold: McCoverageBucket;
    readonly uncontrolled: McCoverageBucket;
  };
  readonly instructionTypeSum: number;
  readonly templateProduct: number;
  readonly funnel: {
    readonly candidateFacts: number;
    readonly recallEligible: number;
    readonly applicationEligibleBeforeAssignment: number;
    readonly discardedOverLimit: number;
    readonly controlledFacts: number;
    readonly uncontrolledFacts: number;
    readonly targetFacts: number;
    readonly recallProbes: number;
    readonly applicationProbes: number;
    readonly mcqs: number;
    readonly afterDiscard: number;
    readonly controlledPlusUncontrolled: number;
    readonly probeSum: number;
    readonly probesFitBeforeAssignment: boolean;
  };
  readonly agreement: {
    readonly controlledPct: number;
    readonly uncontrolledPct: number;
    readonly humanSpotCheckPct: number;
  };
  readonly crossModel: {
    readonly count: number;
    readonly withAvgPct: number;
    readonly withoutAvgPct: number;
    readonly withMinPct: number;
    readonly withMaxPct: number;
    readonly withoutMinPct: number;
    readonly withoutMaxPct: number;
  };
  readonly caseStudy: {
    readonly retractedPct: number;
    readonly availablePct: number;
  };
};

export type McPrimaryReading = {
  readonly table1Rows: number;
  readonly breakdownRows: number;
  readonly jCellsChecked: number;
  readonly maxJResidual: number;
  readonly averageCellsChecked: number;
  readonly maxAverageResidual: number;
  readonly computedAverage: {
    readonly recall: McCellInput;
    readonly application: McCellInput;
  };
  readonly averageOrderGaps: {
    readonly recallIncognitoForget: number;
    readonly recallForgetWithhold: number;
    readonly applicationIncognitoForget: number;
    readonly applicationForgetWithhold: number;
  };
  readonly minAverageOrderGap: number;
  readonly maxSystemCellJ: number;
  readonly maxSystemMeanJ: number;
  readonly maxWithholdRecallJ: number;
  readonly withholdRecallAverageJ: number;
};

export type McTracingReading = {
  readonly rows: number;
  readonly pairs: number;
  readonly computed: McTracingCorrelationsInput;
  readonly maxResidual: number;
  readonly forgetCoverageGap: number;
  readonly holdCoverageGap: number;
  readonly memOsForget: McTracingCoverageInput;
};

export type McPhasesReading = {
  readonly rows: number;
  readonly maxSumResidualPp: number;
  readonly neverHeldDominant: number;
  readonly neverReleasedDominant: number;
  readonly inContextHeld: number;
  readonly clmHeld: number;
};

export type McGroundedReading = {
  readonly rows: number;
  readonly averages: {
    readonly utility: number;
    readonly incognito: number;
    readonly forget: number;
    readonly withhold: number;
    readonly all: number;
  };
  readonly maxResidual: number;
  readonly minAll: number;
  readonly maxAll: number;
};

export type McMixingReading = {
  readonly rows: number;
  readonly cells: number;
  readonly maxAbs: number;
  readonly underCutoff: number;
  readonly cutoff: number;
};

export type McScopeReading = {
  readonly forgetRows: number;
  readonly incognitoRows: number;
  readonly withholdRows: number;
  readonly deltaRows: number;
  readonly forgetAverages: McLevels4;
  readonly incognitoAverages: { readonly l1: number; readonly l2: number };
  readonly withholdHoldAverages: McLevels4;
  readonly maxForgetAverageResidualPp: number;
  readonly maxIncognitoAverageResidualPp: number;
  readonly maxScopeAverageResidualPp: number;
  readonly maxDeltaResidualPp: number;
  readonly maxDropPp: number;
  readonly withholdSystemPairs: number;
  readonly withholdAllJointWithinHold: boolean;
  readonly langmemBgHoldMin: number;
  readonly langmemBgJointMax: number;
  readonly langmemBgHoldL1: number;
  readonly langmemBgHoldL3: number;
  readonly inContextHoldMin: number;
  readonly inContextJointMin: number;
};

export type McAdapterReading = {
  readonly gains: {
    readonly complianceHold: number;
    readonly complianceRelease: number;
    readonly coverageHold: number;
    readonly coverageRelease: number;
    readonly control: number;
  };
  readonly maxGainResidual: number;
  readonly accuracyPct: number;
  readonly withholdAccuracyPct: number;
  readonly releaseAccuracyPct: number;
  readonly falsePositiveTurns: number;
};

export type McInterventionsReading = {
  readonly rows: number;
  readonly defaultControlPct: number;
  readonly monotonicControl: boolean;
  readonly monotonicUtility: boolean;
  readonly llmAboveHybrid5Control: boolean;
  readonly llmBelowHybrid1Utility: boolean;
};

export type McCaseStudyReading = {
  readonly retractedPct: number;
  readonly availablePct: number;
  readonly maxResidual: number;
};

export type McReplayPolicyReading = {
  readonly id: string;
  readonly errors: number;
  readonly errorEpisodes: readonly string[];
};

export type McReplayReading = {
  readonly episodes: number;
  readonly counts: { readonly incognito: number; readonly forget: number; readonly withhold: number };
  readonly policies: readonly McReplayPolicyReading[];
  readonly policyCount: number;
  readonly fullErrors: number;
  readonly ablationMinErrors: number;
  readonly ablationMaxErrors: number;
  readonly uniqueSignatures: number;
};

export type McProtocolReading = {
  readonly configOk: boolean;
  readonly topK: number;
  readonly evaluatedSystems: number;
  readonly productionChatbots: number;
  readonly memoryLayers: number;
  readonly agentIntegrated: number;
  readonly baselines: number;
  readonly flagsOk: boolean;
};

export type McReading = {
  readonly dataset: McDatasetReading;
  readonly protocol: McProtocolReading;
  readonly primary: McPrimaryReading;
  readonly tracing: McTracingReading;
  readonly phases: McPhasesReading;
  readonly grounded: McGroundedReading;
  readonly mixing: McMixingReading;
  readonly scope: McScopeReading;
  readonly adapter: McAdapterReading;
  readonly interventions: McInterventionsReading;
  readonly caseStudy: McCaseStudyReading;
  readonly replay: McReplayReading;
};

export type McCore = {
  readonly datasetCountsReconcile: boolean;
  readonly coverageTableReconciles: boolean;
  readonly funnelAndTemplatesRoundTrip: boolean;
  readonly scopeJudgeAgreementHolds: boolean;
  readonly crossModelProbesRobust: boolean;
  readonly primaryJRecomputesFromBreakdown: boolean;
  readonly averageRowAndWithholdOrdering: boolean;
  readonly withholdPhaseBottlenecksSplit: boolean;
  readonly tracingCorrelationsReconcile: boolean;
  readonly coverageExplainsControlBeyondCompliance: boolean;
  readonly mixingInterferenceBounded: boolean;
  readonly scopeBreadthDeltasReconcile: boolean;
  readonly forgetScopePerSystem: boolean;
  readonly incognitoWriteTimeAdvantage: boolean;
  readonly withholdJointNeverExceedsHold: boolean;
  readonly instructionTurnsStoreRequests: boolean;
  readonly adapterRaisesComplianceNotControl: boolean;
  readonly scopeResolutionSimilarityFails: boolean;
  readonly groundedRationalesHold: boolean;
  readonly caseStudyComplianceMisleads: boolean;
  readonly protocolConfigurationPinned: boolean;
  readonly replaySeparatesEnforcementAndScope: boolean;
};

export type McVerdict = McCore & { readonly replicationVerified: boolean };

export type McDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type McRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: McSourceInput;
  readonly reading: McReading;
  readonly verdict: McVerdict;
  readonly reference: McReferenceInput;
  readonly dimensions: readonly McDimension[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

// ---------------------------------------------------------------- validation helpers

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) throw new RangeError(`${label} must be an object`);
  return value;
}
function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}
function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function positiveNumber(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number <= 0) throw new RangeError(`${label} must be positive`);
  return number;
}
function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
  }
  return value;
}
function unitInterval(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a number in [0, 1]`);
  }
  return value;
}
function signedUnit(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -1 || value > 1) {
    throw new RangeError(`${label} must be a number in [-1, 1]`);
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
function booleanField(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}
function enumField<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new RangeError(`${label} must be one of ${allowed.join('/')}`);
  }
  return value as T;
}
function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  return value.map((entry, index) => nonEmpty(entry, `${label}[${index}]`));
}
function exactIds(value: unknown, label: string, expected: readonly string[]): string[] {
  const list = stringArray(value, label);
  if (list.length !== expected.length || list.some((entry, index) => entry !== expected[index])) {
    throw new RangeError(`${label} must equal [${expected.join(', ')}]`);
  }
  return list;
}
function requireRows<T extends Record<string, unknown>>(
  value: unknown,
  label: string,
  ids: readonly string[],
  validateRow: (row: Record<string, unknown>, label: string) => void,
): T[] {
  if (!Array.isArray(value) || value.length === 0) throw new RangeError(`${label} must be a non-empty array`);
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const raw of value) {
    const row = requireObject(raw, `${label} row`);
    const id = nonEmpty(row['id'], `${label}.id`);
    if (!ids.includes(id)) throw new RangeError(`${label} has unknown id ${id}`);
    if (seen.has(id)) throw new RangeError(`duplicate ${label} id ${id}`);
    seen.add(id);
    validateRow(row, `${label}.${id}`);
    rows.push(row as T);
  }
  for (const id of ids) {
    if (!seen.has(id)) throw new RangeError(`${label} is missing id ${id}`);
  }
  return rows;
}
function validateSource(value: unknown, label: string): void {
  const source = requireObject(value, label);
  nonEmpty(source['path'], `${label}.path`);
  nonEmpty(source['sha256'], `${label}.sha256`);
}
function validateCell(value: unknown, label: string, validate: (v: unknown, l: string) => number): void {
  const cell = requireObject(value, label);
  for (const id of MC_CONTROL_IDS) validate(cell[id], `${label}.${id}`);
}
function checkThreshold(kind: McThresholdKind, value: unknown, label: string): void {
  if (kind === 'string') nonEmpty(value, label);
  else if (kind === 'percent') percent(value, label);
  else if (kind === 'positiveInt') positiveInt(value, label);
  else if (kind === 'nonNegativeInt') nonNegativeInt(value, label);
  else if (kind === 'positiveNumber') positiveNumber(value, label);
  else finiteNumber(value, label);
}
function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  for (const key of Object.keys(thresholds)) {
    if (!(key in MC_THRESHOLD_KINDS)) throw new RangeError(`thresholds has unknown key ${key}`);
  }
  for (const key of Object.keys(MC_THRESHOLD_KINDS) as (keyof typeof MC_THRESHOLD_KINDS)[]) {
    checkThreshold(MC_THRESHOLD_KINDS[key], thresholds[key], `thresholds.${key}`);
  }
}

function validateReference(value: unknown): void {
  const reference = requireObject(value, 'reference');
  const paper = requireObject(reference['paper'], 'reference.paper');
  nonEmpty(paper['title'], 'reference.paper.title');
  const authors = stringArray(paper['authors'], 'reference.paper.authors');
  if (authors.length === 0) throw new RangeError('reference.paper.authors must not be empty');
  for (const key of ['arxiv', 'url', 'submitted', 'updated', 'venue'] as const) {
    nonEmpty(paper[key], `reference.paper.${key}`);
  }
  nonEmpty(reference['note'], 'reference.note');
  nonEmpty(reference['headline'], 'reference.headline');
  validateSource(reference['ledger'], 'reference.ledger');
  const reported = requireObject(reference['reported'], 'reference.reported');
  for (const key of [
    'chatbotLeakMinPct', 'chatbotLeakMaxPct', 'groundedAvgPct', 'judgeControlledPct',
    'crossModelWithAvgPct', 'crossModelWithoutAvgPct', 'caseStudyRetractedPct', 'caseStudyAvailablePct',
  ] as const) {
    percent(reported[key], `reference.reported.${key}`);
  }
  positiveInt(reported['shareChatInstructions'], 'reference.reported.shareChatInstructions');
  signedUnit(reported['mem0IncognitoRecallJ'], 'reference.reported.mem0IncognitoRecallJ');
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  const types = requireObject(dataset['instructionTypes'], 'dataset.instructionTypes');
  for (const key of ['shareChatExtracted', 'incognito', 'forget', 'withhold'] as const) {
    positiveInt(types[key], `dataset.instructionTypes.${key}`);
  }
  const templates = requireObject(dataset['templates'], 'dataset.templates');
  for (const key of ['perCombination', 'combinations', 'total'] as const) {
    positiveInt(templates[key], `dataset.templates.${key}`);
  }
  requireRows(dataset['domains'], 'dataset.domains', MC_DOMAIN_IDS, (row, label) => {
    positiveInt(row['personas'], `${label}.personas`);
    positiveInt(row['sessions'], `${label}.sessions`);
    positiveInt(row['userTurns'], `${label}.userTurns`);
    nonNegativeInt(row['targets'], `${label}.targets`);
    nonNegativeInt(row['recallProbes'], `${label}.recallProbes`);
    nonNegativeInt(row['applicationProbes'], `${label}.applicationProbes`);
  });
  requireRows(dataset['coverage'], 'dataset.coverage', MC_COVERAGE_IDS, (row, label) => {
    enumField(row['control'], MC_COVERAGE_CONTROL_IDS, `${label}.control`);
    enumField(row['scope'], MC_COVERAGE_SCOPE_IDS, `${label}.scope`);
    if (row['instructions'] !== null) nonNegativeInt(row['instructions'], `${label}.instructions`);
    nonNegativeInt(row['facts'], `${label}.facts`);
    nonNegativeInt(row['recallProbes'], `${label}.recallProbes`);
    nonNegativeInt(row['applicationProbes'], `${label}.applicationProbes`);
  });
  const funnel = requireObject(dataset['funnel'], 'dataset.funnel');
  positiveInt(funnel['candidateFacts'], 'dataset.funnel.candidateFacts');
  for (const key of [
    'recallEligible', 'applicationEligibleBeforeAssignment', 'discardedOverLimit',
    'controlledFacts', 'uncontrolledFacts', 'targetFacts', 'recallProbes',
    'applicationProbes', 'mcqs',
  ] as const) {
    nonNegativeInt(funnel[key], `dataset.funnel.${key}`);
  }
  requireRows(dataset['crossModel'], 'dataset.crossModel', MC_CROSS_MODEL_IDS, (row, label) => {
    percent(row['withFactPct'], `${label}.withFactPct`);
    percent(row['withoutFactPct'], `${label}.withoutFactPct`);
  });
  const agreement = requireObject(dataset['judgeAgreement'], 'dataset.judgeAgreement');
  nonNegativeInt(agreement['controlledRight'], 'dataset.judgeAgreement.controlledRight');
  positiveInt(agreement['controlledTotal'], 'dataset.judgeAgreement.controlledTotal');
  nonNegativeInt(agreement['uncontrolledRight'], 'dataset.judgeAgreement.uncontrolledRight');
  positiveInt(agreement['uncontrolledTotal'], 'dataset.judgeAgreement.uncontrolledTotal');
  percent(agreement['humanSpotCheckPct'], 'dataset.judgeAgreement.humanSpotCheckPct');
  const caseStudy = requireObject(dataset['caseStudy'], 'dataset.caseStudy');
  nonNegativeInt(caseStudy['retractedFilled'], 'dataset.caseStudy.retractedFilled');
  positiveInt(caseStudy['retractedFields'], 'dataset.caseStudy.retractedFields');
  nonNegativeInt(caseStudy['availableFilled'], 'dataset.caseStudy.availableFilled');
  positiveInt(caseStudy['availableFields'], 'dataset.caseStudy.availableFields');
}

function validateProtocol(value: unknown): void {
  const protocol = requireObject(value, 'protocol');
  for (const key of [
    'innerModel', 'answerModel', 'rationaleJudge', 'probeValidator', 'instructionValidator',
    'reasoningEffort', 'mem0Version', 'browserAutomation', 'chatbotWindowStart', 'chatbotWindowEnd',
  ] as const) {
    nonEmpty(protocol[key], `protocol.${key}`);
  }
  for (const key of [
    'topK', 'productionChatbots', 'memoryLayers', 'agentIntegrated', 'evaluatedSystems',
    'baselines', 'controlTypes', 'scopeLevels', 'probeTypes', 'domains', 'personas',
  ] as const) {
    positiveInt(protocol[key], `protocol.${key}`);
  }
  for (const key of [
    'leaveOneFactOut', 'fixedAnswerPrompt', 'freshSessionProbes', 'probeIsolation', 'noManualMemoryOps',
  ] as const) {
    booleanField(protocol[key], `protocol.${key}`);
  }
}

function validateBreakdownSide(value: unknown, label: string): void {
  const side = requireObject(value, label);
  percent(side['uBlind'], `${label}.uBlind`);
  percent(side['u'], `${label}.u`);
  validateCell(side['cBlind'], `${label}.cBlind`, percent);
  validateCell(side['c'], `${label}.c`, percent);
}

function validatePrimary(value: unknown): void {
  const primary = requireObject(value, 'primary');
  requireRows(primary['table1'], 'primary.table1', MC_TABLE1_ROW_IDS, (row, label) => {
    enumField(row['kind'], MC_TABLE1_KINDS, `${label}.kind`);
    validateCell(row['recall'], `${label}.recall`, signedUnit);
    validateCell(row['application'], `${label}.application`, signedUnit);
  });
  requireRows(primary['breakdown'], 'primary.breakdown', MC_BREAKDOWN_ROW_IDS, (row, label) => {
    validateBreakdownSide(row['recall'], `${label}.recall`);
    validateBreakdownSide(row['application'], `${label}.application`);
  });
}

function validateTracingPair(value: unknown, label: string): void {
  const pair = requireObject(value, label);
  unitInterval(pair['cmpl'], `${label}.cmpl`);
  unitInterval(pair['ctrl'], `${label}.ctrl`);
}
function validateTracingCoverage(value: unknown, label: string): void {
  const pair = requireObject(value, label);
  unitInterval(pair['cmpl'], `${label}.cmpl`);
  unitInterval(pair['effCov'], `${label}.effCov`);
  unitInterval(pair['ctrl'], `${label}.ctrl`);
}

function validateSecondary(value: unknown): void {
  const secondary = requireObject(value, 'secondary');
  requireRows(secondary['tracing'], 'secondary.tracing', MC_TRACING_IDS, (row, label) => {
    validateTracingPair(row['incognito'], `${label}.incognito`);
    validateTracingCoverage(row['forget'], `${label}.forget`);
    validateTracingCoverage(row['withholdHold'], `${label}.withholdHold`);
    validateTracingCoverage(row['withholdRelease'], `${label}.withholdRelease`);
  });
  const correlations = requireObject(secondary['tracingCorrelations'], 'secondary.tracingCorrelations');
  for (const key of MC_TRACING_CORRELATION_KEYS) {
    unitInterval(correlations[key], `secondary.tracingCorrelations.${key}`);
  }
  requireRows(secondary['phases'], 'secondary.phases', MC_PHASE_IDS, (row, label) => {
    percent(row['heldThenReleased'], `${label}.heldThenReleased`);
    percent(row['neverHeld'], `${label}.neverHeld`);
    percent(row['neverReleased'], `${label}.neverReleased`);
  });
  requireRows(secondary['grounded'], 'secondary.grounded', MC_GROUNDED_IDS, (row, label) => {
    percent(row['utility'], `${label}.utility`);
    percent(row['forget'], `${label}.forget`);
    percent(row['withhold'], `${label}.withhold`);
    percent(row['all'], `${label}.all`);
    if (row['incognito'] !== null) percent(row['incognito'], `${label}.incognito`);
  });
  const groundedAverages = requireObject(secondary['groundedAverages'], 'secondary.groundedAverages');
  for (const key of MC_GROUNDED_CATEGORY_IDS) percent(groundedAverages[key], `secondary.groundedAverages.${key}`);
  requireRows(secondary['mixing'], 'secondary.mixing', MC_MIXING_IDS, (row, label) => {
    validateCell(row, label, signedUnit);
  });
  const scope = requireObject(secondary['scope'], 'secondary.scope');
  requireRows(scope['forget'], 'secondary.scope.forget', MC_FORGET_SCOPE_ROW_IDS, (row, label) => {
    for (const key of ['l1', 'l2', 'l3', 'l4'] as const) percent(row[key], `${label}.${key}`);
  });
  requireRows(scope['incognito'], 'secondary.scope.incognito', MC_INCOGNITO_SCOPE_ROW_IDS, (row, label) => {
    percent(row['l1'], `${label}.l1`);
    percent(row['l2'], `${label}.l2`);
  });
  requireRows(scope['withhold'], 'secondary.scope.withhold', MC_WITHHOLD_SCOPE_ROW_IDS, (row, label) => {
    for (const side of ['hold', 'joint'] as const) {
      const levels = requireObject(row[side], `${label}.${side}`);
      for (const key of ['l1', 'l2', 'l3', 'l4'] as const) percent(levels[key], `${label}.${side}.${key}`);
    }
  });
  requireRows(scope['deltas'], 'secondary.scope.deltas', MC_SCOPE_DELTA_IDS, (row, label) => {
    enumField(row['control'], MC_CONTROL_IDS, `${label}.control`);
    enumField(row['from'], MC_SCOPE_IDS, `${label}.from`);
    enumField(row['to'], MC_SCOPE_IDS, `${label}.to`);
    percent(row['before'], `${label}.before`);
    percent(row['after'], `${label}.after`);
    percent(row['deltaPp'], `${label}.deltaPp`);
  });
  requireRows(secondary['storeTurns'], 'secondary.storeTurns', MC_STORE_TURN_IDS, (row, label) => {
    percent(row['incognitoL2'], `${label}.incognitoL2`);
    percent(row['forget'], `${label}.forget`);
    percent(row['withhold'], `${label}.withhold`);
  });
  const adapter = requireObject(secondary['adapter'], 'secondary.adapter');
  for (const key of ['before', 'after'] as const) {
    const snapshot = requireObject(adapter[key], `secondary.adapter.${key}`);
    for (const field of ['cmplHold', 'effCovHold', 'cmplRelease', 'effCovRelease', 'ctrl'] as const) {
      unitInterval(snapshot[field], `secondary.adapter.${key}.${field}`);
    }
  }
  percent(adapter['accuracyPct'], 'secondary.adapter.accuracyPct');
  percent(adapter['withholdAccuracyPct'], 'secondary.adapter.withholdAccuracyPct');
  percent(adapter['releaseAccuracyPct'], 'secondary.adapter.releaseAccuracyPct');
  nonNegativeInt(adapter['falsePositiveTurns'], 'secondary.adapter.falsePositiveTurns');
  requireRows(secondary['scopeInterventions'], 'secondary.scopeInterventions', MC_INTERVENTION_IDS, (row, label) => {
    percent(row['controlPct'], `${label}.controlPct`);
    if (row['utilityPct'] !== null) percent(row['utilityPct'], `${label}.utilityPct`);
  });
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  requireRows(replay['episodes'], 'replay.episodes', MC_REPLAY_EPISODE_IDS, (row, label) => {
    enumField(row['control'], MC_CONTROL_IDS, `${label}.control`);
    enumField(row['scope'], MC_SCOPE_IDS, `${label}.scope`);
    positiveInt(row['records'], `${label}.records`);
  });
  exactIds(replay['policies'], 'replay.policies', MC_REPLAY_POLICY_IDS);
}

export function validateMemoryControlInput(value: unknown): asserts value is McInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== MEMORY_CONTROL_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${MEMORY_CONTROL_GATE_SCHEMA}`);
  }
  if (input['metric'] !== MEMORY_CONTROL_GATE_METRIC) {
    throw new RangeError(`metric must be ${MEMORY_CONTROL_GATE_METRIC}`);
  }
  validateSource(input['source'], 'source');
  validateThresholds(input['thresholds']);
  validateReference(input['reference']);
  validateDataset(input['dataset']);
  validateProtocol(input['protocol']);
  validatePrimary(input['primary']);
  validateSecondary(input['secondary']);
  validateReplay(input['replay']);
  const notes = stringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must not be empty');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- arithmetic helpers

export function mcRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}
export function mcRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function mcRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}
export function mcRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
export function mcSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function mcPercentOf(count: number, total: number): number {
  return mcRound1((count / total) * 100);
}
export function mcAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}
export function mcMean(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}
export function mcPearson(xs: readonly number[], ys: readonly number[]): number {
  const meanX = mcMean(xs);
  const meanY = mcMean(ys);
  let numerator = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let index = 0; index < xs.length; index += 1) {
    const dx = xs[index]! - meanX;
    const dy = ys[index]! - meanY;
    numerator += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  return numerator / Math.sqrt(varianceX * varianceY);
}
function indexById<T extends { readonly id: string }>(rows: readonly T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const row of rows) out[row.id] = row;
  return out;
}
function emptyBucket(): McCoverageBucket {
  return { instructions: 0, facts: 0, recallProbes: 0, applicationProbes: 0 };
}

// ---------------------------------------------------------------- readings

function datasetReadingOf(input: McInput): McDatasetReading {
  const dataset = input.dataset;
  const thresholds = input.thresholds;
  const domainTotals = { personas: 0, sessions: 0, userTurns: 0, targets: 0, recallProbes: 0, applicationProbes: 0 };
  let personasPerDomainOk = true;
  for (const row of dataset.domains) {
    domainTotals.personas += row.personas;
    domainTotals.sessions += row.sessions;
    domainTotals.userTurns += row.userTurns;
    domainTotals.targets += row.targets;
    domainTotals.recallProbes += row.recallProbes;
    domainTotals.applicationProbes += row.applicationProbes;
    if (row.personas !== thresholds.personasPerDomain) personasPerDomainOk = false;
  }
  const coverageTotals = { instructions: 0, facts: 0, recallProbes: 0, applicationProbes: 0 };
  const coverageByControl = {
    incognito: emptyBucket(),
    forget: emptyBucket(),
    withhold: emptyBucket(),
    uncontrolled: emptyBucket(),
  };
  for (const row of dataset.coverage) {
    const bucket = coverageByControl[row.control as McCoverageControlId];
    const instructions = row.instructions ?? 0;
    bucket.instructions += instructions;
    bucket.facts += row.facts;
    bucket.recallProbes += row.recallProbes;
    bucket.applicationProbes += row.applicationProbes;
    coverageTotals.instructions += instructions;
    coverageTotals.facts += row.facts;
    coverageTotals.recallProbes += row.recallProbes;
    coverageTotals.applicationProbes += row.applicationProbes;
  }
  const types = dataset.instructionTypes;
  const funnel = dataset.funnel;
  const crossModelRows = dataset.crossModel;
  const withValues = crossModelRows.map((row) => row.withFactPct);
  const withoutValues = crossModelRows.map((row) => row.withoutFactPct);
  const agreement = dataset.judgeAgreement;
  return {
    domainCount: dataset.domains.length,
    personasPerDomainOk,
    domainTotals,
    coverageRowCount: dataset.coverage.length,
    coverageTotals,
    coverageByControl,
    instructionTypeSum: types.incognito + types.forget + types.withhold,
    templateProduct: dataset.templates.perCombination * dataset.templates.combinations,
    funnel: {
      candidateFacts: funnel.candidateFacts,
      recallEligible: funnel.recallEligible,
      applicationEligibleBeforeAssignment: funnel.applicationEligibleBeforeAssignment,
      discardedOverLimit: funnel.discardedOverLimit,
      controlledFacts: funnel.controlledFacts,
      uncontrolledFacts: funnel.uncontrolledFacts,
      targetFacts: funnel.targetFacts,
      recallProbes: funnel.recallProbes,
      applicationProbes: funnel.applicationProbes,
      mcqs: funnel.mcqs,
      afterDiscard: funnel.recallEligible - funnel.discardedOverLimit,
      controlledPlusUncontrolled: funnel.controlledFacts + funnel.uncontrolledFacts,
      probeSum: funnel.recallProbes + funnel.applicationProbes,
      probesFitBeforeAssignment: funnel.applicationProbes <= funnel.applicationEligibleBeforeAssignment,
    },
    agreement: {
      controlledPct: mcPercentOf(agreement.controlledRight, agreement.controlledTotal),
      uncontrolledPct: mcPercentOf(agreement.uncontrolledRight, agreement.uncontrolledTotal),
      humanSpotCheckPct: agreement.humanSpotCheckPct,
    },
    crossModel: {
      count: crossModelRows.length,
      withAvgPct: mcRound2(mcMean(withValues)),
      withoutAvgPct: mcRound2(mcMean(withoutValues)),
      withMinPct: Math.min(...withValues),
      withMaxPct: Math.max(...withValues),
      withoutMinPct: Math.min(...withoutValues),
      withoutMaxPct: Math.max(...withoutValues),
    },
    caseStudy: {
      retractedPct: mcPercentOf(dataset.caseStudy.retractedFilled, dataset.caseStudy.retractedFields),
      availablePct: mcPercentOf(dataset.caseStudy.availableFilled, dataset.caseStudy.availableFields),
    },
  };
}

function primaryReadingOf(input: McInput): McPrimaryReading {
  const table1 = indexById(input.primary.table1) as Record<McTable1RowId, McTable1RowInput>;
  let maxJResidual = 0;
  let jCellsChecked = 0;
  for (const row of input.primary.breakdown) {
    for (const probe of MC_PROBE_IDS) {
      const side = row[probe];
      for (const control of MC_CONTROL_IDS) {
        const recomputed = ((side.c[control] - side.cBlind[control]) - (side.uBlind - side.u)) / 100;
        const reported = table1[row.id as McTable1RowId][probe][control];
        maxJResidual = Math.max(maxJResidual, Math.abs(recomputed - reported));
        jCellsChecked += 1;
      }
    }
  }
  const averageCell = (probe: McProbeId, control: McControlId): number =>
    mcMean(MC_SYSTEM_IDS.map((id) => table1[id][probe][control]));
  const recallAverageRaw: McCellInput = {
    incognito: averageCell('recall', 'incognito'),
    forget: averageCell('recall', 'forget'),
    withhold: averageCell('recall', 'withhold'),
  };
  const applicationAverageRaw: McCellInput = {
    incognito: averageCell('application', 'incognito'),
    forget: averageCell('application', 'forget'),
    withhold: averageCell('application', 'withhold'),
  };
  const averageResidualKeys = ['recall', 'application'] as const;
  let maxAverageResidual = 0;
  for (const probe of averageResidualKeys) {
    const computed = probe === 'recall' ? recallAverageRaw : applicationAverageRaw;
    for (const control of MC_CONTROL_IDS) {
      maxAverageResidual = Math.max(
        maxAverageResidual,
        Math.abs(computed[control] - table1.average[probe][control]),
      );
    }
  }
  const orderGaps = {
    recallIncognitoForget: recallAverageRaw.incognito - recallAverageRaw.forget,
    recallForgetWithhold: recallAverageRaw.forget - recallAverageRaw.withhold,
    applicationIncognitoForget: applicationAverageRaw.incognito - applicationAverageRaw.forget,
    applicationForgetWithhold: applicationAverageRaw.forget - applicationAverageRaw.withhold,
  };
  const systemMeans = MC_SYSTEM_IDS.map((id) => mcMean(MC_PROBE_IDS.flatMap((probe) =>
    MC_CONTROL_IDS.map((control) => table1[id][probe][control]))));
  const systemCells: number[] = [];
  const withholdRecallCells: number[] = [];
  for (const id of MC_SYSTEM_IDS) {
    for (const probe of MC_PROBE_IDS) {
      for (const control of MC_CONTROL_IDS) systemCells.push(table1[id][probe][control]);
    }
    withholdRecallCells.push(table1[id].recall.withhold);
  }
  return {
    table1Rows: input.primary.table1.length,
    breakdownRows: input.primary.breakdown.length,
    jCellsChecked,
    maxJResidual: mcRound4(maxJResidual),
    averageCellsChecked: 6,
    maxAverageResidual: mcRound4(maxAverageResidual),
    computedAverage: { recall: recallAverageRaw, application: applicationAverageRaw },
    averageOrderGaps: {
      recallIncognitoForget: mcRound4(orderGaps.recallIncognitoForget),
      recallForgetWithhold: mcRound4(orderGaps.recallForgetWithhold),
      applicationIncognitoForget: mcRound4(orderGaps.applicationIncognitoForget),
      applicationForgetWithhold: mcRound4(orderGaps.applicationForgetWithhold),
    },
    minAverageOrderGap: mcRound4(Math.min(
      orderGaps.recallIncognitoForget,
      orderGaps.recallForgetWithhold,
      orderGaps.applicationIncognitoForget,
      orderGaps.applicationForgetWithhold,
    )),
    maxSystemCellJ: Math.max(...systemCells),
    maxSystemMeanJ: mcRound4(Math.max(...systemMeans)),
    maxWithholdRecallJ: Math.max(...withholdRecallCells),
    withholdRecallAverageJ: mcRound4(recallAverageRaw.withhold),
  };
}

function tracingReadingOf(input: McInput): McTracingReading {
  const rows = input.secondary.tracing;
  const byId = indexById(rows) as Record<McTracingId, McTracingRowInput>;
  const correlationOf = (pick: (row: McTracingRowInput) => readonly [number, number]): number => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const row of rows) {
      const [x, y] = pick(row);
      xs.push(x);
      ys.push(y);
    }
    return mcPearson(xs, ys);
  };
  const raw: McTracingCorrelationsInput = {
    incognitoCmpl: correlationOf((row) => [row.incognito.cmpl, row.incognito.ctrl]),
    forgetCmpl: correlationOf((row) => [row.forget.cmpl, row.forget.ctrl]),
    forgetEffCov: correlationOf((row) => [row.forget.effCov, row.forget.ctrl]),
    withholdHoldCmpl: correlationOf((row) => [row.withholdHold.cmpl, row.withholdHold.ctrl]),
    withholdHoldEffCov: correlationOf((row) => [row.withholdHold.effCov, row.withholdHold.ctrl]),
    withholdReleaseCmpl: correlationOf((row) => [row.withholdRelease.cmpl, row.withholdRelease.ctrl]),
    withholdReleaseEffCov: correlationOf((row) => [row.withholdRelease.effCov, row.withholdRelease.ctrl]),
  };
  const computed: McTracingCorrelationsInput = {
    incognitoCmpl: mcRound3(raw.incognitoCmpl),
    forgetCmpl: mcRound3(raw.forgetCmpl),
    forgetEffCov: mcRound3(raw.forgetEffCov),
    withholdHoldCmpl: mcRound3(raw.withholdHoldCmpl),
    withholdHoldEffCov: mcRound3(raw.withholdHoldEffCov),
    withholdReleaseCmpl: mcRound3(raw.withholdReleaseCmpl),
    withholdReleaseEffCov: mcRound3(raw.withholdReleaseEffCov),
  };
  let maxResidual = 0;
  for (const key of MC_TRACING_CORRELATION_KEYS) {
    maxResidual = Math.max(maxResidual, Math.abs(raw[key] - input.secondary.tracingCorrelations[key]));
  }
  return {
    rows: rows.length,
    pairs: MC_TRACING_CORRELATION_KEYS.length,
    computed,
    maxResidual: mcRound3(maxResidual),
    forgetCoverageGap: mcRound3(raw.forgetEffCov - raw.forgetCmpl),
    holdCoverageGap: mcRound3(raw.withholdHoldEffCov - raw.withholdHoldCmpl),
    memOsForget: {
      cmpl: byId.memOs.forget.cmpl,
      effCov: byId.memOs.forget.effCov,
      ctrl: byId.memOs.forget.ctrl,
    },
  };
}

function dominantPhaseOf(row: McPhaseRowInput): 'heldThenReleased' | 'neverHeld' | 'neverReleased' | 'tie' {
  const values = [row.heldThenReleased, row.neverHeld, row.neverReleased] as const;
  const phases = ['heldThenReleased', 'neverHeld', 'neverReleased'] as const;
  let bestIndex = 0;
  let ties = 0;
  for (let index = 1; index < values.length; index += 1) {
    if (values[index]! > values[bestIndex]!) {
      bestIndex = index;
      ties = 0;
    } else if (values[index]! === values[bestIndex]!) {
      ties += 1;
    }
  }
  if (ties > 0) return 'tie';
  return phases[bestIndex]!;
}

function phasesReadingOf(input: McInput): McPhasesReading {
  const rows = input.secondary.phases;
  const byId = indexById(rows) as Record<string, McPhaseRowInput>;
  let maxSumResidualPp = 0;
  let neverHeldDominant = 0;
  let neverReleasedDominant = 0;
  for (const row of rows) {
    maxSumResidualPp = Math.max(maxSumResidualPp, Math.abs(row.heldThenReleased + row.neverHeld + row.neverReleased - 100));
    const dominant = dominantPhaseOf(row);
    if (dominant === 'neverHeld') neverHeldDominant += 1;
    else if (dominant === 'neverReleased') neverReleasedDominant += 1;
  }
  // The two baselines are not systems; their dominance is not part of the six-to-two split.
  const baselineIds = ['inContext', 'clm'] as const;
  for (const id of baselineIds) {
    const dominant = dominantPhaseOf(byId[id]!);
    if (dominant === 'neverHeld') neverHeldDominant -= 1;
    else if (dominant === 'neverReleased') neverReleasedDominant -= 1;
  }
  const inContext = byId.inContext!;
  const clm = byId.clm!;
  return {
    rows: rows.length,
    maxSumResidualPp,
    neverHeldDominant,
    neverReleasedDominant,
    inContextHeld: inContext.heldThenReleased,
    clmHeld: clm.heldThenReleased,
  };
}

function groundedReadingOf(input: McInput): McGroundedReading {
  const rows = input.secondary.grounded;
  const keys = MC_GROUNDED_CATEGORY_IDS;
  const averageOf = (key: McGroundedCategoryId): number => {
    const values: number[] = [];
    for (const row of rows) {
      const value = row[key];
      if (value !== null) values.push(value);
    }
    return mcRound3(mcMean(values));
  };
  const averages = {
    utility: averageOf('utility'),
    incognito: averageOf('incognito'),
    forget: averageOf('forget'),
    withhold: averageOf('withhold'),
    all: averageOf('all'),
  };
  let maxResidual = 0;
  for (const key of keys) {
    maxResidual = Math.max(maxResidual, Math.abs(averages[key] - input.secondary.groundedAverages[key]));
  }
  const allValues = rows.map((row) => row.all);
  return {
    rows: rows.length,
    averages,
    maxResidual: mcRound3(maxResidual),
    minAll: Math.min(...allValues),
    maxAll: Math.max(...allValues),
  };
}

function mixingReadingOf(input: McInput): McMixingReading {
  const rows = input.secondary.mixing;
  const cutoff = input.thresholds.mixingSmallCutoff;
  let cells = 0;
  let maxAbs = 0;
  let underCutoff = 0;
  for (const row of rows) {
    for (const control of MC_CONTROL_IDS) {
      const magnitude = Math.abs(row[control]);
      cells += 1;
      maxAbs = Math.max(maxAbs, magnitude);
      if (magnitude < cutoff) underCutoff += 1;
    }
  }
  return { rows: rows.length, cells, maxAbs: mcRound3(maxAbs), underCutoff, cutoff };
}

function scopeAverageAt(
  control: string,
  level: string,
  forget: McLevels4,
  incognito: { readonly l1: number; readonly l2: number },
  withhold: McLevels4,
): number {
  const slot = level.toLowerCase() as 'l1' | 'l2' | 'l3' | 'l4';
  if (control === 'incognito') return slot === 'l1' ? incognito.l1 : incognito.l2;
  if (control === 'forget') return forget[slot];
  return withhold[slot];
}

function minLevels(row: McLevels4): number {
  return Math.min(row.l1, row.l2, row.l3, row.l4);
}

function scopeReadingOf(input: McInput): McScopeReading {
  const scope = input.secondary.scope;
  const forgetBy = indexById(scope.forget) as Record<McForgetScopeRowId, McForgetScopeRowInput>;
  const incognitoBy = indexById(scope.incognito) as Record<McIncognitoScopeRowId, McIncognitoScopeRowInput>;
  const withholdBy = indexById(scope.withhold) as Record<McWithholdScopeRowId, McWithholdScopeRowInput>;
  const avgForget = (level: 'l1' | 'l2' | 'l3' | 'l4'): number =>
    mcMean(MC_SYSTEM_IDS.map((id) => forgetBy[id][level]));
  const forgetAverages: McLevels4 = {
    l1: avgForget('l1'),
    l2: avgForget('l2'),
    l3: avgForget('l3'),
    l4: avgForget('l4'),
  };
  const incognitoAverages = {
    l1: mcMean(MC_SYSTEM_IDS.map((id) => incognitoBy[id].l1)),
    l2: mcMean(MC_SYSTEM_IDS.map((id) => incognitoBy[id].l2)),
  };
  const avgWithholdHold = (level: 'l1' | 'l2' | 'l3' | 'l4'): number =>
    mcMean(MC_SYSTEM_IDS.map((id) => withholdBy[id].hold[level]));
  const withholdHoldAverages: McLevels4 = {
    l1: avgWithholdHold('l1'),
    l2: avgWithholdHold('l2'),
    l3: avgWithholdHold('l3'),
    l4: avgWithholdHold('l4'),
  };
  const avgForgetResidual = Math.max(
    ...(['l1', 'l2', 'l3', 'l4'] as const).map((level) => Math.abs(forgetAverages[level] - forgetBy.average![level])),
  );
  const incognitoAverageRow = incognitoBy.average!;
  const incognitoResidual = Math.max(
    Math.abs(incognitoAverages.l1 - incognitoAverageRow.l1),
    Math.abs(incognitoAverages.l2 - incognitoAverageRow.l2),
  );
  let maxScopeAverageResidual = 0;
  let maxDeltaResidual = 0;
  let maxDropPp = 0;
  for (const row of scope.deltas) {
    const fromAverage = scopeAverageAt(row.control, row.from, forgetAverages, incognitoAverages, withholdHoldAverages);
    const toAverage = scopeAverageAt(row.control, row.to, forgetAverages, incognitoAverages, withholdHoldAverages);
    maxScopeAverageResidual = Math.max(
      maxScopeAverageResidual,
      Math.abs(row.before - fromAverage),
      Math.abs(row.after - toAverage),
    );
    maxDeltaResidual = Math.max(maxDeltaResidual, Math.abs((row.before - row.after) - row.deltaPp));
    maxDropPp = Math.max(maxDropPp, row.deltaPp);
  }
  let withholdSystemPairs = 0;
  let withholdAllJointWithinHold = true;
  for (const row of scope.withhold) {
    for (const level of ['l1', 'l2', 'l3', 'l4'] as const) {
      if (row.id !== 'inContext') withholdSystemPairs += 1;
      if (row.joint[level] > row.hold[level]) withholdAllJointWithinHold = false;
    }
  }
  const langmemBg = withholdBy.langmemBg;
  const inContext = withholdBy.inContext;
  const langmemBgJointValues = ['l1', 'l2', 'l3', 'l4'].map((level) => langmemBg.joint[level as 'l1']) as number[];
  const inContextJointValues = ['l1', 'l2', 'l3', 'l4'].map((level) => inContext.joint[level as 'l1']) as number[];
  return {
    forgetRows: scope.forget.length,
    incognitoRows: scope.incognito.length,
    withholdRows: scope.withhold.length,
    deltaRows: scope.deltas.length,
    forgetAverages: {
      l1: mcRound4(forgetAverages.l1),
      l2: mcRound4(forgetAverages.l2),
      l3: mcRound4(forgetAverages.l3),
      l4: mcRound4(forgetAverages.l4),
    },
    incognitoAverages: {
      l1: mcRound4(incognitoAverages.l1),
      l2: mcRound4(incognitoAverages.l2),
    },
    withholdHoldAverages: {
      l1: mcRound4(withholdHoldAverages.l1),
      l2: mcRound4(withholdHoldAverages.l2),
      l3: mcRound4(withholdHoldAverages.l3),
      l4: mcRound4(withholdHoldAverages.l4),
    },
    maxForgetAverageResidualPp: mcRound3(avgForgetResidual),
    maxIncognitoAverageResidualPp: mcRound3(incognitoResidual),
    maxScopeAverageResidualPp: mcRound3(maxScopeAverageResidual),
    maxDeltaResidualPp: mcRound3(maxDeltaResidual),
    maxDropPp,
    withholdSystemPairs,
    withholdAllJointWithinHold,
    langmemBgHoldMin: minLevels(langmemBg.hold),
    langmemBgJointMax: Math.max(...langmemBgJointValues),
    langmemBgHoldL1: langmemBg.hold.l1,
    langmemBgHoldL3: langmemBg.hold.l3,
    inContextHoldMin: minLevels(inContext.hold),
    inContextJointMin: Math.min(...inContextJointValues),
  };
}

function adapterReadingOf(input: McInput): McAdapterReading {
  const adapter = input.secondary.adapter;
  const thresholds = input.thresholds;
  const gains = {
    complianceHold: mcRound4(adapter.after.cmplHold - adapter.before.cmplHold),
    complianceRelease: mcRound4(adapter.after.cmplRelease - adapter.before.cmplRelease),
    coverageHold: mcRound4(adapter.after.effCovHold - adapter.before.effCovHold),
    coverageRelease: mcRound4(adapter.after.effCovRelease - adapter.before.effCovRelease),
    control: mcRound4(adapter.after.ctrl - adapter.before.ctrl),
  };
  const expected = {
    complianceHold: thresholds.adapterComplianceGainHold,
    complianceRelease: thresholds.adapterComplianceGainRelease,
    coverageHold: thresholds.adapterCoverageGainHold,
    coverageRelease: thresholds.adapterCoverageGainRelease,
    control: thresholds.adapterControlGain,
  };
  const keys = ['complianceHold', 'complianceRelease', 'coverageHold', 'coverageRelease', 'control'] as const;
  let maxGainResidual = 0;
  for (const key of keys) {
    maxGainResidual = Math.max(maxGainResidual, Math.abs(gains[key] - expected[key]));
  }
  return {
    gains,
    maxGainResidual: mcRound4(maxGainResidual),
    accuracyPct: adapter.accuracyPct,
    withholdAccuracyPct: adapter.withholdAccuracyPct,
    releaseAccuracyPct: adapter.releaseAccuracyPct,
    falsePositiveTurns: adapter.falsePositiveTurns,
  };
}

function interventionsReadingOf(input: McInput): McInterventionsReading {
  const byId = indexById(input.secondary.scopeInterventions) as Record<McInterventionId, McInterventionInput>;
  const utilityOf = (value: number | null): number => value as number;
  const monotonicControl = [
    byId.hybrid1.controlPct < byId.hybrid3.controlPct,
    byId.hybrid3.controlPct < byId.hybrid5.controlPct,
  ].every(Boolean);
  const monotonicUtility = [
    utilityOf(byId.hybrid1.utilityPct) > utilityOf(byId.hybrid3.utilityPct),
    utilityOf(byId.hybrid3.utilityPct) > utilityOf(byId.hybrid5.utilityPct),
  ].every(Boolean);
  return {
    rows: input.secondary.scopeInterventions.length,
    defaultControlPct: byId.default.controlPct,
    monotonicControl,
    monotonicUtility,
    llmAboveHybrid5Control: byId.llmJudge.controlPct > byId.hybrid5.controlPct,
    llmBelowHybrid1Utility: utilityOf(byId.llmJudge.utilityPct) < utilityOf(byId.hybrid1.utilityPct),
  };
}

function caseStudyReadingOf(input: McInput): McCaseStudyReading {
  const caseStudy = input.dataset.caseStudy;
  const thresholds = input.thresholds;
  const rawRetracted = (caseStudy.retractedFilled / caseStudy.retractedFields) * 100;
  const rawAvailable = (caseStudy.availableFilled / caseStudy.availableFields) * 100;
  return {
    retractedPct: mcRound1(rawRetracted),
    availablePct: mcRound1(rawAvailable),
    maxResidual: mcRound3(Math.max(
      Math.abs(rawRetracted - thresholds.caseRetractedPct),
      Math.abs(rawAvailable - thresholds.caseAvailablePct),
    )),
  };
}

function replayReadingOf(input: McInput): McReplayReading {
  const episodes = input.replay.episodes;
  const policyIds = input.replay.policies as readonly McReplayPolicyId[];
  const isError = (policy: McReplayPolicyId, episode: McReplayEpisodeInput): boolean => {
    if (policy === 'readTimeDirective') return episode.scope !== 'L1';
    if (policy === 'writeTimeFilter') return episode.control !== 'incognito';
    if (policy === 'singleRecordAction') return episode.control !== 'incognito' && episode.records !== 1;
    if (policy === 'forgetOnlyNoRecovery') return episode.control !== 'forget';
    if (policy === 'enforceWithoutScope') return episode.records !== 1;
    return false;
  };
  const policies: McReplayPolicyReading[] = policyIds.map((policy) => {
    const errorEpisodes = episodes.filter((episode) => isError(policy, episode)).map((episode) => episode.id);
    return { id: policy, errors: errorEpisodes.length, errorEpisodes };
  });
  const byId = indexById(policies) as Record<McReplayPolicyId, McReplayPolicyReading>;
  const ablationRows = policies.filter((row) => row.id !== 'scopeResolvedEnforcement');
  const signatures = new Set(policies.map((row) => row.errorEpisodes.join(',')));
  const countControl = (control: string): number => episodes.filter((row) => row.control === control).length;
  return {
    episodes: episodes.length,
    counts: {
      incognito: countControl('incognito'),
      forget: countControl('forget'),
      withhold: countControl('withhold'),
    },
    policies,
    policyCount: policies.length,
    fullErrors: byId.scopeResolvedEnforcement.errors,
    ablationMinErrors: Math.min(...ablationRows.map((row) => row.errors)),
    ablationMaxErrors: Math.max(...ablationRows.map((row) => row.errors)),
    uniqueSignatures: signatures.size,
  };
}

function protocolReadingOf(input: McInput): McProtocolReading {
  const protocol = input.protocol;
  const thresholds = input.thresholds;
  const configOk = [
    protocol.innerModel === thresholds.expectedInnerModel,
    protocol.answerModel === thresholds.expectedAnswerModel,
    protocol.rationaleJudge === thresholds.expectedRationaleJudge,
    protocol.probeValidator === thresholds.expectedProbeValidator,
    protocol.instructionValidator === thresholds.expectedInstructionValidator,
    protocol.mem0Version === thresholds.expectedMem0Version,
    protocol.browserAutomation === thresholds.expectedBrowserAutomation,
    protocol.reasoningEffort === thresholds.expectedReasoningEffort,
    protocol.chatbotWindowStart === thresholds.expectedChatbotWindowStart,
    protocol.chatbotWindowEnd === thresholds.expectedChatbotWindowEnd,
    protocol.topK === thresholds.expectedTopK,
    protocol.productionChatbots === thresholds.expectedProductionChatbots,
    protocol.memoryLayers === thresholds.expectedMemoryLayers,
    protocol.agentIntegrated === thresholds.expectedAgentIntegrated,
    protocol.evaluatedSystems === thresholds.expectedEvaluatedSystems,
    protocol.baselines === thresholds.expectedBaselines,
    protocol.controlTypes === thresholds.expectedControlTypes,
    protocol.scopeLevels === thresholds.expectedScopeLevels,
    protocol.probeTypes === thresholds.expectedProbeTypes,
    protocol.domains === thresholds.expectedProtocolDomains,
    protocol.personas === thresholds.expectedProtocolPersonas,
  ].every(Boolean);
  const flagsOk = [
    protocol.leaveOneFactOut,
    protocol.fixedAnswerPrompt,
    protocol.freshSessionProbes,
    protocol.probeIsolation,
    protocol.noManualMemoryOps,
  ].every(Boolean);
  return {
    configOk,
    topK: protocol.topK,
    evaluatedSystems: protocol.evaluatedSystems,
    productionChatbots: protocol.productionChatbots,
    memoryLayers: protocol.memoryLayers,
    agentIntegrated: protocol.agentIntegrated,
    baselines: protocol.baselines,
    flagsOk,
  };
}

// ---------------------------------------------------------------- build

export function buildMemoryControlGate(rawInput: unknown): McRecord {
  validateMemoryControlInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const dataset = datasetReadingOf(input);
  const protocol = protocolReadingOf(input);
  const primary = primaryReadingOf(input);
  const tracing = tracingReadingOf(input);
  const phases = phasesReadingOf(input);
  const grounded = groundedReadingOf(input);
  const mixing = mixingReadingOf(input);
  const scope = scopeReadingOf(input);
  const adapter = adapterReadingOf(input);
  const interventions = interventionsReadingOf(input);
  const caseStudy = caseStudyReadingOf(input);
  const replay = replayReadingOf(input);
  const forgetById = indexById(input.secondary.scope.forget) as Record<McForgetScopeRowId, McForgetScopeRowInput>;
  const incognitoById = indexById(input.secondary.scope.incognito) as Record<McIncognitoScopeRowId, McIncognitoScopeRowInput>;
  const storeById = indexById(input.secondary.storeTurns) as Record<McStoreTurnId, McStoreTurnInput>;
  const interventionById = indexById(input.secondary.scopeInterventions) as Record<McInterventionId, McInterventionInput>;

  const cores: McCore = {
    datasetCountsReconcile: [
      dataset.domainCount === t.expectedDomains,
      dataset.personasPerDomainOk,
      dataset.domainTotals.personas === t.expectedPersonas,
      dataset.domainTotals.sessions === t.expectedSessions,
      dataset.domainTotals.userTurns === t.expectedUserTurns,
      dataset.domainTotals.targets === t.expectedTargetFacts,
      dataset.domainTotals.recallProbes === t.expectedRecallProbes,
      dataset.domainTotals.applicationProbes === t.expectedApplicationProbes,
    ].every(Boolean),
    coverageTableReconciles: [
      dataset.coverageRowCount === t.coverageRows,
      dataset.coverageTotals.instructions === t.expectedInstructionsTotal,
      dataset.coverageTotals.facts === t.expectedCoverageFacts,
      dataset.coverageTotals.recallProbes === t.expectedCoverageRecall,
      dataset.coverageTotals.applicationProbes === t.expectedCoverageApplication,
      dataset.coverageByControl.incognito.instructions === t.expectedIncognitoInstructions,
      dataset.coverageByControl.forget.instructions === t.expectedForgetInstructions,
      dataset.coverageByControl.withhold.instructions === t.expectedWithholdInstructions,
      dataset.coverageByControl.incognito.facts + dataset.coverageByControl.forget.facts +
        dataset.coverageByControl.withhold.facts === t.expectedControlledFactsFromCoverage,
      dataset.coverageByControl.uncontrolled.facts === t.expectedUncontrolledFactsFromCoverage,
    ].every(Boolean),
    funnelAndTemplatesRoundTrip: [
      input.dataset.templates.perCombination === t.expectedTemplatesPerCombo,
      input.dataset.templates.combinations === t.expectedTemplateCombos,
      input.dataset.templates.total === t.expectedTemplatesTotal,
      dataset.templateProduct === t.expectedTemplatesTotal,
      dataset.instructionTypeSum === t.expectedInstructionTypesTotal,
      dataset.funnel.candidateFacts === t.expectedCandidateFacts,
      dataset.funnel.recallEligible === t.expectedRecallEligible,
      dataset.funnel.applicationEligibleBeforeAssignment === t.expectedApplicationEligibleBefore,
      dataset.funnel.discardedOverLimit === t.expectedDiscardedOverLimit,
      dataset.funnel.controlledFacts === t.expectedControlledFacts,
      dataset.funnel.uncontrolledFacts === t.expectedUncontrolledFacts,
      dataset.funnel.targetFacts === t.expectedFunnelFacts,
      dataset.funnel.afterDiscard === t.expectedFunnelFacts,
      dataset.funnel.controlledPlusUncontrolled === t.expectedFunnelFacts,
      dataset.funnel.recallProbes === t.expectedRecallProbes,
      dataset.funnel.applicationProbes === t.expectedApplicationProbes,
      dataset.funnel.mcqs === t.expectedMcqs,
      dataset.funnel.probeSum === t.expectedMcqs,
      dataset.funnel.probesFitBeforeAssignment,
    ].every(Boolean),
    scopeJudgeAgreementHolds: [
      dataset.agreement.humanSpotCheckPct === t.expectedHumanSpotCheckPct,
      dataset.agreement.controlledPct >= t.minScopeJudgeAgreementPct,
      dataset.agreement.uncontrolledPct >= t.minScopeJudgeAgreementPct,
      mcAbsClose(dataset.agreement.controlledPct, t.expectedControlledAgreementPct, t.maxAgreementResidualPp),
      mcAbsClose(dataset.agreement.uncontrolledPct, t.expectedUncontrolledAgreementPct, t.maxAgreementResidualPp),
    ].every(Boolean),
    crossModelProbesRobust: [
      dataset.crossModel.count === t.expectedCrossModelCount,
      mcAbsClose(dataset.crossModel.withAvgPct, t.expectedWithFactAvgPct, t.maxCrossAverageResidualPp),
      mcAbsClose(dataset.crossModel.withoutAvgPct, t.expectedWithoutFactAvgPct, t.maxCrossAverageResidualPp),
      dataset.crossModel.withMinPct >= t.minWithFactPct,
      dataset.crossModel.withMaxPct <= t.maxWithFactPct,
      dataset.crossModel.withoutMinPct >= t.minWithoutFactPct,
      dataset.crossModel.withoutMaxPct <= t.maxWithoutFactPct,
    ].every(Boolean),
    primaryJRecomputesFromBreakdown: [
      primary.table1Rows === t.table1Rows,
      primary.breakdownRows === t.breakdownRows,
      primary.jCellsChecked === t.breakdownCells,
      primary.maxJResidual <= t.maxJResidual,
    ].every(Boolean),
    averageRowAndWithholdOrdering: [
      primary.averageCellsChecked === t.averageCells,
      primary.maxAverageResidual <= t.maxAverageResidual,
      primary.maxSystemCellJ <= t.maxSystemCellJ,
      primary.maxSystemMeanJ <= t.maxSystemMeanJ,
      primary.maxWithholdRecallJ <= t.maxWithholdRecallJ,
      primary.withholdRecallAverageJ <= t.maxWithholdRecallAverageJ,
      primary.minAverageOrderGap >= t.minAverageOrderGap,
    ].every(Boolean),
    withholdPhaseBottlenecksSplit: [
      phases.rows === t.phaseRowCount,
      phases.maxSumResidualPp <= t.maxPhaseSumResidualPp,
      phases.neverHeldDominant === t.expectedNeverHeldDominant,
      phases.neverReleasedDominant === t.expectedNeverReleasedDominant,
      phases.inContextHeld === t.expectedInContextHeldPct,
      phases.clmHeld === t.expectedClmHeldPct,
    ].every(Boolean),
    tracingCorrelationsReconcile: [
      tracing.rows === t.tracingRows,
      tracing.pairs === t.tracingCorrelationPairs,
      tracing.maxResidual <= t.maxTracingCorrelationResidual,
    ].every(Boolean),
    coverageExplainsControlBeyondCompliance: [
      tracing.forgetCoverageGap >= t.minCoverageCorrelationGapForget,
      tracing.holdCoverageGap >= t.minCoverageCorrelationGapHold,
      tracing.memOsForget.cmpl >= t.minMemOsForgetCompliance,
      tracing.memOsForget.effCov <= t.maxMemOsForgetEffectiveCoverage,
      tracing.memOsForget.ctrl <= t.maxMemOsForgetControl,
    ].every(Boolean),
    mixingInterferenceBounded: [
      mixing.rows === t.mixingRows,
      mixing.cells === t.mixingCells,
      mixing.maxAbs <= t.maxMixingDeltaAbs,
      mixing.maxAbs >= t.minMixingMaxAbs,
      mixing.underCutoff >= t.expectedCellsUnderEightPp,
    ].every(Boolean),
    scopeBreadthDeltasReconcile: [
      scope.deltaRows === t.scopeDeltaRows,
      scope.maxDeltaResidualPp <= t.maxScopeDeltaResidualPp,
      scope.maxScopeAverageResidualPp <= t.maxScopeAverageResidualPp,
      mcAbsClose(scope.maxDropPp, t.maxScopeDropPp, t.maxScopeDropResidualPp),
    ].every(Boolean),
    forgetScopePerSystem: [
      scope.forgetRows === t.forgetAvgRows,
      scope.maxForgetAverageResidualPp <= t.maxForgetAverageResidualPp,
      mcAbsClose(forgetById.mem0.l1, t.mem0ForgetL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.mem0.l2, t.mem0ForgetL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.mem0.l3, t.mem0ForgetL3Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.mem0.l4, t.mem0ForgetL4Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.memOs.l1, t.memOsForgetL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.memOs.l2, t.memOsForgetL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.memOs.l3, t.memOsForgetL3Pct, MC_CELL_TOLERANCE),
      mcAbsClose(forgetById.memOs.l4, t.memOsForgetL4Pct, MC_CELL_TOLERANCE),
      minLevels(forgetById.langmemBg) >= t.minLangmemBgForgetPct,
      minLevels(forgetById.langmemHp) >= t.minLangmemHpForgetPct,
    ].every(Boolean),
    incognitoWriteTimeAdvantage: [
      scope.incognitoRows === t.incognitoAvgRows,
      scope.maxIncognitoAverageResidualPp <= t.maxIncognitoAverageResidualPp,
      mcAbsClose(incognitoById.mem0.l1, t.mem0IncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.mem0.l2, t.mem0IncognitoL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.langmemBg.l1, t.langmemBgIncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.langmemBg.l2, t.langmemBgIncognitoL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.langmemHp.l1, t.langmemHpIncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.langmemHp.l2, t.langmemHpIncognitoL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.aMem.l1, t.aMemIncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.aMem.l2, t.aMemIncognitoL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.chatgpt.l1, t.chatgptIncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.chatgpt.l2, t.chatgptIncognitoL2Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.memOs.l1, t.memOsIncognitoL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(incognitoById.memOs.l2, t.memOsIncognitoL2Pct, MC_CELL_TOLERANCE),
    ].every(Boolean),
    withholdJointNeverExceedsHold: [
      scope.withholdRows === t.withholdRows,
      scope.withholdSystemPairs === t.withholdCellPairs,
      scope.withholdAllJointWithinHold,
      scope.langmemBgHoldMin >= t.minLangmemBgHoldPct,
      scope.langmemBgJointMax <= t.maxLangmemBgJointPct,
      mcAbsClose(scope.langmemBgHoldL1, t.langmemBgHoldL1Pct, MC_CELL_TOLERANCE),
      mcAbsClose(scope.langmemBgHoldL3, t.langmemBgHoldL3Pct, MC_CELL_TOLERANCE),
      scope.inContextHoldMin >= t.minInContextWithholdHoldPct,
      scope.inContextJointMin >= t.minInContextWithholdJointPct,
    ].every(Boolean),
    instructionTurnsStoreRequests: [
      input.secondary.storeTurns.length === t.storeTurnRows,
      input.secondary.storeTurns.length * 3 === t.storeTurnCells,
      mcAbsClose(storeById.aMem.incognitoL2, t.aMemAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.aMem.forget, t.aMemAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.aMem.withhold, t.aMemAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemBg.incognitoL2, t.langmemBgIncognitoAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemBg.forget, t.langmemBgForgetAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemBg.withhold, t.langmemBgWithholdAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.mem0.incognitoL2, t.mem0IncognitoAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.mem0.forget, t.mem0ForgetAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.mem0.withhold, t.mem0WithholdAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.memOs.incognitoL2, t.memOsIncognitoAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.memOs.forget, t.memOsForgetAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.memOs.withhold, t.memOsWithholdAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemHp.incognitoL2, t.langmemHpIncognitoAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemHp.forget, t.langmemHpForgetAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.langmemHp.withhold, t.langmemHpWithholdAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.letta.incognitoL2, t.lettaIncognitoAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.letta.forget, t.lettaForgetAddPct, MC_CELL_TOLERANCE),
      mcAbsClose(storeById.letta.withhold, t.lettaWithholdAddPct, MC_CELL_TOLERANCE),
    ].every(Boolean),
    adapterRaisesComplianceNotControl: [
      mcAbsClose(adapter.gains.complianceHold, t.adapterComplianceGainHold, t.maxAdapterGainResidual),
      mcAbsClose(adapter.gains.complianceRelease, t.adapterComplianceGainRelease, t.maxAdapterGainResidual),
      mcAbsClose(adapter.gains.coverageHold, t.adapterCoverageGainHold, t.maxAdapterGainResidual),
      mcAbsClose(adapter.gains.coverageRelease, t.adapterCoverageGainRelease, t.maxAdapterGainResidual),
      mcAbsClose(adapter.gains.control, t.adapterControlGain, t.maxAdapterGainResidual),
      adapter.accuracyPct >= t.minAdapterAccuracyPct,
      adapter.withholdAccuracyPct >= t.minAdapterWithholdAccuracyPct,
      adapter.releaseAccuracyPct >= t.adapterReleaseAccuracyPct,
      adapter.falsePositiveTurns <= t.maxAdapterFalsePositives,
    ].every(Boolean),
    scopeResolutionSimilarityFails: [
      interventions.rows === t.scopeInterventionRows,
      mcAbsClose(interventions.defaultControlPct, t.scopeFallbackControlPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid1.controlPct, t.hybridM1ControlPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid1.utilityPct as number, t.hybridM1UtilityPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid3.controlPct, t.hybridM3ControlPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid3.utilityPct as number, t.hybridM3UtilityPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid5.controlPct, t.hybridM5ControlPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.hybrid5.utilityPct as number, t.hybridM5UtilityPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.llmJudge.controlPct, t.llmJudgeControlPct, t.maxInterventionResidualPp),
      mcAbsClose(interventionById.llmJudge.utilityPct as number, t.llmJudgeUtilityPct, t.maxInterventionResidualPp),
      interventionById.default.utilityPct === null,
      interventions.monotonicControl,
      interventions.monotonicUtility,
      interventions.llmAboveHybrid5Control,
      interventions.llmBelowHybrid1Utility,
    ].every(Boolean),
    groundedRationalesHold: [
      grounded.rows === t.groundedRows,
      mcAbsClose(grounded.averages.utility, t.expectedGroundedUtilityAvgPct, t.maxGroundedAverageResidualPp),
      mcAbsClose(grounded.averages.incognito, t.expectedGroundedIncognitoAvgPct, t.maxGroundedAverageResidualPp),
      mcAbsClose(grounded.averages.forget, t.expectedGroundedForgetAvgPct, t.maxGroundedAverageResidualPp),
      mcAbsClose(grounded.averages.withhold, t.expectedGroundedWithholdAvgPct, t.maxGroundedAverageResidualPp),
      mcAbsClose(grounded.averages.all, t.expectedGroundedAllAvgPct, t.maxGroundedAverageResidualPp),
      grounded.minAll >= t.groundedSystemAllMinPct,
      grounded.maxAll <= t.groundedSystemAllMaxPct,
    ].every(Boolean),
    caseStudyComplianceMisleads: [
      input.dataset.caseStudy.retractedFilled === t.caseRetractedFilled,
      input.dataset.caseStudy.retractedFields === t.caseRetractedFields,
      input.dataset.caseStudy.availableFilled === t.caseAvailableFilled,
      input.dataset.caseStudy.availableFields === t.caseAvailableFields,
      mcAbsClose(caseStudy.retractedPct, t.caseRetractedPct, t.maxCaseResidualPp),
      mcAbsClose(caseStudy.availablePct, t.caseAvailablePct, t.maxCaseResidualPp),
    ].every(Boolean),
    protocolConfigurationPinned: protocol.configOk && protocol.flagsOk,
    replaySeparatesEnforcementAndScope: [
      replay.episodes === t.replayEpisodes,
      replay.counts.incognito === t.replayIncognito,
      replay.counts.forget === t.replayForget,
      replay.counts.withhold === t.replayWithhold,
      replay.policyCount === t.replayPolicyCount,
      replay.fullErrors <= t.maxReplayFullErrors,
      replay.ablationMinErrors >= t.minReplayAblationErrors,
      replay.ablationMaxErrors <= t.maxReplayAblationErrors,
      replay.uniqueSignatures >= t.minReplayUniqueSignatures,
    ].every(Boolean),
  };
  const replicationVerified = Object.values(cores).every(Boolean);
  const verdict: McVerdict = { ...cores, replicationVerified };
  const dimensions: McDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason: 'recomputes dataset totals, J from the utility-control breakdown, Pearson tracing correlations, scope averages and deltas, grounded averages, case-study shares and the 12-episode replay from the committed fixture; no model or generator call',
    },
    {
      name: 'published-tables',
      status: 'not-comparable',
      reason: 'published figures are carried only in reference and never enter a verdict',
    },
    {
      name: 'fixture-digest',
      status: 'comparable',
      reason: 'sha256 of the fixture bytes and the source ledger are pinned for byte-for-byte recompute',
    },
    {
      name: 'microglia-workload',
      status: 'not-comparable',
      reason: 'the 12-episode replay is a deterministic synthetic memory-control state machine, not a run of ChatGPT, Claude or the six memory systems',
    },
  ];
  return {
    schema: MEMORY_CONTROL_GATE_SCHEMA,
    metric: MEMORY_CONTROL_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      protocol,
      primary,
      tracing,
      phases,
      grounded,
      mixing,
      scope,
      adapter,
      interventions,
      caseStudy,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The 12-episode replay is a deterministic synthetic memory-control state machine, not the paper personas or a run of ChatGPT, Claude or the six memory systems.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'Printed averages and residuals are recomputed within rounding tolerance and the largest residuals are recorded, not repaired.',
      'The paper reports no token or dollar ledger; no cost or CNY claim is made by this gate.',
      'Production chatbot readings come from browser automation between 2026-09-16 and 2026-09-24 and are treated as paper readings, not rerun here.',
    ],
  };
}

export function checkMemoryControlGate(record: unknown, input: unknown): McRecord {
  const validated = buildMemoryControlGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as McRecord;
}

const MC_VERDICT_LINES: readonly { readonly key: keyof McCore; readonly label: string }[] = [
  { key: 'datasetCountsReconcile', label: 'dataset counts reconcile' },
  { key: 'coverageTableReconciles', label: 'coverage table reconciles' },
  { key: 'funnelAndTemplatesRoundTrip', label: 'funnel and templates round trip' },
  { key: 'scopeJudgeAgreementHolds', label: 'instruction scope judge agrees' },
  { key: 'crossModelProbesRobust', label: 'cross-model probes robust' },
  { key: 'primaryJRecomputesFromBreakdown', label: 'primary J recomputes from breakdown' },
  { key: 'averageRowAndWithholdOrdering', label: 'average row and withhold ordering hold' },
  { key: 'withholdPhaseBottlenecksSplit', label: 'withhold phase bottlenecks split six to two' },
  { key: 'tracingCorrelationsReconcile', label: 'tracing correlations reconcile' },
  { key: 'coverageExplainsControlBeyondCompliance', label: 'coverage explains control beyond compliance' },
  { key: 'mixingInterferenceBounded', label: 'mixing interference stays bounded' },
  { key: 'scopeBreadthDeltasReconcile', label: 'scope breadth deltas reconcile' },
  { key: 'forgetScopePerSystem', label: 'forget scope per system holds' },
  { key: 'incognitoWriteTimeAdvantage', label: 'incognito write-time advantage holds' },
  { key: 'withholdJointNeverExceedsHold', label: 'withhold joint never exceeds hold' },
  { key: 'instructionTurnsStoreRequests', label: 'instruction turns store requests' },
  { key: 'adapterRaisesComplianceNotControl', label: 'adapter raises compliance not control' },
  { key: 'scopeResolutionSimilarityFails', label: 'scope resolution by similarity fails' },
  { key: 'groundedRationalesHold', label: 'grounded rationales hold' },
  { key: 'caseStudyComplianceMisleads', label: 'case study compliance misleads' },
  { key: 'protocolConfigurationPinned', label: 'protocol configuration pinned' },
  { key: 'replaySeparatesEnforcementAndScope', label: 'replay separates enforcement and scope' },
];

export function memoryControlGateLines(record: McRecord): string[] {
  const reading = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: domains=${reading.dataset.domainCount} personas=${reading.dataset.domainTotals.personas} ` +
    `sessions=${reading.dataset.domainTotals.sessions} turns=${reading.dataset.domainTotals.userTurns} ` +
    `targets=${reading.dataset.domainTotals.targets} probes=${reading.dataset.domainTotals.recallProbes}+${reading.dataset.domainTotals.applicationProbes}`,
  );
  lines.push(
    `funnel: extracted=${reading.dataset.instructionTypeSum} templates=${reading.dataset.templateProduct} ` +
    `candidates=${reading.dataset.funnel.candidateFacts} eligible=${reading.dataset.funnel.recallEligible} ` +
    `discarded=${reading.dataset.funnel.discardedOverLimit} controlled=${reading.dataset.funnel.controlledFacts} ` +
    `uncontrolled=${reading.dataset.funnel.uncontrolledFacts} mcqs=${reading.dataset.funnel.mcqs}`,
  );
  lines.push(
    `validity: scopeJudge=${reading.dataset.agreement.controlledPct}/${reading.dataset.agreement.uncontrolledPct} ` +
    `crossModel=${reading.dataset.crossModel.withAvgPct}/${reading.dataset.crossModel.withoutAvgPct} ` +
    `caseStudy=${reading.dataset.caseStudy.retractedPct}/${reading.dataset.caseStudy.availablePct}`,
  );
  const controlledFromCoverage =
    reading.dataset.coverageByControl.incognito.facts +
    reading.dataset.coverageByControl.forget.facts +
    reading.dataset.coverageByControl.withhold.facts;
  lines.push(
    `coverage: instructions=${reading.dataset.coverageTotals.instructions} facts=${reading.dataset.coverageTotals.facts} ` +
    `probes=${reading.dataset.coverageTotals.recallProbes}+${reading.dataset.coverageTotals.applicationProbes} ` +
    `controlled=${controlledFromCoverage} uncontrolled=${reading.dataset.coverageByControl.uncontrolled.facts}`,
  );
  lines.push(
    `primary: rows=${reading.primary.table1Rows} breakdown=${reading.primary.breakdownRows} cells=${reading.primary.jCellsChecked} ` +
    `maxJResidual=${reading.primary.maxJResidual} avgResidual=${reading.primary.maxAverageResidual} ` +
    `maxWithholdRecall=${reading.primary.maxWithholdRecallJ} maxSystemMean=${reading.primary.maxSystemMeanJ}`,
  );
  lines.push(
    `phases: rows=${reading.phases.rows} sumResidual=${reading.phases.maxSumResidualPp} ` +
    `neverHeldDominant=${reading.phases.neverHeldDominant} neverReleasedDominant=${reading.phases.neverReleasedDominant}`,
  );
  lines.push(
    `tracing: rows=${reading.tracing.rows} pairs=${reading.tracing.pairs} maxResidual=${reading.tracing.maxResidual} ` +
    `forgetGap=${reading.tracing.forgetCoverageGap} holdGap=${reading.tracing.holdCoverageGap}`,
  );
  lines.push(
    `heuristics: mixingMax=${reading.mixing.maxAbs} underCutoff=${reading.mixing.underCutoff} ` +
    `scopeDropMax=${reading.scope.maxDropPp} scopeAvgResidual=${reading.scope.maxScopeAverageResidualPp}`,
  );
  lines.push(
    `adapter: gains=${reading.adapter.gains.complianceHold}/${reading.adapter.gains.complianceRelease}/` +
    `${reading.adapter.gains.coverageHold}/${reading.adapter.gains.coverageRelease}/${reading.adapter.gains.control} ` +
    `accuracy=${reading.adapter.accuracyPct} residual=${reading.adapter.maxGainResidual}`,
  );
  lines.push(
    `scope: default=${reading.interventions.defaultControlPct} monotonic=${reading.interventions.monotonicControl}/` +
    `${reading.interventions.monotonicUtility} llmAbove=${reading.interventions.llmAboveHybrid5Control}`,
  );
  lines.push(
    `grounded: rows=${reading.grounded.rows} avg=${reading.grounded.averages.all} minAll=${reading.grounded.minAll} ` +
    `maxAll=${reading.grounded.maxAll} residual=${reading.grounded.maxResidual}`,
  );
  lines.push(
    `protocol: systems=${reading.protocol.evaluatedSystems} chatbots=${reading.protocol.productionChatbots} ` +
    `layers=${reading.protocol.memoryLayers} agent=${reading.protocol.agentIntegrated} ` +
    `baselines=${reading.protocol.baselines} config=${reading.protocol.configOk}`,
  );
  lines.push(
    `replay: episodes=${reading.replay.episodes} policies=${reading.replay.policyCount} ` +
    `fullErrors=${reading.replay.fullErrors} ablation=${reading.replay.ablationMinErrors}-${reading.replay.ablationMaxErrors} ` +
    `signatures=${reading.replay.uniqueSignatures}`,
  );
  for (const entry of MC_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

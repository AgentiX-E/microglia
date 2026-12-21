import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * Derived memory maintenance gate: whether revising a stored source fact also revises the
 * conclusions derived from it (derived memories), over the DRM-bench benchmark from arXiv
 * 2612.03740v1 (DUNE). The module validates one committed fixture, recomputes averages,
 * gain claims, leads, propagation accuracy, old-answer residual, ablations, sensitivity,
 * cost ratios and a deterministic 12-episode graph-propagation replay, and emits 22
 * falsifiable verdicts. No model call, no embedding, no network.
 */

export const DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA =
  'microglia.derived-memory-maintenance-gate/1';
export const DERIVED_MEMORY_MAINTENANCE_GATE_METRIC =
  'memory-derived-update@source-vs-derived/1';

export const MD_COMPOSITION_IDS = ['se', 'ep', 'tool'] as const;
export type MdCompositionId = (typeof MD_COMPOSITION_IDS)[number];

export const MD_PRIMARY_IDS = [
  'hashRag', 'denseRag', 'bm25Rag', 'mem0', 'aMem', 'langmem', 'lightmem', 'powerMem', 'dune',
] as const;
export type MdPrimaryId = (typeof MD_PRIMARY_IDS)[number];

export const MD_PROPAGATION_IDS = MD_PRIMARY_IDS;

export const MD_RAG_IDS = ['hashRag', 'denseRag', 'bm25Rag'] as const;

export const MD_BELIEF_IDS = [
  'dune', 'mem0', 'hashRag', 'denseRag', 'bm25Rag', 'aMem', 'langmem', 'lightmem', 'powerContext',
] as const;
export type MDBeliefId = (typeof MD_BELIEF_IDS)[number];

export const MD_EXTERNAL_IDS = ['memeCascade', 'memeDeletion', 'memoryAgentBenchSF'] as const;
export type MdExternalId = (typeof MD_EXTERNAL_IDS)[number];

export const MD_ABLATION_IDS = ['dune', 'withoutDependsOn', 'withoutPropagation'] as const;
export type MdAblationId = (typeof MD_ABLATION_IDS)[number];

export const MD_TWO_ROUND_IDS = ['singleActivity', 'simpleInvalidation', 'fullDune'] as const;
export type MdTwoRoundId = (typeof MD_TWO_ROUND_IDS)[number];

export const MD_OUTCOMES = ['win', 'loss'] as const;

export const MD_REPLAY_POLICY_IDS = [
  'retrieveOnly', 'writeBackNoPropagation', 'singleActivity',
  'simpleInvalidation', 'noDerivedEdge', 'fullPropagation',
] as const;
export type MdReplayPolicyId = (typeof MD_REPLAY_POLICY_IDS)[number];

export const MD_REPLAY_ABLATION_POLICY_IDS = [
  'writeBackNoPropagation', 'singleActivity', 'simpleInvalidation', 'noDerivedEdge',
] as const;

export const MD_REPLAY_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;
export type MdReplayEpisodeId = (typeof MD_REPLAY_EPISODE_IDS)[number];

export const MD_PRIMARY_METRIC_KEYS = [
  'seF1', 'seJ', 'seSrc', 'seDer',
  'epF1', 'epJ', 'epSrc', 'epDer',
  'toolF1', 'toolJ', 'toolSrc', 'toolDer',
  'avgF1', 'avgJ', 'avgSrc', 'avgDer',
] as const;

export const MD_PROPAGATION_METRIC_KEYS = [
  'seProp', 'seOld', 'epProp', 'epOld', 'toolProp', 'toolOld', 'avgProp', 'avgOld',
] as const;

export const MD_REPORTED_KEYS = [
  'scenarios', 'qaPerRound', 'f1GainPp', 'judgeGainPp', 'sourceGainPp', 'derivedGainPp',
  'duneAvgF1', 'duneAvgJ', 'duneAvgSource', 'duneAvgDerived', 'derivedLeadStrongestPp',
  'duneToolDerivedPct', 'duneToolLeadRagPp', 'beliefQueries', 'beliefDunePct',
  'memeCascadeDunePct', 'memeCascadeBaselinePct', 'memeDeletionDunePct',
  'memeDeletionBaselinePct', 'mabSfDunePct', 'mabSfBaselinePct', 'ablationDerivedDropPp',
  'ablationSourceDropPp', 'costInputTokensDune', 'costInputTokensBm25',
  'costOutputTokensDune', 'costOutputTokensBm25',
] as const;
export type MdReportedKey = (typeof MD_REPORTED_KEYS)[number];

// ---------------------------------------------------------------- thresholds

const MD_THRESHOLD_KINDS = {
  benchmark: 'string',
  paperId: 'string',
  expectedDsScenarios: 'positiveInt',
  expectedDsQa: 'positiveInt',
  expectedSeScenarios: 'positiveInt',
  expectedEpScenarios: 'positiveInt',
  expectedToolScenarios: 'positiveInt',
  expectedSeQaPerRound: 'positiveInt',
  expectedEpQaPerRound: 'positiveInt',
  expectedToolQaPerRound: 'positiveInt',
  expectedDerivedHopSe: 'positiveInt',
  expectedDerivedHopEp: 'positiveInt',
  expectedDerivedHopTool: 'positiveInt',
  minSeUniquePct: 'percent',
  maxSeDupPct: 'percent',
  minEpUniquePct: 'percent',
  maxEpDupPct: 'percent',
  minToolUniquePct: 'percent',
  maxToolDupPct: 'percent',
  expectedNodesMeanF1: 'percent',
  expectedEdgesMeanF1: 'percent',
  maxAuditMeanResidualPp: 'positiveNumber',
  expectedAnnotatedScenarios: 'positiveInt',
  expectedAnnotators: 'positiveInt',
  expectedSpotCheckInstances: 'positiveInt',
  expectedSeCategories: 'positiveInt',
  expectedSePerCategory: 'positiveInt',
  expectedEpSourceClasses: 'positiveInt',
  expectedEpDownstreamClasses: 'positiveInt',
  expectedEpActivities: 'positiveInt',
  expectedEpEvidenceFamilies: 'positiveInt',
  expectedTaxonomyEpScenarios: 'positiveInt',
  expectedToolCategories: 'positiveInt',
  expectedTaxonomyToolScenarios: 'positiveInt',
  expectedMultiUpdatePct: 'percent',
  expectedUncertaintyAwarePct: 'percent',
  expectedAnswerModel: 'string',
  expectedMemoryModel: 'string',
  expectedJudgeModel: 'string',
  expectedSensitivityModel: 'string',
  expectedTopK: 'positiveInt',
  expectedRounds: 'positiveInt',
  expectedProbesPerRound: 'positiveInt',
  expectedProtocolScenarios: 'positiveInt',
  expectedProtocolQa: 'positiveInt',
  expectedLambdaV: 'positiveInt',
  expectedLambdaC: 'positiveInt',
  expectedWSupport: 'positiveInt',
  expectedWContradict: 'positiveNumber',
  expectedWDepend: 'positiveInt',
  expectedWSupersede: 'positiveInt',
  expectedMaxIterations: 'positiveInt',
  expectedTolerance: 'positiveNumber',
  expectedBeliefQueries: 'positiveInt',
  expectedAblationScenarios: 'positiveInt',
  expectedSensitivityScenarios: 'positiveInt',
  expectedCostScenarios: 'positiveInt',
  expectedBatchScenarios: 'positiveInt',
  expectedWritebacksPerMode: 'positiveInt',
  expectedWritebackModes: 'positiveInt',
  expectedWritebackAdded: 'positiveInt',
  expectedWritebackSkipped: 'nonNegativeInt',
  expectedWritebackFailed: 'nonNegativeInt',
  primaryMethods: 'positiveInt',
  maxPrimaryAverageResidual: 'positiveNumber',
  expectedF1GainPp: 'percent',
  expectedJudgeGainPp: 'percent',
  expectedSourceGainPp: 'percent',
  expectedDerivedGainPp: 'percent',
  maxGainResidualPp: 'positiveNumber',
  expectedDuneF1Lead: 'positiveNumber',
  expectedDuneSourceLead: 'positiveNumber',
  expectedDuneDerivedLead: 'positiveNumber',
  expectedDuneToolDerivedLead: 'positiveNumber',
  maxLeadResidualPp: 'positiveNumber',
  expectedDuneDerivedBestColumns: 'positiveInt',
  minDuneDerivedMargin: 'positiveNumber',
  expectedBaselinesWithDerivedBelowSource: 'positiveInt',
  expectedDuneSourceDerivedGap: 'positiveNumber',
  expectedPowerMemOverage: 'positiveNumber',
  maxLagResidualPp: 'positiveNumber',
  propagationMethods: 'positiveInt',
  maxPropagationAverageResidual: 'positiveNumber',
  expectedDuneProp: 'percent',
  expectedDuneOldResidual: 'percent',
  expectedBestSeProp: 'percent',
  expectedDuneEpProp: 'percent',
  expectedDuneToolProp: 'percent',
  maxPropagationOrderResidual: 'positiveNumber',
  toolOldResidualMax: 'nonNegativeInt',
  expectedToolZeroResidualMethods: 'positiveInt',
  expectedToolDerivedMax: 'percent',
  expectedEpDerivedMax: 'percent',
  maxToolDerivedResidualPp: 'positiveNumber',
  beliefMethods: 'positiveInt',
  expectedDuneBeliefPct: 'percent',
  expectedBeliefBestBaselinePct: 'percent',
  expectedBeliefLeadPp: 'positiveNumber',
  expectedBeliefMinPct: 'percent',
  maxBeliefResidualPp: 'positiveNumber',
  externalCases: 'positiveInt',
  expectedMemeCascadeDunePct: 'percent',
  expectedMemeCascadeBaselinePct: 'percent',
  expectedMemeDeletionDunePct: 'percent',
  expectedMemeDeletionBaselinePct: 'percent',
  expectedMabSfDunePct: 'percent',
  expectedMabSfBaselinePct: 'percent',
  expectedMemeCascadeGainPp: 'percent',
  expectedMemeDeletionGainPp: 'percent',
  expectedMabSfLossPp: 'positiveInt',
  maxExternalResidualPp: 'positiveNumber',
  ablationVariants: 'positiveInt',
  expectedAblationDerivedDrop: 'percent',
  expectedAblationSourceDrop: 'percent',
  expectedAblationJointDropMin: 'percent',
  expectedAblationJointDropMax: 'percent',
  expectedAblationPropDropMin: 'percent',
  expectedAblationPropDropMax: 'percent',
  expectedAblationF1RiseMin: 'positiveNumber',
  expectedAblationF1RiseMax: 'positiveNumber',
  expectedAblationJudgeDrop: 'percent',
  maxAblationResidual: 'positiveNumber',
  twoRoundVariants: 'positiveInt',
  expectedSingleActivitySource: 'percent',
  expectedSingleActivityDerived: 'percent',
  expectedSingleActivityOverall: 'percent',
  expectedSimpleInvalidationSource: 'percent',
  expectedSimpleInvalidationDerived: 'percent',
  expectedSimpleInvalidationOverall: 'percent',
  expectedFullDuneSource: 'percent',
  expectedFullDuneDerived: 'percent',
  expectedFullDuneOverall: 'percent',
  expectedInvalidationDerivedGap: 'positiveNumber',
  expectedInvalidationSourceGap: 'positiveNumber',
  maxTwoRoundResidual: 'positiveNumber',
  sensitivityPoints: 'positiveInt',
  expectedDefaultSource: 'percent',
  expectedDefaultDerived: 'percent',
  expectedDefaultJoint: 'percent',
  expectedDefaultProp: 'percent',
  expectedSupersedeLowDerived: 'percent',
  expectedSupersedeHighDerived: 'percent',
  expectedPriorFourDerived: 'percent',
  expectedPlateauMinDerived: 'percent',
  expectedPeakProp: 'percent',
  maxSensitivityResidual: 'positiveNumber',
  expectedCostCalls: 'positiveInt',
  expectedDuneInputTokens: 'positiveNumber',
  expectedDuneOutputTokens: 'positiveNumber',
  expectedBm25InputTokens: 'positiveNumber',
  expectedBm25OutputTokens: 'positiveNumber',
  expectedDuneHttpSeconds: 'positiveNumber',
  expectedBm25HttpSeconds: 'positiveNumber',
  expectedDuneRssMiB: 'positiveNumber',
  expectedBm25RssMiB: 'positiveNumber',
  expectedDuneGraphSolveSec: 'positiveNumber',
  minCostInputRatio: 'positiveNumber',
  minCostOutputRatio: 'positiveNumber',
  minCostTotalRatio: 'positiveNumber',
  minCostHttpRatio: 'positiveNumber',
  expectedDuneTruncations: 'positiveInt',
  expectedResponsesChecked: 'positiveInt',
  expectedDuneOutputCap: 'positiveInt',
  expectedBm25OutputCap: 'positiveInt',
  maxTokenResidual: 'positiveNumber',
  minCostRssDiffMiB: 'positiveInt',
  expectedReplayEpisodes: 'positiveInt',
  expectedReplayPolicies: 'positiveInt',
  expectedRetrieveOnlyErrors: 'positiveInt',
  expectedWriteBackErrors: 'positiveInt',
  expectedSingleActivityErrors: 'positiveInt',
  expectedSimpleInvalidationErrors: 'positiveInt',
  expectedNoDerivedEdgeErrors: 'positiveInt',
  maxReplayFullErrors: 'nonNegativeInt',
  minReplayAblationErrors: 'positiveInt',
  maxReplayAblationErrors: 'positiveInt',
  expectedReplayUniqueSignatures: 'positiveInt',
} as const;

export type MdThresholdKind = (typeof MD_THRESHOLD_KINDS)[keyof typeof MD_THRESHOLD_KINDS];
export type MdThresholds = {
  readonly [K in keyof typeof MD_THRESHOLD_KINDS]:
    (typeof MD_THRESHOLD_KINDS)[K] extends 'string' ? string : number;
};

// ---------------------------------------------------------------- input types

export type MdSourceInput = { readonly path: string; readonly sha256: string };

export type MdPaperInput = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly venue: string;
};

export type MdReferenceInput = {
  readonly paper: MdPaperInput;
  readonly note: string;
  readonly headline: string;
  readonly ledger: MdSourceInput;
  readonly reported: { readonly [K in MdReportedKey]: number };
};

export type MdCompositionInput = {
  readonly id: string;
  readonly scenarios: number;
  readonly derivedHop: number;
  readonly qaPerRound: number;
  readonly uniquePct: number;
  readonly assistantDupPct: number;
};

export type MdF1PairInput = { readonly round1: number; readonly round2: number; readonly mean: number };

export type MdAuditInput = {
  readonly nodes: MdF1PairInput;
  readonly edges: MdF1PairInput;
  readonly annotatedScenarios: number;
  readonly annotators: number;
  readonly spotCheckInstances: number;
};

export type MdTaxonomyInput = {
  readonly seCategories: number;
  readonly sePerCategory: number;
  readonly epSourceClasses: number;
  readonly epDownstreamClasses: number;
  readonly epActivities: number;
  readonly epEvidenceFamilies: number;
  readonly epScenarios: number;
  readonly toolCategories: number;
  readonly toolScenarios: number;
  readonly multiUpdateSharePct: number;
  readonly uncertaintyAwareSharePct: number;
};

export type MdDatasetInput = {
  readonly composition: readonly MdCompositionInput[];
  readonly audit: MdAuditInput;
  readonly taxonomy: MdTaxonomyInput;
};

export type MdWritebackInput = {
  readonly batchScenarios: number;
  readonly writebacksPerMode: number;
  readonly modes: number;
  readonly added: number;
  readonly skipped: number;
  readonly failed: number;
  readonly qaWritebackRetrieved: boolean;
};

export type MdProtocolInput = {
  readonly answerModel: string;
  readonly memoryModel: string;
  readonly judgeModel: string;
  readonly sensitivityModel: string;
  readonly topK: number;
  readonly rounds: number;
  readonly probesPerRound: number;
  readonly lambdaV: number;
  readonly lambdaC: number;
  readonly wSupport: number;
  readonly wContradict: number;
  readonly wDepend: number;
  readonly wSupersede: number;
  readonly maxIterations: number;
  readonly tolerance: number;
  readonly scenarios: number;
  readonly qaPairs: number;
  readonly beliefQueries: number;
  readonly ablationScenarios: number;
  readonly sensitivityScenarios: number;
  readonly costScenarios: number;
  readonly writeback: MdWritebackInput;
};

export type MdPrimaryMethodInput = {
  readonly id: string;
} & { readonly [K in (typeof MD_PRIMARY_METRIC_KEYS)[number]]: number };

export type MdPropagationRowInput = {
  readonly id: string;
} & { readonly [K in (typeof MD_PROPAGATION_METRIC_KEYS)[number]]: number };

export type MDBeliefRowInput = { readonly id: string; readonly accuracyPct: number };

export type MdExternalRowInput = {
  readonly id: string;
  readonly dunePct: number;
  readonly bestBaselinePct: number;
  readonly outcome: string;
};

export type MdAblationRowInput = {
  readonly id: string;
  readonly f1: number;
  readonly judge: number;
  readonly source: number;
  readonly derived: number;
  readonly joint: number;
  readonly prop: number;
};

export type MdTwoRoundRowInput = {
  readonly id: string;
  readonly source: number;
  readonly derived: number;
  readonly overall: number;
};

export type MdSensitivityRowInput = {
  readonly value: number;
  readonly source: number;
  readonly derived: number;
  readonly joint: number;
  readonly prop: number;
};

export type MdSensitivityInput = {
  readonly supersedeWeight: readonly MdSensitivityRowInput[];
  readonly currentnessPrior: readonly MdSensitivityRowInput[];
};

export type MdCostSideInput = {
  readonly answerCalls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly graphSolveSec: number;
  readonly retrievalSec: number;
  readonly peakRssMiB: number;
  readonly httpSeconds: number;
  readonly outputCapTokens: number;
  readonly truncations: number;
};

export type MdCostInput = {
  readonly dune: MdCostSideInput;
  readonly bm25Rag: MdCostSideInput;
  readonly scenarios: number;
  readonly responsesChecked: number;
};

export type MdSecondaryInput = {
  readonly propagation: readonly MdPropagationRowInput[];
  readonly belief: readonly MDBeliefRowInput[];
  readonly external: readonly MdExternalRowInput[];
  readonly componentAblation: readonly MdAblationRowInput[];
  readonly twoRoundAblation: readonly MdTwoRoundRowInput[];
  readonly sensitivity: MdSensitivityInput;
  readonly cost: MdCostInput;
};

export type MdReplayEpisodeInput = {
  readonly id: string;
  readonly updated: boolean;
  readonly writeBack: boolean;
  readonly supersedes: boolean;
  readonly dependsOn: boolean;
  readonly recomputable: boolean;
};

export type MdReplayInput = {
  readonly episodes: readonly MdReplayEpisodeInput[];
  readonly policies: readonly string[];
};

export type MdInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: MdSourceInput;
  readonly reference: MdReferenceInput;
  readonly thresholds: MdThresholds;
  readonly dataset: MdDatasetInput;
  readonly protocol: MdProtocolInput;
  readonly primary: { readonly methods: readonly MdPrimaryMethodInput[] };
  readonly secondary: MdSecondaryInput;
  readonly replay: MdReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types

export type MdDatasetReading = {
  readonly scenarios: number;
  readonly qaPairs: number;
  readonly seScenarios: number;
  readonly epScenarios: number;
  readonly toolScenarios: number;
  readonly seQaPerRound: number;
  readonly epQaPerRound: number;
  readonly toolQaPerRound: number;
  readonly seHop: number;
  readonly epHop: number;
  readonly toolHop: number;
  readonly seUniquePct: number;
  readonly seDupPct: number;
  readonly epUniquePct: number;
  readonly epDupPct: number;
  readonly toolUniquePct: number;
  readonly toolDupPct: number;
  readonly nodeMeanF1: number;
  readonly edgeMeanF1: number;
  readonly maxAuditResidualPp: number;
  readonly annotatedScenarios: number;
  readonly annotators: number;
  readonly spotCheckInstances: number;
  readonly seCategories: number;
  readonly sePerCategory: number;
  readonly seCategoryProduct: number;
  readonly epSourceClasses: number;
  readonly epDownstreamClasses: number;
  readonly epActivities: number;
  readonly epEvidenceFamilies: number;
  readonly taxonomyEpScenarios: number;
  readonly toolCategories: number;
  readonly taxonomyToolScenarios: number;
  readonly toolPerCategory: number;
  readonly multiUpdateSharePct: number;
  readonly uncertaintyAwareSharePct: number;
};

export type MdProtocolReading = {
  readonly configOk: boolean;
  readonly integrityOk: boolean;
  readonly configFields: number;
  readonly integrityFields: number;
  readonly answerModel: string;
  readonly judgeModel: string;
  readonly topK: number;
  readonly lambdaV: number;
  readonly lambdaC: number;
  readonly wSupport: number;
  readonly wContradict: number;
  readonly wDepend: number;
  readonly wSupersede: number;
  readonly maxIterations: number;
  readonly tolerance: number;
  readonly batchScenarios: number;
  readonly writebacksPerMode: number;
  readonly writebackModes: number;
  readonly writebackAdded: number;
  readonly writebackSkipped: number;
  readonly writebackFailed: number;
};

export type MdPrimaryReading = {
  readonly rows: number;
  readonly maxAverageResidual: number;
  readonly duneF1: number;
  readonly duneJ: number;
  readonly duneSource: number;
  readonly duneDerived: number;
  readonly f1Gap: number;
  readonly judgeGap: number;
  readonly sourceGap: number;
  readonly derivedGap: number;
  readonly maxGainResidualPp: number;
  readonly f1Lead: number;
  readonly sourceLead: number;
  readonly derivedLead: number;
  readonly toolDerivedLead: number;
  readonly maxLeadResidualPp: number;
  readonly derivedBestColumns: number;
  readonly derivedMarginMin: number;
  readonly derivedBelowSourceCount: number;
  readonly duneSourceDerivedGap: number;
  readonly powerMemOverage: number;
  readonly maxLagResidualPp: number;
};

export type MdPropagationReading = {
  readonly rows: number;
  readonly maxAverageResidual: number;
  readonly duneProp: number;
  readonly duneOld: number;
  readonly seBestProp: number;
  readonly duneEpProp: number;
  readonly duneToolProp: number;
  readonly toolOldResidualMax: number;
  readonly toolZeroResidualMethods: number;
  readonly toolDerivedMax: number;
  readonly epDerivedMax: number;
  readonly toolBelowEp: boolean;
  readonly maxOrderResidual: number;
  readonly maxToolResidualPp: number;
};

export type MDBeliefReading = {
  readonly methods: number;
  readonly dunePct: number;
  readonly bestBaselinePct: number;
  readonly leadPp: number;
  readonly minPct: number;
  readonly maxResidualPp: number;
};

export type MdExternalReading = {
  readonly cases: number;
  readonly cascadeDune: number;
  readonly cascadeBaseline: number;
  readonly cascadeGainPp: number;
  readonly deletionDune: number;
  readonly deletionBaseline: number;
  readonly deletionGainPp: number;
  readonly sfDune: number;
  readonly sfBaseline: number;
  readonly sfLossPp: number;
  readonly outcomesOk: boolean;
  readonly maxResidualPp: number;
};

export type MdAblationReading = {
  readonly variants: number;
  readonly derivedDrop: number;
  readonly sourceDrop: number;
  readonly f1RiseMin: number;
  readonly f1RiseMax: number;
  readonly judgeDrop: number;
  readonly jointDropMin: number;
  readonly jointDropMax: number;
  readonly propDropMin: number;
  readonly propDropMax: number;
  readonly maxResidual: number;
};

export type MdTwoRoundReading = {
  readonly variants: number;
  readonly singleSource: number;
  readonly singleDerived: number;
  readonly singleOverall: number;
  readonly simpleSource: number;
  readonly simpleDerived: number;
  readonly simpleOverall: number;
  readonly fullSource: number;
  readonly fullDerived: number;
  readonly fullOverall: number;
  readonly invalidationDerivedGap: number;
  readonly invalidationSourceGap: number;
  readonly singleDerivedGap: number;
  readonly singleSourceGap: number;
  readonly maxResidual: number;
};

export type MdSensitivityReading = {
  readonly points: number;
  readonly defaultConsistent: boolean;
  readonly defaultSource: number;
  readonly defaultDerived: number;
  readonly defaultJoint: number;
  readonly defaultProp: number;
  readonly peakDerived: number;
  readonly peakProp: number;
  readonly supersedeLowDerived: number;
  readonly supersedeHighDerived: number;
  readonly priorFourDerived: number;
  readonly plateauMinDerived: number;
  readonly maxResidual: number;
};

export type MdCostReading = {
  readonly scenarios: number;
  readonly responsesChecked: number;
  readonly calls: number;
  readonly callsAligned: boolean;
  readonly duneTotalTokens: number;
  readonly bm25TotalTokens: number;
  readonly inputRatio: number;
  readonly outputRatio: number;
  readonly totalRatio: number;
  readonly httpRatio: number;
  readonly rssDiffMiB: number;
  readonly duneHttpSeconds: number;
  readonly bm25HttpSeconds: number;
  readonly duneTruncations: number;
  readonly maxTokenResidual: number;
};

export type MdReplayReading = {
  readonly episodes: number;
  readonly policies: number;
  readonly errors: { readonly [K in MdReplayPolicyId]: number };
  readonly signatures: { readonly [K in MdReplayPolicyId]: string };
  readonly ablationMin: number;
  readonly ablationMax: number;
  readonly fullErrors: number;
  readonly uniqueSignatures: number;
  readonly retrieveOnlyMatchesUpdates: boolean;
  readonly writeBackErrorsCoverWrites: boolean;
};

export type MdReading = {
  readonly dataset: MdDatasetReading;
  readonly protocol: MdProtocolReading;
  readonly primary: MdPrimaryReading;
  readonly propagation: MdPropagationReading;
  readonly belief: MDBeliefReading;
  readonly external: MdExternalReading;
  readonly ablation: MdAblationReading;
  readonly twoRound: MdTwoRoundReading;
  readonly sensitivity: MdSensitivityReading;
  readonly cost: MdCostReading;
  readonly replay: MdReplayReading;
};

export type MdCore = {
  readonly datasetCompositionReconciles: boolean;
  readonly annotationAuditReconciles: boolean;
  readonly scenarioTaxonomyBalanced: boolean;
  readonly protocolConfigurationPinned: boolean;
  readonly writebackIntegrityHolds: boolean;
  readonly mainTableAveragesReconcile: boolean;
  readonly duneGapClaimsHold: boolean;
  readonly duneLeadsStrongestBaseline: boolean;
  readonly duneLeadsAllDerivedColumns: boolean;
  readonly derivedLagsSourceMostly: boolean;
  readonly propagationAveragesReconcile: boolean;
  readonly propagationOrderingHolds: boolean;
  readonly toolResidualZeroYetDerivedLow: boolean;
  readonly beliefJudgeGapWide: boolean;
  readonly externalBenchmarksMixed: boolean;
  readonly componentAblationSeparatesDerivedFromF1: boolean;
  readonly twoRoundAblationReconciles: boolean;
  readonly sensitivityPeaksAtDefault: boolean;
  readonly costProfileQuantified: boolean;
  readonly replayRetrievalOnlyFailsOnUpdates: boolean;
  readonly replayWriteBackWithoutPropagation: boolean;
  readonly replayGraphEdgesAndFullPropagation: boolean;
};

export type MdVerdict = MdCore & { readonly replicationVerified: boolean };

export type MdDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type MdRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: MdSourceInput;
  readonly reading: MdReading;
  readonly verdict: MdVerdict;
  readonly reference: MdReferenceInput;
  readonly dimensions: readonly MdDimension[];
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
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0) throw new RangeError(`${label} must be non-negative`);
  return number;
}

function positiveNumber(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number <= 0) throw new RangeError(`${label} must be positive`);
  return number;
}

function percent(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0 || number > 100) throw new RangeError(`${label} must be a percentage in [0, 100]`);
  return number;
}

function positiveInt(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number <= 0 || !Number.isInteger(number)) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return number;
}

function nonNegativeInt(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0 || !Number.isInteger(number)) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return number;
}

function booleanField(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function enumField(value: unknown, label: string, allowed: readonly string[]): string {
  if (typeof value !== 'string') throw new RangeError(`${label} must be a string`);
  if (!allowed.includes(value)) throw new RangeError(`${label} must be one of ${allowed.join(', ')}`);
  return value;
}

function requireStringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  if (value.length === 0) throw new RangeError(`${label} must not be empty`);
  for (const item of value) nonEmpty(item, `${label} item`);
  return value as readonly string[];
}

function exactIds(value: unknown, label: string, ids: readonly string[]): void {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  if (value.length !== ids.length) throw new RangeError(`${label} must have ${ids.length} ids`);
  for (let index = 0; index < ids.length; index += 1) {
    if (value[index] !== ids[index]) {
      throw new RangeError(`${label} must match the expected id order`);
    }
  }
}

function requireRows(
  value: unknown,
  label: string,
  ids: readonly string[],
  each: (row: Record<string, unknown>, rowLabel: string) => void,
): void {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  if (value.length !== ids.length) throw new RangeError(`${label} must have ${ids.length} rows`);
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, `${label} row`);
    const id = enumField(row['id'], `${label}.id`, ids);
    if (seen.has(id)) throw new RangeError(`${label} has duplicate id ${id}`);
    seen.add(id);
    each(row, `${label}.${id}`);
  }
}

function sha256Hex(value: unknown, label: string): string {
  const text = nonEmpty(value, label);
  if (!/^[0-9a-f]{64}$/.test(text)) {
    throw new RangeError(`${label} must be a 64-character lowercase hex digest`);
  }
  return text;
}

function checkThreshold(kind: MdThresholdKind, value: unknown, label: string): void {
  if (kind === 'string') {
    nonEmpty(value, label);
    return;
  }
  const number = finiteNumber(value, label);
  if (kind === 'percent' && (number < 0 || number > 100)) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
  }
  if (kind === 'positiveInt' && (number <= 0 || !Number.isInteger(number))) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  if (kind === 'nonNegativeInt' && (number < 0 || !Number.isInteger(number))) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  if (kind === 'positiveNumber' && number <= 0) {
    throw new RangeError(`${label} must be positive`);
  }
}

function validateThresholds(value: unknown): asserts value is MdThresholds {
  const raw = requireObject(value, 'thresholds');
  for (const [key, kind] of Object.entries(MD_THRESHOLD_KINDS)) {
    if (!(key in raw)) throw new RangeError(`thresholds is missing key ${key}`);
    checkThreshold(kind, raw[key], `thresholds.${key}`);
  }
  for (const key of Object.keys(raw)) {
    if (!(key in MD_THRESHOLD_KINDS)) throw new RangeError(`thresholds has unknown key ${key}`);
  }
}

function validateSource(value: unknown, label: string): void {
  const source = requireObject(value, label);
  nonEmpty(source['path'], `${label}.path`);
  sha256Hex(source['sha256'], `${label}.sha256`);
}

function validatePaper(value: unknown): void {
  const paper = requireObject(value, 'reference.paper');
  nonEmpty(paper['title'], 'reference.paper.title');
  requireStringArray(paper['authors'], 'reference.paper.authors');
  nonEmpty(paper['arxiv'], 'reference.paper.arxiv');
  nonEmpty(paper['url'], 'reference.paper.url');
  nonEmpty(paper['submitted'], 'reference.paper.submitted');
  nonEmpty(paper['venue'], 'reference.paper.venue');
}

function validateReference(value: unknown): void {
  const reference = requireObject(value, 'reference');
  validatePaper(reference['paper']);
  nonEmpty(reference['note'], 'reference.note');
  nonEmpty(reference['headline'], 'reference.headline');
  validateSource(reference['ledger'], 'reference.ledger');
  const reported = requireObject(reference['reported'], 'reference.reported');
  for (const key of MD_REPORTED_KEYS) {
    nonNegative(reported[key], `reference.reported.${key}`);
  }
  for (const key of Object.keys(reported)) {
    if (!(MD_REPORTED_KEYS as readonly string[]).includes(key)) {
      throw new RangeError(`reference.reported has unknown key ${key}`);
    }
  }
}

function validateF1Pair(value: unknown, label: string): void {
  const pair = requireObject(value, label);
  percent(pair['round1'], `${label}.round1`);
  percent(pair['round2'], `${label}.round2`);
  percent(pair['mean'], `${label}.mean`);
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  requireRows(dataset['composition'], 'dataset.composition', MD_COMPOSITION_IDS, (row, label) => {
    positiveInt(row['scenarios'], `${label}.scenarios`);
    positiveInt(row['derivedHop'], `${label}.derivedHop`);
    positiveInt(row['qaPerRound'], `${label}.qaPerRound`);
    percent(row['uniquePct'], `${label}.uniquePct`);
    percent(row['assistantDupPct'], `${label}.assistantDupPct`);
  });
  const audit = requireObject(dataset['audit'], 'dataset.audit');
  validateF1Pair(audit['nodes'], 'dataset.audit.nodes');
  validateF1Pair(audit['edges'], 'dataset.audit.edges');
  positiveInt(audit['annotatedScenarios'], 'dataset.audit.annotatedScenarios');
  positiveInt(audit['annotators'], 'dataset.audit.annotators');
  positiveInt(audit['spotCheckInstances'], 'dataset.audit.spotCheckInstances');
  const taxonomy = requireObject(dataset['taxonomy'], 'dataset.taxonomy');
  positiveInt(taxonomy['seCategories'], 'dataset.taxonomy.seCategories');
  positiveInt(taxonomy['sePerCategory'], 'dataset.taxonomy.sePerCategory');
  positiveInt(taxonomy['epSourceClasses'], 'dataset.taxonomy.epSourceClasses');
  positiveInt(taxonomy['epDownstreamClasses'], 'dataset.taxonomy.epDownstreamClasses');
  positiveInt(taxonomy['epActivities'], 'dataset.taxonomy.epActivities');
  positiveInt(taxonomy['epEvidenceFamilies'], 'dataset.taxonomy.epEvidenceFamilies');
  positiveInt(taxonomy['epScenarios'], 'dataset.taxonomy.epScenarios');
  positiveInt(taxonomy['toolCategories'], 'dataset.taxonomy.toolCategories');
  positiveInt(taxonomy['toolScenarios'], 'dataset.taxonomy.toolScenarios');
  percent(taxonomy['multiUpdateSharePct'], 'dataset.taxonomy.multiUpdateSharePct');
  percent(taxonomy['uncertaintyAwareSharePct'], 'dataset.taxonomy.uncertaintyAwareSharePct');
}

function validateWriteback(value: unknown): void {
  const writeback = requireObject(value, 'protocol.writeback');
  positiveInt(writeback['batchScenarios'], 'protocol.writeback.batchScenarios');
  positiveInt(writeback['writebacksPerMode'], 'protocol.writeback.writebacksPerMode');
  positiveInt(writeback['modes'], 'protocol.writeback.modes');
  nonNegativeInt(writeback['added'], 'protocol.writeback.added');
  nonNegativeInt(writeback['skipped'], 'protocol.writeback.skipped');
  nonNegativeInt(writeback['failed'], 'protocol.writeback.failed');
  booleanField(writeback['qaWritebackRetrieved'], 'protocol.writeback.qaWritebackRetrieved');
}

function validateProtocol(value: unknown): void {
  const protocol = requireObject(value, 'protocol');
  nonEmpty(protocol['answerModel'], 'protocol.answerModel');
  nonEmpty(protocol['memoryModel'], 'protocol.memoryModel');
  nonEmpty(protocol['judgeModel'], 'protocol.judgeModel');
  nonEmpty(protocol['sensitivityModel'], 'protocol.sensitivityModel');
  positiveInt(protocol['topK'], 'protocol.topK');
  positiveInt(protocol['rounds'], 'protocol.rounds');
  positiveInt(protocol['probesPerRound'], 'protocol.probesPerRound');
  positiveNumber(protocol['lambdaV'], 'protocol.lambdaV');
  positiveNumber(protocol['lambdaC'], 'protocol.lambdaC');
  positiveNumber(protocol['wSupport'], 'protocol.wSupport');
  positiveNumber(protocol['wContradict'], 'protocol.wContradict');
  positiveNumber(protocol['wDepend'], 'protocol.wDepend');
  positiveNumber(protocol['wSupersede'], 'protocol.wSupersede');
  positiveInt(protocol['maxIterations'], 'protocol.maxIterations');
  positiveNumber(protocol['tolerance'], 'protocol.tolerance');
  positiveInt(protocol['scenarios'], 'protocol.scenarios');
  positiveInt(protocol['qaPairs'], 'protocol.qaPairs');
  positiveInt(protocol['beliefQueries'], 'protocol.beliefQueries');
  positiveInt(protocol['ablationScenarios'], 'protocol.ablationScenarios');
  positiveInt(protocol['sensitivityScenarios'], 'protocol.sensitivityScenarios');
  positiveInt(protocol['costScenarios'], 'protocol.costScenarios');
  validateWriteback(protocol['writeback']);
}

function validatePrimary(value: unknown): void {
  const primary = requireObject(value, 'primary');
  requireRows(primary['methods'], 'primary.methods', MD_PRIMARY_IDS, (row, label) => {
    for (const key of MD_PRIMARY_METRIC_KEYS) percent(row[key], `${label}.${key}`);
  });
}

function validateSensitivitySeries(value: unknown, label: string): void {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  if (value.length !== 5) throw new RangeError(`${label} must have 5 rows`);
  for (let index = 0; index < value.length; index += 1) {
    const row = requireObject(value[index], `${label}[${index}]`);
    positiveNumber(row['value'], `${label}[${index}].value`);
    percent(row['source'], `${label}[${index}].source`);
    percent(row['derived'], `${label}[${index}].derived`);
    percent(row['joint'], `${label}[${index}].joint`);
    percent(row['prop'], `${label}[${index}].prop`);
  }
}

function validateSensitivity(value: unknown): void {
  const sensitivity = requireObject(value, 'secondary.sensitivity');
  validateSensitivitySeries(sensitivity['supersedeWeight'], 'secondary.sensitivity.supersedeWeight');
  validateSensitivitySeries(sensitivity['currentnessPrior'], 'secondary.sensitivity.currentnessPrior');
}

function validateCostSide(value: unknown, label: string): void {
  const side = requireObject(value, label);
  positiveInt(side['answerCalls'], `${label}.answerCalls`);
  positiveNumber(side['inputTokens'], `${label}.inputTokens`);
  positiveNumber(side['outputTokens'], `${label}.outputTokens`);
  positiveNumber(side['graphSolveSec'], `${label}.graphSolveSec`);
  positiveNumber(side['retrievalSec'], `${label}.retrievalSec`);
  positiveNumber(side['peakRssMiB'], `${label}.peakRssMiB`);
  positiveNumber(side['httpSeconds'], `${label}.httpSeconds`);
  positiveInt(side['outputCapTokens'], `${label}.outputCapTokens`);
  nonNegativeInt(side['truncations'], `${label}.truncations`);
}

function validateCost(value: unknown): void {
  const cost = requireObject(value, 'secondary.cost');
  validateCostSide(cost['dune'], 'secondary.cost.dune');
  validateCostSide(cost['bm25Rag'], 'secondary.cost.bm25Rag');
  positiveInt(cost['scenarios'], 'secondary.cost.scenarios');
  positiveInt(cost['responsesChecked'], 'secondary.cost.responsesChecked');
}

function validateSecondary(value: unknown): void {
  const secondary = requireObject(value, 'secondary');
  requireRows(
    secondary['propagation'],
    'secondary.propagation',
    MD_PROPAGATION_IDS,
    (row, label) => {
      for (const key of MD_PROPAGATION_METRIC_KEYS) percent(row[key], `${label}.${key}`);
    },
  );
  requireRows(secondary['belief'], 'secondary.belief', MD_BELIEF_IDS, (row, label) => {
    percent(row['accuracyPct'], `${label}.accuracyPct`);
  });
  requireRows(secondary['external'], 'secondary.external', MD_EXTERNAL_IDS, (row, label) => {
    percent(row['dunePct'], `${label}.dunePct`);
    percent(row['bestBaselinePct'], `${label}.bestBaselinePct`);
    enumField(row['outcome'], `${label}.outcome`, MD_OUTCOMES);
  });
  requireRows(
    secondary['componentAblation'],
    'secondary.componentAblation',
    MD_ABLATION_IDS,
    (row, label) => {
      percent(row['f1'], `${label}.f1`);
      percent(row['judge'], `${label}.judge`);
      percent(row['source'], `${label}.source`);
      percent(row['derived'], `${label}.derived`);
      percent(row['joint'], `${label}.joint`);
      percent(row['prop'], `${label}.prop`);
    },
  );
  requireRows(
    secondary['twoRoundAblation'],
    'secondary.twoRoundAblation',
    MD_TWO_ROUND_IDS,
    (row, label) => {
      percent(row['source'], `${label}.source`);
      percent(row['derived'], `${label}.derived`);
      percent(row['overall'], `${label}.overall`);
    },
  );
  validateSensitivity(secondary['sensitivity']);
  validateCost(secondary['cost']);
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  requireRows(replay['episodes'], 'replay.episodes', MD_REPLAY_EPISODE_IDS, (row, label) => {
    booleanField(row['updated'], `${label}.updated`);
    booleanField(row['writeBack'], `${label}.writeBack`);
    booleanField(row['supersedes'], `${label}.supersedes`);
    booleanField(row['dependsOn'], `${label}.dependsOn`);
    booleanField(row['recomputable'], `${label}.recomputable`);
  });
  exactIds(replay['policies'], 'replay.policies', MD_REPLAY_POLICY_IDS);
}

export function validateDerivedMemoryMaintenanceInput(value: unknown): asserts value is MdInput {
  const root = requireObject(value, 'input');
  if (root['schema'] !== DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA) {
    throw new RangeError(`input schema mismatch: expected ${DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA}`);
  }
  if (root['metric'] !== DERIVED_MEMORY_MAINTENANCE_GATE_METRIC) {
    throw new RangeError(`input metric mismatch: expected ${DERIVED_MEMORY_MAINTENANCE_GATE_METRIC}`);
  }
  validateSource(root['source'], 'source');
  validateThresholds(root['thresholds']);
  validateReference(root['reference']);
  validateDataset(root['dataset']);
  validateProtocol(root['protocol']);
  validatePrimary(root['primary']);
  validateSecondary(root['secondary']);
  validateReplay(root['replay']);
  requireStringArray(root['notes'], 'notes');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- arithmetic helpers

export function mdRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}
export function mdRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function mdRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}
export function mdRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
export function mdSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function mdPercentOf(count: number, total: number): number {
  return mdRound1((count / total) * 100);
}
export function mdAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}
export function mdSum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
export function mdMean(values: readonly number[]): number {
  return mdSum(values) / values.length;
}
export function mdMin(values: readonly number[]): number {
  return values.reduce((best, value) => (value < best ? value : best));
}
export function mdMax(values: readonly number[]): number {
  return values.reduce((best, value) => (value > best ? value : best));
}
function indexById<T extends { readonly id: string }>(rows: readonly T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const row of rows) out[row.id] = row;
  return out;
}

// ---------------------------------------------------------------- dataset reading

function datasetReadingOf(dataset: MdDatasetInput, thresholds: MdThresholds): MdDatasetReading {
  const composition = indexById(dataset.composition) as Record<MdCompositionId, MdCompositionInput>;
  const se = composition.se;
  const ep = composition.ep;
  const tool = composition.tool;
  const nodeMeanF1 = mdRound2((dataset.audit.nodes.round1 + dataset.audit.nodes.round2) / 2);
  const edgeMeanF1 = mdRound2((dataset.audit.edges.round1 + dataset.audit.edges.round2) / 2);
  const maxAuditResidualPp = mdRound2(
    Math.max(
      Math.abs(nodeMeanF1 - dataset.audit.nodes.mean),
      Math.abs(edgeMeanF1 - dataset.audit.edges.mean),
      Math.abs(nodeMeanF1 - thresholds.expectedNodesMeanF1),
      Math.abs(edgeMeanF1 - thresholds.expectedEdgesMeanF1),
    ),
  );
  const taxonomy = dataset.taxonomy;
  return {
    scenarios: se.scenarios + ep.scenarios + tool.scenarios,
    qaPairs: se.qaPerRound + ep.qaPerRound + tool.qaPerRound,
    seScenarios: se.scenarios,
    epScenarios: ep.scenarios,
    toolScenarios: tool.scenarios,
    seQaPerRound: se.qaPerRound,
    epQaPerRound: ep.qaPerRound,
    toolQaPerRound: tool.qaPerRound,
    seHop: se.derivedHop,
    epHop: ep.derivedHop,
    toolHop: tool.derivedHop,
    seUniquePct: se.uniquePct,
    seDupPct: se.assistantDupPct,
    epUniquePct: ep.uniquePct,
    epDupPct: ep.assistantDupPct,
    toolUniquePct: tool.uniquePct,
    toolDupPct: tool.assistantDupPct,
    nodeMeanF1,
    edgeMeanF1,
    maxAuditResidualPp,
    annotatedScenarios: dataset.audit.annotatedScenarios,
    annotators: dataset.audit.annotators,
    spotCheckInstances: dataset.audit.spotCheckInstances,
    seCategories: taxonomy.seCategories,
    sePerCategory: taxonomy.sePerCategory,
    seCategoryProduct: taxonomy.seCategories * taxonomy.sePerCategory,
    epSourceClasses: taxonomy.epSourceClasses,
    epDownstreamClasses: taxonomy.epDownstreamClasses,
    epActivities: taxonomy.epActivities,
    epEvidenceFamilies: taxonomy.epEvidenceFamilies,
    taxonomyEpScenarios: taxonomy.epScenarios,
    toolCategories: taxonomy.toolCategories,
    taxonomyToolScenarios: taxonomy.toolScenarios,
    toolPerCategory: Math.round(taxonomy.toolScenarios / taxonomy.toolCategories),
    multiUpdateSharePct: taxonomy.multiUpdateSharePct,
    uncertaintyAwareSharePct: taxonomy.uncertaintyAwareSharePct,
  };
}

// ---------------------------------------------------------------- protocol reading

function protocolReadingOf(input: MdInput): MdProtocolReading {
  const protocol = input.protocol;
  const writeback = protocol.writeback;
  const thresholds = input.thresholds;
  const config: boolean[] = [
    protocol.answerModel === thresholds.expectedAnswerModel,
    protocol.memoryModel === thresholds.expectedMemoryModel,
    protocol.judgeModel === thresholds.expectedJudgeModel,
    protocol.sensitivityModel === thresholds.expectedSensitivityModel,
    protocol.topK === thresholds.expectedTopK,
    protocol.rounds === thresholds.expectedRounds,
    protocol.probesPerRound === thresholds.expectedProbesPerRound,
    protocol.scenarios === thresholds.expectedProtocolScenarios,
    protocol.qaPairs === thresholds.expectedProtocolQa,
    protocol.qaPairs === protocol.scenarios * protocol.probesPerRound,
    protocol.lambdaV === thresholds.expectedLambdaV,
    protocol.lambdaC === thresholds.expectedLambdaC,
    protocol.wSupport === thresholds.expectedWSupport,
    protocol.wContradict === thresholds.expectedWContradict,
    protocol.wDepend === thresholds.expectedWDepend,
    protocol.wSupersede === thresholds.expectedWSupersede,
    protocol.maxIterations === thresholds.expectedMaxIterations,
    protocol.tolerance === thresholds.expectedTolerance,
    protocol.beliefQueries === thresholds.expectedBeliefQueries,
    protocol.ablationScenarios === thresholds.expectedAblationScenarios,
    protocol.sensitivityScenarios === thresholds.expectedSensitivityScenarios,
    protocol.costScenarios === thresholds.expectedCostScenarios,
  ];
  const integrity: boolean[] = [
    writeback.batchScenarios === thresholds.expectedBatchScenarios,
    writeback.writebacksPerMode === thresholds.expectedWritebacksPerMode,
    writeback.modes === thresholds.expectedWritebackModes,
    writeback.added === thresholds.expectedWritebackAdded,
    writeback.added === writeback.writebacksPerMode * writeback.modes,
    writeback.skipped === thresholds.expectedWritebackSkipped,
    writeback.failed === thresholds.expectedWritebackFailed,
    writeback.qaWritebackRetrieved,
  ];
  return {
    configOk: config.every(Boolean),
    integrityOk: integrity.every(Boolean),
    configFields: config.length,
    integrityFields: integrity.length,
    answerModel: protocol.answerModel,
    judgeModel: protocol.judgeModel,
    topK: protocol.topK,
    lambdaV: protocol.lambdaV,
    lambdaC: protocol.lambdaC,
    wSupport: protocol.wSupport,
    wContradict: protocol.wContradict,
    wDepend: protocol.wDepend,
    wSupersede: protocol.wSupersede,
    maxIterations: protocol.maxIterations,
    tolerance: protocol.tolerance,
    batchScenarios: writeback.batchScenarios,
    writebacksPerMode: writeback.writebacksPerMode,
    writebackModes: writeback.modes,
    writebackAdded: writeback.added,
    writebackSkipped: writeback.skipped,
    writebackFailed: writeback.failed,
  };
}

// ---------------------------------------------------------------- primary reading

function primaryReadingOf(input: MdInput): MdPrimaryReading {
  const thresholds = input.thresholds;
  const methods = input.primary.methods;
  const byId = indexById(methods) as Record<MdPrimaryId, MdPrimaryMethodInput>;
  const dune = byId.dune;
  const baselines = methods.filter((method) => method.id !== 'dune');
  let maxAverageResidual = 0;
  for (const method of methods) {
    maxAverageResidual = Math.max(
      maxAverageResidual,
      Math.abs(method.avgF1 - mdMean([method.seF1, method.epF1, method.toolF1])),
      Math.abs(method.avgJ - mdMean([method.seJ, method.epJ, method.toolJ])),
      Math.abs(method.avgSrc - mdMean([method.seSrc, method.epSrc, method.toolSrc])),
      Math.abs(method.avgDer - mdMean([method.seDer, method.epDer, method.toolDer])),
    );
  }
  const baselineMean = (pick: (method: MdPrimaryMethodInput) => number): number =>
    mdMean(baselines.map(pick));
  const strongestBaseline = (pick: (method: MdPrimaryMethodInput) => number): number =>
    mdMax(baselines.map(pick));
  const f1Gap = mdRound1(dune.avgF1 - baselineMean((method) => method.avgF1));
  const judgeGap = mdRound1(dune.avgJ - baselineMean((method) => method.avgJ));
  const sourceGap = mdRound1(dune.avgSrc - baselineMean((method) => method.avgSrc));
  const derivedGap = mdRound1(dune.avgDer - baselineMean((method) => method.avgDer));
  const maxGainResidualPp = mdRound2(
    Math.max(
      Math.abs(f1Gap - thresholds.expectedF1GainPp),
      Math.abs(judgeGap - thresholds.expectedJudgeGainPp),
      Math.abs(sourceGap - thresholds.expectedSourceGainPp),
      Math.abs(derivedGap - thresholds.expectedDerivedGainPp),
    ),
  );
  const f1Lead = mdRound2(dune.avgF1 - strongestBaseline((method) => method.avgF1));
  const sourceLead = mdRound2(dune.avgSrc - strongestBaseline((method) => method.avgSrc));
  const derivedLead = mdRound2(dune.avgDer - strongestBaseline((method) => method.avgDer));
  const ragRows = methods.filter((method) => (MD_RAG_IDS as readonly string[]).includes(method.id));
  const toolDerivedLead = mdRound2(dune.toolDer - mdMax(ragRows.map((method) => method.toolDer)));
  const maxLeadResidualPp = mdRound2(
    Math.max(
      Math.abs(f1Lead - thresholds.expectedDuneF1Lead),
      Math.abs(sourceLead - thresholds.expectedDuneSourceLead),
      Math.abs(derivedLead - thresholds.expectedDuneDerivedLead),
      Math.abs(toolDerivedLead - thresholds.expectedDuneToolDerivedLead),
    ),
  );
  const derivedChecks: boolean[] = [
    dune.seDer > strongestBaseline((method) => method.seDer),
    dune.epDer > strongestBaseline((method) => method.epDer),
    dune.toolDer > strongestBaseline((method) => method.toolDer),
    dune.avgDer > strongestBaseline((method) => method.avgDer),
  ];
  const derivedBestColumns = derivedChecks.filter(Boolean).length;
  const derivedMarginMin = mdRound2(
    mdMin([
      dune.seDer - strongestBaseline((method) => method.seDer),
      dune.epDer - strongestBaseline((method) => method.epDer),
      dune.toolDer - strongestBaseline((method) => method.toolDer),
      dune.avgDer - strongestBaseline((method) => method.avgDer),
    ]),
  );
  const derivedBelowSourceCount = baselines.filter((method) => method.avgDer < method.avgSrc).length;
  const duneSourceDerivedGap = mdRound2(dune.avgSrc - dune.avgDer);
  const powerMemOverage = mdRound2(byId.powerMem.avgDer - byId.powerMem.avgSrc);
  const maxLagResidualPp = mdRound2(
    Math.max(
      Math.abs(duneSourceDerivedGap - thresholds.expectedDuneSourceDerivedGap),
      Math.abs(powerMemOverage - thresholds.expectedPowerMemOverage),
    ),
  );
  return {
    rows: methods.length,
    maxAverageResidual: mdRound3(maxAverageResidual),
    duneF1: dune.avgF1,
    duneJ: dune.avgJ,
    duneSource: dune.avgSrc,
    duneDerived: dune.avgDer,
    f1Gap,
    judgeGap,
    sourceGap,
    derivedGap,
    maxGainResidualPp,
    f1Lead,
    sourceLead,
    derivedLead,
    toolDerivedLead,
    maxLeadResidualPp,
    derivedBestColumns,
    derivedMarginMin,
    derivedBelowSourceCount,
    duneSourceDerivedGap,
    powerMemOverage,
    maxLagResidualPp,
  };
}

// ---------------------------------------------------------------- propagation reading

function propagationReadingOf(
  propagationRows: readonly MdPropagationRowInput[],
  methods: readonly MdPrimaryMethodInput[],
  thresholds: MdThresholds,
): MdPropagationReading {
  const byId = indexById(propagationRows) as Record<MdPrimaryId, MdPropagationRowInput>;
  const dune = byId.dune;
  let maxAverageResidual = 0;
  for (const row of propagationRows) {
    maxAverageResidual = Math.max(
      maxAverageResidual,
      Math.abs(row.avgProp - mdMean([row.seProp, row.epProp, row.toolProp])),
      Math.abs(row.avgOld - mdMean([row.seOld, row.epOld, row.toolOld])),
    );
  }
  const seBestProp = mdMax(propagationRows.map((row) => row.seProp));
  const toolOldResidualMax = mdMax(propagationRows.map((row) => row.toolOld));
  const toolZeroResidualMethods = propagationRows.filter((row) => row.toolOld === 0).length;
  const toolDerivedMax = mdMax(methods.map((method) => method.toolDer));
  const epDerivedMax = mdMax(methods.map((method) => method.epDer));
  const toolBelowEp = toolDerivedMax < epDerivedMax;
  const maxOrderResidual = mdRound2(
    Math.max(
      Math.abs(dune.avgProp - thresholds.expectedDuneProp),
      Math.abs(dune.avgOld - thresholds.expectedDuneOldResidual),
      Math.abs(seBestProp - thresholds.expectedBestSeProp),
      Math.abs(byId.dune.epProp - thresholds.expectedDuneEpProp),
      Math.abs(dune.toolProp - thresholds.expectedDuneToolProp),
    ),
  );
  const maxToolResidualPp = mdRound2(
    Math.max(
      Math.abs(toolDerivedMax - thresholds.expectedToolDerivedMax),
      Math.abs(epDerivedMax - thresholds.expectedEpDerivedMax),
    ),
  );
  return {
    rows: propagationRows.length,
    maxAverageResidual: mdRound3(maxAverageResidual),
    duneProp: dune.avgProp,
    duneOld: dune.avgOld,
    seBestProp,
    duneEpProp: dune.epProp,
    duneToolProp: dune.toolProp,
    toolOldResidualMax,
    toolZeroResidualMethods,
    toolDerivedMax,
    epDerivedMax,
    toolBelowEp,
    maxOrderResidual,
    maxToolResidualPp: maxToolResidualPp,
  };
}

// ---------------------------------------------------------------- belief reading

function beliefReadingOf(rows: readonly MDBeliefRowInput[], thresholds: MdThresholds): MDBeliefReading {
  const byId = indexById(rows) as Record<MDBeliefId, MDBeliefRowInput>;
  const dune = byId.dune;
  const baselines = rows.filter((row) => row.id !== 'dune');
  const bestBaselinePct = mdMax(baselines.map((row) => row.accuracyPct));
  const minPct = mdMin(rows.map((row) => row.accuracyPct));
  const leadPp = mdRound2(dune.accuracyPct - bestBaselinePct);
  const maxResidualPp = mdRound2(
    Math.max(
      Math.abs(dune.accuracyPct - thresholds.expectedDuneBeliefPct),
      Math.abs(bestBaselinePct - thresholds.expectedBeliefBestBaselinePct),
      Math.abs(leadPp - thresholds.expectedBeliefLeadPp),
      Math.abs(minPct - thresholds.expectedBeliefMinPct),
    ),
  );
  return {
    methods: rows.length,
    dunePct: dune.accuracyPct,
    bestBaselinePct,
    leadPp,
    minPct,
    maxResidualPp,
  };
}

// ---------------------------------------------------------------- external reading

function externalReadingOf(rows: readonly MdExternalRowInput[], thresholds: MdThresholds): MdExternalReading {
  const byId = indexById(rows) as Record<MdExternalId, MdExternalRowInput>;
  const cascade = byId.memeCascade;
  const deletion = byId.memeDeletion;
  const sf = byId.memoryAgentBenchSF;
  const cascadeGainPp = mdRound2(cascade.dunePct - cascade.bestBaselinePct);
  const deletionGainPp = mdRound2(deletion.dunePct - deletion.bestBaselinePct);
  const sfLossPp = mdRound2(sf.bestBaselinePct - sf.dunePct);
  const outcomesOk = [
    cascade.outcome === 'win',
    deletion.outcome === 'win',
    sf.outcome === 'loss',
  ].every(Boolean);
  const maxResidualPp = mdRound2(
    Math.max(
      Math.abs(cascade.dunePct - thresholds.expectedMemeCascadeDunePct),
      Math.abs(cascade.bestBaselinePct - thresholds.expectedMemeCascadeBaselinePct),
      Math.abs(deletion.dunePct - thresholds.expectedMemeDeletionDunePct),
      Math.abs(deletion.bestBaselinePct - thresholds.expectedMemeDeletionBaselinePct),
      Math.abs(sf.dunePct - thresholds.expectedMabSfDunePct),
      Math.abs(sf.bestBaselinePct - thresholds.expectedMabSfBaselinePct),
      Math.abs(cascadeGainPp - thresholds.expectedMemeCascadeGainPp),
      Math.abs(deletionGainPp - thresholds.expectedMemeDeletionGainPp),
      Math.abs(sfLossPp - thresholds.expectedMabSfLossPp),
    ),
  );
  return {
    cases: rows.length,
    cascadeDune: cascade.dunePct,
    cascadeBaseline: cascade.bestBaselinePct,
    cascadeGainPp,
    deletionDune: deletion.dunePct,
    deletionBaseline: deletion.bestBaselinePct,
    deletionGainPp,
    sfDune: sf.dunePct,
    sfBaseline: sf.bestBaselinePct,
    sfLossPp,
    outcomesOk,
    maxResidualPp,
  };
}

// ---------------------------------------------------------------- ablation reading

function ablationReadingOf(rows: readonly MdAblationRowInput[], thresholds: MdThresholds): MdAblationReading {
  const byId = indexById(rows) as Record<MdAblationId, MdAblationRowInput>;
  const dune = byId.dune;
  const removed = [byId.withoutDependsOn, byId.withoutPropagation];
  const derivedDrop = mdRound1(dune.derived - mdMin(removed.map((row) => row.derived)));
  const sourceDrop = mdRound1(dune.source - mdMin(removed.map((row) => row.source)));
  const f1Rises = removed.map((row) => mdRound1(row.f1 - dune.f1));
  const judgeDrop = mdRound1(dune.judge - mdMin(removed.map((row) => row.judge)));
  const jointDrops = removed.map((row) => mdRound1(dune.joint - row.joint));
  const propDrops = removed.map((row) => mdRound1(dune.prop - row.prop));
  const f1RiseMin = mdMin(f1Rises);
  const f1RiseMax = mdMax(f1Rises);
  const jointDropMin = mdMin(jointDrops);
  const jointDropMax = mdMax(jointDrops);
  const propDropMin = mdMin(propDrops);
  const propDropMax = mdMax(propDrops);
  const maxResidual = mdRound2(
    Math.max(
      Math.abs(derivedDrop - thresholds.expectedAblationDerivedDrop),
      Math.abs(sourceDrop - thresholds.expectedAblationSourceDrop),
      Math.abs(f1RiseMin - thresholds.expectedAblationF1RiseMin),
      Math.abs(f1RiseMax - thresholds.expectedAblationF1RiseMax),
      Math.abs(judgeDrop - thresholds.expectedAblationJudgeDrop),
      Math.abs(jointDropMin - thresholds.expectedAblationJointDropMin),
      Math.abs(jointDropMax - thresholds.expectedAblationJointDropMax),
      Math.abs(propDropMin - thresholds.expectedAblationPropDropMin),
      Math.abs(propDropMax - thresholds.expectedAblationPropDropMax),
    ),
  );
  return {
    variants: rows.length,
    derivedDrop,
    sourceDrop,
    f1RiseMin,
    f1RiseMax,
    judgeDrop,
    jointDropMin,
    jointDropMax,
    propDropMin,
    propDropMax,
    maxResidual,
  };
}

// ---------------------------------------------------------------- two-round reading

function twoRoundReadingOf(
  rows: readonly MdTwoRoundRowInput[],
  thresholds: MdThresholds,
): MdTwoRoundReading {
  const byId = indexById(rows) as Record<MdTwoRoundId, MdTwoRoundRowInput>;
  const single = byId.singleActivity;
  const simple = byId.simpleInvalidation;
  const full = byId.fullDune;
  let residual = 0;
  for (const row of rows) {
    residual = Math.max(residual, Math.abs(row.overall - mdRound2((row.source + row.derived) / 2)));
  }
  const invalidationDerivedGap = mdRound2(full.derived - simple.derived);
  const invalidationSourceGap = mdRound2(full.source - simple.source);
  const singleDerivedGap = mdRound2(full.derived - single.derived);
  const singleSourceGap = mdRound2(full.source - single.source);
  const pairs: Array<readonly [number, number]> = [
    [single.source, thresholds.expectedSingleActivitySource],
    [single.derived, thresholds.expectedSingleActivityDerived],
    [single.overall, thresholds.expectedSingleActivityOverall],
    [simple.source, thresholds.expectedSimpleInvalidationSource],
    [simple.derived, thresholds.expectedSimpleInvalidationDerived],
    [simple.overall, thresholds.expectedSimpleInvalidationOverall],
    [full.source, thresholds.expectedFullDuneSource],
    [full.derived, thresholds.expectedFullDuneDerived],
    [full.overall, thresholds.expectedFullDuneOverall],
    [invalidationDerivedGap, thresholds.expectedInvalidationDerivedGap],
    [invalidationSourceGap, thresholds.expectedInvalidationSourceGap],
  ];
  for (const [actual, expected] of pairs) {
    residual = Math.max(residual, Math.abs(actual - expected));
  }
  return {
    variants: rows.length,
    singleSource: single.source,
    singleDerived: single.derived,
    singleOverall: single.overall,
    simpleSource: simple.source,
    simpleDerived: simple.derived,
    simpleOverall: simple.overall,
    fullSource: full.source,
    fullDerived: full.derived,
    fullOverall: full.overall,
    invalidationDerivedGap,
    invalidationSourceGap,
    singleDerivedGap,
    singleSourceGap,
    maxResidual: mdRound2(residual),
  };
}

// ---------------------------------------------------------------- sensitivity reading

function sensitivityReadingOf(
  sensitivity: MdSensitivityInput,
  thresholds: MdThresholds,
): MdSensitivityReading {
  const supersede = sensitivity.supersedeWeight;
  const prior = sensitivity.currentnessPrior;
  const defaultSupersede = supersede.find((row) => row.value === 8)!;
  const defaultPrior = prior.find((row) => row.value === 1)!;
  const defaultConsistent = [
    defaultSupersede.source === defaultPrior.source,
    defaultSupersede.derived === defaultPrior.derived,
    defaultSupersede.joint === defaultPrior.joint,
    defaultSupersede.prop === defaultPrior.prop,
  ].every(Boolean);
  const allRows = [...supersede, ...prior];
  const peakDerived = mdMax(allRows.map((row) => row.derived));
  const peakProp = mdMax(allRows.map((row) => row.prop));
  const supersedeLowDerived = supersede.find((row) => row.value === 1)!.derived;
  const supersedeHighDerived = supersede.find((row) => row.value === 16)!.derived;
  const priorFourDerived = prior.find((row) => row.value === 4)!.derived;
  const plateauValues = supersede.filter((row) => [4, 8, 16].includes(row.value));
  const plateauMinDerived = mdMin(plateauValues.map((row) => row.derived));
  const pairs: Array<readonly [number, number]> = [
    [defaultSupersede.source, thresholds.expectedDefaultSource],
    [defaultSupersede.derived, thresholds.expectedDefaultDerived],
    [defaultSupersede.joint, thresholds.expectedDefaultJoint],
    [defaultSupersede.prop, thresholds.expectedDefaultProp],
    [supersedeLowDerived, thresholds.expectedSupersedeLowDerived],
    [supersedeHighDerived, thresholds.expectedSupersedeHighDerived],
    [priorFourDerived, thresholds.expectedPriorFourDerived],
    [plateauMinDerived, thresholds.expectedPlateauMinDerived],
    [peakProp, thresholds.expectedPeakProp],
  ];
  let residual = 0;
  for (const [actual, expected] of pairs) residual = Math.max(residual, Math.abs(actual - expected));
  return {
    points: supersede.length,
    defaultConsistent,
    defaultSource: defaultSupersede.source,
    defaultDerived: defaultSupersede.derived,
    defaultJoint: defaultSupersede.joint,
    defaultProp: defaultSupersede.prop,
    peakDerived,
    peakProp,
    supersedeLowDerived,
    supersedeHighDerived,
    priorFourDerived,
    plateauMinDerived,
    maxResidual: mdRound2(residual),
  };
}

// ---------------------------------------------------------------- cost reading

function costReadingOf(cost: MdCostInput, thresholds: MdThresholds): MdCostReading {
  const dune = cost.dune;
  const bm25 = cost.bm25Rag;
  const duneTotalTokens = mdRound2(dune.inputTokens + dune.outputTokens);
  const bm25TotalTokens = mdRound2(bm25.inputTokens + bm25.outputTokens);
  const inputRatio = mdRound2(dune.inputTokens / bm25.inputTokens);
  const outputRatio = mdRound2(dune.outputTokens / bm25.outputTokens);
  const totalRatio = mdRound2(duneTotalTokens / bm25TotalTokens);
  const httpRatio = mdRound2(dune.httpSeconds / bm25.httpSeconds);
  const rssDiffMiB = mdRound2(dune.peakRssMiB - bm25.peakRssMiB);
  const maxTokenResidual = mdRound2(
    Math.max(
      Math.abs(dune.answerCalls - thresholds.expectedCostCalls),
      Math.abs(dune.inputTokens - thresholds.expectedDuneInputTokens),
      Math.abs(dune.outputTokens - thresholds.expectedDuneOutputTokens),
      Math.abs(bm25.inputTokens - thresholds.expectedBm25InputTokens),
      Math.abs(bm25.outputTokens - thresholds.expectedBm25OutputTokens),
      Math.abs(dune.httpSeconds - thresholds.expectedDuneHttpSeconds),
      Math.abs(bm25.httpSeconds - thresholds.expectedBm25HttpSeconds),
      Math.abs(dune.peakRssMiB - thresholds.expectedDuneRssMiB),
      Math.abs(bm25.peakRssMiB - thresholds.expectedBm25RssMiB),
      Math.abs(dune.graphSolveSec - thresholds.expectedDuneGraphSolveSec),
      Math.abs(dune.truncations - thresholds.expectedDuneTruncations),
      Math.abs(cost.responsesChecked - thresholds.expectedResponsesChecked),
      Math.abs(dune.outputCapTokens - thresholds.expectedDuneOutputCap),
      Math.abs(bm25.outputCapTokens - thresholds.expectedBm25OutputCap),
    ),
  );
  return {
    scenarios: cost.scenarios,
    responsesChecked: cost.responsesChecked,
    calls: dune.answerCalls,
    callsAligned: dune.answerCalls === bm25.answerCalls,
    duneTotalTokens,
    bm25TotalTokens,
    inputRatio,
    outputRatio,
    totalRatio,
    httpRatio,
    rssDiffMiB,
    duneHttpSeconds: dune.httpSeconds,
    bm25HttpSeconds: bm25.httpSeconds,
    duneTruncations: dune.truncations,
    maxTokenResidual,
  };
}

// ---------------------------------------------------------------- replay reading

function mdPolicyError(policy: MdReplayPolicyId, episode: MdReplayEpisodeInput): boolean {
  if (policy === 'fullPropagation') return false;
  if (policy === 'retrieveOnly') return episode.updated;
  if (policy === 'writeBackNoPropagation') return episode.updated && episode.writeBack;
  if (policy === 'singleActivity') return episode.updated && episode.supersedes;
  if (policy === 'simpleInvalidation') return episode.updated && episode.recomputable;
  return episode.updated && episode.dependsOn;
}

function replayReadingOf(replay: MdReplayInput): MdReplayReading {
  const errors = {} as Record<MdReplayPolicyId, number>;
  const signatures = {} as Record<MdReplayPolicyId, string>;
  const errorIds = {} as Record<MdReplayPolicyId, string[]>;
  for (const policy of MD_REPLAY_POLICY_IDS) {
    const ids = replay.episodes.filter((episode) => mdPolicyError(policy, episode)).map((episode) => episode.id);
    errors[policy] = ids.length;
    signatures[policy] = ids.join(',');
    errorIds[policy] = ids;
  }
  const ablationErrors = MD_REPLAY_ABLATION_POLICY_IDS.map((policy) => errors[policy]);
  const ablationMin = mdMin(ablationErrors);
  const ablationMax = mdMax(ablationErrors);
  const fullErrors = errors.fullPropagation;
  const uniqueSignatures = new Set(MD_REPLAY_POLICY_IDS.map((policy) => signatures[policy])).size;
  const retrieveSet = new Set(errorIds.retrieveOnly);
  const updatedIds = replay.episodes.filter((episode) => episode.updated).map((episode) => episode.id);
  const retrieveOnlyMatchesUpdates = [
    updatedIds.length === retrieveSet.size,
    updatedIds.every((id) => retrieveSet.has(id)),
  ].every(Boolean);
  const writeBackSet = new Set(errorIds.writeBackNoPropagation);
  const writeBackIds = replay.episodes.filter((episode) => episode.writeBack).map((episode) => episode.id);
  const writeBackErrorsCoverWrites = [
    writeBackIds.length === writeBackSet.size,
    writeBackIds.every((id) => writeBackSet.has(id)),
  ].every(Boolean);
  return {
    episodes: replay.episodes.length,
    policies: replay.policies.length,
    errors,
    signatures,
    ablationMin,
    ablationMax,
    fullErrors,
    uniqueSignatures,
    retrieveOnlyMatchesUpdates,
    writeBackErrorsCoverWrites,
  };
}

// ---------------------------------------------------------------- build

export function buildDerivedMemoryMaintenanceGate(rawInput: unknown): MdRecord {
  validateDerivedMemoryMaintenanceInput(rawInput);
  const input = rawInput;
  const thresholds = input.thresholds;
  const dataset = datasetReadingOf(input.dataset, thresholds);
  const protocol = protocolReadingOf(input);
  const primary = primaryReadingOf(input);
  const propagation = propagationReadingOf(input.secondary.propagation, input.primary.methods, thresholds);
  const belief = beliefReadingOf(input.secondary.belief, thresholds);
  const external = externalReadingOf(input.secondary.external, thresholds);
  const ablation = ablationReadingOf(input.secondary.componentAblation, thresholds);
  const twoRound = twoRoundReadingOf(input.secondary.twoRoundAblation, thresholds);
  const sensitivity = sensitivityReadingOf(input.secondary.sensitivity, thresholds);
  const cost = costReadingOf(input.secondary.cost, thresholds);
  const replay = replayReadingOf(input.replay);

  const cores: MdCore = {
    datasetCompositionReconciles: [
      dataset.scenarios === thresholds.expectedDsScenarios,
      dataset.qaPairs === thresholds.expectedDsQa,
      dataset.seScenarios === thresholds.expectedSeScenarios,
      dataset.epScenarios === thresholds.expectedEpScenarios,
      dataset.toolScenarios === thresholds.expectedToolScenarios,
      dataset.seQaPerRound === thresholds.expectedSeQaPerRound,
      dataset.epQaPerRound === thresholds.expectedEpQaPerRound,
      dataset.toolQaPerRound === thresholds.expectedToolQaPerRound,
      dataset.seQaPerRound === dataset.seScenarios * 2,
      dataset.epQaPerRound === dataset.epScenarios * 2,
      dataset.toolQaPerRound === dataset.toolScenarios * 2,
      dataset.seHop === thresholds.expectedDerivedHopSe,
      dataset.epHop === thresholds.expectedDerivedHopEp,
      dataset.toolHop === thresholds.expectedDerivedHopTool,
      dataset.seUniquePct >= thresholds.minSeUniquePct,
      dataset.seDupPct <= thresholds.maxSeDupPct,
      dataset.epUniquePct >= thresholds.minEpUniquePct,
      dataset.epDupPct <= thresholds.maxEpDupPct,
      dataset.toolUniquePct >= thresholds.minToolUniquePct,
      dataset.toolDupPct <= thresholds.maxToolDupPct,
    ].every(Boolean),
    annotationAuditReconciles: [
      dataset.maxAuditResidualPp <= thresholds.maxAuditMeanResidualPp,
      dataset.annotatedScenarios === thresholds.expectedAnnotatedScenarios,
      dataset.annotators === thresholds.expectedAnnotators,
      dataset.spotCheckInstances === thresholds.expectedSpotCheckInstances,
    ].every(Boolean),
    scenarioTaxonomyBalanced: [
      dataset.seCategories === thresholds.expectedSeCategories,
      dataset.sePerCategory === thresholds.expectedSePerCategory,
      dataset.seCategoryProduct === dataset.seScenarios,
      dataset.epSourceClasses === thresholds.expectedEpSourceClasses,
      dataset.epDownstreamClasses === thresholds.expectedEpDownstreamClasses,
      dataset.epActivities === thresholds.expectedEpActivities,
      dataset.epEvidenceFamilies === thresholds.expectedEpEvidenceFamilies,
      dataset.taxonomyEpScenarios === thresholds.expectedTaxonomyEpScenarios,
      dataset.toolCategories === thresholds.expectedToolCategories,
      dataset.taxonomyToolScenarios === thresholds.expectedTaxonomyToolScenarios,
      dataset.toolPerCategory * dataset.toolCategories === dataset.taxonomyToolScenarios,
      dataset.multiUpdateSharePct === thresholds.expectedMultiUpdatePct,
      dataset.uncertaintyAwareSharePct === thresholds.expectedUncertaintyAwarePct,
    ].every(Boolean),
    protocolConfigurationPinned: protocol.configOk,
    writebackIntegrityHolds: protocol.integrityOk,
    mainTableAveragesReconcile: [
      primary.rows === thresholds.primaryMethods,
      primary.maxAverageResidual <= thresholds.maxPrimaryAverageResidual,
    ].every(Boolean),
    duneGapClaimsHold: primary.maxGainResidualPp <= thresholds.maxGainResidualPp,
    duneLeadsStrongestBaseline: primary.maxLeadResidualPp <= thresholds.maxLeadResidualPp,
    duneLeadsAllDerivedColumns: [
      primary.derivedBestColumns === thresholds.expectedDuneDerivedBestColumns,
      primary.derivedMarginMin >= thresholds.minDuneDerivedMargin,
    ].every(Boolean),
    derivedLagsSourceMostly: [
      primary.derivedBelowSourceCount === thresholds.expectedBaselinesWithDerivedBelowSource,
      primary.maxLagResidualPp <= thresholds.maxLagResidualPp,
    ].every(Boolean),
    propagationAveragesReconcile: [
      propagation.rows === thresholds.propagationMethods,
      propagation.maxAverageResidual <= thresholds.maxPropagationAverageResidual,
    ].every(Boolean),
    propagationOrderingHolds: propagation.maxOrderResidual <= thresholds.maxPropagationOrderResidual,
    toolResidualZeroYetDerivedLow: [
      propagation.toolOldResidualMax <= thresholds.toolOldResidualMax,
      propagation.toolZeroResidualMethods === thresholds.expectedToolZeroResidualMethods,
      propagation.maxToolResidualPp <= thresholds.maxToolDerivedResidualPp,
      propagation.toolBelowEp,
    ].every(Boolean),
    beliefJudgeGapWide: [
      belief.methods === thresholds.beliefMethods,
      belief.maxResidualPp <= thresholds.maxBeliefResidualPp,
    ].every(Boolean),
    externalBenchmarksMixed: [
      external.cases === thresholds.externalCases,
      external.outcomesOk,
      external.maxResidualPp <= thresholds.maxExternalResidualPp,
    ].every(Boolean),
    componentAblationSeparatesDerivedFromF1: [
      ablation.variants === thresholds.ablationVariants,
      ablation.maxResidual <= thresholds.maxAblationResidual,
    ].every(Boolean),
    twoRoundAblationReconciles: [
      twoRound.variants === thresholds.twoRoundVariants,
      twoRound.maxResidual <= thresholds.maxTwoRoundResidual,
    ].every(Boolean),
    sensitivityPeaksAtDefault: [
      sensitivity.points === thresholds.sensitivityPoints,
      sensitivity.defaultConsistent,
      sensitivity.maxResidual <= thresholds.maxSensitivityResidual,
    ].every(Boolean),
    costProfileQuantified: [
      cost.scenarios === thresholds.expectedCostScenarios,
      cost.responsesChecked === thresholds.expectedResponsesChecked,
      cost.calls === thresholds.expectedCostCalls,
      cost.callsAligned,
      cost.inputRatio >= thresholds.minCostInputRatio,
      cost.outputRatio >= thresholds.minCostOutputRatio,
      cost.totalRatio >= thresholds.minCostTotalRatio,
      cost.httpRatio >= thresholds.minCostHttpRatio,
      cost.rssDiffMiB >= thresholds.minCostRssDiffMiB,
      cost.duneTruncations === thresholds.expectedDuneTruncations,
      cost.maxTokenResidual <= thresholds.maxTokenResidual,
    ].every(Boolean),
    replayRetrievalOnlyFailsOnUpdates: [
      replay.episodes === thresholds.expectedReplayEpisodes,
      replay.policies === thresholds.expectedReplayPolicies,
      replay.errors.retrieveOnly === thresholds.expectedRetrieveOnlyErrors,
      replay.retrieveOnlyMatchesUpdates,
    ].every(Boolean),
    replayWriteBackWithoutPropagation: [
      replay.errors.writeBackNoPropagation === thresholds.expectedWriteBackErrors,
      replay.writeBackErrorsCoverWrites,
    ].every(Boolean),
    replayGraphEdgesAndFullPropagation: [
      replay.errors.singleActivity === thresholds.expectedSingleActivityErrors,
      replay.errors.simpleInvalidation === thresholds.expectedSimpleInvalidationErrors,
      replay.errors.noDerivedEdge === thresholds.expectedNoDerivedEdgeErrors,
      replay.fullErrors <= thresholds.maxReplayFullErrors,
      replay.ablationMin >= thresholds.minReplayAblationErrors,
      replay.ablationMax <= thresholds.maxReplayAblationErrors,
      replay.uniqueSignatures === thresholds.expectedReplayUniqueSignatures,
    ].every(Boolean),
  };
  const replicationVerified = Object.values(cores).every(Boolean);
  const verdict: MdVerdict = { ...cores, replicationVerified };
  const dimensions: MdDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason: 'recomputes dataset composition, main-table averages, DUNE gain claims, strongest-baseline leads, derived-column margins, propagation averages, old-answer residual, ablations, sensitivity, cost ratios and the 12-episode replay from the committed fixture; no model or generator call',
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
      reason: 'the 12-episode replay is a deterministic synthetic derived-memory graph state machine, not a run of DUNE, the eight baselines or DRM-bench',
    },
  ];
  return {
    schema: DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA,
    metric: DERIVED_MEMORY_MAINTENANCE_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      protocol,
      primary,
      propagation,
      belief,
      external,
      ablation,
      twoRound,
      sensitivity,
      cost,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The 12-episode replay is a deterministic synthetic derived-memory graph state machine, not the DRM-bench scenarios or a run of DUNE and the eight baselines.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'Printed averages and residuals are recomputed within rounding tolerance and the largest residuals are recorded, not repaired.',
      'The cost profile is the per-scenario Qwen-Flash token and latency reading on 50 DRM-SE scenarios; no currency claim is made by this gate.',
      'The sensitivity ablation reports the table values as printed at one decimal and pins the recomputable 7.1-7.7 propagation drop rather than the 7.8 text bound.',
    ],
  };
}

export function checkDerivedMemoryMaintenanceGate(record: unknown, input: unknown): MdRecord {
  const validated = buildDerivedMemoryMaintenanceGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as MdRecord;
}

export const MD_VERDICT_LINES: readonly { readonly key: keyof MdCore; readonly label: string }[] = [
  { key: 'datasetCompositionReconciles', label: 'dataset composition reconciles' },
  { key: 'annotationAuditReconciles', label: 'annotation audit reconciles' },
  { key: 'scenarioTaxonomyBalanced', label: 'scenario taxonomy balanced' },
  { key: 'protocolConfigurationPinned', label: 'protocol configuration pinned' },
  { key: 'writebackIntegrityHolds', label: 'writeback integrity holds' },
  { key: 'mainTableAveragesReconcile', label: 'main table averages reconcile' },
  { key: 'duneGapClaimsHold', label: 'DUNE gap claims hold' },
  { key: 'duneLeadsStrongestBaseline', label: 'DUNE leads strongest baseline' },
  { key: 'duneLeadsAllDerivedColumns', label: 'DUNE leads every derived column' },
  { key: 'derivedLagsSourceMostly', label: 'derived lags source mostly' },
  { key: 'propagationAveragesReconcile', label: 'propagation averages reconcile' },
  { key: 'propagationOrderingHolds', label: 'propagation ordering holds' },
  { key: 'toolResidualZeroYetDerivedLow', label: 'tool residual zero yet derived low' },
  { key: 'beliefJudgeGapWide', label: 'belief judge gap wide' },
  { key: 'externalBenchmarksMixed', label: 'external benchmarks mixed' },
  { key: 'componentAblationSeparatesDerivedFromF1', label: 'component ablation separates derived from F1' },
  { key: 'twoRoundAblationReconciles', label: 'two-round ablation reconciles' },
  { key: 'sensitivityPeaksAtDefault', label: 'sensitivity peaks at default' },
  { key: 'costProfileQuantified', label: 'cost profile quantified' },
  { key: 'replayRetrievalOnlyFailsOnUpdates', label: 'replay retrieval-only fails on updates' },
  { key: 'replayWriteBackWithoutPropagation', label: 'replay writeback without propagation persists old' },
  { key: 'replayGraphEdgesAndFullPropagation', label: 'replay graph edges and full propagation clean' },
];

export function derivedMemoryMaintenanceGateLines(record: MdRecord): string[] {
  const reading = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: scenarios=${reading.dataset.scenarios} qa=${reading.dataset.qaPairs} ` +
    `se=${reading.dataset.seScenarios} ep=${reading.dataset.epScenarios} tool=${reading.dataset.toolScenarios} ` +
    `hops=${reading.dataset.seHop}/${reading.dataset.epHop}/${reading.dataset.toolHop}`,
  );
  lines.push(
    `audit: nodes=${reading.dataset.nodeMeanF1} edges=${reading.dataset.edgeMeanF1} ` +
    `annot=${reading.dataset.annotatedScenarios}/${reading.dataset.annotators}/${reading.dataset.spotCheckInstances} ` +
    `taxonomy=${reading.dataset.seCategories}x${reading.dataset.sePerCategory}/` +
    `${reading.dataset.epSourceClasses}-${reading.dataset.epDownstreamClasses}-` +
    `${reading.dataset.epActivities}-${reading.dataset.epEvidenceFamilies}/${reading.dataset.toolCategories}`,
  );
  lines.push(
    `protocol: generator=${reading.protocol.answerModel} judge=${reading.protocol.judgeModel} ` +
    `topK=${reading.protocol.topK} params=${reading.protocol.lambdaV}/${reading.protocol.lambdaC}/` +
    `${reading.protocol.wSupport}/${reading.protocol.wContradict}/${reading.protocol.wDepend}/` +
    `${reading.protocol.wSupersede} iter=${reading.protocol.maxIterations} ` +
    `tol=${reading.protocol.tolerance}`,
  );
  lines.push(
    `integrity: batch=${reading.protocol.batchScenarios} ` +
    `writebacks=${reading.protocol.writebacksPerMode}+${reading.protocol.writebacksPerMode} ` +
    `added=${reading.protocol.writebackAdded} skipped=${reading.protocol.writebackSkipped} ` +
    `failed=${reading.protocol.writebackFailed}`,
  );
  lines.push(
    `primary: rows=${reading.primary.rows} avgResidual=${reading.primary.maxAverageResidual} ` +
    `gaps=${reading.primary.f1Gap}/${reading.primary.judgeGap}/${reading.primary.sourceGap}/${reading.primary.derivedGap} ` +
    `lead=${reading.primary.f1Lead}/${reading.primary.sourceLead}/${reading.primary.derivedLead}/${reading.primary.toolDerivedLead}`,
  );
  lines.push(
    `derived: duneBest=${reading.primary.duneDerived} lagCount=${reading.primary.derivedBelowSourceCount} ` +
    `duneGap=${reading.primary.duneSourceDerivedGap} powerOverage=${reading.primary.powerMemOverage} ` +
    `marginMin=${reading.primary.derivedMarginMin}`,
  );
  lines.push(
    `propagation: rows=${reading.propagation.rows} avgResidual=${reading.propagation.maxAverageResidual} ` +
    `duneProp=${reading.propagation.duneProp} duneOld=${reading.propagation.duneOld} ` +
    `seBest=${reading.propagation.seBestProp} toolOldMax=${reading.propagation.toolOldResidualMax}`,
  );
  lines.push(
    `belief: methods=${reading.belief.methods} dune=${reading.belief.dunePct} ` +
    `bestBase=${reading.belief.bestBaselinePct} lead=${reading.belief.leadPp} min=${reading.belief.minPct}`,
  );
  lines.push(
    `external: memeCascade=${reading.external.cascadeDune}/${reading.external.cascadeBaseline} ` +
    `memeDeletion=${reading.external.deletionDune}/${reading.external.deletionBaseline} ` +
    `mabSF=${reading.external.sfDune}/${reading.external.sfBaseline}`,
  );
  lines.push(
    `ablation: derivedDrop=${reading.ablation.derivedDrop} sourceDrop=${reading.ablation.sourceDrop} ` +
    `f1Rise=${reading.ablation.f1RiseMin}/${reading.ablation.f1RiseMax} ` +
    `twoRound=${reading.twoRound.singleSource}/${reading.twoRound.simpleSource}/${reading.twoRound.fullSource}`,
  );
  lines.push(
    `sensitivity: default=${reading.sensitivity.defaultSource}/${reading.sensitivity.defaultDerived}/` +
    `${reading.sensitivity.defaultJoint}/${reading.sensitivity.defaultProp} ` +
    `plateauMin=${reading.sensitivity.plateauMinDerived} ` +
    `lambda4=${reading.sensitivity.priorFourDerived}`,
  );
  lines.push(
    `cost: tokens=${reading.cost.duneTotalTokens}/${reading.cost.bm25TotalTokens} ` +
    `inRatio=${reading.cost.inputRatio} outRatio=${reading.cost.outputRatio} ` +
    `latency=${reading.cost.duneHttpSeconds}/${reading.cost.bm25HttpSeconds} ` +
    `trunc=${reading.cost.duneTruncations}/${reading.cost.responsesChecked}`,
  );
  lines.push(
    `replay: episodes=${reading.replay.episodes} policies=${reading.replay.policies} ` +
    `fullErrors=${reading.replay.fullErrors} ablation=${reading.replay.ablationMin}-${reading.replay.ablationMax} ` +
    `signatures=${reading.replay.uniqueSignatures}`,
  );
  for (const entry of MD_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

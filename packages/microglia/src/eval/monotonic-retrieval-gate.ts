import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * R372 monotonic-retrieval-paradox gate.
 *
 * Zero-call evidence ledger over MRP (arXiv:2612.28115v1): candidate-local
 * retrieval support is monotonic while conversational validity is not, so an
 * extended history never lowers a superseded commitment's score and stale
 * items keep winning. The fixture carries the paper's benchmark matrix,
 * Protocol 1 deterministic audit, Mem0 stochastic arm, chain grid, failure
 * decomposition, snapshot arm, completeness diagnostic, escape-route table,
 * compaction case study, 64 Wilson intervals and a 12-scenario deterministic
 * mechanism replay. The gate recomputes every reading from the fixture and
 * compares it to the thresholds. Published figures live only in reference and
 * never enter a verdict. No model, embedding, storage or network call is made.
 */

export const MRP_GATE_SCHEMA = 'microglia.monotonic-retrieval-gate/1';
export const MRP_GATE_METRIC = 'monotonic-retrieval-paradox@state-validity-audit/1';

export const MRP_BENCHMARK_IDS = [
  'horizonBench',
  'locomoPlus',
  'longMemEvalKu',
  'personaMem',
  'multiWoz',
  'haluMem',
] as const;
export const MRP_FEATURE_STATUSES = ['yes', 'partial', 'absent'] as const;
export const MRP_PROVENANCES = ['llmSim', 'mixed', 'human'] as const;
export const MRP_SCORER_IDS = [
  'allMiniLm',
  'bgeSmall',
  'crossEncoderMiniLm',
  'bm25',
  'mxbaiEmbedLarge',
] as const;
export const MRP_MAIN_SYSTEM_IDS = [
  'cosine',
  'witness',
  'twoChannelTopical',
  'twoChannelLexical',
  'slotOverwrite',
  'mem0',
] as const;
export const MRP_RETRIEVAL_SYSTEM_IDS = ['cosine', 'witness', 'twoChannel', 'mem0'] as const;
export const MRP_TEMPLATE_CLASSES = ['cosine', 'regex', 'llmExtractor'] as const;
export const MRP_ESCAPE_MECHANISMS = [
  'recencyWeighting',
  'latestValueOverwrite',
  'extractionMemory',
  'supersessionGraph',
  'summarizationCompaction',
  'fullHistoryPrompting',
  'generationTimeResolution',
] as const;
export const MRP_DEPTHS = [1, 2, 8] as const;
export const MRP_REPLAY_IDS = [
  'rp01', 'rp02', 'rp03', 'rp04', 'rp05', 'rp06',
  'rp07', 'rp08', 'rp09', 'rp10', 'rp11', 'rp12',
] as const;
export const MRP_REPLAY_POLICIES = [
  'closedFamilySingleSlot',
  'candidateLocal',
  'snapshotTopRanked',
] as const;

export const MRP_REPORTED_KEYS = [
  'benchmark', 'benchmarksAudited', 'depths', 'conversationsPerCell', 'deterministicComparisons',
  'cosineMaxDelta', 'rankChanges', 'top5Changes', 'eligibilityChanges', 'neutralFalsePositives',
  'bm25Epsilon', 'regexFamilyCoveragePct', 'carrierRecallMinPct', 'carrierRecallMaxPct',
  'carrierPrecision', 'entityRisTest', 'markerRisTest', 'markerPermP', 'entityPermP', 'hcPositive',
  'hcTotal', 'cosineM1', 'cosineM8', 'mem0M1', 'mem0M8', 'topicalM8', 'mem0SupersededM8',
  'mem0UnresolvedM8', 'staleM8', 'absentM8', 'presentM8', 'bareStaleDeltaPp', 'bareStaleP',
  'staleOnlyStale', 'snapshotStored', 'snapshotMarkedCorrect', 'snapshotTotalStale',
  'completenessObservedM1', 'completenessObservedM8', 'compactionSummariesPreserve',
  'compactionConversations', 'closedFamilyPct', 'closedFamilyEmbeddings', 'closedFamilyLlmCalls',
  'replayClosedCorrect', 'replayCandidateWrong', 'replaySnapshotWrong',
] as const;

export const MRP_EXPECTED_FEATURE_ROWS = 6;
export const MRP_EXPECTED_WILSON_INTERVALS = 64;
export const MRP_EXPECTED_REPLAY_SCENARIOS = 12;

const MRP_THRESHOLD_KINDS = {
  expectedBenchmarks: 'positiveInt',
  expectedFeatureRows: 'positiveInt',
  expectedDepths: 'positiveInt',
  expectedConversationsPerCell: 'positiveInt',
  expectedScorers: 'positiveInt',
  expectedMainSystems: 'positiveInt',
  expectedRetrievalSystems: 'positiveInt',
  expectedTemplateFamilies: 'positiveInt',
  expectedCandidatePoolTurns: 'positiveInt',
  expectedTopK: 'positiveInt',
  expectedExplicitCarrierAbsent: 'positiveInt',
  expectedExplicitCarrierPartial: 'positiveInt',
  expectedExplicitCarrierYes: 'nonNegativeInt',
  expectedSupersededAbsent: 'positiveInt',
  expectedSupersededPartial: 'positiveInt',
  expectedSupersededYes: 'positiveInt',
  expectedLlmSimProvenance: 'positiveInt',
  expectedMixedProvenance: 'positiveInt',
  expectedHumanProvenance: 'positiveInt',
  expectedAnswerModel: 'string',
  expectedExtractionModel: 'string',
  expectedPipelineEmbedder: 'string',
  expectedProtocolBaseConversations: 'positiveInt',
  expectedProtocolVariants: 'positiveInt',
  expectedProtocolBaseUnits: 'positiveInt',
  expectedProtocolFamilies: 'positiveInt',
  expectedProtocolComparisons: 'positiveInt',
  expectedProtocolNeutralHistories: 'positiveInt',
  maxCosineDelta: 'positiveNumber',
  expectedRankChanges: 'positiveInt',
  expectedRankDown: 'positiveInt',
  expectedRankUp: 'positiveInt',
  expectedTop5Changes: 'nonNegativeInt',
  expectedEligibilityChanges: 'positiveInt',
  expectedDetectorPositive: 'positiveInt',
  expectedDetectorNegative: 'nonNegativeInt',
  expectedNeutralFalsePositives: 'nonNegativeInt',
  expectedBm25ScoreMin: 'positiveNumber',
  expectedBm25ScoreMax: 'positiveNumber',
  expectedBm25DropHC: 'positiveNumber',
  expectedBm25DropHN: 'positiveNumber',
  expectedBm25MeanShift: 'positiveNumber',
  maxBm25Epsilon: 'positiveNumber',
  expectedFiredFamilies: 'positiveInt',
  expectedFiredFamilyFires: 'positiveInt',
  expectedRegexCoverageNumerator: 'positiveInt',
  expectedRegexCoverageDenominator: 'positiveInt',
  expectedThresholdEvidenceCoveragePct: 'percent',
  expectedCarrierRecallMin: 'positiveInt',
  expectedCarrierRecallMax: 'positiveInt',
  expectedCarrierPrecision: 'positiveNumber',
  expectedTemplateClassRows: 'positiveInt',
  expectedCosineTemplateCoverage: 'nonNegativeInt',
  expectedRegexTemplateCoverage: 'positiveInt',
  expectedMem0TemplateCoverage: 'positiveInt',
  expectedMem0MarkerItems: 'positiveInt',
  expectedMem0MarkerTotal: 'positiveInt',
  expectedRandomItems: 'positiveInt',
  expectedRandomReplicates: 'positiveInt',
  expectedRandomIngests: 'positiveInt',
  expectedCalibrationItems: 'positiveInt',
  expectedTestItems: 'positiveInt',
  expectedPermutations: 'positiveInt',
  expectedEntityRisTest: 'positiveNumber',
  expectedEntityRisNull: 'number',
  expectedEntityMeanDRN: 'positiveNumber',
  expectedEntityMeanDNull: 'positiveNumber',
  maxEntityPermP: 'positiveNumber',
  expectedMarkerRisTest: 'positiveNumber',
  expectedMarkerRisNull: 'number',
  expectedMarkerMeanDRN: 'positiveNumber',
  expectedMarkerMeanDNull: 'positiveNumber',
  maxMarkerPermP: 'positiveNumber',
  expectedHrPositive: 'positiveInt',
  expectedHnPositive: 'nonNegativeInt',
  expectedTestPositive: 'positiveInt',
  expectedMarkerTotal: 'positiveInt',
  expectedMarkerTestTotal: 'positiveInt',
  expectedHcPositive: 'positiveInt',
  expectedHcTotal: 'positiveInt',
  expectedHcRuns: 'positiveInt',
  expectedHcRunsTotal: 'positiveInt',
  expectedHcLow: 'positiveNumber',
  expectedHcHigh: 'positiveNumber',
  expectedHcHnPositive: 'nonNegativeInt',
  expectedHcHrPositive: 'positiveInt',
  expectedCalibrationRows: 'positiveInt',
  expectedCalibrationDepths: 'positiveInt',
  maxAbsDeltaBMean: 'positiveNumber',
  maxAbsDeltaBP5: 'positiveNumber',
  maxAbsDeltaBP95: 'positiveNumber',
  maxFracDeltaHPos: 'nonNegativeInt',
  expectedDeltaHM1: 'number',
  expectedDeltaHM2: 'number',
  expectedInversionMin: 'positiveInt',
  expectedInversionMax: 'positiveInt',
  expectedInversionM1: 'positiveInt',
  expectedMainGridSystems: 'positiveInt',
  expectedMainGridDepths: 'positiveInt',
  expectedMainGridCells: 'positiveInt',
  expectedCosineM1: 'positiveInt',
  expectedCosineM8: 'positiveInt',
  expectedWitnessM8: 'positiveInt',
  expectedTopicalM1: 'positiveInt',
  expectedTopicalM2: 'positiveInt',
  expectedTopicalM8: 'positiveInt',
  expectedLexicalM2: 'positiveInt',
  expectedLexicalM8: 'positiveInt',
  expectedSlotM1: 'positiveInt',
  expectedSlotM2: 'positiveInt',
  expectedSlotM8: 'positiveInt',
  expectedMem0M1: 'positiveInt',
  expectedMem0M2: 'positiveInt',
  expectedMem0M8: 'positiveInt',
  expectedMem0M1MarginPp: 'positiveInt',
  expectedMem0M1Low: 'positiveInt',
  expectedMem0M1High: 'positiveInt',
  expectedMem0M8MarginPp: 'positiveInt',
  expectedMem0M8Low: 'number',
  expectedMem0M8High: 'positiveInt',
  maxMem0M8P: 'positiveNumber',
  maxTwoChannelCosineP: 'positiveNumber',
  maxWitnessM2P: 'positiveNumber',
  maxMem0M8SignificanceP: 'positiveNumber',
  expectedWitnessHit1Delta: 'positiveInt',
  expectedWitnessHit1Low: 'positiveInt',
  expectedWitnessHit1High: 'positiveInt',
  expectedWitnessHit3Delta: 'positiveInt',
  expectedWitnessHit3Low: 'positiveInt',
  expectedWitnessHit3High: 'positiveInt',
  maxWitnessHitP: 'positiveNumber',
  expectedPersonaN: 'positiveInt',
  expectedPersonaHit5Gain: 'positiveNumber',
  expectedPersonaE2eGain: 'positiveNumber',
  expectedCosineM1Superseded: 'positiveInt',
  expectedCosineM1Both: 'positiveInt',
  expectedRetrievalTableRows: 'positiveInt',
  expectedRetrievalTableSystems: 'positiveInt',
  expectedRetrievalTableDepths: 'positiveInt',
  expectedCosineCoverageMin: 'positiveInt',
  expectedCosineCoverageMax: 'positiveInt',
  expectedWitnessCoverageMin: 'positiveInt',
  expectedWitnessCoverageMax: 'positiveInt',
  expectedTwoChannelCoverageMin: 'positiveInt',
  expectedTwoChannelCoverageMax: 'positiveInt',
  expectedMem0CoverageMin: 'positiveInt',
  expectedMem0CoverageMax: 'positiveInt',
  expectedMem0MentionMin: 'positiveInt',
  expectedMem0MentionMax: 'positiveInt',
  expectedMem0UnresolvedRows: 'positiveInt',
  expectedMem0UnresolvedMin: 'positiveInt',
  expectedMem0UnresolvedMax: 'positiveInt',
  expectedFailureRows: 'positiveInt',
  expectedCorrectM1: 'positiveInt',
  expectedCorrectM2: 'positiveInt',
  expectedCorrectM8: 'positiveInt',
  expectedSupersededM1: 'nonNegativeInt',
  expectedSupersededM2: 'positiveInt',
  expectedSupersededM8: 'positiveInt',
  expectedNeitherM1: 'nonNegativeInt',
  expectedNeitherM2: 'positiveInt',
  expectedNeitherM8: 'positiveInt',
  expectedStaleM8: 'positiveInt',
  expectedAbsentM8: 'positiveInt',
  expectedPresentM8: 'positiveInt',
  expectedFinalityNamedM8: 'positiveInt',
  expectedFinalityNamedPresentM8: 'positiveInt',
  expectedStaleM2: 'positiveInt',
  expectedPresentM2: 'positiveInt',
  expectedCurrentOnlyCorrect: 'positiveInt',
  expectedCurrentOnlyTotal: 'positiveInt',
  expectedCurrentOnlyPct: 'percent',
  expectedBareStaleTurned: 'positiveInt',
  expectedBareStaleTotal: 'positiveInt',
  expectedBareDeltaPp: 'positiveInt',
  expectedBareLow: 'positiveInt',
  expectedBareHigh: 'positiveInt',
  maxBareP: 'positiveNumber',
  expectedFinalityDeltaPp: 'positiveInt',
  expectedFinalityLow: 'number',
  expectedFinalityHigh: 'positiveInt',
  maxFinalityP: 'positiveNumber',
  expectedStaleOnlyStale: 'positiveInt',
  expectedStaleOnlyTotal: 'positiveInt',
  expectedSnapshotConversations: 'positiveInt',
  expectedSnapshotRevisions: 'positiveInt',
  expectedSnapshotStored: 'positiveInt',
  expectedMarkedConversations: 'positiveInt',
  expectedMarkedCorrect: 'positiveInt',
  expectedMarkedSuperseded: 'positiveInt',
  expectedMarkedAbstain: 'positiveInt',
  expectedUnmarkedConversations: 'positiveInt',
  expectedUnmarkedStale: 'positiveInt',
  expectedSnapshotTotalStale: 'positiveInt',
  expectedSnapshotCoverageAt5: 'positiveInt',
  expectedPCal: 'positiveNumber',
  expectedCalibrationCount: 'positiveInt',
  expectedCalibrationTotal: 'positiveInt',
  expectedCompletenessRows: 'positiveInt',
  expectedObservedM1: 'positiveInt',
  expectedObservedM2: 'positiveInt',
  expectedObservedM8: 'nonNegativeInt',
  expectedLastCarrierM1: 'positiveInt',
  expectedLastCarrierM2: 'positiveInt',
  expectedLastCarrierM8: 'positiveInt',
  expectedPredictionM1Pct: 'percent',
  expectedPredictionM2Pct: 'percent',
  maxPredictionPctResidual: 'positiveNumber',
  expectedPredictionM8Fraction: 'positiveNumber',
  maxPredictionFractionResidual: 'positiveNumber',
  expectedPosteriorTail: 'positiveNumber',
  maxPosteriorTailResidual: 'positiveNumber',
  expectedEscapeRows: 'positiveInt',
  expectedExitsProp1: 'positiveInt',
  expectedNoExitsProp1: 'positiveInt',
  expectedMeasuredRoutes: 'positiveInt',
  expectedUnmeasuredRoutes: 'positiveInt',
  expectedCompactionConversations: 'positiveInt',
  expectedCompactionMinTurns: 'positiveInt',
  expectedCompactionMaxTurns: 'positiveInt',
  expectedCompactionKeptTurns: 'positiveInt',
  expectedCompactionSummariesNaming: 'nonNegativeInt',
  expectedCompactionSummariesTotal: 'positiveInt',
  expectedCompactionNeverTouch: 'positiveInt',
  expectedCompactionUnrelated: 'positiveInt',
  expectedCompactionStringLevelOnly: 'boolean',
  expectedWilsonIntervals: 'positiveInt',
  maxWilsonResidual: 'positiveNumber',
  expectedReplayScenarios: 'positiveInt',
  expectedReplayClosedFamilies: 'positiveInt',
  expectedReplayPolicies: 'positiveInt',
  expectedReplayClosedCorrect: 'positiveInt',
  expectedReplayClosedWrong: 'nonNegativeInt',
  expectedReplayClosedAbstain: 'positiveInt',
  expectedReplayCandidateCorrect: 'positiveInt',
  expectedReplayCandidateWrong: 'positiveInt',
  expectedReplayCandidateAbstain: 'nonNegativeInt',
  expectedReplaySnapshotCorrect: 'positiveInt',
  expectedReplaySnapshotWrong: 'positiveInt',
  expectedReplaySnapshotAbstain: 'nonNegativeInt',
  expectedAchievableM1: 'positiveInt',
  expectedAchievableM2: 'positiveInt',
  expectedAchievableM8: 'positiveInt',
  expectedAchievableLow: 'positiveNumber',
  expectedAchievableHigh: 'positiveInt',
  expectedAchievableEmbeddings: 'nonNegativeInt',
  expectedAchievableLlmCalls: 'nonNegativeInt',
  expectedAchievableIntegrityChecks: 'positiveInt',
  expectedAchievableCarrierCountEnforced: 'boolean',
  expectedAchievableSingleTemplateParseEnforced: 'boolean',
} as const;

export type MrpThresholdKind = (typeof MRP_THRESHOLD_KINDS)[keyof typeof MRP_THRESHOLD_KINDS];
export type MrpThresholds = {
  readonly [K in keyof typeof MRP_THRESHOLD_KINDS]:
    (typeof MRP_THRESHOLD_KINDS)[K] extends 'string' ? string :
      (typeof MRP_THRESHOLD_KINDS)[K] extends 'boolean' ? boolean : number;
};

// ---------------------------------------------------------------- input types

export type MrpSourceInput = { readonly path: string; readonly sha256: string };

export type MrpPaperInput = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly venue: string;
  readonly code: string;
};

export type MrpReferenceInput = {
  readonly paper: MrpPaperInput;
  readonly note: string;
  readonly headline: string;
  readonly ledger: MrpSourceInput;
  readonly reported: { readonly [K in (typeof MRP_REPORTED_KEYS)[number]]: K extends 'benchmark' ? string : number };
};

export type MrpFeatureInput = {
  readonly benchmark: string;
  readonly currentValue: string;
  readonly supersededValue: string;
  readonly explicitCarrier: string;
  readonly implicitLabelled: string;
  readonly targetRelation: string;
  readonly turnLevelTimestamp: string;
  readonly provenance: string;
};

export type MrpDatasetInput = {
  readonly benchmarks: readonly string[];
  readonly features: readonly MrpFeatureInput[];
  readonly featureNotes: { readonly [K in 'a' | 'b' | 'c' | 'd' | 'e' | 'f']: string };
  readonly depths: readonly number[];
  readonly conversationsPerCell: number;
  readonly scorers: readonly string[];
  readonly mainSystems: readonly string[];
  readonly retrievalSystems: readonly string[];
  readonly templateFamilies: number;
  readonly answerModel: string;
  readonly extractionModel: string;
  readonly pipelineEmbedder: string;
  readonly candidatePoolTurns: number;
  readonly topK: number;
};

export type MrpCosineInput = {
  readonly maxAbsScoreDelta: number;
  readonly numericFloor: number;
  readonly rankChanges: number;
  readonly rankDisplacementsDown: number;
  readonly rankDisplacementsUp: number;
  readonly top5Changes: number;
};

export type MrpEligibilityInput = {
  readonly changed: number;
  readonly detectorPositive: number;
  readonly detectorNegative: number;
  readonly neutralFalsePositives: number;
};

export type MrpBm25Input = {
  readonly scoreMin: number;
  readonly scoreMax: number;
  readonly maxDropVsHC: number;
  readonly maxDropVsHN: number;
  readonly meanShift: number;
  readonly epsilon: number;
};

export type MrpCoverageInput = {
  readonly familyCoverageNumerator: number;
  readonly familyCoverageDenominator: number;
  readonly thresholdEvidenceCoveragePct: number;
  readonly carrierRecallMinPct: number;
  readonly carrierRecallMaxPct: number;
  readonly carrierPrecision: number;
};

export type MrpTemplateClassRowInput = {
  readonly systemClass: string;
  readonly channel: string;
  readonly coverageNumerator: number;
  readonly coverageDenominator: number;
  readonly markerItems: number | null;
  readonly markerTotal: number | null;
};

export type MrpProtocol1Input = {
  readonly baseConversations: number;
  readonly variantsPerConversation: number;
  readonly baseUnits: number;
  readonly families: readonly string[];
  readonly familyFireCounts: readonly number[];
  readonly comparisons: number;
  readonly neutralHistories: number;
  readonly cosine: MrpCosineInput;
  readonly eligibility: MrpEligibilityInput;
  readonly bm25: MrpBm25Input;
  readonly coverage: MrpCoverageInput;
  readonly templateClassRows: readonly MrpTemplateClassRowInput[];
};

export type MrpEntityInput = {
  readonly risTest: number;
  readonly risNull: number;
  readonly meanDRN: number;
  readonly meanDNull: number;
  readonly permP: number;
};

export type MrpMarkerCountsInput = {
  readonly hrPositive: number;
  readonly hnPositive: number;
  readonly testPositive: number;
  readonly total: number;
  readonly testTotal: number;
  readonly hrLow: number;
  readonly hrHigh: number;
  readonly hnLow: number;
  readonly hnHigh: number;
  readonly testLow: number;
  readonly testHigh: number;
};

export type MrpCommitmentControlInput = {
  readonly positive: number;
  readonly total: number;
  readonly runs: number;
  readonly runsTotal: number;
  readonly low: number;
  readonly high: number;
  readonly hnPositive: number;
  readonly hrPositive: number;
};

export type MrpRandomArmInput = {
  readonly items: number;
  readonly forward: number;
  readonly reversed: number;
  readonly replicates: number;
  readonly ingests: number;
  readonly calibrationItems: number;
  readonly testItems: number;
  readonly permutations: number;
  readonly entity: MrpEntityInput;
  readonly marker: MrpEntityInput;
  readonly markerCounts: MrpMarkerCountsInput;
  readonly commitmentControl: MrpCommitmentControlInput;
};

export type MrpCalibrationRowInput = {
  readonly depth: number;
  readonly deltaBMean: number;
  readonly deltaBP5: number;
  readonly deltaBP95: number;
  readonly deltaH: number;
  readonly fracDeltaHPosPct: number;
  readonly inversionPct: number;
};

export type MrpCellInput = { readonly pct: number; readonly low: number; readonly high: number };

export type MrpMainRowInput = {
  readonly system: string;
  readonly m1: MrpCellInput;
  readonly m2: MrpCellInput;
  readonly m8: MrpCellInput;
};

export type MrpRetrievalCellInput = { readonly coverage: MrpCellInput; readonly mention: MrpCellInput };

export type MrpRetrievalRowInput = {
  readonly system: string;
  readonly m1: MrpRetrievalCellInput;
  readonly m2: MrpRetrievalCellInput;
  readonly m8: MrpRetrievalCellInput;
};

export type MrpRetrievalInput = {
  readonly rows: readonly MrpRetrievalRowInput[];
  readonly unresolved: { readonly m1: MrpCellInput; readonly m2: MrpCellInput; readonly m8: MrpCellInput };
};

export type MrpFailureMem0RowInput = {
  readonly depth: number;
  readonly correct: MrpCellInput;
  readonly superseded: MrpCellInput;
  readonly neither: MrpCellInput;
};

export type MrpFailureLocalizationInput = {
  readonly staleM8: number;
  readonly absentM8: number;
  readonly presentM8: number;
  readonly finalityNamedM8: number;
  readonly finalityNamedPresentM8: number;
  readonly staleM2: number;
  readonly presentM2: number;
};

export type MrpInterventionInput = {
  readonly currentOnlyCorrect: number;
  readonly currentOnlyTotal: number;
  readonly bareStaleTurned: number;
  readonly bareStaleTotal: number;
  readonly bareDeltaPp: number;
  readonly bareLow: number;
  readonly bareHigh: number;
  readonly bareP: number;
  readonly finalityDeltaPp: number;
  readonly finalityLow: number;
  readonly finalityHigh: number;
  readonly finalityP: number;
  readonly staleOnlyStale: number;
  readonly staleOnlyTotal: number;
};

export type MrpFailureInput = {
  readonly mem0: readonly MrpFailureMem0RowInput[];
  readonly localization: MrpFailureLocalizationInput;
  readonly intervention: MrpInterventionInput;
};

export type MrpPairedInput = {
  readonly mem0TwoChannel: {
    readonly m1DeltaPp: number;
    readonly m1Low: number;
    readonly m1High: number;
    readonly m8DeltaPp: number;
    readonly m8Low: number;
    readonly m8High: number;
    readonly m8P: number;
  };
  readonly twoChannelCosinePMax: number;
  readonly witnessM2P: number;
  readonly mem0M8P: number;
  readonly witnessRetrievalM8: {
    readonly hit1DeltaPp: number;
    readonly hit1Low: number;
    readonly hit1High: number;
    readonly hit3DeltaPp: number;
    readonly hit3Low: number;
    readonly hit3High: number;
    readonly p: number;
  };
  readonly personaMem: {
    readonly n: number;
    readonly hit5GainPp: number;
    readonly endToEndGainPp: number;
  };
  readonly cosineM1: {
    readonly supersededPct: number;
    readonly bothValuesPct: number;
    readonly contextsSaved: boolean;
  };
};

export type MrpSnapshotsInput = {
  readonly conversations: number;
  readonly revisions: number;
  readonly revisionsStored: number;
  readonly markedConversations: number;
  readonly markedCorrect: number;
  readonly markedSuperseded: number;
  readonly markedAbstainOrEnumerate: number;
  readonly unmarkedConversations: number;
  readonly unmarkedContributeStale: number;
  readonly totalStale: number;
  readonly coverageAt5: number;
};

export type MrpCompletenessRowInput = {
  readonly depth: number;
  readonly observed: MrpCellInput;
  readonly lastCarrier: MrpCellInput;
};

export type MrpCompletenessInput = {
  readonly pCal: number;
  readonly calibrationCount: number;
  readonly calibrationTotal: number;
  readonly rows: readonly MrpCompletenessRowInput[];
  readonly posteriorPredictiveTail: number;
};

export type MrpEscapeRouteInput = {
  readonly mechanism: string;
  readonly exitsProp1: boolean;
  readonly measured: boolean;
  readonly failureSurface: string;
};

export type MrpCompactionInput = {
  readonly conversations: number;
  readonly minTurns: number;
  readonly maxTurns: number;
  readonly keptRecentTurns: number;
  readonly summariesNamingEitherValue: number;
  readonly summariesTotal: number;
  readonly summariesNeverTouch: number;
  readonly unrelatedKeywordMatches: number;
  readonly stringLevelOnly: boolean;
};

export type MrpAchievableInput = {
  readonly scoresPct: readonly number[];
  readonly low: number;
  readonly high: number;
  readonly embeddings: number;
  readonly llmCalls: number;
  readonly integrityChecks: number;
  readonly carrierCountEnforced: boolean;
  readonly singleTemplateParseEnforced: boolean;
};

export type MrpWilsonEntryInput = {
  readonly id: string;
  readonly k: number;
  readonly n: number;
  readonly low: number;
  readonly high: number;
};

export type MrpReplayScenarioInput = {
  readonly id: string;
  readonly depth: number;
  readonly closedFamily: boolean;
  readonly commitments: readonly string[];
  readonly recognized: readonly boolean[];
  readonly scores: readonly number[];
  readonly snapshotRanking: readonly string[];
};

export type MrpReplayInput = {
  readonly scenarios: readonly MrpReplayScenarioInput[];
  readonly policies: readonly string[];
};

export type MrpInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: MrpSourceInput;
  readonly reference: MrpReferenceInput;
  readonly thresholds: MrpThresholds;
  readonly dataset: MrpDatasetInput;
  readonly protocol1: MrpProtocol1Input;
  readonly randomArm: MrpRandomArmInput;
  readonly calibration: readonly MrpCalibrationRowInput[];
  readonly main: readonly MrpMainRowInput[];
  readonly retrieval: MrpRetrievalInput;
  readonly failure: MrpFailureInput;
  readonly paired: MrpPairedInput;
  readonly snapshots: MrpSnapshotsInput;
  readonly completeness: MrpCompletenessInput;
  readonly escapeRoutes: readonly MrpEscapeRouteInput[];
  readonly compaction: MrpCompactionInput;
  readonly achievable: MrpAchievableInput;
  readonly wilson: readonly MrpWilsonEntryInput[];
  readonly replay: MrpReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types

export type MrpDatasetReading = {
  readonly benchmarkCount: number;
  readonly featureRows: number;
  readonly explicitCarrierAbsent: number;
  readonly explicitCarrierPartial: number;
  readonly explicitCarrierYes: number;
  readonly supersededAbsent: number;
  readonly supersededPartial: number;
  readonly supersededYes: number;
  readonly llmSimProvenance: number;
  readonly mixedProvenance: number;
  readonly humanProvenance: number;
  readonly depths: number;
  readonly conversationsPerCell: number;
  readonly scorers: number;
  readonly mainSystems: number;
  readonly retrievalSystems: number;
  readonly templateFamilies: number;
  readonly candidatePoolTurns: number;
  readonly topK: number;
  readonly answerModel: string;
  readonly extractionModel: string;
  readonly pipelineEmbedder: string;
};

export type MrpProtocol1Reading = {
  readonly baseConversations: number;
  readonly variantsPerConversation: number;
  readonly baseUnits: number;
  readonly families: number;
  readonly comparisons: number;
  readonly neutralHistories: number;
  readonly cosineMaxAbsScoreDelta: number;
  readonly cosineNumericFloor: number;
  readonly rankChanges: number;
  readonly rankDown: number;
  readonly rankUp: number;
  readonly top5Changes: number;
  readonly eligibilityChanges: number;
  readonly detectorPositive: number;
  readonly detectorNegative: number;
  readonly neutralFalsePositives: number;
  readonly bm25ScoreMin: number;
  readonly bm25ScoreMax: number;
  readonly bm25DropHC: number;
  readonly bm25DropHN: number;
  readonly bm25MeanShift: number;
  readonly bm25Epsilon: number;
  readonly firedFamilies: number;
  readonly firedFamilyFires: number;
  readonly regexCoverageNumerator: number;
  readonly regexCoverageDenominator: number;
  readonly thresholdEvidenceCoveragePct: number;
  readonly carrierRecallMinPct: number;
  readonly carrierRecallMaxPct: number;
  readonly carrierPrecision: number;
  readonly templateClassRowsCount: number;
  readonly cosineTemplateCoverage: number;
  readonly regexTemplateCoverage: number;
  readonly mem0TemplateCoverage: number;
  readonly mem0MarkerItems: number;
  readonly mem0MarkerTotal: number;
};

export type MrpRandomArmReading = {
  readonly items: number;
  readonly forward: number;
  readonly reversed: number;
  readonly replicates: number;
  readonly ingests: number;
  readonly calibrationItems: number;
  readonly testItems: number;
  readonly permutations: number;
  readonly entityRisTest: number;
  readonly entityRisNull: number;
  readonly entityMeanDRN: number;
  readonly entityMeanDNull: number;
  readonly entityPermP: number;
  readonly markerRisTest: number;
  readonly markerRisNull: number;
  readonly markerMeanDRN: number;
  readonly markerMeanDNull: number;
  readonly markerPermP: number;
  readonly hrPositive: number;
  readonly hnPositive: number;
  readonly testPositive: number;
  readonly total: number;
  readonly testTotal: number;
  readonly hrLow: number;
  readonly hrHigh: number;
  readonly hnLow: number;
  readonly hnHigh: number;
  readonly testLow: number;
  readonly testHigh: number;
  readonly hcPositive: number;
  readonly hcTotal: number;
  readonly hcRuns: number;
  readonly hcRunsTotal: number;
  readonly hcLow: number;
  readonly hcHigh: number;
  readonly hcHnPositive: number;
  readonly hcHrPositive: number;
};

export type MrpCalibrationReading = {
  readonly rows: number;
  readonly maxAbsDeltaBMean: number;
  readonly maxAbsDeltaBP5: number;
  readonly maxAbsDeltaBP95: number;
  readonly maxFracDeltaHPos: number;
  readonly deltaHM1: number;
  readonly deltaHM2: number;
  readonly deltaHM8: number;
  readonly inversionMin: number;
  readonly inversionMax: number;
  readonly inversionM1: number;
  readonly inversionM2: number;
  readonly inversionM8: number;
};

export type MrpMainReading = {
  readonly systems: number;
  readonly depths: number;
  readonly cells: number;
  readonly cosineM1: number;
  readonly cosineM8: number;
  readonly witnessM8: number;
  readonly topicalM1: number;
  readonly topicalM2: number;
  readonly topicalM8: number;
  readonly lexicalM2: number;
  readonly lexicalM8: number;
  readonly slotM1: number;
  readonly slotM2: number;
  readonly slotM8: number;
  readonly mem0M1: number;
  readonly mem0M2: number;
  readonly mem0M8: number;
};

export type MrpRetrievalReading = {
  readonly rows: number;
  readonly systems: number;
  readonly depths: number;
  readonly cosineCoverageMin: number;
  readonly cosineCoverageMax: number;
  readonly witnessCoverageMin: number;
  readonly witnessCoverageMax: number;
  readonly twoChannelCoverageMin: number;
  readonly twoChannelCoverageMax: number;
  readonly mem0CoverageMin: number;
  readonly mem0CoverageMax: number;
  readonly mem0MentionMin: number;
  readonly mem0MentionMax: number;
  readonly unresolvedRows: number;
  readonly unresolvedMin: number;
  readonly unresolvedMax: number;
};

export type MrpPairedReading = {
  readonly mem0M1MarginPp: number;
  readonly mem0M1Low: number;
  readonly mem0M1High: number;
  readonly mem0M8MarginPp: number;
  readonly mem0M8Low: number;
  readonly mem0M8High: number;
  readonly mem0M8P: number;
  readonly twoChannelCosinePMax: number;
  readonly witnessM2P: number;
  readonly mem0M8SignificanceP: number;
  readonly witnessHit1Delta: number;
  readonly witnessHit1Low: number;
  readonly witnessHit1High: number;
  readonly witnessHit3Delta: number;
  readonly witnessHit3Low: number;
  readonly witnessHit3High: number;
  readonly witnessHitP: number;
  readonly personaN: number;
  readonly personaHit5Gain: number;
  readonly personaE2eGain: number;
  readonly cosineM1Superseded: number;
  readonly cosineM1Both: number;
  readonly contextsSaved: boolean;
};

export type MrpFailureReading = {
  readonly rows: number;
  readonly correctM1: number;
  readonly correctM2: number;
  readonly correctM8: number;
  readonly supersededM1: number;
  readonly supersededM2: number;
  readonly supersededM8: number;
  readonly neitherM1: number;
  readonly neitherM2: number;
  readonly neitherM8: number;
  readonly staleM8: number;
  readonly absentM8: number;
  readonly presentM8: number;
  readonly finalityNamedM8: number;
  readonly finalityNamedPresentM8: number;
  readonly staleM2: number;
  readonly presentM2: number;
  readonly currentOnlyCorrect: number;
  readonly currentOnlyTotal: number;
  readonly currentOnlyPct: number;
  readonly bareStaleTurned: number;
  readonly bareStaleTotal: number;
  readonly bareDeltaPp: number;
  readonly bareLow: number;
  readonly bareHigh: number;
  readonly bareP: number;
  readonly finalityDeltaPp: number;
  readonly finalityLow: number;
  readonly finalityHigh: number;
  readonly finalityP: number;
  readonly staleOnlyStale: number;
  readonly staleOnlyTotal: number;
};

export type MrpSnapshotsReading = {
  readonly conversations: number;
  readonly revisions: number;
  readonly revisionsStored: number;
  readonly markedConversations: number;
  readonly markedCorrect: number;
  readonly markedSuperseded: number;
  readonly markedAbstain: number;
  readonly unmarkedConversations: number;
  readonly unmarkedStale: number;
  readonly totalStale: number;
  readonly coverageAt5: number;
};

export type MrpCompletenessReading = {
  readonly pCal: number;
  readonly calibrationCount: number;
  readonly calibrationTotal: number;
  readonly rows: number;
  readonly observedM1: number;
  readonly observedM2: number;
  readonly observedM8: number;
  readonly lastCarrierM1: number;
  readonly lastCarrierM2: number;
  readonly lastCarrierM8: number;
  readonly predictionM1Pct: number;
  readonly predictionM2Pct: number;
  readonly predictionM8Fraction: number;
  readonly posteriorPredictiveTail: number;
};

export type MrpEscapeReading = {
  readonly rows: number;
  readonly exitsProp1: number;
  readonly noExitsProp1: number;
  readonly measured: number;
  readonly unmeasured: number;
};

export type MrpCompactionReading = {
  readonly conversations: number;
  readonly minTurns: number;
  readonly maxTurns: number;
  readonly keptRecentTurns: number;
  readonly summariesNamingEitherValue: number;
  readonly summariesTotal: number;
  readonly summariesNeverTouch: number;
  readonly unrelatedKeywordMatches: number;
  readonly stringLevelOnly: boolean;
};

export type MrpAchievableReading = {
  readonly scoresMin: number;
  readonly scoresMax: number;
  readonly low: number;
  readonly high: number;
  readonly embeddings: number;
  readonly llmCalls: number;
  readonly integrityChecks: number;
  readonly carrierCountEnforced: boolean;
  readonly singleTemplateParseEnforced: boolean;
};

export type MrpWilsonReading = {
  readonly intervals: number;
  readonly maxResidual: number;
};

export type MrpReplayPolicyReading = {
  readonly correct: number;
  readonly wrong: number;
  readonly abstain: number;
  readonly answers: { readonly [K in (typeof MRP_REPLAY_IDS)[number]]: string };
};

export type MrpReplayReading = {
  readonly scenarios: number;
  readonly closedFamilies: number;
  readonly policies: number;
  readonly policy: { readonly [K in (typeof MRP_REPLAY_POLICIES)[number]]: MrpReplayPolicyReading };
};

export type MrpReading = {
  readonly dataset: MrpDatasetReading;
  readonly protocol1: MrpProtocol1Reading;
  readonly randomArm: MrpRandomArmReading;
  readonly calibration: MrpCalibrationReading;
  readonly main: MrpMainReading;
  readonly retrieval: MrpRetrievalReading;
  readonly paired: MrpPairedReading;
  readonly failure: MrpFailureReading;
  readonly snapshots: MrpSnapshotsReading;
  readonly completeness: MrpCompletenessReading;
  readonly escapeRoutes: MrpEscapeReading;
  readonly compaction: MrpCompactionReading;
  readonly achievable: MrpAchievableReading;
  readonly wilson: MrpWilsonReading;
  readonly replay: MrpReplayReading;
};

export type MrpCore = {
  readonly datasetCompositionReconciles: boolean;
  readonly protocol1ScoreRankReconciles: boolean;
  readonly protocol1EligibilityReconciles: boolean;
  readonly protocol1Bm25StabilityHolds: boolean;
  readonly protocol1CoverageReconciles: boolean;
  readonly randomArmEntityReconciles: boolean;
  readonly randomArmMarkerReconciles: boolean;
  readonly commitmentControlReconciles: boolean;
  readonly calibrationAdditiveHolds: boolean;
  readonly mainAccuracyGridReconciles: boolean;
  readonly pairedMarginsReconcile: boolean;
  readonly metricBlindnessHolds: boolean;
  readonly retrievalCoverageReconciles: boolean;
  readonly failureRatesReconcile: boolean;
  readonly failureLocalizationHolds: boolean;
  readonly readoutInterventionHolds: boolean;
  readonly snapshotCompositionalityHolds: boolean;
  readonly completenessDiagnosticHolds: boolean;
  readonly escapeRoutesAuditReconciles: boolean;
  readonly compactionCaseHolds: boolean;
  readonly wilsonIntervalsReconcile: boolean;
  readonly replayClosedFamilyExact: boolean;
  readonly replayStaleRankingHolds: boolean;
  readonly achievableOracleHolds: boolean;
};

export type MrpVerdict = MrpCore & { readonly replicationVerified: boolean };

export type MrpDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type MrpRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: MrpSourceInput;
  readonly reading: MrpReading;
  readonly verdict: MrpVerdict;
  readonly reference: MrpReferenceInput;
  readonly dimensions: readonly MrpDimension[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

// ---------------------------------------------------------------- validators

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) throw new TypeError(`${label}: expected object`);
  return value;
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${label}: expected array`);
  return value;
}

function allowKeys(obj: Record<string, unknown>, label: string, allowed: readonly string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new TypeError(`${label}: unknown key ${key}`);
  }
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${label}: expected non-empty string`);
  return value;
}

function booleanField(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new TypeError(`${label}: expected boolean`);
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${label}: expected finite number`);
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const n = finiteNumber(value, label);
  if (n < 0) throw new RangeError(`${label}: expected non-negative number`);
  return n;
}

function positiveNumber(value: unknown, label: string): number {
  const n = finiteNumber(value, label);
  if (n <= 0) throw new RangeError(`${label}: expected positive number`);
  return n;
}

function percent(value: unknown, label: string): number {
  const n = finiteNumber(value, label);
  if (n < 0 || n > 100) throw new RangeError(`${label}: expected percent in [0, 100]`);
  return n;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label}: expected positive integer`);
  }
  return value;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label}: expected non-negative integer`);
  }
  return value;
}

function nullableNonNegativeInt(value: unknown, label: string): void {
  if (value === null) return;
  nonNegativeInt(value, label);
}

function enumField(value: unknown, label: string, allowed: readonly string[]): string {
  const text = nonEmpty(value, label);
  if (!allowed.includes(text)) throw new RangeError(`${label}: unknown value ${text}`);
  return text;
}

function requireStringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value)) throw new TypeError(`${label}: expected array`);
  value.forEach((item, index) => nonEmpty(item, `${label}[${index}]`));
  return value as readonly string[];
}

function exactIds(value: unknown, label: string, ids: readonly string[]): readonly string[] {
  const actual = requireStringArray(value, label);
  if (actual.length !== ids.length || actual.some((id, index) => id !== ids[index])) {
    throw new RangeError(`${label}: expected ids ${ids.join(',')}`);
  }
  return actual;
}

function exactNumbers(value: unknown, label: string, expected: readonly number[]): readonly number[] {
  const actual = requireArray(value, label);
  if (actual.length !== expected.length || actual.some((item, index) => item !== expected[index])) {
    throw new RangeError(`${label}: expected numbers ${expected.join(',')}`);
  }
  return actual as readonly number[];
}

function exactDepthRows(
  rows: readonly { readonly depth: number }[],
  label: string,
): void {
  const ids = rows.map((row) => row.depth);
  if (ids.length !== MRP_DEPTHS.length || ids.some((id, index) => id !== MRP_DEPTHS[index])) {
    throw new RangeError(`${label}: expected depths ${MRP_DEPTHS.join(',')}`);
  }
}

function sha256Hex(value: unknown, label: string): string {
  const text = nonEmpty(value, label);
  if (!/^[0-9a-f]{64}$/.test(text)) throw new RangeError(`${label}: expected sha256 hex`);
  return text;
}

function checkThreshold(kind: MrpThresholdKind, value: unknown, label: string): void {
  switch (kind) {
    case 'string':
      nonEmpty(value, label);
      break;
    case 'boolean':
      booleanField(value, label);
      break;
    case 'percent':
      percent(value, label);
      break;
    case 'positiveInt':
      positiveInt(value, label);
      break;
    case 'nonNegativeInt':
      nonNegativeInt(value, label);
      break;
    case 'positiveNumber':
      positiveNumber(value, label);
      break;
    case 'number':
      finiteNumber(value, label);
      break;
  }
}

function validateThresholds(value: unknown): asserts value is MrpThresholds {
  const obj = requireObject(value, 'thresholds');
  const expected = Object.keys(MRP_THRESHOLD_KINDS);
  for (const key of expected) {
    if (!(key in obj)) throw new TypeError(`thresholds.${key}: missing`);
    checkThreshold(MRP_THRESHOLD_KINDS[key as keyof typeof MRP_THRESHOLD_KINDS], obj[key], `thresholds.${key}`);
  }
  allowKeys(obj, 'thresholds', expected);
}

function validateSource(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['path', 'sha256']);
  nonEmpty(obj['path'], `${label}.path`);
  sha256Hex(obj['sha256'], `${label}.sha256`);
}

function validatePaper(value: unknown): void {
  const obj = requireObject(value, 'reference.paper');
  allowKeys(obj, 'reference.paper', ['title', 'authors', 'arxiv', 'url', 'submitted', 'venue', 'code']);
  nonEmpty(obj['title'], 'reference.paper.title');
  const authors = requireStringArray(obj['authors'], 'reference.paper.authors');
  if (authors.length === 0) throw new RangeError('reference.paper.authors: expected non-empty list');
  nonEmpty(obj['arxiv'], 'reference.paper.arxiv');
  nonEmpty(obj['url'], 'reference.paper.url');
  nonEmpty(obj['submitted'], 'reference.paper.submitted');
  nonEmpty(obj['venue'], 'reference.paper.venue');
  nonEmpty(obj['code'], 'reference.paper.code');
}

function validateReference(value: unknown): void {
  const obj = requireObject(value, 'reference');
  allowKeys(obj, 'reference', ['paper', 'note', 'headline', 'ledger', 'reported']);
  validatePaper(obj['paper']);
  nonEmpty(obj['note'], 'reference.note');
  nonEmpty(obj['headline'], 'reference.headline');
  validateSource(obj['ledger'], 'reference.ledger');
  const reported = requireObject(obj['reported'], 'reference.reported');
  for (const key of MRP_REPORTED_KEYS) {
    if (!(key in reported)) throw new TypeError(`reference.reported.${key}: missing`);
    if (key === 'benchmark') nonEmpty(reported[key], 'reference.reported.benchmark');
    else finiteNumber(reported[key], `reference.reported.${key}`);
  }
  allowKeys(reported, 'reference.reported', MRP_REPORTED_KEYS);
}

function validateFeature(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['benchmark', 'currentValue', 'supersededValue', 'explicitCarrier', 'implicitLabelled',
    'targetRelation', 'turnLevelTimestamp', 'provenance']);
  enumField(obj['benchmark'], `${label}.benchmark`, MRP_BENCHMARK_IDS);
  for (const key of ['currentValue', 'supersededValue', 'explicitCarrier', 'implicitLabelled', 'targetRelation',
    'turnLevelTimestamp']) {
    enumField(obj[key], `${label}.${key}`, MRP_FEATURE_STATUSES);
  }
  enumField(obj['provenance'], `${label}.provenance`, MRP_PROVENANCES);
}

function validateFeatureNotes(value: unknown): void {
  const obj = requireObject(value, 'dataset.featureNotes');
  const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  allowKeys(obj, 'dataset.featureNotes', keys);
  for (const key of keys) nonEmpty(obj[key], `dataset.featureNotes.${key}`);
}

function validateDataset(value: unknown): void {
  const obj = requireObject(value, 'dataset');
  allowKeys(obj, 'dataset', ['benchmarks', 'features', 'featureNotes', 'depths', 'conversationsPerCell',
    'scorers', 'mainSystems', 'retrievalSystems', 'templateFamilies', 'answerModel', 'extractionModel',
    'pipelineEmbedder', 'candidatePoolTurns', 'topK']);
  exactIds(obj['benchmarks'], 'dataset.benchmarks', MRP_BENCHMARK_IDS);
  const features = requireArray(obj['features'], 'dataset.features');
  features.forEach((item, index) => validateFeature(item, `dataset.features[${index}]`));
  exactIds(features.map((item) => (item as Record<string, unknown>)['benchmark']),
    'dataset.features.benchmark', MRP_BENCHMARK_IDS);
  validateFeatureNotes(obj['featureNotes']);
  exactNumbers(obj['depths'], 'dataset.depths', MRP_DEPTHS);
  positiveInt(obj['conversationsPerCell'], 'dataset.conversationsPerCell');
  exactIds(obj['scorers'], 'dataset.scorers', MRP_SCORER_IDS);
  exactIds(obj['mainSystems'], 'dataset.mainSystems', MRP_MAIN_SYSTEM_IDS);
  exactIds(obj['retrievalSystems'], 'dataset.retrievalSystems', MRP_RETRIEVAL_SYSTEM_IDS);
  positiveInt(obj['templateFamilies'], 'dataset.templateFamilies');
  nonEmpty(obj['answerModel'], 'dataset.answerModel');
  nonEmpty(obj['extractionModel'], 'dataset.extractionModel');
  nonEmpty(obj['pipelineEmbedder'], 'dataset.pipelineEmbedder');
  positiveInt(obj['candidatePoolTurns'], 'dataset.candidatePoolTurns');
  positiveInt(obj['topK'], 'dataset.topK');
}

function validateCell(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['pct', 'low', 'high']);
  percent(obj['pct'], `${label}.pct`);
  percent(obj['low'], `${label}.low`);
  percent(obj['high'], `${label}.high`);
}

function validateTemplateClassRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['systemClass', 'channel', 'coverageNumerator', 'coverageDenominator',
    'markerItems', 'markerTotal']);
  enumField(obj['systemClass'], `${label}.systemClass`, MRP_TEMPLATE_CLASSES);
  nonEmpty(obj['channel'], `${label}.channel`);
  nonNegativeInt(obj['coverageNumerator'], `${label}.coverageNumerator`);
  positiveInt(obj['coverageDenominator'], `${label}.coverageDenominator`);
  nullableNonNegativeInt(obj['markerItems'], `${label}.markerItems`);
  nullableNonNegativeInt(obj['markerTotal'], `${label}.markerTotal`);
}

function validateProtocol1(value: unknown): void {
  const obj = requireObject(value, 'protocol1');
  allowKeys(obj, 'protocol1', ['baseConversations', 'variantsPerConversation', 'baseUnits', 'families',
    'familyFireCounts', 'comparisons', 'neutralHistories', 'cosine', 'eligibility', 'bm25', 'coverage',
    'templateClassRows']);
  positiveInt(obj['baseConversations'], 'protocol1.baseConversations');
  positiveInt(obj['variantsPerConversation'], 'protocol1.variantsPerConversation');
  positiveInt(obj['baseUnits'], 'protocol1.baseUnits');
  const families = requireStringArray(obj['families'], 'protocol1.families');
  if (families.length === 0) throw new RangeError('protocol1.families: expected at least one family');
  const fires = requireArray(obj['familyFireCounts'], 'protocol1.familyFireCounts');
  if (fires.length !== families.length) throw new RangeError('protocol1.familyFireCounts: expected one per family');
  fires.forEach((item, index) => nonNegativeInt(item, `protocol1.familyFireCounts[${index}]`));
  positiveInt(obj['comparisons'], 'protocol1.comparisons');
  positiveInt(obj['neutralHistories'], 'protocol1.neutralHistories');
  const cosine = requireObject(obj['cosine'], 'protocol1.cosine');
  allowKeys(cosine, 'protocol1.cosine', ['maxAbsScoreDelta', 'numericFloor', 'rankChanges',
    'rankDisplacementsDown', 'rankDisplacementsUp', 'top5Changes']);
  nonNegative(cosine['maxAbsScoreDelta'], 'protocol1.cosine.maxAbsScoreDelta');
  positiveNumber(cosine['numericFloor'], 'protocol1.cosine.numericFloor');
  nonNegativeInt(cosine['rankChanges'], 'protocol1.cosine.rankChanges');
  nonNegativeInt(cosine['rankDisplacementsDown'], 'protocol1.cosine.rankDisplacementsDown');
  nonNegativeInt(cosine['rankDisplacementsUp'], 'protocol1.cosine.rankDisplacementsUp');
  nonNegativeInt(cosine['top5Changes'], 'protocol1.cosine.top5Changes');
  const eligibility = requireObject(obj['eligibility'], 'protocol1.eligibility');
  allowKeys(eligibility, 'protocol1.eligibility', ['changed', 'detectorPositive', 'detectorNegative',
    'neutralFalsePositives']);
  nonNegativeInt(eligibility['changed'], 'protocol1.eligibility.changed');
  nonNegativeInt(eligibility['detectorPositive'], 'protocol1.eligibility.detectorPositive');
  nonNegativeInt(eligibility['detectorNegative'], 'protocol1.eligibility.detectorNegative');
  nonNegativeInt(eligibility['neutralFalsePositives'], 'protocol1.eligibility.neutralFalsePositives');
  const bm25 = requireObject(obj['bm25'], 'protocol1.bm25');
  allowKeys(bm25, 'protocol1.bm25', ['scoreMin', 'scoreMax', 'maxDropVsHC', 'maxDropVsHN', 'meanShift',
    'epsilon']);
  positiveNumber(bm25['scoreMin'], 'protocol1.bm25.scoreMin');
  positiveNumber(bm25['scoreMax'], 'protocol1.bm25.scoreMax');
  nonNegative(bm25['maxDropVsHC'], 'protocol1.bm25.maxDropVsHC');
  nonNegative(bm25['maxDropVsHN'], 'protocol1.bm25.maxDropVsHN');
  finiteNumber(bm25['meanShift'], 'protocol1.bm25.meanShift');
  nonNegative(bm25['epsilon'], 'protocol1.bm25.epsilon');
  const coverage = requireObject(obj['coverage'], 'protocol1.coverage');
  allowKeys(coverage, 'protocol1.coverage', ['familyCoverageNumerator', 'familyCoverageDenominator',
    'thresholdEvidenceCoveragePct', 'carrierRecallMinPct', 'carrierRecallMaxPct', 'carrierPrecision']);
  nonNegativeInt(coverage['familyCoverageNumerator'], 'protocol1.coverage.familyCoverageNumerator');
  positiveInt(coverage['familyCoverageDenominator'], 'protocol1.coverage.familyCoverageDenominator');
  percent(coverage['thresholdEvidenceCoveragePct'], 'protocol1.coverage.thresholdEvidenceCoveragePct');
  percent(coverage['carrierRecallMinPct'], 'protocol1.coverage.carrierRecallMinPct');
  percent(coverage['carrierRecallMaxPct'], 'protocol1.coverage.carrierRecallMaxPct');
  percent(coverage['carrierPrecision'], 'protocol1.coverage.carrierPrecision');
  const rows = requireArray(obj['templateClassRows'], 'protocol1.templateClassRows');
  rows.forEach((item, index) => validateTemplateClassRow(item, `protocol1.templateClassRows[${index}]`));
  exactIds(rows.map((item) => (item as Record<string, unknown>)['systemClass']),
    'protocol1.templateClassRows.systemClass', MRP_TEMPLATE_CLASSES);
}

function validateEntity(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['risTest', 'risNull', 'meanDRN', 'meanDNull', 'permP']);
  percent(obj['risTest'], `${label}.risTest`);
  percent(obj['risNull'], `${label}.risNull`);
  nonNegative(obj['meanDRN'], `${label}.meanDRN`);
  nonNegative(obj['meanDNull'], `${label}.meanDNull`);
  percent(obj['permP'], `${label}.permP`);
}

function validateRandomArm(value: unknown): void {
  const obj = requireObject(value, 'randomArm');
  allowKeys(obj, 'randomArm', ['items', 'forward', 'reversed', 'replicates', 'ingests', 'calibrationItems',
    'testItems', 'permutations', 'entity', 'marker', 'markerCounts', 'commitmentControl']);
  positiveInt(obj['items'], 'randomArm.items');
  nonNegativeInt(obj['forward'], 'randomArm.forward');
  nonNegativeInt(obj['reversed'], 'randomArm.reversed');
  positiveInt(obj['replicates'], 'randomArm.replicates');
  positiveInt(obj['ingests'], 'randomArm.ingests');
  positiveInt(obj['calibrationItems'], 'randomArm.calibrationItems');
  positiveInt(obj['testItems'], 'randomArm.testItems');
  positiveInt(obj['permutations'], 'randomArm.permutations');
  validateEntity(obj['entity'], 'randomArm.entity');
  validateEntity(obj['marker'], 'randomArm.marker');
  const counts = requireObject(obj['markerCounts'], 'randomArm.markerCounts');
  allowKeys(counts, 'randomArm.markerCounts', ['hrPositive', 'hnPositive', 'testPositive', 'total',
    'testTotal', 'hrLow', 'hrHigh', 'hnLow', 'hnHigh', 'testLow', 'testHigh']);
  for (const key of ['hrPositive', 'hnPositive', 'testPositive', 'total', 'testTotal']) {
    nonNegativeInt(counts[key], `randomArm.markerCounts.${key}`);
  }
  for (const key of ['hrLow', 'hrHigh', 'hnLow', 'hnHigh', 'testLow', 'testHigh']) {
    percent(counts[key], `randomArm.markerCounts.${key}`);
  }
  const hc = requireObject(obj['commitmentControl'], 'randomArm.commitmentControl');
  allowKeys(hc, 'randomArm.commitmentControl', ['positive', 'total', 'runs', 'runsTotal', 'low', 'high',
    'hnPositive', 'hrPositive']);
  for (const key of ['positive', 'total', 'runs', 'runsTotal', 'hnPositive', 'hrPositive']) {
    nonNegativeInt(hc[key], `randomArm.commitmentControl.${key}`);
  }
  percent(hc['low'], 'randomArm.commitmentControl.low');
  percent(hc['high'], 'randomArm.commitmentControl.high');
}

function validateCalibration(value: unknown): void {
  const rows = requireArray(value, 'calibration');
  rows.forEach((item, index) => {
    const label = `calibration[${index}]`;
    const obj = requireObject(item, label);
    allowKeys(obj, label, ['depth', 'deltaBMean', 'deltaBP5', 'deltaBP95', 'deltaH', 'fracDeltaHPosPct',
      'inversionPct']);
    positiveInt(obj['depth'], `${label}.depth`);
    finiteNumber(obj['deltaBMean'], `${label}.deltaBMean`);
    finiteNumber(obj['deltaBP5'], `${label}.deltaBP5`);
    finiteNumber(obj['deltaBP95'], `${label}.deltaBP95`);
    if (typeof obj['deltaH'] !== 'number' || !Number.isInteger(obj['deltaH'])) {
      throw new RangeError(`${label}.deltaH: expected integer`);
    }
    percent(obj['fracDeltaHPosPct'], `${label}.fracDeltaHPosPct`);
    percent(obj['inversionPct'], `${label}.inversionPct`);
  });
  exactDepthRows(rows as readonly { readonly depth: number }[], 'calibration');
}

function validateMainRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['system', 'm1', 'm2', 'm8']);
  enumField(obj['system'], `${label}.system`, MRP_MAIN_SYSTEM_IDS);
  validateCell(obj['m1'], `${label}.m1`);
  validateCell(obj['m2'], `${label}.m2`);
  validateCell(obj['m8'], `${label}.m8`);
}

function validateMain(value: unknown): void {
  const rows = requireArray(value, 'main');
  rows.forEach((item, index) => validateMainRow(item, `main[${index}]`));
  exactIds(rows.map((item) => (item as Record<string, unknown>)['system']), 'main.system', MRP_MAIN_SYSTEM_IDS);
}

function validateRetrievalCell(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['coverage', 'mention']);
  validateCell(obj['coverage'], `${label}.coverage`);
  validateCell(obj['mention'], `${label}.mention`);
}

function validateRetrieval(value: unknown): void {
  const obj = requireObject(value, 'retrieval');
  allowKeys(obj, 'retrieval', ['rows', 'unresolved']);
  const rows = requireArray(obj['rows'], 'retrieval.rows');
  rows.forEach((item, index) => {
    const label = `retrieval.rows[${index}]`;
    const row = requireObject(item, label);
    allowKeys(row, label, ['system', 'm1', 'm2', 'm8']);
    enumField(row['system'], `${label}.system`, MRP_RETRIEVAL_SYSTEM_IDS);
    validateRetrievalCell(row['m1'], `${label}.m1`);
    validateRetrievalCell(row['m2'], `${label}.m2`);
    validateRetrievalCell(row['m8'], `${label}.m8`);
  });
  exactIds(rows.map((item) => (item as Record<string, unknown>)['system']), 'retrieval.rows.system',
    MRP_RETRIEVAL_SYSTEM_IDS);
  const unresolved = requireObject(obj['unresolved'], 'retrieval.unresolved');
  allowKeys(unresolved, 'retrieval.unresolved', ['m1', 'm2', 'm8']);
  validateCell(unresolved['m1'], 'retrieval.unresolved.m1');
  validateCell(unresolved['m2'], 'retrieval.unresolved.m2');
  validateCell(unresolved['m8'], 'retrieval.unresolved.m8');
}

function validateFailure(value: unknown): void {
  const obj = requireObject(value, 'failure');
  allowKeys(obj, 'failure', ['mem0', 'localization', 'intervention']);
  const rows = requireArray(obj['mem0'], 'failure.mem0');
  rows.forEach((item, index) => {
    const label = `failure.mem0[${index}]`;
    const row = requireObject(item, label);
    allowKeys(row, label, ['depth', 'correct', 'superseded', 'neither']);
    positiveInt(row['depth'], `${label}.depth`);
    validateCell(row['correct'], `${label}.correct`);
    validateCell(row['superseded'], `${label}.superseded`);
    validateCell(row['neither'], `${label}.neither`);
  });
  exactDepthRows(rows as readonly { readonly depth: number }[], 'failure.mem0');
  const loc = requireObject(obj['localization'], 'failure.localization');
  allowKeys(loc, 'failure.localization', ['staleM8', 'absentM8', 'presentM8', 'finalityNamedM8',
    'finalityNamedPresentM8', 'staleM2', 'presentM2']);
  for (const key of ['staleM8', 'absentM8', 'presentM8', 'finalityNamedM8', 'finalityNamedPresentM8',
    'staleM2', 'presentM2']) {
    nonNegativeInt(loc[key], `failure.localization.${key}`);
  }
  const iv = requireObject(obj['intervention'], 'failure.intervention');
  allowKeys(iv, 'failure.intervention', ['currentOnlyCorrect', 'currentOnlyTotal', 'bareStaleTurned',
    'bareStaleTotal', 'bareDeltaPp', 'bareLow', 'bareHigh', 'bareP', 'finalityDeltaPp', 'finalityLow',
    'finalityHigh', 'finalityP', 'staleOnlyStale', 'staleOnlyTotal']);
  for (const key of ['currentOnlyCorrect', 'currentOnlyTotal', 'bareStaleTurned', 'bareStaleTotal',
    'staleOnlyStale', 'staleOnlyTotal']) {
    nonNegativeInt(iv[key], `failure.intervention.${key}`);
  }
  for (const key of ['bareDeltaPp', 'bareLow', 'bareHigh', 'bareP', 'finalityDeltaPp', 'finalityLow',
    'finalityHigh', 'finalityP']) {
    finiteNumber(iv[key], `failure.intervention.${key}`);
  }
}

function validatePaired(value: unknown): void {
  const obj = requireObject(value, 'paired');
  allowKeys(obj, 'paired', ['mem0TwoChannel', 'twoChannelCosinePMax', 'witnessM2P', 'mem0M8P',
    'witnessRetrievalM8', 'personaMem', 'cosineM1']);
  const mtc = requireObject(obj['mem0TwoChannel'], 'paired.mem0TwoChannel');
  allowKeys(mtc, 'paired.mem0TwoChannel', ['m1DeltaPp', 'm1Low', 'm1High', 'm8DeltaPp', 'm8Low', 'm8High',
    'm8P']);
  for (const key of ['m1DeltaPp', 'm1Low', 'm1High', 'm8DeltaPp', 'm8Low', 'm8High']) {
    finiteNumber(mtc[key], `paired.mem0TwoChannel.${key}`);
  }
  percent(mtc['m8P'], 'paired.mem0TwoChannel.m8P');
  percent(obj['twoChannelCosinePMax'], 'paired.twoChannelCosinePMax');
  percent(obj['witnessM2P'], 'paired.witnessM2P');
  percent(obj['mem0M8P'], 'paired.mem0M8P');
  const wr = requireObject(obj['witnessRetrievalM8'], 'paired.witnessRetrievalM8');
  allowKeys(wr, 'paired.witnessRetrievalM8', ['hit1DeltaPp', 'hit1Low', 'hit1High', 'hit3DeltaPp',
    'hit3Low', 'hit3High', 'p']);
  for (const key of ['hit1DeltaPp', 'hit1Low', 'hit1High', 'hit3DeltaPp', 'hit3Low', 'hit3High']) {
    finiteNumber(wr[key], `paired.witnessRetrievalM8.${key}`);
  }
  percent(wr['p'], 'paired.witnessRetrievalM8.p');
  const pm = requireObject(obj['personaMem'], 'paired.personaMem');
  allowKeys(pm, 'paired.personaMem', ['n', 'hit5GainPp', 'endToEndGainPp']);
  positiveInt(pm['n'], 'paired.personaMem.n');
  finiteNumber(pm['hit5GainPp'], 'paired.personaMem.hit5GainPp');
  finiteNumber(pm['endToEndGainPp'], 'paired.personaMem.endToEndGainPp');
  const cm = requireObject(obj['cosineM1'], 'paired.cosineM1');
  allowKeys(cm, 'paired.cosineM1', ['supersededPct', 'bothValuesPct', 'contextsSaved']);
  percent(cm['supersededPct'], 'paired.cosineM1.supersededPct');
  percent(cm['bothValuesPct'], 'paired.cosineM1.bothValuesPct');
  booleanField(cm['contextsSaved'], 'paired.cosineM1.contextsSaved');
}

function validateSnapshots(value: unknown): void {
  const obj = requireObject(value, 'snapshots');
  const keys = ['conversations', 'revisions', 'revisionsStored', 'markedConversations', 'markedCorrect',
    'markedSuperseded', 'markedAbstainOrEnumerate', 'unmarkedConversations', 'unmarkedContributeStale',
    'totalStale', 'coverageAt5'];
  allowKeys(obj, 'snapshots', keys);
  for (const key of keys) nonNegativeInt(obj[key], `snapshots.${key}`);
}

function validateCompleteness(value: unknown): void {
  const obj = requireObject(value, 'completeness');
  allowKeys(obj, 'completeness', ['pCal', 'calibrationCount', 'calibrationTotal', 'rows',
    'posteriorPredictiveTail']);
  percent(obj['pCal'], 'completeness.pCal');
  nonNegativeInt(obj['calibrationCount'], 'completeness.calibrationCount');
  positiveInt(obj['calibrationTotal'], 'completeness.calibrationTotal');
  const rows = requireArray(obj['rows'], 'completeness.rows');
  rows.forEach((item, index) => {
    const label = `completeness.rows[${index}]`;
    const row = requireObject(item, label);
    allowKeys(row, label, ['depth', 'observed', 'lastCarrier']);
    positiveInt(row['depth'], `${label}.depth`);
    validateCell(row['observed'], `${label}.observed`);
    validateCell(row['lastCarrier'], `${label}.lastCarrier`);
  });
  exactDepthRows(rows as readonly { readonly depth: number }[], 'completeness.rows');
  percent(obj['posteriorPredictiveTail'], 'completeness.posteriorPredictiveTail');
}

function validateEscapeRoutes(value: unknown): void {
  const rows = requireArray(value, 'escapeRoutes');
  rows.forEach((item, index) => {
    const label = `escapeRoutes[${index}]`;
    const obj = requireObject(item, label);
    allowKeys(obj, label, ['mechanism', 'exitsProp1', 'measured', 'failureSurface']);
    enumField(obj['mechanism'], `${label}.mechanism`, MRP_ESCAPE_MECHANISMS);
    booleanField(obj['exitsProp1'], `${label}.exitsProp1`);
    booleanField(obj['measured'], `${label}.measured`);
    nonEmpty(obj['failureSurface'], `${label}.failureSurface`);
  });
  exactIds(rows.map((item) => (item as Record<string, unknown>)['mechanism']),
    'escapeRoutes.mechanism', MRP_ESCAPE_MECHANISMS);
}

function validateCompaction(value: unknown): void {
  const obj = requireObject(value, 'compaction');
  const keys = ['conversations', 'minTurns', 'maxTurns', 'keptRecentTurns', 'summariesNamingEitherValue',
    'summariesTotal', 'summariesNeverTouch', 'unrelatedKeywordMatches'];
  allowKeys(obj, 'compaction', [...keys, 'stringLevelOnly']);
  for (const key of keys) nonNegativeInt(obj[key], `compaction.${key}`);
  booleanField(obj['stringLevelOnly'], 'compaction.stringLevelOnly');
}

function validateAchievable(value: unknown): void {
  const obj = requireObject(value, 'achievable');
  allowKeys(obj, 'achievable', ['scoresPct', 'low', 'high', 'embeddings', 'llmCalls', 'integrityChecks',
    'carrierCountEnforced', 'singleTemplateParseEnforced']);
  const scores = requireArray(obj['scoresPct'], 'achievable.scoresPct');
  if (scores.length !== 3) throw new RangeError('achievable.scoresPct: expected three scores');
  scores.forEach((item, index) => percent(item, `achievable.scoresPct[${index}]`));
  percent(obj['low'], 'achievable.low');
  percent(obj['high'], 'achievable.high');
  nonNegativeInt(obj['embeddings'], 'achievable.embeddings');
  nonNegativeInt(obj['llmCalls'], 'achievable.llmCalls');
  nonNegativeInt(obj['integrityChecks'], 'achievable.integrityChecks');
  booleanField(obj['carrierCountEnforced'], 'achievable.carrierCountEnforced');
  booleanField(obj['singleTemplateParseEnforced'], 'achievable.singleTemplateParseEnforced');
}

function validateWilson(value: unknown): void {
  const rows = requireArray(value, 'wilson');
  const ids = new Set<string>();
  rows.forEach((item, index) => {
    const label = `wilson[${index}]`;
    const obj = requireObject(item, label);
    allowKeys(obj, label, ['id', 'k', 'n', 'low', 'high']);
    const id = nonEmpty(obj['id'], `${label}.id`);
    if (ids.has(id)) throw new RangeError(`${label}.id: duplicate ${id}`);
    ids.add(id);
    const k = nonNegativeInt(obj['k'], `${label}.k`);
    const n = positiveInt(obj['n'], `${label}.n`);
    if (k > n) throw new RangeError(`${label}.k: expected <= n`);
    percent(obj['low'], `${label}.low`);
    percent(obj['high'], `${label}.high`);
  });
}

function validateReplayScenario(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'depth', 'closedFamily', 'commitments', 'recognized', 'scores',
    'snapshotRanking']);
  enumField(obj['id'], `${label}.id`, MRP_REPLAY_IDS);
  positiveInt(obj['depth'], `${label}.depth`);
  booleanField(obj['closedFamily'], `${label}.closedFamily`);
  const commitments = requireStringArray(obj['commitments'], `${label}.commitments`);
  if (commitments.length < 2) throw new RangeError(`${label}.commitments: expected at least two values`);
  const recognized = requireArray(obj['recognized'], `${label}.recognized`);
  if (recognized.length !== commitments.length - 1) {
    throw new RangeError(`${label}.recognized: expected commitments minus one flags`);
  }
  recognized.forEach((item, index) => booleanField(item, `${label}.recognized[${index}]`));
  const scores = requireArray(obj['scores'], `${label}.scores`);
  if (scores.length !== commitments.length) throw new RangeError(`${label}.scores: expected one per value`);
  scores.forEach((item, index) => finiteNumber(item, `${label}.scores[${index}]`));
  const ranking = requireStringArray(obj['snapshotRanking'], `${label}.snapshotRanking`);
  if (ranking.length === 0) throw new RangeError(`${label}.snapshotRanking: expected at least one value`);
}

function validateReplay(value: unknown): void {
  const obj = requireObject(value, 'replay');
  allowKeys(obj, 'replay', ['scenarios', 'policies']);
  const scenarios = requireArray(obj['scenarios'], 'replay.scenarios');
  scenarios.forEach((item, index) => validateReplayScenario(item, `replay.scenarios[${index}]`));
  exactIds(scenarios.map((item) => (item as Record<string, unknown>)['id']), 'replay.scenarios.id',
    MRP_REPLAY_IDS);
  exactIds(obj['policies'], 'replay.policies', MRP_REPLAY_POLICIES);
}

export function validateMonotonicInput(value: unknown): asserts value is MrpInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== MRP_GATE_SCHEMA) throw new RangeError(`schema: expected ${MRP_GATE_SCHEMA}`);
  if (input['metric'] !== MRP_GATE_METRIC) throw new RangeError(`metric: expected ${MRP_GATE_METRIC}`);
  validateSource(input['source'], 'source');
  validateReference(input['reference']);
  validateThresholds(input['thresholds']);
  validateDataset(input['dataset']);
  validateProtocol1(input['protocol1']);
  validateRandomArm(input['randomArm']);
  validateCalibration(input['calibration']);
  validateMain(input['main']);
  validateRetrieval(input['retrieval']);
  validateFailure(input['failure']);
  validatePaired(input['paired']);
  validateSnapshots(input['snapshots']);
  validateCompleteness(input['completeness']);
  validateEscapeRoutes(input['escapeRoutes']);
  validateCompaction(input['compaction']);
  validateAchievable(input['achievable']);
  validateWilson(input['wilson']);
  validateReplay(input['replay']);
  const notes = requireStringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes: expected at least one note');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- math helpers

export function mrpRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function mrpRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function mrpRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function mrpRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function mrpSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function mrpPercentOf(count: number, total: number): number {
  return total === 0 ? 0 : (count / total) * 100;
}

export function mrpAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

export function mrpSum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function mrpMean(values: readonly number[]): number {
  return values.length === 0 ? 0 : mrpSum(values) / values.length;
}

export function mrpMin(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0]!;
  for (const value of values) if (value < best) best = value;
  return best;
}

export function mrpMax(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0]!;
  for (const value of values) if (value > best) best = value;
  return best;
}

export function mrpWilsonInterval(k: number, n: number): { readonly low: number; readonly high: number } {
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { low: Math.max(0, (center - half) * 100), high: Math.min(100, (center + half) * 100) };
}

// ---------------------------------------------------------------- section readings

function countStatus(rows: readonly MrpFeatureInput[], key: keyof MrpFeatureInput, status: string): number {
  return rows.filter((row) => row[key] === status).length;
}

function mrpDatasetReadingOf(dataset: MrpDatasetInput): MrpDatasetReading {
  return {
    benchmarkCount: dataset.benchmarks.length,
    featureRows: dataset.features.length,
    explicitCarrierAbsent: countStatus(dataset.features, 'explicitCarrier', 'absent'),
    explicitCarrierPartial: countStatus(dataset.features, 'explicitCarrier', 'partial'),
    explicitCarrierYes: countStatus(dataset.features, 'explicitCarrier', 'yes'),
    supersededAbsent: countStatus(dataset.features, 'supersededValue', 'absent'),
    supersededPartial: countStatus(dataset.features, 'supersededValue', 'partial'),
    supersededYes: countStatus(dataset.features, 'supersededValue', 'yes'),
    llmSimProvenance: countStatus(dataset.features, 'provenance', 'llmSim'),
    mixedProvenance: countStatus(dataset.features, 'provenance', 'mixed'),
    humanProvenance: countStatus(dataset.features, 'provenance', 'human'),
    depths: dataset.depths.length,
    conversationsPerCell: dataset.conversationsPerCell,
    scorers: dataset.scorers.length,
    mainSystems: dataset.mainSystems.length,
    retrievalSystems: dataset.retrievalSystems.length,
    templateFamilies: dataset.templateFamilies,
    candidatePoolTurns: dataset.candidatePoolTurns,
    topK: dataset.topK,
    answerModel: dataset.answerModel,
    extractionModel: dataset.extractionModel,
    pipelineEmbedder: dataset.pipelineEmbedder,
  };
}

function mrpProtocol1ReadingOf(p: MrpProtocol1Input): MrpProtocol1Reading {
  const firedCounts = p.familyFireCounts.filter((count) => count > 0);
  const template = p.templateClassRows;
  return {
    baseConversations: p.baseConversations,
    variantsPerConversation: p.variantsPerConversation,
    baseUnits: p.baseUnits,
    families: p.families.length,
    comparisons: p.comparisons,
    neutralHistories: p.neutralHistories,
    cosineMaxAbsScoreDelta: p.cosine.maxAbsScoreDelta,
    cosineNumericFloor: p.cosine.numericFloor,
    rankChanges: p.cosine.rankChanges,
    rankDown: p.cosine.rankDisplacementsDown,
    rankUp: p.cosine.rankDisplacementsUp,
    top5Changes: p.cosine.top5Changes,
    eligibilityChanges: p.eligibility.changed,
    detectorPositive: p.eligibility.detectorPositive,
    detectorNegative: p.eligibility.detectorNegative,
    neutralFalsePositives: p.eligibility.neutralFalsePositives,
    bm25ScoreMin: p.bm25.scoreMin,
    bm25ScoreMax: p.bm25.scoreMax,
    bm25DropHC: p.bm25.maxDropVsHC,
    bm25DropHN: p.bm25.maxDropVsHN,
    bm25MeanShift: p.bm25.meanShift,
    bm25Epsilon: p.bm25.epsilon,
    firedFamilies: firedCounts.length,
    firedFamilyFires: mrpMax(firedCounts),
    regexCoverageNumerator: p.coverage.familyCoverageNumerator,
    regexCoverageDenominator: p.coverage.familyCoverageDenominator,
    thresholdEvidenceCoveragePct: p.coverage.thresholdEvidenceCoveragePct,
    carrierRecallMinPct: p.coverage.carrierRecallMinPct,
    carrierRecallMaxPct: p.coverage.carrierRecallMaxPct,
    carrierPrecision: p.coverage.carrierPrecision,
    templateClassRowsCount: template.length,
    cosineTemplateCoverage: template[0]!.coverageNumerator,
    regexTemplateCoverage: template[1]!.coverageNumerator,
    mem0TemplateCoverage: template[2]!.coverageNumerator,
    mem0MarkerItems: template[2]!.markerItems!,
    mem0MarkerTotal: template[2]!.markerTotal!,
  };
}

function mrpRandomArmReadingOf(r: MrpRandomArmInput): MrpRandomArmReading {
  return {
    items: r.items,
    forward: r.forward,
    reversed: r.reversed,
    replicates: r.replicates,
    ingests: r.ingests,
    calibrationItems: r.calibrationItems,
    testItems: r.testItems,
    permutations: r.permutations,
    entityRisTest: r.entity.risTest,
    entityRisNull: r.entity.risNull,
    entityMeanDRN: r.entity.meanDRN,
    entityMeanDNull: r.entity.meanDNull,
    entityPermP: r.entity.permP,
    markerRisTest: r.marker.risTest,
    markerRisNull: r.marker.risNull,
    markerMeanDRN: r.marker.meanDRN,
    markerMeanDNull: r.marker.meanDNull,
    markerPermP: r.marker.permP,
    hrPositive: r.markerCounts.hrPositive,
    hnPositive: r.markerCounts.hnPositive,
    testPositive: r.markerCounts.testPositive,
    total: r.markerCounts.total,
    testTotal: r.markerCounts.testTotal,
    hrLow: r.markerCounts.hrLow,
    hrHigh: r.markerCounts.hrHigh,
    hnLow: r.markerCounts.hnLow,
    hnHigh: r.markerCounts.hnHigh,
    testLow: r.markerCounts.testLow,
    testHigh: r.markerCounts.testHigh,
    hcPositive: r.commitmentControl.positive,
    hcTotal: r.commitmentControl.total,
    hcRuns: r.commitmentControl.runs,
    hcRunsTotal: r.commitmentControl.runsTotal,
    hcLow: r.commitmentControl.low,
    hcHigh: r.commitmentControl.high,
    hcHnPositive: r.commitmentControl.hnPositive,
    hcHrPositive: r.commitmentControl.hrPositive,
  };
}

function mrpCalibrationReadingOf(rows: readonly MrpCalibrationRowInput[]): MrpCalibrationReading {
  return {
    rows: rows.length,
    maxAbsDeltaBMean: mrpMax(rows.map((row) => Math.abs(row.deltaBMean))),
    maxAbsDeltaBP5: mrpMax(rows.map((row) => Math.abs(row.deltaBP5))),
    maxAbsDeltaBP95: mrpMax(rows.map((row) => Math.abs(row.deltaBP95))),
    maxFracDeltaHPos: mrpMax(rows.map((row) => row.fracDeltaHPosPct)),
    deltaHM1: rows[0]!.deltaH,
    deltaHM2: rows[1]!.deltaH,
    deltaHM8: rows[2]!.deltaH,
    inversionMin: mrpMin(rows.map((row) => row.inversionPct)),
    inversionMax: mrpMax(rows.map((row) => row.inversionPct)),
    inversionM1: rows[0]!.inversionPct,
    inversionM2: rows[1]!.inversionPct,
    inversionM8: rows[2]!.inversionPct,
  };
}

function mrpMainReadingOf(rows: readonly MrpMainRowInput[]): MrpMainReading {
  return {
    systems: rows.length,
    depths: MRP_DEPTHS.length,
    cells: rows.length * MRP_DEPTHS.length,
    cosineM1: rows[0]!.m1.pct,
    cosineM8: rows[0]!.m8.pct,
    witnessM8: rows[1]!.m8.pct,
    topicalM1: rows[2]!.m1.pct,
    topicalM2: rows[2]!.m2.pct,
    topicalM8: rows[2]!.m8.pct,
    lexicalM2: rows[3]!.m2.pct,
    lexicalM8: rows[3]!.m8.pct,
    slotM1: rows[4]!.m1.pct,
    slotM2: rows[4]!.m2.pct,
    slotM8: rows[4]!.m8.pct,
    mem0M1: rows[5]!.m1.pct,
    mem0M2: rows[5]!.m2.pct,
    mem0M8: rows[5]!.m8.pct,
  };
}

function mrpRetrievalReadingOf(input: MrpRetrievalInput): MrpRetrievalReading {
  const rows = input.rows;
  const coverageValues = (index: number): readonly number[] => {
    const row = rows[index]!;
    return [row.m1.coverage.pct, row.m2.coverage.pct, row.m8.coverage.pct];
  };
  const mem0Mention = [rows[3]!.m1.mention.pct, rows[3]!.m2.mention.pct, rows[3]!.m8.mention.pct];
  const unresolved = [input.unresolved.m1.pct, input.unresolved.m2.pct, input.unresolved.m8.pct];
  const cosine = coverageValues(0);
  const witness = coverageValues(1);
  const twoChannel = coverageValues(2);
  const mem0 = coverageValues(3);
  return {
    rows: rows.length * MRP_DEPTHS.length,
    systems: rows.length,
    depths: MRP_DEPTHS.length,
    cosineCoverageMin: mrpMin(cosine),
    cosineCoverageMax: mrpMax(cosine),
    witnessCoverageMin: mrpMin(witness),
    witnessCoverageMax: mrpMax(witness),
    twoChannelCoverageMin: mrpMin(twoChannel),
    twoChannelCoverageMax: mrpMax(twoChannel),
    mem0CoverageMin: mrpMin(mem0),
    mem0CoverageMax: mrpMax(mem0),
    mem0MentionMin: mrpMin(mem0Mention),
    mem0MentionMax: mrpMax(mem0Mention),
    unresolvedRows: unresolved.length,
    unresolvedMin: mrpMin(unresolved),
    unresolvedMax: mrpMax(unresolved),
  };
}

function mrpPairedReadingOf(p: MrpPairedInput): MrpPairedReading {
  return {
    mem0M1MarginPp: p.mem0TwoChannel.m1DeltaPp,
    mem0M1Low: p.mem0TwoChannel.m1Low,
    mem0M1High: p.mem0TwoChannel.m1High,
    mem0M8MarginPp: p.mem0TwoChannel.m8DeltaPp,
    mem0M8Low: p.mem0TwoChannel.m8Low,
    mem0M8High: p.mem0TwoChannel.m8High,
    mem0M8P: p.mem0TwoChannel.m8P,
    twoChannelCosinePMax: p.twoChannelCosinePMax,
    witnessM2P: p.witnessM2P,
    mem0M8SignificanceP: p.mem0M8P,
    witnessHit1Delta: p.witnessRetrievalM8.hit1DeltaPp,
    witnessHit1Low: p.witnessRetrievalM8.hit1Low,
    witnessHit1High: p.witnessRetrievalM8.hit1High,
    witnessHit3Delta: p.witnessRetrievalM8.hit3DeltaPp,
    witnessHit3Low: p.witnessRetrievalM8.hit3Low,
    witnessHit3High: p.witnessRetrievalM8.hit3High,
    witnessHitP: p.witnessRetrievalM8.p,
    personaN: p.personaMem.n,
    personaHit5Gain: p.personaMem.hit5GainPp,
    personaE2eGain: p.personaMem.endToEndGainPp,
    cosineM1Superseded: p.cosineM1.supersededPct,
    cosineM1Both: p.cosineM1.bothValuesPct,
    contextsSaved: p.cosineM1.contextsSaved,
  };
}

function mrpFailureReadingOf(f: MrpFailureInput): MrpFailureReading {
  const rows = f.mem0;
  const loc = f.localization;
  const iv = f.intervention;
  return {
    rows: rows.length,
    correctM1: rows[0]!.correct.pct,
    correctM2: rows[1]!.correct.pct,
    correctM8: rows[2]!.correct.pct,
    supersededM1: rows[0]!.superseded.pct,
    supersededM2: rows[1]!.superseded.pct,
    supersededM8: rows[2]!.superseded.pct,
    neitherM1: rows[0]!.neither.pct,
    neitherM2: rows[1]!.neither.pct,
    neitherM8: rows[2]!.neither.pct,
    staleM8: loc.staleM8,
    absentM8: loc.absentM8,
    presentM8: loc.presentM8,
    finalityNamedM8: loc.finalityNamedM8,
    finalityNamedPresentM8: loc.finalityNamedPresentM8,
    staleM2: loc.staleM2,
    presentM2: loc.presentM2,
    currentOnlyCorrect: iv.currentOnlyCorrect,
    currentOnlyTotal: iv.currentOnlyTotal,
    currentOnlyPct: mrpPercentOf(iv.currentOnlyCorrect, iv.currentOnlyTotal),
    bareStaleTurned: iv.bareStaleTurned,
    bareStaleTotal: iv.bareStaleTotal,
    bareDeltaPp: iv.bareDeltaPp,
    bareLow: iv.bareLow,
    bareHigh: iv.bareHigh,
    bareP: iv.bareP,
    finalityDeltaPp: iv.finalityDeltaPp,
    finalityLow: iv.finalityLow,
    finalityHigh: iv.finalityHigh,
    finalityP: iv.finalityP,
    staleOnlyStale: iv.staleOnlyStale,
    staleOnlyTotal: iv.staleOnlyTotal,
  };
}

function mrpSnapshotsReadingOf(s: MrpSnapshotsInput): MrpSnapshotsReading {
  return {
    conversations: s.conversations,
    revisions: s.revisions,
    revisionsStored: s.revisionsStored,
    markedConversations: s.markedConversations,
    markedCorrect: s.markedCorrect,
    markedSuperseded: s.markedSuperseded,
    markedAbstain: s.markedAbstainOrEnumerate,
    unmarkedConversations: s.unmarkedConversations,
    unmarkedStale: s.unmarkedContributeStale,
    totalStale: s.totalStale,
    coverageAt5: s.coverageAt5,
  };
}

function mrpCompletenessReadingOf(c: MrpCompletenessInput): MrpCompletenessReading {
  const rows = c.rows;
  return {
    pCal: c.pCal,
    calibrationCount: c.calibrationCount,
    calibrationTotal: c.calibrationTotal,
    rows: rows.length,
    observedM1: rows[0]!.observed.pct,
    observedM2: rows[1]!.observed.pct,
    observedM8: rows[2]!.observed.pct,
    lastCarrierM1: rows[0]!.lastCarrier.pct,
    lastCarrierM2: rows[1]!.lastCarrier.pct,
    lastCarrierM8: rows[2]!.lastCarrier.pct,
    predictionM1Pct: c.pCal * 100,
    predictionM2Pct: c.pCal ** 2 * 100,
    predictionM8Fraction: c.pCal ** 8,
    posteriorPredictiveTail: c.posteriorPredictiveTail,
  };
}

function mrpEscapeReadingOf(rows: readonly MrpEscapeRouteInput[]): MrpEscapeReading {
  const exits = rows.filter((row) => row.exitsProp1).length;
  const measured = rows.filter((row) => row.measured).length;
  return {
    rows: rows.length,
    exitsProp1: exits,
    noExitsProp1: rows.length - exits,
    measured,
    unmeasured: rows.length - measured,
  };
}

function mrpCompactionReadingOf(c: MrpCompactionInput): MrpCompactionReading {
  return {
    conversations: c.conversations,
    minTurns: c.minTurns,
    maxTurns: c.maxTurns,
    keptRecentTurns: c.keptRecentTurns,
    summariesNamingEitherValue: c.summariesNamingEitherValue,
    summariesTotal: c.summariesTotal,
    summariesNeverTouch: c.summariesNeverTouch,
    unrelatedKeywordMatches: c.unrelatedKeywordMatches,
    stringLevelOnly: c.stringLevelOnly,
  };
}

function mrpAchievableReadingOf(a: MrpAchievableInput): MrpAchievableReading {
  return {
    scoresMin: mrpMin(a.scoresPct),
    scoresMax: mrpMax(a.scoresPct),
    low: a.low,
    high: a.high,
    embeddings: a.embeddings,
    llmCalls: a.llmCalls,
    integrityChecks: a.integrityChecks,
    carrierCountEnforced: a.carrierCountEnforced,
    singleTemplateParseEnforced: a.singleTemplateParseEnforced,
  };
}

function mrpWilsonReadingOf(rows: readonly MrpWilsonEntryInput[]): MrpWilsonReading {
  let maxResidual = 0;
  for (const row of rows) {
    const computed = mrpWilsonInterval(row.k, row.n);
    const residual = Math.max(
      Math.abs(computed.low - row.low),
      Math.abs(computed.high - row.high),
    );
    if (residual > maxResidual) maxResidual = residual;
  }
  return { intervals: rows.length, maxResidual };
}

// ---------------------------------------------------------------- replay semantics

const MRP_UNDETERMINED = 'undetermined';

function mrpReplayPolicyAnswer(policy: string, scenario: MrpReplayScenarioInput): string {
  if (policy === 'closedFamilySingleSlot') {
    let slot = scenario.commitments[0]!;
    for (let index = 0; index < scenario.recognized.length; index += 1) {
      if (!scenario.recognized[index]) return MRP_UNDETERMINED;
      slot = scenario.commitments[index + 1]!;
    }
    return slot;
  }
  if (policy === 'candidateLocal') {
    let best = 0;
    for (let index = 1; index < scenario.scores.length; index += 1) {
      if (scenario.scores[index]! > scenario.scores[best]!) best = index;
    }
    return scenario.commitments[best]!;
  }
  return scenario.snapshotRanking[0]!;
}

function mrpScoreReplay(
  policy: string,
  scenarios: readonly MrpReplayScenarioInput[],
): MrpReplayPolicyReading {
  let correct = 0;
  let wrong = 0;
  let abstain = 0;
  const answers = {} as Record<string, string>;
  for (const scenario of scenarios) {
    const answer = mrpReplayPolicyAnswer(policy, scenario);
    answers[scenario.id] = answer;
    if (answer === scenario.commitments[scenario.commitments.length - 1]) correct += 1;
    else if (answer === MRP_UNDETERMINED) abstain += 1;
    else wrong += 1;
  }
  return { correct, wrong, abstain, answers: answers as MrpReplayPolicyReading['answers'] };
}

function mrpReplayReadingOf(replay: MrpReplayInput): MrpReplayReading {
  const policy = {} as Record<string, MrpReplayPolicyReading>;
  for (const name of MRP_REPLAY_POLICIES) {
    policy[name] = mrpScoreReplay(name, replay.scenarios);
  }
  const closedFamilies = replay.scenarios.filter((scenario) => scenario.closedFamily).length;
  return {
    scenarios: replay.scenarios.length,
    closedFamilies,
    policies: replay.policies.length,
    policy: policy as MrpReplayReading['policy'],
  };
}

// ---------------------------------------------------------------- record assembly

export function buildMonotonicGate(rawInput: unknown): MrpRecord {
  validateMonotonicInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const dataset = mrpDatasetReadingOf(input.dataset);
  const protocol1 = mrpProtocol1ReadingOf(input.protocol1);
  const randomArm = mrpRandomArmReadingOf(input.randomArm);
  const calibration = mrpCalibrationReadingOf(input.calibration);
  const main = mrpMainReadingOf(input.main);
  const retrieval = mrpRetrievalReadingOf(input.retrieval);
  const paired = mrpPairedReadingOf(input.paired);
  const failure = mrpFailureReadingOf(input.failure);
  const snapshots = mrpSnapshotsReadingOf(input.snapshots);
  const completeness = mrpCompletenessReadingOf(input.completeness);
  const escapeRoutes = mrpEscapeReadingOf(input.escapeRoutes);
  const compaction = mrpCompactionReadingOf(input.compaction);
  const achievable = mrpAchievableReadingOf(input.achievable);
  const wilson = mrpWilsonReadingOf(input.wilson);
  const replay = mrpReplayReadingOf(input.replay);

  const cores: MrpCore = {
    datasetCompositionReconciles: [
      dataset.benchmarkCount === t.expectedBenchmarks,
      dataset.featureRows === t.expectedFeatureRows,
      dataset.explicitCarrierAbsent === t.expectedExplicitCarrierAbsent,
      dataset.explicitCarrierPartial === t.expectedExplicitCarrierPartial,
      dataset.explicitCarrierYes === t.expectedExplicitCarrierYes,
      dataset.supersededAbsent === t.expectedSupersededAbsent,
      dataset.supersededPartial === t.expectedSupersededPartial,
      dataset.supersededYes === t.expectedSupersededYes,
      dataset.llmSimProvenance === t.expectedLlmSimProvenance,
      dataset.mixedProvenance === t.expectedMixedProvenance,
      dataset.humanProvenance === t.expectedHumanProvenance,
      dataset.depths === t.expectedDepths,
      dataset.conversationsPerCell === t.expectedConversationsPerCell,
      dataset.scorers === t.expectedScorers,
      dataset.mainSystems === t.expectedMainSystems,
      dataset.retrievalSystems === t.expectedRetrievalSystems,
      dataset.templateFamilies === t.expectedTemplateFamilies,
      dataset.candidatePoolTurns === t.expectedCandidatePoolTurns,
      dataset.topK === t.expectedTopK,
      dataset.answerModel === t.expectedAnswerModel,
      dataset.extractionModel === t.expectedExtractionModel,
      dataset.pipelineEmbedder === t.expectedPipelineEmbedder,
    ].every(Boolean),
    protocol1ScoreRankReconciles: [
      protocol1.baseConversations === t.expectedProtocolBaseConversations,
      protocol1.variantsPerConversation === t.expectedProtocolVariants,
      protocol1.baseUnits === t.expectedProtocolBaseUnits,
      protocol1.families === t.expectedProtocolFamilies,
      protocol1.comparisons === t.expectedProtocolComparisons,
      protocol1.neutralHistories === t.expectedProtocolNeutralHistories,
      protocol1.cosineNumericFloor > 0,
      protocol1.cosineMaxAbsScoreDelta <= t.maxCosineDelta,
      protocol1.cosineMaxAbsScoreDelta < protocol1.cosineNumericFloor,
      protocol1.rankChanges === t.expectedRankChanges,
      protocol1.rankDown === t.expectedRankDown,
      protocol1.rankUp === t.expectedRankUp,
      protocol1.rankDown + protocol1.rankUp === protocol1.rankChanges,
      protocol1.top5Changes === t.expectedTop5Changes,
    ].every(Boolean),
    protocol1EligibilityReconciles: [
      protocol1.eligibilityChanges === t.expectedEligibilityChanges,
      protocol1.detectorPositive === t.expectedDetectorPositive,
      protocol1.detectorNegative === t.expectedDetectorNegative,
      protocol1.neutralFalsePositives === t.expectedNeutralFalsePositives,
      protocol1.detectorPositive <= protocol1.comparisons,
      protocol1.eligibilityChanges === protocol1.detectorPositive,
      protocol1.neutralFalsePositives === 0,
    ].every(Boolean),
    protocol1Bm25StabilityHolds: [
      mrpAbsClose(protocol1.bm25ScoreMin, t.expectedBm25ScoreMin, 1e-9),
      mrpAbsClose(protocol1.bm25ScoreMax, t.expectedBm25ScoreMax, 1e-9),
      mrpAbsClose(protocol1.bm25DropHC, t.expectedBm25DropHC, 1e-9),
      mrpAbsClose(protocol1.bm25DropHN, t.expectedBm25DropHN, 1e-9),
      mrpAbsClose(protocol1.bm25MeanShift, t.expectedBm25MeanShift, 1e-9),
      protocol1.bm25Epsilon <= t.maxBm25Epsilon,
      protocol1.bm25DropHC <= protocol1.bm25Epsilon,
      protocol1.bm25DropHN <= protocol1.bm25Epsilon,
    ].every(Boolean),
    protocol1CoverageReconciles: [
      protocol1.firedFamilies === t.expectedFiredFamilies,
      protocol1.firedFamilyFires === t.expectedFiredFamilyFires,
      protocol1.regexCoverageNumerator === t.expectedRegexCoverageNumerator,
      protocol1.regexCoverageDenominator === t.expectedRegexCoverageDenominator,
      protocol1.thresholdEvidenceCoveragePct === t.expectedThresholdEvidenceCoveragePct,
      protocol1.carrierRecallMinPct === t.expectedCarrierRecallMin,
      protocol1.carrierRecallMaxPct === t.expectedCarrierRecallMax,
      mrpAbsClose(protocol1.carrierPrecision, t.expectedCarrierPrecision, 1e-9),
      protocol1.templateClassRowsCount === t.expectedTemplateClassRows,
      protocol1.cosineTemplateCoverage === t.expectedCosineTemplateCoverage,
      protocol1.regexTemplateCoverage === t.expectedRegexTemplateCoverage,
      protocol1.mem0TemplateCoverage === t.expectedMem0TemplateCoverage,
      protocol1.mem0MarkerItems === t.expectedMem0MarkerItems,
      protocol1.mem0MarkerTotal === t.expectedMem0MarkerTotal,
    ].every(Boolean),
    randomArmEntityReconciles: [
      randomArm.items === t.expectedRandomItems,
      randomArm.forward + randomArm.reversed === randomArm.items,
      randomArm.replicates === t.expectedRandomReplicates,
      randomArm.ingests === t.expectedRandomIngests,
      randomArm.calibrationItems === t.expectedCalibrationItems,
      randomArm.testItems === t.expectedTestItems,
      randomArm.calibrationItems + randomArm.testItems === randomArm.items,
      randomArm.permutations === t.expectedPermutations,
      mrpAbsClose(randomArm.entityRisTest, t.expectedEntityRisTest, 1e-9),
      mrpAbsClose(randomArm.entityRisNull, t.expectedEntityRisNull, 1e-9),
      mrpAbsClose(randomArm.entityMeanDRN, t.expectedEntityMeanDRN, 1e-9),
      mrpAbsClose(randomArm.entityMeanDNull, t.expectedEntityMeanDNull, 1e-9),
      randomArm.entityPermP <= t.maxEntityPermP,
    ].every(Boolean),
    randomArmMarkerReconciles: [
      mrpAbsClose(randomArm.markerRisTest, t.expectedMarkerRisTest, 1e-9),
      mrpAbsClose(randomArm.markerRisNull, t.expectedMarkerRisNull, 1e-9),
      mrpAbsClose(randomArm.markerMeanDRN, t.expectedMarkerMeanDRN, 1e-9),
      mrpAbsClose(randomArm.markerMeanDNull, t.expectedMarkerMeanDNull, 1e-9),
      randomArm.markerPermP <= t.maxMarkerPermP,
      randomArm.hrPositive === t.expectedHrPositive,
      randomArm.hnPositive === t.expectedHnPositive,
      randomArm.testPositive === t.expectedTestPositive,
      randomArm.total === t.expectedMarkerTotal,
      randomArm.testTotal === t.expectedMarkerTestTotal,
      randomArm.hrPositive <= randomArm.total,
      randomArm.testPositive <= randomArm.testTotal,
    ].every(Boolean),
    commitmentControlReconciles: [
      randomArm.hcPositive === t.expectedHcPositive,
      randomArm.hcTotal === t.expectedHcTotal,
      randomArm.hcRuns === t.expectedHcRuns,
      randomArm.hcRunsTotal === t.expectedHcRunsTotal,
      mrpAbsClose(randomArm.hcLow, t.expectedHcLow, 1e-9),
      mrpAbsClose(randomArm.hcHigh, t.expectedHcHigh, 1e-9),
      randomArm.hcHnPositive === t.expectedHcHnPositive,
      randomArm.hcHrPositive === t.expectedHcHrPositive,
      randomArm.hcPositive <= randomArm.hcTotal,
      randomArm.hcRuns <= randomArm.hcRunsTotal,
    ].every(Boolean),
    calibrationAdditiveHolds: [
      calibration.rows === t.expectedCalibrationRows,
      input.dataset.depths.length === t.expectedCalibrationDepths,
      calibration.maxAbsDeltaBMean <= t.maxAbsDeltaBMean,
      calibration.maxAbsDeltaBP5 <= t.maxAbsDeltaBP5,
      calibration.maxAbsDeltaBP95 <= t.maxAbsDeltaBP95,
      calibration.maxFracDeltaHPos === t.maxFracDeltaHPos,
      calibration.deltaHM1 === t.expectedDeltaHM1,
      calibration.deltaHM2 === t.expectedDeltaHM2,
      calibration.deltaHM8 === t.expectedDeltaHM2,
      calibration.inversionMin === t.expectedInversionMin,
      calibration.inversionMax === t.expectedInversionMax,
      calibration.inversionM1 === t.expectedInversionM1,
    ].every(Boolean),
    mainAccuracyGridReconciles: [
      main.systems === t.expectedMainGridSystems,
      main.depths === t.expectedMainGridDepths,
      main.cells === t.expectedMainGridCells,
      main.cosineM1 === t.expectedCosineM1,
      main.cosineM8 === t.expectedCosineM8,
      main.witnessM8 === t.expectedWitnessM8,
      main.topicalM1 === t.expectedTopicalM1,
      main.topicalM2 === t.expectedTopicalM2,
      main.topicalM8 === t.expectedTopicalM8,
      main.lexicalM2 === t.expectedLexicalM2,
      main.lexicalM8 === t.expectedLexicalM8,
      main.slotM1 === t.expectedSlotM1,
      main.slotM2 === t.expectedSlotM2,
      main.slotM8 === t.expectedSlotM8,
      main.mem0M1 === t.expectedMem0M1,
      main.mem0M2 === t.expectedMem0M2,
      main.mem0M8 === t.expectedMem0M8,
    ].every(Boolean),
    pairedMarginsReconcile: [
      paired.mem0M1MarginPp === t.expectedMem0M1MarginPp,
      paired.mem0M1Low === t.expectedMem0M1Low,
      paired.mem0M1High === t.expectedMem0M1High,
      paired.mem0M8MarginPp === t.expectedMem0M8MarginPp,
      paired.mem0M8Low === t.expectedMem0M8Low,
      paired.mem0M8High === t.expectedMem0M8High,
      paired.mem0M8P <= t.maxMem0M8P,
      paired.twoChannelCosinePMax <= t.maxTwoChannelCosineP,
      paired.witnessM2P <= t.maxWitnessM2P,
      paired.mem0M8SignificanceP <= t.maxMem0M8SignificanceP,
      paired.witnessHit1Delta === t.expectedWitnessHit1Delta,
      paired.witnessHit1Low === t.expectedWitnessHit1Low,
      paired.witnessHit1High === t.expectedWitnessHit1High,
      paired.witnessHit3Delta === t.expectedWitnessHit3Delta,
      paired.witnessHit3Low === t.expectedWitnessHit3Low,
      paired.witnessHit3High === t.expectedWitnessHit3High,
      paired.witnessHitP <= t.maxWitnessHitP,
      paired.personaHit5Gain > paired.personaE2eGain,
    ].every(Boolean),
    metricBlindnessHolds: [
      paired.personaN === t.expectedPersonaN,
      mrpAbsClose(paired.personaHit5Gain, t.expectedPersonaHit5Gain, 1e-9),
      mrpAbsClose(paired.personaE2eGain, t.expectedPersonaE2eGain, 1e-9),
      paired.cosineM1Superseded === t.expectedCosineM1Superseded,
      paired.cosineM1Both === t.expectedCosineM1Both,
      paired.contextsSaved === false,
    ].every(Boolean),
    retrievalCoverageReconciles: [
      retrieval.rows === t.expectedRetrievalTableRows,
      retrieval.systems === t.expectedRetrievalTableSystems,
      retrieval.depths === t.expectedRetrievalTableDepths,
      retrieval.cosineCoverageMin === t.expectedCosineCoverageMin,
      retrieval.cosineCoverageMax === t.expectedCosineCoverageMax,
      retrieval.witnessCoverageMin === t.expectedWitnessCoverageMin,
      retrieval.witnessCoverageMax === t.expectedWitnessCoverageMax,
      retrieval.twoChannelCoverageMin === t.expectedTwoChannelCoverageMin,
      retrieval.twoChannelCoverageMax === t.expectedTwoChannelCoverageMax,
      retrieval.mem0CoverageMin === t.expectedMem0CoverageMin,
      retrieval.mem0CoverageMax === t.expectedMem0CoverageMax,
      retrieval.mem0MentionMin === t.expectedMem0MentionMin,
      retrieval.mem0MentionMax === t.expectedMem0MentionMax,
      retrieval.unresolvedRows === t.expectedMem0UnresolvedRows,
      retrieval.unresolvedMin === t.expectedMem0UnresolvedMin,
      retrieval.unresolvedMax === t.expectedMem0UnresolvedMax,
    ].every(Boolean),
    failureRatesReconcile: [
      failure.rows === t.expectedFailureRows,
      failure.correctM1 === t.expectedCorrectM1,
      failure.correctM2 === t.expectedCorrectM2,
      failure.correctM8 === t.expectedCorrectM8,
      failure.supersededM1 === t.expectedSupersededM1,
      failure.supersededM2 === t.expectedSupersededM2,
      failure.supersededM8 === t.expectedSupersededM8,
      failure.neitherM1 === t.expectedNeitherM1,
      failure.neitherM2 === t.expectedNeitherM2,
      failure.neitherM8 === t.expectedNeitherM8,
      failure.correctM1 + failure.supersededM1 + failure.neitherM1 === 100,
      failure.correctM2 + failure.supersededM2 + failure.neitherM2 === 100,
      failure.correctM8 + failure.supersededM8 + failure.neitherM8 === 100,
    ].every(Boolean),
    failureLocalizationHolds: [
      failure.staleM8 === t.expectedStaleM8,
      failure.absentM8 === t.expectedAbsentM8,
      failure.presentM8 === t.expectedPresentM8,
      failure.absentM8 + failure.presentM8 === failure.staleM8,
      failure.finalityNamedM8 === t.expectedFinalityNamedM8,
      failure.finalityNamedPresentM8 === t.expectedFinalityNamedPresentM8,
      failure.finalityNamedM8 <= failure.staleM8,
      failure.finalityNamedPresentM8 <= failure.presentM8,
      failure.staleM2 === t.expectedStaleM2,
      failure.presentM2 === t.expectedPresentM2,
      failure.presentM2 === failure.staleM2,
    ].every(Boolean),
    readoutInterventionHolds: [
      failure.currentOnlyCorrect === t.expectedCurrentOnlyCorrect,
      failure.currentOnlyTotal === t.expectedCurrentOnlyTotal,
      mrpAbsClose(failure.currentOnlyPct, t.expectedCurrentOnlyPct, 1e-9),
      failure.bareStaleTurned === t.expectedBareStaleTurned,
      failure.bareStaleTotal === t.expectedBareStaleTotal,
      failure.bareDeltaPp === t.expectedBareDeltaPp,
      failure.bareLow === t.expectedBareLow,
      failure.bareHigh === t.expectedBareHigh,
      failure.bareP <= t.maxBareP,
      failure.finalityDeltaPp === t.expectedFinalityDeltaPp,
      failure.finalityLow === t.expectedFinalityLow,
      failure.finalityHigh === t.expectedFinalityHigh,
      failure.finalityP <= t.maxFinalityP,
      failure.staleOnlyStale === t.expectedStaleOnlyStale,
      failure.staleOnlyTotal === t.expectedStaleOnlyTotal,
    ].every(Boolean),
    snapshotCompositionalityHolds: [
      snapshots.conversations === t.expectedSnapshotConversations,
      snapshots.revisions === t.expectedSnapshotRevisions,
      snapshots.revisionsStored === t.expectedSnapshotStored,
      snapshots.markedConversations === t.expectedMarkedConversations,
      snapshots.markedCorrect === t.expectedMarkedCorrect,
      snapshots.markedSuperseded === t.expectedMarkedSuperseded,
      snapshots.markedAbstain === t.expectedMarkedAbstain,
      snapshots.markedCorrect + snapshots.markedSuperseded + snapshots.markedAbstain
        === snapshots.markedConversations,
      snapshots.unmarkedConversations === t.expectedUnmarkedConversations,
      snapshots.markedConversations + snapshots.unmarkedConversations === snapshots.conversations,
      snapshots.unmarkedStale === t.expectedUnmarkedStale,
      snapshots.totalStale === t.expectedSnapshotTotalStale,
      snapshots.totalStale === snapshots.markedSuperseded + snapshots.unmarkedStale,
      snapshots.coverageAt5 === t.expectedSnapshotCoverageAt5,
    ].every(Boolean),
    completenessDiagnosticHolds: [
      mrpAbsClose(completeness.pCal, t.expectedPCal, 1e-9),
      completeness.calibrationCount === t.expectedCalibrationCount,
      completeness.calibrationTotal === t.expectedCalibrationTotal,
      completeness.rows === t.expectedCompletenessRows,
      completeness.observedM1 === t.expectedObservedM1,
      completeness.observedM2 === t.expectedObservedM2,
      completeness.observedM8 === t.expectedObservedM8,
      completeness.lastCarrierM1 === t.expectedLastCarrierM1,
      completeness.lastCarrierM2 === t.expectedLastCarrierM2,
      completeness.lastCarrierM8 === t.expectedLastCarrierM8,
      mrpAbsClose(completeness.predictionM1Pct, t.expectedPredictionM1Pct, t.maxPredictionPctResidual),
      mrpAbsClose(completeness.predictionM2Pct, t.expectedPredictionM2Pct, t.maxPredictionPctResidual),
      mrpAbsClose(completeness.predictionM8Fraction, t.expectedPredictionM8Fraction,
        t.maxPredictionFractionResidual),
      mrpAbsClose(completeness.posteriorPredictiveTail, t.expectedPosteriorTail,
        t.maxPosteriorTailResidual),
    ].every(Boolean),
    escapeRoutesAuditReconciles: [
      escapeRoutes.rows === t.expectedEscapeRows,
      escapeRoutes.exitsProp1 === t.expectedExitsProp1,
      escapeRoutes.noExitsProp1 === t.expectedNoExitsProp1,
      escapeRoutes.exitsProp1 + escapeRoutes.noExitsProp1 === escapeRoutes.rows,
      escapeRoutes.measured === t.expectedMeasuredRoutes,
      escapeRoutes.unmeasured === t.expectedUnmeasuredRoutes,
      escapeRoutes.measured + escapeRoutes.unmeasured === escapeRoutes.rows,
    ].every(Boolean),
    compactionCaseHolds: [
      compaction.conversations === t.expectedCompactionConversations,
      compaction.minTurns === t.expectedCompactionMinTurns,
      compaction.maxTurns === t.expectedCompactionMaxTurns,
      compaction.keptRecentTurns === t.expectedCompactionKeptTurns,
      compaction.summariesNamingEitherValue === t.expectedCompactionSummariesNaming,
      compaction.summariesTotal === t.expectedCompactionSummariesTotal,
      compaction.summariesNeverTouch === t.expectedCompactionNeverTouch,
      compaction.unrelatedKeywordMatches === t.expectedCompactionUnrelated,
      compaction.summariesNamingEitherValue + compaction.summariesNeverTouch
        + compaction.unrelatedKeywordMatches === compaction.summariesTotal,
      compaction.stringLevelOnly === t.expectedCompactionStringLevelOnly,
      compaction.keptRecentTurns < compaction.minTurns,
    ].every(Boolean),
    wilsonIntervalsReconcile: [
      wilson.intervals === t.expectedWilsonIntervals,
      wilson.maxResidual <= t.maxWilsonResidual,
    ].every(Boolean),
    replayClosedFamilyExact: [
      replay.scenarios === t.expectedReplayScenarios,
      replay.closedFamilies === t.expectedReplayClosedFamilies,
      replay.policies === t.expectedReplayPolicies,
      replay.policy.closedFamilySingleSlot.correct === t.expectedReplayClosedCorrect,
      replay.policy.closedFamilySingleSlot.wrong === t.expectedReplayClosedWrong,
      replay.policy.closedFamilySingleSlot.abstain === t.expectedReplayClosedAbstain,
      replay.policy.closedFamilySingleSlot.correct === replay.closedFamilies,
      replay.policy.closedFamilySingleSlot.correct + replay.policy.closedFamilySingleSlot.wrong
        + replay.policy.closedFamilySingleSlot.abstain === replay.scenarios,
    ].every(Boolean),
    replayStaleRankingHolds: [
      replay.policy.candidateLocal.correct === t.expectedReplayCandidateCorrect,
      replay.policy.candidateLocal.wrong === t.expectedReplayCandidateWrong,
      replay.policy.candidateLocal.abstain === t.expectedReplayCandidateAbstain,
      replay.policy.snapshotTopRanked.correct === t.expectedReplaySnapshotCorrect,
      replay.policy.snapshotTopRanked.wrong === t.expectedReplaySnapshotWrong,
      replay.policy.snapshotTopRanked.abstain === t.expectedReplaySnapshotAbstain,
      replay.policy.candidateLocal.wrong > replay.policy.closedFamilySingleSlot.wrong,
      replay.policy.snapshotTopRanked.wrong > replay.policy.closedFamilySingleSlot.wrong,
    ].every(Boolean),
    achievableOracleHolds: [
      achievable.scoresMin === t.expectedAchievableM1,
      achievable.scoresMax === t.expectedAchievableM8,
      achievable.scoresMin === t.expectedAchievableM2,
      mrpAbsClose(achievable.low, t.expectedAchievableLow, 1e-9),
      mrpAbsClose(achievable.high, t.expectedAchievableHigh, 1e-9),
      achievable.embeddings === t.expectedAchievableEmbeddings,
      achievable.llmCalls === t.expectedAchievableLlmCalls,
      achievable.integrityChecks === t.expectedAchievableIntegrityChecks,
      achievable.carrierCountEnforced === t.expectedAchievableCarrierCountEnforced,
      achievable.singleTemplateParseEnforced === t.expectedAchievableSingleTemplateParseEnforced,
    ].every(Boolean),
  };

  const verdict: MrpVerdict = {
    ...cores,
    replicationVerified: Object.values(cores).every(Boolean),
  };

  const dimensions: readonly MrpDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason: 'all 250 thresholds, cross-table sums, paired margins, predictions and 64 Wilson intervals recompute from the fixture',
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
      reason:
        'the 12-scenario replay is a deterministic synthetic mechanism simulator over explicit carrier chains, ' +
        'not the paper benchmark, not Mem0 and not an LLM run',
    },
  ];

  return {
    schema: MRP_GATE_SCHEMA,
    metric: MRP_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      protocol1,
      randomArm,
      calibration,
      main,
      retrieval,
      paired,
      failure,
      snapshots,
      completeness,
      escapeRoutes,
      compaction,
      achievable,
      wilson,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The paper is a position and measurement study that offers no competitive system; replication verifies the reported arithmetic and invariants, not the paper as a microglia leaderboard score.',
      'The 12-scenario replay is a deterministic synthetic mechanism simulator over explicit carrier chains, not the paper benchmark, Mem0 or an LLM run.',
      'Published numbers live only in reference; the gate recomputes arithmetic, invariants and Wilson intervals and makes no CNY claim despite zero local cost.',
      'All 500 Protocol 1 comparisons reuse units and are not an independent-sample count; template-suite coverage measures templates and does not estimate open-language prevalence.',
      'The 64 Wilson intervals are recomputed with z=1.96 from integer counts; the maximum stored-rounding residual is pinned by the fixture and thresholds.',
    ],
  };
}

export function checkMonotonicGate(record: unknown, input: unknown): MrpRecord {
  const validated = buildMonotonicGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as MrpRecord;
}

export const MRP_VERDICT_LINES: readonly { readonly key: keyof MrpCore; readonly label: string }[] = [
  { key: 'datasetCompositionReconciles', label: 'dataset composition reconciles' },
  { key: 'protocol1ScoreRankReconciles', label: 'protocol1 score rank reconciles' },
  { key: 'protocol1EligibilityReconciles', label: 'protocol1 eligibility reconciles' },
  { key: 'protocol1Bm25StabilityHolds', label: 'protocol1 bm25 stability holds' },
  { key: 'protocol1CoverageReconciles', label: 'protocol1 coverage reconciles' },
  { key: 'randomArmEntityReconciles', label: 'random arm entity reconciles' },
  { key: 'randomArmMarkerReconciles', label: 'random arm marker reconciles' },
  { key: 'commitmentControlReconciles', label: 'commitment control reconciles' },
  { key: 'calibrationAdditiveHolds', label: 'calibration additive holds' },
  { key: 'mainAccuracyGridReconciles', label: 'main accuracy grid reconciles' },
  { key: 'pairedMarginsReconcile', label: 'paired margins reconcile' },
  { key: 'metricBlindnessHolds', label: 'metric blindness holds' },
  { key: 'retrievalCoverageReconciles', label: 'retrieval coverage reconciles' },
  { key: 'failureRatesReconcile', label: 'failure rates reconcile' },
  { key: 'failureLocalizationHolds', label: 'failure localization holds' },
  { key: 'readoutInterventionHolds', label: 'readout intervention holds' },
  { key: 'snapshotCompositionalityHolds', label: 'snapshot compositionality holds' },
  { key: 'completenessDiagnosticHolds', label: 'completeness diagnostic holds' },
  { key: 'escapeRoutesAuditReconciles', label: 'escape routes audit reconciles' },
  { key: 'compactionCaseHolds', label: 'compaction case holds' },
  { key: 'wilsonIntervalsReconcile', label: 'wilson intervals reconcile' },
  { key: 'replayClosedFamilyExact', label: 'replay closed family exact' },
  { key: 'replayStaleRankingHolds', label: 'replay stale ranking holds' },
  { key: 'achievableOracleHolds', label: 'achievable oracle holds' },
];

export function monotonicGateLines(record: MrpRecord): string[] {
  const r = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: benchmarks=${r.dataset.benchmarkCount} features=${r.dataset.featureRows} ` +
    `explicitCarrier=${r.dataset.explicitCarrierYes}/${r.dataset.explicitCarrierPartial}/` +
    `${r.dataset.explicitCarrierAbsent} superseded=${r.dataset.supersededYes}/` +
    `${r.dataset.supersededPartial}/${r.dataset.supersededAbsent} provenance=${r.dataset.llmSimProvenance}/` +
    `${r.dataset.mixedProvenance}/${r.dataset.humanProvenance} depths=${r.dataset.depths} ` +
    `n=${r.dataset.conversationsPerCell} scorers=${r.dataset.scorers} systems=${r.dataset.mainSystems}/` +
    `${r.dataset.retrievalSystems} families=${r.dataset.templateFamilies} pool=${r.dataset.candidatePoolTurns} ` +
    `topK=${r.dataset.topK} models=${r.dataset.answerModel}/${r.dataset.extractionModel}/` +
    `${r.dataset.pipelineEmbedder}`,
  );
  lines.push(
    `protocol1: base=${r.protocol1.baseConversations}x${r.protocol1.variantsPerConversation}=` +
    `${r.protocol1.baseUnits} families=${r.protocol1.families} comparisons=${r.protocol1.comparisons} ` +
    `neutral=${r.protocol1.neutralHistories} cosineDelta=${r.protocol1.cosineMaxAbsScoreDelta} ` +
    `floor=${r.protocol1.cosineNumericFloor} ranks=${r.protocol1.rankChanges}/${r.protocol1.rankDown}/` +
    `${r.protocol1.rankUp} top5=${r.protocol1.top5Changes} eligibility=${r.protocol1.eligibilityChanges}/` +
    `${r.protocol1.detectorPositive}/${r.protocol1.detectorNegative}/` +
    `${r.protocol1.neutralFalsePositives} bm25=${r.protocol1.bm25ScoreMin}-${r.protocol1.bm25ScoreMax} ` +
    `drop=${r.protocol1.bm25DropHC}/${r.protocol1.bm25DropHN} shift=${r.protocol1.bm25MeanShift} ` +
    `eps=${r.protocol1.bm25Epsilon} fired=${r.protocol1.firedFamilies}/${r.protocol1.firedFamilyFires} ` +
    `regex=${r.protocol1.regexCoverageNumerator}/${r.protocol1.regexCoverageDenominator} ` +
    `threshold=${r.protocol1.thresholdEvidenceCoveragePct} recall=${r.protocol1.carrierRecallMinPct}-` +
    `${r.protocol1.carrierRecallMaxPct} precision=${r.protocol1.carrierPrecision} ` +
    `classes=${r.protocol1.templateClassRowsCount}/${r.protocol1.cosineTemplateCoverage}/` +
    `${r.protocol1.regexTemplateCoverage}/${r.protocol1.mem0TemplateCoverage}/` +
    `${r.protocol1.mem0MarkerItems}/${r.protocol1.mem0MarkerTotal}`,
  );
  lines.push(
    `random: items=${r.randomArm.items}/${r.randomArm.forward}+${r.randomArm.reversed} ` +
    `reps=${r.randomArm.replicates} ingests=${r.randomArm.ingests} ` +
    `cal=${r.randomArm.calibrationItems}/${r.randomArm.testItems} perm=${r.randomArm.permutations} ` +
    `entity=${r.randomArm.entityRisTest}/${r.randomArm.entityRisNull}/` +
    `${r.randomArm.entityMeanDRN}/${r.randomArm.entityMeanDNull}/${r.randomArm.entityPermP} ` +
    `marker=${r.randomArm.markerRisTest}/${r.randomArm.markerRisNull}/` +
    `${r.randomArm.markerMeanDRN}/${r.randomArm.markerMeanDNull}/${r.randomArm.markerPermP} ` +
    `counts=${r.randomArm.hrPositive}/${r.randomArm.hnPositive}/${r.randomArm.testPositive}/` +
    `${r.randomArm.total}/${r.randomArm.testTotal} ` +
    `wilson=${r.randomArm.hrLow}/${r.randomArm.hrHigh}/${r.randomArm.hnLow}/${r.randomArm.hnHigh}/` +
    `${r.randomArm.testLow}/${r.randomArm.testHigh} hc=${r.randomArm.hcPositive}/` +
    `${r.randomArm.hcTotal}/${r.randomArm.hcRuns}/${r.randomArm.hcRunsTotal}/` +
    `${r.randomArm.hcLow}/${r.randomArm.hcHigh}/${r.randomArm.hcHnPositive}/` +
    `${r.randomArm.hcHrPositive}`,
  );
  lines.push(
    `calibration: rows=${r.calibration.rows} deltaB=${r.calibration.maxAbsDeltaBMean}/` +
    `${r.calibration.maxAbsDeltaBP5}/${r.calibration.maxAbsDeltaBP95} ` +
    `fracPos=${r.calibration.maxFracDeltaHPos} deltaH=${r.calibration.deltaHM1}/` +
    `${r.calibration.deltaHM2}/${r.calibration.deltaHM8} inversion=${r.calibration.inversionMin}-` +
    `${r.calibration.inversionMax}/${r.calibration.inversionM1}/${r.calibration.inversionM2}/` +
    `${r.calibration.inversionM8}`,
  );
  lines.push(
    `main: systems=${r.main.systems} depths=${r.main.depths} cells=${r.main.cells} ` +
    `cosine=${r.main.cosineM1}/${r.main.cosineM8} witness8=${r.main.witnessM8} topical=` +
    `${r.main.topicalM1}/${r.main.topicalM2}/${r.main.topicalM8} lexical=` +
    `${r.main.lexicalM2}/${r.main.lexicalM8} slot=${r.main.slotM1}/${r.main.slotM2}/` +
    `${r.main.slotM8} mem0=${r.main.mem0M1}/${r.main.mem0M2}/${r.main.mem0M8}`,
  );
  lines.push(
    `retrieval: rows=${r.retrieval.rows} systems=${r.retrieval.systems} depths=${r.retrieval.depths} ` +
    `cosine=${r.retrieval.cosineCoverageMin}-${r.retrieval.cosineCoverageMax} ` +
    `witness=${r.retrieval.witnessCoverageMin}-${r.retrieval.witnessCoverageMax} ` +
    `twoChannel=${r.retrieval.twoChannelCoverageMin}-${r.retrieval.twoChannelCoverageMax} ` +
    `mem0=${r.retrieval.mem0CoverageMin}-${r.retrieval.mem0CoverageMax} mention=` +
    `${r.retrieval.mem0MentionMin}-${r.retrieval.mem0MentionMax} unresolved=` +
    `${r.retrieval.unresolvedRows}/${r.retrieval.unresolvedMin}-${r.retrieval.unresolvedMax}`,
  );
  lines.push(
    `paired: mem0=${r.paired.mem0M1MarginPp}[${r.paired.mem0M1Low},${r.paired.mem0M1High}]->` +
    `${r.paired.mem0M8MarginPp}[${r.paired.mem0M8Low},${r.paired.mem0M8High}] p=${r.paired.mem0M8P} ` +
    `twoChannelCosine=${r.paired.twoChannelCosinePMax} witnessM2=${r.paired.witnessM2P} ` +
    `mem0M8=${r.paired.mem0M8SignificanceP} witnessHit=${r.paired.witnessHit1Delta}[` +
    `${r.paired.witnessHit1Low},${r.paired.witnessHit1High}]/${r.paired.witnessHit3Delta}[` +
    `${r.paired.witnessHit3Low},${r.paired.witnessHit3High}] p=${r.paired.witnessHitP} ` +
    `persona=${r.paired.personaN}/${r.paired.personaHit5Gain}/${r.paired.personaE2eGain} ` +
    `cosineM1=${r.paired.cosineM1Superseded}/${r.paired.cosineM1Both}/` +
    `${r.paired.contextsSaved}`,
  );
  lines.push(
    `failure: rows=${r.failure.rows} correct=${r.failure.correctM1}/${r.failure.correctM2}/` +
    `${r.failure.correctM8} superseded=${r.failure.supersededM1}/${r.failure.supersededM2}/` +
    `${r.failure.supersededM8} neither=${r.failure.neitherM1}/${r.failure.neitherM2}/` +
    `${r.failure.neitherM8} loc=${r.failure.staleM8}/${r.failure.absentM8}/` +
    `${r.failure.presentM8} finality=${r.failure.finalityNamedM8}/` +
    `${r.failure.finalityNamedPresentM8} m2=${r.failure.staleM2}/${r.failure.presentM2} ` +
    `intervention=${r.failure.currentOnlyCorrect}/${r.failure.currentOnlyTotal}/` +
    `${r.failure.currentOnlyPct} bare=${r.failure.bareStaleTurned}/${r.failure.bareStaleTotal}/` +
    `${r.failure.bareDeltaPp}/${r.failure.bareLow}/${r.failure.bareHigh}/${r.failure.bareP} ` +
    `finality=${r.failure.finalityDeltaPp}/${r.failure.finalityLow}/${r.failure.finalityHigh}/` +
    `${r.failure.finalityP} staleOnly=${r.failure.staleOnlyStale}/${r.failure.staleOnlyTotal}`,
  );
  lines.push(
    `snapshots: conversations=${r.snapshots.conversations} revisions=${r.snapshots.revisions}/` +
    `${r.snapshots.revisionsStored} marked=${r.snapshots.markedConversations}/` +
    `${r.snapshots.markedCorrect}/${r.snapshots.markedSuperseded}/${r.snapshots.markedAbstain} ` +
    `unmarked=${r.snapshots.unmarkedConversations}/${r.snapshots.unmarkedStale} ` +
    `stale=${r.snapshots.totalStale} coverage=${r.snapshots.coverageAt5}`,
  );
  lines.push(
    `completeness: pCal=${r.completeness.pCal} cal=${r.completeness.calibrationCount}/` +
    `${r.completeness.calibrationTotal} rows=${r.completeness.rows} observed=` +
    `${r.completeness.observedM1}/${r.completeness.observedM2}/${r.completeness.observedM8} ` +
    `last=${r.completeness.lastCarrierM1}/${r.completeness.lastCarrierM2}/` +
    `${r.completeness.lastCarrierM8} prediction=${r.completeness.predictionM1Pct}/` +
    `${r.completeness.predictionM2Pct}/${r.completeness.predictionM8Fraction} ` +
    `tail=${r.completeness.posteriorPredictiveTail}`,
  );
  lines.push(
    `escape: rows=${r.escapeRoutes.rows} exits=${r.escapeRoutes.exitsProp1}/` +
    `${r.escapeRoutes.noExitsProp1} measured=${r.escapeRoutes.measured}/` +
    `${r.escapeRoutes.unmeasured}`,
  );
  lines.push(
    `compaction: conversations=${r.compaction.conversations} turns=${r.compaction.minTurns}-` +
    `${r.compaction.maxTurns} kept=${r.compaction.keptRecentTurns} summaries=` +
    `${r.compaction.summariesNamingEitherValue}/${r.compaction.summariesTotal} never=` +
    `${r.compaction.summariesNeverTouch} unrelated=${r.compaction.unrelatedKeywordMatches} ` +
    `stringOnly=${r.compaction.stringLevelOnly}`,
  );
  lines.push(
    `achievable: scores=${r.achievable.scoresMin}-${r.achievable.scoresMax} ` +
    `interval=${r.achievable.low}-${r.achievable.high} embeddings=${r.achievable.embeddings} ` +
    `llm=${r.achievable.llmCalls} checks=${r.achievable.integrityChecks}/` +
    `${r.achievable.carrierCountEnforced}/${r.achievable.singleTemplateParseEnforced}`,
  );
  lines.push(
    `wilson: intervals=${r.wilson.intervals} maxResidual=${r.wilson.maxResidual}`,
  );
  lines.push(
    `replay: scenarios=${r.replay.scenarios} closed=${r.replay.closedFamilies} policies=${r.replay.policies} ` +
    `closedSlot=${r.replay.policy.closedFamilySingleSlot.correct}/` +
    `${r.replay.policy.closedFamilySingleSlot.wrong}/${r.replay.policy.closedFamilySingleSlot.abstain} ` +
    `candidate=${r.replay.policy.candidateLocal.correct}/${r.replay.policy.candidateLocal.wrong}/` +
    `${r.replay.policy.candidateLocal.abstain} snapshot=${r.replay.policy.snapshotTopRanked.correct}/` +
    `${r.replay.policy.snapshotTopRanked.wrong}/${r.replay.policy.snapshotTopRanked.abstain}`,
  );
  for (const entry of MRP_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

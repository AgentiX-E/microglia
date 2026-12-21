import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * Long-horizon experience gate: whether memory of past tasks and retries helps an agent over
 * ultra-long horizons, from DejaVuBench (arXiv 2612.10884v1). The module validates one committed
 * fixture, recomputes pass-rate and token averages from the per-model tables, seed variance,
 * lesson-group gaps, feedback ablations, seed case ranges, extractor ablation, audit constants,
 * cost ratios and a deterministic 12-episode memory-reuse replay, and emits 22 falsifiable
 * verdicts. No model call, no embedding, no network.
 */

export const LHE_GATE_SCHEMA = 'microglia.long-horizon-experience-gate/1';
export const LHE_GATE_METRIC = 'memory-long-horizon-transfer@pass-token-variance/1';

export const LHE_SUITE_IDS = [
  'dabStep', 'policyDesk', 'apiArch', 'sbvHard', 'edgeBenchLite', 'sweMarathon',
] as const;
export type LheSuiteId = (typeof LHE_SUITE_IDS)[number];

export const LHE_DETAIL_SUITE_IDS = ['dabStep', 'policyDesk', 'apiArch'] as const;
export type LheDetailSuiteId = (typeof LHE_DETAIL_SUITE_IDS)[number];

export const LHE_PRIMARY_MODEL_IDS = [
  'claudeSonnet55', 'gpt61Sol', 'deepseekV41Flash', 'claudeHaiku55',
  'gpt6Luna', 'qwen38_27b', 'nemotron35SuperVl',
] as const;
export type LhePrimaryModelId = (typeof LHE_PRIMARY_MODEL_IDS)[number];

export const LHE_PRIMARY_ARM_IDS = ['control', 'icl', 'fileStore', 'mem0'] as const;
export type LhePrimaryArmId = (typeof LHE_PRIMARY_ARM_IDS)[number];

export const LHE_MEMORY_ARM_IDS = ['icl', 'fileStore', 'mem0'] as const;
export type LheMemoryArmId = (typeof LHE_MEMORY_ARM_IDS)[number];

export const LHE_NATIVE_ARM_IDS = ['claudeCode', 'codex'] as const;
export const LHE_MAIN_ARM_IDS = ['control', 'icl', 'fileStore', 'mem0', 'claudeCode', 'codex'] as const;
export type LheMainArmId = (typeof LHE_MAIN_ARM_IDS)[number];

export const LHE_MARATHON_MODEL_IDS = [
  'gpt6Luna', 'gpt61Sol', 'gpt6Astra', 'claudeHaiku55', 'claudeSonnet55', 'claudeOpus55',
] as const;
export type LheMarathonModelId = (typeof LHE_MARATHON_MODEL_IDS)[number];

export const LHE_MARATHON_ARM_KEYS = [
  'fileOracle', 'fileBinary', 'iclOracle', 'iclBinary', 'bestOfN',
] as const;

export const LHE_COMPARISON_IDS = [
  'locomo', 'longMemEval', 'beam', 'memoryAgentBench', 'clBench', 'stateBench', 'evoMemBench',
  'memoryArena', 'vibeMemBench', 'sweContextBench', 'dolphinBench', 'frontierMemory', 'dejaVuBench',
] as const;
export type LheComparisonId = (typeof LHE_COMPARISON_IDS)[number];

export const LHE_SEED_CASE_IDS = ['fees', 'feeIds', 'rebate'] as const;
export type LheSeedCaseId = (typeof LHE_SEED_CASE_IDS)[number];

export const LHE_SEED_CASE_ARM_IDS = ['fileStore', 'mem0', 'icl', 'control'] as const;
export type LheSeedCaseArmId = (typeof LHE_SEED_CASE_ARM_IDS)[number];

export const LHE_REPLAY_POLICY_IDS = [
  'control', 'icl', 'fileReuseBlind', 'mem0AppendOnly', 'nativeHarness', 'scopedRecheck',
] as const;
export type LheReplayPolicyId = (typeof LHE_REPLAY_POLICY_IDS)[number];

export const LHE_REPLAY_ABLATION_POLICY_IDS = [
  'icl', 'fileReuseBlind', 'mem0AppendOnly', 'nativeHarness',
] as const;

export const LHE_REPLAY_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;
export type LheReplayEpisodeId = (typeof LHE_REPLAY_EPISODE_IDS)[number];

export const LHE_REPORTED_KEYS = [
  'suites', 'tasksTotal', 'tasksCore', 'streamMinM', 'streamMaxM', 'seeds', 'models', 'mainModels',
  'maxMemoryStdPp', 'maxControlStdPp', 'iclAvgDeltaPp', 'fileAvgDeltaPp', 'mem0AvgDeltaPp',
  'iclInputRatio', 'fileInputRatio', 'mem0InputRatio', 'fileHarmCells', 'mem0HarmCells',
  'fileControlGapPp', 'fileBinaryBonWins', 'extractorDeltaPp', 'eventsAudited', 'rolloutsAudited',
  'rewardLeakRuns', 'rewardLeakTotal',
] as const;
export type LheReportedKey = (typeof LHE_REPORTED_KEYS)[number];

export const LHE_EXPECTED_SUITES = 6;
export const LHE_EXPECTED_COMPARISON_ROWS = 13;
export const LHE_EXPECTED_MAIN_ROWS = 30;
export const LHE_EXPECTED_DETAIL_ROWS = 30;
export const LHE_EXPECTED_LESSON_ROWS = 7;
export const LHE_EXPECTED_MARATHON_ROWS = 6;
export const LHE_EXPECTED_SEED_CASES = 3;
export const LHE_EXPECTED_SEED_ARMS = 4;
export const LHE_EXPECTED_SEED_VALUES = 3;
export const LHE_EXPECTED_EXTRACTOR_SEEDS = 3;
export const LHE_EXPECTED_REPLAY_EPISODES = 12;
export const LHE_EXPECTED_REPLAY_POLICIES = 6;

// ---------------------------------------------------------------- thresholds

const LHE_THRESHOLD_KINDS = {
  benchmark: 'string',
  paperId: 'string',
  expectedSuites: 'positiveInt',
  expectedCrossTaskSuites: 'positiveInt',
  expectedCrossAttemptSuites: 'positiveInt',
  expectedTasksTotal: 'positiveInt',
  expectedTasksCore: 'positiveInt',
  expectedInterruptions: 'positiveInt',
  expectedCrossTaskTasks: 'positiveInt',
  expectedCrossAttemptTasks: 'positiveInt',
  expectedStreamMinM: 'positiveInt',
  expectedStreamMaxM: 'positiveInt',
  expectedSeeds: 'positiveInt',
  expectedMaxAttempts: 'positiveInt',
  expectedCompactionPct: 'positiveInt',
  expectedTopKNotes: 'positiveInt',
  expectedMainModels: 'positiveInt',
  expectedMarathonModels: 'positiveInt',
  expectedModelsTotal: 'positiveInt',
  expectedPrimaryArms: 'positiveInt',
  expectedDabStepTasks: 'positiveInt',
  expectedPolicyDeskTasks: 'positiveInt',
  expectedPolicyDeskCore: 'positiveInt',
  expectedPolicyDeskInterruptions: 'positiveInt',
  expectedApiArchTasks: 'positiveInt',
  expectedApiArchCore: 'positiveInt',
  expectedApiArchInterruptions: 'positiveInt',
  expectedSbvHardTasks: 'positiveInt',
  expectedEdgeBenchTasks: 'positiveInt',
  expectedEdgeBenchSourceTasks: 'positiveInt',
  expectedSweMarathonTasks: 'positiveInt',
  expectedSweMarathonSourceTasks: 'positiveInt',
  expectedComparisonRows: 'positiveInt',
  expectedPriorAgentic: 'positiveInt',
  expectedPriorOnline: 'positiveInt',
  expectedPriorCrossTask: 'positiveInt',
  expectedPriorCrossAttempt: 'nonNegativeInt',
  expectedPriorMaxTokenScaleK: 'positiveInt',
  expectedDejaVuMinTokenScaleK: 'positiveInt',
  expectedDejaVuMaxTokenScaleK: 'positiveInt',
  expectedDejaVuFlags: 'positiveInt',
  expectedPriorSpecifiedTokenScales: 'positiveInt',
  expectedMainRows: 'positiveInt',
  expectedDetailRowsPerSuite: 'positiveInt',
  expectedDetailSuites: 'positiveInt',
  maxMainDetailResidual: 'positiveNumber',
  expectedMaxMemoryStd: 'percent',
  expectedMaxControlStd: 'percent',
  maxControlStdPp: 'positiveInt',
  minStdRatio: 'positiveInt',
  minMemoryStdCellsOverTen: 'positiveInt',
  expectedCells: 'positiveInt',
  expectedIclAvgDelta: 'percent',
  expectedFileAvgDelta: 'percent',
  expectedMem0AvgDelta: 'percent',
  maxAvgDeltaPp: 'positiveNumber',
  expectedIclWins: 'positiveInt',
  expectedFileWins: 'positiveInt',
  expectedMem0Wins: 'positiveInt',
  maxArmWins: 'positiveInt',
  expectedIclInputRatio: 'percent',
  expectedFileInputRatio: 'percent',
  expectedMem0InputRatio: 'percent',
  expectedIclOutputRatio: 'percent',
  expectedFileOutputRatio: 'percent',
  expectedMem0OutputRatio: 'percent',
  minIclInputRatio: 'positiveNumber',
  maxFileInputRatio: 'positiveNumber',
  maxMem0InputRatio: 'positiveNumber',
  expectedFileHarm: 'positiveInt',
  expectedMem0Harm: 'positiveInt',
  expectedIclHarm: 'positiveInt',
  minEfficiencyHarm: 'positiveInt',
  expectedFileEff: 'positiveInt',
  expectedMem0Eff: 'positiveInt',
  expectedIclEff: 'positiveInt',
  expectedIclMinDelta: 'number',
  expectedIclMaxDelta: 'percent',
  expectedFileMinDelta: 'number',
  expectedFileMaxDelta: 'percent',
  expectedMem0MinDelta: 'number',
  expectedMem0MaxDelta: 'percent',
  maxDeltaSpreadResidual: 'positiveNumber',
  expectedDabControlPass: 'percent',
  expectedDabIclPass: 'percent',
  expectedDabIclDelta: 'number',
  expectedPolControlPass: 'percent',
  expectedPolIclPass: 'percent',
  expectedPolIclDelta: 'percent',
  expectedApiControlPass: 'percent',
  expectedApiIclPass: 'percent',
  expectedApiIclDelta: 'percent',
  expectedIclInputRatioDab: 'percent',
  expectedIclInputRatioPol: 'percent',
  expectedIclInputRatioApi: 'percent',
  minIclSuiteRatio: 'positiveNumber',
  expectedDabFilePass: 'percent',
  expectedDabFileDelta: 'percent',
  expectedPolFilePass: 'percent',
  expectedPolFileDelta: 'percent',
  expectedApiFilePass: 'percent',
  expectedApiFileDrop: 'percent',
  expectedFileInputRatioDab: 'percent',
  expectedFileInputRatioPol: 'percent',
  expectedFileInputRatioApi: 'percent',
  maxApiFilePass: 'positiveInt',
  expectedLessonRows: 'positiveInt',
  expectedFileControlMean: 'percent',
  expectedMem0ControlMean: 'percent',
  expectedMem0FileMean: 'number',
  expectedFileControlPosModels: 'positiveInt',
  expectedMem0ControlPosModels: 'positiveInt',
  expectedMem0FilePosModels: 'positiveInt',
  expectedFileControlSeeds: 'positiveInt',
  expectedMem0ControlSeeds: 'positiveInt',
  expectedMem0FileSeeds: 'positiveInt',
  maxLessonGapResidual: 'positiveNumber',
  expectedFileOracleAvg: 'percent',
  expectedFileBinaryAvg: 'percent',
  expectedIclOracleAvg: 'percent',
  expectedIclBinaryAvg: 'percent',
  expectedBonAvg: 'percent',
  minOracleGainPp: 'positiveNumber',
  expectedOraclePositiveCells: 'positiveInt',
  expectedFileOracleBinaryGain: 'percent',
  expectedIclOracleBinaryGain: 'percent',
  expectedFileBinaryBonWins: 'positiveInt',
  expectedFileBinaryBonTies: 'positiveInt',
  expectedFileBinaryBonAvg: 'number',
  expectedFileOracleBonWins: 'positiveInt',
  expectedFileOracleBonTies: 'positiveInt',
  expectedFileOracleBonAvg: 'percent',
  expectedFileOracleTokensLower: 'positiveInt',
  expectedFileBinaryTokensLower: 'positiveInt',
  expectedIclOracleBonWins: 'positiveInt',
  maxMarathonResidual: 'positiveNumber',
  expectedSeedCases: 'positiveInt',
  expectedSeedCaseArms: 'positiveInt',
  expectedSeedsPerCase: 'positiveInt',
  expectedFeesFileRange: 'positiveInt',
  expectedFeesMem0Range: 'positiveInt',
  expectedFeesIclRange: 'nonNegativeInt',
  expectedFeesControlRange: 'positiveInt',
  expectedFeeIdsFileRange: 'positiveInt',
  expectedFeeIdsMem0Range: 'positiveInt',
  expectedFeeIdsIclRange: 'nonNegativeInt',
  expectedFeeIdsControlRange: 'positiveInt',
  expectedRebateFileRange: 'positiveInt',
  expectedRebateMem0Range: 'positiveInt',
  expectedRebateIclRange: 'nonNegativeInt',
  expectedRebateControlRange: 'positiveInt',
  expectedMaxFileRange: 'positiveInt',
  expectedMaxMem0Range: 'positiveInt',
  expectedMaxControlRange: 'positiveInt',
  expectedIclZeroRangeCases: 'nonNegativeInt',
  expectedMemoryPositiveRangeCases: 'positiveInt',
  expectedFileRangeMean: 'percent',
  expectedMem0RangeMean: 'percent',
  expectedControlRangeMean: 'percent',
  expectedExtractorSeeds: 'positiveInt',
  expectedLunaPrinted: 'percent',
  expectedSolPrinted: 'percent',
  expectedDeltaPrinted: 'number',
  expectedLunaComputed: 'percent',
  expectedSolComputed: 'percent',
  expectedDeltaComputed: 'number',
  expectedDelta42: 'percent',
  expectedDelta43: 'number',
  expectedDelta44: 'number',
  expectedLunaSpread: 'percent',
  expectedSolSpread: 'percent',
  maxExtractorResidual: 'positiveNumber',
  minSpreadDeltaGap: 'positiveInt',
  expectedEventsAuditedMin: 'positiveInt',
  expectedCompactionsMin: 'positiveInt',
  expectedHelpfulProgressPctMin: 'positiveInt',
  expectedRolloutsAudited: 'positiveInt',
  expectedControlProbePct: 'positiveInt',
  expectedRewardLeakRuns: 'positiveInt',
  expectedRewardLeakTotal: 'positiveInt',
  expectedRewardLeakPct: 'percent',
  expectedRuleReadTasks: 'positiveInt',
  expectedRuleReadTotal: 'positiveInt',
  expectedRuleReadPct: 'percent',
  expectedSurveyUsers: 'positiveInt',
  expectCompactionDecline: 'boolean',
  expectedControlInputK: 'positiveNumber',
  expectedIclInputK: 'positiveNumber',
  expectedFileInputK: 'positiveNumber',
  expectedMem0InputK: 'positiveNumber',
  expectedControlOutputK: 'percent',
  expectedIclOutputK: 'percent',
  expectedFileOutputK: 'percent',
  expectedMem0OutputK: 'percent',
  maxCostResidual: 'positiveNumber',
  expectedReplayEpisodes: 'positiveInt',
  expectedReplayPolicies: 'positiveInt',
  expectedReplayLessons: 'positiveInt',
  expectedReplayStale: 'positiveInt',
  expectedReplayShift: 'positiveInt',
  expectedReplayException: 'positiveInt',
  expectedReplayDetail: 'positiveInt',
  expectedReplayControlErrors: 'positiveInt',
  expectedReplayIclErrors: 'positiveInt',
  expectedReplayFileErrors: 'positiveInt',
  expectedReplayMem0Errors: 'positiveInt',
  expectedReplayNativeErrors: 'positiveInt',
  expectedReplayScopedErrors: 'nonNegativeInt',
  minReplayAblation: 'positiveInt',
  maxReplayAblation: 'positiveInt',
  expectedReplaySignatures: 'positiveInt',
  expectedMainArms: 'positiveInt',
  expectedDetailArms: 'positiveInt',
} as const;

export type LheThresholdKind = (typeof LHE_THRESHOLD_KINDS)[keyof typeof LHE_THRESHOLD_KINDS];
export type LheThresholds = {
  readonly [K in keyof typeof LHE_THRESHOLD_KINDS]:
    (typeof LHE_THRESHOLD_KINDS)[K] extends 'string' ? string
      : (typeof LHE_THRESHOLD_KINDS)[K] extends 'boolean' ? boolean
        : number;
};

// ---------------------------------------------------------------- input types

export type LheSourceInput = { readonly path: string; readonly sha256: string };

export type LhePaperInput = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly venue: string;
};

export type LheReferenceInput = {
  readonly paper: LhePaperInput;
  readonly note: string;
  readonly headline: string;
  readonly ledger: LheSourceInput;
  readonly reported: { readonly [K in LheReportedKey]: number };
};

export type LheSuiteInput = {
  readonly id: LheSuiteId;
  readonly kind: string;
  readonly tasks: number;
  readonly coreTasks: number;
  readonly interruptions: number;
  readonly sourceTasks: number;
};

export type LheComparisonRowInput = {
  readonly id: LheComparisonId;
  readonly agentic: boolean;
  readonly onlineMemory: boolean;
  readonly crossTask: boolean;
  readonly crossAttempt: boolean;
  readonly minTokenScaleK: number;
  readonly maxTokenScaleK: number;
};

export type LheDatasetInput = {
  readonly suites: readonly LheSuiteInput[];
  readonly streamMinM: number;
  readonly streamMaxM: number;
  readonly seeds: number;
  readonly maxAttempts: number;
  readonly compactionPct: number;
  readonly topKNotes: number;
  readonly mainModels: number;
  readonly marathonModels: number;
  readonly modelsTotal: number;
  readonly comparison: readonly LheComparisonRowInput[];
};

export type LheMainCellInput = {
  readonly pass: number;
  readonly passStd: number;
  readonly inK: number;
  readonly inStd: number;
  readonly outK: number;
  readonly outStd: number;
};

export type LheMainRowInput = {
  readonly model: LhePrimaryModelId;
  readonly arm: LheMainArmId;
  readonly dabStep: LheMainCellInput;
  readonly policyDesk: LheMainCellInput;
  readonly apiArch: LheMainCellInput;
};

export type LheDetailRowInput = {
  readonly model: LhePrimaryModelId;
  readonly arm: LheMainArmId;
  readonly pass: number;
  readonly passStd: number;
  readonly reward: number;
  readonly rewardStd: number;
  readonly turns: number;
  readonly turnsStd: number;
  readonly inK: number;
  readonly inStd: number;
  readonly outK: number;
  readonly outStd: number;
};

export type LheDetailInput = {
  readonly dabStep: readonly LheDetailRowInput[];
  readonly policyDesk: readonly LheDetailRowInput[];
  readonly apiArch: readonly LheDetailRowInput[];
};

export type LheLessonGapRowInput = {
  readonly model: LhePrimaryModelId;
  readonly fileControl: number;
  readonly fileControlSeeds: number;
  readonly mem0Control: number;
  readonly mem0ControlSeeds: number;
  readonly mem0File: number;
  readonly mem0FileSeeds: number;
};

export type LheMarathonSideInput = { readonly tokensM: number; readonly passPct: number };

export type LheMarathonRowInput = {
  readonly model: LheMarathonModelId;
  readonly fileOracle: LheMarathonSideInput;
  readonly fileBinary: LheMarathonSideInput;
  readonly iclOracle: LheMarathonSideInput;
  readonly iclBinary: LheMarathonSideInput;
  readonly bestOfN: LheMarathonSideInput;
};

export type LheSeedCaseArmInput = { readonly id: LheSeedCaseArmId; readonly seeds: readonly number[] };

export type LheSeedCaseInput = {
  readonly id: LheSeedCaseId;
  readonly tasks: number;
  readonly arms: readonly LheSeedCaseArmInput[];
};

export type LheExtractorSeedInput = {
  readonly seed: number;
  readonly luna: number;
  readonly sol: number;
  readonly deltaPrinted: number;
};

export type LheExtractorInput = {
  readonly seeds: readonly LheExtractorSeedInput[];
  readonly mean: { readonly luna: number; readonly sol: number; readonly delta: number };
};

export type LheFindingsInput = {
  readonly eventsAudited: number;
  readonly compactionsMin: number;
  readonly helpfulProgressPct: number;
  readonly rolloutsAudited: number;
  readonly controlProbePct: number;
  readonly rewardLeakRuns: number;
  readonly rewardLeakTotal: number;
  readonly ruleReadTasks: number;
  readonly ruleReadTotal: number;
  readonly surveyUsers: number;
  readonly compactionDeclineObserved: boolean;
  readonly surveyTopFailure: string;
};

export type LheReplayEpisodeInput = {
  readonly id: LheReplayEpisodeId;
  readonly needsLesson: boolean;
  readonly staleNote: boolean;
  readonly policyShift: boolean;
  readonly exceptionApplies: boolean;
  readonly detailedFeedback: boolean;
};

export type LheReplayInput = {
  readonly episodes: readonly LheReplayEpisodeInput[];
  readonly policies: readonly LheReplayPolicyId[];
};

export type LheInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: LheSourceInput;
  readonly reference: LheReferenceInput;
  readonly thresholds: LheThresholds;
  readonly dataset: LheDatasetInput;
  readonly main: readonly LheMainRowInput[];
  readonly detail: LheDetailInput;
  readonly lessonGaps: readonly LheLessonGapRowInput[];
  readonly marathon: readonly LheMarathonRowInput[];
  readonly seedCases: readonly LheSeedCaseInput[];
  readonly extractor: LheExtractorInput;
  readonly findings: LheFindingsInput;
  readonly replay: LheReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types

export type LheDatasetReading = {
  readonly suites: number;
  readonly crossTaskSuites: number;
  readonly crossAttemptSuites: number;
  readonly tasksTotal: number;
  readonly tasksCore: number;
  readonly interruptions: number;
  readonly crossTaskTasks: number;
  readonly crossAttemptTasks: number;
  readonly streamMinM: number;
  readonly streamMaxM: number;
  readonly seeds: number;
  readonly maxAttempts: number;
  readonly compactionPct: number;
  readonly topKNotes: number;
  readonly mainModels: number;
  readonly marathonModels: number;
  readonly modelsTotal: number;
  readonly dabStepTasks: number;
  readonly policyDeskTasks: number;
  readonly policyDeskCore: number;
  readonly policyDeskInterruptions: number;
  readonly apiArchTasks: number;
  readonly apiArchCore: number;
  readonly apiArchInterruptions: number;
  readonly sbvHardTasks: number;
  readonly edgeBenchTasks: number;
  readonly edgeBenchSourceTasks: number;
  readonly sweMarathonTasks: number;
  readonly sweMarathonSourceTasks: number;
  readonly comparisonRows: number;
  readonly priorRows: number;
  readonly priorAgentic: number;
  readonly priorOnline: number;
  readonly priorCrossTask: number;
  readonly priorCrossAttempt: number;
  readonly priorSpecifiedScales: number;
  readonly priorMaxTokenScaleK: number;
  readonly dejavuMinTokenScaleK: number;
  readonly dejavuMaxTokenScaleK: number;
  readonly dejavuFlags: number;
};

export type LheMainReading = {
  readonly mainRows: number;
  readonly detailRowsPerSuite: number;
  readonly detailSuites: number;
  readonly mainModels: number;
  readonly mainArms: number;
  readonly detailModels: number;
  readonly detailArms: number;
  readonly maxResidual: number;
};

export type LheVarianceReading = {
  readonly memoryCells: number;
  readonly controlCells: number;
  readonly maxMemoryStd: number;
  readonly maxControlStd: number;
  readonly stdRatio: number;
  readonly memoryCellsOverTen: number;
  readonly controlCellsAtFive: number;
};

export type LheEfficiencyReading = {
  readonly cells: number;
  readonly iclAvgDelta: number;
  readonly fileAvgDelta: number;
  readonly mem0AvgDelta: number;
  readonly iclWins: number;
  readonly fileWins: number;
  readonly mem0Wins: number;
  readonly iclInputRatio: number;
  readonly fileInputRatio: number;
  readonly mem0InputRatio: number;
  readonly iclOutputRatio: number;
  readonly fileOutputRatio: number;
  readonly mem0OutputRatio: number;
  readonly iclEff: number;
  readonly fileEff: number;
  readonly mem0Eff: number;
  readonly iclHarm: number;
  readonly fileHarm: number;
  readonly mem0Harm: number;
  readonly iclMinDelta: number;
  readonly iclMaxDelta: number;
  readonly fileMinDelta: number;
  readonly fileMaxDelta: number;
  readonly mem0MinDelta: number;
  readonly mem0MaxDelta: number;
};

export type LheIclReading = {
  readonly dabControl: number;
  readonly dabIcl: number;
  readonly dabDelta: number;
  readonly polControl: number;
  readonly polIcl: number;
  readonly polDelta: number;
  readonly apiControl: number;
  readonly apiIcl: number;
  readonly apiDelta: number;
  readonly ratioDab: number;
  readonly ratioPol: number;
  readonly ratioApi: number;
  readonly avgDelta: number;
  readonly maxResidual: number;
};

export type LheFileReading = {
  readonly dabFile: number;
  readonly dabDelta: number;
  readonly polFile: number;
  readonly polDelta: number;
  readonly apiFile: number;
  readonly apiDrop: number;
  readonly ratioDab: number;
  readonly ratioPol: number;
  readonly ratioApi: number;
  readonly harm: number;
  readonly eff: number;
  readonly maxResidual: number;
};

export type LheLessonGapReading = {
  readonly rows: number;
  readonly fileControlMean: number;
  readonly mem0ControlMean: number;
  readonly mem0FileMean: number;
  readonly fileControlPosModels: number;
  readonly mem0ControlPosModels: number;
  readonly mem0FilePosModels: number;
  readonly fileControlSeeds: number;
  readonly mem0ControlSeeds: number;
  readonly mem0FileSeeds: number;
  readonly maxResidual: number;
};

export type LheMarathonReading = {
  readonly models: number;
  readonly fileOracleAvg: number;
  readonly fileBinaryAvg: number;
  readonly iclOracleAvg: number;
  readonly iclBinaryAvg: number;
  readonly bonAvg: number;
  readonly fileOracleBinaryGain: number;
  readonly iclOracleBinaryGain: number;
  readonly minOracleGain: number;
  readonly oraclePositiveCells: number;
  readonly fileBinaryBonWins: number;
  readonly fileBinaryBonTies: number;
  readonly fileBinaryBonAvg: number;
  readonly fileOracleBonWins: number;
  readonly fileOracleBonTies: number;
  readonly fileOracleBonAvg: number;
  readonly fileOracleTokensLower: number;
  readonly fileBinaryTokensLower: number;
  readonly iclOracleBonWins: number;
  readonly maxResidual: number;
};

export type LheSeedCaseReading = {
  readonly cases: number;
  readonly armsPerCase: number;
  readonly seedsPerCase: number;
  readonly feesFileRange: number;
  readonly feesMem0Range: number;
  readonly feesIclRange: number;
  readonly feesControlRange: number;
  readonly feeIdsFileRange: number;
  readonly feeIdsMem0Range: number;
  readonly feeIdsIclRange: number;
  readonly feeIdsControlRange: number;
  readonly rebateFileRange: number;
  readonly rebateMem0Range: number;
  readonly rebateIclRange: number;
  readonly rebateControlRange: number;
  readonly maxFileRange: number;
  readonly maxMem0Range: number;
  readonly maxIclRange: number;
  readonly maxControlRange: number;
  readonly fileRangeMean: number;
  readonly mem0RangeMean: number;
  readonly controlRangeMean: number;
  readonly iclZeroRangeCases: number;
  readonly memoryPositiveRangeCases: number;
};

export type LheExtractorReading = {
  readonly seeds: number;
  readonly lunaComputed: number;
  readonly solComputed: number;
  readonly deltaComputed: number;
  readonly lunaPrinted: number;
  readonly solPrinted: number;
  readonly deltaPrinted: number;
  readonly delta42: number;
  readonly delta43: number;
  readonly delta44: number;
  readonly lunaSpread: number;
  readonly solSpread: number;
  readonly maxResidual: number;
};

export type LheAuditReading = {
  readonly eventsAudited: number;
  readonly compactionsMin: number;
  readonly helpfulProgressPct: number;
  readonly rolloutsAudited: number;
  readonly controlProbePct: number;
  readonly rewardLeakRuns: number;
  readonly rewardLeakTotal: number;
  readonly rewardLeakPct: number;
  readonly ruleReadTasks: number;
  readonly ruleReadTotal: number;
  readonly ruleReadPct: number;
  readonly surveyUsers: number;
  readonly compactionDeclineObserved: boolean;
  readonly surveyTopFailure: string;
};

export type LheCostReading = {
  readonly controlInputK: number;
  readonly iclInputK: number;
  readonly fileInputK: number;
  readonly mem0InputK: number;
  readonly controlOutputK: number;
  readonly iclOutputK: number;
  readonly fileOutputK: number;
  readonly mem0OutputK: number;
  readonly iclInputRatio: number;
  readonly fileInputRatio: number;
  readonly mem0InputRatio: number;
  readonly iclOutputRatio: number;
  readonly fileOutputRatio: number;
  readonly mem0OutputRatio: number;
  readonly maxResidual: number;
};

export type LheReplayReading = {
  readonly episodes: number;
  readonly policies: number;
  readonly errors: { readonly [K in LheReplayPolicyId]: number };
  readonly signatures: { readonly [K in LheReplayPolicyId]: string };
  readonly ablationMin: number;
  readonly ablationMax: number;
  readonly fullErrors: number;
  readonly uniqueSignatures: number;
  readonly needsLessonCount: number;
  readonly staleCount: number;
  readonly shiftCount: number;
  readonly exceptionCount: number;
  readonly detailCount: number;
  readonly controlMatchesLessons: boolean;
  readonly mem0MatchesStale: boolean;
  readonly iclMatchesStaleAndShift: boolean;
  readonly fileCoversShiftOrException: boolean;
  readonly nativeMatchesStaleShiftNoDetail: boolean;
  readonly scopedClean: boolean;
};

export type LheReading = {
  readonly dataset: LheDatasetReading;
  readonly main: LheMainReading;
  readonly variance: LheVarianceReading;
  readonly efficiency: LheEfficiencyReading;
  readonly icl: LheIclReading;
  readonly fileStore: LheFileReading;
  readonly lessonGaps: LheLessonGapReading;
  readonly marathon: LheMarathonReading;
  readonly seedCases: LheSeedCaseReading;
  readonly extractor: LheExtractorReading;
  readonly audit: LheAuditReading;
  readonly cost: LheCostReading;
  readonly replay: LheReplayReading;
};

export type LheCore = {
  readonly datasetCompositionReconciles: boolean;
  readonly benchmarkComparisonReconciles: boolean;
  readonly mainTableRoundsDetail: boolean;
  readonly seedVarianceExplodes: boolean;
  readonly memoryEfficiencyNotSuccess: boolean;
  readonly efficiencyHarmCounted: boolean;
  readonly iclTokensInflate: boolean;
  readonly fileStoreApiCollapse: boolean;
  readonly lessonGapTableReconciles: boolean;
  readonly lessonGapHeterogeneous: boolean;
  readonly marathonFeedbackDetailMatters: boolean;
  readonly marathonRetentionNotRetry: boolean;
  readonly seedCaseVarianceReconciles: boolean;
  readonly seedCaseStaleAndSpecific: boolean;
  readonly extractorCapabilityMinor: boolean;
  readonly auditConstantsHold: boolean;
  readonly compactionNoDecline: boolean;
  readonly costProfileQuantified: boolean;
  readonly replayControlMissesLessons: boolean;
  readonly replayMemoryPoliciesFailOnStale: boolean;
  readonly replayReuseBlindFailsExceptions: boolean;
  readonly replayScopedAndDetailedClean: boolean;
};

export type LheVerdict = LheCore & { readonly replicationVerified: boolean };

export type LheDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type LheRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: LheSourceInput;
  readonly reading: LheReading;
  readonly verdict: LheVerdict;
  readonly reference: LheReferenceInput;
  readonly dimensions: readonly LheDimension[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

// ---------------------------------------------------------------- validators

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

function sha256Hex(value: unknown, label: string): string {
  const text = nonEmpty(value, label);
  if (!/^[0-9a-f]{64}$/.test(text)) {
    throw new RangeError(`${label} must be a 64-character lowercase hex digest`);
  }
  return text;
}

function checkThreshold(kind: LheThresholdKind, value: unknown, label: string): void {
  if (kind === 'string') {
    nonEmpty(value, label);
    return;
  }
  if (kind === 'boolean') {
    booleanField(value, label);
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

function validateThresholds(value: unknown): asserts value is LheThresholds {
  const raw = requireObject(value, 'thresholds');
  for (const [key, kind] of Object.entries(LHE_THRESHOLD_KINDS)) {
    if (!(key in raw)) throw new RangeError(`thresholds is missing key ${key}`);
    checkThreshold(kind, raw[key], `thresholds.${key}`);
  }
  for (const key of Object.keys(raw)) {
    if (!(key in LHE_THRESHOLD_KINDS)) throw new RangeError(`thresholds has unknown key ${key}`);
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
  for (const key of LHE_REPORTED_KEYS) {
    if (!(key in reported)) throw new RangeError(`reference.reported is missing key ${key}`);
    finiteNumber(reported[key], `reference.reported.${key}`);
  }
  for (const key of Object.keys(reported)) {
    if (!(LHE_REPORTED_KEYS as readonly string[]).includes(key)) {
      throw new RangeError(`reference.reported has unknown key ${key}`);
    }
  }
}

function validateSuiteRow(row: Record<string, unknown>, label: string): void {
  enumField(row['id'], `${label}.id`, LHE_SUITE_IDS);
  enumField(row['kind'], `${label}.kind`, ['crossTask', 'crossAttempt']);
  positiveInt(row['tasks'], `${label}.tasks`);
  positiveInt(row['coreTasks'], `${label}.coreTasks`);
  nonNegativeInt(row['interruptions'], `${label}.interruptions`);
  nonNegativeInt(row['sourceTasks'], `${label}.sourceTasks`);
}

function validateComparisonRow(row: Record<string, unknown>, label: string): void {
  booleanField(row['agentic'], `${label}.agentic`);
  booleanField(row['onlineMemory'], `${label}.onlineMemory`);
  booleanField(row['crossTask'], `${label}.crossTask`);
  booleanField(row['crossAttempt'], `${label}.crossAttempt`);
  nonNegative(row['minTokenScaleK'], `${label}.minTokenScaleK`);
  nonNegative(row['maxTokenScaleK'], `${label}.maxTokenScaleK`);
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  const suites = dataset['suites'];
  if (!Array.isArray(suites) || suites.length !== LHE_EXPECTED_SUITES) {
    throw new RangeError(`dataset.suites must have ${LHE_EXPECTED_SUITES} rows`);
  }
  const seen = new Set<string>();
  for (const raw of suites) {
    const row = requireObject(raw, 'dataset.suites row');
    validateSuiteRow(row, 'dataset.suites row');
    const id = row['id'] as string;
    if (seen.has(id)) throw new RangeError(`dataset.suites has duplicate id ${id}`);
    seen.add(id);
  }
  positiveNumber(dataset['streamMinM'], 'dataset.streamMinM');
  positiveNumber(dataset['streamMaxM'], 'dataset.streamMaxM');
  positiveInt(dataset['seeds'], 'dataset.seeds');
  positiveInt(dataset['maxAttempts'], 'dataset.maxAttempts');
  percent(dataset['compactionPct'], 'dataset.compactionPct');
  positiveInt(dataset['topKNotes'], 'dataset.topKNotes');
  positiveInt(dataset['mainModels'], 'dataset.mainModels');
  positiveInt(dataset['marathonModels'], 'dataset.marathonModels');
  positiveInt(dataset['modelsTotal'], 'dataset.modelsTotal');
  const comparison = dataset['comparison'];
  if (!Array.isArray(comparison) || comparison.length !== LHE_EXPECTED_COMPARISON_ROWS) {
    throw new RangeError(`dataset.comparison must have ${LHE_EXPECTED_COMPARISON_ROWS} rows`);
  }
  exactIds(comparison.map((row) => requireObject(row, 'dataset.comparison row')['id']), 'dataset.comparison', LHE_COMPARISON_IDS);
  for (const raw of comparison) {
    validateComparisonRow(requireObject(raw, 'dataset.comparison row'), 'dataset.comparison row');
  }
  for (const key of Object.keys(dataset)) {
    if (!['suites', 'streamMinM', 'streamMaxM', 'seeds', 'maxAttempts', 'compactionPct', 'topKNotes',
      'mainModels', 'marathonModels', 'modelsTotal', 'comparison'].includes(key)) {
      throw new RangeError(`dataset has unknown key ${key}`);
    }
  }
}

function validateMainCell(value: unknown, label: string): void {
  const cell = requireObject(value, label);
  percent(cell['pass'], `${label}.pass`);
  percent(cell['passStd'], `${label}.passStd`);
  positiveNumber(cell['inK'], `${label}.inK`);
  nonNegative(cell['inStd'], `${label}.inStd`);
  nonNegative(cell['outK'], `${label}.outK`);
  nonNegative(cell['outStd'], `${label}.outStd`);
}

function validateMainRows(value: unknown): void {
  if (!Array.isArray(value) || value.length !== LHE_EXPECTED_MAIN_ROWS) {
    throw new RangeError(`main must have ${LHE_EXPECTED_MAIN_ROWS} rows`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, 'main row');
    const model = enumField(row['model'], 'main.model', LHE_PRIMARY_MODEL_IDS);
    const arm = enumField(row['arm'], 'main.arm', LHE_MAIN_ARM_IDS);
    const key = `${model}:${arm}`;
    if (seen.has(key)) throw new RangeError(`main has duplicate row ${key}`);
    seen.add(key);
    for (const suite of LHE_DETAIL_SUITE_IDS) {
      validateMainCell(row[suite], `main.${key}.${suite}`);
    }
  }
}

function validateDetailRow(row: Record<string, unknown>, label: string): void {
  percent(row['pass'], `${label}.pass`);
  percent(row['passStd'], `${label}.passStd`);
  percent(row['reward'], `${label}.reward`);
  nonNegative(row['rewardStd'], `${label}.rewardStd`);
  positiveNumber(row['turns'], `${label}.turns`);
  nonNegative(row['turnsStd'], `${label}.turnsStd`);
  positiveNumber(row['inK'], `${label}.inK`);
  nonNegative(row['inStd'], `${label}.inStd`);
  nonNegative(row['outK'], `${label}.outK`);
  nonNegative(row['outStd'], `${label}.outStd`);
}

function validateDetailSuite(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.length !== LHE_EXPECTED_DETAIL_ROWS) {
    throw new RangeError(`${label} must have ${LHE_EXPECTED_DETAIL_ROWS} rows`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, `${label} row`);
    const model = enumField(row['model'], `${label}.model`, LHE_PRIMARY_MODEL_IDS);
    const arm = enumField(row['arm'], `${label}.arm`, LHE_MAIN_ARM_IDS);
    const key = `${model}:${arm}`;
    if (seen.has(key)) throw new RangeError(`${label} has duplicate row ${key}`);
    seen.add(key);
    validateDetailRow(row, `${label}.${key}`);
  }
}

function validateDetail(value: unknown): void {
  const detail = requireObject(value, 'detail');
  for (const suite of LHE_DETAIL_SUITE_IDS) {
    validateDetailSuite(detail[suite], `detail.${suite}`);
  }
  for (const key of Object.keys(detail)) {
    if (!(LHE_DETAIL_SUITE_IDS as readonly string[]).includes(key)) {
      throw new RangeError(`detail has unknown key ${key}`);
    }
  }
}

function validateLessonGaps(value: unknown): void {
  if (!Array.isArray(value) || value.length !== LHE_EXPECTED_LESSON_ROWS) {
    throw new RangeError(`lessonGaps must have ${LHE_EXPECTED_LESSON_ROWS} rows`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, 'lessonGaps row');
    const model = enumField(row['model'], 'lessonGaps.model', LHE_PRIMARY_MODEL_IDS);
    if (seen.has(model)) throw new RangeError(`lessonGaps has duplicate model ${model}`);
    seen.add(model);
    finiteNumber(row['fileControl'], `lessonGaps.${model}.fileControl`);
    nonNegativeInt(row['fileControlSeeds'], `lessonGaps.${model}.fileControlSeeds`);
    finiteNumber(row['mem0Control'], `lessonGaps.${model}.mem0Control`);
    nonNegativeInt(row['mem0ControlSeeds'], `lessonGaps.${model}.mem0ControlSeeds`);
    finiteNumber(row['mem0File'], `lessonGaps.${model}.mem0File`);
    nonNegativeInt(row['mem0FileSeeds'], `lessonGaps.${model}.mem0FileSeeds`);
  }
}

function validateMarathonSide(value: unknown, label: string): void {
  const side = requireObject(value, label);
  positiveNumber(side['tokensM'], `${label}.tokensM`);
  percent(side['passPct'], `${label}.passPct`);
}

function validateMarathon(value: unknown): void {
  if (!Array.isArray(value) || value.length !== LHE_EXPECTED_MARATHON_ROWS) {
    throw new RangeError(`marathon must have ${LHE_EXPECTED_MARATHON_ROWS} rows`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, 'marathon row');
    const model = enumField(row['model'], 'marathon.model', LHE_MARATHON_MODEL_IDS);
    if (seen.has(model)) throw new RangeError(`marathon has duplicate model ${model}`);
    seen.add(model);
    for (const arm of LHE_MARATHON_ARM_KEYS) {
      validateMarathonSide(row[arm], `marathon.${model}.${arm}`);
    }
  }
}

function validateSeedCases(value: unknown): void {
  if (!Array.isArray(value) || value.length !== LHE_EXPECTED_SEED_CASES) {
    throw new RangeError(`seedCases must have ${LHE_EXPECTED_SEED_CASES} rows`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, 'seedCases row');
    const id = enumField(row['id'], 'seedCases.id', LHE_SEED_CASE_IDS);
    if (seen.has(id)) throw new RangeError(`seedCases has duplicate id ${id}`);
    seen.add(id);
    positiveInt(row['tasks'], `seedCases.${id}.tasks`);
    const arms = row['arms'];
    if (!Array.isArray(arms) || arms.length !== LHE_EXPECTED_SEED_ARMS) {
      throw new RangeError(`seedCases.${id}.arms must have ${LHE_EXPECTED_SEED_ARMS} rows`);
    }
    const armSeen = new Set<string>();
    for (const rawArm of arms) {
      const arm = requireObject(rawArm, `seedCases.${id}.arm`);
      const armId = enumField(arm['id'], `seedCases.${id}.arm.id`, LHE_SEED_CASE_ARM_IDS);
      if (armSeen.has(armId)) throw new RangeError(`seedCases.${id} has duplicate arm ${armId}`);
      armSeen.add(armId);
      const seeds = arm['seeds'];
      if (!Array.isArray(seeds) || seeds.length !== LHE_EXPECTED_SEED_VALUES) {
        throw new RangeError(`seedCases.${id}.${armId}.seeds must have ${LHE_EXPECTED_SEED_VALUES} values`);
      }
      for (const seed of seeds) percent(seed, `seedCases.${id}.${armId}.seeds item`);
    }
  }
}

function validateExtractor(value: unknown): void {
  const extractor = requireObject(value, 'extractor');
  const seeds = extractor['seeds'];
  if (!Array.isArray(seeds) || seeds.length !== LHE_EXPECTED_EXTRACTOR_SEEDS) {
    throw new RangeError(`extractor.seeds must have ${LHE_EXPECTED_EXTRACTOR_SEEDS} rows`);
  }
  for (const raw of seeds) {
    const row = requireObject(raw, 'extractor.seeds row');
    positiveInt(row['seed'], 'extractor.seeds.seed');
    percent(row['luna'], 'extractor.seeds.luna');
    percent(row['sol'], 'extractor.seeds.sol');
    finiteNumber(row['deltaPrinted'], 'extractor.seeds.deltaPrinted');
  }
  const mean = requireObject(extractor['mean'], 'extractor.mean');
  percent(mean['luna'], 'extractor.mean.luna');
  percent(mean['sol'], 'extractor.mean.sol');
  finiteNumber(mean['delta'], 'extractor.mean.delta');
}

function validateFindings(value: unknown): void {
  const findings = requireObject(value, 'findings');
  positiveInt(findings['eventsAudited'], 'findings.eventsAudited');
  positiveInt(findings['compactionsMin'], 'findings.compactionsMin');
  percent(findings['helpfulProgressPct'], 'findings.helpfulProgressPct');
  positiveInt(findings['rolloutsAudited'], 'findings.rolloutsAudited');
  percent(findings['controlProbePct'], 'findings.controlProbePct');
  positiveInt(findings['rewardLeakRuns'], 'findings.rewardLeakRuns');
  positiveInt(findings['rewardLeakTotal'], 'findings.rewardLeakTotal');
  positiveInt(findings['ruleReadTasks'], 'findings.ruleReadTasks');
  positiveInt(findings['ruleReadTotal'], 'findings.ruleReadTotal');
  positiveInt(findings['surveyUsers'], 'findings.surveyUsers');
  booleanField(findings['compactionDeclineObserved'], 'findings.compactionDeclineObserved');
  nonEmpty(findings['surveyTopFailure'], 'findings.surveyTopFailure');
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  const episodes = replay['episodes'];
  if (!Array.isArray(episodes) || episodes.length !== LHE_EXPECTED_REPLAY_EPISODES) {
    throw new RangeError(`replay.episodes must have ${LHE_EXPECTED_REPLAY_EPISODES} rows`);
  }
  const seen = new Set<string>();
  for (const raw of episodes) {
    const row = requireObject(raw, 'replay.episodes row');
    const id = enumField(row['id'], 'replay.episodes.id', LHE_REPLAY_EPISODE_IDS);
    if (seen.has(id)) throw new RangeError(`replay.episodes has duplicate id ${id}`);
    seen.add(id);
    for (const field of ['needsLesson', 'staleNote', 'policyShift', 'exceptionApplies', 'detailedFeedback']) {
      booleanField(row[field], `replay.episodes.${id}.${field}`);
    }
  }
  exactIds(replay['policies'], 'replay.policies', LHE_REPLAY_POLICY_IDS);
}

export function validateLongHorizonExperienceInput(value: unknown): asserts value is LheInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== LHE_GATE_SCHEMA) {
    throw new RangeError(`input.schema must be ${LHE_GATE_SCHEMA}`);
  }
  if (input['metric'] !== LHE_GATE_METRIC) {
    throw new RangeError(`input.metric must be ${LHE_GATE_METRIC}`);
  }
  validateSource(input['source'], 'source');
  validateThresholds(input['thresholds']);
  validateReference(input['reference']);
  validateDataset(input['dataset']);
  validateMainRows(input['main']);
  validateDetail(input['detail']);
  validateLessonGaps(input['lessonGaps']);
  validateMarathon(input['marathon']);
  validateSeedCases(input['seedCases']);
  validateExtractor(input['extractor']);
  validateFindings(input['findings']);
  validateReplay(input['replay']);
  requireStringArray(input['notes'], 'notes');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- math helpers

export const LHE_SURVEY_TOP_FAILURE = 'compaction degradation';

export type LheMarathonArmKey = (typeof LHE_MARATHON_ARM_KEYS)[number];

export function lheRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}
export function lheRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function lheRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}
export function lheRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
export function lheSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function lhePercentOf(count: number, total: number): number {
  return lheRound2((count / total) * 100);
}
export function lheAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}
export function lheSum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
export function lheMean(values: readonly number[]): number {
  return lheSum(values) / values.length;
}
export function lheMin(values: readonly number[]): number {
  return values.reduce((best, value) => (value < best ? value : best));
}
export function lheMax(values: readonly number[]): number {
  return values.reduce((best, value) => (value > best ? value : best));
}

function lheDetailIndex(detail: LheDetailInput): Record<string, LheDetailRowInput> {
  const out: Record<string, LheDetailRowInput> = {};
  for (const suite of LHE_DETAIL_SUITE_IDS) {
    for (const row of detail[suite]) out[`${suite}:${row.model}:${row.arm}`] = row;
  }
  return out;
}

function lheDetailLookup(
  index: Record<string, LheDetailRowInput>,
  suite: LheDetailSuiteId,
  model: LhePrimaryModelId,
  arm: LheMainArmId,
): LheDetailRowInput {
  const key = `${suite}:${model}:${arm}`;
  const row = index[key];
  if (!row) throw new RangeError(`missing detail row ${key}`);
  return row;
}

type LheCellPair = { readonly suite: LheDetailSuiteId; readonly model: LhePrimaryModelId };

function lheCellPairs(): readonly LheCellPair[] {
  const pairs: LheCellPair[] = [];
  for (const suite of LHE_DETAIL_SUITE_IDS) {
    for (const model of LHE_PRIMARY_MODEL_IDS) pairs.push({ suite, model });
  }
  return pairs;
}

// ---------------------------------------------------------------- dataset reading

function lheDatasetReadingOf(dataset: LheDatasetInput): LheDatasetReading {
  const byId = {} as Record<LheSuiteId, LheSuiteInput>;
  for (const suite of dataset.suites) byId[suite.id] = suite;
  const crossTask = dataset.suites.filter((suite) => suite.kind === 'crossTask');
  const crossAttempt = dataset.suites.filter((suite) => suite.kind === 'crossAttempt');
  const crossTaskTasks = lheSum(crossTask.map((suite) => suite.tasks));
  const crossAttemptTasks = lheSum(crossAttempt.map((suite) => suite.tasks));
  const interruptions = lheSum(dataset.suites.map((suite) => suite.interruptions));
  const prior = dataset.comparison.filter((row) => row.id !== 'dejaVuBench');
  const byComparison = {} as Record<LheComparisonId, LheComparisonRowInput>;
  for (const row of dataset.comparison) byComparison[row.id] = row;
  const dejavu = byComparison.dejaVuBench;
  const dejavuFlags = [dejavu.agentic, dejavu.onlineMemory, dejavu.crossTask, dejavu.crossAttempt]
    .filter(Boolean).length;
  return {
    suites: dataset.suites.length,
    crossTaskSuites: crossTask.length,
    crossAttemptSuites: crossAttempt.length,
    tasksTotal: lheSum(dataset.suites.map((suite) => suite.tasks)),
    tasksCore: crossTaskTasks - interruptions,
    interruptions,
    crossTaskTasks,
    crossAttemptTasks,
    streamMinM: dataset.streamMinM,
    streamMaxM: dataset.streamMaxM,
    seeds: dataset.seeds,
    maxAttempts: dataset.maxAttempts,
    compactionPct: dataset.compactionPct,
    topKNotes: dataset.topKNotes,
    mainModels: dataset.mainModels,
    marathonModels: dataset.marathonModels,
    modelsTotal: dataset.modelsTotal,
    dabStepTasks: byId.dabStep.tasks,
    policyDeskTasks: byId.policyDesk.tasks,
    policyDeskCore: byId.policyDesk.coreTasks,
    policyDeskInterruptions: byId.policyDesk.interruptions,
    apiArchTasks: byId.apiArch.tasks,
    apiArchCore: byId.apiArch.coreTasks,
    apiArchInterruptions: byId.apiArch.interruptions,
    sbvHardTasks: byId.sbvHard.tasks,
    edgeBenchTasks: byId.edgeBenchLite.tasks,
    edgeBenchSourceTasks: byId.edgeBenchLite.sourceTasks,
    sweMarathonTasks: byId.sweMarathon.tasks,
    sweMarathonSourceTasks: byId.sweMarathon.sourceTasks,
    comparisonRows: dataset.comparison.length,
    priorRows: prior.length,
    priorAgentic: prior.filter((row) => row.agentic).length,
    priorOnline: prior.filter((row) => row.onlineMemory).length,
    priorCrossTask: prior.filter((row) => row.crossTask).length,
    priorCrossAttempt: prior.filter((row) => row.crossAttempt).length,
    priorSpecifiedScales: prior.filter((row) => row.maxTokenScaleK > 0).length,
    priorMaxTokenScaleK: lheMax(prior.map((row) => row.maxTokenScaleK)),
    dejavuMinTokenScaleK: dejavu.minTokenScaleK,
    dejavuMaxTokenScaleK: dejavu.maxTokenScaleK,
    dejavuFlags,
  };
}

// ---------------------------------------------------------------- main reading

function lheMainReadingOf(main: readonly LheMainRowInput[], detail: LheDetailInput): LheMainReading {
  const index = lheDetailIndex(detail);
  let maxResidual = 0;
  for (const suite of LHE_DETAIL_SUITE_IDS) {
    for (const row of main) {
      const detailed = lheDetailLookup(index, suite, row.model, row.arm);
      const cell = row[suite];
      maxResidual = Math.max(
        maxResidual,
        Math.abs(cell.pass - detailed.pass),
        Math.abs(cell.passStd - detailed.passStd),
        Math.abs(cell.inK - detailed.inK),
        Math.abs(cell.inStd - detailed.inStd),
        Math.abs(cell.outK - detailed.outK),
        Math.abs(cell.outStd - detailed.outStd),
      );
    }
  }
  const detailRows = LHE_DETAIL_SUITE_IDS.map((suite) => detail[suite]);
  return {
    mainRows: main.length,
    detailRowsPerSuite: detail.dabStep.length,
    detailSuites: detailRows.length,
    mainModels: new Set(main.map((row) => row.model)).size,
    mainArms: new Set(main.map((row) => row.arm)).size,
    detailModels: new Set(detailRows.flat().map((row) => row.model)).size,
    detailArms: new Set(
      detailRows.flat()
        .map((row) => row.arm)
        .filter((arm) => (LHE_PRIMARY_ARM_IDS as readonly string[]).includes(arm)),
    ).size,
    maxResidual: lheRound3(maxResidual),
  };
}

// ---------------------------------------------------------------- variance reading

function lheVarianceReadingOf(detail: LheDetailInput): LheVarianceReading {
  const memory: number[] = [];
  const control: number[] = [];
  for (const suite of LHE_DETAIL_SUITE_IDS) {
    for (const row of detail[suite]) {
      if (row.arm === 'control') control.push(row.passStd);
      else if ((LHE_MEMORY_ARM_IDS as readonly string[]).includes(row.arm)) memory.push(row.passStd);
    }
  }
  const maxMemoryStd = lheRound2(lheMax(memory));
  const maxControlStd = lheRound2(lheMax(control));
  return {
    memoryCells: memory.length,
    controlCells: control.length,
    maxMemoryStd,
    maxControlStd,
    stdRatio: lheRound2(maxMemoryStd / maxControlStd),
    memoryCellsOverTen: memory.filter((value) => value >= 10).length,
    controlCellsAtFive: control.filter((value) => value >= 5).length,
  };
}

// ---------------------------------------------------------------- efficiency reading

type LheArmEfficiency = {
  readonly avgDelta: number;
  readonly wins: number;
  readonly inputRatio: number;
  readonly outputRatio: number;
  readonly eff: number;
  readonly harm: number;
  readonly minDelta: number;
  readonly maxDelta: number;
};

function lheArmEfficiencyOf(
  index: Record<string, LheDetailRowInput>,
  arm: LheMemoryArmId,
): LheArmEfficiency {
  const deltas: number[] = [];
  const armIn: number[] = [];
  const controlIn: number[] = [];
  const armOut: number[] = [];
  const controlOut: number[] = [];
  let wins = 0;
  let eff = 0;
  let harm = 0;
  for (const { suite, model } of lheCellPairs()) {
    const control = lheDetailLookup(index, suite, model, 'control');
    const candidate = lheDetailLookup(index, suite, model, arm);
    deltas.push(candidate.pass - control.pass);
    if (candidate.pass > control.pass) wins += 1;
    if (candidate.inK < control.inK) {
      if (candidate.pass > control.pass) eff += 1;
      if (candidate.pass < control.pass) harm += 1;
    }
    armIn.push(candidate.inK);
    controlIn.push(control.inK);
    armOut.push(candidate.outK);
    controlOut.push(control.outK);
  }
  return {
    avgDelta: lheRound2(lheMean(deltas)),
    wins,
    inputRatio: lheRound2(lheMean(armIn) / lheMean(controlIn)),
    outputRatio: lheRound2(lheMean(armOut) / lheMean(controlOut)),
    eff,
    harm,
    minDelta: lheRound1(lheMin(deltas)),
    maxDelta: lheRound1(lheMax(deltas)),
  };
}

function lheEfficiencyReadingOf(detail: LheDetailInput): LheEfficiencyReading {
  const index = lheDetailIndex(detail);
  const icl = lheArmEfficiencyOf(index, 'icl');
  const fileStore = lheArmEfficiencyOf(index, 'fileStore');
  const mem0 = lheArmEfficiencyOf(index, 'mem0');
  return {
    cells: lheCellPairs().length,
    iclAvgDelta: icl.avgDelta,
    fileAvgDelta: fileStore.avgDelta,
    mem0AvgDelta: mem0.avgDelta,
    iclWins: icl.wins,
    fileWins: fileStore.wins,
    mem0Wins: mem0.wins,
    iclInputRatio: icl.inputRatio,
    fileInputRatio: fileStore.inputRatio,
    mem0InputRatio: mem0.inputRatio,
    iclOutputRatio: icl.outputRatio,
    fileOutputRatio: fileStore.outputRatio,
    mem0OutputRatio: mem0.outputRatio,
    iclEff: icl.eff,
    fileEff: fileStore.eff,
    mem0Eff: mem0.eff,
    iclHarm: icl.harm,
    fileHarm: fileStore.harm,
    mem0Harm: mem0.harm,
    iclMinDelta: icl.minDelta,
    iclMaxDelta: icl.maxDelta,
    fileMinDelta: fileStore.minDelta,
    fileMaxDelta: fileStore.maxDelta,
    mem0MinDelta: mem0.minDelta,
    mem0MaxDelta: mem0.maxDelta,
  };
}

// ---------------------------------------------------------------- suite-side helper

type LheSuiteSide = {
  readonly control: number;
  readonly arm: number;
  readonly delta: number;
  readonly ratio: number;
};

function lheSuiteSideOf(
  index: Record<string, LheDetailRowInput>,
  suite: LheDetailSuiteId,
  arm: LheMemoryArmId,
): LheSuiteSide {
  const controls = LHE_PRIMARY_MODEL_IDS.map((model) => lheDetailLookup(index, suite, model, 'control'));
  const candidates = LHE_PRIMARY_MODEL_IDS.map((model) => lheDetailLookup(index, suite, model, arm));
  const control = lheRound2(lheMean(controls.map((row) => row.pass)));
  const armPass = lheRound2(lheMean(candidates.map((row) => row.pass)));
  return {
    control,
    arm: armPass,
    delta: lheRound2(armPass - control),
    ratio: lheRound2(lheMean(candidates.map((row) => row.inK)) / lheMean(controls.map((row) => row.inK))),
  };
}

// ---------------------------------------------------------------- ICL reading

function lheIclReadingOf(
  detail: LheDetailInput,
  efficiency: LheEfficiencyReading,
  thresholds: LheThresholds,
): LheIclReading {
  const index = lheDetailIndex(detail);
  const dab = lheSuiteSideOf(index, 'dabStep', 'icl');
  const pol = lheSuiteSideOf(index, 'policyDesk', 'icl');
  const api = lheSuiteSideOf(index, 'apiArch', 'icl');
  const maxResidual = lheRound2(
    Math.max(
      Math.abs(dab.control - thresholds.expectedDabControlPass),
      Math.abs(dab.arm - thresholds.expectedDabIclPass),
      Math.abs(dab.delta - thresholds.expectedDabIclDelta),
      Math.abs(pol.control - thresholds.expectedPolControlPass),
      Math.abs(pol.arm - thresholds.expectedPolIclPass),
      Math.abs(pol.delta - thresholds.expectedPolIclDelta),
      Math.abs(api.control - thresholds.expectedApiControlPass),
      Math.abs(api.arm - thresholds.expectedApiIclPass),
      Math.abs(api.delta - thresholds.expectedApiIclDelta),
      Math.abs(dab.ratio - thresholds.expectedIclInputRatioDab),
      Math.abs(pol.ratio - thresholds.expectedIclInputRatioPol),
      Math.abs(api.ratio - thresholds.expectedIclInputRatioApi),
      Math.abs(efficiency.iclAvgDelta - thresholds.expectedIclAvgDelta),
    ),
  );
  return {
    dabControl: dab.control,
    dabIcl: dab.arm,
    dabDelta: dab.delta,
    polControl: pol.control,
    polIcl: pol.arm,
    polDelta: pol.delta,
    apiControl: api.control,
    apiIcl: api.arm,
    apiDelta: api.delta,
    ratioDab: dab.ratio,
    ratioPol: pol.ratio,
    ratioApi: api.ratio,
    avgDelta: efficiency.iclAvgDelta,
    maxResidual,
  };
}

// ---------------------------------------------------------------- file-store reading

function lheFileReadingOf(
  detail: LheDetailInput,
  efficiency: LheEfficiencyReading,
  thresholds: LheThresholds,
): LheFileReading {
  const index = lheDetailIndex(detail);
  const dab = lheSuiteSideOf(index, 'dabStep', 'fileStore');
  const pol = lheSuiteSideOf(index, 'policyDesk', 'fileStore');
  const api = lheSuiteSideOf(index, 'apiArch', 'fileStore');
  const apiDrop = lheRound2(api.control - api.arm);
  const maxResidual = lheRound2(
    Math.max(
      Math.abs(dab.arm - thresholds.expectedDabFilePass),
      Math.abs(dab.delta - thresholds.expectedDabFileDelta),
      Math.abs(pol.arm - thresholds.expectedPolFilePass),
      Math.abs(pol.delta - thresholds.expectedPolFileDelta),
      Math.abs(api.arm - thresholds.expectedApiFilePass),
      Math.abs(apiDrop - thresholds.expectedApiFileDrop),
      Math.abs(dab.ratio - thresholds.expectedFileInputRatioDab),
      Math.abs(pol.ratio - thresholds.expectedFileInputRatioPol),
      Math.abs(api.ratio - thresholds.expectedFileInputRatioApi),
    ),
  );
  return {
    dabFile: dab.arm,
    dabDelta: dab.delta,
    polFile: pol.arm,
    polDelta: pol.delta,
    apiFile: api.arm,
    apiDrop,
    ratioDab: dab.ratio,
    ratioPol: pol.ratio,
    ratioApi: api.ratio,
    harm: efficiency.fileHarm,
    eff: efficiency.fileEff,
    maxResidual,
  };
}

// ---------------------------------------------------------------- lesson-gap reading

function lheLessonGapReadingOf(
  rows: readonly LheLessonGapRowInput[],
  thresholds: LheThresholds,
): LheLessonGapReading {
  const fileControlMean = lheRound2(lheMean(rows.map((row) => row.fileControl)));
  const mem0ControlMean = lheRound2(lheMean(rows.map((row) => row.mem0Control)));
  const mem0FileMean = lheRound2(lheMean(rows.map((row) => row.mem0File)));
  const fileControlPosModels = rows.filter((row) => row.fileControl > 0).length;
  const mem0ControlPosModels = rows.filter((row) => row.mem0Control > 0).length;
  const mem0FilePosModels = rows.filter((row) => row.mem0File > 0).length;
  const fileControlSeeds = lheSum(rows.map((row) => row.fileControlSeeds));
  const mem0ControlSeeds = lheSum(rows.map((row) => row.mem0ControlSeeds));
  const mem0FileSeeds = lheSum(rows.map((row) => row.mem0FileSeeds));
  const maxResidual = lheRound2(
    Math.max(
      lheMax(rows.map((row) => Math.abs(row.mem0File - (row.mem0Control - row.fileControl)))),
      Math.abs(fileControlMean - thresholds.expectedFileControlMean),
      Math.abs(mem0ControlMean - thresholds.expectedMem0ControlMean),
      Math.abs(mem0FileMean - thresholds.expectedMem0FileMean),
      Math.abs(fileControlSeeds - thresholds.expectedFileControlSeeds),
      Math.abs(mem0ControlSeeds - thresholds.expectedMem0ControlSeeds),
      Math.abs(mem0FileSeeds - thresholds.expectedMem0FileSeeds),
    ),
  );
  return {
    rows: rows.length,
    fileControlMean,
    mem0ControlMean,
    mem0FileMean,
    fileControlPosModels,
    mem0ControlPosModels,
    mem0FilePosModels,
    fileControlSeeds,
    mem0ControlSeeds,
    mem0FileSeeds,
    maxResidual,
  };
}

// ---------------------------------------------------------------- marathon reading

type LheBonComparison = {
  readonly wins: number;
  readonly ties: number;
  readonly avg: number;
};

function lheBonComparisonOf(
  rows: readonly LheMarathonRowInput[],
  key: LheMarathonArmKey,
): LheBonComparison {
  let wins = 0;
  let ties = 0;
  const diffs: number[] = [];
  for (const row of rows) {
    const arm = row[key].passPct;
    const bon = row.bestOfN.passPct;
    if (arm > bon) wins += 1;
    else if (arm === bon) ties += 1;
    diffs.push(arm - bon);
  }
  return { wins, ties, avg: lheRound2(lheMean(diffs)) };
}

function lheMarathonReadingOf(
  rows: readonly LheMarathonRowInput[],
  thresholds: LheThresholds,
): LheMarathonReading {
  const avgPass = (key: LheMarathonArmKey): number => lheRound2(lheMean(rows.map((row) => row[key].passPct)));
  const fileOracleAvg = avgPass('fileOracle');
  const fileBinaryAvg = avgPass('fileBinary');
  const iclOracleAvg = avgPass('iclOracle');
  const iclBinaryAvg = avgPass('iclBinary');
  const bonAvg = avgPass('bestOfN');
  const fileOracleBinaryGain = lheRound2(fileOracleAvg - fileBinaryAvg);
  const iclOracleBinaryGain = lheRound2(iclOracleAvg - iclBinaryAvg);
  const oracleGains: number[] = [];
  for (const row of rows) {
    oracleGains.push(
      row.fileOracle.passPct - row.fileBinary.passPct,
      row.iclOracle.passPct - row.iclBinary.passPct,
    );
  }
  const minOracleGain = lheRound1(lheMin(oracleGains));
  const oraclePositiveCells = oracleGains.filter((value) => value > 0).length;
  const fileBinaryBon = lheBonComparisonOf(rows, 'fileBinary');
  const fileOracleBon = lheBonComparisonOf(rows, 'fileOracle');
  const iclOracleBonWins = rows.filter((row) => row.iclOracle.passPct > row.bestOfN.passPct).length;
  const fileOracleTokensLower = rows.filter((row) => row.fileOracle.tokensM < row.bestOfN.tokensM).length;
  const fileBinaryTokensLower = rows.filter((row) => row.fileBinary.tokensM < row.bestOfN.tokensM).length;
  const maxResidual = lheRound2(
    Math.max(
      Math.abs(fileOracleAvg - thresholds.expectedFileOracleAvg),
      Math.abs(fileBinaryAvg - thresholds.expectedFileBinaryAvg),
      Math.abs(iclOracleAvg - thresholds.expectedIclOracleAvg),
      Math.abs(iclBinaryAvg - thresholds.expectedIclBinaryAvg),
      Math.abs(bonAvg - thresholds.expectedBonAvg),
      Math.abs(fileOracleBinaryGain - thresholds.expectedFileOracleBinaryGain),
      Math.abs(iclOracleBinaryGain - thresholds.expectedIclOracleBinaryGain),
      Math.abs(minOracleGain - thresholds.minOracleGainPp),
      Math.abs(oraclePositiveCells - thresholds.expectedOraclePositiveCells),
    ),
  );
  return {
    models: rows.length,
    fileOracleAvg,
    fileBinaryAvg,
    iclOracleAvg,
    iclBinaryAvg,
    bonAvg,
    fileOracleBinaryGain,
    iclOracleBinaryGain,
    minOracleGain,
    oraclePositiveCells,
    fileBinaryBonWins: fileBinaryBon.wins,
    fileBinaryBonTies: fileBinaryBon.ties,
    fileBinaryBonAvg: fileBinaryBon.avg,
    fileOracleBonWins: fileOracleBon.wins,
    fileOracleBonTies: fileOracleBon.ties,
    fileOracleBonAvg: fileOracleBon.avg,
    fileOracleTokensLower,
    fileBinaryTokensLower,
    iclOracleBonWins,
    maxResidual,
  };
}

// ---------------------------------------------------------------- seed-case reading

function lheSeedCaseRangeOf(caseRow: LheSeedCaseInput, arm: LheSeedCaseArmId): number {
  const armRow = caseRow.arms.find((candidate) => candidate.id === arm) as LheSeedCaseArmInput;
  return lheMax(armRow.seeds) - lheMin(armRow.seeds);
}

function lheSeedCaseReadingOf(cases: readonly LheSeedCaseInput[]): LheSeedCaseReading {
  const byId = {} as Record<LheSeedCaseId, LheSeedCaseInput>;
  for (const row of cases) byId[row.id] = row;
  const feesFileRange = lheSeedCaseRangeOf(byId.fees, 'fileStore');
  const feesMem0Range = lheSeedCaseRangeOf(byId.fees, 'mem0');
  const feesIclRange = lheSeedCaseRangeOf(byId.fees, 'icl');
  const feesControlRange = lheSeedCaseRangeOf(byId.fees, 'control');
  const feeIdsFileRange = lheSeedCaseRangeOf(byId.feeIds, 'fileStore');
  const feeIdsMem0Range = lheSeedCaseRangeOf(byId.feeIds, 'mem0');
  const feeIdsIclRange = lheSeedCaseRangeOf(byId.feeIds, 'icl');
  const feeIdsControlRange = lheSeedCaseRangeOf(byId.feeIds, 'control');
  const rebateFileRange = lheSeedCaseRangeOf(byId.rebate, 'fileStore');
  const rebateMem0Range = lheSeedCaseRangeOf(byId.rebate, 'mem0');
  const rebateIclRange = lheSeedCaseRangeOf(byId.rebate, 'icl');
  const rebateControlRange = lheSeedCaseRangeOf(byId.rebate, 'control');
  const maxFileRange = lheMax([feesFileRange, feeIdsFileRange, rebateFileRange]);
  const maxMem0Range = lheMax([feesMem0Range, feeIdsMem0Range, rebateMem0Range]);
  const maxIclRange = lheMax([feesIclRange, feeIdsIclRange, rebateIclRange]);
  const maxControlRange = lheMax([feesControlRange, feeIdsControlRange, rebateControlRange]);
  return {
    cases: cases.length,
    armsPerCase: byId.fees.arms.length,
    seedsPerCase: byId.fees.arms[0]!.seeds.length,
    feesFileRange,
    feesMem0Range,
    feesIclRange,
    feesControlRange,
    feeIdsFileRange,
    feeIdsMem0Range,
    feeIdsIclRange,
    feeIdsControlRange,
    rebateFileRange,
    rebateMem0Range,
    rebateIclRange,
    rebateControlRange,
    maxFileRange,
    maxMem0Range,
    maxIclRange,
    maxControlRange,
    fileRangeMean: lheRound2((feesFileRange + feeIdsFileRange + rebateFileRange) / 3),
    mem0RangeMean: lheRound2((feesMem0Range + feeIdsMem0Range + rebateMem0Range) / 3),
    controlRangeMean: lheRound2((feesControlRange + feeIdsControlRange + rebateControlRange) / 3),
    iclZeroRangeCases: [feesIclRange, feeIdsIclRange, rebateIclRange].filter((value) => value === 0).length,
    memoryPositiveRangeCases: [
      feesFileRange, feeIdsFileRange, rebateFileRange,
      feesMem0Range, feeIdsMem0Range, rebateMem0Range,
    ].filter((value) => value > 0).length,
  };
}

// ---------------------------------------------------------------- extractor reading

function lheExtractorReadingOf(extractor: LheExtractorInput): LheExtractorReading {
  const seedRow = (seed: number): LheExtractorSeedInput => {
    const row = extractor.seeds.find((candidate) => candidate.seed === seed);
    if (!row) throw new RangeError(`missing extractor seed ${seed}`);
    return row;
  };
  const lunas = extractor.seeds.map((row) => row.luna);
  const sols = extractor.seeds.map((row) => row.sol);
  const lunaComputed = lheRound2(lheMean(lunas));
  const solComputed = lheRound2(lheMean(sols));
  const deltaComputed = lheRound2(lheMean(sols) - lheMean(lunas));
  const delta42 = lheRound2(seedRow(42).sol - seedRow(42).luna);
  const delta43 = lheRound2(seedRow(43).sol - seedRow(43).luna);
  const delta44 = lheRound2(seedRow(44).sol - seedRow(44).luna);
  const lunaSpread = lheRound1(lheMax(lunas) - lheMin(lunas));
  const solSpread = lheRound1(lheMax(sols) - lheMin(sols));
  const maxResidual = lheRound2(
    Math.max(
      Math.abs(lunaComputed - extractor.mean.luna),
      Math.abs(solComputed - extractor.mean.sol),
      Math.abs(deltaComputed - extractor.mean.delta),
      Math.abs(delta42 - seedRow(42).deltaPrinted),
      Math.abs(delta43 - seedRow(43).deltaPrinted),
      Math.abs(delta44 - seedRow(44).deltaPrinted),
    ),
  );
  return {
    seeds: extractor.seeds.length,
    lunaComputed,
    solComputed,
    deltaComputed,
    lunaPrinted: extractor.mean.luna,
    solPrinted: extractor.mean.sol,
    deltaPrinted: extractor.mean.delta,
    delta42,
    delta43,
    delta44,
    lunaSpread,
    solSpread,
    maxResidual,
  };
}

// ---------------------------------------------------------------- audit reading

function lheAuditReadingOf(findings: LheFindingsInput): LheAuditReading {
  return {
    eventsAudited: findings.eventsAudited,
    compactionsMin: findings.compactionsMin,
    helpfulProgressPct: findings.helpfulProgressPct,
    rolloutsAudited: findings.rolloutsAudited,
    controlProbePct: findings.controlProbePct,
    rewardLeakRuns: findings.rewardLeakRuns,
    rewardLeakTotal: findings.rewardLeakTotal,
    rewardLeakPct: lhePercentOf(findings.rewardLeakRuns, findings.rewardLeakTotal),
    ruleReadTasks: findings.ruleReadTasks,
    ruleReadTotal: findings.ruleReadTotal,
    ruleReadPct: lhePercentOf(findings.ruleReadTasks, findings.ruleReadTotal),
    surveyUsers: findings.surveyUsers,
    compactionDeclineObserved: findings.compactionDeclineObserved,
    surveyTopFailure: findings.surveyTopFailure,
  };
}

// ---------------------------------------------------------------- cost reading

function lheCostReadingOf(
  detail: LheDetailInput,
  thresholds: LheThresholds,
): LheCostReading {
  const index = lheDetailIndex(detail);
  const armMean = (arm: LheMainArmId, field: 'inK' | 'outK'): number =>
    lheRound2(
      lheMean(
        lheCellPairs().map(({ suite, model }) => lheDetailLookup(index, suite, model, arm)[field]),
      ),
    );
  const controlInputK = armMean('control', 'inK');
  const iclInputK = armMean('icl', 'inK');
  const fileInputK = armMean('fileStore', 'inK');
  const mem0InputK = armMean('mem0', 'inK');
  const controlOutputK = armMean('control', 'outK');
  const iclOutputK = armMean('icl', 'outK');
  const fileOutputK = armMean('fileStore', 'outK');
  const mem0OutputK = armMean('mem0', 'outK');
  const iclInputRatio = lheRound2(iclInputK / controlInputK);
  const fileInputRatio = lheRound2(fileInputK / controlInputK);
  const mem0InputRatio = lheRound2(mem0InputK / controlInputK);
  const iclOutputRatio = lheRound2(iclOutputK / controlOutputK);
  const fileOutputRatio = lheRound2(fileOutputK / controlOutputK);
  const mem0OutputRatio = lheRound2(mem0OutputK / controlOutputK);
  const maxResidual = lheRound2(
    Math.max(
      Math.abs(controlInputK - thresholds.expectedControlInputK),
      Math.abs(iclInputK - thresholds.expectedIclInputK),
      Math.abs(fileInputK - thresholds.expectedFileInputK),
      Math.abs(mem0InputK - thresholds.expectedMem0InputK),
      Math.abs(controlOutputK - thresholds.expectedControlOutputK),
      Math.abs(iclOutputK - thresholds.expectedIclOutputK),
      Math.abs(fileOutputK - thresholds.expectedFileOutputK),
      Math.abs(mem0OutputK - thresholds.expectedMem0OutputK),
      Math.abs(iclInputRatio - thresholds.expectedIclInputRatio),
      Math.abs(fileInputRatio - thresholds.expectedFileInputRatio),
      Math.abs(mem0InputRatio - thresholds.expectedMem0InputRatio),
      Math.abs(iclOutputRatio - thresholds.expectedIclOutputRatio),
      Math.abs(fileOutputRatio - thresholds.expectedFileOutputRatio),
      Math.abs(mem0OutputRatio - thresholds.expectedMem0OutputRatio),
    ),
  );
  return {
    controlInputK,
    iclInputK,
    fileInputK,
    mem0InputK,
    controlOutputK,
    iclOutputK,
    fileOutputK,
    mem0OutputK,
    iclInputRatio,
    fileInputRatio,
    mem0InputRatio,
    iclOutputRatio,
    fileOutputRatio,
    mem0OutputRatio,
    maxResidual,
  };
}

// ---------------------------------------------------------------- replay reading

function lhePolicyError(policy: LheReplayPolicyId, episode: LheReplayEpisodeInput): boolean {
  switch (policy) {
    case 'control':
      return episode.needsLesson;
    case 'icl':
      return episode.staleNote && episode.policyShift;
    case 'fileReuseBlind':
      return (episode.staleNote && episode.policyShift) || episode.exceptionApplies;
    case 'mem0AppendOnly':
      return episode.staleNote;
    case 'nativeHarness':
      return episode.staleNote && episode.policyShift && !episode.detailedFeedback;
    case 'scopedRecheck':
      return false;
  }
}

function lheReplayReadingOf(replay: LheReplayInput): LheReplayReading {
  const errors = {} as Record<LheReplayPolicyId, number>;
  const signatures = {} as Record<LheReplayPolicyId, string>;
  const errorIds = {} as Record<LheReplayPolicyId, string[]>;
  for (const policy of LHE_REPLAY_POLICY_IDS) {
    const failed = replay.episodes
      .filter((episode) => lhePolicyError(policy, episode))
      .map((episode) => episode.id);
    errors[policy] = failed.length;
    signatures[policy] = failed.join(',');
    errorIds[policy] = failed;
  }
  const ablationErrors = LHE_REPLAY_ABLATION_POLICY_IDS.map((policy) => errors[policy]);
  const ablationMin = lheMin(ablationErrors);
  const ablationMax = lheMax(ablationErrors);
  const fullErrors = errors.scopedRecheck;
  const uniqueSignatures = new Set(LHE_REPLAY_POLICY_IDS.map((policy) => signatures[policy])).size;
  const idsWhere = (predicate: (episode: LheReplayEpisodeInput) => boolean): string[] =>
    replay.episodes.filter(predicate).map((episode) => episode.id);
  const sameSet = (actual: readonly string[], expected: readonly string[]): boolean => {
    const expectedSet = new Set(expected);
    return actual.length === expected.length && actual.every((id) => expectedSet.has(id));
  };
  const lessonIds = idsWhere((episode) => episode.needsLesson);
  const staleIds = idsWhere((episode) => episode.staleNote);
  const shiftIds = idsWhere((episode) => episode.policyShift);
  const staleShiftIds = idsWhere((episode) => episode.staleNote && episode.policyShift);
  const fileErrors = errorIds.fileReuseBlind;
  const shiftOrException = new Set(idsWhere((episode) => episode.policyShift || episode.exceptionApplies));
  const exceptionIds = idsWhere((episode) => episode.exceptionApplies);
  return {
    episodes: replay.episodes.length,
    policies: replay.policies.length,
    errors,
    signatures,
    ablationMin,
    ablationMax,
    fullErrors,
    uniqueSignatures,
    needsLessonCount: lessonIds.length,
    staleCount: staleIds.length,
    shiftCount: shiftIds.length,
    exceptionCount: idsWhere((episode) => episode.needsLesson && episode.exceptionApplies).length,
    detailCount: idsWhere((episode) => episode.detailedFeedback).length,
    controlMatchesLessons: sameSet(errorIds.control, lessonIds),
    mem0MatchesStale: sameSet(errorIds.mem0AppendOnly, staleIds),
    iclMatchesStaleAndShift: sameSet(errorIds.icl, staleShiftIds),
    fileCoversShiftOrException: [
      fileErrors.every((id) => shiftOrException.has(id)),
      exceptionIds.every((id) => fileErrors.includes(id)),
    ].every(Boolean),
    nativeMatchesStaleShiftNoDetail: sameSet(
      errorIds.nativeHarness,
      idsWhere((episode) => episode.staleNote && episode.policyShift && !episode.detailedFeedback),
    ),
    scopedClean: errors.scopedRecheck === 0 && errorIds.scopedRecheck.length === 0,
  };
}

// ---------------------------------------------------------------- build

export function buildLongHorizonExperienceGate(rawInput: unknown): LheRecord {
  validateLongHorizonExperienceInput(rawInput);
  const input = rawInput;
  const thresholds = input.thresholds;
  const dataset = lheDatasetReadingOf(input.dataset);
  const main = lheMainReadingOf(input.main, input.detail);
  const variance = lheVarianceReadingOf(input.detail);
  const efficiency = lheEfficiencyReadingOf(input.detail);
  const icl = lheIclReadingOf(input.detail, efficiency, thresholds);
  const fileStore = lheFileReadingOf(input.detail, efficiency, thresholds);
  const lessonGaps = lheLessonGapReadingOf(input.lessonGaps, thresholds);
  const marathon = lheMarathonReadingOf(input.marathon, thresholds);
  const seedCases = lheSeedCaseReadingOf(input.seedCases);
  const extractor = lheExtractorReadingOf(input.extractor);
  const audit = lheAuditReadingOf(input.findings);
  const cost = lheCostReadingOf(input.detail, thresholds);
  const replay = lheReplayReadingOf(input.replay);

  const cores: LheCore = {
    datasetCompositionReconciles: [
      dataset.suites === thresholds.expectedSuites,
      dataset.crossTaskSuites === thresholds.expectedCrossTaskSuites,
      dataset.crossAttemptSuites === thresholds.expectedCrossAttemptSuites,
      dataset.tasksTotal === thresholds.expectedTasksTotal,
      dataset.tasksCore === thresholds.expectedTasksCore,
      dataset.interruptions === thresholds.expectedInterruptions,
      dataset.crossTaskTasks === thresholds.expectedCrossTaskTasks,
      dataset.crossAttemptTasks === thresholds.expectedCrossAttemptTasks,
      dataset.streamMinM === thresholds.expectedStreamMinM,
      dataset.streamMaxM === thresholds.expectedStreamMaxM,
      dataset.seeds === thresholds.expectedSeeds,
      dataset.maxAttempts === thresholds.expectedMaxAttempts,
      dataset.compactionPct === thresholds.expectedCompactionPct,
      dataset.topKNotes === thresholds.expectedTopKNotes,
      dataset.mainModels === thresholds.expectedMainModels,
      dataset.marathonModels === thresholds.expectedMarathonModels,
      dataset.modelsTotal === thresholds.expectedModelsTotal,
      dataset.dabStepTasks === thresholds.expectedDabStepTasks,
      dataset.policyDeskTasks === thresholds.expectedPolicyDeskTasks,
      dataset.policyDeskCore === thresholds.expectedPolicyDeskCore,
      dataset.policyDeskInterruptions === thresholds.expectedPolicyDeskInterruptions,
      dataset.apiArchTasks === thresholds.expectedApiArchTasks,
      dataset.apiArchCore === thresholds.expectedApiArchCore,
      dataset.apiArchInterruptions === thresholds.expectedApiArchInterruptions,
      dataset.sbvHardTasks === thresholds.expectedSbvHardTasks,
      dataset.edgeBenchTasks === thresholds.expectedEdgeBenchTasks,
      dataset.edgeBenchSourceTasks === thresholds.expectedEdgeBenchSourceTasks,
      dataset.sweMarathonTasks === thresholds.expectedSweMarathonTasks,
      dataset.sweMarathonSourceTasks === thresholds.expectedSweMarathonSourceTasks,
    ].every(Boolean),
    benchmarkComparisonReconciles: [
      dataset.comparisonRows === thresholds.expectedComparisonRows,
      dataset.priorRows === dataset.comparisonRows - 1,
      dataset.priorAgentic === thresholds.expectedPriorAgentic,
      dataset.priorOnline === thresholds.expectedPriorOnline,
      dataset.priorCrossTask === thresholds.expectedPriorCrossTask,
      dataset.priorCrossAttempt === thresholds.expectedPriorCrossAttempt,
      dataset.priorSpecifiedScales === thresholds.expectedPriorSpecifiedTokenScales,
      dataset.priorMaxTokenScaleK === thresholds.expectedPriorMaxTokenScaleK,
      dataset.dejavuMinTokenScaleK === thresholds.expectedDejaVuMinTokenScaleK,
      dataset.dejavuMaxTokenScaleK === thresholds.expectedDejaVuMaxTokenScaleK,
      dataset.dejavuFlags === thresholds.expectedDejaVuFlags,
    ].every(Boolean),
    mainTableRoundsDetail: [
      main.mainRows === thresholds.expectedMainRows,
      main.detailRowsPerSuite === thresholds.expectedDetailRowsPerSuite,
      main.detailSuites === thresholds.expectedDetailSuites,
      main.mainModels === thresholds.expectedMainModels,
      main.mainArms === thresholds.expectedMainArms,
      main.detailModels === thresholds.expectedMainModels,
      main.detailArms === thresholds.expectedDetailArms,
      main.maxResidual <= thresholds.maxMainDetailResidual,
    ].every(Boolean),
    seedVarianceExplodes: [
      variance.controlCells === thresholds.expectedCells,
      variance.memoryCells === thresholds.expectedCells * LHE_MEMORY_ARM_IDS.length,
      lheAbsClose(variance.maxMemoryStd, thresholds.expectedMaxMemoryStd, 0.001),
      lheAbsClose(variance.maxControlStd, thresholds.expectedMaxControlStd, 0.001),
      variance.maxControlStd <= thresholds.maxControlStdPp,
      variance.controlCellsAtFive === 0,
      variance.stdRatio >= thresholds.minStdRatio,
      variance.memoryCellsOverTen >= thresholds.minMemoryStdCellsOverTen,
    ].every(Boolean),
    memoryEfficiencyNotSuccess: [
      efficiency.cells === thresholds.expectedCells,
      lheAbsClose(efficiency.iclAvgDelta, thresholds.expectedIclAvgDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.fileAvgDelta, thresholds.expectedFileAvgDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.mem0AvgDelta, thresholds.expectedMem0AvgDelta, thresholds.maxDeltaSpreadResidual),
      efficiency.iclAvgDelta <= thresholds.maxAvgDeltaPp,
      efficiency.fileAvgDelta <= thresholds.maxAvgDeltaPp,
      efficiency.mem0AvgDelta <= thresholds.maxAvgDeltaPp,
      efficiency.iclWins === thresholds.expectedIclWins,
      efficiency.fileWins === thresholds.expectedFileWins,
      efficiency.mem0Wins === thresholds.expectedMem0Wins,
      lheMax([efficiency.iclWins, efficiency.fileWins, efficiency.mem0Wins]) <= thresholds.maxArmWins,
    ].every(Boolean),
    efficiencyHarmCounted: [
      efficiency.iclHarm === thresholds.expectedIclHarm,
      efficiency.fileHarm === thresholds.expectedFileHarm,
      efficiency.mem0Harm === thresholds.expectedMem0Harm,
      efficiency.fileHarm >= thresholds.minEfficiencyHarm,
      efficiency.mem0Harm >= thresholds.minEfficiencyHarm,
      efficiency.iclEff === thresholds.expectedIclEff,
      efficiency.fileEff === thresholds.expectedFileEff,
      efficiency.mem0Eff === thresholds.expectedMem0Eff,
      lheAbsClose(efficiency.iclMinDelta, thresholds.expectedIclMinDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.iclMaxDelta, thresholds.expectedIclMaxDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.fileMinDelta, thresholds.expectedFileMinDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.fileMaxDelta, thresholds.expectedFileMaxDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.mem0MinDelta, thresholds.expectedMem0MinDelta, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.mem0MaxDelta, thresholds.expectedMem0MaxDelta, thresholds.maxDeltaSpreadResidual),
    ].every(Boolean),
    iclTokensInflate: [
      icl.maxResidual <= thresholds.maxDeltaSpreadResidual,
      lheAbsClose(icl.avgDelta, thresholds.expectedIclAvgDelta, thresholds.maxDeltaSpreadResidual),
      icl.ratioDab >= thresholds.minIclSuiteRatio,
      icl.ratioPol >= thresholds.minIclSuiteRatio,
      icl.ratioApi >= thresholds.minIclSuiteRatio,
      efficiency.iclInputRatio >= thresholds.minIclInputRatio,
      lheAbsClose(efficiency.iclInputRatio, thresholds.expectedIclInputRatio, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.iclOutputRatio, thresholds.expectedIclOutputRatio, thresholds.maxDeltaSpreadResidual),
    ].every(Boolean),
    fileStoreApiCollapse: [
      fileStore.maxResidual <= thresholds.maxDeltaSpreadResidual,
      fileStore.apiFile <= thresholds.maxApiFilePass,
      lheAbsClose(fileStore.apiDrop, thresholds.expectedApiFileDrop, thresholds.maxDeltaSpreadResidual),
      efficiency.fileInputRatio <= thresholds.maxFileInputRatio,
      lheAbsClose(efficiency.fileInputRatio, thresholds.expectedFileInputRatio, thresholds.maxDeltaSpreadResidual),
      lheAbsClose(efficiency.fileOutputRatio, thresholds.expectedFileOutputRatio, thresholds.maxDeltaSpreadResidual),
      efficiency.mem0InputRatio <= thresholds.maxMem0InputRatio,
      lheAbsClose(efficiency.mem0InputRatio, thresholds.expectedMem0InputRatio, thresholds.maxDeltaSpreadResidual),
    ].every(Boolean),
    lessonGapTableReconciles: [
      lessonGaps.rows === thresholds.expectedLessonRows,
      lessonGaps.maxResidual <= thresholds.maxLessonGapResidual,
      lheAbsClose(lessonGaps.fileControlMean, thresholds.expectedFileControlMean, thresholds.maxLessonGapResidual),
      lheAbsClose(lessonGaps.mem0ControlMean, thresholds.expectedMem0ControlMean, thresholds.maxLessonGapResidual),
      lheAbsClose(lessonGaps.mem0FileMean, thresholds.expectedMem0FileMean, thresholds.maxLessonGapResidual),
      lessonGaps.fileControlSeeds === thresholds.expectedFileControlSeeds,
      lessonGaps.mem0ControlSeeds === thresholds.expectedMem0ControlSeeds,
      lessonGaps.mem0FileSeeds === thresholds.expectedMem0FileSeeds,
    ].every(Boolean),
    lessonGapHeterogeneous: [
      lessonGaps.fileControlPosModels === thresholds.expectedFileControlPosModels,
      lessonGaps.mem0ControlPosModels === thresholds.expectedMem0ControlPosModels,
      lessonGaps.mem0FilePosModels === thresholds.expectedMem0FilePosModels,
      lessonGaps.mem0ControlPosModels < lessonGaps.rows,
      lessonGaps.mem0FilePosModels < lessonGaps.mem0ControlPosModels,
      lessonGaps.mem0FileMean < 0,
      lessonGaps.mem0FileMean < lessonGaps.mem0ControlMean,
      lessonGaps.mem0ControlMean < lessonGaps.fileControlMean,
      lessonGaps.fileControlPosModels === lessonGaps.rows,
    ].every(Boolean),
    marathonFeedbackDetailMatters: [
      marathon.models === thresholds.expectedMarathonModels,
      marathon.maxResidual <= thresholds.maxMarathonResidual,
      lheAbsClose(marathon.fileOracleBinaryGain, thresholds.expectedFileOracleBinaryGain, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.iclOracleBinaryGain, thresholds.expectedIclOracleBinaryGain, thresholds.maxMarathonResidual),
      marathon.minOracleGain >= thresholds.minOracleGainPp,
      marathon.oraclePositiveCells === thresholds.expectedOraclePositiveCells,
      lheAbsClose(marathon.fileOracleAvg, thresholds.expectedFileOracleAvg, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.fileBinaryAvg, thresholds.expectedFileBinaryAvg, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.iclOracleAvg, thresholds.expectedIclOracleAvg, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.iclBinaryAvg, thresholds.expectedIclBinaryAvg, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.bonAvg, thresholds.expectedBonAvg, thresholds.maxMarathonResidual),
    ].every(Boolean),
    marathonRetentionNotRetry: [
      marathon.fileBinaryBonWins === thresholds.expectedFileBinaryBonWins,
      marathon.fileBinaryBonTies === thresholds.expectedFileBinaryBonTies,
      marathon.fileOracleBonWins === thresholds.expectedFileOracleBonWins,
      marathon.fileOracleBonTies === thresholds.expectedFileOracleBonTies,
      marathon.iclOracleBonWins === thresholds.expectedIclOracleBonWins,
      marathon.fileOracleTokensLower === thresholds.expectedFileOracleTokensLower,
      marathon.fileBinaryTokensLower === thresholds.expectedFileBinaryTokensLower,
      lheAbsClose(marathon.fileBinaryBonAvg, thresholds.expectedFileBinaryBonAvg, thresholds.maxMarathonResidual),
      lheAbsClose(marathon.fileOracleBonAvg, thresholds.expectedFileOracleBonAvg, thresholds.maxMarathonResidual),
    ].every(Boolean),
    seedCaseVarianceReconciles: [
      seedCases.cases === thresholds.expectedSeedCases,
      seedCases.armsPerCase === thresholds.expectedSeedCaseArms,
      seedCases.seedsPerCase === thresholds.expectedSeedsPerCase,
      seedCases.feesFileRange === thresholds.expectedFeesFileRange,
      seedCases.feesMem0Range === thresholds.expectedFeesMem0Range,
      seedCases.feesIclRange === thresholds.expectedFeesIclRange,
      seedCases.feesControlRange === thresholds.expectedFeesControlRange,
      seedCases.feeIdsFileRange === thresholds.expectedFeeIdsFileRange,
      seedCases.feeIdsMem0Range === thresholds.expectedFeeIdsMem0Range,
      seedCases.feeIdsIclRange === thresholds.expectedFeeIdsIclRange,
      seedCases.feeIdsControlRange === thresholds.expectedFeeIdsControlRange,
      seedCases.rebateFileRange === thresholds.expectedRebateFileRange,
      seedCases.rebateMem0Range === thresholds.expectedRebateMem0Range,
      seedCases.rebateIclRange === thresholds.expectedRebateIclRange,
      seedCases.rebateControlRange === thresholds.expectedRebateControlRange,
      seedCases.maxFileRange === thresholds.expectedMaxFileRange,
      seedCases.maxMem0Range === thresholds.expectedMaxMem0Range,
      seedCases.maxControlRange === thresholds.expectedMaxControlRange,
      lheAbsClose(seedCases.fileRangeMean, thresholds.expectedFileRangeMean, thresholds.maxLessonGapResidual),
      lheAbsClose(seedCases.mem0RangeMean, thresholds.expectedMem0RangeMean, thresholds.maxLessonGapResidual),
      lheAbsClose(seedCases.controlRangeMean, thresholds.expectedControlRangeMean, thresholds.maxLessonGapResidual),
    ].every(Boolean),
    seedCaseStaleAndSpecific: [
      seedCases.iclZeroRangeCases === thresholds.expectedIclZeroRangeCases,
      seedCases.memoryPositiveRangeCases === thresholds.expectedMemoryPositiveRangeCases,
      seedCases.maxFileRange > seedCases.maxMem0Range,
      seedCases.maxMem0Range > seedCases.maxControlRange,
      seedCases.maxIclRange === 0,
      seedCases.feesFileRange === thresholds.expectedFeesFileRange,
      seedCases.feeIdsFileRange === thresholds.expectedFeeIdsFileRange,
      seedCases.rebateFileRange === thresholds.expectedRebateFileRange,
    ].every(Boolean),
    extractorCapabilityMinor: [
      extractor.seeds === thresholds.expectedExtractorSeeds,
      lheAbsClose(extractor.lunaComputed, thresholds.expectedLunaComputed, 0.01),
      lheAbsClose(extractor.solComputed, thresholds.expectedSolComputed, 0.01),
      lheAbsClose(extractor.deltaComputed, thresholds.expectedDeltaComputed, 0.01),
      extractor.lunaPrinted === thresholds.expectedLunaPrinted,
      extractor.solPrinted === thresholds.expectedSolPrinted,
      extractor.deltaPrinted === thresholds.expectedDeltaPrinted,
      lheAbsClose(extractor.delta42, thresholds.expectedDelta42, 0.01),
      lheAbsClose(extractor.delta43, thresholds.expectedDelta43, 0.01),
      lheAbsClose(extractor.delta44, thresholds.expectedDelta44, 0.01),
      extractor.lunaSpread === thresholds.expectedLunaSpread,
      extractor.solSpread === thresholds.expectedSolSpread,
      extractor.solSpread - extractor.lunaSpread >= thresholds.minSpreadDeltaGap,
      extractor.deltaPrinted < 0,
      extractor.solPrinted < extractor.lunaPrinted,
      extractor.delta42 > 0,
      extractor.delta43 < 0,
      extractor.maxResidual <= thresholds.maxExtractorResidual,
    ].every(Boolean),
    auditConstantsHold: [
      audit.eventsAudited >= thresholds.expectedEventsAuditedMin,
      audit.compactionsMin >= thresholds.expectedCompactionsMin,
      audit.helpfulProgressPct >= thresholds.expectedHelpfulProgressPctMin,
      audit.rolloutsAudited === thresholds.expectedRolloutsAudited,
      audit.controlProbePct === thresholds.expectedControlProbePct,
      audit.rewardLeakRuns === thresholds.expectedRewardLeakRuns,
      audit.rewardLeakTotal === thresholds.expectedRewardLeakTotal,
      lheAbsClose(audit.rewardLeakPct, thresholds.expectedRewardLeakPct, 0.01),
      audit.ruleReadTasks === thresholds.expectedRuleReadTasks,
      audit.ruleReadTotal === thresholds.expectedRuleReadTotal,
      lheAbsClose(audit.ruleReadPct, thresholds.expectedRuleReadPct, 0.01),
      audit.surveyUsers === thresholds.expectedSurveyUsers,
    ].every(Boolean),
    compactionNoDecline: [
      audit.compactionDeclineObserved === thresholds.expectCompactionDecline,
      audit.surveyTopFailure === LHE_SURVEY_TOP_FAILURE,
      audit.compactionsMin >= thresholds.expectedCompactionsMin,
      audit.helpfulProgressPct >= thresholds.expectedHelpfulProgressPctMin,
    ].every(Boolean),
    costProfileQuantified: [
      cost.maxResidual <= thresholds.maxCostResidual,
      lheAbsClose(cost.controlInputK, thresholds.expectedControlInputK, thresholds.maxCostResidual),
      lheAbsClose(cost.iclInputK, thresholds.expectedIclInputK, thresholds.maxCostResidual),
      lheAbsClose(cost.fileInputK, thresholds.expectedFileInputK, thresholds.maxCostResidual),
      lheAbsClose(cost.mem0InputK, thresholds.expectedMem0InputK, thresholds.maxCostResidual),
      lheAbsClose(cost.controlOutputK, thresholds.expectedControlOutputK, thresholds.maxCostResidual),
      lheAbsClose(cost.iclOutputK, thresholds.expectedIclOutputK, thresholds.maxCostResidual),
      lheAbsClose(cost.fileOutputK, thresholds.expectedFileOutputK, thresholds.maxCostResidual),
      lheAbsClose(cost.mem0OutputK, thresholds.expectedMem0OutputK, thresholds.maxCostResidual),
      lheAbsClose(cost.iclInputRatio, thresholds.expectedIclInputRatio, thresholds.maxCostResidual),
      lheAbsClose(cost.fileInputRatio, thresholds.expectedFileInputRatio, thresholds.maxCostResidual),
      lheAbsClose(cost.mem0InputRatio, thresholds.expectedMem0InputRatio, thresholds.maxCostResidual),
      lheAbsClose(cost.iclOutputRatio, thresholds.expectedIclOutputRatio, thresholds.maxCostResidual),
      lheAbsClose(cost.fileOutputRatio, thresholds.expectedFileOutputRatio, thresholds.maxCostResidual),
      lheAbsClose(cost.mem0OutputRatio, thresholds.expectedMem0OutputRatio, thresholds.maxCostResidual),
      cost.iclInputRatio >= thresholds.minIclInputRatio,
      cost.fileInputRatio <= thresholds.maxFileInputRatio,
      cost.mem0InputRatio <= thresholds.maxMem0InputRatio,
    ].every(Boolean),
    replayControlMissesLessons: [
      replay.episodes === thresholds.expectedReplayEpisodes,
      replay.policies === thresholds.expectedReplayPolicies,
      replay.needsLessonCount === thresholds.expectedReplayLessons,
      replay.errors.control === thresholds.expectedReplayControlErrors,
      replay.controlMatchesLessons,
    ].every(Boolean),
    replayMemoryPoliciesFailOnStale: [
      replay.staleCount === thresholds.expectedReplayStale,
      replay.shiftCount === thresholds.expectedReplayShift,
      replay.errors.mem0AppendOnly === thresholds.expectedReplayMem0Errors,
      replay.mem0MatchesStale,
      replay.errors.icl === thresholds.expectedReplayIclErrors,
      replay.iclMatchesStaleAndShift,
    ].every(Boolean),
    replayReuseBlindFailsExceptions: [
      replay.exceptionCount === thresholds.expectedReplayException,
      replay.errors.fileReuseBlind === thresholds.expectedReplayFileErrors,
      replay.fileCoversShiftOrException,
    ].every(Boolean),
    replayScopedAndDetailedClean: [
      replay.detailCount === thresholds.expectedReplayDetail,
      replay.errors.nativeHarness === thresholds.expectedReplayNativeErrors,
      replay.nativeMatchesStaleShiftNoDetail,
      replay.errors.scopedRecheck === thresholds.expectedReplayScopedErrors,
      replay.scopedClean,
      replay.fullErrors === 0,
      replay.uniqueSignatures === thresholds.expectedReplaySignatures,
      replay.ablationMin === thresholds.minReplayAblation,
      replay.ablationMax === thresholds.maxReplayAblation,
    ].every(Boolean),
  };
  const replicationVerified = Object.values(cores).every(Boolean);
  const verdict: LheVerdict = { ...cores, replicationVerified };
  const dimensions: LheDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason: 'recomputes suite composition, comparison-flag counts, main-vs-detail residuals, seed variance, token and harm ratios, suite deltas, lesson gaps, marathon oracle/binary/Best-of-N comparisons, seed-case ranges, extractor ablation, audit constants, cost ratios and the 12-episode replay from the committed fixture; no model or generator call',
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
      reason: 'the 12-episode replay is a deterministic synthetic memory-reuse state machine, not a run of DejaVuBench, its six suites or its nine models',
    },
  ];
  return {
    schema: LHE_GATE_SCHEMA,
    metric: LHE_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      main,
      variance,
      efficiency,
      icl,
      fileStore,
      lessonGaps,
      marathon,
      seedCases,
      extractor,
      audit,
      cost,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The 12-episode replay is a deterministic synthetic memory-reuse state machine, not the DejaVuBench suites or a run of the seven main or nine total models.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'Per-cell token readings exclude mem0 extractor LLM calls and carry no currency claim; the gate compares input and output tokens only.',
      'Table 13 seed-44 delta is printed as -5.2 while 49.3 - 54.6 = -5.3; the gate pins the computed -5.3 and records the 0.1 residual against the printed value.',
      'Replay policy error rules encode the qualitative findings (append-only stale reuse, blind reuse across policy shifts and exceptions, detail-dependent native feedback) and are not empirical agent outcomes.',
    ],
  };
}

export function checkLongHorizonExperienceGate(record: unknown, input: unknown): LheRecord {
  const validated = buildLongHorizonExperienceGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as LheRecord;
}

export const LHE_VERDICT_LINES: readonly { readonly key: keyof LheCore; readonly label: string }[] = [
  { key: 'datasetCompositionReconciles', label: 'dataset composition reconciles' },
  { key: 'benchmarkComparisonReconciles', label: 'benchmark comparison reconciles' },
  { key: 'mainTableRoundsDetail', label: 'main table rounds detail' },
  { key: 'seedVarianceExplodes', label: 'seed variance explodes with memory' },
  { key: 'memoryEfficiencyNotSuccess', label: 'memory efficiency not success' },
  { key: 'efficiencyHarmCounted', label: 'efficiency harm counted' },
  { key: 'iclTokensInflate', label: 'ICL tokens inflate' },
  { key: 'fileStoreApiCollapse', label: 'file store API collapse' },
  { key: 'lessonGapTableReconciles', label: 'lesson gap table reconciles' },
  { key: 'lessonGapHeterogeneous', label: 'lesson gap heterogeneous' },
  { key: 'marathonFeedbackDetailMatters', label: 'marathon feedback detail matters' },
  { key: 'marathonRetentionNotRetry', label: 'marathon retention not retry' },
  { key: 'seedCaseVarianceReconciles', label: 'seed case variance reconciles' },
  { key: 'seedCaseStaleAndSpecific', label: 'seed case stale and specific' },
  { key: 'extractorCapabilityMinor', label: 'extractor capability minor' },
  { key: 'auditConstantsHold', label: 'audit constants hold' },
  { key: 'compactionNoDecline', label: 'compaction no decline' },
  { key: 'costProfileQuantified', label: 'cost profile quantified' },
  { key: 'replayControlMissesLessons', label: 'replay control misses lessons' },
  { key: 'replayMemoryPoliciesFailOnStale', label: 'replay memory policies fail on stale' },
  { key: 'replayReuseBlindFailsExceptions', label: 'replay reuse blind fails exceptions' },
  { key: 'replayScopedAndDetailedClean', label: 'replay scoped and detailed clean' },
];

export function longHorizonExperienceGateLines(record: LheRecord): string[] {
  const reading = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: suites=${reading.dataset.suites} cross=${reading.dataset.crossTaskSuites}/${reading.dataset.crossAttemptSuites} ` +
    `tasks=${reading.dataset.tasksTotal} core=${reading.dataset.tasksCore} interruptions=${reading.dataset.interruptions} ` +
    `crossTasks=${reading.dataset.crossTaskTasks}/${reading.dataset.crossAttemptTasks} ` +
    `streamM=${reading.dataset.streamMinM}-${reading.dataset.streamMaxM} seeds=${reading.dataset.seeds} ` +
    `attempts=${reading.dataset.maxAttempts} compaction=${reading.dataset.compactionPct} topK=${reading.dataset.topKNotes} ` +
    `models=${reading.dataset.mainModels}/${reading.dataset.marathonModels}/${reading.dataset.modelsTotal} ` +
    `comparison=${reading.dataset.comparisonRows}/${reading.dataset.priorRows} ` +
    `prior=${reading.dataset.priorAgentic}/${reading.dataset.priorOnline}/${reading.dataset.priorCrossTask}/${reading.dataset.priorCrossAttempt} ` +
    `scales=${reading.dataset.priorSpecifiedScales}/${reading.dataset.priorMaxTokenScaleK}/${reading.dataset.dejavuMinTokenScaleK}-${reading.dataset.dejavuMaxTokenScaleK} ` +
    `flags=${reading.dataset.dejavuFlags}`,
  );
  lines.push(
    `main: rows=${reading.main.mainRows} detail=${reading.main.detailSuites}x${reading.main.detailRowsPerSuite} ` +
    `models=${reading.main.mainModels}/${reading.main.detailModels} arms=${reading.main.mainArms}/${reading.main.detailArms} ` +
    `maxResidual=${reading.main.maxResidual}`,
  );
  lines.push(
    `variance: memoryCells=${reading.variance.memoryCells} controlCells=${reading.variance.controlCells} ` +
    `maxStd=${reading.variance.maxMemoryStd}/${reading.variance.maxControlStd} ratio=${reading.variance.stdRatio} ` +
    `overTen=${reading.variance.memoryCellsOverTen} controlAtFive=${reading.variance.controlCellsAtFive}`,
  );
  lines.push(
    `efficiency: cells=${reading.efficiency.cells} delta=${reading.efficiency.iclAvgDelta}/${reading.efficiency.fileAvgDelta}/${reading.efficiency.mem0AvgDelta} ` +
    `wins=${reading.efficiency.iclWins}/${reading.efficiency.fileWins}/${reading.efficiency.mem0Wins} ` +
    `input=${reading.efficiency.iclInputRatio}/${reading.efficiency.fileInputRatio}/${reading.efficiency.mem0InputRatio} ` +
    `output=${reading.efficiency.iclOutputRatio}/${reading.efficiency.fileOutputRatio}/${reading.efficiency.mem0OutputRatio} ` +
    `eff=${reading.efficiency.iclEff}/${reading.efficiency.fileEff}/${reading.efficiency.mem0Eff} ` +
    `harm=${reading.efficiency.iclHarm}/${reading.efficiency.fileHarm}/${reading.efficiency.mem0Harm} ` +
    `range=${reading.efficiency.iclMinDelta}..${reading.efficiency.iclMaxDelta}/` +
    `${reading.efficiency.fileMinDelta}..${reading.efficiency.fileMaxDelta}/` +
    `${reading.efficiency.mem0MinDelta}..${reading.efficiency.mem0MaxDelta}`,
  );
  lines.push(
    `icl: dab=${reading.icl.dabControl}/${reading.icl.dabIcl}/${reading.icl.dabDelta}/${reading.icl.ratioDab} ` +
    `pol=${reading.icl.polControl}/${reading.icl.polIcl}/${reading.icl.polDelta}/${reading.icl.ratioPol} ` +
    `api=${reading.icl.apiControl}/${reading.icl.apiIcl}/${reading.icl.apiDelta}/${reading.icl.ratioApi} ` +
    `avgDelta=${reading.icl.avgDelta} residual=${reading.icl.maxResidual}`,
  );
  lines.push(
    `fileStore: dab=${reading.fileStore.dabFile}/${reading.fileStore.dabDelta}/${reading.fileStore.ratioDab} ` +
    `pol=${reading.fileStore.polFile}/${reading.fileStore.polDelta}/${reading.fileStore.ratioPol} ` +
    `api=${reading.fileStore.apiFile}/${reading.fileStore.apiDrop}/${reading.fileStore.ratioApi} ` +
    `harm=${reading.fileStore.harm} eff=${reading.fileStore.eff} residual=${reading.fileStore.maxResidual}`,
  );
  lines.push(
    `lessonGaps: rows=${reading.lessonGaps.rows} means=${reading.lessonGaps.fileControlMean}/` +
    `${reading.lessonGaps.mem0ControlMean}/${reading.lessonGaps.mem0FileMean} ` +
    `posModels=${reading.lessonGaps.fileControlPosModels}/${reading.lessonGaps.mem0ControlPosModels}/${reading.lessonGaps.mem0FilePosModels} ` +
    `seeds=${reading.lessonGaps.fileControlSeeds}/${reading.lessonGaps.mem0ControlSeeds}/${reading.lessonGaps.mem0FileSeeds} ` +
    `residual=${reading.lessonGaps.maxResidual}`,
  );
  lines.push(
    `marathon: models=${reading.marathon.models} avg=${reading.marathon.fileOracleAvg}/${reading.marathon.fileBinaryAvg}/` +
    `${reading.marathon.iclOracleAvg}/${reading.marathon.iclBinaryAvg}/${reading.marathon.bonAvg} ` +
    `gains=${reading.marathon.fileOracleBinaryGain}/${reading.marathon.iclOracleBinaryGain} ` +
    `minGain=${reading.marathon.minOracleGain} oraclePos=${reading.marathon.oraclePositiveCells} ` +
    `bonWins=${reading.marathon.fileBinaryBonWins}/${reading.marathon.fileOracleBonWins}/${reading.marathon.iclOracleBonWins} ` +
    `ties=${reading.marathon.fileBinaryBonTies}/${reading.marathon.fileOracleBonTies} ` +
    `bonAvg=${reading.marathon.fileBinaryBonAvg}/${reading.marathon.fileOracleBonAvg} ` +
    `tokensLower=${reading.marathon.fileOracleTokensLower}/${reading.marathon.fileBinaryTokensLower} ` +
    `residual=${reading.marathon.maxResidual}`,
  );
  lines.push(
    `seedCases: cases=${reading.seedCases.cases} arms=${reading.seedCases.armsPerCase} seeds=${reading.seedCases.seedsPerCase} ` +
    `fees=${reading.seedCases.feesFileRange}/${reading.seedCases.feesMem0Range}/${reading.seedCases.feesIclRange}/${reading.seedCases.feesControlRange} ` +
    `feeIds=${reading.seedCases.feeIdsFileRange}/${reading.seedCases.feeIdsMem0Range}/${reading.seedCases.feeIdsIclRange}/${reading.seedCases.feeIdsControlRange} ` +
    `rebate=${reading.seedCases.rebateFileRange}/${reading.seedCases.rebateMem0Range}/${reading.seedCases.rebateIclRange}/${reading.seedCases.rebateControlRange} ` +
    `max=${reading.seedCases.maxFileRange}/${reading.seedCases.maxMem0Range}/${reading.seedCases.maxIclRange}/${reading.seedCases.maxControlRange} ` +
    `means=${reading.seedCases.fileRangeMean}/${reading.seedCases.mem0RangeMean}/${reading.seedCases.controlRangeMean} ` +
    `iclZero=${reading.seedCases.iclZeroRangeCases} memoryPos=${reading.seedCases.memoryPositiveRangeCases}`,
  );
  lines.push(
    `extractor: seeds=${reading.extractor.seeds} computed=${reading.extractor.lunaComputed}/${reading.extractor.solComputed}/${reading.extractor.deltaComputed} ` +
    `printed=${reading.extractor.lunaPrinted}/${reading.extractor.solPrinted}/${reading.extractor.deltaPrinted} ` +
    `deltas=${reading.extractor.delta42}/${reading.extractor.delta43}/${reading.extractor.delta44} ` +
    `spread=${reading.extractor.lunaSpread}/${reading.extractor.solSpread} residual=${reading.extractor.maxResidual}`,
  );
  lines.push(
    `audit: events=${reading.audit.eventsAudited} compactions=${reading.audit.compactionsMin} ` +
    `helpful=${reading.audit.helpfulProgressPct} rollouts=${reading.audit.rolloutsAudited} ` +
    `probe=${reading.audit.controlProbePct} leak=${reading.audit.rewardLeakRuns}/${reading.audit.rewardLeakTotal}/${reading.audit.rewardLeakPct} ` +
    `ruleRead=${reading.audit.ruleReadTasks}/${reading.audit.ruleReadTotal}/${reading.audit.ruleReadPct} ` +
    `survey=${reading.audit.surveyUsers} decline=${reading.audit.compactionDeclineObserved} topFailure=${reading.audit.surveyTopFailure}`,
  );
  lines.push(
    `cost: inputK=${reading.cost.controlInputK}/${reading.cost.iclInputK}/${reading.cost.fileInputK}/${reading.cost.mem0InputK} ` +
    `outputK=${reading.cost.controlOutputK}/${reading.cost.iclOutputK}/${reading.cost.fileOutputK}/${reading.cost.mem0OutputK} ` +
    `inputRatio=${reading.cost.iclInputRatio}/${reading.cost.fileInputRatio}/${reading.cost.mem0InputRatio} ` +
    `outputRatio=${reading.cost.iclOutputRatio}/${reading.cost.fileOutputRatio}/${reading.cost.mem0OutputRatio} ` +
    `residual=${reading.cost.maxResidual}`,
  );
  lines.push(
    `replay: episodes=${reading.replay.episodes} policies=${reading.replay.policies} ` +
    `errors=${reading.replay.errors.control}/${reading.replay.errors.icl}/${reading.replay.errors.fileReuseBlind}/` +
    `${reading.replay.errors.mem0AppendOnly}/${reading.replay.errors.nativeHarness}/${reading.replay.errors.scopedRecheck} ` +
    `ablation=${reading.replay.ablationMin}-${reading.replay.ablationMax} full=${reading.replay.fullErrors} ` +
    `signatures=${reading.replay.uniqueSignatures} counts=${reading.replay.needsLessonCount}/${reading.replay.staleCount}/` +
    `${reading.replay.shiftCount}/${reading.replay.exceptionCount}/${reading.replay.detailCount}`,
  );
  for (const entry of LHE_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

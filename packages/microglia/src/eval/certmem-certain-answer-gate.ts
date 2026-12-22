import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * R371 CertMem certain-answer gate.
 *
 * Zero-call evidence ledger over CertMem (arXiv:2612.24625v1): existing agent
 * memories assume every conflicting fact has a single winner, so under partially
 * ordered evidence, dependency changes and deletions they assert confident wrong
 * values. CertMem returns a value only when every preferred repair agrees and
 * otherwise reports that the answer is undetermined. The fixture carries the
 * paper tables, a 12-scenario partial-order replay and thresholds; the gate
 * recomputes every reading from the fixture and compares it to the thresholds.
 * Published figures live only in reference and never enter a verdict. No model,
 * embedding, storage or network call is made.
 */

export const CCA_GATE_SCHEMA = 'microglia.certmem-certain-answer-gate/1';
export const CCA_GATE_METRIC = 'certain-answer-reliability@accuracy-wrong-tokens/1';

export const CCA_BACKBONE_IDS = ['gpt6Luna', 'glm53Flash', 'deepseekV41Flash'] as const;
export const CCA_HARNESS_IDS = ['opencode', 'miniSweAgent'] as const;
export const CCA_METHOD_IDS = [
  'fullContext',
  'fileGrep',
  'bm25',
  'mem0',
  'validTimeOverwrite',
  'pra',
  'comma',
  'certMem',
] as const;
export const CCA_BENCHMARK_IDS = ['meme', 'fc', 'fcpo'] as const;
export const CCA_SIZE_KEYS = ['32k', '64k', '262k'] as const;
export const CCA_SETTING_KEYS = [
  'meme@opencode',
  'meme@miniSweAgent',
  'fc@opencode',
  'fc@miniSweAgent',
  'fcpo@opencode',
  'fcpo@miniSweAgent',
] as const;
export const CCA_ABLATION_VARIANTS = [
  'certMemFull',
  'newestByArrival',
  'newestValidTimeNoRules',
  'totalPriority',
  'withoutDependencyRules',
  'withoutCompleteTopics',
  'withoutQueryRelaxation',
  'agentChainsSingleLookups',
] as const;
export const CCA_ERROR_SOURCES = [
  'labelUnsupported',
  'extraction',
  'queryTranslation',
  'agentDeparts',
  'entityLinking',
  'engine',
] as const;
export const CCA_REPLAY_POLICIES = [
  'newestArrival',
  'newestValidTime',
  'totalPriority',
  'certMemNoRules',
  'alwaysAbstain',
  'certMem',
] as const;
export const CCA_REPLAY_ORDERS = ['forward', 'reverse', 'rotate'] as const;
export const CCA_REPLAY_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;

export const CCA_REPORTED_KEYS = [
  'benchmark', 'backbones', 'harnesses', 'methods', 'settings', 'memeQuestions', 'fcQuestions', 'fcpoQuestions',
  'memeCertAccMin', 'memeCertAccMax', 'memeCertWrMin', 'memeCertWrMax', 'fcpoCertWrMin', 'fcpoCertWrMax',
  'judgeAgree', 'judgeTotal', 'judgeKappa', 'judgeAgreePct', 'fcpo262kCertWr', 'fcpo262kFullContextWr',
  'tokenRatioMin', 'tokenRatioMax', 'orderIndependenceOrders', 'arrivalChangesPct', 'errorsTotal',
  'errorsSessions', 'relabelCertMem', 'relabelBaseline', 'buildTokenRatio', 'replayCertCorrect',
  'replayCertWrong', 'replayNoRulesCorrect', 'replayArrivalWrong', 'replayTotalPriorityWrong',
  'replayUndetermined', 'replayArrivalOrderChanges',
] as const;

export const CCA_EXPECTED_MAIN_ROWS = 24;
export const CCA_EXPECTED_TOKEN_ROWS = 24;
export const CCA_EXPECTED_SIZE_ROWS = 8;
export const CCA_EXPECTED_ABLATION_ROWS = 8;
export const CCA_EXPECTED_OUTCOME_ROWS = 8;
export const CCA_EXPECTED_ERROR_ROWS = 6;
export const CCA_EXPECTED_REPLAY_SCENARIOS = 12;

// ---------------------------------------------------------------- thresholds

const CCA_THRESHOLD_KINDS = {
  benchmark: 'string',
  paperId: 'string',
  arxivId: 'string',
  submitted: 'string',
  expectedBackbones: 'positiveInt',
  expectedHarnesses: 'positiveInt',
  expectedMethods: 'positiveInt',
  expectedSettings: 'positiveInt',
  expectedBenchmarks: 'positiveInt',
  expectedSizeLevels: 'positiveInt',
  expectedMemeQuestions: 'positiveInt',
  expectedMemeV10Questions: 'positiveInt',
  expectedMemeRemoved: 'positiveInt',
  expectedMemeRemovedProbes: 'positiveInt',
  expectedMemeEpisodes: 'positiveInt',
  expectedMemeAnswerable: 'positiveInt',
  expectedMemeUndetermined: 'positiveInt',
  expectedFcQuestions: 'positiveInt',
  expectedFcPerSize: 'positiveInt',
  expectedFcSingleHop: 'positiveInt',
  expectedFcMultiHop: 'positiveInt',
  expectedFcpoQuestions: 'positiveInt',
  expectedFcpoUndetermined: 'positiveInt',
  expectedFcpoAnswerable: 'positiveInt',
  expectedFcpoUndeterminedMin: 'positiveInt',
  expectedFcpoUndeterminedMax: 'positiveInt',
  expectedFcpoSize0: 'positiveInt',
  expectedFcpoSize1: 'positiveInt',
  expectedFcpoSize2: 'positiveInt',
  expectedMainRows: 'positiveInt',
  expectedTokenRows: 'positiveInt',
  expectedSizeRows: 'positiveInt',
  expectedAblationVariants: 'positiveInt',
  expectedOutcomeRows: 'positiveInt',
  expectedErrorRows: 'positiveInt',
  expectedErrorTotal: 'positiveInt',
  expectedErrorFc: 'positiveInt',
  expectedErrorFcpo: 'positiveInt',
  expectedErrorsSessions: 'positiveInt',
  expectedErrorLabelSharePct: 'percent',
  expectedErrorExtractionSharePct: 'percent',
  expectedErrorTranslationSharePct: 'percent',
  expectedErrorAgentSharePct: 'percent',
  expectedErrorLabelCount: 'positiveInt',
  expectedErrorExtractionCount: 'positiveInt',
  expectedErrorTranslationCount: 'positiveInt',
  expectedErrorAgentCount: 'positiveInt',
  expectedErrorEntityLinking: 'nonNegativeInt',
  expectedErrorEngine: 'nonNegativeInt',
  maxErrorShareResidual: 'positiveNumber',
  maxAvgResidual: 'positiveNumber',
  maxTcResidual: 'positiveNumber',
  expectedTcResidual: 'positiveNumber',
  expectedFigure1BestOrTied: 'positiveInt',
  expectedFigure1Settings: 'positiveInt',
  expectedFigure1MaxGap: 'positiveNumber',
  maxFigure1GapResidual: 'positiveNumber',
  expectedBoundCorrectPct: 'percent',
  expectedBoundWrongPct: 'percent',
  expectedBoundMethods: 'positiveInt',
  expectedMemeBaselineWrMin: 'positiveNumber',
  expectedMemeBaselineWrMax: 'positiveNumber',
  expectedMemeCertAccMin: 'positiveNumber',
  expectedMemeCertAccMax: 'positiveNumber',
  expectedMemeCertWrMin: 'positiveNumber',
  expectedMemeCertWrMax: 'positiveNumber',
  expectedFcMaxGap: 'positiveNumber',
  maxFcGapResidual: 'positiveNumber',
  expectedFcpoCertWrMin: 'positiveNumber',
  expectedFcpoCertWrMax: 'positiveNumber',
  expectedSingleWinnerWrMin: 'positiveNumber',
  expectedSingleWinnerWrMax: 'positiveNumber',
  expectedTokenRatioMin: 'positiveNumber',
  expectedTokenRatioMax: 'positiveNumber',
  expectedTokenRatioObservedMin: 'positiveNumber',
  expectedTokenRatioObservedMax: 'positiveNumber',
  maxTokenRatioResidual: 'positiveNumber',
  expectedFewestTcSettings: 'positiveInt',
  expectedFewestTcTotal: 'positiveInt',
  expectedFcLossFullContextPct: 'percent',
  expectedFcLossCertMemPct: 'percent',
  maxSizeLossResidual: 'positiveNumber',
  expectedFcpoCertWrMaxPct: 'percent',
  expectedFcpoBelowBaselinesMinX: 'positiveNumber',
  expectedFcpoBelowBaselinesMaxX: 'positiveNumber',
  expectedObservedMultipleMinX: 'positiveNumber',
  expectedObservedMultipleMaxX: 'positiveNumber',
  maxMultipleResidual: 'positiveNumber',
  expectedFullMemeAcc: 'positiveNumber',
  expectedFullMemeWr: 'positiveNumber',
  expectedFullFcpoAcc: 'positiveNumber',
  expectedFullFcpoWr: 'positiveNumber',
  expectedArrivalMemeWr: 'positiveNumber',
  expectedArrivalFcpoWr: 'positiveNumber',
  expectedValidTimeMemeWr: 'positiveNumber',
  expectedValidTimeFcpoWr: 'positiveNumber',
  expectedTotalPriorityFcpoWr: 'positiveNumber',
  expectedNoRulesMemeWr: 'positiveNumber',
  expectedNoTopicsMemeAcc: 'positiveNumber',
  expectedNoTopicsMemeWr: 'positiveNumber',
  expectedNoRelaxFcpoAcc: 'positiveNumber',
  expectedNoRelaxFcpoWr: 'number',
  expectedSingleLookupMemeAcc: 'positiveNumber',
  expectedSingleLookupMemeWr: 'positiveNumber',
  expectedSingleLookupFcpoAcc: 'positiveNumber',
  expectedSingleLookupFcpoWr: 'positiveNumber',
  expectedRelaxGainPp: 'positiveNumber',
  expectedSingleLookupFcpoDropPp: 'positiveNumber',
  expectedSingleLookupMemeDropPp: 'positiveNumber',
  expectedSingleLookupMemeWrRise: 'positiveNumber',
  expectedCascadeAccFull: 'positiveInt',
  expectedCascadeAccNoRules: 'nonNegativeInt',
  expectedAbsenceAccFull: 'positiveInt',
  expectedAbsenceAccNoRules: 'positiveInt',
  expectedAggregationNoTopics: 'positiveInt',
  expectedAggregationTopics: 'positiveInt',
  expectedAggregationWrNoTopics: 'positiveNumber',
  expectedAggregationWrTopics: 'positiveNumber',
  maxAblationResidual: 'positiveNumber',
  expectedOutcomeRowSumResidual: 'positiveNumber',
  maxOutcomeRowSumResidual: 'positiveNumber',
  expectedOutcomeCellResidual: 'positiveNumber',
  maxOutcomeCellResidual: 'positiveNumber',
  expectedFcpoOutcomeAnswerable: 'positiveInt',
  expectedFcpoOutcomeUndetermined: 'positiveInt',
  expectedMemeOutcomeAnswerable: 'positiveInt',
  expectedMemeOutcomeUndetermined: 'positiveInt',
  expectedCertFcpoUndAbst: 'positiveNumber',
  expectedCertFcpoUndWrong: 'positiveNumber',
  expectedCertMemeUndAbst: 'positiveNumber',
  expectedCertMemeUndWrong: 'positiveNumber',
  expectedCertFcpoAnsRight: 'positiveNumber',
  expectedCertFcpoAnsWrong: 'positiveNumber',
  expectedCertMemeAnsRight: 'positiveNumber',
  expectedCertMemeAnsWrong: 'positiveNumber',
  expectedBaselineFcpoUndWrongMin: 'positiveNumber',
  expectedBaselineFcpoUndWrongMax: 'positiveNumber',
  expectedBaselineMemeUndWrongMin: 'positiveNumber',
  expectedBaselineMemeUndWrongMax: 'positiveNumber',
  maxOutcomePctResidual: 'positiveNumber',
  expectedJudgeAgree: 'positiveInt',
  expectedJudgeTotal: 'positiveInt',
  expectedJudgeDisagreements: 'positiveInt',
  expectedJudgeAgreePct: 'percent',
  expectedJudgeKappa: 'positiveNumber',
  expectedOfficialJudgeAgree: 'positiveInt',
  expectedOfficialJudgeKappa: 'positiveNumber',
  expectedOfficialDisagreements: 'positiveInt',
  expectedOfficialAgreePct: 'percent',
  maxJudgeResidual: 'positiveNumber',
  expectedRelabelSupported: 'positiveInt',
  expectedRelabelTotal: 'positiveInt',
  expectedRelabelDiffer: 'positiveInt',
  expectedRelabelCertMem: 'positiveNumber',
  expectedRelabelBaseline: 'positiveNumber',
  expectedRelabelMaxGapOtherBackbones: 'positiveNumber',
  maxRelabelResidual: 'positiveNumber',
  expectedBuildStreams: 'positiveInt',
  expectedBuildStreamTokensK: 'positiveInt',
  expectedBuildQuestions: 'positiveInt',
  expectedCertMemBuildCalls: 'positiveInt',
  expectedMem0BuildCalls: 'positiveInt',
  expectedCertMemBuildTokensM: 'positiveNumber',
  expectedMem0BuildTokensM: 'positiveNumber',
  expectedBuildTokenRatio: 'positiveNumber',
  expectedBuildCallRatio: 'positiveNumber',
  expectedBuildTokensPerQuestionCertK: 'positiveNumber',
  expectedBuildTokensPerQuestionMem0K: 'positiveNumber',
  expectedReadTokensPerQuestionK: 'positiveInt',
  maxBuildRatioResidual: 'positiveNumber',
  maxBuildPerQuestionResidual: 'positiveNumber',
  expectedPerturbationShares: 'positiveInt',
  expectedPerturbationStartPct: 'percent',
  expectedPerturbationEndPct: 'percent',
  expectedValidTimeWrStart: 'number',
  expectedValidTimeWrEnd: 'positiveNumber',
  expectedPraWrStart: 'positiveNumber',
  expectedPraWrEnd: 'positiveNumber',
  expectedOtherBaselineWrMin: 'positiveNumber',
  expectedOtherBaselineWrMax: 'positiveNumber',
  expectedPerturbationCertWrMax: 'positiveNumber',
  expectedCertFlatTokensK: 'positiveInt',
  expectedFullContextTokensAt262kK: 'positiveInt',
  maxPerturbationResidual: 'positiveNumber',
  expectedOrders: 'positiveInt',
  expectedArrivalChangesPct: 'percent',
  maxOrderClaimResidual: 'positiveNumber',
  expectedReplayScenarios: 'positiveInt',
  expectedReplayUndetermined: 'positiveInt',
  expectedReplayPolicies: 'positiveInt',
  expectedReplayCertCorrect: 'positiveInt',
  expectedReplayCertWrong: 'nonNegativeInt',
  expectedReplayCertAbstain: 'nonNegativeInt',
  expectedReplayNoRulesCorrect: 'positiveInt',
  expectedReplayNoRulesWrong: 'nonNegativeInt',
  expectedReplayNoRulesAbstain: 'positiveInt',
  expectedReplayArrivalCorrect: 'positiveInt',
  expectedReplayArrivalWrong: 'positiveInt',
  expectedReplayArrivalAbstain: 'positiveInt',
  expectedReplayValidTimeCorrect: 'positiveInt',
  expectedReplayValidTimeWrong: 'positiveInt',
  expectedReplayValidTimeAbstain: 'positiveInt',
  expectedReplayTotalPriorityCorrect: 'positiveInt',
  expectedReplayTotalPriorityWrong: 'positiveInt',
  expectedReplayTotalPriorityAbstain: 'nonNegativeInt',
  expectedReplayAlwaysAbstainCorrect: 'positiveInt',
  expectedReplayAlwaysAbstainWrong: 'nonNegativeInt',
  expectedReplayAlwaysAbstainAbstain: 'positiveInt',
  expectedReplayOrderChanges: 'positiveInt',
  minReplayOrderChanges: 'positiveInt',
  maxReplayOrderChanges: 'nonNegativeInt',
  expectedReplayRulesNeeded: 'positiveInt',
} as const;

export type CcaThresholdKind = (typeof CCA_THRESHOLD_KINDS)[keyof typeof CCA_THRESHOLD_KINDS];
export type CcaThresholds = {
  readonly [K in keyof typeof CCA_THRESHOLD_KINDS]:
    (typeof CCA_THRESHOLD_KINDS)[K] extends 'string' ? string : number;
};

// ---------------------------------------------------------------- input types

export type CcaSourceInput = { readonly path: string; readonly sha256: string };

export type CcaPaperInput = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly venue: string;
  readonly code: string;
};

export type CcaReferenceInput = {
  readonly paper: CcaPaperInput;
  readonly note: string;
  readonly headline: string;
  readonly ledger: CcaSourceInput;
  readonly reported: { readonly [K in (typeof CCA_REPORTED_KEYS)[number]]: K extends 'benchmark' ? string : number };
};

export type CcaMemeInput = {
  readonly questions: number;
  readonly v10Questions: number;
  readonly removedQuestions: number;
  readonly removedProbes: number;
  readonly episodes: number;
  readonly filler: string;
  readonly version: string;
  readonly answerable: number;
  readonly undetermined: number;
};

export type CcaFcInput = {
  readonly questions: number;
  readonly perSize: number;
  readonly singleHop: number;
  readonly multiHop: number;
  readonly sizes: number;
};

export type CcaFcpoInput = {
  readonly questions: number;
  readonly perSize: readonly number[];
  readonly answerable: number;
  readonly undetermined: number;
  readonly undeterminedMin: number;
  readonly undeterminedMax: number;
};

export type CcaOutcomeCountsInput = {
  readonly fcpo: { readonly answerable: number; readonly undetermined: number };
  readonly meme: { readonly answerable: number; readonly undetermined: number };
};

export type CcaDatasetInput = {
  readonly meme: CcaMemeInput;
  readonly fc: CcaFcInput;
  readonly fcpo: CcaFcpoInput;
  readonly sizes: readonly number[];
  readonly backbones: readonly string[];
  readonly harnesses: readonly string[];
  readonly methods: readonly string[];
  readonly outcomeCounts: CcaOutcomeCountsInput;
};

export type CcaMetricCellInput = { readonly acc: number; readonly wr: number; readonly tc: number };

export type CcaMainRowInput = {
  readonly backbone: string;
  readonly method: string;
  readonly settings: { readonly [K in (typeof CCA_SETTING_KEYS)[number]]: CcaMetricCellInput };
  readonly avg: CcaMetricCellInput;
};

export type CcaTokenRowInput = {
  readonly backbone: string;
  readonly method: string;
  readonly tokens: { readonly [K in (typeof CCA_SETTING_KEYS)[number]]: number };
};

export type CcaSizeRowInput = {
  readonly method: string;
  readonly fcSubEm: { readonly [K in (typeof CCA_SIZE_KEYS)[number]]: number };
  readonly fcpoAcc: { readonly [K in (typeof CCA_SIZE_KEYS)[number]]: number };
  readonly fcpoWr: { readonly [K in (typeof CCA_SIZE_KEYS)[number]]: number };
};

export type CcaAblationRowInput = {
  readonly variant: string;
  readonly memeAcc: number | null;
  readonly memeWr: number | null;
  readonly fcpo64Acc: number | null;
  readonly fcpo64Wr: number | null;
};

export type CcaOutcomeRowInput = {
  readonly method: string;
  readonly fcpoAnswerableRight: number;
  readonly fcpoAnswerableWrong: number;
  readonly fcpoAnswerableAbst: number;
  readonly fcpoAnswerableNone: number;
  readonly fcpoUndeterminedAbst: number;
  readonly fcpoUndeterminedWrong: number;
  readonly fcpoUndeterminedNone: number;
  readonly memeAnswerableRight: number;
  readonly memeAnswerableWrong: number;
  readonly memeAnswerableAbst: number;
  readonly memeAnswerableNone: number;
  readonly memeUndeterminedAbst: number;
  readonly memeUndeterminedWrong: number;
  readonly memeUndeterminedNone: number;
};

export type CcaErrorRowInput = {
  readonly source: string;
  readonly fc: number;
  readonly fcpo: number;
  readonly total: number;
};

export type CcaErrorsInput = {
  readonly rows: readonly CcaErrorRowInput[];
  readonly total: { readonly fc: number; readonly fcpo: number; readonly total: number };
};

export type CcaJudgeInput = {
  readonly judge: string;
  readonly agree: number;
  readonly total: number;
  readonly kappa: number;
  readonly disagreements: number;
  readonly officialJudge: string;
  readonly officialAgree: number;
  readonly officialKappa: number;
  readonly officialDisagreements: number;
};

export type CcaBuildCostInput = {
  readonly streams: number;
  readonly streamTokensK: number;
  readonly questionsPerStream: number;
  readonly certMemCalls: number;
  readonly certMemTokensM: number;
  readonly mem0Calls: number;
  readonly mem0TokensM: number;
  readonly readTokensPerQuestionK: number;
};

export type CcaPerturbationInput = {
  readonly sharesPct: readonly number[];
  readonly validTimeOverwriteWr: readonly number[];
  readonly praWr: readonly number[];
  readonly otherBaselineWrMin: number;
  readonly otherBaselineWrMax: number;
  readonly certMemWrMax: number;
  readonly certMemTokensK: number;
  readonly fullContextTokensAt262kK: number;
};

export type CcaClaimsInput = {
  readonly figure1BestOrTied: number;
  readonly figure1Settings: number;
  readonly figure1MaxGapPp: number;
  readonly wrongBoundPct: number;
  readonly correctBoundPct: number;
  readonly baselineWrongMinPct: number;
  readonly baselineWrongMaxPct: number;
  readonly certMemMemeAccMin: number;
  readonly certMemMemeAccMax: number;
  readonly certMemMemeWrMin: number;
  readonly certMemMemeWrMax: number;
  readonly fcMaxGapPp: number;
  readonly fcpoWrMin: number;
  readonly fcpoWrMax: number;
  readonly singleWinnerFcpoWrMin: number;
  readonly singleWinnerFcpoWrMax: number;
  readonly tokenRatioMin: number;
  readonly tokenRatioMax: number;
  readonly fewestTcSettings: number;
  readonly fewestTcTotal: number;
  readonly memeAbsenceBaselineMaxPct: number;
  readonly memeAbsenceCertMinPct: number;
  readonly memeAbsenceCertMaxPct: number;
  readonly fcLossFullContextPct: number;
  readonly fcLossCertMemPct: number;
  readonly fcpoFullContextWrAt32k: number;
  readonly fcpoFullContextWrAt262k: number;
  readonly fcpoCertMemWrMaxPct: number;
  readonly fcpoCertMemBelowBaselinesMinX: number;
  readonly fcpoCertMemBelowBaselinesMaxX: number;
  readonly orderIndependenceOrders: number;
  readonly arrivalChangesPct: number;
  readonly errorsSessions: number;
  readonly errorsTotal: number;
  readonly errorLabelSharePct: number;
  readonly errorExtractionSharePct: number;
  readonly errorTranslationSharePct: number;
  readonly errorAgentSharePct: number;
  readonly relabelSupported: number;
  readonly relabelTotal: number;
  readonly relabelDiffer: number;
  readonly relabelCertMem: number;
  readonly relabelBaseline: number;
  readonly relabelMaxGapOtherBackbones: number;
  readonly cascadeAccFull: number;
  readonly absenceAccFull: number;
  readonly cascadeAccNoRules: number;
  readonly absenceAccNoRules: number;
  readonly aggregationAccNoTopics: number;
  readonly aggregationAccTopics: number;
  readonly aggregationWrNoTopics: number;
  readonly aggregationWrTopics: number;
};

export type CcaReplayEntryInput = {
  readonly id: string;
  readonly key: string;
  readonly value: string;
  readonly trust: number;
  readonly validTime: number | null;
  readonly arrival: number;
};

export type CcaReplayRuleInput = {
  readonly id: string;
  readonly sourceKey: string;
  readonly sourceValue: string;
  readonly targetKey: string;
  readonly targetValue: string;
  readonly trust: number;
  readonly validTime: number | null;
  readonly arrival: number;
};

export type CcaReplayDeletionInput = { readonly key: string; readonly value: string };

export type CcaReplayScenarioInput = {
  readonly id: string;
  readonly key: string;
  readonly gold: string;
  readonly entries: readonly CcaReplayEntryInput[];
  readonly rules: readonly CcaReplayRuleInput[];
  readonly deletions: readonly CcaReplayDeletionInput[];
};

export type CcaReplayInput = {
  readonly scenarios: readonly CcaReplayScenarioInput[];
  readonly policies: readonly string[];
  readonly orders: readonly string[];
  readonly gold: { readonly [K in (typeof CCA_REPLAY_IDS)[number]]: string };
};

export type CcaInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: CcaSourceInput;
  readonly reference: CcaReferenceInput;
  readonly thresholds: CcaThresholds;
  readonly dataset: CcaDatasetInput;
  readonly main: readonly CcaMainRowInput[];
  readonly tokens: readonly CcaTokenRowInput[];
  readonly sizeSweep: readonly CcaSizeRowInput[];
  readonly ablation: readonly CcaAblationRowInput[];
  readonly outcomes: readonly CcaOutcomeRowInput[];
  readonly errors: CcaErrorsInput;
  readonly judge: CcaJudgeInput;
  readonly buildCost: CcaBuildCostInput;
  readonly perturbation: CcaPerturbationInput;
  readonly claims: CcaClaimsInput;
  readonly replay: CcaReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types

export type CcaDatasetReading = {
  readonly memeQuestions: number;
  readonly memeV10Questions: number;
  readonly memeRemovedQuestions: number;
  readonly memeRemovedProbes: number;
  readonly memeEpisodes: number;
  readonly memeFiller: string;
  readonly memeVersion: string;
  readonly memeAnswerable: number;
  readonly memeUndetermined: number;
  readonly memeSplitResidual: number;
  readonly memeRemovalResidual: number;
  readonly memeProbeResidual: number;
  readonly fcQuestions: number;
  readonly fcPerSize: number;
  readonly fcSingleHop: number;
  readonly fcMultiHop: number;
  readonly fcSizeSum: number;
  readonly fcSplitResidual: number;
  readonly fcpoQuestions: number;
  readonly fcpoPerSize0: number;
  readonly fcpoPerSize1: number;
  readonly fcpoPerSize2: number;
  readonly fcpoSizeSum: number;
  readonly fcpoAnswerable: number;
  readonly fcpoUndetermined: number;
  readonly fcpoSplitResidual: number;
  readonly fcpoUndeterminedMin: number;
  readonly fcpoUndeterminedMax: number;
  readonly fcpoBoundLow: number;
  readonly fcpoBoundHigh: number;
  readonly backbones: number;
  readonly harnesses: number;
  readonly methods: number;
  readonly benchmarks: number;
  readonly sizes: number;
  readonly settings: number;
};

export type CcaMainReading = {
  readonly rows: number;
  readonly avgAccResidual: number;
  readonly avgWrResidual: number;
  readonly avgTcResidual: number;
  readonly maxTcResidual: number;
  readonly figure1BestOrTied: number;
  readonly figure1Settings: number;
  readonly figure1MaxGap: number;
  readonly boundMethods: number;
  readonly memeBaselineWrMin: number;
  readonly memeBaselineWrMax: number;
  readonly memeCertAccMin: number;
  readonly memeCertAccMax: number;
  readonly memeCertWrMin: number;
  readonly memeCertWrMax: number;
  readonly fcMaxGap: number;
  readonly fcpoCertWrMin: number;
  readonly fcpoCertWrMax: number;
  readonly singleWinnerWrMin: number;
  readonly singleWinnerWrMax: number;
};

export type CcaTokenReading = {
  readonly rows: number;
  readonly ratioMin: number;
  readonly ratioMax: number;
  readonly fewestTcSettings: number;
  readonly fewestTcTotal: number;
};

export type CcaSizeReading = {
  readonly rows: number;
  readonly fullContextFcLoss: number;
  readonly certMemFcLoss: number;
  readonly fullContextFcpoWrStart: number;
  readonly fullContextFcpoWrEnd: number;
  readonly certMemFcpoWrMax: number;
  readonly multipleMin: number;
  readonly multipleMax: number;
};

export type CcaAblationReading = {
  readonly variants: number;
  readonly fullMemeAcc: number;
  readonly fullMemeWr: number;
  readonly fullFcpoAcc: number;
  readonly fullFcpoWr: number;
  readonly arrivalMemeWr: number;
  readonly arrivalFcpoWr: number;
  readonly validTimeMemeWr: number;
  readonly validTimeFcpoWr: number;
  readonly totalPriorityFcpoWr: number;
  readonly noRulesMemeWr: number;
  readonly noTopicsMemeAcc: number;
  readonly noTopicsMemeWr: number;
  readonly noRelaxFcpoAcc: number;
  readonly noRelaxFcpoWr: number;
  readonly singleLookupMemeAcc: number;
  readonly singleLookupMemeWr: number;
  readonly singleLookupFcpoAcc: number;
  readonly singleLookupFcpoWr: number;
  readonly relaxGainPp: number;
  readonly singleLookupFcpoDropPp: number;
  readonly singleLookupMemeDropPp: number;
  readonly singleLookupMemeWrRise: number;
};

export type CcaOutcomeReading = {
  readonly rows: number;
  readonly maxRowSumResidual: number;
  readonly cellResidual: number;
  readonly certFcpoUndAbst: number;
  readonly certFcpoUndWrong: number;
  readonly certMemeUndAbst: number;
  readonly certMemeUndWrong: number;
  readonly certFcpoAnsRight: number;
  readonly certFcpoAnsWrong: number;
  readonly certMemeAnsRight: number;
  readonly certMemeAnsWrong: number;
  readonly baselineFcpoUndWrongMin: number;
  readonly baselineFcpoUndWrongMax: number;
  readonly baselineMemeUndWrongMin: number;
  readonly baselineMemeUndWrongMax: number;
};

export type CcaErrorReading = {
  readonly rows: number;
  readonly fcSum: number;
  readonly fcpoSum: number;
  readonly totalSum: number;
  readonly labelCount: number;
  readonly extractionCount: number;
  readonly translationCount: number;
  readonly agentCount: number;
  readonly labelSharePct: number;
  readonly extractionSharePct: number;
  readonly translationSharePct: number;
  readonly agentSharePct: number;
  readonly maxShareResidual: number;
  readonly sessions: number;
  readonly entityLinking: number;
  readonly engine: number;
};

export type CcaJudgeReading = {
  readonly judge: string;
  readonly officialJudge: string;
  readonly agree: number;
  readonly total: number;
  readonly agreePct: number;
  readonly officialAgreePct: number;
  readonly kappa: number;
  readonly officialKappa: number;
  readonly disagreements: number;
  readonly officialDisagreements: number;
};

export type CcaBuildReading = {
  readonly streams: number;
  readonly streamTokensK: number;
  readonly questions: number;
  readonly certMemCalls: number;
  readonly mem0Calls: number;
  readonly certMemTokensM: number;
  readonly mem0TokensM: number;
  readonly tokenRatio: number;
  readonly callRatio: number;
  readonly certPerQuestionK: number;
  readonly mem0PerQuestionK: number;
  readonly readPerQuestionK: number;
};

export type CcaPerturbationReading = {
  readonly shareCount: number;
  readonly startSharePct: number;
  readonly endSharePct: number;
  readonly validTimeWrStart: number;
  readonly validTimeWrEnd: number;
  readonly praWrStart: number;
  readonly praWrEnd: number;
  readonly otherBaselineWrMin: number;
  readonly otherBaselineWrMax: number;
  readonly certWrMax: number;
  readonly certTokensK: number;
  readonly fullContextTokensK: number;
};

export type CcaOrderReading = {
  readonly orders: number;
  readonly certOrderInvariant: boolean;
  readonly certOrderChanges: number;
  readonly arrivalOrderChanges: number;
};

export type CcaReplayPolicyReading = {
  readonly correct: number;
  readonly wrong: number;
  readonly abstain: number;
  readonly answers: { readonly [K in (typeof CCA_REPLAY_IDS)[number]]: string };
};

export type CcaReplayReading = {
  readonly scenarios: number;
  readonly undetermined: number;
  readonly policies: number;
  readonly policy: { readonly [K in (typeof CCA_REPLAY_POLICIES)[number]]: CcaReplayPolicyReading };
};

export type CcaReading = {
  readonly dataset: CcaDatasetReading;
  readonly main: CcaMainReading;
  readonly tokens: CcaTokenReading;
  readonly sizeSweep: CcaSizeReading;
  readonly ablation: CcaAblationReading;
  readonly outcomes: CcaOutcomeReading;
  readonly errors: CcaErrorReading;
  readonly judge: CcaJudgeReading;
  readonly buildCost: CcaBuildReading;
  readonly perturbation: CcaPerturbationReading;
  readonly order: CcaOrderReading;
  readonly replay: CcaReplayReading;
  readonly claims: CcaClaimsInput;
};

export type CcaCore = {
  readonly datasetCompositionReconciles: boolean;
  readonly mainAveragesReconcile: boolean;
  readonly tokenCostPerCorrectReconciles: boolean;
  readonly certMemOnlyConsistentUnderBound: boolean;
  readonly figureOneAccuracyClaim: boolean;
  readonly tokenRatioBounds: boolean;
  readonly sizeScalingHolds: boolean;
  readonly outcomeSplitReconciles: boolean;
  readonly ablationSemanticsHolds: boolean;
  readonly ablationRulesTopicsQueryHolds: boolean;
  readonly buildCostLedgerReconciles: boolean;
  readonly perturbationGradientHolds: boolean;
  readonly judgeValidationHolds: boolean;
  readonly errorAnalysisReconciles: boolean;
  readonly relabelSensitivityHolds: boolean;
  readonly orderClaimHolds: boolean;
  readonly replayCertSound: boolean;
  readonly replayCertNoRules: boolean;
  readonly replaySingleWinnerUnsound: boolean;
  readonly replayTotalPriorityUnsound: boolean;
  readonly replayAlwaysAbstainWeak: boolean;
  readonly replayOrderInvariance: boolean;
};

export type CcaVerdict = CcaCore & { readonly replicationVerified: boolean };

export type CcaDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type CcaRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: CcaSourceInput;
  readonly reading: CcaReading;
  readonly verdict: CcaVerdict;
  readonly reference: CcaReferenceInput;
  readonly dimensions: readonly CcaDimension[];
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

function nullablePercent(value: unknown, label: string): void {
  if (value === null) return;
  percent(value, label);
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

function sha256Hex(value: unknown, label: string): string {
  const text = nonEmpty(value, label);
  if (!/^[0-9a-f]{64}$/.test(text)) throw new RangeError(`${label}: expected sha256 hex`);
  return text;
}

function checkThreshold(kind: CcaThresholdKind, value: unknown, label: string): void {
  switch (kind) {
    case 'string':
      nonEmpty(value, label);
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

function validateThresholds(value: unknown): asserts value is CcaThresholds {
  const obj = requireObject(value, 'thresholds');
  const expected = Object.keys(CCA_THRESHOLD_KINDS);
  for (const key of expected) {
    if (!(key in obj)) throw new TypeError(`thresholds.${key}: missing`);
    checkThreshold(CCA_THRESHOLD_KINDS[key as keyof typeof CCA_THRESHOLD_KINDS], obj[key], `thresholds.${key}`);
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
  for (const key of CCA_REPORTED_KEYS) {
    if (!(key in reported)) throw new TypeError(`reference.reported.${key}: missing`);
    if (key === 'benchmark') nonEmpty(reported[key], 'reference.reported.benchmark');
    else finiteNumber(reported[key], `reference.reported.${key}`);
  }
  allowKeys(reported, 'reference.reported', CCA_REPORTED_KEYS);
}

function validateMeme(value: unknown): void {
  const obj = requireObject(value, 'dataset.meme');
  allowKeys(obj, 'dataset.meme', ['questions', 'v10Questions', 'removedQuestions', 'removedProbes',
    'episodes', 'filler', 'version', 'answerable', 'undetermined']);
  nonNegativeInt(obj['questions'], 'dataset.meme.questions');
  nonNegativeInt(obj['v10Questions'], 'dataset.meme.v10Questions');
  nonNegativeInt(obj['removedQuestions'], 'dataset.meme.removedQuestions');
  nonNegativeInt(obj['removedProbes'], 'dataset.meme.removedProbes');
  positiveInt(obj['episodes'], 'dataset.meme.episodes');
  nonEmpty(obj['filler'], 'dataset.meme.filler');
  nonEmpty(obj['version'], 'dataset.meme.version');
  nonNegativeInt(obj['answerable'], 'dataset.meme.answerable');
  nonNegativeInt(obj['undetermined'], 'dataset.meme.undetermined');
}

function validateFc(value: unknown): void {
  const obj = requireObject(value, 'dataset.fc');
  allowKeys(obj, 'dataset.fc', ['questions', 'perSize', 'singleHop', 'multiHop', 'sizes']);
  nonNegativeInt(obj['questions'], 'dataset.fc.questions');
  nonNegativeInt(obj['perSize'], 'dataset.fc.perSize');
  nonNegativeInt(obj['singleHop'], 'dataset.fc.singleHop');
  nonNegativeInt(obj['multiHop'], 'dataset.fc.multiHop');
  positiveInt(obj['sizes'], 'dataset.fc.sizes');
}

function validateFcpo(value: unknown): void {
  const obj = requireObject(value, 'dataset.fcpo');
  allowKeys(obj, 'dataset.fcpo', ['questions', 'perSize', 'answerable', 'undetermined', 'undeterminedMin', 'undeterminedMax']);
  nonNegativeInt(obj['questions'], 'dataset.fcpo.questions');
  const perSize = requireArray(obj['perSize'], 'dataset.fcpo.perSize');
  if (perSize.length !== 3) throw new RangeError('dataset.fcpo.perSize: expected three sizes');
  perSize.forEach((item, index) => nonNegativeInt(item, `dataset.fcpo.perSize[${index}]`));
  nonNegativeInt(obj['answerable'], 'dataset.fcpo.answerable');
  nonNegativeInt(obj['undetermined'], 'dataset.fcpo.undetermined');
  nonNegativeInt(obj['undeterminedMin'], 'dataset.fcpo.undeterminedMin');
  nonNegativeInt(obj['undeterminedMax'], 'dataset.fcpo.undeterminedMax');
}

function validateOutcomeCounts(value: unknown): void {
  const obj = requireObject(value, 'dataset.outcomeCounts');
  allowKeys(obj, 'dataset.outcomeCounts', ['fcpo', 'meme']);
  for (const key of ['fcpo', 'meme']) {
    const part = requireObject(obj[key], `dataset.outcomeCounts.${key}`);
    allowKeys(part, `dataset.outcomeCounts.${key}`, ['answerable', 'undetermined']);
    nonNegativeInt(part['answerable'], `dataset.outcomeCounts.${key}.answerable`);
    nonNegativeInt(part['undetermined'], `dataset.outcomeCounts.${key}.undetermined`);
  }
}

function validateDataset(value: unknown): void {
  const obj = requireObject(value, 'dataset');
  allowKeys(obj, 'dataset', ['meme', 'fc', 'fcpo', 'sizes', 'backbones', 'harnesses', 'methods', 'outcomeCounts']);
  validateMeme(obj['meme']);
  validateFc(obj['fc']);
  validateFcpo(obj['fcpo']);
  const sizes = requireArray(obj['sizes'], 'dataset.sizes');
  if (sizes.length !== 3) throw new RangeError('dataset.sizes: expected three sizes');
  sizes.forEach((item, index) => positiveInt(item, `dataset.sizes[${index}]`));
  exactIds(obj['backbones'], 'dataset.backbones', CCA_BACKBONE_IDS);
  exactIds(obj['harnesses'], 'dataset.harnesses', CCA_HARNESS_IDS);
  exactIds(obj['methods'], 'dataset.methods', CCA_METHOD_IDS);
  validateOutcomeCounts(obj['outcomeCounts']);
}

function validateMetricCell(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['acc', 'wr', 'tc']);
  percent(obj['acc'], `${label}.acc`);
  percent(obj['wr'], `${label}.wr`);
  positiveNumber(obj['tc'], `${label}.tc`);
}

function validateMainRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['backbone', 'method', 'settings', 'avg']);
  enumField(obj['backbone'], `${label}.backbone`, CCA_BACKBONE_IDS);
  enumField(obj['method'], `${label}.method`, CCA_METHOD_IDS);
  const settings = requireObject(obj['settings'], `${label}.settings`);
  allowKeys(settings, `${label}.settings`, CCA_SETTING_KEYS);
  for (const key of CCA_SETTING_KEYS) validateMetricCell(settings[key], `${label}.settings.${key}`);
  validateMetricCell(obj['avg'], `${label}.avg`);
}

function validateMain(value: unknown): void {
  const rows = requireArray(value, 'main');
  rows.forEach((row, index) => validateMainRow(row, `main[${index}]`));
}

function validateTokenRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['backbone', 'method', 'tokens']);
  enumField(obj['backbone'], `${label}.backbone`, CCA_BACKBONE_IDS);
  enumField(obj['method'], `${label}.method`, CCA_METHOD_IDS);
  const tokens = requireObject(obj['tokens'], `${label}.tokens`);
  allowKeys(tokens, `${label}.tokens`, CCA_SETTING_KEYS);
  for (const key of CCA_SETTING_KEYS) positiveNumber(tokens[key], `${label}.tokens.${key}`);
}

function validateTokens(value: unknown): void {
  const rows = requireArray(value, 'tokens');
  rows.forEach((row, index) => validateTokenRow(row, `tokens[${index}]`));
}

function validatePercentTriple(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, CCA_SIZE_KEYS);
  for (const key of CCA_SIZE_KEYS) percent(obj[key], `${label}.${key}`);
}

function validateSizeRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['method', 'fcSubEm', 'fcpoAcc', 'fcpoWr']);
  enumField(obj['method'], `${label}.method`, CCA_METHOD_IDS);
  validatePercentTriple(obj['fcSubEm'], `${label}.fcSubEm`);
  validatePercentTriple(obj['fcpoAcc'], `${label}.fcpoAcc`);
  validatePercentTriple(obj['fcpoWr'], `${label}.fcpoWr`);
}

function validateSizeSweep(value: unknown): void {
  const rows = requireArray(value, 'sizeSweep');
  rows.forEach((row, index) => validateSizeRow(row, `sizeSweep[${index}]`));
}

function validateAblationRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['variant', 'memeAcc', 'memeWr', 'fcpo64Acc', 'fcpo64Wr']);
  enumField(obj['variant'], `${label}.variant`, CCA_ABLATION_VARIANTS);
  nullablePercent(obj['memeAcc'], `${label}.memeAcc`);
  nullablePercent(obj['memeWr'], `${label}.memeWr`);
  nullablePercent(obj['fcpo64Acc'], `${label}.fcpo64Acc`);
  nullablePercent(obj['fcpo64Wr'], `${label}.fcpo64Wr`);
}

function validateAblation(value: unknown): void {
  const rows = requireArray(value, 'ablation');
  rows.forEach((row, index) => validateAblationRow(row, `ablation[${index}]`));
}

function validateOutcomeRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  const keys = [
    'method', 'fcpoAnswerableRight', 'fcpoAnswerableWrong', 'fcpoAnswerableAbst', 'fcpoAnswerableNone',
    'fcpoUndeterminedAbst', 'fcpoUndeterminedWrong', 'fcpoUndeterminedNone',
    'memeAnswerableRight', 'memeAnswerableWrong', 'memeAnswerableAbst', 'memeAnswerableNone',
    'memeUndeterminedAbst', 'memeUndeterminedWrong', 'memeUndeterminedNone',
  ];
  allowKeys(obj, label, keys);
  enumField(obj['method'], `${label}.method`, CCA_METHOD_IDS);
  for (const key of keys.slice(1)) percent(obj[key], `${label}.${key}`);
}

function validateOutcomes(value: unknown): void {
  const rows = requireArray(value, 'outcomes');
  rows.forEach((row, index) => validateOutcomeRow(row, `outcomes[${index}]`));
}

function validateErrors(value: unknown): void {
  const obj = requireObject(value, 'errors');
  allowKeys(obj, 'errors', ['rows', 'total']);
  const rows = requireArray(obj['rows'], 'errors.rows');
  rows.forEach((item, index) => {
    const row = requireObject(item, `errors.rows[${index}]`);
    allowKeys(row, `errors.rows[${index}]`, ['source', 'fc', 'fcpo', 'total']);
    enumField(row['source'], `errors.rows[${index}].source`, CCA_ERROR_SOURCES);
    nonNegativeInt(row['fc'], `errors.rows[${index}].fc`);
    nonNegativeInt(row['fcpo'], `errors.rows[${index}].fcpo`);
    nonNegativeInt(row['total'], `errors.rows[${index}].total`);
  });
  const total = requireObject(obj['total'], 'errors.total');
  allowKeys(total, 'errors.total', ['fc', 'fcpo', 'total']);
  nonNegativeInt(total['fc'], 'errors.total.fc');
  nonNegativeInt(total['fcpo'], 'errors.total.fcpo');
  nonNegativeInt(total['total'], 'errors.total.total');
}

function validateJudge(value: unknown): void {
  const obj = requireObject(value, 'judge');
  allowKeys(obj, 'judge', ['judge', 'agree', 'total', 'kappa', 'disagreements', 'officialJudge', 'officialAgree',
    'officialKappa', 'officialDisagreements']);
  nonEmpty(obj['judge'], 'judge.judge');
  nonNegativeInt(obj['agree'], 'judge.agree');
  positiveInt(obj['total'], 'judge.total');
  finiteNumber(obj['kappa'], 'judge.kappa');
  nonNegativeInt(obj['disagreements'], 'judge.disagreements');
  nonEmpty(obj['officialJudge'], 'judge.officialJudge');
  nonNegativeInt(obj['officialAgree'], 'judge.officialAgree');
  finiteNumber(obj['officialKappa'], 'judge.officialKappa');
  nonNegativeInt(obj['officialDisagreements'], 'judge.officialDisagreements');
}

function validateBuildCost(value: unknown): void {
  const obj = requireObject(value, 'buildCost');
  allowKeys(obj, 'buildCost', ['streams', 'streamTokensK', 'questionsPerStream', 'certMemCalls', 'certMemTokensM',
    'mem0Calls', 'mem0TokensM', 'readTokensPerQuestionK']);
  positiveInt(obj['streams'], 'buildCost.streams');
  positiveInt(obj['streamTokensK'], 'buildCost.streamTokensK');
  positiveInt(obj['questionsPerStream'], 'buildCost.questionsPerStream');
  nonNegativeInt(obj['certMemCalls'], 'buildCost.certMemCalls');
  positiveNumber(obj['certMemTokensM'], 'buildCost.certMemTokensM');
  nonNegativeInt(obj['mem0Calls'], 'buildCost.mem0Calls');
  positiveNumber(obj['mem0TokensM'], 'buildCost.mem0TokensM');
  positiveNumber(obj['readTokensPerQuestionK'], 'buildCost.readTokensPerQuestionK');
}

function validatePerturbation(value: unknown): void {
  const obj = requireObject(value, 'perturbation');
  allowKeys(obj, 'perturbation', ['sharesPct', 'validTimeOverwriteWr', 'praWr', 'otherBaselineWrMin',
    'otherBaselineWrMax', 'certMemWrMax', 'certMemTokensK', 'fullContextTokensAt262kK']);
  const shares = requireArray(obj['sharesPct'], 'perturbation.sharesPct');
  if (shares.length !== 2) throw new RangeError('perturbation.sharesPct: expected two shares');
  shares.forEach((item, index) => percent(item, `perturbation.sharesPct[${index}]`));
  for (const key of ['validTimeOverwriteWr', 'praWr']) {
    const list = requireArray(obj[key], `perturbation.${key}`);
    if (list.length !== 2) throw new RangeError(`perturbation.${key}: expected two values`);
    list.forEach((item, index) => percent(item, `perturbation.${key}[${index}]`));
  }
  percent(obj['otherBaselineWrMin'], 'perturbation.otherBaselineWrMin');
  percent(obj['otherBaselineWrMax'], 'perturbation.otherBaselineWrMax');
  nonNegative(obj['certMemWrMax'], 'perturbation.certMemWrMax');
  positiveNumber(obj['certMemTokensK'], 'perturbation.certMemTokensK');
  positiveNumber(obj['fullContextTokensAt262kK'], 'perturbation.fullContextTokensAt262kK');
}

const CCA_CLAIM_KEYS = [
  'figure1BestOrTied', 'figure1Settings', 'figure1MaxGapPp', 'wrongBoundPct', 'correctBoundPct',
  'baselineWrongMinPct', 'baselineWrongMaxPct', 'certMemMemeAccMin', 'certMemMemeAccMax', 'certMemMemeWrMin',
  'certMemMemeWrMax', 'fcMaxGapPp', 'fcpoWrMin', 'fcpoWrMax', 'singleWinnerFcpoWrMin', 'singleWinnerFcpoWrMax',
  'tokenRatioMin', 'tokenRatioMax', 'fewestTcSettings', 'fewestTcTotal', 'memeAbsenceBaselineMaxPct',
  'memeAbsenceCertMinPct', 'memeAbsenceCertMaxPct', 'fcLossFullContextPct', 'fcLossCertMemPct',
  'fcpoFullContextWrAt32k', 'fcpoFullContextWrAt262k', 'fcpoCertMemWrMaxPct', 'fcpoCertMemBelowBaselinesMinX',
  'fcpoCertMemBelowBaselinesMaxX', 'orderIndependenceOrders', 'arrivalChangesPct', 'errorsSessions',
  'errorsTotal', 'errorLabelSharePct', 'errorExtractionSharePct', 'errorTranslationSharePct',
  'errorAgentSharePct', 'relabelSupported', 'relabelTotal', 'relabelDiffer', 'relabelCertMem', 'relabelBaseline',
  'relabelMaxGapOtherBackbones', 'cascadeAccFull', 'absenceAccFull', 'cascadeAccNoRules', 'absenceAccNoRules',
  'aggregationAccNoTopics', 'aggregationAccTopics', 'aggregationWrNoTopics', 'aggregationWrTopics',
] as const;

function validateClaims(value: unknown): void {
  const obj = requireObject(value, 'claims');
  allowKeys(obj, 'claims', CCA_CLAIM_KEYS);
  for (const key of CCA_CLAIM_KEYS) finiteNumber(obj[key], `claims.${key}`);
}

function validateReplayEntry(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'key', 'value', 'trust', 'validTime', 'arrival']);
  nonEmpty(obj['id'], `${label}.id`);
  nonEmpty(obj['key'], `${label}.key`);
  nonEmpty(obj['value'], `${label}.value`);
  positiveInt(obj['trust'], `${label}.trust`);
  if (obj['validTime'] !== null) nonNegative(obj['validTime'], `${label}.validTime`);
  positiveInt(obj['arrival'], `${label}.arrival`);
}

function validateReplayRule(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'sourceKey', 'sourceValue', 'targetKey', 'targetValue', 'trust', 'validTime', 'arrival']);
  nonEmpty(obj['id'], `${label}.id`);
  nonEmpty(obj['sourceKey'], `${label}.sourceKey`);
  nonEmpty(obj['sourceValue'], `${label}.sourceValue`);
  nonEmpty(obj['targetKey'], `${label}.targetKey`);
  nonEmpty(obj['targetValue'], `${label}.targetValue`);
  positiveInt(obj['trust'], `${label}.trust`);
  if (obj['validTime'] !== null) nonNegative(obj['validTime'], `${label}.validTime`);
  positiveInt(obj['arrival'], `${label}.arrival`);
}

function validateReplayDeletion(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['key', 'value']);
  nonEmpty(obj['key'], `${label}.key`);
  nonEmpty(obj['value'], `${label}.value`);
}

function validateReplayScenario(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'key', 'gold', 'entries', 'rules', 'deletions']);
  enumField(obj['id'], `${label}.id`, CCA_REPLAY_IDS);
  nonEmpty(obj['key'], `${label}.key`);
  nonEmpty(obj['gold'], `${label}.gold`);
  const entries = requireArray(obj['entries'], `${label}.entries`);
  if (entries.length === 0) throw new RangeError(`${label}.entries: expected at least one entry`);
  entries.forEach((item, index) => validateReplayEntry(item, `${label}.entries[${index}]`));
  const rules = requireArray(obj['rules'], `${label}.rules`);
  rules.forEach((item, index) => validateReplayRule(item, `${label}.rules[${index}]`));
  const deletions = requireArray(obj['deletions'], `${label}.deletions`);
  deletions.forEach((item, index) => validateReplayDeletion(item, `${label}.deletions[${index}]`));
}

function validateReplay(value: unknown): void {
  const obj = requireObject(value, 'replay');
  allowKeys(obj, 'replay', ['scenarios', 'policies', 'orders', 'gold']);
  const scenarios = requireArray(obj['scenarios'], 'replay.scenarios');
  scenarios.forEach((item, index) => validateReplayScenario(item, `replay.scenarios[${index}]`));
  exactIds(obj['policies'], 'replay.policies', CCA_REPLAY_POLICIES);
  exactIds(obj['orders'], 'replay.orders', CCA_REPLAY_ORDERS);
  const gold = requireObject(obj['gold'], 'replay.gold');
  allowKeys(gold, 'replay.gold', CCA_REPLAY_IDS);
  for (const id of CCA_REPLAY_IDS) nonEmpty(gold[id], `replay.gold.${id}`);
}

export function validateCertMemInput(value: unknown): asserts value is CcaInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== CCA_GATE_SCHEMA) throw new RangeError(`schema: expected ${CCA_GATE_SCHEMA}`);
  if (input['metric'] !== CCA_GATE_METRIC) throw new RangeError(`metric: expected ${CCA_GATE_METRIC}`);
  validateSource(input['source'], 'source');
  validateReference(input['reference']);
  validateThresholds(input['thresholds']);
  validateDataset(input['dataset']);
  validateMain(input['main']);
  validateTokens(input['tokens']);
  validateSizeSweep(input['sizeSweep']);
  validateAblation(input['ablation']);
  validateOutcomes(input['outcomes']);
  validateErrors(input['errors']);
  validateJudge(input['judge']);
  validateBuildCost(input['buildCost']);
  validatePerturbation(input['perturbation']);
  validateClaims(input['claims']);
  validateReplay(input['replay']);
  const notes = requireStringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes: expected at least one note');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- math helpers

export function ccaRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function ccaRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function ccaRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function ccaRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function ccaSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function ccaPercentOf(count: number, total: number): number {
  return total === 0 ? 0 : (count / total) * 100;
}

export function ccaAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

export function ccaSum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function ccaMean(values: readonly number[]): number {
  return values.length === 0 ? 0 : ccaSum(values) / values.length;
}

export function ccaMin(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0]!;
  for (const value of values) if (value < best) best = value;
  return best;
}

export function ccaMax(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0]!;
  for (const value of values) if (value > best) best = value;
  return best;
}

type CcaSettingKey = (typeof CCA_SETTING_KEYS)[number];
type CcaBenchmarkId = (typeof CCA_BENCHMARK_IDS)[number];

const CCA_SETTING_PAIRS: Record<CcaBenchmarkId, readonly [CcaSettingKey, CcaSettingKey]> = {
  meme: ['meme@opencode', 'meme@miniSweAgent'],
  fc: ['fc@opencode', 'fc@miniSweAgent'],
  fcpo: ['fcpo@opencode', 'fcpo@miniSweAgent'],
};

const CCA_SINGLE_WINNER_METHODS = ['validTimeOverwrite', 'pra', 'comma'] as const;
const CCA_CONSOLIDATING_METHODS = ['mem0', 'validTimeOverwrite', 'pra', 'comma'] as const;

// ---------------------------------------------------------------- section readings

function ccaDatasetReadingOf(dataset: CcaDatasetInput): CcaDatasetReading {
  const { meme, fc, fcpo } = dataset;
  const fcpoPer0 = fcpo.perSize[0]!;
  const fcpoPer1 = fcpo.perSize[1]!;
  const fcpoPer2 = fcpo.perSize[2]!;
  return {
    memeQuestions: meme.questions,
    memeV10Questions: meme.v10Questions,
    memeRemovedQuestions: meme.removedQuestions,
    memeRemovedProbes: meme.removedProbes,
    memeEpisodes: meme.episodes,
    memeFiller: meme.filler,
    memeVersion: meme.version,
    memeAnswerable: meme.answerable,
    memeUndetermined: meme.undetermined,
    memeSplitResidual: meme.questions - meme.answerable - meme.undetermined,
    memeRemovalResidual: meme.v10Questions - meme.removedQuestions - meme.questions,
    memeProbeResidual: meme.removedQuestions - meme.removedProbes * 2,
    fcQuestions: fc.questions,
    fcPerSize: fc.perSize,
    fcSingleHop: fc.singleHop,
    fcMultiHop: fc.multiHop,
    fcSizeSum: fc.perSize * fc.sizes,
    fcSplitResidual: fc.perSize - fc.singleHop - fc.multiHop,
    fcpoQuestions: fcpo.questions,
    fcpoPerSize0: fcpoPer0,
    fcpoPerSize1: fcpoPer1,
    fcpoPerSize2: fcpoPer2,
    fcpoSizeSum: ccaSum(fcpo.perSize),
    fcpoAnswerable: fcpo.answerable,
    fcpoUndetermined: fcpo.undetermined,
    fcpoSplitResidual: fcpo.questions - fcpo.answerable - fcpo.undetermined,
    fcpoUndeterminedMin: fcpo.undeterminedMin,
    fcpoUndeterminedMax: fcpo.undeterminedMax,
    fcpoBoundLow: fcpo.undeterminedMin * fcpo.perSize.length,
    fcpoBoundHigh: fcpo.undeterminedMax * fcpo.perSize.length,
    backbones: dataset.backbones.length,
    harnesses: dataset.harnesses.length,
    methods: dataset.methods.length,
    benchmarks: CCA_BENCHMARK_IDS.length,
    sizes: dataset.sizes.length,
    settings: dataset.backbones.length * dataset.harnesses.length * CCA_BENCHMARK_IDS.length,
  };
}

function ccaMainIndex(main: readonly CcaMainRowInput[]): Map<string, CcaMainRowInput> {
  const index = new Map<string, CcaMainRowInput>();
  for (const row of main) index.set(`${row.backbone}@${row.method}`, row);
  return index;
}

function ccaTokenIndex(tokens: readonly CcaTokenRowInput[]): Map<string, CcaTokenRowInput> {
  const index = new Map<string, CcaTokenRowInput>();
  for (const row of tokens) index.set(`${row.backbone}@${row.method}`, row);
  return index;
}

function ccaMainReadingOf(
  main: readonly CcaMainRowInput[],
  tokens: readonly CcaTokenRowInput[],
): CcaMainReading {
  const mainIndex = ccaMainIndex(main);
  const tokenIndex = ccaTokenIndex(tokens);
  let avgAccResidual = 0;
  let avgWrResidual = 0;
  let avgTcResidual = 0;
  let maxTcGap = 0;
  for (const row of main) {
    const tokenRow = tokenIndex.get(`${row.backbone}@${row.method}`)!;
    const meanAcc = ccaMean(CCA_SETTING_KEYS.map((key) => row.settings[key].acc));
    const meanWr = ccaMean(CCA_SETTING_KEYS.map((key) => row.settings[key].wr));
    const meanTc = ccaMean(CCA_SETTING_KEYS.map((key) => row.settings[key].tc));
    avgAccResidual = Math.max(avgAccResidual, Math.abs(ccaRound1(meanAcc) - row.avg.acc));
    avgWrResidual = Math.max(avgWrResidual, Math.abs(ccaRound1(meanWr) - row.avg.wr));
    avgTcResidual = Math.max(avgTcResidual, Math.abs(ccaRound1(meanTc) - row.avg.tc));
    for (const key of CCA_SETTING_KEYS) {
      const cell = row.settings[key];
      const calc = tokenRow.tokens[key] / (cell.acc / 100);
      maxTcGap = Math.max(maxTcGap, Math.abs(calc - cell.tc));
    }
  }

  let figure1BestOrTied = 0;
  let figure1MaxGap = 0;
  for (const backbone of CCA_BACKBONE_IDS) {
    for (const benchmark of CCA_BENCHMARK_IDS) {
      const [k0, k1] = CCA_SETTING_PAIRS[benchmark];
      let best = 0;
      let certAcc = 0;
      for (const method of CCA_METHOD_IDS) {
        const row = mainIndex.get(`${backbone}@${method}`)!;
        const acc = (row.settings[k0].acc + row.settings[k1].acc) / 2;
        if (acc > best) best = acc;
        if (method === 'certMem') certAcc = acc;
      }
      const gap = best - certAcc;
      if (gap > figure1MaxGap) figure1MaxGap = gap;
      if (gap <= 0.05) figure1BestOrTied += 1;
    }
  }

  let boundMethods = 0;
  for (const method of CCA_METHOD_IDS) {
    let ok = true;
    for (const backbone of CCA_BACKBONE_IDS) {
      const row = mainIndex.get(`${backbone}@${method}`)!;
      for (const key of CCA_SETTING_KEYS) {
        if (!(row.settings[key].acc > 80 && row.settings[key].wr < 15)) ok = false;
      }
    }
    if (ok) boundMethods += 1;
  }

  const memeBaselineWrs: number[] = [];
  const memeCertAccs: number[] = [];
  const memeCertWrs: number[] = [];
  for (const backbone of CCA_BACKBONE_IDS) {
    for (const method of CCA_METHOD_IDS) {
      const row = mainIndex.get(`${backbone}@${method}`)!;
      for (const key of CCA_SETTING_PAIRS.meme) {
        if (method === 'certMem') {
          memeCertAccs.push(row.settings[key].acc);
          memeCertWrs.push(row.settings[key].wr);
        } else {
          memeBaselineWrs.push(row.settings[key].wr);
        }
      }
    }
  }

  let fcMaxGap = 0;
  for (const backbone of CCA_BACKBONE_IDS) {
    for (const key of CCA_SETTING_PAIRS.fc) {
      let best = 0;
      let certAcc = 0;
      for (const method of CCA_METHOD_IDS) {
        const acc = mainIndex.get(`${backbone}@${method}`)!.settings[key].acc;
        if (acc > best) best = acc;
        if (method === 'certMem') certAcc = acc;
      }
      fcMaxGap = Math.max(fcMaxGap, best - certAcc);
    }
  }

  const fcpoCertWrs: number[] = [];
  const singleWinnerWrs: number[] = [];
  for (const backbone of CCA_BACKBONE_IDS) {
    for (const key of CCA_SETTING_PAIRS.fcpo) {
      fcpoCertWrs.push(mainIndex.get(`${backbone}@certMem`)!.settings[key].wr);
      for (const method of CCA_SINGLE_WINNER_METHODS) {
        singleWinnerWrs.push(mainIndex.get(`${backbone}@${method}`)!.settings[key].wr);
      }
    }
  }

  return {
    rows: main.length,
    avgAccResidual: ccaRound1(avgAccResidual),
    avgWrResidual: ccaRound1(avgWrResidual),
    avgTcResidual: ccaRound1(avgTcResidual),
    maxTcResidual: ccaRound2(maxTcGap),
    figure1BestOrTied,
    figure1Settings: CCA_BACKBONE_IDS.length * CCA_BENCHMARK_IDS.length,
    figure1MaxGap: ccaRound2(figure1MaxGap),
    boundMethods,
    memeBaselineWrMin: ccaRound1(ccaMin(memeBaselineWrs)),
    memeBaselineWrMax: ccaRound1(ccaMax(memeBaselineWrs)),
    memeCertAccMin: ccaRound1(ccaMin(memeCertAccs)),
    memeCertAccMax: ccaRound1(ccaMax(memeCertAccs)),
    memeCertWrMin: ccaRound1(ccaMin(memeCertWrs)),
    memeCertWrMax: ccaRound1(ccaMax(memeCertWrs)),
    fcMaxGap: ccaRound2(fcMaxGap),
    fcpoCertWrMin: ccaRound1(ccaMin(fcpoCertWrs)),
    fcpoCertWrMax: ccaRound1(ccaMax(fcpoCertWrs)),
    singleWinnerWrMin: ccaRound1(ccaMin(singleWinnerWrs)),
    singleWinnerWrMax: ccaRound1(ccaMax(singleWinnerWrs)),
  };
}

function ccaTokenReadingOf(
  tokens: readonly CcaTokenRowInput[],
  main: readonly CcaMainRowInput[],
): CcaTokenReading {
  const tokenIndex = ccaTokenIndex(tokens);
  const mainIndex = ccaMainIndex(main);
  const ratios: number[] = [];
  for (const backbone of CCA_BACKBONE_IDS) {
    const full = tokenIndex.get(`${backbone}@fullContext`)!;
    const cert = tokenIndex.get(`${backbone}@certMem`)!;
    for (const key of CCA_SETTING_KEYS) ratios.push(full.tokens[key] / cert.tokens[key]);
  }
  let fewestTcSettings = 0;
  for (const backbone of CCA_BACKBONE_IDS) {
    for (const benchmark of ['meme', 'fcpo'] as const) {
      for (const key of CCA_SETTING_PAIRS[benchmark]) {
        let fewest = Number.POSITIVE_INFINITY;
        let certTc = 0;
        for (const method of CCA_METHOD_IDS) {
          const tc = mainIndex.get(`${backbone}@${method}`)!.settings[key].tc;
          if (tc < fewest) fewest = tc;
          if (method === 'certMem') certTc = tc;
        }
        if (certTc <= fewest + 0.05) fewestTcSettings += 1;
      }
    }
  }
  return {
    rows: tokens.length,
    ratioMin: ccaRound2(ccaMin(ratios)),
    ratioMax: ccaRound2(ccaMax(ratios)),
    fewestTcSettings,
    fewestTcTotal: 12,
  };
}

function ccaSizeReadingOf(rows: readonly CcaSizeRowInput[]): CcaSizeReading {
  const index = new Map<string, CcaSizeRowInput>();
  for (const row of rows) index.set(row.method, row);
  const full = index.get('fullContext')!;
  const cert = index.get('certMem')!;
  const multiples: number[] = [];
  for (const method of CCA_METHOD_IDS) {
    if (method === 'certMem') continue;
    multiples.push(index.get(method)!.fcpoWr['262k'] / cert.fcpoWr['262k']);
  }
  return {
    rows: rows.length,
    fullContextFcLoss: ccaRound1(full.fcSubEm['32k'] - full.fcSubEm['262k']),
    certMemFcLoss: ccaRound1(cert.fcSubEm['32k'] - cert.fcSubEm['262k']),
    fullContextFcpoWrStart: full.fcpoWr['32k'],
    fullContextFcpoWrEnd: full.fcpoWr['262k'],
    certMemFcpoWrMax: ccaMax(CCA_SIZE_KEYS.map((key) => cert.fcpoWr[key])),
    multipleMin: ccaRound2(ccaMin(multiples)),
    multipleMax: ccaRound2(ccaMax(multiples)),
  };
}

function ccaAblationReadingOf(rows: readonly CcaAblationRowInput[]): CcaAblationReading {
  const index = new Map<string, CcaAblationRowInput>();
  for (const row of rows) index.set(row.variant, row);
  const full = index.get('certMemFull')!;
  const arrival = index.get('newestByArrival')!;
  const validTime = index.get('newestValidTimeNoRules')!;
  const total = index.get('totalPriority')!;
  const noRules = index.get('withoutDependencyRules')!;
  const noTopics = index.get('withoutCompleteTopics')!;
  const noRelax = index.get('withoutQueryRelaxation')!;
  const single = index.get('agentChainsSingleLookups')!;
  const fullMemeAcc = full.memeAcc!;
  const fullMemeWr = full.memeWr!;
  const fullFcpoAcc = full.fcpo64Acc!;
  const fullFcpoWr = full.fcpo64Wr!;
  const singleLookupMemeAcc = single.memeAcc!;
  const singleLookupMemeWr = single.memeWr!;
  const singleLookupFcpoAcc = single.fcpo64Acc!;
  const noRelaxFcpoAcc = noRelax.fcpo64Acc!;
  return {
    variants: rows.length,
    fullMemeAcc,
    fullMemeWr,
    fullFcpoAcc,
    fullFcpoWr,
    arrivalMemeWr: arrival.memeWr!,
    arrivalFcpoWr: arrival.fcpo64Wr!,
    validTimeMemeWr: validTime.memeWr!,
    validTimeFcpoWr: validTime.fcpo64Wr!,
    totalPriorityFcpoWr: total.fcpo64Wr!,
    noRulesMemeWr: noRules.memeWr!,
    noTopicsMemeAcc: noTopics.memeAcc!,
    noTopicsMemeWr: noTopics.memeWr!,
    noRelaxFcpoAcc,
    noRelaxFcpoWr: noRelax.fcpo64Wr!,
    singleLookupMemeAcc,
    singleLookupMemeWr,
    singleLookupFcpoAcc,
    singleLookupFcpoWr: single.fcpo64Wr!,
    relaxGainPp: ccaRound1(fullFcpoAcc - noRelaxFcpoAcc),
    singleLookupFcpoDropPp: ccaRound1(fullFcpoAcc - singleLookupFcpoAcc),
    singleLookupMemeDropPp: ccaRound1(fullMemeAcc - singleLookupMemeAcc),
    singleLookupMemeWrRise: ccaRound1(singleLookupMemeWr - fullMemeWr),
  };
}

function ccaNearestCellGap(percentValue: number, n: number): number {
  const raw = (percentValue * n) / 100;
  const lo = Math.floor(raw);
  const gapLo = Math.abs(((lo / n) * 100) - percentValue);
  const gapHi = Math.abs((((lo + 1) / n) * 100) - percentValue);
  return Math.min(gapLo, gapHi);
}

function ccaOutcomeReadingOf(rows: readonly CcaOutcomeRowInput[]): CcaOutcomeReading {
  const index = new Map<string, CcaOutcomeRowInput>();
  for (const row of rows) index.set(row.method, row);
  let maxRowSum = 0;
  let cellGap = 0;
  for (const row of rows) {
    const groups: readonly (readonly [readonly number[], number])[] = [
      [[row.fcpoAnswerableRight, row.fcpoAnswerableWrong, row.fcpoAnswerableAbst, row.fcpoAnswerableNone], 462],
      [[row.fcpoUndeterminedAbst, row.fcpoUndeterminedWrong, row.fcpoUndeterminedNone], 124],
      [[row.memeAnswerableRight, row.memeAnswerableWrong, row.memeAnswerableAbst, row.memeAnswerableNone], 948],
      [[row.memeUndeterminedAbst, row.memeUndeterminedWrong, row.memeUndeterminedNone], 220],
    ];
    for (const [values, n] of groups) {
      maxRowSum = Math.max(maxRowSum, Math.abs(ccaSum(values) - 100));
      for (const value of values) cellGap = Math.max(cellGap, ccaNearestCellGap(value, n));
    }
  }
  const cert = index.get('certMem')!;
  const fcpoUndWrongs = CCA_CONSOLIDATING_METHODS.map((m) => index.get(m)!.fcpoUndeterminedWrong);
  const memeUndWrongs = CCA_CONSOLIDATING_METHODS.map((m) => index.get(m)!.memeUndeterminedWrong);
  return {
    rows: rows.length,
    maxRowSumResidual: ccaRound1(maxRowSum),
    cellResidual: ccaRound2(cellGap),
    certFcpoUndAbst: cert.fcpoUndeterminedAbst,
    certFcpoUndWrong: cert.fcpoUndeterminedWrong,
    certMemeUndAbst: cert.memeUndeterminedAbst,
    certMemeUndWrong: cert.memeUndeterminedWrong,
    certFcpoAnsRight: cert.fcpoAnswerableRight,
    certFcpoAnsWrong: cert.fcpoAnswerableWrong,
    certMemeAnsRight: cert.memeAnswerableRight,
    certMemeAnsWrong: cert.memeAnswerableWrong,
    baselineFcpoUndWrongMin: ccaRound1(ccaMin(fcpoUndWrongs)),
    baselineFcpoUndWrongMax: ccaRound1(ccaMax(fcpoUndWrongs)),
    baselineMemeUndWrongMin: ccaRound1(ccaMin(memeUndWrongs)),
    baselineMemeUndWrongMax: ccaRound1(ccaMax(memeUndWrongs)),
  };
}

function ccaErrorReadingOf(errors: CcaErrorsInput, dataset: CcaDatasetInput): CcaErrorReading {
  const sumOf = (key: 'fc' | 'fcpo' | 'total'): number =>
    ccaSum(errors.rows.map((row) => row[key]));
  const fcSum = sumOf('fc');
  const fcpoSum = sumOf('fcpo');
  const totalSum = sumOf('total');
  const bySource = new Map<string, CcaErrorRowInput>();
  for (const row of errors.rows) bySource.set(row.source, row);
  const labelCount = bySource.get('labelUnsupported')!.total;
  const extractionCount = bySource.get('extraction')!.total;
  const translationCount = bySource.get('queryTranslation')!.total;
  const agentCount = bySource.get('agentDeparts')!.total;
  const shares = [labelCount, extractionCount, translationCount, agentCount].map((count) =>
    ccaPercentOf(count, totalSum));
  const rounded = shares.map((value) => ccaRound1(value));
  let maxShareResidual = 0;
  for (const raw of shares) maxShareResidual = Math.max(maxShareResidual, Math.abs(ccaRound1(raw) - raw));
  return {
    rows: errors.rows.length,
    fcSum,
    fcpoSum,
    totalSum,
    labelCount,
    extractionCount,
    translationCount,
    agentCount,
    labelSharePct: rounded[0]!,
    extractionSharePct: rounded[1]!,
    translationSharePct: rounded[2]!,
    agentSharePct: rounded[3]!,
    maxShareResidual: ccaRound3(maxShareResidual),
    sessions: (dataset.fc.questions + dataset.fcpo.questions) * 2,
    entityLinking: bySource.get('entityLinking')!.total,
    engine: bySource.get('engine')!.total,
  };
}

function ccaJudgeReadingOf(judge: CcaJudgeInput): CcaJudgeReading {
  return {
    judge: judge.judge,
    officialJudge: judge.officialJudge,
    agree: judge.agree,
    total: judge.total,
    agreePct: ccaRound1(ccaPercentOf(judge.agree, judge.total)),
    officialAgreePct: ccaRound1(ccaPercentOf(judge.officialAgree, judge.total)),
    kappa: judge.kappa,
    officialKappa: judge.officialKappa,
    disagreements: judge.disagreements,
    officialDisagreements: judge.officialDisagreements,
  };
}

function ccaBuildReadingOf(build: CcaBuildCostInput): CcaBuildReading {
  return {
    streams: build.streams,
    streamTokensK: build.streamTokensK,
    questions: build.questionsPerStream,
    certMemCalls: build.certMemCalls,
    mem0Calls: build.mem0Calls,
    certMemTokensM: build.certMemTokensM,
    mem0TokensM: build.mem0TokensM,
    tokenRatio: ccaRound2(build.mem0TokensM / build.certMemTokensM),
    callRatio: ccaRound2(build.mem0Calls / build.certMemCalls),
    certPerQuestionK: ccaRound1((build.certMemTokensM * 1000) / build.questionsPerStream),
    mem0PerQuestionK: ccaRound1((build.mem0TokensM * 1000) / build.questionsPerStream),
    readPerQuestionK: build.readTokensPerQuestionK,
  };
}

function ccaPerturbationReadingOf(perturbation: CcaPerturbationInput): CcaPerturbationReading {
  return {
    shareCount: perturbation.sharesPct.length,
    startSharePct: perturbation.sharesPct[0]!,
    endSharePct: perturbation.sharesPct[1]!,
    validTimeWrStart: perturbation.validTimeOverwriteWr[0]!,
    validTimeWrEnd: perturbation.validTimeOverwriteWr[1]!,
    praWrStart: perturbation.praWr[0]!,
    praWrEnd: perturbation.praWr[1]!,
    otherBaselineWrMin: perturbation.otherBaselineWrMin,
    otherBaselineWrMax: perturbation.otherBaselineWrMax,
    certWrMax: perturbation.certMemWrMax,
    certTokensK: perturbation.certMemTokensK,
    fullContextTokensK: perturbation.fullContextTokensAt262kK,
  };
}

// ---------------------------------------------------------------- replay semantics

const CCA_UNDETERMINED = 'undetermined';

function ccaReplayVersions(
  scenario: CcaReplayScenarioInput,
  useRules: boolean,
): CcaReplayEntryInput[] {
  const versions: CcaReplayEntryInput[] = scenario.entries.filter((entry) => entry.key === scenario.key);
  if (useRules) {
    for (const rule of scenario.rules.filter((item) => item.targetKey === scenario.key)) {
      const supported = scenario.entries.some(
        (entry) => entry.key === rule.sourceKey && entry.value === rule.sourceValue,
      );
      if (supported) {
        versions.push({
          id: rule.id,
          key: rule.targetKey,
          value: rule.targetValue,
          trust: rule.trust,
          validTime: rule.validTime,
          arrival: rule.arrival,
        });
      }
    }
  }
  const deletions = new Set(scenario.deletions.map((item) => `${item.key}\u0000${item.value}`));
  const entryIds = new Set(
    scenario.entries.filter((entry) => entry.key === scenario.key).map((entry) => entry.id),
  );
  return versions.filter((entry) =>
    !(entryIds.has(entry.id) && deletions.has(`${scenario.key}\u0000${entry.value}`)));
}

function ccaDominates(a: CcaReplayEntryInput, b: CcaReplayEntryInput): boolean {
  if (a.trust !== b.trust) return a.trust > b.trust;
  if (a.validTime !== null && b.validTime !== null) return a.validTime > b.validTime;
  return false;
}

function ccaCertAnswer(scenario: CcaReplayScenarioInput, useRules: boolean): string {
  const versions = ccaReplayVersions(scenario, useRules);
  if (versions.length === 0) return CCA_UNDETERMINED;
  const maxima = versions.filter((version) =>
    !versions.some((other) => other !== version && ccaDominates(other, version)));
  const values = new Set(maxima.map((version) => version.value));
  if (values.size !== 1) return CCA_UNDETERMINED;
  const [first] = values;
  return first!;
}

function ccaSingleArrival(scenario: CcaReplayScenarioInput): string {
  const versions = ccaReplayVersions(scenario, false);
  if (versions.length === 0) return CCA_UNDETERMINED;
  let best = versions[0]!;
  for (const version of versions) {
    if (version.arrival > best.arrival) best = version;
  }
  return best.value;
}

function ccaSingleValidTime(scenario: CcaReplayScenarioInput): string {
  const versions = ccaReplayVersions(scenario, false);
  if (versions.length === 0) return CCA_UNDETERMINED;
  const dated = versions.filter((version) => version.validTime !== null);
  const pool = dated.length > 0 ? dated : versions;
  let best = pool[0]!;
  for (const version of pool) {
    const vt = version.validTime ?? -1;
    const bestVt = best.validTime ?? -1;
    if (vt > bestVt || (vt === bestVt && version.arrival > best.arrival)) best = version;
  }
  return best.value;
}

function ccaTotalPriority(scenario: CcaReplayScenarioInput): string {
  const versions = ccaReplayVersions(scenario, true);
  if (versions.length === 0) return CCA_UNDETERMINED;
  const datedTimes = versions
    .filter((version) => version.validTime !== null)
    .map((version) => version.validTime as number)
    .sort((a, b) => a - b);
  const effectiveTime = (version: CcaReplayEntryInput): number => {
    if (version.validTime !== null) return version.validTime;
    const prior = datedTimes.filter((time) => time <= version.arrival * 100);
    return prior.length > 0 ? prior[prior.length - 1]! : -1;
  };
  let best = versions[0]!;
  for (const version of versions) {
    const a = version;
    const b = best;
    let better = false;
    if (a.trust !== b.trust) better = a.trust > b.trust;
    else {
      const at = effectiveTime(a);
      const bt = effectiveTime(b);
      if (at !== bt) better = at > bt;
      else better = a.arrival > b.arrival;
    }
    if (better) best = version;
  }
  return best.value;
}

type CcaReplayPolicy = (typeof CCA_REPLAY_POLICIES)[number];

const CCA_POLICY_HANDLERS: Record<CcaReplayPolicy, (scenario: CcaReplayScenarioInput) => string> = {
  newestArrival: ccaSingleArrival,
  newestValidTime: ccaSingleValidTime,
  totalPriority: ccaTotalPriority,
  certMemNoRules: (scenario) => ccaCertAnswer(scenario, false),
  alwaysAbstain: () => CCA_UNDETERMINED,
  certMem: (scenario) => ccaCertAnswer(scenario, true),
};

function ccaPolicyAnswer(policy: CcaReplayPolicy, scenario: CcaReplayScenarioInput): string {
  return CCA_POLICY_HANDLERS[policy](scenario);
}

function ccaScoreReplay(
  policy: CcaReplayPolicy,
  scenarios: readonly CcaReplayScenarioInput[],
  gold: CcaReplayInput['gold'],
): CcaReplayPolicyReading {
  let correct = 0;
  let wrong = 0;
  let abstain = 0;
  const answers = {} as Record<string, string>;
  for (const scenario of scenarios) {
    const answer = ccaPolicyAnswer(policy, scenario);
    answers[scenario.id] = answer;
    if (answer === gold[scenario.id as keyof CcaReplayInput['gold']]) correct += 1;
    else if (answer === CCA_UNDETERMINED) abstain += 1;
    else wrong += 1;
  }
  return {
    correct,
    wrong,
    abstain,
    answers: answers as CcaReplayPolicyReading['answers'],
  };
}

function ccaReplayReadingOf(replay: CcaReplayInput): CcaReplayReading {
  const policy = {} as Record<string, CcaReplayPolicyReading>;
  for (const name of CCA_REPLAY_POLICIES) {
    policy[name] = ccaScoreReplay(name, replay.scenarios, replay.gold);
  }
  let undetermined = 0;
  for (const scenario of replay.scenarios) if (scenario.gold === CCA_UNDETERMINED) undetermined += 1;
  return {
    scenarios: replay.scenarios.length,
    undetermined,
    policies: replay.policies.length,
    policy: policy as CcaReplayReading['policy'],
  };
}

function ccaPermute(scenario: CcaReplayScenarioInput, order: string): CcaReplayScenarioInput {
  let entries = [...scenario.entries];
  if (order === 'reverse') entries = [...entries].reverse();
  else if (order === 'rotate') entries = [...entries.slice(1), ...entries.slice(0, 1)];
  const renumbered = entries.map((entry, index) => ({ ...entry, arrival: index + 1 }));
  return { ...scenario, entries: renumbered };
}

function ccaOrderReadingOf(replay: CcaReplayInput): CcaOrderReading {
  let certOrderChanges = 0;
  for (const useRules of [true, false]) {
    for (const scenario of replay.scenarios) {
      const base = ccaCertAnswer(scenario, useRules);
      for (const order of replay.orders) {
        certOrderChanges += Number(ccaCertAnswer(ccaPermute(scenario, order), useRules) !== base);
      }
    }
  }
  let arrivalOrderChanges = 0;
  for (const scenario of replay.scenarios) {
    const base = ccaSingleArrival(scenario);
    for (const order of replay.orders.slice(1)) {
      if (ccaSingleArrival(ccaPermute(scenario, order)) !== base) {
        arrivalOrderChanges += 1;
        break;
      }
    }
  }
  return {
    orders: replay.orders.length,
    certOrderInvariant: certOrderChanges === 0,
    certOrderChanges,
    arrivalOrderChanges,
  };
}

// ---------------------------------------------------------------- record assembly

export function buildCertMemGate(rawInput: unknown): CcaRecord {
  validateCertMemInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const dataset = ccaDatasetReadingOf(input.dataset);
  const main = ccaMainReadingOf(input.main, input.tokens);
  const tokens = ccaTokenReadingOf(input.tokens, input.main);
  const sizeSweep = ccaSizeReadingOf(input.sizeSweep);
  const ablation = ccaAblationReadingOf(input.ablation);
  const outcomes = ccaOutcomeReadingOf(input.outcomes);
  const errors = ccaErrorReadingOf(input.errors, input.dataset);
  const judge = ccaJudgeReadingOf(input.judge);
  const buildCost = ccaBuildReadingOf(input.buildCost);
  const perturbation = ccaPerturbationReadingOf(input.perturbation);
  const order = ccaOrderReadingOf(input.replay);
  const replay = ccaReplayReadingOf(input.replay);
  const claims = input.claims;

  const cores: CcaCore = {
    datasetCompositionReconciles: [
      dataset.backbones === t.expectedBackbones,
      dataset.harnesses === t.expectedHarnesses,
      dataset.methods === t.expectedMethods,
      dataset.settings === t.expectedSettings,
      dataset.benchmarks === t.expectedBenchmarks,
      dataset.sizes === t.expectedSizeLevels,
      dataset.memeQuestions === t.expectedMemeQuestions,
      dataset.memeV10Questions === t.expectedMemeV10Questions,
      dataset.memeRemovedQuestions === t.expectedMemeRemoved,
      dataset.memeRemovedProbes === t.expectedMemeRemovedProbes,
      dataset.memeEpisodes === t.expectedMemeEpisodes,
      dataset.memeAnswerable === t.expectedMemeAnswerable,
      dataset.memeUndetermined === t.expectedMemeUndetermined,
      dataset.memeSplitResidual === 0,
      dataset.memeRemovalResidual === 0,
      dataset.memeProbeResidual === 0,
      dataset.memeVersion === 'v1.1' && dataset.memeFiller === '32k',
      dataset.fcQuestions === t.expectedFcQuestions,
      dataset.fcPerSize === t.expectedFcPerSize,
      dataset.fcSingleHop === t.expectedFcSingleHop,
      dataset.fcMultiHop === t.expectedFcMultiHop,
      dataset.fcSizeSum === t.expectedFcQuestions,
      dataset.fcSplitResidual === 0,
      dataset.fcpoQuestions === t.expectedFcpoQuestions,
      dataset.fcpoPerSize0 === t.expectedFcpoSize0,
      dataset.fcpoPerSize1 === t.expectedFcpoSize1,
      dataset.fcpoPerSize2 === t.expectedFcpoSize2,
      dataset.fcpoSizeSum === t.expectedFcpoQuestions,
      dataset.fcpoAnswerable === t.expectedFcpoAnswerable,
      dataset.fcpoUndetermined === t.expectedFcpoUndetermined,
      dataset.fcpoSplitResidual === 0,
      dataset.fcpoUndeterminedMin === t.expectedFcpoUndeterminedMin,
      dataset.fcpoUndeterminedMax === t.expectedFcpoUndeterminedMax,
      dataset.fcpoBoundLow <= dataset.fcpoUndetermined && dataset.fcpoUndetermined <= dataset.fcpoBoundHigh,
    ].every(Boolean),
    mainAveragesReconcile: [
      main.rows === t.expectedMainRows,
      main.avgAccResidual <= t.maxAvgResidual,
      main.avgWrResidual <= t.maxAvgResidual,
      main.avgTcResidual <= t.maxAvgResidual,
    ].every(Boolean),
    tokenCostPerCorrectReconciles: [
      tokens.rows === t.expectedTokenRows,
      main.maxTcResidual <= t.maxTcResidual,
      ccaAbsClose(main.maxTcResidual, t.expectedTcResidual, 0.011),
      main.avgTcResidual <= t.maxAvgResidual,
    ].every(Boolean),
    certMemOnlyConsistentUnderBound: [
      main.boundMethods === t.expectedBoundMethods,
      claims.correctBoundPct === t.expectedBoundCorrectPct,
      claims.wrongBoundPct === t.expectedBoundWrongPct,
      main.memeBaselineWrMin === t.expectedMemeBaselineWrMin,
      main.memeBaselineWrMax === t.expectedMemeBaselineWrMax,
      main.memeCertAccMin === t.expectedMemeCertAccMin,
      main.memeCertAccMax === t.expectedMemeCertAccMax,
      main.memeCertWrMin === t.expectedMemeCertWrMin,
      main.memeCertWrMax === t.expectedMemeCertWrMax,
      main.fcMaxGap <= t.expectedFcMaxGap + t.maxFcGapResidual,
      main.fcpoCertWrMin === t.expectedFcpoCertWrMin,
      main.fcpoCertWrMax === t.expectedFcpoCertWrMax,
      main.singleWinnerWrMin === t.expectedSingleWinnerWrMin,
      main.singleWinnerWrMax === t.expectedSingleWinnerWrMax,
      claims.fcpoWrMin === t.expectedFcpoCertWrMin,
      claims.fcpoWrMax === t.expectedFcpoCertWrMax,
      claims.singleWinnerFcpoWrMin === t.expectedSingleWinnerWrMin,
      claims.singleWinnerFcpoWrMax === t.expectedSingleWinnerWrMax,
    ].every(Boolean),
    figureOneAccuracyClaim: [
      main.figure1Settings === t.expectedFigure1Settings,
      main.figure1BestOrTied === t.expectedFigure1BestOrTied,
      ccaAbsClose(main.figure1MaxGap, t.expectedFigure1MaxGap, t.maxFigure1GapResidual),
      claims.figure1Settings === main.figure1Settings,
      claims.figure1BestOrTied === main.figure1BestOrTied,
      ccaAbsClose(claims.figure1MaxGapPp, main.figure1MaxGap, t.maxFigure1GapResidual),
    ].every(Boolean),
    tokenRatioBounds: [
      tokens.fewestTcSettings === t.expectedFewestTcSettings,
      tokens.fewestTcTotal === t.expectedFewestTcTotal,
      tokens.ratioMin >= t.expectedTokenRatioMin,
      tokens.ratioMax <= t.expectedTokenRatioMax,
      ccaAbsClose(tokens.ratioMin, t.expectedTokenRatioObservedMin, t.maxTokenRatioResidual),
      ccaAbsClose(tokens.ratioMax, t.expectedTokenRatioObservedMax, t.maxTokenRatioResidual),
      claims.tokenRatioMin === t.expectedTokenRatioMin,
      claims.tokenRatioMax === t.expectedTokenRatioMax,
      claims.fewestTcSettings === t.expectedFewestTcSettings,
      claims.fewestTcTotal === t.expectedFewestTcTotal,
    ].every(Boolean),
    sizeScalingHolds: [
      sizeSweep.rows === t.expectedSizeRows,
      ccaAbsClose(sizeSweep.fullContextFcLoss, t.expectedFcLossFullContextPct, t.maxSizeLossResidual),
      ccaAbsClose(sizeSweep.certMemFcLoss, t.expectedFcLossCertMemPct, t.maxSizeLossResidual),
      sizeSweep.certMemFcpoWrMax <= t.expectedFcpoCertWrMaxPct,
      ccaAbsClose(sizeSweep.fullContextFcpoWrStart, claims.fcpoFullContextWrAt32k, 0.01),
      ccaAbsClose(sizeSweep.fullContextFcpoWrEnd, claims.fcpoFullContextWrAt262k, 0.01),
      sizeSweep.multipleMin >= t.expectedFcpoBelowBaselinesMinX,
      sizeSweep.multipleMax <= t.expectedFcpoBelowBaselinesMaxX,
      ccaAbsClose(sizeSweep.multipleMin, t.expectedObservedMultipleMinX, t.maxMultipleResidual),
      ccaAbsClose(sizeSweep.multipleMax, t.expectedObservedMultipleMaxX, t.maxMultipleResidual),
      ccaAbsClose(claims.fcLossFullContextPct, sizeSweep.fullContextFcLoss, t.maxSizeLossResidual),
      ccaAbsClose(claims.fcLossCertMemPct, sizeSweep.certMemFcLoss, t.maxSizeLossResidual),
      claims.fcpoCertMemWrMaxPct === t.expectedFcpoCertWrMaxPct,
      claims.fcpoCertMemBelowBaselinesMinX === t.expectedFcpoBelowBaselinesMinX,
      claims.fcpoCertMemBelowBaselinesMaxX === t.expectedFcpoBelowBaselinesMaxX,
    ].every(Boolean),
    outcomeSplitReconciles: [
      outcomes.rows === t.expectedOutcomeRows,
      outcomes.maxRowSumResidual <= t.maxOutcomeRowSumResidual,
      ccaAbsClose(outcomes.maxRowSumResidual, t.expectedOutcomeRowSumResidual, 0.011),
      outcomes.cellResidual <= t.maxOutcomeCellResidual,
      ccaAbsClose(outcomes.cellResidual, t.expectedOutcomeCellResidual, 0.011),
      outcomes.certFcpoUndAbst === t.expectedCertFcpoUndAbst,
      outcomes.certFcpoUndWrong === t.expectedCertFcpoUndWrong,
      outcomes.certMemeUndAbst === t.expectedCertMemeUndAbst,
      outcomes.certMemeUndWrong === t.expectedCertMemeUndWrong,
      outcomes.certFcpoAnsRight === t.expectedCertFcpoAnsRight,
      outcomes.certFcpoAnsWrong === t.expectedCertFcpoAnsWrong,
      outcomes.certMemeAnsRight === t.expectedCertMemeAnsRight,
      outcomes.certMemeAnsWrong === t.expectedCertMemeAnsWrong,
      outcomes.baselineFcpoUndWrongMin === t.expectedBaselineFcpoUndWrongMin,
      outcomes.baselineFcpoUndWrongMax === t.expectedBaselineFcpoUndWrongMax,
      outcomes.baselineMemeUndWrongMin === t.expectedBaselineMemeUndWrongMin,
      outcomes.baselineMemeUndWrongMax === t.expectedBaselineMemeUndWrongMax,
      input.dataset.outcomeCounts.fcpo.answerable === t.expectedFcpoOutcomeAnswerable,
      input.dataset.outcomeCounts.fcpo.undetermined === t.expectedFcpoOutcomeUndetermined,
      input.dataset.outcomeCounts.meme.answerable === t.expectedMemeOutcomeAnswerable,
      input.dataset.outcomeCounts.meme.undetermined === t.expectedMemeOutcomeUndetermined,
    ].every(Boolean),
    ablationSemanticsHolds: [
      ablation.variants === t.expectedAblationVariants,
      ablation.fullMemeAcc === t.expectedFullMemeAcc,
      ablation.fullMemeWr === t.expectedFullMemeWr,
      ablation.fullFcpoAcc === t.expectedFullFcpoAcc,
      ablation.fullFcpoWr === t.expectedFullFcpoWr,
      ablation.arrivalMemeWr === t.expectedArrivalMemeWr,
      ablation.arrivalFcpoWr === t.expectedArrivalFcpoWr,
      ablation.validTimeMemeWr === t.expectedValidTimeMemeWr,
      ablation.validTimeFcpoWr === t.expectedValidTimeFcpoWr,
      ablation.totalPriorityFcpoWr === t.expectedTotalPriorityFcpoWr,
      ablation.arrivalFcpoWr > ablation.fullFcpoWr,
      ablation.validTimeFcpoWr > ablation.fullFcpoWr,
      ablation.totalPriorityFcpoWr > ablation.fullFcpoWr,
    ].every(Boolean),
    ablationRulesTopicsQueryHolds: [
      ablation.noRulesMemeWr === t.expectedNoRulesMemeWr,
      ablation.noTopicsMemeAcc === t.expectedNoTopicsMemeAcc,
      ablation.noTopicsMemeWr === t.expectedNoTopicsMemeWr,
      ablation.noRelaxFcpoAcc === t.expectedNoRelaxFcpoAcc,
      ccaAbsClose(ablation.noRelaxFcpoWr, t.expectedNoRelaxFcpoWr, t.maxAblationResidual),
      ablation.singleLookupMemeAcc === t.expectedSingleLookupMemeAcc,
      ablation.singleLookupMemeWr === t.expectedSingleLookupMemeWr,
      ablation.singleLookupFcpoAcc === t.expectedSingleLookupFcpoAcc,
      ablation.singleLookupFcpoWr === t.expectedSingleLookupFcpoWr,
      ccaAbsClose(ablation.relaxGainPp, t.expectedRelaxGainPp, t.maxAblationResidual),
      ccaAbsClose(ablation.singleLookupFcpoDropPp, t.expectedSingleLookupFcpoDropPp, t.maxAblationResidual),
      ccaAbsClose(ablation.singleLookupMemeDropPp, t.expectedSingleLookupMemeDropPp, t.maxAblationResidual),
      ccaAbsClose(ablation.singleLookupMemeWrRise, t.expectedSingleLookupMemeWrRise, t.maxAblationResidual),
      claims.cascadeAccFull === t.expectedCascadeAccFull,
      claims.absenceAccFull === t.expectedAbsenceAccFull,
      claims.cascadeAccNoRules === t.expectedCascadeAccNoRules,
      claims.absenceAccNoRules === t.expectedAbsenceAccNoRules,
      claims.aggregationAccNoTopics === t.expectedAggregationNoTopics,
      claims.aggregationAccTopics === t.expectedAggregationTopics,
      ccaAbsClose(claims.aggregationWrNoTopics, t.expectedAggregationWrNoTopics, t.maxAblationResidual),
      ccaAbsClose(claims.aggregationWrTopics, t.expectedAggregationWrTopics, t.maxAblationResidual),
      claims.aggregationAccTopics > claims.aggregationAccNoTopics,
      claims.aggregationWrTopics < claims.aggregationWrNoTopics,
    ].every(Boolean),
    buildCostLedgerReconciles: [
      buildCost.streams === t.expectedBuildStreams,
      buildCost.streamTokensK === t.expectedBuildStreamTokensK,
      buildCost.questions === t.expectedBuildQuestions,
      buildCost.certMemCalls === t.expectedCertMemBuildCalls,
      buildCost.mem0Calls === t.expectedMem0BuildCalls,
      buildCost.certMemTokensM === t.expectedCertMemBuildTokensM,
      buildCost.mem0TokensM === t.expectedMem0BuildTokensM,
      ccaAbsClose(buildCost.tokenRatio, t.expectedBuildTokenRatio, t.maxBuildRatioResidual),
      ccaAbsClose(buildCost.callRatio, t.expectedBuildCallRatio, t.maxBuildRatioResidual),
      ccaAbsClose(buildCost.certPerQuestionK, t.expectedBuildTokensPerQuestionCertK, t.maxBuildPerQuestionResidual),
      ccaAbsClose(buildCost.mem0PerQuestionK, t.expectedBuildTokensPerQuestionMem0K, t.maxBuildPerQuestionResidual),
      buildCost.readPerQuestionK === t.expectedReadTokensPerQuestionK,
      buildCost.mem0TokensM > buildCost.certMemTokensM,
      buildCost.mem0PerQuestionK > buildCost.certPerQuestionK,
    ].every(Boolean),
    perturbationGradientHolds: [
      perturbation.shareCount === t.expectedPerturbationShares,
      perturbation.startSharePct === t.expectedPerturbationStartPct,
      perturbation.endSharePct === t.expectedPerturbationEndPct,
      ccaAbsClose(perturbation.validTimeWrStart, t.expectedValidTimeWrStart, t.maxPerturbationResidual),
      perturbation.validTimeWrEnd === t.expectedValidTimeWrEnd,
      perturbation.praWrStart === t.expectedPraWrStart,
      perturbation.praWrEnd === t.expectedPraWrEnd,
      perturbation.otherBaselineWrMin === t.expectedOtherBaselineWrMin,
      perturbation.otherBaselineWrMax === t.expectedOtherBaselineWrMax,
      perturbation.certWrMax === t.expectedPerturbationCertWrMax,
      perturbation.certTokensK === t.expectedCertFlatTokensK,
      perturbation.fullContextTokensK === t.expectedFullContextTokensAt262kK,
      perturbation.validTimeWrEnd > perturbation.validTimeWrStart,
      perturbation.praWrEnd > perturbation.praWrStart,
      perturbation.certWrMax < perturbation.otherBaselineWrMin,
    ].every(Boolean),
    judgeValidationHolds: [
      judge.judge === 'claudeHaiku55',
      judge.officialJudge === 'gpt4o',
      judge.agree === t.expectedJudgeAgree,
      judge.total === t.expectedJudgeTotal,
      ccaAbsClose(judge.agreePct, t.expectedJudgeAgreePct, t.maxJudgeResidual),
      ccaAbsClose(judge.kappa, t.expectedJudgeKappa, 0.0005),
      judge.disagreements === t.expectedJudgeDisagreements,
      judge.agree === judge.total - judge.disagreements,
      ccaAbsClose(judge.officialAgreePct, t.expectedOfficialAgreePct, t.maxJudgeResidual),
      ccaAbsClose(judge.officialKappa, t.expectedOfficialJudgeKappa, 0.0005),
      judge.officialDisagreements === t.expectedOfficialDisagreements,
    ].every(Boolean),
    errorAnalysisReconciles: [
      errors.rows === t.expectedErrorRows,
      errors.fcSum === t.expectedErrorFc,
      errors.fcpoSum === t.expectedErrorFcpo,
      errors.totalSum === t.expectedErrorTotal,
      errors.fcSum === input.errors.total.fc,
      errors.fcpoSum === input.errors.total.fcpo,
      errors.totalSum === input.errors.total.total,
      errors.fcSum + errors.fcpoSum === errors.totalSum,
      errors.labelCount === t.expectedErrorLabelCount,
      errors.extractionCount === t.expectedErrorExtractionCount,
      errors.translationCount === t.expectedErrorTranslationCount,
      errors.agentCount === t.expectedErrorAgentCount,
      errors.entityLinking === t.expectedErrorEntityLinking,
      errors.engine === t.expectedErrorEngine,
      ccaAbsClose(errors.labelSharePct, t.expectedErrorLabelSharePct, t.maxErrorShareResidual),
      ccaAbsClose(errors.extractionSharePct, t.expectedErrorExtractionSharePct, t.maxErrorShareResidual),
      ccaAbsClose(errors.translationSharePct, t.expectedErrorTranslationSharePct, t.maxErrorShareResidual),
      ccaAbsClose(errors.agentSharePct, t.expectedErrorAgentSharePct, t.maxErrorShareResidual),
      errors.maxShareResidual <= t.maxErrorShareResidual,
      errors.sessions === t.expectedErrorsSessions,
      claims.errorsSessions === t.expectedErrorsSessions,
      claims.errorsTotal === t.expectedErrorTotal,
      claims.errorLabelSharePct === t.expectedErrorLabelSharePct,
      claims.errorExtractionSharePct === t.expectedErrorExtractionSharePct,
      claims.errorTranslationSharePct === t.expectedErrorTranslationSharePct,
      claims.errorAgentSharePct === t.expectedErrorAgentSharePct,
    ].every(Boolean),
    relabelSensitivityHolds: [
      claims.relabelSupported === t.expectedRelabelSupported,
      claims.relabelTotal === t.expectedRelabelTotal,
      claims.relabelDiffer === t.expectedRelabelDiffer,
      ccaAbsClose(claims.relabelCertMem, t.expectedRelabelCertMem, t.maxRelabelResidual),
      ccaAbsClose(claims.relabelBaseline, t.expectedRelabelBaseline, t.maxRelabelResidual),
      claims.relabelMaxGapOtherBackbones === t.expectedRelabelMaxGapOtherBackbones,
      claims.relabelSupported <= claims.relabelTotal,
      claims.relabelDiffer <= claims.relabelSupported,
      claims.relabelTotal - claims.relabelSupported === 18,
      ccaAbsClose(
        claims.relabelCertMem - claims.relabelBaseline,
        t.expectedRelabelCertMem - t.expectedRelabelBaseline,
        t.maxRelabelResidual,
      ),
    ].every(Boolean),
    orderClaimHolds: [
      order.orders === t.expectedOrders,
      claims.orderIndependenceOrders === t.expectedOrders,
      ccaAbsClose(claims.arrivalChangesPct, t.expectedArrivalChangesPct, t.maxOrderClaimResidual),
    ].every(Boolean),
    replayCertSound: [
      replay.scenarios === t.expectedReplayScenarios,
      replay.undetermined === t.expectedReplayUndetermined,
      replay.policies === t.expectedReplayPolicies,
      replay.policy.certMem.correct === t.expectedReplayCertCorrect,
      replay.policy.certMem.wrong === t.expectedReplayCertWrong,
      replay.policy.certMem.abstain === t.expectedReplayCertAbstain,
      replay.policy.certMem.correct + replay.policy.certMem.wrong + replay.policy.certMem.abstain === replay.scenarios,
      claims.errorsSessions === t.expectedErrorsSessions,
      input.replay.scenarios.length === t.expectedReplayScenarios,
    ].every(Boolean),
    replayCertNoRules: [
      replay.policy.certMemNoRules.correct === t.expectedReplayNoRulesCorrect,
      replay.policy.certMemNoRules.wrong === t.expectedReplayNoRulesWrong,
      replay.policy.certMemNoRules.abstain === t.expectedReplayNoRulesAbstain,
      replay.policy.certMemNoRules.abstain === t.expectedReplayRulesNeeded,
      replay.policy.certMemNoRules.correct < replay.policy.certMem.correct,
      replay.policy.certMemNoRules.correct + replay.policy.certMemNoRules.wrong
        + replay.policy.certMemNoRules.abstain === replay.scenarios,
    ].every(Boolean),
    replaySingleWinnerUnsound: [
      replay.policy.newestArrival.correct === t.expectedReplayArrivalCorrect,
      replay.policy.newestArrival.wrong === t.expectedReplayArrivalWrong,
      replay.policy.newestArrival.abstain === t.expectedReplayArrivalAbstain,
      replay.policy.newestValidTime.correct === t.expectedReplayValidTimeCorrect,
      replay.policy.newestValidTime.wrong === t.expectedReplayValidTimeWrong,
      replay.policy.newestValidTime.abstain === t.expectedReplayValidTimeAbstain,
      replay.policy.newestArrival.wrong > replay.policy.certMem.wrong,
      replay.policy.newestValidTime.wrong > replay.policy.certMem.wrong,
    ].every(Boolean),
    replayTotalPriorityUnsound: [
      replay.policy.totalPriority.correct === t.expectedReplayTotalPriorityCorrect,
      replay.policy.totalPriority.wrong === t.expectedReplayTotalPriorityWrong,
      replay.policy.totalPriority.abstain === t.expectedReplayTotalPriorityAbstain,
      replay.policy.totalPriority.wrong > replay.policy.certMem.wrong,
    ].every(Boolean),
    replayAlwaysAbstainWeak: [
      replay.policy.alwaysAbstain.correct === t.expectedReplayAlwaysAbstainCorrect,
      replay.policy.alwaysAbstain.wrong === t.expectedReplayAlwaysAbstainWrong,
      replay.policy.alwaysAbstain.abstain === t.expectedReplayAlwaysAbstainAbstain,
      replay.policy.alwaysAbstain.correct < replay.policy.certMem.correct,
    ].every(Boolean),
    replayOrderInvariance: [
      order.certOrderInvariant,
      order.certOrderChanges <= t.maxReplayOrderChanges,
      order.arrivalOrderChanges === t.expectedReplayOrderChanges,
      order.arrivalOrderChanges >= t.minReplayOrderChanges,
      order.orders === t.expectedOrders,
    ].every(Boolean),
  };

  const verdict: CcaVerdict = {
    ...cores,
    replicationVerified: Object.values(cores).every(Boolean),
  };

  const dimensions: readonly CcaDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason: 'all 212 thresholds, averages, token cost ratios and outcome shares recompute from the fixture',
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
        'the 12-scenario replay is a deterministic partial-order certain-answer simulator over synthetic facts, ' +
        'not MEME, FactConsolidation, FC-PO or any LLM run',
    },
  ];

  return {
    schema: CCA_GATE_SCHEMA,
    metric: CCA_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      main,
      tokens,
      sizeSweep,
      ablation,
      outcomes,
      errors,
      judge,
      buildCost,
      perturbation,
      order,
      replay,
      claims,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The 12-scenario replay is a deterministic partial-order certain-answer simulator over synthetic facts, not MEME, FactConsolidation, FC-PO or an LLM run.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'All observations are replayed from committed fixture tables; the gate runs no backbone, judge, harness or memory server and makes no provider call.',
      'Cost readings are paper token counts (K per question, M per built memory) and ratios only; the gate makes no CNY claim despite zero local cost.',
      'Printed residuals are pinned: Table 1 averages up to 0.1, T/C up to 4.0 at DeepSeek Mem0 FC mini (2434.9 vs 2430.9), Table 5 pooled cell 90.7% of 124 is not an integer count (nearest 0.38pp) and FactConsolidation loss 31.2 vs printed 31.3.',
    ],
  };
}

export function checkCertMemGate(record: unknown, input: unknown): CcaRecord {
  const validated = buildCertMemGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as CcaRecord;
}

export const CCA_VERDICT_LINES: readonly { readonly key: keyof CcaCore; readonly label: string }[] = [
  { key: 'datasetCompositionReconciles', label: 'dataset composition reconciles' },
  { key: 'mainAveragesReconcile', label: 'main averages reconcile' },
  { key: 'tokenCostPerCorrectReconciles', label: 'token cost per correct reconciles' },
  { key: 'certMemOnlyConsistentUnderBound', label: 'certMem only consistent under bound' },
  { key: 'figureOneAccuracyClaim', label: 'figure one accuracy claim' },
  { key: 'tokenRatioBounds', label: 'token ratio bounds' },
  { key: 'sizeScalingHolds', label: 'size scaling holds' },
  { key: 'outcomeSplitReconciles', label: 'outcome split reconciles' },
  { key: 'ablationSemanticsHolds', label: 'ablation semantics holds' },
  { key: 'ablationRulesTopicsQueryHolds', label: 'ablation rules topics query holds' },
  { key: 'buildCostLedgerReconciles', label: 'build cost ledger reconciles' },
  { key: 'perturbationGradientHolds', label: 'perturbation gradient holds' },
  { key: 'judgeValidationHolds', label: 'judge validation holds' },
  { key: 'errorAnalysisReconciles', label: 'error analysis reconciles' },
  { key: 'relabelSensitivityHolds', label: 'relabel sensitivity holds' },
  { key: 'orderClaimHolds', label: 'order claim holds' },
  { key: 'replayCertSound', label: 'replay cert sound' },
  { key: 'replayCertNoRules', label: 'replay cert no rules' },
  { key: 'replaySingleWinnerUnsound', label: 'replay single winner unsound' },
  { key: 'replayTotalPriorityUnsound', label: 'replay total priority unsound' },
  { key: 'replayAlwaysAbstainWeak', label: 'replay always abstain weak' },
  { key: 'replayOrderInvariance', label: 'replay order invariance' },
];

export function certMemGateLines(record: CcaRecord): string[] {
  const reading = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: backbones=${reading.dataset.backbones} harnesses=${reading.dataset.harnesses} ` +
    `methods=${reading.dataset.methods} benchmarks=${reading.dataset.benchmarks} settings=${reading.dataset.settings} ` +
    `meme=${reading.dataset.memeQuestions}/${reading.dataset.memeAnswerable}/${reading.dataset.memeUndetermined} ` +
    `v10=${reading.dataset.memeV10Questions} removed=${reading.dataset.memeRemovedQuestions} ` +
    `fc=${reading.dataset.fcQuestions}/${reading.dataset.fcPerSize} ` +
    `fcpo=${reading.dataset.fcpoQuestions}/${reading.dataset.fcpoPerSize0}+${reading.dataset.fcpoPerSize1}+` +
    `${reading.dataset.fcpoPerSize2} und=${reading.dataset.fcpoUndetermined} ` +
    `sizes=${reading.dataset.sizes} residual=${reading.dataset.memeSplitResidual}/${reading.dataset.fcpoSplitResidual}`,
  );
  lines.push(
    `main: rows=${reading.main.rows} avgResidual=${reading.main.avgAccResidual}/${reading.main.avgWrResidual}/` +
    `${reading.main.avgTcResidual} tcResidual=${reading.main.maxTcResidual} bound=${reading.main.boundMethods} ` +
    `figure1=${reading.main.figure1BestOrTied}/${reading.main.figure1Settings} gap=${reading.main.figure1MaxGap} ` +
    `memeBaselineWr=${reading.main.memeBaselineWrMin}-${reading.main.memeBaselineWrMax} ` +
    `certMeme=${reading.main.memeCertAccMin}-${reading.main.memeCertAccMax}/${reading.main.memeCertWrMin}-` +
    `${reading.main.memeCertWrMax} fcGap=${reading.main.fcMaxGap} ` +
    `fcpoCertWr=${reading.main.fcpoCertWrMin}-${reading.main.fcpoCertWrMax} ` +
    `singleWinnerWr=${reading.main.singleWinnerWrMin}-${reading.main.singleWinnerWrMax}`,
  );
  lines.push(
    `tokens: rows=${reading.tokens.rows} ratio=${reading.tokens.ratioMin}-${reading.tokens.ratioMax} ` +
    `fewestTc=${reading.tokens.fewestTcSettings}/${reading.tokens.fewestTcTotal}`,
  );
  lines.push(
    `sizes: rows=${reading.sizeSweep.rows} fcLoss=${reading.sizeSweep.fullContextFcLoss}/` +
    `${reading.sizeSweep.certMemFcLoss} fcpoFullContext=${reading.sizeSweep.fullContextFcpoWrStart}->` +
    `${reading.sizeSweep.fullContextFcpoWrEnd} certMax=${reading.sizeSweep.certMemFcpoWrMax} ` +
    `mult=${reading.sizeSweep.multipleMin}-${reading.sizeSweep.multipleMax}`,
  );
  lines.push(
    `ablation: variants=${reading.ablation.variants} full=${reading.ablation.fullMemeAcc}/` +
    `${reading.ablation.fullMemeWr}/${reading.ablation.fullFcpoAcc}/${reading.ablation.fullFcpoWr} ` +
    `arrival=${reading.ablation.arrivalMemeWr}/${reading.ablation.arrivalFcpoWr} ` +
    `validTime=${reading.ablation.validTimeMemeWr}/${reading.ablation.validTimeFcpoWr} ` +
    `totalPriority=${reading.ablation.totalPriorityFcpoWr} noRules=${reading.ablation.noRulesMemeWr} ` +
    `noTopics=${reading.ablation.noTopicsMemeAcc}/${reading.ablation.noTopicsMemeWr} ` +
    `noRelax=${reading.ablation.noRelaxFcpoAcc}/${reading.ablation.noRelaxFcpoWr} ` +
    `singleLookup=${reading.ablation.singleLookupMemeAcc}/${reading.ablation.singleLookupMemeWr}/` +
    `${reading.ablation.singleLookupFcpoAcc}/${reading.ablation.singleLookupFcpoWr} ` +
    `deltas=${reading.ablation.relaxGainPp}/${reading.ablation.singleLookupFcpoDropPp}/` +
    `${reading.ablation.singleLookupMemeDropPp}/${reading.ablation.singleLookupMemeWrRise}`,
  );
  lines.push(
    `outcomes: rows=${reading.outcomes.rows} rowSumResidual=${reading.outcomes.maxRowSumResidual} ` +
    `cellResidual=${reading.outcomes.cellResidual} certFcpoUnd=${reading.outcomes.certFcpoUndAbst}/` +
    `${reading.outcomes.certFcpoUndWrong} certMemeUnd=${reading.outcomes.certMemeUndAbst}/` +
    `${reading.outcomes.certMemeUndWrong} certAns=${reading.outcomes.certFcpoAnsRight}/` +
    `${reading.outcomes.certFcpoAnsWrong}/${reading.outcomes.certMemeAnsRight}/${reading.outcomes.certMemeAnsWrong} ` +
    `baselineFcpoUndWrong=${reading.outcomes.baselineFcpoUndWrongMin}-${reading.outcomes.baselineFcpoUndWrongMax} ` +
    `baselineMemeUndWrong=${reading.outcomes.baselineMemeUndWrongMin}-${reading.outcomes.baselineMemeUndWrongMax}`,
  );
  lines.push(
    `errors: rows=${reading.errors.rows} sums=${reading.errors.fcSum}/${reading.errors.fcpoSum}/` +
    `${reading.errors.totalSum} shares=${reading.errors.labelSharePct}/${reading.errors.extractionSharePct}/` +
    `${reading.errors.translationSharePct}/${reading.errors.agentSharePct} ` +
    `counts=${reading.errors.labelCount}/${reading.errors.extractionCount}/${reading.errors.translationCount}/` +
    `${reading.errors.agentCount} sessions=${reading.errors.sessions} ` +
    `link=${reading.errors.entityLinking} engine=${reading.errors.engine}`,
  );
  lines.push(
    `judge: ${reading.judge.judge}/${reading.judge.officialJudge} agree=${reading.judge.agree}/` +
    `${reading.judge.total} pct=${reading.judge.agreePct}/${reading.judge.officialAgreePct} ` +
    `kappa=${reading.judge.kappa}/${reading.judge.officialKappa} ` +
    `disagreements=${reading.judge.disagreements}/${reading.judge.officialDisagreements}`,
  );
  lines.push(
    `build: streams=${reading.buildCost.streams} tokensK=${reading.buildCost.streamTokensK} ` +
    `questions=${reading.buildCost.questions} calls=${reading.buildCost.certMemCalls}/` +
    `${reading.buildCost.mem0Calls} tokensM=${reading.buildCost.certMemTokensM}/` +
    `${reading.buildCost.mem0TokensM} ratio=${reading.buildCost.tokenRatio}/${reading.buildCost.callRatio} ` +
    `perQuestionK=${reading.buildCost.certPerQuestionK}/${reading.buildCost.mem0PerQuestionK}/` +
    `${reading.buildCost.readPerQuestionK}`,
  );
  lines.push(
    `perturbation: shares=${reading.perturbation.startSharePct}->${reading.perturbation.endSharePct} ` +
    `validTime=${reading.perturbation.validTimeWrStart}->${reading.perturbation.validTimeWrEnd} ` +
    `pra=${reading.perturbation.praWrStart}->${reading.perturbation.praWrEnd} ` +
    `otherBaselines=${reading.perturbation.otherBaselineWrMin}-${reading.perturbation.otherBaselineWrMax} ` +
    `certMax=${reading.perturbation.certWrMax} tokens=${reading.perturbation.certTokensK}/` +
    `${reading.perturbation.fullContextTokensK}`,
  );
  lines.push(
    `order: orders=${reading.order.orders} certInvariant=${reading.order.certOrderInvariant} ` +
    `certChanges=${reading.order.certOrderChanges} arrivalChanges=${reading.order.arrivalOrderChanges}`,
  );
  lines.push(
    `replay: scenarios=${reading.replay.scenarios} undetermined=${reading.replay.undetermined} ` +
    `policies=${reading.replay.policies} cert=${reading.replay.policy.certMem.correct}/` +
    `${reading.replay.policy.certMem.wrong}/${reading.replay.policy.certMem.abstain} ` +
    `noRules=${reading.replay.policy.certMemNoRules.correct}/${reading.replay.policy.certMemNoRules.wrong}/` +
    `${reading.replay.policy.certMemNoRules.abstain} arrival=${reading.replay.policy.newestArrival.correct}/` +
    `${reading.replay.policy.newestArrival.wrong}/${reading.replay.policy.newestArrival.abstain} ` +
    `validTime=${reading.replay.policy.newestValidTime.correct}/${reading.replay.policy.newestValidTime.wrong}/` +
    `${reading.replay.policy.newestValidTime.abstain} totalPriority=` +
    `${reading.replay.policy.totalPriority.correct}/${reading.replay.policy.totalPriority.wrong}/` +
    `${reading.replay.policy.totalPriority.abstain} alwaysAbstain=` +
    `${reading.replay.policy.alwaysAbstain.correct}/${reading.replay.policy.alwaysAbstain.wrong}/` +
    `${reading.replay.policy.alwaysAbstain.abstain}`,
  );
  for (const entry of CCA_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

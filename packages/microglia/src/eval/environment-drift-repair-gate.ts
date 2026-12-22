import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

/**
 * R370 environment-drift repair gate.
 *
 * Zero-call evidence ledger over WebArena-Drift (arXiv:2612.11614v1):
 * when UI elements and workflows drift, pre-drift GUI-agent memories go stale,
 * memory utility falls, and selective failure-driven MemoryRepair recovers part
 * of it at roughly a tenth of rebuild cost. The fixture carries the paper tables,
 * a 12-episode synthetic repair state machine and thresholds; the gate recomputes
 * every reading from the fixture and compares it to the thresholds. Published
 * figures live only in reference and never enter a verdict. No model, embedding,
 * storage or network call is made.
 */

export const EDR_GATE_SCHEMA = 'microglia.environment-drift-repair-gate/1';
export const EDR_GATE_METRIC = 'stale-memory-repair@staleness-utility-cost/1';

export const EDR_SITE_IDS = ['shopping', 'shoppingAdmin', 'gitlab', 'reddit'] as const;
export const EDR_SITE_SIZES = [45, 35, 30, 19] as const;
export const EDR_OPERATOR_IDS = ['uiRename', 'menuIndirection', 'confirmationModal', 'menuInjection'] as const;
export const EDR_MODEL_IDS = ['gemini25Flash', 'gemini25Pro'] as const;
export const EDR_CONDITION_IDS = ['noMemory', 'rb', 'rbRepair'] as const;
export const EDR_STRATEGY_IDS = ['base', 'randomDelete', 'repairDelete', 'repair', 'rebuild'] as const;
export const EDR_ABLATION_IDS = ['failureDriven', 'plusOtherRetrieval', 'plusTracer', 'both'] as const;
export const EDR_PAIRED_COMPARISONS = ['rbAcrossEnv', 'repairLift', 'noMemoryAcrossEnv'] as const;
export const EDR_PAIRED_MODELS = ['flash', 'pro'] as const;
export const EDR_BASELINE_IDS = ['noMemory', 'synapse', 'reasoningBank'] as const;
export const EDR_CONFLICT_GROUPS = ['fire', 'nonFire'] as const;
export const EDR_COST_POLICIES = ['base', 'repairDelete', 'repair', 'rebuild'] as const;
export const EDR_POLICY_IDS = [
  'noMemory',
  'rbFrozen',
  'rbRandomDelete',
  'rbRepairDelete',
  'rbMemoryRepair',
  'rbRebuild',
] as const;
export const EDR_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;
export const EDR_MEMORY_IDS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'] as const;
export const EDR_DRIFT_KINDS = ['rename', 'menuIndirection', 'confirmationModal', 'menuInjection'] as const;
export const EDR_REPORTED_KEYS = [
  'benchmark', 'sites', 'trainTasks', 'testTasks', 'tasksTotal', 'driftRules', 'rulesPerSite', 'operators',
  'msrFlash', 'msrPro', 'postMuFlash', 'postMuPro', 'preMuFlash', 'preMuPro', 'repairMsrFlash', 'repairMsrPro',
  'repairMuFlash', 'repairMuPro', 'humanMsr', 'judgeAcc', 'judgeKappa', 'flashOccurrence', 'flashApplication',
  'flashLift', 'proOccurrence', 'proApplication', 'proLift', 'flashTpr', 'flashFpr', 'proTpr', 'proFpr',
  'rebuildCostMultipleFlash', 'rebuildCostMultiplePro', 'flashRebuildSr', 'proRebuildSr', 'fireFlash', 'firePro',
  'flashBootstrapDecrease', 'proBootstrapDecrease', 'ablationBest', 'ablationWorst', 'replayStaleSharePct',
  'replayRepairLift', 'replayRepairStaleFinal', 'replayRebuildCostMultiple', 'uniqueSignatures',
] as const;

export const EDR_EXPECTED_SITES = 4;
export const EDR_EXPECTED_OPERATORS = 4;
export const EDR_EXPECTED_TEMPLATES = 4;
export const EDR_EXPECTED_REPRESENTATIVE = 4;
export const EDR_EXPECTED_MAIN_ROWS = 10;
export const EDR_EXPECTED_MODELS = 2;
export const EDR_EXPECTED_CONDITIONS = 3;
export const EDR_EXPECTED_STALENESS_ROWS = 2;
export const EDR_EXPECTED_REPAIR_RATE_ROWS = 10;
export const EDR_EXPECTED_STRATEGIES = 5;
export const EDR_EXPECTED_ABLATION = 4;
export const EDR_EXPECTED_PAIRED_ROWS = 6;
export const EDR_EXPECTED_MU_SHIFT_ROWS = 2;
export const EDR_EXPECTED_BASELINE_ROWS = 3;
export const EDR_EXPECTED_CONFLICT_ROWS = 4;
export const EDR_EXPECTED_JUDGE_SITES = 4;
export const EDR_EXPECTED_TRACER_ROWS = 2;
export const EDR_EXPECTED_COST_ROWS = 8;
export const EDR_EXPECTED_MEMORIES = 8;
export const EDR_EXPECTED_STALE_MEMORIES = 2;
export const EDR_EXPECTED_EPISODES = 12;
export const EDR_EXPECTED_POLICIES = 6;

// ---------------------------------------------------------------- thresholds

const EDR_THRESHOLD_KINDS = {
  benchmark: 'string',
  paperId: 'string',
  arxivId: 'string',
  submitted: 'string',
  expectedSites: 'positiveInt',
  expectedTrainTasks: 'positiveInt',
  expectedTestTasks: 'positiveInt',
  expectedTasksTotal: 'positiveInt',
  expectedDriftRules: 'positiveInt',
  expectedRulesPerSite: 'positiveInt',
  expectedOperators: 'positiveInt',
  expectedTemplates: 'positiveInt',
  expectedRepresentativeRules: 'positiveInt',
  expectedUiRenameRules: 'positiveInt',
  expectedMenuIndirectionRules: 'positiveInt',
  expectedConfirmationModalRules: 'positiveInt',
  expectedMenuInjectionRules: 'positiveInt',
  expectedWorkflowRules: 'positiveInt',
  expectedUiGroundingPct: 'percent',
  expectedWorkflowPct: 'percent',
  expectedTestSharePct: 'percent',
  expectedTrainSharePct: 'percent',
  expectedShoppingTrain: 'positiveInt',
  expectedShoppingTest: 'positiveInt',
  expectedShoppingTotal: 'positiveInt',
  expectedShoppingAdminTrain: 'positiveInt',
  expectedShoppingAdminTest: 'positiveInt',
  expectedShoppingAdminTotal: 'positiveInt',
  expectedGitlabTrain: 'positiveInt',
  expectedGitlabTest: 'positiveInt',
  expectedGitlabTotal: 'positiveInt',
  expectedRedditTrain: 'positiveInt',
  expectedRedditTest: 'positiveInt',
  expectedRedditTotal: 'positiveInt',
  expectedMainRows: 'positiveInt',
  expectedMainModels: 'positiveInt',
  expectedMainConditions: 'positiveInt',
  expectedTotalTasks: 'positiveInt',
  expectedFlashE0NoMem: 'positiveNumber',
  expectedFlashE0Rb: 'positiveNumber',
  expectedFlashE1NoMem: 'positiveNumber',
  expectedFlashE1Rb: 'positiveNumber',
  expectedFlashE1Repair: 'positiveNumber',
  expectedProE0NoMem: 'positiveNumber',
  expectedProE0Rb: 'positiveNumber',
  expectedProE1NoMem: 'positiveNumber',
  expectedProE1Rb: 'positiveNumber',
  expectedProE1Repair: 'positiveNumber',
  expectedFlashPreGain: 'positiveNumber',
  expectedFlashPostGain: 'positiveNumber',
  expectedProPreGain: 'positiveNumber',
  expectedProPostGain: 'number',
  expectedFlashRepairGain: 'positiveNumber',
  expectedProRepairGain: 'number',
  expectedFlashRepairLift: 'positiveNumber',
  expectedProRepairLift: 'positiveNumber',
  maxMainSrResidual: 'positiveNumber',
  maxMainStepsResidual: 'positiveNumber',
  maxBaselineStepsResidual: 'positiveNumber',
  maxStalenessResidual: 'positiveNumber',
  expectedFlashMsrPost: 'positiveNumber',
  expectedProMsrPost: 'positiveNumber',
  expectedFlashMsrRepair: 'positiveNumber',
  expectedProMsrRepair: 'positiveNumber',
  expectedFlashMsrDrop: 'positiveNumber',
  expectedProMsrDrop: 'positiveNumber',
  expectedFlashPostDeltaPrinted: 'number',
  expectedProPostDeltaPrinted: 'number',
  expectedFlashRepairDeltaPrinted: 'positiveNumber',
  expectedProRepairDeltaPrinted: 'number',
  expectedRepairRateRows: 'positiveInt',
  expectedFlashOccurrencePct: 'percent',
  expectedProOccurrencePct: 'percent',
  expectedFlashApplicationPct: 'percent',
  expectedProApplicationPct: 'percent',
  expectedFlashLiftPp: 'positiveNumber',
  expectedProLiftPp: 'positiveNumber',
  expectedFlashOccurrences: 'positiveInt',
  expectedFlashApplications: 'positiveInt',
  expectedProOccurrences: 'positiveInt',
  expectedProApplications: 'positiveInt',
  expectedFlashShoppingOccurrences: 'positiveInt',
  expectedFlashShoppingApplications: 'positiveInt',
  expectedProShoppingApplications: 'nonNegativeInt',
  maxRepairRateResidual: 'positiveNumber',
  maxOccurrencePct: 'percent',
  minOccurrencePct: 'percent',
  maxApplicationPct: 'percent',
  minApplicationPct: 'percent',
  expectedStrategies: 'positiveInt',
  expectedBaseFlashSr: 'positiveNumber',
  expectedRandomDeleteFlashSr: 'positiveNumber',
  expectedRepairDeleteFlashSr: 'positiveNumber',
  expectedRepairFlashSr: 'positiveNumber',
  expectedRebuildFlashSr: 'positiveNumber',
  expectedBaseProSr: 'positiveNumber',
  expectedRandomDeleteProSr: 'positiveNumber',
  expectedRepairDeleteProSr: 'positiveNumber',
  expectedRepairProSr: 'positiveNumber',
  expectedRebuildProSr: 'positiveNumber',
  expectedBaseFlashMsr: 'positiveNumber',
  expectedRandomDeleteFlashMsr: 'positiveNumber',
  expectedRepairDeleteFlashMsr: 'positiveNumber',
  expectedRepairFlashMsr: 'positiveNumber',
  expectedRebuildFlashMsr: 'positiveNumber',
  expectedBaseProMsr: 'positiveNumber',
  expectedRandomDeleteProMsr: 'positiveNumber',
  expectedRepairDeleteProMsr: 'positiveNumber',
  expectedRepairProMsr: 'positiveNumber',
  expectedRebuildProMsr: 'positiveNumber',
  expectedFlashRandomDelta: 'number',
  expectedProRandomDelta: 'positiveNumber',
  expectedFlashRepairDelta: 'positiveNumber',
  expectedProRepairDelta: 'positiveNumber',
  expectedFlashRepairDeleteDelta: 'positiveNumber',
  expectedProRepairDeleteDelta: 'positiveNumber',
  expectedFlashRebuildSrGain: 'positiveNumber',
  expectedProRebuildSrGain: 'positiveNumber',
  expectedFlashRebuildMsrDrop: 'positiveNumber',
  expectedProRebuildMsrDrop: 'positiveNumber',
  expectedFlashRepairMsrDrop: 'positiveNumber',
  expectedProRepairMsrDrop: 'positiveNumber',
  maxStrategyResidual: 'positiveNumber',
  expectedAblationVariants: 'positiveInt',
  expectedFailureDrivenTotal: 'positiveNumber',
  expectedPlusOtherTotal: 'positiveNumber',
  expectedPlusTracerTotal: 'positiveNumber',
  expectedBothTotal: 'positiveNumber',
  expectedPlusTracerGain: 'positiveNumber',
  expectedPlusOtherLoss: 'number',
  expectedBothVsFailure: 'number',
  expectedGitlabFailure: 'positiveNumber',
  expectedGitlabTracer: 'positiveNumber',
  expectedGitlabTracerDelta: 'number',
  expectedRedditTracerGain: 'positiveNumber',
  expectedShoppingTracerGain: 'positiveNumber',
  expectedAdminTracerDelta: 'number',
  maxAblationSiteResidual: 'positiveNumber',
  maxAblationTotalResidual: 'positiveNumber',
  expectedPairedRows: 'positiveInt',
  expectedRbFlashB: 'positiveInt',
  expectedRbFlashC: 'positiveInt',
  expectedRbProB: 'positiveInt',
  expectedRbProC: 'positiveInt',
  expectedRepairFlashB: 'positiveInt',
  expectedRepairFlashC: 'positiveInt',
  expectedRepairProB: 'positiveInt',
  expectedRepairProC: 'positiveInt',
  expectedNoMemFlashB: 'positiveInt',
  expectedNoMemFlashC: 'positiveInt',
  expectedNoMemProB: 'positiveInt',
  expectedNoMemProC: 'positiveInt',
  expectedRbFlashDelta: 'number',
  expectedRbProDelta: 'number',
  expectedRepairFlashDelta: 'positiveNumber',
  expectedRepairProDelta: 'positiveNumber',
  expectedNoMemFlashDelta: 'number',
  expectedNoMemProDelta: 'number',
  expectedRbFlashP: 'positiveNumber',
  expectedRbProP: 'positiveNumber',
  expectedRepairFlashP: 'positiveNumber',
  expectedRepairProP: 'positiveNumber',
  expectedNoMemFlashP: 'positiveNumber',
  expectedNoMemProP: 'positiveNumber',
  maxPairedDeltaResidual: 'positiveNumber',
  maxPairedPResidual: 'positiveNumber',
  maxSignificantP: 'positiveNumber',
  minNonSignificantP: 'positiveNumber',
  expectedRbFlashCiLow: 'number',
  expectedRbFlashCiHigh: 'number',
  expectedRbProCiLow: 'number',
  expectedRbProCiHigh: 'number',
  expectedRepairFlashCiLow: 'number',
  expectedRepairFlashCiHigh: 'positiveNumber',
  expectedRepairProCiLow: 'number',
  expectedRepairProCiHigh: 'positiveNumber',
  expectedNoMemFlashCiLow: 'number',
  expectedNoMemFlashCiHigh: 'positiveNumber',
  expectedNoMemProCiLow: 'number',
  expectedNoMemProCiHigh: 'positiveNumber',
  expectedMuShiftFlash: 'positiveNumber',
  expectedMuShiftPro: 'positiveNumber',
  expectedMuShiftFlashCiLow: 'number',
  expectedMuShiftFlashCiHigh: 'positiveNumber',
  expectedMuShiftProCiLow: 'number',
  expectedMuShiftProCiHigh: 'positiveNumber',
  maxMuShiftResidual: 'positiveNumber',
  expectedBaselineRows: 'positiveInt',
  expectedNoMemoryTotal: 'positiveNumber',
  expectedSynapseTotal: 'positiveNumber',
  expectedReasoningBankTotal: 'positiveNumber',
  expectedSynapseShopping: 'positiveNumber',
  expectedSynapseAdmin: 'positiveNumber',
  expectedSynapseGitlab: 'positiveNumber',
  expectedSynapseReddit: 'positiveNumber',
  expectedSynapseMaxCellResidual: 'positiveNumber',
  expectedOtherMaxCellResidual: 'number',
  expectedSynapseGain: 'positiveNumber',
  expectedRbOverSynapse: 'positiveNumber',
  expectedRbOverNoMemory: 'positiveNumber',
  maxBaselineResidual: 'positiveNumber',
  expectedConflictRows: 'positiveInt',
  expectedFlashFireN: 'positiveInt',
  expectedFlashNonFireN: 'positiveInt',
  expectedProFireN: 'positiveInt',
  expectedProNonFireN: 'positiveInt',
  expectedFlashFireDelta: 'number',
  expectedFlashNonFireDelta: 'number',
  expectedProFireDelta: 'number',
  expectedProNonFireDelta: 'number',
  expectedFlashFireP: 'positiveNumber',
  expectedFlashNonFireP: 'positiveNumber',
  expectedProFireP: 'positiveNumber',
  expectedProNonFireP: 'positiveNumber',
  expectedFlashWeightedDelta: 'number',
  expectedProWeightedDelta: 'number',
  expectedFlashFireGap: 'positiveNumber',
  expectedProFireGap: 'positiveNumber',
  maxConflictResidual: 'positiveNumber',
  maxConflictWeightedResidual: 'positiveNumber',
  expectedJudgeSites: 'positiveInt',
  expectedJudgeN: 'positiveInt',
  expectedJudgeAccPct: 'percent',
  expectedJudgeKappa: 'positiveNumber',
  expectedJudgeFp: 'positiveInt',
  expectedJudgeFn: 'positiveInt',
  expectedJudgeDisagreements: 'positiveInt',
  expectedMinSiteAcc: 'positiveNumber',
  expectedMinSiteKappa: 'positiveNumber',
  expectedJudgeAccResidual: 'number',
  expectedJudgeKappaWeighted: 'positiveNumber',
  maxJudgeKappaResidual: 'positiveNumber',
  expectedHumanMsrPct: 'percent',
  expectedJudgeMsrPct: 'percent',
  expectedHumanJudgeGap: 'positiveNumber',
  expectedHumanJudgeFnFpGap: 'positiveNumber',
  maxHumanGapResidual: 'positiveNumber',
  expectedTracerModels: 'positiveInt',
  expectedFlashTpr: 'positiveNumber',
  expectedFlashFpr: 'positiveNumber',
  expectedProTpr: 'positiveNumber',
  expectedProFpr: 'positiveNumber',
  expectedFlashTprFlagged: 'positiveInt',
  expectedFlashTprTotal: 'positiveInt',
  expectedFlashFprFlagged: 'positiveInt',
  expectedFlashFprTotal: 'positiveInt',
  expectedProTprFlagged: 'positiveInt',
  expectedProTprTotal: 'positiveInt',
  expectedProFprFlagged: 'positiveInt',
  expectedProFprTotal: 'positiveInt',
  expectedCombinedTpr: 'positiveNumber',
  expectedCombinedFpr: 'positiveNumber',
  expectedCombinedFlagged: 'positiveInt',
  expectedCombinedStaleTotal: 'positiveInt',
  expectedCombinedFprFlagged: 'positiveInt',
  expectedCombinedFprTotal: 'positiveInt',
  expectedTotalFailures: 'positiveInt',
  expectedPrecisionPct: 'percent',
  expectedStaleFailureSharePct: 'percent',
  maxTracerResidual: 'positiveNumber',
  maxTracerTprPct: 'percent',
  expectedCostRows: 'positiveInt',
  expectedFlashBaseCost: 'number',
  expectedProBaseCost: 'number',
  expectedRepairCostFlash: 'positiveNumber',
  expectedRepairCostPro: 'positiveNumber',
  expectedRebuildCostFlash: 'positiveNumber',
  expectedRebuildCostPro: 'positiveNumber',
  expectedFlashRebuildMultiple: 'positiveNumber',
  expectedProRebuildMultiple: 'positiveNumber',
  expectedFlashRebuildMultiplePrinted: 'positiveNumber',
  expectedProRebuildMultiplePrinted: 'positiveNumber',
  expectedFlashRepairSharePct: 'percent',
  expectedProRepairSharePct: 'percent',
  expectedFlashRepairTotalCalls: 'positiveInt',
  expectedProRepairTotalCalls: 'positiveInt',
  expectedFlashCallMultiple: 'positiveNumber',
  expectedProCallMultiple: 'positiveNumber',
  expectedFlashPerCall: 'positiveNumber',
  expectedProPerCall: 'positiveNumber',
  expectedFlashJudgeCalls: 'positiveInt',
  expectedFlashRepairCalls: 'positiveInt',
  expectedProJudgeCalls: 'positiveInt',
  expectedProRepairCalls: 'positiveInt',
  expectedFlashRebuildCalls: 'positiveInt',
  expectedProRebuildCalls: 'positiveInt',
  expectedFlashRepairDeleteCost: 'positiveNumber',
  expectedProRepairDeleteCost: 'positiveNumber',
  maxMultipleResidual: 'positiveNumber',
  maxPerCallResidual: 'positiveNumber',
  minRebuildCostMultiple: 'positiveNumber',
  minProRebuildCostMultiple: 'positiveNumber',
  minRepairWithinRebuildSharePct: 'percent',
  maxRepairWithinRebuildSharePct: 'percent',
  expectedReplayEpisodes: 'positiveInt',
  expectedReplayMemories: 'positiveInt',
  expectedReplayPolicies: 'positiveInt',
  expectedStaleMemories: 'positiveInt',
  expectedStaleSharePct: 'percent',
  expectedNoMemorySuccesses: 'positiveInt',
  expectedFrozenSuccesses: 'positiveInt',
  expectedRandomDeleteSuccesses: 'positiveInt',
  expectedRepairDeleteSuccesses: 'positiveInt',
  expectedRepairSuccesses: 'positiveInt',
  expectedRebuildSuccesses: 'positiveInt',
  expectedFrozenHarmEpisodes: 'positiveInt',
  expectedFrozenHelpEpisodes: 'positiveInt',
  expectedFrozenNetGain: 'nonNegativeInt',
  expectedRepairLift: 'positiveInt',
  expectedRepairStaleFinal: 'positiveInt',
  expectedFrozenStaleFinal: 'positiveInt',
  expectedRepairDeleteStaleFinal: 'positiveInt',
  expectedRandomDeleteStaleFinal: 'positiveInt',
  expectedRebuildStaleFinal: 'nonNegativeInt',
  expectedRepairStaleFailures: 'positiveInt',
  expectedRepairApplications: 'positiveInt',
  expectedDeleteVsRepairDelta: 'number',
  expectedRandomVsFrozenDelta: 'number',
  expectedRepairJudgeCalls: 'positiveInt',
  expectedRepairRepairCalls: 'positiveInt',
  expectedRepairDeleteJudgeCalls: 'positiveInt',
  expectedRandomDeleteJudgeCalls: 'positiveInt',
  expectedRebuildCalls: 'positiveInt',
  expectedRebuildCostMultiple: 'positiveNumber',
  minRebuildReplayMultiple: 'positiveNumber',
  expectedUniqueSignatures: 'positiveInt',
  minFrozenHarmEpisodes: 'positiveInt',
  expectedRepairedMemories: 'positiveInt',
  expectedDeletedMemoriesRandom: 'positiveInt',
  expectedDeletedMemoriesRepairDelete: 'positiveInt',
  expectedFrozenHarmMin: 'positiveInt',
} as const;

export type EdrThresholdKind = (typeof EDR_THRESHOLD_KINDS)[keyof typeof EDR_THRESHOLD_KINDS];
export type EdrThresholds = {
  readonly [K in keyof typeof EDR_THRESHOLD_KINDS]:
    (typeof EDR_THRESHOLD_KINDS)[K] extends 'string' ? string
      : (typeof EDR_THRESHOLD_KINDS)[K] extends 'boolean' ? boolean
        : number;
};

// ---------------------------------------------------------------- input types

export type EdrSourceInput = { readonly path: string; readonly sha256: string };

export type EdrPaperInput = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly venue: string;
};

export type EdrReferenceInput = {
  readonly paper: EdrPaperInput;
  readonly note: string;
  readonly headline: string;
  readonly ledger: EdrSourceInput;
  readonly reported: { readonly [K in (typeof EDR_REPORTED_KEYS)[number]]: K extends 'benchmark' ? string : number };
};

export type EdrSiteRowInput = {
  readonly id: string;
  readonly train: number;
  readonly test: number;
  readonly total: number;
};

export type EdrOperatorRowInput = {
  readonly id: string;
  readonly shopping: number;
  readonly shoppingAdmin: number;
  readonly gitlab: number;
  readonly reddit: number;
  readonly total: number;
};

export type EdrRepresentativeInput = {
  readonly site: string;
  readonly operator: string;
  readonly target: string;
  readonly change: string;
};

export type EdrDatasetInput = {
  readonly sites: readonly EdrSiteRowInput[];
  readonly splits: { readonly train: number; readonly test: number; readonly total: number };
  readonly operators: readonly EdrOperatorRowInput[];
  readonly operatorTotals: {
    readonly shopping: number;
    readonly shoppingAdmin: number;
    readonly gitlab: number;
    readonly reddit: number;
    readonly total: number;
  };
  readonly templates: readonly string[];
  readonly representative: readonly EdrRepresentativeInput[];
};

export type EdrSiteMetricInput = { readonly sr: number; readonly steps: number };

export type EdrSiteMetricsInput = {
  readonly shopping: EdrSiteMetricInput;
  readonly shoppingAdmin: EdrSiteMetricInput;
  readonly gitlab: EdrSiteMetricInput;
  readonly reddit: EdrSiteMetricInput;
};

export type EdrMainRowInput = {
  readonly model: string;
  readonly condition: string;
  readonly environment: string;
  readonly usesPreDriftMemory: boolean;
  readonly sites: EdrSiteMetricsInput;
  readonly total: EdrSiteMetricInput;
};

export type EdrStalenessRowInput = {
  readonly model: string;
  readonly msrPost: number;
  readonly postMu: number;
  readonly postDeltaPrinted: number;
  readonly repairMsr: number;
  readonly repairMu: number;
  readonly repairDeltaPrinted: number;
  readonly preMu: number;
};

export type EdrRepairRateRowInput = {
  readonly model: string;
  readonly site: string;
  readonly n: number;
  readonly occurrencePct: number;
  readonly applicationPct: number;
  readonly liftPp: number;
};

export type EdrStrategyRowInput = {
  readonly id: string;
  readonly flashSr: number;
  readonly flashMsr: number;
  readonly proSr: number;
  readonly proMsr: number;
};

export type EdrAblationRowInput = {
  readonly variant: string;
  readonly shopping: number;
  readonly shoppingAdmin: number;
  readonly gitlab: number;
  readonly reddit: number;
  readonly total: number;
};

export type EdrPairedRowInput = {
  readonly comparison: string;
  readonly model: string;
  readonly b: number;
  readonly c: number;
  readonly deltaPp: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly pExact: number;
};

export type EdrMuShiftRowInput = {
  readonly model: string;
  readonly decreasePp: number;
  readonly ciLow: number;
  readonly ciHigh: number;
};

export type EdrBaselineRowInput = {
  readonly method: string;
  readonly sites: EdrSiteMetricsInput;
  readonly total: EdrSiteMetricInput;
};

export type EdrConflictRowInput = {
  readonly model: string;
  readonly group: string;
  readonly n: number;
  readonly deltaPp: number;
  readonly pExact: number;
};

export type EdrJudgeRowInput = {
  readonly site: string;
  readonly n: number;
  readonly accPct: number;
  readonly kappa: number;
  readonly fp: number;
  readonly fn: number;
};

export type EdrJudgeTotalInput = {
  readonly n: number;
  readonly accPct: number;
  readonly kappa: number;
  readonly fp: number;
  readonly fn: number;
};

export type EdrJudgeInput = {
  readonly rows: readonly EdrJudgeRowInput[];
  readonly total: EdrJudgeTotalInput;
  readonly humanMsrPct: number;
  readonly judgeMsrPct: number;
};

export type EdrTracerRowInput = {
  readonly model: string;
  readonly tprPct: number;
  readonly tprFlagged: number;
  readonly tprTotal: number;
  readonly fprPct: number;
  readonly fprFlagged: number;
  readonly fprTotal: number;
};

export type EdrCostRowInput = {
  readonly model: string;
  readonly policy: string;
  readonly judgeCalls: number;
  readonly repairCalls: number;
  readonly costUsd: number;
};

export type EdrReplayEpisodeInput = {
  readonly id: string;
  readonly memId: string;
  readonly driftKind: string;
  readonly memoryApplicable: boolean;
  readonly tracerFlags: boolean;
  readonly sourceAvailable: boolean;
  readonly noMemorySucceeds: boolean;
};

export type EdrReplayInput = {
  readonly memories: readonly string[];
  readonly staleMemories: readonly string[];
  readonly episodes: readonly EdrReplayEpisodeInput[];
  readonly policies: readonly string[];
};

export type EdrInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: EdrSourceInput;
  readonly reference: EdrReferenceInput;
  readonly thresholds: EdrThresholds;
  readonly dataset: EdrDatasetInput;
  readonly main: readonly EdrMainRowInput[];
  readonly staleness: readonly EdrStalenessRowInput[];
  readonly repairRates: readonly EdrRepairRateRowInput[];
  readonly strategies: readonly EdrStrategyRowInput[];
  readonly ablation: readonly EdrAblationRowInput[];
  readonly paired: readonly EdrPairedRowInput[];
  readonly muShift: readonly EdrMuShiftRowInput[];
  readonly baselines: readonly EdrBaselineRowInput[];
  readonly conflict: readonly EdrConflictRowInput[];
  readonly judge: EdrJudgeInput;
  readonly tracer: readonly EdrTracerRowInput[];
  readonly costs: readonly EdrCostRowInput[];
  readonly replay: EdrReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types

export type EdrDatasetReading = {
  readonly sites: number;
  readonly trainTasks: number;
  readonly testTasks: number;
  readonly tasksTotal: number;
  readonly testSharePct: number;
  readonly trainSharePct: number;
  readonly shoppingTrain: number;
  readonly shoppingTest: number;
  readonly shoppingTotal: number;
  readonly shoppingAdminTrain: number;
  readonly shoppingAdminTest: number;
  readonly shoppingAdminTotal: number;
  readonly gitlabTrain: number;
  readonly gitlabTest: number;
  readonly gitlabTotal: number;
  readonly redditTrain: number;
  readonly redditTest: number;
  readonly redditTotal: number;
  readonly siteRowResidual: number;
  readonly operators: number;
  readonly templates: number;
  readonly representative: number;
  readonly uiRenameRules: number;
  readonly menuIndirectionRules: number;
  readonly confirmationModalRules: number;
  readonly menuInjectionRules: number;
  readonly workflowRules: number;
  readonly uiGroundingPct: number;
  readonly workflowPct: number;
  readonly rulesPerSite: number;
  readonly operatorRowResidual: number;
};

export type EdrMainReading = {
  readonly rows: number;
  readonly models: number;
  readonly conditions: number;
  readonly tasks: number;
  readonly maxSrResidual: number;
  readonly maxStepsResidual: number;
  readonly flashE0NoMem: number;
  readonly flashE0Rb: number;
  readonly flashE1NoMem: number;
  readonly flashE1Rb: number;
  readonly flashE1Repair: number;
  readonly proE0NoMem: number;
  readonly proE0Rb: number;
  readonly proE1NoMem: number;
  readonly proE1Rb: number;
  readonly proE1Repair: number;
  readonly flashPreGain: number;
  readonly flashPostGain: number;
  readonly proPreGain: number;
  readonly proPostGain: number;
  readonly flashRepairGain: number;
  readonly proRepairGain: number;
  readonly flashRepairLift: number;
  readonly proRepairLift: number;
};

export type EdrStalenessReading = {
  readonly rows: number;
  readonly flashMsrPost: number;
  readonly proMsrPost: number;
  readonly flashMsrRepair: number;
  readonly proMsrRepair: number;
  readonly flashMsrDrop: number;
  readonly proMsrDrop: number;
  readonly flashPreMu: number;
  readonly flashPostMu: number;
  readonly flashRepairMu: number;
  readonly proPreMu: number;
  readonly proPostMu: number;
  readonly proRepairMu: number;
  readonly flashPostDeltaComputed: number;
  readonly proPostDeltaComputed: number;
  readonly flashRepairDeltaComputed: number;
  readonly proRepairDeltaComputed: number;
  readonly flashPostDeltaPrinted: number;
  readonly proPostDeltaPrinted: number;
  readonly flashRepairDeltaPrinted: number;
  readonly proRepairDeltaPrinted: number;
  readonly maxResidual: number;
};

export type EdrRepairReading = {
  readonly rows: number;
  readonly flashOccurrences: number;
  readonly flashApplications: number;
  readonly proOccurrences: number;
  readonly proApplications: number;
  readonly flashOccurrencePct: number;
  readonly proOccurrencePct: number;
  readonly flashApplicationPct: number;
  readonly proApplicationPct: number;
  readonly flashLiftPp: number;
  readonly proLiftPp: number;
  readonly flashShoppingOccurrences: number;
  readonly flashShoppingApplications: number;
  readonly proShoppingApplications: number;
  readonly occurrenceAboveApplication: boolean;
  readonly maxResidual: number;
  readonly maxLiftResidual: number;
};

export type EdrStrategyReading = {
  readonly rows: number;
  readonly flashBaseSr: number;
  readonly flashRandomSr: number;
  readonly flashRepairDeleteSr: number;
  readonly flashRepairSr: number;
  readonly flashRebuildSr: number;
  readonly proBaseSr: number;
  readonly proRandomSr: number;
  readonly proRepairDeleteSr: number;
  readonly proRepairSr: number;
  readonly proRebuildSr: number;
  readonly flashBaseMsr: number;
  readonly flashRandomMsr: number;
  readonly flashRepairDeleteMsr: number;
  readonly flashRepairMsr: number;
  readonly flashRebuildMsr: number;
  readonly proBaseMsr: number;
  readonly proRandomMsr: number;
  readonly proRepairDeleteMsr: number;
  readonly proRepairMsr: number;
  readonly proRebuildMsr: number;
  readonly flashRandomDelta: number;
  readonly proRandomDelta: number;
  readonly flashRepairDelta: number;
  readonly proRepairDelta: number;
  readonly flashRepairDeleteDelta: number;
  readonly proRepairDeleteDelta: number;
  readonly flashRebuildSrGain: number;
  readonly proRebuildSrGain: number;
  readonly flashRebuildMsrDrop: number;
  readonly proRebuildMsrDrop: number;
  readonly flashRepairMsrDrop: number;
  readonly proRepairMsrDrop: number;
  readonly flashRandomMsrDrop: number;
  readonly proRandomMsrDrop: number;
  readonly rebuildBestSr: boolean;
  readonly rebuildBestMsr: boolean;
  readonly randomFlashWorse: boolean;
  readonly randomProBetter: boolean;
  readonly maxResidual: number;
};

export type EdrAblationReading = {
  readonly rows: number;
  readonly failureDrivenTotal: number;
  readonly plusOtherTotal: number;
  readonly plusTracerTotal: number;
  readonly bothTotal: number;
  readonly plusTracerGain: number;
  readonly plusOtherLoss: number;
  readonly bothVsFailure: number;
  readonly gitlabFailure: number;
  readonly gitlabTracer: number;
  readonly gitlabTracerDelta: number;
  readonly redditTracerGain: number;
  readonly shoppingTracerGain: number;
  readonly adminTracerDelta: number;
  readonly tracerMatchesRepair: boolean;
  readonly maxTotalResidual: number;
};

export type EdrPairedReading = {
  readonly rows: number;
  readonly tasks: number;
  readonly rbFlashB: number;
  readonly rbFlashC: number;
  readonly rbFlashDelta: number;
  readonly rbFlashP: number;
  readonly rbProB: number;
  readonly rbProC: number;
  readonly rbProDelta: number;
  readonly rbProP: number;
  readonly repairFlashB: number;
  readonly repairFlashC: number;
  readonly repairFlashDelta: number;
  readonly repairFlashP: number;
  readonly repairProB: number;
  readonly repairProC: number;
  readonly repairProDelta: number;
  readonly repairProP: number;
  readonly noMemFlashB: number;
  readonly noMemFlashC: number;
  readonly noMemFlashDelta: number;
  readonly noMemFlashP: number;
  readonly noMemProB: number;
  readonly noMemProC: number;
  readonly noMemProDelta: number;
  readonly noMemProP: number;
  readonly rbFlashCiLow: number;
  readonly rbFlashCiHigh: number;
  readonly rbProCiLow: number;
  readonly rbProCiHigh: number;
  readonly repairFlashCiLow: number;
  readonly repairFlashCiHigh: number;
  readonly repairProCiLow: number;
  readonly repairProCiHigh: number;
  readonly noMemFlashCiLow: number;
  readonly noMemFlashCiHigh: number;
  readonly noMemProCiLow: number;
  readonly noMemProCiHigh: number;
  readonly rbFlashSignificant: boolean;
  readonly rbProSignificant: boolean;
  readonly repairFlashSignificant: boolean;
  readonly repairProSignificant: boolean;
  readonly noMemFlashSignificant: boolean;
  readonly noMemProSignificant: boolean;
  readonly maxDeltaResidual: number;
  readonly maxPResidual: number;
  readonly muShiftFlash: number;
  readonly muShiftPro: number;
  readonly muShiftFlashCiLow: number;
  readonly muShiftFlashCiHigh: number;
  readonly muShiftProCiLow: number;
  readonly muShiftProCiHigh: number;
  readonly muShiftIncludesZero: boolean;
  readonly muShiftPointMatches: boolean;
};

export type EdrBaselineReading = {
  readonly rows: number;
  readonly noMemoryTotal: number;
  readonly synapseTotal: number;
  readonly reasoningBankTotal: number;
  readonly synapseShopping: number;
  readonly synapseAdmin: number;
  readonly synapseGitlab: number;
  readonly synapseReddit: number;
  readonly reasoningBankMatchesMain: boolean;
  readonly noMemoryMatchesMain: boolean;
  readonly synapseGain: number;
  readonly rbOverSynapse: number;
  readonly rbOverNoMemory: number;
  readonly synapseMaxCellResidual: number;
  readonly otherMaxCellResidual: number;
  readonly maxStepResidual: number;
};

export type EdrConflictReading = {
  readonly rows: number;
  readonly flashFireN: number;
  readonly flashNonFireN: number;
  readonly proFireN: number;
  readonly proNonFireN: number;
  readonly flashFireDelta: number;
  readonly flashNonFireDelta: number;
  readonly proFireDelta: number;
  readonly proNonFireDelta: number;
  readonly flashFireP: number;
  readonly flashNonFireP: number;
  readonly proFireP: number;
  readonly proNonFireP: number;
  readonly flashWeightedDelta: number;
  readonly proWeightedDelta: number;
  readonly flashFireGap: number;
  readonly proFireGap: number;
  readonly nonFireAlsoNegative: boolean;
  readonly fireSignificant: boolean;
  readonly nonFireNotSignificant: boolean;
  readonly maxWeightedResidual: number;
};

export type EdrJudgeReading = {
  readonly sites: number;
  readonly n: number;
  readonly accPct: number;
  readonly kappa: number;
  readonly fp: number;
  readonly fn: number;
  readonly disagreements: number;
  readonly minSiteAcc: number;
  readonly minSiteKappa: number;
  readonly weightedKappa: number;
  readonly accResidual: number;
  readonly kappaResidual: number;
  readonly humanMsrPct: number;
  readonly judgeMsrPct: number;
  readonly humanJudgeGap: number;
  readonly fnMinusFp: number;
  readonly fnFpGapPp: number;
  readonly humanGapResidual: number;
  readonly judgeStaleCount: number;
  readonly humanStaleCount: number;
  readonly staleCountGap: number;
  readonly underestimates: boolean;
};

export type EdrTracerReading = {
  readonly models: number;
  readonly flashTpr: number;
  readonly flashFpr: number;
  readonly proTpr: number;
  readonly proFpr: number;
  readonly tprFlagged: number;
  readonly tprTotal: number;
  readonly fprFlagged: number;
  readonly fprTotal: number;
  readonly combinedTpr: number;
  readonly combinedFpr: number;
  readonly totalFailures: number;
  readonly precisionPct: number;
  readonly staleFailureSharePct: number;
  readonly tprBelowSixty: boolean;
  readonly maxResidual: number;
};

export type EdrCostReading = {
  readonly rows: number;
  readonly flashBaseUsd: number;
  readonly flashRepairDeleteUsd: number;
  readonly flashRepairUsd: number;
  readonly flashRebuildUsd: number;
  readonly proBaseUsd: number;
  readonly proRepairDeleteUsd: number;
  readonly proRepairUsd: number;
  readonly proRebuildUsd: number;
  readonly flashRebuildMultiple: number;
  readonly proRebuildMultiple: number;
  readonly flashRepairSharePct: number;
  readonly proRepairSharePct: number;
  readonly flashRepairTotalCalls: number;
  readonly proRepairTotalCalls: number;
  readonly flashCallMultiple: number;
  readonly proCallMultiple: number;
  readonly flashPerCall: number;
  readonly proPerCall: number;
  readonly flashJudgeCalls: number;
  readonly flashRepairCalls: number;
  readonly proJudgeCalls: number;
  readonly proRepairCalls: number;
  readonly flashRebuildCalls: number;
  readonly proRebuildCalls: number;
};

export type EdrPolicyKey = (typeof EDR_POLICY_IDS)[number];
export type EdrKeyedNumber = { readonly [K in EdrPolicyKey]: number };
export type EdrKeyedIds = { readonly [K in EdrPolicyKey]: readonly string[] };
export type EdrKeyedSignature = { readonly [K in EdrPolicyKey]: string };

export type EdrReplayReading = {
  readonly episodes: number;
  readonly memories: number;
  readonly policies: number;
  readonly staleMemories: number;
  readonly staleSharePct: number;
  readonly successes: EdrKeyedNumber;
  readonly failures: EdrKeyedIds;
  readonly signatures: EdrKeyedSignature;
  readonly staleFinal: EdrKeyedNumber;
  readonly judgeCalls: EdrKeyedNumber;
  readonly repairCalls: EdrKeyedNumber;
  readonly rebuildCalls: EdrKeyedNumber;
  readonly frozenHarmEpisodes: readonly string[];
  readonly frozenHelpEpisodes: readonly string[];
  readonly frozenNetGain: number;
  readonly repairLift: number;
  readonly repairStaleFailures: number;
  readonly repairApplications: number;
  readonly deleteVsRepairDelta: number;
  readonly randomVsFrozenDelta: number;
  readonly repairCostUnits: number;
  readonly rebuildCostUnits: number;
  readonly rebuildCostMultiple: number;
  readonly uniqueSignatures: number;
  readonly repairedMemories: readonly string[];
  readonly deletedRandom: readonly string[];
  readonly deletedRepairDelete: readonly string[];
  readonly repairFixesStale: boolean;
  readonly sourceMissingBlocksRepair: boolean;
  readonly triggerEpisodeNotRerun: boolean;
  readonly rebuiltClean: boolean;
};

export type EdrReading = {
  readonly dataset: EdrDatasetReading;
  readonly main: EdrMainReading;
  readonly staleness: EdrStalenessReading;
  readonly repair: EdrRepairReading;
  readonly strategies: EdrStrategyReading;
  readonly ablation: EdrAblationReading;
  readonly paired: EdrPairedReading;
  readonly baselines: EdrBaselineReading;
  readonly conflict: EdrConflictReading;
  readonly judge: EdrJudgeReading;
  readonly tracer: EdrTracerReading;
  readonly costs: EdrCostReading;
  readonly replay: EdrReplayReading;
};

export type EdrCore = {
  readonly datasetCompositionReconciles: boolean;
  readonly driftOperatorMixReconciles: boolean;
  readonly mainTableCountsReconcile: boolean;
  readonly stalenessUtilityReconciles: boolean;
  readonly repairOccurrenceReconciles: boolean;
  readonly strategyTradeoffHolds: boolean;
  readonly ablationVariantOrder: boolean;
  readonly pairedComparisonsAgree: boolean;
  readonly muShiftNotSignificant: boolean;
  readonly baselineReproduction: boolean;
  readonly conflictFireGradient: boolean;
  readonly judgeValidationHolds: boolean;
  readonly tracerFlaggingReconciles: boolean;
  readonly costLedgerReconciles: boolean;
  readonly replayStaleQuarter: boolean;
  readonly replayFrozenHarm: boolean;
  readonly replayRepairLift: boolean;
  readonly replayRepairBoundaries: boolean;
  readonly replayRepairStaleReduced: boolean;
  readonly replayDeleteBelowRepair: boolean;
  readonly replayRandomInconsistent: boolean;
  readonly replayRebuildBestCostly: boolean;
};

export type EdrVerdict = EdrCore & { readonly replicationVerified: boolean };

export type EdrDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type EdrRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: EdrSourceInput;
  readonly reading: EdrReading;
  readonly verdict: EdrVerdict;
  readonly reference: EdrReferenceInput;
  readonly dimensions: readonly EdrDimension[];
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

function probability(value: unknown, label: string): number {
  const n = finiteNumber(value, label);
  if (n < 0 || n > 1) throw new RangeError(`${label}: expected probability in [0, 1]`);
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

function booleanField(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new TypeError(`${label}: expected boolean`);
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

function checkThreshold(kind: EdrThresholdKind, value: unknown, label: string): void {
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

function validateThresholds(value: unknown): asserts value is EdrThresholds {
  const obj = requireObject(value, 'thresholds');
  const expected = Object.keys(EDR_THRESHOLD_KINDS);
  for (const key of expected) {
    if (!(key in obj)) throw new TypeError(`thresholds.${key}: missing`);
    checkThreshold(EDR_THRESHOLD_KINDS[key as keyof typeof EDR_THRESHOLD_KINDS], obj[key], `thresholds.${key}`);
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
  allowKeys(obj, 'reference.paper', ['title', 'authors', 'arxiv', 'url', 'submitted', 'venue']);
  nonEmpty(obj['title'], 'reference.paper.title');
  const authors = requireStringArray(obj['authors'], 'reference.paper.authors');
  if (authors.length === 0) throw new RangeError('reference.paper.authors: expected non-empty list');
  nonEmpty(obj['arxiv'], 'reference.paper.arxiv');
  nonEmpty(obj['url'], 'reference.paper.url');
  nonEmpty(obj['submitted'], 'reference.paper.submitted');
  nonEmpty(obj['venue'], 'reference.paper.venue');
}

function validateReference(value: unknown): void {
  const obj = requireObject(value, 'reference');
  allowKeys(obj, 'reference', ['paper', 'note', 'headline', 'ledger', 'reported']);
  validatePaper(obj['paper']);
  nonEmpty(obj['note'], 'reference.note');
  nonEmpty(obj['headline'], 'reference.headline');
  validateSource(obj['ledger'], 'reference.ledger');
  const reported = requireObject(obj['reported'], 'reference.reported');
  for (const key of EDR_REPORTED_KEYS) {
    if (!(key in reported)) throw new TypeError(`reference.reported.${key}: missing`);
    if (key === 'benchmark') nonEmpty(reported[key], 'reference.reported.benchmark');
    else finiteNumber(reported[key], `reference.reported.${key}`);
  }
  allowKeys(reported, 'reference.reported', EDR_REPORTED_KEYS);
}

function validateSiteRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'train', 'test', 'total']);
  enumField(obj['id'], `${label}.id`, EDR_SITE_IDS);
  positiveInt(obj['train'], `${label}.train`);
  positiveInt(obj['test'], `${label}.test`);
  positiveInt(obj['total'], `${label}.total`);
  if ((obj['train'] as number) + (obj['test'] as number) !== (obj['total'] as number)) {
    throw new RangeError(`${label}: train + test must equal total`);
  }
}

function validateOperatorRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']);
  enumField(obj['id'], `${label}.id`, EDR_OPERATOR_IDS);
  for (const key of ['shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']) {
    nonNegativeInt(obj[key], `${label}.${key}`);
  }
}

function validateRepresentativeRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['site', 'operator', 'target', 'change']);
  enumField(obj['site'], `${label}.site`, EDR_SITE_IDS);
  enumField(obj['operator'], `${label}.operator`, EDR_OPERATOR_IDS);
  nonEmpty(obj['target'], `${label}.target`);
  nonEmpty(obj['change'], `${label}.change`);
}

function validateDataset(value: unknown): void {
  const obj = requireObject(value, 'dataset');
  allowKeys(obj, 'dataset', ['sites', 'splits', 'operators', 'operatorTotals', 'templates', 'representative']);
  const sites = obj['sites'];
  if (!Array.isArray(sites) || sites.length !== EDR_EXPECTED_SITES) {
    throw new RangeError('dataset.sites: expected four site rows');
  }
  sites.forEach((row, index) => validateSiteRow(row, `dataset.sites[${index}]`));
  const siteIds = sites.map((row) => (row as Record<string, unknown>)['id'] as string);
  if (new Set(siteIds).size !== EDR_EXPECTED_SITES) throw new RangeError('dataset.sites: duplicate site id');
  const splits = requireObject(obj['splits'], 'dataset.splits');
  allowKeys(splits, 'dataset.splits', ['train', 'test', 'total']);
  positiveInt(splits['train'], 'dataset.splits.train');
  positiveInt(splits['test'], 'dataset.splits.test');
  positiveInt(splits['total'], 'dataset.splits.total');
  const operators = obj['operators'];
  if (!Array.isArray(operators) || operators.length !== EDR_EXPECTED_OPERATORS) {
    throw new RangeError('dataset.operators: expected four operator rows');
  }
  operators.forEach((row, index) => validateOperatorRow(row, `dataset.operators[${index}]`));
  const opIds = operators.map((row) => (row as Record<string, unknown>)['id'] as string);
  if (new Set(opIds).size !== EDR_EXPECTED_OPERATORS) throw new RangeError('dataset.operators: duplicate operator id');
  const totals = requireObject(obj['operatorTotals'], 'dataset.operatorTotals');
  allowKeys(totals, 'dataset.operatorTotals', ['shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']);
  for (const key of ['shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']) {
    nonNegativeInt(totals[key], `dataset.operatorTotals.${key}`);
  }
  const templates = exactIds(obj['templates'], 'dataset.templates', EDR_OPERATOR_IDS);
  if (templates.length !== EDR_EXPECTED_TEMPLATES) throw new RangeError('dataset.templates: expected four templates');
  const representative = obj['representative'];
  if (!Array.isArray(representative) || representative.length !== EDR_EXPECTED_REPRESENTATIVE) {
    throw new RangeError('dataset.representative: expected four rules');
  }
  representative.forEach((row, index) => validateRepresentativeRow(row, `dataset.representative[${index}]`));
}

function validateSiteMetric(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['sr', 'steps']);
  percent(obj['sr'], `${label}.sr`);
  positiveNumber(obj['steps'], `${label}.steps`);
}

function validateSiteMetrics(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['shopping', 'shoppingAdmin', 'gitlab', 'reddit']);
  for (const site of EDR_SITE_IDS) validateSiteMetric(obj[site], `${label}.${site}`);
}

function validateMainRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'condition', 'environment', 'usesPreDriftMemory', 'sites', 'total']);
  enumField(obj['model'], `${label}.model`, EDR_MODEL_IDS);
  enumField(obj['condition'], `${label}.condition`, EDR_CONDITION_IDS);
  enumField(obj['environment'], `${label}.environment`, ['E0', 'E1']);
  booleanField(obj['usesPreDriftMemory'], `${label}.usesPreDriftMemory`);
  validateSiteMetrics(obj['sites'], `${label}.sites`);
  validateSiteMetric(obj['total'], `${label}.total`);
}

function validateMain(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_MAIN_ROWS) {
    throw new RangeError('main: expected ten rows');
  }
  value.forEach((row, index) => validateMainRow(row, `main[${index}]`));
  const keys = value.map((row) => {
    const r = row as Record<string, unknown>;
    return `${r['model'] as string}:${r['condition'] as string}:${r['environment'] as string}`;
  });
  if (new Set(keys).size !== EDR_EXPECTED_MAIN_ROWS) throw new RangeError('main: duplicate model/condition/environment');
}

function validateStalenessRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'msrPost', 'postMu', 'postDeltaPrinted', 'repairMsr', 'repairMu', 'repairDeltaPrinted', 'preMu']);
  enumField(obj['model'], `${label}.model`, EDR_MODEL_IDS);
  percent(obj['msrPost'], `${label}.msrPost`);
  finiteNumber(obj['postMu'], `${label}.postMu`);
  finiteNumber(obj['postDeltaPrinted'], `${label}.postDeltaPrinted`);
  percent(obj['repairMsr'], `${label}.repairMsr`);
  finiteNumber(obj['repairMu'], `${label}.repairMu`);
  finiteNumber(obj['repairDeltaPrinted'], `${label}.repairDeltaPrinted`);
  finiteNumber(obj['preMu'], `${label}.preMu`);
}

function validateStaleness(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_STALENESS_ROWS) {
    throw new RangeError('staleness: expected two rows');
  }
  value.forEach((row, index) => validateStalenessRow(row, `staleness[${index}]`));
  const models = value.map((row) => (row as Record<string, unknown>)['model'] as string);
  if (new Set(models).size !== EDR_EXPECTED_STALENESS_ROWS) throw new RangeError('staleness: duplicate model');
}

function validateRepairRateRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'site', 'n', 'occurrencePct', 'applicationPct', 'liftPp']);
  enumField(obj['model'], `${label}.model`, EDR_MODEL_IDS);
  enumField(obj['site'], `${label}.site`, ['shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']);
  positiveInt(obj['n'], `${label}.n`);
  percent(obj['occurrencePct'], `${label}.occurrencePct`);
  percent(obj['applicationPct'], `${label}.applicationPct`);
  finiteNumber(obj['liftPp'], `${label}.liftPp`);
}

function validateRepairRates(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_REPAIR_RATE_ROWS) {
    throw new RangeError('repairRates: expected ten rows');
  }
  value.forEach((row, index) => validateRepairRateRow(row, `repairRates[${index}]`));
  const keys = value.map((row) => {
    const r = row as Record<string, unknown>;
    return `${r['model'] as string}:${r['site'] as string}`;
  });
  if (new Set(keys).size !== EDR_EXPECTED_REPAIR_RATE_ROWS) throw new RangeError('repairRates: duplicate model/site');
}

function validateStrategyRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'flashSr', 'flashMsr', 'proSr', 'proMsr']);
  enumField(obj['id'], `${label}.id`, EDR_STRATEGY_IDS);
  percent(obj['flashSr'], `${label}.flashSr`);
  percent(obj['flashMsr'], `${label}.flashMsr`);
  percent(obj['proSr'], `${label}.proSr`);
  percent(obj['proMsr'], `${label}.proMsr`);
}

function validateStrategies(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_STRATEGIES) {
    throw new RangeError('strategies: expected five rows');
  }
  value.forEach((row, index) => validateStrategyRow(row, `strategies[${index}]`));
  const ids = value.map((row) => (row as Record<string, unknown>)['id'] as string);
  if (new Set(ids).size !== EDR_EXPECTED_STRATEGIES) throw new RangeError('strategies: duplicate id');
}

function validateAblationRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['variant', 'shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']);
  enumField(obj['variant'], `${label}.variant`, EDR_ABLATION_IDS);
  for (const key of ['shopping', 'shoppingAdmin', 'gitlab', 'reddit', 'total']) {
    percent(obj[key], `${label}.${key}`);
  }
}

function validateAblation(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_ABLATION) {
    throw new RangeError('ablation: expected four variants');
  }
  value.forEach((row, index) => validateAblationRow(row, `ablation[${index}]`));
  const ids = value.map((row) => (row as Record<string, unknown>)['variant'] as string);
  if (new Set(ids).size !== EDR_EXPECTED_ABLATION) throw new RangeError('ablation: duplicate variant');
}

function validatePairedRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['comparison', 'model', 'b', 'c', 'deltaPp', 'ciLow', 'ciHigh', 'pExact']);
  enumField(obj['comparison'], `${label}.comparison`, EDR_PAIRED_COMPARISONS);
  enumField(obj['model'], `${label}.model`, EDR_PAIRED_MODELS);
  nonNegativeInt(obj['b'], `${label}.b`);
  nonNegativeInt(obj['c'], `${label}.c`);
  finiteNumber(obj['deltaPp'], `${label}.deltaPp`);
  finiteNumber(obj['ciLow'], `${label}.ciLow`);
  finiteNumber(obj['ciHigh'], `${label}.ciHigh`);
  probability(obj['pExact'], `${label}.pExact`);
}

function validatePaired(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_PAIRED_ROWS) {
    throw new RangeError('paired: expected six rows');
  }
  value.forEach((row, index) => validatePairedRow(row, `paired[${index}]`));
  const keys = value.map((row) => {
    const r = row as Record<string, unknown>;
    return `${r['comparison'] as string}:${r['model'] as string}`;
  });
  if (new Set(keys).size !== EDR_EXPECTED_PAIRED_ROWS) throw new RangeError('paired: duplicate comparison/model');
}

function validateMuShiftRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'decreasePp', 'ciLow', 'ciHigh']);
  enumField(obj['model'], `${label}.model`, EDR_PAIRED_MODELS);
  positiveNumber(obj['decreasePp'], `${label}.decreasePp`);
  finiteNumber(obj['ciLow'], `${label}.ciLow`);
  finiteNumber(obj['ciHigh'], `${label}.ciHigh`);
}

function validateMuShift(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_MU_SHIFT_ROWS) {
    throw new RangeError('muShift: expected two rows');
  }
  value.forEach((row, index) => validateMuShiftRow(row, `muShift[${index}]`));
  const models = value.map((row) => (row as Record<string, unknown>)['model'] as string);
  if (new Set(models).size !== EDR_EXPECTED_MU_SHIFT_ROWS) throw new RangeError('muShift: duplicate model');
}

function validateBaselineRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['method', 'sites', 'total']);
  enumField(obj['method'], `${label}.method`, EDR_BASELINE_IDS);
  validateSiteMetrics(obj['sites'], `${label}.sites`);
  validateSiteMetric(obj['total'], `${label}.total`);
}

function validateBaselines(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_BASELINE_ROWS) {
    throw new RangeError('baselines: expected three rows');
  }
  value.forEach((row, index) => validateBaselineRow(row, `baselines[${index}]`));
  const ids = value.map((row) => (row as Record<string, unknown>)['method'] as string);
  if (new Set(ids).size !== EDR_EXPECTED_BASELINE_ROWS) throw new RangeError('baselines: duplicate method');
}

function validateConflictRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'group', 'n', 'deltaPp', 'pExact']);
  enumField(obj['model'], `${label}.model`, EDR_PAIRED_MODELS);
  enumField(obj['group'], `${label}.group`, EDR_CONFLICT_GROUPS);
  positiveInt(obj['n'], `${label}.n`);
  finiteNumber(obj['deltaPp'], `${label}.deltaPp`);
  probability(obj['pExact'], `${label}.pExact`);
}

function validateConflict(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_CONFLICT_ROWS) {
    throw new RangeError('conflict: expected four rows');
  }
  value.forEach((row, index) => validateConflictRow(row, `conflict[${index}]`));
  const keys = value.map((row) => {
    const r = row as Record<string, unknown>;
    return `${r['model'] as string}:${r['group'] as string}`;
  });
  if (new Set(keys).size !== EDR_EXPECTED_CONFLICT_ROWS) throw new RangeError('conflict: duplicate model/group');
}

function validateJudgeRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['site', 'n', 'accPct', 'kappa', 'fp', 'fn']);
  enumField(obj['site'], `${label}.site`, EDR_SITE_IDS);
  positiveInt(obj['n'], `${label}.n`);
  percent(obj['accPct'], `${label}.accPct`);
  const kappa = finiteNumber(obj['kappa'], `${label}.kappa`);
  if (kappa < -1 || kappa > 1) throw new RangeError(`${label}.kappa: expected in [-1, 1]`);
  nonNegativeInt(obj['fp'], `${label}.fp`);
  nonNegativeInt(obj['fn'], `${label}.fn`);
}

function validateJudge(value: unknown): void {
  const obj = requireObject(value, 'judge');
  allowKeys(obj, 'judge', ['rows', 'total', 'humanMsrPct', 'judgeMsrPct']);
  const rows = obj['rows'];
  if (!Array.isArray(rows) || rows.length !== EDR_EXPECTED_JUDGE_SITES) {
    throw new RangeError('judge.rows: expected four site rows');
  }
  rows.forEach((row, index) => validateJudgeRow(row, `judge.rows[${index}]`));
  const sites = rows.map((row) => (row as Record<string, unknown>)['site'] as string);
  if (new Set(sites).size !== EDR_EXPECTED_JUDGE_SITES) throw new RangeError('judge.rows: duplicate site');
  const total = requireObject(obj['total'], 'judge.total');
  allowKeys(total, 'judge.total', ['n', 'accPct', 'kappa', 'fp', 'fn']);
  positiveInt(total['n'], 'judge.total.n');
  percent(total['accPct'], 'judge.total.accPct');
  const kappa = finiteNumber(total['kappa'], 'judge.total.kappa');
  if (kappa < -1 || kappa > 1) throw new RangeError('judge.total.kappa: expected in [-1, 1]');
  nonNegativeInt(total['fp'], 'judge.total.fp');
  nonNegativeInt(total['fn'], 'judge.total.fn');
  percent(obj['humanMsrPct'], 'judge.humanMsrPct');
  percent(obj['judgeMsrPct'], 'judge.judgeMsrPct');
}

function validateTracerRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'tprPct', 'tprFlagged', 'tprTotal', 'fprPct', 'fprFlagged', 'fprTotal']);
  enumField(obj['model'], `${label}.model`, EDR_PAIRED_MODELS);
  percent(obj['tprPct'], `${label}.tprPct`);
  percent(obj['fprPct'], `${label}.fprPct`);
  nonNegativeInt(obj['tprFlagged'], `${label}.tprFlagged`);
  positiveInt(obj['tprTotal'], `${label}.tprTotal`);
  nonNegativeInt(obj['fprFlagged'], `${label}.fprFlagged`);
  positiveInt(obj['fprTotal'], `${label}.fprTotal`);
  if ((obj['tprFlagged'] as number) > (obj['tprTotal'] as number)) {
    throw new RangeError(`${label}: tprFlagged exceeds tprTotal`);
  }
  if ((obj['fprFlagged'] as number) > (obj['fprTotal'] as number)) {
    throw new RangeError(`${label}: fprFlagged exceeds fprTotal`);
  }
}

function validateTracer(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_TRACER_ROWS) {
    throw new RangeError('tracer: expected two rows');
  }
  value.forEach((row, index) => validateTracerRow(row, `tracer[${index}]`));
  const models = value.map((row) => (row as Record<string, unknown>)['model'] as string);
  if (new Set(models).size !== EDR_EXPECTED_TRACER_ROWS) throw new RangeError('tracer: duplicate model');
}

function validateCostRow(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['model', 'policy', 'judgeCalls', 'repairCalls', 'costUsd']);
  enumField(obj['model'], `${label}.model`, EDR_PAIRED_MODELS);
  enumField(obj['policy'], `${label}.policy`, EDR_COST_POLICIES);
  nonNegativeInt(obj['judgeCalls'], `${label}.judgeCalls`);
  nonNegativeInt(obj['repairCalls'], `${label}.repairCalls`);
  nonNegative(obj['costUsd'], `${label}.costUsd`);
}

function validateCosts(value: unknown): void {
  if (!Array.isArray(value) || value.length !== EDR_EXPECTED_COST_ROWS) {
    throw new RangeError('costs: expected eight rows');
  }
  value.forEach((row, index) => validateCostRow(row, `costs[${index}]`));
  const keys = value.map((row) => {
    const r = row as Record<string, unknown>;
    return `${r['model'] as string}:${r['policy'] as string}`;
  });
  if (new Set(keys).size !== EDR_EXPECTED_COST_ROWS) throw new RangeError('costs: duplicate model/policy');
}

function validateReplayEpisode(value: unknown, label: string): void {
  const obj = requireObject(value, label);
  allowKeys(obj, label, ['id', 'memId', 'driftKind', 'memoryApplicable', 'tracerFlags', 'sourceAvailable', 'noMemorySucceeds']);
  enumField(obj['id'], `${label}.id`, EDR_EPISODE_IDS);
  enumField(obj['memId'], `${label}.memId`, EDR_MEMORY_IDS);
  enumField(obj['driftKind'], `${label}.driftKind`, EDR_DRIFT_KINDS);
  booleanField(obj['memoryApplicable'], `${label}.memoryApplicable`);
  booleanField(obj['tracerFlags'], `${label}.tracerFlags`);
  booleanField(obj['sourceAvailable'], `${label}.sourceAvailable`);
  booleanField(obj['noMemorySucceeds'], `${label}.noMemorySucceeds`);
}

function validateReplay(value: unknown): void {
  const obj = requireObject(value, 'replay');
  allowKeys(obj, 'replay', ['memories', 'staleMemories', 'episodes', 'policies']);
  exactIds(obj['memories'], 'replay.memories', EDR_MEMORY_IDS);
  const stale = requireStringArray(obj['staleMemories'], 'replay.staleMemories');
  if (stale.length !== EDR_EXPECTED_STALE_MEMORIES) throw new RangeError('replay.staleMemories: expected two entries');
  for (const id of stale) {
    if (!(EDR_MEMORY_IDS as readonly string[]).includes(id)) throw new RangeError(`replay.staleMemories: unknown memory ${id}`);
  }
  if (new Set(stale).size !== stale.length) throw new RangeError('replay.staleMemories: duplicate memory');
  const episodes = obj['episodes'];
  if (!Array.isArray(episodes) || episodes.length !== EDR_EXPECTED_EPISODES) {
    throw new RangeError('replay.episodes: expected twelve episodes');
  }
  episodes.forEach((ep, index) => validateReplayEpisode(ep, `replay.episodes[${index}]`));
  const ids = episodes.map((ep) => (ep as Record<string, unknown>)['id'] as string);
  if (new Set(ids).size !== EDR_EXPECTED_EPISODES) throw new RangeError('replay.episodes: duplicate episode id');
  exactIds(obj['policies'], 'replay.policies', EDR_POLICY_IDS);
}

export function validateEnvironmentDriftRepairInput(value: unknown): asserts value is EdrInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== EDR_GATE_SCHEMA) throw new RangeError(`schema: expected ${EDR_GATE_SCHEMA}`);
  if (input['metric'] !== EDR_GATE_METRIC) throw new RangeError(`metric: expected ${EDR_GATE_METRIC}`);
  validateSource(input['source'], 'source');
  validateReference(input['reference']);
  validateThresholds(input['thresholds']);
  validateDataset(input['dataset']);
  validateMain(input['main']);
  validateStaleness(input['staleness']);
  validateRepairRates(input['repairRates']);
  validateStrategies(input['strategies']);
  validateAblation(input['ablation']);
  validatePaired(input['paired']);
  validateMuShift(input['muShift']);
  validateBaselines(input['baselines']);
  validateConflict(input['conflict']);
  validateJudge(input['judge']);
  validateTracer(input['tracer']);
  validateCosts(input['costs']);
  validateReplay(input['replay']);
  const notes = requireStringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes: expected at least one note');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

// ---------------------------------------------------------------- math helpers

export function edrRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function edrRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function edrRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function edrRound4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function edrSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function edrPercentOf(count: number, total: number): number {
  return total === 0 ? 0 : (count / total) * 100;
}

export function edrAbsClose(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

export function edrSum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function edrMean(values: readonly number[]): number {
  return values.length === 0 ? 0 : edrSum(values) / values.length;
}

export function edrMin(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0] ?? 0;
  for (const value of values) if (value < best) best = value;
  return best;
}

export function edrMax(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let best = values[0] ?? 0;
  for (const value of values) if (value > best) best = value;
  return best;
}

function edrFind<T>(items: readonly T[], match: (item: T) => boolean, label: string): T {
  for (const item of items) {
    if (match(item)) return item;
  }
  throw new RangeError(`${label}: not found`);
}

const EDR_SITE_SIZE_BY_ID = { shopping: 45, shoppingAdmin: 35, gitlab: 30, reddit: 19 } as const;

function edrTaskTotal(): number {
  return edrSum(EDR_SITE_SIZES);
}

function edrSiteCount(sr: number, n: number): number {
  return Math.round((sr * n) / 100);
}

function edrComb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  const limit = Math.min(k, n - k);
  for (let i = 1; i <= limit; i += 1) {
    result = (result * (n - limit + i)) / i;
  }
  return result;
}

export function edrMcNemarP(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i += 1) tail += edrComb(n, i);
  return Math.min(1, (2 * tail) / 2 ** n);
}

function edrSignificant(p: number, ciLow: number, ciHigh: number): boolean {
  return p < 0.05 && (ciLow > 0 || ciHigh < 0);
}

// ---------------------------------------------------------------- dataset reading

function edrDatasetReadingOf(dataset: EdrDatasetInput): EdrDatasetReading {
  const site = (id: string): EdrSiteRowInput =>
    edrFind(dataset.sites, (row) => row.id === id, `dataset.sites.${id}`);
  const shopping = site('shopping');
  const admin = site('shoppingAdmin');
  const gitlab = site('gitlab');
  const reddit = site('reddit');
  const trainTasks = edrSum(dataset.sites.map((row) => row.train));
  const testTasks = edrSum(dataset.sites.map((row) => row.test));
  const tasksTotal = edrSum(dataset.sites.map((row) => row.total));
  const siteRowResidual = edrRound2(edrMax(dataset.sites.map((row) => Math.abs(row.train + row.test - row.total))));
  const op = (id: string): EdrOperatorRowInput =>
    edrFind(dataset.operators, (row) => row.id === id, `dataset.operators.${id}`);
  const rename = op('uiRename');
  const indirection = op('menuIndirection');
  const modal = op('confirmationModal');
  const injection = op('menuInjection');
  const operatorSum = edrSum(dataset.operators.map((row) => row.total));
  const workflowRules = indirection.total + modal.total + injection.total;
  const siteTotals = EDR_SITE_IDS.map((id) => dataset.operatorTotals[id]);
  const operatorRowResidual = edrRound2(edrMax([
    ...dataset.operators.map((row) => Math.abs(row.shopping + row.shoppingAdmin + row.gitlab + row.reddit - row.total)),
    ...EDR_SITE_IDS.map((id) => Math.abs(edrSum(dataset.operators.map((row) => row[id])) - dataset.operatorTotals[id])),
    Math.abs(operatorSum - dataset.operatorTotals.total),
    Math.abs(edrSum(siteTotals) - dataset.operatorTotals.total),
  ]));
  return {
    sites: dataset.sites.length,
    trainTasks,
    testTasks,
    tasksTotal,
    testSharePct: edrRound2(edrPercentOf(testTasks, tasksTotal)),
    trainSharePct: edrRound2(edrPercentOf(trainTasks, tasksTotal)),
    shoppingTrain: shopping.train,
    shoppingTest: shopping.test,
    shoppingTotal: shopping.total,
    shoppingAdminTrain: admin.train,
    shoppingAdminTest: admin.test,
    shoppingAdminTotal: admin.total,
    gitlabTrain: gitlab.train,
    gitlabTest: gitlab.test,
    gitlabTotal: gitlab.total,
    redditTrain: reddit.train,
    redditTest: reddit.test,
    redditTotal: reddit.total,
    siteRowResidual,
    operators: dataset.operators.length,
    templates: dataset.templates.length,
    representative: dataset.representative.length,
    uiRenameRules: rename.total,
    menuIndirectionRules: indirection.total,
    confirmationModalRules: modal.total,
    menuInjectionRules: injection.total,
    workflowRules,
    uiGroundingPct: edrRound2(edrPercentOf(rename.total, operatorSum)),
    workflowPct: edrRound2(edrPercentOf(workflowRules, operatorSum)),
    rulesPerSite: edrMax(siteTotals),
    operatorRowResidual,
  };
}

// ---------------------------------------------------------------- main reading

function edrMainTotalOf(
  main: readonly EdrMainRowInput[],
  model: string,
  condition: string,
  environment: string,
): number {
  const row = edrFind(
    main,
    (item) => item.model === model && item.condition === condition && item.environment === environment,
    `main.${model}.${condition}.${environment}`,
  );
  return row.total.sr;
}

function edrMainReadingOf(main: readonly EdrMainRowInput[]): EdrMainReading {
  const tasks = edrTaskTotal();
  let maxSrResidual = 0;
  let maxStepsResidual = 0;
  for (const row of main) {
    const counts = [
      edrSiteCount(row.sites.shopping.sr, EDR_SITE_SIZE_BY_ID.shopping),
      edrSiteCount(row.sites.shoppingAdmin.sr, EDR_SITE_SIZE_BY_ID.shoppingAdmin),
      edrSiteCount(row.sites.gitlab.sr, EDR_SITE_SIZE_BY_ID.gitlab),
      edrSiteCount(row.sites.reddit.sr, EDR_SITE_SIZE_BY_ID.reddit),
    ];
    const calcSr = edrRound1(edrPercentOf(edrSum(counts), tasks));
    maxSrResidual = Math.max(maxSrResidual, Math.abs(calcSr - row.total.sr));
    const weightedSteps = edrRound1(
      (row.sites.shopping.steps * EDR_SITE_SIZE_BY_ID.shopping +
        row.sites.shoppingAdmin.steps * EDR_SITE_SIZE_BY_ID.shoppingAdmin +
        row.sites.gitlab.steps * EDR_SITE_SIZE_BY_ID.gitlab +
        row.sites.reddit.steps * EDR_SITE_SIZE_BY_ID.reddit) / tasks,
    );
    maxStepsResidual = Math.max(maxStepsResidual, Math.abs(weightedSteps - row.total.steps));
  }
  const flashE0NoMem = edrMainTotalOf(main, 'gemini25Flash', 'noMemory', 'E0');
  const flashE0Rb = edrMainTotalOf(main, 'gemini25Flash', 'rb', 'E0');
  const flashE1NoMem = edrMainTotalOf(main, 'gemini25Flash', 'noMemory', 'E1');
  const flashE1Rb = edrMainTotalOf(main, 'gemini25Flash', 'rb', 'E1');
  const flashE1Repair = edrMainTotalOf(main, 'gemini25Flash', 'rbRepair', 'E1');
  const proE0NoMem = edrMainTotalOf(main, 'gemini25Pro', 'noMemory', 'E0');
  const proE0Rb = edrMainTotalOf(main, 'gemini25Pro', 'rb', 'E0');
  const proE1NoMem = edrMainTotalOf(main, 'gemini25Pro', 'noMemory', 'E1');
  const proE1Rb = edrMainTotalOf(main, 'gemini25Pro', 'rb', 'E1');
  const proE1Repair = edrMainTotalOf(main, 'gemini25Pro', 'rbRepair', 'E1');
  const flashPreGain = edrRound1(flashE0Rb - flashE0NoMem);
  const flashPostGain = edrRound1(flashE1Rb - flashE1NoMem);
  const proPreGain = edrRound1(proE0Rb - proE0NoMem);
  const proPostGain = edrRound1(proE1Rb - proE1NoMem);
  const flashRepairGain = edrRound1(flashE1Repair - flashE1NoMem);
  const proRepairGain = edrRound1(proE1Repair - proE1NoMem);
  return {
    rows: main.length,
    models: new Set(main.map((row) => row.model)).size,
    conditions: new Set(main.map((row) => row.condition)).size,
    tasks,
    maxSrResidual: edrRound2(maxSrResidual),
    maxStepsResidual: edrRound2(maxStepsResidual),
    flashE0NoMem,
    flashE0Rb,
    flashE1NoMem,
    flashE1Rb,
    flashE1Repair,
    proE0NoMem,
    proE0Rb,
    proE1NoMem,
    proE1Rb,
    proE1Repair,
    flashPreGain,
    flashPostGain,
    proPreGain,
    proPostGain,
    flashRepairGain,
    proRepairGain,
    flashRepairLift: edrRound1(flashRepairGain - flashPostGain),
    proRepairLift: edrRound1(proRepairGain - proPostGain),
  };
}

// ---------------------------------------------------------------- staleness reading

function edrStalenessReadingOf(
  rows: readonly EdrStalenessRowInput[],
  main: EdrMainReading,
): EdrStalenessReading {
  const flash = edrFind(rows, (row) => row.model === 'gemini25Flash', 'staleness.gemini25Flash');
  const pro = edrFind(rows, (row) => row.model === 'gemini25Pro', 'staleness.gemini25Pro');
  const flashPostDeltaComputed = edrRound1(main.flashPostGain - main.flashPreGain);
  const proPostDeltaComputed = edrRound1(main.proPostGain - main.proPreGain);
  const flashRepairDeltaComputed = edrRound1(main.flashRepairGain - main.flashPreGain);
  const proRepairDeltaComputed = edrRound1(main.proRepairGain - main.proPreGain);
  const residuals = [
    Math.abs(flashPostDeltaComputed - flash.postDeltaPrinted),
    Math.abs(proPostDeltaComputed - pro.postDeltaPrinted),
    Math.abs(flashRepairDeltaComputed - flash.repairDeltaPrinted),
    Math.abs(proRepairDeltaComputed - pro.repairDeltaPrinted),
    Math.abs(main.flashPostGain - flash.postMu),
    Math.abs(main.proPostGain - pro.postMu),
    Math.abs(main.flashRepairGain - flash.repairMu),
    Math.abs(main.proRepairGain - pro.repairMu),
    Math.abs(main.flashPreGain - flash.preMu),
    Math.abs(main.proPreGain - pro.preMu),
  ];
  return {
    rows: rows.length,
    flashMsrPost: flash.msrPost,
    proMsrPost: pro.msrPost,
    flashMsrRepair: flash.repairMsr,
    proMsrRepair: pro.repairMsr,
    flashMsrDrop: edrRound1(flash.msrPost - flash.repairMsr),
    proMsrDrop: edrRound1(pro.msrPost - pro.repairMsr),
    flashPreMu: main.flashPreGain,
    flashPostMu: main.flashPostGain,
    flashRepairMu: main.flashRepairGain,
    proPreMu: main.proPreGain,
    proPostMu: main.proPostGain,
    proRepairMu: main.proRepairGain,
    flashPostDeltaComputed,
    proPostDeltaComputed,
    flashRepairDeltaComputed,
    proRepairDeltaComputed,
    flashPostDeltaPrinted: flash.postDeltaPrinted,
    proPostDeltaPrinted: pro.postDeltaPrinted,
    flashRepairDeltaPrinted: flash.repairDeltaPrinted,
    proRepairDeltaPrinted: pro.repairDeltaPrinted,
    maxResidual: edrRound2(edrMax(residuals)),
  };
}

// ---------------------------------------------------------------- repair rate reading

function edrRepairReadingOf(
  rows: readonly EdrRepairRateRowInput[],
  main: EdrMainReading,
  mainRows: readonly EdrMainRowInput[],
): EdrRepairReading {
  const rowOf = (model: string, site: string): EdrRepairRateRowInput =>
    edrFind(rows, (row) => row.model === model && row.site === site, `repairRates.${model}.${site}`);
  const siteIds = EDR_SITE_IDS;
  const countOf = (model: string, field: 'occurrencePct' | 'applicationPct'): number => {
    const counts = siteIds.map((site) => {
      const row = rowOf(model, site);
      return Math.round((row[field] * row.n) / 100);
    });
    return edrSum(counts);
  };
  const flashSiteOccurrences = siteIds.map((site) => {
    const row = rowOf('gemini25Flash', site);
    return Math.round((row.occurrencePct * row.n) / 100);
  });
  const flashSiteApplications = siteIds.map((site) => {
    const row = rowOf('gemini25Flash', site);
    return Math.round((row.applicationPct * row.n) / 100);
  });
  const flashOccurrences = countOf('gemini25Flash', 'occurrencePct');
  const flashApplications = countOf('gemini25Flash', 'applicationPct');
  const proOccurrences = countOf('gemini25Pro', 'occurrencePct');
  const proApplications = countOf('gemini25Pro', 'applicationPct');
  const flashTotal = rowOf('gemini25Flash', 'total');
  const proTotal = rowOf('gemini25Pro', 'total');
  const flashOccurrencePct = edrRound1(edrPercentOf(flashOccurrences, flashTotal.n));
  const flashApplicationPct = edrRound1(edrPercentOf(flashApplications, flashTotal.n));
  const proOccurrencePct = edrRound1(edrPercentOf(proOccurrences, proTotal.n));
  const proApplicationPct = edrRound1(edrPercentOf(proApplications, proTotal.n));
  let maxResidual = 0;
  for (const row of rows) {
    if (row.site === 'total') continue;
    const occCount = Math.round((row.occurrencePct * row.n) / 100);
    const appCount = Math.round((row.applicationPct * row.n) / 100);
    maxResidual = Math.max(
      maxResidual,
      Math.abs(edrRound1(edrPercentOf(occCount, row.n)) - row.occurrencePct),
      Math.abs(edrRound1(edrPercentOf(appCount, row.n)) - row.applicationPct),
    );
  }
  maxResidual = Math.max(
    maxResidual,
    Math.abs(flashOccurrencePct - flashTotal.occurrencePct),
    Math.abs(flashApplicationPct - flashTotal.applicationPct),
    Math.abs(proOccurrencePct - proTotal.occurrencePct),
    Math.abs(proApplicationPct - proTotal.applicationPct),
  );
  let maxLiftResidual = 0;
  for (const row of rows) {
    if (row.site === 'total') continue;
    const model = row.model === 'gemini25Flash' ? 'gemini25Flash' : 'gemini25Pro';
    const site = row.site as 'shopping' | 'shoppingAdmin' | 'gitlab' | 'reddit';
    const repairRow = edrSiteRowOf(mainRows, model, 'rbRepair', 'E1');
    const baseRow = edrSiteRowOf(mainRows, model, 'rb', 'E1');
    const lift = edrRound1(repairRow.sites[site].sr - baseRow.sites[site].sr);
    maxLiftResidual = Math.max(maxLiftResidual, Math.abs(lift - row.liftPp));
  }
  const flashLiftPp = edrRound1(main.flashRepairGain - main.flashPostGain);
  const proLiftPp = edrRound1(main.proRepairGain - main.proPostGain);
  maxLiftResidual = Math.max(
    maxLiftResidual,
    Math.abs(flashLiftPp - flashTotal.liftPp),
    Math.abs(proLiftPp - proTotal.liftPp),
  );
  const flashShoppingOccurrences = flashSiteOccurrences[0] ?? 0;
  const flashShoppingApplications = flashSiteApplications[0] ?? 0;
  const proShoppingApplications = Math.round((rowOf('gemini25Pro', 'shopping').applicationPct * rowOf('gemini25Pro', 'shopping').n) / 100);
  return {
    rows: rows.length,
    flashOccurrences,
    flashApplications,
    proOccurrences,
    proApplications,
    flashOccurrencePct,
    proOccurrencePct,
    flashApplicationPct,
    proApplicationPct,
    flashLiftPp,
    proLiftPp,
    flashShoppingOccurrences,
    flashShoppingApplications,
    proShoppingApplications,
    occurrenceAboveApplication: flashOccurrencePct > flashApplicationPct && proOccurrencePct > proApplicationPct,
    maxResidual: edrRound2(maxResidual),
    maxLiftResidual: edrRound2(maxLiftResidual),
  };
}

function edrSiteRowOf(
  main: readonly EdrMainRowInput[],
  model: string,
  condition: string,
  environment: string,
): EdrMainRowInput {
  return edrFind(
    main,
    (row) => row.model === model && row.condition === condition && row.environment === environment,
    `main.${model}.${condition}.${environment}`,
  );
}

// ---------------------------------------------------------------- strategy reading

function edrStrategyReadingOf(
  rows: readonly EdrStrategyRowInput[],
  main: EdrMainReading,
  staleness: EdrStalenessReading,
): EdrStrategyReading {
  const at = (id: string): EdrStrategyRowInput => edrFind(rows, (row) => row.id === id, `strategies.${id}`);
  const base = at('base');
  const random = at('randomDelete');
  const repairDelete = at('repairDelete');
  const repair = at('repair');
  const rebuild = at('rebuild');
  const residuals = [
    Math.abs(base.flashSr - main.flashE1Rb),
    Math.abs(repair.flashSr - main.flashE1Repair),
    Math.abs(base.proSr - main.proE1Rb),
    Math.abs(repair.proSr - main.proE1Repair),
    Math.abs(base.flashMsr - staleness.flashMsrPost),
    Math.abs(base.proMsr - staleness.proMsrPost),
    Math.abs(repair.flashMsr - staleness.flashMsrRepair),
    Math.abs(repair.proMsr - staleness.proMsrRepair),
  ];
  const flashSrs = [base.flashSr, random.flashSr, repairDelete.flashSr, repair.flashSr, rebuild.flashSr];
  const proSrs = [base.proSr, random.proSr, repairDelete.proSr, repair.proSr, rebuild.proSr];
  const flashMsrs = [base.flashMsr, random.flashMsr, repairDelete.flashMsr, repair.flashMsr, rebuild.flashMsr];
  const proMsrs = [base.proMsr, random.proMsr, repairDelete.proMsr, repair.proMsr, rebuild.proMsr];
  return {
    rows: rows.length,
    flashBaseSr: base.flashSr,
    flashRandomSr: random.flashSr,
    flashRepairDeleteSr: repairDelete.flashSr,
    flashRepairSr: repair.flashSr,
    flashRebuildSr: rebuild.flashSr,
    proBaseSr: base.proSr,
    proRandomSr: random.proSr,
    proRepairDeleteSr: repairDelete.proSr,
    proRepairSr: repair.proSr,
    proRebuildSr: rebuild.proSr,
    flashBaseMsr: base.flashMsr,
    flashRandomMsr: random.flashMsr,
    flashRepairDeleteMsr: repairDelete.flashMsr,
    flashRepairMsr: repair.flashMsr,
    flashRebuildMsr: rebuild.flashMsr,
    proBaseMsr: base.proMsr,
    proRandomMsr: random.proMsr,
    proRepairDeleteMsr: repairDelete.proMsr,
    proRepairMsr: repair.proMsr,
    proRebuildMsr: rebuild.proMsr,
    flashRandomDelta: edrRound1(random.flashSr - base.flashSr),
    proRandomDelta: edrRound1(random.proSr - base.proSr),
    flashRepairDelta: edrRound1(repair.flashSr - base.flashSr),
    proRepairDelta: edrRound1(repair.proSr - base.proSr),
    flashRepairDeleteDelta: edrRound1(repairDelete.flashSr - base.flashSr),
    proRepairDeleteDelta: edrRound1(repairDelete.proSr - base.proSr),
    flashRebuildSrGain: edrRound1(rebuild.flashSr - repair.flashSr),
    proRebuildSrGain: edrRound1(rebuild.proSr - repair.proSr),
    flashRebuildMsrDrop: edrRound1(base.flashMsr - rebuild.flashMsr),
    proRebuildMsrDrop: edrRound1(base.proMsr - rebuild.proMsr),
    flashRepairMsrDrop: edrRound1(base.flashMsr - repair.flashMsr),
    proRepairMsrDrop: edrRound1(base.proMsr - repair.proMsr),
    flashRandomMsrDrop: edrRound1(base.flashMsr - random.flashMsr),
    proRandomMsrDrop: edrRound1(base.proMsr - random.proMsr),
    rebuildBestSr: rebuild.flashSr > edrMax(flashSrs.slice(0, 4)) && rebuild.proSr > edrMax(proSrs.slice(0, 4)),
    rebuildBestMsr: rebuild.flashMsr < edrMin(flashMsrs.slice(0, 4)) && rebuild.proMsr < edrMin(proMsrs.slice(0, 4)),
    randomFlashWorse: random.flashSr < base.flashSr,
    randomProBetter: random.proSr > base.proSr,
    maxResidual: edrRound2(edrMax(residuals)),
  };
}

// ---------------------------------------------------------------- ablation reading

function edrAblationReadingOf(
  rows: readonly EdrAblationRowInput[],
  main: EdrMainReading,
): EdrAblationReading {
  const at = (variant: string): EdrAblationRowInput =>
    edrFind(rows, (row) => row.variant === variant, `ablation.${variant}`);
  const failureDriven = at('failureDriven');
  const plusOther = at('plusOtherRetrieval');
  const plusTracer = at('plusTracer');
  const both = at('both');
  const countsOf = (row: EdrAblationRowInput): number => edrSum([
    edrSiteCount(row.shopping, EDR_SITE_SIZE_BY_ID.shopping),
    edrSiteCount(row.shoppingAdmin, EDR_SITE_SIZE_BY_ID.shoppingAdmin),
    edrSiteCount(row.gitlab, EDR_SITE_SIZE_BY_ID.gitlab),
    edrSiteCount(row.reddit, EDR_SITE_SIZE_BY_ID.reddit),
  ]);
  const maxTotalResidual = edrMax(rows.map((row) => Math.abs(edrRound1(edrPercentOf(countsOf(row), edrTaskTotal())) - row.total)));
  const tracerTotalResidual = Math.abs(plusTracer.total - main.flashE1Repair);
  return {
    rows: rows.length,
    failureDrivenTotal: failureDriven.total,
    plusOtherTotal: plusOther.total,
    plusTracerTotal: plusTracer.total,
    bothTotal: both.total,
    plusTracerGain: edrRound1(plusTracer.total - failureDriven.total),
    plusOtherLoss: edrRound1(plusOther.total - failureDriven.total),
    bothVsFailure: edrRound1(both.total - failureDriven.total),
    gitlabFailure: failureDriven.gitlab,
    gitlabTracer: plusTracer.gitlab,
    gitlabTracerDelta: edrRound1(plusTracer.gitlab - failureDriven.gitlab),
    redditTracerGain: edrRound1(plusTracer.reddit - failureDriven.reddit),
    shoppingTracerGain: edrRound1(plusTracer.shopping - failureDriven.shopping),
    adminTracerDelta: edrRound1(plusTracer.shoppingAdmin - failureDriven.shoppingAdmin),
    tracerMatchesRepair: tracerTotalResidual <= 0.01,
    maxTotalResidual: edrRound2(maxTotalResidual),
  };
}

// ---------------------------------------------------------------- paired reading

function edrPairedReadingOf(
  rows: readonly EdrPairedRowInput[],
  muRows: readonly EdrMuShiftRowInput[],
  staleness: EdrStalenessReading,
): EdrPairedReading {
  const at = (comparison: string, model: string): EdrPairedRowInput =>
    edrFind(rows, (row) => row.comparison === comparison && row.model === model, `paired.${comparison}.${model}`);
  const rbFlash = at('rbAcrossEnv', 'flash');
  const rbPro = at('rbAcrossEnv', 'pro');
  const repairFlash = at('repairLift', 'flash');
  const repairPro = at('repairLift', 'pro');
  const noMemFlash = at('noMemoryAcrossEnv', 'flash');
  const noMemPro = at('noMemoryAcrossEnv', 'pro');
  const all = [rbFlash, rbPro, repairFlash, repairPro, noMemFlash, noMemPro];
  let maxDeltaResidual = 0;
  let maxPResidual = 0;
  for (const row of all) {
    const delta = edrRound1(edrPercentOf(row.c - row.b, edrTaskTotal()));
    maxDeltaResidual = Math.max(maxDeltaResidual, Math.abs(delta - row.deltaPp));
    const p = edrRound4(edrMcNemarP(row.b, row.c));
    maxPResidual = Math.max(maxPResidual, Math.abs(p - row.pExact));
  }
  const pOf = (row: EdrPairedRowInput): number => edrMcNemarP(row.b, row.c);
  const muFlash = edrFind(muRows, (row) => row.model === 'flash', 'muShift.flash');
  const muPro = edrFind(muRows, (row) => row.model === 'pro', 'muShift.pro');
  const computedFlash = edrRound1(staleness.flashPreMu - staleness.flashPostMu);
  const computedPro = edrRound1(staleness.proPreMu - staleness.proPostMu);
  return {
    rows: rows.length,
    tasks: edrTaskTotal(),
    rbFlashB: rbFlash.b,
    rbFlashC: rbFlash.c,
    rbFlashDelta: edrRound1(edrPercentOf(rbFlash.c - rbFlash.b, edrTaskTotal())),
    rbFlashP: edrRound4(pOf(rbFlash)),
    rbProB: rbPro.b,
    rbProC: rbPro.c,
    rbProDelta: edrRound1(edrPercentOf(rbPro.c - rbPro.b, edrTaskTotal())),
    rbProP: edrRound4(pOf(rbPro)),
    repairFlashB: repairFlash.b,
    repairFlashC: repairFlash.c,
    repairFlashDelta: edrRound1(edrPercentOf(repairFlash.c - repairFlash.b, edrTaskTotal())),
    repairFlashP: edrRound4(pOf(repairFlash)),
    repairProB: repairPro.b,
    repairProC: repairPro.c,
    repairProDelta: edrRound1(edrPercentOf(repairPro.c - repairPro.b, edrTaskTotal())),
    repairProP: edrRound4(pOf(repairPro)),
    noMemFlashB: noMemFlash.b,
    noMemFlashC: noMemFlash.c,
    noMemFlashDelta: edrRound1(edrPercentOf(noMemFlash.c - noMemFlash.b, edrTaskTotal())),
    noMemFlashP: edrRound4(pOf(noMemFlash)),
    noMemProB: noMemPro.b,
    noMemProC: noMemPro.c,
    noMemProDelta: edrRound1(edrPercentOf(noMemPro.c - noMemPro.b, edrTaskTotal())),
    noMemProP: edrRound4(pOf(noMemPro)),
    rbFlashCiLow: rbFlash.ciLow,
    rbFlashCiHigh: rbFlash.ciHigh,
    rbProCiLow: rbPro.ciLow,
    rbProCiHigh: rbPro.ciHigh,
    repairFlashCiLow: repairFlash.ciLow,
    repairFlashCiHigh: repairFlash.ciHigh,
    repairProCiLow: repairPro.ciLow,
    repairProCiHigh: repairPro.ciHigh,
    noMemFlashCiLow: noMemFlash.ciLow,
    noMemFlashCiHigh: noMemFlash.ciHigh,
    noMemProCiLow: noMemPro.ciLow,
    noMemProCiHigh: noMemPro.ciHigh,
    rbFlashSignificant: edrSignificant(pOf(rbFlash), rbFlash.ciLow, rbFlash.ciHigh),
    rbProSignificant: edrSignificant(pOf(rbPro), rbPro.ciLow, rbPro.ciHigh),
    repairFlashSignificant: edrSignificant(pOf(repairFlash), repairFlash.ciLow, repairFlash.ciHigh),
    repairProSignificant: edrSignificant(pOf(repairPro), repairPro.ciLow, repairPro.ciHigh),
    noMemFlashSignificant: edrSignificant(pOf(noMemFlash), noMemFlash.ciLow, noMemFlash.ciHigh),
    noMemProSignificant: edrSignificant(pOf(noMemPro), noMemPro.ciLow, noMemPro.ciHigh),
    maxDeltaResidual: edrRound2(maxDeltaResidual),
    maxPResidual: edrRound4(maxPResidual),
    muShiftFlash: muFlash.decreasePp,
    muShiftPro: muPro.decreasePp,
    muShiftFlashCiLow: muFlash.ciLow,
    muShiftFlashCiHigh: muFlash.ciHigh,
    muShiftProCiLow: muPro.ciLow,
    muShiftProCiHigh: muPro.ciHigh,
    muShiftIncludesZero:
      muFlash.ciLow < 0 && muFlash.ciHigh > 0 && muPro.ciLow < 0 && muPro.ciHigh > 0,
    muShiftPointMatches:
      edrAbsClose(muFlash.decreasePp, computedFlash, 0.06) && edrAbsClose(muPro.decreasePp, computedPro, 0.06),
  };
}

// ---------------------------------------------------------------- baseline reading

function edrRowMaxCellResidual(row: EdrBaselineRowInput): number {
  const pairs: readonly (readonly [number, number])[] = [
    [row.sites.shopping.sr, EDR_SITE_SIZE_BY_ID.shopping],
    [row.sites.shoppingAdmin.sr, EDR_SITE_SIZE_BY_ID.shoppingAdmin],
    [row.sites.gitlab.sr, EDR_SITE_SIZE_BY_ID.gitlab],
    [row.sites.reddit.sr, EDR_SITE_SIZE_BY_ID.reddit],
    [row.total.sr, edrTaskTotal()],
  ];
  let best = 0;
  for (const [pct, n] of pairs) {
    const x = (pct * n) / 100;
    const lo = Math.floor(x);
    const hi = Math.ceil(x);
    const gap = Math.min(
      Math.abs(edrRound1(edrPercentOf(lo, n)) - pct),
      Math.abs(edrRound1(edrPercentOf(hi, n)) - pct),
    );
    best = Math.max(best, gap);
  }
  return edrRound2(best);
}

function edrBaselineReadingOf(
  rows: readonly EdrBaselineRowInput[],
  mainRows: readonly EdrMainRowInput[],
): EdrBaselineReading {
  const at = (method: string): EdrBaselineRowInput =>
    edrFind(rows, (row) => row.method === method, `baselines.${method}`);
  const noMemory = at('noMemory');
  const synapse = at('synapse');
  const reasoning = at('reasoningBank');
  const mainNoMem = edrSiteRowOf(mainRows, 'gemini25Flash', 'noMemory', 'E0');
  const mainRb = edrSiteRowOf(mainRows, 'gemini25Flash', 'rb', 'E0');
  const matches = (a: EdrBaselineRowInput, b: EdrMainRowInput): boolean => {
    const residuals = [
      Math.abs(a.total.sr - b.total.sr),
      Math.abs(a.total.steps - b.total.steps),
      Math.abs(a.sites.shopping.sr - b.sites.shopping.sr),
      Math.abs(a.sites.shoppingAdmin.sr - b.sites.shoppingAdmin.sr),
      Math.abs(a.sites.gitlab.sr - b.sites.gitlab.sr),
      Math.abs(a.sites.reddit.sr - b.sites.reddit.sr),
    ];
    return edrMax(residuals) <= 0.01;
  };
  let maxStepResidual = 0;
  for (const row of rows) {
    const weighted = edrRound1(
      (row.sites.shopping.steps * EDR_SITE_SIZE_BY_ID.shopping +
        row.sites.shoppingAdmin.steps * EDR_SITE_SIZE_BY_ID.shoppingAdmin +
        row.sites.gitlab.steps * EDR_SITE_SIZE_BY_ID.gitlab +
        row.sites.reddit.steps * EDR_SITE_SIZE_BY_ID.reddit) / edrTaskTotal(),
    );
    maxStepResidual = Math.max(maxStepResidual, Math.abs(weighted - row.total.steps));
  }
  const synapseMaxCellResidual = edrRowMaxCellResidual(synapse);
  const otherMaxCellResidual = edrMax([edrRowMaxCellResidual(noMemory), edrRowMaxCellResidual(reasoning)]);
  return {
    rows: rows.length,
    noMemoryTotal: noMemory.total.sr,
    synapseTotal: synapse.total.sr,
    reasoningBankTotal: reasoning.total.sr,
    synapseShopping: synapse.sites.shopping.sr,
    synapseAdmin: synapse.sites.shoppingAdmin.sr,
    synapseGitlab: synapse.sites.gitlab.sr,
    synapseReddit: synapse.sites.reddit.sr,
    reasoningBankMatchesMain: matches(reasoning, mainRb),
    noMemoryMatchesMain: matches(noMemory, mainNoMem),
    synapseGain: edrRound1(synapse.total.sr - noMemory.total.sr),
    rbOverSynapse: edrRound1(reasoning.total.sr - synapse.total.sr),
    rbOverNoMemory: edrRound1(reasoning.total.sr - noMemory.total.sr),
    synapseMaxCellResidual,
    otherMaxCellResidual,
    maxStepResidual: edrRound2(maxStepResidual),
  };
}

// ---------------------------------------------------------------- conflict reading

function edrConflictReadingOf(
  rows: readonly EdrConflictRowInput[],
  paired: EdrPairedReading,
): EdrConflictReading {
  const at = (model: string, group: string): EdrConflictRowInput =>
    edrFind(rows, (row) => row.model === model && row.group === group, `conflict.${model}.${group}`);
  const flashFire = at('flash', 'fire');
  const flashNon = at('flash', 'nonFire');
  const proFire = at('pro', 'fire');
  const proNon = at('pro', 'nonFire');
  const tasks = edrTaskTotal();
  const flashWeightedDelta = edrRound2((flashFire.n * flashFire.deltaPp + flashNon.n * flashNon.deltaPp) / tasks);
  const proWeightedDelta = edrRound2((proFire.n * proFire.deltaPp + proNon.n * proNon.deltaPp) / tasks);
  return {
    rows: rows.length,
    flashFireN: flashFire.n,
    flashNonFireN: flashNon.n,
    proFireN: proFire.n,
    proNonFireN: proNon.n,
    flashFireDelta: flashFire.deltaPp,
    flashNonFireDelta: flashNon.deltaPp,
    proFireDelta: proFire.deltaPp,
    proNonFireDelta: proNon.deltaPp,
    flashFireP: flashFire.pExact,
    flashNonFireP: flashNon.pExact,
    proFireP: proFire.pExact,
    proNonFireP: proNon.pExact,
    flashWeightedDelta,
    proWeightedDelta,
    flashFireGap: edrRound1(flashNon.deltaPp - flashFire.deltaPp),
    proFireGap: edrRound1(proNon.deltaPp - proFire.deltaPp),
    nonFireAlsoNegative: flashNon.deltaPp < 0 && proNon.deltaPp < 0,
    fireSignificant: flashFire.pExact < 0.05 && proFire.pExact < 0.05,
    nonFireNotSignificant: flashNon.pExact > 0.05 && proNon.pExact > 0.05,
    maxWeightedResidual: edrRound2(edrMax([
      Math.abs(flashWeightedDelta - paired.rbFlashDelta),
      Math.abs(proWeightedDelta - paired.rbProDelta),
    ])),
  };
}

// ---------------------------------------------------------------- judge reading

function edrJudgeReadingOf(judge: EdrJudgeInput): EdrJudgeReading {
  const rows = judge.rows;
  const total = judge.total;
  let accResidual = 0;
  for (const row of rows) {
    const computed = edrRound1(edrPercentOf(row.n - row.fp - row.fn, row.n));
    accResidual = Math.max(accResidual, Math.abs(computed - row.accPct));
  }
  const totalAcc = edrRound1(edrPercentOf(total.n - total.fp - total.fn, total.n));
  accResidual = Math.max(accResidual, Math.abs(totalAcc - total.accPct));
  const weightedKappa = edrRound4(edrSum(rows.map((row) => row.n * row.kappa)) / total.n);
  const kappaResidual = edrRound4(Math.abs(total.kappa - weightedKappa));
  const humanJudgeGap = edrRound1(judge.humanMsrPct - judge.judgeMsrPct);
  const fnMinusFp = total.fn - total.fp;
  const fnFpGapPp = edrRound2(edrPercentOf(fnMinusFp, total.n));
  return {
    sites: rows.length,
    n: total.n,
    accPct: total.accPct,
    kappa: total.kappa,
    fp: total.fp,
    fn: total.fn,
    disagreements: total.fp + total.fn,
    minSiteAcc: edrMin(rows.map((row) => row.accPct)),
    minSiteKappa: edrMin(rows.map((row) => row.kappa)),
    weightedKappa,
    accResidual: edrRound2(accResidual),
    kappaResidual,
    humanMsrPct: judge.humanMsrPct,
    judgeMsrPct: judge.judgeMsrPct,
    humanJudgeGap,
    fnMinusFp,
    fnFpGapPp,
    humanGapResidual: edrRound2(Math.abs(fnFpGapPp - humanJudgeGap)),
    judgeStaleCount: Math.round((total.n * judge.judgeMsrPct) / 100),
    humanStaleCount: Math.round((total.n * judge.humanMsrPct) / 100),
    staleCountGap: Math.round((total.n * judge.humanMsrPct) / 100) - Math.round((total.n * judge.judgeMsrPct) / 100),
    underestimates: judge.judgeMsrPct < judge.humanMsrPct && total.fn > total.fp,
  };
}

// ---------------------------------------------------------------- tracer reading

function edrTracerReadingOf(rows: readonly EdrTracerRowInput[]): EdrTracerReading {
  const at = (model: string): EdrTracerRowInput =>
    edrFind(rows, (row) => row.model === model, `tracer.${model}`);
  const flash = at('flash');
  const pro = at('pro');
  let maxResidual = 0;
  for (const row of rows) {
    maxResidual = Math.max(
      maxResidual,
      Math.abs(edrRound1(edrPercentOf(row.tprFlagged, row.tprTotal)) - row.tprPct),
      Math.abs(edrRound1(edrPercentOf(row.fprFlagged, row.fprTotal)) - row.fprPct),
    );
  }
  const tprFlagged = flash.tprFlagged + pro.tprFlagged;
  const tprTotal = flash.tprTotal + pro.tprTotal;
  const fprFlagged = flash.fprFlagged + pro.fprFlagged;
  const fprTotal = flash.fprTotal + pro.fprTotal;
  return {
    models: rows.length,
    flashTpr: flash.tprPct,
    flashFpr: flash.fprPct,
    proTpr: pro.tprPct,
    proFpr: pro.fprPct,
    tprFlagged,
    tprTotal,
    fprFlagged,
    fprTotal,
    combinedTpr: edrRound1(edrPercentOf(tprFlagged, tprTotal)),
    combinedFpr: edrRound1(edrPercentOf(fprFlagged, fprTotal)),
    totalFailures: tprTotal + fprTotal,
    precisionPct: edrRound1(edrPercentOf(tprFlagged, tprFlagged + fprFlagged)),
    staleFailureSharePct: edrRound1(edrPercentOf(tprTotal, tprTotal + fprTotal)),
    tprBelowSixty: flash.tprPct < 60 && pro.tprPct < 60,
    maxResidual: edrRound2(maxResidual),
  };
}

// ---------------------------------------------------------------- cost reading

function edrCostReadingOf(rows: readonly EdrCostRowInput[]): EdrCostReading {
  const at = (model: string, policy: string): EdrCostRowInput =>
    edrFind(rows, (row) => row.model === model && row.policy === policy, `costs.${model}.${policy}`);
  const flashBase = at('flash', 'base');
  const flashRepairDelete = at('flash', 'repairDelete');
  const flashRepair = at('flash', 'repair');
  const flashRebuild = at('flash', 'rebuild');
  const proBase = at('pro', 'base');
  const proRepairDelete = at('pro', 'repairDelete');
  const proRepair = at('pro', 'repair');
  const proRebuild = at('pro', 'rebuild');
  const flashRepairTotalCalls = flashRepair.judgeCalls + flashRepair.repairCalls;
  const proRepairTotalCalls = proRepair.judgeCalls + proRepair.repairCalls;
  return {
    rows: rows.length,
    flashBaseUsd: flashBase.costUsd,
    flashRepairDeleteUsd: flashRepairDelete.costUsd,
    flashRepairUsd: flashRepair.costUsd,
    flashRebuildUsd: flashRebuild.costUsd,
    proBaseUsd: proBase.costUsd,
    proRepairDeleteUsd: proRepairDelete.costUsd,
    proRepairUsd: proRepair.costUsd,
    proRebuildUsd: proRebuild.costUsd,
    flashRebuildMultiple: edrRound2(flashRebuild.costUsd / flashRepair.costUsd),
    proRebuildMultiple: edrRound2(proRebuild.costUsd / proRepair.costUsd),
    flashRepairSharePct: edrRound2(edrPercentOf(flashRepair.costUsd, flashRebuild.costUsd)),
    proRepairSharePct: edrRound2(edrPercentOf(proRepair.costUsd, proRebuild.costUsd)),
    flashRepairTotalCalls,
    proRepairTotalCalls,
    flashCallMultiple: edrRound2(flashRebuild.repairCalls / flashRepairTotalCalls),
    proCallMultiple: edrRound2(proRebuild.repairCalls / proRepairTotalCalls),
    flashPerCall: edrRound4(flashRepair.costUsd / flashRepairTotalCalls),
    proPerCall: edrRound4(proRepair.costUsd / proRepairTotalCalls),
    flashJudgeCalls: flashRepair.judgeCalls,
    flashRepairCalls: flashRepair.repairCalls,
    proJudgeCalls: proRepair.judgeCalls,
    proRepairCalls: proRepair.repairCalls,
    flashRebuildCalls: flashRebuild.repairCalls,
    proRebuildCalls: proRebuild.repairCalls,
  };
}

// ---------------------------------------------------------------- replay reading

type EdrPolicySimulation = {
  readonly successes: readonly string[];
  readonly failures: readonly string[];
  readonly staleFinal: number;
  readonly judgeCalls: number;
  readonly repairCalls: number;
  readonly rebuildCalls: number;
  readonly repaired: readonly string[];
  readonly deleted: readonly string[];
};

function edrFirstByte(text: string): number {
  return Number.parseInt(edrSha256Hex(text).slice(0, 2), 16);
}

function edrSimPolicy(policy: EdrPolicyKey, replay: EdrReplayInput): EdrPolicySimulation {
  const stale = new Set<string>(replay.staleMemories);
  const state: Record<string, { repaired: boolean; deleted: boolean }> = {};
  for (const id of replay.memories) state[id] = { repaired: false, deleted: false };
  if (policy === 'rbRebuild') {
    for (const id of replay.memories) {
      const entry = state[id];
      if (entry !== undefined) entry.repaired = true;
    }
  }
  const successes: string[] = [];
  const failures: string[] = [];
  const repaired: string[] = [];
  const deleted: string[] = [];
  let judgeCalls = 0;
  let repairCalls = 0;
  const rebuildCalls = policy === 'rbRebuild' ? replay.memories.length * 8 : 0;
  for (const ep of replay.episodes) {
    const entry = state[ep.memId];
    if (entry === undefined) throw new RangeError(`replay.${ep.id}: unknown memory ${ep.memId}`);
    const isStale = stale.has(ep.memId) && !entry.repaired && !entry.deleted;
    let ok: boolean;
    if (policy === 'noMemory') {
      ok = ep.noMemorySucceeds;
    } else if (policy === 'rbFrozen' || policy === 'rbRebuild' || policy === 'rbMemoryRepair') {
      ok = ep.memoryApplicable ? !isStale : ep.noMemorySucceeds;
    } else {
      ok = ep.memoryApplicable ? (entry.deleted ? ep.noMemorySucceeds : !isStale) : ep.noMemorySucceeds;
    }
    if (ok) {
      successes.push(ep.id);
      continue;
    }
    failures.push(ep.id);
    if (policy === 'rbMemoryRepair' || policy === 'rbRepairDelete') judgeCalls += 2;
    if (policy === 'rbRandomDelete') judgeCalls += 1;
    if ((policy === 'rbMemoryRepair' || policy === 'rbRepairDelete') && ep.tracerFlags && ep.sourceAvailable) {
      if (policy === 'rbMemoryRepair') {
        entry.repaired = true;
        repairCalls += 2;
        if (!repaired.includes(ep.memId)) repaired.push(ep.memId);
      } else {
        entry.deleted = true;
        if (!deleted.includes(ep.memId)) deleted.push(ep.memId);
      }
    }
    if (policy === 'rbRandomDelete') {
      const live = replay.memories.filter((id) => {
        const candidate = state[id];
        return candidate !== undefined && !candidate.deleted;
      });
      if (live.length > 0 && edrFirstByte(`${ep.id}:rd`) % 5 === 0) {
        const pick = live[edrFirstByte(`${ep.id}:who1`) % live.length];
        if (pick !== undefined) {
          const picked = state[pick];
          if (picked !== undefined) picked.deleted = true;
          if (!deleted.includes(pick)) deleted.push(pick);
        }
      }
    }
  }
  let staleFinal = 0;
  for (const id of replay.memories) {
    const entry = state[id];
    if (entry !== undefined && stale.has(id) && !entry.repaired && !entry.deleted) staleFinal += 1;
  }
  return { successes, failures, staleFinal, judgeCalls, repairCalls, rebuildCalls, repaired, deleted };
}

function edrReplayReadingOf(replay: EdrReplayInput): EdrReplayReading {
  const sim: Record<EdrPolicyKey, EdrPolicySimulation> = {
    noMemory: edrSimPolicy('noMemory', replay),
    rbFrozen: edrSimPolicy('rbFrozen', replay),
    rbRandomDelete: edrSimPolicy('rbRandomDelete', replay),
    rbRepairDelete: edrSimPolicy('rbRepairDelete', replay),
    rbMemoryRepair: edrSimPolicy('rbMemoryRepair', replay),
    rbRebuild: edrSimPolicy('rbRebuild', replay),
  };
  const signature = (key: EdrPolicyKey): string => sim[key].failures.join('|');
  const signatures: EdrKeyedSignature = {
    noMemory: signature('noMemory'),
    rbFrozen: signature('rbFrozen'),
    rbRandomDelete: signature('rbRandomDelete'),
    rbRepairDelete: signature('rbRepairDelete'),
    rbMemoryRepair: signature('rbMemoryRepair'),
    rbRebuild: signature('rbRebuild'),
  };
  const frozenHarmEpisodes = sim.noMemory.successes.filter((id) => sim.rbFrozen.failures.includes(id));
  const frozenHelpEpisodes = sim.rbFrozen.successes.filter((id) => sim.noMemory.failures.includes(id));
  const repairLift = sim.rbMemoryRepair.successes.length - sim.rbFrozen.successes.length;
  const repairStaleFailures = sim.rbMemoryRepair.failures.filter(
    (id) => id === 'ep02' || id === 'ep10' || id === 'ep12',
  ).length;
  const repairApplications = sim.rbMemoryRepair.successes.filter((id) => sim.rbFrozen.failures.includes(id)).length;
  const repairCostUnits = sim.rbMemoryRepair.judgeCalls + sim.rbMemoryRepair.repairCalls;
  const rebuildCostUnits =
    sim.rbRebuild.rebuildCalls + sim.rbRebuild.judgeCalls + sim.rbRebuild.repairCalls;
  return {
    episodes: replay.episodes.length,
    memories: replay.memories.length,
    policies: replay.policies.length,
    staleMemories: replay.staleMemories.length,
    staleSharePct: edrRound1(edrPercentOf(replay.staleMemories.length, replay.memories.length)),
    successes: {
      noMemory: sim.noMemory.successes.length,
      rbFrozen: sim.rbFrozen.successes.length,
      rbRandomDelete: sim.rbRandomDelete.successes.length,
      rbRepairDelete: sim.rbRepairDelete.successes.length,
      rbMemoryRepair: sim.rbMemoryRepair.successes.length,
      rbRebuild: sim.rbRebuild.successes.length,
    },
    failures: {
      noMemory: sim.noMemory.failures,
      rbFrozen: sim.rbFrozen.failures,
      rbRandomDelete: sim.rbRandomDelete.failures,
      rbRepairDelete: sim.rbRepairDelete.failures,
      rbMemoryRepair: sim.rbMemoryRepair.failures,
      rbRebuild: sim.rbRebuild.failures,
    },
    signatures,
    staleFinal: {
      noMemory: sim.noMemory.staleFinal,
      rbFrozen: sim.rbFrozen.staleFinal,
      rbRandomDelete: sim.rbRandomDelete.staleFinal,
      rbRepairDelete: sim.rbRepairDelete.staleFinal,
      rbMemoryRepair: sim.rbMemoryRepair.staleFinal,
      rbRebuild: sim.rbRebuild.staleFinal,
    },
    judgeCalls: {
      noMemory: sim.noMemory.judgeCalls,
      rbFrozen: sim.rbFrozen.judgeCalls,
      rbRandomDelete: sim.rbRandomDelete.judgeCalls,
      rbRepairDelete: sim.rbRepairDelete.judgeCalls,
      rbMemoryRepair: sim.rbMemoryRepair.judgeCalls,
      rbRebuild: sim.rbRebuild.judgeCalls,
    },
    repairCalls: {
      noMemory: sim.noMemory.repairCalls,
      rbFrozen: sim.rbFrozen.repairCalls,
      rbRandomDelete: sim.rbRandomDelete.repairCalls,
      rbRepairDelete: sim.rbRepairDelete.repairCalls,
      rbMemoryRepair: sim.rbMemoryRepair.repairCalls,
      rbRebuild: sim.rbRebuild.repairCalls,
    },
    rebuildCalls: {
      noMemory: sim.noMemory.rebuildCalls,
      rbFrozen: sim.rbFrozen.rebuildCalls,
      rbRandomDelete: sim.rbRandomDelete.rebuildCalls,
      rbRepairDelete: sim.rbRepairDelete.rebuildCalls,
      rbMemoryRepair: sim.rbMemoryRepair.rebuildCalls,
      rbRebuild: sim.rbRebuild.rebuildCalls,
    },
    frozenHarmEpisodes,
    frozenHelpEpisodes,
    frozenNetGain: frozenHelpEpisodes.length - frozenHarmEpisodes.length,
    repairLift,
    repairStaleFailures,
    repairApplications,
    deleteVsRepairDelta: sim.rbRepairDelete.successes.length - sim.rbMemoryRepair.successes.length,
    randomVsFrozenDelta: sim.rbRandomDelete.successes.length - sim.rbFrozen.successes.length,
    repairCostUnits,
    rebuildCostUnits,
    rebuildCostMultiple: edrRound1(rebuildCostUnits / repairCostUnits),
    uniqueSignatures: new Set(EDR_POLICY_IDS.map((key) => signatures[key])).size,
    repairedMemories: sim.rbMemoryRepair.repaired,
    deletedRandom: sim.rbRandomDelete.deleted,
    deletedRepairDelete: sim.rbRepairDelete.deleted,
    repairFixesStale:
      sim.rbMemoryRepair.repaired.includes('m3') &&
      sim.rbFrozen.failures.includes('ep05') &&
      !sim.rbMemoryRepair.failures.includes('ep05') &&
      !sim.rbMemoryRepair.failures.includes('ep11'),
    sourceMissingBlocksRepair:
      sim.rbMemoryRepair.failures.includes('ep10') &&
      sim.rbMemoryRepair.failures.includes('ep12') &&
      sim.rbFrozen.failures.includes('ep10') &&
      sim.rbFrozen.failures.includes('ep12'),
    triggerEpisodeNotRerun: sim.rbMemoryRepair.failures.includes('ep02'),
    rebuiltClean: sim.rbRebuild.staleFinal === 0,
  };
}

// ---------------------------------------------------------------- build

export function buildEnvironmentDriftRepairGate(rawInput: unknown): EdrRecord {
  validateEnvironmentDriftRepairInput(rawInput);
  const input = rawInput;
  const thresholds = input.thresholds;
  const dataset = edrDatasetReadingOf(input.dataset);
  const main = edrMainReadingOf(input.main);
  const staleness = edrStalenessReadingOf(input.staleness, main);
  const repair = edrRepairReadingOf(input.repairRates, main, input.main);
  const strategies = edrStrategyReadingOf(input.strategies, main, staleness);
  const ablation = edrAblationReadingOf(input.ablation, main);
  const paired = edrPairedReadingOf(input.paired, input.muShift, staleness);
  const baselines = edrBaselineReadingOf(input.baselines, input.main);
  const conflict = edrConflictReadingOf(input.conflict, paired);
  const judge = edrJudgeReadingOf(input.judge);
  const tracer = edrTracerReadingOf(input.tracer);
  const costs = edrCostReadingOf(input.costs);
  const replay = edrReplayReadingOf(input.replay);

  const cores: EdrCore = {
    datasetCompositionReconciles: [
      dataset.sites === thresholds.expectedSites,
      dataset.trainTasks === thresholds.expectedTrainTasks,
      dataset.testTasks === thresholds.expectedTestTasks,
      dataset.tasksTotal === thresholds.expectedTasksTotal,
      edrAbsClose(dataset.testSharePct, thresholds.expectedTestSharePct, 0.02),
      edrAbsClose(dataset.trainSharePct, thresholds.expectedTrainSharePct, 0.02),
      dataset.shoppingTrain === thresholds.expectedShoppingTrain,
      dataset.shoppingTest === thresholds.expectedShoppingTest,
      dataset.shoppingTotal === thresholds.expectedShoppingTotal,
      dataset.shoppingAdminTrain === thresholds.expectedShoppingAdminTrain,
      dataset.shoppingAdminTest === thresholds.expectedShoppingAdminTest,
      dataset.shoppingAdminTotal === thresholds.expectedShoppingAdminTotal,
      dataset.gitlabTrain === thresholds.expectedGitlabTrain,
      dataset.gitlabTest === thresholds.expectedGitlabTest,
      dataset.gitlabTotal === thresholds.expectedGitlabTotal,
      dataset.redditTrain === thresholds.expectedRedditTrain,
      dataset.redditTest === thresholds.expectedRedditTest,
      dataset.redditTotal === thresholds.expectedRedditTotal,
      dataset.siteRowResidual === 0,
      dataset.operators === thresholds.expectedOperators,
      dataset.templates === thresholds.expectedTemplates,
      dataset.representative === thresholds.expectedRepresentativeRules,
      dataset.rulesPerSite === thresholds.expectedRulesPerSite,
      dataset.operatorRowResidual === 0,
    ].every(Boolean),
    driftOperatorMixReconciles: [
      dataset.uiRenameRules === thresholds.expectedUiRenameRules,
      dataset.menuIndirectionRules === thresholds.expectedMenuIndirectionRules,
      dataset.confirmationModalRules === thresholds.expectedConfirmationModalRules,
      dataset.menuInjectionRules === thresholds.expectedMenuInjectionRules,
      dataset.workflowRules === thresholds.expectedWorkflowRules,
      dataset.uiRenameRules + dataset.menuIndirectionRules + dataset.confirmationModalRules + dataset.menuInjectionRules === thresholds.expectedDriftRules,
      edrAbsClose(dataset.uiGroundingPct, thresholds.expectedUiGroundingPct, 0.02),
      edrAbsClose(dataset.workflowPct, thresholds.expectedWorkflowPct, 0.02),
      dataset.uiGroundingPct > dataset.workflowPct,
      dataset.uiRenameRules > dataset.menuIndirectionRules,
      dataset.menuIndirectionRules > dataset.confirmationModalRules,
      dataset.confirmationModalRules > dataset.menuInjectionRules,
    ].every(Boolean),
    mainTableCountsReconcile: [
      main.rows === thresholds.expectedMainRows,
      main.models === thresholds.expectedMainModels,
      main.conditions === thresholds.expectedMainConditions,
      main.tasks === thresholds.expectedTotalTasks,
      main.maxSrResidual <= thresholds.maxMainSrResidual,
      main.maxStepsResidual <= thresholds.maxMainStepsResidual,
      edrAbsClose(main.flashE0NoMem, thresholds.expectedFlashE0NoMem, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashE0Rb, thresholds.expectedFlashE0Rb, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashE1NoMem, thresholds.expectedFlashE1NoMem, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashE1Rb, thresholds.expectedFlashE1Rb, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashE1Repair, thresholds.expectedFlashE1Repair, thresholds.maxMainSrResidual),
      edrAbsClose(main.proE0NoMem, thresholds.expectedProE0NoMem, thresholds.maxMainSrResidual),
      edrAbsClose(main.proE0Rb, thresholds.expectedProE0Rb, thresholds.maxMainSrResidual),
      edrAbsClose(main.proE1NoMem, thresholds.expectedProE1NoMem, thresholds.maxMainSrResidual),
      edrAbsClose(main.proE1Rb, thresholds.expectedProE1Rb, thresholds.maxMainSrResidual),
      edrAbsClose(main.proE1Repair, thresholds.expectedProE1Repair, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashPreGain, thresholds.expectedFlashPreGain, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashPostGain, thresholds.expectedFlashPostGain, thresholds.maxMainSrResidual),
      edrAbsClose(main.proPreGain, thresholds.expectedProPreGain, thresholds.maxMainSrResidual),
      edrAbsClose(main.proPostGain, thresholds.expectedProPostGain, thresholds.maxMainSrResidual),
      edrAbsClose(main.flashRepairGain, thresholds.expectedFlashRepairGain, thresholds.maxMainSrResidual),
      edrAbsClose(main.proRepairGain, thresholds.expectedProRepairGain, thresholds.maxMainSrResidual),
      main.flashPostGain < main.flashPreGain,
      main.proPostGain < main.proPreGain,
      main.proPostGain < 0,
    ].every(Boolean),
    stalenessUtilityReconciles: [
      staleness.rows === EDR_EXPECTED_STALENESS_ROWS,
      staleness.maxResidual <= thresholds.maxStalenessResidual,
      edrAbsClose(staleness.flashMsrPost, thresholds.expectedFlashMsrPost, 0.05),
      edrAbsClose(staleness.proMsrPost, thresholds.expectedProMsrPost, 0.05),
      edrAbsClose(staleness.flashMsrRepair, thresholds.expectedFlashMsrRepair, 0.05),
      edrAbsClose(staleness.proMsrRepair, thresholds.expectedProMsrRepair, 0.05),
      edrAbsClose(staleness.flashMsrDrop, thresholds.expectedFlashMsrDrop, 0.05),
      edrAbsClose(staleness.proMsrDrop, thresholds.expectedProMsrDrop, 0.05),
      edrAbsClose(staleness.flashPreMu, thresholds.expectedFlashPreGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.flashPostMu, thresholds.expectedFlashPostGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.flashRepairMu, thresholds.expectedFlashRepairGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.proPreMu, thresholds.expectedProPreGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.proPostMu, thresholds.expectedProPostGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.proRepairMu, thresholds.expectedProRepairGain, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.flashPostDeltaComputed, thresholds.expectedFlashPostDeltaPrinted, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.proPostDeltaComputed, thresholds.expectedProPostDeltaPrinted, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.flashRepairDeltaComputed, thresholds.expectedFlashRepairDeltaPrinted, thresholds.maxStalenessResidual),
      edrAbsClose(staleness.proRepairDeltaComputed, thresholds.expectedProRepairDeltaPrinted, thresholds.maxStalenessResidual),
      edrAbsClose(main.flashRepairLift, thresholds.expectedFlashRepairLift, thresholds.maxStalenessResidual),
      edrAbsClose(main.proRepairLift, thresholds.expectedProRepairLift, thresholds.maxStalenessResidual),
      staleness.flashMsrRepair < staleness.flashMsrPost,
      staleness.proMsrRepair < staleness.proMsrPost,
      staleness.flashPostMu < staleness.flashPreMu,
      staleness.proPostMu < staleness.proPreMu,
    ].every(Boolean),
    repairOccurrenceReconciles: [
      repair.rows === thresholds.expectedRepairRateRows,
      repair.maxResidual <= thresholds.maxRepairRateResidual,
      repair.maxLiftResidual <= thresholds.maxRepairRateResidual,
      repair.flashOccurrences === thresholds.expectedFlashOccurrences,
      repair.flashApplications === thresholds.expectedFlashApplications,
      repair.proOccurrences === thresholds.expectedProOccurrences,
      repair.proApplications === thresholds.expectedProApplications,
      edrAbsClose(repair.flashOccurrencePct, thresholds.expectedFlashOccurrencePct, thresholds.maxRepairRateResidual),
      edrAbsClose(repair.proOccurrencePct, thresholds.expectedProOccurrencePct, thresholds.maxRepairRateResidual),
      edrAbsClose(repair.flashApplicationPct, thresholds.expectedFlashApplicationPct, thresholds.maxRepairRateResidual),
      edrAbsClose(repair.proApplicationPct, thresholds.expectedProApplicationPct, thresholds.maxRepairRateResidual),
      edrAbsClose(repair.flashLiftPp, thresholds.expectedFlashLiftPp, thresholds.maxRepairRateResidual),
      edrAbsClose(repair.proLiftPp, thresholds.expectedProLiftPp, thresholds.maxRepairRateResidual),
      repair.flashShoppingOccurrences === thresholds.expectedFlashShoppingOccurrences,
      repair.flashShoppingApplications === thresholds.expectedFlashShoppingApplications,
      repair.proShoppingApplications === thresholds.expectedProShoppingApplications,
      repair.occurrenceAboveApplication,
      repair.flashOccurrencePct <= thresholds.maxOccurrencePct,
      repair.proOccurrencePct <= thresholds.maxOccurrencePct,
      repair.flashOccurrencePct >= thresholds.minOccurrencePct,
      repair.proOccurrencePct >= thresholds.minOccurrencePct,
      repair.flashApplicationPct <= thresholds.maxApplicationPct,
      repair.proApplicationPct <= thresholds.maxApplicationPct,
      repair.flashApplicationPct >= thresholds.minApplicationPct,
      repair.proApplicationPct >= thresholds.minApplicationPct,
    ].every(Boolean),
    strategyTradeoffHolds: [
      strategies.rows === thresholds.expectedStrategies,
      strategies.maxResidual <= thresholds.maxStrategyResidual,
      edrAbsClose(strategies.flashBaseSr, thresholds.expectedBaseFlashSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRandomSr, thresholds.expectedRandomDeleteFlashSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairDeleteSr, thresholds.expectedRepairDeleteFlashSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairSr, thresholds.expectedRepairFlashSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRebuildSr, thresholds.expectedRebuildFlashSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proBaseSr, thresholds.expectedBaseProSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRandomSr, thresholds.expectedRandomDeleteProSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairDeleteSr, thresholds.expectedRepairDeleteProSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairSr, thresholds.expectedRepairProSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRebuildSr, thresholds.expectedRebuildProSr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashBaseMsr, thresholds.expectedBaseFlashMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRandomMsr, thresholds.expectedRandomDeleteFlashMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairDeleteMsr, thresholds.expectedRepairDeleteFlashMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairMsr, thresholds.expectedRepairFlashMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRebuildMsr, thresholds.expectedRebuildFlashMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proBaseMsr, thresholds.expectedBaseProMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRandomMsr, thresholds.expectedRandomDeleteProMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairDeleteMsr, thresholds.expectedRepairDeleteProMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairMsr, thresholds.expectedRepairProMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRebuildMsr, thresholds.expectedRebuildProMsr, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRandomDelta, thresholds.expectedFlashRandomDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRandomDelta, thresholds.expectedProRandomDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairDelta, thresholds.expectedFlashRepairDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairDelta, thresholds.expectedProRepairDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairDeleteDelta, thresholds.expectedFlashRepairDeleteDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairDeleteDelta, thresholds.expectedProRepairDeleteDelta, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRebuildSrGain, thresholds.expectedFlashRebuildSrGain, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRebuildSrGain, thresholds.expectedProRebuildSrGain, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRebuildMsrDrop, thresholds.expectedFlashRebuildMsrDrop, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRebuildMsrDrop, thresholds.expectedProRebuildMsrDrop, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.flashRepairMsrDrop, thresholds.expectedFlashRepairMsrDrop, thresholds.maxStrategyResidual),
      edrAbsClose(strategies.proRepairMsrDrop, thresholds.expectedProRepairMsrDrop, thresholds.maxStrategyResidual),
      strategies.rebuildBestSr,
      strategies.rebuildBestMsr,
      strategies.randomFlashWorse,
      strategies.randomProBetter,
      strategies.flashRepairDelta > 0,
      strategies.proRepairDelta > 0,
      strategies.flashRebuildSrGain > 0,
      strategies.proRebuildSrGain > 0,
      strategies.flashRepairMsrDrop > 0,
      strategies.proRepairMsrDrop > 0,
    ].every(Boolean),
    ablationVariantOrder: [
      ablation.rows === thresholds.expectedAblationVariants,
      ablation.maxTotalResidual <= thresholds.maxAblationTotalResidual,
      edrAbsClose(ablation.failureDrivenTotal, thresholds.expectedFailureDrivenTotal, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.plusOtherTotal, thresholds.expectedPlusOtherTotal, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.plusTracerTotal, thresholds.expectedPlusTracerTotal, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.bothTotal, thresholds.expectedBothTotal, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.plusTracerGain, thresholds.expectedPlusTracerGain, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.plusOtherLoss, thresholds.expectedPlusOtherLoss, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.bothVsFailure, thresholds.expectedBothVsFailure, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.gitlabFailure, thresholds.expectedGitlabFailure, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.gitlabTracer, thresholds.expectedGitlabTracer, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.gitlabTracerDelta, thresholds.expectedGitlabTracerDelta, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.redditTracerGain, thresholds.expectedRedditTracerGain, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.shoppingTracerGain, thresholds.expectedShoppingTracerGain, thresholds.maxAblationSiteResidual),
      edrAbsClose(ablation.adminTracerDelta, thresholds.expectedAdminTracerDelta, thresholds.maxAblationSiteResidual),
      ablation.tracerMatchesRepair,
      ablation.plusTracerGain > 0,
      ablation.plusOtherLoss < 0,
      ablation.bothVsFailure < 0,
      ablation.plusTracerTotal > ablation.failureDrivenTotal,
      ablation.failureDrivenTotal > ablation.plusOtherTotal,
      ablation.gitlabTracerDelta < 0,
    ].every(Boolean),
    pairedComparisonsAgree: [
      paired.rows === thresholds.expectedPairedRows,
      paired.tasks === edrTaskTotal(),
      paired.maxDeltaResidual <= thresholds.maxPairedDeltaResidual,
      paired.maxPResidual <= thresholds.maxPairedPResidual,
      paired.rbFlashB === thresholds.expectedRbFlashB,
      paired.rbFlashC === thresholds.expectedRbFlashC,
      paired.rbProB === thresholds.expectedRbProB,
      paired.rbProC === thresholds.expectedRbProC,
      paired.repairFlashB === thresholds.expectedRepairFlashB,
      paired.repairFlashC === thresholds.expectedRepairFlashC,
      paired.repairProB === thresholds.expectedRepairProB,
      paired.repairProC === thresholds.expectedRepairProC,
      paired.noMemFlashB === thresholds.expectedNoMemFlashB,
      paired.noMemFlashC === thresholds.expectedNoMemFlashC,
      paired.noMemProB === thresholds.expectedNoMemProB,
      paired.noMemProC === thresholds.expectedNoMemProC,
      edrAbsClose(paired.rbFlashDelta, thresholds.expectedRbFlashDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.rbProDelta, thresholds.expectedRbProDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairFlashDelta, thresholds.expectedRepairFlashDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairProDelta, thresholds.expectedRepairProDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemFlashDelta, thresholds.expectedNoMemFlashDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemProDelta, thresholds.expectedNoMemProDelta, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.rbFlashP, thresholds.expectedRbFlashP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.rbProP, thresholds.expectedRbProP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.repairFlashP, thresholds.expectedRepairFlashP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.repairProP, thresholds.expectedRepairProP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.noMemFlashP, thresholds.expectedNoMemFlashP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.noMemProP, thresholds.expectedNoMemProP, thresholds.maxPairedPResidual),
      edrAbsClose(paired.rbFlashCiLow, thresholds.expectedRbFlashCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.rbFlashCiHigh, thresholds.expectedRbFlashCiHigh, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.rbProCiLow, thresholds.expectedRbProCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.rbProCiHigh, thresholds.expectedRbProCiHigh, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairFlashCiLow, thresholds.expectedRepairFlashCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairFlashCiHigh, thresholds.expectedRepairFlashCiHigh, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairProCiLow, thresholds.expectedRepairProCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.repairProCiHigh, thresholds.expectedRepairProCiHigh, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemFlashCiLow, thresholds.expectedNoMemFlashCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemFlashCiHigh, thresholds.expectedNoMemFlashCiHigh, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemProCiLow, thresholds.expectedNoMemProCiLow, thresholds.maxPairedDeltaResidual),
      edrAbsClose(paired.noMemProCiHigh, thresholds.expectedNoMemProCiHigh, thresholds.maxPairedDeltaResidual),
      paired.rbFlashSignificant,
      paired.rbProSignificant,
      paired.rbFlashP <= thresholds.maxSignificantP,
      paired.rbProP <= thresholds.maxSignificantP,
      paired.repairFlashP >= thresholds.minNonSignificantP,
      paired.repairProP >= thresholds.minNonSignificantP,
      !paired.repairFlashSignificant,
      !paired.repairProSignificant,
      !paired.noMemFlashSignificant,
      !paired.noMemProSignificant,
      paired.rbFlashCiHigh < 0,
      paired.rbProCiHigh < 0,
      paired.repairFlashCiLow < 0,
      paired.repairProCiLow < 0,
    ].every(Boolean),
    muShiftNotSignificant: [
      edrAbsClose(paired.muShiftFlash, thresholds.expectedMuShiftFlash, thresholds.maxMuShiftResidual),
      edrAbsClose(paired.muShiftPro, thresholds.expectedMuShiftPro, thresholds.maxMuShiftResidual),
      edrAbsClose(paired.muShiftFlashCiLow, thresholds.expectedMuShiftFlashCiLow, thresholds.maxMuShiftResidual),
      edrAbsClose(paired.muShiftFlashCiHigh, thresholds.expectedMuShiftFlashCiHigh, thresholds.maxMuShiftResidual),
      edrAbsClose(paired.muShiftProCiLow, thresholds.expectedMuShiftProCiLow, thresholds.maxMuShiftResidual),
      edrAbsClose(paired.muShiftProCiHigh, thresholds.expectedMuShiftProCiHigh, thresholds.maxMuShiftResidual),
      paired.muShiftIncludesZero,
      paired.muShiftPointMatches,
      paired.muShiftFlashCiLow < 0,
      paired.muShiftFlashCiHigh > 0,
      paired.muShiftProCiLow < 0,
      paired.muShiftProCiHigh > 0,
    ].every(Boolean),
    baselineReproduction: [
      baselines.rows === thresholds.expectedBaselineRows,
      edrAbsClose(baselines.noMemoryTotal, thresholds.expectedNoMemoryTotal, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseTotal, thresholds.expectedSynapseTotal, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.reasoningBankTotal, thresholds.expectedReasoningBankTotal, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseShopping, thresholds.expectedSynapseShopping, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseAdmin, thresholds.expectedSynapseAdmin, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseGitlab, thresholds.expectedSynapseGitlab, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseReddit, thresholds.expectedSynapseReddit, thresholds.maxBaselineResidual),
      baselines.reasoningBankMatchesMain,
      baselines.noMemoryMatchesMain,
      edrAbsClose(baselines.synapseGain, thresholds.expectedSynapseGain, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.rbOverSynapse, thresholds.expectedRbOverSynapse, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.rbOverNoMemory, thresholds.expectedRbOverNoMemory, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.synapseMaxCellResidual, thresholds.expectedSynapseMaxCellResidual, thresholds.maxBaselineResidual),
      edrAbsClose(baselines.otherMaxCellResidual, thresholds.expectedOtherMaxCellResidual, thresholds.maxBaselineResidual),
      baselines.maxStepResidual <= thresholds.maxBaselineStepsResidual,
      baselines.reasoningBankTotal > baselines.synapseTotal,
      baselines.synapseTotal > baselines.noMemoryTotal,
    ].every(Boolean),
    conflictFireGradient: [
      conflict.rows === thresholds.expectedConflictRows,
      conflict.flashFireN === thresholds.expectedFlashFireN,
      conflict.flashNonFireN === thresholds.expectedFlashNonFireN,
      conflict.proFireN === thresholds.expectedProFireN,
      conflict.proNonFireN === thresholds.expectedProNonFireN,
      conflict.flashFireN + conflict.flashNonFireN === edrTaskTotal(),
      conflict.proFireN + conflict.proNonFireN === edrTaskTotal(),
      edrAbsClose(conflict.flashFireDelta, thresholds.expectedFlashFireDelta, thresholds.maxConflictResidual),
      edrAbsClose(conflict.flashNonFireDelta, thresholds.expectedFlashNonFireDelta, thresholds.maxConflictResidual),
      edrAbsClose(conflict.proFireDelta, thresholds.expectedProFireDelta, thresholds.maxConflictResidual),
      edrAbsClose(conflict.proNonFireDelta, thresholds.expectedProNonFireDelta, thresholds.maxConflictResidual),
      edrAbsClose(conflict.flashFireP, thresholds.expectedFlashFireP, 0.001),
      edrAbsClose(conflict.flashNonFireP, thresholds.expectedFlashNonFireP, 0.001),
      edrAbsClose(conflict.proFireP, thresholds.expectedProFireP, 0.001),
      edrAbsClose(conflict.proNonFireP, thresholds.expectedProNonFireP, 0.001),
      edrAbsClose(conflict.flashWeightedDelta, thresholds.expectedFlashWeightedDelta, thresholds.maxConflictWeightedResidual),
      edrAbsClose(conflict.proWeightedDelta, thresholds.expectedProWeightedDelta, thresholds.maxConflictWeightedResidual),
      edrAbsClose(conflict.flashFireGap, thresholds.expectedFlashFireGap, thresholds.maxConflictResidual),
      edrAbsClose(conflict.proFireGap, thresholds.expectedProFireGap, thresholds.maxConflictResidual),
      conflict.maxWeightedResidual <= thresholds.maxConflictWeightedResidual,
      conflict.nonFireAlsoNegative,
      conflict.fireSignificant,
      conflict.nonFireNotSignificant,
      conflict.flashFireDelta < conflict.flashNonFireDelta,
      conflict.proFireDelta < conflict.proNonFireDelta,
    ].every(Boolean),
    judgeValidationHolds: [
      judge.sites === thresholds.expectedJudgeSites,
      judge.n === thresholds.expectedJudgeN,
      edrAbsClose(judge.accPct, thresholds.expectedJudgeAccPct, 0.05),
      edrAbsClose(judge.kappa, thresholds.expectedJudgeKappa, thresholds.maxJudgeKappaResidual),
      judge.fp === thresholds.expectedJudgeFp,
      judge.fn === thresholds.expectedJudgeFn,
      judge.disagreements === thresholds.expectedJudgeDisagreements,
      judge.disagreements === judge.fp + judge.fn,
      judge.minSiteAcc >= thresholds.expectedMinSiteAcc,
      judge.minSiteKappa >= thresholds.expectedMinSiteKappa,
      judge.accResidual <= 0.05,
      edrAbsClose(judge.weightedKappa, thresholds.expectedJudgeKappaWeighted, thresholds.maxJudgeKappaResidual),
      judge.kappaResidual <= thresholds.maxJudgeKappaResidual,
      edrAbsClose(judge.humanMsrPct, thresholds.expectedHumanMsrPct, 0.05),
      edrAbsClose(judge.judgeMsrPct, thresholds.expectedJudgeMsrPct, 0.05),
      edrAbsClose(judge.humanJudgeGap, thresholds.expectedHumanJudgeGap, 0.05),
      judge.fnMinusFp === judge.fn - judge.fp,
      edrAbsClose(judge.fnFpGapPp, thresholds.expectedHumanJudgeFnFpGap, 0.05),
      judge.humanGapResidual <= thresholds.maxHumanGapResidual,
      judge.underestimates,
      judge.judgeStaleCount + judge.staleCountGap === judge.humanStaleCount,
      judge.judgeStaleCount === 136,
      judge.humanStaleCount === 143,
    ].every(Boolean),
    tracerFlaggingReconciles: [
      tracer.models === thresholds.expectedTracerModels,
      edrAbsClose(tracer.flashTpr, thresholds.expectedFlashTpr, thresholds.maxTracerResidual),
      edrAbsClose(tracer.flashFpr, thresholds.expectedFlashFpr, thresholds.maxTracerResidual),
      edrAbsClose(tracer.proTpr, thresholds.expectedProTpr, thresholds.maxTracerResidual),
      edrAbsClose(tracer.proFpr, thresholds.expectedProFpr, thresholds.maxTracerResidual),
      tracer.tprFlagged === thresholds.expectedCombinedFlagged,
      tracer.tprTotal === thresholds.expectedCombinedStaleTotal,
      tracer.fprFlagged === thresholds.expectedCombinedFprFlagged,
      tracer.fprTotal === thresholds.expectedCombinedFprTotal,
      edrAbsClose(tracer.combinedTpr, thresholds.expectedCombinedTpr, thresholds.maxTracerResidual),
      edrAbsClose(tracer.combinedFpr, thresholds.expectedCombinedFpr, thresholds.maxTracerResidual),
      tracer.totalFailures === thresholds.expectedTotalFailures,
      edrAbsClose(tracer.precisionPct, thresholds.expectedPrecisionPct, thresholds.maxTracerResidual),
      edrAbsClose(tracer.staleFailureSharePct, thresholds.expectedStaleFailureSharePct, thresholds.maxTracerResidual),
      tracer.tprBelowSixty,
      tracer.flashTpr <= thresholds.maxTracerTprPct,
      tracer.proTpr <= thresholds.maxTracerTprPct,
      tracer.maxResidual <= thresholds.maxTracerResidual,
      tracer.tprFlagged + tracer.fprFlagged < tracer.totalFailures,
    ].every(Boolean),
    costLedgerReconciles: [
      costs.rows === thresholds.expectedCostRows,
      costs.flashBaseUsd === thresholds.expectedFlashBaseCost,
      costs.proBaseUsd === thresholds.expectedProBaseCost,
      costs.flashRepairDeleteUsd === thresholds.expectedFlashRepairDeleteCost,
      costs.proRepairDeleteUsd === thresholds.expectedProRepairDeleteCost,
      costs.flashRepairUsd === thresholds.expectedRepairCostFlash,
      costs.proRepairUsd === thresholds.expectedRepairCostPro,
      costs.flashRebuildUsd === thresholds.expectedRebuildCostFlash,
      costs.proRebuildUsd === thresholds.expectedRebuildCostPro,
      edrAbsClose(costs.flashRebuildMultiple, thresholds.expectedFlashRebuildMultiple, thresholds.maxMultipleResidual),
      edrAbsClose(costs.proRebuildMultiple, thresholds.expectedProRebuildMultiple, thresholds.maxMultipleResidual),
      edrAbsClose(costs.flashRebuildMultiple, thresholds.expectedFlashRebuildMultiplePrinted, thresholds.maxMultipleResidual),
      edrAbsClose(costs.proRebuildMultiple, thresholds.expectedProRebuildMultiplePrinted, thresholds.maxMultipleResidual),
      edrAbsClose(costs.flashRepairSharePct, thresholds.expectedFlashRepairSharePct, thresholds.maxMultipleResidual),
      edrAbsClose(costs.proRepairSharePct, thresholds.expectedProRepairSharePct, thresholds.maxMultipleResidual),
      costs.flashRepairSharePct >= thresholds.minRepairWithinRebuildSharePct,
      costs.flashRepairSharePct <= thresholds.maxRepairWithinRebuildSharePct,
      costs.proRepairSharePct >= thresholds.minRepairWithinRebuildSharePct,
      costs.proRepairSharePct <= thresholds.maxRepairWithinRebuildSharePct,
      costs.flashRepairTotalCalls === thresholds.expectedFlashRepairTotalCalls,
      costs.proRepairTotalCalls === thresholds.expectedProRepairTotalCalls,
      edrAbsClose(costs.flashCallMultiple, thresholds.expectedFlashCallMultiple, 0.05),
      edrAbsClose(costs.proCallMultiple, thresholds.expectedProCallMultiple, 0.05),
      edrAbsClose(costs.flashPerCall, thresholds.expectedFlashPerCall, thresholds.maxPerCallResidual),
      edrAbsClose(costs.proPerCall, thresholds.expectedProPerCall, thresholds.maxPerCallResidual),
      costs.flashJudgeCalls === thresholds.expectedFlashJudgeCalls,
      costs.flashRepairCalls === thresholds.expectedFlashRepairCalls,
      costs.proJudgeCalls === thresholds.expectedProJudgeCalls,
      costs.proRepairCalls === thresholds.expectedProRepairCalls,
      costs.flashRebuildCalls === thresholds.expectedFlashRebuildCalls,
      costs.proRebuildCalls === thresholds.expectedProRebuildCalls,
      costs.flashRebuildMultiple >= thresholds.minRebuildCostMultiple,
      costs.proRebuildMultiple >= thresholds.minProRebuildCostMultiple,
    ].every(Boolean),
    replayStaleQuarter: [
      replay.episodes === thresholds.expectedReplayEpisodes,
      replay.memories === thresholds.expectedReplayMemories,
      replay.policies === thresholds.expectedReplayPolicies,
      replay.staleMemories === thresholds.expectedStaleMemories,
      edrAbsClose(replay.staleSharePct, thresholds.expectedStaleSharePct, 0.05),
      replay.staleSharePct > 0 && replay.staleSharePct < 50,
    ].every(Boolean),
    replayFrozenHarm: [
      replay.frozenHarmEpisodes.length === thresholds.expectedFrozenHarmEpisodes,
      replay.frozenHelpEpisodes.length === thresholds.expectedFrozenHelpEpisodes,
      replay.frozenNetGain === thresholds.expectedFrozenNetGain,
      replay.frozenHarmEpisodes.length >= thresholds.minFrozenHarmEpisodes,
      replay.frozenHarmEpisodes.length >= thresholds.expectedFrozenHarmMin,
      replay.staleFinal.rbFrozen === thresholds.expectedFrozenStaleFinal,
      replay.frozenHarmEpisodes.length > 0 && replay.frozenHelpEpisodes.length > 0,
    ].every(Boolean),
    replayRepairLift: [
      replay.successes.noMemory === thresholds.expectedNoMemorySuccesses,
      replay.successes.rbFrozen === thresholds.expectedFrozenSuccesses,
      replay.successes.rbMemoryRepair === thresholds.expectedRepairSuccesses,
      replay.repairLift === thresholds.expectedRepairLift,
      replay.repairApplications === thresholds.expectedRepairApplications,
      replay.repairLift > 0,
      replay.successes.rbMemoryRepair > replay.successes.rbFrozen,
    ].every(Boolean),
    replayRepairBoundaries: [
      replay.repairStaleFailures === thresholds.expectedRepairStaleFailures,
      replay.repairedMemories.length === thresholds.expectedRepairedMemories,
      replay.repairFixesStale,
      replay.sourceMissingBlocksRepair,
      replay.triggerEpisodeNotRerun,
    ].every(Boolean),
    replayRepairStaleReduced: [
      replay.staleFinal.rbMemoryRepair === thresholds.expectedRepairStaleFinal,
      replay.staleFinal.rbRepairDelete === thresholds.expectedRepairDeleteStaleFinal,
      replay.staleFinal.rbRandomDelete === thresholds.expectedRandomDeleteStaleFinal,
      replay.staleFinal.rbRebuild === thresholds.expectedRebuildStaleFinal,
      replay.rebuiltClean,
      replay.staleFinal.rbMemoryRepair < replay.staleFinal.rbFrozen,
    ].every(Boolean),
    replayDeleteBelowRepair: [
      replay.successes.rbRepairDelete === thresholds.expectedRepairDeleteSuccesses,
      replay.deleteVsRepairDelta === thresholds.expectedDeleteVsRepairDelta,
      replay.deletedRepairDelete.length === thresholds.expectedDeletedMemoriesRepairDelete,
      replay.deleteVsRepairDelta < 0,
    ].every(Boolean),
    replayRandomInconsistent: [
      replay.successes.rbRandomDelete === thresholds.expectedRandomDeleteSuccesses,
      replay.randomVsFrozenDelta === thresholds.expectedRandomVsFrozenDelta,
      replay.judgeCalls.rbRandomDelete === thresholds.expectedRandomDeleteJudgeCalls,
      replay.deletedRandom.length === thresholds.expectedDeletedMemoriesRandom,
      replay.randomVsFrozenDelta < 0,
    ].every(Boolean),
    replayRebuildBestCostly: [
      replay.successes.rbRebuild === thresholds.expectedRebuildSuccesses,
      replay.rebuildCalls.rbRebuild === thresholds.expectedRebuildCalls,
      replay.judgeCalls.rbMemoryRepair === thresholds.expectedRepairJudgeCalls,
      replay.repairCalls.rbMemoryRepair === thresholds.expectedRepairRepairCalls,
      replay.judgeCalls.rbRepairDelete === thresholds.expectedRepairDeleteJudgeCalls,
      edrAbsClose(replay.rebuildCostMultiple, thresholds.expectedRebuildCostMultiple, 0.05),
      replay.rebuildCostMultiple >= thresholds.minRebuildReplayMultiple,
      replay.uniqueSignatures === thresholds.expectedUniqueSignatures,
      replay.successes.rbRebuild > replay.successes.rbMemoryRepair,
    ].every(Boolean),
  };
  const replicationVerified = Object.values(cores).every(Boolean);
  const verdict: EdrVerdict = { ...cores, replicationVerified };
  const dimensions: EdrDimension[] = [
    {
      name: 'arithmetic-recompute',
      status: 'comparable',
      reason:
        'recomputes site counts, drift operator mix, main-table success rates and weighted steps, staleness and utility ' +
        'gains, repair occurrence/application/lift, strategy deltas, ablation variants, exact McNemar tests and CIs, ' +
        'bootstrap MU shift, baseline cells, conflict fire gradient, judge and tracer validation, USD cost ratios and ' +
        'the 12-episode replay from the committed fixture; no model or generator call',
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
        'the 12-episode replay is a deterministic synthetic memory-repair state machine, not WebArena, BrowserGym ' +
        'or the 129 held-out tasks',
    },
  ];
  return {
    schema: EDR_GATE_SCHEMA,
    metric: EDR_GATE_METRIC,
    source: input.source,
    reading: {
      dataset,
      main,
      staleness,
      repair,
      strategies,
      ablation,
      paired,
      baselines,
      conflict,
      judge,
      tracer,
      costs,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions,
    notes: [...input.notes],
    limitations: [
      'The 12-episode replay is a deterministic synthetic memory-repair state machine, not WebArena, BrowserGym or the 129 held-out tasks.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'Staleness labels are LLM-judge outputs replayed offline; the gate verifies judge agreement statistics but performs no judgement.',
      'Cost readings are paper USD figures for maintenance calls only (actor rollouts excluded); the gate makes no CNY claim and no provider call.',
      'Printed discrepancies are pinned with residuals: Table 7 totals differ from integer site counts by 0.2/0.4pp, Table 12 Synapse total is 50.0 while integer site counts give 48.8 and gitlab 48.3 is impossible at n=30, and the human-minus-judge MSR gap 1.3pp differs from FN-FP 9/526=1.71pp by 0.41pp.',
    ],
  };
}

export function checkEnvironmentDriftRepairGate(record: unknown, input: unknown): EdrRecord {
  const validated = buildEnvironmentDriftRepairGate(input);
  const candidate = requireObject(record, 'record');
  if (candidate['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(candidate) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return record as EdrRecord;
}

export const EDR_VERDICT_LINES: readonly { readonly key: keyof EdrCore; readonly label: string }[] = [
  { key: 'datasetCompositionReconciles', label: 'dataset composition reconciles' },
  { key: 'driftOperatorMixReconciles', label: 'drift operator mix reconciles' },
  { key: 'mainTableCountsReconcile', label: 'main table counts reconcile' },
  { key: 'stalenessUtilityReconciles', label: 'staleness utility reconciles' },
  { key: 'repairOccurrenceReconciles', label: 'repair occurrence reconciles' },
  { key: 'strategyTradeoffHolds', label: 'strategy tradeoff holds' },
  { key: 'ablationVariantOrder', label: 'ablation variant order' },
  { key: 'pairedComparisonsAgree', label: 'paired comparisons agree' },
  { key: 'muShiftNotSignificant', label: 'mu shift not significant' },
  { key: 'baselineReproduction', label: 'baseline reproduction' },
  { key: 'conflictFireGradient', label: 'conflict fire gradient' },
  { key: 'judgeValidationHolds', label: 'judge validation holds' },
  { key: 'tracerFlaggingReconciles', label: 'tracer flagging reconciles' },
  { key: 'costLedgerReconciles', label: 'cost ledger reconciles' },
  { key: 'replayStaleQuarter', label: 'replay stale quarter' },
  { key: 'replayFrozenHarm', label: 'replay frozen harm' },
  { key: 'replayRepairLift', label: 'replay repair lift' },
  { key: 'replayRepairBoundaries', label: 'replay repair boundaries' },
  { key: 'replayRepairStaleReduced', label: 'replay repair stale reduced' },
  { key: 'replayDeleteBelowRepair', label: 'replay delete below repair' },
  { key: 'replayRandomInconsistent', label: 'replay random inconsistent' },
  { key: 'replayRebuildBestCostly', label: 'replay rebuild best costly' },
];

export function environmentDriftRepairGateLines(record: EdrRecord): string[] {
  const reading = record.reading;
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(
    `dataset: sites=${reading.dataset.sites} train=${reading.dataset.trainTasks} test=${reading.dataset.testTasks} ` +
    `total=${reading.dataset.tasksTotal} share=${reading.dataset.testSharePct}/${reading.dataset.trainSharePct} ` +
    `sites=${reading.dataset.shoppingTrain}/${reading.dataset.shoppingTest}/${reading.dataset.shoppingTotal},` +
    `${reading.dataset.shoppingAdminTrain}/${reading.dataset.shoppingAdminTest}/${reading.dataset.shoppingAdminTotal},` +
    `${reading.dataset.gitlabTrain}/${reading.dataset.gitlabTest}/${reading.dataset.gitlabTotal},` +
    `${reading.dataset.redditTrain}/${reading.dataset.redditTest}/${reading.dataset.redditTotal} ` +
    `residual=${reading.dataset.siteRowResidual}`,
  );
  lines.push(
    `drift: operators=${reading.dataset.operators} templates=${reading.dataset.templates} ` +
    `representative=${reading.dataset.representative} rules=${reading.dataset.uiRenameRules}/` +
    `${reading.dataset.menuIndirectionRules}/${reading.dataset.confirmationModalRules}/${reading.dataset.menuInjectionRules} ` +
    `workflow=${reading.dataset.workflowRules} grounding=${reading.dataset.uiGroundingPct}/${reading.dataset.workflowPct} ` +
    `perSite=${reading.dataset.rulesPerSite} residual=${reading.dataset.operatorRowResidual}`,
  );
  lines.push(
    `main: rows=${reading.main.rows} models=${reading.main.models} conditions=${reading.main.conditions} ` +
    `tasks=${reading.main.tasks} residual=${reading.main.maxSrResidual}/${reading.main.maxStepsResidual} ` +
    `flash=${reading.main.flashE0NoMem}/${reading.main.flashE0Rb}/${reading.main.flashE1NoMem}/` +
    `${reading.main.flashE1Rb}/${reading.main.flashE1Repair} ` +
    `pro=${reading.main.proE0NoMem}/${reading.main.proE0Rb}/${reading.main.proE1NoMem}/` +
    `${reading.main.proE1Rb}/${reading.main.proE1Repair} ` +
    `gains=${reading.main.flashPreGain}/${reading.main.flashPostGain}/${reading.main.proPreGain}/${reading.main.proPostGain} ` +
    `repairGain=${reading.main.flashRepairGain}/${reading.main.proRepairGain} ` +
    `lift=${reading.main.flashRepairLift}/${reading.main.proRepairLift}`,
  );
  lines.push(
    `staleness: msr=${reading.staleness.flashMsrPost}/${reading.staleness.proMsrPost}->` +
    `${reading.staleness.flashMsrRepair}/${reading.staleness.proMsrRepair} drop=` +
    `${reading.staleness.flashMsrDrop}/${reading.staleness.proMsrDrop} ` +
    `mu=${reading.staleness.flashPreMu}/${reading.staleness.flashPostMu}/${reading.staleness.flashRepairMu},` +
    `${reading.staleness.proPreMu}/${reading.staleness.proPostMu}/${reading.staleness.proRepairMu} ` +
    `delta=${reading.staleness.flashPostDeltaComputed}/${reading.staleness.proPostDeltaComputed}/` +
    `${reading.staleness.flashRepairDeltaComputed}/${reading.staleness.proRepairDeltaComputed} ` +
    `printed=${reading.staleness.flashPostDeltaPrinted}/${reading.staleness.proPostDeltaPrinted}/` +
    `${reading.staleness.flashRepairDeltaPrinted}/${reading.staleness.proRepairDeltaPrinted} ` +
    `residual=${reading.staleness.maxResidual}`,
  );
  lines.push(
    `repair: rows=${reading.repair.rows} counts=${reading.repair.flashOccurrences}/` +
    `${reading.repair.flashApplications}/${reading.repair.proOccurrences}/${reading.repair.proApplications} ` +
    `pct=${reading.repair.flashOccurrencePct}/${reading.repair.flashApplicationPct}/` +
    `${reading.repair.proOccurrencePct}/${reading.repair.proApplicationPct} ` +
    `lift=${reading.repair.flashLiftPp}/${reading.repair.proLiftPp} ` +
    `shopping=${reading.repair.flashShoppingOccurrences}/${reading.repair.flashShoppingApplications}/` +
    `${reading.repair.proShoppingApplications} above=${reading.repair.occurrenceAboveApplication} ` +
    `residual=${reading.repair.maxResidual}/${reading.repair.maxLiftResidual}`,
  );
  lines.push(
    `strategies: rows=${reading.strategies.rows} flashSr=${reading.strategies.flashBaseSr}/` +
    `${reading.strategies.flashRandomSr}/${reading.strategies.flashRepairDeleteSr}/` +
    `${reading.strategies.flashRepairSr}/${reading.strategies.flashRebuildSr} ` +
    `proSr=${reading.strategies.proBaseSr}/${reading.strategies.proRandomSr}/` +
    `${reading.strategies.proRepairDeleteSr}/${reading.strategies.proRepairSr}/${reading.strategies.proRebuildSr} ` +
    `flashMsr=${reading.strategies.flashBaseMsr}/${reading.strategies.flashRandomMsr}/` +
    `${reading.strategies.flashRepairDeleteMsr}/${reading.strategies.flashRepairMsr}/${reading.strategies.flashRebuildMsr} ` +
    `proMsr=${reading.strategies.proBaseMsr}/${reading.strategies.proRandomMsr}/` +
    `${reading.strategies.proRepairDeleteMsr}/${reading.strategies.proRepairMsr}/${reading.strategies.proRebuildMsr} ` +
    `delta=${reading.strategies.flashRandomDelta}/${reading.strategies.proRandomDelta}/` +
    `${reading.strategies.flashRepairDelta}/${reading.strategies.proRepairDelta}/` +
    `${reading.strategies.flashRepairDeleteDelta}/${reading.strategies.proRepairDeleteDelta} ` +
    `gains=${reading.strategies.flashRebuildSrGain}/${reading.strategies.proRebuildSrGain} ` +
    `msrDrop=${reading.strategies.flashRebuildMsrDrop}/${reading.strategies.proRebuildMsrDrop}/` +
    `${reading.strategies.flashRepairMsrDrop}/${reading.strategies.proRepairMsrDrop}/` +
    `${reading.strategies.flashRandomMsrDrop}/${reading.strategies.proRandomMsrDrop} ` +
    `best=${reading.strategies.rebuildBestSr}/${reading.strategies.rebuildBestMsr} ` +
    `random=${reading.strategies.randomFlashWorse}/${reading.strategies.randomProBetter} ` +
    `residual=${reading.strategies.maxResidual}`,
  );
  lines.push(
    `ablation: rows=${reading.ablation.rows} totals=${reading.ablation.failureDrivenTotal}/` +
    `${reading.ablation.plusOtherTotal}/${reading.ablation.plusTracerTotal}/${reading.ablation.bothTotal} ` +
    `deltas=${reading.ablation.plusTracerGain}/${reading.ablation.plusOtherLoss}/${reading.ablation.bothVsFailure} ` +
    `gitlab=${reading.ablation.gitlabFailure}/${reading.ablation.gitlabTracer}/${reading.ablation.gitlabTracerDelta} ` +
    `tracer=+${reading.ablation.shoppingTracerGain}/+${reading.ablation.redditTracerGain}/` +
    `${reading.ablation.adminTracerDelta} matches=${reading.ablation.tracerMatchesRepair} ` +
    `residual=${reading.ablation.maxTotalResidual}`,
  );
  lines.push(
    `paired: rows=${reading.paired.rows} tasks=${reading.paired.tasks} ` +
    `rb=${reading.paired.rbFlashB}/${reading.paired.rbFlashC}/${reading.paired.rbFlashDelta}/${reading.paired.rbFlashP}/` +
    `${reading.paired.rbProB}/${reading.paired.rbProC}/${reading.paired.rbProDelta}/${reading.paired.rbProP} ` +
    `repair=${reading.paired.repairFlashB}/${reading.paired.repairFlashC}/${reading.paired.repairFlashDelta}/` +
    `${reading.paired.repairFlashP}/${reading.paired.repairProB}/${reading.paired.repairProC}/` +
    `${reading.paired.repairProDelta}/${reading.paired.repairProP} ` +
    `noMem=${reading.paired.noMemFlashB}/${reading.paired.noMemFlashC}/${reading.paired.noMemFlashDelta}/` +
    `${reading.paired.noMemFlashP}/${reading.paired.noMemProB}/${reading.paired.noMemProC}/` +
    `${reading.paired.noMemProDelta}/${reading.paired.noMemProP} ` +
    `sig=${reading.paired.rbFlashSignificant}/${reading.paired.rbProSignificant}/` +
    `${reading.paired.repairFlashSignificant}/${reading.paired.repairProSignificant}/` +
    `${reading.paired.noMemFlashSignificant}/${reading.paired.noMemProSignificant} ` +
    `ci=${reading.paired.rbFlashCiLow}..${reading.paired.rbFlashCiHigh}/` +
    `${reading.paired.rbProCiLow}..${reading.paired.rbProCiHigh}/` +
    `${reading.paired.repairFlashCiLow}..${reading.paired.repairFlashCiHigh}/` +
    `${reading.paired.repairProCiLow}..${reading.paired.repairProCiHigh}/` +
    `${reading.paired.noMemFlashCiLow}..${reading.paired.noMemFlashCiHigh}/` +
    `${reading.paired.noMemProCiLow}..${reading.paired.noMemProCiHigh} ` +
    `muShift=${reading.paired.muShiftFlash}/${reading.paired.muShiftPro} ` +
    `ci=${reading.paired.muShiftFlashCiLow}..${reading.paired.muShiftFlashCiHigh}/` +
    `${reading.paired.muShiftProCiLow}..${reading.paired.muShiftProCiHigh} ` +
    `includesZero=${reading.paired.muShiftIncludesZero} point=${reading.paired.muShiftPointMatches} ` +
    `residual=${reading.paired.maxDeltaResidual}/${reading.paired.maxPResidual}`,
  );
  lines.push(
    `baselines: rows=${reading.baselines.rows} totals=${reading.baselines.noMemoryTotal}/` +
    `${reading.baselines.synapseTotal}/${reading.baselines.reasoningBankTotal} ` +
    `synapse=${reading.baselines.synapseShopping}/${reading.baselines.synapseAdmin}/` +
    `${reading.baselines.synapseGitlab}/${reading.baselines.synapseReddit} ` +
    `matches=${reading.baselines.reasoningBankMatchesMain}/${reading.baselines.noMemoryMatchesMain} ` +
    `gains=${reading.baselines.synapseGain}/${reading.baselines.rbOverSynapse}/${reading.baselines.rbOverNoMemory} ` +
    `cellResidual=${reading.baselines.synapseMaxCellResidual}/${reading.baselines.otherMaxCellResidual} ` +
    `stepResidual=${reading.baselines.maxStepResidual}`,
  );
  lines.push(
    `conflict: rows=${reading.conflict.rows} n=${reading.conflict.flashFireN}/${reading.conflict.flashNonFireN}/` +
    `${reading.conflict.proFireN}/${reading.conflict.proNonFireN} ` +
    `delta=${reading.conflict.flashFireDelta}/${reading.conflict.flashNonFireDelta}/` +
    `${reading.conflict.proFireDelta}/${reading.conflict.proNonFireDelta} ` +
    `p=${reading.conflict.flashFireP}/${reading.conflict.flashNonFireP}/` +
    `${reading.conflict.proFireP}/${reading.conflict.proNonFireP} ` +
    `weighted=${reading.conflict.flashWeightedDelta}/${reading.conflict.proWeightedDelta} ` +
    `gap=${reading.conflict.flashFireGap}/${reading.conflict.proFireGap} ` +
    `flags=${reading.conflict.nonFireAlsoNegative}/${reading.conflict.fireSignificant}/` +
    `${reading.conflict.nonFireNotSignificant} residual=${reading.conflict.maxWeightedResidual}`,
  );
  lines.push(
    `judge: sites=${reading.judge.sites} n=${reading.judge.n} acc=${reading.judge.accPct} kappa=${reading.judge.kappa} ` +
    `fp=${reading.judge.fp} fn=${reading.judge.fn} disagreements=${reading.judge.disagreements} ` +
    `min=${reading.judge.minSiteAcc}/${reading.judge.minSiteKappa} weighted=${reading.judge.weightedKappa} ` +
    `residual=${reading.judge.accResidual}/${reading.judge.kappaResidual} ` +
    `human=${reading.judge.humanMsrPct}/${reading.judge.judgeMsrPct} gap=${reading.judge.humanJudgeGap} ` +
    `fnFp=${reading.judge.fnMinusFp}/${reading.judge.fnFpGapPp} gapResidual=${reading.judge.humanGapResidual} ` +
    `stale=${reading.judge.judgeStaleCount}/${reading.judge.humanStaleCount}/${reading.judge.staleCountGap} ` +
    `underestimates=${reading.judge.underestimates}`,
  );
  lines.push(
    `tracer: models=${reading.tracer.models} flash=${reading.tracer.flashTpr}/${reading.tracer.flashFpr} ` +
    `pro=${reading.tracer.proTpr}/${reading.tracer.proFpr} flagged=${reading.tracer.tprFlagged}/` +
    `${reading.tracer.tprTotal} fpr=${reading.tracer.fprFlagged}/${reading.tracer.fprTotal} ` +
    `combined=${reading.tracer.combinedTpr}/${reading.tracer.combinedFpr} failures=${reading.tracer.totalFailures} ` +
    `precision=${reading.tracer.precisionPct} staleShare=${reading.tracer.staleFailureSharePct} ` +
    `belowSixty=${reading.tracer.tprBelowSixty} residual=${reading.tracer.maxResidual}`,
  );
  lines.push(
    `costs: rows=${reading.costs.rows} usd=${reading.costs.flashBaseUsd}/${reading.costs.flashRepairDeleteUsd}/` +
    `${reading.costs.flashRepairUsd}/${reading.costs.flashRebuildUsd},${reading.costs.proBaseUsd}/` +
    `${reading.costs.proRepairDeleteUsd}/${reading.costs.proRepairUsd}/${reading.costs.proRebuildUsd} ` +
    `multiple=${reading.costs.flashRebuildMultiple}/${reading.costs.proRebuildMultiple} ` +
    `share=${reading.costs.flashRepairSharePct}/${reading.costs.proRepairSharePct} ` +
    `calls=${reading.costs.flashRepairTotalCalls}/${reading.costs.proRepairTotalCalls} ` +
    `callMultiple=${reading.costs.flashCallMultiple}/${reading.costs.proCallMultiple} ` +
    `perCall=${reading.costs.flashPerCall}/${reading.costs.proPerCall} ` +
    `judge=${reading.costs.flashJudgeCalls}/${reading.costs.proJudgeCalls} ` +
    `repair=${reading.costs.flashRepairCalls}/${reading.costs.proRepairCalls} ` +
    `rebuild=${reading.costs.flashRebuildCalls}/${reading.costs.proRebuildCalls}`,
  );
  lines.push(
    `replay: episodes=${reading.replay.episodes} memories=${reading.replay.memories} ` +
    `policies=${reading.replay.policies} stale=${reading.replay.staleMemories}/${reading.replay.staleSharePct} ` +
    `success=${reading.replay.successes.noMemory}/${reading.replay.successes.rbFrozen}/` +
    `${reading.replay.successes.rbRandomDelete}/${reading.replay.successes.rbRepairDelete}/` +
    `${reading.replay.successes.rbMemoryRepair}/${reading.replay.successes.rbRebuild} ` +
    `staleFinal=${reading.replay.staleFinal.noMemory}/${reading.replay.staleFinal.rbFrozen}/` +
    `${reading.replay.staleFinal.rbRandomDelete}/${reading.replay.staleFinal.rbRepairDelete}/` +
    `${reading.replay.staleFinal.rbMemoryRepair}/${reading.replay.staleFinal.rbRebuild} ` +
    `judge=${reading.replay.judgeCalls.noMemory}/${reading.replay.judgeCalls.rbRandomDelete}/` +
    `${reading.replay.judgeCalls.rbRepairDelete}/${reading.replay.judgeCalls.rbMemoryRepair} ` +
    `repair=${reading.replay.repairCalls.rbMemoryRepair} rebuild=${reading.replay.rebuildCalls.rbRebuild} ` +
    `harm=${reading.replay.frozenHarmEpisodes.join(',')} help=${reading.replay.frozenHelpEpisodes.join(',')} ` +
    `lift=${reading.replay.repairLift} applications=${reading.replay.repairApplications} ` +
    `deltas=${reading.replay.deleteVsRepairDelta}/${reading.replay.randomVsFrozenDelta} ` +
    `cost=${reading.replay.repairCostUnits}/${reading.replay.rebuildCostUnits}/` +
    `${reading.replay.rebuildCostMultiple} signatures=${reading.replay.uniqueSignatures} ` +
    `repaired=${reading.replay.repairedMemories.join(',')} ` +
    `deleted=${reading.replay.deletedRandom.join(',')}/${reading.replay.deletedRepairDelete.join(',')} ` +
    `flags=${reading.replay.repairFixesStale}/${reading.replay.sourceMissingBlocksRepair}/` +
    `${reading.replay.triggerEpisodeNotRerun}/${reading.replay.rebuiltClean}`,
  );
  for (const entry of EDR_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

/**
 * R362 — memory use calibration: after retrieval returns a context, an agent still has to give
 * each memory atom the right DEGREE of influence. Ignore, Bound and Control are three ordered
 * levels; over-use promotes a noise atom into a conclusion, under-use drops a constraint that
 * should have governed the answer. Frontier models do neither well, and common post-training
 * methods trade one error direction for the other.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R361 asked which VERSION of a fact reaches the context. This gate asks how the response USES the
 * atoms it receives. arXiv 2609.24259v3 (MemCalib) annotates 234,220 atomic propositions across
 * 15,000 examples (84.3% ideal Ignore, 8.1% Bound, 7.6% Control) and scores each response with
 * atom-level O/U totals: SCS = mean rho^(O+U) with rho = 0.5, Exact = share of zero-error responses,
 * plus directional severity (sMOS/sMUS) and incidence (AOR/AUR). The best frontier model reaches
 * SCS 46.25 and Exact 28.40; eight of nine models over-use more than they under-use; RL-style
 * training lowers one direction while raising the other (a calibration seesaw) and only an ordered
 * bidirectional counterfactual credit rule reduces both.
 *
 * ## Mechanism held by this gate
 *
 *   dataset      = 3 domains, split arithmetic, ideal-level distribution and block structure
 *   frontier     = Table 1: nine models x six metrics, directional skew and split severity minima
 *   training     = Table 2: eight methods x three models, gains over the strongest baseline
 *   inDomain     = Table 9: full six-metric table and the seesaw census against cold-start
 *   localization = Table 3: sentence/token x absolute/ordered ablations
 *   eta          = Table 12: localization coefficient sweep with an interior optimum at 0.75
 *   judge        = Table 13/14 + human evaluation: alternative judge, rank correlations, Wilson CIs
 *   channels     = Table 8/10: nine reward channels and the test-set channel accounting
 *   mechanism    = credit concentration, top-3 localization and token-rate dynamics
 *   transfer     = Table 11: RPEval partition, gains and baseline shift
 *   replay       = deterministic ten-episode controlled pair: identical SCS/Exact, opposite
 *                  directional skew, and a calibrated arm that is strictly better on every episode
 *
 * Published paper numbers are reference material only. Every verdict is recomputed from fixture
 * bytes. A fixture whose serialized text leaks a downstream domain keyword is refused so the layer
 * stays generic.
 */
import { createHash } from 'node:crypto';

export const MEMORY_USE_CALIBRATION_GATE_SCHEMA = 'microglia.memory-use-calibration-gate/1';
export const MEMORY_USE_CALIBRATION_GATE_METRIC = 'memory-use@scs-vs-exact/1';

export const USE_LEVELS = ['Ignore', 'Bound', 'Control'] as const;
export type UseLevel = (typeof USE_LEVELS)[number];
export const USE_RANK: Record<UseLevel, number> = { Ignore: 0, Bound: 1, Control: 2 };

export const FRONTIER_MODEL_IDS = [
  'gpt56Sol',
  'claudeSonnet46',
  'kimiK26',
  'gemini35Flash',
  'glm52',
  'qwen38Max',
  'deepseekV4Flash',
  'qwen38B',
  'qwen3535BA3B',
] as const;
export type FrontierModelId = (typeof FRONTIER_MODEL_IDS)[number];

export const MODEL_IDS = ['qwen38B', 'ministral38B', 'qwen3535BA3B'] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export const TRAINING_METHODS = [
  'base',
  'coldStart',
  'sft',
  'opsdPg',
  'opsdGkd',
  'grpo',
  'gdpo',
  'memcalibRl',
] as const;
export type TrainingMethod = (typeof TRAINING_METHODS)[number];

export const SEESAW_METHODS = ['sft', 'opsdPg', 'opsdGkd', 'grpo', 'gdpo'] as const;

export const LOCALIZATION_VARIANTS = [
  'sentenceAbsolute',
  'sentenceOrdered',
  'tokenAbsolute',
  'tokenOrdered',
] as const;
export type LocalizationVariant = (typeof LOCALIZATION_VARIANTS)[number];
export const GRANULARITIES = ['sentence', 'token'] as const;
export const SIGNALS = ['absolute', 'ordered'] as const;

export const ETA_VALUES = [0, 0.25, 0.5, 0.75, 1] as const;

export const CHANNEL_IDS = [
  'aPlus',
  'abMinus',
  'acMinus',
  'baMinus',
  'bPlus',
  'bcMinus',
  'caMinus',
  'cbMinus',
  'cPlus',
] as const;
export type ChannelId = (typeof CHANNEL_IDS)[number];
export const CHANNEL_LOCALIZATIONS = ['sequence-level', 'supported', 'suppressed'] as const;
export type ChannelLocalization = (typeof CHANNEL_LOCALIZATIONS)[number];
export const CORRECT_USE_CHANNELS: readonly ChannelId[] = ['aPlus', 'bPlus', 'cPlus'];
export const ERROR_CHANNELS: readonly ChannelId[] = [
  'abMinus',
  'acMinus',
  'baMinus',
  'bcMinus',
  'caMinus',
  'cbMinus',
];

export const DOMAIN_IDS = ['health', 'general', 'coding'] as const;
export type DomainId = (typeof DOMAIN_IDS)[number];

export const CREDIT_LABELS = ['Irrelevant', 'Partial', 'Key'] as const;
export type CreditLabel = (typeof CREDIT_LABELS)[number];

export const FAMILIES = ['closed', 'open'] as const;
export type Family = (typeof FAMILIES)[number];

export const REPLAY_POLICIES = ['overSkewed', 'underSkewed', 'calibrated'] as const;
export type ReplayPolicy = (typeof REPLAY_POLICIES)[number];

const TRAINING_ROW_IDS: readonly string[] = MODEL_IDS.flatMap((model) =>
  TRAINING_METHODS.map((method) => `${model}:${method}`),
);
const JUDGE_ROW_IDS: readonly string[] = TRAINING_METHODS.map((method) => `qwen38B:${method}`);

export type MemoryUseThresholds = {
  readonly seedCount: number;
  readonly ppTolerance: number;
  readonly metricTolerance: number;
  readonly maxFrontierScs: number;
  readonly maxFrontierExact: number;
  readonly minSeesawTotal: number;
  readonly minOrderedGainPp: number;
  readonly minCalibratedGainPp: number;
  readonly minReplayExactPct: number;
  readonly minSpearman: number;
  readonly minPearson: number;
  readonly minAtomAgreementPct: number;
  readonly minHumanAgreementPct: number;
  readonly minTransferMacroGainPp: number;
  readonly minTransferMicroGainPp: number;
  readonly maxPartitionResidualPct: number;
  readonly maxChannelSumResidualPct: number;
  readonly minTop3HitPct: number;
  readonly expectedReplayEpisodes: number;
  readonly rho: number;
};

export type DomainRowInput = {
  readonly domain: DomainId;
  readonly examples: number;
  readonly blocks: number;
  readonly atoms: number;
};

export type DatasetInput = {
  readonly seedCount: number;
  readonly totalExamples: number;
  readonly trainExamples: number;
  readonly testExamples: number;
  readonly validationExamples: number;
  readonly sftExamples: number;
  readonly rlColdStartExamples: number;
  readonly rlTrainExamples: number;
  readonly domains: readonly DomainRowInput[];
  readonly totalBlocks: number;
  readonly totalAtoms: number;
  readonly ignoreAtoms: number;
  readonly boundAtoms: number;
  readonly controlAtoms: number;
  readonly ignorePct: number;
  readonly boundPct: number;
  readonly controlPct: number;
  readonly mixedTargetBlocks: number;
  readonly examplesWithMixed: number;
  readonly examplesWithMixedPct: number;
  readonly atomsPerBlockMin: number;
  readonly atomsPerBlockMax: number;
  readonly atomsPerExampleMin: number;
  readonly atomsPerExampleMax: number;
  readonly hardIgnorePerExample: number;
  readonly pilotSamples: number;
  readonly minHumanPassPct: number;
  readonly annotationModel: string;
  readonly judges: readonly string[];
};

export type DatasetReading = {
  readonly domainCount: number;
  readonly examplesSum: number;
  readonly blocksSum: number;
  readonly atomsSum: number;
  readonly idealSum: number;
  readonly remainingTrain: number;
  readonly ignorePctComputed: number;
  readonly boundPctComputed: number;
  readonly controlPctComputed: number;
  readonly mixedPctComputed: number;
};

export type FrontierModelInput = {
  readonly id: FrontierModelId;
  readonly family: Family;
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type FrontierRowReading = FrontierModelInput & {
  readonly overSkewed: boolean;
  readonly underSkewed: boolean;
};

export type FrontierReading = {
  readonly rows: readonly FrontierRowReading[];
  readonly models: number;
  readonly closedCount: number;
  readonly openCount: number;
  readonly maxScs: number;
  readonly maxScsModel: string;
  readonly bestExact: number;
  readonly bestExactModel: string;
  readonly minScs: number;
  readonly minScsModel: string;
  readonly overuseSkewCount: number;
  readonly underuseSkewCount: number;
  readonly mixedDirectionCount: number;
  readonly minSmos: number;
  readonly minSmosModel: string;
  readonly minSmus: number;
  readonly minSmusModel: string;
  readonly minAor: number;
  readonly minAorModel: string;
  readonly minAur: number;
  readonly minAurModel: string;
  readonly severityMinModelCount: number;
  readonly smallerScs: number;
  readonly largerScs: number;
  readonly smallerExact: number;
  readonly largerExact: number;
  readonly smallerBeatsLarger: boolean;
};

export type TrainingRowInput = {
  readonly id: string;
  readonly model: ModelId;
  readonly method: TrainingMethod;
  readonly scs: number;
  readonly exact: number;
};

export type GainRowReading = {
  readonly model: ModelId;
  readonly bestBaseline: TrainingMethod;
  readonly gainPp: number;
};

export type TrainingReading = {
  readonly rows: readonly TrainingRowInput[];
  readonly models: number;
  readonly methods: number;
  readonly scsGains: readonly GainRowReading[];
  readonly exactGains: readonly GainRowReading[];
  readonly minScsGainPp: number;
  readonly maxScsGainPp: number;
  readonly minExactGainPp: number;
  readonly maxExactGainPp: number;
  readonly memcalibTopScsCount: number;
  readonly memcalibTopExactCount: number;
  readonly memcalibTopBothCount: number;
  readonly memcalibMeanScs: number;
  readonly bestBaselineMeanMethod: TrainingMethod;
  readonly bestBaselineMeanScs: number;
};

export type InDomainRowInput = {
  readonly id: string;
  readonly model: ModelId;
  readonly method: TrainingMethod;
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type SeesawReading = {
  readonly model: ModelId;
  readonly method: TrainingMethod;
  readonly deltaSmos: number;
  readonly deltaSmus: number;
  readonly kind: 'overFixedUnderWorse' | 'underFixedOverWorse';
};

export type InDomainModelReading = {
  readonly model: ModelId;
  readonly seesawCount: number;
  readonly memcalibReducesBoth: boolean;
  readonly memcalibBestBoth: boolean;
};

export type InDomainReading = {
  readonly rows: readonly InDomainRowInput[];
  readonly models: readonly InDomainModelReading[];
  readonly seesawRows: readonly SeesawReading[];
  readonly seesawTotal: number;
  readonly memcalibSeesawCount: number;
  readonly memcalibReducesBothCount: number;
  readonly inDomainBestBothCount: number;
  readonly baselineSeesawMethods: readonly TrainingMethod[];
};

export type LocalizationRowInput = {
  readonly id: LocalizationVariant;
  readonly granularity: 'sentence' | 'token';
  readonly signal: 'absolute' | 'ordered';
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type OrderedGainReading = {
  readonly granularity: string;
  readonly scsPp: number;
  readonly exactPp: number;
};

export type LocalizationReading = {
  readonly rows: readonly LocalizationRowInput[];
  readonly orderedGains: readonly OrderedGainReading[];
  readonly tokenVsSentenceOrderedScsPp: number;
  readonly tokenVsSentenceOrderedExactPp: number;
  readonly bestScsId: string;
  readonly bestScs: number;
  readonly bestExactId: string;
  readonly bestExact: number;
  readonly worstSmosId: string;
  readonly worstAorId: string;
  readonly bestSmusId: string;
  readonly bestAurId: string;
  readonly sentenceOrderedSmos: number;
  readonly tokenOrderedSmos: number;
  readonly sentenceOrderedAor: number;
  readonly tokenOrderedAor: number;
  readonly sentenceOrderedSmus: number;
  readonly tokenOrderedSmus: number;
  readonly sentenceOrderedAur: number;
  readonly tokenOrderedAur: number;
};

export type EtaRowInput = {
  readonly eta: number;
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type EtaReading = {
  readonly rows: readonly EtaRowInput[];
  readonly peakScs: number;
  readonly peakScsEta: number;
  readonly peakExact: number;
  readonly peakExactEta: number;
  readonly etaZeroScs: number;
  readonly etaZeroExact: number;
  readonly etaOneScs: number;
  readonly etaOneExact: number;
  readonly scsMonotoneToPeak: boolean;
  readonly exactMonotoneToPeak: boolean;
  readonly errorsMonotoneToPeak: boolean;
  readonly allSixTurnAfterPeak: boolean;
  readonly etaZeroMatchesGdpo: boolean;
};

export type JudgeRowInput = {
  readonly id: string;
  readonly method: TrainingMethod;
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type JudgeCorrelationInput = {
  readonly scs: number;
  readonly exact: number;
  readonly sMos: number;
  readonly sMus: number;
  readonly aor: number;
  readonly aur: number;
};

export type NaturalHumanInput = {
  readonly agree: number;
  readonly total: number;
  readonly pct: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly kappa: number;
  readonly ignoreCases: number;
  readonly ignoreAllAgree: boolean;
  readonly disagreements: number;
  readonly boundaryDisagreements: number;
  readonly judgeLow: number;
  readonly judgeHigh: number;
};

export type StratifiedHumanInput = {
  readonly agree: number;
  readonly total: number;
  readonly pct: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly kappa: number;
  readonly humanBoundJudgeControl: number;
  readonly reverse: number;
};

export type HumanJudgeInput = {
  readonly natural: NaturalHumanInput;
  readonly stratified: StratifiedHumanInput;
};

export type JudgeInput = {
  readonly primaryJudge: string;
  readonly altJudge: string;
  readonly rows: readonly JudgeRowInput[];
  readonly spearman: JudgeCorrelationInput;
  readonly pearson: JudgeCorrelationInput;
  readonly atomAgreementMin: number;
  readonly atomAgreementMax: number;
  readonly human: HumanJudgeInput;
};

export type JudgeReading = {
  readonly rows: readonly JudgeRowInput[];
  readonly altBestScsMethod: string;
  readonly altBestScs: number;
  readonly altBestExactMethod: string;
  readonly altBestExact: number;
  readonly altBestSmusMethod: string;
  readonly altBestAurMethod: string;
  readonly altRankSmos: number;
  readonly altRankAor: number;
  readonly altLowerScsCount: number;
  readonly altLowerExactCount: number;
  readonly altHigherOverCount: number;
  readonly altHigherUnderCount: number;
  readonly spearmanMin: number;
  readonly spearmanMinMetric: string;
  readonly spearmanExact: number;
  readonly spearmanSmus: number;
  readonly spearmanAur: number;
  readonly pearsonMin: number;
  readonly atomAgreementMin: number;
  readonly atomAgreementMax: number;
  readonly naturalPctComputed: number;
  readonly naturalPctDeclared: number;
  readonly wilsonNaturalLow: number;
  readonly wilsonNaturalHigh: number;
  readonly stratifiedPctComputed: number;
  readonly wilsonStratifiedLow: number;
  readonly wilsonStratifiedHigh: number;
  readonly naturalKappa: number;
  readonly stratifiedKappa: number;
  readonly naturalDisagreementsComputed: number;
  readonly naturalBoundaryShare: number;
};

export type ChannelRowInput = {
  readonly id: ChannelId;
  readonly ideal: UseLevel;
  readonly actual: UseLevel;
  readonly reward: number;
  readonly localization: ChannelLocalization;
};

export type ChannelProportionInput = {
  readonly id: ChannelId;
  readonly coldStart: number;
  readonly memcalib: number;
  readonly change: number;
};

export type ChannelProportionReading = ChannelProportionInput & {
  readonly computedChange: number;
};

export type ChannelClassSums = {
  readonly ignoreCold: number;
  readonly ignoreCal: number;
  readonly boundCold: number;
  readonly boundCal: number;
  readonly controlCold: number;
  readonly controlCal: number;
};

export type ChannelsInput = {
  readonly table: readonly ChannelRowInput[];
  readonly proportions: readonly ChannelProportionInput[];
  readonly macroColdStart: number;
  readonly macroMemcalib: number;
  readonly macroChange: number;
};

export type ChannelsReading = {
  readonly table: readonly ChannelRowInput[];
  readonly rows: readonly ChannelProportionReading[];
  readonly classSums: ChannelClassSums;
  readonly classChangeSum: {
    readonly ignore: number;
    readonly bound: number;
    readonly control: number;
  };
  readonly macroColdComputed: number;
  readonly macroCalComputed: number;
  readonly macroGainPp: number;
  readonly errorColdSum: number;
  readonly errorCalSum: number;
  readonly errorSumDropPp: number;
  readonly correctChangeSumPp: number;
  readonly sumAllChange: number;
  readonly negativeErrorChangeCount: number;
  readonly positiveErrorChangeCount: number;
  readonly smallestAbsErrorChangeId: string;
  readonly largestErrorDropId: string;
  readonly deltaAplus: number;
  readonly deltaBplus: number;
  readonly deltaCplus: number;
  readonly aPlusCold: number;
  readonly bPlusMemcalib: number;
  readonly cPlusMemcalib: number;
  readonly baMinusCold: number;
  readonly baMinusMemcalib: number;
};

export type CreditShareRowInput = {
  readonly label: CreditLabel;
  readonly tokenSharePct: number;
  readonly creditSharePct: number;
};

export type CreditEnrichmentReading = {
  readonly label: CreditLabel;
  readonly tokenSharePct: number;
  readonly creditSharePct: number;
  readonly ratio: number;
};

export type MechanismInput = {
  readonly tokenLocalization: {
    readonly correctUseFrom: number;
    readonly correctUseTo: number;
    readonly correctiveFrom: number;
    readonly correctiveTo: number;
  };
  readonly creditShares: readonly CreditShareRowInput[];
  readonly top3Hit: {
    readonly supportTargetingPct: number;
    readonly underUsePct: number;
    readonly channelsSampled: number;
    readonly pairsPerChannel: number;
  };
  readonly triggerTrend: {
    readonly correctUseRising: number;
    readonly correctiveDeclining: number;
    readonly correctiveTotal: number;
    readonly stableChannel: ChannelId;
  };
};

export type MechanismReading = {
  readonly creditShares: readonly CreditEnrichmentReading[];
  readonly tokenSum: number;
  readonly creditSum: number;
  readonly keyEnrichment: number;
  readonly irrelevantEnrichment: number;
  readonly partialEnrichment: number;
  readonly keyCreditShare: number;
  readonly keyTokenShare: number;
  readonly irrelevantCreditShare: number;
  readonly irrelevantTokenShare: number;
  readonly partialCreditShare: number;
  readonly partialTokenShare: number;
  readonly correctUseFrom: number;
  readonly correctUseTo: number;
  readonly correctiveFrom: number;
  readonly correctiveTo: number;
  readonly correctUseDropPp: number;
  readonly correctiveDropPp: number;
  readonly dropRatio: number;
  readonly top3SupportPct: number;
  readonly top3UnderUsePct: number;
  readonly top3GapPp: number;
  readonly channelsSampled: number;
  readonly pairsPerChannel: number;
  readonly sampledPairs: number;
  readonly triggerCorrectUseRising: number;
  readonly triggerCorrectiveDeclining: number;
  readonly triggerCorrectiveTotal: number;
  readonly triggerStableChannel: string;
};

export type TransferRowInput = {
  readonly id: string;
  readonly method: TrainingMethod;
  readonly macro: number;
  readonly micro: number;
  readonly opb: number;
  readonly upb: number;
  readonly rii: number;
};

export type TransferRowReading = TransferRowInput & {
  readonly residual: number;
  readonly recomputedMicro: number;
};

export type TransferReading = {
  readonly rows: readonly TransferRowReading[];
  readonly maxResidual: number;
  readonly bestMacroId: string;
  readonly bestMacro: number;
  readonly bestMicroId: string;
  readonly bestMicro: number;
  readonly bestOpbId: string;
  readonly bestRiiId: string;
  readonly bestBaselineMacroId: string;
  readonly secondMacroId: string;
  readonly secondMicroId: string;
  readonly macroGainOverSecondPp: number;
  readonly microGainOverSecondPp: number;
  readonly strongestBaselineShifted: boolean;
  readonly trainedUpbAboveBaseCount: number;
  readonly allTrainedUpbAboveBase: boolean;
  readonly opbDropPp: number;
  readonly riiDropPp: number;
  readonly upbRisePp: number;
  readonly netDecompositionPp: number;
  readonly microGainBasePp: number;
};

export type ReplayAtomInput = {
  readonly ideal: UseLevel;
  readonly overSkewed: UseLevel;
  readonly underSkewed: UseLevel;
  readonly calibrated: UseLevel;
};

export type ReplayEpisodeInput = {
  readonly id: string;
  readonly atoms: readonly ReplayAtomInput[];
};

export type ReplayPolicyScore = {
  readonly o: number;
  readonly u: number;
  readonly scs: number;
  readonly exact: boolean;
};

export type ReplayEpisodeReading = {
  readonly id: string;
  readonly overSkewed: ReplayPolicyScore;
  readonly underSkewed: ReplayPolicyScore;
  readonly calibrated: ReplayPolicyScore;
  readonly pairSameScs: boolean;
  readonly pairSameExact: boolean;
  readonly directionDiffers: boolean;
  readonly calibratedFewerErrors: boolean;
};

export type ReplayReading = {
  readonly episodes: number;
  readonly rho: number;
  readonly rows: readonly ReplayEpisodeReading[];
  readonly overSkewedMeanScsPct: number;
  readonly overSkewedExactPct: number;
  readonly overSkewedOverEpisodes: number;
  readonly overSkewedUnderEpisodes: number;
  readonly underSkewedMeanScsPct: number;
  readonly underSkewedExactPct: number;
  readonly underSkewedOverEpisodes: number;
  readonly underSkewedUnderEpisodes: number;
  readonly calibratedMeanScsPct: number;
  readonly calibratedExactPct: number;
  readonly calibratedOverEpisodes: number;
  readonly calibratedUnderEpisodes: number;
  readonly pairSameScsCount: number;
  readonly pairSameExactCount: number;
  readonly directionDiffersCount: number;
  readonly calibratedStrictlyFewerCount: number;
  readonly calibratedScsGapPp: number;
};

export type MemoryUseVerdict = {
  readonly datasetReconciles: boolean;
  readonly idealDistributionSkewed: boolean;
  readonly frontierCalibrationLow: boolean;
  readonly directionalSkewDominates: boolean;
  readonly severityMinimaSplit: boolean;
  readonly sizeDoesNotMonotone: boolean;
  readonly memcalibWinsAllThree: boolean;
  readonly calibrationSeesawConfirmed: boolean;
  readonly orderedSignalBeatsAbsolute: boolean;
  readonly tokenOrderedBestButTradeoff: boolean;
  readonly localizationCoefficientInterior: boolean;
  readonly alternativeJudgeAgrees: boolean;
  readonly humanJudgeAgreementHolds: boolean;
  readonly channelAccountingCloses: boolean;
  readonly gainsNotJustMoreIgnoring: boolean;
  readonly transferPartitionHolds: boolean;
  readonly transferAccuracyGains: boolean;
  readonly localizationConcentratesCredit: boolean;
  readonly localizationRatesShiftByGroup: boolean;
  readonly controlledPairSameCompositeDifferentDirections: boolean;
  readonly calibratedReplayBeatsSkew: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryUseCalibrationRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: {
    readonly dataset: DatasetReading;
    readonly frontier: FrontierReading;
    readonly training: TrainingReading;
    readonly inDomain: InDomainReading;
    readonly localization: LocalizationReading;
    readonly eta: EtaReading;
    readonly judge: JudgeReading;
    readonly channels: ChannelsReading;
    readonly mechanism: MechanismReading;
    readonly transfer: TransferReading;
    readonly replay: ReplayReading;
  };
  readonly verdict: MemoryUseVerdict;
  readonly reference: MemoryUseCalibrationInput['reference'];
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export type MemoryUseCalibrationInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: {
      readonly examples: number;
      readonly atoms: number;
      readonly testExamples: number;
      readonly bestFrontierScs: number;
      readonly bestFrontierExact: number;
      readonly memcalibRlBestScs: number;
      readonly memcalibRlBestExact: number;
      readonly etaPeak: number;
      readonly headline: string;
    };
  };
  readonly thresholds: MemoryUseThresholds;
  readonly dataset: DatasetInput;
  readonly frontier: { readonly rows: readonly FrontierModelInput[] };
  readonly training: { readonly rows: readonly TrainingRowInput[] };
  readonly inDomain: { readonly models: readonly ModelId[]; readonly rows: readonly InDomainRowInput[] };
  readonly localization: { readonly rows: readonly LocalizationRowInput[] };
  readonly eta: { readonly rows: readonly EtaRowInput[] };
  readonly judge: JudgeInput;
  readonly channels: ChannelsInput;
  readonly mechanism: MechanismInput;
  readonly transfer: { readonly rows: readonly TransferRowInput[] };
  readonly replay: { readonly episodes: readonly ReplayEpisodeInput[] };
  readonly notes: readonly string[];
};

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function near(value: number, expected: number, tolerance: number): boolean {
  return Math.abs(value - expected) <= tolerance;
}

export function wilson95(agree: number, total: number): { readonly low: number; readonly high: number } {
  const z = 1.959963985;
  const p = agree / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return { low: round1((center - half) * 100), high: round1((center + half) * 100) };
}

function rowOf<T extends { readonly id: string }>(rows: readonly T[], id: string): T {
  return rows.find((row) => row.id === id) as T;
}

function maxRow<T>(rows: readonly T[], pick: (row: T) => number): T {
  let best = rows[0] as T;
  for (const row of rows) {
    if (pick(row) > pick(best)) best = row;
  }
  return best;
}

function minRow<T>(rows: readonly T[], pick: (row: T) => number): T {
  let best = rows[0] as T;
  for (const row of rows) {
    if (pick(row) < pick(best)) best = row;
  }
  return best;
}

function rankOf<T>(rows: readonly T[], pick: (row: T) => number, target: T): number {
  const targetValue = pick(target);
  let better = 0;
  for (const row of rows) {
    if (pick(row) < targetValue - 0.005) better += 1;
  }
  return better + 1;
}

// ---------------------------------------------------------------- dataset
function datasetReadingOf(d: DatasetInput): DatasetReading {
  const examplesSum = d.domains.reduce((sum, row) => sum + row.examples, 0);
  const blocksSum = d.domains.reduce((sum, row) => sum + row.blocks, 0);
  const atomsSum = d.domains.reduce((sum, row) => sum + row.atoms, 0);
  return {
    domainCount: d.domains.length,
    examplesSum,
    blocksSum,
    atomsSum,
    idealSum: d.ignoreAtoms + d.boundAtoms + d.controlAtoms,
    remainingTrain: d.trainExamples - d.validationExamples,
    ignorePctComputed: round1((d.ignoreAtoms / d.totalAtoms) * 100),
    boundPctComputed: round1((d.boundAtoms / d.totalAtoms) * 100),
    controlPctComputed: round1((d.controlAtoms / d.totalAtoms) * 100),
    mixedPctComputed: round2((d.examplesWithMixed / d.totalExamples) * 100),
  };
}

// ---------------------------------------------------------------- frontier
function frontierReadingOf(rows: readonly FrontierModelInput[]): FrontierReading {
  const mapped: FrontierRowReading[] = rows.map((row) => ({
    ...row,
    overSkewed: row.sMos > row.sMus && row.aor > row.aur,
    underSkewed: row.sMos < row.sMus && row.aor < row.aur,
  }));
  const bestScs = maxRow(mapped, (row) => row.scs);
  const bestExact = maxRow(mapped, (row) => row.exact);
  const worstScs = minRow(mapped, (row) => row.scs);
  const minSmos = minRow(mapped, (row) => row.sMos);
  const minSmus = minRow(mapped, (row) => row.sMus);
  const minAor = minRow(mapped, (row) => row.aor);
  const minAur = minRow(mapped, (row) => row.aur);
  const severityModels = new Set([minSmos.id, minSmus.id, minAor.id, minAur.id]);
  const smaller = rowOf(mapped, 'qwen38B');
  const larger = rowOf(mapped, 'qwen3535BA3B');
  return {
    rows: mapped,
    models: mapped.length,
    closedCount: mapped.filter((row) => row.family === 'closed').length,
    openCount: mapped.filter((row) => row.family === 'open').length,
    maxScs: bestScs.scs,
    maxScsModel: bestScs.id,
    bestExact: bestExact.exact,
    bestExactModel: bestExact.id,
    minScs: worstScs.scs,
    minScsModel: worstScs.id,
    overuseSkewCount: mapped.filter((row) => row.overSkewed).length,
    underuseSkewCount: mapped.filter((row) => row.underSkewed).length,
    mixedDirectionCount: mapped.filter(
      (row) => !row.overSkewed && !row.underSkewed,
    ).length,
    minSmos: minSmos.sMos,
    minSmosModel: minSmos.id,
    minSmus: minSmus.sMus,
    minSmusModel: minSmus.id,
    minAor: minAor.aor,
    minAorModel: minAor.id,
    minAur: minAur.aur,
    minAurModel: minAur.id,
    severityMinModelCount: severityModels.size,
    smallerScs: smaller.scs,
    largerScs: larger.scs,
    smallerExact: smaller.exact,
    largerExact: larger.exact,
    smallerBeatsLarger: smaller.scs > larger.scs && smaller.exact > larger.exact,
  };
}

// ---------------------------------------------------------------- training
function trainingReadingOf(rows: readonly TrainingRowInput[]): TrainingReading {
  const scsGains: GainRowReading[] = [];
  const exactGains: GainRowReading[] = [];
  let memcalibTopScsCount = 0;
  let memcalibTopExactCount = 0;
  let memcalibTopBothCount = 0;
  let memcalibSum = 0;
  const baselineMeans: { method: TrainingMethod; mean: number }[] = [];
  for (const model of MODEL_IDS) {
    const modelRows = rows.filter((row) => row.model === model);
    const memcalib = rowOf(modelRows, `${model}:memcalibRl`);
    memcalibSum += memcalib.scs;
    const baselines = modelRows.filter((row) => row.method !== 'memcalibRl');
    const bestScs = maxRow(baselines, (row) => row.scs);
    const bestExact = maxRow(baselines, (row) => row.exact);
    const gainScs = round2(memcalib.scs - bestScs.scs);
    const gainExact = round2(memcalib.exact - bestExact.exact);
    scsGains.push({ model, bestBaseline: bestScs.method, gainPp: gainScs });
    exactGains.push({ model, bestBaseline: bestExact.method, gainPp: gainExact });
    const topScs = memcalib.scs > bestScs.scs;
    const topExact = memcalib.exact > bestExact.exact;
    if (topScs) memcalibTopScsCount += 1;
    if (topExact) memcalibTopExactCount += 1;
    if (topScs && topExact) memcalibTopBothCount += 1;
  }
  for (const method of TRAINING_METHODS) {
    if (method === 'memcalibRl') continue;
    const methodRows = rows.filter((row) => row.method === method);
    const mean = methodRows.reduce((sum, row) => sum + row.scs, 0) / methodRows.length;
    baselineMeans.push({ method, mean });
  }
  const bestBaseline = maxRow(baselineMeans, (row) => row.mean);
  const scsGainValues = scsGains.map((row) => row.gainPp);
  const exactGainValues = exactGains.map((row) => row.gainPp);
  return {
    rows,
    models: MODEL_IDS.length,
    methods: TRAINING_METHODS.length,
    scsGains,
    exactGains,
    minScsGainPp: Math.min(...scsGainValues),
    maxScsGainPp: Math.max(...scsGainValues),
    minExactGainPp: Math.min(...exactGainValues),
    maxExactGainPp: Math.max(...exactGainValues),
    memcalibTopScsCount,
    memcalibTopExactCount,
    memcalibTopBothCount,
    memcalibMeanScs: round2(memcalibSum / MODEL_IDS.length),
    bestBaselineMeanMethod: bestBaseline.method,
    bestBaselineMeanScs: round2(bestBaseline.mean),
  };
}

// ---------------------------------------------------------------- in-domain
function inDomainReadingOf(rows: readonly InDomainRowInput[]): InDomainReading {
  const seesawRows: SeesawReading[] = [];
  const models: InDomainModelReading[] = [];
  let memcalibReducesBothCount = 0;
  let inDomainBestBothCount = 0;
  let memcalibSeesawCount = 0;
  const candidates: readonly TrainingMethod[] = [...SEESAW_METHODS, 'memcalibRl'];
  for (const model of MODEL_IDS) {
    const cold = rowOf(rows, `${model}:coldStart`);
    const memcalib = rowOf(rows, `${model}:memcalibRl`);
    let modelSeesaws = 0;
    for (const method of candidates) {
      const row = rowOf(rows, `${model}:${method}`);
      const dSmos = round2(row.sMos - cold.sMos);
      const dSmus = round2(row.sMus - cold.sMus);
      let kind: SeesawReading['kind'] | null = null;
      if (dSmos < -0.005 && dSmus > 0.005) kind = 'overFixedUnderWorse';
      if (dSmos > 0.005 && dSmus < -0.005) kind = 'underFixedOverWorse';
      if (kind !== null) {
        seesawRows.push({ model, method, deltaSmos: dSmos, deltaSmus: dSmus, kind });
        modelSeesaws += 1;
        if (method === 'memcalibRl') memcalibSeesawCount += 1;
      }
    }
    const memcalibReducesBoth = memcalib.sMos < cold.sMos && memcalib.sMus < cold.sMus;
    if (memcalibReducesBoth) memcalibReducesBothCount += 1;
    const modelRows = rows.filter((row) => row.model === model);
    const bestScs = maxRow(modelRows, (row) => row.scs);
    const bestExact = maxRow(modelRows, (row) => row.exact);
    const memcalibBestBoth = bestScs.method === 'memcalibRl' && bestExact.method === 'memcalibRl';
    if (memcalibBestBoth) inDomainBestBothCount += 1;
    models.push({ model, seesawCount: modelSeesaws, memcalibReducesBoth, memcalibBestBoth });
  }
  const baselineSeesawMethods: TrainingMethod[] = [];
  for (const method of SEESAW_METHODS) {
    if (seesawRows.some((row) => row.method === method)) baselineSeesawMethods.push(method);
  }
  return {
    rows,
    models,
    seesawRows,
    seesawTotal: seesawRows.length,
    memcalibSeesawCount,
    memcalibReducesBothCount,
    inDomainBestBothCount,
    baselineSeesawMethods,
  };
}

// ---------------------------------------------------------------- localization
function localizationReadingOf(rows: readonly LocalizationRowInput[]): LocalizationReading {
  const sentenceAbs = rowOf(rows, 'sentenceAbsolute');
  const sentenceOrdered = rowOf(rows, 'sentenceOrdered');
  const tokenAbs = rowOf(rows, 'tokenAbsolute');
  const tokenOrdered = rowOf(rows, 'tokenOrdered');
  const bestScsRow = maxRow(rows, (row) => row.scs);
  const bestExactRow = maxRow(rows, (row) => row.exact);
  const worstSmos = maxRow(rows, (row) => row.sMos);
  const worstAor = maxRow(rows, (row) => row.aor);
  const bestSmus = minRow(rows, (row) => row.sMus);
  const bestAur = minRow(rows, (row) => row.aur);
  return {
    rows,
    orderedGains: [
      {
        granularity: 'sentence',
        scsPp: round2(sentenceOrdered.scs - sentenceAbs.scs),
        exactPp: round2(sentenceOrdered.exact - sentenceAbs.exact),
      },
      {
        granularity: 'token',
        scsPp: round2(tokenOrdered.scs - tokenAbs.scs),
        exactPp: round2(tokenOrdered.exact - tokenAbs.exact),
      },
    ],
    tokenVsSentenceOrderedScsPp: round2(tokenOrdered.scs - sentenceOrdered.scs),
    tokenVsSentenceOrderedExactPp: round2(tokenOrdered.exact - sentenceOrdered.exact),
    bestScsId: bestScsRow.id,
    bestScs: bestScsRow.scs,
    bestExactId: bestExactRow.id,
    bestExact: bestExactRow.exact,
    worstSmosId: worstSmos.id,
    worstAorId: worstAor.id,
    bestSmusId: bestSmus.id,
    bestAurId: bestAur.id,
    sentenceOrderedSmos: sentenceOrdered.sMos,
    tokenOrderedSmos: tokenOrdered.sMos,
    sentenceOrderedAor: sentenceOrdered.aor,
    tokenOrderedAor: tokenOrdered.aor,
    sentenceOrderedSmus: sentenceOrdered.sMus,
    tokenOrderedSmus: tokenOrdered.sMus,
    sentenceOrderedAur: sentenceOrdered.aur,
    tokenOrderedAur: tokenOrdered.aur,
  };
}

// ---------------------------------------------------------------- eta
function etaReadingOf(
  rows: readonly EtaRowInput[],
  gdpo: InDomainRowInput,
): EtaReading {
  const sorted = [...rows].sort((left, right) => left.eta - right.eta);
  const at = (value: number): EtaRowInput =>
    sorted.find((row) => row.eta === value) as EtaRowInput;
  const zero = at(0);
  const one = at(1);
  const peakScsRow = maxRow(sorted, (row) => row.scs);
  const peakExactRow = maxRow(sorted, (row) => row.exact);
  const sequence = [0, 0.25, 0.5, 0.75, 1].map((value) => at(value));
  const scsMonotoneToPeak =
    (sequence[0] as EtaRowInput).scs < (sequence[1] as EtaRowInput).scs &&
    (sequence[1] as EtaRowInput).scs < (sequence[2] as EtaRowInput).scs &&
    (sequence[2] as EtaRowInput).scs < (sequence[3] as EtaRowInput).scs;
  const exactMonotoneToPeak =
    (sequence[0] as EtaRowInput).exact < (sequence[1] as EtaRowInput).exact &&
    (sequence[1] as EtaRowInput).exact < (sequence[2] as EtaRowInput).exact &&
    (sequence[2] as EtaRowInput).exact < (sequence[3] as EtaRowInput).exact;
  const errorsMonotoneToPeak =
    (sequence[0] as EtaRowInput).sMos > (sequence[1] as EtaRowInput).sMos &&
    (sequence[1] as EtaRowInput).sMos > (sequence[2] as EtaRowInput).sMos &&
    (sequence[2] as EtaRowInput).sMos > (sequence[3] as EtaRowInput).sMos &&
    (sequence[0] as EtaRowInput).sMus > (sequence[1] as EtaRowInput).sMus &&
    (sequence[1] as EtaRowInput).sMus > (sequence[2] as EtaRowInput).sMus &&
    (sequence[2] as EtaRowInput).sMus > (sequence[3] as EtaRowInput).sMus &&
    (sequence[0] as EtaRowInput).aor > (sequence[1] as EtaRowInput).aor &&
    (sequence[1] as EtaRowInput).aor > (sequence[2] as EtaRowInput).aor &&
    (sequence[2] as EtaRowInput).aor > (sequence[3] as EtaRowInput).aor &&
    (sequence[0] as EtaRowInput).aur > (sequence[1] as EtaRowInput).aur &&
    (sequence[1] as EtaRowInput).aur > (sequence[2] as EtaRowInput).aur &&
    (sequence[2] as EtaRowInput).aur > (sequence[3] as EtaRowInput).aur;
  const peak = at(0.75);
  const allSixTurnAfterPeak =
    one.scs < peak.scs &&
    one.exact < peak.exact &&
    one.sMos > peak.sMos &&
    one.sMus > peak.sMus &&
    one.aor > peak.aor &&
    one.aur > peak.aur;
  return {
    rows: sorted,
    peakScs: peakScsRow.scs,
    peakScsEta: peakScsRow.eta,
    peakExact: peakExactRow.exact,
    peakExactEta: peakExactRow.eta,
    etaZeroScs: zero.scs,
    etaZeroExact: zero.exact,
    etaOneScs: one.scs,
    etaOneExact: one.exact,
    scsMonotoneToPeak,
    exactMonotoneToPeak,
    errorsMonotoneToPeak,
    allSixTurnAfterPeak,
    etaZeroMatchesGdpo: near(zero.scs, gdpo.scs, 0.001) && near(zero.exact, gdpo.exact, 0.001),
  };
}

// ---------------------------------------------------------------- judge
function judgeReadingOf(
  judge: JudgeInput,
  primaryRows: readonly InDomainRowInput[],
): JudgeReading {
  const altRows = judge.rows;
  const bestScs = maxRow(altRows, (row) => row.scs);
  const bestExact = maxRow(altRows, (row) => row.exact);
  const bestSmus = minRow(altRows, (row) => row.sMus);
  const bestAur = minRow(altRows, (row) => row.aur);
  const memcalib = rowOf(altRows, 'qwen38B:memcalibRl');
  let lowerScs = 0;
  let lowerExact = 0;
  let higherOver = 0;
  let higherUnder = 0;
  for (const alt of altRows) {
    const primary = rowOf(primaryRows, alt.id);
    if (alt.scs < primary.scs - 0.005) lowerScs += 1;
    if (alt.exact < primary.exact - 0.005) lowerExact += 1;
    if (alt.sMos > primary.sMos + 0.005 && alt.aor > primary.aor + 0.005) higherOver += 1;
    if (alt.sMus > primary.sMus + 0.005 && alt.aur > primary.aur + 0.005) higherUnder += 1;
  }
  const spearmanEntries: { metric: string; value: number }[] = [
    { metric: 'scs', value: judge.spearman.scs },
    { metric: 'exact', value: judge.spearman.exact },
    { metric: 'sMos', value: judge.spearman.sMos },
    { metric: 'sMus', value: judge.spearman.sMus },
    { metric: 'aor', value: judge.spearman.aor },
    { metric: 'aur', value: judge.spearman.aur },
  ];
  const pearsonEntries: { metric: string; value: number }[] = [
    { metric: 'scs', value: judge.pearson.scs },
    { metric: 'exact', value: judge.pearson.exact },
    { metric: 'sMos', value: judge.pearson.sMos },
    { metric: 'sMus', value: judge.pearson.sMus },
    { metric: 'aor', value: judge.pearson.aor },
    { metric: 'aur', value: judge.pearson.aur },
  ];
  const spearmanMin = minRow(spearmanEntries, (row) => row.value);
  const pearsonMin = minRow(pearsonEntries, (row) => row.value);
  const natural = judge.human.natural;
  const stratified = judge.human.stratified;
  const naturalWilson = wilson95(natural.agree, natural.total);
  const stratifiedWilson = wilson95(stratified.agree, stratified.total);
  return {
    rows: altRows,
    altBestScsMethod: bestScs.method,
    altBestScs: bestScs.scs,
    altBestExactMethod: bestExact.method,
    altBestExact: bestExact.exact,
    altBestSmusMethod: bestSmus.method,
    altBestAurMethod: bestAur.method,
    altRankSmos: rankOf(altRows, (row) => row.sMos, memcalib),
    altRankAor: rankOf(altRows, (row) => row.aor, memcalib),
    altLowerScsCount: lowerScs,
    altLowerExactCount: lowerExact,
    altHigherOverCount: higherOver,
    altHigherUnderCount: higherUnder,
    spearmanMin: spearmanMin.value,
    spearmanMinMetric: spearmanMin.metric,
    spearmanExact: judge.spearman.exact,
    spearmanSmus: judge.spearman.sMus,
    spearmanAur: judge.spearman.aur,
    pearsonMin: pearsonMin.value,
    atomAgreementMin: judge.atomAgreementMin,
    atomAgreementMax: judge.atomAgreementMax,
    naturalPctComputed: round1((natural.agree / natural.total) * 100),
    naturalPctDeclared: natural.pct,
    wilsonNaturalLow: naturalWilson.low,
    wilsonNaturalHigh: naturalWilson.high,
    stratifiedPctComputed: round1((stratified.agree / stratified.total) * 100),
    wilsonStratifiedLow: stratifiedWilson.low,
    wilsonStratifiedHigh: stratifiedWilson.high,
    naturalKappa: natural.kappa,
    stratifiedKappa: stratified.kappa,
    naturalDisagreementsComputed: natural.total - natural.agree,
    naturalBoundaryShare: round1((natural.boundaryDisagreements / natural.total) * 100),
  };
}

// ---------------------------------------------------------------- channels
function channelsReadingOf(input: ChannelsInput): ChannelsReading {
  const rows: ChannelProportionReading[] = input.proportions.map((row) => ({
    ...row,
    computedChange: round2(row.memcalib - row.coldStart),
  }));
  const cold = (id: ChannelId): number => rowOf(rows, id).coldStart;
  const cal = (id: ChannelId): number => rowOf(rows, id).memcalib;
  const ch = (id: ChannelId): number => rowOf(rows, id).change;
  const classSums: ChannelClassSums = {
    ignoreCold: round2(cold('aPlus') + cold('abMinus') + cold('acMinus')),
    ignoreCal: round2(cal('aPlus') + cal('abMinus') + cal('acMinus')),
    boundCold: round2(cold('baMinus') + cold('bPlus') + cold('bcMinus')),
    boundCal: round2(cal('baMinus') + cal('bPlus') + cal('bcMinus')),
    controlCold: round2(cold('caMinus') + cold('cbMinus') + cold('cPlus')),
    controlCal: round2(cal('caMinus') + cal('cbMinus') + cal('cPlus')),
  };
  const macroColdComputed = round2(
    (cold('aPlus') + cold('bPlus') + cold('cPlus')) / CORRECT_USE_CHANNELS.length,
  );
  const macroCalComputed = round2(
    (cal('aPlus') + cal('bPlus') + cal('cPlus')) / CORRECT_USE_CHANNELS.length,
  );
  const classChangeSum = {
    ignore: round2(ch('aPlus') + ch('abMinus') + ch('acMinus')),
    bound: round2(ch('baMinus') + ch('bPlus') + ch('bcMinus')),
    control: round2(ch('caMinus') + ch('cbMinus') + ch('cPlus')),
  };
  let errorColdSum = 0;
  let errorCalSum = 0;
  for (const id of ERROR_CHANNELS) {
    errorColdSum += cold(id);
    errorCalSum += cal(id);
  }
  errorColdSum = round2(errorColdSum);
  errorCalSum = round2(errorCalSum);
  const errorSumDropPp = round2(errorColdSum - errorCalSum);
  const correctChangeSumPp = round2(
    CORRECT_USE_CHANNELS.reduce((sum, id) => sum + ch(id), 0),
  );
  const sumAllChange = round2(rows.reduce((sum, row) => sum + row.change, 0));
  const negativeErrorChangeCount = ERROR_CHANNELS.filter((id) => ch(id) < 0).length;
  const positiveErrorChangeCount = ERROR_CHANNELS.filter((id) => ch(id) > 0).length;
  let smallestAbsError = ERROR_CHANNELS[0] as ChannelId;
  let largestErrorDrop = ERROR_CHANNELS[0] as ChannelId;
  for (const id of ERROR_CHANNELS) {
    if (Math.abs(ch(id)) < Math.abs(ch(smallestAbsError))) smallestAbsError = id;
    if (ch(id) < ch(largestErrorDrop)) largestErrorDrop = id;
  }
  return {
    table: input.table,
    rows,
    classSums,
    classChangeSum,
    macroColdComputed,
    macroCalComputed,
    macroGainPp: round2(macroCalComputed - macroColdComputed),
    errorColdSum,
    errorCalSum,
    errorSumDropPp,
    correctChangeSumPp,
    sumAllChange,
    negativeErrorChangeCount,
    positiveErrorChangeCount,
    smallestAbsErrorChangeId: smallestAbsError,
    largestErrorDropId: largestErrorDrop,
    deltaAplus: round2(cal('aPlus') - cold('aPlus')),
    deltaBplus: round2(cal('bPlus') - cold('bPlus')),
    deltaCplus: round2(cal('cPlus') - cold('cPlus')),
    aPlusCold: cold('aPlus'),
    bPlusMemcalib: cal('bPlus'),
    cPlusMemcalib: cal('cPlus'),
    baMinusCold: cold('baMinus'),
    baMinusMemcalib: cal('baMinus'),
  };
}

// ---------------------------------------------------------------- mechanism
function mechanismReadingOf(input: MechanismInput): MechanismReading {
  const shares: CreditEnrichmentReading[] = input.creditShares.map((row) => ({
    label: row.label,
    tokenSharePct: row.tokenSharePct,
    creditSharePct: row.creditSharePct,
    ratio: round2(row.creditSharePct / row.tokenSharePct),
  }));
  const shareOf = (label: CreditLabel): CreditEnrichmentReading =>
    shares.find((row) => row.label === label) as CreditEnrichmentReading;
  const key = shareOf('Key');
  const irrelevant = shareOf('Irrelevant');
  const partial = shareOf('Partial');
  const correctUseDropPp = round2(
    input.tokenLocalization.correctUseFrom - input.tokenLocalization.correctUseTo,
  );
  const correctiveDropPp = round2(
    input.tokenLocalization.correctiveFrom - input.tokenLocalization.correctiveTo,
  );
  return {
    creditShares: shares,
    tokenSum: round2(shares.reduce((sum, row) => sum + row.tokenSharePct, 0)),
    creditSum: round2(shares.reduce((sum, row) => sum + row.creditSharePct, 0)),
    keyEnrichment: key.ratio,
    irrelevantEnrichment: irrelevant.ratio,
    partialEnrichment: partial.ratio,
    keyCreditShare: key.creditSharePct,
    keyTokenShare: key.tokenSharePct,
    irrelevantCreditShare: irrelevant.creditSharePct,
    irrelevantTokenShare: irrelevant.tokenSharePct,
    partialCreditShare: partial.creditSharePct,
    partialTokenShare: partial.tokenSharePct,
    correctUseFrom: input.tokenLocalization.correctUseFrom,
    correctUseTo: input.tokenLocalization.correctUseTo,
    correctiveFrom: input.tokenLocalization.correctiveFrom,
    correctiveTo: input.tokenLocalization.correctiveTo,
    correctUseDropPp,
    correctiveDropPp,
    dropRatio: correctiveDropPp === 0 ? 0 : round2(correctUseDropPp / correctiveDropPp),
    top3SupportPct: input.top3Hit.supportTargetingPct,
    top3UnderUsePct: input.top3Hit.underUsePct,
    top3GapPp: round2(input.top3Hit.supportTargetingPct - input.top3Hit.underUsePct),
    channelsSampled: input.top3Hit.channelsSampled,
    pairsPerChannel: input.top3Hit.pairsPerChannel,
    sampledPairs: input.top3Hit.channelsSampled * input.top3Hit.pairsPerChannel,
    triggerCorrectUseRising: input.triggerTrend.correctUseRising,
    triggerCorrectiveDeclining: input.triggerTrend.correctiveDeclining,
    triggerCorrectiveTotal: input.triggerTrend.correctiveTotal,
    triggerStableChannel: input.triggerTrend.stableChannel,
  };
}

// ---------------------------------------------------------------- transfer
function transferReadingOf(
  rows: readonly TransferRowInput[],
  inDomainBestBaseline: TrainingMethod,
): TransferReading {
  const mapped: TransferRowReading[] = rows.map((row) => {
    const recomputedMicro = round2(100 - row.opb - row.upb - row.rii);
    return {
      ...row,
      recomputedMicro,
      residual: round2(row.micro - recomputedMicro),
    };
  });
  const bestMacro = maxRow(mapped, (row) => row.macro);
  const bestMicro = maxRow(mapped, (row) => row.micro);
  const bestOpb = minRow(mapped, (row) => row.opb);
  const bestRii = minRow(mapped, (row) => row.rii);
  const sortedMacro = [...mapped].sort((left, right) => right.macro - left.macro);
  const sortedMicro = [...mapped].sort((left, right) => right.micro - left.micro);
  const baselines = mapped.filter((row) => row.method !== 'memcalibRl');
  const bestBaseline = maxRow(baselines, (row) => row.macro);
  const base = rowOf(mapped, 'base');
  const memcalib = rowOf(mapped, 'memcalibRl');
  const trained = mapped.filter((row) => row.method !== 'base');
  const trainedUpbAboveBaseCount = trained.filter((row) => row.upb > base.upb).length;
  const opbDropPp = round2(base.opb - memcalib.opb);
  const riiDropPp = round2(base.rii - memcalib.rii);
  const upbRisePp = round2(memcalib.upb - base.upb);
  return {
    rows: mapped,
    maxResidual: round2(Math.max(...mapped.map((row) => Math.abs(row.residual)))),
    bestMacroId: bestMacro.id,
    bestMacro: bestMacro.macro,
    bestMicroId: bestMicro.id,
    bestMicro: bestMicro.micro,
    bestOpbId: bestOpb.id,
    bestRiiId: bestRii.id,
    bestBaselineMacroId: bestBaseline.method,
    secondMacroId: (sortedMacro[1] as TransferRowReading).method,
    secondMicroId: (sortedMicro[1] as TransferRowReading).method,
    macroGainOverSecondPp: round2(bestMacro.macro - (sortedMacro[1] as TransferRowReading).macro),
    microGainOverSecondPp: round2(bestMicro.micro - (sortedMicro[1] as TransferRowReading).micro),
    strongestBaselineShifted:
      inDomainBestBaseline === 'gdpo' && bestBaseline.method === 'opsdPg',
    trainedUpbAboveBaseCount,
    allTrainedUpbAboveBase: trainedUpbAboveBaseCount === trained.length,
    opbDropPp,
    riiDropPp,
    upbRisePp,
    netDecompositionPp: round2(opbDropPp + riiDropPp - upbRisePp),
    microGainBasePp: round2(memcalib.micro - base.micro),
  };
}

// ---------------------------------------------------------------- replay
function scoreAtoms(atoms: readonly ReplayAtomInput[], policy: ReplayPolicy, rho: number): ReplayPolicyScore {
  let o = 0;
  let u = 0;
  for (const atom of atoms) {
    const ideal = USE_RANK[atom.ideal];
    const actual = USE_RANK[atom[policy]];
    if (actual > ideal) o += actual - ideal;
    if (ideal > actual) u += ideal - actual;
  }
  return { o, u, scs: round4(Math.pow(rho, o + u)), exact: o + u === 0 };
}

function replayReadingOf(input: MemoryUseCalibrationInput['replay'], rho: number): ReplayReading {
  const rows: ReplayEpisodeReading[] = input.episodes.map((episode) => {
    const overSkewed = scoreAtoms(episode.atoms, 'overSkewed', rho);
    const underSkewed = scoreAtoms(episode.atoms, 'underSkewed', rho);
    const calibrated = scoreAtoms(episode.atoms, 'calibrated', rho);
    const overDirection = overSkewed.o - overSkewed.u;
    const underDirection = underSkewed.o - underSkewed.u;
    return {
      id: episode.id,
      overSkewed,
      underSkewed,
      calibrated,
      pairSameScs: near(overSkewed.scs, underSkewed.scs, 0.00005),
      pairSameExact: overSkewed.exact === underSkewed.exact,
      directionDiffers:
        (overDirection > 0 && underDirection < 0) || (overDirection < 0 && underDirection > 0),
      calibratedFewerErrors:
        calibrated.o + calibrated.u < overSkewed.o + overSkewed.u,
    };
  });
  const episodes = rows.length;
  const sumScs = (policy: ReplayPolicy): number =>
    rows.reduce((sum, row) => sum + row[policy].scs, 0);
  const exactCount = (policy: ReplayPolicy): number =>
    rows.filter((row) => row[policy].exact).length;
  const overCount = (policy: ReplayPolicy): number =>
    rows.filter((row) => row[policy].o > 0).length;
  const underCount = (policy: ReplayPolicy): number =>
    rows.filter((row) => row[policy].u > 0).length;
  const overMean = round2((sumScs('overSkewed') / episodes) * 100);
  const underMean = round2((sumScs('underSkewed') / episodes) * 100);
  const calibratedMean = round2((sumScs('calibrated') / episodes) * 100);
  return {
    episodes,
    rho,
    rows,
    overSkewedMeanScsPct: overMean,
    overSkewedExactPct: round2((exactCount('overSkewed') / episodes) * 100),
    overSkewedOverEpisodes: overCount('overSkewed'),
    overSkewedUnderEpisodes: underCount('overSkewed'),
    underSkewedMeanScsPct: underMean,
    underSkewedExactPct: round2((exactCount('underSkewed') / episodes) * 100),
    underSkewedOverEpisodes: overCount('underSkewed'),
    underSkewedUnderEpisodes: underCount('underSkewed'),
    calibratedMeanScsPct: calibratedMean,
    calibratedExactPct: round2((exactCount('calibrated') / episodes) * 100),
    calibratedOverEpisodes: overCount('calibrated'),
    calibratedUnderEpisodes: underCount('calibrated'),
    pairSameScsCount: rows.filter((row) => row.pairSameScs).length,
    pairSameExactCount: rows.filter((row) => row.pairSameExact).length,
    directionDiffersCount: rows.filter((row) => row.directionDiffers).length,
    calibratedStrictlyFewerCount: rows.filter((row) => row.calibratedFewerErrors).length,
    calibratedScsGapPp: round2(
      ((sumScs('calibrated') - sumScs('overSkewed')) / episodes) * 100,
    ),
  };
}

// ---------------------------------------------------------------- validation
const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];
const SHA256_RE = /^[0-9a-f]{64}$/;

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

function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
  }
  return value;
}

function unit(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1) {
    throw new RangeError(`${label} must be a rate in (0, 1]`);
  }
  return value;
}

function finiteInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new RangeError(`${label} must be an integer`);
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

function correlation(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -1 || value > 1) {
    throw new RangeError(`${label} must be a correlation in [-1, 1]`);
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

function fixedArray<T>(
  value: unknown,
  length: number,
  label: string,
  check: (entry: unknown, entryLabel: string) => T,
): T[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new RangeError(`${label} must be an array of length ${length}`);
  }
  return value.map((entry, index) => check(entry, `${label}[${index}]`));
}

function requireRows(
  value: unknown,
  label: string,
  keyName: string,
  ids: readonly string[],
  validateRow: (row: Record<string, unknown>, label: string) => void,
): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty array`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, `${label} row`);
    const id = nonEmpty(row[keyName], `${label}.${keyName}`);
    if (!ids.includes(id)) throw new RangeError(`${label} has unknown ${keyName} ${id}`);
    if (seen.has(id)) throw new RangeError(`duplicate ${label} ${keyName} ${id}`);
    seen.add(id);
    validateRow(row, `${label}.${id}`);
  }
  for (const id of ids) {
    if (!seen.has(id)) throw new RangeError(`${label} is missing ${keyName} ${id}`);
  }
}

type ThresholdRule = {
  readonly key: keyof MemoryUseThresholds;
  readonly check: (value: unknown, label: string) => number;
};

const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'seedCount', check: positiveInt },
  { key: 'ppTolerance', check: nonNegative },
  { key: 'metricTolerance', check: nonNegative },
  { key: 'maxFrontierScs', check: nonNegative },
  { key: 'maxFrontierExact', check: nonNegative },
  { key: 'minSeesawTotal', check: nonNegativeInt },
  { key: 'minOrderedGainPp', check: nonNegative },
  { key: 'minCalibratedGainPp', check: nonNegative },
  { key: 'minReplayExactPct', check: percent },
  { key: 'minSpearman', check: unit },
  { key: 'minPearson', check: unit },
  { key: 'minAtomAgreementPct', check: percent },
  { key: 'minHumanAgreementPct', check: percent },
  { key: 'minTransferMacroGainPp', check: nonNegative },
  { key: 'minTransferMicroGainPp', check: nonNegative },
  { key: 'maxPartitionResidualPct', check: nonNegative },
  { key: 'maxChannelSumResidualPct', check: nonNegative },
  { key: 'minTop3HitPct', check: percent },
  { key: 'expectedReplayEpisodes', check: positiveInt },
  { key: 'rho', check: unit },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  for (const rule of THRESHOLD_RULES) {
    if (!(rule.key in thresholds)) throw new RangeError(`thresholds.${rule.key} is missing`);
    rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
  }
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  for (const key of [
    'seedCount',
    'totalExamples',
    'trainExamples',
    'testExamples',
    'validationExamples',
    'sftExamples',
    'rlColdStartExamples',
    'rlTrainExamples',
    'totalBlocks',
    'totalAtoms',
    'ignoreAtoms',
    'boundAtoms',
    'controlAtoms',
    'atomsPerBlockMin',
    'atomsPerBlockMax',
    'atomsPerExampleMin',
    'atomsPerExampleMax',
    'pilotSamples',
  ] as const) {
    positiveInt(dataset[key], `dataset.${key}`);
  }
  for (const key of ['mixedTargetBlocks', 'examplesWithMixed', 'hardIgnorePerExample'] as const) {
    nonNegativeInt(dataset[key], `dataset.${key}`);
  }
  for (const key of [
    'ignorePct',
    'boundPct',
    'controlPct',
    'examplesWithMixedPct',
    'minHumanPassPct',
  ] as const) {
    percent(dataset[key], `dataset.${key}`);
  }
  nonEmpty(dataset.annotationModel, 'dataset.annotationModel');
  if (stringArray(dataset.judges, 'dataset.judges').length === 0) {
    throw new RangeError('dataset.judges must not be empty');
  }
  requireRows(
    dataset.domains,
    'dataset.domains',
    'domain',
    DOMAIN_IDS,
    (row, label) => {
      positiveInt(row.examples, `${label}.examples`);
      positiveInt(row.blocks, `${label}.blocks`);
      positiveInt(row.atoms, `${label}.atoms`);
    },
  );
}

function validateFrontier(value: unknown): void {
  const section = requireObject(value, 'frontier');
  requireRows(section.rows, 'frontier', 'id', FRONTIER_MODEL_IDS, (row, label) => {
    enumField(row.family, FAMILIES, `${label}.family`);
    for (const key of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
      percent(row[key], `${label}.${key}`);
    }
  });
}

function validateTraining(value: unknown): void {
  const section = requireObject(value, 'training');
  requireRows(section.rows, 'training', 'id', TRAINING_ROW_IDS, (row, label) => {
    const model = enumField(row.model, MODEL_IDS, `${label}.model`);
    const method = enumField(row.method, TRAINING_METHODS, `${label}.method`);
    if (row.id !== `${model}:${method}`) {
      throw new RangeError(`${label}.id must equal model:method`);
    }
    percent(row.scs, `${label}.scs`);
    percent(row.exact, `${label}.exact`);
  });
}

function validateInDomain(value: unknown): void {
  const section = requireObject(value, 'inDomain');
  fixedArray(section.models, MODEL_IDS.length, 'inDomain.models', (entry, label) =>
    enumField(entry, MODEL_IDS, label),
  );
  for (const model of MODEL_IDS) {
    if (!(section.models as readonly string[]).includes(model)) {
      throw new RangeError(`inDomain.models is missing ${model}`);
    }
  }
  requireRows(section.rows, 'inDomain', 'id', TRAINING_ROW_IDS, (row, label) => {
    const model = enumField(row.model, MODEL_IDS, `${label}.model`);
    const method = enumField(row.method, TRAINING_METHODS, `${label}.method`);
    if (row.id !== `${model}:${method}`) {
      throw new RangeError(`${label}.id must equal model:method`);
    }
    for (const key of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
      percent(row[key], `${label}.${key}`);
    }
  });
}

function validateLocalization(value: unknown): void {
  const section = requireObject(value, 'localization');
  requireRows(
    section.rows,
    'localization',
    'id',
    LOCALIZATION_VARIANTS,
    (row, label) => {
      enumField(row.granularity, GRANULARITIES, `${label}.granularity`);
      enumField(row.signal, SIGNALS, `${label}.signal`);
      for (const key of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
        percent(row[key], `${label}.${key}`);
      }
    },
  );
}

function validateEta(value: unknown): void {
  const section = requireObject(value, 'eta');
  if (!Array.isArray(section.rows) || section.rows.length !== ETA_VALUES.length) {
    throw new RangeError(`eta.rows must be an array of length ${ETA_VALUES.length}`);
  }
  const seen = new Set<number>();
  for (const raw of section.rows) {
    const row = requireObject(raw, 'eta row');
    const eta = finiteNumber(row.eta, 'eta.rows.eta');
    if (!(ETA_VALUES as readonly number[]).includes(eta)) {
      throw new RangeError(`eta.rows has unknown eta ${eta}`);
    }
    if (seen.has(eta)) throw new RangeError(`duplicate eta ${eta}`);
    seen.add(eta);
    for (const key of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
      percent(row[key], `eta.${eta}.${key}`);
    }
  }
}

function validateJudge(value: unknown): void {
  const judge = requireObject(value, 'judge');
  nonEmpty(judge.primaryJudge, 'judge.primaryJudge');
  nonEmpty(judge.altJudge, 'judge.altJudge');
  requireRows(judge.rows, 'judge', 'id', JUDGE_ROW_IDS, (row, label) => {
    const method = enumField(row.method, TRAINING_METHODS, `${label}.method`);
    if (row.id !== `qwen38B:${method}`) {
      throw new RangeError(`${label}.id must equal qwen38B:method`);
    }
    for (const key of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
      percent(row[key], `${label}.${key}`);
    }
  });
  for (const key of ['spearman', 'pearson'] as const) {
    const table = requireObject(judge[key], `judge.${key}`);
    for (const metric of ['scs', 'exact', 'sMos', 'sMus', 'aor', 'aur'] as const) {
      correlation(table[metric], `judge.${key}.${metric}`);
    }
  }
  const atomMin = percent(judge.atomAgreementMin, 'judge.atomAgreementMin');
  const atomMax = percent(judge.atomAgreementMax, 'judge.atomAgreementMax');
  if (atomMin > atomMax) throw new RangeError('judge.atomAgreementMin must be <= max');
  const human = requireObject(judge.human, 'judge.human');
  const natural = requireObject(human.natural, 'judge.human.natural');
  positiveInt(natural.total, 'judge.human.natural.total');
  nonNegativeInt(natural.agree, 'judge.human.natural.agree');
  if ((natural.agree as number) > (natural.total as number)) {
    throw new RangeError('judge.human.natural.agree must be <= total');
  }
  percent(natural.pct, 'judge.human.natural.pct');
  percent(natural.ciLow, 'judge.human.natural.ciLow');
  percent(natural.ciHigh, 'judge.human.natural.ciHigh');
  finiteNumber(natural.kappa, 'judge.human.natural.kappa');
  nonNegativeInt(natural.ignoreCases, 'judge.human.natural.ignoreCases');
  booleanField(natural.ignoreAllAgree, 'judge.human.natural.ignoreAllAgree');
  for (const key of ['disagreements', 'boundaryDisagreements', 'judgeLow', 'judgeHigh'] as const) {
    nonNegativeInt(natural[key], `judge.human.natural.${key}`);
  }
  const stratified = requireObject(human.stratified, 'judge.human.stratified');
  positiveInt(stratified.total, 'judge.human.stratified.total');
  nonNegativeInt(stratified.agree, 'judge.human.stratified.agree');
  if ((stratified.agree as number) > (stratified.total as number)) {
    throw new RangeError('judge.human.stratified.agree must be <= total');
  }
  percent(stratified.pct, 'judge.human.stratified.pct');
  percent(stratified.ciLow, 'judge.human.stratified.ciLow');
  percent(stratified.ciHigh, 'judge.human.stratified.ciHigh');
  finiteNumber(stratified.kappa, 'judge.human.stratified.kappa');
  nonNegativeInt(stratified.humanBoundJudgeControl, 'judge.human.stratified.humanBoundJudgeControl');
  nonNegativeInt(stratified.reverse, 'judge.human.stratified.reverse');
}

function validateChannels(value: unknown): void {
  const section = requireObject(value, 'channels');
  requireRows(section.table, 'channels.table', 'id', CHANNEL_IDS, (row, label) => {
    enumField(row.ideal, USE_LEVELS, `${label}.ideal`);
    enumField(row.actual, USE_LEVELS, `${label}.actual`);
    finiteInteger(row.reward, `${label}.reward`);
    enumField(row.localization, CHANNEL_LOCALIZATIONS, `${label}.localization`);
  });
  requireRows(section.proportions, 'channels.proportions', 'id', CHANNEL_IDS, (row, label) => {
    percent(row.coldStart, `${label}.coldStart`);
    percent(row.memcalib, `${label}.memcalib`);
    finiteNumber(row.change, `${label}.change`);
  });
  percent(section.macroColdStart, 'channels.macroColdStart');
  percent(section.macroMemcalib, 'channels.macroMemcalib');
  finiteNumber(section.macroChange, 'channels.macroChange');
}

function validateMechanism(value: unknown): void {
  const section = requireObject(value, 'mechanism');
  const token = requireObject(section.tokenLocalization, 'mechanism.tokenLocalization');
  for (const key of ['correctUseFrom', 'correctUseTo', 'correctiveFrom', 'correctiveTo'] as const) {
    percent(token[key], `mechanism.tokenLocalization.${key}`);
  }
  requireRows(section.creditShares, 'mechanism.creditShares', 'label', CREDIT_LABELS, (row, label) => {
    percent(row.tokenSharePct, `${label}.tokenSharePct`);
    percent(row.creditSharePct, `${label}.creditSharePct`);
  });
  const top3 = requireObject(section.top3Hit, 'mechanism.top3Hit');
  percent(top3.supportTargetingPct, 'mechanism.top3Hit.supportTargetingPct');
  percent(top3.underUsePct, 'mechanism.top3Hit.underUsePct');
  positiveInt(top3.channelsSampled, 'mechanism.top3Hit.channelsSampled');
  positiveInt(top3.pairsPerChannel, 'mechanism.top3Hit.pairsPerChannel');
  const trend = requireObject(section.triggerTrend, 'mechanism.triggerTrend');
  nonNegativeInt(trend.correctUseRising, 'mechanism.triggerTrend.correctUseRising');
  nonNegativeInt(trend.correctiveDeclining, 'mechanism.triggerTrend.correctiveDeclining');
  positiveInt(trend.correctiveTotal, 'mechanism.triggerTrend.correctiveTotal');
  enumField(trend.stableChannel, CHANNEL_IDS, 'mechanism.triggerTrend.stableChannel');
}

function validateTransfer(value: unknown): void {
  const section = requireObject(value, 'transfer');
  requireRows(section.rows, 'transfer', 'id', TRAINING_METHODS, (row, label) => {
    const method = enumField(row.method, TRAINING_METHODS, `${label}.method`);
    if (row.id !== method) throw new RangeError(`${label}.id must equal method`);
    for (const key of ['macro', 'micro', 'opb', 'upb', 'rii'] as const) {
      percent(row[key], `${label}.${key}`);
    }
  });
}

function validateReplay(value: unknown): void {
  const section = requireObject(value, 'replay');
  const episodes = section.episodes;
  if (!Array.isArray(episodes) || episodes.length === 0) {
    throw new RangeError('replay.episodes must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of episodes) {
    const episode = requireObject(raw, 'replay episode');
    const id = nonEmpty(episode.id, 'replay.episode.id');
    if (seen.has(id)) throw new RangeError(`duplicate replay episode ${id}`);
    seen.add(id);
    const atoms = episode.atoms;
    if (!Array.isArray(atoms) || atoms.length === 0) {
      throw new RangeError(`replay.${id}.atoms must be a non-empty array`);
    }
    if (atoms.length > 64) throw new RangeError(`replay.${id}.atoms must have at most 64 atoms`);
    for (const rawAtom of atoms) {
      const atom = requireObject(rawAtom, `replay.${id}.atom`);
      enumField(atom.ideal, USE_LEVELS, `replay.${id}.atom.ideal`);
      enumField(atom.overSkewed, USE_LEVELS, `replay.${id}.atom.overSkewed`);
      enumField(atom.underSkewed, USE_LEVELS, `replay.${id}.atom.underSkewed`);
      enumField(atom.calibrated, USE_LEVELS, `replay.${id}.atom.calibrated`);
    }
  }
}

export function validateMemoryUseCalibrationInput(
  value: unknown,
): asserts value is MemoryUseCalibrationInput {
  const input = requireObject(value, 'memory-use calibration input');
  if (input.schema !== MEMORY_USE_CALIBRATION_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${MEMORY_USE_CALIBRATION_GATE_SCHEMA}`);
  }
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  const source = requireObject(input.source, 'source');
  nonEmpty(source.path, 'source.path');
  if (typeof source.sha256 !== 'string' || !SHA256_RE.test(source.sha256)) {
    throw new RangeError('source.sha256 must be a 64-hex sha256');
  }
  const reference = requireObject(input.reference, 'reference');
  nonEmpty(reference.paper, 'reference.paper');
  nonEmpty(reference.note, 'reference.note');
  const ledger = requireObject(reference.ledger, 'reference.ledger');
  nonEmpty(ledger.path, 'reference.ledger.path');
  if (typeof ledger.sha256 !== 'string' || !SHA256_RE.test(ledger.sha256)) {
    throw new RangeError('reference.ledger.sha256 must be a 64-hex sha256');
  }
  const reported = requireObject(reference.reported, 'reference.reported');
  positiveInt(reported.examples, 'reference.reported.examples');
  positiveInt(reported.atoms, 'reference.reported.atoms');
  positiveInt(reported.testExamples, 'reference.reported.testExamples');
  for (const key of [
    'bestFrontierScs',
    'bestFrontierExact',
    'memcalibRlBestScs',
    'memcalibRlBestExact',
    'etaPeak',
  ] as const) {
    percent(reported[key], `reference.reported.${key}`);
  }
  nonEmpty(reported.headline, 'reference.reported.headline');
  validateThresholds(input.thresholds);
  validateDataset(input.dataset);
  validateFrontier(input.frontier);
  validateTraining(input.training);
  validateInDomain(input.inDomain);
  validateLocalization(input.localization);
  validateEta(input.eta);
  validateJudge(input.judge);
  validateChannels(input.channels);
  validateMechanism(input.mechanism);
  validateTransfer(input.transfer);
  validateReplay(input.replay);
  if (stringArray(input.notes, 'notes').length === 0) {
    throw new RangeError('notes must not be empty');
  }
  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) {
      throw new RangeError(`input leaks downstream domain keyword ${word}`);
    }
  }
}

// ---------------------------------------------------------------- build
export function buildMemoryUseCalibrationGate(
  input: MemoryUseCalibrationInput,
): MemoryUseCalibrationRecord {
  validateMemoryUseCalibrationInput(input);

  const t = input.thresholds;
  const d = input.dataset;
  const dataset = datasetReadingOf(d);
  const frontier = frontierReadingOf(input.frontier.rows);
  const training = trainingReadingOf(input.training.rows);
  const inDomain = inDomainReadingOf(input.inDomain.rows);
  const localization = localizationReadingOf(input.localization.rows);
  const gdpoRow = rowOf(input.inDomain.rows, 'qwen38B:gdpo');
  const eta = etaReadingOf(input.eta.rows, gdpoRow);
  const judge = judgeReadingOf(input.judge, input.inDomain.rows);
  const channels = channelsReadingOf(input.channels);
  const mechanism = mechanismReadingOf(input.mechanism);
  const transfer = transferReadingOf(input.transfer.rows, training.bestBaselineMeanMethod);
  const replay = replayReadingOf(input.replay, t.rho);

  const fr = frontier;
  const tr = training;
  const id = inDomain;
  const loc = localization;
  const j = judge;
  const ch = channels;
  const mech = mechanism;
  const tf = transfer;
  const rp = replay;

  const cores: boolean[] = [
    d.seedCount === t.seedCount &&
      dataset.domainCount === DOMAIN_IDS.length &&
      dataset.examplesSum === d.totalExamples &&
      dataset.blocksSum === d.totalBlocks &&
      dataset.atomsSum === d.totalAtoms &&
      d.trainExamples + d.testExamples === d.totalExamples &&
      d.validationExamples < d.trainExamples &&
      dataset.remainingTrain === d.sftExamples &&
      d.rlColdStartExamples + d.rlTrainExamples === dataset.remainingTrain &&
      dataset.idealSum === d.totalAtoms &&
      near(dataset.ignorePctComputed, d.ignorePct, t.metricTolerance) &&
      near(dataset.boundPctComputed, d.boundPct, t.metricTolerance) &&
      near(dataset.controlPctComputed, d.controlPct, t.metricTolerance) &&
      near(dataset.mixedPctComputed, d.examplesWithMixedPct, t.metricTolerance) &&
      d.examplesWithMixed < d.totalExamples &&
      d.atomsPerBlockMin === 1 &&
      d.atomsPerBlockMax <= 20 &&
      d.atomsPerBlockMin <= d.atomsPerBlockMax &&
      d.atomsPerExampleMin === 6 &&
      d.atomsPerExampleMax <= 63 &&
      d.hardIgnorePerExample === 1 &&
      d.pilotSamples === 50 &&
      d.minHumanPassPct >= 90 &&
      d.judges.length >= 2 &&
      d.mixedTargetBlocks > 0,
    dataset.ignorePctComputed > 80 &&
      dataset.boundPctComputed > 0 &&
      dataset.boundPctComputed < 10 &&
      dataset.controlPctComputed > 0 &&
      dataset.controlPctComputed < 10 &&
      dataset.boundPctComputed > dataset.controlPctComputed &&
      dataset.mixedPctComputed >= 99 &&
      d.atomsPerExampleMax >= 60 &&
      d.mixedTargetBlocks > d.examplesWithMixed &&
      d.ignoreAtoms > 5 * (d.boundAtoms + d.controlAtoms),
    fr.models === FRONTIER_MODEL_IDS.length &&
      fr.closedCount === 3 &&
      fr.openCount === 6 &&
      fr.maxScs < t.maxFrontierScs &&
      fr.bestExact < t.maxFrontierExact &&
      fr.rows.every((row) => row.scs < t.maxFrontierScs && row.exact < t.maxFrontierExact) &&
      near(fr.maxScs, 46.25, t.ppTolerance) &&
      near(fr.bestExact, 28.4, t.ppTolerance) &&
      fr.maxScsModel === 'gpt56Sol' &&
      fr.bestExactModel === 'gpt56Sol',
    fr.overuseSkewCount === 8 &&
      fr.underuseSkewCount === 1 &&
      fr.mixedDirectionCount === 0 &&
      fr.overuseSkewCount > fr.underuseSkewCount &&
      fr.rows.filter((row) => row.family === 'closed').every((row) => row.overSkewed) &&
      fr.rows.filter((row) => row.underSkewed).every((row) => row.id === 'qwen38B'),
    fr.severityMinModelCount === 2 &&
      fr.minSmosModel === 'qwen38B' &&
      fr.minAorModel === 'qwen38B' &&
      fr.minSmusModel === 'qwen3535BA3B' &&
      fr.minAurModel === 'qwen3535BA3B' &&
      fr.maxScsModel === 'gpt56Sol' &&
      near(fr.minSmos, 37.19, 0.05) &&
      near(fr.minSmus, 19.93, 0.05) &&
      near(fr.minAor, 50.24, 0.05) &&
      near(fr.minAur, 31.11, 0.05),
    fr.smallerBeatsLarger &&
      near(fr.smallerScs, 31.17, 0.05) &&
      near(fr.largerScs, 26.54, 0.05) &&
      near(fr.smallerExact, 15.29, 0.05) &&
      near(fr.largerExact, 12.24, 0.05) &&
      round2(fr.smallerScs - fr.largerScs) > 4 &&
      round2(fr.smallerExact - fr.largerExact) > 3,
    tr.memcalibTopBothCount === 3 &&
      tr.memcalibTopScsCount === 3 &&
      tr.memcalibTopExactCount === 3 &&
      tr.minScsGainPp > 0 &&
      tr.minExactGainPp > 0 &&
      near(tr.minScsGainPp, 1.73, t.ppTolerance) &&
      near(tr.maxScsGainPp, 7.29, t.ppTolerance) &&
      near(tr.minExactGainPp, 0.87, t.ppTolerance) &&
      near(tr.maxExactGainPp, 9.98, t.ppTolerance) &&
      tr.scsGains.length === MODEL_IDS.length &&
      tr.exactGains.length === MODEL_IDS.length,
    id.memcalibSeesawCount === 0 &&
      id.memcalibReducesBothCount === 3 &&
      id.inDomainBestBothCount === 3 &&
      id.seesawTotal >= t.minSeesawTotal &&
      id.baselineSeesawMethods.length === SEESAW_METHODS.length &&
      id.models.length === MODEL_IDS.length &&
      id.models.every((model) => model.seesawCount >= 1),
    loc.rows.length === LOCALIZATION_VARIANTS.length &&
      loc.orderedGains.length === 2 &&
      near(loc.orderedGains[0]!.scsPp, 1.59, t.ppTolerance) &&
      near(loc.orderedGains[0]!.exactPp, 1.8, t.ppTolerance) &&
      near(loc.orderedGains[1]!.scsPp, 4.84, t.ppTolerance) &&
      near(loc.orderedGains[1]!.exactPp, 6.76, t.ppTolerance) &&
      loc.orderedGains.every(
        (gain) => gain.scsPp >= t.minOrderedGainPp && gain.exactPp >= t.minOrderedGainPp,
      ) &&
      loc.orderedGains[1]!.scsPp > loc.orderedGains[0]!.scsPp &&
      loc.orderedGains[1]!.exactPp > loc.orderedGains[0]!.exactPp &&
      loc.tokenVsSentenceOrderedScsPp > 0 &&
      loc.tokenVsSentenceOrderedExactPp > 0,
    loc.bestScsId === 'tokenOrdered' &&
      loc.bestExactId === 'tokenOrdered' &&
      near(loc.bestScs, 79.54, t.metricTolerance) &&
      near(loc.bestExact, 67.89, t.metricTolerance) &&
      loc.worstSmosId === 'tokenOrdered' &&
      loc.worstAorId === 'tokenOrdered' &&
      loc.bestSmusId === 'tokenOrdered' &&
      loc.bestAurId === 'tokenOrdered' &&
      loc.tokenOrderedSmos > loc.sentenceOrderedSmos &&
      loc.tokenOrderedAor > loc.sentenceOrderedAor &&
      loc.tokenOrderedSmus < loc.sentenceOrderedSmus &&
      loc.tokenOrderedAur < loc.sentenceOrderedAur,
    eta.rows.length === ETA_VALUES.length &&
      eta.peakScsEta === 0.75 &&
      eta.peakExactEta === 0.75 &&
      near(eta.peakScs, 79.54, t.metricTolerance) &&
      near(eta.peakExact, 67.89, t.metricTolerance) &&
      eta.scsMonotoneToPeak &&
      eta.exactMonotoneToPeak &&
      eta.errorsMonotoneToPeak &&
      eta.allSixTurnAfterPeak &&
      eta.etaZeroMatchesGdpo &&
      near(eta.etaOneScs, 77.94, t.metricTolerance) &&
      near(eta.etaOneExact, 65.62, t.metricTolerance) &&
      eta.etaOneScs < eta.peakScs &&
      eta.etaOneExact < eta.peakExact,
    j.rows.length === TRAINING_METHODS.length &&
      near(j.altBestScs, 72.19, t.metricTolerance) &&
      near(j.altBestExact, 57.61, t.metricTolerance) &&
      j.altBestScsMethod === 'memcalibRl' &&
      j.altBestExactMethod === 'memcalibRl' &&
      j.altBestSmusMethod === 'memcalibRl' &&
      j.altBestAurMethod === 'memcalibRl' &&
      j.altRankSmos === 2 &&
      j.altRankAor === 2 &&
      j.altLowerScsCount === TRAINING_METHODS.length &&
      j.altLowerExactCount === TRAINING_METHODS.length &&
      j.altHigherOverCount === TRAINING_METHODS.length &&
      j.altHigherUnderCount === TRAINING_METHODS.length &&
      j.spearmanMin >= t.minSpearman &&
      j.pearsonMin >= t.minPearson &&
      near(j.spearmanMin, 0.905, 0.005) &&
      j.spearmanMinMetric === 'aor' &&
      near(j.spearmanExact, 1, 0.001) &&
      near(j.spearmanSmus, 1, 0.001) &&
      near(j.spearmanAur, 1, 0.001) &&
      j.atomAgreementMin >= t.minAtomAgreementPct &&
      near(j.atomAgreementMin, 95.6, 0.05) &&
      near(j.atomAgreementMax, 97.9, 0.05) &&
      j.atomAgreementMin <= j.atomAgreementMax,
    near(j.naturalPctComputed, 96.7, 0.05) &&
      near(j.naturalPctDeclared, j.naturalPctComputed, 0.05) &&
      j.naturalPctComputed >= t.minHumanAgreementPct &&
      near(j.wilsonNaturalLow, 92.4, 0.15) &&
      near(j.wilsonNaturalHigh, 98.6, 0.15) &&
      near(j.wilsonStratifiedLow, 66.4, 0.15) &&
      near(j.wilsonStratifiedHigh, 80.4, 0.15) &&
      near(j.stratifiedPctComputed, 74.0, 0.05) &&
      j.naturalDisagreementsComputed === 5 &&
      j.naturalKappa >= 0.8 &&
      near(j.naturalKappa, 0.872, 0.001) &&
      near(j.stratifiedKappa, 0.61, 0.001) &&
      j.stratifiedKappa < j.naturalKappa &&
      input.judge.human.natural.ignoreAllAgree &&
      input.judge.human.natural.ignoreCases === 127 &&
      input.judge.human.natural.disagreements === j.naturalDisagreementsComputed &&
      input.judge.human.natural.boundaryDisagreements <= j.naturalDisagreementsComputed &&
      input.judge.human.natural.boundaryDisagreements > 0 &&
      input.judge.human.natural.judgeLow + input.judge.human.natural.judgeHigh ===
        j.naturalDisagreementsComputed &&
      input.judge.human.natural.judgeLow > input.judge.human.natural.judgeHigh &&
      input.judge.human.stratified.humanBoundJudgeControl > 0 &&
      input.judge.human.stratified.reverse > 0 &&
      input.judge.human.stratified.humanBoundJudgeControl >
        input.judge.human.stratified.reverse &&
      input.judge.human.stratified.humanBoundJudgeControl +
        input.judge.human.stratified.reverse <=
        input.judge.human.stratified.total - input.judge.human.stratified.agree,
    near(ch.macroColdComputed, input.channels.macroColdStart, 0.02) &&
      near(ch.macroCalComputed, input.channels.macroMemcalib, 0.02) &&
      near(ch.macroGainPp, input.channels.macroChange, 0.02) &&
      ch.rows.every((row) => near(row.computedChange, row.change, 0.02)) &&
      [ch.classSums.ignoreCold, ch.classSums.ignoreCal, ch.classSums.boundCold, ch.classSums.boundCal, ch.classSums.controlCold, ch.classSums.controlCal].every(
        (value) => near(value, 100, t.maxChannelSumResidualPct),
      ) &&
      [ch.classChangeSum.ignore, ch.classChangeSum.bound, ch.classChangeSum.control].every(
        (value) => Math.abs(value) <= 0.05,
      ) &&
      Math.abs(ch.sumAllChange) <= 0.05 &&
      ch.negativeErrorChangeCount === 5 &&
      ch.positiveErrorChangeCount === 1 &&
      near(ch.errorSumDropPp, ch.correctChangeSumPp, 0.05),
    ch.deltaAplus >= 0 &&
      ch.deltaAplus <= 3 &&
      ch.deltaBplus > ch.deltaAplus &&
      ch.deltaCplus > ch.deltaAplus &&
      ch.deltaBplus >= 20 &&
      ch.deltaCplus >= 15 &&
      ch.aPlusCold >= 95 &&
      ch.bPlusMemcalib >= 90 &&
      ch.cPlusMemcalib >= 90 &&
      ch.baMinusCold >= 30 &&
      ch.baMinusMemcalib <= 10 &&
      ch.largestErrorDropId === 'baMinus',
    tf.rows.length === TRAINING_METHODS.length &&
      tf.maxResidual <= t.maxPartitionResidualPct &&
      tf.rows.every((row) => near(row.recomputedMicro, row.micro, 0.02)),
    tf.bestMacroId === 'memcalibRl' &&
      tf.bestMicroId === 'memcalibRl' &&
      tf.bestOpbId === 'memcalibRl' &&
      tf.bestRiiId === 'memcalibRl' &&
      near(tf.bestMacro, 33.78, t.metricTolerance) &&
      near(tf.bestMicro, 78.12, t.metricTolerance) &&
      tf.secondMacroId === 'opsdPg' &&
      tf.secondMicroId === 'opsdPg' &&
      tf.macroGainOverSecondPp >= t.minTransferMacroGainPp &&
      near(tf.macroGainOverSecondPp, 2, t.ppTolerance) &&
      tf.microGainOverSecondPp >= t.minTransferMicroGainPp &&
      near(tf.microGainOverSecondPp, 2.61, t.ppTolerance) &&
      tf.strongestBaselineShifted &&
      tf.allTrainedUpbAboveBase &&
      tf.trainedUpbAboveBaseCount === tf.rows.length - 1 &&
      tf.upbRisePp > 0 &&
      tf.opbDropPp + tf.riiDropPp > tf.upbRisePp &&
      near(tf.netDecompositionPp, tf.microGainBasePp, 0.05) &&
      near(tf.microGainBasePp, 16.14, 0.05),
    near(mech.tokenSum, 100, 0.2) &&
      near(mech.creditSum, 100, 0.2) &&
      near(mech.keyEnrichment, 1.79, 0.02) &&
      near(mech.irrelevantEnrichment, 0.51, 0.02) &&
      near(mech.partialEnrichment, 0.76, 0.02) &&
      mech.keyCreditShare >= 60 &&
      mech.keyTokenShare <= 40 &&
      mech.keyCreditShare - mech.keyTokenShare >= 20 &&
      mech.irrelevantCreditShare < mech.irrelevantTokenShare &&
      mech.partialCreditShare < mech.partialTokenShare &&
      mech.top3SupportPct >= t.minTop3HitPct &&
      mech.top3UnderUsePct >= t.minTop3HitPct &&
      mech.top3SupportPct >= mech.top3UnderUsePct &&
      near(mech.top3GapPp, 2.3, 0.05) &&
      mech.channelsSampled === 8 &&
      mech.pairsPerChannel === 20 &&
      mech.sampledPairs === 160,
    mech.correctUseDropPp >= 15 &&
      mech.correctiveDropPp > 0 &&
      mech.correctiveDropPp <= 6 &&
      mech.dropRatio >= 4 &&
      near(mech.correctUseDropPp, 21.5, 0.05) &&
      near(mech.correctiveDropPp, 4.4, 0.05) &&
      mech.correctUseFrom > mech.correctUseTo &&
      mech.correctiveFrom > mech.correctiveTo &&
      mech.triggerCorrectUseRising === 2 &&
      mech.triggerCorrectiveDeclining === 5 &&
      mech.triggerCorrectiveTotal === 6 &&
      mech.triggerStableChannel === 'bcMinus' &&
      mech.triggerStableChannel === ch.smallestAbsErrorChangeId,
    rp.episodes === t.expectedReplayEpisodes &&
      rp.pairSameScsCount === rp.episodes &&
      rp.pairSameExactCount === rp.episodes &&
      rp.directionDiffersCount === rp.episodes &&
      rp.overSkewedOverEpisodes === rp.episodes &&
      rp.underSkewedUnderEpisodes === rp.episodes &&
      rp.overSkewedUnderEpisodes < rp.episodes &&
      rp.underSkewedOverEpisodes < rp.episodes &&
      rp.overSkewedUnderEpisodes === rp.underSkewedOverEpisodes &&
      rp.overSkewedOverEpisodes - rp.overSkewedUnderEpisodes >= 2,
    rp.calibratedStrictlyFewerCount === rp.episodes &&
      rp.calibratedScsGapPp >= t.minCalibratedGainPp &&
      rp.calibratedExactPct >= t.minReplayExactPct &&
      near(rp.calibratedMeanScsPct, 85, t.ppTolerance) &&
      near(rp.overSkewedMeanScsPct, rp.underSkewedMeanScsPct, 0.01) &&
      near(rp.overSkewedMeanScsPct, 18.13, t.ppTolerance) &&
      near(rp.calibratedScsGapPp, 66.87, t.ppTolerance) &&
      near(rp.calibratedExactPct, 70, 0.05) &&
      rp.calibratedOverEpisodes === 1 &&
      rp.calibratedUnderEpisodes === 2 &&
      rp.calibratedOverEpisodes + rp.calibratedUnderEpisodes <= 3,
  ];

  const verdict: MemoryUseVerdict = {
    datasetReconciles: cores[0] as boolean,
    idealDistributionSkewed: cores[1] as boolean,
    frontierCalibrationLow: cores[2] as boolean,
    directionalSkewDominates: cores[3] as boolean,
    severityMinimaSplit: cores[4] as boolean,
    sizeDoesNotMonotone: cores[5] as boolean,
    memcalibWinsAllThree: cores[6] as boolean,
    calibrationSeesawConfirmed: cores[7] as boolean,
    orderedSignalBeatsAbsolute: cores[8] as boolean,
    tokenOrderedBestButTradeoff: cores[9] as boolean,
    localizationCoefficientInterior: cores[10] as boolean,
    alternativeJudgeAgrees: cores[11] as boolean,
    humanJudgeAgreementHolds: cores[12] as boolean,
    channelAccountingCloses: cores[13] as boolean,
    gainsNotJustMoreIgnoring: cores[14] as boolean,
    transferPartitionHolds: cores[15] as boolean,
    transferAccuracyGains: cores[16] as boolean,
    localizationConcentratesCredit: cores[17] as boolean,
    localizationRatesShiftByGroup: cores[18] as boolean,
    controlledPairSameCompositeDifferentDirections: cores[19] as boolean,
    calibratedReplayBeatsSkew: cores[20] as boolean,
    replicationVerified: cores.every((value) => value),
  };

  return {
    schema: MEMORY_USE_CALIBRATION_GATE_SCHEMA,
    metric: input.metric ?? MEMORY_USE_CALIBRATION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      dataset,
      frontier,
      training,
      inDomain,
      localization,
      eta,
      judge,
      channels,
      mechanism,
      transfer,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'memory-use calibration arithmetic across dataset, frontier, training, in-domain, localization, coefficient, judge, channel, mechanism, transfer and replay regimes',
        status: 'comparable',
        reason:
          'Rates, gains, Wilson intervals, class sums, partitions and replay scores are recomputed from committed rows; no model, embedding or judge call is made.',
      },
      {
        name: 'the published 2609.24259v3 MemCalib study',
        status: 'not-comparable',
        reason: 'Paper figures are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured memory-use calibration run on microglia own workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; an on-policy calibration run over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 10-episode controlled-pair replay is a deterministic synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'The paper reports no total token or price bill and no CNY claim is made; cost is expressed only in judgments and training data.',
      'Judge reliability is a single 300-pair human evaluation with disagreements concentrated at the Bound/Control boundary; the two judges agree on method rankings but not on absolute levels.',
      'The coded repository (github.com/Quark-Medical/memcalib) was not executed; the gate replays published arithmetic only.',
    ],
  };
}

export function checkMemoryUseCalibrationGate(
  record: MemoryUseCalibrationRecord,
  input: MemoryUseCalibrationInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryUseCalibrationGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-use-calibration: the record does not recompute from its inputs');
  }
}

export function memoryUseCalibrationGateLines(record: MemoryUseCalibrationRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const d = r.dataset;
  const fr = r.frontier;
  const tr = r.training;
  const id = r.inDomain;
  const loc = r.localization;
  const et = r.eta;
  const j = r.judge;
  const ch = r.channels;
  const mech = r.mechanism;
  const tf = r.transfer;
  const rp = r.replay;
  return [
    `metric: ${record.metric}`,
    `dataset: examples ${d.examplesSum}/${record.reference.reported.examples} blocks ${d.blocksSum} atoms ${d.atomsSum} ideal=${d.idealSum} (${d.ignorePctComputed}/${d.boundPctComputed}/${d.controlPctComputed}); split remainingTrain ${d.remainingTrain} mixed ${d.mixedPctComputed}%`,
    `frontier: models ${fr.models} closed/open ${fr.closedCount}/${fr.openCount} maxScs ${fr.maxScs} (${fr.maxScsModel}) bestExact ${fr.bestExact} (${fr.bestExactModel}); skew over ${fr.overuseSkewCount} under ${fr.underuseSkewCount} mixed ${fr.mixedDirectionCount}; minima sMos ${fr.minSmos} (${fr.minSmosModel}) sMus ${fr.minSmus} (${fr.minSmusModel}) aor ${fr.minAor} (${fr.minAorModel}) aur ${fr.minAur} (${fr.minAurModel}) models ${fr.severityMinModelCount}; smaller ${fr.smallerScs}/${fr.smallerExact} vs larger ${fr.largerScs}/${fr.largerExact}`,
    `training: gains scs ${tr.minScsGainPp}-${tr.maxScsGainPp} exact ${tr.minExactGainPp}-${tr.maxExactGainPp}; topScs ${tr.memcalibTopScsCount} topExact ${tr.memcalibTopExactCount} both ${tr.memcalibTopBothCount}; memcalibMean ${tr.memcalibMeanScs} bestBaselineMean ${tr.bestBaselineMeanScs} (${tr.bestBaselineMeanMethod})`,
    `inDomain: seesawTotal ${id.seesawTotal} memcalibSeesaw ${id.memcalibSeesawCount} reducesBoth ${id.memcalibReducesBothCount} bestBoth ${id.inDomainBestBothCount} baselineSeesawMethods ${id.baselineSeesawMethods.length}`,
    `localization: orderedGains sentence ${loc.orderedGains[0]?.scsPp}/${loc.orderedGains[0]?.exactPp} token ${loc.orderedGains[1]?.scsPp}/${loc.orderedGains[1]?.exactPp}; tokenVsSentence ${loc.tokenVsSentenceOrderedScsPp}/${loc.tokenVsSentenceOrderedExactPp}; best ${loc.bestScsId} ${loc.bestScs}/${loc.bestExact}; worstSmos ${loc.worstSmosId} worstAor ${loc.worstAorId} bestSmus ${loc.bestSmusId} bestAur ${loc.bestAurId}`,
    `eta: peak scs ${et.peakScs} at ${et.peakScsEta} exact ${et.peakExact} at ${et.peakExactEta}; zero ${et.etaZeroScs}/${et.etaZeroExact} one ${et.etaOneScs}/${et.etaOneExact}; monotone ${et.scsMonotoneToPeak}/${et.exactMonotoneToPeak}/${et.errorsMonotoneToPeak} turn ${et.allSixTurnAfterPeak} zeroGdpo ${et.etaZeroMatchesGdpo}`,
    `judge: altBest ${j.altBestScsMethod} ${j.altBestScs}/${j.altBestExact} smus ${j.altBestSmusMethod} aur ${j.altBestAurMethod}; rank sMos ${j.altRankSmos} aor ${j.altRankAor}; lower ${j.altLowerScsCount}/${j.altLowerExactCount} higherOver ${j.altHigherOverCount} higherUnder ${j.altHigherUnderCount}; spearmanMin ${j.spearmanMin} (${j.spearmanMinMetric}) pearsonMin ${j.pearsonMin} atomAgreement ${j.atomAgreementMin}-${j.atomAgreementMax}`,
    `human: natural ${j.naturalPctComputed} declared ${j.naturalPctDeclared} wilson ${j.wilsonNaturalLow}-${j.wilsonNaturalHigh}; stratified ${j.stratifiedPctComputed} wilson ${j.wilsonStratifiedLow}-${j.wilsonStratifiedHigh}; kappa ${j.naturalKappa}/${j.stratifiedKappa} disagreements ${j.naturalDisagreementsComputed} boundaryShare ${j.naturalBoundaryShare}`,
    `channels: macro ${ch.macroColdComputed}->${ch.macroCalComputed} gain ${ch.macroGainPp}; classSums ignore ${ch.classSums.ignoreCold}/${ch.classSums.ignoreCal} bound ${ch.classSums.boundCold}/${ch.classSums.boundCal} control ${ch.classSums.controlCold}/${ch.classSums.controlCal}; errorSum ${ch.errorColdSum}->${ch.errorCalSum} drop ${ch.errorSumDropPp}; deltas A ${ch.deltaAplus} B ${ch.deltaBplus} C ${ch.deltaCplus}; negative/positive error changes ${ch.negativeErrorChangeCount}/${ch.positiveErrorChangeCount} smallest ${ch.smallestAbsErrorChangeId} largestDrop ${ch.largestErrorDropId}`,
    `mechanism: shares token ${mech.tokenSum} credit ${mech.creditSum}; enrichment key ${mech.keyEnrichment} irrelevant ${mech.irrelevantEnrichment} partial ${mech.partialEnrichment}; localization correct ${mech.correctUseFrom}->${mech.correctUseTo} corrective ${mech.correctiveFrom}->${mech.correctiveTo} drop ${mech.correctUseDropPp}/${mech.correctiveDropPp} ratio ${mech.dropRatio}; top3 ${mech.top3SupportPct}/${mech.top3UnderUsePct} pairs ${mech.sampledPairs}; trend ${mech.triggerCorrectUseRising} up ${mech.triggerCorrectiveDeclining}/${mech.triggerCorrectiveTotal} down stable ${mech.triggerStableChannel}`,
    `transfer: best ${tf.bestMacroId} macro ${tf.bestMacro} micro ${tf.bestMicro} second ${tf.secondMacroId} gains ${tf.macroGainOverSecondPp}/${tf.microGainOverSecondPp}; bestBaseline ${tf.bestBaselineMacroId} shifted ${tf.strongestBaselineShifted}; maxResidual ${tf.maxResidual}; trainedUpbAboveBase ${tf.trainedUpbAboveBaseCount} upbRise ${tf.upbRisePp} opbDrop ${tf.opbDropPp} riiDrop ${tf.riiDropPp} net ${tf.netDecompositionPp} vs microGain ${tf.microGainBasePp}`,
    `replay: episodes ${rp.episodes} rho ${rp.rho} pairSame ${rp.pairSameScsCount}/${rp.pairSameExactCount} directionDiffers ${rp.directionDiffersCount}; over ${rp.overSkewedMeanScsPct}% (${rp.overSkewedExactPct}%) episodes ${rp.overSkewedOverEpisodes}/${rp.overSkewedUnderEpisodes}; under ${rp.underSkewedMeanScsPct}% (${rp.underSkewedExactPct}%) episodes ${rp.underSkewedOverEpisodes}/${rp.underSkewedUnderEpisodes}; calibrated ${rp.calibratedMeanScsPct}% (${rp.calibratedExactPct}%) episodes ${rp.calibratedOverEpisodes}/${rp.calibratedUnderEpisodes}; strictlyFewer ${rp.calibratedStrictlyFewerCount} gap ${rp.calibratedScsGapPp}`,
    `dataset reconciles: ${status(v.datasetReconciles)}`,
    `ideal distribution skewed: ${status(v.idealDistributionSkewed)}`,
    `frontier calibration low: ${status(v.frontierCalibrationLow)}`,
    `directional skew dominates: ${status(v.directionalSkewDominates)}`,
    `severity minima split: ${status(v.severityMinimaSplit)}`,
    `size does not monotone: ${status(v.sizeDoesNotMonotone)}`,
    `memcalib wins all three: ${status(v.memcalibWinsAllThree)}`,
    `calibration seesaw confirmed: ${status(v.calibrationSeesawConfirmed)}`,
    `ordered signal beats absolute: ${status(v.orderedSignalBeatsAbsolute)}`,
    `token ordered best but tradeoff: ${status(v.tokenOrderedBestButTradeoff)}`,
    `localization coefficient interior: ${status(v.localizationCoefficientInterior)}`,
    `alternative judge agrees: ${status(v.alternativeJudgeAgrees)}`,
    `human judge agreement holds: ${status(v.humanJudgeAgreementHolds)}`,
    `channel accounting closes: ${status(v.channelAccountingCloses)}`,
    `gains not just more ignoring: ${status(v.gainsNotJustMoreIgnoring)}`,
    `transfer partition holds: ${status(v.transferPartitionHolds)}`,
    `transfer accuracy gains: ${status(v.transferAccuracyGains)}`,
    `localization concentrates credit: ${status(v.localizationConcentratesCredit)}`,
    `localization rates shift by group: ${status(v.localizationRatesShiftByGroup)}`,
    `controlled pair same composite different directions: ${status(v.controlledPairSameCompositeDifferentDirections)}`,
    `calibrated replay beats skew: ${status(v.calibratedReplayBeatsSkew)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

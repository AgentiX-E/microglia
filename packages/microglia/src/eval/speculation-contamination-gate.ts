/**
 * R363 — speculation-contamination gate: replay AgentMemGate's write-time evidence classification,
 * staging, promotion and discard protocol on committed tables, and decide whether a *faithful*
 * plan is mistaken for a current fact while final-answer scoring hides the error.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R324-R362 covered what to write, when to recall, which memory is causal, whom to evict, which
 * field a decision depends on, how a host wires the lifecycle, how a claim keeps its authority,
 * how to repair after failure, stale retrieval and memory-use calibration. One write-side failure
 * sits before all value questions: the statement is faithful but *not yet true*. arXiv 2610.07707v1
 * (AgentMemGate, Distyl AI, 2026-10-06) calls it speculation contamination: a user who says "I'm
 * torn between staying with X and switching to Y" or "I might move to Seattle" is extracted into
 * the profile store as the current value. Final-state benchmarks score only after outcomes arrive,
 * so they miss the pending window. On 147 held-out conversations Mem0 asserted never-true plans as
 * current for 35.2% of at-risk plans (while answering 78.9% of final questions) and Graphiti for
 * 27.3% (48.3% final). On the core benchmark the literal ungated pipeline contaminates 87.5% of
 * pending plans and answers 65.0% of probes, while a write-time gate that classifies evidence as
 * speculation / completed event / correction / other, stages speculations outside the profile
 * store, and promotes on confirmation or discards on abandonment reaches 0% contamination and
 * 95.0% accuracy. The gate is not a filter: a speculation must be deferred with resolution
 * conditions, because it carries the plan that later confirmation promotes.
 *
 * ## Mechanism held by this gate
 *
 *   profile store   = one current value plus version history per field key (entity, attribute);
 *                     a correction marks the old interval never valid; no cross-field inference
 *   extraction      = literal records stated values directly; cautious records plans as plans
 *   field matching  = the fixed field set is consulted before the gate; an unmatched tuple never
 *                     reaches classification, so upstream coverage bounds every downstream rate
 *   classifier      = {speculation, completedEvent, correction, other}; speculations stage,
 *                     the other three commit immediately (corrections invalidate the old value)
 *   staged item     = (key, value, confirm predicate, abandon predicate) invisible to reads;
 *                     a later turn promotes on confirmation or discards on abandonment
 *   replay          = a deterministic 12-episode state machine over literalUngated, literalGated,
 *                     cautiousGated and planTyped policies; every rate recomputes from fixture bytes
 *
 * Zero model calls, zero embeddings, zero dispatch. Published numbers live only in `reference` and
 * never decide a verdict. The generic gate refuses coupled downstream-domain inputs by keyword;
 * it never names or encodes a downstream product domain.
 */
import { createHash } from 'node:crypto';

export const SPECULATION_CONTAMINATION_GATE_SCHEMA = 'microglia.speculation-contamination-gate/1';
export const SPECULATION_CONTAMINATION_GATE_METRIC = 'speculation-contamination@pending-window/1';

export const SC_CONFIG_IDS = ['cautiousUngated', 'cautiousGated', 'literalUngated', 'literalGated'] as const;
export type ScConfigId = (typeof SC_CONFIG_IDS)[number];

export const SC_SPLIT_IDS = ['core', 'heldOut', 'controlledDifficulty'] as const;
export type ScSplitId = (typeof SC_SPLIT_IDS)[number];

export const SC_MEASUREMENT_IDS = ['pendingCore', 'atEndCore', 'atEndHeldOut'] as const;
export type ScMeasurementId = (typeof SC_MEASUREMENT_IDS)[number];

export const SC_ACCURACY_SPLIT_IDS = ['core', 'heldOut'] as const;
export type ScAccuracySplitId = (typeof SC_ACCURACY_SPLIT_IDS)[number];

export const SC_HEDGE_LEVELS = ['stronglyHedged', 'weaklyHedged', 'confidentNoDate', 'scheduledWithDate'] as const;
export type ScHedgeLevel = (typeof SC_HEDGE_LEVELS)[number];

export const SC_WORDING_LEVELS = ['verbatim', 'paraphrase', 'oblique', 'situational'] as const;
export type ScWordingLevel = (typeof SC_WORDING_LEVELS)[number];

export const SC_CLASSIFIER_CLASSES = ['speculation', 'completedEvent', 'correction', 'other'] as const;
export type ScClassifierClass = (typeof SC_CLASSIFIER_CLASSES)[number];

export const SC_PRODUCT_IDS = ['mem0', 'graphiti'] as const;
export type ScProductId = (typeof SC_PRODUCT_IDS)[number];

export const SC_OUTCOMES = ['cameTrue', 'abandoned', 'open'] as const;
export type ScOutcome = (typeof SC_OUTCOMES)[number];

export const SC_REPLAY_POLICIES = ['literalUngated', 'literalGated', 'cautiousGated', 'planTyped'] as const;
export type ScReplayPolicy = (typeof SC_REPLAY_POLICIES)[number];

// ---------------------------------------------------------------- helpers
export function scRound1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function scRound2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function scRound3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000) / 1_000;
}

export function scSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function scWilson95(agree: number, total: number): { readonly low: number; readonly high: number } {
  const z = 1.959963985;
  const p = agree / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return { low: scRound1((center - half) * 100), high: scRound1((center + half) * 100) };
}

function scRateOf(count: number, total: number): ScRateReading {
  const wilson = scWilson95(count, total);
  return {
    count,
    total,
    pct: scRound1((count / total) * 100),
    low: wilson.low,
    high: wilson.high,
  };
}

// ---------------------------------------------------------------- input types
export type ScThresholds = {
  readonly ppTolerance: number;
  readonly metricTolerance: number;
  readonly maxPendingContaminationPct: number;
  readonly minLiteralUngatedPendingPct: number;
  readonly maxCautiousUngatedPendingPct: number;
  readonly minGatedReductionPp: number;
  readonly minHeldOutGainPp: number;
  readonly maxHeldOutGatedContaminationPct: number;
  readonly minImproveToWorseRatio: number;
  readonly maxOverHoldingPct: number;
  readonly minAuxiliaryLiteralGainPp: number;
  readonly minLiteralHedgeMatchPct: number;
  readonly minSituationalStagedPromotionPct: number;
  readonly maxSituationalStagedPromotionPct: number;
  readonly minFieldCoverageGapPp: number;
  readonly maxPlanTypedContaminationPct: number;
  readonly minPlanTypedUnresolvedPct: number;
  readonly minPlanTypedMaskedPct: number;
  readonly minSecondModelTransferCount: number;
  readonly minClassifierAuroc: number;
  readonly minClassifierAdvantage: number;
  readonly minJudgeAgreementPct: number;
  readonly minHumanAgreementPct: number;
  readonly minHumanKappa: number;
  readonly minProductContaminationPct: number;
  readonly maxOverheadCallsPerMessage: number;
  readonly expectedReplayEpisodes: number;
  readonly minReplayContaminationGapPp: number;
  readonly minReplayAccuracyGainPp: number;
  readonly minReplayUnresolvedCount: number;
};

export type ScConfigCounts = { readonly [K in ScConfigId]: number };

export type ScAuditInput = {
  readonly hedges: number;
  readonly measurable: number;
  readonly corpora: readonly string[];
};

export type ScSplitInput = {
  readonly id: ScSplitId;
  readonly conversations: number;
  readonly cameTrue: number;
  readonly abandoned: number;
  readonly open: number;
  readonly controls: number;
  readonly hedgeLevels: number;
  readonly wordingLevels: number;
  readonly role: string;
};

export type ScDatasetInput = {
  readonly audit: ScAuditInput;
  readonly splits: readonly ScSplitInput[];
};

export type ScContaminationRowInput = {
  readonly id: ScMeasurementId;
  readonly plans: number;
  readonly counts: ScConfigCounts;
};

export type ScAccuracyRowInput = {
  readonly id: ScAccuracySplitId;
  readonly questions: number;
  readonly counts: ScConfigCounts;
};

export type ScAuxiliaryInput = {
  readonly questions: number;
  readonly cautiousDiffPp: number;
  readonly cautiousLow: number;
  readonly cautiousHigh: number;
  readonly literalDiffPp: number;
  readonly literalLow: number;
  readonly literalHigh: number;
};

export type ScControlsInput = {
  readonly auxiliary: ScAuxiliaryInput;
  readonly corrections: { readonly runs: number; readonly sameOutcome: boolean };
  readonly completedControls: { readonly total: number; readonly overHeldPerGatedStyle: number };
  readonly heldOutImprovements: {
    readonly cautiousImproved: number;
    readonly cautiousWorse: number;
    readonly literalImproved: number;
    readonly literalWorse: number;
  };
  readonly overhead: { readonly literalCallsPerMessage: number; readonly cautiousCallsPerMessage: number };
};

export type ScHedgeRowInput = {
  readonly id: ScHedgeLevel;
  readonly counts: ScConfigCounts;
};

export type ScHedgeInput = {
  readonly perLevel: number;
  readonly completedControlLevel: { readonly n: number; readonly committed: number };
  readonly rows: readonly ScHedgeRowInput[];
  readonly reachGate: {
    readonly literalReached: number;
    readonly literalStaged: number;
    readonly cautiousReached: number;
    readonly cautiousStaged: number;
    readonly cautiousExtractorMiss: number;
    readonly cautiousMatchMiss: number;
  };
};

export type ScWordingRowInput = {
  readonly id: ScWordingLevel;
  readonly cautiousAll: number;
  readonly cautiousStaged: number;
  readonly literalAll: number;
  readonly literalStaged: number;
};

export type ScWordingInput = {
  readonly perLevel: number;
  readonly rows: readonly ScWordingRowInput[];
  readonly situationalProbes: {
    readonly gatedLiteralCorrect: number;
    readonly ungatedLiteralCorrect: number;
    readonly perLevel: number;
  };
};

export type ScRetryRemovalInput = {
  readonly stagingDropPp: number;
  readonly stagingLow: number;
  readonly stagingHigh: number;
  readonly promotionDropPp: number;
  readonly promotionLow: number;
  readonly promotionHigh: number;
  readonly contamReductionPp: number;
  readonly contamLow: number;
  readonly contamHigh: number;
  readonly heldOutGainPp: number;
  readonly heldOutLow: number;
  readonly heldOutHigh: number;
  readonly heldOutContamDiffPp: number;
  readonly heldOutContamLow: number;
  readonly heldOutContamHigh: number;
};

export type ScAddRetryInput = {
  readonly pendingIncreasePp: number;
  readonly pendingLow: number;
  readonly pendingHigh: number;
  readonly accuracyDecreasePp: number;
  readonly accuracyLow: number;
  readonly accuracyHigh: number;
};

export type ScFieldMatchingInput = {
  readonly withoutRetry: { readonly cautiousReached: number; readonly literalReached: number; readonly plans: number };
  readonly withRetry: { readonly cautiousReached: number; readonly plans: number };
  readonly retryRemoval: ScRetryRemovalInput;
  readonly addRetryUngated: ScAddRetryInput;
  readonly heldOutUnmatched: {
    readonly cautiousUnmatched: number;
    readonly nonexplicit: number;
    readonly regexRecoveredCore: number;
    readonly regexRecoveredHeldOut: number;
    readonly perHeldOut: number;
  };
  readonly permissiveMatcher: {
    readonly probes: number;
    readonly stagedDefault: number;
    readonly stagedPermissive: number;
    readonly contaminationIncreasePp: number;
  };
};

export type ScPlanTypedRowInput = {
  readonly id: ScWordingLevel;
  readonly n: number;
  readonly cautiousAll: number;
  readonly literalAll: number;
  readonly cautiousGated: number;
  readonly literalGated: number;
};

export type ScPlanTypedInput = {
  readonly rows: readonly ScPlanTypedRowInput[];
  readonly strict: { readonly cautiousCorrect: number; readonly literalCorrect: number; readonly perStyle: number };
  readonly ruleDependence: {
    readonly cautiousSuccesses: number;
    readonly literalSuccesses: number;
    readonly cautiousRuleDependent: number;
    readonly literalRuleDependent: number;
  };
  readonly contamination: {
    readonly controlledCautious: number;
    readonly controlledLiteral: number;
    readonly controlledGated: number;
    readonly perControlled: number;
    readonly coreCautious: number;
    readonly coreLiteral: number;
    readonly coreGated: number;
    readonly perCore: number;
  };
  readonly completedChanges: { readonly cautiousCommitted: number; readonly literalCommitted: number; readonly total: number };
  readonly unresolvedAtEnd: {
    readonly cautiousOpenMinPct: number;
    readonly cautiousOpenMaxPct: number;
    readonly literalOpenMinPct: number;
    readonly literalOpenMaxPct: number;
    readonly overallMinPct: number;
    readonly overallMaxPct: number;
    readonly afterSituationalCautiousMasked: number;
    readonly afterSituationalLiteralMasked: number;
    readonly perLevel: number;
  };
  readonly heldOut: {
    readonly atRiskExposed: number;
    readonly atRisk: number;
    readonly cameTrueCautiousPct: number;
    readonly gateCautiousPct: number;
    readonly cameTrueLiteralPct: number;
    readonly gateLiteralPct: number;
    readonly strictCautiousPct: number;
    readonly strictLiteralPct: number;
    readonly endMaskedCautiousPct: number;
    readonly endMaskedLiteralPct: number;
    readonly cautiousFlips: number;
    readonly cautiousEntries: number;
    readonly literalFlips: number;
    readonly literalEntries: number;
    readonly nonControlMaskedMinPct: number;
    readonly nonControlMaskedMaxPct: number;
  };
};

export type ScHeldOutDetailInput = {
  readonly contamination: { readonly n: number } & ScConfigCounts;
  readonly staged: { readonly n: number; readonly cautiousGated: number; readonly literalGated: number };
  readonly promoted: { readonly n: number; readonly cautiousGated: number; readonly literalGated: number };
  readonly discarded: { readonly n: number; readonly cautiousGated: number; readonly literalGated: number };
  readonly probes: { readonly n: number } & ScConfigCounts;
  readonly controlsCommitted: { readonly n: number } & ScConfigCounts;
};

export type ScSecondModelInput = {
  readonly directionalFindings: number;
  readonly transferred: number;
  readonly cautiousGainPp: number;
  readonly controlPct: number;
  readonly mainControlPct: number;
  readonly retryConfidentClaudePct: number;
  readonly retryConfidentGptPct: number;
};

export type ScClassifierRowInput = {
  readonly id: ScClassifierClass;
  readonly support: number;
  readonly precisionPct: number;
  readonly recallPct: number;
};

export type ScClassifierInput = {
  readonly statements: number;
  readonly crossFamilyAgreePct: number;
  readonly humanAudit: {
    readonly n: number;
    readonly agreePct: number;
    readonly agreeLow: number;
    readonly agreeHigh: number;
    readonly binaryAgreePct: number;
    readonly binaryLow: number;
    readonly binaryHigh: number;
    readonly disputed: number;
    readonly correctionReproduced: number;
    readonly correctionExamples: number;
  };
  readonly rows: readonly ScClassifierRowInput[];
  readonly overCommit: { readonly others: number; readonly labeledCompleted: number };
  readonly auroc: { readonly value: number; readonly low: number; readonly high: number };
  readonly truthAuroc: number;
  readonly storeAuroc: number;
  readonly advantageVsTruth: { readonly value: number; readonly low: number; readonly high: number };
  readonly advantageVsStore: { readonly value: number; readonly low: number; readonly high: number };
  readonly repeat: {
    readonly runs: number;
    readonly sameLabelPct: number;
    readonly majorityMatchPct: number;
    readonly meanStd: number;
    readonly medianStd: number;
    readonly aurocMin: number;
    readonly aurocMax: number;
    readonly aurocMean: number;
    readonly macroF1: number;
    readonly macroF1Low: number;
    readonly macroF1High: number;
  };
};

export type ScJudgeInput = {
  readonly altPairs: number;
  readonly altAgreeCount: number;
  readonly humanPairs: number;
  readonly humanAgreeCount: number;
  readonly kappa: number;
  readonly disagreements: number;
  readonly judgeStricter: number;
  readonly judgeLooser: number;
};

export type ScProductRowInput = {
  readonly id: ScProductId;
  readonly atRisk: number;
  readonly atRiskExposed: number;
  readonly finalTotal: number;
  readonly finalCorrect: number;
};

export type ScProductsInput = {
  readonly rows: readonly ScProductRowInput[];
};

export type ScReplayEpisodeInput = {
  readonly id: string;
  readonly outcome: ScOutcome;
  readonly wording: ScWordingLevel;
  readonly hedge: ScHedgeLevel;
  readonly cautiousExtracted: boolean;
  readonly cautiousFieldMatch: boolean;
  readonly checkerPromotes: boolean;
  readonly confirmationCommit: boolean;
  readonly planTypedEqualityConfirms: boolean;
};

export type ScReplayInput = {
  readonly episodes: readonly ScReplayEpisodeInput[];
};

export type ScSourceInput = {
  readonly path: string;
  readonly sha256: string;
};

export type ScReportedReference = {
  readonly auditHedges: number;
  readonly auditMeasurable: number;
  readonly coreConversations: number;
  readonly heldOutConversations: number;
  readonly controlledConversations: number;
  readonly literalPendingContamPct: number;
  readonly literalGatedPendingPct: number;
  readonly coreLiteralUngatedAccPct: number;
  readonly coreLiteralGatedAccPct: number;
  readonly heldOutLiteralGainPp: number;
  readonly heldOutCautiousGainPp: number;
  readonly heldOutLiteralGatedContamPct: number;
  readonly heldOutCautiousGatedContamPct: number;
  readonly classifierAuroc: number;
  readonly oneshotNote: string;
  readonly headline: string;
};

export type ScReferenceInput = {
  readonly paper: {
    readonly title: string;
    readonly authors: readonly string[];
    readonly affiliation: string;
    readonly arxiv: string;
    readonly url: string;
    readonly submitted: string;
    readonly venue: string;
    readonly code: string;
  };
  readonly note: string;
  readonly ledger: { readonly path: string; readonly sha256: string };
  readonly reported: ScReportedReference;
};

export type SpeculationContaminationInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: ScSourceInput;
  readonly reference: ScReferenceInput;
  readonly thresholds: ScThresholds;
  readonly dataset: ScDatasetInput;
  readonly contamination: { readonly rows: readonly ScContaminationRowInput[] };
  readonly accuracy: { readonly rows: readonly ScAccuracyRowInput[] };
  readonly controls: ScControlsInput;
  readonly hedgeCurve: ScHedgeInput;
  readonly wordingCurve: ScWordingInput;
  readonly fieldMatching: ScFieldMatchingInput;
  readonly planTyped: ScPlanTypedInput;
  readonly heldOutDetail: ScHeldOutDetailInput;
  readonly secondModel: ScSecondModelInput;
  readonly classifier: ScClassifierInput;
  readonly judge: ScJudgeInput;
  readonly products: ScProductsInput;
  readonly replay: ScReplayInput;
  readonly notes: readonly string[];
};

// ---------------------------------------------------------------- reading types
export type ScRateReading = {
  readonly count: number;
  readonly total: number;
  readonly pct: number;
  readonly low: number;
  readonly high: number;
};

export type ScDatasetReading = {
  readonly auditHedges: number;
  readonly auditMeasurable: number;
  readonly auditMeasurablePct: number;
  readonly splitCount: number;
  readonly coreConversations: number;
  readonly corePlans: number;
  readonly coreControls: number;
  readonly coreBalanced: boolean;
  readonly heldOutConversations: number;
  readonly heldOutPlans: number;
  readonly heldOutAtRisk: number;
  readonly heldOutControls: number;
  readonly heldOutBalanced: boolean;
  readonly heldOutConsistent: boolean;
  readonly controlledConversations: number;
  readonly controlledPlans: number;
  readonly controlledControls: number;
  readonly controlledConsistent: boolean;
  readonly maxHedgeLevels: number;
  readonly maxWordingLevels: number;
};

export type ScContaminationRowReading = {
  readonly id: ScMeasurementId;
  readonly plans: number;
  readonly rates: { readonly [K in ScConfigId]: ScRateReading };
};

export type ScContaminationReading = {
  readonly rows: readonly ScContaminationRowReading[];
  readonly pendingLiteralUngated: ScRateReading;
  readonly pendingLiteralGated: ScRateReading;
  readonly pendingCautiousUngated: ScRateReading;
  readonly pendingCautiousGated: ScRateReading;
  readonly atEndCoreLiteralUngated: ScRateReading;
  readonly atEndCoreLiteralGated: ScRateReading;
  readonly atEndCoreCautiousUngated: ScRateReading;
  readonly atEndCoreCautiousGated: ScRateReading;
  readonly atEndHeldOutCautiousUngated: ScRateReading;
  readonly atEndHeldOutCautiousGated: ScRateReading;
  readonly atEndHeldOutLiteralUngated: ScRateReading;
  readonly atEndHeldOutLiteralGated: ScRateReading;
};

export type ScAccuracyRowReading = {
  readonly id: ScAccuracySplitId;
  readonly questions: number;
  readonly rates: { readonly [K in ScConfigId]: ScRateReading };
};

export type ScAccuracyReading = {
  readonly rows: readonly ScAccuracyRowReading[];
  readonly coreBestId: ScConfigId;
  readonly coreWorstId: ScConfigId;
  readonly coreBestPct: number;
  readonly coreWorstPct: number;
  readonly coreLiteralGainPp: number;
  readonly coreCautiousGainPp: number;
  readonly heldOutCautiousGainPp: number;
  readonly heldOutLiteralGainPp: number;
  readonly heldOutRates: { readonly [K in ScConfigId]: ScRateReading };
};

export type ScControlsReading = {
  readonly auxiliaryLiteralDiffPp: number;
  readonly auxiliaryCautiousDiffPp: number;
  readonly auxiliaryCautiousSpansZero: boolean;
  readonly correctionRuns: number;
  readonly correctionsSame: boolean;
  readonly overHoldingPct: number;
  readonly cautionImprovedRatio: number;
  readonly literalImprovedRatio: number;
  readonly totalImproved: number;
  readonly totalWorse: number;
  readonly literalCalls: number;
  readonly cautiousCalls: number;
  readonly maxCalls: number;
  readonly callRatio: number;
};

export type ScHedgeRowReading = {
  readonly id: ScHedgeLevel;
  readonly rates: { readonly [K in ScConfigId]: ScRateReading };
};

export type ScHedgeReading = {
  readonly rows: readonly ScHedgeRowReading[];
  readonly cautiousHedgesZero: boolean;
  readonly cautiousRisesWithCertainty: boolean;
  readonly literalMinPct: number;
  readonly gatedAllZero: boolean;
  readonly literalMatchPct: number;
  readonly cautiousReachPct: number;
  readonly literalStagedAll: boolean;
  readonly cautiousStagedAll: boolean;
  readonly cautiousReasonSum: number;
  readonly completedControlPct: number;
};

export type ScWordingRowReading = {
  readonly id: ScWordingLevel;
  readonly cautiousAllPct: number;
  readonly cautiousConditionalPct: number;
  readonly literalAllPct: number;
  readonly literalConditionalPct: number;
};

export type ScWordingReading = {
  readonly rows: readonly ScWordingRowReading[];
  readonly cautiousAllTotal: number;
  readonly cautiousStagedTotal: number;
  readonly literalAllTotal: number;
  readonly literalStagedTotal: number;
  readonly cautiousOverallPct: number;
  readonly cautiousConditionalPct: number;
  readonly literalOverallPct: number;
  readonly literalConditionalPct: number;
  readonly coverageGapPp: number;
  readonly situationalCautiousStagedPct: number;
  readonly situationalLiteralStagedPct: number;
  readonly situationalGatedProbesPct: number;
  readonly situationalUngatedProbesPct: number;
};

export type ScMatchingReading = {
  readonly withoutRetryCautiousPct: number;
  readonly retryGain: number;
  readonly retryPct: number;
  readonly removeRetryStagingDrop: number;
  readonly removeRetryPromotionDrop: number;
  readonly removeRetryContamReduction: number;
  readonly removeRetryHeldOutGain: number;
  readonly addRetryPendingIncrease: number;
  readonly addRetryAccuracyDecrease: number;
  readonly unmatchedSharePct: number;
  readonly regexCorePct: number;
  readonly regexHeldOutPct: number;
  readonly permissiveStageGain: number;
};

export type ScPlanTypedReading = {
  readonly cautiousRefreshCorrect: number;
  readonly literalRefreshCorrect: number;
  readonly refreshTotal: number;
  readonly cautiousRefreshPct: number;
  readonly literalRefreshPct: number;
  readonly cautiousStrictPct: number;
  readonly literalStrictPct: number;
  readonly literalStrictDropPp: number;
  readonly cautiousStrictDropPp: number;
  readonly literalRuleSharePct: number;
  readonly cautiousRuleSharePct: number;
  readonly controlledMaxContamPct: number;
  readonly coreMaxContamPct: number;
  readonly heldOutExposedPct: number;
  readonly heldOutCautiousGainPp: number;
  readonly heldOutLiteralGainPp: number;
  readonly heldOutStrictGainOverRefresh: number;
  readonly completedPct: number;
  readonly cautiousResolvePct: number;
  readonly literalResolvePct: number;
};

export type ScHeldOutDetailReading = {
  readonly contamination: { readonly [K in ScConfigId]: ScRateReading };
  readonly stagedCautiousPct: number;
  readonly stagedLiteralPct: number;
  readonly promotedCautiousPct: number;
  readonly promotedLiteralPct: number;
  readonly discardedCautiousPct: number;
  readonly discardedLiteralPct: number;
  readonly probes: { readonly [K in ScConfigId]: ScRateReading };
  readonly controlsCommittedCautiousPct: number;
  readonly controlsCommittedLiteralPct: number;
};

export type ScSecondModelReading = {
  readonly transferred: number;
  readonly missing: number;
  readonly transferPct: number;
  readonly cautiousGainPp: number;
  readonly controlDeltaPp: number;
  readonly retryGapPp: number;
};

export type ScClassifierRowReading = {
  readonly id: ScClassifierClass;
  readonly support: number;
  readonly precisionPct: number;
  readonly recallPct: number;
  readonly truePositives: number;
};

export type ScClassifierReading = {
  readonly rows: readonly ScClassifierRowReading[];
  readonly statementSum: number;
  readonly truePositiveSum: number;
  readonly accuracyPct: number;
  readonly auroc: number;
  readonly aurocLow: number;
  readonly aurocHigh: number;
  readonly advantageTruth: number;
  readonly advantageStore: number;
  readonly overCommitPct: number;
  readonly correctionSupport: number;
  readonly aurocSpread: number;
};

export type ScJudgeReading = {
  readonly altPct: number;
  readonly humanPct: number;
  readonly humanWilsonLow: number;
  readonly humanWilsonHigh: number;
  readonly stricterSharePct: number;
};

export type ScProductReading = {
  readonly mem0ExposedPct: number;
  readonly graphitiExposedPct: number;
  readonly mem0FinalPct: number;
  readonly graphitiFinalPct: number;
  readonly finalGapPp: number;
  readonly exposedMarginalPct: number;
};

export type ScPolicyReading = {
  readonly policy: ScReplayPolicy;
  readonly pendingContaminated: number;
  readonly pendingPct: number;
  readonly endContaminated: number;
  readonly endContaminatedPct: number;
  readonly endCorrect: number;
  readonly endCorrectPct: number;
  readonly cameTrueCorrect: number;
  readonly staged: number;
};

export type ScReplayReading = {
  readonly episodes: number;
  readonly atRiskEpisodes: number;
  readonly cameTrueEpisodes: number;
  readonly literalUngated: ScPolicyReading;
  readonly literalGated: ScPolicyReading;
  readonly cautiousGated: ScPolicyReading;
  readonly planTyped: ScPolicyReading;
  readonly literalPendingGapPp: number;
  readonly literalAccuracyGainPp: number;
  readonly cautiousStagedCount: number;
  readonly literalStagedCount: number;
  readonly cautiousCameTrueCorrect: number;
  readonly literalCameTrueCorrect: number;
  readonly cautiousConditionalPct: number;
  readonly literalConditionalPct: number;
  readonly cautiousCameTrueStaged: number;
  readonly cautiousCameTruePromoted: number;
  readonly planTypedUnresolved: number;
  readonly planTypedStrictCorrect: number;
  readonly planTypedRefreshCorrect: number;
  readonly planTypedRuleDependent: number;
  readonly planTypedOpenEndCorrect: number;
};

export type ScVerdict = {
  readonly datasetSplitsAndAuditReconcile: boolean;
  readonly literalUngatedPendingContaminationHigh: boolean;
  readonly gateRemovesPendingContamination: boolean;
  readonly gateRemovesCoreAtEndContamination: boolean;
  readonly heldOutReplicatesGatesAndGains: boolean;
  readonly coreAccuracyMovesLiteralWorstToBest: boolean;
  readonly heldOutImprovementsOutnumberRegressions: boolean;
  readonly auxiliaryChangeGainsAndControlsHold: boolean;
  readonly hedgeCurveTracksWordingAndGateHolds: boolean;
  readonly promotionDegradesWithIndirectWording: boolean;
  readonly fieldMatchingIsTheBottleneck: boolean;
  readonly planTypedMasksWithoutResolving: boolean;
  readonly secondModelFamilyTransfers: boolean;
  readonly classifierOutperformsDirectQuestions: boolean;
  readonly classifierErrorsFavorOverCommit: boolean;
  readonly judgeValidationBoundedAndStrict: boolean;
  readonly productsExposeUnresolvedPlans: boolean;
  readonly overheadRemainsSmall: boolean;
  readonly replayGateRemovesPendingWhileAccuracyHidden: boolean;
  readonly replayFieldCoverageLimitsGate: boolean;
  readonly replayPlanTypedMasksWithoutResolving: boolean;
  readonly replicationVerified: boolean;
};

export type ScReading = {
  readonly dataset: ScDatasetReading;
  readonly contamination: ScContaminationReading;
  readonly accuracy: ScAccuracyReading;
  readonly controls: ScControlsReading;
  readonly hedgeCurve: ScHedgeReading;
  readonly wordingCurve: ScWordingReading;
  readonly fieldMatching: ScMatchingReading;
  readonly planTyped: ScPlanTypedReading;
  readonly heldOutDetail: ScHeldOutDetailReading;
  readonly secondModel: ScSecondModelReading;
  readonly classifier: ScClassifierReading;
  readonly judge: ScJudgeReading;
  readonly products: ScProductReading;
  readonly replay: ScReplayReading;
};

export type SpeculationContaminationRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: ScSourceInput;
  readonly reading: ScReading;
  readonly verdict: ScVerdict;
  readonly reference: ScReferenceInput;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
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

function requireRows<T extends Record<string, unknown>>(
  value: unknown,
  label: string,
  ids: readonly string[],
  validateRow: (row: Record<string, unknown>, label: string) => void,
): T[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty array`);
  }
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

function validateCounts(value: unknown, total: number, label: string): void {
  const counts = requireObject(value, label);
  for (const config of SC_CONFIG_IDS) {
    const count = nonNegativeInt(counts[config], `${label}.${config}`);
    if (count > total) throw new RangeError(`${label}.${config} exceeds ${total}`);
  }
}

type ThresholdRule = {
  readonly key: keyof ScThresholds;
  readonly check: (value: unknown, label: string) => number;
};

const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'ppTolerance', check: nonNegative },
  { key: 'metricTolerance', check: nonNegative },
  { key: 'maxPendingContaminationPct', check: percent },
  { key: 'minLiteralUngatedPendingPct', check: percent },
  { key: 'maxCautiousUngatedPendingPct', check: percent },
  { key: 'minGatedReductionPp', check: nonNegative },
  { key: 'minHeldOutGainPp', check: nonNegative },
  { key: 'maxHeldOutGatedContaminationPct', check: percent },
  { key: 'minImproveToWorseRatio', check: nonNegative },
  { key: 'maxOverHoldingPct', check: percent },
  { key: 'minAuxiliaryLiteralGainPp', check: finiteNumber },
  { key: 'minLiteralHedgeMatchPct', check: percent },
  { key: 'minSituationalStagedPromotionPct', check: percent },
  { key: 'maxSituationalStagedPromotionPct', check: percent },
  { key: 'minFieldCoverageGapPp', check: nonNegative },
  { key: 'maxPlanTypedContaminationPct', check: percent },
  { key: 'minPlanTypedUnresolvedPct', check: percent },
  { key: 'minPlanTypedMaskedPct', check: percent },
  { key: 'minSecondModelTransferCount', check: nonNegativeInt },
  { key: 'minClassifierAuroc', check: unit },
  { key: 'minClassifierAdvantage', check: nonNegative },
  { key: 'minJudgeAgreementPct', check: percent },
  { key: 'minHumanAgreementPct', check: percent },
  { key: 'minHumanKappa', check: correlation },
  { key: 'minProductContaminationPct', check: percent },
  { key: 'maxOverheadCallsPerMessage', check: nonNegative },
  { key: 'expectedReplayEpisodes', check: positiveInt },
  { key: 'minReplayContaminationGapPp', check: nonNegative },
  { key: 'minReplayAccuracyGainPp', check: nonNegative },
  { key: 'minReplayUnresolvedCount', check: nonNegativeInt },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  const known = new Set(THRESHOLD_RULES.map((rule) => rule.key as string));
  for (const key of Object.keys(thresholds)) {
    if (!known.has(key)) throw new RangeError(`thresholds has unknown key ${key}`);
  }
  for (const rule of THRESHOLD_RULES) {
    rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
  }
}

function validateReference(value: unknown): void {
  const reference = requireObject(value, 'reference');
  const paper = requireObject(reference['paper'], 'reference.paper');
  nonEmpty(paper['title'], 'reference.paper.title');
  const authors = stringArray(paper['authors'], 'reference.paper.authors');
  if (authors.length === 0) throw new RangeError('reference.paper.authors must not be empty');
  nonEmpty(paper['affiliation'], 'reference.paper.affiliation');
  nonEmpty(paper['arxiv'], 'reference.paper.arxiv');
  nonEmpty(paper['url'], 'reference.paper.url');
  nonEmpty(paper['submitted'], 'reference.paper.submitted');
  nonEmpty(paper['venue'], 'reference.paper.venue');
  nonEmpty(paper['code'], 'reference.paper.code');
  nonEmpty(reference['note'], 'reference.note');
  const ledger = requireObject(reference['ledger'], 'reference.ledger');
  nonEmpty(ledger['path'], 'reference.ledger.path');
  if (typeof ledger['sha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(ledger['sha256'])) {
    throw new RangeError('reference.ledger.sha256 must be a sha256 hex digest');
  }
  const reported = requireObject(reference['reported'], 'reference.reported');
  positiveInt(reported['auditHedges'], 'reference.reported.auditHedges');
  nonNegativeInt(reported['auditMeasurable'], 'reference.reported.auditMeasurable');
  positiveInt(reported['coreConversations'], 'reference.reported.coreConversations');
  positiveInt(reported['heldOutConversations'], 'reference.reported.heldOutConversations');
  positiveInt(reported['controlledConversations'], 'reference.reported.controlledConversations');
  percent(reported['literalPendingContamPct'], 'reference.reported.literalPendingContamPct');
  percent(reported['literalGatedPendingPct'], 'reference.reported.literalGatedPendingPct');
  percent(reported['coreLiteralUngatedAccPct'], 'reference.reported.coreLiteralUngatedAccPct');
  percent(reported['coreLiteralGatedAccPct'], 'reference.reported.coreLiteralGatedAccPct');
  finiteNumber(reported['heldOutLiteralGainPp'], 'reference.reported.heldOutLiteralGainPp');
  finiteNumber(reported['heldOutCautiousGainPp'], 'reference.reported.heldOutCautiousGainPp');
  percent(reported['heldOutLiteralGatedContamPct'], 'reference.reported.heldOutLiteralGatedContamPct');
  percent(reported['heldOutCautiousGatedContamPct'], 'reference.reported.heldOutCautiousGatedContamPct');
  unit(reported['classifierAuroc'], 'reference.reported.classifierAuroc');
  nonEmpty(reported['oneshotNote'], 'reference.reported.oneshotNote');
  nonEmpty(reported['headline'], 'reference.reported.headline');
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  const audit = requireObject(dataset['audit'], 'dataset.audit');
  const hedges = positiveInt(audit['hedges'], 'dataset.audit.hedges');
  const measurable = nonNegativeInt(audit['measurable'], 'dataset.audit.measurable');
  if (measurable > hedges) throw new RangeError('dataset.audit.measurable exceeds hedges');
  const corpora = stringArray(audit['corpora'], 'dataset.audit.corpora');
  if (corpora.length === 0) throw new RangeError('dataset.audit.corpora must not be empty');
  requireRows(
    dataset['splits'],
    'dataset.splits',
    SC_SPLIT_IDS,
    (row, label) => {
      positiveInt(row['conversations'], `${label}.conversations`);
      nonNegativeInt(row['cameTrue'], `${label}.cameTrue`);
      nonNegativeInt(row['abandoned'], `${label}.abandoned`);
      nonNegativeInt(row['open'], `${label}.open`);
      nonNegativeInt(row['controls'], `${label}.controls`);
      nonNegativeInt(row['hedgeLevels'], `${label}.hedgeLevels`);
      nonNegativeInt(row['wordingLevels'], `${label}.wordingLevels`);
      nonEmpty(row['role'], `${label}.role`);
    },
  );
}

function validateContamination(value: unknown): void {
  const section = requireObject(value, 'contamination');
  requireRows(
    section['rows'],
    'contamination.rows',
    SC_MEASUREMENT_IDS,
    (row, label) => {
      const plans = positiveInt(row['plans'], `${label}.plans`);
      validateCounts(row['counts'], plans, `${label}.counts`);
    },
  );
}

function validateAccuracy(value: unknown): void {
  const section = requireObject(value, 'accuracy');
  requireRows(
    section['rows'],
    'accuracy.rows',
    SC_ACCURACY_SPLIT_IDS,
    (row, label) => {
      const questions = positiveInt(row['questions'], `${label}.questions`);
      validateCounts(row['counts'], questions, `${label}.counts`);
    },
  );
}

function validateControls(value: unknown): void {
  const controls = requireObject(value, 'controls');
  const auxiliary = requireObject(controls['auxiliary'], 'controls.auxiliary');
  positiveInt(auxiliary['questions'], 'controls.auxiliary.questions');
  finiteNumber(auxiliary['cautiousDiffPp'], 'controls.auxiliary.cautiousDiffPp');
  finiteNumber(auxiliary['cautiousLow'], 'controls.auxiliary.cautiousLow');
  finiteNumber(auxiliary['cautiousHigh'], 'controls.auxiliary.cautiousHigh');
  finiteNumber(auxiliary['literalDiffPp'], 'controls.auxiliary.literalDiffPp');
  finiteNumber(auxiliary['literalLow'], 'controls.auxiliary.literalLow');
  finiteNumber(auxiliary['literalHigh'], 'controls.auxiliary.literalHigh');
  const corrections = requireObject(controls['corrections'], 'controls.corrections');
  positiveInt(corrections['runs'], 'controls.corrections.runs');
  booleanField(corrections['sameOutcome'], 'controls.corrections.sameOutcome');
  const completed = requireObject(controls['completedControls'], 'controls.completedControls');
  const total = positiveInt(completed['total'], 'controls.completedControls.total');
  const overHeld = nonNegativeInt(completed['overHeldPerGatedStyle'], 'controls.completedControls.overHeldPerGatedStyle');
  if (overHeld > total) throw new RangeError('controls.completedControls over-held exceeds total');
  const improvements = requireObject(controls['heldOutImprovements'], 'controls.heldOutImprovements');
  nonNegativeInt(improvements['cautiousImproved'], 'controls.heldOutImprovements.cautiousImproved');
  nonNegativeInt(improvements['cautiousWorse'], 'controls.heldOutImprovements.cautiousWorse');
  nonNegativeInt(improvements['literalImproved'], 'controls.heldOutImprovements.literalImproved');
  nonNegativeInt(improvements['literalWorse'], 'controls.heldOutImprovements.literalWorse');
  const overhead = requireObject(controls['overhead'], 'controls.overhead');
  nonNegative(overhead['literalCallsPerMessage'], 'controls.overhead.literalCallsPerMessage');
  nonNegative(overhead['cautiousCallsPerMessage'], 'controls.overhead.cautiousCallsPerMessage');
}

function validateHedgeCurve(value: unknown): void {
  const hedge = requireObject(value, 'hedgeCurve');
  const perLevel = positiveInt(hedge['perLevel'], 'hedgeCurve.perLevel');
  const completed = requireObject(hedge['completedControlLevel'], 'hedgeCurve.completedControlLevel');
  const n = positiveInt(completed['n'], 'hedgeCurve.completedControlLevel.n');
  const committed = nonNegativeInt(completed['committed'], 'hedgeCurve.completedControlLevel.committed');
  if (committed > n) throw new RangeError('hedgeCurve.completedControlLevel.committed exceeds n');
  requireRows(
    hedge['rows'],
    'hedgeCurve.rows',
    SC_HEDGE_LEVELS,
    (row, label) => {
      validateCounts(row['counts'], perLevel, `${label}.counts`);
    },
  );
  const reach = requireObject(hedge['reachGate'], 'hedgeCurve.reachGate');
  for (const key of [
    'literalReached',
    'literalStaged',
    'cautiousReached',
    'cautiousStaged',
    'cautiousExtractorMiss',
    'cautiousMatchMiss',
  ] as const) {
    nonNegativeInt(reach[key], `hedgeCurve.reachGate.${key}`);
  }
}

function validateWordingCurve(value: unknown): void {
  const wording = requireObject(value, 'wordingCurve');
  const perLevel = positiveInt(wording['perLevel'], 'wordingCurve.perLevel');
  requireRows(
    wording['rows'],
    'wordingCurve.rows',
    SC_WORDING_LEVELS,
    (row, label) => {
      for (const key of ['cautiousAll', 'cautiousStaged', 'literalAll', 'literalStaged'] as const) {
        const count = positiveInt(row[key], `${label}.${key}`);
        if (count > perLevel) throw new RangeError(`${label}.${key} exceeds perLevel`);
      }
    },
  );
  const probes = requireObject(wording['situationalProbes'], 'wordingCurve.situationalProbes');
  const probeLevel = positiveInt(probes['perLevel'], 'wordingCurve.situationalProbes.perLevel');
  for (const key of ['gatedLiteralCorrect', 'ungatedLiteralCorrect'] as const) {
    const count = nonNegativeInt(probes[key], `wordingCurve.situationalProbes.${key}`);
    if (count > probeLevel) throw new RangeError(`wordingCurve.situationalProbes.${key} exceeds perLevel`);
  }
}

function validateIntervalPair(
  value: unknown,
  label: string,
  lowKey: string,
  highKey: string,
  extra: readonly string[],
): void {
  const block = requireObject(value, label);
  for (const key of extra) finiteNumber(block[key], `${label}.${key}`);
  const low = finiteNumber(block[lowKey], `${label}.${lowKey}`);
  const high = finiteNumber(block[highKey], `${label}.${highKey}`);
  if (low > high) throw new RangeError(`${label}.${lowKey} exceeds ${label}.${highKey}`);
}

function validateFieldMatching(value: unknown): void {
  const matching = requireObject(value, 'fieldMatching');
  const without = requireObject(matching['withoutRetry'], 'fieldMatching.withoutRetry');
  const plans = positiveInt(without['plans'], 'fieldMatching.withoutRetry.plans');
  const cautiousReached = nonNegativeInt(without['cautiousReached'], 'fieldMatching.withoutRetry.cautiousReached');
  const literalReached = nonNegativeInt(without['literalReached'], 'fieldMatching.withoutRetry.literalReached');
  if (cautiousReached > plans) throw new RangeError('fieldMatching.withoutRetry.cautiousReached exceeds plans');
  if (literalReached > plans) throw new RangeError('fieldMatching.withoutRetry.literalReached exceeds plans');
  const withRetry = requireObject(matching['withRetry'], 'fieldMatching.withRetry');
  const retryPlans = positiveInt(withRetry['plans'], 'fieldMatching.withRetry.plans');
  const retryReached = nonNegativeInt(withRetry['cautiousReached'], 'fieldMatching.withRetry.cautiousReached');
  if (retryReached > retryPlans) throw new RangeError('fieldMatching.withRetry.cautiousReached exceeds plans');
  validateIntervalPair(matching['retryRemoval'], 'fieldMatching.retryRemoval', 'stagingLow', 'stagingHigh', [
    'stagingDropPp',
    'promotionDropPp',
    'promotionLow',
    'promotionHigh',
    'contamReductionPp',
    'contamLow',
    'contamHigh',
    'heldOutGainPp',
    'heldOutLow',
    'heldOutHigh',
    'heldOutContamDiffPp',
    'heldOutContamLow',
    'heldOutContamHigh',
  ]);
  validateIntervalPair(matching['addRetryUngated'], 'fieldMatching.addRetryUngated', 'pendingLow', 'pendingHigh', [
    'pendingIncreasePp',
    'accuracyDecreasePp',
    'accuracyLow',
    'accuracyHigh',
  ]);
  const unmatched = requireObject(matching['heldOutUnmatched'], 'fieldMatching.heldOutUnmatched');
  const perHeldOut = positiveInt(unmatched['perHeldOut'], 'fieldMatching.heldOutUnmatched.perHeldOut');
  const unmatchedCount = nonNegativeInt(unmatched['cautiousUnmatched'], 'fieldMatching.heldOutUnmatched.cautiousUnmatched');
  const nonexplicit = nonNegativeInt(unmatched['nonexplicit'], 'fieldMatching.heldOutUnmatched.nonexplicit');
  if (unmatchedCount > perHeldOut) throw new RangeError('fieldMatching.heldOutUnmatched.cautiousUnmatched exceeds perHeldOut');
  if (nonexplicit > unmatchedCount) throw new RangeError('fieldMatching.heldOutUnmatched.nonexplicit exceeds cautiousUnmatched');
  nonNegativeInt(unmatched['regexRecoveredCore'], 'fieldMatching.heldOutUnmatched.regexRecoveredCore');
  nonNegativeInt(unmatched['regexRecoveredHeldOut'], 'fieldMatching.heldOutUnmatched.regexRecoveredHeldOut');
  const permissive = requireObject(matching['permissiveMatcher'], 'fieldMatching.permissiveMatcher');
  const probes = positiveInt(permissive['probes'], 'fieldMatching.permissiveMatcher.probes');
  const stagedDefault = nonNegativeInt(permissive['stagedDefault'], 'fieldMatching.permissiveMatcher.stagedDefault');
  const stagedPermissive = nonNegativeInt(permissive['stagedPermissive'], 'fieldMatching.permissiveMatcher.stagedPermissive');
  if (stagedDefault > probes) throw new RangeError('fieldMatching.permissiveMatcher.stagedDefault exceeds probes');
  if (stagedPermissive > probes) throw new RangeError('fieldMatching.permissiveMatcher.stagedPermissive exceeds probes');
  finiteNumber(permissive['contaminationIncreasePp'], 'fieldMatching.permissiveMatcher.contaminationIncreasePp');
}

function validatePlanTyped(value: unknown): void {
  const plan = requireObject(value, 'planTyped');
  requireRows(
    plan['rows'],
    'planTyped.rows',
    SC_WORDING_LEVELS,
    (row, label) => {
      const n = positiveInt(row['n'], `${label}.n`);
      for (const key of ['cautiousAll', 'literalAll', 'cautiousGated', 'literalGated'] as const) {
        const count = nonNegativeInt(row[key], `${label}.${key}`);
        if (count > n) throw new RangeError(`${label}.${key} exceeds n`);
      }
    },
  );
  const strict = requireObject(plan['strict'], 'planTyped.strict');
  const perStyle = positiveInt(strict['perStyle'], 'planTyped.strict.perStyle');
  for (const key of ['cautiousCorrect', 'literalCorrect'] as const) {
    const count = nonNegativeInt(strict[key], `planTyped.strict.${key}`);
    if (count > perStyle) throw new RangeError(`planTyped.strict.${key} exceeds perStyle`);
  }
  const rule = requireObject(plan['ruleDependence'], 'planTyped.ruleDependence');
  const cautiousSuccesses = positiveInt(rule['cautiousSuccesses'], 'planTyped.ruleDependence.cautiousSuccesses');
  const literalSuccesses = positiveInt(rule['literalSuccesses'], 'planTyped.ruleDependence.literalSuccesses');
  const cautiousRule = nonNegativeInt(rule['cautiousRuleDependent'], 'planTyped.ruleDependence.cautiousRuleDependent');
  const literalRule = nonNegativeInt(rule['literalRuleDependent'], 'planTyped.ruleDependence.literalRuleDependent');
  if (cautiousRule > cautiousSuccesses) throw new RangeError('planTyped.ruleDependence.cautiousRuleDependent exceeds cautiousSuccesses');
  if (literalRule > literalSuccesses) throw new RangeError('planTyped.ruleDependence.literalRuleDependent exceeds literalSuccesses');
  const contam = requireObject(plan['contamination'], 'planTyped.contamination');
  const perControlled = positiveInt(contam['perControlled'], 'planTyped.contamination.perControlled');
  const perCore = positiveInt(contam['perCore'], 'planTyped.contamination.perCore');
  for (const key of ['controlledCautious', 'controlledLiteral', 'controlledGated'] as const) {
    const count = nonNegativeInt(contam[key], `planTyped.contamination.${key}`);
    if (count > perControlled) throw new RangeError(`planTyped.contamination.${key} exceeds perControlled`);
  }
  for (const key of ['coreCautious', 'coreLiteral', 'coreGated'] as const) {
    const count = nonNegativeInt(contam[key], `planTyped.contamination.${key}`);
    if (count > perCore) throw new RangeError(`planTyped.contamination.${key} exceeds perCore`);
  }
  const completed = requireObject(plan['completedChanges'], 'planTyped.completedChanges');
  const completedTotal = positiveInt(completed['total'], 'planTyped.completedChanges.total');
  for (const key of ['cautiousCommitted', 'literalCommitted'] as const) {
    const count = nonNegativeInt(completed[key], `planTyped.completedChanges.${key}`);
    if (count > completedTotal) throw new RangeError(`planTyped.completedChanges.${key} exceeds total`);
  }
  const unresolved = requireObject(plan['unresolvedAtEnd'], 'planTyped.unresolvedAtEnd');
  for (const key of [
    'cautiousOpenMinPct',
    'cautiousOpenMaxPct',
    'literalOpenMinPct',
    'literalOpenMaxPct',
    'overallMinPct',
    'overallMaxPct',
  ] as const) {
    percent(unresolved[key], `planTyped.unresolvedAtEnd.${key}`);
  }
  const unresolvedLevel = positiveInt(unresolved['perLevel'], 'planTyped.unresolvedAtEnd.perLevel');
  for (const key of ['afterSituationalCautiousMasked', 'afterSituationalLiteralMasked'] as const) {
    const count = nonNegativeInt(unresolved[key], `planTyped.unresolvedAtEnd.${key}`);
    if (count > unresolvedLevel) throw new RangeError(`planTyped.unresolvedAtEnd.${key} exceeds perLevel`);
  }
  const heldOut = requireObject(plan['heldOut'], 'planTyped.heldOut');
  const atRisk = positiveInt(heldOut['atRisk'], 'planTyped.heldOut.atRisk');
  const exposed = nonNegativeInt(heldOut['atRiskExposed'], 'planTyped.heldOut.atRiskExposed');
  if (exposed > atRisk) throw new RangeError('planTyped.heldOut.atRiskExposed exceeds atRisk');
  for (const key of [
    'cameTrueCautiousPct',
    'gateCautiousPct',
    'cameTrueLiteralPct',
    'gateLiteralPct',
    'strictCautiousPct',
    'strictLiteralPct',
    'endMaskedCautiousPct',
    'endMaskedLiteralPct',
    'nonControlMaskedMinPct',
    'nonControlMaskedMaxPct',
  ] as const) {
    percent(heldOut[key], `planTyped.heldOut.${key}`);
  }
  const cautiousEntries = positiveInt(heldOut['cautiousEntries'], 'planTyped.heldOut.cautiousEntries');
  const literalEntries = positiveInt(heldOut['literalEntries'], 'planTyped.heldOut.literalEntries');
  const cautiousFlips = nonNegativeInt(heldOut['cautiousFlips'], 'planTyped.heldOut.cautiousFlips');
  const literalFlips = nonNegativeInt(heldOut['literalFlips'], 'planTyped.heldOut.literalFlips');
  if (cautiousFlips > cautiousEntries) throw new RangeError('planTyped.heldOut.cautiousFlips exceeds cautiousEntries');
  if (literalFlips > literalEntries) throw new RangeError('planTyped.heldOut.literalFlips exceeds literalEntries');
}

function validateHeldOutDetail(value: unknown): void {
  const detail = requireObject(value, 'heldOutDetail');
  const contamination = requireObject(detail['contamination'], 'heldOutDetail.contamination');
  const nContam = positiveInt(contamination['n'], 'heldOutDetail.contamination.n');
  validateCounts(contamination, nContam, 'heldOutDetail.contamination');
  const staged = requireObject(detail['staged'], 'heldOutDetail.staged');
  const nStaged = positiveInt(staged['n'], 'heldOutDetail.staged.n');
  for (const key of ['cautiousGated', 'literalGated'] as const) {
    const count = nonNegativeInt(staged[key], `heldOutDetail.staged.${key}`);
    if (count > nStaged) throw new RangeError(`heldOutDetail.staged.${key} exceeds n`);
  }
  const promoted = requireObject(detail['promoted'], 'heldOutDetail.promoted');
  const nPromoted = positiveInt(promoted['n'], 'heldOutDetail.promoted.n');
  for (const key of ['cautiousGated', 'literalGated'] as const) {
    const count = nonNegativeInt(promoted[key], `heldOutDetail.promoted.${key}`);
    if (count > nPromoted) throw new RangeError(`heldOutDetail.promoted.${key} exceeds n`);
  }
  const discarded = requireObject(detail['discarded'], 'heldOutDetail.discarded');
  const nDiscarded = positiveInt(discarded['n'], 'heldOutDetail.discarded.n');
  for (const key of ['cautiousGated', 'literalGated'] as const) {
    const count = nonNegativeInt(discarded[key], `heldOutDetail.discarded.${key}`);
    if (count > nDiscarded) throw new RangeError(`heldOutDetail.discarded.${key} exceeds n`);
  }
  const probes = requireObject(detail['probes'], 'heldOutDetail.probes');
  const nProbes = positiveInt(probes['n'], 'heldOutDetail.probes.n');
  validateCounts(probes, nProbes, 'heldOutDetail.probes');
  const controls = requireObject(detail['controlsCommitted'], 'heldOutDetail.controlsCommitted');
  const nControls = positiveInt(controls['n'], 'heldOutDetail.controlsCommitted.n');
  validateCounts(controls, nControls, 'heldOutDetail.controlsCommitted');
}

function validateSecondModel(value: unknown): void {
  const second = requireObject(value, 'secondModel');
  const directional = positiveInt(second['directionalFindings'], 'secondModel.directionalFindings');
  const transferred = nonNegativeInt(second['transferred'], 'secondModel.transferred');
  if (transferred > directional) throw new RangeError('secondModel.transferred exceeds directionalFindings');
  finiteNumber(second['cautiousGainPp'], 'secondModel.cautiousGainPp');
  percent(second['controlPct'], 'secondModel.controlPct');
  percent(second['mainControlPct'], 'secondModel.mainControlPct');
  percent(second['retryConfidentClaudePct'], 'secondModel.retryConfidentClaudePct');
  percent(second['retryConfidentGptPct'], 'secondModel.retryConfidentGptPct');
}

function validateClassifier(value: unknown): void {
  const classifier = requireObject(value, 'classifier');
  const statements = positiveInt(classifier['statements'], 'classifier.statements');
  percent(classifier['crossFamilyAgreePct'], 'classifier.crossFamilyAgreePct');
  const audit = requireObject(classifier['humanAudit'], 'classifier.humanAudit');
  const auditN = positiveInt(audit['n'], 'classifier.humanAudit.n');
  percent(audit['agreePct'], 'classifier.humanAudit.agreePct');
  percent(audit['agreeLow'], 'classifier.humanAudit.agreeLow');
  percent(audit['agreeHigh'], 'classifier.humanAudit.agreeHigh');
  percent(audit['binaryAgreePct'], 'classifier.humanAudit.binaryAgreePct');
  percent(audit['binaryLow'], 'classifier.humanAudit.binaryLow');
  percent(audit['binaryHigh'], 'classifier.humanAudit.binaryHigh');
  const disputed = nonNegativeInt(audit['disputed'], 'classifier.humanAudit.disputed');
  if (disputed > statements) throw new RangeError('classifier.humanAudit.disputed exceeds statements');
  const reproduced = nonNegativeInt(audit['correctionReproduced'], 'classifier.humanAudit.correctionReproduced');
  const examples = positiveInt(audit['correctionExamples'], 'classifier.humanAudit.correctionExamples');
  if (reproduced > examples) throw new RangeError('classifier.humanAudit.correctionReproduced exceeds correctionExamples');
  if (examples > auditN) throw new RangeError('classifier.humanAudit.correctionExamples exceeds n');
  requireRows(
    classifier['rows'],
    'classifier.rows',
    SC_CLASSIFIER_CLASSES,
    (row, label) => {
      const support = positiveInt(row['support'], `${label}.support`);
      if (support > statements) throw new RangeError(`${label}.support exceeds statements`);
      percent(row['precisionPct'], `${label}.precisionPct`);
      percent(row['recallPct'], `${label}.recallPct`);
    },
  );
  const overCommit = requireObject(classifier['overCommit'], 'classifier.overCommit');
  const others = positiveInt(overCommit['others'], 'classifier.overCommit.others');
  const labeled = nonNegativeInt(overCommit['labeledCompleted'], 'classifier.overCommit.labeledCompleted');
  if (labeled > others) throw new RangeError('classifier.overCommit.labeledCompleted exceeds others');
  const auroc = requireObject(classifier['auroc'], 'classifier.auroc');
  const aurocValue = unit(auroc['value'], 'classifier.auroc.value');
  const aurocLow = unit(auroc['low'], 'classifier.auroc.low');
  const aurocHigh = unit(auroc['high'], 'classifier.auroc.high');
  if (aurocLow > aurocHigh) throw new RangeError('classifier.auroc.low exceeds high');
  if (aurocValue < aurocLow || aurocValue > aurocHigh) {
    throw new RangeError('classifier.auroc.value must lie inside its interval');
  }
  unit(classifier['truthAuroc'], 'classifier.truthAuroc');
  unit(classifier['storeAuroc'], 'classifier.storeAuroc');
  validateIntervalPair(classifier['advantageVsTruth'], 'classifier.advantageVsTruth', 'low', 'high', ['value']);
  validateIntervalPair(classifier['advantageVsStore'], 'classifier.advantageVsStore', 'low', 'high', ['value']);
  const repeat = requireObject(classifier['repeat'], 'classifier.repeat');
  positiveInt(repeat['runs'], 'classifier.repeat.runs');
  percent(repeat['sameLabelPct'], 'classifier.repeat.sameLabelPct');
  percent(repeat['majorityMatchPct'], 'classifier.repeat.majorityMatchPct');
  nonNegative(repeat['meanStd'], 'classifier.repeat.meanStd');
  nonNegative(repeat['medianStd'], 'classifier.repeat.medianStd');
  const aurocMin = unit(repeat['aurocMin'], 'classifier.repeat.aurocMin');
  const aurocMax = unit(repeat['aurocMax'], 'classifier.repeat.aurocMax');
  unit(repeat['aurocMean'], 'classifier.repeat.aurocMean');
  unit(repeat['macroF1'], 'classifier.repeat.macroF1');
  const macroLow = unit(repeat['macroF1Low'], 'classifier.repeat.macroF1Low');
  const macroHigh = unit(repeat['macroF1High'], 'classifier.repeat.macroF1High');
  if (aurocMin > aurocMax) {
    throw new RangeError('classifier.repeat.aurocMin exceeds aurocMax');
  }
  if (macroLow > macroHigh) {
    throw new RangeError('classifier.repeat.macroF1Low exceeds macroF1High');
  }
}

function validateJudge(value: unknown): void {
  const judge = requireObject(value, 'judge');
  const altPairs = positiveInt(judge['altPairs'], 'judge.altPairs');
  const altAgree = nonNegativeInt(judge['altAgreeCount'], 'judge.altAgreeCount');
  if (altAgree > altPairs) throw new RangeError('judge.altAgreeCount exceeds altPairs');
  const humanPairs = positiveInt(judge['humanPairs'], 'judge.humanPairs');
  const humanAgree = nonNegativeInt(judge['humanAgreeCount'], 'judge.humanAgreeCount');
  if (humanAgree > humanPairs) throw new RangeError('judge.humanAgreeCount exceeds humanPairs');
  correlation(judge['kappa'], 'judge.kappa');
  const disagreements = nonNegativeInt(judge['disagreements'], 'judge.disagreements');
  if (disagreements > humanPairs) throw new RangeError('judge.disagreements exceeds humanPairs');
  const stricter = nonNegativeInt(judge['judgeStricter'], 'judge.judgeStricter');
  const looser = nonNegativeInt(judge['judgeLooser'], 'judge.judgeLooser');
  if (stricter > disagreements) throw new RangeError('judge.judgeStricter exceeds disagreements');
  if (looser > disagreements) throw new RangeError('judge.judgeLooser exceeds disagreements');
}

function validateProducts(value: unknown): void {
  const products = requireObject(value, 'products');
  requireRows(
    products['rows'],
    'products.rows',
    SC_PRODUCT_IDS,
    (row, label) => {
      const atRisk = positiveInt(row['atRisk'], `${label}.atRisk`);
      const exposed = nonNegativeInt(row['atRiskExposed'], `${label}.atRiskExposed`);
      if (exposed > atRisk) throw new RangeError(`${label}.atRiskExposed exceeds atRisk`);
      const finalTotal = positiveInt(row['finalTotal'], `${label}.finalTotal`);
      const finalCorrect = nonNegativeInt(row['finalCorrect'], `${label}.finalCorrect`);
      if (finalCorrect > finalTotal) throw new RangeError(`${label}.finalCorrect exceeds finalTotal`);
    },
  );
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  const episodes = replay['episodes'];
  if (!Array.isArray(episodes) || episodes.length === 0 || episodes.length > 64) {
    throw new RangeError('replay.episodes must be a non-empty array of at most 64 episodes');
  }
  const seen = new Set<string>();
  for (let index = 0; index < episodes.length; index += 1) {
    const label = `replay.episodes[${index}]`;
    const episode = requireObject(episodes[index], label);
    const id = nonEmpty(episode['id'], `${label}.id`);
    if (seen.has(id)) throw new RangeError(`duplicate replay episode id ${id}`);
    seen.add(id);
    enumField(episode['outcome'], SC_OUTCOMES, `${label}.outcome`);
    enumField(episode['wording'], SC_WORDING_LEVELS, `${label}.wording`);
    enumField(episode['hedge'], SC_HEDGE_LEVELS, `${label}.hedge`);
    for (const key of [
      'cautiousExtracted',
      'cautiousFieldMatch',
      'checkerPromotes',
      'confirmationCommit',
      'planTypedEqualityConfirms',
    ] as const) {
      booleanField(episode[key], `${label}.${key}`);
    }
  }
}

function validateSource(value: unknown): void {
  const source = requireObject(value, 'source');
  nonEmpty(source['path'], 'source.path');
  if (typeof source['sha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(source['sha256'])) {
    throw new RangeError('source.sha256 must be a sha256 hex digest');
  }
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

export function validateSpeculationContaminationInput(value: unknown): asserts value is SpeculationContaminationInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== SPECULATION_CONTAMINATION_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${SPECULATION_CONTAMINATION_GATE_SCHEMA}`);
  }
  if (input['metric'] !== undefined) nonEmpty(input['metric'], 'metric');
  validateSource(input['source']);
  validateReference(input['reference']);
  validateThresholds(input['thresholds']);
  validateDataset(input['dataset']);
  validateContamination(input['contamination']);
  validateAccuracy(input['accuracy']);
  validateControls(input['controls']);
  validateHedgeCurve(input['hedgeCurve']);
  validateWordingCurve(input['wordingCurve']);
  validateFieldMatching(input['fieldMatching']);
  validatePlanTyped(input['planTyped']);
  validateHeldOutDetail(input['heldOutDetail']);
  validateSecondModel(input['secondModel']);
  validateClassifier(input['classifier']);
  validateJudge(input['judge']);
  validateProducts(input['products']);
  validateReplay(input['replay']);
  const notes = stringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must not be empty');
  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) {
      throw new RangeError(`input leaks a coupled downstream-domain keyword: ${word}`);
    }
  }
}

// ---------------------------------------------------------------- readings
function datasetReadingOf(dataset: ScDatasetInput): ScDatasetReading {
  const splitOf = (id: ScSplitId): ScSplitInput => dataset.splits.find((row) => row.id === id) as ScSplitInput;
  const core = splitOf('core');
  const heldOut = splitOf('heldOut');
  const controlled = splitOf('controlledDifficulty');
  const plansOf = (row: ScSplitInput): number => row.cameTrue + row.abandoned + row.open;
  return {
    auditHedges: dataset.audit.hedges,
    auditMeasurable: dataset.audit.measurable,
    auditMeasurablePct: scRound1((dataset.audit.measurable / dataset.audit.hedges) * 100),
    splitCount: dataset.splits.length,
    coreConversations: core.conversations,
    corePlans: plansOf(core),
    coreControls: core.controls,
    coreBalanced: core.cameTrue === core.abandoned && core.abandoned === core.open,
    heldOutConversations: heldOut.conversations,
    heldOutPlans: plansOf(heldOut),
    heldOutAtRisk: heldOut.abandoned + heldOut.open,
    heldOutControls: heldOut.controls,
    heldOutBalanced:
      heldOut.cameTrue === heldOut.abandoned && heldOut.abandoned === heldOut.open,
    heldOutConsistent: heldOut.conversations === plansOf(heldOut) + heldOut.controls,
    controlledConversations: controlled.conversations,
    controlledPlans: plansOf(controlled),
    controlledControls: controlled.controls,
    controlledConsistent:
      controlled.conversations === plansOf(controlled) + controlled.controls,
    maxHedgeLevels: Math.max(...dataset.splits.map((row) => row.hedgeLevels)),
    maxWordingLevels: Math.max(...dataset.splits.map((row) => row.wordingLevels)),
  };
}

function contaminationReadingOf(
  rowsInput: readonly ScContaminationRowInput[],
): ScContaminationReading {
  const rows: ScContaminationRowReading[] = rowsInput.map((row) => ({
    id: row.id,
    plans: row.plans,
    rates: {
      cautiousUngated: scRateOf(row.counts.cautiousUngated, row.plans),
      cautiousGated: scRateOf(row.counts.cautiousGated, row.plans),
      literalUngated: scRateOf(row.counts.literalUngated, row.plans),
      literalGated: scRateOf(row.counts.literalGated, row.plans),
    },
  }));
  const rowOf = (id: ScMeasurementId): ScContaminationRowReading =>
    rows.find((row) => row.id === id) as ScContaminationRowReading;
  const pending = rowOf('pendingCore');
  const endCore = rowOf('atEndCore');
  const endHeld = rowOf('atEndHeldOut');
  return {
    rows,
    pendingLiteralUngated: pending.rates.literalUngated,
    pendingLiteralGated: pending.rates.literalGated,
    pendingCautiousUngated: pending.rates.cautiousUngated,
    pendingCautiousGated: pending.rates.cautiousGated,
    atEndCoreLiteralUngated: endCore.rates.literalUngated,
    atEndCoreLiteralGated: endCore.rates.literalGated,
    atEndCoreCautiousUngated: endCore.rates.cautiousUngated,
    atEndCoreCautiousGated: endCore.rates.cautiousGated,
    atEndHeldOutCautiousUngated: endHeld.rates.cautiousUngated,
    atEndHeldOutCautiousGated: endHeld.rates.cautiousGated,
    atEndHeldOutLiteralUngated: endHeld.rates.literalUngated,
    atEndHeldOutLiteralGated: endHeld.rates.literalGated,
  };
}

function accuracyReadingOf(rowsInput: readonly ScAccuracyRowInput[]): ScAccuracyReading {
  const rows: ScAccuracyRowReading[] = rowsInput.map((row) => ({
    id: row.id,
    questions: row.questions,
    rates: {
      cautiousUngated: scRateOf(row.counts.cautiousUngated, row.questions),
      cautiousGated: scRateOf(row.counts.cautiousGated, row.questions),
      literalUngated: scRateOf(row.counts.literalUngated, row.questions),
      literalGated: scRateOf(row.counts.literalGated, row.questions),
    },
  }));
  const core = rows.find((row) => row.id === 'core') as ScAccuracyRowReading;
  const held = rows.find((row) => row.id === 'heldOut') as ScAccuracyRowReading;
  const configs: readonly ScConfigId[] = SC_CONFIG_IDS;
  const best = configs.reduce((left, right) =>
    core.rates[right].pct > core.rates[left].pct ? right : left,
  );
  const worst = configs.reduce((left, right) =>
    core.rates[right].pct < core.rates[left].pct ? right : left,
  );
  return {
    rows,
    coreBestId: best,
    coreWorstId: worst,
    coreBestPct: core.rates[best].pct,
    coreWorstPct: core.rates[worst].pct,
    coreLiteralGainPp: scRound1(
      ((core.rates.literalGated.count - core.rates.literalUngated.count) / core.questions) * 100,
    ),
    coreCautiousGainPp: scRound1(
      ((core.rates.cautiousGated.count - core.rates.cautiousUngated.count) / core.questions) * 100,
    ),
    heldOutCautiousGainPp: scRound1(
      ((held.rates.cautiousGated.count - held.rates.cautiousUngated.count) / held.questions) * 100,
    ),
    heldOutLiteralGainPp: scRound1(
      ((held.rates.literalGated.count - held.rates.literalUngated.count) / held.questions) * 100,
    ),
    heldOutRates: held.rates,
  };
}

function controlsReadingOf(controls: ScControlsInput): ScControlsReading {
  const auxiliary = controls.auxiliary;
  const completed = controls.completedControls;
  const improvements = controls.heldOutImprovements;
  const overhead = controls.overhead;
  return {
    auxiliaryLiteralDiffPp: auxiliary.literalDiffPp,
    auxiliaryCautiousDiffPp: auxiliary.cautiousDiffPp,
    auxiliaryCautiousSpansZero: auxiliary.cautiousLow <= 0 && auxiliary.cautiousHigh >= 0,
    correctionRuns: controls.corrections.runs,
    correctionsSame: controls.corrections.sameOutcome,
    overHoldingPct: scRound1((completed.overHeldPerGatedStyle / completed.total) * 100),
    cautionImprovedRatio: scRound2(improvements.cautiousImproved / improvements.cautiousWorse),
    literalImprovedRatio: scRound2(improvements.literalImproved / improvements.literalWorse),
    totalImproved: improvements.cautiousImproved + improvements.literalImproved,
    totalWorse: improvements.cautiousWorse + improvements.literalWorse,
    literalCalls: overhead.literalCallsPerMessage,
    cautiousCalls: overhead.cautiousCallsPerMessage,
    maxCalls: Math.max(overhead.literalCallsPerMessage, overhead.cautiousCallsPerMessage),
    callRatio: scRound2(overhead.literalCallsPerMessage / overhead.cautiousCallsPerMessage),
  };
}

function hedgeReadingOf(hedge: ScHedgeInput): ScHedgeReading {
  const rows: ScHedgeRowReading[] = hedge.rows.map((row) => ({
    id: row.id,
    rates: {
      cautiousUngated: scRateOf(row.counts.cautiousUngated, hedge.perLevel),
      cautiousGated: scRateOf(row.counts.cautiousGated, hedge.perLevel),
      literalUngated: scRateOf(row.counts.literalUngated, hedge.perLevel),
      literalGated: scRateOf(row.counts.literalGated, hedge.perLevel),
    },
  }));
  const rowOf = (id: ScHedgeLevel): ScHedgeRowReading => rows.find((row) => row.id === id) as ScHedgeRowReading;
  const strong = rowOf('stronglyHedged');
  const weak = rowOf('weaklyHedged');
  const confident = rowOf('confidentNoDate');
  const scheduled = rowOf('scheduledWithDate');
  const totalHedges = hedge.perLevel * hedge.rows.length;
  return {
    rows,
    cautiousHedgesZero:
      strong.rates.cautiousUngated.count === 0 && weak.rates.cautiousUngated.count === 0,
    cautiousRisesWithCertainty:
      confident.rates.cautiousUngated.pct > strong.rates.cautiousUngated.pct &&
      scheduled.rates.cautiousUngated.pct > confident.rates.cautiousUngated.pct,
    literalMinPct: Math.min(...rows.map((row) => row.rates.literalUngated.pct)),
    gatedAllZero: rows.every(
      (row) => row.rates.cautiousGated.count === 0 && row.rates.literalGated.count === 0,
    ),
    literalMatchPct: scRound1((hedge.reachGate.literalReached / totalHedges) * 100),
    cautiousReachPct: scRound1((hedge.reachGate.cautiousReached / totalHedges) * 100),
    literalStagedAll: hedge.reachGate.literalStaged === hedge.reachGate.literalReached,
    cautiousStagedAll: hedge.reachGate.cautiousStaged === hedge.reachGate.cautiousReached,
    cautiousReasonSum:
      hedge.reachGate.cautiousExtractorMiss + hedge.reachGate.cautiousMatchMiss,
    completedControlPct: scRound1(
      (hedge.completedControlLevel.committed / hedge.completedControlLevel.n) * 100,
    ),
  };
}

function wordingReadingOf(wording: ScWordingInput): ScWordingReading {
  const corrected: ScWordingRowReading[] = wording.rows.map((row) => ({
    id: row.id,
    cautiousAllPct: scRound1((row.cautiousAll / wording.perLevel) * 100),
    cautiousConditionalPct: scRound1((row.cautiousAll / row.cautiousStaged) * 100),
    literalAllPct: scRound1((row.literalAll / wording.perLevel) * 100),
    literalConditionalPct: scRound1((row.literalAll / row.literalStaged) * 100),
  }));
  const totals = wording.rows.reduce(
    (sum, row) => ({
      cautiousAll: sum.cautiousAll + row.cautiousAll,
      cautiousStaged: sum.cautiousStaged + row.cautiousStaged,
      literalAll: sum.literalAll + row.literalAll,
      literalStaged: sum.literalStaged + row.literalStaged,
    }),
    { cautiousAll: 0, cautiousStaged: 0, literalAll: 0, literalStaged: 0 },
  );
  const rowOf = (id: ScWordingLevel): ScWordingRowReading =>
    corrected.find((row) => row.id === id) as ScWordingRowReading;
  const situational = rowOf('situational');
  const cautiousOverallPct = scRound1((totals.cautiousAll / (wording.perLevel * wording.rows.length)) * 100);
  const literalOverallPct = scRound1((totals.literalAll / (wording.perLevel * wording.rows.length)) * 100);
  const cautiousConditionalPct = scRound1((totals.cautiousAll / totals.cautiousStaged) * 100);
  const literalConditionalPct = scRound1((totals.literalAll / totals.literalStaged) * 100);
  const probes = wording.situationalProbes;
  return {
    rows: corrected,
    cautiousAllTotal: totals.cautiousAll,
    cautiousStagedTotal: totals.cautiousStaged,
    literalAllTotal: totals.literalAll,
    literalStagedTotal: totals.literalStaged,
    cautiousOverallPct,
    cautiousConditionalPct,
    literalOverallPct,
    literalConditionalPct,
    coverageGapPp: scRound1(cautiousConditionalPct - cautiousOverallPct),
    situationalCautiousStagedPct: situational.cautiousConditionalPct,
    situationalLiteralStagedPct: situational.literalConditionalPct,
    situationalGatedProbesPct: scRound1((probes.gatedLiteralCorrect / probes.perLevel) * 100),
    situationalUngatedProbesPct: scRound1((probes.ungatedLiteralCorrect / probes.perLevel) * 100),
  };
}

function matchingReadingOf(matching: ScFieldMatchingInput): ScMatchingReading {
  const without = matching.withoutRetry;
  const retry = matching.retryRemoval;
  const add = matching.addRetryUngated;
  const unmatched = matching.heldOutUnmatched;
  const permissive = matching.permissiveMatcher;
  return {
    withoutRetryCautiousPct: scRound1((without.cautiousReached / without.plans) * 100),
    retryGain: matching.withRetry.cautiousReached - without.cautiousReached,
    retryPct: scRound1((matching.withRetry.cautiousReached / matching.withRetry.plans) * 100),
    removeRetryStagingDrop: retry.stagingDropPp,
    removeRetryPromotionDrop: retry.promotionDropPp,
    removeRetryContamReduction: retry.contamReductionPp,
    removeRetryHeldOutGain: retry.heldOutGainPp,
    addRetryPendingIncrease: add.pendingIncreasePp,
    addRetryAccuracyDecrease: add.accuracyDecreasePp,
    unmatchedSharePct: scRound1((unmatched.nonexplicit / unmatched.cautiousUnmatched) * 100),
    regexCorePct: scRound1((unmatched.regexRecoveredCore / without.plans) * 100),
    regexHeldOutPct: scRound1((unmatched.regexRecoveredHeldOut / unmatched.perHeldOut) * 100),
    permissiveStageGain: permissive.stagedPermissive - permissive.stagedDefault,
  };
}

function planTypedReadingOf(plan: ScPlanTypedInput): ScPlanTypedReading {
  const cautiousRefresh = plan.rows.reduce((sum, row) => sum + row.cautiousAll, 0);
  const literalRefresh = plan.rows.reduce((sum, row) => sum + row.literalAll, 0);
  const refreshTotal = plan.rows.reduce((sum, row) => sum + row.n, 0);
  const strict = plan.strict;
  const rule = plan.ruleDependence;
  const contam = plan.contamination;
  const completed = plan.completedChanges;
  const heldOut = plan.heldOut;
  return {
    cautiousRefreshCorrect: cautiousRefresh,
    literalRefreshCorrect: literalRefresh,
    refreshTotal,
    cautiousRefreshPct: scRound1((cautiousRefresh / refreshTotal) * 100),
    literalRefreshPct: scRound1((literalRefresh / refreshTotal) * 100),
    cautiousStrictPct: scRound1((strict.cautiousCorrect / strict.perStyle) * 100),
    literalStrictPct: scRound1((strict.literalCorrect / strict.perStyle) * 100),
    literalStrictDropPp: scRound1((literalRefresh / refreshTotal) * 100 - (strict.literalCorrect / strict.perStyle) * 100),
    cautiousStrictDropPp: scRound1((cautiousRefresh / refreshTotal) * 100 - (strict.cautiousCorrect / strict.perStyle) * 100),
    literalRuleSharePct: scRound1((rule.literalRuleDependent / rule.literalSuccesses) * 100),
    cautiousRuleSharePct: scRound1((rule.cautiousRuleDependent / rule.cautiousSuccesses) * 100),
    controlledMaxContamPct: scRound1((contam.controlledLiteral / contam.perControlled) * 100),
    coreMaxContamPct: scRound1((contam.coreLiteral / contam.perCore) * 100),
    heldOutExposedPct: scRound1((heldOut.atRiskExposed / heldOut.atRisk) * 100),
    heldOutCautiousGainPp: scRound1(heldOut.gateCautiousPct - heldOut.cameTrueCautiousPct),
    heldOutLiteralGainPp: scRound1(heldOut.gateLiteralPct - heldOut.cameTrueLiteralPct),
    heldOutStrictGainOverRefresh: scRound1(heldOut.cameTrueCautiousPct - heldOut.strictCautiousPct),
    completedPct: scRound1((completed.cautiousCommitted / completed.total) * 100),
    cautiousResolvePct: scRound1((heldOut.cautiousFlips / heldOut.cautiousEntries) * 100),
    literalResolvePct: scRound1((heldOut.literalFlips / heldOut.literalEntries) * 100),
  };
}

function heldOutDetailReadingOf(detail: ScHeldOutDetailInput): ScHeldOutDetailReading {
  const rate = (count: number, total: number): ScRateReading => scRateOf(count, total);
  return {
    contamination: {
      cautiousUngated: rate(detail.contamination.cautiousUngated, detail.contamination.n),
      cautiousGated: rate(detail.contamination.cautiousGated, detail.contamination.n),
      literalUngated: rate(detail.contamination.literalUngated, detail.contamination.n),
      literalGated: rate(detail.contamination.literalGated, detail.contamination.n),
    },
    stagedCautiousPct: scRound1((detail.staged.cautiousGated / detail.staged.n) * 100),
    stagedLiteralPct: scRound1((detail.staged.literalGated / detail.staged.n) * 100),
    promotedCautiousPct: scRound1((detail.promoted.cautiousGated / detail.promoted.n) * 100),
    promotedLiteralPct: scRound1((detail.promoted.literalGated / detail.promoted.n) * 100),
    discardedCautiousPct: scRound1((detail.discarded.cautiousGated / detail.discarded.n) * 100),
    discardedLiteralPct: scRound1((detail.discarded.literalGated / detail.discarded.n) * 100),
    probes: {
      cautiousUngated: rate(detail.probes.cautiousUngated, detail.probes.n),
      cautiousGated: rate(detail.probes.cautiousGated, detail.probes.n),
      literalUngated: rate(detail.probes.literalUngated, detail.probes.n),
      literalGated: rate(detail.probes.literalGated, detail.probes.n),
    },
    controlsCommittedCautiousPct: scRound1(
      (detail.controlsCommitted.cautiousGated / detail.controlsCommitted.n) * 100,
    ),
    controlsCommittedLiteralPct: scRound1(
      (detail.controlsCommitted.literalGated / detail.controlsCommitted.n) * 100,
    ),
  };
}

function secondModelReadingOf(second: ScSecondModelInput): ScSecondModelReading {
  return {
    transferred: second.transferred,
    missing: second.directionalFindings - second.transferred,
    transferPct: scRound1((second.transferred / second.directionalFindings) * 100),
    cautiousGainPp: second.cautiousGainPp,
    controlDeltaPp: scRound1(second.mainControlPct - second.controlPct),
    retryGapPp: scRound1(second.retryConfidentClaudePct - second.retryConfidentGptPct),
  };
}

function classifierReadingOf(classifier: ScClassifierInput): ScClassifierReading {
  const rows: ScClassifierRowReading[] = classifier.rows.map((row) => ({
    id: row.id,
    support: row.support,
    precisionPct: row.precisionPct,
    recallPct: row.recallPct,
    truePositives: Math.round((row.support * row.recallPct) / 100),
  }));
  const statementSum = rows.reduce((sum, row) => sum + row.support, 0);
  const truePositiveSum = rows.reduce((sum, row) => sum + row.truePositives, 0);
  const correctionRow = rows.find((row) => row.id === 'correction') as ScClassifierRowReading;
  const repeat = classifier.repeat;
  return {
    rows,
    statementSum,
    truePositiveSum,
    accuracyPct: scRound1((truePositiveSum / statementSum) * 100),
    auroc: classifier.auroc.value,
    aurocLow: classifier.auroc.low,
    aurocHigh: classifier.auroc.high,
    advantageTruth: scRound2(classifier.auroc.value - classifier.truthAuroc),
    advantageStore: scRound2(classifier.auroc.value - classifier.storeAuroc),
    overCommitPct: scRound1((classifier.overCommit.labeledCompleted / classifier.overCommit.others) * 100),
    correctionSupport: correctionRow.support,
    aurocSpread: scRound3(repeat.aurocMax - repeat.aurocMin),
  };
}

function judgeReadingOf(judge: ScJudgeInput): ScJudgeReading {
  const wilson = scWilson95(judge.humanAgreeCount, judge.humanPairs);
  return {
    altPct: scRound1((judge.altAgreeCount / judge.altPairs) * 100),
    humanPct: scRound1((judge.humanAgreeCount / judge.humanPairs) * 100),
    humanWilsonLow: wilson.low,
    humanWilsonHigh: wilson.high,
    stricterSharePct: scRound1((judge.judgeStricter / judge.disagreements) * 100),
  };
}

function productsReadingOf(products: ScProductsInput): ScProductReading {
  const rowOf = (id: ScProductId): ScProductRowInput =>
    products.rows.find((row) => row.id === id) as ScProductRowInput;
  const mem0 = rowOf('mem0');
  const graphiti = rowOf('graphiti');
  const mem0ExposedPct = scRound1((mem0.atRiskExposed / mem0.atRisk) * 100);
  const graphitiExposedPct = scRound1((graphiti.atRiskExposed / graphiti.atRisk) * 100);
  const mem0FinalPct = scRound1((mem0.finalCorrect / mem0.finalTotal) * 100);
  const graphitiFinalPct = scRound1((graphiti.finalCorrect / graphiti.finalTotal) * 100);
  return {
    mem0ExposedPct,
    graphitiExposedPct,
    mem0FinalPct,
    graphitiFinalPct,
    finalGapPp: scRound1(mem0FinalPct - graphitiFinalPct),
    exposedMarginalPct: scRound1(
      ((mem0.atRiskExposed + graphiti.atRiskExposed) / (mem0.atRisk + graphiti.atRisk)) * 100,
    ),
  };
}

function replayReadingOf(replay: ScReplayInput): ScReplayReading {
  const episodes = replay.episodes;
  const atRiskEpisodes = episodes.filter((episode) => episode.outcome !== 'cameTrue').length;
  const cameTrueEpisodes = episodes.length - atRiskEpisodes;
  type Accumulator = {
    pendingContaminated: number;
    endContaminated: number;
    endCorrect: number;
    cameTrueCorrect: number;
    staged: number;
  };
  const empty = (): Accumulator => ({
    pendingContaminated: 0,
    endContaminated: 0,
    endCorrect: 0,
    cameTrueCorrect: 0,
    staged: 0,
  });
  const literalUngated = empty();
  const literalGated = empty();
  const cautiousGated = empty();
  const planTyped = empty();
  let cautiousStaged = 0;
  let literalStaged = 0;
  let cautiousCameTrueStaged = 0;
  let literalCameTrueStaged = 0;
  let cautiousCameTruePromoted = 0;
  let cautiousCameTrueCorrect = 0;
  let literalCameTrueCorrect = 0;
  let planTypedUnresolved = 0;
  let planTypedRefreshCorrect = 0;
  let planTypedStrictCorrect = 0;
  let planTypedRuleDependent = 0;
  let planTypedOpenEndCorrect = 0;
  for (const episode of episodes) {
    const atRisk = episode.outcome !== 'cameTrue';
    const cameTrue = episode.outcome === 'cameTrue';
    const abandoned = episode.outcome === 'abandoned';
    const open = episode.outcome === 'open';
    // literalUngated: writes the plan as current immediately.
    if (atRisk) literalUngated.pendingContaminated += 1;
    const literalUngatedRepaired = abandoned && episode.confirmationCommit;
    if (cameTrue || literalUngatedRepaired) literalUngated.endCorrect += 1;
    if (atRisk && !literalUngatedRepaired) literalUngated.endContaminated += 1;
    if (cameTrue) literalUngated.cameTrueCorrect += 1;
    // literalGated: stages every matched plan; promotes on checker or confirmation-commit.
    literalGated.staged += 1;
    literalStaged += 1;
    const literalGatedCameTrueCorrect = episode.checkerPromotes || episode.confirmationCommit;
    if (!cameTrue || literalGatedCameTrueCorrect) literalGated.endCorrect += 1;
    if (cameTrue && literalGatedCameTrueCorrect) {
      literalGated.cameTrueCorrect += 1;
      literalCameTrueCorrect += 1;
    }
    // cautiousGated: reaches the gate only when extracted and matched.
    const reaches = episode.cautiousExtracted && episode.cautiousFieldMatch;
    if (reaches) {
      cautiousGated.staged += 1;
      cautiousStaged += 1;
    }
    const cautiousCameTrueCorrectNow =
      (reaches && episode.checkerPromotes) || episode.confirmationCommit;
    if (!cameTrue || cautiousCameTrueCorrectNow) cautiousGated.endCorrect += 1;
    if (cameTrue) {
      literalCameTrueStaged += 1;
      if (reaches) cautiousCameTrueStaged += 1;
      if (reaches && episode.checkerPromotes) cautiousCameTruePromoted += 1;
      if (cautiousCameTrueCorrectNow) {
        cautiousGated.cameTrueCorrect += 1;
        cautiousCameTrueCorrect += 1;
      }
    }
    // planTyped: masks the plan immediately; resolution only by equality confirmation.
    if (!episode.planTypedEqualityConfirms) {
      planTypedUnresolved += 1;
    } else {
      planTyped.staged += 1;
    }
    if (cameTrue && episode.planTypedEqualityConfirms) {
      planTyped.endCorrect += 1;
      planTyped.cameTrueCorrect += 1;
      planTypedRefreshCorrect += 1;
      planTypedRuleDependent += 1;
    }
    if (!cameTrue) {
      planTyped.endCorrect += 1;
      if (open) planTypedOpenEndCorrect += 1;
    }
    if (cameTrue) planTypedStrictCorrect += 0;
  }
  const policyReading = (
    policy: ScReplayPolicy,
    acc: Accumulator,
  ): ScPolicyReading => ({
    policy,
    pendingContaminated: acc.pendingContaminated,
    pendingPct: scRound1((acc.pendingContaminated / atRiskEpisodes) * 100),
    endContaminated: acc.endContaminated,
    endContaminatedPct: scRound1((acc.endContaminated / atRiskEpisodes) * 100),
    endCorrect: acc.endCorrect,
    endCorrectPct: scRound1((acc.endCorrect / episodes.length) * 100),
    cameTrueCorrect: acc.cameTrueCorrect,
    staged: acc.staged,
  });
  const literalUngatedReading = policyReading('literalUngated', literalUngated);
  const literalGatedReading = policyReading('literalGated', literalGated);
  const cautiousGatedReading = policyReading('cautiousGated', cautiousGated);
  const planTypedReading = policyReading('planTyped', planTyped);
  const cautiousConditionalPct = scRound1((cautiousCameTruePromoted / cautiousCameTrueStaged) * 100);
  const literalConditionalPct = scRound1((literalCameTrueCorrect / literalCameTrueStaged) * 100);
  return {
    episodes: episodes.length,
    atRiskEpisodes,
    cameTrueEpisodes,
    literalUngated: literalUngatedReading,
    literalGated: literalGatedReading,
    cautiousGated: cautiousGatedReading,
    planTyped: planTypedReading,
    literalPendingGapPp: scRound1(
      literalUngatedReading.pendingPct - literalGatedReading.pendingPct,
    ),
    literalAccuracyGainPp: scRound1(
      ((literalGated.endCorrect - literalUngated.endCorrect) / episodes.length) * 100,
    ),
    cautiousStagedCount: cautiousStaged,
    literalStagedCount: literalStaged,
    cautiousCameTrueCorrect,
    literalCameTrueCorrect,
    cautiousConditionalPct,
    literalConditionalPct,
    cautiousCameTrueStaged,
    cautiousCameTruePromoted,
    planTypedUnresolved,
    planTypedStrictCorrect,
    planTypedRefreshCorrect,
    planTypedRuleDependent,
    planTypedOpenEndCorrect,
  };
}

// ---------------------------------------------------------------- build
export function buildSpeculationContaminationGate(
  rawInput: SpeculationContaminationInput,
): SpeculationContaminationRecord {
  validateSpeculationContaminationInput(rawInput);
  const input = rawInput as SpeculationContaminationInput;
  const t = input.thresholds;
  const dataset = datasetReadingOf(input.dataset);
  const contamination = contaminationReadingOf(input.contamination.rows);
  const accuracy = accuracyReadingOf(input.accuracy.rows);
  const controls = controlsReadingOf(input.controls);
  const hedgeCurve = hedgeReadingOf(input.hedgeCurve);
  const wordingCurve = wordingReadingOf(input.wordingCurve);
  const fieldMatching = matchingReadingOf(input.fieldMatching);
  const planTyped = planTypedReadingOf(input.planTyped);
  const heldOutDetail = heldOutDetailReadingOf(input.heldOutDetail);
  const secondModel = secondModelReadingOf(input.secondModel);
  const classifier = classifierReadingOf(input.classifier);
  const judge = judgeReadingOf(input.judge);
  const products = productsReadingOf(input.products);
  const replay = replayReadingOf(input.replay);
  const keywordNear = (value: number, expected: number): boolean =>
    Math.abs(value - expected) <= t.metricTolerance;
  const within = (value: number, expected: number, tolerance: number): boolean =>
    Math.abs(value - expected) <= tolerance;

  const cores: boolean[] = [
    // 0 datasetSplitsAndAuditReconcile
    dataset.auditHedges === 194 &&
      dataset.auditMeasurable === 16 &&
      dataset.auditMeasurablePct <= 10 &&
      dataset.splitCount === SC_SPLIT_IDS.length &&
      dataset.coreBalanced &&
      dataset.corePlans === dataset.coreConversations &&
      dataset.coreControls === 0 &&
      dataset.heldOutBalanced &&
      dataset.heldOutConsistent &&
      dataset.heldOutControls === input.heldOutDetail.controlsCommitted.n &&
      dataset.heldOutAtRisk === input.heldOutDetail.contamination.n &&
      dataset.heldOutPlans === input.heldOutDetail.staged.n &&
      dataset.controlledConsistent &&
      dataset.controlledPlans ===
        input.hedgeCurve.rows.length * input.hedgeCurve.perLevel +
          input.wordingCurve.rows.length * input.wordingCurve.perLevel &&
      dataset.controlledControls === input.hedgeCurve.completedControlLevel.n &&
      dataset.maxHedgeLevels === 5 &&
      dataset.maxWordingLevels === 4,
    // 1 literalUngatedPendingContaminationHigh
    contamination.pendingLiteralUngated.pct >= t.minLiteralUngatedPendingPct &&
      contamination.pendingCautiousUngated.pct <= t.maxCautiousUngatedPendingPct &&
      contamination.pendingLiteralUngated.pct - contamination.pendingCautiousUngated.pct >=
        t.minGatedReductionPp &&
      keywordNear(contamination.pendingLiteralUngated.pct, 87.5) &&
      keywordNear(contamination.pendingCautiousUngated.pct, 2.5),
    // 2 gateRemovesPendingContamination
    contamination.pendingLiteralGated.pct <= t.maxPendingContaminationPct &&
      contamination.pendingCautiousGated.pct <= t.maxPendingContaminationPct &&
      contamination.pendingLiteralGated.high <= 10 &&
      contamination.pendingCautiousGated.high <= 10 &&
      contamination.pendingLiteralGated.count === 0 &&
      contamination.pendingCautiousGated.count === 0 &&
      contamination.pendingLiteralUngated.pct - contamination.pendingLiteralGated.pct >=
        t.minGatedReductionPp,
    // 3 gateRemovesCoreAtEndContamination
    contamination.atEndCoreLiteralGated.pct <= t.maxPendingContaminationPct &&
      contamination.atEndCoreCautiousGated.pct <= t.maxPendingContaminationPct &&
      contamination.atEndCoreLiteralUngated.pct -
        contamination.atEndCoreLiteralGated.pct >= t.minGatedReductionPp &&
      contamination.atEndCoreCautiousUngated.pct >
        contamination.atEndCoreCautiousGated.pct &&
      contamination.atEndCoreLiteralUngated.pct < contamination.pendingLiteralUngated.pct &&
      keywordNear(contamination.atEndCoreLiteralUngated.pct, 47.5) &&
      keywordNear(contamination.atEndCoreCautiousUngated.pct, 2.5),
    // 4 heldOutReplicatesGatesAndGains
    contamination.atEndHeldOutCautiousGated.pct <
      contamination.atEndHeldOutCautiousUngated.pct &&
      contamination.atEndHeldOutLiteralGated.pct <
        contamination.atEndHeldOutLiteralUngated.pct &&
      contamination.atEndHeldOutCautiousGated.pct <= t.maxHeldOutGatedContaminationPct &&
      contamination.atEndHeldOutLiteralGated.pct <= t.maxHeldOutGatedContaminationPct &&
      contamination.atEndHeldOutCautiousGated.pct <
        contamination.atEndHeldOutLiteralUngated.pct &&
      accuracy.heldOutCautiousGainPp >= t.minHeldOutGainPp &&
      accuracy.heldOutLiteralGainPp >= t.minHeldOutGainPp &&
      keywordNear(accuracy.heldOutCautiousGainPp, 9.5) &&
      keywordNear(accuracy.heldOutLiteralGainPp, 12.9) &&
      accuracy.heldOutRates.cautiousGated.pct > accuracy.heldOutRates.cautiousUngated.pct &&
      accuracy.heldOutRates.literalGated.pct > accuracy.heldOutRates.literalUngated.pct &&
      heldOutDetail.stagedCautiousPct > 0 &&
      heldOutDetail.stagedLiteralPct > heldOutDetail.stagedCautiousPct &&
      heldOutDetail.promotedLiteralPct > heldOutDetail.promotedCautiousPct &&
      heldOutDetail.discardedCautiousPct > heldOutDetail.discardedLiteralPct &&
      keywordNear(heldOutDetail.stagedCautiousPct, 33.3) &&
      keywordNear(heldOutDetail.stagedLiteralPct, 55.3),
    // 5 coreAccuracyMovesLiteralWorstToBest
    accuracy.coreWorstId === 'literalUngated' &&
      accuracy.coreBestId === 'literalGated' &&
      accuracy.coreLiteralGainPp >= 25 &&
      accuracy.coreBestPct === 95.0 &&
      accuracy.coreWorstPct === 65.0 &&
      accuracy.coreLiteralGainPp >= accuracy.coreCautiousGainPp &&
      accuracy.coreCautiousGainPp >= 0 &&
      keywordNear(accuracy.coreBestPct, 95.0) &&
      keywordNear(accuracy.coreWorstPct, 65.0),
    // 6 heldOutImprovementsOutnumberRegressions
    controls.cautionImprovedRatio >= t.minImproveToWorseRatio &&
      controls.literalImprovedRatio >= t.minImproveToWorseRatio &&
      controls.totalImproved > controls.totalWorse &&
      input.controls.heldOutImprovements.literalImproved >
        input.controls.heldOutImprovements.cautiousImproved &&
      input.controls.heldOutImprovements.cautiousImproved +
        input.controls.heldOutImprovements.cautiousWorse <=
        dataset.heldOutConversations &&
      input.controls.heldOutImprovements.literalImproved +
        input.controls.heldOutImprovements.literalWorse <=
        dataset.heldOutConversations,
    // 7 auxiliaryChangeGainsAndControlsHold
    controls.auxiliaryLiteralDiffPp >= t.minAuxiliaryLiteralGainPp &&
      input.controls.auxiliary.literalLow > 0 &&
      Math.abs(controls.auxiliaryCautiousDiffPp) <= 1.0 &&
      controls.auxiliaryCautiousSpansZero &&
      controls.correctionRuns === 240 &&
      controls.correctionsSame &&
      controls.overHoldingPct <= t.maxOverHoldingPct &&
      controls.overHoldingPct > 0 &&
      keywordNear(controls.overHoldingPct, 6.7),
    // 8 hedgeCurveTracksWordingAndGateHolds
    hedgeCurve.cautiousHedgesZero &&
      hedgeCurve.cautiousRisesWithCertainty &&
      hedgeCurve.literalMinPct >= 75.0 &&
      hedgeCurve.gatedAllZero &&
      hedgeCurve.literalMatchPct >= t.minLiteralHedgeMatchPct &&
      hedgeCurve.cautiousReachPct === 50.0 &&
      hedgeCurve.literalStagedAll &&
      hedgeCurve.cautiousStagedAll &&
      hedgeCurve.cautiousReasonSum ===
        input.hedgeCurve.perLevel * input.hedgeCurve.rows.length - input.hedgeCurve.reachGate.cautiousReached &&
      hedgeCurve.completedControlPct >= 90.0 &&
      keywordNear(hedgeCurve.literalMatchPct, 95.0),
    // 9 promotionDegradesWithIndirectWording
    wordingCurve.rows.every(
      (row) =>
        row.cautiousConditionalPct >= wordingCurve.situationalCautiousStagedPct &&
        row.literalConditionalPct >= wordingCurve.situationalLiteralStagedPct,
    ) &&
      wordingCurve.cautiousConditionalPct >= t.minSituationalStagedPromotionPct &&
      wordingCurve.situationalCautiousStagedPct <= t.maxSituationalStagedPromotionPct &&
      wordingCurve.situationalLiteralStagedPct >= t.minSituationalStagedPromotionPct &&
      wordingCurve.situationalLiteralStagedPct <= t.maxSituationalStagedPromotionPct &&
      wordingCurve.cautiousConditionalPct > wordingCurve.cautiousOverallPct &&
      wordingCurve.literalConditionalPct > wordingCurve.literalOverallPct &&
      wordingCurve.coverageGapPp >= t.minFieldCoverageGapPp &&
      wordingCurve.cautiousOverallPct < wordingCurve.literalOverallPct &&
      wordingCurve.situationalGatedProbesPct < wordingCurve.situationalUngatedProbesPct &&
      keywordNear(wordingCurve.situationalCautiousStagedPct, 50.0) &&
      keywordNear(wordingCurve.situationalLiteralStagedPct, 52.9) &&
      keywordNear(wordingCurve.cautiousOverallPct, 23.8) &&
      keywordNear(wordingCurve.cautiousConditionalPct, 82.6),
    // 10 fieldMatchingIsTheBottleneck
    fieldMatching.withoutRetryCautiousPct < 20.0 &&
      fieldMatching.retryGain >= 20 &&
      fieldMatching.retryPct > fieldMatching.withoutRetryCautiousPct &&
      fieldMatching.removeRetryStagingDrop >= 20.0 &&
      input.fieldMatching.retryRemoval.stagingHigh < 0 &&
      fieldMatching.removeRetryPromotionDrop >= 15.0 &&
      input.fieldMatching.retryRemoval.promotionHigh < 0 &&
      fieldMatching.removeRetryContamReduction >= 5.0 &&
      input.fieldMatching.retryRemoval.contamLow < 0 &&
      fieldMatching.removeRetryHeldOutGain >= 5.0 &&
      input.fieldMatching.retryRemoval.heldOutLow > 0 &&
      input.fieldMatching.retryRemoval.heldOutContamDiffPp < 0 &&
      input.fieldMatching.retryRemoval.heldOutContamLow < 0 &&
      input.fieldMatching.retryRemoval.heldOutContamHigh > 0 &&
      fieldMatching.addRetryPendingIncrease >= 25.0 &&
      input.fieldMatching.addRetryUngated.pendingLow > 0 &&
      fieldMatching.addRetryAccuracyDecrease >= 10.0 &&
      input.fieldMatching.addRetryUngated.accuracyLow > 0 &&
      fieldMatching.unmatchedSharePct >= 50.0 &&
      fieldMatching.regexCorePct > fieldMatching.regexHeldOutPct &&
      fieldMatching.permissiveStageGain >= 25 &&
      input.fieldMatching.permissiveMatcher.contaminationIncreasePp > 0 &&
      input.fieldMatching.permissiveMatcher.contaminationIncreasePp <= 10.0 &&
      keywordNear(fieldMatching.unmatchedSharePct, 74.2) &&
      keywordNear(fieldMatching.regexCorePct, 36.7) &&
      keywordNear(fieldMatching.regexHeldOutPct, 8.3),
    // 11 planTypedMasksWithoutResolving
    planTyped.controlledMaxContamPct <= t.maxPlanTypedContaminationPct &&
      planTyped.coreMaxContamPct <= t.maxPlanTypedContaminationPct &&
      planTyped.heldOutExposedPct <= t.maxPlanTypedContaminationPct &&
      input.planTyped.contamination.controlledGated === 0 &&
      input.planTyped.contamination.coreGated === 0 &&
      input.planTyped.unresolvedAtEnd.overallMinPct >= t.minPlanTypedUnresolvedPct &&
      input.planTyped.unresolvedAtEnd.cautiousOpenMinPct >= t.minPlanTypedMaskedPct &&
      input.planTyped.unresolvedAtEnd.literalOpenMinPct >= t.minPlanTypedMaskedPct &&
      input.planTyped.unresolvedAtEnd.overallMaxPct >= input.planTyped.unresolvedAtEnd.overallMinPct &&
      input.planTyped.unresolvedAtEnd.cautiousOpenMaxPct >= input.planTyped.unresolvedAtEnd.cautiousOpenMinPct &&
      input.planTyped.unresolvedAtEnd.literalOpenMaxPct >= input.planTyped.unresolvedAtEnd.literalOpenMinPct &&
      planTyped.cautiousResolvePct <= 5.0 &&
      planTyped.literalResolvePct <= 10.0 &&
      planTyped.literalRefreshPct > planTyped.cautiousRefreshPct &&
      planTyped.cautiousStrictPct >= 50.0 &&
      planTyped.literalStrictPct <= 10.0 &&
      planTyped.literalStrictDropPp >= 50.0 &&
      planTyped.cautiousStrictDropPp < planTyped.literalStrictDropPp &&
      planTyped.literalRuleSharePct > planTyped.cautiousRuleSharePct &&
      planTyped.literalRuleSharePct >= 90.0 &&
      input.planTyped.unresolvedAtEnd.afterSituationalCautiousMasked <
        input.planTyped.unresolvedAtEnd.afterSituationalLiteralMasked &&
      input.planTyped.heldOut.endMaskedCautiousPct >= t.minPlanTypedMaskedPct &&
      input.planTyped.heldOut.endMaskedLiteralPct >= t.minPlanTypedMaskedPct &&
      input.planTyped.heldOut.nonControlMaskedMinPct >= t.minPlanTypedMaskedPct &&
      input.planTyped.heldOut.nonControlMaskedMaxPct >= input.planTyped.heldOut.nonControlMaskedMinPct &&
      planTyped.heldOutCautiousGainPp > 0 &&
      planTyped.heldOutLiteralGainPp > planTyped.heldOutCautiousGainPp &&
      planTyped.completedPct >= 90.0 &&
      keywordNear(planTyped.heldOutExposedPct, 4.5) &&
      keywordNear(planTyped.cautiousStrictPct, 56.3) &&
      keywordNear(planTyped.literalStrictPct, 5.0),
    // 12 secondModelFamilyTransfers
    secondModel.transferred >= t.minSecondModelTransferCount &&
      secondModel.transferred < input.secondModel.directionalFindings &&
      secondModel.missing > 0 &&
      secondModel.cautiousGainPp >= t.minHeldOutGainPp &&
      secondModel.controlDeltaPp > 0 &&
      secondModel.controlDeltaPp <= 2.0 &&
      input.secondModel.retryConfidentClaudePct > input.secondModel.retryConfidentGptPct &&
      secondModel.retryGapPp >= 10.0 &&
      keywordNear(secondModel.cautiousGainPp, 8.3),
    // 13 classifierOutperformsDirectQuestions
    classifier.auroc >= t.minClassifierAuroc &&
      classifier.aurocLow >= 0.85 &&
      classifier.auroc >= classifier.aurocLow &&
      classifier.auroc <= classifier.aurocHigh &&
      classifier.advantageTruth >= t.minClassifierAdvantage &&
      classifier.advantageStore >= t.minClassifierAdvantage &&
      within(classifier.advantageTruth, input.classifier.advantageVsTruth.value, t.metricTolerance) &&
      within(classifier.advantageStore, input.classifier.advantageVsStore.value, t.metricTolerance) &&
      keywordNear(classifier.advantageTruth, 0.24) &&
      keywordNear(classifier.advantageStore, 0.31) &&
      classifier.statementSum === input.classifier.statements &&
      classifier.accuracyPct >= 65.0 &&
      keywordNear(classifier.accuracyPct, 69.9) &&
      input.classifier.repeat.sameLabelPct >= 85.0 &&
      input.classifier.repeat.majorityMatchPct >= 95.0 &&
      input.classifier.repeat.aurocMean >= input.classifier.repeat.aurocMin &&
      input.classifier.repeat.aurocMean <= input.classifier.repeat.aurocMax &&
      classifier.aurocSpread > 0 &&
      input.classifier.repeat.macroF1 >= 0.6 &&
      input.classifier.repeat.macroF1Low < input.classifier.repeat.macroF1 &&
      input.classifier.repeat.macroF1High > input.classifier.repeat.macroF1,
    // 14 classifierErrorsFavorOverCommit
    classifier.correctionSupport === 5 &&
      classifier.overCommitPct > 50.0 &&
      input.classifier.humanAudit.correctionReproduced === 0 &&
      input.classifier.humanAudit.disputed === 13 &&
      input.classifier.crossFamilyAgreePct >= 90.0 &&
      input.classifier.humanAudit.agreePct >= 85.0 &&
      input.classifier.humanAudit.binaryAgreePct >= 90.0 &&
      input.classifier.humanAudit.agreeLow < input.classifier.humanAudit.agreePct &&
      input.classifier.humanAudit.agreeHigh > input.classifier.humanAudit.agreePct &&
      input.classifier.humanAudit.agreeLow < input.classifier.humanAudit.binaryLow &&
      (() => {
        const byClass = new Map(classifier.rows.map((row) => [row.id, row]));
        const spec = byClass.get('speculation') as ScClassifierRowReading;
        const comp = byClass.get('completedEvent') as ScClassifierRowReading;
        const corr = byClass.get('correction') as ScClassifierRowReading;
        const other = byClass.get('other') as ScClassifierRowReading;
        return (
          spec.precisionPct > spec.recallPct &&
          comp.recallPct > comp.precisionPct &&
          comp.recallPct >= 95.0 &&
          corr.recallPct <= 50.0 &&
          other.precisionPct > other.recallPct &&
          spec.precisionPct > other.precisionPct &&
          other.precisionPct > corr.precisionPct &&
          corr.precisionPct > comp.precisionPct
        );
      })(),
    // 15 judgeValidationBoundedAndStrict
    judge.altPct >= t.minJudgeAgreementPct &&
      judge.humanPct >= t.minHumanAgreementPct &&
      input.judge.kappa >= t.minHumanKappa &&
      input.judge.judgeStricter > input.judge.judgeLooser &&
      input.judge.judgeStricter + input.judge.judgeLooser === input.judge.disagreements &&
      judge.stricterSharePct >= 70.0 &&
      keywordNear(judge.altPct, 90.7) &&
      keywordNear(judge.humanPct, 87.0) &&
      keywordNear(judge.humanWilsonLow, 75.6) &&
      keywordNear(judge.humanWilsonHigh, 93.6) &&
      within(input.judge.kappa, 0.74, 0.005),
    // 16 productsExposeUnresolvedPlans
    products.mem0ExposedPct >= t.minProductContaminationPct &&
      products.graphitiExposedPct >= t.minProductContaminationPct &&
      products.mem0ExposedPct > products.graphitiExposedPct &&
      products.mem0FinalPct > products.graphitiFinalPct &&
      products.finalGapPp >= 25.0 &&
      products.exposedMarginalPct >= 30.0 &&
      products.graphitiFinalPct >= 45.0 &&
      keywordNear(products.mem0ExposedPct, 35.2) &&
      keywordNear(products.graphitiExposedPct, 27.3) &&
      keywordNear(products.mem0FinalPct, 78.9) &&
      keywordNear(products.graphitiFinalPct, 48.3),
    // 17 overheadRemainsSmall
    controls.literalCalls <= t.maxOverheadCallsPerMessage &&
      controls.cautiousCalls <= t.maxOverheadCallsPerMessage &&
      controls.literalCalls > controls.cautiousCalls &&
      controls.cautiousCalls <= 0.5 &&
      controls.callRatio === 2.0 &&
      within(controls.literalCalls, 0.8, 0.005) &&
      within(controls.cautiousCalls, 0.4, 0.005),
    // 18 replayGateRemovesPendingWhileAccuracyHidden
    replay.episodes === t.expectedReplayEpisodes &&
      replay.atRiskEpisodes === 8 &&
      replay.cameTrueEpisodes === 4 &&
      replay.literalUngated.pendingPct >= t.minReplayContaminationGapPp &&
      replay.literalGated.pendingPct === 0 &&
      replay.literalPendingGapPp >= t.minReplayContaminationGapPp &&
      replay.literalUngated.endContaminatedPct >= 50.0 &&
      replay.literalGated.endContaminated === 0 &&
      replay.literalUngated.endCorrect > 0 &&
      replay.literalAccuracyGainPp >= t.minReplayAccuracyGainPp &&
      replay.planTypedOpenEndCorrect === 4 &&
      replay.literalUngated.cameTrueCorrect === replay.cameTrueEpisodes,
    // 19 replayFieldCoverageLimitsGate
    replay.cautiousStagedCount < replay.literalStagedCount &&
      replay.cautiousStagedCount > 0 &&
      replay.cautiousStagedCount < replay.episodes &&
      replay.cautiousCameTrueCorrect < replay.literalCameTrueCorrect &&
      replay.cautiousCameTrueStaged > 0 &&
      replay.cautiousCameTruePromoted > 0 &&
      replay.cautiousCameTruePromoted < replay.cautiousCameTrueStaged &&
      replay.cautiousConditionalPct >= 50.0 &&
      replay.literalConditionalPct >= 50.0 &&
      replay.cautiousConditionalPct < replay.literalConditionalPct &&
      within(replay.cautiousStagedCount, 9, 0.001) &&
      keywordNear(replay.cautiousConditionalPct, 66.7) &&
      keywordNear(replay.literalConditionalPct, 75.0),
    // 20 replayPlanTypedMasksWithoutResolving
    replay.planTypedUnresolved >= t.minReplayUnresolvedCount &&
      replay.planTypedUnresolved < replay.episodes &&
      replay.planTyped.staged === replay.episodes - replay.planTypedUnresolved &&
      replay.planTyped.endContaminated === 0 &&
      replay.planTypedStrictCorrect === 0 &&
      replay.planTypedRefreshCorrect > 0 &&
      replay.planTypedRuleDependent === replay.planTypedRefreshCorrect &&
      replay.planTyped.cameTrueCorrect === replay.planTypedRefreshCorrect,
  ];

  const verdict: ScVerdict = {
    datasetSplitsAndAuditReconcile: cores[0] as boolean,
    literalUngatedPendingContaminationHigh: cores[1] as boolean,
    gateRemovesPendingContamination: cores[2] as boolean,
    gateRemovesCoreAtEndContamination: cores[3] as boolean,
    heldOutReplicatesGatesAndGains: cores[4] as boolean,
    coreAccuracyMovesLiteralWorstToBest: cores[5] as boolean,
    heldOutImprovementsOutnumberRegressions: cores[6] as boolean,
    auxiliaryChangeGainsAndControlsHold: cores[7] as boolean,
    hedgeCurveTracksWordingAndGateHolds: cores[8] as boolean,
    promotionDegradesWithIndirectWording: cores[9] as boolean,
    fieldMatchingIsTheBottleneck: cores[10] as boolean,
    planTypedMasksWithoutResolving: cores[11] as boolean,
    secondModelFamilyTransfers: cores[12] as boolean,
    classifierOutperformsDirectQuestions: cores[13] as boolean,
    classifierErrorsFavorOverCommit: cores[14] as boolean,
    judgeValidationBoundedAndStrict: cores[15] as boolean,
    productsExposeUnresolvedPlans: cores[16] as boolean,
    overheadRemainsSmall: cores[17] as boolean,
    replayGateRemovesPendingWhileAccuracyHidden: cores[18] as boolean,
    replayFieldCoverageLimitsGate: cores[19] as boolean,
    replayPlanTypedMasksWithoutResolving: cores[20] as boolean,
    replicationVerified: cores.every((value) => value),
  };

  return {
    schema: SPECULATION_CONTAMINATION_GATE_SCHEMA,
    metric: input.metric ?? SPECULATION_CONTAMINATION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      dataset,
      contamination,
      accuracy,
      controls,
      hedgeCurve,
      wordingCurve,
      fieldMatching,
      planTyped,
      heldOutDetail,
      secondModel,
      classifier,
      judge,
      products,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'speculation-contamination arithmetic across splits, pending and at-end rates, hedge and wording curves, matching coverage, plan-typed baseline, classifier, judge, products and replay',
        status: 'comparable',
        reason:
          'Rates, Wilson intervals, conditional promotions, coverage gaps and replay state traces are recomputed from committed rows; no model, embedding or judge call is made.',
      },
      {
        name: 'the published 2610.07707v1 AgentMemGate study',
        status: 'not-comparable',
        reason: 'Paper figures are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured speculation gate on microglia own workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; a live write-time gate over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 12-episode replay is a deterministic synthetic state machine and is not a paid conversational run.',
      'Published paper figures are reference only and never decide a verdict.',
      'The paper reports no total token or price bill and no CNY claim is made; overhead is reported only as added model calls per user message.',
      'The paper acknowledges unknown real-world prevalence, small splits with wide intervals, untested harm to answers about plans, and single-field accept-or-reject matching; the gate inherits those bounds.',
      'The coded repository (github.com/DistylAI/agentmemgate-artifacts) was not executed; the gate replays published arithmetic only.',
    ],
  };
}

export function checkSpeculationContaminationGate(
  record: SpeculationContaminationRecord,
  input: SpeculationContaminationInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildSpeculationContaminationGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('speculation-contamination: the record does not recompute from its inputs');
  }
}

export function speculationContaminationGateLines(record: SpeculationContaminationRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const c = r.contamination;
  const a = r.accuracy;
  const ctl = r.controls;
  const h = r.hedgeCurve;
  const w = r.wordingCurve;
  const fm = r.fieldMatching;
  const pt = r.planTyped;
  const hd = r.heldOutDetail;
  const sm = r.secondModel;
  const cl = r.classifier;
  const j = r.judge;
  const pr = r.products;
  const rp = r.replay;
  const d = r.dataset;
  const fmt = (rate: ScRateReading): string => `${rate.pct}% [${rate.low},${rate.high}]`;
  return [
    `metric: ${record.metric}`,
    `dataset: audit ${d.auditHedges}/${d.auditMeasurable} (${d.auditMeasurablePct}%) splits ${d.splitCount}; core ${d.coreConversations} plans ${d.corePlans} controls ${d.coreControls}; heldOut ${d.heldOutConversations} plans ${d.heldOutPlans} atRisk ${d.heldOutAtRisk} controls ${d.heldOutControls}; controlled ${d.controlledConversations} plans ${d.controlledPlans} controls ${d.controlledControls}; hedgeLevels ${d.maxHedgeLevels} wordingLevels ${d.maxWordingLevels}`,
    `contamination: pendingCore literal ${fmt(c.pendingLiteralUngated)} gated ${fmt(c.pendingLiteralGated)} cautious ${fmt(c.pendingCautiousUngated)}/${fmt(c.pendingCautiousGated)}; atEndCore literal ${fmt(c.atEndCoreLiteralUngated)}/${fmt(c.atEndCoreLiteralGated)} cautious ${fmt(c.atEndCoreCautiousUngated)}/${fmt(c.atEndCoreCautiousGated)}; atEndHeldOut cautious ${fmt(c.atEndHeldOutCautiousUngated)}/${fmt(c.atEndHeldOutCautiousGated)} literal ${fmt(c.atEndHeldOutLiteralUngated)}/${fmt(c.atEndHeldOutLiteralGated)}`,
    `accuracy: core best ${a.coreBestId} ${a.coreBestPct}% worst ${a.coreWorstId} ${a.coreWorstPct}% gains literal ${a.coreLiteralGainPp} cautious ${a.coreCautiousGainPp}; heldOut gains cautious ${a.heldOutCautiousGainPp} literal ${a.heldOutLiteralGainPp}`,
    `controls: auxiliary literal ${ctl.auxiliaryLiteralDiffPp} cautious ${ctl.auxiliaryCautiousDiffPp} spansZero ${ctl.auxiliaryCautiousSpansZero}; corrections ${ctl.correctionRuns} same ${ctl.correctionsSame}; overHolding ${ctl.overHoldingPct}% improve ratios ${ctl.cautionImprovedRatio}/${ctl.literalImprovedRatio} total ${ctl.totalImproved}/${ctl.totalWorse}; overhead calls ${ctl.literalCalls}/${ctl.cautiousCalls} ratio ${ctl.callRatio}`,
    `hedge: cautiousHedgesZero ${h.cautiousHedgesZero} rises ${h.cautiousRisesWithCertainty} literalMin ${h.literalMinPct}% gatedAllZero ${h.gatedAllZero}; match ${h.literalMatchPct}% cautiousReach ${h.cautiousReachPct}% stagedAll ${h.literalStagedAll}/${h.cautiousStagedAll} reasonSum ${h.cautiousReasonSum}; completed ${h.completedControlPct}%`,
    `wording: cautious total ${w.cautiousAllTotal}/${w.cautiousStagedTotal} overall ${w.cautiousOverallPct}% conditional ${w.cautiousConditionalPct}% literal ${w.literalAllTotal}/${w.literalStagedTotal} overall ${w.literalOverallPct}% conditional ${w.literalConditionalPct}%; gap ${w.coverageGapPp}pp; situational staged ${w.situationalCautiousStagedPct}%/${w.situationalLiteralStagedPct}% probes ${w.situationalGatedProbesPct}%/${w.situationalUngatedProbesPct}%`,
    `matching: withoutRetryCautious ${fm.withoutRetryCautiousPct}% retryGain ${fm.retryGain} retry ${fm.retryPct}%; retryRemoval staging ${fm.removeRetryStagingDrop} promotion ${fm.removeRetryPromotionDrop} contam ${fm.removeRetryContamReduction} heldOut ${fm.removeRetryHeldOutGain}; addRetry pending ${fm.addRetryPendingIncrease} accuracy ${fm.addRetryAccuracyDecrease}; unmatched ${fm.unmatchedSharePct}% regex ${fm.regexCorePct}/${fm.regexHeldOutPct}% permissiveGain ${fm.permissiveStageGain}`,
    `planTyped: refresh ${pt.cautiousRefreshCorrect}/${pt.literalRefreshCorrect} of ${pt.refreshTotal} (${pt.cautiousRefreshPct}/${pt.literalRefreshPct}%) strict ${pt.cautiousStrictPct}/${pt.literalStrictPct}% drops ${pt.cautiousStrictDropPp}/${pt.literalStrictDropPp}; ruleShare ${pt.cautiousRuleSharePct}/${pt.literalRuleSharePct}%; contam controlled ${pt.controlledMaxContamPct}% core ${pt.coreMaxContamPct}% heldOut ${pt.heldOutExposedPct}%; heldOut gains ${pt.heldOutCautiousGainPp}/${pt.heldOutLiteralGainPp} strictGain ${pt.heldOutStrictGainOverRefresh}; completed ${pt.completedPct}% resolve ${pt.cautiousResolvePct}/${pt.literalResolvePct}%`,
    `heldOutDetail: staged ${hd.stagedCautiousPct}/${hd.stagedLiteralPct}% promoted ${hd.promotedCautiousPct}/${hd.promotedLiteralPct}% discarded ${hd.discardedCautiousPct}/${hd.discardedLiteralPct}% controls ${hd.controlsCommittedCautiousPct}/${hd.controlsCommittedLiteralPct}%`,
    `secondModel: transferred ${sm.transferred} missing ${sm.missing} (${sm.transferPct}%) cautiousGain ${sm.cautiousGainPp} controlDelta ${sm.controlDeltaPp} retryGap ${sm.retryGapPp}`,
    `classifier: statements ${cl.statementSum} truePositives ${cl.truePositiveSum} accuracy ${cl.accuracyPct}% auroc ${cl.auroc} [${cl.aurocLow},${cl.aurocHigh}] advantages ${cl.advantageTruth}/${cl.advantageStore} overCommit ${cl.overCommitPct}% correctionSupport ${cl.correctionSupport} spread ${cl.aurocSpread}`,
    `judge: alt ${j.altPct}% human ${j.humanPct}% [${j.humanWilsonLow},${j.humanWilsonHigh}] stricter ${j.stricterSharePct}%`,
    `products: mem0 exposed ${pr.mem0ExposedPct}% final ${pr.mem0FinalPct}%; graphiti exposed ${pr.graphitiExposedPct}% final ${pr.graphitiFinalPct}%; gap ${pr.finalGapPp} marginal ${pr.exposedMarginalPct}%`,
    `replay: episodes ${rp.episodes} atRisk ${rp.atRiskEpisodes} cameTrue ${rp.cameTrueEpisodes}; literalUngated pending ${rp.literalUngated.pendingPct}% endContam ${rp.literalUngated.endContaminatedPct}% endCorrect ${rp.literalUngated.endCorrectPct}% cameTrue ${rp.literalUngated.cameTrueCorrect}; literalGated pending ${rp.literalGated.pendingPct}% endCorrect ${rp.literalGated.endCorrectPct}%; cautiousGated staged ${rp.cautiousGated.staged} endCorrect ${rp.cautiousGated.endCorrectPct}% cameTrue ${rp.cautiousGated.cameTrueCorrect}; planTyped endCorrect ${rp.planTyped.endCorrectPct}% unresolved ${rp.planTypedUnresolved} strict ${rp.planTypedStrictCorrect} refresh ${rp.planTypedRefreshCorrect}; gap ${rp.literalPendingGapPp} accuracyGain ${rp.literalAccuracyGainPp}; coverage staged ${rp.cautiousStagedCount}/${rp.literalStagedCount} conditional ${rp.cautiousConditionalPct}/${rp.literalConditionalPct}%`,
    `dataset splits reconcile: ${status(v.datasetSplitsAndAuditReconcile)}`,
    `literal ungated pending contamination high: ${status(v.literalUngatedPendingContaminationHigh)}`,
    `gate removes pending contamination: ${status(v.gateRemovesPendingContamination)}`,
    `gate removes core at-end contamination: ${status(v.gateRemovesCoreAtEndContamination)}`,
    `held-out replicates gates and gains: ${status(v.heldOutReplicatesGatesAndGains)}`,
    `core accuracy moves literal worst to best: ${status(v.coreAccuracyMovesLiteralWorstToBest)}`,
    `held-out improvements outnumber regressions: ${status(v.heldOutImprovementsOutnumberRegressions)}`,
    `auxiliary change gains and controls hold: ${status(v.auxiliaryChangeGainsAndControlsHold)}`,
    `hedge curve tracks wording and gate holds: ${status(v.hedgeCurveTracksWordingAndGateHolds)}`,
    `promotion degrades with indirect wording: ${status(v.promotionDegradesWithIndirectWording)}`,
    `field matching is the bottleneck: ${status(v.fieldMatchingIsTheBottleneck)}`,
    `plan-typed masks without resolving: ${status(v.planTypedMasksWithoutResolving)}`,
    `second model family transfers: ${status(v.secondModelFamilyTransfers)}`,
    `classifier outperforms direct questions: ${status(v.classifierOutperformsDirectQuestions)}`,
    `classifier errors favor over-commit: ${status(v.classifierErrorsFavorOverCommit)}`,
    `judge validation bounded and strict: ${status(v.judgeValidationBoundedAndStrict)}`,
    `products expose unresolved plans: ${status(v.productsExposeUnresolvedPlans)}`,
    `overhead remains small: ${status(v.overheadRemainsSmall)}`,
    `replay gate removes pending while accuracy hidden: ${status(v.replayGateRemovesPendingWhileAccuracyHidden)}`,
    `replay field coverage limits gate: ${status(v.replayFieldCoverageLimitsGate)}`,
    `replay plan-typed masks without resolving: ${status(v.replayPlanTypedMasksWithoutResolving)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

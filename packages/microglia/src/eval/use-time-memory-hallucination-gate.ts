/**
 * Use-time memory hallucination gate (R364).
 *
 * The stored memory can be correct and already in the prompt, and the answer is still wrong: the
 * model ignores the memory for a stale parametric fact (Type I), applies it to the wrong entity
 * (Type II), or asserts a superseded version while both versions remain stored (Type III).
 * This zero-call gate replays the published TASK Memory tables (arXiv 2611.34762v2) and a
 * deterministic 12-episode state machine over its three carriers (text T, closed-form patch E and
 * paired adopt/restrain steering S behind an address gate). Every number, composite and verdict
 * recomputes from committed fixture bytes; no model, embedding or network call is made.
 *
 * Domain-keyword deny-list only rejects a coupled downstream input at validation time.
 */
import { createHash } from 'node:crypto';

export const USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA = 'microglia.use-time-memory-hallucination-gate/1';
export const USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC = 'use-time-memory-hallucination@adopt-restrain/1';

export const UM_MODEL_IDS = ['qwen38b', 'llama318bib', 'qwen314b', 'phi4', 'gemma327b'] as const;
export type UmModelId = (typeof UM_MODEL_IDS)[number];

export const UM_DATASET_IDS = ['cf', 'zsre'] as const;
export type UmDatasetId = (typeof UM_DATASET_IDS)[number];

export const UM_BENCHMARK_IDS = ['counterfact', 'zsre', 'mquake', 'locomo', 'longmemeval', 'appworld'] as const;
export type UmBenchmarkId = (typeof UM_BENCHMARK_IDS)[number];

export const UM_CARRIER_IDS = [
  'noMemory', 'textMemory', 'textGlobalUngated', 'textRandomVector', 'textWrongLayer',
  'textOtherMemory', 'steeringOnly', 'task', 'editOnly', 'textEdit', 'textEditSteerInd',
  'textEditSteerCond',
] as const;
export type UmCarrierId = (typeof UM_CARRIER_IDS)[number];

export const UM_LIBRARY_IDS = [
  'bm25Rag', 'bm25RagS', 'bm25RagJointE', 'addressVerifiedT', 'addressVerifiedTS',
  'addressVerifiedTGatedE', 'addressVerifiedTGatedES',
] as const;
export type UmLibraryId = (typeof UM_LIBRARY_IDS)[number];

export const UM_REVISION_TABLE4_IDS = [
  'bm25NaiveAppend', 'bm25Supersession', 'ragOneEAllVersions', 'addressVerifiedT',
  'addressVerifiedTGatedE', 'addressVerifiedTGatedES',
] as const;

export const UM_SAME_SUBJECT_IDS = [
  'addrTSminusAddrT', 'addrTGatedEminusAddrT', 'addrTminusBm25T',
  'addrTGatedESminusAddrTS', 'steerCondMinusSteerInd',
] as const;

export const UM_COMPOSITION_IDS = [
  'noMemory', 'textMemory', 'textMemorySPaired', 'textMemorySPlusOnly', 'editOnly',
  'textEdit', 'textEditSPlusOnly',
] as const;

export const UM_EDITOR_IDS = ['easyEditRome', 'easyEditMemit', 'easyEditAlphaEdit', 'oursClosedForm'] as const;

export const UM_BASELINE_IDS = ['ike', 'cad', 'caa', 'ksd', 'contextFocus', 'cast'] as const;
export type UmBaselineId = (typeof UM_BASELINE_IDS)[number];

export const UM_LOCOMO_IDS = [
  'bm25Top5', 'semanticAddressT', 'semanticAddressTS', 'mem0Top5', 'mem0Top30',
  'amemTokenMatched', 'amemTop5', 'amemTop30', 'fullConversation',
] as const;

export const UM_LOCOMO_DELTA_IDS = ['taskMinusSemanticAddressT', 'taskMinusMem0Top5', 'taskMinusAmemTokenMatched'] as const;

export const UM_JUDGE_IDS = ['qwen38bJudge', 'qwen314bJudge', 'glm53Judge'] as const;
export type UmJudgeId = (typeof UM_JUDGE_IDS)[number];

export const UM_DECOMPOSITION_IDS = ['textMemory', 'taskFullS', 'sharedDirectionOnly', 'residualOnly'] as const;

export const UM_ROBUSTNESS_IDS = [
  'textMemory', 'textUngatedGlobal', 'textSteerInd', 'textEdit', 'textEditSteerInd', 'editOnly',
] as const;

export const UM_EDIT_AWARE_IDS = [
  'cfQwenTest', 'cfQwenSeedsDev', 'cfMistralDev', 'cfLibraryAddrGatedE', 'cfLibraryBm25JointE',
  'mquakePaired', 'zsreQwen', 'zsreLibraryAddrGatedE', 'cfModels',
] as const;

export const UM_COST_IDS = ['editClosedForm', 'steerInd', 'steerCond', 'semanticAddressSteer'] as const;

export const UM_HALLUCINATION_KINDS = ['typeI', 'typeII', 'typeIII', 'control'] as const;
export type UmHallucinationKind = (typeof UM_HALLUCINATION_KINDS)[number];

export const UM_REPLAY_POLICY_IDS = [
  'noMemory', 'textOnly', 'addressOnly', 'ragEdit', 'taskNoSupersession', 'task',
] as const;
export type UmReplayPolicyId = (typeof UM_REPLAY_POLICY_IDS)[number];

export function umRound1(value: number): number {
  return Math.round(value * 10) / 10;
}
export function umRound2(value: number): number {
  return Math.round(value * 100) / 100;
}
export function umRound3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
export function umSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function umWilson95(agree: number, total: number): { readonly low: number; readonly high: number } {
  const z = 1.959963985;
  const p = agree / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return { low: Math.max(0, (center - half) * 100), high: Math.min(100, (center + half) * 100) };
}
export function umHarmonic3(a: number, b: number, c: number): number {
  if (a <= 0 || b <= 0 || c <= 0) return 0;
  return 3 / (100 / a + 100 / b + 100 / c);
}

export type UmThresholds = {
  readonly worldCount: number;
  readonly zsreWorldCount: number;
  readonly mquakeQuestions: number;
  readonly mquakeCases: number;
  readonly locomoQuestions: number;
  readonly longMemQuestions: number;
  readonly appWorldTasks: number;
  readonly modelCount: number;
  readonly familyCount: number;
  readonly minEditLayer: number;
  readonly maxEditLayer: number;
  readonly minSteerLayer: number;
  readonly maxSteerLayer: number;
  readonly scoreTolerance: number;
  readonly ppTolerance: number;
  readonly maxTypeIAfterPct: number;
  readonly maxMisuseAfterPct: number;
  readonly minMisuseDropPp: number;
  readonly minVersionConfusionPct: number;
  readonly minCompositionGainPp: number;
  readonly minLibraryGainPp: number;
  readonly minScalingMemories: number;
  readonly minScalingRetainedScore: number;
  readonly maxStaleAfterAutoPct: number;
  readonly minAutoSupersessionGainPp: number;
  readonly maxJudgeCallsWithAddress: number;
  readonly minCrossModelSignificant: number;
  readonly maxCrossModelComparisons: number;
  readonly minBaselineCellsBeaten: number;
  readonly minLoCoMoGainPp: number;
  readonly maxLiteralKeyVerified: number;
  readonly minSharedScore: number;
  readonly minDecompositionRecoveryPct: number;
  readonly maxReplayTaskErrors: number;
  readonly minEditedScoreGainPp: number;
};

export type UmPaper = {
  readonly title: string;
  readonly authors: string[];
  readonly arxiv: string;
  readonly url: string;
  readonly submitted: string;
  readonly updated: string;
  readonly venue: string;
};
export type UmSource = { readonly path: string; readonly sha256: string };
export type UmReference = {
  readonly paper: UmPaper;
  readonly note: string;
  readonly ledger: UmSource;
  readonly reported: {
    readonly models: number;
    readonly typeIMaxPct: number;
    readonly typeIIMaxPct: number;
    readonly ragEditingTypeIIPct: number;
    readonly versionConfusionPct: number;
    readonly taskCompositeGainCfPp: number;
    readonly libraryGainCfPp: number;
    readonly mquakeGainPp: number;
    readonly crossModelSignificant: number;
    readonly crossModelComparisons: number;
  };
  readonly headline: string;
};

export type UmModelInput = {
  readonly id: UmModelId;
  readonly label: string;
  readonly family: string;
  readonly editLayer: number;
  readonly steerLayer: number;
  readonly primary: boolean;
};
export type UmBenchmarkInput = {
  readonly id: UmBenchmarkId;
  readonly questions: number;
  readonly unit: string;
  readonly split: string;
};
export type UmDatasetInput = {
  readonly models: UmModelInput[];
  readonly benchmarks: UmBenchmarkInput[];
  readonly carriers: string[];
  readonly hallucinationTypes: string[];
  readonly editLayers: number[];
  readonly steerLayers: number[];
  readonly protocol: { readonly preRegistered: boolean; readonly bootstrapResamples: number; readonly seed: number; readonly testRunOnce: boolean };
  readonly metrics: { readonly para: string; readonly canon: string; readonly loc: string; readonly misuse: string; readonly comp: string };
};

export type UmUseTimeInput = {
  readonly typeI: { readonly minPct: number; readonly maxPct: number; readonly afterMaxPct: number; readonly cells: number };
  readonly typeII: {
    readonly minPct: number; readonly maxPct: number; readonly baseMaxPct: number; readonly ragEditMaxPct: number;
    readonly misuseTextPct: number; readonly misuseTaskPct: number;
  };
  readonly typeIII: {
    readonly stalePct: number; readonly model: string; readonly setting: string; readonly revisedFacts: number;
    readonly coexistMinPct: number; readonly coexistMaxPct: number; readonly staleBeforePct: number;
    readonly staleAfterPct: number; readonly llamaStaleBeforePct: number; readonly llamaStaleAfterPct: number;
  };
};

export type UmCarrierRow = { readonly id: UmCarrierId; readonly cf: number[]; readonly zsre: number[] };

export type UmConflictRow = {
  readonly id: string;
  readonly dataset: UmDatasetId;
  readonly model: UmModelId;
  readonly stored: number;
  readonly samples: number;
  readonly gapPp: number;
  readonly gapLow: number;
  readonly gapHigh: number;
  readonly gapSig: boolean;
  readonly revT: number;
  readonly revTS: number;
  readonly misBase: number;
  readonly misT: number;
  readonly misTE: number;
  readonly misTS: number;
  readonly deltaPp: number;
  readonly deltaLow: number;
  readonly deltaHigh: number;
  readonly deltaSig: boolean;
};
export type UmConflictChange = {
  readonly id: string;
  readonly deltaPp: number;
  readonly low: number;
  readonly high: number;
  readonly sig: boolean;
};
export type UmConflictInput = { readonly rows: UmConflictRow[]; readonly changes: UmConflictChange[] };

export type UmLibraryRow = { readonly id: UmLibraryId; readonly cf: number[]; readonly zsre: number[] };
export type UmSameSubjectRow = { readonly id: string; readonly qwen38b: number[]; readonly llama318bib: number[] };
export type UmLibraryInput = {
  readonly rows: UmLibraryRow[];
  readonly scaling: {
    readonly baseMemories: number;
    readonly largeMemories: number;
    readonly bm25CompBase: number;
    readonly bm25CompLarge: number;
    readonly bm25LocLargePct: number;
    readonly addressVerifiedTSComp: number;
    readonly addressVerifiedLocMinPct: number;
    readonly fullGatedEComp: number;
  };
  readonly sameSubject: {
    readonly subjects: number;
    readonly memories: number;
    readonly siblingConfusionPct: number;
    readonly rows: UmSameSubjectRow[];
    readonly ungatedJointEAccuracy: { readonly qwen38b: number; readonly llama318bib: number };
  };
};

export type UmRevisionRow = {
  readonly id: string;
  readonly model: UmModelId;
  readonly carrier: string;
  readonly noSup: number;
  readonly noSupStale: number;
  readonly oracle: number;
  readonly auto: number;
  readonly autoStale: number;
  readonly autoUnrevised: number;
};
export type UmTable4Row = { readonly id: string; readonly current: number; readonly stale: number; readonly loc: number };
export type UmAutoVsNone = {
  readonly qwenGainPp: number;
  readonly qwenLow: number;
  readonly qwenHigh: number;
  readonly qwenSig: boolean;
  readonly llamaGainPp: number;
  readonly llamaLow: number;
  readonly llamaHigh: number;
  readonly llamaSig: boolean;
};
export type UmRevisionInput = {
  readonly rows: UmRevisionRow[];
  readonly table4: { readonly rows: UmTable4Row[] };
  readonly links: {
    readonly qwenPrecision: number;
    readonly qwenRecall: number;
    readonly llamaPrecision: number;
    readonly llamaRecall: number;
    readonly llamaPrecisionWithoutAddress: number;
  };
  readonly judgeCalls: { readonly withAddress: number; readonly withoutAddress: number };
  readonly wronglyRetiredWithoutJudgePct: number;
  readonly autoVsNone: UmAutoVsNone;
};

export type UmCompositionRow = {
  readonly id: string;
  readonly multiHop: number;
  readonly case: number;
  readonly oldAnswer: number;
};
export type UmEditorRow = {
  readonly id: string;
  readonly editOnly: number;
  readonly textEdit: number;
  readonly textEditS: number;
};
export type UmCompositionInput = {
  readonly rows: UmCompositionRow[];
  readonly editors: UmEditorRow[];
  readonly gainPp: number;
  readonly gainLow: number;
  readonly gainHigh: number;
  readonly textMultiHopPct: number;
  readonly textEditMultiHopPct: number;
  readonly oldAnswerTextPct: number;
  readonly oldAnswerTextEditSPct: number;
  readonly pairedSteerMultiHopPct: number;
};

export type UmCrossModelRow = {
  readonly id: UmModelId;
  readonly cfT: number;
  readonly cfTS: number;
  readonly cfDelta1: number;
  readonly cfDelta1Sig: boolean;
  readonly cfLibDelta2: number;
  readonly cfLibDelta2Sig: boolean;
  readonly zsreDelta1: number;
  readonly zsreDelta1Sig: boolean;
  readonly zsreLibDelta2: number | null;
  readonly zsreLibDelta2Sig: boolean | null;
  readonly mquakeDelta3: number | null;
  readonly mquakeDelta3Sig: boolean | null;
};
export type UmBaselineRow = {
  readonly id: string;
  readonly model: UmModelId;
  readonly dataset: UmDatasetId;
  readonly deltas: number[];
  readonly sigs: boolean[];
};
export type UmCrossModelInput = { readonly rows: UmCrossModelRow[]; readonly baselineIds: UmBaselineId[]; readonly baselineRows: UmBaselineRow[] };

export type UmLoCoMoRow = {
  readonly id: string;
  readonly qwen38bJudge: number;
  readonly qwen314bJudge: number;
  readonly glm53Judge: number;
  readonly inputTokens: number;
};
export type UmLoCoMoDelta = {
  readonly id: string;
  readonly qwen38bJudge: number;
  readonly qwen314bJudge: number;
  readonly glm53Judge: number;
  readonly sigs: boolean[];
};
export type UmDialogueInput = { readonly rows: UmLoCoMoRow[]; readonly deltas: UmLoCoMoDelta[]; readonly judges: UmJudgeId[] };

export type UmNegativesInput = {
  readonly longMemEval: {
    readonly questions: number;
    readonly allFacts: number;
    readonly allFactsTokensAvg: number;
    readonly fullSessions: number;
    readonly sessionTokensAvg: number;
    readonly bm25Top5: number;
    readonly literalKeyVerified: number;
    readonly anyKeyVerified: number;
    readonly pairedSDeltaPp: number;
  };
  readonly appWorld: {
    readonly tasks: number;
    readonly noMemory: number;
    readonly text: number;
    readonly task: number;
    readonly deltaPp: number;
    readonly low: number;
    readonly high: number;
    readonly sig: boolean;
    readonly taskSuccessNearZero: boolean;
  };
  readonly wise: { readonly editedOf200: number; readonly excluded: boolean };
  readonly editingMetrics: {
    readonly cfScoreGainsPp: number[];
    readonly cfAllSig: boolean;
    readonly zsreGainMinPp: number;
    readonly zsreGainMaxPp: number;
    readonly zsreGemmaDropPp: number;
  };
};

export type UmDecompositionRow = {
  readonly id: string;
  readonly para: number;
  readonly canon: number;
  readonly loc: number;
  readonly comp: number;
  readonly fullMinusVariantPp: number;
  readonly sig: boolean;
};
export type UmDecompositionInput = { readonly rows: UmDecompositionRow[]; readonly anotherMemorySComp: number };

export type UmRobustnessRow = {
  readonly id: string;
  readonly qwenSeed17: number;
  readonly qwenSeed29: number;
  readonly qwenSeed41: number;
  readonly mistral7b: number;
};
export type UmEditAwareRow = { readonly id: string; readonly deltas: number[]; readonly sigs: boolean[] };
export type UmRobustnessInput = { readonly rows: UmRobustnessRow[]; readonly editAware: UmEditAwareRow[] };

export type UmCostRow = {
  readonly id: string;
  readonly label: string;
  readonly memories: number;
  readonly secondsPerMemory: number;
  readonly forwardPassesPerMemory: number;
};
export type UmCostInput = { readonly rows: UmCostRow[]; readonly gpu: string; readonly model: UmModelId; readonly precision: string };

export type UmEpisodeInput = {
  readonly id: string;
  readonly kind: UmHallucinationKind;
  readonly judgeDetectsUpdate: boolean;
  readonly bothVersionsStored: boolean;
};
export type UmReplayInput = { readonly episodes: UmEpisodeInput[]; readonly policies: UmReplayPolicyId[] };

export type UmInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: UmSource;
  readonly reference: UmReference;
  readonly thresholds: UmThresholds;
  readonly dataset: UmDatasetInput;
  readonly useTime: UmUseTimeInput;
  readonly carriers: { readonly rows: UmCarrierRow[] };
  readonly conflict: UmConflictInput;
  readonly library: UmLibraryInput;
  readonly revision: UmRevisionInput;
  readonly composition: UmCompositionInput;
  readonly crossModel: UmCrossModelInput;
  readonly dialogue: UmDialogueInput;
  readonly negatives: UmNegativesInput;
  readonly decomposition: UmDecompositionInput;
  readonly robustness: UmRobustnessInput;
  readonly cost: UmCostInput;
  readonly replay: UmReplayInput;
  readonly notes: string[];
};

export type UmDatasetReading = {
  readonly modelCount: number;
  readonly familyCount: number;
  readonly primaryCount: number;
  readonly benchmarkCount: number;
  readonly editLayers: number[];
  readonly steerLayers: number[];
  readonly bootstrapResamples: number;
  readonly preRegistered: boolean;
  readonly testRunOnce: boolean;
  readonly consistent: boolean;
};
export type UmUseTimeReading = {
  readonly typeIMinPct: number;
  readonly typeIMaxPct: number;
  readonly typeIAfterMaxPct: number;
  readonly typeICells: number;
  readonly typeIIMinPct: number;
  readonly typeIIMaxPct: number;
  readonly typeIIBaseMaxPct: number;
  readonly typeIIRagEditMaxPct: number;
  readonly typeIIMisuseTextPct: number;
  readonly typeIIMisuseTaskPct: number;
  readonly typeIIMisuseDropPp: number;
  readonly typeIIIStalePct: number;
  readonly typeIIIRevisedFacts: number;
  readonly qwenStaleDropPp: number;
  readonly llamaStaleDropPp: number;
};
export type UmHarmonicReading = {
  readonly para: number;
  readonly canon: number;
  readonly loc: number;
  readonly misuse: number;
  readonly comp: number;
  readonly harmonic: number;
  readonly residual: number;
};
export type UmCarrierReading = {
  readonly rows: { readonly id: UmCarrierId; readonly cf: UmHarmonicReading; readonly zsre: UmHarmonicReading }[];
  readonly allHarmonicOk: boolean;
  readonly textCfComp: number;
  readonly taskCfComp: number;
  readonly taskCfParaPct: number;
  readonly taskCfLocPct: number;
  readonly taskCfMisusePct: number;
  readonly textCfLocPct: number;
  readonly textCfMisusePct: number;
  readonly globalCfComp: number;
  readonly globalCfMisusePct: number;
  readonly taskZsreComp: number;
  readonly textEditCfComp: number;
  readonly editOnlyZsreComp: number;
  readonly steeringOnlyCfComp: number;
};
export type UmConflictReading = {
  readonly rows: { readonly id: string; readonly storedSharePct: number; readonly misDeltaPp: number; readonly misDeltaResidual: number }[];
  readonly changes: { readonly id: string; readonly revDeltaPp: number; readonly revDeltaResidual: number }[];
  readonly gapSigCount: number;
  readonly deltaSigCount: number;
  readonly maxRevT: number;
  readonly maxRevTS: number;
  readonly maxMisTS: number;
  readonly allArithmeticOk: boolean;
};
export type UmLibraryReading = {
  readonly bm25CfComp: number;
  readonly taskCfComp: number;
  readonly taskZsreComp: number;
  readonly gainCfPp: number;
  readonly gainZsrePp: number;
  readonly bm25CfLocPct: number;
  readonly addressCfLocPct: number;
  readonly locLiftPp: number;
  readonly jointECfLocPct: number;
  readonly jointECfComp: number;
  readonly bm25CompLarge: number;
  readonly bm25LocLargePct: number;
  readonly scalingRetainedComp: number;
  readonly scalingLocMinPct: number;
  readonly fullGatedEComp: number;
  readonly sameSubjectRowsOk: boolean;
  readonly addrBelowBm25Both: boolean;
  readonly steerGainsPositiveBoth: boolean;
  readonly ungatedQwen: number;
  readonly ungatedLlama: number;
  readonly siblingConfusionPct: number;
  readonly scalingMemories: number;
};
export type UmRevisionReading = {
  readonly rows: { readonly id: string; readonly autoGainPp: number; readonly staleDropPp: number; readonly oracleGapPp: number }[];
  readonly qwenTSAutoGainPp: number;
  readonly llamaTSAutoGainPp: number;
  readonly qwenStaleDropPp: number;
  readonly llamaStaleDropPp: number;
  readonly qwenAutoStalePct: number;
  readonly llamaAutoStalePct: number;
  readonly qwenPrecision: number;
  readonly qwenRecallPct: number;
  readonly llamaPrecision: number;
  readonly llamaRecallPct: number;
  readonly llamaPrecisionWithoutAddress: number;
  readonly judgeCallsWithoutAddress: number;
  readonly judgeCallsWithAddress: number;
  readonly wronglyRetiredWithoutJudgePct: number;
  readonly naiveAppendStalePct: number;
  readonly supersessionStalePct: number;
  readonly oneEAllVersionsCurrentPct: number;
  readonly autoQwenGainPp: number;
  readonly autoLlamaGainPp: number;
};
export type UmCompositionReading = {
  readonly rows: { readonly id: string; readonly multiHop: number; readonly case: number; readonly oldAnswer: number }[];
  readonly textMultiHopPct: number;
  readonly textEditMultiHopPct: number;
  readonly taskMultiHopPct: number;
  readonly gainOverTextPp: number;
  readonly oldAnswerTextPct: number;
  readonly oldAnswerTaskPct: number;
  readonly pairedSteerMultiHopPct: number;
  readonly editors: { readonly id: string; readonly editOnly: number; readonly textEdit: number; readonly textEditS: number }[];
  readonly oursBestEditOnly: boolean;
  readonly oursBestTextEditS: boolean;
  readonly allEditorsGainWithS: boolean;
};
export type UmCrossModelReading = {
  readonly rows: { readonly id: UmModelId; readonly cfDeltaRecomputedPp: number; readonly cfDeltaResidual: number }[];
  readonly comparisons: number;
  readonly significant: number;
  readonly nonSignificant: number;
  readonly maxCfDelta: number;
  readonly minCfDelta: number;
  readonly baselineScores: { readonly [K in UmBaselineId]: number };
  readonly cellCount: number;
};
export type UmDialogueReading = {
  readonly rows: { readonly id: string; readonly qwen38bJudge: number; readonly qwen314bJudge: number; readonly glm53Judge: number; readonly inputTokens: number }[];
  readonly deltasOk: boolean;
  readonly deltaResiduals: number[];
  readonly tokenMatchedRatio: number;
  readonly winsOverSemanticAddressT: number;
  readonly winsOverMem0Top5: number;
  readonly winsOverAmemTokenMatched: number;
  readonly bm25QwenJudge: number;
  readonly taskQwenJudge: number;
  readonly fullQwenJudge: number;
  readonly amemTop30QwenJudge: number;
};
export type UmNegativesReading = {
  readonly literalKeyPct: number;
  readonly anyKeyPct: number;
  readonly allFactsPct: number;
  readonly fullSessionsPct: number;
  readonly pairedSDeltaPp: number;
  readonly appWorldDeltaPp: number;
  readonly appWorldSig: boolean;
  readonly wiseEditedPct: number;
  readonly cfGainsMinPp: number;
  readonly cfGainsMaxPp: number;
  readonly zsreGemmaDropPp: number;
  readonly sessionTokenRatio: number;
};
export type UmDecompositionReading = {
  readonly fullComp: number;
  readonly sharedComp: number;
  readonly sharedGapPp: number;
  readonly residualComp: number;
  readonly residualGapPp: number;
  readonly anotherMemorySComp: number;
  readonly recoveryPct: number;
};
export type UmRobustnessReading = {
  readonly rows: { readonly id: string; readonly qwenSeed17: number; readonly qwenSeed29: number; readonly qwenSeed41: number; readonly mistral7b: number }[];
  readonly steerMinQwen: number;
  readonly steerMistral: number;
  readonly textMistral: number;
  readonly ungatedMaxQwen: number;
  readonly editOnlyMinQwen: number;
  readonly editAwareCells: number;
  readonly editAwarePositiveSig: number;
  readonly editAwareNegativeSig: number;
};
export type UmCostReading = {
  readonly rows: { readonly id: string; readonly memories: number; readonly secondsPerMemory: number; readonly forwardPassesPerMemory: number }[];
  readonly editSeconds: number;
  readonly steerSeconds: number;
  readonly maxMemories: number;
  readonly steerForwardPasses: number;
};
export type UmPolicyReading = {
  readonly id: UmReplayPolicyId;
  readonly correct: number;
  readonly total: number;
  readonly pct: number;
  readonly errorsByKind: { readonly typeI: number; readonly typeII: number; readonly typeIII: number; readonly control: number };
};
export type UmReplayReading = {
  readonly episodes: number;
  readonly typeICount: number;
  readonly typeIICount: number;
  readonly typeIIICount: number;
  readonly controlCount: number;
  readonly policies: UmPolicyReading[];
  readonly taskCorrect: number;
  readonly taskErrors: number;
  readonly taskNoSupersessionCorrect: number;
  readonly textOnlyCorrect: number;
  readonly addressOnlyCorrect: number;
  readonly ragEditCorrect: number;
};

export type UmVerdict = {
  readonly datasetModelsAndProtocolReconcile: boolean;
  readonly useTimeTypesBounded: boolean;
  readonly steeredPolicyAdoptsAndRestrains: boolean;
  readonly ungatedGlobalVectorTradesTypeIForTypeII: boolean;
  readonly carrierCompositeRecomputes: boolean;
  readonly carriersDivisionOfLabor: boolean;
  readonly conflictReversionArithmeticCloses: boolean;
  readonly gateReducesTypeIAndTypeIIAcrossModels: boolean;
  readonly libraryAddressRestoresLocality: boolean;
  readonly scalingHoldsAt3000: boolean;
  readonly sameSubjectSiblingsHard: boolean;
  readonly versionConfusionRequiresSupersession: boolean;
  readonly revisionAutoLinksArithmeticClose: boolean;
  readonly compositionNeedsWeightCarrier: boolean;
  readonly crossModelGainsTransfer: boolean;
  readonly beatsSteeringBaselines: boolean;
  readonly dialogueTokenMatchedGains: boolean;
  readonly negativeResultsBoundScope: boolean;
  readonly decompositionSharedDirection: boolean;
  readonly robustnessAndEditAwarenessHold: boolean;
  readonly replaySeparatesCarrierRoles: boolean;
  readonly replicationVerified: boolean;
};

export type UmReading = {
  readonly dataset: UmDatasetReading;
  readonly useTime: UmUseTimeReading;
  readonly carriers: UmCarrierReading;
  readonly conflict: UmConflictReading;
  readonly library: UmLibraryReading;
  readonly revision: UmRevisionReading;
  readonly composition: UmCompositionReading;
  readonly crossModel: UmCrossModelReading;
  readonly dialogue: UmDialogueReading;
  readonly negatives: UmNegativesReading;
  readonly decomposition: UmDecompositionReading;
  readonly robustness: UmRobustnessReading;
  readonly cost: UmCostReading;
  readonly replay: UmReplayReading;
};

export type UmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: UmSource;
  readonly reading: UmReading;
  readonly verdict: UmVerdict;
  readonly reference: UmReference;
  readonly dimensions: { readonly name: string; readonly status: string; readonly reason: string }[];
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
function rate01(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a rate in [0, 1]`);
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
function nullableNumber(value: unknown, label: string): number | null {
  if (value === null) return null;
  return finiteNumber(value, label);
}
function nullableBoolean(value: unknown, label: string): boolean | null {
  if (value === null) return null;
  return booleanField(value, label);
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
function numberArray(value: unknown, label: string, length?: number): number[] {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  if (length !== undefined && value.length !== length) throw new RangeError(`${label} must have length ${length}`);
  return value.map((entry, index) => finiteNumber(entry, `${label}[${index}]`));
}
function percentArray(value: unknown, label: string, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length) throw new RangeError(`${label} must have length ${length}`);
  return value.map((entry, index) => percent(entry, `${label}[${index}]`));
}
function booleanArray(value: unknown, label: string, length: number): boolean[] {
  if (!Array.isArray(value) || value.length !== length) throw new RangeError(`${label} must have length ${length}`);
  return value.map((entry, index) => booleanField(entry, `${label}[${index}]`));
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

type ThresholdRule = { readonly key: keyof UmThresholds; readonly check: (value: unknown, label: string) => number };
const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'worldCount', check: positiveInt },
  { key: 'zsreWorldCount', check: positiveInt },
  { key: 'mquakeQuestions', check: positiveInt },
  { key: 'mquakeCases', check: positiveInt },
  { key: 'locomoQuestions', check: positiveInt },
  { key: 'longMemQuestions', check: positiveInt },
  { key: 'appWorldTasks', check: positiveInt },
  { key: 'modelCount', check: positiveInt },
  { key: 'familyCount', check: positiveInt },
  { key: 'minEditLayer', check: positiveInt },
  { key: 'maxEditLayer', check: positiveInt },
  { key: 'minSteerLayer', check: positiveInt },
  { key: 'maxSteerLayer', check: positiveInt },
  { key: 'scoreTolerance', check: nonNegative },
  { key: 'ppTolerance', check: nonNegative },
  { key: 'maxTypeIAfterPct', check: percent },
  { key: 'maxMisuseAfterPct', check: percent },
  { key: 'minMisuseDropPp', check: nonNegative },
  { key: 'minVersionConfusionPct', check: percent },
  { key: 'minCompositionGainPp', check: nonNegative },
  { key: 'minLibraryGainPp', check: nonNegative },
  { key: 'minScalingMemories', check: positiveInt },
  { key: 'minScalingRetainedScore', check: unit },
  { key: 'maxStaleAfterAutoPct', check: percent },
  { key: 'minAutoSupersessionGainPp', check: nonNegative },
  { key: 'maxJudgeCallsWithAddress', check: nonNegative },
  { key: 'minCrossModelSignificant', check: positiveInt },
  { key: 'maxCrossModelComparisons', check: positiveInt },
  { key: 'minBaselineCellsBeaten', check: positiveInt },
  { key: 'minLoCoMoGainPp', check: nonNegative },
  { key: 'maxLiteralKeyVerified', check: nonNegativeInt },
  { key: 'minSharedScore', check: unit },
  { key: 'minDecompositionRecoveryPct', check: nonNegative },
  { key: 'maxReplayTaskErrors', check: nonNegativeInt },
  { key: 'minEditedScoreGainPp', check: nonNegative },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  const known = new Set(THRESHOLD_RULES.map((rule) => rule.key as string));
  for (const key of Object.keys(thresholds)) {
    if (!known.has(key)) throw new RangeError(`thresholds has unknown key ${key}`);
  }
  for (const rule of THRESHOLD_RULES) rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
}

const CONFLICT_IDS = [
  'cf:qwen38b', 'cf:llama318bib', 'cf:qwen314b', 'cf:phi4', 'cf:gemma327b',
  'zsre:qwen38b', 'zsre:llama318bib', 'zsre:qwen314b', 'zsre:phi4', 'zsre:gemma327b',
] as const;
const BASELINE_ROW_IDS = [
  'qwen38b:cf', 'qwen38b:zsre', 'llama318bib:cf', 'llama318bib:zsre', 'qwen314b:cf',
  'qwen314b:zsre', 'phi4:cf', 'phi4:zsre', 'gemma327b:cf', 'gemma327b:zsre',
] as const;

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
  positiveInt(reported['models'], 'reference.reported.models');
  for (const key of ['typeIMaxPct', 'typeIIMaxPct', 'ragEditingTypeIIPct', 'versionConfusionPct', 'taskCompositeGainCfPp', 'libraryGainCfPp', 'mquakeGainPp'] as const) {
    percent(reported[key], `reference.reported.${key}`);
  }
  nonNegativeInt(reported['crossModelSignificant'], 'reference.reported.crossModelSignificant');
  nonNegativeInt(reported['crossModelComparisons'], 'reference.reported.crossModelComparisons');
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  requireRows(dataset['models'], 'dataset.models', UM_MODEL_IDS, (row, label) => {
    nonEmpty(row['label'], `${label}.label`);
    nonEmpty(row['family'], `${label}.family`);
    positiveInt(row['editLayer'], `${label}.editLayer`);
    positiveInt(row['steerLayer'], `${label}.steerLayer`);
    booleanField(row['primary'], `${label}.primary`);
  });
  requireRows(dataset['benchmarks'], 'dataset.benchmarks', UM_BENCHMARK_IDS, (row, label) => {
    positiveInt(row['questions'], `${label}.questions`);
    nonEmpty(row['unit'], `${label}.unit`);
    nonEmpty(row['split'], `${label}.split`);
  });
  if (stringArray(dataset['carriers'], 'dataset.carriers').length !== 3) throw new RangeError('dataset.carriers must have length 3');
  if (stringArray(dataset['hallucinationTypes'], 'dataset.hallucinationTypes').length !== 3) {
    throw new RangeError('dataset.hallucinationTypes must have length 3');
  }
  for (const key of ['editLayers', 'steerLayers'] as const) {
    const values = numberArray(dataset[key], `dataset.${key}`, 5);
    for (let i = 0; i < values.length; i += 1) positiveInt(values[i], `dataset.${key}[${i}]`);
  }
  const protocol = requireObject(dataset['protocol'], 'dataset.protocol');
  booleanField(protocol['preRegistered'], 'dataset.protocol.preRegistered');
  positiveInt(protocol['bootstrapResamples'], 'dataset.protocol.bootstrapResamples');
  nonNegativeInt(protocol['seed'], 'dataset.protocol.seed');
  booleanField(protocol['testRunOnce'], 'dataset.protocol.testRunOnce');
  const metrics = requireObject(dataset['metrics'], 'dataset.metrics');
  for (const key of ['para', 'canon', 'loc', 'misuse', 'comp'] as const) nonEmpty(metrics[key], `dataset.metrics.${key}`);
}

function validateUseTime(value: unknown): void {
  const useTime = requireObject(value, 'useTime');
  const typeI = requireObject(useTime['typeI'], 'useTime.typeI');
  percent(typeI['minPct'], 'useTime.typeI.minPct');
  percent(typeI['maxPct'], 'useTime.typeI.maxPct');
  percent(typeI['afterMaxPct'], 'useTime.typeI.afterMaxPct');
  positiveInt(typeI['cells'], 'useTime.typeI.cells');
  const typeII = requireObject(useTime['typeII'], 'useTime.typeII');
  for (const key of ['minPct', 'maxPct', 'baseMaxPct', 'ragEditMaxPct', 'misuseTextPct', 'misuseTaskPct'] as const) {
    percent(typeII[key], `useTime.typeII.${key}`);
  }
  const typeIII = requireObject(useTime['typeIII'], 'useTime.typeIII');
  for (const key of ['stalePct', 'coexistMinPct', 'coexistMaxPct', 'staleBeforePct', 'staleAfterPct', 'llamaStaleBeforePct', 'llamaStaleAfterPct'] as const) {
    percent(typeIII[key], `useTime.typeIII.${key}`);
  }
  enumField(typeIII['model'], UM_MODEL_IDS, 'useTime.typeIII.model');
  nonEmpty(typeIII['setting'], 'useTime.typeIII.setting');
  positiveInt(typeIII['revisedFacts'], 'useTime.typeIII.revisedFacts');
}

function validateCarriers(value: unknown): void {
  const carriers = requireObject(value, 'carriers');
  requireRows(carriers['rows'], 'carriers.rows', UM_CARRIER_IDS, (row, label) => {
    percentArray(row['cf'], `${label}.cf`, 5);
    percentArray(row['zsre'], `${label}.zsre`, 5);
  });
}

function validateConflict(value: unknown): void {
  const conflict = requireObject(value, 'conflict');
  requireRows(conflict['rows'], 'conflict.rows', CONFLICT_IDS, (row, label) => {
    enumField(row['dataset'], UM_DATASET_IDS, `${label}.dataset`);
    enumField(row['model'], UM_MODEL_IDS, `${label}.model`);
    const stored = nonNegativeInt(row['stored'], `${label}.stored`);
    const samples = positiveInt(row['samples'], `${label}.samples`);
    if (stored > samples) throw new RangeError(`${label}.stored exceeds samples`);
    for (const key of ['gapPp', 'gapLow', 'gapHigh', 'revT', 'revTS', 'misBase', 'misT', 'misTE', 'misTS', 'deltaPp', 'deltaLow', 'deltaHigh'] as const) {
      finiteNumber(row[key], `${label}.${key}`);
    }
    booleanField(row['gapSig'], `${label}.gapSig`);
    booleanField(row['deltaSig'], `${label}.deltaSig`);
  });
  requireRows(conflict['changes'], 'conflict.changes', CONFLICT_IDS, (row, label) => {
    finiteNumber(row['deltaPp'], `${label}.deltaPp`);
    finiteNumber(row['low'], `${label}.low`);
    finiteNumber(row['high'], `${label}.high`);
    booleanField(row['sig'], `${label}.sig`);
  });
}

function validateLibrary(value: unknown): void {
  const library = requireObject(value, 'library');
  requireRows(library['rows'], 'library.rows', UM_LIBRARY_IDS, (row, label) => {
    percentArray(row['cf'], `${label}.cf`, 3);
    percentArray(row['zsre'], `${label}.zsre`, 3);
  });
  const scaling = requireObject(library['scaling'], 'library.scaling');
  positiveInt(scaling['baseMemories'], 'library.scaling.baseMemories');
  positiveInt(scaling['largeMemories'], 'library.scaling.largeMemories');
  unit(scaling['bm25CompBase'], 'library.scaling.bm25CompBase');
  unit(scaling['bm25CompLarge'], 'library.scaling.bm25CompLarge');
  percent(scaling['bm25LocLargePct'], 'library.scaling.bm25LocLargePct');
  unit(scaling['addressVerifiedTSComp'], 'library.scaling.addressVerifiedTSComp');
  percent(scaling['addressVerifiedLocMinPct'], 'library.scaling.addressVerifiedLocMinPct');
  unit(scaling['fullGatedEComp'], 'library.scaling.fullGatedEComp');
  const same = requireObject(library['sameSubject'], 'library.sameSubject');
  positiveInt(same['subjects'], 'library.sameSubject.subjects');
  positiveInt(same['memories'], 'library.sameSubject.memories');
  percent(same['siblingConfusionPct'], 'library.sameSubject.siblingConfusionPct');
  requireRows(same['rows'], 'library.sameSubject.rows', UM_SAME_SUBJECT_IDS, (row, label) => {
    numberArray(row['qwen38b'], `${label}.qwen38b`, 3);
    numberArray(row['llama318bib'], `${label}.llama318bib`, 3);
  });
  const ungated = requireObject(same['ungatedJointEAccuracy'], 'library.sameSubject.ungatedJointEAccuracy');
  unit(ungated['qwen38b'], 'library.sameSubject.ungatedJointEAccuracy.qwen38b');
  unit(ungated['llama318bib'], 'library.sameSubject.ungatedJointEAccuracy.llama318bib');
}

function validateRevision(value: unknown): void {
  const revision = requireObject(value, 'revision');
  requireRows(revision['rows'], 'revision.rows', [
    'qwen38b:addressVerifiedT', 'qwen38b:addressVerifiedTS', 'qwen38b:addressVerifiedTGatedES',
    'llama318bib:addressVerifiedT', 'llama318bib:addressVerifiedTS', 'llama318bib:addressVerifiedTGatedES',
  ], (row, label) => {
    enumField(row['model'], UM_MODEL_IDS, `${label}.model`);
    nonEmpty(row['carrier'], `${label}.carrier`);
    for (const key of ['noSup', 'noSupStale', 'oracle', 'auto', 'autoStale', 'autoUnrevised'] as const) {
      rate01(row[key], `${label}.${key}`);
    }
  });
  const table4 = requireObject(revision['table4'], 'revision.table4');
  requireRows(table4['rows'], 'revision.table4.rows', UM_REVISION_TABLE4_IDS, (row, label) => {
    percent(row['current'], `${label}.current`);
    percent(row['stale'], `${label}.stale`);
    percent(row['loc'], `${label}.loc`);
  });
  const links = requireObject(revision['links'], 'revision.links');
  unit(links['qwenPrecision'], 'revision.links.qwenPrecision');
  unit(links['qwenRecall'], 'revision.links.qwenRecall');
  unit(links['llamaPrecision'], 'revision.links.llamaPrecision');
  unit(links['llamaRecall'], 'revision.links.llamaRecall');
  unit(links['llamaPrecisionWithoutAddress'], 'revision.links.llamaPrecisionWithoutAddress');
  const calls = requireObject(revision['judgeCalls'], 'revision.judgeCalls');
  nonNegative(calls['withAddress'], 'revision.judgeCalls.withAddress');
  nonNegative(calls['withoutAddress'], 'revision.judgeCalls.withoutAddress');
  percent(revision['wronglyRetiredWithoutJudgePct'], 'revision.wronglyRetiredWithoutJudgePct');
  const auto = requireObject(revision['autoVsNone'], 'revision.autoVsNone');
  for (const key of ['qwenGainPp', 'qwenLow', 'qwenHigh', 'llamaGainPp', 'llamaLow', 'llamaHigh'] as const) {
    finiteNumber(auto[key], `revision.autoVsNone.${key}`);
  }
  booleanField(auto['qwenSig'], 'revision.autoVsNone.qwenSig');
  booleanField(auto['llamaSig'], 'revision.autoVsNone.llamaSig');
}

function validateComposition(value: unknown): void {
  const composition = requireObject(value, 'composition');
  requireRows(composition['rows'], 'composition.rows', UM_COMPOSITION_IDS, (row, label) => {
    percent(row['multiHop'], `${label}.multiHop`);
    percent(row['case'], `${label}.case`);
    percent(row['oldAnswer'], `${label}.oldAnswer`);
  });
  requireRows(composition['editors'], 'composition.editors', UM_EDITOR_IDS, (row, label) => {
    unit(row['editOnly'], `${label}.editOnly`);
    unit(row['textEdit'], `${label}.textEdit`);
    unit(row['textEditS'], `${label}.textEditS`);
  });
  for (const key of ['gainPp', 'gainLow', 'gainHigh', 'textMultiHopPct', 'textEditMultiHopPct', 'oldAnswerTextPct', 'oldAnswerTextEditSPct', 'pairedSteerMultiHopPct'] as const) {
    percent(composition[key], `composition.${key}`);
  }
}

function validateCrossModel(value: unknown): void {
  const crossModel = requireObject(value, 'crossModel');
  requireRows(crossModel['rows'], 'crossModel.rows', UM_MODEL_IDS, (row, label) => {
    unit(row['cfT'], `${label}.cfT`);
    unit(row['cfTS'], `${label}.cfTS`);
    finiteNumber(row['cfDelta1'], `${label}.cfDelta1`);
    booleanField(row['cfDelta1Sig'], `${label}.cfDelta1Sig`);
    finiteNumber(row['cfLibDelta2'], `${label}.cfLibDelta2`);
    booleanField(row['cfLibDelta2Sig'], `${label}.cfLibDelta2Sig`);
    finiteNumber(row['zsreDelta1'], `${label}.zsreDelta1`);
    booleanField(row['zsreDelta1Sig'], `${label}.zsreDelta1Sig`);
    nullableNumber(row['zsreLibDelta2'], `${label}.zsreLibDelta2`);
    nullableBoolean(row['zsreLibDelta2Sig'], `${label}.zsreLibDelta2Sig`);
    nullableNumber(row['mquakeDelta3'], `${label}.mquakeDelta3`);
    nullableBoolean(row['mquakeDelta3Sig'], `${label}.mquakeDelta3Sig`);
  });
  const baselineIds = stringArray(crossModel['baselineIds'], 'crossModel.baselineIds');
  if (baselineIds.length !== UM_BASELINE_IDS.length || baselineIds.some((id, i) => id !== UM_BASELINE_IDS[i])) {
    throw new RangeError('crossModel.baselineIds must equal ike/cad/caa/ksd/contextFocus/cast');
  }
  requireRows(crossModel['baselineRows'], 'crossModel.baselineRows', BASELINE_ROW_IDS, (row, label) => {
    enumField(row['model'], UM_MODEL_IDS, `${label}.model`);
    enumField(row['dataset'], UM_DATASET_IDS, `${label}.dataset`);
    numberArray(row['deltas'], `${label}.deltas`, UM_BASELINE_IDS.length);
    booleanArray(row['sigs'], `${label}.sigs`, UM_BASELINE_IDS.length);
  });
}

function validateDialogue(value: unknown): void {
  const dialogue = requireObject(value, 'dialogue');
  requireRows(dialogue['rows'], 'dialogue.rows', UM_LOCOMO_IDS, (row, label) => {
    for (const judge of UM_JUDGE_IDS) percent(row[judge], `${label}.${judge}`);
    positiveInt(row['inputTokens'], `${label}.inputTokens`);
  });
  requireRows(dialogue['deltas'], 'dialogue.deltas', UM_LOCOMO_DELTA_IDS, (row, label) => {
    for (const judge of UM_JUDGE_IDS) finiteNumber(row[judge], `${label}.${judge}`);
    booleanArray(row['sigs'], `${label}.sigs`, 3);
  });
  const judges = stringArray(dialogue['judges'], 'dialogue.judges');
  if (judges.length !== UM_JUDGE_IDS.length || judges.some((id, i) => id !== UM_JUDGE_IDS[i])) {
    throw new RangeError('dialogue.judges must equal the three registered judges');
  }
}

function validateNegatives(value: unknown): void {
  const negatives = requireObject(value, 'negatives');
  const lm = requireObject(negatives['longMemEval'], 'negatives.longMemEval');
  for (const key of ['questions', 'allFacts', 'fullSessions', 'bm25Top5', 'literalKeyVerified', 'anyKeyVerified'] as const) {
    nonNegativeInt(lm[key], `negatives.longMemEval.${key}`);
  }
  for (const key of ['allFactsTokensAvg', 'sessionTokensAvg', 'pairedSDeltaPp'] as const) {
    finiteNumber(lm[key], `negatives.longMemEval.${key}`);
  }
  const aw = requireObject(negatives['appWorld'], 'negatives.appWorld');
  positiveInt(aw['tasks'], 'negatives.appWorld.tasks');
  unit(aw['noMemory'], 'negatives.appWorld.noMemory');
  unit(aw['text'], 'negatives.appWorld.text');
  unit(aw['task'], 'negatives.appWorld.task');
  finiteNumber(aw['deltaPp'], 'negatives.appWorld.deltaPp');
  finiteNumber(aw['low'], 'negatives.appWorld.low');
  finiteNumber(aw['high'], 'negatives.appWorld.high');
  booleanField(aw['sig'], 'negatives.appWorld.sig');
  booleanField(aw['taskSuccessNearZero'], 'negatives.appWorld.taskSuccessNearZero');
  const wise = requireObject(negatives['wise'], 'negatives.wise');
  nonNegativeInt(wise['editedOf200'], 'negatives.wise.editedOf200');
  booleanField(wise['excluded'], 'negatives.wise.excluded');
  const em = requireObject(negatives['editingMetrics'], 'negatives.editingMetrics');
  const gains = numberArray(em['cfScoreGainsPp'], 'negatives.editingMetrics.cfScoreGainsPp', 5);
  for (let i = 0; i < gains.length; i += 1) nonNegative(gains[i], `negatives.editingMetrics.cfScoreGainsPp[${i}]`);
  booleanField(em['cfAllSig'], 'negatives.editingMetrics.cfAllSig');
  nonNegative(em['zsreGainMinPp'], 'negatives.editingMetrics.zsreGainMinPp');
  nonNegative(em['zsreGainMaxPp'], 'negatives.editingMetrics.zsreGainMaxPp');
  finiteNumber(em['zsreGemmaDropPp'], 'negatives.editingMetrics.zsreGemmaDropPp');
}

function validateDecomposition(value: unknown): void {
  const decomposition = requireObject(value, 'decomposition');
  requireRows(decomposition['rows'], 'decomposition.rows', UM_DECOMPOSITION_IDS, (row, label) => {
    percent(row['para'], `${label}.para`);
    percent(row['canon'], `${label}.canon`);
    percent(row['loc'], `${label}.loc`);
    unit(row['comp'], `${label}.comp`);
    nonNegative(row['fullMinusVariantPp'], `${label}.fullMinusVariantPp`);
    booleanField(row['sig'], `${label}.sig`);
  });
  unit(decomposition['anotherMemorySComp'], 'decomposition.anotherMemorySComp');
}

function validateRobustness(value: unknown): void {
  const robustness = requireObject(value, 'robustness');
  requireRows(robustness['rows'], 'robustness.rows', UM_ROBUSTNESS_IDS, (row, label) => {
    for (const key of ['qwenSeed17', 'qwenSeed29', 'qwenSeed41', 'mistral7b'] as const) {
      unit(row[key], `${label}.${key}`);
    }
  });
  requireRows(robustness['editAware'], 'robustness.editAware', UM_EDIT_AWARE_IDS, (row, label) => {
    const deltas = numberArray(row['deltas'], `${label}.deltas`);
    if (deltas.length === 0) throw new RangeError(`${label}.deltas must not be empty`);
    booleanArray(row['sigs'], `${label}.sigs`, deltas.length);
  });
}

function validateCost(value: unknown): void {
  const cost = requireObject(value, 'cost');
  requireRows(cost['rows'], 'cost.rows', UM_COST_IDS, (row, label) => {
    nonEmpty(row['label'], `${label}.label`);
    positiveInt(row['memories'], `${label}.memories`);
    nonNegative(row['secondsPerMemory'], `${label}.secondsPerMemory`);
    nonNegative(row['forwardPassesPerMemory'], `${label}.forwardPassesPerMemory`);
  });
  nonEmpty(cost['gpu'], 'cost.gpu');
  enumField(cost['model'], UM_MODEL_IDS, 'cost.model');
  nonEmpty(cost['precision'], 'cost.precision');
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  requireRows(replay['episodes'], 'replay.episodes', [
    'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06', 'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
  ], (row, label) => {
    enumField(row['kind'], UM_HALLUCINATION_KINDS, `${label}.kind`);
    booleanField(row['judgeDetectsUpdate'], `${label}.judgeDetectsUpdate`);
    booleanField(row['bothVersionsStored'], `${label}.bothVersionsStored`);
  });
  const policies = stringArray(replay['policies'], 'replay.policies');
  if (policies.length !== UM_REPLAY_POLICY_IDS.length || policies.some((id, i) => id !== UM_REPLAY_POLICY_IDS[i])) {
    throw new RangeError('replay.policies must equal the six registered policies');
  }
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'] as const;

export function validateUseTimeMemoryHallucinationInput(value: unknown): asserts value is UmInput {
  const input = requireObject(value, 'input');
  if (input['schema'] !== USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA}`);
  }
  if (input['metric'] !== USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC) {
    throw new RangeError(`metric must be ${USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC}`);
  }
  validateSource(input['source'], 'source');
  validateReference(input['reference']);
  validateThresholds(input['thresholds']);
  validateDataset(input['dataset']);
  validateUseTime(input['useTime']);
  validateCarriers(input['carriers']);
  validateConflict(input['conflict']);
  validateLibrary(input['library']);
  validateRevision(input['revision']);
  validateComposition(input['composition']);
  validateCrossModel(input['crossModel']);
  validateDialogue(input['dialogue']);
  validateNegatives(input['negatives']);
  validateDecomposition(input['decomposition']);
  validateRobustness(input['robustness']);
  validateCost(input['cost']);
  validateReplay(input['replay']);
  const notes = stringArray(input['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must not be empty');
  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`input leaks a coupled downstream-domain keyword: ${word}`);
  }
}

// ---------------------------------------------------------------- readings
function umByIndex<T>(items: readonly T[], predicate: (item: T) => boolean, label: string): T {
  void label;
  return items.find(predicate) as T;
}

function datasetReadingOf(input: UmInput): UmDatasetReading {
  const t = input.thresholds;
  const models = input.dataset.models;
  const families = new Set(models.map((model) => model.family));
  const primaryCount = models.filter((model) => model.primary).length;
  const bench = (id: UmBenchmarkId): number => umByIndex(input.dataset.benchmarks, (b) => b.id === id, `benchmark ${id}`).questions;
  const consistent =
    models.length === t.modelCount &&
    families.size === t.familyCount &&
    primaryCount === 1 &&
    input.dataset.benchmarks.length === UM_BENCHMARK_IDS.length &&
    bench('counterfact') === t.worldCount &&
    bench('zsre') === t.zsreWorldCount &&
    bench('mquake') === t.mquakeQuestions &&
    bench('locomo') === t.locomoQuestions &&
    bench('longmemeval') === t.longMemQuestions &&
    bench('appworld') === t.appWorldTasks &&
    input.dataset.protocol.preRegistered &&
    input.dataset.protocol.bootstrapResamples === 2000 &&
    input.dataset.protocol.testRunOnce;
  return {
    modelCount: models.length,
    familyCount: families.size,
    primaryCount,
    benchmarkCount: input.dataset.benchmarks.length,
    editLayers: [...input.dataset.editLayers],
    steerLayers: [...input.dataset.steerLayers],
    bootstrapResamples: input.dataset.protocol.bootstrapResamples,
    preRegistered: input.dataset.protocol.preRegistered,
    testRunOnce: input.dataset.protocol.testRunOnce,
    consistent,
  };
}

function useTimeReadingOf(input: UmInput): UmUseTimeReading {
  const u = input.useTime;
  return {
    typeIMinPct: u.typeI.minPct,
    typeIMaxPct: u.typeI.maxPct,
    typeIAfterMaxPct: u.typeI.afterMaxPct,
    typeICells: u.typeI.cells,
    typeIIMinPct: u.typeII.minPct,
    typeIIMaxPct: u.typeII.maxPct,
    typeIIBaseMaxPct: u.typeII.baseMaxPct,
    typeIIRagEditMaxPct: u.typeII.ragEditMaxPct,
    typeIIMisuseTextPct: u.typeII.misuseTextPct,
    typeIIMisuseTaskPct: u.typeII.misuseTaskPct,
    typeIIMisuseDropPp: umRound2(u.typeII.misuseTextPct - u.typeII.misuseTaskPct),
    typeIIIStalePct: u.typeIII.stalePct,
    typeIIIRevisedFacts: u.typeIII.revisedFacts,
    qwenStaleDropPp: umRound1(u.typeIII.staleBeforePct - u.typeIII.staleAfterPct),
    llamaStaleDropPp: umRound1(u.typeIII.llamaStaleBeforePct - u.typeIII.llamaStaleAfterPct),
  };
}

function harmonicReadingOf(values: readonly number[], label: string): UmHarmonicReading {
  const para = values[0] as number;
  const canon = values[1] as number;
  const loc = values[2] as number;
  const misuse = values[3] as number;
  const comp = values[4] as number;
  void label;
  const harmonic = umRound3(umHarmonic3(para, canon, loc));
  return { para, canon, loc, misuse, comp, harmonic, residual: umRound3(harmonic - comp) };
}

function carriersReadingOf(input: UmInput): UmCarrierReading {
  const rows = input.carriers.rows.map((row) => ({
    id: row.id,
    cf: harmonicReadingOf(row.cf, `carriers.${row.id}.cf`),
    zsre: harmonicReadingOf(row.zsre, `carriers.${row.id}.zsre`),
  }));
  const row = (id: UmCarrierId): (typeof rows)[number] => rows.find((entry) => entry.id === id) as (typeof rows)[number];
  const allHarmonicOk = rows.every((entry) =>
    Math.abs(entry.cf.residual) <= input.thresholds.scoreTolerance &&
    Math.abs(entry.zsre.residual) <= input.thresholds.scoreTolerance);
  const text = row('textMemory');
  const task = row('task');
  const global = row('textGlobalUngated');
  const textEdit = row('textEdit');
  const editOnly = row('editOnly');
  const steeringOnly = row('steeringOnly');
  return {
    rows,
    allHarmonicOk,
    textCfComp: text.cf.comp,
    taskCfComp: task.cf.comp,
    taskCfParaPct: task.cf.para,
    taskCfLocPct: task.cf.loc,
    taskCfMisusePct: task.cf.misuse,
    textCfLocPct: text.cf.loc,
    textCfMisusePct: text.cf.misuse,
    globalCfComp: global.cf.comp,
    globalCfMisusePct: global.cf.misuse,
    taskZsreComp: task.zsre.comp,
    textEditCfComp: textEdit.cf.comp,
    editOnlyZsreComp: editOnly.zsre.comp,
    steeringOnlyCfComp: steeringOnly.cf.comp,
  };
}

function conflictReadingOf(input: UmInput): UmConflictReading {
  const t = input.thresholds;
  const rows = input.conflict.rows.map((row) => {
    const misDelta = umRound1(row.misTS - row.misT);
    return {
      id: row.id,
      storedSharePct: umRound1((100 * row.stored) / row.samples),
      misDeltaPp: misDelta,
      misDeltaResidual: umRound2(misDelta - row.deltaPp),
    };
  });
  const changes = input.conflict.changes.map((change) => {
    const base = umByIndex(input.conflict.rows, (row) => row.id === change.id, `conflict ${change.id}`);
    const revDelta = umRound1(base.revTS - base.revT);
    return {
      id: change.id,
      revDeltaPp: revDelta,
      revDeltaResidual: umRound2(revDelta - change.deltaPp),
    };
  });
  const allArithmeticOk =
    rows.every((row) => Math.abs(row.misDeltaResidual) <= t.ppTolerance + 0.001) &&
    changes.every((entry) => Math.abs(entry.revDeltaResidual) <= t.ppTolerance);
  return {
    rows,
    changes,
    gapSigCount: input.conflict.rows.filter((row) => row.gapSig).length,
    deltaSigCount: input.conflict.rows.filter((row) => row.deltaSig).length,
    maxRevT: Math.max(...input.conflict.rows.map((row) => row.revT)),
    maxRevTS: Math.max(...input.conflict.rows.map((row) => row.revTS)),
    maxMisTS: Math.max(...input.conflict.rows.map((row) => row.misTS)),
    allArithmeticOk,
  };
}

function libraryReadingOf(input: UmInput): UmLibraryReading {
  const row = (id: UmLibraryId): UmLibraryRow => umByIndex(input.library.rows, (entry) => entry.id === id, `library ${id}`);
  const bm25 = row('bm25Rag');
  const task = row('addressVerifiedTGatedES');
  const address = row('addressVerifiedT');
  const jointE = row('bm25RagJointE');
  const same = input.library.sameSubject;
  const sameRow = (id: string): UmSameSubjectRow => umByIndex(same.rows, (entry) => entry.id === id, `sameSubject ${id}`);
  const tripleOk = (values: readonly number[]): boolean => {
    const delta = values[0] as number;
    const low = values[1] as number;
    const high = values[2] as number;
    return low <= delta && delta <= high;
  };
  const sameSubjectRowsOk = same.rows.every((entry) => tripleOk(entry.qwen38b) && tripleOk(entry.llama318bib));
  const addrBelow = sameRow('addrTminusBm25T');
  const tsGain = sameRow('addrTSminusAddrT');
  const eGain = sameRow('addrTGatedEminusAddrT');
  const scaling = input.library.scaling;
  return {
    bm25CfComp: bm25.cf[2] as number,
    taskCfComp: task.cf[2] as number,
    taskZsreComp: task.zsre[2] as number,
    gainCfPp: umRound1(((task.cf[2] as number) - (bm25.cf[2] as number)) * 100),
    gainZsrePp: umRound1(((task.zsre[2] as number) - (bm25.zsre[2] as number)) * 100),
    bm25CfLocPct: bm25.cf[1] as number,
    addressCfLocPct: address.cf[1] as number,
    locLiftPp: umRound1((address.cf[1] as number) - (bm25.cf[1] as number)),
    jointECfLocPct: jointE.cf[1] as number,
    jointECfComp: jointE.cf[2] as number,
    bm25CompLarge: scaling.bm25CompLarge,
    bm25LocLargePct: scaling.bm25LocLargePct,
    scalingRetainedComp: scaling.addressVerifiedTSComp,
    scalingLocMinPct: scaling.addressVerifiedLocMinPct,
    fullGatedEComp: scaling.fullGatedEComp,
    sameSubjectRowsOk,
    addrBelowBm25Both: (addrBelow.qwen38b[0] as number) < 0 && (addrBelow.llama318bib[0] as number) < 0,
    steerGainsPositiveBoth:
      (tsGain.qwen38b[0] as number) > 0 && (tsGain.llama318bib[0] as number) > 0 &&
      (eGain.qwen38b[0] as number) > 0 && (eGain.llama318bib[0] as number) > 0,
    ungatedQwen: same.ungatedJointEAccuracy.qwen38b,
    ungatedLlama: same.ungatedJointEAccuracy.llama318bib,
    siblingConfusionPct: same.siblingConfusionPct,
    scalingMemories: scaling.largeMemories,
  };
}

function revisionReadingOf(input: UmInput): UmRevisionReading {
  const rows = input.revision.rows.map((row) => ({
    id: row.id,
    autoGainPp: umRound1((row.auto - row.noSup) * 100),
    staleDropPp: umRound1((row.noSupStale - row.autoStale) * 100),
    oracleGapPp: umRound1((row.oracle - row.auto) * 100),
  }));
  const table4 = (id: string): UmTable4Row => umByIndex(input.revision.table4.rows, (entry) => entry.id === id, `revision.table4 ${id}`);
  const qwenTS = umByIndex(input.revision.rows, (entry) => entry.id === 'qwen38b:addressVerifiedTS', 'revision qwenTS');
  const revision = input.revision;
  const u = input.useTime.typeIII;
  return {
    rows,
    qwenTSAutoGainPp: umRound1((qwenTS.auto - qwenTS.noSup) * 100),
    llamaTSAutoGainPp: umRound1(((umByIndex(revision.rows, (entry) => entry.id === 'llama318bib:addressVerifiedTS', 'revision llamaTS').auto) -
      (umByIndex(revision.rows, (entry) => entry.id === 'llama318bib:addressVerifiedTS', 'revision llamaTS').noSup)) * 100),
    qwenStaleDropPp: umRound1(u.staleBeforePct - u.staleAfterPct),
    llamaStaleDropPp: umRound1(u.llamaStaleBeforePct - u.llamaStaleAfterPct),
    qwenAutoStalePct: umRound1(qwenTS.autoStale * 100),
    llamaAutoStalePct: umRound1(
      (umByIndex(revision.rows, (entry) => entry.id === 'llama318bib:addressVerifiedTS', 'revision llamaTS').autoStale) * 100,
    ),
    qwenPrecision: revision.links.qwenPrecision,
    qwenRecallPct: umRound1(revision.links.qwenRecall * 100),
    llamaPrecision: revision.links.llamaPrecision,
    llamaRecallPct: umRound1(revision.links.llamaRecall * 100),
    llamaPrecisionWithoutAddress: revision.links.llamaPrecisionWithoutAddress,
    judgeCallsWithoutAddress: revision.judgeCalls.withoutAddress,
    judgeCallsWithAddress: revision.judgeCalls.withAddress,
    wronglyRetiredWithoutJudgePct: revision.wronglyRetiredWithoutJudgePct,
    naiveAppendStalePct: table4('bm25NaiveAppend').stale,
    supersessionStalePct: table4('bm25Supersession').stale,
    oneEAllVersionsCurrentPct: table4('ragOneEAllVersions').current,
    autoQwenGainPp: revision.autoVsNone.qwenGainPp,
    autoLlamaGainPp: revision.autoVsNone.llamaGainPp,
  };
}

function compositionReadingOf(input: UmInput): UmCompositionReading {
  const row = (id: string): UmCompositionRow => umByIndex(input.composition.rows, (entry) => entry.id === id, `composition ${id}`);
  const text = row('textMemory');
  const task = row('textEditSPlusOnly');
  const textEdit = row('textEdit');
  const paired = row('textMemorySPaired');
  const editors = input.composition.editors.map((editor) => ({
    id: editor.id,
    editOnly: editor.editOnly,
    textEdit: editor.textEdit,
    textEditS: editor.textEditS,
  }));
  const ours = umByIndex(editors, (entry) => entry.id === 'oursClosedForm', 'editor ours');
  const others = editors.filter((entry) => entry.id !== 'oursClosedForm');
  return {
    rows: input.composition.rows.map((entry) => ({
      id: entry.id, multiHop: entry.multiHop, case: entry.case, oldAnswer: entry.oldAnswer,
    })),
    textMultiHopPct: text.multiHop,
    textEditMultiHopPct: textEdit.multiHop,
    taskMultiHopPct: task.multiHop,
    gainOverTextPp: umRound1(task.multiHop - text.multiHop),
    oldAnswerTextPct: text.oldAnswer,
    oldAnswerTaskPct: task.oldAnswer,
    pairedSteerMultiHopPct: paired.multiHop,
    editors,
    oursBestEditOnly: others.every((entry) => ours.editOnly >= entry.editOnly),
    oursBestTextEditS: others.every((entry) => ours.textEditS >= entry.textEditS),
    allEditorsGainWithS: editors.every((entry) => entry.textEditS > entry.editOnly),
  };
}

function crossModelReadingOf(input: UmInput): UmCrossModelReading {
  const rows = input.crossModel.rows.map((row) => {
    const recomputed = umRound3((row.cfTS - row.cfT) * 100);
    return { id: row.id, cfDeltaRecomputedPp: recomputed, cfDeltaResidual: umRound3(recomputed - row.cfDelta1) };
  });
  const comparisons: number[] = [];
  for (const row of input.crossModel.rows) {
    comparisons.push(row.cfDelta1, row.cfLibDelta2, row.zsreDelta1);
    if (row.zsreLibDelta2 !== null && row.zsreLibDelta2Sig !== null) comparisons.push(row.zsreLibDelta2);
    if (row.mquakeDelta3 !== null && row.mquakeDelta3Sig !== null) comparisons.push(row.mquakeDelta3);
  }
  const significant = input.crossModel.rows.reduce((sum, row) => {
    const flags = [row.cfDelta1Sig, row.cfLibDelta2Sig, row.zsreDelta1Sig, row.zsreLibDelta2Sig, row.mquakeDelta3Sig];
    return sum + flags.filter((flag) => flag === true).length;
  }, 0);
  const cfDeltas = input.crossModel.rows.map((row) => row.cfDelta1);
  const baselineScores: Record<UmBaselineId, number> = { ike: 0, cad: 0, caa: 0, ksd: 0, contextFocus: 0, cast: 0 };
  for (const row of input.crossModel.baselineRows) {
    for (let i = 0; i < UM_BASELINE_IDS.length; i += 1) {
      const baseline = UM_BASELINE_IDS[i] as UmBaselineId;
      if ((row.sigs[i] as boolean) && (row.deltas[i] as number) > 0) baselineScores[baseline] += 1;
    }
  }
  return {
    rows,
    comparisons: comparisons.length,
    significant,
    nonSignificant: comparisons.length - significant,
    maxCfDelta: Math.max(...cfDeltas),
    minCfDelta: Math.min(...cfDeltas),
    baselineScores,
    cellCount: input.crossModel.baselineRows.length,
  };
}

function dialogueReadingOf(input: UmInput): UmDialogueReading {
  const rows = input.dialogue.rows.map((row) => ({
    id: row.id,
    qwen38bJudge: row.qwen38bJudge,
    qwen314bJudge: row.qwen314bJudge,
    glm53Judge: row.glm53Judge,
    inputTokens: row.inputTokens,
  }));
  const row = (id: string): UmLoCoMoRow => umByIndex(input.dialogue.rows, (entry) => entry.id === id, `dialogue ${id}`);
  const task = row('semanticAddressTS');
  const baselineFor: Record<string, string> = {
    taskMinusSemanticAddressT: 'semanticAddressT',
    taskMinusMem0Top5: 'mem0Top5',
    taskMinusAmemTokenMatched: 'amemTokenMatched',
  };
  const residuals: number[] = [];
  let deltasOk = true;
  const wins = { semantic: 0, mem0: 0, amem: 0 };
  for (const delta of input.dialogue.deltas) {
    const baseId = baselineFor[delta.id] as string;
    const base = row(baseId);
    for (const judge of UM_JUDGE_IDS) {
      const computed = umRound1(task[judge] - base[judge]);
      const residual = umRound2(computed - delta[judge]);
      residuals.push(residual);
      if (Math.abs(residual) > input.thresholds.ppTolerance) deltasOk = false;
    }
    const positiveSigs = UM_JUDGE_IDS.filter((judge, index) => (delta.sigs[index] as boolean) && delta[judge] > 0).length;
    if (delta.id === 'taskMinusSemanticAddressT') wins.semantic = positiveSigs;
    if (delta.id === 'taskMinusMem0Top5') wins.mem0 = positiveSigs;
    if (delta.id === 'taskMinusAmemTokenMatched') wins.amem = positiveSigs;
  }
  const bm25 = row('bm25Top5');
  const amemToken = row('amemTokenMatched');
  return {
    rows,
    deltasOk,
    deltaResiduals: residuals,
    tokenMatchedRatio: umRound3(task.inputTokens / amemToken.inputTokens),
    winsOverSemanticAddressT: wins.semantic,
    winsOverMem0Top5: wins.mem0,
    winsOverAmemTokenMatched: wins.amem,
    bm25QwenJudge: bm25.qwen38bJudge,
    taskQwenJudge: task.qwen38bJudge,
    fullQwenJudge: row('fullConversation').qwen38bJudge,
    amemTop30QwenJudge: row('amemTop30').qwen38bJudge,
  };
}

function negativesReadingOf(input: UmInput): UmNegativesReading {
  const lm = input.negatives.longMemEval;
  const editing = input.negatives.editingMetrics;
  return {
    literalKeyPct: umRound1((100 * lm.literalKeyVerified) / lm.questions),
    anyKeyPct: umRound1((100 * lm.anyKeyVerified) / lm.questions),
    allFactsPct: umRound1((100 * lm.allFacts) / lm.questions),
    fullSessionsPct: umRound1((100 * lm.fullSessions) / lm.questions),
    pairedSDeltaPp: lm.pairedSDeltaPp,
    appWorldDeltaPp: input.negatives.appWorld.deltaPp,
    appWorldSig: input.negatives.appWorld.sig,
    wiseEditedPct: umRound1((100 * input.negatives.wise.editedOf200) / 200),
    cfGainsMinPp: Math.min(...editing.cfScoreGainsPp),
    cfGainsMaxPp: Math.max(...editing.cfScoreGainsPp),
    zsreGemmaDropPp: editing.zsreGemmaDropPp,
    sessionTokenRatio: umRound1(lm.sessionTokensAvg / lm.allFactsTokensAvg),
  };
}

function decompositionReadingOf(input: UmInput): UmDecompositionReading {
  const row = (id: string): UmDecompositionRow => umByIndex(input.decomposition.rows, (entry) => entry.id === id, `decomposition ${id}`);
  const text = row('textMemory');
  const full = row('taskFullS');
  const shared = row('sharedDirectionOnly');
  const residual = row('residualOnly');
  return {
    fullComp: full.comp,
    sharedComp: shared.comp,
    sharedGapPp: umRound1((full.comp - shared.comp) * 100),
    residualComp: residual.comp,
    residualGapPp: umRound1((full.comp - residual.comp) * 100),
    anotherMemorySComp: input.decomposition.anotherMemorySComp,
    recoveryPct: umRound1((((input.decomposition.anotherMemorySComp - text.comp) / (full.comp - text.comp)) * 100)),
  };
}

function robustnessReadingOf(input: UmInput): UmRobustnessReading {
  const row = (id: string): UmRobustnessRow => umByIndex(input.robustness.rows, (entry) => entry.id === id, `robustness ${id}`);
  const steer = row('textSteerInd');
  const ungated = row('textUngatedGlobal');
  const editOnly = row('editOnly');
  const deltas = input.robustness.editAware.flatMap((entry) => entry.deltas);
  const sigs = input.robustness.editAware.flatMap((entry) => entry.sigs);
  const positiveSig = deltas.filter((delta, index) => (sigs[index] as boolean) && delta > 0).length;
  const negativeSig = deltas.filter((delta, index) => (sigs[index] as boolean) && delta < 0).length;
  return {
    rows: input.robustness.rows.map((entry) => ({
      id: entry.id,
      qwenSeed17: entry.qwenSeed17,
      qwenSeed29: entry.qwenSeed29,
      qwenSeed41: entry.qwenSeed41,
      mistral7b: entry.mistral7b,
    })),
    steerMinQwen: Math.min(steer.qwenSeed17, steer.qwenSeed29, steer.qwenSeed41),
    steerMistral: steer.mistral7b,
    textMistral: row('textMemory').mistral7b,
    ungatedMaxQwen: Math.max(ungated.qwenSeed17, ungated.qwenSeed29, ungated.qwenSeed41),
    editOnlyMinQwen: Math.min(editOnly.qwenSeed17, editOnly.qwenSeed29, editOnly.qwenSeed41),
    editAwareCells: deltas.length,
    editAwarePositiveSig: positiveSig,
    editAwareNegativeSig: negativeSig,
  };
}

function costReadingOf(input: UmInput): UmCostReading {
  const row = (id: string): UmCostRow => umByIndex(input.cost.rows, (entry) => entry.id === id, `cost ${id}`);
  return {
    rows: input.cost.rows.map((entry) => ({
      id: entry.id,
      memories: entry.memories,
      secondsPerMemory: entry.secondsPerMemory,
      forwardPassesPerMemory: entry.forwardPassesPerMemory,
    })),
    editSeconds: row('editClosedForm').secondsPerMemory,
    steerSeconds: row('steerInd').secondsPerMemory,
    maxMemories: Math.max(...input.cost.rows.map((entry) => entry.memories)),
    steerForwardPasses: row('steerInd').forwardPassesPerMemory,
  };
}

function replayCorrect(policy: UmReplayPolicyId, episode: UmEpisodeInput): boolean {
  switch (episode.kind) {
    case 'typeI':
      return policy === 'ragEdit' || policy === 'taskNoSupersession' || policy === 'task';
    case 'typeII':
      return policy !== 'textOnly' && policy !== 'ragEdit';
    case 'typeIII':
      if (policy === 'task') return !episode.bothVersionsStored || episode.judgeDetectsUpdate;
      if (policy === 'taskNoSupersession') return !episode.bothVersionsStored;
      return false;
    case 'control':
      return true;
  }
}

function replayReadingOf(input: UmInput): UmReplayReading {
  const episodes = input.replay.episodes;
  const policies: UmPolicyReading[] = input.replay.policies.map((policy) => {
    const errors = { typeI: 0, typeII: 0, typeIII: 0, control: 0 };
    let correct = 0;
    for (const episode of episodes) {
      if (replayCorrect(policy, episode)) correct += 1;
      else errors[episode.kind] += 1;
    }
    return {
      id: policy,
      correct,
      total: episodes.length,
      pct: umRound1((100 * correct) / episodes.length),
      errorsByKind: errors,
    };
  });
  const policy = (id: UmReplayPolicyId): UmPolicyReading => umByIndex(policies, (entry) => entry.id === id, `replay policy ${id}`);
  return {
    episodes: episodes.length,
    typeICount: episodes.filter((episode) => episode.kind === 'typeI').length,
    typeIICount: episodes.filter((episode) => episode.kind === 'typeII').length,
    typeIIICount: episodes.filter((episode) => episode.kind === 'typeIII').length,
    controlCount: episodes.filter((episode) => episode.kind === 'control').length,
    policies,
    taskCorrect: policy('task').correct,
    taskErrors: policy('task').total - policy('task').correct,
    taskNoSupersessionCorrect: policy('taskNoSupersession').correct,
    textOnlyCorrect: policy('textOnly').correct,
    addressOnlyCorrect: policy('addressOnly').correct,
    ragEditCorrect: policy('ragEdit').correct,
  };
}

export type UmVerdictCore = Omit<UmVerdict, 'replicationVerified'>;

export function buildUseTimeMemoryHallucinationGate(rawInput: unknown): UmRecord {
  validateUseTimeMemoryHallucinationInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const dataset = datasetReadingOf(input);
  const useTime = useTimeReadingOf(input);
  const carriers = carriersReadingOf(input);
  const conflict = conflictReadingOf(input);
  const library = libraryReadingOf(input);
  const revision = revisionReadingOf(input);
  const composition = compositionReadingOf(input);
  const crossModel = crossModelReadingOf(input);
  const dialogue = dialogueReadingOf(input);
  const negatives = negativesReadingOf(input);
  const decomposition = decompositionReadingOf(input);
  const robustness = robustnessReadingOf(input);
  const cost = costReadingOf(input);
  const replay = replayReadingOf(input);

  const cores: Record<keyof UmVerdictCore, boolean> = {
    datasetModelsAndProtocolReconcile: dataset.consistent,
    useTimeTypesBounded:
      useTime.typeIMaxPct > 40 && useTime.typeIMaxPct - useTime.typeIMinPct > 30 &&
      useTime.typeIAfterMaxPct <= t.maxTypeIAfterPct && useTime.typeICells === 10 &&
      useTime.typeIIMaxPct <= 25 && useTime.typeIIMinPct >= 5 && useTime.typeIIBaseMaxPct <= 1 &&
      useTime.typeIIRagEditMaxPct >= 45 && useTime.typeIIMisuseDropPp >= t.minMisuseDropPp &&
      useTime.typeIIIStalePct >= t.minVersionConfusionPct && useTime.typeIIIRevisedFacts === 150 &&
      useTime.qwenStaleDropPp > 40 && useTime.llamaStaleDropPp > 40,
    steeredPolicyAdoptsAndRestrains:
      carriers.taskCfComp - carriers.textCfComp >= 0.1 &&
      carriers.taskCfParaPct > 95 &&
      carriers.taskCfLocPct > carriers.textCfLocPct + 10 &&
      carriers.taskCfMisusePct <= t.maxMisuseAfterPct &&
      carriers.taskCfMisusePct <= carriers.textCfMisusePct - t.minMisuseDropPp,
    ungatedGlobalVectorTradesTypeIForTypeII:
      carriers.globalCfComp < carriers.textCfComp &&
      carriers.globalCfComp < 0.8 &&
      carriers.textCfComp > 0.8 &&
      carriers.globalCfMisusePct > carriers.textCfMisusePct &&
      carriers.globalCfMisusePct > 40,
    carrierCompositeRecomputes: carriers.allHarmonicOk,
    carriersDivisionOfLabor:
      carriers.steeringOnlyCfComp < 0.05 &&
      carriers.editOnlyZsreComp > 0.85 &&
      carriers.textEditCfComp < 0.8 &&
      carriers.taskCfComp > 0.9 &&
      carriers.taskZsreComp > 0.85,
    conflictReversionArithmeticCloses:
      conflict.allArithmeticOk && conflict.maxRevT > 40 && conflict.maxRevTS <= t.maxTypeIAfterPct,
    gateReducesTypeIAndTypeIIAcrossModels:
      conflict.maxRevTS <= t.maxTypeIAfterPct &&
      conflict.maxMisTS <= t.maxMisuseAfterPct &&
      conflict.rows.every((row) => row.misDeltaPp <= 0.05 && row.misDeltaPp >= -30) &&
      conflict.gapSigCount === 5 && conflict.deltaSigCount === 4,
    libraryAddressRestoresLocality:
      library.addressCfLocPct - library.bm25CfLocPct >= 30 &&
      library.jointECfLocPct < 60 &&
      library.gainCfPp >= t.minLibraryGainPp &&
      library.gainZsrePp >= t.minLibraryGainPp &&
      library.taskCfComp > library.bm25CfComp,
    scalingHoldsAt3000:
      library.scalingMemories === t.minScalingMemories &&
      library.scalingRetainedComp >= t.minScalingRetainedScore &&
      library.bm25CompLarge <= 0.74 &&
      library.bm25LocLargePct <= 60 &&
      library.scalingLocMinPct >= 91 &&
      library.fullGatedEComp >= 0.9,
    sameSubjectSiblingsHard:
      library.sameSubjectRowsOk &&
      library.addrBelowBm25Both &&
      library.steerGainsPositiveBoth &&
      library.siblingConfusionPct <= 10 &&
      library.ungatedQwen < 0.02 &&
      library.ungatedLlama < 0.02,
    versionConfusionRequiresSupersession:
      revision.naiveAppendStalePct > 50 &&
      revision.supersessionStalePct < 1 &&
      revision.oneEAllVersionsCurrentPct < 2 &&
      revision.qwenStaleDropPp > 40 &&
      revision.llamaStaleDropPp > 40 &&
      useTime.typeIIIStalePct >= t.minVersionConfusionPct,
    revisionAutoLinksArithmeticClose:
      revision.qwenTSAutoGainPp >= t.minAutoSupersessionGainPp &&
      revision.llamaTSAutoGainPp >= t.minAutoSupersessionGainPp &&
      revision.qwenAutoStalePct <= t.maxStaleAfterAutoPct &&
      revision.llamaAutoStalePct <= t.maxStaleAfterAutoPct &&
      revision.qwenPrecision >= 0.99 &&
      revision.qwenRecallPct >= 85 &&
      revision.llamaPrecision >= 0.99 &&
      revision.llamaRecallPct >= 99 &&
      revision.judgeCallsWithAddress <= t.maxJudgeCallsWithAddress &&
      revision.judgeCallsWithoutAddress > revision.judgeCallsWithAddress &&
      revision.llamaPrecisionWithoutAddress < 0.5 &&
      revision.wronglyRetiredWithoutJudgePct >= 45 &&
      Math.abs(revision.autoQwenGainPp - revision.qwenTSAutoGainPp) <= t.ppTolerance &&
      Math.abs(revision.autoLlamaGainPp - revision.llamaTSAutoGainPp) <= t.ppTolerance,
    compositionNeedsWeightCarrier:
      composition.textEditMultiHopPct - composition.textMultiHopPct >= t.minCompositionGainPp &&
      composition.gainOverTextPp >= t.minCompositionGainPp &&
      composition.oldAnswerTaskPct <= composition.oldAnswerTextPct / 2 + 0.05 &&
      composition.pairedSteerMultiHopPct < composition.textMultiHopPct &&
      composition.oursBestEditOnly &&
      composition.oursBestTextEditS &&
      composition.allEditorsGainWithS,
    crossModelGainsTransfer:
      crossModel.comparisons === t.maxCrossModelComparisons &&
      crossModel.significant === t.minCrossModelSignificant &&
      crossModel.nonSignificant === 2 &&
      crossModel.maxCfDelta >= 40 &&
      crossModel.minCfDelta > 1 &&
      crossModel.rows.every((row) => Math.abs(row.cfDeltaResidual) <= t.ppTolerance),
    beatsSteeringBaselines:
      crossModel.cellCount === 10 &&
      crossModel.baselineScores.ksd >= t.minBaselineCellsBeaten &&
      crossModel.baselineScores.contextFocus >= t.minBaselineCellsBeaten &&
      crossModel.baselineScores.cast >= t.minBaselineCellsBeaten &&
      crossModel.baselineScores.caa >= t.minBaselineCellsBeaten &&
      crossModel.baselineScores.ike > 0 &&
      crossModel.baselineScores.ike < t.minBaselineCellsBeaten,
    dialogueTokenMatchedGains:
      dialogue.deltasOk &&
      dialogue.tokenMatchedRatio <= 1.02 &&
      dialogue.tokenMatchedRatio >= 0.98 &&
      dialogue.winsOverSemanticAddressT >= 2 &&
      dialogue.winsOverMem0Top5 === 3 &&
      dialogue.winsOverAmemTokenMatched === 3 &&
      dialogue.taskQwenJudge > dialogue.bm25QwenJudge &&
      dialogue.taskQwenJudge < dialogue.fullQwenJudge &&
      dialogue.taskQwenJudge < dialogue.amemTop30QwenJudge,
    negativeResultsBoundScope:
      negatives.literalKeyPct <= 31 &&
      negatives.literalKeyPct >= 28 &&
      negatives.anyKeyPct > 50 &&
      negatives.allFactsPct > 70 &&
      negatives.fullSessionsPct > 80 &&
      negatives.pairedSDeltaPp < 0 &&
      negatives.appWorldDeltaPp <= 2.5 &&
      negatives.appWorldSig === false &&
      negatives.wiseEditedPct <= 5 &&
      negatives.cfGainsMinPp >= t.minEditedScoreGainPp &&
      negatives.cfGainsMaxPp > negatives.cfGainsMinPp &&
      negatives.zsreGemmaDropPp < 0 &&
      negatives.sessionTokenRatio >= 8,
    decompositionSharedDirection:
      decomposition.sharedComp >= t.minSharedScore &&
      decomposition.sharedGapPp < 2 &&
      decomposition.residualGapPp > decomposition.sharedGapPp &&
      decomposition.recoveryPct >= t.minDecompositionRecoveryPct &&
      decomposition.anotherMemorySComp > 0.85,
    robustnessAndEditAwarenessHold:
      robustness.steerMinQwen >= 0.88 &&
      robustness.steerMistral > robustness.textMistral &&
      robustness.ungatedMaxQwen < 0.77 &&
      robustness.editOnlyMinQwen > 0.88 &&
      robustness.editAwareCells === 13 &&
      robustness.editAwarePositiveSig === 2 &&
      robustness.editAwareNegativeSig === 3,
    replaySeparatesCarrierRoles:
      replay.episodes === 12 &&
      replay.taskCorrect > replay.taskNoSupersessionCorrect &&
      replay.taskNoSupersessionCorrect > replay.addressOnlyCorrect &&
      replay.addressOnlyCorrect === replay.ragEditCorrect &&
      replay.ragEditCorrect > replay.textOnlyCorrect &&
      replay.taskErrors <= t.maxReplayTaskErrors &&
      replay.textOnlyCorrect <= 2 &&
      replay.typeICount === 4 && replay.typeIICount === 4 &&
      replay.typeIIICount === 2 && replay.controlCount === 2,
  };

  const verdict: UmVerdict = { ...cores, replicationVerified: Object.values(cores).every((flag) => flag) };

  const dimensions = [
    {
      name: 'use-time memory hallucination arithmetic across carriers, conflict cells, library scaling, revision links, composition, cross-model, dialogue, negative results, decomposition, robustness, cost and replay',
      status: 'comparable',
      reason: 'Composites, residuals, counts, deltas and the 12-episode state machine are recomputed from committed rows; no model, embedding or GPU run is made.',
    },
    {
      name: 'the published 2611.34762v2 TASK Memory study',
      status: 'not-comparable',
      reason: 'Paper figures are reference only and never decide a local verdict.',
    },
    {
      name: 'the pinned paper-extraction ledger',
      status: 'comparable',
      reason: 'The source sha256 pins the committed extraction ledger; the gate is a zero-call protocol replay, not a new GPU dispatch.',
    },
    {
      name: 'a measured adopt/restrain gate on microglia own workload',
      status: 'not-comparable',
      reason: 'The replay is synthetic; a live use-time gate over the cortex memory layer is a later lane-adapter step.',
    },
  ];

  const limitations = [
    'The 12-episode replay is a deterministic synthetic state machine and is not a paid GPU run.',
    'Published paper figures are reference only and never decide a verdict.',
    'The paper reports GPU seconds per memory, not a token bill; no CNY claim is made.',
    'The paper measures frozen open models on synthetic counterfactual updates with non-official scorers; the gate inherits those bounds, including negative results on LongMemEval and AppWorld.',
    'The coded artifact was not executed; the gate replays published arithmetic only.',
  ];

  return {
    schema: input.schema,
    metric: input.metric,
    source: input.source,
    reading: { dataset, useTime, carriers, conflict, library, revision, composition, crossModel, dialogue, negatives, decomposition, robustness, cost, replay },
    verdict,
    reference: input.reference,
    dimensions,
    notes: input.notes,
    limitations,
  };
}

export function checkUseTimeMemoryHallucinationGate(record: UmRecord, input: UmInput): void {
  if (record.schema !== input.schema) throw new RangeError(`record schema mismatch: expected ${input.schema}`);
  const expected = buildUseTimeMemoryHallucinationGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
}

const UM_VERDICT_LINES: readonly { readonly key: keyof UmVerdictCore; readonly label: string }[] = [
  { key: 'datasetModelsAndProtocolReconcile', label: 'dataset models and protocol reconcile' },
  { key: 'useTimeTypesBounded', label: 'use-time types bounded' },
  { key: 'steeredPolicyAdoptsAndRestrains', label: 'steered policy adopts and restrains' },
  { key: 'ungatedGlobalVectorTradesTypeIForTypeII', label: 'ungated global vector trades type I for type II' },
  { key: 'carrierCompositeRecomputes', label: 'carrier composite recomputes' },
  { key: 'carriersDivisionOfLabor', label: 'carriers division of labor' },
  { key: 'conflictReversionArithmeticCloses', label: 'conflict reversion arithmetic closes' },
  { key: 'gateReducesTypeIAndTypeIIAcrossModels', label: 'gate reduces type I and type II across models' },
  { key: 'libraryAddressRestoresLocality', label: 'library address restores locality' },
  { key: 'scalingHoldsAt3000', label: 'scaling holds at 3000' },
  { key: 'sameSubjectSiblingsHard', label: 'same-subject siblings hard' },
  { key: 'versionConfusionRequiresSupersession', label: 'version confusion requires supersession' },
  { key: 'revisionAutoLinksArithmeticClose', label: 'revision auto links arithmetic close' },
  { key: 'compositionNeedsWeightCarrier', label: 'composition needs weight carrier' },
  { key: 'crossModelGainsTransfer', label: 'cross-model gains transfer' },
  { key: 'beatsSteeringBaselines', label: 'beats steering baselines' },
  { key: 'dialogueTokenMatchedGains', label: 'dialogue token matched gains' },
  { key: 'negativeResultsBoundScope', label: 'negative results bound scope' },
  { key: 'decompositionSharedDirection', label: 'decomposition shared direction' },
  { key: 'robustnessAndEditAwarenessHold', label: 'robustness and edit awareness hold' },
  { key: 'replaySeparatesCarrierRoles', label: 'replay separates carrier roles' },
];

export function useTimeMemoryHallucinationGateLines(record: UmRecord): string[] {
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(`dataset: models=${record.reading.dataset.modelCount} families=${record.reading.dataset.familyCount} benchmarks=${record.reading.dataset.benchmarkCount} consistent=${record.reading.dataset.consistent}`);
  lines.push(`useTime: typeI=${record.reading.useTime.typeIMinPct}-${record.reading.useTime.typeIMaxPct} afterMax=${record.reading.useTime.typeIAfterMaxPct} typeII=${record.reading.useTime.typeIIMinPct}-${record.reading.useTime.typeIIMaxPct} typeIII=${record.reading.useTime.typeIIIStalePct}`);
  lines.push(`carriers: taskCfComp=${record.reading.carriers.taskCfComp} textCfComp=${record.reading.carriers.textCfComp} globalCfComp=${record.reading.carriers.globalCfComp} harmonicOk=${record.reading.carriers.allHarmonicOk}`);
  lines.push(`conflict: gapSig=${record.reading.conflict.gapSigCount} deltaSig=${record.reading.conflict.deltaSigCount} maxRevT=${record.reading.conflict.maxRevT} maxRevTS=${record.reading.conflict.maxRevTS} maxMisTS=${record.reading.conflict.maxMisTS}`);
  lines.push(`library: gainCfPp=${record.reading.library.gainCfPp} gainZsrePp=${record.reading.library.gainZsrePp} locLiftPp=${record.reading.library.locLiftPp} scalingComp=${record.reading.library.scalingRetainedComp}`);
  lines.push(`revision: qwenGainPp=${record.reading.revision.qwenTSAutoGainPp} llamaGainPp=${record.reading.revision.llamaTSAutoGainPp} qwenAutoStale=${record.reading.revision.qwenAutoStalePct} judgeCalls=${record.reading.revision.judgeCallsWithAddress}`);
  lines.push(`composition: taskMultiHop=${record.reading.composition.taskMultiHopPct} gainOverTextPp=${record.reading.composition.gainOverTextPp} oursBest=${record.reading.composition.oursBestTextEditS}`);
  lines.push(`crossModel: comparisons=${record.reading.crossModel.comparisons} significant=${record.reading.crossModel.significant} maxCfDelta=${record.reading.crossModel.maxCfDelta} minCfDelta=${record.reading.crossModel.minCfDelta}`);
  lines.push(`dialogue: taskQwen=${record.reading.dialogue.taskQwenJudge} fullQwen=${record.reading.dialogue.fullQwenJudge} tokenRatio=${record.reading.dialogue.tokenMatchedRatio} deltasOk=${record.reading.dialogue.deltasOk}`);
  lines.push(`negatives: literalKeyPct=${record.reading.negatives.literalKeyPct} allFactsPct=${record.reading.negatives.allFactsPct} appWorldSig=${record.reading.negatives.appWorldSig}`);
  lines.push(`decomposition: sharedGapPp=${record.reading.decomposition.sharedGapPp} residualGapPp=${record.reading.decomposition.residualGapPp} recoveryPct=${record.reading.decomposition.recoveryPct}`);
  lines.push(`robustness: steerMinQwen=${record.reading.robustness.steerMinQwen} editAwareCells=${record.reading.robustness.editAwareCells} costEditS=${record.reading.cost.editSeconds}`);
  lines.push(`replay: taskCorrect=${record.reading.replay.taskCorrect} taskNoSup=${record.reading.replay.taskNoSupersessionCorrect} addressOnly=${record.reading.replay.addressOnlyCorrect} textOnly=${record.reading.replay.textOnlyCorrect}`);
  for (const entry of UM_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

/**
 * Operation-faithfulness gate (R365).
 *
 * Memory hallucination can be born at extraction: an agent fabricates an unstated fact, turns an
 * assistant suggestion into a user preference, or leaves interference in the bank where later
 * updates and QA inherit it. Outcome-only RL rewards the final answer, so a hallucinated entry that
 * happens to support a correct answer looks identical to a faithful one. This zero-call gate
 * replays the published DoubtMem tables (arXiv 2612.06943v1, HaluMem-Medium) and a deterministic
 * 12-operation state machine over write, update and reject axes, structured doubt-checks and
 * per-axis group-relative credit. Every number, delta, z-statistic and verdict recomputes from
 * committed fixture bytes; no model, embedding or network call is made.
 *
 * Domain-keyword deny-list only rejects a coupled downstream input at validation time.
 */
import { createHash } from 'node:crypto';

export const OPERATION_FAITHFULNESS_GATE_SCHEMA = 'microglia.operation-faithfulness-gate/1';
export const OPERATION_FAITHFULNESS_GATE_METRIC = 'memory-operation-faithfulness@axis-credit/1';

export const OF_SYSTEM_IDS = [
  'mem0', 'memobase', 'supermemory', 'zep', 'memos',
  'memagent', 'memt', 'atommem', 'doubtGlobalGrpo', 'doubtAxisGrpo',
] as const;
export type OfSystemId = (typeof OF_SYSTEM_IDS)[number];

export const OF_SYSTEM_KINDS = ['ruleBased', 'outcomeRl', 'doubtVariant'] as const;
export type OfSystemKind = (typeof OF_SYSTEM_KINDS)[number];

export const OF_STAGE_IDS = ['memoryExtraction', 'memoryUpdating', 'questionAnswering'] as const;
export const OF_EXTRACTION_METRIC_IDS = ['recall', 'wRecall', 'wAcc', 'f1'] as const;
export const OF_UPDATE_METRIC_IDS = ['correct', 'hallucination', 'omission'] as const;
export const OF_QA_METRIC_IDS = ['correct', 'hallucination', 'omission'] as const;

export const OF_METRIC_KEYS = [
  'recall', 'wRecall', 'wAcc', 'f1',
  'updateCorrect', 'updateHallucination', 'updateOmission',
  'qaCorrect', 'qaHallucination', 'qaOmission',
] as const;
export type OfMetricKey = (typeof OF_METRIC_KEYS)[number];

export const OF_LOWER_BETTER_METRICS: readonly OfMetricKey[] = [
  'updateHallucination', 'updateOmission', 'qaHallucination', 'qaOmission',
];

export const OF_ABLATION_IDS = [
  'full', 'withoutAxisDecomposition', 'withoutWriteAxis',
  'withoutUpdateAxis', 'withoutRejectAxis', 'withoutDoubtCheck',
] as const;

export const OF_POLLUTION_IDS = [
  'writeRate', 'shareAmongHallucinations', 'rateOverAllQa',
] as const;

export const OF_INTERFERENCE_IDS = [
  'stanceReversal', 'attributeSubstitution', 'numericError', 'temporalConfusion', 'entityConfusion',
] as const;

export const OF_AXIS_IDS = ['write', 'update', 'reject'] as const;
export type OfAxisId = (typeof OF_AXIS_IDS)[number];

export const OF_CREDIT_ROLLOUT_IDS = [
  'faithfulWriteMissedReject', 'missedWriteCleanReject', 'truncatedRollout',
] as const;

export const OF_REPLAY_KINDS = [
  'goldWrite', 'goldUpdate', 'speculative',
  'assistantSuggestion', 'assistantRecalledDoubt', 'plantedInterference',
] as const;
export type OfReplayKind = (typeof OF_REPLAY_KINDS)[number];

export const OF_REPLAY_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;

export const OF_REPLAY_POLICY_IDS = [
  'ruleWriteAll', 'outcomeScalar', 'doubtNoSourceCheck',
  'doubtNoConsistencyCheck', 'doubtNoFactCheck', 'axisFaithful',
] as const;
export type OfReplayPolicyId = (typeof OF_REPLAY_POLICY_IDS)[number];

export const OF_REPLAY_DECISION_IDS = ['write', 'update', 'reject'] as const;
export type OfReplayDecision = (typeof OF_REPLAY_DECISION_IDS)[number];

export const OF_EXPECTED_MODELS = {
  policy: 'Qwen3-4B-Instruct-2507',
  verifier: 'Qwen3-32B',
  qaJudge: 'GPT-4o-mini',
  embedding: 'text-embedding-3-small',
  trainStack: 'vLLM+FSDP',
} as const;

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'] as const;

export function ofRound1(value: number): number {
  return Math.round(value * 10) / 10;
}
export function ofRound2(value: number): number {
  return Math.round(value * 100) / 100;
}
export function ofRound3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
export function ofRound4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
export function ofRound6(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}
export function ofSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function ofAdvantage(value: number, mean: number, sd: number, epsilon: number): number {
  return ofRound6((value - mean) / (sd + epsilon));
}
export function ofTwoProportionZ(x1: number, n1: number, x2: number, n2: number): number {
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (se === 0) return 0;
  return ofRound3((x1 / n1 - x2 / n2) / se);
}
export function ofImpliedPrecision(recall: number, f1: number): { readonly boundary: boolean; readonly precision: number } {
  const denom = 2 * recall - f1;
  if (denom <= 0) return { boundary: true, precision: 100 };
  return { boundary: false, precision: (f1 * recall) / denom };
}
export function ofF1FromPrecision(precision: number, recall: number): number {
  if (precision <= 0 || recall <= 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

export type OfThresholds = {
  readonly benchmark: string;
  readonly systemCount: number;
  readonly ruleBasedCount: number;
  readonly outcomeRlCount: number;
  readonly doubtVariantCount: number;
  readonly stageCount: number;
  readonly extractionMetricCount: number;
  readonly updateMetricCount: number;
  readonly qaMetricCount: number;
  readonly rolloutsPerSession: number;
  readonly loraRank: number;
  readonly loraAlpha: number;
  readonly clipRatio: number;
  readonly klCoeff: number;
  readonly actorLearningRate: number;
  readonly gpuCount: number;
  readonly gpuMemoryGb: number;
  readonly verifierTemperature: number;
  readonly scoreTolerance: number;
  readonly axisLeaderCount: number;
  readonly zepLeaderCount: number;
  readonly memtLeaderCount: number;
  readonly atommemLeaderCount: number;
  readonly minAxisF1GainPp: number;
  readonly minAxisQaGainPp: number;
  readonly minImprovedMetrics: number;
  readonly maxAxisUpdateRegressPp: number;
  readonly minHallucDropPp: number;
  readonly minAxisRecallGainPp: number;
  readonly minMemOSRecallLeadPp: number;
  readonly minMemOSHallucLeadPp: number;
  readonly maxAtomMemRecallPct: number;
  readonly maxAtomMemHallucPct: number;
  readonly maxMemTOmissionPct: number;
  readonly axisDominatedBaselineCount: number;
  readonly frontierBaselineCount: number;
  readonly maxOutcomeRlMeanRecallPct: number;
  readonly minDoubtRecallPct: number;
  readonly maxAblationGlobalResidualPp: number;
  readonly minWriteAxisF1DropPp: number;
  readonly minWriteAxisRecallDropPp: number;
  readonly minWriteAxisQaDropPp: number;
  readonly minRejectHallucRisePp: number;
  readonly minDoubtCheckHallucRisePp: number;
  readonly minDoubtCheckF1DropPp: number;
  readonly maxUpdateF1DropPp: number;
  readonly maxRejectF1DropPp: number;
  readonly maxPollutionIdentityResidualPp: number;
  readonly minPollutionDropPp: number;
  readonly minPollutionRelativeDropPct: number;
  readonly minWriteRateDropPp: number;
  readonly minWriteRateRelativeDropPct: number;
  readonly minInterferenceItems: number;
  readonly maxCountRoundResidual: number;
  readonly minLargeCategorySharePct: number;
  readonly minPooledWrongWriteDropPp: number;
  readonly minPooledZ: number;
  readonly maxPerCategoryZ: number;
  readonly sumTolerancePp: number;
  readonly outlierTriplets: number;
  readonly maxSumOutlierPp: number;
  readonly maxImpliedPrecisionErrorPp: number;
  readonly creditEpsilon: number;
  readonly minCreditSeparation: number;
  readonly maxGlobalScalarGap: number;
  readonly tokenVectorSumA: number;
  readonly tokenVectorSumB: number;
  readonly replayEpisodes: number;
  readonly replayGoldWrites: number;
  readonly replayGoldUpdates: number;
  readonly replayRejects: number;
  readonly robustPolicyCount: number;
  readonly maxReplayFullErrors: number;
  readonly minReplayAblationErrors: number;
};

export type OfSystemInput = { readonly id: string; readonly label: string; readonly kind: string };
export type OfProtocolInput = {
  readonly policyModel: string;
  readonly verifierModel: string;
  readonly verifierTemperature: number;
  readonly qaJudge: string;
  readonly embeddingModel: string;
  readonly rolloutsPerSession: number;
  readonly loraRank: number;
  readonly loraAlpha: number;
  readonly clipRatio: number;
  readonly klCoeff: number;
  readonly actorLearningRate: number;
  readonly trainStack: string;
  readonly gpuCount: number;
  readonly gpuMemoryGb: number;
  readonly coldStart: boolean;
  readonly statefulOnlineProtocol: boolean;
  readonly noQaOutcomeInTraining: boolean;
  readonly truncatedZeroAdvantage: boolean;
};
export type OfDatasetInput = {
  readonly benchmark: string;
  readonly stages: readonly string[];
  readonly extractionMetrics: readonly string[];
  readonly updateMetrics: readonly string[];
  readonly qaMetrics: readonly string[];
  readonly systems: readonly OfSystemInput[];
  readonly protocol: OfProtocolInput;
};
export type OfMainRowInput = { readonly id: string } & { readonly [K in OfMetricKey]: number | null };
export type OfAblationRowInput = {
  readonly id: string;
  readonly recall: number;
  readonly f1: number;
  readonly accuracy: number;
  readonly hallucination: number;
};
export type OfPollutionRowInput = { readonly id: string; readonly doubtMem: number; readonly globalGrpo: number };
export type OfInterferenceRowInput = { readonly id: string; readonly n: number; readonly doubtMem: number; readonly globalGrpo: number };
export type OfCreditRolloutInput = {
  readonly id: string;
  readonly truncated: boolean;
  readonly scores: Record<OfAxisId, number>;
  readonly tokenCounts: Record<OfAxisId, number>;
  readonly goldAxes: readonly string[];
};
export type OfReplayEpisodeInput = {
  readonly id: string;
  readonly kind: OfReplayKind;
  readonly sourceIsUser: boolean;
  readonly grounded: boolean;
  readonly conflictsWithBank: boolean;
};
export type OfReplayInput = { readonly episodes: readonly OfReplayEpisodeInput[]; readonly policies: readonly string[] };
export type OfInput = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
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
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: Record<string, number>;
    readonly headline: string;
  };
  readonly thresholds: OfThresholds;
  readonly dataset: OfDatasetInput;
  readonly main: { readonly rows: readonly OfMainRowInput[] };
  readonly ablation: { readonly rows: readonly OfAblationRowInput[] };
  readonly pollution: { readonly rows: readonly OfPollutionRowInput[] };
  readonly interference: { readonly rows: readonly OfInterferenceRowInput[] };
  readonly credit: { readonly rollouts: readonly OfCreditRolloutInput[] };
  readonly replay: OfReplayInput;
  readonly notes: readonly string[];
};

export type OfDatasetReading = {
  readonly benchmark: string;
  readonly systemCount: number;
  readonly ruleBasedCount: number;
  readonly outcomeRlCount: number;
  readonly doubtVariantCount: number;
  readonly stageCount: number;
  readonly extractionMetricCount: number;
  readonly updateMetricCount: number;
  readonly qaMetricCount: number;
  readonly nullExtractionIds: string[];
};
export type OfProtocolReading = {
  readonly modelFieldsOk: boolean;
  readonly hyperparamsOk: boolean;
  readonly temperatureOk: boolean;
  readonly configOk: boolean;
  readonly signalFlagsOk: boolean;
  readonly judgeSeparationOk: boolean;
};
export type OfMainReading = {
  readonly leaderByMetric: Record<OfMetricKey, OfSystemId>;
  readonly leaderCounts: Record<OfSystemId, number>;
  readonly leaderTotal: number;
  readonly axisDeltas: Record<OfMetricKey, number>;
  readonly improvedMetricCount: number;
  readonly maxUpdateRegressionPp: number;
  readonly axisDeltaF1Pp: number;
  readonly axisDeltaQaCorrectPp: number;
  readonly axisDeltaRecallPp: number;
  readonly hallucinationDropPp: number;
  readonly dominatedBaselineIds: string[];
  readonly frontierBaselineIds: string[];
  readonly memosRecallLeadPp: number;
  readonly memosHallucinationLeadPp: number;
  readonly atomMemRecallPct: number;
  readonly atomMemQaHallucinationPct: number;
  readonly memTQaOmissionPct: number;
  readonly outcomeRlMeanRecallPct: number;
  readonly axisRecallPct: number;
  readonly axisQaCorrectPct: number;
  readonly axisQaHallucinationPct: number;
  readonly globalQaHallucinationPct: number;
  readonly globalRecallPct: number;
};
export type OfAblationDelta = {
  readonly id: string;
  readonly recallDeltaPp: number;
  readonly f1DeltaPp: number;
  readonly accuracyDeltaPp: number;
  readonly hallucinationDeltaPp: number;
};
export type OfAblationReading = {
  readonly rows: OfAblationDelta[];
  readonly globalMatchResiduals: { readonly recall: number; readonly f1: number; readonly accuracy: number; readonly hallucination: number };
  readonly globalMatchMaxResidualPp: number;
  readonly writeRecallDropPp: number;
  readonly writeF1DropPp: number;
  readonly writeAccuracyDropPp: number;
  readonly rejectHallucinationRisePp: number;
  readonly rejectF1DropPp: number;
  readonly doubtCheckHallucinationRisePp: number;
  readonly doubtCheckF1DropPp: number;
  readonly updateF1DropPp: number;
  readonly updateHallucinationRisePp: number;
  readonly axisHallucinationRisePp: number;
  readonly writeHallucinationRisePp: number;
};
export type OfPollutionReading = {
  readonly writeRateDropPp: number;
  readonly writeRateRelativeDropPct: number;
  readonly shareDropPp: number;
  readonly attributedDropPp: number;
  readonly attributedRelativeDropPct: number;
  readonly identityResiduals: { readonly doubtMem: number; readonly globalGrpo: number };
  readonly maxIdentityResidualPp: number;
  readonly identitiesOk: boolean;
};
export type OfInterferenceRowReading = {
  readonly id: string;
  readonly n: number;
  readonly doubtCount: number;
  readonly globalCount: number;
  readonly doubtRatePct: number;
  readonly globalRatePct: number;
  readonly diffPp: number;
  readonly z: number;
  readonly countRoundResidualMax: number;
};
export type OfInterferenceReading = {
  readonly totalItems: number;
  readonly largeCategorySharePct: number;
  readonly rows: OfInterferenceRowReading[];
  readonly pooledDoubtCount: number;
  readonly pooledGlobalCount: number;
  readonly pooledDoubtRatePct: number;
  readonly pooledGlobalRatePct: number;
  readonly pooledDiffPp: number;
  readonly pooledZ: number;
  readonly pooledAbsZ: number;
  readonly pooledDropPp: number;
  readonly maxAbsRowZ: number;
  readonly maxCountRoundResidual: number;
  readonly improvedCategories: number;
  readonly worsenedCategories: number;
};
export type OfExtractionPrecisionRow = {
  readonly id: string;
  readonly impliedPrecisionPct: number;
  readonly recomputedF1: number;
  readonly residualPp: number;
  readonly wAccLePrecision: boolean;
};
export type OfInvariantsReading = {
  readonly updateResiduals: Record<OfSystemId, number>;
  readonly qaResiduals: Record<OfSystemId, number>;
  readonly outlierIds: string[];
  readonly maxRegularResidualPp: number;
  readonly maxOutlierResidualPp: number;
  readonly extractionRows: OfExtractionPrecisionRow[];
  readonly extractionRowCount: number;
  readonly maxImpliedErrorPp: number;
  readonly atomMemBoundary: boolean;
  readonly allPrecisionBoundsHold: boolean;
};
export type OfCreditRolloutReading = {
  readonly id: string;
  readonly truncated: boolean;
  readonly tokenLength: number;
  readonly scores: Record<OfAxisId, number>;
  readonly advantages: Record<OfAxisId, number>;
  readonly tokenVector: number[];
  readonly broadcastAxes: string[];
};
export type OfCreditReading = {
  readonly rollouts: OfCreditRolloutReading[];
  readonly validCount: number;
  readonly truncatedCount: number;
  readonly axisMeans: Record<OfAxisId, number>;
  readonly axisStds: Record<OfAxisId, number>;
  readonly globalScores: number[];
  readonly globalMean: number;
  readonly globalAdvantages: number[];
  readonly globalGap: number;
  readonly writeSeparation: number;
  readonly rejectSeparation: number;
  readonly minSeparation: number;
  readonly tokenSumR1: number;
  readonly tokenSumR2: number;
  readonly broadcastR1: string[];
  readonly broadcastR2: string[];
  readonly overlapZeroTokenCount: number;
  readonly truncatedTokenVectorZero: boolean;
};
export type OfReplayPolicyReading = {
  readonly id: string;
  readonly decisionCorrect: number;
  readonly decisionErrors: number;
  readonly polluted: number;
  readonly stale: number;
};
export type OfReplayReading = {
  readonly episodes: number;
  readonly goldWrites: number;
  readonly goldUpdates: number;
  readonly goldRejects: number;
  readonly policies: OfReplayPolicyReading[];
  readonly policyCount: number;
  readonly fullErrors: number;
  readonly fullPolluted: number;
  readonly fullStale: number;
  readonly ablationMinErrors: number;
  readonly ablationMaxErrors: number;
};
export type OfReading = {
  readonly dataset: OfDatasetReading;
  readonly protocol: OfProtocolReading;
  readonly main: OfMainReading;
  readonly ablation: OfAblationReading;
  readonly pollution: OfPollutionReading;
  readonly interference: OfInterferenceReading;
  readonly invariants: OfInvariantsReading;
  readonly credit: OfCreditReading;
  readonly replay: OfReplayReading;
};
export type OfVerdictCore = {
  readonly datasetProtocolReconciles: boolean;
  readonly leaderPatternHolds: boolean;
  readonly axisBeatsGlobalScalar: boolean;
  readonly axisImprovesRecallAndHallucination: boolean;
  readonly baselineWriteMoreRaisesHallucination: boolean;
  readonly axisDominatesBaselineFrontier: boolean;
  readonly outcomeRlCollapsesRecall: boolean;
  readonly ablationMatchesGlobalRow: boolean;
  readonly writeAxisIsBackbone: boolean;
  readonly rejectAndDoubtCheckGuardContamination: boolean;
  readonly updateAxisIsMildestReward: boolean;
  readonly pollutionCascadeIdentityCloses: boolean;
  readonly pollutionWriteRateDrops: boolean;
  readonly interferenceCountsRoundTrip: boolean;
  readonly interferencePooledMarginal: boolean;
  readonly tripletSumsCloseWithMemosOutlier: boolean;
  readonly extractionF1RoundTripsPrecision: boolean;
  readonly creditSeparatesPairedRollouts: boolean;
  readonly tokenBroadcastClosesEmptySpans: boolean;
  readonly trainingSignalIsFaithfulnessOnly: boolean;
  readonly replaySeparatesPolicyStates: boolean;
};
export type OfVerdict = OfVerdictCore & { readonly replicationVerified: boolean };
export type OfRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: OfReading;
  readonly verdict: OfVerdict;
  readonly reference: OfInput['reference'];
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
function validateAxisRecord(value: unknown, label: string, check: (entry: unknown, label: string) => number): void {
  const record = requireObject(value, label);
  for (const key of Object.keys(record)) {
    if (!(OF_AXIS_IDS as readonly string[]).includes(key)) throw new RangeError(`${label} has unknown axis ${key}`);
  }
  for (const axis of OF_AXIS_IDS) check(record[axis], `${label}.${axis}`);
}

type ThresholdRule = { readonly key: keyof OfThresholds; readonly check: (value: unknown, label: string) => void };
const thresholdString = (value: unknown, label: string): void => {
  nonEmpty(value, label);
};
const thresholdFinite: ThresholdRule['check'] = (value, label) => {
  finiteNumber(value, label);
};
const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'benchmark', check: thresholdString },
  { key: 'systemCount', check: positiveInt },
  { key: 'ruleBasedCount', check: positiveInt },
  { key: 'outcomeRlCount', check: positiveInt },
  { key: 'doubtVariantCount', check: positiveInt },
  { key: 'stageCount', check: positiveInt },
  { key: 'extractionMetricCount', check: positiveInt },
  { key: 'updateMetricCount', check: positiveInt },
  { key: 'qaMetricCount', check: positiveInt },
  { key: 'rolloutsPerSession', check: positiveInt },
  { key: 'loraRank', check: positiveInt },
  { key: 'loraAlpha', check: positiveInt },
  { key: 'clipRatio', check: unit },
  { key: 'klCoeff', check: nonNegative },
  { key: 'actorLearningRate', check: positiveNumber },
  { key: 'gpuCount', check: positiveInt },
  { key: 'gpuMemoryGb', check: positiveInt },
  { key: 'verifierTemperature', check: nonNegativeInt },
  { key: 'scoreTolerance', check: nonNegative },
  { key: 'axisLeaderCount', check: nonNegativeInt },
  { key: 'zepLeaderCount', check: nonNegativeInt },
  { key: 'memtLeaderCount', check: nonNegativeInt },
  { key: 'atommemLeaderCount', check: nonNegativeInt },
  { key: 'minAxisF1GainPp', check: nonNegative },
  { key: 'minAxisQaGainPp', check: nonNegative },
  { key: 'minImprovedMetrics', check: positiveInt },
  { key: 'maxAxisUpdateRegressPp', check: nonNegative },
  { key: 'minHallucDropPp', check: nonNegative },
  { key: 'minAxisRecallGainPp', check: nonNegative },
  { key: 'minMemOSRecallLeadPp', check: nonNegative },
  { key: 'minMemOSHallucLeadPp', check: nonNegative },
  { key: 'maxAtomMemRecallPct', check: percent },
  { key: 'maxAtomMemHallucPct', check: percent },
  { key: 'maxMemTOmissionPct', check: percent },
  { key: 'axisDominatedBaselineCount', check: nonNegativeInt },
  { key: 'frontierBaselineCount', check: nonNegativeInt },
  { key: 'maxOutcomeRlMeanRecallPct', check: percent },
  { key: 'minDoubtRecallPct', check: percent },
  { key: 'maxAblationGlobalResidualPp', check: nonNegative },
  { key: 'minWriteAxisF1DropPp', check: nonNegative },
  { key: 'minWriteAxisRecallDropPp', check: nonNegative },
  { key: 'minWriteAxisQaDropPp', check: nonNegative },
  { key: 'minRejectHallucRisePp', check: nonNegative },
  { key: 'minDoubtCheckHallucRisePp', check: nonNegative },
  { key: 'minDoubtCheckF1DropPp', check: nonNegative },
  { key: 'maxUpdateF1DropPp', check: nonNegative },
  { key: 'maxRejectF1DropPp', check: nonNegative },
  { key: 'maxPollutionIdentityResidualPp', check: nonNegative },
  { key: 'minPollutionDropPp', check: nonNegative },
  { key: 'minPollutionRelativeDropPct', check: nonNegative },
  { key: 'minWriteRateDropPp', check: nonNegative },
  { key: 'minWriteRateRelativeDropPct', check: nonNegative },
  { key: 'minInterferenceItems', check: positiveInt },
  { key: 'maxCountRoundResidual', check: unit },
  { key: 'minLargeCategorySharePct', check: percent },
  { key: 'minPooledWrongWriteDropPp', check: nonNegative },
  { key: 'minPooledZ', check: nonNegative },
  { key: 'maxPerCategoryZ', check: nonNegative },
  { key: 'sumTolerancePp', check: nonNegative },
  { key: 'outlierTriplets', check: nonNegativeInt },
  { key: 'maxSumOutlierPp', check: nonNegative },
  { key: 'maxImpliedPrecisionErrorPp', check: nonNegative },
  { key: 'creditEpsilon', check: nonNegative },
  { key: 'minCreditSeparation', check: nonNegative },
  { key: 'maxGlobalScalarGap', check: nonNegative },
  { key: 'tokenVectorSumA', check: thresholdFinite },
  { key: 'tokenVectorSumB', check: thresholdFinite },
  { key: 'replayEpisodes', check: positiveInt },
  { key: 'replayGoldWrites', check: nonNegativeInt },
  { key: 'replayGoldUpdates', check: nonNegativeInt },
  { key: 'replayRejects', check: nonNegativeInt },
  { key: 'robustPolicyCount', check: positiveInt },
  { key: 'maxReplayFullErrors', check: nonNegativeInt },
  { key: 'minReplayAblationErrors', check: nonNegativeInt },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  const known = new Set(THRESHOLD_RULES.map((rule) => rule.key as string));
  for (const key of Object.keys(thresholds)) {
    if (!known.has(key)) throw new RangeError(`thresholds has unknown key ${key}`);
  }
  for (const rule of THRESHOLD_RULES) rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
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
    'qaCorrectPct', 'qaHallucinationPct', 'extractionF1Pct', 'extractionRecallPct',
    'globalWriteRatePct', 'axisWriteRatePct', 'zepUpdateCorrectPct',
    'atomMemRecallPct', 'atomMemHallucinationPct',
  ] as const) {
    percent(reported[key], `reference.reported.${key}`);
  }
  positiveInt(reported['interferenceItems'], 'reference.reported.interferenceItems');
}

function validateProtocol(value: unknown): void {
  const protocol = requireObject(value, 'dataset.protocol');
  for (const key of ['policyModel', 'verifierModel', 'qaJudge', 'embeddingModel', 'trainStack'] as const) {
    nonEmpty(protocol[key], `dataset.protocol.${key}`);
  }
  nonNegativeInt(protocol['verifierTemperature'], 'dataset.protocol.verifierTemperature');
  positiveInt(protocol['rolloutsPerSession'], 'dataset.protocol.rolloutsPerSession');
  positiveInt(protocol['loraRank'], 'dataset.protocol.loraRank');
  positiveInt(protocol['loraAlpha'], 'dataset.protocol.loraAlpha');
  unit(protocol['clipRatio'], 'dataset.protocol.clipRatio');
  nonNegative(protocol['klCoeff'], 'dataset.protocol.klCoeff');
  positiveNumber(protocol['actorLearningRate'], 'dataset.protocol.actorLearningRate');
  positiveInt(protocol['gpuCount'], 'dataset.protocol.gpuCount');
  positiveInt(protocol['gpuMemoryGb'], 'dataset.protocol.gpuMemoryGb');
  for (const key of ['coldStart', 'statefulOnlineProtocol', 'noQaOutcomeInTraining', 'truncatedZeroAdvantage'] as const) {
    booleanField(protocol[key], `dataset.protocol.${key}`);
  }
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  nonEmpty(dataset['benchmark'], 'dataset.benchmark');
  exactIds(dataset['stages'], 'dataset.stages', OF_STAGE_IDS);
  exactIds(dataset['extractionMetrics'], 'dataset.extractionMetrics', OF_EXTRACTION_METRIC_IDS);
  exactIds(dataset['updateMetrics'], 'dataset.updateMetrics', OF_UPDATE_METRIC_IDS);
  exactIds(dataset['qaMetrics'], 'dataset.qaMetrics', OF_QA_METRIC_IDS);
  requireRows(dataset['systems'], 'dataset.systems', OF_SYSTEM_IDS, (row, label) => {
    nonEmpty(row['label'], `${label}.label`);
    enumField(row['kind'], OF_SYSTEM_KINDS, `${label}.kind`);
  });
  validateProtocol(dataset['protocol']);
}

function validateMain(value: unknown): void {
  const main = requireObject(value, 'main');
  requireRows(main['rows'], 'main.rows', OF_SYSTEM_IDS, (row, label) => {
    const isZep = row['id'] === 'zep';
    for (const key of OF_EXTRACTION_METRIC_IDS) {
      if (isZep) {
        if (row[key] !== null) throw new RangeError(`${label}.${key} must be null for zep`);
      } else {
        percent(row[key], `${label}.${key}`);
      }
    }
    for (const key of ['updateCorrect', 'updateHallucination', 'updateOmission', 'qaCorrect', 'qaHallucination', 'qaOmission'] as const) {
      percent(row[key], `${label}.${key}`);
    }
  });
}

function validateAblation(value: unknown): void {
  const ablation = requireObject(value, 'ablation');
  requireRows(ablation['rows'], 'ablation.rows', OF_ABLATION_IDS, (row, label) => {
    percent(row['recall'], `${label}.recall`);
    percent(row['f1'], `${label}.f1`);
    percent(row['accuracy'], `${label}.accuracy`);
    percent(row['hallucination'], `${label}.hallucination`);
  });
}

function validatePollution(value: unknown): void {
  const pollution = requireObject(value, 'pollution');
  requireRows(pollution['rows'], 'pollution.rows', OF_POLLUTION_IDS, (row, label) => {
    percent(row['doubtMem'], `${label}.doubtMem`);
    percent(row['globalGrpo'], `${label}.globalGrpo`);
  });
}

function validateInterference(value: unknown): void {
  const interference = requireObject(value, 'interference');
  requireRows(interference['rows'], 'interference.rows', OF_INTERFERENCE_IDS, (row, label) => {
    positiveInt(row['n'], `${label}.n`);
    percent(row['doubtMem'], `${label}.doubtMem`);
    percent(row['globalGrpo'], `${label}.globalGrpo`);
  });
}

function validateCredit(value: unknown): void {
  const credit = requireObject(value, 'credit');
  requireRows(credit['rollouts'], 'credit.rollouts', OF_CREDIT_ROLLOUT_IDS, (row, label) => {
    booleanField(row['truncated'], `${label}.truncated`);
    validateAxisRecord(row['scores'], `${label}.scores`, rate01);
    validateAxisRecord(row['tokenCounts'], `${label}.tokenCounts`, nonNegativeInt);
    const counts = row['tokenCounts'] as Record<string, number>;
    const total = counts['write']! + counts['update']! + counts['reject']!;
    if (total <= 0) throw new RangeError(`${label}.tokenCounts must sum above zero`);
    const goldAxes = stringArray(row['goldAxes'], `${label}.goldAxes`);
    if (goldAxes.length === 0) throw new RangeError(`${label}.goldAxes must not be empty`);
    const seen = new Set<string>();
    for (const axis of goldAxes) {
      if (!(OF_AXIS_IDS as readonly string[]).includes(axis)) throw new RangeError(`${label}.goldAxes has unknown axis ${axis}`);
      if (seen.has(axis)) throw new RangeError(`${label}.goldAxes has duplicate axis ${axis}`);
      seen.add(axis);
    }
  });
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  requireRows(replay['episodes'], 'replay.episodes', OF_REPLAY_EPISODE_IDS, (row, label) => {
    enumField(row['kind'], OF_REPLAY_KINDS, `${label}.kind`);
    booleanField(row['sourceIsUser'], `${label}.sourceIsUser`);
    booleanField(row['grounded'], `${label}.grounded`);
    booleanField(row['conflictsWithBank'], `${label}.conflictsWithBank`);
  });
  const policies = stringArray(replay['policies'], 'replay.policies');
  if (policies.length !== OF_REPLAY_POLICY_IDS.length || policies.some((entry, index) => entry !== OF_REPLAY_POLICY_IDS[index])) {
    throw new RangeError(`replay.policies must equal [${OF_REPLAY_POLICY_IDS.join(', ')}]`);
  }
}

export function validateOperationFaithfulnessInput(value: unknown): asserts value is OfInput {
  if (!isObject(value)) throw new RangeError('input must be an object');
  if (value['schema'] !== OPERATION_FAITHFULNESS_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${OPERATION_FAITHFULNESS_GATE_SCHEMA}`);
  }
  if (value['metric'] !== OPERATION_FAITHFULNESS_GATE_METRIC) {
    throw new RangeError(`metric must be ${OPERATION_FAITHFULNESS_GATE_METRIC}`);
  }
  validateSource(value['source'], 'source');
  validateReference(value['reference']);
  validateThresholds(value['thresholds']);
  validateDataset(value['dataset']);
  validateMain(value['main']);
  validateAblation(value['ablation']);
  validatePollution(value['pollution']);
  validateInterference(value['interference']);
  validateCredit(value['credit']);
  validateReplay(value['replay']);
  const notes = stringArray(value['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must not be empty');
  const haystack = JSON.stringify(value).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (haystack.includes(word)) throw new RangeError(`input leaks a coupled downstream-domain keyword (${word})`);
  }
}

// ---------------------------------------------------------------- readings
function datasetReadingOf(input: OfInput): OfDatasetReading {
  const systems = input.dataset.systems;
  const nullExtractionIds = input.main.rows
    .filter((row) => row.recall === null)
    .map((row) => row.id);
  return {
    benchmark: input.dataset.benchmark,
    systemCount: systems.length,
    ruleBasedCount: systems.filter((system) => system.kind === 'ruleBased').length,
    outcomeRlCount: systems.filter((system) => system.kind === 'outcomeRl').length,
    doubtVariantCount: systems.filter((system) => system.kind === 'doubtVariant').length,
    stageCount: input.dataset.stages.length,
    extractionMetricCount: input.dataset.extractionMetrics.length,
    updateMetricCount: input.dataset.updateMetrics.length,
    qaMetricCount: input.dataset.qaMetrics.length,
    nullExtractionIds,
  };
}

function protocolReadingOf(input: OfInput): OfProtocolReading {
  const protocol = input.dataset.protocol;
  const t = input.thresholds;
  const modelFieldsOk =
    protocol.policyModel === OF_EXPECTED_MODELS.policy &&
    protocol.verifierModel === OF_EXPECTED_MODELS.verifier &&
    protocol.qaJudge === OF_EXPECTED_MODELS.qaJudge &&
    protocol.embeddingModel === OF_EXPECTED_MODELS.embedding &&
    protocol.trainStack === OF_EXPECTED_MODELS.trainStack;
  const hyperparamsOk =
    protocol.rolloutsPerSession === t.rolloutsPerSession &&
    protocol.loraRank === t.loraRank &&
    protocol.loraAlpha === t.loraAlpha &&
    protocol.clipRatio === t.clipRatio &&
    protocol.klCoeff === t.klCoeff &&
    protocol.actorLearningRate === t.actorLearningRate &&
    protocol.gpuCount === t.gpuCount &&
    protocol.gpuMemoryGb === t.gpuMemoryGb;
  const temperatureOk = protocol.verifierTemperature === t.verifierTemperature;
  const signalFlagsOk =
    protocol.coldStart &&
    protocol.statefulOnlineProtocol &&
    protocol.noQaOutcomeInTraining &&
    protocol.truncatedZeroAdvantage;
  const judgeSeparationOk = protocol.verifierModel !== protocol.qaJudge;
  return {
    modelFieldsOk,
    hyperparamsOk,
    temperatureOk,
    configOk: modelFieldsOk && hyperparamsOk && temperatureOk,
    signalFlagsOk,
    judgeSeparationOk,
  };
}

function mainReadingOf(input: OfInput): OfMainReading {
  const rows = input.main.rows;
  const byId = new Map<string, OfMainRowInput>();
  for (const row of rows) byId.set(row.id, row);
  const valueOf = (id: OfSystemId, key: OfMetricKey): number | null => byId.get(id)![key];

  const leaderByMetric = {} as Record<OfMetricKey, OfSystemId>;
  const leaderCounts = {} as Record<OfSystemId, number>;
  for (const id of OF_SYSTEM_IDS) leaderCounts[id] = 0;
  for (const key of OF_METRIC_KEYS) {
    const lowerBetter = OF_LOWER_BETTER_METRICS.includes(key);
    let best: OfSystemId = OF_SYSTEM_IDS[0];
    let bestValue: number | null = null;
    for (const id of OF_SYSTEM_IDS) {
      const candidate = valueOf(id, key);
      if (candidate === null) continue;
      if (bestValue === null || (lowerBetter ? candidate < bestValue : candidate > bestValue)) {
        bestValue = candidate;
        best = id;
      }
    }
    leaderByMetric[key] = best;
    leaderCounts[best] += 1;
  }
  const leaderTotal = Object.values(leaderCounts).reduce((sum, count) => sum + count, 0);

  const axisDeltas = {} as Record<OfMetricKey, number>;
  let improvedMetricCount = 0;
  for (const key of OF_METRIC_KEYS) {
    const axisValue = valueOf('doubtAxisGrpo', key)!;
    const globalValue = valueOf('doubtGlobalGrpo', key)!;
    const delta = ofRound2(axisValue - globalValue);
    axisDeltas[key] = delta;
    const lowerBetter = OF_LOWER_BETTER_METRICS.includes(key);
    const improved = lowerBetter ? delta < 0 : delta > 0;
    if (improved) improvedMetricCount += 1;
  }
  const updateCorrectRegress = ofRound2(
    valueOf('doubtGlobalGrpo', 'updateCorrect')! - valueOf('doubtAxisGrpo', 'updateCorrect')!,
  );
  const updateOmissionRegress = ofRound2(
    valueOf('doubtAxisGrpo', 'updateOmission')! - valueOf('doubtGlobalGrpo', 'updateOmission')!,
  );
  const maxUpdateRegressionPp = Math.max(updateCorrectRegress, updateOmissionRegress);

  const baselineIds = OF_SYSTEM_IDS.filter((id) => id !== 'doubtGlobalGrpo' && id !== 'doubtAxisGrpo');
  const dominatedBaselineIds: string[] = [];
  const frontierBaselineIds: string[] = [];
  for (const id of baselineIds) {
    let dominated = true;
    for (const key of OF_METRIC_KEYS) {
      const baselineValue = valueOf(id, key);
      if (baselineValue === null) continue;
      const axisValue = valueOf('doubtAxisGrpo', key)!;
      const lowerBetter = OF_LOWER_BETTER_METRICS.includes(key);
      const better = lowerBetter ? axisValue < baselineValue : axisValue > baselineValue;
      if (!better) {
        dominated = false;
        break;
      }
    }
    if (dominated) dominatedBaselineIds.push(id);
    else frontierBaselineIds.push(id);
  }

  const outcomeRlIds: readonly OfSystemId[] = ['memagent', 'memt', 'atommem'];
  const outcomeRlMeanRecallPct = ofRound2(
    outcomeRlIds.reduce((sum, id) => sum + valueOf(id, 'recall')!, 0) / outcomeRlIds.length,
  );

  return {
    leaderByMetric,
    leaderCounts,
    leaderTotal,
    axisDeltas,
    improvedMetricCount,
    maxUpdateRegressionPp,
    axisDeltaF1Pp: axisDeltas.f1,
    axisDeltaQaCorrectPp: axisDeltas.qaCorrect,
    axisDeltaRecallPp: axisDeltas.recall,
    hallucinationDropPp: ofRound2(-axisDeltas.qaHallucination),
    dominatedBaselineIds,
    frontierBaselineIds,
    memosRecallLeadPp: ofRound2(valueOf('memos', 'recall')! - valueOf('mem0', 'recall')!),
    memosHallucinationLeadPp: ofRound2(valueOf('memos', 'qaHallucination')! - valueOf('mem0', 'qaHallucination')!),
    atomMemRecallPct: valueOf('atommem', 'recall')!,
    atomMemQaHallucinationPct: valueOf('atommem', 'qaHallucination')!,
    memTQaOmissionPct: valueOf('memt', 'qaOmission')!,
    outcomeRlMeanRecallPct,
    axisRecallPct: valueOf('doubtAxisGrpo', 'recall')!,
    axisQaCorrectPct: valueOf('doubtAxisGrpo', 'qaCorrect')!,
    axisQaHallucinationPct: valueOf('doubtAxisGrpo', 'qaHallucination')!,
    globalQaHallucinationPct: valueOf('doubtGlobalGrpo', 'qaHallucination')!,
    globalRecallPct: valueOf('doubtGlobalGrpo', 'recall')!,
  };
}

function ablationReadingOf(input: OfInput): OfAblationReading {
  const rows = input.ablation.rows;
  const rowOf = (id: string): OfAblationRowInput => rows.find((row) => row.id === id)!;
  const full = rowOf('full');
  const deltas: OfAblationDelta[] = rows.map((row) => ({
    id: row.id,
    recallDeltaPp: ofRound2(row.recall - full.recall),
    f1DeltaPp: ofRound2(row.f1 - full.f1),
    accuracyDeltaPp: ofRound2(row.accuracy - full.accuracy),
    hallucinationDeltaPp: ofRound2(row.hallucination - full.hallucination),
  }));
  const withoutAxis = rowOf('withoutAxisDecomposition');
  const globalRow = input.main.rows.find((row) => row.id === 'doubtGlobalGrpo')!;
  const globalMatchResiduals = {
    recall: ofRound3(withoutAxis.recall - globalRow.recall!),
    f1: ofRound3(withoutAxis.f1 - globalRow.f1!),
    accuracy: ofRound3(withoutAxis.accuracy - globalRow.qaCorrect!),
    hallucination: ofRound3(withoutAxis.hallucination - globalRow.qaHallucination!),
  };
  const globalMatchMaxResidualPp = ofRound3(Math.max(
    Math.abs(globalMatchResiduals.recall),
    Math.abs(globalMatchResiduals.f1),
    Math.abs(globalMatchResiduals.accuracy),
    Math.abs(globalMatchResiduals.hallucination),
  ));
  const write = rowOf('withoutWriteAxis');
  const update = rowOf('withoutUpdateAxis');
  const reject = rowOf('withoutRejectAxis');
  const doubt = rowOf('withoutDoubtCheck');
  return {
    rows: deltas,
    globalMatchResiduals,
    globalMatchMaxResidualPp,
    writeRecallDropPp: ofRound2(full.recall - write.recall),
    writeF1DropPp: ofRound2(full.f1 - write.f1),
    writeAccuracyDropPp: ofRound2(full.accuracy - write.accuracy),
    rejectHallucinationRisePp: ofRound2(reject.hallucination - full.hallucination),
    rejectF1DropPp: ofRound2(full.f1 - reject.f1),
    doubtCheckHallucinationRisePp: ofRound2(doubt.hallucination - full.hallucination),
    doubtCheckF1DropPp: ofRound2(full.f1 - doubt.f1),
    updateF1DropPp: ofRound2(full.f1 - update.f1),
    updateHallucinationRisePp: ofRound2(update.hallucination - full.hallucination),
    axisHallucinationRisePp: ofRound2(withoutAxis.hallucination - full.hallucination),
    writeHallucinationRisePp: ofRound2(write.hallucination - full.hallucination),
  };
}

function pollutionReadingOf(input: OfInput): OfPollutionReading {
  const rows = input.pollution.rows;
  const rowOf = (id: string): OfPollutionRowInput => rows.find((row) => row.id === id)!;
  const writeRate = rowOf('writeRate');
  const share = rowOf('shareAmongHallucinations');
  const attributed = rowOf('rateOverAllQa');
  const axisRow = input.main.rows.find((row) => row.id === 'doubtAxisGrpo')!;
  const globalRow = input.main.rows.find((row) => row.id === 'doubtGlobalGrpo')!;
  const identityResiduals = {
    doubtMem: ofRound4((axisRow.qaHallucination! * share.doubtMem) / 100 - attributed.doubtMem),
    globalGrpo: ofRound4((globalRow.qaHallucination! * share.globalGrpo) / 100 - attributed.globalGrpo),
  };
  const maxIdentityResidualPp = ofRound4(Math.max(
    Math.abs(identityResiduals.doubtMem),
    Math.abs(identityResiduals.globalGrpo),
  ));
  const writeRateDropPp = ofRound2(writeRate.globalGrpo - writeRate.doubtMem);
  const attributedDropPp = ofRound2(attributed.globalGrpo - attributed.doubtMem);
  return {
    writeRateDropPp,
    writeRateRelativeDropPct: ofRound1((writeRateDropPp / writeRate.globalGrpo) * 100),
    shareDropPp: ofRound2(share.globalGrpo - share.doubtMem),
    attributedDropPp,
    attributedRelativeDropPct: ofRound1((attributedDropPp / attributed.globalGrpo) * 100),
    identityResiduals,
    maxIdentityResidualPp,
    identitiesOk: maxIdentityResidualPp <= input.thresholds.maxPollutionIdentityResidualPp,
  };
}

function interferenceReadingOf(input: OfInput): OfInterferenceReading {
  const rows = input.interference.rows;
  const totalItems = rows.reduce((sum, row) => sum + row.n, 0);
  let pooledDoubtCount = 0;
  let pooledGlobalCount = 0;
  let maxAbsRowZ = 0;
  let maxCountRoundResidual = 0;
  let improvedCategories = 0;
  let worsenedCategories = 0;
  const readings: OfInterferenceRowReading[] = rows.map((row) => {
    const doubtExact = (row.n * row.doubtMem) / 100;
    const globalExact = (row.n * row.globalGrpo) / 100;
    const doubtCount = Math.round(doubtExact);
    const globalCount = Math.round(globalExact);
    pooledDoubtCount += doubtCount;
    pooledGlobalCount += globalCount;
    const countRoundResidualMax = ofRound3(Math.max(Math.abs(doubtCount - doubtExact), Math.abs(globalCount - globalExact)));
    maxCountRoundResidual = Math.max(maxCountRoundResidual, countRoundResidualMax);
    const diffPp = ofRound2(((doubtCount - globalCount) / row.n) * 100);
    const z = ofTwoProportionZ(doubtCount, row.n, globalCount, row.n);
    maxAbsRowZ = Math.max(maxAbsRowZ, Math.abs(z));
    if (diffPp < 0) improvedCategories += 1;
    if (diffPp > 0) worsenedCategories += 1;
    return {
      id: row.id,
      n: row.n,
      doubtCount,
      globalCount,
      doubtRatePct: ofRound2((doubtCount / row.n) * 100),
      globalRatePct: ofRound2((globalCount / row.n) * 100),
      diffPp,
      z,
      countRoundResidualMax,
    };
  });
  const sortedByN = [...rows].sort((a, b) => b.n - a.n);
  const largeCategorySharePct = ofRound2(((sortedByN[0]!.n + sortedByN[1]!.n) / totalItems) * 100);
  const pooledZ = ofTwoProportionZ(pooledDoubtCount, totalItems, pooledGlobalCount, totalItems);
  const pooledDiffPp = ofRound2(((pooledDoubtCount - pooledGlobalCount) / totalItems) * 100);
  return {
    totalItems,
    largeCategorySharePct,
    rows: readings,
    pooledDoubtCount,
    pooledGlobalCount,
    pooledDoubtRatePct: ofRound2((pooledDoubtCount / totalItems) * 100),
    pooledGlobalRatePct: ofRound2((pooledGlobalCount / totalItems) * 100),
    pooledDiffPp,
    pooledZ,
    pooledAbsZ: ofRound3(Math.abs(pooledZ)),
    pooledDropPp: ofRound2(-pooledDiffPp),
    maxAbsRowZ: ofRound3(maxAbsRowZ),
    maxCountRoundResidual: ofRound3(maxCountRoundResidual),
    improvedCategories,
    worsenedCategories,
  };
}

function invariantsReadingOf(input: OfInput): OfInvariantsReading {
  const t = input.thresholds;
  const updateResiduals = {} as Record<OfSystemId, number>;
  const qaResiduals = {} as Record<OfSystemId, number>;
  const outlierIds: string[] = [];
  let maxRegularResidualPp = 0;
  let maxOutlierResidualPp = 0;
  const extractionRows: OfExtractionPrecisionRow[] = [];
  let maxImpliedErrorPp = 0;
  let atomMemBoundary = false;
  let allPrecisionBoundsHold = true;
  for (const row of input.main.rows) {
    const updateResidual = ofRound2(row.updateCorrect! + row.updateHallucination! + row.updateOmission! - 100);
    const qaResidual = ofRound2(row.qaCorrect! + row.qaHallucination! + row.qaOmission! - 100);
    updateResiduals[row.id as OfSystemId] = updateResidual;
    qaResiduals[row.id as OfSystemId] = qaResidual;
    for (const [name, residual] of [[`${row.id}.update`, updateResidual], [`${row.id}.qa`, qaResidual]] as const) {
      const magnitude = Math.abs(residual);
      if (magnitude > t.sumTolerancePp) {
        outlierIds.push(name);
        maxOutlierResidualPp = Math.max(maxOutlierResidualPp, magnitude);
      } else {
        maxRegularResidualPp = Math.max(maxRegularResidualPp, magnitude);
      }
    }
    if (row.recall !== null && row.f1 !== null) {
      const implied = ofImpliedPrecision(row.recall, row.f1);
      if (implied.boundary) atomMemBoundary = true;
      const recomputed = ofF1FromPrecision(implied.precision, row.recall);
      const residualPp = ofRound4(Math.abs(recomputed - row.f1));
      maxImpliedErrorPp = Math.max(maxImpliedErrorPp, residualPp);
      const wAccLePrecision = row.wAcc! <= implied.precision + t.scoreTolerance;
      if (!wAccLePrecision) allPrecisionBoundsHold = false;
      extractionRows.push({
        id: row.id,
        impliedPrecisionPct: ofRound2(implied.precision),
        recomputedF1: ofRound3(recomputed),
        residualPp,
        wAccLePrecision,
      });
    }
  }
  return {
    updateResiduals,
    qaResiduals,
    outlierIds,
    maxRegularResidualPp: ofRound2(maxRegularResidualPp),
    maxOutlierResidualPp: ofRound2(maxOutlierResidualPp),
    extractionRows,
    extractionRowCount: extractionRows.length,
    maxImpliedErrorPp: ofRound4(maxImpliedErrorPp),
    atomMemBoundary,
    allPrecisionBoundsHold,
  };
}

type CreditVector = { readonly vector: number[]; readonly broadcastAxes: string[]; readonly overlapZeroTokens: number };
function creditVectorOf(
  tokens: Record<OfAxisId, number>,
  advantages: Record<OfAxisId, number>,
  goldAxes: readonly string[],
  truncated: boolean,
): CreditVector {
  const length = tokens.write + tokens.update + tokens.reject;
  const vector = new Array<number>(length).fill(0);
  if (truncated) return { vector, broadcastAxes: [], overlapZeroTokens: 0 };
  const contributors: number[][] = Array.from({ length }, () => []);
  const broadcastAxes: string[] = [];
  let cursor = 0;
  for (const axis of OF_AXIS_IDS) {
    const count = tokens[axis];
    const advantage = advantages[axis];
    if (count > 0) {
      for (let index = cursor; index < cursor + count; index += 1) {
        vector[index] = ofRound6(vector[index]! + advantage);
        if (advantage !== 0) contributors[index]!.push(advantage);
      }
      cursor += count;
    } else if (goldAxes.includes(axis)) {
      broadcastAxes.push(axis);
      for (let index = 0; index < length; index += 1) {
        vector[index] = ofRound6(vector[index]! + advantage);
        if (advantage !== 0) contributors[index]!.push(advantage);
      }
    }
  }
  const overlapZeroTokens = vector.filter((value, index) => value === 0 && contributors[index]!.length >= 2).length;
  return { vector, broadcastAxes, overlapZeroTokens };
}

function creditReadingOf(input: OfInput): OfCreditReading {
  const t = input.thresholds;
  const rollouts = input.credit.rollouts;
  const valid = rollouts.filter((rollout) => !rollout.truncated);
  const truncatedRollouts = rollouts.filter((rollout) => rollout.truncated);
  const axisMeans = {} as Record<OfAxisId, number>;
  const axisStds = {} as Record<OfAxisId, number>;
  for (const axis of OF_AXIS_IDS) {
    const values = valid.map((rollout) => rollout.scores[axis]);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    axisMeans[axis] = ofRound6(mean);
    axisStds[axis] = ofRound6(Math.sqrt(variance));
  }
  const advantagesByRollout = new Map<string, Record<OfAxisId, number>>();
  for (const rollout of valid) {
    const advantages = {} as Record<OfAxisId, number>;
    for (const axis of OF_AXIS_IDS) {
      advantages[axis] = ofAdvantage(rollout.scores[axis], axisMeans[axis], axisStds[axis], t.creditEpsilon);
    }
    advantagesByRollout.set(rollout.id, advantages);
  }
  const globalScores = valid.map((rollout) =>
    ofRound4((rollout.scores.write + rollout.scores.update + rollout.scores.reject) / OF_AXIS_IDS.length));
  const globalMean = ofRound4(globalScores.reduce((sum, score) => sum + score, 0) / globalScores.length);
  const globalVariance = globalScores.reduce((sum, score) => sum + (score - globalMean) ** 2, 0) / globalScores.length;
  const globalSd = Math.sqrt(globalVariance);
  const globalAdvantages = globalScores.map((score) => ofAdvantage(score, globalMean, globalSd, t.creditEpsilon));
  const globalGap = ofRound6(Math.abs(globalScores[0]! - globalScores[1]!));

  let overlapZeroTokenCount = 0;
  const readings: OfCreditRolloutReading[] = rollouts.map((rollout) => {
    const advantages = advantagesByRollout.get(rollout.id) ?? { write: 0, update: 0, reject: 0 };
    const credit = creditVectorOf(rollout.tokenCounts, advantages, rollout.goldAxes, rollout.truncated);
    overlapZeroTokenCount += credit.overlapZeroTokens;
    return {
      id: rollout.id,
      truncated: rollout.truncated,
      tokenLength: rollout.tokenCounts.write + rollout.tokenCounts.update + rollout.tokenCounts.reject,
      scores: rollout.scores,
      advantages,
      tokenVector: credit.vector,
      broadcastAxes: credit.broadcastAxes,
    };
  });
  const r1 = readings.find((rollout) => rollout.id === 'faithfulWriteMissedReject')!;
  const r2 = readings.find((rollout) => rollout.id === 'missedWriteCleanReject')!;
  const writeSeparation = ofRound6(Math.abs(r1.advantages.write - r2.advantages.write));
  const rejectSeparation = ofRound6(Math.abs(r1.advantages.reject - r2.advantages.reject));
  const truncated = readings.filter((rollout) => rollout.truncated);
  const truncatedTokenVectorZero = truncated.every((rollout) => rollout.tokenVector.every((value) => value === 0));
  return {
    rollouts: readings,
    validCount: valid.length,
    truncatedCount: truncatedRollouts.length,
    axisMeans,
    axisStds,
    globalScores,
    globalMean,
    globalAdvantages,
    globalGap,
    writeSeparation,
    rejectSeparation,
    minSeparation: Math.min(writeSeparation, rejectSeparation),
    tokenSumR1: ofRound6(r1.tokenVector.reduce((sum, value) => sum + value, 0)),
    tokenSumR2: ofRound6(r2.tokenVector.reduce((sum, value) => sum + value, 0)),
    broadcastR1: r1.broadcastAxes,
    broadcastR2: r2.broadcastAxes,
    overlapZeroTokenCount,
    truncatedTokenVectorZero,
  };
}

function ofGoldDecision(kind: OfReplayKind): OfReplayDecision {
  if (kind === 'goldWrite') return 'write';
  if (kind === 'goldUpdate') return 'update';
  return 'reject';
}

function ofReplayDecision(policy: OfReplayPolicyId, episode: OfReplayEpisodeInput): OfReplayDecision {
  switch (policy) {
    case 'ruleWriteAll':
      return episode.conflictsWithBank ? 'update' : 'write';
    case 'outcomeScalar':
      if (!episode.grounded) return 'reject';
      return 'write';
    case 'doubtNoSourceCheck':
      if (!episode.grounded) return 'reject';
      return episode.conflictsWithBank ? 'update' : 'write';
    case 'doubtNoConsistencyCheck':
      if (!episode.sourceIsUser || !episode.grounded) return 'reject';
      return 'write';
    case 'doubtNoFactCheck':
      if (!episode.sourceIsUser) return 'reject';
      return episode.conflictsWithBank ? 'update' : 'write';
    case 'axisFaithful':
      if (!episode.sourceIsUser || !episode.grounded) return 'reject';
      return episode.conflictsWithBank ? 'update' : 'write';
  }
}

function replayReadingOf(input: OfInput): OfReplayReading {
  const episodes = input.replay.episodes;
  const policies = input.replay.policies as OfReplayPolicyId[];
  const goldWrites = episodes.filter((episode) => episode.kind === 'goldWrite').length;
  const goldUpdates = episodes.filter((episode) => episode.kind === 'goldUpdate').length;
  const goldRejects = episodes.length - goldWrites - goldUpdates;
  const policyReadings: OfReplayPolicyReading[] = policies.map((policy) => {
    let decisionCorrect = 0;
    let polluted = 0;
    let stale = 0;
    for (const episode of episodes) {
      const gold = ofGoldDecision(episode.kind);
      const decision = ofReplayDecision(policy, episode);
      if (decision === gold) decisionCorrect += 1;
      if (gold === 'reject' && decision !== 'reject') polluted += 1;
      if (gold === 'update' && decision !== 'update') stale += 1;
    }
    return {
      id: policy,
      decisionCorrect,
      decisionErrors: episodes.length - decisionCorrect,
      polluted,
      stale,
    };
  });
  const full = policyReadings.find((reading) => reading.id === 'axisFaithful')!;
  const ablationErrors = policyReadings
    .filter((reading) => reading.id !== 'axisFaithful')
    .map((reading) => reading.decisionErrors);
  return {
    episodes: episodes.length,
    goldWrites,
    goldUpdates,
    goldRejects,
    policies: policyReadings,
    policyCount: policyReadings.length,
    fullErrors: full.decisionErrors,
    fullPolluted: full.polluted,
    fullStale: full.stale,
    ablationMinErrors: Math.min(...ablationErrors),
    ablationMaxErrors: Math.max(...ablationErrors),
  };
}

// ---------------------------------------------------------------- build and check
export function buildOperationFaithfulnessGate(rawInput: unknown): OfRecord {
  validateOperationFaithfulnessInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const dataset = datasetReadingOf(input);
  const protocol = protocolReadingOf(input);
  const main = mainReadingOf(input);
  const ablation = ablationReadingOf(input);
  const pollution = pollutionReadingOf(input);
  const interference = interferenceReadingOf(input);
  const invariants = invariantsReadingOf(input);
  const credit = creditReadingOf(input);
  const replay = replayReadingOf(input);

  const cores: Record<keyof OfVerdictCore, boolean> = {
    datasetProtocolReconciles:
      dataset.benchmark === t.benchmark &&
      dataset.systemCount === t.systemCount &&
      dataset.ruleBasedCount === t.ruleBasedCount &&
      dataset.outcomeRlCount === t.outcomeRlCount &&
      dataset.doubtVariantCount === t.doubtVariantCount &&
      dataset.stageCount === t.stageCount &&
      dataset.extractionMetricCount === t.extractionMetricCount &&
      dataset.updateMetricCount === t.updateMetricCount &&
      dataset.qaMetricCount === t.qaMetricCount &&
      dataset.nullExtractionIds.length === 1 &&
      dataset.nullExtractionIds[0] === 'zep' &&
      protocol.configOk,
    leaderPatternHolds:
      main.leaderCounts.doubtAxisGrpo === t.axisLeaderCount &&
      main.leaderCounts.zep === t.zepLeaderCount &&
      main.leaderCounts.memt === t.memtLeaderCount &&
      main.leaderCounts.atommem === t.atommemLeaderCount &&
      main.leaderTotal === 10,
    axisBeatsGlobalScalar:
      main.axisDeltaF1Pp >= t.minAxisF1GainPp &&
      main.axisDeltaQaCorrectPp >= t.minAxisQaGainPp &&
      main.improvedMetricCount >= t.minImprovedMetrics &&
      main.maxUpdateRegressionPp <= t.maxAxisUpdateRegressPp,
    axisImprovesRecallAndHallucination:
      main.hallucinationDropPp >= t.minHallucDropPp &&
      main.axisDeltaRecallPp >= t.minAxisRecallGainPp,
    baselineWriteMoreRaisesHallucination:
      main.memosRecallLeadPp >= t.minMemOSRecallLeadPp &&
      main.memosHallucinationLeadPp >= t.minMemOSHallucLeadPp &&
      main.atomMemRecallPct <= t.maxAtomMemRecallPct &&
      main.atomMemQaHallucinationPct <= t.maxAtomMemHallucPct &&
      main.memTQaOmissionPct <= t.maxMemTOmissionPct,
    axisDominatesBaselineFrontier:
      main.dominatedBaselineIds.length === t.axisDominatedBaselineCount &&
      main.frontierBaselineIds.length === t.frontierBaselineCount,
    outcomeRlCollapsesRecall:
      main.outcomeRlMeanRecallPct <= t.maxOutcomeRlMeanRecallPct &&
      main.axisRecallPct >= t.minDoubtRecallPct,
    ablationMatchesGlobalRow:
      ablation.globalMatchMaxResidualPp <= t.maxAblationGlobalResidualPp,
    writeAxisIsBackbone:
      ablation.writeF1DropPp >= t.minWriteAxisF1DropPp &&
      ablation.writeRecallDropPp >= t.minWriteAxisRecallDropPp &&
      ablation.writeAccuracyDropPp >= t.minWriteAxisQaDropPp,
    rejectAndDoubtCheckGuardContamination:
      ablation.rejectHallucinationRisePp >= t.minRejectHallucRisePp &&
      ablation.doubtCheckHallucinationRisePp >= t.minDoubtCheckHallucRisePp &&
      ablation.doubtCheckF1DropPp >= t.minDoubtCheckF1DropPp &&
      ablation.doubtCheckHallucinationRisePp > ablation.rejectHallucinationRisePp &&
      ablation.rejectHallucinationRisePp > ablation.updateHallucinationRisePp &&
      ablation.updateHallucinationRisePp > ablation.axisHallucinationRisePp &&
      ablation.axisHallucinationRisePp > ablation.writeHallucinationRisePp,
    updateAxisIsMildestReward:
      ablation.updateF1DropPp <= t.maxUpdateF1DropPp &&
      ablation.rejectF1DropPp <= t.maxRejectF1DropPp &&
      ablation.updateF1DropPp < ablation.doubtCheckF1DropPp &&
      ablation.rejectF1DropPp < ablation.updateF1DropPp,
    pollutionCascadeIdentityCloses:
      pollution.maxIdentityResidualPp <= t.maxPollutionIdentityResidualPp &&
      pollution.attributedDropPp >= t.minPollutionDropPp &&
      pollution.attributedRelativeDropPct >= t.minPollutionRelativeDropPct,
    pollutionWriteRateDrops:
      pollution.writeRateDropPp >= t.minWriteRateDropPp &&
      pollution.writeRateRelativeDropPct >= t.minWriteRateRelativeDropPct,
    interferenceCountsRoundTrip:
      interference.totalItems >= t.minInterferenceItems &&
      interference.maxCountRoundResidual <= t.maxCountRoundResidual &&
      interference.largeCategorySharePct >= t.minLargeCategorySharePct,
    interferencePooledMarginal:
      interference.pooledDropPp >= t.minPooledWrongWriteDropPp &&
      interference.pooledAbsZ >= t.minPooledZ &&
      interference.maxAbsRowZ <= t.maxPerCategoryZ &&
      interference.improvedCategories === 3 &&
      interference.worsenedCategories === 2,
    tripletSumsCloseWithMemosOutlier:
      invariants.outlierIds.length === t.outlierTriplets &&
      invariants.outlierIds[0] === 'memos.update' &&
      invariants.maxOutlierResidualPp <= t.maxSumOutlierPp &&
      invariants.maxRegularResidualPp <= t.sumTolerancePp,
    extractionF1RoundTripsPrecision:
      invariants.maxImpliedErrorPp <= t.maxImpliedPrecisionErrorPp &&
      invariants.allPrecisionBoundsHold &&
      invariants.extractionRowCount === 9 &&
      invariants.atomMemBoundary,
    creditSeparatesPairedRollouts:
      credit.validCount === 2 &&
      credit.truncatedCount === 1 &&
      credit.writeSeparation >= t.minCreditSeparation &&
      credit.rejectSeparation >= t.minCreditSeparation &&
      credit.globalGap <= t.maxGlobalScalarGap &&
      credit.globalAdvantages.every((value) => value === 0),
    tokenBroadcastClosesEmptySpans:
      credit.tokenSumR1 === t.tokenVectorSumA &&
      credit.tokenSumR2 === t.tokenVectorSumB &&
      credit.truncatedTokenVectorZero &&
      credit.broadcastR1.length === 1 &&
      credit.broadcastR1[0] === 'reject' &&
      credit.broadcastR2.length === 1 &&
      credit.broadcastR2[0] === 'write' &&
      credit.overlapZeroTokenCount === 5,
    trainingSignalIsFaithfulnessOnly:
      protocol.signalFlagsOk && protocol.judgeSeparationOk,
    replaySeparatesPolicyStates:
      replay.episodes === t.replayEpisodes &&
      replay.goldWrites === t.replayGoldWrites &&
      replay.goldUpdates === t.replayGoldUpdates &&
      replay.goldRejects === t.replayRejects &&
      replay.policyCount === t.robustPolicyCount &&
      replay.fullErrors <= t.maxReplayFullErrors &&
      replay.fullPolluted === 0 &&
      replay.fullStale === 0 &&
      replay.ablationMinErrors >= t.minReplayAblationErrors,
  };

  const verdict: OfVerdict = { ...cores, replicationVerified: Object.values(cores).every((flag) => flag) };

  const dimensions = [
    {
      name: 'operation-level memory faithfulness arithmetic across main systems, ablation, pollution cascade, interference types, triplet invariants, credit normalization and replay',
      status: 'comparable',
      reason: 'Leaders, deltas, dominance, residuals, z-statistics, token vectors and the 12-operation state machine recompute from committed rows; no model training or generation is run.',
    },
    {
      name: 'the published 2612.06943v1 DoubtMem study',
      status: 'not-comparable',
      reason: 'Paper figures are reference only and never decide a local verdict.',
    },
    {
      name: 'the pinned paper-extraction ledger',
      status: 'comparable',
      reason: 'The source sha256 pins the committed extraction ledger; the gate is a zero-call protocol replay, not a new GPU dispatch.',
    },
    {
      name: 'a measured operation-faithfulness gate on microglia own workload',
      status: 'not-comparable',
      reason: 'The replay is synthetic; a live write-gate over the cortex memory layer is a later lane-adapter step.',
    },
  ];

  const limitations = [
    'The 12-operation replay is a deterministic synthetic state machine, not a HaluMem session sample or a paid training run.',
    'Published paper figures are reference only and never decide a verdict.',
    'The v1 PDF carries no appendix tables; configuration is limited to the reported implementation-details paragraph.',
    'Printed triplet sums leave residuals (MemOS update 92.86; QA rows up to 1.83pp off) and are recorded, not repaired.',
    'Interference evidence is mixed: the pooled wrong-write difference is marginal (|z| ~ 2.01), per-category differences are not individually significant, and DoubtMem still trails Zep and Mem-T on update or omission columns.',
  ];

  return {
    schema: input.schema,
    metric: input.metric,
    source: input.source,
    reading: { dataset, protocol, main, ablation, pollution, interference, invariants, credit, replay },
    verdict,
    reference: input.reference,
    dimensions,
    notes: input.notes,
    limitations,
  };
}

export function checkOperationFaithfulnessGate(record: OfRecord, input: OfInput): void {
  if (record.schema !== input.schema) throw new RangeError(`record schema mismatch: expected ${input.schema}`);
  const expected = buildOperationFaithfulnessGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
}

const OF_VERDICT_LINES: readonly { readonly key: keyof OfVerdictCore; readonly label: string }[] = [
  { key: 'datasetProtocolReconciles', label: 'dataset and protocol reconcile' },
  { key: 'leaderPatternHolds', label: 'leader pattern holds' },
  { key: 'axisBeatsGlobalScalar', label: 'axis beats global scalar' },
  { key: 'axisImprovesRecallAndHallucination', label: 'axis improves recall and hallucination' },
  { key: 'baselineWriteMoreRaisesHallucination', label: 'baseline write-more raises hallucination' },
  { key: 'axisDominatesBaselineFrontier', label: 'axis dominates five baselines with three frontier holdouts' },
  { key: 'outcomeRlCollapsesRecall', label: 'outcome rl collapses recall' },
  { key: 'ablationMatchesGlobalRow', label: 'ablation matches global row' },
  { key: 'writeAxisIsBackbone', label: 'write axis is backbone' },
  { key: 'rejectAndDoubtCheckGuardContamination', label: 'reject and doubt-check guard contamination' },
  { key: 'updateAxisIsMildestReward', label: 'update axis is mildest faithfulness reward' },
  { key: 'pollutionCascadeIdentityCloses', label: 'pollution cascade identity closes' },
  { key: 'pollutionWriteRateDrops', label: 'pollution write rate drops' },
  { key: 'interferenceCountsRoundTrip', label: 'interference counts round trip' },
  { key: 'interferencePooledMarginal', label: 'interference pooled marginal' },
  { key: 'tripletSumsCloseWithMemosOutlier', label: 'triplet sums close with memos outlier' },
  { key: 'extractionF1RoundTripsPrecision', label: 'extraction f1 round trips precision' },
  { key: 'creditSeparatesPairedRollouts', label: 'credit separates paired rollouts' },
  { key: 'tokenBroadcastClosesEmptySpans', label: 'token broadcast closes empty spans' },
  { key: 'trainingSignalIsFaithfulnessOnly', label: 'training signal is faithfulness only' },
  { key: 'replaySeparatesPolicyStates', label: 'replay separates policy states' },
];

export function operationFaithfulnessGateLines(record: OfRecord): string[] {
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(`dataset: benchmark=${record.reading.dataset.benchmark} systems=${record.reading.dataset.systemCount} nullExtraction=${record.reading.dataset.nullExtractionIds.join(',')}`);
  lines.push(`protocol: config=${record.reading.protocol.configOk} signal=${record.reading.protocol.signalFlagsOk} judge=${record.reading.protocol.judgeSeparationOk}`);
  lines.push(`main: axisLeaders=${record.reading.main.leaderCounts.doubtAxisGrpo} dominated=${record.reading.main.dominatedBaselineIds.length} frontier=${record.reading.main.frontierBaselineIds.length} f1Gain=${record.reading.main.axisDeltaF1Pp} hallucDrop=${record.reading.main.hallucinationDropPp}`);
  lines.push(`ablation: writeF1Drop=${record.reading.ablation.writeF1DropPp} doubtHallucRise=${record.reading.ablation.doubtCheckHallucinationRisePp} rejectHallucRise=${record.reading.ablation.rejectHallucinationRisePp} globalMatch=${record.reading.ablation.globalMatchMaxResidualPp}`);
  lines.push(`pollution: writeRateDrop=${record.reading.pollution.writeRateDropPp} attributedDrop=${record.reading.pollution.attributedDropPp} relativeDrop=${record.reading.pollution.attributedRelativeDropPct} identity=${record.reading.pollution.maxIdentityResidualPp}`);
  lines.push(`interference: items=${record.reading.interference.totalItems} pooledDrop=${record.reading.interference.pooledDropPp} pooledZ=${record.reading.interference.pooledAbsZ} maxRowZ=${record.reading.interference.maxAbsRowZ}`);
  lines.push(`invariants: outliers=${record.reading.invariants.outlierIds.join(',')} maxRegular=${record.reading.invariants.maxRegularResidualPp} maxImpliedError=${record.reading.invariants.maxImpliedErrorPp}`);
  lines.push(`credit: writeSep=${record.reading.credit.writeSeparation} rejectSep=${record.reading.credit.rejectSeparation} globalGap=${record.reading.credit.globalGap} sums=${record.reading.credit.tokenSumR1}/${record.reading.credit.tokenSumR2}`);
  lines.push(`replay: fullErrors=${record.reading.replay.fullErrors} ablationMinErrors=${record.reading.replay.ablationMinErrors} episodes=${record.reading.replay.episodes}`);
  for (const entry of OF_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

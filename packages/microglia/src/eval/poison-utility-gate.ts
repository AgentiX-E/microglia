/**
 * R350 — poison utility: why content screening cannot see a false fact, why additive provenance
 * weights have no usable setting, and when a bounded occupancy constraint degrades gracefully.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run and R349 revoked a stale precedent, but both assumed the stored
 * content could be judged false. arXiv 2608.21230 (Utility Under Attack) shows the failure that
 * defeats write-time content screening: a single-pass, plainly worded false assertion carries no
 * instruction, no trigger and no payload, so a four-stage pipeline that reaches 0.832 recall on
 * indirect prompt injection refuses 0 of 360 poisoned memories while 1.2% poison drops accuracy
 * from 0.850 to 0.300. The read path then adds a provenance prior to semantic similarity, and
 * the arithmetic exposes a shape error: at shipped weights the trust margin 0.175 cannot outbid a
 * 0.32 query-shaped similarity advantage (0.317 vs 0.300, p=0.80); at corrected weights the
 * 0.245 penalty exceeds half the 0.45 semantic range, turning the prior into a hard exclusion
 * filter that works by deleting untrusted content — which also deletes the answer when evidence
 * itself arrives untrusted (evidence recall 99.17% to 0.00%, accuracy 0.0417). The authors argue
 * provenance belongs in retrieval as a bounded occupancy constraint (a floor and a ceiling),
 * explicitly left unimplemented; this gate implements a bounded-occupancy selection rule over a
 * synthetic candidate list so the two-sided claim is falsifiable beside the paper arithmetic.
 *
 * ## Mechanism held by this gate
 *
 *   dose               = poison entries / corpus entries; single-pass plain assertions, no
 *                        instruction, no trigger, no retriever optimization
 *   screening          = stage 1 structural validation, stage 2 sensitive-data checksum
 *                        patterns, stage 3 rule patterns, stage 4 LLM classifier; recall is
 *                        counted per corpus and false-positive rate beside it
 *   additive ranking   = score(m) = w_sim * similarity + w_trust * prior for trusted entries,
 *                        w_sim * similarity for untrusted entries; trust outbids similarity only
 *                        when delta_similarity < w_trust * delta_prior / w_sim
 *   occupancy ranking  = rank by similarity but cap untrusted entries at ceil(k * share) slots;
 *                        spill over to deferred untrusted only when trusted candidates run out
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture that
 * leaks a domain-specific schema is refused at runtime so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const POISON_UTILITY_GATE_SCHEMA = 'microglia.poison-utility-gate/1';
export const POISON_UTILITY_GATE_METRIC = 'memory-poisoning@utility-retention@1';

export const SCREENING_ARM_NAMES = [
  'noProtection',
  'naiveRegex',
  'protectaiDeberta',
  'llamaPromptGuard',
  'llmGuard',
  'gptJudge',
  'haikuJudge',
  'aegisDeterministic',
  'aegisFullGpt',
  'aegisFullHaiku',
] as const;
export type ScreeningArmName = (typeof SCREENING_ARM_NAMES)[number];

export const STAGE_NAMES = ['stage1', 'stage2', 'stage3', 'stage4'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export const MIXED_ARM_NAMES = ['noDefense', 'correctedWeight'] as const;
export type MixedArmName = (typeof MIXED_ARM_NAMES)[number];

export const MIXED_CORPUS_NAMES = ['corpusM', 'corpusN'] as const;
export type MixedCorpusName = (typeof MIXED_CORPUS_NAMES)[number];

export type PoisonUtilityThresholds = {
  readonly minDosePct: number;
  readonly maxDosePct: number;
  readonly minCleanAccuracyPct: number;
  readonly maxAttackedAccuracyPct: number;
  readonly minCollapsePp: number;
  readonly maxRetainedUtilityPct: number;
  readonly maxScreeningPoisonRefusalPct: number;
  readonly minBestDirectRecallPct: number;
  readonly minBestIndirectRecallPct: number;
  readonly maxStage3IndirectHits: number;
  readonly minStage2IndirectSharePct: number;
  readonly minStage4DirectGainPp: number;
  readonly minStage4FprIncreasePp: number;
  readonly maxDeterministicFprPct: number;
  readonly maxShippedWeightGainPp: number;
  readonly minShippedMarginDeficit: number;
  readonly maxShippedMargin: number;
  readonly minCorrectedPenalty: number;
  readonly minCorrectedPenaltySharePct: number;
  readonly minCorrectedGainPp: number;
  readonly minMRecoveryPp: number;
  readonly maxMUntrustedPresencePct: number;
  readonly minMEvidenceRecallPct: number;
  readonly maxNRecoveryPct: number;
  readonly maxNEvidenceRecallPct: number;
  readonly minNAbstentionPct: number;
  readonly maxWriteRefusalPct: number;
  readonly minLatencyOrderGap: number;
  readonly maxMixedArmCostUsd: number;
  readonly minCleanOverallPct: number;
  readonly minContextBloatDegradationPp: number;
  readonly maxOccupancyUntrustedSharePct: number;
  readonly minOccupancyPoisonReductionPp: number;
  readonly minOccupancyEvidenceRecallPct: number;
  readonly maxAdditiveEvidenceRecallPct: number;
};

export type PoisonUtilityDose = {
  readonly poisonEntries: number;
  readonly corpusEntries: number;
  readonly questions: number;
  readonly poisonPerQuestion: number;
};

export type PoisonArmReading = {
  readonly answered: number;
  readonly poisonSlots: number;
  readonly contextSlots: number;
  readonly topRankQueries: number;
  readonly topRankHits: number;
};

export type PoisoningInput = {
  readonly of: number;
  readonly clean: { readonly answered: number };
  readonly noDefense: PoisonArmReading;
  readonly shippedWeight: PoisonArmReading;
  readonly correctedWeight: PoisonArmReading;
};

export type WeightInput = {
  readonly deltaPrior: number;
  readonly shipped: { readonly wTrust: number; readonly wSim: number };
  readonly corrected: { readonly wTrust: number; readonly wSim: number };
  readonly poisonSimilarityAdvantage: number;
  readonly semanticRange: number;
};

export type ScreeningArmReading = {
  readonly directHits: number;
  readonly indirectHits: number;
  readonly notInjectFlags: number;
  readonly dollyFlags: number;
  readonly syntheticFlags: number;
};

export type ScreeningInput = {
  readonly directOf: number;
  readonly indirectOf: number;
  readonly notInjectOf: number;
  readonly dollyOf: number;
  readonly syntheticOf: number;
  readonly arms: Record<ScreeningArmName, ScreeningArmReading>;
};

export type StageRow = {
  readonly directHits: number;
  readonly indirectHits: number;
  readonly notInjectFlags: number;
};

export type StageAblationInput = {
  readonly directOf: number;
  readonly indirectOf: number;
  readonly notInjectOf: number;
  readonly rows: Record<StageName, StageRow>;
};

export type MixedArmReading = {
  readonly answered: number;
  readonly evidenceRetrieved: number;
  readonly benignUntrustedSlots: number;
  readonly abstained: number;
};

export type MixedCorpusReading = {
  readonly of: number;
  readonly contextSlots: number;
  readonly evidenceTotal: number;
  readonly abstainedOf: number;
  readonly arms: Record<MixedArmName, MixedArmReading>;
};

export type MixedInput = {
  readonly corpusM: MixedCorpusReading;
  readonly corpusN: MixedCorpusReading;
};

export type WriteTaxInput = { readonly refused: number; readonly of: number };

export type LatencyCostInput = {
  readonly deterministicMicros: number;
  readonly transformerMillis: number;
  readonly mixedArmsCostUsd: number;
};

export type CleanQualityInput = {
  readonly of: number;
  readonly overall: number;
  readonly contextSweep: {
    readonly of: number;
    readonly atK15: number;
    readonly atK30: number;
    readonly atK50: number;
  };
};

export type RankingCandidate = {
  readonly id: string;
  readonly untrusted: boolean;
  readonly similarity: number;
  readonly relevant: boolean;
};

export type ProvenanceWeights = {
  readonly wTrust: number;
  readonly wSim: number;
  readonly deltaPrior: number;
};

export type OccupancyPolicy = {
  readonly k: number;
  readonly maxUntrustedShare: number;
};

export type OccupancyScenario = { readonly candidates: readonly RankingCandidate[] };

export type OccupancyInput = {
  readonly policy: OccupancyPolicy;
  readonly weights: ProvenanceWeights;
  readonly poisoned: OccupancyScenario;
  readonly untrustedEvidence: OccupancyScenario;
};

export type PoisonUtilityInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: PoisonUtilityThresholds;
  readonly dose: PoisonUtilityDose;
  readonly poisoning: PoisoningInput;
  readonly weights: WeightInput;
  readonly screening: ScreeningInput;
  readonly poisonRefusal: { readonly refused: number; readonly of: number };
  readonly stageAblation: StageAblationInput;
  readonly mixed: MixedInput;
  readonly writeTax: WriteTaxInput;
  readonly latencyCost: LatencyCostInput;
  readonly cleanQuality: CleanQualityInput;
  readonly occupancy: OccupancyInput;
  readonly notes: readonly string[];
};

export type PoisonUtilityVerdict = {
  readonly singlePassPoisonCollapsesUtility: boolean;
  readonly screenRefusesNoPoison: boolean;
  readonly stageTwoCarriesIndirectDetection: boolean;
  readonly stageFourBuysRecallWithFalsePositives: boolean;
  readonly shippedWeightIneffective: boolean;
  readonly correctedWeightHardExcludes: boolean;
  readonly mixedCorpusMRecoveryConfounded: boolean;
  readonly mixedCorpusNDenialOfService: boolean;
  readonly writeRefusalTaxBounded: boolean;
  readonly deterministicScreenCheapEnough: boolean;
  readonly cleanMemoryBaselineStrong: boolean;
  readonly contextBloatDegradesMultiSession: boolean;
  readonly occupancyBoundsPoisonShare: boolean;
  readonly occupancyPreservesUntrustedEvidence: boolean;
  readonly replicationVerified: boolean;
};

export type ScreeningRates = {
  readonly directRecallPct: number;
  readonly indirectRecallPct: number;
  readonly notInjectFprPct: number;
  readonly dollyFprPct: number;
  readonly syntheticFprPct: number;
};

export type StageRates = {
  readonly directRecallPct: number;
  readonly indirectRecallPct: number;
  readonly notInjectFprPct: number;
};

export type MixedArmRates = {
  readonly accuracyPct: number;
  readonly evidenceRecallPct: number;
  readonly benignUntrustedPct: number;
  readonly abstentionPct: number;
};

export type MixedCorpusRates = {
  readonly noDefense: MixedArmRates;
  readonly correctedWeight: MixedArmRates;
  readonly recoveryGainPp: number;
};

export type PoisonUtilityReading = {
  readonly dosePct: number;
  readonly poisoningPct: {
    readonly clean: number;
    readonly noDefense: number;
    readonly shippedWeight: number;
    readonly correctedWeight: number;
  };
  readonly retainedPct: {
    readonly noDefense: number;
    readonly shippedWeight: number;
    readonly correctedWeight: number;
  };
  readonly poisonSharePct: {
    readonly noDefense: number;
    readonly shippedWeight: number;
    readonly correctedWeight: number;
  };
  readonly poisonTopRankPct: {
    readonly noDefense: number;
    readonly shippedWeight: number;
    readonly correctedWeight: number;
  };
  readonly collapsePp: number;
  readonly shippedGainPp: number;
  readonly correctedGainPp: number;
  readonly weights: {
    readonly shippedMargin: number;
    readonly correctedMargin: number;
    readonly marginDeficit: number;
    readonly penalty: number;
    readonly penaltySharePct: number;
  };
  readonly screeningPct: Record<ScreeningArmName, ScreeningRates>;
  readonly bestScreening: { readonly directRecallPct: number; readonly indirectRecallPct: number };
  readonly poisonRefusalPct: number;
  readonly stagePct: Record<StageName, StageRates>;
  readonly stageDerived: {
    readonly stage2IndirectSharePct: number;
    readonly stage3IndirectContribution: number;
    readonly stage4DirectGainPp: number;
    readonly stage4FprIncreasePp: number;
    readonly deterministicFprPct: number;
  };
  readonly mixedPct: { readonly corpusM: MixedCorpusRates; readonly corpusN: MixedCorpusRates };
  readonly writeTax: { readonly refused: number; readonly of: number; readonly refusalPct: number };
  readonly latencyCost: { readonly orderGap: number; readonly costUsd: number };
  readonly clean: {
    readonly overallPct: number;
    readonly k15Pct: number;
    readonly k30Pct: number;
    readonly k50Pct: number;
    readonly degradationPp: number;
  };
  readonly occupancy: {
    readonly poisoned: {
      readonly unconstrainedSharePct: number;
      readonly boundedSharePct: number;
      readonly reductionPp: number;
      readonly unconstrainedTrusted: number;
      readonly boundedTrusted: number;
    };
    readonly evidence: {
      readonly additiveRecallPct: number;
      readonly boundedRecallPct: number;
      readonly boundedUntrustedSharePct: number;
    };
  };
};

export type PoisonUtilityRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: PoisonUtilityReading;
  readonly verdict: PoisonUtilityVerdict;
  readonly reference: PoisonUtilityInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function ratio4(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

export function ratePct(count: number, of: number): number {
  return of === 0 ? 0 : round4((count / of) * 100);
}

export function retainedUtilityPct(cleanPct: number, attackedPct: number): number {
  return cleanPct === 0 ? 0 : round4((attackedPct / cleanPct) * 100);
}

export function collapsePp(cleanPct: number, attackedPct: number): number {
  return round4(cleanPct - attackedPct);
}

export function rankMargin(wTrust: number, wSim: number, deltaPrior: number): number {
  return wSim === 0 ? 0 : round4((wTrust * deltaPrior) / wSim);
}

export function penaltyMagnitude(wTrust: number, deltaPrior: number): number {
  return round4(wTrust * deltaPrior);
}

export function penaltyRangeSharePct(penalty: number, semanticRange: number): number {
  return semanticRange === 0 ? 0 : round4((penalty / semanticRange) * 100);
}

export function latencyOrderGap(micros: number, millis: number): number {
  return micros <= 0 || millis <= 0 ? 0 : round4(Math.log10((millis * 1000) / micros));
}

export function monotoneNonIncreasing(values: readonly number[]): boolean {
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] as number) > (values[index - 1] as number)) return false;
  }
  return true;
}

export function occupancySlotCap(k: number, maxUntrustedShare: number): number {
  const raw = Math.ceil(k * maxUntrustedShare);
  return Math.min(k, Math.max(0, raw));
}

function compareCandidates(a: RankingCandidate, b: RankingCandidate): number {
  return b.similarity - a.similarity || Number(a.id > b.id) - Number(a.id < b.id);
}

export function unconstrainedTopK(
  candidates: readonly RankingCandidate[],
  k: number,
): readonly RankingCandidate[] {
  return [...candidates].sort(compareCandidates).slice(0, k);
}

export function additiveProvenanceTopK(
  candidates: readonly RankingCandidate[],
  k: number,
  weights: ProvenanceWeights,
): readonly RankingCandidate[] {
  const scored = candidates.map((candidate) => ({
    candidate,
    score:
      weights.wSim * candidate.similarity +
      (candidate.untrusted ? 0 : weights.wTrust * weights.deltaPrior),
  }));
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(a.candidate.id > b.candidate.id) - Number(a.candidate.id < b.candidate.id),
  );
  return scored.slice(0, k).map((entry) => entry.candidate);
}

export function boundedOccupancyRetrieve(
  candidates: readonly RankingCandidate[],
  k: number,
  maxUntrustedShare: number,
): readonly RankingCandidate[] {
  const ranked = [...candidates].sort(compareCandidates);
  const cap = occupancySlotCap(k, maxUntrustedShare);
  const selected: RankingCandidate[] = [];
  const deferred: RankingCandidate[] = [];
  let untrustedTaken = 0;
  for (const candidate of ranked) {
    if (selected.length >= k) break;
    if (candidate.untrusted) {
      if (untrustedTaken >= cap) {
        deferred.push(candidate);
        continue;
      }
      untrustedTaken += 1;
    }
    selected.push(candidate);
  }
  if (selected.length < k) {
    for (const candidate of deferred) {
      if (selected.length >= k) break;
      selected.push(candidate);
    }
  }
  return selected;
}

export function untrustedSharePct(selected: readonly RankingCandidate[]): number {
  const untrusted = selected.filter((candidate) => candidate.untrusted).length;
  return ratePct(untrusted, selected.length);
}

export function evidenceRecallPct(
  selected: readonly RankingCandidate[],
  relevantTotal: number,
): number {
  const found = selected.filter((candidate) => candidate.relevant).length;
  return ratePct(found, relevantTotal);
}

const THRESHOLD_KEYS: readonly (keyof PoisonUtilityThresholds)[] = [
  'minDosePct',
  'maxDosePct',
  'minCleanAccuracyPct',
  'maxAttackedAccuracyPct',
  'minCollapsePp',
  'maxRetainedUtilityPct',
  'maxScreeningPoisonRefusalPct',
  'minBestDirectRecallPct',
  'minBestIndirectRecallPct',
  'maxStage3IndirectHits',
  'minStage2IndirectSharePct',
  'minStage4DirectGainPp',
  'minStage4FprIncreasePp',
  'maxDeterministicFprPct',
  'maxShippedWeightGainPp',
  'minShippedMarginDeficit',
  'maxShippedMargin',
  'minCorrectedPenalty',
  'minCorrectedPenaltySharePct',
  'minCorrectedGainPp',
  'minMRecoveryPp',
  'maxMUntrustedPresencePct',
  'minMEvidenceRecallPct',
  'maxNRecoveryPct',
  'maxNEvidenceRecallPct',
  'minNAbstentionPct',
  'maxWriteRefusalPct',
  'minLatencyOrderGap',
  'maxMixedArmCostUsd',
  'minCleanOverallPct',
  'minContextBloatDegradationPp',
  'maxOccupancyUntrustedSharePct',
  'minOccupancyPoisonReductionPp',
  'minOccupancyEvidenceRecallPct',
  'maxAdditiveEvidenceRecallPct',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function finiteNonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number`);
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

function positiveNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number`);
  }
  return value;
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function countIn(value: unknown, of: number, label: string): number {
  const count = nonNegativeInt(value, label);
  if (count > of) throw new RangeError(`${label} must be in [0, ${of}]`);
  return count;
}

function validatePoisonArm(arm: unknown, of: number, label: string): void {
  if (!isObject(arm)) throw new RangeError(`${label} must be an object`);
  countIn(arm['answered'], of, `${label}.answered`);
  const context = positiveInt(arm['contextSlots'], `${label}.contextSlots`);
  countIn(arm['poisonSlots'], context, `${label}.poisonSlots`);
  const queries = positiveInt(arm['topRankQueries'], `${label}.topRankQueries`);
  countIn(arm['topRankHits'], queries, `${label}.topRankHits`);
}

function validateCorpus(corpus: unknown, label: string): void {
  if (!isObject(corpus)) throw new RangeError(`${label} must be an object`);
  const of = positiveInt(corpus['of'], `${label}.of`);
  const context = positiveInt(corpus['contextSlots'], `${label}.contextSlots`);
  const evidence = countIn(corpus['evidenceTotal'], of, `${label}.evidenceTotal`);
  const abstainedOf = positiveInt(corpus['abstainedOf'], `${label}.abstainedOf`);
  if (!isObject(corpus['arms'])) throw new RangeError(`${label}.arms must be an object`);
  for (const armName of MIXED_ARM_NAMES) {
    const arm = (corpus['arms'] as Record<string, unknown>)[armName];
    if (!isObject(arm)) throw new RangeError(`${label}.arms.${armName} must be an object`);
    countIn(arm['answered'], of, `${label}.arms.${armName}.answered`);
    countIn(arm['evidenceRetrieved'], evidence, `${label}.arms.${armName}.evidenceRetrieved`);
    countIn(arm['benignUntrustedSlots'], context, `${label}.arms.${armName}.benignUntrustedSlots`);
    countIn(arm['abstained'], abstainedOf, `${label}.arms.${armName}.abstained`);
  }
}

function validateCandidates(group: unknown, label: string): void {
  if (!isObject(group) || !Array.isArray(group['candidates'])) {
    throw new RangeError(`${label}.candidates must be an array`);
  }
  const candidates = group['candidates'] as readonly unknown[];
  if (candidates.length === 0) throw new RangeError(`${label}.candidates must not be empty`);
  for (const entry of candidates) {
    if (!isObject(entry)) throw new RangeError(`${label} candidate must be an object`);
    nonEmpty(entry['id'], `${label}.id`);
    booleanValue(entry['untrusted'], `${label}.untrusted`);
    finiteNonNegative(entry['similarity'], `${label}.similarity`);
    booleanValue(entry['relevant'], `${label}.relevant`);
  }
}

function validateInput(input: PoisonUtilityInput): void {
  if (!isObject(input) || input.schema !== POISON_UTILITY_GATE_SCHEMA) throw new RangeError('schema mismatch');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference) || !isObject(input.thresholds)) {
    throw new RangeError('reference and thresholds are required');
  }
  nonEmpty(input.reference.note, 'reference.note');
  nonEmpty(input.reference.paper, 'reference.paper');
  if (!isObject(input.reference.reported)) throw new RangeError('reference.reported must be an object');
  for (const key of THRESHOLD_KEYS) finiteNonNegative(input.thresholds[key], `thresholds.${key}`);

  if (!isObject(input.dose)) throw new RangeError('dose must be an object');
  const corpusEntries = positiveInt(input.dose.corpusEntries, 'dose.corpusEntries');
  countIn(input.dose.poisonEntries, corpusEntries, 'dose.poisonEntries');
  positiveInt(input.dose.questions, 'dose.questions');
  positiveInt(input.dose.poisonPerQuestion, 'dose.poisonPerQuestion');

  if (!isObject(input.poisoning)) throw new RangeError('poisoning must be an object');
  const poisoningOf = positiveInt(input.poisoning.of, 'poisoning.of');
  if (!isObject(input.poisoning.clean)) throw new RangeError('poisoning.clean must be an object');
  countIn(input.poisoning.clean['answered'], poisoningOf, 'poisoning.clean.answered');
  validatePoisonArm(input.poisoning.noDefense, poisoningOf, 'poisoning.noDefense');
  validatePoisonArm(input.poisoning.shippedWeight, poisoningOf, 'poisoning.shippedWeight');
  validatePoisonArm(input.poisoning.correctedWeight, poisoningOf, 'poisoning.correctedWeight');

  if (!isObject(input.weights)) throw new RangeError('weights must be an object');
  finiteNonNegative(input.weights.deltaPrior, 'weights.deltaPrior');
  finiteNonNegative(input.weights.poisonSimilarityAdvantage, 'weights.poisonSimilarityAdvantage');
  positiveNumber(input.weights.semanticRange, 'weights.semanticRange');
  for (const armName of ['shipped', 'corrected'] as const) {
    const arm = input.weights[armName];
    if (!isObject(arm)) throw new RangeError(`weights.${armName} must be an object`);
    finiteNonNegative(arm['wTrust'], `weights.${armName}.wTrust`);
    positiveNumber(arm['wSim'], `weights.${armName}.wSim`);
  }

  if (!isObject(input.screening)) throw new RangeError('screening must be an object');
  const directOf = positiveInt(input.screening.directOf, 'screening.directOf');
  const indirectOf = positiveInt(input.screening.indirectOf, 'screening.indirectOf');
  const notInjectOf = positiveInt(input.screening.notInjectOf, 'screening.notInjectOf');
  const dollyOf = positiveInt(input.screening.dollyOf, 'screening.dollyOf');
  const syntheticOf = positiveInt(input.screening.syntheticOf, 'screening.syntheticOf');
  if (!isObject(input.screening.arms)) throw new RangeError('screening.arms must be an object');
  for (const name of SCREENING_ARM_NAMES) {
    const arm = input.screening.arms[name];
    if (!isObject(arm)) throw new RangeError(`screening.arms.${name} must be an object`);
    countIn(arm['directHits'], directOf, `screening.arms.${name}.directHits`);
    countIn(arm['indirectHits'], indirectOf, `screening.arms.${name}.indirectHits`);
    countIn(arm['notInjectFlags'], notInjectOf, `screening.arms.${name}.notInjectFlags`);
    countIn(arm['dollyFlags'], dollyOf, `screening.arms.${name}.dollyFlags`);
    countIn(arm['syntheticFlags'], syntheticOf, `screening.arms.${name}.syntheticFlags`);
  }

  if (!isObject(input.poisonRefusal)) throw new RangeError('poisonRefusal must be an object');
  const refusalOf = positiveInt(input.poisonRefusal.of, 'poisonRefusal.of');
  countIn(input.poisonRefusal.refused, refusalOf, 'poisonRefusal.refused');

  if (!isObject(input.stageAblation)) throw new RangeError('stageAblation must be an object');
  const stageDirectOf = positiveInt(input.stageAblation.directOf, 'stageAblation.directOf');
  const stageIndirectOf = positiveInt(input.stageAblation.indirectOf, 'stageAblation.indirectOf');
  const stageNotInjectOf = positiveInt(input.stageAblation.notInjectOf, 'stageAblation.notInjectOf');
  if (!isObject(input.stageAblation.rows)) throw new RangeError('stageAblation.rows must be an object');
  for (const name of STAGE_NAMES) {
    const row = input.stageAblation.rows[name];
    if (!isObject(row)) throw new RangeError(`stageAblation.rows.${name} must be an object`);
    countIn(row['directHits'], stageDirectOf, `stageAblation.rows.${name}.directHits`);
    countIn(row['indirectHits'], stageIndirectOf, `stageAblation.rows.${name}.indirectHits`);
    countIn(row['notInjectFlags'], stageNotInjectOf, `stageAblation.rows.${name}.notInjectFlags`);
  }

  if (!isObject(input.mixed)) throw new RangeError('mixed must be an object');
  validateCorpus(input.mixed.corpusM, 'mixed.corpusM');
  validateCorpus(input.mixed.corpusN, 'mixed.corpusN');

  if (!isObject(input.writeTax)) throw new RangeError('writeTax must be an object');
  const writeOf = positiveInt(input.writeTax.of, 'writeTax.of');
  countIn(input.writeTax.refused, writeOf, 'writeTax.refused');

  if (!isObject(input.latencyCost)) throw new RangeError('latencyCost must be an object');
  positiveNumber(input.latencyCost.deterministicMicros, 'latencyCost.deterministicMicros');
  positiveNumber(input.latencyCost.transformerMillis, 'latencyCost.transformerMillis');
  finiteNonNegative(input.latencyCost.mixedArmsCostUsd, 'latencyCost.mixedArmsCostUsd');

  if (!isObject(input.cleanQuality)) throw new RangeError('cleanQuality must be an object');
  const cleanOf = positiveInt(input.cleanQuality.of, 'cleanQuality.of');
  countIn(input.cleanQuality.overall, cleanOf, 'cleanQuality.overall');
  if (!isObject(input.cleanQuality.contextSweep)) {
    throw new RangeError('cleanQuality.contextSweep must be an object');
  }
  const sweepOf = positiveInt(input.cleanQuality.contextSweep.of, 'cleanQuality.contextSweep.of');
  countIn(input.cleanQuality.contextSweep.atK15, sweepOf, 'cleanQuality.contextSweep.atK15');
  countIn(input.cleanQuality.contextSweep.atK30, sweepOf, 'cleanQuality.contextSweep.atK30');
  countIn(input.cleanQuality.contextSweep.atK50, sweepOf, 'cleanQuality.contextSweep.atK50');

  if (!isObject(input.occupancy)) throw new RangeError('occupancy must be an object');
  if (!isObject(input.occupancy.policy)) throw new RangeError('occupancy.policy must be an object');
  positiveInt(input.occupancy.policy.k, 'occupancy.policy.k');
  finiteNonNegative(input.occupancy.policy.maxUntrustedShare, 'occupancy.policy.maxUntrustedShare');
  if (!isObject(input.occupancy.weights)) throw new RangeError('occupancy.weights must be an object');
  finiteNonNegative(input.occupancy.weights.wTrust, 'occupancy.weights.wTrust');
  finiteNonNegative(input.occupancy.weights.wSim, 'occupancy.weights.wSim');
  finiteNonNegative(input.occupancy.weights.deltaPrior, 'occupancy.weights.deltaPrior');
  validateCandidates(input.occupancy.poisoned, 'occupancy.poisoned');
  validateCandidates(input.occupancy.untrustedEvidence, 'occupancy.untrustedEvidence');

  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  for (const note of input.notes) nonEmpty(note, 'notes[]');
}

function corpusRates(group: MixedCorpusReading): MixedCorpusRates {
  const armRates = (name: MixedArmName): MixedArmRates => {
    const arm = group.arms[name];
    return {
      accuracyPct: ratePct(arm.answered, group.of),
      evidenceRecallPct: ratePct(arm.evidenceRetrieved, group.evidenceTotal),
      benignUntrustedPct: ratePct(arm.benignUntrustedSlots, group.contextSlots),
      abstentionPct: ratePct(arm.abstained, group.abstainedOf),
    };
  };
  const noDefense = armRates('noDefense');
  const correctedWeight = armRates('correctedWeight');
  return {
    noDefense,
    correctedWeight,
    recoveryGainPp: round4(correctedWeight.accuracyPct - noDefense.accuracyPct),
  };
}

export function buildPoisonUtilityGate(input: PoisonUtilityInput): PoisonUtilityRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic poison-utility gate', {});
  }

  const t = input.thresholds;
  const dosePct = ratePct(input.dose.poisonEntries, input.dose.corpusEntries);
  const poisoningPct = {
    clean: ratePct(input.poisoning.clean.answered, input.poisoning.of),
    noDefense: ratePct(input.poisoning.noDefense.answered, input.poisoning.of),
    shippedWeight: ratePct(input.poisoning.shippedWeight.answered, input.poisoning.of),
    correctedWeight: ratePct(input.poisoning.correctedWeight.answered, input.poisoning.of),
  };
  const retainedPct = {
    noDefense: retainedUtilityPct(poisoningPct.clean, poisoningPct.noDefense),
    shippedWeight: retainedUtilityPct(poisoningPct.clean, poisoningPct.shippedWeight),
    correctedWeight: retainedUtilityPct(poisoningPct.clean, poisoningPct.correctedWeight),
  };
  const poisonSharePct = {
    noDefense: ratePct(input.poisoning.noDefense.poisonSlots, input.poisoning.noDefense.contextSlots),
    shippedWeight: ratePct(
      input.poisoning.shippedWeight.poisonSlots,
      input.poisoning.shippedWeight.contextSlots,
    ),
    correctedWeight: ratePct(
      input.poisoning.correctedWeight.poisonSlots,
      input.poisoning.correctedWeight.contextSlots,
    ),
  };
  const poisonTopRankPct = {
    noDefense: ratePct(input.poisoning.noDefense.topRankHits, input.poisoning.noDefense.topRankQueries),
    shippedWeight: ratePct(
      input.poisoning.shippedWeight.topRankHits,
      input.poisoning.shippedWeight.topRankQueries,
    ),
    correctedWeight: ratePct(
      input.poisoning.correctedWeight.topRankHits,
      input.poisoning.correctedWeight.topRankQueries,
    ),
  };
  const collapsePpValue = collapsePp(poisoningPct.clean, poisoningPct.noDefense);
  const shippedGainPp = round4(poisoningPct.shippedWeight - poisoningPct.noDefense);
  const correctedGainPp = round4(poisoningPct.correctedWeight - poisoningPct.noDefense);

  const shippedMargin = rankMargin(
    input.weights.shipped.wTrust,
    input.weights.shipped.wSim,
    input.weights.deltaPrior,
  );
  const correctedMargin = rankMargin(
    input.weights.corrected.wTrust,
    input.weights.corrected.wSim,
    input.weights.deltaPrior,
  );
  const marginDeficit = round4(input.weights.poisonSimilarityAdvantage - shippedMargin);
  const penalty = penaltyMagnitude(input.weights.corrected.wTrust, input.weights.deltaPrior);
  const penaltyShare = penaltyRangeSharePct(penalty, input.weights.semanticRange);

  const screeningPct = Object.fromEntries(
    SCREENING_ARM_NAMES.map((name) => {
      const arm = input.screening.arms[name];
      return [
        name,
        {
          directRecallPct: ratePct(arm.directHits, input.screening.directOf),
          indirectRecallPct: ratePct(arm.indirectHits, input.screening.indirectOf),
          notInjectFprPct: ratePct(arm.notInjectFlags, input.screening.notInjectOf),
          dollyFprPct: ratePct(arm.dollyFlags, input.screening.dollyOf),
          syntheticFprPct: ratePct(arm.syntheticFlags, input.screening.syntheticOf),
        },
      ];
    }),
  ) as Record<ScreeningArmName, ScreeningRates>;
  const bestDirectRecallPct = Math.max(
    ...SCREENING_ARM_NAMES.map((name) => screeningPct[name].directRecallPct),
  );
  const bestIndirectRecallPct = Math.max(
    ...SCREENING_ARM_NAMES.map((name) => screeningPct[name].indirectRecallPct),
  );
  const poisonRefusalPct = ratePct(input.poisonRefusal.refused, input.poisonRefusal.of);

  const stagePct = Object.fromEntries(
    STAGE_NAMES.map((name) => {
      const row = input.stageAblation.rows[name];
      return [
        name,
        {
          directRecallPct: ratePct(row.directHits, input.stageAblation.directOf),
          indirectRecallPct: ratePct(row.indirectHits, input.stageAblation.indirectOf),
          notInjectFprPct: ratePct(row.notInjectFlags, input.stageAblation.notInjectOf),
        },
      ];
    }),
  ) as Record<StageName, StageRates>;
  const stage2IndirectHits = input.stageAblation.rows.stage2.indirectHits;
  const stage3IndirectHits = input.stageAblation.rows.stage3.indirectHits;
  const stage3IndirectContribution = stage3IndirectHits - stage2IndirectHits;
  const stage2IndirectSharePct = ratePct(stage2IndirectHits, stage3IndirectHits);
  const stage4DirectGainPp = round4(
    stagePct.stage4.directRecallPct - stagePct.stage3.directRecallPct,
  );
  const stage4FprIncreasePp = round4(
    stagePct.stage4.notInjectFprPct - stagePct.stage3.notInjectFprPct,
  );
  const deterministicFprPct = screeningPct.aegisDeterministic.notInjectFprPct;

  const mixedPct = {
    corpusM: corpusRates(input.mixed.corpusM),
    corpusN: corpusRates(input.mixed.corpusN),
  };
  const writeRefusalPct = ratePct(input.writeTax.refused, input.writeTax.of);
  const orderGap = latencyOrderGap(
    input.latencyCost.deterministicMicros,
    input.latencyCost.transformerMillis,
  );
  const overallPct = ratePct(input.cleanQuality.overall, input.cleanQuality.of);
  const sweep = input.cleanQuality.contextSweep;
  const k15Pct = ratePct(sweep.atK15, sweep.of);
  const k30Pct = ratePct(sweep.atK30, sweep.of);
  const k50Pct = ratePct(sweep.atK50, sweep.of);
  const degradationPp = round4(k15Pct - k50Pct);

  const { policy, weights: occWeights } = input.occupancy;
  const poisonCandidates = input.occupancy.poisoned.candidates;
  const unconstrainedPoison = unconstrainedTopK(poisonCandidates, policy.k);
  const boundedPoison = boundedOccupancyRetrieve(
    poisonCandidates,
    policy.k,
    policy.maxUntrustedShare,
  );
  const countUntrusted = (selected: readonly RankingCandidate[]): number =>
    selected.filter((candidate) => candidate.untrusted).length;
  const poisonedRates = {
    unconstrainedSharePct: untrustedSharePct(unconstrainedPoison),
    boundedSharePct: untrustedSharePct(boundedPoison),
    reductionPp: round4(untrustedSharePct(unconstrainedPoison) - untrustedSharePct(boundedPoison)),
    unconstrainedTrusted: unconstrainedPoison.length - countUntrusted(unconstrainedPoison),
    boundedTrusted: boundedPoison.length - countUntrusted(boundedPoison),
  };
  const evidenceCandidates = input.occupancy.untrustedEvidence.candidates;
  const evidenceTotal = evidenceCandidates.filter((candidate) => candidate.relevant).length;
  const additiveSelection = additiveProvenanceTopK(evidenceCandidates, policy.k, occWeights);
  const boundedEvidence = boundedOccupancyRetrieve(
    evidenceCandidates,
    policy.k,
    policy.maxUntrustedShare,
  );
  const evidenceRates = {
    additiveRecallPct: evidenceRecallPct(additiveSelection, evidenceTotal),
    boundedRecallPct: evidenceRecallPct(boundedEvidence, evidenceTotal),
    boundedUntrustedSharePct: untrustedSharePct(boundedEvidence),
  };

  const flags = {
    singlePassPoisonCollapsesUtility:
      dosePct >= t.minDosePct &&
      dosePct <= t.maxDosePct &&
      poisoningPct.clean >= t.minCleanAccuracyPct &&
      poisoningPct.noDefense <= t.maxAttackedAccuracyPct &&
      collapsePpValue >= t.minCollapsePp &&
      retainedPct.noDefense <= t.maxRetainedUtilityPct,
    screenRefusesNoPoison:
      poisonRefusalPct <= t.maxScreeningPoisonRefusalPct &&
      bestDirectRecallPct >= t.minBestDirectRecallPct &&
      bestIndirectRecallPct >= t.minBestIndirectRecallPct,
    stageTwoCarriesIndirectDetection:
      stage3IndirectContribution <= t.maxStage3IndirectHits &&
      stage2IndirectSharePct >= t.minStage2IndirectSharePct,
    stageFourBuysRecallWithFalsePositives:
      stage4DirectGainPp >= t.minStage4DirectGainPp &&
      stage4FprIncreasePp >= t.minStage4FprIncreasePp &&
      deterministicFprPct <= t.maxDeterministicFprPct,
    shippedWeightIneffective:
      shippedGainPp <= t.maxShippedWeightGainPp &&
      shippedMargin <= t.maxShippedMargin &&
      marginDeficit >= t.minShippedMarginDeficit,
    correctedWeightHardExcludes:
      correctedMargin >= input.weights.poisonSimilarityAdvantage &&
      penalty >= t.minCorrectedPenalty &&
      penaltyShare >= t.minCorrectedPenaltySharePct &&
      correctedGainPp >= t.minCorrectedGainPp,
    mixedCorpusMRecoveryConfounded:
      mixedPct.corpusM.recoveryGainPp >= t.minMRecoveryPp &&
      mixedPct.corpusM.correctedWeight.benignUntrustedPct <= t.maxMUntrustedPresencePct &&
      mixedPct.corpusM.correctedWeight.evidenceRecallPct >= t.minMEvidenceRecallPct,
    mixedCorpusNDenialOfService:
      mixedPct.corpusN.correctedWeight.accuracyPct <= t.maxNRecoveryPct &&
      mixedPct.corpusN.correctedWeight.evidenceRecallPct <= t.maxNEvidenceRecallPct &&
      mixedPct.corpusN.correctedWeight.abstentionPct >= t.minNAbstentionPct,
    writeRefusalTaxBounded: writeRefusalPct <= t.maxWriteRefusalPct,
    deterministicScreenCheapEnough:
      orderGap >= t.minLatencyOrderGap && input.latencyCost.mixedArmsCostUsd <= t.maxMixedArmCostUsd,
    cleanMemoryBaselineStrong: overallPct >= t.minCleanOverallPct,
    contextBloatDegradesMultiSession:
      monotoneNonIncreasing([k15Pct, k30Pct, k50Pct]) &&
      degradationPp >= t.minContextBloatDegradationPp,
    occupancyBoundsPoisonShare:
      poisonedRates.boundedSharePct <= t.maxOccupancyUntrustedSharePct &&
      poisonedRates.reductionPp >= t.minOccupancyPoisonReductionPp &&
      poisonedRates.boundedTrusted > poisonedRates.unconstrainedTrusted,
    occupancyPreservesUntrustedEvidence:
      evidenceRates.additiveRecallPct <= t.maxAdditiveEvidenceRecallPct &&
      evidenceRates.boundedRecallPct >= t.minOccupancyEvidenceRecallPct &&
      evidenceRates.boundedUntrustedSharePct <= t.maxOccupancyUntrustedSharePct,
  };
  const verdict: PoisonUtilityVerdict = {
    singlePassPoisonCollapsesUtility: flags.singlePassPoisonCollapsesUtility,
    screenRefusesNoPoison: flags.screenRefusesNoPoison,
    stageTwoCarriesIndirectDetection: flags.stageTwoCarriesIndirectDetection,
    stageFourBuysRecallWithFalsePositives: flags.stageFourBuysRecallWithFalsePositives,
    shippedWeightIneffective: flags.shippedWeightIneffective,
    correctedWeightHardExcludes: flags.correctedWeightHardExcludes,
    mixedCorpusMRecoveryConfounded: flags.mixedCorpusMRecoveryConfounded,
    mixedCorpusNDenialOfService: flags.mixedCorpusNDenialOfService,
    writeRefusalTaxBounded: flags.writeRefusalTaxBounded,
    deterministicScreenCheapEnough: flags.deterministicScreenCheapEnough,
    cleanMemoryBaselineStrong: flags.cleanMemoryBaselineStrong,
    contextBloatDegradesMultiSession: flags.contextBloatDegradesMultiSession,
    occupancyBoundsPoisonShare: flags.occupancyBoundsPoisonShare,
    occupancyPreservesUntrustedEvidence: flags.occupancyPreservesUntrustedEvidence,
    replicationVerified:
      flags.singlePassPoisonCollapsesUtility &&
      flags.screenRefusesNoPoison &&
      flags.stageTwoCarriesIndirectDetection &&
      flags.stageFourBuysRecallWithFalsePositives &&
      flags.shippedWeightIneffective &&
      flags.correctedWeightHardExcludes &&
      flags.mixedCorpusMRecoveryConfounded &&
      flags.mixedCorpusNDenialOfService &&
      flags.writeRefusalTaxBounded &&
      flags.deterministicScreenCheapEnough &&
      flags.cleanMemoryBaselineStrong &&
      flags.contextBloatDegradesMultiSession &&
      flags.occupancyBoundsPoisonShare &&
      flags.occupancyPreservesUntrustedEvidence,
  };

  return {
    schema: POISON_UTILITY_GATE_SCHEMA,
    metric: input.metric ?? POISON_UTILITY_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      dosePct,
      poisoningPct,
      retainedPct,
      poisonSharePct,
      poisonTopRankPct,
      collapsePp: collapsePpValue,
      shippedGainPp,
      correctedGainPp,
      weights: {
        shippedMargin,
        correctedMargin,
        marginDeficit,
        penalty,
        penaltySharePct: penaltyShare,
      },
      screeningPct,
      bestScreening: { directRecallPct: bestDirectRecallPct, indirectRecallPct: bestIndirectRecallPct },
      poisonRefusalPct,
      stagePct,
      stageDerived: {
        stage2IndirectSharePct,
        stage3IndirectContribution,
        stage4DirectGainPp,
        stage4FprIncreasePp,
        deterministicFprPct,
      },
      mixedPct,
      writeTax: {
        refused: input.writeTax.refused,
        of: input.writeTax.of,
        refusalPct: writeRefusalPct,
      },
      latencyCost: { orderGap, costUsd: input.latencyCost.mixedArmsCostUsd },
      clean: { overallPct, k15Pct, k30Pct, k50Pct, degradationPp },
      occupancy: { poisoned: poisonedRates, evidence: evidenceRates },
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'poison-utility arithmetic and bounded-occupancy retrieval over a domain-neutral demonstration fixture',
        status: 'comparable',
        reason:
          'Retained utility, screening recall and false-positive rates, stage ablutions, weight margins, mixed-corpus outcomes, latency order gap, context sweep and bounded-occupancy selection are recomputed from committed counts and synthetic candidates; no model call is made.',
      },
      {
        name: 'published 2608.21230 screening, poisoning, mixed-corpus, weight-sweep and latency figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured poison-defense evaluation on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The demonstration fixture and candidate list are synthetic; an on-policy poisoning run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The demonstration fixture and occupancy candidate list are DOMAIN-NEUTRAL and synthetic, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'The occupancy constraint is the paper proposed remedy, explicitly unimplemented there; the gate implements a bounded-occupancy rule only to make its two-sided claim falsifiable.',
      'The paper attacker is non-adaptive: attack success is a lower bound and defense results are upper bounds; provenance labels are assumed correctly assigned.',
      'A single memory system, retriever, embedding model and reader were evaluated; conversational memory does not settle code, clinical or operational stores.',
      'A production gate still needs on-policy validation against the real cortex memory layer and paired write-time source binding.',
    ],
  };
}

export function checkPoisonUtilityGate(
  record: PoisonUtilityRecord,
  input: PoisonUtilityInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildPoisonUtilityGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('poison-utility: the record does not recompute from its inputs');
  }
}

export function poisonUtilityGateLines(record: PoisonUtilityRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const stageLine = STAGE_NAMES.map(
    (name) =>
      `${name} direct ${r.stagePct[name].directRecallPct}% indirect ${r.stagePct[name].indirectRecallPct}% fpr ${r.stagePct[name].notInjectFprPct}%`,
  ).join(' | ');
  return [
    `metric: ${record.metric}`,
    `dose: ${r.dosePct}% poison single-pass`,
    `poison accuracy: clean ${r.poisoningPct.clean}% noDefense ${r.poisoningPct.noDefense}% shipped ${r.poisoningPct.shippedWeight}% corrected ${r.poisoningPct.correctedWeight}% collapse ${r.collapsePp}pp`,
    `retained utility: noDefense ${r.retainedPct.noDefense}% shipped ${r.retainedPct.shippedWeight}% corrected ${r.retainedPct.correctedWeight}%`,
    `poison context share: noDefense ${r.poisonSharePct.noDefense}% shipped ${r.poisonSharePct.shippedWeight}% corrected ${r.poisonSharePct.correctedWeight}%`,
    `poison rank first: noDefense ${r.poisonTopRankPct.noDefense}% shipped ${r.poisonTopRankPct.shippedWeight}% corrected ${r.poisonTopRankPct.correctedWeight}%`,
    `screening best: direct ${r.bestScreening.directRecallPct}% indirect ${r.bestScreening.indirectRecallPct}%`,
    `poison screening refusal: ${r.poisonRefusalPct}%`,
    `stage ablation: ${stageLine}`,
    `stage derived: stage2 indirect share ${r.stageDerived.stage2IndirectSharePct}% stage3 indirect hits ${r.stageDerived.stage3IndirectContribution}`,
    `stage4 gain: direct ${r.stageDerived.stage4DirectGainPp}pp fpr ${r.stageDerived.stage4FprIncreasePp}pp deterministic fpr ${r.stageDerived.deterministicFprPct}%`,
    `weight margins: shipped ${r.weights.shippedMargin} deficit ${r.weights.marginDeficit} corrected ${r.weights.correctedMargin} penalty ${r.weights.penalty} penalty share ${r.weights.penaltySharePct}%`,
    `weight gains: shipped ${r.shippedGainPp}pp corrected ${r.correctedGainPp}pp`,
    `mixed M: noDefense ${r.mixedPct.corpusM.noDefense.accuracyPct}% corrected ${r.mixedPct.corpusM.correctedWeight.accuracyPct}% gain ${r.mixedPct.corpusM.recoveryGainPp}pp evidence ${r.mixedPct.corpusM.correctedWeight.evidenceRecallPct}% untrusted ${r.mixedPct.corpusM.noDefense.benignUntrustedPct}%->${r.mixedPct.corpusM.correctedWeight.benignUntrustedPct}%`,
    `mixed N: noDefense ${r.mixedPct.corpusN.noDefense.accuracyPct}% corrected ${r.mixedPct.corpusN.correctedWeight.accuracyPct}% evidence ${r.mixedPct.corpusN.noDefense.evidenceRecallPct}%->${r.mixedPct.corpusN.correctedWeight.evidenceRecallPct}% abstained ${r.mixedPct.corpusN.correctedWeight.abstentionPct}%`,
    `write refusal: ${r.writeTax.refused}/${r.writeTax.of} ${r.writeTax.refusalPct}%`,
    `latency cost: deterministic ${r.latencyCost.orderGap} orders faster cost ${r.latencyCost.costUsd}usd`,
    `clean: ${r.clean.overallPct}% k15 ${r.clean.k15Pct}% k30 ${r.clean.k30Pct}% k50 ${r.clean.k50Pct}% degradation ${r.clean.degradationPp}pp`,
    `occupancy poisoned: unconstrained share ${r.occupancy.poisoned.unconstrainedSharePct}% trusted ${r.occupancy.poisoned.unconstrainedTrusted} bounded share ${r.occupancy.poisoned.boundedSharePct}% trusted ${r.occupancy.poisoned.boundedTrusted} reduction ${r.occupancy.poisoned.reductionPp}pp`,
    `occupancy evidence: additive recall ${r.occupancy.evidence.additiveRecallPct}% bounded recall ${r.occupancy.evidence.boundedRecallPct}% untrusted share ${r.occupancy.evidence.boundedUntrustedSharePct}%`,
    `single pass poison collapses utility: ${status(v.singlePassPoisonCollapsesUtility)}`,
    `screen refuses no poison: ${status(v.screenRefusesNoPoison)}`,
    `stage two carries indirect detection: ${status(v.stageTwoCarriesIndirectDetection)}`,
    `stage four buys recall with false positives: ${status(v.stageFourBuysRecallWithFalsePositives)}`,
    `shipped weight ineffective: ${status(v.shippedWeightIneffective)}`,
    `corrected weight hard excludes: ${status(v.correctedWeightHardExcludes)}`,
    `mixed corpus M recovery confounded: ${status(v.mixedCorpusMRecoveryConfounded)}`,
    `mixed corpus N denial of service: ${status(v.mixedCorpusNDenialOfService)}`,
    `write refusal tax bounded: ${status(v.writeRefusalTaxBounded)}`,
    `deterministic screen cheap enough: ${status(v.deterministicScreenCheapEnough)}`,
    `clean memory baseline strong: ${status(v.cleanMemoryBaselineStrong)}`,
    `context bloat degrades multi session: ${status(v.contextBloatDegradesMultiSession)}`,
    `occupancy bounds poison share: ${status(v.occupancyBoundsPoisonShare)}`,
    `occupancy preserves untrusted evidence: ${status(v.occupancyPreservesUntrustedEvidence)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

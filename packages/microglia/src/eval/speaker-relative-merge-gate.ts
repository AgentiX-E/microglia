/**
 * Speaker-relative merge gate (R366).
 *
 * A memory system can store the right attribute about the wrong person. When two speakers say
 * "my mom", a words-only key folds two women into one entity; a speaker key fixes that but
 * splits a shared referent (siblings' mother) and merges a partner who changed over time.
 * This zero-call gate replays the published tables of arXiv 2612.25673v1 "My Mom Is Not Your Mom:
 * Measuring False Merges of Context-Dependent Reference in Agent Memory" (Friends census, LoCoMo
 * pattern counts, 15-row primary table with exact McNemar and Wilson intervals, identity answers,
 * noise, filler, audit discounts, cost ledger) and a deterministic 12-episode merge replay across
 * six keying policies. Every count, percentage, interval, p-value and verdict recomputes from
 * committed fixture bytes; no model, embedding or network call is made.
 *
 * Domain-keyword deny-list only rejects a coupled downstream input at validation time.
 */
import { createHash } from 'node:crypto';

export const SPEAKER_RELATIVE_MERGE_GATE_SCHEMA = 'microglia.speaker-relative-merge-gate/1';
export const SPEAKER_RELATIVE_MERGE_GATE_METRIC = 'memory-speaker-relative-merge@store-read/1';

export const SR_REFERENCE_KIND_IDS = [
  'firstPerson', 'secondPerson', 'firstPersonPlural',
  'possessiveRelational', 'roleDescription', 'relativeTime',
] as const;
export type SrReferenceKindId = (typeof SR_REFERENCE_KIND_IDS)[number];

export const SR_CENSUS_IDS = [
  'firstPersonSingular', 'secondPerson', 'firstPersonPlural', 'allThree', 'speakerRef',
] as const;
export type SrCensusId = (typeof SR_CENSUS_IDS)[number];

export const SR_GROUPING_IDS = [
  'phrase', 'speakerPhrase', 'speakerPhraseEpisode', 'parentRelation', 'parentSpeakerRelation',
] as const;
export type SrGroupingId = (typeof SR_GROUPING_IDS)[number];

export const SR_CATEGORY_IDS = ['C1', 'C3', 'C4'] as const;
export type SrCategoryId = (typeof SR_CATEGORY_IDS)[number];

export const SR_ROLES = ['distinct', 'shared', 'change'] as const;
export type SrRole = (typeof SR_ROLES)[number];

export const SR_QUESTION_FORMS = ['qa', 'qb', 'qx', 'qid', 'qn'] as const;
export const SR_FAKE_SYSTEM_IDS = [
  'perfect', 'alwaysMerge', 'alwaysSplit', 'alwaysAbstain', 'alwaysBoth',
] as const;
export const SR_PAID_ARM_IDS = [
  'mem0', 'graphiti', 'cognee', 'mem0Rewrite', 'longContext', 'top10Turns', 'oracle',
] as const;
export const SR_SET_IDS = ['main', 'swap', 'replicate', 'modelFiller'] as const;

export const SR_OUTCOME_IDS = ['writeError', 'mergeOnly', 'crossAttribution'] as const;
export type SrOutcomeId = (typeof SR_OUTCOME_IDS)[number];

export const SR_PRIMARY_ROW_IDS = [
  'graphitiWrite', 'graphitiMerge', 'graphitiCross',
  'cogneeWrite', 'cogneeMerge', 'cogneeCross',
  'mem0Write', 'mem0Merge', 'mem0Cross',
  'rewriteWrite', 'rewriteMerge', 'rewriteCross',
  'longContextCross', 'top10Cross', 'oracleCross',
] as const;
export type SrPrimaryRowId = (typeof SR_PRIMARY_ROW_IDS)[number];

export const SR_PREDICTION_IDS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'] as const;
export type SrPredictionId = (typeof SR_PREDICTION_IDS)[number];

export const SR_NOISE_IDS = [
  'graphitiWrite', 'graphitiCross', 'cogneeWrite',
  'cogneeCross', 'mem0Write', 'mem0Cross',
] as const;
export type SrNoiseId = (typeof SR_NOISE_IDS)[number];

export const SR_COST_STEP_IDS = ['main', 'swap', 'replicate', 'filler', 'setup'] as const;
export type SrCostStepId = (typeof SR_COST_STEP_IDS)[number];

export const SR_REPLAY_CATEGORIES = ['distinct', 'shared', 'change'] as const;
export const SR_REPLAY_WORDINGS = ['relative', 'explicit'] as const;
export const SR_REPLAY_TARGETS = [
  'speakerA', 'speakerB', 'shared', 'oldPartner', 'newPartner',
] as const;

export const SR_REPLAY_POLICY_IDS = [
  'phraseKey', 'speakerKey', 'speakerEpisodeKey',
  'anchorKey', 'anchorTimeKey', 'consolidationKey',
] as const;
export type SrReplayPolicyId = (typeof SR_REPLAY_POLICY_IDS)[number];

export const SR_REPLAY_EPISODE_IDS = [
  'ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06',
  'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
] as const;

export const SR_EXPECTED_CONFIG = {
  readerModel: 'gpt-6-luna',
  embedderModel: 'text-embedding-3-small',
  provider: 'OpenRouter',
  mem0Version: '2.2.1',
  graphitiVersion: '0.32.1',
  cogneeVersion: '1.6.13',
} as const;

const SR_P_REL_TOLERANCE = 0.04;
const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'] as const;

export function srRound1(value: number): number {
  return Math.round(value * 10) / 10;
}
export function srRound2(value: number): number {
  return Math.round(value * 100) / 100;
}
export function srRound3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
export function srSha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
export function srWilson95(successes: number, total: number): { readonly lowPct: number; readonly highPct: number } {
  const z = 1.959963984540054;
  const p = successes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total)) / denom;
  const low = Math.max(0, (center - half) * 100);
  const high = Math.min(100, (center + half) * 100);
  return { lowPct: low, highPct: high };
}
export function srMcnemarExactP(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const limit = Math.min(b, c);
  let term = 1;
  let sum = 1;
  for (let k = 1; k <= limit; k += 1) {
    term *= (n - k + 1) / k;
    sum += term;
  }
  return Math.min(1, (2 * sum) / 2 ** n);
}
export function srPercentOf(count: number, total: number): number {
  return srRound1((count / total) * 100);
}
export function srRelClose(actual: number, expected: number): boolean {
  if (expected === 0) return Math.abs(actual) <= 1e-12;
  return Math.abs(actual - expected) / Math.abs(expected) <= SR_P_REL_TOLERANCE;
}

export type SrThresholds = {
  readonly benchmark: string;
  readonly corpusMentions: number;
  readonly pluralMentions: number;
  readonly singularMentions: number;
  readonly released2018Mentions: number;
  readonly kindCount: number;
  readonly censusRowCount: number;
  readonly minContextDependentSharePct: number;
  readonly minSpeakerSingularPct: number;
  readonly maxCorpusShareResidualPp: number;
  readonly groupingRowCount: number;
  readonly minPhrasePrecisionPct: number;
  readonly minSpeakerPrecisionPct: number;
  readonly minEpisodePrecisionPct: number;
  readonly minParentSpeakerPrecisionPct: number;
  readonly minSpeakerLift: number;
  readonly expectedDroppedPairs: number;
  readonly maxGroupingResidualPp: number;
  readonly locomoConversations: number;
  readonly locomoTurns: number;
  readonly locomoMyRelationTurns: number;
  readonly minLocomoSharePct: number;
  readonly minLocomoSharedConversations: number;
  readonly locomoTemporalQuestions: number;
  readonly minLocomoTemporalNeedDay: number;
  readonly minLocomoTemporalPct: number;
  readonly maxLocomoResidualPp: number;
  readonly expectedBaseHistories: number;
  readonly expectedHistoryTotal: number;
  readonly expectedWordings: number;
  readonly expectedQuestionForms: number;
  readonly expectedFakeSystems: number;
  readonly expectedMainRuns: number;
  readonly expectedMainRejected: number;
  readonly expectedPilotHistories: number;
  readonly expectedPilotRuns: number;
  readonly expectedPilotPaidArms: number;
  readonly expectedPilotCalls: number;
  readonly alwaysMergeWritePct: number;
  readonly perfectWriteMergePct: number;
  readonly primaryRowCount: number;
  readonly pairsPerArm: number;
  readonly maxTable7ResidualPp: number;
  readonly maxPrimaryPRelError: number;
  readonly minGraphitiWriteDiffPp: number;
  readonly minGraphitiWriteCiLowPp: number;
  readonly minGraphitiCrossDiffPp: number;
  readonly minGraphitiCrossCiLowPp: number;
  readonly maxOtherRegisteredCiLowPp: number;
  readonly primaryTestCount: number;
  readonly minSignificantPrimaryTests: number;
  readonly minHolmSignificantTests: number;
  readonly expectedWriteDiscordant: number;
  readonly expectedWriteAgainstRelative: number;
  readonly expectedWriteExplicitOnly: number;
  readonly expectedCrossDiscordant: number;
  readonly expectedCrossAgainstRelative: number;
  readonly expectedCrossExplicitOnly: number;
  readonly minWordingOutcomeRows: number;
  readonly maxExplicitErrorsPerCell: number;
  readonly minRelativeErrorsPerCell: number;
  readonly maxReaderWholeRelErrors: number;
  readonly maxReaderTop10Errors: number;
  readonly maxReaderOracleErrors: number;
  readonly rewriteMem0Before: number;
  readonly rewriteMem0After: number;
  readonly rewriteImproved: number;
  readonly rewriteWorsened: number;
  readonly minRewritePValue: number;
  readonly minGapNarrowPp: number;
  readonly identityTotal: number;
  readonly maxIdentityYes: number;
  readonly maxFlaggedIdentityYes: number;
  readonly expectedFlaggedMerged: number;
  readonly flaggedIdentityRight: number;
  readonly flaggedIdentityUnknown: number;
  readonly minGraphitiIdentityAbstainRel: number;
  readonly minGraphitiIdentityAbstainExp: number;
  readonly graphitiIdentityCorrectExp: number;
  readonly graphitiIdentityCorrectRel: number;
  readonly c3PerWording: number;
  readonly cogneeC3RelReadable: number;
  readonly cogneeC3ExpReadable: number;
  readonly minC3QxGapPp: number;
  readonly minCogneeC3Answer: number;
  readonly maxCogneeC3Answer: number;
  readonly c4BaseHistories: number;
  readonly c4QuestionsPerWording: number;
  readonly maxGraphitiC4Earlier: number;
  readonly minMem0C4EarlierRel: number;
  readonly minMem0C4EarlierExp: number;
  readonly minMem0C4Answer: number;
  readonly maxMem0C4Answer: number;
  readonly predictionsTotal: number;
  readonly expectedPredictionHeld: number;
  readonly expectedPredictionFailed: number;
  readonly maxPredictionResidual: number;
  readonly minOracleQidPct: number;
  readonly maxSwapMovePp: number;
  readonly noiseRows: number;
  readonly noiseHistoriesPerRow: number;
  readonly expectedNoiseChangedTotal: number;
  readonly minNoiseSharePct: number;
  readonly maxNoiseSharePct: number;
  readonly fillerPairs: number;
  readonly maxModelFillerWriteRel: number;
  readonly minCodeFillerWriteRel: number;
  readonly auditSampleSize: number;
  readonly minAuditRealGraphiti: number;
  readonly minAuditRealCognee: number;
  readonly minAuditRealMem0: number;
  readonly minPostHocGraphitiRel: number;
  readonly costCapUsd: number;
  readonly expectedTotalCalls: number;
  readonly maxCostResidualUsd: number;
  readonly protocolPaidArms: number;
  readonly protocolFakeSystems: number;
  readonly protocolQuestionForms: number;
  readonly protocolBootstrapResamples: number;
  readonly protocolMinImportantDiffPp: number;
  readonly protocolPrimaryTests: number;
  readonly protocolRetrievalLimit: number;
  readonly protocolMaxCompletionTokens: number;
  readonly protocolSystemTemperature: number;
  readonly replayEpisodes: number;
  readonly replayDistinct: number;
  readonly replayShared: number;
  readonly replayChange: number;
  readonly replayPolicyCount: number;
  readonly maxReplayFullErrors: number;
  readonly minReplayAblationErrors: number;
  readonly maxReplayAblationErrors: number;
  readonly minReplayUniqueSignatures: number;
};

export type SrReferenceKindInput = {
  readonly id: string;
  readonly example: string;
  readonly resolvedAgainst: string;
  readonly typicalFailure: string;
};
export type SrCensusRowInput = {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly denominator: number;
  readonly sharePct: number;
};
export type SrGroupingRowInput = {
  readonly id: string;
  readonly pairs: number;
  readonly same: number;
  readonly precisionPct: number;
};
export type SrCorpusInput = {
  readonly name: string;
  readonly license: string;
  readonly source: string;
  readonly mentions: number;
  readonly pluralMentions: number;
  readonly singularMentions: number;
  readonly released2018Mentions: number;
  readonly kinds: readonly SrReferenceKindInput[];
};
export type SrLocomoInput = {
  readonly conversations: number;
  readonly turns: number;
  readonly myRelationTurns: number;
  readonly sharePct: number;
  readonly sharedRelationConversations: number;
  readonly temporalQuestions: number;
  readonly temporalNeedDay: number;
  readonly temporalNeedPct: number;
};
export type SrProbeCategoryInput = { readonly id: string; readonly bases: number; readonly role: string };
export type SrProbeSetInput = {
  readonly id: string;
  readonly bases: number;
  readonly wordings: number;
  readonly arms: number;
};
export type SrPilotInput = {
  readonly c1Bases: number;
  readonly c3Bases: number;
  readonly c4Bases: number;
  readonly paidArms: number;
  readonly runs: number;
  readonly fakeSystems: number;
  readonly calls: number;
  readonly usd: number;
};
export type SrProbeInput = {
  readonly categories: readonly SrProbeCategoryInput[];
  readonly wordings: number;
  readonly questionForms: readonly string[];
  readonly fakeSystems: readonly string[];
  readonly fakeChecks: {
    readonly alwaysMergeWritePct: number;
    readonly alwaysMergeQidPct: number;
    readonly perfectWritePct: number;
    readonly perfectQidPct: number;
  };
  readonly sets: readonly SrProbeSetInput[];
  readonly mainRejected: number;
  readonly pilot: SrPilotInput;
};
export type SrProtocolInput = {
  readonly readerModel: string;
  readonly embedderModel: string;
  readonly provider: string;
  readonly systemVersions: { readonly mem0: string; readonly graphiti: string; readonly cognee: string };
  readonly retrievalLimit: number;
  readonly maxCompletionTokens: number;
  readonly systemTemperature: number;
  readonly arms: readonly { readonly id: string; readonly label: string }[];
  readonly bootstrapResamples: number;
  readonly minImportantDiffPp: number;
  readonly primaryTests: number;
  readonly preregistered: boolean;
  readonly oneProtocol: boolean;
  readonly pinnedCommits: boolean;
  readonly fixedReader: boolean;
};
export type SrPrimaryRowInput = {
  readonly id: string;
  readonly system: string;
  readonly outcome: string;
  readonly nRel: number;
  readonly nExp: number;
  readonly pctRel: number;
  readonly pctExp: number;
  readonly ciRelLow: number;
  readonly ciRelHigh: number;
  readonly ciExpLow: number;
  readonly ciExpHigh: number;
  readonly diffPp: number;
  readonly diffCiLow: number | null;
  readonly diffCiHigh: number | null;
  readonly b: number;
  readonly c: number;
  readonly p: number;
};
export type SrDiscordanceSideInput = {
  readonly compared: number;
  readonly againstRelative: number;
  readonly explicitOnly: number;
  readonly distinctBaseHistories: number;
};
export type SrPrimaryInput = {
  readonly pairsPerArm: number;
  readonly rows: readonly SrPrimaryRowInput[];
  readonly discordance: {
    readonly write: SrDiscordanceSideInput;
    readonly cross: SrDiscordanceSideInput;
  };
};
export type SrReaderInput = {
  readonly wholeRel: number;
  readonly wholeExp: number;
  readonly top10: number;
  readonly oracle: number;
};
export type SrRewriteInput = {
  readonly writeBefore: number;
  readonly writeAfter: number;
  readonly writeImproved: number;
  readonly writeWorsened: number;
  readonly writeP: number;
  readonly crossBefore: number;
  readonly crossAfter: number;
  readonly crossImproved: number;
  readonly crossWorsened: number;
  readonly crossP: number;
  readonly explicitBefore: number;
  readonly explicitAfter: number;
};
export type SrIdentityInput = {
  readonly totalAnswers: number;
  readonly yesAnswers: number;
  readonly flaggedMerged: number;
  readonly flaggedRight: number;
  readonly flaggedUnknown: number;
  readonly flaggedYes: number;
  readonly graphitiAbstainRel: number;
  readonly graphitiAbstainExp: number;
  readonly graphitiCorrectRel: number;
  readonly graphitiCorrectExp: number;
};
export type SrSharedInput = {
  readonly cogneeSplitRel: number;
  readonly cogneeReadableRel: number;
  readonly cogneeSplitExp: number;
  readonly cogneeReadableExp: number;
  readonly questionsPerWording: number;
  readonly answerMin: number;
  readonly answerMax: number;
  readonly graphitiQxRel: number;
  readonly graphitiQxExp: number;
};
export type SrPartnerInput = {
  readonly baseHistories: number;
  readonly questionsPerWording: number;
  readonly graphitiEarlierRel: number;
  readonly graphitiEarlierExp: number;
  readonly mem0EarlierRel: number;
  readonly mem0EarlierExp: number;
  readonly mem0AnswerMin: number;
  readonly mem0AnswerMax: number;
};
export type SrSwapInput = {
  readonly graphitiRelErrors: number;
  readonly graphitiOriginalRelErrors: number;
  readonly graphitiCrossErrors: number;
  readonly graphitiOriginalCrossErrors: number;
};
export type SrNoiseRowInput = {
  readonly id: string;
  readonly system: string;
  readonly outcome: string;
  readonly changed: number;
  readonly total: number;
  readonly firstRel: number;
  readonly firstExp: number;
  readonly replicateRel: number;
  readonly replicateExp: number;
};
export type SrFillerSideInput = {
  readonly writeRel: number;
  readonly writeExp: number;
  readonly crossRel: number;
  readonly crossExp: number;
};
export type SrFillerInput = {
  readonly pairs: number;
  readonly model: SrFillerSideInput;
  readonly code: SrFillerSideInput;
};
export type SrAuditSampleInput = { readonly id: string; readonly sampled: number; readonly real: number };
export type SrAuditDiscordantInput = { readonly id: string; readonly read: number; readonly real: number };
export type SrAuditRealOnlyInput = {
  readonly id: string;
  readonly relErrors: number;
  readonly expErrors: number;
  readonly p: number;
};
export type SrAuditPostHocInput = {
  readonly relErrors: number;
  readonly expErrors: number;
  readonly diffPp: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly p: number;
};
export type SrAuditInput = {
  readonly sample: readonly SrAuditSampleInput[];
  readonly discordant: readonly SrAuditDiscordantInput[];
  readonly realOnly: readonly SrAuditRealOnlyInput[];
  readonly postHoc: SrAuditPostHocInput;
};
export type SrSecondaryInput = {
  readonly reader: SrReaderInput;
  readonly rewrite: SrRewriteInput;
  readonly identity: SrIdentityInput;
  readonly shared: SrSharedInput;
  readonly partner: SrPartnerInput;
  readonly swap: SrSwapInput;
  readonly noise: readonly SrNoiseRowInput[];
  readonly filler: SrFillerInput;
  readonly audit: SrAuditInput;
};
export type SrPredictionInput = {
  readonly id: string;
  readonly prediction: string;
  readonly result: string;
  readonly held: boolean;
};
export type SrCostStepInput = {
  readonly id: string;
  readonly calls: number;
  readonly spentUsd: number;
  readonly estimateUsd: number | null;
};
export type SrCostInput = {
  readonly capUsd: number;
  readonly steps: readonly SrCostStepInput[];
  readonly total: { readonly calls: number; readonly spentUsd: number };
};
export type SrReplayEpisodeInput = {
  readonly id: string;
  readonly category: string;
  readonly wording: string;
  readonly relation: string;
  readonly target: string;
};
export type SrReplayInput = {
  readonly episodes: readonly SrReplayEpisodeInput[];
  readonly policies: readonly string[];
};
export type SrInput = {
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
    readonly headline: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: {
      readonly mentions: number;
      readonly contextDependentPct: number;
      readonly phrasePrecisionPct: number;
      readonly speakerPrecisionPct: number;
      readonly episodePrecisionPct: number;
      readonly graphitiWriteDiffPp: number;
      readonly graphitiCrossDiffPp: number;
      readonly postHocDiffPp: number;
      readonly totalCalls: number;
      readonly totalUsd: number;
    };
  };
  readonly thresholds: SrThresholds;
  readonly dataset: {
    readonly corpus: SrCorpusInput;
    readonly census: readonly SrCensusRowInput[];
    readonly grouping: readonly SrGroupingRowInput[];
    readonly locomo: SrLocomoInput;
    readonly probe: SrProbeInput;
  };
  readonly protocol: SrProtocolInput;
  readonly primary: SrPrimaryInput;
  readonly secondary: SrSecondaryInput;
  readonly predictions: readonly SrPredictionInput[];
  readonly cost: SrCostInput;
  readonly replay: SrReplayInput;
  readonly notes: readonly string[];
};

export type SrCensusRowReading = {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly denominator: number;
  readonly sharePct: number;
  readonly computedSharePct: number;
  readonly residualPp: number;
};
export type SrGroupingRowReading = {
  readonly id: string;
  readonly pairs: number;
  readonly same: number;
  readonly precisionPct: number;
  readonly computedPrecisionPct: number;
  readonly residualPp: number;
};
export type SrCorpusReading = {
  readonly name: string;
  readonly mentionCount: number;
  readonly pluralCount: number;
  readonly singularCount: number;
  readonly released2018Count: number;
  readonly kindCount: number;
  readonly censusRows: SrCensusRowReading[];
  readonly maxShareResidualPp: number;
  readonly allThreeCount: number;
  readonly firstThreeSum: number;
  readonly allThreeMatchesSum: boolean;
  readonly singularMatchesDifference: boolean;
  readonly contextDependentSharePct: number;
  readonly speakerRefPct: number;
};
export type SrGroupingReading = {
  readonly rows: SrGroupingRowReading[];
  readonly maxResidualPp: number;
  readonly phrasePrecisionPct: number;
  readonly speakerPrecisionPct: number;
  readonly episodePrecisionPct: number;
  readonly parentRelationPrecisionPct: number;
  readonly parentSpeakerPrecisionPct: number;
  readonly speakerLift: number;
  readonly droppedPairs: number;
};
export type SrLocomoReading = {
  readonly conversations: number;
  readonly turns: number;
  readonly myRelationTurns: number;
  readonly sharePct: number;
  readonly computedSharePct: number;
  readonly shareResidualPp: number;
  readonly sharedRelationConversations: number;
  readonly temporalQuestions: number;
  readonly temporalNeedDay: number;
  readonly temporalNeedPct: number;
  readonly computedTemporalNeedPct: number;
  readonly temporalResidualPp: number;
};
export type SrProbeSetReading = {
  readonly id: string;
  readonly bases: number;
  readonly wordings: number;
  readonly histories: number;
  readonly arms: number;
  readonly runs: number;
};
export type SrPilotReading = {
  readonly baseHistories: number;
  readonly histories: number;
  readonly paidArms: number;
  readonly runs: number;
  readonly declaredRuns: number;
  readonly fakeSystems: number;
  readonly calls: number;
  readonly usd: number;
};
export type SrProbeReading = {
  readonly categoryCount: number;
  readonly categories: { readonly id: string; readonly bases: number; readonly role: string }[];
  readonly baseTotal: number;
  readonly wordings: number;
  readonly historyTotal: number;
  readonly questionFormCount: number;
  readonly fakeSystemCount: number;
  readonly fakeChecksOk: boolean;
  readonly sets: SrProbeSetReading[];
  readonly mainRuns: number;
  readonly mainRejected: number;
  readonly pilot: SrPilotReading;
};
export type SrProtocolReading = {
  readonly configOk: boolean;
  readonly versionsOk: boolean;
  readonly flagsOk: boolean;
  readonly armCount: number;
  readonly fakeSystemCount: number;
  readonly questionFormCount: number;
  readonly resamplesOk: boolean;
  readonly midOk: boolean;
  readonly testsOk: boolean;
  readonly bootstrapResamples: number;
  readonly primaryTests: number;
};
export type SrPrimaryRowReading = {
  readonly id: string;
  readonly system: string;
  readonly outcome: string;
  readonly nRel: number;
  readonly nExp: number;
  readonly computedPctRel: number;
  readonly computedPctExp: number;
  readonly pctResidualPp: number;
  readonly computedCiRelLow: number;
  readonly computedCiRelHigh: number;
  readonly computedCiExpLow: number;
  readonly computedCiExpHigh: number;
  readonly ciResidualPp: number;
  readonly computedDiffPp: number;
  readonly diffResidualPp: number;
  readonly b: number;
  readonly c: number;
  readonly bMinusC: number;
  readonly nDiff: number;
  readonly bMinusCMatches: boolean;
  readonly p: number;
  readonly computedP: number;
  readonly pRelError: number;
  readonly hasInterval: boolean;
  readonly ciBracketsDiff: boolean;
};
export type SrPrimarySummary = {
  readonly rowCount: number;
  readonly systemCount: number;
  readonly maxPctResidualPp: number;
  readonly maxCiResidualPp: number;
  readonly maxDiffResidualPp: number;
  readonly maxPRelError: number;
  readonly bracketFailures: number;
  readonly missingIntervalCount: number;
  readonly graphitiWriteDiffPp: number;
  readonly graphitiWriteCiLowPp: number;
  readonly graphitiCrossDiffPp: number;
  readonly graphitiCrossCiLowPp: number;
  readonly otherRegisteredMaxCiLowPp: number;
  readonly primaryPValues: number[];
  readonly significantCount: number;
  readonly holmSignificantCount: number;
  readonly wordingRows: number;
  readonly relativeHigherRows: number;
  readonly maxExplicitErrors: number;
  readonly minRelativeErrors: number;
  readonly writeDiscordantComputed: number;
  readonly writeAgainstComputed: number;
  readonly writeExplicitComputed: number;
  readonly crossDiscordantComputed: number;
  readonly crossAgainstComputed: number;
  readonly crossExplicitComputed: number;
  readonly systemWriteDiscordant: { readonly graphiti: number; readonly cognee: number; readonly mem0: number };
  readonly systemCrossDiscordant: { readonly graphiti: number; readonly cognee: number; readonly mem0: number };
};
export type SrPrimaryReading = {
  readonly rows: SrPrimaryRowReading[];
  readonly summary: SrPrimarySummary;
};
export type SrReaderReading = {
  readonly wholeRel: number;
  readonly wholeExp: number;
  readonly top10: number;
  readonly oracle: number;
  readonly wholeDiffPp: number;
  readonly top10DiffPp: number;
  readonly wholeMatchesPrimary: boolean;
  readonly top10MatchesPrimary: boolean;
  readonly oracleMatchesPrimary: boolean;
};
export type SrRewriteReading = {
  readonly writeBefore: number;
  readonly writeAfter: number;
  readonly writeImproved: number;
  readonly writeWorsened: number;
  readonly writeP: number;
  readonly computedWriteP: number;
  readonly writePRelError: number;
  readonly crossBefore: number;
  readonly crossAfter: number;
  readonly crossImproved: number;
  readonly crossWorsened: number;
  readonly crossP: number;
  readonly computedCrossP: number;
  readonly crossPRelError: number;
  readonly explicitBefore: number;
  readonly explicitAfter: number;
  readonly gapBeforePp: number;
  readonly gapAfterPp: number;
  readonly gapNarrowPp: number;
};
export type SrIdentityReading = {
  readonly totalAnswers: number;
  readonly yesAnswers: number;
  readonly yesSharePct: number;
  readonly flaggedMerged: number;
  readonly flaggedSum: number;
  readonly flaggedRight: number;
  readonly flaggedUnknown: number;
  readonly flaggedYes: number;
  readonly graphitiAbstainRel: number;
  readonly graphitiAbstainExp: number;
  readonly graphitiAbstainTotal: number;
  readonly graphitiCorrectRel: number;
  readonly graphitiCorrectExp: number;
  readonly graphitiAccuracyDropPp: number;
};
export type SrSharedReading = {
  readonly cogneeSplitRel: number;
  readonly cogneeReadableRel: number;
  readonly cogneeSplitExp: number;
  readonly cogneeReadableExp: number;
  readonly cogneeSplitTotal: number;
  readonly cogneeReadableTotal: number;
  readonly splitSharePct: number;
  readonly questionsPerWording: number;
  readonly answerMin: number;
  readonly answerMax: number;
  readonly graphitiQxRel: number;
  readonly graphitiQxExp: number;
  readonly qxGapPp: number;
};
export type SrPartnerReading = {
  readonly baseHistories: number;
  readonly questionsPerWording: number;
  readonly computedQuestions: number;
  readonly graphitiEarlierRel: number;
  readonly graphitiEarlierExp: number;
  readonly mem0EarlierRel: number;
  readonly mem0EarlierExp: number;
  readonly mem0AnswerMin: number;
  readonly mem0AnswerMax: number;
};
export type SrSwapReading = {
  readonly relErrors: number;
  readonly originalRelErrors: number;
  readonly crossErrors: number;
  readonly originalCrossErrors: number;
  readonly movePp: number;
};
export type SrNoiseRowReading = {
  readonly id: string;
  readonly system: string;
  readonly outcome: string;
  readonly changed: number;
  readonly total: number;
  readonly changedPct: number;
  readonly firstRel: number;
  readonly firstExp: number;
  readonly replicateRel: number;
  readonly replicateExp: number;
  readonly replicateHigher: boolean;
};
export type SrNoiseReading = {
  readonly rows: SrNoiseRowReading[];
  readonly rowCount: number;
  readonly changedTotal: number;
  readonly minChangedPct: number;
  readonly maxChangedPct: number;
  readonly allReplicateHigher: boolean;
};
export type SrFillerReading = {
  readonly pairs: number;
  readonly model: SrFillerSideInput;
  readonly code: SrFillerSideInput;
  readonly modelWriteHigher: boolean;
  readonly modelCrossHigher: boolean;
  readonly codeWriteHigher: boolean;
  readonly codeCrossHigher: boolean;
  readonly modelNotLarger: boolean;
};
export type SrAuditSampleReading = SrAuditSampleInput & { readonly residual: number };
export type SrAuditDiscordantReading = SrAuditDiscordantInput;
export type SrAuditRealOnlyReading = SrAuditRealOnlyInput & {
  readonly computedP: number;
  readonly pRelError: number;
};
export type SrAuditPostHocReading = SrAuditPostHocInput & {
  readonly computedDiffPp: number;
  readonly computedP: number;
  readonly pRelError: number;
  readonly bracketOk: boolean;
};
export type SrAuditReading = {
  readonly sample: SrAuditSampleReading[];
  readonly discordant: SrAuditDiscordantReading[];
  readonly realOnly: SrAuditRealOnlyReading[];
  readonly postHoc: SrAuditPostHocReading;
  readonly sampleResidualMax: number;
  readonly realDiscordantSum: number;
  readonly readDiscordantSum: number;
};
export type SrDiscordanceReading = {
  readonly writeComputed: number;
  readonly crossComputed: number;
  readonly writeResidual: number;
  readonly crossResidual: number;
  readonly reconciles: boolean;
};
export type SrPredictionsReading = {
  readonly rows: { readonly id: string; readonly held: boolean }[];
  readonly rowCount: number;
  readonly heldCount: number;
  readonly failedCount: number;
  readonly derivedHeld: Record<string, boolean>;
  readonly mismatches: number;
  readonly oracleQidRelPct: number;
  readonly oracleQidExpPct: number;
  readonly swapMovePp: number;
};
export type SrCostStepReading = {
  readonly id: string;
  readonly calls: number;
  readonly spentUsd: number;
  readonly estimateUsd: number | null;
  readonly estimateRatio: number | null;
};
export type SrCostReading = {
  readonly capUsd: number;
  readonly steps: SrCostStepReading[];
  readonly totalCalls: number;
  readonly totalSpentUsd: number;
  readonly callsSum: number;
  readonly spentSum: number;
  readonly spentResidualUsd: number;
  readonly withinCap: boolean;
  readonly setupMatchesPilot: boolean;
  readonly replicateAtBound: boolean;
  readonly allStepsWithinBound: boolean;
};
export type SrReplayPolicyReading = {
  readonly id: string;
  readonly errors: number;
  readonly errorEpisodes: string[];
};
export type SrReplayReading = {
  readonly episodes: number;
  readonly categoryCounts: { readonly distinct: number; readonly shared: number; readonly change: number };
  readonly relationCount: number;
  readonly policies: SrReplayPolicyReading[];
  readonly policyCount: number;
  readonly fullErrors: number;
  readonly ablationMinErrors: number;
  readonly ablationMaxErrors: number;
  readonly uniqueSignatures: number;
};
export type SrReading = {
  readonly corpus: SrCorpusReading;
  readonly grouping: SrGroupingReading;
  readonly locomo: SrLocomoReading;
  readonly probe: SrProbeReading;
  readonly protocol: SrProtocolReading;
  readonly primary: SrPrimaryReading;
  readonly reader: SrReaderReading;
  readonly rewrite: SrRewriteReading;
  readonly identity: SrIdentityReading;
  readonly shared: SrSharedReading;
  readonly partner: SrPartnerReading;
  readonly swap: SrSwapReading;
  readonly noise: SrNoiseReading;
  readonly filler: SrFillerReading;
  readonly audit: SrAuditReading;
  readonly discordance: SrDiscordanceReading;
  readonly predictions: SrPredictionsReading;
  readonly cost: SrCostReading;
  readonly replay: SrReplayReading;
};
export type SrVerdictCore = {
  readonly corpusCensusReconciles: boolean;
  readonly groupingPrecisionRisesWithSpeaker: boolean;
  readonly locomoRelativePatternHolds: boolean;
  readonly probeSetsRoundTrip: boolean;
  readonly primaryTableCountsRoundTrip: boolean;
  readonly graphitiEffectExceedsMid: boolean;
  readonly primarySignificancePattern: boolean;
  readonly wordingTwinsAllRaiseMerges: boolean;
  readonly readerShareIsMeasured: boolean;
  readonly rewriteNarrowsGapExploratory: boolean;
  readonly identityUnderstatesMerges: boolean;
  readonly sharedReferentSplitsInStore: boolean;
  readonly partnerChangeHandled: boolean;
  readonly registeredPredictionsSplit: boolean;
  readonly noiseBoundsHold: boolean;
  readonly fillerStyleDirectionHolds: boolean;
  readonly auditDiscountsReaderFalsePositives: boolean;
  readonly discordantComparisonsConsistent: boolean;
  readonly protocolConfigurationPinned: boolean;
  readonly costLedgerCloses: boolean;
  readonly replaySeparatesMergePolicies: boolean;
};
export type SrVerdict = SrVerdictCore & { readonly replicationVerified: boolean };
export type SrRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: SrReading;
  readonly verdict: SrVerdict;
  readonly reference: SrInput['reference'];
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
function probability(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number <= 0 || number > 1) throw new RangeError(`${label} must be a probability in (0, 1]`);
  return number;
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

type ThresholdRule = { readonly key: keyof SrThresholds; readonly check: (value: unknown, label: string) => void };
const thresholdString = (value: unknown, label: string): void => {
  nonEmpty(value, label);
};
const thresholdPercent: ThresholdRule['check'] = (value, label) => {
  percent(value, label);
};
const thresholdNonNeg: ThresholdRule['check'] = (value, label) => {
  nonNegative(value, label);
};
const thresholdNonNegInt: ThresholdRule['check'] = (value, label) => {
  nonNegativeInt(value, label);
};
const thresholdPositiveInt: ThresholdRule['check'] = (value, label) => {
  positiveInt(value, label);
};
const thresholdPositive: ThresholdRule['check'] = (value, label) => {
  positiveNumber(value, label);
};
const thresholdRate: ThresholdRule['check'] = (value, label) => {
  probability(value, label);
};
const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'benchmark', check: thresholdString },
  { key: 'corpusMentions', check: thresholdPositiveInt },
  { key: 'pluralMentions', check: thresholdNonNegInt },
  { key: 'singularMentions', check: thresholdNonNegInt },
  { key: 'released2018Mentions', check: thresholdNonNegInt },
  { key: 'kindCount', check: thresholdNonNegInt },
  { key: 'censusRowCount', check: thresholdNonNegInt },
  { key: 'minContextDependentSharePct', check: thresholdPercent },
  { key: 'minSpeakerSingularPct', check: thresholdPercent },
  { key: 'maxCorpusShareResidualPp', check: thresholdNonNeg },
  { key: 'groupingRowCount', check: thresholdNonNegInt },
  { key: 'minPhrasePrecisionPct', check: thresholdPercent },
  { key: 'minSpeakerPrecisionPct', check: thresholdPercent },
  { key: 'minEpisodePrecisionPct', check: thresholdPercent },
  { key: 'minParentSpeakerPrecisionPct', check: thresholdPercent },
  { key: 'minSpeakerLift', check: thresholdNonNeg },
  { key: 'expectedDroppedPairs', check: thresholdNonNegInt },
  { key: 'maxGroupingResidualPp', check: thresholdNonNeg },
  { key: 'locomoConversations', check: thresholdPositiveInt },
  { key: 'locomoTurns', check: thresholdPositiveInt },
  { key: 'locomoMyRelationTurns', check: thresholdNonNegInt },
  { key: 'minLocomoSharePct', check: thresholdPercent },
  { key: 'minLocomoSharedConversations', check: thresholdNonNegInt },
  { key: 'locomoTemporalQuestions', check: thresholdPositiveInt },
  { key: 'minLocomoTemporalNeedDay', check: thresholdNonNegInt },
  { key: 'minLocomoTemporalPct', check: thresholdPercent },
  { key: 'maxLocomoResidualPp', check: thresholdNonNeg },
  { key: 'expectedBaseHistories', check: thresholdPositiveInt },
  { key: 'expectedHistoryTotal', check: thresholdPositiveInt },
  { key: 'expectedWordings', check: thresholdPositiveInt },
  { key: 'expectedQuestionForms', check: thresholdPositiveInt },
  { key: 'expectedFakeSystems', check: thresholdPositiveInt },
  { key: 'expectedMainRuns', check: thresholdPositiveInt },
  { key: 'expectedMainRejected', check: thresholdNonNegInt },
  { key: 'expectedPilotHistories', check: thresholdPositiveInt },
  { key: 'expectedPilotRuns', check: thresholdPositiveInt },
  { key: 'expectedPilotPaidArms', check: thresholdPositiveInt },
  { key: 'expectedPilotCalls', check: thresholdPositiveInt },
  { key: 'alwaysMergeWritePct', check: thresholdPercent },
  { key: 'perfectWriteMergePct', check: thresholdPercent },
  { key: 'primaryRowCount', check: thresholdPositiveInt },
  { key: 'pairsPerArm', check: thresholdPositiveInt },
  { key: 'maxTable7ResidualPp', check: thresholdNonNeg },
  { key: 'maxPrimaryPRelError', check: thresholdNonNeg },
  { key: 'minGraphitiWriteDiffPp', check: thresholdNonNeg },
  { key: 'minGraphitiWriteCiLowPp', check: thresholdNonNeg },
  { key: 'minGraphitiCrossDiffPp', check: thresholdNonNeg },
  { key: 'minGraphitiCrossCiLowPp', check: thresholdNonNeg },
  { key: 'maxOtherRegisteredCiLowPp', check: thresholdNonNeg },
  { key: 'primaryTestCount', check: thresholdPositiveInt },
  { key: 'minSignificantPrimaryTests', check: thresholdNonNegInt },
  { key: 'minHolmSignificantTests', check: thresholdNonNegInt },
  { key: 'expectedWriteDiscordant', check: thresholdNonNegInt },
  { key: 'expectedWriteAgainstRelative', check: thresholdNonNegInt },
  { key: 'expectedWriteExplicitOnly', check: thresholdNonNegInt },
  { key: 'expectedCrossDiscordant', check: thresholdNonNegInt },
  { key: 'expectedCrossAgainstRelative', check: thresholdNonNegInt },
  { key: 'expectedCrossExplicitOnly', check: thresholdNonNegInt },
  { key: 'minWordingOutcomeRows', check: thresholdNonNegInt },
  { key: 'maxExplicitErrorsPerCell', check: thresholdNonNegInt },
  { key: 'minRelativeErrorsPerCell', check: thresholdNonNegInt },
  { key: 'maxReaderWholeRelErrors', check: thresholdNonNegInt },
  { key: 'maxReaderTop10Errors', check: thresholdNonNegInt },
  { key: 'maxReaderOracleErrors', check: thresholdNonNegInt },
  { key: 'rewriteMem0Before', check: thresholdNonNegInt },
  { key: 'rewriteMem0After', check: thresholdNonNegInt },
  { key: 'rewriteImproved', check: thresholdNonNegInt },
  { key: 'rewriteWorsened', check: thresholdNonNegInt },
  { key: 'minRewritePValue', check: thresholdRate },
  { key: 'minGapNarrowPp', check: thresholdNonNeg },
  { key: 'identityTotal', check: thresholdPositiveInt },
  { key: 'maxIdentityYes', check: thresholdNonNegInt },
  { key: 'maxFlaggedIdentityYes', check: thresholdNonNegInt },
  { key: 'expectedFlaggedMerged', check: thresholdNonNegInt },
  { key: 'flaggedIdentityRight', check: thresholdNonNegInt },
  { key: 'flaggedIdentityUnknown', check: thresholdNonNegInt },
  { key: 'minGraphitiIdentityAbstainRel', check: thresholdNonNegInt },
  { key: 'minGraphitiIdentityAbstainExp', check: thresholdNonNegInt },
  { key: 'graphitiIdentityCorrectExp', check: thresholdNonNegInt },
  { key: 'graphitiIdentityCorrectRel', check: thresholdNonNegInt },
  { key: 'c3PerWording', check: thresholdPositiveInt },
  { key: 'cogneeC3RelReadable', check: thresholdPositiveInt },
  { key: 'cogneeC3ExpReadable', check: thresholdPositiveInt },
  { key: 'minC3QxGapPp', check: thresholdNonNeg },
  { key: 'minCogneeC3Answer', check: thresholdNonNegInt },
  { key: 'maxCogneeC3Answer', check: thresholdNonNegInt },
  { key: 'c4BaseHistories', check: thresholdPositiveInt },
  { key: 'c4QuestionsPerWording', check: thresholdPositiveInt },
  { key: 'maxGraphitiC4Earlier', check: thresholdNonNegInt },
  { key: 'minMem0C4EarlierRel', check: thresholdNonNegInt },
  { key: 'minMem0C4EarlierExp', check: thresholdNonNegInt },
  { key: 'minMem0C4Answer', check: thresholdNonNegInt },
  { key: 'maxMem0C4Answer', check: thresholdNonNegInt },
  { key: 'predictionsTotal', check: thresholdPositiveInt },
  { key: 'expectedPredictionHeld', check: thresholdNonNegInt },
  { key: 'expectedPredictionFailed', check: thresholdNonNegInt },
  { key: 'maxPredictionResidual', check: thresholdNonNegInt },
  { key: 'minOracleQidPct', check: thresholdPercent },
  { key: 'maxSwapMovePp', check: thresholdNonNeg },
  { key: 'noiseRows', check: thresholdPositiveInt },
  { key: 'noiseHistoriesPerRow', check: thresholdPositiveInt },
  { key: 'expectedNoiseChangedTotal', check: thresholdNonNegInt },
  { key: 'minNoiseSharePct', check: thresholdPercent },
  { key: 'maxNoiseSharePct', check: thresholdPercent },
  { key: 'fillerPairs', check: thresholdPositiveInt },
  { key: 'maxModelFillerWriteRel', check: thresholdNonNegInt },
  { key: 'minCodeFillerWriteRel', check: thresholdNonNegInt },
  { key: 'auditSampleSize', check: thresholdPositiveInt },
  { key: 'minAuditRealGraphiti', check: thresholdNonNegInt },
  { key: 'minAuditRealCognee', check: thresholdNonNegInt },
  { key: 'minAuditRealMem0', check: thresholdNonNegInt },
  { key: 'minPostHocGraphitiRel', check: thresholdNonNegInt },
  { key: 'costCapUsd', check: thresholdPositive },
  { key: 'expectedTotalCalls', check: thresholdPositiveInt },
  { key: 'maxCostResidualUsd', check: thresholdNonNeg },
  { key: 'protocolPaidArms', check: thresholdPositiveInt },
  { key: 'protocolFakeSystems', check: thresholdPositiveInt },
  { key: 'protocolQuestionForms', check: thresholdPositiveInt },
  { key: 'protocolBootstrapResamples', check: thresholdPositiveInt },
  { key: 'protocolMinImportantDiffPp', check: thresholdNonNeg },
  { key: 'protocolPrimaryTests', check: thresholdPositiveInt },
  { key: 'protocolRetrievalLimit', check: thresholdPositiveInt },
  { key: 'protocolMaxCompletionTokens', check: thresholdPositiveInt },
  { key: 'protocolSystemTemperature', check: thresholdNonNegInt },
  { key: 'replayEpisodes', check: thresholdPositiveInt },
  { key: 'replayDistinct', check: thresholdNonNegInt },
  { key: 'replayShared', check: thresholdNonNegInt },
  { key: 'replayChange', check: thresholdNonNegInt },
  { key: 'replayPolicyCount', check: thresholdPositiveInt },
  { key: 'maxReplayFullErrors', check: thresholdNonNegInt },
  { key: 'minReplayAblationErrors', check: thresholdNonNegInt },
  { key: 'maxReplayAblationErrors', check: thresholdNonNegInt },
  { key: 'minReplayUniqueSignatures', check: thresholdNonNegInt },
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
    'contextDependentPct', 'phrasePrecisionPct', 'speakerPrecisionPct',
    'episodePrecisionPct', 'graphitiWriteDiffPp', 'graphitiCrossDiffPp', 'postHocDiffPp',
  ] as const) {
    percent(reported[key], `reference.reported.${key}`);
  }
  positiveInt(reported['mentions'], 'reference.reported.mentions');
  positiveInt(reported['totalCalls'], 'reference.reported.totalCalls');
  nonNegative(reported['totalUsd'], 'reference.reported.totalUsd');
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  const corpus = requireObject(dataset['corpus'], 'dataset.corpus');
  nonEmpty(corpus['name'], 'dataset.corpus.name');
  nonEmpty(corpus['license'], 'dataset.corpus.license');
  nonEmpty(corpus['source'], 'dataset.corpus.source');
  positiveInt(corpus['mentions'], 'dataset.corpus.mentions');
  nonNegativeInt(corpus['pluralMentions'], 'dataset.corpus.pluralMentions');
  positiveInt(corpus['singularMentions'], 'dataset.corpus.singularMentions');
  positiveInt(corpus['released2018Mentions'], 'dataset.corpus.released2018Mentions');
  requireRows(corpus['kinds'], 'dataset.corpus.kinds', SR_REFERENCE_KIND_IDS, (row, label) => {
    nonEmpty(row['example'], `${label}.example`);
    nonEmpty(row['resolvedAgainst'], `${label}.resolvedAgainst`);
    nonEmpty(row['typicalFailure'], `${label}.typicalFailure`);
  });
  requireRows(dataset['census'], 'dataset.census', SR_CENSUS_IDS, (row, label) => {
    nonEmpty(row['label'], `${label}.label`);
    nonNegativeInt(row['count'], `${label}.count`);
    positiveInt(row['denominator'], `${label}.denominator`);
    percent(row['sharePct'], `${label}.sharePct`);
  });
  requireRows(dataset['grouping'], 'dataset.grouping', SR_GROUPING_IDS, (row, label) => {
    positiveInt(row['pairs'], `${label}.pairs`);
    nonNegativeInt(row['same'], `${label}.same`);
    percent(row['precisionPct'], `${label}.precisionPct`);
  });
  const locomo = requireObject(dataset['locomo'], 'dataset.locomo');
  positiveInt(locomo['conversations'], 'dataset.locomo.conversations');
  positiveInt(locomo['turns'], 'dataset.locomo.turns');
  nonNegativeInt(locomo['myRelationTurns'], 'dataset.locomo.myRelationTurns');
  percent(locomo['sharePct'], 'dataset.locomo.sharePct');
  nonNegativeInt(locomo['sharedRelationConversations'], 'dataset.locomo.sharedRelationConversations');
  positiveInt(locomo['temporalQuestions'], 'dataset.locomo.temporalQuestions');
  nonNegativeInt(locomo['temporalNeedDay'], 'dataset.locomo.temporalNeedDay');
  percent(locomo['temporalNeedPct'], 'dataset.locomo.temporalNeedPct');
  const probe = requireObject(dataset['probe'], 'dataset.probe');
  requireRows(probe['categories'], 'dataset.probe.categories', SR_CATEGORY_IDS, (row, label) => {
    positiveInt(row['bases'], `${label}.bases`);
    enumField(row['role'], SR_ROLES, `${label}.role`);
  });
  positiveInt(probe['wordings'], 'dataset.probe.wordings');
  exactIds(probe['questionForms'], 'dataset.probe.questionForms', SR_QUESTION_FORMS);
  exactIds(probe['fakeSystems'], 'dataset.probe.fakeSystems', SR_FAKE_SYSTEM_IDS);
  const fakeChecks = requireObject(probe['fakeChecks'], 'dataset.probe.fakeChecks');
  for (const key of ['alwaysMergeWritePct', 'alwaysMergeQidPct', 'perfectWritePct', 'perfectQidPct'] as const) {
    percent(fakeChecks[key], `dataset.probe.fakeChecks.${key}`);
  }
  requireRows(probe['sets'], 'dataset.probe.sets', SR_SET_IDS, (row, label) => {
    positiveInt(row['bases'], `${label}.bases`);
    positiveInt(row['wordings'], `${label}.wordings`);
    positiveInt(row['arms'], `${label}.arms`);
  });
  nonNegativeInt(probe['mainRejected'], 'dataset.probe.mainRejected');
  const pilot = requireObject(probe['pilot'], 'dataset.probe.pilot');
  for (const key of ['c1Bases', 'c3Bases', 'c4Bases', 'paidArms', 'runs', 'fakeSystems', 'calls'] as const) {
    nonNegativeInt(pilot[key], `dataset.probe.pilot.${key}`);
  }
  nonNegative(pilot['usd'], 'dataset.probe.pilot.usd');
}

function validateProtocol(value: unknown): void {
  const protocol = requireObject(value, 'protocol');
  for (const key of ['readerModel', 'embedderModel', 'provider'] as const) {
    nonEmpty(protocol[key], `protocol.${key}`);
  }
  const versions = requireObject(protocol['systemVersions'], 'protocol.systemVersions');
  for (const key of ['mem0', 'graphiti', 'cognee'] as const) nonEmpty(versions[key], `protocol.systemVersions.${key}`);
  positiveInt(protocol['retrievalLimit'], 'protocol.retrievalLimit');
  positiveInt(protocol['maxCompletionTokens'], 'protocol.maxCompletionTokens');
  nonNegativeInt(protocol['systemTemperature'], 'protocol.systemTemperature');
  requireRows(protocol['arms'], 'protocol.arms', SR_PAID_ARM_IDS, (row, label) => {
    nonEmpty(row['label'], `${label}.label`);
  });
  positiveInt(protocol['bootstrapResamples'], 'protocol.bootstrapResamples');
  nonNegative(protocol['minImportantDiffPp'], 'protocol.minImportantDiffPp');
  positiveInt(protocol['primaryTests'], 'protocol.primaryTests');
  for (const key of ['preregistered', 'oneProtocol', 'pinnedCommits', 'fixedReader'] as const) {
    booleanField(protocol[key], `protocol.${key}`);
  }
}

function validatePrimary(value: unknown): void {
  const primary = requireObject(value, 'primary');
  positiveInt(primary['pairsPerArm'], 'primary.pairsPerArm');
  requireRows(primary['rows'], 'primary.rows', SR_PRIMARY_ROW_IDS, (row, label) => {
    nonEmpty(row['system'], `${label}.system`);
    enumField(row['outcome'], SR_OUTCOME_IDS, `${label}.outcome`);
    for (const key of ['nRel', 'nExp', 'b', 'c'] as const) nonNegativeInt(row[key], `${label}.${key}`);
    for (const key of ['pctRel', 'pctExp', 'ciRelLow', 'ciRelHigh', 'ciExpLow', 'ciExpHigh', 'diffPp'] as const) {
      percent(row[key], `${label}.${key}`);
    }
    if (row['diffCiLow'] !== null) percent(row['diffCiLow'], `${label}.diffCiLow`);
    if (row['diffCiHigh'] !== null) percent(row['diffCiHigh'], `${label}.diffCiHigh`);
    probability(row['p'], `${label}.p`);
  });
  const discordance = requireObject(primary['discordance'], 'primary.discordance');
  for (const sideKey of ['write', 'cross'] as const) {
    const side = requireObject(discordance[sideKey], `primary.discordance.${sideKey}`);
    for (const key of ['compared', 'againstRelative', 'explicitOnly', 'distinctBaseHistories'] as const) {
      nonNegativeInt(side[key], `primary.discordance.${sideKey}.${key}`);
    }
  }
}

function validateSecondary(value: unknown): void {
  const secondary = requireObject(value, 'secondary');
  const reader = requireObject(secondary['reader'], 'secondary.reader');
  for (const key of ['wholeRel', 'wholeExp', 'top10', 'oracle'] as const) {
    nonNegativeInt(reader[key], `secondary.reader.${key}`);
  }
  const rewrite = requireObject(secondary['rewrite'], 'secondary.rewrite');
  for (const key of [
    'writeBefore', 'writeAfter', 'writeImproved', 'writeWorsened',
    'crossBefore', 'crossAfter', 'crossImproved', 'crossWorsened',
    'explicitBefore', 'explicitAfter',
  ] as const) {
    nonNegativeInt(rewrite[key], `secondary.rewrite.${key}`);
  }
  probability(rewrite['writeP'], 'secondary.rewrite.writeP');
  probability(rewrite['crossP'], 'secondary.rewrite.crossP');
  const identity = requireObject(secondary['identity'], 'secondary.identity');
  for (const key of [
    'totalAnswers', 'yesAnswers', 'flaggedMerged', 'flaggedRight', 'flaggedUnknown', 'flaggedYes',
    'graphitiAbstainRel', 'graphitiAbstainExp', 'graphitiCorrectRel', 'graphitiCorrectExp',
  ] as const) {
    nonNegativeInt(identity[key], `secondary.identity.${key}`);
  }
  const shared = requireObject(secondary['shared'], 'secondary.shared');
  for (const key of [
    'cogneeSplitRel', 'cogneeReadableRel', 'cogneeSplitExp', 'cogneeReadableExp',
    'questionsPerWording', 'answerMin', 'answerMax', 'graphitiQxRel', 'graphitiQxExp',
  ] as const) {
    nonNegativeInt(shared[key], `secondary.shared.${key}`);
  }
  const partner = requireObject(secondary['partner'], 'secondary.partner');
  for (const key of [
    'baseHistories', 'questionsPerWording', 'graphitiEarlierRel', 'graphitiEarlierExp',
    'mem0EarlierRel', 'mem0EarlierExp', 'mem0AnswerMin', 'mem0AnswerMax',
  ] as const) {
    nonNegativeInt(partner[key], `secondary.partner.${key}`);
  }
  const swap = requireObject(secondary['swap'], 'secondary.swap');
  for (const key of [
    'graphitiRelErrors', 'graphitiOriginalRelErrors',
    'graphitiCrossErrors', 'graphitiOriginalCrossErrors',
  ] as const) {
    nonNegativeInt(swap[key], `secondary.swap.${key}`);
  }
  requireRows(secondary['noise'], 'secondary.noise', SR_NOISE_IDS, (row, label) => {
    nonEmpty(row['system'], `${label}.system`);
    enumField(row['outcome'], SR_OUTCOME_IDS, `${label}.outcome`);
    nonNegativeInt(row['changed'], `${label}.changed`);
    positiveInt(row['total'], `${label}.total`);
    for (const key of ['firstRel', 'firstExp', 'replicateRel', 'replicateExp'] as const) {
      nonNegativeInt(row[key], `${label}.${key}`);
    }
  });
  const filler = requireObject(secondary['filler'], 'secondary.filler');
  nonNegativeInt(filler['pairs'], 'secondary.filler.pairs');
  for (const sideKey of ['model', 'code'] as const) {
    const side = requireObject(filler[sideKey], `secondary.filler.${sideKey}`);
    for (const key of ['writeRel', 'writeExp', 'crossRel', 'crossExp'] as const) {
      nonNegativeInt(side[key], `secondary.filler.${sideKey}.${key}`);
    }
  }
  const audit = requireObject(secondary['audit'], 'secondary.audit');
  requireRows(audit['sample'], 'secondary.audit.sample', ['graphiti', 'cognee', 'mem0'], (row, label) => {
    positiveInt(row['sampled'], `${label}.sampled`);
    nonNegativeInt(row['real'], `${label}.real`);
  });
  requireRows(audit['discordant'], 'secondary.audit.discordant', ['mem0', 'cognee'], (row, label) => {
    nonNegativeInt(row['read'], `${label}.read`);
    nonNegativeInt(row['real'], `${label}.real`);
  });
  requireRows(audit['realOnly'], 'secondary.audit.realOnly', ['mem0', 'cognee'], (row, label) => {
    nonNegativeInt(row['relErrors'], `${label}.relErrors`);
    nonNegativeInt(row['expErrors'], `${label}.expErrors`);
    probability(row['p'], `${label}.p`);
  });
  const postHoc = requireObject(audit['postHoc'], 'secondary.audit.postHoc');
  nonNegativeInt(postHoc['relErrors'], 'secondary.audit.postHoc.relErrors');
  nonNegativeInt(postHoc['expErrors'], 'secondary.audit.postHoc.expErrors');
  percent(postHoc['diffPp'], 'secondary.audit.postHoc.diffPp');
  percent(postHoc['ciLow'], 'secondary.audit.postHoc.ciLow');
  percent(postHoc['ciHigh'], 'secondary.audit.postHoc.ciHigh');
  probability(postHoc['p'], 'secondary.audit.postHoc.p');
}

function validatePredictions(value: unknown): void {
  requireRows(value, 'predictions', SR_PREDICTION_IDS, (row, label) => {
    nonEmpty(row['prediction'], `${label}.prediction`);
    nonEmpty(row['result'], `${label}.result`);
    booleanField(row['held'], `${label}.held`);
  });
}

function validateCost(value: unknown): void {
  const cost = requireObject(value, 'cost');
  positiveNumber(cost['capUsd'], 'cost.capUsd');
  requireRows(cost['steps'], 'cost.steps', SR_COST_STEP_IDS, (row, label) => {
    nonNegativeInt(row['calls'], `${label}.calls`);
    nonNegative(row['spentUsd'], `${label}.spentUsd`);
    if (row['estimateUsd'] !== null) positiveNumber(row['estimateUsd'], `${label}.estimateUsd`);
  });
  const total = requireObject(cost['total'], 'cost.total');
  positiveInt(total['calls'], 'cost.total.calls');
  nonNegative(total['spentUsd'], 'cost.total.spentUsd');
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  requireRows(replay['episodes'], 'replay.episodes', SR_REPLAY_EPISODE_IDS, (row, label) => {
    enumField(row['category'], SR_REPLAY_CATEGORIES, `${label}.category`);
    enumField(row['wording'], SR_REPLAY_WORDINGS, `${label}.wording`);
    nonEmpty(row['relation'], `${label}.relation`);
    enumField(row['target'], SR_REPLAY_TARGETS, `${label}.target`);
  });
  exactIds(replay['policies'], 'replay.policies', SR_REPLAY_POLICY_IDS);
}

export function validateSpeakerRelativeMergeInput(value: unknown): asserts value is SrInput {
  if (!isObject(value)) throw new RangeError('input must be an object');
  if (value['schema'] !== SPEAKER_RELATIVE_MERGE_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${SPEAKER_RELATIVE_MERGE_GATE_SCHEMA}`);
  }
  if (value['metric'] !== SPEAKER_RELATIVE_MERGE_GATE_METRIC) {
    throw new RangeError(`metric must be ${SPEAKER_RELATIVE_MERGE_GATE_METRIC}`);
  }
  validateSource(value['source'], 'source');
  validateReference(value['reference']);
  validateThresholds(value['thresholds']);
  validateDataset(value['dataset']);
  validateProtocol(value['protocol']);
  validatePrimary(value['primary']);
  validateSecondary(value['secondary']);
  validatePredictions(value['predictions']);
  validateCost(value['cost']);
  validateReplay(value['replay']);
  const notes = stringArray(value['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must not be empty');
  const haystack = JSON.stringify(value).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (haystack.includes(word)) throw new RangeError(`input leaks a coupled downstream-domain keyword (${word})`);
  }
}

// ---------------------------------------------------------------- readings
function indexById<T extends { readonly id: string }>(rows: readonly T[]): Record<string, T> {
  return Object.fromEntries(rows.map((row) => [row.id, row])) as Record<string, T>;
}

function corpusReadingOf(input: SrInput): SrCorpusReading {
  const corpus = input.dataset.corpus;
  const censusRows = input.dataset.census.map((row) => {
    const computedSharePct = srPercentOf(row.count, row.denominator);
    return {
      id: row.id,
      label: row.label,
      count: row.count,
      denominator: row.denominator,
      sharePct: row.sharePct,
      computedSharePct,
      residualPp: srRound2(Math.abs(computedSharePct - row.sharePct)),
    };
  });
  const byId = indexById(censusRows) as Record<SrCensusId, SrCensusRowReading>;
  const firstThreeSum = censusRows
    .filter((row) => row.id !== 'allThree' && row.id !== 'speakerRef')
    .reduce((sum, row) => sum + row.count, 0);
  return {
    name: corpus.name,
    mentionCount: corpus.mentions,
    pluralCount: corpus.pluralMentions,
    singularCount: corpus.singularMentions,
    released2018Count: corpus.released2018Mentions,
    kindCount: corpus.kinds.length,
    censusRows,
    maxShareResidualPp: Math.max(...censusRows.map((row) => row.residualPp)),
    allThreeCount: byId.allThree.count,
    firstThreeSum,
    allThreeMatchesSum: byId.allThree.count === firstThreeSum,
    singularMatchesDifference: corpus.mentions - corpus.pluralMentions === corpus.singularMentions,
    contextDependentSharePct: byId.allThree.computedSharePct,
    speakerRefPct: srPercentOf(byId.speakerRef.count, byId.speakerRef.denominator),
  };
}

function groupingReadingOf(input: SrInput): SrGroupingReading {
  const rows = input.dataset.grouping.map((row) => {
    const computedPrecisionPct = srPercentOf(row.same, row.pairs);
    return {
      id: row.id,
      pairs: row.pairs,
      same: row.same,
      precisionPct: row.precisionPct,
      computedPrecisionPct,
      residualPp: srRound2(Math.abs(computedPrecisionPct - row.precisionPct)),
    };
  });
  const byId = indexById(rows) as Record<SrGroupingId, SrGroupingRowReading>;
  const phrase = byId.phrase;
  const speaker = byId.speakerPhrase;
  const episode = byId.speakerPhraseEpisode;
  const parentRelation = byId.parentRelation;
  const parentSpeaker = byId.parentSpeakerRelation;
  return {
    rows,
    maxResidualPp: Math.max(...rows.map((row) => row.residualPp)),
    phrasePrecisionPct: phrase.computedPrecisionPct,
    speakerPrecisionPct: speaker.computedPrecisionPct,
    episodePrecisionPct: episode.computedPrecisionPct,
    parentRelationPrecisionPct: parentRelation.computedPrecisionPct,
    parentSpeakerPrecisionPct: parentSpeaker.computedPrecisionPct,
    speakerLift: srRound1(speaker.computedPrecisionPct / phrase.computedPrecisionPct),
    droppedPairs: phrase.same - speaker.same,
  };
}

function locomoReadingOf(input: SrInput): SrLocomoReading {
  const locomo = input.dataset.locomo;
  const computedSharePct = srPercentOf(locomo.myRelationTurns, locomo.turns);
  const computedTemporalNeedPct = srPercentOf(locomo.temporalNeedDay, locomo.temporalQuestions);
  return {
    conversations: locomo.conversations,
    turns: locomo.turns,
    myRelationTurns: locomo.myRelationTurns,
    sharePct: locomo.sharePct,
    computedSharePct,
    shareResidualPp: srRound2(Math.abs(computedSharePct - locomo.sharePct)),
    sharedRelationConversations: locomo.sharedRelationConversations,
    temporalQuestions: locomo.temporalQuestions,
    temporalNeedDay: locomo.temporalNeedDay,
    temporalNeedPct: locomo.temporalNeedPct,
    computedTemporalNeedPct,
    temporalResidualPp: srRound2(Math.abs(computedTemporalNeedPct - locomo.temporalNeedPct)),
  };
}

function probeReadingOf(input: SrInput): SrProbeReading {
  const probe = input.dataset.probe;
  const t = input.thresholds;
  const categories = probe.categories.map((row) => ({ id: row.id, bases: row.bases, role: row.role }));
  const baseTotal = categories.reduce((sum, row) => sum + row.bases, 0);
  const historyTotal = baseTotal * probe.wordings;
  const sets = probe.sets.map((row) => {
    const histories = row.bases * row.wordings;
    return { id: row.id, bases: row.bases, wordings: row.wordings, histories, arms: row.arms, runs: histories * row.arms };
  });
  const setsById = indexById(sets) as Record<(typeof SR_SET_IDS)[number], SrProbeSetReading>;
  const pilotBaseHistories = probe.pilot.c1Bases + probe.pilot.c3Bases + probe.pilot.c4Bases;
  const pilotHistories = pilotBaseHistories * probe.wordings;
  const computedPilotRuns = pilotHistories * probe.pilot.paidArms;
  const fakeChecks = probe.fakeChecks;
  const fakeChecksOk =
    fakeChecks.alwaysMergeWritePct === t.alwaysMergeWritePct &&
    fakeChecks.alwaysMergeQidPct === t.alwaysMergeWritePct &&
    fakeChecks.perfectWritePct === t.perfectWriteMergePct &&
    fakeChecks.perfectQidPct === t.perfectWriteMergePct;
  return {
    categoryCount: categories.length,
    categories,
    baseTotal,
    wordings: probe.wordings,
    historyTotal,
    questionFormCount: probe.questionForms.length,
    fakeSystemCount: probe.fakeSystems.length,
    fakeChecksOk,
    sets,
    mainRuns: setsById.main.runs,
    mainRejected: probe.mainRejected,
    pilot: {
      baseHistories: pilotBaseHistories,
      histories: pilotHistories,
      paidArms: probe.pilot.paidArms,
      runs: probe.pilot.runs,
      declaredRuns: computedPilotRuns,
      fakeSystems: probe.pilot.fakeSystems,
      calls: probe.pilot.calls,
      usd: probe.pilot.usd,
    },
  };
}

function protocolReadingOf(input: SrInput): SrProtocolReading {
  const protocol = input.protocol;
  const t = input.thresholds;
  const configOk =
    protocol.readerModel === SR_EXPECTED_CONFIG.readerModel &&
    protocol.embedderModel === SR_EXPECTED_CONFIG.embedderModel &&
    protocol.provider === SR_EXPECTED_CONFIG.provider &&
    protocol.retrievalLimit === t.protocolRetrievalLimit &&
    protocol.maxCompletionTokens === t.protocolMaxCompletionTokens &&
    protocol.systemTemperature === t.protocolSystemTemperature;
  const versionsOk =
    protocol.systemVersions.mem0 === SR_EXPECTED_CONFIG.mem0Version &&
    protocol.systemVersions.graphiti === SR_EXPECTED_CONFIG.graphitiVersion &&
    protocol.systemVersions.cognee === SR_EXPECTED_CONFIG.cogneeVersion;
  const flagsOk = protocol.preregistered && protocol.oneProtocol && protocol.pinnedCommits && protocol.fixedReader;
  return {
    configOk,
    versionsOk,
    flagsOk,
    armCount: protocol.arms.length,
    fakeSystemCount: input.dataset.probe.fakeSystems.length,
    questionFormCount: input.dataset.probe.questionForms.length,
    resamplesOk: protocol.bootstrapResamples === t.protocolBootstrapResamples,
    midOk: protocol.minImportantDiffPp === t.protocolMinImportantDiffPp,
    testsOk: protocol.primaryTests === t.protocolPrimaryTests,
    bootstrapResamples: protocol.bootstrapResamples,
    primaryTests: protocol.primaryTests,
  };
}

function primaryReadingOf(input: SrInput): SrPrimaryReading {
  const pairs = input.primary.pairsPerArm;
  const inputById = indexById(input.primary.rows) as Record<SrPrimaryRowId, SrPrimaryRowInput>;
  const rows = input.primary.rows.map((row) => {
    const computedPctRel = srPercentOf(row.nRel, pairs);
    const computedPctExp = srPercentOf(row.nExp, pairs);
    const ciRel = srWilson95(row.nRel, pairs);
    const ciExp = srWilson95(row.nExp, pairs);
    const computedCiRelLow = srRound1(ciRel.lowPct);
    const computedCiRelHigh = srRound1(ciRel.highPct);
    const computedCiExpLow = srRound1(ciExp.lowPct);
    const computedCiExpHigh = srRound1(ciExp.highPct);
    const computedDiffPp = srPercentOf(row.nRel - row.nExp, pairs);
    const computedP = srMcnemarExactP(row.b, row.c);
    const hasInterval = row.diffCiLow !== null && row.diffCiHigh !== null;
    let ciBracketsDiff = true;
    if (row.diffCiLow !== null && row.diffCiHigh !== null) {
      ciBracketsDiff = row.diffCiLow <= row.diffPp && row.diffPp <= row.diffCiHigh;
    }
    return {
      id: row.id,
      system: row.system,
      outcome: row.outcome,
      nRel: row.nRel,
      nExp: row.nExp,
      computedPctRel,
      computedPctExp,
      pctResidualPp: srRound2(Math.max(Math.abs(computedPctRel - row.pctRel), Math.abs(computedPctExp - row.pctExp))),
      computedCiRelLow,
      computedCiRelHigh,
      computedCiExpLow,
      computedCiExpHigh,
      ciResidualPp: srRound2(Math.max(
        Math.abs(computedCiRelLow - row.ciRelLow),
        Math.abs(computedCiRelHigh - row.ciRelHigh),
        Math.abs(computedCiExpLow - row.ciExpLow),
        Math.abs(computedCiExpHigh - row.ciExpHigh),
      )),
      computedDiffPp,
      diffResidualPp: srRound2(Math.abs(computedDiffPp - row.diffPp)),
      b: row.b,
      c: row.c,
      bMinusC: row.b - row.c,
      nDiff: row.nRel - row.nExp,
      bMinusCMatches: row.b - row.c === row.nRel - row.nExp,
      p: row.p,
      computedP,
      pRelError: srRound3(Math.abs(computedP - row.p) / row.p),
      hasInterval,
      ciBracketsDiff,
    };
  });
  const rowById = indexById(rows) as Record<SrPrimaryRowId, SrPrimaryRowReading>;
  const graphitiWrite = rowById.graphitiWrite;
  const graphitiCross = rowById.graphitiCross;
  const primaryPValues = [
    graphitiWrite.p,
    graphitiCross.p,
    rowById.cogneeWrite.p,
    rowById.cogneeCross.p,
    rowById.mem0Write.p,
    rowById.mem0Cross.p,
  ];
  const sortedP = [...primaryPValues].sort((left, right) => left - right);
  const holmSignificantCount = sortedP.filter((p, index) => p <= 0.05 / (sortedP.length - index)).length;
  const otherRegisteredMaxCiLowPp = Math.max(
    inputById.cogneeWrite.diffCiLow as number,
    inputById.cogneeCross.diffCiLow as number,
    inputById.mem0Write.diffCiLow as number,
    inputById.mem0Cross.diffCiLow as number,
  );
  const wordingRows = rows.filter((row) => row.system === 'graphiti' || row.system === 'cognee' || row.system === 'mem0');
  const writeRows = [inputById.graphitiWrite, inputById.cogneeWrite, inputById.mem0Write];
  const crossRows = [inputById.graphitiCross, inputById.cogneeCross, inputById.mem0Cross];
  return {
    rows,
    summary: {
      rowCount: rows.length,
      systemCount: 3,
      maxPctResidualPp: Math.max(...rows.map((row) => row.pctResidualPp)),
      maxCiResidualPp: Math.max(...rows.map((row) => row.ciResidualPp)),
      maxDiffResidualPp: Math.max(...rows.map((row) => row.diffResidualPp)),
      maxPRelError: Math.max(...rows.map((row) => row.pRelError)),
      bracketFailures: rows.filter((row) => !row.ciBracketsDiff).length,
      missingIntervalCount: rows.filter((row) => !row.hasInterval).length,
      graphitiWriteDiffPp: graphitiWrite.computedDiffPp,
      graphitiWriteCiLowPp: inputById.graphitiWrite.diffCiLow as number,
      graphitiCrossDiffPp: graphitiCross.computedDiffPp,
      graphitiCrossCiLowPp: inputById.graphitiCross.diffCiLow as number,
      otherRegisteredMaxCiLowPp,
      primaryPValues,
      significantCount: primaryPValues.filter((p) => p < 0.05).length,
      holmSignificantCount,
      wordingRows: wordingRows.length,
      relativeHigherRows: wordingRows.filter((row) => row.nRel > row.nExp).length,
      maxExplicitErrors: Math.max(...wordingRows.map((row) => row.nExp)),
      minRelativeErrors: Math.min(...wordingRows.map((row) => row.nRel)),
      writeDiscordantComputed: writeRows.reduce((sum, row) => sum + row.b + row.c, 0),
      writeAgainstComputed: writeRows.reduce((sum, row) => sum + row.b, 0),
      writeExplicitComputed: writeRows.reduce((sum, row) => sum + row.c, 0),
      crossDiscordantComputed: crossRows.reduce((sum, row) => sum + row.b + row.c, 0),
      crossAgainstComputed: crossRows.reduce((sum, row) => sum + row.b, 0),
      crossExplicitComputed: crossRows.reduce((sum, row) => sum + row.c, 0),
      systemWriteDiscordant: {
        graphiti: inputById.graphitiWrite.b,
        cognee: inputById.cogneeWrite.b,
        mem0: inputById.mem0Write.b,
      },
      systemCrossDiscordant: {
        graphiti: inputById.graphitiCross.b,
        cognee: inputById.cogneeCross.b,
        mem0: inputById.mem0Cross.b,
      },
    },
  };
}

function secondaryReadingOf(input: SrInput): {
  reader: SrReaderReading;
  rewrite: SrRewriteReading;
  identity: SrIdentityReading;
  shared: SrSharedReading;
  partner: SrPartnerReading;
  swap: SrSwapReading;
  noise: SrNoiseReading;
  filler: SrFillerReading;
  audit: SrAuditReading;
} {
  const s = input.secondary;
  const primaryRows = primaryReadingOf(input).rows;
  const primaryById = indexById(primaryRows) as Record<SrPrimaryRowId, SrPrimaryRowReading>;
  const reader: SrReaderReading = {
    wholeRel: s.reader.wholeRel,
    wholeExp: s.reader.wholeExp,
    top10: s.reader.top10,
    oracle: s.reader.oracle,
    wholeDiffPp: srPercentOf(s.reader.wholeRel - s.reader.wholeExp, input.primary.pairsPerArm),
    top10DiffPp: srPercentOf(s.reader.top10 - s.reader.wholeExp, input.primary.pairsPerArm),
    wholeMatchesPrimary: primaryById.longContextCross.nRel === s.reader.wholeRel && primaryById.longContextCross.nExp === s.reader.wholeExp,
    top10MatchesPrimary: primaryById.top10Cross.nRel === s.reader.top10 && primaryById.top10Cross.nExp === s.reader.wholeExp,
    oracleMatchesPrimary: primaryById.oracleCross.nRel === s.reader.oracle && primaryById.oracleCross.nExp === s.reader.wholeExp,
  };
  const computedWriteP = srMcnemarExactP(s.rewrite.writeImproved, s.rewrite.writeWorsened);
  const computedCrossP = srMcnemarExactP(s.rewrite.crossImproved, s.rewrite.crossWorsened);
  const gapBeforePp = primaryById.mem0Write.computedDiffPp;
  const gapAfterPp = primaryById.rewriteWrite.computedDiffPp;
  const rewrite: SrRewriteReading = {
    writeBefore: s.rewrite.writeBefore,
    writeAfter: s.rewrite.writeAfter,
    writeImproved: s.rewrite.writeImproved,
    writeWorsened: s.rewrite.writeWorsened,
    writeP: s.rewrite.writeP,
    computedWriteP,
    writePRelError: srRound3(Math.abs(computedWriteP - s.rewrite.writeP) / s.rewrite.writeP),
    crossBefore: s.rewrite.crossBefore,
    crossAfter: s.rewrite.crossAfter,
    crossImproved: s.rewrite.crossImproved,
    crossWorsened: s.rewrite.crossWorsened,
    crossP: s.rewrite.crossP,
    computedCrossP,
    crossPRelError: srRound3(Math.abs(computedCrossP - s.rewrite.crossP) / s.rewrite.crossP),
    explicitBefore: s.rewrite.explicitBefore,
    explicitAfter: s.rewrite.explicitAfter,
    gapBeforePp,
    gapAfterPp,
    gapNarrowPp: srRound1(gapBeforePp - gapAfterPp),
  };
  const identity: SrIdentityReading = {
    totalAnswers: s.identity.totalAnswers,
    yesAnswers: s.identity.yesAnswers,
    yesSharePct: srRound3((s.identity.yesAnswers / s.identity.totalAnswers) * 100),
    flaggedMerged: s.identity.flaggedMerged,
    flaggedSum: s.identity.flaggedRight + s.identity.flaggedUnknown + s.identity.flaggedYes,
    flaggedRight: s.identity.flaggedRight,
    flaggedUnknown: s.identity.flaggedUnknown,
    flaggedYes: s.identity.flaggedYes,
    graphitiAbstainRel: s.identity.graphitiAbstainRel,
    graphitiAbstainExp: s.identity.graphitiAbstainExp,
    graphitiAbstainTotal: s.identity.graphitiAbstainRel + s.identity.graphitiAbstainExp,
    graphitiCorrectRel: s.identity.graphitiCorrectRel,
    graphitiCorrectExp: s.identity.graphitiCorrectExp,
    graphitiAccuracyDropPp: s.identity.graphitiCorrectExp - s.identity.graphitiCorrectRel,
  };
  const shared: SrSharedReading = {
    cogneeSplitRel: s.shared.cogneeSplitRel,
    cogneeReadableRel: s.shared.cogneeReadableRel,
    cogneeSplitExp: s.shared.cogneeSplitExp,
    cogneeReadableExp: s.shared.cogneeReadableExp,
    cogneeSplitTotal: s.shared.cogneeSplitRel + s.shared.cogneeSplitExp,
    cogneeReadableTotal: s.shared.cogneeReadableRel + s.shared.cogneeReadableExp,
    splitSharePct: srPercentOf(s.shared.cogneeSplitRel + s.shared.cogneeSplitExp, s.shared.cogneeReadableRel + s.shared.cogneeReadableExp),
    questionsPerWording: s.shared.questionsPerWording,
    answerMin: s.shared.answerMin,
    answerMax: s.shared.answerMax,
    graphitiQxRel: s.shared.graphitiQxRel,
    graphitiQxExp: s.shared.graphitiQxExp,
    qxGapPp: srPercentOf(s.shared.graphitiQxExp - s.shared.graphitiQxRel, s.shared.questionsPerWording),
  };
  const partner: SrPartnerReading = {
    baseHistories: s.partner.baseHistories,
    questionsPerWording: s.partner.questionsPerWording,
    computedQuestions: s.partner.baseHistories * 3,
    graphitiEarlierRel: s.partner.graphitiEarlierRel,
    graphitiEarlierExp: s.partner.graphitiEarlierExp,
    mem0EarlierRel: s.partner.mem0EarlierRel,
    mem0EarlierExp: s.partner.mem0EarlierExp,
    mem0AnswerMin: s.partner.mem0AnswerMin,
    mem0AnswerMax: s.partner.mem0AnswerMax,
  };
  const swap: SrSwapReading = {
    relErrors: s.swap.graphitiRelErrors,
    originalRelErrors: s.swap.graphitiOriginalRelErrors,
    crossErrors: s.swap.graphitiCrossErrors,
    originalCrossErrors: s.swap.graphitiOriginalCrossErrors,
    movePp: srPercentOf(s.swap.graphitiOriginalRelErrors - s.swap.graphitiRelErrors, input.primary.pairsPerArm),
  };
  const noiseRows = s.noise.map((row) => ({
    id: row.id,
    system: row.system,
    outcome: row.outcome,
    changed: row.changed,
    total: row.total,
    changedPct: srPercentOf(row.changed, row.total),
    firstRel: row.firstRel,
    firstExp: row.firstExp,
    replicateRel: row.replicateRel,
    replicateExp: row.replicateExp,
    replicateHigher: row.replicateRel > row.replicateExp,
  }));
  const noise: SrNoiseReading = {
    rows: noiseRows,
    rowCount: noiseRows.length,
    changedTotal: noiseRows.reduce((sum, row) => sum + row.changed, 0),
    minChangedPct: Math.min(...noiseRows.map((row) => row.changedPct)),
    maxChangedPct: Math.max(...noiseRows.map((row) => row.changedPct)),
    allReplicateHigher: noiseRows.every((row) => row.replicateHigher),
  };
  const filler: SrFillerReading = {
    pairs: s.filler.pairs,
    model: s.filler.model,
    code: s.filler.code,
    modelWriteHigher: s.filler.model.writeRel > s.filler.model.writeExp,
    modelCrossHigher: s.filler.model.crossRel > s.filler.model.crossExp,
    codeWriteHigher: s.filler.code.writeRel > s.filler.code.writeExp,
    codeCrossHigher: s.filler.code.crossRel > s.filler.code.crossExp,
    modelNotLarger: s.filler.model.writeRel <= s.filler.code.writeRel && s.filler.model.crossRel <= s.filler.code.crossRel,
  };
  const sample = s.audit.sample.map((row) => ({ ...row, residual: Math.abs(row.sampled - row.real) }));
  const realOnly = s.audit.realOnly.map((row) => {
    const computedP = srMcnemarExactP(row.relErrors, row.expErrors);
    return {
      ...row,
      computedP,
      pRelError: srRound3(Math.abs(computedP - row.p) / row.p),
    };
  });
  const postHocComputedP = srMcnemarExactP(s.audit.postHoc.relErrors, s.audit.postHoc.expErrors);
  const postHocDiff = srPercentOf(s.audit.postHoc.relErrors - s.audit.postHoc.expErrors, input.primary.pairsPerArm);
  const postHoc = {
    ...s.audit.postHoc,
    computedDiffPp: postHocDiff,
    computedP: postHocComputedP,
    pRelError: srRound3(Math.abs(postHocComputedP - s.audit.postHoc.p) / s.audit.postHoc.p),
    bracketOk: s.audit.postHoc.ciLow <= s.audit.postHoc.diffPp && s.audit.postHoc.diffPp <= s.audit.postHoc.ciHigh,
  };
  const audit: SrAuditReading = {
    sample,
    discordant: s.audit.discordant.map((row) => ({ ...row })),
    realOnly,
    postHoc,
    sampleResidualMax: Math.max(...sample.map((row) => row.residual)),
    realDiscordantSum: s.audit.discordant.reduce((sum, row) => sum + row.real, 0),
    readDiscordantSum: s.audit.discordant.reduce((sum, row) => sum + row.read, 0),
  };
  return { reader, rewrite, identity, shared, partner, swap, noise, filler, audit };
}

function predictionsReadingOf(input: SrInput): SrPredictionsReading {
  const s = input.secondary;
  const primaryRows = primaryReadingOf(input).rows;
  const pById = indexById(primaryRows) as Record<SrPrimaryRowId, SrPrimaryRowReading>;
  const inputById = indexById(input.primary.rows) as Record<SrPrimaryRowId, SrPrimaryRowInput>;
  const graphitiWrite = pById.graphitiWrite;
  const graphitiCross = pById.graphitiCross;
  const swapMovePp = srPercentOf(s.swap.graphitiOriginalRelErrors - s.swap.graphitiRelErrors, input.primary.pairsPerArm);
  const derivedHeld: Record<string, boolean> = {
    P1: [graphitiCross.computedPctRel <= 10, graphitiWrite.computedDiffPp < 10, graphitiCross.computedDiffPp < 10].every(Boolean),
    P2: [graphitiWrite.computedDiffPp >= 10, (inputById.graphitiWrite.diffCiLow as number) >= 10, graphitiWrite.p < 0.05].every(Boolean),
    P3: [pById.mem0Write.computedDiffPp <= 5, pById.cogneeWrite.computedDiffPp <= 5].every(Boolean),
    P4: s.rewrite.writeAfter >= s.rewrite.writeBefore,
    P5: [s.shared.cogneeSplitRel * 2 >= s.shared.cogneeReadableRel, s.shared.cogneeSplitExp * 2 >= s.shared.cogneeReadableExp].every(Boolean),
    P6: [(107 / input.primary.pairsPerArm) * 100 >= 95, (101 / input.primary.pairsPerArm) * 100 >= 95].every(Boolean),
    P7: swapMovePp < 10,
  };
  const rows = input.predictions.map((row) => ({ id: row.id, held: row.held }));
  let mismatches = 0;
  for (const row of rows) {
    if (derivedHeld[row.id] !== row.held) mismatches += 1;
  }
  return {
    rows,
    rowCount: rows.length,
    heldCount: rows.filter((row) => row.held).length,
    failedCount: rows.filter((row) => !row.held).length,
    derivedHeld,
    mismatches,
    oracleQidRelPct: srPercentOf(107, input.primary.pairsPerArm),
    oracleQidExpPct: srPercentOf(101, input.primary.pairsPerArm),
    swapMovePp,
  };
}

function costReadingOf(input: SrInput): SrCostReading {
  const cost = input.cost;
  const steps = cost.steps.map((step) => ({
    id: step.id,
    calls: step.calls,
    spentUsd: step.spentUsd,
    estimateUsd: step.estimateUsd,
    estimateRatio: step.estimateUsd === null ? null : srRound3(step.spentUsd / step.estimateUsd),
  }));
  const byId = indexById(steps) as Record<SrCostStepId, SrCostStepReading>;
  const callsSum = steps.reduce((sum, step) => sum + step.calls, 0);
  const spentSum = srRound3(steps.reduce((sum, step) => sum + step.spentUsd, 0));
  const replicate = byId.replicate;
  const setup = byId.setup;
  return {
    capUsd: cost.capUsd,
    steps,
    totalCalls: cost.total.calls,
    totalSpentUsd: cost.total.spentUsd,
    callsSum,
    spentSum,
    spentResidualUsd: srRound3(Math.abs(spentSum - cost.total.spentUsd)),
    withinCap: cost.total.spentUsd <= cost.capUsd,
    setupMatchesPilot: setup.calls === input.dataset.probe.pilot.calls,
    replicateAtBound: replicate.estimateUsd !== null && Math.abs(replicate.spentUsd - replicate.estimateUsd * 1.5) <= 1e-9,
    allStepsWithinBound: cost.steps.every((step) => step.estimateUsd === null || step.spentUsd <= step.estimateUsd * 1.5 + 1e-9),
  };
}

function replayReadingOf(input: SrInput): SrReplayReading {
  const episodes = input.replay.episodes;
  const policies = input.replay.policies;
  const isError = (policy: string, episode: SrReplayEpisodeInput): boolean => {
    if (policy === 'phraseKey') return episode.category === 'distinct' || episode.category === 'change';
    if (policy === 'speakerKey') return episode.category === 'shared' || episode.category === 'change';
    if (policy === 'speakerEpisodeKey') return episode.category === 'shared';
    if (policy === 'anchorKey') return episode.category === 'change';
    if (policy === 'anchorTimeKey') return false;
    return episode.category === 'distinct' || (episode.category === 'change' && episode.target === 'oldPartner');
  };
  const policyRows = policies.map((policy) => {
    const errorEpisodes = episodes.filter((episode) => isError(policy, episode)).map((episode) => episode.id);
    return { id: policy, errors: errorEpisodes.length, errorEpisodes };
  });
  const byId = indexById(policyRows) as Record<SrReplayPolicyId, SrReplayPolicyReading>;
  const ablationRows = policyRows.filter((row) => row.id !== 'anchorTimeKey');
  const signatures = new Set(policyRows.map((row) => row.errorEpisodes.join(',')));
  return {
    episodes: episodes.length,
    categoryCounts: {
      distinct: episodes.filter((episode) => episode.category === 'distinct').length,
      shared: episodes.filter((episode) => episode.category === 'shared').length,
      change: episodes.filter((episode) => episode.category === 'change').length,
    },
    relationCount: new Set(episodes.map((episode) => episode.relation)).size,
    policies: policyRows,
    policyCount: policyRows.length,
    fullErrors: byId.anchorTimeKey.errors,
    ablationMinErrors: Math.min(...ablationRows.map((row) => row.errors)),
    ablationMaxErrors: Math.max(...ablationRows.map((row) => row.errors)),
    uniqueSignatures: signatures.size,
  };
}

export function buildSpeakerRelativeMergeGate(rawInput: unknown): SrRecord {
  validateSpeakerRelativeMergeInput(rawInput);
  const input = rawInput;
  const t = input.thresholds;
  const corpus = corpusReadingOf(input);
  const grouping = groupingReadingOf(input);
  const locomo = locomoReadingOf(input);
  const probe = probeReadingOf(input);
  const protocol = protocolReadingOf(input);
  const primary = primaryReadingOf(input);
  const secondary = secondaryReadingOf(input);
  const predictions = predictionsReadingOf(input);
  const cost = costReadingOf(input);
  const replay = replayReadingOf(input);
  const probeSets = indexById(probe.sets) as Record<(typeof SR_SET_IDS)[number], SrProbeSetReading>;
  const settingCountsOk =
    probe.sets.length === 4 &&
    probeSets.swap.runs === 120 &&
    probeSets.replicate.runs === 240 &&
    probeSets.modelFiller.runs === 40;
  const write = input.primary.discordance.write;
  const cross = input.primary.discordance.cross;
  const discordanceResidual = {
    write: Math.abs(write.compared - primary.summary.writeDiscordantComputed) +
      Math.abs(write.againstRelative - primary.summary.writeAgainstComputed) +
      Math.abs(write.explicitOnly - primary.summary.writeExplicitComputed),
    cross: Math.abs(cross.compared - primary.summary.crossDiscordantComputed) +
      Math.abs(cross.againstRelative - primary.summary.crossAgainstComputed) +
      Math.abs(cross.explicitOnly - primary.summary.crossExplicitComputed),
  };
  const discordance = {
    writeComputed: primary.summary.writeDiscordantComputed,
    crossComputed: primary.summary.crossDiscordantComputed,
    writeResidual: discordanceResidual.write,
    crossResidual: discordanceResidual.cross,
    reconciles:
      input.primary.discordance.write.compared === primary.summary.writeDiscordantComputed &&
      input.primary.discordance.write.againstRelative === primary.summary.writeAgainstComputed &&
      input.primary.discordance.write.explicitOnly === primary.summary.writeExplicitComputed &&
      input.primary.discordance.cross.compared === primary.summary.crossDiscordantComputed &&
      input.primary.discordance.cross.againstRelative === primary.summary.crossAgainstComputed &&
      input.primary.discordance.cross.explicitOnly === primary.summary.crossExplicitComputed,
  };
  const reading: SrReading = {
    corpus,
    grouping,
    locomo,
    probe,
    protocol,
    primary,
    reader: secondary.reader,
    rewrite: secondary.rewrite,
    identity: secondary.identity,
    shared: secondary.shared,
    partner: secondary.partner,
    swap: secondary.swap,
    noise: secondary.noise,
    filler: secondary.filler,
    audit: secondary.audit,
    discordance,
    predictions,
    cost,
    replay,
  };
  const ps = primary.summary;
  const auditSampleById = indexById(secondary.audit.sample) as Record<'graphiti' | 'cognee' | 'mem0', SrAuditSampleReading>;
  const realOnlyById = indexById(secondary.audit.realOnly) as Record<'mem0' | 'cognee', SrAuditRealOnlyReading>;
  const cores: Record<keyof SrVerdictCore, boolean> = {
    corpusCensusReconciles:
      corpus.kindCount === t.kindCount &&
      corpus.censusRows.length === t.censusRowCount &&
      corpus.mentionCount === t.corpusMentions &&
      corpus.pluralCount === t.pluralMentions &&
      corpus.singularCount === t.singularMentions &&
      corpus.released2018Count === t.released2018Mentions &&
      corpus.allThreeMatchesSum &&
      corpus.singularMatchesDifference &&
      corpus.contextDependentSharePct >= t.minContextDependentSharePct &&
      corpus.speakerRefPct >= t.minSpeakerSingularPct &&
      corpus.maxShareResidualPp <= t.maxCorpusShareResidualPp,
    groupingPrecisionRisesWithSpeaker:
      grouping.rows.length === t.groupingRowCount &&
      grouping.phrasePrecisionPct >= t.minPhrasePrecisionPct &&
      grouping.speakerPrecisionPct >= t.minSpeakerPrecisionPct &&
      grouping.episodePrecisionPct >= t.minEpisodePrecisionPct &&
      grouping.parentSpeakerPrecisionPct >= t.minParentSpeakerPrecisionPct &&
      grouping.speakerLift >= t.minSpeakerLift &&
      grouping.droppedPairs === t.expectedDroppedPairs &&
      grouping.maxResidualPp <= t.maxGroupingResidualPp,
    locomoRelativePatternHolds:
      locomo.conversations === t.locomoConversations &&
      locomo.turns === t.locomoTurns &&
      locomo.myRelationTurns === t.locomoMyRelationTurns &&
      locomo.computedSharePct >= t.minLocomoSharePct &&
      locomo.sharedRelationConversations >= t.minLocomoSharedConversations &&
      locomo.temporalQuestions === t.locomoTemporalQuestions &&
      locomo.temporalNeedDay >= t.minLocomoTemporalNeedDay &&
      locomo.computedTemporalNeedPct >= t.minLocomoTemporalPct &&
      locomo.shareResidualPp <= t.maxLocomoResidualPp &&
      locomo.temporalResidualPp <= t.maxLocomoResidualPp,
    probeSetsRoundTrip:
      probe.categoryCount === 3 &&
      probe.baseTotal === t.expectedBaseHistories &&
      probe.historyTotal === t.expectedHistoryTotal &&
      probe.wordings === t.expectedWordings &&
      probe.questionFormCount === t.expectedQuestionForms &&
      probe.fakeSystemCount === t.expectedFakeSystems &&
      probe.fakeChecksOk &&
      probe.mainRuns === t.expectedMainRuns &&
      probe.mainRejected === t.expectedMainRejected &&
      probe.pilot.baseHistories * 2 === t.expectedPilotHistories &&
      probe.pilot.runs === t.expectedPilotRuns &&
      probe.pilot.declaredRuns === probe.pilot.runs &&
      probe.pilot.paidArms === t.expectedPilotPaidArms &&
      probe.pilot.fakeSystems === t.expectedFakeSystems &&
      probe.pilot.calls === t.expectedPilotCalls &&
      settingCountsOk,
    primaryTableCountsRoundTrip:
      ps.rowCount === t.primaryRowCount &&
      input.primary.pairsPerArm === t.pairsPerArm &&
      ps.maxPctResidualPp <= t.maxTable7ResidualPp &&
      ps.maxCiResidualPp <= t.maxTable7ResidualPp &&
      ps.maxDiffResidualPp <= t.maxTable7ResidualPp &&
      ps.maxPRelError <= t.maxPrimaryPRelError &&
      ps.bracketFailures === 0 &&
      ps.missingIntervalCount === 1 &&
      primary.rows.every((row) => row.bMinusCMatches),
    graphitiEffectExceedsMid:
      ps.graphitiWriteDiffPp >= t.minGraphitiWriteDiffPp &&
      ps.graphitiWriteCiLowPp >= t.minGraphitiWriteCiLowPp &&
      ps.graphitiCrossDiffPp >= t.minGraphitiCrossDiffPp &&
      ps.graphitiCrossCiLowPp >= t.minGraphitiCrossCiLowPp &&
      ps.otherRegisteredMaxCiLowPp <= t.maxOtherRegisteredCiLowPp,
    primarySignificancePattern:
      ps.significantCount === t.minSignificantPrimaryTests &&
      ps.holmSignificantCount === t.minHolmSignificantTests &&
      ps.primaryPValues.length === t.primaryTestCount &&
      ps.systemWriteDiscordant.graphiti === 38 &&
      ps.systemWriteDiscordant.cognee === 17 &&
      ps.systemWriteDiscordant.mem0 === 8 &&
      ps.systemCrossDiscordant.graphiti === 24 &&
      ps.systemCrossDiscordant.cognee === 9 &&
      ps.systemCrossDiscordant.mem0 === 5 &&
      ps.systemWriteDiscordant.graphiti + ps.systemWriteDiscordant.cognee + ps.systemWriteDiscordant.mem0 === 63 &&
      ps.systemCrossDiscordant.graphiti + ps.systemCrossDiscordant.cognee + ps.systemCrossDiscordant.mem0 === 38,
    wordingTwinsAllRaiseMerges:
      ps.wordingRows === t.minWordingOutcomeRows &&
      ps.relativeHigherRows === ps.wordingRows &&
      ps.maxExplicitErrors <= t.maxExplicitErrorsPerCell &&
      ps.minRelativeErrors >= t.minRelativeErrorsPerCell,
    readerShareIsMeasured:
      secondary.reader.wholeRel <= t.maxReaderWholeRelErrors &&
      secondary.reader.wholeRel === 8 &&
      secondary.reader.top10 <= t.maxReaderTop10Errors &&
      secondary.reader.top10 === 2 &&
      secondary.reader.oracle <= t.maxReaderOracleErrors &&
      secondary.reader.oracle === 0 &&
      secondary.reader.wholeMatchesPrimary &&
      secondary.reader.top10MatchesPrimary &&
      secondary.reader.oracleMatchesPrimary &&
      secondary.reader.wholeDiffPp === 6.7,
    rewriteNarrowsGapExploratory:
      secondary.rewrite.writeBefore === t.rewriteMem0Before &&
      secondary.rewrite.writeAfter === t.rewriteMem0After &&
      secondary.rewrite.writeBefore - secondary.rewrite.writeAfter === 4 &&
      secondary.rewrite.writeImproved === t.rewriteImproved &&
      secondary.rewrite.writeWorsened === t.rewriteWorsened &&
      srRelClose(secondary.rewrite.computedWriteP, secondary.rewrite.writeP) &&
      secondary.rewrite.writeP >= t.minRewritePValue &&
      secondary.rewrite.crossP >= t.minRewritePValue &&
      srRelClose(secondary.rewrite.computedCrossP, secondary.rewrite.crossP) &&
      secondary.rewrite.crossBefore === 5 &&
      secondary.rewrite.crossAfter === 1 &&
      secondary.rewrite.crossImproved === 5 &&
      secondary.rewrite.crossWorsened === 1 &&
      secondary.rewrite.explicitAfter > secondary.rewrite.explicitBefore &&
      secondary.rewrite.gapNarrowPp >= t.minGapNarrowPp,
    identityUnderstatesMerges:
      secondary.identity.totalAnswers === t.identityTotal &&
      secondary.identity.yesAnswers <= t.maxIdentityYes &&
      secondary.identity.flaggedMerged === t.expectedFlaggedMerged &&
      secondary.identity.flaggedSum === secondary.identity.flaggedMerged &&
      secondary.identity.flaggedRight === t.flaggedIdentityRight &&
      secondary.identity.flaggedUnknown === t.flaggedIdentityUnknown &&
      secondary.identity.flaggedYes <= t.maxFlaggedIdentityYes &&
      secondary.identity.graphitiAbstainRel >= t.minGraphitiIdentityAbstainRel &&
      secondary.identity.graphitiAbstainExp >= t.minGraphitiIdentityAbstainExp &&
      secondary.identity.graphitiCorrectExp === t.graphitiIdentityCorrectExp &&
      secondary.identity.graphitiCorrectRel === t.graphitiIdentityCorrectRel &&
      secondary.identity.graphitiAccuracyDropPp === 32,
    sharedReferentSplitsInStore:
      secondary.shared.cogneeSplitRel === t.cogneeC3RelReadable &&
      secondary.shared.cogneeReadableRel === t.cogneeC3RelReadable &&
      secondary.shared.cogneeSplitExp === t.cogneeC3ExpReadable &&
      secondary.shared.cogneeReadableExp === t.cogneeC3ExpReadable &&
      secondary.shared.cogneeSplitTotal === 55 &&
      secondary.shared.questionsPerWording === t.c3PerWording &&
      secondary.shared.answerMin >= t.minCogneeC3Answer &&
      secondary.shared.answerMax <= t.maxCogneeC3Answer &&
      secondary.shared.qxGapPp >= t.minC3QxGapPp,
    partnerChangeHandled:
      secondary.partner.baseHistories === t.c4BaseHistories &&
      secondary.partner.questionsPerWording === t.c4QuestionsPerWording &&
      secondary.partner.computedQuestions === secondary.partner.questionsPerWording &&
      secondary.partner.graphitiEarlierRel <= t.maxGraphitiC4Earlier &&
      secondary.partner.graphitiEarlierExp <= t.maxGraphitiC4Earlier &&
      secondary.partner.mem0EarlierRel >= t.minMem0C4EarlierRel &&
      secondary.partner.mem0EarlierExp >= t.minMem0C4EarlierExp &&
      secondary.partner.mem0AnswerMin >= t.minMem0C4Answer &&
      secondary.partner.mem0AnswerMax <= t.maxMem0C4Answer,
    registeredPredictionsSplit:
      predictions.rowCount === t.predictionsTotal &&
      predictions.heldCount === t.expectedPredictionHeld &&
      predictions.failedCount === t.expectedPredictionFailed &&
      predictions.mismatches <= t.maxPredictionResidual &&
      predictions.oracleQidRelPct < t.minOracleQidPct &&
      predictions.oracleQidExpPct < t.minOracleQidPct &&
      predictions.swapMovePp < t.maxSwapMovePp &&
      predictions.derivedHeld['P2'] === true &&
      predictions.derivedHeld['P5'] === true &&
      predictions.derivedHeld['P7'] === true,
    noiseBoundsHold:
      secondary.noise.rowCount === t.noiseRows &&
      secondary.noise.rows.every((row) => row.total === t.noiseHistoriesPerRow) &&
      secondary.noise.changedTotal === t.expectedNoiseChangedTotal &&
      secondary.noise.minChangedPct >= t.minNoiseSharePct &&
      secondary.noise.maxChangedPct <= t.maxNoiseSharePct &&
      secondary.noise.allReplicateHigher,
    fillerStyleDirectionHolds:
      secondary.filler.pairs === t.fillerPairs &&
      secondary.filler.model.writeRel <= t.maxModelFillerWriteRel &&
      secondary.filler.code.writeRel >= t.minCodeFillerWriteRel &&
      secondary.filler.modelWriteHigher &&
      secondary.filler.modelCrossHigher &&
      secondary.filler.codeWriteHigher &&
      secondary.filler.codeCrossHigher &&
      secondary.filler.modelNotLarger,
    auditDiscountsReaderFalsePositives:
      secondary.audit.sample.every((row) => row.sampled === t.auditSampleSize) &&
      secondary.audit.sampleResidualMax <= 3 &&
      auditSampleById.graphiti.real >= t.minAuditRealGraphiti &&
      auditSampleById.cognee.real >= t.minAuditRealCognee &&
      auditSampleById.mem0.real >= t.minAuditRealMem0 &&
      secondary.audit.readDiscordantSum === 25 &&
      secondary.audit.realDiscordantSum === 22 &&
      secondary.audit.realOnly.every((row) => srRelClose(row.computedP, row.p)) &&
      realOnlyById.mem0.relErrors === 7 &&
      realOnlyById.cognee.relErrors === 15 &&
      secondary.audit.postHoc.relErrors >= t.minPostHocGraphitiRel &&
      secondary.audit.postHoc.relErrors === 29 &&
      secondary.audit.postHoc.expErrors === 0 &&
      secondary.audit.postHoc.computedDiffPp === 24.2 &&
      secondary.audit.postHoc.bracketOk &&
      srRelClose(secondary.audit.postHoc.computedP, secondary.audit.postHoc.p),
    discordantComparisonsConsistent:
      discordance.reconciles &&
      input.primary.discordance.write.compared === t.expectedWriteDiscordant &&
      input.primary.discordance.write.againstRelative === t.expectedWriteAgainstRelative &&
      input.primary.discordance.write.explicitOnly === t.expectedWriteExplicitOnly &&
      input.primary.discordance.cross.compared === t.expectedCrossDiscordant &&
      input.primary.discordance.cross.againstRelative === t.expectedCrossAgainstRelative &&
      input.primary.discordance.cross.explicitOnly === t.expectedCrossExplicitOnly &&
      input.primary.discordance.write.distinctBaseHistories >= 49 &&
      input.primary.discordance.cross.distinctBaseHistories >= 32,
    protocolConfigurationPinned:
      protocol.configOk &&
      protocol.versionsOk &&
      protocol.flagsOk &&
      protocol.armCount === t.protocolPaidArms &&
      protocol.fakeSystemCount === t.protocolFakeSystems &&
      protocol.questionFormCount === t.protocolQuestionForms &&
      protocol.resamplesOk &&
      protocol.midOk &&
      protocol.testsOk &&
      input.protocol.minImportantDiffPp === 10,
    costLedgerCloses:
      cost.callsSum === cost.totalCalls &&
      cost.totalCalls === t.expectedTotalCalls &&
      cost.spentResidualUsd <= t.maxCostResidualUsd &&
      cost.withinCap &&
      cost.capUsd === t.costCapUsd &&
      cost.setupMatchesPilot &&
      cost.replicateAtBound &&
      cost.allStepsWithinBound,
    replaySeparatesMergePolicies:
      replay.episodes === t.replayEpisodes &&
      replay.categoryCounts.distinct === t.replayDistinct &&
      replay.categoryCounts.shared === t.replayShared &&
      replay.categoryCounts.change === t.replayChange &&
      replay.policyCount === t.replayPolicyCount &&
      replay.fullErrors <= t.maxReplayFullErrors &&
      replay.ablationMinErrors >= t.minReplayAblationErrors &&
      replay.ablationMaxErrors <= t.maxReplayAblationErrors &&
      replay.ablationMaxErrors === t.maxReplayAblationErrors &&
      replay.uniqueSignatures >= t.minReplayUniqueSignatures &&
      replay.uniqueSignatures === replay.policyCount,
  };
  const verdict: SrVerdict = {
    ...cores,
    replicationVerified: Object.values(cores).every(Boolean),
  };
  return {
    schema: SPEAKER_RELATIVE_MERGE_GATE_SCHEMA,
    metric: SPEAKER_RELATIVE_MERGE_GATE_METRIC,
    source: input.source,
    reading,
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'arithmetic-recompute',
        status: 'comparable',
        reason: 'recomputes counts, shares, Wilson intervals, exact McNemar p-values, audit discounts, cost sums and 12-episode policy errors from the committed fixture; no model or generator call',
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
        reason: 'the 12-episode merge replay is a deterministic synthetic keying state machine, not a run of Graphiti, Cognee or Mem0',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 12-episode replay is a deterministic synthetic keying state machine, not the paper probe histories or a run of Graphiti, Cognee or Mem0.',
      'Published numbers live only in reference; the gate recomputes arithmetic and invariants and never presents the paper as a microglia leaderboard score.',
      'The probe histories are synthetic short three-session conversations with code-written filler; model-written filler keeps the direction on 20 pairs but with smaller counts.',
      'The whole wording change is measured: the explicit twin removes the possessive and adds owner names and repetition, so the effect is not attributed to the possessive alone.',
      'Between 6 and 13 percent of histories change outcome on a rerun, the store reader is approximate, and the registered human scorer check is replaced by agreement with a model labeller.',
    ],
  };
}

export function checkSpeakerRelativeMergeGate(record: unknown, input: unknown): SrRecord {
  const validated = buildSpeakerRelativeMergeGate(input);
  if (!isObject(record) || record['schema'] !== validated.schema) {
    throw new RangeError(`record schema mismatch: expected ${validated.schema}`);
  }
  if (JSON.stringify(record) !== JSON.stringify(validated)) {
    throw new RangeError('record drifted from the fixture recompute');
  }
  return validated;
}

const SR_VERDICT_LINES: readonly { readonly key: keyof SrVerdictCore; readonly label: string }[] = [
  { key: 'corpusCensusReconciles', label: 'corpus census sums and shares reconcile' },
  { key: 'groupingPrecisionRisesWithSpeaker', label: 'speaker key lifts grouping precision' },
  { key: 'locomoRelativePatternHolds', label: 'locomo relative pattern reconciles' },
  { key: 'probeSetsRoundTrip', label: 'probe sets and fake systems round trip' },
  { key: 'primaryTableCountsRoundTrip', label: 'primary table arithmetic round trips' },
  { key: 'graphitiEffectExceedsMid', label: 'graphiti effect exceeds important difference' },
  { key: 'primarySignificancePattern', label: 'primary significance pattern holds' },
  { key: 'wordingTwinsAllRaiseMerges', label: 'wording twins raise merges in every system' },
  { key: 'readerShareIsMeasured', label: 'reader share is measured not assumed' },
  { key: 'rewriteNarrowsGapExploratory', label: 'rewrite narrows gap without significance' },
  { key: 'identityUnderstatesMerges', label: 'identity questions understate merges' },
  { key: 'sharedReferentSplitsInStore', label: 'shared referent splits in cognee store' },
  { key: 'partnerChangeHandled', label: 'partner change handled in order' },
  { key: 'registeredPredictionsSplit', label: 'registered predictions split four to three' },
  { key: 'noiseBoundsHold', label: 'run to run noise stays bounded' },
  { key: 'fillerStyleDirectionHolds', label: 'filler style preserves direction' },
  { key: 'auditDiscountsReaderFalsePositives', label: 'audit discount reproduces real only counts' },
  { key: 'discordantComparisonsConsistent', label: 'discordant comparisons reconcile' },
  { key: 'protocolConfigurationPinned', label: 'protocol configuration is pinned' },
  { key: 'costLedgerCloses', label: 'cost ledger closes under cap' },
  { key: 'replaySeparatesMergePolicies', label: 'replay separates merge policies' },
];

export function speakerRelativeMergeGateLines(record: SrRecord): string[] {
  const lines: string[] = [];
  lines.push(`metric: ${record.metric}`);
  lines.push(`corpus: mentions=${record.reading.corpus.mentionCount} contextShare=${record.reading.corpus.contextDependentSharePct} speakerRef=${record.reading.corpus.speakerRefPct} residual=${record.reading.corpus.maxShareResidualPp}`);
  lines.push(`grouping: phrase=${record.reading.grouping.phrasePrecisionPct} speaker=${record.reading.grouping.speakerPrecisionPct} episode=${record.reading.grouping.episodePrecisionPct} lift=${record.reading.grouping.speakerLift} dropped=${record.reading.grouping.droppedPairs}`);
  lines.push(`locomo: turns=${record.reading.locomo.turns} myRelation=${record.reading.locomo.computedSharePct} shared=${record.reading.locomo.sharedRelationConversations} temporal=${record.reading.locomo.computedTemporalNeedPct}`);
  lines.push(`probe: bases=${record.reading.probe.baseTotal} histories=${record.reading.probe.historyTotal} mainRuns=${record.reading.probe.mainRuns} pilotRuns=${record.reading.probe.pilot.runs} rejected=${record.reading.probe.mainRejected}`);
  lines.push(`primary: rows=${record.reading.primary.summary.rowCount} significant=${record.reading.primary.summary.significantCount} holm=${record.reading.primary.summary.holmSignificantCount} graphitiWrite=${record.reading.primary.summary.graphitiWriteDiffPp} graphitiCross=${record.reading.primary.summary.graphitiCrossDiffPp}`);
  lines.push(`wording: rows=${record.reading.primary.summary.wordingRows} maxExplicit=${record.reading.primary.summary.maxExplicitErrors} minRelative=${record.reading.primary.summary.minRelativeErrors}`);
  lines.push(`secondary: rewriteGap=${record.reading.rewrite.gapBeforePp}->${record.reading.rewrite.gapAfterPp} identityYes=${record.reading.identity.yesAnswers}/${record.reading.identity.totalAnswers} flagged=${record.reading.identity.flaggedMerged} c3Split=${record.reading.shared.cogneeSplitTotal}/${record.reading.shared.cogneeReadableTotal}`);
  lines.push(`audit: sampleResidual=${record.reading.audit.sampleResidualMax} postHoc=${record.reading.audit.postHoc.relErrors} noise=${record.reading.noise.minChangedPct}-${record.reading.noise.maxChangedPct} filler=${record.reading.filler.model.writeRel}vs${record.reading.filler.code.writeRel}`);
  lines.push(`protocol: config=${record.reading.protocol.configOk} arms=${record.reading.protocol.armCount} fakes=${record.reading.protocol.fakeSystemCount} tests=${record.reading.protocol.primaryTests} resamples=${record.reading.protocol.bootstrapResamples}`);
  lines.push(`cost: calls=${record.reading.cost.totalCalls} spent=${record.reading.cost.totalSpentUsd} residual=${record.reading.cost.spentResidualUsd}`);
  lines.push(`replay: episodes=${record.reading.replay.episodes} policies=${record.reading.replay.policyCount} fullErrors=${record.reading.replay.fullErrors} ablation=${record.reading.replay.ablationMinErrors}-${record.reading.replay.ablationMaxErrors}`);
  for (const entry of SR_VERDICT_LINES) lines.push(`${entry.label}: ${record.verdict[entry.key]}`);
  lines.push(`replication verified: ${record.verdict.replicationVerified ? 'true' : 'FALSIFIED'}`);
  return lines;
}

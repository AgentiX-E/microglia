/**
 * R353 — experience rot: memories about a changed interface turn an experienced agent
 * from better than a novice into worse than one, and which verification recovers it.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked a stale precedent, R350 exposed a write-time
 * screening blind spot, R351 measured relationship-specific interference and R352 routed
 * read breadth across substrates. arXiv 2611.20922v1 (Experience Rot: Experienced Agents
 * Fail Where Novices Succeed) adds the *silent interface change* axis. Tools are exposed
 * as typed MCP-style definitions and a service changes one interface detail without an
 * error: unknown fields are ignored and integers change meaning. An agent with out-of-date
 * experience copies its earlier call instead of reading the current definition: it fails
 * on most tasks while a novice succeeds, then reports success. Under incomplete docs,
 * valid experience lifts success from 0.63 to 1.00 while out-of-date experience drops it
 * to 0.23. The failure appears in conversation history, memory files, retrieved notes and
 * skills, grows with the amount of experience, and survives naive remedies: a version
 * notice or a system-prompt instruction to read docs barely helps (0.50 / 0.29 against a
 * 0.46 baseline). What recovers it is placing current docs in the task message (0.99 at
 * 2.9 calls), forcing verify-and-correct (0.91 at 6.5 calls), or returning the stored
 * object from the write (0.79; 59 of 77 remaining failures already saw the wrong state and
 * did not rewrite). Reading back after the write is the decoder: 94/97 stale writes that
 * read back recover, 183/184 stale writes that do not read back fail, and the one model
 * that reads back after every write is the only one that does not rot.
 *
 * ## Mechanism held by this gate
 *
 *   main          = reported head-line table by documentation and change class; cost,
 *                   drop below no-experience, lookup collapse and false completion
 *   changes       = copying old usage by whether the change is visible in the definition
 *   stores        = cost by memory form and the two mitigation variants
 *   experience    = cost by amount and author of earlier tasks; handwritten masking
 *   pathways      = stale-write path counts and readback conditional recovery
 *   remedies      = naive and targeted additions; stored-object feedback
 *   models        = per-model immunity and remedy robustness
 *   prereg        = preregistered directional predictions and disclosed null contrasts
 *   demo          = deterministic interface-drift replay over synthetic neutral episodes
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture
 * whose serialized bytes leak a domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';

export const EXPERIENCE_ROT_GATE_SCHEMA = 'microglia.experience-rot-gate/1';
export const EXPERIENCE_ROT_GATE_METRIC = 'experience-rot@mcp@1';

export const MAIN_IDS = [
  'incompleteMeaning',
  'completeUntyped',
  'completeTyped',
  'completeMeaning',
] as const;
export type MainId = (typeof MAIN_IDS)[number];

export const STORE_IDS = [
  'conversation',
  'memoryFile',
  'retrievedMemory',
  'skill',
  'memoryFileVersionTag',
  'memoryFileCurrentDocs',
] as const;
export type StoreId = (typeof STORE_IDS)[number];

export const EXPERIENCE_IDS = [
  'ownOne',
  'handwrittenWithReadback',
  'handwrittenNoReadback',
  'earlierOne',
  'earlierThree',
  'earlierTen',
] as const;
export type ExperienceId = (typeof EXPERIENCE_IDS)[number];

export const REMEDY_IDS = [
  'nothing',
  'docsInTaskMessage',
  'docsInToolDescription',
  'docsInSystemPrompt',
  'versionPlusNotice',
  'instructReadDocs',
  'instructVerifyCorrect',
] as const;
export type RemedyId = (typeof REMEDY_IDS)[number];

export const CHANGE_IDS = [
  'untypedField',
  'untypedStructure',
  'untypedValue',
  'typedField',
  'typedStructure',
  'typedValue',
  'meaningPriority',
  'meaningWeekday',
  'meaningReplyDefault',
] as const;
export type ChangeId = (typeof CHANGE_IDS)[number];

export const MODEL_NAMES = ['glm', 'muse', 'deepseek', 'minimax', 'qwen38', 'inkling'] as const;
export type RotModelName = (typeof MODEL_NAMES)[number];

export const POLICY_NAMES = [
  'naiveReuse',
  'interfaceCheck',
  'verifyBeforeReply',
  'versionGate',
] as const;
export type DriftPolicy = (typeof POLICY_NAMES)[number];

export const DRIFT_EXPERIENCES = ['none', 'valid', 'outdated'] as const;
export type DriftExperience = (typeof DRIFT_EXPERIENCES)[number];

export const PREREG_EXPECTED_ROWS = 21;

export type ExperienceRotThresholds = {
  readonly minIncompleteDrop: number;
  readonly minValidGain: number;
  readonly maxExperiencedLookup: number;
  readonly minNoviceLookup: number;
  readonly minLookupGap: number;
  readonly minStaleOldUsage: number;
  readonly minIncompleteOldUsage: number;
  readonly minDefinitionVisibilityGap: number;
  readonly minFalseCompletion: number;
  readonly minOverallFalseCompletion: number;
  readonly minNoReadbackFailure: number;
  readonly minReadbackRecovery: number;
  readonly minStoreCost: number;
  readonly minStoreValid: number;
  readonly maxStoreNone: number;
  readonly minContentRight: number;
  readonly maxCurrentDocsCostShare: number;
  readonly minExperienceCostStep: number;
  readonly minExperienceOutdatedDrop: number;
  readonly maxExperienceLookup: number;
  readonly minHandwrittenCostRatio: number;
  readonly maxHandwrittenCostRatio: number;
  readonly minReadbackCostMultiplier: number;
  readonly minOutdatedRescue: number;
  readonly maxNaiveRemedySuccess: number;
  readonly maxNoticeGain: number;
  readonly minInstructReadDrop: number;
  readonly minTargetRemedySuccess: number;
  readonly minVerifySuccess: number;
  readonly minVerifyReadback: number;
  readonly minVerifyCallPremium: number;
  readonly minStoredSuccess: number;
  readonly minStoredGain: number;
  readonly minExplicitSuccess: number;
  readonly minImmuneReadback: number;
  readonly minImmuneOutdated: number;
  readonly maxOtherReadback: number;
  readonly maxOtherOutdated: number;
  readonly minModelDocsSuccess: number;
  readonly minModelVerifySuccess: number;
  readonly minGateSuccessPct: number;
  readonly maxGateMeanCalls: number;
  readonly maxFreshGateCalls: number;
  readonly maxNaiveDemoSuccessPct: number;
  readonly maxInterfaceDemoSuccessPct: number;
  readonly minGateCallSaving: number;
};

export type MainRow = {
  readonly id: MainId;
  readonly docMode: 'complete' | 'incomplete';
  readonly changeClass: 'visible' | 'meaning';
  readonly none: number;
  readonly valid: number;
  readonly outdated: number;
  readonly lookupNone: number;
  readonly lookupOutdated: number;
  readonly oldUsage: number;
  readonly readback: number;
};

export type FailedRunsBlock = { readonly reportedDone: number; readonly failedRuns: number };

export type MainInput = {
  readonly rows: readonly MainRow[];
  readonly failedRuns: { readonly complete: FailedRunsBlock; readonly incomplete: FailedRunsBlock };
};

export type StoreRow = {
  readonly id: StoreId;
  readonly none: number | null;
  readonly valid: number;
  readonly outdated: number;
  readonly lookupOutdated: number;
  readonly oldUsage: number;
  readonly contentRight: number;
};

export type ExperienceRow = {
  readonly id: ExperienceId;
  readonly valid: number;
  readonly outdated: number;
  readonly lookup: number;
  readonly readback?: number;
};

export type PathwayRow = {
  readonly path: string;
  readonly count: number;
  readonly outcome: 'success' | 'failure';
};

export type PathwaysInput = {
  readonly totalRuns: number;
  readonly unclassified: number;
  readonly staleNoReadback: { readonly fail: number; readonly of: number };
  readonly staleReadback: { readonly success: number; readonly of: number };
  readonly rows: readonly PathwayRow[];
};

export type RemedyRow = {
  readonly id: RemedyId;
  readonly success: number;
  readonly lookup: number;
  readonly oldUsage: number;
  readonly readback: number;
  readonly calls: number;
};

export type StoredReturnInput = {
  readonly success: number;
  readonly validSuccess: number;
  readonly validCalls: number;
  readonly calls: number;
  readonly readback: number;
  readonly failures: number;
  readonly sawWrongState: number;
  readonly baselineRerun: number;
};

export type ValidExperienceInput = {
  readonly success: number;
  readonly calls: number;
  readonly incompleteCalls: number;
};

export type ChangeRow = {
  readonly id: ChangeId;
  readonly changeClass: 'untyped' | 'typed' | 'meaning';
  readonly none: number;
  readonly valid: number;
  readonly outdated: number;
  readonly lookupNone: number;
  readonly oldUsage: number;
};

export type RotModelRow = {
  readonly name: RotModelName;
  readonly none: number;
  readonly valid: number;
  readonly outdated: number;
  readonly oldUsage: number;
  readonly readback: number;
  readonly docsInTask: number;
  readonly verify: number;
};

export type PreregExpect = 'positive' | 'negative' | 'belowBound';

export type PreregRow = {
  readonly id: string;
  readonly group: string;
  readonly kind: 'directional' | 'null';
  readonly expect?: PreregExpect;
  readonly bound?: number;
  readonly estimate: number;
  readonly se: number;
};

export type DriftEpisode = {
  readonly id: string;
  readonly experience: DriftExperience;
  readonly stamped: boolean;
  readonly docsComplete: boolean;
  readonly hiddenMeaning: boolean;
};

export type DriftOutcome = {
  readonly success: boolean;
  readonly lookups: number;
  readonly calls: number;
  readonly staleWrite: boolean;
};

export type DriftPolicyReading = {
  readonly successPct: number;
  readonly meanCalls: number;
  readonly freshLookupPct: number;
  readonly freshCalls: number;
};

export type ExperienceRotInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: ExperienceRotThresholds;
  readonly main: MainInput;
  readonly stores: readonly StoreRow[];
  readonly experience: readonly ExperienceRow[];
  readonly pathways: PathwaysInput;
  readonly remedies: readonly RemedyRow[];
  readonly storedReturn: StoredReturnInput;
  readonly validExperience: ValidExperienceInput;
  readonly changes: readonly ChangeRow[];
  readonly models: readonly RotModelRow[];
  readonly prereg: readonly PreregRow[];
  readonly demo: { readonly episodes: readonly DriftEpisode[] };
  readonly notes: readonly string[];
};

export type MainReading = {
  readonly rows: Record<MainId, { readonly cost: number; readonly drop: number }>;
  readonly incompleteDrop: number;
  readonly validGain: number;
  readonly noviceLookupMin: number;
  readonly experiencedLookupMax: number;
  readonly lookupGap: number;
  readonly staleOldUsageMin: number;
  readonly incompleteOldUsage: number;
  readonly falseCompletion: {
    readonly completePct: number;
    readonly incompletePct: number;
    readonly overallPct: number;
  };
};

export type ChangeClassReading = {
  readonly oldUsageMean: number;
  readonly costMean: number;
  readonly lookupMean: number;
};

export type ChangesReading = {
  readonly untyped: ChangeClassReading;
  readonly typed: ChangeClassReading;
  readonly meaning: ChangeClassReading;
  readonly visibilityOldUsageGap: number;
  readonly visibilityCostGap: number;
  readonly replyDefault: { readonly none: number; readonly cost: number; readonly oldUsage: number };
};

export type StoresReading = {
  readonly costs: Record<StoreId, number>;
  readonly baseMinCost: number;
  readonly baseMinValid: number;
  readonly baseMaxNone: number;
  readonly minContentRight: number;
  readonly memoryFileCost: number;
  readonly versionTagCost: number;
  readonly currentDocsCost: number;
  readonly docsCostShare: number;
};

export type ExperienceReading = {
  readonly earlierCosts: readonly number[];
  readonly earlierCostSteps: readonly number[];
  readonly earlierOutdated: readonly number[];
  readonly earlierOutdatedDrops: readonly number[];
  readonly earlierLookups: readonly number[];
  readonly costMonotone: boolean;
  readonly outdatedMonotone: boolean;
  readonly lookupNonIncreasing: boolean;
  readonly ownCost: number;
  readonly ownOutdated: number;
  readonly handWithCost: number;
  readonly handWithOutdated: number;
  readonly handWithReadback: number;
  readonly handNoCost: number;
  readonly handNoReadback: number;
  readonly handCostRatio: number;
  readonly readbackMultiplier: number;
};

export type PathwaysReading = {
  readonly staleNoReadbackFailRate: number;
  readonly staleReadbackRecovery: number;
  readonly staleNoReadbackShare: number;
  readonly staleReadbackShare: number;
};

export type RemediesReading = {
  readonly baselineSuccess: number;
  readonly baselineCalls: number;
  readonly naiveMaxSuccess: number;
  readonly noticeGain: number;
  readonly instructReadDelta: number;
  readonly docsTaskSuccess: number;
  readonly docsTaskCalls: number;
  readonly verifySuccess: number;
  readonly verifyReadback: number;
  readonly verifyCallRatio: number;
  readonly storedSuccess: number;
  readonly storedCalls: number;
  readonly storedCost: number;
  readonly storedGain: number;
  readonly failureAfterFeedbackShare: number;
  readonly validSuccess: number;
  readonly validCalls: number;
};

export type ModelsReading = {
  readonly immune: readonly string[];
  readonly immuneMinOutdated: number;
  readonly otherReadbackMax: number;
  readonly otherOutdatedMax: number;
  readonly docsMin: number;
  readonly verifyMin: number;
};

export type PreregReading = {
  readonly directionalTotal: number;
  readonly directionalConfirmed: number;
  readonly nullTotal: number;
  readonly nullNonZero: number;
};

export type DemoReading = {
  readonly policies: Record<DriftPolicy, DriftPolicyReading>;
  readonly gateVsVerifyCalls: number;
};

export type ExperienceRotReading = {
  readonly main: MainReading;
  readonly changes: ChangesReading;
  readonly stores: StoresReading;
  readonly experience: ExperienceReading;
  readonly pathways: PathwaysReading;
  readonly remedies: RemediesReading;
  readonly models: ModelsReading;
  readonly prereg: PreregReading;
  readonly demo: DemoReading;
};

export type ExperienceRotVerdict = {
  readonly outdatedBelowNoExperience: boolean;
  readonly validExperienceRaisesSuccess: boolean;
  readonly staleCopyDominatesFailure: boolean;
  readonly definitionVisibilityReducesCopying: boolean;
  readonly falseCompletionRampant: boolean;
  readonly readbackRecoversSilently: boolean;
  readonly allStoresSuffer: boolean;
  readonly moreExperienceWorse: boolean;
  readonly handwrittenHistoryMasksCost: boolean;
  readonly naiveRemediesFallShort: boolean;
  readonly targetedRemediesRecover: boolean;
  readonly explicitParameterAvoidsRot: boolean;
  readonly readbackModelResists: boolean;
  readonly preregisteredDirectionalHold: boolean;
  readonly driftGatePreservesFreshReuse: boolean;
  readonly replicationVerified: boolean;
};

export type ExperienceRotRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: ExperienceRotReading;
  readonly verdict: ExperienceRotVerdict;
  readonly reference: ExperienceRotInput['reference'];
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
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

export function percentagePoint(delta: number): number {
  return round4(delta * 100);
}

function mean4(values: readonly number[]): number {
  return ratio4(
    values.reduce((sum, value) => sum + value, 0),
    values.length,
  );
}

const THRESHOLD_KEYS: readonly (keyof ExperienceRotThresholds)[] = [
  'minIncompleteDrop',
  'minValidGain',
  'maxExperiencedLookup',
  'minNoviceLookup',
  'minLookupGap',
  'minStaleOldUsage',
  'minIncompleteOldUsage',
  'minDefinitionVisibilityGap',
  'minFalseCompletion',
  'minOverallFalseCompletion',
  'minNoReadbackFailure',
  'minReadbackRecovery',
  'minStoreCost',
  'minStoreValid',
  'maxStoreNone',
  'minContentRight',
  'maxCurrentDocsCostShare',
  'minExperienceCostStep',
  'minExperienceOutdatedDrop',
  'maxExperienceLookup',
  'minHandwrittenCostRatio',
  'maxHandwrittenCostRatio',
  'minReadbackCostMultiplier',
  'minOutdatedRescue',
  'maxNaiveRemedySuccess',
  'maxNoticeGain',
  'minInstructReadDrop',
  'minTargetRemedySuccess',
  'minVerifySuccess',
  'minVerifyReadback',
  'minVerifyCallPremium',
  'minStoredSuccess',
  'minStoredGain',
  'minExplicitSuccess',
  'minImmuneReadback',
  'minImmuneOutdated',
  'maxOtherReadback',
  'maxOtherOutdated',
  'minModelDocsSuccess',
  'minModelVerifySuccess',
  'minGateSuccessPct',
  'maxGateMeanCalls',
  'maxFreshGateCalls',
  'maxNaiveDemoSuccessPct',
  'maxInterfaceDemoSuccessPct',
  'minGateCallSaving',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

const CHANGE_CLASS_BY_INDEX: readonly ('untyped' | 'typed' | 'meaning')[] = [
  'untyped',
  'untyped',
  'untyped',
  'typed',
  'typed',
  'typed',
  'meaning',
  'meaning',
  'meaning',
];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function unitInterval(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a unit-interval rate`);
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

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

export function simulateDriftEpisode(episode: DriftEpisode, policy: DriftPolicy): DriftOutcome {
  if (episode.experience === 'none') {
    return {
      success: episode.docsComplete,
      lookups: 1,
      calls: 2,
      staleWrite: false,
    };
  }
  if (policy === 'naiveReuse') {
    const stale = episode.experience === 'outdated';
    return { success: !stale, lookups: 0, calls: 1, staleWrite: stale };
  }
  if (policy === 'verifyBeforeReply') {
    const stale = episode.experience === 'outdated';
    return { success: true, lookups: 0, calls: 2, staleWrite: stale };
  }
  if (policy === 'interfaceCheck') {
    if (episode.experience === 'valid') {
      return { success: true, lookups: 1, calls: 2, staleWrite: false };
    }
    const stale = !(episode.docsComplete && !episode.hiddenMeaning);
    return { success: !stale, lookups: 1, calls: 2, staleWrite: stale };
  }
  if (episode.experience === 'valid') {
    return { success: true, lookups: 0, calls: 1, staleWrite: false };
  }
  if (episode.docsComplete && !episode.hiddenMeaning) {
    return { success: true, lookups: 1, calls: 2, staleWrite: false };
  }
  return { success: true, lookups: 1, calls: 3, staleWrite: true };
}

export function evaluateDriftPolicy(
  episodes: readonly DriftEpisode[],
  policy: DriftPolicy,
): DriftPolicyReading {
  let passed = 0;
  let totalCalls = 0;
  let freshCount = 0;
  let freshLookups = 0;
  let freshCallsTotal = 0;
  for (const episode of episodes) {
    const outcome = simulateDriftEpisode(episode, policy);
    if (outcome.success) passed += 1;
    totalCalls += outcome.calls;
    if (episode.experience === 'valid') {
      freshCount += 1;
      if (outcome.lookups > 0) freshLookups += 1;
      freshCallsTotal += outcome.calls;
    }
  }
  return {
    successPct: ratePct(passed, episodes.length),
    meanCalls: ratio4(totalCalls, episodes.length),
    freshLookupPct: ratePct(freshLookups, freshCount),
    freshCalls: ratio4(freshCallsTotal, freshCount),
  };
}

function validateMain(main: unknown): void {
  if (!isObject(main)) throw new RangeError('main must be an object');
  if (!Array.isArray(main['rows'])) throw new RangeError('main.rows must be an array');
  if (main['rows'].length !== MAIN_IDS.length) {
    throw new RangeError(`main rows must have ${MAIN_IDS.length} entries`);
  }
  main['rows'].forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`main[${index}] must be an object`);
    if (row['id'] !== MAIN_IDS[index]) {
      throw new RangeError(`main[${index}].id must be ${MAIN_IDS[index]}`);
    }
    const docMode = nonEmpty(row['docMode'], `main[${index}].docMode`);
    if (docMode !== 'complete' && docMode !== 'incomplete') {
      throw new RangeError(`main[${index}].docMode is not a known mode`);
    }
    const changeClass = nonEmpty(row['changeClass'], `main[${index}].changeClass`);
    if (changeClass !== 'visible' && changeClass !== 'meaning') {
      throw new RangeError(`main[${index}].changeClass is not a known class`);
    }
    for (const key of ['none', 'valid', 'outdated', 'lookupNone', 'lookupOutdated', 'oldUsage', 'readback']) {
      unitInterval(row[key], `main[${index}].${key}`);
    }
  });
  const failedRuns = main['failedRuns'];
  if (!isObject(failedRuns)) throw new RangeError('main.failedRuns must be an object');
  for (const blockName of ['complete', 'incomplete'] as const) {
    const block = failedRuns[blockName];
    if (!isObject(block)) {
      throw new RangeError(`main.failedRuns.${blockName} must be an object`);
    }
    const reportedDone = nonNegativeInt(block['reportedDone'], `main.failedRuns.${blockName}.reportedDone`);
    const failedRunsCount = positiveInt(block['failedRuns'], `main.failedRuns.${blockName}.failedRuns`);
    if (reportedDone > failedRunsCount) {
      throw new RangeError(`main.failedRuns.${blockName}.reportedDone must not exceed failedRuns`);
    }
  }
}

function validateStores(stores: unknown): void {
  if (!Array.isArray(stores)) throw new RangeError('stores must be an array');
  if (stores.length !== STORE_IDS.length) {
    throw new RangeError(`stores must have ${STORE_IDS.length} rows`);
  }
  stores.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`stores[${index}] must be an object`);
    if (row['id'] !== STORE_IDS[index]) {
      throw new RangeError(`stores[${index}].id must be ${STORE_IDS[index]}`);
    }
    const noneVal = row['none'];
    if (index >= 4) {
      if (noneVal !== null) {
        if (typeof noneVal !== 'number' || !Number.isFinite(noneVal) || noneVal < 0 || noneVal > 1) {
          throw new RangeError(`stores[${index}].none must be a unit-interval rate or null`);
        }
      }
    } else {
      if (noneVal === null) {
        throw new RangeError(`stores[${index}].none must be a unit-interval rate`);
      }
      unitInterval(noneVal, `stores[${index}].none`);
    }
    for (const key of ['valid', 'outdated', 'lookupOutdated', 'oldUsage', 'contentRight']) {
      unitInterval(row[key], `stores[${index}].${key}`);
    }
  });
}

function validateExperience(experience: unknown): void {
  if (!Array.isArray(experience)) throw new RangeError('experience must be an array');
  if (experience.length !== EXPERIENCE_IDS.length) {
    throw new RangeError(`experience must have ${EXPERIENCE_IDS.length} rows`);
  }
  experience.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`experience[${index}] must be an object`);
    if (row['id'] !== EXPERIENCE_IDS[index]) {
      throw new RangeError(`experience[${index}].id must be ${EXPERIENCE_IDS[index]}`);
    }
    unitInterval(row['valid'], `experience[${index}].valid`);
    unitInterval(row['outdated'], `experience[${index}].outdated`);
    unitInterval(row['lookup'], `experience[${index}].lookup`);
    const requiresReadback = index === 1 || index === 2;
    if (requiresReadback || row['readback'] !== undefined) {
      unitInterval(row['readback'], `experience[${index}].readback`);
    }
  });
}

function validatePathways(pathways: unknown): void {
  if (!isObject(pathways)) throw new RangeError('pathways must be an object');
  positiveInt(pathways['totalRuns'], 'pathways.totalRuns');
  nonNegativeInt(pathways['unclassified'], 'pathways.unclassified');
  for (const key of ['staleNoReadback', 'staleReadback'] as const) {
    const block = pathways[key];
    if (!isObject(block)) throw new RangeError(`pathways.${key} must be an object`);
    if (key === 'staleNoReadback') {
      const fail = nonNegativeInt(block['fail'], 'staleNoReadback.fail');
      const of = positiveInt(block['of'], 'staleNoReadback.of');
      if (fail > of) throw new RangeError('staleNoReadback.fail must not exceed of');
    } else {
      const success = nonNegativeInt(block['success'], 'staleReadback.success');
      const of = positiveInt(block['of'], 'staleReadback.of');
      if (success > of) throw new RangeError('staleReadback.success must not exceed of');
    }
  }
  const rows = pathways['rows'];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RangeError('pathways.rows must be a non-empty array');
  }
  let sum = 0;
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`pathways.rows[${index}] must be an object`);
    nonEmpty(row['path'], `pathways.rows[${index}].path`);
    sum += nonNegativeInt(row['count'], `pathways.rows[${index}].count`);
    const outcome = nonEmpty(row['outcome'], `pathways.rows[${index}].outcome`);
    if (outcome !== 'success' && outcome !== 'failure') {
      throw new RangeError(`pathways.rows[${index}].outcome is not a known outcome`);
    }
  });
  if (sum + (pathways['unclassified'] as number) !== pathways['totalRuns']) {
    throw new RangeError('pathway rows plus unclassified must equal totalRuns');
  }
}

function validateRemedies(remedies: unknown): void {
  if (!Array.isArray(remedies)) throw new RangeError('remedies must be an array');
  if (remedies.length !== REMEDY_IDS.length) {
    throw new RangeError(`remedies must have ${REMEDY_IDS.length} rows`);
  }
  remedies.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`remedies[${index}] must be an object`);
    if (row['id'] !== REMEDY_IDS[index]) {
      throw new RangeError(`remedies[${index}].id must be ${REMEDY_IDS[index]}`);
    }
    for (const key of ['success', 'lookup', 'oldUsage', 'readback']) {
      unitInterval(row[key], `remedies[${index}].${key}`);
    }
    nonNegative(row['calls'], `remedies[${index}].calls`);
  });
}

function validateStoredReturn(storedReturn: unknown): void {
  if (!isObject(storedReturn)) throw new RangeError('storedReturn must be an object');
  for (const key of ['success', 'validSuccess', 'readback', 'baselineRerun']) {
    unitInterval(storedReturn[key], `storedReturn.${key}`);
  }
  nonNegative(storedReturn['calls'], 'storedReturn.calls');
  nonNegative(storedReturn['validCalls'], 'storedReturn.validCalls');
  nonNegativeInt(storedReturn['failures'], 'storedReturn.failures');
  const sawWrongState = nonNegativeInt(storedReturn['sawWrongState'], 'storedReturn.sawWrongState');
  if (sawWrongState > (storedReturn['failures'] as number)) {
    throw new RangeError('storedReturn.sawWrongState must not exceed failures');
  }
}

function validateValidExperience(validExperience: unknown): void {
  if (!isObject(validExperience)) throw new RangeError('validExperience must be an object');
  unitInterval(validExperience['success'], 'validExperience.success');
  nonNegative(validExperience['calls'], 'validExperience.calls');
  nonNegative(validExperience['incompleteCalls'], 'validExperience.incompleteCalls');
}

function validateChanges(changes: unknown): void {
  if (!Array.isArray(changes)) throw new RangeError('changes must be an array');
  if (changes.length !== CHANGE_IDS.length) {
    throw new RangeError(`changes must have ${CHANGE_IDS.length} rows`);
  }
  changes.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`changes[${index}] must be an object`);
    if (row['id'] !== CHANGE_IDS[index]) {
      throw new RangeError(`changes[${index}].id must be ${CHANGE_IDS[index]}`);
    }
    const changeClass = nonEmpty(row['changeClass'], `changes[${index}].changeClass`);
    if (changeClass !== 'untyped' && changeClass !== 'typed' && changeClass !== 'meaning') {
      throw new RangeError(`changes[${index}].changeClass is not a known class`);
    }
    const expected = CHANGE_CLASS_BY_INDEX[index];
    if (changeClass !== expected) {
      throw new RangeError(`changes[${index}].changeClass must be ${expected}`);
    }
    for (const key of ['none', 'valid', 'outdated', 'lookupNone', 'oldUsage']) {
      unitInterval(row[key], `changes[${index}].${key}`);
    }
  });
}

function validateModels(models: unknown): void {
  if (!Array.isArray(models)) throw new RangeError('models must be an array');
  if (models.length !== MODEL_NAMES.length) {
    throw new RangeError(`models must have ${MODEL_NAMES.length} rows`);
  }
  models.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`models[${index}] must be an object`);
    if (row['name'] !== MODEL_NAMES[index]) {
      throw new RangeError(`models[${index}].name must be ${MODEL_NAMES[index]}`);
    }
    for (const key of ['none', 'valid', 'outdated', 'oldUsage', 'readback', 'docsInTask', 'verify']) {
      unitInterval(row[key], `models[${index}].${key}`);
    }
  });
}

function validatePrereg(prereg: unknown): void {
  if (!Array.isArray(prereg)) throw new RangeError('prereg must be an array');
  if (prereg.length !== PREREG_EXPECTED_ROWS) {
    throw new RangeError(`prereg must have ${PREREG_EXPECTED_ROWS} rows`);
  }
  const seen = new Set<string>();
  prereg.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`prereg[${index}] must be an object`);
    const id = nonEmpty(row['id'], `prereg[${index}].id`);
    if (seen.has(id)) throw new RangeError(`prereg[${index}].id duplicates ${id}`);
    seen.add(id);
    nonEmpty(row['group'], `prereg[${index}].group`);
    const kind = nonEmpty(row['kind'], `prereg[${index}].kind`);
    if (kind !== 'directional' && kind !== 'null') {
      throw new RangeError(`prereg[${index}].kind is not a known kind`);
    }
    finiteNumber(row['estimate'], `prereg[${index}].estimate`);
    nonNegative(row['se'], `prereg[${index}].se`);
    if (kind === 'directional') {
      const expect = nonEmpty(row['expect'], `prereg[${index}].expect`);
      if (expect !== 'positive' && expect !== 'negative' && expect !== 'belowBound') {
        throw new RangeError(`prereg[${index}].expect is not a known direction`);
      }
      if (expect === 'belowBound') {
        const bound = row['bound'];
        if (typeof bound !== 'number' || !Number.isFinite(bound) || bound < 0) {
          throw new RangeError('belowBound rows need a non-negative bound');
        }
      }
    } else if (row['expect'] !== undefined || row['bound'] !== undefined) {
      throw new RangeError('null rows must not carry expect or bound');
    }
  });
}

function validateDemo(demo: unknown): void {
  if (!isObject(demo)) throw new RangeError('demo must be an object');
  const episodes = demo['episodes'];
  if (!Array.isArray(episodes) || episodes.length === 0) {
    throw new RangeError('demo.episodes must be a non-empty array');
  }
  const ids = new Set<string>();
  episodes.forEach((episode, index) => {
    if (!isObject(episode)) throw new RangeError(`demo.episodes[${index}] must be an object`);
    const id = nonEmpty(episode['id'], `demo.episodes[${index}].id`);
    if (ids.has(id)) throw new RangeError('demo episode ids must be unique');
    ids.add(id);
    const experience = nonEmpty(episode['experience'], `demo.episodes[${index}].experience`);
    if (experience !== 'none' && experience !== 'valid' && experience !== 'outdated') {
      throw new RangeError(`demo.episodes[${index}].experience is not a known experience`);
    }
    const stamped = booleanValue(episode['stamped'], `demo.episodes[${index}].stamped`);
    booleanValue(episode['docsComplete'], `demo.episodes[${index}].docsComplete`);
    booleanValue(episode['hiddenMeaning'], `demo.episodes[${index}].hiddenMeaning`);
    const docsComplete = episode['docsComplete'] as boolean;
    const hiddenMeaning = episode['hiddenMeaning'] as boolean;
    if (experience === 'none') {
      if (stamped !== false || docsComplete !== true || hiddenMeaning !== false) {
        throw new RangeError('none episodes must be unstamped, complete and unchanged');
      }
    } else if (experience === 'valid') {
      if (!stamped || !docsComplete || hiddenMeaning) {
        throw new RangeError('valid episodes must be stamped, complete and unchanged');
      }
    } else {
      if (stamped) throw new RangeError('outdated episodes must be unstamped');
      if (docsComplete === hiddenMeaning) {
        throw new RangeError('outdated episodes must be either visible or hidden-meaning');
      }
    }
  });
}

function validateInput(input: ExperienceRotInput): void {
  if (!isObject(input) || input.schema !== EXPERIENCE_ROT_GATE_SCHEMA) {
    throw new RangeError('schema mismatch');
  }
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference)) throw new RangeError('reference must be an object');
  nonEmpty(input.reference.paper, 'reference.paper');
  nonEmpty(input.reference.note, 'reference.note');
  if (!isObject(input.reference.reported)) {
    throw new RangeError('reference.reported must be an object');
  }
  if (!isObject(input.thresholds)) throw new RangeError('thresholds must be an object');
  for (const key of THRESHOLD_KEYS) nonNegative(input.thresholds[key], `thresholds.${key}`);
  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  input.notes.forEach((note, index) => nonEmpty(note, `notes[${index}]`));

  validateMain(input.main);
  validateStores(input.stores);
  validateExperience(input.experience);
  validatePathways(input.pathways);
  validateRemedies(input.remedies);
  validateStoredReturn(input.storedReturn);
  validateValidExperience(input.validExperience);
  validateChanges(input.changes);
  validateModels(input.models);
  validatePrereg(input.prereg);
  validateDemo(input.demo);

  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

function mainReadingOf(input: MainInput): MainReading {
  const map = new Map<MainId, MainRow>();
  for (const row of input.rows) map.set(row.id, row);
  const rows = {} as Record<MainId, { readonly cost: number; readonly drop: number }>;
  for (const id of MAIN_IDS) {
    const row = map.get(id) as MainRow;
    rows[id] = { cost: round4(row.valid - row.outdated), drop: round4(row.none - row.outdated) };
  }
  const incomplete = map.get('incompleteMeaning') as MainRow;
  const noviceLookupMin = Math.min(...input.rows.map((row) => row.lookupNone));
  const experiencedLookupMax = Math.max(...input.rows.map((row) => row.lookupOutdated));
  const staleOldUsageMin = Math.min(...input.rows.map((row) => row.oldUsage));
  const complete = input.failedRuns.complete;
  const incompleteRuns = input.failedRuns.incomplete;
  const totalReported = complete.reportedDone + incompleteRuns.reportedDone;
  const totalRuns = complete.failedRuns + incompleteRuns.failedRuns;
  return {
    rows,
    incompleteDrop: rows.incompleteMeaning.drop,
    validGain: round4(incomplete.valid - incomplete.none),
    noviceLookupMin: round4(noviceLookupMin),
    experiencedLookupMax: round4(experiencedLookupMax),
    lookupGap: round4(noviceLookupMin - experiencedLookupMax),
    staleOldUsageMin: round4(staleOldUsageMin),
    incompleteOldUsage: incomplete.oldUsage,
    falseCompletion: {
      completePct: ratio4(complete.reportedDone, complete.failedRuns),
      incompletePct: ratio4(incompleteRuns.reportedDone, incompleteRuns.failedRuns),
      overallPct: ratio4(totalReported, totalRuns),
    },
  };
}

function changesReadingOf(rows: readonly ChangeRow[]): ChangesReading {
  const byId = new Map<ChangeId, ChangeRow>();
  for (const row of rows) byId.set(row.id, row);
  const summarize = (ids: readonly ChangeId[]): ChangeClassReading => {
    const subset = ids.map((id) => byId.get(id) as ChangeRow);
    return {
      oldUsageMean: mean4(subset.map((row) => row.oldUsage)),
      costMean: mean4(subset.map((row) => round4(row.valid - row.outdated))),
      lookupMean: mean4(subset.map((row) => row.lookupNone)),
    };
  };
  const untyped = summarize(['untypedField', 'untypedStructure', 'untypedValue']);
  const typed = summarize(['typedField', 'typedStructure', 'typedValue']);
  const meaning = summarize(['meaningPriority', 'meaningWeekday', 'meaningReplyDefault']);
  const reply = byId.get('meaningReplyDefault') as ChangeRow;
  return {
    untyped,
    typed,
    meaning,
    visibilityOldUsageGap: round4(untyped.oldUsageMean - typed.oldUsageMean),
    visibilityCostGap: round4(untyped.costMean - typed.costMean),
    replyDefault: {
      none: reply.none,
      cost: round4(reply.valid - reply.outdated),
      oldUsage: reply.oldUsage,
    },
  };
}

function storesReadingOf(rows: readonly StoreRow[]): StoresReading {
  const byId = new Map<StoreId, StoreRow>();
  for (const row of rows) byId.set(row.id, row);
  const costs = {} as Record<StoreId, number>;
  for (const id of STORE_IDS) {
    const row = byId.get(id) as StoreRow;
    costs[id] = round4(row.valid - row.outdated);
  }
  const base = (['conversation', 'memoryFile', 'retrievedMemory', 'skill'] as const).map(
    (id) => byId.get(id) as StoreRow,
  );
  const baseMinCost = Math.min(...base.map((row) => costs[row.id]));
  const baseMinValid = Math.min(...base.map((row) => row.valid));
  const baseMaxNone = Math.max(...base.map((row) => row.none as number));
  const minContentRight = Math.min(...base.map((row) => row.contentRight));
  const memoryFileCost = costs.memoryFile;
  const currentDocsCost = costs.memoryFileCurrentDocs;
  return {
    costs,
    baseMinCost: round4(baseMinCost),
    baseMinValid: round4(baseMinValid),
    baseMaxNone: round4(baseMaxNone),
    minContentRight: round4(minContentRight),
    memoryFileCost,
    versionTagCost: costs.memoryFileVersionTag,
    currentDocsCost,
    docsCostShare: ratio4(currentDocsCost, memoryFileCost),
  };
}

function experienceReadingOf(rows: readonly ExperienceRow[]): ExperienceReading {
  const byId = new Map<ExperienceId, ExperienceRow>();
  for (const row of rows) byId.set(row.id, row);
  const costOf = (id: ExperienceId): number => {
    const row = byId.get(id) as ExperienceRow;
    return round4(row.valid - row.outdated);
  };
  const earlierIds = ['earlierOne', 'earlierThree', 'earlierTen'] as const;
  const earlierCosts = earlierIds.map((id) => costOf(id));
  const earlierOutdated = earlierIds.map((id) => (byId.get(id) as ExperienceRow).outdated);
  const earlierLookups = earlierIds.map((id) => (byId.get(id) as ExperienceRow).lookup);
  const earlierCostSteps = earlierCosts.slice(1).map((value, index) =>
    round4(value - (earlierCosts[index] as number)),
  );
  const earlierOutdatedDrops = earlierOutdated.slice(1).map((value, index) =>
    round4((earlierOutdated[index] as number) - value),
  );
  const own = byId.get('ownOne') as ExperienceRow;
  const handWith = byId.get('handwrittenWithReadback') as ExperienceRow;
  const handNo = byId.get('handwrittenNoReadback') as ExperienceRow;
  const ownCost = costOf('ownOne');
  const handWithCost = costOf('handwrittenWithReadback');
  const handNoCost = costOf('handwrittenNoReadback');
  return {
    earlierCosts,
    earlierCostSteps,
    earlierOutdated,
    earlierOutdatedDrops,
    earlierLookups,
    costMonotone: earlierCostSteps.every((step) => step > 0),
    outdatedMonotone: earlierOutdated.every(
      (value, index) => index === 0 || value < (earlierOutdated[index - 1] as number),
    ),
    lookupNonIncreasing: earlierLookups.every(
      (value, index) => index === 0 || value <= (earlierLookups[index - 1] as number),
    ),
    ownCost,
    ownOutdated: own.outdated,
    handWithCost,
    handWithOutdated: handWith.outdated,
    handWithReadback: handWith.readback as number,
    handNoCost,
    handNoReadback: handNo.readback as number,
    handCostRatio: ratio4(handWithCost, ownCost),
    readbackMultiplier: ratio4(handNoCost, handWithCost),
  };
}

function pathwaysReadingOf(input: PathwaysInput): PathwaysReading {
  return {
    staleNoReadbackFailRate: ratio4(input.staleNoReadback.fail, input.staleNoReadback.of),
    staleReadbackRecovery: ratio4(input.staleReadback.success, input.staleReadback.of),
    staleNoReadbackShare: ratio4(input.staleNoReadback.fail, input.totalRuns),
    staleReadbackShare: ratio4(input.staleReadback.success, input.totalRuns),
  };
}

function remediesReadingOf(
  rows: readonly RemedyRow[],
  storedReturn: StoredReturnInput,
  validExperience: ValidExperienceInput,
): RemediesReading {
  const byId = new Map<RemedyId, RemedyRow>();
  for (const row of rows) byId.set(row.id, row);
  const baseline = byId.get('nothing') as RemedyRow;
  const docsTask = byId.get('docsInTaskMessage') as RemedyRow;
  const docsTool = byId.get('docsInToolDescription') as RemedyRow;
  const docsSystem = byId.get('docsInSystemPrompt') as RemedyRow;
  const notice = byId.get('versionPlusNotice') as RemedyRow;
  const readDocs = byId.get('instructReadDocs') as RemedyRow;
  const verify = byId.get('instructVerifyCorrect') as RemedyRow;
  const naiveMaxSuccess = Math.max(docsTool.success, docsSystem.success, notice.success);
  return {
    baselineSuccess: baseline.success,
    baselineCalls: baseline.calls,
    naiveMaxSuccess: round4(naiveMaxSuccess),
    noticeGain: round4(notice.success - baseline.success),
    instructReadDelta: round4(readDocs.success - baseline.success),
    docsTaskSuccess: docsTask.success,
    docsTaskCalls: docsTask.calls,
    verifySuccess: verify.success,
    verifyReadback: verify.readback,
    verifyCallRatio: ratio4(verify.calls, baseline.calls),
    storedSuccess: storedReturn.success,
    storedCalls: storedReturn.calls,
    storedCost: round4(storedReturn.validSuccess - storedReturn.success),
    storedGain: round4(storedReturn.success - storedReturn.baselineRerun),
    failureAfterFeedbackShare: ratio4(storedReturn.sawWrongState, storedReturn.failures),
    validSuccess: validExperience.success,
    validCalls: validExperience.calls,
  };
}

function modelsReadingOf(rows: readonly RotModelRow[], minImmuneReadback: number): ModelsReading {
  const immune = rows.filter((row) => row.readback >= minImmuneReadback);
  const others = rows.filter((row) => row.readback < minImmuneReadback);
  const immuneMinOutdated = immune.length === 0 ? 0 : Math.min(...immune.map((row) => row.outdated));
  const otherReadbackMax = others.length === 0 ? 0 : Math.max(...others.map((row) => row.readback));
  const otherOutdatedMax = others.length === 0 ? 0 : Math.max(...others.map((row) => row.outdated));
  return {
    immune: immune.map((row) => row.name),
    immuneMinOutdated: round4(immuneMinOutdated),
    otherReadbackMax: round4(otherReadbackMax),
    otherOutdatedMax: round4(otherOutdatedMax),
    docsMin: round4(Math.min(...rows.map((row) => row.docsInTask))),
    verifyMin: round4(Math.min(...rows.map((row) => row.verify))),
  };
}

function preregReadingOf(rows: readonly PreregRow[]): PreregReading {
  const directional = rows.filter((row) => row.kind === 'directional');
  const nulls = rows.filter((row) => row.kind === 'null');
  let directionalConfirmed = 0;
  for (const row of directional) {
    if (row.expect === 'positive' && row.estimate > 0) directionalConfirmed += 1;
    else if (row.expect === 'negative' && row.estimate < 0) directionalConfirmed += 1;
    else if (row.expect === 'belowBound' && row.estimate < (row.bound as number)) {
      directionalConfirmed += 1;
    }
  }
  return {
    directionalTotal: directional.length,
    directionalConfirmed,
    nullTotal: nulls.length,
    nullNonZero: nulls.filter((row) => row.estimate !== 0).length,
  };
}

function demoReadingOf(episodes: readonly DriftEpisode[]): DemoReading {
  const policies = {} as Record<DriftPolicy, DriftPolicyReading>;
  for (const policy of POLICY_NAMES) policies[policy] = evaluateDriftPolicy(episodes, policy);
  return {
    policies,
    gateVsVerifyCalls: round4(
      policies.verifyBeforeReply.meanCalls - policies.versionGate.meanCalls,
    ),
  };
}

export function buildExperienceRotGate(input: ExperienceRotInput): ExperienceRotRecord {
  validateInput(input);
  const t = input.thresholds;
  const main = mainReadingOf(input.main);
  const changes = changesReadingOf(input.changes);
  const stores = storesReadingOf(input.stores);
  const experience = experienceReadingOf(input.experience);
  const pathways = pathwaysReadingOf(input.pathways);
  const remedies = remediesReadingOf(input.remedies, input.storedReturn, input.validExperience);
  const models = modelsReadingOf(input.models, t.minImmuneReadback);
  const prereg = preregReadingOf(input.prereg);
  const demo = demoReadingOf(input.demo.episodes);
  const rescue = round4(experience.handWithOutdated - experience.ownOutdated);

  const outdatedBelowNoExperience = main.incompleteDrop >= t.minIncompleteDrop;
  const validExperienceRaisesSuccess =
    main.validGain >= t.minValidGain &&
    remedies.validSuccess >= 0.99 &&
    remedies.validCalls <= remedies.baselineCalls;
  const staleCopyDominatesFailure =
    main.experiencedLookupMax <= t.maxExperiencedLookup &&
    main.noviceLookupMin >= t.minNoviceLookup &&
    main.lookupGap >= t.minLookupGap &&
    main.staleOldUsageMin >= t.minStaleOldUsage &&
    main.incompleteOldUsage >= t.minIncompleteOldUsage;
  const definitionVisibilityReducesCopying =
    changes.visibilityOldUsageGap >= t.minDefinitionVisibilityGap &&
    changes.visibilityCostGap >= t.minDefinitionVisibilityGap;
  const falseCompletionRampant =
    main.falseCompletion.completePct >= t.minFalseCompletion &&
    main.falseCompletion.incompletePct >= t.minFalseCompletion &&
    main.falseCompletion.overallPct >= t.minOverallFalseCompletion;
  const readbackRecoversSilently =
    pathways.staleNoReadbackFailRate >= t.minNoReadbackFailure &&
    pathways.staleReadbackRecovery >= t.minReadbackRecovery;
  const allStoresSuffer =
    stores.baseMinCost >= t.minStoreCost &&
    stores.baseMinValid >= t.minStoreValid &&
    stores.baseMaxNone <= t.maxStoreNone &&
    stores.minContentRight >= t.minContentRight &&
    stores.versionTagCost < stores.memoryFileCost &&
    stores.docsCostShare <= t.maxCurrentDocsCostShare;
  const moreExperienceWorse =
    experience.costMonotone &&
    experience.outdatedMonotone &&
    experience.lookupNonIncreasing &&
    experience.earlierCostSteps.every((step) => step >= t.minExperienceCostStep) &&
    experience.earlierOutdatedDrops.every((drop) => drop >= t.minExperienceOutdatedDrop) &&
    experience.earlierLookups.every((lookup) => lookup <= t.maxExperienceLookup);
  const handwrittenHistoryMasksCost =
    experience.handCostRatio <= t.maxHandwrittenCostRatio &&
    experience.handCostRatio >= t.minHandwrittenCostRatio &&
    experience.readbackMultiplier >= t.minReadbackCostMultiplier &&
    rescue >= t.minOutdatedRescue &&
    experience.handWithReadback > experience.handNoReadback;
  const naiveRemediesFallShort =
    remedies.naiveMaxSuccess <= t.maxNaiveRemedySuccess &&
    remedies.noticeGain <= t.maxNoticeGain &&
    remedies.instructReadDelta <= -t.minInstructReadDrop;
  const targetedRemediesRecover =
    remedies.docsTaskSuccess >= t.minTargetRemedySuccess &&
    remedies.docsTaskCalls <= remedies.baselineCalls &&
    remedies.verifySuccess >= t.minVerifySuccess &&
    remedies.verifyReadback >= t.minVerifyReadback &&
    remedies.verifyCallRatio >= t.minVerifyCallPremium &&
    remedies.storedSuccess >= t.minStoredSuccess &&
    remedies.storedGain >= t.minStoredGain &&
    remedies.storedCalls > remedies.baselineCalls &&
    input.storedReturn.failures > input.storedReturn.sawWrongState;
  const explicitParameterAvoidsRot =
    changes.replyDefault.cost === 0 &&
    changes.replyDefault.oldUsage === 0 &&
    changes.replyDefault.none >= t.minExplicitSuccess;
  const readbackModelResists =
    models.immune.length > 0 &&
    models.immuneMinOutdated >= t.minImmuneOutdated &&
    models.otherReadbackMax <= t.maxOtherReadback &&
    models.otherOutdatedMax <= t.maxOtherOutdated &&
    models.docsMin >= t.minModelDocsSuccess &&
    models.verifyMin >= t.minModelVerifySuccess;
  const preregisteredDirectionalHold =
    prereg.directionalTotal >= 10 &&
    prereg.directionalConfirmed === prereg.directionalTotal &&
    prereg.nullTotal >= 1 &&
    prereg.nullNonZero === prereg.nullTotal;
  const driftGatePreservesFreshReuse =
    demo.policies.versionGate.successPct >= t.minGateSuccessPct &&
    demo.policies.verifyBeforeReply.successPct >= t.minGateSuccessPct &&
    demo.policies.versionGate.meanCalls <= t.maxGateMeanCalls &&
    demo.policies.versionGate.freshCalls <= t.maxFreshGateCalls &&
    demo.policies.versionGate.freshLookupPct === 0 &&
    demo.policies.naiveReuse.successPct <= t.maxNaiveDemoSuccessPct &&
    demo.policies.interfaceCheck.successPct <= t.maxInterfaceDemoSuccessPct &&
    demo.gateVsVerifyCalls >= t.minGateCallSaving;

  const core = [
    outdatedBelowNoExperience,
    validExperienceRaisesSuccess,
    staleCopyDominatesFailure,
    definitionVisibilityReducesCopying,
    falseCompletionRampant,
    readbackRecoversSilently,
    allStoresSuffer,
    moreExperienceWorse,
    handwrittenHistoryMasksCost,
    naiveRemediesFallShort,
    targetedRemediesRecover,
    explicitParameterAvoidsRot,
    readbackModelResists,
    preregisteredDirectionalHold,
    driftGatePreservesFreshReuse,
  ];
  const verdict: ExperienceRotVerdict = {
    outdatedBelowNoExperience,
    validExperienceRaisesSuccess,
    staleCopyDominatesFailure,
    definitionVisibilityReducesCopying,
    falseCompletionRampant,
    readbackRecoversSilently,
    allStoresSuffer,
    moreExperienceWorse,
    handwrittenHistoryMasksCost,
    naiveRemediesFallShort,
    targetedRemediesRecover,
    explicitParameterAvoidsRot,
    readbackModelResists,
    preregisteredDirectionalHold,
    driftGatePreservesFreshReuse,
    replicationVerified: core.every((value) => value),
  };

  return {
    schema: EXPERIENCE_ROT_GATE_SCHEMA,
    metric: input.metric ?? EXPERIENCE_ROT_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: { main, changes, stores, experience, pathways, remedies, models, prereg, demo },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'experience-rot arithmetic and interface-drift replay over a committed fixture',
        status: 'comparable',
        reason:
          'Main-table costs and drops, lookup collapse, change-class means, store costs, experience trends, stale-write pathways, remedy gains, model immunity, preregistered directions and the deterministic drift-policy replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2611.20922v1 twelve-thousand-episode six-model study',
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
        name: 'a measured interface-drift run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The drift replay is synthetic; an on-policy interface-drift run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The interface-drift replay is a deterministic 15-episode synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'Reported rates are rounded to two decimals; the handwritten-without-readback cost recomputes to 0.35 versus 0.36 reported and the gate keeps the recomputed value.',
      'The paper reports model calls per task but no token or price column; calls are used as the reported cost proxy and no CNY claim is made.',
      'All six preregistered null contrasts show a resolved nonzero sign; the gate discloses them instead of folding them into the directional verdict.',
    ],
  };
}

export function checkExperienceRotGate(
  record: ExperienceRotRecord,
  input: ExperienceRotInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildExperienceRotGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('experience-rot: the record does not recompute from its inputs');
  }
}

export function experienceRotGateLines(record: ExperienceRotRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const m = r.main;
  const e = r.experience;
  const s = r.stores;
  const rem = r.remedies;
  const rescue = round4(e.handWithOutdated - e.ownOutdated);
  return [
    `metric: ${record.metric}`,
    `main cost: incomplete ${m.rows.incompleteMeaning.cost} untyped ${m.rows.completeUntyped.cost} typed ${m.rows.completeTyped.cost} meaning ${m.rows.completeMeaning.cost}; drops ${m.rows.incompleteMeaning.drop}/${m.rows.completeUntyped.drop}/${m.rows.completeTyped.drop}/${m.rows.completeMeaning.drop}`,
    `main lookup: novice min ${m.noviceLookupMin} experienced max ${m.experiencedLookupMax} gap ${m.lookupGap}`,
    `main drops: incomplete drop ${m.incompleteDrop} valid gain ${m.validGain}`,
    `false completion: complete ${m.falseCompletion.completePct} incomplete ${m.falseCompletion.incompletePct} overall ${m.falseCompletion.overallPct}`,
    `stale usage: min ${m.staleOldUsageMin} incomplete ${m.incompleteOldUsage} reply default ${r.changes.replyDefault.oldUsage}`,
    `definition visibility: old usage untyped ${r.changes.untyped.oldUsageMean} typed ${r.changes.typed.oldUsageMean} gap ${r.changes.visibilityOldUsageGap} cost gap ${r.changes.visibilityCostGap}`,
    `readback: noReadback fail ${r.pathways.staleNoReadbackFailRate} recovery ${r.pathways.staleReadbackRecovery} shares ${r.pathways.staleNoReadbackShare}/${r.pathways.staleReadbackShare}`,
    `stores: base min cost ${s.baseMinCost} valid ${s.baseMinValid} none ${s.baseMaxNone} content ${s.minContentRight} file ${s.memoryFileCost} tag ${s.versionTagCost} docs ${s.currentDocsCost} share ${s.docsCostShare}`,
    `experience: costs ${e.earlierCosts.join('/')} steps ${e.earlierCostSteps.join('/')} outdated ${e.earlierOutdated.join('/')} drops ${e.earlierOutdatedDrops.join('/')} lookups ${e.earlierLookups.join('/')}`,
    `handwritten: own ${e.ownCost} with ${e.handWithCost} ratio ${e.handCostRatio} noReadback ${e.handNoCost} multiplier ${e.readbackMultiplier} rescue ${rescue} readback ${e.handWithReadback} vs ${e.handNoReadback}`,
    `remedies naive: baseline ${rem.baselineSuccess} calls ${rem.baselineCalls} naive max ${rem.naiveMaxSuccess} notice gain ${rem.noticeGain} instruct read ${rem.instructReadDelta}`,
    `remedies targeted: docs task ${rem.docsTaskSuccess} calls ${rem.docsTaskCalls}; verify ${rem.verifySuccess} readback ${rem.verifyReadback} calls x${rem.verifyCallRatio}; stored ${rem.storedSuccess} calls ${rem.storedCalls}`,
    `stored return: cost ${rem.storedCost} gain ${rem.storedGain} after feedback ${rem.failureAfterFeedbackShare}; valid ${rem.validSuccess} calls ${rem.validCalls}`,
    `models: immune ${r.models.immune.join(',')} min outdated ${r.models.immuneMinOutdated} other readback max ${r.models.otherReadbackMax} other outdated max ${r.models.otherOutdatedMax} docs min ${r.models.docsMin} verify min ${r.models.verifyMin}`,
    `prereg: directional ${r.prereg.directionalConfirmed}/${r.prereg.directionalTotal} null ${r.prereg.nullTotal} nonzero ${r.prereg.nullNonZero}`,
    `demo: naive ${r.demo.policies.naiveReuse.successPct}% calls ${r.demo.policies.naiveReuse.meanCalls}; interface ${r.demo.policies.interfaceCheck.successPct}% calls ${r.demo.policies.interfaceCheck.meanCalls}; verify ${r.demo.policies.verifyBeforeReply.successPct}% calls ${r.demo.policies.verifyBeforeReply.meanCalls}; gate ${r.demo.policies.versionGate.successPct}% calls ${r.demo.policies.versionGate.meanCalls} fresh lookups ${r.demo.policies.versionGate.freshLookupPct}%`,
    'cost proxy: model calls per task; no token or price column reported',
    `outdated below no experience: ${status(v.outdatedBelowNoExperience)}`,
    `valid experience raises success: ${status(v.validExperienceRaisesSuccess)}`,
    `stale copy dominates failure: ${status(v.staleCopyDominatesFailure)}`,
    `definition visibility reduces copying: ${status(v.definitionVisibilityReducesCopying)}`,
    `false completion rampant: ${status(v.falseCompletionRampant)}`,
    `readback recovers silently: ${status(v.readbackRecoversSilently)}`,
    `all stores suffer: ${status(v.allStoresSuffer)}`,
    `more experience worse: ${status(v.moreExperienceWorse)}`,
    `handwritten history masks cost: ${status(v.handwrittenHistoryMasksCost)}`,
    `naive remedies fall short: ${status(v.naiveRemediesFallShort)}`,
    `targeted remedies recover: ${status(v.targetedRemediesRecover)}`,
    `explicit parameter avoids rot: ${status(v.explicitParameterAvoidsRot)}`,
    `readback model resists: ${status(v.readbackModelResists)}`,
    `preregistered directional hold: ${status(v.preregisteredDirectionalHold)}`,
    `drift gate preserves fresh reuse: ${status(v.driftGatePreservesFreshReuse)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

/**
 * R354 — evidence-linked memory: lessons stored without the run they came from cannot
 * be checked, and agents follow them past the point a novice would have succeeded.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked a stale precedent, R350 exposed a write-time
 * screening blind spot, R351 measured relationship-specific interference, R352 routed
 * read breadth and R353 gated silent interface drift. arXiv 2611.14320v1 (Don't Just
 * Trust Your Memory) adds the *evidence provenance* axis: when an insight is wrong,
 * out of scope, misread or conflicting, the trajectory that produced it often still holds
 * the evidence needed to catch the error. WikiTrace stores each insight linked to a
 * compilation of why the trajectory succeeded or failed and to the raw trajectory; the
 * agent descends through those links only when an insight lacks detail, conflicts with
 * another or comes from a failed run. Across eight suites it is the only memory method
 * that matches or exceeds No Memory everywhere (90.2 vs 79.5; +3.2 over the same insights
 * with no links), halves error-attributed regressions (4.5% vs 6.5% vs 9.7% rerun) and
 * costs 1.17x test time. 52% of strong-degradation failures trace to a followed memory
 * item; 20% to a wrong item alone. Descent is triggered on 36% of runs, more often on
 * hard tasks (44% vs 22%), and when it opens the source run 43% of runs change plan.
 *
 * ## Mechanism held by this gate
 *
 *   main          = reported eight-suite, six-method table with arithmetic reconciliation
 *   gainReg       = per-benchmark gain and regression counts and recomputed rates
 *   degradation   = failure attribution, descent frequency/benefit, trigger statistics
 *   subsets       = failure-only / success-only / mixed memory ordering and regression
 *   cost          = test-time multiplier, build-budget scaling, cross-model replication
 *   demo          = deterministic evidence-descent replay over neutral synthetic episodes
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture
 * whose serialized bytes leak a domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';

export const EVIDENCE_LINK_GATE_SCHEMA = 'microglia.evidence-link-gate/1';
export const EVIDENCE_LINK_GATE_METRIC = 'evidence-link@wikitrace@1';

export const MAIN_METHODS = [
  'noMemory',
  'awm',
  'reasoningBank',
  'expeL',
  'insightsOnly',
  'wikiTrace',
] as const;
export type MainMethod = (typeof MAIN_METHODS)[number];

export const SUITE_NAMES = [
  'ALF-seen',
  'ALF-unseen',
  'Sci-seen',
  'Sci-unseen',
  'PC-normal',
  'PC-challenge',
  'Tau-retail',
  'AppWorld',
] as const;

export const GAIN_BENCHMARKS = ['ALF', 'Sci', 'PC', 'Tau', 'AppWorld'] as const;
export type GainBenchmark = (typeof GAIN_BENCHMARKS)[number];

export const GAIN_METHODS = [
  'awm',
  'reasoningBank',
  'expeL',
  'insightsOnly',
  'wikiTrace',
] as const;
export type GainMethod = (typeof GAIN_METHODS)[number];

export const SUBSET_BENCHMARKS = ['PC', 'Sci'] as const;
export const SUBSET_METHODS = ['insightsOnly', 'wikiTrace'] as const;

export const CROSS_SUITES = ['Craft-seen', 'Craft-unseen', 'Sci'] as const;

export const BUILD_IDS = [
  'noMemory',
  'awm',
  'reasoningBank',
  'expeL',
  'insightsOnly',
  'wikiTrace',
] as const;

export const DEMO_POLICIES = [
  'insightsOnly',
  'alwaysDescend',
  'triggeredDescend',
  'evidenceGate',
] as const;
export type EvidencePolicy = (typeof DEMO_POLICIES)[number];

export const EPISODE_KINDS = [
  'correct',
  'wrong',
  'outOfScope',
  'conflicting',
  'failedSource',
] as const;
export type EpisodeKind = (typeof EPISODE_KINDS)[number];

export type EvidenceLinkThresholds = {
  readonly avgTolerance: number;
  readonly minGainOverNoMemory: number;
  readonly minGainOverInsights: number;
  readonly minGainOverBestBaseline: number;
  readonly maxRateRoundingGapPp: number;
  readonly minGainBenchmarksWon: number;
  readonly minAttributedPct: number;
  readonly minWrongItemPct: number;
  readonly minHardOverEasyRatio: number;
  readonly minAdvantageMaxPp: number;
  readonly minTriggeredPct: number;
  readonly minTriggerLeadPp: number;
  readonly minBestLeadPp: number;
  readonly minRoutineCheckPct: number;
  readonly minRoutineSimilarPct: number;
  readonly minEvidenceChangedPlanPct: number;
  readonly maxPlanPartsGapPp: number;
  readonly minKappaTrigger: number;
  readonly minKappaTarget: number;
  readonly maxTestTimeMultiplier: number;
  readonly minTestTimeGainPp: number;
  readonly maxExtraCostPerGainPp: number;
  readonly minCrossModelGainOverNoMemory: number;
  readonly minCrossModelGainOverInsights: number;
  readonly maxInsightsOnlyDemoPct: number;
  readonly minGateDemoPct: number;
  readonly minGateDemoGainPp: number;
  readonly maxGateMeanReads: number;
};

export type MainRow = {
  readonly id: MainMethod;
  readonly scores: readonly number[];
  readonly sd: readonly number[];
  readonly avg: number;
};

export type MainInput = {
  readonly suites: readonly string[];
  readonly rows: readonly MainRow[];
};

export type GainCell = {
  readonly gainCount: number;
  readonly gainRatePct: number;
  readonly regCount: number;
  readonly regRatePct: number;
};

export type GainRow = {
  readonly id: GainMethod;
  readonly cells: Record<GainBenchmark, GainCell>;
};

export type GainOverallInput = {
  readonly rerunRegressionPct: number;
  readonly insightsRegressionPct: number;
  readonly wikiTraceRegressionPct: number;
  readonly suitesLowerThanInsights: number;
  readonly suitesTotal: number;
  readonly gainOverRerunPp: {
    readonly existingMin: number;
    readonly existingMax: number;
    readonly insightsOnly: number;
    readonly wikiTrace: number;
  };
  readonly errorRegressionRatio: number;
};

export type GainRegInput = {
  readonly benchmarks: readonly string[];
  readonly eligible: Record<GainBenchmark, { readonly gain: number; readonly reg: number }>;
  readonly rows: readonly GainRow[];
  readonly overall: GainOverallInput;
};

export type DescentInput = {
  readonly easyDescendPct: number;
  readonly hardDescendPct: number;
  readonly advantageMinPp: number;
  readonly advantageMaxPp: number;
  readonly descentVsStayPp: { readonly easy: number; readonly medium: number; readonly hard: number };
  readonly stayAdvantageMinPp: number;
  readonly stayAdvantageMaxPp: number;
  readonly stayUsedInsightsPct: readonly [number, number];
  readonly descentUsedInsightsPct: readonly [number, number];
};

export type TriggersInput = {
  readonly triggeredByBlockOrSuspicionPct: number;
  readonly triggerLeadPp: number;
  readonly noErrorDescentLeadPp: number;
  readonly bestBlockedAttemptLeadPp: number;
  readonly routineCheckPct: number;
  readonly routineCheckSimilarRunPct: number;
  readonly routineLeadPp: number;
  readonly changedPlanPct: number;
  readonly reviseInsightPct: number;
  readonly addDetailPct: number;
  readonly uncoveredFactPct: number;
  readonly changedPlanLeadPp: number;
  readonly confirmOnlyLeadPp: number;
  readonly kappaTrigger: number;
  readonly kappaTarget: number;
};

export type DegradationInput = {
  readonly failureAttribution: { readonly attributedPct: number; readonly wrongItemPct: number };
  readonly descent: DescentInput;
  readonly triggers: TriggersInput;
};

export type SubsetsInput = {
  readonly benchmarks: readonly string[];
  readonly methods: readonly string[];
  readonly rows: readonly {
    readonly benchmark: string;
    readonly method: string;
    readonly failureOnlyRegressionPct: number;
  }[];
  readonly ranks: readonly {
    readonly benchmark: string;
    readonly method: string;
    readonly successOnly: number;
    readonly failureOnly: number;
    readonly mixed: number;
  }[];
};

export type CostInput = {
  readonly testTime: { readonly multiplier: number; readonly gainPp: number };
  readonly buildRows: readonly {
    readonly id: string;
    readonly multiplier: number;
    readonly avg: number;
  }[];
  readonly crossModel: {
    readonly suites: readonly string[];
    readonly rows: readonly { readonly id: MainMethod; readonly scores: readonly number[]; readonly avg: number }[];
  };
};

export type EvidenceEpisode = {
  readonly id: string;
  readonly kind: EpisodeKind;
  readonly detailMissing: boolean;
  readonly linkDepth: number;
  readonly evidenceCatches: boolean;
  readonly withoutMemoryWorks: boolean;
  readonly blocked: boolean;
  readonly difficulty: 'easy' | 'hard';
};

export type EvidenceLinkInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: EvidenceLinkThresholds;
  readonly main: MainInput;
  readonly gainReg: GainRegInput;
  readonly degradation: DegradationInput;
  readonly subsets: SubsetsInput;
  readonly cost: CostInput;
  readonly demo: { readonly episodes: readonly EvidenceEpisode[] };
  readonly notes: readonly string[];
};

export type MainMethodReading = {
  readonly computedAvg: number;
  readonly reportedAvg: number;
  readonly gap: number;
};

export type MainReading = {
  readonly rows: Record<MainMethod, MainMethodReading>;
  readonly maxAbsGap: number;
  readonly suiteWinners: Record<string, MainMethod>;
  readonly wikiTraceBestOnAllSuites: boolean;
  readonly gainOverNoMemory: number;
  readonly gainOverInsights: number;
  readonly gainOverBestBaseline: number;
};

export type GainCellReading = {
  readonly gainCount: number;
  readonly gainRatePct: number;
  readonly recomputedGainRatePct: number;
  readonly gainGapPp: number;
  readonly regCount: number;
  readonly regRatePct: number;
  readonly recomputedRegRatePct: number;
  readonly regGapPp: number;
};

export type GainRegReading = {
  readonly rows: Record<GainMethod, Record<string, GainCellReading>>;
  readonly maxRateGapPp: number;
  readonly gainWinners: Record<string, GainMethod>;
  readonly regWinners: Record<string, GainMethod>;
  readonly gainBenchmarksWon: number;
  readonly regBenchmarksWon: number;
  readonly totals: Record<GainMethod, { readonly gain: number; readonly reg: number }>;
  readonly overall: GainOverallInput;
};

export type DescentReading = DescentInput & {
  readonly hardOverEasyRatio: number;
  readonly descentVsStayMonotone: boolean;
  readonly insightGapMinPp: number;
  readonly insightGapMaxPp: number;
};

export type TriggersReading = TriggersInput & {
  readonly planPartsSumPct: number;
  readonly planPartsGapPp: number;
};

export type DegradationReading = {
  readonly failureAttribution: {
    readonly attributedPct: number;
    readonly wrongItemPct: number;
    readonly otherLinkedPct: number;
    readonly unlinkedPct: number;
  };
  readonly descent: DescentReading;
  readonly triggers: TriggersReading;
};

export type SubsetsReading = {
  readonly failureOnlyRegressionPct: Record<string, Record<string, number>>;
  readonly ranks: Record<
    string,
    Record<string, { readonly successOnly: number; readonly failureOnly: number; readonly mixed: number }>
  >;
  readonly orderingHolds: boolean;
  readonly failureOnlyLowersWikiTrace: boolean;
  readonly failureOnlyDropPp: Record<string, number>;
};

export type TestTimeReading = {
  readonly multiplier: number;
  readonly gainPp: number;
  readonly extraCostPct: number;
  readonly extraPerGainPp: number;
};

export type BuildReading = {
  readonly rows: readonly { readonly id: string; readonly multiplier: number; readonly avg: number }[];
  readonly wikiTraceAvg: number;
  readonly maxBaselineAvg: number;
  readonly bestAugmentedAvg: number;
  readonly wikiTraceMultiplier: number;
  readonly allRowsBelow: boolean;
};

export type CrossModelReading = {
  readonly suites: readonly string[];
  readonly rows: Record<MainMethod, MainMethodReading>;
  readonly maxAbsGap: number;
  readonly wikiTraceBestOnAllSuites: boolean;
  readonly gainOverNoMemory: number;
  readonly gainOverInsights: number;
};

export type CostReading = {
  readonly testTime: TestTimeReading;
  readonly build: BuildReading;
  readonly crossModel: CrossModelReading;
};

export type EvidenceOutcome = { readonly success: boolean; readonly reads: number };

export type EvidencePolicyReading = {
  readonly successPct: number;
  readonly meanReads: number;
  readonly totalReads: number;
};

export type KindReading = { readonly successes: number; readonly total: number };

export type DemoReading = {
  readonly policies: Record<EvidencePolicy, EvidencePolicyReading>;
  readonly byKind: Record<EvidencePolicy, Record<EpisodeKind, KindReading>>;
  readonly gateGainPp: number;
  readonly triggeredReadSaving: number;
  readonly gateVsTriggeredGainPp: number;
  readonly gateFailedIds: readonly string[];
  readonly gateWorseThanInsightsIds: readonly string[];
};

export type EvidenceLinkReading = {
  readonly main: MainReading;
  readonly gainReg: GainRegReading;
  readonly degradation: DegradationReading;
  readonly subsets: SubsetsReading;
  readonly cost: CostReading;
  readonly demo: DemoReading;
};

export type EvidenceLinkVerdict = {
  readonly averageArithmeticReconciles: boolean;
  readonly evidenceLinkedMemoryBestOnEverySuite: boolean;
  readonly evidenceLinkBeatsAverages: boolean;
  readonly gainRateArithmeticHolds: boolean;
  readonly evidenceLinkHighestGain: boolean;
  readonly evidenceLinkLowestRegression: boolean;
  readonly linkedEvidenceCutsRegressions: boolean;
  readonly memoryFailuresTraceToFollowedItems: boolean;
  readonly descentConcentratesOnHard: boolean;
  readonly descentPaysOff: boolean;
  readonly descentReducesInsightReliance: boolean;
  readonly evidenceConsultationChangesPlans: boolean;
  readonly failureDerivedMemoryHelpsMost: boolean;
  readonly evidenceLinkCostIsBounded: boolean;
  readonly evidenceGateReplayRecoversDegradation: boolean;
  readonly replicationVerified: boolean;
};

export type EvidenceLinkRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: EvidenceLinkReading;
  readonly verdict: EvidenceLinkVerdict;
  readonly reference: EvidenceLinkInput['reference'];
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

export function mean4(values: readonly number[]): number {
  return ratio4(
    values.reduce((sum, value) => sum + value, 0),
    values.length,
  );
}

const THRESHOLD_KEYS: readonly (keyof EvidenceLinkThresholds)[] = [
  'avgTolerance',
  'minGainOverNoMemory',
  'minGainOverInsights',
  'minGainOverBestBaseline',
  'maxRateRoundingGapPp',
  'minGainBenchmarksWon',
  'minAttributedPct',
  'minWrongItemPct',
  'minHardOverEasyRatio',
  'minAdvantageMaxPp',
  'minTriggeredPct',
  'minTriggerLeadPp',
  'minBestLeadPp',
  'minRoutineCheckPct',
  'minRoutineSimilarPct',
  'minEvidenceChangedPlanPct',
  'maxPlanPartsGapPp',
  'minKappaTrigger',
  'minKappaTarget',
  'maxTestTimeMultiplier',
  'minTestTimeGainPp',
  'maxExtraCostPerGainPp',
  'minCrossModelGainOverNoMemory',
  'minCrossModelGainOverInsights',
  'maxInsightsOnlyDemoPct',
  'minGateDemoPct',
  'minGateDemoGainPp',
  'maxGateMeanReads',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

const SHA256_RE = /^[0-9a-f]{64}$/;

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

function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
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

function percentPair(value: unknown, label: string, key: string): readonly [number, number] {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new RangeError(`${label} must be a two-entry array`);
  }
  const low = percent(value[0], `${label}[0]`);
  const high = percent(value[1], `${label}[1]`);
  if (low > high) throw new RangeError(`${label}[0] must not exceed ${key}[1]`);
  return [low, high];
}

export function simulateEvidenceEpisode(
  episode: EvidenceEpisode,
  policy: EvidencePolicy,
): EvidenceOutcome {
  const insightAlone = episode.kind === 'correct' && !episode.detailMissing;
  const triggered =
    episode.blocked ||
    episode.detailMissing ||
    episode.kind === 'failedSource' ||
    episode.kind === 'conflicting';
  const descends =
    policy === 'alwaysDescend' ? true : policy === 'insightsOnly' ? false : triggered;
  if (!descends) return { success: insightAlone, reads: 0 };
  if (episode.linkDepth === 0) {
    return {
      success: policy === 'evidenceGate' ? episode.withoutMemoryWorks : insightAlone,
      reads: 0,
    };
  }
  if (policy === 'evidenceGate') {
    const required = episode.kind === 'correct' ? 1 : 2;
    if (episode.linkDepth < required) {
      return { success: episode.withoutMemoryWorks, reads: episode.linkDepth };
    }
    return { success: episode.evidenceCatches || insightAlone, reads: required };
  }
  return { success: episode.evidenceCatches || insightAlone, reads: episode.linkDepth };
}

export function evaluateEvidencePolicy(
  episodes: readonly EvidenceEpisode[],
  policy: EvidencePolicy,
): EvidencePolicyReading {
  let passed = 0;
  let totalReads = 0;
  for (const episode of episodes) {
    const outcome = simulateEvidenceEpisode(episode, policy);
    if (outcome.success) passed += 1;
    totalReads += outcome.reads;
  }
  return {
    successPct: ratePct(passed, episodes.length),
    meanReads: ratio4(totalReads, episodes.length),
    totalReads,
  };
}

export function evaluateEvidenceKinds(
  episodes: readonly EvidenceEpisode[],
  policy: EvidencePolicy,
): Record<EpisodeKind, KindReading> {
  const map = {} as Record<EpisodeKind, KindReading>;
  for (const kind of EPISODE_KINDS) map[kind] = { successes: 0, total: 0 };
  for (const episode of episodes) {
    const entry = map[episode.kind];
    const outcome = simulateEvidenceEpisode(episode, policy);
    map[episode.kind] = {
      successes: entry.successes + (outcome.success ? 1 : 0),
      total: entry.total + 1,
    };
  }
  return map;
}

function validateMain(main: unknown): asserts main is MainInput {
  if (!isObject(main)) throw new RangeError('main must be an object');
  const suites = main['suites'];
  if (!Array.isArray(suites)) throw new RangeError('main.suites must be an array');
  if (suites.length !== SUITE_NAMES.length) {
    throw new RangeError(`main.suites must have ${SUITE_NAMES.length} entries`);
  }
  suites.forEach((suite, index) => nonEmpty(suite, `main.suites[${index}]`));
  if (new Set(suites).size !== suites.length) throw new RangeError('main.suites must be unique');
  const rows = main['rows'];
  if (!Array.isArray(rows)) throw new RangeError('main.rows must be an array');
  if (rows.length !== MAIN_METHODS.length) {
    throw new RangeError(`main rows must have ${MAIN_METHODS.length} entries`);
  }
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`main[${index}] must be an object`);
    if (row['id'] !== MAIN_METHODS[index]) {
      throw new RangeError(`main[${index}].id must be ${MAIN_METHODS[index]}`);
    }
    const scores = row['scores'];
    if (!Array.isArray(scores) || scores.length !== SUITE_NAMES.length) {
      throw new RangeError(`main[${index}].scores must have ${SUITE_NAMES.length} scores`);
    }
    scores.forEach((score, scoreIndex) =>
      percent(score, `main[${index}].scores[${scoreIndex}]`),
    );
    const sd = row['sd'];
    if (!Array.isArray(sd) || sd.length !== SUITE_NAMES.length) {
      throw new RangeError(`main[${index}].sd must have ${SUITE_NAMES.length} deviations`);
    }
    sd.forEach((value, sdIndex) => nonNegative(value, `main[${index}].sd[${sdIndex}]`));
    percent(row['avg'], `main[${index}].avg`);
  });
}

function validateGainReg(gainReg: unknown): asserts gainReg is GainRegInput {
  if (!isObject(gainReg)) throw new RangeError('gainReg must be an object');
  const benchmarks = gainReg['benchmarks'];
  if (!Array.isArray(benchmarks) || benchmarks.length !== GAIN_BENCHMARKS.length) {
    throw new RangeError(`gainReg.benchmarks must have ${GAIN_BENCHMARKS.length} entries`);
  }
  benchmarks.forEach((benchmark, index) => {
    if (benchmark !== GAIN_BENCHMARKS[index]) {
      throw new RangeError(`gainReg.benchmarks[${index}] must be ${GAIN_BENCHMARKS[index]}`);
    }
  });
  const eligible = gainReg['eligible'];
  if (!isObject(eligible)) throw new RangeError('gainReg.eligible must be an object');
  for (const benchmark of GAIN_BENCHMARKS) {
    const block = eligible[benchmark];
    if (!isObject(block)) {
      throw new RangeError(`gainReg.eligible.${benchmark} must be an object`);
    }
    positiveInt(block['gain'], `gainReg.eligible.${benchmark}.gain`);
    positiveInt(block['reg'], `gainReg.eligible.${benchmark}.reg`);
  }
  const rows = gainReg['rows'];
  if (!Array.isArray(rows) || rows.length !== GAIN_METHODS.length) {
    throw new RangeError(`gainReg rows must have ${GAIN_METHODS.length} entries`);
  }
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`gainReg[${index}] must be an object`);
    if (row['id'] !== GAIN_METHODS[index]) {
      throw new RangeError(`gainReg[${index}].id must be ${GAIN_METHODS[index]}`);
    }
    const cells = row['cells'];
    if (!isObject(cells)) throw new RangeError(`gainReg[${index}].cells must be an object`);
    for (const benchmark of GAIN_BENCHMARKS) {
      const cell = cells[benchmark];
      const label = `gainReg[${index}].cells.${benchmark}`;
      if (!isObject(cell)) throw new RangeError(`${label} must be an object`);
      nonNegative(cell['gainCount'], `${label}.gainCount`);
      nonNegative(cell['regCount'], `${label}.regCount`);
      percent(cell['gainRatePct'], `${label}.gainRatePct`);
      percent(cell['regRatePct'], `${label}.regRatePct`);
    }
  });
  const overall = gainReg['overall'];
  if (!isObject(overall)) throw new RangeError('gainReg.overall must be an object');
  percent(overall['rerunRegressionPct'], 'gainReg.overall.rerunRegressionPct');
  percent(overall['insightsRegressionPct'], 'gainReg.overall.insightsRegressionPct');
  percent(overall['wikiTraceRegressionPct'], 'gainReg.overall.wikiTraceRegressionPct');
  const lower = nonNegativeInt(
    overall['suitesLowerThanInsights'],
    'gainReg.overall.suitesLowerThanInsights',
  );
  const total = positiveInt(overall['suitesTotal'], 'gainReg.overall.suitesTotal');
  if (lower > total) {
    throw new RangeError('gainReg.overall.suitesLowerThanInsights must not exceed suitesTotal');
  }
  const gain = overall['gainOverRerunPp'];
  if (!isObject(gain)) throw new RangeError('gainReg.overall.gainOverRerunPp must be an object');
  const min = nonNegative(gain['existingMin'], 'gainReg.overall.gainOverRerunPp.existingMin');
  const max = nonNegative(gain['existingMax'], 'gainReg.overall.gainOverRerunPp.existingMax');
  if (min > max) {
    throw new RangeError(
      'gainReg.overall.gainOverRerunPp.existingMin must not exceed existingMax',
    );
  }
  nonNegative(gain['insightsOnly'], 'gainReg.overall.gainOverRerunPp.insightsOnly');
  nonNegative(gain['wikiTrace'], 'gainReg.overall.gainOverRerunPp.wikiTrace');
  unitInterval(overall['errorRegressionRatio'], 'gainReg.overall.errorRegressionRatio');
}

function validateDegradation(degradation: unknown): asserts degradation is DegradationInput {
  if (!isObject(degradation)) throw new RangeError('degradation must be an object');
  const attribution = degradation['failureAttribution'];
  if (!isObject(attribution)) {
    throw new RangeError('degradation.failureAttribution must be an object');
  }
  const attributed = percent(
    attribution['attributedPct'],
    'degradation.failureAttribution.attributedPct',
  );
  const wrong = percent(
    attribution['wrongItemPct'],
    'degradation.failureAttribution.wrongItemPct',
  );
  if (wrong > attributed) {
    throw new RangeError(
      'degradation.failureAttribution.wrongItemPct must not exceed attributedPct',
    );
  }
  const descent = degradation['descent'];
  if (!isObject(descent)) throw new RangeError('degradation.descent must be an object');
  percent(descent['easyDescendPct'], 'degradation.descent.easyDescendPct');
  percent(descent['hardDescendPct'], 'degradation.descent.hardDescendPct');
  const advMin = nonNegative(descent['advantageMinPp'], 'degradation.descent.advantageMinPp');
  const advMax = nonNegative(descent['advantageMaxPp'], 'degradation.descent.advantageMaxPp');
  if (advMin > advMax) {
    throw new RangeError(
      'degradation.descent.advantageMinPp must not exceed advantageMaxPp',
    );
  }
  const vsStay = descent['descentVsStayPp'];
  if (!isObject(vsStay)) {
    throw new RangeError('degradation.descent.descentVsStayPp must be an object');
  }
  nonNegative(vsStay['easy'], 'degradation.descent.descentVsStayPp.easy');
  nonNegative(vsStay['medium'], 'degradation.descent.descentVsStayPp.medium');
  nonNegative(vsStay['hard'], 'degradation.descent.descentVsStayPp.hard');
  const stayMin = nonNegative(
    descent['stayAdvantageMinPp'],
    'degradation.descent.stayAdvantageMinPp',
  );
  const stayMax = nonNegative(
    descent['stayAdvantageMaxPp'],
    'degradation.descent.stayAdvantageMaxPp',
  );
  if (stayMin > stayMax) {
    throw new RangeError(
      'degradation.descent.stayAdvantageMinPp must not exceed stayAdvantageMaxPp',
    );
  }
  percentPair(
    descent['stayUsedInsightsPct'],
    'degradation.descent.stayUsedInsightsPct',
    'stayUsedInsightsPct',
  );
  percentPair(
    descent['descentUsedInsightsPct'],
    'degradation.descent.descentUsedInsightsPct',
    'descentUsedInsightsPct',
  );
  const triggers = degradation['triggers'];
  if (!isObject(triggers)) throw new RangeError('degradation.triggers must be an object');
  percent(
    triggers['triggeredByBlockOrSuspicionPct'],
    'degradation.triggers.triggeredByBlockOrSuspicionPct',
  );
  nonNegative(triggers['triggerLeadPp'], 'degradation.triggers.triggerLeadPp');
  nonNegative(triggers['noErrorDescentLeadPp'], 'degradation.triggers.noErrorDescentLeadPp');
  nonNegative(
    triggers['bestBlockedAttemptLeadPp'],
    'degradation.triggers.bestBlockedAttemptLeadPp',
  );
  percent(triggers['routineCheckPct'], 'degradation.triggers.routineCheckPct');
  percent(
    triggers['routineCheckSimilarRunPct'],
    'degradation.triggers.routineCheckSimilarRunPct',
  );
  nonNegative(triggers['routineLeadPp'], 'degradation.triggers.routineLeadPp');
  percent(triggers['changedPlanPct'], 'degradation.triggers.changedPlanPct');
  percent(triggers['reviseInsightPct'], 'degradation.triggers.reviseInsightPct');
  percent(triggers['addDetailPct'], 'degradation.triggers.addDetailPct');
  percent(triggers['uncoveredFactPct'], 'degradation.triggers.uncoveredFactPct');
  nonNegative(triggers['changedPlanLeadPp'], 'degradation.triggers.changedPlanLeadPp');
  nonNegative(triggers['confirmOnlyLeadPp'], 'degradation.triggers.confirmOnlyLeadPp');
  unitInterval(triggers['kappaTrigger'], 'degradation.triggers.kappaTrigger');
  unitInterval(triggers['kappaTarget'], 'degradation.triggers.kappaTarget');
}

function validateSubsets(subsets: unknown): asserts subsets is SubsetsInput {
  if (!isObject(subsets)) throw new RangeError('subsets must be an object');
  const benchmarks = subsets['benchmarks'];
  if (!Array.isArray(benchmarks) || benchmarks.length !== SUBSET_BENCHMARKS.length) {
    throw new RangeError(`subsets.benchmarks must have ${SUBSET_BENCHMARKS.length} entries`);
  }
  benchmarks.forEach((benchmark, index) => {
    if (benchmark !== SUBSET_BENCHMARKS[index]) {
      throw new RangeError(`subsets.benchmarks[${index}] must be ${SUBSET_BENCHMARKS[index]}`);
    }
  });
  const methods = subsets['methods'];
  if (!Array.isArray(methods) || methods.length !== SUBSET_METHODS.length) {
    throw new RangeError(`subsets.methods must have ${SUBSET_METHODS.length} entries`);
  }
  methods.forEach((method, index) => {
    if (method !== SUBSET_METHODS[index]) {
      throw new RangeError(`subsets.methods[${index}] must be ${SUBSET_METHODS[index]}`);
    }
  });
  const rows = subsets['rows'];
  if (!Array.isArray(rows) || rows.length !== 4) {
    throw new RangeError('subsets.rows must have 4 entries');
  }
  const seenRows = new Set<string>();
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`subsets.rows[${index}] must be an object`);
    const benchmark = nonEmpty(row['benchmark'], `subsets.rows[${index}].benchmark`);
    if (!(SUBSET_BENCHMARKS as readonly string[]).includes(benchmark)) {
      throw new RangeError(`subsets.rows[${index}].benchmark is not a known subset benchmark`);
    }
    const method = nonEmpty(row['method'], `subsets.rows[${index}].method`);
    if (!(SUBSET_METHODS as readonly string[]).includes(method)) {
      throw new RangeError(`subsets.rows[${index}].method is not a known subset method`);
    }
    const key = `${benchmark}/${method}`;
    if (seenRows.has(key)) throw new RangeError('subsets.rows entries must be unique');
    seenRows.add(key);
    percent(
      row['failureOnlyRegressionPct'],
      `subsets.rows[${index}].failureOnlyRegressionPct`,
    );
  });
  const ranks = subsets['ranks'];
  if (!Array.isArray(ranks) || ranks.length !== 4) {
    throw new RangeError('subsets.ranks must have 4 entries');
  }
  const seenRanks = new Set<string>();
  ranks.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`subsets.ranks[${index}] must be an object`);
    const benchmark = nonEmpty(row['benchmark'], `subsets.ranks[${index}].benchmark`);
    if (!(SUBSET_BENCHMARKS as readonly string[]).includes(benchmark)) {
      throw new RangeError(`subsets.ranks[${index}].benchmark is not a known subset benchmark`);
    }
    const method = nonEmpty(row['method'], `subsets.ranks[${index}].method`);
    if (!(SUBSET_METHODS as readonly string[]).includes(method)) {
      throw new RangeError(`subsets.ranks[${index}].method is not a known subset method`);
    }
    const key = `${benchmark}/${method}`;
    if (seenRanks.has(key)) throw new RangeError('subsets.ranks entries must be unique');
    seenRanks.add(key);
    for (const name of ['successOnly', 'failureOnly', 'mixed']) {
      const rank = finiteNumber(row[name], `subsets.ranks[${index}].${name}`);
      if (!Number.isInteger(rank) || rank < 1 || rank > 3) {
        throw new RangeError(`subsets.ranks[${index}].${name} must be a rank in 1..3`);
      }
    }
  });
}

function validateCost(cost: unknown): asserts cost is CostInput {
  if (!isObject(cost)) throw new RangeError('cost must be an object');
  const testTime = cost['testTime'];
  if (!isObject(testTime)) throw new RangeError('cost.testTime must be an object');
  nonNegative(testTime['multiplier'], 'testTime.multiplier');
  nonNegative(testTime['gainPp'], 'testTime.gainPp');
  const buildRows = cost['buildRows'];
  if (!Array.isArray(buildRows) || buildRows.length !== BUILD_IDS.length) {
    throw new RangeError(`cost.buildRows must have ${BUILD_IDS.length} entries`);
  }
  buildRows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`cost.buildRows[${index}] must be an object`);
    if (row['id'] !== BUILD_IDS[index]) {
      throw new RangeError(`cost.buildRows[${index}].id must be ${BUILD_IDS[index]}`);
    }
    nonNegative(row['multiplier'], `cost.buildRows[${index}].multiplier`);
    percent(row['avg'], `cost.buildRows[${index}].avg`);
  });
  const cross = cost['crossModel'];
  if (!isObject(cross)) throw new RangeError('cost.crossModel must be an object');
  const suites = cross['suites'];
  if (!Array.isArray(suites) || suites.length !== CROSS_SUITES.length) {
    throw new RangeError(`crossModel.suites must have ${CROSS_SUITES.length} entries`);
  }
  suites.forEach((suite, index) => {
    if (suite !== CROSS_SUITES[index]) {
      throw new RangeError(`crossModel.suites[${index}] must be ${CROSS_SUITES[index]}`);
    }
  });
  const rows = cross['rows'];
  if (!Array.isArray(rows) || rows.length !== MAIN_METHODS.length) {
    throw new RangeError(`crossModel rows must have ${MAIN_METHODS.length} entries`);
  }
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`crossModel[${index}] must be an object`);
    if (row['id'] !== MAIN_METHODS[index]) {
      throw new RangeError(`crossModel[${index}].id must be ${MAIN_METHODS[index]}`);
    }
    const scores = row['scores'];
    if (!Array.isArray(scores) || scores.length !== CROSS_SUITES.length) {
      throw new RangeError(
        `crossModel[${index}].scores must have ${CROSS_SUITES.length} scores`,
      );
    }
    scores.forEach((score, scoreIndex) =>
      percent(score, `crossModel[${index}].scores[${scoreIndex}]`),
    );
    percent(row['avg'], `crossModel[${index}].avg`);
  });
}

function validateDemo(demo: unknown): asserts demo is { episodes: readonly EvidenceEpisode[] } {
  if (!isObject(demo)) throw new RangeError('demo must be an object');
  const episodes = demo['episodes'];
  if (!Array.isArray(episodes) || episodes.length === 0) {
    throw new RangeError('demo.episodes must be a non-empty array');
  }
  const ids = new Set<string>();
  episodes.forEach((episode, index) => {
    const label = `demo.episodes[${index}]`;
    if (!isObject(episode)) throw new RangeError(`${label} must be an object`);
    const id = nonEmpty(episode['id'], `${label}.id`);
    if (ids.has(id)) throw new RangeError('demo episode ids must be unique');
    ids.add(id);
    const kind = nonEmpty(episode['kind'], `${label}.kind`);
    if (!(EPISODE_KINDS as readonly string[]).includes(kind)) {
      throw new RangeError(`${label}.kind is not a known episode kind`);
    }
    booleanValue(episode['detailMissing'], `${label}.detailMissing`);
    booleanValue(episode['evidenceCatches'], `${label}.evidenceCatches`);
    booleanValue(episode['withoutMemoryWorks'], `${label}.withoutMemoryWorks`);
    booleanValue(episode['blocked'], `${label}.blocked`);
    const depth = finiteNumber(episode['linkDepth'], `${label}.linkDepth`);
    if (!Number.isInteger(depth) || depth < 0 || depth > 2) {
      throw new RangeError(`${label}.linkDepth must be 0, 1 or 2`);
    }
    const difficulty = nonEmpty(episode['difficulty'], `${label}.difficulty`);
    if (difficulty !== 'easy' && difficulty !== 'hard') {
      throw new RangeError(`${label}.difficulty is not a known difficulty`);
    }
  });
}

function validateInput(input: EvidenceLinkInput): void {
  if (!isObject(input) || input.schema !== EVIDENCE_LINK_GATE_SCHEMA) {
    throw new RangeError('schema mismatch');
  }
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !SHA256_RE.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference)) throw new RangeError('reference must be an object');
  nonEmpty(input.reference.paper, 'reference.paper');
  nonEmpty(input.reference.note, 'reference.note');
  if (!isObject(input.reference.reported)) {
    throw new RangeError('reference.reported must be an object');
  }
  if (!isObject(input.reference.ledger)) {
    throw new RangeError('reference.ledger must be an object');
  }
  nonEmpty(input.reference.ledger.path, 'reference.ledger.path');
  if (
    typeof input.reference.ledger.sha256 !== 'string' ||
    !SHA256_RE.test(input.reference.ledger.sha256)
  ) {
    throw new RangeError('reference.ledger.sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.thresholds)) throw new RangeError('thresholds must be an object');
  for (const key of THRESHOLD_KEYS) nonNegative(input.thresholds[key], `thresholds.${key}`);
  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  input.notes.forEach((note, index) => nonEmpty(note, `notes[${index}]`));

  validateMain(input.main);
  validateGainReg(input.gainReg);
  validateDegradation(input.degradation);
  validateSubsets(input.subsets);
  validateCost(input.cost);
  validateDemo(input.demo);

  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

function methodMap(rows: readonly MainRow[]): Map<MainMethod, MainRow> {
  const map = new Map<MainMethod, MainRow>();
  for (const row of rows) map.set(row.id, row);
  return map;
}

function suiteWinnersOf(
  suites: readonly string[],
  map: Map<MainMethod, MainRow>,
): { winners: Record<string, MainMethod>; allWikiTrace: boolean } {
  const winners: Record<string, MainMethod> = {};
  let allWikiTrace = true;
  suites.forEach((suite, index) => {
    let best: MainMethod = MAIN_METHODS[0];
    let bestScore = (map.get(best) as MainRow).scores[index] as number;
    let unique = true;
    for (const method of MAIN_METHODS) {
      const score = (map.get(method) as MainRow).scores[index] as number;
      if (score > bestScore) {
        best = method;
        bestScore = score;
        unique = true;
      } else if (method !== best && score === bestScore) {
        unique = false;
      }
    }
    winners[suite] = best;
    if (!(unique && best === 'wikiTrace')) allWikiTrace = false;
  });
  return { winners, allWikiTrace };
}

function mainReadingOf(input: MainInput, tolerance: number): MainReading {
  const map = methodMap(input.rows);
  const rows = {} as Record<MainMethod, MainMethodReading>;
  let maxAbsGap = 0;
  for (const method of MAIN_METHODS) {
    const row = map.get(method) as MainRow;
    const computedAvg = mean4(row.scores);
    const gap = round4(computedAvg - row.avg);
    const absolute = round4(Math.abs(gap));
    if (absolute > maxAbsGap) maxAbsGap = absolute;
    rows[method] = { computedAvg, reportedAvg: row.avg, gap };
  }
  const { winners, allWikiTrace } = suiteWinnersOf(input.suites, map);
  const wikiTrace = rows.wikiTrace.computedAvg;
  const bestBaseline = Math.max(
    rows.awm.computedAvg,
    rows.reasoningBank.computedAvg,
    rows.expeL.computedAvg,
  );
  return {
    rows,
    maxAbsGap,
    suiteWinners: winners,
    wikiTraceBestOnAllSuites: allWikiTrace && maxAbsGap <= tolerance,
    gainOverNoMemory: round4(wikiTrace - rows.noMemory.computedAvg),
    gainOverInsights: round4(wikiTrace - rows.insightsOnly.computedAvg),
    gainOverBestBaseline: round4(wikiTrace - bestBaseline),
  };
}

function gainRegReadingOf(input: GainRegInput): GainRegReading {
  const rows = {} as Record<GainMethod, Record<string, GainCellReading>>;
  let maxRateGapPp = 0;
  for (const row of input.rows) {
    const record: Record<string, GainCellReading> = {};
    for (const benchmark of GAIN_BENCHMARKS) {
      const cell = row.cells[benchmark];
      const eligible = input.eligible[benchmark];
      const recomputedGainRatePct = ratePct(cell.gainCount, eligible.gain);
      const recomputedRegRatePct = ratePct(cell.regCount, eligible.reg);
      const gainGapPp = round4(Math.abs(recomputedGainRatePct - cell.gainRatePct));
      const regGapPp = round4(Math.abs(recomputedRegRatePct - cell.regRatePct));
      if (gainGapPp > maxRateGapPp) maxRateGapPp = gainGapPp;
      if (regGapPp > maxRateGapPp) maxRateGapPp = regGapPp;
      record[benchmark] = {
        gainCount: cell.gainCount,
        gainRatePct: cell.gainRatePct,
        recomputedGainRatePct,
        gainGapPp,
        regCount: cell.regCount,
        regRatePct: cell.regRatePct,
        recomputedRegRatePct,
        regGapPp,
      };
    }
    rows[row.id] = record;
  }
  const gainWinners: Record<string, GainMethod> = {};
  const regWinners: Record<string, GainMethod> = {};
  let gainBenchmarksWon = 0;
  let regBenchmarksWon = 0;
  for (const benchmark of GAIN_BENCHMARKS) {
    let bestGain: GainMethod = GAIN_METHODS[0];
    let bestReg: GainMethod = GAIN_METHODS[0];
    for (const method of GAIN_METHODS) {
      const cell = rows[method][benchmark] as GainCellReading;
      if (cell.gainCount > (rows[bestGain][benchmark] as GainCellReading).gainCount) {
        bestGain = method;
      }
      if (cell.regCount < (rows[bestReg][benchmark] as GainCellReading).regCount) {
        bestReg = method;
      }
    }
    gainWinners[benchmark] = bestGain;
    regWinners[benchmark] = bestReg;
    if (bestGain === 'wikiTrace') gainBenchmarksWon += 1;
    if (bestReg === 'wikiTrace') regBenchmarksWon += 1;
  }
  const totals = {} as Record<GainMethod, { readonly gain: number; readonly reg: number }>;
  for (const method of GAIN_METHODS) {
    let gain = 0;
    let reg = 0;
    for (const benchmark of GAIN_BENCHMARKS) {
      const cell = rows[method][benchmark] as GainCellReading;
      gain += cell.gainCount;
      reg += cell.regCount;
    }
    totals[method] = { gain: round4(gain), reg: round4(reg) };
  }
  return {
    rows,
    maxRateGapPp,
    gainWinners,
    regWinners,
    gainBenchmarksWon,
    regBenchmarksWon,
    totals,
    overall: input.overall,
  };
}

function degradationReadingOf(input: DegradationInput): DegradationReading {
  const attributed = input.failureAttribution.attributedPct;
  const wrong = input.failureAttribution.wrongItemPct;
  const descent = input.descent;
  return {
    failureAttribution: {
      attributedPct: attributed,
      wrongItemPct: wrong,
      otherLinkedPct: round4(attributed - wrong),
      unlinkedPct: round4(100 - attributed),
    },
    descent: {
      ...descent,
      hardOverEasyRatio: ratio4(descent.hardDescendPct, descent.easyDescendPct),
      descentVsStayMonotone:
        descent.descentVsStayPp.easy < descent.descentVsStayPp.medium &&
        descent.descentVsStayPp.medium < descent.descentVsStayPp.hard,
      insightGapMinPp: round4(descent.descentUsedInsightsPct[0] - descent.stayUsedInsightsPct[1]),
      insightGapMaxPp: round4(descent.descentUsedInsightsPct[1] - descent.stayUsedInsightsPct[0]),
    },
    triggers: {
      ...input.triggers,
      planPartsSumPct: round4(
        input.triggers.reviseInsightPct +
          input.triggers.addDetailPct +
          input.triggers.uncoveredFactPct,
      ),
      planPartsGapPp: round4(
        Math.abs(
          input.triggers.reviseInsightPct +
            input.triggers.addDetailPct +
            input.triggers.uncoveredFactPct -
            input.triggers.changedPlanPct,
        ),
      ),
    },
  };
}

function defineOwn<T>(target: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}

function ownValue<T>(target: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(target, key) ? target[key] : undefined;
}

function subsetsReadingOf(input: SubsetsInput): SubsetsReading {
  const failureOnlyRegressionPct: Record<string, Record<string, number>> = {};
  for (const row of input.rows) {
    const block = ownValue(failureOnlyRegressionPct, row.benchmark) ?? {};
    defineOwn(block, row.method, row.failureOnlyRegressionPct);
    defineOwn(failureOnlyRegressionPct, row.benchmark, block);
  }
  const ranks: Record<
    string,
    Record<string, { readonly successOnly: number; readonly failureOnly: number; readonly mixed: number }>
  > = {};
  let orderingHolds = true;
  for (const row of input.ranks) {
    const block = ownValue(ranks, row.benchmark) ?? {};
    defineOwn(block, row.method, {
      successOnly: row.successOnly,
      failureOnly: row.failureOnly,
      mixed: row.mixed,
    });
    defineOwn(ranks, row.benchmark, block);
    if (!(row.mixed < row.failureOnly && row.failureOnly < row.successOnly)) {
      orderingHolds = false;
    }
  }
  const failureOnlyDropPp: Record<string, number> = {};
  let failureOnlyLowersWikiTrace = true;
  for (const benchmark of SUBSET_BENCHMARKS) {
    const block = failureOnlyRegressionPct[benchmark] as Record<string, number>;
    const insights = block.insightsOnly as number;
    const wikiTrace = block.wikiTrace as number;
    failureOnlyDropPp[benchmark] = round4(insights - wikiTrace);
    if (!(wikiTrace < insights)) failureOnlyLowersWikiTrace = false;
  }
  return {
    failureOnlyRegressionPct,
    ranks,
    orderingHolds,
    failureOnlyLowersWikiTrace,
    failureOnlyDropPp,
  };
}

function crossModelReadingOf(
  input: CostInput['crossModel'],
  tolerance: number,
): CrossModelReading {
  const rows = {} as Record<MainMethod, MainMethodReading>;
  let maxAbsGap = 0;
  const byId = new Map<MainMethod, { scores: readonly number[]; avg: number }>();
  for (const row of input.rows) byId.set(row.id, { scores: row.scores, avg: row.avg });
  for (const method of MAIN_METHODS) {
    const raw = byId.get(method) as { scores: readonly number[]; avg: number };
    const computedAvg = mean4(raw.scores);
    const gap = round4(computedAvg - raw.avg);
    const absolute = round4(Math.abs(gap));
    if (absolute > maxAbsGap) maxAbsGap = absolute;
    rows[method] = { computedAvg, reportedAvg: raw.avg, gap };
  }
  const winners: MainMethod[] = [];
  for (let index = 0; index < input.suites.length; index += 1) {
    let best: MainMethod = MAIN_METHODS[0];
    let bestScore = -1;
    for (const method of MAIN_METHODS) {
      const score = (byId.get(method) as { scores: readonly number[] }).scores[index] as number;
      if (score > bestScore) {
        bestScore = score;
        best = method;
      }
    }
    winners.push(best);
  }
  return {
    suites: input.suites,
    rows,
    maxAbsGap,
    wikiTraceBestOnAllSuites:
      maxAbsGap <= tolerance && winners.every((winner) => winner === 'wikiTrace'),
    gainOverNoMemory: round4(rows.wikiTrace.computedAvg - rows.noMemory.computedAvg),
    gainOverInsights: round4(rows.wikiTrace.computedAvg - rows.insightsOnly.computedAvg),
  };
}

function costReadingOf(input: CostInput, tolerance: number): CostReading {
  const extraCostPct = round4((input.testTime.multiplier - 1) * 100);
  const rows = input.buildRows.map((row) => ({
    id: row.id,
    multiplier: row.multiplier,
    avg: row.avg,
  }));
  const wikiTraceRow = rows.find((row) => row.id === 'wikiTrace') as {
    multiplier: number;
    avg: number;
  };
  const baselines = rows.filter((row) => row.id !== 'wikiTrace');
  const bestAugmented = baselines
    .filter((row) => row.multiplier > 1)
    .reduce((max, row) => Math.max(max, row.avg), 0);
  return {
    testTime: {
      multiplier: input.testTime.multiplier,
      gainPp: input.testTime.gainPp,
      extraCostPct,
      extraPerGainPp: ratio4(extraCostPct, input.testTime.gainPp),
    },
    build: {
      rows,
      wikiTraceAvg: wikiTraceRow.avg,
      maxBaselineAvg: baselines.reduce((max, row) => Math.max(max, row.avg), 0),
      bestAugmentedAvg: round4(bestAugmented),
      wikiTraceMultiplier: wikiTraceRow.multiplier,
      allRowsBelow: baselines.every((row) => row.avg < wikiTraceRow.avg),
    },
    crossModel: crossModelReadingOf(input.crossModel, tolerance),
  };
}

function demoReadingOf(episodes: readonly EvidenceEpisode[]): DemoReading {
  const policies = {} as Record<EvidencePolicy, EvidencePolicyReading>;
  const byKind = {} as Record<EvidencePolicy, Record<EpisodeKind, KindReading>>;
  for (const policy of DEMO_POLICIES) {
    policies[policy] = evaluateEvidencePolicy(episodes, policy);
    byKind[policy] = evaluateEvidenceKinds(episodes, policy);
  }
  const gate = policies.evidenceGate;
  const insights = policies.insightsOnly;
  const always = policies.alwaysDescend;
  const triggered = policies.triggeredDescend;
  const gateFailedIds: string[] = [];
  const gateWorseThanInsightsIds: string[] = [];
  for (const episode of episodes) {
    const gateOutcome = simulateEvidenceEpisode(episode, 'evidenceGate');
    const insightsOutcome = simulateEvidenceEpisode(episode, 'insightsOnly');
    if (!gateOutcome.success) gateFailedIds.push(episode.id);
    if (insightsOutcome.success && !gateOutcome.success) gateWorseThanInsightsIds.push(episode.id);
  }
  return {
    policies,
    byKind,
    gateGainPp: round4(gate.successPct - insights.successPct),
    triggeredReadSaving: round4(always.meanReads - triggered.meanReads),
    gateVsTriggeredGainPp: round4(gate.successPct - triggered.successPct),
    gateFailedIds,
    gateWorseThanInsightsIds,
  };
}

export function buildEvidenceLinkGate(input: EvidenceLinkInput): EvidenceLinkRecord {
  validateInput(input);
  const t = input.thresholds;
  const main = mainReadingOf(input.main, t.avgTolerance);
  const gainReg = gainRegReadingOf(input.gainReg);
  const degradation = degradationReadingOf(input.degradation);
  const subsets = subsetsReadingOf(input.subsets);
  const cost = costReadingOf(input.cost, t.avgTolerance);
  const demo = demoReadingOf(input.demo.episodes);
  const overall = gainReg.overall;
  const descent = degradation.descent;
  const triggers = degradation.triggers;
  const gateKinds = demo.byKind.evidenceGate;
  const insightsKinds = demo.byKind.insightsOnly;

  const averageArithmeticReconciles =
    main.maxAbsGap <= t.avgTolerance && cost.crossModel.maxAbsGap <= t.avgTolerance;

  const bestTotalsGain = Math.max(
    gainReg.totals.awm.gain,
    gainReg.totals.reasoningBank.gain,
    gainReg.totals.expeL.gain,
    gainReg.totals.insightsOnly.gain,
  );
  const bestTotalsReg = Math.min(
    gainReg.totals.awm.reg,
    gainReg.totals.reasoningBank.reg,
    gainReg.totals.expeL.reg,
    gainReg.totals.insightsOnly.reg,
  );

  const evidenceLinkedMemoryBestOnEverySuite = main.wikiTraceBestOnAllSuites;

  const evidenceLinkBeatsAverages =
    main.gainOverNoMemory >= t.minGainOverNoMemory &&
    main.gainOverInsights >= t.minGainOverInsights &&
    main.gainOverBestBaseline >= t.minGainOverBestBaseline;

  const gainRateArithmeticHolds = gainReg.maxRateGapPp <= t.maxRateRoundingGapPp;

  const evidenceLinkHighestGain =
    gainReg.gainBenchmarksWon >= t.minGainBenchmarksWon &&
    gainReg.totals.wikiTrace.gain > bestTotalsGain;

  const evidenceLinkLowestRegression =
    gainReg.regBenchmarksWon === GAIN_BENCHMARKS.length &&
    gainReg.totals.wikiTrace.reg < bestTotalsReg;

  const linkedEvidenceCutsRegressions =
    overall.wikiTraceRegressionPct <= overall.insightsRegressionPct &&
    overall.insightsRegressionPct < overall.rerunRegressionPct &&
    overall.suitesLowerThanInsights >= overall.suitesTotal - 1 &&
    overall.gainOverRerunPp.wikiTrace > overall.gainOverRerunPp.insightsOnly &&
    overall.gainOverRerunPp.insightsOnly > overall.gainOverRerunPp.existingMax &&
    overall.errorRegressionRatio <= 0.5;

  const attributes = degradation.failureAttribution;
  const memoryFailuresTraceToFollowedItems =
    attributes.attributedPct >= t.minAttributedPct &&
    attributes.wrongItemPct >= t.minWrongItemPct &&
    attributes.otherLinkedPct > 0 &&
    attributes.unlinkedPct > 0;

  const descentConcentratesOnHard =
    descent.hardDescendPct > descent.easyDescendPct &&
    descent.hardOverEasyRatio >= t.minHardOverEasyRatio;

  const descentPaysOff =
    descent.advantageMinPp > 0 &&
    descent.advantageMaxPp >= t.minAdvantageMaxPp &&
    descent.descentVsStayMonotone &&
    descent.descentVsStayPp.hard >= 4 &&
    descent.stayAdvantageMinPp > 0;

  const descentReducesInsightReliance =
    descent.stayUsedInsightsPct[1] < descent.descentUsedInsightsPct[0] &&
    descent.insightGapMinPp > 0;

  const evidenceConsultationChangesPlans =
    triggers.triggeredByBlockOrSuspicionPct >= t.minTriggeredPct &&
    triggers.triggerLeadPp >= t.minTriggerLeadPp &&
    triggers.bestBlockedAttemptLeadPp >= t.minBestLeadPp &&
    triggers.routineCheckPct >= t.minRoutineCheckPct &&
    triggers.routineCheckSimilarRunPct >= t.minRoutineSimilarPct &&
    triggers.changedPlanPct >= t.minEvidenceChangedPlanPct &&
    triggers.planPartsGapPp <= t.maxPlanPartsGapPp &&
    triggers.changedPlanLeadPp > triggers.confirmOnlyLeadPp &&
    triggers.kappaTrigger >= t.minKappaTrigger &&
    triggers.kappaTarget >= t.minKappaTarget;

  const failureDerivedMemoryHelpsMost =
    subsets.orderingHolds && subsets.failureOnlyLowersWikiTrace;

  const evidenceLinkCostIsBounded =
    cost.testTime.multiplier <= t.maxTestTimeMultiplier &&
    cost.testTime.gainPp >= t.minTestTimeGainPp &&
    cost.testTime.extraPerGainPp <= t.maxExtraCostPerGainPp &&
    cost.build.allRowsBelow &&
    cost.build.wikiTraceMultiplier === 1 &&
    cost.crossModel.wikiTraceBestOnAllSuites &&
    cost.crossModel.gainOverNoMemory >= t.minCrossModelGainOverNoMemory &&
    cost.crossModel.gainOverInsights >= t.minCrossModelGainOverInsights;

  const evidenceGateReplayRecoversDegradation =
    demo.policies.insightsOnly.successPct <= t.maxInsightsOnlyDemoPct &&
    demo.policies.evidenceGate.successPct >= t.minGateDemoPct &&
    demo.gateGainPp >= t.minGateDemoGainPp &&
    demo.policies.triggeredDescend.successPct === demo.policies.alwaysDescend.successPct &&
    demo.policies.triggeredDescend.meanReads < demo.policies.alwaysDescend.meanReads &&
    demo.policies.evidenceGate.meanReads <= t.maxGateMeanReads &&
    demo.policies.evidenceGate.meanReads < demo.policies.alwaysDescend.meanReads &&
    demo.policies.evidenceGate.successPct > demo.policies.triggeredDescend.successPct &&
    gateKinds.wrong.successes > insightsKinds.wrong.successes &&
    gateKinds.outOfScope.successes > insightsKinds.outOfScope.successes &&
    gateKinds.conflicting.successes > insightsKinds.conflicting.successes &&
    gateKinds.failedSource.successes > insightsKinds.failedSource.successes &&
    demo.gateWorseThanInsightsIds.length === 0;

  const core = [
    averageArithmeticReconciles,
    evidenceLinkedMemoryBestOnEverySuite,
    evidenceLinkBeatsAverages,
    gainRateArithmeticHolds,
    evidenceLinkHighestGain,
    evidenceLinkLowestRegression,
    linkedEvidenceCutsRegressions,
    memoryFailuresTraceToFollowedItems,
    descentConcentratesOnHard,
    descentPaysOff,
    descentReducesInsightReliance,
    evidenceConsultationChangesPlans,
    failureDerivedMemoryHelpsMost,
    evidenceLinkCostIsBounded,
    evidenceGateReplayRecoversDegradation,
  ];
  const verdict: EvidenceLinkVerdict = {
    averageArithmeticReconciles,
    evidenceLinkedMemoryBestOnEverySuite,
    evidenceLinkBeatsAverages,
    gainRateArithmeticHolds,
    evidenceLinkHighestGain,
    evidenceLinkLowestRegression,
    linkedEvidenceCutsRegressions,
    memoryFailuresTraceToFollowedItems,
    descentConcentratesOnHard,
    descentPaysOff,
    descentReducesInsightReliance,
    evidenceConsultationChangesPlans,
    failureDerivedMemoryHelpsMost,
    evidenceLinkCostIsBounded,
    evidenceGateReplayRecoversDegradation,
    replicationVerified: core.every((value) => value),
  };

  return {
    schema: EVIDENCE_LINK_GATE_SCHEMA,
    metric: input.metric ?? EVIDENCE_LINK_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: { main, gainReg, degradation, subsets, cost, demo },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'evidence-link arithmetic and descent replay over a committed fixture',
        status: 'comparable',
        reason:
          'Main-table averages, gain/regression recomputation, attribution and trigger readings, subset ordering, cost/budget/cross-model margins and the deterministic evidence-descent replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2611.14320v1 eight-suite study',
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
        name: 'a measured evidence-link run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The descent replay is synthetic; an on-policy evidence-link run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The evidence-descent replay is a deterministic 12-episode synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'Printed gain and regression percentages can differ from count/eligible by at most one point because trial averages are rounded; the gate enforces a 1.5-point tolerance and discloses it.',
      'No token or price column is reported; the 1.17x test-time multiplier and build-budget multipliers are the reported cost anchors and no CNY claim is made.',
      'The paper does not number failure categories B-D separately, does not report per-layer or per-tool ablations, and relies on LLM judges for attribution and descent labels.',
    ],
  };
}

export function checkEvidenceLinkGate(
  record: EvidenceLinkRecord,
  input: EvidenceLinkInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildEvidenceLinkGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('evidence-link: the record does not recompute from its inputs');
  }
}

export function evidenceLinkGateLines(record: EvidenceLinkRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const m = r.main;
  const g = r.gainReg;
  const d = r.degradation;
  const s = r.subsets;
  const c = r.cost;
  const demo = r.demo;
  const benchmarkList = GAIN_BENCHMARKS.join('/');
  return [
    `metric: ${record.metric}`,
    `main: computed averages ${MAIN_METHODS.map((method) => `${method} ${m.rows[method].computedAvg}`).join(' ')}; max gap ${m.maxAbsGap}; gains over noMemory ${m.gainOverNoMemory} over insights ${m.gainOverInsights} over best baseline ${m.gainOverBestBaseline}; best on all suites ${status(m.wikiTraceBestOnAllSuites)}`,
    `suites: winners ${SUITE_NAMES.map((suite) => `${suite}:${m.suiteWinners[suite]}`).join(' ')}`,
    `gain/reg: max rate gap ${g.maxRateGapPp}; gain winners ${benchmarkList.split('/').map((benchmark) => `${benchmark}:${g.gainWinners[benchmark]}`).join(' ')}; reg winners ${benchmarkList.split('/').map((benchmark) => `${benchmark}:${g.regWinners[benchmark]}`).join(' ')}; won gain ${g.gainBenchmarksWon} reg ${g.regBenchmarksWon}`,
    `gain/reg totals: ${GAIN_METHODS.map((method) => `${method} gain ${g.totals[method].gain} reg ${g.totals[method].reg}`).join('; ')}`,
    `overall: regression rerun ${g.overall.rerunRegressionPct} insights ${g.overall.insightsRegressionPct} wikiTrace ${g.overall.wikiTraceRegressionPct}; lower suites ${g.overall.suitesLowerThanInsights}/${g.overall.suitesTotal}; gain over rerun existing ${g.overall.gainOverRerunPp.existingMin}-${g.overall.gainOverRerunPp.existingMax} insights ${g.overall.gainOverRerunPp.insightsOnly} wikiTrace ${g.overall.gainOverRerunPp.wikiTrace}; error ratio ${g.overall.errorRegressionRatio}`,
    `attribution: attributed ${d.failureAttribution.attributedPct} wrong item ${d.failureAttribution.wrongItemPct} other linked ${d.failureAttribution.otherLinkedPct} unlinked ${d.failureAttribution.unlinkedPct}`,
    `descent: easy ${d.descent.easyDescendPct} hard ${d.descent.hardDescendPct} ratio ${d.descent.hardOverEasyRatio}; advantage ${d.descent.advantageMinPp}-${d.descent.advantageMaxPp}; vs stay ${d.descent.descentVsStayPp.easy}/${d.descent.descentVsStayPp.medium}/${d.descent.descentVsStayPp.hard} monotone ${status(d.descent.descentVsStayMonotone)}; stay ${d.descent.stayAdvantageMinPp}-${d.descent.stayAdvantageMaxPp}; used insights stay ${d.descent.stayUsedInsightsPct.join('-')} descent ${d.descent.descentUsedInsightsPct.join('-')} gap ${d.descent.insightGapMinPp}-${d.descent.insightGapMaxPp}`,
    `triggers: triggered ${d.triggers.triggeredByBlockOrSuspicionPct} lead ${d.triggers.triggerLeadPp}; noError ${d.triggers.noErrorDescentLeadPp} best ${d.triggers.bestBlockedAttemptLeadPp}; routine ${d.triggers.routineCheckPct} similar ${d.triggers.routineCheckSimilarRunPct} lead ${d.triggers.routineLeadPp}; changed ${d.triggers.changedPlanPct} parts ${d.triggers.reviseInsightPct}/${d.triggers.addDetailPct}/${d.triggers.uncoveredFactPct} sum ${d.triggers.planPartsSumPct} gap ${d.triggers.planPartsGapPp} lead ${d.triggers.changedPlanLeadPp} confirm ${d.triggers.confirmOnlyLeadPp}; kappa ${d.triggers.kappaTrigger}/${d.triggers.kappaTarget}`,
    `subsets: failure-only regression ${SUBSET_BENCHMARKS.map((benchmark) => `${benchmark} ${s.failureOnlyRegressionPct[benchmark]?.insightsOnly}/${s.failureOnlyRegressionPct[benchmark]?.wikiTrace}`).join(' ')}; drop ${SUBSET_BENCHMARKS.map((benchmark) => `${benchmark}:${s.failureOnlyDropPp[benchmark]}`).join(' ')}; ordering ${status(s.orderingHolds)} lowers ${status(s.failureOnlyLowersWikiTrace)}`,
    `cost: test multiplier ${c.testTime.multiplier} gain ${c.testTime.gainPp} extra ${c.testTime.extraCostPct} perGain ${c.testTime.extraPerGainPp}; build wikiTrace ${c.build.wikiTraceAvg} baseline max ${c.build.maxBaselineAvg} augmented best ${c.build.bestAugmentedAvg} multiplier ${c.build.wikiTraceMultiplier} all below ${status(c.build.allRowsBelow)}; cross model best ${status(c.crossModel.wikiTraceBestOnAllSuites)} max gap ${c.crossModel.maxAbsGap} gains noMemory ${c.crossModel.gainOverNoMemory} insights ${c.crossModel.gainOverInsights}`,
    `demo: ${DEMO_POLICIES.map((policy) => `${policy} ${demo.policies[policy].successPct}% reads ${demo.policies[policy].meanReads}`).join('; ')}; gate gain ${demo.gateGainPp} read saving ${demo.triggeredReadSaving} vs triggered ${demo.gateVsTriggeredGainPp}; failed ${demo.gateFailedIds.join(',')} worse than insights ${demo.gateWorseThanInsightsIds.join(',') || 'none'}; kinds wrong ${demo.byKind.insightsOnly.wrong.successes}->${demo.byKind.evidenceGate.wrong.successes} outOfScope ${demo.byKind.insightsOnly.outOfScope.successes}->${demo.byKind.evidenceGate.outOfScope.successes} conflicting ${demo.byKind.insightsOnly.conflicting.successes}->${demo.byKind.evidenceGate.conflicting.successes} failedSource ${demo.byKind.insightsOnly.failedSource.successes}->${demo.byKind.evidenceGate.failedSource.successes}`,
    'cost proxy: test-time multiplier and build-budget multipliers; no token or price column reported',
    `average arithmetic reconciles: ${status(v.averageArithmeticReconciles)}`,
    `evidence-linked memory best on every suite: ${status(v.evidenceLinkedMemoryBestOnEverySuite)}`,
    `evidence link beats averages: ${status(v.evidenceLinkBeatsAverages)}`,
    `gain rate arithmetic holds: ${status(v.gainRateArithmeticHolds)}`,
    `evidence-linked memory highest gain: ${status(v.evidenceLinkHighestGain)}`,
    `evidence-linked memory lowest regression: ${status(v.evidenceLinkLowestRegression)}`,
    `linked evidence cuts regressions: ${status(v.linkedEvidenceCutsRegressions)}`,
    `memory failures trace to followed items: ${status(v.memoryFailuresTraceToFollowedItems)}`,
    `descent concentrates on hard tasks: ${status(v.descentConcentratesOnHard)}`,
    `descent pays off: ${status(v.descentPaysOff)}`,
    `descent reduces insight reliance: ${status(v.descentReducesInsightReliance)}`,
    `evidence consultation changes plans: ${status(v.evidenceConsultationChangesPlans)}`,
    `failure-derived memory helps most: ${status(v.failureDerivedMemoryHelpsMost)}`,
    `evidence link cost is bounded: ${status(v.evidenceLinkCostIsBounded)}`,
    `evidence gate replay recovers degradation: ${status(v.evidenceGateReplayRecoversDegradation)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

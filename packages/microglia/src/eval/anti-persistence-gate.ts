/**
 * R355 — anti-persistence: synthesized abstractions persisted for later reuse reproduce
 * the errors they were distilled from, while the trajectories they were synthesized
 * from stay useful.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked stale precedent, R350 screened poisoned
 * writes, R351 measured interference, R352 routed read breadth, R353 gated silent
 * interface drift and R354 linked lessons to evidence. arXiv 2610.27406v1 (More Memory,
 * Worse Agents) isolates *error reproduction*: an abstraction inferred from a failed
 * run is stored, retrieved, executed, fails again, and a fresh abstraction derived from
 * that new failed trajectory re-encodes the same error. Across ALFWorld, WebShop and
 * ScienceWorld with three backbones, discarding synthesized guidance after use
 * (anti-persistence) reaches 59.9% mean held-out success vs 53.5% for trajectory memory,
 * 49.0% for abstraction memory, 49.3% for joint memory and 52.9% for Reflexion, with the
 * lowest mean call cost (9.3 vs 9.5/10.2/9.5). Persisting the same guidance instead of
 * discarding it loses 28.0/12.3/3.3/6.7 points in the four settings that compare them;
 * toxic skill content scores below no skill (20.0 vs 23.0, useful 40.0); a filter that
 * lifts abstraction memory (38.7 -> 46.0) lowers anti-persistence (56.0 -> 44.0) when
 * its frozen skills are added as a persistent layer.
 *
 * ## Mechanism held by this gate
 *
 *   main           = 3x3 x 8-method success table, cell winners, mean gains, lead counts
 *   cost           = per-task LLM-call table and the nine-setting summary reconciliation
 *   discard        = persist vs discard comparisons with recomputed deltas
 *   stats          = paired differences, CIs, Holm p-values and positive-cell counts
 *   gammaSweep     = recency-decay sweep (default best, non-monotone)
 *   trajectoryBudget / logBudget = retrieval-budget sweeps (interior default best)
 *   skillContent   = controlled useful-vs-toxic skill content on 30 tasks
 *   retention      = selective skill retention with a frozen persistent layer
 *   provenance     = descriptive parent-flag association, explicitly non-causal
 *   worked         = the printed UCB worked example recomputed from reward and counts
 *   probe          = cost penalty flips a mode choice on a fixed outcome log
 *   demo           = deterministic 12-episode replay: adaptive selector, discarded vs
 *                    persisted guidance, error-reproduction counter
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture
 * whose serialized bytes leak a domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';

export const ANTI_PERSISTENCE_GATE_SCHEMA = 'microglia.anti-persistence-gate/1';
export const ANTI_PERSISTENCE_GATE_METRIC = 'anti-persistence@trace-gate@1';

export const ANTI_MODES = ['none', 'imitation', 'strategic', 'corrective'] as const;
export type AntiMode = (typeof ANTI_MODES)[number];

export const MAIN_METHODS = [
  'react',
  'reflexion',
  'expeL',
  'autoRefine',
  'trajMem',
  'absMem',
  'jointMem',
  'antiPersist',
] as const;
export type MainMethod = (typeof MAIN_METHODS)[number];

export const MEMORY_METHODS = ['trajMem', 'absMem', 'jointMem', 'antiPersist'] as const;
export type MemoryMethod = (typeof MEMORY_METHODS)[number];

export const DEMO_POLICIES = [
  'noMemory',
  'noneOnly',
  'alwaysStrategic',
  'banditDiscard',
  'banditPersist',
] as const;
export type DemoPolicy = (typeof DEMO_POLICIES)[number];

export const REPORTED_AVERAGE_KEYS = [
  'reflexion',
  'trajMem',
  'absMem',
  'jointMem',
  'antiPersist',
] as const;
export type ReportedAverageKey = (typeof REPORTED_AVERAGE_KEYS)[number];

export const STAT_BASELINES = [
  'ReAct',
  'Reflexion',
  'ExpeL',
  'AutoRefine',
  'Trajectory memory',
  'Abstraction memory',
  'Joint memory',
] as const;
export type StatBaseline = (typeof STAT_BASELINES)[number];

export const STAT_METHOD: Record<StatBaseline, MainMethod> = {
  ReAct: 'react',
  Reflexion: 'reflexion',
  ExpeL: 'expeL',
  AutoRefine: 'autoRefine',
  'Trajectory memory': 'trajMem',
  'Abstraction memory': 'absMem',
  'Joint memory': 'jointMem',
};

export type AntiPersistenceThresholds = {
  readonly avgTolerance: number;
  readonly maxStatsGapPp: number;
  readonly maxCostSummaryGap: number;
  readonly minLeadCells: number;
  readonly minMeanGainOverTrajPp: number;
  readonly minMeanGainOverReflexionPp: number;
  readonly minDiscardGainPp: number;
  readonly minDiscardSettings: number;
  readonly maxMeanCalls: number;
  readonly maxWorkedGap: number;
  readonly minSkillGainPp: number;
  readonly minToxicDropPp: number;
  readonly minFilterGainPp: number;
  readonly minFilterHarmPp: number;
  readonly minProvenanceGap: number;
  readonly minSweepLeadPp: number;
  readonly minDiscardDemoPct: number;
  readonly minDiscardDemoGainPp: number;
  readonly minDemoLeadPp: number;
  readonly minExplorationDifferences: number;
};

export type MainRowInput = {
  readonly id: MainMethod;
  readonly scores: readonly number[];
  readonly sd: readonly number[];
};

export type MainInput = {
  readonly backbones: readonly string[];
  readonly benches: readonly string[];
  readonly rows: readonly MainRowInput[];
  readonly reportedAverages: Record<ReportedAverageKey, number>;
};

export type CostRowInput = {
  readonly id: MemoryMethod;
  readonly calls: readonly number[];
  readonly sd: readonly number[];
};

export type CostSummaryInput = {
  readonly id: MemoryMethod;
  readonly calls: number;
  readonly successPct: number;
};

export type CostInput = {
  readonly rows: readonly CostRowInput[];
  readonly summary: readonly CostSummaryInput[];
};

export type DiscardRowInput = {
  readonly backbone: string;
  readonly bench: string;
  readonly discard: number;
  readonly persist: number;
  readonly reportedDelta: number;
};

export type DiscardInput = {
  readonly rows: readonly DiscardRowInput[];
};

export type StatsRowInput = {
  readonly baseline: StatBaseline;
  readonly meanDelta: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly tP: number;
  readonly holmT: number;
  readonly wP: number;
  readonly holmW: number;
  readonly positiveCells: number;
};

export type StatsInput = {
  readonly rows: readonly StatsRowInput[];
};

export type SweepPointInput = {
  readonly value: number;
  readonly alf: number;
  readonly web: number;
};

export type SweepInput = {
  readonly bench: readonly string[];
  readonly default: number;
  readonly points: readonly SweepPointInput[];
};

export type SkillContentInput = {
  readonly tasks: number;
  readonly noSkill: number;
  readonly useful: number;
  readonly toxic: number;
};

export type RetentionInput = {
  readonly absBefore: number;
  readonly absAfter: number;
  readonly antiBefore: number;
  readonly antiAfter: number;
};

export type ProvenanceInput = {
  readonly settings: number;
  readonly positiveSettingsLowerBound: number;
  readonly maxGap: number;
  readonly maxGapSetting: string;
  readonly causalIdentified: boolean;
};

export type WorkedModeInput = {
  readonly mode: AntiMode;
  readonly nMu: number;
  readonly reward: number;
  readonly reportedUcb: number;
};

export type WorkedInput = {
  readonly c: number;
  readonly totalEntries: number;
  readonly rows: readonly WorkedModeInput[];
};

export type ProbeEntryInput = {
  readonly mode: AntiMode;
  readonly y: number;
  readonly kappa: number;
  readonly sim: number;
  readonly t: number;
};

export type ProbeInput = {
  readonly entries: readonly ProbeEntryInput[];
  readonly gamma: number;
  readonly c: number;
  readonly neighbors: number;
  readonly lowLambda: number;
  readonly highLambda: number;
  readonly lowPick: AntiMode;
  readonly highPick: AntiMode;
};

export type DemoEpisode = {
  readonly id: string;
  readonly family: string;
  readonly noMemoryWorks: number;
  readonly toxic: boolean;
  readonly kappa: Record<AntiMode, number>;
  readonly outcomes: Record<AntiMode, number>;
  readonly sims: readonly number[];
};

export type DemoConfig = {
  readonly warmup: number;
  readonly gamma: number;
  readonly c: number;
  readonly lambda: number;
  readonly neighbors: number;
};

export type DemoInput = DemoConfig & {
  readonly episodes: readonly DemoEpisode[];
};

export type AntiPersistenceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly reported: Record<string, unknown>;
    readonly ledger: { readonly path: string; readonly sha256: string };
  };
  readonly thresholds: AntiPersistenceThresholds;
  readonly main: MainInput;
  readonly cost: CostInput;
  readonly discard: DiscardInput;
  readonly stats: StatsInput;
  readonly gammaSweep: SweepInput;
  readonly trajectoryBudget: SweepInput;
  readonly logBudget: SweepInput;
  readonly skillContent: SkillContentInput;
  readonly retention: RetentionInput;
  readonly provenance: ProvenanceInput;
  readonly worked: WorkedInput;
  readonly probe: ProbeInput;
  readonly demo: DemoInput;
  readonly notes: readonly string[];
};

export type LogEntry = {
  readonly mode: AntiMode;
  readonly y: number;
  readonly kappa: number;
  readonly t: number;
};

export type SelectParams = {
  readonly gamma: number;
  readonly c: number;
  readonly lambda: number;
  readonly neighbors: number;
};

export type ReportedGap = {
  readonly reported: number;
  readonly computed: number;
  readonly gap: number;
};

export type MainReading = {
  readonly averages: Record<MainMethod, number>;
  readonly reportedGaps: Record<ReportedAverageKey, ReportedGap>;
  readonly maxAbsGap: number;
  readonly cellWinners: readonly MainMethod[];
  readonly antiWins: number;
  readonly antiLeadOverTraj: number;
  readonly antiLeadOverAbs: number;
  readonly antiLeadOverJoint: number;
  readonly absBelowTraj: number;
  readonly jointBelowTraj: number;
  readonly antiMeanGainOverTraj: number;
  readonly antiMeanGainOverReflexion: number;
  readonly antiMeanGainOverAbs: number;
  readonly antiMeanGainOverJoint: number;
};

export type CostSummaryReading = {
  readonly computedCalls: number;
  readonly reportedCalls: number;
  readonly callGap: number;
  readonly computedSuccessPct: number;
  readonly reportedSuccessPct: number;
  readonly successGapPp: number;
};

export type CostReading = {
  readonly means: Record<MemoryMethod, number>;
  readonly summary: Record<MemoryMethod, CostSummaryReading>;
  readonly maxSummaryGap: number;
  readonly lowestCallsMethod: MemoryMethod;
  readonly antiLowestCalls: boolean;
};

export type DiscardRowReading = {
  readonly backbone: string;
  readonly bench: string;
  readonly discard: number;
  readonly persist: number;
  readonly computedDelta: number;
  readonly reportedDelta: number;
  readonly deltaGap: number;
};

export type DiscardReading = {
  readonly rows: readonly DiscardRowReading[];
  readonly minDelta: number;
  readonly maxDeltaGap: number;
  readonly allPositive: boolean;
};

export type StatsRowReading = {
  readonly baseline: StatBaseline;
  readonly method: MainMethod;
  readonly reportedMeanDelta: number;
  readonly computedMeanDelta: number;
  readonly meanGapPp: number;
  readonly reportedPositiveCells: number;
  readonly computedPositiveCells: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly ciContainsComputed: boolean;
  readonly tP: number;
  readonly holmT: number;
  readonly wP: number;
  readonly holmW: number;
};

export type StatsReading = {
  readonly rows: readonly StatsRowReading[];
  readonly maxMeanGapPp: number;
  readonly allCiContainComputed: boolean;
  readonly allHolmBelowFive: boolean;
};

export type SweepReading = {
  readonly bench: readonly string[];
  readonly default: number;
  readonly points: readonly SweepPointInput[];
  readonly defaultAlf: number;
  readonly defaultWeb: number;
  readonly bestAltAlf: number;
  readonly bestAltWeb: number;
  readonly minLeadPp: number;
  readonly defaultBestBoth: boolean;
  readonly nonMonotone: boolean;
};

export type SkillReading = {
  readonly tasks: number;
  readonly noSkill: number;
  readonly useful: number;
  readonly toxic: number;
  readonly usefulGainPp: number;
  readonly toxicDropPp: number;
};

export type RetentionReading = {
  readonly absBefore: number;
  readonly absAfter: number;
  readonly antiBefore: number;
  readonly antiAfter: number;
  readonly absGainPp: number;
  readonly antiHarmPp: number;
};

export type ProvenanceReading = {
  readonly settings: number;
  readonly positiveSettingsLowerBound: number;
  readonly maxGap: number;
  readonly maxGapSetting: string;
  readonly causalIdentified: boolean;
  readonly majorityPositive: boolean;
};

export type WorkedRowReading = {
  readonly mode: AntiMode;
  readonly nMu: number;
  readonly reward: number;
  readonly reportedUcb: number;
  readonly computedUcb: number;
  readonly gap: number;
};

export type WorkedReading = {
  readonly rows: readonly WorkedRowReading[];
  readonly maxGap: number;
  readonly winner: AntiMode;
};

export type ProbeReading = {
  readonly lowPickComputed: AntiMode;
  readonly highPickComputed: AntiMode;
  readonly lowPickMatches: boolean;
  readonly highPickMatches: boolean;
  readonly flipped: boolean;
};

export type DemoPolicyReading = {
  readonly successes: number;
  readonly total: number;
  readonly successPct: number;
  readonly totalCalls: number;
  readonly meanCalls: number;
  readonly callsPerSuccess: number;
  readonly reproduced: number;
  readonly picks: readonly AntiMode[];
};

export type DemoReading = {
  readonly policies: Record<DemoPolicy, DemoPolicyReading>;
  readonly noBonusPicks: readonly AntiMode[];
  readonly bonusDifferenceIndices: readonly number[];
  readonly discardingGainPp: number;
  readonly banditLeadOverStrategicPp: number;
  readonly banditLeadOverNoMemoryPp: number;
  readonly totalEpisodes: number;
};

export type AntiPersistenceReading = {
  readonly main: MainReading;
  readonly cost: CostReading;
  readonly discard: DiscardReading;
  readonly stats: StatsReading;
  readonly gammaSweep: SweepReading;
  readonly trajectoryBudget: SweepReading;
  readonly logBudget: SweepReading;
  readonly skill: SkillReading;
  readonly retention: RetentionReading;
  readonly provenance: ProvenanceReading;
  readonly worked: WorkedReading;
  readonly probe: ProbeReading;
  readonly demo: DemoReading;
};

export type AntiPersistenceVerdict = {
  readonly mainAveragesReconcile: boolean;
  readonly antiPersistenceLeadsCells: boolean;
  readonly persistentAbstractionsUnderperformTrajectories: boolean;
  readonly discardBeatsPersistInReportedSettings: boolean;
  readonly antiPersistenceLowestMeanCallCost: boolean;
  readonly statisticsReconcile: boolean;
  readonly gammaSweepDefaultBestAndNonMonotone: boolean;
  readonly trajectoryBudgetDefaultBest: boolean;
  readonly logBudgetDefaultBest: boolean;
  readonly workedExampleReconciles: boolean;
  readonly costWeightFlipsModeChoice: boolean;
  readonly toxicSkillContentBelowNoSkills: boolean;
  readonly skillRetentionFilterOpposite: boolean;
  readonly provenanceGapIsDescriptive: boolean;
  readonly antiPersistenceReplayBeatsPersistentAbstractions: boolean;
  readonly explorationBonusChangesSelection: boolean;
  readonly replicationVerified: boolean;
};

export type AntiPersistenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: AntiPersistenceReading;
  readonly verdict: AntiPersistenceVerdict;
  readonly reference: AntiPersistenceInput['reference'];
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

export function mean4(values: readonly number[]): number {
  return ratio4(
    values.reduce((sum, value) => sum + value, 0),
    values.length,
  );
}

function clampReward(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** r = clip(y - lambda * kappa, -1, 1) (equation 4 style cost-adjusted reward). */
export function adjustedReward(y: number, kappa: number, lambda: number): number {
  return round4(clampReward(y - lambda * kappa));
}

function adjustedRewardRaw(y: number, kappa: number, lambda: number): number {
  return clampReward(y - lambda * kappa);
}

/** UCB-inspired score: r_hat + c * sqrt(log(N) / max(n_mu, 1)). */
export function ucbScore(
  reward: number,
  nMu: number,
  totalEntries: number,
  c: number,
): number {
  const bonus = c * Math.sqrt(Math.log(Math.max(totalEntries, 1)) / Math.max(nMu, 1));
  return round4(reward + bonus);
}

/**
 * Selects a mode from past outcome-log entries (equations 2-3).
 * `sims[i]` is the similarity of entry i to the current task; the returned mode is the
 * argmax of the relevance/recency-weighted mean reward plus the exploration bonus.
 * Ties keep ANTI_MODES order. Modes absent from the neighbourhood fall back to their
 * global mean reward; an unobserved mode has mean 0.
 */
export function selectMode(
  entries: readonly LogEntry[],
  sims: readonly number[],
  params: SelectParams,
): AntiMode {
  const n = entries.length;
  if (n === 0) return ANTI_MODES[0];
  const indices = entries
    .map((_, index) => index)
    .sort((a, b) => sims[b]! - sims[a]! || a - b)
    .slice(0, Math.min(params.neighbors, n));
  const tmax = Math.max(...indices.map((index) => entries[index]!.t));
  const weights = indices.map(
    (index) =>
      Math.max(sims[index]!, 0) * params.gamma ** (tmax - entries[index]!.t),
  );
  let bestMode: AntiMode = ANTI_MODES[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const mode of ANTI_MODES) {
    let weightSum = 0;
    let weightedReward = 0;
    let nMu = 0;
    indices.forEach((index, position) => {
      const entry = entries[index]!;
      if (entry.mode !== mode) return;
      nMu += 1;
      const weight = weights[position]!;
      if (weight > 0) {
        weightSum += weight;
        weightedReward += weight * adjustedRewardRaw(entry.y, entry.kappa, params.lambda);
      }
    });
    let estimate: number;
    if (weightSum > 0) {
      estimate = weightedReward / weightSum;
    } else {
      const global = entries.filter((entry) => entry.mode === mode);
      estimate =
        global.length === 0
          ? 0
          : global.reduce(
              (sum, entry) => sum + adjustedRewardRaw(entry.y, entry.kappa, params.lambda),
              0,
            ) / global.length;
    }
    const score =
      estimate +
      params.c * Math.sqrt(Math.log(Math.max(indices.length, 1)) / Math.max(nMu, 1));
    if (score > bestScore + 1e-12) {
      bestScore = score;
      bestMode = mode;
    }
  }
  return bestMode;
}

/**
 * Replays a policy over the episodes.
 *  - noMemory: never consults memory, succeeds on `noMemoryWorks`.
 *  - noneOnly: always reuses retrieved trajectories without synthesis (kappa 0).
 *  - alwaysStrategic: always synthesizes strategic guidance and persists it.
 *  - banditDiscard: round-robin warmup then the selector; synthesized guidance is
 *    discarded and never contaminates later episodes.
 *  - banditPersist: same selector, but guidance is persisted: the first toxic synthesis
 *    in a family contaminates every later synthesis on that family (error reproduction).
 */
export function simulateDemo(
  episodes: readonly DemoEpisode[],
  policy: DemoPolicy,
  config: DemoConfig,
): DemoPolicyReading {
  const history: LogEntry[] = [];
  const contaminated = new Set<string>();
  let successes = 0;
  let totalCalls = 0;
  let reproduced = 0;
  const picks: AntiMode[] = [];
  for (let index = 0; index < episodes.length; index += 1) {
    const episode = episodes[index]!;
    if (policy === 'noMemory') {
      successes += episode.noMemoryWorks;
      continue;
    }
    let mode: AntiMode;
    if (policy === 'noneOnly') {
      mode = 'none';
    } else if (policy === 'alwaysStrategic') {
      mode = 'strategic';
    } else if (index < config.warmup) {
      mode = ANTI_MODES[index % ANTI_MODES.length]!;
    } else {
      mode = selectMode(history, episode.sims, {
        gamma: config.gamma,
        c: config.c,
        lambda: config.lambda,
        neighbors: config.neighbors,
      });
    }
    const kappa = episode.kappa[mode];
    const synthesis = mode !== 'none';
    const persists = policy === 'alwaysStrategic' || policy === 'banditPersist';
    let outcome: number;
    if (persists && synthesis && contaminated.has(episode.family)) {
      outcome = 0;
      reproduced += 1;
    } else {
      outcome = episode.outcomes[mode];
    }
    if (persists && synthesis && episode.toxic && !contaminated.has(episode.family)) {
      contaminated.add(episode.family);
    }
    totalCalls += kappa;
    successes += outcome;
    picks.push(mode);
    history.push({ mode, y: outcome, kappa, t: index });
  }
  return {
    successes,
    total: episodes.length,
    successPct: ratePct(successes, episodes.length),
    totalCalls,
    meanCalls: ratio4(totalCalls, episodes.length),
    callsPerSuccess: ratio4(totalCalls, successes),
    reproduced,
    picks,
  };
}

const THRESHOLD_KEYS: readonly (keyof AntiPersistenceThresholds)[] = [
  'avgTolerance',
  'maxStatsGapPp',
  'maxCostSummaryGap',
  'minLeadCells',
  'minMeanGainOverTrajPp',
  'minMeanGainOverReflexionPp',
  'minDiscardGainPp',
  'minDiscardSettings',
  'maxMeanCalls',
  'maxWorkedGap',
  'minSkillGainPp',
  'minToxicDropPp',
  'minFilterGainPp',
  'minFilterHarmPp',
  'minProvenanceGap',
  'minSweepLeadPp',
  'minDiscardDemoPct',
  'minDiscardDemoGainPp',
  'minDemoLeadPp',
  'minExplorationDifferences',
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

function positiveUnit(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number <= 0 || number > 1) throw new RangeError(`${label} must be in (0, 1]`);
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

function binary01(value: unknown, label: string): number {
  if (value !== 0 && value !== 1) throw new RangeError(`${label} must be 0 or 1`);
  return value;
}

function antiModeOf(value: unknown, label: string): AntiMode {
  if (typeof value !== 'string' || !(ANTI_MODES as readonly string[]).includes(value)) {
    throw new RangeError(`${label} is not a known mode`);
  }
  return value as AntiMode;
}

function arrayOf(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  return value;
}

function arrayExact(value: unknown, label: string, length: number): readonly unknown[] {
  const array = arrayOf(value, label);
  if (array.length !== length) throw new RangeError(`${label} must hold ${length} entries`);
  return array;
}

function validateMain(main: unknown): asserts main is MainInput {
  if (!isObject(main)) throw new RangeError('main must be an object');
  const backbones = arrayOf(main['backbones'], 'main.backbones');
  backbones.forEach((entry, index) => nonEmpty(entry, `main.backbones[${index}]`));
  const benches = arrayOf(main['benches'], 'main.benches');
  benches.forEach((entry, index) => nonEmpty(entry, `main.benches[${index}]`));
  const rows = arrayExact(main['rows'], 'main.rows', MAIN_METHODS.length);
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`main.rows[${index}] must be an object`);
    const expected = MAIN_METHODS[index]!;
    if (row['id'] !== expected) throw new RangeError(`main.rows[${index}].id must be ${expected}`);
    const scores = arrayExact(row['scores'], `main.rows[${index}].scores`, 9);
    scores.forEach((score, cell) =>
      percent(score, `main.rows[${index}].scores[${cell}]`),
    );
    const sd = arrayExact(row['sd'], `main.rows[${index}].sd`, 9);
    sd.forEach((value, cell) => nonNegative(value, `main.rows[${index}].sd[${cell}]`));
  });
  const reported = main['reportedAverages'];
  if (!isObject(reported)) throw new RangeError('main.reportedAverages must be an object');
  for (const key of REPORTED_AVERAGE_KEYS) {
    finiteNumber(reported[key], `main.reportedAverages.${key}`);
  }
}

function validateCost(cost: unknown): asserts cost is CostInput {
  if (!isObject(cost)) throw new RangeError('cost must be an object');
  const rows = arrayExact(cost['rows'], 'cost.rows', MEMORY_METHODS.length);
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`cost.rows[${index}] must be an object`);
    const expected = MEMORY_METHODS[index]!;
    if (row['id'] !== expected) throw new RangeError(`cost.rows[${index}].id must be ${expected}`);
    const calls = arrayExact(row['calls'], `cost.rows[${index}].calls`, 9);
    calls.forEach((value, cell) => nonNegative(value, `cost.rows[${index}].calls[${cell}]`));
    const sd = arrayExact(row['sd'], `cost.rows[${index}].sd`, 9);
    sd.forEach((value, cell) => nonNegative(value, `cost.rows[${index}].sd[${cell}]`));
  });
  const summary = arrayExact(cost['summary'], 'cost.summary', MEMORY_METHODS.length);
  summary.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`cost.summary[${index}] must be an object`);
    const expected = MEMORY_METHODS[index]!;
    if (row['id'] !== expected) {
      throw new RangeError(`cost.summary[${index}].id must be ${expected}`);
    }
    nonNegative(row['calls'], `cost.summary[${index}].calls`);
    percent(row['successPct'], `cost.summary[${index}].successPct`);
  });
}

function validateDiscard(discard: unknown): asserts discard is DiscardInput {
  if (!isObject(discard)) throw new RangeError('discard must be an object');
  const rows = arrayOf(discard['rows'], 'discard.rows');
  if (rows.length === 0) throw new RangeError('discard.rows must not be empty');
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`discard.rows[${index}] must be an object`);
    nonEmpty(row['backbone'], `discard.rows[${index}].backbone`);
    nonEmpty(row['bench'], `discard.rows[${index}].bench`);
    percent(row['discard'], `discard.rows[${index}].discard`);
    percent(row['persist'], `discard.rows[${index}].persist`);
    finiteNumber(row['reportedDelta'], `discard.rows[${index}].reportedDelta`);
  });
}

function validateStats(stats: unknown): asserts stats is StatsInput {
  if (!isObject(stats)) throw new RangeError('stats must be an object');
  const rows = arrayExact(stats['rows'], 'stats.rows', STAT_BASELINES.length);
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`stats.rows[${index}] must be an object`);
    const expected = STAT_BASELINES[index]!;
    if (row['baseline'] !== expected) {
      throw new RangeError(`stats.rows[${index}].baseline must be ${expected}`);
    }
    finiteNumber(row['meanDelta'], `stats.rows[${index}].meanDelta`);
    finiteNumber(row['ciLow'], `stats.rows[${index}].ciLow`);
    finiteNumber(row['ciHigh'], `stats.rows[${index}].ciHigh`);
    unitInterval(row['tP'], `stats.rows[${index}].tP`);
    unitInterval(row['holmT'], `stats.rows[${index}].holmT`);
    unitInterval(row['wP'], `stats.rows[${index}].wP`);
    unitInterval(row['holmW'], `stats.rows[${index}].holmW`);
    nonNegativeInt(row['positiveCells'], `stats.rows[${index}].positiveCells`);
  });
}

function validateSweep(sweep: unknown, label: string): asserts sweep is SweepInput {
  if (!isObject(sweep)) throw new RangeError(`${label} must be an object`);
  const benches = arrayOf(sweep['bench'], `${label}.bench`);
  benches.forEach((entry, index) => nonEmpty(entry, `${label}.bench[${index}]`));
  const def = nonNegative(sweep['default'], `${label}.default`);
  const points = arrayOf(sweep['points'], `${label}.points`);
  if (points.length === 0) throw new RangeError(`${label}.points must not be empty`);
  let hasDefault = false;
  points.forEach((point, index) => {
    if (!isObject(point)) throw new RangeError(`${label}.points[${index}] must be an object`);
    const value = nonNegative(point['value'], `${label}.points[${index}].value`);
    if (value === def) hasDefault = true;
    percent(point['alf'], `${label}.points[${index}].alf`);
    percent(point['web'], `${label}.points[${index}].web`);
  });
  if (!hasDefault) throw new RangeError(`${label}.points must include the default`);
}

function validateSkill(skill: unknown): asserts skill is SkillContentInput {
  if (!isObject(skill)) throw new RangeError('skillContent must be an object');
  positiveInt(skill['tasks'], 'skillContent.tasks');
  percent(skill['noSkill'], 'skillContent.noSkill');
  percent(skill['useful'], 'skillContent.useful');
  percent(skill['toxic'], 'skillContent.toxic');
}

function validateRetention(retention: unknown): asserts retention is RetentionInput {
  if (!isObject(retention)) throw new RangeError('retention must be an object');
  percent(retention['absBefore'], 'retention.absBefore');
  percent(retention['absAfter'], 'retention.absAfter');
  percent(retention['antiBefore'], 'retention.antiBefore');
  percent(retention['antiAfter'], 'retention.antiAfter');
}

function validateProvenance(provenance: unknown): asserts provenance is ProvenanceInput {
  if (!isObject(provenance)) throw new RangeError('provenance must be an object');
  const settings = positiveInt(provenance['settings'], 'provenance.settings');
  const bound = nonNegativeInt(
    provenance['positiveSettingsLowerBound'],
    'provenance.positiveSettingsLowerBound',
  );
  if (bound > settings) {
    throw new RangeError('provenance.positiveSettingsLowerBound must not exceed settings');
  }
  unitInterval(provenance['maxGap'], 'provenance.maxGap');
  nonEmpty(provenance['maxGapSetting'], 'provenance.maxGapSetting');
  booleanValue(provenance['causalIdentified'], 'provenance.causalIdentified');
}

function validateWorked(worked: unknown): asserts worked is WorkedInput {
  if (!isObject(worked)) throw new RangeError('worked must be an object');
  nonNegative(worked['c'], 'worked.c');
  positiveInt(worked['totalEntries'], 'worked.totalEntries');
  const rows = arrayExact(worked['rows'], 'worked.rows', ANTI_MODES.length);
  rows.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`worked.rows[${index}] must be an object`);
    const expected = ANTI_MODES[index]!;
    if (row['mode'] !== expected) {
      throw new RangeError(`worked.rows[${index}].mode must be ${expected}`);
    }
    positiveInt(row['nMu'], `worked.rows[${index}].nMu`);
    finiteNumber(row['reward'], `worked.rows[${index}].reward`);
    finiteNumber(row['reportedUcb'], `worked.rows[${index}].reportedUcb`);
  });
}

function validateProbe(probe: unknown): asserts probe is ProbeInput {
  if (!isObject(probe)) throw new RangeError('probe must be an object');
  const entries = arrayOf(probe['entries'], 'probe.entries');
  if (entries.length === 0) throw new RangeError('probe.entries must not be empty');
  entries.forEach((entry, index) => {
    if (!isObject(entry)) throw new RangeError(`probe.entries[${index}] must be an object`);
    antiModeOf(entry['mode'], `probe.entries[${index}].mode`);
    unitInterval(entry['y'], `probe.entries[${index}].y`);
    nonNegativeInt(entry['kappa'], `probe.entries[${index}].kappa`);
    unitInterval(entry['sim'], `probe.entries[${index}].sim`);
    nonNegativeInt(entry['t'], `probe.entries[${index}].t`);
  });
  positiveUnit(probe['gamma'], 'probe.gamma');
  nonNegative(probe['c'], 'probe.c');
  positiveInt(probe['neighbors'], 'probe.neighbors');
  nonNegative(probe['lowLambda'], 'probe.lowLambda');
  nonNegative(probe['highLambda'], 'probe.highLambda');
  antiModeOf(probe['lowPick'], 'probe.lowPick');
  antiModeOf(probe['highPick'], 'probe.highPick');
}

function validateDemo(demo: unknown): asserts demo is DemoInput {
  if (!isObject(demo)) throw new RangeError('demo must be an object');
  nonNegativeInt(demo['warmup'], 'demo.warmup');
  positiveUnit(demo['gamma'], 'demo.gamma');
  nonNegative(demo['c'], 'demo.c');
  nonNegative(demo['lambda'], 'demo.lambda');
  positiveInt(demo['neighbors'], 'demo.neighbors');
  const episodes = arrayOf(demo['episodes'], 'demo.episodes');
  if (episodes.length === 0) throw new RangeError('demo.episodes must not be empty');
  episodes.forEach((episode, index) => {
    const label = `demo.episodes[${index}]`;
    if (!isObject(episode)) throw new RangeError(`${label} must be an object`);
    nonEmpty(episode['id'], `${label}.id`);
    nonEmpty(episode['family'], `${label}.family`);
    binary01(episode['noMemoryWorks'], `${label}.noMemoryWorks`);
    booleanValue(episode['toxic'], `${label}.toxic`);
    const kappa = episode['kappa'];
    if (!isObject(kappa)) throw new RangeError(`${label}.kappa must be an object`);
    for (const mode of ANTI_MODES) {
      if (mode === 'none') {
        if (kappa[mode] !== 0) throw new RangeError(`${label}.kappa.none must be 0`);
      } else {
        nonNegativeInt(kappa[mode], `${label}.kappa.${mode}`);
      }
    }
    const outcomes = episode['outcomes'];
    if (!isObject(outcomes)) throw new RangeError(`${label}.outcomes must be an object`);
    for (const mode of ANTI_MODES) {
      binary01(outcomes[mode], `${label}.outcomes.${mode}`);
    }
    const sims = arrayExact(episode['sims'], `${label}.sims`, index);
    sims.forEach((sim, position) => unitInterval(sim, `${label}.sims[${position}]`));
  });
}

function validateInput(input: AntiPersistenceInput): void {
  if (!isObject(input) || input.schema !== ANTI_PERSISTENCE_GATE_SCHEMA) {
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
  const notes = arrayOf(input.notes, 'notes');
  notes.forEach((note, index) => nonEmpty(note, `notes[${index}]`));

  validateMain(input.main);
  validateCost(input.cost);
  validateDiscard(input.discard);
  validateStats(input.stats);
  validateSweep(input.gammaSweep, 'gammaSweep');
  validateSweep(input.trajectoryBudget, 'trajectoryBudget');
  validateSweep(input.logBudget, 'logBudget');
  validateSkill(input.skillContent);
  validateRetention(input.retention);
  validateProvenance(input.provenance);
  validateWorked(input.worked);
  validateProbe(input.probe);
  validateDemo(input.demo);

  const serialized = JSON.stringify(input).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

function rowMap(rows: readonly MainRowInput[]): Map<MainMethod, MainRowInput> {
  const map = new Map<MainMethod, MainRowInput>();
  for (const row of rows) map.set(row.id, row);
  return map;
}

function mainReadingOf(input: MainInput): MainReading {
  const map = rowMap(input.rows);
  const averages = {} as Record<MainMethod, number>;
  for (const method of MAIN_METHODS) {
    averages[method] = mean4((map.get(method) as MainRowInput).scores);
  }
  const reportedGaps = {} as Record<ReportedAverageKey, ReportedGap>;
  let maxAbsGap = 0;
  for (const key of REPORTED_AVERAGE_KEYS) {
    const reported = input.reportedAverages[key];
    const computed = averages[key];
    const gap = round4(computed - reported);
    reportedGaps[key] = { reported, computed, gap };
    maxAbsGap = Math.max(maxAbsGap, round4(Math.abs(gap)));
  }
  const scoresOf = (method: MainMethod): readonly number[] =>
    (map.get(method) as MainRowInput).scores;
  const cellWinners: MainMethod[] = [];
  let antiWins = 0;
  for (let cell = 0; cell < 9; cell += 1) {
    let best: MainMethod = MAIN_METHODS[0];
    let bestScore = scoresOf(best)[cell]!;
    for (const method of MAIN_METHODS) {
      const score = scoresOf(method)[cell]!;
      if (score > bestScore) {
        best = method;
        bestScore = score;
      }
    }
    cellWinners.push(best);
    if (best === 'antiPersist') antiWins += 1;
  }
  const antiScores = scoresOf('antiPersist');
  const countGreater = (other: MainMethod): number => {
    const otherScores = scoresOf(other);
    let count = 0;
    for (let cell = 0; cell < 9; cell += 1) {
      if (antiScores[cell]! > otherScores[cell]!) count += 1;
    }
    return count;
  };
  const countBelow = (left: MainMethod, right: MainMethod): number => {
    const leftScores = scoresOf(left);
    const rightScores = scoresOf(right);
    let count = 0;
    for (let cell = 0; cell < 9; cell += 1) {
      if (leftScores[cell]! < rightScores[cell]!) count += 1;
    }
    return count;
  };
  return {
    averages,
    reportedGaps,
    maxAbsGap,
    cellWinners,
    antiWins,
    antiLeadOverTraj: countGreater('trajMem'),
    antiLeadOverAbs: countGreater('absMem'),
    antiLeadOverJoint: countGreater('jointMem'),
    absBelowTraj: countBelow('absMem', 'trajMem'),
    jointBelowTraj: countBelow('jointMem', 'trajMem'),
    antiMeanGainOverTraj: round4(averages.antiPersist - averages.trajMem),
    antiMeanGainOverReflexion: round4(averages.antiPersist - averages.reflexion),
    antiMeanGainOverAbs: round4(averages.antiPersist - averages.absMem),
    antiMeanGainOverJoint: round4(averages.antiPersist - averages.jointMem),
  };
}

function costReadingOf(
  input: CostInput,
  averages: Record<MainMethod, number>,
): CostReading {
  const means = {} as Record<MemoryMethod, number>;
  for (const row of input.rows) {
    means[row.id] = mean4(row.calls);
  }
  const summary = {} as Record<MemoryMethod, CostSummaryReading>;
  let maxSummaryGap = 0;
  for (const row of input.summary) {
    const computedCalls = means[row.id];
    const computedSuccessPct = averages[row.id];
    const callGap = round4(Math.abs(computedCalls - row.calls));
    const successGapPp = round4(Math.abs(computedSuccessPct - row.successPct));
    maxSummaryGap = Math.max(maxSummaryGap, callGap, successGapPp);
    summary[row.id] = {
      computedCalls,
      reportedCalls: row.calls,
      callGap,
      computedSuccessPct,
      reportedSuccessPct: row.successPct,
      successGapPp,
    };
  }
  let lowestCallsMethod: MemoryMethod = MEMORY_METHODS[0];
  for (const method of MEMORY_METHODS) {
    if (means[method] < means[lowestCallsMethod]) lowestCallsMethod = method;
  }
  return {
    means,
    summary,
    maxSummaryGap,
    lowestCallsMethod,
    antiLowestCalls: lowestCallsMethod === 'antiPersist',
  };
}

function discardReadingOf(input: DiscardInput): DiscardReading {
  const rows: DiscardRowReading[] = [];
  let minDelta = Number.POSITIVE_INFINITY;
  let maxDeltaGap = 0;
  let allPositive = true;
  for (const row of input.rows) {
    const computedDelta = round4(row.discard - row.persist);
    const deltaGap = round4(Math.abs(computedDelta - row.reportedDelta));
    minDelta = Math.min(minDelta, computedDelta);
    maxDeltaGap = Math.max(maxDeltaGap, deltaGap);
    if (computedDelta <= 0) allPositive = false;
    rows.push({
      backbone: row.backbone,
      bench: row.bench,
      discard: row.discard,
      persist: row.persist,
      computedDelta,
      reportedDelta: row.reportedDelta,
      deltaGap,
    });
  }
  return { rows, minDelta, maxDeltaGap, allPositive };
}

function statsReadingOf(input: StatsInput, main: MainInput): StatsReading {
  const map = rowMap(main.rows);
  const antiScores = (map.get('antiPersist') as MainRowInput).scores;
  const rows: StatsRowReading[] = [];
  let maxMeanGapPp = 0;
  let allCiContainComputed = true;
  let allHolmBelowFive = true;
  input.rows.forEach((row, index) => {
    const expected = STAT_BASELINES[index]!;
    const baseline = expected;
    const method = STAT_METHOD[baseline];
    const baseScores = (map.get(method) as MainRowInput).scores;
    let sum = 0;
    let positive = 0;
    for (let cell = 0; cell < 9; cell += 1) {
      const delta = antiScores[cell]! - baseScores[cell]!;
      sum += delta;
      if (delta > 0) positive += 1;
    }
    const computedMeanDelta = round4(sum / 9);
    const meanGapPp = round4(Math.abs(computedMeanDelta - row.meanDelta));
    maxMeanGapPp = Math.max(maxMeanGapPp, meanGapPp);
    const ciContainsComputed = computedMeanDelta >= row.ciLow && computedMeanDelta <= row.ciHigh;
    if (!ciContainsComputed) allCiContainComputed = false;
    const below = row.tP < 0.05 && row.holmT < 0.05 && row.wP < 0.05 && row.holmW < 0.05;
    if (!below) allHolmBelowFive = false;
    rows.push({
      baseline,
      method,
      reportedMeanDelta: row.meanDelta,
      computedMeanDelta,
      meanGapPp,
      reportedPositiveCells: row.positiveCells,
      computedPositiveCells: positive,
      ciLow: row.ciLow,
      ciHigh: row.ciHigh,
      ciContainsComputed,
      tP: row.tP,
      holmT: row.holmT,
      wP: row.wP,
      holmW: row.holmW,
    });
  });
  return { rows, maxMeanGapPp, allCiContainComputed, allHolmBelowFive };
}

function isMonotone(values: readonly number[]): boolean {
  let up = true;
  let down = true;
  for (let index = 1; index < values.length; index += 1) {
    const diff = values[index]! - values[index - 1]!;
    if (diff > 0) down = false;
    else if (diff < 0) up = false;
  }
  return up || down;
}

function sweepReadingOf(input: SweepInput): SweepReading {
  const def = input.points.find((point) => point.value === input.default) as SweepPointInput;
  let bestAltAlf = 0;
  let bestAltWeb = 0;
  for (const point of input.points) {
    if (point.value === def.value) continue;
    bestAltAlf = Math.max(bestAltAlf, point.alf);
    bestAltWeb = Math.max(bestAltWeb, point.web);
  }
  const sorted = [...input.points].sort((a, b) => a.value - b.value);
  const nonMonotone =
    !isMonotone(sorted.map((point) => point.alf)) || !isMonotone(sorted.map((point) => point.web));
  const minLeadPp = round4(Math.min(def.alf - bestAltAlf, def.web - bestAltWeb));
  return {
    bench: input.bench,
    default: input.default,
    points: input.points,
    defaultAlf: def.alf,
    defaultWeb: def.web,
    bestAltAlf,
    bestAltWeb,
    minLeadPp,
    defaultBestBoth: def.alf > bestAltAlf && def.web > bestAltWeb,
    nonMonotone,
  };
}

function skillReadingOf(input: SkillContentInput): SkillReading {
  return {
    tasks: input.tasks,
    noSkill: input.noSkill,
    useful: input.useful,
    toxic: input.toxic,
    usefulGainPp: round4(input.useful - input.noSkill),
    toxicDropPp: round4(input.noSkill - input.toxic),
  };
}

function retentionReadingOf(input: RetentionInput): RetentionReading {
  return {
    absBefore: input.absBefore,
    absAfter: input.absAfter,
    antiBefore: input.antiBefore,
    antiAfter: input.antiAfter,
    absGainPp: round4(input.absAfter - input.absBefore),
    antiHarmPp: round4(input.antiBefore - input.antiAfter),
  };
}

function provenanceReadingOf(input: ProvenanceInput): ProvenanceReading {
  return {
    settings: input.settings,
    positiveSettingsLowerBound: input.positiveSettingsLowerBound,
    maxGap: input.maxGap,
    maxGapSetting: input.maxGapSetting,
    causalIdentified: input.causalIdentified,
    majorityPositive: input.positiveSettingsLowerBound * 2 > input.settings,
  };
}

function workedReadingOf(input: WorkedInput): WorkedReading {
  const rows: WorkedRowReading[] = [];
  let maxGap = 0;
  let winner: AntiMode = ANTI_MODES[0];
  let bestUcb = Number.NEGATIVE_INFINITY;
  for (const row of input.rows) {
    const computedUcb = ucbScore(row.reward, row.nMu, input.totalEntries, input.c);
    const gap = round4(Math.abs(computedUcb - row.reportedUcb));
    maxGap = Math.max(maxGap, gap);
    if (computedUcb > bestUcb) {
      bestUcb = computedUcb;
      winner = row.mode;
    }
    rows.push({
      mode: row.mode,
      nMu: row.nMu,
      reward: row.reward,
      reportedUcb: row.reportedUcb,
      computedUcb,
      gap,
    });
  }
  return { rows, maxGap, winner };
}

function probeReadingOf(input: ProbeInput): ProbeReading {
  const entries: LogEntry[] = input.entries.map((entry) => ({
    mode: entry.mode,
    y: entry.y,
    kappa: entry.kappa,
    t: entry.t,
  }));
  const sims = input.entries.map((entry) => entry.sim);
  const base = { gamma: input.gamma, c: input.c, neighbors: input.neighbors };
  const lowPickComputed = selectMode(entries, sims, { ...base, lambda: input.lowLambda });
  const highPickComputed = selectMode(entries, sims, { ...base, lambda: input.highLambda });
  return {
    lowPickComputed,
    highPickComputed,
    lowPickMatches: lowPickComputed === input.lowPick,
    highPickMatches: highPickComputed === input.highPick,
    flipped:
      input.lowPick !== input.highPick && lowPickComputed !== highPickComputed,
  };
}

function demoReadingOf(input: DemoInput): DemoReading {
  const config: DemoConfig = {
    warmup: input.warmup,
    gamma: input.gamma,
    c: input.c,
    lambda: input.lambda,
    neighbors: input.neighbors,
  };
  const policies = {} as Record<DemoPolicy, DemoPolicyReading>;
  for (const policy of DEMO_POLICIES) {
    policies[policy] = simulateDemo(input.episodes, policy, config);
  }
  const noBonus = simulateDemo(input.episodes, 'banditDiscard', { ...config, c: 0 });
  const bonusDifferenceIndices: number[] = [];
  for (let index = 0; index < noBonus.picks.length; index += 1) {
    if (noBonus.picks[index] !== policies.banditDiscard.picks[index]) {
      bonusDifferenceIndices.push(index);
    }
  }
  const total = input.episodes.length;
  const gain = (a: number, b: number): number => round4(((a - b) / total) * 100);
  return {
    policies,
    noBonusPicks: noBonus.picks,
    bonusDifferenceIndices,
    discardingGainPp: gain(policies.banditDiscard.successes, policies.banditPersist.successes),
    banditLeadOverStrategicPp: gain(
      policies.banditDiscard.successes,
      policies.alwaysStrategic.successes,
    ),
    banditLeadOverNoMemoryPp: gain(
      policies.banditDiscard.successes,
      policies.noMemory.successes,
    ),
    totalEpisodes: total,
  };
}

export function buildAntiPersistenceGate(input: AntiPersistenceInput): AntiPersistenceRecord {
  validateInput(input);
  const t = input.thresholds;
  const main = mainReadingOf(input.main);
  const cost = costReadingOf(input.cost, main.averages);
  const discard = discardReadingOf(input.discard);
  const stats = statsReadingOf(input.stats, input.main);
  const gammaSweep = sweepReadingOf(input.gammaSweep);
  const trajectoryBudget = sweepReadingOf(input.trajectoryBudget);
  const logBudget = sweepReadingOf(input.logBudget);
  const skill = skillReadingOf(input.skillContent);
  const retention = retentionReadingOf(input.retention);
  const provenance = provenanceReadingOf(input.provenance);
  const worked = workedReadingOf(input.worked);
  const probe = probeReadingOf(input.probe);
  const demo = demoReadingOf(input.demo);

  const mainAveragesReconcile = main.maxAbsGap <= t.avgTolerance;

  const antiPersistenceLeadsCells =
    main.antiWins >= t.minLeadCells &&
    main.antiMeanGainOverTraj >= t.minMeanGainOverTrajPp &&
    main.antiMeanGainOverReflexion >= t.minMeanGainOverReflexionPp;

  const persistentAbstractionsUnderperformTrajectories =
    main.absBelowTraj === 7 &&
    main.jointBelowTraj === 7 &&
    main.antiLeadOverTraj === 9 &&
    main.antiLeadOverAbs === 9 &&
    main.antiLeadOverJoint === 8;

  const discardBeatsPersistInReportedSettings =
    discard.rows.length >= t.minDiscardSettings &&
    discard.allPositive &&
    discard.minDelta >= t.minDiscardGainPp &&
    discard.maxDeltaGap <= t.avgTolerance;

  const antiPersistenceLowestMeanCallCost =
    cost.antiLowestCalls &&
    cost.means.antiPersist <= t.maxMeanCalls &&
    cost.maxSummaryGap <= t.maxCostSummaryGap;

  const statisticsReconcile =
    stats.maxMeanGapPp <= t.maxStatsGapPp &&
    stats.allCiContainComputed &&
    stats.allHolmBelowFive &&
    stats.rows.every((row) => row.computedPositiveCells === row.reportedPositiveCells);

  const gammaSweepDefaultBestAndNonMonotone =
    gammaSweep.defaultBestBoth &&
    gammaSweep.minLeadPp >= t.minSweepLeadPp &&
    gammaSweep.nonMonotone;

  const trajectoryBudgetDefaultBest =
    trajectoryBudget.defaultBestBoth && trajectoryBudget.minLeadPp >= t.minSweepLeadPp;

  const logBudgetDefaultBest =
    logBudget.defaultBestBoth && logBudget.minLeadPp >= t.minSweepLeadPp;

  const workedExampleReconciles =
    worked.maxGap <= t.maxWorkedGap && worked.winner === 'corrective';

  const costWeightFlipsModeChoice =
    probe.lowPickMatches && probe.highPickMatches && probe.flipped;

  const toxicSkillContentBelowNoSkills =
    skill.usefulGainPp >= t.minSkillGainPp &&
    skill.toxicDropPp >= t.minToxicDropPp &&
    skill.toxic < skill.noSkill;

  const skillRetentionFilterOpposite =
    retention.absGainPp >= t.minFilterGainPp && retention.antiHarmPp >= t.minFilterHarmPp;

  const provenanceGapIsDescriptive =
    !provenance.causalIdentified &&
    provenance.maxGap >= t.minProvenanceGap &&
    provenance.majorityPositive;

  const banditDiscard = demo.policies.banditDiscard;
  const banditPersist = demo.policies.banditPersist;
  const alwaysStrategic = demo.policies.alwaysStrategic;
  const antiPersistenceReplayBeatsPersistentAbstractions =
    banditDiscard.successPct >= t.minDiscardDemoPct &&
    demo.discardingGainPp >= t.minDiscardDemoGainPp &&
    demo.banditLeadOverStrategicPp >= t.minDemoLeadPp &&
    banditDiscard.successes > demo.policies.noneOnly.successes &&
    banditDiscard.successes > demo.policies.noMemory.successes &&
    banditPersist.reproduced > 0 &&
    banditDiscard.reproduced === 0 &&
    banditDiscard.callsPerSuccess < alwaysStrategic.callsPerSuccess;

  const explorationBonusChangesSelection =
    demo.bonusDifferenceIndices.length >= t.minExplorationDifferences;

  const core = [
    mainAveragesReconcile,
    antiPersistenceLeadsCells,
    persistentAbstractionsUnderperformTrajectories,
    discardBeatsPersistInReportedSettings,
    antiPersistenceLowestMeanCallCost,
    statisticsReconcile,
    gammaSweepDefaultBestAndNonMonotone,
    trajectoryBudgetDefaultBest,
    logBudgetDefaultBest,
    workedExampleReconciles,
    costWeightFlipsModeChoice,
    toxicSkillContentBelowNoSkills,
    skillRetentionFilterOpposite,
    provenanceGapIsDescriptive,
    antiPersistenceReplayBeatsPersistentAbstractions,
    explorationBonusChangesSelection,
  ];

  const verdict: AntiPersistenceVerdict = {
    mainAveragesReconcile,
    antiPersistenceLeadsCells,
    persistentAbstractionsUnderperformTrajectories,
    discardBeatsPersistInReportedSettings,
    antiPersistenceLowestMeanCallCost,
    statisticsReconcile,
    gammaSweepDefaultBestAndNonMonotone,
    trajectoryBudgetDefaultBest,
    logBudgetDefaultBest,
    workedExampleReconciles,
    costWeightFlipsModeChoice,
    toxicSkillContentBelowNoSkills,
    skillRetentionFilterOpposite,
    provenanceGapIsDescriptive,
    antiPersistenceReplayBeatsPersistentAbstractions,
    explorationBonusChangesSelection,
    replicationVerified: core.every((value) => value),
  };

  return {
    schema: ANTI_PERSISTENCE_GATE_SCHEMA,
    metric: input.metric ?? ANTI_PERSISTENCE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      main,
      cost,
      discard,
      stats,
      gammaSweep,
      trajectoryBudget,
      logBudget,
      skill,
      retention,
      provenance,
      worked,
      probe,
      demo,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'anti-persistence arithmetic and selector replay over a committed fixture',
        status: 'comparable',
        reason:
          'Main-table averages, cell winners, call-cost means, discard-persist deltas, paired statistics, three sensitivity sweeps, the worked UCB example, a cost-penalty probe and the deterministic 12-episode replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2610.27406v1 three-benchmark study',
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
        name: 'a measured anti-persistence run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; an on-policy anti-persistence run over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 12-episode replay is a deterministic synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'Table 17 reward values already include the synthesis cost penalty; the gate verifies only the UCB addition.',
      'The provenance audit is descriptive and explicitly non-causal; the gate checks that this is recorded honestly rather than treating the association as a causal reproduction estimate.',
      'No token or price column is reported; per-task LLM-call counts are the reported cost anchor and no CNY claim is made.',
    ],
  };
}

export function checkAntiPersistenceGate(
  record: AntiPersistenceRecord,
  input: AntiPersistenceInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildAntiPersistenceGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('anti-persistence: the record does not recompute from its inputs');
  }
}

export function antiPersistenceGateLines(record: AntiPersistenceRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const m = r.main;
  const c = r.cost;
  const d = r.discard;
  const s = r.stats;
  const demo = r.demo;
  return [
    `metric: ${record.metric}`,
    `main: averages ${MAIN_METHODS.map((method) => `${method} ${m.averages[method]}`).join(' ')}; max gap ${m.maxAbsGap}; winners ${m.cellWinners.join('/')}; anti wins ${m.antiWins}; anti lead traj ${m.antiLeadOverTraj} abs ${m.antiLeadOverAbs} joint ${m.antiLeadOverJoint}; below traj abs ${m.absBelowTraj} joint ${m.jointBelowTraj}; gains traj ${m.antiMeanGainOverTraj} reflexion ${m.antiMeanGainOverReflexion} abs ${m.antiMeanGainOverAbs} joint ${m.antiMeanGainOverJoint}`,
    `cost: means ${MEMORY_METHODS.map((method) => `${method} ${c.means[method]}`).join(' ')}; max summary gap ${c.maxSummaryGap}; lowest ${c.lowestCallsMethod}`,
    `discard: ${d.rows.map((row) => `${row.backbone}/${row.bench} ${row.discard} vs ${row.persist} delta ${row.computedDelta}`).join('; ')}; min delta ${d.minDelta}; max gap ${d.maxDeltaGap}; all positive ${status(d.allPositive)}`,
    `stats: ${s.rows.map((row) => `${row.baseline} mean ${row.computedMeanDelta} gap ${row.meanGapPp} positive ${row.computedPositiveCells}`).join('; ')}; max mean gap ${s.maxMeanGapPp}; all CI contain ${status(s.allCiContainComputed)}; all Holm below five ${status(s.allHolmBelowFive)}`,
    `gamma sweep: default ${r.gammaSweep.defaultAlf}/${r.gammaSweep.defaultWeb} best alt ${r.gammaSweep.bestAltAlf}/${r.gammaSweep.bestAltWeb} min lead ${r.gammaSweep.minLeadPp} best both ${status(r.gammaSweep.defaultBestBoth)} non-monotone ${status(r.gammaSweep.nonMonotone)}`,
    `trajectory budget: default ${r.trajectoryBudget.defaultAlf}/${r.trajectoryBudget.defaultWeb} best alt ${r.trajectoryBudget.bestAltAlf}/${r.trajectoryBudget.bestAltWeb} min lead ${r.trajectoryBudget.minLeadPp} best both ${status(r.trajectoryBudget.defaultBestBoth)}`,
    `log budget: default ${r.logBudget.defaultAlf}/${r.logBudget.defaultWeb} best alt ${r.logBudget.bestAltAlf}/${r.logBudget.bestAltWeb} min lead ${r.logBudget.minLeadPp} best both ${status(r.logBudget.defaultBestBoth)}`,
    `skill content: tasks ${r.skill.tasks} noSkill ${r.skill.noSkill} useful ${r.skill.useful} toxic ${r.skill.toxic} gain ${r.skill.usefulGainPp} drop ${r.skill.toxicDropPp}`,
    `retention: abs ${r.retention.absBefore}->${r.retention.absAfter} anti ${r.retention.antiBefore}->${r.retention.antiAfter} gain ${r.retention.absGainPp} harm ${r.retention.antiHarmPp}`,
    `provenance: settings ${r.provenance.settings} positive lower bound ${r.provenance.positiveSettingsLowerBound} max gap ${r.provenance.maxGap} setting ${r.provenance.maxGapSetting} causal ${status(r.provenance.causalIdentified)} majority ${status(r.provenance.majorityPositive)}`,
    `worked: ${r.worked.rows.map((row) => `${row.mode} ${row.computedUcb}`).join(' ')} max gap ${r.worked.maxGap} winner ${r.worked.winner}`,
    `probe: low ${r.probe.lowPickComputed} high ${r.probe.highPickComputed} matches ${status(r.probe.lowPickMatches)}/${status(r.probe.highPickMatches)} flipped ${status(r.probe.flipped)}`,
    `demo: ${DEMO_POLICIES.map((policy) => `${policy} ${demo.policies[policy].successPct}% calls ${demo.policies[policy].meanCalls}`).join('; ')}; discarding gain ${demo.discardingGainPp}pp; lead over strategic ${demo.banditLeadOverStrategicPp}pp over noMemory ${demo.banditLeadOverNoMemoryPp}pp; reproduced persist ${demo.policies.banditPersist.reproduced} discard ${demo.policies.banditDiscard.reproduced}; bonus differs at ${demo.bonusDifferenceIndices.join(',') || 'none'}; picks ${demo.policies.banditDiscard.picks.join(',')}`,
    `main averages reconcile: ${status(v.mainAveragesReconcile)}`,
    `anti-persistence leads cells: ${status(v.antiPersistenceLeadsCells)}`,
    `persistent abstractions underperform trajectories: ${status(v.persistentAbstractionsUnderperformTrajectories)}`,
    `discard beats persist in all four reported settings: ${status(v.discardBeatsPersistInReportedSettings)}`,
    `anti-persistence lowest mean call cost: ${status(v.antiPersistenceLowestMeanCallCost)}`,
    `statistics reconcile: ${status(v.statisticsReconcile)}`,
    `gamma sweep default best and non-monotone: ${status(v.gammaSweepDefaultBestAndNonMonotone)}`,
    `trajectory budget default best: ${status(v.trajectoryBudgetDefaultBest)}`,
    `log budget default best: ${status(v.logBudgetDefaultBest)}`,
    `worked example reconciles: ${status(v.workedExampleReconciles)}`,
    `cost weight flips mode choice: ${status(v.costWeightFlipsModeChoice)}`,
    `toxic skill content below no skills: ${status(v.toxicSkillContentBelowNoSkills)}`,
    `skill retention filter opposite: ${status(v.skillRetentionFilterOpposite)}`,
    `provenance gap is descriptive: ${status(v.provenanceGapIsDescriptive)}`,
    `anti-persistence replay beats persistent abstractions: ${status(v.antiPersistenceReplayBeatsPersistentAbstractions)}`,
    `exploration bonus changes selection: ${status(v.explorationBonusChangesSelection)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

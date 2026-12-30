/**
 * R484 — the unit the lane pairs on is the task, not the trial.
 *
 * R481 priced a decisive dispatch as `114 tasks × 4 trials × 2 arms = 456 pairs`, and R483 carried that
 * arithmetic forward as `114 × 6 = 684 pairs` for $7.63. Both counts multiply tasks by trials. The pair
 * artefact the lane writes does not: `compareArms` joins the two arms on the task id and compares
 * `passed_all`, the pass^k of that task, so a fold's `paired` is the number of *tasks* it scored —
 * 40 for the official split, 74 for its swapped half — whatever `TAU_TRIALS` was set to.
 *
 * That is not a wording problem. Trials buy no task-level n: the retail corpus has 114 tasks, the
 * official cross-fit over both halves covers all 114 once, and at the pooled discordance of 0.2131
 * the smallest effect 114 task pairs resolve with 80% power is 12.11 pp. The 684-episode design
 * resolves 4.95 pp only if the analysis counts episodes as independent observations, which is a
 * different statistic from the one the lane publishes and whose variance depends on a within-task
 * correlation no committed arm can estimate (every fold this repository has paid for ran at k = 1).
 *
 * Three readings, no model call:
 *
 *  - **unit audit** — every fold whose split is recorded pairs as many tasks as it evaluated, and
 *    every committed fold ran k = 1, so `paired = tasks × trials` has never been true of a fold.
 *  - **replication audit** — the 291 pooled pairs are not 291 tasks: four official folds score the
 *    same 40 tasks and the swapped fold the other 74, so the pool holds at most 114 distinct tasks
 *    with the official half counted four times (inflation 291 / 114 = 2.55). Whether that repeats
 *    inflate the paired test is measured rather than assumed: two folds with per-task outcomes
 *    (r152, r152c) give both the naive McNemar p and a task-clustered sign-flip p.
 *  - **re-pricing** — each reachable design is priced in task pairs, episodes, trajectories and CNY,
 *    beside the lane that can carry a 5 pp claim: LongMemEval's 500 independent questions, where the
 *    committed cortex-gain pair already ran at discordance 0.054 (MDE 2.91 pp).
 */
import {
  exactMcNemarP,
  minDetectableEffectPp,
  mulberry32,
  pairedPower,
  pairsForEightyPower,
} from './read-gate-power.js';

export const PAIR_UNIT_POWER_SCHEMA = 'microglia.pair-unit-power/1';
export const PAIR_UNIT_POWER_METRIC = 'pair-unit-power@task-clustered@committed-fold/1';

/** One committed fold: what it says it paired, which tasks it scored, and at which k. */
export type UnitFold = {
  readonly id: string;
  readonly record: string;
  readonly recordSha256: string;
  /** `comparison.paired` as the artefact writes it. */
  readonly paired: number;
  /** `foldSplit.evaluated` — empty on a fold that predates the split record (`poc-l4-pair`). */
  readonly evaluated: readonly string[];
  /** `metrics.k` of either arm, or `null` when the artefact predates the field. */
  readonly k: number | null;
  readonly gained: number;
  readonly lost: number;
  readonly deltaPp: number;
};

/** One task's outcomes in one fold, both arms. */
export type RepeatTask = {
  readonly id: string;
  readonly memory: boolean;
  readonly reference: boolean;
};

/** A fold whose per-task outcomes are recovered, so its pairs can be joined across folds by task id. */
export type RepeatFold = {
  readonly id: string;
  readonly tasks: readonly RepeatTask[];
};

export type PairUnitAssumptions = {
  /** Pooled discordance of the 291 committed pairs (R481: 62 / 291 = 0.2131). */
  readonly discordance: number;
  /** Cost of one trajectory, the anchor R481 priced with. */
  readonly perTrajectoryUsd: number;
  readonly cnyPerUsd: number;
  /** Sign-flip replications for the task-clustered test. */
  readonly replications: number;
  readonly seed: number;
};

/** A design that could be dispatched, in the two units that differ: tasks and trials. */
export type DesignRow = {
  readonly id: string;
  readonly label: string;
  readonly tasks: number;
  readonly trials: number;
  /** Within-task correlation assumed between a task's trials; ignored at `trials = 1`. */
  readonly rho: number;
};

/** A lane whose paired sample is large enough to be compared with the retail ceiling. */
export type LaneRow = {
  readonly id: string;
  readonly pairs: number;
  readonly discordant: number;
};

export type PairUnitInput = {
  readonly schema: string;
  readonly assumptions: PairUnitAssumptions;
  readonly pooled: {
    readonly kept: number;
    readonly broke: number;
    readonly deltaPp: number;
    readonly p: number;
  };
  readonly folds: readonly UnitFold[];
  readonly repeats: {
    readonly provenance: readonly { readonly path: string; readonly sha256: string }[];
    readonly folds: readonly RepeatFold[];
  };
  readonly designs: readonly DesignRow[];
  readonly lanes: readonly LaneRow[];
  readonly source: { readonly path: string; readonly sha256: string };
};

export type UnitAudit = {
  readonly folds: number;
  readonly scoredFolds: number;
  readonly pairedEqualsEvaluated: number;
  readonly foldsWithTrials: number;
  readonly pairUnit: 'task';
  readonly episodesPerPairAtK1: number;
};

export type ReplicationAudit = {
  readonly pairs: number;
  readonly tasks: number;
  readonly maxAppearances: number;
  readonly inflation: number;
};

export type RepeatReading = {
  readonly folds: number;
  readonly tasks: number;
  readonly pairs: number;
  readonly clusters: number;
  readonly gains: number;
  readonly losses: number;
  readonly naiveP: number;
  readonly clusterP: number;
  readonly discordantCorrelation: number;
  readonly memoryOutcomeCorrelation: number;
  readonly referenceOutcomeCorrelation: number;
  readonly designEffect: number;
};

export type DesignReading = DesignRow & {
  readonly taskPairs: number;
  readonly episodes: number;
  readonly trajectories: number;
  readonly costUsd: number;
  readonly costCny: number;
  readonly effectivePairs: number;
  readonly mde80TaskPp: number;
  readonly mde80EpisodePp: number;
  readonly powerAtFivePpTask: number;
  readonly powerAtFivePpEpisode: number;
};

export type LaneReading = LaneRow & {
  readonly discordance: number;
  readonly mde80Pp: number;
  readonly pairsForFivePp: number;
  readonly powerAtFivePp: number;
};

export type PairUnitVerdict = {
  readonly unitMatchesPlan: boolean;
  readonly plannedPairs: number;
  readonly planTaskPairs: number;
  readonly retailTaskPairs: number;
  readonly retailMde80Pp: number;
  readonly tasksNeededForFivePp: number;
  readonly retailMultipleNeeded: number;
  readonly clusteredAgreesWithNaive: boolean;
  readonly dispatchRecommended: boolean;
  readonly recommendedLane: string;
};

export type PairUnitRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly assumptions: PairUnitAssumptions;
  readonly pooled: PairUnitInput['pooled'];
  readonly unit: UnitAudit;
  readonly replication: ReplicationAudit;
  readonly repeat: RepeatReading;
  readonly designs: readonly DesignReading[];
  readonly lanes: readonly LaneReading[];
  readonly claim: {
    readonly dimensions: readonly string[];
    readonly limitations: readonly string[];
  };
  readonly verdict: PairUnitVerdict;
};

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function validate(input: PairUnitInput): void {
  if (input.schema !== PAIR_UNIT_POWER_SCHEMA) {
    throw new RangeError(`schema must be ${PAIR_UNIT_POWER_SCHEMA}`);
  }
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  const a = input.assumptions;
  if (!(a.discordance > 0 && a.discordance <= 1)) throw new RangeError('discordance must be in (0, 1]');
  if (!(a.perTrajectoryUsd > 0)) throw new RangeError('perTrajectoryUsd must be positive');
  if (!(a.cnyPerUsd > 0)) throw new RangeError('cnyPerUsd must be positive');
  if (!Number.isInteger(a.replications) || a.replications < 1) {
    throw new RangeError('replications must be a positive integer');
  }
  if (!Number.isInteger(a.seed) || a.seed < 0) throw new RangeError('seed must be a non-negative integer');
  if (input.folds.length === 0) throw new RangeError('folds must not be empty');
  if (!input.folds.some((fold) => fold.evaluated.length > 0)) {
    throw new RangeError('at least one fold must name the tasks it evaluated');
  }
  const foldIds = new Set<string>();
  for (const fold of input.folds) {
    if (foldIds.has(fold.id)) throw new RangeError(`duplicate fold ${fold.id}`);
    foldIds.add(fold.id);
    if (!Number.isInteger(fold.paired) || fold.paired < 1) throw new RangeError(`fold ${fold.id} paired must be positive`);
    if (fold.k !== null && (!Number.isInteger(fold.k) || fold.k < 1)) {
      throw new RangeError(`fold ${fold.id} has a non-integer or non-positive k`);
    }
  }
  if (input.designs.length === 0) throw new RangeError('designs must not be empty');
  for (const design of input.designs) {
    if (!Number.isInteger(design.tasks) || design.tasks < 1) {
      throw new RangeError(`design ${design.id} tasks must be a positive integer`);
    }
    if (!Number.isInteger(design.trials) || design.trials < 1) {
      throw new RangeError(`design ${design.id} trials must be a positive integer`);
    }
    if (!(design.rho >= 0 && design.rho < 1)) throw new RangeError(`design ${design.id} rho must be in [0, 1)`);
  }
  if (input.lanes.length === 0) throw new RangeError('lanes must not be empty');
  for (const lane of input.lanes) {
    if (!Number.isInteger(lane.pairs) || lane.pairs < 1) throw new RangeError(`lane ${lane.id} pairs must be positive`);
    if (!Number.isInteger(lane.discordant) || lane.discordant < 0 || lane.discordant > lane.pairs) {
      throw new RangeError(`lane ${lane.id} discordant must be between 0 and pairs`);
    }
  }
}

/** Which folds pair the same number of units they scored, and at which k. */
function auditUnits(folds: readonly UnitFold[]): UnitAudit {
  const scored = folds.filter((fold) => fold.evaluated.length > 0);
  return {
    folds: folds.length,
    scoredFolds: scored.length,
    pairedEqualsEvaluated: scored.filter((fold) => fold.paired === fold.evaluated.length).length,
    foldsWithTrials: folds.filter((fold) => fold.k !== null && fold.k > 1).length,
    pairUnit: 'task',
    episodesPerPairAtK1: 1,
  };
}

/** How many distinct tasks the pooled pairs actually hold, and the factor by which the pool repeats them. */
function auditReplication(folds: readonly UnitFold[]): ReplicationAudit {
  const appearances = new Map<string, number>();
  let pairs = 0;
  for (const fold of folds) {
    pairs += fold.paired;
    for (const id of fold.evaluated) appearances.set(id, (appearances.get(id) ?? 0) + 1);
  }
  const tasks = appearances.size;
  const maxAppearances = Math.max(0, ...appearances.values());
  return {
    pairs,
    tasks,
    maxAppearances,
    inflation: round4(pairs / tasks),
  };
}

/** Pearson correlation of two equal-length, non-empty vectors; 0 when either has no variance. */
function correlation(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  const meanX = xs.reduce((sum, x) => sum + x, 0) / n;
  const meanY = ys.reduce((sum, y) => sum + y, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    // The caller passes equal-length vectors: the two folds were checked to score the same tasks.
    const ax = (xs[i] as number) - meanX;
    const ay = (ys[i] as number) - meanY;
    num += ax * ay;
    dx += ax * ax;
    dy += ay * ay;
  }
  if (dx === 0 || dy === 0) return 0;
  return round4(num / Math.sqrt(dx * dy));
}

/**
 * The two-fold reading: naive McNemar against a sign-flip permutation over tasks.
 *
 * Two folds that score the same tasks are repeated measures, not two samples. The naive test treats
 * their 2 × 40 pairs as independent; the clustered test flips the sign of a task's whole net
 * contribution and asks how often the absolute total reaches the observed one. If the two agree, the
 * pool's repeats do not inflate the paired test — a result the fold structure cannot show without
 * per-task outcomes, which only the two cached folds carry.
 */
function repeatReading(repeats: PairUnitInput['repeats'], assumptions: PairUnitAssumptions): RepeatReading {
  const [first, second] = repeats.folds;
  if (first === undefined || second === undefined || repeats.folds.length !== 2) {
    throw new RangeError('the repeat reading needs exactly two folds with per-task outcomes');
  }
  if (first.tasks.length === 0) throw new RangeError('the repeat folds must score at least one task');
  if (first.tasks.length !== second.tasks.length) {
    throw new RangeError('the two repeat folds do not score the same tasks');
  }
  const discordant = (task: RepeatTask): number => {
    if (task.memory && !task.reference) return 1;
    if (task.reference && !task.memory) return -1;
    return 0;
  };
  const secondById = new Map(second.tasks.map((task) => [task.id, task] as const));
  const nets: number[] = [];
  const d1: number[] = [];
  const d2: number[] = [];
  const mem1: number[] = [];
  const mem2: number[] = [];
  const ref1: number[] = [];
  const ref2: number[] = [];
  let gains = 0;
  let losses = 0;
  for (const task of first.tasks) {
    const partner = secondById.get(task.id);
    if (partner === undefined) throw new RangeError(`task ${task.id} is missing from the second repeat fold`);
    const a = discordant(task);
    const b = discordant(partner);
    d1.push(a);
    d2.push(b);
    mem1.push(task.memory ? 1 : 0);
    mem2.push(partner.memory ? 1 : 0);
    ref1.push(task.reference ? 1 : 0);
    ref2.push(partner.reference ? 1 : 0);
    if (a > 0) gains += 1;
    if (a < 0) losses += 1;
    if (b > 0) gains += 1;
    if (b < 0) losses += 1;
    nets.push(a + b);
  }
  const pairs = first.tasks.length * 2;
  const clusters = nets.filter((net) => net !== 0);
  const observed = Math.abs(clusters.reduce((sum, net) => sum + net, 0));
  const random = mulberry32(assumptions.seed);
  let reached = 0;
  for (let replication = 0; replication < assumptions.replications; replication += 1) {
    let total = 0;
    for (const net of clusters) total += random() < 0.5 ? net : -net;
    if (Math.abs(total) >= observed) reached += 1;
  }
  const discordantCorrelation = correlation(d1, d2);
  return {
    folds: 2,
    tasks: first.tasks.length,
    pairs,
    clusters: clusters.length,
    gains,
    losses,
    naiveP: round6(exactMcNemarP(gains, losses)),
    clusterP: round6((1 + reached) / (1 + assumptions.replications)),
    discordantCorrelation,
    memoryOutcomeCorrelation: correlation(mem1, mem2),
    referenceOutcomeCorrelation: correlation(ref1, ref2),
    designEffect: round4(1 + Math.max(0, discordantCorrelation)),
  };
}

/** One design in both units: the task pairs the lane would print and the episodes it would pay for. */
function designReading(design: DesignRow, assumptions: PairUnitAssumptions): DesignReading {
  const episodes = design.tasks * design.trials;
  const trajectories = episodes * 2;
  const costUsd = round4(trajectories * assumptions.perTrajectoryUsd);
  const effectivePairs =
    design.trials === 1 ? design.tasks : round4(episodes / (1 + (design.trials - 1) * design.rho));
  return {
    ...design,
    taskPairs: design.tasks,
    episodes,
    trajectories,
    costUsd,
    costCny: round4(costUsd * assumptions.cnyPerUsd),
    effectivePairs,
    mde80TaskPp: minDetectableEffectPp(design.tasks, assumptions.discordance),
    mde80EpisodePp: minDetectableEffectPp(effectivePairs, assumptions.discordance),
    powerAtFivePpTask: pairedPower(design.tasks, assumptions.discordance, 5),
    powerAtFivePpEpisode: pairedPower(effectivePairs, assumptions.discordance, 5),
  };
}

/** A lane priced at its own discordance, so the retail ceiling can be read beside one that clears it. */
function laneReading(lane: LaneRow): LaneReading {
  const discordance = round6(lane.discordant / lane.pairs);
  return {
    ...lane,
    discordance,
    mde80Pp: minDetectableEffectPp(lane.pairs, discordance),
    // A five-point effect is non-zero, so the price is a number; the null branch is the zero-effect case.
    pairsForFivePp: pairsForEightyPower(discordance, 5) as number,
    powerAtFivePp: pairedPower(lane.pairs, discordance, 5),
  };
}

export function buildPairUnitPower(input: PairUnitInput): PairUnitRecord {
  validate(input);
  const unit = auditUnits(input.folds);
  const replication = auditReplication(input.folds);
  const repeat = repeatReading(input.repeats, input.assumptions);
  const designs = input.designs.map((design) => designReading(design, input.assumptions));
  const lanes = input.lanes.map(laneReading);
  const plan = designs.find((design) => design.id === 'crossfit-114x6');
  if (plan === undefined) throw new RangeError('the designs must price the planned cross-fit design crossfit-114x6');
  const retailTaskPairs = replication.tasks;
  const retailMde80Pp = minDetectableEffectPp(retailTaskPairs, input.assumptions.discordance);
  const tasksNeededForFivePp = pairsForEightyPower(input.assumptions.discordance, 5) as number;
  const clusteredAgreesWithNaive = Math.abs(repeat.clusterP - repeat.naiveP) <= 0.05;
  const unitMatchesPlan = unit.scoredFolds === unit.pairedEqualsEvaluated && plan.episodes === plan.taskPairs;
  return {
    schema: input.schema,
    metric: PAIR_UNIT_POWER_METRIC,
    source: input.source,
    assumptions: input.assumptions,
    pooled: input.pooled,
    unit,
    replication,
    repeat,
    designs,
    lanes,
    claim: {
      dimensions: [
        'The unit audit reads every fold\'s `comparison.paired` against its own `foldSplit.evaluated`: a fold pairs the tasks it scored, not the tasks times the trials.',
        'The replication audit counts distinct task ids across the pool, so a pool of 291 pairs over 114 tasks is reported as 114 tasks with an inflation factor rather than as 291 independent observations.',
        'The repeat reading tests two folds that score the same 40 tasks twice: naive McNemar over 80 pairs beside a sign-flip permutation over the 40 task clusters, with the correlation of the discordant indicator across folds.',
        'Every design is priced twice — the task pairs the lane prints and the episodes it pays for — and the episode figure is shown only under a stated within-task correlation.',
        'The LongMemEval lane is priced at its own committed discordance so the retail ceiling is read beside a lane that can carry a 5 pp claim.',
      ],
      limitations: [
        'Only two committed folds carry per-task outcomes (r152, r152c), so the repeat reading is two folds on one 40-task set; the other four folds are audited by count and task list only.',
        'The episode-level MDE depends on a within-task correlation no committed arm can estimate: every fold this repository has paid for ran at k = 1.',
        'The discordance is the pooled 0.2131 of the 291 committed pairs; a different corpus would move every MDE on this page.',
        'No model call, embedding or network request is made; zero cost.',
      ],
    },
    verdict: {
      unitMatchesPlan,
      plannedPairs: plan.episodes,
      planTaskPairs: plan.taskPairs,
      retailTaskPairs,
      retailMde80Pp,
      tasksNeededForFivePp,
      retailMultipleNeeded: round4(tasksNeededForFivePp / retailTaskPairs),
      clusteredAgreesWithNaive,
      dispatchRecommended: unitMatchesPlan && plan.mde80TaskPp <= 5,
      recommendedLane: 'longmemeval',
    },
  };
}

export function checkPairUnitPower(record: PairUnitRecord, input: PairUnitInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildPairUnitPower(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function pairUnitPowerLines(record: PairUnitRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `unit: ${record.unit.pairedEqualsEvaluated} of ${record.unit.scoredFolds} scored folds pair exactly the tasks they evaluated; folds with k > 1: ${record.unit.foldsWithTrials}`,
    `replication: ${record.replication.pairs} pairs over ${record.replication.tasks} distinct tasks, max ${record.replication.maxAppearances} appearances, inflation ${record.replication.inflation}`,
    `repeat: gains ${record.repeat.gains}, losses ${record.repeat.losses}, naive p ${record.repeat.naiveP}, clustered p ${record.repeat.clusterP}, discordant rho ${record.repeat.discordantCorrelation}, outcome rho ${record.repeat.memoryOutcomeCorrelation} / ${record.repeat.referenceOutcomeCorrelation}`,
    ...record.designs.map(
      (design) =>
        `design ${design.id}: ${design.taskPairs} task pair(s), ${design.episodes} episode(s), ${design.trajectories} trajectory(ies), $${design.costUsd} / CNY ${design.costCny}, MDE80 task ${design.mde80TaskPp} pp, episode ${design.mde80EpisodePp} pp, power@5pp task ${design.powerAtFivePpTask}`,
    ),
    ...record.lanes.map(
      (lane) =>
        `lane ${lane.id}: ${lane.pairs} pairs, discordance ${lane.discordance}, MDE80 ${lane.mde80Pp} pp, pairs for 5pp ${lane.pairsForFivePp}, power@5pp ${lane.powerAtFivePp}`,
    ),
    `retail ceiling: ${record.verdict.retailTaskPairs} task pairs, MDE80 ${record.verdict.retailMde80Pp} pp, ${record.verdict.tasksNeededForFivePp} pairs needed for 5pp (${record.verdict.retailMultipleNeeded}x the corpus)`,
    `unit matches plan: ${flag(record.verdict.unitMatchesPlan)} (${record.verdict.plannedPairs} planned pairs = ${record.verdict.planTaskPairs} task pairs)`,
    `clustered agrees with naive: ${flag(record.verdict.clusteredAgreesWithNaive)}`,
    `dispatch recommended: ${record.verdict.dispatchRecommended ? 'true' : 'FALSE'}; recommended lane: ${record.verdict.recommendedLane}`,
  ];
}

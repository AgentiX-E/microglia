/**
 * R314: what repeated draws of one grid are worth when they are averaged instead of compared one by one.
 *
 * R312 measured the lane's run-to-run noise: three identical three-arm grids at `temperature: 0`, seed
 * 300 had reference pass^4 move 0.850 -> 0.800 -> 0.875, 9 of 40 task outcomes flipped, and a single
 * grid's minimum detectable difference was 15.7-19.8pp against a 5pp bar. The obvious response — buy
 * one more grid — does not help: two single draws differ by as much as the noise. The alternative this
 * module prices is to **average the same task over R replicated grids** before pairing the arms.
 *
 * ## The estimator
 *
 * Each arm scores the same tasks in each of R replicated grids. For arm `a` and task `t`, the per-task
 * rate `p_a(t)` is the share of the R draws that passed. The contrast `B - A` is the mean over tasks of
 * `p_B(t) - p_A(t)`, in points. The unit of inference is the **task** (40 clusters), and each cluster
 * carries R paired outcomes, so:
 *
 *  - the interval is a percentile bootstrap over tasks, seeded and fixed like every other reader here;
 *  - the p-value is the exact two-sided sign-flip randomization distribution of the task-level mean.
 *    Each task's integer difference `count_B(t) - count_A(t)` lies in `[-R, R]`, so the null
 *    distribution of the sum over all `2^k` sign assignments (k <= 40) can be enumerated by dynamic
 *    programming over integers — no Monte Carlo draw, no seed, and a small fixture can be checked
 *    against brute force;
 *  - the standard error is the sample standard deviation of the task-level differences over `sqrt(n)`
 *    and the 80%-power minimum detectable difference is `POWER_Z * SE`, the same `z` the McNemar
 *    formula uses. As R grows the within-task noise is divided by R, so the SE falls roughly by
 *    `sqrt(R)` until the between-task heterogeneity of the effect is all that is left.
 *
 * ## What is reported beside it
 *
 *  - every replicate's own single-draw reading (`perReplicate`), so a reader sees the draws the average
 *    replaced and the mean single-draw MDE the aggregate is compared against;
 *  - `varianceGain` — mean single-draw SE^2 over aggregate SE^2 (R for independent draws, less when the
 *    effect itself varies across tasks);
 *  - `unpairedSePp` and `pairingGain` — the standard error if the two arms were compared as two
 *    independent samples of tasks, over the paired SE. Pairing is what removes task difficulty from
 *    the contrast; a gain near 1 would say it removes nothing on this grid;
 *  - `majority` — for an odd R only: the same contrast on each task's majority-of-R outcome, the
 *    multi-trial vote the noise-floor record names. It discards the magnitude of split tasks, so it is
 *    a secondary estimator, and it is null for an even R because a tie has no majority;
 *  - `verdict` — `pairedVerdict` on the aggregate (delta, exact p, paired n, aggregate MDE, interval),
 *    the same HARM / BENEFIT / UNRESOLVED rule every other reader calls rather than copies.
 *
 * ## What it refuses
 *
 * A grid that is not three arms over one task set, grids that scored different tasks, fewer than two
 * grids, duplicate labels, and a task set of fewer than two tasks (a variance over one task is not an
 * estimate). Those refusals are what let the record's `--check` recompute every number from its own
 * embedded rows.
 */
import { bootstrapCI, mulberry32 } from '@agentix-e/microglia';
import { POWER_Z, detectableDelta } from './detectable.js';
import { compareArms, type ArmTask } from './l4.js';
import { pairedVerdict, type PairedVerdictState } from './paired-verdict.js';
import { threeArmReading, type ThreeArmArm, type ThreeArmContrast } from './three-arm.js';

/** One scored grid: the three arms of one dispatch, over one task set. */
export type AggregateGrid = {
  readonly label: string;
  readonly reference: ThreeArmArm;
  readonly held: ThreeArmArm;
  readonly live: ThreeArmArm;
};

/** One replicate's own single-draw contrast, kept beside the average that replaced it. */
export type AggregateReplicateContrast = {
  readonly label: string;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly lost: number;
  readonly gained: number;
  readonly verdict: PairedVerdictState;
  /** Standard error of this draw's paired difference, in points. */
  readonly sePp: number;
  /** 80%-power minimum detectable difference of this draw, in points (null when no variance exists). */
  readonly mdePp: number | null;
};

/** Majority-of-R outcome contrast; present only for an odd replicate count. */
export type AggregateMajority = {
  readonly leftPassRate: number;
  readonly rightPassRate: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly lost: number;
  readonly gained: number;
  readonly detectablePp: number | null;
  readonly verdict: PairedVerdictState;
};

/** One arm pair, aggregated over R replicates with task-clustered inference. */
export type AggregateContrast = {
  readonly left: string;
  readonly right: string;
  readonly paired: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly sePp: number;
  readonly mdePp: number | null;
  readonly unpairedSePp: number;
  readonly pairingGain: number | null;
  readonly meanSingleSePp: number;
  readonly meanSingleMdePp: number | null;
  readonly mdeRatio: number | null;
  readonly meanSingleHalfWidthPp: number;
  readonly halfWidthRatio: number | null;
  readonly varianceGain: number | null;
  readonly verdict: PairedVerdictState;
  readonly reason: string;
  readonly majority: AggregateMajority | null;
  readonly perReplicate: readonly AggregateReplicateContrast[];
};

export type ReplicateAggregateReading = {
  readonly replicates: number;
  readonly tasks: number;
  readonly knowledge: AggregateContrast;
  readonly selection: AggregateContrast;
  readonly net: AggregateContrast;
  /** knowledge + selection - net; zero by construction, carried so a reader can check it. */
  readonly additivityPp: number;
};

export type ReplicateAggregateOptions = {
  /** Bootstrap seed for every interval; fixed so a record recomputes to itself. */
  readonly seed?: number;
  readonly resamples?: number;
};

function refuse(message: string): never {
  throw new Error(message);
}

function meanOf(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Sample standard deviation with the n-1 denominator; the caller has already ensured n >= 2. */
function sampleSd(values: readonly number[]): number {
  const mean = meanOf(values);
  let sum = 0;
  for (const value of values) sum += (value - mean) * (value - mean);
  return Math.sqrt(sum / (values.length - 1));
}

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/**
 * Exact two-sided sign-flip p-value for integer task-level differences.
 *
 * Under the null the R paired draws in each task exchange arms, so the sign of each task's total
 * difference is a fair coin. The statistic is the sum of the signed differences; its distribution over
 * all `2^k` assignments (zeros ignored) is computed by dynamic programming on the integer sum, which
 * is exact because each difference is an integer in `[-R, R]` and the count of assignments is at most
 * `2^40` — exactly representable in a double. The observed sum is one of those assignments, so the
 * returned p is a rational in `[0, 1]` with no simulation error.
 */
export function signFlipExactP(differences: readonly number[]): number {
  const magnitudes: number[] = [];
  let observed = 0;
  for (const value of differences) {
    if (!Number.isInteger(value)) {
      refuse(`a sign-flip test needs integer task differences, read ${String(value)}`);
    }
    observed += value;
    if (value !== 0) magnitudes.push(Math.abs(value));
  }
  if (magnitudes.length === 0) return 1;
  const reach = magnitudes.reduce((sum, value) => sum + value, 0);
  let counts = new Float64Array(2 * reach + 1);
  counts[reach] = 1;
  let span = 0;
  for (const magnitude of magnitudes) {
    const next = new Float64Array(2 * reach + 1);
    for (let sum = -span; sum <= span; sum += 1) {
      const ways = counts[reach + sum] as number;
      if (ways === 0) continue;
      const up = reach + sum + magnitude;
      const down = reach + sum - magnitude;
      next[up] = (next[up] as number) + ways;
      next[down] = (next[down] as number) + ways;
    }
    counts = next;
    span += magnitude;
  }
  const threshold = Math.abs(observed);
  let tail = 0;
  for (let sum = -span; sum <= span; sum += 1) {
    if (Math.abs(sum) >= threshold) tail += counts[reach + sum] as number;
  }
  return tail / 2 ** magnitudes.length;
}

type Counts = Readonly<Record<'reference' | 'held' | 'live', ReadonlyMap<string, number>>>;

function countsByArm(grids: readonly AggregateGrid[], ids: readonly string[]): Counts {
  const map = (
    pick: (grid: AggregateGrid) => ThreeArmArm,
  ): ReadonlyMap<string, number> => {
    const counts = new Map<string, number>(ids.map((id) => [id, 0]));
    for (const grid of grids) {
      const arm = pick(grid);
      for (const task of arm.tasks) {
        counts.set(task.id, (counts.get(task.id) as number) + (task.passedAll ? 1 : 0));
      }
    }
    return counts;
  };
  return {
    reference: map((grid) => grid.reference),
    held: map((grid) => grid.held),
    live: map((grid) => grid.live),
  };
}

function majorityArm(ids: readonly string[], counts: ReadonlyMap<string, number>, replicates: number): ArmTask[] {
  return ids.map((id) => ({ id, passedAll: (counts.get(id) as number) * 2 > replicates }));
}

function contrastOf(
  key: 'knowledge' | 'selection' | 'net',
  left: 'reference' | 'held',
  right: 'held' | 'live',
  grids: readonly AggregateGrid[],
  readings: readonly { readonly knowledge: ThreeArmContrast; readonly selection: ThreeArmContrast; readonly net: ThreeArmContrast }[],
  ids: readonly string[],
  counts: Counts,
  served: Readonly<Record<'reference' | 'held' | 'live', number>>,
  options: { readonly seed: number; readonly resamples: number },
): AggregateContrast {
  const replicates = grids.length;
  const n = ids.length;
  const fractions = ids.map((id) => ((counts[right].get(id) as number) - (counts[left].get(id) as number)) / replicates);
  const integers = ids.map((id) => (counts[right].get(id) as number) - (counts[left].get(id) as number));
  const deltaFrac = meanOf(fractions);
  const interval = bootstrapCI(fractions, undefined, options.resamples, mulberry32(options.seed));
  const seFrac = sampleSd(fractions) / Math.sqrt(n);
  const mde = seFrac === 0 ? Number.POSITIVE_INFINITY : POWER_Z * seFrac * 100;
  const leftRates = ids.map((id) => (counts[left].get(id) as number) / replicates);
  const rightRates = ids.map((id) => (counts[right].get(id) as number) / replicates);
  const leftSd = sampleSd(leftRates);
  const rightSd = sampleSd(rightRates);
  const unpairedSePp = Math.sqrt((leftSd * leftSd) / n + (rightSd * rightSd) / n) * 100;
  const pairingGain = seFrac === 0 ? null : finiteOrNull(unpairedSePp / (seFrac * 100));

  const perReplicate: AggregateReplicateContrast[] = grids.map((grid, index) => {
    const leftTasks = new Map((left === 'reference' ? grid.reference : grid.held).tasks.map((task) => [task.id, task.passedAll]));
    const rightTasks = new Map((right === 'held' ? grid.held : grid.live).tasks.map((task) => [task.id, task.passedAll]));
    const binary = ids.map((id) => (rightTasks.get(id) === true ? 1 : 0) - (leftTasks.get(id) === true ? 1 : 0));
    const se = sampleSd(binary) / Math.sqrt(n);
    const single = (readings[index] as { readonly knowledge: ThreeArmContrast; readonly selection: ThreeArmContrast; readonly net: ThreeArmContrast })[key];
    return {
      label: grid.label,
      deltaPp: single.comparison.deltaPp,
      ciLowPp: single.comparison.ciLowPp,
      ciHighPp: single.comparison.ciHighPp,
      p: single.comparison.p,
      lost: single.comparison.lost,
      gained: single.comparison.gained,
      verdict: single.verdict.state,
      sePp: se * 100,
      mdePp: finiteOrNull(se === 0 ? Number.POSITIVE_INFINITY : POWER_Z * se * 100),
    };
  });

  const singleSes = perReplicate.map((entry) => entry.sePp);
  const singleMdes = perReplicate.map((entry) => entry.mdePp);
  const meanSingleSePp = meanOf(singleSes);
  const meanSingleMdePp = singleMdes.some((value) => value === null)
    ? null
    : meanOf(singleMdes as readonly number[]);
  const meanSingleHalfWidthPp = meanOf(perReplicate.map((entry) => (entry.ciHighPp - entry.ciLowPp) / 2));
  const aggregateHalfWidthPp = (interval.high * 100 - interval.low * 100) / 2;
  const meanSingleSeSq = meanOf(singleSes.map((value) => value * value));

  let majority: AggregateMajority | null = null;
  if (replicates % 2 === 1) {
    const leftMajority = majorityArm(ids, counts[left], replicates);
    const rightMajority = majorityArm(ids, counts[right], replicates);
    const comparison = compareArms(leftMajority, rightMajority, options.seed, options.resamples);
    const discordance = (comparison.lost + comparison.gained) / comparison.paired;
    const detectable = detectableDelta(comparison.paired, discordance) * 100;
    const majorityVerdict = pairedVerdict({
      deltaPp: comparison.deltaPp,
      p: comparison.p,
      paired: comparison.paired,
      servedPacks: served[right],
      detectablePp: Number.isFinite(detectable) ? detectable : Number.POSITIVE_INFINITY,
      ciHighPp: comparison.ciHighPp,
    });
    majority = {
      leftPassRate: leftMajority.filter((task) => task.passedAll).length / n,
      rightPassRate: rightMajority.filter((task) => task.passedAll).length / n,
      deltaPp: comparison.deltaPp,
      ciLowPp: comparison.ciLowPp,
      ciHighPp: comparison.ciHighPp,
      p: comparison.p,
      lost: comparison.lost,
      gained: comparison.gained,
      detectablePp: finiteOrNull(Number.isFinite(detectable) ? detectable : Number.POSITIVE_INFINITY),
      verdict: majorityVerdict.state,
    };
  }

  const p = signFlipExactP(integers);
  const verdict = pairedVerdict({
    deltaPp: deltaFrac * 100,
    p,
    paired: n,
    servedPacks: served[right],
    detectablePp: mde,
    ciHighPp: interval.high * 100,
  });

  return {
    left,
    right,
    paired: n,
    deltaPp: deltaFrac * 100,
    ciLowPp: interval.low * 100,
    ciHighPp: interval.high * 100,
    p,
    sePp: seFrac * 100,
    mdePp: finiteOrNull(mde),
    unpairedSePp,
    pairingGain,
    meanSingleSePp,
    meanSingleMdePp,
    mdeRatio:
      meanSingleMdePp !== null && meanSingleMdePp > 0 && Number.isFinite(mde) ? finiteOrNull(mde / meanSingleMdePp) : null,
    meanSingleHalfWidthPp,
    halfWidthRatio:
      aggregateHalfWidthPp > 0 && meanSingleHalfWidthPp > 0
        ? finiteOrNull(aggregateHalfWidthPp / meanSingleHalfWidthPp)
        : null,
    varianceGain: seFrac === 0 ? null : finiteOrNull(meanSingleSeSq / ((seFrac * 100) ** 2)),
    verdict: verdict.state,
    reason: verdict.reason,
    majority,
    perReplicate,
  };
}

/**
 * Reduce R >= 2 replicated three-arm grids to task-clustered aggregate contrasts.
 *
 * Refusals: fewer than two grids, duplicate labels, an empty arm, a grid whose arms scored different
 * tasks, grids that scored different tasks, a task set smaller than two (no variance to estimate).
 */
export function replicateAggregateReading(
  grids: readonly AggregateGrid[],
  options: ReplicateAggregateOptions = {},
): ReplicateAggregateReading {
  if (grids.length < 2) {
    refuse(`a replicate average needs at least two grids, read ${String(grids.length)}`);
  }
  const labels = grids.map((grid) => grid.label);
  if (new Set(labels).size !== labels.length) {
    refuse(`grid labels must be distinct, read ${labels.join(', ')}`);
  }
  const readings = grids.map((grid) => threeArmReading(grid));
  const first = grids[0] as AggregateGrid;
  if (first.reference.tasks.length < 2) {
    refuse(
      `an aggregate needs at least two paired tasks to estimate a variance, read ${String(first.reference.tasks.length)}`,
    );
  }
  const ids = [...first.reference.tasks.map((task) => task.id)].sort();
  const signature = ids.join(',');
  for (const grid of grids) {
    const other = [...grid.reference.tasks.map((task) => task.id)].sort().join(',');
    if (other !== signature) {
      refuse(
        `grid '${grid.label}' did not score the same tasks as '${first.label}': an average over two ` +
          'different splits is a task-set difference, not a replicated draw',
      );
    }
  }
  const counts = countsByArm(grids, ids);
  const served: Record<'reference' | 'held' | 'live', number> = {
    reference: grids.reduce((sum, grid) => sum + grid.reference.servedPacks, 0),
    held: grids.reduce((sum, grid) => sum + grid.held.servedPacks, 0),
    live: grids.reduce((sum, grid) => sum + grid.live.servedPacks, 0),
  };
  const resolved = { seed: options.seed ?? 7, resamples: options.resamples ?? 10_000 };
  const knowledge = contrastOf('knowledge', 'reference', 'held', grids, readings, ids, counts, served, resolved);
  const selection = contrastOf('selection', 'held', 'live', grids, readings, ids, counts, served, resolved);
  const net = contrastOf('net', 'reference', 'live', grids, readings, ids, counts, served, resolved);
  return {
    replicates: grids.length,
    tasks: ids.length,
    knowledge,
    selection,
    net,
    additivityPp: knowledge.deltaPp + selection.deltaPp - net.deltaPp,
  };
}

/** One line per contrast, so a dispatch log names the aggregate before the record is opened. */
export function aggregateLines(reading: ReplicateAggregateReading): readonly string[] {
  const entries: readonly (readonly ['knowledge' | 'selection' | 'net', AggregateContrast])[] = [
    ['knowledge', reading.knowledge],
    ['selection', reading.selection],
    ['net', reading.net],
  ];
  const show = (value: number | null): string => (value === null ? 'inf' : value.toFixed(2));
  return entries.map(([label, contrast]) => {
    const majority =
      contrast.majority === null
        ? 'majority=n/a'
        : `majority=${contrast.majority.deltaPp.toFixed(2)}pp`;
    return (
      `[aggregate] ${label}: ${contrast.left} -> ${contrast.right} ` +
      `delta=${contrast.deltaPp.toFixed(2)}pp [${contrast.ciLowPp.toFixed(2)}, ${contrast.ciHighPp.toFixed(2)}] ` +
      `p=${contrast.p.toFixed(4)} mde=${show(contrast.mdePp)}pp single-mde=${show(contrast.meanSingleMdePp)}pp ` +
      `ratio=${contrast.mdeRatio === null ? 'n/a' : contrast.mdeRatio.toFixed(2)} ` +
      `gain=${show(contrast.varianceGain)} pairing=${show(contrast.pairingGain)} ${majority} -> ${contrast.verdict}`
    );
  });
}

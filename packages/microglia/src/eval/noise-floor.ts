/**
 * R312: the run-to-run noise floor of a benchmark lane, measured with repeated identical draws.
 *
 * R309 and R310 served both memory arms one committed store and still read `selection` 0.00pp then
 * -5.00pp and `net` +12.50pp then -10.00pp. The memory-free reference arm alone moved 0.750 -> 0.875
 * between those dispatches — nine of forty task outcomes flipped with the same tasks, the same seed,
 * the same model and no treatment at all. That is the lane's sampling noise, and until it is measured
 * a delta of five points cannot be told from a redraw.
 *
 * This module reduces `R >= 2` draws of one configuration to the quantities a reader needs:
 *
 *  - every pairwise flip count and delta (the unit is the task: a task whose outcome differs between
 *    two identical runs is one flip);
 *  - the mean and worst pairwise flip rate and absolute delta — the noise floor of a single grid;
 *  - the split between unanimous and unstable tasks;
 *  - the majority-of-replicates pass rate when R is odd, which is the estimator multi-trial voting
 *    would buy, priced against the single-draw rates beside it.
 *
 * It refuses to fold draws of different configurations together. Two task sets that differ, two
 * models, or two sampling blocks (temperature/seed) are not repeated draws of one experiment, and a
 * "noise floor" over them would be a treatment effect mislabelled as noise.
 */
import { detectableDelta } from './detectable.js';
import { compareArms, type ArmTask } from './l4.js';
import type { Tau2Sampling } from './tau2-instrument.js';

export type NoiseReplicate = {
  /** Human label carried into every pair, e.g. `replicate-1`. */
  readonly label: string;
  /** Where the draw's artefact lives, when read from disk. */
  readonly source?: string;
  /** Model id the draw reports, when present. */
  readonly model?: string;
  /** Sampling configuration the draw reports; absent on a pre-R312 artefact. */
  readonly sampling?: Tau2Sampling;
  /** Per-task outcomes, one row per scored task. */
  readonly tasks: readonly ArmTask[];
};

export type NoisePair = {
  readonly first: string;
  readonly second: string;
  readonly paired: number;
  /** Tasks whose outcome differs between the two draws: `lost + gained`. */
  readonly flips: number;
  readonly flipRate: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly lost: number;
  readonly gained: number;
  /** 80%-power minimum detectable difference at this pair's discordance, in points. */
  readonly detectablePp: number;
};

export type NoiseFloorReading = {
  readonly replicates: number;
  readonly tasks: number;
  readonly pairs: readonly NoisePair[];
  readonly meanFlips: number;
  readonly maxFlips: number;
  readonly meanFlipRate: number;
  readonly maxFlipRate: number;
  readonly meanAbsDeltaPp: number;
  readonly maxAbsDeltaPp: number;
  /** Tasks where every draw passed, every draw failed, or the draws disagreed. */
  readonly unanimousPass: number;
  readonly unanimousFail: number;
  readonly splitTasks: number;
  /** Share of tasks passing in a strict majority of draws; null when R is even (ties are undefined). */
  readonly majorityPassRate: number | null;
  /** The common sampling block, or null when every draw predates the field. */
  readonly sampling: Tau2Sampling | null;
  /** The common model id, or null when no draw reported one. */
  readonly model: string | null;
};

export type NoiseFloorOptions = {
  /** Bootstrap seed for each pair's interval; fixed so a record recomputes to itself. */
  readonly seed?: number;
  readonly resamples?: number;
};

function samplingKey(sampling: Tau2Sampling | undefined): string {
  return sampling === undefined
    ? 'none'
    : `${sampling.temperature === null ? 'default' : String(sampling.temperature)}|${String(sampling.seed)}`;
}

function refuse(message: string): never {
  throw new Error(message);
}

function taskKey(tasks: readonly ArmTask[], label: string): string {
  if (tasks.length === 0) {
    refuse(`replicate '${label}' scored no tasks: a noise floor over an empty grid has no denominator`);
  }
  const seen = new Set<string>();
  for (const task of tasks) {
    if (seen.has(task.id)) refuse(`replicate '${label}' carries task '${task.id}' twice`);
    seen.add(task.id);
  }
  return [...seen].sort().join(',');
}

/**
 * Reduce repeated identical draws to the lane's run-to-run noise floor.
 */
export function noiseFloorOf(
  replicates: readonly NoiseReplicate[],
  options: NoiseFloorOptions = {},
): NoiseFloorReading {
  if (replicates.length < 2) {
    refuse(`a noise floor needs at least two replicates, read ${String(replicates.length)}`);
  }
  const first = replicates[0] as NoiseReplicate;
  const referenceIds = taskKey(first.tasks, first.label);
  for (const replicate of replicates) {
    const ids = taskKey(replicate.tasks, replicate.label);
    if (ids !== referenceIds) {
      refuse(
        `replicate '${replicate.label}' did not score the same tasks as '${first.label}': a flip rate over ` +
          'two different splits is a task-set difference, not noise',
      );
    }
  }
  const labels = replicates.map((replicate) => replicate.label);
  if (new Set(labels).size !== labels.length) {
    refuse(`replicate labels must be distinct, read ${labels.join(', ')}`);
  }
  const models = new Set(replicates.map((replicate) => replicate.model ?? ''));
  if (models.size > 1) {
    refuse(`replicates ran different models (${[...models].map((m) => m || 'unstated').join(', ')}): not one configuration`);
  }
  const samplings = new Set(replicates.map((replicate) => samplingKey(replicate.sampling)));
  if (samplings.size > 1) {
    refuse('replicates ran different sampling configurations (temperature/seed): not repeated draws of one experiment');
  }

  const seed = options.seed ?? 7;
  const resamples = options.resamples ?? 10_000;
  const pairs: NoisePair[] = [];
  for (let i = 0; i < replicates.length; i += 1) {
    for (let j = i + 1; j < replicates.length; j += 1) {
      const a = replicates[i] as NoiseReplicate;
      const b = replicates[j] as NoiseReplicate;
      const comparison = compareArms(a.tasks, b.tasks, seed, resamples);
      const flips = comparison.lost + comparison.gained;
      const n = comparison.paired;
      const flipRate = flips / n;
      pairs.push({
        first: a.label,
        second: b.label,
        paired: n,
        flips,
        flipRate,
        deltaPp: comparison.deltaPp,
        ciLowPp: comparison.ciLowPp,
        ciHighPp: comparison.ciHighPp,
        p: comparison.p,
        lost: comparison.lost,
        gained: comparison.gained,
        detectablePp: detectableDelta(n, flips / n) * 100,
      });
    }
  }

  const mean = (values: readonly number[]): number =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const flipsOf = pairs.map((pair) => pair.flips);
  const ratesOf = pairs.map((pair) => pair.flipRate);
  const absDeltas = pairs.map((pair) => Math.abs(pair.deltaPp));

  const byTask = new Map<string, boolean[]>();
  for (const replicate of replicates) {
    for (const task of replicate.tasks) {
      const outcomes = byTask.get(task.id) ?? [];
      outcomes.push(task.passedAll);
      byTask.set(task.id, outcomes);
    }
  }
  let unanimousPass = 0;
  let unanimousFail = 0;
  let splitTasks = 0;
  let majorityPasses = 0;
  const required = Math.floor(replicates.length / 2) + 1;
  for (const outcomes of byTask.values()) {
    const passes = outcomes.filter((passed) => passed).length;
    if (passes === outcomes.length) unanimousPass += 1;
    else if (passes === 0) unanimousFail += 1;
    else splitTasks += 1;
    if (passes >= required) majorityPasses += 1;
  }
  const tasks = byTask.size;

  return {
    replicates: replicates.length,
    tasks,
    pairs,
    meanFlips: mean(flipsOf),
    maxFlips: Math.max(...flipsOf),
    meanFlipRate: mean(ratesOf),
    maxFlipRate: Math.max(...ratesOf),
    meanAbsDeltaPp: mean(absDeltas),
    maxAbsDeltaPp: Math.max(...absDeltas),
    unanimousPass,
    unanimousFail,
    splitTasks,
    majorityPassRate: replicates.length % 2 === 1 ? majorityPasses / tasks : null,
    sampling: first.sampling ?? null,
    model: first.model === undefined || first.model === '' ? null : first.model,
  };
}

/** One line per pair, so a dispatch log names the noise before the artefact is opened. */
export function noiseFloorLines(reading: NoiseFloorReading): readonly string[] {
  return reading.pairs.map(
    (pair) =>
      `[noise-floor] ${pair.first} vs ${pair.second}: flips=${String(pair.flips)}/${String(pair.paired)} ` +
      `(${(pair.flipRate * 100).toFixed(2)}%) delta=${pair.deltaPp.toFixed(2)}pp ` +
      `p=${pair.p.toFixed(4)} mde=${Number.isFinite(pair.detectablePp) ? pair.detectablePp.toFixed(2) : 'inf'}pp`,
  );
}

/** The summary sentence a step summary and a report quote. */
export function noiseFloorSentence(reading: NoiseFloorReading): string {
  const temperature =
    reading.sampling === null
      ? 'provider-default'
      : reading.sampling.temperature === null
        ? 'provider-default'
        : String(reading.sampling.temperature);
  const majority =
    reading.majorityPassRate === null
      ? 'majority n/a (even replicates)'
      : `majority pass ${(reading.majorityPassRate * 100).toFixed(2)}%`;
  return (
    `[noise-floor] ${String(reading.replicates)} draws x ${String(reading.tasks)} task(s) at ` +
    `temperature=${temperature}: mean flips ${reading.meanFlips.toFixed(2)}, max ${String(reading.maxFlips)}, ` +
    `mean |delta| ${reading.meanAbsDeltaPp.toFixed(2)}pp, max |delta| ${reading.maxAbsDeltaPp.toFixed(2)}pp; ` +
    `unanimous pass/fail/split ${String(reading.unanimousPass)}/${String(reading.unanimousFail)}/` +
    `${String(reading.splitTasks)}; ${majority}`
  );
}

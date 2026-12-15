/**
 * Cross-replication variance of the WikiTrace Gain/Regression projection (zero-call).
 *
 * R326 projected Gain and Regression from a single treatment/control pair per backbone. Its own
 * limitations field records the gap: one t=0 run per cell, no repeated-seed variance. This module
 * closes that gap without calling a model. It reads the archived tau2-bench arms, where the same
 * 40 tasks were run under `reference` (control) and `memory` (treatment) across seven independent
 * replicates, and projects Gain/Regression on every replicate, then summarises the spread.
 *
 * Three things make the summary honest:
 *
 *  - Each replicate is one observation of the rate, not one game. A 40-task arm is not seven
 *    observations; treating its games as independent would inflate the sample and shrink the
 *    interval. The unit here is the replicate.
 *  - The interval on the mean uses the sample standard deviation (n-1) and a Student-t critical
 *    value for df=n-1, not the normal z. With three or four replicates the z interval would be far
 *    too narrow and would report a precision the seven runs do not contain.
 *  - Replicates are grouped by their store configuration (r312 vs r314). A pooled mean hides a
 *    33.89 pp Gain gap between the two configurations and one replicate with a negative net; both
 *    are reported rather than averaged away.
 *
 * Nothing here calls a model. The stored record is rebuilt byte-for-byte from its sources by
 * `check`, so a projected interval cannot silently drift from the archived arms it claims to read.
 */
import { wilsonInterval } from './reproduction.js';

export const CROSS_REP_VARIANCE_SCHEMA = 'microglia.cross-rep-variance/1';
export const CROSS_REP_VARIANCE_METRIC = 'gain-regression@cross-rep@success@1';

/** Two-sided 95% Student-t critical values by degrees of freedom; beyond 30 use the normal value. */
const T95: Readonly<Record<number, number>> = {
  1: 12.706,
  2: 4.303,
  3: 3.182,
  4: 2.776,
  5: 2.571,
  6: 2.447,
  7: 2.365,
  8: 2.306,
  9: 2.262,
  10: 2.228,
  11: 2.201,
  12: 2.179,
  13: 2.16,
  14: 2.145,
  15: 2.131,
  16: 2.12,
  17: 2.11,
  18: 2.101,
  19: 2.093,
  20: 2.086,
  21: 2.08,
  22: 2.074,
  23: 2.069,
  24: 2.064,
  25: 2.06,
  26: 2.056,
  27: 2.052,
  28: 2.048,
  29: 2.045,
  30: 2.042,
};
const Z95 = 1.959963984540054;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function tCritical(df: number): number {
  return T95[df] ?? Z95;
}

export type RepSource = {
  readonly path: string;
  readonly sha256: string;
};

export type RepInput = {
  /** Replicate id, e.g. `r312-rep1`. */
  readonly id: string;
  /** Store configuration this replicate belongs to, e.g. `r312`. */
  readonly group: string;
  /** Control-arm win per game, index-aligned to `treatment`. */
  readonly control: readonly boolean[];
  /** Treatment-arm win per game, index-aligned to `control`. */
  readonly treatment: readonly boolean[];
};

export type CrossRepVarianceInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly RepSource[];
  readonly controlArm: string;
  readonly treatmentArm: string;
  readonly reps: readonly RepInput[];
};

export type FlipCounts = {
  readonly gain: number;
  readonly regression: number;
  readonly bothWin: number;
  readonly bothLose: number;
  readonly gainEligible: number;
  readonly regressionEligible: number;
};

export type CrossRepRate = {
  readonly count: number;
  readonly eligible: number;
  readonly ratePct: number;
  readonly ciLowPct: number;
  readonly ciHighPct: number;
};

export type RepReading = {
  readonly id: string;
  readonly group: string;
  readonly games: number;
  readonly flips: FlipCounts;
  readonly gain: CrossRepRate;
  readonly regression: CrossRepRate;
  readonly netDeltaPp: number;
};

/** A summary over replicates (not over games): mean, sample SD, SE and a Student-t interval. */
export type Summary = {
  readonly n: number;
  readonly meanPct: number;
  readonly sdPct: number;
  readonly sePct: number;
  readonly tCritical: number;
  readonly ciLowPct: number;
  readonly ciHighPct: number;
  readonly minPct: number;
  readonly maxPct: number;
};

export type SummaryTriple = {
  readonly gain: Summary;
  readonly regression: Summary;
  readonly net: Summary;
};

export type GroupReading = SummaryTriple & {
  readonly group: string;
  readonly reps: number;
};

export type SignFlips = {
  readonly netNegative: number;
  readonly gainZero: number;
  readonly regressionZero: number;
};

export type CrossRepVarianceRecord = {
  readonly schema: typeof CROSS_REP_VARIANCE_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly RepSource[];
  readonly metric: typeof CROSS_REP_VARIANCE_METRIC;
  readonly controlArm: string;
  readonly treatmentArm: string;
  readonly reps: readonly RepReading[];
  readonly overall: { readonly gain: Summary; readonly regression: Summary; readonly net: Summary };
  readonly byGroup: readonly GroupReading[];
  readonly signFlips: SignFlips;
  readonly census: {
    readonly reps: number;
    readonly groups: number;
    readonly games: number;
    readonly gains: number;
    readonly regressions: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validSources(raw: unknown): RepSource[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('sources must be a non-empty list');
  const seen = new Set<string>();
  return raw.map((entry) => {
    if (entry === null || typeof entry !== 'object') throw new RangeError('a source is not an object');
    const record = entry as Record<string, unknown>;
    const pathName = nonEmpty(record.path, 'source path');
    const sha256 = nonEmpty(record.sha256, 'source sha256');
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new RangeError('source sha256 must be 64 lower-case hex characters');
    if (seen.has(pathName)) throw new RangeError(`duplicate source path ${pathName}`);
    seen.add(pathName);
    return { path: pathName, sha256 };
  });
}

function checkRep(raw: unknown): RepInput {
  if (raw === null || typeof raw !== 'object') throw new RangeError('a rep is not an object');
  const record = raw as Record<string, unknown>;
  const id = nonEmpty(record.id, 'rep id');
  const group = nonEmpty(record.group, 'rep group');
  if (!Array.isArray(record.control)) throw new RangeError(`${id}: control must be a list`);
  if (!Array.isArray(record.treatment)) throw new RangeError(`${id}: treatment must be a list`);
  const control = record.control;
  const treatment = record.treatment;
  if (control.length === 0) throw new RangeError(`${id}: a rep must carry at least one game`);
  if (control.length !== treatment.length) throw new RangeError(`${id}: control and treatment must carry the same number of games`);
  for (let i = 0; i < control.length; i += 1) {
    if (typeof control[i] !== 'boolean') throw new RangeError(`${id}: control win at index ${String(i)} is not a boolean`);
    if (typeof treatment[i] !== 'boolean') throw new RangeError(`${id}: treatment win at index ${String(i)} is not a boolean`);
  }
  return {
    id,
    group,
    control: control as boolean[],
    treatment: treatment as boolean[],
  };
}

function validReps(raw: unknown): RepInput[] {
  if (!Array.isArray(raw)) throw new RangeError('reps must be a list');
  if (raw.length === 0) throw new RangeError('reps must be a non-empty list');
  if (raw.length < 2) throw new RangeError('the projection needs at least two reps to estimate variance');
  const reps = raw.map(checkRep);
  const ids = new Set<string>();
  for (const rep of reps) {
    if (ids.has(rep.id)) throw new RangeError(`duplicate rep id ${rep.id}`);
    ids.add(rep.id);
  }
  const games = reps[0]!.control.length;
  for (const rep of reps) {
    if (rep.control.length !== games) throw new RangeError(`${rep.id}: game count differs across reps`);
  }
  const perGroup = new Map<string, number>();
  for (const rep of reps) perGroup.set(rep.group, (perGroup.get(rep.group) ?? 0) + 1);
  for (const [group, count] of perGroup) {
    if (count < 2) throw new RangeError(`${group}: a group needs at least two reps to estimate variance`);
  }
  return reps;
}

function readRep(rep: RepInput): RepReading {
  let gain = 0;
  let regression = 0;
  let bothWin = 0;
  let bothLose = 0;
  for (let i = 0; i < rep.control.length; i += 1) {
    const control = rep.control[i]!;
    const treatment = rep.treatment[i]!;
    if (!control && treatment) gain += 1;
    else if (control && !treatment) regression += 1;
    else if (control && treatment) bothWin += 1;
    else bothLose += 1;
  }
  const gainEligible = gain + bothLose;
  const regressionEligible = regression + bothWin;
  const gainInterval = wilsonInterval({ accuracy: gain / gainEligible, n: gainEligible });
  const regressionInterval = wilsonInterval({ accuracy: regression / regressionEligible, n: regressionEligible });
  return {
    id: rep.id,
    group: rep.group,
    games: rep.control.length,
    flips: {
      gain,
      regression,
      bothWin,
      bothLose,
      gainEligible,
      regressionEligible,
    },
    gain: {
      count: gain,
      eligible: gainEligible,
      ratePct: round4((gain / gainEligible) * 100),
      ciLowPct: round4(gainInterval.low * 100),
      ciHighPct: round4(gainInterval.high * 100),
    },
    regression: {
      count: regression,
      eligible: regressionEligible,
      ratePct: round4((regression / regressionEligible) * 100),
      ciLowPct: round4(regressionInterval.low * 100),
      ciHighPct: round4(regressionInterval.high * 100),
    },
    netDeltaPp: round4(((gain - regression) / rep.control.length) * 100),
  };
}

function summarize(values: readonly number[]): Summary {
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1);
  const sd = Math.sqrt(variance);
  const se = sd / Math.sqrt(n);
  const t = tCritical(n - 1);
  return {
    n,
    meanPct: round4(mean),
    sdPct: round4(sd),
    sePct: round4(se),
    tCritical: t,
    ciLowPct: round4(mean - t * se),
    ciHighPct: round4(mean + t * se),
    minPct: round4(Math.min(...values)),
    maxPct: round4(Math.max(...values)),
  };
}

function summarizeReadings(readings: readonly RepReading[]): {
  gain: Summary;
  regression: Summary;
  net: Summary;
} {
  return {
    gain: summarize(readings.map((r) => r.gain.ratePct)),
    regression: summarize(readings.map((r) => r.regression.ratePct)),
    net: summarize(readings.map((r) => r.netDeltaPp)),
  };
}

export function buildCrossRepVariance(input: CrossRepVarianceInput): CrossRepVarianceRecord {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const sources = validSources(input.sources);
  const controlArm = nonEmpty(input.controlArm, 'controlArm');
  const treatmentArm = nonEmpty(input.treatmentArm, 'treatmentArm');
  const reps = validReps(input.reps);
  const readings = reps.map(readRep);
  const groups = [...new Set(readings.map((r) => r.group))];
  const byGroup = groups.map((group) => {
    const subset = readings.filter((r) => r.group === group);
    return { group, reps: subset.length, ...summarizeReadings(subset) };
  });
  const signFlips: SignFlips = {
    netNegative: readings.filter((r) => r.netDeltaPp < 0).length,
    gainZero: readings.filter((r) => r.gain.count === 0).length,
    regressionZero: readings.filter((r) => r.regression.count === 0).length,
  };
  return {
    schema: CROSS_REP_VARIANCE_SCHEMA,
    id,
    command,
    sources,
    metric: CROSS_REP_VARIANCE_METRIC,
    controlArm,
    treatmentArm,
    reps: readings,
    overall: summarizeReadings(readings),
    byGroup,
    signFlips,
    census: {
      reps: readings.length,
      groups: groups.length,
      games: readings.reduce((sum, r) => sum + r.games, 0),
      gains: readings.reduce((sum, r) => sum + r.flips.gain, 0),
      regressions: readings.reduce((sum, r) => sum + r.flips.regression, 0),
    },
    notes: [
      'Each replicate is one observation of the rate; its games are not treated as independent samples.',
      'The interval on the mean uses the sample standard deviation (n-1) and a Student-t critical value for df=n-1.',
      'Gain is over control-fail games and Regression is over control-win games, matching the R326 WikiTrace definition.',
      'Replicates are grouped by store configuration so a configuration-dependent Gain gap is not averaged away.',
    ],
    limitations: [
      'The seven replicates share one task set and one backbone (deepseek-flash); no second backbone and no second team rerun.',
      'Replicates are archived runs at temperature zero, which is not bit-deterministic; the spread is measured, not simulated.',
      'No model calls, no judge variance (execution scoring), and no board rank are claimed.',
    ],
  };
}

/** Rebuild from the same sources and refuse a stored projection that no longer follows them. */
export function checkCrossRepVariance(record: CrossRepVarianceRecord, input: CrossRepVarianceInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== CROSS_REP_VARIANCE_SCHEMA) {
    throw new RangeError(`record is not a ${CROSS_REP_VARIANCE_SCHEMA} record`);
  }
  const fresh = buildCrossRepVariance(input);
  if (JSON.stringify(fresh) !== JSON.stringify(record)) {
    throw new RangeError(`${input.id}: the projection does not recompute from its sources`);
  }
}

/** One census line, one line per replicate, and one summary line per group and overall. */
export function crossRepVarianceLines(record: CrossRepVarianceRecord): readonly string[] {
  const census = record.census;
  const header =
    `[cross-rep] ${record.id} reps=${String(census.reps)} groups=${String(census.groups)} ` +
    `games=${String(census.games)} gains=${String(census.gains)} regressions=${String(census.regressions)}`;
  const repLines = record.reps.map((r) => {
    return (
      `[cross-rep] ${r.id} (${r.group}) Gain=${r.gain.ratePct.toFixed(2)}% ` +
      `(${String(r.gain.count)}/${String(r.gain.eligible)}) ` +
      `Regression=${r.regression.ratePct.toFixed(2)}% ` +
      `(${String(r.regression.count)}/${String(r.regression.eligible)}) ` +
      `net=${r.netDeltaPp.toFixed(2)}pp`
    );
  });
  const summaryLine = (label: string, s: SummaryTriple): string =>
    `[cross-rep] ${label} Gain=${s.gain.meanPct.toFixed(2)}±${s.gain.sePct.toFixed(2)}pp ` +
    `t95[${s.gain.ciLowPct.toFixed(2)},${s.gain.ciHighPct.toFixed(2)}] ` +
    `Regression=${s.regression.meanPct.toFixed(2)}±${s.regression.sePct.toFixed(2)}pp ` +
    `Net=${s.net.meanPct.toFixed(2)}±${s.net.sePct.toFixed(2)}pp ` +
    `t95[${s.net.ciLowPct.toFixed(2)},${s.net.ciHighPct.toFixed(2)}]`;
  const groupLines = record.byGroup.map((g) => summaryLine(`group=${g.group} n=${String(g.reps)}`, g));
  return [header, ...repLines, ...groupLines, summaryLine('overall', record.overall)];
}

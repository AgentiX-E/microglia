/**
 * R481 — is the planned read-gate run powered to see the effect it is meant to measure?
 *
 * R479 showed a three-line admission rule turning a teaching fixture's harm to zero, and R480
 * replayed it over the six committed τ² retail folds: pooled −3.44 pp (26 repairs, 36 breaks over
 * 291 pairs), in-sample +4.12 pp, leave-one-fold-out +1.03 pp. The registered next step was a paid
 * retail 114×4 three-arm dispatch, ¥36–72. Before buying it this module prices the evidence that
 * already exists and the run that would follow it, with exact arithmetic and no model calls.
 *
 * Three questions, each answered from the committed bytes:
 *
 *  1. **Is there harm to begin with?** The pooled −3.44 pp is 26 repairs against 36 breaks. An
 *     exact two-sided McNemar test on those 62 discordant pairs, with a Wilson interval mapped
 *     back to percentage points, says whether the sign is distinguishable from a fair coin.
 *  2. **Is the in-sample gain a mechanism or a selection?** Under the null that every discordant
 *     pair is a fair coin, the whole replay — decide each row from its own outcome, or from the
 *     other folds' outcome for the same item id — is re-run `replications` times with a seeded
 *     generator. The share of null replays that reach the observed gain is the selection-adjusted
 *     p-value, and it is the number a reader should compare `insample` against.
 *  3. **Can the planned run see the effect?** For paired binary outcomes with discordance rate q,
 *     detecting a net shift Δ at two-sided 5% needs pairs ≈ q·(1.96 + 0.8416)²/Δ². The planned
 *     run's 456 pairs per arm (114 tasks × 4 trials) has a stated power at 1, 2, 3 and 5 pp, an
 *     MDE at 80% power, and the pair count and cash a decisive version would cost.
 *
 * The answer is a record, not a recommendation by tone: `verdict.dispatchRecommended` is true only
 * when the planned run is adequately powered for the effect the committed folds actually estimate
 * and the out-of-fold gain is not inside the null calibration.
 */
import type { ReplayConfig, ReplayFold } from './read-gate-replay.js';

export const READ_GATE_POWER_SCHEMA = 'microglia.read-gate-power/1';
export const READ_GATE_POWER_METRIC = 'read-gate-power@mcnemar-exact@committed-fold/1';

export type ExactArm = {
  readonly kept: number;
  readonly broke: number;
  readonly discordant: number;
  readonly netPp: number;
  readonly mcnemarP: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
};

export type PlannedRun = {
  readonly tasks: number;
  readonly trialsPerTask: number;
  readonly arms: number;
  readonly pairsPerArm: number;
  readonly trajectories: number;
  readonly perTrajectoryUsd: number;
  readonly cnyPerUsd: number;
  readonly paidUsd: number;
  readonly paidCny: number;
};

export type PowerPoint = {
  readonly effectPp: number;
  readonly pairs: number;
  readonly power: number;
};

export type RequiredPairs = {
  readonly effectPp: number;
  readonly pairs: number;
};

export type NullSummary = {
  readonly replications: number;
  readonly seed: number;
  readonly observedPp: number;
  readonly meanPp: number;
  readonly sdPp: number;
  readonly p95Pp: number;
  readonly exceedShare: number;
};

export type ReadGatePowerVerdict = {
  readonly baselineHarmSignificant: boolean;
  readonly insampleSignificant: boolean;
  readonly lofoSignificant: boolean;
  readonly insampleWithinNull: boolean;
  readonly lofoWithinNull: boolean;
  readonly plannedRunAdequate: boolean;
  readonly dispatchRecommended: boolean;
};

export type ReadGatePowerInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly gate: ReplayConfig;
  readonly folds: readonly ReplayFold[];
  readonly simulation: { readonly replications: number; readonly seed: number };
  readonly planned: {
    readonly tasks: number;
    readonly trialsPerTask: number;
    readonly arms: number;
    readonly perTrajectoryUsd: number;
    readonly cnyPerUsd: number;
  };
  readonly effectsPp: readonly number[];
};

export type ReadGatePowerRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly gate: ReplayConfig;
  readonly corpus: {
    readonly folds: number;
    readonly rows: number;
    readonly items: number;
    readonly paired: number;
    readonly kept: number;
    readonly broke: number;
    readonly discordant: number;
    readonly discordantRate: number;
  };
  readonly arms: {
    readonly baseline: ExactArm;
    readonly insample: ExactArm;
    readonly lofo: ExactArm;
  };
  readonly nullCalibration: {
    readonly insample: NullSummary;
    readonly lofo: NullSummary;
  };
  readonly planned: PlannedRun;
  readonly power: {
    readonly mde80Pp: number;
    readonly atObservedEffectPp: number;
    readonly byEffect: readonly PowerPoint[];
    readonly requiredPairsByEffect: readonly RequiredPairs[];
    readonly requiredPairsForObserved: number | null;
    readonly requiredCnyForObserved: number | null;
  };
  readonly verdict: ReadGatePowerVerdict;
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const Z_ALPHA = 1.959963984540054;
const Z_POWER_80 = 0.8416212335729143;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Lanczos log-gamma for positive arguments, used to keep binomial tails finite at any n. */
export function logGamma(x: number): number {
  const coefficients = [
    0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
    12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7,
  ];
  let sum = coefficients[0] as number;
  for (let k = 1; k < coefficients.length; k += 1) sum += (coefficients[k] as number) / (x - 1 + k);
  const shifted = x - 1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(shifted) - shifted + Math.log(sum);
}

/** P(X <= atMost) for X ~ Binomial(trials, 0.5), summed in log space. */
export function binomialCdfAtMost(trials: number, atMost: number): number {
  if (trials === 0) return 1;
  const logN = logGamma(trials + 1) - trials * Math.LN2;
  let sum = 0;
  for (let i = 0; i <= atMost; i += 1) {
    sum += Math.exp(logN - logGamma(i + 1) - logGamma(trials - i + 1));
  }
  return sum;
}

/** Two-sided exact McNemar p-value on `kept` repairs against `broke` breaks. */
export function exactMcNemarP(kept: number, broke: number): number {
  const discordant = kept + broke;
  if (discordant === 0) return 1;
  return Math.min(1, 2 * binomialCdfAtMost(discordant, Math.min(kept, broke)));
}

/** Wilson 95% interval on a binomial share; n = 0 is the uninformative unit interval. */
export function wilsonInterval(successes: number, trials: number): { readonly low: number; readonly high: number } {
  if (trials === 0) return { low: 0, high: 1 };
  const share = successes / trials;
  const denominator = 1 + (Z_ALPHA * Z_ALPHA) / trials;
  const centre = (share + (Z_ALPHA * Z_ALPHA) / (2 * trials)) / denominator;
  const half =
    (Z_ALPHA * Math.sqrt((share * (1 - share)) / trials + (Z_ALPHA * Z_ALPHA) / (4 * trials * trials))) /
    denominator;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** Percentage-point interval for (kept - broke) / pairs, mapped from the Wilson interval on the split. */
export function netInterval(kept: number, broke: number, pairs: number): { readonly ciLowPp: number; readonly ciHighPp: number } {
  const discordant = kept + broke;
  if (discordant === 0) return { ciLowPp: 0, ciHighPp: 0 };
  const { low, high } = wilsonInterval(kept, discordant);
  const scale = (100 * discordant) / pairs;
  return { ciLowPp: round4((2 * low - 1) * scale), ciHighPp: round4((2 * high - 1) * scale) };
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, |error| < 1.5e-7). */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + (x < 0 ? -erf : erf));
}

/** Two-sided 5% power of a paired test on `pairs` comparisons when `effectPp` is the net shift. */
export function pairedPower(pairs: number, discordantRate: number, effectPp: number): number {
  const z = (Math.abs(effectPp) / 100) * Math.sqrt(pairs / discordantRate);
  return round4(normalCdf(z - 1.96) + normalCdf(-z - 1.96));
}

/** Pairs needed to reach 80% power at two-sided 5% for a net shift of `effectPp`. */
export function pairsForEightyPower(discordantRate: number, effectPp: number): number | null {
  if (effectPp === 0) return null;
  const shift = Math.abs(effectPp) / 100;
  return Math.ceil(discordantRate * ((1.96 + Z_POWER_80) / shift) ** 2);
}

/** Smallest net shift the paired test detects with 80% power at this pair count. */
export function minDetectableEffectPp(pairs: number, discordantRate: number): number {
  return round4(100 * (1.96 + Z_POWER_80) * Math.sqrt(discordantRate / pairs));
}

type GateRow = { readonly id: string; readonly episodes: number; readonly kept: number; readonly broke: number };
type EvidenceCounts = { readonly episodes: number; readonly kept: number; readonly broke: number };
type GateFold = { readonly id: string; readonly paired: number; readonly items: readonly GateRow[] };

function admitsEvidence(row: EvidenceCounts, gate: ReplayConfig): boolean {
  if (row.episodes < gate.minEpisodes) return false;
  const effect = (row.kept - row.broke) / row.episodes;
  const harm = row.broke / row.episodes;
  return effect > gate.minTreatmentEffect && harm <= gate.harmTolerance;
}

type ReplayedArms = {
  readonly insampleKept: number;
  readonly insampleBroke: number;
  readonly lofoKept: number;
  readonly lofoBroke: number;
};

/** The R480 rule applied twice: each row on its own counts, and each row on the other folds' counts. */
function replayArms(folds: readonly GateFold[], gate: ReplayConfig): ReplayedArms {
  let insampleKept = 0;
  let insampleBroke = 0;
  let lofoKept = 0;
  let lofoBroke = 0;
  for (const fold of folds) {
    for (const row of fold.items) {
      if (admitsEvidence(row, gate)) {
        insampleKept += row.kept;
        insampleBroke += row.broke;
      }
    }
  }
  for (let held = 0; held < folds.length; held += 1) {
    const heldFold = folds[held] as GateFold;
    const other = new Map<string, { episodes: number; kept: number; broke: number }>();
    for (let index = 0; index < folds.length; index += 1) {
      if (index === held) continue;
      for (const row of (folds[index] as GateFold).items) {
        const current = other.get(row.id) ?? { episodes: 0, kept: 0, broke: 0 };
        current.episodes += row.episodes;
        current.kept += row.kept;
        current.broke += row.broke;
        other.set(row.id, current);
      }
    }
    for (const row of heldFold.items) {
      const seen = other.get(row.id);
      if (seen !== undefined && admitsEvidence(seen, gate)) {
        lofoKept += row.kept;
        lofoBroke += row.broke;
      }
    }
  }
  return { insampleKept, insampleBroke, lofoKept, lofoBroke };
}

/** Deterministic 32-bit PRNG; exported so a sibling audit draws the same stream for the same seed. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarizeNull(
  samples: readonly number[],
  observedPp: number,
  seed: number,
): NullSummary {
  const sorted = [...samples].sort((left, right) => left - right);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const variance = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length;
  const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  const exceed = samples.filter((value) => value >= observedPp - 1e-9).length;
  return {
    replications: samples.length,
    seed,
    observedPp,
    meanPp: round4(mean),
    sdPp: round4(Math.sqrt(variance)),
    p95Pp: round4(sorted[p95Index] as number),
    exceedShare: round4(exceed / samples.length),
  };
}

function validateInput(input: ReadGatePowerInput): void {
  if (input.schema !== READ_GATE_POWER_SCHEMA) throw new RangeError(`schema must be ${READ_GATE_POWER_SCHEMA}`);
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (input.folds.length === 0) throw new RangeError('folds must not be empty');
  const seenFolds = new Set<string>();
  for (const fold of input.folds) {
    if (seenFolds.has(fold.id)) throw new RangeError(`duplicate fold id ${fold.id}`);
    seenFolds.add(fold.id);
    if (fold.paired <= 0) throw new RangeError(`fold ${fold.id} has no paired trials`);
    if (fold.items.length === 0) throw new RangeError(`fold ${fold.id} has no attributed rows`);
    const seenItems = new Set<string>();
    for (const item of fold.items) {
      if (seenItems.has(item.id)) throw new RangeError(`fold ${fold.id} repeats item ${item.id}`);
      seenItems.add(item.id);
      if (item.episodes <= 0) throw new RangeError(`item ${item.id} in ${fold.id} has no episodes`);
      if (item.kept < 0 || item.broke < 0) throw new RangeError(`item ${item.id} in ${fold.id} has a negative count`);
      if (item.kept + item.broke > item.episodes) {
        throw new RangeError(`item ${item.id} in ${fold.id} claims more outcomes than episodes`);
      }
    }
  }
  if (!Number.isInteger(input.gate.minEpisodes) || input.gate.minEpisodes < 1) {
    throw new RangeError('gate.minEpisodes must be a positive integer');
  }
  if (!Number.isInteger(input.simulation.replications) || input.simulation.replications < 2) {
    throw new RangeError('simulation.replications must be an integer of at least 2');
  }
  if (!Number.isInteger(input.simulation.seed) || input.simulation.seed < 0) {
    throw new RangeError('simulation.seed must be a non-negative integer');
  }
  const planned = input.planned;
  if (!Number.isInteger(planned.tasks) || planned.tasks < 1) throw new RangeError('planned.tasks must be a positive integer');
  if (!Number.isInteger(planned.trialsPerTask) || planned.trialsPerTask < 1) {
    throw new RangeError('planned.trialsPerTask must be a positive integer');
  }
  if (!Number.isInteger(planned.arms) || planned.arms < 2) throw new RangeError('planned.arms must be an integer of at least 2');
  if (planned.perTrajectoryUsd < 0) throw new RangeError('planned.perTrajectoryUsd must not be negative');
  if (planned.cnyPerUsd <= 0) throw new RangeError('planned.cnyPerUsd must be positive');
  if (input.effectsPp.length === 0) throw new RangeError('effectsPp must not be empty');
  for (const effect of input.effectsPp) {
    if (!(effect > 0)) throw new RangeError('effectsPp entries must be positive');
  }
}

function exactArmOf(kept: number, broke: number, pairs: number): ExactArm {
  const { ciLowPp, ciHighPp } = netInterval(kept, broke, pairs);
  return {
    kept,
    broke,
    discordant: kept + broke,
    netPp: round4((100 * (kept - broke)) / pairs),
    mcnemarP: round6(exactMcNemarP(kept, broke)),
    ciLowPp,
    ciHighPp,
  };
}

export function buildReadGatePower(input: ReadGatePowerInput): ReadGatePowerRecord {
  validateInput(input);
  const paired = input.folds.reduce((sum, fold) => sum + fold.paired, 0);
  const rows = input.folds.reduce((sum, fold) => sum + fold.items.length, 0);
  const itemIds = new Set<string>();
  let kept = 0;
  let broke = 0;
  for (const fold of input.folds) {
    for (const item of fold.items) {
      itemIds.add(item.id);
      kept += item.kept;
      broke += item.broke;
    }
  }
  const discordant = kept + broke;
  const discordantRate = discordant / paired;

  const observed = replayArms(input.folds, input.gate);
  const baseline = exactArmOf(kept, broke, paired);
  const insample = exactArmOf(observed.insampleKept, observed.insampleBroke, paired);
  const lofo = exactArmOf(observed.lofoKept, observed.lofoBroke, paired);

  const rng = mulberry32(input.simulation.seed);
  const nullInsample: number[] = [];
  const nullLofo: number[] = [];
  for (let replication = 0; replication < input.simulation.replications; replication += 1) {
    const simulated: GateFold[] = input.folds.map((fold) => ({
      id: fold.id,
      paired: fold.paired,
      items: fold.items.map((item) => {
        const trials = item.kept + item.broke;
        let drawn = 0;
        for (let trial = 0; trial < trials; trial += 1) {
          if (rng() < 0.5) drawn += 1;
        }
        return { id: item.id, episodes: item.episodes, kept: drawn, broke: trials - drawn };
      }),
    }));
    const replay = replayArms(simulated, input.gate);
    nullInsample.push((100 * (replay.insampleKept - replay.insampleBroke)) / paired);
    nullLofo.push((100 * (replay.lofoKept - replay.lofoBroke)) / paired);
  }
  const nullCalibration = {
    insample: summarizeNull(nullInsample, insample.netPp, input.simulation.seed),
    lofo: summarizeNull(nullLofo, lofo.netPp, input.simulation.seed),
  };

  const planned = input.planned;
  const pairsPerArm = planned.tasks * planned.trialsPerTask;
  const trajectories = pairsPerArm * planned.arms;
  const paidUsd = round4(trajectories * planned.perTrajectoryUsd);
  const paidCny = round4(paidUsd * planned.cnyPerUsd);
  const plannedRun: PlannedRun = {
    tasks: planned.tasks,
    trialsPerTask: planned.trialsPerTask,
    arms: planned.arms,
    pairsPerArm,
    trajectories,
    perTrajectoryUsd: planned.perTrajectoryUsd,
    cnyPerUsd: planned.cnyPerUsd,
    paidUsd,
    paidCny,
  };
  const costPerPairCny = 2 * planned.perTrajectoryUsd * planned.cnyPerUsd;
  const observedEffect = Math.abs(lofo.netPp);
  const requiredForObserved = pairsForEightyPower(discordantRate, observedEffect);
  const power = {
    mde80Pp: minDetectableEffectPp(pairsPerArm, discordantRate),
    atObservedEffectPp: pairedPower(pairsPerArm, discordantRate, observedEffect),
    byEffect: input.effectsPp.map((effectPp) => ({
      effectPp,
      pairs: pairsPerArm,
      power: pairedPower(pairsPerArm, discordantRate, effectPp),
    })),
    requiredPairsByEffect: input.effectsPp.map((effectPp) => ({
      effectPp,
      pairs: pairsForEightyPower(discordantRate, effectPp) as number,
    })),
    requiredPairsForObserved: requiredForObserved,
    requiredCnyForObserved:
      requiredForObserved === null ? null : round4(requiredForObserved * costPerPairCny),
  };

  const baselineHarmSignificant = baseline.mcnemarP < 0.05;
  const insampleSignificant = insample.mcnemarP < 0.05;
  const lofoSignificant = lofo.mcnemarP < 0.05;
  const insampleWithinNull = nullCalibration.insample.exceedShare >= 0.05;
  const lofoWithinNull = nullCalibration.lofo.exceedShare >= 0.05;
  const plannedRunAdequate = power.atObservedEffectPp >= 0.8;
  const dispatchRecommended = plannedRunAdequate && !lofoWithinNull;

  return {
    schema: READ_GATE_POWER_SCHEMA,
    metric: input.metric ?? READ_GATE_POWER_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    gate: input.gate,
    corpus: {
      folds: input.folds.length,
      rows,
      items: itemIds.size,
      paired,
      kept,
      broke,
      discordant,
      discordantRate: round4(discordantRate),
    },
    arms: { baseline, insample, lofo },
    nullCalibration,
    planned: plannedRun,
    power,
    verdict: {
      baselineHarmSignificant,
      insampleSignificant,
      lofoSignificant,
      insampleWithinNull,
      lofoWithinNull,
      plannedRunAdequate,
      dispatchRecommended,
    },
    dimensions: [
      {
        name: 'exact tests and power on the six committed folds',
        status: 'comparable',
        reason: 'All arms read the same 291 paired episodes and 62 discordant outcomes from the same fixture bytes.',
      },
      {
        name: 'a paid retail 114x4 three-arm run',
        status: 'not-comparable',
        reason: 'Nothing here ran the live lane; the power figures are projections at its design pair count.',
      },
      {
        name: 'published pass^4 leaderboard rows',
        status: 'not-comparable',
        reason: 'The folds are a within-corpus replay, not a new evaluation on the published task set.',
      },
    ],
    notes: [
      'A net effect is (kept - broke) / pairs; an inert pair contributes 0, so pairs is the denominator throughout.',
      'The exact McNemar p-value is two-sided on the discordant pairs only; the interval maps a Wilson 95% interval on the kept share back to percentage points.',
      'The null calibration redraws each item\'s discordant outcomes as a fair coin, then re-runs both replays, so item sparsity is preserved.',
      'Power uses the normal approximation on paired binary outcomes: z = |effect| * sqrt(pairs / discordanceRate).',
      'requiredPairsForObserved is the pair count at 80% power for the effect the lofo arm actually estimates, priced at two trajectories per pair.',
    ],
    limitations: [
      'The six folds are one model, one task suite and 291 pairs; the null calibration is conditional on their discordance and item sparsity.',
      'The power figures assume the discordance rate of the committed folds carries over to the live lane.',
      'No model call, embedding or network request is made; this record prices a run rather than performing one.',
      'A non-significant test does not prove zero effect; it bounds what a run of this size could have shown.',
    ],
  };
}

export function checkReadGatePower(record: ReadGatePowerRecord, input: ReadGatePowerInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildReadGatePower(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function readGatePowerLines(record: ReadGatePowerRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const arm = (label: string, value: ExactArm): string =>
    `${label}: ${value.netPp} pp (kept ${value.kept}, broke ${value.broke}, p ${value.mcnemarP}, 95% ci ${value.ciLowPp}..${value.ciHighPp})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.folds} folds, ${record.corpus.rows} rows, ${record.corpus.items} items, ${record.corpus.paired} pairs, ${record.corpus.discordant} discordant`,
    arm('baseline', record.arms.baseline),
    arm('insample', record.arms.insample),
    arm('lofo', record.arms.lofo),
    `null insample: mean ${record.nullCalibration.insample.meanPp} pp, sd ${record.nullCalibration.insample.sdPp}, p95 ${record.nullCalibration.insample.p95Pp}, exceed ${record.nullCalibration.insample.exceedShare}`,
    `null lofo: mean ${record.nullCalibration.lofo.meanPp} pp, sd ${record.nullCalibration.lofo.sdPp}, p95 ${record.nullCalibration.lofo.p95Pp}, exceed ${record.nullCalibration.lofo.exceedShare}`,
    `planned: ${record.planned.tasks} tasks x ${record.planned.trialsPerTask} trials x ${record.planned.arms} arms = ${record.planned.trajectories} trajectories, $${record.planned.paidUsd} / CNY ${record.planned.paidCny}`,
    `power at ${record.planned.pairsPerArm} pairs: ${record.power.byEffect.map((row) => `${row.effectPp}pp ${row.power}`).join(', ')}, mde80 ${record.power.mde80Pp} pp`,
    `required pairs at observed lofo effect: ${record.power.requiredPairsForObserved === null ? 'undefined' : record.power.requiredPairsForObserved} (CNY ${record.power.requiredCnyForObserved === null ? 'undefined' : record.power.requiredCnyForObserved})`,
    `baseline harm significant: ${flag(record.verdict.baselineHarmSignificant)}`,
    `insample within null: ${flag(record.verdict.insampleWithinNull)}`,
    `lofo within null: ${flag(record.verdict.lofoWithinNull)}`,
    `planned run adequate: ${flag(record.verdict.plannedRunAdequate)}`,
    `dispatch recommended: ${record.verdict.dispatchRecommended ? 'true' : 'FALSE'}`,
  ];
}

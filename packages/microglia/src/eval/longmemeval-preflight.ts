/**
 * R485 — LongMemEval preflight: six committed arms, the search that picked a winner, and the price of
 * one pre-registered contrast.
 *
 * R484 withdrew the retail dispatch because the lane pairs tasks, not trials, and named LongMemEval
 * as the lane whose sample (500 tasks, 27 discordant pairs) can resolve a three-point memory effect.
 * This module reads that lane before any money is spent on it, and the reading splits into three
 * questions that the single sentence "R391 -> R395, +3.0 pp, p = 0.0059" answers only jointly.
 *
 *  1. **Which arm was picked, and out of how many?** The six committed LongMemEval-S records
 *     (R391 window default, R394 hybrid prefilter, R395 polarity read, R397 tail-framed polarity,
 *     R407 hybrid + polarity, R410 polarity + validity) are six arms on the same 500 tasks, so they
 *     hold 15 pairwise contrasts. Every pair is recomputed from the per-task correctness the records
 *     carry; the six pairs the cortex-gain record names are required to reproduce, gains, losses,
 *     delta and exact McNemar p, or the build refuses.
 *  2. **Does the winner survive the search that found it?** A two-sided exact McNemar p of 0.0059
 *     selected as the smallest of 15 correlated contrasts is a maximum, not a p-value. The null is
 *     the exchangeable one — inside each task the six arm labels are shuffled, which keeps the
 *     task's difficulty and how many arms read it right, and destroys arm identity — and the whole
 *     family is recomputed on every draw. Bonferroni is printed beside it, because a family of 15
 *     comparisons on one 500-task table should not depend on the permutation to be bounded.
 *  3. **What would one confirmatory contrast cost, and what would it be able to see?** If the family
 *     does not settle the claim, the only honest next step is a single pre-registered contrast on
 *     fresh draws of both arms. Its power, minimum detectable effect and the per-arm price the
 *     records already paid are stated here so the dispatch is bought with its arithmetic in front.
 *     The knowledge-update stratum is reported as a description of where the gains sit, not as a
 *     second test: choosing a stratum after seeing which one gained is what `ceiling.ts` refuses.
 */
import {
  exactMcNemarP,
  minDetectableEffectPp,
  mulberry32,
  netInterval,
  pairedPower,
  pairsForEightyPower,
} from './read-gate-power.js';

export const LME_PREFLIGHT_SCHEMA = 'microglia.longmemeval-preflight/1';
export const LME_PREFLIGHT_METRIC = 'longmemeval-preflight@arm-family@committed-record/1';

export type LmePreflightConfig = {
  /** Two-sided level the family-wise and the confirmatory tests are read at. */
  readonly alpha: number;
  readonly replications: number;
  readonly seed: number;
  /** Power the pre-registered contrast must reach at the observed effect before a dispatch is recommended. */
  readonly minimumPower: number;
  /** Headroom over the observed two-arm price used for the dispatch ceiling. */
  readonly ceilingHeadroom: number;
};

export type LmeArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly total: number;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
  /** One character per task in the fixture's task order: `1` where the arm answered the task right. */
  readonly outcomes: string;
};

export type LmeReferencePair = {
  readonly from: string;
  readonly to: string;
  readonly paired: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly exactMcNemarP: number;
};

export type LmeStratum = {
  readonly name: string;
  readonly ids: readonly string[];
};

export type LmePreflightInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmePreflightConfig;
  readonly tasks: readonly string[];
  readonly arms: readonly LmeArm[];
  readonly reference: readonly LmeReferencePair[];
  readonly stratum: LmeStratum;
};

export type LmeContrast = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly net: number;
  readonly deltaPp: number;
  readonly discordance: number;
  readonly mcnemarP: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
};

export type LmeArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly correct: number;
  readonly accuracy: number;
  readonly cny: number;
  readonly calls: number;
};

export type LmeFamily = {
  readonly arms: number;
  readonly contrasts: number;
  readonly best: LmeContrast;
  readonly bonferroniP: number;
  readonly observedMaxAbsNet: number;
  readonly nullMaxMean: number;
  readonly nullMaxP95: number;
  readonly permutationP: number;
  readonly replications: number;
  readonly seed: number;
};

export type LmePreregistration = {
  readonly contrast: string;
  readonly pairs: number;
  readonly discordance: number;
  readonly observedDeltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly mde80Pp: number;
  readonly powerAtOnePp: number;
  readonly powerAtTwoPp: number;
  readonly powerAtThreePp: number;
  readonly powerAtFivePp: number;
  readonly powerAtObserved: number;
  readonly powerAtCiLow: number;
  readonly pairsForTwoPp: number;
  readonly pairsForThreePp: number;
  readonly baselineCny: number;
  readonly treatmentCny: number;
  readonly twoArmCny: number;
  readonly ceilingCny: number;
  readonly calls: number;
  readonly ceilingCalls: number;
};

export type LmeStratumReading = {
  readonly name: string;
  readonly tasks: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
  readonly outsideTasks: number;
  readonly outsideGains: number;
  readonly outsideLosses: number;
  readonly outsideDeltaPp: number;
  readonly outsideMcnemarP: number;
};

export type LmePreflightVerdict = {
  readonly recordsConsistent: boolean;
  readonly familySurvives: boolean;
  readonly claimAvailable: boolean;
  readonly dispatchRecommended: boolean;
};

export type LmePreflightRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmePreflightConfig;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeArmSummary[] };
  readonly contrasts: readonly LmeContrast[];
  readonly family: LmeFamily;
  readonly preregistration: LmePreregistration;
  readonly stratum: LmeStratumReading;
  readonly verdict: LmePreflightVerdict;
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  'The baseline arm is not re-drawn: the confirmatory contrast prices both arms fresh, because a cached baseline would fold any model drift between runs into the treatment.',
  'The six records are one observation per task per arm at temperature 0 with a frozen prompt; no task was scored twice, so the item drift is not measured here.',
  'The knowledge-update stratum is the 78 task ids the R393 polarity gate named; it is reported as a description, and no contrast inside it is claimed.',
  'The permutation null shuffles arm labels inside each task. It tests "no arm reads the corpus better on average"; it is conditional on the 500 observed task rows.',
  'Power is the plug-in at the observed discordance of the winner, which is itself one draw; the power at the interval\'s lower edge is printed so the plug-in cannot be read alone.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function pairId(from: string, to: string): string {
  return `${from}->${to}`;
}

function validate(input: LmePreflightInput): void {
  const { config, tasks, arms, reference, stratum } = input;
  if (tasks.length === 0) throw new RangeError('tasks must not be empty');
  if (new Set(tasks).size !== tasks.length) throw new RangeError('task ids must be unique');
  if (arms.length < 2) throw new RangeError('at least two arms are required');
  if (new Set(arms.map((arm) => arm.id)).size !== arms.length) throw new RangeError('arm ids must be unique');
  if (!(config.alpha > 0 && config.alpha < 1)) throw new RangeError('alpha must lie in (0, 1)');
  if (!Number.isInteger(config.replications) || config.replications < 1) {
    throw new RangeError('replications must be a positive integer');
  }
  if (!Number.isInteger(config.seed) || config.seed < 0) {
    throw new RangeError('seed must be a non-negative integer');
  }
  if (!(config.minimumPower > 0 && config.minimumPower <= 1)) {
    throw new RangeError('minimum power must lie in (0, 1]');
  }
  if (!(config.ceilingHeadroom >= 0)) throw new RangeError('ceiling headroom must not be negative');
  for (const arm of arms) {
    if (arm.outcomes.length !== tasks.length) {
      throw new RangeError(`arm ${arm.id} has ${arm.outcomes.length} outcomes for ${tasks.length} tasks`);
    }
    if (arm.total !== tasks.length) throw new RangeError(`arm ${arm.id} claims ${arm.total} tasks`);
    let ones = 0;
    for (let index = 0; index < arm.outcomes.length; index += 1) {
      const bit = arm.outcomes[index];
      if (bit === '1') ones += 1;
      else if (bit !== '0') throw new RangeError(`arm ${arm.id} outcomes must be 0 or 1`);
    }
    if (ones !== arm.correct) throw new RangeError(`arm ${arm.id} carries ${ones} correct but totals say ${arm.correct}`);
  }
  const known = new Set(arms.map((arm) => arm.id));
  for (const pair of reference) {
    if (!known.has(pair.from) || !known.has(pair.to)) {
      throw new RangeError(`reference pair ${pairId(pair.from, pair.to)} names an unknown arm`);
    }
  }
  if (stratum.ids.length === 0) throw new RangeError('stratum must name at least one task');
  const taskSet = new Set(tasks);
  const unknown = stratum.ids.filter((id) => !taskSet.has(id));
  if (unknown.length > 0) throw new RangeError(`stratum ${stratum.name} names ${unknown.length} tasks outside the corpus`);
}

function countContrast(
  from: string,
  to: string,
  indices?: readonly number[],
): { readonly gains: number; readonly losses: number } {
  let gains = 0;
  let losses = 0;
  const length = indices === undefined ? from.length : indices.length;
  for (let at = 0; at < length; at += 1) {
    const index = indices === undefined ? at : (indices[at] as number);
    const a = from.charCodeAt(index) === 49;
    const b = to.charCodeAt(index) === 49;
    if (b && !a) gains += 1;
    else if (a && !b) losses += 1;
  }
  return { gains, losses };
}

function contrastOf(
  from: LmeArm,
  to: LmeArm,
  pairs: number,
  indices?: readonly number[],
): LmeContrast {
  const { gains, losses } = countContrast(from.outcomes, to.outcomes, indices);
  const net = gains - losses;
  const discordance = (gains + losses) / pairs;
  const interval = netInterval(gains, losses, pairs);
  return {
    id: pairId(from.id, to.id),
    from: from.id,
    to: to.id,
    pairs,
    gains,
    losses,
    net,
    deltaPp: round4((100 * net) / pairs),
    discordance: round4(discordance),
    mcnemarP: round6(exactMcNemarP(gains, losses)),
    ciLowPp: interval.ciLowPp,
    ciHighPp: interval.ciHighPp,
  };
}

/** Highest exact McNemar p first is the winner: ties fall to the wider net, then to the pair id. */
function bestOf(contrasts: readonly LmeContrast[]): LmeContrast {
  const ordered = [...contrasts].sort(
    (left, right) => left.mcnemarP - right.mcnemarP || right.net - left.net || left.id.localeCompare(right.id),
  );
  return ordered[0] as LmeContrast;
}

type NullMax = {
  readonly nullMaxMean: number;
  readonly nullMaxP95: number;
  readonly permutationP: number;
};

/**
 * The exchangeable null: inside each task the arm labels are shuffled, the whole family is recomputed,
 * and the largest absolute net is drawn. The observed maximum is compared against those draws.
 */
function nullMaxima(
  arms: readonly LmeArm[],
  pairsList: readonly (readonly [number, number])[],
  tasks: number,
  replications: number,
  seed: number,
  observedMaxAbsNet: number,
): NullMax {
  const random = mulberry32(seed);
  const armCount = arms.length;
  const columns = arms.map((arm) => arm.outcomes);
  const draw: number[][] = arms.map(() => new Array<number>(tasks).fill(0));
  const row: number[] = new Array<number>(armCount).fill(0);
  const maxima: number[] = [];
  let exceed = 0;
  for (let replication = 0; replication < replications; replication += 1) {
    for (let task = 0; task < tasks; task += 1) {
      for (let arm = 0; arm < armCount; arm += 1) {
        row[arm] = (columns[arm] as string).charCodeAt(task) === 49 ? 1 : 0;
      }
      for (let arm = armCount - 1; arm > 0; arm -= 1) {
        const swap = Math.floor(random() * (arm + 1));
        const held = row[arm] as number;
        row[arm] = row[swap] as number;
        row[swap] = held;
      }
      for (let arm = 0; arm < armCount; arm += 1) (draw[arm] as number[])[task] = row[arm] as number;
    }
    let best = 0;
    for (const [from, to] of pairsList) {
      const left = draw[from] as number[];
      const right = draw[to] as number[];
      let net = 0;
      for (let task = 0; task < tasks; task += 1) net += (right[task] as number) - (left[task] as number);
      const abs = Math.abs(net);
      if (abs > best) best = abs;
    }
    maxima.push(best);
    if (best >= observedMaxAbsNet - 1e-12) exceed += 1;
  }
  const sorted = [...maxima].sort((left, right) => left - right);
  const mean = maxima.reduce((sum, value) => sum + value, 0) / maxima.length;
  const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return {
    nullMaxMean: round4(mean),
    nullMaxP95: sorted[p95Index] as number,
    permutationP: round6(exceed / maxima.length),
  };
}

export function buildLmePreflight(input: LmePreflightInput): LmePreflightRecord {
  validate(input);
  const { tasks, arms, config, stratum } = input;
  const pairs = tasks.length;

  const contrasts: LmeContrast[] = [];
  for (let left = 0; left < arms.length; left += 1) {
    for (let right = left + 1; right < arms.length; right += 1) {
      contrasts.push(contrastOf(arms[left] as LmeArm, arms[right] as LmeArm, pairs));
    }
  }
  const best = bestOf(contrasts);

  for (const pair of input.reference) {
    const id = pairId(pair.from, pair.to);
    const found = contrasts.find((candidate) => candidate.id === id);
    if (found === undefined) throw new RangeError(`reference pair ${id} is not in the family`);
    const agrees =
      found.pairs === pair.paired &&
      found.gains === pair.gains &&
      found.losses === pair.losses &&
      Math.abs(found.deltaPp - pair.deltaPp) < 1e-6 &&
      Math.abs(found.mcnemarP - pair.exactMcNemarP) < 1e-6;
    if (!agrees) throw new RangeError(`reference pair ${id} does not reproduce the committed record`);
  }

  const indexOfArm = new Map(arms.map((arm, index) => [arm.id, index] as const));
  const pairsList = contrasts.map(
    (contrast) =>
      [indexOfArm.get(contrast.from) as number, indexOfArm.get(contrast.to) as number] as const,
  );
  const observedMaxAbsNet = contrasts.reduce((best_, contrast) => Math.max(best_, Math.abs(contrast.net)), 0);
  const nulls = nullMaxima(arms, pairsList, pairs, config.replications, config.seed, observedMaxAbsNet);
  const family: LmeFamily = {
    arms: arms.length,
    contrasts: contrasts.length,
    best,
    bonferroniP: round6(Math.min(1, contrasts.length * best.mcnemarP)),
    observedMaxAbsNet,
    nullMaxMean: nulls.nullMaxMean,
    nullMaxP95: nulls.nullMaxP95,
    permutationP: nulls.permutationP,
    replications: config.replications,
    seed: config.seed,
  };

  const baselineArm = arms[indexOfArm.get(best.from) as number] as LmeArm;
  const treatmentArm = arms[indexOfArm.get(best.to) as number] as LmeArm;
  const twoArmCny = round4(baselineArm.cny + treatmentArm.cny);
  const calls = baselineArm.calls + treatmentArm.calls;
  const preregistration: LmePreregistration = {
    contrast: best.id,
    pairs,
    discordance: best.discordance,
    observedDeltaPp: best.deltaPp,
    ciLowPp: best.ciLowPp,
    ciHighPp: best.ciHighPp,
    mde80Pp: minDetectableEffectPp(pairs, best.discordance),
    powerAtOnePp: pairedPower(pairs, best.discordance, 1),
    powerAtTwoPp: pairedPower(pairs, best.discordance, 2),
    powerAtThreePp: pairedPower(pairs, best.discordance, 3),
    powerAtFivePp: pairedPower(pairs, best.discordance, 5),
    powerAtObserved: pairedPower(pairs, best.discordance, best.deltaPp),
    powerAtCiLow: pairedPower(pairs, best.discordance, best.ciLowPp),
    // A two- and a three-point effect are non-zero, so the price is a number; the null branch is delta 0.
    pairsForTwoPp: pairsForEightyPower(best.discordance, 2) as number,
    pairsForThreePp: pairsForEightyPower(best.discordance, 3) as number,
    baselineCny: baselineArm.cny,
    treatmentCny: treatmentArm.cny,
    twoArmCny,
    ceilingCny: round4(twoArmCny * (1 + config.ceilingHeadroom)),
    calls,
    ceilingCalls: Math.ceil(calls * (1 + config.ceilingHeadroom)),
  };

  const stratumSet = new Set(stratum.ids);
  const inside: number[] = [];
  const outside: number[] = [];
  tasks.forEach((task, index) => {
    (stratumSet.has(task) ? inside : outside).push(index);
  });
  const insideContrast = contrastOf(baselineArm, treatmentArm, inside.length, inside);
  const outsideContrast = contrastOf(baselineArm, treatmentArm, outside.length, outside);
  const stratumReading: LmeStratumReading = {
    name: stratum.name,
    tasks: inside.length,
    gains: insideContrast.gains,
    losses: insideContrast.losses,
    deltaPp: insideContrast.deltaPp,
    mcnemarP: insideContrast.mcnemarP,
    outsideTasks: outside.length,
    outsideGains: outsideContrast.gains,
    outsideLosses: outsideContrast.losses,
    outsideDeltaPp: outsideContrast.deltaPp,
    outsideMcnemarP: outsideContrast.mcnemarP,
  };

  const familySurvives = family.permutationP <= config.alpha;
  return {
    schema: input.schema,
    metric: LME_PREFLIGHT_METRIC,
    source: input.source,
    config,
    corpus: {
      tasks: pairs,
      arms: arms.map((arm) => ({
        id: arm.id,
        arm: arm.arm,
        correct: arm.correct,
        accuracy: round4(arm.correct / pairs),
        cny: arm.cny,
        calls: arm.calls,
      })),
    },
    contrasts,
    family,
    preregistration,
    stratum: stratumReading,
    verdict: {
      recordsConsistent: true,
      familySurvives,
      claimAvailable: familySurvives,
      dispatchRecommended: !familySurvives && preregistration.powerAtObserved >= config.minimumPower,
    },
    limitations: LIMITATIONS,
  };
}

export function checkLmePreflight(record: LmePreflightRecord, input: LmePreflightInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildLmePreflight(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function lmePreflightLines(record: LmePreflightRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { family, preregistration: pr, stratum, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, ${family.arms} arms, ${family.contrasts} contrasts`,
    ...record.corpus.arms.map(
      (arm) => `arm ${arm.id}: ${arm.arm} correct ${arm.correct} (${arm.accuracy}), cny ${arm.cny}, calls ${arm.calls}`,
    ),
    `best contrast: ${family.best.id} gains ${family.best.gains} losses ${family.best.losses} net ${family.best.net}, delta ${family.best.deltaPp} pp, p ${family.best.mcnemarP}, ci ${family.best.ciLowPp}..${family.best.ciHighPp} pp`,
    `max statistic: observed ${family.observedMaxAbsNet}, null mean ${family.nullMaxMean}, p95 ${family.nullMaxP95}, p ${family.permutationP} (${family.replications} draws, seed ${family.seed})`,
    `bonferroni: ${family.contrasts} x ${family.best.mcnemarP} = ${family.bonferroniP}`,
    `preregistration: ${pr.contrast}, ${pr.pairs} pairs, discordance ${pr.discordance}, mde80 ${pr.mde80Pp} pp`,
    `power at 1/2/3/5 pp: ${pr.powerAtOnePp} / ${pr.powerAtTwoPp} / ${pr.powerAtThreePp} / ${pr.powerAtFivePp}`,
    `power at observed: ${pr.powerAtObserved}; power at ci low (${pr.ciLowPp} pp): ${pr.powerAtCiLow}`,
    `pairs for 2 pp: ${pr.pairsForTwoPp}; pairs for 3 pp: ${pr.pairsForThreePp}`,
    `cost: baseline ${pr.baselineCny} + treatment ${pr.treatmentCny} = ${pr.twoArmCny}, ceiling ${pr.ceilingCny}, calls ${pr.calls} / ${pr.ceilingCalls}`,
    `stratum ${stratum.name}: ${stratum.tasks} tasks, gains ${stratum.gains}, losses ${stratum.losses}, delta ${stratum.deltaPp} pp, p ${stratum.mcnemarP}`,
    `outside ${stratum.name}: ${stratum.outsideTasks} tasks, gains ${stratum.outsideGains}, losses ${stratum.outsideLosses}, delta ${stratum.outsideDeltaPp} pp, p ${stratum.outsideMcnemarP}`,
    `family survives: ${flag(verdict.familySurvives)}`,
    `claim available: ${flag(verdict.claimAvailable)}`,
    `dispatch recommended: ${verdict.dispatchRecommended ? 'true' : 'FALSE'}`,
  ];
}

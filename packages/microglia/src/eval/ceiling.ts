/**
 * The in-fold ceiling: how much of a selective-memory reading is the selector reading its own answer.
 *
 * R294 wrote four admission rules and R297/R298 quoted what they earned: +0.49pp on dev under the shape-only
 * unit, +0.65pp under the same arm replayed, +0.36pp for the shipped arm on train. Every one of those numbers
 * comes from a decision that read the item's own helped/harmed counts on **the same cases the reading then
 * scores**. The record has said so in prose since R297 — "it is an in-fold ceiling (the induction read the
 * result it was scored on)" — but a caveat in a sentence is a number nobody has to look at. This module is the
 * number.
 *
 * Two questions, and they are different questions:
 *
 *  1. **Does the rule survive being fit somewhere else?** Split each item's citations into two halves by case
 *     id, decide on one half, score the other, and pool both directions. That is a two-fold cross-fit of the
 *     rule, and it costs no model call because the outcomes are already recorded. The in-sample reading is
 *     computed over the same items, so the distance between the two is the ceiling's price.
 *  2. **Can a gate that never reads an outcome do as well?** The second half of the question is what a
 *     *product* can use: at read time nobody knows whether the claim will help, so a rule that needs the
 *     answer is not a rule. `thresholdGateOf` measures a keep-if-above-threshold policy whose feature is computed from
 *     the question and the pack before any outcome exists — coverage of the question by the pack, and the
 *     question's own length. A threshold is chosen on dev and then applied unchanged to train, and the
 *     transfer is reported as `holds`, `reverses` or `undecided` against its own minimum detectable effect.
 *
 * Three decisions worth stating, because the cheap version of each produces a number instead of an error:
 *
 *  - **The halves are split by case id, not by outcome.** Sorting the citations and taking even and odd
 *    positions is outcome-blind by construction: a split that balanced helped and harmed would have read the
 *    thing it is supposed to predict, and every item would look stable.
 *  - **`undecided` is a verdict.** A gate whose train effect is smaller than the effect the train fold can
 *    resolve has not failed and has not held; reporting it as either is how a null becomes a claim.
 *  - **The unit is the citation here, not the case.** A stability question is about one item's record, and an
 *    item's record is a list of (case, outcome) rows. The case is the unit of the gate reading, because the
 *    pack is served or withheld per case. Two units, one module, each named in the type it uses.
 *
 * Nothing in this file calls a model, reads a clock or depends on iteration order of a map.
 */
import { comparePaired } from './stats.js';
import { detectableDelta } from './detectable.js';

/** One item's effect on one case: exactly one of the two flags can be set, and neither means "no change". */
export type Citation = {
  readonly caseId: string;
  readonly helped: boolean;
  readonly harmed: boolean;
};

export type Net = {
  readonly citations: number;
  readonly helped: number;
  readonly harmed: number;
  /** Helped minus harmed. Points, not a rate: the rate is `net / citations`. */
  readonly net: number;
};

/** Count one list of citations. */
export function netOf(citations: readonly Citation[]): Net {
  let helped = 0;
  let harmed = 0;
  for (const citation of citations) {
    if (citation.helped) helped += 1;
    if (citation.harmed) harmed += 1;
  }
  return { citations: citations.length, helped, harmed, net: helped - harmed };
}

/**
 * Two halves of one item's record, split on the case id.
 *
 * Sorting first makes the split independent of the order the store happens to export, which is the
 * difference between two reviewers reproducing the same halves and two reviewers arguing about them.
 */
export function splitHalf(citations: readonly Citation[]): { fit: Citation[]; score: Citation[] } {
  const ordered = [...citations].sort((left, right) =>
    left.caseId < right.caseId ? -1 : left.caseId > right.caseId ? 1 : 0,
  );
  const fit: Citation[] = [];
  const score: Citation[] = [];
  ordered.forEach((citation, index) => {
    if (index % 2 === 0) fit.push(citation);
    else score.push(citation);
  });
  return { fit, score };
}

/**
 * R294b's sign rule: refuse a claim whose record does not favour it.
 *
 * `strict` is the shipped reading (`harmed >= helped`), where an item with no discordant pair at all is
 * refused. The loose reading (`harmed > helped`) admits the untested item and is carried because the
 * difference between the two is 110 of 186 dev items — a rule that refuses 59% of the store as "net
 * nonpositive" while every one of those items has zero harm on its record is describing an absence as a
 * loss, and the count should be in the table rather than in a footnote.
 */
export function refuses(helped: number, harmed: number, strict = true): boolean {
  return strict ? harmed >= helped : harmed > helped;
}

/** Exact two-sided sign test, used for "do the two halves agree more often than a coin would". */
export function signTestP(same: number, total: number): number {
  if (total === 0) return 1;
  const tail = Math.min(same, total - same);
  let mass = 0;
  let coefficient = 1;
  for (let index = 0; index <= tail; index += 1) {
    if (index > 0) coefficient = (coefficient * (total - index + 1)) / index;
    mass += coefficient;
  }
  return Math.min(1, (2 * mass) / 2 ** total);
}

export type Pool = Net & {
  /** Net as a share of the citations in the pool, in percentage points. */
  readonly netPp: number;
};

const poolOf = (citations: readonly Citation[]): Pool => {
  const net = netOf(citations);
  return { ...net, netPp: net.citations === 0 ? 0 : (net.net / net.citations) * 100 };
};

export type ItemRecord = {
  readonly id: string;
  readonly citations: readonly Citation[];
};

export type SignStabilityOptions = {
  /** The shipped rule refuses at `>=`; pass false for the loose one. Default true. */
  readonly strict?: boolean;
};

export type Stability = {
  readonly items: number;
  /** Items with at least two citations on distinct cases: the population a split can be taken from. */
  readonly splittable: number;
  /** Items whose two halves both have a non-zero net: the only ones a sign can be compared on. */
  readonly bothSigned: number;
  readonly sameSign: number;
  /** Exact two-sided sign test on `sameSign / bothSigned`. */
  readonly pSameSign: number;
  /** Decided on one half, scored on the other, both directions pooled. */
  readonly crossFit: Pool;
  /** Decided and scored on the whole record — the reading every earlier round quoted. */
  readonly inSample: Pool;
  /** How many items the rule admits on the whole record, and on both halves. */
  readonly admittedInSample: number;
  readonly admittedCrossFit: number;
};

/**
 * Fit the sign rule on one half of each item and score the other.
 *
 * An item with one citation cannot be split, so it contributes nothing to either pool: the cross-fit
 * population is the items that could be held out, and `splittable` is reported beside the pools so a reader
 * can see how much of the store that is. Pooling both directions is what keeps the halves symmetric — a
 * reading that only fit on the even half would let the split itself favour one side.
 */
export function signStabilityOf(
  items: readonly ItemRecord[],
  options: SignStabilityOptions = {},
): Stability {
  const strict = options.strict ?? true;
  const inSample: Citation[] = [];
  const crossFit: Citation[] = [];
  let splittable = 0;
  let bothSigned = 0;
  let sameSign = 0;
  let admittedInSample = 0;
  let admittedCrossFit = 0;

  for (const item of items) {
    const full = netOf(item.citations);
    if (!refuses(full.helped, full.harmed, strict)) {
      admittedInSample += 1;
      inSample.push(...item.citations);
    }
    if (item.citations.length < 2) continue;
    splittable += 1;
    const { fit, score } = splitHalf(item.citations);
    const fitNet = netOf(fit);
    const scoreNet = netOf(score);
    if (fitNet.net !== 0 && scoreNet.net !== 0) {
      bothSigned += 1;
      if (Math.sign(fitNet.net) === Math.sign(scoreNet.net)) sameSign += 1;
    }
    // Each direction admits on its own half and is scored on the other. An item admitted by both halves
    // contributes its whole record, which is the case the rule is stable on.
    if (!refuses(fitNet.helped, fitNet.harmed, strict)) crossFit.push(...score);
    if (!refuses(scoreNet.helped, scoreNet.harmed, strict)) crossFit.push(...fit);
    if (
      !refuses(fitNet.helped, fitNet.harmed, strict) ||
      !refuses(scoreNet.helped, scoreNet.harmed, strict)
    ) {
      admittedCrossFit += 1;
    }
  }

  return {
    items: items.length,
    splittable,
    bothSigned,
    sameSign,
    pSameSign: signTestP(sameSign, bothSigned),
    crossFit: poolOf(crossFit),
    inSample: poolOf(inSample),
    admittedInSample,
    admittedCrossFit,
  };
}

/**
 * One case, with the outcome it produced and the facts a read-time gate is allowed to see.
 *
 * `coverageMax` is the record's own `coverage` — the best single item's coverage of the question, which is
 * what `RecallQuery.minCoverage` gates on today. `coverageMin` is the weakest item in the pack: the pack is
 * only as good as the rule that does not apply, and the two differ on every pack wider than one item.
 */
export type GateCase = {
  readonly id: string;
  readonly correct: boolean;
  readonly withoutMemoryCorrect: boolean;
  readonly coverageMax: number;
  readonly coverageMin: number;
  readonly tokens: number;
  readonly difficulty: string;
};

export type ThresholdReading = {
  readonly threshold: number;
  readonly cases: number;
  readonly kept: number;
  readonly abstainShare: number;
  readonly helped: number;
  readonly harmed: number;
  /** Paired difference over the kept cases, in percentage points of the kept population. */
  readonly deltaPp: number;
  /**
   * The same difference as a share of the whole fold, with the abstained cases counted as no change.
   *
   * This is the number comparable to the as-shipped baseline, because both are per case of the corpus. The
   * kept-population delta is the right number for "does the pack work where it is served" and the wrong one
   * for "what does the gate deliver", and a table that showed only the first would let a gate that keeps 5%
   * of the corpus look better than the corpus.
   */
  readonly deltaOfCorpusPp: number;
  readonly pValue: number;
  /** Discordant share of the kept population; the denominator the minimum detectable effect uses. */
  readonly discordance: number;
  /** The smallest effect the kept population could resolve at the protocol's power, in points. */
  readonly minDetectablePp: number;
};

/**
 * Keep every case whose feature clears the threshold, and read the pair over the ones kept.
 *
 * The dropped cases are not scored as correct or wrong: they are answered by the host without the pack, and
 * this reading only claims what it can see. That is why `abstainShare` sits beside `deltaPp` — a gate that
 * abstains on 88% of the corpus and earns two points on the rest has not delivered a product.
 */
export function thresholdGateOf(
  cases: readonly GateCase[],
  threshold: number,
  value: (entry: GateCase) => number,
): ThresholdReading {
  const kept = cases.filter((entry) => value(entry) >= threshold);
  const baseline = kept.map((entry) => entry.withoutMemoryCorrect);
  const treatment = kept.map((entry) => entry.correct);
  // An empty pack of cases is a gate that abstains on everything, and a paired test of zero pairs has no
  // p-value to report: it is not evidence of no effect, it is the absence of a comparison.
  const paired = kept.length === 0 ? null : comparePaired(baseline, treatment);
  const helped = kept.filter((entry) => entry.correct && !entry.withoutMemoryCorrect).length;
  const harmed = kept.filter((entry) => entry.withoutMemoryCorrect && !entry.correct).length;
  const cases_ = kept.length;
  const discordance = cases_ === 0 ? 0 : (helped + harmed) / cases_;
  return {
    threshold,
    cases: cases.length,
    kept: cases_,
    abstainShare: cases.length === 0 ? 0 : 1 - cases_ / cases.length,
    helped,
    harmed,
    deltaPp: cases_ === 0 ? 0 : ((helped - harmed) / cases_) * 100,
    deltaOfCorpusPp: cases.length === 0 ? 0 : ((helped - harmed) / cases.length) * 100,
    pValue: paired === null ? 1 : paired.p,
    discordance,
    minDetectablePp: cases_ === 0 ? Number.POSITIVE_INFINITY : detectableDelta(cases_, discordance) * 100,
  };
}

/** A grid of thresholds, in the order given. Order matters: the caller's grid is the record. */
export function sweepOf(
  cases: readonly GateCase[],
  thresholds: readonly number[],
  value: (entry: GateCase) => number,
): ThresholdReading[] {
  return thresholds.map((threshold) => thresholdGateOf(cases, threshold, value));
}

/**
 * The best threshold on the fold that is allowed to choose one.
 *
 * "Best" is the highest paired delta subject to keeping at least `minKeptShare` of the corpus **and earning
 * at least `minDeltaPp`** — the second floor is what stops the function returning the least negative setting
 * of a signal that loses at every setting, which would then be "transferred" and reported as a gate that
 * failed rather than as a gate that was never proposed. Ties go to the higher threshold: the stricter gate
 * that earns the same points is the one a product should ship. `null` when no threshold clears both floors,
 * and that is a real answer — it says the grid cannot buy anything on this corpus.
 */
export function chooseThreshold(
  readings: readonly ThresholdReading[],
  minKeptShare: number,
  minDeltaPp = 0,
): ThresholdReading | null {
  let best: ThresholdReading | null = null;
  for (const reading of readings) {
    if (reading.cases === 0) continue;
    if (1 - reading.abstainShare < minKeptShare) continue;
    if (reading.deltaPp < minDeltaPp) continue;
    if (best === null || reading.deltaPp > best.deltaPp) best = reading;
    else if (reading.deltaPp === best.deltaPp && reading.threshold > best.threshold) best = reading;
  }
  return best;
}

export type ThresholdVerdict = 'holds' | 'reverses' | 'undecided';

export type Transfer = {
  readonly chosen: ThresholdReading | null;
  readonly train: ThresholdReading | null;
  readonly verdict: ThresholdVerdict;
  /** The sentence the verdict is read as, so a table cannot be quoted out of context. */
  readonly reading: string;
};

/**
 * Apply the dev-chosen threshold to another fold, unchanged.
 *
 * The verdict compares the train delta with the effect that fold can resolve: a positive delta below its own
 * minimum detectable effect is `undecided`, not `holds`, and a negative one below it is `undecided` too. The
 * asymmetry that is *not* allowed is choosing the threshold again on train — that is the in-fold ceiling
 * again, one fold later.
 */
export function transferThreshold(
  dev: readonly GateCase[],
  train: readonly GateCase[],
  thresholds: readonly number[],
  value: (entry: GateCase) => number,
  minKeptShare: number,
): Transfer {
  const chosen = chooseThreshold(sweepOf(dev, thresholds, value), minKeptShare);
  if (chosen === null) {
    return {
      chosen: null,
      train: null,
      verdict: 'undecided',
      reading:
        'no threshold in the grid kept enough of the dev corpus, or earned a positive paired delta on it, ' +
        'so no gate was proposed and there is nothing to transfer',
    };
  }
  const trainReading = thresholdGateOf(train, chosen.threshold, value);
  if (trainReading.kept === 0) {
    return {
      chosen,
      train: trainReading,
      verdict: 'undecided',
      reading: `the dev threshold ${String(chosen.threshold)} kept no case on train`,
    };
  }
  const resolved = Math.abs(trainReading.deltaPp) >= trainReading.minDetectablePp;
  if (resolved && Math.sign(trainReading.deltaPp) === Math.sign(chosen.deltaPp)) {
    return {
      chosen,
      train: trainReading,
      verdict: 'holds',
      reading: `the dev threshold ${String(chosen.threshold)} keeps its sign on train, and the effect clears the fold's ${trainReading.minDetectablePp.toFixed(2)}pp floor`,
    };
  }
  if (resolved) {
    return {
      chosen,
      train: trainReading,
      verdict: 'reverses',
      reading: `the dev threshold ${String(chosen.threshold)} changes sign on train (${chosen.deltaPp.toFixed(2)}pp to ${trainReading.deltaPp.toFixed(2)}pp)`,
    };
  }
  return {
    chosen,
    train: trainReading,
    verdict: 'undecided',
    reading: `the train fold resolves ${trainReading.minDetectablePp.toFixed(2)}pp and the gate earns ${trainReading.deltaPp.toFixed(2)}pp, which is smaller`,
  };
}

export type FeatureStratum = {
  readonly value: string;
  readonly cases: number;
  readonly helped: number;
  readonly harmed: number;
  readonly deltaPp: number;
  readonly pValue: number;
  readonly minDetectablePp: number;
};

/**
 * Read one population per value of a categorical feature.
 *
 * This is the shape the difficulty hypothesis was tested in, and it is kept as a stratum report rather than a
 * gate because a stratum cannot be chosen without choosing it on an outcome: "abstain on `challenging`" is a
 * threshold only after someone has looked at which stratum lost.
 */
export function strataOf(
  cases: readonly GateCase[],
  value: (entry: GateCase) => string,
): FeatureStratum[] {
  const groups = new Map<string, GateCase[]>();
  for (const entry of cases) {
    const key = value(entry);
    const bucket = groups.get(key);
    if (bucket === undefined) groups.set(key, [entry]);
    else bucket.push(entry);
  }
  const out: FeatureStratum[] = [];
  for (const key of [...groups.keys()].sort()) {
    const members = groups.get(key) as GateCase[];
    const helped = members.filter((entry) => entry.correct && !entry.withoutMemoryCorrect).length;
    const harmed = members.filter((entry) => entry.withoutMemoryCorrect && !entry.correct).length;
    const paired = comparePaired(
      members.map((entry) => entry.withoutMemoryCorrect),
      members.map((entry) => entry.correct),
    );
    const discordance = (helped + harmed) / members.length;
    out.push({
      value: key,
      cases: members.length,
      helped,
      harmed,
      // A group is made of the cases in it, so its size is at least one: the guards are not needed here and
      // an unreachable branch would be a line the coverage gate has to explain.
      deltaPp: ((helped - harmed) / members.length) * 100,
      pValue: paired.p,
      minDetectablePp: detectableDelta(members.length, discordance) * 100,
    });
  }
  return out;
}

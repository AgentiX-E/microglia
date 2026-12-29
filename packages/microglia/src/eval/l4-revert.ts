/**
 * The R45 revert rule, lifted out of prose and offline scripts into a typed,
 * testable production invariant.
 *
 * Registered in prereg/R45-admission.md and re-stated unchanged in R46, R47
 * and R48:
 *
 *   If `l4-paired` is significantly negative, OR falls below -5pp with a
 *   served pack, the memory costs accuracy: revert on the reading, not on the
 *   explanation. A plausible story about why a bad pack hurt is not evidence
 *   that the next pack will help.
 *
 * ## R311's amendment, and what it does not change
 *
 * The below-bar branch reads a point estimate and is silent about its precision. R309 tried to close that
 * with an alternative: fire when the interval ends below zero *or* when `paired >= REVERT_SAMPLE_FLOOR`.
 * R310 refuted the second half: one committed store served twice produced `net +12.50pp` then `net -10.00pp`
 * on the same 40 tasks, while the memory-free reference arm alone flipped 9 of 40 tasks between dispatches
 * (0.750 -> 0.875) and the pair's own `detectablePp` was 19.81pp — a 40-task single-trial grid cannot
 * resolve the 5pp bar it was graded against, and `tasksForDelta(0.05, 0.275)` is 864 paired trials. So the
 * below-bar branch now requires **both**: an interval whose upper end is below zero **and** at least
 * `REVERT_SAMPLE_FLOOR` paired tasks. The significant branch is untouched: a p-value below the bar is
 * still enough on its own, because a p-value *is* the sample's own statement about its precision. Relative
 * to R309 this can only withhold a revert — never add one — and the branch it withholds under
 * (`below-bar-under-powered`) is named in the verdict so the reading is not lost.
 *
 * Two readings are easy to confuse, and the confusion is not harmless:
 *
 *   - `l4-paired` (scope `within-run`) is the gate in l4-pair.ts that pairs
 *     the memory arm against the memory-free reference arm INSIDE ONE
 *     DISPATCH. This is the only reading the registered revert rule consumes.
 *   - a cross-run delta (scope `cross-run`) pairs two memory arms from two
 *     dispatches and measures a treatment's contribution. It is NOT a gate
 *     input, and it is NOT what the revert rule grades.
 *
 * An earlier offline R48 verifier bound the rule to the cross-run delta and
 * reported `revert=false` for a reading that fires the rule. The audit record 34.35
 * records that defect. The discriminated `scope` field makes the wrong binding
 * a compile-time error and a runtime refusal, not a silent misreading.
 *
 * Nothing here reads accuracy to choose, justify or revise a floor. The rule
 * only decides whether a measured arm must be reverted.
 */

/** The significance bar of the `l4-paired` gate. */
export const REVERT_P_BAR = 0.05;

/** A delta strictly below this many percentage points reverts when a pack was served. */
export const REVERT_DELTA_BAR_PP = -5;

/**
 * The smallest pair the below-bar branch may fire on; R309's addition, made a necessary condition by R311.
 *
 * R308 is what an unresolvable point estimate costs: `selection` read -8.33pp on 24 paired tasks and the
 * rule fired while the same reading carried a bootstrap interval of roughly ±21pp. The floor is not a
 * significance test (the branch deliberately has none); it is a minimum population, and R310 showed a
 * count floor alone is not a resolution either — one store served twice swung from +12.5pp to -10.0pp on
 * 40 tasks whose interval contained zero. R311 therefore requires this floor **and** an interval ending
 * below zero; forty tasks is the benchmark's own held-out half.
 */
export const REVERT_SAMPLE_FLOOR = 40;

/**
 * A paired reading tagged with the population it compares. The tag is part of
 * the type: a caller cannot hand a cross-run contribution to a rule that reads
 * the within-run gate.
 */
export type PairedReading = {
  readonly scope: 'within-run' | 'cross-run';
  /** Percentage-point delta of the second arm minus the first. */
  readonly deltaPp: number;
  /** Exact two-sided p-value of the paired comparison. */
  readonly p: number;
  /** Number of paired tasks behind the reading. */
  readonly paired: number;
  /**
   * The upper end of the paired interval, in percentage points, when the caller has one.
   *
   * Optional because one call site (`l4.ts`) has the delta and the p-value but not the interval, and
   * inventing one there would be worse than not having it. Absent is not a resolution: R311 requires the
   * interval to end below zero before the below-bar branch fires, so absence withholds the revert — the
   * conservative direction, and the same direction R309 took.
   */
  readonly ciHighPp?: number;
};

export type RevertBranch =
  | 'significantly-negative'
  | 'below-bar-with-served-pack'
  /**
   * The bar was crossed on a sample too small to have resolved it, R309.
   *
   * A branch rather than a silent `clear`: "the delta is below the bar and the sample cannot tell that
   * from noise" and "the delta is above the bar" are different findings, and a reader who sees them under
   * one name will read the first as the second. It does not fire, so nothing is reverted on it — what it
   * withholds is the revert, not the reading.
   */
  | 'below-bar-under-powered'
  | 'clear';

export type RevertVerdict = {
  readonly fires: boolean;
  readonly branch: RevertBranch;
  /** Human-readable justification, citing the branch that fired. */
  readonly reason: string;
};

/**
 * Grade the registered revert rule against one WITHIN-RUN `l4-paired` reading
 * and the number of packs the memory arm actually served.
 *
 * The two branches are independent by design: significance is not required on
 * the below-bar branch, and a served pack is not required on the significant
 * branch. Refuse a cross-run reading, a non-finite or out-of-range value, or a
 * negative served count rather than grading a broken instrument.
 */
export function revertRule(reading: PairedReading, servedPacks: number): RevertVerdict {
  if (reading.scope !== 'within-run') {
    throw new Error('revertRule reads the within-run l4-paired gate; a cross-run delta is not a gate input');
  }
  if (!Number.isFinite(reading.deltaPp)) {
    throw new Error('l4-paired deltaPp must be finite');
  }
  if (!Number.isFinite(reading.p) || reading.p < 0 || reading.p > 1) {
    throw new Error('l4-paired p is out of range: it must lie in [0, 1]');
  }
  if (!Number.isInteger(reading.paired) || reading.paired <= 0) {
    throw new Error('l4-paired must rest on a positive paired count');
  }
  if (!Number.isFinite(servedPacks) || servedPacks < 0) {
    throw new Error('served pack count must be a finite non-negative number');
  }

  if (reading.ciHighPp !== undefined && !Number.isFinite(reading.ciHighPp)) {
    throw new Error('the paired interval upper bound must be finite when it is given');
  }

  if (reading.deltaPp < 0 && reading.p < REVERT_P_BAR) {
    return {
      fires: true,
      branch: 'significantly-negative',
      reason: `l4-paired is significantly negative (${reading.deltaPp.toFixed(2)}pp at p=${reading.p.toFixed(4)}); revert on the reading, not on the explanation`,
    };
  }
  if (servedPacks > 0 && reading.deltaPp < REVERT_DELTA_BAR_PP) {
    // R311: both resolutions are required. An interval whose upper end is below zero says the effect is
    // credibly negative; a pair at or above the floor says the sample is big enough to be graded at all.
    // Either alone was R309's rule; R310 refuted the count as a proxy for the interval.
    const resolvedNegative = reading.ciHighPp !== undefined && reading.ciHighPp < 0;
    const powered = reading.paired >= REVERT_SAMPLE_FLOOR;
    // The interval, said once. `undefined` is named rather than rendered as a number: a caller that never
    // estimated one must not have "0.00pp" printed beside its delta.
    const upper = reading.ciHighPp === undefined ? 'not estimated' : `${reading.ciHighPp.toFixed(2)}pp`;
    if (resolvedNegative && powered) {
      return {
        fires: true,
        branch: 'below-bar-with-served-pack',
        reason:
          `l4-paired ${reading.deltaPp.toFixed(2)}pp is below the ${String(REVERT_DELTA_BAR_PP)}pp bar with ` +
          `${String(servedPacks)} served packs; the interval ends at ${upper}, below zero, and ` +
          `n=${String(reading.paired)} is at or above the ${String(REVERT_SAMPLE_FLOOR)}-task floor; ` +
          'significance is not required on this branch; revert on the reading',
      };
    }
    const why = !powered && !resolvedNegative
      ? `n=${String(reading.paired)} is under the ${String(REVERT_SAMPLE_FLOOR)}-task floor and the interval (${upper}) does not exclude zero`
      : !powered
        ? `the interval ends at ${upper}, below zero, but n=${String(reading.paired)} is under the ${String(REVERT_SAMPLE_FLOOR)}-task floor`
        : `n=${String(reading.paired)} is at or above the ${String(REVERT_SAMPLE_FLOOR)}-task floor but the interval (${upper}) does not exclude zero`;
    return {
      fires: false,
      branch: 'below-bar-under-powered',
      reason:
        `l4-paired ${reading.deltaPp.toFixed(2)}pp is below the ${String(REVERT_DELTA_BAR_PP)}pp bar with ` +
        `${String(servedPacks)} served packs, but ${why}: ` +
        'the sample could not resolve the bar it is being graded against, so the ' +
        'reading is kept and nothing is reverted on it',
    };
  }
  return {
    fires: false,
    branch: 'clear',
    reason: `l4-paired ${reading.deltaPp.toFixed(2)}pp (p=${reading.p.toFixed(4)}) with ${servedPacks} served packs clears both revert branches`,
  };
}

/**
 * The comparison, and the four-state verdict that comes out of it.
 *
 * Three rules do all the work here, and each exists because of a way a flywheel can lie to itself:
 *
 *  1. **Two rulers cannot be compared.** A comparison whose arms were measured on different dataset
 *     revisions, or by different harnesses, is refused as `INCONCLUSIVE` rather than reported as a
 *     delta. The delta is still computed and published — refusing to *print* it would hide the fact
 *     that someone asked — but no verdict is drawn from it.
 *  2. **Contamination is a blocker, not a discount.** A share of cases that entered the dataset through
 *     the arm under test inflates that arm by construction; above the policy's ceiling the reading is
 *     inadmissible, and a reading that is inadmissible is not "smaller".
 *  3. **PASS means nothing moved.** The interval decides IMPROVEMENT and REGRESSION; a comparison whose
 *     arms agree case for case is PASS; anything else — including a positive point estimate whose
 *     interval spans zero — is INCONCLUSIVE, with the reason recorded.
 *
 * The paired bootstrap is seeded from the two run ids, so the interval is a function of the data rather
 * than of when it was computed. A replay that produced a different interval would be a replay of a
 * different measurement.
 */
import { MicrogliaError, bootstrapCI, contentKey, mean, mulberry32 } from '../protocol/index.js';
import type { Outcome } from './commands.js';
import type { ControlState, MeasurementPolicy, Verdict } from './state.js';

export type Comparison = {
  readonly baselineRunId: string;
  readonly candidateRunId: string;
  readonly delta: number;
  readonly ci95: readonly [number, number];
  readonly baselineOnly: number;
  readonly candidateOnly: number;
  readonly cases: number;
  readonly costUsd: number;
  readonly verdict: Verdict;
  readonly blockers: readonly string[];
};

const rateOf = (outcomes: readonly Outcome[]): number => {
  if (outcomes.length === 0) return 0;
  return outcomes.filter((outcome) => outcome.passed).length / outcomes.length;
};

/** The pass rate of one run. Exported because a record's `score` is this function and nothing else. */
export { rateOf };

/**
 * Compare two recorded runs.
 *
 * The unit of analysis is the case, not the arm: both runs answer the same questions, so the delta of
 * interest is the mean of per-case differences, and a bootstrap over those differences is the interval
 * that respects the pairing. Resampling the two arms independently would inflate the interval and make
 * a real regression look inconclusive.
 */
export function compareRuns(
  state: ControlState,
  baselineRunId: string,
  candidateRunId: string,
  contaminationRate: number,
  policy: MeasurementPolicy,
): Comparison {
  const baseline = state.runs[baselineRunId];
  if (baseline === undefined) {
    throw new MicrogliaError('MG_E_CONFIG', `experiment.compare: no run recorded as ${baselineRunId}`, {
      runId: baselineRunId,
    });
  }
  const candidate = state.runs[candidateRunId];
  if (candidate === undefined) {
    throw new MicrogliaError('MG_E_CONFIG', `experiment.compare: no run recorded as ${candidateRunId}`, {
      runId: candidateRunId,
    });
  }

  const blockers: string[] = [];
  if (baseline.datasetRevision !== candidate.datasetRevision) blockers.push('dataset-revision');
  if (baseline.harnessHash !== candidate.harnessHash) blockers.push('harness-hash');

  const baselineByCase = new Map(baseline.outcomes.map((outcome) => [outcome.caseId, outcome.passed]));
  const deltas: number[] = [];
  let baselineOnly = 0;
  let candidateOnly = 0;
  for (const outcome of candidate.outcomes) {
    const before = baselineByCase.get(outcome.caseId);
    if (before === undefined) continue;
    const after = outcome.passed;
    deltas.push((after ? 1 : 0) - (before ? 1 : 0));
    if (after && !before) candidateOnly += 1;
    if (!after && before) baselineOnly += 1;
  }
  if (deltas.length === 0) blockers.push('no-paired-cases');

  const delta = mean(deltas);
  const admissible = blockers.length === 0;
  const interval = admissible
    ? bootstrapCI(deltas, mean, policy.draws, mulberry32(seedOf(baselineRunId, candidateRunId)))
    : { low: 0, high: 0, point: delta };

  if (admissible && contaminationRate > policy.maxContamination) blockers.push('contamination');

  const verdict = decide(blockers, delta, interval.low, interval.high, baselineOnly, candidateOnly);
  if (blockers.length === 0 && verdict === 'INCONCLUSIVE') blockers.push('interval-spans-zero');

  return {
    baselineRunId,
    candidateRunId,
    delta,
    ci95: [interval.low, interval.high],
    baselineOnly,
    candidateOnly,
    cases: deltas.length,
    costUsd: baseline.costUsd + candidate.costUsd,
    verdict,
    blockers,
  };
}

/**
 * The verdict, from four numbers.
 *
 * Kept separate from `compareRuns` so that the rule can be tested on its own inputs, including the ones
 * a corpus cannot easily produce (an interval that is exactly zero-wide and sits below zero, say).
 */
export function decide(
  blockers: readonly string[],
  delta: number,
  low: number,
  high: number,
  baselineOnly: number,
  candidateOnly: number,
): Verdict {
  if (blockers.length > 0) return 'INCONCLUSIVE';
  if (low > 0) return 'IMPROVEMENT';
  if (high < 0) return 'REGRESSION';
  if (delta === 0 && baselineOnly === 0 && candidateOnly === 0) return 'PASS';
  return 'INCONCLUSIVE';
}

/**
 * Which prompt is live decides whether a promotion may proceed; the decision vocabulary is the apply
 * path's (`admit` / `withhold` / `unresolved`), because that is the consumer.
 */
export function decisionOf(verdict: Verdict): 'admit' | 'withhold' | 'unresolved' {
  switch (verdict) {
    case 'IMPROVEMENT':
    case 'PASS':
      return 'admit';
    case 'REGRESSION':
      return 'withhold';
    case 'INCONCLUSIVE':
      return 'unresolved';
  }
}

/** The bootstrap's seed: a function of the pair under test, never of the clock. */
function seedOf(baselineRunId: string, candidateRunId: string): number {
  return Number.parseInt(contentKey(`${baselineRunId}|${candidateRunId}`).slice(0, 8), 16);
}

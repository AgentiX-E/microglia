/**
 * R486 — the pre-registered LongMemEval contrast, read against its own registration.
 *
 * R485 read the six committed LongMemEval-S arms, found the +3.0 pp polarity gap was the smallest
 * of fifteen contrasts (permutation p = 0.10725, Bonferroni 0.088875), and priced one confirmatory
 * contrast: both arms fresh, 500 tasks, CNY 5.32, MDE80 2.91 pp. `prereg/R486-longmemeval-confirm.md`
 * fixed the pair and the decision rule before either arm ran:
 *
 *   - claim the polarity read only if exact two-sided McNemar p < 0.05 and delta > 0;
 *   - retire it otherwise, with no third run bought;
 *   - and treat three conditions as refutations rather than verdicts: a baseline drifting more than
 *     2.5 pp from R391's 386/500, a discordance above 0.10, or either record failing its replay.
 *
 * This module reads the two fresh records (`poc-memory-lane-full-lme-window-r486` and its polarity
 * twin), re-derives the paired table from the per-task correctness, applies that rule in the order
 * the registration wrote it, and states the outcome — including the condition under which the round
 * is a drift or variance finding rather than a verdict. A sensitivity block prices the treatment's
 * answer-parse failures separately and claims nothing: it is a description of what the null does not
 * cover, not a second look at the hypothesis.
 */
import { exactMcNemarP, netInterval } from './read-gate-power.js';

export const LME_CONFIRM_SCHEMA = 'microglia.longmemeval-confirm/1';
export const LME_CONFIRM_METRIC = 'longmemeval-confirm@preregistered-contrast@fresh-pair/1';

export type LmeConfirmConfig = {
  /** Two-sided level the registration fixed for the exact McNemar test. */
  readonly alpha: number;
  /** Distance in points above which the fresh baseline is a drift finding, not a test. */
  readonly baselineDriftLimitPp: number;
  /** Share of discordant pairs above which the round is a variance finding. */
  readonly maxDiscordance: number;
  /** Total budget the registration declared for both arms together. */
  readonly ceilingCny: number;
  readonly ceilingCalls: number;
};

export type LmeConfirmReplay = {
  /** Items whose stored reply was re-parsed by the caller. */
  readonly items: number;
  /** Items whose re-derived `parsed`, `judgeVerdict`, `judgeCorrect` or `correct` disagreed. */
  readonly mismatches: number;
  /** Whether the totals recomputed from the stored replies equal the totals the record carries. */
  readonly totalsAgree: boolean;
  /** Whether the record's four verdicts all read true. */
  readonly verdictsOk: boolean;
};

export type LmeConfirmArmId = 'baseline' | 'treatment';

export type LmeConfirmArm = {
  readonly id: LmeConfirmArmId;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  /** The committed arm of the same memory layer this fresh draw is compared with (R391 / R395). */
  readonly committedArm: string;
  readonly committedCorrect: number;
  readonly total: number;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
  readonly parseFailures: number;
  /** Task ids whose judged verdict is `unparsed` (answer or judge reply); each must be scored `0`. */
  readonly unscored: readonly string[];
  /** One character per task in the fixture's task order: `1` where the arm answered the task right. */
  readonly outcomes: string;
  readonly replay: LmeConfirmReplay;
};

export type LmeConfirmInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeConfirmConfig;
  readonly tasks: readonly string[];
  readonly arms: readonly LmeConfirmArm[];
};

export type LmeConfirmArmSummary = {
  readonly id: LmeConfirmArmId;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly correct: number;
  readonly accuracy: number;
  readonly cny: number;
  readonly calls: number;
  readonly parseFailures: number;
  readonly replayOk: boolean;
};

export type LmeConfirmPair = {
  readonly from: LmeConfirmArmId;
  readonly to: LmeConfirmArmId;
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly both: number;
  readonly neither: number;
  readonly net: number;
  readonly deltaPp: number;
  readonly discordance: number;
  readonly mcnemarP: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
};

export type LmeConfirmDrift = {
  readonly baselineCommittedPp: number;
  readonly baselineObservedPp: number;
  readonly baselineDriftPp: number;
  readonly treatmentCommittedPp: number;
  readonly treatmentObservedPp: number;
  readonly treatmentDriftPp: number;
  readonly limitPp: number;
  readonly withinLimit: boolean;
};

export type LmeConfirmCost = {
  readonly baselineCny: number;
  readonly treatmentCny: number;
  readonly totalCny: number;
  readonly calls: number;
  readonly ceilingCny: number;
  readonly ceilingCalls: number;
  readonly withinCeiling: boolean;
};

export type LmeConfirmGates = {
  readonly replayOk: boolean;
  readonly driftOk: boolean;
  readonly discordanceOk: boolean;
  readonly ceilingOk: boolean;
};

export type LmeConfirmDiagnostic = {
  readonly excludedTasks: number;
  readonly baselineUnscored: number;
  readonly treatmentUnscored: number;
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
};

export type LmeConfirmOutcome = 'claim' | 'retire' | 'drift' | 'variance' | 'unreadable';

export type LmeConfirmVerdict = {
  readonly outcome: LmeConfirmOutcome;
  readonly claim: boolean;
  readonly reason: string;
};

export type LmeConfirmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeConfirmConfig;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeConfirmArmSummary[] };
  readonly pair: LmeConfirmPair;
  readonly drift: LmeConfirmDrift;
  readonly cost: LmeConfirmCost;
  readonly gates: LmeConfirmGates;
  readonly diagnostic: LmeConfirmDiagnostic;
  readonly verdict: LmeConfirmVerdict;
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  "The pair is one fresh draw of each arm at temperature 0 with a frozen prompt; a null retires the claim at this n, and R485's power table (MDE80 2.9115 pp) bounds what the null excludes.",
  'The lane scores an unparsed answer and an unparsed judge reply as incorrect; the diagnostic block drops every task either arm left without a readable verdict and claims nothing.',
  'Both arms were dispatched fresh so drift between runs cannot fold into the contrast; the drift block is the refutation clause the registration set, not a second test.',
  'No stratum is tested: the whole 500-task split is the unit the registration fixed.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function replayOf(arm: LmeConfirmArm): boolean {
  return (
    arm.replay.items === arm.total &&
    arm.replay.mismatches === 0 &&
    arm.replay.totalsAgree &&
    arm.replay.verdictsOk
  );
}

function validate(input: LmeConfirmInput): void {
  const { config, tasks, arms } = input;
  if (tasks.length === 0) throw new RangeError('tasks must not be empty');
  if (new Set(tasks).size !== tasks.length) throw new RangeError('task ids must be unique');
  if (arms.length !== 2) throw new RangeError('a confirmatory contrast has exactly two arms');
  if (new Set(arms.map((arm) => arm.id)).size !== arms.length) {
    throw new RangeError('arm ids must be baseline and treatment, one of each');
  }
  const ids = arms.map((arm) => arm.id);
  if (!ids.includes('baseline') || !ids.includes('treatment')) {
    throw new RangeError('arm ids must be baseline and treatment, one of each');
  }
  if (!(config.alpha > 0 && config.alpha < 1)) throw new RangeError('alpha must lie in (0, 1)');
  if (!(config.baselineDriftLimitPp >= 0)) throw new RangeError('drift limit must not be negative');
  if (!(config.maxDiscordance > 0 && config.maxDiscordance <= 1)) {
    throw new RangeError('discordance limit must lie in (0, 1]');
  }
  if (!(config.ceilingCny > 0) || !(config.ceilingCalls > 0)) {
    throw new RangeError('the registered ceiling must be positive on both cost and calls');
  }
  const taskSet = new Set(tasks);
  for (const arm of arms) {
    if (arm.total !== tasks.length) throw new RangeError(`arm ${arm.id} claims ${arm.total} tasks`);
    if (arm.outcomes.length !== tasks.length) {
      throw new RangeError(`arm ${arm.id} has ${arm.outcomes.length} outcomes for ${tasks.length} tasks`);
    }
    if (arm.replay.items !== arm.total) {
      throw new RangeError(`arm ${arm.id} replayed ${arm.replay.items} of ${arm.total} items`);
    }
    if (arm.replay.mismatches < 0) throw new RangeError(`arm ${arm.id} replay mismatches cannot be negative`);
    if (arm.unscored.length < arm.parseFailures) {
      throw new RangeError(
        `arm ${arm.id} reports ${arm.parseFailures} answer-parse failures but names only ${arm.unscored.length} unscored tasks`,
      );
    }
    for (const id of arm.unscored) {
      if (!taskSet.has(id)) throw new RangeError(`arm ${arm.id} marks ${id} unscored, outside the corpus`);
    }
    let ones = 0;
    for (let index = 0; index < arm.outcomes.length; index += 1) {
      const bit = arm.outcomes[index];
      if (bit === '1') ones += 1;
      else if (bit !== '0') throw new RangeError(`arm ${arm.id} outcomes must be 0 or 1`);
    }
    if (ones !== arm.correct) {
      throw new RangeError(`arm ${arm.id} carries ${ones} correct but totals say ${arm.correct}`);
    }
    const unscored = new Set(arm.unscored);
    tasks.forEach((task, index) => {
      if (unscored.has(task) && arm.outcomes[index] === '1') {
        throw new RangeError(`arm ${arm.id} scores ${task} correct although its verdict was unparsed`);
      }
    });
  }
}

function armOf(arms: readonly LmeConfirmArm[], id: LmeConfirmArmId): LmeConfirmArm {
  return arms.find((arm) => arm.id === id) as LmeConfirmArm;
}

type PairCounts = {
  readonly gains: number;
  readonly losses: number;
  readonly both: number;
  readonly neither: number;
};

function countPair(
  from: string,
  to: string,
  exclude?: ReadonlySet<string>,
  tasks?: readonly string[],
): PairCounts {
  let gains = 0;
  let losses = 0;
  let both = 0;
  let neither = 0;
  for (let index = 0; index < from.length; index += 1) {
    if (exclude !== undefined && tasks !== undefined && exclude.has(tasks[index] as string)) continue;
    const a = from.charCodeAt(index) === 49;
    const b = to.charCodeAt(index) === 49;
    if (a && b) both += 1;
    else if (!a && !b) neither += 1;
    else if (b) gains += 1;
    else losses += 1;
  }
  return { gains, losses, both, neither };
}

/** The paired table of the fresh pair: `gains` are baseline-wrong / treatment-right tasks. */
function pairOf(baseline: LmeConfirmArm, treatment: LmeConfirmArm, pairs: number): LmeConfirmPair {
  const counted = countPair(baseline.outcomes, treatment.outcomes);
  const net = counted.gains - counted.losses;
  const interval = netInterval(counted.gains, counted.losses, pairs);
  return {
    from: 'baseline',
    to: 'treatment',
    pairs,
    gains: counted.gains,
    losses: counted.losses,
    both: counted.both,
    neither: counted.neither,
    net,
    deltaPp: round4((100 * net) / pairs),
    discordance: round4((counted.gains + counted.losses) / pairs),
    mcnemarP: round6(exactMcNemarP(counted.gains, counted.losses)),
    ciLowPp: interval.ciLowPp,
    ciHighPp: interval.ciHighPp,
  };
}

function driftOf(baseline: LmeConfirmArm, treatment: LmeConfirmArm, pairs: number, limitPp: number): LmeConfirmDrift {
  const baselineCommittedPp = round4((100 * baseline.committedCorrect) / pairs);
  const baselineObservedPp = round4((100 * baseline.correct) / pairs);
  const treatmentCommittedPp = round4((100 * treatment.committedCorrect) / pairs);
  const treatmentObservedPp = round4((100 * treatment.correct) / pairs);
  const baselineDriftPp = round4(baselineObservedPp - baselineCommittedPp);
  const treatmentDriftPp = round4(treatmentObservedPp - treatmentCommittedPp);
  return {
    baselineCommittedPp,
    baselineObservedPp,
    baselineDriftPp,
    treatmentCommittedPp,
    treatmentObservedPp,
    treatmentDriftPp,
    limitPp,
    withinLimit: Math.abs(baselineDriftPp) <= limitPp,
  };
}

/** The contrast with every task either arm left without a readable verdict removed; a description, never a test. */
function diagnosticOf(
  baseline: LmeConfirmArm,
  treatment: LmeConfirmArm,
  tasks: readonly string[],
): LmeConfirmDiagnostic {
  const excluded = new Set([...baseline.unscored, ...treatment.unscored]);
  const counted = countPair(baseline.outcomes, treatment.outcomes, excluded, tasks);
  const pairs = tasks.length - excluded.size;
  return {
    excludedTasks: excluded.size,
    baselineUnscored: baseline.unscored.length,
    treatmentUnscored: treatment.unscored.length,
    pairs,
    gains: counted.gains,
    losses: counted.losses,
    deltaPp: pairs === 0 ? 0 : round4((100 * (counted.gains - counted.losses)) / pairs),
    mcnemarP: round6(exactMcNemarP(counted.gains, counted.losses)),
  };
}

function verdictOf(
  pair: LmeConfirmPair,
  gates: LmeConfirmGates,
  drift: LmeConfirmDrift,
  config: LmeConfirmConfig,
): LmeConfirmVerdict {
  if (!gates.replayOk) {
    return { outcome: 'unreadable', claim: false, reason: 'a record failed its replay over the stored replies, so the pair is not readable' };
  }
  if (!gates.ceilingOk) {
    return { outcome: 'unreadable', claim: false, reason: 'the pair spent past the ceiling the registration declared' };
  }
  if (!gates.driftOk) {
    return {
      outcome: 'drift',
      claim: false,
      reason: `the fresh baseline drifted ${drift.baselineDriftPp} pp from the committed arm, beyond the ${drift.limitPp} pp limit`,
    };
  }
  if (!gates.discordanceOk) {
    return {
      outcome: 'variance',
      claim: false,
      reason: `discordance ${pair.discordance} exceeds ${config.maxDiscordance}: a variance finding, not a verdict`,
    };
  }
  if (pair.mcnemarP < config.alpha && pair.deltaPp > 0) {
    return {
      outcome: 'claim',
      claim: true,
      reason: `exact McNemar p ${pair.mcnemarP} is below ${config.alpha} with delta +${pair.deltaPp} pp: the rule claims the contrast`,
    };
  }
  return {
    outcome: 'retire',
    claim: false,
    reason: `exact McNemar p ${pair.mcnemarP} with delta ${pair.deltaPp} pp does not clear p below ${config.alpha} with a positive delta: the rule retires the contrast`,
  };
}

export function buildLmeConfirm(input: LmeConfirmInput): LmeConfirmRecord {
  validate(input);
  const { tasks, config } = input;
  const pairs = tasks.length;
  const baseline = armOf(input.arms, 'baseline');
  const treatment = armOf(input.arms, 'treatment');

  const pair = pairOf(baseline, treatment, pairs);
  const drift = driftOf(baseline, treatment, pairs, config.baselineDriftLimitPp);
  const totalCny = round4(baseline.cny + treatment.cny);
  const calls = baseline.calls + treatment.calls;
  const cost: LmeConfirmCost = {
    baselineCny: baseline.cny,
    treatmentCny: treatment.cny,
    totalCny,
    calls,
    ceilingCny: config.ceilingCny,
    ceilingCalls: config.ceilingCalls,
    withinCeiling: totalCny <= config.ceilingCny && calls <= config.ceilingCalls,
  };
  const gates: LmeConfirmGates = {
    replayOk: replayOf(baseline) && replayOf(treatment),
    driftOk: drift.withinLimit,
    discordanceOk: pair.discordance <= config.maxDiscordance,
    ceilingOk: cost.withinCeiling,
  };
  const arms: LmeConfirmArmSummary[] = [baseline, treatment].map((arm) => ({
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    correct: arm.correct,
    accuracy: round4(arm.correct / pairs),
    cny: arm.cny,
    calls: arm.calls,
    parseFailures: arm.parseFailures,
    replayOk: replayOf(arm),
  }));

  return {
    schema: input.schema,
    metric: LME_CONFIRM_METRIC,
    source: input.source,
    config,
    corpus: { tasks: pairs, arms },
    pair,
    drift,
    cost,
    gates,
    diagnostic: diagnosticOf(baseline, treatment, tasks),
    verdict: verdictOf(pair, gates, drift, config),
    limitations: LIMITATIONS,
  };
}

export function checkLmeConfirm(record: LmeConfirmRecord, input: LmeConfirmInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildLmeConfirm(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function lmeConfirmLines(record: LmeConfirmRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { pair, drift, cost, gates, diagnostic, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, 2 fresh arms`,
    ...record.corpus.arms.map(
      (arm) =>
        `arm ${arm.id}: ${arm.arm} correct ${arm.correct} (${arm.accuracy}), cny ${arm.cny}, calls ${arm.calls}, parseFailures ${arm.parseFailures}, replay ${flag(arm.replayOk)}`,
    ),
    `pair: gains ${pair.gains} losses ${pair.losses} net ${pair.net}, delta ${pair.deltaPp} pp, discordance ${pair.discordance}, p ${pair.mcnemarP}, ci ${pair.ciLowPp}..${pair.ciHighPp} pp`,
    `drift: baseline ${drift.baselineCommittedPp} -> ${drift.baselineObservedPp} (${drift.baselineDriftPp} pp), treatment ${drift.treatmentCommittedPp} -> ${drift.treatmentObservedPp} (${drift.treatmentDriftPp} pp), limit ${drift.limitPp} pp`,
    `cost: ${cost.baselineCny} + ${cost.treatmentCny} = ${cost.totalCny} cny, ${cost.calls} calls; ceiling ${cost.ceilingCny} cny / ${cost.ceilingCalls} calls`,
    `gates: replay ${flag(gates.replayOk)}, drift ${flag(gates.driftOk)}, discordance ${flag(gates.discordanceOk)}, ceiling ${flag(gates.ceilingOk)}`,
    `diagnostic: unscored baseline ${diagnostic.baselineUnscored}, treatment ${diagnostic.treatmentUnscored}, excluded ${diagnostic.excludedTasks} tasks, remaining ${diagnostic.pairs} pairs, gains ${diagnostic.gains} losses ${diagnostic.losses}, delta ${diagnostic.deltaPp} pp, p ${diagnostic.mcnemarP}`,
    `outcome: ${verdict.outcome} — claim ${flag(verdict.claim)}: ${verdict.reason}`,
  ];
}

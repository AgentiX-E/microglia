/**
 * R500 — the next rung of the LongMemEval-S pack-budget ladder, read against its own registration.
 *
 * R496 claimed `cortex-notes-window-stem-time-budget32k` (limit 16 -> 32, maxChars 16,000 ->
 * 32,000) at 415/500 against a fresh baseline, exact McNemar p = 0.007943, +3.8 pp stored and
 * +4.8 pp on the R499 repaired board (421/500). `prereg/R500-longmemeval-budget48k-pair.md` fixed
 * the next rung before either arm ran: both arms fresh through `memory-lanes.yml` in the off-peak
 * band under the R499 judge (thinking off at the 512-token allowance), the claimed 32k preset as
 * the baseline and its doubled twin `cortex-notes-window-stem-time-budget48k` (limit 48, maxChars
 * 48,000) as the treatment, at ceilings of CNY 3.40 and 6.00 (1,100 calls each; pair ceiling CNY
 * 9.40 / 2,200 calls). The rule:
 *
 *   - claim the 48k arm only if exact two-sided McNemar p < 0.05 and delta > 0 on the fresh pair,
 *     retire the rung otherwise with no third run;
 *   - record a drift finding when the fresh baseline moves more than 2.5 pp from the R499 repaired
 *     board (421/500), a variance finding when discordance exceeds 0.15, and an unreadable pair
 *     when a record fails its replay, bills in the peak band or breaks a ceiling;
 *   - refute the shadow's mechanism when at most one `truncated` task becomes `full`, even if the
 *     aggregate delta is positive.
 *
 * The module re-derives the paired table from the per-task correctness, applies that rule in the
 * registered order, and reports beside it the R493 task-class transition table, the per-arm bills
 * and the billing bands. Zero calls.
 */
import { exactMcNemarP, netInterval } from './read-gate-power.js';

export const LME_RUNG_SCHEMA = 'microglia.longmemeval-budget-rung/1';
export const LME_RUNG_METRIC = 'longmemeval-budget-rung@preregistered-next-rung@fresh-pair/1';

import {
  LME_BUDGET_CLASS_CODES,
  LME_BUDGET_CLASSES,
  type LmeBudgetClass,
} from './longmemeval-budget-confirm.js';

const CLASS_BY_CODE: Readonly<Record<string, LmeBudgetClass>> = Object.fromEntries(
  LME_BUDGET_CLASSES.map((taskClass) => [LME_BUDGET_CLASS_CODES[taskClass], taskClass] as const),
);

export type LmeRungConfig = {
  /** Two-sided level the registration fixed for the exact McNemar test. */
  readonly alpha: number;
  /** Distance in points above which the fresh baseline is a drift finding, not a test. */
  readonly baselineDriftLimitPp: number;
  /** Share of discordant pairs above which the round is a variance finding. */
  readonly maxDiscordance: number;
  /** Per-arm CNY ceilings and the call ceiling each arm carries. */
  readonly baselineCeilingCny: number;
  readonly treatmentCeilingCny: number;
  readonly armCeilingCalls: number;
  /** The pair's combined CNY and call ceilings. */
  readonly pairCeilingCny: number;
  readonly pairCeilingCalls: number;
  /** `truncated -> full` conversions the shadow predicted, and the net full-task gain. */
  readonly truncatedToFullGate: number;
  readonly fullNetGainGate: number;
  /** A mechanism that moves no more than this many `truncated` tasks is refuted. */
  readonly mechanismRefuteAtOrBelow: number;
};

export type LmeRungReplay = {
  readonly items: number;
  readonly mismatches: number;
  readonly totalsAgree: boolean;
  readonly verdictsOk: boolean;
};

export type LmeRungArmId = 'baseline' | 'treatment';

export type LmeRungArmBands = {
  readonly peak: number;
  readonly offPeak: number;
};

export type LmeRungArm = {
  readonly id: LmeRungArmId;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  /** Committed arm and accuracy the fresh baseline is compared with for the drift clause (R499 board). */
  readonly committedArm?: string;
  readonly committedCorrect?: number;
  readonly total: number;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
  readonly parseFailures: number;
  /** Task ids whose judged verdict is `unparsed`; each must be scored `0`. */
  readonly unscored: readonly string[];
  /** One character per task in the fixture's task order: `1` where the arm answered right. */
  readonly outcomes: string;
  /** One class code per task from `LME_BUDGET_CLASS_CODES`, in the same task order. */
  readonly taskClasses: string;
  /** Billed turns by band, summed over the arm's answer and judge replies. */
  readonly bands: LmeRungArmBands;
  readonly replay: LmeRungReplay;
};

export type LmeRungInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeRungConfig;
  readonly tasks: readonly string[];
  readonly arms: readonly LmeRungArm[];
};

export type LmeRungArmSummary = {
  readonly id: LmeRungArmId;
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

export type LmeRungPair = {
  readonly from: LmeRungArmId;
  readonly to: LmeRungArmId;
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

export type LmeRungDrift = {
  readonly baselineCommittedPp: number;
  readonly baselineObservedPp: number;
  readonly baselineDriftPp: number;
  readonly limitPp: number;
  readonly withinLimit: boolean;
};

export type LmeRungCost = {
  readonly baselineCny: number;
  readonly treatmentCny: number;
  readonly totalCny: number;
  readonly calls: number;
  readonly baselineCeilingCny: number;
  readonly treatmentCeilingCny: number;
  readonly armCeilingCalls: number;
  readonly pairCeilingCny: number;
  readonly pairCeilingCalls: number;
  readonly withinCeiling: boolean;
};

export type LmeRungBands = {
  readonly baselinePeak: number;
  readonly baselineOffPeak: number;
  readonly treatmentPeak: number;
  readonly treatmentOffPeak: number;
  readonly allOffPeak: boolean;
};

export type LmeBudgetClassCounts = Readonly<Record<LmeBudgetClass, number>>;

export type LmeRungTransition = {
  readonly from: LmeBudgetClass;
  readonly to: LmeBudgetClass;
  readonly count: number;
};

export type LmeRungMechanism = {
  readonly baselineClasses: LmeBudgetClassCounts;
  readonly treatmentClasses: LmeBudgetClassCounts;
  /** Non-zero transitions in `LME_BUDGET_CLASSES` order, baseline class then treatment class. */
  readonly transitions: readonly LmeRungTransition[];
  readonly truncatedToFull: number;
  readonly fullNetGain: number;
  readonly truncatedToFullOk: boolean;
  readonly fullNetGainOk: boolean;
  readonly mismatch: boolean;
  readonly refuted: boolean;
};

export type LmeRungGates = {
  readonly replayOk: boolean;
  readonly bandOk: boolean;
  readonly ceilingOk: boolean;
  readonly driftOk: boolean;
  readonly discordanceOk: boolean;
};

export type LmeRungDiagnostic = {
  readonly excludedTasks: number;
  readonly baselineUnscored: number;
  readonly treatmentUnscored: number;
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
};

export type LmeRungOutcome = 'claim' | 'retire' | 'drift' | 'variance' | 'mechanism_refuted' | 'unreadable';

export type LmeRungVerdict = {
  readonly outcome: LmeRungOutcome;
  readonly claim: boolean;
  readonly mechanismRefuted: boolean;
  readonly reason: string;
};

export type LmeRungRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeRungConfig;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeRungArmSummary[] };
  readonly pair: LmeRungPair;
  readonly drift: LmeRungDrift;
  readonly cost: LmeRungCost;
  readonly bands: LmeRungBands;
  readonly mechanism: LmeRungMechanism;
  readonly gates: LmeRungGates;
  readonly diagnostic: LmeRungDiagnostic;
  readonly verdict: LmeRungVerdict;
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  'The pair is one fresh draw of each arm at temperature 0 with a frozen prompt; a null retires this rung at this n, and the R485 power table bounds what the null excludes.',
  'The lane scores an unparsed answer and an unparsed judge reply as incorrect; the diagnostic block drops every task either arm left without a readable verdict and claims nothing.',
  'Both arms were dispatched fresh so drift between runs cannot fold into the contrast; the drift block compares the baseline with the R499 repaired board (421/500 = 84.2%, R496 stored 415/500) and is the refutation clause the registration set, not a second test.',
  'The judge is pinned to thinking off at the 512-token allowance (R499 measured 49/49 tail resolution and 19/20 control agreement), so the pair cannot inherit the R498 judge tail; the stored baseline (415/500) differs from the repaired reference only by R499\'s seven repaired verdicts.',
  'Task classes are the R493 lexical locus classes re-derived from each record\'s rendered pack with the same locus fixture, so a class is a location of the gold tokens, not a causal attribution.',
  'The transition table is descriptive: the claim rule reads the pair alone, while a mechanism that moves no more than one `truncated` task refutes the shadow under the registration.',
  'No stratum is tested: the whole 500-task split is the unit the registration fixed.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function replayOf(arm: LmeRungArm): boolean {
  return (
    arm.replay.items === arm.total &&
    arm.replay.mismatches === 0 &&
    arm.replay.totalsAgree &&
    arm.replay.verdictsOk
  );
}

function validate(input: LmeRungInput): void {
  const { config, tasks, arms } = input;
  if (tasks.length === 0) throw new RangeError('tasks must not be empty');
  if (new Set(tasks).size !== tasks.length) throw new RangeError('task ids must be unique');
  if (arms.length !== 2) throw new RangeError('a budget pair has exactly two arms');
  const ids = arms.map((arm) => arm.id);
  if (new Set(ids).size !== 2 || !ids.includes('baseline') || !ids.includes('treatment')) {
    throw new RangeError('arm ids must be baseline and treatment, one of each');
  }
  if (!(config.alpha > 0 && config.alpha < 1)) throw new RangeError('alpha must lie in (0, 1)');
  if (!(config.baselineDriftLimitPp >= 0)) throw new RangeError('drift limit must not be negative');
  if (!(config.maxDiscordance > 0 && config.maxDiscordance <= 1)) {
    throw new RangeError('discordance limit must lie in (0, 1]');
  }
  if (!(config.baselineCeilingCny > 0) || !(config.treatmentCeilingCny > 0) || !(config.armCeilingCalls > 0)) {
    throw new RangeError('each arm ceiling must be positive');
  }
  if (!(config.pairCeilingCny > 0) || !(config.pairCeilingCalls > 0)) {
    throw new RangeError('the pair ceiling must be positive on both cost and calls');
  }
  const baseline = armOf(arms, 'baseline');
  if (baseline.committedArm === undefined || baseline.committedCorrect === undefined) {
    throw new RangeError('baseline must name its committed arm and committed correct count');
  }
  const taskSet = new Set(tasks);
  for (const arm of arms) {
    if (arm.total !== tasks.length) throw new RangeError(`arm ${arm.id} claims ${arm.total} tasks`);
    if (arm.outcomes.length !== tasks.length) {
      throw new RangeError(`arm ${arm.id} has ${arm.outcomes.length} outcomes for ${tasks.length} tasks`);
    }
    if (arm.taskClasses.length !== tasks.length) {
      throw new RangeError(`arm ${arm.id} has ${arm.taskClasses.length} task classes for ${tasks.length} tasks`);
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
    if (!(arm.bands.peak >= 0) || !(arm.bands.offPeak >= 0)) {
      throw new RangeError(`arm ${arm.id} band counts cannot be negative`);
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
    for (let index = 0; index < arm.taskClasses.length; index += 1) {
      if (CLASS_BY_CODE[arm.taskClasses[index] as string] === undefined) {
        throw new RangeError(`arm ${arm.id} task class code ${arm.taskClasses[index]} is not a locus class`);
      }
    }
    const unscored = new Set(arm.unscored);
    tasks.forEach((task, index) => {
      if (unscored.has(task) && arm.outcomes[index] === '1') {
        throw new RangeError(`arm ${arm.id} scores ${task} correct although its verdict was unparsed`);
      }
    });
  }
}

function armOf(arms: readonly LmeRungArm[], id: LmeRungArmId): LmeRungArm {
  return arms.find((arm) => arm.id === id) as LmeRungArm;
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

function pairOf(baseline: LmeRungArm, treatment: LmeRungArm, pairs: number): LmeRungPair {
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

function driftOf(baseline: LmeRungArm, pairs: number, limitPp: number): LmeRungDrift {
  const baselineCommittedPp = round4((100 * (baseline.committedCorrect as number)) / pairs);
  const baselineObservedPp = round4((100 * baseline.correct) / pairs);
  const baselineDriftPp = round4(baselineObservedPp - baselineCommittedPp);
  return {
    baselineCommittedPp,
    baselineObservedPp,
    baselineDriftPp,
    limitPp,
    withinLimit: Math.abs(baselineDriftPp) <= limitPp,
  };
}

function costOf(
  baseline: LmeRungArm,
  treatment: LmeRungArm,
  config: LmeRungConfig,
): LmeRungCost {
  const totalCny = round4(baseline.cny + treatment.cny);
  const calls = baseline.calls + treatment.calls;
  const withinCeiling =
    baseline.cny <= config.baselineCeilingCny &&
    treatment.cny <= config.treatmentCeilingCny &&
    baseline.calls <= config.armCeilingCalls &&
    treatment.calls <= config.armCeilingCalls &&
    totalCny <= config.pairCeilingCny &&
    calls <= config.pairCeilingCalls;
  return {
    baselineCny: baseline.cny,
    treatmentCny: treatment.cny,
    totalCny,
    calls,
    baselineCeilingCny: config.baselineCeilingCny,
    treatmentCeilingCny: config.treatmentCeilingCny,
    armCeilingCalls: config.armCeilingCalls,
    pairCeilingCny: config.pairCeilingCny,
    pairCeilingCalls: config.pairCeilingCalls,
    withinCeiling,
  };
}

function bandsOf(baseline: LmeRungArm, treatment: LmeRungArm): LmeRungBands {
  return {
    baselinePeak: baseline.bands.peak,
    baselineOffPeak: baseline.bands.offPeak,
    treatmentPeak: treatment.bands.peak,
    treatmentOffPeak: treatment.bands.offPeak,
    allOffPeak: baseline.bands.peak === 0 && treatment.bands.peak === 0,
  };
}

function emptyClassCounts(): Record<LmeBudgetClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0, full: 0, unscored: 0 };
}

function classAt(encoded: string, index: number): LmeBudgetClass {
  return CLASS_BY_CODE[encoded[index] as string] as LmeBudgetClass;
}

function mechanismOf(
  baseline: LmeRungArm,
  treatment: LmeRungArm,
  config: LmeRungConfig,
): LmeRungMechanism {
  const baselineClasses = emptyClassCounts();
  const treatmentClasses = emptyClassCounts();
  const matrix: Record<LmeBudgetClass, Record<LmeBudgetClass, number>> = {
    truncated: emptyClassCounts(),
    unretGold: emptyClassCounts(),
    unretOther: emptyClassCounts(),
    computed: emptyClassCounts(),
    numeric: emptyClassCounts(),
    full: emptyClassCounts(),
    unscored: emptyClassCounts(),
  };
  let truncatedToFull = 0;
  for (let index = 0; index < baseline.taskClasses.length; index += 1) {
    const from = classAt(baseline.taskClasses, index);
    const to = classAt(treatment.taskClasses, index);
    baselineClasses[from] += 1;
    treatmentClasses[to] += 1;
    matrix[from][to] += 1;
    if (from === 'truncated' && to === 'full') truncatedToFull += 1;
  }
  const transitions: LmeRungTransition[] = [];
  for (const from of LME_BUDGET_CLASSES) {
    for (const to of LME_BUDGET_CLASSES) {
      const count = matrix[from][to];
      if (count > 0) transitions.push({ from, to, count });
    }
  }
  const fullNetGain = treatmentClasses.full - baselineClasses.full;
  const truncatedToFullOk = truncatedToFull >= config.truncatedToFullGate;
  const fullNetGainOk = fullNetGain >= config.fullNetGainGate;
  return {
    baselineClasses,
    treatmentClasses,
    transitions,
    truncatedToFull,
    fullNetGain,
    truncatedToFullOk,
    fullNetGainOk,
    mismatch: !truncatedToFullOk || !fullNetGainOk,
    refuted: truncatedToFull <= config.mechanismRefuteAtOrBelow,
  };
}

function diagnosticOf(
  baseline: LmeRungArm,
  treatment: LmeRungArm,
  tasks: readonly string[],
): LmeRungDiagnostic {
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
  pair: LmeRungPair,
  gates: LmeRungGates,
  drift: LmeRungDrift,
  mechanism: LmeRungMechanism,
  config: LmeRungConfig,
): LmeRungVerdict {
  if (!gates.replayOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      mechanismRefuted: mechanism.refuted,
      reason: 'a record failed its replay over the stored replies, so the pair is not readable',
    };
  }
  if (!gates.bandOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      mechanismRefuted: mechanism.refuted,
      reason: 'a record billed turns in the peak band, so the pair the registration bought was not the one delivered',
    };
  }
  if (!gates.ceilingOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      mechanismRefuted: mechanism.refuted,
      reason: 'the pair spent past a ceiling the registration declared',
    };
  }
  if (!gates.driftOk) {
    return {
      outcome: 'drift',
      claim: false,
      mechanismRefuted: mechanism.refuted,
      reason: `the fresh baseline drifted ${drift.baselineDriftPp} pp from the committed arm, beyond the ${drift.limitPp} pp limit`,
    };
  }
  if (!gates.discordanceOk) {
    return {
      outcome: 'variance',
      claim: false,
      mechanismRefuted: mechanism.refuted,
      reason: `discordance ${pair.discordance} exceeds ${config.maxDiscordance}: a variance finding, not a verdict`,
    };
  }
  if (pair.mcnemarP < config.alpha && pair.deltaPp > 0) {
    if (mechanism.refuted) {
      return {
        outcome: 'mechanism_refuted',
        claim: false,
        mechanismRefuted: true,
        reason: `exact McNemar p ${pair.mcnemarP} with delta +${pair.deltaPp} pp, but only ${mechanism.truncatedToFull} truncated task(s) became full: the shadow's mechanism is refuted and the rule withholds the claim`,
      };
    }
    return {
      outcome: 'claim',
      claim: true,
      mechanismRefuted: false,
      reason: `exact McNemar p ${pair.mcnemarP} is below ${config.alpha} with delta +${pair.deltaPp} pp: the rule claims the budget arm${
        mechanism.mismatch ? ` (mechanism mismatch: ${mechanism.truncatedToFull} truncated->full, net full ${mechanism.fullNetGain})` : ''
      }`,
    };
  }
  return {
    outcome: 'retire',
    claim: false,
    mechanismRefuted: mechanism.refuted,
    reason: `exact McNemar p ${pair.mcnemarP} with delta ${pair.deltaPp} pp does not clear p below ${config.alpha} with a positive delta: the rule retires the budget arm`,
  };
}

export function buildLmeRung(input: LmeRungInput): LmeRungRecord {
  validate(input);
  const { tasks, config } = input;
  const pairs = tasks.length;
  const baseline = armOf(input.arms, 'baseline');
  const treatment = armOf(input.arms, 'treatment');

  const pair = pairOf(baseline, treatment, pairs);
  const drift = driftOf(baseline, pairs, config.baselineDriftLimitPp);
  const cost = costOf(baseline, treatment, config);
  const bands = bandsOf(baseline, treatment);
  const mechanism = mechanismOf(baseline, treatment, config);
  const gates: LmeRungGates = {
    replayOk: replayOf(baseline) && replayOf(treatment),
    bandOk: bands.allOffPeak,
    ceilingOk: cost.withinCeiling,
    driftOk: drift.withinLimit,
    discordanceOk: pair.discordance <= config.maxDiscordance,
  };
  const arms: LmeRungArmSummary[] = [baseline, treatment].map((arm) => ({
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
    metric: LME_RUNG_METRIC,
    source: input.source,
    config,
    corpus: { tasks: pairs, arms },
    pair,
    drift,
    cost,
    bands,
    mechanism,
    gates,
    diagnostic: diagnosticOf(baseline, treatment, tasks),
    verdict: verdictOf(pair, gates, drift, mechanism, config),
    limitations: LIMITATIONS,
  };
}

export function checkLmeRung(record: LmeRungRecord, input: LmeRungInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildLmeRung(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function lmeRungLines(record: LmeRungRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { pair, drift, cost, bands, mechanism, gates, diagnostic, verdict } = record;
  const classes = (counts: LmeBudgetClassCounts): string =>
    LME_BUDGET_CLASSES.map((taskClass) => `${taskClass} ${counts[taskClass]}`).join(', ');
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, 2 fresh arms`,
    ...record.corpus.arms.map(
      (arm) =>
        `arm ${arm.id}: ${arm.arm} correct ${arm.correct} (${arm.accuracy}), cny ${arm.cny}, calls ${arm.calls}, parseFailures ${arm.parseFailures}, replay ${flag(arm.replayOk)}`,
    ),
    `pair: gains ${pair.gains} losses ${pair.losses} net ${pair.net}, delta ${pair.deltaPp} pp, discordance ${pair.discordance}, p ${pair.mcnemarP}, ci ${pair.ciLowPp}..${pair.ciHighPp} pp`,
    `drift: baseline ${drift.baselineCommittedPp} -> ${drift.baselineObservedPp} (${drift.baselineDriftPp} pp), limit ${drift.limitPp} pp`,
    `cost: ${cost.baselineCny} + ${cost.treatmentCny} = ${cost.totalCny} cny, ${cost.calls} calls; ceilings ${cost.baselineCeilingCny}/${cost.treatmentCeilingCny}/${cost.pairCeilingCny} cny, ${cost.armCeilingCalls}/${cost.armCeilingCalls}/${cost.pairCeilingCalls} calls`,
    `bands: baseline peak ${bands.baselinePeak} offPeak ${bands.baselineOffPeak}, treatment peak ${bands.treatmentPeak} offPeak ${bands.treatmentOffPeak}, allOffPeak ${flag(bands.allOffPeak)}`,
    `mechanism: truncated->full ${mechanism.truncatedToFull}, full net ${mechanism.fullNetGain}; baseline [${classes(mechanism.baselineClasses)}], treatment [${classes(mechanism.treatmentClasses)}]; mismatch ${flag(mechanism.mismatch)}, refuted ${flag(mechanism.refuted)}`,
    `gates: replay ${flag(gates.replayOk)}, band ${flag(gates.bandOk)}, ceiling ${flag(gates.ceilingOk)}, drift ${flag(gates.driftOk)}, discordance ${flag(gates.discordanceOk)}`,
    `diagnostic: unscored baseline ${diagnostic.baselineUnscored}, treatment ${diagnostic.treatmentUnscored}, excluded ${diagnostic.excludedTasks} tasks, remaining ${diagnostic.pairs} pairs, gains ${diagnostic.gains} losses ${diagnostic.losses}, delta ${diagnostic.deltaPp} pp, p ${diagnostic.mcnemarP}`,
    `outcome: ${verdict.outcome} — claim ${flag(verdict.claim)}, mechanismRefuted ${flag(verdict.mechanismRefuted)}: ${verdict.reason}`,
  ];
}

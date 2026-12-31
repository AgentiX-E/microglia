/**
 * R503 — the read-side rehearsal pair, read against its own registration.
 *
 * R502's residual ledger rebuilt the 60 misses of the claimed 48k arm (`cortex-notes-window-stem-
 * time-budget48k`, R500: 440/500 = 88.0%) and put 19 in comprehension and 10 in tokenless answers,
 * the segment a read-side answer policy could at best repair (ceiling 5.8 pp). R501 had retired the
 * write-side levers. `prereg/R503-longmemeval-rehearsal-pair.md` fixed the test before the treatment
 * ran: the claimed 48k record staged as the baseline (same preset, same model, same judge, the
 * plain prompt byte-identical), a fresh `cortex-notes-window-stem-time-budget48k-rehearsal` arm as
 * the treatment (Chain-of-Note: a dated evidence list, then the final `Answer:` line, scored on the
 * final line only), exact two-sided McNemar over the 500 tasks, and the rule:
 *
 *   - claim only when p is below 0.05, delta is at least +1.5 pp, abstention losses do not exceed
 *     abstention gains, treatment parse failures are at most 10, both records replay clean and the
 *     treatment stops at `completed`;
 *   - retire otherwise, keeping the 48k arm as the default and moving the next paid candidate to
 *     the write-side fact index;
 *   - record an unreadable pair when a record fails its replay or the baseline is not its committed
 *     440/500, an incomplete dispatch when an arm did not stop at `completed`, an answer-allowance
 *     finding when the rehearsal spent the token cap, and a refusal-guard finding when refusals
 *     were overturned.
 *
 * The module re-derives the paired table from per-task correctness, applies that rule in the
 * registered order, and reports beside it the abstention block, the R493 class transitions, the
 * per-arm bills and the billing bands. Zero calls.
 */
import { exactMcNemarP, netInterval } from './read-gate-power.js';
import {
  LME_BUDGET_CLASS_CODES,
  LME_BUDGET_CLASSES,
  type LmeBudgetClass,
} from './longmemeval-budget-confirm.js';

export const LME_REHEARSAL_SCHEMA = 'microglia.longmemeval-rehearsal-pair/1';
export const LME_REHEARSAL_METRIC = 'longmemeval-rehearsal-pair@read-side@staged-baseline/1';

const CLASS_BY_CODE: Readonly<Record<string, LmeBudgetClass>> = Object.fromEntries(
  LME_BUDGET_CLASSES.map((taskClass) => [LME_BUDGET_CLASS_CODES[taskClass], taskClass] as const),
);

export type LmeRehearsalConfig = {
  /** Two-sided level the registration fixed for the exact McNemar test. */
  readonly alpha: number;
  /** Net gain in points the registration requires on top of significance. */
  readonly deltaGatePp: number;
  /** Unparsed answers the treatment may leave before the round is an answer-allowance finding. */
  readonly treatmentParseFailureLimit: number;
  /** The staged baseline: preset name, committed correct count and its committed bill. */
  readonly baselineArm: string;
  readonly baselineCorrect: number;
  readonly baselineCny: number;
  readonly treatmentCeilingCny: number;
  readonly treatmentCeilingCalls: number;
  readonly pairCeilingCny: number;
  readonly pairCeilingCalls: number;
};

export type LmeRehearsalReplay = {
  readonly items: number;
  readonly mismatches: number;
  readonly totalsAgree: boolean;
  readonly verdictsOk: boolean;
};

export type LmeRehearsalArmId = 'baseline' | 'treatment';

export type LmeRehearsalBands = {
  readonly peak: number;
  readonly offPeak: number;
};

export type LmeRehearsalArm = {
  readonly id: LmeRehearsalArmId;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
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
  readonly bands: LmeRehearsalBands;
  readonly replay: LmeRehearsalReplay;
};

export type LmeRehearsalInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeRehearsalConfig;
  readonly tasks: readonly string[];
  /** Task ids the dataset marks as abstention; the refusal guard is counted over these only. */
  readonly abstention: readonly string[];
  readonly arms: readonly LmeRehearsalArm[];
};

export type LmeRehearsalPair = {
  readonly from: LmeRehearsalArmId;
  readonly to: LmeRehearsalArmId;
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

export type LmeRehearsalRefusal = {
  readonly tasks: number;
  readonly baselineCorrect: number;
  readonly treatmentCorrect: number;
  readonly gains: number;
  readonly losses: number;
  /** True when abstention losses do not exceed abstention gains. */
  readonly guardOk: boolean;
};

export type LmeRehearsalCost = {
  readonly baselineCny: number;
  readonly treatmentCny: number;
  readonly totalCny: number;
  readonly calls: number;
  readonly treatmentCeilingCny: number;
  readonly treatmentCeilingCalls: number;
  readonly pairCeilingCny: number;
  readonly pairCeilingCalls: number;
  readonly withinCeiling: boolean;
};

export type LmeRehearsalBandReport = {
  readonly baselinePeak: number;
  readonly baselineOffPeak: number;
  readonly treatmentPeak: number;
  readonly treatmentOffPeak: number;
  readonly allOffPeak: boolean;
};

export type LmeRehearsalClassCounts = Readonly<Record<LmeBudgetClass, number>>;

export type LmeRehearsalTransition = {
  readonly from: LmeBudgetClass;
  readonly to: LmeBudgetClass;
  readonly count: number;
};

export type LmeRehearsalMechanism = {
  readonly baselineClasses: LmeRehearsalClassCounts;
  readonly treatmentClasses: LmeRehearsalClassCounts;
  /** Non-zero transitions in `LME_BUDGET_CLASSES` order, baseline class then treatment class. */
  readonly transitions: readonly LmeRehearsalTransition[];
  /** Tasks whose pack class differs between the arms. */
  readonly changedClasses: number;
};

export type LmeRehearsalGates = {
  readonly replayOk: boolean;
  readonly completeOk: boolean;
  readonly baselineOk: boolean;
  readonly bandOk: boolean;
  readonly ceilingOk: boolean;
  readonly parseOk: boolean;
  readonly refusalGuardOk: boolean;
  readonly deltaGateOk: boolean;
  readonly mcnemarOk: boolean;
};

export type LmeRehearsalOutcome =
  | 'claim'
  | 'retire'
  | 'unreadable'
  | 'incomplete'
  | 'answer_allowance'
  | 'refusal_guard';

export type LmeRehearsalVerdict = {
  readonly outcome: LmeRehearsalOutcome;
  readonly claim: boolean;
  readonly reason: string;
};

export type LmeRehearsalArmSummary = {
  readonly id: LmeRehearsalArmId;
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

export type LmeRehearsalRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeRehearsalConfig;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeRehearsalArmSummary[] };
  readonly pair: LmeRehearsalPair;
  readonly refusal: LmeRehearsalRefusal;
  readonly cost: LmeRehearsalCost;
  readonly bands: LmeRehearsalBandReport;
  readonly mechanism: LmeRehearsalMechanism;
  readonly gates: LmeRehearsalGates;
  readonly verdict: LmeRehearsalVerdict;
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  'The baseline is the committed R500 treatment record (same preset, model, fixture and judge) staged rather than re-bought: the plain prompt is byte-identical and the record must replay clean, saving about CNY 3.0 of a second baseline dispatch; a provider drift between the two runs cannot be separated from the mechanism at this design.',
  'The rehearsal style scores only the text after the last line beginning with "Answer:" (the full reply when no such line exists), so a scratchpad that quotes the gold value and answers wrongly is scored wrong; the judge never sees the scratchpad.',
  'The judge is deepseek-flash pinned to thinking off at the 512-token allowance with the ported official LongMemEval prompt; it is recorded as the judge model and is not the official GPT-4o judge.',
  'Task classes are the R493 lexical locus classes re-derived from each record\'s rendered pack with the same locus fixture, so a class is a location of the gold tokens, not a causal attribution.',
  'The refusal guard reads the dataset abstention flag; a non-abstention task answered wrongly is not a refusal loss.',
  'No stratum is tested: the whole 500-task split is the unit the registration fixed.',
  'The pair is one draw of each arm at temperature 0 with a frozen prompt; a null retires the rehearsal at this n.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function armOf(arms: readonly LmeRehearsalArm[], id: LmeRehearsalArmId): LmeRehearsalArm {
  return arms.find((arm) => arm.id === id) as LmeRehearsalArm;
}

function replayOf(arm: LmeRehearsalArm): boolean {
  return (
    arm.replay.items === arm.total &&
    arm.replay.mismatches === 0 &&
    arm.replay.totalsAgree
  );
}

function validate(input: LmeRehearsalInput): void {
  const { config, tasks, abstention, arms } = input;
  if (tasks.length === 0) throw new RangeError('tasks must not be empty');
  if (new Set(tasks).size !== tasks.length) throw new RangeError('task ids must be unique');
  if (arms.length !== 2) throw new RangeError('a rehearsal pair has exactly two arms');
  const ids = arms.map((arm) => arm.id);
  if (new Set(ids).size !== 2 || !ids.includes('baseline') || !ids.includes('treatment')) {
    throw new RangeError('arm ids must be baseline and treatment, one of each');
  }
  if (!(config.alpha > 0 && config.alpha < 1)) throw new RangeError('alpha must lie in (0, 1)');
  if (!(config.deltaGatePp > 0)) throw new RangeError('delta gate must be positive');
  if (!Number.isInteger(config.treatmentParseFailureLimit) || config.treatmentParseFailureLimit < 0) {
    throw new RangeError('treatment parse-failure limit must be a non-negative integer');
  }
  if (config.baselineArm.trim() === '') throw new RangeError('baseline arm must be named');
  if (!Number.isInteger(config.baselineCorrect) || config.baselineCorrect < 0) {
    throw new RangeError('baseline correct count must be a non-negative integer');
  }
  if (!(config.baselineCny > 0)) throw new RangeError('baseline bill must be positive');
  if (!(config.treatmentCeilingCny > 0) || !(config.treatmentCeilingCalls > 0)) {
    throw new RangeError('the treatment ceiling must be positive on cost and calls');
  }
  if (!(config.pairCeilingCny > 0) || !(config.pairCeilingCalls > 0)) {
    throw new RangeError('the pair ceiling must be positive on cost and calls');
  }
  const taskSet = new Set(tasks);
  for (const id of abstention) {
    if (!taskSet.has(id)) throw new RangeError(`abstention task ${id} is outside the corpus`);
  }
  if (new Set(abstention).size !== abstention.length) throw new RangeError('abstention task ids must be unique');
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

type PairCounts = {
  readonly gains: number;
  readonly losses: number;
  readonly both: number;
  readonly neither: number;
};

function countPair(
  from: string,
  to: string,
  keep?: ReadonlySet<number>,
): PairCounts {
  let gains = 0;
  let losses = 0;
  let both = 0;
  let neither = 0;
  for (let index = 0; index < from.length; index += 1) {
    if (keep !== undefined && !keep.has(index)) continue;
    const a = from.charCodeAt(index) === 49;
    const b = to.charCodeAt(index) === 49;
    if (a && b) both += 1;
    else if (!a && !b) neither += 1;
    else if (b) gains += 1;
    else losses += 1;
  }
  return { gains, losses, both, neither };
}

function pairOf(baseline: LmeRehearsalArm, treatment: LmeRehearsalArm, pairs: number): LmeRehearsalPair {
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

function refusalOf(
  baseline: LmeRehearsalArm,
  treatment: LmeRehearsalArm,
  tasks: readonly string[],
  abstention: readonly string[],
): LmeRehearsalRefusal {
  const indexById = new Map(tasks.map((id, index) => [id, index] as const));
  const keep = new Set<number>(abstention.map((id) => indexById.get(id) as number));
  const counted = countPair(baseline.outcomes, treatment.outcomes, keep);
  return {
    tasks: keep.size,
    baselineCorrect: counted.both + counted.losses,
    treatmentCorrect: counted.both + counted.gains,
    gains: counted.gains,
    losses: counted.losses,
    guardOk: counted.losses <= counted.gains,
  };
}

function costOf(
  baseline: LmeRehearsalArm,
  treatment: LmeRehearsalArm,
  config: LmeRehearsalConfig,
): LmeRehearsalCost {
  const totalCny = round4(baseline.cny + treatment.cny);
  const calls = baseline.calls + treatment.calls;
  const withinCeiling =
    treatment.cny <= config.treatmentCeilingCny &&
    treatment.calls <= config.treatmentCeilingCalls &&
    totalCny <= config.pairCeilingCny &&
    calls <= config.pairCeilingCalls;
  return {
    baselineCny: baseline.cny,
    treatmentCny: treatment.cny,
    totalCny,
    calls,
    treatmentCeilingCny: config.treatmentCeilingCny,
    treatmentCeilingCalls: config.treatmentCeilingCalls,
    pairCeilingCny: config.pairCeilingCny,
    pairCeilingCalls: config.pairCeilingCalls,
    withinCeiling,
  };
}

function bandsOf(baseline: LmeRehearsalArm, treatment: LmeRehearsalArm): LmeRehearsalBandReport {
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

function mechanismOf(baseline: LmeRehearsalArm, treatment: LmeRehearsalArm): LmeRehearsalMechanism {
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
  let changedClasses = 0;
  for (let index = 0; index < baseline.taskClasses.length; index += 1) {
    const from = classAt(baseline.taskClasses, index);
    const to = classAt(treatment.taskClasses, index);
    baselineClasses[from] += 1;
    treatmentClasses[to] += 1;
    matrix[from][to] += 1;
    if (from !== to) changedClasses += 1;
  }
  const transitions: LmeRehearsalTransition[] = [];
  for (const from of LME_BUDGET_CLASSES) {
    for (const to of LME_BUDGET_CLASSES) {
      const count = matrix[from][to];
      if (count > 0) transitions.push({ from, to, count });
    }
  }
  return { baselineClasses, treatmentClasses, transitions, changedClasses };
}

function verdictOf(
  pair: LmeRehearsalPair,
  refusal: LmeRehearsalRefusal,
  gates: LmeRehearsalGates,
  config: LmeRehearsalConfig,
): LmeRehearsalVerdict {
  if (!gates.replayOk || !gates.baselineOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      reason: 'a record failed its replay over the stored replies or the baseline is not its registered reading, so the pair is not readable',
    };
  }
  if (!gates.completeOk) {
    return {
      outcome: 'incomplete',
      claim: false,
      reason: 'an arm did not stop at completed with all four gates true, so the round bought an incomplete dispatch',
    };
  }
  if (!gates.bandOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      reason: 'a record billed turns in the peak band, so the pair the registration bought was not the one delivered',
    };
  }
  if (!gates.ceilingOk) {
    return {
      outcome: 'unreadable',
      claim: false,
      reason: 'the pair spent past a ceiling the registration declared',
    };
  }
  if (!gates.parseOk) {
    return {
      outcome: 'answer_allowance',
      claim: false,
      reason: `the treatment left more answers unparsed than the registered limit allows, so the rehearsal may have spent the token cap: no claim is made`,
    };
  }
  if (!gates.refusalGuardOk) {
    return {
      outcome: 'refusal_guard',
      claim: false,
      reason: `abstention losses ${refusal.losses} exceed abstention gains ${refusal.gains}: the rehearsal overturned refusals and the rule refuses the claim`,
    };
  }
  if (gates.mcnemarOk && gates.deltaGateOk) {
    return {
      outcome: 'claim',
      claim: true,
      reason: `exact McNemar p ${pair.mcnemarP} is below ${config.alpha} with delta +${pair.deltaPp} pp at or above the +${config.deltaGatePp} pp gate and the refusal guard holds: the rule claims the rehearsal arm`,
    };
  }
  return {
    outcome: 'retire',
    claim: false,
    reason: `exact McNemar p ${pair.mcnemarP} with delta ${pair.deltaPp} pp does not clear p below ${config.alpha} at or above +${config.deltaGatePp} pp: the rule retires the rehearsal arm`,
  };
}

export function buildLmeRehearsalPair(input: LmeRehearsalInput): LmeRehearsalRecord {
  validate(input);
  const { tasks, abstention, config } = input;
  const pairs = tasks.length;
  const baseline = armOf(input.arms, 'baseline');
  const treatment = armOf(input.arms, 'treatment');

  const pair = pairOf(baseline, treatment, pairs);
  const refusal = refusalOf(baseline, treatment, tasks, abstention);
  const cost = costOf(baseline, treatment, config);
  const bands = bandsOf(baseline, treatment);
  const mechanism = mechanismOf(baseline, treatment);
  const gates: LmeRehearsalGates = {
    replayOk: replayOf(baseline) && replayOf(treatment),
    completeOk: baseline.replay.verdictsOk && treatment.replay.verdictsOk,
    baselineOk: baseline.correct === config.baselineCorrect && baseline.arm === config.baselineArm,
    bandOk: bands.allOffPeak,
    ceilingOk: cost.withinCeiling,
    parseOk: treatment.parseFailures <= config.treatmentParseFailureLimit,
    refusalGuardOk: refusal.guardOk,
    deltaGateOk: pair.deltaPp >= config.deltaGatePp,
    mcnemarOk: pair.mcnemarP < config.alpha,
  };
  const arms: LmeRehearsalArmSummary[] = [baseline, treatment].map((arm) => ({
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
    metric: LME_REHEARSAL_METRIC,
    source: input.source,
    config,
    corpus: { tasks: pairs, arms },
    pair,
    refusal,
    cost,
    bands,
    mechanism,
    gates,
    verdict: verdictOf(pair, refusal, gates, config),
    limitations: LIMITATIONS,
  };
}

export function checkLmeRehearsalPair(record: LmeRehearsalRecord, input: LmeRehearsalInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildLmeRehearsalPair(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function lmeRehearsalPairLines(record: LmeRehearsalRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { pair, refusal, cost, bands, mechanism, gates, verdict } = record;
  const classes = (counts: LmeRehearsalClassCounts): string =>
    LME_BUDGET_CLASSES.map((taskClass) => `${taskClass} ${counts[taskClass]}`).join(', ');
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, baseline staged and treatment fresh`,
    ...record.corpus.arms.map(
      (arm) =>
        `arm ${arm.id}: ${arm.arm} correct ${arm.correct} (${arm.accuracy}), cny ${arm.cny}, calls ${arm.calls}, parseFailures ${arm.parseFailures}, replay ${flag(arm.replayOk)}`,
    ),
    `pair: gains ${pair.gains} losses ${pair.losses} net ${pair.net}, delta ${pair.deltaPp} pp, discordance ${pair.discordance}, p ${pair.mcnemarP}, ci ${pair.ciLowPp}..${pair.ciHighPp} pp`,
    `refusal: ${refusal.tasks} abstention tasks, baseline ${refusal.baselineCorrect}, treatment ${refusal.treatmentCorrect}, gains ${refusal.gains}, losses ${refusal.losses}, guard ${flag(refusal.guardOk)}`,
    `cost: ${cost.baselineCny} + ${cost.treatmentCny} = ${cost.totalCny} cny, ${cost.calls} calls; ceilings treatment ${cost.treatmentCeilingCny} cny/${cost.treatmentCeilingCalls} calls, pair ${cost.pairCeilingCny} cny/${cost.pairCeilingCalls} calls`,
    `bands: baseline peak ${bands.baselinePeak} offPeak ${bands.baselineOffPeak}, treatment peak ${bands.treatmentPeak} offPeak ${bands.treatmentOffPeak}, allOffPeak ${flag(bands.allOffPeak)}`,
    `mechanism: classes changed ${mechanism.changedClasses}; baseline [${classes(mechanism.baselineClasses)}], treatment [${classes(mechanism.treatmentClasses)}], transitions ${mechanism.transitions.map((t) => `${t.from}->${t.to} ${t.count}`).join(', ')}`,
    `gates: replay ${flag(gates.replayOk)}, complete ${flag(gates.completeOk)}, baseline ${flag(gates.baselineOk)}, band ${flag(gates.bandOk)}, ceiling ${flag(gates.ceilingOk)}, parse ${flag(gates.parseOk)}, refusalGuard ${flag(gates.refusalGuardOk)}, deltaGate ${flag(gates.deltaGateOk)}, mcnemar ${flag(gates.mcnemarOk)}`,
    `outcome: ${verdict.outcome} — claim ${flag(verdict.claim)}: ${verdict.reason}`,
  ];
}

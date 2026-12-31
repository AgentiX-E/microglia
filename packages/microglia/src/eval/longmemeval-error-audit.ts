/**
 * R498: what the 85 errors of the claimed LongMemEval-S arm are made of — the judge tail and the
 * harm ledger, at zero calls.
 *
 * R496 claimed `cortex-notes-window-stem-time-budget32k` at 415/500 = 83.0% against a fresh
 * baseline at 396/500 = 79.2% (exact McNemar p = 0.007943), and its five gates passed. Two things
 * in the committed records were not in that report:
 *
 * 1. **The judge tail.** Every answer's judge call ran the model with the endpoint's default
 *    thinking mode and a 512-token completion allowance. On a small, arm-varying set of items the
 *    thinking block consumed the whole allowance and the reply arrived empty; `parseJudgeVerdict`
 *    reads an empty reply as `unparsed`, and a `unparsed` verdict is stored as `correct: false`.
 *    That is a measurement fact, not an answer error, and it is unequal across arms (1 judge-tail
 *    item in the R496 baseline, 7 in the R496 treatment).
 * 2. **The harm side of the pair.** The same budget that gained 33 tasks lost 14: memory that
 *    helped multi-session questions lost single-session and abstention questions. This round
 *    counts that harm (rate, types, classes, how many losses the judge tail itself caused) and
 *    bounds the pair's delta over every resolution of the tail.
 *
 * Inputs are the ten committed 500-task LongMemEval-S records (the eight committed arms of R493
 * plus the R496 fresh pair) and the R493 hash-only locus fixture, which supplies each task's type
 * and its token classification. An earlier round already showed the tail exists (R495's worst-case
 * ceiling priced every judge token); this one measures how many items it holds, whether every
 * tail item is an empty reply at the cap, and what the registered pair result becomes under every
 * extreme resolution of those items. Zero model calls, zero embedder calls, CNY 0.
 *
 * The derived fixture stores per arm counts only and, for the R496 pair, one row per task with
 * counts, verdicts, correctness and pack character lengths — no token text, no session text and
 * no reply text. Every record number is rebuilt from that fixture and checked byte for byte.
 */
import type { LmeLocusTaskClass } from './longmemeval-fact-locus.js';

export const LME_ERROR_AUDIT_SCHEMA = 'microglia.longmemeval-error-audit/1';
export const LME_ERROR_AUDIT_METRIC = 'longmemeval-error-audit@claimed-arm-error-anatomy@committed-arm/1';
export const LME_ERROR_AUDIT_FIXTURE_SCHEMA = 'microglia.longmemeval-error-audit-fixture/1';
/** The judge completion allowance every committed 500-task LongMemEval-S arm ran with. */
export const LME_JUDGE_CAP_TOKENS = 512;

/** The three values a stored judge verdict takes (`unparsed` when no yes/no reply was read). */
export const ERROR_AUDIT_VERDICTS = ['yes', 'no', 'unparsed'] as const;

export type ErrorAuditVerdictValue = (typeof ERROR_AUDIT_VERDICTS)[number];

export type ErrorAuditConfig = {
  /** Share of the claimed arm's tasks sitting in the judge tail at or above which the tail is material. */
  readonly tailShareGate: number;
  /** Pair harm rate (losses / baseline-correct) at or below which the bigger pack's harm is sparse. */
  readonly harmRateLimit: number;
  /** Number of pair losses that are judge-tail items at or above which the tail touched the pair. */
  readonly tailHarmedMinimum: number;
  /** Worst-case pair delta in pp must stay strictly above this floor to survive the tail. */
  readonly deltaFloorPp: number;
};

export type ErrorAuditArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly yes: number;
  readonly no: number;
  readonly unparsed: number;
  /** `unparsed` items whose candidate reply did not parse, so no judge was called. */
  readonly answerUnparsed: number;
  /** `unparsed` items that had a parsed candidate and a judge call that returned no yes/no. */
  readonly judgeTail: number;
  /** True when every judge-tail item has an empty reply and completion tokens equal to the cap. */
  readonly tailAtCap: boolean;
};

export type ErrorAuditRow = {
  readonly id: string;
  readonly type: string;
  readonly baseClass: LmeLocusTaskClass | 'unscored';
  readonly trtClass: LmeLocusTaskClass | 'unscored';
  readonly baseCorrect: boolean;
  readonly trtCorrect: boolean;
  readonly baseVerdict: ErrorAuditVerdictValue;
  readonly trtVerdict: ErrorAuditVerdictValue;
  /** The baseline verdict is a judge tail (unparsed after a judge call). */
  readonly baseTail: boolean;
  /** The treatment verdict is a judge tail (unparsed after a judge call). */
  readonly trtTail: boolean;
  readonly baseChars: number;
  readonly trtChars: number;
};

export type ErrorAuditFixture = {
  readonly schema: string;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly judgeCap: number;
  readonly arms: readonly ErrorAuditArm[];
  /** Arm id of the pair's baseline (the fresh R496 baseline). */
  readonly primary: string;
  /** Arm id of the pair's treatment (the claimed R496 budget arm). */
  readonly treatment: string;
  readonly rows: readonly ErrorAuditRow[];
};

export type ErrorAuditArmSummary = ErrorAuditArm & {
  /** `judgeTail / tasks`, four places. */
  readonly tailShare: number;
  /** Stored accuracy: `yes / tasks`, in pp. */
  readonly accuracyPp: number;
  /** Accuracy if every judge-tail item resolved to `yes`, in pp. */
  readonly accuracyWithTailYesPp: number;
};

export type ErrorAuditJudge = {
  readonly cap: number;
  readonly arms: readonly ErrorAuditArmSummary[];
  readonly totals: {
    readonly arms: number;
    readonly tasks: number;
    readonly yes: number;
    readonly no: number;
    readonly unparsed: number;
    readonly answerUnparsed: number;
    readonly judgeTail: number;
    readonly tailShare: number;
  };
};

export type ErrorAuditPair = {
  readonly primary: string;
  readonly treatment: string;
  readonly baselineCorrect: number;
  readonly treatmentCorrect: number;
  readonly gains: number;
  readonly losses: number;
  readonly net: number;
  readonly deltaPp: number;
  /** Pair losses over baseline-correct tasks. */
  readonly harmRate: number;
  /** Pair gains over baseline-wrong tasks. */
  readonly gainRate: number;
  readonly lossesWithJudgeTail: number;
  readonly gainsWithJudgeTail: number;
  readonly gainsByType: Readonly<Record<string, number>>;
  readonly lossesByType: Readonly<Record<string, number>>;
  readonly gainsByBaseClass: Readonly<Record<string, number>>;
  readonly lossesByBaseClass: Readonly<Record<string, number>>;
  /** Pair delta when the baseline tail all resolves to `yes` and the treatment tail all stays `no`. */
  readonly deltaMinPp: number;
  /** Pair delta when the treatment tail all resolves to `yes` and the baseline tail all stays `no`. */
  readonly deltaMaxPp: number;
};

export type ErrorAuditResidual = {
  readonly errors: number;
  readonly judgeTail: number;
  readonly adjudicated: number;
  readonly byClass: Readonly<Record<string, number>>;
  readonly byType: Readonly<Record<string, number>>;
  readonly tailByType: Readonly<Record<string, number>>;
};

export type ErrorAuditVerdict = {
  readonly tailExists: boolean;
  readonly tailAtCap: boolean;
  readonly tailMaterial: boolean;
  readonly tailHarmedPair: boolean;
  readonly harmSparse: boolean;
  readonly deltaStaysPositive: boolean;
  readonly repairRecommended: boolean;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type ErrorAuditRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: ErrorAuditFixture['dataset'];
  readonly config: ErrorAuditConfig;
  readonly judge: ErrorAuditJudge;
  readonly pair: ErrorAuditPair;
  readonly residual: ErrorAuditResidual;
  readonly verdict: ErrorAuditVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

const ERROR_AUDIT_CONFIG: ErrorAuditConfig = {
  tailShareGate: 0.01,
  harmRateLimit: 0.05,
  tailHarmedMinimum: 1,
  deltaFloorPp: 0,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

function sharePp(part: number, whole: number): number {
  return round2(100 * ratio(part, whole));
}

function share(part: number, whole: number): number {
  return round4(ratio(part, whole));
}

/** Counts of `rows` keyed by `key`, with keys in sorted order so a record is byte-stable. */
function countBy<T>(rows: readonly T[], key: (row: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const name = key(row);
    counts[name] = (counts[name] ?? 0) + 1;
  }
  const sorted: Record<string, number> = {};
  for (const name of Object.keys(counts).sort()) sorted[name] = counts[name] as number;
  return sorted;
}

function assertFixture(fixture: ErrorAuditFixture): void {
  if (fixture.schema !== LME_ERROR_AUDIT_FIXTURE_SCHEMA) throw new RangeError('fixture schema mismatch');
  if (fixture.judgeCap !== LME_JUDGE_CAP_TOKENS) {
    throw new RangeError(`fixture judge cap is not ${LME_JUDGE_CAP_TOKENS}`);
  }
  if (fixture.dataset.tasks < 1) throw new RangeError('fixture scores no tasks');
  if (fixture.arms.length === 0) throw new RangeError('fixture has no arms');
  const ids = new Set(fixture.arms.map((arm) => arm.id));
  if (!ids.has(fixture.primary)) throw new RangeError(`fixture has no primary arm ${fixture.primary}`);
  if (!ids.has(fixture.treatment)) throw new RangeError(`fixture has no treatment arm ${fixture.treatment}`);
  if (fixture.primary === fixture.treatment) throw new RangeError('fixture pair is one arm');
  for (const arm of fixture.arms) {
    if (arm.yes + arm.no + arm.unparsed !== arm.tasks) {
      throw new RangeError(`arm ${arm.id} verdicts do not sum to its tasks`);
    }
    if (arm.answerUnparsed + arm.judgeTail !== arm.unparsed) {
      throw new RangeError(`arm ${arm.id} unparsed split does not sum to its unparsed count`);
    }
  }
  if (fixture.rows.length !== fixture.dataset.tasks) throw new RangeError('rows do not cover every dataset task');
  for (const row of fixture.rows) {
    if (row.baseCorrect !== (row.baseVerdict === 'yes')) {
      throw new RangeError(`row ${row.id} baseline verdict disagrees with correctness`);
    }
    if (row.trtCorrect !== (row.trtVerdict === 'yes')) {
      throw new RangeError(`row ${row.id} treatment verdict disagrees with correctness`);
    }
    if ((row.baseTail && row.baseVerdict !== 'unparsed') || (row.trtTail && row.trtVerdict !== 'unparsed')) {
      throw new RangeError(`row ${row.id} marks a verdict as judge tail although it parsed`);
    }
  }
}

/**
 * Build the R498 error audit from the derived fixture.
 *
 * Every gate compares raw counts against the fixed thresholds; the printed record carries rounded
 * shares next to the counts they come from.
 */
export function buildErrorAudit(
  fixture: ErrorAuditFixture,
  source: { readonly path: string; readonly sha256: string },
): ErrorAuditRecord {
  assertFixture(fixture);
  const arms: ErrorAuditArmSummary[] = fixture.arms.map((arm) => ({
    ...arm,
    tailShare: share(arm.judgeTail, arm.tasks),
    accuracyPp: sharePp(arm.yes, arm.tasks),
    accuracyWithTailYesPp: sharePp(arm.yes + arm.judgeTail, arm.tasks),
  }));
  // `assertFixture` has already proved both ids are present in `arms`.
  const claimed = fixture.arms.find((arm) => arm.id === fixture.treatment) as ErrorAuditArm;
  const primary = fixture.arms.find((arm) => arm.id === fixture.primary) as ErrorAuditArm;
  const rows = fixture.rows;
  const rowBaseYes = rows.filter((row) => row.baseCorrect).length;
  const rowTrtYes = rows.filter((row) => row.trtCorrect).length;
  if (rowBaseYes !== primary.yes || rowTrtYes !== claimed.yes) {
    throw new RangeError('arm block and rows disagree on the pair');
  }

  const totalArms = arms.length;
  const totalTasks = arms.reduce((sum, arm) => sum + arm.tasks, 0);
  const totalJudgeTail = arms.reduce((sum, arm) => sum + arm.judgeTail, 0);
  const totals: ErrorAuditJudge['totals'] = {
    arms: totalArms,
    tasks: totalTasks,
    yes: arms.reduce((sum, arm) => sum + arm.yes, 0),
    no: arms.reduce((sum, arm) => sum + arm.no, 0),
    unparsed: arms.reduce((sum, arm) => sum + arm.unparsed, 0),
    answerUnparsed: arms.reduce((sum, arm) => sum + arm.answerUnparsed, 0),
    judgeTail: totalJudgeTail,
    tailShare: share(totalJudgeTail, totalTasks),
  };

  const gains = rows.filter((row) => !row.baseCorrect && row.trtCorrect);
  const losses = rows.filter((row) => row.baseCorrect && !row.trtCorrect);
  const baselineWrong = rows.length - rowBaseYes;
  const baselineTail = rows.filter((row) => row.baseTail).length;
  const treatmentTail = rows.filter((row) => row.trtTail).length;
  const deltaMinTasks = rowTrtYes - (rowBaseYes + baselineTail);
  const deltaMaxTasks = rowTrtYes + treatmentTail - rowBaseYes;
  const pair: ErrorAuditPair = {
    primary: fixture.primary,
    treatment: fixture.treatment,
    baselineCorrect: rowBaseYes,
    treatmentCorrect: rowTrtYes,
    gains: gains.length,
    losses: losses.length,
    net: gains.length - losses.length,
    deltaPp: sharePp(rowTrtYes - rowBaseYes, rows.length),
    harmRate: share(losses.length, rowBaseYes),
    gainRate: share(gains.length, baselineWrong),
    lossesWithJudgeTail: losses.filter((row) => row.trtTail).length,
    gainsWithJudgeTail: gains.filter((row) => row.trtTail).length,
    gainsByType: countBy(gains, (row) => row.type),
    lossesByType: countBy(losses, (row) => row.type),
    gainsByBaseClass: countBy(gains, (row) => row.baseClass),
    lossesByBaseClass: countBy(losses, (row) => row.baseClass),
    deltaMinPp: sharePp(deltaMinTasks, rows.length),
    deltaMaxPp: sharePp(deltaMaxTasks, rows.length),
  };

  const errors = rows.filter((row) => !row.trtCorrect);
  const tailErrors = errors.filter((row) => row.trtTail);
  const residual: ErrorAuditResidual = {
    errors: errors.length,
    judgeTail: tailErrors.length,
    adjudicated: errors.length - tailErrors.length,
    byClass: countBy(errors, (row) => row.trtClass),
    byType: countBy(errors, (row) => row.type),
    tailByType: countBy(tailErrors, (row) => row.type),
  };

  const config = ERROR_AUDIT_CONFIG;
  const tailShareRaw = ratio(claimed.judgeTail, claimed.tasks);
  const harmRateRaw = ratio(losses.length, rowBaseYes);
  const deltaFloor = 100 * ratio(deltaMinTasks, rows.length);
  const tailExists = totalJudgeTail >= 1;
  const tailAtCap = fixture.arms.every((arm) => arm.tailAtCap);
  const tailMaterial = tailShareRaw >= config.tailShareGate;
  const tailHarmedPair = pair.lossesWithJudgeTail >= config.tailHarmedMinimum;
  const harmSparse = harmRateRaw <= config.harmRateLimit;
  const deltaStaysPositive = deltaFloor > config.deltaFloorPp;
  const verdict: ErrorAuditVerdict = {
    tailExists,
    tailAtCap,
    tailMaterial,
    tailHarmedPair,
    harmSparse,
    deltaStaysPositive,
    repairRecommended: tailExists && tailAtCap && tailMaterial,
    dispatchRecommended: false,
    reason:
      `judge tail ${claimed.judgeTail}/${claimed.tasks} (${share(claimed.judgeTail, claimed.tasks)}) in ${claimed.id}, ` +
      `${totalJudgeTail}/${totalTasks} across ${totalArms} arms, at cap ${tailAtCap}; ` +
      `pair ${primary.id} -> ${claimed.id}: ${rowBaseYes} -> ${rowTrtYes} (${pair.deltaPp} pp), gains ${gains.length} losses ${losses.length} ` +
      `(harm ${share(losses.length, rowBaseYes)} of baseline-correct, gain ${share(gains.length, baselineWrong)} of baseline-wrong), ` +
      `${pair.lossesWithJudgeTail} losses are judge tail, delta bounds ${pair.deltaMinPp}..${pair.deltaMaxPp} pp; no paid arm dispatched`,
  };

  return {
    schema: LME_ERROR_AUDIT_SCHEMA,
    metric: LME_ERROR_AUDIT_METRIC,
    source,
    dataset: fixture.dataset,
    config,
    judge: { cap: fixture.judgeCap, arms, totals },
    pair,
    residual,
    verdict,
    limitations: [
      'The registration was written before the record was built; the thresholds and every flag are descriptive counts, not a probability claim.',
      'A judge-tail item is one whose candidate parsed and whose judge reply was `unparsed`; the tail bound assumes such an item could have been `yes` and does not re-ask the judge.',
      'The delta bounds resolve the tail in the worst and best direction for the treatment; they do not change the recorded verdict or the stored pair.',
      'Answer-unparsed items (candidate reply did not parse, judge never called) are not part of the tail and are counted wrong, as the harness records them.',
      'Pack character lengths are the rendered pack lengths stored in the pair records; they are reported by type only as counts, not as effect estimates.',
      'The ten arms share one fixture, one model and one judge prompt; nothing here speaks to another lane or another judge.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

export function checkErrorAudit(
  record: ErrorAuditRecord,
  fixture: ErrorAuditFixture,
  source: { readonly path: string; readonly sha256: string },
): void {
  if (record.schema !== LME_ERROR_AUDIT_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildErrorAudit(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function errorAuditLines(record: ErrorAuditRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { judge, pair, residual, verdict } = record;
  const claimed = judge.arms.find((arm) => arm.id === record.pair.treatment) as ErrorAuditArmSummary;
  return [
    `metric: ${record.metric}`,
    `judge: arms ${judge.totals.arms}, tasks ${judge.totals.tasks}, yes ${judge.totals.yes}, unparsed ${judge.totals.unparsed} (judge tail ${judge.totals.judgeTail}, answer ${judge.totals.answerUnparsed}), tail share ${judge.totals.tailShare}`,
    `claimed: ${claimed.id} ${claimed.yes}/${claimed.tasks} (${claimed.accuracyPp}%), judge tail ${claimed.judgeTail} (${claimed.tailShare}, at cap ${flag(claimed.tailAtCap)}), with tail yes ${claimed.accuracyWithTailYesPp}%`,
    `pair: ${pair.primary} -> ${pair.treatment}: ${pair.baselineCorrect} -> ${pair.treatmentCorrect} (${pair.deltaPp} pp), gains ${pair.gains}, losses ${pair.losses}, harm ${pair.harmRate} gain ${pair.gainRate}, tail losses ${pair.lossesWithJudgeTail}, bounds ${pair.deltaMinPp}..${pair.deltaMaxPp} pp`,
    `residual: errors ${residual.errors} = judge tail ${residual.judgeTail} + adjudicated ${residual.adjudicated}; byClass ${JSON.stringify(residual.byClass)}; tailByType ${JSON.stringify(residual.tailByType)}`,
    `verdict: tailExists ${flag(verdict.tailExists)}, tailAtCap ${flag(verdict.tailAtCap)}, tailMaterial ${flag(verdict.tailMaterial)}, tailHarmedPair ${flag(verdict.tailHarmedPair)}, harmSparse ${flag(verdict.harmSparse)}, deltaStaysPositive ${flag(verdict.deltaStaysPositive)}, repairRecommended ${flag(verdict.repairRecommended)}, dispatch ${flag(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

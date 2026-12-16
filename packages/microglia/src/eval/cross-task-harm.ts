/**
 * Cross-task memory-harm comparability audit (zero-call).
 *
 * Directives #8 and #12 ask whether the negative effect of memory is one thing or many, and whether
 * the programme has learned everything it can from the leading results. R324–R328 decompose the harm
 * on ALFWorld (gain/regression, cross-replicate variance, terminal no-op stalls); R319–R322 and the
 * admission/validity/out-of-sample/ledger projections decompose it on BIRD. Each projection is
 * internally rigorous but they speak different metrics — success@1 on 274 ALFWorld games versus
 * execution accuracy on 1,534 BIRD questions — so no honest reading has placed them side by side.
 *
 * This module does exactly that, and refuses the false comparison while it does. It reads only
 * committed, already-published scalars out of the seven archived artefacts (no model call, no
 * embedding, no new benchmark run) and reorganises them under one vocabulary:
 *
 *  - helps / harms as counts, with the eligible set each was measured against,
 *  - repair-per-break exchange ratio, in both count and rate form, against the 1.0 break-even line,
 *  - the signed net effect with its published interval and whether that interval excludes zero,
 *  - the mechanism class the projection actually established (content-side vs usage-side vs mixed),
 *  - the best published recovery a read-time gate achieved and the ceiling that gate could reach.
 *
 * Two dimensions are declared comparable across tasks (exchange ratio and effect direction), and
 * three are declared NOT comparable (accuracy level, interval width, gate recovery in percentage
 * points), because the tasks, judges and denominators differ. A cross-task verdict is only emitted
 * on the comparable dimensions. The central finding this makes auditable: memory has a *positive*
 * exchange on ALFWorld (many repairs per break) and a *sub-break-even* exchange on BIRD (0.789
 * repairs per break, below both 1.0 and the 1.393 parity hurdle) — the harm is not one mechanism,
 * so a single gate tuned on one task cannot be assumed to transfer.
 *
 * Every number is arithmetic over committed scalars. `check` rebuilds the record byte-for-byte from
 * the same inputs, so a cross-task narrative cannot silently drift from the projections it cites.
 */
import { wilsonInterval } from './reproduction.js';

export const CROSS_TASK_HARM_SCHEMA = 'microglia.cross-task-harm/1';
export const CROSS_TASK_HARM_METRIC = 'cross-task-harm@exchange@success-and-exec@1';

/** Break-even: one repair per break. Below this memory costs more than it returns. */
export const BREAK_EVEN_EXCHANGE = 1;

const Z95 = 1.959963984540054;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function count(value: unknown, label: string): number {
  const v = finite(value, label);
  if (!Number.isInteger(v) || v < 0) throw new RangeError(`${label} must be a non-negative integer`);
  return v;
}

function percent(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < -100 || v > 100) throw new RangeError(`${label} must be a percentage in [-100,100]`);
  return v;
}

export type HarmSource = {
  readonly path: string;
  readonly sha256: string;
};

/** Mechanism class the projection actually established, not an inferred cause. */
export type MechanismClass = 'content-side' | 'usage-side' | 'mixed';

/** How a dimension may be used in a cross-task statement. */
export type Comparability = 'comparable' | 'not-comparable';

export type Interval = {
  readonly lowPct: number;
  readonly highPct: number;
};

export type CrossTaskGate = {
  /** Best published recovery of a read-time gate, in the task's own effect units (pp). */
  readonly bestRecoveryPp: number;
  /** The theoretical ceiling admission/removal could reach, same units. */
  readonly ceilingPp: number;
  /** Whether any registered gate actually cleared its own significance criterion. */
  readonly anyGateClears: boolean;
};

export type TaskInput = {
  readonly task: string;
  readonly metric: string;
  readonly benchmark: string;
  readonly helps: number;
  readonly harms: number;
  /** Eligible set for helps (cases memory could have repaired). */
  readonly repairable: number;
  /** Eligible set for harms (cases memory could have broken). */
  readonly breakable: number;
  /** Published net effect in percentage points, signed. */
  readonly netPp: number;
  readonly netInterval: Interval;
  readonly mechanism: MechanismClass;
  readonly gate: CrossTaskGate;
};

export type CrossTaskHarmInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly HarmSource[];
  readonly tasks: readonly TaskInput[];
};

export type CrossTaskExchange = {
  readonly helps: number;
  readonly harms: number;
  readonly repairable: number;
  readonly breakable: number;
  /** helps / harms; Infinity is encoded as null when harms = 0. */
  readonly countExchange: number | null;
  /** repair rate / break rate, both over their eligible sets. */
  readonly rateExchange: number | null;
  readonly repairRatePct: number;
  readonly breakRatePct: number;
  readonly pays: boolean;
  readonly exchangeInterval: Interval | null;
};

export type TaskReading = {
  readonly task: string;
  readonly metric: string;
  readonly benchmark: string;
  readonly exchange: CrossTaskExchange;
  readonly netPp: number;
  readonly netInterval: Interval;
  /** The published interval excludes zero. */
  readonly netResolves: boolean;
  readonly direction: 'positive' | 'negative' | 'unresolved';
  readonly mechanism: MechanismClass;
  readonly gate: CrossTaskGate;
  /** Recovery as a fraction of the ceiling, clamped to [0,1] when the ceiling is positive. */
  readonly recoveryShare: number;
};

export type Dimension = {
  readonly name: string;
  readonly status: Comparability;
  readonly reason: string;
};

export type CrossTaskHarmRecord = {
  readonly schema: typeof CROSS_TASK_HARM_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly HarmSource[];
  readonly metric: typeof CROSS_TASK_HARM_METRIC;
  readonly breakEvenExchange: typeof BREAK_EVEN_EXCHANGE;
  readonly tasks: readonly TaskReading[];
  readonly dimensions: readonly Dimension[];
  readonly verdict: {
    readonly tasks: number;
    readonly positiveCount: number;
    readonly negativeCount: number;
    readonly exchangeGap: number | null;
    readonly homogeneous: boolean;
  };
  readonly census: {
    readonly tasks: number;
    readonly sources: number;
    readonly helps: number;
    readonly harms: number;
    readonly gatesCleared: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validSources(raw: unknown): HarmSource[] {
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

function validInterval(raw: unknown, label: string): Interval {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${label} is not an object`);
  const record = raw as Record<string, unknown>;
  const low = percent(record.lowPct, `${label}.lowPct`);
  const high = percent(record.highPct, `${label}.highPct`);
  if (low > high) throw new RangeError(`${label}: low exceeds high`);
  return { lowPct: low, highPct: high };
}

function validGate(raw: unknown, label: string): CrossTaskGate {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${label} is not an object`);
  const record = raw as Record<string, unknown>;
  const best = finite(record.bestRecoveryPp, `${label}.bestRecoveryPp`);
  const ceiling = finite(record.ceilingPp, `${label}.ceilingPp`);
  if (ceiling < 0) throw new RangeError(`${label}.ceilingPp must be non-negative`);
  if (typeof record.anyGateClears !== 'boolean') throw new RangeError(`${label}.anyGateClears is not a boolean`);
  return { bestRecoveryPp: best, ceilingPp: ceiling, anyGateClears: record.anyGateClears };
}

function validTask(raw: unknown): TaskInput {
  if (raw === null || typeof raw !== 'object') throw new RangeError('a task is not an object');
  const record = raw as Record<string, unknown>;
  const task = nonEmpty(record.task, 'task');
  const helps = count(record.helps, `${task}.helps`);
  const harms = count(record.harms, `${task}.harms`);
  const repairable = count(record.repairable, `${task}.repairable`);
  const breakable = count(record.breakable, `${task}.breakable`);
  if (helps > repairable) throw new RangeError(`${task}: helps exceed the repairable set`);
  if (harms > breakable) throw new RangeError(`${task}: harms exceed the breakable set`);
  const mechanism = record.mechanism;
  if (mechanism !== 'content-side' && mechanism !== 'usage-side' && mechanism !== 'mixed') {
    throw new RangeError(`${task}: invalid mechanism class`);
  }
  return {
    task,
    metric: nonEmpty(record.metric, `${task}.metric`),
    benchmark: nonEmpty(record.benchmark, `${task}.benchmark`),
    helps,
    harms,
    repairable,
    breakable,
    netPp: percent(record.netPp, `${task}.netPp`),
    netInterval: validInterval(record.netInterval, `${task}.netInterval`),
    mechanism,
    gate: validGate(record.gate, `${task}.gate`),
  };
}

function validTasks(raw: unknown): TaskInput[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('tasks must be a non-empty list');
  const tasks = raw.map(validTask);
  const names = new Set<string>();
  for (const task of tasks) {
    if (names.has(task.task)) throw new RangeError(`duplicate task ${task.task}`);
    names.add(task.task);
  }
  return tasks;
}

/** Ratio helpers: division by zero is represented as null, never Infinity or NaN in the record. */
function ratio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return round4(numerator / denominator);
}

function exchangeOf(task: TaskInput): CrossTaskExchange {
  const repairRatePct = task.repairable === 0 ? 0 : round4((task.helps / task.repairable) * 100);
  const breakRatePct = task.breakable === 0 ? 0 : round4((task.harms / task.breakable) * 100);
  const countExchange = ratio(task.helps, task.harms);
  const rateExchange = ratio(repairRatePct, breakRatePct);
  const pays = countExchange !== null && countExchange >= BREAK_EVEN_EXCHANGE;
  // Wilson interval on helps/(helps+harms) is the exchange ratio's sign proxy: >0.5 means more
  // repairs than breaks. This is descriptive; the count/rate ratios are the published comparison.
  const flips = task.helps + task.harms;
  const exchangeInterval =
    flips === 0
      ? null
      : (() => {
          const ci = wilsonInterval({ accuracy: task.helps / flips, n: flips }, Z95);
          return { lowPct: round4(ci.low * 100), highPct: round4(ci.high * 100) };
        })();
  return {
    helps: task.helps,
    harms: task.harms,
    repairable: task.repairable,
    breakable: task.breakable,
    countExchange,
    rateExchange,
    repairRatePct,
    breakRatePct,
    pays,
    exchangeInterval,
  };
}

function directionOf(interval: Interval): TaskReading['direction'] {
  if (interval.lowPct > 0) return 'positive';
  if (interval.highPct < 0) return 'negative';
  return 'unresolved';
}

function readTask(task: TaskInput): TaskReading {
  const exchange = exchangeOf(task);
  const netResolves = task.netInterval.lowPct > 0 || task.netInterval.highPct < 0;
  const recoveryShare =
    task.gate.ceilingPp === 0 ? 0 : round4(Math.max(0, Math.min(1, task.gate.bestRecoveryPp / task.gate.ceilingPp)));
  return {
    task: task.task,
    metric: task.metric,
    benchmark: task.benchmark,
    exchange,
    netPp: task.netPp,
    netInterval: task.netInterval,
    netResolves,
    direction: directionOf(task.netInterval),
    mechanism: task.mechanism,
    gate: task.gate,
    recoveryShare,
  };
}

function dimensionsOf(): Dimension[] {
  return [
    {
      name: 'exchange ratio',
      status: 'comparable',
      reason: 'helps/harms is a dimensionless count ratio; both tasks publish the underlying flips.',
    },
    {
      name: 'effect direction',
      status: 'comparable',
      reason: 'sign of the paired net effect relative to zero is scale-free across harnesses.',
    },
    {
      name: 'accuracy level',
      status: 'not-comparable',
      reason: 'success@1 on ALFWorld and execution accuracy on BIRD use different judges and denominators.',
    },
    {
      name: 'interval width',
      status: 'not-comparable',
      reason: 'one is a t interval over 7 replicates, the other a clustered interval over 58 databases.',
    },
    {
      name: 'gate recovery (pp)',
      status: 'not-comparable',
      reason: 'percentage points are task-specific; only the recovery/ceiling share is compared.',
    },
  ];
}

export function buildCrossTaskHarm(input: CrossTaskHarmInput): CrossTaskHarmRecord {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const sources = validSources(input.sources);
  const tasks = validTasks(input.tasks).map(readTask);
  const exchanges = tasks.map((task) => task.exchange.countExchange);
  const numeric = exchanges.filter((value): value is number => value !== null);
  let exchangeGap: number | null = null;
  if (numeric.length >= 2) exchangeGap = round4(Math.max(...numeric) - Math.min(...numeric));
  const positiveCount = tasks.filter((task) => task.direction === 'positive').length;
  const negativeCount = tasks.filter((task) => task.direction === 'negative').length;
  const homogeneous = exchangeGap !== null && exchangeGap < BREAK_EVEN_EXCHANGE && positiveCount + negativeCount === tasks.length
    ? positiveCount === tasks.length || negativeCount === tasks.length
    : false;
  const census = {
    tasks: tasks.length,
    sources: sources.length,
    helps: tasks.reduce((sum, task) => sum + task.exchange.helps, 0),
    harms: tasks.reduce((sum, task) => sum + task.exchange.harms, 0),
    gatesCleared: tasks.filter((task) => task.gate.anyGateClears).length,
  };
  return {
    schema: CROSS_TASK_HARM_SCHEMA,
    id,
    command,
    sources,
    metric: CROSS_TASK_HARM_METRIC,
    breakEvenExchange: BREAK_EVEN_EXCHANGE,
    tasks,
    dimensions: dimensionsOf(),
    verdict: {
      tasks: tasks.length,
      positiveCount,
      negativeCount,
      exchangeGap,
      homogeneous,
    },
    census,
    notes: [
      'helps/harms are paired flips: a help is control-fail/memory-win, a harm is control-win/memory-loss.',
      'exchange ratio is repairs per break; 1.0 is break-even, the BIRD parity hurdle is ~1.393.',
      'count exchange uses flip counts; rate exchange divides each by its own eligible set.',
      'Only exchange ratio and effect direction are compared across tasks; see `dimensions`.',
      'A sub-break-even exchange means the memory costs more than it returns on that task.',
    ],
    limitations: [
      'This reorganises already-published scalars; it runs no model, judge or benchmark and adds no new evidence.',
      'ALFWorld success@1 and BIRD execution accuracy are different metrics; no cross-task accuracy rank is claimed.',
      'Mechanism class is the class each projection established, not a cause proven by this audit.',
      'A single gate tuned on one task is not assumed to transfer; recovery shares are descriptive only.',
      'No public leaderboard position or SOTA claim is made by this projection.',
    ],
  };
}

/** Rebuild from the same inputs and refuse a stored narrative that no longer follows them. */
export function checkCrossTaskHarm(record: CrossTaskHarmRecord, input: CrossTaskHarmInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== CROSS_TASK_HARM_SCHEMA) {
    throw new RangeError(`record is not a ${CROSS_TASK_HARM_SCHEMA} record`);
  }
  const fresh = buildCrossTaskHarm(input);
  if (JSON.stringify(fresh) !== JSON.stringify(record)) {
    throw new RangeError(`${input.id}: the cross-task audit does not recompute from its inputs`);
  }
}

/** One census line, one line per task, one line per dimension and a verdict line. */
export function crossTaskHarmLines(record: CrossTaskHarmRecord): readonly string[] {
  const c = record.census;
  const lines: string[] = [
    `[cross-harm] ${record.id} tasks=${String(c.tasks)} sources=${String(c.sources)} ` +
      `helps=${String(c.helps)} harms=${String(c.harms)} gatesCleared=${String(c.gatesCleared)}`,
  ];
  for (const task of record.tasks) {
    const ex = task.exchange;
    const exchange = ex.countExchange === null ? 'n/a' : ex.countExchange.toFixed(4);
    const ci = ex.exchangeInterval
      ? `[${ex.exchangeInterval.lowPct.toFixed(2)}, ${ex.exchangeInterval.highPct.toFixed(2)}]`
      : '[n/a]';
    lines.push(
      `[cross-harm] ${task.task}/${task.benchmark} helps=${String(ex.helps)} harms=${String(ex.harms)} ` +
        `exchange=${exchange} rate=${ex.rateExchange === null ? 'n/a' : ex.rateExchange.toFixed(4)} ` +
        `pays=${String(ex.pays)} flipci=${ci} net=${task.netPp.toFixed(2)}pp ` +
        `ci=[${task.netInterval.lowPct.toFixed(2)}, ${task.netInterval.highPct.toFixed(2)}] ` +
        `dir=${task.direction} mech=${task.mechanism} recovery/ceiling=${task.recoveryShare.toFixed(4)}`,
    );
  }
  for (const dim of record.dimensions) {
    lines.push(`[cross-harm] dim ${dim.name}=${dim.status}`);
  }
  const v = record.verdict;
  lines.push(
    `[cross-harm] verdict tasks=${String(v.tasks)} positive=${String(v.positiveCount)} ` +
      `negative=${String(v.negativeCount)} exchangeGap=${v.exchangeGap === null ? 'n/a' : v.exchangeGap.toFixed(4)} ` +
      `homogeneous=${String(v.homogeneous)}`,
  );
  return lines;
}

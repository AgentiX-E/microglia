/**
 * R502 — what are the residual errors of the claimed 48k arm and what did the budget pair buy and
 * cost? A zero-call LongMemEval-S residual ledger.
 *
 * R500 claimed `cortex-notes-window-stem-time-budget48k` at 440/500 = 88.0% against a fresh
 * `budget32k` baseline at 426/500 = 85.2% (19 gains, 5 losses, exact McNemar p = 0.006611). R501
 * shadowed ten configurations at the claimed arm and retired the next rung (projected +0.58 pp) and
 * both read-side treatments (zero class movement). What neither round recorded is the mechanism of
 * the 60 remaining misses, the anatomy of the 5 losses that the bigger pack cost, or which
 * mechanism a next paid pair should buy.
 *
 * This module derives both from committed bytes only: for both R500 arms it re-derives every task's
 * R493 token class from the committed rendered pack, classifies each task's exclusion reason from
 * the R493 locus fixture, builds the pair ledger (gains, losses, harm rate, gain rate, loss class
 * transitions) and the mechanism ledger of the claimed arm (comprehension, coverage, excluded), and
 * scores three pre-registered mechanism candidates by their target ceiling. No model and no
 * embedder is called and no answer is generated: every figure is a count, a rate or a ceiling.
 *
 * The registration is `prereg/R502-longmemeval-residual-ledger.md`; the ledger never authorises a
 * purchase.
 */
import {
  LME_LOCUS_TASK_CLASSES,
  deriveLocusRows,
  type LmeFactLocusTask,
  type LmeLocusTaskClass,
} from './longmemeval-fact-locus.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from './memory-lane-dispatch.js';

export const LME_RESIDUAL_LEDGER_SCHEMA = 'microglia.longmemeval-residual-ledger/1';
export const LME_RESIDUAL_LEDGER_METRIC = 'longmemeval-residual-ledger@harm-and-ceiling@committed-arm/1';
export const LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA = 'microglia.longmemeval-residual-ledger-fixture/1';

/** Why a task is in the ledger population, in fixed precedence. */
export const RESIDUAL_LEDGER_REASONS = ['abstention', 'preference', 'tokenless', 'answerable'] as const;

export type ResidualLedgerReason = (typeof RESIDUAL_LEDGER_REASONS)[number];

/** The task class a miss can carry: the R493 answerable classes plus the excluded population. */
export type ResidualLedgerClass = LmeLocusTaskClass | 'unscored';

/** The three miss mechanisms, fixed before derivation. */
export const RESIDUAL_LEDGER_MECHANISMS = ['comprehension', 'coverage', 'excluded'] as const;

export type ResidualLedgerMechanism = (typeof RESIDUAL_LEDGER_MECHANISMS)[number];

/** Judge values a stored verdict takes. */
export const RESIDUAL_LEDGER_VERDICTS = ['yes', 'no', 'unparsed'] as const;

export type ResidualLedgerVerdictValue = (typeof RESIDUAL_LEDGER_VERDICTS)[number];

/** The three mechanism candidates, fixed in the registration. */
export const RESIDUAL_LEDGER_CANDIDATES = ['read-rehearsal', 'write-fact-index', 'abstention-policy'] as const;

export type ResidualLedgerCandidateId = (typeof RESIDUAL_LEDGER_CANDIDATES)[number];

export const RESIDUAL_LEDGER_GATES = {
  /** Target ceiling a candidate mechanism needs before its own paid pair is worth registering. */
  ceilingGatePp: 1.5,
  /** Targeted misses at or above which a 500-task paired test can resolve a candidate's effect. */
  segmentGate: 8,
  /** Share of pair losses that are abstention items at or above which the pack overturns refusals. */
  abstentionHarmShareGate: 0.2,
} as const;

export type ResidualLedgerCell = {
  readonly taskClass: ResidualLedgerClass;
  readonly correct: boolean;
  readonly chars: number;
  readonly verdict: ResidualLedgerVerdictValue;
  readonly deterministicCorrect: boolean;
};

export type ResidualLedgerRow = {
  readonly id: string;
  readonly type: string;
  readonly reason: ResidualLedgerReason;
  readonly baseline: ResidualLedgerCell;
  readonly treatment: ResidualLedgerCell;
};

export type ResidualLedgerArm = {
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type ResidualLedgerProvenance = {
  readonly releaseSha256: string;
  readonly locusPath: string;
  readonly locusSha256: string;
  readonly baselinePath: string;
  readonly baselineSha256: string;
  readonly treatmentPath: string;
  readonly treatmentSha256: string;
};

export type ResidualLedgerFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: ResidualLedgerProvenance;
  readonly arms: { readonly baseline: ResidualLedgerArm; readonly treatment: ResidualLedgerArm };
  readonly rows: readonly ResidualLedgerRow[];
};

export type ResidualLedgerSource = { readonly path: string; readonly sha256: string };

export type ResidualLedgerLoss = {
  readonly id: string;
  readonly type: string;
  readonly reason: ResidualLedgerReason;
  readonly fromClass: ResidualLedgerClass;
  readonly toClass: ResidualLedgerClass;
  readonly charsDelta: number;
};

export type ResidualLedgerPair = {
  readonly baselineCorrect: number;
  readonly treatmentCorrect: number;
  readonly gains: number;
  readonly losses: number;
  readonly net: number;
  /** Losses over baseline-correct tasks, in pp. */
  readonly harmRatePp: number;
  /** Gains over baseline-wrong tasks, in pp. */
  readonly gainRatePp: number;
  readonly gainsByType: Readonly<Record<string, number>>;
  readonly lossesByType: Readonly<Record<string, number>>;
  /** Gains whose treatment class equals the baseline class (the pack kept its coverage class). */
  readonly classPreservingGains: number;
  /** Losses whose treatment class equals the baseline class. */
  readonly classPreservingLosses: number;
  readonly lossRows: readonly ResidualLedgerLoss[];
  readonly abstentionLosses: number;
};

export type ResidualLedgerResidual = {
  readonly misses: number;
  readonly byClass: Readonly<Record<ResidualLedgerClass, number>>;
  readonly byReason: Readonly<Record<ResidualLedgerReason, number>>;
  readonly byType: Readonly<Record<string, number>>;
  readonly mechanism: Readonly<Record<ResidualLedgerMechanism, number>>;
  readonly comprehensionByType: Readonly<Record<string, number>>;
  readonly coverageByClass: Readonly<Record<string, number>>;
  readonly deterministicWrong: number;
  readonly judgeOnlyWrong: number;
  readonly answerUnparsed: number;
};

export type ResidualLedgerCandidate = {
  readonly id: ResidualLedgerCandidateId;
  readonly side: 'read' | 'write';
  /** True when the mechanism spends a model call of its own beyond the lane's answer call. */
  readonly extraCall: boolean;
  readonly targetedMisses: number;
  readonly ceilingPp: number;
  readonly qualifies: boolean;
};

export type ResidualLedgerVerdict = {
  readonly comprehension: number;
  readonly coverage: number;
  readonly excluded: number;
  readonly largestMechanism: ResidualLedgerMechanism;
  readonly losses: number;
  readonly gains: number;
  readonly abstentionLosses: number;
  readonly abstentionHarmShare: number;
  readonly memoryOverturnsRefusal: boolean;
  readonly qualifyingCandidates: readonly ResidualLedgerCandidateId[];
  readonly recommended: ResidualLedgerCandidateId | null;
  readonly bestCeilingPp: number;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type ResidualLedgerRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: ResidualLedgerSource;
  readonly dataset: ResidualLedgerFixture['dataset'];
  readonly provenance: ResidualLedgerProvenance;
  readonly arms: ResidualLedgerFixture['arms'];
  readonly pair: ResidualLedgerPair;
  readonly residual: ResidualLedgerResidual;
  readonly candidates: readonly ResidualLedgerCandidate[];
  readonly gates: typeof RESIDUAL_LEDGER_GATES;
  readonly verdict: ResidualLedgerVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function share(part: number, whole: number): number {
  return whole === 0 ? 0 : round2((100 * part) / whole);
}

function fraction(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 10_000) / 10_000;
}

function requireInt(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function requireNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative number`);
  }
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${name} must be a non-empty string`);
  }
  return value;
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

/** The reason a task sits in the ledger population, in the registered precedence. */
export function residualReasonOf(task: LmeFactLocusTask): ResidualLedgerReason {
  if (task.abstention) return 'abstention';
  if (task.type === 'single-session-preference') return 'preference';
  if (task.tokens.length === 0) return 'tokenless';
  return 'answerable';
}

/** The mechanism a miss belongs to: comprehension, coverage or excluded. */
export function residualMechanismOf(taskClass: ResidualLedgerClass): ResidualLedgerMechanism {
  if (taskClass === 'full') return 'comprehension';
  if (taskClass === 'unscored') return 'excluded';
  return 'coverage';
}

type RecordItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct: boolean;
  readonly judgeVerdict: string;
  readonly deterministicCorrect: boolean;
};

function requireRecordItem(value: unknown, name: string): RecordItem {
  const item = requireRecord(value, name);
  requireString(item['id'], `${name}.id`);
  const pack = requireRecord(item['pack'], `${name}.pack`);
  requireString(pack['rendered'], `${name}.pack.rendered`);
  requireBoolean(item['correct'], `${name}.correct`);
  requireBoolean(item['deterministicCorrect'], `${name}.deterministicCorrect`);
  const verdict = item['judgeVerdict'];
  if (typeof verdict !== 'string' || !(RESIDUAL_LEDGER_VERDICTS as readonly string[]).includes(verdict)) {
    throw new RangeError(`${name}.judgeVerdict must be one of ${RESIDUAL_LEDGER_VERDICTS.join('/')}`);
  }
  return item as unknown as RecordItem;
}

function requireLaneItems(record: unknown, name: string, tasks: number): readonly RecordItem[] {
  const value = requireRecord(record, name);
  if (value['schema'] !== MEMORY_LANE_DISPATCH_SCHEMA) {
    throw new RangeError(`${name} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (value['lane'] !== 'longmemeval-s') throw new RangeError(`${name} is not the longmemeval-s lane`);
  const items = value['items'];
  if (!Array.isArray(items) || items.length !== tasks) {
    throw new RangeError(`${name} must carry one item per locus task`);
  }
  return items.map((raw, index) => requireRecordItem(raw, `${name}.items[${index}]`));
}

type LocusValue = {
  readonly tasks: readonly LmeFactLocusTask[];
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
};

function requireLocus(locus: unknown): LocusValue {
  const value = requireRecord(locus, 'locus fixture');
  const tasks = value['tasks'];
  if (!Array.isArray(tasks) || tasks.length === 0) throw new RangeError('locus fixture carries no tasks');
  const dataset = requireRecord(value['dataset'], 'locus fixture dataset');
  requireString(dataset['name'], 'locus fixture dataset.name');
  requireString(dataset['releaseSha256'], 'locus fixture dataset.releaseSha256');
  const count = requireInt(dataset['tasks'], 'locus fixture dataset.tasks');
  if (count !== tasks.length) throw new RangeError('locus fixture dataset.tasks must match its task list');
  return { tasks: tasks as readonly LmeFactLocusTask[], dataset: {
    name: dataset['name'] as string,
    tasks: count,
    releaseSha256: dataset['releaseSha256'] as string,
  } };
}

function requireArm(value: unknown, name: string): ResidualLedgerArm {
  const arm = requireRecord(value, name);
  requireString(arm['arm'], `${name}.arm`);
  requireString(arm['record'], `${name}.record`);
  requireString(arm['sha256'], `${name}.sha256`);
  requireInt(arm['tasks'], `${name}.tasks`);
  requireInt(arm['correct'], `${name}.correct`);
  requireNumber(arm['accuracyPp'], `${name}.accuracyPp`);
  return arm as unknown as ResidualLedgerArm;
}

function armOf(record: unknown, path: string, sha256: string, name: string): ResidualLedgerArm {
  const value = requireRecord(record, name);
  const arm = requireString(value['arm'], `${name}.arm`);
  const totals = requireRecord(value['totals'], `${name}.totals`);
  const tasks = requireInt(totals['tasks'], `${name}.totals.tasks`);
  const correct = requireInt(totals['correct'], `${name}.totals.correct`);
  if (tasks < 1 || correct > tasks) throw new RangeError(`${name} totals are inconsistent`);
  return { arm, record: path, sha256, tasks, correct, accuracyPp: share(correct, tasks) };
}

/**
 * Derive the ledger fixture from the two committed R500 records and the R493 locus fixture. Every
 * arm's task class is re-derived from its committed rendered pack; no replay and no call is made.
 */
export function deriveResidualLedgerFixture(
  baselineRecord: unknown,
  treatmentRecord: unknown,
  locus: unknown,
  provenance: ResidualLedgerProvenance,
): ResidualLedgerFixture {
  const locusValue = requireLocus(locus);
  const tasks = locusValue.tasks;
  const baseItems = requireLaneItems(baselineRecord, 'baseline record', tasks.length);
  const trtItems = requireLaneItems(treatmentRecord, 'treatment record', tasks.length);
  const baseById = new Map(baseItems.map((item) => [item.id, item] as const));
  const trtById = new Map(trtItems.map((item) => [item.id, item] as const));
  for (const task of tasks) {
    if (!baseById.has(task.id) || !trtById.has(task.id)) {
      throw new RangeError(`records have no item for task ${task.id}`);
    }
  }
  const baselineArm = armOf(baselineRecord, provenance.baselinePath, provenance.baselineSha256, 'baseline record');
  const treatmentArm = armOf(treatmentRecord, provenance.treatmentPath, provenance.treatmentSha256, 'treatment record');
  const classesOf = (items: readonly RecordItem[]): Map<string, ResidualLedgerClass> => {
    const rows = deriveLocusRows(
      tasks,
      items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
    );
    return new Map(rows.map((row) => [row.id, row.taskClass as ResidualLedgerClass] as const));
  };
  const baseClasses = classesOf(baseItems);
  const trtClasses = classesOf(trtItems);
  const cellOf = (item: RecordItem, classes: Map<string, ResidualLedgerClass>): ResidualLedgerCell => ({
    taskClass: classes.get(item.id)!,
    correct: item.correct,
    chars: item.pack.rendered.length,
    verdict: item.judgeVerdict as ResidualLedgerVerdictValue,
    deterministicCorrect: item.deterministicCorrect,
  });
  const rows: ResidualLedgerRow[] = tasks.map((task) => ({
    id: task.id,
    type: task.type,
    reason: residualReasonOf(task),
    baseline: cellOf(baseById.get(task.id)!, baseClasses),
    treatment: cellOf(trtById.get(task.id)!, trtClasses),
  }));
  return {
    schema: LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA,
    dataset: locusValue.dataset,
    provenance,
    arms: { baseline: baselineArm, treatment: treatmentArm },
    rows,
  };
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateResidualLedgerFixture(fixture: unknown): ResidualLedgerFixture {
  const value = requireRecord(fixture, 'fixture');
  if (value['schema'] !== LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA) {
    throw new RangeError(`fixture is not a ${LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA} fixture`);
  }
  const dataset = requireRecord(value['dataset'], 'dataset');
  const tasks = requireInt(dataset['tasks'], 'dataset.tasks');
  if (tasks < 1) throw new RangeError('dataset.tasks must be at least 1');
  requireString(dataset['name'], 'dataset.name');
  requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenance = requireRecord(value['provenance'], 'provenance');
  for (const field of [
    'releaseSha256',
    'locusPath',
    'locusSha256',
    'baselinePath',
    'baselineSha256',
    'treatmentPath',
    'treatmentSha256',
  ] as const) {
    requireString(provenance[field], `provenance.${field}`);
  }
  const arms = requireRecord(value['arms'], 'arms');
  requireArm(arms['baseline'], 'arms.baseline');
  requireArm(arms['treatment'], 'arms.treatment');
  const rows = value['rows'];
  if (!Array.isArray(rows) || rows.length !== tasks) {
    throw new RangeError('rows must carry one row per dataset task');
  }
  for (const [index, raw] of rows.entries()) {
    const row = requireRecord(raw, `rows[${index}]`);
    requireString(row['id'], `rows[${index}].id`);
    requireString(row['type'], `rows[${index}].type`);
    const reason = row['reason'];
    if (!(RESIDUAL_LEDGER_REASONS as readonly string[]).includes(String(reason))) {
      throw new RangeError(`rows[${index}].reason is unknown: ${String(reason)}`);
    }
    for (const arm of ['baseline', 'treatment'] as const) {
      const cell = requireRecord(row[arm], `rows[${index}].${arm}`);
      const taskClass = String(cell['taskClass']);
      if (taskClass !== 'unscored' && !(LME_LOCUS_TASK_CLASSES as readonly string[]).includes(taskClass)) {
        throw new RangeError(`rows[${index}].${arm}.taskClass is unknown: ${taskClass}`);
      }
      requireBoolean(cell['correct'], `rows[${index}].${arm}.correct`);
      requireInt(cell['chars'], `rows[${index}].${arm}.chars`);
      requireBoolean(cell['deterministicCorrect'], `rows[${index}].${arm}.deterministicCorrect`);
      const verdict = String(cell['verdict']);
      if (!(RESIDUAL_LEDGER_VERDICTS as readonly string[]).includes(verdict)) {
        throw new RangeError(`rows[${index}].${arm}.verdict is unknown: ${verdict}`);
      }
    }
  }
  return value as unknown as ResidualLedgerFixture;
}

function emptyClasses(): Record<ResidualLedgerClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0, full: 0, unscored: 0 };
}

function emptyReasons(): Record<ResidualLedgerReason, number> {
  return { abstention: 0, preference: 0, tokenless: 0, answerable: 0 };
}

function emptyMechanisms(): Record<ResidualLedgerMechanism, number> {
  return { comprehension: 0, coverage: 0, excluded: 0 };
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function isCoverageClass(taskClass: ResidualLedgerClass): boolean {
  return taskClass !== 'full' && taskClass !== 'unscored';
}

function targetsOf(candidate: ResidualLedgerCandidateId, row: ResidualLedgerRow): boolean {
  const taskClass = row.treatment.taskClass;
  if (candidate === 'read-rehearsal') return taskClass === 'full' || row.reason === 'tokenless';
  if (candidate === 'write-fact-index') return isCoverageClass(taskClass);
  return row.reason === 'abstention' || row.reason === 'preference';
}

const CANDIDATE_SPECS: readonly {
  readonly id: ResidualLedgerCandidateId;
  readonly side: 'read' | 'write';
  readonly extraCall: boolean;
}[] = [
  { id: 'read-rehearsal', side: 'read', extraCall: false },
  { id: 'write-fact-index', side: 'write', extraCall: true },
  { id: 'abstention-policy', side: 'read', extraCall: false },
];

function pickRecommended(candidates: readonly ResidualLedgerCandidate[]): ResidualLedgerCandidate | undefined {
  const qualifying = candidates.filter((candidate) => candidate.qualifies);
  if (qualifying.length === 0) return undefined;
  return [...qualifying].sort((a, b) => {
    if (b.ceilingPp !== a.ceilingPp) return b.ceilingPp - a.ceilingPp;
    if (a.extraCall !== b.extraCall) return Number(a.extraCall) - Number(b.extraCall);
    return RESIDUAL_LEDGER_CANDIDATES.indexOf(a.id) - RESIDUAL_LEDGER_CANDIDATES.indexOf(b.id);
  })[0];
}

/** Rebuild the record from the fixture and its provenance. */
export function buildResidualLedgerRecord(
  fixture: ResidualLedgerFixture,
  source: ResidualLedgerSource,
): ResidualLedgerRecord {
  const rows = fixture.rows;
  const tasks = fixture.dataset.tasks;
  const baselineCorrect = rows.filter((row) => row.baseline.correct).length;
  const treatmentCorrect = rows.filter((row) => row.treatment.correct).length;
  const losses = rows.filter((row) => row.baseline.correct && !row.treatment.correct);
  const gains = rows.filter((row) => !row.baseline.correct && row.treatment.correct);
  const gainsByType: Record<string, number> = {};
  const lossesByType: Record<string, number> = {};
  for (const row of gains) bump(gainsByType, row.type);
  for (const row of losses) bump(lossesByType, row.type);
  const lossRows: ResidualLedgerLoss[] = losses.map((row) => ({
    id: row.id,
    type: row.type,
    reason: row.reason,
    fromClass: row.baseline.taskClass,
    toClass: row.treatment.taskClass,
    charsDelta: row.treatment.chars - row.baseline.chars,
  }));
  const abstentionLosses = losses.filter((row) => row.reason === 'abstention').length;
  const pair: ResidualLedgerPair = {
    baselineCorrect,
    treatmentCorrect,
    gains: gains.length,
    losses: losses.length,
    net: gains.length - losses.length,
    harmRatePp: share(losses.length, baselineCorrect),
    gainRatePp: share(gains.length, tasks - baselineCorrect),
    gainsByType,
    lossesByType,
    classPreservingGains: gains.filter((row) => row.baseline.taskClass === row.treatment.taskClass).length,
    classPreservingLosses: losses.filter((row) => row.baseline.taskClass === row.treatment.taskClass).length,
    lossRows,
    abstentionLosses,
  };
  const misses = rows.filter((row) => !row.treatment.correct);
  const byClass = emptyClasses();
  const byReason = emptyReasons();
  const byType: Record<string, number> = {};
  const mechanism = emptyMechanisms();
  const comprehensionByType: Record<string, number> = {};
  const coverageByClass: Record<string, number> = {};
  let deterministicWrong = 0;
  let judgeOnlyWrong = 0;
  let answerUnparsed = 0;
  for (const row of misses) {
    const taskClass = row.treatment.taskClass;
    byClass[taskClass] += 1;
    byReason[row.reason] += 1;
    bump(byType, row.type);
    const kind = residualMechanismOf(taskClass);
    mechanism[kind] += 1;
    if (kind === 'comprehension') bump(comprehensionByType, row.type);
    if (kind === 'coverage') bump(coverageByClass, taskClass);
    if (row.treatment.verdict === 'unparsed') answerUnparsed += 1;
    else if (row.treatment.deterministicCorrect) judgeOnlyWrong += 1;
    else deterministicWrong += 1;
  }
  const residual: ResidualLedgerResidual = {
    misses: misses.length,
    byClass,
    byReason,
    byType,
    mechanism,
    comprehensionByType,
    coverageByClass,
    deterministicWrong,
    judgeOnlyWrong,
    answerUnparsed,
  };
  const candidates: ResidualLedgerCandidate[] = CANDIDATE_SPECS.map((spec) => {
    const targetedMisses = misses.filter((row) => targetsOf(spec.id, row)).length;
    const ceilingPp = share(targetedMisses, tasks);
    return {
      id: spec.id,
      side: spec.side,
      extraCall: spec.extraCall,
      targetedMisses,
      ceilingPp,
      qualifies:
        ceilingPp >= RESIDUAL_LEDGER_GATES.ceilingGatePp && targetedMisses >= RESIDUAL_LEDGER_GATES.segmentGate,
    };
  });
  const qualifyingCandidates = candidates.filter((candidate) => candidate.qualifies).map((candidate) => candidate.id);
  const recommended = pickRecommended(candidates);
  const largestMechanism = (Object.entries(mechanism) as [ResidualLedgerMechanism, number][]).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return RESIDUAL_LEDGER_MECHANISMS.indexOf(a[0]) - RESIDUAL_LEDGER_MECHANISMS.indexOf(b[0]);
  })[0]![0];
  const abstentionHarmShare = fraction(abstentionLosses, losses.length);
  const memoryOverturnsRefusal = abstentionHarmShare >= RESIDUAL_LEDGER_GATES.abstentionHarmShareGate;
  const candidateText = candidates
    .map((candidate) => `${candidate.id} ${candidate.targetedMisses} targeted (${candidate.ceilingPp} pp) qualifies ${String(candidate.qualifies)}`)
    .join(', ');
  const verdict: ResidualLedgerVerdict = {
    comprehension: mechanism.comprehension,
    coverage: mechanism.coverage,
    excluded: mechanism.excluded,
    largestMechanism,
    losses: losses.length,
    gains: gains.length,
    abstentionLosses,
    abstentionHarmShare,
    memoryOverturnsRefusal,
    qualifyingCandidates,
    recommended: recommended?.id ?? null,
    bestCeilingPp: recommended?.ceilingPp ?? 0,
    dispatchRecommended: false,
    reason: `${misses.length} misses: comprehension ${mechanism.comprehension}, coverage ${mechanism.coverage}, excluded ${mechanism.excluded}; pair gains ${gains.length} / losses ${losses.length} (${abstentionLosses} abstention, harm share ${abstentionHarmShare}); candidates: ${candidateText}; recommended ${recommended?.id ?? 'none'} at ${recommended?.ceilingPp ?? 0} pp (gate +${RESIDUAL_LEDGER_GATES.ceilingGatePp} pp, segment ${RESIDUAL_LEDGER_GATES.segmentGate}); no paid arm dispatched`,
  };
  return {
    schema: LME_RESIDUAL_LEDGER_SCHEMA,
    metric: LME_RESIDUAL_LEDGER_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    arms: fixture.arms,
    pair,
    residual,
    candidates,
    gates: RESIDUAL_LEDGER_GATES,
    verdict,
    limitations: [
      'No answer is generated and no accuracy is measured: every figure is re-derived from the two committed R500 records and the R493 locus fixture, with task classes re-derived from the committed rendered packs.',
      'The pair ledger compares the fresh budget32k baseline with the claimed budget48k treatment of R500; gains and losses are the 24 discordant tasks of that pair and no other arm is compared.',
      'A miss mechanism is one of comprehension (every gold token present), coverage (at least one gold token missing) or excluded (the R493 unscored population of abstention, preference and tokenless answers); a class is a property of the rendered pack, not of the answer.',
      'A candidate ceiling is the share of the 500 tasks that the candidate could at best repair; it is not a projection of its realised gain and no evidence is claimed for its fix rate.',
      'The judge verdicts were produced by the lane judge with thinking off at the 512-token allowance; a deterministic token-overlap hit is not a correctness measurement and the ledger reports it only as a split.',
      'The write-fact-index candidate spends one extraction call per write unit that the ledger does not price; the ceiling is call-free but the mechanism is not.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkResidualLedgerRecord(
  record: ResidualLedgerRecord,
  fixture: ResidualLedgerFixture,
  source: ResidualLedgerSource,
): void {
  if (record.schema !== LME_RESIDUAL_LEDGER_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildResidualLedgerRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** The record's stdout reading: arms, pair, residual, candidates, verdict and cost. */
export function residualLedgerLines(record: ResidualLedgerRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { pair, residual, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `arms: baseline ${record.arms.baseline.arm} ${record.arms.baseline.accuracyPp} pp (${record.arms.baseline.correct}/${record.arms.baseline.tasks}), treatment ${record.arms.treatment.arm} ${record.arms.treatment.accuracyPp} pp (${record.arms.treatment.correct}/${record.arms.treatment.tasks})`,
    `pair: gains ${pair.gains}, losses ${pair.losses}, net ${pair.net}, harm ${pair.harmRatePp} pp, gain ${pair.gainRatePp} pp, class-preserving gains ${pair.classPreservingGains}, losses ${pair.classPreservingLosses}, abstention losses ${pair.abstentionLosses}`,
    `residual: misses ${residual.misses} — comprehension ${verdict.comprehension}, coverage ${verdict.coverage}, excluded ${verdict.excluded} (largest ${verdict.largestMechanism}); excluded reasons tokenless ${residual.byReason.tokenless}, abstention ${residual.byReason.abstention}, preference ${residual.byReason.preference}; judge deterministicWrong ${residual.deterministicWrong}, judgeOnlyWrong ${residual.judgeOnlyWrong}, unparsed ${residual.answerUnparsed}`,
    ...record.candidates.map(
      (candidate) =>
        `candidate ${candidate.id} (${candidate.side}, extraCall ${flag(candidate.extraCall)}): targeted ${candidate.targetedMisses}, ceiling ${candidate.ceilingPp} pp, qualifies ${flag(candidate.qualifies)}`,
    ),
    `verdict: largest ${verdict.largestMechanism}, memoryOverturnsRefusal ${flag(verdict.memoryOverturnsRefusal)} (share ${verdict.abstentionHarmShare}), qualifying ${verdict.qualifyingCandidates.join(',') || 'none'}, recommended ${verdict.recommended ?? 'none'}, dispatch ${flag(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

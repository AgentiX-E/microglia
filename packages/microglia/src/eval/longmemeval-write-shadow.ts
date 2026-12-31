/**
 * R494: does a whole-session write form recover the truncated facts? A zero-call LongMemEval-S
 * shadow of eight write-form configurations on the released 500-task fixture.
 *
 * R493 showed that 64 of 104 answerable tasks with a non-numeric missing gold token have the
 * carrying session visible in the pack and the 1,600-character window cut the token out, and named
 * the write form (store a visible session whole) as the lever, deferring the CNY 5.3237 pair until
 * the arm was specified. Two things are measurable offline before paying, because ingestion,
 * lexical retrieval and rendering are deterministic:
 *
 * 1. whether a whole-session write form actually recovers those tokens without losing `full` tasks
 *    elsewhere (a whole session is long, and the 16,000-character budget may hold only one);
 * 2. if it does not, which term does — a wider window, smaller units, or a larger pack budget.
 *
 * This module replays `ingestion -> lexical search -> renderPackHits` per task in a fresh
 * in-memory cortex store for each configuration, then applies the R493 token classifier to the
 * rendered pack. No model and no embedder is called and answers are not generated, so the round
 * measures gold-token coverage and gold-session visibility only, never accuracy; class accuracies
 * from the committed baseline record are applied to each configuration's task-class distribution as
 * a labelled projection.
 */
import { cortexArmPresetOf, CORTEX_LANE_TASK, CORTEX_WINDOW_CHARS, ingestLaneTask, renderPackHits } from './memory-lane-cortex-arm.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';
import { contentTokens, tokenHash } from './longmemeval-fact-coverage.js';
import {
  LME_LOCUS_TASK_CLASSES,
  LME_LOCUS_TOKEN_CLASSES,
  classifyToken,
  deriveLocusRows,
  taskClassOf,
  type LmeFactLocusTask,
  type LmeLocusTaskClass,
  type LmeLocusTokenClass,
} from './longmemeval-fact-locus.js';
import { evidenceRank, packBullets } from './longmemeval-read-admission.js';

export const LME_WRITE_SHADOW_SCHEMA = 'microglia.longmemeval-write-shadow/1';
export const LME_WRITE_SHADOW_METRIC = 'longmemeval-write-shadow@write-form-coverage@zero-call/1';
export const LME_WRITE_SHADOW_FIXTURE_SCHEMA = 'microglia.longmemeval-write-shadow-fixture/1';

/** The shadow baseline: the R486 preset `cortex-notes-window-stem-time` replayed offline. */
export const WRITE_SHADOW_BASELINE = 'window-1600';

export type WriteShadowGranularity = 'turn' | 'session' | 'window';

export type WriteShadowConfig = {
  readonly name: string;
  readonly granularity: WriteShadowGranularity;
  readonly windowChars: number;
  readonly limit: number;
  readonly maxChars: number;
  /** Existing cortex preset this configuration replays exactly, or null for a probe config. */
  readonly preset: string | null;
};

/**
 * The eight write-form configurations, fixed in the registration.
 *
 * All keep the baseline arm's lexical treatment: stemming on, relative time normalized at
 * ingestion, one fresh in-memory store per task. The baseline and `session-4` replay registered
 * presets bit-for-bit; the rest are probe configurations whose parameters the registration names.
 */
export const WRITE_SHADOW_CONFIGS: readonly WriteShadowConfig[] = [
  { name: 'window-1600', granularity: 'window', windowChars: 1600, limit: 16, maxChars: 16000, preset: 'cortex-notes-window-stem-time' },
  { name: 'window-800-32', granularity: 'window', windowChars: 800, limit: 32, maxChars: 16000, preset: null },
  { name: 'window-3200', granularity: 'window', windowChars: 3200, limit: 16, maxChars: 16000, preset: null },
  { name: 'window-6400', granularity: 'window', windowChars: 6400, limit: 16, maxChars: 16000, preset: null },
  { name: 'turn-32', granularity: 'turn', windowChars: 1600, limit: 32, maxChars: 16000, preset: null },
  { name: 'session-4', granularity: 'session', windowChars: 1600, limit: 4, maxChars: 16000, preset: 'cortex-notes-session-stem-time' },
  { name: 'window-1600-budget32k', granularity: 'window', windowChars: 1600, limit: 32, maxChars: 32000, preset: null },
  { name: 'session-4-budget32k', granularity: 'session', windowChars: 1600, limit: 4, maxChars: 32000, preset: null },
];

export const WRITE_SHADOW_GATES = {
  agreementGate: 0.9,
  recoveryGate: 0.15,
  netFullGate: 0,
  promptRatioGate: 1.8,
} as const;

export const WRITE_SHADOW_COST = {
  baselineArmCny: 2.1665,
  nextPairCny: 5.3237,
} as const;

const WIDER_WINDOWS: readonly string[] = ['window-3200', 'window-6400'];
const SMALLER_UNITS: readonly string[] = ['window-800-32', 'turn-32'];
const BUDGET_CONFIGS: readonly string[] = ['window-1600-budget32k'];

/** Token-class counts in `LME_LOCUS_TOKEN_CLASSES` order. */
export type WriteShadowCounts = readonly [number, number, number, number, number, number];

export type WriteShadowTaskRow = {
  readonly id: string;
  /** False for the R492 unscored population (abstention, rubric preference, tokenless answer). */
  readonly scored: boolean;
  readonly counts: WriteShadowCounts;
  readonly chars: number;
  readonly hits: number;
  readonly units: number;
  /** True when a gold answer session has its `(id)` marker in a rendered bullet. */
  readonly goldVisible: boolean;
};

export type WriteShadowConfigRows = WriteShadowConfig & {
  readonly tasks: readonly WriteShadowTaskRow[];
};

export type WriteShadowBaselineRow = {
  readonly id: string;
  readonly taskClass: LmeLocusTaskClass | 'unscored';
};

export type WriteShadowClassAccuracy = {
  readonly tasks: number;
  readonly accuracyPp: number;
};

export type WriteShadowBaseline = {
  readonly record: string;
  readonly arm: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly scored: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly accuracyByClass: Readonly<Record<LmeLocusTaskClass, WriteShadowClassAccuracy>>;
  readonly rows: readonly WriteShadowBaselineRow[];
};

export type WriteShadowProvenance = {
  readonly releaseSha256: string;
  readonly locusPath: string;
  readonly locusSha256: string;
  readonly baselinePath: string;
  readonly baselineSha256: string;
};

export type WriteShadowFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: WriteShadowProvenance;
  readonly baseline: WriteShadowBaseline;
  readonly configs: readonly WriteShadowConfigRows[];
};

export type WriteShadowSource = { readonly path: string; readonly sha256: string };

export type WriteShadowSummary = {
  readonly name: string;
  readonly granularity: WriteShadowGranularity;
  readonly windowChars: number;
  readonly limit: number;
  readonly maxChars: number;
  readonly preset: string | null;
  readonly meanChars: number;
  readonly meanHits: number;
  readonly meanUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly tokenClasses: Readonly<Record<LmeLocusTokenClass, number>>;
  /** Share of scored gold tokens present in the pack, in pp; zero when no token is scored. */
  readonly coveragePp: number;
  readonly tokenTotal: number;
  readonly taskClasses: Readonly<Record<LmeLocusTaskClass, number>>;
  readonly taskVector: string;
  readonly projectedAccuracyPp: number;
  readonly projectedDeltaPp: number;
  /** Mean pack characters over the baseline's, four places. */
  readonly charsRatio: number;
  readonly baseTruncated: number;
  readonly recoveredTruncated: number;
  readonly recoveryShare: number;
  readonly baseFull: number;
  readonly lostFull: number;
  readonly baseFullKept: number;
  readonly netFull: number;
  readonly qualifies: boolean;
};

export type WriteShadowVerdict = {
  readonly baselineReproduces: boolean;
  readonly writeFormRecovers: boolean;
  readonly writeFormLosesBreadth: boolean;
  readonly widerWindowRecovers: boolean;
  readonly smallerChunksRecover: boolean;
  readonly budgetRecovers: boolean;
  readonly budgetDoublesPrompt: boolean;
  readonly dispatchRecommended: false;
  readonly nextPairCny: number;
  readonly baselineArmCny: number;
  readonly projectedBudgetArmCny: number;
  readonly reason: string;
};

export type WriteShadowRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: WriteShadowSource;
  readonly dataset: WriteShadowFixture['dataset'];
  readonly provenance: WriteShadowProvenance;
  readonly baseline: Omit<WriteShadowBaseline, 'rows'> & {
    readonly agreementPp: number;
    readonly mismatches: number;
  };
  readonly configs: readonly WriteShadowSummary[];
  readonly gates: typeof WRITE_SHADOW_GATES;
  readonly verdict: WriteShadowVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function share(correct: number, tasks: number): number {
  return tasks === 0 ? 0 : round2((100 * correct) / tasks);
}

function fraction(part: number, whole: number): number {
  return whole === 0 ? 0 : round4(part / whole);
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

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

/** A preset-replaying configuration must name an existing preset with the same parameters. */
export function assertWriteShadowConfig(config: WriteShadowConfig): void {
  if (!['turn', 'session', 'window'].includes(config.granularity)) {
    throw new RangeError(`config ${config.name} has unknown granularity ${String(config.granularity)}`);
  }
  if (requireInt(config.windowChars, `config ${config.name}.windowChars`) < 1) {
    throw new RangeError(`config ${config.name}.windowChars must be at least 1`);
  }
  if (requireInt(config.limit, `config ${config.name}.limit`) < 1) {
    throw new RangeError(`config ${config.name}.limit must be at least 1`);
  }
  if (requireInt(config.maxChars, `config ${config.name}.maxChars`) < 1) {
    throw new RangeError(`config ${config.name}.maxChars must be at least 1`);
  }
  if (config.preset === null) return;
  const preset = cortexArmPresetOf(config.preset);
  if (preset === undefined) throw new RangeError(`config ${config.name} names unknown preset ${config.preset}`);
  if (preset.granularity !== config.granularity || preset.limit !== config.limit || preset.maxChars !== config.maxChars) {
    throw new RangeError(`config ${config.name} does not match preset ${config.preset}`);
  }
  if (config.granularity === 'window' && config.windowChars !== CORTEX_WINDOW_CHARS) {
    throw new RangeError(`config ${config.name} does not use the preset window size`);
  }
  if (!isPlainStemTimePreset(preset)) {
    throw new RangeError(`preset ${config.preset} is not a plain stemmed time arm`);
  }
}

/** The preset shape every shadow configuration replays: stemmed, time-normalized, no extra treatment. */
export function isPlainStemTimePreset(preset: {
  readonly stemming?: boolean;
  readonly time?: boolean;
  readonly semantic?: unknown;
  readonly polarityRead?: unknown;
  readonly validityField?: boolean;
  readonly window?: number;
}): boolean {
  return (
    preset.stemming === true &&
    preset.time === true &&
    preset.semantic === undefined &&
    preset.polarityRead === undefined &&
    preset.validityField !== true &&
    preset.window === undefined
  );
}

function emptyTokenClasses(): Record<LmeLocusTokenClass, number> {
  return { present: 0, truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0 };
}

function emptyTaskClasses(): Record<LmeLocusTaskClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0, full: 0 };
}

/** The six token counts of one row, in classifier order. */
function countsOf(row: WriteShadowTaskRow): Record<LmeLocusTokenClass, number> {
  const counts = emptyTokenClasses();
  for (const [index, tokenClass] of LME_LOCUS_TOKEN_CLASSES.entries()) counts[tokenClass] = row.counts[index]!;
  return counts;
}

/** The R493 task class of one row; unscored rows stay unscored. */
export function taskClassOfRow(row: WriteShadowTaskRow): LmeLocusTaskClass | 'unscored' {
  return row.scored ? taskClassOf(countsOf(row)) : 'unscored';
}

/**
 * Replay one task under one configuration in a fresh in-memory store and measure the rendered pack.
 *
 * The answer is never generated: the row carries only the R493 token-class counts, the pack's
 * character length, the hits returned and the bullets admitted, and whether a gold session marker
 * appears in any bullet.
 */
export async function shadowTaskRow(
  task: LmeFactLocusTask,
  laneTask: ReturnType<typeof longMemEvalTasks>[number],
  config: WriteShadowConfig,
): Promise<WriteShadowTaskRow> {
  const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
  await ingestLaneTask(memory, laneTask, config.granularity, true, config.windowChars);
  const hits = await memory.search({
    task: CORTEX_LANE_TASK,
    text: laneTask.question,
    namespace: task.id,
    limit: config.limit,
    stemming: true,
  });
  const pack = renderPackHits(hits, config.maxChars);
  await memory.close();
  const scored = !(task.abstention || task.type === 'single-session-preference' || task.tokens.length === 0);
  let counts: WriteShadowCounts = [0, 0, 0, 0, 0, 0];
  if (scored) {
    const present = new Set(contentTokens(pack.rendered).map(tokenHash));
    const tally = emptyTokenClasses();
    for (const token of task.tokens) {
      tally[classifyToken(token, present, pack.rendered, task.answerSessions)] += 1;
    }
    counts = [tally.present, tally.truncated, tally.unretGold, tally.unretOther, tally.computed, tally.numeric];
  }
  return {
    id: task.id,
    scored,
    counts,
    chars: pack.rendered.length,
    hits: hits.length,
    units: pack.ids.length,
    goldVisible: evidenceRank(packBullets(pack.rendered), task.answerSessions) > 0,
  };
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateWriteShadowFixture(fixture: unknown): WriteShadowFixture {
  const value = requireRecord(fixture, 'fixture');
  if (value['schema'] !== LME_WRITE_SHADOW_FIXTURE_SCHEMA) {
    throw new RangeError(`fixture is not a ${LME_WRITE_SHADOW_FIXTURE_SCHEMA} fixture`);
  }
  const dataset = requireRecord(value['dataset'], 'dataset');
  const tasks = requireInt(dataset['tasks'], 'dataset.tasks');
  if (tasks < 1) throw new RangeError('dataset.tasks must be at least 1');
  requireString(dataset['name'], 'dataset.name');
  requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenance = requireRecord(value['provenance'], 'provenance');
  for (const field of ['releaseSha256', 'locusPath', 'locusSha256', 'baselinePath', 'baselineSha256'] as const) {
    requireString(provenance[field], `provenance.${field}`);
  }
  const baseline = requireRecord(value['baseline'], 'baseline');
  for (const field of ['record', 'arm', 'sha256'] as const) requireString(baseline[field], `baseline.${field}`);
  requireInt(baseline['tasks'], 'baseline.tasks');
  requireInt(baseline['scored'], 'baseline.scored');
  requireInt(baseline['correct'], 'baseline.correct');
  requireNumber(baseline['accuracyPp'], 'baseline.accuracyPp');
  const accuracy = requireRecord(baseline['accuracyByClass'], 'baseline.accuracyByClass');
  for (const taskClass of LME_LOCUS_TASK_CLASSES) {
    const bucket = requireRecord(accuracy[taskClass], `baseline.accuracyByClass.${taskClass}`);
    requireInt(bucket['tasks'], `baseline.accuracyByClass.${taskClass}.tasks`);
    requireNumber(bucket['accuracyPp'], `baseline.accuracyByClass.${taskClass}.accuracyPp`);
  }
  const baselineRows = baseline['rows'];
  if (!Array.isArray(baselineRows) || baselineRows.length !== tasks) {
    throw new RangeError('baseline.rows must carry one row per dataset task');
  }
  for (const [index, raw] of baselineRows.entries()) {
    const row = requireRecord(raw, `baseline.rows[${index}]`);
    requireString(row['id'], `baseline.rows[${index}].id`);
    const taskClass = String(row['taskClass']);
    if (taskClass !== 'unscored' && !(LME_LOCUS_TASK_CLASSES as readonly string[]).includes(taskClass)) {
      throw new RangeError(`baseline.rows[${index}].taskClass is unknown: ${taskClass}`);
    }
  }
  const configs = value['configs'];
  if (!Array.isArray(configs) || configs.length === 0) throw new RangeError('configs must be a non-empty list');
  for (const [index, raw] of configs.entries()) {
    const config = requireRecord(raw, `configs[${index}]`);
    assertWriteShadowConfig(config as unknown as WriteShadowConfig);
    const rows = config['tasks'];
    if (!Array.isArray(rows) || rows.length !== tasks) {
      throw new RangeError(`configs[${index}].tasks must carry one row per dataset task`);
    }
    for (const [rowIndex, rawRow] of rows.entries()) {
      const row = requireRecord(rawRow, `configs[${index}].tasks[${rowIndex}]`);
      requireString(row['id'], `configs[${index}].tasks[${rowIndex}].id`);
      if (typeof row['scored'] !== 'boolean') {
        throw new RangeError(`configs[${index}].tasks[${rowIndex}].scored must be a boolean`);
      }
      if (typeof row['goldVisible'] !== 'boolean') {
        throw new RangeError(`configs[${index}].tasks[${rowIndex}].goldVisible must be a boolean`);
      }
      for (const field of ['chars', 'hits', 'units'] as const) {
        requireInt(row[field], `configs[${index}].tasks[${rowIndex}].${field}`);
      }
      const counts = row['counts'];
      if (!Array.isArray(counts) || counts.length !== LME_LOCUS_TOKEN_CLASSES.length) {
        throw new RangeError(`configs[${index}].tasks[${rowIndex}].counts must list six classes`);
      }
      for (const [countIndex, entry] of counts.entries()) {
        requireInt(entry, `configs[${index}].tasks[${rowIndex}].counts[${countIndex}]`);
      }
    }
  }
  return value as unknown as WriteShadowFixture;
}

/**
 * Derive the shadow fixture from the official LongMemEval-S release, the R493 hash-only locus
 * fixture and the committed R486 baseline record. Not committed by the check command.
 */
export async function deriveWriteShadowFixture(
  fullFixture: unknown,
  locus: unknown,
  baselineRecord: unknown,
  provenance: WriteShadowProvenance,
): Promise<WriteShadowFixture> {
  if (!Array.isArray(fullFixture)) throw new RangeError('longmemeval fixture must be a list of tasks');
  const locusValue = requireRecord(locus, 'locus fixture');
  const locusTasks = locusValue['tasks'];
  if (!Array.isArray(locusTasks) || locusTasks.length === 0) throw new RangeError('locus fixture carries no tasks');
  const recordValue = requireRecord(baselineRecord, 'baseline record');
  const items = recordValue['items'];
  if (!Array.isArray(items) || items.length !== locusTasks.length) {
    throw new RangeError('baseline record must score every locus task');
  }
  const laneTasks = longMemEvalTasks(fullFixture);
  const laneById = new Map(laneTasks.map((task) => [task.id, task] as const));
  const tasks = locusTasks as unknown as LmeFactLocusTask[];
  for (const task of tasks) {
    if (!laneById.has(task.id)) throw new RangeError(`official fixture has no task ${task.id}`);
  }
  const baselineItems = (items as readonly { id: string; pack: { rendered: string }; correct: boolean }[]).map(
    (item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct }),
  );
  const baselineRows = deriveLocusRows(tasks, baselineItems);
  const accuracyByClass = {} as Record<LmeLocusTaskClass, WriteShadowClassAccuracy>;
  let scored = 0;
  let correct = 0;
  for (const taskClass of LME_LOCUS_TASK_CLASSES) {
    const scoped = baselineRows.filter((row) => row.taskClass === taskClass);
    const hits = scoped.filter((row) => row.correct).length;
    accuracyByClass[taskClass] = { tasks: scoped.length, accuracyPp: share(hits, scoped.length) };
  }
  for (const row of baselineRows) {
    if (row.taskClass === 'unscored') continue;
    scored += 1;
    if (row.correct) correct += 1;
  }
  const configs: WriteShadowConfigRows[] = [];
  for (const config of WRITE_SHADOW_CONFIGS) {
    assertWriteShadowConfig(config);
    const rows: WriteShadowTaskRow[] = [];
    for (const task of tasks) {
      const laneTask = laneById.get(task.id)!;
      rows.push(await shadowTaskRow(task, laneTask, config));
    }
    configs.push({ ...config, tasks: rows });
  }
  return {
    schema: LME_WRITE_SHADOW_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: tasks.length,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    baseline: {
      record: provenance.baselinePath,
      arm: requireString(recordValue['arm'], 'baseline record arm'),
      sha256: provenance.baselineSha256,
      tasks: tasks.length,
      scored,
      correct,
      accuracyPp: share(correct, scored),
      accuracyByClass,
      rows: baselineRows.map((row) => ({ id: row.id, taskClass: row.taskClass })),
    },
    configs,
  };
}

type ConfigTally = {
  readonly config: WriteShadowConfig;
  readonly rows: readonly WriteShadowTaskRow[];
  readonly meanChars: number;
  readonly meanHits: number;
  readonly meanUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly tokenClasses: Record<LmeLocusTokenClass, number>;
  readonly coveragePp: number;
  readonly tokenTotal: number;
  readonly taskClasses: Record<LmeLocusTaskClass, number>;
  readonly projectedAccuracyPp: number;
  readonly sumChars: number;
  readonly classes: ReadonlyMap<string, LmeLocusTaskClass | 'unscored'>;
};

function tally(config: WriteShadowConfigRows, baseline: WriteShadowBaseline): ConfigTally {
  const rows = config.tasks;
  const tokenClasses = emptyTokenClasses();
  const taskClasses = emptyTaskClasses();
  const classes = new Map<string, LmeLocusTaskClass | 'unscored'>();
  let sumChars = 0;
  let sumHits = 0;
  let sumUnits = 0;
  let emptyPacks = 0;
  let goldVisible = 0;
  let scored = 0;
  let presentTokens = 0;
  let tokenTotal = 0;
  let projected = 0;
  for (const row of rows) {
    sumChars += row.chars;
    sumHits += row.hits;
    sumUnits += row.units;
    if (row.chars === 0) emptyPacks += 1;
    if (row.goldVisible) goldVisible += 1;
    const taskClass = taskClassOfRow(row);
    classes.set(row.id, taskClass);
    if (taskClass === 'unscored') continue;
    scored += 1;
    const counts = countsOf(row);
    for (const tokenClass of LME_LOCUS_TOKEN_CLASSES) {
      tokenClasses[tokenClass] += counts[tokenClass];
      tokenTotal += counts[tokenClass];
    }
    presentTokens += counts.present;
    taskClasses[taskClass] += 1;
    projected += baseline.accuracyByClass[taskClass].accuracyPp / 100;
  }
  return {
    config,
    rows,
    meanChars: round2(sumChars / rows.length),
    meanHits: round2(sumHits / rows.length),
    meanUnits: round2(sumUnits / rows.length),
    emptyPacks,
    goldVisible,
    tokenClasses,
    coveragePp: share(presentTokens, tokenTotal),
    tokenTotal,
    taskClasses,
    projectedAccuracyPp: scored === 0 ? 0 : round2((100 * projected) / scored),
    sumChars,
    classes,
  };
}

function compareToBase(
  result: ConfigTally,
  base: ConfigTally,
): { readonly recovered: number; readonly lostFull: number; readonly shareRaw: number } {
  let recovered = 0;
  let lostFull = 0;
  for (const row of result.rows) {
    const before = base.classes.get(row.id);
    const after = result.classes.get(row.id);
    if (before === 'truncated' && after === 'full') recovered += 1;
    if (before === 'full' && after !== 'full') lostFull += 1;
  }
  const baseTruncated = base.taskClasses.truncated;
  return { recovered, lostFull, shareRaw: baseTruncated === 0 ? 0 : recovered / baseTruncated };
}

function summarize(config: WriteShadowConfigRows, base: ConfigTally, baseBaselinePp: number, baseline: WriteShadowBaseline): WriteShadowSummary {
  const counted = tally(config, baseline);
  const compared = compareToBase(counted, base);
  const baseTruncated = base.taskClasses.truncated;
  const baseFull = base.taskClasses.full;
  return {
    name: counted.config.name,
    granularity: counted.config.granularity,
    windowChars: counted.config.windowChars,
    limit: counted.config.limit,
    maxChars: counted.config.maxChars,
    preset: counted.config.preset,
    meanChars: counted.meanChars,
    meanHits: counted.meanHits,
    meanUnits: counted.meanUnits,
    emptyPacks: counted.emptyPacks,
    goldVisible: counted.goldVisible,
    tokenClasses: counted.tokenClasses,
    coveragePp: counted.coveragePp,
    tokenTotal: counted.tokenTotal,
    taskClasses: counted.taskClasses,
    taskVector: LME_LOCUS_TASK_CLASSES.map((taskClass) => counted.taskClasses[taskClass]).join('/'),
    projectedAccuracyPp: counted.projectedAccuracyPp,
    projectedDeltaPp: round2(counted.projectedAccuracyPp - baseBaselinePp),
    charsRatio: fraction(counted.sumChars, base.sumChars),
    baseTruncated,
    recoveredTruncated: compared.recovered,
    recoveryShare: fraction(compared.recovered, baseTruncated),
    baseFull,
    lostFull: compared.lostFull,
    baseFullKept: baseFull - compared.lostFull,
    netFull: counted.taskClasses.full - baseFull,
    qualifies:
      compared.shareRaw >= WRITE_SHADOW_GATES.recoveryGate &&
      counted.taskClasses.full - baseFull >= WRITE_SHADOW_GATES.netFullGate,
  };
}

/** Build the record from a validated fixture and the fixture's own path and sha256. */
export function buildWriteShadowRecord(fixture: WriteShadowFixture, source: WriteShadowSource): WriteShadowRecord {
  const configs = fixture.configs;
  const baselineConfig = configs.find((config) => config.name === WRITE_SHADOW_BASELINE);
  if (baselineConfig === undefined) throw new RangeError(`fixture has no baseline config ${WRITE_SHADOW_BASELINE}`);
  const base = tally(baselineConfig, fixture.baseline);
  const baseBaselinePp = base.projectedAccuracyPp;
  const summaries = configs.map((config) => summarize(config, base, baseBaselinePp, fixture.baseline));
  const baselineSummary = summaries.find((summary) => summary.name === WRITE_SHADOW_BASELINE)!;
  let same = 0;
  for (const row of fixture.baseline.rows) {
    if (base.classes.get(row.id) === row.taskClass) same += 1;
  }
  const tasks = fixture.dataset.tasks;
  const configByName = new Map(configs.map((config) => [config.name, config] as const));
  const summaryByName = new Map(summaries.map((summary) => [summary.name, summary] as const));
  const anyQualifies = (names: readonly string[]): boolean =>
    names.some((name) => summaryByName.get(name)?.qualifies === true);
  const sessionNames = summaries
    .filter((summary) => summary.name !== WRITE_SHADOW_BASELINE && configByName.get(summary.name)?.granularity === 'session')
    .map((summary) => summary.name);
  let budgetRatio = 0;
  let budgetName = '';
  for (const name of BUDGET_CONFIGS) {
    const summary = summaryByName.get(name);
    if (summary !== undefined && summary.charsRatio > budgetRatio) {
      budgetRatio = summary.charsRatio;
      budgetName = name;
    }
  }
  const budgetRecovered = budgetName === '' ? 0 : summaryByName.get(budgetName)!.recoveredTruncated;
  const budgetDoublesPrompt = budgetRatio >= WRITE_SHADOW_GATES.promptRatioGate;
  const projectedBudgetArmCny = round2(WRITE_SHADOW_COST.baselineArmCny * budgetRatio);
  const sessionRecovered = sessionNames.length === 0
    ? 'none'
    : sessionNames.map((name) => String(summaryByName.get(name)!.recoveredTruncated)).join('+');
  const sessionNet = sessionNames.length === 0
    ? 'none'
    : sessionNames.map((name) => String(summaryByName.get(name)!.netFull)).join('+');
  const verdict: WriteShadowVerdict = {
    baselineReproduces: same / tasks >= WRITE_SHADOW_GATES.agreementGate,
    writeFormRecovers: anyQualifies(sessionNames),
    writeFormLosesBreadth: sessionNames.some((name) => summaryByName.get(name)!.netFull < 0),
    widerWindowRecovers: anyQualifies(WIDER_WINDOWS),
    smallerChunksRecover: anyQualifies(SMALLER_UNITS),
    budgetRecovers: anyQualifies(BUDGET_CONFIGS),
    budgetDoublesPrompt,
    dispatchRecommended: false,
    nextPairCny: WRITE_SHADOW_COST.nextPairCny,
    baselineArmCny: WRITE_SHADOW_COST.baselineArmCny,
    projectedBudgetArmCny,
    reason: `baseline agreement ${share(same, tasks)} pp (${tasks - same} mismatches), whole-session recovers ${sessionRecovered} of ${baselineSummary.baseTruncated} truncated (net full ${sessionNet}), budget-32k recovers ${budgetRecovered}/${baselineSummary.baseTruncated} at prompt x${budgetRatio}; no paid arm dispatched`,
  };
  return {
    schema: LME_WRITE_SHADOW_SCHEMA,
    metric: LME_WRITE_SHADOW_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    baseline: {
      record: fixture.baseline.record,
      arm: fixture.baseline.arm,
      sha256: fixture.baseline.sha256,
      tasks: fixture.baseline.tasks,
      scored: fixture.baseline.scored,
      correct: fixture.baseline.correct,
      accuracyPp: fixture.baseline.accuracyPp,
      accuracyByClass: fixture.baseline.accuracyByClass,
      agreementPp: share(same, tasks),
      mismatches: tasks - same,
    },
    configs: summaries,
    gates: WRITE_SHADOW_GATES,
    verdict,
    limitations: [
      'The registration was amended after an exploratory shadow of five configurations: the recovery share and the verdict are descriptive, not confirmatory, and no outcome authorises a purchase.',
      'No answer is generated and no accuracy is measured: every figure is gold-token coverage, gold-session visibility, pack size or a projection that applies the committed baseline class accuracies to this configuration task-class distribution.',
      'The shadow ingests and retrieves lexically in a fresh in-memory store per task, while the committed records ran under the lane wave store layout; the baseline agreement line reports how closely the shadow baseline reproduces the committed baseline.',
      'Token class follows the R493 lexical classifier: a token is attributed to every session whose raw text carries it after the R492 tokenizer, and visibility is the R488 marker test.',
      'Only answerable tasks are scored for token classes and projections (abstention ids, rubric-scored preference items and tokenless answers are unscored); pack size and gold visibility cover all 500 tasks.',
      'The budget-32k prompt ratio is a character ratio; the projected arm price multiplies the committed baseline arm cost by it and ignores prompt-cache effects and the judge calls that a real dispatch also pays.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkWriteShadowRecord(record: WriteShadowRecord, fixture: WriteShadowFixture, source: WriteShadowSource): void {
  if (record.schema !== LME_WRITE_SHADOW_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildWriteShadowRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** The record's stdout reading: one line per configuration plus the verdict and the cost line. */
export function writeShadowLines(record: WriteShadowRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const configLine = (summary: WriteShadowSummary): string =>
    `config ${summary.name} (${summary.granularity} windowChars ${summary.windowChars} limit ${summary.limit} maxChars ${summary.maxChars}): chars ${summary.meanChars} (x${summary.charsRatio}), units ${summary.meanUnits}, hits ${summary.meanHits}, empty ${summary.emptyPacks}, goldVisible ${summary.goldVisible}, coverage ${summary.coveragePp} pp, classes ${summary.taskVector}, projected ${summary.projectedAccuracyPp} pp (${summary.projectedDeltaPp} pp), truncated->full ${summary.recoveredTruncated}/${summary.baseTruncated} (${summary.recoveryShare}), netFull ${summary.netFull}`;
  const { verdict } = record;
  return [
    `metric: ${record.metric}`,
    `baseline: ${record.baseline.arm} accuracy ${record.baseline.accuracyPp} pp (${record.baseline.correct}/${record.baseline.scored}), shadow agreement ${record.baseline.agreementPp} pp (${record.baseline.mismatches} mismatches)`,
    ...record.configs.map(configLine),
    `gates: agreement ${record.gates.agreementGate}, recovery ${record.gates.recoveryGate}, netFull ${record.gates.netFullGate}, promptRatio ${record.gates.promptRatioGate}`,
    `verdict: baselineReproduces ${flag(verdict.baselineReproduces)}, writeFormRecovers ${flag(verdict.writeFormRecovers)}, writeFormLosesBreadth ${flag(verdict.writeFormLosesBreadth)}, widerWindowRecovers ${flag(verdict.widerWindowRecovers)}, smallerChunksRecover ${flag(verdict.smallerChunksRecover)}, budgetRecovers ${flag(verdict.budgetRecovers)}, budgetDoublesPrompt ${flag(verdict.budgetDoublesPrompt)}, dispatch ${flag(verdict.dispatchRecommended)} (next pair CNY ${verdict.nextPairCny}, projected budget arm CNY ${verdict.projectedBudgetArmCny}) — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

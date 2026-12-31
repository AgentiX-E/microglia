/**
 * R501 — which lever is left at the claimed 48k rung? A zero-call LongMemEval-S lever shadow.
 *
 * R500 claimed `cortex-notes-window-stem-time-budget48k` (limit 48, maxChars 48,000) at 440/500 =
 * 88.0% against a fresh `budget32k` baseline (426/500), exact McNemar p = 0.006611, +2.8 pp. Its 60
 * remaining errors split into `full` 19 (gold tokens in the pack, answer wrong), `unscored` 19,
 * `truncated` 10, `numeric` 10 and `unretGold` 2. The next rung of the ladder was projected near
 * +0.6 pp before this round existed, and the read-side polarity/validity treatments were measured
 * at the 16k rung, not at 48k.
 *
 * This module replays `ingestion -> lexical search -> pack rendering` per task in a fresh in-memory
 * cortex store for ten configurations at the claimed 48k baseline, applies the R493 token classifier
 * to each rendered pack and projects accuracy by applying the committed R500 record's class
 * accuracies to each configuration's class distribution. No model and no embedder is called and no
 * answer is generated: every figure is coverage, placement, pack size or a labelled projection.
 *
 * A candidate qualifies for a paid pair only when its projected delta clears the registered gate
 * (+1.5 pp), its prompt ratio stays within 1.6 and it loses no `full` tasks net. The registration is
 * `prereg/R501-longmemeval-lever-shadow.md`; the shadow never authorises a purchase.
 */
import { CORTEX_LANE_TASK, cortexArmPresetOf, cortexLanePack, ingestLaneTask } from './memory-lane-cortex-arm.js';
import { longMemEvalTasks, type MemoryLanePack } from './memory-lane-adapters.js';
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

export const LME_LEVER_SHADOW_SCHEMA = 'microglia.longmemeval-lever-shadow/1';
export const LME_LEVER_SHADOW_METRIC = 'longmemeval-lever-shadow@next-lever@zero-call/1';
export const LME_LEVER_SHADOW_FIXTURE_SCHEMA = 'microglia.longmemeval-lever-shadow-fixture/1';

/** The claimed R500 preset replayed as the shadow baseline. */
export const LEVER_SHADOW_BASELINE = 'window-1600-48k';
/** The next budget rung the R500 report deferred. */
export const LEVER_SHADOW_RUNG = 'window-1600-64k';
/** Depth-only probe: the 64-hit limit at the unchanged 48,000-character budget. */
export const LEVER_SHADOW_DEPTH_ONLY = 'window-1600-48k-limit64';
/** The baseline window size; any other window size is a write-form change. */
export const LEVER_SHADOW_BASE_WINDOW = 1600;

export type LeverShadowConfig = {
  readonly name: string;
  readonly granularity: 'window';
  readonly windowChars: number;
  readonly limit: number;
  readonly maxChars: number;
  /** Existing cortex preset this configuration replays exactly, or null for a probe config. */
  readonly preset: string | null;
  /** Read the pack at the question's temporal pole (memory/polarity-read). */
  readonly polarityRead?: 'head' | 'tail';
  /** Annotate dated notes with their validity spans (memory-validity-pack). */
  readonly validityField?: boolean;
};

/** The ten configurations, fixed in the registration. */
export const LEVER_SHADOW_CONFIGS: readonly LeverShadowConfig[] = [
  { name: LEVER_SHADOW_BASELINE, granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: 'cortex-notes-window-stem-time-budget48k' },
  { name: LEVER_SHADOW_RUNG, granularity: 'window', windowChars: 1600, limit: 64, maxChars: 64000, preset: null },
  { name: LEVER_SHADOW_DEPTH_ONLY, granularity: 'window', windowChars: 1600, limit: 64, maxChars: 48000, preset: null },
  { name: 'window-3200-48k', granularity: 'window', windowChars: 3200, limit: 48, maxChars: 48000, preset: null },
  { name: 'window-800-48k', granularity: 'window', windowChars: 800, limit: 48, maxChars: 48000, preset: null },
  { name: 'window-1600-48k-polarity-head', granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: null, polarityRead: 'head' },
  { name: 'window-1600-48k-polarity-tail', granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: null, polarityRead: 'tail' },
  { name: 'window-1600-48k-validity', granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: null, validityField: true },
  { name: 'window-1600-48k-polarity-head-validity', granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: null, polarityRead: 'head', validityField: true },
  { name: 'window-3200-64k', granularity: 'window', windowChars: 3200, limit: 64, maxChars: 64000, preset: null },
];

export const LEVER_SHADOW_GATES = {
  /** Shadow baseline agreement with the committed record below which the replay is not the arm. */
  agreementGate: 0.9,
  /** Projected delta a candidate needs before a paid pair is worth its own resolution. */
  deltaGatePp: 1.5,
  /** Prompt ratio cap; a lever that doubles the prompt does not qualify. */
  charsRatioGate: 1.6,
  /** Net `full` tasks a candidate may lose and still qualify. */
  netFullGate: 0,
} as const;

export const LEVER_SHADOW_COST = {
  /** Committed R500 treatment arm bill, CNY. */
  baselineArmCny: 2.9952,
  /** Committed R500 fresh baseline bill, CNY; the proxy for a fresh baseline prompt. */
  freshBaselineArmCny: 1.0253,
  /** Ceiling a paid pair may never exceed, CNY (the R500 pair ceiling). */
  pairCeilingCny: 9.4,
} as const;

/** Token-class counts in `LME_LOCUS_TOKEN_CLASSES` order. */
export type LeverShadowCounts = readonly [number, number, number, number, number, number];

export type LeverShadowTaskRow = {
  readonly id: string;
  /** False for the R492 unscored population (abstention, rubric preference, tokenless answer). */
  readonly scored: boolean;
  readonly counts: LeverShadowCounts;
  readonly chars: number;
  readonly hits: number;
  readonly units: number;
  readonly goldVisible: boolean;
  /** One-based bullet position of the gold answer session; zero when not visible. */
  readonly goldRank: number;
};

export type LeverShadowConfigRows = LeverShadowConfig & {
  readonly tasks: readonly LeverShadowTaskRow[];
};

export type LeverShadowClassAccuracy = {
  readonly tasks: number;
  readonly accuracyPp: number;
};

export type LeverShadowBaseline = {
  readonly record: string;
  readonly arm: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly scored: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly accuracyByClass: Readonly<Record<LmeLocusTaskClass, LeverShadowClassAccuracy>>;
  readonly rows: readonly { readonly id: string; readonly taskClass: LmeLocusTaskClass | 'unscored' }[];
};

export type LeverShadowProvenance = {
  readonly releaseSha256: string;
  readonly locusPath: string;
  readonly locusSha256: string;
  readonly baselinePath: string;
  readonly baselineSha256: string;
};

export type LeverShadowFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: LeverShadowProvenance;
  readonly baseline: LeverShadowBaseline;
  readonly configs: readonly LeverShadowConfigRows[];
};

export type LeverShadowSource = { readonly path: string; readonly sha256: string };

export type LeverShadowSummary = {
  readonly name: string;
  readonly windowChars: number;
  readonly limit: number;
  readonly maxChars: number;
  readonly preset: string | null;
  readonly polarityRead: 'head' | 'tail' | null;
  readonly validityField: boolean;
  readonly meanChars: number;
  readonly meanHits: number;
  readonly meanUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly goldAtHead: number;
  readonly meanGoldDose: number;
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

export type LeverShadowVerdict = {
  readonly baselineReproduces: boolean;
  readonly rungQualifies: boolean;
  readonly writeFormQualifies: boolean;
  readonly readSideQualifies: boolean;
  readonly depthOnlyDiffers: boolean;
  readonly bestConfig: string;
  readonly bestDeltaPp: number;
  readonly bestCharsRatio: number;
  readonly projectedTreatmentCny: number;
  readonly projectedPairCny: number;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type LeverShadowRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: LeverShadowSource;
  readonly dataset: LeverShadowFixture['dataset'];
  readonly provenance: LeverShadowProvenance;
  readonly baseline: Omit<LeverShadowBaseline, 'rows'> & {
    readonly agreementPp: number;
    readonly mismatches: number;
  };
  readonly configs: readonly LeverShadowSummary[];
  readonly gates: typeof LEVER_SHADOW_GATES;
  readonly verdict: LeverShadowVerdict;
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

/** A preset-replaying configuration must name the exact preset whose treatment it replays. */
export function assertLeverShadowConfig(config: LeverShadowConfig): void {
  if (config.granularity !== 'window') {
    throw new RangeError(`config ${config.name} must use window granularity`);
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
  if (config.polarityRead !== undefined && config.polarityRead !== 'head' && config.polarityRead !== 'tail') {
    throw new RangeError(`config ${config.name}.polarityRead must be head or tail`);
  }
  if (config.validityField !== undefined && typeof config.validityField !== 'boolean') {
    throw new RangeError(`config ${config.name}.validityField must be a boolean`);
  }
  if (config.preset === null) return;
  const preset = cortexArmPresetOf(config.preset);
  if (preset === undefined) throw new RangeError(`config ${config.name} names unknown preset ${config.preset}`);
  if (config.windowChars !== LEVER_SHADOW_BASE_WINDOW) {
    throw new RangeError(`config ${config.name} does not replay preset ${config.preset}`);
  }
  const presetShape = {
    granularity: preset.granularity,
    stemming: preset.stemming,
    time: preset.time === true,
    limit: preset.limit,
    maxChars: preset.maxChars,
    window: preset.window === undefined ? null : preset.window,
    semantic: preset.semantic === undefined ? null : preset.semantic,
    polarityRead: preset.polarityRead === undefined ? null : preset.polarityRead,
    validityField: preset.validityField === true,
  };
  const configShape = {
    granularity: config.granularity,
    stemming: true,
    time: true,
    limit: config.limit,
    maxChars: config.maxChars,
    window: null,
    semantic: null,
    polarityRead: config.polarityRead ?? null,
    validityField: config.validityField === true,
  };
  if (JSON.stringify(presetShape) !== JSON.stringify(configShape)) {
    throw new RangeError(`config ${config.name} does not replay preset ${config.preset}`);
  }
}

function emptyTokenClasses(): Record<LmeLocusTokenClass, number> {
  return { present: 0, truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0 };
}

function emptyTaskClasses(): Record<LmeLocusTaskClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0, full: 0 };
}

/** The six token counts of one row, in classifier order. */
function countsOf(row: LeverShadowTaskRow): Record<LmeLocusTokenClass, number> {
  const counts = emptyTokenClasses();
  for (const [index, tokenClass] of LME_LOCUS_TOKEN_CLASSES.entries()) counts[tokenClass] = row.counts[index]!;
  return counts;
}

/** The R493 task class of one row; unscored rows stay unscored. */
export function leverTaskClassOf(row: LeverShadowTaskRow): LmeLocusTaskClass | 'unscored' {
  return row.scored ? taskClassOf(countsOf(row)) : 'unscored';
}

/**
 * Score one rendered pack: the R493 token-class counts, pack size, bullets admitted and the
 * gold-session rank. No text is kept and no answer is generated.
 */
export function leverTaskRow(
  task: LmeFactLocusTask,
  pack: MemoryLanePack,
  hits: number,
): LeverShadowTaskRow {
  const scored = !(task.abstention || task.type === 'single-session-preference' || task.tokens.length === 0);
  let counts: LeverShadowCounts = [0, 0, 0, 0, 0, 0];
  if (scored) {
    const present = new Set(contentTokens(pack.rendered).map(tokenHash));
    const tally = emptyTokenClasses();
    for (const token of task.tokens) {
      tally[classifyToken(token, present, pack.rendered, task.answerSessions)] += 1;
    }
    counts = [tally.present, tally.truncated, tally.unretGold, tally.unretOther, tally.computed, tally.numeric];
  }
  const goldRank = evidenceRank(packBullets(pack.rendered), task.answerSessions);
  return {
    id: task.id,
    scored,
    counts,
    chars: pack.rendered.length,
    hits,
    units: pack.ids.length,
    goldVisible: goldRank > 0,
    goldRank,
  };
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateLeverShadowFixture(fixture: unknown): LeverShadowFixture {
  const value = requireRecord(fixture, 'fixture');
  if (value['schema'] !== LME_LEVER_SHADOW_FIXTURE_SCHEMA) {
    throw new RangeError(`fixture is not a ${LME_LEVER_SHADOW_FIXTURE_SCHEMA} fixture`);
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
    requireString(config['name'], `configs[${index}].name`);
    assertLeverShadowConfig(config as unknown as LeverShadowConfig);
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
      for (const field of ['chars', 'hits', 'units', 'goldRank'] as const) {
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
  return value as unknown as LeverShadowFixture;
}

/**
 * Derive the shadow fixture from the official LongMemEval-S release, the R493 hash-only locus
 * fixture and the committed R500 48k record. Not committed by the check command.
 */
export async function deriveLeverShadowFixture(
  fullFixture: unknown,
  locus: unknown,
  baselineRecord: unknown,
  provenance: LeverShadowProvenance,
): Promise<LeverShadowFixture> {
  return deriveLeverShadowFixtureFor(LEVER_SHADOW_CONFIGS, fullFixture, locus, baselineRecord, provenance);
}

/**
 * Derive a shadow fixture for any registered configuration list. R501 passes its ten fixed
 * configurations; a later round that registers its own list reuses the same ingestion, retrieval
 * and per-task row derivation without copying the replay.
 */
export async function deriveLeverShadowFixtureFor(
  configs: readonly LeverShadowConfig[],
  fullFixture: unknown,
  locus: unknown,
  baselineRecord: unknown,
  provenance: LeverShadowProvenance,
): Promise<LeverShadowFixture> {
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
  const accuracyByClass = {} as Record<LmeLocusTaskClass, LeverShadowClassAccuracy>;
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
  const groups = new Map<number, LeverShadowConfig[]>();
  for (const config of configs) {
    assertLeverShadowConfig(config);
    const group = groups.get(config.windowChars);
    if (group === undefined) groups.set(config.windowChars, [config]);
    else group.push(config);
  }
  const rowsByConfig = new Map<string, LeverShadowTaskRow[]>();
  for (const config of configs) rowsByConfig.set(config.name, []);
  for (const task of tasks) {
    const laneTask = laneById.get(task.id)!;
    for (const [windowChars, groupConfigs] of groups) {
      const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
      await ingestLaneTask(memory, laneTask, 'window', true, windowChars);
      for (const config of groupConfigs) {
        const pack = await cortexLanePack(memory, laneTask, {
          granularity: 'window',
          limit: config.limit,
          maxChars: config.maxChars,
          stemming: true,
          time: true,
          ...(config.polarityRead === undefined ? {} : { polarityRead: config.polarityRead }),
          ...(config.validityField === true ? { validityField: true } : {}),
        });
        const hits = await memory.search({
          task: CORTEX_LANE_TASK,
          text: laneTask.question,
          namespace: task.id,
          limit: config.limit,
          stemming: true,
        });
        rowsByConfig.get(config.name)!.push(leverTaskRow(task, pack, hits.length));
      }
      await memory.close();
    }
  }
  const rowsByRegistered: LeverShadowConfigRows[] = configs.map((config) => ({
    ...config,
    tasks: rowsByConfig.get(config.name)!,
  }));
  return {
    schema: LME_LEVER_SHADOW_FIXTURE_SCHEMA,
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
    configs: rowsByRegistered,
  };
}

type ConfigTally = {
  readonly config: LeverShadowConfig;
  readonly rows: readonly LeverShadowTaskRow[];
  readonly meanChars: number;
  readonly meanHits: number;
  readonly meanUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly goldAtHead: number;
  readonly meanGoldDose: number;
  readonly tokenClasses: Record<LmeLocusTokenClass, number>;
  readonly coveragePp: number;
  readonly tokenTotal: number;
  readonly taskClasses: Record<LmeLocusTaskClass, number>;
  readonly projectedAccuracyPp: number;
  readonly sumChars: number;
  readonly classes: ReadonlyMap<string, LmeLocusTaskClass | 'unscored'>;
};

function tally(config: LeverShadowConfigRows, baseline: LeverShadowBaseline): ConfigTally {
  const rows = config.tasks;
  const tokenClasses = emptyTokenClasses();
  const taskClasses = emptyTaskClasses();
  const classes = new Map<string, LmeLocusTaskClass | 'unscored'>();
  let sumChars = 0;
  let sumHits = 0;
  let sumUnits = 0;
  let emptyPacks = 0;
  let goldVisible = 0;
  let goldAtHead = 0;
  let doseSum = 0;
  let scored = 0;
  let presentTokens = 0;
  let tokenTotal = 0;
  let projected = 0;
  for (const row of rows) {
    sumChars += row.chars;
    sumHits += row.hits;
    sumUnits += row.units;
    if (row.chars === 0) emptyPacks += 1;
    if (row.goldVisible) {
      goldVisible += 1;
      doseSum += row.goldRank - 1;
      if (row.goldRank === 1) goldAtHead += 1;
    }
    const taskClass = leverTaskClassOf(row);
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
    goldAtHead,
    meanGoldDose: goldVisible === 0 ? 0 : round2(doseSum / goldVisible),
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

function summarize(
  config: LeverShadowConfigRows,
  base: ConfigTally,
  baseBaselinePp: number,
  baseline: LeverShadowBaseline,
): LeverShadowSummary {
  const counted = tally(config, baseline);
  const compared = compareToBase(counted, base);
  const baseTruncated = base.taskClasses.truncated;
  const baseFull = base.taskClasses.full;
  const netFull = counted.taskClasses.full - baseFull;
  const charsRatio = fraction(counted.sumChars, base.sumChars);
  const projectedDeltaPp = round2(counted.projectedAccuracyPp - baseBaselinePp);
  return {
    name: counted.config.name,
    windowChars: counted.config.windowChars,
    limit: counted.config.limit,
    maxChars: counted.config.maxChars,
    preset: counted.config.preset,
    polarityRead: counted.config.polarityRead ?? null,
    validityField: counted.config.validityField === true,
    meanChars: counted.meanChars,
    meanHits: counted.meanHits,
    meanUnits: counted.meanUnits,
    emptyPacks: counted.emptyPacks,
    goldVisible: counted.goldVisible,
    goldAtHead: counted.goldAtHead,
    meanGoldDose: counted.meanGoldDose,
    tokenClasses: counted.tokenClasses,
    coveragePp: counted.coveragePp,
    tokenTotal: counted.tokenTotal,
    taskClasses: counted.taskClasses,
    taskVector: LME_LOCUS_TASK_CLASSES.map((taskClass) => counted.taskClasses[taskClass]).join('/'),
    projectedAccuracyPp: counted.projectedAccuracyPp,
    projectedDeltaPp,
    charsRatio,
    baseTruncated,
    recoveredTruncated: compared.recovered,
    recoveryShare: fraction(compared.recovered, baseTruncated),
    baseFull,
    lostFull: compared.lostFull,
    baseFullKept: baseFull - compared.lostFull,
    netFull,
    qualifies:
      projectedDeltaPp >= LEVER_SHADOW_GATES.deltaGatePp &&
      charsRatio <= LEVER_SHADOW_GATES.charsRatioGate &&
      netFull >= LEVER_SHADOW_GATES.netFullGate,
  };
}

function isReadSide(summary: LeverShadowSummary): boolean {
  return summary.polarityRead !== null || summary.validityField;
}

function isWriteForm(summary: LeverShadowSummary): boolean {
  return summary.windowChars !== LEVER_SHADOW_BASE_WINDOW;
}

/** Pick the candidate with the highest projected delta, then the lowest prompt ratio, then table order. */
function pickBest(summaries: readonly LeverShadowSummary[]): LeverShadowSummary | undefined {
  let best: LeverShadowSummary | undefined;
  for (const summary of summaries) {
    if (summary.name === LEVER_SHADOW_BASELINE) continue;
    if (best === undefined || summary.projectedDeltaPp > best.projectedDeltaPp) {
      best = summary;
      continue;
    }
    if (summary.projectedDeltaPp === best.projectedDeltaPp && summary.charsRatio < best.charsRatio) {
      best = summary;
    }
  }
  return best;
}

/** Build the record from a validated fixture and the fixture's own path and sha256. */
export function buildLeverShadowRecord(fixture: LeverShadowFixture, source: LeverShadowSource): LeverShadowRecord {
  const configs = fixture.configs;
  const baselineConfig = configs.find((config) => config.name === LEVER_SHADOW_BASELINE);
  if (baselineConfig === undefined) throw new RangeError(`fixture has no baseline config ${LEVER_SHADOW_BASELINE}`);
  const base = tally(baselineConfig, fixture.baseline);
  const baseBaselinePp = base.projectedAccuracyPp;
  const summaries = configs.map((config) => summarize(config, base, baseBaselinePp, fixture.baseline));
  const summaryByName = new Map(summaries.map((summary) => [summary.name, summary] as const));
  let same = 0;
  for (const row of fixture.baseline.rows) {
    if (base.classes.get(row.id) === row.taskClass) same += 1;
  }
  const tasks = fixture.dataset.tasks;
  const best = pickBest(summaries);
  if (best === undefined) throw new RangeError('fixture has no candidate config beside the baseline');
  const rung = summaryByName.get(LEVER_SHADOW_RUNG);
  const depthOnlyConfig = configs.find((config) => config.name === LEVER_SHADOW_DEPTH_ONLY);
  const depthClasses = new Map<string, LmeLocusTaskClass | 'unscored'>();
  for (const row of depthOnlyConfig?.tasks ?? []) depthClasses.set(row.id, leverTaskClassOf(row));
  let depthOnlyDiffers = false;
  if (depthOnlyConfig !== undefined) {
    for (const [id, taskClass] of base.classes) {
      if (depthClasses.get(id) !== taskClass) depthOnlyDiffers = true;
    }
  }
  const readSide = summaries.filter((summary) => summary.name !== LEVER_SHADOW_BASELINE && isReadSide(summary));
  const writeForm = summaries.filter((summary) => summary.name !== LEVER_SHADOW_BASELINE && isWriteForm(summary));
  const projectedTreatmentCny = round2(LEVER_SHADOW_COST.baselineArmCny * best.charsRatio);
  const projectedPairCny = round2(LEVER_SHADOW_COST.freshBaselineArmCny + projectedTreatmentCny);
  const rungDelta = rung === undefined ? 0 : rung.projectedDeltaPp;
  const readDelta = readSide.length === 0 ? 0 : Math.max(...readSide.map((summary) => summary.projectedDeltaPp));
  const verdict: LeverShadowVerdict = {
    baselineReproduces: same / tasks >= LEVER_SHADOW_GATES.agreementGate,
    rungQualifies: rung?.qualifies === true,
    writeFormQualifies: writeForm.some((summary) => summary.qualifies),
    readSideQualifies: readSide.some((summary) => summary.qualifies),
    depthOnlyDiffers,
    bestConfig: best.name,
    bestDeltaPp: best.projectedDeltaPp,
    bestCharsRatio: best.charsRatio,
    projectedTreatmentCny,
    projectedPairCny,
    dispatchRecommended: false,
    reason: `baseline agreement ${share(same, tasks)} pp (${tasks - same} mismatches); best candidate ${best.name} projects ${best.projectedDeltaPp} pp at prompt x${best.charsRatio} (projected pair CNY ${projectedPairCny}), 64k rung projects ${rungDelta} pp, read-side max ${readDelta} pp, depth-only differs ${String(depthOnlyDiffers)}; gate +${LEVER_SHADOW_GATES.deltaGatePp} pp / x${LEVER_SHADOW_GATES.charsRatioGate}; no paid arm dispatched`,
  };
  return {
    schema: LME_LEVER_SHADOW_SCHEMA,
    metric: LME_LEVER_SHADOW_METRIC,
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
    gates: LEVER_SHADOW_GATES,
    verdict,
    limitations: [
      'No answer is generated and no accuracy is measured: every figure is gold-token coverage, gold-session placement, pack size or a projection that applies the committed R500 48k class accuracies to this configuration task-class distribution.',
      'The shadow ingests and retrieves lexically in a fresh in-memory store per task and window size, while the committed record ran under the lane store layout; the baseline agreement line reports how closely the shadow baseline reproduces the committed baseline.',
      'Token class follows the R493 lexical classifier: a token is attributed to every session whose raw text carries it after the R492 tokenizer, and placement is the R488 marker rank.',
      'Only answerable tasks are scored for token classes and projections (abstention ids, rubric-scored preference items and tokenless answers are unscored); pack size and gold placement cover all 500 tasks.',
      'The projected treatment and pair prices multiply the committed arm bills by the pack character ratio and ignore prompt-cache effects, the judge calls a real dispatch also pays and any band difference.',
      'The read-side treatments reorder or annotate the rendered pack; the token classifier reads text presence only, so their projection is the sum of class-preserving deltas and cannot see a placement or annotation effect.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkLeverShadowRecord(
  record: LeverShadowRecord,
  fixture: LeverShadowFixture,
  source: LeverShadowSource,
): void {
  if (record.schema !== LME_LEVER_SHADOW_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLeverShadowRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** The record's stdout reading: one line per configuration plus the verdict and the cost line. */
export function leverShadowLines(record: LeverShadowRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const configLine = (summary: LeverShadowSummary): string => {
    const read = summary.polarityRead === null && !summary.validityField
      ? ''
      : ` read=${summary.polarityRead ?? 'none'}${summary.validityField ? '+validity' : ''}`;
    return `config ${summary.name} (window ${summary.windowChars} limit ${summary.limit} maxChars ${summary.maxChars}${read}): chars ${summary.meanChars} (x${summary.charsRatio}), units ${summary.meanUnits}, hits ${summary.meanHits}, empty ${summary.emptyPacks}, goldVisible ${summary.goldVisible}, goldAtHead ${summary.goldAtHead}, meanDose ${summary.meanGoldDose}, coverage ${summary.coveragePp} pp, classes ${summary.taskVector}, projected ${summary.projectedAccuracyPp} pp (${summary.projectedDeltaPp} pp), truncated->full ${summary.recoveredTruncated}/${summary.baseTruncated} (${summary.recoveryShare}), netFull ${summary.netFull}, qualifies ${flag(summary.qualifies)}`;
  };
  const { verdict } = record;
  return [
    `metric: ${record.metric}`,
    `baseline: ${record.baseline.arm} accuracy ${record.baseline.accuracyPp} pp (${record.baseline.correct}/${record.baseline.scored}), shadow agreement ${record.baseline.agreementPp} pp (${record.baseline.mismatches} mismatches)`,
    ...record.configs.map(configLine),
    `gates: agreement ${record.gates.agreementGate}, delta ${record.gates.deltaGatePp} pp, charsRatio ${record.gates.charsRatioGate}, netFull ${record.gates.netFullGate}`,
    `verdict: baselineReproduces ${flag(verdict.baselineReproduces)}, rungQualifies ${flag(verdict.rungQualifies)}, writeFormQualifies ${flag(verdict.writeFormQualifies)}, readSideQualifies ${flag(verdict.readSideQualifies)}, depthOnlyDiffers ${flag(verdict.depthOnlyDiffers)}, best ${verdict.bestConfig} ${verdict.bestDeltaPp} pp at x${verdict.bestCharsRatio}, projected pair CNY ${verdict.projectedPairCny}, dispatch ${flag(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

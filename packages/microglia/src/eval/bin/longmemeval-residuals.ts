/**
 * R497 readback command: the committed LongMemEval-S records and derived fixtures in, one
 * recomputable residual-census record out.
 *
 *   pnpm eval:longmemeval-residuals -- --derive
 *   pnpm eval:longmemeval-residuals -- --write
 *   pnpm eval:longmemeval-residuals -- --check
 *
 * `--derive` reads the R493 locus fixture, the R486 baseline record, the R494 write-form shadow
 * fixture and the eight committed arm records, enumerates the 0–bound plain/`$`/`%` integers for
 * the numeric gold-token hashes, and writes per task only counts and booleans (no token text and
 * no session text). `--write` and `--check` rebuild the record from the fixture and compare bytes.
 * Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_RESIDUALS_FIXTURE_SCHEMA,
  LME_RESIDUALS_SCHEMA,
  RESIDUAL_BASELINE_CONFIG,
  RESIDUAL_BUDGET_CONFIG,
  RESIDUAL_NUMERIC_ENUM_BOUND,
  buildResiduals,
  checkResiduals,
  residualLines,
  type ResidualClass,
  type ResidualTaskRow,
  type ResidualsFixture,
  type ResidualsRecord,
} from '../longmemeval-residuals.js';
import {
  LME_FACT_LOCUS_SCHEMA,
  deriveLocusRows,
  type LmeFactLocusTask,
  type LmeLocusRow,
} from '../longmemeval-fact-locus.js';
import { contentTokens, tokenHash } from '../longmemeval-fact-coverage.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESIDUALS_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_RESIDUALS_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-residuals.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-residuals.json';
const RECORD_NAME = 'poc-longmemeval-residuals-r497';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-r486.json';
const SHADOW_REL = 'eval/fixtures/longmemeval-write-shadow.json';
const LOCUS_RECORD_REL = 'eval/results/poc-longmemeval-fact-locus-r493.json';

/** The eight committed 500-task LongMemEval-S arms, in the R493 record's order. */
const ARMS: readonly { readonly id: string; readonly file: string }[] = [
  { id: 'r391-window', file: 'poc-memory-lane-full-lme-window-r391.json' },
  { id: 'r394-hybrid', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'r395-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'r397-tail', file: 'poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'r407-hybrid-polarity', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'r410-validity', file: 'poc-memory-lane-full-lme-polarity-validity-r410.json' },
  { id: 'r486-window', file: 'poc-memory-lane-full-lme-window-r486.json' },
  { id: 'r486-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r486.json' },
];

type LocusFixture = {
  readonly schema: string;
  readonly dataset: ResidualsFixture['dataset'];
  readonly tasks: readonly LmeFactLocusTask[];
};

type LaneItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct: boolean;
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly items: readonly LaneItem[];
};

type ShadowTask = {
  readonly id: string;
  readonly counts: readonly number[];
  readonly hits: number;
};

type ShadowConfig = {
  readonly name: string;
  readonly limit: number;
  readonly tasks: readonly ShadowTask[];
};

type ShadowFixture = {
  readonly configs: readonly ShadowConfig[];
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-residuals] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

/** Shadow class from a six-class count vector, using the R493 precedence order. */
function classOfCounts(counts: readonly number[]): string {
  if ((counts[1] ?? 0) > 0) return 'truncated';
  if ((counts[2] ?? 0) > 0) return 'unretGold';
  if ((counts[3] ?? 0) > 0) return 'unretOther';
  if ((counts[4] ?? 0) > 0) return 'computed';
  if ((counts[5] ?? 0) > 0) return 'numeric';
  return 'full';
}

/** Digits of a numeric token value: `$1`, `1%` and `1` share the digit string `1`. */
function digitsOf(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

/** Recover numeric token values by enumerating plain, `$`-prefixed and `%`-suffixed integers. */
function recoverNumericValues(hashes: ReadonlySet<string>, bound: number): Map<string, string> {
  const recovered = new Map<string, string>();
  for (let value = 0; value <= bound; value += 1) {
    const text = String(value);
    for (const candidate of [text, `$${text}`, `${text}%`]) {
      const hash = tokenHash(candidate);
      if (hashes.has(hash)) recovered.set(hash, candidate);
    }
  }
  return recovered;
}

function readLane(file: string, name: string): { record: LaneRecord; text: string } {
  const text = readText(join(repoRoot('.'), 'eval/results', file), name);
  const record = parseJson(text, name) as LaneRecord;
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
    fail(`${file} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (record.lane !== 'longmemeval-s') fail(`${file} is lane ${record.lane}, not longmemeval-s`);
  return { record, text };
}

function deriveFixture(): void {
  const locusText = readText(join(repoRoot('.'), LOCUS_REL), 'locus fixture');
  const locus = parseJson(locusText, 'locus fixture') as LocusFixture;
  if (locus.schema !== LME_FACT_LOCUS_SCHEMA) fail(`locus fixture is not ${LME_FACT_LOCUS_SCHEMA}`);
  const baseline = readLane('poc-memory-lane-full-lme-window-r486.json', 'baseline record');
  const shadowText = readText(join(repoRoot('.'), SHADOW_REL), 'shadow fixture');
  const shadow = parseJson(shadowText, 'shadow fixture') as ShadowFixture;
  const locusRecordText = readText(join(repoRoot('.'), LOCUS_RECORD_REL), 'locus record');
  const configs = shadow.configs.map((config) => config.name);
  const baseConfig = shadow.configs.find((config) => config.name === RESIDUAL_BASELINE_CONFIG);
  if (baseConfig === undefined || !configs.includes(RESIDUAL_BUDGET_CONFIG)) {
    fail('shadow fixture lacks the baseline or doubled-budget configuration');
  }
  const baseTasks = new Map(baseConfig.tasks.map((task) => [task.id, task] as const));
  const shadowByConfig = shadow.configs.map((config) => ({
    name: config.name,
    tasks: new Map(config.tasks.map((task) => [task.id, task] as const)),
  }));

  const baselineItems = baseline.record.items.map((item) => ({
    id: item.id,
    rendered: item.pack.rendered,
    correct: item.correct,
  }));
  const rows: readonly LmeLocusRow[] = deriveLocusRows(locus.tasks, baselineItems);
  const rowById = new Map(rows.map((row) => [row.id, row] as const));
  const itemById = new Map(baseline.record.items.map((item) => [item.id, item] as const));

  const armMaps = ARMS.map((entry) => {
    const lane = readLane(entry.file, `arm record ${entry.file}`);
    return { id: entry.id, correct: new Map(lane.record.items.map((item) => [item.id, item.correct] as const)) };
  });

  const numericHashes = new Set(
    locus.tasks.flatMap((task) => task.tokens.filter((token) => token.numeric).map((token) => token.hash)),
  );
  const recovered = recoverNumericValues(numericHashes, RESIDUAL_NUMERIC_ENUM_BOUND);

  const tasks: ResidualTaskRow[] = [];
  for (const task of locus.tasks) {
    const row = rowById.get(task.id);
    const item = itemById.get(task.id);
    if (row === undefined || item === undefined) fail(`task ${task.id} is missing from the baseline plumbing`);
    if (row.taskClass !== 'numeric' && row.taskClass !== 'unretGold') continue;
    const pack = item.pack.rendered;
    const packHashes = new Set(contentTokens(pack).map(tokenHash));
    const missingNumericTokens = task.tokens.filter((token) => token.numeric && !packHashes.has(token.hash));
    const stripped = pack.replace(/\[[0-9]{4}\/[0-9]{2}\/[0-9]{2}[^\]]*\]/g, '');
    const packDigits = new Set(
      contentTokens(stripped)
        .filter((token) => /^[0-9$%]+$/.test(token))
        .map(digitsOf),
    );
    let numericRecovered = 0;
    let twin = missingNumericTokens.length > 0;
    for (const token of missingNumericTokens) {
      const value = recovered.get(token.hash);
      if (value === undefined) {
        twin = false;
        continue;
      }
      numericRecovered += 1;
      if (!packDigits.has(digitsOf(value))) twin = false;
    }
    const counts = row.counts;
    const totalTokens = counts.present + counts.truncated + counts.unretGold + counts.unretOther + counts.computed + counts.numeric;
    const missingTokens = totalTokens - counts.present;
    const visibleAnswerSessions = task.answerSessions.filter((session) => pack.includes(`(${session})`)).length;
    const baseTask = baseTasks.get(task.id);
    if (baseTask === undefined) fail(`task ${task.id} is missing from the baseline shadow configuration`);
    const configClasses = shadowByConfig.map((config) => {
      const entry = config.tasks.get(task.id);
      if (entry === undefined) fail(`task ${task.id} is missing from shadow configuration ${config.name}`);
      return classOfCounts(entry.counts);
    });
    const armCorrect = armMaps.map((arm) => {
      const value = arm.correct.get(task.id);
      if (value === undefined) fail(`task ${task.id} is missing from arm record ${arm.id}`);
      return value;
    });
    tasks.push({
      id: task.id,
      type: task.type,
      class: row.taskClass as ResidualClass,
      correct: item.correct,
      answerSessions: task.answerSessions.length,
      visibleAnswerSessions,
      tokens: totalTokens,
      missingTokens,
      missingNumeric: counts.numeric,
      numericRecovered,
      digitTwin: twin,
      hits: baseTask.hits,
      configClasses,
      armCorrect,
    });
  }
  if (tasks.length === 0) fail('no numeric or unretGold tasks were derived');

  const fixture: ResidualsFixture = {
    schema: LME_RESIDUALS_FIXTURE_SCHEMA,
    dataset: locus.dataset,
    provenance: {
      locusPath: LOCUS_REL,
      locusSha256: sha256(locusText),
      baselineRecord: BASELINE_REL,
      baselineSha256: sha256(baseline.text),
      shadowFixturePath: SHADOW_REL,
      shadowFixtureSha256: sha256(shadowText),
      locusRecord: LOCUS_RECORD_REL,
      locusRecordSha256: sha256(locusRecordText),
    },
    arms: ARMS.map((arm) => arm.id),
    configs,
    hitCap: baseConfig.limit,
    recovery: {
      bound: RESIDUAL_NUMERIC_ENUM_BOUND,
      distinctNumericTokens: numericHashes.size,
      recoveredTokens: recovered.size,
    },
    tasks,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-residuals] derived ${FIXTURE} from ${tasks.length} residual tasks\n`);
}

function inputFromFixture(): { fixture: ResidualsFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'residuals fixture');
  const fixture = parseJson(text, 'residuals fixture') as ResidualsFixture;
  if (fixture.schema !== LME_RESIDUALS_FIXTURE_SCHEMA) {
    fail(`fixture is not a ${LME_RESIDUALS_FIXTURE_SCHEMA} fixture`);
  }
  return { fixture, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const { fixture, source } = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as ResidualsRecord;
    if (record.schema !== LME_RESIDUALS_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_RESIDUALS_SCHEMA} record`);
    }
    try {
      checkResiduals(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-residuals] ${name}: the record recomputes to itself\n`);
    return;
  }

  let record: ResidualsRecord;
  try {
    record = buildResiduals(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of residualLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-residuals] wrote ${recordFile}\n`);
  }
}

main();

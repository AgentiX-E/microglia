/**
 * R492 readback command: the eight committed LongMemEval-S records in, one recomputable coverage
 * record out.
 *
 *   pnpm eval:longmemeval-fact-coverage -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-fact-coverage -- --write
 *   pnpm eval:longmemeval-fact-coverage -- --check
 *
 * `--derive` reads the official LongMemEval-S full fixture and writes the derived task metadata
 * the module reads: question id, type, official answer session ids, the abstention flag and the
 * sorted SHA-256 hashes of the gold answer's content tokens (the token text is never written).
 * `--write` and `--check` re-read every committed arm record, re-hash it, re-derive each task's
 * coverage and dose from its rendered pack, rebuild the record and compare bytes. Zero calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_FACT_COVERAGE_SCHEMA,
  buildLmeFactCoverage,
  checkLmeFactCoverage,
  contentTokens,
  deriveCoverageRows,
  lmeFactCoverageLines,
  tokenHash,
  type LmeFactCoverageArm,
  type LmeFactCoverageConfig,
  type LmeFactCoverageInput,
  type LmeFactCoverageRecord,
  type LmeFactCoverageTask,
} from '../longmemeval-fact-coverage.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_COVERAGE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_COVERAGE_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-fact-coverage.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-fact-coverage.json';
const RECORD_NAME = 'poc-longmemeval-fact-coverage-r492';

const CONFIG: LmeFactCoverageConfig = {
  coverageGapPp: 30,
  coverageAlpha: 0.001,
  replicationArms: 7,
  headMissingGate: 0.5,
  nextPairCny: 5.3237,
};

const PRIMARY = 'r486-window';
const TREATMENT = 'r486-polarity';

/** The eight committed 500-task LongMemEval-S arms; r486 is the fresh pair R486 bought. */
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

type FixtureArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
};

type Fixture = {
  readonly schema: string;
  readonly config: LmeFactCoverageConfig;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly primary: string;
  readonly treatment: string;
  readonly arms: readonly FixtureArm[];
  readonly tasks: readonly LmeFactCoverageTask[];
};

type LaneItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct: boolean;
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly items: readonly LaneItem[];
};

type FullTask = {
  readonly question_id: string;
  readonly question_type: string;
  readonly answer: string;
  readonly answer_session_ids: readonly string[];
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-fact-coverage] ${message}\n`);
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

function armRecords(): { fixtureArm: FixtureArm; record: LaneRecord }[] {
  return ARMS.map((entry) => {
    const path = join(repoRoot('.'), 'eval/results', entry.file);
    const text = readText(path, `arm record ${entry.file}`);
    const record = parseJson(text, `arm record ${entry.file}`) as LaneRecord;
    if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
      fail(`${entry.file} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
    }
    if (record.lane !== 'longmemeval-s') fail(`${entry.file} is lane ${record.lane}, not longmemeval-s`);
    return {
      fixtureArm: { id: entry.id, arm: record.arm, record: `eval/results/${entry.file}`, sha256: sha256(text) },
      record,
    };
  });
}

function deriveFixture(fullPath: string): void {
  const text = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(text) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const rows = parseJson(text, 'full LongMemEval-S fixture') as FullTask[];
  if (rows.length !== 500) fail(`the full fixture carries ${rows.length} tasks, not 500`);
  const tasks: LmeFactCoverageTask[] = rows.map((row) => {
    const hashes = [...new Set(contentTokens(String(row.answer)).map(tokenHash))].sort();
    return {
      id: row.question_id,
      type: row.question_type,
      answerSessions: row.answer_session_ids,
      abstention: row.question_id.endsWith('_abs'),
      answerTokens: hashes.length,
      answerTokenHashes: hashes,
    };
  });
  const loaded = armRecords();
  const first = new Set(loaded[0]?.record.items.map((item) => item.id) ?? []);
  for (const task of tasks) {
    if (!first.has(task.id)) fail(`task ${task.id} is not scored by the primary record`);
  }
  const fixture: Fixture = {
    schema: LME_FACT_COVERAGE_SCHEMA,
    config: CONFIG,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: tasks.length,
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    },
    primary: PRIMARY,
    treatment: TREATMENT,
    arms: loaded.map((entry) => entry.fixtureArm),
    tasks,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-fact-coverage] derived ${FIXTURE} from ${tasks.length} tasks\n`);
}

function inputFromFixture(): LmeFactCoverageInput {
  const text = readText(FIXTURE, 'fixture');
  const fixture = parseJson(text, 'fixture') as Fixture;
  if (fixture.schema !== LME_FACT_COVERAGE_SCHEMA) {
    fail(`fixture is not a ${LME_FACT_COVERAGE_SCHEMA} fixture`);
  }
  const loaded = armRecords();
  const arms: LmeFactCoverageArm[] = fixture.arms.map((fixtureArm) => {
    const entry = loaded.find((candidate) => candidate.fixtureArm.id === fixtureArm.id);
    if (entry === undefined) fail(`fixture names arm ${fixtureArm.id}, which this command does not read`);
    if (entry.fixtureArm.sha256 !== fixtureArm.sha256) {
      fail(`arm record ${fixtureArm.record} changed since the fixture was derived; re-derive it`);
    }
    if (entry.fixtureArm.arm !== fixtureArm.arm) {
      fail(`arm record ${fixtureArm.record} now reads ${entry.fixtureArm.arm}, not ${fixtureArm.arm}`);
    }
    return {
      ...fixtureArm,
      rows: deriveCoverageRows(
        fixture.tasks,
        entry.record.items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
      ),
    };
  });
  return {
    schema: LME_FACT_COVERAGE_SCHEMA,
    source: { path: FIXTURE_REL, sha256: sha256(text) },
    dataset: fixture.dataset,
    config: fixture.config,
    primary: fixture.primary,
    treatment: fixture.treatment,
    tasks: fixture.tasks,
    arms,
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    const fullPath = flagOf(argv, '--full-fixture') || process.env['POC_LME_FULL_FIXTURE'] || '';
    if (fullPath === '') fail('--derive needs --full-fixture (or POC_LME_FULL_FIXTURE)');
    deriveFixture(fullPath);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as LmeFactCoverageRecord;
    if (record.schema !== LME_FACT_COVERAGE_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_FACT_COVERAGE_SCHEMA} record`);
    }
    try {
      checkLmeFactCoverage(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-fact-coverage] ${name}: the verdict recomputes to itself\n`);
    return;
  }

  let record: LmeFactCoverageRecord;
  try {
    record = buildLmeFactCoverage(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeFactCoverageLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-fact-coverage] wrote ${recordFile}\n`);
  }
}

main();

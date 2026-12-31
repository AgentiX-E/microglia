/**
 * R490 submission command: the committed LongMemEval-S arms and the derived task metadata in, one
 * Harness Card record and one Hugging Face dataset card out.
 *
 *   pnpm eval:longmemeval-submission -- --write
 *   pnpm eval:longmemeval-submission -- --check
 *
 * `--write` rebuilds `eval/results/poc-longmemeval-submission-r490.json` and the dataset card at
 * `submission/longmemeval-s/README.md`; `--check` recomputes both from the committed fixture and arm
 * records and refuses a drifted record or card. No model call, no network request.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_SUBMISSION_CARD_PATH,
  LME_SUBMISSION_SCHEMA,
  buildLmeSubmission,
  checkLmeSubmission,
  lmeSubmissionLines,
  submissionCard,
  type LmeSubmissionArm,
  type LmeSubmissionInput,
  type LmeSubmissionRecord,
  type LmeSubmissionType,
} from '../longmemeval-submission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_SUBMISSION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_READ_ADMISSION_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-read-admission.json');
const CARD = repoRoot(LME_SUBMISSION_CARD_PATH);
const FIXTURE_REL = 'eval/fixtures/longmemeval-read-admission.json';
const RECORD_NAME = 'poc-longmemeval-submission-r490';

/** The eight committed 500-task LongMemEval-S arms R488 read; the dataset card lists all of them. */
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

type FixtureTask = { readonly id: string; readonly type: string };
type Fixture = {
  readonly dataset: { readonly name: string; readonly tasks: number; readonly fixtureSha256: string };
  readonly tasks: readonly FixtureTask[];
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly model: string;
  readonly judge: boolean;
  readonly items: readonly unknown[];
  readonly totals: {
    readonly tasks: number;
    readonly correct: number;
    readonly cny: number;
    readonly calls: number;
  };
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-submission] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function typesOf(tasks: readonly FixtureTask[]): LmeSubmissionType[] {
  const counts = new Map<string, number>();
  for (const task of tasks) counts.set(task.type, (counts.get(task.type) ?? 0) + 1);
  return [...counts.entries()]
    .map(([type, count]) => ({ type, tasks: count }))
    .sort((left, right) => left.type.localeCompare(right.type));
}

function inputOf(): LmeSubmissionInput {
  const text = readText(FIXTURE, 'derived task fixture');
  let fixture: Fixture;
  try {
    fixture = JSON.parse(text) as Fixture;
  } catch {
    fail('derived task fixture is not JSON');
  }
  let model = '';
  let judge: boolean | undefined;
  const arms: LmeSubmissionArm[] = ARMS.map((entry) => {
    const recordPath = join(repoRoot('.'), 'eval/results', entry.file);
    const recordText = readText(recordPath, `arm record ${entry.file}`);
    let record: LaneRecord;
    try {
      record = JSON.parse(recordText) as LaneRecord;
    } catch {
      fail(`arm record ${entry.file} is not JSON`);
    }
    if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
      fail(`${entry.file} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
    }
    if (record.lane !== 'longmemeval-s') fail(`${entry.file} is lane ${record.lane}, not longmemeval-s`);
    if (model === '') model = record.model;
    if (record.model !== model) fail(`${entry.file} reads model ${record.model}, not ${model}`);
    if (judge === undefined) judge = record.judge;
    if (record.judge !== judge) fail(`${entry.file} disagrees on the judge setting`);
    return {
      id: entry.id,
      arm: record.arm,
      record: `eval/results/${entry.file}`,
      sha256: sha256(recordText),
      tasks: record.totals.tasks,
      correct: record.totals.correct,
      cny: record.totals.cny,
      calls: record.totals.calls,
    };
  });
  if (judge !== true) fail('every arm in the pack must have been judged');
  return {
    schema: LME_SUBMISSION_SCHEMA,
    source: { path: FIXTURE_REL, sha256: sha256(text) },
    dataset: {
      name: 'xiaowu0162/LongMemEval (cleaned release, LongMemEval-S)',
      release: 'huggingface.co/datasets/xiaowu0162/longmemeval-cleaned, LongMemEval-S slice',
      tasks: fixture.tasks.length,
      fixtureSha256: fixture.dataset.fixtureSha256,
      columns: ['id', 'type', 'answerSessions'],
      types: typesOf(fixture.tasks),
    },
    model,
    judge: true,
    arms,
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputOf();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. Write it first.`);
    }
    const record = stored as LmeSubmissionRecord;
    try {
      checkLmeSubmission(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    const cardText = readText(CARD, 'dataset card');
    if (sha256(cardText) !== record.cardSha256) {
      fail(`${record.cardPath} changed since the record was written; re-write it`);
    }
    if (cardText !== submissionCard(record.dataset, record.arms)) {
      fail(`${record.cardPath} is not the card this record names`);
    }
    process.stdout.write(`[longmemeval-submission] ${name}: the pack recomputes to itself\n`);
    return;
  }

  let record: LmeSubmissionRecord;
  try {
    record = buildLmeSubmission(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeSubmissionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    mkdirSync(dirname(CARD), { recursive: true });
    writeFileSync(CARD, submissionCard(record.dataset, record.arms), 'utf8');
    process.stdout.write(`[longmemeval-submission] wrote ${recordFile} and ${record.cardPath}\n`);
  }
}

await main();

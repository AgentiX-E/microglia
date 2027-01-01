/**
 * R518 command: the stronger reader on the byte-identical prompt of the claimed 48k arm.
 *
 *   pnpm eval:longmemeval-strong-reader-pilot -- --derive
 *   pnpm eval:longmemeval-strong-reader-pilot -- --write --record poc-longmemeval-strong-reader-r518 \
 *     --fixture dir-with-longmemeval-full.json --ceiling-calls 1100 --ceiling-cny 13
 *   pnpm eval:longmemeval-strong-reader-pilot -- --check --record poc-longmemeval-strong-reader-r518 \
 *     --fixture dir-with-longmemeval-full.json
 *
 * `--derive` turns the committed R500 record and the R515 anatomy fixture into the 500-row targets
 * fixture in registered order (no question, reply or pack text). `--write` runs the paid pilot
 * under both ceilings and writes the record. `--check` replays the record from its stored replies
 * against the targets, the R500 record and the released fixture and refuses a byte of drift. The
 * key comes from `DEEPSEEK_API_KEY`; nothing in this file prints or stores it.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_STRONG_FIXTURE_REL,
  LME_STRONG_JUDGE_MODEL,
  LME_STRONG_READER_MODEL,
  checkStrongBaseline,
  checkStrongTargets,
  deriveStrongTargets,
  replayStrongPilot,
  runStrongPilot,
  strongLines,
  type StrongBaselineRecord,
  type StrongRecord,
  type StrongTargets,
} from '../longmemeval-strong-reader-pilot.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_STRONG_TARGETS'] ?? repoRoot(LME_STRONG_FIXTURE_REL);
const R500_PATH = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const R515_PATH = 'eval/fixtures/longmemeval-comprehension-anatomy-r515.json';
const RECORD_NAME = 'poc-longmemeval-strong-reader-r518';
const FULL_FIXTURE_FILE = 'longmemeval-full.json';
const DEFAULT_CEILING_CALLS = 1100;
const DEFAULT_CEILING_CNY = 13;
const DEFAULT_DEADLINE_MIN = 200;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-strong-reader-pilot] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail(`${label} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function numberFlag(argv: readonly string[], name: string, fallback: number): number {
  const raw = flagOf(argv, name);
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) fail(`${name} must be a positive number, got '${raw}'`);
  return value;
}

function readTargets(): { targets: StrongTargets; sha256: string } {
  const text = readText(FIXTURE, 'strong-reader targets fixture');
  let targets: StrongTargets;
  try {
    targets = checkStrongTargets(parseJson(text, 'strong-reader targets fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { targets, sha256: sha256(text) };
}

function readBaseline(): StrongBaselineRecord {
  const text = readText(repoRoot(R500_PATH), 'R500 48k record');
  try {
    return checkStrongBaseline(parseJson(text, 'R500 48k record'));
  } catch (error) {
    fail((error as Error).message);
  }
}

function fullFixture(fixtureDir: string): string {
  const text = readText(join(fixtureDir, FULL_FIXTURE_FILE), 'full LongMemEval-S fixture');
  if (sha256(text) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture is not the released LongMemEval-S fixture this round was registered against');
  }
  return text;
}

function derive(): void {
  const recordText = readText(repoRoot(R500_PATH), 'R500 48k record');
  const anatomyText = readText(repoRoot(R515_PATH), 'R515 anatomy fixture');
  let targets: StrongTargets;
  try {
    targets = deriveStrongTargets(
      parseJson(recordText, 'R500 48k record'),
      sha256(recordText),
      parseJson(anatomyText, 'R515 anatomy fixture'),
      sha256(anatomyText),
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(targets, null, 2)}\n`, 'utf8');
  const wrong = targets.rows.filter((row) => !row.baselineCorrect).length;
  const comprehension = targets.rows.filter((row) => row.comprehension).length;
  process.stdout.write(
    `[longmemeval-strong-reader-pilot] derived ${FIXTURE} with ${String(targets.rows.length)} rows (${String(wrong)} wrong, ${String(comprehension)} comprehension first)\n`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    derive();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureDir = flagOf(argv, '--fixture') || process.env['POC_FIXTURE_DIR'] || '';
  if (argv.includes('--check')) {
    if (fixtureDir === '') fail('--check needs --fixture <dir holding longmemeval-full.json>');
    const stored = parseJson(readText(recordPath, 'record'), 'record') as StrongRecord;
    const { targets } = readTargets();
    const baseline = readBaseline();
    const fixtureText = fullFixture(fixtureDir);
    let rebuilt: StrongRecord;
    try {
      rebuilt = replayStrongPilot(stored, targets, baseline, fixtureText);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of strongLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  if (fixtureDir === '') fail('--write needs --fixture <dir holding longmemeval-full.json>');
  const { targets, sha256: targetsSha256 } = readTargets();
  const baseline = readBaseline();
  const fixtureText = fullFixture(fixtureDir);
  const readerModel = flagOf(argv, '--reader-model') || LME_STRONG_READER_MODEL;
  const judgeModel = flagOf(argv, '--judge-model') || LME_STRONG_JUDGE_MODEL;
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', DEFAULT_CEILING_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', DEFAULT_CEILING_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
  const clock = (): Date => new Date();
  const endpoint = process.env['DEEPSEEK_ENDPOINT'];
  const apiKey = dispatchCredential(process.env);
  const shared = {
    apiKey,
    now: clock,
    deadline: Date.now() + deadlineMin * 60_000,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
  };
  const reader = new LlmClient({ ...shared, model: readerModel, maxCalls: ceiling.calls });
  const judge = new LlmClient({ ...shared, model: judgeModel, maxCalls: ceiling.calls });
  const record = await runStrongPilot({
    targets,
    baseline,
    fixtureText,
    reader,
    judge,
    now: clock,
    readerModel,
    judgeModel,
    ceiling,
    targetsSha256,
  });
  for (const line of strongLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-strong-reader-pilot] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

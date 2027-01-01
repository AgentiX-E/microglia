/**
 * R506 command: the write-side fact index pilot on the 22 coverage misses of the claimed 48k arm.
 *
 *   pnpm eval:longmemeval-extract-pilot -- --derive
 *   pnpm eval:longmemeval-extract-pilot -- --write --record poc-longmemeval-extract-pilot-r506 \
 *     --fixture dir-with-longmemeval-full.json --ceiling-calls 1150 --ceiling-cny 6
 *   pnpm eval:longmemeval-extract-pilot -- --check --record poc-longmemeval-extract-pilot-r506 \
 *     --fixture dir-with-longmemeval-full.json
 *
 * `--derive` turns the committed R502 residual ledger into the 22-target fixture (ids and classes
 * only, no transcript text). `--write` runs the paid pilot under both ceilings and writes the
 * record plus its readback lines. `--check` replays the record from its stored replies against
 * the targets and the released fixture and refuses a byte of drift. The key comes from
 * `DEEPSEEK_API_KEY`; nothing in this file prints or stores it.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_EXTRACT_FIXTURE_REL,
  extractPilotLines,
  checkExtractTargets,
  deriveExtractTargets,
  replayExtractPilot,
  runExtractPilot,
  type ExtractPilotRecord,
  type ExtractTargets,
} from '../longmemeval-extract-pilot.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_EXTRACT_TARGETS'] ?? repoRoot(LME_EXTRACT_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-extract-pilot-r506';
const RESIDUAL_PATH = 'eval/fixtures/longmemeval-residual-ledger.json';
const FULL_FIXTURE_FILE = 'longmemeval-full.json';
const DEFAULT_CEILING_CALLS = 1150;
const DEFAULT_CEILING_CNY = 6;
const DEFAULT_DEADLINE_MIN = 200;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-extract-pilot] ${message}\n`);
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

function readTargets(): { targets: ExtractTargets; sha256: string } {
  const text = readText(FIXTURE, 'extract targets fixture');
  let targets: ExtractTargets;
  try {
    targets = checkExtractTargets(parseJson(text, 'extract targets fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { targets, sha256: sha256(text) };
}

function fullFixture(fixtureDir: string): string {
  const text = readText(join(fixtureDir, FULL_FIXTURE_FILE), 'full LongMemEval-S fixture');
  if (sha256(text) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture is not the released LongMemEval-S fixture this round was registered against');
  }
  return text;
}

function derive(): void {
  const residualText = readText(repoRoot(RESIDUAL_PATH), 'residual ledger fixture');
  let targets: ExtractTargets;
  try {
    targets = deriveExtractTargets(parseJson(residualText, 'residual ledger fixture'), sha256(residualText));
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(targets, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-extract-pilot] derived ${FIXTURE} with ${String(targets.ids.length)} coverage-miss targets\n`,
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
    const stored = parseJson(readText(recordPath, 'record'), 'record') as ExtractPilotRecord;
    const { targets } = readTargets();
    const fixtureText = fullFixture(fixtureDir);
    let rebuilt: ExtractPilotRecord;
    try {
      rebuilt = await replayExtractPilot(stored, targets, fixtureText);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of extractPilotLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  if (fixtureDir === '') fail('--write needs --fixture <dir holding longmemeval-full.json>');
  const { targets, sha256: targetsSha256 } = readTargets();
  const fixtureText = fullFixture(fixtureDir);
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', DEFAULT_CEILING_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', DEFAULT_CEILING_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
  const clock = (): Date => new Date();
  const endpoint = process.env['DEEPSEEK_ENDPOINT'];
  const client = new LlmClient({
    apiKey: dispatchCredential(process.env),
    model,
    maxCalls: ceiling.calls,
    now: clock,
    deadline: Date.now() + deadlineMin * 60_000,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
  });
  const record = await runExtractPilot({
    targets,
    fixtureText,
    client,
    now: clock,
    model,
    ceiling,
    targetsSha256,
  });
  for (const line of extractPilotLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-extract-pilot] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

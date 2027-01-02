/**
 * R526 command: the 500-task paired accuracy arm for the rewrite selector.
 *
 *   pnpm eval:longmemeval-rewrite-arm -- --write --record poc-longmemeval-rewrite-arm-r526 \
 *     --full path/to/longmemeval-full.json --ceiling-calls 3000 --ceiling-cny 9 --concurrency 4
 *   pnpm eval:longmemeval-rewrite-arm -- --check --record poc-longmemeval-rewrite-arm-r526 \
 *     --full path/to/longmemeval-full.json
 *
 * `--write` dispatches one rewrite, two extractions, one answer and one judge per released task
 * under both ceilings and writes the record plus its readback lines. `--check` replays the record
 * from its stored replies against the released split, the R493 locus fixture, the R514 fixture and
 * the committed R500 48k baseline and refuses a byte of drift. The key comes from
 * `DEEPSEEK_API_KEY`; nothing in this file prints or stores it.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_RWA_BASELINE_ARM,
  LME_RWA_BASELINE_CALLS,
  LME_RWA_BASELINE_CNY,
  LME_RWA_BASELINE_CORRECT,
  LME_RWA_BASELINE_RECORD,
  LME_RWA_CNY,
  LME_RWA_CALLS,
  LME_RWA_RECORD,
  LME_RWA_TASKS,
  replayRewriteArmRecord,
  rewriteArmLines,
  runRewriteArm,
  type RewriteArmRecord,
  type RewriteArmSpec,
} from '../longmemeval-rewrite-arm.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA, dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FULL_FIXTURE_FILE = 'longmemeval-full.json';
const DEFAULT_CEILING_CALLS = LME_RWA_CALLS;
const DEFAULT_CEILING_CNY = LME_RWA_CNY;
const DEFAULT_DEADLINE_MIN = 120;
const DEFAULT_CONCURRENCY = 4;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-rewrite-arm] ${message}\n`);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fullFixture(fullPath: string): string {
  const text = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(text) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture is not the released LongMemEval-S fixture this round was registered against');
  }
  return text;
}

/** The staged R500 48k board: its arm, its bill and the per-task outcomes the pair counts. */
function baselineOf(path: string): {
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
  readonly outcomes: Readonly<Record<string, boolean>>;
} {
  const text = readText(path, 'staged baseline record');
  const doc = parseJson(text, 'staged baseline record');
  if (!isRecord(doc) || doc['schema'] !== MEMORY_LANE_DISPATCH_SCHEMA) {
    fail('the staged baseline is not a memory-lane-dispatch record');
  }
  if (doc['arm'] !== LME_RWA_BASELINE_ARM) {
    fail(`the staged baseline is ${String(doc['arm'])}, not ${LME_RWA_BASELINE_ARM}`);
  }
  const items = doc['items'];
  const totals = doc['totals'];
  if (!Array.isArray(items) || !isRecord(totals)) fail('the staged baseline carries no items or totals');
  if (items.length !== LME_RWA_TASKS) fail(`the staged baseline has ${String(items.length)} items, not ${String(LME_RWA_TASKS)}`);
  if (
    totals['correct'] !== LME_RWA_BASELINE_CORRECT ||
    totals['cny'] !== LME_RWA_BASELINE_CNY ||
    totals['calls'] !== LME_RWA_BASELINE_CALLS
  ) {
    fail('the staged baseline totals disagree with the committed R500 48k record');
  }
  const outcomes: Record<string, boolean> = {};
  for (const item of items as readonly unknown[]) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['correct'] !== 'boolean') {
      fail('the staged baseline item must carry an id and a correct flag');
    }
    outcomes[item['id']] = item['correct'];
  }
  return {
    arm: LME_RWA_BASELINE_ARM,
    record: LME_RWA_BASELINE_RECORD,
    sha256: sha256(text),
    correct: totals['correct'],
    cny: totals['cny'],
    calls: totals['calls'],
    outcomes,
  };
}

function specOf(
  fullText: string,
  model: string,
  ceiling: { readonly calls: number; readonly cny: number },
): RewriteArmSpec {
  const locusPath = process.env['POC_RWA_LOCUS'] ?? repoRoot('eval/fixtures/longmemeval-fact-locus.json');
  const r514Path =
    process.env['POC_RWA_R514'] ?? repoRoot('eval/fixtures/longmemeval-selective-index-r514.json');
  const baselinePath =
    process.env['POC_RWA_BASELINE'] ?? repoRoot(join('eval/results', `${LME_RWA_BASELINE_RECORD}.json`));
  return {
    model,
    ceiling,
    fixtureText: fullText,
    locusText: readText(locusPath, 'locus fixture'),
    r514Text: readText(r514Path, 'R514 fixture'),
    baseline: baselineOf(baselinePath),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const name = flagOf(argv, '--record') || LME_RWA_RECORD;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fullPath = flagOf(argv, '--full');
  if (fullPath === '') fail('this command needs --full <path to longmemeval-full.json>');
  const fullText = fullFixture(fullPath);
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as RewriteArmRecord;
    const spec = specOf(fullText, stored.model, {
      calls: stored.ceiling.calls,
      cny: stored.ceiling.cny,
    });
    let rebuilt: RewriteArmRecord;
    try {
      rebuilt = await replayRewriteArmRecord(stored, spec);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of rewriteArmLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', DEFAULT_CEILING_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', DEFAULT_CEILING_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
  const concurrency = numberFlag(argv, '--concurrency', DEFAULT_CONCURRENCY);
  const spec = specOf(fullText, model, ceiling);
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
  const record = await runRewriteArm({ spec, client, now: clock, concurrency });
  for (const line of rewriteArmLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-rewrite-arm] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

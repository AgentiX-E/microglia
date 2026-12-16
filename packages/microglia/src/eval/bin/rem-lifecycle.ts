/**
 * REM use-side memory lifecycle replication command: one committed fixture in, one recomputable
 * record out. Every number is arithmetic over the fixture — no model call, no embedding, no
 * benchmark run. The paper's reported numbers live in the fixture as reference only and never
 * decide a verdict.
 *
 *   pnpm eval:rem-lifecycle -- --record poc-rem-lifecycle-r331 --write
 *   pnpm eval:rem-lifecycle -- --check --record poc-rem-lifecycle-r331
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose form coverage,
 * compression, gate/eviction, lifecycle ablation or misfit verdict has drifted, so the use-side
 * memory narrative cannot silently disagree with the projection it cites.
 */
import { readFileSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  REM_LIFECYCLE_SCHEMA,
  buildRemLifecycle,
  checkRemLifecycle,
  remFixtureSha256,
  remLifecycleLines,
  type RemLifecycleInput,
  type RemLifecycleRecord,
} from '../rem-lifecycle.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_REM_LIFECYCLE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_REM_LIFECYCLE_FIXTURE'] ?? repoRoot('eval/fixtures/rem-lifecycle.json');
const RECORD_NAME = 'poc-rem-lifecycle';

function fail(message: string): never {
  process.stderr.write(`[rem-lifecycle] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): RemLifecycleInput {
  let text: string;
  try {
    text = readFileSync(FIXTURE, 'utf8');
  } catch {
    fail(`cannot read fixture ${FIXTURE}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail(`fixture ${FIXTURE} is not JSON`);
  }
  const input = parsed as RemLifecycleInput;
  // The source hash is derived from the actual bytes, never trusted from the fixture body.
  return {
    ...input,
    source: { path: 'eval/fixtures/rem-lifecycle.json', sha256: remFixtureSha256(Buffer.from(text, 'utf8')) },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as RemLifecycleRecord;
    if (record['schema'] !== REM_LIFECYCLE_SCHEMA) {
      fail(`'${recordFile}' is not a ${REM_LIFECYCLE_SCHEMA} record`);
    }
    try {
      checkRemLifecycle(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[rem-lifecycle] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: RemLifecycleRecord;
  try {
    record = buildRemLifecycle(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of remLifecycleLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[rem-lifecycle] wrote ${recordFile}\n`);
  }
}

await main();

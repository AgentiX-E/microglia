/**
 * Sequential-stopping command: one committed fixture in, one recomputable record out. Every
 * number is arithmetic over the fixture's three strategies and four trajectories — no model call,
 * no embedding, no benchmark run. The published savings live in the fixture as reference only.
 *
 *   pnpm eval:sequential-stopping -- --record poc-sequential-stopping-r334 --write
 *   pnpm eval:sequential-stopping -- --check --record poc-sequential-stopping-r334
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose anytime-valid,
 * ESS-saving, naive-peek or selector verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  SEQUENTIAL_STOPPING_SCHEMA,
  buildSequentialStopping,
  checkSequentialStopping,
  sha256Hex,
  sequentialStoppingLines,
  type SequentialStoppingInput,
  type SequentialStoppingRecord,
} from '../sequential-stopping.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_SEQUENTIAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_SEQUENTIAL_FIXTURE'] ?? repoRoot('eval/fixtures/sequential-stopping.json');
const RECORD_NAME = 'poc-sequential-stopping';

function fail(message: string): never {
  process.stderr.write(`[sequential-stopping] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): SequentialStoppingInput {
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
  const input = parsed as SequentialStoppingInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/sequential-stopping.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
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
    const record = stored as SequentialStoppingRecord;
    if (record['schema'] !== SEQUENTIAL_STOPPING_SCHEMA) {
      fail(`'${recordFile}' is not a ${SEQUENTIAL_STOPPING_SCHEMA} record`);
    }
    try {
      checkSequentialStopping(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[sequential-stopping] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: SequentialStoppingRecord;
  try {
    record = buildSequentialStopping(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of sequentialStoppingLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[sequential-stopping] wrote ${recordFile}\n`);
  }
}

await main();

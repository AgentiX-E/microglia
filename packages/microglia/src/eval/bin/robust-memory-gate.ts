/**
 * Robust-memory gate command: one committed fixture in, one recomputable record out.
 * Pure ECA arithmetic and a deterministic write-policy replay over synthetic episodes —
 * no model call, no embedding, no dispatch.
 *
 *   pnpm eval:robust-memory-gate -- --record poc-robust-memory-gate-r359 --write
 *   pnpm eval:robust-memory-gate -- --check --record poc-robust-memory-gate-r359
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROBUST_MEMORY_GATE_SCHEMA,
  buildRobustMemoryGate,
  checkRobustMemoryGate,
  robustMemoryGateLines,
  sha256Hex,
  type RobustMemoryInput,
  type RobustMemoryRecord,
} from '../robust-memory-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_ROBUST_MEMORY_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_ROBUST_MEMORY_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/robust-memory-gate.json');
const RECORD_NAME = 'poc-robust-memory-gate';

function fail(message: string): never {
  process.stderr.write(`[robust-memory-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): RobustMemoryInput {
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
  const input = parsed as RobustMemoryInput;
  if (input.schema !== ROBUST_MEMORY_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${ROBUST_MEMORY_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/robust-memory-gate.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const input = inputFromFixture();

  if (has('--check')) {
    let text: string;
    try {
      text = readFileSync(join(RESULT_DIR, `${recordName}.json`), 'utf8');
    } catch {
      fail(`cannot read record ${recordName}`);
    }
    let record: RobustMemoryRecord;
    try {
      record = JSON.parse(text) as RobustMemoryRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkRobustMemoryGate(record, input);
    for (const line of robustMemoryGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildRobustMemoryGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of robustMemoryGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error: unknown) {
  fail(String(error));
}

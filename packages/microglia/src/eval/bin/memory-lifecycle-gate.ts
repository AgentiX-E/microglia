/**
 * Memory-lifecycle gate command: one committed fixture in, one recomputable record out.
 * Pure persistence-execute-repair arithmetic and a deterministic lifecycle replay over synthetic
 * episodes — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:memory-lifecycle-gate -- --record poc-memory-lifecycle-gate-r360 --write
 *   pnpm eval:memory-lifecycle-gate -- --check --record poc-memory-lifecycle-gate-r360
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEMORY_LIFECYCLE_GATE_SCHEMA,
  buildMemoryLifecycleGate,
  checkMemoryLifecycleGate,
  memoryLifecycleGateLines,
  sha256Hex,
  type MemoryLifecycleInput,
  type MemoryLifecycleRecord,
} from '../memory-lifecycle-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_MEMORY_LIFECYCLE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_MEMORY_LIFECYCLE_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/memory-lifecycle-gate.json');
const RECORD_NAME = 'poc-memory-lifecycle-gate';

function fail(message: string): never {
  process.stderr.write(`[memory-lifecycle-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): MemoryLifecycleInput {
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
  const input = parsed as MemoryLifecycleInput;
  if (input.schema !== MEMORY_LIFECYCLE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${MEMORY_LIFECYCLE_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/memory-lifecycle-gate.json',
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
    let record: MemoryLifecycleRecord;
    try {
      record = JSON.parse(text) as MemoryLifecycleRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkMemoryLifecycleGate(record, input);
    for (const line of memoryLifecycleGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildMemoryLifecycleGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryLifecycleGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error: unknown) {
  fail(String(error));
}

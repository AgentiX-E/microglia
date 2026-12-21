/**
 * Memory control gate command: one committed fixture in, one recomputable record out.
 * MemCtrl control arithmetic, scope tables, tracing correlations, interventions,
 * rationale grounding and a deterministic 12-episode control replay — no model call,
 * no embedding, no network.
 *
 *   pnpm eval:memory-control-gate -- --record poc-memory-control-gate-r367 --write
 *   pnpm eval:memory-control-gate -- --check --record poc-memory-control-gate-r367
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEMORY_CONTROL_GATE_SCHEMA,
  buildMemoryControlGate,
  checkMemoryControlGate,
  memoryControlGateLines,
  mcSha256Hex,
  type McInput,
  type McRecord,
} from '../memory-control-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_MEMORY_CONTROL_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_MEMORY_CONTROL_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/memory-control-gate.json');
const RECORD_NAME = 'poc-memory-control-gate-r367';

function fail(message: string): never {
  process.stderr.write(`[memory-control-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): McInput {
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
  const input = parsed as McInput;
  if (input.schema !== MEMORY_CONTROL_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${MEMORY_CONTROL_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/memory-control-gate.json',
      sha256: mcSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: McRecord;
    try {
      record = JSON.parse(text) as McRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkMemoryControlGate(record, input);
    for (const line of memoryControlGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildMemoryControlGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryControlGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

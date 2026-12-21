/**
 * Operation-faithfulness gate command: one committed fixture in, one recomputable record out.
 * Dataset, protocol, main table, ablation, pollution cascade, interference types, invariants,
 * per-axis credit and a deterministic 12-operation replay — no model call, no embedding, no GPU.
 *
 *   pnpm eval:operation-faithfulness-gate -- --record poc-operation-faithfulness-gate-r365 --write
 *   pnpm eval:operation-faithfulness-gate -- --check --record poc-operation-faithfulness-gate-r365
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OPERATION_FAITHFULNESS_GATE_SCHEMA,
  buildOperationFaithfulnessGate,
  checkOperationFaithfulnessGate,
  operationFaithfulnessGateLines,
  ofSha256Hex,
  type OfInput,
  type OfRecord,
} from '../operation-faithfulness-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_OPERATION_FAITHFULNESS_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_OPERATION_FAITHFULNESS_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/operation-faithfulness-gate.json');
const RECORD_NAME = 'poc-operation-faithfulness-gate-r365';

function fail(message: string): never {
  process.stderr.write(`[operation-faithfulness-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): OfInput {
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
  const input = parsed as OfInput;
  if (input.schema !== OPERATION_FAITHFULNESS_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${OPERATION_FAITHFULNESS_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/operation-faithfulness-gate.json',
      sha256: ofSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: OfRecord;
    try {
      record = JSON.parse(text) as OfRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkOperationFaithfulnessGate(record, input);
    for (const line of operationFaithfulnessGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildOperationFaithfulnessGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of operationFaithfulnessGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

/**
 * Bounded retention gate command: one committed fixture in, one recomputable record out.
 * Pure arithmetic over the TraceRetain similarity-not-utility protocol — no model call,
 * no embedding, no dispatch.
 *
 *   pnpm eval:bounded-retention-gate -- --record poc-bounded-retention-gate-r344 --write
 *   pnpm eval:bounded-retention-gate -- --check --record poc-bounded-retention-gate-r344
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOUNDED_RETENTION_GATE_SCHEMA,
  buildBoundedRetentionGate,
  checkBoundedRetentionGate,
  sha256Hex,
  boundedRetentionGateLines,
  type BoundedRetentionInput,
  type BoundedRetentionRecord,
} from '../bounded-retention-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_BOUNDED_RETENTION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_BOUNDED_RETENTION_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/bounded-retention-gate.json');
const RECORD_NAME = 'poc-bounded-retention-gate';

function fail(message: string): never {
  process.stderr.write(`[bounded-retention-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): BoundedRetentionInput {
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
  const input = parsed as BoundedRetentionInput;
  if (input.schema !== BOUNDED_RETENTION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${BOUNDED_RETENTION_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/bounded-retention-gate.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

async function main(): Promise<void> {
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
    let record: BoundedRetentionRecord;
    try {
      record = JSON.parse(text) as BoundedRetentionRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkBoundedRetentionGate(record, input);
    for (const line of boundedRetentionGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildBoundedRetentionGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of boundedRetentionGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

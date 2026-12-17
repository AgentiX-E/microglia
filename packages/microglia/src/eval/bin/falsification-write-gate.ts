/**
 * Write-side falsification gate command: one committed fixture in, one recomputable record out.
 * Every number is arithmetic over two committed real artefacts (R323 paid ALFWorld reading, R314
 * four-replicate noise floor) transcribed into the fixture — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:falsification-write-gate -- --record poc-falsification-write-gate-r342 --write
 *   pnpm eval:falsification-write-gate -- --check --record poc-falsification-write-gate-r342
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FALSIFICATION_WRITE_GATE_SCHEMA,
  buildFalsificationWriteGate,
  checkFalsificationWriteGate,
  sha256Hex,
  falsificationWriteGateLines,
  type FalsificationWriteGateInput,
  type FalsificationWriteGateRecord,
} from '../falsification-write-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_FALSIFICATION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_FALSIFICATION_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/falsification-write-gate.json');
const RECORD_NAME = 'poc-falsification-write-gate';

function fail(message: string): never {
  process.stderr.write(`[falsification-write-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): FalsificationWriteGateInput {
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
  const input = parsed as FalsificationWriteGateInput;
  if (input.schema !== FALSIFICATION_WRITE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${FALSIFICATION_WRITE_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/falsification-write-gate.json',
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
    let record: FalsificationWriteGateRecord;
    try {
      record = JSON.parse(text) as FalsificationWriteGateRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkFalsificationWriteGate(record, input);
    for (const line of falsificationWriteGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildFalsificationWriteGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of falsificationWriteGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));

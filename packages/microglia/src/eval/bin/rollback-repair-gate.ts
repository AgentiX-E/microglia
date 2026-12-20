/**
 * Rollback-repair gate command: one committed fixture in, one recomputable record out.
 * Pure provenance-graph code and arithmetic over the post-failure memory recovery protocol —
 * no model call, no embedding, no dispatch.
 *
 *   pnpm eval:rollback-repair-gate -- --record poc-rollback-repair-gate-r348 --write
 *   pnpm eval:rollback-repair-gate -- --check --record poc-rollback-repair-gate-r348
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROLLBACK_REPAIR_GATE_SCHEMA,
  buildRollbackRepairGate,
  checkRollbackRepairGate,
  sha256Hex,
  rollbackRepairGateLines,
  type RollbackRepairInput,
  type RollbackRepairRecord,
} from '../rollback-repair-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_ROLLBACK_REPAIR_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_ROLLBACK_REPAIR_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/rollback-repair-gate.json');
const RECORD_NAME = 'poc-rollback-repair-gate';

function fail(message: string): never {
  process.stderr.write(`[rollback-repair-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): RollbackRepairInput {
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
  const input = parsed as RollbackRepairInput;
  if (input.schema !== ROLLBACK_REPAIR_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${ROLLBACK_REPAIR_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/rollback-repair-gate.json',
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
    let record: RollbackRepairRecord;
    try {
      record = JSON.parse(text) as RollbackRepairRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkRollbackRepairGate(record, input);
    for (const line of rollbackRepairGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildRollbackRepairGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of rollbackRepairGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

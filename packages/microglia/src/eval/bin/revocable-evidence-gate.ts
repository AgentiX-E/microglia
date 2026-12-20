/**
 * Revocable-evidence gate command: one committed fixture in, one recomputable record out.
 * Pure keyed-precedent lifecycle code and arithmetic over stale-memory revocation —
 * no model call, no embedding, no dispatch.
 *
 *   pnpm eval:revocable-evidence-gate -- --record poc-revocable-evidence-gate-r349 --write
 *   pnpm eval:revocable-evidence-gate -- --check --record poc-revocable-evidence-gate-r349
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REVOCABLE_EVIDENCE_GATE_SCHEMA,
  buildRevocableEvidenceGate,
  checkRevocableEvidenceGate,
  sha256Hex,
  revocableEvidenceGateLines,
  type RevocableEvidenceInput,
  type RevocableEvidenceRecord,
} from '../revocable-evidence-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_REVOCABLE_EVIDENCE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_REVOCABLE_EVIDENCE_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/revocable-evidence-gate.json');
const RECORD_NAME = 'poc-revocable-evidence-gate';

function fail(message: string): never {
  process.stderr.write(`[revocable-evidence-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): RevocableEvidenceInput {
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
  const input = parsed as RevocableEvidenceInput;
  if (input.schema !== REVOCABLE_EVIDENCE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${REVOCABLE_EVIDENCE_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/revocable-evidence-gate.json',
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
    let record: RevocableEvidenceRecord;
    try {
      record = JSON.parse(text) as RevocableEvidenceRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkRevocableEvidenceGate(record, input);
    for (const line of revocableEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildRevocableEvidenceGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of revocableEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

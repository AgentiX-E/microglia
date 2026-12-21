/**
 * Stale-retrieval gate command: one committed fixture in, one recomputable record out.
 * Anchored, anchor-free, reader, deployed-system, version-count, late-report, signal-corruption
 * and inventory arithmetic plus a deterministic controlled-pair replay — no model call, no
 * embedding, no dispatch.
 *
 *   pnpm eval:stale-retrieval-gate -- --record poc-stale-retrieval-gate-r361 --write
 *   pnpm eval:stale-retrieval-gate -- --check --record poc-stale-retrieval-gate-r361
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STALE_RETRIEVAL_GATE_SCHEMA,
  buildStaleRetrievalGate,
  checkStaleRetrievalGate,
  staleRetrievalGateLines,
  sha256Hex,
  type StaleRetrievalInput,
  type StaleRetrievalRecord,
} from '../stale-retrieval-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_STALE_RETRIEVAL_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_STALE_RETRIEVAL_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/stale-retrieval-gate.json');
const RECORD_NAME = 'poc-stale-retrieval-gate';

function fail(message: string): never {
  process.stderr.write(`[stale-retrieval-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): StaleRetrievalInput {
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
  const input = parsed as StaleRetrievalInput;
  if (input.schema !== STALE_RETRIEVAL_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${STALE_RETRIEVAL_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/stale-retrieval-gate.json',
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
    let record: StaleRetrievalRecord;
    try {
      record = JSON.parse(text) as StaleRetrievalRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkStaleRetrievalGate(record, input);
    for (const line of staleRetrievalGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildStaleRetrievalGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of staleRetrievalGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error: unknown) {
  fail(String(error));
}

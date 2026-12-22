/**
 * Monotonic retrieval paradox gate command: one committed fixture in, one
 * recomputable record out. Dataset matrix counts, Protocol 1 score/rank and
 * eligibility audits, BM25 stability, template coverage, Mem0 stochastic arm,
 * commitment control, chain calibration, six-system accuracy grid, paired
 * margins, retrieval coverage, failure decomposition, readout intervention,
 * per-revision snapshots, completeness diagnostic, escape routes, compaction
 * case study, closed-family achievability, 64 Wilson intervals and a
 * 12-scenario deterministic mechanism replay — no model call, no embedding,
 * no network.
 *
 *   pnpm eval:monotonic-retrieval-gate -- --record poc-monotonic-retrieval-gate-r372 --write
 *   pnpm eval:monotonic-retrieval-gate -- --check --record poc-monotonic-retrieval-gate-r372
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MRP_GATE_SCHEMA,
  buildMonotonicGate,
  checkMonotonicGate,
  monotonicGateLines,
  mrpSha256Hex,
  type MrpInput,
  type MrpRecord,
} from '../monotonic-retrieval-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_MRP_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_MRP_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/monotonic-retrieval-gate.json');
const RECORD_NAME = 'poc-monotonic-retrieval-gate-r372';

function fail(message: string): never {
  process.stderr.write(`[monotonic-retrieval-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): MrpInput {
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
  const input = parsed as MrpInput;
  if (input.schema !== MRP_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${MRP_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/monotonic-retrieval-gate.json',
      sha256: mrpSha256Hex(text),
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
    let record: MrpRecord;
    try {
      record = JSON.parse(text) as MrpRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkMonotonicGate(record, input);
    for (const line of monotonicGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildMonotonicGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of monotonicGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

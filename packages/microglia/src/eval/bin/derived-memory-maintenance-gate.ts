/**
 * Derived memory maintenance gate command: one committed fixture in, one recomputable
 * record out. DUNE DRM-bench arithmetic, derived-column margins, propagation accuracy,
 * old-answer residual, ablations, sensitivity, cost ratios and a deterministic 12-episode
 * graph-propagation replay — no model call, no embedding, no network.
 *
 *   pnpm eval:derived-memory-maintenance-gate -- --record poc-derived-memory-maintenance-gate-r368 --write
 *   pnpm eval:derived-memory-maintenance-gate -- --check --record poc-derived-memory-maintenance-gate-r368
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA,
  buildDerivedMemoryMaintenanceGate,
  checkDerivedMemoryMaintenanceGate,
  derivedMemoryMaintenanceGateLines,
  mdSha256Hex,
  type MdInput,
  type MdRecord,
} from '../derived-memory-maintenance-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_DERIVED_MEMORY_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_DERIVED_MEMORY_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/derived-memory-maintenance-gate.json');
const RECORD_NAME = 'poc-derived-memory-maintenance-gate-r368';

function fail(message: string): never {
  process.stderr.write(`[derived-memory-maintenance-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): MdInput {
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
  const input = parsed as MdInput;
  if (input.schema !== DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA}, got ${String(input.schema)}`,
    );
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/derived-memory-maintenance-gate.json',
      sha256: mdSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: MdRecord;
    try {
      record = JSON.parse(text) as MdRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkDerivedMemoryMaintenanceGate(record, input);
    for (const line of derivedMemoryMaintenanceGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildDerivedMemoryMaintenanceGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of derivedMemoryMaintenanceGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

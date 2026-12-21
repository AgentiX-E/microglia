/**
 * Memory-use calibration gate command: one committed fixture in, one recomputable record out.
 * Dataset, frontier, training, in-domain, localization, coefficient, judge, channel, mechanism,
 * transfer and a deterministic controlled-pair replay — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:memory-use-calibration-gate -- --record poc-memory-use-calibration-gate-r362 --write
 *   pnpm eval:memory-use-calibration-gate -- --check --record poc-memory-use-calibration-gate-r362
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEMORY_USE_CALIBRATION_GATE_SCHEMA,
  buildMemoryUseCalibrationGate,
  checkMemoryUseCalibrationGate,
  memoryUseCalibrationGateLines,
  sha256Hex,
  type MemoryUseCalibrationInput,
  type MemoryUseCalibrationRecord,
} from '../memory-use-calibration-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_MEMORY_USE_CALIBRATION_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_MEMORY_USE_CALIBRATION_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/memory-use-calibration-gate.json');
const RECORD_NAME = 'poc-memory-use-calibration-gate';

function fail(message: string): never {
  process.stderr.write(`[memory-use-calibration-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): MemoryUseCalibrationInput {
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
  const input = parsed as MemoryUseCalibrationInput;
  if (input.schema !== MEMORY_USE_CALIBRATION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${MEMORY_USE_CALIBRATION_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/memory-use-calibration-gate.json',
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
    let record: MemoryUseCalibrationRecord;
    try {
      record = JSON.parse(text) as MemoryUseCalibrationRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkMemoryUseCalibrationGate(record, input);
    for (const line of memoryUseCalibrationGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildMemoryUseCalibrationGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryUseCalibrationGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error: unknown) {
  fail(String(error));
}

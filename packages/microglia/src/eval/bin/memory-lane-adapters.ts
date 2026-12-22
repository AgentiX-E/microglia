/**
 * Memory lane adapter command: two real public samples in, one recomputable contract readback out.
 *
 *   pnpm eval:memory-lane-adapters -- --record poc-memory-lane-adapters-r373 --write
 *   pnpm eval:memory-lane-adapters -- --check --record poc-memory-lane-adapters-r373
 *
 * Counts, ordering, prompt placement, reply parsing, LoCoMo official F1 arithmetic and the ported
 * LongMemEval judge prompts are recomputed from the committed fixture bytes; no model call, no
 * embedding, no network. `--check` refuses a record that drifted from its fixtures.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEMORY_LANE_SCHEMA,
  buildMemoryLaneReadback,
  memoryLaneReadbackLines,
  type MemoryLaneReadback,
} from '../memory-lane-adapters.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LANE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const LONGMEM_FIXTURE =
  process.env['POC_LONGMEM_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE =
  process.env['POC_LOCOMO_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const RECORD_NAME = 'poc-memory-lane-adapters-r373';

function fail(message: string): never {
  process.stderr.write(`[memory-lane-adapters] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const longMemText = readText(LONGMEM_FIXTURE, 'longmemeval fixture');
  const locomoText = readText(LOCOMO_FIXTURE, 'locomo fixture');
  const record = buildMemoryLaneReadback(longMemText, locomoText);

  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    let stored: MemoryLaneReadback;
    try {
      stored = JSON.parse(text) as MemoryLaneReadback;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    if (stored.schema !== MEMORY_LANE_SCHEMA) {
      fail(`record schema mismatch: expected ${MEMORY_LANE_SCHEMA}, got ${String(stored.schema)}`);
    }
    if (JSON.stringify(stored) !== JSON.stringify(record)) {
      fail(`record ${recordName} drifted from its fixture recompute`);
    }
    for (const line of memoryLaneReadbackLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryLaneReadbackLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

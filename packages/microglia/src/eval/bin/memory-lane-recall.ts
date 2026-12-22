/**
 * Evidence-recall readback for the memory lane arms: a built record, or a check of a stored one.
 *
 *   pnpm eval:memory-lane-recall -- --write --record poc-memory-lane-recall-r379
 *   pnpm eval:memory-lane-recall -- --check --record poc-memory-lane-recall-r378
 *
 * Both forms are offline: no key, no network, no model. A build runs every preset in
 * `CORTEX_ARM_PRESETS` over both committed fixtures through the real cortex arm; the check recomputes
 * the arms the stored record names and requires it to match the stored JSON byte for byte, so a
 * record written before a later arm existed still verifies against the treatment it measured.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMemoryLaneRecallRecord,
  memoryLaneRecallLines,
  recordedRecallPresets,
  type MemoryLaneRecallRecord,
} from '../memory-lane-recall.js';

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
const RECORD_NAME = 'poc-memory-lane-recall-r379';

function fail(message: string): never {
  process.stderr.write(`[memory-lane-recall] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function readRecord(recordName: string): MemoryLaneRecallRecord {
  const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
  try {
    return JSON.parse(text) as MemoryLaneRecallRecord;
  } catch {
    fail(`record ${recordName} is not JSON`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const longMemEvalText = readText(LONGMEM_FIXTURE, 'LongMemEval fixture');
  const locomoText = readText(LOCOMO_FIXTURE, 'LoCoMo fixture');

  if (has('--check')) {
    const stored = readRecord(recordName);
    const built = await buildMemoryLaneRecallRecord(
      longMemEvalText,
      locomoText,
      recordedRecallPresets(stored),
    );
    if (JSON.stringify(stored) !== JSON.stringify(built)) {
      fail(`record ${recordName} drifted from its rebuild`);
    }
    for (const line of memoryLaneRecallLines(built)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte rebuild: ok\n');
    return;
  }

  const built = await buildMemoryLaneRecallRecord(longMemEvalText, locomoText);
  for (const line of memoryLaneRecallLines(built)) process.stdout.write(`${line}\n`);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(built, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${recordName}.json\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

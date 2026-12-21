/**
 * Use-time memory hallucination gate command: one committed fixture in, one recomputable record out.
 * Dataset, use-time types, carriers, conflict cells, library scaling, revision, composition,
 * cross-model, dialogue, negative results, decomposition, robustness, cost and a deterministic
 * 12-episode replay — no model call, no embedding, no GPU dispatch.
 *
 *   pnpm eval:use-time-memory-hallucination-gate -- --record poc-use-time-memory-hallucination-r364 --write
 *   pnpm eval:use-time-memory-hallucination-gate -- --check --record poc-use-time-memory-hallucination-r364
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA,
  buildUseTimeMemoryHallucinationGate,
  checkUseTimeMemoryHallucinationGate,
  useTimeMemoryHallucinationGateLines,
  umSha256Hex,
  type UmInput,
  type UmRecord,
} from '../use-time-memory-hallucination-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_USE_TIME_MEMORY_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_USE_TIME_MEMORY_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/use-time-memory-hallucination-gate.json');
const RECORD_NAME = 'poc-use-time-memory-hallucination-r364';

function fail(message: string): never {
  process.stderr.write(`[use-time-memory-hallucination-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): UmInput {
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
  const input = parsed as UmInput;
  if (input.schema !== USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/use-time-memory-hallucination-gate.json',
      sha256: umSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: UmRecord;
    try {
      record = JSON.parse(text) as UmRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkUseTimeMemoryHallucinationGate(record, input);
    for (const line of useTimeMemoryHallucinationGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildUseTimeMemoryHallucinationGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of useTimeMemoryHallucinationGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

/**
 * Speculation-contamination gate command: one committed fixture in, one recomputable record out.
 * Dataset, contamination, accuracy, controls, hedge curve, wording curve, field matching,
 * plan-typed baseline, held-out detail, second model, classifier, judge, products and a
 * deterministic 12-episode replay — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:speculation-contamination-gate -- --record poc-speculation-contamination-gate-r363 --write
 *   pnpm eval:speculation-contamination-gate -- --check --record poc-speculation-contamination-gate-r363
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SPECULATION_CONTAMINATION_GATE_SCHEMA,
  buildSpeculationContaminationGate,
  checkSpeculationContaminationGate,
  speculationContaminationGateLines,
  scSha256Hex,
  type SpeculationContaminationInput,
  type SpeculationContaminationRecord,
} from '../speculation-contamination-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_SPECULATION_CONTAMINATION_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_SPECULATION_CONTAMINATION_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/speculation-contamination-gate.json');
const RECORD_NAME = 'poc-speculation-contamination-gate';

function fail(message: string): never {
  process.stderr.write(`[speculation-contamination-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): SpeculationContaminationInput {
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
  const input = parsed as SpeculationContaminationInput;
  if (input.schema !== SPECULATION_CONTAMINATION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${SPECULATION_CONTAMINATION_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/speculation-contamination-gate.json',
      sha256: scSha256Hex(Buffer.from(text, 'utf8')),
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
    let record: SpeculationContaminationRecord;
    try {
      record = JSON.parse(text) as SpeculationContaminationRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkSpeculationContaminationGate(record, input);
    for (const line of speculationContaminationGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildSpeculationContaminationGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of speculationContaminationGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error: unknown) {
  fail(String(error));
}

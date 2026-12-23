/**
 * Memory complete-calibration gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-complete-calibration-gate -- --check --record poc-memory-complete-calibration-r391
 *   pnpm eval:memory-complete-calibration-gate -- --record poc-memory-complete-calibration-r391 --write
 *   pnpm eval:memory-complete-calibration-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose verdict drifted.
 * `--derive` regenerates the fixture from the committed R388 evidence-coverage fixture rows
 * (`POC_CC_SOURCE_FIXTURE` overrides the default path).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPLETE_CALIBRATION_GATE_METRIC,
  COMPLETE_CALIBRATION_GATE_SCHEMA,
  buildMemoryCompleteCalibrationGate,
  ccSha256Hex,
  checkMemoryCompleteCalibrationGate,
  memoryCompleteCalibrationGateLines,
  type CcInput,
  type CcRow,
  type CcSource,
  type MemoryCompleteCalibrationRecord,
} from '../memory-complete-calibration-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_CC_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_CC_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-complete-calibration-gate.json');
const SOURCE_FIXTURE =
  process.env['POC_CC_SOURCE_FIXTURE'] ??
  join(ROOT, 'eval/fixtures/memory-evidence-coverage-gate.json');
const RECORD_NAME = 'poc-memory-complete-calibration-r391';
const FIXTURE_REL = 'eval/fixtures/memory-complete-calibration-gate.json';

const REFERENCE = [
  'R384 full-split records: eval/results/poc-memory-lane-full-lme-r384.json (LongMemEval-S, 500) and eval/results/poc-memory-lane-full-locomo-r384.json (LoCoMo, 1,986).',
  'R388 evidence-coverage gate rows: eval/results/poc-memory-evidence-coverage-r388.json (complete-evidence accuracy 0.9643 LongMemEval-S, 0.7353 LoCoMo).',
  'Official gold evidence annotations: LongMemEval-S answer_session_ids and LoCoMo evidence turn ids, as carried by the adapters in memory-lane-adapters.ts.',
];

const NOTES = [
  'This gate re-slices the committed R388 evidence-coverage rows by question stratum to test whether complete-evidence error is flat or stratified; no model, embedding or network call is made.',
  'Every row recomputes from the committed R388 fixture bytes and the R384 full records behind them.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-complete-calibration-gate] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function fixtureInput(text: string): CcInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== COMPLETE_CALIBRATION_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${COMPLETE_CALIBRATION_GATE_SCHEMA}, got ${String(parsed['schema'])}`,
    );
  }
  return {
    ...(parsed as unknown as Omit<CcInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: ccSha256Hex(text) },
  };
}

function derive(): void {
  const sourceText = readText(SOURCE_FIXTURE, 'source fixture');
  const source = parseJson(sourceText, `source fixture ${SOURCE_FIXTURE}`) as {
    readonly rows?: readonly CcRow[];
    readonly sources?: readonly CcSource[];
  };
  if (!Array.isArray(source.rows) || !Array.isArray(source.sources)) {
    fail('source fixture must carry rows and sources');
  }
  const rows: CcRow[] = source.rows.map((row) => ({
    lane: row.lane,
    stratum: row.stratum,
    answerable: row.answerable,
    coverage: row.coverage,
    correct: row.correct,
  }));
  const sources: CcSource[] = source.sources.map((entry) => ({
    lane: entry.lane,
    record: entry.record,
    recordSha256: entry.recordSha256,
    fixture: entry.fixture,
    fixtureSha256: entry.fixtureSha256,
    derivedBy: 'pnpm eval:memory-complete-calibration-gate -- --derive',
  }));
  const next = {
    schema: COMPLETE_CALIBRATION_GATE_SCHEMA,
    metric: COMPLETE_CALIBRATION_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: ccSha256Hex(sourceText) },
    sources,
    rows,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(`derived ${String(rows.length)} rows into ${FIXTURE}\n`);
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  if (has('--derive')) {
    derive();
    return;
  }
  const recordName = flag('--record') || RECORD_NAME;
  const input = fixtureInput(readText(FIXTURE, 'fixture'));
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryCompleteCalibrationRecord;
    checkMemoryCompleteCalibrationGate(record, input);
    for (const line of memoryCompleteCalibrationGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryCompleteCalibrationGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryCompleteCalibrationGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

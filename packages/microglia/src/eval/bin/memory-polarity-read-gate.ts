/**
 * Memory polarity-read gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-polarity-read-gate -- --check --record poc-memory-polarity-read-gate-r395
 *   pnpm eval:memory-polarity-read-gate -- --record poc-memory-polarity-read-gate-r395 --write
 *   pnpm eval:memory-polarity-read-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the official LongMemEval-S full fixture and the committed R391 window record
 * from `POC_PR_LME_FIXTURE` and `POC_PR_WINDOW_RECORD`, and writes the knowledge-update rows.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PR_CONFIG,
  PR_GATE_METRIC,
  PR_GATE_SCHEMA,
  buildMemoryPolarityReadGate,
  checkMemoryPolarityReadGate,
  memoryPolarityReadLines,
  type MemoryPolarityReadRecord,
  type PrInput,
  type PrRowInput,
  type PrSource,
} from '../memory-polarity-read-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PR_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_PR_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-polarity-read-gate.json');
const RECORD_NAME = 'poc-memory-polarity-read-gate-r395';
const FIXTURE_REL = 'eval/fixtures/memory-polarity-read-gate.json';
const WINDOW_REL = 'eval/results/poc-memory-lane-full-lme-window-r391.json';

const REFERENCE = [
  'Official LongMemEval-S full fixture (sha256 fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211), knowledge-update stratum of 78 tasks.',
  'Committed full-split record of the R391 LongMemEval-S window arm (eval/results/poc-memory-lane-full-lme-window-r391.json).',
  'Read policy: memory/polarity-read.ts — questionPolarity, parsePolarityPackLines, polarityReadPack, polarityFrame.',
  'Gold-bearing line: the first evidence line whose pronoun- and article-invariant normalisation contains the gold value (memory-time-polarity-gate.valueMatches).',
];

const NOTES = [
  'This gate replays the product read-side polarity policy over the recorded window-arm packs; it makes no model, embedding or network call.',
  'A rank is the 1-based position of the first gold-bearing evidence line among the pack lines; mrr is the mean reciprocal rank over all 78 rows, absent gold counting zero.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-polarity-read-gate] ${message}\n`);
  process.exit(1);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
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

function fixtureInput(text: string): PrInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PR_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PR_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PrInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function derive(): void {
  const fixturePath = (process.env['POC_PR_LME_FIXTURE'] ?? '').trim();
  const windowPath = (process.env['POC_PR_WINDOW_RECORD'] ?? '').trim();
  if (fixturePath === '' || windowPath === '') {
    fail('POC_PR_LME_FIXTURE and POC_PR_WINDOW_RECORD must name the inputs');
  }
  const fixtureText = readText(fixturePath, 'LongMemEval-S full fixture');
  const windowText = readText(windowPath, 'R391 window record');
  const tasks = parseJson(fixtureText, 'LongMemEval-S full fixture');
  const record = parseJson(windowText, 'R391 window record');
  if (!Array.isArray(tasks)) fail('LongMemEval-S full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R391 window record must carry items');
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R391 window record item must carry an id');
    byId.set(item['id'], item);
  }
  const rows: PrRowInput[] = [];
  for (const task of tasks) {
    if (!isRecord(task) || task['question_type'] !== PR_CONFIG.stratum) continue;
    const id = task['question_id'];
    const question = task['question'];
    const gold = task['answer'];
    if (typeof id !== 'string' || typeof question !== 'string') fail('task must carry question_id and question');
    if (typeof gold !== 'string' && typeof gold !== 'number') fail('task must carry a string or number answer');
    const item = byId.get(id);
    if (item === undefined) fail(`R391 window record is missing task ${id}`);
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`task ${id} has no rendered pack`);
    if (typeof item['correct'] !== 'boolean') fail(`task ${id} has no boolean correctness`);
    rows.push({ id, question, gold: String(gold), correct: item['correct'], rendered: pack['rendered'] });
  }
  const fixtureSha = sha256Hex(fixtureText);
  const sources: PrSource[] = [
    {
      arm: 'window',
      record: WINDOW_REL,
      recordSha256: sha256Hex(windowText),
      fixture: 'longmemeval-full.json',
      fixtureSha256: fixtureSha,
      derivedBy: 'pnpm eval:memory-polarity-read-gate -- --derive',
    },
  ];
  const payload = { config: PR_CONFIG, sources, rows };
  const next = {
    schema: PR_GATE_SCHEMA,
    metric: PR_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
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
  const fixtureText = readText(FIXTURE, 'fixture');
  const input = fixtureInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryPolarityReadRecord;
    checkMemoryPolarityReadGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPolarityReadLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPolarityReadGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPolarityReadLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

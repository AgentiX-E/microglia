/**
 * Memory LoCoMo polarity gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-polarity-gate -- --check --record poc-memory-locomo-polarity-gate-r398
 *   pnpm eval:memory-locomo-polarity-gate -- --record poc-memory-locomo-polarity-gate-r398 --write
 *   pnpm eval:memory-locomo-polarity-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the official LoCoMo full fixture and the committed R392 window record from
 * `POC_LP_LOCOMO_FIXTURE` and `POC_LP_LOCOMO_RECORD`, and writes the 1,542 answerable rows.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POLARITY_LOCOMO_CONFIG,
  POLARITY_LOCOMO_GATE_METRIC,
  POLARITY_LOCOMO_GATE_SCHEMA,
  buildMemoryPolarityLocomoGate,
  checkMemoryPolarityLocomoGate,
  locomoRanks,
  memoryPolarityLocomoLines,
  type MemoryPolarityLocomoRecord,
  type PolarityLocomoCategory,
  type PolarityLocomoInput,
  type PolarityLocomoRow,
  type PolarityLocomoSource,
} from '../memory-locomo-polarity-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_LP_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_LP_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-polarity-gate.json');
const RECORD_NAME = 'poc-memory-locomo-polarity-gate-r398';
const FIXTURE_REL = 'eval/fixtures/memory-locomo-polarity-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions; 1,542 carry a gold answer).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Read policies: memory/polarity-read.ts — polarityReadPack (head) and polarityAppendPack (tail), questionPolarity, parsePolarityPackLines.',
  'Gold-bearing line: the first evidence line whose pronoun- and article-invariant normalisation contains the gold value (memory-time-polarity-gate.valueMatches).',
];

const NOTES = [
  'This gate replays the two product read policies over the recorded LoCoMo window-arm packs; it makes no model, embedding or network call.',
  'A rank is the 1-based position of the first gold-bearing evidence line among the pack lines; mrr is the mean reciprocal rank over all answerable rows, absent gold counting zero.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-polarity-gate] ${message}\n`);
  process.exit(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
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

function fixtureInput(text: string): PolarityLocomoInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== POLARITY_LOCOMO_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${POLARITY_LOCOMO_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PolarityLocomoInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const fixturePath = (process.env['POC_LP_LOCOMO_FIXTURE'] ?? '').trim();
  const recordPath = (process.env['POC_LP_LOCOMO_RECORD'] ?? '').trim();
  if (fixturePath === '' || recordPath === '') {
    fail('POC_LP_LOCOMO_FIXTURE and POC_LP_LOCOMO_RECORD must name the inputs');
  }
  const fixtureText = readText(fixturePath, 'LoCoMo full fixture');
  const recordText = readText(recordPath, 'R392 window record');
  const conversations = parseJson(fixtureText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R392 window record');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R392 window record must carry items');
  const qaById = new Map<string, Record<string, unknown>>();
  for (const conversation of conversations) {
    if (
      !isRecord(conversation) ||
      typeof conversation['sample_id'] !== 'string' ||
      !Array.isArray(conversation['qa'])
    ) {
      fail('LoCoMo conversation must carry sample_id and qa');
    }
    for (const [index, qa] of (conversation['qa'] as unknown[]).entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      qaById.set(`${conversation['sample_id']}:q${String(index)}`, qa);
    }
  }
  const rows: PolarityLocomoRow[] = [];
  let lines = 0;
  let datedLines = 0;
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R392 window record item must carry an id');
    const qa = qaById.get(item['id']);
    if (qa === undefined) fail(`R392 record names a question the fixture does not carry: ${item['id']}`);
    const question = qa['question'];
    const answer = qa['answer'];
    const category = qa['category'];
    if (typeof question !== 'string' || typeof answer !== 'string' || answer.length === 0) continue;
    if (typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`task ${item['id']} has no category 1..5`);
    }
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`task ${item['id']} has no rendered pack`);
    if (typeof item['correct'] !== 'boolean') fail(`task ${item['id']} has no boolean correctness`);
    const ranks = locomoRanks(pack['rendered'], question, answer);
    rows.push({
      id: item['id'],
      category: category as PolarityLocomoCategory,
      polarity: ranks.polarity,
      correct: item['correct'],
      rankBefore: ranks.rankBefore,
      rankAfterHead: ranks.rankAfterHead,
      rankAfterTail: ranks.rankAfterTail,
      framedHead: ranks.framedHead,
      framedTail: ranks.framedTail,
    });
    lines += ranks.lines;
    datedLines += ranks.datedLines;
  }
  const sources: PolarityLocomoSource[] = [
    {
      arm: POLARITY_LOCOMO_CONFIG.arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-polarity-gate -- --derive',
    },
  ];
  const payload = {
    config: POLARITY_LOCOMO_CONFIG,
    lineStats: { lines, datedLines },
    sources,
    rows,
  };
  const next = {
    schema: POLARITY_LOCOMO_GATE_SCHEMA,
    metric: POLARITY_LOCOMO_GATE_METRIC,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPolarityLocomoRecord;
    checkMemoryPolarityLocomoGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPolarityLocomoLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPolarityLocomoGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPolarityLocomoLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();


/**
 * Memory LoCoMo completion gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-completion-gate -- --check --record poc-memory-locomo-completion-gate-r400
 *   pnpm eval:memory-locomo-completion-gate -- --record poc-memory-locomo-completion-gate-r400 --write
 *   pnpm eval:memory-locomo-completion-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the official LoCoMo full fixture and the committed R392 window record from
 * `POC_LCOM_LOCOMO_FIXTURE` and `POC_LCOM_LOCOMO_RECORD`, and writes the 1,986 expansion rows.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPLETION_LOCOMO_CONFIG,
  COMPLETION_LOCOMO_GATE_METRIC,
  COMPLETION_LOCOMO_GATE_SCHEMA,
  buildMemoryCompletionLocomoGate,
  checkMemoryCompletionLocomoGate,
  locomoCompletionFeatures,
  memoryCompletionLocomoLines,
  type CompletionLocomoCategory,
  type CompletionLocomoInput,
  type CompletionLocomoRow,
  type CompletionLocomoSource,
  type CompletionSessionTurns,
  type MemoryCompletionLocomoRecord,
} from '../memory-locomo-completion-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_LCOM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_LCOM_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-completion-gate.json');
const RECORD_NAME = 'poc-memory-locomo-completion-gate-r400';
const FIXTURE_REL = 'eval/fixtures/memory-locomo-completion-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions; evidence strings verbatim, including two malformed tokens).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Turn text: the conversation sessions of the official fixture, keyed by session number and turn number of the dialogue id.',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken, the same tokenizer the LoCoMo scorer stems with.',
];

const NOTES = [
  'This gate measures evidence coverage and expansion cost over the 1,986 recorded LoCoMo window-arm packs; it makes no model, embedding or network call.',
  'Precision is gold turns among added turns across the whole split; meanChars is added characters per question averaged over all 1,986 rows.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-completion-gate] ${message}\n`);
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

function fixtureInput(text: string): CompletionLocomoInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== COMPLETION_LOCOMO_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${COMPLETION_LOCOMO_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<CompletionLocomoInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function sessionTurnsOf(conversation: Record<string, unknown>): CompletionSessionTurns {
  const sessions = new Map<number, Map<number, string>>();
  for (const [key, value] of Object.entries(conversation)) {
    const match = /^session_(\d+)$/.exec(key);
    if (match === null || !Array.isArray(value)) continue;
    const session = Number(match[1]);
    const turns = new Map<number, string>();
    for (const turn of value) {
      if (!isRecord(turn) || typeof turn['dia_id'] !== 'string') continue;
      const dia = /^D(\d+):(\d+)$/.exec(turn['dia_id']);
      if (dia === null) continue;
      turns.set(Number(dia[2]), typeof turn['text'] === 'string' ? turn['text'] : '');
    }
    sessions.set(session, turns);
  }
  return sessions;
}

function derive(): void {
  const fixturePath = (process.env['POC_LCOM_LOCOMO_FIXTURE'] ?? '').trim();
  const recordPath = (process.env['POC_LCOM_LOCOMO_RECORD'] ?? '').trim();
  if (fixturePath === '' || recordPath === '') {
    fail('POC_LCOM_LOCOMO_FIXTURE and POC_LCOM_LOCOMO_RECORD must name the inputs');
  }
  const fixtureText = readText(fixturePath, 'LoCoMo full fixture');
  const recordText = readText(recordPath, 'R392 window record');
  const conversations = parseJson(fixtureText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R392 window record');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R392 window record must carry items');
  const bySample = new Map<
    string,
    {
      readonly sessions: CompletionSessionTurns;
      readonly speakers: readonly string[];
      readonly qa: readonly Record<string, unknown>[];
    }
  >();
  for (const conversation of conversations) {
    if (
      !isRecord(conversation) ||
      typeof conversation['sample_id'] !== 'string' ||
      !Array.isArray(conversation['qa']) ||
      !isRecord(conversation['conversation'])
    ) {
      fail('LoCoMo conversation must carry sample_id, conversation and qa');
    }
    const conv = conversation['conversation'];
    const speakers = [conv['speaker_a'], conv['speaker_b']].filter((name): name is string => typeof name === 'string');
    if (speakers.length !== 2) fail(`conversation ${conversation['sample_id']} must name two speakers`);
    const qa = (conversation['qa'] as unknown[]).map((entry) => {
      if (!isRecord(entry)) fail('LoCoMo qa entry must be an object');
      return entry;
    });
    bySample.set(conversation['sample_id'], { sessions: sessionTurnsOf(conv), speakers, qa });
  }
  const rows: CompletionLocomoRow[] = [];
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R392 window record item must carry an id');
    const separator = item['id'].lastIndexOf(':q');
    if (separator < 0) fail(`task ${item['id']} has no sample prefix`);
    const sample = bySample.get(item['id'].slice(0, separator));
    const index = Number(item['id'].slice(separator + 2));
    if (sample === undefined || !Number.isInteger(index) || index < 0 || index >= sample.qa.length) {
      fail(`R392 record names a question the fixture does not carry: ${item['id']}`);
    }
    const qa = sample.qa[index]!;
    const question = qa['question'];
    const category = qa['category'];
    if (typeof question !== 'string' || typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`task ${item['id']} has no question or category 1..5`);
    }
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`task ${item['id']} has no rendered pack`);
    if (typeof item['correct'] !== 'boolean') fail(`task ${item['id']} has no boolean correctness`);
    const evidence = Array.isArray(qa['evidence'])
      ? (qa['evidence'] as unknown[]).filter((entry): entry is string => typeof entry === 'string')
      : [];
    const features = locomoCompletionFeatures(
      pack['rendered'],
      question,
      sample.speakers,
      evidence,
      sample.sessions,
    );
    rows.push({
      id: item['id'],
      category: category as CompletionLocomoCategory,
      correct: item['correct'],
      ...features,
    });
  }
  const sources: CompletionLocomoSource[] = [
    {
      arm: COMPLETION_LOCOMO_CONFIG.arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-completion-gate -- --derive',
    },
  ];
  const payload = { config: COMPLETION_LOCOMO_CONFIG, sources, rows };
  const next = {
    schema: COMPLETION_LOCOMO_GATE_SCHEMA,
    metric: COMPLETION_LOCOMO_GATE_METRIC,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryCompletionLocomoRecord;
    checkMemoryCompletionLocomoGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryCompletionLocomoLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryCompletionLocomoGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryCompletionLocomoLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

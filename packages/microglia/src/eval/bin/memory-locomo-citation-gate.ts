/**
 * Memory LoCoMo citation gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-citation-gate -- --derive
 *   pnpm eval:memory-locomo-citation-gate -- --record poc-memory-locomo-citation-gate-r406 --write
 *   pnpm eval:memory-locomo-citation-gate -- --check --record poc-memory-locomo-citation-gate-r406
 *
 * `--derive` reads the committed R392 LoCoMo record and the official LoCoMo full fixture from the
 * `POC_CITE_*` paths, checks each question's official evidence ids against the markers rendered in
 * its recorded pack, profiles missing multi-hop citations against the official turns, and writes
 * the 1,986-row fixture. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import { stemToken } from '../../protocol/index.js';
import {
  CITATION_CONFIG,
  CITATION_GATE_METRIC,
  CITATION_GATE_SCHEMA,
  buildMemoryCitationGate,
  checkMemoryCitationGate,
  memoryCitationLines,
  type CitationCategory,
  type CitationInput,
  type CitationRow,
  type CitationSource,
  type MemoryCitationGateRecord,
} from '../memory-locomo-citation-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR = process.env['POC_CITE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_CITE_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-citation-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-citation-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const RECORD_NAME = 'poc-memory-locomo-citation-gate-r406';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions with official evidence turn ids).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
];

const NOTES = [
  'Citation presence reads the rendered [D#:# @ ...] marker ids in each recorded pack against the question\'s official evidence list; no model or embedding call is made.',
  'Missing multi-hop citations are matched to official turns by dia_id to count zero question-term overlap and named-participant speech.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-citation-gate] ${message}\n`);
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

function envPath(name: string, fallback: string): string {
  const raw = (process.env[name] ?? '').trim();
  return raw === '' ? join(ROOT, fallback) : raw;
}

type OfficialTurn = { readonly speaker: string; readonly text: string };

function derive(): void {
  const recordText = readText(envPath('POC_CITE_RECORD', RECORD_REL), 'LoCoMo record');
  const fixtureText = readText(envPath('POC_CITE_LOCOMO_FIXTURE', '/tmp/full-fixtures/locomo-full.json'), 'LoCoMo full fixture');
  const record = parseJson(recordText, 'LoCoMo record');
  const fixture = parseJson(fixtureText, 'LoCoMo full fixture');
  if (!Array.isArray(fixture)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('LoCoMo record must carry items');

  const qaById = new Map<
    string,
    { readonly qa: Record<string, unknown>; readonly speakers: readonly string[]; readonly turns: ReadonlyMap<string, OfficialTurn> }
  >();
  for (const conversation of fixture) {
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
    const turns = new Map<string, OfficialTurn>();
    for (const value of Object.values(conv)) {
      if (!Array.isArray(value)) continue;
      for (const message of value) {
        if (isRecord(message) && typeof message['dia_id'] === 'string' && typeof message['speaker'] === 'string' && typeof message['text'] === 'string') {
          turns.set(message['dia_id'], { speaker: message['speaker'], text: message['text'] });
        }
      }
    }
    for (const [index, qa] of (conversation['qa'] as unknown[]).entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      qaById.set(`${conversation['sample_id']}:q${String(index)}`, { qa, speakers, turns });
    }
  }

  const rows: CitationRow[] = [];
  const seen = new Set<string>();
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('LoCoMo record item must carry an id');
    const id = raw['id'];
    if (seen.has(id)) fail(`LoCoMo record repeats ${id}`);
    seen.add(id);
    const entry = qaById.get(id);
    if (entry === undefined) fail(`LoCoMo fixture has no question ${id}`);
    const pack = raw['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`task ${id} has no rendered pack`);
    const question = entry.qa['question'];
    const category = entry.qa['category'];
    const evidence = entry.qa['evidence'];
    if (typeof question !== 'string' || typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`LoCoMo question ${id} has no question or category 1..5`);
    }
    if (!Array.isArray(evidence) || evidence.some((entryId) => typeof entryId !== 'string')) {
      fail(`LoCoMo question ${id} has no string evidence list`);
    }
    if (typeof raw['correct'] !== 'boolean') fail(`task ${id} has no boolean correctness`);
    const rendered = pack['rendered'];
    const presentIds = new Set([...rendered.matchAll(/\[(D\d+:\d+) @/g)].map((match) => match[1]!));
    const present = evidence.filter((evidenceId) => presentIds.has(evidenceId)).length;
    const speakerStems = new Set(
      entry.speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))),
    );
    const questionTerms = new Set(
      contentWords(question)
        .map((word) => stemToken(word))
        .filter((term) => !speakerStems.has(term)),
    );
    const named = entry.speakers.filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(question));
    let missingZeroOverlap = 0;
    let missingNamedSpeaker = 0;
    for (const evidenceId of evidence) {
      if (presentIds.has(evidenceId)) continue;
      const turn = entry.turns.get(evidenceId);
      if (turn === undefined) continue;
      const turnTerms = new Set(contentWords(turn.text).map((word) => stemToken(word)));
      let overlap = 0;
      for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
      if (overlap === 0) missingZeroOverlap += 1;
      if (named.length === 1 && turn.speaker === named[0]) missingNamedSpeaker += 1;
    }
    rows.push({
      id,
      category: category as CitationCategory,
      adversarial: category === 5,
      correct: raw['correct'],
      cited: evidence.length,
      present,
      missing: evidence.length - present,
      missingZeroOverlap,
      missingNamedSpeaker,
    });
  }

  const arm = isRecord(record) && typeof record['arm'] === 'string' ? record['arm'] : '';
  const sources: CitationSource[] = [
    {
      arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-citation-gate -- --derive',
    },
  ];
  const payload = { config: CITATION_CONFIG, sources, rows };
  const next = {
    schema: CITATION_GATE_SCHEMA,
    metric: CITATION_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): CitationInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== CITATION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${CITATION_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<CitationInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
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
    const record = parseJson(text, `record ${recordName}`) as MemoryCitationGateRecord;
    checkMemoryCitationGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryCitationLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryCitationGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryCitationLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

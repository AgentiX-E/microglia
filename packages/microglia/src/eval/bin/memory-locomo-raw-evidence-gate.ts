/**
 * Memory LoCoMo raw-evidence gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-raw-evidence-gate -- --derive
 *   pnpm eval:memory-locomo-raw-evidence-gate -- --record poc-memory-locomo-raw-evidence-gate-r415 --write
 *   pnpm eval:memory-locomo-raw-evidence-gate -- --check --record poc-memory-locomo-raw-evidence-gate-r415
 *
 * `--derive` reads the official LoCoMo full fixture, the committed R392 default-arm record and the
 * committed R413 staged-dispatch fixture, computes lexical gold-answer availability over the
 * governed pack, the official evidence turns and the raw transcript, and writes the 1,986 rows.
 * `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import { stemToken } from '../../protocol/index.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import {
  RAW_EVIDENCE_CONFIG,
  RAW_EVIDENCE_GATE_METRIC,
  RAW_EVIDENCE_GATE_SCHEMA,
  buildRawEvidenceGate,
  checkRawEvidenceGate,
  rawEvidenceGateLines,
  type MemoryRawEvidenceRecord,
  type RawEvidenceCategory,
  type RawEvidenceInput,
  type RawEvidenceRow,
  type RawEvidenceSource,
} from '../memory-locomo-raw-evidence-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RAWEVID_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RAWEVID_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-raw-evidence-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-raw-evidence-gate.json';
const RECORD_NAME = 'poc-memory-locomo-raw-evidence-gate-r415';

const LOCOMO_FIXTURE_REL = 'locomo-full.json';
const R392_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const R413_FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json';
const R413_RECORD_REL = 'eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 default LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Committed R413 staged-dispatch fixture and record (1,986 rows: baseCorrect and expectedOutcome per row).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken, the same tokenizer the LoCoMo scorer stems with.',
];

const NOTES = [
  'The gate compares lexical gold-answer availability across the governed rendered pack, the official evidence turns and the raw transcript; it makes no model, embedding or network call.',
  'The temporal governance contrast is the relative-time evidence slice: raw transcripts keep relative expressions while the governed pack resolves them against the session timestamp.',
];

const RELATIVE_TIME =
  /\b(?:yesterday|today|tomorrow|tonight|recently|ago|last\s+(?:week|weekend|night|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|next\s+(?:week|weekend|month|year)|the\s+other\s+day|a\s+few\s+(?:days|weeks))\b/i;

function fail(message: string): never {
  process.stderr.write(`[memory-raw-evidence] ${message}\n`);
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

function stemSet(text: string): Set<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

function derive(): void {
  const locomoPath = (process.env['POC_RAWEVID_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const fixtureText = readText(locomoPath, 'LoCoMo full fixture');
  const recordText = readText(join(ROOT, R392_RECORD_REL), 'R392 window record');
  const r413FixtureText = readText(join(ROOT, R413_FIXTURE_REL), 'R413 dispatch fixture');
  const r413RecordText = readText(join(ROOT, R413_RECORD_REL), 'R413 dispatch record');
  const conversations = parseJson(fixtureText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R392 window record');
  const staged = parseJson(r413FixtureText, 'R413 dispatch fixture');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R392 window record must carry items');
  if (!isRecord(staged) || !Array.isArray(staged['rows'])) fail('R413 dispatch fixture must carry rows');

  const qaById = new Map<
    string,
    { readonly answer: string; readonly evidence: readonly string[]; readonly speakerStems: ReadonlySet<string> }
  >();
  const transcriptByConv = new Map<string, string>();
  for (const conversation of conversations) {
    if (
      !isRecord(conversation) ||
      typeof conversation['sample_id'] !== 'string' ||
      !Array.isArray(conversation['qa']) ||
      !isRecord(conversation['conversation'])
    ) {
      fail('LoCoMo conversation must carry sample_id, conversation and qa');
    }
    const sid = conversation['sample_id'];
    const conv = conversation['conversation'];
    const speakers = [conv['speaker_a'], conv['speaker_b']].filter((name): name is string => typeof name === 'string');
    const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
    const turnsById = new Map<string, string>();
    const parts: string[] = [];
    for (const [key, value] of Object.entries(conv)) {
      if (!key.startsWith('session_') || key.endsWith('_date_time') || !Array.isArray(value)) continue;
      for (const turn of value) {
        if (!isRecord(turn)) continue;
        const text = typeof turn['text'] === 'string' ? turn['text'] : '';
        const caption = typeof turn['blip_caption'] === 'string' ? turn['blip_caption'] : '';
        const full = caption.length === 0 ? text : `${text} ${caption}`.trim();
        if (full.length === 0) continue;
        if (typeof turn['dia_id'] === 'string') turnsById.set(turn['dia_id'], full);
        parts.push(full);
      }
    }
    transcriptByConv.set(sid, parts.join(' '));
    for (const [index, qa] of conversation['qa'].entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      const answer = typeof qa['answer'] === 'string' ? qa['answer'] : '';
      const evidence = Array.isArray(qa['evidence'])
        ? qa['evidence'].filter((item): item is string => typeof item === 'string')
        : [];
      qaById.set(`${sid}:q${String(index)}`, {
        answer,
        evidence: evidence.map((diaId) => turnsById.get(diaId) ?? ''),
        speakerStems,
      });
    }
  }

  const packById = new Map<string, string>();
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R392 item must carry id');
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`R392 item ${item['id']} must carry a rendered pack`);
    packById.set(item['id'], pack['rendered']);
  }

  const rows: RawEvidenceRow[] = [];
  for (const raw of staged['rows']) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['baseCorrect'] !== 'boolean' ||
      typeof raw['citationMissing'] !== 'boolean' ||
      typeof raw['expectedOutcome'] !== 'string'
    ) {
      fail('R413 row must carry id, category, adversarial, baseCorrect, citationMissing and expectedOutcome');
    }
    const id = raw['id'];
    const qa = qaById.get(id);
    if (qa === undefined) fail(`no official qa for ${id}`);
    const pack = packById.get(id);
    if (pack === undefined) fail(`no R392 pack for ${id}`);
    const goldStems = new Set(
      [...stemSet(qa.answer)].filter((term) => !qa.speakerStems.has(term)),
    );
    const packTerms = stemSet(pack);
    const evidenceText = qa.evidence.join(' ');
    const evidenceTerms = stemSet(evidenceText);
    const transcriptTerms = stemSet(transcriptByConv.get(id.split(':')[0] ?? '') ?? '');
    const hitCount = (terms: ReadonlySet<string>): number =>
      [...goldStems].filter((term) => terms.has(term)).length;
    const outcome = raw['expectedOutcome'];
    const finalCorrect = outcome === 'abstained' ? raw['adversarial'] : raw['baseCorrect'];
    rows.push({
      id,
      category: raw['category'] as RawEvidenceCategory,
      adversarial: raw['adversarial'],
      baseCorrect: raw['baseCorrect'],
      finalCorrect,
      citationMissing: raw['citationMissing'],
      goldTerms: goldStems.size,
      packHits: hitCount(packTerms),
      rawEvidenceHits: hitCount(evidenceTerms),
      rawTranscriptHits: hitCount(transcriptTerms),
      relativeEvidence: RELATIVE_TIME.test(evidenceText),
      packTurns: locomoPackTurns(pack).length,
      datedTurns: (pack.match(/\[D\d+:\d+ @ [^\]]+\]/g) ?? []).length,
    });
  }

  const sources: RawEvidenceSource[] = [
    {
      record: R392_RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-raw-evidence-gate -- --derive',
    },
    {
      record: R413_RECORD_REL,
      recordSha256: sha256Hex(r413RecordText),
      fixture: R413_FIXTURE_REL,
      fixtureSha256: sha256Hex(r413FixtureText),
      derivedBy: 'pnpm eval:memory-locomo-raw-evidence-gate -- --derive',
    },
  ];
  const payload = { config: RAW_EVIDENCE_CONFIG, sources, rows };
  const next = {
    schema: RAW_EVIDENCE_GATE_SCHEMA,
    metric: RAW_EVIDENCE_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): RawEvidenceInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== RAW_EVIDENCE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${RAW_EVIDENCE_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<RawEvidenceInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryRawEvidenceRecord;
    checkRawEvidenceGate(record, input, sha256Hex(fixtureText));
    for (const line of rawEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildRawEvidenceGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of rawEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

/**
 * Memory LoCoMo read-residual gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-read-residual-gate -- --derive
 *   pnpm eval:memory-locomo-read-residual-gate -- --record poc-memory-locomo-read-residual-gate-r416 --write
 *   pnpm eval:memory-locomo-read-residual-gate -- --check --record poc-memory-locomo-read-residual-gate-r416
 *
 * `--derive` reads the official LoCoMo full fixture, the committed R392 base record, the R413
 * staged fixture/record and the R415 raw-evidence fixture, sorts every residual error into one
 * lexical bucket from the recorded reply and gold answer, and writes the 1,986 rows.
 * `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import { stemToken } from '../../protocol/index.js';
import {
  READ_RESIDUAL_CONFIG,
  READ_RESIDUAL_GATE_METRIC,
  READ_RESIDUAL_GATE_SCHEMA,
  buildReadResidualGate,
  checkReadResidualGate,
  readResidualGateLines,
  type MemoryReadResidualRecord,
  type ReadResidualCategory,
  type ReadResidualInput,
  type ReadResidualOutcome,
  type ReadResidualRow,
  type ReadResidualSource,
} from '../memory-locomo-read-residual-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_READRES_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_READRES_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-residual-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-residual-gate.json';
const RECORD_NAME = 'poc-memory-locomo-read-residual-gate-r416';

const LOCOMO_FIXTURE_REL = 'locomo-full.json';
const R392_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const R413_FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json';
const R413_RECORD_REL = 'eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json';
const R415_FIXTURE_REL = 'eval/fixtures/memory-locomo-raw-evidence-gate.json';
const R415_RECORD_REL = 'eval/results/poc-memory-locomo-raw-evidence-gate-r415.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 default LoCoMo window arm with recorded replies (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Committed R413 staged-dispatch fixture and record (1,986 rows: baseCorrect, flagged and expectedOutcome per row).',
  'Committed R415 raw-evidence fixture (pack availability floor) and record (residual pack-available count).',
];

const NOTES = [
  'The gate sorts the recorded residual errors by lexical reply/gold relation and staged outcome; it makes no model, embedding or network call.',
  'The bucket boundaries are exclusive: policy losses first, then goldless, abstention wording, exact/majority/partial/none gold stems, then adversarial rows by flag and outcome.',
];

const ABSTENTION =
  /\b(?:no information|not mentioned|not specified|unknown|unable|cannot|can't|no mention|not enough|no idea|doesn't say|does not say|none|nothing)\b/i;

function fail(message: string): never {
  process.stderr.write(`[memory-read-residual] ${message}\n`);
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
  const locomoPath = (process.env['POC_READRES_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const r392Text = readText(join(ROOT, R392_RECORD_REL), 'R392 window record');
  const r413FixtureText = readText(join(ROOT, R413_FIXTURE_REL), 'R413 dispatch fixture');
  const r413RecordText = readText(join(ROOT, R413_RECORD_REL), 'R413 dispatch record');
  const r415FixtureText = readText(join(ROOT, R415_FIXTURE_REL), 'R415 raw-evidence fixture');
  const r415RecordText = readText(join(ROOT, R415_RECORD_REL), 'R415 raw-evidence record');
  const conversations = parseJson(locomoText, 'LoCoMo full fixture');
  const base = parseJson(r392Text, 'R392 window record');
  const staged = parseJson(r413FixtureText, 'R413 dispatch fixture');
  const rawEvidence = parseJson(r415FixtureText, 'R415 raw-evidence fixture');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(base) || !Array.isArray(base['items'])) fail('R392 window record must carry items');
  if (!isRecord(staged) || !Array.isArray(staged['rows'])) fail('R413 dispatch fixture must carry rows');
  if (!isRecord(rawEvidence) || !Array.isArray(rawEvidence['rows'])) fail('R415 raw-evidence fixture must carry rows');

  const goldById = new Map<string, { readonly answer: string; readonly speakerStems: ReadonlySet<string> }>();
  for (const conversation of conversations) {
    if (!isRecord(conversation) || typeof conversation['sample_id'] !== 'string' || !Array.isArray(conversation['qa'])) {
      fail('LoCoMo conversation must carry sample_id and qa');
    }
    if (!isRecord(conversation['conversation'])) fail('LoCoMo conversation must carry conversation');
    const sid = conversation['sample_id'];
    const conv = conversation['conversation'];
    const speakers = [conv['speaker_a'], conv['speaker_b']].filter((name): name is string => typeof name === 'string');
    const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
    for (const [index, qa] of conversation['qa'].entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      goldById.set(`${sid}:q${String(index)}`, {
        answer: typeof qa['answer'] === 'string' ? qa['answer'] : '',
        speakerStems,
      });
    }
  }

  const replyById = new Map<string, string>();
  for (const item of base['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R392 item must carry id');
    const answer = item['answer'];
    if (!isRecord(answer) || typeof answer['reply'] !== 'string') fail(`R392 item ${item['id']} must carry a reply`);
    replyById.set(item['id'], answer['reply']);
  }

  const availabilityById = new Map<string, boolean>();
  for (const raw of rawEvidence['rows']) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['goldTerms'] !== 'number' ||
      typeof raw['packHits'] !== 'number'
    ) {
      fail('R415 row must carry id, goldTerms and packHits');
    }
    const goldTerms = raw['goldTerms'];
    const packHits = raw['packHits'];
    if (goldTerms < 0 || packHits < 0 || packHits > goldTerms) fail(`R415 row ${raw['id']} has invalid hit counts`);
    availabilityById.set(raw['id'], goldTerms > 0 && packHits / goldTerms >= READ_RESIDUAL_CONFIG.majorityShare);
  }

  const rows: ReadResidualRow[] = [];
  for (const raw of staged['rows']) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['baseCorrect'] !== 'boolean' ||
      typeof raw['citationMissing'] !== 'boolean' ||
      typeof raw['flagged'] !== 'boolean' ||
      typeof raw['expectedOutcome'] !== 'string'
    ) {
      fail('R413 row must carry id, category, adversarial, baseCorrect, citationMissing, flagged and expectedOutcome');
    }
    const id = raw['id'];
    const outcome = raw['expectedOutcome'];
    if (outcome !== 'outside' && outcome !== 'released' && outcome !== 'abstained') {
      fail(`R413 row ${id} has invalid expectedOutcome ${outcome}`);
    }
    const gold = goldById.get(id);
    if (gold === undefined) fail(`no official qa for ${id}`);
    const reply = replyById.get(id);
    if (reply === undefined) fail(`no R392 reply for ${id}`);
    const packAvailable = availabilityById.get(id);
    if (packAvailable === undefined) fail(`no R415 availability for ${id}`);
    const goldStems = new Set([...stemSet(gold.answer)].filter((term) => !gold.speakerStems.has(term)));
    const replyStems = stemSet(reply);
    const replyGoldHits = [...goldStems].filter((term) => replyStems.has(term)).length;
    const trimmedGold = gold.answer.trim().toLowerCase();
    const exactSubstring = trimmedGold.length > 0 && reply.toLowerCase().includes(trimmedGold);
    const adversarial = raw['adversarial'];
    const outcomeValue = outcome as ReadResidualOutcome;
    const finalCorrect = outcomeValue === 'abstained' ? adversarial : raw['baseCorrect'];
    rows.push({
      id,
      category: raw['category'] as ReadResidualCategory,
      adversarial,
      baseCorrect: raw['baseCorrect'],
      finalCorrect,
      citationMissing: raw['citationMissing'],
      outcome: outcomeValue,
      flagged: raw['flagged'],
      goldTerms: goldStems.size,
      replyGoldHits,
      exactSubstring,
      abstentionReply: ABSTENTION.test(reply),
      replyTokens: contentWords(reply).length,
      replyChars: reply.length,
      packAvailable,
    });
  }

  const derivedBy = 'pnpm eval:memory-locomo-read-residual-gate -- --derive';
  const sources: ReadResidualSource[] = [
    {
      record: R392_RECORD_REL,
      recordSha256: sha256Hex(r392Text),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(locomoText),
      derivedBy,
    },
    {
      record: R413_RECORD_REL,
      recordSha256: sha256Hex(r413RecordText),
      fixture: R413_FIXTURE_REL,
      fixtureSha256: sha256Hex(r413FixtureText),
      derivedBy,
    },
    {
      record: R415_RECORD_REL,
      recordSha256: sha256Hex(r415RecordText),
      fixture: R415_FIXTURE_REL,
      fixtureSha256: sha256Hex(r415FixtureText),
      derivedBy,
    },
  ];
  const payload = { config: READ_RESIDUAL_CONFIG, sources, rows };
  const next = {
    schema: READ_RESIDUAL_GATE_SCHEMA,
    metric: READ_RESIDUAL_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): ReadResidualInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_RESIDUAL_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_RESIDUAL_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadResidualInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryReadResidualRecord;
    checkReadResidualGate(record, input, sha256Hex(fixtureText));
    for (const line of readResidualGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadResidualGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readResidualGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

/**
 * Memory LoCoMo premise gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-premise-gate -- --check --record poc-memory-locomo-premise-gate-r399
 *   pnpm eval:memory-locomo-premise-gate -- --record poc-memory-locomo-premise-gate-r399 --write
 *   pnpm eval:memory-locomo-premise-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the official LoCoMo full fixture and the committed R392 window record from
 * `POC_LPREM_LOCOMO_FIXTURE` and `POC_LPREM_LOCOMO_RECORD`, and writes the 1,986 feature rows.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PREMISE_LOCOMO_CONFIG,
  PREMISE_LOCOMO_GATE_METRIC,
  PREMISE_LOCOMO_GATE_SCHEMA,
  buildMemoryPremiseLocomoGate,
  checkMemoryPremiseLocomoGate,
  locomoPremiseFeatures,
  memoryPremiseLocomoLines,
  type MemoryPremiseLocomoRecord,
  type PremiseLocomoCategory,
  type PremiseLocomoInput,
  type PremiseLocomoRow,
  type PremiseLocomoSource,
} from '../memory-locomo-premise-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_LPREM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_LPREM_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-premise-gate.json');
const RECORD_NAME = 'poc-memory-locomo-premise-gate-r399';
const FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken, the same tokenizer the LoCoMo scorer stems with.',
  'Adversarial correctness is the official locomoItemMetric category-5 phrase test (no information available / not mentioned).',
];

const NOTES = [
  'This gate reads the 1,986 recorded LoCoMo window-arm packs and replies; it makes no model, embedding or network call.',
  'Each rule prices a deterministic abstain filter against recorded correctness: a flagged adversarial row that was wrong adds one, a flagged answerable row that was right loses one.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-premise-gate] ${message}\n`);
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

function fixtureInput(text: string): PremiseLocomoInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PREMISE_LOCOMO_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PREMISE_LOCOMO_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PremiseLocomoInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const fixturePath = (process.env['POC_LPREM_LOCOMO_FIXTURE'] ?? '').trim();
  const recordPath = (process.env['POC_LPREM_LOCOMO_RECORD'] ?? '').trim();
  if (fixturePath === '' || recordPath === '') {
    fail('POC_LPREM_LOCOMO_FIXTURE and POC_LPREM_LOCOMO_RECORD must name the inputs');
  }
  const fixtureText = readText(fixturePath, 'LoCoMo full fixture');
  const recordText = readText(recordPath, 'R392 window record');
  const conversations = parseJson(fixtureText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R392 window record');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R392 window record must carry items');
  const qaById = new Map<string, { readonly qa: Record<string, unknown>; readonly speakers: readonly string[] }>();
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
    for (const [index, qa] of (conversation['qa'] as unknown[]).entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      qaById.set(`${conversation['sample_id']}:q${String(index)}`, { qa, speakers });
    }
  }
  const rows: PremiseLocomoRow[] = [];
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string') fail('R392 window record item must carry an id');
    const entry = qaById.get(item['id']);
    if (entry === undefined) fail(`R392 record names a question the fixture does not carry: ${item['id']}`);
    const { qa, speakers } = entry;
    const question = qa['question'];
    const category = qa['category'];
    if (typeof question !== 'string' || typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`task ${item['id']} has no question or category 1..5`);
    }
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`task ${item['id']} has no rendered pack`);
    const answer = item['answer'];
    if (!isRecord(answer) || typeof answer['reply'] !== 'string') fail(`task ${item['id']} has no recorded reply`);
    if (typeof item['correct'] !== 'boolean') fail(`task ${item['id']} has no boolean correctness`);
    const adversarialAnswer = typeof qa['adversarial_answer'] === 'string' ? qa['adversarial_answer'] : undefined;
    const features = locomoPremiseFeatures(
      pack['rendered'],
      question,
      answer['reply'],
      speakers,
      adversarialAnswer,
    );
    rows.push({
      id: item['id'],
      category: category as PremiseLocomoCategory,
      adversarial: category === 5,
      correct: item['correct'],
      replyAbstains: features.replyAbstains,
      replyMatchesAdversarial: features.replyMatchesAdversarial,
      namedSpeaker: features.namedSpeaker,
      subjectMismatch: features.subjectMismatch,
      supportHits: features.supportHits,
      supportTerms: features.supportTerms,
      groundedHits: features.groundedHits,
      groundedTerms: features.groundedTerms,
    });
  }
  const sources: PremiseLocomoSource[] = [
    {
      arm: PREMISE_LOCOMO_CONFIG.arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-premise-gate -- --derive',
    },
  ];
  const payload = { config: PREMISE_LOCOMO_CONFIG, sources, rows };
  const next = {
    schema: PREMISE_LOCOMO_GATE_SCHEMA,
    metric: PREMISE_LOCOMO_GATE_METRIC,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPremiseLocomoRecord;
    checkMemoryPremiseLocomoGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPremiseLocomoLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPremiseLocomoGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPremiseLocomoLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

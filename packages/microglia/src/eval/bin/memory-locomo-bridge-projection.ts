/**
 * Memory LoCoMo bridge projection command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-bridge-projection -- --derive
 *   pnpm eval:memory-locomo-bridge-projection -- --record poc-memory-locomo-bridge-projection-gate-r409 --write
 *   pnpm eval:memory-locomo-bridge-projection -- --check --record poc-memory-locomo-bridge-projection-gate-r409
 *
 * `--derive` reads the committed R392 LoCoMo record and the official LoCoMo full fixture from the
 * `POC_BRIDGE_*` paths and projects one-hop entity bridges: for each question the turns its
 * rendered pack carries are anchors, every other turn of the conversation sharing at least
 * `sharedStemFloor` content stems with an anchor is a candidate, and the top `topK` are taken. A
 * missing official citation covered by the bridge counts as recovered. No model or embedding call
 * is made. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import { stemToken } from '../../protocol/index.js';
import {
  BRIDGE_CONFIG,
  BRIDGE_PROJECTION_METRIC,
  BRIDGE_PROJECTION_SCHEMA,
  buildMemoryBridgeProjection,
  checkMemoryBridgeProjection,
  memoryBridgeProjectionLines,
  type BridgeCategory,
  type BridgeProjectionInput,
  type BridgeProjectionRow,
  type BridgeProjectionSource,
  type MemoryBridgeProjectionRecord,
} from '../memory-locomo-bridge-projection.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR = process.env['POC_BRIDGE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_BRIDGE_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-bridge-projection-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-bridge-projection-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const RECORD_NAME = 'poc-memory-locomo-bridge-projection-gate-r409';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions with official evidence turn ids).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
];

const NOTES = [
  'Bridge candidates are ranked by shared content stems with the turns the recorded pack carries, speaker names excluded; the ranking never reads the evidence list.',
  'Recovery scores the bridge against the official evidence ids; no model or embedding call is made and the cost is a character upper bound.',
  'The registered promotion floors (5% of missing citations, 5% of zero-overlap missing citations, one point of recall, CNY 3) are not met, so no paid bridge arm is dispatched; a paid arm is only justified after a mechanism clears them.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-bridge-projection] ${message}\n`);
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
  if (raw !== '') return raw;
  return fallback.startsWith('/') ? fallback : join(ROOT, fallback);
}

function stemSet(text: string, excluded: ReadonlySet<string>): Set<string> {
  const stems = new Set<string>();
  for (const word of contentWords(text)) {
    const stem = stemToken(word);
    if (!excluded.has(stem)) stems.add(stem);
  }
  return stems;
}

type OfficialTurn = { readonly diaId: string; readonly speaker: string; readonly text: string; readonly order: number };

type ParsedConversation = {
  readonly sampleId: string;
  readonly speakers: readonly string[];
  readonly turns: ReadonlyMap<string, OfficialTurn>;
  readonly ordered: readonly OfficialTurn[];
  readonly qa: readonly unknown[];
};

function sessionOrder(key: string): number {
  const match = /(\d+)$/.exec(key);
  return match === null ? Number.MAX_SAFE_INTEGER : Number(match[1]);
}

function conversationOf(conversation: unknown): ParsedConversation {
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
  const ordered: OfficialTurn[] = [];
  const turns = new Map<string, OfficialTurn>();
  const sessionKeys = Object.keys(conv)
    .filter((key) => Array.isArray(conv[key]))
    .sort((left, right) => sessionOrder(left) - sessionOrder(right));
  for (const key of sessionKeys) {
    for (const message of conv[key] as unknown[]) {
      if (
        isRecord(message) &&
        typeof message['dia_id'] === 'string' &&
        typeof message['speaker'] === 'string' &&
        typeof message['text'] === 'string' &&
        !turns.has(message['dia_id'])
      ) {
        const turn = {
          diaId: message['dia_id'],
          speaker: message['speaker'],
          text: message['text'],
          order: ordered.length,
        };
        ordered.push(turn);
        turns.set(turn.diaId, turn);
      }
    }
  }
  return {
    sampleId: conversation['sample_id'],
    speakers,
    turns,
    ordered,
    qa: conversation['qa'] as readonly unknown[],
  };
}

function derive(): void {
  const recordText = readText(envPath('POC_BRIDGE_RECORD', RECORD_REL), 'LoCoMo record');
  const fixtureText = readText(
    envPath('POC_BRIDGE_LOCOMO_FIXTURE', '/tmp/full-fixtures/locomo-full.json'),
    'LoCoMo full fixture',
  );
  const record = parseJson(recordText, 'LoCoMo record');
  const fixture = parseJson(fixtureText, 'LoCoMo full fixture');
  if (!Array.isArray(fixture)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('LoCoMo record must carry items');

  const views = new Map<
    string,
    {
      readonly qa: Record<string, unknown>;
      readonly speakers: readonly string[];
      readonly turns: ReadonlyMap<string, OfficialTurn>;
      readonly ordered: readonly OfficialTurn[];
    }
  >();
  for (const conversation of fixture) {
    const parsed = conversationOf(conversation);
    for (const [index, qa] of parsed.qa.entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      views.set(`${parsed.sampleId}:q${String(index)}`, {
        qa,
        speakers: parsed.speakers,
        turns: parsed.turns,
        ordered: parsed.ordered,
      });
    }
  }

  const rows: BridgeProjectionRow[] = [];
  const seen = new Set<string>();
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('LoCoMo record item must carry an id');
    const id = raw['id'];
    if (seen.has(id)) fail(`LoCoMo record repeats ${id}`);
    seen.add(id);
    const entry = views.get(id);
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
    const speakerStems = new Set<string>();
    for (const speaker of entry.speakers) {
      for (const word of contentWords(speaker)) speakerStems.add(stemToken(word));
    }
    const anchorStems = new Set<string>();
    for (const diaId of presentIds) {
      const turn = entry.turns.get(diaId);
      if (turn === undefined) continue;
      for (const stem of stemSet(turn.text, speakerStems)) anchorStems.add(stem);
    }
    const candidates: { readonly turn: OfficialTurn; readonly shared: number }[] = [];
    for (const turn of entry.ordered) {
      if (presentIds.has(turn.diaId)) continue;
      let shared = 0;
      for (const stem of stemSet(turn.text, speakerStems)) if (anchorStems.has(stem)) shared += 1;
      if (shared >= BRIDGE_CONFIG.sharedStemFloor) candidates.push({ turn, shared });
    }
    candidates.sort((left, right) => right.shared - left.shared || left.turn.order - right.turn.order);
    const bridgeTurns = candidates.slice(0, BRIDGE_CONFIG.topK).map((candidate) => candidate.turn);
    const bridgeIds = new Set(bridgeTurns.map((turn) => turn.diaId));
    const evidenceIds = evidence as readonly string[];
    const present = evidenceIds.filter((evidenceId) => presentIds.has(evidenceId)).length;
    const missingIds = evidenceIds.filter((evidenceId) => !presentIds.has(evidenceId));
    const questionTerms = stemSet(question, speakerStems);
    const named = entry.speakers.filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(question));
    let zeroOverlapMissing = 0;
    let zeroOverlapBridged = 0;
    let namedSpeakerMissing = 0;
    let namedSpeakerBridged = 0;
    for (const evidenceId of missingIds) {
      const turn = entry.turns.get(evidenceId);
      if (turn === undefined) continue;
      const turnStems = stemSet(turn.text, new Set<string>());
      let overlap = 0;
      for (const term of questionTerms) if (turnStems.has(term)) overlap += 1;
      if (overlap === 0) {
        zeroOverlapMissing += 1;
        if (bridgeIds.has(evidenceId)) zeroOverlapBridged += 1;
      }
      if (named.length === 1 && turn.speaker === named[0]) {
        namedSpeakerMissing += 1;
        if (bridgeIds.has(evidenceId)) namedSpeakerBridged += 1;
      }
    }
    rows.push({
      id,
      category: category as BridgeCategory,
      adversarial: category === 5,
      correct: raw['correct'],
      cited: evidenceIds.length,
      present,
      missing: missingIds.length,
      bridgeTurns: bridgeTurns.length,
      bridged: missingIds.filter((evidenceId) => bridgeIds.has(evidenceId)).length,
      zeroOverlapMissing,
      zeroOverlapBridged,
      namedSpeakerMissing,
      namedSpeakerBridged,
      extraChars: bridgeTurns.reduce((sum, turn) => sum + turn.text.length + BRIDGE_CONFIG.markerChars, 0),
    });
  }

  const arm = typeof record['arm'] === 'string' ? record['arm'] : '';
  const sources: BridgeProjectionSource[] = [
    {
      arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(recordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixtureText),
      derivedBy: 'pnpm eval:memory-locomo-bridge-projection -- --derive',
    },
  ];
  const payload = { config: BRIDGE_CONFIG, sources, rows };
  const next = {
    schema: BRIDGE_PROJECTION_SCHEMA,
    metric: BRIDGE_PROJECTION_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): BridgeProjectionInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== BRIDGE_PROJECTION_SCHEMA) {
    fail(`fixture schema mismatch: expected ${BRIDGE_PROJECTION_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<BridgeProjectionInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryBridgeProjectionRecord;
    checkMemoryBridgeProjection(record, input, sha256Hex(fixtureText));
    for (const line of memoryBridgeProjectionLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryBridgeProjection(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryBridgeProjectionLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

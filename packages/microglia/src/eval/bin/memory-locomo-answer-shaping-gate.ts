/**
 * Memory LoCoMo answer-shaping gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-answer-shaping-gate -- --derive
 *   pnpm eval:memory-locomo-answer-shaping-gate -- --record poc-memory-locomo-answer-shaping-gate-r417 --write
 *   pnpm eval:memory-locomo-answer-shaping-gate -- --check --record poc-memory-locomo-answer-shaping-gate-r417
 *
 * `--derive` reads the official LoCoMo full fixture, the committed R392 base replies and the R413
 * staged outcomes, re-scores the recorded replies and two fixed lexical shapers with the official
 * item metric, and writes the 1,986 rows. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import {
  LOCOMO_CORRECT_THRESHOLD,
  LOCOMO_LANE,
  locomoItemMetric,
  type LocomoCategory,
  type LocomoTask,
} from '../memory-lane-adapters.js';
import {
  ANSWER_SHAPING_CONFIG,
  ANSWER_SHAPING_GATE_METRIC,
  ANSWER_SHAPING_GATE_SCHEMA,
  buildAnswerShapingGate,
  checkAnswerShapingGate,
  answerShapingGateLines,
  type AnswerShapingCategory,
  type AnswerShapingInput,
  type AnswerShapingOutcome,
  type AnswerShapingRow,
  type AnswerShapingSource,
  type MemoryAnswerShapingRecord,
} from '../memory-locomo-answer-shaping-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_SHAPING_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_SHAPING_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-answer-shaping-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-answer-shaping-gate.json';
const RECORD_NAME = 'poc-memory-locomo-answer-shaping-gate-r417';

const LOCOMO_FIXTURE_REL = 'locomo-full.json';
const R392_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const R413_FIXTURE_REL = 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json';
const R413_RECORD_REL = 'eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 default LoCoMo window arm with recorded replies (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Committed R413 staged-dispatch record (expected outcomes per row: outside, released or abstained).',
  'Official LoCoMo item metric and 0.5 threshold from eval/memory-lane-adapters.locomoItemMetric.',
];

const NOTES = [
  'The gate re-scores recorded replies under fixed lexical shapers with no model, embedding or network call; abstained rows keep their staged abstention verdict.',
  'The monthYear shaper replaces a reply containing Month YYYY with its first Month YYYY span; the firstClause shaper keeps the text before the first clause separator.',
];

const MONTH_YEAR =
  /\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b/;
const CLAUSE_SEPARATOR = /\s*(?:[;—]|\s-\s)\s*/;

function fail(message: string): never {
  process.stderr.write(`[memory-answer-shaping] ${message}\n`);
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

function firstClause(reply: string): string {
  const [head] = reply.split(CLAUSE_SEPARATOR);
  return head === undefined ? reply : head.trim();
}

function monthYear(reply: string): { readonly text: string; readonly matched: boolean } {
  const match = MONTH_YEAR.exec(reply);
  if (match === null || match[1] === undefined) return { text: reply, matched: false };
  return { text: match[1], matched: true };
}

function derive(): void {
  const locomoPath = (process.env['POC_SHAPING_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const r392Text = readText(join(ROOT, R392_RECORD_REL), 'R392 window record');
  const r413FixtureText = readText(join(ROOT, R413_FIXTURE_REL), 'R413 dispatch fixture');
  const r413RecordText = readText(join(ROOT, R413_RECORD_REL), 'R413 dispatch record');
  const conversations = parseJson(locomoText, 'LoCoMo full fixture');
  const base = parseJson(r392Text, 'R392 window record');
  const staged = parseJson(r413FixtureText, 'R413 dispatch fixture');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(base) || !Array.isArray(base['items'])) fail('R392 window record must carry items');
  if (!isRecord(staged) || !Array.isArray(staged['rows'])) fail('R413 dispatch fixture must carry rows');

  const taskById = new Map<string, LocomoTask>();
  for (const conversation of conversations) {
    if (!isRecord(conversation) || typeof conversation['sample_id'] !== 'string' || !Array.isArray(conversation['qa'])) {
      fail('LoCoMo conversation must carry sample_id and qa');
    }
    const sid = conversation['sample_id'];
    for (const [index, qa] of conversation['qa'].entries()) {
      if (!isRecord(qa) || typeof qa['category'] !== 'number') fail('LoCoMo qa entry must carry category');
      const id = `${sid}:q${String(index)}`;
      taskById.set(id, {
        id,
        benchmark: LOCOMO_LANE,
        sampleId: sid,
        index,
        category: qa['category'] as LocomoCategory,
        question: typeof qa['question'] === 'string' ? qa['question'] : '',
        answer: typeof qa['answer'] === 'string' ? qa['answer'] : '',
        evidence: [],
        history: [],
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

  const rows: AnswerShapingRow[] = [];
  for (const raw of staged['rows']) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['expectedOutcome'] !== 'string'
    ) {
      fail('R413 row must carry id, category, adversarial and expectedOutcome');
    }
    const id = raw['id'];
    const outcome = raw['expectedOutcome'];
    if (outcome !== 'outside' && outcome !== 'released' && outcome !== 'abstained') {
      fail(`R413 row ${id} has invalid expectedOutcome ${outcome}`);
    }
    const task = taskById.get(id);
    if (task === undefined) fail(`no official qa for ${id}`);
    const reply = replyById.get(id);
    if (reply === undefined) fail(`no R392 reply for ${id}`);
    const outcomeValue = outcome as AnswerShapingOutcome;
    const adversarial = raw['adversarial'];
    const clause = firstClause(reply);
    const shaped = monthYear(reply);
    const score = (text: string): boolean => locomoItemMetric(task, text) >= LOCOMO_CORRECT_THRESHOLD;
    const identityCorrect = outcomeValue === 'abstained' ? adversarial : score(reply);
    const firstClauseCorrect = outcomeValue === 'abstained' ? adversarial : score(clause);
    const monthYearCorrect = outcomeValue === 'abstained' ? adversarial : score(shaped.text);
    rows.push({
      id,
      category: raw['category'] as AnswerShapingCategory,
      adversarial,
      outcome: outcomeValue,
      identityCorrect,
      firstClauseCorrect,
      monthYearCorrect,
      monthYearMatched: shaped.matched,
      replyTokens: contentWords(reply).length,
      shapedTokens: contentWords(shaped.text).length,
    });
  }

  const derivedBy = 'pnpm eval:memory-locomo-answer-shaping-gate -- --derive';
  const sources: AnswerShapingSource[] = [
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
  ];
  const payload = { config: ANSWER_SHAPING_CONFIG, sources, rows };
  const next = {
    schema: ANSWER_SHAPING_GATE_SCHEMA,
    metric: ANSWER_SHAPING_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): AnswerShapingInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== ANSWER_SHAPING_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${ANSWER_SHAPING_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<AnswerShapingInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryAnswerShapingRecord;
    checkAnswerShapingGate(record, input, sha256Hex(fixtureText));
    for (const line of answerShapingGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildAnswerShapingGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of answerShapingGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

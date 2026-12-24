/**
 * Memory validity-interval field gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-validity-interval-field-gate -- --derive
 *   pnpm eval:memory-validity-interval-field-gate -- --record poc-memory-validity-interval-field-gate-r405 --write
 *   pnpm eval:memory-validity-interval-field-gate -- --check --record poc-memory-validity-interval-field-gate-r405
 *
 * `--derive` reads the committed LongMemEval-S R395 record with the official LongMemEval-S fixture
 * and the committed LoCoMo R392 record with the official LoCoMo fixture from the four
 * `POC_VFIELD_*` paths, annotates every question-matching dated note with its validity interval
 * and writes the 2,486-row fixture. `--check` recomputes the record from the fixture bytes and
 * refuses one whose readings drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VALIDITY_FIELD_CONFIG,
  VALIDITY_FIELD_METRIC,
  VALIDITY_FIELD_SCHEMA,
  buildMemoryValidityFieldGate,
  checkMemoryValidityFieldGate,
  memoryValidityFieldLines,
  stripValidityAnnotations,
  validityFieldAnnotatedPack,
  type MemoryValidityFieldRecord,
  type ValidityFieldInput,
  type ValidityFieldRow,
  type ValidityFieldSource,
} from '../memory-validity-interval-field-gate.js';
import type { ValidityIntervalLane } from '../memory-validity-interval-gate.js';
import { valueMatches } from '../memory-time-polarity-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR = process.env['POC_VFIELD_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_VFIELD_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-validity-interval-field-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-validity-interval-field-gate.json';
const LME_RECORD_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json';
const LOCOMO_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const RECORD_NAME = 'poc-memory-validity-interval-field-gate-r405';

const REFERENCE = [
  'Committed LongMemEval-S R395 record of the default window polarity arm (500 tasks) and the official LongMemEval-S fixture.',
  'Committed LoCoMo R392 record of the default window concise arm (1,986 questions) and the official LoCoMo fixture.',
  'Validity field: memory/validity-interval.validityFieldsFor and formatValidityField.',
  'Timestamps: memory/polarity-read.lineTimestamp; matching: eval/memory-validity-interval-gate.validityNotes and validityQuestionTerms.',
  'Gold containment: eval/memory-time-polarity-gate.valueMatches, the normalised gold-string oracle.',
];

const NOTES = [
  'Every question-matching dated note gets valid_from equal to its own timestamp and valid_to equal to the next distinct matching timestamp, or open for the newest; no note is dropped and every other byte of the pack is preserved.',
  'The gate makes no model, embedding or network call; the cost block is a peak-rate upper bound on the extra characters the annotations add.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-validity-interval-field-gate] ${message}\n`);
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

function recordItems(record: unknown, label: string): readonly Record<string, unknown>[] {
  if (!isRecord(record) || !Array.isArray(record['items'])) fail(`${label} must carry items`);
  const seen = new Set<string>();
  const items: Record<string, unknown>[] = [];
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail(`${label} item must carry an id`);
    if (seen.has(raw['id'])) fail(`${label} repeats item ${raw['id']}`);
    seen.add(raw['id']);
    items.push(raw);
  }
  return items;
}

function renderedOf(item: Record<string, unknown>, label: string): string {
  const pack = item['pack'];
  if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`${label} ${String(item['id'])} has no rendered pack`);
  return pack['rendered'];
}

function correctOf(item: Record<string, unknown>, label: string): boolean {
  if (typeof item['correct'] !== 'boolean') fail(`${label} ${String(item['id'])} has no boolean correctness`);
  return item['correct'];
}

function deriveRow(
  item: Record<string, unknown>,
  label: string,
  lane: ValidityIntervalLane,
  group: string,
  adversarial: boolean,
  question: string,
  gold: string,
  speakers: readonly string[],
): ValidityFieldRow {
  const rendered = renderedOf(item, label);
  const annotated = validityFieldAnnotatedPack(rendered, lane, question, speakers, VALIDITY_FIELD_CONFIG);
  return {
    id: String(item['id']),
    lane,
    group,
    adversarial,
    correctBefore: correctOf(item, label),
    matchingNotes: annotated.matchingNotes,
    closedIntervals: annotated.closedIntervals,
    openIntervals: annotated.openIntervals,
    extraChars: annotated.annotated.length - rendered.length,
    preserved: stripValidityAnnotations(annotated.annotated) === rendered,
    goldPresentBefore: valueMatches(rendered, gold),
    goldPresentAfter: valueMatches(annotated.annotated, gold),
  };
}

function derive(): void {
  const lmeRecordText = readText(envPath('POC_VFIELD_LME_RECORD', LME_RECORD_REL), 'LongMemEval-S record');
  const lmeFixtureText = readText(
    envPath('POC_VFIELD_LME_FIXTURE', '/tmp/full-fixtures/longmemeval-full.json'),
    'LongMemEval-S full fixture',
  );
  const locomoRecordText = readText(envPath('POC_VFIELD_LOCOMO_RECORD', LOCOMO_RECORD_REL), 'LoCoMo record');
  const locomoFixtureText = readText(
    envPath('POC_VFIELD_LOCOMO_FIXTURE', '/tmp/full-fixtures/locomo-full.json'),
    'LoCoMo full fixture',
  );
  const lmeRecord = parseJson(lmeRecordText, 'LongMemEval-S record');
  const lmeFixture = parseJson(lmeFixtureText, 'LongMemEval-S full fixture');
  const locomoRecord = parseJson(locomoRecordText, 'LoCoMo record');
  const locomoFixture = parseJson(locomoFixtureText, 'LoCoMo full fixture');
  if (!Array.isArray(lmeFixture)) fail('LongMemEval-S full fixture must be a list');
  if (!Array.isArray(locomoFixture)) fail('LoCoMo full fixture must be a list');

  const lmeTasks = new Map<string, Record<string, unknown>>();
  for (const raw of lmeFixture) {
    if (!isRecord(raw) || typeof raw['question_id'] !== 'string') fail('LongMemEval-S task must carry question_id');
    lmeTasks.set(raw['question_id'], raw);
  }
  const rows: ValidityFieldRow[] = [];
  for (const item of recordItems(lmeRecord, 'LongMemEval-S record')) {
    const id = String(item['id']);
    const task = lmeTasks.get(id);
    if (task === undefined) fail(`LongMemEval-S fixture has no task ${id}`);
    const question = task['question'];
    const answer = task['answer'];
    const group = task['question_type'];
    if (typeof question !== 'string' || typeof group !== 'string') fail(`LongMemEval-S task ${id} lacks question or type`);
    rows.push(
      deriveRow(
        item,
        'LongMemEval-S record',
        'longmemeval-s',
        group,
        false,
        question,
        typeof answer === 'number' ? String(answer) : typeof answer === 'string' ? answer : '',
        [],
      ),
    );
  }

  const locomoTasks = new Map<string, { readonly qa: Record<string, unknown>; readonly speakers: readonly string[] }>();
  for (const conversation of locomoFixture) {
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
    if (speakers.length !== 2) fail(`LoCoMo conversation ${conversation['sample_id']} must name two speakers`);
    for (const [index, qa] of (conversation['qa'] as unknown[]).entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      locomoTasks.set(`${conversation['sample_id']}:q${String(index)}`, { qa, speakers });
    }
  }
  for (const item of recordItems(locomoRecord, 'LoCoMo record')) {
    const id = String(item['id']);
    const task = locomoTasks.get(id);
    if (task === undefined) fail(`LoCoMo fixture has no question ${id}`);
    const question = task.qa['question'];
    const category = task.qa['category'];
    const answer = task.qa['answer'];
    if (typeof question !== 'string' || typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`LoCoMo question ${id} has no question or category 1..5`);
    }
    rows.push(
      deriveRow(
        item,
        'LoCoMo record',
        'locomo10',
        `cat${String(category)}`,
        category === 5,
        question,
        typeof answer === 'number' ? String(answer) : typeof answer === 'string' ? answer : '',
        task.speakers,
      ),
    );
  }

  const lmeArm = isRecord(lmeRecord) && typeof lmeRecord['arm'] === 'string' ? lmeRecord['arm'] : '';
  const locomoArm = isRecord(locomoRecord) && typeof locomoRecord['arm'] === 'string' ? locomoRecord['arm'] : '';
  const sources: ValidityFieldSource[] = [
    {
      lane: 'longmemeval-s',
      arm: lmeArm,
      record: LME_RECORD_REL,
      recordSha256: sha256Hex(lmeRecordText),
      fixture: 'longmemeval-full.json',
      fixtureSha256: sha256Hex(lmeFixtureText),
      derivedBy: 'pnpm eval:memory-validity-interval-field-gate -- --derive',
    },
    {
      lane: 'locomo10',
      arm: locomoArm,
      record: LOCOMO_RECORD_REL,
      recordSha256: sha256Hex(locomoRecordText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(locomoFixtureText),
      derivedBy: 'pnpm eval:memory-validity-interval-field-gate -- --derive',
    },
  ];
  const payload = { config: VALIDITY_FIELD_CONFIG, sources, rows };
  const next = {
    schema: VALIDITY_FIELD_SCHEMA,
    metric: VALIDITY_FIELD_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): ValidityFieldInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== VALIDITY_FIELD_SCHEMA) {
    fail(`fixture schema mismatch: expected ${VALIDITY_FIELD_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ValidityFieldInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryValidityFieldRecord;
    checkMemoryValidityFieldGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryValidityFieldLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryValidityFieldGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryValidityFieldLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

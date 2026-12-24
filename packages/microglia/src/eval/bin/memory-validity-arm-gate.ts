/**
 * Memory validity-arm gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-validity-arm-gate -- --check --record poc-memory-validity-arm-gate-r410
 *   pnpm eval:memory-validity-arm-gate -- --record poc-memory-validity-arm-gate-r410 --write
 *   pnpm eval:memory-validity-arm-gate -- --derive
 *
 * `--derive` joins the R395 polarity and R410 validity-span LongMemEval-S records item by item on
 * the same 500-task fixture and prices each arm's recorded and cold-adjusted LLM bill. `--check`
 * rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VALIDITY_ARM_CONFIG,
  VALIDITY_ARM_GATE_METRIC,
  VALIDITY_ARM_GATE_SCHEMA,
  buildMemoryValidityArmGate,
  checkMemoryValidityArmGate,
  memoryValidityArmLines,
  type MemoryValidityArmRecord,
  type ValidityArmBilling,
  type ValidityArmInput,
  type ValidityArmRow,
} from '../memory-validity-arm-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_VALARM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_VALARM_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-validity-arm-gate.json');
const LME_FIXTURE = process.env['POC_VALARM_LME_FIXTURE'] ?? '/tmp/full-fixtures/longmemeval-full.json';
const RECORD_NAME = 'poc-memory-validity-arm-gate-r410';
const FIXTURE_REL = 'eval/fixtures/memory-validity-arm-gate.json';
const BASE_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json';
const VALIDITY_REL = 'eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json';
const LME_FIXTURE_REL = 'longmemeval-full.json';

const REFERENCE = [
  'Base: R395 full LongMemEval-S polarity head-placement record (eval/results/poc-memory-lane-full-lme-window-polarity-r395.json), arm cortex-notes-window-stem-time-polarity.',
  'Validity: R410 full LongMemEval-S polarity record with read-side validity spans on matching dated notes (eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json), arm cortex-notes-window-stem-time-polarity-validity.',
  'Fixture: the official LongMemEval-S 500-task fixture (sha256 fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211), which supplies each task question_type.',
  'Pairing: exact McNemar on the 2x2 table of per-task correctness; the cold-adjusted bill re-prices every cached prompt token at the miss rate of the committed rate card.',
  'Promotion rule (registered before the reading): replace the lane default only if the validity arm gains at least 1.00pp on accuracy with paired p < 0.05 and a cold-adjusted surcharge of at most CNY 0.50.',
];

const NOTES = [
  'This gate joins two committed LongMemEval-S records on the same 500 tasks, fixture, model and judge; no model, embedding or network call is made.',
  'The validity arm keeps the polarity window default\'s write unit, retrieval, polarity read and budget, and only appends a validity span to each question-matching dated note of the rendered pack; the span adds prompt characters and no embedding call.',
  'The gate recomputes the paired table, six question-type strata and the recorded and cold-adjusted bills, then applies the promotion rule against the polarity default.',
];

const RATE_CARD: Readonly<
  Record<string, Readonly<Record<'peak' | 'off_peak', { readonly miss: number; readonly hit: number }>>>
> = {
  'deepseek-flash': { peak: { miss: 0.3, hit: 0.006 }, off_peak: { miss: 0.15, hit: 0.003 } },
  'deepseek-v4-pro': { peak: { miss: 1.32, hit: 0.044 }, off_peak: { miss: 0.66, hit: 0.022 } },
};

function fail(message: string): never {
  process.stderr.write(`[memory-validity-arm-gate] ${message}\n`);
  process.exit(1);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function envPath(name: string, fallback: string): string {
  const raw = (process.env[name] ?? '').trim();
  if (raw !== '') return raw;
  return fallback.startsWith('/') ? fallback : join(ROOT, fallback);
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

function recordOf(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function arrayOf(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label} must be a list`);
  return value;
}

function numberIn(source: Record<string, unknown>, key: string, label: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} must be a finite number`);
  return value;
}

function stringIn(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0) fail(`${label} must be a non-empty string`);
  return value;
}

function boolIn(source: Record<string, unknown>, key: string, label: string): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') fail(`${label} must be a boolean`);
  return value;
}

function itemsOf(record: Record<string, unknown>, label: string): readonly Record<string, unknown>[] {
  return arrayOf(record['items'], `${label} items`).map((entry) => recordOf(entry, `${label} item`));
}

function coldAdjustedCny(record: Record<string, unknown>, label: string): number {
  const model = stringIn(record, 'model', `${label} model`);
  const card = RATE_CARD[model];
  if (card === undefined) fail(`unknown model ${model} in ${label}`);
  let extraUsd = 0;
  for (const item of itemsOf(record, label)) {
    for (const key of ['answer', 'judge'] as const) {
      const turn = item[key];
      if (turn === undefined) continue;
      const turnRecord = recordOf(turn, `${label} ${key}`);
      const usage = recordOf(turnRecord['usage'], `${label} ${key} usage`);
      const band = stringIn(turnRecord, 'band', `${label} ${key} band`);
      const rates = band === 'peak' ? card.peak : card.off_peak;
      const cached = numberIn(usage, 'cachedTokens', `${label} ${key} cachedTokens`);
      extraUsd += (cached * (rates.miss - rates.hit)) / 1_000_000;
    }
  }
  const totals = recordOf(record['totals'], `${label} totals`);
  const usd = numberIn(totals, 'usd', `${label} totals.usd`);
  const cny = numberIn(totals, 'cny', `${label} totals.cny`);
  const fx = usd > 0 ? cny / usd : 7.2;
  return Math.round((cny + extraUsd * fx) * 10000) / 10000;
}

function billingOf(record: Record<string, unknown>, rel: string, text: string, label: string): ValidityArmBilling {
  const totals = recordOf(record['totals'], `${label} totals`);
  return {
    record: rel,
    sha256: sha256Hex(text),
    arm: stringIn(record, 'arm', `${label} arm`),
    calls: numberIn(totals, 'calls', `${label} totals.calls`),
    promptTokens: numberIn(totals, 'promptTokens', `${label} totals.promptTokens`),
    cachedTokens: numberIn(totals, 'cachedTokens', `${label} totals.cachedTokens`),
    completionTokens: numberIn(totals, 'completionTokens', `${label} totals.completionTokens`),
    llmCny: numberIn(totals, 'cny', `${label} totals.cny`),
    coldAdjustedCny: coldAdjustedCny(record, label),
  };
}

function fixtureInput(text: string): ValidityArmInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== VALIDITY_ARM_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${VALIDITY_ARM_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ValidityArmInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const baseText = readText(join(ROOT, BASE_REL), 'R395 polarity record');
  const validityText = readText(join(ROOT, VALIDITY_REL), 'R410 validity record');
  const lmeText = readText(envPath('POC_VALARM_LME_FIXTURE', LME_FIXTURE), 'LongMemEval-S fixture');
  const base = recordOf(parseJson(baseText, 'R395 polarity record'), 'R395 polarity record');
  const validity = recordOf(parseJson(validityText, 'R410 validity record'), 'R410 validity record');
  const lme = arrayOf(parseJson(lmeText, 'LongMemEval-S fixture'), 'LongMemEval-S fixture');
  const types = new Map<string, string>();
  for (const entry of lme) {
    const task = recordOf(entry, 'LongMemEval-S task');
    types.set(
      stringIn(task, 'question_id', 'LongMemEval-S question_id'),
      stringIn(task, 'question_type', 'LongMemEval-S question_type'),
    );
  }
  const sharedSha = stringIn(recordOf(base['fixture'], 'base fixture'), 'sha256', 'base fixture.sha256');
  const validityFixture = recordOf(validity['fixture'], 'validity fixture');
  if (stringIn(validityFixture, 'sha256', 'validity fixture.sha256') !== sharedSha) {
    fail('validity record was not run on the R395 fixture');
  }
  if (numberIn(validityFixture, 'tasks', 'validity fixture.tasks') !== types.size) {
    fail('validity record task count differs from the LongMemEval-S fixture');
  }
  if (stringIn(base, 'model', 'base model') !== stringIn(validity, 'model', 'validity model')) {
    fail('the two records were not run with the same model');
  }
  if (boolIn(base, 'judge', 'base judge') !== boolIn(validity, 'judge', 'validity judge')) {
    fail('the two records were not judged the same way');
  }
  const validityItems = new Map(
    itemsOf(validity, 'validity').map((item) => [stringIn(item, 'id', 'validity item id'), item]),
  );
  const rows: ValidityArmRow[] = [];
  for (const item of itemsOf(base, 'base')) {
    const id = stringIn(item, 'id', 'base item id');
    const questionType = types.get(id);
    if (questionType === undefined) fail(`LongMemEval-S fixture is missing task ${id}`);
    const validityItem = validityItems.get(id);
    if (validityItem === undefined) fail(`validity record is missing task ${id}`);
    rows.push({
      id,
      questionType,
      baseCorrect: boolIn(item, 'correct', `base ${id} correct`),
      validityCorrect: boolIn(validityItem, 'correct', `validity ${id} correct`),
    });
  }
  if (rows.length !== types.size) fail(`row count ${String(rows.length)} differs from fixture tasks ${String(types.size)}`);
  const payload = {
    config: VALIDITY_ARM_CONFIG,
    fixture: {
      path: LME_FIXTURE_REL,
      sha256: sha256Hex(lmeText),
      tasks: types.size,
      model: stringIn(base, 'model', 'base model'),
      judge: boolIn(base, 'judge', 'base judge'),
    },
    arms: {
      base: billingOf(base, BASE_REL, baseText, 'base'),
      validity: billingOf(validity, VALIDITY_REL, validityText, 'validity'),
    },
    rows,
    reference: REFERENCE,
    notes: NOTES,
  };
  const next = {
    schema: VALIDITY_ARM_GATE_SCHEMA,
    metric: VALIDITY_ARM_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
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
    const record = parseJson(text, `record ${recordName}`) as MemoryValidityArmRecord;
    checkMemoryValidityArmGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryValidityArmLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryValidityArmGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryValidityArmLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

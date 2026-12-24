/**
 * Memory hybrid-polarity gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-hybrid-polarity-gate -- --check --record poc-memory-hybrid-polarity-gate-r403
 *   pnpm eval:memory-hybrid-polarity-gate -- --record poc-memory-hybrid-polarity-gate-r403 --write
 *   pnpm eval:memory-hybrid-polarity-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` joins the R391 lexical, R394 hybrid and R395 polarity LongMemEval-S records item by
 * item on the same 500-task fixture and prices each arm's recorded and cold-adjusted LLM bill.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HYBRID_POLARITY_CONFIG,
  HYBRID_POLARITY_GATE_METRIC,
  HYBRID_POLARITY_GATE_SCHEMA,
  buildMemoryHybridPolarityGate,
  checkMemoryHybridPolarityGate,
  memoryHybridPolarityLines,
  type HybridArmBilling,
  type HybridPolarityInput,
  type HybridPolarityRow,
  type MemoryHybridPolarityRecord,
} from '../memory-hybrid-polarity-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_HYB3_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_HYB3_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-hybrid-polarity-gate.json');
const LME_FIXTURE = process.env['POC_HYB3_LME_FIXTURE'] ?? join(ROOT, 'eval/fixtures/longmemeval-full.json');
const RECORD_NAME = 'poc-memory-hybrid-polarity-gate-r403';
const FIXTURE_REL = 'eval/fixtures/memory-hybrid-polarity-gate.json';
const LEXICAL_REL = 'eval/results/poc-memory-lane-full-lme-window-r391.json';
const HYBRID_REL = 'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json';
const POLARITY_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json';
const LME_FIXTURE_REL = 'longmemeval-full.json';

const REFERENCE = [
  'Lexical: R391 full LongMemEval-S window default record (eval/results/poc-memory-lane-full-lme-window-r391.json), arm cortex-notes-window-stem-time.',
  'Hybrid: R394 full LongMemEval-S prefiltered hybrid record (eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json), arm cortex-notes-window-stem-time-hybrid-pre32.',
  'Polarity: R395 full LongMemEval-S polarity head-placement record (eval/results/poc-memory-lane-full-lme-window-polarity-r395.json), arm cortex-notes-window-stem-time-polarity.',
  'Fixture: the official LongMemEval-S 500-task fixture (sha256 fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211), which supplies each task question_type.',
  'Pairing: exact McNemar on the 2x2 table of per-task correctness for the three arm pairs; the cold-adjusted bill re-prices every cached prompt token at the miss rate of the committed rate card.',
];

const NOTES = [
  'This gate joins three committed LongMemEval-S records on the same 500 tasks, fixture, model and judge; no model, embedding or network call is made.',
  'The hybrid arm prefilters the window with a top-32 embedding ranking before retrieval; the polarity arm moves up to three dated notes to the front under the frame line. Neither record applies the other treatment.',
  'The R394 hybrid bill carries a CNY 3.1084 embedding charge on top of its LLM bill; the polarity arm uses no embedding, so the accuracy gain is compared against the cost before any combined arm is dispatched.',
];

const RATE_CARD: Readonly<
  Record<string, Readonly<Record<'peak' | 'off_peak', { readonly miss: number; readonly hit: number }>>>
> = {
  'deepseek-flash': { peak: { miss: 0.3, hit: 0.006 }, off_peak: { miss: 0.15, hit: 0.003 } },
  'deepseek-v4-pro': { peak: { miss: 1.32, hit: 0.044 }, off_peak: { miss: 0.66, hit: 0.022 } },
};

function fail(message: string): never {
  process.stderr.write(`[memory-hybrid-polarity-gate] ${message}\n`);
  process.exit(1);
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

function billingOf(
  record: Record<string, unknown>,
  rel: string,
  text: string,
  label: string,
): HybridArmBilling {
  const totals = recordOf(record['totals'], `${label} totals`);
  const embedding = record['embedding'] === undefined ? {} : recordOf(record['embedding'], `${label} embedding`);
  const embeddingField = (key: string): number =>
    embedding[key] === undefined ? 0 : numberIn(embedding, key, `${label} embedding.${key}`);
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
    embeddingTokens: embeddingField('tokens'),
    embeddingCalls: embeddingField('calls'),
    embeddingCny: embeddingField('cny'),
  };
}

function fixtureInput(text: string): HybridPolarityInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== HYBRID_POLARITY_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${HYBRID_POLARITY_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<HybridPolarityInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const lexicalText = readText(join(ROOT, LEXICAL_REL), 'R391 lexical record');
  const hybridText = readText(join(ROOT, HYBRID_REL), 'R394 hybrid record');
  const polarityText = readText(join(ROOT, POLARITY_REL), 'R395 polarity record');
  const lmeText = readText(LME_FIXTURE, 'LongMemEval-S fixture');
  const lexical = recordOf(parseJson(lexicalText, 'R391 lexical record'), 'R391 lexical record');
  const hybrid = recordOf(parseJson(hybridText, 'R394 hybrid record'), 'R394 hybrid record');
  const polarity = recordOf(parseJson(polarityText, 'R395 polarity record'), 'R395 polarity record');
  const lme = arrayOf(parseJson(lmeText, 'LongMemEval-S fixture'), 'LongMemEval-S fixture');
  const types = new Map<string, string>();
  for (const entry of lme) {
    const task = recordOf(entry, 'LongMemEval-S task');
    types.set(
      stringIn(task, 'question_id', 'LongMemEval-S question_id'),
      stringIn(task, 'question_type', 'LongMemEval-S question_type'),
    );
  }
  const sharedSha = stringIn(recordOf(lexical['fixture'], 'lexical fixture'), 'sha256', 'lexical fixture.sha256');
  for (const [label, record] of [
    ['hybrid', hybrid],
    ['polarity', polarity],
  ] as const) {
    const fixture = recordOf(record['fixture'], `${label} fixture`);
    if (stringIn(fixture, 'sha256', `${label} fixture.sha256`) !== sharedSha) {
      fail(`${label} record was not run on the R391 fixture`);
    }
    if (numberIn(fixture, 'tasks', `${label} fixture.tasks`) !== types.size) {
      fail(`${label} record task count differs from the LongMemEval-S fixture`);
    }
  }
  const hybridItems = new Map(itemsOf(hybrid, 'hybrid').map((item) => [stringIn(item, 'id', 'hybrid item id'), item]));
  const polarityItems = new Map(
    itemsOf(polarity, 'polarity').map((item) => [stringIn(item, 'id', 'polarity item id'), item]),
  );
  const rows: HybridPolarityRow[] = [];
  for (const item of itemsOf(lexical, 'lexical')) {
    const id = stringIn(item, 'id', 'lexical item id');
    const questionType = types.get(id);
    if (questionType === undefined) fail(`LongMemEval-S fixture is missing task ${id}`);
    const hybridItem = hybridItems.get(id);
    const polarityItem = polarityItems.get(id);
    if (hybridItem === undefined || polarityItem === undefined) fail(`hybrid or polarity record is missing task ${id}`);
    rows.push({
      id,
      questionType,
      lexicalCorrect: boolIn(item, 'correct', `lexical ${id} correct`),
      hybridCorrect: boolIn(hybridItem, 'correct', `hybrid ${id} correct`),
      polarityCorrect: boolIn(polarityItem, 'correct', `polarity ${id} correct`),
    });
  }
  if (rows.length !== types.size) fail(`row count ${String(rows.length)} differs from fixture tasks ${String(types.size)}`);
  const payload = {
    config: HYBRID_POLARITY_CONFIG,
    fixture: {
      path: LME_FIXTURE_REL,
      sha256: sha256Hex(lmeText),
      tasks: types.size,
      model: stringIn(lexical, 'model', 'lexical model'),
      judge: boolIn(lexical, 'judge', 'lexical judge'),
    },
    arms: {
      lexical: billingOf(lexical, LEXICAL_REL, lexicalText, 'lexical'),
      hybrid: billingOf(hybrid, HYBRID_REL, hybridText, 'hybrid'),
      polarity: billingOf(polarity, POLARITY_REL, polarityText, 'polarity'),
    },
    rows,
    reference: REFERENCE,
    notes: NOTES,
  };
  const next = {
    schema: HYBRID_POLARITY_GATE_SCHEMA,
    metric: HYBRID_POLARITY_GATE_METRIC,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryHybridPolarityRecord;
    checkMemoryHybridPolarityGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryHybridPolarityLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryHybridPolarityGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryHybridPolarityLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

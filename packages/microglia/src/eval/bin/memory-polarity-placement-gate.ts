/**
 * Memory polarity placement gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-polarity-placement-gate -- --check --record poc-memory-polarity-placement-gate-r397
 *   pnpm eval:memory-polarity-placement-gate -- --record poc-memory-polarity-placement-gate-r397 --write
 *   pnpm eval:memory-polarity-placement-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` pairs the R391 default, R395 head and R397 tail records on the same 500-task fixture
 * head, reads the knowledge-update stratum from the R393 fixture, and records that the R391 cache
 * hits came from the R390 100-task dispatch of the same arm (matched by prompt hash).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POLARITY_PLACEMENT_CONFIG,
  POLARITY_PLACEMENT_GATE_METRIC,
  POLARITY_PLACEMENT_GATE_SCHEMA,
  buildMemoryPolarityPlacementGate,
  checkMemoryPolarityPlacementGate,
  memoryPolarityPlacementLines,
  type MemoryPolarityPlacementRecord,
  type PlacementArmBilling,
  type PlacementCacheProvenance,
  type PlacementRow,
  type PolarityPlacementGateInput,
} from '../memory-polarity-placement-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PL3_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PL3_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-polarity-placement-gate.json');
const RECORD_NAME = 'poc-memory-polarity-placement-gate-r397';
const FIXTURE_REL = 'eval/fixtures/memory-polarity-placement-gate.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-r391.json';
const HEAD_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json';
const TAIL_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-tail-r397.json';
const STRATUM_REL = 'eval/fixtures/memory-time-polarity-gate.json';
const PRIOR_REL = 'eval/results/poc-memory-lane-window-unit-r390.json';

const REFERENCE = [
  'Baseline: R391 full LongMemEval-S window default record (eval/results/poc-memory-lane-full-lme-window-r391.json), arm cortex-notes-window-stem-time.',
  'Head: R395 full LongMemEval-S polarity head-placement record (eval/results/poc-memory-lane-full-lme-window-polarity-r395.json), arm cortex-notes-window-stem-time-polarity.',
  'Tail: R397 full LongMemEval-S polarity tail-frame record (eval/results/poc-memory-lane-full-lme-window-polarity-tail-r397.json), arm cortex-notes-window-stem-time-polarity-tail.',
  'Stratum: the 78 knowledge-update task ids named by the R393 polarity gate fixture (eval/fixtures/memory-time-polarity-gate.json).',
  'Cache provenance: the R390 100-task window-unit dispatch (eval/results/poc-memory-lane-window-unit-r390.json), the earlier record whose prompt hashes the R391 baseline repeats.',
  'Pairing: exact McNemar on the 2x2 table of per-task correctness, recomputed from the three records; the cold-adjusted bill re-prices every cached prompt token at the miss rate of the committed rate card.',
];

const NOTES = [
  'This gate grades the paid head and tail polarity placements against the committed default window arm on the same 500-task fixture, model and judge; no model or network call is made.',
  'The head arm moves up to three dated notes to the front under the frame line; the tail arm leaves the notes in retrieved order and appends the frame below them, so tailVsBaseline is the frame alone and headVsBaseline minus tailVsBaseline is the ordering share.',
  'The R391 baseline cached 317,309 prompt tokens, but 276,093 of them sit on the 84 tasks whose prompt bytes are the R390 dispatch repeated, so the recorded CNY 0.4061 gap between R391 and R395 is a warm-cache carry-over; the cold-adjusted bills price those tokens at the miss rate.',
];

const RATE_CARD: Readonly<
  Record<string, Readonly<Record<'peak' | 'off_peak', { readonly miss: number; readonly hit: number }>>>
> = {
  'deepseek-flash': { peak: { miss: 0.3, hit: 0.006 }, off_peak: { miss: 0.15, hit: 0.003 } },
  'deepseek-v4-pro': { peak: { miss: 1.32, hit: 0.044 }, off_peak: { miss: 0.66, hit: 0.022 } },
};

function fail(message: string): never {
  process.stderr.write(`[memory-polarity-placement-gate] ${message}\n`);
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
): PlacementArmBilling {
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

function boolIn(source: Record<string, unknown>, key: string, label: string): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') fail(`${label} must be a boolean`);
  return value;
}

function fixtureInput(text: string): PolarityPlacementGateInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== POLARITY_PLACEMENT_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${POLARITY_PLACEMENT_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PolarityPlacementGateInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function derive(): void {
  const baselineText = readText(join(ROOT, BASELINE_REL), 'R391 baseline record');
  const headText = readText(join(ROOT, HEAD_REL), 'R395 head record');
  const tailText = readText(join(ROOT, TAIL_REL), 'R397 tail record');
  const stratumText = readText(join(ROOT, STRATUM_REL), 'R393 stratum fixture');
  const priorText = readText(join(ROOT, PRIOR_REL), 'R390 prior record');
  const baseline = recordOf(parseJson(baselineText, 'R391 baseline record'), 'R391 baseline record');
  const head = recordOf(parseJson(headText, 'R395 head record'), 'R395 head record');
  const tail = recordOf(parseJson(tailText, 'R397 tail record'), 'R397 tail record');
  const stratum = recordOf(parseJson(stratumText, 'R393 stratum fixture'), 'R393 stratum fixture');
  const prior = recordOf(parseJson(priorText, 'R390 prior record'), 'R390 prior record');
  const stratumIds = new Set(
    arrayOf(stratum['rows'], 'R393 rows').map((entry) => stringIn(recordOf(entry, 'R393 row'), 'id', 'R393 row id')),
  );
  const headItems = new Map(itemsOf(head, 'head').map((item) => [stringIn(item, 'id', 'head item id'), item]));
  const tailItems = new Map(itemsOf(tail, 'tail').map((item) => [stringIn(item, 'id', 'tail item id'), item]));
  const priorShas = new Set(
    itemsOf(prior, 'prior').map((item) => stringIn(item, 'promptSha256', 'prior promptSha256')),
  );
  const rows: PlacementRow[] = [];
  let sharedPrompts = 0;
  let sharedCachedTokens = 0;
  for (const item of itemsOf(baseline, 'baseline')) {
    const id = stringIn(item, 'id', 'baseline item id');
    const headItem = headItems.get(id);
    const tailItem = tailItems.get(id);
    if (headItem === undefined || tailItem === undefined) fail(`head or tail record is missing task ${id}`);
    rows.push({
      id,
      baselineCorrect: boolIn(item, 'correct', `baseline ${id} correct`),
      headCorrect: boolIn(headItem, 'correct', `head ${id} correct`),
      tailCorrect: boolIn(tailItem, 'correct', `tail ${id} correct`),
      stratum: stratumIds.has(id),
    });
    if (priorShas.has(stringIn(item, 'promptSha256', `baseline ${id} promptSha256`))) {
      sharedPrompts += 1;
      const answer = recordOf(item['answer'], `baseline ${id} answer`);
      const usage = recordOf(answer['usage'], `baseline ${id} answer usage`);
      sharedCachedTokens += numberIn(usage, 'cachedTokens', `baseline ${id} answer cachedTokens`);
    }
  }
  const cache: PlacementCacheProvenance = {
    priorRecord: PRIOR_REL,
    priorArm: stringIn(prior, 'arm', 'prior arm'),
    priorTasks: itemsOf(prior, 'prior').length,
    sharedPrompts,
    sharedCachedTokens,
  };
  const payload = {
    config: POLARITY_PLACEMENT_CONFIG,
    arms: {
      baseline: billingOf(baseline, BASELINE_REL, baselineText, 'baseline'),
      head: billingOf(head, HEAD_REL, headText, 'head'),
      tail: billingOf(tail, TAIL_REL, tailText, 'tail'),
    },
    rows,
    cache,
  };
  const next = {
    schema: POLARITY_PLACEMENT_GATE_SCHEMA,
    metric: POLARITY_PLACEMENT_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPolarityPlacementRecord;
    checkMemoryPolarityPlacementGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPolarityPlacementLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPolarityPlacementGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPolarityPlacementLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();




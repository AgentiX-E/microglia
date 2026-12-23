/**
 * Memory polarity arm gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-polarity-arm-gate -- --check --record poc-memory-polarity-arm-gate-r395
 *   pnpm eval:memory-polarity-arm-gate -- --record poc-memory-polarity-arm-gate-r395 --write
 *   pnpm eval:memory-polarity-arm-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` pairs the committed R391 default window record with the R395 polarity-arm record and
 * marks the knowledge-update stratum from the R393 gate fixture.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POLARITY_ARM_CONFIG,
  POLARITY_ARM_GATE_METRIC,
  POLARITY_ARM_GATE_SCHEMA,
  buildMemoryPolarityArmGate,
  checkMemoryPolarityArmGate,
  memoryPolarityArmLines,
  type MemoryPolarityArmRecord,
  type PolarityArmBilling,
  type PolarityArmGateInput,
  type PolarityArmRow,
} from '../memory-polarity-arm-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PA2_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PA2_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-polarity-arm-gate.json');
const RECORD_NAME = 'poc-memory-polarity-arm-gate-r395';
const FIXTURE_REL = 'eval/fixtures/memory-polarity-arm-gate.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-r391.json';
const TREATMENT_REL = 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json';
const STRATUM_REL = 'eval/fixtures/memory-time-polarity-gate.json';

const REFERENCE = [
  'Baseline: R391 full LongMemEval-S window default record (eval/results/poc-memory-lane-full-lme-window-r391.json), arm cortex-notes-window-stem-time.',
  'Treatment: R395 full LongMemEval-S polarity read-side arm record (eval/results/poc-memory-lane-full-lme-window-polarity-r395.json), arm cortex-notes-window-stem-time-polarity.',
  'Stratum: the 78 knowledge-update task ids named by the R393 polarity gate fixture (eval/fixtures/memory-time-polarity-gate.json).',
  'Pairing: exact McNemar on the 2x2 table of per-task correctness, recomputed from the two records.',
];

const NOTES = [
  'This gate grades the paid read-side polarity arm against the committed default window arm on the same 500-task fixture, model and judge; no model or network call is made.',
  'The treatment changes only the read side (a temporal frame line plus the order of up to three dated notes); ingestion, retrieval and the retrieved rows are unchanged.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-polarity-arm-gate] ${message}\n`);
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

function fixtureInput(text: string): PolarityArmGateInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== POLARITY_ARM_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${POLARITY_ARM_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PolarityArmGateInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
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

function billingOf(record: Record<string, unknown>, rel: string, text: string, label: string): PolarityArmBilling {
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
    completionTokens: numberIn(totals, 'completionTokens', `${label} totals.completionTokens`),
    llmCny: numberIn(totals, 'cny', `${label} totals.cny`),
    embeddingTokens: embeddingField('tokens'),
    embeddingCalls: embeddingField('calls'),
    embeddingCny: embeddingField('cny'),
  };
}

function derive(): void {
  const baselineText = readText(join(ROOT, BASELINE_REL), 'R391 baseline record');
  const treatmentText = readText(join(ROOT, TREATMENT_REL), 'R395 treatment record');
  const stratumText = readText(join(ROOT, STRATUM_REL), 'R393 polarity gate fixture');
  const baseline = recordOf(parseJson(baselineText, 'R391 baseline record'), 'R391 baseline record');
  const treatment = recordOf(parseJson(treatmentText, 'R395 treatment record'), 'R395 treatment record');
  const stratum = recordOf(parseJson(stratumText, 'R393 polarity gate fixture'), 'R393 polarity gate fixture');
  const stratumIds = new Set(
    arrayOf(stratum['rows'], 'R393 rows').map((entry) => stringIn(recordOf(entry, 'R393 row'), 'id', 'R393 row id')),
  );
  const baselineItems = new Map(itemsOf(baseline, 'baseline').map((item) => [stringIn(item, 'id', 'baseline item id'), item]));
  const treatmentItems = new Map(itemsOf(treatment, 'treatment').map((item) => [stringIn(item, 'id', 'treatment item id'), item]));
  if (baselineItems.size === 0 || baselineItems.size !== treatmentItems.size) {
    fail('baseline and treatment records must carry the same number of tasks');
  }
  const rows: PolarityArmRow[] = [];
  for (const [id, item] of baselineItems) {
    const other = treatmentItems.get(id);
    if (other === undefined) fail(`treatment record is missing task ${id}`);
    if (typeof item['correct'] !== 'boolean' || typeof other['correct'] !== 'boolean') {
      fail(`task ${id} lacks a boolean correctness in one record`);
    }
    rows.push({ id, baselineCorrect: item['correct'], treatmentCorrect: other['correct'], stratum: stratumIds.has(id) });
  }
  const payload = {
    config: POLARITY_ARM_CONFIG,
    arms: {
      baseline: billingOf(baseline, BASELINE_REL, baselineText, 'baseline'),
      treatment: billingOf(treatment, TREATMENT_REL, treatmentText, 'treatment'),
    },
    rows,
  };
  const next = {
    schema: POLARITY_ARM_GATE_SCHEMA,
    metric: POLARITY_ARM_GATE_METRIC,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPolarityArmRecord;
    checkMemoryPolarityArmGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPolarityArmLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPolarityArmGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPolarityArmLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

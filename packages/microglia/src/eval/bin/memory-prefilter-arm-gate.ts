/**
 * Memory prefiltered-arm gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-prefilter-arm-gate -- --check --record poc-memory-prefilter-arm-gate-r394
 *   pnpm eval:memory-prefilter-arm-gate -- --record poc-memory-prefilter-arm-gate-r394 --write
 *   pnpm eval:memory-prefilter-arm-gate -- --derive
 *
 * `--derive` reads four committed records named by `POC_PA_BASELINE`, `POC_PA_TREATMENT`,
 * `POC_PA_DENSE` and `POC_PA_PREFILTER` and writes the paired fixture. `--check` rebuilds the
 * record from those fixture bytes and refuses one whose readings drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PREFILTER_ARM_CONFIG,
  PREFILTER_ARM_GATE_METRIC,
  PREFILTER_ARM_GATE_SCHEMA,
  buildMemoryPrefilterArmGate,
  checkMemoryPrefilterArmGate,
  memoryPrefilterArmLines,
  type MemoryPrefilterArmRecord,
  type PrefilterArmBilling,
  type PrefilterArmGateInput,
  type PrefilterArmRow,
} from '../memory-prefilter-arm-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PA_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PA_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-prefilter-arm-gate.json');
const RECORD_NAME = 'poc-memory-prefilter-arm-gate-r394';
const FIXTURE_REL = 'eval/fixtures/memory-prefilter-arm-gate.json';

const REFERENCES = [
  'Baseline: R391 full-split LongMemEval-S window arm (cortex-notes-window-stem-time), 500 tasks scored through the harness judge arm, LLM CNY 2.4588 and no embedding.',
  'Treatment: R394 full-split LongMemEval-S prefiltered hybrid arm (cortex-notes-window-stem-time-hybrid-pre32), the same window default plus cosine at weight 0.5 over the stemmed BM25 top-32 shortlist.',
  'Dense reference: R384 full-split LongMemEval-S session hybrid arm (cortex-notes-session-stem-time-hybrid), 500 tasks with the whole pool embedded.',
  'Projection source: R392 lexical prefilter gate, LongMemEval-S k=32 evidence coverage 0.9652 at a 9.69% character share.',
];

const NOTES = [
  'The treatment is the paid counterpart of the R392 prefilter gate: the same top-32 stemmed BM25 shortlist, now embedded and searched with cosine at weight 0.5.',
  'Accuracy is paired on the same 500 tasks; spend is billed from the provider-reported totals of each record.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-prefilter-arm-gate] ${message}\n`);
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

function fixtureInput(text: string): PrefilterArmGateInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PREFILTER_ARM_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PREFILTER_ARM_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PrefilterArmGateInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

type LaneRecordItem = {
  readonly id: string;
  readonly correct: boolean;
  readonly pack?: { readonly rendered?: string; readonly ids?: readonly string[] };
};

type LaneRecord = {
  readonly arm: string;
  readonly lane: string;
  readonly judge?: boolean;
  readonly totals: {
    readonly calls: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly cny: number;
  };
  readonly embedding?: {
    readonly calls: number;
    readonly tokens: number;
    readonly cny: number;
  };
  readonly items: readonly LaneRecordItem[];
};

function asRecord(text: string, name: string): LaneRecord {
  const value = parseJson(text, name) as Record<string, unknown>;
  if (typeof value['arm'] !== 'string' || !Array.isArray(value['items'])) {
    fail(`${name} is not a memory-lane record`);
  }
  return value as unknown as LaneRecord;
}

function billingOf(record: LaneRecord, name: string, arm: string): PrefilterArmBilling {
  if (record.arm !== arm) fail(`${name} arm is ${record.arm}, expected ${arm}`);
  return {
    record: name,
    sha256: sha256Hex(readText(join(RESULT_DIR, `${name}.json`), name)),
    arm: record.arm,
    calls: record.totals.calls,
    promptTokens: record.totals.promptTokens,
    completionTokens: record.totals.completionTokens,
    llmCny: record.totals.cny,
    embeddingTokens: record.embedding?.tokens ?? 0,
    embeddingCalls: record.embedding?.calls ?? 0,
    embeddingCny: record.embedding?.cny ?? 0,
  };
}

function packCharsOf(item: LaneRecordItem): number {
  return typeof item.pack?.rendered === 'string' ? item.pack.rendered.length : 0;
}

function packIdsOf(item: LaneRecordItem): number {
  return Array.isArray(item.pack?.ids) ? item.pack.ids.length : 0;
}

function prefilterProjectionOf(text: string): PrefilterArmGateInput['prefilter'] {
  const record = parseJson(text, 'prefilter record') as Record<string, unknown>;
  const lanes = record['lanes'];
  if (!Array.isArray(lanes)) fail('prefilter record carries no lanes');
  const lane = lanes.find(
    (entry) => (entry as Record<string, unknown>)['lane'] === PREFILTER_ARM_CONFIG.lane,
  ) as Record<string, unknown> | undefined;
  if (lane === undefined) fail(`prefilter record has no lane ${PREFILTER_ARM_CONFIG.lane}`);
  const ks = lane['ks'];
  if (!Array.isArray(ks)) fail('prefilter lane carries no k summaries');
  const reading = ks.find(
    (entry) => (entry as Record<string, unknown>)['k'] === PREFILTER_ARM_CONFIG.prefilterK,
  ) as Record<string, unknown> | undefined;
  if (reading === undefined) fail(`prefilter lane has no k=${String(PREFILTER_ARM_CONFIG.prefilterK)} reading`);
  return {
    record: 'poc-memory-lexical-prefilter-r392',
    sha256: sha256Hex(text),
    lane: PREFILTER_ARM_CONFIG.lane,
    k: PREFILTER_ARM_CONFIG.prefilterK,
    coverage: reading['coverage'] as number,
    completeShare: reading['completeShare'] as number,
    charShare: reading['charShare'] as number,
  };
}

function derive(): void {
  const paths = {
    baseline: (process.env['POC_PA_BASELINE'] ?? '').trim(),
    treatment: (process.env['POC_PA_TREATMENT'] ?? '').trim(),
    dense: (process.env['POC_PA_DENSE'] ?? '').trim(),
    prefilter: (process.env['POC_PA_PREFILTER'] ?? '').trim(),
  };
  for (const [key, path] of Object.entries(paths)) {
    if (path === '') fail(`POC_PA_${key.toUpperCase()} must name the ${key} record`);
  }
  const baselineText = readText(paths.baseline, 'baseline record');
  const treatmentText = readText(paths.treatment, 'treatment record');
  const denseText = readText(paths.dense, 'dense record');
  const prefilterText = readText(paths.prefilter, 'prefilter record');
  const baseline = asRecord(baselineText, 'baseline record');
  const treatment = asRecord(treatmentText, 'treatment record');
  const dense = asRecord(denseText, 'dense record');
  const treatmentById = new Map(treatment.items.map((item) => [item.id, item]));
  const denseById = new Map(dense.items.map((item) => [item.id, item]));
  const rows: PrefilterArmRow[] = [];
  for (const item of baseline.items) {
    const treated = treatmentById.get(item.id);
    const denseItem = denseById.get(item.id);
    if (treated === undefined || denseItem === undefined) fail(`task ${item.id} is missing from a record`);
    rows.push({
      id: item.id,
      baselineCorrect: item.correct === true,
      treatmentCorrect: treated.correct === true,
      denseCorrect: denseItem.correct === true,
      baselinePackChars: packCharsOf(item),
      baselinePackIds: packIdsOf(item),
      treatmentPackChars: packCharsOf(treated),
      treatmentPackIds: packIdsOf(treated),
    });
  }
  if (rows.length !== treatment.items.length || rows.length !== dense.items.length) {
    fail('records cover different task counts');
  }
  const next = {
    schema: PREFILTER_ARM_GATE_SCHEMA,
    metric: PREFILTER_ARM_GATE_METRIC,
    config: PREFILTER_ARM_CONFIG,
    arms: {
      baseline: billingOf(baseline, 'poc-memory-lane-full-lme-window-r391', PREFILTER_ARM_CONFIG.baselineArm),
      treatment: billingOf(treatment, 'poc-memory-lane-full-lme-window-hybrid-pre32-r394', PREFILTER_ARM_CONFIG.treatmentArm),
      dense: billingOf(dense, 'poc-memory-lane-full-lme-r384', PREFILTER_ARM_CONFIG.denseArm),
    },
    prefilter: prefilterProjectionOf(prefilterText),
    rows,
    reference: REFERENCES,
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPrefilterArmRecord;
    checkMemoryPrefilterArmGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPrefilterArmLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPrefilterArmGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPrefilterArmLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

/**
 * Memory prefilter projection gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-prefilter-projection-gate -- --check --record poc-memory-prefilter-projection-r396
 *   pnpm eval:memory-prefilter-projection-gate -- --record poc-memory-prefilter-projection-r396 --write
 *   pnpm eval:memory-prefilter-projection-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` reads the committed R392 lexical gate, the R394 prefilter arm gate and records, the
 * R391 window record and the two LoCoMo records, so no number is typed by hand.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROJECTION_CONFIG,
  PROJECTION_GATE_METRIC,
  PROJECTION_GATE_SCHEMA,
  buildMemoryPrefilterProjectionGate,
  checkMemoryPrefilterProjectionGate,
  memoryPrefilterProjectionLines,
  type MemoryPrefilterProjectionRecord,
  type ProjectionInput,
  type ProjectionSource,
} from '../memory-prefilter-projection-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PP_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PP_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-prefilter-projection-gate.json');
const RECORD_NAME = 'poc-memory-prefilter-projection-r396';
const FIXTURE_REL = 'eval/fixtures/memory-prefilter-projection-gate.json';

const SOURCES: readonly { readonly label: string; readonly path: string }[] = [
  { label: 'lexical-prefilter-r392', path: 'eval/results/poc-memory-lexical-prefilter-r392.json' },
  { label: 'lme-prefilter-arm-r394', path: 'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { label: 'lme-prefilter-gate-r394', path: 'eval/results/poc-memory-prefilter-arm-gate-r394.json' },
  { label: 'lme-window-r391', path: 'eval/results/poc-memory-lane-full-lme-window-r391.json' },
  { label: 'locomo-hybrid-r384', path: 'eval/results/poc-memory-lane-full-locomo-r384.json' },
  { label: 'locomo-window-r392', path: 'eval/results/poc-memory-lane-full-locomo-window-r392.json' },
];

const REFERENCE = [
  'R392 lexical prefilter gate: evidence recall and character share of the stemmed BM25 shortlist at K=4/8/16/32 for both lanes.',
  'R394 prefilter arm gate and record: LongMemEval-S top-32 prefiltered hybrid window arm, 396/500 = 0.7920 against the R391 window default 0.7720, exact McNemar p = 0.1214, LLM CNY 2.4725 plus embedding CNY 3.1084 (6,216,709 tokens).',
  'R384 full LoCoMo hybrid record: 948/1,986 = 0.4773, LLM CNY 3.7015 plus embedding CNY 0.2052 (410,340 tokens).',
  'R392 full LoCoMo window default record: 1,047/1,986 = 0.5272.',
];

const NOTES = [
  'This gate projects what a cheaper prefilter tier on LongMemEval-S and a prefiltered semantic arm on LoCoMo would save, and decides whether either paid run is justified.',
  'The projection multiplies the measured embedding bill by the character share ratio from R392; no model, embedding or network call is made.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-prefilter-projection-gate] ${message}\n`);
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

function fixtureInput(text: string): ProjectionInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PROJECTION_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PROJECTION_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ProjectionInput, 'source'>),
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

function numberAt(source: Record<string, unknown>, path: readonly string[], label: string): number {
  let current: unknown = source;
  for (const key of path) {
    current = recordOf(current, label)[key];
  }
  if (typeof current !== 'number' || !Number.isFinite(current)) fail(`${label} must be a finite number`);
  return current;
}

function derive(): void {
  const texts = new Map<string, string>();
  const sources: ProjectionSource[] = [];
  for (const source of SOURCES) {
    const text = readText(join(ROOT, source.path), source.label);
    texts.set(source.label, text);
    sources.push({ label: source.label, path: source.path, sha256: sha256Hex(text) });
  }
  const lexical = recordOf(parseJson(texts.get('lexical-prefilter-r392')!, 'lexical gate'), 'lexical gate');
  const lanes = arrayOf(lexical['lanes'], 'lexical gate lanes');
  const locomoLane = lanes.map((entry) => recordOf(entry, 'lexical lane')).find((entry) => entry['lane'] === 'locomo10');
  if (locomoLane === undefined) fail('lexical gate has no locomo10 lane');
  const ks = arrayOf(locomoLane['ks'], 'locomo ks').map((entry) => {
    const row = recordOf(entry, 'locomo ks row');
    const k = row['k'];
    const coverage = row['coverage'];
    const charShare = row['charShare'];
    if (typeof k !== 'number' || typeof coverage !== 'number' || typeof charShare !== 'number') {
      fail('locomo ks row must carry numeric k, coverage and charShare');
    }
    return { k, coverage, charShare };
  });
  const lmeLane = lanes.map((entry) => recordOf(entry, 'lexical lane')).find((entry) => entry['lane'] === 'longmemeval-s');
  if (lmeLane === undefined) fail('lexical gate has no longmemeval-s lane');
  const lmeKs = arrayOf(lmeLane['ks'], 'lme ks').map((entry) => recordOf(entry, 'lme ks row'));
  const lmeK16 = lmeKs.find((row) => row['k'] === 16);
  const lmeK32 = lmeKs.find((row) => row['k'] === 32);
  if (lmeK16 === undefined || lmeK32 === undefined) fail('lexical gate must measure longmemeval-s K=16 and K=32');
  const paidRecord = recordOf(parseJson(texts.get('lme-prefilter-arm-r394')!, 'R394 lme record'), 'R394 lme record');
  const paidGate = recordOf(parseJson(texts.get('lme-prefilter-gate-r394')!, 'R394 prefilter gate'), 'R394 gate');
  const windowRecord = recordOf(parseJson(texts.get('lme-window-r391')!, 'R391 window record'), 'R391 window record');
  const locomoHybrid = recordOf(parseJson(texts.get('locomo-hybrid-r384')!, 'R384 locomo record'), 'R384 locomo record');
  const locomoWindow = recordOf(parseJson(texts.get('locomo-window-r392')!, 'R392 locomo record'), 'R392 locomo record');
  const longmemeval = {
    lane: 'longmemeval-s' as const,
    tasks: 500,
    paidK: 32,
    paidCharShare: numberAt(lmeK32, ['charShare'], 'lme K=32 charShare'),
    paidCoverage: numberAt(lmeK32, ['coverage'], 'lme K=32 coverage'),
    paidSemanticAccuracy: numberAt(paidRecord, ['totals', 'accuracy'], 'R394 accuracy'),
    baselineAccuracy: numberAt(windowRecord, ['totals', 'accuracy'], 'R391 accuracy'),
    paidPairedP: numberAt(paidGate, ['paired', 'mcnemarP'], 'R394 paired p'),
    paidEmbeddingTokens: numberAt(paidRecord, ['embedding', 'tokens'], 'R394 embedding tokens'),
    paidEmbeddingCny: numberAt(paidRecord, ['embedding', 'cny'], 'R394 embedding cny'),
    paidLlmCny: numberAt(paidRecord, ['totals', 'cny'], 'R394 llm cny'),
    cheaperK: 16,
    cheaperCharShare: numberAt(lmeK16, ['charShare'], 'lme K=16 charShare'),
    cheaperCoverage: numberAt(lmeK16, ['coverage'], 'lme K=16 coverage'),
  };
  const locomo = {
    lane: 'locomo10' as const,
    tasks: 1986,
    defaultAccuracy: numberAt(locomoWindow, ['totals', 'accuracy'], 'R392 locomo accuracy'),
    semanticAccuracy: numberAt(locomoHybrid, ['totals', 'accuracy'], 'R384 locomo accuracy'),
    poolEmbeddingTokens: numberAt(locomoHybrid, ['embedding', 'tokens'], 'R384 embedding tokens'),
    poolEmbeddingCny: numberAt(locomoHybrid, ['embedding', 'cny'], 'R384 embedding cny'),
    llmCny: numberAt(locomoHybrid, ['totals', 'cny'], 'R384 llm cny'),
    ks,
  };
  const payload = { config: PROJECTION_CONFIG, sources, longmemeval, locomo };
  const next = {
    schema: PROJECTION_GATE_SCHEMA,
    metric: PROJECTION_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE}\n`);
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPrefilterProjectionRecord;
    checkMemoryPrefilterProjectionGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPrefilterProjectionLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPrefilterProjectionGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPrefilterProjectionLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

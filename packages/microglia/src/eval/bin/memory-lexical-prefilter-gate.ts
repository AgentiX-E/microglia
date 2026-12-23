/**
 * Memory lexical-prefilter gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-lexical-prefilter-gate -- --check --record poc-memory-lexical-prefilter-r392
 *   pnpm eval:memory-lexical-prefilter-gate -- --record poc-memory-lexical-prefilter-r392 --write
 *   pnpm eval:memory-lexical-prefilter-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose readings drifted.
 * `--derive` replays the lexical shortlist over the official full fixtures; it reads
 * `POC_PF_LME_FIXTURE` and `POC_PF_LOCOMO_FIXTURE` (run it with NODE_OPTIONS=--max-old-space-size=10240).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PREFILTER_CONFIG,
  PREFILTER_GATE_METRIC,
  PREFILTER_GATE_SCHEMA,
  PREFILTER_KS,
  PREFILTER_LANES,
  buildMemoryLexicalPrefilterGate,
  checkMemoryLexicalPrefilterGate,
  derivePrefilterRows,
  memoryLexicalPrefilterLines,
  type MemoryLexicalPrefilterRecord,
  type PrefilterInput,
  type PrefilterLaneManifest,
  type PrefilterRow,
} from '../memory-lexical-prefilter-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PF_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PF_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-lexical-prefilter-gate.json');
const RECORD_NAME = 'poc-memory-lexical-prefilter-r392';
const FIXTURE_REL = 'eval/fixtures/memory-lexical-prefilter-gate.json';

const REFERENCE = [
  'Official full splits normalized by eval:lane-full-fixtures: LongMemEval-S 500 tasks (sha256 fbad039f...), LoCoMo 1,986 tasks (sha256 aae63643...).',
  'Annotated gold evidence: LongMemEval-S answer_session_ids and LoCoMo evidence dia ids, as carried by memory-lane-adapters.ts.',
  'Write unit and retrieval store: the R391 default window arm (1,600-character windows, Porter stemming, relative-time normalisation) opened through cortex EmbeddedMemory.',
  'Cost baseline: R384 hybrid full-split embedding spend (LongMemEval-S CNY 32.6643, LoCoMo CNY 0.2052) and the R383 semantic embedding rate CNY 0.5 per million tokens.',
];

const NOTES = [
  'This gate asks how much annotated gold evidence survives a lexical top-K shortlist before any cosine reranker runs; it makes no model, embedding or network call.',
  'The character share is candidate text over the whole task pool: it is the fraction of embedding characters a prefilter would still pay for.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-lexical-prefilter-gate] ${message}\n`);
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

function fixtureInput(text: string): PrefilterInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PREFILTER_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${PREFILTER_GATE_SCHEMA}, got ${String(parsed['schema'])}`,
    );
  }
  return {
    ...(parsed as unknown as Omit<PrefilterInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

async function derive(): Promise<void> {
  const lanes: PrefilterLaneManifest[] = [];
  const rows: PrefilterRow[] = [];
  for (const lane of PREFILTER_LANES) {
    const envName = lane === 'longmemeval-s' ? 'POC_PF_LME_FIXTURE' : 'POC_PF_LOCOMO_FIXTURE';
    const path = (process.env[envName] ?? '').trim();
    if (path === '') {
      fail(`${envName} must name the normalized full fixture for ${lane}`);
    }
    const text = readText(path, `${lane} full fixture`);
    const laneRows = await derivePrefilterRows(lane, text, PREFILTER_CONFIG);
    lanes.push({ lane, fixture: { sha256: sha256Hex(text), tasks: laneRows.length } });
    rows.push(...laneRows);
    process.stdout.write(`derived ${String(laneRows.length)} rows for ${lane}\n`);
  }
  const next = {
    schema: PREFILTER_GATE_SCHEMA,
    metric: PREFILTER_GATE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify({ lanes, rows })) },
    config: {
      granularity: PREFILTER_CONFIG.granularity,
      windowChars: PREFILTER_CONFIG.windowChars,
      stemming: PREFILTER_CONFIG.stemming,
      time: PREFILTER_CONFIG.time,
      ks: [...PREFILTER_KS],
    },
    lanes,
    rows,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  if (has('--derive')) {
    await derive();
    return;
  }
  const recordName = flag('--record') || RECORD_NAME;
  const fixtureText = readText(FIXTURE, 'fixture');
  const input = fixtureInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryLexicalPrefilterRecord;
    checkMemoryLexicalPrefilterGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryLexicalPrefilterLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryLexicalPrefilterGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryLexicalPrefilterLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

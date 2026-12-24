/**
 * Memory LoCoMo coverage-ceiling command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-locomo-coverage-ceiling-gate -- --derive
 *   pnpm eval:memory-locomo-coverage-ceiling-gate -- --record poc-memory-locomo-coverage-ceiling-gate-r411 --write
 *   pnpm eval:memory-locomo-coverage-ceiling-gate -- --check --record poc-memory-locomo-coverage-ceiling-gate-r411
 *
 * `--derive` reads the committed R406 citation-gate fixture and reduces its 1,986 rows to the
 * fields the ceiling needs (id, category, correct, missing), binding the R406 fixture and record
 * digests. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COVERAGE_CEILING_CONFIG,
  COVERAGE_CEILING_METRIC,
  COVERAGE_CEILING_SCHEMA,
  buildCoverageCeilingGate,
  checkCoverageCeilingGate,
  memoryCoverageCeilingLines,
  type CoverageCategory,
  type CoverageCeilingInput,
  type CoverageCeilingRow,
  type CoverageCeilingSource,
  type MemoryCoverageCeilingRecord,
} from '../memory-locomo-coverage-ceiling-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_CEIL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_CEIL_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-coverage-ceiling-gate.json');
const R406_FIXTURE = process.env['POC_CEIL_R406_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-citation-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-coverage-ceiling-gate.json';
const R406_FIXTURE_REL = 'eval/fixtures/memory-locomo-citation-gate.json';
const R406_RECORD_REL = 'eval/results/poc-memory-locomo-citation-gate-r406.json';
const RECORD_NAME = 'poc-memory-locomo-coverage-ceiling-gate-r411';

const REFERENCE = [
  'Source rows: the R406 citation-gate fixture (eval/fixtures/memory-locomo-citation-gate.json) over the R392 LoCoMo window record; its per-row correct, category and missing citation counts are the only inputs.',
  'Complete-row accuracy: the R406 category reading for rows with every official citation present.',
  'SOTA reference: the published 0.9470 LoCoMo figure is registered as an external comparison point, not re-measured here.',
];

const NOTES = [
  'The projection reassigns every row that misses at least one official citation its category complete-row accuracy; it bounds a mean-reassignment headroom and no model or embedding call is made.',
  'The ceiling is computed over all 1,986 official LoCoMo questions, the same split as the R392 record.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-coverage-ceiling] ${message}\n`);
  process.exit(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) fail(`${label} must be a non-empty string`);
  return value;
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

function derive(): void {
  const r406FixtureText = readText(R406_FIXTURE, 'R406 citation-gate fixture');
  const r406RecordText = readText(join(ROOT, R406_RECORD_REL), 'R406 citation-gate record');
  const parsed = parseJson(r406FixtureText, 'R406 citation-gate fixture');
  if (!isRecord(parsed) || !Array.isArray(parsed['rows'])) fail('R406 fixture must carry rows');
  const rows: CoverageCeilingRow[] = [];
  for (const raw of parsed['rows'] as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['correct'] !== 'boolean' ||
      typeof raw['missing'] !== 'number'
    ) {
      fail('R406 fixture row must carry id, category, correct and missing');
    }
    rows.push({
      id: raw['id'],
      category: raw['category'] as CoverageCategory,
      correct: raw['correct'],
      missing: raw['missing'],
    });
  }
  const sources: CoverageCeilingSource[] = [
    {
      record: R406_RECORD_REL,
      recordSha256: sha256Hex(r406RecordText),
      fixture: R406_FIXTURE_REL,
      fixtureSha256: sha256Hex(r406FixtureText),
      derivedBy: 'pnpm eval:memory-locomo-coverage-ceiling-gate -- --derive',
    },
  ];
  const payload = { config: COVERAGE_CEILING_CONFIG, sources, rows };
  const next = {
    schema: COVERAGE_CEILING_SCHEMA,
    metric: COVERAGE_CEILING_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): CoverageCeilingInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== COVERAGE_CEILING_SCHEMA) {
    fail(`fixture schema mismatch: expected ${COVERAGE_CEILING_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<CoverageCeilingInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryCoverageCeilingRecord;
    checkCoverageCeilingGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryCoverageCeilingLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildCoverageCeilingGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryCoverageCeilingLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

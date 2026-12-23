/**
 * Memory availability gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-availability-gate -- --check --record poc-memory-availability-r385
 *   pnpm eval:memory-availability-gate -- --record poc-memory-availability-r385 --write
 *   pnpm eval:memory-availability-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose verdict drifted.
 * `--derive` regenerates the compact rows from the full records and official fixtures; it needs
 * `POC_MA_LME_RECORD`, `POC_MA_LME_FIXTURE`, `POC_MA_LOCOMO_RECORD` and `POC_MA_LOCOMO_FIXTURE`
 * (the LongMemEval fixture is 256 MB, so run it with `NODE_OPTIONS=--max-old-space-size=10240`).
 */
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEMORY_AVAILABILITY_GATE_SCHEMA,
  buildMemoryAvailabilityGate,
  checkMemoryAvailabilityGate,
  deriveMemoryAvailabilityRows,
  maSha256Hex,
  memoryAvailabilityGateLines,
  type MaInput,
  type MaRow,
  type MaSource,
  type MemoryAvailabilityRecord,
} from '../memory-availability-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_MA_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_MA_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-availability-gate.json');
const RECORD_NAME = 'poc-memory-availability-r385';
const FIXTURE_REL = 'eval/fixtures/memory-availability-gate.json';

function fail(message: string): never {
  process.stderr.write(`[memory-availability-gate] ${message}\n`);
  process.exit(1);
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

function hashFile(path: string): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

function fixtureInput(text: string): MaInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== MEMORY_AVAILABILITY_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${MEMORY_AVAILABILITY_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<MaInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: maSha256Hex(text) },
  };
}

function derive(): void {
  const fixtureText = readText(FIXTURE, 'fixture');
  const fixture = parseJson(fixtureText, `fixture ${FIXTURE}`) as MaInput;
  const paths = {
    lmeRecord: process.env['POC_MA_LME_RECORD'] ?? join(ROOT, 'eval/results/poc-memory-lane-full-lme-r384.json'),
    lmeFixture: process.env['POC_MA_LME_FIXTURE'] ?? '',
    locomoRecord:
      process.env['POC_MA_LOCOMO_RECORD'] ?? join(ROOT, 'eval/results/poc-memory-lane-full-locomo-r384.json'),
    locomoFixture: process.env['POC_MA_LOCOMO_FIXTURE'] ?? '',
  };
  for (const [name, path] of Object.entries(paths)) {
    if (path === '') fail(`--derive needs the ${name} path in the environment`);
  }
  const rows: MaRow[] = deriveMemoryAvailabilityRows(
    parseJson(readText(paths.lmeRecord, 'longmemeval record'), 'longmemeval record'),
    parseJson(readText(paths.lmeFixture, 'longmemeval fixture'), 'longmemeval fixture'),
    parseJson(readText(paths.locomoRecord, 'locomo record'), 'locomo record'),
    parseJson(readText(paths.locomoFixture, 'locomo fixture'), 'locomo fixture'),
  );
  const sources: MaSource[] = fixture.sources.map((source) => {
    if (source.lane === 'longmemeval-s') {
      return {
        ...source,
        recordSha256: hashFile(paths.lmeRecord),
        fixtureSha256: hashFile(paths.lmeFixture),
      };
    }
    return {
      ...source,
      recordSha256: hashFile(paths.locomoRecord),
      fixtureSha256: hashFile(paths.locomoFixture),
    };
  });
  const next = { ...fixture, sources, rows };
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(`derived ${String(rows.length)} rows into ${FIXTURE}\n`);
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
  const input = fixtureInput(readText(FIXTURE, 'fixture'));
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryAvailabilityRecord;
    checkMemoryAvailabilityGate(record, input);
    for (const line of memoryAvailabilityGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryAvailabilityGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryAvailabilityGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

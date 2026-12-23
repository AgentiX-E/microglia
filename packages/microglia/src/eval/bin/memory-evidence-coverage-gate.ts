/**
 * Memory evidence-coverage gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-evidence-coverage-gate -- --check --record poc-memory-evidence-coverage-r388
 *   pnpm eval:memory-evidence-coverage-gate -- --record poc-memory-evidence-coverage-r388 --write
 *   pnpm eval:memory-evidence-coverage-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose verdict drifted.
 * `--derive` regenerates the compact rows from the full records and official fixtures; it needs
 * `POC_EC_LME_RECORD`, `POC_EC_LME_FIXTURE`, `POC_EC_LOCOMO_RECORD` and `POC_EC_LOCOMO_FIXTURE`
 * (the LongMemEval fixture is 245 MB, so run it with `NODE_OPTIONS=--max-old-space-size=10240`).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVIDENCE_COVERAGE_GATE_SCHEMA,
  buildMemoryEvidenceCoverageGate,
  checkMemoryEvidenceCoverageGate,
  deriveEvidenceCoverageRows,
  ecSha256Hex,
  memoryEvidenceCoverageGateLines,
  type EcInput,
  type EcRow,
  type EcSource,
  type MemoryEvidenceCoverageRecord,
} from '../memory-evidence-coverage-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_EC_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_EC_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-evidence-coverage-gate.json');
const RECORD_NAME = 'poc-memory-evidence-coverage-r388';
const FIXTURE_REL = 'eval/fixtures/memory-evidence-coverage-gate.json';

function fail(message: string): never {
  process.stderr.write(`[memory-evidence-coverage-gate] ${message}\n`);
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

function fixtureInput(text: string): EcInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== EVIDENCE_COVERAGE_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${EVIDENCE_COVERAGE_GATE_SCHEMA}, got ${String(parsed['schema'])}`,
    );
  }
  return {
    ...(parsed as unknown as Omit<EcInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: ecSha256Hex(text) },
  };
}

function derive(): void {
  const fixtureText = readText(FIXTURE, 'fixture');
  const fixture = parseJson(fixtureText, `fixture ${FIXTURE}`) as EcInput;
  const paths = {
    lmeRecord:
      process.env['POC_EC_LME_RECORD'] ??
      join(ROOT, 'eval/results/poc-memory-lane-full-lme-r384.json'),
    lmeFixture: process.env['POC_EC_LME_FIXTURE'] ?? '',
    locomoRecord:
      process.env['POC_EC_LOCOMO_RECORD'] ??
      join(ROOT, 'eval/results/poc-memory-lane-full-locomo-r384.json'),
    locomoFixture: process.env['POC_EC_LOCOMO_FIXTURE'] ?? '',
  };
  for (const [name, path] of Object.entries(paths)) {
    if (path === '') fail(`--derive needs the ${name} path in the environment`);
  }
  const rows: EcRow[] = deriveEvidenceCoverageRows(
    parseJson(readText(paths.lmeRecord, 'longmemeval record'), 'longmemeval record'),
    parseJson(readText(paths.lmeFixture, 'longmemeval fixture'), 'longmemeval fixture'),
    parseJson(readText(paths.locomoRecord, 'locomo record'), 'locomo record'),
    parseJson(readText(paths.locomoFixture, 'locomo fixture'), 'locomo fixture'),
  );
  const sources: EcSource[] = fixture.sources.map((source) => {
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
    const record = parseJson(text, `record ${recordName}`) as MemoryEvidenceCoverageRecord;
    checkMemoryEvidenceCoverageGate(record, input);
    for (const line of memoryEvidenceCoverageGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryEvidenceCoverageGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryEvidenceCoverageGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

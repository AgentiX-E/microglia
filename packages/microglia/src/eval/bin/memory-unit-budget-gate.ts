/**
 * Memory unit-budget gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-unit-budget-gate -- --check --record poc-memory-unit-budget-r389
 *   pnpm eval:memory-unit-budget-gate -- --record poc-memory-unit-budget-r389 --write
 *   pnpm eval:memory-unit-budget-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose verdict drifted.
 * `--derive` replays the three write units over the official full fixtures; it needs
 * `POC_UB_LME_FIXTURE` and `POC_UB_LOCOMO_FIXTURE` (LongMemEval is 245 MB, so run it with
 * `NODE_OPTIONS=--max-old-space-size=10240`).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UNIT_BUDGET_GATE_SCHEMA,
  buildMemoryUnitBudgetGate,
  checkMemoryUnitBudgetGate,
  deriveUnitBudgetRows,
  memoryUnitBudgetGateLines,
  ubSha256Hex,
  type MemoryUnitBudgetRecord,
  type UbInput,
  type UbRow,
  type UbSource,
} from '../memory-unit-budget-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_UB_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_UB_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-unit-budget-gate.json');
const RECORD_NAME = 'poc-memory-unit-budget-r389';
const FIXTURE_REL = 'eval/fixtures/memory-unit-budget-gate.json';

function fail(message: string): never {
  process.stderr.write(`[memory-unit-budget-gate] ${message}\n`);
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

function fixtureInput(text: string): UbInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== UNIT_BUDGET_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${UNIT_BUDGET_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<UbInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: ubSha256Hex(text) },
  };
}

async function derive(): Promise<void> {
  const fixtureText = readText(FIXTURE, 'fixture');
  const fixture = parseJson(fixtureText, `fixture ${FIXTURE}`) as UbInput;
  const paths = {
    lmeFixture: process.env['POC_UB_LME_FIXTURE'] ?? '',
    locomoFixture: process.env['POC_UB_LOCOMO_FIXTURE'] ?? '',
  };
  for (const [name, path] of Object.entries(paths)) {
    if (path === '') fail(`--derive needs the ${name} path in the environment`);
  }
  const lmeRows: UbRow[] = await deriveUnitBudgetRows(
    'longmemeval-s',
    parseJson(readText(paths.lmeFixture, 'longmemeval fixture'), 'longmemeval fixture'),
  );
  process.stderr.write(`longmemeval-s rows: ${String(lmeRows.length)}\n`);
  const locomoRows: UbRow[] = await deriveUnitBudgetRows(
    'locomo10',
    parseJson(readText(paths.locomoFixture, 'locomo fixture'), 'locomo fixture'),
  );
  process.stderr.write(`locomo10 rows: ${String(locomoRows.length)}\n`);
  const sources: UbSource[] = fixture.sources.map((source) => ({
    ...source,
    fixtureSha256: hashFile(
      source.lane === 'longmemeval-s' ? paths.lmeFixture : paths.locomoFixture,
    ),
  }));
  const next = { ...fixture, sources, rows: [...lmeRows, ...locomoRows] };
  writeFileSync(FIXTURE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  process.stdout.write(`derived ${String(lmeRows.length + locomoRows.length)} rows into ${FIXTURE}\n`);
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
  const input = fixtureInput(readText(FIXTURE, 'fixture'));
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryUnitBudgetRecord;
    checkMemoryUnitBudgetGate(record, input);
    for (const line of memoryUnitBudgetGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryUnitBudgetGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryUnitBudgetGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

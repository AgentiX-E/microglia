/**
 * Memory pack-fit gate command: committed fixture in, recomputable record out.
 *
 *   pnpm eval:memory-pack-fit-gate -- --check --record poc-memory-pack-fit-r387
 *   pnpm eval:memory-pack-fit-gate -- --record poc-memory-pack-fit-r387 --write
 *   pnpm eval:memory-pack-fit-gate -- --derive
 *
 * `--check` rebuilds the record from the fixture bytes and refuses one whose verdict drifted.
 * `--derive` regenerates the rows by running the lexical arm over the official LongMemEval-S
 * fixture; it needs `POC_PF_LME_FIXTURE` (245 MB, run with `NODE_OPTIONS=--max-old-space-size=10240`).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PACK_FIT_GATE_SCHEMA,
  PF_ARM,
  buildMemoryPackFitRecord,
  checkMemoryPackFitRecord,
  derivePackFitRows,
  memoryPackFitGateLines,
  pfSha256Hex,
  type MemoryPackFitRecord,
  type PfInput,
  type PfRow,
  type PfSource,
} from '../memory-pack-fit-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_PF_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_PF_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-pack-fit-gate.json');
const RECORD_NAME = 'poc-memory-pack-fit-r387';
const FIXTURE_REL = 'eval/fixtures/memory-pack-fit-gate.json';

function fail(message: string): never {
  process.stderr.write(`[memory-pack-fit-gate] ${message}\n`);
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

function fixtureInput(text: string): PfInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PACK_FIT_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PACK_FIT_GATE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PfInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: pfSha256Hex(text) },
  };
}

async function derive(): Promise<void> {
  const fixtureText = readText(FIXTURE, 'fixture');
  const fixture = parseJson(fixtureText, `fixture ${FIXTURE}`) as PfInput;
  const lmeFixture = process.env['POC_PF_LME_FIXTURE'] ?? '';
  if (lmeFixture === '') fail('--derive needs the lmeFixture path in POC_PF_LME_FIXTURE');
  process.stdout.write(`deriving pack-fit rows with arm ${PF_ARM} ...\n`);
  const rows: PfRow[] = await derivePackFitRows(
    parseJson(readText(lmeFixture, 'longmemeval fixture'), 'longmemeval fixture'),
  );
  const sources: PfSource[] = fixture.sources.map((source) => ({
    ...source,
    fixtureSha256: hashFile(lmeFixture),
  }));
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
    derive().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
    return;
  }
  const recordName = flag('--record') || RECORD_NAME;
  const input = fixtureInput(readText(FIXTURE, 'fixture'));
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryPackFitRecord;
    checkMemoryPackFitRecord(record, input);
    for (const line of memoryPackFitGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPackFitRecord(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of memoryPackFitGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

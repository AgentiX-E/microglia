/**
 * R505 readback command: the official LongMemEval-S release and the committed R502 residual
 * ledger in, one recomputable zero-call write-side index pricing record out.
 *
 *   pnpm eval:longmemeval-write-index-feasibility -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-write-index-feasibility -- --write
 *   pnpm eval:longmemeval-write-index-feasibility -- --check --record poc-longmemeval-write-index-r505
 *
 * `--derive` counts write units and characters per granularity through the committed intake over
 * all 500 tasks and over the R502 coverage misses, and stores only those six numbers per
 * granularity; no transcript text and no answer is stored. `--write` and `--check` rebuild the
 * record from that fixture and compare bytes. Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_WRITE_INDEX_METRIC,
  LME_WRITE_INDEX_SCHEMA,
  WRITE_INDEX_FIXTURE_REL,
  buildWriteIndexRecord,
  checkWriteIndexRecord,
  deriveWriteIndexFixture,
  validateWriteIndexFixture,
  writeIndexLines,
  type WriteIndexFixture,
  type WriteIndexRecord,
} from '../longmemeval-write-index-feasibility.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_WRITE_INDEX_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_WRITE_INDEX_FIXTURE'] ?? repoRoot(WRITE_INDEX_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-write-index-r505';
const RESIDUAL_REL = 'eval/fixtures/longmemeval-residual-ledger.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-write-index-feasibility] ${message}\n`);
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

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

async function deriveFixture(fullPath: string): Promise<void> {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(fullText) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const residualPath = join(repoRoot('.'), RESIDUAL_REL);
  const residualText = readText(residualPath, 'residual ledger fixture');
  const fixture = await deriveWriteIndexFixture(parseJson(fullText, 'full fixture'), parseJson(residualText, 'residual fixture'), {
    releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    residualPath: RESIDUAL_REL,
    residualSha256: sha256(residualText),
  });
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-write-index-feasibility] derived ${FIXTURE} from ${fixture.dataset.tasks} tasks and ${fixture.subsetTasks} coverage misses\n`,
  );
}

function readFixture(): { fixture: WriteIndexFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'write-index fixture');
  let fixture: WriteIndexFixture;
  try {
    fixture = validateWriteIndexFixture(parseJson(text, 'write-index fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, source: { path: WRITE_INDEX_FIXTURE_REL, sha256: sha256(text) } };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    const fullPath = flagOf(argv, '--full-fixture') || process.env['POC_LME_FULL_FIXTURE'] || '';
    if (fullPath === '') fail('--derive needs --full-fixture (or POC_LME_FULL_FIXTURE)');
    await deriveFixture(fullPath);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const { fixture, source } = readFixture();
  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as WriteIndexRecord;
    if (record.schema !== LME_WRITE_INDEX_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_WRITE_INDEX_SCHEMA} record`);
    }
    try {
      checkWriteIndexRecord(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-write-index-feasibility] ${name}: ${LME_WRITE_INDEX_METRIC} recomputes to itself\n`);
    return;
  }
  let record: WriteIndexRecord;
  try {
    record = buildWriteIndexRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of writeIndexLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-write-index-feasibility] wrote ${recordFile}\n`);
  }
}

void main();

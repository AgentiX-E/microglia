/**
 * R494 readback command: the official LongMemEval-S release, the R493 locus fixture and the
 * committed R486 baseline record in, one recomputable zero-call write-form shadow record out.
 *
 *   pnpm eval:longmemeval-write-shadow -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-write-shadow -- --write
 *   pnpm eval:longmemeval-write-shadow -- --check
 *
 * `--derive` replays eight write-form configurations over all 500 tasks in a fresh in-memory
 * cortex store and writes, per configuration and task, only the R493 token-class counts, the pack
 * character length, hits, bullets and the gold-session marker flag; no transcript text and no
 * answer is stored. `--write` and `--check` rebuild the record from that fixture and compare bytes.
 * Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_WRITE_SHADOW_FIXTURE_SCHEMA,
  LME_WRITE_SHADOW_SCHEMA,
  buildWriteShadowRecord,
  checkWriteShadowRecord,
  deriveWriteShadowFixture,
  validateWriteShadowFixture,
  writeShadowLines,
  type WriteShadowFixture,
  type WriteShadowRecord,
} from '../longmemeval-write-shadow.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_WRITE_SHADOW_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_WRITE_SHADOW_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-write-shadow.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-write-shadow.json';
const RECORD_NAME = 'poc-longmemeval-write-shadow-r494';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-r486.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-write-shadow] ${message}\n`);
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

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
};

async function deriveFixture(fullPath: string): Promise<void> {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(fullText) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const locusPath = join(repoRoot('.'), LOCUS_REL);
  const locusText = readText(locusPath, 'locus fixture');
  const baselinePath = join(repoRoot('.'), BASELINE_REL);
  const baselineText = readText(baselinePath, 'baseline record');
  const baseline = parseJson(baselineText, 'baseline record') as LaneRecord;
  if (baseline.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
    fail(`${BASELINE_REL} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (baseline.lane !== 'longmemeval-s') fail(`${BASELINE_REL} is lane ${baseline.lane}, not longmemeval-s`);
  const fixture = await deriveWriteShadowFixture(parseJson(fullText, 'full fixture'), parseJson(locusText, 'locus fixture'), baseline, {
    releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    locusPath: LOCUS_REL,
    locusSha256: sha256(locusText),
    baselinePath: BASELINE_REL,
    baselineSha256: sha256(baselineText),
  });
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-write-shadow] derived ${FIXTURE} from ${fixture.dataset.tasks} tasks\n`);
}

function readFixture(): { fixture: WriteShadowFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'write-shadow fixture');
  let fixture: WriteShadowFixture;
  try {
    fixture = validateWriteShadowFixture(parseJson(text, 'write-shadow fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  if (fixture.schema !== LME_WRITE_SHADOW_FIXTURE_SCHEMA) {
    fail(`fixture is not a ${LME_WRITE_SHADOW_FIXTURE_SCHEMA} fixture`);
  }
  return { fixture, source: { path: FIXTURE_REL, sha256: sha256(text) } };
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
    const record = stored as WriteShadowRecord;
    if (record.schema !== LME_WRITE_SHADOW_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_WRITE_SHADOW_SCHEMA} record`);
    }
    try {
      checkWriteShadowRecord(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-write-shadow] ${name}: the verdict recomputes to itself\n`);
    return;
  }
  let record: WriteShadowRecord;
  try {
    record = buildWriteShadowRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of writeShadowLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-write-shadow] wrote ${recordFile}\n`);
  }
}

void main();

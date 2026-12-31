/**
 * R504 readback command: the official LongMemEval-S release, the R493 locus fixture and the
 * committed R500 48k record in, one recomputable zero-call unit-budget shadow record out.
 *
 *   pnpm eval:longmemeval-unit-budget-shadow -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-unit-budget-shadow -- --write
 *   pnpm eval:longmemeval-unit-budget-shadow -- --check --record poc-longmemeval-unit-budget-shadow-r504
 *
 * `--derive` replays the six registered configurations over all 500 tasks in a fresh in-memory
 * cortex store and writes, per configuration and task, only the R493 token-class counts, the pack
 * character length, hits, units and the gold-session rank; no transcript text and no answer is
 * stored. `--write` and `--check` rebuild the record from that fixture and compare bytes. Zero
 * model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_UNIT_SHADOW_METRIC,
  LME_UNIT_SHADOW_SCHEMA,
  UNIT_SHADOW_FIXTURE_REL,
  buildUnitShadowRecord,
  checkUnitShadowRecord,
  deriveUnitShadowFixture,
  unitShadowLines,
  validateUnitShadowFixture,
  type UnitShadowRecord,
} from '../longmemeval-unit-budget-shadow.js';
import type { LeverShadowFixture } from '../longmemeval-lever-shadow.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_UNIT_SHADOW_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_UNIT_SHADOW_FIXTURE'] ?? repoRoot(UNIT_SHADOW_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-unit-budget-shadow-r504';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-unit-budget-shadow] ${message}\n`);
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

type LaneRecord = { readonly schema: string; readonly lane: string };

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
  const fixture = await deriveUnitShadowFixture(
    parseJson(fullText, 'full fixture'),
    parseJson(locusText, 'locus fixture'),
    baseline,
    {
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
      locusPath: LOCUS_REL,
      locusSha256: sha256(locusText),
      baselinePath: BASELINE_REL,
      baselineSha256: sha256(baselineText),
    },
  );
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-unit-budget-shadow] derived ${FIXTURE} from ${fixture.dataset.tasks} tasks\n`);
}

function readFixture(): { fixture: LeverShadowFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'unit-shadow fixture');
  let fixture: LeverShadowFixture;
  try {
    fixture = validateUnitShadowFixture(parseJson(text, 'unit-shadow fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, source: { path: UNIT_SHADOW_FIXTURE_REL, sha256: sha256(text) } };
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
    const record = stored as UnitShadowRecord;
    if (record.schema !== LME_UNIT_SHADOW_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_UNIT_SHADOW_SCHEMA} record`);
    }
    try {
      checkUnitShadowRecord(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-unit-budget-shadow] ${name}: ${LME_UNIT_SHADOW_METRIC} recomputes to itself\n`);
    return;
  }
  let record: UnitShadowRecord;
  try {
    record = buildUnitShadowRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of unitShadowLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-unit-budget-shadow] wrote ${recordFile}\n`);
  }
}

void main();

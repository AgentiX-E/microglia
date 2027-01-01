/**
 * R514 readback command: the released LongMemEval-S split, the R493 locus fixture and the R506
 * pilot record in, one zero-call selective-index ledger out.
 *
 *   pnpm eval:longmemeval-selective-index -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-selective-index -- --write
 *   pnpm eval:longmemeval-selective-index -- --check --record poc-longmemeval-selective-index-r514
 *
 * `--derive` ranks each task's sessions lexically against its question and stores only ranks,
 * character sums and counts; no session text and no answer is stored. `--write` and `--check`
 * rebuild the record from that fixture and compare bytes. Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_SELECTIVE_INDEX_FIXTURE_REL,
  LME_SELECTIVE_INDEX_SCHEMA,
  buildSelectiveIndexRecord,
  checkSelectiveIndexRecord,
  deriveSelectiveIndexFixture,
  selectiveIndexLines,
  validateSelectiveIndexFixture,
  type SelectiveIndexFixture,
  type SelectiveIndexRecord,
} from '../longmemeval-selective-index.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_SELECTIVE_INDEX_FIXTURE'] ?? repoRoot(LME_SELECTIVE_INDEX_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-selective-index-r514';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const PILOT_REL = 'eval/results/poc-longmemeval-extract-pilot-r506.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-selective-index] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail(`${label} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function deriveFixture(fullPath: string): void {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(fullText) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const locusText = readText(repoRoot(LOCUS_REL), 'locality fixture');
  const pilotText = readText(repoRoot(PILOT_REL), 'R506 pilot record');
  let fixture: SelectiveIndexFixture;
  try {
    fixture = deriveSelectiveIndexFixture(parseJson(fullText, 'full fixture'), parseJson(locusText, 'locus fixture'), parseJson(pilotText, 'pilot record'), {
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
      locusPath: LOCUS_REL,
      locusSha256: sha256(locusText),
      pilotPath: PILOT_REL,
      pilotSha256: sha256(pilotText),
    });
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-selective-index] derived ${FIXTURE} from ${fixture.dataset.tasks} tasks, ${fixture.ingest.sessions} sessions, anchor unit CNY ${String(fixture.anchor.unitCny)}\n`,
  );
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    const fullPath = flagOf(argv, '--full-fixture') || process.env['POC_LME_FULL_FIXTURE'] || '';
    if (fullPath === '') fail('--derive needs --full-fixture (or POC_LME_FULL_FIXTURE)');
    deriveFixture(fullPath);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(FIXTURE, 'selective-index fixture');
  let fixture: SelectiveIndexFixture;
  try {
    fixture = validateSelectiveIndexFixture(parseJson(fixtureText, 'selective-index fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = { path: LME_SELECTIVE_INDEX_FIXTURE_REL, sha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as SelectiveIndexRecord;
    if (stored.schema !== LME_SELECTIVE_INDEX_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_SELECTIVE_INDEX_SCHEMA} record`);
    }
    try {
      checkSelectiveIndexRecord(stored, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of selectiveIndexLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: SelectiveIndexRecord;
  try {
    record = buildSelectiveIndexRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of selectiveIndexLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-selective-index] wrote ${recordPath}\n`);
  }
}

main();

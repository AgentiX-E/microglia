/**
 * R527 readback command: the committed R526 rewrite-arm record, the committed R500 48k record, the
 * R493 locus fixture and the released LongMemEval-S fixture in, one zero-call rewrite-anatomy
 * ledger out.
 *
 *   pnpm eval:longmemeval-rewrite-anatomy -- --derive --full-fixture /path/to/full.json
 *   pnpm eval:longmemeval-rewrite-anatomy -- --write
 *   pnpm eval:longmemeval-rewrite-anatomy -- --check --record poc-longmemeval-rewrite-anatomy-r527
 *
 * `--derive` replays the top-2 selected sessions' verbatim window packs offline through cortex,
 * attributes every paired loss and stores only counts, booleans and pack sizes. `--write` and
 * `--check` rebuild the record from that fixture and compare bytes. Zero model calls, CNY 0.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_RWA_ANATOMY_FIXTURE_REL,
  LME_RWA_ANATOMY_SCHEMA,
  buildRewriteAnatomyRecord,
  checkRewriteAnatomyRecord,
  deriveRewriteAnatomyFixture,
  rewriteAnatomyLines,
  validateRewriteAnatomyFixture,
  type AnatomyFixture,
  type AnatomyRecord,
} from '../longmemeval-rewrite-anatomy.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from '../longmemeval-read-admission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_ANATOMY_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_ANATOMY_FIXTURE'] ?? repoRoot(LME_RWA_ANATOMY_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-rewrite-anatomy-r527';
const R526_REL = 'eval/results/poc-longmemeval-rewrite-arm-r526.json';
const R500_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-rewrite-anatomy] ${message}\n`);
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

async function deriveFixture(fullPath: string): Promise<void> {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  if (sha256(fullText) !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    fail('the full fixture sha256 is not the released LongMemEval-S fixture this round was registered against');
  }
  const r526Text = readText(repoRoot(R526_REL), 'R526 rewrite-arm record');
  const r500Text = readText(repoRoot(R500_REL), 'R500 48k record');
  const locusText = readText(repoRoot(LOCUS_REL), 'locus fixture');
  let fixture: AnatomyFixture;
  try {
    fixture = await deriveRewriteAnatomyFixture(
      parseJson(r526Text, 'R526 rewrite-arm record'),
      parseJson(r500Text, 'R500 48k record'),
      parseJson(locusText, 'locus fixture'),
      parseJson(fullText, 'full fixture'),
      {
        releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
        r526Path: R526_REL,
        r526Sha256: sha256(r526Text),
        r500Path: R500_REL,
        r500Sha256: sha256(r500Text),
        locusPath: LOCUS_REL,
        locusSha256: sha256(locusText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-rewrite-anatomy] derived ${FIXTURE}: ${String(fixture.rows.length)} rows\n`,
  );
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
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(FIXTURE, 'anatomy fixture');
  let fixture: AnatomyFixture;
  try {
    fixture = validateRewriteAnatomyFixture(parseJson(fixtureText, 'anatomy fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = { path: LME_RWA_ANATOMY_FIXTURE_REL, sha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as AnatomyRecord;
    if (stored.schema !== LME_RWA_ANATOMY_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_RWA_ANATOMY_SCHEMA} record`);
    }
    try {
      checkRewriteAnatomyRecord(stored, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of rewriteAnatomyLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: AnatomyRecord;
  try {
    record = buildRewriteAnatomyRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of rewriteAnatomyLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-rewrite-anatomy] wrote ${recordPath}\n`);
  }
}

void main();

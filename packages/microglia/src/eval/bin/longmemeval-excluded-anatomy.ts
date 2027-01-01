/**
 * R520 arm A command: the zero-call anatomy of the 19 excluded misses.
 *
 *   pnpm eval:longmemeval-excluded-anatomy -- --derive
 *   pnpm eval:longmemeval-excluded-anatomy -- --write --record poc-longmemeval-excluded-anatomy-r520
 *   pnpm eval:longmemeval-excluded-anatomy -- --check --record poc-longmemeval-excluded-anatomy-r520
 *
 * `--derive` reads four committed records and writes the 19-row fixture with their sha256 digests.
 * `--write` rebuilds the record from that fixture; `--check` refuses a byte of drift. No model or
 * embedder call is made, and no API key is read.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_EXCLUDED_FIXTURE_REL,
  buildExcludedAnatomyRecord,
  checkExcludedAnatomyRecord,
  deriveExcludedFixture,
  excludedAnatomyLines,
  validateExcludedFixture,
} from '../longmemeval-excluded-anatomy.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_EXCLUDED_ANATOMY_FIXTURE'] ?? repoRoot(LME_EXCLUDED_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-excluded-anatomy-r520';
const TREATMENT = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const LOCUS = 'eval/fixtures/longmemeval-fact-locus.json';
const LEDGER = 'eval/fixtures/longmemeval-residual-ledger.json';
const R507 = 'eval/results/poc-longmemeval-abstention-signals-r507.json';
const RELEASE_SHA256 = 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-excluded-anatomy] ${message}\n`);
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

function derive(): void {
  const treatmentText = readText(repoRoot(TREATMENT), 'R500 treatment record');
  const locusText = readText(repoRoot(LOCUS), 'R493 locus fixture');
  const ledgerText = readText(repoRoot(LEDGER), 'R502 residual ledger fixture');
  const r507Text = readText(repoRoot(R507), 'R507 abstention-signals record');
  let fixture;
  try {
    fixture = deriveExcludedFixture(
      parseJson(treatmentText, 'R500 treatment record'),
      parseJson(locusText, 'R493 locus fixture'),
      parseJson(ledgerText, 'R502 residual ledger fixture'),
      parseJson(r507Text, 'R507 abstention-signals record'),
      {
        releaseSha256: RELEASE_SHA256,
        treatmentSha256: sha256(treatmentText),
        locusSha256: sha256(locusText),
        ledgerSha256: sha256(ledgerText),
        r507Sha256: sha256(r507Text),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-excluded-anatomy] derived ${FIXTURE} with ${String(fixture.rows.length)} rows\n`);
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    derive();
    return;
  }
  const fixture = validateExcludedFixture(parseJson(readText(FIXTURE, 'excluded anatomy fixture'), 'excluded anatomy fixture'));
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record');
    try {
      checkExcludedAnatomyRecord(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of excludedAnatomyLines(buildExcludedAnatomyRecord(fixture))) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const record = buildExcludedAnatomyRecord(fixture);
  for (const line of excludedAnatomyLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-excluded-anatomy] wrote ${recordPath}\n`);
  }
}

main();

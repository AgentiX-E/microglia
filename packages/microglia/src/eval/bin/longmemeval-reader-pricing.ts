/**
 * R516 readback command: the committed R500 48k record and its R512 replicate in, one zero-call
 * reader-pricing ledger out.
 *
 *   pnpm eval:longmemeval-reader-pricing -- --derive
 *   pnpm eval:longmemeval-reader-pricing -- --write
 *   pnpm eval:longmemeval-reader-pricing -- --check --record poc-longmemeval-reader-pricing-r516
 *
 * `--derive` extracts the per-task token flow of the 500 answer calls and 499 judge calls and
 * stores only counts. `--write` and `--check` rebuild the record from that fixture and compare
 * bytes. Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_READER_PRICING_FIXTURE_REL,
  LME_READER_PRICING_SCHEMA,
  buildReaderPricingRecord,
  checkReaderPricingRecord,
  deriveReaderPricingFixture,
  readerPricingLines,
  validateReaderPricingFixture,
  type ReaderPricingFixture,
  type ReaderPricingRecord,
} from '../longmemeval-reader-pricing.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_PRICING_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_PRICING_FIXTURE'] ?? repoRoot(LME_READER_PRICING_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-reader-pricing-r516';
const TREATMENT_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const REPLICATE_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-reader-pricing] ${message}\n`);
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

function deriveFixture(): void {
  const treatmentText = readText(repoRoot(TREATMENT_REL), 'R500 48k record');
  const replicateText = readText(repoRoot(REPLICATE_REL), 'R512 48k replicate record');
  let fixture: ReaderPricingFixture;
  try {
    fixture = deriveReaderPricingFixture(
      parseJson(treatmentText, 'R500 48k record'),
      parseJson(replicateText, 'R512 48k replicate record'),
      {
        treatmentPath: TREATMENT_REL,
        treatmentSha256: sha256(treatmentText),
        replicatePath: REPLICATE_REL,
        replicateSha256: sha256(replicateText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-reader-pricing] derived ${FIXTURE}: ${fixture.rows.length} rows, replicate prompt matches ${fixture.replicatePromptMatches}\n`,
  );
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(FIXTURE, 'pricing fixture');
  let fixture: ReaderPricingFixture;
  try {
    fixture = validateReaderPricingFixture(parseJson(fixtureText, 'pricing fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = { path: LME_READER_PRICING_FIXTURE_REL, sha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as ReaderPricingRecord;
    if (stored.schema !== LME_READER_PRICING_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_READER_PRICING_SCHEMA} record`);
    }
    try {
      checkReaderPricingRecord(stored, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of readerPricingLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: ReaderPricingRecord;
  try {
    record = buildReaderPricingRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of readerPricingLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-reader-pricing] wrote ${recordPath}\n`);
  }
}

main();

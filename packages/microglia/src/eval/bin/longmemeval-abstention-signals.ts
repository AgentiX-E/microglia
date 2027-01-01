/**
 * R507 readback: the claimed 48k record, the R502 ledger and the released fixture in, one zero-call
 * read-side abstention-signal ledger out.
 *
 *   pnpm eval:longmemeval-abstention-signals -- --derive --full-fixture /path/to/longmemeval-full.json
 *   pnpm eval:longmemeval-abstention-signals -- --write
 *   pnpm eval:longmemeval-abstention-signals -- --check --record poc-longmemeval-abstention-signals-r507
 *
 * `--derive` computes the five free features per task from the committed 48k record's rendered packs
 * and the released questions and stores only those numbers, never transcript text. `--write` and
 * `--check` rebuild the ledger from the fixture and compare bytes. Zero calls, CNY 0.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_ABSTENTION_FIXTURE_REL,
  LME_ABSTENTION_SCHEMA,
  abstentionSignalLines,
  buildAbstentionSignalRecord,
  checkAbstentionSignals,
  deriveAbstentionSignals,
  replayAbstentionSignals,
  type AbstentionSignalRecord,
  type AbstentionSignalsFixture,
} from '../longmemeval-abstention-signals.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_ABSTENTION_FIXTURE'] ?? repoRoot(LME_ABSTENTION_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-abstention-signals-r507';
const CLAIMED_RECORD = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';
const RESIDUAL_LEDGER = 'eval/fixtures/longmemeval-residual-ledger.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-abstention-signals] ${message}\n`);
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

function derive(argv: readonly string[]): void {
  const fullPath = flagOf(argv, '--full-fixture') || process.env['POC_LME_FULL_FIXTURE'] || '';
  if (fullPath === '') fail('--derive needs --full-fixture (or POC_LME_FULL_FIXTURE)');
  const recordText = readText(repoRoot(CLAIMED_RECORD), 'claimed arm record');
  const ledgerText = readText(repoRoot(RESIDUAL_LEDGER), 'residual ledger fixture');
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  let fixture: AbstentionSignalsFixture;
  try {
    fixture = deriveAbstentionSignals(
      parseJson(recordText, 'claimed arm record'),
      parseJson(ledgerText, 'residual ledger fixture'),
      parseJson(fullText, 'full fixture'),
      {
        record: CLAIMED_RECORD,
        recordSha256: sha256(recordText),
        ledger: RESIDUAL_LEDGER,
        ledgerSha256: sha256(ledgerText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-abstention-signals] derived ${FIXTURE} with ${String(fixture.tasks)} rows\n`,
  );
}

function readFixture(): AbstentionSignalsFixture {
  const text = readText(FIXTURE, 'abstention signals fixture');
  try {
    return checkAbstentionSignals(parseJson(text, 'abstention signals fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    derive(argv);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixture = readFixture();
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as AbstentionSignalRecord;
    if (stored.schema !== LME_ABSTENTION_SCHEMA) fail(`'${recordPath}' is not a ${LME_ABSTENTION_SCHEMA} record`);
    let rebuilt: AbstentionSignalRecord;
    try {
      rebuilt = replayAbstentionSignals(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) fail(`record ${name} drifted from its replay`);
    for (const line of abstentionSignalLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: AbstentionSignalRecord;
  try {
    record = buildAbstentionSignalRecord(fixture, fixture.source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of abstentionSignalLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-abstention-signals] wrote ${recordPath}\n`);
  }
}

main();

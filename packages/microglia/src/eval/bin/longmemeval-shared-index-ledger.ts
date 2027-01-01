/**
 * R519 readback command: the released LongMemEval-S fixture, the R506 extraction record and the
 * R502 residual ledger in, one zero-call shared-index ledger out.
 *
 *   pnpm eval:longmemeval-shared-index-ledger -- --derive --full <longmemeval-full.json>
 *   pnpm eval:longmemeval-shared-index-ledger -- --write
 *   pnpm eval:longmemeval-shared-index-ledger -- --check --record poc-longmemeval-shared-index-ledger-r519
 *
 * `--derive` censuses every session statement of the 500 haystacks through the lane's own chunker
 * and joins the 1,006 R506 extraction calls to those statements by extractor-prompt sha256. `--write`
 * and `--check` rebuild the record from the committed fixture and compare bytes; they never read the
 * 256 MB released fixture, so CI replays the ledger without it. Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { longMemEvalTasks } from '../memory-lane-adapters.js';
import { laneChunks } from '../memory-lane-cortex-arm.js';
import {
  LME_SHARED_FIXTURE_REL,
  LME_SHARED_SCHEMA,
  buildSharedIndexRecord,
  checkSharedIndexRecord,
  deriveSharedIndexFixture,
  sharedIndexLines,
  validateSharedIndexFixture,
  type SharedIndexFixture,
  type SharedIndexRecord,
  type SharedTaskEntry,
} from '../longmemeval-shared-index-ledger.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_SHARED_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_SHARED_FIXTURE'] ?? repoRoot(LME_SHARED_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-shared-index-ledger-r519';
const RECORD_REL = 'eval/results/poc-longmemeval-extract-pilot-r506.json';
const LEDGER_REL = 'eval/fixtures/longmemeval-residual-ledger.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-shared-index-ledger] ${message}\n`);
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

function deriveFixture(argv: readonly string[]): void {
  const full = flagOf(argv, '--full') || process.env['POC_LONGMEMEVAL_FULL'] || '';
  if (full === '') fail('--derive needs the released fixture: pass --full <path> or set POC_LONGMEMEVAL_FULL');
  const fullText = readText(full, 'released LongMemEval-S fixture');
  const tasks = longMemEvalTasks(parseJson(fullText, 'released LongMemEval-S fixture'));
  const entries: SharedTaskEntry[] = tasks.map((task) => ({
    id: task.id,
    statements: laneChunks(task, 'session', true).map((chunk) => chunk.statement),
  }));
  const recordText = readText(
    process.env['POC_SHARED_RECORD'] ?? repoRoot(RECORD_REL),
    'R506 extraction record',
  );
  const ledgerText = readText(
    process.env['POC_SHARED_LEDGER'] ?? repoRoot(LEDGER_REL),
    'R502 residual ledger',
  );
  let fixture: SharedIndexFixture;
  try {
    fixture = deriveSharedIndexFixture(
      entries,
      parseJson(recordText, 'R506 extraction record'),
      parseJson(ledgerText, 'R502 residual ledger'),
      {
        recordPath: RECORD_REL,
        recordSha256: sha256(recordText),
        ledgerPath: LEDGER_REL,
        ledgerSha256: sha256(ledgerText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-shared-index-ledger] derived ${FIXTURE}: ${String(fixture.rows.length)} rows, ` +
      `${String(fixture.calls.length)} calls, ${String(fixture.coverage.length)} coverage rows, ` +
      `release sha256 ${fixture.dataset.releaseSha256.slice(0, 8)}\n`,
  );
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    deriveFixture(argv);
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixtureText = readText(FIXTURE, 'ledger fixture');
  let fixture: SharedIndexFixture;
  try {
    fixture = validateSharedIndexFixture(parseJson(fixtureText, 'ledger fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const source = { path: LME_SHARED_FIXTURE_REL, sha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as SharedIndexRecord;
    if (stored.schema !== LME_SHARED_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_SHARED_SCHEMA} record`);
    }
    try {
      checkSharedIndexRecord(stored, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of sharedIndexLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: SharedIndexRecord;
  try {
    record = buildSharedIndexRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of sharedIndexLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-shared-index-ledger] wrote ${recordPath}\n`);
  }
}

main();

/**
 * R502 readback command: the two committed R500 records and the R493 locus fixture in, one
 * recomputable zero-call residual ledger record out.
 *
 *   pnpm eval:longmemeval-residual-ledger -- --derive
 *   pnpm eval:longmemeval-residual-ledger -- --write
 *   pnpm eval:longmemeval-residual-ledger -- --check --record poc-longmemeval-residual-ledger-r502
 *
 * `--derive` re-derives every task class from the committed rendered packs of both R500 records and
 * writes, per task, only the class, correctness, pack characters, judge verdict and deterministic
 * flag plus the task type and reason; no transcript text and no answer is stored. `--write` and
 * `--check` rebuild the record from that fixture and compare bytes. Zero model calls, zero embedder
 * calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA,
  LME_RESIDUAL_LEDGER_SCHEMA,
  buildResidualLedgerRecord,
  checkResidualLedgerRecord,
  deriveResidualLedgerFixture,
  residualLedgerLines,
  validateResidualLedgerFixture,
  type ResidualLedgerFixture,
  type ResidualLedgerRecord,
} from '../longmemeval-residual-ledger.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_RESIDUAL_LEDGER_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_RESIDUAL_LEDGER_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-residual-ledger.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-residual-ledger.json';
const RECORD_NAME = 'poc-longmemeval-residual-ledger-r502';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const BASELINE_REL = 'eval/results/poc-memory-lane-full-lme-window-budget32k-r500.json';
const TREATMENT_REL = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-residual-ledger] ${message}\n`);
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

function deriveFixture(): void {
  const locusText = readText(join(repoRoot('.'), LOCUS_REL), 'locus fixture');
  const baselineText = readText(join(repoRoot('.'), BASELINE_REL), 'baseline record');
  const treatmentText = readText(join(repoRoot('.'), TREATMENT_REL), 'treatment record');
  const locus = parseJson(locusText, 'locus fixture') as { dataset?: { releaseSha256?: unknown } };
  const releaseSha256 = locus.dataset?.releaseSha256;
  if (typeof releaseSha256 !== 'string') fail('locus fixture carries no release sha256');
  let fixture: ResidualLedgerFixture;
  try {
    fixture = deriveResidualLedgerFixture(
      parseJson(baselineText, 'baseline record'),
      parseJson(treatmentText, 'treatment record'),
      locus,
      {
        releaseSha256,
        locusPath: LOCUS_REL,
        locusSha256: sha256(locusText),
        baselinePath: BASELINE_REL,
        baselineSha256: sha256(baselineText),
        treatmentPath: TREATMENT_REL,
        treatmentSha256: sha256(treatmentText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-residual-ledger] derived ${FIXTURE} from ${fixture.dataset.tasks} tasks\n`);
}

function readFixture(): { fixture: ResidualLedgerFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'residual-ledger fixture');
  let fixture: ResidualLedgerFixture;
  try {
    fixture = validateResidualLedgerFixture(parseJson(text, 'residual-ledger fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  if (fixture.schema !== LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA) {
    fail(`fixture is not a ${LME_RESIDUAL_LEDGER_FIXTURE_SCHEMA} fixture`);
  }
  return { fixture, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    deriveFixture();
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
    const record = stored as ResidualLedgerRecord;
    if (record.schema !== LME_RESIDUAL_LEDGER_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_RESIDUAL_LEDGER_SCHEMA} record`);
    }
    try {
      checkResidualLedgerRecord(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-residual-ledger] ${name}: the ledger recomputes to itself\n`);
    return;
  }
  let record: ResidualLedgerRecord;
  try {
    record = buildResidualLedgerRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of residualLedgerLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-residual-ledger] wrote ${recordFile}\n`);
  }
}

void main();

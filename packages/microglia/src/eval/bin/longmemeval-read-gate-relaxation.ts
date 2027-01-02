/**
 * R522 command: the zero-call read-gate relaxation over the 22 paid probe tasks.
 *
 *   pnpm eval:longmemeval-read-gate-relaxation -- --derive
 *   pnpm eval:longmemeval-read-gate-relaxation -- --write --record poc-longmemeval-read-gate-relaxation-r522
 *   pnpm eval:longmemeval-read-gate-relaxation -- --check --record poc-longmemeval-read-gate-relaxation-r522
 *
 * `--derive` reads the committed R520 probe fixture and paid probe record plus the committed R521
 * read-loss fixture, rebuilds P0 through the shipped pipeline, simulates the three relaxed policies
 * over the same notes and writes the 22-row fixture with their sha256 digests. `--write` rebuilds
 * the record from that fixture; `--check` refuses a byte of drift. No model or embedder call is
 * made, and no API key is read.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_READ_GATE_FIXTURE_REL,
  buildReadGateRecord,
  checkReadGateRecord,
  deriveReadGateFixture,
  readGateLines,
  validateReadGateFixture,
} from '../longmemeval-read-gate-relaxation.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_READ_GATE_FIXTURE'] ?? repoRoot(LME_READ_GATE_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-read-gate-relaxation-r522';
const PROBE_FIXTURE = 'eval/fixtures/longmemeval-selective-probe-r520.json';
const PROBE_RECORD = 'eval/results/poc-longmemeval-selective-probe-r520.json';
const READ_LOSS_FIXTURE = 'eval/fixtures/longmemeval-read-loss-anatomy-r521.json';
const RELEASE_SHA256 = 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-read-gate-relaxation] ${message}\n`);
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

async function derive(): Promise<void> {
  const probeFixtureText = readText(repoRoot(PROBE_FIXTURE), 'R520 probe fixture');
  const probeRecordText = readText(repoRoot(PROBE_RECORD), 'R520 probe record');
  const readLossText = readText(repoRoot(READ_LOSS_FIXTURE), 'R521 read-loss fixture');
  let fixture;
  try {
    fixture = await deriveReadGateFixture(
      parseJson(probeFixtureText, 'R520 probe fixture'),
      parseJson(probeRecordText, 'R520 probe record'),
      parseJson(readLossText, 'R521 read-loss fixture'),
      {
        releaseSha256: RELEASE_SHA256,
        probeFixtureSha256: sha256(probeFixtureText),
        probeRecordSha256: sha256(probeRecordText),
      },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-read-gate-relaxation] derived ${FIXTURE} with ${String(fixture.rows.length)} rows\n`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    await derive();
    return;
  }
  const fixture = validateReadGateFixture(
    parseJson(readText(FIXTURE, 'read-gate fixture'), 'read-gate fixture'),
  );
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record');
    try {
      checkReadGateRecord(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of readGateLines(buildReadGateRecord(fixture))) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const record = buildReadGateRecord(fixture);
  for (const line of readGateLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-read-gate-relaxation] wrote ${recordPath}\n`);
  }
}

void main();

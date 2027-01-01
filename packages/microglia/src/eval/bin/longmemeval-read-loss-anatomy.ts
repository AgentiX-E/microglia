/**
 * R521 command: the zero-call funnel from the 22 paid probe's extracted notes to its rendered pack.
 *
 *   pnpm eval:longmemeval-read-loss-anatomy -- --derive
 *   pnpm eval:longmemeval-read-loss-anatomy -- --write --record poc-longmemeval-read-loss-anatomy-r521
 *   pnpm eval:longmemeval-read-loss-anatomy -- --check --record poc-longmemeval-read-loss-anatomy-r521
 *
 * `--derive` reads the committed R520 probe fixture and paid probe record, rebuilds every pack
 * locally through the same pipeline and writes the 22-row fixture with their sha256 digests.
 * `--write` rebuilds the record from that fixture; `--check` refuses a byte of drift. No model or
 * embedder call is made, and no API key is read.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_READ_LOSS_FIXTURE_REL,
  buildReadLossAnatomyRecord,
  checkReadLossAnatomyRecord,
  deriveReadLossFixture,
  readLossAnatomyLines,
  validateReadLossFixture,
} from '../longmemeval-read-loss-anatomy.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_READ_LOSS_FIXTURE'] ?? repoRoot(LME_READ_LOSS_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-read-loss-anatomy-r521';
const PROBE_FIXTURE = 'eval/fixtures/longmemeval-selective-probe-r520.json';
const PROBE_RECORD = 'eval/results/poc-longmemeval-selective-probe-r520.json';
const RELEASE_SHA256 = 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-read-loss-anatomy] ${message}\n`);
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
  let fixture;
  try {
    fixture = await deriveReadLossFixture(
      parseJson(probeFixtureText, 'R520 probe fixture'),
      parseJson(probeRecordText, 'R520 probe record'),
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
    `[longmemeval-read-loss-anatomy] derived ${FIXTURE} with ${String(fixture.rows.length)} rows\n`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    await derive();
    return;
  }
  const fixture = validateReadLossFixture(
    parseJson(readText(FIXTURE, 'read-loss fixture'), 'read-loss fixture'),
  );
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record');
    try {
      checkReadLossAnatomyRecord(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    for (const line of readLossAnatomyLines(buildReadLossAnatomyRecord(fixture))) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const record = buildReadLossAnatomyRecord(fixture);
  for (const line of readLossAnatomyLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-read-loss-anatomy] wrote ${recordPath}\n`);
  }
}

void main();

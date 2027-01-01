/**
 * R513 readback: the R511 replicate fixture plus the R512 second draw of the claimed 48k arm in,
 * one four-pair replicate ledger out.
 *
 *   pnpm eval:longmemeval-48k-replicate -- --derive
 *   pnpm eval:longmemeval-48k-replicate -- --write
 *   pnpm eval:longmemeval-48k-replicate -- --check --record poc-longmemeval-replicate-noise-r513
 *
 * The extended fixture keeps the seven committed records of the R511 fixture, adds the R512 record
 * as the eighth, and adds the `budget48k` replicate pair beside the three R511 pairs; the two
 * claimed ladder rungs are carried over unchanged. `--write` and `--check` rebuild the ledger with
 * the R511 module, so every number is a function of the fixture's prompt hashes and verdicts.
 * Zero calls, CNY 0.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_NOISE_FIXTURE_REL,
  LME_NOISE_SCHEMA,
  buildReplicateNoiseRecord,
  checkNoiseFixture,
  deriveReplicateNoise,
  replayReplicateNoise,
  replicateNoiseLines,
  type NoiseFixture,
  type NoisePairSpec,
  type ReplicateNoiseRecord,
} from '../longmemeval-replicate-noise.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const EXTENDED_REL = 'eval/fixtures/longmemeval-replicate-noise-r513.json';
const EXTENDED = process.env['POC_48K_FIXTURE'] ?? repoRoot(EXTENDED_REL);
const BASE = repoRoot(LME_NOISE_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-replicate-noise-r513';
const SECOND_DRAW = 'eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json';
const ARM_ID = 'window-budget48k-r512';
const PAIR: NoisePairSpec = {
  id: 'budget48k',
  arm: 'cortex-notes-window-stem-time-budget48k',
  a: 'window-budget48k-r500',
  b: ARM_ID,
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-48k-replicate] ${message}\n`);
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
  const baseText = readText(BASE, 'replicate noise fixture');
  let base: NoiseFixture;
  try {
    base = checkNoiseFixture(parseJson(baseText, 'replicate noise fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  const text = readText(repoRoot(SECOND_DRAW), 'second draw record');
  let added: NoiseFixture;
  try {
    added = deriveReplicateNoise(
      [{ id: ARM_ID, record: SECOND_DRAW, sha256: sha256(text), parsed: parseJson(text, 'second draw record') }],
      { pairs: [], ladder: [] },
    );
  } catch (error) {
    fail((error as Error).message);
  }
  const arm = added.source.records[0];
  if (arm === undefined) fail('second draw record produced no arm');
  if (!base.source.records.some((record) => record.id === PAIR.a)) {
    fail(`the base fixture does not carry ${PAIR.a}`);
  }
  const extended: NoiseFixture = {
    schema: base.schema,
    source: { records: [...base.source.records, arm] },
    pairs: [...base.pairs, PAIR],
    ladder: [...base.ladder],
  };
  mkdirSync(dirname(EXTENDED), { recursive: true });
  writeFileSync(EXTENDED, `${JSON.stringify(extended, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-48k-replicate] derived ${EXTENDED} with ${String(extended.source.records.length)} records and ${String(extended.pairs.length)} pairs\n`,
  );
}

function readFixture(): NoiseFixture {
  const text = readText(EXTENDED, 'extended replicate fixture');
  try {
    return checkNoiseFixture(parseJson(text, 'extended replicate fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    derive();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const fixture = readFixture();
  const fixtureText = readText(EXTENDED, 'extended replicate fixture');
  const source = { fixture: EXTENDED_REL, fixtureSha256: sha256(fixtureText) };
  if (argv.includes('--check')) {
    const stored = parseJson(readText(recordPath, 'record'), 'record') as ReplicateNoiseRecord;
    if (stored.schema !== LME_NOISE_SCHEMA) {
      fail(`'${recordPath}' is not a ${LME_NOISE_SCHEMA} record`);
    }
    let rebuilt: ReplicateNoiseRecord;
    try {
      rebuilt = replayReplicateNoise(stored, fixture);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) fail(`record ${name} drifted from its replay`);
    if (stored.source.fixtureSha256 !== source.fixtureSha256) {
      fail('record was derived from a different fixture hash');
    }
    for (const line of replicateNoiseLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  let record: ReplicateNoiseRecord;
  try {
    record = buildReplicateNoiseRecord(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of replicateNoiseLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-48k-replicate] wrote ${recordPath}\n`);
  }
}

main();

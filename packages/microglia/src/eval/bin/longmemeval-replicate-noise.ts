/**
 * R511 readback: seven committed 500-task LongMemEval-S records in, one same-arm replicate-noise
 * ledger out.
 *
 *   pnpm eval:longmemeval-replicate-noise -- --derive
 *   pnpm eval:longmemeval-replicate-noise -- --write
 *   pnpm eval:longmemeval-replicate-noise -- --check --record poc-longmemeval-replicate-noise-r511
 *
 * `--derive` keeps each record's per-task prompt hash and verdict only (never the answer text) and
 * writes the fixture; `--write` and `--check` rebuild the ledger from the fixture and compare bytes.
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
  type NoiseArmInput,
  type NoiseFixture,
  type NoisePairSpec,
  type ReplicateNoiseRecord,
} from '../longmemeval-replicate-noise.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_NOISE_FIXTURE'] ?? repoRoot(LME_NOISE_FIXTURE_REL);
const RECORD_NAME = 'poc-longmemeval-replicate-noise-r511';

/** The committed records that carry the replicate pairs and the two claimed ladder rungs. */
const RECORDS: readonly { readonly id: string; readonly record: string }[] = [
  { id: 'window-r486', record: 'eval/results/poc-memory-lane-full-lme-window-r486.json' },
  { id: 'window-r496', record: 'eval/results/poc-memory-lane-full-lme-window-r496.json' },
  { id: 'window-budget32k-r496', record: 'eval/results/poc-memory-lane-full-lme-window-budget32k-r496.json' },
  { id: 'window-budget32k-r500', record: 'eval/results/poc-memory-lane-full-lme-window-budget32k-r500.json' },
  { id: 'window-budget48k-r500', record: 'eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json' },
  { id: 'window-polarity-r395', record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'window-polarity-r486', record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r486.json' },
];

const PAIRS: readonly NoisePairSpec[] = [
  {
    id: 'budget32k',
    arm: 'cortex-notes-window-stem-time-budget32k',
    a: 'window-budget32k-r496',
    b: 'window-budget32k-r500',
  },
  {
    id: 'polarity',
    arm: 'cortex-notes-window-stem-time-polarity',
    a: 'window-polarity-r395',
    b: 'window-polarity-r486',
  },
  {
    id: 'window',
    arm: 'cortex-notes-window-stem-time',
    a: 'window-r486',
    b: 'window-r496',
  },
];

const LADDER: readonly NoisePairSpec[] = [
  {
    id: 'r496-budget32k',
    arm: 'cortex-notes-window-stem-time -> cortex-notes-window-stem-time-budget32k',
    a: 'window-r496',
    b: 'window-budget32k-r496',
  },
  {
    id: 'r500-budget48k',
    arm: 'cortex-notes-window-stem-time-budget32k -> cortex-notes-window-stem-time-budget48k',
    a: 'window-budget32k-r500',
    b: 'window-budget48k-r500',
  },
];

function fail(message: string): never {
  process.stderr.write(`[longmemeval-replicate-noise] ${message}\n`);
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
  const inputs: NoiseArmInput[] = RECORDS.map((entry) => {
    const text = readText(repoRoot(entry.record), 'arm record');
    return { ...entry, sha256: sha256(text), parsed: parseJson(text, 'arm record') };
  });
  let fixture: NoiseFixture;
  try {
    fixture = deriveReplicateNoise(inputs, { pairs: PAIRS, ladder: LADDER });
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-replicate-noise] derived ${FIXTURE} with ${String(fixture.source.records.length)} records and ${String(fixture.pairs.length)} pairs\n`,
  );
}

function readFixture(): NoiseFixture {
  const text = readText(FIXTURE, 'replicate noise fixture');
  try {
    return checkNoiseFixture(parseJson(text, 'replicate noise fixture'));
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
  const fixtureText = readText(FIXTURE, 'replicate noise fixture');
  const source = {
    fixture: LME_NOISE_FIXTURE_REL,
    fixtureSha256: sha256(fixtureText),
  };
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
    process.stdout.write(`[longmemeval-replicate-noise] wrote ${recordPath}\n`);
  }
}

main();

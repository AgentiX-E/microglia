/**
 * Adversarial sub-leaderboard replay command: one committed fixture in, one recomputable record out.
 * Every number is arithmetic over three committed real artefacts (R323 paid ALFWorld reading,
 * gain-regression, noise-floor) transcribed into the fixture — no model call, no embedding, no dispatch.
 *
 *   pnpm eval:adversarial-subleaderboard-replay -- --record poc-adversarial-subleaderboard-replay-r341 --write
 *   pnpm eval:adversarial-subleaderboard-replay -- --check --record poc-adversarial-subleaderboard-replay-r341
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA,
  buildAdversarialSubleaderboardReplay,
  checkAdversarialSubleaderboardReplay,
  sha256Hex,
  adversarialSubleaderboardReplayLines,
  type AdversarialSubleaderboardInput,
  type AdversarialSubleaderboardRecord,
} from '../adversarial-subleaderboard-replay.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_ADVERSARIAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_ADVERSARIAL_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/adversarial-subleaderboard-replay.json');
const RECORD_NAME = 'poc-adversarial-subleaderboard-replay';

function fail(message: string): never {
  process.stderr.write(`[adversarial-subleaderboard-replay] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): AdversarialSubleaderboardInput {
  let text: string;
  try {
    text = readFileSync(FIXTURE, 'utf8');
  } catch {
    fail(`cannot read fixture ${FIXTURE}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail(`fixture ${FIXTURE} is not JSON`);
  }
  const input = parsed as AdversarialSubleaderboardInput;
  if (input.schema !== ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA) {
    fail(`fixture schema mismatch: expected ${ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/adversarial-subleaderboard-replay.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const input = inputFromFixture();

  if (has('--check')) {
    let text: string;
    try {
      text = readFileSync(join(RESULT_DIR, `${recordName}.json`), 'utf8');
    } catch {
      fail(`cannot read record ${recordName}`);
    }
    let record: AdversarialSubleaderboardRecord;
    try {
      record = JSON.parse(text) as AdversarialSubleaderboardRecord;
    } catch {
      fail(`record ${name} is not JSON`);
    }
    checkAdversarialSubleaderboardReplay(record, input);
    for (const line of adversarialSubleaderboardReplayLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildAdversarialSubleaderboardReplay(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of adversarialSubleaderboardReplayLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));

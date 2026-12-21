/**
 * Speaker-relative merge gate command: one committed fixture in, one recomputable record out.
 * Friends census, LoCoMo pattern counts, primary table with exact McNemar and Wilson intervals,
 * identity answers, noise, filler, audit discounts, cost ledger and a deterministic 12-episode
 * merge replay — no model call, no embedding, no GPU.
 *
 *   pnpm eval:speaker-relative-merge-gate -- --record poc-speaker-relative-merge-gate-r366 --write
 *   pnpm eval:speaker-relative-merge-gate -- --check --record poc-speaker-relative-merge-gate-r366
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SPEAKER_RELATIVE_MERGE_GATE_SCHEMA,
  buildSpeakerRelativeMergeGate,
  checkSpeakerRelativeMergeGate,
  speakerRelativeMergeGateLines,
  srSha256Hex,
  type SrInput,
  type SrRecord,
} from '../speaker-relative-merge-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_SPEAKER_RELATIVE_MERGE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_SPEAKER_RELATIVE_MERGE_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/speaker-relative-merge-gate.json');
const RECORD_NAME = 'poc-speaker-relative-merge-gate-r366';

function fail(message: string): never {
  process.stderr.write(`[speaker-relative-merge-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): SrInput {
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
  const input = parsed as SrInput;
  if (input.schema !== SPEAKER_RELATIVE_MERGE_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${SPEAKER_RELATIVE_MERGE_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/speaker-relative-merge-gate.json',
      sha256: srSha256Hex(Buffer.from(text, 'utf8')),
    },
  };
}

function main(): void {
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
    let record: SrRecord;
    try {
      record = JSON.parse(text) as SrRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkSpeakerRelativeMergeGate(record, input);
    for (const line of speakerRelativeMergeGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildSpeakerRelativeMergeGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of speakerRelativeMergeGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

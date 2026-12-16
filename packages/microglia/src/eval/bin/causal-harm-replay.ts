/**
 * Causal-harm-replay command: one committed fixture in, one recomputable record out.
 * Every number is arithmetic over a REAL paid ALFWorld reading (R323) transcribed into the fixture —
 * no model call, no embedding, no new dispatch. The published numbers live in the fixture as
 * reference only.
 *
 *   pnpm eval:causal-harm-replay -- --record poc-causal-harm-replay-r339 --write
 *   pnpm eval:causal-harm-replay -- --check --record poc-causal-harm-replay-r339
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose causal verdict
 * has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAUSAL_HARM_REPLAY_SCHEMA,
  buildCausalHarmReplay,
  checkCausalHarmReplay,
  sha256Hex,
  causalHarmReplayLines,
  type CausalHarmReplayInput,
  type CausalHarmReplayRecord,
} from '../causal-harm-replay.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_CAUSAL_HARM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE = process.env['POC_CAUSAL_HARM_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/causal-harm-replay.json');
const RECORD_NAME = 'poc-causal-harm-replay';

function fail(message: string): never {
  process.stderr.write(`[causal-harm-replay] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): CausalHarmReplayInput {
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
  const input = parsed as CausalHarmReplayInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/causal-harm-replay.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const input = inputFromFixture();

  if (has('--check')) {
    const name = flag('--record') || RECORD_NAME;
    let text: string;
    try {
      text = readFileSync(join(RESULT_DIR, `${name}.json`), 'utf8');
    } catch {
      fail(`cannot read record ${name}`);
    }
    let record: CausalHarmReplayRecord;
    try {
      record = JSON.parse(text) as CausalHarmReplayRecord;
    } catch {
      fail(`record ${name} is not JSON`);
    }
    checkCausalHarmReplay(record, input);
    for (const line of causalHarmReplayLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  if (has('--write')) {
    const name = flag('--record') || RECORD_NAME;
    const record = buildCausalHarmReplay(input);
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${name}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    for (const line of causalHarmReplayLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write(`wrote ${name}.json\n`);
    return;
  }

  const record = buildCausalHarmReplay(input);
  for (const line of causalHarmReplayLines(record)) process.stdout.write(`${line}\n`);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));

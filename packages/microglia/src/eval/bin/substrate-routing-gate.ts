/**
 * Substrate-routing gate command: one committed fixture in, one recomputable record out.
 * Pure routing arithmetic and a deterministic budget replay over synthetic scenarios —
 * no model call, no embedding, no dispatch.
 *
 *   pnpm eval:substrate-routing-gate -- --record poc-substrate-routing-gate-r352 --write
 *   pnpm eval:substrate-routing-gate -- --check --record poc-substrate-routing-gate-r352
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SUBSTRATE_ROUTING_GATE_SCHEMA,
  buildSubstrateRoutingGate,
  checkSubstrateRoutingGate,
  substrateRoutingGateLines,
  sha256Hex,
  type SubstrateRoutingInput,
  type SubstrateRoutingRecord,
} from '../substrate-routing-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_SUBSTRATE_ROUTING_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_SUBSTRATE_ROUTING_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/substrate-routing-gate.json');
const RECORD_NAME = 'poc-substrate-routing-gate';

function fail(message: string): never {
  process.stderr.write(`[substrate-routing-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): SubstrateRoutingInput {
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
  const input = parsed as SubstrateRoutingInput;
  if (input.schema !== SUBSTRATE_ROUTING_GATE_SCHEMA) {
    fail(
      `fixture schema mismatch: expected ${SUBSTRATE_ROUTING_GATE_SCHEMA}, got ${String(input.schema)}`,
    );
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/substrate-routing-gate.json',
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
    let record: SubstrateRoutingRecord;
    try {
      record = JSON.parse(text) as SubstrateRoutingRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkSubstrateRoutingGate(record, input);
    for (const line of substrateRoutingGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildSubstrateRoutingGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(
      join(RESULT_DIR, `${recordName}.json`),
      `${JSON.stringify(record, null, 2)}\n`,
      'utf8',
    );
  }
  for (const line of substrateRoutingGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

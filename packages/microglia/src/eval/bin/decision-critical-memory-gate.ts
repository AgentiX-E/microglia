/**
 * Decision-critical memory gate command: one committed fixture in, one recomputable record out.
 * Pure arithmetic over the DC-Bench decision-criticality and paired-accuracy protocol — no model
 * call, no embedding, no dispatch.
 *
 *   pnpm eval:decision-critical-memory-gate -- --record poc-decision-critical-memory-gate-r345 --write
 *   pnpm eval:decision-critical-memory-gate -- --check --record poc-decision-critical-memory-gate-r345
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DECISION_CRITICAL_MEMORY_GATE_SCHEMA,
  buildDecisionCriticalMemoryGate,
  checkDecisionCriticalMemoryGate,
  sha256Hex,
  decisionCriticalMemoryGateLines,
  type DecisionCriticalMemoryInput,
  type DecisionCriticalMemoryRecord,
} from '../decision-critical-memory-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_DECISION_CRITICAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_DECISION_CRITICAL_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/decision-critical-memory-gate.json');
const RECORD_NAME = 'poc-decision-critical-memory-gate';

function fail(message: string): never {
  process.stderr.write(`[decision-critical-memory-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): DecisionCriticalMemoryInput {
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
  const input = parsed as DecisionCriticalMemoryInput;
  if (input.schema !== DECISION_CRITICAL_MEMORY_GATE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${DECISION_CRITICAL_MEMORY_GATE_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/decision-critical-memory-gate.json',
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
    let record: DecisionCriticalMemoryRecord;
    try {
      record = JSON.parse(text) as DecisionCriticalMemoryRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkDecisionCriticalMemoryGate(record, input);
    for (const line of decisionCriticalMemoryGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildDecisionCriticalMemoryGate(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of decisionCriticalMemoryGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

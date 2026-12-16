/**
 * Proactive-interference-gate command: one committed fixture in, one recomputable record out.
 * Every number is arithmetic over the fixture's per-key update depths, reliability measurements,
 * operation counts and forget claims — no model call, no embedding, no benchmark run. The published
 * PI-LLM / MINTEval / SleepGate numbers live in the fixture as reference only.
 *
 *   pnpm eval:proactive-interference-gate -- --record poc-proactive-interference-gate-r337 --write
 *   pnpm eval:proactive-interference-gate -- --check --record poc-proactive-interference-gate-r337
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose decay fit,
 * error-stage shift, insertion-bias, forget-rescue, compaction or contrast verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  PROACTIVE_INTERFERENCE_GATE_SCHEMA,
  buildProactiveInterferenceGate,
  checkProactiveInterferenceGate,
  sha256Hex,
  proactiveInterferenceGateLines,
  type ProactiveInterferenceGateInput,
  type ProactiveInterferenceGateRecord,
} from '../proactive-interference-gate.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_PROACTIVE_INTERFERENCE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_PROACTIVE_INTERFERENCE_FIXTURE'] ?? repoRoot('eval/fixtures/proactive-interference-gate.json');
const RECORD_NAME = 'poc-proactive-interference-gate';

function fail(message: string): never {
  process.stderr.write(`[proactive-interference-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): ProactiveInterferenceGateInput {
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
  const input = parsed as ProactiveInterferenceGateInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/proactive-interference-gate.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as ProactiveInterferenceGateRecord;
    if (record['schema'] !== PROACTIVE_INTERFERENCE_GATE_SCHEMA) {
      fail(`'${recordFile}' is not a ${PROACTIVE_INTERFERENCE_GATE_SCHEMA} record`);
    }
    try {
      checkProactiveInterferenceGate(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[proactive-interference-gate] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: ProactiveInterferenceGateRecord;
  try {
    record = buildProactiveInterferenceGate(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of proactiveInterferenceGateLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[proactive-interference-gate] wrote ${recordFile}\n`);
  }
}

await main();

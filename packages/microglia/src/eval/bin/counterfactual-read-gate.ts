/**
 * Counterfactual-read-gate command: one committed fixture in, one recomputable record out.
 * Every number is arithmetic over the fixture's per-candidate contrasts — no model call, no
 * embedding, no benchmark run. The published ConMem / MeClear numbers live in the fixture as
 * reference only.
 *
 *   pnpm eval:counterfactual-read-gate -- --record poc-counterfactual-read-gate-r479 --write
 *   pnpm eval:counterfactual-read-gate -- --check --record poc-counterfactual-read-gate-r479
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose arms,
 * harm/help totals or gate verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  COUNTERFACTUAL_READ_GATE_SCHEMA,
  buildCounterfactualReadGate,
  checkCounterfactualReadGate,
  counterfactualReadGateLines,
  sha256Hex,
  type CounterfactualReadGateInput,
  type CounterfactualReadGateRecord,
} from '../counterfactual-read-gate.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_COUNTERFACTUAL_READ_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_COUNTERFACTUAL_READ_FIXTURE'] ?? repoRoot('eval/fixtures/counterfactual-read-gate.json');
const RECORD_NAME = 'poc-counterfactual-read-gate';

function fail(message: string): never {
  process.stderr.write(`[counterfactual-read-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): CounterfactualReadGateInput {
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
  const input = parsed as CounterfactualReadGateInput;
  return {
    ...input,
    source: {
      path: 'eval/fixtures/counterfactual-read-gate.json',
      sha256: sha256Hex(Buffer.from(text, 'utf8')),
    },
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
    const record = stored as CounterfactualReadGateRecord;
    if (record['schema'] !== COUNTERFACTUAL_READ_GATE_SCHEMA) {
      fail(`'${recordFile}' is not a ${COUNTERFACTUAL_READ_GATE_SCHEMA} record`);
    }
    try {
      checkCounterfactualReadGate(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[counterfactual-read-gate] ${name}: the gate recomputes to itself\n`);
    return;
  }

  let record: CounterfactualReadGateRecord;
  try {
    record = buildCounterfactualReadGate(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of counterfactualReadGateLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[counterfactual-read-gate] wrote ${recordFile}\n`);
  }
}

await main();

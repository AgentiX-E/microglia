/**
 * Causal-memory-selection command: one committed fixture in, one recomputable record out.
 * Every number is counterfactual arithmetic over the fixture's intervention scores — no model call,
 * no embedding, no benchmark run. The published CAUSAL-LOCOMO numbers live in the fixture as
 * reference only.
 *
 *   pnpm eval:causal-memory-selection -- --record poc-causal-memory-selection-r338 --write
 *   pnpm eval:causal-memory-selection -- --check --record poc-causal-memory-selection-r338
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose selection,
 * harm-suppression or causal-advantage verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAUSAL_MEMORY_SELECTION_SCHEMA,
  buildCausalMemorySelection,
  checkCausalMemorySelection,
  sha256Hex,
  causalMemorySelectionLines,
  type CausalMemorySelectionInput,
  type CausalMemorySelectionRecord,
} from '../causal-memory-selection.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_CAUSAL_MEMORY_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE = process.env['POC_CAUSAL_MEMORY_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/causal-memory-selection.json');
const RECORD_NAME = 'poc-causal-memory-selection';

function fail(message: string): never {
  process.stderr.write(`[causal-memory-selection] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): CausalMemorySelectionInput {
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
  const input = parsed as CausalMemorySelectionInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/causal-memory-selection.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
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
    const record = stored as CausalMemorySelectionRecord;
    if (record['schema'] !== CAUSAL_MEMORY_SELECTION_SCHEMA) {
      fail(`'${recordFile}' is not a ${CAUSAL_MEMORY_SELECTION_SCHEMA} record`);
    }
    try {
      checkCausalMemorySelection(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[causal-memory-selection] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: CausalMemorySelectionRecord;
  try {
    record = buildCausalMemorySelection(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of causalMemorySelectionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[causal-memory-selection] wrote ${recordFile}\n`);
  }
}

await main();

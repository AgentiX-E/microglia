/**
 * Predictive-surprisal-gate command: one committed fixture in, one recomputable record out. Every
 * number is arithmetic over the fixture's retrieval scores, surprisal components and belief weights
 * — no model call, no embedding, no benchmark run. The published PreCoMem numbers live in the
 * fixture as reference only.
 *
 *   pnpm eval:predictive-surprisal-gate -- --record poc-predictive-surprisal-gate-r336 --write
 *   pnpm eval:predictive-surprisal-gate -- --check --record poc-predictive-surprisal-gate-r336
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose reliability,
 * regime, downgrade, promotion, correction or maintenance verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  PREDICTIVE_SURPRISAL_GATE_SCHEMA,
  buildPredictiveSurprisalGate,
  checkPredictiveSurprisalGate,
  sha256Hex,
  predictiveSurprisalGateLines,
  type PredictiveSurprisalGateInput,
  type PredictiveSurprisalGateRecord,
} from '../predictive-surprisal-gate.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_PREDICTIVE_SURPRISAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_PREDICTIVE_SURPRISAL_FIXTURE'] ?? repoRoot('eval/fixtures/predictive-surprisal-gate.json');
const RECORD_NAME = 'poc-predictive-surprisal-gate';

function fail(message: string): never {
  process.stderr.write(`[predictive-surprisal-gate] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): PredictiveSurprisalGateInput {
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
  const input = parsed as PredictiveSurprisalGateInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/predictive-surprisal-gate.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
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
    const record = stored as PredictiveSurprisalGateRecord;
    if (record['schema'] !== PREDICTIVE_SURPRISAL_GATE_SCHEMA) {
      fail(`'${recordFile}' is not a ${PREDICTIVE_SURPRISAL_GATE_SCHEMA} record`);
    }
    try {
      checkPredictiveSurprisalGate(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[predictive-surprisal-gate] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: PredictiveSurprisalGateRecord;
  try {
    record = buildPredictiveSurprisalGate(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of predictiveSurprisalGateLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[predictive-surprisal-gate] wrote ${recordFile}\n`);
  }
}

await main();

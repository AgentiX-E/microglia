/**
 * EvaluatorOpt P4 offline readout: one committed fixture in, one recomputable record out.
 *
 *   pnpm eval:evaluator-readout -- --record poc-evaluator-readout-r358 --write
 *   pnpm eval:evaluator-readout -- --check --record poc-evaluator-readout-r358
 *
 * Replays the fixture through the real evolution loop with a scripted, zero-call proposer and
 * emits the paired seed-vs-evolved report. `--check` refuses a stored record that drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVALUATOR_READOUT_SCHEMA,
  buildEvaluatorReadout,
  checkEvaluatorReadout,
  readoutLines,
  type EvaluatorReadoutInput,
  type EvaluatorReadoutRecord,
} from '../evaluator-readout.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_EVALUATOR_READOUT_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_EVALUATOR_READOUT_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/evaluator-readout.json');
const RECORD_NAME = 'poc-evaluator-readout-r358';

function fail(message: string): never {
  process.stderr.write(`[evaluator-readout] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): EvaluatorReadoutInput {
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
  const raw = parsed as Record<string, unknown>;
  if (raw['schema'] !== EVALUATOR_READOUT_SCHEMA) {
    fail(`fixture schema mismatch: expected ${EVALUATOR_READOUT_SCHEMA}, got ${String(raw['schema'])}`);
  }
  return {
    ...(parsed as Omit<EvaluatorReadoutInput, 'source'>),
    source: {
      path: 'eval/fixtures/evaluator-readout.json',
      sha256: createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'),
    },
  } as EvaluatorReadoutInput;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? (argv[index + 1] as string) : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const input = inputFromFixture();
  const recordPath = join(RESULT_DIR, `${recordName}.json`);

  if (has('--check')) {
    let text: string;
    try {
      text = readFileSync(recordPath, 'utf8');
    } catch {
      fail(`cannot read record ${recordName}`);
    }
    let stored: unknown;
    try {
      stored = JSON.parse(text);
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    let record: EvaluatorReadoutRecord;
    try {
      record = await checkEvaluatorReadout(stored, input);
    } catch (error) {
      fail(String(error));
    }
    for (const line of readoutLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = await buildEvaluatorReadout(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readoutLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

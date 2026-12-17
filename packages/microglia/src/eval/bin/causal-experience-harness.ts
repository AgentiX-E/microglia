/**
 * Causal-experience-harness command: one committed fixture (the original measurement views of
 * R336/R337/R338) in, one recomputable record out. The harness imports the three gates' exact pure
 * arithmetic, recomputes each verdict from the original measurements, and composes one executable
 * decision through the product's own experienceGate. No model call, no embedding, no benchmark run.
 *
 *   pnpm eval:causal-experience-harness -- --record poc-causal-experience-harness-r340 --write
 *   pnpm eval:causal-experience-harness -- --check --record poc-causal-experience-harness-r340
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose gate verdicts,
 * composed decision or replication verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAUSAL_EXPERIENCE_HARNESS_SCHEMA,
  CAUSAL_EXPERIENCE_HARNESS_METRIC,
  buildCausalExperienceHarness,
  checkCausalExperienceHarness,
  causalExperienceHarnessLines,
  type CausalExperienceHarnessInput,
  type CausalExperienceHarnessRecord,
} from '../causal-experience-harness.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_CAUSAL_HARNESS_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE = process.env['POC_CAUSAL_HARNESS_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/causal-experience-harness.json');
const RECORD_NAME = 'poc-causal-experience-harness';

function fail(message: string): never {
  process.stderr.write(`[causal-experience-harness] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): CausalExperienceHarnessInput {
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
  return {
    schema: CAUSAL_EXPERIENCE_HARNESS_SCHEMA,
    metric: CAUSAL_EXPERIENCE_HARNESS_METRIC,
    ...(parsed as Omit<CausalExperienceHarnessInput, 'schema'>),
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
    const record = stored as CausalExperienceHarnessRecord;
    if (record['schema'] !== CAUSAL_EXPERIENCE_HARNESS_SCHEMA) {
      fail(`'${recordFile}' is not a ${CAUSAL_EXPERIENCE_HARNESS_SCHEMA} record`);
    }
    try {
      checkCausalExperienceHarness(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[causal-experience-harness] ${name}: the recomputation recomputes to itself\n`);
    return;
  }

  let record: CausalExperienceHarnessRecord;
  try {
    record = buildCausalExperienceHarness(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of causalExperienceHarnessLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[causal-experience-harness] wrote ${recordFile}\n`);
  }
}

await main();

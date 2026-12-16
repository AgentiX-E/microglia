/**
 * Judge-cost-cascade command: one committed fixture in, one recomputable record out. Every number is
 * arithmetic over the fixture's per-check call and token counters — no model call, no embedding, no
 * benchmark run. The published 72/0.4/61-71/30 figures live in the fixture as reference only.
 *
 *   pnpm eval:judge-cost-cascade -- --record poc-judge-cost-cascade-r335 --write
 *   pnpm eval:judge-cost-cascade -- --check --record poc-judge-cost-cascade-r335
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose prefilter-share,
 * verdict-delta, input/output-saving or call-reduction verdict has drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  JUDGE_COST_CASCADE_SCHEMA,
  buildJudgeCostCascade,
  checkJudgeCostCascade,
  sha256Hex,
  judgeCostCascadeLines,
  type JudgeCostCascadeInput,
  type JudgeCostCascadeRecord,
} from '../judge-cost-cascade.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_JUDGE_CASCADE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_JUDGE_CASCADE_FIXTURE'] ?? repoRoot('eval/fixtures/judge-cost-cascade.json');
const RECORD_NAME = 'poc-judge-cost-cascade';

function fail(message: string): never {
  process.stderr.write(`[judge-cost-cascade] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): JudgeCostCascadeInput {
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
  const input = parsed as JudgeCostCascadeInput;
  return {
    ...input,
    source: { path: 'eval/fixtures/judge-cost-cascade.json', sha256: sha256Hex(Buffer.from(text, 'utf8')) },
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
    const record = stored as JudgeCostCascadeRecord;
    if (record['schema'] !== JUDGE_COST_CASCADE_SCHEMA) {
      fail(`'${recordFile}' is not a ${JUDGE_COST_CASCADE_SCHEMA} record`);
    }
    try {
      checkJudgeCostCascade(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[judge-cost-cascade] ${name}: the replication recomputes to itself\n`);
    return;
  }

  let record: JudgeCostCascadeRecord;
  try {
    record = buildJudgeCostCascade(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of judgeCostCascadeLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[judge-cost-cascade] wrote ${recordFile}\n`);
  }
}

await main();

/**
 * Judge variance decomposition command: one committed fixture in, one recomputable record out.
 * Pure arithmetic over the minimum-viable-validation protocol and the real R323/R314 signal margin —
 * no model call, no embedding, no dispatch.
 *
 *   pnpm eval:judge-variance-decomposition -- --record poc-judge-variance-decomposition-r343 --write
 *   pnpm eval:judge-variance-decomposition -- --check --record poc-judge-variance-decomposition-r343
 *
 * `--check` rebuilds the record from the fixture's own bytes and refuses one whose verdict drifted.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  JUDGE_VARIANCE_DECOMPOSITION_SCHEMA,
  buildJudgeVarianceDecomposition,
  checkJudgeVarianceDecomposition,
  sha256Hex,
  judgeVarianceDecompositionLines,
  type JudgeVarianceInput,
  type JudgeVarianceRecord,
} from '../judge-variance-decomposition.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_JUDGE_VARIANCE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(HERE, '../../../../../eval/results');
const FIXTURE =
  process.env['POC_JUDGE_VARIANCE_FIXTURE'] ?? join(HERE, '../../../../../eval/fixtures/judge-variance-decomposition.json');
const RECORD_NAME = 'poc-judge-variance-decomposition';

function fail(message: string): never {
  process.stderr.write(`[judge-variance-decomposition] ${message}\n`);
  process.exit(1);
}

function inputFromFixture(): JudgeVarianceInput {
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
  const input = parsed as JudgeVarianceInput;
  if (input.schema !== JUDGE_VARIANCE_DECOMPOSITION_SCHEMA) {
    fail(`fixture schema mismatch: expected ${JUDGE_VARIANCE_DECOMPOSITION_SCHEMA}, got ${String(input.schema)}`);
  }
  return {
    ...input,
    source: {
      path: 'eval/fixtures/judge-variance-decomposition.json',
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
    let record: JudgeVarianceRecord;
    try {
      record = JSON.parse(text) as JudgeVarianceRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    checkJudgeVarianceDecomposition(record, input);
    for (const line of judgeVarianceDecompositionLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  const record = buildJudgeVarianceDecomposition(input);
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of judgeVarianceDecompositionLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main().catch((error: unknown) => fail(String(error)));

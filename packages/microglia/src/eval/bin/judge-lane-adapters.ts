/**
 * Judge lane adapter command: two real public samples in, one recomputable contract readback out.
 *
 *   pnpm eval:judge-lane-adapters -- --record poc-judge-lane-adapters-r374 --write
 *   pnpm eval:judge-lane-adapters -- --check --record poc-judge-lane-adapters-r374
 *
 * Counts, ordering, prompt placement, verdict parsing, both orientation paths and the official
 * pair-label comparison are recomputed from the committed fixture bytes; no model call, no
 * embedding, no network. `--check` refuses a record that drifted from its fixtures.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  JUDGE_LANE_SCHEMA,
  buildJudgeLaneReadback,
  judgeLaneReadbackLines,
  type JudgeLaneReadback,
} from '../judge-lane-adapters.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LANE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const JUDGEBENCH_FIXTURE =
  process.env['POC_JUDGEBENCH_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/judgebench-sample.json');
const RMBENCH_FIXTURE =
  process.env['POC_RMBENCH_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/rm-bench-sample.json');
const RECORD_NAME = 'poc-judge-lane-adapters-r374';

function fail(message: string): never {
  process.stderr.write(`[judge-lane-adapters] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const judgeBenchText = readText(JUDGEBENCH_FIXTURE, 'judgebench fixture');
  const rmBenchText = readText(RMBENCH_FIXTURE, 'rm-bench fixture');
  const record = buildJudgeLaneReadback(judgeBenchText, rmBenchText);

  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    let stored: JudgeLaneReadback;
    try {
      stored = JSON.parse(text) as JudgeLaneReadback;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    if (stored.schema !== JUDGE_LANE_SCHEMA) {
      fail(`record schema mismatch: expected ${JUDGE_LANE_SCHEMA}, got ${String(stored.schema)}`);
    }
    if (JSON.stringify(stored) !== JSON.stringify(record)) {
      fail(`record ${recordName} drifted from its fixture recompute`);
    }
    for (const line of judgeLaneReadbackLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of judgeLaneReadbackLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

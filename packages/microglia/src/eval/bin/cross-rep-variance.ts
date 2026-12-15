/**
 * The cross-replication variance command: seven archived tau2-bench replicates in, one recomputable
 * Gain/Regression spread out, with every malformed or disagreeing source refused before a byte is
 * written.
 *
 *   pnpm eval:cross-rep-variance -- --record poc-cross-rep-variance-r327 --write
 *   pnpm eval:cross-rep-variance -- --check --record poc-cross-rep-variance-r327
 *
 * The 14 arm files are archived runs, not model calls. `--check` rebuilds the projection from the
 * archived per-task outcomes and refuses a record whose per-rep flips, intervals, group gap or sign
 * flips have drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CROSS_REP_VARIANCE_SCHEMA,
  buildCrossRepVariance,
  checkCrossRepVariance,
  crossRepVarianceLines,
  type CrossRepVarianceInput,
  type CrossRepVarianceRecord,
  type RepInput,
  type RepSource,
} from '../cross-rep-variance.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_CROSS_REP_VARIANCE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_CROSS_REP_VARIANCE_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-cross-rep-variance';
const CONTROL_ARM = 'reference';
const TREATMENT_ARM = 'memory';
const REPLICATES: readonly (readonly [string, string])[] = [
  ['r312-rep1', 'r312'],
  ['r312-rep2', 'r312'],
  ['r312-rep3', 'r312'],
  ['r314-rep1', 'r314'],
  ['r314-rep2', 'r314'],
  ['r314-rep3', 'r314'],
  ['r314-rep4', 'r314'],
];

function fail(message: string): never {
  process.stderr.write(`[cross-rep] ${message}\n`);
  process.exit(1);
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${what} is not an object`);
  return value as Record<string, unknown>;
}

function armPath(rep: string, arm: string): string {
  return `eval/results/history/${rep}-arm-${arm}.json`;
}

function readText(path: string): string {
  const full = SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
  try {
    return readFileSync(full, 'utf8');
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
}

function winsOf(path: string): boolean[] {
  const text = readText(path);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`'${path}' is not JSON: ${String(error).slice(0, 160)}`);
  }
  const arm = asObject(parsed, path);
  if (!Array.isArray(arm['per_task'])) fail(`'${path}' has no per_task list`);
  return arm['per_task'].map((task: unknown) => {
    const row = asObject(task, `${path} per_task`);
    if (!Array.isArray(row['outcomes']) || row['outcomes'].length === 0) fail(`${path}: a task has no outcomes`);
    return row['outcomes'][0] === true;
  });
}

function sourceOf(path: string): RepSource {
  return { path, sha256: createHash('sha256').update(readText(path), 'utf8').digest('hex') };
}

function inputFor(name: string): CrossRepVarianceInput {
  const sources: RepSource[] = [];
  const reps: RepInput[] = [];
  for (const [rep, group] of REPLICATES) {
    const controlPath = armPath(rep, CONTROL_ARM);
    const treatmentPath = armPath(rep, TREATMENT_ARM);
    sources.push(sourceOf(controlPath), sourceOf(treatmentPath));
    reps.push({ id: rep, group, control: winsOf(controlPath), treatment: winsOf(treatmentPath) });
  }
  return {
    id: name,
    command: `pnpm eval:cross-rep-variance -- --record ${name} --write`,
    sources,
    controlArm: CONTROL_ARM,
    treatmentArm: TREATMENT_ARM,
    reps,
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
  const input = inputFor(name);
  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no projection at ${recordFile}. A check with nothing to check is not a pass: write the projection first.`);
    }
    const record = asObject(stored, recordFile);
    if (record['schema'] !== CROSS_REP_VARIANCE_SCHEMA) {
      fail(`'${recordFile}' is not a ${CROSS_REP_VARIANCE_SCHEMA} record`);
    }
    try {
      checkCrossRepVariance(record as unknown as CrossRepVarianceRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[cross-rep] ${name}: the projection recomputes to itself\n`);
    return;
  }
  let record: CrossRepVarianceRecord;
  try {
    record = buildCrossRepVariance(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of crossRepVarianceLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[cross-rep] wrote ${recordFile}\n`);
  }
}

await main();

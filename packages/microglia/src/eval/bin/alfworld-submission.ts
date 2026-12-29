/**
 * The ALFWorld public submission command: two certified artefacts in, one board-agnostic package out.
 *
 *   pnpm eval:alfworld-submission -- --record poc-alfworld-submission-r325 --write
 *   pnpm eval:alfworld-submission -- --check --record poc-alfworld-submission-r325
 *
 * The input is the r324 public matrix and the r324 per-game audit; neither is a model call. `--check`
 * rebuilds every row from those two files and refuses a record whose numbers, cards, costs or source
 * digests have drifted. The package states accuracy, paired interval, per-game cost and its Harness
 * Cards, and explicitly refuses to invent a leaderboard rank there is no pinned schema to support.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ALFWORLD_SUBMISSION_SCHEMA,
  buildAlfworldSubmission,
  checkAlfworldSubmission,
  submissionLines,
  type AlfworldSubmissionInput,
  type AlfworldSubmissionRecord,
  type SubmissionSource,
} from '../alfworld-submission.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_ALFWORLD_SUBMISSION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_ALFWORLD_SUBMISSION_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-alfworld-submission';
const MATRIX = 'eval/results/poc-public-matrix-r324.json';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';

function fail(message: string): never {
  process.stderr.write(`[alfworld-submission] ${message}\n`);
  process.exit(1);
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${what} is not an object`);
  return value as Record<string, unknown>;
}

function readText(path: string): string {
  const full = SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
  try {
    return readFileSync(full, 'utf8');
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
}

function readJson(path: string): unknown {
  const text = readText(path);
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`'${path}' is not JSON: ${String(error).slice(0, 160)}`);
  }
}

function sourceOf(path: string, kind: SubmissionSource['kind']): SubmissionSource {
  return {
    path,
    kind,
    sha256: createHash('sha256').update(readText(path), 'utf8').digest('hex'),
  };
}

function inputFor(name: string): AlfworldSubmissionInput {
  const matrixText = readText(MATRIX);
  const auditText = readText(AUDIT_PATH);
  let matrix: unknown;
  let audit: unknown;
  try {
    matrix = JSON.parse(matrixText);
  } catch (error) {
    fail(`'${MATRIX}' is not JSON: ${String(error).slice(0, 160)}`);
  }
  try {
    audit = JSON.parse(auditText);
  } catch (error) {
    fail(`'${AUDIT_PATH}' is not JSON: ${String(error).slice(0, 160)}`);
  }
  return {
    id: name,
    command: `pnpm eval:alfworld-submission -- --record ${name} --write`,
    sources: [sourceOf(MATRIX, 'public-matrix'), sourceOf(AUDIT_PATH, 'audit')],
    matrix: asObject(matrix, MATRIX) as unknown as AlfworldSubmissionInput['matrix'],
    audit: asObject(audit, AUDIT_PATH) as unknown as AlfworldSubmissionInput['audit'],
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
      fail(`no package at ${recordFile}. A check with nothing to check is not a pass: write the package first.`);
    }
    const record = asObject(stored, recordFile);
    if (record['schema'] !== ALFWORLD_SUBMISSION_SCHEMA) {
      fail(`'${recordFile}' is not a ${ALFWORLD_SUBMISSION_SCHEMA} record`);
    }
    let fresh: AlfworldSubmissionRecord;
    try {
      fresh = buildAlfworldSubmission(input);
      checkAlfworldSubmission(record as unknown as AlfworldSubmissionRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    // Reaching here with a rebuilt record means the stored bytes and the rebuilt claim agree.
    void fresh;
    process.stdout.write(`[alfworld-submission] ${name}: the package recomputes to itself\n`);
    return;
  }
  let record: AlfworldSubmissionRecord;
  try {
    record = buildAlfworldSubmission(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of submissionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[alfworld-submission] wrote ${recordFile}\n`);
  }
}

await main();

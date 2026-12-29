/**
 * The Gain/Regression projection command: audited episodes plus certified deltas in, one
 * recomputable projection out, with every malformed or disagreeing source refused before a byte is
 * written.
 *
 *   pnpm eval:gain-regression -- --record poc-gain-regression-r326 --write
 *   pnpm eval:gain-regression -- --check --record poc-gain-regression-r326
 *
 * The input is the r324 per-game audit and the two certified BENEFIT deltas that r324/r325 already
 * published; neither is a model call. `--check` rebuilds the projection from the audit trace and
 * refuses a record whose counts, intervals, net deltas, harm blocks or recovery curves have drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  GAIN_REGRESSION_SCHEMA,
  buildGainRegression,
  checkGainRegression,
  gainRegressionLines,
  type AuditLike,
  type CertifiedRow,
  type GainRegressionInput,
  type GainRegressionRecord,
  type GainRegressionSource,
} from '../gain-regression.js';
import { PUBLIC_MATRIX_SCHEMA, type PublicMatrixRecord } from '../public-matrix.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_GAIN_REGRESSION_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_GAIN_REGRESSION_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-gain-regression';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const MATRIX = 'eval/results/poc-public-matrix-r324.json';
const CONTRAST_IDS = [
  'alfworld/kind+anyline-vs-none-anyline',
  'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro',
] as const;

function fail(message: string): never {
  process.stderr.write(`[gain-regression] ${message}\n`);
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

function sourceOf(path: string, kind: GainRegressionSource['kind']): GainRegressionSource {
  return {
    path,
    kind,
    sha256: createHash('sha256').update(readText(path), 'utf8').digest('hex'),
  };
}

/** Certified deltas come from the public matrix rows this projection is required to match. */
function certifiedOf(matrix: PublicMatrixRecord): CertifiedRow[] {
  return CONTRAST_IDS.map((id) => {
    const rows = matrix.contrasts.filter((row) => row.id === id);
    if (rows.length !== 1) fail(`matrix must carry exactly one contrast '${id}'`);
    const row = rows[0];
    return { model: row.model, deltaPp: row.deltaPp, verdict: row.verdict };
  });
}

function inputFor(name: string): GainRegressionInput {
  const matrix = readJson(MATRIX) as PublicMatrixRecord;
  if (matrix.schema !== PUBLIC_MATRIX_SCHEMA) fail(`'${MATRIX}' is not a ${PUBLIC_MATRIX_SCHEMA} record`);
  return {
    id: name,
    command: `pnpm eval:gain-regression -- --record ${name} --write`,
    sources: [sourceOf(AUDIT_PATH, 'audit'), sourceOf(MATRIX, 'public-matrix')],
    audit: asObject(readJson(AUDIT_PATH), AUDIT_PATH) as unknown as AuditLike,
    certified: certifiedOf(matrix),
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
    if (record['schema'] !== GAIN_REGRESSION_SCHEMA) {
      fail(`'${recordFile}' is not a ${GAIN_REGRESSION_SCHEMA} record`);
    }
    try {
      checkGainRegression(record as unknown as GainRegressionRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[gain-regression] ${name}: the projection recomputes to itself\n`);
    return;
  }
  let record: GainRegressionRecord;
  try {
    record = buildGainRegression(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of gainRegressionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[gain-regression] wrote ${recordFile}\n`);
  }
}

await main();

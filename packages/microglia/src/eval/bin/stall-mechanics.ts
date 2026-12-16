/**
 * The no-op stall-mechanics command: one archived ALFWorld audit in, one recomputable decomposition
 * out, with every malformed or disagreeing source refused before a byte is written.
 *
 *   pnpm eval:stall-mechanics -- --record poc-stall-mechanics-r328 --write
 *   pnpm eval:stall-mechanics -- --check --record poc-stall-mechanics-r328
 *
 * The audit file is an archived reading, not a model call. `--check` rebuilds the decomposition
 * from the two arms' per-game traces and refuses a record whose class burden, induced-regression or
 * broken-gain rates have drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_THRESHOLDS,
  STALL_MECHANICS_SCHEMA,
  buildStallMechanics,
  checkStallMechanics,
  stallMechanicsLines,
  type GameInput,
  type ModelInput,
  type StallMechanicsInput,
  type StallMechanicsRecord,
  type StallSource,
} from '../stall-mechanics.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_STALL_MECHANICS_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_STALL_MECHANICS_SOURCE_ROOT'] ?? '';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const RECORD_NAME = 'poc-stall-mechanics';
const CONTROL_ARM = 'none@anyline';
const TREATMENT_ARM = 'always-in@kind+anyline';

function fail(message: string): never {
  process.stderr.write(`[stall-mech] ${message}\n`);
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

function sourceOf(path: string, text: string): StallSource {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/**
 * An audit episode is an 8-field row: [gamefile, kind, won, steps, calls, budget_exhausted,
 * truncated, trace]. We read only the fields the projection needs and validate their shapes so a
 * malformed archive is refused rather than silently projected.
 */
function episodesOf(cell: Record<string, unknown>, label: string): Map<string, { won: boolean; steps: number; trace: string }> {
  if (!Array.isArray(cell['episodes'])) fail(`${label}: no episodes list`);
  const map = new Map<string, { won: boolean; steps: number; trace: string }>();
  for (const raw of cell['episodes']!) {
    if (!Array.isArray(raw) || raw.length !== 8) fail(`${label}: an episode is not an 8-field row`);
    const row = raw as unknown[];
    const id = row[0];
    const kind = row[1];
    if (typeof id !== 'string' || typeof kind !== 'string') fail(`${label}: episode id/kind is not a string`);
    if (typeof row[2] !== 'boolean') fail(`${label}/${String(id)}: won is not a boolean`);
    if (typeof row[3] !== 'number' || !Number.isInteger(row[3]) || (row[3] as number) < 0) {
      fail(`${label}/${String(id)}: steps is not a non-negative integer`);
    }
    if (typeof row[7] !== 'string') fail(`${label}/${String(id)}: trace is not a string`);
    for (const ch of row[7] as string) {
      if (ch !== '0' && ch !== '1') fail(`${label}/${String(id)}: trace has a non 0/1 character`);
    }
    if (map.has(id as string)) fail(`${label}: duplicate episode ${String(id)}`);
    map.set(id as string, { won: row[2] as boolean, steps: row[3] as number, trace: row[7] as string });
  }
  return map;
}

function inputFor(name: string, auditText: string): StallMechanicsInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(auditText);
  } catch (error) {
    fail(`'${AUDIT_PATH}' is not JSON: ${String(error).slice(0, 160)}`);
  }
  const audit = asObject(parsed, AUDIT_PATH);
  if (!Array.isArray(audit['cells'])) fail(`${AUDIT_PATH}: no cells list`);
  const cells = new Map<string, Record<string, unknown>>();
  for (const raw of audit['cells']!) {
    const cell = asObject(raw, `${AUDIT_PATH} cell`);
    if (typeof cell['model'] !== 'string' || typeof cell['arm'] !== 'string') fail(`${AUDIT_PATH}: cell has no model/arm`);
    const key = `${cell['model']}\u0000${cell['arm']}`;
    if (cells.has(key)) fail(`${AUDIT_PATH}: duplicate cell ${key}`);
    cells.set(key, cell);
  }
  const modelsSeen = [...cells.values()].map((cell) => cell['model'] as string);
  const models = [...new Set(modelsSeen)].sort();
  const modelInputs: ModelInput[] = [];
  for (const model of models) {
    const control = episodesOf(cells.get(`${model}\u0000${CONTROL_ARM}`) ?? {}, `${model}/${CONTROL_ARM}`);
    const treatment = episodesOf(cells.get(`${model}\u0000${TREATMENT_ARM}`) ?? {}, `${model}/${TREATMENT_ARM}`);
    const controlIds = [...control.keys()].sort();
    const treatmentIds = [...treatment.keys()].sort();
    if (controlIds.length !== treatmentIds.length) {
      fail(`${model}: control/treatment game sets differ (${String(controlIds.length)} vs ${String(treatmentIds.length)})`);
    }
    const games: GameInput[] = [];
    for (const id of controlIds) {
      const c = control.get(id)!;
      const t = treatment.get(id);
      if (t === undefined) fail(`${model}: game ${id} is missing from ${TREATMENT_ARM}`);
      const parts = id.split('/');
      const kind = parts[1] ?? 'unknown';
      games.push({
        id,
        kind,
        controlWon: c.won,
        treatmentWon: t.won,
        controlTrace: c.trace,
        treatmentTrace: t.trace,
        controlSteps: c.steps,
        treatmentSteps: t.steps,
      });
    }
    modelInputs.push({ model, games });
  }
  // Pin the no-op sentinel from the archive's registered constant rather than assuming it.
  const noOpChars = typeof audit['no_op_chars'] === 'number' ? audit['no_op_chars'] : 16;
  if (noOpChars !== 16) fail(`${AUDIT_PATH}: unexpected no_op_chars ${String(noOpChars)}`);
  return {
    id: name,
    command: `pnpm eval:stall-mechanics -- --record ${name} --write`,
    sources: [sourceOf(AUDIT_PATH, auditText)],
    noOpChar: '1',
    thresholds: [...DEFAULT_THRESHOLDS],
    models: modelInputs,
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
  const auditText = readText(AUDIT_PATH);
  const input = inputFor(name, auditText);
  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no projection at ${recordFile}. A check with nothing to check is not a pass: write the projection first.`);
    }
    const record = asObject(stored, recordFile);
    if (record['schema'] !== STALL_MECHANICS_SCHEMA) {
      fail(`'${recordFile}' is not a ${STALL_MECHANICS_SCHEMA} record`);
    }
    try {
      checkStallMechanics(record as unknown as StallMechanicsRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[stall-mech] ${name}: the projection recomputes to itself\n`);
    return;
  }
  let record: StallMechanicsRecord;
  try {
    record = buildStallMechanics(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of stallMechanicsLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[stall-mech] wrote ${recordFile}\n`);
  }
}

await main();

/**
 * The factorial-matrix command: the two committed ALFWorld readings and the audit record in, one
 * QCRI-shaped factorial projection out (HV/MV, ranking reversals, descriptive sum-of-squares, RR(k)).
 *
 *   pnpm eval:factorial-matrix -- --record poc-factorial-matrix-r324 --write
 *   pnpm eval:factorial-matrix -- --check --record poc-factorial-matrix-r324
 *
 * The grid is the R186/R323 2x2: deepseek-flash and deepseek-v4-pro crossed with the `none@anyline`
 * control and the `always-in@kind+anyline` pack arm, all 274 games per cell. The audit record
 * supplies RR(k) counts and the per-cell win totals are cross-checked against its episode rows, so a
 * reading that disagrees with its trace cannot be projected. `--check` rebuilds the record from its
 * sources and refuses a record that does not recompute to itself.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  buildFactorialMatrix,
  factorialLines,
  FACTORIAL_SCHEMA,
  RECOVERY_KS,
  type FactorialCellInput,
  type FactorialInput,
  type FactorialMatrix,
  type FactorialSource,
  type RecoveryInput,
} from '../factorial.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_FACTORIAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_FACTORIAL_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-factorial-matrix';
const READING_FLASH = 'eval/results/history/alfworld-r186-reading.json';
const READING_PRO = 'eval/results/history/alfworld-r323-reading.json';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const TREATMENT = 'always-in@kind+anyline';
const CONTROL = 'none@anyline';
const LEGACY_MODEL: Readonly<Record<string, string>> = { [READING_FLASH]: 'deepseek-flash' };

type Reading = {
  readonly model?: string;
  readonly treatment: string;
  readonly control: string;
  readonly games: number;
  readonly wins: Readonly<Record<string, number>>;
};

type ReadingDoc = { readonly readings: readonly Reading[] };

type AuditCell = {
  readonly model: string;
  readonly arm: string;
  readonly games: number;
  readonly episodes: readonly (readonly [string, string, boolean, number, number, boolean, boolean, string])[];
  readonly recovery: {
    readonly anomalyEpisodes: number;
    readonly perK: Readonly<Record<string, { readonly recovered: number; readonly rate: number | null }>>;
  };
};

type AuditDoc = { readonly schema: string; readonly recovery_ks: readonly number[]; readonly cells: readonly AuditCell[] };

function fail(message: string): never {
  process.stderr.write(`[factorial] ${message}\n`);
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

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function sourceOf(path: string, kind: string): FactorialSource {
  return { path, kind, sha256: sha256(readText(path)) };
}

function modelOf(path: string, doc: ReadingDoc): string {
  const seen = new Set<string>();
  for (const reading of doc.readings) {
    if (reading.model !== undefined) {
      if (typeof reading.model !== 'string' || reading.model.trim() === '') {
        fail(`${path}: a reading carries an empty model`);
      }
      seen.add(reading.model);
    }
  }
  if (seen.size > 1) fail(`${path}: the readings disagree about their model (${[...seen].join(', ')})`);
  if (seen.size === 1) return [...seen][0] as string;
  const legacy = LEGACY_MODEL[path];
  if (legacy === undefined) fail(`${path}: the readings carry no model and the path has no legacy default`);
  return legacy;
}

function cellsFromReading(path: string, doc: ReadingDoc): { model: string; cells: FactorialCellInput[] } {
  if (!Array.isArray(doc.readings) || doc.readings.length === 0) fail(`${path}: readings must be a non-empty list`);
  const model = modelOf(path, doc);
  const row = doc.readings.find((reading) => reading.treatment === TREATMENT && reading.control === CONTROL);
  if (row === undefined) fail(`${path}: no '${TREATMENT} vs ${CONTROL}' reading`);
  if (!Number.isInteger(row.games) || row.games < 1) fail(`${path}: games must be a positive integer`);
  for (const arm of [TREATMENT, CONTROL]) {
    const wins = row.wins[arm];
    if (typeof wins !== 'number' || !Number.isInteger(wins) || wins < 0 || wins > row.games) {
      fail(`${path}: wins[${arm}] is not a count in [0, games]`);
    }
  }
  return {
    model,
    cells: [
      { model, harness: CONTROL, wins: row.wins[CONTROL] as number, n: row.games },
      { model, harness: TREATMENT, wins: row.wins[TREATMENT] as number, n: row.games },
    ],
  };
}

function auditCells(raw: unknown): { cells: Map<string, AuditCell>; doc: AuditDoc } {
  const doc = asObject(raw, AUDIT_PATH) as unknown as AuditDoc;
  if (doc.schema !== 'microglia.alfworld-audit/1') fail(`${AUDIT_PATH} is not an alfworld-audit record`);
  if (!Array.isArray(doc.recovery_ks) || doc.recovery_ks.join(',') !== RECOVERY_KS.join(',')) {
    fail(`${AUDIT_PATH}: recovery_ks must be ${RECOVERY_KS.join(', ')}`);
  }
  if (!Array.isArray(doc.cells) || doc.cells.length === 0) fail(`${AUDIT_PATH}: cells must be a non-empty list`);
  const cells = new Map<string, AuditCell>();
  for (const cell of doc.cells) {
    const key = `${cell.model}\u0000${cell.arm}`;
    if (cells.has(key)) fail(`${AUDIT_PATH}: duplicate cell ${cell.model}/${cell.arm}`);
    if (!Array.isArray(cell.episodes) || cell.episodes.length !== cell.games) {
      fail(`${AUDIT_PATH}: ${cell.model}/${cell.arm} carries ${String(cell.episodes?.length)} episodes for ${String(cell.games)} games`);
    }
    cells.set(key, cell);
  }
  return { cells, doc };
}

function buildRecord(name: string): FactorialMatrix {
  const flashRaw = readJson(READING_FLASH);
  const proRaw = readJson(READING_PRO);
  const flash = cellsFromReading(READING_FLASH, asObject(flashRaw, READING_FLASH) as unknown as ReadingDoc);
  const pro = cellsFromReading(READING_PRO, asObject(proRaw, READING_PRO) as unknown as ReadingDoc);
  if (flash.model === pro.model) fail('the two readings name the same model; a factorial needs two backbones');
  const readingCells = [...flash.cells, ...pro.cells];
  const audit = auditCells(readJson(AUDIT_PATH));
  const recovery: RecoveryInput[] = [];
  for (const cell of readingCells) {
    const key = `${cell.model}\u0000${cell.harness}`;
    const audited = audit.cells.get(key);
    if (audited === undefined) fail(`${AUDIT_PATH}: no cell for ${cell.model}/${cell.harness}`);
    if (audited.games !== cell.n) {
      fail(`${AUDIT_PATH}: ${cell.model}/${cell.harness} audits ${String(audited.games)} games, the reading has ${String(cell.n)}`);
    }
    const won = audited.episodes.filter((row) => row[2]).length;
    if (won !== cell.wins) {
      fail(`${AUDIT_PATH}: ${cell.model}/${cell.harness} trace has ${String(won)} wins, the reading has ${String(cell.wins)}`);
    }
    const recovered: Record<string, number> = {};
    for (const k of RECOVERY_KS) {
      const entry = audited.recovery?.perK?.[String(k)];
      if (entry === undefined || !Number.isInteger(entry.recovered) || entry.recovered < 0) {
        fail(`${AUDIT_PATH}: ${cell.model}/${cell.harness} carries no recovered count at k=${String(k)}`);
      }
      recovered[String(k)] = entry.recovered;
    }
    recovery.push({
      model: cell.model,
      harness: cell.harness,
      anomalyEpisodes: audited.recovery.anomalyEpisodes,
      recovered,
    });
  }
  if (audit.cells.size !== readingCells.length) {
    fail(`${AUDIT_PATH}: carries ${String(audit.cells.size)} cells for a ${String(readingCells.length)}-cell grid`);
  }
  const input: FactorialInput = {
    id: name,
    command: `pnpm eval:factorial-matrix -- --record ${name} --write`,
    lane: 'alfworld',
    metric: 'success@1',
    cells: readingCells,
    recovery,
    sources: [
      sourceOf(AUDIT_PATH, 'audit'),
      sourceOf(READING_FLASH, 'reading'),
      sourceOf(READING_PRO, 'reading'),
    ],
    definitions: {
      harness: 'memory-pack arm on the ALFWorld any-line harness (none@anyline vs always-in@kind+anyline)',
      recovery:
        'Anomaly = an executed action answered with the environment "Nothing happens." reply; recovery at k ' +
        '= the first later non-NO_OP observation within k steps of the first anomalous step of the run.',
    },
  };
  return buildFactorialMatrix(input);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the factorial, then --write.`);
    }
    const record = asObject(stored, recordFile);
    if (record['schema'] !== FACTORIAL_SCHEMA) fail(`'${recordFile}' is not a ${FACTORIAL_SCHEMA} record`);
    let fresh: FactorialMatrix;
    try {
      fresh = buildRecord(name);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(fresh) !== JSON.stringify(record)) {
      fail('the factorial record does not recompute from its sources: the record or an artefact moved and the other did not');
    }
    process.stdout.write(`[factorial] ${name}: the factorial matrix recomputes to itself\n`);
    return;
  }
  let record: FactorialMatrix;
  try {
    record = buildRecord(name);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of factorialLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[factorial] wrote ${recordFile}\n`);
  }
}

await main();

/**
 * The harm-audit command: one committed paired record in, one mutation audit out.
 *
 *   pnpm eval:harm-audit -- --record poc-harm-audit-r320 --write
 *   pnpm eval:harm-audit -- --check --record poc-harm-audit-r320
 *
 * The source is the R319 full-dev record — the only 1,534-question paired cell whose per-case rows
 * carry both SQL texts, the served rule ids, the coverage and the execution flags. Nothing is
 * dispatched and no model is called: the audit is arithmetic over the committed rows, and `--check`
 * rebuilds the record byte for byte so a hand-edited number fails the build.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HARM_AUDIT_SCHEMA,
  harmAuditLines,
  harmAuditOf,
  type HarmAuditCase,
} from '../harm-audit.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_HARM_AUDIT_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-harm-audit-r320';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const SOURCE_ID = 'poc-sota-bird-dev-R319-bird-dev-bill';

type StoredRecord = {
  readonly schema?: unknown;
  readonly id?: unknown;
  readonly report?: unknown;
};

function fail(message: string): never {
  process.stderr.write(`[harm-audit] ${message}\n`);
  process.exit(1);
}

function sourcePath(path: string): string {
  return SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
}

function readJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(sourcePath(path), 'utf8');
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`'${path}' is not JSON: ${String(error).slice(0, 160)}`);
  }
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function asText(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`${what} must be a non-empty string`);
  return value;
}

function asBoolean(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') fail(`${what} must be a boolean`);
  return value;
}

function caseOf(value: unknown, index: number): HarmAuditCase {
  const row = asObject(value, `source.per_case[${String(index)}]`);
  const rules = row['packIdList'];
  if (!Array.isArray(rules)) fail(`source.per_case[${String(index)}].packIdList must be a list`);
  const servedRules: string[] = [];
  rules.forEach((rule, ruleIndex) => {
    servedRules.push(asText(rule, `source.per_case[${String(index)}].packIdList[${String(ruleIndex)}]`));
  });
  const coverage = row['coverage'];
  if (typeof coverage !== 'number' || !Number.isFinite(coverage)) {
    fail(`source.per_case[${String(index)}].coverage must be a finite number`);
  }
  return {
    id: asText(row['id'], `source.per_case[${String(index)}].id`),
    dbId: asText(row['dbId'], `source.per_case[${String(index)}].dbId`),
    correct: asBoolean(row['correct'], `source.per_case[${String(index)}].correct`),
    withoutMemoryCorrect: asBoolean(
      row['withoutMemoryCorrect'],
      `source.per_case[${String(index)}].withoutMemoryCorrect`,
    ),
    predictedSql: asText(row['predictedSql'], `source.per_case[${String(index)}].predictedSql`),
    baselineSql: asText(row['baselineSql'], `source.per_case[${String(index)}].baselineSql`),
    parseOk: asBoolean(row['parseOk'], `source.per_case[${String(index)}].parseOk`),
    execOk: asBoolean(row['execOk'], `source.per_case[${String(index)}].execOk`),
    coverage,
    servedRules,
  };
}

function loadCases(): readonly HarmAuditCase[] {
  const raw = asObject(readJson(SOURCE_PATH), `'${SOURCE_PATH}'`);
  const id = asText(raw['id'], 'source.id');
  if (id !== SOURCE_ID) fail(`'${SOURCE_PATH}' is '${id}', not '${SOURCE_ID}'`);
  const dataset = asText(raw['dataset'], 'source.dataset');
  if (dataset !== 'BIRD dev') fail(`'${SOURCE_PATH}' is dataset '${dataset}', not 'BIRD dev'`);
  const n = asObject(raw['n'], 'source.n');
  const evaluated = n['eval'];
  if (typeof evaluated !== 'number' || !Number.isInteger(evaluated) || evaluated < 1) {
    fail('source.n.eval must be a positive integer');
  }
  const perCase = raw['per_case'];
  if (!Array.isArray(perCase) || perCase.length === 0) fail('source.per_case must be a non-empty list');
  if (perCase.length !== evaluated) {
    fail(`source carries ${String(perCase.length)} cases but n.eval states ${String(evaluated)}`);
  }
  return perCase.map(caseOf);
}

function buildRecord(name: string): Record<string, unknown> {
  const report = harmAuditOf(loadCases());
  return {
    schema: HARM_AUDIT_SCHEMA,
    id: name,
    source: SOURCE_PATH,
    prereg: 'prereg/R320-harm-audit.md',
    command: `pnpm eval:harm-audit -- --record ${name} --write`,
    report,
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const index = argv.indexOf('--record');
  const name = index === -1 ? RECORD_NAME : (argv[index + 1] ?? '');
  if (name.trim() === '') fail('--record needs a name');
  const recordFile = join(RESULT_DIR, `${name}.json`);

  if (argv.includes('--check')) {
    let stored: StoredRecord;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8')) as StoredRecord;
    } catch {
      fail(`no reading at ${recordFile}. A check with nothing to check is not a pass: run the audit, then --write.`);
    }
    if (stored.schema !== HARM_AUDIT_SCHEMA) fail(`'${recordFile}' is not a ${HARM_AUDIT_SCHEMA} record`);
    const fresh = buildRecord(name);
    if (JSON.stringify(fresh) !== JSON.stringify(stored)) {
      fail('the harm audit does not recompute from its source: the record or the artefact moved and the other did not');
    }
    process.stdout.write(`[harm-audit] ${name}: the harm audit recomputes to itself\n`);
    return;
  }

  const record = buildRecord(name);
  for (const line of harmAuditLines(record.report as ReturnType<typeof harmAuditOf>)) {
    process.stdout.write(`${line}\n`);
  }
  if (argv.includes('--write')) {
    await writeJson(name, record);
    process.stdout.write(`[harm-audit] wrote ${recordFile}\n`);
  }
}

await main();

/**
 * The content-audit command: one committed paired record in, one content-grounding audit out.
 *
 *   pnpm eval:content-audit -- --record poc-content-audit-r322 --write
 *   pnpm eval:content-audit -- --check --record poc-content-audit-r322
 *
 * The source is the R319 full-dev record. Nothing is dispatched and no model is called: the audit
 * is arithmetic over the committed rows, and `--check` rebuilds the record byte for byte so a
 * hand-edited number fails the build.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTENT_AUDIT_SCHEMA,
  contentAuditLines,
  contentAuditOf,
  type ContentAuditCase,
  type ContentAuditRule,
} from '../content-audit.js';
import { repoRoot, writeJson } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_CONTENT_AUDIT_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-content-audit-r322';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const SOURCE_ID = 'poc-sota-bird-dev-R319-bird-dev-bill';

type StoredRecord = {
  readonly schema?: unknown;
  readonly id?: unknown;
  readonly report?: unknown;
};

function fail(message: string): never {
  process.stderr.write(`[content-audit] ${message}\n`);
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

function asInteger(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) fail(`${what} must be an integer`);
  return value;
}

function asNullableText(value: unknown, what: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') fail(`${what} must be a string or null`);
  return value;
}

function loadItems(raw: Record<string, unknown>): Map<string, ContentAuditRule> {
  const items = raw['items'];
  if (!Array.isArray(items) || items.length === 0) fail('source.items must be a non-empty list');
  const byKey = new Map<string, ContentAuditRule>();
  items.forEach((value, index) => {
    const row = asObject(value, `source.items[${String(index)}]`);
    const fold = asInteger(row['fold'], `source.items[${String(index)}].fold`);
    const id = asText(row['id'], `source.items[${String(index)}].id`);
    const statement = asText(row['statement'], `source.items[${String(index)}].statement`);
    const when = asNullableText(row['when'], `source.items[${String(index)}].when`);
    const key = `${String(fold)}#${id}`;
    if (byKey.has(key)) fail(`source.items carries two rows for fold ${String(fold)} and id '${id}'`);
    byKey.set(key, { statement, when } satisfies ContentAuditRule);
  });
  return byKey;
}

function caseOf(value: unknown, index: number, items: ReadonlyMap<string, ContentAuditRule>): ContentAuditCase {
  const what = `source.per_case[${String(index)}]`;
  const row = asObject(value, what);
  const fold = asInteger(row['fold'], `${what}.fold`);
  const ids = row['packIdList'];
  if (!Array.isArray(ids)) fail(`${what}.packIdList must be a list`);
  const rules: ContentAuditRule[] = [];
  ids.forEach((value, ruleIndex) => {
    const id = asText(value, `${what}.packIdList[${String(ruleIndex)}]`);
    const rule = items.get(`${String(fold)}#${id}`);
    if (rule === undefined) {
      fail(`${what}.packIdList[${String(ruleIndex)}] names '${id}', which has no item row in fold ${String(fold)}`);
    }
    rules.push(rule);
  });
  const evidence = row['evidence'];
  if (typeof evidence !== 'string') fail(`${what}.evidence must be a string`);
  return {
    id: asText(row['id'], `${what}.id`),
    dbId: asText(row['dbId'], `${what}.dbId`),
    fold,
    question: asText(row['question'], `${what}.question`),
    evidence,
    goldSql: asText(row['goldSql'], `${what}.goldSql`),
    correct: asBoolean(row['correct'], `${what}.correct`),
    withoutMemoryCorrect: asBoolean(row['withoutMemoryCorrect'], `${what}.withoutMemoryCorrect`),
    rules,
  };
}

function loadCases(): readonly ContentAuditCase[] {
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
  const items = loadItems(raw);
  return perCase.map((value, index) => caseOf(value, index, items));
}

function buildRecord(name: string): Record<string, unknown> {
  const report = contentAuditOf(loadCases());
  return {
    schema: CONTENT_AUDIT_SCHEMA,
    id: name,
    source: SOURCE_PATH,
    prereg: 'prereg/R322-content-grounding.md',
    command: `pnpm eval:content-audit -- --record ${name} --write`,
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
    if (stored.schema !== CONTENT_AUDIT_SCHEMA) fail(`'${recordFile}' is not a ${CONTENT_AUDIT_SCHEMA} record`);
    const fresh = buildRecord(name);
    if (JSON.stringify(fresh) !== JSON.stringify(stored)) {
      fail('the content audit does not recompute from its source: the record or the artefact moved and the other did not');
    }
    process.stdout.write(`[content-audit] ${name}: the content audit recomputes to itself\n`);
    return;
  }

  const record = buildRecord(name);
  for (const line of contentAuditLines(record.report as ReturnType<typeof contentAuditOf>)) {
    process.stdout.write(`${line}\n`);
  }
  if (argv.includes('--write')) {
    await writeJson(name, record);
    process.stdout.write(`[content-audit] wrote ${recordFile}\n`);
  }
}

await main();

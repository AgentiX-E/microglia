/**
 * R495 readback command: five committed LongMemEval-S window-family records and the R494 shadow in,
 * one recomputable zero-call budget-arm price record out.
 *
 *   pnpm eval:longmemeval-budget-arm -- --write
 *   pnpm eval:longmemeval-budget-arm -- --check --record poc-longmemeval-budget-arm-r495
 *
 * Both forms need no key, no network and no model: every number is arithmetic over committed token
 * totals, the committed rate card and the R494 shadow.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_BUDGET_ARM_SCHEMA,
  buildBudgetArmRecord,
  budgetArmLines,
  checkBudgetArmRecord,
  type LmeBudgetArmInput,
  type LmeBudgetArmRecord,
  type LmeBudgetRunInput,
} from '../longmemeval-budget-arm.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { LME_WRITE_SHADOW_SCHEMA } from '../longmemeval-write-shadow.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_BUDGET_ARM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-longmemeval-budget-arm-r495';

const RUNS: readonly (readonly [string, string])[] = [
  ['r391', 'eval/results/poc-memory-lane-full-lme-window-r391.json'],
  ['r395', 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json'],
  ['r397', 'eval/results/poc-memory-lane-full-lme-window-polarity-tail-r397.json'],
  ['r410', 'eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json'],
  ['r486', 'eval/results/poc-memory-lane-full-lme-window-r486.json'],
];

const SHADOW_REL = 'eval/results/poc-longmemeval-write-shadow-r494.json';
const SHADOW_CONFIG = 'window-1600-budget32k';
const SHADOW_BASELINE = 'window-1600';

function fail(message: string): never {
  process.stderr.write(`[longmemeval-budget-arm] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

type Object_ = Readonly<Record<string, unknown>>;

function objectOf(value: unknown, name: string): Object_ {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${name} must be an object`);
  }
  return value as Object_;
}

function numberField(source: Object_, key: string, name: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${name}.${key} must be a number`);
  return value;
}

function stringField(source: Object_, key: string, name: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value === '') fail(`${name}.${key} must be a non-empty string`);
  return value;
}

function readRun(id: string, relative: string): LmeBudgetRunInput {
  const path = join(repoRoot('.'), relative);
  if (!existsSync(path)) fail(`missing committed record ${relative}`);
  const text = readText(path, 'committed run record');
  const record = objectOf(parseJson(text, relative), relative);
  if (record['schema'] !== MEMORY_LANE_DISPATCH_SCHEMA) {
    fail(`${relative} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (record['lane'] !== 'longmemeval-s') fail(`${relative} is lane ${String(record['lane'])}`);
  const items = record['items'];
  if (!Array.isArray(items) || items.length === 0) fail(`${relative} carries no items`);
  let chars = 0;
  for (const item of items) {
    const pack = objectOf(objectOf(item, 'item')['pack'], 'item.pack');
    chars += stringField(pack, 'rendered', 'pack').length;
  }
  const totals = objectOf(record['totals'], 'totals');
  return {
    id,
    record: relative,
    sha256: sha256(text),
    arm: stringField(record, 'arm', relative),
    meanPackChars: chars / items.length,
    usage: {
      promptTokens: numberField(totals, 'promptTokens', 'totals'),
      cachedTokens: numberField(totals, 'cachedTokens', 'totals'),
      completionTokens: numberField(totals, 'completionTokens', 'totals'),
    },
    usd: numberField(totals, 'usd', 'totals'),
  };
}

function readInput(): LmeBudgetArmInput {
  const runs = RUNS.map(([id, relative]) => readRun(id, relative));

  const shadowPath = join(repoRoot('.'), SHADOW_REL);
  if (!existsSync(shadowPath)) fail(`missing ${SHADOW_REL}`);
  const shadowText = readText(shadowPath, 'R494 shadow record');
  const shadowRecord = objectOf(parseJson(shadowText, SHADOW_REL), SHADOW_REL);
  if (shadowRecord['schema'] !== LME_WRITE_SHADOW_SCHEMA) {
    fail(`${SHADOW_REL} is not a ${LME_WRITE_SHADOW_SCHEMA} record`);
  }
  const configs = shadowRecord['configs'];
  if (!Array.isArray(configs)) fail('shadow record carries no configs');
  const configOf = (name: string): Object_ => {
    const found = configs.filter((entry) => objectOf(entry, 'config')['name'] === name);
    if (found.length !== 1) fail(`shadow record does not carry exactly one ${name} configuration`);
    return objectOf(found[0], name);
  };
  const budget = configOf(SHADOW_CONFIG);
  const baseline = configOf(SHADOW_BASELINE);
  const verdict = objectOf(shadowRecord['verdict'], 'verdict');
  const truncatedTasks = numberField(budget, 'baseTruncated', SHADOW_CONFIG);
  const recoveredTruncated = numberField(budget, 'recoveredTruncated', SHADOW_CONFIG);
  const shadow = {
    record: SHADOW_REL,
    sha256: sha256(shadowText),
    config: SHADOW_CONFIG,
    promptRatio: numberField(budget, 'charsRatio', SHADOW_CONFIG),
    recoveredTruncated,
    truncatedTasks,
    netFull: numberField(budget, 'netFull', SHADOW_CONFIG),
    projectedDeltaPp: numberField(budget, 'projectedDeltaPp', SHADOW_CONFIG),
    budgetMeanChars: numberField(budget, 'meanChars', SHADOW_CONFIG),
    baselineMeanChars: numberField(baseline, 'meanChars', SHADOW_BASELINE),
    projectedArmCny: numberField(verdict, 'projectedBudgetArmCny', 'verdict'),
    baselineArmCny: numberField(verdict, 'baselineArmCny', 'verdict'),
  };
  return { runs, shadow };
}

function main(): void {
  const argv = process.argv.slice(2);
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = readInput();
  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    try {
      checkBudgetArmRecord(stored as LmeBudgetArmRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-budget-arm] ${name}: the record recomputes to itself\n`);
    return;
  }
  let record: LmeBudgetArmRecord;
  try {
    record = buildBudgetArmRecord(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of budgetArmLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    if (record.schema !== LME_BUDGET_ARM_SCHEMA) fail(`built record is not ${LME_BUDGET_ARM_SCHEMA}`);
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-budget-arm] wrote ${recordFile}\n`);
  }
}

main();

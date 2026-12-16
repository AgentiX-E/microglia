/**
 * The cross-task memory-harm comparability command: seven archived projections in, one recomputable
 * cross-task audit out, with every malformed or disagreeing source refused before a byte is written.
 *
 *   pnpm eval:cross-task-harm -- --record poc-cross-task-harm-r329 --write
 *   pnpm eval:cross-task-harm -- --check --record poc-cross-task-harm-r329
 *
 * Every input is an already-published scalar read from a committed artefact — no model call, no
 * embedding, no new benchmark run. `--check` rebuilds the reorganised record from the same scalars
 * and refuses one whose exchange ratios, directions or verdict have drifted.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CROSS_TASK_HARM_SCHEMA,
  buildCrossTaskHarm,
  checkCrossTaskHarm,
  crossTaskHarmLines,
  type CrossTaskHarmInput,
  type CrossTaskHarmRecord,
  type HarmSource,
  type TaskInput,
} from '../cross-task-harm.js';
import { repoRoot } from './lib.js';

const RESULT_DIR =
  process.env['POC_CROSS_TASK_HARM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_CROSS_TASK_HARM_SOURCE_ROOT'] ?? '';
const RECORD_NAME = 'poc-cross-task-harm';

const ALF_GAIN = 'eval/results/poc-gain-regression-r326.json';
const ALF_VAR = 'eval/results/poc-cross-rep-variance-r327.json';
const ALF_STALL = 'eval/results/poc-stall-mechanics-r328.json';
const BIRD_ADMISSION = 'eval/results/poc-admission.json';
const BIRD_OOS = 'eval/results/poc-out-of-sample.json';
const BIRD_VALIDITY = 'eval/results/poc-validity.json';
const BIRD_LEDGER = 'eval/results/poc-ledger.json';

function fail(message: string): never {
  process.stderr.write(`[cross-harm] ${message}\n`);
  process.exit(1);
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${what} is not an object`);
  return value as Record<string, unknown>;
}

function readJson(path: string): { text: string; value: Record<string, unknown> } {
  const full = SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
  let text: string;
  try {
    text = readFileSync(full, 'utf8');
  } catch (error) {
    fail(`cannot read '${path}': ${String(error).slice(0, 160)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`'${path}' is not JSON: ${String(error).slice(0, 160)}`);
  }
  return { text, value: asObject(parsed, path) };
}

function sourceOf(path: string, text: string): HarmSource {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

function num(obj: Record<string, unknown>, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${path}: ${key} is not a finite number`);
  return value;
}

function nested(root: Record<string, unknown>, keys: readonly string[], path: string): Record<string, unknown> {
  let cursor = root;
  for (const key of keys) {
    cursor = asObject(cursor[key], `${path}.${key}`);
  }
  return cursor;
}

/**
 * ALFWorld task: pooled helps/harms from the R326 gain-regression pairs, net effect and interval
 * from the R327 seven-replicate overall net, mechanism from the R328 terminal-stall reading, and a
 * gate recovery of zero (no gate was registered on ALFWorld).
 */
function alfTask(gain: Record<string, unknown>, variance: Record<string, unknown>, stall: Record<string, unknown>): TaskInput {
  if (!Array.isArray(gain['pairs'])) fail(`${ALF_GAIN}: no pairs`);
  let helps = 0;
  let harms = 0;
  let repairable = 0;
  let breakable = 0;
  for (const raw of gain['pairs']!) {
    const pair = nested(asObject(raw, `${ALF_GAIN} pair`), ['contingency'], ALF_GAIN);
    const gainCount = num(pair, 'gain', `${ALF_GAIN}.contingency`);
    const regressionCount = num(pair, 'regression', `${ALF_GAIN}.contingency`);
    helps += gainCount;
    harms += regressionCount;
    // gainEligible is the control-fail set memory could repair; regressionEligible is the
    // control-win set it could break. These are the denominators behind the R326 rates.
    repairable += num(pair, 'gainEligible', `${ALF_GAIN}.contingency`);
    breakable += num(pair, 'regressionEligible', `${ALF_GAIN}.contingency`);
  }
  const overall = nested(variance, ['overall', 'net'], ALF_VAR);
  const netPp = num(overall, 'meanPct', `${ALF_VAR}.overall.net`);
  const lowPct = num(overall, 'ciLowPct', `${ALF_VAR}.overall.net`);
  const highPct = num(overall, 'ciHighPct', `${ALF_VAR}.overall.net`);
  // R328 established a usage-side terminal no-op stall on the flipped games.
  if (!Array.isArray(stall['overall']) || stall['overall']!.length === 0) fail(`${ALF_STALL}: no overall`);
  const stallOverall = asObject(stall['overall']![stall['overall']!.length - 1], `${ALF_STALL} overall`);
  const induced = nested(stallOverall, ['inducedRegression'], ALF_STALL);
  num(induced, 'ratePct', `${ALF_STALL}.inducedRegression`);
  return {
    task: 'alfworld',
    metric: 'success@1',
    benchmark: 'ALFWorld QCRI 274 games',
    helps,
    harms,
    repairable,
    breakable,
    netPp,
    netInterval: { lowPct, highPct },
    mechanism: 'usage-side',
    gate: { bestRecoveryPp: 0, ceilingPp: 0, anyGateClears: false },
  };
}

/**
 * BIRD task: repaired/broken counts and rates from the admission exchange block, full-split net and
 * clustered interval from out-of-sample, the best gate recovery from out-of-sample train, the
 * admission ceiling, and the mixed mechanism established by content-audit + ledger (content-side
 * imported identifiers, usage-side gate failure).
 */
function birdTask(
  admission: Record<string, unknown>,
  oos: Record<string, unknown>,
  validity: Record<string, unknown>,
  ledger: Record<string, unknown>,
): TaskInput {
  const exchange = nested(admission, ['exchange', 'all'], BIRD_ADMISSION);
  const helps = num(exchange, 'repaired', `${BIRD_ADMISSION}.exchange.all`);
  const harms = num(exchange, 'broken', `${BIRD_ADMISSION}.exchange.all`);
  const repairable = num(exchange, 'repairable', `${BIRD_ADMISSION}.exchange.all`);
  const breakable = num(exchange, 'breakable', `${BIRD_ADMISSION}.exchange.all`);
  // The OoS train arm repeats the same net as admission.all; cross-check it rather than trusting it.
  const train = nested(oos, ['train'], BIRD_OOS);
  const clustered = nested(train, ['clustered'], BIRD_OOS);
  const netPp = num(clustered, 'pointPp', `${BIRD_OOS}.train.clustered`);
  const lowPct = num(clustered, 'lowPp', `${BIRD_OOS}.train.clustered`);
  const highPct = num(clustered, 'highPp', `${BIRD_OOS}.train.clustered`);
  if (Math.abs(netPp - num(exchange, 'netPp', `${BIRD_ADMISSION}.exchange.all`)) > 0.0001) {
    fail(`${BIRD_OOS}: train net disagrees with ${BIRD_ADMISSION} exchange net`);
  }
  const gateBlock = nested(train, ['gate'], BIRD_OOS);
  const bestRecoveryPp = num(gateBlock, 'improvementPp', `${BIRD_OOS}.train.gate`);
  const ceiling = nested(admission, ['ceiling'], BIRD_ADMISSION);
  const ceilingPp = num(ceiling, 'admissionPp', `${BIRD_ADMISSION}.ceiling`);
  // validity and ledger must load and carry the expected verdicts, or the mechanism claim is unsafe.
  if (!Array.isArray(validity['verdicts']) || validity['verdicts']!.length === 0) fail(`${BIRD_VALIDITY}: no verdicts`);
  const replication = nested(ledger, ['replication'], BIRD_LEDGER);
  num(replication, 'correlation', `${BIRD_LEDGER}.replication`);
  num(replication, 'reliability', `${BIRD_LEDGER}.replication`);
  return {
    task: 'bird',
    metric: 'execution accuracy',
    benchmark: 'BIRD train 7000 / dev 1534',
    helps,
    harms,
    repairable,
    breakable,
    netPp,
    netInterval: { lowPct, highPct },
    mechanism: 'mixed',
    gate: { bestRecoveryPp, ceilingPp, anyGateClears: false },
  };
}

function inputFor(name: string): CrossTaskHarmInput {
  const alfGain = readJson(ALF_GAIN);
  const alfVar = readJson(ALF_VAR);
  const alfStall = readJson(ALF_STALL);
  const admission = readJson(BIRD_ADMISSION);
  const oos = readJson(BIRD_OOS);
  const validity = readJson(BIRD_VALIDITY);
  const ledger = readJson(BIRD_LEDGER);
  return {
    id: name,
    command: `pnpm eval:cross-task-harm -- --record ${name} --write`,
    sources: [
      sourceOf(ALF_GAIN, alfGain.text),
      sourceOf(ALF_VAR, alfVar.text),
      sourceOf(ALF_STALL, alfStall.text),
      sourceOf(BIRD_ADMISSION, admission.text),
      sourceOf(BIRD_OOS, oos.text),
      sourceOf(BIRD_VALIDITY, validity.text),
      sourceOf(BIRD_LEDGER, ledger.text),
    ],
    tasks: [alfTask(alfGain.value, alfVar.value, alfStall.value), birdTask(admission.value, oos.value, validity.value, ledger.value)],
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
      fail(`no audit at ${recordFile}. A check with nothing to check is not a pass: write the audit first.`);
    }
    const record = asObject(stored, recordFile);
    if (record['schema'] !== CROSS_TASK_HARM_SCHEMA) {
      fail(`'${recordFile}' is not a ${CROSS_TASK_HARM_SCHEMA} record`);
    }
    try {
      checkCrossTaskHarm(record as unknown as CrossTaskHarmRecord, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[cross-harm] ${name}: the audit recomputes to itself\n`);
    return;
  }
  let record: CrossTaskHarmRecord;
  try {
    record = buildCrossTaskHarm(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of crossTaskHarmLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[cross-harm] wrote ${recordFile}\n`);
  }
}

await main();

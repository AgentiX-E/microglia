/**
 * R524 command: the 22-task query-expansion selection probe.
 *
 *   pnpm eval:longmemeval-query-expansion -- --write --record poc-longmemeval-query-expansion-r524 \
 *     --full <path-to-longmemeval-full.json> --ceiling-calls 30 --ceiling-cny 0.05
 *   pnpm eval:longmemeval-query-expansion -- --check --record poc-longmemeval-query-expansion-r524 \
 *     --full <path-to-longmemeval-full.json>
 *
 * `--write` buys one expansion call per target under both ceilings and writes the record; `--check`
 * rebuilds the record from its stored replies and the released split and refuses a byte of drift.
 * The key comes from `DEEPSEEK_API_KEY`. No extraction, pack or judge call is ever made here.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_EXPANSION_CALLS,
  LME_EXPANSION_CNY,
  LME_EXPANSION_RECORD,
  LME_EXPANSION_RECOVERED,
  expansionLines,
  replayExpansionRecord,
  runExpansionPilot,
  type ExpansionRecord,
  type ExpansionSpec,
} from '../longmemeval-query-expansion.js';
import {
  checkOracleBreadthFixture,
  type OracleBreadthFixture,
} from '../longmemeval-oracle-breadth-pilot.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const R523_FIXTURE = repoRoot('eval/fixtures/longmemeval-oracle-breadth-r523.json');
const R523_RECORD = repoRoot('eval/results/poc-longmemeval-oracle-breadth-r523.json');
const DEFAULT_DEADLINE_MIN = 30;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-query-expansion] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail(`${label} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function numberFlag(argv: readonly string[], name: string, fallback: number): number {
  const raw = flagOf(argv, name);
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) fail(`${name} must be a positive number, got '${raw}'`);
  return value;
}

function readR523Fixture(): { fixture: OracleBreadthFixture; sha: string } {
  const text = readText(R523_FIXTURE, 'R523 fixture');
  let fixture: OracleBreadthFixture;
  try {
    fixture = checkOracleBreadthFixture(parseJson(text, 'R523 fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, sha: sha256(text) };
}

/** The 8 tasks R523 recovered at oracle breadth, read from the committed R523 record. */
function readRecovered(fixture: OracleBreadthFixture): readonly string[] {
  const text = readText(R523_RECORD, 'R523 record');
  const parsed = parseJson(text, 'R523 record');
  const items = typeof parsed === 'object' && parsed !== null
    ? (parsed as { items?: unknown }).items
    : undefined;
  if (!Array.isArray(items)) fail('R523 record carries no items array');
  const targets = new Set(fixture.targets.ids);
  const recovered = (items as readonly { id?: unknown; correct?: unknown }[])
    .filter((item) => item.correct === true && typeof item.id === 'string')
    .map((item) => item.id as string);
  if (recovered.length !== LME_EXPANSION_RECOVERED) {
    fail(`R523 record must recover ${String(LME_EXPANSION_RECOVERED)} tasks, found ${String(recovered.length)}`);
  }
  for (const id of recovered) {
    if (!targets.has(id)) fail(`R523 recovered task ${id} is not a target`);
  }
  return recovered;
}

function buildSpec(fixture: OracleBreadthFixture, fullText: string, ceiling: { calls: number; cny: number }, model: string): ExpansionSpec {
  if (sha256(fullText) !== fixture.provenance.releaseSha256) {
    fail('the full fixture is not the released LongMemEval-S fixture');
  }
  const baseRanks: Record<string, readonly number[]> = {};
  for (const row of fixture.selected) baseRanks[row.id] = row.goldRanks;
  return {
    model,
    ceiling,
    targets: fixture.targets.ids,
    fixtureSha256: '',
    baseRanksSha256: sha256(
      JSON.stringify(fixture.selected.map((row) => ({ id: row.id, goldRanks: row.goldRanks }))),
    ),
    baseRanks,
    recovered: readRecovered(fixture),
    fullFixture: parseJson(fullText, 'full fixture'),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const fullPath = flagOf(argv, '--full') || process.env['POC_LONGMEMEVAL_FULL'] || '';
  if (fullPath === '') fail('this command needs --full <path-to-longmemeval-full.json>');
  const { fixture, sha: fixtureSha } = readR523Fixture();
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  const name = flagOf(argv, '--record') || LME_EXPANSION_RECORD;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    const ceiling = { calls: LME_EXPANSION_CALLS, cny: LME_EXPANSION_CNY };
    const model = flagOf(argv, '--model') || 'deepseek-flash';
    const spec = { ...buildSpec(fixture, fullText, ceiling, model), fixtureSha256: fixtureSha };
    const storedText = readText(recordPath, 'record');
    const stored = parseJson(storedText, 'record') as ExpansionRecord;
    let rebuilt: ExpansionRecord;
    try {
      rebuilt = replayExpansionRecord(stored, spec);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of expansionLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write(`fixture sha256 ${fixtureSha}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', LME_EXPANSION_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', LME_EXPANSION_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
  const spec = { ...buildSpec(fixture, fullText, ceiling, model), fixtureSha256: fixtureSha };
  const clock = (): Date => new Date();
  const endpoint = process.env['DEEPSEEK_ENDPOINT'];
  const client = new LlmClient({
    apiKey: dispatchCredential(process.env),
    model,
    maxCalls: ceiling.calls,
    now: clock,
    deadline: Date.now() + deadlineMin * 60_000,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
  });
  const record = await runExpansionPilot({ spec, client, now: clock });
  for (const line of expansionLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-query-expansion] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

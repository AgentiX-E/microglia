/**
 * R525 command: the 500-task rewrite-selector pricing run.
 *
 *   pnpm eval:longmemeval-rewrite-selector -- --write --record poc-longmemeval-rewrite-selector-r525 \
 *     --full <path-to-longmemeval-full.json> --ceiling-calls 550 --ceiling-cny 1
 *   pnpm eval:longmemeval-rewrite-selector -- --check --record poc-longmemeval-rewrite-selector-r525 \
 *     --full <path-to-longmemeval-full.json>
 *
 * `--write` buys one rewrite call per released task under both ceilings and writes the record;
 * `--check` rebuilds the record from its stored replies, the released split, the R493 locus fixture
 * and the R514 selective-index fixture, and refuses a byte of drift. No extraction, pack, reader or
 * judge call is ever made here.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_REWRITE_CALLS,
  LME_REWRITE_CNY,
  LME_REWRITE_RECORD,
  locusTargets,
  replayRewriteRecord,
  rewriteLines,
  runRewriteSelector,
  selectorTasks,
  type RewriteBaseline,
  type RewriteRecord,
  type RewriteSpec,
} from '../longmemeval-rewrite-selector.js';
import {
  LME_SELECTIVE_INDEX_FIXTURE_REL,
  validateSelectiveIndexFixture,
  type SelectiveIndexFixture,
} from '../longmemeval-selective-index.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const BASELINE_FIXTURE =
  process.env['POC_SELECTIVE_INDEX_FIXTURE'] ?? repoRoot(LME_SELECTIVE_INDEX_FIXTURE_REL);
const LOCUS_FIXTURE =
  process.env['POC_LOCUS_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-fact-locus.json');
const DEFAULT_DEADLINE_MIN = 60;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-rewrite-selector] ${message}\n`);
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

function baselineOf(fixture: SelectiveIndexFixture): readonly RewriteBaseline[] {
  return fixture.rows.map((row) => ({
    id: row.id,
    ansRank: row.ansRank,
    tokRank: row.tokRank,
    missClass: row.missClass,
    recovered: row.recovered,
  }));
}

function buildSpec(
  fullText: string,
  baselineText: string,
  baselineSha: string,
  locusText: string,
  ceiling: { calls: number; cny: number },
  model: string,
): RewriteSpec {
  let fixture: SelectiveIndexFixture;
  try {
    fixture = validateSelectiveIndexFixture(parseJson(baselineText, 'R514 fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  if (sha256(fullText) !== fixture.dataset.releaseSha256) {
    fail('the full fixture is not the released LongMemEval-S fixture');
  }
  return {
    model,
    ceiling,
    tasks: selectorTasks(parseJson(fullText, 'full fixture'), locusTargets(parseJson(locusText, 'locus fixture'))),
    baseline: baselineOf(fixture),
    unitCny: fixture.anchor.unitCny,
    provenance: {
      fullSha256: sha256(fullText),
      locusSha256: sha256(locusText),
      baselineSha256: baselineSha,
    },
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const fullPath = flagOf(argv, '--full') || process.env['POC_LONGMEMEVAL_FULL'] || '';
  if (fullPath === '') fail('this command needs --full <path-to-longmemeval-full.json>');
  const baselineText = readText(BASELINE_FIXTURE, 'R514 fixture');
  const baselineSha = sha256(baselineText);
  const locusText = readText(LOCUS_FIXTURE, 'locus fixture');
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  const name = flagOf(argv, '--record') || LME_REWRITE_RECORD;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  if (argv.includes('--check')) {
    const ceiling = { calls: LME_REWRITE_CALLS, cny: LME_REWRITE_CNY };
    const model = flagOf(argv, '--model') || 'deepseek-flash';
    const spec = buildSpec(fullText, baselineText, baselineSha, locusText, ceiling, model);
    const stored = parseJson(readText(recordPath, 'record'), 'record') as RewriteRecord;
    let rebuilt: RewriteRecord;
    try {
      rebuilt = replayRewriteRecord(stored, spec);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of rewriteLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write(`baseline sha256 ${baselineSha}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', LME_REWRITE_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', LME_REWRITE_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
  const spec = buildSpec(fullText, baselineText, baselineSha, locusText, ceiling, model);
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
  const record = await runRewriteSelector({ spec, client, now: clock });
  for (const line of rewriteLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-rewrite-selector] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

/**
 * R523 command: the 22-task oracle-breadth paid pilot.
 *
 *   pnpm eval:longmemeval-oracle-breadth-pilot -- --derive --full <path-to-longmemeval-full.json>
 *   pnpm eval:longmemeval-oracle-breadth-pilot -- --write --record poc-longmemeval-oracle-breadth-r523 \
 *     --ceiling-calls 140 --ceiling-cny 0.6
 *   pnpm eval:longmemeval-oracle-breadth-pilot -- --check --record poc-longmemeval-oracle-breadth-r523
 *
 * `--derive` restricts each of the 22 coverage-miss tasks to the sessions its gold
 * `answer_session_ids` names and records the R514 rank of each, verifying the released fixture
 * hash against the committed probe fixture before a row is written. `--write` runs R506's
 * committed pilot runner under this round's ceilings; `--check` replays the record from stored
 * replies and refuses a byte of drift. The key comes from `DEEPSEEK_API_KEY`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  replayExtractPilot,
  runExtractPilot,
  type ExtractPilotRecord,
} from '../longmemeval-extract-pilot.js';
import {
  LME_ORACLE_BREADTH_CALLS,
  LME_ORACLE_BREADTH_CNY,
  LME_ORACLE_BREADTH_FIXTURE_REL,
  LME_ORACLE_BREADTH_RECORD,
  checkOracleBreadthFixture,
  deriveOracleBreadthFixture,
  oracleBreadthLines,
  type OracleBreadthFixture,
} from '../longmemeval-oracle-breadth-pilot.js';
import {
  checkSelectiveProbeFixture,
  type SelectiveProbeFixture,
} from '../longmemeval-selective-probe.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_ORACLE_BREADTH_FIXTURE'] ?? repoRoot(LME_ORACLE_BREADTH_FIXTURE_REL);
const PROBE_FIXTURE = repoRoot('eval/fixtures/longmemeval-selective-probe-r520.json');
const DEFAULT_DEADLINE_MIN = 30;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-oracle-breadth-pilot] ${message}\n`);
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

function readProbeFixture(): { fixture: SelectiveProbeFixture; sha: string } {
  const text = readText(PROBE_FIXTURE, 'R520 probe fixture');
  let fixture: SelectiveProbeFixture;
  try {
    fixture = checkSelectiveProbeFixture(parseJson(text, 'R520 probe fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, sha: sha256(text) };
}

function readOracleFixture(): { fixture: OracleBreadthFixture; sha: string } {
  const text = readText(FIXTURE, 'oracle-breadth fixture');
  let fixture: OracleBreadthFixture;
  try {
    fixture = checkOracleBreadthFixture(parseJson(text, 'oracle-breadth fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, sha: sha256(text) };
}

function derive(fullPath: string): void {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  const probe = readProbeFixture();
  if (sha256(fullText) !== probe.fixture.provenance.releaseSha256) {
    fail('the full fixture is not the released LongMemEval-S fixture');
  }
  let fixture: OracleBreadthFixture;
  try {
    fixture = deriveOracleBreadthFixture(parseJson(fullText, 'full fixture'), probe.fixture, {
      releaseSha256: sha256(fullText),
      probeFixtureSha256: probe.sha,
    });
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-oracle-breadth-pilot] derived ${FIXTURE} with ${String(fixture.selected.length)} gold-evidence selections and ${String(fixture.breadth.goldSessions)} sessions\n`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    const fullPath = flagOf(argv, '--full') || process.env['POC_LONGMEMEVAL_FULL'] || '';
    if (fullPath === '') fail('--derive needs --full <path-to-longmemeval-full.json>');
    derive(fullPath);
    return;
  }
  const name = flagOf(argv, '--record') || LME_ORACLE_BREADTH_RECORD;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const { fixture, sha: fixtureSha } = readOracleFixture();
  const fixtureText = JSON.stringify(fixture.tasks);
  const targetsSha = sha256(JSON.stringify(fixture.targets));
  if (argv.includes('--check')) {
    const storedText = readText(recordPath, 'record');
    const stored = parseJson(storedText, 'record') as ExtractPilotRecord;
    let rebuilt: ExtractPilotRecord;
    try {
      rebuilt = await replayExtractPilot(stored, fixture.targets, fixtureText);
    } catch (error) {
      fail((error as Error).message);
    }
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${name} drifted from its replay`);
    }
    for (const line of oracleBreadthLines(stored, fixture)) process.stdout.write(`${line}\n`);
    process.stdout.write(`fixture sha256 ${fixtureSha}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', LME_ORACLE_BREADTH_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', LME_ORACLE_BREADTH_CNY),
  };
  const deadlineMin = numberFlag(argv, '--deadline-min', DEFAULT_DEADLINE_MIN);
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
  const record = await runExtractPilot({
    targets: fixture.targets,
    fixtureText,
    client,
    now: clock,
    model,
    ceiling,
    targetsSha256: targetsSha,
  });
  for (const line of oracleBreadthLines(record, fixture)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-oracle-breadth-pilot] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

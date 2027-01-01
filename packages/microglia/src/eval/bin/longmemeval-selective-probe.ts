/**
 * R520 arm B command: the 22-task paid probe of R514's k=1 lexical selector.
 *
 *   pnpm eval:longmemeval-selective-probe -- --derive --full <path-to-longmemeval-full.json>
 *   pnpm eval:longmemeval-selective-probe -- --write --record poc-longmemeval-selective-probe-r520 \
 *     --ceiling-calls 80 --ceiling-cny 0.5
 *   pnpm eval:longmemeval-selective-probe -- --check --record poc-longmemeval-selective-probe-r520
 *
 * `--derive` restricts each of the 22 coverage-miss tasks to its single top-ranked session and
 * verifies every selected statement hashes to one of R506's measured extraction prompts. `--write`
 * runs R506's committed pilot runner under the probe's tighter ceilings; `--check` replays the
 * record from stored replies and refuses a byte of drift. The key comes from `DEEPSEEK_API_KEY`.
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
  LME_SELECTIVE_PROBE_CALLS,
  LME_SELECTIVE_PROBE_CNY,
  LME_SELECTIVE_PROBE_FIXTURE_REL,
  LME_SELECTIVE_PROBE_RECORD,
  checkSelectiveProbeFixture,
  deriveSelectiveProbeFixture,
  selectiveProbeLines,
  type SelectiveProbeFixture,
} from '../longmemeval-selective-probe.js';
import { dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_SELECTIVE_PROBE_FIXTURE'] ?? repoRoot(LME_SELECTIVE_PROBE_FIXTURE_REL);
const INDEX_FIXTURE = repoRoot('eval/fixtures/longmemeval-selective-index-r514.json');
const PILOT_RECORD = repoRoot('eval/results/poc-longmemeval-extract-pilot-r506.json');
const LEDGER_FIXTURE = repoRoot('eval/fixtures/longmemeval-residual-ledger.json');
const DEFAULT_DEADLINE_MIN = 30;

function fail(message: string): never {
  process.stderr.write(`[longmemeval-selective-probe] ${message}\n`);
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

function readProbeFixture(): { fixture: SelectiveProbeFixture; text: string; sha: string } {
  const text = readText(FIXTURE, 'selective probe fixture');
  const sha = sha256(text);
  let fixture: SelectiveProbeFixture;
  try {
    fixture = checkSelectiveProbeFixture(parseJson(text, 'selective probe fixture'));
  } catch (error) {
    fail((error as Error).message);
  }
  return { fixture, text, sha };
}

function derive(fullPath: string): void {
  const fullText = readText(fullPath, 'full LongMemEval-S fixture');
  const indexText = readText(INDEX_FIXTURE, 'R514 selective index fixture');
  const pilotText = readText(PILOT_RECORD, 'R506 extract pilot record');
  const ledgerText = readText(LEDGER_FIXTURE, 'R502 residual ledger fixture');
  const index = parseJson(indexText, 'R514 selective index fixture');
  const pilot = parseJson(pilotText, 'R506 extract pilot record');
  if (
    typeof index === 'object' &&
    index !== null &&
    'dataset' in index &&
    typeof index.dataset === 'object' &&
    index.dataset !== null &&
    'releaseSha256' in index.dataset &&
    index.dataset.releaseSha256 !== sha256(fullText)
  ) {
    fail('the full fixture is not the released LongMemEval-S fixture this round was registered against');
  }
  let fixture: SelectiveProbeFixture;
  try {
    fixture = deriveSelectiveProbeFixture(parseJson(fullText, 'full fixture'), index, pilot, {
      releaseSha256: sha256(fullText),
      selectiveIndexSha256: sha256(indexText),
      extractPilotSha256: sha256(pilotText),
      residualLedgerSha256: sha256(ledgerText),
    });
  } catch (error) {
    fail((error as Error).message);
  }
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `[longmemeval-selective-probe] derived ${FIXTURE} with ${String(fixture.selected.length)} top-1 selections\n`,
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
  const name = flagOf(argv, '--record') || LME_SELECTIVE_PROBE_RECORD;
  const recordPath = join(RESULT_DIR, `${name}.json`);
  const { fixture, sha: fixtureSha } = readProbeFixture();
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
    for (const line of selectiveProbeLines(stored, fixture)) process.stdout.write(`${line}\n`);
    process.stdout.write(`fixture sha256 ${fixtureSha}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }
  const model = flagOf(argv, '--model') || 'deepseek-flash';
  const ceiling = {
    calls: numberFlag(argv, '--ceiling-calls', LME_SELECTIVE_PROBE_CALLS),
    cny: numberFlag(argv, '--ceiling-cny', LME_SELECTIVE_PROBE_CNY),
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
  for (const line of selectiveProbeLines(record, fixture)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-selective-probe] wrote ${recordPath}\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

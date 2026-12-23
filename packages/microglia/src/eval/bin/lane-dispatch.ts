/**
 * Lane dispatch command: a paid run for one judge or agent lane under a ceiling, or an offline
 * replay of a stored record.
 *
 *   pnpm eval:lane-dispatch -- --lane judgebench --ceiling-calls 24 --ceiling-cny 3 --record poc-lane-dispatch-judgebench-r381 --write
 *   pnpm eval:lane-dispatch -- --check --record poc-lane-dispatch-judgebench-r381
 *
 * The first form needs `DEEPSEEK_API_KEY` in the environment and refuses to start without it; the
 * second needs no key, no network and no model and replays every derived field from the stored
 * replies. Both print the same readback lines.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DISPATCH_CREDENTIAL_NAME,
  dispatchCredential,
} from '../memory-lane-dispatch.js';
import {
  LANE_DISPATCH_CALL_CEILING,
  LANE_DISPATCH_COST_CEILING_CNY,
  LANE_DISPATCH_MAX_TOKENS,
  dispatchLane,
  laneDispatchLaneOf,
  laneDispatchLines,
  replayLaneDispatch,
  type LaneDispatchLane,
  type LaneDispatchRecord,
} from '../lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import { FULL_FIXTURE_FILES, type FullFixtureLane } from '../lane-full-fixtures.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LANE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const FIXTURE_DIR =
  process.env['POC_LANE_FIXTURE_DIR'] ?? join(HERE, '../../../../../eval/fixtures/lanes');
const RECORD_NAME = 'poc-lane-dispatch-r381';

const FIXTURE_FILES: Readonly<Record<LaneDispatchLane, string>> = {
  judgebench: 'judgebench-sample.json',
  'rm-bench': 'rm-bench-sample.json',
  'swe-bench-pro-v2': 'swebench-pro-v2-sample.json',
  'tau2-interactive': 'tau2-interactive-sample.json',
};

function fail(message: string): never {
  process.stderr.write(`[lane-dispatch] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

type FixtureKind = 'sample' | 'full';

function fixtureKindOf(value: string): FixtureKind {
  if (value === '' || value === 'sample') return 'sample';
  if (value === 'full') return 'full';
  fail(`fixture must be sample or full, not ${value}`);
}

function fixtureFor(lane: LaneDispatchLane, kind: FixtureKind): string {
  const file = kind === 'full' ? FULL_FIXTURE_FILES[lane as FullFixtureLane] : FIXTURE_FILES[lane];
  return readText(join(FIXTURE_DIR, file), `${lane} fixture`);
}

function numberFlag(flag: (name: string) => string, name: string, fallback: number): number {
  const raw = flag(name);
  return raw === '' ? fallback : Number(raw);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const recordPath = join(RESULT_DIR, `${recordName}.json`);
  const fixtureKind = fixtureKindOf(flag('--fixture'));

  if (has('--check')) {
    const text = readText(recordPath, 'record');
    let stored: LaneDispatchRecord;
    try {
      stored = JSON.parse(text) as LaneDispatchRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    if (typeof stored.lane !== 'string') {
      fail(`record ${recordName} names no lane`);
    }
    const rebuilt = replayLaneDispatch(stored, fixtureFor(laneDispatchLaneOf(stored.lane), fixtureKind));
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${recordName} drifted from its replay`);
    }
    for (const line of laneDispatchLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }

  const lane = laneDispatchLaneOf(flag('--lane') || 'judgebench');
  const model = flag('--model') || 'deepseek-flash';
  const ceilingCalls = numberFlag(flag, '--ceiling-calls', LANE_DISPATCH_CALL_CEILING);
  const ceilingCny = numberFlag(flag, '--ceiling-cny', LANE_DISPATCH_COST_CEILING_CNY);
  const concurrency = numberFlag(flag, '--concurrency', 1);
  const rawLimit = flag('--limit');
  const limit = rawLimit === '' || rawLimit === '0' ? undefined : Number(rawLimit);
  const deadlineMin = numberFlag(flag, '--deadline-min', 10);
  const apiKey = dispatchCredential(process.env);
  const clock = (): Date => new Date();
  const endpoint = process.env['DEEPSEEK_ENDPOINT'];
  const client = new LlmClient({
    apiKey,
    model,
    maxCalls: ceilingCalls,
    now: clock,
    deadline: Date.now() + deadlineMin * 60_000,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
  });
  const record = await dispatchLane({
    lane,
    fixtureText: fixtureFor(lane, fixtureKind),
    client,
    now: clock,
    model,
    ceiling: { calls: ceilingCalls, cny: ceilingCny },
    concurrency,
    ...(limit === undefined ? {} : { limit }),
  });
  for (const line of laneDispatchLines(record)) process.stdout.write(`${line}\n`);
  process.stdout.write(
    `[lane-dispatch] source=${DISPATCH_CREDENTIAL_NAME} maxTokens=${String(LANE_DISPATCH_MAX_TOKENS)}\n`,
  );
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${recordName}.json\n`);
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

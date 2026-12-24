/**
 * Memory lane dispatch command: a paid run under a ceiling, or an offline replay of a stored record.
 *
 *   pnpm eval:memory-lane-dispatch -- --lane longmemeval-s --model deepseek-flash --ceiling-calls 24 --ceiling-cny 3 --record poc-memory-lane-dispatch-r376 --write
 *   pnpm eval:memory-lane-dispatch -- --check --record poc-memory-lane-dispatch-r376
 *
 * The first form needs `DEEPSEEK_API_KEY` in the environment and refuses to start without it; the
 * second needs no key, no network and no model and replays every derived field from the stored
 * replies. Both print the same readback lines. `--memory` takes `none` (the default empty-pack
 * baseline), `cortex` (the R377 arm) or one of the named presets in `CORTEX_ARM_PRESETS` (for example
 * `cortex-notes-session-stem`). `--read-policy` takes `none` (default) or `premise-rescue` (the staged
 * LoCoMo check wired in R413, concurrency 1, no judge). Any memory arm requires `CORTEX_STORAGE_DIST` pointing at
 * cortex-storage's built sqlite module.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DISPATCH_CREDENTIAL_NAME,
  MEMORY_LANE_ANSWER_MAX_TOKENS,
  MEMORY_LANE_CALL_CEILING,
  MEMORY_LANE_COST_CEILING_CNY,
  dispatchCredential,
  dispatchMemoryLane,
  memoryLaneDispatchLines,
  memoryLaneNameOf,
  readPolicyOf,
  replayMemoryLaneDispatch,
  type MemoryLaneDispatchRecord,
  type MemoryLaneName,
} from '../memory-lane-dispatch.js';
import { LONG_MEM_EVAL_LANE } from '../memory-lane-adapters.js';
import {
  cortexArmNeedsEmbedding,
  openCortexLaneArm,
  openCortexLaneStorage,
} from '../memory-lane-cortex-arm.js';
import { MEMORY_LANE_EMBEDDING_CEILING_CNY } from '../memory-lane-dispatch.js';
import { createBudgetedEmbedder } from '../memory-lane-embedder.js';
import { memoryArmChoiceForLane } from '../memory-lane-defaults.js';
import { LlmClient } from '../model-client.js';
import { embed, embeddingMeter, zhipuEmbeddingModel } from './lib.js';
import { FULL_FIXTURE_FILES, type FullFixtureLane } from '../lane-full-fixtures.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LANE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const LONGMEM_FIXTURE =
  process.env['POC_LONGMEM_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/longmemeval-oracle-sample.json');
const LOCOMO_FIXTURE =
  process.env['POC_LOCOMO_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/locomo-sample.json');
const RECORD_NAME = 'poc-memory-lane-dispatch-r376';
const FIXTURE_DIR = process.env['POC_FIXTURE_DIR'] ?? join(HERE, '../../../../../eval/fixtures/lanes');

function fail(message: string): never {
  process.stderr.write(`[memory-lane-dispatch] ${message}\n`);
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

function fixtureFor(lane: MemoryLaneName, kind: FixtureKind, dir: string): string {
  const override = lane === LONG_MEM_EVAL_LANE ? LONGMEM_FIXTURE : LOCOMO_FIXTURE;
  const envName = lane === LONG_MEM_EVAL_LANE ? 'POC_LONGMEM_FIXTURE' : 'POC_LOCOMO_FIXTURE';
  if ((process.env[envName] ?? '').trim() !== '') return readText(override, `${lane} fixture`);
  const file =
    kind === 'full'
      ? FULL_FIXTURE_FILES[lane as FullFixtureLane]
      : lane === LONG_MEM_EVAL_LANE
        ? 'longmemeval-oracle-sample.json'
        : 'locomo-sample.json';
  return readText(join(dir, file), `${lane} fixture`);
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
  const fixtureDir = flag('--fixture-dir') || FIXTURE_DIR;

  if (has('--check')) {
    const text = readText(recordPath, 'record');
    let stored: MemoryLaneDispatchRecord;
    try {
      stored = JSON.parse(text) as MemoryLaneDispatchRecord;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    if (typeof stored.lane !== 'string') {
      fail(`record ${recordName} names no lane`);
    }
    const rebuilt = replayMemoryLaneDispatch(stored, fixtureFor(memoryLaneNameOf(stored.lane), fixtureKind, fixtureDir));
    if (JSON.stringify(stored) !== JSON.stringify(rebuilt)) {
      fail(`record ${recordName} drifted from its replay`);
    }
    for (const line of memoryLaneDispatchLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte replay: ok\n');
    return;
  }

  const lane = memoryLaneNameOf(flag('--lane') || LONG_MEM_EVAL_LANE);
  const model = flag('--model') || 'deepseek-flash';
  const judge = has('--judge');
  const ceilingCalls = numberFlag(flag, '--ceiling-calls', MEMORY_LANE_CALL_CEILING);
  const ceilingCny = numberFlag(flag, '--ceiling-cny', MEMORY_LANE_COST_CEILING_CNY);
  const concurrency = numberFlag(flag, '--concurrency', 1);
  const rawLimit = flag('--limit');
  const limit = rawLimit === '' || rawLimit === '0' ? undefined : Number(rawLimit);
  const rawOffset = flag('--offset');
  const offset = rawOffset === '' || rawOffset === '0' ? undefined : Number(rawOffset);
  const rawStride = flag('--stride');
  const stride = rawStride === '' || rawStride === '1' ? undefined : Number(rawStride);
  const deadlineMin = numberFlag(flag, '--deadline-min', 10);
  const readPolicy = readPolicyOf(flag('--read-policy'));
  const memory = memoryArmChoiceForLane(flag('--memory'), lane);
  const memoryName = typeof memory === 'string' ? memory : memory.name;
  const embeddingCeilingCny = numberFlag(
    flag,
    '--embedding-ceiling-cny',
    MEMORY_LANE_EMBEDDING_CEILING_CNY,
  );
  let budgeted: ReturnType<typeof createBudgetedEmbedder> | undefined;
  if (cortexArmNeedsEmbedding(memoryName)) {
    if ((process.env['ZHIPU_API_KEY'] ?? '').trim() === '') {
      fail(`memory arm ${memoryName} requires ZHIPU_API_KEY for its semantic retrieval`);
    }
    budgeted = createBudgetedEmbedder({
      model: zhipuEmbeddingModel(),
      embed,
      meter: embeddingMeter,
      ceilingCny: embeddingCeilingCny,
    });
  }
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
  const arm =
    memory === 'none'
      ? undefined
      : await openCortexLaneArm({
          storage: await openCortexLaneStorage(process.env),
          preset: memory,
          ...(budgeted === undefined ? {} : { embedder: budgeted.embedder }),
        });
  try {
    const record = await dispatchMemoryLane({
      lane,
      fixtureText: fixtureFor(lane, fixtureKind, fixtureDir),
      client,
      now: clock,
      model,
      judge,
      ceiling: {
        calls: ceilingCalls,
        cny: ceilingCny,
        ...(budgeted === undefined ? {} : { embeddingCny: embeddingCeilingCny }),
      },
      ...(limit === undefined ? {} : { limit }),
      ...(offset === undefined ? {} : { offset }),
      ...(stride === undefined ? {} : { stride }),
      concurrency,
      ...(readPolicy === undefined ? {} : { readPolicy }),
      ...(arm === undefined ? {} : { arm }),
      ...(budgeted === undefined ? {} : { embedding: budgeted.usage }),
    });
    for (const line of memoryLaneDispatchLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write(
      `[memory-lane-dispatch] source=${DISPATCH_CREDENTIAL_NAME} maxTokens=${String(MEMORY_LANE_ANSWER_MAX_TOKENS)}\n`,
    );
    if (has('--write')) {
      mkdirSync(RESULT_DIR, { recursive: true });
      writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
      process.stdout.write(`wrote ${recordName}.json\n`);
    }
  } finally {
    if (arm !== undefined) await arm.close();
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

/**
 * R499 repair command: the ten committed LongMemEval-S records plus the full fixture in, one
 * replayable judge-tail-repair record out.
 *
 *   pnpm eval:judge-tail-repair -- --run --full-fixture /path/to/longmemeval-full.json --write
 *   pnpm eval:judge-tail-repair -- --check --record poc-judge-tail-repair-r499
 *
 * `--run` needs `DEEPSEEK_API_KEY` and refuses to start without it. It rebuilds every planned
 * judge prompt from the full fixture and the stored candidate answer, refuses the run before the
 * first call if any rebuilt prompt's sha256 differs from the stored `judge.promptSha256`, and then
 * sends each planned prompt under both repair methods inside the call and cost ceilings. `--check`
 * needs no key, no network and no model: it replays the record from its stored replies, usage and
 * band and compares bytes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bandOf, billOf } from '../cost.js';
import {
  JUDGE_REPAIR_CONFIG,
  JUDGE_REPAIR_SCHEMA,
  REPAIR_METHODS,
  REPAIR_METHOD_MAX_TOKENS,
  REPAIR_METHOD_THINKING,
  buildJudgeTailRepair,
  judgeRepairLines,
  planJudgeTailRepair,
  promptSha256,
  replayJudgeTailRepair,
  type JudgeTailRepairRecord,
  type RepairArmRecord,
  type RepairItemInput,
  type RepairMethod,
  type RepairSource,
} from '../judge-tail-repair.js';
import { CNY_PER_USD, worstCaseCallCny } from '../memory-lane-dispatch.js';
import { longMemEvalJudgePrompt, longMemEvalTasks } from '../memory-lane-adapters.js';
import { LlmClient } from '../model-client.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_JUDGE_REPAIR_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const RECORD_NAME = 'poc-judge-tail-repair-r499';
const MODEL = 'deepseek-flash';
const PRIMARY_ID = 'r496-window';
const TREATMENT_ID = 'r496-budget32k';
const DEFAULT_FULL_FIXTURE = join(
  process.env['POC_FIXTURE_DIR'] ?? repoRoot('eval/fixtures/lanes'),
  'longmemeval-full.json',
);

/** The ten committed 500-task LongMemEval-S arms, in the R498 order. */
const ARMS: readonly { readonly id: string; readonly file: string }[] = [
  { id: 'r391-window', file: 'poc-memory-lane-full-lme-window-r391.json' },
  { id: 'r394-hybrid', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'r395-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'r397-tail', file: 'poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'r407-hybrid-polarity', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'r410-validity', file: 'poc-memory-lane-full-lme-polarity-validity-r410.json' },
  { id: 'r486-window', file: 'poc-memory-lane-full-lme-window-r486.json' },
  { id: 'r486-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r486.json' },
  { id: PRIMARY_ID, file: 'poc-memory-lane-full-lme-window-r496.json' },
  { id: TREATMENT_ID, file: 'poc-memory-lane-full-lme-window-budget32k-r496.json' },
];

type LaneItem = {
  readonly id: string;
  readonly parsed: boolean;
  readonly judgeVerdict: string;
  readonly answer: { readonly reply: string };
  readonly judge?: {
    readonly reply: string;
    readonly usage: { readonly completionTokens: number };
    readonly promptSha256: string;
  };
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly items: readonly LaneItem[];
};

function fail(message: string): never {
  process.stderr.write(`[judge-tail-repair] ${message}\n`);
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

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function numberFlag(value: string, name: string, fallback: number): number {
  if (!Number.isFinite(Number(value)) || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) fail(`${name} must be a non-negative number`);
  return parsed;
}

function verdictOf(value: string): 'yes' | 'no' | 'unparsed' {
  return value === 'yes' || value === 'no' ? value : 'unparsed';
}

function sourceOf(entry: { readonly id: string; readonly file: string }, workdir: string): RepairSource {
  const text = readText(join(workdir, 'eval/results', entry.file), `record ${entry.file}`);
  const record = parseJson(text, entry.file) as LaneRecord;
  if (record.schema !== 'microglia.memory-lane-dispatch/1' || record.lane !== 'longmemeval-s') {
    fail(`${entry.file} is not a longmemeval-s dispatch record`);
  }
  const items = record.items.map((item) => ({
    id: item.id,
    parsed: item.parsed === true,
    judgeVerdict: verdictOf(item.judgeVerdict),
    judgeReply: item.judge?.reply ?? '',
    judgeCompletionTokens: item.judge?.usage.completionTokens ?? 0,
    judgePromptSha256: item.judge?.promptSha256 ?? '',
    candidate: typeof item.answer.reply === 'string' ? item.answer.reply.trim() : '',
  }));
  return {
    id: entry.id,
    arm: record.arm,
    record: `eval/results/${entry.file}`,
    tasks: items.length,
    storedYes: items.filter((item) => item.judgeVerdict === 'yes').length,
    items,
  };
}

function armRecordOf(source: RepairSource, plan: readonly { readonly arm: string; readonly kind: string }[]): RepairArmRecord {
  const mine = plan.filter((planned) => planned.arm === source.id);
  return {
    id: source.id,
    arm: source.arm,
    record: source.record,
    tasks: source.tasks,
    storedYes: source.storedYes,
    tails: mine.filter((planned) => planned.kind === 'tail').length,
    controls: mine.filter((planned) => planned.kind === 'control').length,
  };
}

async function runRepair(argv: readonly string[]): Promise<void> {
  const apiKey = process.env['DEEPSEEK_API_KEY'] ?? '';
  if (apiKey === '') fail('DEEPSEEK_API_KEY is required for a paid repair run');
  const workdir = repoRoot('.');
  const fullFixture = flagOf(argv, '--full-fixture') || DEFAULT_FULL_FIXTURE;
  const recordName = flagOf(argv, '--record') || RECORD_NAME;
  const ceiling = {
    calls: Math.trunc(numberFlag(flagOf(argv, '--ceiling-calls'), '--ceiling-calls', JUDGE_REPAIR_CONFIG.callsCeiling)),
    cny: numberFlag(flagOf(argv, '--ceiling-cny'), '--ceiling-cny', JUDGE_REPAIR_CONFIG.cnyCeiling),
  };
  const sources = ARMS.map((entry) => sourceOf(entry, workdir));
  let plan: ReturnType<typeof planJudgeTailRepair>;
  try {
    plan = planJudgeTailRepair(sources);
  } catch (error) {
    fail((error as Error).message);
  }
  const arms = sources.map((source) => armRecordOf(source, plan));
  const tasksDoc = parseJson(readText(fullFixture, 'full LongMemEval-S fixture'), 'full LongMemEval-S fixture');
  const tasks = new Map(longMemEvalTasks(tasksDoc).map((task) => [task.id, task]));
  const endpoint = process.env['DEEPSEEK_ENDPOINT'];
  const client = new LlmClient({
    apiKey,
    model: MODEL,
    maxCalls: ceiling.calls,
    now: () => new Date(),
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
  });
  const built = plan.map((planned) => {
    const task = tasks.get(planned.taskId);
    if (task === undefined) fail(`full fixture has no task ${planned.taskId}`);
    const prompt = longMemEvalJudgePrompt(task, { text: planned.candidate });
    if (promptSha256(prompt) !== planned.promptSha256) {
      fail(`rebuilt judge prompt for ${planned.taskId} does not match its stored sha256; refusing before any call`);
    }
    return { planned, prompt };
  });
  const items: RepairItemInput[] = [];
  let stop: JudgeTailRepairRecord['stop'] = 'completed';
  outer: for (const method of REPAIR_METHODS) {
    const maxTokens = REPAIR_METHOD_MAX_TOKENS[method];
    const thinking = REPAIR_METHOD_THINKING[method];
    for (const { planned, prompt } of built) {
      if (client.stats.calls + 1 > ceiling.calls) {
        stop = 'call-ceiling';
        break outer;
      }
      const spent = billOf(client.usage, MODEL).usd * CNY_PER_USD;
      if (spent + worstCaseCallCny(prompt.length, maxTokens, MODEL) > ceiling.cny) {
        stop = 'cost-ceiling';
        break outer;
      }
      const started = new Date();
      const reply = await client.chat(prompt, maxTokens, 0, thinking);
      items.push({
        arm: planned.arm,
        taskId: planned.taskId,
        kind: planned.kind,
        storedVerdict: planned.storedVerdict,
        method: method as RepairMethod,
        promptSha256: planned.promptSha256,
        reply: reply.text,
        usage: {
          promptTokens: reply.promptTokens,
          cachedTokens: reply.cachedTokens,
          completionTokens: reply.completionTokens,
        },
        band: bandOf(started),
        calls: reply.attempts,
      });
    }
  }
  let record: JudgeTailRepairRecord;
  try {
    record = buildJudgeTailRepair({
      model: MODEL,
      ceiling,
      stop,
      sources: arms,
      pair: { primary: PRIMARY_ID, treatment: TREATMENT_ID },
      items,
    });
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of judgeRepairLines(record)) process.stdout.write(`${line}\n`);
  try {
    replayJudgeTailRepair(record);
  } catch (error) {
    fail((error as Error).message);
  }
  const recordFile = join(RESULT_DIR, `${recordName}.json`);
  mkdirSync(dirname(recordFile), { recursive: true });
  writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  process.stdout.write(`[judge-tail-repair] wrote ${recordFile}\n`);
}

function checkRepair(argv: readonly string[]): void {
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  let stored: unknown;
  try {
    stored = JSON.parse(readFileSync(recordFile, 'utf8'));
  } catch {
    fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
  }
  const record = stored as JudgeTailRepairRecord;
  if (record.schema !== JUDGE_REPAIR_SCHEMA) {
    fail(`'${recordFile}' is not a ${JUDGE_REPAIR_SCHEMA} record`);
  }
  try {
    const rebuilt = replayJudgeTailRepair(record);
    for (const line of judgeRepairLines(rebuilt)) process.stdout.write(`${line}\n`);
  } catch (error) {
    fail((error as Error).message);
  }
  process.stdout.write(`[judge-tail-repair] ${name}: the record recomputes to itself\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--check')) {
    checkRepair(argv);
    return;
  }
  await runRepair(argv);
}

void main();

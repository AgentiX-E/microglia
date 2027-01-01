/**
 * R517: the decompose-then-answer reader on the full 500-task split of the claimed 48k arm.
 *
 * ## What this round asks
 *
 * R515 measured the 19 comprehension misses of the claimed 48k arm as a reader ceiling: the gold
 * bullet is bullet 1 for 15 of 19, every answer token is present, only 10 of 19 answers occur
 * verbatim, 5 of 19 replies refuse and 16 of 19 miss again in the R512 replicate. R516 priced
 * three reader-side candidates against the CNY 6 arm ceiling and found exactly one affordable and
 * unrefuted: `decompose-then-answer` at CNY 4.3917 (1.47x the CNY 2.9955 baseline, +CNY 1.3962).
 * This pilot is that candidate, run on all 500 tasks rather than a subset, so the arm's accuracy
 * is measured directly instead of projected from 19 misses.
 *
 * ## What the treatment is
 *
 * For each task the pilot renders the claimed arm's pack (window intake, 48 hits, 48,000
 * characters, stemming, time statements) and issues three calls:
 *
 *  1. **plan** — the pack and the question, with a 384-token completion cap and thinking off. The
 *     reply is a short evidence list: dated facts quoted from the notes plus the arithmetic or
 *     ordering the question requires. It must not answer the question.
 *  2. **answer** — the question plus that plan only (no pack re-read), 4,096-token cap.
 *  3. **judge** — the official judge prompt on the parsed candidate, 512 tokens, thinking off.
 *
 * The second call never sees the pack, which is the priced shape: a 504-token prompt instead of a
 * second 10,700-token pack. The plan reply is stored verbatim, so the record replays byte for byte
 * from its own replies, the targets fixture and the released LongMemEval-S fixture.
 */
import { createHash } from 'node:crypto';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';
import {
  EMPTY_BANDED,
  addUsage,
  bandOf,
  billOf,
  type BandedUsage,
  type RateBand,
  type TokenUsage,
} from './cost.js';
import {
  CNY_PER_USD,
  MEMORY_LANE_JUDGE_MAX_TOKENS,
  MEMORY_LANE_JUDGE_THINKING,
  budgetedChat,
  parseJudgeVerdict,
  pricedDispatchModel,
  spentCny,
  turnOf,
  worstCaseCallCny,
  type DispatchTurnInput,
  type JudgeVerdict,
} from './memory-lane-dispatch.js';
import {
  longMemEvalJudgePrompt,
  longMemEvalTasks,
  parseMemoryLaneCandidate,
  renderMemoryOnlyNotes,
  type LongMemEvalTask,
  type MemoryLaneCandidate,
  type MemoryLanePack,
} from './memory-lane-adapters.js';
import {
  CORTEX_WINDOW_CHARS,
  cortexLanePack,
  ingestLaneTask,
} from './memory-lane-cortex-arm.js';
import type { LlmClient } from './model-client.js';

export const LME_DECOMPOSE_SCHEMA = 'microglia.longmemeval-decompose-pilot/1';
export const LME_DECOMPOSE_METRIC = 'longmemeval-decompose-pilot@decompose-then-answer@full-split/1';
export const LME_DECOMPOSE_FIXTURE_SCHEMA = 'microglia.longmemeval-decompose-targets/1';
export const LME_DECOMPOSE_FIXTURE_REL = 'eval/fixtures/longmemeval-decompose-targets-r517.json';
/** The treatment arm: the claimed 48k pack plus the two-pass reader. */
export const LME_DECOMPOSE_ARM = 'cortex-notes-window-stem-time-budget48k-decompose';
/** The arm whose 500 tasks are the pilot's population and whose per-task outcomes are its targets. */
export const LME_DECOMPOSE_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
/** Completion cap of the evidence plan (R516 planning constant). */
export const LME_DECOMPOSE_PLAN_MAX_TOKENS = 384;
/** Completion cap of the answer pass; below the 4,096 default because the answer reads a plan. */
export const LME_DECOMPOSE_ANSWER_MAX_TOKENS = 512;
/** The plan call runs with thinking off, as R508's one-word check did. */
export const LME_DECOMPOSE_PLAN_THINKING = 'off';
export const LME_DECOMPOSE_LIMIT = 48;
export const LME_DECOMPOSE_MAX_CHARS = 48_000;
/** Tasks in the registered split, wrong on the claimed 48k arm, and correct on it. */
export const LME_DECOMPOSE_SAMPLE = 500;
export const LME_DECOMPOSE_BASELINE_CORRECT = 440;
export const LME_DECOMPOSE_WRONG_COUNT = 60;
/** Net recoveries needed to clear +1.5 pp on 500 tasks: 8 x 0.2 pp = +1.6 pp. */
export const LME_DECOMPOSE_RECOVERY_GATE = 8;
/** Answers unparsed tolerated on 500 tasks; the claimed 48k record had 1. */
export const LME_DECOMPOSE_PARSE_FAILURE_LIMIT = 1;

export type DecomposeStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
export type DecomposeOutcome = 'proceed' | 'retire' | 'incomplete' | 'parse_guard';

export type DecomposeCall = {
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RawDecomposeItem = {
  readonly id: string;
  readonly plan: DispatchTurnInput;
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
};

export type DecomposeItem = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly pack: MemoryLanePack;
  readonly plan: DecomposeCall;
  readonly planEmpty: boolean;
  readonly answer: DecomposeCall;
  readonly judge?: DecomposeCall;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly correct: boolean;
  readonly recovered: boolean;
  readonly lost: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type DecomposeTargetRow = {
  readonly id: string;
  readonly baselineCorrect: boolean;
};

export type DecomposeTargets = {
  readonly schema: typeof LME_DECOMPOSE_FIXTURE_SCHEMA;
  readonly source: {
    readonly record: string;
    readonly recordSha256: string;
    readonly arm: string;
  };
  readonly rows: readonly DecomposeTargetRow[];
};

export type DecomposeTotals = {
  readonly tasks: number;
  readonly plans: number;
  readonly planEmpty: number;
  readonly answers: number;
  readonly judgeCalls: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly parsed: number;
  readonly parseFailures: number;
  readonly judgeComplete: number;
  readonly correct: number;
  readonly baselineCorrect: number;
  readonly recovered: number;
  readonly lost: number;
  readonly net: number;
  readonly accuracy: number;
  readonly baselineAccuracy: number;
  readonly deltaPp: number;
};

export type DecomposeVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  readonly targetsMatched: boolean;
  readonly parseGuard: boolean;
};

export type DecomposeRecord = {
  readonly schema: typeof LME_DECOMPOSE_SCHEMA;
  readonly metric: typeof LME_DECOMPOSE_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_DECOMPOSE_ARM;
  readonly baseline: {
    readonly arm: typeof LME_DECOMPOSE_BASELINE_ARM;
    readonly correct: typeof LME_DECOMPOSE_BASELINE_CORRECT;
    readonly total: typeof LME_DECOMPOSE_SAMPLE;
  };
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: {
    readonly planMaxTokens: number;
    readonly planThinking: string;
    readonly answerMaxTokens: number;
    readonly judgeMaxTokens: number;
    readonly judgeThinking: string;
  };
  readonly targets: {
    readonly sha256: string;
    readonly total: number;
    readonly wrong: number;
    readonly recordSha256: string;
  };
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: DecomposeStop;
  readonly items: readonly DecomposeItem[];
  readonly totals: DecomposeTotals;
  readonly verdicts: DecomposeVerdicts;
  readonly verdict: {
    readonly outcome: DecomposeOutcome;
    readonly correct: number;
    readonly baselineCorrect: number;
    readonly recovered: number;
    readonly lost: number;
    readonly net: number;
    readonly gate: number;
    readonly deltaPp: number;
  };
  readonly limitations: readonly string[];
};

export const LME_DECOMPOSE_LIMITATIONS: readonly string[] = [
  "the pilot covers all 500 tasks of the released split on the claimed arm's own packs, so it is an accuracy cell of its own and every recovery and loss is counted per task against the R500 record's correctness",
  'the treatment changes only how the answer is read: the plan call caps completion at 384 tokens with thinking off and the answer call caps at 512 tokens and sees only the plan, not the pack, so a pack fact the plan omitted is unreachable for the answer pass',
  'the plan is stored verbatim and its emptiness is reported; an empty plan still answers from the question alone, which can only understate the mechanism rather than rescue it',
  'the answer pass does not re-read the pack by design; a variant that re-reads the pack is the second-read candidate R516 priced out and R503/R508 refuted',
  'baseline correctness comes from the claimed R500 record per task, so a task that was right there and wrong here is counted as a loss even when the difference is sampling noise inside the +/-2.2 pp replicate band R511 measured',
  'cost is priced from the stored token usage at the band each reply was answered in on the committed rate card with CNY at 7.2',
  'a parse failure is a reply that trims to nothing; it is scored wrong, counted in parseGuard, and one is tolerated because the claimed 48k record had one in 500',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatBool(value: boolean): string {
  return value ? 'true' : 'false';
}

/**
 * The plan prompt: the pack and the question, and an instruction that forbids the answer.
 *
 * The plan is the priced half of the mechanism: 384 completion tokens, thinking off. Asking for
 * quoted dated facts first and the arithmetic second is the Chain-of-Note shape the R503 rehearsal
 * tested in one call, separated here so the answer pass reads only the plan.
 */
export function buildDecomposePlanPrompt(task: LongMemEvalTask, packRendered: string): string {
  return [
    'You are preparing to answer a question about a long conversation between a user and an assistant, using only notes remembered from it.',
    'Read the memory notes and the question. Write a short evidence plan, one item per line. For each note that bears on the question, quote its date and the fact it states. Then state the arithmetic, ordering or comparison the question needs: list every matching item once, sort events by date, or prefer a later note that updates an earlier value. Do not answer the question.',
    '',
    'Memory notes:',
    packRendered,
    '',
    `Question (asked at ${task.questionDate}): ${task.question}`,
    'Plan:',
  ].join('\n');
}

/**
 * The answer prompt: the question and the plan, and no pack.
 *
 * This is the shape R516 priced at 504 prompt tokens per task; inserting the pack here would make
 * it the second-read candidate instead.
 */
export function buildDecomposeAnswerPrompt(task: LongMemEvalTask, planReply: string): string {
  return [
    'You are answering a question about a long conversation between a user and an assistant, using an evidence plan prepared from the memory notes.',
    '',
    'Evidence plan:',
    planReply,
    '',
    `Question (asked at ${task.questionDate}): ${task.question}`,
    'Answer:',
  ].join('\n');
}

/**
 * The 500-task targets derived from the committed R500 record: one row per task with its baseline
 * correctness, and nothing else — no question, no reply, no pack text.
 */
export function deriveDecomposeTargets(record: unknown, recordSha256: string): DecomposeTargets {
  if (!isRecord(record) || !Array.isArray(record['items'])) {
    throw new RangeError('R500 record must carry an items array');
  }
  if (record['arm'] !== LME_DECOMPOSE_BASELINE_ARM) {
    throw new RangeError(`R500 record must be the ${LME_DECOMPOSE_BASELINE_ARM} arm`);
  }
  const rows: DecomposeTargetRow[] = [];
  for (const item of record['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['correct'] !== 'boolean') {
      throw new RangeError('R500 record item must carry an id and a correct boolean');
    }
    rows.push({ id: item['id'], baselineCorrect: item['correct'] });
  }
  if (rows.length !== LME_DECOMPOSE_SAMPLE) {
    throw new RangeError(
      `R500 record must carry ${String(LME_DECOMPOSE_SAMPLE)} items, got ${String(rows.length)}`,
    );
  }
  const correct = rows.filter((row) => row.baselineCorrect).length;
  if (correct !== LME_DECOMPOSE_BASELINE_CORRECT) {
    throw new RangeError(
      `R500 record must mark ${String(LME_DECOMPOSE_BASELINE_CORRECT)} correct tasks, got ${String(correct)}`,
    );
  }
  return {
    schema: LME_DECOMPOSE_FIXTURE_SCHEMA,
    source: {
      record: 'poc-memory-lane-full-lme-window-budget48k-r500',
      recordSha256,
      arm: LME_DECOMPOSE_BASELINE_ARM,
    },
    rows,
  };
}

/** Structural validation of a decompose targets fixture against the registered counts. */
export function checkDecomposeTargets(value: unknown): DecomposeTargets {
  if (!isRecord(value)) throw new RangeError('decompose targets must be an object');
  if (value['schema'] !== LME_DECOMPOSE_FIXTURE_SCHEMA) {
    throw new RangeError(`decompose targets schema must be ${LME_DECOMPOSE_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (
    !isRecord(source) ||
    typeof source['record'] !== 'string' ||
    source['record'] === '' ||
    typeof source['recordSha256'] !== 'string' ||
    source['recordSha256'] === '' ||
    typeof source['arm'] !== 'string' ||
    source['arm'] === ''
  ) {
    throw new RangeError('decompose targets source must name record, recordSha256 and arm');
  }
  const rows = value['rows'];
  if (!Array.isArray(rows)) throw new RangeError('decompose targets rows must be an array');
  if (rows.length !== LME_DECOMPOSE_SAMPLE) {
    throw new RangeError(`decompose targets must number ${String(LME_DECOMPOSE_SAMPLE)} rows`);
  }
  const checked: DecomposeTargetRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      row['id'] === '' ||
      typeof row['baselineCorrect'] !== 'boolean'
    ) {
      throw new RangeError('decompose targets row must carry an id and a baselineCorrect flag');
    }
    if (seen.has(row['id'])) throw new RangeError(`decompose targets row ${row['id']} repeats`);
    seen.add(row['id']);
    checked.push({ id: row['id'], baselineCorrect: row['baselineCorrect'] });
  }
  const wrong = checked.filter((row) => !row.baselineCorrect).length;
  if (wrong !== LME_DECOMPOSE_WRONG_COUNT) {
    throw new RangeError(
      `decompose targets must mark ${String(LME_DECOMPOSE_WRONG_COUNT)} wrong tasks, got ${String(wrong)}`,
    );
  }
  return {
    schema: LME_DECOMPOSE_FIXTURE_SCHEMA,
    source: {
      record: source['record'],
      recordSha256: source['recordSha256'],
      arm: source['arm'],
    },
    rows: checked,
  };
}

export type DecomposePilotSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
  readonly fixtureSha256: string;
};

function callOf(promptSha256: string, turn: DispatchTurnInput): DecomposeCall {
  return {
    promptSha256,
    reply: turn.reply,
    usage: {
      promptTokens: turn.usage.promptTokens,
      cachedTokens: turn.usage.cachedTokens,
      completionTokens: turn.usage.completionTokens,
    },
    band: turn.band,
    calls: turn.calls,
  };
}

function bandedTurns(turns: readonly DecomposeCall[]): BandedUsage {
  let banded = EMPTY_BANDED;
  for (const turn of turns) {
    banded =
      turn.band === 'peak'
        ? { peak: addUsage(banded.peak, turn.usage), off_peak: banded.off_peak }
        : { peak: banded.peak, off_peak: addUsage(banded.off_peak, turn.usage) };
  }
  return banded;
}

function isTurnShape(value: unknown): value is DispatchTurnInput {
  if (!isRecord(value)) return false;
  if (typeof value['reply'] !== 'string') return false;
  if (value['band'] !== 'peak' && value['band'] !== 'off_peak') return false;
  if (!Number.isInteger(value['calls']) || (value['calls'] as number) < 1) return false;
  const usage = value['usage'];
  return (
    isRecord(usage) &&
    Number.isInteger(usage['promptTokens']) &&
    Number.isInteger(usage['cachedTokens']) &&
    Number.isInteger(usage['completionTokens'])
  );
}

function checkedRawItem(value: unknown): RawDecomposeItem {
  if (!isRecord(value)) throw new RangeError('decompose pilot item must be an object');
  if (typeof value['id'] !== 'string' || value['id'] === '') {
    throw new RangeError('decompose pilot item must carry an id');
  }
  if (!isTurnShape(value['plan'])) {
    throw new RangeError(`decompose pilot item ${value['id']}: plan must be a turn`);
  }
  if (!isTurnShape(value['answer'])) {
    throw new RangeError(`decompose pilot item ${value['id']}: answer must be a turn`);
  }
  const judge = value['judge'];
  if (judge !== undefined && !isTurnShape(judge)) {
    throw new RangeError(`decompose pilot item ${value['id']}: judge must be a turn when present`);
  }
  return {
    id: value['id'],
    plan: value['plan'],
    answer: value['answer'],
    ...(judge === undefined ? {} : { judge }),
  };
}

/** The claimed arm's pack for one task, identical to the pack R500 rendered. */
async function packOfTask(task: LongMemEvalTask): Promise<MemoryLanePack> {
  const memory = await EmbeddedMemory.open(
    new CortexJournal({ storage: new InMemoryCortexStorage() }),
  );
  await ingestLaneTask(memory, task, 'window', true, CORTEX_WINDOW_CHARS);
  const pack = await cortexLanePack(memory, task, {
    limit: LME_DECOMPOSE_LIMIT,
    maxChars: LME_DECOMPOSE_MAX_CHARS,
    stemming: true,
    granularity: 'window',
    time: true,
  });
  await memory.close();
  return pack;
}

/**
 * Build the record from stored replies. Pure: every field is recomputed here, so the record a run
 * writes and the record its replay rebuilds can only agree if the arithmetic is right.
 */
export async function buildDecomposeRecord(
  spec: DecomposePilotSpec,
  targets: DecomposeTargets,
  fixtureText: string,
  rawItems: readonly RawDecomposeItem[],
  stop: DecomposeStop,
): Promise<DecomposeRecord> {
  const model = pricedDispatchModel(spec.model);
  const tasks = longMemEvalTasks(JSON.parse(fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const targetById = new Map(targets.rows.map((row) => [row.id, row] as const));
  for (const row of targets.rows) {
    if (!taskById.has(row.id)) throw new RangeError(`decompose target ${row.id} is not in the fixture`);
  }
  const raw = rawItems.map(checkedRawItem);
  const seen = new Set<string>();
  for (const item of raw) {
    if (!targetById.has(item.id)) {
      throw new RangeError(`decompose pilot item ${item.id} is not a target row`);
    }
    if (seen.has(item.id)) throw new RangeError(`decompose pilot item ${item.id} repeats`);
    seen.add(item.id);
  }
  const items: DecomposeItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const row = targetById.get(entry.id)!;
    const pack = await packOfTask(task);
    const planPrompt = buildDecomposePlanPrompt(task, renderMemoryOnlyNotes(pack));
    const plan = callOf(sha256Hex(planPrompt), entry.plan);
    const planEmpty = entry.plan.reply.trim() === '';
    const answerPrompt = buildDecomposeAnswerPrompt(task, entry.plan.reply);
    const answer = callOf(sha256Hex(answerPrompt), entry.answer);
    const candidate: MemoryLaneCandidate | undefined = parseMemoryLaneCandidate(entry.answer.reply, 'plain');
    if (entry.judge !== undefined && candidate === undefined) {
      throw new RangeError(
        `decompose pilot item ${entry.id}: a judge turn was recorded for an unparseable answer`,
      );
    }
    const judge =
      entry.judge === undefined
        ? undefined
        : callOf(sha256Hex(longMemEvalJudgePrompt(task, candidate!)), entry.judge);
    const judgeVerdict = entry.judge === undefined ? null : parseJudgeVerdict(entry.judge.reply);
    const correct = judgeVerdict === 'yes';
    const turns = [plan, answer, ...(judge === undefined ? [] : [judge])];
    const usd = billOf(bandedTurns(turns), model).usd;
    items.push({
      id: entry.id,
      baselineCorrect: row.baselineCorrect,
      pack,
      plan,
      planEmpty,
      answer,
      ...(judge === undefined ? {} : { judge }),
      parsed: candidate !== undefined,
      judgeVerdict,
      correct,
      recovered: !row.baselineCorrect && correct,
      lost: row.baselineCorrect && !correct,
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const everyCall = items.flatMap((item) => [
    item.plan,
    item.answer,
    ...(item.judge === undefined ? [] : [item.judge]),
  ]);
  const banded = bandedTurns(everyCall);
  const usage = {
    promptTokens: banded.peak.promptTokens + banded.off_peak.promptTokens,
    cachedTokens: banded.peak.cachedTokens + banded.off_peak.cachedTokens,
    completionTokens: banded.peak.completionTokens + banded.off_peak.completionTokens,
  };
  const usd = billOf(banded, model).usd;
  const recovered = items.filter((item) => item.recovered).length;
  const lost = items.filter((item) => item.lost).length;
  const parsed = items.filter((item) => item.parsed).length;
  const judgeComplete = items.filter((item) => item.judge !== undefined).length;
  const correct = items.filter((item) => item.correct).length;
  const baselineCorrect = items.filter((item) => item.baselineCorrect).length;
  const callCount = everyCall.reduce((sum, turn) => sum + turn.calls, 0);
  const accuracy = Math.round((correct / LME_DECOMPOSE_SAMPLE) * 10000) / 10000;
  const baselineAccuracy = Math.round((baselineCorrect / LME_DECOMPOSE_SAMPLE) * 10000) / 10000;
  const totals: DecomposeTotals = {
    tasks: items.length,
    plans: items.length,
    planEmpty: items.filter((item) => item.planEmpty).length,
    answers: items.length,
    judgeCalls: judgeComplete,
    calls: callCount,
    ...usage,
    usd,
    cny: round4(usd * CNY_PER_USD),
    parsed,
    parseFailures: items.length - parsed,
    judgeComplete,
    correct,
    baselineCorrect,
    recovered,
    lost,
    net: recovered - lost,
    accuracy,
    baselineAccuracy,
    deltaPp: round2((accuracy - baselineAccuracy) * 100),
  };
  const planned = targets.rows.length;
  const dispatched = items.length;
  const planComplete = stop === 'completed' && dispatched === planned;
  const promptsHashed =
    everyCall.length > 0 && everyCall.every((turn) => /^[0-9a-f]{64}$/.test(turn.promptSha256));
  const verdicts: DecomposeVerdicts = {
    ceilingRespected: totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny,
    planComplete,
    judgeComplete: dispatched > 0 && items.every((item) => !item.parsed || item.judge !== undefined),
    promptsHashed,
    targetsMatched: dispatched === planned && items.every((item) => targetById.has(item.id)),
    parseGuard: totals.parseFailures <= LME_DECOMPOSE_PARSE_FAILURE_LIMIT,
  };
  const outcome: DecomposeOutcome =
    !planComplete || !verdicts.judgeComplete
      ? 'incomplete'
      : !verdicts.parseGuard
        ? 'parse_guard'
        : totals.net >= LME_DECOMPOSE_RECOVERY_GATE
          ? 'proceed'
          : 'retire';
  return {
    schema: LME_DECOMPOSE_SCHEMA,
    metric: LME_DECOMPOSE_METRIC,
    lane: 'longmemeval-s',
    arm: LME_DECOMPOSE_ARM,
    baseline: {
      arm: LME_DECOMPOSE_BASELINE_ARM,
      correct: LME_DECOMPOSE_BASELINE_CORRECT,
      total: LME_DECOMPOSE_SAMPLE,
    },
    model,
    ceiling: {
      calls: spec.ceiling.calls,
      cny: spec.ceiling.cny,
      cnyPerUsd: CNY_PER_USD,
    },
    generation: {
      planMaxTokens: LME_DECOMPOSE_PLAN_MAX_TOKENS,
      planThinking: LME_DECOMPOSE_PLAN_THINKING,
      answerMaxTokens: LME_DECOMPOSE_ANSWER_MAX_TOKENS,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
      judgeThinking: MEMORY_LANE_JUDGE_THINKING,
    },
    targets: {
      sha256: spec.targetsSha256,
      total: planned,
      wrong: targets.rows.filter((row) => !row.baselineCorrect).length,
      recordSha256: targets.source.recordSha256,
    },
    fixture: { sha256: spec.fixtureSha256, tasks: tasks.length },
    planned,
    dispatched,
    stop,
    items,
    totals,
    verdicts,
    verdict: {
      outcome,
      correct,
      baselineCorrect,
      recovered,
      lost,
      net: totals.net,
      gate: LME_DECOMPOSE_RECOVERY_GATE,
      deltaPp: totals.deltaPp,
    },
    limitations: LME_DECOMPOSE_LIMITATIONS,
  };
}

/**
 * Replay a stored record from its replies against the targets and the fixture.
 *
 * The rebuild runs the same builder, so a record whose pack, prompt hashes, costs, totals or
 * verdict were edited by hand comes back different and the caller's comparison fails.
 */
export async function replayDecomposePilot(
  record: DecomposeRecord,
  targets: DecomposeTargets,
  fixtureText: string,
): Promise<DecomposeRecord> {
  if (record.schema !== LME_DECOMPOSE_SCHEMA) {
    throw new RangeError(`decompose pilot record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_DECOMPOSE_METRIC) {
    throw new RangeError(`decompose pilot record metric mismatch: ${String(record.metric)}`);
  }
  if (record.targets.total !== targets.rows.length) {
    throw new RangeError(
      `decompose pilot record names ${String(record.targets.total)} targets, the fixture ${String(targets.rows.length)}`,
    );
  }
  if (record.targets.recordSha256 !== targets.source.recordSha256) {
    throw new RangeError('decompose pilot record targets a different R500 record');
  }
  if (sha256Hex(fixtureText) !== record.fixture.sha256) {
    throw new RangeError('decompose pilot fixture does not match the record sha256');
  }
  const turn = (value: DecomposeCall): DispatchTurnInput => ({
    reply: value.reply,
    usage: { ...value.usage },
    band: value.band,
    calls: value.calls,
  });
  const raw: RawDecomposeItem[] = record.items.map((item) => ({
    id: item.id,
    plan: turn(item.plan),
    answer: turn(item.answer),
    ...(item.judge === undefined ? {} : { judge: turn(item.judge) }),
  }));
  return buildDecomposeRecord(
    {
      model: record.model,
      ceiling: { calls: record.ceiling.calls, cny: record.ceiling.cny },
      targetsSha256: record.targets.sha256,
      fixtureSha256: record.fixture.sha256,
    },
    targets,
    fixtureText,
    raw,
    record.stop,
  );
}

export type DecomposeRunOptions = {
  readonly targets: DecomposeTargets;
  readonly fixtureText: string;
  readonly client: LlmClient;
  readonly now: () => Date;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
};

type CallResult =
  | { readonly ok: true; readonly turn: DispatchTurnInput }
  | { readonly ok: false; readonly stop: DecomposeStop };

async function callUnderCeiling(
  options: DecomposeRunOptions,
  client: LlmClient,
  model: string,
  prompt: string,
  maxTokens: number,
  thinking?: 'off',
): Promise<CallResult> {
  if (client.stats.calls + 1 > options.ceiling.calls) return { ok: false, stop: 'call-ceiling' };
  if (
    spentCny(client, model) + worstCaseCallCny(prompt.length, maxTokens, model) > options.ceiling.cny
  ) {
    return { ok: false, stop: 'cost-ceiling' };
  }
  const before = client.usage;
  const reply = await budgetedChat(client, prompt, maxTokens, thinking);
  if (reply === undefined) return { ok: false, stop: 'call-ceiling' };
  return { ok: true, turn: turnOf(before, client.usage, reply, bandOf(options.now())) };
}

/**
 * Run the paid pilot: for each of the 500 tasks render the claimed arm's pack, ask for the evidence
 * plan, answer from the plan alone, and judge the candidate. Both ceilings are checked before
 * every call, and a task cut by a refused call is dropped from the record rather than stored
 * half-answered.
 */
export async function runDecomposePilot(
  options: DecomposeRunOptions,
): Promise<DecomposeRecord> {
  const model = pricedDispatchModel(options.model);
  const tasks = longMemEvalTasks(JSON.parse(options.fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const planned = options.targets.rows.map((row) => {
    const task = taskById.get(row.id);
    if (task === undefined) throw new RangeError(`decompose target ${row.id} is not in the fixture`);
    return task;
  });
  const raw: RawDecomposeItem[] = [];
  let stop: DecomposeStop = 'completed';
  for (const task of planned) {
    const pack = await packOfTask(task);
    const plannedTurn = await callUnderCeiling(
      options,
      options.client,
      model,
      buildDecomposePlanPrompt(task, renderMemoryOnlyNotes(pack)),
      LME_DECOMPOSE_PLAN_MAX_TOKENS,
      LME_DECOMPOSE_PLAN_THINKING,
    );
    if (!plannedTurn.ok) {
      stop = plannedTurn.stop;
      break;
    }
    const answered = await callUnderCeiling(
      options,
      options.client,
      model,
      buildDecomposeAnswerPrompt(task, plannedTurn.turn.reply),
      LME_DECOMPOSE_ANSWER_MAX_TOKENS,
    );
    if (!answered.ok) {
      stop = answered.stop;
      break;
    }
    const candidate = parseMemoryLaneCandidate(answered.turn.reply, 'plain');
    let judge: DispatchTurnInput | undefined;
    if (candidate !== undefined) {
      const judged = await callUnderCeiling(
        options,
        options.client,
        model,
        longMemEvalJudgePrompt(task, candidate),
        MEMORY_LANE_JUDGE_MAX_TOKENS,
        MEMORY_LANE_JUDGE_THINKING,
      );
      if (!judged.ok) {
        raw.push({ id: task.id, plan: plannedTurn.turn, answer: answered.turn });
        stop = judged.stop;
        break;
      }
      judge = judged.turn;
    }
    raw.push({
      id: task.id,
      plan: plannedTurn.turn,
      answer: answered.turn,
      ...(judge === undefined ? {} : { judge }),
    });
  }
  return buildDecomposeRecord(
    {
      model: options.model,
      ceiling: { calls: options.ceiling.calls, cny: options.ceiling.cny },
      targetsSha256: options.targetsSha256,
      fixtureSha256: sha256Hex(options.fixtureText),
    },
    options.targets,
    options.fixtureText,
    raw,
    stop,
  );
}

/** Deterministic lines a paid pilot prints and CI can compare against a committed record. */
export function decomposeLines(record: DecomposeRecord): string[] {
  const { totals, verdict, verdicts } = record;
  return [
    `[longmemeval-decompose-pilot] arm=${record.arm} baseline=${record.baseline.arm} model=${record.model}`,
    `[longmemeval-decompose-pilot] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(2)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[longmemeval-decompose-pilot] generation planMaxTokens=${String(record.generation.planMaxTokens)} planThinking=${record.generation.planThinking} answerMaxTokens=${String(record.generation.answerMaxTokens)} judgeMaxTokens=${String(record.generation.judgeMaxTokens)} judgeThinking=${record.generation.judgeThinking}`,
    `[longmemeval-decompose-pilot] targets sha256=${record.targets.sha256} total=${String(record.targets.total)} wrong=${String(record.targets.wrong)} recordSha256=${record.targets.recordSha256}`,
    `[longmemeval-decompose-pilot] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} stop=${record.stop}`,
    `[longmemeval-decompose-pilot] plans=${String(totals.plans)} planEmpty=${String(totals.planEmpty)} answers=${String(totals.answers)} judges=${String(totals.judgeCalls)}`,
    `[longmemeval-decompose-pilot] answers parsed=${String(totals.parsed)} parseFailures=${String(totals.parseFailures)} correct=${String(totals.correct)} baselineCorrect=${String(totals.baselineCorrect)} recovered=${String(totals.recovered)} lost=${String(totals.lost)} net=${String(totals.net)} accuracy=${totals.accuracy.toFixed(4)} deltaPp=${totals.deltaPp.toFixed(2)}`,
    `[longmemeval-decompose-pilot] spend calls=${String(totals.calls)} promptTokens=${String(totals.promptTokens)} cachedTokens=${String(totals.cachedTokens)} completionTokens=${String(totals.completionTokens)} usd=${totals.usd.toFixed(4)} cny=${totals.cny.toFixed(4)}`,
    `[longmemeval-decompose-pilot] verdicts ceilingRespected=${formatBool(verdicts.ceilingRespected)} planComplete=${formatBool(verdicts.planComplete)} judgeComplete=${formatBool(verdicts.judgeComplete)} promptsHashed=${formatBool(verdicts.promptsHashed)} targetsMatched=${formatBool(verdicts.targetsMatched)} parseGuard=${formatBool(verdicts.parseGuard)}`,
    `[longmemeval-decompose-pilot] verdict outcome=${verdict.outcome} correct=${String(verdict.correct)} baselineCorrect=${String(verdict.baselineCorrect)} recovered=${String(verdict.recovered)} lost=${String(verdict.lost)} net=${String(verdict.net)} gate=${String(verdict.gate)} deltaPp=${verdict.deltaPp.toFixed(2)}`,
  ];
}

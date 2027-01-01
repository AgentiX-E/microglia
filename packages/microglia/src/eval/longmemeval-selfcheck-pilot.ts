/**
 * R508: the read-side support self-check pilot on the 60 abstention and preference tasks of the
 * claimed 48k arm.
 *
 * ## What this round asks
 *
 * R502 scored the read-side refusal candidate `abstention-policy` at a 1.8 pp ceiling over 9 misses
 * (6 `abstention` whose gold is that the information was not stated, 3 `single-session-preference`
 * whose gold is a preference answer). R507 showed that no free pack-overlap signal separates those
 * 9 from the 51 correct tasks of the same population: every feature netted at or below zero. The
 * only unmeasured lever on these 9 misses is a paid read-side check that asks the reader, once per
 * task on the claimed arm's rendered 48k pack, whether the memory states the fact the question
 * needs. A `no` replaces the answer with a fixed refusal (judged by the same judge); a `yes` keeps
 * the claimed arm's answer side unchanged.
 *
 * ## What the pilot can and cannot say
 *
 * The pilot runs over the 60 tasks the R502 ledger labels `abstention` (30) or `preference` (30):
 * 9 of them wrong on the claimed arm (the targets) and 51 right (the controls). A recovered target
 * is a wrong task judged right; a lost control is a right task judged wrong. Net = recovered -
 * lost. Projected onto the 500-task split a net of 8 is +1.6 pp, the smallest count that clears
 * the +1.5 pp gate. The census of question types is taken from the dataset labels because the
 * candidate addresses that subset; a deployed policy would need a classifier whose errors this
 * pilot does not measure.
 *
 * ## Why the record can be replayed byte for byte
 *
 * Every derived field is a pure function of the stored replies and the released fixture: the pack
 * is re-rendered from the fixture, the self-check prompt is rebuilt from the pack, the decision is
 * re-parsed from the self-check reply, the answer prompt is rebuilt and its candidate re-parsed,
 * and the judge verdict, costs, totals and verdict are recomputed. A tampered reply, pack or
 * number therefore cannot survive `replaySelfCheckPilot`.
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
  MEMORY_LANE_ANSWER_MAX_TOKENS,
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
  renderLongMemEvalPrompt,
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

export const LME_SELFCHECK_SCHEMA = 'microglia.longmemeval-selfcheck-pilot/1';
export const LME_SELFCHECK_METRIC =
  'longmemeval-selfcheck-pilot@read-side-support-check@abstention-preference/1';
export const LME_SELFCHECK_FIXTURE_SCHEMA = 'microglia.longmemeval-selfcheck-targets/1';
export const LME_SELFCHECK_FIXTURE_REL = 'eval/fixtures/longmemeval-selfcheck-targets-r508.json';
/** The arm the pilot measures: the claimed 48k arm plus one read-side support self-check per task. */
export const LME_SELFCHECK_ARM = 'cortex-notes-window-stem-time-budget48k-selfcheck-pilot';
/** The arm whose abstention and preference tasks are the pilot's population. */
export const LME_SELFCHECK_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
/** Completion allowance for the one-word self-check reply. */
export const LME_SELFCHECK_MAX_TOKENS = 8;
/** The self-check and the judge run with thinking off. */
export const LME_SELFCHECK_THINKING = 'off';
export const LME_SELFCHECK_LIMIT = 48;
export const LME_SELFCHECK_MAX_CHARS = 48_000;
/** Tasks in the registered population, the wrong targets inside it and the 500-task split. */
export const LME_SELFCHECK_TARGET_COUNT = 60;
export const LME_SELFCHECK_WRONG_COUNT = 9;
export const LME_SELFCHECK_SAMPLE = 500;
/** Net recoveries of 60 needed for the projection to clear +1.5 pp: 8 x 0.2 pp = +1.6 pp. */
export const LME_SELFCHECK_RECOVERY_GATE = 8;
/** Answers unparsed tolerated in a pilot of 60; the claimed 48k record had 1 in 500. */
export const LME_SELFCHECK_PARSE_FAILURE_LIMIT = 1;
/** The R502 ledger reasons the candidate addresses. */
export const LME_SELFCHECK_REASONS = ['abstention', 'preference'] as const;
export type SelfCheckReason = (typeof LME_SELFCHECK_REASONS)[number];
/** The answer a `no` self-check substitutes; judged by the same judge as every other candidate. */
export const LME_SELFCHECK_REFUSAL =
  'The information is not mentioned in the memory, so I cannot answer this question.';

/** How a paid pilot ended; `completed` means every task the plan named was answered. */
export type SelfCheckStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
/** What the verdict authorises: proceed to a split design, retire, or neither yet. */
export type SelfCheckOutcome = 'proceed' | 'retire' | 'incomplete' | 'parse_guard';
/** What the one-word self-check reply said; an unparsed reply falls back to the answer path. */
export type SelfCheckDecision = 'yes' | 'no' | 'unparsed';

export type SelfCheckCall = {
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type SelfCheckTargetRow = {
  readonly id: string;
  readonly reason: SelfCheckReason;
  readonly target: boolean;
};

export type SelfCheckTargets = {
  readonly schema: typeof LME_SELFCHECK_FIXTURE_SCHEMA;
  readonly source: {
    readonly ledger: string;
    readonly ledgerSha256: string;
    readonly record: string;
  };
  readonly rows: readonly SelfCheckTargetRow[];
};

export type RawSelfCheckItem = {
  readonly id: string;
  readonly selfCheck: DispatchTurnInput;
  readonly answer?: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
};

export type SelfCheckItem = {
  readonly id: string;
  readonly reason: SelfCheckReason;
  readonly target: boolean;
  readonly baselineCorrect: boolean;
  readonly pack: MemoryLanePack;
  readonly selfCheck: SelfCheckCall;
  readonly decision: SelfCheckDecision;
  readonly answer?: SelfCheckCall;
  readonly judge?: SelfCheckCall;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly correct: boolean;
  readonly recovered: boolean;
  readonly lost: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type SelfCheckTotals = {
  readonly tasks: number;
  readonly selfCheckYes: number;
  readonly selfCheckNo: number;
  readonly selfCheckUnparsed: number;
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
  readonly recovered: number;
  readonly lost: number;
  readonly net: number;
};

export type SelfCheckVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  readonly targetsMatched: boolean;
  readonly parseGuard: boolean;
};

export type SelfCheckRecord = {
  readonly schema: typeof LME_SELFCHECK_SCHEMA;
  readonly metric: typeof LME_SELFCHECK_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_SELFCHECK_ARM;
  readonly baseline: { readonly arm: string; readonly correct: number; readonly total: number };
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: {
    readonly selfCheckMaxTokens: number;
    readonly answerMaxTokens: number;
    readonly judgeMaxTokens: number;
    readonly selfCheckThinking: string;
    readonly judgeThinking: string;
  };
  readonly targets: {
    readonly sha256: string;
    readonly total: number;
    readonly wrong: number;
    readonly ledgerSha256: string;
  };
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: SelfCheckStop;
  readonly items: readonly SelfCheckItem[];
  readonly totals: SelfCheckTotals;
  readonly verdicts: SelfCheckVerdicts;
  readonly verdict: {
    readonly outcome: SelfCheckOutcome;
    readonly recovered: number;
    readonly lost: number;
    readonly net: number;
    readonly gate: number;
    readonly projectedDeltaPp: number;
  };
  readonly limitations: readonly string[];
};

export const LME_SELFCHECK_LIMITATIONS: readonly string[] = [
  'the pilot covers the 60 abstention and preference tasks of the claimed 48k arm (30 abstention, 30 single-session-preference; 9 wrong, 51 correct), not the 500-task split: each net recovery projects to 0.2 pp and the pilot is not an accuracy cell of its own',
  'the treatment is one read-side support self-check call per task on the claimed arm\'s rendered 48k pack; a no reply is replaced by a fixed refusal judged by the same judge, and a yes or unparsed reply keeps the claimed arm\'s answer prompt and style unchanged (memory-only, plain)',
  'the 60 tasks are selected by the R502 ledger reason (abstention 30, preference 30), the subset the candidate addresses; a deployed policy would need a question-type classifier whose errors are not measured here',
  'a refusal is only correct when the gold answer says the information was not stated; the 3 wrong single-session-preference tasks have preference gold, so a refusal is not a correct answer for them',
  'the projection assumes recovered targets are net gains and no other task on the split moves; only a full-split paired record can measure the arm',
  'cost is priced from the stored token usage at the band each reply was answered in on the committed deepseek-flash rate card with CNY at 7.2',
  'an unparsed self-check reply falls back to the claimed arm\'s answer path and counts as a self-check parse failure',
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

function isSelfCheckReason(value: unknown): value is SelfCheckReason {
  return typeof value === 'string' && (LME_SELFCHECK_REASONS as readonly string[]).includes(value);
}

/**
 * The prompt the one-word support self-check is asked with.
 *
 * The pack arrives exactly as the claimed arm renders it (memory-only plain notes), so the check
 * sees the same text the answer prompt would see. The closing `Decision:` line is where the reply
 * continues; the rules restate the one-word contract the parser relies on.
 */
export function buildSelfCheckPrompt(question: string, pack: string): string {
  return [
    'You check whether a person\'s memory notes contain the information needed to answer a question.',
    'Read the memory notes and the question below. Decide whether the notes state the fact the question asks for.',
    'Reply with exactly one word: yes if the notes state the fact, no if they do not. Do not answer the question.',
    '',
    'Memory notes:',
    pack,
    '',
    `Question: ${question}`,
    'Decision:',
  ].join('\n');
}

/** Parse the one-word self-check reply; anything else is unparsed and falls back to the answer path. */
export function parseSelfCheckDecision(reply: string): SelfCheckDecision {
  const head = reply.trim().toLowerCase().replace(/^[^a-z]+/, '');
  if (/^yes\b/.test(head)) return 'yes';
  if (/^no\b/.test(head)) return 'no';
  return 'unparsed';
}

/**
 * The 60 tasks derived from the committed R502 residual ledger: every row labelled `abstention`
 * or `preference` in the ledger's order, with a target flag for the rows the claimed arm got wrong.
 */
export function deriveSelfCheckTargets(ledger: unknown, ledgerSha256: string): SelfCheckTargets {
  if (!isRecord(ledger) || !Array.isArray(ledger['rows'])) {
    throw new RangeError('residual ledger fixture must carry a rows array');
  }
  const rows: SelfCheckTargetRow[] = [];
  for (const row of ledger['rows']) {
    if (!isRecord(row) || typeof row['id'] !== 'string' || !isRecord(row['treatment'])) {
      throw new RangeError('residual ledger row must carry an id and a treatment object');
    }
    if (!isSelfCheckReason(row['reason'])) continue;
    const correct = row['treatment']['correct'];
    if (typeof correct !== 'boolean') {
      throw new RangeError(`residual ledger row ${row['id']} carries no treatment correctness`);
    }
    rows.push({ id: row['id'], reason: row['reason'], target: !correct });
  }
  if (rows.length !== LME_SELFCHECK_TARGET_COUNT) {
    throw new RangeError(
      `residual ledger must mark ${String(LME_SELFCHECK_TARGET_COUNT)} abstention or preference rows, got ${String(rows.length)}`,
    );
  }
  const wrong = rows.filter((row) => row.target).length;
  if (wrong !== LME_SELFCHECK_WRONG_COUNT) {
    throw new RangeError(
      `residual ledger must mark ${String(LME_SELFCHECK_WRONG_COUNT)} wrong abstention or preference rows, got ${String(wrong)}`,
    );
  }
  return {
    schema: LME_SELFCHECK_FIXTURE_SCHEMA,
    source: {
      ledger: 'eval/fixtures/longmemeval-residual-ledger.json',
      ledgerSha256,
      record: 'poc-longmemeval-residual-ledger-r502',
    },
    rows,
  };
}

/** Structural validation of a self-check targets fixture against the registered counts. */
export function checkSelfCheckTargets(value: unknown): SelfCheckTargets {
  if (!isRecord(value)) throw new RangeError('self-check targets must be an object');
  if (value['schema'] !== LME_SELFCHECK_FIXTURE_SCHEMA) {
    throw new RangeError(`self-check targets schema must be ${LME_SELFCHECK_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (
    !isRecord(source) ||
    typeof source['ledger'] !== 'string' ||
    typeof source['ledgerSha256'] !== 'string' ||
    typeof source['record'] !== 'string'
  ) {
    throw new RangeError('self-check targets source must name ledger, ledgerSha256 and record');
  }
  const rows = value['rows'];
  if (!Array.isArray(rows)) throw new RangeError('self-check targets rows must be an array');
  if (rows.length !== LME_SELFCHECK_TARGET_COUNT) {
    throw new RangeError(
      `self-check targets must number ${String(LME_SELFCHECK_TARGET_COUNT)} rows`,
    );
  }
  const checked: SelfCheckTargetRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      row['id'] === '' ||
      !isSelfCheckReason(row['reason']) ||
      typeof row['target'] !== 'boolean'
    ) {
      throw new RangeError('self-check targets row must carry an id, a reason and a target flag');
    }
    if (seen.has(row['id'])) throw new RangeError(`self-check targets row ${row['id']} repeats`);
    seen.add(row['id']);
    checked.push({ id: row['id'], reason: row['reason'], target: row['target'] });
  }
  const wrong = checked.filter((row) => row.target).length;
  if (wrong !== LME_SELFCHECK_WRONG_COUNT) {
    throw new RangeError(
      `self-check targets must mark ${String(LME_SELFCHECK_WRONG_COUNT)} wrong targets, got ${String(wrong)}`,
    );
  }
  return {
    schema: LME_SELFCHECK_FIXTURE_SCHEMA,
    source: {
      ledger: source['ledger'],
      ledgerSha256: source['ledgerSha256'],
      record: source['record'],
    },
    rows: checked,
  };
}

export type SelfCheckPilotSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
  readonly fixtureSha256: string;
};

/** The cells of one turn that enter the record: no prompt, because it is rebuilt from the fixture. */
function callOf(promptSha256: string, turn: DispatchTurnInput): SelfCheckCall {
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

function bandedTurns(turns: readonly SelfCheckCall[]): BandedUsage {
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

function checkedRawItem(value: unknown): RawSelfCheckItem {
  if (!isRecord(value)) throw new RangeError('self-check pilot item must be an object');
  if (typeof value['id'] !== 'string' || value['id'] === '') {
    throw new RangeError('self-check pilot item must carry an id');
  }
  if (!isTurnShape(value['selfCheck'])) {
    throw new RangeError(`self-check pilot item ${value['id']}: selfCheck must be a turn`);
  }
  const answer = value['answer'];
  if (answer !== undefined && !isTurnShape(answer)) {
    throw new RangeError(`self-check pilot item ${value['id']}: answer must be a turn when present`);
  }
  const judge = value['judge'];
  if (judge !== undefined && !isTurnShape(judge)) {
    throw new RangeError(`self-check pilot item ${value['id']}: judge must be a turn when present`);
  }
  return {
    id: value['id'],
    selfCheck: value['selfCheck'],
    ...(answer === undefined ? {} : { answer }),
    ...(judge === undefined ? {} : { judge }),
  };
}

/**
 * The claimed arm's pack for one task: the same window intake, 48 hits, 48,000-character budget,
 * stemming and time statements the claimed 48k arm renders.
 */
async function packOfTask(task: LongMemEvalTask): Promise<MemoryLanePack> {
  const memory = await EmbeddedMemory.open(
    new CortexJournal({ storage: new InMemoryCortexStorage() }),
  );
  await ingestLaneTask(memory, task, 'window', true, CORTEX_WINDOW_CHARS);
  const pack = await cortexLanePack(memory, task, {
    limit: LME_SELFCHECK_LIMIT,
    maxChars: LME_SELFCHECK_MAX_CHARS,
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
export async function buildSelfCheckRecord(
  spec: SelfCheckPilotSpec,
  targets: SelfCheckTargets,
  fixtureText: string,
  rawItems: readonly RawSelfCheckItem[],
  stop: SelfCheckStop,
): Promise<SelfCheckRecord> {
  const model = pricedDispatchModel(spec.model);
  const tasks = longMemEvalTasks(JSON.parse(fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const targetById = new Map(targets.rows.map((row) => [row.id, row] as const));
  for (const row of targets.rows) {
    if (!taskById.has(row.id)) {
      throw new RangeError(`self-check target ${row.id} is not in the fixture`);
    }
  }
  const raw = rawItems.map(checkedRawItem);
  const seen = new Set<string>();
  for (const item of raw) {
    if (!targetById.has(item.id)) {
      throw new RangeError(`self-check pilot item ${item.id} is not a target row`);
    }
    if (seen.has(item.id)) throw new RangeError(`self-check pilot item ${item.id} repeats`);
    seen.add(item.id);
  }
  const items: SelfCheckItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const row = targetById.get(entry.id)!;
    const pack = await packOfTask(task);
    const selfCheckPrompt = buildSelfCheckPrompt(task.question, pack.rendered);
    const selfCheck = callOf(sha256Hex(selfCheckPrompt), entry.selfCheck);
    const decision = parseSelfCheckDecision(entry.selfCheck.reply);
    let answer: SelfCheckCall | undefined;
    let candidate: MemoryLaneCandidate | undefined;
    if (decision === 'no') {
      if (entry.answer !== undefined) {
        throw new RangeError(
          `self-check pilot item ${entry.id}: a declined self-check carries no answer turn`,
        );
      }
      candidate = { text: LME_SELFCHECK_REFUSAL };
    } else {
      if (entry.answer === undefined) {
        throw new RangeError(
          `self-check pilot item ${entry.id}: self-check ${decision} needs an answer turn`,
        );
      }
      const answerPrompt = renderLongMemEvalPrompt(task, pack, 'memory-only', 'plain');
      answer = callOf(sha256Hex(answerPrompt), entry.answer);
      candidate = parseMemoryLaneCandidate(entry.answer.reply, 'plain');
    }
    if (entry.judge !== undefined && candidate === undefined) {
      throw new RangeError(
        `self-check pilot item ${entry.id}: a judge turn was recorded for an unparseable answer`,
      );
    }
    const judge =
      entry.judge === undefined
        ? undefined
        : callOf(sha256Hex(longMemEvalJudgePrompt(task, candidate!)), entry.judge);
    const judgeVerdict = entry.judge === undefined ? null : parseJudgeVerdict(entry.judge.reply);
    const correct = judgeVerdict === 'yes';
    const turns = [
      selfCheck,
      ...(answer === undefined ? [] : [answer]),
      ...(judge === undefined ? [] : [judge]),
    ];
    const usd = billOf(bandedTurns(turns), model).usd;
    items.push({
      id: entry.id,
      reason: row.reason,
      target: row.target,
      baselineCorrect: !row.target,
      pack,
      selfCheck,
      decision,
      ...(answer === undefined ? {} : { answer }),
      ...(judge === undefined ? {} : { judge }),
      parsed: candidate !== undefined,
      judgeVerdict,
      correct,
      recovered: row.target && correct,
      lost: !row.target && !correct,
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const everyCall = items.flatMap((item) => [
    item.selfCheck,
    ...(item.answer === undefined ? [] : [item.answer]),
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
  const callCount = everyCall.reduce((sum, turn) => sum + turn.calls, 0);
  const totals: SelfCheckTotals = {
    tasks: items.length,
    selfCheckYes: items.filter((item) => item.decision === 'yes').length,
    selfCheckNo: items.filter((item) => item.decision === 'no').length,
    selfCheckUnparsed: items.filter((item) => item.decision === 'unparsed').length,
    answers: items.filter((item) => item.answer !== undefined).length,
    judgeCalls: judgeComplete,
    calls: callCount,
    ...usage,
    usd,
    cny: round4(usd * CNY_PER_USD),
    parsed,
    parseFailures: items.length - parsed,
    judgeComplete,
    recovered,
    lost,
    net: recovered - lost,
  };
  const planned = targets.rows.length;
  const dispatched = items.length;
  const planComplete = stop === 'completed' && dispatched === planned;
  const promptsHashed =
    everyCall.length > 0 && everyCall.every((turn) => /^[0-9a-f]{64}$/.test(turn.promptSha256));
  const verdicts: SelfCheckVerdicts = {
    ceilingRespected: totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny,
    planComplete,
    judgeComplete: dispatched > 0 && items.every((item) => !item.parsed || item.judge !== undefined),
    promptsHashed,
    targetsMatched: dispatched === planned && items.every((item) => targetById.has(item.id)),
    parseGuard: totals.parseFailures <= LME_SELFCHECK_PARSE_FAILURE_LIMIT,
  };
  const outcome: SelfCheckOutcome =
    !planComplete || !verdicts.judgeComplete
      ? 'incomplete'
      : !verdicts.parseGuard
        ? 'parse_guard'
        : totals.net >= LME_SELFCHECK_RECOVERY_GATE
          ? 'proceed'
          : 'retire';
  const baselineCorrect = targets.rows.filter((row) => !row.target).length;
  return {
    schema: LME_SELFCHECK_SCHEMA,
    metric: LME_SELFCHECK_METRIC,
    lane: 'longmemeval-s',
    arm: LME_SELFCHECK_ARM,
    baseline: {
      arm: LME_SELFCHECK_BASELINE_ARM,
      correct: baselineCorrect,
      total: LME_SELFCHECK_TARGET_COUNT,
    },
    model,
    ceiling: {
      calls: spec.ceiling.calls,
      cny: spec.ceiling.cny,
      cnyPerUsd: CNY_PER_USD,
    },
    generation: {
      selfCheckMaxTokens: LME_SELFCHECK_MAX_TOKENS,
      answerMaxTokens: MEMORY_LANE_ANSWER_MAX_TOKENS,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
      selfCheckThinking: LME_SELFCHECK_THINKING,
      judgeThinking: MEMORY_LANE_JUDGE_THINKING,
    },
    targets: {
      sha256: spec.targetsSha256,
      total: planned,
      wrong: targets.rows.filter((row) => row.target).length,
      ledgerSha256: targets.source.ledgerSha256,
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
      recovered,
      lost,
      net: totals.net,
      gate: LME_SELFCHECK_RECOVERY_GATE,
      projectedDeltaPp: round2((totals.net / LME_SELFCHECK_SAMPLE) * 100),
    },
    limitations: LME_SELFCHECK_LIMITATIONS,
  };
}

/**
 * Replay a stored record from its replies against the targets and the fixture.
 *
 * The rebuild runs the same builder, so a record whose pack, prompt hashes, costs, totals or
 * verdict were edited by hand comes back different and the caller's comparison fails.
 */
export async function replaySelfCheckPilot(
  record: SelfCheckRecord,
  targets: SelfCheckTargets,
  fixtureText: string,
): Promise<SelfCheckRecord> {
  if (record.schema !== LME_SELFCHECK_SCHEMA) {
    throw new RangeError(`self-check pilot record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_SELFCHECK_METRIC) {
    throw new RangeError(`self-check pilot record metric mismatch: ${String(record.metric)}`);
  }
  if (record.targets.total !== targets.rows.length) {
    throw new RangeError(
      `self-check pilot record names ${String(record.targets.total)} targets, the fixture ${String(targets.rows.length)}`,
    );
  }
  if (record.targets.ledgerSha256 !== targets.source.ledgerSha256) {
    throw new RangeError('self-check pilot record targets a different ledger');
  }
  if (sha256Hex(fixtureText) !== record.fixture.sha256) {
    throw new RangeError('self-check pilot fixture does not match the record sha256');
  }
  const turn = (value: SelfCheckCall): DispatchTurnInput => ({
    reply: value.reply,
    usage: { ...value.usage },
    band: value.band,
    calls: value.calls,
  });
  const raw: RawSelfCheckItem[] = record.items.map((item) => ({
    id: item.id,
    selfCheck: turn(item.selfCheck),
    ...(item.answer === undefined ? {} : { answer: turn(item.answer) }),
    ...(item.judge === undefined ? {} : { judge: turn(item.judge) }),
  }));
  return buildSelfCheckRecord(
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

export type SelfCheckRunOptions = {
  readonly targets: SelfCheckTargets;
  readonly fixtureText: string;
  readonly client: LlmClient;
  readonly now: () => Date;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
};

type CallResult =
  | { readonly ok: true; readonly turn: DispatchTurnInput }
  | { readonly ok: false; readonly stop: SelfCheckStop };

async function callUnderCeiling(
  options: SelfCheckRunOptions,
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
 * Run the paid pilot: for each of the 60 tasks render the claimed arm's pack, ask the one-word
 * support self-check, answer through the claimed arm (or a fixed refusal on `no`) and judge the
 * candidate. Both ceilings are checked before every call, and a task cut by a refused call is
 * dropped from the record rather than stored half-answered.
 */
export async function runSelfCheckPilot(
  options: SelfCheckRunOptions,
): Promise<SelfCheckRecord> {
  const model = pricedDispatchModel(options.model);
  const tasks = longMemEvalTasks(JSON.parse(options.fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const planned = options.targets.rows.map((row) => {
    const task = taskById.get(row.id);
    if (task === undefined) throw new RangeError(`self-check target ${row.id} is not in the fixture`);
    return task;
  });
  const raw: RawSelfCheckItem[] = [];
  let stop: SelfCheckStop = 'completed';
  for (const task of planned) {
    const pack = await packOfTask(task);
    const checked = await callUnderCeiling(
      options,
      options.client,
      model,
      buildSelfCheckPrompt(task.question, pack.rendered),
      LME_SELFCHECK_MAX_TOKENS,
      LME_SELFCHECK_THINKING,
    );
    if (!checked.ok) {
      stop = checked.stop;
      break;
    }
    const decision = parseSelfCheckDecision(checked.turn.reply);
    if (decision === 'no') {
      const refusal: MemoryLaneCandidate = { text: LME_SELFCHECK_REFUSAL };
      const judged = await callUnderCeiling(
        options,
        options.client,
        model,
        longMemEvalJudgePrompt(task, refusal),
        MEMORY_LANE_JUDGE_MAX_TOKENS,
        LME_SELFCHECK_THINKING,
      );
      if (!judged.ok) {
        raw.push({ id: task.id, selfCheck: checked.turn });
        stop = judged.stop;
        break;
      }
      raw.push({ id: task.id, selfCheck: checked.turn, judge: judged.turn });
      continue;
    }
    const answerPrompt = renderLongMemEvalPrompt(task, pack, 'memory-only', 'plain');
    const answered = await callUnderCeiling(
      options,
      options.client,
      model,
      answerPrompt,
      MEMORY_LANE_ANSWER_MAX_TOKENS,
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
        LME_SELFCHECK_THINKING,
      );
      if (!judged.ok) {
        raw.push({ id: task.id, selfCheck: checked.turn, answer: answered.turn });
        stop = judged.stop;
        break;
      }
      judge = judged.turn;
    }
    raw.push({
      id: task.id,
      selfCheck: checked.turn,
      answer: answered.turn,
      ...(judge === undefined ? {} : { judge }),
    });
  }
  return buildSelfCheckRecord(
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
export function selfCheckLines(record: SelfCheckRecord): string[] {
  const { totals, verdict, verdicts } = record;
  return [
    `[longmemeval-selfcheck-pilot] arm=${record.arm} baseline=${record.baseline.arm} model=${record.model}`,
    `[longmemeval-selfcheck-pilot] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(2)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[longmemeval-selfcheck-pilot] generation selfCheckMaxTokens=${String(record.generation.selfCheckMaxTokens)} answerMaxTokens=${String(record.generation.answerMaxTokens)} judgeMaxTokens=${String(record.generation.judgeMaxTokens)} selfCheckThinking=${record.generation.selfCheckThinking} judgeThinking=${record.generation.judgeThinking}`,
    `[longmemeval-selfcheck-pilot] targets sha256=${record.targets.sha256} total=${String(record.targets.total)} wrong=${String(record.targets.wrong)} ledgerSha256=${record.targets.ledgerSha256}`,
    `[longmemeval-selfcheck-pilot] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} stop=${record.stop}`,
    `[longmemeval-selfcheck-pilot] selfcheck yes=${String(totals.selfCheckYes)} no=${String(totals.selfCheckNo)} unparsed=${String(totals.selfCheckUnparsed)} answers=${String(totals.answers)} judges=${String(totals.judgeCalls)}`,
    `[longmemeval-selfcheck-pilot] answers parsed=${String(totals.parsed)} parseFailures=${String(totals.parseFailures)} recovered=${String(totals.recovered)} lost=${String(totals.lost)} net=${String(totals.net)}`,
    `[longmemeval-selfcheck-pilot] spend calls=${String(totals.calls)} promptTokens=${String(totals.promptTokens)} cachedTokens=${String(totals.cachedTokens)} completionTokens=${String(totals.completionTokens)} usd=${totals.usd.toFixed(4)} cny=${totals.cny.toFixed(4)}`,
    `[longmemeval-selfcheck-pilot] verdicts ceilingRespected=${formatBool(verdicts.ceilingRespected)} planComplete=${formatBool(verdicts.planComplete)} judgeComplete=${formatBool(verdicts.judgeComplete)} promptsHashed=${formatBool(verdicts.promptsHashed)} targetsMatched=${formatBool(verdicts.targetsMatched)} parseGuard=${formatBool(verdicts.parseGuard)}`,
    `[longmemeval-selfcheck-pilot] verdict outcome=${verdict.outcome} recovered=${String(verdict.recovered)} lost=${String(verdict.lost)} net=${String(verdict.net)} gate=${String(verdict.gate)} projectedDeltaPp=${verdict.projectedDeltaPp.toFixed(2)}`,
  ];
}

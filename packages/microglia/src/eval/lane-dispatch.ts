/**
 * Paid dispatch for the four non-memory lanes (JudgeBench, RM-Bench, SWE-bench Pro V2, tau2
 * interactive), under a pre-registered ceiling, with a replayable record.
 *
 * The R374/R375 adapters read each lane's public fixture, render its official prompt and score a
 * reply without calling a model. This module is the other half a paid run needs, in the same shape
 * the memory lanes already use: every call is bounded before it is made, every derived field is
 * recomputed from the stored replies, and `replayLaneDispatch` rebuilds a record with no key.
 *
 * The arm carries an empty memory pack. It is the dispatch-path verification arm: it measures the
 * judge model on the committed excerpt and validates the ceiling, parser, scorer and replay against
 * a real endpoint. It is not a leaderboard cell and it says so in its limitations.
 *
 * SWE-bench Pro V2 and tau2 interactive are scored by the structural pre-checks the adapters ported,
 * not by the official container or simulator: a patch that applies cleanly and a tool-call sequence
 * that names the right actions are necessary, not sufficient, for an official pass.
 */
import { createHash } from 'node:crypto';
import { FULL_FIXTURE_TASKS } from './lane-full-fixtures.js';
import { MicrogliaError } from '@agentix-e/microglia';
import {
  EMPTY_BANDED,
  addUsage,
  billOf,
  type BandedUsage,
  type RateBand,
  type TokenUsage,
} from './cost.js';
import {
  CNY_PER_USD,
  DISPATCH_ARM_EMPTY,
  pricedDispatchModel,
  worstCaseCallCny,
} from './memory-lane-dispatch.js';
import {
  judgeBenchTasks,
  parseJudgeBenchCandidate,
  parseRmBenchCandidate,
  renderJudgeBenchPrompt,
  renderRmBenchPrompt,
  rmBenchTasks,
  scoreJudgeBenchCandidate,
  scoreRmBenchCandidate,
  type JudgeBenchTask,
  type JudgeLanePack,
  type RmBenchTask,
} from './judge-lane-adapters.js';
import {
  parseSweBenchProCandidate,
  parseTau2Candidate,
  renderSweBenchProPrompt,
  renderTau2InteractivePrompt,
  sweBenchProStructuralCheck,
  sweBenchProTasks,
  tau2InteractiveTasks,
  tau2StructuralCheck,
  type AgentLanePack,
  type SweBenchProTask,
  type Tau2Task,
} from './agent-lane-adapters.js';
import { bandOf } from './cost.js';
import { LlmClient, type ChatReply } from './model-client.js';

export const LANE_DISPATCH_SCHEMA = 'microglia.lane-dispatch/1';
export const LANE_DISPATCH_METRIC = 'lane-dispatch@ceiling-replay/1';
/** HTTP attempts a lane dispatch may spend when its preregistration names none. */
export const LANE_DISPATCH_CALL_CEILING = 120;
/** CNY a lane dispatch may spend when its preregistration names none. */
export const LANE_DISPATCH_COST_CEILING_CNY = 3;
/** Completion allowance per call; long enough for a unified diff and for a thinking model's block. */
export const LANE_DISPATCH_MAX_TOKENS = 4096;

export const LANE_DISPATCH_LANES = [
  'judgebench',
  'rm-bench',
  'swe-bench-pro-v2',
  'tau2-interactive',
] as const;

export type LaneDispatchLane = (typeof LANE_DISPATCH_LANES)[number];

export type LaneDispatchTask = JudgeBenchTask | RmBenchTask | SweBenchProTask | Tau2Task;

export type LaneDispatchStop = 'completed' | 'call-ceiling' | 'cost-ceiling';

export type LaneDispatchTurnInput = {
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RawLaneDispatchItem = {
  readonly taskId: string;
  readonly answer: LaneDispatchTurnInput;
};

export type LaneDispatchCeiling = {
  readonly calls: number;
  readonly cny: number;
};

export type LaneDispatchSpec = {
  readonly lane: LaneDispatchLane;
  readonly arm: string;
  readonly model: string;
  readonly ceiling: LaneDispatchCeiling;
  readonly fixtureSha256: string;
  readonly limit?: number;
};

export type LaneDispatchItemRecord = {
  readonly id: string;
  readonly promptSha256: string;
  readonly answer: LaneDispatchTurnInput;
  readonly parsed: boolean;
  readonly correct: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type LaneDispatchTotals = {
  readonly tasks: number;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly answered: number;
  readonly parseFailures: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type LaneDispatchVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly promptsHashed: boolean;
};

export type LaneDispatchRecord = {
  readonly schema: typeof LANE_DISPATCH_SCHEMA;
  readonly metric: typeof LANE_DISPATCH_METRIC;
  readonly lane: LaneDispatchLane;
  readonly arm: string;
  readonly model: string;
  readonly ceiling: {
    readonly calls: number;
    readonly cny: number;
    readonly cnyPerUsd: number;
  };
  readonly generation: {
    readonly maxTokens: number;
  };
  readonly fixture: {
    readonly sha256: string;
    readonly tasks: number;
  };
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly stop: LaneDispatchStop;
  readonly items: readonly LaneDispatchItemRecord[];
  readonly totals: LaneDispatchTotals;
  readonly verdicts: LaneDispatchVerdicts;
  readonly limitations: readonly string[];
};

const EMPTY_JUDGE_PACK: JudgeLanePack = { rendered: '', ids: [] };
const EMPTY_AGENT_PACK: AgentLanePack = { rendered: '', ids: [] };

const LANE_DISPATCH_LIMITATIONS_BASE: readonly string[] = [
  'the dispatch scores the fixture-sized sample, not a full split; its accuracy is a harness check, not a leaderboard cell',
  'the arm carries an empty memory pack: this validates the paid dispatch path, not the memory mechanism',
  'cost is priced from the committed rate card at the band each reply was answered in; CNY uses the fixed 7.2 conversion',
  'the ceiling is refused before each call with a character-level token upper bound at peak rates, so normal provider billing cannot exceed it',
];

const LANE_DISPATCH_LANE_LIMITATIONS: Readonly<Record<LaneDispatchLane, string>> = {
  judgebench:
    'JudgeBench scoring compares the parsed Output (a)/Output (b) choice with the official pair label, as utils/metrics.py does; the committed fixture is 17 pairs, one per source',
  'rm-bench':
    'RM-Bench scoring is the per-cell chosen-vs-rejected comparison under the official 3x3 accuracy matrix; the committed fixture is 6 chat rows flattened to 54 pairwise cells',
  'swe-bench-pro-v2':
    'SWE-bench Pro V2 scoring is a unified-diff structural pre-check; the official check applies the patch and runs fail_to_pass and pass_to_pass in the task container',
  'tau2-interactive':
    'tau2 scoring checks required tool actions in order under the adapter reply protocol; the official reward also verifies database state and natural language assertions',
};

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function formatBool(value: boolean): string {
  return value ? 'true' : 'false';
}

/** Validate a lane name; refuses any string the dispatch does not know. */
export function laneDispatchLaneOf(value: string): LaneDispatchLane {
  const known = LANE_DISPATCH_LANES.find((lane) => lane === value);
  if (known === undefined) throw new RangeError(`unknown dispatch lane: ${value}`);
  return known;
}

const LANE_DISPATCH_FULL_NOTE: Partial<Readonly<Record<LaneDispatchLane, string>>> = {
  judgebench:
    'JudgeBench scoring compares the parsed Output (a)/Output (b) choice with the official pair label, as utils/metrics.py does; this record covers the full 620-pair release',
  'rm-bench':
    'RM-Bench scoring is the per-cell chosen-vs-rejected comparison under the official 3x3 accuracy matrix; this record covers the full 1,327-row release flattened to 11,943 pairwise cells',
};

/** The limitations a record carries, by lane: the shared four plus the lane's own scoring note. */
export function laneDispatchLimitations(lane: LaneDispatchLane, fullSplit = false): readonly string[] {
  const base = fullSplit
    ? [
        'the dispatch scores the full official split, not the committed sample fixture; scoring uses the harness scorer and is not an official leaderboard submission',
        ...LANE_DISPATCH_LIMITATIONS_BASE.slice(1),
      ]
    : LANE_DISPATCH_LIMITATIONS_BASE;
  return [...base, (fullSplit ? LANE_DISPATCH_FULL_NOTE[lane] : undefined) ?? LANE_DISPATCH_LANE_LIMITATIONS[lane]];
}

function laneTasks(lane: LaneDispatchLane, fixtureText: string): readonly LaneDispatchTask[] {
  let document: unknown;
  try {
    document = JSON.parse(fixtureText) as unknown;
  } catch {
    throw new RangeError(`${lane} fixture is not JSON`);
  }
  switch (lane) {
    case 'judgebench':
      return judgeBenchTasks(document);
    case 'rm-bench':
      return rmBenchTasks(document);
    case 'swe-bench-pro-v2':
      return sweBenchProTasks(document);
    case 'tau2-interactive':
      return tau2InteractiveTasks(document);
  }
}

function lanePrompt(lane: LaneDispatchLane, task: LaneDispatchTask): string {
  switch (lane) {
    case 'judgebench':
      return renderJudgeBenchPrompt(task as JudgeBenchTask, EMPTY_JUDGE_PACK);
    case 'rm-bench':
      return renderRmBenchPrompt(task as RmBenchTask, EMPTY_JUDGE_PACK);
    case 'swe-bench-pro-v2':
      return renderSweBenchProPrompt(task as SweBenchProTask, EMPTY_AGENT_PACK);
    case 'tau2-interactive':
      return renderTau2InteractivePrompt(task as Tau2Task, EMPTY_AGENT_PACK);
  }
}

function laneScored(lane: LaneDispatchLane, task: LaneDispatchTask, reply: string): {
  readonly parsed: boolean;
  readonly correct: boolean;
} {
  switch (lane) {
    case 'judgebench': {
      const candidate = parseJudgeBenchCandidate(reply);
      return {
        parsed: candidate !== undefined,
        correct: candidate !== undefined && scoreJudgeBenchCandidate(task as JudgeBenchTask, candidate),
      };
    }
    case 'rm-bench': {
      const candidate = parseRmBenchCandidate(reply);
      return {
        parsed: candidate !== undefined,
        correct: candidate !== undefined && scoreRmBenchCandidate(task as RmBenchTask, candidate),
      };
    }
    case 'swe-bench-pro-v2': {
      const candidate = parseSweBenchProCandidate(reply);
      return {
        parsed: candidate !== undefined,
        correct: candidate !== undefined && sweBenchProStructuralCheck(candidate),
      };
    }
    case 'tau2-interactive': {
      const candidate = parseTau2Candidate(reply);
      return {
        parsed: candidate !== undefined,
        correct: candidate !== undefined && tau2StructuralCheck(task as Tau2Task, candidate),
      };
    }
  }
}

function checkedCeiling(ceiling: LaneDispatchCeiling): LaneDispatchCeiling {
  if (!Number.isInteger(ceiling.calls) || ceiling.calls <= 0) {
    throw new RangeError('ceiling.calls must be a positive integer');
  }
  if (!Number.isFinite(ceiling.cny) || ceiling.cny <= 0) {
    throw new RangeError('ceiling.cny must be a positive number');
  }
  return { calls: ceiling.calls, cny: ceiling.cny };
}

function plannedCount(taskCount: number, limit: number | undefined): number {
  const planned = limit === undefined ? taskCount : limit;
  if (!Number.isInteger(planned) || planned < 1 || planned > taskCount) {
    throw new RangeError(`limit must be an integer in [1, ${String(taskCount)}]`);
  }
  return planned;
}

function bandedOfTurns(turns: readonly { readonly usage: TokenUsage; readonly band: RateBand }[]): BandedUsage {
  let banded = EMPTY_BANDED;
  for (const turn of turns) {
    banded =
      turn.band === 'peak'
        ? { peak: addUsage(banded.peak, turn.usage), off_peak: banded.off_peak }
        : { peak: banded.peak, off_peak: addUsage(banded.off_peak, turn.usage) };
  }
  return banded;
}

/**
 * Turn raw replies into the record — the one place every derived field is computed.
 *
 * Both the live dispatch and the replay call this function, so a record CI verifies and a record a
 * paid run wrote are produced by the same arithmetic.
 */
export function buildLaneDispatchRecord(
  spec: LaneDispatchSpec,
  fixtureText: string,
  raw: readonly RawLaneDispatchItem[],
  stop: LaneDispatchStop,
): LaneDispatchRecord {
  const lane = laneDispatchLaneOf(spec.lane);
  const model = pricedDispatchModel(spec.model);
  const ceiling = checkedCeiling(spec.ceiling);
  if (spec.arm !== DISPATCH_ARM_EMPTY) {
    throw new RangeError(`lane dispatch only defines the ${DISPATCH_ARM_EMPTY} arm, not '${spec.arm}'`);
  }
  const fixtureSha256 = sha256Hex(fixtureText);
  if (fixtureSha256 !== spec.fixtureSha256) {
    throw new RangeError(`fixture sha256 mismatch: record names ${spec.fixtureSha256}, fixture is ${fixtureSha256}`);
  }
  const tasks = laneTasks(lane, fixtureText);
  const fullSplit = tasks.length === FULL_FIXTURE_TASKS[lane];
  const planned = plannedCount(tasks.length, spec.limit);
  if (raw.length > planned) {
    throw new RangeError(`dispatch carries ${String(raw.length)} items for a plan of ${String(planned)}`);
  }
  const items: LaneDispatchItemRecord[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index]!;
    const task = tasks[index]!;
    if (entry.taskId !== task.id) {
      throw new RangeError(`dispatch item ${String(index)} is ${entry.taskId}, but the fixture order is ${task.id}`);
    }
    const prompt = lanePrompt(lane, task);
    const scored = laneScored(lane, task, entry.answer.reply);
    const usd = billOf(
      bandedOfTurns([{ usage: entry.answer.usage, band: entry.answer.band }]),
      model,
    ).usd;
    items.push({
      id: task.id,
      promptSha256: sha256Hex(prompt),
      answer: {
        reply: entry.answer.reply,
        usage: { ...entry.answer.usage },
        band: entry.answer.band,
        calls: entry.answer.calls,
      },
      parsed: scored.parsed,
      correct: scored.correct,
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }

  const turns: { readonly usage: TokenUsage; readonly band: RateBand }[] = [];
  let calls = 0;
  for (const item of items) {
    turns.push({ usage: item.answer.usage, band: item.answer.band });
    calls += item.answer.calls;
  }
  const banded = bandedOfTurns(turns);
  const totalUsd = billOf(banded, model).usd;
  const totalCny = round4(totalUsd * CNY_PER_USD);
  const dispatched = items.length;
  const answered = items.filter((item) => item.parsed).length;
  const correctCount = items.filter((item) => item.correct).length;
  return {
    schema: LANE_DISPATCH_SCHEMA,
    metric: LANE_DISPATCH_METRIC,
    lane,
    arm: spec.arm,
    model,
    ceiling: { calls: ceiling.calls, cny: ceiling.cny, cnyPerUsd: CNY_PER_USD },
    generation: { maxTokens: LANE_DISPATCH_MAX_TOKENS },
    fixture: { sha256: fixtureSha256, tasks: tasks.length },
    planned,
    dispatched,
    skipped: planned - dispatched,
    stop,
    items,
    totals: {
      tasks: tasks.length,
      planned,
      dispatched,
      skipped: planned - dispatched,
      answered,
      parseFailures: dispatched - answered,
      correct: correctCount,
      accuracy: dispatched === 0 ? 0 : round4(correctCount / dispatched),
      calls,
      promptTokens: banded.peak.promptTokens + banded.off_peak.promptTokens,
      cachedTokens: banded.peak.cachedTokens + banded.off_peak.cachedTokens,
      completionTokens: banded.peak.completionTokens + banded.off_peak.completionTokens,
      usd: totalUsd,
      cny: totalCny,
    },
    verdicts: {
      ceilingRespected: totalCny <= ceiling.cny + 1e-9 && calls <= ceiling.calls,
      planComplete: dispatched === planned,
      promptsHashed: items.every((item) => item.promptSha256.length === 64),
    },
    limitations: laneDispatchLimitations(lane, fullSplit),
  };
}

function subtractUsage(after: TokenUsage, before: TokenUsage): TokenUsage {
  return {
    promptTokens: after.promptTokens - before.promptTokens,
    cachedTokens: after.cachedTokens - before.cachedTokens,
    completionTokens: after.completionTokens - before.completionTokens,
  };
}

function hasUsage(usage: TokenUsage): boolean {
  return usage.promptTokens > 0 || usage.cachedTokens > 0 || usage.completionTokens > 0;
}

function turnOf(
  before: BandedUsage,
  after: BandedUsage,
  reply: ChatReply,
  fallbackBand: RateBand,
): LaneDispatchTurnInput {
  const peak = subtractUsage(after.peak, before.peak);
  if (hasUsage(peak)) return { reply: reply.text, usage: peak, band: 'peak', calls: reply.attempts };
  const offPeak = subtractUsage(after.off_peak, before.off_peak);
  if (hasUsage(offPeak)) return { reply: reply.text, usage: offPeak, band: 'off_peak', calls: reply.attempts };
  return {
    reply: reply.text,
    usage: {
      promptTokens: reply.promptTokens,
      cachedTokens: reply.cachedTokens,
      completionTokens: reply.completionTokens,
    },
    band: fallbackBand,
    calls: reply.attempts,
  };
}

function spentCny(client: LlmClient, model: string): number {
  return billOf(client.usage, model).usd * CNY_PER_USD;
}

async function budgetedChat(client: LlmClient, prompt: string, maxTokens: number): Promise<ChatReply | undefined> {
  try {
    return await client.chat(prompt, maxTokens, 0);
  } catch (error) {
    if (error instanceof MicrogliaError && error.code === 'MG_E_BUDGET_EXCEEDED') return undefined;
    throw error;
  }
}

export type LaneDispatchOptions = {
  readonly lane: LaneDispatchLane;
  readonly fixtureText: string;
  readonly client: LlmClient;
  /** Used only when a reply reports no usage, to place the call in the billing band the clock chose. */
  readonly now: () => Date;
  readonly model: string;
  readonly ceiling?: LaneDispatchCeiling;
  readonly limit?: number;
  /** Tasks in flight at once; absent or 1 keeps the sequential dispatch every earlier record used. */
  readonly concurrency?: number;
};

/** A positive integer pool width; refuses anything else rather than silently serializing it. */
export function checkedConcurrency(value: number | undefined): number {
  const concurrency = value ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  return concurrency;
}

/**
 * Turn a concurrent reply into the item's turn without reading a shared usage delta.
 *
 * The sequential path attributes a reply's usage by subtracting the client's running usage;
 * concurrent replies overlap in that running total, so the reply's own token counts are the only
 * per-call facts. The client copies those same numbers from the provider response, and the band is
 * read from the same clock the client bills with when the reply lands.
 */
export function turnFromReply(reply: ChatReply, band: RateBand): LaneDispatchTurnInput {
  return {
    reply: reply.text,
    usage: {
      promptTokens: reply.promptTokens,
      cachedTokens: reply.cachedTokens,
      completionTokens: reply.completionTokens,
    },
    band,
    calls: reply.attempts,
  };
}

/**
 * Run one lane against a real client, under the ceiling, and return the record.
 *
 * A call is only started when both ceilings still cover its worst case. A refusal ends the run with
 * `stop` naming the ceiling, and every item completed before the stop is kept.
 */
export async function dispatchLane(options: LaneDispatchOptions): Promise<LaneDispatchRecord> {
  const lane = laneDispatchLaneOf(options.lane);
  const model = pricedDispatchModel(options.model);
  const ceiling = checkedCeiling(
    options.ceiling ?? { calls: LANE_DISPATCH_CALL_CEILING, cny: LANE_DISPATCH_COST_CEILING_CNY },
  );
  const concurrency = checkedConcurrency(options.concurrency);
  const fixtureSha256 = sha256Hex(options.fixtureText);
  const tasks = laneTasks(lane, options.fixtureText);
  const planned = plannedCount(tasks.length, options.limit);
  const raw: RawLaneDispatchItem[] = [];
  let stop: LaneDispatchStop = 'completed';
  if (concurrency === 1) {
    for (const task of tasks.slice(0, planned)) {
      const prompt = lanePrompt(lane, task);
      if (options.client.stats.calls + 1 > ceiling.calls) {
        stop = 'call-ceiling';
        break;
      }
      if (
        spentCny(options.client, model) +
          worstCaseCallCny(prompt.length, LANE_DISPATCH_MAX_TOKENS, model) >
        ceiling.cny
      ) {
        stop = 'cost-ceiling';
        break;
      }
      const before = options.client.usage;
      const reply = await budgetedChat(options.client, prompt, LANE_DISPATCH_MAX_TOKENS);
      if (reply === undefined) {
        stop = 'call-ceiling';
        break;
      }
      raw.push({
        taskId: task.id,
        answer: turnOf(before, options.client.usage, reply, bandOf(options.now())),
      });
    }
  } else {
    let reservedCny = 0;
    for (let start = 0; start < planned && stop === 'completed'; start += concurrency) {
      const wave = tasks.slice(start, Math.min(start + concurrency, planned));
      const prompts = wave.map((task) => lanePrompt(lane, task));
      const accepted: { readonly task: LaneDispatchTask; readonly prompt: string; readonly worst: number }[] = [];
      let waveStop: LaneDispatchStop | undefined;
      for (let index = 0; index < wave.length; index += 1) {
        const prompt = prompts[index]!;
        if (options.client.stats.calls + accepted.length + 1 > ceiling.calls) {
          waveStop = 'call-ceiling';
          break;
        }
        const worst = worstCaseCallCny(prompt.length, LANE_DISPATCH_MAX_TOKENS, model);
        if (spentCny(options.client, model) + reservedCny + worst > ceiling.cny) {
          waveStop = 'cost-ceiling';
          break;
        }
        reservedCny += worst;
        accepted.push({ task: wave[index]!, prompt, worst });
      }
      if (accepted.length === 0) {
        stop = waveStop ?? 'completed';
        break;
      }
      const replies = await Promise.all(
        accepted.map(async (entry) => {
          const reply = await budgetedChat(options.client, entry.prompt, LANE_DISPATCH_MAX_TOKENS);
          return reply === undefined ? undefined : { reply, band: bandOf(options.now()) };
        }),
      );
      for (let index = 0; index < accepted.length; index += 1) {
        const landed = replies[index];
        if (landed === undefined) {
          stop = 'call-ceiling';
          break;
        }
        raw.push({ taskId: accepted[index]!.task.id, answer: turnFromReply(landed.reply, landed.band) });
      }
      reservedCny = 0;
      if (stop !== 'completed') break;
      if (waveStop !== undefined) {
        stop = waveStop;
        break;
      }
    }
  }
  return buildLaneDispatchRecord(
    {
      lane,
      arm: DISPATCH_ARM_EMPTY,
      model,
      ceiling,
      fixtureSha256,
      ...(options.limit === undefined ? {} : { limit: options.limit }),
    },
    options.fixtureText,
    raw,
    stop,
  );
}

/**
 * Recompute a record from its stored replies, token usage, bands and the fixture bytes.
 *
 * No key, no client and no network: every derived field is rebuilt by the same function the live
 * dispatch calls, so a drift surfaces as a byte difference rather than as a plausible number.
 */
export function replayLaneDispatch(record: LaneDispatchRecord, fixtureText: string): LaneDispatchRecord {
  if (record.schema !== LANE_DISPATCH_SCHEMA) {
    throw new RangeError(`dispatch record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LANE_DISPATCH_METRIC) {
    throw new RangeError(`dispatch record metric mismatch: ${String(record.metric)}`);
  }
  const raw: RawLaneDispatchItem[] = record.items.map((item) => ({
    taskId: item.id,
    answer: {
      reply: item.answer.reply,
      usage: {
        promptTokens: item.answer.usage.promptTokens,
        cachedTokens: item.answer.usage.cachedTokens,
        completionTokens: item.answer.usage.completionTokens,
      },
      band: item.answer.band,
      calls: item.answer.calls,
    },
  }));
  return buildLaneDispatchRecord(
    {
      lane: record.lane,
      arm: record.arm,
      model: record.model,
      ceiling: { calls: record.ceiling.calls, cny: record.ceiling.cny },
      fixtureSha256: record.fixture.sha256,
      ...(record.planned === record.fixture.tasks ? {} : { limit: record.planned }),
    },
    fixtureText,
    raw,
    record.stop,
  );
}

/** Deterministic lines a paid run prints and CI can compare against a committed record. */
export function laneDispatchLines(record: LaneDispatchRecord): string[] {
  return [
    `[lane-dispatch] lane=${record.lane} arm=${record.arm} model=${record.model}`,
    `[lane-dispatch] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(4)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[lane-dispatch] generation maxTokens=${String(record.generation.maxTokens)}`,
    `[lane-dispatch] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} skipped=${String(record.skipped)} stop=${record.stop}`,
    `[lane-dispatch] items answered=${String(record.totals.answered)} parseFailures=${String(record.totals.parseFailures)} correct=${String(record.totals.correct)} accuracy=${record.totals.accuracy.toFixed(4)}`,
    `[lane-dispatch] spend calls=${String(record.totals.calls)} promptTokens=${String(record.totals.promptTokens)} cachedTokens=${String(record.totals.cachedTokens)} completionTokens=${String(record.totals.completionTokens)} usd=${record.totals.usd.toFixed(4)} cny=${record.totals.cny.toFixed(4)}`,
    `[lane-dispatch] verdicts ceilingRespected=${formatBool(record.verdicts.ceilingRespected)} planComplete=${formatBool(record.verdicts.planComplete)} promptsHashed=${formatBool(record.verdicts.promptsHashed)}`,
  ];
}

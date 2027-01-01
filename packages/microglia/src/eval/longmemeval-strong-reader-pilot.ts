/**
 * R518: the stronger reader on the byte-identical prompt of the claimed 48k arm.
 *
 * ## What this round asks
 *
 * R515 measured the 19 comprehension misses of the claimed 48k arm as a reader ceiling: the gold
 * bullet is bullet 1 for 15 of 19, every answer token is present, only 10 of 19 answers occur
 * verbatim, 5 of 19 replies refuse and 16 of 19 miss again in the R512 replicate. R503 (one-call
 * Chain-of-Note), R508 (self-check) and R517 (decompose-then-answer) each refuted a rewrite of the
 * prompt. This round changes nothing but the model that reads it: the answer call runs on
 * `deepseek-v4-pro` with the exact prompt bytes R500 sent to `deepseek-flash`.
 *
 * ## Why the prompt is taken from the R500 record
 *
 * A model swap is a clean experiment only if the prompt is not also allowed to drift. The record
 * therefore renders each prompt from the pack text the R500 record itself stored and refuses any
 * task whose sha256 differs from the R500 `promptSha256` for that id, so `promptsMatchBaseline`
 * is a byte-level proof that the two arms read one prompt.
 *
 * ## Why the ceiling needs a projection fuse
 *
 * R516 priced the swap at CNY 12.1411 for 500 tasks by carrying the R500 answer call's cache
 * share (64.97%) onto the new model, and at CNY 27.9377 with no cache. R512 re-ran the identical
 * prompt and drew 98.19% cached; R517 opened a new instruction prefix and drew 0 of 4,709,022
 * prompt tokens. A cache is a strict-prefix per-model store, so a model it has never served is the
 * third case. The run projects its own measured bill to 500 tasks after every 20 dispatched tasks
 * and stops with `stop = projection-ceiling` when the projection exceeds the ceiling, instead of
 * spending the ceiling on a run that cannot finish.
 *
 * ## Order
 *
 * The 500 targets run in a registered order: the 19 comprehension misses first (in R500 record
 * order), then the other 41 misses, then the 440 tasks the claimed arm answered correctly. A run
 * cut by any ceiling therefore always carries a complete probe of the reader-ceiling population.
 */
import { createHash } from 'node:crypto';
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
  type MemoryLaneCandidate,
  type MemoryLanePack,
} from './memory-lane-adapters.js';
import type { LlmClient } from './model-client.js';

export const LME_STRONG_SCHEMA = 'microglia.longmemeval-strong-reader-pilot/1';
export const LME_STRONG_METRIC = 'longmemeval-strong-reader-pilot@same-prompt-stronger-reader/1';
export const LME_STRONG_FIXTURE_SCHEMA = 'microglia.longmemeval-strong-reader-targets/1';
export const LME_STRONG_FIXTURE_REL = 'eval/fixtures/longmemeval-strong-reader-targets-r518.json';
/** The treatment arm: the claimed 48k pack and prompt, read by the stronger model. */
export const LME_STRONG_ARM = 'cortex-notes-window-stem-time-budget48k-strong-reader';
/** The arm whose 500 tasks are the pilot's population and whose per-task outcomes are its targets. */
export const LME_STRONG_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
/** The reader model under test; the only variable against the baseline's `deepseek-flash`. */
export const LME_STRONG_READER_MODEL = 'deepseek-v4-pro';
/** The judge stays on the baseline's model so scoring is unchanged. */
export const LME_STRONG_JUDGE_MODEL = 'deepseek-flash';
/** The R500 generation row: 4,096 completion tokens, thinking off. */
export const LME_STRONG_ANSWER_MAX_TOKENS = 4096;
export const LME_STRONG_ANSWER_THINKING = 'off';
export const LME_STRONG_SAMPLE = 500;
export const LME_STRONG_BASELINE_CORRECT = 440;
export const LME_STRONG_WRONG_COUNT = 60;
export const LME_STRONG_COMPREHENSION_COUNT = 19;
/** Net recoveries needed to clear +1.5 pp on 500 tasks: 8 x 0.2 pp = +1.6 pp. */
export const LME_STRONG_RECOVERY_GATE = 8;
/** Answers unparsed tolerated on 500 tasks; the claimed 48k record had 1. */
export const LME_STRONG_PARSE_FAILURE_LIMIT = 1;
/** Tasks dispatched before the bill is first projected to the full split. */
export const LME_STRONG_FUSE_TASKS = 20;

export type StrongStop = 'completed' | 'call-ceiling' | 'cost-ceiling' | 'projection-ceiling';
export type StrongOutcome =
  | 'proceed'
  | 'retire'
  | 'probe-alive'
  | 'probe-dead'
  | 'incomplete';

export type StrongCall = {
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RawStrongItem = {
  readonly id: string;
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
};

export type StrongTargetRow = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly comprehension: boolean;
};

export type StrongTargets = {
  readonly schema: typeof LME_STRONG_FIXTURE_SCHEMA;
  readonly source: {
    readonly record: string;
    readonly recordSha256: string;
    readonly arm: string;
    readonly anatomy: string;
    readonly anatomySha256: string;
  };
  readonly rows: readonly StrongTargetRow[];
};

/** One item of the committed R500 record: the pack text the baseline rendered and its prompt hash. */
export type StrongBaselineItem = {
  readonly id: string;
  readonly promptSha256: string;
  readonly pack: MemoryLanePack;
};

export type StrongBaselineRecord = {
  readonly arm: string;
  readonly items: readonly StrongBaselineItem[];
};

export type StrongItem = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly comprehension: boolean;
  readonly answer: StrongCall;
  readonly judge?: StrongCall;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly correct: boolean;
  readonly recovered: boolean;
  readonly lost: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type StrongTotals = {
  readonly tasks: number;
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
  readonly correct: number;
  readonly baselineCorrect: number;
  readonly recovered: number;
  readonly lost: number;
  readonly net: number;
  readonly accuracy: number;
  readonly baselineAccuracy: number;
  readonly deltaPp: number;
};

export type StrongVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  readonly promptsMatchBaseline: boolean;
  readonly targetsMatched: boolean;
  readonly probeComplete: boolean;
  readonly parseGuard: boolean;
};

export type StrongVerdict = {
  readonly outcome: StrongOutcome;
  readonly correct: number;
  readonly baselineCorrect: number;
  readonly recovered: number;
  readonly lost: number;
  readonly net: number;
  readonly gate: number;
  readonly deltaPp: number;
  readonly probeTasks: number;
  readonly probeRecovered: number;
  readonly probeGate: number;
  readonly projectedFullCny: number;
};

export type StrongRecord = {
  readonly schema: typeof LME_STRONG_SCHEMA;
  readonly metric: typeof LME_STRONG_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_STRONG_ARM;
  readonly baseline: {
    readonly arm: typeof LME_STRONG_BASELINE_ARM;
    readonly correct: typeof LME_STRONG_BASELINE_CORRECT;
    readonly total: typeof LME_STRONG_SAMPLE;
  };
  readonly model: string;
  readonly judgeModel: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: {
    readonly answerMaxTokens: number;
    readonly answerThinking: string;
    readonly judgeMaxTokens: number;
    readonly judgeThinking: string;
  };
  readonly targets: {
    readonly sha256: string;
    readonly total: number;
    readonly wrong: number;
    readonly comprehension: number;
    readonly recordSha256: string;
  };
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: StrongStop;
  readonly items: readonly StrongItem[];
  readonly totals: StrongTotals;
  readonly verdicts: StrongVerdicts;
  readonly verdict: StrongVerdict;
  readonly limitations: readonly string[];
};

export const LME_STRONG_LIMITATIONS: readonly string[] = [
  "the pilot renders every prompt from the R500 record's own pack text and refuses a task whose prompt sha256 differs from that record, so the two arms read the same bytes and only the reader model differs",
  'the reader runs with thinking off at 4,096 completion tokens, the R500 generation row, so a thinking-on reader is a different registration and a different bill',
  'the judge stays on deepseek-flash with the official judge prompt, 512 tokens and thinking off, so scoring is unchanged between the arms',
  'tasks run in a registered order with the 19 comprehension misses first, so a run cut by a ceiling always carries the complete reader-ceiling probe and never states a full-split accuracy',
  'the bill is projected to 500 tasks after every 20 dispatched tasks and the run stops when the projection exceeds the ceiling, so a cache the new model does not inherit costs a probe rather than a ceiling',
  'baseline correctness comes from the claimed R500 record per task, so a task that was right there and wrong here is counted as a loss even when the difference is sampling noise inside the +/-2.2 pp replicate band R511 measured',
  'cost is priced from the stored token usage at the band each reply was answered in on the committed rate card with CNY at 7.2',
  'a parse failure is a reply that trims to nothing; it is scored wrong, counted in parseGuard, and one is tolerated because the claimed 48k record had one in 500',
];

const R500_RECORD_NAME = 'poc-memory-lane-full-lme-window-budget48k-r500';
const R515_ANATOMY_NAME = 'poc-longmemeval-comprehension-anatomy-r515';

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
 * The 500 targets in registered order: comprehension misses first, then the other misses, then the
 * tasks the claimed arm answered right. No question, reply or pack text is carried.
 */
export function deriveStrongTargets(
  record: unknown,
  recordSha256: string,
  anatomy: unknown,
  anatomySha256: string,
): StrongTargets {
  if (!isRecord(record) || !Array.isArray(record['items'])) {
    throw new RangeError('R500 record must carry an items array');
  }
  if (record['arm'] !== LME_STRONG_BASELINE_ARM) {
    throw new RangeError(`R500 record must be the ${LME_STRONG_BASELINE_ARM} arm`);
  }
  const rows: { readonly id: string; readonly baselineCorrect: boolean }[] = [];
  for (const item of record['items']) {
    if (
      !isRecord(item) ||
      typeof item['id'] !== 'string' ||
      item['id'] === '' ||
      typeof item['correct'] !== 'boolean'
    ) {
      throw new RangeError('R500 record item must carry an id and a correct boolean');
    }
    rows.push({ id: item['id'], baselineCorrect: item['correct'] });
  }
  if (rows.length !== LME_STRONG_SAMPLE) {
    throw new RangeError(
      `R500 record must carry ${String(LME_STRONG_SAMPLE)} items, got ${String(rows.length)}`,
    );
  }
  const correct = rows.filter((row) => row.baselineCorrect).length;
  if (correct !== LME_STRONG_BASELINE_CORRECT) {
    throw new RangeError(
      `R500 record must mark ${String(LME_STRONG_BASELINE_CORRECT)} correct tasks, got ${String(correct)}`,
    );
  }
  if (!isRecord(anatomy) || !Array.isArray(anatomy['rows'])) {
    throw new RangeError('R515 anatomy fixture must carry a rows array');
  }
  const comprehension = new Set<string>();
  for (const row of anatomy['rows']) {
    if (!isRecord(row) || typeof row['id'] !== 'string' || row['id'] === '') {
      throw new RangeError('R515 anatomy row must carry an id');
    }
    comprehension.add(row['id']);
  }
  if (comprehension.size !== LME_STRONG_COMPREHENSION_COUNT) {
    throw new RangeError(
      `R515 anatomy fixture must name ${String(LME_STRONG_COMPREHENSION_COUNT)} comprehension misses, got ${String(comprehension.size)}`,
    );
  }
  for (const id of comprehension) {
    const row = rows.find((candidate) => candidate.id === id);
    if (row === undefined) throw new RangeError(`R515 comprehension miss ${id} is not a R500 task`);
    if (row.baselineCorrect) {
      throw new RangeError(`R515 comprehension miss ${id} was answered right in R500`);
    }
  }
  const ordered: StrongTargetRow[] = [
    ...rows.filter((row) => comprehension.has(row.id)),
    ...rows.filter((row) => !comprehension.has(row.id) && !row.baselineCorrect),
    ...rows.filter((row) => row.baselineCorrect),
  ].map((row) => ({ ...row, comprehension: comprehension.has(row.id) }));
  return {
    schema: LME_STRONG_FIXTURE_SCHEMA,
    source: {
      record: R500_RECORD_NAME,
      recordSha256,
      arm: LME_STRONG_BASELINE_ARM,
      anatomy: R515_ANATOMY_NAME,
      anatomySha256,
    },
    rows: ordered,
  };
}

/** Structural validation of the targets fixture, including its registered order. */
export function checkStrongTargets(value: unknown): StrongTargets {
  if (!isRecord(value)) throw new RangeError('strong-reader targets must be an object');
  if (value['schema'] !== LME_STRONG_FIXTURE_SCHEMA) {
    throw new RangeError(`strong-reader targets schema must be ${LME_STRONG_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (!isRecord(source)) throw new RangeError('strong-reader targets source must be an object');
  for (const field of ['record', 'recordSha256', 'arm', 'anatomy', 'anatomySha256'] as const) {
    const text = source[field];
    if (typeof text !== 'string' || text === '') {
      throw new RangeError(`strong-reader targets source must name ${field}`);
    }
  }
  const rows = value['rows'];
  if (!Array.isArray(rows)) throw new RangeError('strong-reader targets rows must be an array');
  if (rows.length !== LME_STRONG_SAMPLE) {
    throw new RangeError(`strong-reader targets must number ${String(LME_STRONG_SAMPLE)} rows`);
  }
  const checked: StrongTargetRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      row['id'] === '' ||
      typeof row['baselineCorrect'] !== 'boolean' ||
      typeof row['comprehension'] !== 'boolean'
    ) {
      throw new RangeError(
        'strong-reader targets row must carry an id, a baselineCorrect and a comprehension flag',
      );
    }
    if (seen.has(row['id'])) throw new RangeError(`strong-reader targets row ${row['id']} repeats`);
    seen.add(row['id']);
    checked.push({
      id: row['id'],
      baselineCorrect: row['baselineCorrect'],
      comprehension: row['comprehension'],
    });
  }
  const wrong = checked.filter((row) => !row.baselineCorrect).length;
  if (wrong !== LME_STRONG_WRONG_COUNT) {
    throw new RangeError(
      `strong-reader targets must mark ${String(LME_STRONG_WRONG_COUNT)} wrong tasks, got ${String(wrong)}`,
    );
  }
  const comprehension = checked.filter((row) => row.comprehension).length;
  if (comprehension !== LME_STRONG_COMPREHENSION_COUNT) {
    throw new RangeError(
      `strong-reader targets must mark ${String(LME_STRONG_COMPREHENSION_COUNT)} comprehension misses, got ${String(comprehension)}`,
    );
  }
  const head = checked.slice(0, LME_STRONG_COMPREHENSION_COUNT).every((row) => row.comprehension);
  const tail = checked.slice(LME_STRONG_COMPREHENSION_COUNT).every((row) => !row.comprehension);
  if (!head || !tail) {
    throw new RangeError(
      `strong-reader targets must order the ${String(LME_STRONG_COMPREHENSION_COUNT)} comprehension misses first`,
    );
  }
  return {
    schema: LME_STRONG_FIXTURE_SCHEMA,
    source: {
      record: source['record'] as string,
      recordSha256: source['recordSha256'] as string,
      arm: source['arm'] as string,
      anatomy: source['anatomy'] as string,
      anatomySha256: source['anatomySha256'] as string,
    },
    rows: checked,
  };
}

/** Structural validation of the R500 record the pilot reads its baseline packs and hashes from. */
export function checkStrongBaseline(value: unknown): StrongBaselineRecord {
  if (!isRecord(value) || !Array.isArray(value['items'])) {
    throw new RangeError('baseline record must carry an items array');
  }
  if (value['arm'] !== LME_STRONG_BASELINE_ARM) {
    throw new RangeError(`baseline record must be the ${LME_STRONG_BASELINE_ARM} arm`);
  }
  const items: StrongBaselineItem[] = [];
  for (const item of value['items']) {
    if (
      !isRecord(item) ||
      typeof item['id'] !== 'string' ||
      item['id'] === '' ||
      typeof item['promptSha256'] !== 'string' ||
      !/^[0-9a-f]{64}$/.test(item['promptSha256'])
    ) {
      throw new RangeError('baseline record item must carry an id and a 64-hex promptSha256');
    }
    const pack = item['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string' || !Array.isArray(pack['ids'])) {
      throw new RangeError(`baseline record item ${item['id']}: pack must carry rendered and ids`);
    }
    items.push({
      id: item['id'],
      promptSha256: item['promptSha256'],
      pack: { rendered: pack['rendered'], ids: pack['ids'] as readonly string[] },
    });
  }
  return { arm: value['arm'], items };
}

function checkedRawItem(value: unknown): RawStrongItem {
  if (!isRecord(value)) throw new RangeError('strong-reader item must be an object');
  if (typeof value['id'] !== 'string' || value['id'] === '') {
    throw new RangeError('strong-reader item must carry an id');
  }
  if (!isTurnShape(value['answer'])) {
    throw new RangeError(`strong-reader item ${value['id']}: answer must be a turn`);
  }
  const judge = value['judge'];
  if (judge !== undefined && !isTurnShape(judge)) {
    throw new RangeError(`strong-reader item ${value['id']}: judge must be a turn when present`);
  }
  return {
    id: value['id'],
    answer: value['answer'],
    ...(judge === undefined ? {} : { judge }),
  };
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

function callOf(promptSha256: string, turn: DispatchTurnInput): StrongCall {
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

function bandedOf(calls: readonly StrongCall[]): BandedUsage {
  let banded: BandedUsage = EMPTY_BANDED;
  for (const call of calls) {
    banded =
      call.band === 'peak'
        ? { peak: addUsage(banded.peak, call.usage), off_peak: banded.off_peak }
        : { peak: banded.peak, off_peak: addUsage(banded.off_peak, call.usage) };
  }
  return banded;
}

function usdOf(calls: readonly StrongCall[], model: string): number {
  return billOf(bandedOf(calls), model).usd;
}

export type StrongPilotSpec = {
  readonly readerModel: string;
  readonly judgeModel: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
  readonly fixtureSha256: string;
};

/**
 * Build the record from stored replies. Pure and synchronous: the prompt is rendered from the R500
 * record's own pack, so every hash, decision, price and verdict is recomputable from the record.
 */
export function buildStrongRecord(
  spec: StrongPilotSpec,
  targets: StrongTargets,
  baseline: StrongBaselineRecord,
  fixtureText: string,
  rawItems: readonly RawStrongItem[],
  stop: StrongStop,
): StrongRecord {
  const readerModel = pricedDispatchModel(spec.readerModel);
  const judgeModel = pricedDispatchModel(spec.judgeModel);
  const tasks = longMemEvalTasks(JSON.parse(fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const targetById = new Map(targets.rows.map((row) => [row.id, row] as const));
  const baselineById = new Map(baseline.items.map((item) => [item.id, item] as const));
  for (const row of targets.rows) {
    if (!taskById.has(row.id)) throw new RangeError(`strong-reader target ${row.id} is not in the fixture`);
    if (!baselineById.has(row.id)) {
      throw new RangeError(`strong-reader target ${row.id} is missing from the R500 record`);
    }
  }
  const raw = rawItems.map(checkedRawItem);
  const seen = new Set<string>();
  for (const item of raw) {
    if (!targetById.has(item.id)) {
      throw new RangeError(`strong-reader item ${item.id} is not a target row`);
    }
    if (seen.has(item.id)) throw new RangeError(`strong-reader item ${item.id} repeats`);
    seen.add(item.id);
  }
  const items: StrongItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const row = targetById.get(entry.id)!;
    const base = baselineById.get(entry.id)!;
    const prompt = renderLongMemEvalPrompt(task, base.pack, 'memory-only', 'plain');
    const promptSha = sha256Hex(prompt);
    if (promptSha !== base.promptSha256) {
      throw new RangeError(
        `strong-reader item ${entry.id}: prompt bytes drifted from the R500 record`,
      );
    }
    const answer = callOf(promptSha, entry.answer);
    const candidate: MemoryLaneCandidate | undefined = parseMemoryLaneCandidate(
      entry.answer.reply,
      'plain',
    );
    if (entry.judge !== undefined && candidate === undefined) {
      throw new RangeError(
        `strong-reader item ${entry.id}: a judge turn was recorded for an unparseable answer`,
      );
    }
    const judge =
      entry.judge === undefined
        ? undefined
        : callOf(sha256Hex(longMemEvalJudgePrompt(task, candidate!)), entry.judge);
    const judgeVerdict = entry.judge === undefined ? null : parseJudgeVerdict(entry.judge.reply);
    const correct = judgeVerdict === 'yes';
    const usd =
      usdOf([answer], readerModel) + (judge === undefined ? 0 : usdOf([judge], judgeModel));
    items.push({
      id: entry.id,
      baselineCorrect: row.baselineCorrect,
      comprehension: row.comprehension,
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
  const answers = items.map((item) => item.answer);
  const judges = items.flatMap((item) => (item.judge === undefined ? [] : [item.judge]));
  const everyCall = [...answers, ...judges];
  const totalUsd = usdOf(answers, readerModel) + usdOf(judges, judgeModel);
  const everyBanded = bandedOf(everyCall);
  const totalUsage = {
    promptTokens: everyBanded.peak.promptTokens + everyBanded.off_peak.promptTokens,
    cachedTokens: everyBanded.peak.cachedTokens + everyBanded.off_peak.cachedTokens,
    completionTokens: everyBanded.peak.completionTokens + everyBanded.off_peak.completionTokens,
  };
  const recovered = items.filter((item) => item.recovered).length;
  const lost = items.filter((item) => item.lost).length;
  const parsed = items.filter((item) => item.parsed).length;
  const judgeCalls = judges.length;
  const correct = items.filter((item) => item.correct).length;
  const baselineCorrect = items.filter((item) => item.baselineCorrect).length;
  const callCount = everyCall.reduce((sum, call) => sum + call.calls, 0);
  const accuracy = Math.round((correct / LME_STRONG_SAMPLE) * 10000) / 10000;
  const baselineAccuracy = Math.round((baselineCorrect / LME_STRONG_SAMPLE) * 10000) / 10000;
  const cny = round4(totalUsd * CNY_PER_USD);
  const totals: StrongTotals = {
    tasks: items.length,
    answers: items.length,
    judgeCalls,
    calls: callCount,
    ...totalUsage,
    usd: totalUsd,
    cny,
    parsed,
    parseFailures: items.length - parsed,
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
    everyCall.length > 0 && everyCall.every((call) => /^[0-9a-f]{64}$/.test(call.promptSha256));
  const promptsMatchBaseline =
    items.length > 0 &&
    items.every((item) => item.answer.promptSha256 === baselineById.get(item.id)!.promptSha256);
  const judgeComplete = dispatched > 0 && items.every((item) => !item.parsed || item.judge !== undefined);
  const probeTasks = items.filter((item) => item.comprehension).length;
  const probeRecovered = items.filter((item) => item.comprehension && item.correct).length;
  const probeComplete = probeTasks === LME_STRONG_COMPREHENSION_COUNT;
  const parseFailures = totals.parseFailures;
  const verdicts: StrongVerdicts = {
    ceilingRespected: totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny,
    planComplete,
    judgeComplete,
    promptsHashed,
    promptsMatchBaseline,
    targetsMatched: dispatched === planned && items.every((item) => targetById.has(item.id)),
    probeComplete,
    parseGuard: parseFailures <= LME_STRONG_PARSE_FAILURE_LIMIT,
  };
  const clean = planComplete && judgeComplete && promptsMatchBaseline && verdicts.parseGuard;
  const outcome: StrongOutcome = clean
    ? totals.net >= LME_STRONG_RECOVERY_GATE
      ? 'proceed'
      : 'retire'
    : probeComplete && judgeComplete && stop !== 'completed'
      ? probeRecovered >= LME_STRONG_RECOVERY_GATE
        ? 'probe-alive'
        : 'probe-dead'
      : 'incomplete';
  return {
    schema: LME_STRONG_SCHEMA,
    metric: LME_STRONG_METRIC,
    lane: 'longmemeval-s',
    arm: LME_STRONG_ARM,
    baseline: {
      arm: LME_STRONG_BASELINE_ARM,
      correct: LME_STRONG_BASELINE_CORRECT,
      total: LME_STRONG_SAMPLE,
    },
    model: readerModel,
    judgeModel,
    ceiling: {
      calls: spec.ceiling.calls,
      cny: spec.ceiling.cny,
      cnyPerUsd: CNY_PER_USD,
    },
    generation: {
      answerMaxTokens: LME_STRONG_ANSWER_MAX_TOKENS,
      answerThinking: LME_STRONG_ANSWER_THINKING,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
      judgeThinking: MEMORY_LANE_JUDGE_THINKING,
    },
    targets: {
      sha256: spec.targetsSha256,
      total: planned,
      wrong: targets.rows.filter((row) => !row.baselineCorrect).length,
      comprehension: targets.rows.filter((row) => row.comprehension).length,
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
      gate: LME_STRONG_RECOVERY_GATE,
      deltaPp: totals.deltaPp,
      probeTasks,
      probeRecovered,
      probeGate: LME_STRONG_RECOVERY_GATE,
      projectedFullCny: dispatched === 0 ? 0 : round4((cny / dispatched) * LME_STRONG_SAMPLE),
    },
    limitations: LME_STRONG_LIMITATIONS,
  };
}

/**
 * Replay a stored record from its replies against the targets, the R500 record and the fixture.
 */
export function replayStrongPilot(
  record: StrongRecord,
  targets: StrongTargets,
  baseline: StrongBaselineRecord,
  fixtureText: string,
): StrongRecord {
  if (record.schema !== LME_STRONG_SCHEMA) {
    throw new RangeError(`strong-reader record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_STRONG_METRIC) {
    throw new RangeError(`strong-reader record metric mismatch: ${String(record.metric)}`);
  }
  if (record.targets.total !== targets.rows.length) {
    throw new RangeError(
      `strong-reader record names ${String(record.targets.total)} targets, the fixture ${String(targets.rows.length)}`,
    );
  }
  if (record.targets.recordSha256 !== targets.source.recordSha256) {
    throw new RangeError('strong-reader record targets a different R500 record');
  }
  if (sha256Hex(fixtureText) !== record.fixture.sha256) {
    throw new RangeError('strong-reader fixture does not match the record sha256');
  }
  const turn = (value: StrongCall): DispatchTurnInput => ({
    reply: value.reply,
    usage: { ...value.usage },
    band: value.band,
    calls: value.calls,
  });
  const raw: RawStrongItem[] = record.items.map((item) => ({
    id: item.id,
    answer: turn(item.answer),
    ...(item.judge === undefined ? {} : { judge: turn(item.judge) }),
  }));
  return buildStrongRecord(
    {
      readerModel: record.model,
      judgeModel: record.judgeModel,
      ceiling: { calls: record.ceiling.calls, cny: record.ceiling.cny },
      targetsSha256: record.targets.sha256,
      fixtureSha256: record.fixture.sha256,
    },
    targets,
    baseline,
    fixtureText,
    raw,
    record.stop,
  );
}

export type StrongRunOptions = {
  readonly targets: StrongTargets;
  readonly baseline: StrongBaselineRecord;
  readonly fixtureText: string;
  readonly reader: LlmClient;
  readonly judge: LlmClient;
  readonly now: () => Date;
  readonly readerModel: string;
  readonly judgeModel: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
};

type CallResult =
  | { readonly ok: true; readonly turn: DispatchTurnInput }
  | { readonly ok: false; readonly stop: StrongStop };

function spentOf(options: StrongRunOptions, readerModel: string, judgeModel: string): number {
  return (
    billOf(options.reader.usage, readerModel).usd * CNY_PER_USD +
    billOf(options.judge.usage, judgeModel).usd * CNY_PER_USD
  );
}

async function callUnderCeiling(
  options: StrongRunOptions,
  client: LlmClient,
  model: string,
  prompt: string,
  maxTokens: number,
  thinking?: 'off',
): Promise<CallResult> {
  const calls = options.reader.stats.calls + options.judge.stats.calls;
  if (calls + 1 > options.ceiling.calls) return { ok: false, stop: 'call-ceiling' };
  const readerModel = pricedDispatchModel(options.readerModel);
  const judgeModel = pricedDispatchModel(options.judgeModel);
  if (
    spentOf(options, readerModel, judgeModel) + worstCaseCallCny(prompt.length, maxTokens, model) >
    options.ceiling.cny
  ) {
    return { ok: false, stop: 'cost-ceiling' };
  }
  const before = client.usage;
  const reply = await budgetedChat(client, prompt, maxTokens, thinking);
  if (reply === undefined) return { ok: false, stop: 'call-ceiling' };
  return { ok: true, turn: turnOf(before, client.usage, reply, bandOf(options.now())) };
}

/**
 * Run the paid pilot in the registered order under both ceilings and the projection fuse.
 */
export async function runStrongPilot(options: StrongRunOptions): Promise<StrongRecord> {
  const readerModel = pricedDispatchModel(options.readerModel);
  const judgeModel = pricedDispatchModel(options.judgeModel);
  const tasks = longMemEvalTasks(JSON.parse(options.fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const baselineById = new Map(options.baseline.items.map((item) => [item.id, item] as const));
  const raw: RawStrongItem[] = [];
  let stop: StrongStop = 'completed';
  for (const row of options.targets.rows) {
    const task = taskById.get(row.id);
    if (task === undefined) throw new RangeError(`strong-reader target ${row.id} is not in the fixture`);
    const base = baselineById.get(row.id);
    if (base === undefined) {
      throw new RangeError(`strong-reader target ${row.id} is missing from the R500 record`);
    }
    const prompt = renderLongMemEvalPrompt(task, base.pack, 'memory-only', 'plain');
    const answered = await callUnderCeiling(
      options,
      options.reader,
      readerModel,
      prompt,
      LME_STRONG_ANSWER_MAX_TOKENS,
      LME_STRONG_ANSWER_THINKING,
    );
    if (!answered.ok) {
      stop = answered.stop;
      break;
    }
    const candidate = parseMemoryLaneCandidate(answered.turn.reply, 'plain');
    if (candidate === undefined) {
      raw.push({ id: row.id, answer: answered.turn });
    } else {
      const judged = await callUnderCeiling(
        options,
        options.judge,
        judgeModel,
        longMemEvalJudgePrompt(task, candidate),
        MEMORY_LANE_JUDGE_MAX_TOKENS,
        MEMORY_LANE_JUDGE_THINKING,
      );
      if (!judged.ok) {
        raw.push({ id: row.id, answer: answered.turn });
        stop = judged.stop;
        break;
      }
      raw.push({ id: row.id, answer: answered.turn, judge: judged.turn });
    }
    if (raw.length >= LME_STRONG_FUSE_TASKS && raw.length % LME_STRONG_FUSE_TASKS === 0) {
      const projected = (spentOf(options, readerModel, judgeModel) / raw.length) * LME_STRONG_SAMPLE;
      if (projected > options.ceiling.cny) {
        stop = 'projection-ceiling';
        break;
      }
    }
  }
  return buildStrongRecord(
    {
      readerModel,
      judgeModel,
      ceiling: options.ceiling,
      targetsSha256: options.targetsSha256,
      fixtureSha256: sha256Hex(options.fixtureText),
    },
    options.targets,
    options.baseline,
    options.fixtureText,
    raw,
    stop,
  );
}

/** The readback lines a run prints and a replay reprints. */
export function strongLines(record: StrongRecord): string[] {
  const { totals, verdict, verdicts } = record;
  return [
    `[longmemeval-strong-reader] arm=${record.arm} baseline=${record.baseline.arm} reader=${record.model} judge=${record.judgeModel}`,
    `[longmemeval-strong-reader] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(2)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[longmemeval-strong-reader] generation answerMaxTokens=${String(record.generation.answerMaxTokens)} answerThinking=${record.generation.answerThinking} judgeMaxTokens=${String(record.generation.judgeMaxTokens)} judgeThinking=${record.generation.judgeThinking}`,
    `[longmemeval-strong-reader] targets sha256=${record.targets.sha256} total=${String(record.targets.total)} wrong=${String(record.targets.wrong)} comprehension=${String(record.targets.comprehension)} recordSha256=${record.targets.recordSha256}`,
    `[longmemeval-strong-reader] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} stop=${record.stop}`,
    `[longmemeval-strong-reader] answers=${String(totals.answers)} judges=${String(totals.judgeCalls)} parsed=${String(totals.parsed)} parseFailures=${String(totals.parseFailures)} correct=${String(totals.correct)} baselineCorrect=${String(totals.baselineCorrect)} recovered=${String(totals.recovered)} lost=${String(totals.lost)} net=${String(totals.net)} accuracy=${totals.accuracy.toFixed(4)} deltaPp=${totals.deltaPp.toFixed(2)}`,
    `[longmemeval-strong-reader] spend calls=${String(totals.calls)} promptTokens=${String(totals.promptTokens)} cachedTokens=${String(totals.cachedTokens)} completionTokens=${String(totals.completionTokens)} usd=${totals.usd.toFixed(4)} cny=${totals.cny.toFixed(4)}`,
    `[longmemeval-strong-reader] verdicts ceilingRespected=${formatBool(verdicts.ceilingRespected)} planComplete=${formatBool(verdicts.planComplete)} judgeComplete=${formatBool(verdicts.judgeComplete)} promptsHashed=${formatBool(verdicts.promptsHashed)} promptsMatchBaseline=${formatBool(verdicts.promptsMatchBaseline)} targetsMatched=${formatBool(verdicts.targetsMatched)} probeComplete=${formatBool(verdicts.probeComplete)} parseGuard=${formatBool(verdicts.parseGuard)}`,
    `[longmemeval-strong-reader] verdict outcome=${verdict.outcome} probeRecovered=${String(verdict.probeRecovered)}/${String(verdict.probeTasks)} probeGate=${String(verdict.probeGate)} projectedFullCny=${verdict.projectedFullCny.toFixed(4)} net=${String(verdict.net)} gate=${String(verdict.gate)} deltaPp=${verdict.deltaPp.toFixed(2)}`,
  ];
}

/**
 * R526: the 500-task paired accuracy arm for the rewrite selector.
 *
 * ## What this arm is
 *
 * R524 and R525 put the selector on the query side: one `deepseek-flash` call rewrites a question
 * into search terms, and the same idf-weighted ranker over the same haystack moved answer-session
 * recall at top-2 from 409 to 471 of 500 and covered all eight R506 recoveries at top-2 at a
 * priced plan of CNY 5.1727 against the CNY 6 arm ceiling. R506 had shown that a write-side fact
 * index — one extraction call per session, notes stored as cortex memories, the claimed 48k read
 * side unchanged — recovered 8 of 22 coverage misses when every session was extracted; extracting
 * every session on the full split costs CNY 98.65, which is why the selector has to pick first.
 *
 * This arm is the registration R525 authorised: for every released task, rewrite the question,
 * rank the sessions with the idf-weighted expansion ranker, extract dated notes from the top two
 * sessions (one extraction call each), answer from those notes with the claimed 48k read side
 * unchanged (stemming, 48 hits, 48,000 characters, memory-only pack, plain answer), and judge the
 * answer with the ported official LongMemEval prompt. The staged baseline is the committed R500
 * record `cortex-notes-window-stem-time-budget48k` (440/500 = 88.0%), the same staged-baseline
 * design R503 registered; the pair is an exact two-sided McNemar test over the 500 tasks with a
 * registered gate of +1.5 pp net and alpha 0.05.
 *
 * ## Why the record can be replayed byte for byte
 *
 * Every derived field is a pure function of the stored replies: terms are re-parsed from the
 * rewrite reply, the selected sessions are re-ranked from the terms and the released fixture,
 * notes are re-parsed from the extraction replies, the pack is re-rendered from a fresh cortex
 * store holding exactly those notes, the answer prompt is re-rendered from the pack, the judge
 * verdict, per-item cost, pair statistics and verdict are recomputed. A tampered reply, pack,
 * cost or number therefore cannot survive `replayRewriteArmRecord`.
 */
import { createHash } from 'node:crypto';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import {
  EMPTY_BANDED,
  addUsage,
  bandOf,
  billOf,
  type BandedUsage,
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
  type MemoryLanePack,
} from './memory-lane-adapters.js';
import { cortexLanePack, laneChunks } from './memory-lane-cortex-arm.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';
import {
  buildSessionExtractPrompt,
  extractNoteItems,
  parseExtractedNotes,
  type ExtractCall,
} from './longmemeval-extract-pilot.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import {
  buildExpansionPrompt,
  idfWeight,
  parseExpansionTerms,
  rankByWeights,
} from './longmemeval-query-expansion.js';
import { locusTargets, selectorTasks, type RewriteTask } from './longmemeval-rewrite-selector.js';
import { exactMcNemarP, netInterval } from './read-gate-power.js';
import type { LlmClient } from './model-client.js';

export const LME_RWA_SCHEMA = 'microglia.longmemeval-rewrite-arm/1';
export const LME_RWA_METRIC = 'longmemeval-rewrite-arm@rewrite-top2-extract@paired-500/1';
export const LME_RWA_RECORD = 'poc-longmemeval-rewrite-arm-r526';
/** The arm this record measures: rewrite selection, top-2 extraction, the claimed 48k read side. */
export const LME_RWA_ARM = 'cortex-notes-rewrite-top2-extract-stem-time';
/** The staged baseline: the committed R500 48k record, 440/500 = 88.0%. */
export const LME_RWA_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
export const LME_RWA_BASELINE_RECORD = 'poc-memory-lane-full-lme-window-budget48k-r500';
export const LME_RWA_BASELINE_CORRECT = 440;
export const LME_RWA_BASELINE_CNY = 2.9952;
export const LME_RWA_BASELINE_CALLS = 999;
export const LME_RWA_TASKS = 500;
/** Sessions extracted per task: the k R525 found affordable and covering all eight recoveries. */
export const LME_RWA_K = 2;
/** Ceilings of the paid run: 2,500 planned calls (500 rewrites, 1,000 extractions, 500 answers, 500 judges). */
export const LME_RWA_CALLS = 3000;
export const LME_RWA_CNY = 9;
export const LME_RWA_REWRITE_MAX_TOKENS = 160;
export const LME_RWA_EXTRACT_MAX_TOKENS = 320;
export const LME_RWA_LIMIT = 48;
export const LME_RWA_MAX_CHARS = 48_000;
export const LME_RWA_REWRITE_THINKING = 'off';
export const LME_RWA_EXTRACT_THINKING = 'off';
export const LME_RWA_DELTA_GATE_PP = 1.5;
export const LME_RWA_NET_GATE = 8;
export const LME_RWA_ALPHA = 0.05;
/** Unparsed answers the treatment may leave before the round is an answer-allowance finding (R503's limit). */
export const LME_RWA_PARSE_FAILURE_LIMIT = 10;

export const LME_RWA_LIMITATIONS: readonly string[] = [
  'the staged baseline is the committed R500 48k record (440/500); only the treatment arm is dispatched fresh and the pair is an exact McNemar test of the treatment outcomes against that committed board',
  'the treatment replaces the deterministic 48k window pack with notes extracted from the top two sessions the idf rewrite ranking selects: one rewrite call, two extraction calls, one answer call and one judge call per task',
  'notes come from two sessions only, so a task whose evidence lies in a ranked-out session, or that needs facts pooled across many sessions, can only lose; the pair measures that harm, it does not assume it away',
  'sessions whose extraction reply names no durable fact contribute no note; a task whose selected sessions both return none stores an empty pack and answers from it',
  'extraction and the judge run with thinking off; the answer runs at the lane answer allowance of 4,096 tokens with the lane default thinking setting',
  'stores are cortex EmbeddedMemory over CortexJournal on the in-memory storage, created fresh per task; the committed 48k record was produced on cortex SqliteStorage',
  'the judge is the ported official LongMemEval prompt sent to the dispatch model with thinking off at 512 tokens, not the official gpt-4o judge',
  'cost is priced from the stored token usage at the band each reply was answered in on the committed deepseek-flash rate card with CNY at 7.2',
  'a task cut by a ceiling refusal is dropped from the record; the calls it already made are spent but not counted in the totals',
];

export type RewriteArmStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
export type RewriteArmOutcome = 'claim' | 'retire' | 'answer_allowance' | 'incomplete';

export type RewriteArmCall = ExtractCall;

export type RewriteArmRawItem = {
  readonly id: string;
  readonly rewrite: DispatchTurnInput;
  readonly extraction: readonly DispatchTurnInput[];
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
};

export type RewriteArmItem = {
  readonly id: string;
  readonly questionType: string;
  readonly rewrite: RewriteArmCall;
  readonly terms: readonly string[];
  readonly selected: readonly number[];
  readonly extraction: readonly RewriteArmCall[];
  readonly notes: number;
  readonly pack: MemoryLanePack;
  readonly answer: RewriteArmCall;
  readonly judge?: RewriteArmCall;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly correct: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type RewriteArmSelection = {
  readonly k: number;
  readonly ansRecall: number;
  readonly tokRecall: number;
  readonly missCovered: number;
  readonly recoveredCovered: number;
};

export type RewriteArmTotals = {
  readonly tasks: number;
  readonly calls: number;
  readonly rewriteCalls: number;
  readonly extractionCalls: number;
  readonly answerCalls: number;
  readonly judgeCalls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly terms: number;
  readonly notes: number;
  readonly packChars: number;
  readonly emptyExtractions: number;
  readonly parsed: number;
  readonly parseFailures: number;
  readonly judged: number;
  readonly correct: number;
  readonly accuracy: number;
};

export type RewriteArmPair = {
  readonly from: 'baseline';
  readonly to: 'treatment';
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly both: number;
  readonly neither: number;
  readonly net: number;
  readonly deltaPp: number;
  readonly discordance: number;
  readonly mcnemarP: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
};

export type RewriteArmGates = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  readonly bandOk: boolean;
  readonly parseOk: boolean;
  readonly baselineOk: boolean;
  readonly deltaGateOk: boolean;
  readonly mcnemarOk: boolean;
};

export type RewriteArmVerdict = {
  readonly outcome: RewriteArmOutcome;
  readonly claim: boolean;
  readonly reason: string;
};

export type RewriteArmRecord = {
  readonly schema: typeof LME_RWA_SCHEMA;
  readonly metric: typeof LME_RWA_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_RWA_ARM;
  readonly baseline: {
    readonly arm: string;
    readonly record: string;
    readonly sha256: string;
    readonly correct: number;
    readonly total: number;
    readonly cny: number;
    readonly calls: number;
  };
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: {
    readonly rewriteMaxTokens: number;
    readonly extractionMaxTokens: number;
    readonly answerMaxTokens: number;
    readonly judgeMaxTokens: number;
    readonly rewriteThinking: string;
    readonly extractionThinking: string;
    readonly judgeThinking: string;
  };
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly selection: RewriteArmSelection;
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: RewriteArmStop;
  readonly items: readonly RewriteArmItem[];
  readonly totals: RewriteArmTotals;
  readonly pair: RewriteArmPair;
  readonly gainsByType: Readonly<Record<string, number>>;
  readonly lossesByType: Readonly<Record<string, number>>;
  readonly gates: RewriteArmGates;
  readonly verdict: RewriteArmVerdict;
  readonly limitations: readonly string[];
};

export type RewriteArmBaseline = {
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
  /** Task id to whether the baseline answered it right; the pair is counted over these. */
  readonly outcomes: Readonly<Record<string, boolean>>;
};

export type RewriteArmSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly fixtureText: string;
  readonly locusText: string;
  readonly r514Text: string;
  readonly baseline: RewriteArmBaseline;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function formatBool(value: boolean): string {
  return value ? 'true' : 'false';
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

function checkedRawItem(value: unknown): RewriteArmRawItem {
  if (!isRecord(value)) throw new RangeError('rewrite arm item must be an object');
  const id = value['id'];
  if (typeof id !== 'string' || id === '') throw new RangeError('rewrite arm item must carry an id');
  if (!isTurnShape(value['rewrite'])) throw new RangeError(`rewrite arm item ${id}: rewrite must be a turn`);
  const extraction = value['extraction'];
  if (!Array.isArray(extraction) || !extraction.every(isTurnShape)) {
    throw new RangeError(`rewrite arm item ${id}: extraction must be a turn array`);
  }
  if (!isTurnShape(value['answer'])) throw new RangeError(`rewrite arm item ${id}: answer must be a turn`);
  const judge = value['judge'];
  if (judge !== undefined && !isTurnShape(judge)) {
    throw new RangeError(`rewrite arm item ${id}: judge must be a turn when present`);
  }
  return {
    id,
    rewrite: value['rewrite'],
    extraction,
    answer: value['answer'],
    ...(judge === undefined ? {} : { judge }),
  };
}

/**
 * The full idf-weighted session ranking of one task: session indexes ordered best first.
 *
 * Same formula as R525's `idf` condition: the union of the question tokens and the rewrite terms
 * is weighted `1 + ln((N+1)/(df+1))` and sessions are scored by the sum over matched tokens, with
 * ties keeping session order. Returning the whole order is what lets the arm take the top k.
 */
export function idfOrderOf(task: RewriteTask, terms: readonly string[]): readonly number[] {
  const sets = task.sessions.map((session) => new Set(contentTokens(session.text)));
  const union = [...new Set([...task.questionTokens, ...terms])];
  const df = new Map<string, number>();
  for (const token of union) {
    let count = 0;
    for (const set of sets) if (set.has(token)) count += 1;
    df.set(token, count);
  }
  const positions = rankByWeights(
    sets,
    union.map((token) => ({ token, weight: idfWeight(task.sessions.length, df.get(token)!) })),
  );
  const order = new Array<number>(task.sessions.length);
  positions.forEach((position, index) => {
    order[position - 1] = index;
  });
  return order;
}

/** The top-k session indexes of one task under the idf-weighted expansion ranking. */
export function topSessionsOf(task: RewriteTask, terms: readonly string[], k: number): readonly number[] {
  return idfOrderOf(task, terms).slice(0, k);
}

/** The session statements one task's extraction prompt is built from, in ranked session order. */
export function sessionStatementsOf(task: LongMemEvalTask): readonly string[] {
  return laneChunks(task, 'session', true).map((chunk) => chunk.statement);
}

/**
 * The notes pack of the selected sessions: extractNoteItems for each selected session, a fresh
 * cortex EmbeddedMemory over CortexJournal, and the claimed 48k read side (stemming, 48 hits,
 * 48,000 characters, memory-only notes pack).
 */
export async function notesPackOf(
  task: LongMemEvalTask,
  selected: readonly number[],
  groups: readonly (readonly string[])[],
): Promise<{ readonly pack: MemoryLanePack; readonly notes: number }> {
  if (selected.length !== groups.length) {
    throw new RangeError(
      `rewrite arm task ${task.id}: ${String(selected.length)} selected sessions for ${String(groups.length)} note groups`,
    );
  }
  const memory = await EmbeddedMemory.open(
    new CortexJournal({ storage: new InMemoryCortexStorage() }),
  );
  let notes = 0;
  for (let index = 0; index < selected.length; index += 1) {
    const group = groups[index]!;
    notes += group.length;
    for (const item of extractNoteItems(task, selected[index]!, group)) await memory.putKnowledge(item);
  }
  const pack = await cortexLanePack(memory, task, {
    limit: LME_RWA_LIMIT,
    maxChars: LME_RWA_MAX_CHARS,
    stemming: true,
    granularity: 'window',
    time: true,
  });
  await memory.close();
  return { pack, notes };
}

type LedgerRow = { readonly miss: boolean; readonly recovered: boolean };

/** The coverage-miss and recovery flags of the committed R514 fixture, keyed by task id. */
function missLedgerOf(text: string): ReadonlyMap<string, LedgerRow> {
  const doc = JSON.parse(text) as unknown;
  if (!isRecord(doc) || !Array.isArray(doc['rows'])) {
    throw new RangeError('R514 fixture must carry a rows array');
  }
  const ledger = new Map<string, LedgerRow>();
  for (const row of doc['rows'] as readonly unknown[]) {
    if (!isRecord(row) || typeof row['id'] !== 'string') {
      throw new RangeError('R514 row must carry an id');
    }
    const miss = row['missClass'];
    if (miss !== null && typeof miss !== 'string') {
      throw new RangeError(`R514 row ${row['id']} missClass must be null or a string`);
    }
    if (typeof row['recovered'] !== 'boolean') {
      throw new RangeError(`R514 row ${row['id']} must carry a recovered flag`);
    }
    ledger.set(row['id'], { miss: miss !== null, recovered: row['recovered'] });
  }
  return ledger;
}

function callOf(promptSha256: string, turn: DispatchTurnInput): RewriteArmCall {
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

function bandedTurns(turns: readonly RewriteArmCall[]): BandedUsage {
  let peak = EMPTY_BANDED.peak;
  let offPeak = EMPTY_BANDED.off_peak;
  for (const turn of turns) {
    if (turn.band === 'peak') peak = addUsage(peak, turn.usage);
    else offPeak = addUsage(offPeak, turn.usage);
  }
  return { peak, off_peak: offPeak };
}

function bestRank(
  indices: readonly number[],
  positionOf: ReadonlyMap<number, number>,
): number | null {
  let best = Number.POSITIVE_INFINITY;
  for (const index of indices) best = Math.min(best, positionOf.get(index)!);
  return best === Number.POSITIVE_INFINITY ? null : best;
}

/**
 * Pair statistics of the treatment against the staged R500 board.
 *
 * Exact two-sided McNemar over the tasks both arms answered, with the Wilson interval on the
 * discordant split scaled to points, the same arithmetic R503 used for a staged baseline.
 */
export function pairOf(
  items: readonly { readonly id: string; readonly correct: boolean }[],
  baseline: Readonly<Record<string, boolean>>,
): RewriteArmPair {
  let gains = 0;
  let losses = 0;
  let both = 0;
  let neither = 0;
  for (const item of items) {
    const before = baseline[item.id];
    if (typeof before !== 'boolean') {
      throw new RangeError(`the staged baseline carries no outcome for task ${item.id}`);
    }
    if (before && item.correct) both += 1;
    else if (!before && !item.correct) neither += 1;
    else if (item.correct) gains += 1;
    else losses += 1;
  }
  const pairs = items.length;
  const net = gains - losses;
  const interval = netInterval(gains, losses, pairs);
  return {
    from: 'baseline',
    to: 'treatment',
    pairs,
    gains,
    losses,
    both,
    neither,
    net,
    deltaPp: pairs === 0 ? 0 : round4((100 * net) / pairs),
    discordance: pairs === 0 ? 0 : round4((gains + losses) / pairs),
    mcnemarP: round6(exactMcNemarP(gains, losses)),
    ciLowPp: interval.ciLowPp,
    ciHighPp: interval.ciHighPp,
  };
}

/**
 * The registered verdict rule over the gates and the pair, named so a test can exercise every
 * branch without building a record.
 */
export function verdictOf(
  gates: RewriteArmGates,
  pair: RewriteArmPair,
  run: {
    readonly stop: RewriteArmStop;
    readonly items: number;
    readonly tasks: number;
    readonly parseFailures: number;
  },
): RewriteArmVerdict {
  if (!gates.planComplete || !gates.judgeComplete) {
    return {
      outcome: 'incomplete',
      claim: false,
      reason: `stop ${run.stop} after ${String(run.items)} of ${String(run.tasks)} tasks: nothing is claimed`,
    };
  }
  if (!gates.parseOk) {
    return {
      outcome: 'answer_allowance',
      claim: false,
      reason: `${String(run.parseFailures)} unparsed answers exceed the allowance of ${String(LME_RWA_PARSE_FAILURE_LIMIT)}: the answer allowance is the finding`,
    };
  }
  const reasons: string[] = [];
  if (!gates.baselineOk) reasons.push('the staged baseline does not match the committed R500 board');
  if (!gates.bandOk) reasons.push('the dispatch was not all off-peak');
  if (!gates.ceilingRespected) reasons.push('the bill exceeded a ceiling');
  if (!gates.deltaGateOk) reasons.push(`delta ${pair.deltaPp} pp is below the +${String(LME_RWA_DELTA_GATE_PP)} pp gate`);
  if (!gates.mcnemarOk) reasons.push(`exact McNemar p ${pair.mcnemarP} is not below ${String(LME_RWA_ALPHA)}`);
  if (reasons.length > 0) {
    return {
      outcome: 'retire',
      claim: false,
      reason: `${reasons.join('; ')}: the rewrite-selector arm is retired`,
    };
  }
  return {
    outcome: 'claim',
    claim: true,
    reason: `exact McNemar p ${pair.mcnemarP} is below ${String(LME_RWA_ALPHA)} with delta +${pair.deltaPp} pp: the rule claims the rewrite-selector arm`,
  };
}

/**
 * Build the record from stored replies. Every derived field — terms, selected sessions, notes,
 * pack, prompt hashes, costs, totals, pair, gates and verdict — is recomputed here, so a run's
 * record and its replay can agree only if the arithmetic is right.
 */
export async function buildRewriteArmRecord(
  spec: RewriteArmSpec,
  rawItems: readonly RewriteArmRawItem[],
  stop: RewriteArmStop,
): Promise<RewriteArmRecord> {
  const model = pricedDispatchModel(spec.model);
  const fullDoc = JSON.parse(spec.fixtureText) as unknown;
  const lmeTasks = longMemEvalTasks(fullDoc);
  const locus = locusTargets(JSON.parse(spec.locusText) as unknown);
  const selectorById = new Map(selectorTasks(fullDoc, locus).map((task) => [task.id, task] as const));
  const taskById = new Map(lmeTasks.map((task) => [task.id, task] as const));
  const ledger = missLedgerOf(spec.r514Text);
  const raw = rawItems.map(checkedRawItem);
  const seen = new Set<string>();
  const items: RewriteArmItem[] = [];
  let missCovered = 0;
  let recoveredCovered = 0;
  let ansRecall = 0;
  let tokRecall = 0;
  for (const entry of raw) {
    if (seen.has(entry.id)) throw new RangeError(`rewrite arm item ${entry.id} repeats`);
    seen.add(entry.id);
    const lme = taskById.get(entry.id);
    const task = selectorById.get(entry.id);
    if (lme === undefined || task === undefined) {
      throw new RangeError(`rewrite arm item ${entry.id} is not a released task`);
    }
    // Both orders group task.history by session id in first-appearance order: selectorTasks ranks
    // rawSessionsOf's order and laneChunks groups the same history, so index i names one session.
    const statements = sessionStatementsOf(lme);
    const terms = parseExpansionTerms(entry.rewrite.reply, task.questionTokens);
    const order = idfOrderOf(task, terms);
    const selected = order.slice(0, LME_RWA_K);
    if (entry.extraction.length !== selected.length) {
      throw new RangeError(
        `rewrite arm item ${entry.id}: ${String(entry.extraction.length)} extraction replies for ${String(selected.length)} selected sessions`,
      );
    }
    const rewrite = callOf(sha256Hex(buildExpansionPrompt(task.question, task.questionDate)), entry.rewrite);
    const extraction = entry.extraction.map((turn, index) =>
      callOf(sha256Hex(buildSessionExtractPrompt(statements[selected[index]!]!)), turn),
    );
    const groups = entry.extraction.map((turn) => parseExtractedNotes(turn.reply));
    const { pack, notes } = await notesPackOf(lme, selected, groups);
    const answerPrompt = renderLongMemEvalPrompt(lme, pack, 'memory-only', 'plain');
    const answer = callOf(sha256Hex(answerPrompt), entry.answer);
    const candidate = parseMemoryLaneCandidate(entry.answer.reply, 'plain');
    if (entry.judge !== undefined && candidate === undefined) {
      throw new RangeError(
        `rewrite arm item ${entry.id}: a judge turn was recorded for an unparseable answer`,
      );
    }
    const judge =
      entry.judge === undefined
        ? undefined
        : callOf(sha256Hex(longMemEvalJudgePrompt(lme, candidate!)), entry.judge);
    const judgeVerdict = entry.judge === undefined ? null : parseJudgeVerdict(entry.judge.reply);
    const turns = [
      rewrite,
      ...extraction,
      answer,
      ...(judge === undefined ? [] : [judge]),
    ];
    const usd = billOf(bandedTurns(turns), model).usd;
    const positionOf = new Map(order.map((index, position) => [index, position + 1] as const));
    const ansRank = bestRank(task.ansIndices, positionOf);
    const tokRank = bestRank(task.tokIndices, positionOf);
    const ansInside = ansRank !== null && ansRank <= LME_RWA_K;
    const tokInside = tokRank !== null && tokRank <= LME_RWA_K;
    if (ansInside) ansRecall += 1;
    if (tokInside) tokRecall += 1;
    const row = ledger.get(entry.id);
    if (row === undefined) throw new RangeError(`R514 fixture has no row for task ${entry.id}`);
    if ((ansInside || tokInside) && row.miss) missCovered += 1;
    if ((ansInside || tokInside) && row.recovered) recoveredCovered += 1;
    items.push({
      id: entry.id,
      questionType: lme.questionType,
      rewrite,
      terms,
      selected,
      extraction,
      notes,
      pack,
      answer,
      ...(judge === undefined ? {} : { judge }),
      parsed: candidate !== undefined,
      judgeVerdict,
      correct: judgeVerdict === 'yes',
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const everyCall = items.flatMap((item) => [
    item.rewrite,
    ...item.extraction,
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
  const parsed = items.filter((item) => item.parsed).length;
  const judged = items.filter((item) => item.judge !== undefined).length;
  const correct = items.filter((item) => item.correct).length;
  const totals: RewriteArmTotals = {
    tasks: items.length,
    calls: everyCall.reduce((sum, turn) => sum + turn.calls, 0),
    rewriteCalls: items.length,
    extractionCalls: items.reduce((sum, item) => sum + item.extraction.length, 0),
    answerCalls: items.length,
    judgeCalls: judged,
    ...usage,
    usd,
    cny: round4(usd * CNY_PER_USD),
    terms: items.reduce((sum, item) => sum + item.terms.length, 0),
    notes: items.reduce((sum, item) => sum + item.notes, 0),
    packChars: items.reduce((sum, item) => sum + item.pack.rendered.length, 0),
    emptyExtractions: items.reduce(
      (sum, item) => sum + item.extraction.filter((turn) => parseExtractedNotes(turn.reply).length === 0).length,
      0,
    ),
    parsed,
    parseFailures: items.length - parsed,
    judged,
    correct,
    accuracy: items.length === 0 ? 0 : round4(correct / items.length),
  };
  const pair = pairOf(items, spec.baseline.outcomes);
  const gainsByType: Record<string, number> = {};
  const lossesByType: Record<string, number> = {};
  for (const item of items) {
    const before = spec.baseline.outcomes[item.id];
    if (before === item.correct) continue;
    const bucket = item.correct ? gainsByType : lossesByType;
    bucket[item.questionType] = (bucket[item.questionType] ?? 0) + 1;
  }
  const planned = lmeTasks.length;
  const planComplete = stop === 'completed' && items.length === planned;
  const ceilingRespected = totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny;
  const judgeComplete = items.length > 0 && items.every((item) => !item.parsed || item.judge !== undefined);
  const promptsHashed =
    everyCall.length > 0 && everyCall.every((turn) => /^[0-9a-f]{64}$/.test(turn.promptSha256));
  const bandOk = items.length > 0 && everyCall.every((turn) => turn.band === 'off_peak');
  const parseOk = totals.parseFailures <= LME_RWA_PARSE_FAILURE_LIMIT;
  const baselineOutcomes = spec.baseline.outcomes;
  const baselineOk =
    lmeTasks.every((task) => typeof baselineOutcomes[task.id] === 'boolean') &&
    lmeTasks.filter((task) => baselineOutcomes[task.id] === true).length === spec.baseline.correct;
  const gates: RewriteArmGates = {
    ceilingRespected,
    planComplete,
    judgeComplete,
    promptsHashed,
    bandOk,
    parseOk,
    baselineOk,
    deltaGateOk: pair.deltaPp >= LME_RWA_DELTA_GATE_PP && pair.net >= LME_RWA_NET_GATE,
    mcnemarOk: pair.mcnemarP < LME_RWA_ALPHA,
  };
  const verdict = verdictOf(gates, pair, {
    stop,
    items: items.length,
    tasks: planned,
    parseFailures: totals.parseFailures,
  });
  return {
    schema: LME_RWA_SCHEMA,
    metric: LME_RWA_METRIC,
    lane: 'longmemeval-s',
    arm: LME_RWA_ARM,
    baseline: {
      arm: spec.baseline.arm,
      record: spec.baseline.record,
      sha256: spec.baseline.sha256,
      correct: spec.baseline.correct,
      total: planned,
      cny: spec.baseline.cny,
      calls: spec.baseline.calls,
    },
    model,
    ceiling: { calls: spec.ceiling.calls, cny: spec.ceiling.cny, cnyPerUsd: CNY_PER_USD },
    generation: {
      rewriteMaxTokens: LME_RWA_REWRITE_MAX_TOKENS,
      extractionMaxTokens: LME_RWA_EXTRACT_MAX_TOKENS,
      answerMaxTokens: MEMORY_LANE_ANSWER_MAX_TOKENS,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
      rewriteThinking: LME_RWA_REWRITE_THINKING,
      extractionThinking: LME_RWA_EXTRACT_THINKING,
      judgeThinking: MEMORY_LANE_JUDGE_THINKING,
    },
    fixture: { sha256: sha256Hex(spec.fixtureText), tasks: lmeTasks.length },
    selection: { k: LME_RWA_K, ansRecall, tokRecall, missCovered, recoveredCovered },
    planned,
    dispatched: items.length,
    stop,
    items,
    totals,
    pair,
    gainsByType,
    lossesByType,
    gates,
    verdict,
    limitations: LME_RWA_LIMITATIONS,
  };
}

function rawOfItem(item: RewriteArmItem): RewriteArmRawItem {
  const call = (turn: RewriteArmCall): DispatchTurnInput => ({
    reply: turn.reply,
    usage: { ...turn.usage },
    band: turn.band,
    calls: turn.calls,
  });
  return {
    id: item.id,
    rewrite: call(item.rewrite),
    extraction: item.extraction.map(call),
    answer: call(item.answer),
    ...(item.judge === undefined ? {} : { judge: call(item.judge) }),
  };
}

/** Replay a stored record from its replies against the same spec; a byte of drift comes back different. */
export async function replayRewriteArmRecord(
  record: RewriteArmRecord,
  spec: RewriteArmSpec,
): Promise<RewriteArmRecord> {
  if (record.schema !== LME_RWA_SCHEMA) {
    throw new RangeError(`rewrite arm record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_RWA_METRIC) {
    throw new RangeError(`rewrite arm record metric mismatch: ${String(record.metric)}`);
  }
  return buildRewriteArmRecord(spec, record.items.map(rawOfItem), record.stop);
}

/** Deterministic lines a run prints and CI compares against a committed record. */
export function rewriteArmLines(record: RewriteArmRecord): string[] {
  const { totals, pair, selection, gates, verdict } = record;
  return [
    `[longmemeval-rewrite-arm] arm=${record.arm} baseline=${record.baseline.arm} model=${record.model}`,
    `[longmemeval-rewrite-arm] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(2)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[longmemeval-rewrite-arm] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} stop=${record.stop}`,
    `[longmemeval-rewrite-arm] selection k=${String(selection.k)} ansRecall=${String(selection.ansRecall)} tokRecall=${String(selection.tokRecall)} missCovered=${String(selection.missCovered)} recoveredCovered=${String(selection.recoveredCovered)}`,
    `[longmemeval-rewrite-arm] terms=${String(totals.terms)} notes=${String(totals.notes)} packChars=${String(totals.packChars)} emptyExtractions=${String(totals.emptyExtractions)}`,
    `[longmemeval-rewrite-arm] answers parsed=${String(totals.parsed)} parseFailures=${String(totals.parseFailures)} judged=${String(totals.judged)} correct=${String(totals.correct)} accuracy=${totals.accuracy.toFixed(4)}`,
    `[longmemeval-rewrite-arm] spend calls=${String(totals.calls)} promptTokens=${String(totals.promptTokens)} cachedTokens=${String(totals.cachedTokens)} completionTokens=${String(totals.completionTokens)} usd=${totals.usd.toFixed(4)} cny=${totals.cny.toFixed(4)}`,
    `[longmemeval-rewrite-arm] pair pairs=${String(pair.pairs)} gains=${String(pair.gains)} losses=${String(pair.losses)} net=${String(pair.net)} deltaPp=${pair.deltaPp.toFixed(4)} discordance=${pair.discordance.toFixed(4)} mcnemarP=${pair.mcnemarP} ci=${pair.ciLowPp.toFixed(4)}..${pair.ciHighPp.toFixed(4)}`,
    `[longmemeval-rewrite-arm] gates ceiling=${formatBool(gates.ceilingRespected)} plan=${formatBool(gates.planComplete)} judge=${formatBool(gates.judgeComplete)} prompts=${formatBool(gates.promptsHashed)} band=${formatBool(gates.bandOk)} parse=${formatBool(gates.parseOk)} baseline=${formatBool(gates.baselineOk)} deltaGate=${formatBool(gates.deltaGateOk)} mcnemar=${formatBool(gates.mcnemarOk)}`,
    `[longmemeval-rewrite-arm] verdict outcome=${verdict.outcome} claim=${formatBool(verdict.claim)}: ${verdict.reason}`,
  ];
}

export type RewriteArmRunOptions = {
  readonly spec: RewriteArmSpec;
  readonly client: LlmClient;
  readonly now: () => Date;
  /** Tasks in flight at once; 1 keeps every call of a task strictly ordered, 4 is the dispatch. */
  readonly concurrency?: number;
};

type CallResult =
  | { readonly ok: true; readonly turn: DispatchTurnInput }
  | { readonly ok: false; readonly stop: RewriteArmStop };

type TaskResult =
  | { readonly ok: true; readonly item: RewriteArmRawItem }
  | { readonly ok: false; readonly stop: RewriteArmStop };

/** The shared call and cost gate: reservations keep concurrent calls inside both ceilings. */
function gateOf(
  client: LlmClient,
  model: string,
  ceiling: { readonly calls: number; readonly cny: number },
): {
  readonly reserve: (worst: number) => RewriteArmStop | undefined;
  readonly release: (worst: number) => void;
} {
  let inFlight = 0;
  let reservedCny = 0;
  return {
    reserve(worst: number): RewriteArmStop | undefined {
      if (client.stats.calls + inFlight + 1 > ceiling.calls) return 'call-ceiling';
      if (spentCny(client, model) + reservedCny + worst > ceiling.cny) return 'cost-ceiling';
      inFlight += 1;
      reservedCny += worst;
      return undefined;
    },
    release(worst: number): void {
      inFlight -= 1;
      reservedCny -= worst;
    },
  };
}

/**
 * Run the paid arm: for every released task, rewrite the question, extract the top two selected
 * sessions, answer from their notes and judge the answer. Both ceilings are checked before every
 * call with the worst-case bound reserved; a task cut by a refusal is dropped from the record
 * rather than stored half-answered, and tasks complete in parallel while the record keeps the
 * fixture's task order.
 */
export async function runRewriteArm(options: RewriteArmRunOptions): Promise<RewriteArmRecord> {
  const workers = options.concurrency ?? 1;
  if (!Number.isInteger(workers) || workers < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  const model = pricedDispatchModel(options.spec.model);
  const fullDoc = JSON.parse(options.spec.fixtureText) as unknown;
  const lmeTasks = longMemEvalTasks(fullDoc);
  const locus = locusTargets(JSON.parse(options.spec.locusText) as unknown);
  const selectorById = new Map(selectorTasks(fullDoc, locus).map((task) => [task.id, task] as const));
  const gate = gateOf(options.client, model, options.spec.ceiling);
  const call = async (
    prompt: string,
    maxTokens: number,
    thinking?: 'off',
  ): Promise<CallResult> => {
    const worst = worstCaseCallCny(prompt.length, maxTokens, model);
    const refusal = gate.reserve(worst);
    if (refusal !== undefined) return { ok: false, stop: refusal };
    try {
      const reply = await budgetedChat(options.client, prompt, maxTokens, thinking);
      if (reply === undefined) return { ok: false, stop: 'call-ceiling' };
      // Each turn is billed from the usage the provider reported for that reply, never from a
      // difference of the shared client accumulator. With workers in flight, a call's `after`
      // snapshot includes whatever concurrent calls finished while it waited, so differencing counts
      // those tokens twice and a run that respected its ceiling records a bill above it.
      return {
        ok: true,
        turn: {
          reply: reply.text,
          usage: {
            promptTokens: reply.promptTokens,
            cachedTokens: reply.cachedTokens,
            completionTokens: reply.completionTokens,
          },
          band: bandOf(options.now()),
          calls: reply.attempts,
        },
      };
    } finally {
      gate.release(worst);
    }
  };
  const runTask = async (task: LongMemEvalTask): Promise<TaskResult> => {
    const selectorTask = selectorById.get(task.id)!;
    const statements = sessionStatementsOf(task);
    const rewrite = await call(
      buildExpansionPrompt(task.question, task.questionDate),
      LME_RWA_REWRITE_MAX_TOKENS,
      LME_RWA_REWRITE_THINKING,
    );
    if (!rewrite.ok) return rewrite;
    const terms = parseExpansionTerms(rewrite.turn.reply, selectorTask.questionTokens);
    const selected = topSessionsOf(selectorTask, terms, LME_RWA_K);
    const extraction: DispatchTurnInput[] = [];
    for (const index of selected) {
      const step = await call(
        buildSessionExtractPrompt(statements[index]!),
        LME_RWA_EXTRACT_MAX_TOKENS,
        LME_RWA_EXTRACT_THINKING,
      );
      if (!step.ok) return step;
      extraction.push(step.turn);
    }
    const groups = extraction.map((turn) => parseExtractedNotes(turn.reply));
    const { pack } = await notesPackOf(task, selected, groups);
    const answered = await call(
      renderLongMemEvalPrompt(task, pack, 'memory-only', 'plain'),
      MEMORY_LANE_ANSWER_MAX_TOKENS,
    );
    if (!answered.ok) return answered;
    const candidate = parseMemoryLaneCandidate(answered.turn.reply, 'plain');
    if (candidate === undefined) {
      return { ok: true, item: { id: task.id, rewrite: rewrite.turn, extraction, answer: answered.turn } };
    }
    const judged = await call(
      longMemEvalJudgePrompt(task, candidate),
      MEMORY_LANE_JUDGE_MAX_TOKENS,
      MEMORY_LANE_JUDGE_THINKING,
    );
    if (!judged.ok) return judged;
    return {
      ok: true,
      item: { id: task.id, rewrite: rewrite.turn, extraction, answer: answered.turn, judge: judged.turn },
    };
  };
  const planned = lmeTasks.length;
  const results = new Array<RewriteArmRawItem | undefined>(planned);
  let next = 0;
  let stop: RewriteArmStop = 'completed';
  let firstFailure = planned;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= planned || stop !== 'completed') return;
      const outcome = await runTask(lmeTasks[index]!);
      if (!outcome.ok) {
        stop = outcome.stop;
        firstFailure = Math.min(firstFailure, index);
        return;
      }
      results[index] = outcome.item;
    }
  };
  await Promise.all(Array.from({ length: workers }, () => worker()));
  const raw = results.slice(0, firstFailure) as RewriteArmRawItem[];
  return buildRewriteArmRecord(options.spec, raw, stop);
}

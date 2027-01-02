/**
 * R525: price the rewrite selector on the full 500-task split.
 *
 * ## What this round asks
 *
 * R524 rewrote 22 coverage-miss questions with one `deepseek-flash` call each and moved top-5
 * evidence coverage from 4 of 22 tasks to 15 of 22 (`expansion-viable`, CNY 0.0086). R514 had
 * retired the lexical selector on price: at the CNY 6 arm ceiling only top-1 fits, and top-1
 * covered 6 of the 8 R523 recoveries against a gate of 8.
 *
 * This module carries the rewrite to all 500 released tasks and prices what it buys. The trigger
 * cost is one rewrite per task (500 calls); the mechanism cost is extraction on the top-k sessions
 * the rewrite ranks first, priced at the R514 unit cost for the R506 extraction contract. Nothing
 * else is paid for here: no extraction, no pack, no reader, no judge. The question is only whether
 * the rewrite puts the evidence where an affordable k can reach it.
 *
 * ## Conditions
 *
 * Two rankings over each task's full haystack:
 *
 *  - `base` — R514's `rankSessions` verbatim. A control: it must reproduce the committed R514
 *             fixture's `ansRank` and `tokRank` for all 500 tasks.
 *  - `idf`  — question tokens union the rewrite's expansion terms, weighted `1 + ln((N+1)/(df+1))`,
 *             the registered primary condition from R524.
 *
 * Each candidate k ∈ {1,2,3,5} reports the measured rewrite cost, the planning extraction cost at
 * the R505 constants, the anchor extraction cost at the R506 unit, whether their sum fits the CNY 6
 * arm ceiling, and the recall of the answer session, the token-evidence session, the 22 R506
 * misses and the 8 R506 recoveries. `8 x 0.2 pp = 1.6 pp` stays the recovery gate.
 *
 * ## Decision rule (fixed before this module existed)
 *
 *  - `selector-dispatch` iff the run completes under both ceilings, `base` reproduces the R514
 *    fixture, and some k that fits CNY 6 covers all 8 recoveries. Then the 500-task paired accuracy
 *    arm is bought.
 *  - `selector-revise` iff a k fits CNY 6 but no affordable k covers 8 recoveries: the selector is
 *    not yet worth a paired arm and the next round reworks it.
 *  - `selector-insufficient` iff no k fits CNY 6.
 *  - `incomplete` otherwise (stop, ceiling, or base mismatch).
 */
import { createHash } from 'node:crypto';
import { RATE_CARD, bandOf, billOf } from './cost.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import {
  bandedOf,
  bandedTurns,
  buildExpansionPrompt,
  checkRawItem,
  idfWeight,
  parseExpansionTerms,
  rankByWeights,
  type ExpansionRawItem,
  type ExpansionSession,
  type ExpansionStop,
} from './longmemeval-query-expansion.js';
import { rawSessionsOf } from './longmemeval-selective-probe.js';
import { rankSessions } from './longmemeval-selective-index.js';
import {
  CNY_PER_USD,
  budgetedChat,
  pricedDispatchModel,
  spentCny,
  turnOf,
  worstCaseCallCny,
  type DispatchTurnInput,
} from './memory-lane-dispatch.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import type { LlmClient } from './model-client.js';

export const LME_REWRITE_SCHEMA = 'microglia.longmemeval-rewrite-selector/1';
export const LME_REWRITE_METRIC = 'longmemeval-rewrite-selector@full-split@query-side-top-k/1';
export const LME_REWRITE_RECORD = 'poc-longmemeval-rewrite-selector-r525';

export const LME_REWRITE_TASKS = 500;
export const LME_REWRITE_CALLS = 550;
export const LME_REWRITE_CNY = 1;
export const LME_REWRITE_MAX_TOKENS = 160;
export const LME_REWRITE_THINKING = 'off';
export const LME_REWRITE_KS = [1, 2, 3, 5] as const;
export const LME_REWRITE_ARM = 'rewrite-selector-topk-priced';
export const LME_REWRITE_BASELINE_ARM = 'selective-index-lexical-top-k';

/** The CNY ceiling one arm's mechanism spend may reach (the R505 gate) and the recovery gate. */
export const LME_REWRITE_ARM_CEILING_CNY = 6;
export const LME_REWRITE_RECOVERY_GATE = 8;
export const LME_REWRITE_TASK_PP = 0.2;

/** Token planning constants fixed in R505's ledger. */
export const LME_REWRITE_TOKENS = {
  charsPerToken: 4,
  promptOverheadTokens: 120,
  outputTokensPerCall: 256,
} as const;

export const LME_REWRITE_LIMITATIONS: readonly string[] = [
  'selection coverage only: no extraction, pack, reader or judge runs in this round',
  'extraction cost is a planning bill at the R505 constants plus the R506 measured unit, not a fresh extraction measurement',
  'answer recall is lexical containment of the R493 answer/token evidence session ids, not answer accuracy',
  'each covered recovery is projected at 0.2 pp on 500 tasks; the projection is a gate, not a result',
  'the rewrite prompt is R524 verbatim and the same max-token cap; a different model would need its own registration',
];

const OFF_PEAK = RATE_CARD.bands['off_peak'];

export type RewriteOutcome =
  | 'selector-dispatch'
  | 'selector-revise'
  | 'selector-insufficient'
  | 'incomplete';

export type RewriteTask = {
  readonly id: string;
  readonly question: string;
  readonly questionDate: string;
  readonly questionTokens: readonly string[];
  readonly sessions: readonly ExpansionSession[];
  readonly ansIndices: readonly number[];
  readonly tokIndices: readonly number[];
};

export type RewriteBaseline = {
  readonly id: string;
  readonly ansRank: number | null;
  readonly tokRank: number | null;
  readonly missClass: string | null;
  readonly recovered: boolean;
};

export type RewriteRanks = {
  readonly ansBase: number | null;
  readonly tokBase: number | null;
  readonly ansIdf: number | null;
  readonly tokIdf: number | null;
};

export type RewriteItem = ExpansionRawItem & {
  readonly terms: readonly string[];
  readonly ranks: RewriteRanks;
  readonly idfTopChars: readonly number[];
  readonly usd: number;
  readonly cny: number;
};

export type RewriteRow = {
  readonly k: number;
  readonly rewriteCalls: number;
  readonly extractCalls: number;
  readonly calls: number;
  readonly rewriteCny: number;
  readonly extractPlanCny: number;
  readonly extractAnchorCny: number;
  readonly planTotalCny: number;
  readonly anchorTotalCny: number;
  readonly fitsCeiling: boolean;
  readonly ansRecall: number;
  readonly ansRecallPp: number;
  readonly tokRecall: number;
  readonly tokRecallPp: number;
  readonly baseAnsRecall: number;
  readonly baseTokRecall: number;
  readonly missCovered: number;
  readonly recoveredCovered: number;
  readonly projectedPp: number;
  readonly meetsGate: boolean;
};

export type RewriteVerdict = {
  readonly outcome: RewriteOutcome;
  readonly bestAffordableK: number;
  readonly bestAffordableRecovered: number;
  readonly bestAffordablePp: number;
  readonly gateK: number | null;
  readonly dispatchRecommended: boolean;
  readonly reason: string;
};

export type RewriteTotals = {
  readonly tasks: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly terms: number;
};

export type RewriteRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly lane: string;
  readonly arm: string;
  readonly baseline: string;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: { readonly maxTokens: number; readonly thinking: string };
  readonly dataset: {
    readonly tasks: number;
    readonly misses: number;
    readonly recovered: number;
    readonly unitCny: number;
    readonly rewriteCalls: number;
  };
  readonly provenance: {
    readonly fullSha256: string;
    readonly locusSha256: string;
    readonly baselineSha256: string;
  };
  readonly stop: ExpansionStop;
  readonly items: readonly RewriteItem[];
  readonly grid: readonly RewriteRow[];
  readonly verdict: RewriteVerdict;
  readonly totals: RewriteTotals;
  readonly limitations: readonly string[];
};

export type RewriteSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly tasks: readonly RewriteTask[];
  readonly baseline: readonly RewriteBaseline[];
  readonly unitCny: number;
  readonly provenance: RewriteRecord['provenance'];
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function sharePp(count: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((count / total) * 10_000) / 100;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new RangeError(`${label} must be an array of strings`);
  }
  return value as readonly string[];
}

/** The R493 answer and token evidence sessions of each task, read from the locus fixture. */
export function locusTargets(
  locus: unknown,
): ReadonlyMap<string, { readonly ans: readonly string[]; readonly tok: readonly string[] }> {
  if (!isRecord(locus) || !Array.isArray(locus['tasks'])) {
    throw new RangeError('locus fixture must be an object carrying a tasks array');
  }
  const targets = new Map<string, { readonly ans: readonly string[]; readonly tok: readonly string[] }>();
  for (const row of locus['tasks'] as readonly unknown[]) {
    if (!isRecord(row)) throw new RangeError('locus task must be an object');
    const id = row['id'];
    if (typeof id !== 'string' || id === '') throw new RangeError('locus task id must be a non-empty string');
    if (!Array.isArray(row['tokens'])) throw new RangeError(`locus task ${id} must carry a tokens array`);
    const ans = stringArray(row['answerSessions'], `locus task ${id} answerSessions`);
    const tok = new Set<string>();
    for (const token of row['tokens'] as readonly unknown[]) {
      if (!isRecord(token)) throw new RangeError(`locus task ${id} token must be an object`);
      for (const session of stringArray(token['sessions'], `locus task ${id} token sessions`)) tok.add(session);
    }
    if (targets.has(id)) throw new RangeError(`locus task ${id} repeats`);
    targets.set(id, { ans, tok: [...tok] });
  }
  return targets;
}

/**
 * Resolve all released tasks into rankable haystacks. Session texts follow R514's construction
 * (`rawSessionsOf` joins each session's messages with a newline in history order), so `base` is
 * R514's selector over R514's sessions by construction.
 */
export function selectorTasks(
  fullFixture: unknown,
  loci: ReadonlyMap<string, { readonly ans: readonly string[]; readonly tok: readonly string[] }>,
): readonly RewriteTask[] {
  if (!Array.isArray(fullFixture)) throw new RangeError('released fixture must be an array of rows');
  const rawById = new Map<string, Record<string, unknown>>();
  for (const entry of fullFixture as readonly unknown[]) {
    if (!isRecord(entry)) throw new RangeError('released fixture row must be an object');
    rawById.set(entry['question_id'] as string, entry);
  }
  const tasks: RewriteTask[] = [];
  for (const task of longMemEvalTasks(fullFixture)) {
    // longMemEvalTasks keys its rows by question_id, the same key rawById was built on.
    const raw = rawById.get(task.id)!;
    const target = loci.get(task.id);
    if (target === undefined) throw new RangeError(`locus fixture has no row for task ${task.id}`);
    const sessions = rawSessionsOf(raw, task.history);
    const indexOf = new Map(sessions.map((session, index) => [session.id, index] as const));
    const indicesOf = (ids: readonly string[]): readonly number[] => {
      const found = new Set<number>();
      for (const id of ids) {
        const position = indexOf.get(id);
        if (position !== undefined) found.add(position);
      }
      return [...found].sort((left, right) => left - right);
    };
    tasks.push({
      id: task.id,
      question: task.question,
      questionDate: task.questionDate,
      questionTokens: [...new Set(contentTokens(task.question))],
      sessions,
      ansIndices: indicesOf(target.ans),
      tokIndices: indicesOf(target.tok),
    });
  }
  return tasks;
}

function positionsRank(
  indices: readonly number[],
  positionOf: (index: number) => number,
): number | null {
  if (indices.length === 0) return null;
  let best = Number.POSITIVE_INFINITY;
  for (const index of indices) best = Math.min(best, positionOf(index));
  return best;
}

/** Both rankings of one task from one parsed term list, plus the idf top-k character sums. */
export function selectorRank(
  task: RewriteTask,
  terms: readonly string[],
): { readonly ranks: RewriteRanks; readonly idfTopChars: readonly number[] } {
  const order = rankSessions(
    task.question,
    task.sessions.map((session) => ({ id: session.id, text: session.text })),
  );
  const basePosition = new Map(order.map((entry, position) => [entry.id, position + 1] as const));
  const baseAt = (index: number): number => basePosition.get(task.sessions[index]!.id)!;
  const sets = task.sessions.map((session) => new Set(contentTokens(session.text)));
  const union = [...new Set([...task.questionTokens, ...terms])];
  const df = new Map<string, number>();
  for (const token of union) {
    let count = 0;
    for (const set of sets) if (set.has(token)) count += 1;
    df.set(token, count);
  }
  const sessions = task.sessions.length;
  const positions = rankByWeights(
    sets,
    union.map((token) => ({ token, weight: idfWeight(sessions, df.get(token)!) })),
  );
  const idfAt = (index: number): number => positions[index]!;
  const idfOrder = new Array<number>(sessions);
  positions.forEach((position, index) => {
    idfOrder[position - 1] = index;
  });
  return {
    ranks: {
      ansBase: positionsRank(task.ansIndices, baseAt),
      tokBase: positionsRank(task.tokIndices, baseAt),
      ansIdf: positionsRank(task.ansIndices, idfAt),
      tokIdf: positionsRank(task.tokIndices, idfAt),
    },
    idfTopChars: LME_REWRITE_KS.map((k) =>
      idfOrder.slice(0, k).reduce((sum, index) => sum + task.sessions[index]!.text.length, 0),
    ),
  };
}

function tokenBillOf(chars: number, calls: number): { readonly promptTokens: number; readonly outputTokens: number } {
  return {
    promptTokens: Math.ceil(chars / LME_REWRITE_TOKENS.charsPerToken) + calls * LME_REWRITE_TOKENS.promptOverheadTokens,
    outputTokens: calls * LME_REWRITE_TOKENS.outputTokensPerCall,
  };
}

function planningCnyOf(bill: { readonly promptTokens: number; readonly outputTokens: number }): number {
  const usd = (bill.promptTokens * OFF_PEAK.miss + bill.outputTokens * OFF_PEAK.out) / 1_000_000;
  return round4(usd * CNY_PER_USD);
}

function gridRow(
  items: readonly RewriteItem[],
  baseline: ReadonlyMap<string, RewriteBaseline>,
  k: number,
  kIndex: number,
  rewriteCny: number,
  totalTasks: number,
  unitCny: number,
): RewriteRow {
  const rewriteCalls = items.length;
  const extractCalls = totalTasks * k;
  const chars = items.reduce((sum, item) => sum + item.idfTopChars[kIndex]!, 0);
  const extractPlanCny = planningCnyOf(tokenBillOf(chars, extractCalls));
  const extractAnchorCny = round4(extractCalls * unitCny);
  const planTotalCny = round4(rewriteCny + extractPlanCny);
  const anchorTotalCny = round4(rewriteCny + extractAnchorCny);
  let ansRecall = 0;
  let tokRecall = 0;
  let baseAnsRecall = 0;
  let baseTokRecall = 0;
  let missCovered = 0;
  let recoveredCovered = 0;
  for (const item of items) {
    const ans = item.ranks.ansIdf !== null && item.ranks.ansIdf <= k;
    const tok = item.ranks.tokIdf !== null && item.ranks.tokIdf <= k;
    if (ans) ansRecall += 1;
    if (tok) tokRecall += 1;
    const base = baseline.get(item.id)!;
    if (base.ansRank !== null && base.ansRank <= k) baseAnsRecall += 1;
    if (base.tokRank !== null && base.tokRank <= k) baseTokRecall += 1;
    const covered = ans || tok;
    if (covered && base.missClass !== null) missCovered += 1;
    if (covered && base.recovered) recoveredCovered += 1;
  }
  return {
    k,
    rewriteCalls,
    extractCalls,
    calls: rewriteCalls + extractCalls,
    rewriteCny,
    extractPlanCny,
    extractAnchorCny,
    planTotalCny,
    anchorTotalCny,
    fitsCeiling: planTotalCny <= LME_REWRITE_ARM_CEILING_CNY,
    ansRecall,
    ansRecallPp: sharePp(ansRecall, items.length),
    tokRecall,
    tokRecallPp: sharePp(tokRecall, items.length),
    baseAnsRecall,
    baseTokRecall,
    missCovered,
    recoveredCovered,
    projectedPp: round2(recoveredCovered * LME_REWRITE_TASK_PP),
    meetsGate: recoveredCovered >= LME_REWRITE_RECOVERY_GATE,
  };
}

const NEXT_ROUND: Readonly<Record<RewriteOutcome, string>> = {
  'selector-dispatch': 'R526 buys the 500-task paired accuracy arm at the best affordable k',
  'selector-revise': 'no affordable k covers the recoveries; the next round reworks the selector',
  'selector-insufficient': 'no k fits the CNY 6 arm ceiling; the rewrite trigger is too expensive as priced',
  incomplete: 'nothing is authorised until a complete record exists',
};

/**
 * Build the record from stored replies. Every derived field — terms, ranks, grid, verdict, totals —
 * is recomputed here, so a run's record and its replay can agree only if the arithmetic is right.
 */
export function buildRewriteRecord(
  spec: RewriteSpec,
  rawItems: readonly ExpansionRawItem[],
  stop: ExpansionStop,
): RewriteRecord {
  const model = pricedDispatchModel(spec.model);
  const taskById = new Map(spec.tasks.map((task) => [task.id, task] as const));
  const baseline = new Map(spec.baseline.map((row) => [row.id, row] as const));
  const raw = rawItems.map((entry, index) => checkRawItem(entry, index));
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!taskById.has(entry.id)) throw new RangeError(`rewrite item ${entry.id} is not a task`);
    if (!baseline.has(entry.id)) throw new RangeError(`rewrite item ${entry.id} has no baseline row`);
    if (seen.has(entry.id)) throw new RangeError(`rewrite item ${entry.id} repeats`);
    seen.add(entry.id);
  }
  const items: RewriteItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const terms = parseExpansionTerms(entry.reply, task.questionTokens);
    const { ranks, idfTopChars } = selectorRank(task, terms);
    const usd = billOf(bandedOf(entry), model).usd;
    items.push({
      ...entry,
      terms,
      ranks,
      idfTopChars,
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const banded = bandedTurns(items);
  const usd = billOf(banded, model).usd;
  const rewriteCny = round4(usd * CNY_PER_USD);
  const totals: RewriteTotals = {
    tasks: items.length,
    calls: items.reduce((sum, item) => sum + item.calls, 0),
    promptTokens: banded.peak.promptTokens + banded.off_peak.promptTokens,
    cachedTokens: banded.peak.cachedTokens + banded.off_peak.cachedTokens,
    completionTokens: banded.peak.completionTokens + banded.off_peak.completionTokens,
    usd,
    cny: rewriteCny,
    terms: items.reduce((sum, item) => sum + item.terms.length, 0),
  };
  const grid = LME_REWRITE_KS.map((k, kIndex) =>
    gridRow(items, baseline, k, kIndex, totals.cny, spec.tasks.length, spec.unitCny),
  );
  const planned = spec.tasks.length;
  const planComplete = stop === 'completed' && items.length === planned;
  const ceilingRespected = totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny;
  const baseReproduces = items.every((item) => {
    const row = baseline.get(item.id)!;
    return row.ansRank === item.ranks.ansBase && row.tokRank === item.ranks.tokBase;
  });
  const complete = planComplete && ceilingRespected && baseReproduces;
  // The registered rule is existential over k: dispatch iff *some* k priced at most CNY 6 covers
  // all 8 recoveries. The reported best row is the affordable row that covers the most recoveries,
  // ties resolved to the smaller k, so the reading names the cheapest k that does the work.
  const affordableRows = grid.filter((row) => row.fitsCeiling);
  const affordable =
    affordableRows.length === 0
      ? undefined
      : affordableRows.reduce((best, row) =>
          row.recoveredCovered > best.recoveredCovered ? row : best,
        );
  const outcome: RewriteOutcome = !complete
    ? 'incomplete'
    : affordable === undefined
      ? 'selector-insufficient'
      : affordable.meetsGate
        ? 'selector-dispatch'
        : 'selector-revise';
  let gateK = 0;
  for (const item of items) {
    if (!baseline.get(item.id)!.recovered) continue;
    const minRank = Math.min(
      item.ranks.ansIdf ?? Number.POSITIVE_INFINITY,
      item.ranks.tokIdf ?? Number.POSITIVE_INFINITY,
    );
    if (minRank > gateK) gateK = minRank;
  }
  const recoveredCount = spec.baseline.filter((row) => row.recovered).length;
  const missCount = spec.baseline.filter((row) => row.missClass !== null).length;
  const verdict: RewriteVerdict = {
    outcome,
    bestAffordableK: affordable === undefined ? 0 : affordable.k,
    bestAffordableRecovered: affordable === undefined ? 0 : affordable.recoveredCovered,
    bestAffordablePp: affordable === undefined ? 0 : affordable.projectedPp,
    gateK: Number.isFinite(gateK) ? gateK : null,
    dispatchRecommended: outcome === 'selector-dispatch',
    reason:
      affordable === undefined
        ? `no priced k fits the CNY ${String(LME_REWRITE_ARM_CEILING_CNY)} arm ceiling (smallest plan total CNY ${grid[0]!.planTotalCny.toFixed(4)}); ${NEXT_ROUND[outcome]}`
        : `best affordable top-${String(affordable.k)} covers ${String(affordable.recoveredCovered)} of ${String(recoveredCount)} recoveries (${affordable.projectedPp.toFixed(2)} pp, gate ${String(LME_REWRITE_RECOVERY_GATE)}), plan total CNY ${affordable.planTotalCny.toFixed(4)}, ansRecall ${String(affordable.ansRecall)} vs base ${String(affordable.baseAnsRecall)}, ${String(missCount)} misses; ${NEXT_ROUND[outcome]}`,
  };
  return {
    schema: LME_REWRITE_SCHEMA,
    metric: LME_REWRITE_METRIC,
    lane: 'longmemeval-s',
    arm: LME_REWRITE_ARM,
    baseline: LME_REWRITE_BASELINE_ARM,
    model,
    ceiling: { calls: spec.ceiling.calls, cny: spec.ceiling.cny, cnyPerUsd: CNY_PER_USD },
    generation: { maxTokens: LME_REWRITE_MAX_TOKENS, thinking: LME_REWRITE_THINKING },
    dataset: {
      tasks: planned,
      misses: missCount,
      recovered: recoveredCount,
      unitCny: spec.unitCny,
      rewriteCalls: spec.tasks.length,
    },
    provenance: { ...spec.provenance },
    stop,
    items,
    grid,
    verdict,
    totals,
    limitations: LME_REWRITE_LIMITATIONS,
  };
}

/** Rebuild the record from its own stored replies, the released split and the R514 fixture. */
export function replayRewriteRecord(record: RewriteRecord, spec: RewriteSpec): RewriteRecord {
  const raw = record.items.map((item, index) => checkRawItem(item, index));
  return buildRewriteRecord(spec, raw, record.stop);
}

/** One line per priced k plus the decision; the replay prints the same lines the run printed. */
export function rewriteLines(record: RewriteRecord): string[] {
  return [
    `metric: ${record.metric}`,
    ...record.grid.map(
      (row) =>
        `top-${String(row.k)}: calls ${String(row.calls)} (${String(row.rewriteCalls)} rewrite + ${String(row.extractCalls)} extract), plan CNY ${row.planTotalCny.toFixed(4)} (rewrite ${row.rewriteCny.toFixed(4)} + extract ${row.extractPlanCny.toFixed(4)}), anchor CNY ${row.anchorTotalCny.toFixed(4)}, fits ${String(row.fitsCeiling)}, ansRecall ${String(row.ansRecall)} (${row.ansRecallPp.toFixed(1)}%) vs base ${String(row.baseAnsRecall)}, tokRecall ${String(row.tokRecall)} vs base ${String(row.baseTokRecall)}, missCovered ${String(row.missCovered)}, recoveredCovered ${String(row.recoveredCovered)} (${row.projectedPp.toFixed(2)} pp), meetsGate ${String(row.meetsGate)}`,
    ),
    `rewrites: calls ${String(record.totals.calls)} / ${String(record.ceiling.calls)}, CNY ${record.totals.cny.toFixed(4)} / ${record.ceiling.cny.toFixed(2)}, terms ${String(record.totals.terms)}, stop ${record.stop}`,
    `decision: ${record.verdict.outcome} — ${record.verdict.reason}`,
  ];
}

export type RewriteRunOptions = {
  readonly spec: RewriteSpec;
  readonly client: LlmClient;
  readonly now: () => Date;
};

/**
 * Run the paid rewrite over every task: one call per task under both ceilings, then the shared
 * record builder. A task cut by a refusal is not appended, so a stopped run is visible in `stop`.
 */
export async function runRewriteSelector(options: RewriteRunOptions): Promise<RewriteRecord> {
  const model = pricedDispatchModel(options.spec.model);
  const raw: ExpansionRawItem[] = [];
  let stop: ExpansionStop = 'completed';
  for (const task of options.spec.tasks) {
    const prompt = buildExpansionPrompt(task.question, task.questionDate);
    if (options.client.stats.calls + 1 > options.spec.ceiling.calls) {
      stop = 'call-ceiling';
      break;
    }
    if (
      spentCny(options.client, model) + worstCaseCallCny(prompt.length, LME_REWRITE_MAX_TOKENS, model)
      > options.spec.ceiling.cny
    ) {
      stop = 'cost-ceiling';
      break;
    }
    const before = options.client.usage;
    const reply = await budgetedChat(options.client, prompt, LME_REWRITE_MAX_TOKENS, LME_REWRITE_THINKING);
    if (reply === undefined) {
      stop = 'call-ceiling';
      break;
    }
    const turn: DispatchTurnInput = turnOf(before, options.client.usage, reply, bandOf(options.now()));
    raw.push({
      id: task.id,
      promptSha256: sha256Hex(prompt),
      reply: turn.reply,
      usage: { ...turn.usage },
      band: turn.band,
      calls: turn.calls,
    });
  }
  return buildRewriteRecord(options.spec, raw, stop);
}

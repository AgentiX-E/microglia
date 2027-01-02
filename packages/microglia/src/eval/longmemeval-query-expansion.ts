/**
 * R524: the query-expansion selection probe on the 22 coverage misses of the claimed 48k arm.
 *
 * ## What this round asks
 *
 * R523 fed every gold evidence session of the 22 targets to the unchanged extraction contract and
 * recovered 8 of 22: the write contract, the pack and the reader work when the evidence is
 * present. What R523 also showed is that the shipped selector cannot deliver that evidence —
 * R514's lexical ranking places 30 of the 69 gold sessions inside its top-5, fully covers 4 of 22
 * tasks there, and fully covers 1 of the 8 recovered tasks. The failure looks like a vocabulary
 * gap: the question asks for a category ("What kitchen appliance did I buy 10 days ago?") while
 * the evidence states the item in another wording ("I just got a smoker today").
 *
 * This module prices the cheapest test of that reading: one model call per task that rewrites the
 * question into search terms, then the same deterministic ranker over the same haystack. No
 * extraction, no pack, no reader and no judge run here, because the claim under test is about
 * selection and the instrument is the rank of each gold session.
 *
 * ## Conditions
 *
 * Three rankings are computed over each task's full haystack, from one parsed reply:
 *
 *  - `base`  — R514's `rankSessions` over the question's content tokens (unweighted, order-stable).
 *              A control: it must reproduce the committed R523 `goldRanks` for all 22 targets.
 *  - `idf`   — question tokens union the reply's expansion terms, weighted `1 + ln((N+1)/(df+1))`
 *              so the rare evidence words outrank the question words every session shares. The
 *              registered primary condition.
 *  - `count` — the same union, unweighted. Separates "the terms helped because they are new" from
 *              "the terms helped because they are rare".
 *
 * ## Replay
 *
 * The record stores each reply verbatim and no derived field survives `--check`: the replay
 * rebuilds the terms, the three rankings, every grid cell and the verdict from the stored replies
 * and the released split, and refuses a byte of drift.
 */
import { createHash } from 'node:crypto';
import { bandOf, billOf, type BandedUsage } from './cost.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import { rankSessions } from './longmemeval-selective-index.js';
import { rawSessionsOf } from './longmemeval-selective-probe.js';
import {
  CNY_PER_USD,
  budgetedChat,
  pricedDispatchModel,
  spentCny,
  turnOf,
  worstCaseCallCny,
  type DispatchTurnInput,
} from './memory-lane-dispatch.js';
import { longMemEvalTasks, type LongMemEvalTask } from './memory-lane-adapters.js';
import type { LlmClient } from './model-client.js';

export const LME_EXPANSION_SCHEMA = 'microglia.longmemeval-query-expansion/1';
export const LME_EXPANSION_METRIC = 'longmemeval-query-expansion@query-side-selector@22-task-paid/1';
export const LME_EXPANSION_RECORD = 'poc-longmemeval-query-expansion-r524';
export const LME_EXPANSION_TASKS = 22;
export const LME_EXPANSION_GOLD_SESSIONS = 69;
export const LME_EXPANSION_CALLS = 30;
export const LME_EXPANSION_CNY = 0.05;
export const LME_EXPANSION_MAX_TOKENS = 160;
export const LME_EXPANSION_THINKING = 'off';
export const LME_EXPANSION_TERMS_CAP = 24;
export const LME_EXPANSION_KS = [1, 2, 3, 5, 8, 10] as const;
export const LME_EXPANSION_CONDITIONS = ['base', 'idf', 'count'] as const;
export const LME_EXPANSION_ARM = 'query-expansion-selector-probe';
export const LME_EXPANSION_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
/** The 8 tasks R523 recovered at oracle breadth; the grid's recovered columns are over these. */
export const LME_EXPANSION_RECOVERED = 8;
/** Gate: idf-expanded top-5 must fully cover this many of the 22 tasks... */
export const LME_EXPANSION_VIABLE_FULL_AT_5 = 10;
/** ...and this many of the 8 R523 recoveries, or the query-side lever is not deployable. */
export const LME_EXPANSION_VIABLE_RECOVERED_AT_5 = 5;
/** Partial band at top-10: enough structure to price a deeper feed before any full split. */
export const LME_EXPANSION_PARTIAL_FULL_AT_10 = 12;
export const LME_EXPANSION_PARTIAL_RECOVERED_AT_10 = 4;

export const LME_EXPANSION_LIMITATIONS: readonly string[] = [
  'one model draw per task: the reply is not resampled, so a term list is one sample of the model vocabulary',
  'the instrument is selection coverage of gold sessions, not answer accuracy; a covered task still needs extraction, pack and reader calls',
  'the 22 targets are the coverage misses of the claimed 48k arm, not a random sample of the 500-task split',
  'expansion terms are matched by the evaluator tokenizer (lowercased NFKD content tokens), so a model answer in another morphology is only counted when its stem coincides',
  'base and count rank ties by haystack order, as R514 does; idf inherits the same tie rule',
];

export type ExpansionCondition = (typeof LME_EXPANSION_CONDITIONS)[number];
export type ExpansionStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
export type ExpansionOutcome = 'expansion-viable' | 'expansion-partial' | 'expansion-insufficient' | 'incomplete';

/** One session of a target's haystack, in the order R514 ranked it. */
export type ExpansionSession = {
  readonly id: string;
  readonly index: number;
  readonly text: string;
};

export type ExpansionTask = {
  readonly id: string;
  readonly question: string;
  readonly questionDate: string;
  readonly sessions: readonly ExpansionSession[];
  readonly gold: readonly string[];
  readonly goldIndices: readonly number[];
  readonly questionTokens: readonly string[];
};

export type ExpansionRanks = {
  readonly base: readonly number[];
  readonly idf: readonly number[];
  readonly count: readonly number[];
};

export type ExpansionUsage = {
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
};

export type ExpansionRawItem = {
  readonly id: string;
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: ExpansionUsage;
  readonly band: 'peak' | 'off_peak';
  readonly calls: number;
};

export type ExpansionItem = ExpansionRawItem & {
  readonly terms: readonly string[];
  readonly sessions: number;
  readonly goldSessions: number;
  readonly ranks: ExpansionRanks;
  readonly termsInGold: number;
  readonly usd: number;
  readonly cny: number;
};

export type ExpansionGridRow = {
  readonly goldAtK: Readonly<Record<string, number>>;
  readonly fullCoverAtK: Readonly<Record<string, number>>;
  readonly recoveredCoverAtK: Readonly<Record<string, number>>;
};

export type ExpansionGrid = Readonly<Record<ExpansionCondition, ExpansionGridRow>>;

export type ExpansionVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly targetsMatched: boolean;
  readonly promptsHashed: boolean;
  readonly baseReproduces: boolean;
};

export type ExpansionVerdict = {
  readonly outcome: ExpansionOutcome;
  readonly fullCoverAt5: number;
  readonly recoveredCoverAt5: number;
  readonly fullCoverAt10: number;
  readonly recoveredCoverAt10: number;
  readonly gate: { readonly fullAt5: number; readonly recoveredAt5: number };
  readonly reason: string;
};

export type ExpansionTotals = {
  readonly tasks: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly terms: number;
  readonly termsInGold: number;
};

export type ExpansionRecord = {
  readonly schema: typeof LME_EXPANSION_SCHEMA;
  readonly metric: typeof LME_EXPANSION_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_EXPANSION_ARM;
  readonly baseline: typeof LME_EXPANSION_BASELINE_ARM;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: { readonly maxTokens: number; readonly thinking: typeof LME_EXPANSION_THINKING };
  readonly targets: {
    readonly ids: readonly string[];
    readonly fixtureSha256: string;
    readonly baseRanksSha256: string;
  };
  readonly recovered: readonly string[];
  readonly planned: number;
  readonly stop: ExpansionStop;
  readonly items: readonly ExpansionItem[];
  readonly totals: ExpansionTotals;
  readonly grid: ExpansionGrid;
  readonly verdicts: ExpansionVerdicts;
  readonly verdict: ExpansionVerdict;
  readonly limitations: readonly string[];
};

export type ExpansionSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targets: readonly string[];
  readonly fixtureSha256: string;
  readonly baseRanksSha256: string;
  readonly baseRanks: Readonly<Record<string, readonly number[]>>;
  readonly recovered: readonly string[];
  readonly fullFixture: unknown;
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The prompt one expansion call is sent with.
 *
 * The question date is included because half of these questions are relative ("10 days ago") and
 * the date anchors the model's guesses to the right period; the output is constrained to one term
 * per line so the parser does not have to guess where prose ends.
 */
export function buildExpansionPrompt(question: string, questionDate: string): string {
  return [
    'You expand a question into search terms for a personal memory archive of one user\'s chats.',
    `The question was asked on ${questionDate}:`,
    `"${question}"`,
    '',
    'Write up to 20 lowercase search terms that a diary-style memory answering this question would',
    'plausibly contain: synonyms of the question words, concrete objects or names a plausible answer',
    'could use, and related places and activities.',
    'Do not include words already in the question. One term per line, no numbering, no commentary.',
    'Terms:',
  ].join('\n');
}

/**
 * The expansion terms a reply yields: content tokens of every line, minus question tokens, in reply
 * order, deduplicated and capped. A reply that repeats the question adds nothing, which is the
 * failure mode this parser makes visible rather than hides.
 */
export function parseExpansionTerms(reply: string, questionTokens: readonly string[]): readonly string[] {
  const excluded = new Set(questionTokens);
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of reply.split(/\r?\n/)) {
    let line = raw.trim();
    if (line === '' || line.startsWith('```')) continue;
    line = line.replace(/^[-*\u2022](?:\s+|$)/, '').replace(/^\d+[.)](?:\s+|$)/, '').trim();
    if (line === '' || /^terms:?$/i.test(line)) continue;
    for (const token of contentTokens(line)) {
      if (excluded.has(token) || seen.has(token)) continue;
      seen.add(token);
      terms.push(token);
      if (terms.length === LME_EXPANSION_TERMS_CAP) return terms;
    }
  }
  return terms;
}

/** Inverse-document-frequency weight of one query token over N sessions: `1 + ln((N+1)/(df+1))`. */
export function idfWeight(sessions: number, df: number): number {
  return Math.log((sessions + 1) / (df + 1)) + 1;
}

/** Distinct content tokens of each session, in session order. */
function sessionTokenSets(sessions: readonly ExpansionSession[]): readonly ReadonlySet<string>[] {
  return sessions.map((session) => new Set(contentTokens(session.text)));
}

/**
 * Rank every session by the summed weight of the query tokens it contains.
 *
 * Ties keep session order, which is the rule R514's `rankSessions` uses; the returned array is the
 * 1-based position of each session index, so a gold session's rank is `positions[goldIndex]`.
 */
export function rankByWeights(
  sets: readonly ReadonlySet<string>[],
  weights: readonly { readonly token: string; readonly weight: number }[],
): readonly number[] {
  const scores = sets.map((set) => {
    let score = 0;
    for (const entry of weights) if (set.has(entry.token)) score += entry.weight;
    return score;
  });
  const order = scores.map((_, index) => index).sort((left, right) => {
    const diff = scores[right]! - scores[left]!;
    return diff !== 0 ? diff : left - right;
  });
  const positions = new Array<number>(sets.length).fill(0);
  order.forEach((index, position) => {
    positions[index] = position + 1;
  });
  return positions;
}

/** The three conditions' gold-session ranks for one target from one parsed term list. */
export function expansionRanks(
  task: ExpansionTask,
  terms: readonly string[],
): { readonly ranks: ExpansionRanks; readonly termsInGold: number } {
  const sets = sessionTokenSets(task.sessions);
  const sessions = task.sessions.length;
  const union = [...new Set([...task.questionTokens, ...terms])];
  const df = new Map<string, number>();
  for (const token of union) {
    let count = 0;
    for (const set of sets) if (set.has(token)) count += 1;
    df.set(token, count);
  }
  // The control condition is R514's selector itself, not a re-implementation: same function, same
  // session texts, same tie rule.
  const baseOrder = rankSessions(
    task.question,
    task.sessions.map((session) => ({ id: session.id, text: session.text })),
  );
  const basePosition = new Map(baseOrder.map((entry, position) => [entry.id, position + 1] as const));
  const countPositions = rankByWeights(
    sets,
    union.map((token) => ({ token, weight: 1 })),
  );
  const idfPositions = rankByWeights(
    sets,
    union.map((token) => ({ token, weight: idfWeight(sessions, df.get(token)!) })),
  );
  const pick = (positions: readonly number[]): readonly number[] =>
    task.goldIndices.map((index) => positions[index]!);
  const termsInGold = terms.filter((token) =>
    task.goldIndices.some((index) => sets[index]?.has(token) === true),
  ).length;
  return {
    ranks: {
      base: task.gold.map((id) => basePosition.get(id)!),
      idf: pick(idfPositions),
      count: pick(countPositions),
    },
    termsInGold,
  };
}

/**
 * Resolve the registered target ids against the released split into rankable tasks.
 *
 * Sessions come from `rawSessionsOf`, the same helper R514 and R523 ranked, so `base` is R514's
 * selector by construction rather than by a re-implementation that could drift.
 */
export function expansionTasks(
  fullFixture: unknown,
  ids: readonly string[],
): readonly ExpansionTask[] {
  if (!Array.isArray(fullFixture)) throw new RangeError('released fixture must be an array of rows');
  const released = new Map(longMemEvalTasks(fullFixture).map((task) => [task.id, task] as const));
  const rawById = new Map<string, Record<string, unknown>>();
  for (const entry of fullFixture as readonly Record<string, unknown>[]) {
    rawById.set(entry['question_id'] as string, entry);
  }
  const tasks: ExpansionTask[] = [];
  for (const id of ids) {
    const task: LongMemEvalTask | undefined = released.get(id);
    const raw = rawById.get(id);
    if (task === undefined || raw === undefined) {
      throw new RangeError(`released fixture has no row for target ${id}`);
    }
    const sessions = rawSessionsOf(raw, task.history);
    const indexOf = new Map(sessions.map((session, position) => [session.id, position] as const));
    const goldIndices: number[] = [];
    for (const sessionId of task.evidenceSessionIds) {
      const position = indexOf.get(sessionId);
      if (position === undefined) {
        throw new RangeError(`target ${id}: gold session ${sessionId} is not in the haystack`);
      }
      goldIndices.push(position);
    }
    if (goldIndices.length === 0) {
      throw new RangeError(`target ${id}: released row names no gold evidence session`);
    }
    tasks.push({
      id,
      question: task.question,
      questionDate: task.questionDate,
      sessions,
      gold: task.evidenceSessionIds,
      goldIndices,
      questionTokens: [...new Set(contentTokens(task.question))],
    });
  }
  return tasks;
}

export function bandedTurns(turns: readonly ExpansionRawItem[]): BandedUsage {
  let peakPrompt = 0;
  let peakCached = 0;
  let peakCompletion = 0;
  let offPrompt = 0;
  let offCached = 0;
  let offCompletion = 0;
  for (const turn of turns) {
    if (turn.band === 'peak') {
      peakPrompt += turn.usage.promptTokens;
      peakCached += turn.usage.cachedTokens;
      peakCompletion += turn.usage.completionTokens;
    } else {
      offPrompt += turn.usage.promptTokens;
      offCached += turn.usage.cachedTokens;
      offCompletion += turn.usage.completionTokens;
    }
  }
  return {
    peak: { promptTokens: peakPrompt, cachedTokens: peakCached, completionTokens: peakCompletion },
    off_peak: { promptTokens: offPrompt, cachedTokens: offCached, completionTokens: offCompletion },
  };
}

export function bandedOf(turn: ExpansionRawItem): BandedUsage {
  const empty: ExpansionUsage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };
  return turn.band === 'peak'
    ? { peak: turn.usage, off_peak: empty }
    : { peak: empty, off_peak: turn.usage };
}

export function checkRawItem(value: unknown, index: number): ExpansionRawItem {
  if (!isRecord(value)) throw new RangeError(`expansion raw item ${String(index)} must be an object`);
  const id = value['id'];
  if (typeof id !== 'string' || id.trim() === '') {
    throw new RangeError(`expansion raw item ${String(index)} id must be a non-empty string`);
  }
  const promptSha256 = value['promptSha256'];
  if (typeof promptSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(promptSha256)) {
    throw new RangeError(`expansion raw item ${id} promptSha256 must be a sha256 hex digest`);
  }
  const reply = value['reply'];
  if (typeof reply !== 'string') {
    throw new RangeError(`expansion raw item ${id} reply must be a string`);
  }
  const usage = value['usage'];
  if (!isRecord(usage)) throw new RangeError(`expansion raw item ${id} usage must be an object`);
  const usageOf = (field: string): number => {
    const entry = usage[field];
    if (!Number.isInteger(entry) || (entry as number) < 0) {
      throw new RangeError(`expansion raw item ${id} usage.${field} must be a non-negative integer`);
    }
    return entry as number;
  };
  const band = value['band'];
  if (band !== 'peak' && band !== 'off_peak') {
    throw new RangeError(`expansion raw item ${id} band must be peak or off_peak`);
  }
  const calls = value['calls'];
  if (!Number.isInteger(calls) || (calls as number) < 0) {
    throw new RangeError(`expansion raw item ${id} calls must be a non-negative integer`);
  }
  return {
    id,
    promptSha256,
    reply,
    usage: {
      promptTokens: usageOf('promptTokens'),
      cachedTokens: usageOf('cachedTokens'),
      completionTokens: usageOf('completionTokens'),
    },
    band,
    calls: calls as number,
  };
}

function gridRow(
  items: readonly ExpansionItem[],
  condition: ExpansionCondition,
  recovered: ReadonlySet<string>,
): ExpansionGridRow {
  const goldAtK: Record<string, number> = {};
  const fullCoverAtK: Record<string, number> = {};
  const recoveredCoverAtK: Record<string, number> = {};
  for (const k of LME_EXPANSION_KS) {
    let sessionsInside = 0;
    let fullCover = 0;
    let recoveredCover = 0;
    for (const item of items) {
      const ranks = item.ranks[condition];
      const inside = ranks.filter((rank) => rank <= k).length;
      sessionsInside += inside;
      const covered = ranks.length > 0 && inside === ranks.length;
      if (covered) fullCover += 1;
      if (covered && recovered.has(item.id)) recoveredCover += 1;
    }
    goldAtK[String(k)] = sessionsInside;
    fullCoverAtK[String(k)] = fullCover;
    recoveredCoverAtK[String(k)] = recoveredCover;
  }
  return { goldAtK, fullCoverAtK, recoveredCoverAtK };
}

const NEXT_ROUND: Readonly<Record<ExpansionOutcome, string>> = {
  'expansion-viable': 'R525 prices the 500-task top-k arm around the rewrite selector',
  'expansion-partial': 'R525 prices the deeper feed the partial grid implies',
  'expansion-insufficient': 'R525 prices a write-time index instead of a query-side rewrite',
  incomplete: 'nothing is authorised until a complete record exists',
};

/**
 * Build the record from stored replies. Pure: every derived field — terms, ranks, grid, totals,
 * verdicts — is recomputed here, so a run's record and its replay can agree only if the arithmetic
 * is right.
 */
export function buildExpansionRecord(
  spec: ExpansionSpec,
  rawItems: readonly ExpansionRawItem[],
  stop: ExpansionStop,
): ExpansionRecord {
  const model = pricedDispatchModel(spec.model);
  const tasks = expansionTasks(spec.fullFixture, spec.targets);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const targetIds = new Set(spec.targets);
  const raw = rawItems.map((entry, index) => checkRawItem(entry, index));
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!targetIds.has(entry.id)) throw new RangeError(`expansion item ${entry.id} is not a target`);
    if (seen.has(entry.id)) throw new RangeError(`expansion item ${entry.id} repeats`);
    seen.add(entry.id);
  }
  const items: ExpansionItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const terms = parseExpansionTerms(entry.reply, task.questionTokens);
    const { ranks, termsInGold } = expansionRanks(task, terms);
    const usd = billOf(bandedOf(entry), model).usd;
    items.push({
      ...entry,
      terms,
      sessions: task.sessions.length,
      goldSessions: task.goldIndices.length,
      ranks,
      termsInGold,
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const banded = bandedTurns(items);
  const usd = billOf(banded, model).usd;
  const totals: ExpansionTotals = {
    tasks: items.length,
    calls: items.reduce((sum, item) => sum + item.calls, 0),
    promptTokens: banded.peak.promptTokens + banded.off_peak.promptTokens,
    cachedTokens: banded.peak.cachedTokens + banded.off_peak.cachedTokens,
    completionTokens: banded.peak.completionTokens + banded.off_peak.completionTokens,
    usd,
    cny: round4(usd * CNY_PER_USD),
    terms: items.reduce((sum, item) => sum + item.terms.length, 0),
    termsInGold: items.reduce((sum, item) => sum + item.termsInGold, 0),
  };
  const recovered = new Set(spec.recovered);
  const grid: ExpansionGrid = {
    base: gridRow(items, 'base', recovered),
    idf: gridRow(items, 'idf', recovered),
    count: gridRow(items, 'count', recovered),
  };
  const planned = spec.targets.length;
  const planComplete = stop === 'completed' && items.length === planned;
  const promptsHashed = items.every((item) => /^[0-9a-f]{64}$/.test(item.promptSha256));
  const baseReproduces = items.every((item) => {
    const expected = spec.baseRanks[item.id];
    return expected !== undefined && expected.length === item.ranks.base.length
      && expected.every((rank, index) => rank === item.ranks.base[index]);
  });
  const verdicts: ExpansionVerdicts = {
    ceilingRespected: totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny,
    planComplete,
    targetsMatched: items.length === planned && items.every((item) => targetIds.has(item.id)),
    promptsHashed,
    baseReproduces,
  };
  const idf = grid.idf;
  const fullCoverAt5 = idf.fullCoverAtK['5']!;
  const recoveredCoverAt5 = idf.recoveredCoverAtK['5']!;
  const fullCoverAt10 = idf.fullCoverAtK['10']!;
  const recoveredCoverAt10 = idf.recoveredCoverAtK['10']!;
  const complete = planComplete && verdicts.ceilingRespected && verdicts.targetsMatched && baseReproduces;
  const outcome: ExpansionOutcome = !complete
    ? 'incomplete'
    : fullCoverAt5 >= LME_EXPANSION_VIABLE_FULL_AT_5
        && recoveredCoverAt5 >= LME_EXPANSION_VIABLE_RECOVERED_AT_5
      ? 'expansion-viable'
      : fullCoverAt10 >= LME_EXPANSION_PARTIAL_FULL_AT_10
          || recoveredCoverAt10 >= LME_EXPANSION_PARTIAL_RECOVERED_AT_10
        ? 'expansion-partial'
        : 'expansion-insufficient';
  const reason = `${String(fullCoverAt5)} of ${String(planned)} tasks fully covered at top-5 (gate ${String(LME_EXPANSION_VIABLE_FULL_AT_5)}) and ${String(recoveredCoverAt5)} of ${String(spec.recovered.length)} recovered tasks covered at top-5 (gate ${String(LME_EXPANSION_VIABLE_RECOVERED_AT_5)}); top-10: ${String(fullCoverAt10)} tasks and ${String(recoveredCoverAt10)} recovered; ${NEXT_ROUND[outcome]}`;
  return {
    schema: LME_EXPANSION_SCHEMA,
    metric: LME_EXPANSION_METRIC,
    lane: 'longmemeval-s',
    arm: LME_EXPANSION_ARM,
    baseline: LME_EXPANSION_BASELINE_ARM,
    model,
    ceiling: { calls: spec.ceiling.calls, cny: spec.ceiling.cny, cnyPerUsd: CNY_PER_USD },
    generation: { maxTokens: LME_EXPANSION_MAX_TOKENS, thinking: LME_EXPANSION_THINKING },
    targets: {
      ids: [...spec.targets],
      fixtureSha256: spec.fixtureSha256,
      baseRanksSha256: spec.baseRanksSha256,
    },
    recovered: [...spec.recovered],
    planned,
    stop,
    items,
    totals,
    grid,
    verdicts,
    verdict: {
      outcome,
      fullCoverAt5,
      recoveredCoverAt5,
      fullCoverAt10,
      recoveredCoverAt10,
      gate: {
        fullAt5: LME_EXPANSION_VIABLE_FULL_AT_5,
        recoveredAt5: LME_EXPANSION_VIABLE_RECOVERED_AT_5,
      },
      reason,
    },
    limitations: LME_EXPANSION_LIMITATIONS,
  };
}

/** Rebuild the record from its own stored replies and the released split. */
export function replayExpansionRecord(record: ExpansionRecord, spec: ExpansionSpec): ExpansionRecord {
  const raw = record.items.map((item, index) => checkRawItem(item, index));
  return buildExpansionRecord(spec, raw, record.stop);
}

/** One line per measured fact; the replay prints the same lines the run printed. */
export function expansionLines(record: ExpansionRecord): string[] {
  const conditionLine = (condition: ExpansionCondition): string => {
    const row = record.grid[condition];
    const atK = LME_EXPANSION_KS.map((k) => String(row.goldAtK[String(k)]!)).join('/');
    return `${condition} goldAtK k=1/2/3/5/8/10 ${atK}, full-cover@5 ${String(row.fullCoverAtK['5']!)}/${String(record.totals.tasks)}, recovered-cover@5 ${String(row.recoveredCoverAtK['5']!)}/${String(record.recovered.length)}`;
  };
  return [
    `metric: ${LME_EXPANSION_METRIC}`,
    `condition: ${conditionLine('base')}`,
    `condition: ${conditionLine('idf')}`,
    `condition: ${conditionLine('count')}`,
    `calls: ${String(record.totals.calls)} / ${String(record.ceiling.calls)}, CNY ${record.totals.cny.toFixed(4)} / ${record.ceiling.cny.toFixed(2)}, stop ${record.stop}`,
    `terms: ${String(record.totals.terms)} over ${String(record.totals.tasks)} tasks, ${String(record.totals.termsInGold)} occurring in a gold session`,
    `decision: ${record.verdict.outcome} — ${record.verdict.reason}`,
  ];
}

export type ExpansionRunOptions = {
  readonly spec: ExpansionSpec;
  readonly client: LlmClient;
  readonly now: () => Date;
};

/**
 * Run the paid probe: one expansion call per target under both ceilings, then the shared record
 * builder. A task cut by a refusal is not appended, so a stopped run is visible in `stop` and in
 * `planComplete` rather than hidden in a half-filled item.
 */
export async function runExpansionPilot(options: ExpansionRunOptions): Promise<ExpansionRecord> {
  const model = pricedDispatchModel(options.spec.model);
  const tasks = expansionTasks(options.spec.fullFixture, options.spec.targets);
  const raw: ExpansionRawItem[] = [];
  let stop: ExpansionStop = 'completed';
  for (const task of tasks) {
    const prompt = buildExpansionPrompt(task.question, task.questionDate);
    if (options.client.stats.calls + 1 > options.spec.ceiling.calls) {
      stop = 'call-ceiling';
      break;
    }
    if (
      spentCny(options.client, model) + worstCaseCallCny(prompt.length, LME_EXPANSION_MAX_TOKENS, model)
      > options.spec.ceiling.cny
    ) {
      stop = 'cost-ceiling';
      break;
    }
    const before = options.client.usage;
    const reply = await budgetedChat(options.client, prompt, LME_EXPANSION_MAX_TOKENS, LME_EXPANSION_THINKING);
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
  return buildExpansionRecord(options.spec, raw, stop);
}

/**
 * R506: the write-side fact index pilot on the 22 coverage misses of the claimed 48k arm.
 *
 * ## What this round asks
 *
 * R502 rebuilt the 60 misses of the claimed 48k arm from committed packs and named 22 of them
 * coverage misses (`truncated` 10, `numeric` 10, `unretGold` 2): the gold fact never reached the
 * prompt in a form the reader could use. R503 retired the read-side rehearsal (net -17 tasks) and
 * R504 closed the deterministic write-unit levers at the same budget (best projected +0.06 pp).
 * R505 priced the remaining candidate — a write-side fact index that pays one model call per write
 * unit — and found the full 500-task index costs CNY 98.65 at its cheapest granularity (16.44x the
 * CNY 6 arm ceiling), while a targeted pilot on the 22 coverage misses at session granularity fits
 * inside the same ceiling at CNY 4.2775.
 *
 * This round buys exactly that pilot. On the 22 tasks the claimed arm answered wrong, it replaces
 * the deterministic 1,600-character windows with one extraction call per session that writes dated
 * factual notes into cortex, then answers from those notes with the read side of the claimed arm
 * unchanged (stemming, 48 hits, 48,000 characters, memory-only, plain answer, judge on).
 *
 * ## What the pilot can and cannot say
 *
 * The 22 tasks were selected because the claimed arm was wrong on all of them, so any task this
 * pilot answers right is a recovery with no possible loss inside the subset. Projected onto the
 * 500-task split each recovery is worth 0.2 pp, which fixes the gate before the run: at least 8 of
 * 22 recovered projects +1.6 pp, the smallest recovery count that clears the +1.5 pp gate. The
 * projection assumes nothing else on the split moves; only a full-split pair can measure that, so
 * `proceed` authorises the design of an in-budget full-split treatment, not a claim.
 *
 * ## Why the record can be replayed byte for byte
 *
 * Every derived field is a pure function of the stored replies: notes are re-parsed from the
 * extraction replies, re-ingested into a fresh cortex store, the pack is re-rendered from that
 * store, the answer prompt is re-rendered from the pack, and the judge verdict, per-item cost,
 * totals and verdict are recomputed. A tampered reply, pack or number therefore cannot survive
 * `replayExtractPilot`.
 */
import { createHash } from 'node:crypto';
import { createKnowledgeItem, defaultPolicy, type KnowledgeItem } from '../protocol/index.js';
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
  type MemoryLanePack,
} from './memory-lane-adapters.js';
import {
  CORTEX_LANE_NOW,
  CORTEX_LANE_TASK,
  CORTEX_TURN_TRUST,
  CORTEX_TURN_WEIGHT,
  cortexLanePack,
  laneChunks,
} from './memory-lane-cortex-arm.js';
import type { LlmClient } from './model-client.js';

export const LME_EXTRACT_SCHEMA = 'microglia.longmemeval-extract-pilot/1';
export const LME_EXTRACT_METRIC = 'longmemeval-extract-pilot@write-side-fact-index@session-pilot/1';
export const LME_EXTRACT_FIXTURE_SCHEMA = 'microglia.longmemeval-extract-pilot-targets/1';
export const LME_EXTRACT_FIXTURE_REL = 'eval/fixtures/longmemeval-extract-pilot-r506.json';
/** The arm the pilot measures: extraction at session granularity plus the claimed arm's read side. */
export const LME_EXTRACT_ARM = 'cortex-notes-extract-session-stem-time-budget48k-pilot';
/** The arm whose 22 misses are the pilot's targets. */
export const LME_EXTRACT_BASELINE_ARM = 'cortex-notes-window-stem-time-budget48k';
/** Completion allowance for one session extraction; R505 priced 256 tokens per call. */
export const LME_EXTRACT_MAX_TOKENS = 320;
/** Extraction and the judge run with thinking off so an allowance is spent on content, not thinking. */
export const LME_EXTRACT_THINKING = 'off';
export const LME_EXTRACT_LIMIT = 48;
export const LME_EXTRACT_MAX_CHARS = 48_000;
/** Tasks in the registered target set and in the split the projection runs over. */
export const LME_EXTRACT_TARGET_COUNT = 22;
export const LME_EXTRACT_SAMPLE = 500;
/** Recoveries of 22 needed for the projection to clear +1.5 pp: 8 x 0.2 pp = +1.6 pp. */
export const LME_EXTRACT_RECOVERY_GATE = 8;
/** Parsed failures tolerated in a pilot of 22; the claimed 48k record had 1 in 500. */
export const LME_EXTRACT_PARSE_FAILURE_LIMIT = 1;
/** The coverage classes R502 counted as coverage misses. */
export const LME_EXTRACT_COVERAGE = ['truncated', 'unretGold', 'unretOther', 'numeric'] as const;
export type ExtractCoverageClass = (typeof LME_EXTRACT_COVERAGE)[number];

/** How a paid pilot ended; `completed` means every call the plan named was made. */
export type ExtractPilotStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
/** What the verdict authorises: proceed to an in-budget split design, retire, or neither yet. */
export type ExtractPilotOutcome = 'proceed' | 'retire' | 'incomplete' | 'parse_guard';

export type ExtractCall = {
  readonly promptSha256: string;
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RawExtractItem = {
  readonly id: string;
  readonly extraction: readonly DispatchTurnInput[];
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
};

export type ExtractTargets = {
  readonly schema: typeof LME_EXTRACT_FIXTURE_SCHEMA;
  readonly source: {
    readonly ledger: string;
    readonly ledgerSha256: string;
    readonly record: string;
  };
  readonly ids: readonly string[];
  readonly classes: Readonly<Record<string, ExtractCoverageClass>>;
};

export type ExtractPilotItem = {
  readonly id: string;
  readonly coverageClass: ExtractCoverageClass;
  readonly sessions: number;
  readonly extraction: readonly ExtractCall[];
  readonly notes: number;
  readonly pack: MemoryLanePack;
  readonly answer: ExtractCall;
  readonly judge?: ExtractCall;
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly correct: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type ExtractPilotTotals = {
  readonly tasks: number;
  readonly sessions: number;
  readonly extractionCalls: number;
  readonly emptyExtractions: number;
  readonly notes: number;
  readonly packChars: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly parsed: number;
  readonly parseFailures: number;
  readonly judged: number;
  readonly recovered: number;
  readonly recoveredByClass: Readonly<Record<ExtractCoverageClass, number>>;
};

export type ExtractPilotVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  readonly targetsMatched: boolean;
  readonly parseGuard: boolean;
};

export type ExtractPilotRecord = {
  readonly schema: typeof LME_EXTRACT_SCHEMA;
  readonly metric: typeof LME_EXTRACT_METRIC;
  readonly lane: 'longmemeval-s';
  readonly arm: typeof LME_EXTRACT_ARM;
  readonly baseline: { readonly arm: string; readonly correct: number; readonly total: number };
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly generation: {
    readonly extractionMaxTokens: number;
    readonly answerMaxTokens: number;
    readonly judgeMaxTokens: number;
    readonly extractionThinking: string;
    readonly judgeThinking: string;
  };
  readonly targets: { readonly sha256: string; readonly ids: number; readonly ledgerSha256: string };
  readonly fixture: { readonly sha256: string; readonly tasks: number };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: ExtractPilotStop;
  readonly items: readonly ExtractPilotItem[];
  readonly totals: ExtractPilotTotals;
  readonly verdicts: ExtractPilotVerdicts;
  readonly verdict: {
    readonly outcome: ExtractPilotOutcome;
    readonly recovered: number;
    readonly gate: number;
    readonly projectedDeltaPp: number;
  };
  readonly limitations: readonly string[];
};

export const LME_EXTRACT_LIMITATIONS: readonly string[] = [
  'the pilot covers the 22 coverage misses of the claimed 48k arm, not the 500-task split: each recovered task projects to 0.2 pp on the split and the pilot is not an accuracy cell of its own',
  'the treatment adds a model-extracted fact index at session granularity (one extraction call per session, notes stored as cortex memories); the read side is the claimed 48k arm unchanged: stemming, 48 hits, 48,000 characters, memory-only pack, plain answer, judge on',
  'the projection assumes recovered tasks are net gains and no other task moves; only a full-split paired record can measure the arm',
  'sessions whose extraction reply names no durable fact contribute no note; a task whose sessions all return none stores an empty pack',
  'pilot stores are cortex EmbeddedMemory over CortexJournal on the in-memory storage, created fresh per build; the claimed 48k record was produced on cortex SqliteStorage',
  'the judge is the ported official LongMemEval prompt sent to the dispatch model with thinking off at 512 tokens, not the official gpt-4o judge',
  'cost is priced from the stored token usage at the band each reply was answered in on the committed deepseek-flash rate card with CNY at 7.2',
  'a task dropped after a refused call is not in the ledger; extraction calls it already made are spent but not counted in the totals',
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

function isCoverageClass(value: unknown): value is ExtractCoverageClass {
  return typeof value === 'string' && (LME_EXTRACT_COVERAGE as readonly string[]).includes(value);
}

/**
 * The prompt one session is extracted with.
 *
 * The session arrives as the lane's own session chunk (dated turns, relative dates already resolved
 * against each turn's timestamp), so the extractor reads the calendar meaning the store would keep.
 * The closing `Facts:` line is where the reply continues; the rules restate the output contract the
 * parser relies on, because a reply with prose around the lines would be indexed as facts.
 */
export function buildSessionExtractPrompt(statement: string): string {
  return [
    'You keep a fact index of one user\'s conversation history. Below is one session of it.',
    'Each line is one turn, and the bracketed date at the start of a line is the day that turn was said.',
    '',
    statement,
    '',
    'Write the durable facts this session states about the user: personal details, preferences, possessions, plans, events, transactions, counts, amounts and units, and changes to earlier facts.',
    'Write one fact per line, each beginning with the date it was stated as YYYY-MM-DD followed by a colon, for example:',
    '2023-05-19: The user ordered a green tea.',
    'Rules:',
    '- One fact per line; no bullets, no numbering, no heading, no commentary.',
    '- Copy names, amounts, counts and units exactly as the session states them.',
    '- Resolve a relative date such as "last week" against the date of the turn that states it.',
    '- When a later turn updates an earlier fact, write the updated value beside any distinct earlier fact.',
    '- If the session states no durable fact, reply with the single word NONE.',
    'Facts:',
  ].join('\n');
}

/**
 * The notes a reply yields, in reply order with duplicates dropped.
 *
 * Extraction is a writing task with a strict contract and a model that may still answer with
 * bullets, numbering or a fence; stripping the wrappers keeps a formatting slip from turning one
 * fact into an unsearchable line. `NONE` is the registered way to say the session held no fact.
 */
export function parseExtractedNotes(reply: string): readonly string[] {
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const raw of reply.split(/\r?\n/)) {
    let line = raw.trim();
    if (line === '' || line.startsWith('```')) continue;
    line = line.replace(/^[-*\u2022](?:\s+|$)/, '').replace(/^\d+[.)](?:\s+|$)/, '').trim();
    if (line === '' || /^none\.?$/i.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    notes.push(line);
  }
  return notes;
}

/** The memory id of one extracted note: task, session index, note index. */
export function extractNoteId(taskId: string, sessionIndex: number, noteIndex: number): string {
  return `${taskId}#x${String(sessionIndex).padStart(4, '0')}.${String(noteIndex).padStart(4, '0')}`;
}

/**
 * The knowledge items one session's notes become.
 *
 * One host-asserted exemplar per note line, the same tier and trust the lane's own chunks carry, so
 * cortex's admission gate sees notes exactly as it sees turns and a note is retrievable on its own.
 */
export function extractNoteItems(
  task: LongMemEvalTask,
  sessionIndex: number,
  notes: readonly string[],
): readonly KnowledgeItem[] {
  return notes.map((note, noteIndex) =>
    createKnowledgeItem(
      {
        namespace: task.id,
        kind: 'exemplar',
        scope: { task: CORTEX_LANE_TASK },
        statement: note,
        evidence: {
          feedbackId: `lane:${task.id}`,
          runId: `lane:${task.id}`,
          at: CORTEX_LANE_NOW,
          weight: CORTEX_TURN_WEIGHT,
        },
        trust: CORTEX_TURN_TRUST,
        dedupeKey: extractNoteId(task.id, sessionIndex, noteIndex),
        tier: 'host-asserted',
      },
      defaultPolicy,
      CORTEX_LANE_NOW,
      extractNoteId(task.id, sessionIndex, noteIndex),
    ),
  );
}

/**
 * The 22 targets, derived from the committed R502 residual ledger.
 *
 * A target is a row the ledger marks wrong on the treatment arm (the claimed 48k arm) whose
 * treatment class is one of the four coverage classes. The order is the ledger's, which is the
 * released fixture's order, so a rebuild cannot shuffle the plan.
 */
export function deriveExtractTargets(ledger: unknown, ledgerSha256: string): ExtractTargets {
  if (!isRecord(ledger) || !Array.isArray(ledger['rows'])) {
    throw new RangeError('residual ledger fixture must carry a rows array');
  }
  const classes: Record<string, ExtractCoverageClass> = {};
  const ids: string[] = [];
  for (const row of ledger['rows']) {
    if (!isRecord(row) || typeof row['id'] !== 'string' || !isRecord(row['treatment'])) {
      throw new RangeError('residual ledger row must carry an id and a treatment object');
    }
    const taskClass = row['treatment']['taskClass'];
    if (row['treatment']['correct'] === false && isCoverageClass(taskClass)) {
      ids.push(row['id']);
      classes[row['id']] = taskClass;
    }
  }
  if (ids.length !== LME_EXTRACT_TARGET_COUNT) {
    throw new RangeError(
      `residual ledger must mark ${String(LME_EXTRACT_TARGET_COUNT)} coverage misses, got ${String(ids.length)}`,
    );
  }
  return {
    schema: LME_EXTRACT_FIXTURE_SCHEMA,
    source: {
      ledger: 'eval/fixtures/longmemeval-residual-ledger.json',
      ledgerSha256,
      record: 'poc-longmemeval-residual-ledger-r502',
    },
    ids,
    classes,
  };
}

/** Structural validation of a targets fixture against the registered counts. */
export function checkExtractTargets(value: unknown): ExtractTargets {
  if (!isRecord(value)) throw new RangeError('extract pilot targets must be an object');
  if (value['schema'] !== LME_EXTRACT_FIXTURE_SCHEMA) {
    throw new RangeError(`extract pilot targets schema must be ${LME_EXTRACT_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (
    !isRecord(source) ||
    typeof source['ledger'] !== 'string' ||
    typeof source['ledgerSha256'] !== 'string' ||
    typeof source['record'] !== 'string'
  ) {
    throw new RangeError('extract pilot targets source must name ledger, ledgerSha256 and record');
  }
  const ids = value['ids'];
  const classes = value['classes'];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new RangeError('extract pilot targets ids must be a string array');
  }
  if (ids.length !== LME_EXTRACT_TARGET_COUNT) {
    throw new RangeError(`extract pilot targets must number ${String(LME_EXTRACT_TARGET_COUNT)} ids`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new RangeError('extract pilot targets ids repeat');
  }
  if (!isRecord(classes)) throw new RangeError('extract pilot targets classes must be an object');
  const checked: Record<string, ExtractCoverageClass> = {};
  for (const id of ids as readonly string[]) {
    const taskClass = classes[id];
    if (!isCoverageClass(taskClass)) {
      throw new RangeError(`extract pilot target ${id} carries no coverage class`);
    }
    checked[id] = taskClass;
  }
  if (Object.keys(classes).length !== ids.length) {
    throw new RangeError('extract pilot targets classes name a task outside the id list');
  }
  return {
    schema: LME_EXTRACT_FIXTURE_SCHEMA,
    source: {
      ledger: source['ledger'],
      ledgerSha256: source['ledgerSha256'],
      record: source['record'],
    },
    ids: ids as readonly string[],
    classes: checked,
  };
}

export type ExtractPilotSpec = {
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
  readonly fixtureSha256: string;
};

/** The cells of one turn that enter the record: no prompt, because a prompt is rebuilt from the fixture. */
function callOf(promptSha256: string, turn: DispatchTurnInput): ExtractCall {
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

function bandedTurns(turns: readonly ExtractCall[]): BandedUsage {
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

function checkedRawItem(value: unknown): RawExtractItem {
  if (!isRecord(value)) throw new RangeError('extract pilot item must be an object');
  if (typeof value['id'] !== 'string' || value['id'] === '') {
    throw new RangeError('extract pilot item must carry an id');
  }
  const extraction = value['extraction'];
  if (!Array.isArray(extraction) || !extraction.every(isTurnShape)) {
    throw new RangeError(`extract pilot item ${value['id']}: extraction must be a turn array`);
  }
  if (!isTurnShape(value['answer'])) {
    throw new RangeError(`extract pilot item ${value['id']}: answer must be a turn`);
  }
  const judge = value['judge'];
  if (judge !== undefined && !isTurnShape(judge)) {
    throw new RangeError(`extract pilot item ${value['id']}: judge must be a turn when present`);
  }
  return {
    id: value['id'],
    extraction,
    answer: value['answer'],
    ...(judge === undefined ? {} : { judge }),
  };
}

/**
 * The sessions of one task in lane order: the same session chunks the claimed arm's intake would
 * group, with relative dates already resolved against each turn's timestamp.
 */
function sessionStatements(task: LongMemEvalTask): readonly string[] {
  return laneChunks(task, 'session', true).map((chunk) => chunk.statement);
}

/**
 * What one notes pack is built from: the rendered pack, the note count, and the search hit ids the
 * pack was rendered out of.
 *
 * The hit ids are the stage between candidacy and rendering. R521's read-loss ledger needs them to
 * separate the top-k cut from the character budget; the pilot record itself never stores them, so
 * they are returned rather than added to the record shape.
 */
export async function packOfNotesWithHits(
  task: LongMemEvalTask,
  noteGroups: readonly (readonly string[])[],
): Promise<{ readonly pack: MemoryLanePack; readonly notes: number; readonly hitIds: readonly string[] }> {
  const memory = await EmbeddedMemory.open(
    new CortexJournal({ storage: new InMemoryCortexStorage() }),
  );
  let notes = 0;
  for (let sessionIndex = 0; sessionIndex < noteGroups.length; sessionIndex += 1) {
    const group = noteGroups[sessionIndex]!;
    notes += group.length;
    for (const item of extractNoteItems(task, sessionIndex, group)) await memory.putKnowledge(item);
  }
  const hits = await memory.search({
    task: CORTEX_LANE_TASK,
    text: task.question,
    namespace: task.id,
    limit: LME_EXTRACT_LIMIT,
    stemming: true,
  });
  const pack = await cortexLanePack(memory, task, {
    limit: LME_EXTRACT_LIMIT,
    maxChars: LME_EXTRACT_MAX_CHARS,
    stemming: true,
    granularity: 'window',
    time: true,
  });
  await memory.close();
  return { pack, notes, hitIds: hits.map((hit) => hit.item.id) };
}

async function packOfNotes(
  task: LongMemEvalTask,
  noteGroups: readonly (readonly string[])[],
): Promise<{ readonly pack: MemoryLanePack; readonly notes: number }> {
  const { pack, notes } = await packOfNotesWithHits(task, noteGroups);
  return { pack, notes };
}

function emptyByClass(): Record<ExtractCoverageClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, numeric: 0 };
}

/**
 * Build the record from stored replies. Pure: every field is recomputed here, so the record a run
 * writes and the record its replay rebuilds can only agree if the arithmetic is right.
 */
export async function buildExtractPilotRecord(
  spec: ExtractPilotSpec,
  targets: ExtractTargets,
  fixtureText: string,
  rawItems: readonly RawExtractItem[],
  stop: ExtractPilotStop,
): Promise<ExtractPilotRecord> {
  const model = pricedDispatchModel(spec.model);
  const tasks = longMemEvalTasks(JSON.parse(fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const targetIds = new Set(targets.ids);
  for (const id of targets.ids) {
    if (!taskById.has(id)) throw new RangeError(`extract pilot target ${id} is not in the fixture`);
  }
  const raw = rawItems.map(checkedRawItem);
  const seen = new Set<string>();
  for (const item of raw) {
    if (!targetIds.has(item.id)) throw new RangeError(`extract pilot item ${item.id} is not a target`);
    if (seen.has(item.id)) throw new RangeError(`extract pilot item ${item.id} repeats`);
    seen.add(item.id);
  }
  const items: ExtractPilotItem[] = [];
  for (const entry of raw) {
    const task = taskById.get(entry.id)!;
    const coverageClass = targets.classes[entry.id]!;
    const sessions = sessionStatements(task);
    if (entry.extraction.length !== sessions.length) {
      throw new RangeError(
        `extract pilot item ${entry.id}: ${String(entry.extraction.length)} extraction replies for ${String(sessions.length)} sessions`,
      );
    }
    const extraction = entry.extraction.map((turn, index) =>
      callOf(sha256Hex(buildSessionExtractPrompt(sessions[index]!)), turn),
    );
    const groups = entry.extraction.map((turn) => parseExtractedNotes(turn.reply));
    const { pack, notes } = await packOfNotes(task, groups);
    const answerPrompt = renderLongMemEvalPrompt(task, pack, 'memory-only', 'plain');
    const candidate = parseMemoryLaneCandidate(entry.answer.reply, 'plain');
    if (entry.judge !== undefined && candidate === undefined) {
      throw new RangeError(`extract pilot item ${entry.id}: a judge turn was recorded for an unparseable answer`);
    }
    const judge =
      entry.judge === undefined
        ? undefined
        : callOf(sha256Hex(longMemEvalJudgePrompt(task, candidate!)), entry.judge);
    const judgeVerdict = entry.judge === undefined ? null : parseJudgeVerdict(entry.judge.reply);
    const turns = [...extraction, callOf(sha256Hex(answerPrompt), entry.answer), ...(judge === undefined ? [] : [judge])];
    const usd = billOf(bandedTurns(turns), model).usd;
    items.push({
      id: entry.id,
      coverageClass,
      sessions: sessions.length,
      extraction,
      notes,
      pack,
      answer: callOf(sha256Hex(answerPrompt), entry.answer),
      ...(judge === undefined ? {} : { judge }),
      parsed: candidate !== undefined,
      judgeVerdict,
      correct: judgeVerdict === 'yes',
      usd,
      cny: round4(usd * CNY_PER_USD),
    });
  }
  const everyCall = items.flatMap((item) => [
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
  const recoveredByClass = emptyByClass();
  let recovered = 0;
  for (const item of items) {
    if (!item.correct) continue;
    recovered += 1;
    recoveredByClass[item.coverageClass] += 1;
  }
  const parsed = items.filter((item) => item.parsed).length;
  const judged = items.filter((item) => item.judge !== undefined).length;
  const callCount = everyCall.reduce((sum, turn) => sum + turn.calls, 0);
  const totals: ExtractPilotTotals = {
    tasks: items.length,
    sessions: items.reduce((sum, item) => sum + item.sessions, 0),
    extractionCalls: items.reduce((sum, item) => sum + item.extraction.length, 0),
    emptyExtractions: items.reduce(
      (sum, item) =>
        sum + item.extraction.filter((turn) => parseExtractedNotes(turn.reply).length === 0).length,
      0,
    ),
    notes: items.reduce((sum, item) => sum + item.notes, 0),
    packChars: items.reduce((sum, item) => sum + item.pack.rendered.length, 0),
    calls: callCount,
    ...usage,
    usd,
    cny: round4(usd * CNY_PER_USD),
    parsed,
    parseFailures: items.length - parsed,
    judged,
    recovered,
    recoveredByClass,
  };
  const planned = targets.ids.length;
  const dispatched = items.length;
  const planComplete = stop === 'completed' && dispatched === planned;
  const promptsHashed =
    everyCall.length > 0 && everyCall.every((turn) => /^[0-9a-f]{64}$/.test(turn.promptSha256));
  const verdicts: ExtractPilotVerdicts = {
    ceilingRespected: totals.calls <= spec.ceiling.calls && totals.cny <= spec.ceiling.cny,
    planComplete,
    judgeComplete:
      dispatched > 0 && items.every((item) => !item.parsed || item.judge !== undefined),
    promptsHashed,
    targetsMatched: dispatched === planned && items.every((item) => targetIds.has(item.id)),
    parseGuard: totals.parseFailures <= LME_EXTRACT_PARSE_FAILURE_LIMIT,
  };
  const outcome: ExtractPilotOutcome = !planComplete || !verdicts.judgeComplete
    ? 'incomplete'
    : !verdicts.parseGuard
      ? 'parse_guard'
      : recovered >= LME_EXTRACT_RECOVERY_GATE
        ? 'proceed'
        : 'retire';
  const record: ExtractPilotRecord = {
    schema: LME_EXTRACT_SCHEMA,
    metric: LME_EXTRACT_METRIC,
    lane: 'longmemeval-s',
    arm: LME_EXTRACT_ARM,
    baseline: {
      arm: LME_EXTRACT_BASELINE_ARM,
      correct: 0,
      total: LME_EXTRACT_TARGET_COUNT,
    },
    model,
    ceiling: {
      calls: spec.ceiling.calls,
      cny: spec.ceiling.cny,
      cnyPerUsd: CNY_PER_USD,
    },
    generation: {
      extractionMaxTokens: LME_EXTRACT_MAX_TOKENS,
      answerMaxTokens: MEMORY_LANE_ANSWER_MAX_TOKENS,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
      extractionThinking: LME_EXTRACT_THINKING,
      judgeThinking: MEMORY_LANE_JUDGE_THINKING,
    },
    targets: {
      sha256: spec.targetsSha256,
      ids: planned,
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
      gate: LME_EXTRACT_RECOVERY_GATE,
      projectedDeltaPp: round2((recovered / LME_EXTRACT_SAMPLE) * 100),
    },
    limitations: LME_EXTRACT_LIMITATIONS,
  };
  return record;
}

/**
 * Replay a stored record from its replies against the targets and the fixture.
 *
 * The rebuild runs the same builder, so a record whose pack, notes, prompt hashes, costs, totals or
 * verdict were edited by hand comes back different and the caller's comparison fails.
 */
export async function replayExtractPilot(
  record: ExtractPilotRecord,
  targets: ExtractTargets,
  fixtureText: string,
): Promise<ExtractPilotRecord> {
  if (record.schema !== LME_EXTRACT_SCHEMA) {
    throw new RangeError(`extract pilot record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_EXTRACT_METRIC) {
    throw new RangeError(`extract pilot record metric mismatch: ${String(record.metric)}`);
  }
  if (record.targets.ids !== targets.ids.length) {
    throw new RangeError(
      `extract pilot record names ${String(record.targets.ids)} targets, the fixture ${String(targets.ids.length)}`,
    );
  }
  if (record.targets.ledgerSha256 !== targets.source.ledgerSha256) {
    throw new RangeError('extract pilot record targets a different ledger');
  }
  if (sha256Hex(fixtureText) !== record.fixture.sha256) {
    throw new RangeError('extract pilot fixture does not match the record sha256');
  }
  const raw: RawExtractItem[] = record.items.map((item) => ({
    id: item.id,
    extraction: item.extraction.map((turn) => ({
      reply: turn.reply,
      usage: { ...turn.usage },
      band: turn.band,
      calls: turn.calls,
    })),
    answer: {
      reply: item.answer.reply,
      usage: { ...item.answer.usage },
      band: item.answer.band,
      calls: item.answer.calls,
    },
    ...(item.judge === undefined
      ? {}
      : {
          judge: {
            reply: item.judge.reply,
            usage: { ...item.judge.usage },
            band: item.judge.band,
            calls: item.judge.calls,
          },
        }),
  }));
  return buildExtractPilotRecord(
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

export type ExtractPilotRunOptions = {
  readonly targets: ExtractTargets;
  readonly fixtureText: string;
  readonly client: LlmClient;
  readonly now: () => Date;
  readonly model: string;
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly targetsSha256: string;
};

type CallResult =
  | { readonly ok: true; readonly turn: DispatchTurnInput }
  | { readonly ok: false; readonly stop: ExtractPilotStop };

async function callUnderCeiling(
  options: ExtractPilotRunOptions,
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
 * Run the paid pilot: for each target task, extract its sessions, answer from the extracted notes
 * and judge the answer. Both ceilings are checked before every call, and a task cut by a refusal is
 * dropped from the record rather than stored half-answered.
 */
export async function runExtractPilot(options: ExtractPilotRunOptions): Promise<ExtractPilotRecord> {
  const model = pricedDispatchModel(options.model);
  const tasks = longMemEvalTasks(JSON.parse(options.fixtureText) as unknown);
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  const planned = options.targets.ids.map((id) => {
    const task = taskById.get(id);
    if (task === undefined) throw new RangeError(`extract pilot target ${id} is not in the fixture`);
    return task;
  });
  const raw: RawExtractItem[] = [];
  let stop: ExtractPilotStop = 'completed';
  for (const task of planned) {
    const sessions = sessionStatements(task);
    const extraction: DispatchTurnInput[] = [];
    let halted = false;
    for (const statement of sessions) {
      const result = await callUnderCeiling(
        options,
        options.client,
        model,
        buildSessionExtractPrompt(statement),
        LME_EXTRACT_MAX_TOKENS,
        LME_EXTRACT_THINKING,
      );
      if (!result.ok) {
        stop = result.stop;
        halted = true;
        break;
      }
      extraction.push(result.turn);
    }
    if (halted) break;
    const groups = extraction.map((turn) => parseExtractedNotes(turn.reply));
    const { pack } = await packOfNotes(task, groups);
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
        LME_EXTRACT_THINKING,
      );
      if (!judged.ok) {
        raw.push({ id: task.id, extraction, answer: answered.turn });
        stop = judged.stop;
        break;
      }
      judge = judged.turn;
    }
    raw.push({
      id: task.id,
      extraction,
      answer: answered.turn,
      ...(judge === undefined ? {} : { judge }),
    });
  }
  return buildExtractPilotRecord(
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
export function extractPilotLines(record: ExtractPilotRecord): string[] {
  const { totals, verdict, verdicts } = record;
  return [
    `[longmemeval-extract-pilot] arm=${record.arm} baseline=${record.baseline.arm} model=${record.model}`,
    `[longmemeval-extract-pilot] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(2)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[longmemeval-extract-pilot] generation extractionMaxTokens=${String(record.generation.extractionMaxTokens)} answerMaxTokens=${String(record.generation.answerMaxTokens)} judgeMaxTokens=${String(record.generation.judgeMaxTokens)} extractionThinking=${record.generation.extractionThinking} judgeThinking=${record.generation.judgeThinking}`,
    `[longmemeval-extract-pilot] targets sha256=${record.targets.sha256} ids=${String(record.targets.ids)} ledgerSha256=${record.targets.ledgerSha256}`,
    `[longmemeval-extract-pilot] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} stop=${record.stop}`,
    `[longmemeval-extract-pilot] extraction sessions=${String(totals.sessions)} calls=${String(totals.extractionCalls)} empty=${String(totals.emptyExtractions)} notes=${String(totals.notes)} packChars=${String(totals.packChars)}`,
    `[longmemeval-extract-pilot] answers parsed=${String(totals.parsed)} parseFailures=${String(totals.parseFailures)} judged=${String(totals.judged)} recovered=${String(totals.recovered)} byClass=truncated:${String(totals.recoveredByClass.truncated)},unretGold:${String(totals.recoveredByClass.unretGold)},unretOther:${String(totals.recoveredByClass.unretOther)},numeric:${String(totals.recoveredByClass.numeric)}`,
    `[longmemeval-extract-pilot] spend calls=${String(totals.calls)} promptTokens=${String(totals.promptTokens)} cachedTokens=${String(totals.cachedTokens)} completionTokens=${String(totals.completionTokens)} usd=${totals.usd.toFixed(4)} cny=${totals.cny.toFixed(4)}`,
    `[longmemeval-extract-pilot] verdicts ceilingRespected=${formatBool(verdicts.ceilingRespected)} planComplete=${formatBool(verdicts.planComplete)} judgeComplete=${formatBool(verdicts.judgeComplete)} promptsHashed=${formatBool(verdicts.promptsHashed)} targetsMatched=${formatBool(verdicts.targetsMatched)} parseGuard=${formatBool(verdicts.parseGuard)}`,
    `[longmemeval-extract-pilot] verdict outcome=${verdict.outcome} recovered=${String(verdict.recovered)} gate=${String(verdict.gate)} projectedDeltaPp=${verdict.projectedDeltaPp.toFixed(2)}`,
  ];
}

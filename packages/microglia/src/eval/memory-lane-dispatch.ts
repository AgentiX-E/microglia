/**
 * Paid dispatch for the two memory lanes, under a pre-registered ceiling, with a replayable record.
 *
 * P0a built the lane adapters without a model call. This module is the other half a paid run needs:
 * it turns the five-method lane contract into a sequence of calls whose spend is bounded before each
 * call, whose credentials come from the environment rather than the source, and whose record can be
 * replayed byte for byte from the stored replies without touching the network.
 *
 * ## The ceiling is checked before the call, not after the invoice
 *
 * Two ceilings are pre-registered: HTTP attempts (`calls`) and CNY (`cny`). A call is refused when
 * the attempt count is already at its ceiling, and it is refused when the **worst-case** cost of the
 * call would overshoot the CNY ceiling. The worst case is an upper bound rather than an estimate:
 * BPE tokens are never more numerous than the characters that produced them, the prompt is priced at
 * the peak miss rate (the more expensive of the two bands), the completion allowance is priced at the
 * peak output rate, and a fixed framing allowance covers the chat template. A run therefore cannot
 * spend more than the ceiling it was given unless the provider bills tokens it did not receive.
 *
 * ## The record is a pure function of what the provider said
 *
 * Every derived field — parsed answer, deterministic check, judge verdict, item metric, per-band
 * bill, totals and verdicts — is recomputed from the stored replies, token usage and billing band.
 * The fixture bytes and prompts are hashed into the record, so `replayMemoryLaneDispatch` refuses a
 * fixture that moved and returns a record that differs byte for byte from a tampered field. CI runs
 * that replay with no key present; the paid run itself runs the same replay before it uploads.
 *
 * ## What this module does not claim
 *
 * The arm carries an empty memory pack. This is the dispatch-path verification arm: it proves the
 * keys, the ceiling, the parser, the scorer and the replay work against a real endpoint, and it is
 * not a statement about the memory mechanism or a leaderboard cell. LongMemEval-S's official score
 * is an LLM judge on gpt-4o; `--judge` sends the ported official prompt to the dispatch model, which
 * is recorded as the judge model and is not claimed to be the official judge.
 */
import { createHash } from 'node:crypto';
import { FULL_FIXTURE_TASKS } from './lane-full-fixtures.js';
import { MicrogliaError } from '@agentix-e/microglia';
import {
  EMPTY_BANDED,
  RATE_CARD,
  addUsage,
  bandOf,
  bandsFor,
  billOf,
  type BandedUsage,
  type RateBand,
  type TokenUsage,
} from './cost.js';
import {
  LOCOMO_LANE,
  LONG_MEM_EVAL_LANE,
  locomoItemMetric,
  locomoTasks,
  longMemEvalDeterministicCheck,
  longMemEvalJudgePrompt,
  longMemEvalTasks,
  parseMemoryLaneCandidate,
  renderLocomoPrompt,
  renderLongMemEvalPrompt,
  scoreLocomoCandidate,
  type AnswerStyle,
  type LocomoTask,
  type LongMemEvalTask,
  type MemoryLaneEvidence,
  type MemoryLanePack,
} from './memory-lane-adapters.js';
import { answerStyleOf, memoryArmLimitations } from './memory-lane-cortex-arm.js';
import { locomoPackTurns } from './memory-locomo-premise-gate.js';
import {
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  parsePremiseRescueLabel,
  premiseAttributionFlag,
  premiseRescueOutcome,
  selectPremiseCheckEvidence,
  selectPremiseRescueEvidence,
  type PremiseRescueLabel,
  type PremiseRescueOutcome,
} from '../memory/premise-rescue.js';
import { LlmClient, restModelOf, type ChatReply } from './model-client.js';

export const MEMORY_LANE_DISPATCH_SCHEMA = 'microglia.memory-lane-dispatch/1';
export const MEMORY_LANE_DISPATCH_METRIC = 'memory-lane-dispatch@ceiling-replay/1';
/** HTTP attempts a memory-lane dispatch may spend when its preregistration names none. */
export const MEMORY_LANE_CALL_CEILING = 24;
/** CNY a memory-lane dispatch may spend when its preregistration names none. */
export const MEMORY_LANE_COST_CEILING_CNY = 3;
/** The fixed conversion used across this repository's bills ($5.21526 = CNY 37.5499). */
export const CNY_PER_USD = 7.2;
/** Embedding-3 list price in CNY per million input tokens (Batch is half). */
export const EMBEDDING_CNY_PER_MILLION_TOKENS = 0.5;
/** Per-run embedding ceiling checked with a character-level bound before every embed call. */
export const MEMORY_LANE_EMBEDDING_CEILING_CNY = 0.5;
/**
 * Answer and judge allowances.
 *
 * The first paid pilot (`poc-memory-lane-dispatch-r376-pilot`) ran with 200 answer tokens and
 * produced an empty content for 2 of 6 questions while every one of the other four hit the cap:
 * the endpoint's default thinking consumed the whole allowance before the answer began. A second
 * paid pass at 1024 tokens left one preference question (q-75832dbd) still empty after its full
 * completion allowance was spent. 4096 answer tokens and 512 judge tokens leave room for the
 * thinking block and a complete answer, and the worst-case ceiling still prices every one of those
 * tokens at the peak output rate.
 */
export const MEMORY_LANE_ANSWER_MAX_TOKENS = 4096;
export const MEMORY_LANE_JUDGE_MAX_TOKENS = 512;
/**
 * The judge's thinking switch. R498 classified 49 of 5,000 committed arm-tasks as a judge tail —
 * an empty judge reply at exactly the 512-token allowance because the endpoint's default thinking
 * consumed the cap — and R499 re-judged them under two repairs: thinking off at the same 512 cap
 * resolved 49/49 tails (45 yes, 4 no) with 19/20 control agreement for CNY 0.018, while a 2,048
 * cap still left one reply empty. The judge is a yes/no reader of a fixed prompt; the switch is
 * pinned off so a verdict is never lost to a thinking block.
 */
export const MEMORY_LANE_JUDGE_THINKING = 'off';
/** One-word check allowance for the staged premise-rescue read policy (R401/R404 measured 16). */
export const MEMORY_LANE_READ_MAX_TOKENS = 16;
/** The read policies a dispatch can register; the first is the R404/R412 measured two-stage check. */
export const READ_POLICIES = ['premise-rescue'] as const;
export type ReadPolicy = (typeof READ_POLICIES)[number];
/** The arm every P0b dispatch runs: the lane's own transcript, no distilled memory pack. */
export const DISPATCH_ARM_EMPTY = 'no-memory-baseline';
/** The only credential a memory-lane dispatch reads, by name. */
export const DISPATCH_CREDENTIAL_NAME = 'DEEPSEEK_API_KEY';

const CHAT_FRAMING_TOKENS = 64;
const EMPTY_PACK: MemoryLanePack = { rendered: '', ids: [] };

export type MemoryLaneName = typeof LONG_MEM_EVAL_LANE | typeof LOCOMO_LANE;
export const MEMORY_LANE_NAMES: readonly MemoryLaneName[] = [LONG_MEM_EVAL_LANE, LOCOMO_LANE];
export type MemoryLaneTask = LongMemEvalTask | LocomoTask;

export type DispatchStop = 'completed' | 'call-ceiling' | 'cost-ceiling';
export type JudgeVerdict = 'yes' | 'no' | 'unparsed';

export type DispatchTurnInput = {
  readonly reply: string;
  readonly usage: TokenUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type RawDispatchItem = {
  readonly taskId: string;
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput;
  /** First-stage premise-check reply when the read policy flagged the row. */
  readonly check?: DispatchTurnInput;
  /** Rescue-check reply when the first-stage premise check said UNSUPPORTED. */
  readonly rescueTurn?: DispatchTurnInput;
  /** The rendered memory pack the prompt carried; absent only for the empty-pack baseline arm. */
  readonly pack?: MemoryLanePack;
};

export type DispatchCeiling = {
  readonly calls: number;
  readonly cny: number;
  /** Optional separate CNY cap on embedding spend, so a semantic arm registers both ceilings. */
  readonly embeddingCny?: number;
};

export type DispatchEmbeddingInput = {
  readonly model: string;
  readonly calls: number;
  readonly inputs: number;
  readonly tokens: number;
};

export type DispatchEmbeddingRecord = DispatchEmbeddingInput & {
  readonly cny: number;
  readonly usd: number;
};

export type DispatchSpec = {
  readonly lane: MemoryLaneName;
  readonly arm: string;
  readonly model: string;
  readonly judge: boolean;
  readonly ceiling: DispatchCeiling;
  readonly fixtureSha256: string;
  readonly limit?: number;
  /** Tasks skipped from the head of the fixture; absent is zero, and only a nonzero value is recorded. */
  readonly offset?: number;
  /** Step between selected tasks; absent is one, and only a value above one is recorded. */
  readonly stride?: number;
  /** Absent means the transcript is in the prompt; `memory-only` withholds it. */
  readonly evidence?: MemoryLaneEvidence;
  /** Stored embedding usage for arms that retrieve semantically; priced from `tokens`. */
  readonly embedding?: DispatchEmbeddingInput;
  /** Optional staged read policy applied after the base answer; absent keeps earlier records byte-identical. */
  readonly readPolicy?: ReadPolicy;
};

export type DispatchRescueStage = DispatchTurnInput & {
  readonly promptSha256: string;
  readonly label: PremiseRescueLabel;
};

export type DispatchRescueOutcome = PremiseRescueOutcome | 'incomplete';

export type DispatchRescueRecord = {
  readonly check?: DispatchRescueStage;
  readonly rescue?: DispatchRescueStage;
  readonly outcome: DispatchRescueOutcome;
};

export type DispatchReadPolicyTotals = {
  readonly flagged: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
  readonly incomplete: number;
};

export type DispatchItemRecord = {
  readonly id: string;
  readonly promptSha256: string;
  readonly pack?: { readonly rendered: string; readonly ids: readonly string[] };
  readonly answer: DispatchTurnInput;
  readonly judge?: DispatchTurnInput & { readonly promptSha256: string };
  readonly rescue?: DispatchRescueRecord;
  readonly parsed: boolean;
  readonly deterministicCorrect: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly judgeCorrect: boolean | null;
  readonly metric: number | null;
  readonly correct: boolean;
  readonly usd: number;
  readonly cny: number;
};

export type DispatchTotals = {
  readonly tasks: number;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly answered: number;
  readonly parseFailures: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly deterministicCorrect: number;
  readonly judgeCorrect: number | null;
  readonly metricMean: number | null;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  /** Present only when the dispatch registered a read policy. */
  readonly readPolicy?: DispatchReadPolicyTotals;
};

export type DispatchVerdicts = {
  readonly ceilingRespected: boolean;
  readonly planComplete: boolean;
  readonly judgeComplete: boolean;
  readonly promptsHashed: boolean;
  /** Present only when the dispatch registered a read policy. */
  readonly readPolicyComplete?: boolean;
};

export type MemoryLaneDispatchRecord = {
  readonly schema: typeof MEMORY_LANE_DISPATCH_SCHEMA;
  readonly metric: typeof MEMORY_LANE_DISPATCH_METRIC;
  readonly lane: MemoryLaneName;
  readonly arm: string;
  /** Written only when the evidence is not the transcript, so records from before the field existed replay. */
  readonly evidence?: MemoryLaneEvidence;
  readonly model: string;
  readonly judge: boolean;
  /** Written only when a staged read policy ran, so earlier records replay byte-identically. */
  readonly readPolicy?: ReadPolicy;
  readonly ceiling: {
    readonly calls: number;
    readonly cny: number;
    readonly cnyPerUsd: number;
    /** Written only when a separate embedding ceiling was registered with the run. */
    readonly embeddingCny?: number;
  };
  readonly generation: {
    readonly answerMaxTokens: number;
    readonly judgeMaxTokens: number;
  };
  /** Written only when the arm made embedding calls, so lexical-only records stay byte-identical. */
  readonly embedding?: DispatchEmbeddingRecord;
  readonly fixture: {
    readonly sha256: string;
    readonly tasks: number;
  };
  /** Written only when the selection starts after the fixture head, so earlier records replay byte-identically. */
  readonly offset?: number;
  /** Written only when the selection skips tasks, so earlier records replay byte-identically. */
  readonly stride?: number;
  readonly planned: number;
  readonly dispatched: number;
  readonly skipped: number;
  readonly stop: DispatchStop;
  readonly items: readonly DispatchItemRecord[];
  readonly totals: DispatchTotals;
  readonly verdicts: DispatchVerdicts;
  readonly limitations: readonly string[];
};

const EMPTY_PACK_LIMITATION =
  'the arm carries an empty memory pack: this validates the paid dispatch path, not the memory mechanism';
const READ_POLICY_LIMITATION =
  'the premise-rescue read policy adds up to two 16-token check calls on deterministically flagged LoCoMo rows and scores an abstained row as correct only in category 5, matching the R404/R412 counterfactual';

export const DISPATCH_LIMITATIONS: readonly string[] = [
  'the dispatch scores the fixture-sized sample, not a full split; its accuracy is a harness check, not a leaderboard cell',
  EMPTY_PACK_LIMITATION,
  'LongMemEval-S official scoring is an LLM judge; --judge sends the ported prompt to the dispatch model, which is recorded but is not the official judge',
  'LoCoMo is scored with the official deterministic F1 at the declared 0.5 threshold and sends no judge call',
  'cost is priced from the committed rate card at the band each reply was answered in; CNY uses the fixed 7.2 conversion',
  'the ceiling is refused before each call with a character-level token upper bound at peak rates, so normal provider billing cannot exceed it',
];

/**
 * The limitations a record carries, by arm.
 *
 * The empty-pack sentence is replaced rather than joined by the memory arm's: a record that says both
 * "the arm carries an empty memory pack" and how it built its pack is a record whose limitations
 * contradict its arm. The selection is a function of the arm name alone, so a replay rebuilds the same
 * list without asking which storage the live run opened.
 */
export function dispatchLimitations(
  arm: string,
  fullSplit = false,
  readPolicy?: ReadPolicy,
): readonly string[] {
  const scoped = fullSplit
    ? [
        'the dispatch scores the full official split, not the committed sample fixture; scoring uses the harness scorer and is not an official leaderboard submission',
        ...DISPATCH_LIMITATIONS.slice(1),
      ]
    : DISPATCH_LIMITATIONS;
  const base = readPolicy === undefined ? scoped : [...scoped, READ_POLICY_LIMITATION];
  if (arm === DISPATCH_ARM_EMPTY) return base;
  return [...base.filter((line) => line !== EMPTY_PACK_LIMITATION), ...memoryArmLimitations(arm, fullSplit)];
}

/** Validate a registered read policy; `undefined` means none ran. */
export function checkedReadPolicy(value: ReadPolicy | undefined): ReadPolicy | undefined {
  if (value === undefined) return undefined;
  if (!(READ_POLICIES as readonly string[]).includes(value)) {
    throw new RangeError(`unknown read policy: ${String(value)}`);
  }
  return value;
}

/** Resolve a CLI or workflow value: empty and `none` mean no policy, a registered name wins. */
export function readPolicyOf(value: string): ReadPolicy | undefined {
  const raw = value.trim();
  if (raw === '' || raw === 'none') return undefined;
  if ((READ_POLICIES as readonly string[]).includes(raw)) return raw as ReadPolicy;
  throw new RangeError(`unknown read policy: ${value}`);
}

/** The seam a memory arm plugs into: a name for the record and a pack per task. */
export type MemoryLaneArm = {
  readonly name: string;
  /** Absent means the prompt keeps the transcript beside the pack. */
  readonly evidence?: MemoryLaneEvidence;
  packFor(task: MemoryLaneTask): Promise<MemoryLanePack>;
};

const EMPTY_ARM: MemoryLaneArm = {
  name: DISPATCH_ARM_EMPTY,
  packFor: () => Promise.resolve(EMPTY_PACK),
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

function formatNullable(value: number | null, digits: number): string {
  return value === null ? 'null' : value.toFixed(digits);
}

/** Validate a lane name; refuses any string the dispatch does not know. */
export function memoryLaneNameOf(value: string): MemoryLaneName {
  if (value === LONG_MEM_EVAL_LANE) return LONG_MEM_EVAL_LANE;
  if (value === LOCOMO_LANE) return LOCOMO_LANE;
  throw new RangeError(`unknown memory lane: ${value}`);
}

/** The registered key, read from the environment by name; refuses an empty value without printing one. */
export function dispatchCredential(env: Readonly<Record<string, string | undefined>>): string {
  const value = env[DISPATCH_CREDENTIAL_NAME];
  if (value === undefined || value.trim() === '') {
    throw new RangeError(`${DISPATCH_CREDENTIAL_NAME} is required for a paid memory lane dispatch`);
  }
  return value;
}

/** A model id that the committed rate card can price; the provider prefix is translated first. */
export function pricedDispatchModel(model: string): string {
  const resolved = restModelOf(model).sent;
  if (bandsFor(resolved) === undefined) {
    throw new RangeError(`model ${model} is not priced on ${RATE_CARD.name}`);
  }
  return resolved;
}

/**
 * The worst-case CNY one call can cost: every prompt character as a token at the peak miss rate,
 * the full completion allowance at the peak output rate, plus a fixed chat-framing allowance.
 * Rounded up to six decimals so the bound stays a bound after rounding.
 */
export function worstCaseCallCny(promptChars: number, maxTokens: number, model: string): number {
  if (!Number.isInteger(promptChars) || promptChars < 0) {
    throw new RangeError('promptChars must be a non-negative integer');
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 0) {
    throw new RangeError('maxTokens must be a non-negative integer');
  }
  const rates = bandsFor(pricedDispatchModel(model))!;
  const usd =
    ((promptChars + CHAT_FRAMING_TOKENS) / 1_000_000) * rates.peak.miss +
    (maxTokens / 1_000_000) * rates.peak.out;
  return Math.ceil(usd * CNY_PER_USD * 1_000_000) / 1_000_000;
}

/** Whether the reply says yes or no; a reply that says both or neither is `unparsed`. */
export function parseJudgeVerdict(reply: string): JudgeVerdict {
  const lowered = reply.toLowerCase();
  const yes = /(^|[^a-z])yes([^a-z]|$)/.test(lowered);
  const no = /(^|[^a-z])no([^a-z]|$)/.test(lowered);
  if (yes && !no) return 'yes';
  if (no && !yes) return 'no';
  return 'unparsed';
}

function parseFixture(fixtureText: string): unknown {
  try {
    return JSON.parse(fixtureText) as unknown;
  } catch {
    throw new RangeError('memory lane fixture is not JSON');
  }
}

function laneTasks(lane: MemoryLaneName, fixtureText: string): readonly MemoryLaneTask[] {
  const document = parseFixture(fixtureText);
  return lane === LONG_MEM_EVAL_LANE ? longMemEvalTasks(document) : locomoTasks(document);
}

function lanePrompt(
  lane: MemoryLaneName,
  task: MemoryLaneTask,
  pack: MemoryLanePack,
  evidence: MemoryLaneEvidence,
  style: AnswerStyle,
): string {
  return lane === LONG_MEM_EVAL_LANE
    ? renderLongMemEvalPrompt(task as LongMemEvalTask, pack, evidence, style)
    : renderLocomoPrompt(task as LocomoTask, pack, evidence, style);
}

function checkedCeiling(ceiling: DispatchCeiling): DispatchCeiling {
  if (!Number.isInteger(ceiling.calls) || ceiling.calls <= 0) {
    throw new RangeError('ceiling.calls must be a positive integer');
  }
  if (!Number.isFinite(ceiling.cny) || ceiling.cny <= 0) {
    throw new RangeError('ceiling.cny must be a positive number');
  }
  if (
    ceiling.embeddingCny !== undefined &&
    (!Number.isFinite(ceiling.embeddingCny) || ceiling.embeddingCny <= 0)
  ) {
    throw new RangeError('ceiling.embeddingCny must be a positive number');
  }
  return {
    calls: ceiling.calls,
    cny: ceiling.cny,
    ...(ceiling.embeddingCny === undefined ? {} : { embeddingCny: ceiling.embeddingCny }),
  };
}

function checkedEmbedding(
  embedding: DispatchEmbeddingInput | undefined,
): DispatchEmbeddingRecord | undefined {
  if (embedding === undefined) return undefined;
  if (typeof embedding.model !== 'string' || embedding.model.trim() === '') {
    throw new RangeError('embedding usage must name a model');
  }
  for (const field of ['calls', 'inputs', 'tokens'] as const) {
    const value = embedding[field];
    if (!Number.isInteger(value) || value < 0) {
      throw new RangeError(`embedding ${field} must be a non-negative integer`);
    }
  }
  if (embedding.calls === 0 && (embedding.inputs > 0 || embedding.tokens > 0)) {
    throw new RangeError('embedding usage with inputs or tokens needs at least one call');
  }
  const cny = round4((embedding.tokens * EMBEDDING_CNY_PER_MILLION_TOKENS) / 1_000_000);
  const usd = round4(cny / CNY_PER_USD);
  return { model: embedding.model, calls: embedding.calls, inputs: embedding.inputs, tokens: embedding.tokens, cny, usd };
}

function checkedEvidence(evidence: MemoryLaneEvidence | undefined): MemoryLaneEvidence {
  if (evidence === undefined) return 'transcript';
  if (evidence !== 'transcript' && evidence !== 'memory-only') {
    throw new RangeError(`dispatch evidence must be transcript or memory-only, not '${String(evidence)}'`);
  }
  return evidence;
}

/**
 * First fixture task a dispatch selects. Zero is the only default; a negative, fractional or
 * out-of-range start is refused rather than silently clamped to a different selection.
 */
function checkedOffset(taskCount: number, offset: number | undefined): number {
  const start = offset ?? 0;
  if (!Number.isInteger(start) || start < 0 || start >= taskCount) {
    throw new RangeError(`offset must be an integer in [0, ${String(taskCount - 1)}]`);
  }
  return start;
}

function checkedStride(stride: number | undefined): number {
  const step = stride ?? 1;
  if (!Number.isInteger(step) || step < 1) {
    throw new RangeError('stride must be a positive integer');
  }
  return step;
}

function plannedCount(
  taskCount: number,
  limit: number | undefined,
  offset = 0,
  stride = 1,
): number {
  const selectable = Math.floor((taskCount - 1 - offset) / stride) + 1;
  const planned = limit === undefined ? selectable : limit;
  if (!Number.isInteger(planned) || planned < 1 || planned > selectable) {
    throw new RangeError(`limit must be an integer in [1, ${String(selectable)}]`);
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

function turnCost(turns: readonly { readonly usage: TokenUsage; readonly band: RateBand }[], model: string): {
  readonly usd: number;
  readonly cny: number;
} {
  const usd = billOf(bandedOfTurns(turns), model).usd;
  return { usd, cny: round4(usd * CNY_PER_USD) };
}

function checkedPack(entry: RawDispatchItem): MemoryLanePack {
  const pack = entry.pack;
  if (pack === undefined) {
    throw new RangeError(`dispatch item ${entry.taskId}: a memory arm must record its pack`);
  }
  if (typeof pack.rendered !== 'string' || !Array.isArray(pack.ids) || pack.ids.some((id) => typeof id !== 'string')) {
    throw new RangeError(`dispatch item ${entry.taskId}: pack must carry a rendered string and string ids`);
  }
  return pack;
}

/**
 * The pack an item's prompt was rendered with, by arm.
 *
 * The two arms are mutually exclusive on purpose: an empty-pack record that carries a pack and a memory
 * record that carries none both describe a prompt nobody sent. Refusing both here means a tampered or
 * half-written record cannot replay into a hash that happens to match the wrong prompt.
 */
function packForArm(entry: RawDispatchItem, arm: string): MemoryLanePack | undefined {
  if (arm === DISPATCH_ARM_EMPTY) {
    if (entry.pack !== undefined) {
      throw new RangeError(`dispatch item ${entry.taskId}: the no-memory arm records no pack`);
    }
    return undefined;
  }
  return checkedPack(entry);
}

function packRecord(pack: MemoryLanePack | undefined): {
  readonly pack?: { readonly rendered: string; readonly ids: readonly string[] };
} {
  return pack === undefined ? {} : { pack: { rendered: pack.rendered, ids: [...pack.ids] } };
}

function lmeItem(
  task: LongMemEvalTask,
  raw: RawDispatchItem,
  pack: MemoryLanePack | undefined,
  evidence: MemoryLaneEvidence,
  judgeMode: boolean,
  model: string,
  stop: DispatchStop,
  index: number,
  rawCount: number,
  style: AnswerStyle,
): DispatchItemRecord {
  const promptSha256 = sha256Hex(renderLongMemEvalPrompt(task, pack ?? EMPTY_PACK, evidence, style));
  const candidate = parseMemoryLaneCandidate(raw.answer.reply, style);
  const parsed = candidate !== undefined;
  const deterministicCorrect = candidate !== undefined && longMemEvalDeterministicCheck(task, candidate);
  let judgeRecord: (DispatchTurnInput & { readonly promptSha256: string }) | undefined;
  let judgeVerdict: JudgeVerdict | null = null;
  let judgeCorrect: boolean | null = null;
  if (judgeMode) {
    if (candidate === undefined) {
      if (raw.judge !== undefined) {
        throw new RangeError(`dispatch item ${task.id}: a judge turn was recorded for an unparsed reply`);
      }
      judgeVerdict = 'unparsed';
      judgeCorrect = false;
    } else {
      const judgePrompt = longMemEvalJudgePrompt(task, candidate);
      if (raw.judge === undefined) {
        if (!(index === rawCount - 1 && stop !== 'completed')) {
          throw new RangeError(`dispatch item ${task.id}: judge turn missing`);
        }
        judgeVerdict = 'unparsed';
        judgeCorrect = false;
      } else {
        judgeRecord = {
          reply: raw.judge.reply,
          usage: { ...raw.judge.usage },
          band: raw.judge.band,
          calls: raw.judge.calls,
          promptSha256: sha256Hex(judgePrompt),
        };
        judgeVerdict = parseJudgeVerdict(raw.judge.reply);
        judgeCorrect = judgeVerdict === 'yes';
      }
    }
  }
  const correct = judgeMode ? judgeCorrect === true : deterministicCorrect;
  const cost = turnCost(
    judgeRecord === undefined
      ? [{ usage: raw.answer.usage, band: raw.answer.band }]
      : [
          { usage: raw.answer.usage, band: raw.answer.band },
          { usage: judgeRecord.usage, band: judgeRecord.band },
        ],
    model,
  );
  return {
    id: task.id,
    promptSha256,
    ...packRecord(pack),
    answer: {
      reply: raw.answer.reply,
      usage: { ...raw.answer.usage },
      band: raw.answer.band,
      calls: raw.answer.calls,
    },
    ...(judgeRecord === undefined ? {} : { judge: judgeRecord }),
    parsed,
    deterministicCorrect,
    judgeVerdict,
    judgeCorrect,
    metric: null,
    correct,
    usd: cost.usd,
    cny: cost.cny,
  };
}

function rescueStageOf(
  input: DispatchTurnInput,
  prompt: string,
): DispatchRescueStage {
  return {
    reply: input.reply,
    usage: { ...input.usage },
    band: input.band,
    calls: input.calls,
    promptSha256: sha256Hex(prompt),
    label: parsePremiseRescueLabel(input.reply),
  };
}

function locomoItem(
  task: LocomoTask,
  raw: RawDispatchItem,
  pack: MemoryLanePack | undefined,
  evidence: MemoryLaneEvidence,
  model: string,
  style: AnswerStyle,
  readPolicy: ReadPolicy | undefined,
  stop: DispatchStop,
  index: number,
  rawCount: number,
): DispatchItemRecord {
  if (raw.judge !== undefined) {
    throw new RangeError(`dispatch item ${task.id}: locomo10 takes no judge turn`);
  }
  const promptSha256 = sha256Hex(renderLocomoPrompt(task, pack ?? EMPTY_PACK, evidence, style));
  const candidate = parseMemoryLaneCandidate(raw.answer.reply, style);
  const parsed = candidate !== undefined;
  let rescueRecord: DispatchRescueRecord | undefined;
  let outcome: DispatchRescueOutcome = 'outside';
  if (readPolicy === 'premise-rescue') {
    const turns = locomoPackTurns(pack === undefined ? '' : pack.rendered);
    const speakers = [...new Set(task.history.map((message) => message.speaker))];
    const flagged = premiseAttributionFlag(turns, task.question, speakers);
    if (!flagged) {
      if (raw.check !== undefined || raw.rescueTurn !== undefined) {
        throw new RangeError(`dispatch item ${task.id}: a rescue stage was recorded for an unflagged row`);
      }
    } else if (raw.check === undefined) {
      if (!(index === rawCount - 1 && stop !== 'completed')) {
        throw new RangeError(`dispatch item ${task.id}: premise check turn missing`);
      }
      rescueRecord = { outcome: 'incomplete' };
    } else {
      const checkPrompt = buildPremiseCheckPrompt(
        task.question,
        selectPremiseCheckEvidence(turns, task.question, speakers),
      );
      const check = rescueStageOf(raw.check, checkPrompt);
      if (check.label !== 'unsupported') {
        if (raw.rescueTurn !== undefined) {
          throw new RangeError(
            `dispatch item ${task.id}: a rescue turn was recorded for a check that did not abstain`,
          );
        }
        rescueRecord = { check, outcome: premiseRescueOutcome(true, check.label) };
      } else if (raw.rescueTurn === undefined) {
        if (!(index === rawCount - 1 && stop !== 'completed')) {
          throw new RangeError(`dispatch item ${task.id}: rescue turn missing`);
        }
        rescueRecord = { check, outcome: 'incomplete' };
      } else {
        const rescuePrompt = buildPremiseRescuePrompt(
          task.question,
          selectPremiseRescueEvidence(turns, task.question, speakers),
          speakers,
        );
        const rescue = rescueStageOf(raw.rescueTurn, rescuePrompt);
        rescueRecord = { check, rescue, outcome: premiseRescueOutcome(true, check.label, rescue.label) };
      }
    }
    if (rescueRecord !== undefined) outcome = rescueRecord.outcome;
  } else if (raw.check !== undefined || raw.rescueTurn !== undefined) {
    throw new RangeError(`dispatch item ${task.id}: a rescue stage was recorded for a run without a read policy`);
  }
  const abstained = outcome === 'abstained';
  const metric = abstained
    ? task.category === 5
      ? 1
      : 0
    : candidate === undefined
      ? 0
      : locomoItemMetric(task, candidate.text);
  const deterministicCorrect = abstained
    ? task.category === 5
    : candidate !== undefined && scoreLocomoCandidate(task, candidate);
  const pricedTurns: { readonly usage: TokenUsage; readonly band: RateBand }[] = [
    { usage: raw.answer.usage, band: raw.answer.band },
  ];
  if (rescueRecord?.check !== undefined) {
    pricedTurns.push({ usage: rescueRecord.check.usage, band: rescueRecord.check.band });
  }
  if (rescueRecord?.rescue !== undefined) {
    pricedTurns.push({ usage: rescueRecord.rescue.usage, band: rescueRecord.rescue.band });
  }
  const cost = turnCost(pricedTurns, model);
  return {
    id: task.id,
    promptSha256,
    ...packRecord(pack),
    answer: {
      reply: raw.answer.reply,
      usage: { ...raw.answer.usage },
      band: raw.answer.band,
      calls: raw.answer.calls,
    },
    ...(rescueRecord === undefined ? {} : { rescue: rescueRecord }),
    parsed,
    deterministicCorrect,
    judgeVerdict: null,
    judgeCorrect: null,
    metric,
    correct: deterministicCorrect,
    usd: cost.usd,
    cny: cost.cny,
  };
}

function readPolicyTotalsOf(items: readonly DispatchItemRecord[]): DispatchReadPolicyTotals {
  const totals: {
    flagged: number;
    checkSupported: number;
    checkUnsupported: number;
    checkUnparsed: number;
    rescueSupported: number;
    rescueUnsupported: number;
    rescueUnparsed: number;
    released: number;
    abstained: number;
    incomplete: number;
  } = {
    flagged: 0,
    checkSupported: 0,
    checkUnsupported: 0,
    checkUnparsed: 0,
    rescueSupported: 0,
    rescueUnsupported: 0,
    rescueUnparsed: 0,
    released: 0,
    abstained: 0,
    incomplete: 0,
  };
  for (const item of items) {
    const rescue = item.rescue;
    if (rescue === undefined) continue;
    totals.flagged += 1;
    if (rescue.check !== undefined) {
      if (rescue.check.label === 'supported') totals.checkSupported += 1;
      else if (rescue.check.label === 'unsupported') totals.checkUnsupported += 1;
      else totals.checkUnparsed += 1;
    }
    if (rescue.rescue !== undefined) {
      if (rescue.rescue.label === 'supported') totals.rescueSupported += 1;
      else if (rescue.rescue.label === 'unsupported') totals.rescueUnsupported += 1;
      else totals.rescueUnparsed += 1;
    }
    if (rescue.outcome === 'released') totals.released += 1;
    else if (rescue.outcome === 'abstained') totals.abstained += 1;
    else if (rescue.outcome === 'incomplete') totals.incomplete += 1;
  }
  return totals;
}

/**
 * Turn raw replies into the record — the one place every derived field is computed.
 *
 * Both the live dispatch and the replay call this function, so the record CI verifies and the record
 * a paid run wrote are produced by the same arithmetic rather than by two readers that happen to
 * agree until one is edited.
 */
export function buildMemoryLaneDispatchRecord(
  spec: DispatchSpec,
  fixtureText: string,
  raw: readonly RawDispatchItem[],
  stop: DispatchStop,
): MemoryLaneDispatchRecord {
  const lane = memoryLaneNameOf(spec.lane);
  const model = pricedDispatchModel(spec.model);
  const ceiling = checkedCeiling(spec.ceiling);
  const readPolicy = checkedReadPolicy(spec.readPolicy);
  if (readPolicy !== undefined) {
    if (lane !== LOCOMO_LANE) throw new RangeError('readPolicy is only defined for locomo10');
    if (spec.judge) throw new RangeError('readPolicy is not defined with judge');
  }
  if (spec.judge && lane !== LONG_MEM_EVAL_LANE) {
    throw new RangeError('judge is only defined for longmemeval-s');
  }
  const evidence = checkedEvidence(spec.evidence);
  const embedding = checkedEmbedding(spec.embedding);
  const style = answerStyleOf(spec.arm);
  if (evidence === 'memory-only' && spec.arm === DISPATCH_ARM_EMPTY) {
    throw new RangeError('the no-memory arm cannot withhold the transcript');
  }
  const fixtureSha256 = sha256Hex(fixtureText);
  if (fixtureSha256 !== spec.fixtureSha256) {
    throw new RangeError(`fixture sha256 mismatch: record names ${spec.fixtureSha256}, fixture is ${fixtureSha256}`);
  }
  const tasks = laneTasks(lane, fixtureText);
  const fullSplit = tasks.length === FULL_FIXTURE_TASKS[lane];
  const offset = checkedOffset(tasks.length, spec.offset);
  const stride = checkedStride(spec.stride);
  const planned = plannedCount(tasks.length, spec.limit, offset, stride);
  if (raw.length > planned) {
    throw new RangeError(`dispatch carries ${String(raw.length)} items for a plan of ${String(planned)}`);
  }
  const items: DispatchItemRecord[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index]!;
    const task = tasks[offset + index * stride]!;
    if (entry.taskId !== task.id) {
      throw new RangeError(`dispatch item ${String(index)} is ${entry.taskId}, but the fixture order is ${task.id}`);
    }
    items.push(
      lane === LONG_MEM_EVAL_LANE
        ? lmeItem(
            task as LongMemEvalTask,
            entry,
            packForArm(entry, spec.arm),
            evidence,
            spec.judge,
            model,
            stop,
            index,
            raw.length,
            style,
          )
        : locomoItem(
            task as LocomoTask,
            entry,
            packForArm(entry, spec.arm),
            evidence,
            model,
            style,
            readPolicy,
            stop,
            index,
            raw.length,
          ),
    );
  }

  const turns: { readonly usage: TokenUsage; readonly band: RateBand }[] = [];
  let calls = 0;
  let metricSum = 0;
  for (const item of items) {
    turns.push({ usage: item.answer.usage, band: item.answer.band });
    calls += item.answer.calls;
    if (item.metric !== null) metricSum += item.metric;
    if (item.judge !== undefined) {
      turns.push({ usage: item.judge.usage, band: item.judge.band });
      calls += item.judge.calls;
    }
    if (item.rescue?.check !== undefined) {
      turns.push({ usage: item.rescue.check.usage, band: item.rescue.check.band });
      calls += item.rescue.check.calls;
    }
    if (item.rescue?.rescue !== undefined) {
      turns.push({ usage: item.rescue.rescue.usage, band: item.rescue.rescue.band });
      calls += item.rescue.rescue.calls;
    }
  }
  const banded = bandedOfTurns(turns);
  const totalUsage = {
    promptTokens: banded.peak.promptTokens + banded.off_peak.promptTokens,
    cachedTokens: banded.peak.cachedTokens + banded.off_peak.cachedTokens,
    completionTokens: banded.peak.completionTokens + banded.off_peak.completionTokens,
  };
  const totalUsd = billOf(banded, model).usd;
  const totalCny = round4(totalUsd * CNY_PER_USD);
  const dispatched = items.length;
  const answered = items.filter((item) => item.parsed).length;
  const correctCount = items.filter((item) => item.correct).length;
  const deterministicCount = items.filter((item) => item.deterministicCorrect).length;
  const judgeCount = spec.judge ? items.filter((item) => item.judgeCorrect === true).length : null;
  const metricMean = lane === LOCOMO_LANE && dispatched > 0 ? round4(metricSum / dispatched) : null;
  const accuracy = dispatched === 0 ? 0 : round4(correctCount / dispatched);
  const embeddingCny = embedding === undefined ? 0 : embedding.cny;
  // Without a registered embedding ceiling, embedding spend shares the run's single money
  // ceiling. With one, the two pre-registered caps are checked separately so a semantic run
  // can register an embedding allowance larger than its LLM allowance without a false verdict.
  const embeddingRespected =
    embedding === undefined
      ? true
      : ceiling.embeddingCny === undefined
        ? totalCny + embeddingCny <= ceiling.cny + 1e-9
        : embeddingCny <= ceiling.embeddingCny + 1e-9;
  const verdicts: DispatchVerdicts = {
    ceilingRespected:
      totalCny <= ceiling.cny + 1e-9 && embeddingRespected && calls <= ceiling.calls,
    planComplete: dispatched === planned,
    judgeComplete: !spec.judge || items.every((item) => !item.parsed || item.judge !== undefined),
    promptsHashed: items.every((item) => item.promptSha256.length === 64),
    ...(readPolicy === undefined
      ? {}
      : {
          readPolicyComplete:
            stop === 'completed' && items.every((item) => item.rescue?.outcome !== 'incomplete'),
        }),
  };
  return {
    schema: MEMORY_LANE_DISPATCH_SCHEMA,
    metric: MEMORY_LANE_DISPATCH_METRIC,
    lane,
    arm: spec.arm,
    ...(evidence === 'memory-only' ? { evidence } : {}),
    model,
    judge: spec.judge,
    ...(readPolicy === undefined ? {} : { readPolicy }),
    ceiling: {
      calls: ceiling.calls,
      cny: ceiling.cny,
      cnyPerUsd: CNY_PER_USD,
      ...(ceiling.embeddingCny === undefined ? {} : { embeddingCny: ceiling.embeddingCny }),
    },
    generation: {
      answerMaxTokens: MEMORY_LANE_ANSWER_MAX_TOKENS,
      judgeMaxTokens: MEMORY_LANE_JUDGE_MAX_TOKENS,
    },
    ...(embedding === undefined ? {} : { embedding }),
    fixture: { sha256: fixtureSha256, tasks: tasks.length },
    ...(offset === 0 ? {} : { offset }),
    ...(stride === 1 ? {} : { stride }),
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
      accuracy,
      deterministicCorrect: deterministicCount,
      judgeCorrect: judgeCount,
      metricMean,
      calls,
      promptTokens: totalUsage.promptTokens,
      cachedTokens: totalUsage.cachedTokens,
      completionTokens: totalUsage.completionTokens,
      usd: totalUsd,
      cny: totalCny,
      ...(readPolicy === undefined ? {} : { readPolicy: readPolicyTotalsOf(items) }),
    },
    verdicts,
    limitations: dispatchLimitations(spec.arm, fullSplit, readPolicy),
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

export function turnOf(
  before: BandedUsage,
  after: BandedUsage,
  reply: ChatReply,
  fallbackBand: RateBand,
): DispatchTurnInput {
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

export function spentCny(client: LlmClient, model: string): number {
  return billOf(client.usage, model).usd * CNY_PER_USD;
}

export async function budgetedChat(
  client: LlmClient,
  prompt: string,
  maxTokens: number,
  thinking?: 'off' | 'on',
): Promise<ChatReply | undefined> {
  try {
    return await client.chat(prompt, maxTokens, 0, thinking);
  } catch (error) {
    if (error instanceof MicrogliaError && error.code === 'MG_E_BUDGET_EXCEEDED') return undefined;
    throw error;
  }
}

export type MemoryLaneDispatchOptions = {
  readonly lane: MemoryLaneName;
  readonly fixtureText: string;
  readonly client: LlmClient;
  /** Must be the same clock the client bills bands with; used only when a reply reports no usage. */
  readonly now: () => Date;
  readonly model: string;
  readonly judge: boolean;
  readonly ceiling?: DispatchCeiling;
  readonly limit?: number;
  /** Tasks skipped from the fixture head before the plan; absent is zero. */
  readonly offset?: number;
  /** Step between selected tasks; absent is one. */
  readonly stride?: number;
  /** The memory arm; absent is the empty-pack baseline arm P0b ran. */
  readonly arm?: MemoryLaneArm;
  /** Read after the loop so embedding usage from the pack builder lands in the same record. */
  readonly embedding?: () => DispatchEmbeddingInput | undefined;
  /** Tasks in flight at once; absent or 1 keeps the sequential dispatch every earlier record used. */
  readonly concurrency?: number;
  /** Optional staged read policy; defined for LoCoMo at concurrency one. */
  readonly readPolicy?: ReadPolicy;
};

/** A positive integer pool width; refuses anything else rather than silently serializing it. */
export function checkedMemoryConcurrency(value: number | undefined): number {
  const concurrency = value ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  return concurrency;
}

/**
 * Upper allowance, in characters, for the candidate reply a judge prompt embeds.
 *
 * The judge prompt is built from the task plus the model's parsed answer, whose length is bounded by
 * the answer token allowance rather than known before the call. Reserving this much keeps a
 * concurrent wave's pre-call ceiling check an upper bound; a reply longer than this allowance is
 * refused rather than allowed to spend past a reservation the ceiling counted.
 */
export const JUDGE_REPLY_BOUND_CHARS = 65_536;

function turnFromReply(reply: ChatReply, band: RateBand): DispatchTurnInput {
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

type JudgeReservation = {
  readonly maxChars: number;
  readonly cny: number;
};

function judgeReservation(task: LongMemEvalTask, model: string): JudgeReservation {
  const baseChars = longMemEvalJudgePrompt(task, { text: '' }).length;
  const maxChars = baseChars + JUDGE_REPLY_BOUND_CHARS;
  return { maxChars, cny: worstCaseCallCny(maxChars, MEMORY_LANE_JUDGE_MAX_TOKENS, model) };
}

/**
 * Run one lane against a real client, under the ceiling, and return the record.
 *
 * A call is only started when both ceilings still cover it. A refusal to start ends the run with
 * `stop` naming the ceiling, and every item completed before the stop is kept. When the judge call
 * of the last item is refused, that item is kept as answer-only and the record says so.
 */
export async function dispatchMemoryLane(options: MemoryLaneDispatchOptions): Promise<MemoryLaneDispatchRecord> {
  const lane = memoryLaneNameOf(options.lane);
  const model = pricedDispatchModel(options.model);
  const readPolicy = checkedReadPolicy(options.readPolicy);
  if (readPolicy !== undefined) {
    if (lane !== LOCOMO_LANE) throw new RangeError('readPolicy is only defined for locomo10');
    if (options.judge) throw new RangeError('readPolicy is not defined with judge');
  }
  if (options.judge && lane !== LONG_MEM_EVAL_LANE) {
    throw new RangeError('judge is only defined for longmemeval-s');
  }
  const ceiling = checkedCeiling(
    options.ceiling ?? { calls: MEMORY_LANE_CALL_CEILING, cny: MEMORY_LANE_COST_CEILING_CNY },
  );
  const fixtureSha256 = sha256Hex(options.fixtureText);
  const tasks = laneTasks(lane, options.fixtureText);
  const offset = checkedOffset(tasks.length, options.offset);
  const stride = checkedStride(options.stride);
  const planned = plannedCount(tasks.length, options.limit, offset, stride);
  const selected = Array.from({ length: planned }, (_, index) => tasks[offset + index * stride]!);
  const arm = options.arm ?? EMPTY_ARM;
  const evidence = arm.evidence ?? 'transcript';
  const style = answerStyleOf(arm.name);
  const concurrency = checkedMemoryConcurrency(options.concurrency);
  if (readPolicy !== undefined && concurrency !== 1) {
    throw new RangeError('readPolicy requires concurrency 1');
  }
  const raw: RawDispatchItem[] = [];
  let stop: DispatchStop = 'completed';
  if (concurrency === 1) {
  for (const task of selected) {
    const pack = await arm.packFor(task);
    const prompt = lanePrompt(lane, task, pack, evidence, style);
    const entry = (
      answer: DispatchTurnInput,
      judge?: DispatchTurnInput,
      check?: DispatchTurnInput,
      rescueTurn?: DispatchTurnInput,
    ): RawDispatchItem => ({
      taskId: task.id,
      answer,
      ...(arm.name === DISPATCH_ARM_EMPTY ? {} : { pack }),
      ...(judge === undefined ? {} : { judge }),
      ...(check === undefined ? {} : { check }),
      ...(rescueTurn === undefined ? {} : { rescueTurn }),
    });
    if (options.client.stats.calls + 1 > ceiling.calls) {
      stop = 'call-ceiling';
      break;
    }
    if (
      spentCny(options.client, model) +
        worstCaseCallCny(prompt.length, MEMORY_LANE_ANSWER_MAX_TOKENS, model) >
      ceiling.cny
    ) {
      stop = 'cost-ceiling';
      break;
    }
    const before = options.client.usage;
    const reply = await budgetedChat(options.client, prompt, MEMORY_LANE_ANSWER_MAX_TOKENS);
    if (reply === undefined) {
      stop = 'call-ceiling';
      break;
    }
    const answer = turnOf(before, options.client.usage, reply, bandOf(options.now()));
    const candidate = parseMemoryLaneCandidate(reply.text, style);
    let checkTurn: DispatchTurnInput | undefined;
    let rescueTurn: DispatchTurnInput | undefined;
    if (readPolicy === 'premise-rescue') {
      const locomoTask = task as LocomoTask;
      const turns = locomoPackTurns(pack.rendered);
      const speakers = [...new Set(locomoTask.history.map((message) => message.speaker))];
      if (premiseAttributionFlag(turns, locomoTask.question, speakers)) {
        const checkPrompt = buildPremiseCheckPrompt(
          locomoTask.question,
          selectPremiseCheckEvidence(turns, locomoTask.question, speakers),
        );
        if (options.client.stats.calls + 1 > ceiling.calls) {
          raw.push(entry(answer));
          stop = 'call-ceiling';
          break;
        }
        if (
          spentCny(options.client, model) +
            worstCaseCallCny(checkPrompt.length, MEMORY_LANE_READ_MAX_TOKENS, model) >
          ceiling.cny
        ) {
          raw.push(entry(answer));
          stop = 'cost-ceiling';
          break;
        }
        const checkBefore = options.client.usage;
        const checkReply = await budgetedChat(options.client, checkPrompt, MEMORY_LANE_READ_MAX_TOKENS, 'off');
        if (checkReply === undefined) {
          raw.push(entry(answer));
          stop = 'call-ceiling';
          break;
        }
        checkTurn = turnOf(checkBefore, options.client.usage, checkReply, bandOf(options.now()));
        if (parsePremiseRescueLabel(checkReply.text) === 'unsupported') {
          const rescuePrompt = buildPremiseRescuePrompt(
            locomoTask.question,
            selectPremiseRescueEvidence(turns, locomoTask.question, speakers),
            speakers,
          );
          if (options.client.stats.calls + 1 > ceiling.calls) {
            raw.push(entry(answer, undefined, checkTurn));
            stop = 'call-ceiling';
            break;
          }
          if (
            spentCny(options.client, model) +
              worstCaseCallCny(rescuePrompt.length, MEMORY_LANE_READ_MAX_TOKENS, model) >
            ceiling.cny
          ) {
            raw.push(entry(answer, undefined, checkTurn));
            stop = 'cost-ceiling';
            break;
          }
          const rescueBefore = options.client.usage;
          const rescueReply = await budgetedChat(options.client, rescuePrompt, MEMORY_LANE_READ_MAX_TOKENS, 'off');
          if (rescueReply === undefined) {
            raw.push(entry(answer, undefined, checkTurn));
            stop = 'call-ceiling';
            break;
          }
          rescueTurn = turnOf(rescueBefore, options.client.usage, rescueReply, bandOf(options.now()));
        }
      }
    }
    let judge: DispatchTurnInput | undefined;
    if (options.judge && candidate !== undefined) {
      const judgePrompt = longMemEvalJudgePrompt(task as LongMemEvalTask, candidate);
      if (options.client.stats.calls + 1 > ceiling.calls) {
        raw.push(entry(answer));
        stop = 'call-ceiling';
        break;
      }
      if (
        spentCny(options.client, model) +
          worstCaseCallCny(judgePrompt.length, MEMORY_LANE_JUDGE_MAX_TOKENS, model) >
        ceiling.cny
      ) {
        raw.push(entry(answer));
        stop = 'cost-ceiling';
        break;
      }
      const judgeBefore = options.client.usage;
      const judgeReply = await budgetedChat(
        options.client,
        judgePrompt,
        MEMORY_LANE_JUDGE_MAX_TOKENS,
        MEMORY_LANE_JUDGE_THINKING,
      );
      if (judgeReply === undefined) {
        raw.push(entry(answer));
        stop = 'call-ceiling';
        break;
      }
      judge = turnOf(judgeBefore, options.client.usage, judgeReply, bandOf(options.now()));
    }
    raw.push(entry(answer, judge, checkTurn, rescueTurn));
  }
  } else {
    let reservedCny = 0;
    let reservedCalls = 0;
    for (let start = 0; start < planned && stop === 'completed'; start += concurrency) {
      const wave = selected.slice(start, Math.min(start + concurrency, planned));
      const packs = await Promise.all(wave.map((task) => arm.packFor(task)));
      type Accepted = {
        readonly task: MemoryLaneTask;
        readonly pack: MemoryLanePack;
        readonly prompt: string;
        readonly judgeRes?: JudgeReservation;
      };
      const accepted: Accepted[] = [];
      let waveStop: DispatchStop | undefined;
      for (let index = 0; index < wave.length; index += 1) {
        const task = wave[index]!;
        const pack = packs[index]!;
        const prompt = lanePrompt(lane, task, pack, evidence, style);
        const neededCalls = options.judge ? 2 : 1;
        if (options.client.stats.calls + reservedCalls + neededCalls > ceiling.calls) {
          waveStop = 'call-ceiling';
          break;
        }
        const judgeRes =
          options.judge && task.benchmark === LONG_MEM_EVAL_LANE
            ? judgeReservation(task as LongMemEvalTask, model)
            : undefined;
        const worst =
          worstCaseCallCny(prompt.length, MEMORY_LANE_ANSWER_MAX_TOKENS, model) +
          (judgeRes === undefined ? 0 : judgeRes.cny);
        if (spentCny(options.client, model) + reservedCny + worst > ceiling.cny) {
          waveStop = 'cost-ceiling';
          break;
        }
        reservedCny += worst;
        reservedCalls += neededCalls;
        accepted.push({ task, pack, prompt, ...(judgeRes === undefined ? {} : { judgeRes }) });
      }
      if (accepted.length === 0) {
        // The reservation loop leaves the accepted list empty only after it sets a stop reason.
        stop = waveStop!;
        break;
      }
      const answers = await Promise.all(
        accepted.map(async (entry) => {
          const reply = await budgetedChat(options.client, entry.prompt, MEMORY_LANE_ANSWER_MAX_TOKENS);
          return reply === undefined ? undefined : { reply, band: bandOf(options.now()) };
        }),
      );
      const answered: {
        readonly answer: DispatchTurnInput;
        readonly candidate: ReturnType<typeof parseMemoryLaneCandidate>;
      }[] = [];
      for (let index = 0; index < accepted.length; index += 1) {
        const landed = answers[index];
        if (landed === undefined) {
          stop = 'call-ceiling';
          break;
        }
        answered.push({
          answer: turnFromReply(landed.reply, landed.band),
          candidate: parseMemoryLaneCandidate(landed.reply.text, style),
        });
      }
      const judgePlans: { readonly index: number; readonly prompt: string }[] = [];
      if (options.judge) {
        for (let index = 0; index < answered.length; index += 1) {
          const candidate = answered[index]!.candidate;
          if (candidate === undefined) continue;
          const entry = accepted[index]!;
          const judgePrompt = longMemEvalJudgePrompt(entry.task as LongMemEvalTask, candidate);
          if (judgePrompt.length > entry.judgeRes!.maxChars) {
            throw new RangeError(
              `dispatch item ${entry.task.id}: judge prompt exceeds the reserved bound`,
            );
          }
          judgePlans.push({ index, prompt: judgePrompt });
        }
      }
      const judgeReplies = await Promise.all(
        judgePlans.map(async (plan) => {
          const reply = await budgetedChat(
            options.client,
            plan.prompt,
            MEMORY_LANE_JUDGE_MAX_TOKENS,
            MEMORY_LANE_JUDGE_THINKING,
          );
          return reply === undefined ? undefined : { reply, band: bandOf(options.now()) };
        }),
      );
      const judged = new Map<number, DispatchTurnInput>();
      let judgeFailedAt: number | undefined;
      for (let index = 0; index < judgePlans.length; index += 1) {
        const landed = judgeReplies[index];
        const plan = judgePlans[index]!;
        if (landed === undefined) {
          judgeFailedAt = plan.index;
          stop = 'call-ceiling';
          break;
        }
        judged.set(plan.index, turnFromReply(landed.reply, landed.band));
      }
      for (let index = 0; index < answered.length; index += 1) {
        const entry = accepted[index]!;
        const judgeTurn = judged.get(index);
        raw.push({
          taskId: entry.task.id,
          answer: answered[index]!.answer,
          ...(arm.name === DISPATCH_ARM_EMPTY ? {} : { pack: entry.pack }),
          ...(judgeTurn === undefined ? {} : { judge: judgeTurn }),
        });
        if (judgeFailedAt === index) break;
      }
      reservedCny = 0;
      reservedCalls = 0;
      if (stop !== 'completed') break;
      if (waveStop !== undefined) {
        stop = waveStop;
        break;
      }
    }
  }
  return buildMemoryLaneDispatchRecord(
    {
      lane,
      arm: arm.name,
      model,
      judge: options.judge,
      ceiling,
      fixtureSha256,
      ...(evidence === 'transcript' ? {} : { evidence }),
      ...(options.limit === undefined ? {} : { limit: options.limit }),
      ...(offset === 0 ? {} : { offset }),
      ...(stride === 1 ? {} : { stride }),
      ...(readPolicy === undefined ? {} : { readPolicy }),
      ...embeddingUsageOf(options.embedding),
    },
    options.fixtureText,
    raw,
    stop,
  );
}

function embeddingUsageOf(
  read: (() => DispatchEmbeddingInput | undefined) | undefined,
): { readonly embedding?: DispatchEmbeddingInput } {
  const usage = read?.();
  return usage === undefined ? {} : { embedding: usage };
}

/**
 * Recompute a record from its stored replies, token usage, bands and the fixture bytes.
 *
 * No key, no client and no network: the record's every derived field is rebuilt by the same
 * function the live dispatch calls, so a drift between the published record and the arithmetic
 * that produced it surfaces as a byte difference rather than as a plausible number.
 */
export function replayMemoryLaneDispatch(
  record: MemoryLaneDispatchRecord,
  fixtureText: string,
): MemoryLaneDispatchRecord {
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
    throw new RangeError(`dispatch record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== MEMORY_LANE_DISPATCH_METRIC) {
    throw new RangeError(`dispatch record metric mismatch: ${String(record.metric)}`);
  }
  const raw: RawDispatchItem[] = record.items.map((item) => ({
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
    ...(item.rescue?.check === undefined
      ? {}
      : {
          check: {
            reply: item.rescue.check.reply,
            usage: {
              promptTokens: item.rescue.check.usage.promptTokens,
              cachedTokens: item.rescue.check.usage.cachedTokens,
              completionTokens: item.rescue.check.usage.completionTokens,
            },
            band: item.rescue.check.band,
            calls: item.rescue.check.calls,
          },
        }),
    ...(item.rescue?.rescue === undefined
      ? {}
      : {
          rescueTurn: {
            reply: item.rescue.rescue.reply,
            usage: {
              promptTokens: item.rescue.rescue.usage.promptTokens,
              cachedTokens: item.rescue.rescue.usage.cachedTokens,
              completionTokens: item.rescue.rescue.usage.completionTokens,
            },
            band: item.rescue.rescue.band,
            calls: item.rescue.rescue.calls,
          },
        }),
    ...(item.pack === undefined
      ? {}
      : { pack: { rendered: item.pack.rendered, ids: [...item.pack.ids] } }),
    ...(item.judge === undefined
      ? {}
      : {
          judge: {
            reply: item.judge.reply,
            usage: {
              promptTokens: item.judge.usage.promptTokens,
              cachedTokens: item.judge.usage.cachedTokens,
              completionTokens: item.judge.usage.completionTokens,
            },
            band: item.judge.band,
            calls: item.judge.calls,
          },
        }),
  }));
  return buildMemoryLaneDispatchRecord(
    {
      lane: record.lane,
      arm: record.arm,
      model: record.model,
      ...(record.evidence === undefined ? {} : { evidence: record.evidence }),
      ...(record.readPolicy === undefined ? {} : { readPolicy: record.readPolicy }),
      judge: record.judge,
      ceiling: {
        calls: record.ceiling.calls,
        cny: record.ceiling.cny,
        ...(record.ceiling.embeddingCny === undefined
          ? {}
          : { embeddingCny: record.ceiling.embeddingCny }),
      },
      fixtureSha256: record.fixture.sha256,
      ...(record.offset === undefined ? {} : { offset: record.offset }),
      ...(record.stride === undefined ? {} : { stride: record.stride }),
      ...(record.planned === record.fixture.tasks ? {} : { limit: record.planned }),
      ...(record.embedding === undefined
        ? {}
        : {
            embedding: {
              model: record.embedding.model,
              calls: record.embedding.calls,
              inputs: record.embedding.inputs,
              tokens: record.embedding.tokens,
            },
          }),
    },
    fixtureText,
    raw,
    record.stop,
  );
}

/** Deterministic lines a paid run prints and CI can compare against a committed record. */
export function memoryLaneDispatchLines(record: MemoryLaneDispatchRecord): string[] {
  return [
    `[memory-lane-dispatch] lane=${record.lane} arm=${record.arm} model=${record.model} judge=${formatBool(record.judge)}`,
    `[memory-lane-dispatch] ceiling calls=${String(record.ceiling.calls)} cny=${record.ceiling.cny.toFixed(4)} cnyPerUsd=${record.ceiling.cnyPerUsd.toFixed(1)}`,
    `[memory-lane-dispatch] generation answerMaxTokens=${String(record.generation.answerMaxTokens)} judgeMaxTokens=${String(record.generation.judgeMaxTokens)}`,
    ...(record.embedding === undefined
      ? []
      : [
          `[memory-lane-dispatch] embedding model=${record.embedding.model} calls=${String(record.embedding.calls)} inputs=${String(record.embedding.inputs)} tokens=${String(record.embedding.tokens)} usd=${record.embedding.usd.toFixed(4)} cny=${record.embedding.cny.toFixed(4)}`,
        ]),
    `[memory-lane-dispatch] fixture sha256=${record.fixture.sha256} tasks=${String(record.fixture.tasks)} planned=${String(record.planned)} dispatched=${String(record.dispatched)} skipped=${String(record.skipped)} stop=${record.stop}`,
    `[memory-lane-dispatch] items answered=${String(record.totals.answered)} parseFailures=${String(record.totals.parseFailures)} correct=${String(record.totals.correct)} accuracy=${record.totals.accuracy.toFixed(4)} deterministicCorrect=${String(record.totals.deterministicCorrect)} judgeCorrect=${record.totals.judgeCorrect === null ? 'null' : String(record.totals.judgeCorrect)} metricMean=${formatNullable(record.totals.metricMean, 4)}`,
    `[memory-lane-dispatch] spend calls=${String(record.totals.calls)} promptTokens=${String(record.totals.promptTokens)} cachedTokens=${String(record.totals.cachedTokens)} completionTokens=${String(record.totals.completionTokens)} usd=${record.totals.usd.toFixed(4)} cny=${record.totals.cny.toFixed(4)}`,
    ...(record.readPolicy === undefined || record.totals.readPolicy === undefined
      ? []
      : [
          `[memory-lane-dispatch] readPolicy name=${record.readPolicy} flagged=${String(record.totals.readPolicy.flagged)} checkSupported=${String(record.totals.readPolicy.checkSupported)} checkUnsupported=${String(record.totals.readPolicy.checkUnsupported)} checkUnparsed=${String(record.totals.readPolicy.checkUnparsed)} rescueSupported=${String(record.totals.readPolicy.rescueSupported)} rescueUnsupported=${String(record.totals.readPolicy.rescueUnsupported)} rescueUnparsed=${String(record.totals.readPolicy.rescueUnparsed)} released=${String(record.totals.readPolicy.released)} abstained=${String(record.totals.readPolicy.abstained)} incomplete=${String(record.totals.readPolicy.incomplete)}`,
        ]),
    `[memory-lane-dispatch] verdicts ceilingRespected=${formatBool(record.verdicts.ceilingRespected)} planComplete=${formatBool(record.verdicts.planComplete)} judgeComplete=${formatBool(record.verdicts.judgeComplete)} promptsHashed=${formatBool(record.verdicts.promptsHashed)}${record.verdicts.readPolicyComplete === undefined ? '' : ` readPolicyComplete=${formatBool(record.verdicts.readPolicyComplete)}`}`,
    ...(record.offset === undefined && record.stride === undefined
      ? []
      : [
          `[memory-lane-dispatch] selection ${[
            ...(record.offset === undefined ? [] : [`offset=${String(record.offset)}`]),
            ...(record.stride === undefined ? [] : [`stride=${String(record.stride)}`]),
          ].join(' ')}`,
        ]),
  ];
}

/**
 * Context pollution (R257) — the read-time assembly gate that keeps accumulated history from diluting the live task.
 *
 * ## The negative effect this closes
 *
 * MemoryBench (Tsinghua, ICML 2025, arXiv 2510.17281) puts a number on a failure the memory field had no name for:
 * state-of-the-art memory systems (A-Mem, Mem0, MemoryOS) do not consistently beat naive BM25/embedding RAG over the
 * same context-plus-feedback corpus, and on short-input/long-output tasks the memoryless backbone beats *every*
 * memory system. The paper locates the cause: the systems do not distinguish historical task/feedback logs from the
 * current task context, so the accumulated logs become noise rather than learning signal. microglia's R244-R256
 * criteria gate *which* memory is written, trusted and used, but none asks the assembly question this module asks:
 * **of the context about to be injected, how much is live and how much is accumulated history, in a task format
 * where history is known to hurt?**
 *
 * This module is that question as a pure function over readings the caller already holds. No model is called, no
 * benchmark number is imported — the paper supplies the mechanism (format sensitivity + log dilution), not a score.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * 1. `no-items` — an empty retrieval set is vacuous, not a free win.
 * 2. `siLo-log-dominant` — on a short-input/long-output task with a log share at or above the floor, the memoryless
 *    backbone wins (MemoryBench); inject nothing.
 * 3. `over-budget` — `totalTokens > budgetTokens` is a trim, however clean the context.
 * 4. `feedback-dominant` — feedback logs alone carry at least the floor of the context and outweigh task logs.
 * 5. `log-present` — any historical log below the floor still warrants a trim to live context only.
 * 6. `clean-context` — only current turns and lessons: inject everything.
 *
 * Inequality boundaries are chosen to be falsifiable: the log-share floor uses `>=` (at the floor, history already
 * dominates), the budget uses strict `>` (spending exactly the budget is allowed), and the 600-token format threshold
 * uses `>=` for "long" (600 tokens is long, 599 is short).
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, no network, no model, zero cost. Every guard refuses rather than defaults: a
 * malformed item must never silently become a clean context. All quantities are integers (token counts and
 * thousandth shares), so the product and the independent Python reader compare integers, never floats.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Pre-registered constants, exported so the independent reader can bind them. */
export const LOG_SHARE_FLOOR_MILLI = 500;
export const TOKEN_THRESHOLD = 600;

/** The closed vocabulary of item provenance. Only live turns and lessons survive a trim. */
export const ITEM_KINDS = ['current-context', 'task-log', 'feedback-log', 'lesson'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Input/output length formats at the 600-token threshold. */
export const FORMATS = ['LiSo', 'SiLo', 'LiLo', 'SiSo'] as const;
export type TaskFormat = (typeof FORMATS)[number];

/** Verdicts, in increasing strictness. */
export const POLLUTION_VERDICTS = ['admit', 'trim', 'memoryless'] as const;
export type PollutionVerdict = (typeof POLLUTION_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const POLLUTION_REASONS = [
  'clean-context',
  'log-present',
  'feedback-dominant',
  'over-budget',
  'siLo-log-dominant',
  'no-items',
] as const;
export type PollutionReason = (typeof POLLUTION_REASONS)[number];

/** Which signal a set-level reason came from. */
export const POLLUTION_SIGNALS = ['none', 'log-share', 'feedback-mix', 'budget', 'format', 'item-count'] as const;
export type PollutionSignal = (typeof POLLUTION_SIGNALS)[number];

/** Signals a caller may ablate to see which one actually decided the verdict. */
export const ABLATABLE_SIGNALS = ['item-count', 'format', 'budget', 'log-share', 'feedback-mix'] as const;
export type AblatableSignal = (typeof ABLATABLE_SIGNALS)[number];

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<PollutionReason, number>> = {
  'clean-context': 0,
  'log-present': 1,
  'feedback-dominant': 2,
  'over-budget': 3,
  'siLo-log-dominant': 4,
  'no-items': 5,
};

const VERDICT_OF: Readonly<Record<PollutionReason, PollutionVerdict>> = {
  'clean-context': 'admit',
  'log-present': 'trim',
  'feedback-dominant': 'trim',
  'over-budget': 'trim',
  'siLo-log-dominant': 'memoryless',
  'no-items': 'memoryless',
};

const SIGNAL_OF: Readonly<Record<PollutionReason, PollutionSignal>> = {
  'clean-context': 'none',
  'log-present': 'log-share',
  'feedback-dominant': 'feedback-mix',
  'over-budget': 'budget',
  'siLo-log-dominant': 'format',
  'no-items': 'item-count',
};

export type ContextItem = {
  readonly id: string;
  readonly kind: ItemKind;
  readonly tokens: number;
};

export type PollutionAblation = {
  readonly id: string;
  readonly removedSignal: AblatableSignal;
};

export type ContextPollutionInput = {
  readonly id: string;
  /** Tokens in the live task input; `< 600` is short, `>= 600` is long. */
  readonly inputTokens: number;
  /** Tokens in the expected output; `< 600` is short, `>= 600` is long. */
  readonly outputTokens: number;
  /** Integer token ceiling for the injection. */
  readonly budgetTokens: number;
  readonly items: readonly ContextItem[];
  readonly ablations?: readonly PollutionAblation[];
};

export type PollutionAblationReading = {
  readonly id: string;
  readonly removedSignal: AblatableSignal;
  readonly beforeVerdict: PollutionVerdict;
  readonly afterVerdict: PollutionVerdict;
  readonly changed: boolean;
};

export type ContextPollution = {
  readonly id: string;
  readonly verdict: PollutionVerdict;
  readonly reason: PollutionReason;
  readonly decidingSignal: PollutionSignal;
  readonly format: TaskFormat;
  readonly totalTokens: number;
  readonly logTokens: number;
  readonly feedbackTokens: number;
  readonly logShareMilli: number;
  readonly feedbackShareMilli: number;
  readonly overBudgetByTokens: number;
  readonly itemCount: number;
  readonly logShareFloorMilli: number;
  readonly tokenThreshold: number;
  readonly keptIds: readonly string[];
  readonly ablations: readonly PollutionAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;
const kindSet: ReadonlySet<string> = new Set<string>(ITEM_KINDS);
const signalSet: ReadonlySet<string> = new Set<string>(ABLATABLE_SIGNALS);

/** Validate without mutating. Shared by the main call and every ablation re-run. */
function checkInput(input: ContextPollutionInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: blank id', { field: 'id' });
  }
  if (!isCount(input.inputTokens)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: inputTokens out of range', { field: 'inputTokens' });
  }
  if (!isCount(input.outputTokens)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: outputTokens out of range', { field: 'outputTokens' });
  }
  if (!isCount(input.budgetTokens)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: budgetTokens out of range', { field: 'budgetTokens' });
  }
  if (!Array.isArray(input.items)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: items must be an array', { field: 'items' });
  }
  const seen = new Set<string>();
  for (const item of input.items) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: item must be an object', { field: 'items' });
    }
    if (!isNonBlank(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: blank item id', { field: 'items' });
    }
    if (typeof item.kind !== 'string' || !kindSet.has(item.kind)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: unknown item kind', { field: 'items' });
    }
    if (!isCount(item.tokens)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: item tokens out of range', { field: 'items' });
    }
    if (seen.has(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: duplicate item id', { field: 'items' });
    }
    seen.add(item.id);
  }
}

function checkAblations(ablations: readonly PollutionAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'context pollution: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (ablation === null || typeof ablation !== 'object' || Array.isArray(ablation)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: ablation must be an object', { field: 'ablations' });
    }
    if (!isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: blank ablation id', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'context pollution: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Integer readings derived from the same bytes, with no floating point. */
type Readings = {
  format: TaskFormat;
  totalTokens: number;
  logTokens: number;
  feedbackTokens: number;
  logShareMilli: number;
  feedbackShareMilli: number;
  overBudgetByTokens: number;
};

function readingsOf(input: ContextPollutionInput): Readings {
  const inputLong = input.inputTokens >= TOKEN_THRESHOLD;
  const outputLong = input.outputTokens >= TOKEN_THRESHOLD;
  const format: TaskFormat = inputLong
    ? (outputLong ? 'LiLo' : 'LiSo')
    : (outputLong ? 'SiLo' : 'SiSo');
  let totalTokens = 0;
  let logTokens = 0;
  let feedbackTokens = 0;
  for (const item of input.items) {
    totalTokens += item.tokens;
    if (item.kind === 'task-log' || item.kind === 'feedback-log') logTokens += item.tokens;
    if (item.kind === 'feedback-log') feedbackTokens += item.tokens;
  }
  const share = (part: number): number => (totalTokens === 0 ? 0 : Math.round((part * 1000) / totalTokens));
  return {
    format,
    totalTokens,
    logTokens,
    feedbackTokens,
    logShareMilli: share(logTokens),
    feedbackShareMilli: share(feedbackTokens),
    overBudgetByTokens: Math.max(0, totalTokens - input.budgetTokens),
  };
}

/**
 * Every firing rung, collected rather than short-circuited, so "strictest wins" is decided by the severity table and
 * not by the order of the checks. `neutral` names a signal to ignore (an ablation): the gate re-runs as if that rung
 * had not fired, so a changed verdict falsifies the claim that this rung was the whole decision.
 */
function firingReasons(input: ContextPollutionInput, r: Readings, neutral: AblatableSignal | undefined): PollutionReason[] {
  const fired: PollutionReason[] = [];
  if (neutral !== 'item-count' && input.items.length === 0) fired.push('no-items');
  if (neutral !== 'format' && r.format === 'SiLo' && r.logShareMilli >= LOG_SHARE_FLOOR_MILLI) {
    fired.push('siLo-log-dominant');
  }
  if (neutral !== 'budget' && r.totalTokens > input.budgetTokens) fired.push('over-budget');
  if (neutral !== 'feedback-mix' && r.logShareMilli >= LOG_SHARE_FLOOR_MILLI
      && r.feedbackShareMilli >= LOG_SHARE_FLOOR_MILLI && r.feedbackTokens > r.logTokens - r.feedbackTokens) {
    fired.push('feedback-dominant');
  }
  if (neutral !== 'log-share' && r.logShareMilli > 0) fired.push('log-present');
  return fired;
}

function decide(
  input: ContextPollutionInput,
  r: Readings,
  neutral: AblatableSignal | undefined,
): { reason: PollutionReason } {
  let reason: PollutionReason = 'clean-context';
  for (const fired of firingReasons(input, r, neutral)) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }
  return { reason };
}

/** Only live turns and lessons survive a trim; a memoryless verdict keeps nothing. */
function keptIdsOf(verdict: PollutionVerdict, input: ContextPollutionInput): readonly string[] {
  if (verdict === 'memoryless') return [];
  if (verdict === 'admit') return input.items.map((item) => item.id);
  return input.items.filter((item) => item.kind === 'current-context' || item.kind === 'lesson').map((item) => item.id);
}

/**
 * Decide what portion of the retrieved context may reach the model. Zero cost, no model, deterministic.
 *
 * The reason severity ladder exists so that a set-level verdict is a function of the strictest firing rung, and the
 * deciding signal is derived from that reason — never supplied by the caller. Ablations re-run the same ladder with
 * one rung neutralised and report whether the verdict changed; that is the marginal contribution of that gate.
 */
export function contextPollution(input: ContextPollutionInput): ContextPollution {
  checkInput(input);
  checkAblations(input.ablations);

  const readings = readingsOf(input);
  const before = decide(input, readings, undefined);
  const ablations: PollutionAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = decide(input, readings, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[before.reason];
    const afterVerdict = VERDICT_OF[after.reason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  const verdict = VERDICT_OF[before.reason];
  return {
    id: input.id,
    verdict,
    reason: before.reason,
    decidingSignal: SIGNAL_OF[before.reason],
    format: readings.format,
    totalTokens: readings.totalTokens,
    logTokens: readings.logTokens,
    feedbackTokens: readings.feedbackTokens,
    logShareMilli: readings.logShareMilli,
    feedbackShareMilli: readings.feedbackShareMilli,
    overBudgetByTokens: readings.overBudgetByTokens,
    itemCount: input.items.length,
    logShareFloorMilli: LOG_SHARE_FLOOR_MILLI,
    tokenThreshold: TOKEN_THRESHOLD,
    keptIds: keptIdsOf(verdict, input),
    ablations,
  };
}

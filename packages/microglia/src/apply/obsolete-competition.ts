/**
 * Obsolete-competition memory (R262) — the assembly-time gate that retires a stale competitor.
 *
 * ## The negative effect this closes
 *
 * "When Retrieval Is Not Enough: Obsolete Facts in Agent Memory" (Poikarayil et al., NeurIPS 2026 PALM
 * workshop; arXiv 2610.36308, 2026-10-26) separates retrieval from selection on the single-hop
 * FactConsolidation task of MemoryAgentBench. With a frozen prompt and a fixed four-statement evidence set,
 * replacing one unrelated statement with an obsolete competitor (the same fact's older version) drops
 * Qwen2.5-7B from 100% to 44.6% and Qwen3-14B from 100% to 87.8%, with all 50 harmful paired flips
 * selecting the stale value. On a 6K history, BM25 accuracy falls monotonically from 45% at a 64-token
 * evidence budget to 32% at 512 tokens, even though a gold-assisted audit finds the newest statement in
 * every retrieved set: the later statements are not newly retrieved competitors, they compound an already
 * hard selection. The authors stop short of a complete algorithm and recommend that memory systems
 * "retire, down-weight, or explicitly mark superseded facts as inactive while preserving provenance".
 *
 * R250 gates revocation (did the new value displace the old in the store); R261 gates withdrawal (is a
 * cached verdict's premise chain still valid). Neither asks the question this module asks at assembly time:
 * **given the statements about to be injected, is an obsolete competitor occupying the window, and should
 * it be retired before the reader sees it?** That is the structural blank this gate closes.
 *
 * The benchmark's chronology rule is that among statements on the same fact, the higher serial is the
 * current version and replaces the lower one. This module implements exactly that rule as a free,
 * deterministic assembly gate. It reads version metadata, never statement prose, and never imports a
 * published rate as a microglia score — those rates are registered as constants for reader binding only.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * Build the injection window by admitting statements in input order while the running token total stays
 * within budget (a statement whose tokens would exceed the remaining budget is skipped, not admitted).
 * For each admitted statement, classify by the strictest firing condition:
 * 1. `superseded-injected` — a strictly higher serial of the same factKey exists anywhere in the store
 *    (non-local) → retire (mark inactive before injection).
 * 2. `superseded-stored`   — an obsolete statement exists in the store but stayed out of the window →
 *    retain (it will not be injected), but report it.
 * 3. `clean`               — the window has statements and none is obsolete → retain.
 * 4. `no-window`           — the window is empty → retain (vacuous).
 *
 * Three falsifiable boundaries are deliberately pinned: competitor-vs-noise (only a same-factKey lower
 * serial is a competitor; a different factKey is harmless noise), strict version supersession (`>` only;
 * equality is safe), and the inert gold audit (`latestPresent` is recorded and echoed but never consulted —
 * retrieving the correct fact does not excuse the competitor). All firing rungs are collected before the
 * severity table picks the winner, so "strictest wins" does not depend on check order.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses
 * rather than defaults: malformed statements or budgets must never silently become a clean reading. All
 * quantities are integers, so the product and the independent Python reader compare integers.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const OBSOLETE_VERDICTS = ['retain', 'retire'] as const;
export type ObsoleteVerdict = (typeof OBSOLETE_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const OBSOLETE_REASONS = [
  'no-window', 'clean', 'superseded-stored', 'superseded-injected',
] as const;
export type ObsoleteReason = (typeof OBSOLETE_REASONS)[number];

/** Which signal a reason came from. The gold audit `latestPresent` is inert and is not a signal. */
export const OBSOLETE_SIGNALS = ['none', 'window', 'supersession'] as const;
export type ObsoleteSignal = (typeof OBSOLETE_SIGNALS)[number];

/** Signals a caller may ablate. */
export const OBSOLETE_ABLATABLE_SIGNALS = ['supersession', 'window', 'locality'] as const;
export type ObsoleteAblatableSignal = (typeof OBSOLETE_ABLATABLE_SIGNALS)[number];

/** Published Findings in thousandths (arXiv 2610.36308); registered for reader binding, not scored. */
export const OBSOLETE_RATES_MILLI: Readonly<Record<string, number>> = {
  qwen25Clean: 1000,
  qwen25Competing: 446,
  qwen3Clean: 1000,
  qwen3Competing: 878,
  bm25Budget64: 450,
  bm25Budget512: 320,
  conflict64: 257,
  conflict512: 122,
  noConflict64: 1000,
  noConflict512: 885,
  harmfulStale: 1000,
  supportAudit: 1000,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<ObsoleteReason, number>> = {
  'no-window': 0,
  'clean': 1,
  'superseded-stored': 2,
  'superseded-injected': 3,
};

const VERDICT_OF: Readonly<Record<ObsoleteReason, ObsoleteVerdict>> = {
  'no-window': 'retain',
  'clean': 'retain',
  'superseded-stored': 'retain',
  'superseded-injected': 'retire',
};

const SIGNAL_OF: Readonly<Record<ObsoleteReason, ObsoleteSignal>> = {
  'no-window': 'none',
  'clean': 'none',
  'superseded-stored': 'window',
  'superseded-injected': 'supersession',
};

/** A numbered memory statement on one fact. */
export type ObsoleteStatement = {
  readonly id: string;
  /** The fact/relation the statement is about; two statements compete only on the same factKey. */
  readonly factKey: string;
  /** Non-negative integer version; higher replaces lower on the same factKey. */
  readonly serial: number;
  /** Positive integer tokens the statement occupies in the injection window. */
  readonly tokens: number;
};

export type ObsoleteAblation = {
  readonly id: string;
  readonly removedSignal: ObsoleteAblatableSignal;
};

export type ObsoleteCompetitionInput = {
  readonly id: string;
  readonly statements: readonly ObsoleteStatement[];
  /** Non-negative integer injection budget in tokens. */
  readonly budgetTokens: number;
  /** Inert: the gold-assisted audit flag. Recorded and echoed, never consulted. */
  readonly latestPresent: boolean;
  readonly ablations?: readonly ObsoleteAblation[];
};

export type ObsoleteAblationReading = {
  readonly id: string;
  readonly removedSignal: ObsoleteAblatableSignal;
  readonly beforeVerdict: ObsoleteVerdict;
  readonly afterVerdict: ObsoleteVerdict;
  readonly changed: boolean;
};

export type ObsoleteCompetition = {
  readonly id: string;
  readonly verdict: ObsoleteVerdict;
  readonly reason: ObsoleteReason;
  readonly decidingSignal: ObsoleteSignal;
  readonly statementCount: number;
  readonly windowCount: number;
  /** Admitted statements on the current version of their fact. */
  readonly currentCount: number;
  /** Admitted statements that are obsolete competitors. */
  readonly supersededCount: number;
  /** Obsolete statements that exist in the store but stayed out of the window. */
  readonly storedSupersededCount: number;
  readonly injectedTokens: number;
  /** Tokens of retired (superseded, injected) statements. */
  readonly freedTokens: number;
  /** Thousandths of injected tokens freed by retiring competitors; zero for an empty window. */
  readonly freedMilli: number;
  /** Inert: echoed from the input, never consulted. */
  readonly latestPresent: boolean;
  readonly budgetTokens: number;
  readonly windowIds: readonly string[];
  readonly retainedIds: readonly string[];
  readonly retiredIds: readonly string[];
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly ObsoleteAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
const signalSet: ReadonlySet<string> = new Set<string>(OBSOLETE_ABLATABLE_SIGNALS);

function checkStatement(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: malformed statement', { field: 'statements' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: duplicate statement id', { field: 'statements' });
  }
  seen.add(value.id);
  if (!isNonBlank(value.factKey)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: blank factKey', { field: 'statements' });
  }
  if (!isInt(value.serial) || value.serial < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: negative or non-integer serial', { field: 'statements' });
  }
  if (!isInt(value.tokens) || value.tokens <= 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: non-positive or non-integer tokens', { field: 'statements' });
  }
}

function checkInput(input: ObsoleteCompetitionInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.statements)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: statements must be an array', { field: 'statements' });
  }
  const seen = new Set<string>();
  for (const item of input.statements) checkStatement(item, seen);
  if (!isInt(input.budgetTokens) || input.budgetTokens < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: negative or non-integer budget', { field: 'budgetTokens' });
  }
  if (typeof input.latestPresent !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: latestPresent must be a boolean', { field: 'latestPresent' });
  }
}

function checkAblations(ablations: readonly ObsoleteAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'obsolete competition: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Highest serial on record per factKey, across the whole store. */
function highestSerial(statements: readonly ObsoleteStatement[]): Map<string, number> {
  const high = new Map<string, number>();
  for (const item of statements) {
    const current = high.get(item.factKey);
    if (current === undefined || item.serial > current) high.set(item.factKey, item.serial);
  }
  return high;
}

type Reading = {
  readonly reason: ObsoleteReason;
  readonly window: readonly ObsoleteStatement[];
  readonly injectedTokens: number;
  readonly freedTokens: number;
  readonly supersededCount: number;
  readonly currentCount: number;
  readonly storedSupersededCount: number;
  readonly retainedIds: readonly string[];
  readonly retiredIds: readonly string[];
};

function readingOf(
  input: ObsoleteCompetitionInput,
  neutral: ObsoleteAblatableSignal | undefined,
): Reading {
  const withoutWindow = neutral === 'window';
  const window: ObsoleteStatement[] = [];
  let used = 0;
  for (const item of input.statements) {
    if (withoutWindow || used + item.tokens <= input.budgetTokens) {
      window.push(item);
      used += item.tokens;
    }
  }

  const storeHigh = highestSerial(input.statements);
  const windowIds = new Set<string>(window.map((item) => item.id));
  // Base is non-local: a superseder anywhere in the store retires an injected competitor. Ablating
  // locality restricts the search to the window — the pushed-out superseder then no longer counts.
  const windowHigh = neutral === 'locality' ? highestSerial(window) : storeHigh;

  const retainedIds: string[] = [];
  const retiredIds: string[] = [];
  let supersededCount = 0;
  let currentCount = 0;
  let freedTokens = 0;
  for (const item of window) {
    const high = windowHigh.get(item.factKey) as number;
    const isSuperseded = neutral !== 'supersession' && item.serial < high;
    if (isSuperseded) {
      supersededCount += 1;
      freedTokens += item.tokens;
      retiredIds.push(item.id);
    } else {
      currentCount += 1;
      retainedIds.push(item.id);
    }
  }

  let storedSupersededCount = 0;
  if (!withoutWindow && neutral !== 'locality') {
    for (const item of input.statements) {
      if (windowIds.has(item.id)) continue;
      const high = storeHigh.get(item.factKey) as number;
      if (item.serial < high) storedSupersededCount += 1;
    }
  }

  const rungs: ObsoleteReason[] = [];
  if (supersededCount > 0) rungs.push('superseded-injected');
  if (storedSupersededCount > 0) rungs.push('superseded-stored');
  if (window.length > 0) rungs.push('clean');
  rungs.push('no-window');
  let reason: ObsoleteReason = 'no-window';
  for (const fired of rungs) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }

  return {
    reason,
    window,
    injectedTokens: used,
    freedTokens,
    supersededCount,
    currentCount,
    storedSupersededCount,
    retainedIds,
    retiredIds,
  };
}

/**
 * Read the statements about to be injected and retire any obsolete competitor. Zero cost, no model,
 * deterministic. The severity ladder makes the verdict a function of the strictest firing rung; the
 * deciding signal is derived from that reason. Ablations re-run the same ladder with one signal neutralised
 * and report whether the verdict flipped — that is the marginal contribution of each gate.
 */
export function obsoleteCompetition(input: ObsoleteCompetitionInput): ObsoleteCompetition {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  const ablations: ObsoleteAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = readingOf(input, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[base.reason];
    const afterVerdict = VERDICT_OF[after.reason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  const freedMilli = base.injectedTokens === 0
    ? 0
    : Math.round((base.freedTokens * 1000) / base.injectedTokens);

  return {
    id: input.id,
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    decidingSignal: SIGNAL_OF[base.reason],
    statementCount: input.statements.length,
    windowCount: base.window.length,
    currentCount: base.currentCount,
    supersededCount: base.supersededCount,
    storedSupersededCount: base.storedSupersededCount,
    injectedTokens: base.injectedTokens,
    freedTokens: base.freedTokens,
    freedMilli,
    latestPresent: input.latestPresent,
    budgetTokens: input.budgetTokens,
    windowIds: base.window.map((item) => item.id),
    retainedIds: base.retainedIds,
    retiredIds: base.retiredIds,
    ratesMilli: OBSOLETE_RATES_MILLI,
    ablations,
  };
}

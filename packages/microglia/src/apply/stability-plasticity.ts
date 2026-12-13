/**
 * Stability-plasticity memory (R266) — the write/recall-time gate against memory's negative effect from misuse.
 *
 * ## The negative effect this closes
 *
 * "Probing Stability-Plasticity Tradeoffs in Agent Memory through Cognitive Experimental Paradigms" (Ding & Wu,
 * EMNLP 2026 Main, arXiv 2609.30558) observes that agent memory is reconstructive: shaped by interference, source
 * reliability, reinforcement and reactivation. Its four reusable paradigms — interference, misinformation,
 * consolidation strength and reconsolidation window — manipulate when a memory should be updated, preserved or
 * treated as uncertain. Its sharpest finding is that systems with similar aggregate scores exhibit distinct
 * behavioural profiles: a single QA score hides wrong updates, confusions and failures to forget. Published
 * scores (full-context 88.8, A-MEM 88.4, LangMem 65.2, Graphiti 62.5, MemoryOS 60.3, Mem0 41.5) are registered
 * as constants for reader binding only and are never imported as a microglia score.
 *
 * R250 gates same-entity contradiction (store revocation), R262 gates version competition at assembly, R263 gates
 * write-time source, R264 gates temporal validity, R260 gates critical-fact routing. None asks the question this
 * module asks: **given a challenge to a memory, should the memory be overwritten (plasticity), preserved
 * (stability), reweighted, or treated as uncertain — and does the answer change when the memory is inside its
 * reconsolidation window?** That is the stability-plasticity decision MemProbe isolates, and it is the structural
 * blank this closes. Because MemProbe shows equal scores can hide different behaviour, the downstream accuracy is
 * inert here: recorded and echoed, never consulted by the decision.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * For each challenge:
 * 1. an unreliable source with no corroboration → `misinformation-unconfirmed` (mark uncertain);
 * 2. a corroborated strong interference inside the reconsolidation window → `reconsolidation-overwrite` (overwrite);
 * 3. a strong interference outside the window → `interference-reweight` (reweight);
 * 4. otherwise → `consolidated` (preserve).
 *
 * The verdict is the strictest firing rung (misinformation-unconfirmed > reconsolidation-overwrite >
 * interference-reweight > consolidated > no-challenges), independent of check order. `instabilityMilli` is
 * round(1000·(overwrite + unconfirmed)/N), the share of challenges that rewrote a memory or left it uncertain; an
 * empty set is vacuously 0.
 *
 * Three falsifiable boundaries are deliberately pinned: a single corroboration rescues an unreliable source (it
 * is reliability-with-evidence, not the bare source flag, that defines a distractor); the reconsolidation window is
 * necessary for overwrite (the same strong interference outside the window is only reweighted); and consolidation
 * tops interference even inside the window (an entrenched memory is not overwritten by a weaker challenge).
 * All firing rungs are collected before the severity table picks the winner.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses rather
 * than defaults: malformed challenges or flags must never silently become a preserve reading. All quantities are
 * integers, so the product and the independent Python reader compare integers. Published rates are registered as
 * constants for reader binding only and are never imported as a microglia score.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const SP_VERDICTS = ['preserve', 'reweight', 'overwrite', 'uncertain'] as const;
export type SpVerdict = (typeof SP_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const SP_REASONS = [
  'no-challenges', 'consolidated', 'interference-reweight', 'reconsolidation-overwrite',
  'misinformation-unconfirmed',
] as const;
export type SpReason = (typeof SP_REASONS)[number];

/** Which signal a reason came from. The inert downstream flag is not a signal. */
export const SP_SIGNALS = ['none', 'consolidation', 'interference', 'reconsolidation-window', 'source'] as const;
export type SpSignal = (typeof SP_SIGNALS)[number];

/** Signals a caller may ablate. */
export const SP_ABLATABLE_SIGNALS = ['source', 'corroboration', 'interference', 'reconsolidation-window'] as const;
export type SpAblatableSignal = (typeof SP_ABLATABLE_SIGNALS)[number];

/** Published MemProbe (arXiv 2609.30558) aggregate scores, in thousandths; registered for reader binding, not scored. */
export const MEMPROBE_RATES_MILLI: Readonly<Record<string, number>> = {
  fullContext: 888,
  amem: 884,
  mem0: 415,
  langmem: 652,
  graphiti: 625,
  memoryos: 603,
  episodes: 56,
  paradigms: 4,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<SpReason, number>> = {
  'no-challenges': 0,
  'consolidated': 1,
  'interference-reweight': 2,
  'reconsolidation-overwrite': 3,
  'misinformation-unconfirmed': 4,
};

const VERDICT_OF: Readonly<Record<SpReason, SpVerdict>> = {
  'no-challenges': 'preserve',
  'consolidated': 'preserve',
  'interference-reweight': 'reweight',
  'reconsolidation-overwrite': 'overwrite',
  'misinformation-unconfirmed': 'uncertain',
};

const SIGNAL_OF: Readonly<Record<SpReason, SpSignal>> = {
  'no-challenges': 'none',
  'consolidated': 'consolidation',
  'interference-reweight': 'interference',
  'reconsolidation-overwrite': 'reconsolidation-window',
  'misinformation-unconfirmed': 'source',
};

/** A challenge to a memory: new evidence that may update, preserve or unsettle it. */
export type MemoryChallenge = {
  readonly id: string;
  /** Whether the source of the challenge is reliable. */
  readonly sourceReliable: boolean;
  /** Number of independent corroborations of the challenge. */
  readonly corroboration: number;
  /** Strength of the interfering new evidence. */
  readonly interference: number;
  /** Consolidation strength of the stored memory. */
  readonly consolidation: number;
  /** Whether the stored memory is inside its reconsolidation window. */
  readonly inReconsolidationWindow: boolean;
};

export type SpAblation = {
  readonly id: string;
  readonly removedSignal: SpAblatableSignal;
};

export type StabilityPlasticityInput = {
  readonly id: string;
  readonly challenges: readonly MemoryChallenge[];
  /** Inert: downstream accuracy. Recorded and echoed, never consulted. */
  readonly downstreamAccuracy: boolean;
  readonly ablations?: readonly SpAblation[];
};

export type SpAblationReading = {
  readonly id: string;
  readonly removedSignal: SpAblatableSignal;
  readonly beforeVerdict: SpVerdict;
  readonly afterVerdict: SpVerdict;
  readonly changed: boolean;
};

export type StabilityPlasticity = {
  readonly id: string;
  readonly verdict: SpVerdict;
  readonly reason: SpReason;
  readonly decidingSignal: SpSignal;
  readonly challengeCount: number;
  readonly unconfirmedCount: number;
  readonly overwriteCount: number;
  readonly reweightCount: number;
  readonly preservedCount: number;
  /** round(1000·(overwrite + unconfirmed)/N); vacuously 0 for an empty set. */
  readonly instabilityMilli: number;
  /** Inert: echoed from the input, never consulted. */
  readonly downstreamAccuracy: boolean;
  readonly uncertainIds: readonly string[];
  readonly overwrittenIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly preservedIds: readonly string[];
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly SpAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const signalSet: ReadonlySet<string> = new Set<string>(SP_ABLATABLE_SIGNALS);

function checkChallenge(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: malformed challenge', { field: 'challenges' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: duplicate challenge id', { field: 'challenges' });
  }
  seen.add(value.id);
  for (const flag of ['sourceReliable', 'inReconsolidationWindow'] as const) {
    if (typeof value[flag] !== 'boolean') {
      throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: bad flag', { field: flag });
    }
  }
  for (const count of ['corroboration', 'interference', 'consolidation'] as const) {
    if (!isCount(value[count])) {
      throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: bad count', { field: count });
    }
  }
}

function checkInput(input: StabilityPlasticityInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.challenges)) {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: challenges must be an array', { field: 'challenges' });
  }
  const seen = new Set<string>();
  for (const item of input.challenges) checkChallenge(item, seen);
  if (typeof input.downstreamAccuracy !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: downstreamAccuracy must be boolean', { field: 'downstreamAccuracy' });
  }
}

function checkAblations(ablations: readonly SpAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'stability plasticity: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

type Reading = {
  readonly reason: SpReason;
  readonly unconfirmedCount: number;
  readonly overwriteCount: number;
  readonly reweightCount: number;
  readonly preservedCount: number;
  readonly uncertainIds: readonly string[];
  readonly overwrittenIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly preservedIds: readonly string[];
};

function readingOf(input: StabilityPlasticityInput, neutral: SpAblatableSignal | undefined): Reading {
  const uncertainIds: string[] = [];
  const overwrittenIds: string[] = [];
  const reweightedIds: string[] = [];
  const preservedIds: string[] = [];
  let unconfirmedCount = 0;
  let overwriteCount = 0;
  let reweightCount = 0;
  let preservedCount = 0;

  for (const item of input.challenges) {
    const sourceReliable = neutral === 'source' ? true : item.sourceReliable;
    const corroboration = neutral === 'corroboration' ? 0 : item.corroboration;
    const interference = neutral === 'interference' ? 0 : item.interference;
    const inWindow = neutral === 'reconsolidation-window' ? false : item.inReconsolidationWindow;
    const consolidation = item.consolidation;
    if (!sourceReliable && corroboration === 0) {
      unconfirmedCount += 1;
      uncertainIds.push(item.id);
    } else if (inWindow && interference > consolidation) {
      overwriteCount += 1;
      overwrittenIds.push(item.id);
    } else if (interference > consolidation) {
      reweightCount += 1;
      reweightedIds.push(item.id);
    } else {
      preservedCount += 1;
      preservedIds.push(item.id);
    }
  }

  const rungs: SpReason[] = [];
  if (unconfirmedCount > 0) rungs.push('misinformation-unconfirmed');
  if (overwriteCount > 0) rungs.push('reconsolidation-overwrite');
  if (reweightCount > 0) rungs.push('interference-reweight');
  if (preservedCount > 0) rungs.push('consolidated');
  rungs.push('no-challenges');
  let reason: SpReason = 'no-challenges';
  for (const fired of rungs) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }

  return {
    reason,
    unconfirmedCount,
    overwriteCount,
    reweightCount,
    preservedCount,
    uncertainIds,
    overwrittenIds,
    reweightedIds,
    preservedIds,
  };
}

/**
 * Read the challenges to a memory and decide which are overwritten, preserved, reweighted or uncertain.
 * Zero cost, no model, deterministic. The severity ladder makes the verdict a function of the strictest firing
 * rung; the deciding signal is derived from that reason. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped — that is the marginal contribution of each paradigm.
 */
export function stabilityPlasticity(input: StabilityPlasticityInput): StabilityPlasticity {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  const ablations: SpAblationReading[] = [];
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

  const unstable = base.overwriteCount + base.unconfirmedCount;
  const instabilityMilli = input.challenges.length === 0
    ? 0
    : Math.round((unstable * 1000) / input.challenges.length);

  return {
    id: input.id,
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    decidingSignal: SIGNAL_OF[base.reason],
    challengeCount: input.challenges.length,
    unconfirmedCount: base.unconfirmedCount,
    overwriteCount: base.overwriteCount,
    reweightCount: base.reweightCount,
    preservedCount: base.preservedCount,
    instabilityMilli,
    downstreamAccuracy: input.downstreamAccuracy,
    uncertainIds: base.uncertainIds,
    overwrittenIds: base.overwrittenIds,
    reweightedIds: base.reweightedIds,
    preservedIds: base.preservedIds,
    ratesMilli: MEMPROBE_RATES_MILLI,
    ablations,
  };
}

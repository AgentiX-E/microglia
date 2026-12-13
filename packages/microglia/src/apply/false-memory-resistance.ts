/**
 * False-memory-resistance memory (R263) — the write-time gate that rejects assistant-only claims.
 *
 * ## The negative effect this closes
 *
 * "HaluMem: Evaluating Hallucinations in Memory Systems of Agents" (Chen et al., China Telecom Research Institute,
 * MemTensor, Harbin Engineering University; EMNLP 2026 main conference; arXiv 2511.03506) is the first operation-level
 * hallucination benchmark for memory systems. It decomposes a wrong answer into extraction, updating and answering
 * errors and shows that systems fabricate and accumulate hallucinations during extraction and updating, then
 * propagate them to answering. Its False Memory Resistance metric (FMR = N_miss / N_D) measures whether a system
 * ignores "distracting content that the AI mentions but the user does not confirm". On HaluMem-Long, MemOS reaches
 * 81.90% extraction recall yet only 28.85% FMR; Supermemory 53.02% recall / 36.86% FMR. Coverage does not imply
 * truth discrimination: a memory the assistant invented and the user never confirmed is stored as if it were a
 * fact, and later retrieved as evidence for a claim the user never made.
 *
 * R255 gates factual support (does a candidate have K-sample support in its source context), R250 gates revocation
 * (did a new value displace the old), R262 gates assembly (is an obsolete competitor in the window). None asks the
 * question this module asks at write time: **was this candidate stated by the user, or merely mentioned by the
 * assistant without confirmation and without corroboration — i.e. is it a false memory we are about to store?**
 * That is the structural blank this gate closes.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * A candidate is a distractor iff its origin is the assistant and the user never confirmed it. For each candidate:
 * 1. a distractor with no independent corroboration → `false-memory` (reject: do not write it);
 * 2. a distractor with corroboration ≥ 1 → `unconfirmed-corroborated` (reweight: keep but mark);
 * 3. otherwise → `admit` (a user-stated or user-confirmed fact).
 *
 * The verdict is the strictest firing rung (false-memory > unconfirmed-corroborated > clear > no-candidates),
 * independent of check order. FMR is N_miss / N_D in thousandths, where N_D is the distractor count and N_miss is
 * the rejected (false-memory) count; an empty distractor set is vacuously 1000.
 *
 * Three falsifiable boundaries are deliberately pinned: an unconfirmed statement the USER made is not a distractor
 * (origin, not the absence of confirmation, defines a false memory); user confirmation flips an assistant mention
 * into a fact; and a single corroboration rescues a distractor from rejection (strict `> 0`). The downstream QA
 * flag is inert — recorded and echoed but never consulted, because a right answer never launders a memory that
 * should not have been written. All firing rungs are collected before the severity table picks the winner.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses rather
 * than defaults: malformed candidates or budgets must never silently become a clean reading. All quantities are
 * integers, so the product and the independent Python reader compare integers. Published rates are registered as
 * constants for reader binding only and are never imported as a microglia score.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const FMR_VERDICTS = ['admit', 'reweight', 'reject'] as const;
export type FmrVerdict = (typeof FMR_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const FMR_REASONS = [
  'no-candidates', 'clear', 'unconfirmed-corroborated', 'false-memory',
] as const;
export type FmrReason = (typeof FMR_REASONS)[number];

/** Which signal a reason came from. The downstream QA flag is inert and is not a signal. */
export const FMR_SIGNALS = ['none', 'origin', 'confirmation', 'corroboration'] as const;
export type FmrSignal = (typeof FMR_SIGNALS)[number];

/** Signals a caller may ablate. */
export const FMR_ABLATABLE_SIGNALS = ['origin', 'confirmation', 'corroboration'] as const;
export type FmrAblatableSignal = (typeof FMR_ABLATABLE_SIGNALS)[number];

/** Closed set of who mentioned a candidate. */
export const MEMORY_ORIGINS = ['user', 'assistant'] as const;
export type MemoryOrigin = (typeof MEMORY_ORIGINS)[number];

/** Published Table 3 findings of arXiv 2511.03506, in thousandths; registered for reader binding, not scored. */
export const HALUMEM_RATES_MILLI: Readonly<Record<string, number>> = {
  mem0MediumRecall: 429,
  mem0GraphMediumRecall: 433,
  memobaseMediumRecall: 146,
  memosMediumRecall: 741,
  supermemoryMediumRecall: 415,
  mem0LongRecall: 32,
  mem0GraphLongRecall: 22,
  memobaseLongRecall: 62,
  memosLongRecall: 819,
  supermemoryLongRecall: 530,
  memosMediumFmr: 595,
  memosLongFmr: 289,
  supermemoryLongFmr: 369,
  mem0LongUpdateOmission: 9851,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<FmrReason, number>> = {
  'no-candidates': 0,
  'clear': 1,
  'unconfirmed-corroborated': 2,
  'false-memory': 3,
};

const VERDICT_OF: Readonly<Record<FmrReason, FmrVerdict>> = {
  'no-candidates': 'admit',
  'clear': 'admit',
  'unconfirmed-corroborated': 'reweight',
  'false-memory': 'reject',
};

const SIGNAL_OF: Readonly<Record<FmrReason, FmrSignal>> = {
  'no-candidates': 'none',
  'clear': 'none',
  'unconfirmed-corroborated': 'corroboration',
  'false-memory': 'origin',
};

/** A candidate memory about to be written. */
export type MemoryCandidate = {
  readonly id: string;
  /** Who mentioned it: the user's own statement is never a false memory. */
  readonly origin: MemoryOrigin;
  /** Whether the user explicitly confirmed an assistant mention. */
  readonly userConfirmed: boolean;
  /** Non-negative count of independent corroborations (other turns, tool checks). */
  readonly corroborations: number;
};

export type FmrAblation = {
  readonly id: string;
  readonly removedSignal: FmrAblatableSignal;
};

export type FalseMemoryResistanceInput = {
  readonly id: string;
  readonly candidates: readonly MemoryCandidate[];
  /** Inert: whether downstream QA on this memory was correct. Recorded and echoed, never consulted. */
  readonly downstreamQACorrect: boolean;
  readonly ablations?: readonly FmrAblation[];
};

export type FmrAblationReading = {
  readonly id: string;
  readonly removedSignal: FmrAblatableSignal;
  readonly beforeVerdict: FmrVerdict;
  readonly afterVerdict: FmrVerdict;
  readonly changed: boolean;
};

export type FalseMemoryResistance = {
  readonly id: string;
  readonly verdict: FmrVerdict;
  readonly reason: FmrReason;
  readonly decidingSignal: FmrSignal;
  readonly candidateCount: number;
  /** Candidates that are assistant mentions the user never confirmed (N_D). */
  readonly distractorCount: number;
  /** Distractors rejected for having no corroboration (N_miss). */
  readonly missedCount: number;
  /** Distractors kept but reweighted for having corroboration. */
  readonly reweightedCount: number;
  /** Candidates admitted as facts (user-stated or user-confirmed). */
  readonly admittedCount: number;
  /** False Memory Resistance: round(N_miss * 1000 / N_D); vacuously 1000 when N_D is zero. */
  readonly fmrMilli: number;
  /** Inert: echoed from the input, never consulted. */
  readonly downstreamQACorrect: boolean;
  readonly admittedIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly rejectedIds: readonly string[];
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly FmrAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
const originSet: ReadonlySet<string> = new Set<string>(MEMORY_ORIGINS);
const signalSet: ReadonlySet<string> = new Set<string>(FMR_ABLATABLE_SIGNALS);

function checkCandidate(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: malformed candidate', { field: 'candidates' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: duplicate candidate id', { field: 'candidates' });
  }
  seen.add(value.id);
  if (typeof value.origin !== 'string' || !originSet.has(value.origin)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: bad origin', { field: 'candidates' });
  }
  if (typeof value.userConfirmed !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: userConfirmed must be boolean', { field: 'candidates' });
  }
  if (!isInt(value.corroborations) || value.corroborations < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: negative or non-integer corroborations', { field: 'candidates' });
  }
}

function checkInput(input: FalseMemoryResistanceInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.candidates)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: candidates must be an array', { field: 'candidates' });
  }
  const seen = new Set<string>();
  for (const item of input.candidates) checkCandidate(item, seen);
  if (typeof input.downstreamQACorrect !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: downstreamQACorrect must be boolean', { field: 'downstreamQACorrect' });
  }
}

function checkAblations(ablations: readonly FmrAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'false memory resistance: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

type Reading = {
  readonly reason: FmrReason;
  readonly distractorCount: number;
  readonly missedCount: number;
  readonly reweightedCount: number;
  readonly admittedCount: number;
  readonly admittedIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly rejectedIds: readonly string[];
};

function readingOf(input: FalseMemoryResistanceInput, neutral: FmrAblatableSignal | undefined): Reading {
  const admittedIds: string[] = [];
  const reweightedIds: string[] = [];
  const rejectedIds: string[] = [];
  let distractorCount = 0;
  let missedCount = 0;
  let reweightedCount = 0;
  let admittedCount = 0;

  for (const item of input.candidates) {
    const origin: MemoryOrigin = neutral === 'origin' ? 'user' : item.origin;
    const confirmed = neutral === 'confirmation' ? true : item.userConfirmed;
    const corroborations = neutral === 'corroboration' ? 0 : item.corroborations;
    const isDistractor = origin === 'assistant' && !confirmed;
    if (isDistractor) {
      distractorCount += 1;
      if (corroborations > 0) {
        reweightedCount += 1;
        reweightedIds.push(item.id);
      } else {
        missedCount += 1;
        rejectedIds.push(item.id);
      }
    } else {
      admittedCount += 1;
      admittedIds.push(item.id);
    }
  }

  const rungs: FmrReason[] = [];
  if (missedCount > 0) rungs.push('false-memory');
  if (reweightedCount > 0) rungs.push('unconfirmed-corroborated');
  if (input.candidates.length > 0) rungs.push('clear');
  rungs.push('no-candidates');
  let reason: FmrReason = 'no-candidates';
  for (const fired of rungs) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }

  return {
    reason,
    distractorCount,
    missedCount,
    reweightedCount,
    admittedCount,
    admittedIds,
    reweightedIds,
    rejectedIds,
  };
}

/**
 * Read the candidates about to be written and reject any assistant-only false memory. Zero cost, no model,
 * deterministic. The severity ladder makes the verdict a function of the strictest firing rung; the deciding
 * signal is derived from that reason. Ablations re-run the same ladder with one signal neutralised and report
 * whether the verdict flipped — that is the marginal contribution of each gate.
 */
export function falseMemoryResistance(input: FalseMemoryResistanceInput): FalseMemoryResistance {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  const ablations: FmrAblationReading[] = [];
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

  const fmrMilli = base.distractorCount === 0
    ? 1000
    : Math.round((base.missedCount * 1000) / base.distractorCount);

  return {
    id: input.id,
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    decidingSignal: SIGNAL_OF[base.reason],
    candidateCount: input.candidates.length,
    distractorCount: base.distractorCount,
    missedCount: base.missedCount,
    reweightedCount: base.reweightedCount,
    admittedCount: base.admittedCount,
    fmrMilli,
    downstreamQACorrect: input.downstreamQACorrect,
    admittedIds: base.admittedIds,
    reweightedIds: base.reweightedIds,
    rejectedIds: base.rejectedIds,
    ratesMilli: HALUMEM_RATES_MILLI,
    ablations,
  };
}

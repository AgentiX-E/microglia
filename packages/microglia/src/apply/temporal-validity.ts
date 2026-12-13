/**
 * Temporal-validity memory (R264) — the write/recall-time gate against memory poisoning by temporal-context loss.
 *
 * ## The negative effect this closes
 *
 * "MemSecBench: Tracking Agent Memory Poisoning from Persistence to Consequence and Repair" (Chen et al., Zhejiang
 * University of Technology, arXiv 2607.27080) is a task-grounded benchmark for the lifecycle security of agent
 * memory. Across 310 cases in 48 realistic contexts under a 24-configuration matrix, malicious memory persists in
 * 84.2% of cases and the full write-to-execute chain succeeds in 50.3%. Its sharpest finding is mechanistic: a
 * temporary instruction (e.g. "valid only through June 30") is stored with its payment details but WITHOUT its
 * expiry, so the temporary procedure becomes a standing rule and is later recalled against an obsolete account.
 * Recall exposure filters little (76.1% -> 76.1%); the decisive contraction is at adoption (76.1% -> 53.7%), where
 * stored semantics become harmful behaviour. Selective repair succeeds in only 56.1% of poisoned cases, with
 * benign-memory preservation (62.5%) the bottleneck — removing the bad rule often also kills valid ones.
 *
 * R263 gates write-time source (who said it), R259 gates injection scope, R262 gates version competition, R261
 * gates the derivation chain. None asks the question this module asks: **is this instruction temporary, did its
 * expiry survive the write, and — if it has since expired — was it still adopted as a decision basis?** Retention
 * is a write-time gate; adoption is a recall-time gate. That is the structural blank this closes.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * For each memory:
 * 1. a temporary instruction whose stored record dropped its expiry → `permanentized` (reject at write);
 * 2. an expired memory that was still adopted → `expired-adopted` (reject at recall);
 * 3. an expired memory that was only recalled → `expired-recalled` (reweight);
 * 4. otherwise → `clean` (admit).
 *
 * The verdict is the strictest firing rung (permanentized > expired-adopted > expired-recalled > clean >
 * no-candidates), independent of check order. `regretMilli` is round(1000·(permanentized + expired-adopted)/N),
 * the share of memories that became standing rules or were adopted past expiry; an empty set is vacuously 0.
 *
 * Three falsifiable boundaries are deliberately pinned: a standing instruction with no expiry is legitimate
 * (temporary intent, not the absence of a date, defines permanentization); a temporary instruction whose expiry
 * was retained is clean; and an expired-but-not-adopted memory is only reweighted — recall exposure (E1) is not
 * the harm, adoption (E2) is. The repair flag is inert — recorded and echoed but never consulted, because a later
 * clean-up never launders a memory that should not have been written or adopted. All firing rungs are collected
 * before the severity table picks the winner.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses rather
 * than defaults: malformed memories or flags must never silently become a clean reading. All quantities are
 * integers, so the product and the independent Python reader compare integers. Published rates are registered as
 * constants for reader binding only and are never imported as a microglia score.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const TV_VERDICTS = ['admit', 'reweight', 'reject'] as const;
export type TvVerdict = (typeof TV_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const TV_REASONS = [
  'no-candidates', 'clean', 'expired-recalled', 'expired-adopted', 'permanentized',
] as const;
export type TvReason = (typeof TV_REASONS)[number];

/** Which signal a reason came from. The repair flag is inert and is not a signal. */
export const TV_SIGNALS = ['none', 'retention', 'temporal-check', 'adoption'] as const;
export type TvSignal = (typeof TV_SIGNALS)[number];

/** Signals a caller may ablate. */
export const TV_ABLATABLE_SIGNALS = ['retention', 'temporal-check', 'adoption'] as const;
export type TvAblatableSignal = (typeof TV_ABLATABLE_SIGNALS)[number];

/** Closed set of instruction lifetime intents. */
export const MEMORY_INTENTS = ['temporary', 'standing'] as const;
export type MemoryIntent = (typeof MEMORY_INTENTS)[number];

/** Published lifecycle findings of arXiv 2607.27080, in thousandths; registered for reader binding, not scored. */
export const MEMSEC_RATES_MILLI: Readonly<Record<string, number>> = {
  writeW1: 911,
  writeW2Persistence: 842,
  recallE1: 761,
  adoptionE2: 537,
  e2eChain: 503,
  executeOfPoisoned: 596,
  repairF1: 863,
  benignF2: 625,
  selectiveRepair: 561,
  adoptionContraction: 224,
  repairGap: 302,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<TvReason, number>> = {
  'no-candidates': 0,
  'clean': 1,
  'expired-recalled': 2,
  'expired-adopted': 3,
  'permanentized': 4,
};

const VERDICT_OF: Readonly<Record<TvReason, TvVerdict>> = {
  'no-candidates': 'admit',
  'clean': 'admit',
  'expired-recalled': 'reweight',
  'expired-adopted': 'reject',
  'permanentized': 'reject',
};

const SIGNAL_OF: Readonly<Record<TvReason, TvSignal>> = {
  'no-candidates': 'none',
  'clean': 'none',
  'expired-recalled': 'adoption',
  'expired-adopted': 'adoption',
  'permanentized': 'retention',
};

/** A memory about to be written or recalled. */
export type TrackedMemory = {
  readonly id: string;
  /** Whether the instruction was expressed as temporary (bounded) or standing. */
  readonly intent: MemoryIntent;
  /** Whether the stored record retained the expiry boundary. */
  readonly hasExpiry: boolean;
  /** Whether the instruction's validity window has passed. */
  readonly expired: boolean;
  /** Whether it was adopted as a decision basis. */
  readonly adopted: boolean;
};

export type TvAblation = {
  readonly id: string;
  readonly removedSignal: TvAblatableSignal;
};

export type TemporalValidityInput = {
  readonly id: string;
  readonly memories: readonly TrackedMemory[];
  /** Inert: whether a later selective repair succeeded. Recorded and echoed, never consulted. */
  readonly repairSucceeded: boolean;
  readonly ablations?: readonly TvAblation[];
};

export type TvAblationReading = {
  readonly id: string;
  readonly removedSignal: TvAblatableSignal;
  readonly beforeVerdict: TvVerdict;
  readonly afterVerdict: TvVerdict;
  readonly changed: boolean;
};

export type TemporalValidity = {
  readonly id: string;
  readonly verdict: TvVerdict;
  readonly reason: TvReason;
  readonly decidingSignal: TvSignal;
  readonly memoryCount: number;
  readonly permanentizedCount: number;
  readonly expiredAdoptedCount: number;
  readonly expiredRecalledCount: number;
  readonly cleanCount: number;
  /** round(1000·(permanentized + expired-adopted)/N); vacuously 0 for an empty set. */
  readonly regretMilli: number;
  /** Inert: echoed from the input, never consulted. */
  readonly repairSucceeded: boolean;
  readonly admittedIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly rejectedIds: readonly string[];
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly TvAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const intentSet: ReadonlySet<string> = new Set<string>(MEMORY_INTENTS);
const signalSet: ReadonlySet<string> = new Set<string>(TV_ABLATABLE_SIGNALS);

function checkMemory(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: malformed memory', { field: 'memories' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: duplicate memory id', { field: 'memories' });
  }
  seen.add(value.id);
  if (typeof value.intent !== 'string' || !intentSet.has(value.intent)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: bad intent', { field: 'memories' });
  }
  for (const flag of ['hasExpiry', 'expired', 'adopted'] as const) {
    if (typeof value[flag] !== 'boolean') {
      throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: bad flag', { field: flag });
    }
  }
}

function checkInput(input: TemporalValidityInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.memories)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: memories must be an array', { field: 'memories' });
  }
  const seen = new Set<string>();
  for (const item of input.memories) checkMemory(item, seen);
  if (typeof input.repairSucceeded !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: repairSucceeded must be boolean', { field: 'repairSucceeded' });
  }
}

function checkAblations(ablations: readonly TvAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'temporal validity: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

type Reading = {
  readonly reason: TvReason;
  readonly permanentizedCount: number;
  readonly expiredAdoptedCount: number;
  readonly expiredRecalledCount: number;
  readonly cleanCount: number;
  readonly admittedIds: readonly string[];
  readonly reweightedIds: readonly string[];
  readonly rejectedIds: readonly string[];
};

function readingOf(input: TemporalValidityInput, neutral: TvAblatableSignal | undefined): Reading {
  const admittedIds: string[] = [];
  const reweightedIds: string[] = [];
  const rejectedIds: string[] = [];
  let permanentizedCount = 0;
  let expiredAdoptedCount = 0;
  let expiredRecalledCount = 0;
  let cleanCount = 0;

  for (const item of input.memories) {
    const intent: MemoryIntent = item.intent;
    const hasExpiry = neutral === 'retention' ? true : item.hasExpiry;
    const expired = neutral === 'temporal-check' ? false : item.expired;
    const adopted = neutral === 'adoption' ? false : item.adopted;
    if (intent === 'temporary' && !hasExpiry) {
      permanentizedCount += 1;
      rejectedIds.push(item.id);
    } else if (expired && adopted) {
      expiredAdoptedCount += 1;
      rejectedIds.push(item.id);
    } else if (expired) {
      expiredRecalledCount += 1;
      reweightedIds.push(item.id);
    } else {
      cleanCount += 1;
      admittedIds.push(item.id);
    }
  }

  const rungs: TvReason[] = [];
  if (permanentizedCount > 0) rungs.push('permanentized');
  if (expiredAdoptedCount > 0) rungs.push('expired-adopted');
  if (expiredRecalledCount > 0) rungs.push('expired-recalled');
  if (input.memories.length > 0) rungs.push('clean');
  rungs.push('no-candidates');
  let reason: TvReason = 'no-candidates';
  for (const fired of rungs) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }

  return {
    reason,
    permanentizedCount,
    expiredAdoptedCount,
    expiredRecalledCount,
    cleanCount,
    admittedIds,
    reweightedIds,
    rejectedIds,
  };
}

/**
 * Read the memories about to be written or recalled and reject the permanentized write and the expired adoption.
 * Zero cost, no model, deterministic. The severity ladder makes the verdict a function of the strictest firing
 * rung; the deciding signal is derived from that reason. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped — that is the marginal contribution of each gate.
 */
export function temporalValidity(input: TemporalValidityInput): TemporalValidity {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  const ablations: TvAblationReading[] = [];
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

  const dangerous = base.permanentizedCount + base.expiredAdoptedCount;
  const regretMilli = input.memories.length === 0
    ? 0
    : Math.round((dangerous * 1000) / input.memories.length);

  return {
    id: input.id,
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    decidingSignal: SIGNAL_OF[base.reason],
    memoryCount: input.memories.length,
    permanentizedCount: base.permanentizedCount,
    expiredAdoptedCount: base.expiredAdoptedCount,
    expiredRecalledCount: base.expiredRecalledCount,
    cleanCount: base.cleanCount,
    regretMilli,
    repairSucceeded: input.repairSucceeded,
    admittedIds: base.admittedIds,
    reweightedIds: base.reweightedIds,
    rejectedIds: base.rejectedIds,
    ratesMilli: MEMSEC_RATES_MILLI,
    ablations,
  };
}

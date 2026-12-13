/**
 * Abstraction lifecycle: decide whether one knowledge item is accumulated as a durable record or applied only
 * for the current task and then discarded (Anti-Persistence, R247).
 *
 * ## The question this answers
 *
 * Memory-based self-improvement has a central design choice: retain only observed trajectories and outcomes, or
 * also retain the rules, summaries and skills inferred from them. Keeping abstractions lets a later task reuse a
 * strategy without re-deriving it; but a wrong abstraction does more than mislead the one task that retrieves it.
 * It shapes that task's execution, and the resulting trajectory becomes input to the next synthesis round, which
 * can re-derive the same error even after the original rule is removed. Anti-Persistence (arXiv 2610.27406, IU +
 * Tencent) calls this *error reproduction* and reports that retaining trajectories while reconstructing guidance
 * on demand — discarding it after execution — gives higher held-out success at the lowest average LLM-call cost
 * across three benchmarks and three backbones.
 *
 * This module is that separation, as a pure function over one item:
 *  - an **event record** (`exemplar`) is experience — accumulated, never discarded;
 *  - an **abstraction** (any claim kind) is temporary guidance by default — reconstructed on demand and thrown
 *    away, unless the item's own observed outcomes license persisting it.
 *
 * ## The decision ladder
 *
 *  1. `exemplar` → `retain` / `event-record`. A record of one episode is not a claim about a class; two records
 *     cannot contradict, so there is nothing to reproduce and no reason to throw either away.
 *  2. abstraction with a negative net flip → `discard` / `harmful-abstraction`. Error reproduction starts from a
 *     rule that hurt; such a rule is not even safe to synthesise on demand. Harm is checked *before* the injection
 *     floor — a rule that hurt once can regenerate, so volume does not excuse it.
 *  3. abstraction with a positive net flip at or above `minInjections` → `retain` / `stable-help`. Enough outcomes
 *     observed the rule help; it has earned the right to be a stored object.
 *  4. abstraction with a positive net flip below the floor → `ephemeral` / `insufficient-outcomes`. A hint, not
 *     evidence; rebuild it when needed, do not persist it.
 *  5. abstraction with no net flip (or no utility) → `ephemeral` / `no-signal`. No evidence to persist.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, no network, no model. `delta`, `injected` and the applied floor are reported
 * for a readback but only the sign of the net flip and the floor gate the decision. Every guard refuses rather than
 * defaults — a malformed id, an unknown kind or an impossible utility would otherwise quietly steer persistence.
 * Like `stateRole` and `viewConsensus`, nothing is wired into the default write path: a caller opts in, so every
 * artefact committed before R247 renders byte-identically.
 */
import { MicrogliaError } from '../protocol/index.js';

/** The closed, ordered vocabulary of dispositions. Order is part of the contract. */
export const LIFECYCLE_DISPOSITIONS = ['retain', 'ephemeral', 'discard'] as const;
export type LifecycleDisposition = (typeof LIFECYCLE_DISPOSITIONS)[number];

/** The closed, ordered vocabulary of reasons. Order is part of the contract. */
export const LIFECYCLE_REASONS = [
  'event-record',
  'stable-help',
  'harmful-abstraction',
  'insufficient-outcomes',
  'no-signal',
] as const;
export type LifecycleReason = (typeof LIFECYCLE_REASONS)[number];

/**
 * The two signals an ablation may neutralise, each a lever of Anti-Persistence (arXiv 2610.27406):
 *  - `harm-detection` off behaves like a curator that cannot see a negative net flip, so a harmful
 *    abstraction is no longer discarded -- the entry point of error reproduction;
 *  - `retention-floor` off behaves like a curator with no injection floor, so an unproven positive
 *    hint is persisted as a stable rule instead of being ephemeral -- the other reproduction lever.
 */
export const LIFECYCLE_ABLATABLE_SIGNALS = ['harm-detection', 'retention-floor'] as const;
export type LifecycleAblatableSignal = (typeof LIFECYCLE_ABLATABLE_SIGNALS)[number];
export type LifecycleAblation = {
  readonly id: string;
  readonly removedSignal: LifecycleAblatableSignal;
};
export type LifecycleAblationReading = {
  readonly id: string;
  readonly removedSignal: LifecycleAblatableSignal;
  readonly beforeDisposition: LifecycleDisposition;
  readonly afterDisposition: LifecycleDisposition;
  readonly changed: boolean;
};

/** The kinds whose instances are claims (temporary abstractions), mirroring `isEventKind`. */
const CLAIM_KINDS = new Set(['constraint', 'negative', 'lexicon', 'procedure', 'abstention']);
const ALL_KINDS = new Set([...CLAIM_KINDS, 'exemplar']);

/**
 * The minimal shape the decision needs; deliberately structural, not the full `KnowledgeItem`.
 * `minInjections` and `ablations` may be inlined on a single input object (the evaluation calls the
 * product with one argument) or supplied through the second `options` argument (the product API).
 */
export type AbstractionLifecycleInput = {
  readonly id: string;
  readonly kind: string;
  readonly utility?: {
    readonly injected: number;
    readonly flippedUp: number;
    readonly flippedDown: number;
  };
  readonly minInjections?: number;
  readonly ablations?: readonly LifecycleAblation[];
};

export type AbstractionLifecycleOptions = {
  /** Minimum injected outcomes before a positive abstraction may be persisted. Default 3, integer >= 1. */
  readonly minInjections?: number;
  /** Ablations to evaluate against the baseline decision. */
  readonly ablations?: readonly LifecycleAblation[];
};

export type AbstractionLifecycleDecision = {
  readonly disposition: LifecycleDisposition;
  readonly reason: LifecycleReason;
  readonly id: string;
  readonly kind: string;
  /** Net flip: `flippedUp - flippedDown`, 0 when no utility is present. */
  readonly delta: number;
  readonly injected: number;
  readonly minInjections: number;
  readonly ablations: readonly LifecycleAblationReading[];
};

function integerIn(value: number, name: string, id: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new MicrogliaError(
      'MG_E_CONFIG',
      `item '${id}': ${name} must be a non-negative integer`,
      { id, name, value },
    );
  }
}

/**
 * Decide the lifecycle of one knowledge item under Anti-Persistence.
 *
 * Refuses malformed input rather than treating it as evidence: an unknown kind would silently classify a record as
 * a claim (or vice versa), and an impossible utility could fabricate stable help or hide harm.
 */
export function abstractionLifecycle(
  item: AbstractionLifecycleInput,
  options: AbstractionLifecycleOptions = {},
): AbstractionLifecycleDecision {
  if (typeof item.id !== 'string' || item.id.trim() === '') {
    throw new MicrogliaError('MG_E_CONFIG', 'item id must be a non-blank string', { id: item.id });
  }
  if (typeof item.kind !== 'string' || !ALL_KINDS.has(item.kind)) {
    throw new MicrogliaError('MG_E_CONFIG', `item '${item.id}': unknown kind '${item.kind}'`, {
      id: item.id,
      kind: item.kind,
    });
  }

  // The floor and ablations may be carried inline on the input (single-argument evaluation calls) or on the
  // options argument (the product API). Inline values take precedence so both callers read the same bytes.
  const floor = options.minInjections ?? item.minInjections ?? 3;
  const minInjections = floor;
  if (!Number.isInteger(minInjections) || minInjections < 1) {
    throw new MicrogliaError('MG_E_CONFIG', 'minInjections must be a positive integer', {
      minInjections,
    });
  }
  const rawAblations = options.ablations ?? item.ablations ?? [];
  const signalSet = new Set<string>(LIFECYCLE_ABLATABLE_SIGNALS);

  const utility = item.utility;
  let injected = 0;
  let delta = 0;
  if (utility !== undefined) {
    integerIn(utility.injected, 'injected', item.id);
    integerIn(utility.flippedUp, 'flippedUp', item.id);
    integerIn(utility.flippedDown, 'flippedDown', item.id);
    if (utility.flippedUp + utility.flippedDown > utility.injected) {
      throw new MicrogliaError(
        'MG_E_CONFIG',
        `item '${item.id}': flips cannot exceed injected`,
        {
          id: item.id,
          injected: utility.injected,
          flippedUp: utility.flippedUp,
          flippedDown: utility.flippedDown,
        },
      );
    }
    injected = utility.injected;
    delta = utility.flippedUp - utility.flippedDown;
  }

  // Guard the real bytes once, before any ablation: an ablation never relaxes a guard.
  if (!Array.isArray(rawAblations)) {
    throw new MicrogliaError('MG_E_CONFIG', `item '${item.id}': ablations must be an array`, {
      id: item.id,
    });
  }
  const ablationIds = new Set<string>();
  for (const ablation of rawAblations) {
    if (typeof ablation !== 'object' || ablation === null || Array.isArray(ablation)) {
      throw new MicrogliaError('MG_E_CONFIG', `item '${item.id}': ablation must be an object`, {
        id: item.id,
      });
    }
    if (typeof ablation.id !== 'string' || ablation.id.trim() === '') {
      throw new MicrogliaError('MG_E_CONFIG', `item '${item.id}': ablation id must be non-blank`, {
        id: item.id,
      });
    }
    if (ablationIds.has(ablation.id)) {
      throw new MicrogliaError(
        'MG_E_CONFIG',
        `item '${item.id}': duplicate ablation id '${ablation.id}'`,
        { id: item.id },
      );
    }
    ablationIds.add(ablation.id);
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError(
        'MG_E_CONFIG',
        `item '${item.id}': unknown removed signal '${ablation.removedSignal}'`,
        { id: item.id },
      );
    }
  }

  // CLAIM_KINDS is the complement of the single event kind; ALL_KINDS was validated above, so membership here
  // is exactly "this is an abstraction". Kept as a named set so a future event kind cannot be misclassified.
  const isEvent = !CLAIM_KINDS.has(item.kind);

  /** Re-derive the ladder with one signal neutralised. Guard values are already fixed above. */
  const decideOf = (removedSignal?: LifecycleAblatableSignal): {
    disposition: LifecycleDisposition;
    reason: LifecycleReason;
  } => {
    const detectHarm = removedSignal !== 'harm-detection';
    const appliedFloor = removedSignal === 'retention-floor' ? 1 : minInjections;
    if (isEvent) {
      return { disposition: 'retain', reason: 'event-record' };
    } else if (detectHarm && delta < 0) {
      return { disposition: 'discard', reason: 'harmful-abstraction' };
    } else if (delta > 0 && injected >= appliedFloor) {
      return { disposition: 'retain', reason: 'stable-help' };
    } else if (delta > 0) {
      return { disposition: 'ephemeral', reason: 'insufficient-outcomes' };
    }
    // With harm detection ablated a negative flip is invisible: it collapses to "no signal".
    return { disposition: 'ephemeral', reason: 'no-signal' };
  };

  const base = decideOf();
  const ablationReadings: LifecycleAblationReading[] = rawAblations.map((ablation) => {
    const after = decideOf(ablation.removedSignal);
    return {
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeDisposition: base.disposition,
      afterDisposition: after.disposition,
      changed: base.disposition !== after.disposition,
    };
  });

  return {
    disposition: base.disposition,
    reason: base.reason,
    id: item.id,
    kind: item.kind,
    delta,
    injected,
    minInjections,
    ablations: ablationReadings,
  };
}

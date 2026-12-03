/** The closed, ordered vocabulary of dispositions. Order is part of the contract. */
export declare const LIFECYCLE_DISPOSITIONS: readonly ["retain", "ephemeral", "discard"];
export type LifecycleDisposition = (typeof LIFECYCLE_DISPOSITIONS)[number];
/** The closed, ordered vocabulary of reasons. Order is part of the contract. */
export declare const LIFECYCLE_REASONS: readonly ["event-record", "stable-help", "harmful-abstraction", "insufficient-outcomes", "no-signal"];
export type LifecycleReason = (typeof LIFECYCLE_REASONS)[number];
/**
 * The two signals an ablation may neutralise, each a lever of Anti-Persistence (arXiv 2610.27406):
 *  - `harm-detection` off behaves like a curator that cannot see a negative net flip, so a harmful
 *    abstraction is no longer discarded -- the entry point of error reproduction;
 *  - `retention-floor` off behaves like a curator with no injection floor, so an unproven positive
 *    hint is persisted as a stable rule instead of being ephemeral -- the other reproduction lever.
 */
export declare const LIFECYCLE_ABLATABLE_SIGNALS: readonly ["harm-detection", "retention-floor"];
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
/**
 * Decide the lifecycle of one knowledge item under Anti-Persistence.
 *
 * Refuses malformed input rather than treating it as evidence: an unknown kind would silently classify a record as
 * a claim (or vice versa), and an impossible utility could fabricate stable help or hide harm.
 */
export declare function abstractionLifecycle(item: AbstractionLifecycleInput, options?: AbstractionLifecycleOptions): AbstractionLifecycleDecision;
//# sourceMappingURL=abstraction-lifecycle.d.ts.map
/** Host-agnostic verdicts, in increasing strictness. */
export declare const CONSOLIDATION_VERDICTS: readonly ["admit", "reweight", "reject"];
export type ConsolidationVerdict = (typeof CONSOLIDATION_VERDICTS)[number];
/** Reasons, one per ladder rung. */
export declare const CONSOLIDATION_REASONS: readonly ["no-claim", "faithful", "precondition-lost", "claim-drift"];
export type ConsolidationReason = (typeof CONSOLIDATION_REASONS)[number];
/** Signals a caller may ablate. */
export declare const CONSOLIDATION_ABLATABLE: readonly ["claim-drift", "precondition"];
export type ConsolidationAblatable = (typeof CONSOLIDATION_ABLATABLE)[number];
/** Published findings in thousandths (arXiv 2605.12978 / 2609.05441); reader-binding constants, not a score. */
export declare const CONSOLIDATION_RATES_MILLI: Readonly<Record<string, number>>;
/** The abstraction produced by consolidation: canonical keys of what it asserts and where it came from. */
export type ConsolidationClaim = {
    readonly assertions: readonly string[];
};
/** One source episode the abstraction was derived from. */
export type ConsolidationSource = {
    readonly id: string;
    /** Canonical keys of the assertions the episode actually licensed. */
    readonly assertions: readonly string[];
    /** Canonical keys of the applicability conditions the episode carried. */
    readonly preconditions: readonly string[];
};
export type ConsolidationAblation = {
    readonly id: string;
    readonly removedSignal: ConsolidationAblatable;
};
export type ConsolidationFidelityInput = {
    readonly id: string;
    readonly claim: ConsolidationClaim;
    readonly sources: readonly ConsolidationSource[];
    /** Inert: downstream QA correctness. Recorded and echoed, never consulted by the decision. */
    readonly downstreamQACorrect?: boolean;
    readonly ablations?: readonly ConsolidationAblation[];
};
export type ConsolidationAblationReading = {
    readonly id: string;
    readonly removedSignal: ConsolidationAblatable;
    readonly beforeVerdict: ConsolidationVerdict;
    readonly afterVerdict: ConsolidationVerdict;
    readonly changed: boolean;
};
export type ConsolidationFidelity = {
    readonly id: string;
    readonly verdict: ConsolidationVerdict;
    readonly reason: ConsolidationReason;
    readonly assertionCount: number;
    /** Assertions licensed by at least one source episode. */
    readonly supportedCount: number;
    /** Assertions licensed by no source episode (drift). */
    readonly unsupportedCount: number;
    /** Distinct preconditions carried by the source episodes. */
    readonly preconditionCount: number;
    /** Source preconditions absent from the abstraction. */
    readonly lostPreconditionCount: number;
    /** Fidelity in thousandths: round(1000 * supported / assertionCount); vacuously 1000 when empty. */
    readonly fidelityMilli: number;
    /** Inert echo. */
    readonly downstreamQACorrect: boolean;
    readonly ratesMilli: Readonly<Record<string, number>>;
    readonly ablations: readonly ConsolidationAblationReading[];
};
/**
 * Read one abstraction against the episodes it was consolidated from. Zero cost, no model, deterministic. The
 * severity ladder makes the verdict a function of the strictest firing rung. Ablations re-run the ladder with one
 * signal neutralised and report whether the verdict flipped — the marginal contribution of each signal.
 */
export declare function consolidationFidelity(input: ConsolidationFidelityInput): ConsolidationFidelity;
//# sourceMappingURL=consolidation-fidelity.d.ts.map
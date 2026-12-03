/** Closed, ordered vocabulary of how new evidence relates to the memories it meets. */
export declare const EVIDENCE_RELATIONS: readonly ["extend", "co-reference", "propagation"];
export type EvidenceRelation = (typeof EVIDENCE_RELATIONS)[number];
/** Closed, ordered vocabulary of what the store did to a retrieved item. */
export declare const ITEM_DISPOSITIONS: readonly ["active", "revoked", "superseded"];
export type ItemDisposition = (typeof ITEM_DISPOSITIONS)[number];
/** Closed, ordered vocabulary of verdicts. */
export declare const REVOCATION_VERDICTS: readonly ["clean", "polluted", "over-revoked", "unresolved"];
export type RevocationVerdict = (typeof REVOCATION_VERDICTS)[number];
/** Closed, ordered vocabulary of reasons. */
export declare const REVOCATION_REASONS: readonly ["extend-safe", "co-reference-resolved", "propagation-resolved", "stale-still-active", "propagated-still-active", "current-removed", "no-current-evidence"];
export type RevocationReason = (typeof REVOCATION_REASONS)[number];
export type RevocationItem = {
    readonly id: string;
    readonly key: string;
    readonly serial: number;
    readonly disposition: ItemDisposition;
};
export type RevocationEvidence = {
    readonly id: string;
    readonly key: string;
    readonly relation: EvidenceRelation;
    readonly serial: number;
    readonly invalidates?: readonly string[];
};
/**
 * The two signals the reader can neutralise one at a time (R289). `detection` is the act of noticing
 * that a newer value on the same key (or an invalidated key) supersedes an older one; ablate it and
 * the reader behaves like naive append-only memory that never sees a conflict. `enforcement` is the
 * act of withdrawing a detected stale item; ablate it and every stale item stays active even when the
 * store marked it revoked or superseded. Together they bound q and eta in TEPA's Proposition 2.
 */
export declare const REVOCATION_ABLATABLE_SIGNALS: readonly ["detection", "enforcement"];
export type RevocationAblatableSignal = (typeof REVOCATION_ABLATABLE_SIGNALS)[number];
export type RevocationAblation = {
    readonly id: string;
    readonly removedSignal: RevocationAblatableSignal;
};
export type RevocationAblationReading = {
    readonly id: string;
    readonly removedSignal: RevocationAblatableSignal;
    readonly beforeVerdict: RevocationVerdict;
    readonly afterVerdict: RevocationVerdict;
    readonly changed: boolean;
};
export type StaleRevocationInput = {
    readonly id: string;
    readonly evidence: RevocationEvidence;
    readonly items: readonly RevocationItem[];
    /** Optional one-signal-at-a-time ablations; absent means the plain audit. */
    readonly ablations?: readonly RevocationAblation[];
};
export type StaleRevocation = {
    readonly id: string;
    readonly relation: EvidenceRelation;
    readonly verdict: RevocationVerdict;
    readonly reason: RevocationReason;
    readonly itemCount: number;
    readonly currentCount: number;
    readonly currentActive: boolean;
    readonly staleCount: number;
    readonly activeStaleCount: number;
    readonly handledStaleCount: number;
    readonly propagationKeys: number;
    readonly ablations: readonly RevocationAblationReading[];
};
/**
 * Audit whether new evidence displaced the memories it invalidated.
 *
 * Current items share the evidence key and serial; stale items are older values on that key (except for `extend`)
 * plus, for propagation, any item on an invalidated key. Pollution is reported first, then over-revocation, then
 * a missing current value, then clean.
 */
export declare function staleRevocation(input: StaleRevocationInput): StaleRevocation;
//# sourceMappingURL=stale-revocation.d.ts.map
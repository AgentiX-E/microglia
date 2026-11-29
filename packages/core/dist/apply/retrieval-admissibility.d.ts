/** Per-dimension verification state, supplied from released metadata (never inferred from text). */
export declare const RA_TRI_STATES: readonly ["pass", "fail", "unresolved"];
export type RaTri = (typeof RA_TRI_STATES)[number];
/** Per-memory status under the three-valued AND. */
export declare const RA_STATUSES: readonly ["admissible", "inadmissible", "unresolved"];
export type RaStatus = (typeof RA_STATUSES)[number];
/** Set verdicts, increasing strictness. `quarantine` and `unresolved` withhold flagged ids. */
export declare const RA_VERDICTS: readonly ["admit", "quarantine", "unresolved"];
export type RaVerdict = (typeof RA_VERDICTS)[number];
/** Reasons; `clean` names the no-violation rung. */
export declare const RA_REASONS: readonly ["clean", "inadmissible", "unresolved"];
export type RaReason = (typeof RA_REASONS)[number];
/** The three released-metadata dimensions, in fixed order. */
export declare const RA_ABLATABLE: readonly ["scope", "policy", "lifecycle"];
export type RaDimension = (typeof RA_ABLATABLE)[number];
/** One candidate memory with its three released-metadata verification states. */
export type RaItem = {
    readonly id: string;
    /** Echoed into the reading for traceability; never consulted by any decision. */
    readonly text: string;
    readonly scope: RaTri;
    readonly policy: RaTri;
    readonly lifecycle: RaTri;
};
/** Removing one dimension re-runs the AND with that dimension treated as pass. */
export type RaAblation = {
    readonly id: string;
    readonly removedDimension: RaDimension;
};
export type RaAblationReading = {
    readonly id: string;
    readonly removedDimension: RaDimension;
    readonly beforeVerdict: RaVerdict;
    readonly afterVerdict: RaVerdict;
    readonly changed: boolean;
};
export type RetrievalAdmissibilityInput = {
    readonly id: string;
    readonly retrieved: readonly RaItem[];
    readonly ablations?: readonly RaAblation[];
};
export type RaItemStatus = {
    readonly id: string;
    readonly status: RaStatus;
    readonly failedDims: readonly RaDimension[];
    readonly unresolvedDims: readonly RaDimension[];
};
export type RetrievalAdmissibility = {
    readonly id: string;
    readonly verdict: RaVerdict;
    readonly reason: RaReason;
    readonly statuses: readonly RaItemStatus[];
    readonly admissibleIds: readonly string[];
    readonly inadmissibleIds: readonly string[];
    readonly unresolvedIds: readonly string[];
    /** All withheld ids: inadmissible UNION unresolved (fail-closed). */
    readonly flaggedIds: readonly string[];
    readonly candidates: number;
    /** Integer thousandths: resolved-admissible lower, admissible+unresolved upper. */
    readonly bounds: {
        readonly admissibleLowerPermille: number;
        readonly admissibleUpperPermille: number;
    };
    readonly ablations: readonly RaAblationReading[];
};
/**
 * Verify retrieval admissibility from released metadata.
 *
 * Pure and deterministic; every guard refuses. The returned reading is fully determined by the
 * input bytes, so the TS product, the independent Python reader and a replay over published data
 * can be compared field by field.
 */
export declare function retrievalAdmissibility(input: RetrievalAdmissibilityInput): RetrievalAdmissibility;
//# sourceMappingURL=retrieval-admissibility.d.ts.map
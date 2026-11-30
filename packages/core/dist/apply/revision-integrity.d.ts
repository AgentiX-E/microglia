/** Closed, ordered vocabulary of revision intents. */
export declare const REVISION_INTENTS: readonly ["retract", "correct"];
export type RevisionIntent = (typeof REVISION_INTENTS)[number];
/** Closed, ordered vocabulary of the kinds of site a claim can live in. */
export declare const SITE_KINDS: readonly ["source", "summary", "fact-key", "embedding", "citation"];
export type SiteKind = (typeof SITE_KINDS)[number];
/** Closed, ordered vocabulary of how a site was handled by the revision. */
export declare const SITE_STATES: readonly ["live", "augmented", "tombstoned", "purged"];
export type SiteState = (typeof SITE_STATES)[number];
/** Closed, ordered vocabulary of verdicts. */
export declare const REVISION_VERDICTS: readonly ["complete", "residual", "method-violation"];
export type RevisionVerdict = (typeof REVISION_VERDICTS)[number];
/** Closed, ordered vocabulary of reasons. */
export declare const REVISION_REASONS: readonly ["full-purge", "tombstone-coverage", "augmented-and-covered", "live-site", "augment-retains-claim", "no-source-to-augment", "replace-drops-provenance"];
export type RevisionReason = (typeof REVISION_REASONS)[number];
/**
 * R282: the two real axes of this gate's decision tree, declared ablatable so each decision's
 * marginal contribution is measurable. `coverage` removes the derived-site residual check;
 * `method` removes the correct-source provenance check. Verified by the Python reader.
 */
export declare const REVISION_ABLATABLE: readonly ["coverage", "method"];
export type RevisionAblatable = (typeof REVISION_ABLATABLE)[number];
export type RevisionSite = {
    readonly id: string;
    readonly kind: SiteKind;
    readonly state: SiteState;
};
/** A single requested ablation: re-run the ladder with one axis neutralised. */
export type RevisionAblation = {
    readonly id: string;
    readonly removedSignal: RevisionAblatable;
};
/** The bound reading of one ablation, compared field by field with the Python reader and manifest. */
export type RevisionAblationReading = {
    readonly id: string;
    readonly removedSignal: RevisionAblatable;
    readonly beforeVerdict: RevisionVerdict;
    readonly afterVerdict: RevisionVerdict;
    readonly changed: boolean;
};
export type RevisionInput = {
    readonly id: string;
    readonly intent: RevisionIntent;
    readonly sites: readonly RevisionSite[];
    readonly ablations?: readonly RevisionAblation[];
};
export type RevisionIntegrity = {
    readonly id: string;
    readonly intent: RevisionIntent;
    readonly verdict: RevisionVerdict;
    readonly reason: RevisionReason;
    readonly siteCount: number;
    readonly liveSites: number;
    readonly augmentedSites: number;
    readonly tombstonedSites: number;
    readonly purgedSites: number;
    /** Sites that still carry the pre-revision value: live for both intents, augmented for a retract. */
    readonly residualSites: number;
    readonly hasSource: boolean;
    /** R282: each declared ablation's before/after verdict and whether it flipped. */
    readonly ablations: readonly RevisionAblationReading[];
};
/**
 * Audit a revision's integrity across every derived site.
 *
 * Priority order: residual (an old value still surfaces) beats method, method beats completion. A full purge is a
 * complete retract; a tombstone-covered retract is complete; a correct is complete only when the source was augmented
 * and no derived site is still live. Declared ablations re-run the same ladder with one axis neutralised and report
 * whether the verdict flipped — that is each axis's measurable contribution.
 */
export declare function revisionIntegrity(input: RevisionInput): RevisionIntegrity;
//# sourceMappingURL=revision-integrity.d.ts.map
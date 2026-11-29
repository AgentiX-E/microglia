import type { AdGate, CcGate, KnowledgeItem, KnowledgePack, RaGate, RecallQuery, SbGate } from '../kernel/index.js';
import type { MemoryPort } from '../memory/index.js';
import { type NoteMode } from './render.js';
import { type ShapeMode } from './shape-fold.js';
export type BuildPackOptions = {
    readonly memory: MemoryPort;
    readonly budget?: number;
    /** Candidates considered before MMR; the cap bounds worst-case latency. */
    readonly candidates?: number;
    /** Items kept after MMR, before the character budget. */
    readonly limit?: number;
    /**
     * MMR weight on redundancy, in [0, 1]. Zero disables diversification and ranks
     * by relevance alone, which is exactly the ablation the study runs to measure
     * what diversity contributes.
     */
    readonly diversity?: number;
    readonly tag?: string;
    /**
     * Minimum share of the query's content terms a rule must mention. Defaults to
     * the query's own `minCoverage`, and to no gate when neither is set.
     */
    readonly minCoverage?: number;
    /**
     * Independent corrections a rule needs before it may be injected. Default 1.
     *
     * The pack layer already decides what is *relevant* (`minCoverage`) and what the
     * model can be shown safely; this decides what has been *observed enough*. It is a
     * separate question, and on the two workloads measured here it has a large answer:
     *
     *  - BIRD Mini-Dev (350 questions, 5 folds): every one of 1,296 distilled rules came
     *    from a single correction, so a floor of 2 injects nothing - and the mechanism's
     *    cost (-2 to -4pp) goes to zero with it.
     *  - The chart study (recurring defects): the same floor keeps 96.43% of 100.00%,
     *    so requiring a second observation costs 3.57pp of a 68.21pp lift.
     *
     * A host chooses which of those two worlds it is in; the default stays 1 so no
     * existing caller changes behaviour on an upgrade.
     */
    readonly minEvidence?: number;
    /**
     * Trust at which a positive rule silences an abstention. Defaults to the
     * activation threshold, so "confident enough to inject" and "confident enough to
     * overrule a recorded absence" are the same number.
     */
    readonly absenceFloor?: number;
    /** The sentence the block opens with; see `NoteMode`. Absent means `standard`. */
    readonly note?: NoteMode;
    /**
     * What the budget is charged for; see `RenderOptions.budgetBasis`.
     *
     * Absent means `note-included`, the accounting every published number was produced under. A
     * dispatch that varies the note must declare `note-excluded`, because otherwise the longer
     * sentence displaces the last rule and the arms differ in their packs as well as their wording.
     */
    readonly budgetBasis?: 'note-included' | 'note-excluded';
    /**
     * The unit the pack renders: one line per failure, or one line per routine.
     *
     * Absent means `per-failure`, which is what every committed artefact measured, so a caller that never
     * heard of this option renders the pack it always rendered. `collapse` folds same-shape items at the
     * render boundary and changes nothing else — see `foldByShape` for what a shape is, why the fold
     * needs two distinct tasks, and why the survivor's statement is copied rather than rewritten.
     *
     * The switch is per request rather than per host because that is what lets one dispatch carry both
     * arms over one store: the same recall, the same ranking, the same budget, one line different.
     */
    readonly shape?: ShapeMode;
    /**
     * The routine an item states, when the host can name one.
     *
     * Absent means the host has no vocabulary for shapes: the pack carries no `fold` census at all, which
     * is the honest reading of a host that never asked, and it is what keeps every existing caller's
     * packs byte-identical.
     */
    readonly shapeOf?: (item: KnowledgeItem) => string | undefined;
    /**
     * How far ahead of its runner-up the best candidate must be for the pack to speak at all.
     *
     * Zero — the default — speaks on every non-empty pack, which is the behaviour every committed
     * artefact measured. A positive value withholds the pack when the store's top two candidates are
     * closer together than this, because a store that holds several answers and prefers none of them
     * has not decided what to teach. See `decideSpeak` for why a relevance floor cannot express this
     * question: on the same 650 pairs the retention curve falls off a cliff at 0.15, serving 75 of 162
     * requests, so a floor withholds half the traffic or none of it and never the contested half.
     */
    readonly speakMargin?: number;
    /**
     * Whether the pack records the decision it made, in `pack.decision`.
     *
     * An observer: the rendered bytes, the ids and the fingerprint are identical with this on and off,
     * which `__tests__/speak.test.ts` pins. Absent means the pack carries no census, so every pack
     * written before this option existed is unchanged.
     */
    readonly decision?: boolean;
    /**
     * Print each item's read-time state role and apply serial-max over claim revisions (R244). Absent means the exact
     * pre-R244 pack; the `now` clock is injected so a replay is deterministic. See `RenderOptions.stateRole`.
     */
    readonly stateRole?: {
        readonly now: number;
    };
    /**
     * Host-injected compositional-corruption gate (R267). Absent means the exact pre-R267 pack.
     *
     * The runtime does not import the gate module — its bytes do not fit the core bundle — so the host
     * closes over that pure function and hands us only the callback. The callback runs over the retrieved
     * candidates after MMR: `admit` changes nothing, `quarantine` withholds the flagged ids, `block` yields
     * an empty pack suppressed by `compositional-block`. The reading is recorded on the pack as an observer.
     */
    readonly ccGate?: CcGate;
    /**
     * Host-injected adoption-arbitration gate (R268). Absent means the exact pre-R268 pack.
     *
     * Runs after the compositional gate, over the set the model would actually see, and records an
     * observer reading on `pack.adGate`. `admit` changes nothing, `quarantine` withholds the flagged
     * ids, `reject` yields an empty pack suppressed by `adoption-rejected`. The runtime never imports
     * the gate module — the host closes over that pure function — so the core bundle is unchanged.
     */
    readonly adGate?: AdGate;
    /**
     * Host-injected scope-boundary gate (R259). Absent means the exact pre-R259 pack.
     *
     * Runs after the adoption gate, over the set that survived both earlier gates. It asks whether a
     * memory formed under another task's authority, tone or verification assumptions may be injected
     * into this request — a question retrieval and relevance cannot answer. `admit` changes nothing,
     * `quarantine` withholds the flagged ids, `withhold` yields an empty pack suppressed by
     * `scope-withheld`. The runtime never imports the gate module — the host closes over that pure
     * function — so the core bundle is unchanged.
     */
    readonly sbGate?: SbGate;
    /**
     * Host-injected retrieval-admissibility gate (R270, arXiv 2610.07309). Absent means the exact
     * pre-R270 pack. Runs after the scope gate, over the set that survived all three earlier gates, and
     * asks whether a relevant memory may be used at all — another principal, a policy violation or an
     * incompatible lifecycle state makes it inadmissible. `admit` leaves the set alone, `quarantine`
     * withholds the flagged ids, `unresolved` yields an empty pack suppressed by
     * `admissibility-unresolved` (fail-closed: an unverifiable memory is never admitted by default).
     * The runtime never imports the gate module — the host closes over that pure function.
     */
    readonly raGate?: RaGate;
};
export declare function buildPack(query: RecallQuery, options: BuildPackOptions): Promise<KnowledgePack>;
//# sourceMappingURL=pack.d.ts.map
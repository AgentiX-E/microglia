import type { AdGate, ApGate, BsGate, CcGate, CuGate, EvGate, FmrGate, GgGate, KnowledgeItem, KnowledgePack, OcGate, RaGate, RecallQuery, SbGate, TvGate, RiGate, CfGate, DtGate, SgGate, SpGate, CpGate, CfrGate, SrGate, AlGate, CaGate, EgGate } from '../kernel/index.js';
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
    /**
     * Host-injected multi-principal governance gate (R271, arXiv 2606.18829). Absent means the exact
     * pre-R271 pack. Runs after the admissibility gate, over the set that survived all four earlier gates,
     * and asks whether a shared-pool memory may be used by this requester at all: an unauthorized record,
     * a scope-policy violation or a memory retained past a deletion request is ungoverned even if every
     * earlier gate admitted it. `admit` leaves the set alone, `quarantine` withholds the flagged ids,
     * `unresolved` yields an empty pack suppressed by `governance-unresolved` (fail-closed: an
     * unverifiable authorization is never granted by default). The reading — including the multiplicative
     * governance score — is recorded on `pack.ggGate` as an observer. The runtime never imports the gate
     * module — the host closes over that pure function — so the core bundle is unchanged.
     */
    readonly ggGate?: GgGate;
    /**
     * Host-injected counterfactual utility gate (R272, arXiv 2611.15600 / 2605.06527). Absent means the
     * exact pre-R272 pack. Runs after the governance gate, over the set that survived all five earlier
     * gates, and asks whether a memory has positive marginal decision utility in the present state: a
     * stale or verbatim-replayed experience can carry negative utility (negative transfer) even when
     * admissible and governed. `admit` leaves the set alone, `quarantine` withholds the flagged
     * detrimental ids (neutral memories are retained - utility is sparse), `unresolved` yields an empty
     * pack suppressed by `utility-unresolved` (fail-closed: an unmeasured or stale credit is never
     * trusted by default). The reading is recorded on `pack.cuGate` as an observer. The runtime never
     * imports the gate module - the host closes over that pure function - so the core bundle is unchanged.
     */
    readonly cuGate?: CuGate;
    /**
     * Budgeted selection gate (R273), called after the counterfactual utility gate over its survivors.
     * `admit` keeps only the ids in `selectedIds` (unselected ids are withheld), `quarantine` withholds
     * the flagged ids, `unresolved` yields an empty pack suppressed by `budget-unresolved` (fail-closed).
     * The reading is recorded on `pack.bsGate` as an observer. The runtime never imports the gate module.
     */
    readonly bsGate?: BsGate;
    /**
     * Evidence-provenance gate (R274), called after the budgeted selection gate over its survivors.
     * `admit` leaves the set alone, `withdraw` withholds the flagged (contradicted or revoked) ids,
     * `unresolved` yields an empty pack suppressed by `evidence-unresolved` (fail-closed). The reading
     * is recorded on `pack.evGate` as an observer. The runtime never imports the gate module.
     */
    readonly evGate?: EvGate;
    /**
     * Applicability gate (R275), called after the evidence-provenance gate over its survivors.
     * `admit` leaves the set alone, `withdraw` withholds the flagged (inapplicable or trapped) ids,
     * `unresolved` yields an empty pack suppressed by `applicability-unresolved` (fail-closed). The
     * reading is recorded on `pack.apGate` as an observer. The runtime never imports the gate module.
     */
    readonly apGate?: ApGate;
    /**
     * Obsolete-competition gate (R277), called after the applicability gate over its survivors.
     * `admit` leaves the set alone, `retire` withholds the flagged (superseded competitor) ids.
     * The pure function is deterministic and binary, so there is no `unresolved` rung and no named
     * silence: a retired set that empties the pack is decided by `decideSpeak`, never by this gate.
     * The reading is recorded on `pack.ocGate` as an observer. The runtime never imports the gate
     * module; the host closes over the pure `obsoleteCompetition` function.
     */
    readonly ocGate?: OcGate;
    /**
     * False-memory-resistance gate (R278), called after the obsolete-competition gate over its survivors.
     * `admit`/`reweight` leave the ids alone (`reweight` is recorded for the host to down-weight),
     * `reject` withholds the flagged (assistant-invented, unconfirmed) ids. The pure function is
     * deterministic and total, so there is no `unresolved` rung and no named silence: a pack emptied
     * by rejection is decided by `decideSpeak`. The reading is recorded on `pack.fmrGate` as an observer.
     * The runtime never imports the gate module; the host closes over the pure `falseMemoryResistance`
     * function and its per-candidate origin/confirmation/corroboration metadata.
     */
    readonly fmrGate?: FmrGate;
    /**
     * Temporal-validity gate (R280), called after the false-memory-resistance gate over its survivors.
     * `admit`/`reweight` leave the ids alone (`reweight` is recorded for the host to down-weight),
     * `reject` withholds the flagged (expired-and-adopted) ids. The pure function is deterministic and
     * total, so there is no `unresolved` rung and no named silence: a pack emptied by rejection is
     * decided by `decideSpeak`. The reading is recorded on `pack.tvGate` as an observer. The runtime
     * never imports the gate module; the host closes over the pure `temporalValidity` function and its
     * per-memory intent/expiry/adoption metadata.
     */
    readonly tvGate?: TvGate;
    /**
     * Thirteenth gate (R281): revision integrity over the survivors. A claim can be retracted or
     * corrected at its source yet still surface through a derived site that was never tombstoned
     * (Bemula 2610.18052: delete one of seven copies, four still answer). `admit`/`reweight` keep the
     * ids (`reweight` lets the host down-weight a correction that dropped provenance), `reject` withholds
     * the flagged residual ids. Deterministic and total, so there is no `unresolved` rung and no named
     * silence. The reading is recorded on `pack.riGate` as an observer. The host closes over the pure
     * `revisionIntegrity` function and its per-claim revision ledger.
     */
    readonly riGate?: RiGate;
    /**
     * Fourteenth gate (R283): consolidation fidelity over the survivors. An abstraction can be built from a useful
     * episode yet drift from it — asserting what no source licensed, or dropping a source precondition so the rule
     * over-generalises (arXiv 2605.12978: consolidating ground-truth for ten rounds makes GPT-5.4 fail 54% of
     * already-solved ARC-AGI; arXiv 2609.05441: a correct value is acted on only 55% of the time). `admit` keeps the
     * ids, `reweight` lets the host narrow a rule that lost a precondition, `reject` withholds the drifted ids.
     * Deterministic and total, so there is no `unresolved` rung and no named silence. The reading is recorded on
     * `pack.cfGate` as an observer. The host closes over the pure `consolidationFidelity` function and each item's
     * source-episode ledger; absent means no call, no field and a byte-identical pack.
     */
    readonly cfGate?: CfGate;
    /**
     * Fifteenth gate (R284): dependency tether over the survivors. A cached verdict can outlive every reason that
     * licensed it — the revocation of an upstream object version is non-local and never shares the retrieval
     * window with the verdict (arXiv 2610.25123: 62% unsafe on a fact memory, 0.3% with tethering). This gate
     * withdraws a verdict whose derivation chain is failed or superseded anywhere in the store (`withdraw`),
     * keeps a verdict whose provenance was not captured for the host to narrow (`recheck`), and keeps a fully
     * current verdict (`trust`). Deterministic and total, so no `unresolved` rung and no named silence. The
     * reading is recorded on `pack.dtGate` as an observer; the host closes over the pure `dependencyTether`
     * function and its per-item derivation ledger; absent means no call, no field and a byte-identical pack.
     */
    readonly dtGate?: DtGate;
    /**
     * R285 schema-drift gate, injected after dtGate. Answers whether the retrieved experience was written
     * against the still-live interface; `withhold` drops every id (stale experience is worse than none),
     * `reweight` keeps only the read-back-verified survivors and records them for host down-weighting,
     * `admit` keeps every id. Deterministic and total, so no `unresolved` rung and no named silence. The
     * reading is recorded on `pack.sgGate`; the host closes over the pure `schemaDrift` function and its
     * experience ledger/remedies; absent means no call, no field and a byte-identical pack.
     */
    readonly sgGate?: SgGate;
    /**
     * R286 stability-plasticity gate, injected after sgGate. Answers how a challenged memory should be
     * treated: `preserve` keeps every id; `reweight` keeps every id and records down-weights for a strong
     * out-of-window challenge; `overwrite` withholds ids a strong in-window challenge rewrote; `uncertain`
     * withholds ids from an unreliable, uncorroborated source. Deterministic and total, so no `unresolved`
     * rung and no named silence. The reading is recorded on `pack.spGate`; the host closes over the pure
     * `stabilityPlasticity` function and its challenge ledger; absent means no call, no field and a
     * byte-identical pack.
     */
    readonly spGate?: SpGate;
    /**
     * R287 context-pollution gate, injected after spGate. Answers how much of the context about to be
     * injected is live task versus accumulated history: `admit` keeps every id; `trim` keeps only live
     * turns and lessons (the host's `keptIds`); `memoryless` withholds everything on a short-input/
     * long-output task whose logs dominate (MemoryBench, arXiv 2510.17281). Deterministic and total, so
     * no `unresolved` rung and no named silence. The reading is recorded on `pack.cpGate`; the host
     * closes over the pure `contextPollution` function and its provenance ledger; absent means no call,
     * no field and a byte-identical pack.
     */
    readonly cpGate?: CpGate;
    /**
     * R288 critical-fact routing gate, injected after cpGate. Answers which facts must stay visible
     * because query-conditioned retrieval cannot surface them: `stay-resident` keeps the far bridged
     * facts promoted to resident state; `stay-retrievable` keeps facts reachable by relevance; `drop`
     * discards unnecessary facts; `overflow` keeps only the facts that fit the resident budget and
     * withholds the rest. Deterministic and total, so no `unresolved` rung and no named silence. The
     * reading is recorded on `pack.cfrGate`; the host closes over the pure `criticalFactRouting`
     * function and its routing ledger; absent means no call, no field and a byte-identical pack.
     */
    readonly cfrGate?: CfrGate;
    /**
     * R289 stale-revocation gate, injected after cfrGate. The host closes over the pure
     * `staleRevocation` function and each item's revocation ledger (key / serial / disposition) plus
     * one evidence item, withholding a superseded value that was never actually withdrawn and every
     * candidate when no current value can be trusted (TEPA, arXiv 2608.07429; STALE, arXiv 2605.06527).
     * Deterministic and total: no `unresolved` rung introduced here, no named silence. The reading is
     * recorded on `pack.srGate`; absent means no call, no field and a byte-identical pack.
     */
    readonly srGate?: SrGate;
    /**
     * R290: the abstraction-lifecycle gate runs after stale revocation. The host closes over the
     * deterministic `abstractionLifecycle` function and each item's kind/utility ledger, withholding
     * ephemeral (unproven) and discard (harmful) guidance while keeping event records and proven rules
     * (Anti-Persistence, arXiv 2610.27406). Deterministic and total: no `unresolved` rung, no named
     * silence. The reading is on `pack.alGate`; absent means no call and a byte-identical pack.
     */
    readonly alGate?: AlGate;
    /**
     * R291: the consistency-admission gate runs after abstraction lifecycle. The host closes over the
     * deterministic `consistencyAdmission` function and each item's source-support evidence, withholding
     * facts that are contradicted by or insufficiently supported by their source context (ConsistencyGate,
     * arXiv 2607.22962) — the last of the four question-8 properties (factual support) to be wired.
     * Deterministic and total: no `unresolved` rung, no named silence. The reading is on `pack.caGate`;
     * absent means no call and a byte-identical pack.
     */
    readonly caGate?: CaGate;
    /**
     * R292: the experience gate runs after consistency admission. The host closes over the deterministic
     * `experienceGate` meta-combiner and each survivor's stage ledger, composing the dispositions the
     * certified criteria already reached into one executable decision (admit/reweight keep the set;
     * abstain/reject withhold it). This activates the composed judgement of sources never wired on their
     * own — view-consistency, memory-confidence, memory-gain-ledger, state-role, competition-domain.
     * Deterministic and total: no new named silence; a set emptied by withdrawal is decided by
     * `decideSpeak`. The reading is on `pack.egGate`; absent means no call and a byte-identical pack.
     */
    readonly egGate?: EgGate;
};
export declare function buildPack(query: RecallQuery, options: BuildPackOptions): Promise<KnowledgePack>;
//# sourceMappingURL=pack.d.ts.map
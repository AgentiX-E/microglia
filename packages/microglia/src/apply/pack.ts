/**
 * Pack construction: retrieve, diversify, bound.
 *
 * MMR runs before the budget is applied, not after. Budgeting first would let
 * three paraphrases of one rule consume the room that a second, distinct rule
 * needed — the same failure mode as a top-k retrieval with no diversity.
 */
import { defaultPolicy, mmrSelect, queryCoverage, recallText } from '../protocol/index.js';
import type {
  AdGate,
  AdGateReading,
  ApGate,
  ApGateReading,
  BsGate,
  BsGateReading,
  CcGate,
  CcGateReading,
  CuGate,
  CuGateReading,
  EvGate,
  EvGateReading,
  FmrGate,
  FmrGateReading,
  GgGate,
  GgGateReading,
  KnowledgeItem,
  KnowledgePack,
  OcGate,
  OcGateReading,
  RaGate,
  RaGateReading,
  RecallQuery,
  SbGate,
  SbGateReading,
  TvGate,
  TvGateReading,
  RiGate,
  RiGateReading,
  CfGate,
  CfGateReading,
  DtGate,
  DtGateReading,
  SgGate,
  SgGateReading,
  SpGate,
  SpGateReading,
  CpGate,
  CpGateReading,
  CfrGate,
  CfrGateReading,
  SrGate,
  SrGateReading,
  AlGate,
  AlGateReading,
  CaGate,
  CaGateReading,
  EgGate,
  EgGateReading,
  ProposerGate,
} from '../protocol/index.js';
import type { MemoryPort } from '../memory/index.js';
import { SERVING_DEFAULTS } from '../memory/serving.js';
import { emptyPack, makePack, type NoteMode } from './render.js';
import { proposerGateReadingOf } from './proposer-value.js';
import { foldByShape, type ShapeFold, type ShapeMode } from './shape-fold.js';
import { decideSpeak, suppressionOf } from './speak.js';
import { signatureGate, type SignatureGateOptions } from './signature.js';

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
  readonly stateRole?: { readonly now: number };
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
  /**
   * R301: the proposer gate, asked after the experience gate and before the decision to speak.
   *
   * It answers a question no gate above asks: not "should this claim be served" but "is this set worth
   * proposing at all". `proposerValue` already computes it as a pure ladder over the candidate count, the
   * fragmentation the deterministic fold left, the witness share, the chained share and the price of the
   * paid arm — every one of which the host has and the runtime does not. So the host closes over the
   * certified function and says which of the four verdicts withholds: `abstain` and `reject` empty the
   * set, `admit` and `reweight` keep it.
   *
   * A filter and not a fail-closed gate, for the reason the experience gate is one: a set emptied by a
   * withdrawal is decided by `decideSpeak`, which already names five silences, and a sixth name for a
   * decision the reading already records would be vocabulary without a reader. Absent means no call and
   * a byte-identical pack.
   */
  readonly proposer?: ProposerGate;
  /**
   * R297: the signature gate, asked before diversification and therefore before every other gate.
   *
   * The twenty-three gates above all read the set the model would see and decide what to withhold from
   * it; this one decides whether a claim applies at all. A claim's premise is derived from its own scope
   * (`signatureOf`), and the query's declaration is what it is checked against - so what the option
   * carries is how much premise to require, not a callback. `minFacets: 2` is "the task name is not a
   * condition"; `features` is how a host names something the scope schema does not have.
   *
   * Absent means no call, no field, byte-identical to the pre-R297 pack. That default is deliberate: the
   * check is fail-closed, so a host whose queries declare no scope gets an empty pack rather than a
   * wrong one, and no existing caller may be handed that behaviour by an upgrade.
   */
  readonly signature?: SignatureGateOptions;
};

export async function buildPack(
  query: RecallQuery,
  options: BuildPackOptions,
): Promise<KnowledgePack> {
  const budget = options.budget ?? query.budget ?? 1200;
  // R236. The default is the manifest's line budget rather than a literal: the block the evaluation measured spends
  // eight lines, and a product that spends another number is a product the published number does not describe.
  const limit = options.limit ?? query.limit ?? SERVING_DEFAULTS.blockLines;
  const hits = await options.memory.search({
    ...query,
    limit: options.candidates ?? Math.max(limit * 3, 12),
  });

  // A scope match is not a topical match: a store returns every active rule in the
  // question's scope, including rules that share none of its words. Ranking those
  // last is not enough — they are still injected, still paid for in tokens, and
  // measured to move nothing. The coverage floor turns a weak match into no match.
  const floor = options.minCoverage ?? query.minCoverage ?? 0;
  const byRelevance =
    floor <= 0
      ? hits
      : hits.filter((hit) => queryCoverage(query.text, recallText(hit.item)) >= floor);
  // Corroboration is a different question from relevance, and it is asked before MMR:
  // a rule with one observation should not occupy a slot that a corroborated rule
  // could have filled.
  const minEvidence = Math.max(1, Math.trunc(options.minEvidence ?? query.minEvidence ?? 1));
  const eligible =
    minEvidence <= 1
      ? byRelevance
      : byRelevance.filter((hit) => hit.item.evidence.length >= minEvidence);

  // R297 — the signature gate runs before diversification, because a claim that does not apply must not
  // take a slot from one that does. A premise is derived from the claim's own scope, so this is the only
  // gate in the chain the runtime evaluates itself rather than through a host callback. Absent means no
  // call, no field, and the exact pre-R297 selection.
  const signed =
    options.signature === undefined
      ? undefined
      : signatureGate(
          eligible.map((hit) => ({ id: hit.item.id, scope: hit.item.scope })),
          {
            task: query.task,
            ...(query.scope === undefined ? {} : { scope: query.scope }),
            ...(options.signature.features === undefined
              ? {}
              : { features: options.signature.features }),
          },
          options.signature.minFacets === undefined
            ? {}
            : { minFacets: options.signature.minFacets },
        );
  const signedKeep = signed === undefined ? undefined : new Set(signed.keptIds);
  const preselected =
    signedKeep === undefined ? eligible : eligible.filter((hit) => signedKeep.has(hit.item.id));

  const selected = mmrSelect<KnowledgeItem>(
    preselected.map((hit) => ({ item: hit.item, relevance: hit.score, text: recallText(hit.item) })),
    limit,
    1 - Math.min(1, Math.max(0, options.diversity ?? 0.25)),
  );

  // R267 — the compositional gate is a host-injected callback over the retrieved set. It runs after
  // MMR (the set the model would actually see) and records an observer reading on the pack. Absent
  // means no call, no field, byte-identical to the pre-R267 pack. `admit` leaves the selected set
  // untouched; `quarantine` withholds the flagged ids; `block` forces an empty, suppressed pack.
  const cc = options.ccGate?.({
    items: selected.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const flagged = cc && cc.verdict !== 'admit' ? new Set(cc.flaggedIds) : undefined;
  const afterCc = !flagged ? selected : selected.filter((item) => !flagged.has(item.id));
  const ccBlocked = cc?.verdict === 'block';
  const ccReading: CcGateReading | undefined = cc && {
    ...cc,
    candidates: selected.length,
    withheld: selected.length - afterCc.length,
  };

  // R268 — the adoption gate runs after the compositional gate, over the set that survived it. It
  // asks a question neither retrieval nor `decideSpeak` asks: does the set agree with the request it
  // was recalled for? Absent means no call, no field, byte-identical. `admit` leaves the set alone,
  // `quarantine` withholds the flagged ids, `reject` forces an empty, suppressed pack. The host may
  // declare its authority vocabulary, outbound markers and ground-truth slots; the gate refuses a
  // malformed declaration rather than silently admitting.
  const ad = options.adGate?.({
    items: afterCc.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const adFlagged = ad && ad.verdict !== 'admit' ? new Set(ad.flaggedIds) : undefined;
  const kept = !adFlagged ? afterCc : afterCc.filter((item) => !adFlagged.has(item.id));
  const adRejected = ad?.verdict === 'reject';
  const adReading: AdGateReading | undefined = ad && {
    ...ad,
    candidates: afterCc.length,
    withheld: afterCc.length - kept.length,
  };

  // R259 — the scope gate runs after the adoption gate, over the set that survived both earlier gates.
  // It asks whether a memory formed under another task's authority, tone or verification assumptions
  // may be injected here. Absent means no call, no field, byte-identical. `admit` leaves the set alone,
  // `quarantine` withholds the flagged ids, `withhold` forces an empty, suppressed pack.
  const sb = options.sbGate?.({
    items: kept.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const sbFlagged = sb && sb.verdict !== 'admit' ? new Set(sb.flaggedIds) : undefined;
  const finalKept = !sbFlagged ? kept : kept.filter((item) => !sbFlagged.has(item.id));
  const sbWithheld = sb?.verdict === 'withhold';
  const sbReading: SbGateReading | undefined = sb && {
    ...sb,
    candidates: kept.length,
    withheld: kept.length - finalKept.length,
  };

  // R270 — the retrieval-admissibility gate runs after the scope gate, over the set that survived all
  // three earlier gates. It asks whether a relevant memory may be used at all: a memory formed under
  // another principal, against policy, or in an incompatible lifecycle state is inadmissible even if
  // retrieval ranked it first. Absent means no call, no field, byte-identical. `admit` leaves the set
  // alone, `quarantine` withholds the flagged ids, `unresolved` forces an empty, suppressed pack —
  // fail-closed, because an unverifiable memory is never admitted by default.
  const ra = options.raGate?.({
    items: finalKept.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const raFlagged = ra && ra.verdict !== 'admit' ? new Set(ra.flaggedIds) : undefined;
  const afterRa = !raFlagged ? finalKept : finalKept.filter((item) => !raFlagged.has(item.id));
  const raUnresolved = ra?.verdict === 'unresolved';
  const raReading: RaGateReading | undefined = ra && {
    ...ra,
    candidates: finalKept.length,
    withheld: finalKept.length - afterRa.length,
  };

  // R271 — the governance gate runs after the admissibility gate, over the set that survived all four
  // earlier gates. It asks whether a shared-pool memory may be used by this requester at all: an
  // unauthorized record, a scope-policy violation or a memory retained past a deletion request is
  // ungoverned even if retrieval ranked it first and every earlier gate admitted it. Absent means no
  // call, no field, byte-identical. `admit` leaves the set alone, `quarantine` withholds the flagged
  // ids, `unresolved` forces an empty, suppressed pack — fail-closed, because an unverifiable
  // authorization is never granted by default. The host closes over the pure governance function.
  const gg = options.ggGate?.({
    items: afterRa.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
    requester: query.task,
  });
  const ggFlagged = gg && gg.verdict !== 'admit' ? new Set(gg.flaggedIds) : undefined;
  const afterGg = !ggFlagged ? afterRa : afterRa.filter((item) => !ggFlagged.has(item.id));
  const ggUnresolved = gg?.verdict === 'unresolved';
  const ggReading: GgGateReading | undefined = gg && {
    ...gg,
    candidates: afterRa.length,
    withheld: afterRa.length - afterGg.length,
  };

  // R272 — the counterfactual utility gate runs after the governance gate, over the set that survived
  // all five earlier gates. It asks whether a memory still has positive marginal decision utility in
  // the present state: a stale (STALE implicit conflict) or verbatim-replayed (MemHarness) experience
  // can hurt even when admissible and governed. Absent means no call, no field, byte-identical. `admit`
  // leaves the set alone, `quarantine` withholds the flagged detrimental ids (neutral is retained,
  // because utility is sparse and most memories have no measurable effect), `unresolved` forces an
  // empty, suppressed pack - fail-closed, because an unmeasured or stale credit is never trusted. The
  // host closes over the pure counterfactual utility function.
  const cu = options.cuGate?.({
    items: afterGg.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const cuFlagged = cu && cu.verdict !== 'admit' ? new Set(cu.flaggedIds) : undefined;
  const afterCu = !cuFlagged ? afterGg : afterGg.filter((item) => !cuFlagged.has(item.id));
  const cuUnresolved = cu?.verdict === 'unresolved';
  const cuReading: CuGateReading | undefined = cu && {
    ...cu,
    candidates: afterGg.length,
    withheld: afterGg.length - afterCu.length,
  };

  // Seventh gate (R273): budgeted selection over the survivors. The pure gate expresses its selected
  // whitelist as `flaggedIds = every id not selected`, so the runtime filters by flaggedIds exactly as
  // it does for every earlier gate - no second selection logic lives here. `admit` with an empty flag
  // list is byte-identical, `quarantine` withholds the flagged ids, `unresolved` forces an empty
  // suppressed pack - fail-closed. Absent means no call, no field, byte-identical. The host closes over
  // the pure budgeted selection function.
  const bs = options.bsGate?.({
    items: afterCu.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const bsFlagged = bs ? new Set(bs.flaggedIds) : undefined;
  const afterBs = !bsFlagged ? afterCu : afterCu.filter((item) => !bsFlagged.has(item.id));
  const bsUnresolved = bs?.verdict === 'unresolved';
  const bsReading: BsGateReading | undefined = bs && {
    ...bs,
    candidates: afterCu.length,
    withheld: afterCu.length - afterBs.length,
  };

  // Eighth gate (R274): evidence provenance over the survivors. A lesson can pass every earlier gate
  // and still be wrong - distilled from a trajectory the model never sees (WikiTrace 2611.14320), or
  // resting on a version revoked since write time (Tether 2610.25123). `admit` is byte-identical,
  // `withdraw` withholds the flagged ids, `unresolved` forces an empty suppressed pack - fail-closed.
  // As with every earlier gate the runtime filters by flaggedIds only; the host closes over the pure
  // evidence-provenance function because those bytes do not fit the core bundle.
  const ev = options.evGate?.({
    items: afterBs.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const evFlagged = ev ? new Set(ev.flaggedIds) : undefined;
  const afterEv = !evFlagged ? afterBs : afterBs.filter((item) => !evFlagged.has(item.id));
  const evUnresolved = ev?.verdict === 'unresolved';
  const evReading: EvGateReading | undefined = ev && {
    ...ev,
    candidates: afterBs.length,
    withheld: afterBs.length - afterEv.length,
  };

  // Ninth gate (R275): post-retrieval applicability over the survivors. A memory with no grant and
  // correct provenance can still be a cognitive trap once the task conditions shift - faithfully
  // recorded and semantically relevant history anchors the model to a previous reasoning pattern
  // (Reasoning Fixation) or changes what it treats as true (Belief Distortion), MemTrapBench 2608.20202.
  // `admit` is byte-identical, `withdraw` withholds the flagged ids, `unresolved` forces an empty
  // suppressed pack - fail-closed. As with every earlier gate the runtime filters by flaggedIds only;
  // the host closes over the pure applicability function because those bytes do not fit the bundle.
  const ap = options.apGate?.({
    items: afterEv.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const apFlagged = ap ? new Set(ap.flaggedIds) : undefined;
  const afterAp = !apFlagged ? afterEv : afterEv.filter((item) => !apFlagged.has(item.id));
  const apUnresolved = ap?.verdict === 'unresolved';
  const apReading: ApGateReading | undefined = ap && {
    ...ap,
    candidates: afterEv.length,
    withheld: afterEv.length - afterAp.length,
  };

  // Tenth gate (R277): obsolete competition over the survivors. A fact can pass every earlier gate and
  // still be the *old* version of a fact the store has since revised — retrieving the newest statement
  // is not enough when a superseded competitor shares the same factKey (Obsolete Facts 2610.36308:
  // Qwen2.5 100%->44.6%, Qwen3-14B 100%->87.8%, all 50 harmful flips stale). `admit` is byte-identical,
  // `retire` withholds the flagged (superseded) ids. The host closes over the deterministic pure
  // function, which reads version metadata and never prose. Unlike the fail-closed gates it has no
  // `unresolved` rung: the pure function always decides, so a retired set that empties the pack is left
  // to `decideSpeak` and no new suppression label is introduced.
  const oc = options.ocGate?.({
    items: afterAp.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const ocFlagged = oc ? new Set(oc.flaggedIds) : undefined;
  const afterOc = !ocFlagged ? afterAp : afterAp.filter((item) => !ocFlagged.has(item.id));
  const ocReading: OcGateReading | undefined = oc && {
    ...oc,
    candidates: afterAp.length,
    withheld: afterAp.length - afterOc.length,
  };

  // Eleventh gate (R278): false-memory resistance over the survivors. A candidate can pass every
  // earlier gate and still be something the assistant invented and the user never confirmed — stored
  // as if the user had stated it, then retrieved as evidence for a claim the user never made
  // (HaluMem 2511.03506, EMNLP 2026: systems fabricate during extraction/update then propagate to QA;
  // MemOS Long 81.9% recall yet only 28.85% false-memory resistance). `admit`/`reweight` keep the ids
  // (`reweight` is observer-only for the host to down-weight), `reject` withholds the flagged ids.
  // The pure function is deterministic and total, so unlike the fail-closed gates it has no `unresolved`
  // rung: a pack emptied by rejection is left to `decideSpeak`, no new suppression label introduced.
  // The host closes over the per-candidate origin/confirmation/corroboration metadata.
  const fmr = options.fmrGate?.({
    items: afterOc.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const fmrFlagged = fmr ? new Set(fmr.flaggedIds) : undefined;
  const afterFmr = !fmrFlagged ? afterOc : afterOc.filter((item) => !fmrFlagged.has(item.id));
  const fmrReading: FmrGateReading | undefined = fmr && {
    ...fmr,
    candidates: afterOc.length,
    withheld: afterOc.length - afterFmr.length,
  };

  // Twelfth gate (R280): temporal validity over the survivors. An instruction expressed as temporary
  // can outlive its window, be mistaken for standing, and be adopted as a decision basis (STALE
  // 2605.06527: best model 55.2% overall, premise resistance 30%; TRACE 2609.33517: a recalled memory
  // can be true and relevant yet no longer safe to act on). `admit`/`reweight` keep the ids (`reweight`
  // is observer-only for the host to down-weight), `reject` withholds the flagged expired ids. The
  // pure function is deterministic and total, so unlike the fail-closed gates it has no `unresolved`
  // rung: a pack emptied by rejection is left to `decideSpeak`, no new suppression label introduced.
  // The host closes over the per-memory intent/expiry/adoption metadata.
  const tv = options.tvGate?.({
    items: afterFmr.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const tvFlagged = tv ? new Set(tv.flaggedIds) : undefined;
  const afterTv = !tvFlagged ? afterFmr : afterFmr.filter((item) => !tvFlagged.has(item.id));
  const tvReading: TvGateReading | undefined = tv && {
    ...tv,
    candidates: afterFmr.length,
    withheld: afterFmr.length - afterTv.length,
  };

  // Thirteenth gate (R281): revision integrity over the survivors. A retraction/correction that left a
  // live derived site still carries the pre-revision value and must not be injected as if the change had
  // propagated. `admit`/`reweight` keep the ids (`reweight` is observer-only for the host to down-weight
  // a claim whose source provenance was dropped), `reject` withholds the flagged residual ids. The pure
  // function is deterministic and total, so unlike the fail-closed gates it has no `unresolved` rung: a
  // pack emptied by rejection is left to `decideSpeak`, no new suppression label introduced. The host
  // closes over the per-claim intent/site-state ledger.
  const ri = options.riGate?.({
    items: afterTv.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const riFlagged = ri ? new Set(ri.flaggedIds) : undefined;
  const afterRi = !riFlagged ? afterTv : afterTv.filter((item) => !riFlagged.has(item.id));
  const riReading: RiGateReading | undefined = ri && {
    ...ri,
    candidates: afterTv.length,
    withheld: afterTv.length - afterRi.length,
  };

  // Fourteenth gate (R283): consolidation fidelity over the survivors. An abstraction built from a useful
  // episode can still drift from it — asserting what no source licensed, or dropping a source precondition so
  // the rule over-generalises (arXiv 2605.12978: ten consolidation rounds make GPT-5.4 fail 54% of already-solved
  // ARC-AGI; arXiv 2609.05441: a correct value is acted on only 55% of the time). `admit`/`reweight` keep the ids
  // (`reweight` is observer-only for the host to narrow a rule that lost a precondition), `reject` withholds the
  // drifted ids. Deterministic and total, so no `unresolved` rung and no named silence: a pack emptied by rejection
  // is left to `decideSpeak`. The host closes over the per-item source-episode ledger.
  const cf = options.cfGate?.({
    items: afterRi.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const cfFlagged = cf ? new Set(cf.flaggedIds) : undefined;
  const afterCf = !cfFlagged ? afterRi : afterRi.filter((item) => !cfFlagged.has(item.id));
  const cfReading: CfGateReading | undefined = cf && {
    ...cf,
    candidates: afterRi.length,
    withheld: afterRi.length - afterCf.length,
  };

  // Fifteenth gate (R284): dependency tether over the survivors. A verdict can outlive every reason that
  // licensed it, because the revocation of an upstream object version is non-local — it never shares the
  // retrieval window with the cached verdict (arXiv 2610.25123: 62% unsafe on a fact memory, Mem0 42%,
  // A-Mem 8.9%, Graphiti 8.7%; tethering cuts that to 0.3% with 37% fewer checks). `withdraw` withholds the
  // stale ids, `recheck` is observer-only for the host to narrow a verdict whose provenance was not captured,
  // `trust` keeps them. Deterministic and total, so no `unresolved` rung and no named silence: an empty pack
  // is left to `decideSpeak`. The host closes over the per-item derivation ledger.
  const dt = options.dtGate?.({
    items: afterCf.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const dtFlagged = dt ? new Set(dt.flaggedIds) : undefined;
  const afterDt = !dtFlagged ? afterCf : afterCf.filter((item) => !dtFlagged.has(item.id));
  const dtReading: DtGateReading | undefined = dt && {
    ...dt,
    candidates: afterCf.length,
    withheld: afterCf.length - afterDt.length,
  };

  // Sixteenth gate (R285): schema drift over the survivors. A silent tool change invalidates experience
  // written against the old interface; copying it is worse than no experience (Experience Rot, arXiv
  // 2611.20922). The host closes over the live schema, the per-item fingerprints and the run remedies;
  // the runtime sees only candidate ids/text. `withhold` drops every id, `reweight` drops the unverified
  // drifted ids and keeps the rest, `admit` keeps all. This is a filter, not a fail-closed gate: a set
  // emptied by withholding is decided by `decideSpeak`, no new named silence is introduced.
  const sg = options.sgGate?.({
    items: afterDt.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const sgKept = sg ? new Set(sg.keptIds) : undefined;
  const afterSg = !sgKept ? afterDt : afterDt.filter((item) => sgKept.has(item.id));
  const sgReading: SgGateReading | undefined = sg && {
    ...sg,
    candidates: afterDt.length,
    withheld: afterDt.length - afterSg.length,
  };

  // Seventeenth gate (R286): stability plasticity over the survivors. A single QA score hides wrong
  // updates, confusions and failures to forget (MemProbe, arXiv 2609.30558). The host closes over the
  // per-item challenge ledger; the runtime sees only candidate ids/text. `preserve` keeps all ids;
  // `reweight` keeps all ids and records down-weights for a strong out-of-window challenge; `overwrite`
  // withholds ids a strong in-window challenge rewrote; `uncertain` withholds ids from an unreliable,
  // uncorroborated source. This is a filter, not a fail-closed gate: a set emptied by withdrawal is
  // decided by `decideSpeak`, no new named silence is introduced.
  const sp = options.spGate?.({
    items: afterSg.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const spFlagged = sp ? new Set(sp.flaggedIds) : undefined;
  const afterSp = !spFlagged ? afterSg : afterSg.filter((item) => !spFlagged.has(item.id));
  const spReading: SpGateReading | undefined = sp && {
    ...sp,
    candidates: afterSg.length,
    withheld: afterSg.length - afterSp.length,
  };

  // Eighteenth gate (R287): context pollution over the survivors. Accumulated task/feedback logs
  // dilute the live task; on short-input/long-output tasks the memoryless backbone beats every
  // memory system (MemoryBench, arXiv 2510.17281). The host closes over the per-item provenance ledger
  // (kind + tokens) and the task's input/output/budget token counts; the runtime sees only candidate
  // ids/text. `admit` keeps all ids, `trim` keeps the host's `keptIds` (live turns and lessons),
  // `memoryless` withholds every id. This is a filter, not a fail-closed gate: a set emptied by a
  // withdrawal is decided by `decideSpeak`, no new named silence is introduced.
  const cp = options.cpGate?.({
    items: afterSp.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const cpKept = cp ? new Set(cp.keptIds) : undefined;
  const afterCp = !cpKept ? afterSp : afterSp.filter((item) => cpKept.has(item.id));
  const cpReading: CpGateReading | undefined = cp && {
    ...cp,
    candidates: afterSp.length,
    withheld: afterSp.length - afterCp.length,
  };

  // R288: the critical-fact routing gate runs after context pollution. It asks which facts must stay
  // visible because the query-conditioned retriever cannot surface them. The host closes over the pure
  // `criticalFactRouting` function and its routing ledger; keptIds are the resident blind spots plus
  // the retrievable facts, and everything else (unnecessary, over-budget blind spots) is withheld.
  const cfr = options.cfrGate?.({
    items: afterCp.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const cfrKept = cfr ? new Set(cfr.keptIds) : undefined;
  const afterCfr = !cfrKept ? afterCp : afterCp.filter((item) => cfrKept.has(item.id));
  const cfrReading: CfrGateReading | undefined = cfr && {
    ...cfr,
    candidates: afterCp.length,
    withheld: afterCp.length - afterCfr.length,
  };

  // R289: the stale-revocation gate runs after critical-fact routing. It asks whether a newer value
  // actually displaced the older ones it meets: a stale item still active is the measured harm
  // (TEPA, arXiv 2608.07429: append-only 0.210 vs revocable 0.950, below the 0.309 no-memory baseline).
  // The host closes over the pure `staleRevocation` function and its revocation ledger; keptIds are
  // every survivor minus the exposed stale ids, and empty when no current value can be trusted.
  // This is a filter, not a fail-closed gate: a set emptied by withdrawal is decided by `decideSpeak`.
  const sr = options.srGate?.({
    items: afterCfr.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const srKept = sr ? new Set(sr.keptIds) : undefined;
  const afterSr = !srKept ? afterCfr : afterCfr.filter((item) => srKept.has(item.id));
  const srReading: SrGateReading | undefined = sr && {
    ...sr,
    candidates: afterCfr.length,
    withheld: afterCfr.length - afterSr.length,
  };

  // R290: the abstraction-lifecycle gate runs after stale revocation. Anti-Persistence (arXiv 2610.27406)
  // accumulates event records but treats inferred guidance as temporary unless outcomes license it. The
  // host closes over the pure `abstractionLifecycle` function and its per-item kind/utility ledger; keptIds
  // are every survivor minus the ephemeral and harmful ids the reader flags. This is a filter, not a
  // fail-closed gate: a set emptied by withdrawal is decided by `decideSpeak`.
  const al = options.alGate?.({
    items: afterSr.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const alKept = al ? new Set(al.keptIds) : undefined;
  const afterAl = !alKept ? afterSr : afterSr.filter((item) => alKept.has(item.id));
  const alReading: AlGateReading | undefined = al && {
    ...al,
    candidates: afterSr.length,
    withheld: afterSr.length - afterAl.length,
  };

  // R291: the consistency-admission gate runs after abstraction lifecycle. ConsistencyGate (arXiv
  // 2607.22962) shows novelty/recency/utility admission is blind to contamination: a hallucinated
  // detail looks as useful as a correct one. The host closes over the pure `consistencyAdmission`
  // function and each item's source-support ledger; keptIds are every survivor minus the ids whose
  // facts are contradicted by or insufficiently supported by the source context. This is a filter,
  // not a fail-closed gate: a set emptied by rejection is decided by `decideSpeak`.
  const ca = options.caGate?.({
    items: afterAl.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const caKept = ca ? new Set(ca.keptIds) : undefined;
  const afterCa = !caKept ? afterAl : afterAl.filter((item) => caKept.has(item.id));
  const caReading: CaGateReading | undefined = ca && {
    ...ca,
    candidates: afterAl.length,
    withheld: afterAl.length - afterCa.length,
  };

  // R292: the experience gate runs after consistency admission. R254's "product outside evaluation" bridge:
  // the host closes over the deterministic `experienceGate` meta-combiner and each survivor's stage ledger,
  // composing the dispositions the certified criteria reached into one executable decision. `admit` and
  // `reweight` (a soft signal) keep the set; `abstain` and `reject` withhold the whole set. This is a filter,
  // not a fail-closed gate: a set emptied by withdrawal is decided by `decideSpeak`, never a named silence.
  const eg = options.egGate?.({
    items: afterCa.map((item) => ({ id: item.id, text: recallText(item) })),
    context: query.text,
  });
  const egWithheld = eg !== undefined && (eg.verdict === 'abstain' || eg.verdict === 'reject');
  const afterEg = egWithheld ? [] : afterCa;
  const egReading: EgGateReading | undefined = eg && {
    ...eg,
    candidates: afterCa.length,
    withheld: egWithheld ? afterCa.length : 0,
  };

  // R301: the proposer gate runs on the survivors of the experience gate. It prices the set rather than
  // filtering claims out of it, so it is asked once, over the count that would be proposed — and it is
  // asked before the decision to speak, because a set the host does not want proposed must not be able
  // to become a leader in the census below. R301b moved the reading's arithmetic into the certified
  // module: `proposerGateReadingOf` is the only place `withheld` is computed, so the Python reader and
  // the manifest can compare the same six fields the pack publishes.
  const proposer = options.proposer?.({
    candidates: afterEg.length,
    context: query.text,
  });
  const proposerReading =
    proposer === undefined ? undefined : proposerGateReadingOf(afterEg.length, proposer);
  const afterProposer = proposerReading !== undefined && proposerReading.withheld > 0 ? [] : afterEg;

  // Whether to speak is asked before what to say, and over the candidates rather than over the pack:
  // `limit` is the host's room, so a small budget must not be able to manufacture a leader. The census
  // is computed on both settings of `text` — the reduction is pure and cheap — and recorded only when
  // the host asked to see it.
  const decision = decideSpeak({
    candidates: hits.length,
    afterCoverage: byRelevance.length,
    afterEvidence: eligible.length,
    selected: afterProposer.length,
    scores: eligible.map((hit) => hit.score),
    speakMargin: Math.max(0, options.speakMargin ?? 0),
  });
  if (!decision.spoke || ccBlocked || adRejected || sbWithheld || raUnresolved || ggUnresolved || cuUnresolved || bsUnresolved || evUnresolved || apUnresolved) {
    // Each gate refusal is a named silence, not a retrieval failure: a host that cannot tell "a gate
    // refused this set" from "nothing matched" will lower thresholds until the attack returns. The
    // strictest gate wins the label — applicability unresolved over evidence unresolved over budget
    // unresolved over utility unresolved over governance unresolved over admissibility unresolved over
    // scope withholding over adoption rejection over compositional block — because each later gate saw
    // the survivors of the earlier ones. `unresolved` is strictest: an unverifiable set is withheld.
    const suppression = apUnresolved
      ? 'applicability-unresolved'
      : evUnresolved
        ? 'evidence-unresolved'
        : bsUnresolved
          ? 'budget-unresolved'
          : cuUnresolved
            ? 'utility-unresolved'
            : ggUnresolved
              ? 'governance-unresolved'
              : raUnresolved
                ? 'admissibility-unresolved'
                : sbWithheld
                  ? 'scope-withheld'
                  : adRejected
                    ? 'adoption-rejected'
                    : ccBlocked
                      ? 'compositional-block'
                      : suppressionOf(decision.silentBecause);
    return {
      ...emptyPack(budget),
      ...(suppression === undefined ? {} : { suppressed: suppression }),
      ...(options.decision === true ? { decision } : {}),
      ...(ccReading === undefined ? {} : { ccGate: ccReading }),
      ...(adReading === undefined ? {} : { adGate: adReading }),
      ...(sbReading === undefined ? {} : { sbGate: sbReading }),
      ...(raReading === undefined ? {} : { raGate: raReading }),
      ...(ggReading === undefined ? {} : { ggGate: ggReading }),
      ...(cuReading === undefined ? {} : { cuGate: cuReading }),
      ...(bsReading === undefined ? {} : { bsGate: bsReading }),
      ...(evReading === undefined ? {} : { evGate: evReading }),
      ...(apReading === undefined ? {} : { apGate: apReading }),
      ...(ocReading === undefined ? {} : { ocGate: ocReading }),
      ...(fmrReading === undefined ? {} : { fmrGate: fmrReading }),
      ...(tvReading === undefined ? {} : { tvGate: tvReading }),
      ...(riReading === undefined ? {} : { riGate: riReading }),
      ...(cfReading === undefined ? {} : { cfGate: cfReading }),
      ...(dtReading === undefined ? {} : { dtGate: dtReading }),
      ...(sgReading === undefined ? {} : { sgGate: sgReading }),
      ...(spReading === undefined ? {} : { spGate: spReading }),
      ...(cpReading === undefined ? {} : { cpGate: cpReading }),
      ...(cfrReading === undefined ? {} : { cfrGate: cfrReading }),
      ...(srReading === undefined ? {} : { srGate: srReading }),
      ...(alReading === undefined ? {} : { alGate: alReading }),
      ...(caReading === undefined ? {} : { caGate: caReading }),
      ...(egReading === undefined ? {} : { egGate: egReading }),
      ...(proposerReading === undefined ? {} : { proposerGate: proposerReading }),
      ...(signed === undefined ? {} : { signatureGate: signed.reading }),
    };
  }

  // An abstention is not a rule: it may only speak when nothing confident can. A
  // pack that carries both tells the model "here is the convention" and "there is
  // no answer" at once, and the model resolves that contradiction by answering.
  const floorTrust = options.absenceFloor ?? defaultPolicy.activationThreshold;
  const positive = afterProposer.filter((item) => item.kind !== 'abstention');
  const absence = afterProposer.filter((item) => item.kind === 'abstention');
  const confident = positive.some((item) => item.trust >= floorTrust);
  const chosen =
    confident || absence.length === 0
      ? positive
      : [absence.reduce((best, item) => (item.trust > best.trust ? item : best))];

  // The fold is the last thing that happens to the selection: one line per routine instead of one per
  // failure, with every other decision — which rules, what order, how much room — already made.
  const fold = foldOf(chosen, options, query);
  const pack = makePack(
    fold?.items ?? chosen,
    {
      budget,
      ...(options.tag === undefined ? {} : { tag: options.tag }),
      ...(options.note === undefined ? {} : { note: options.note }),
      ...(options.budgetBasis === undefined ? {} : { budgetBasis: options.budgetBasis }),
      ...(options.stateRole === undefined ? {} : { stateRole: options.stateRole }),
    },
    fold,
  );
  const result = options.decision === true ? { ...pack, decision } : pack;
  const withCc = ccReading === undefined ? result : { ...result, ccGate: ccReading };
  const withAd = adReading === undefined ? withCc : { ...withCc, adGate: adReading };
  const withSb = sbReading === undefined ? withAd : { ...withAd, sbGate: sbReading };
  const withRa = raReading === undefined ? withSb : { ...withSb, raGate: raReading };
  const withGg = ggReading === undefined ? withRa : { ...withRa, ggGate: ggReading };
  const withCu = cuReading === undefined ? withGg : { ...withGg, cuGate: cuReading };
  const withBs = bsReading === undefined ? withCu : { ...withCu, bsGate: bsReading };
  const withEv = evReading === undefined ? withBs : { ...withBs, evGate: evReading };
  const withAp = apReading === undefined ? withEv : { ...withEv, apGate: apReading };
  const withOc = ocReading === undefined ? withAp : { ...withAp, ocGate: ocReading };
  const withFmr = fmrReading === undefined ? withOc : { ...withOc, fmrGate: fmrReading };
  const withTv = tvReading === undefined ? withFmr : { ...withFmr, tvGate: tvReading };
  const withRi = riReading === undefined ? withTv : { ...withTv, riGate: riReading };
  const withCf = cfReading === undefined ? withRi : { ...withRi, cfGate: cfReading };
  const withDt = dtReading === undefined ? withCf : { ...withCf, dtGate: dtReading };
  const withSg = sgReading === undefined ? withDt : { ...withDt, sgGate: sgReading };
  const withSp = spReading === undefined ? withSg : { ...withSg, spGate: spReading };
  const withCp = cpReading === undefined ? withSp : { ...withSp, cpGate: cpReading };
  const withCfr = cfrReading === undefined ? withCp : { ...withCp, cfrGate: cfrReading };
  const withSr = srReading === undefined ? withCfr : { ...withCfr, srGate: srReading };
  const withAl = alReading === undefined ? withSr : { ...withSr, alGate: alReading };
  const withCa = caReading === undefined ? withAl : { ...withAl, caGate: caReading };
  const withEg = egReading === undefined ? withCa : { ...withCa, egGate: egReading };
  const withProposer =
    proposerReading === undefined ? withEg : { ...withEg, proposerGate: proposerReading };
  return signed === undefined ? withProposer : { ...withProposer, signatureGate: signed.reading };
}

/**
 * The fold, or nothing when the host cannot name a shape.
 *
 * `per-failure` still computes the census — a control that reports `atLeastTwo: 0` on its own pack is a
 * reading, and the alternative is an arm whose field exists only where the treatment is. The items it
 * returns are the items it was given, in order.
 */
function foldOf(
  items: readonly KnowledgeItem[],
  options: BuildPackOptions,
  query: RecallQuery,
): ShapeFold | undefined {
  const { shapeOf } = options;
  if (shapeOf === undefined) return undefined;
  // The option wins over the query, as `budget` and `limit` do: an option is the host's decision about
  // this pack, and the query is a request that a host without the option would still honour.
  return foldByShape(items, { mode: options.shape ?? query.shape ?? 'per-failure', shapeOf });
}

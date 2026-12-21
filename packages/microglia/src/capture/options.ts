/**
 * The host-facing surface.
 *
 * The API is deliberately small: `begin`, `recall`, `feedback`, `distill`,
 * `export`, `doctor`. A host should be able to integrate in one screen and
 * discover the rest when it needs it. Nothing here renders UI, opens a socket,
 * or knows what a "user" is beyond a hashed actor type.
 */
import type {
  Actor,
  AdGate,
  ApGate,
  BsGate,
  CcGate,
  CuGate,
  EvGate,
  FmrGate,
  GgGate,
  OcGate,
  RaGate,
  SbGate,
  TvGate,
  RiGate,
  CfGate,
  DtGate,
  SgGate,
  SpGate,
  CpGate,
  CfrGate,
  SrGate,
  AlGate,
  CaGate,
  EgGate,
  ProposerGate,
  Clock,
  Json,
  JsonObject,
  KnowledgeItem,
  KnowledgePack,
  Policy,
  RandomSource,
  RatingValue,
  FeedbackSignal,
} from '../protocol/index.js';
import type { MemoryPort } from '../memory/index.js';
import type { NoteMode, SignatureGateOptions } from '../apply/index.js';
import type { Interpreter } from '../distill/index.js';

export type MicrogliaOptions = {
  /** Stable application identifier, used in exports and diagnostics. */
  readonly app: string;
  /**
   * Tenancy boundary. One deployment is one tenant; scopes inside it separate
   * tasks and domains. Retrieval never crosses this string.
   */
  readonly namespace: string;
  readonly store: MemoryPort;
  readonly policy?: Partial<Policy>;
  readonly clock?: Clock;
  readonly random?: RandomSource;
  /** Domain pack. Defaults to the rule-based fallback. */
  readonly interpreter?: Interpreter;
  /** Character budget for `recall`; defaults to `policy.defaultBudget`. */
  readonly budget?: number;
  /**
   * Silence the pack when less than this share of active rules has been observed
   * more than once. Off by default; a host that knows its workload repeats should
   * leave it off.
   *
   * The measurement behind it: the mechanism's benefit is conditional on corrections
   * recurring. Where they do (the chart study, six defect families) the pack is worth
   * 68.21pp; where every correction is unique (BIRD: 1,296 rules, none corroborated)
   * it costs 2-4pp. A store that cannot corroborate anything cannot help, and this is
   * how it says so instead of injecting anyway.
   */
  readonly corroborationFloor?: number;
  /** Element name used by the renderer; defaults to `microglia-knowledge`. */
  readonly tag?: string;
  /**
   * The sentence a pack opens with. See `NoteMode` for the three levels and the evidence
   * behind the hardened one; the default renders byte-identically to every artefact
   * committed before R53.
   */
  readonly note?: NoteMode;
  /**
   * What this host's character budget is charged for. See `RenderOptions.budgetBasis`.
   *
   * Absent means `note-included`, the accounting every published number was produced
   * under. A host that varies the note must declare `note-excluded`: at a fixed budget the
   * hardened sentence is longer than the standard one and buys that room by dropping the
   * last rule, so the arms would differ in their packs as well as in their wording.
   */
  readonly budgetBasis?: 'note-included' | 'note-excluded';
  /**
   * The routine a record states, in this host's own vocabulary, or `undefined` when it states none.
   *
   * The host's half of the shape fold (`apply/shape-fold.ts`): a request asks for `collapse`, and only
   * the host can say what a record's shape *is*, because that is the lane's format rather than the
   * library's. Absent means no fold census is produced at all, which keeps every existing host's packs
   * byte-identical and is the honest reading of one that never asked.
   */
  readonly shapeOf?: (item: KnowledgeItem) => string | undefined;
  /**
   * How far ahead of its runner-up the best candidate must be for `recall` to speak at all.
   *
   * Off (0) by default, which is the world every committed artefact measured: the pack is served on
   * every request whose store returned anything. A positive value withholds the pack when the store's
   * top two candidates tie, because a store that holds several answers and prefers none of them has
   * not decided what to teach — the read-time failure arXiv 2611.07554 prices at 35-81% unsafe actions
   * against ≈0 without memory.
   *
   * A host that declares one also gets `pack.decision`, since the only useful reason to name a margin
   * is to read back what it withheld.
   */
  readonly speakMargin?: number;
  /**
   * Whether `recall` records the decision it made, independently of whether it gates on one.
   *
   * R123a exists because the margin is a property of the *store*: a rung that withholds 15-35% of one
   * store's requests can withhold all of another's, so pricing a threshold requires the distribution of
   * margins the store actually produces — and that distribution can be recorded at **zero cost** by an
   * arm that gates nothing. Declaring a `speakMargin` already implies this (a host that named a rung
   * wants to read back what it withheld); declaring this alone is the arm that measures without
   * treating, which is what makes the rung choosable before it is bought.
   *
   * The census is an observer: the rendered bytes, the ids and the fingerprint are identical with it
   * on and off, which `apply/__tests__/speak.test.ts` pins.
   */
  readonly speakCensus?: boolean;
  /**
   * Host-injected compositional-corruption gate (R267). Absent means the exact historical pack.
   *
   * The runtime must not import `apply/compositional-corruption.ts` — its bytes do not fit the core
   * bundle — so the host closes over that pure function and passes the callback here. It receives the
   * retrieved set after MMR plus the live context, and returns a verdict with the ids to withhold.
   * `admit` leaves the pack untouched, `quarantine` withholds the flagged ids, `block` yields an empty
   * pack suppressed by `compositional-block`. The reading is recorded on `pack.ccGate` as an observer.
   */
  readonly ccGate?: CcGate;
  /**
   * Host-injected adoption-arbitration gate (R268). Absent means the exact historical pack.
   *
   * The runtime must not import `apply/adoption-arbitration.ts` — its bytes do not fit the core bundle —
   * so the host closes over that pure function and passes the callback here. It receives the retrieved
   * set after MMR plus the live request text and any declared authority vocabulary, outbound markers and
   * ground-truth slots. `admit` leaves the pack untouched, `quarantine` withholds the flagged ids,
   * `reject` yields an empty pack suppressed by `adoption-rejected`. The reading is recorded on
   * `pack.adGate` as an observer. This is the seam MemSecBench (2026) identifies as the attack chain's
   * largest natural decay: between retrieval and adoption.
   */
  readonly adGate?: AdGate;
  /**
   * Host-injected scope-boundary gate (R259). Absent means the exact historical pack.
   *
   * The runtime must not import `apply/scope-boundary.ts` — its bytes do not fit the core bundle — so
   * the host closes over that pure function and passes the callback here. It receives the retrieved set
   * that survived the earlier gates plus the live request text, and asks whether a memory formed under
   * another task's authority, tone or verification assumptions may be injected here. `admit` leaves the
   * pack untouched, `quarantine` withholds the flagged ids, `withhold` yields an empty pack suppressed
   * by `scope-withheld`. The reading is recorded on `pack.sbGate` as an observer.
   */
  readonly sbGate?: SbGate;
  /**
   * Host-injected retrieval-admissibility gate (R270, arXiv 2610.07309). Absent means the exact
   * historical pack. The runtime must not import `apply/retrieval-admissibility.ts` — its bytes do not
   * fit the core bundle — so the host closes over that pure function and passes the callback here. It
   * receives the set that survived the earlier gates plus the live request text, and asks whether a
   * relevant memory may be used at all (another principal, a policy violation, or an incompatible
   * lifecycle state). `admit` leaves the pack untouched, `quarantine` withholds the flagged ids,
   * `unresolved` yields an empty pack suppressed by `admissibility-unresolved` — fail-closed. The
   * reading is recorded on `pack.raGate` as an observer.
   */
  readonly raGate?: RaGate;
  /**
   * Host-injected multi-principal governance gate (R271, arXiv 2606.18829). Absent means the exact
   * historical pack. The runtime must not import `apply/governance-gate.ts` — its bytes do not fit the
   * core bundle — so the host closes over that pure function and passes the callback here. It receives
   * the set that survived the earlier gates plus the live request, and asks whether a shared-pool
   * memory may be used by this requester at all (unauthorized record, scope-policy violation, or a
   * memory retained past a deletion request). `admit` leaves the pack untouched, `quarantine` withholds
   * the flagged ids, `unresolved` yields an empty pack suppressed by `governance-unresolved` —
   * fail-closed. The reading — including the multiplicative governance score — is recorded on
   * `pack.ggGate` as an observer.
   */
  readonly ggGate?: GgGate;
  /**
   * Optional counterfactual utility gate (R272, arXiv 2611.15600 / 2605.06527). The pure verifier is
   * deliberately not bundled into core — the host closes over it and passes the callback here. It
   * receives the set that survived the earlier gates plus the live request, and asks whether a memory
   * still has positive marginal decision utility in the present state (a stale or replayed experience
   * can carry negative utility). `admit` leaves the pack untouched, `quarantine` withholds the flagged
   * detrimental ids (neutral is retained — utility is sparse), `unresolved` yields an empty pack
   * suppressed by `utility-unresolved` — fail-closed. The reading is recorded on `pack.cuGate`.
   */
  readonly cuGate?: CuGate;
  /**
   * Budgeted selection gate (R273), called after the utility gate over its survivors. `admit` keeps
   * the selected whitelist, `unresolved` fails closed with `budget-unresolved`. The reading is on
   * `pack.bsGate`. Absent is byte-identical.
   */
  readonly bsGate?: BsGate;
  /**
   * Evidence-provenance gate (R274), called after budgeted selection over its survivors. The pure
   * verifier is deliberately not bundled into core - the host closes over it. `admit` is inert,
   * `withdraw` withholds contradicted/revoked ids, `unresolved` yields an empty pack suppressed by
   * `evidence-unresolved` - fail-closed. The reading is recorded on `pack.evGate`. Absent is byte-identical.
   */
  readonly evGate?: EvGate;
  /**
   * Post-retrieval applicability gate (R275), called after the evidence-provenance gate. Guards against
   * cognitive traps (MemTrapBench 2608.20202): a memory with no grant and correct provenance can still
   * anchor reasoning to a previous pattern once task conditions shift. Deliberately not bundled into
   * core - the host closes over it. `admit` is inert, `withdraw` withholds inapplicable/trapped ids,
   * `unresolved` yields an empty pack suppressed by `applicability-unresolved` - fail-closed. The
   * reading is recorded on `pack.apGate`. Absent is byte-identical.
   */
  readonly apGate?: ApGate;
  /**
   * Obsolete-competition gate (R277), called after the applicability gate. The host closes over the
   * deterministic `obsoleteCompetition` function, which retires a stale same-factKey competitor before
   * the reader sees it (Obsolete Facts 2610.36308). `admit` is inert, `retire` withholds the flagged
   * (superseded) ids. The pure function is binary and always decides, so there is no `unresolved` rung
   * and no named silence. The reading is recorded on `pack.ocGate`. Absent is byte-identical.
   */
  readonly ocGate?: OcGate;
  /**
   * False-memory-resistance gate (R278), called after the obsolete-competition gate. The host closes
   * over the deterministic `falseMemoryResistance` function, which rejects a memory the assistant
   * invented and the user never confirmed and had no corroboration (HaluMem 2511.03506, EMNLP 2026).
   * `admit`/`reweight` are inert on the ids (`reweight` is recorded for the host to down-weight),
   * `reject` withholds the flagged ids. The pure function is deterministic and total, so there is no
   * `unresolved` rung and no named silence. The reading is recorded on `pack.fmrGate`. Absent is
   * byte-identical.
   */
  readonly fmrGate?: FmrGate;
  /**
   * Temporal-validity gate (R280), called after the false-memory-resistance gate. The host closes
   * over the deterministic `temporalValidity` function, which rejects an instruction expressed as
   * temporary that outlived its window and was adopted as standing (STALE 2605.06527, best model
   * 55.2% overall; TRACE 2609.33517). `admit`/`reweight` are inert on the ids (`reweight` is recorded
   * for the host to down-weight), `reject` withholds the flagged ids. The pure function is
   * deterministic and total, so there is no `unresolved` rung and no named silence. The reading is
   * recorded on `pack.tvGate`. Absent is byte-identical.
   */
  readonly tvGate?: TvGate;
  /**
   * Revision-integrity gate (R281), called after the temporal-validity gate. The host closes over the
   * deterministic `revisionIntegrity` function, which detects a retraction/correction whose source was
   * handled but whose derived sites (summary, fact-key, embedding, citation) still carry the old value
   * (Bemula 2610.18052: delete one of seven copies, four still answer). `admit`/`reweight` are inert on
   * the ids (`reweight` is recorded for the host to down-weight a correction that dropped provenance),
   * `reject` withholds the flagged residual ids. The pure function is deterministic and total, so there
   * is no `unresolved` rung and no named silence. The reading is recorded on `pack.riGate`. Absent is
   * byte-identical.
   */
  readonly riGate?: RiGate;
  /**
   * Fourteenth gate (R283): a host-injected consolidation-fidelity gate. The host closes over the pure
   * `consolidationFidelity` function and each item's source-episode ledger, withholding abstractions that
   * asserted what no source licensed (`reject`) or dropping a source precondition (`reweight`, recorded for
   * the host to narrow). Deterministic and total: no `unresolved` rung, no named silence. The reading is
   * recorded on `pack.cfGate`. Absent is byte-identical.
   */
  readonly cfGate?: CfGate;
  /**
   * Fifteenth gate (R284): a host-injected dependency-tether gate. The host closes over the pure
   * `dependencyTether` function and each item's derivation ledger, withdrawing a cached verdict whose
   * upstream versions are failed or superseded anywhere in the store (non-local invalidation, arXiv
   * 2610.25123), and recording `recheck` items for the host to narrow. Deterministic and total: no
   * `unresolved` rung, no named silence. The reading is recorded on `pack.dtGate`. Absent is byte-identical.
   */
  readonly dtGate?: DtGate;
  /**
   * R285 schema-drift gate, injected after dtGate. Withholds every id when retrieved experience was
   * written against a silently changed interface with no recovery (stale experience is worse than none),
   * reweights the read-back-verified survivors, or admits all. Deterministic and total: no `unresolved`
   * rung, no named silence. The reading is recorded on `pack.sgGate`. Absent is byte-identical.
   */
  readonly sgGate?: SgGate;
  /**
   * R286 stability-plasticity gate, injected after sgGate. The host closes over the pure `stabilityPlasticity`
   * function and each item's challenge ledger (reliability, corroboration, interference, consolidation,
   * reconsolidation window), preserving stable memories, reweighting out-of-window challenges, overwriting
   * in-window ones, and withholding unconfirmed claims. Deterministic and total: no `unresolved` rung, no
   * named silence. The reading is recorded on `pack.spGate`. Absent is byte-identical.
   */
  readonly spGate?: SpGate;
  /**
   * R287 context-pollution gate, injected after spGate. The host closes over the pure `contextPollution`
   * function and each item's provenance ledger (kind + tokens) plus the task's input/output/budget token
   * counts, admitting live context, trimming to live turns and lessons, or withholding everything when a
   * short-input/long-output task is dominated by accumulated logs (MemoryBench, arXiv 2510.17281).
   * Deterministic and total: no `unresolved` rung, no named silence. The reading is recorded on
   * `pack.cpGate`. Absent is byte-identical.
   */
  readonly cpGate?: CpGate;
  /**
   * R288 critical-fact routing gate, injected after cpGate. The host closes over the pure
   * `criticalFactRouting` function and each item's routing ledger (necessity / semantic distance /
   * bridge / risk) plus the resident budget, promoting far bridged facts that retrieval cannot surface
   * to the resident state (InMind, arXiv 2607.24368). Deterministic and total: no `unresolved` rung,
   * no named silence. The reading is recorded on `pack.cfrGate`. Absent is byte-identical.
   */
  readonly cfrGate?: CfrGate;
  /**
   * R289 stale-revocation gate, injected after cfrGate. The host closes over the pure `staleRevocation`
   * function and each item's revocation ledger (key / serial / disposition) plus one evidence item,
   * withholding a superseded value that was never withdrawn and every candidate when no current value
   * can be trusted (TEPA, arXiv 2608.07429; STALE, arXiv 2605.06527). Deterministic and total: no
   * `unresolved` rung, no named silence. The reading is recorded on `pack.srGate`. Absent is byte-identical.
   */
  readonly srGate?: SrGate;
  /**
   * R290 abstraction-lifecycle gate, injected after srGate. The host closes over the pure
   * `abstractionLifecycle` function and each item's kind/utility ledger, withholding ephemeral (unproven)
   * and discard (harmful) guidance while keeping event records and proven rules (Anti-Persistence,
   * arXiv 2610.27406). Deterministic and total: no `unresolved` rung, no named silence. The reading is on
   * `pack.alGate`. Absent is byte-identical.
   */
  readonly alGate?: AlGate;
  /**
   * R291 consistency-admission gate, injected after alGate. The host closes over the pure
   * `consistencyAdmission` function and each item's source-support evidence, withholding facts
   * contradicted by or insufficiently supported by their source context (ConsistencyGate,
   * arXiv 2607.22962). Deterministic and total: no `unresolved` rung, no named silence. The reading is
   * on `pack.caGate`. Absent is byte-identical.
   */
  readonly caGate?: CaGate;
  /** The experience-gate meta-combiner, composed over each survivor's stage ledger after consistency admission. */
  readonly egGate?: EgGate;
  /**
   * R301: the proposer gate, asked once over the survivors of the experience gate.
   *
   * The host closes over the certified `proposerValue` ladder — fragmentation, witness share, chained
   * share and the price of the paid arm are all facts the host holds and the runtime does not — and the
   * runtime records its verdict on `pack.proposerGate`. `abstain` and `reject` empty the set; `admit` and
   * `reweight` keep it. Absent is byte-identical, which is why the four verdicts do not add a silence.
   */
  readonly proposer?: ProposerGate;
  /**
   * R297: how much premise a claim must state before it may be injected.
   *
   * The twenty-three `*Gate` options are callbacks the host closes over, because those modules' bytes do
   * not fit this bundle. This one carries no callback: a claim's premise is derived from its own scope
   * (`signatureOf`), so the runtime can evaluate it and the host only says how strict to be.
   *
   * `minFacets: 2` is the setting R294's measurement argues for - it requires a condition beyond the task
   * name - and it is not the default, because the check is fail-closed and a host whose queries declare
   * no scope would be handed an empty memory by an upgrade. Absent is byte-identical.
   */
  readonly signature?: SignatureGateOptions;
  /** Apply feedback to the knowledge that was in the run's prompt. Default true. */
  readonly credit?: boolean;
  /**
   * Domain-supplied semantic distance for an edit, in [0, 1], or `undefined` to
   * fall back to the structural distance. A chart-type change is one field of
   * four but a different chart, and only the domain pack knows that.
   */
  readonly editSemantics?: (before: Json, after: Json) => number | undefined;
};

export type RunStart = {
  readonly task: string;
  readonly input: JsonObject;
  readonly sessionId?: string;
  /** Set by `openTask().begin()`; absent for a host that never opens a task. */
  readonly taskId?: string;
  /** 1-based attempt number within the task. */
  readonly attempt?: number;
  /** The attempt this one revises. */
  readonly parentRunId?: string;
  /** The pack that was (or will be) injected; its ids become the run's provenance. */
  readonly pack?: KnowledgePack;
  readonly model?: string;
  readonly promptVersion?: string;
  readonly appVersion?: string;
  readonly domainPack?: string;
  readonly schemaDigest?: string;
  readonly metadata?: JsonObject;
};

export type TaskOpen = {
  readonly taskId: string;
  /** The workflow step, in the host's vocabulary. */
  readonly taskType: string;
  readonly sessionId?: string;
};

export type TaskDecision = {
  readonly status: 'accepted' | 'abandoned' | 'escalated';
  /** Defaults to the last committed attempt. */
  readonly finalRunId?: string;
  readonly reasonCode?: string;
};

export type FeedbackInput =
  | { readonly type: 'rating'; readonly value: RatingValue; readonly reasons?: readonly string[]; readonly comment?: string }
  | { readonly type: 'edit'; readonly after: Json; readonly note?: string }
  | { readonly type: 'preference'; readonly chosenRunId: string; readonly rejectedRunId: string; readonly criterion?: string }
  | { readonly type: 'outcome'; readonly ok: boolean; readonly code?: string; readonly detail?: string }
  | { readonly type: 'clarification'; readonly question: string; readonly answer: string }
  | { readonly type: 'abstain'; readonly reason: string };

export type FeedbackOptions = {
  readonly actor?: Actor;
  /** Override the event time; defaults to the injected clock. */
  readonly at?: number;
  /**
   * A ceiling the host asserts on how much this observation may count.
   *
   * The host knows where the feedback came from; the library only knows what
   * shape it has. A value below `Policy.quarantineBelowTrust` routes the
   * resulting knowledge to quarantine, which is how untrusted input is kept
   * out of prompts without dropping the evidence on the floor.
   */
  readonly trustCeiling?: number;
  /**
   * Opt-in evaluator intake: turn `preference` feedback into a mining-pool pair.
   *
   * Absent, the event is stored exactly as before and nothing else happens. Present, a preference
   * signal is validated as a `PreferencePair`, recorded in the event's provenance metadata under a
   * dedicated key (so every journal persists it without a schema change), and addressable by
   * `programId` through `preferencePairsOf`. It never writes knowledge items and never changes
   * `creditOf`.
   */
  readonly evaluatorIntake?: EvaluatorIntakeOptions;
};

export type EvaluatorIntakeOptions = {
  readonly programId: string;
  readonly criterionOf?: (
    signal: Extract<FeedbackSignal, { type: 'preference' }>,
  ) => string | undefined;
};

export type ExportFormat = 'sft' | 'dpo' | 'kto' | 'eval';

export type DatasetRow = {
  readonly id: string;
  readonly task: string;
  /** Present for SFT/DPO/KTO; absent for eval rows, which use `input`. */
  readonly prompt?: Json;
  readonly [key: string]: Json | undefined;
};

export type DiagnosisIssue = {
  readonly code:
    | 'MG_D_ORPHAN_EVIDENCE'
    | 'MG_D_ACTIVE_WITHOUT_SUPPORT'
    | 'MG_D_ACTIVE_BELOW_THRESHOLD'
    | 'MG_D_NO_KNOWLEDGE'
    | 'MG_D_HIGH_QUARANTINE'
    | 'MG_D_CONFLICTED'
    | 'MG_D_AWAITING_CORROBORATION';
  readonly severity: 'info' | 'warn' | 'error';
  readonly detail: string;
  readonly ids?: readonly string[];
};

export type Diagnosis = {
  readonly ok: boolean;
  readonly issues: readonly DiagnosisIssue[];
  readonly stats: { readonly events: number; readonly runs: number; readonly knowledge: number; readonly active: number };
};

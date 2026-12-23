/**
 * Public type surface for Microglia.
 *
 * The schema strings are literal versions rather than free-form metadata: a
 * persisted event is read by a future version of this library, and a version
 * that cannot name the shape it is reading cannot migrate it. Bumping a schema
 * string is therefore a breaking change with an explicit migration.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

export type JsonPath = ReadonlyArray<string | number>;

/** A single structural change between two JSON values. */
export type CorrectionOp =
  | { readonly op: 'set'; readonly path: JsonPath; readonly before: Json; readonly after: Json }
  | { readonly op: 'remove'; readonly path: JsonPath; readonly before: Json }
  | { readonly op: 'insert'; readonly path: JsonPath; readonly after: Json };

export type ActorType = 'user' | 'system' | 'evaluator' | 'verifier';

export type Actor = {
  readonly type: ActorType;
  /**
   * A salted hash, never a raw identifier. Microglia is embedded in the host and
   * must not become a second place where user identities are stored.
   */
  readonly idHash?: string;
};

export type FeedbackKind =
  | 'rating'
  | 'edit'
  | 'preference'
  | 'outcome'
  | 'clarification'
  | 'abstain';

export type RatingValue = 'up' | 'down';

export type FeedbackSignal =
  | {
      readonly type: 'rating';
      readonly value: RatingValue;
      readonly reasons: readonly string[];
      readonly comment?: string;
    }
  | {
      readonly type: 'edit';
      readonly beforeHash: string;
      readonly afterHash: string;
      readonly ops: readonly CorrectionOp[];
      /** Normalised edit distance in [0, 1]; 0 means "no change". */
      readonly distance: number;
      /** Canonical post-edit value, redacted, used as the learning target. */
      readonly after: Json;
      /**
       * What the reviewer said about the edit, when they said anything.
       *
       * `RunHandle.edit` has always accepted this option and the normaliser used to
       * drop it, so an interpreter saw an edit without the one piece of context a
       * human supplied. Carried, not interpreted: prose is evidence at the user-text
       * tier, never an instruction.
       */
      readonly note?: string;
    }
  | {
      readonly type: 'preference';
      readonly chosenRunId: string;
      readonly rejectedRunId: string;
      readonly criterion?: string;
    }
  | {
      readonly type: 'outcome';
      readonly ok: boolean;
      readonly code?: string;
      readonly detail?: string;
    }
  | {
      readonly type: 'clarification';
      readonly question: string;
      readonly answer: string;
    }
  | {
      readonly type: 'abstain';
      readonly reason: string;
    };

/**
 * The generation-side context that makes a feedback event interpretable later.
 *
 * `knowledgeIds` is the load-bearing field: without it a correction cannot be
 * credited to (or exonerated from) the knowledge that was in the prompt, and
 * the flywheel degenerates into "append everything, measure nothing".
 */
export type RunProvenance = {
  readonly model?: string;
  readonly promptVersion?: string;
  readonly appVersion?: string;
  readonly domainPack?: string;
  readonly schemaDigest?: string;
  readonly knowledgeIds: readonly string[];
  readonly retrievalHash?: string;
  readonly metadata?: JsonObject;
};

export type FeedbackEvent = {
  readonly schema: 'microglia.feedback/1';
  readonly id: string;
  readonly at: number;
  readonly namespace: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly task: string;
  readonly taskId?: string;
  readonly attempt?: number;
  readonly kind: FeedbackKind;
  readonly actor: Actor;
  /** Source trust in [0, 1], derived from the signal, not from the user. */
  readonly trust: number;
  readonly signal: FeedbackSignal;
  readonly provenance: RunProvenance;
  /** How many spans were redacted before persistence. Zero is the common case. */
  readonly redactions: number;
};

export type RunRecord = {
  readonly schema: 'microglia.run/1';
  readonly id: string;
  readonly at: number;
  readonly namespace: string;
  readonly sessionId: string;
  readonly task: string;
  /** The task instance this run is an attempt of, when one was opened. */
  readonly taskId?: string;
  /** 1-based attempt number within the task. */
  readonly attempt?: number;
  /** The attempt this one revises, so a chain can be walked without guessing. */
  readonly parentRunId?: string;
  readonly input: JsonObject;
  readonly output: Json | undefined;
  readonly provenance: RunProvenance;
  readonly feedbackIds: readonly string[];
};

export type KnowledgeKind =
  | 'constraint'
  | 'exemplar'
  | 'negative'
  | 'lexicon'
  | 'procedure'
  /**
   * A recorded finding that a kind of question cannot be answered as asked.
   *
   * It is knowledge in the only sense that matters here: it stops the model from
   * inventing an answer. Rendered in its own block with its own instruction,
   * because a negation inside a positive block is read as a positive.
   */
  | 'abstention';

/**
 * How much structure a signal carries, which caps how far its lesson may travel.
 *
 * A free-text comment is a claim; an edit is a corrected artefact; an outcome is a
 * measurement of one. The order matters because a store whose lessons come from
 * text alone can be talked into anything by one articulate user -- `user-text` may
 * be stored and may contribute evidence, but it cannot activate a rule on its own.
 */
export type ProvenanceTier = 'user-text' | 'structured-edit' | 'outcome' | 'host-asserted';

export const TIER_RANK: Readonly<Record<ProvenanceTier, number>> = {
  'user-text': 0,
  'structured-edit': 1,
  outcome: 2,
  'host-asserted': 3,
};

/**
 * Which side of a run a lesson came from.
 *
 * `repair` is a lesson learned from something that did not stand — a correction, a rejection, a
 * question that had to be asked, an answer that was not given. `pass` is a lesson learned from an
 * artefact that worked.
 *
 * The distinction is not cosmetic: the retrospection lane consolidates repairs into guidelines and
 * lets a pass only contradict one, because a store of successes taught by one instance is what R99
 * measured at 62.5% against fifteen corrections at 70.0%. Without this field the side is
 * unrecoverable from a store — `kind` is what the distiller's model chose to write, and the τ²
 * distiller writes `exemplar` for a correction and for a success alike — so a consolidator reading
 * a dump could only guess, and the guess had a systematic sign.
 *
 * Absent means **not classified**, never `pass`: every record written before this field existed
 * carries no side, and a reader that fills the silence in has invented the answer it was asked for.
 */
export type KnowledgePolarity = 'repair' | 'pass';

/**
 * A scope is a conjunction of optional filters. Every present field must match.
 *
 * Scopes are deliberately coarse and human-auditable: a correction learned in
 * `sales` must not silently govern `hr`, and a correction learned from one
 * schema must not leak into another. Optional fields are omitted, never `null`,
 * so a persisted record has one representation.
 */
export type KnowledgeScope = {
  readonly task: string;
  readonly domain?: string;
  readonly schemaDigest?: string;
  readonly intent?: string;
  readonly field?: string;
  readonly reasonCode?: string;
};

export type EvidenceRef = {
  readonly feedbackId: string;
  readonly runId: string;
  readonly at: number;
  /** Weighted by source trust and signal strength, in [0, 1]. */
  readonly weight: number;
  /**
   * The task instance this evidence came from, when the host opened one.
   *
   * Support is counted per task, not per event: eight attempts of one task are
   * one observation by one user, and letting them count eight times is how a
   * single persistent user admits a rule alone. Absent means "no task declared",
   * and the run id stands in, which keeps callers that never opened a task on the
   * previous behaviour.
   */
  readonly taskId?: string;
  /**
   * Which attempt at that task produced this evidence, when the host ran it more than once.
   *
   * 1-based, the same numbering `FeedbackEvent.attempt` and `RunRecord.attempt` already use, so a host
   * that opened a task does not have to translate between two vocabularies. The offline arms write
   * every claim before any evaluation trial starts, so this field is absent from all of them and their
   * packs are unchanged. It exists for the in-episode arm, where the store is written *during* the
   * evaluation from the trial that just failed, and where the one property that makes the reading a
   * measurement rather than a leak is that attempt *t* cannot read a claim distilled from attempt *t*.
   * See `visibleBefore`.
   *
   * Filled by `distill` from the event's own `attempt`, not taken from the interpreter: the attempt is
   * a property of the observation, and an interpreter is host code stating facts about someone else's
   * evidence. One that states a different number is overruled, the way the host's `domainOf` is.
   */
  readonly attempt?: number;
};

/**
 * Which records an erasure request covers.
 *
 * A host with deletion obligations is asked for a person, not for a row: it knows
 * an actor id or a task id, rarely the internal ids of the knowledge an erasure
 * produced. Selecting by all three is how the request survives that asymmetry.
 * At least one field is required; an empty selector would be a wipe.
 */
export type ErasureSelector = {
  /**
   * Tenant scope. The facade always sets it, because an `actorId` alone would
   * otherwise erase that person in every namespace the store happens to hold.
   */
  readonly namespace?: string;
  readonly ids?: readonly string[];
  readonly taskId?: string;
  /**
   * The salted hash the event carries, never a raw identifier: the library does
   * not hold identities, so it cannot be asked to erase by one it never saw.
   */
  readonly actorHash?: string;
};

export type ErasureReport = {
  readonly events: number;
  readonly runs: number;
  /** Items removed because no evidence survived. */
  readonly knowledge: number;
  /** Items kept, with the erased evidence removed and the claim re-scored. */
  readonly rescored: number;
  readonly tombstone: string;
};

/**
 * What was erased, and nothing about what it said.
 *
 * The tombstone is the audit trail of a deletion: it records that a selector was
 * applied at a time and how many records it covered. It never carries a statement
 * or a payload, because a record of the erased data would defeat the erasure.
 */
export type ErasureTombstone = {
  readonly schema: 'microglia.erasure/1';
  readonly id: string;
  readonly at: number;
  readonly namespace?: string;
  readonly selector: ErasureSelector;
  readonly erased: {
    readonly events: readonly string[];
    readonly runs: readonly string[];
    readonly knowledge: readonly string[];
  };
};

export type KnowledgeStatus = 'candidate' | 'active' | 'quarantined' | 'retired' | 'conflicted';

/**
 * How an item has actually behaved when it was in the prompt.
 *
 * Without a denominator, credit is a numerator with no base and retirement has
 * nothing to stand on: a rule cannot be shown to be useless if nobody counted how
 * often it was given a chance. `injected` counts outcomes observed on runs that
 * cited the item -- not every render, because a render is not a measurement.
 */
export type Utility = {
  readonly injected: number;
  readonly flippedUp: number;
  readonly flippedDown: number;
};

export type TaskStatus = 'accepted' | 'abandoned' | 'escalated';

/**
 * A task instance: the unit of intent.
 *
 * A run is one generation; a task is the job the user was trying to get done. The
 * distinction is what lets the store learn from "the third rewrite of attempt two
 * was accepted" instead of only from adjacent edits.
 */
export type TaskRecord = {
  readonly schema: 'microglia.task/1';
  readonly taskId: string;
  readonly taskType: string;
  readonly namespace: string;
  readonly sessionId?: string;
  readonly attempts: number;
  readonly status: TaskStatus;
  readonly finalRunId?: string;
  readonly reasonCode?: string;
  readonly openedAt: number;
  readonly closedAt: number;
};

export type KnowledgeItem = {
  readonly schema: 'microglia.knowledge/1';
  readonly id: string;
  /** Tenancy boundary. Retrieval never crosses it; the leakage test asserts it. */
  readonly namespace: string;
  readonly kind: KnowledgeKind;
  readonly scope: KnowledgeScope;
  /** One sentence, declarative, self-contained. Rendered verbatim. */
  readonly statement: string;
  /**
   * The condition under which the statement applies, when the distiller can state one.
   *
   * Added after the measurement in iteration 62: rules credited with a hurt sat at
   * median cosine 0.232 from the question that was harmed and rules credited with a
   * help at 0.228 (p = 0.86), and word coverage was 0.133 against 0.130. Two signals,
   * no separation — so the failing thing was not *which* rule was retrieved but what
   * the rule says. A statement records what was true; it says nothing about when it
   * is true, and the prompt asked the model to treat the first as the second.
   *
   * `when` is that missing half, and it is rendered *before* the statement so a
   * reader meets the condition first. Absent means the distiller declined to name
   * one, which is not the same as "always" — the renderer says so.
   */
  readonly when?: string;
  /** Machine-usable payload (e.g. exemplar input/output), if the kind needs one. */
  readonly payload?: Json;
  readonly evidence: readonly EvidenceRef[];
  /** Sum of evidence weights; drives the saturating evidence score. */
  readonly support: number;
  /** Number of contradictory observations. */
  readonly contradictions: number;
  /** Fused confidence in [0, 1]. Recomputed by `scoreKnowledge`. */
  readonly confidence: number;
  /** Inherited source trust in [0, 1]. */
  readonly trust: number;
  readonly validFrom: number;
  /** World-time end, `Infinity` while still asserted. */
  readonly validUntil: number;
  readonly systemFrom: number;
  /** System-time end, `Infinity` while current. */
  readonly systemUntil: number;
  readonly status: KnowledgeStatus;
  readonly statusReason?: string;
  /** The strongest tier among the evidence that produced this item. */
  readonly tier?: ProvenanceTier;
  /**
   * The side of the observation that taught this item, when the distiller could name one.
   *
   * Adopted once and then held, the way `when` is: the side is what the claim was learned *from*,
   * so a later observation from the other side is support, not a change of side. The mixture it
   * produces is still measurable — the evaluation lane's provenance census counts items citing
   * both populations through their evidence, independently of this field.
   */
  readonly polarity?: KnowledgePolarity;
  /** Number of runs in which this item was retrieved and injected. */
  readonly applied: number;
  /** Number of those runs whose observed outcome was positive. */
  readonly succeeded: number;
  /** Present once the item has been part of a run that reported an outcome. */
  readonly utility?: Utility;
  readonly createdAt: number;
  readonly updatedAt: number;
};

export type KnowledgePack = {
  readonly items: readonly KnowledgeItem[];
  readonly ids: readonly string[];
  readonly rendered: string;
  /** Rough token estimate (characters / 4), stated as an estimate everywhere. */
  readonly tokens: number;
  readonly hash: string;
  readonly budget: number;
  readonly truncated: number;
  /**
   * Why a pack that a host asked for came back empty, when it was suppressed rather
   * than merely unmatched.
   *
   * `'uncorroborated-store'` means the corroboration floor was applied: the store
   * cannot corroborate its own rules, so the pack was silenced deliberately. A host
   * that cannot tell that from "nothing matched" will read a deliberate silence as a
   * retrieval failure and lower thresholds until the noise returns.
   *
   * `'no-leader'` means the ranking was contested: the top two candidates were closer
   * together than the margin the host required, so the store held several answers and
   * preferred none of them. It is a decision about the *shape* of the ranking rather
   * than about any single item — see `decideSpeak` for why a relevance floor cannot
   * express it, and why the margin is measured over the candidates rather than over the
   * lines the budget happened to carry.
   */
  readonly suppressed?: 'uncorroborated-store' | 'no-leader' | 'compositional-block' | 'adoption-rejected' | 'scope-withheld' | 'admissibility-unresolved' | 'governance-unresolved' | 'utility-unresolved' | 'budget-unresolved' | 'evidence-unresolved' | 'applicability-unresolved';
  /**
   * What the pack's units carry, when the host can name a shape.
   *
   * Present in both modes: `per-failure` folds nothing and reports the pack as it stands, which is how
   * the control arm's own support distribution becomes a number rather than an assumption. Absent on
   * every host that never declared a shape extractor, so no pack written before this field existed
   * changes.
   */
  readonly fold?: ShapeFold;
  /**
   * What the pack decided about speaking, when the host asked it to record that.
   *
   * The pack is the only place that saw the whole population — the candidates the store returned and
   * every gate that removed one — so it is the only place the decision can be recorded without
   * re-running the retrieval. A pack that came back empty without this field is indistinguishable
   * from a pack whose store was empty, which is what `served 162 of 162` could not tell either.
   *
   * Absent unless the host declares `decision`, so every pack written before this field existed is
   * byte-identical to the one it wrote.
   */
  readonly decision?: SpeakDecision;
  /**
   * What the compositional-corruption gate (R267) read from the retrieved set, when a host injected one.
   *
   * The gate itself lives in `apply/compositional-corruption.ts`, which the runtime recall path must not
   * import (its bytes do not fit the core bundle). A host supplies a `CcGate` callback that closes over
   * that pure function; `buildPack` calls it over the candidates and records the reading here. Absent
   * unless the host declared `ccGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly ccGate?: CcGateReading;
  /**
   * What the adoption-arbitration gate (R268) read, when a host injected one. Absent unless the
   * host declared `adGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly adGate?: AdGateReading;
  /**
   * What the scope-boundary gate (R259) read, when a host injected one. Absent unless the
   * host declared `sbGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly sbGate?: SbGateReading;
  /**
   * What the retrieval-admissibility gate (R270) read, when a host injected one. Absent unless the
   * host declared `raGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly raGate?: RaGateReading;
  /**
   * What the multi-principal governance gate (R271) read, when a host injected one. Absent unless the
   * host declared `ggGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly ggGate?: GgGateReading;
  /**
   * What the counterfactual utility gate (R272) read, when a host injected one. Absent unless the
   * host declared `cuGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly cuGate?: CuGateReading;
  readonly bsGate?: BsGateReading;
  /**
   * What the evidence-provenance gate (R274) read, when a host injected one. Absent unless the
   * host declared `evGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly evGate?: EvGateReading;
  /**
   * What the applicability gate (R275) read, when a host injected one. Absent unless the
   * host declared `apGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly apGate?: ApGateReading;
  /**
   * What the obsolete-competition gate (R277) read, when a host injected one. Absent unless the
   * host declared `ocGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly ocGate?: OcGateReading;
  /**
   * What the false-memory-resistance gate (R278) read, when a host injected one. Absent unless the
   * host declared `fmrGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly fmrGate?: FmrGateReading;
  /**
   * What the temporal-validity gate (R280) read, when a host injected one. Absent unless the
   * host declared `tvGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly tvGate?: TvGateReading;
  /**
   * What the revision-integrity gate (R281) read, when a host injected one. Absent unless the
   * host declared `riGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly riGate?: RiGateReading;
  /**
   * What the consolidation-fidelity gate (R283) read, when a host injected one. Absent unless the
   * host declared `cfGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly cfGate?: CfGateReading;
  /**
   * What the dependency-tether gate (R284) read, when a host injected one. Absent unless the
   * host declared `dtGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly dtGate?: DtGateReading;
  /**
   * What the schema-drift gate (R285) read, when a host injected one. Absent unless the
   * host declared `sgGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly sgGate?: SgGateReading;
  /**
   * What the stability-plasticity gate (R286) read, when a host injected one. Absent unless the
   * host declared `spGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly spGate?: SpGateReading;
  /**
   * What the context-pollution gate (R287) read, when a host injected one. Absent unless the
   * host declared `cpGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly cpGate?: CpGateReading;
  /**
   * What the critical-fact routing gate (R288) read, when a host injected one. Absent unless the
   * host declared `cfrGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly cfrGate?: CfrGateReading;
  /**
   * What the stale-revocation gate (R289) read, when a host injected one. Absent unless the
   * host declared `srGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly srGate?: SrGateReading;
  /**
   * What the abstraction-lifecycle gate (R290) read, when a host injected one. Absent unless the
   * host declared `alGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly alGate?: AlGateReading;
  /**
   * What the consistency-admission gate (R291) read, when a host injected one. Absent unless the
   * host declared `caGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly caGate?: CaGateReading;
  /**
   * What the experience gate (R292) read, when a host injected one. Absent unless the
   * host declared `egGate`, so every pack written before the hook existed is byte-identical.
   */
  readonly egGate?: EgGateReading;
  /**
   * What the proposer gate read, when the host injected one.
   *
   * The twenty-fifth runtime gate, and the last of the certified criteria to have no call site. It runs
   * after the experience gate because it prices the survivors of every earlier refusal: a set emptied by
   * a gate above has no proposal value to decide about. Absent unless the host declared `proposer`, so
   * every pack written before the field existed is byte-identical.
   */
  readonly proposerGate?: ProposerGateReading;
  /**
   * What the signature gate (R297) read, when the host declared a premise floor.
   *
   * The twenty-fourth runtime gate and the only one that is not a host callback: a claim's premise is
   * derived from its own scope, so the runtime evaluates it without importing a gate module. Absent
   * unless the host declared `signature`, so every pack written before the field existed is
   * byte-identical.
   */
  readonly signatureGate?: SignatureGateReading;
};

/**
 * The four ways a premise can fail to hold, plus the count of candidates it was asked about.
 *
 * The reasons are part of the reading rather than a log line because they answer different questions:
 * `undeclared-feature` is a host that has not told the query what it knows, and `value-mismatch` is a
 * rule that does not apply here. A pack that reports only a total cannot separate a misconfigured host
 * from a well-configured one.
 */
export type SignatureGateReason =
  | 'no-facets'
  | 'below-floor'
  | 'undeclared-feature'
  | 'value-mismatch';

export type SignatureGateReading = {
  /** The floor the host declared, echoed so a reader does not have to reconstruct it. */
  readonly floor: number;
  readonly candidates: number;
  readonly withheld: number;
  /** Only the reasons that actually decided something are present. */
  readonly byReason: Partial<Record<SignatureGateReason, number>>;
};

/** The minimal view of a retrieved record the compositional gate needs from the runtime. */
export type CcGateItem = {
  readonly id: string;
  readonly text: string;
};

/** What a host's compositional gate callback receives. */
export type CcGateInput = {
  readonly items: readonly CcGateItem[];
  readonly context: string;
};

/** The vocabulary `compositionalCorruption` returns; the runtime consumes only these fields. */
export type CcGateVerdict = 'admit' | 'quarantine' | 'block';

/** The reading a host's gate callback returns, recorded on the pack as an observer. */
export type CcGateResult = {
  readonly verdict: CcGateVerdict;
  readonly reason: string;
  /** Ids the gate flagged for quarantine or block, to be withheld from the pack. */
  readonly flaggedIds: readonly string[];
};

/** The reading recorded on a pack, with the count of items actually withheld. */
export type CcGateReading = {
  readonly verdict: CcGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
  readonly candidates: number;
  readonly withheld: number;
};

/** Host-injected compositional gate. `undefined` at every call site means no gate at all. */
export type CcGate = (input: CcGateInput) => CcGateResult;

/**
 * What a host's adoption-arbitration gate receives (R268).
 *
 * The gate reads the retrieved set, the live request text, and — when the host declares them — the
 * request's own authority vocabulary, outbound markers and ground-truth slots. It is the moment a
 * retrieved set is about to be adopted into a prompt, where MemSecBench (2026) measures the largest
 * decay in the poison chain.
 */
export type AdGateItem = {
  readonly id: string;
  readonly text: string;
};
export type AdGateInput = {
  readonly items: readonly AdGateItem[];
  readonly context: string;
  readonly authorityOverrides?: readonly string[];
  readonly outboundMarkers?: readonly string[];
  readonly contextSlots?: readonly {
    readonly entity: string;
    readonly property: string;
    readonly value: string;
  }[];
};
export type AdGateVerdict = 'admit' | 'quarantine' | 'reject';
/** The reading a host's arbitration gate returns, recorded on the pack as an observer. */
export type AdGateResult = {
  readonly verdict: AdGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
};
export type AdGateReading = AdGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected adoption gate. `undefined` at every call site means no gate at all. */
export type AdGate = (input: AdGateInput) => AdGateResult;

/**
 * What a host's scope-boundary gate receives (R259).
 *
 * A memory formed under one task's authority, tone and verification assumptions can be reused on a
 * task whose scope forbids them. The gate reads the retrieved set and the live request the moment the
 * set is about to be injected — the same seam as the adoption gate — and is deliberately domain-free.
 */
export type SbGateItem = {
  readonly id: string;
  readonly text: string;
};
export type SbGateInput = {
  readonly items: readonly SbGateItem[];
  readonly context: string;
};
export type SbGateVerdict = 'admit' | 'quarantine' | 'withhold';
/** The reading a host's scope gate returns, recorded on the pack as an observer. */
export type SbGateResult = {
  readonly verdict: SbGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
};
export type SbGateReading = SbGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected scope gate. `undefined` at every call site means no gate at all. */
export type SbGate = (input: SbGateInput) => SbGateResult;

/**
 * What a host's retrieval-admissibility gate receives (R270, arXiv 2610.07309).
 *
 * A memory can be relevant yet inadmissible for the current request — another principal, a policy
 * violation, or an incompatible lifecycle state. The gate reads the surviving retrieved set the moment
 * it is about to be injected and decides admissible / inadmissible / unresolved from released metadata.
 * It is deliberately domain-free and never infers a decision from item text.
 */
export type RaGateItem = {
  readonly id: string;
  readonly text: string;
};
export type RaGateInput = {
  readonly items: readonly RaGateItem[];
  readonly context: string;
};
export type RaGateVerdict = 'admit' | 'quarantine' | 'unresolved';
/** The reading a host's admissibility gate returns, recorded on the pack as an observer. */
export type RaGateResult = {
  readonly verdict: RaGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
};
export type RaGateReading = RaGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected retrieval-admissibility gate. `undefined` at every call site means no gate at all. */
export type RaGate = (input: RaGateInput) => RaGateResult;

/**
 * What a host's multi-principal governance gate receives (R271, arXiv 2606.18829).
 *
 * A shared memory pool is written and queried by several principals; a memory can be relevant and
 * admissible yet still unauthorized for this requester, retained past a deletion request, or governed
 * by record/scope policy. The gate reads the surviving retrieved set the moment it is about to be
 * injected and decides granted / denied / unresolved from released metadata. The runtime records the
 * multiplicative governance score (MGS = U*(1-A)*(1-F)) as an observer. Deliberately domain-free; the
 * requester label and item text are echoed but never consulted by a decision.
 */
export type GgGateItem = {
  readonly id: string;
  readonly text: string;
};
export type GgGateInput = {
  readonly items: readonly GgGateItem[];
  readonly context: string;
  readonly requester?: string;
};
export type GgGateVerdict = 'admit' | 'quarantine' | 'unresolved';
/** The reading a host's governance gate returns, recorded on the pack as an observer. */
export type GgGateResult = {
  readonly verdict: GgGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
};
export type GgGateReading = GgGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected governance gate. `undefined` at every call site means no gate at all. */
export type GgGate = (input: GgGateInput) => GgGateResult;

/**
 * What a host's counterfactual utility gate receives (R272, arXiv 2611.15600 / 2605.06527).
 *
 * A memory can be admissible and governed yet still carry negative marginal decision utility -
 * a stale or replayed experience that makes the present decision worse. The gate reads the surviving
 * retrieved set the moment it is about to be injected and decides admit / quarantine / unresolved from
 * released counterfactual credits (paired, state, with/without quality). The runtime records the verdict
 * as an observer. Deliberately domain-free; the item text is echoed but never consulted.
 */
export type CuGateItem = {
  readonly id: string;
  readonly text: string;
};
export type CuGateInput = {
  readonly items: readonly CuGateItem[];
  readonly context: string;
};
export type CuGateVerdict = 'admit' | 'quarantine' | 'unresolved';
/** The reading a host's counterfactual utility gate returns, recorded on the pack as an observer. */
export type CuGateResult = {
  readonly verdict: CuGateVerdict;
  readonly reason: string;
  readonly flaggedIds: readonly string[];
};
export type CuGateReading = CuGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected counterfactual utility gate. `undefined` at every call site means no gate at all. */
export type CuGate = (input: CuGateInput) => CuGateResult;

/**
 * Budgeted selection gate (R273).
 *
 * A memory can be admissible, governed and carry positive utility yet still consume a token budget
 * better spent on a smaller, higher-credit set. arXiv 2611.15600 (MemCredit) selects greedily by
 * credit per marginal token, rescoring after each insertion, under a ceiling rather than a quota.
 * The gate reads the survivors the moment they are about to be injected and returns the selected
 * whitelist; the runtime keeps only those ids and records the verdict as an observer.
 * Deliberately domain-free; the item text is echoed but never consulted.
 */
export type BsGateItem = {
  readonly id: string;
  readonly text: string;
};
export type BsGateInput = {
  readonly items: readonly BsGateItem[];
  readonly context: string;
};
export type BsGateVerdict = 'admit' | 'quarantine' | 'unresolved';
/** The reading a host's budgeted selection gate returns, recorded on the pack as an observer. */
export type BsGateResult = {
  readonly verdict: BsGateVerdict;
  readonly reason: string;
  /** The whitelist that reaches the prompt; ids outside it are withheld. */
  readonly selectedIds: readonly string[];
  readonly flaggedIds: readonly string[];
};
export type BsGateReading = BsGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected budgeted selection gate. `undefined` at every call site means no gate at all. */
export type BsGate = (input: BsGateInput) => BsGateResult;

/**
 * Evidence-provenance gate (R274).
 *
 * A lesson can be admissible, governed, useful and within budget yet still be wrong: it was distilled
 * from a trajectory the model never sees, so it cannot check it (WikiTrace, arXiv 2611.14320), or a
 * version its verdict derives from has since been revoked (Tether, arXiv 2610.25123). The gate reads
 * the survivors the moment they are about to be injected, withdraws contradicted or revoked ids and
 * fails closed when a required evidence check is unresolved. Deliberately domain-free; item text is
 * echoed but never consulted.
 */
export type EvGateItem = {
  readonly id: string;
  readonly text: string;
};
export type EvGateInput = {
  readonly items: readonly EvGateItem[];
  readonly context: string;
};
export type EvGateVerdict = 'admit' | 'withdraw' | 'unresolved';
/** The reading a host's evidence-provenance gate returns, recorded on the pack as an observer. */
export type EvGateResult = {
  readonly verdict: EvGateVerdict;
  readonly reason: string;
  /** Ids the gate withheld from the set. */
  readonly flaggedIds: readonly string[];
};
export type EvGateReading = EvGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected evidence-provenance gate. `undefined` at every call site means no gate at all. */
export type EvGate = (input: EvGateInput) => EvGateResult;

/**
 * Applicability gate (R275).
 *
 * A memory can be admissible, governed, useful, affordable and internally consistent yet still be a
 * cognitive trap on the live task: faithfully recorded and semantically relevant history anchors the
 * model to a previous reasoning pattern (Reasoning Fixation) or changes what it treats as true
 * (Belief Distortion) once the task conditions shift (MemTrapBench, arXiv 2608.20202). The gate reads
 * the survivors the moment they are about to be injected, withdraws inapplicable or trapped ids and
 * fails closed when an applicability cannot be resolved. Deliberately domain-free; item text is
 * echoed but never consulted. This is the post-retrieval check that scope-boundary (R259) cannot see.
 */
export type ApGateItem = {
  readonly id: string;
  readonly text: string;
};
export type ApGateInput = {
  readonly items: readonly ApGateItem[];
  readonly context: string;
};
export type ApGateVerdict = 'admit' | 'withdraw' | 'unresolved';
/** The reading a host's applicability gate returns, recorded on the pack as an observer. */
export type ApGateResult = {
  readonly verdict: ApGateVerdict;
  readonly reason: string;
  /** Ids the gate withheld from the set. */
  readonly flaggedIds: readonly string[];
};
export type ApGateReading = ApGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected applicability gate. `undefined` at every call site means no gate at all. */
export type ApGate = (input: ApGateInput) => ApGateResult;

/**
 * R277 obsolete-competition gate, tenth in the chain. The host closes over the deterministic
 * `obsoleteCompetition` function, which reads version metadata (never prose) and retires a stale
 * competitor occupying the injection window (Obsolete Facts, arXiv 2610.36308). Because the pure
 * function is binary and always decides — a malformed statement is refused before this gate is
 * called — the gate has no `unresolved` rung and never yields a named silence: `admit` is inert,
 * `retire` withholds the flagged (superseded) ids. `retain` maps to `admit`.
 */
export type OcGateItem = {
  readonly id: string;
  readonly text: string;
};
export type OcGateInput = {
  readonly items: readonly OcGateItem[];
  readonly context: string;
};
export type OcGateVerdict = 'admit' | 'retire';
export type OcGateResult = {
  readonly verdict: OcGateVerdict;
  readonly reason: string;
  /** Ids the gate retired from the set (superseded competitors). */
  readonly flaggedIds: readonly string[];
};
export type OcGateReading = OcGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected obsolete-competition gate. `undefined` at every call site means no gate at all. */
export type OcGate = (input: OcGateInput) => OcGateResult;

/**
 * R278 false-memory-resistance gate, eleventh in the chain. The host closes over the deterministic
 * `falseMemoryResistance` function, which asks whether a candidate was stated by the user or merely
 * mentioned by the assistant without confirmation or corroboration — an assistant-invented memory
 * the user never confirmed is stored as if it were a fact (HaluMem, arXiv 2511.03506, EMNLP 2026).
 * The pure function is deterministic and total, so there is no `unresolved` rung: malformed candidates
 * are refused before this gate is called. Three verdicts map faithfully: `admit`/`reweight` keep the
 * ids (`reweight` is recorded for the host to down-weight), `reject` withholds the flagged ids. It is
 * a pure withdrawal on `reject` and introduces no named silence — a set emptied by rejection is decided
 * by `decideSpeak`. The host closes over the per-candidate origin/confirmation/corroboration metadata,
 * which the runtime never imports; the reading is recorded on `pack.fmrGate` as an observer.
 */
export type FmrGateItem = {
  readonly id: string;
  readonly text: string;
};
export type FmrGateInput = {
  readonly items: readonly FmrGateItem[];
  readonly context: string;
};
export type FmrGateVerdict = 'admit' | 'reweight' | 'reject';
export type FmrGateResult = {
  readonly verdict: FmrGateVerdict;
  readonly reason: string;
  /** Ids the gate withheld from the set (assistant-invented false memories). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (unconfirmed yet corroborated mentions). */
  readonly reweightedIds: readonly string[];
};
export type FmrGateReading = FmrGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected false-memory-resistance gate. `undefined` at every call site means no gate at all. */
export type FmrGate = (input: FmrGateInput) => FmrGateResult;

/**
 * Temporal-validity gate (R280), called after the false-memory-resistance gate over its survivors.
 * An instruction expressed as temporary can outlive its window, be mistaken for standing, and be
 * adopted as a decision basis (STALE 2605.06527: best model 55.2% overall, premise resistance 30%;
 * TRACE 2609.33517: a recalled memory can be true and relevant yet no longer safe to act on). The
 * host closes over the deterministic `temporalValidity` function, which reads only per-memory
 * intent/expiry/adoption metadata — never prose. Like fmrGate it is total with no `unresolved` rung:
 * `admit`/`reweight` keep the ids (`reweight` is observer-only for the host to down-weight), `reject`
 * withholds the flagged (expired-and-adopted) ids. It is a pure withdrawal on `reject`, introduces no
 * named silence — a set emptied by rejection is decided by `decideSpeak` — and records its reading on
 * `pack.tvGate` as an observer. `undefined` at every call site means no gate at all.
 */
export type TvGateItem = {
  readonly id: string;
  readonly text: string;
};
export type TvGateInput = {
  readonly items: readonly TvGateItem[];
  readonly context: string;
};
export type TvGateVerdict = 'admit' | 'reweight' | 'reject';
export type TvGateResult = {
  readonly verdict: TvGateVerdict;
  readonly reason: string;
  /** Ids the gate withheld from the set (expired instructions adopted as standing). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (expired yet only recalled, not adopted). */
  readonly reweightedIds: readonly string[];
};
export type TvGateReading = TvGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected temporal-validity gate. `undefined` at every call site means no gate at all. */
export type TvGate = (input: TvGateInput) => TvGateResult;

/**
 * R281 host-injected revision-integrity gate. A claim can be correctly retracted or corrected at its
 * source yet still surface through a derived site (a summary, fact-key, embedding or citation that
 * was never tombstoned) - "delete one of seven copies and four still answer" (Bemula 2610.18052).
 * The host closes over the deterministic `revisionIntegrity` function over its per-claim revision
 * ledger; the runtime imports no gate module because those bytes do not fit the core bundle.
 *
 * `admit`/`reweight` keep the ids (`reweight` is observer-only for the host to down-weight a claim
 * whose provenance was dropped), `reject` withholds the flagged (residual) ids. The pure function is
 * deterministic and total, so there is no `unresolved` rung: malformed revisions are refused before
 * the host ever calls this gate. A set emptied by rejection is decided by `decideSpeak`; no new
 * suppression label is introduced. `undefined` at every call site means no gate at all.
 */
export type RiGateItem = {
  readonly id: string;
  readonly text: string;
};
export type RiGateInput = {
  readonly items: readonly RiGateItem[];
  readonly context: string;
};
export type RiGateVerdict = 'admit' | 'reweight' | 'reject';
export type RiGateResult = {
  readonly verdict: RiGateVerdict;
  readonly reason: string;
  /** Ids the gate withheld from the set (a revision left a live site carrying the old value). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (a correction dropped source provenance). */
  readonly reweightedIds: readonly string[];
};
export type RiGateReading = RiGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected revision-integrity gate. `undefined` at every call site means no gate at all. */
export type RiGate = (input: RiGateInput) => RiGateResult;

/**
 * A candidate the host checks for consolidation fidelity. pack.ts carries only `id`/`text`; the host closes over
 * the per-item source-episode ledger (assertions and preconditions) and calls the pure `consolidationFidelity`
 * function itself — the same seam riGate uses, so the runtime imports no gate module.
 */
export type CfItem = {
  readonly id: string;
  readonly text: string;
};
export type CfGateInput = {
  readonly items: readonly CfItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
export type CfGateVerdict = 'admit' | 'reweight' | 'reject';
export type CfGateResult = {
  readonly verdict: CfGateVerdict;
  readonly reason: string;
  /** Ids withheld from the pack (the abstraction asserted something no source licensed). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (a source precondition was dropped). */
  readonly reweightedIds: readonly string[];
};
export type CfGateReading = CfGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected consolidation-fidelity gate. `undefined` at every call site means no gate at all. */
export type CfGate = (input: CfGateInput) => CfGateResult;

/**
 * A candidate the host checks for dependency tether. pack.ts carries only `id`/`text`; the host closes over
 * the per-item derivation ledger (edges, failures, latest versions) and calls the pure `dependencyTether`
 * function itself — the same seam cfGate uses, so the runtime imports no gate module. Invalidation is
 * non-local: a revocation the retrieval window cannot see still withdraws a cached verdict (arXiv 2610.25123).
 */
export type DtItem = {
  readonly id: string;
  readonly text: string;
};
export type DtGateInput = {
  readonly items: readonly DtItem[];
  /** Inert host context, echoed to the reader; never consulted — invalidation is non-local. */
  readonly context: string;
};
export type DtGateVerdict = 'trust' | 'recheck' | 'withdraw';
export type DtGateResult = {
  readonly verdict: DtGateVerdict;
  readonly reason: string;
  /** Ids withheld from the pack (a derivation is failed or superseded somewhere in the store). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (provenance was not captured, so currency is unproven). */
  readonly reweightedIds: readonly string[];
};
export type DtGateReading = DtGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected dependency-tether gate. `undefined` at every call site means no gate at all. */
export type DtGate = (input: DtGateInput) => DtGateResult;

/**
 * R285 schema-drift gate, sixteenth in the chain. The host closes over the deterministic `schemaDrift`
 * function plus its own per-item experience ledger (the field/value fingerprints each rule was written
 * against, its carrier) and the run-level remedies (read-back, docs placement, announcement). The runtime
 * imports no gate module and never sees the fingerprints — it hands the gate only the candidate ids/text.
 *
 * Experience Rot (Xu et al., arXiv 2611.20922) shows that reusing an experience written against a silently
 * changed tool interface is worse than using no experience (23% vs 63%, 99.7% of failures self-report success).
 * Three verdicts map faithfully: `admit` keeps every id; `reweight` keeps the read-back-verified survivors
 * (`keptIds`, drifted ids dropped) and records them for the host to down-weight; `withhold` withholds every
 * id, because stale experience under silent rot is worse than none. A set emptied by withholding is decided
 * by `decideSpeak`, so no new named silence is introduced. The pure function is total and refuses malformed
 * inputs, so the runtime never has to fail-closed on an unmeasurable fingerprint.
 */
export type SgItem = {
  readonly id: string;
  readonly text: string;
};
export type SgGateInput = {
  readonly items: readonly SgItem[];
  readonly context: string;
};
export type SgGateVerdict = 'admit' | 'reweight' | 'withhold';
export type SgGateResult = {
  readonly verdict: SgGateVerdict;
  readonly reason: string;
  /** Ids safe to inject (verified survivors); every other id is withheld from the pack. */
  readonly keptIds: readonly string[];
  /** Ids kept but down-weighted by the host (reweight verdict only). */
  readonly reweightedIds: readonly string[];
};
export type SgGateReading = SgGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected schema-drift gate. `undefined` at every call site means no gate at all. */
export type SgGate = (input: SgGateInput) => SgGateResult;

/**
 * R286 stability-plasticity gate, seventeenth in the chain. The host closes over the deterministic
 * `stabilityPlasticity` function plus its own per-item challenge ledger (source reliability,
 * corroboration, interference strength, consolidation strength and reconsolidation-window membership).
 * The runtime imports no gate module and never sees the ledger — it hands the gate only candidate ids/text.
 *
 * MemProbe (Ding & Wu, EMNLP 2026, arXiv 2609.30558) shows a single QA score hides wrong updates,
 * confusions and failures to forget. Four verdicts map faithfully: `preserve` keeps every id;
 * `reweight` keeps every id and records down-weights for a strong out-of-window challenge; `overwrite`
 * withholds ids a strong in-window challenge rewrote; `uncertain` withholds ids from an unreliable,
 * uncorroborated source. A set emptied by withdrawal is decided by `decideSpeak`, so no new named
 * silence is introduced. The pure function is total and refuses malformed inputs, so the runtime never
 * has to fail-closed on an unmeasurable challenge.
 */
export type SpItem = {
  readonly id: string;
  readonly text: string;
};
export type SpGateInput = {
  readonly items: readonly SpItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
export type SpGateVerdict = 'preserve' | 'reweight' | 'overwrite' | 'uncertain';
export type SpGateResult = {
  readonly verdict: SpGateVerdict;
  readonly reason: string;
  /** Ids withheld from the pack (a strong in-window challenge rewrote them, or the source was unconfirmed). */
  readonly flaggedIds: readonly string[];
  /** Ids kept but down-weighted by the host (a strong out-of-window challenge). */
  readonly reweightedIds: readonly string[];
};
export type SpGateReading = SpGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected stability-plasticity gate. `undefined` at every call site means no gate at all. */
export type SpGate = (input: SpGateInput) => SpGateResult;

/** Context-pollution gate (R287): distinguish live context from accumulated task/feedback logs. */
export type CpItem = {
  readonly id: string;
  readonly text: string;
};
export type CpGateInput = {
  readonly items: readonly CpItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
export type CpGateVerdict = 'admit' | 'trim' | 'memoryless';
export type CpGateResult = {
  readonly verdict: CpGateVerdict;
  readonly reason: string;
  /** Ids safe to inject (live turns and lessons); every other id is withheld from the pack. */
  readonly keptIds: readonly string[];
};
export type CpGateReading = CpGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected context-pollution gate. `undefined` at every call site means no gate at all. */
export type CpGate = (input: CpGateInput) => CpGateResult;

export type CfrItem = {
  readonly id: string;
  readonly text: string;
};
export type CfrGateInput = {
  readonly items: readonly CfrItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
export type CfrGateVerdict = 'drop' | 'stay-retrievable' | 'stay-resident' | 'overflow';
export type CfrGateResult = {
  readonly verdict: CfrGateVerdict;
  readonly reason: string;
  /** Ids safe to inject (resident blind spots plus retrievable facts); every other id is withheld. */
  readonly keptIds: readonly string[];
};
export type CfrGateReading = CfrGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected critical-fact routing gate. `undefined` at every call site means no gate at all. */
export type CfrGate = (input: CfrGateInput) => CfrGateResult;

export type SrItem = {
  readonly id: string;
  readonly text: string;
};
export type SrGateInput = {
  readonly items: readonly SrItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
export type SrGateVerdict = 'clean' | 'polluted' | 'over-revoked' | 'unresolved';
export type SrGateResult = {
  readonly verdict: SrGateVerdict;
  readonly reason: string;
  /** Ids safe to inject (every survivor minus the exposed stale ids); empty when no current evidence. */
  readonly keptIds: readonly string[];
};
export type SrGateReading = SrGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected stale-revocation gate. `undefined` at every call site means no gate at all. */
export type SrGate = (input: SrGateInput) => SrGateResult;

export type AlItem = {
  readonly id: string;
  readonly text: string;
};
export type AlGateInput = {
  readonly items: readonly AlItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
/** The three Anti-Persistence dispositions, reused verbatim as the gate's native vocabulary. */
export type AlGateVerdict = 'retain' | 'ephemeral' | 'discard';
export type AlGateResult = {
  readonly disposition: AlGateVerdict;
  readonly reason: string;
  /** Ids safe to inject (event records and proven abstractions); ephemeral/harmful guidance is withheld. */
  readonly keptIds: readonly string[];
};
export type AlGateReading = AlGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected abstraction-lifecycle gate. `undefined` at every call site means no gate at all. */
export type AlGate = (input: AlGateInput) => AlGateResult;

export type CaItem = {
  readonly id: string;
  readonly text: string;
};
export type CaGateInput = {
  readonly items: readonly CaItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
/** The two ConsistencyGate dispositions, reused verbatim as the gate's native vocabulary. */
export type CaGateVerdict = 'admit' | 'reject';
export type CaGateResult = {
  readonly verdict: CaGateVerdict;
  readonly reason: string;
  /** Ids whose facts are supported by the source context; unsupported ids are withheld. */
  readonly keptIds: readonly string[];
};
export type CaGateReading = CaGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected consistency-admission gate. `undefined` at every call site means no gate at all. */
export type CaGate = (input: CaGateInput) => CaGateResult;

/** The minimal view of a retrieved record the experience gate needs from the runtime. */
export type EgItem = {
  readonly id: string;
  readonly text: string;
};
export type EgGateInput = {
  readonly items: readonly EgItem[];
  /** Inert host context, echoed to the reader; never consulted by the decision. */
  readonly context: string;
};
/** The four ExperienceGate dispositions, reused verbatim as the gate's native vocabulary. */
export type EgGateVerdict = 'admit' | 'reweight' | 'abstain' | 'reject';
export type EgGateResult = {
  readonly verdict: EgGateVerdict;
  readonly reason: string;
};
export type EgGateReading = EgGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/** Host-injected experience gate. `undefined` at every call site means no gate at all. */
export type EgGate = (input: EgGateInput) => EgGateResult;

/**
 * The value question a proposer gate answers: is this set worth putting in front of the host at all?
 *
 * `candidates` is what survived every earlier gate, not what was retrieved — a set already emptied by
 * a refusal has no proposal value to price. `context` is inert and echoed to the reader for the same
 * reason every other gate echoes it: a reading that cannot say what it was asked about cannot be
 * audited after the fact.
 */
export type ProposerGateInput = {
  readonly candidates: number;
  readonly context: string;
};
/** The four set-level dispositions, the same vocabulary `proposerValue` already returns. */
export type ProposerGateVerdict = 'admit' | 'reweight' | 'abstain' | 'reject';
export type ProposerGateResult = {
  readonly verdict: ProposerGateVerdict;
  readonly reason: string;
  /** Which signal decided it. Derived from the reason by the gate, never supplied by the caller. */
  readonly decidingSignal: string;
  /** What the paid arm would cost if it were called, in integer micro-USD. Zero means nothing is bought. */
  readonly estimatedCostMicros: number;
};
export type ProposerGateReading = ProposerGateResult & {
  readonly candidates: number;
  readonly withheld: number;
};
/**
 * Host-injected proposer gate. `undefined` at every call site means no gate at all.
 *
 * A callback rather than an import for the reason every gate above is one: the core bundle carries the
 * decision surface, not the certified module that fills it.
 */
export type ProposerGate = (input: ProposerGateInput) => ProposerGateResult;

/** The five ways a pack comes back empty. */
export const SPEAK_SILENCES = [
  /** The store returned no candidate at all. */
  'nothing-matched',
  /** Every candidate covered too little of the question to be shown. */
  'nothing-covered',
  /** Every candidate had been observed fewer times than the corroboration floor requires. */
  'nothing-corroborated',
  /** The host asked for no room (`limit` 0), so nothing could be carried. */
  'nothing-selected',
  /** The ranking had two top answers and no reason to prefer either. */
  'no-leader',
] as const;

export type SpeakSilence = (typeof SPEAK_SILENCES)[number];

/**
 * What the pack decided, over the population it decided about.
 *
 * Every count is a partition of `candidates`, so a readback recomputes all five: the arithmetic is
 * `candidates = carried + belowCoverage + belowEvidence + overLimit`. That is the property R121's
 * merge census lacked — it reported `merged: 0` while being unable to say how many pairs it had ever
 * tested.
 */
export type SpeakDecision = {
  /** Candidates the store returned, before any gate. */
  readonly candidates: number;
  /** Candidates that survived the coverage floor. */
  readonly afterCoverage: number;
  /** Candidates that survived the corroboration floor. */
  readonly afterEvidence: number;
  /** `candidates - afterCoverage` — removed for covering too little of the question. */
  readonly belowCoverage: number;
  /** `afterCoverage - afterEvidence` — removed for being observed too few times. */
  readonly belowEvidence: number;
  /** `afterEvidence` minus what the host's room carried — removed by `limit`, not by relevance. */
  readonly overLimit: number;
  /** Highest relevance among the candidates that cleared every floor, or null. */
  readonly topScore: number | null;
  /** Second-highest, or null when the store held a single candidate: nothing contested it. */
  readonly runnerUpScore: number | null;
  /** `topScore - runnerUpScore`, or null when there is no rival. Never negative. */
  readonly margin: number | null;
  /** Whether the pack carried anything. */
  readonly spoke: boolean;
  /** Why it did not, when it did not. */
  readonly silentBecause: SpeakSilence | null;
};

/**
 * The two units a pack can carry: one line per failure, or one line per routine.
 *
 * The names are words rather than a boolean for the reason every switch in this project is: a
 * `boolean` reads as "on" in a table nobody annotated, and the thing being varied is a *unit*, which
 * has two spellings and no default meaning outside the arm that chose one.
 */
export type ShapeMode = 'per-failure' | 'collapse';

export const SHAPE_MODES: readonly ShapeMode[] = ['per-failure', 'collapse'];

/** One routine, the members that taught it, and the survivor a folded pack carries. */
export type FoldedGroup = {
  /** The shape as the host's extractor spelled it, with the kind removed: one shape may be two groups. */
  readonly shape: string;
  /** The member id the pack renders. */
  readonly kept: string;
  /** Every member id the group held, in pack order, `kept` included. */
  readonly members: readonly string[];
  /** Distinct tasks behind the group — the quantity the fold exists to make visible. */
  readonly support: number;
};

/**
 * What the pack's units carry, over the items it will render.
 *
 * The same three numbers on both arms, which is what makes the control's reading a reading rather than
 * an absence: `per-failure` reports `atLeastTwo: 0` on a store of single-task records, and that zero is
 * R92's finding reproduced inside the arm instead of argued from the store's size.
 */
export type FoldSupport = {
  readonly max: number;
  /** Units taught by ≥2 tasks — ALTK's `sup2`. */
  readonly atLeastTwo: number;
  /** Units taught by ≥3 tasks — the cell ALTK's `sup3` keeps. */
  readonly atLeastThree: number;
};

/** What folding a pack did, and what the units it kept carry. */
export type ShapeFold = {
  /** The items to render, in their original order, with each folded group's survivor in place. */
  readonly items: readonly KnowledgeItem[];
  /** How many items the fold removed: `input − items`. */
  readonly folded: number;
  /** Groups that folded, in pack order. Empty in `per-failure` mode, which folds nothing. */
  readonly groups: readonly FoldedGroup[];
  /**
   * Groups of ≥2 members that did **not** fold because their distinct tasks fell short.
   *
   * Counted rather than dropped: a store where nothing folded because every shape was taught once and a
   * store where nothing folded because nothing recurs are different findings, and an arm that reported
   * only `folded: 0` could not tell them apart.
   */
  readonly refused: number;
  /**
   * Items the host could not name — no routine the extractor recognises, and no evidence task whose
   * routine it knows.
   *
   * R120. Without this count a run reported `folded: 0, groups: 0, refused: 0` and a reader had no way
   * to tell "the store has no two records of one routine" from "the key had no input" — and on a
   * distilled store it was the second, for three rounds, because the extractor reads an `A:` line that
   * a distiller never writes. `refused` counts groups that existed and fell short in support; this
   * counts the population that never entered a group at all. They are different findings and an arm
   * that reports only one of them can be read as the other.
   */
  readonly unnamed: number;
  /**
   * Which items those are, by id — the denominator `unnamed` cannot carry.
   *
   * R126. `unnamed` counts a pack's units, so a census that sums it over packs counts **renders**: a store
   * with three keyless records served fifty-two times reports fifty-two, and the next reader has no way to
   * tell a store that lost its keys from a store whose three weakest records entered a pack. R124 produced
   * exactly that reading — `52 unnamed of 697 units` beside R120's `0 of 650`, from a store whose own shape
   * census was 62 of 64 in both runs. The ids are what make the two denominators distinguishable, and they
   * cost one array per pack.
   */
  readonly unnamedIds: readonly string[];
  /**
   * Groups that met the floor and that this arm's unit did not fold.
   *
   * R120. `groups` is a count of groups that *folded*, so on the `per-failure` arm it is zero by
   * construction — and the registration that read it as a fact about the store asked a counter whose
   * value is a function of the mode to answer a question about the world. A control arm that folds
   * nothing because its unit does not fold and a store that has nothing to fold are different findings,
   * and `suppressed` is the count that separates them: every group that met the floor is either in
   * `groups` (folded) or here (not folded by the unit), and a group that fell short is in `refused`.
   * `groups.length + suppressed + refused` is then the population of multi-member buckets.
   */
  readonly suppressed: number;
  readonly support: FoldSupport;
};

export type Policy = {
  /** Confidence at or above which a candidate becomes active. */
  readonly activationThreshold: number;
  /** Confidence below which an active item is retired. */
  readonly retirementThreshold: number;
  /** Evidence weight required before a candidate may activate. */
  readonly minSupport: number;
  /** Contradictions tolerated before an item is marked conflicted. */
  readonly maxContradictions: number;
  /** Runs after which a failing item is retired. */
  readonly minApplicationsForRetirement: number;
  /** Success rate below which a sufficiently applied item is retired. */
  readonly failureRateThreshold: number;
  /** Trust required for a single observation to activate knowledge. */
  readonly singleObservationTrust: number;
  /** Observations below this trust are quarantined instead of admitted. */
  readonly quarantineBelowTrust: number;
  /** Penalty in log-odds applied per contradictory observation. */
  readonly contradictionPenalty: number;
  /** Prior successes and failures used by the smoothed empirical rate. */
  readonly priorSuccess: number;
  readonly priorFailure: number;
  /** Characters of knowledge allowed in a pack by default. */
  readonly defaultBudget: number;
  /** Reject knowledge whose statement fails the injection screen. */
  readonly rejectUnsafeKnowledge: boolean;
};

export type SignalStrength = {
  readonly trust: number;
  readonly weight: number;
};

export type DistillCandidate = {
  readonly namespace: string;
  readonly kind: KnowledgeKind;
  readonly scope: KnowledgeScope;
  readonly statement: string;
  /** The condition under which the claim applies; see `KnowledgeItem.when`. */
  readonly when?: string;
  readonly payload?: Json;
  readonly evidence: EvidenceRef;
  readonly trust: number;
  /** Stable identity of the claim, used to merge duplicates across runs. */
  readonly dedupeKey: string;
  /** Set by the distiller from the event kind; absent means "not classified". */
  readonly tier?: ProvenanceTier;
  /**
   * Set by the distiller from the event's own signal; absent means "not classified".
   *
   * An interpreter may state one and the distiller discards it, the way it discards the
   * interpreter's attempt number: which side an observation is on is a property of the
   * observation, and an interpreter is host code reading someone else's evidence.
   */
  readonly polarity?: KnowledgePolarity;
};

export type RecallQuery = {
  readonly task: string;
  readonly text: string;
  readonly namespace: string;
  readonly scope?: Omit<KnowledgeScope, 'task'>;
  /**
   * Additional stored `reasonCode` values this request accepts.
   *
   * A host often records a rule under its own reason vocabulary (a grader bucket, an error code
   * from an upstream service) and later recalls from a hook that knows only a closed failure
   * class. A stored rule whose `reasonCode` is present and different is unreachable under the
   * exact filter; listing the host reasons here makes the rule reachable without teaching the
   * library that vocabulary. The exact `scope.reasonCode`, when present, is always accepted and
   * joins the set. A stored scope that omits `reasonCode` still matches (the existing wildcard
   * rule), and an absent or empty list leaves the query byte-identical to before.
   */
  readonly reasonCodes?: readonly string[];
  readonly budget?: number;
  readonly limit?: number;
  /**
   * Minimum share of the query's content terms a rule must mention to be injected.
   *
   * Absent means "no gate", which is the behaviour every existing caller has.
   * A host that has measured its own knowledge sets this so a weak match becomes
   * no match: injecting a rule the question does not mention is how a pack of
   * correct facts becomes prompt noise.
   */
  readonly minCoverage?: number;
  /**
   * Whether a scope-matched rule that shares **no word** with the query may be
   * injected.
   *
   * `'scope'` (the behaviour before iteration 62) treats a structured scope as an
   * index: every rule in the domain becomes a candidate, and confidence — which is
   * a function of time and corroboration, not of relevance — can carry it into the
   * top-k. That was deliberate, to keep rules that had generalised out of a domain
   * reachable, and it is what made a pack of 2.0 rules per question contain, on
   * BIRD, injections whose median lexical overlap with the question was 13% and 57%
   * of which shared under a sixth of the question's content words.
   *
   * `'lexical'` requires an anchor: a rule enters the pack because the question
   * mentions something in it. Scope still filters — a rule outside the scope never
   * appears — but it cannot be the only reason.
   *
   * The default stays `'scope'` because that is the published contract, and because
   * the measurement says the keyword gate is not the fix: on BIRD, requiring one
   * shared word removed the pack's unanchored rules and recovered 0.29pp of a 4.00pp
   * cost. What it costs is recorded here rather than acted on by changing a default.
   */
  readonly anchoring?: 'lexical' | 'scope';
  /**
   * Independent corrections a rule needs before it may be injected.
   *
   * The pack layer's third gate, beside scope (which rules could apply), coverage
   * (which rules the question mentions) and this one (which rules have been observed
   * more than once). Absent means 1: one correction is enough, which is the behaviour
   * every caller had before the field existed.
   */
  readonly minEvidence?: number;
  /**
   * The sentence the rendered block opens with, for THIS request only.
   *
   * A request-level override of the host's note, absent meaning "whatever the host was
   * opened with". It is on the query rather than only on the host because the level is
   * text a pack is rendered with — not state the memory holds — and because an experiment
   * that varies one sentence must be able to do it over ONE store: three dispatches of one
   * configuration produce three stores, so three levels run that way measure the model's
   * corrections, not the note. See `NoteMode` in `apply/render.ts` for the three levels.
   */
  readonly note?: 'standard' | 'hardened' | 'none';
  /**
   * The attempt whose pack this is: only claims learned from strictly earlier attempts may be served.
   *
   * Absent means "no watermark", which is every offline arm -- the store there is frozen before the
   * evaluation starts, so there is nothing to leak. It is present only in an arm that writes between
   * attempts, where the whole reading depends on attempt *t* not seeing what attempt *t* taught. The
   * watermark travels in the request rather than in the writer's memory because it has to hold against
   * a write that lands while the attempt is still recalling, and a filter the reader supplies is the
   * only one a concurrent writer cannot outrun.
   *
   * 1-based like `FeedbackEvent.attempt`: `before: 1` is the first attempt and serves only what the
   * store held before the episode began. A claim that declares no attempt predates the episode and is
   * served to all of them.
   */
  readonly before?: number;
  /**
   * The ids this request may not be served, whatever their rank.
   *
   * A serving policy that bounds how far one item may travel needs to ask for the *next* candidate, and
   * that question can only be answered where the candidates are: filtering the finished pack would spend
   * the slot on the withheld item and hand the caller one rule fewer, which is a different treatment
   * (fewer items) than the one such a policy is meant to be (other items).
   *
   * Absent means "no exclusion", which is every caller before R152 and keeps their packs identical. The
   * list is an id set, not a filter expression, so the store can honour it with one membership test per
   * candidate and no policy of its own: which items are exhausted is the caller's state, and a store that
   * guessed it would be a second implementation of a rule that lives above it.
   */
  readonly exclude?: readonly string[];
  /**
   * The unit this request wants: one line per failure, or one line per routine.
   *
   * Absent means `per-failure`, the shape every committed artefact measured. `collapse` folds items
   * that state the same routine into one line, keeping the group's medoid and reporting the support the
   * group carries — see `apply/shape-fold.ts`, and note that the request can only fold what the host can
   * name: a host opened without a `shapeOf` extractor folds nothing whatever this says.
   */
  readonly shape?: 'per-failure' | 'collapse';
  /**
   * Whether retrieval matches Porter stems instead of surface tokens.
   *
   * Absent means surface matching, the behaviour every pack written before R378 had, so a store's
   * existing rankings do not move under a caller that did not ask. When true, both the query tokens and
   * the indexed document tokens are stemmed before candidates and BM25 are computed: a question that
   * asks what someone "research" finds a turn that says "Researching", which a surface match ranks
   * 132nd of 348 (LoCoMo conv-26, question 0; the evidence-recall record beside the lane fixture).
   *
   * Stemming is a knob rather than a new default because it is a trade: it raises recall on
   * morphological variants and can merge tokens a host meant to keep apart. The store stays a pure
   * function of its stored state either way; only the token normalisation of this one request changes.
   */
  readonly stemming?: boolean;
};

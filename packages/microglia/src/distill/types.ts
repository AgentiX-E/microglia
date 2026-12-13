/**
 * Distillation: feedback events in, scoped knowledge out.
 *
 * The package is deliberately domain-blind. A domain pack supplies an
 * `Interpreter` that turns one event into zero or more claims; this layer owns
 * the parts that must behave identically in every domain — redaction, injection
 * screening, dedupe, generalisation, and the merge that accumulates evidence.
 */
import type {
  WriteAdmissionOptions,
  Clock,
  DistillCandidate,
  FeedbackEvent,
  KnowledgeItem,
  Policy,
  RandomSource,
  RunRecord,
} from '../protocol/index.js';
import type { MemoryPort } from '../memory/index.js';

export type InterpretContext = {
  readonly event: FeedbackEvent;
  readonly run: RunRecord | undefined;
};

/**
 * A domain pack's only required implementation.
 *
 * Returning `[]` is a valid answer and must not be treated as an error: most
 * feedback carries no reusable lesson, and a distiller that manufactures one
 * from every click is how a prompt becomes noise.
 *
 * `prefetch` is optional and carries no semantics: it is told the contexts the
 * batch is about to be interpreted with, and is free to do nothing. An
 * interpreter whose work is a model call uses it to pay the latency of the batch
 * concurrently while the results are still applied in corpus order, because a
 * serial loop over one call per event is dominated by the round trips rather
 * than by the reasoning.
 */
export type Interpreter = ((
  context: InterpretContext,
) => readonly DistillCandidate[] | Promise<readonly DistillCandidate[]>) & {
  prefetch?: (contexts: readonly InterpretContext[]) => Promise<void>;
};;

export type DistillOptions = {
  readonly memory: MemoryPort;
  readonly policy: Policy;
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly interpreter: Interpreter;
  /** Only events at or after this timestamp are read. */
  readonly since?: number;
  /** Safety valve for a first run over a large backlog. */
  readonly limit?: number;
  /** Allow a host to veto a claim before it is stored (e.g. policy filters). */
  readonly accept?: (candidate: DistillCandidate) => boolean;
  /**
   * Widen a claim to a domain-free scope when the same claim recurs in another
   * domain. Default true. Disabling it is how the ablation measures whether
   * generalisation contributes anything at all.
   */
  readonly generalize?: boolean;
  /**
   * Demote an active rule that a trusted new claim contradicts. Default true.
   *
   * Disabling it is how the ablation measures the module: with resolution off,
   * two conflicting rules both stay active and both reach the prompt.
   */
  readonly resolveContradictions?: boolean;
  /**
   * Abort on the first interpreter failure instead of counting it. Default false:
   * one unparseable model response should not discard the other two hundred
   * lessons in the batch, and the count is reported either way.
   */
  readonly strict?: boolean;
  /**
   * Write-side admission: decide against the nearest stored memories before an
   * item is created. Absent means off, which is the behaviour every lane before
   * this one measured, so an upgrade changes nothing until a host asks.
   *
   * On, it is asked only for a claim that would otherwise become a new item — the
   * exact-key merge and generalisation have already had it — and its pool is the
   * whole namespace rather than the candidate's task. That is the point: the
   * exact key carries the scope, so the same lesson re-derived on a second task
   * used to arrive as a second item, and two items carrying one observation each
   * corroborate nothing while a pack pays for both.
   *
   * The report counts what it decided: `merged` (an observation was added to an
   * existing item, with `rephrased` counting the cross-task ones) and `suppressed`
   * (the write changed nothing and was refused).
   */
  readonly admission?: WriteAdmissionOptions;
  /**
   * Which interpreter failures are about the run rather than about the event.
   *
   * A spent budget, an expired deadline, a revoked credential: these stop the batch instead of
   * becoming a `failed` count, because a batch that continued past one of them would write a
   * thinner store and report it as a store. The distinction cannot be drawn here — only the host
   * knows which errors its own interpreter raises — so the host supplies the test.
   */
  readonly fatal?: (error: unknown) => boolean;
  /**
   * What counts as the same thing twice: the claim, or the wording of it.
   *
   * `'family'` is the default and the point of R298. R294 measured the alternative on 7,000 recorded
   * BIRD questions: 93.6% of the entry ids carried two to five paraphrases of one claim, one id
   * covered two unrelated questions, and the train/dev intersection was zero. An identity that hashes
   * the statement counts a rewording as a discovery, so the store grows and every family stays too thin
   * for a recurrence threshold to reach.
   *
   * `'statement'` is the pre-R298 unit, kept because a host that published numbers under it must be able
   * to reproduce them. It is not a compatibility shim for a defect: it is the arm the ablation reads.
   */
  readonly identity?: 'family' | 'statement';
  /**
   * Refuse claims that assert something about a count, a total, an average or an extreme. Default
   * false, which is the behaviour every lane before R300 measured.
   *
   * R294 partitioned the recordings by exactly this marker and the aggregate half read −2.77pp on dev
   * and −1.85pp on train in both signs, against −0.23 and −0.34 for the rest; on dev the aggregate half
   * was the *easier* half, so the loss is content rather than difficulty. The refusal is a write-side
   * act because R299 showed no read-side gate can separate a harmful claim from a helpful one.
   *
   * The default is false, and R300 settled it: removing these claims from 800 paired dev packs moves
   * accuracy by −0.25pp [−1.50, +1.00], and on the 209 questions whose pack held one it moves it by
   * 0.00pp. The observational partition was selection. What the screen does buy is size — 8.75% of
   * packs lose their last claim, median 2 → 1, 18% fewer characters — at no measured accuracy cost,
   * which makes it a lever a host may pull and not a repair. No product default changes on this.
   */
  readonly rejectAggregates?: boolean;
  /**
   * How much of the smaller claim's wording the larger has to restate before they are one claim.
   *
   * The key groups and this decides, because a key cannot: "cancel before the order ships" and "never
   * cancel an order" share a namespace, a kind, a scope and a payload shape. The default of 0.6 sits
   * between two measured values on the register `consolidateKnowledge` was calibrated on (0.700 for its
   * one genuine repeat pair, 0.533 for the closest pair that is not). Zero is the shape-only arm: it is
   * the unit R297 replayed, and passing it is how the ablation prices the guard rather than asserting
   * its value.
   */
  readonly mergeFloor?: number;
};

export type DistillReport = {
  readonly events: number;
  readonly candidates: number;
  readonly created: number;
  readonly merged: number;
  readonly generalized: number;
  readonly superseded: number;
  readonly contradicted: number;
  readonly quarantined: number;
  readonly rejectedUnsafe: number;
  /** Claims citing an event other than the one being interpreted. */
  readonly rejectedBorrowed: number;
  /**
   * Claims refused because they assert something about a count.
   *
   * Only non-zero with `rejectAggregates` on, and kept apart from `rejectedUnsafe` because the two
   * answer different questions: one asks whether the store was attacked, the other how much of it was
   * cardinality. A reader deciding whether to ship the screen needs the second number alone.
   */
  readonly rejectedAggregate: number;
  readonly rejectedByHost: number;
  /** Events whose interpreter threw. Non-strict runs count them and continue. */
  readonly failed: number;
  /**
   * Claims that arrived with a condition the stored item already had, and a
   * different one.
   *
   * The merge keeps the first condition, so this count is the only place a reader
   * can see that the rule was learned under two descriptions of when it applies.
   */
  readonly conditionConflicts: number;
  /**
   * Claims that arrived with no domain.
   *
   * The store's share of domain-free items used to be one number with two causes: the interpreter
   * declined to scope the claim at the door, or generalisation earned the widening by finding it in
   * a second domain. They call for opposite fixes — a prompt or a host default on one side, a
   * widening policy on the other — so they are counted apart here and reconciled in the lane that
   * reports the store's shape.
   */
  readonly incomingWithoutDomain: number;
  /**
   * Writes refused because the claim was already stored under other words.
   *
   * Only non-zero with `admission` on. It is the write-side counterpart of the
   * census the pair lane reports: a number that says how much paraphrase pressure
   * the store absorbed without growing, and therefore how much of the pack the
   * old path would have spent twice.
   */
  readonly suppressed: number;
  /**
   * Claims merged into an item that another task had already stated.
   *
   * A subset of `merged`, and the one number that shows admission working across
   * the boundary the exact key cannot cross: one survivor, two tasks of support,
   * which is also what a corroboration gate asks for.
   */
  readonly rephrased: number;
  /**
   * Merges that absorbed a *different wording* of a claim already stored.
   *
   * The number the old unit reported as `created`. It is separate from `merged` because a second
   * observation of the same sentence is corroboration and a second sentence for the same observation is
   * paraphrase pressure, and only the second one is what splitting the store used to buy.
   */
  readonly mergedWording: number;
};

export type { Clock, DistillCandidate, FeedbackEvent, KnowledgeItem, Policy, RandomSource, RunRecord };
export type { MemoryPort };

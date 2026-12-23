/**
 * Knowledge lifecycle: fusion, admission, application, retirement.
 *
 * One rule governs this file: **a correction is evidence, not truth**. Nothing
 * a user does becomes active knowledge because they did it; it becomes active
 * because the aggregate evidence, weighted by source trust, clears a threshold,
 * and it stays active only while its observed applications succeed.
 *
 * The score is a log-odds fusion (the same shape Cortex uses for contradiction
 * resolution) multiplied by a smoothed empirical success factor. It is written
 * out rather than tuned into a single sigmoid because the two halves answer
 * different questions:
 *
 *   evidence     — is the claim supported by enough trusted observations?
 *   empirical    — when applied, did it actually help?
 */
import { contentKey } from './ids.js';
import { jsonEqual } from './hash.js';
import { clamp01, logit, sigmoid, smoothedRate } from './stats.js';
import { TIER_RANK } from './types.js';
import type {
  DistillCandidate,
  EvidenceRef,
  ProvenanceTier,
  Json,
  KnowledgeItem,
  KnowledgeKind,
  KnowledgePolarity,
  KnowledgeScope,
  KnowledgeStatus,
  Policy,
  RecallQuery,
} from './types.js';

const BASE_PRIOR = 0.35;

export function scopeKey(scope: KnowledgeScope): string {
  const parts = [
    scope.task,
    scope.domain ?? '',
    scope.schemaDigest ?? '',
    scope.intent ?? '',
    scope.field ?? '',
    scope.reasonCode ?? '',
  ];
  return parts.join('|');
}

export function dedupeKeyOf(
  candidate: Pick<DistillCandidate, 'namespace' | 'kind' | 'scope' | 'statement'>,
): string {
  const normalized = candidate.statement
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return contentKey(
    `${candidate.namespace}|${candidate.kind}|${scopeKey(candidate.scope)}|${normalized}`,
  );
}

/**
 * Whether a stored scope is reachable from a recall query.
 *
 * An absent dimension on the stored scope matches any filter value; two present values that
 * disagree reject. Rules learned under a host reason vocabulary can still be reached from a
 * failure hook that knows only a closed failure class by listing the host reasons in
 * `query.reasonCodes`; the exact `scope.reasonCode` joins that set, so a query with neither field
 * keeps the pre-R385 behaviour.
 */
export function scopeMatches(scope: KnowledgeScope, query: RecallQuery): boolean {
  if (scope.task !== query.task) return false;
  const filter = query.scope;
  if (filter?.domain !== undefined && scope.domain !== undefined && scope.domain !== filter.domain) {
    return false;
  }
  if (filter?.intent !== undefined && scope.intent !== undefined && scope.intent !== filter.intent) {
    return false;
  }
  if (filter?.field !== undefined && scope.field !== undefined && scope.field !== filter.field) {
    return false;
  }
  if (
    filter?.schemaDigest !== undefined &&
    scope.schemaDigest !== undefined &&
    scope.schemaDigest !== filter.schemaDigest
  ) {
    return false;
  }
  const allowedReasons = new Set<string>();
  if (filter?.reasonCode !== undefined) allowedReasons.add(filter.reasonCode);
  if (query.reasonCodes !== undefined) {
    for (const code of query.reasonCodes) allowedReasons.add(code);
  }
  if (
    allowedReasons.size > 0 &&
    scope.reasonCode !== undefined &&
    !allowedReasons.has(scope.reasonCode)
  ) {
    return false;
  }
  return true;
}

/**
 * Whether an attempt may read this claim: did every observation behind it come from an earlier one?
 *
 * The in-episode arm writes to the store *between* attempts, which turns one question into two — *did
 * the mechanism learn from what it just failed* and *did the pack serve it* — and makes a third answer
 * possible that is not learning at all: the pack contained the attempt's own lesson, because the write
 * landed before the recall. This predicate is what rules that out, and it is a pure function of the
 * claim's evidence, so it can be checked against a store a concurrent writer is extending.
 *
 * The three cases, and why each is decided the way it is:
 *
 *  - **no watermark** — every offline arm. The store was frozen before the first evaluation attempt, so
 *    there is nothing an attempt could leak to itself, and `undefined` must not mean "before 1": an
 *    upgrade cannot change what a published number measured.
 *  - **no attempt declared on any observation** — the claim was distilled offline and predates the
 *    episode. It is served. Reading the absence as "the latest attempt" would empty every store built
 *    before the run, which is the failure that looks exactly like memory that learned nothing.
 *  - **any declared attempt at or after the watermark** — withheld, and the quantifier is `every`
 *    rather than `some`: the unit the pack serves is the *item*, so a merged claim citing attempt 1 and
 *    attempt 3 has taught the model something attempt 3 said, whatever the rest of its support is.
 *
 * Attempts are 1-based, so `before: 1` is the first attempt and serves only what was learned before the
 * episode began. The comparison is `<` and not `<=` because an attempt is exactly what must be excluded.
 */
export function visibleBefore(
  item: Pick<KnowledgeItem, 'evidence'>,
  before: number | undefined,
): boolean {
  if (before === undefined) return true;
  return item.evidence.every((ref) => ref.attempt === undefined || ref.attempt < before);
}

/** Number of constrained dimensions; specificity is the tie-breaker in ranking. */
export function specificity(scope: KnowledgeScope): number {
  let count = 1;
  if (scope.domain !== undefined) count += 1;
  if (scope.schemaDigest !== undefined) count += 1;
  if (scope.intent !== undefined) count += 1;
  if (scope.field !== undefined) count += 1;
  if (scope.reasonCode !== undefined) count += 1;
  return count;
}

/**
 * How many distinct tasks stand behind a set of evidence rows.
 *
 * The grouping is the score's: a task contributes once, whatever its attempt
 * count, and evidence without a task falls back to its run. Exported on its own
 * because a readback has to count the same thing over a sample that is not a
 * `KnowledgeItem` — R55.0's `supportTasks` — and two implementations of one
 * definition is how a store and its census come to disagree.
 */
export function countDistinctTasks(
  evidence: readonly { readonly taskId?: string; readonly runId: string }[],
): number {
  const seen = new Set<string>();
  for (const entry of evidence) seen.add(entry.taskId ?? `run:${entry.runId}`);
  return seen.size;
}

/** How many distinct tasks stand behind an item. */
export function distinctTasks(item: KnowledgeItem): number {
  return countDistinctTasks(item.evidence);
}

export function scoreKnowledge(item: KnowledgeItem, policy: Policy, now = item.updatedAt): number {
  let logOdds = logit(BASE_PRIOR);
  // One task, one observation. Six attempts of the same task by the same user are
  // not six independent endorsements, and summing them let a single persistent
  // user clear the activation threshold alone. The strongest observation within a
  // task is kept, the weakest is dropped, and tasks are summed -- which is what
  // "independent evidence" means for a store whose evidence is user actions.
  // Evidence without a task falls back to its run id, so a host that never opened
  // a task keeps the previous one-run-one-observation behaviour exactly.
  const perTask = new Map<string, number>();
  for (const evidence of item.evidence) {
    const key = evidence.taskId ?? `run:${evidence.runId}`;
    const observed = perTask.get(key);
    if (observed === undefined || evidence.weight > observed) perTask.set(key, evidence.weight);
  }
  const odds = logit(clamp01(item.trust));
  for (const weight of perTask.values()) logOdds += weight * odds;
  logOdds -= item.contradictions * policy.contradictionPenalty;

  // A memory that has not been tested is not credited as if it had succeeded.
  const empirical = smoothedRate(item.succeeded, item.applied, 0.5, 2);
  const decay = validityDecay(item, now);
  return clamp01(sigmoid(logOdds) * (0.55 + 0.45 * empirical) * decay);
}

/**
 * Bitemporal decay: an item whose world-time validity has ended stops steering
 * answers without being deleted. This is what makes "that rule changed last
 * quarter" expressible, and what a plain vector store cannot represent.
 */
export function validityDecay(item: KnowledgeItem, now: number): number {
  if (now <= item.validUntil) return 1;
  // Half-life of 30 days past expiry, floored at 0.2 so an expired rule can be
  // re-asserted by fresh evidence instead of being permanently unreachable.
  const days = (now - item.validUntil) / 86_400_000;
  return Math.max(0.2, 0.5 ** (days / 30));
}

export type AdmissionDecision = {
  readonly status: KnowledgeStatus;
  readonly reason: string;
  readonly confidence: number;
};

/**
 * Decide whether a scored item may be activated.
 *
 * A retired item can be resurrected by new evidence. That is intentional: the
 * world changes, and a store that can only forget in one direction turns one bad
 * quarter into a permanent blind spot.
 */
export function decideStatus(item: KnowledgeItem, policy: Policy, now: number): AdmissionDecision {
  const confidence = scoreKnowledge(item, policy, now);
  if (item.status === 'quarantined') {
    // Preserve the reason that caused the quarantine; a generic "awaiting
    // review" would erase whether it was source trust or a manual hold.
    return { status: 'quarantined', reason: item.statusReason ?? 'awaiting-review', confidence };
  }
  if (item.contradictions > policy.maxContradictions) {
    return { status: 'conflicted', reason: 'contradiction-budget-exceeded', confidence };
  }
  if (
    item.applied >= policy.minApplicationsForRetirement &&
    smoothedRate(item.succeeded, item.applied) < policy.failureRateThreshold
  ) {
    return { status: 'retired', reason: 'observed-failure-rate', confidence };
  }
  if (item.status === 'active' && confidence < policy.retirementThreshold) {
    return { status: 'retired', reason: 'confidence-below-retirement', confidence };
  }
  // A lesson that arrived as prose may be stored and may count as evidence, but it
  // cannot activate on one task's word: text is the tier an articulate user can
  // write, and the promotion gate is the difference between hearing someone and
  // believing them.
  if (item.tier === 'user-text' && distinctTasks(item) < 2) {
    return { status: 'candidate', reason: 'needs-corroboration', confidence };
  }
  if (confidence >= policy.activationThreshold && item.support >= policy.minSupport) {
    return { status: 'active', reason: 'confidence-cleared', confidence };
  }
  if (item.status === 'retired') {
    return { status: 'retired', reason: 'insufficient-new-evidence', confidence };
  }
  return { status: 'candidate', reason: 'insufficient-evidence', confidence };
}

export function createKnowledgeItem(
  candidate: DistillCandidate,
  policy: Policy,
  now: number,
  id: string,
): KnowledgeItem {
  const quarantined = candidate.trust < policy.quarantineBelowTrust;
  const base: KnowledgeItem = {
    schema: 'microglia.knowledge/1',
    id,
    namespace: candidate.namespace,
    kind: candidate.kind,
    scope: candidate.scope,
    statement: candidate.statement,
    evidence: [candidate.evidence],
    support: candidate.evidence.weight,
    contradictions: 0,
    confidence: 0,
    trust: candidate.trust,
    validFrom: now,
    validUntil: Infinity,
    systemFrom: now,
    systemUntil: Infinity,
    status: quarantined ? 'quarantined' : 'candidate',
    applied: 0,
    succeeded: 0,
    createdAt: now,
    updatedAt: now,
    ...(candidate.when === undefined ? {} : { when: candidate.when }),
    ...(candidate.payload === undefined ? {} : { payload: candidate.payload }),
    ...(candidate.tier === undefined ? {} : { tier: candidate.tier }),
    ...(candidate.polarity === undefined ? {} : { polarity: candidate.polarity }),
    ...(quarantined ? { statusReason: 'source-trust-below-quarantine' } : {}),
  };
  const confidence = scoreKnowledge(base, policy, now);
  const decision = decideStatus({ ...base, confidence }, policy, now);
  return {
    ...base,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

/**
 * Would merging this observation change the item at all?
 *
 * Extracted from `mergeEvidence` so the two callers that need this answer share
 * one definition. The merge asks it to decide *what* to write; admission asks it
 * to decide *whether to write at all*, and a second copy of five conditions would
 * drift from the first the moment either is edited.
 *
 * False only when nothing would move:
 *
 *  - the observation is new (`feedbackId` not already cited) — more support;
 *  - the item is retired and the observation is trusted enough to rehabilitate
 *    it — the empirical ledger is reset, which is a change even with no new
 *    evidence;
 *  - the observation names a condition the item does not have yet;
 *  - the payloads disagree (a merge replaces the payload, so this is a change);
 *  - the observation is a stronger tier (an outcome measured on the same claim);
 *  - the item has no side yet and the observation names one.
 */
export function wouldChange(
  item: KnowledgeItem,
  candidate: DistillCandidate,
  policy: Policy,
): boolean {
  const rehabilitate =
    item.status === 'retired' && candidate.trust >= policy.singleObservationTrust;
  const duplicate = item.evidence.some(
    (entry) => entry.feedbackId === candidate.evidence.feedbackId,
  );
  const tier = strongestTier(item.tier, candidate.tier);
  const samePayload = jsonEqual(item.payload ?? null, candidate.payload ?? null);
  /**
   * A condition is adopted once and then held.
   *
   * The first observation that names a condition is the one the rule was learned
   * under; a later event restating the same claim is not evidence about scope, it is
   * the same claim again. An existing condition is therefore never overwritten, and a
   * *different* condition arriving later is counted by the distiller as a conflict
   * rather than silently replacing one of the two. Nothing to adopt means nothing
   * changed, which keeps this a no-op like any other repeat.
   */
  const adopts = item.when === undefined && candidate.when !== undefined;
  /**
   * A side is adopted once and then held, on the same argument as the condition above.
   *
   * An item written before the field existed has no side and a merge that knows one gives it one,
   * which is a change. An item that already has a side keeps it — including when the observation
   * arriving is from the other side, because a success that repeats a lesson learned from a failure
   * is support for the lesson and not evidence that it was learned from a success.
   */
  const adoptsSide = item.polarity === undefined && candidate.polarity !== undefined;
  return (
    !duplicate ||
    rehabilitate ||
    adopts ||
    adoptsSide ||
    !samePayload ||
    (tier !== undefined && tier !== item.tier)
  );
}

/**
 * Merge a new observation into an existing item.
 *
 * Identity is `dedupeKey`, not statement text: two phrasings of the same rule
 * must accumulate support rather than compete. The caller resolves the key, so
 * this function never has to guess.
 */
export function mergeEvidence(
  item: KnowledgeItem,
  candidate: DistillCandidate,
  policy: Policy,
  now: number,
): KnowledgeItem {
  /**
   * Nothing new: the same evidence, the same claim, the same tier.
   *
   * Distillation reprocesses the event log from the beginning when the caller
   * passes no `since`, so the same candidate arrives again on every run. Writing
   * it back would advance `updatedAt`, and a rule whose timestamp moves without
   * changing is indistinguishable from a rule that was rewritten — which is
   * exactly what a delivery log reads to decide what to send. A no-op has to look
   * like one.
   */
  if (!wouldChange(item, candidate, policy)) return item;
  const rehabilitate =
    item.status === 'retired' && candidate.trust >= policy.singleObservationTrust;
  const base: KnowledgeItem = rehabilitate
    ? { ...item, applied: 0, succeeded: 0, status: 'candidate', statusReason: 'rehabilitated' }
    : item;
  const duplicate = base.evidence.some(
    (entry) => entry.feedbackId === candidate.evidence.feedbackId,
  );
  const evidence: readonly EvidenceRef[] = duplicate
    ? base.evidence
    : [...base.evidence, candidate.evidence];
  const support = duplicate ? base.support : base.support + candidate.evidence.weight;
  const adopts = base.when === undefined && candidate.when !== undefined;
  const adoptsSide = base.polarity === undefined && candidate.polarity !== undefined;
  const merged: KnowledgeItem = {
    ...base,
    evidence,
    support,
    trust: Math.max(base.trust, candidate.trust),
    // The strongest evidence tier wins: an outcome measured on the same claim
    // promotes a lesson that arrived as prose.
    ...(strongestTier(base.tier, candidate.tier) === undefined
      ? {}
      : { tier: strongestTier(base.tier, candidate.tier) as ProvenanceTier }),
    updatedAt: now,
    ...(adopts ? { when: candidate.when as string } : {}),
    ...(adoptsSide ? { polarity: candidate.polarity as KnowledgePolarity } : {}),
    ...(candidate.payload === undefined ? {} : { payload: candidate.payload }),
  };
  const decision = decideStatus({ ...merged, confidence: scoreKnowledge(merged, policy, now) }, policy, now);
  return {
    ...merged,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

/**
 * Whether a kind's instances are **events** rather than **claims**.
 *
 * The distinction decides exactly one rule — whether two items of one kind in one scope with
 * different content contradict each other — and it is not a preference about wording.
 *
 * A claim asserts something about a class of situations: "cancel before the order ships" and "never
 * cancel" are two answers to one question, and a store that kept both active would be serving a
 * contradiction. An exemplar is a record of one episode that happened: two orders cancelled on two
 * afternoons are not two answers to one question, and a store that halved the first one's support when
 * the second arrived would be treating chronology as disagreement.
 *
 * R85 is what that cost. Twelve records, one scope (its driver opened every task as `tau2.act`), and
 * the contradiction rule fired eleven times: eleven items fell to support 0.45, under the 0.8 floor,
 * and the store admitted exactly one. A store of candidates is the R55.0 defect in another coat —
 * items that exist, are counted, and are reachable by nothing — and the arm read as "records do not
 * help" when the truth was "records were refuted by each other".
 */
export function isEventKind(kind: KnowledgeKind): boolean {
  return kind === 'exemplar';
}

/** Record a contradiction without overwriting the statement (evidence, not edit). */
export function recordContradiction(
  item: KnowledgeItem,
  weight: number,
  policy: Policy,
  now: number,
): KnowledgeItem {
  const contradicted: KnowledgeItem = {
    ...item,
    contradictions: item.contradictions + 1,
    support: Math.max(0, item.support - weight * 0.5),
    updatedAt: now,
  };
  const decision = decideStatus(
    { ...contradicted, confidence: scoreKnowledge(contradicted, policy, now) },
    policy,
    now,
  );
  return {
    ...contradicted,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

/** Record the outcome of a run in which this item was injected. */
export function applyOutcome(
  item: KnowledgeItem,
  success: boolean,
  policy: Policy,
  now: number,
): KnowledgeItem {
  const appliedItem: KnowledgeItem = {
    ...item,
    applied: item.applied + 1,
    succeeded: item.succeeded + (success ? 1 : 0),
    // The denominator retirement needs: how often this item was given a chance,
    // and how often the answer that cited it was accepted.
    utility: {
      injected: (item.utility?.injected ?? 0) + 1,
      flippedUp: (item.utility?.flippedUp ?? 0) + (success ? 1 : 0),
      flippedDown: (item.utility?.flippedDown ?? 0) + (success ? 0 : 1),
    },
    updatedAt: now,
  };
  const decision = decideStatus(
    { ...appliedItem, confidence: scoreKnowledge(appliedItem, policy, now) },
    policy,
    now,
  );
  return {
    ...appliedItem,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

export function reinstate(item: KnowledgeItem, policy: Policy, now: number): KnowledgeItem {
  const reinstated: KnowledgeItem = {
    ...item,
    status: 'candidate',
    statusReason: 'manually-reinstated',
    updatedAt: now,
  };
  const decision = decideStatus(
    { ...reinstated, confidence: scoreKnowledge(reinstated, policy, now) },
    policy,
    now,
  );
  return {
    ...reinstated,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

export function expireKnowledge(item: KnowledgeItem, at: number, reason: string): KnowledgeItem {
  return {
    ...item,
    validUntil: at,
    systemUntil: at,
    status: 'retired',
    statusReason: reason,
    updatedAt: at,
  };
}

/**
 * A stable identity for the claim, exported so a distiller can detect that two
 * differently-worded corrections mean the same thing before creating two items.
 */
export function statementIdentity(
  namespace: string,
  kind: string,
  scope: KnowledgeScope,
  statement: string,
): string {
  return dedupeKeyOf({ namespace, kind: kind as DistillCandidate['kind'], scope, statement });
}

/**
 * The item as it stands once some of its evidence has been erased.
 *
 * Erasure is not a filter on a query: the evidence is gone, so the claim it
 * supported has to be re-derived from what is left. Support is the mass of the
 * surviving observations, the provenance tier is the strongest tier that
 * survived (`tiers` maps a feedback id to the tier of the event behind it), and
 * the admission decision runs again -- which is the only way an item promoted by
 * an erased outcome can fall back to `needs-corroboration` instead of keeping a
 * promotion it no longer has evidence for.
 */
export function withoutEvidence(
  item: KnowledgeItem,
  dropped: ReadonlySet<string>,
  tiers: ReadonlyMap<string, ProvenanceTier>,
  policy: Policy,
  now: number,
): KnowledgeItem {
  const evidence = item.evidence.filter((entry) => !dropped.has(entry.feedbackId));
  const surviving = new Set(evidence.map((entry) => entry.feedbackId));
  const kept: ProvenanceTier[] = [];
  for (const [feedbackId, tier] of tiers) if (surviving.has(feedbackId)) kept.push(tier);
  // An evidence ref whose event is no longer in the store (a compacted or
  // partial journal) carries no tier; the item then keeps the one it had, because
  // erasure must not demote a claim on the grounds that its record is missing.
  const tier = kept.length === 0 ? item.tier : strongestOf(kept);
  const next: KnowledgeItem = {
    ...item,
    evidence,
    support: evidence.reduce((sum, entry) => sum + entry.weight, 0),
    ...(tier === undefined ? {} : { tier }),
    updatedAt: now,
  };
  const decision = decideStatus({ ...next, confidence: scoreKnowledge(next, policy, now) }, policy, now);
  return {
    ...next,
    confidence: decision.confidence,
    status: decision.status,
    statusReason: decision.reason,
  };
}

/** True when the payload is small enough to render without a separate fetch. */
export function isInlinePayload(payload: Json | undefined): boolean {
  return payload === undefined || JSON.stringify(payload).length <= 800;
}

function strongestOf(tiers: readonly ProvenanceTier[]): ProvenanceTier {
  return tiers.reduce((left, right) => (TIER_RANK[left] >= TIER_RANK[right] ? left : right));
}

function strongestTier(
  left: ProvenanceTier | undefined,
  right: ProvenanceTier | undefined,
): ProvenanceTier | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return TIER_RANK[left] >= TIER_RANK[right] ? left : right;
}

/**
 * How much of the store has been observed more than once.
 *
 * The number the last three iterations kept arriving at from different directions, made
 * explicit: the mechanism's benefit is conditional on corrections recurring, and this is
 * the cheapest measurement of that condition. It needs no model call, no inference, and
 * no schema — only the evidence lists the store already keeps.
 *
 * On the three workloads this repository runs, the share and the effect move together:
 * the chart study (six defect families, most rules corroborated) gains 68.21pp; BIRD
 * (1,296 rules, **none** corroborated) loses 2-4pp; τ²-retail (46 training tasks, each
 * corrected once) loses 7.35pp as a difference of means.
 *
 * Retired and conflicted items are excluded: a rule that cannot be injected cannot
 * corroborate anything, and counting it would report a store as healthy on the strength
 * of the rules it has already withdrawn.
 */
export type CorroborationInput = {
  readonly status: string;
  /** Independent observations behind the item; `evidence.length` for a stored item. */
  readonly observations: number;
};

/** The shape a caller has: a knowledge item, or a projection of one. */
export function observationsOf(item: Pick<KnowledgeItem, 'evidence'>): number {
  return item.evidence.length;
}

export function corroborationShare(items: readonly CorroborationInput[]): {
  readonly active: number;
  readonly corroborated: number;
  readonly share: number;
} {
  const active = items.filter((item) => item.status === 'active');
  const corroborated = active.filter((item) => item.observations >= 2).length;
  return {
    active: active.length,
    corroborated,
    share: active.length === 0 ? 0 : corroborated / active.length,
  };
}

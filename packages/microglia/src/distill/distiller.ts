/**
 * Domain-blind distillation.
 *
 * The three outcomes of one claim are explicit and counted: created, merged
 * (same claim, more evidence), generalised (same claim, one fewer scope
 * dimension). Anything else is rejected and the reason is counted too, because
 * a flywheel that silently drops input cannot be debugged.
 */
import {
  admitWrite,
  createKnowledgeItem,
  dedupeKeyOf,
  hasHighSeverity,
  jsonEqual,
  neighbourhood,
  isEventKind,
  recordContradiction,
  scopeKey,
  mergeEvidence as mergeItemEvidence,
  newId,
  redact,
  redactJson,
  scanForInjection,
  scoreKnowledge,
  decideStatus,
} from '../protocol/index.js';
import { tierFor, polarityFor } from '../protocol/index.js';
import type { DistillCandidate, FeedbackEvent, KnowledgeItem } from '../protocol/index.js';
import { isAggregateClaim } from './aggregate.js';
import { familyKeyOf, sameClaim } from './family.js';
import { generalizationPlan, mergeEvidence as mergeSiblingEvidence } from './generalize.js';
import type { DistillOptions, DistillReport, InterpretContext } from './types.js';
export async function distill(options: DistillOptions): Promise<DistillReport> {
  const events = await options.memory.listEvents({
    since: options.since ?? 0,
    ...(options.limit === undefined ? {} : { limit: options.limit }),
  });

  const report = {
    events: events.length,
    candidates: 0,
    created: 0,
    merged: 0,
    generalized: 0,
    superseded: 0,
    contradicted: 0,
    quarantined: 0,
    suppressed: 0,
    rephrased: 0,
    rejectedUnsafe: 0,
    rejectedBorrowed: 0,
    rejectedAggregate: 0,
    rejectedByHost: 0,
    failed: 0,
    conditionConflicts: 0,
    incomingWithoutDomain: 0,
    mergedWording: 0,
  };

  const contexts: InterpretContext[] = [];

  for (const event of events) {
    const run = await options.memory.getRun(event.runId);
    contexts.push({ event, run });
  }
  // The batch's round trips, paid once and in parallel. Nothing observable happens here: the
  // interpreter is told what it will be asked, and an interpreter with nothing to warm ignores it.
  // The loop below still applies every claim in corpus order, so the store a batch produces does
  // not depend on which reply arrived first.
  if (options.interpreter.prefetch !== undefined) await options.interpreter.prefetch(contexts);

  for (const context of contexts) {
    const { event } = context;
    let candidates: readonly DistillCandidate[];
    try {
      candidates = await options.interpreter(context);
    } catch (error) {
      // An interpreter is host code: a model call, a parser, a domain pack. One
      // unparseable response is a fact to count, not a reason to lose the rest of
      // the batch; a host that wants the old behaviour passes `strict`.
      //
      // An error the host calls fatal is not that fact. A spent budget and an expired deadline are
      // properties of the run rather than of the event, and counting them as "the model said
      // nothing" turns a stopped run into a thinner store that still reports a number.
      if (options.strict === true || options.fatal?.(error) === true) throw error;
      report.failed += 1;
      continue;
    }
    for (const raw of candidates) {
      report.candidates += 1;
      const screened = sanitize({ ...raw, tier: raw.tier ?? tierFor(event.kind) }, options, event);
      if (!screened.ok) {
        if (screened.reason === 'borrowed') report.rejectedBorrowed += 1;
        else if (screened.reason === 'aggregate') report.rejectedAggregate += 1;
        else report.rejectedUnsafe += 1;
        continue;
      }
      const candidate = screened.candidate;
      if (options.accept && !options.accept(candidate)) {
        report.rejectedByHost += 1;
        continue;
      }
      // Counted after the host's filter and before the store sees it: this is the population that
      // could become an item, which is what the reconciliation in the lane asks about. A rejected
      // claim cannot explain a domain-free item and counting it would make the check pass by
      // arithmetic rather than by fact.
      if (candidate.scope.domain === undefined) report.incomingWithoutDomain += 1;
      const result = await upsert(options, candidate);
      report[result.outcome] += 1;
      report.superseded += result.superseded;
      report.contradicted += result.contradicted;
      report.conditionConflicts += result.conditionConflicts;
      report.rephrased += result.rephrased ?? 0;
      report.mergedWording += result.mergedWording ?? 0;
    }
  }

  return report;
}

type UpsertOutcome = 'created' | 'merged' | 'generalized' | 'quarantined' | 'suppressed';

type UpsertResult = {
  readonly outcome: UpsertOutcome;
  readonly superseded: number;
  readonly contradicted: number;
  /** Later observations that named a condition the stored item already had. */
  readonly conditionConflicts: number;
  /** A cross-task paraphrase merged into an item another task already stated. */
  readonly rephrased?: number;
  /** The merge absorbed a wording the store had not held before. */
  readonly mergedWording?: number;
};

/**
 * The identity a write is deduplicated under.
 *
 * Two functions rather than a boolean at the call site: the merge below compares a *stored item* with an
 * incoming *candidate*, and both sides have to be keyed by the same function or the store silently holds
 * two populations.
 */
function identityOf(options: DistillOptions): (value: DistillCandidate | KnowledgeItem) => string {
  return options.identity === 'statement' ? dedupeKeyOf : familyKeyOf;
}

/** The normalisation `dedupeKeyOf` applies, reused so "same wording" means one thing in this file. */
function wordingOf(statement: string): string {
  return statement.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

async function upsert(options: DistillOptions, candidate: DistillCandidate): Promise<UpsertResult> {
  const now = options.clock.now();
  const pool = await options.memory.listKnowledge({
    namespace: candidate.namespace,
    task: candidate.scope.task,
    status: 'all',
  });

  const contradicted =
    options.resolveContradictions === false
      ? 0
      : await contradictSameScope(pool, candidate, options, now);

  const identity = identityOf(options);
  const key = identity(candidate);
  /**
   * Same key *and* same claim.
   *
   * The key groups; it does not decide. "Cancel before the order ships" and "never cancel an order"
   * share a namespace, a kind, a scope and a payload shape, and merging them would pool the evidence of
   * two opposing rules into one item and drop one of them without a count. `sameClaim` is the second
   * condition, and the contradiction pass above is what a rejected merge falls through to.
   */
  const exact = pool.find(
    (item) =>
      identity(item) === key &&
      item.status !== 'retired' &&
      (options.identity === 'statement' ||
        sameClaim(item, candidate, options.mergeFloor)),
  );
  if (exact) {
    const merged = mergeItemEvidence(exact, candidate, options.policy, now);
    await options.memory.putKnowledge(merged);
    return {
      outcome: merged.status === 'quarantined' ? 'quarantined' : 'merged',
      superseded: 0,
      contradicted,
      // A wording only counts when the merge actually took a new observation: the same event distilled
      // twice is a no-op, and reporting it as a paraphrase would make the count measure re-runs.
      mergedWording:
        merged.evidence.length > exact.evidence.length &&
        wordingOf(exact.statement) !== wordingOf(candidate.statement)
          ? 1
          : 0,
      // The merge keeps the first condition. A second, different one is a fact
      // about the claim (it was learned under two conditions, or one of them is
      // wrong) and is counted rather than dropped, because a rule whose scope
      // silently depends on which event arrived first cannot be debugged.
      conditionConflicts:
        exact.when !== undefined && candidate.when !== undefined && exact.when !== candidate.when
          ? 1
          : 0,
    };
  }

  const plan = options.generalize === false ? undefined : generalizationPlan(pool, candidate);
  if (plan !== undefined) {
    const { target, scope, endorsers } = plan;
    const mergedEvidence = mergeSiblingEvidence(endorsers, candidate);
    const widened: KnowledgeItem = {
      ...target,
      id: target.scope.domain === undefined ? target.id : newId('k', now, options.random),
      scope,
      evidence: mergedEvidence.evidence,
      support: mergedEvidence.support,
      trust: Math.max(...endorsers.map((item) => item.trust), candidate.trust),
      status: target.scope.domain === undefined ? target.status : 'candidate',
      updatedAt: now,
      // Widening removes a *scope dimension*; it does not remove the condition the
      // rule was learned under, and blocking widening here would confound the arm
      // that measures widening. The condition travels, and it is what the reader is
      // asked to check.
      ...(target.when === undefined && candidate.when !== undefined ? { when: candidate.when } : {}),
    };
    const confidence = scoreKnowledge(widened, options.policy, now);
    const decision = decideStatus({ ...widened, confidence }, options.policy, now);
    const finalItem: KnowledgeItem = {
      ...widened,
      confidence: decision.confidence,
      status: decision.status,
      statusReason: decision.reason,
    };
    await options.memory.putKnowledge(finalItem);

    let superseded = 0;
    for (const sibling of endorsers) {
      if (sibling.id === finalItem.id) continue;
      await options.memory.putKnowledge({
        ...sibling,
        status: 'retired',
        statusReason: `generalized:${finalItem.id}`,
        systemUntil: now,
        updatedAt: now,
      });
      superseded += 1;
    }
    // The target is active by construction, so the widened item cannot be
    // quarantined: `decideStatus` only quarantines an already-quarantined item.
    return { outcome: 'generalized', superseded, contradicted, conditionConflicts: 0 };
  }

  /**
   * Admission is asked last, and only for a claim that would otherwise be created.
   *
   * The exact key above already absorbs a repeat inside one scope, and
   * generalisation absorbs a recurrence across domains. Running admission before
   * either would let it swallow the very claims those two mechanisms are measured
   * by, and the ablation of admission would then be an ablation of all three. The
   * pool it sees is the whole namespace rather than the task, because that
   * blindness is the thing it exists to fix.
   */
  if (options.admission !== undefined) {
    const wide = await options.memory.listKnowledge({
      namespace: candidate.namespace,
      status: 'all',
    });
    const decision = admitWrite(
      candidate,
      neighbourhood(candidate, wide),
      options.policy,
      options.admission,
    );
    if (decision.op === 'update') {
      await options.memory.putKnowledge(
        mergeItemEvidence(decision.target, candidate, options.policy, now),
      );
      return {
        outcome: 'merged',
        superseded: 0,
        contradicted,
        conditionConflicts: 0,
        rephrased: 1,
      };
    }
    if (decision.op === 'noop') {
      // The write is refused rather than performed and then merged. A second copy
      // of one rule is what a pack pays twice for, and an item whose `updatedAt`
      // moved without changing reads as a rewrite to the delivery log.
      return { outcome: 'suppressed', superseded: 0, contradicted, conditionConflicts: 0 };
    }
  }

  const item = createKnowledgeItem(candidate, options.policy, now, newId('k', now, options.random));
  await options.memory.putKnowledge(item);
  return {
    outcome: item.status === 'quarantined' ? 'quarantined' : 'created',
    superseded: 0,
    contradicted,
    conditionConflicts: 0,
  };
}/**
 * A trusted correction that contradicts an active rule in the *same* scope is
 * evidence against that rule, not a second rule to run in parallel.
 *
 * Different scopes are not contradictions: a domain-specific exception is
 * supposed to disagree with the general rule, and specificity resolves it at
 * read time. Same scope with a different payload is a genuine conflict, and the
 * older item is demoted so the pack cannot contain two active answers.
 */
async function contradictSameScope(
  pool: readonly KnowledgeItem[],
  candidate: DistillCandidate,
  options: DistillOptions,
  now: number,
): Promise<number> {
  if (candidate.trust < options.policy.singleObservationTrust) return 0;
  // R88: an event does not contradict another event. `item.kind === candidate.kind` is checked below,
  // so testing the candidate tests both sides. See `isEventKind` for what R85 paid to learn this:
  // twelve records in one scope, eleven refuted by each other, one admitted.
  if (isEventKind(candidate.kind)) return 0;
  const key = scopeKey(candidate.scope);
  let count = 0;
  for (const item of pool) {
    if (item.status !== 'active') continue;
    if (item.kind !== candidate.kind) continue;
    if (scopeKey(item.scope) !== key) continue;
    // A conflict needs two claims about the same thing, and the scope is what says so: two
    // items of one kind in one scope answer one question, so different content is a
    // disagreement. What cannot be a disagreement is an absent side — a claim that carries no
    // structured content offers no data to conflict with, and treating absence as a value made
    // a store merge and retire every note that met another (200 notes, 5 active).
    if (item.payload === undefined || candidate.payload === undefined) continue;
    if (jsonEqual(item.payload, candidate.payload)) continue;
    const next = recordContradiction(item, candidate.evidence.weight, options.policy, now);
    await options.memory.putKnowledge(next);
    count += 1;
  }
  return count;
}

type ScreenResult =
  | { readonly ok: true; readonly candidate: DistillCandidate }
  | { readonly ok: false; readonly reason: 'unsafe' | 'borrowed' | 'aggregate' };

/**
 * Redact first, then screen. Screening a secret before removing it is pointless.
 *
 * The last check is provenance, and it is a rejection rather than a correction:
 * a candidate must cite the event that produced it. An interpreter is host code
 * — a model, a domain pack, a parser — so a claim citing *someone else's*
 * feedback id is a claim buying support it did not earn. Re-binding the id here
 * would erase the only evidence that the interpreter misbehaved.
 */
function sanitize(
  candidate: DistillCandidate,
  options: DistillOptions,
  event: FeedbackEvent,
): ScreenResult {
  if (
    candidate.evidence.feedbackId !== event.id ||
    candidate.evidence.runId !== event.runId
  ) {
    return { ok: false, reason: 'borrowed' };
  }
  const statement = redact(candidate.statement).text;
  // Before the injection screen rather than after it: an aggregate claim is refused for what it says,
  // and a claim that is both unsafe and an aggregate is two refusals where only one is actionable. The
  // count is kept apart from `rejectedUnsafe` for the same reason — a reader who turns the screen on
  // needs to know how much of the store it took, and a reader who leaves it off needs the number to be
  // zero rather than "some of it was unsafe anyway".
  if (options.rejectAggregates === true && isAggregateClaim(statement)) {
    return { ok: false, reason: 'aggregate' };
  }
  const findings = scanForInjection(statement);
  if (options.policy.rejectUnsafeKnowledge && hasHighSeverity(findings)) {
    return { ok: false, reason: 'unsafe' };
  }
  // The condition is held to the statement's standard, and a violation rejects the
  // claim rather than stripping the condition. A condition is the half that decides
  // where a rule applies: keeping a claim whose scope had to be deleted would store
  // the failure this field exists to prevent.
  //
  // Destructured rather than overridden: spreading the candidate first and then
  // writing `when` conditionally cannot *remove* a field, so a condition that
  // reduced to whitespace survived as the original raw text - the same defect the
  // merge had, caught by the test that asked for absence rather than for emptiness.
  const { when: rawWhen, ...rest } = candidate;
  const trimmed = rawWhen === undefined ? undefined : redact(rawWhen).text.trim();
  if (
    trimmed !== undefined &&
    trimmed.length > 0 &&
    options.policy.rejectUnsafeKnowledge &&
    hasHighSeverity(scanForInjection(trimmed))
  ) {
    return { ok: false, reason: 'unsafe' };
  }
  const when = trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
  const payload = candidate.payload === undefined ? undefined : redactJson(candidate.payload);
  // The attempt is stamped from the event, and the interpreter's own value is discarded. The same
  // argument as the provenance check above, one field further: an observation knows which attempt
  // produced it, and an interpreter — host code reading that observation — can only echo it or
  // misstate it. Host-wins is also the rule `domainOf` follows for the event's domain, so a store has
  // one convention here rather than two. Absent stays absent: an offline event declares no attempt,
  // and writing `0` would be an attempt number nobody made. See `visibleBefore`.
  const evidence =
    event.attempt === undefined
      ? { ...candidate.evidence }
      : { ...candidate.evidence, attempt: event.attempt };
  return {
    ok: true,
    candidate: {
      ...rest,
      evidence,
      statement,
      // The side, stamped from the signal for the same reason the attempt is stamped from the
      // event: it is a property of the observation, and an interpreter can only echo it or
      // misstate it. Written after the spread because it is not the interpreter's to declare —
      // unlike the tier, which reads the *shape* of a signal and which a host pack may know better,
      // the side is the signal's content and is sitting in the event being interpreted.
      polarity: polarityFor(event.signal),
      ...(when === undefined ? {} : { when }),
      ...(payload === undefined ? {} : { payload }),
    },
  };
}

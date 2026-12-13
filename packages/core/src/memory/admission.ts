/**
 * Memory admission: the write-path rules the measured tax asks for.
 *
 * The reading in `experiments/r294/memory_composition.py` found that the harm is not a function of
 * how much memory is injected — 99.9% of the questions receive exactly two items — but of what the
 * item says. Aggregate rules read −1.88pp on train and −2.98pp on dev, with or without a stated
 * premise; non-aggregate rules that state a premise read +0.88pp and +3.68pp. The same reading found
 * that 93.6% of family ids are rewritten per question and that the two folds share no family at all,
 * so the stored item is a composed prompt rather than an accumulated fact.
 *
 * These four rules are the write path that follows from that. They are pure functions with no
 * dependency, no clock and no I/O, so a host can run them in a browser, an edge function or CI, and
 * so the decision can be replayed from a recorded corpus without calling a model.
 *
 * A refusal is not a silent drop: every rule that fired is named, and the caller decides whether to
 * discard the candidate, keep it as an unscored observation, or surface it for review.
 */

/** One recorded use of a memory, with the outcome it produced on that question. */
export type Observation = {
  /** The question the memory was used on. Two draws on one question are one observation. */
  readonly questionId: string;
  /** What the memory did to that question, against the same question answered without it. */
  readonly outcome: 'helped' | 'harmed' | 'neutral';
  /** The schema the question ran against, when the host can name one. */
  readonly schemaSignature?: string | null;
};

/** What kind of claim the memory makes. The measured strata separate the first from the rest. */
export type MemoryKind = 'aggregate' | 'declarative' | 'procedural';

/** A candidate memory before it is written, or before it is injected. */
export type MemoryCandidate = {
  readonly id: string;
  /** The family the candidate belongs to; two candidates in one family must not both be written. */
  readonly family: string;
  readonly kind: MemoryKind;
  /** The condition under which the claim holds, in the host's own words. Empty is absent. */
  readonly premise?: string | null;
  /** The schema signature the claim was induced on. Required for aggregates. */
  readonly schemaSignature?: string | null;
  readonly observations: readonly Observation[];
};

/** Why a candidate was refused. Each name is stable so a ledger can count them. */
export type RefusalReason =
  | 'thin-evidence'
  | 'no-premise'
  | 'net-nonpositive'
  | 'schema-mismatch';

export type Admission = {
  readonly admitted: boolean;
  readonly reasons: readonly RefusalReason[];
  /** Distinct questions that both helped and harmed; a sign that the claim is not the cause. */
  readonly conflicted: number;
  readonly helped: number;
  readonly harmed: number;
  readonly evidence: number;
};

/** A memory needs three independent questions before it is a claim rather than an anecdote. */
export const MIN_EVIDENCE = 3;

/**
 * Count the evidence. Two draws on one question are one observation, because a second draw is not a
 * second question: it shares the same data, the same schema and the same answer. A question that
 * both helped and harmed is counted once in each column and flagged as conflicted, since its sign
 * depends on something the memory does not name.
 */
export function tally(observations: readonly Observation[]): {
  evidence: number;
  helped: number;
  harmed: number;
  conflicted: number;
} {
  const byQuestion = new Map<string, { helped: boolean; harmed: boolean }>();
  for (const observation of observations) {
    const entry = byQuestion.get(observation.questionId) ?? { helped: false, harmed: false };
    if (observation.outcome === 'helped') entry.helped = true;
    if (observation.outcome === 'harmed') entry.harmed = true;
    byQuestion.set(observation.questionId, entry);
  }
  let helped = 0;
  let harmed = 0;
  let conflicted = 0;
  for (const entry of byQuestion.values()) {
    if (entry.helped) helped += 1;
    if (entry.harmed) harmed += 1;
    if (entry.helped && entry.harmed) conflicted += 1;
  }
  return { evidence: byQuestion.size, helped, harmed, conflicted };
}

const blank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim().length === 0;

/**
 * Decide whether a candidate may be written.
 *
 * The order of the reasons is the order a host should read them: evidence first, because a claim
 * with three questions behind it deserves to be argued with; the premise second, because that is
 * what makes the claim conditional rather than universal; the sign last, because a claim that
 * net-harmed is not rescued by the other two.
 */
export function assessWrite(candidate: MemoryCandidate): Admission {
  const counts = tally(candidate.observations);
  const reasons: RefusalReason[] = [];
  if (counts.evidence < MIN_EVIDENCE) reasons.push('thin-evidence');
  if (blank(candidate.premise)) reasons.push('no-premise');
  if (counts.harmed >= counts.helped) reasons.push('net-nonpositive');
  return { admitted: reasons.length === 0, reasons, ...counts };
}

/**
 * Decide whether a written memory may be injected into a question.
 *
 * Only the aggregate rule is checked here. A declarative or procedural claim is a statement about
 * how a tool behaves, and the measured strata do not show it travelling badly; an aggregate claim is
 * a statement about cardinality, which is a property of one schema and false of the next. A missing
 * signature is treated as a mismatch: the claim cannot be shown to apply, so it does not.
 */
export function assessRead(candidate: MemoryCandidate, targetSchema: string | null | undefined): Admission {
  const counts = tally(candidate.observations);
  const reasons: RefusalReason[] = [];
  if (candidate.kind === 'aggregate') {
    const induced = candidate.schemaSignature;
    const applies = !blank(induced) && !blank(targetSchema) && induced === targetSchema;
    if (!applies) reasons.push('schema-mismatch');
  }
  return { admitted: reasons.length === 0, reasons, ...counts };
}

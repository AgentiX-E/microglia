/**
 * Family identity and induction: what a memory *is*, separated from how it was *said*.
 *
 * `dedupeKeyOf` hashes the statement into the identity, so a paraphrase is a new entry. R294 measured
 * what that costs on 7,000 recorded BIRD train questions: 93.6% of the 203 family ids carried 2-5
 * variants, one id covered both "how many movies" and "how many orders", and the train/dev family
 * intersection was zero. The store was not accumulating experience; it was accumulating rewrites of
 * nearest-neighbour prompts, one per question, and the pack then served one of them back.
 *
 * The key below replaces the sentence with the structure that made the claim worth writing:
 *
 *   namespace | kind | scopeKey(scope) | polarity | payloadShape
 *
 * Four decisions, each of which was a measurement rather than a preference:
 *
 *  - **The sentence is out.** Two claims that say the same thing about the same case are one claim,
 *    whatever words they use. Anything else counts a wording as a discovery.
 *  - **Polarity is a key field.** A repair and a pass teach different things about the same case, and
 *    the side is a property of the observation, not of the text: reading a negation out of a sentence
 *    separates "do not use a line chart" from "use a line chart" in spelling and merges them in
 *    meaning. `polarityFor` already classifies the signal; the key reads that.
 *  - **Shape, not values, in the key.** The payload's key paths decide identity, so a template with a
 *    different number in it is the same family. Putting values in the key splits one rule into as many
 *    families as it has instances. Shape is not sufficient to *merge* two claims, though: two rules with
 *    one shape and different values are opposites as often as they are instances, so `sameClaim` asks a
 *    second question before the write path pools their evidence.
 *  - **Scope stays whole.** `scopeKey` was already the structured half of the old key, and it carries
 *    `schemaDigest`, which is what an aggregate rule must not migrate across.
 *
 * Induction conserves what it absorbs. The representative wording is verbatim one of the inputs -
 * never a rewrite, because rewriting is the step that loses information: ACE's context collapse
 * measured 18,282 -> 122 tokens of working context for -9.6pp accuracy. The choice is deterministic
 * (most evidence, then code-unit order) so two processes inducing the same claims agree.
 */
import { jsonEqual } from '../protocol/hash.js';
import { contentKey } from '../protocol/ids.js';
import { scopeKey } from '../protocol/knowledge.js';
import { claimContainment, claimTokens } from './consolidate.js';
import type {
  DistillCandidate,
  EvidenceRef,
  Json,
  KnowledgeKind,
  KnowledgePolarity,
  KnowledgeScope,
} from '../protocol/index.js';

/**
 * Bumped when a key component changes meaning.
 *
 * It is in the hashed text rather than in the returned string: a caller that stores the key can only
 * see sixteen hex characters, so the version has to be inside them or an upgrade would silently
 * re-derive different ids for the same claims and merge two populations.
 */
export const FAMILY_KEY_VERSION = 'family/1';

const NO_PAYLOAD = 'none';
const EMPTY_PAYLOAD = 'empty';

/** The identity-bearing half of a candidate; the half a key is allowed to look at. */
export type FamilyIdentity = Pick<DistillCandidate, 'namespace' | 'kind' | 'scope'> & {
  readonly polarity?: KnowledgePolarity;
  readonly payload?: Json;
};

function walkPaths(value: Json, prefix: string, out: Set<string>): void {
  if (Array.isArray(value)) {
    const elementPrefix = `${prefix}[]`;
    if (value.length === 0) {
      if (prefix !== '') out.add(elementPrefix);
      return;
    }
    for (const element of value) walkPaths(element, elementPrefix, out);
    return;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    if (keys.length === 0) {
      if (prefix !== '') out.add(prefix);
      return;
    }
    for (const key of keys) walkPaths(value[key] as Json, prefix === '' ? key : `${prefix}.${key}`, out);
    return;
  }
  // A leaf: the path exists and carries a scalar or null. Both are shape.
  if (prefix !== '') out.add(prefix);
}

/**
 * The path templates a JSON value occupies, sorted.
 *
 * Positions inside an array collapse into one `[]` segment, because the shape of a list of rows is its
 * row shape: `[{a:1},{a:2,b:3}]` has paths `a` and `b`, in any order, at any length.
 */
export function keyPathsOf(value: Json | undefined): readonly string[] {
  if (value === undefined) return [];
  const out = new Set<string>();
  walkPaths(value, '', out);
  return [...out].sort();
}

/**
 * The payload component of a family key.
 *
 * Three states rather than two: no payload at all, a payload with no paths, and a payload with paths.
 * `{}` and `undefined` are the same shape only if one is willing to say a rule with an empty template
 * is a rule with no template, and the read side treats those differently.
 */
export function payloadShapeOf(payload: Json | undefined): string {
  if (payload === undefined) return NO_PAYLOAD;
  const paths = keyPathsOf(payload);
  return paths.length === 0 ? EMPTY_PAYLOAD : paths.join(',');
}

/**
 * How much of the smaller claim's wording the larger has to restate before the two are one claim.
 *
 * Calibrated on the register `consolidateKnowledge` was written against, and reused rather than
 * re-derived: the one genuine pair of repeats in that store reads 0.700 and the closest pair that is
 * not a repeat reads 0.533, so a floor of 0.6 sits between two measured values. The key alone cannot
 * make this call — "cancel before the order ships" and "never cancel an order" share a namespace, a
 * kind, a scope and a payload shape, and they are opposites. R298's first version merged them, which is
 * what the guard is for.
 */
export const MERGE_CONTAINMENT_FLOOR = 0.6;

/**
 * Whether two claims that share a key are one claim, rather than two that happen to look alike.
 *
 * Two conditions, and each has a failure it prevents:
 *
 *  - **Payloads that disagree.** Two rules of one shape with different values are a contradiction, not
 *    two wordings: merging them would pool the evidence of two opposing rules into one item and drop one
 *    of the two rules without a count.
 *  - **Wordings that do not overlap.** A key with no payload component says every prose claim in one
 *    scope is one claim, which turns a store of distinct procedures into one item. A paraphrase restates
 *    the smaller claim's terms; a different procedure does not.
 */
export function sameClaim(
  left: Pick<DistillCandidate, 'statement' | 'payload'>,
  right: Pick<DistillCandidate, 'statement' | 'payload'>,
  floor: number = MERGE_CONTAINMENT_FLOOR,
): boolean {
  if (
    left.payload !== undefined &&
    right.payload !== undefined &&
    !jsonEqual(left.payload, right.payload)
  ) {
    return false;
  }
  // `floor <= 0` is the shape-only arm: the key and the payload decide, the wording does not. It exists
  // because R297 measured that arm, and a report that cannot reproduce its own predecessor cannot say what
  // the guard costs. The payload condition is not part of what `floor` removes: it separates a
  // contradiction from an instance, and no floor can do that.
  if (floor <= 0) return true;
  return claimContainment(claimTokens(left.statement), claimTokens(right.statement)) >= floor;
}

/**
 * The identity of a claim: same key, same experience.
 *
 * Unclassified polarity is its own value and not a default of `pass`. An observation whose side nobody
 * stated cannot be merged with a pass: that would let an unread repair borrow the record of a success.
 */
export function familyKeyOf(identity: FamilyIdentity): string {
  return contentKey(
    [
      FAMILY_KEY_VERSION,
      identity.namespace,
      identity.kind,
      scopeKey(identity.scope),
      identity.polarity ?? 'unclassified',
      payloadShapeOf(identity.payload),
    ].join('|'),
  );
}

/**
 * One family: the claims that share a key, with the evidence of all of them.
 *
 * `observations` is what the read side's floor counts, and it is counted the way the store has always
 * counted support: per task when a task was declared, per run otherwise, never per event. Eight
 * attempts of one task are one observation by one user, and letting them count eight times is how a
 * single persistent user admits a rule alone. The field is not called `support` because
 * `KnowledgeItem.support` is already the *weight* sum, and two quantities with one name is how the
 * next reader gets the units wrong.
 */
export type Family = {
  readonly key: string;
  readonly namespace: string;
  readonly kind: KnowledgeKind;
  readonly scope: KnowledgeScope;
  readonly polarity: KnowledgePolarity | undefined;
  readonly payloadShape: string;
  /**
   * Which claim inside the key this is.
   *
   * A key can hold more than one: "cancel before the order ships" and "never cancel an order" share
   * namespace, kind, scope and payload shape. They are two claims, so they are two families with one
   * key, and the index is what keeps them apart in a list.
   */
  readonly cluster: number;
  /** The wording carried by the most evidence, verbatim; ties broken by code-unit order. */
  readonly statement: string;
  /** The observation that wording came from, unchanged. */
  readonly representative: DistillCandidate;
  /** Distinct tasks, or distinct runs where no task was declared. */
  readonly observations: number;
  /** Sum of the merged evidence weights; the quantity `KnowledgeItem.support` names. */
  readonly weight: number;
  /** How many distinct wordings were merged, so a reader can see the paraphrasing directly. */
  readonly variants: number;
  /** Every distinct observation, ordered by time then id. */
  readonly evidences: readonly EvidenceRef[];
};

function observationKeyOf(evidence: EvidenceRef): string {
  return evidence.taskId ?? evidence.runId;
}

function compareEvidence(left: EvidenceRef, right: EvidenceRef): number {
  if (left.at !== right.at) return left.at - right.at;
  return left.feedbackId < right.feedbackId ? -1 : left.feedbackId > right.feedbackId ? 1 : 0;
}

function byStatement(left: DistillCandidate, right: DistillCandidate): number {
  return left.statement < right.statement ? -1 : left.statement > right.statement ? 1 : 0;
}

/**
 * Group candidates into families, keeping one wording per family.
 *
 * The function does not write, merge payloads or invent a summary. Its whole job is to say which
 * claims are the same claim, which wording to keep, and how much independent evidence that claim has;
 * the write path decides what to do with that.
 */
export function induceFamilies(
  candidates: readonly DistillCandidate[],
  floor: number = MERGE_CONTAINMENT_FLOOR,
): readonly Family[] {
  const groups = new Map<string, DistillCandidate[]>();
  for (const candidate of candidates) {
    const key = familyKeyOf(candidate);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [candidate]);
    else group.push(candidate);
  }

  const families: Family[] = [];
  for (const [key, group] of groups) {
    const sorted = [...group].sort(byStatement);
    const clusters: DistillCandidate[][] = [];
    for (const candidate of sorted) {
      // First fit against *every* member rather than the representative: a cluster has to be
      // pairwise overlapping, so a chain of A~B, B~C with A!~C cannot fold distant claims together.
      // The order is the statement order, which makes the partition deterministic.
      const home = clusters.find((members) =>
        members.every((member) => sameClaim(member, candidate, floor)),
      );
      if (home === undefined) clusters.push([candidate]);
      else home.push(candidate);
    }
    for (const [cluster, members] of clusters.entries()) {
      families.push(familyOf(key, cluster, members));
    }
  }

  families.sort((left, right) =>
    left.key === right.key ? left.cluster - right.cluster : left.key < right.key ? -1 : 1,
  );
  return families;
}

/** One cluster of one key, folded into the family a reader and the store both consume. */
function familyOf(key: string, cluster: number, group: readonly DistillCandidate[]): Family {
  const sorted = [...group].sort(byStatement);
  let representative = sorted[0] as DistillCandidate;
  for (const candidate of sorted) {
    // `>` and not `>=`: the list is already in statement order, so an equal weight keeps the first,
    // which is the smallest statement. That is what makes the choice independent of input order.
    if (candidate.evidence.weight > representative.evidence.weight) representative = candidate;
  }

  const seen = new Set<string>();
  const evidences: EvidenceRef[] = [];
  const observations = new Set<string>();
  let weight = 0;
  for (const candidate of group) {
    const { evidence } = candidate;
    if (seen.has(evidence.feedbackId)) continue;
    seen.add(evidence.feedbackId);
    evidences.push(evidence);
    observations.add(observationKeyOf(evidence));
    weight += evidence.weight;
  }
  evidences.sort(compareEvidence);

  const wordings = new Set(group.map((candidate) => candidate.statement));
  const first = group[0] as DistillCandidate;
  return {
    key,
    cluster,
    namespace: first.namespace,
    kind: first.kind,
    scope: first.scope,
    polarity: first.polarity,
    payloadShape: payloadShapeOf(first.payload),
    statement: representative.statement,
    representative,
    observations: observations.size,
    weight,
    variants: wordings.size,
    evidences,
  };
}

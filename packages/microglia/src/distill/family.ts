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
 *  - **Shape, not values.** The payload's key paths decide identity, so a template with a different
 *    number in it is the same template. Putting values in the key splits one rule into as many
 *    families as it has instances.
 *  - **Scope stays whole.** `scopeKey` was already the structured half of the old key, and it carries
 *    `schemaDigest`, which is what an aggregate rule must not migrate across.
 *
 * Induction conserves what it absorbs. The representative wording is verbatim one of the inputs -
 * never a rewrite, because rewriting is the step that loses information: ACE's context collapse
 * measured 18,282 -> 122 tokens of working context for -9.6pp accuracy. The choice is deterministic
 * (most evidence, then code-unit order) so two processes inducing the same claims agree.
 */
import { contentKey } from '../protocol/ids.js';
import { scopeKey } from '../protocol/knowledge.js';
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
export function induceFamilies(candidates: readonly DistillCandidate[]): readonly Family[] {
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
    families.push({
      key,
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
    });
  }

  families.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  return families;
}

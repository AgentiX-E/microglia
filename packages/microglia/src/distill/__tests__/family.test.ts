/**
 * R297 - the family key: identity without the sentence.
 *
 * R294 measured the write path on 7,000 recorded BIRD train questions and found that 93.6% of the
 * 203 family ids carried more than one text (2-5 variants), that `k_01hf7uaqns_5apa5` was about
 * counting movies in one question and a customer's orders in another, and that the train/dev
 * family intersection was **zero**. The id being rewritten per question was `dedupeKeyOf`:
 *
 *   namespace | kind | scopeKey(scope) | NFKC · lower · trim(statement)
 *
 * The statement is in the key, so any paraphrase is a new entry. What got written down was not an
 * experience but a per-question rewrite of a nearest-neighbour prompt.
 *
 * These tests pin the replacement, `familyKeyOf`, and the induction that consumes it:
 *
 *  1. **The sentence is not the identity.** Two candidates that differ only in wording share a key;
 *     a candidate whose payload differs only in *values* shares it too. Two candidates that differ
 *     in polarity, kind, scope, namespace or payload *shape* do not.
 *  2. **Induction conserves what it absorbs.** The representative statement is verbatim one of the
 *     inputs (never a rewrite), the merged evidence is every distinct observation, and support is
 *     counted the way the store has always counted it: per task when a task was declared, per run
 *     otherwise, never per event.
 *  3. **Determinism.** Same inputs, same families, same order, whatever order the input arrives in.
 *  4. **The key is a content key**, not a counter: the same claim induced twice in two processes
 *     produces the same id, which is what lets a replay reconstruct it.
 */
import { describe, expect, it } from 'vitest';
import type { DistillCandidate, EvidenceRef, Json } from '../../protocol/index.js';
import {
  FAMILY_KEY_VERSION,
  familyKeyOf,
  induceFamilies,
  keyPathsOf,
  payloadShapeOf,
  type Family,
} from '../family.js';

const AT = 1_700_000_000_000;

function candidate(
  overrides: Partial<DistillCandidate> & { readonly id?: string } = {},
): DistillCandidate {
  const id = overrides.id ?? 'a';
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movielens' },
    statement: 'Counting directors requires DISTINCT because a movie appears once per rating row.',
    evidence: { feedbackId: `fb_${id}`, runId: `run_${id}`, at: AT, weight: 0.9 },
    trust: 0.9,
    dedupeKey: `k_${id}`,
    ...overrides,
  };
}

describe('keyPathsOf', () => {
  it('walks nested objects and marks array segments with []', () => {
    const payload: Json = { sql: { where: ['a', 'b'] }, limit: 3 };
    expect(keyPathsOf(payload)).toEqual(['limit', 'sql.where[]']);
  });

  it('collapses element positions: the shape is the set of path templates, not the values', () => {
    const payload: Json = { rows: [{ a: 1 }, { a: 2, b: 3 }] };
    expect(keyPathsOf(payload)).toEqual(['rows[].a', 'rows[].b']);
  });

  it('keeps a null leaf as a path, because "this key exists and is null" is a shape', () => {
    expect(keyPathsOf({ a: null })).toEqual(['a']);
  });

  it('returns nothing for an empty container, and does not invent a path for it', () => {
    expect(keyPathsOf({})).toEqual([]);
    expect(keyPathsOf([])).toEqual([]);
  });

  it('is order-independent: the caller gets a sorted set', () => {
    expect(keyPathsOf({ z: 1, a: { y: 2, b: 3 } })).toEqual(['a.b', 'a.y', 'z']);
  });
});

describe('payloadShapeOf', () => {
  it('distinguishes "no payload" from "a payload with no keys"', () => {
    expect(payloadShapeOf(undefined)).toBe('none');
    expect(payloadShapeOf({})).toBe('empty');
  });

  it('joins the sorted paths', () => {
    expect(payloadShapeOf({ b: 1, a: 2 })).toBe('a,b');
  });
});

describe('familyKeyOf', () => {
  it('is identical for two statements about the same thing', () => {
    const one = candidate({ id: 'a', statement: 'Count distinct movie ids when a movie repeats.' });
    const two = candidate({ id: 'b', statement: 'Use COUNT(DISTINCT movieid) for this question.' });
    expect(familyKeyOf(one)).toBe(familyKeyOf(two));
  });

  it('is identical for the same shape carrying different values', () => {
    const one = candidate({ id: 'a', payload: { template: 'COUNT(DISTINCT x)', limit: 3 } });
    const two = candidate({ id: 'b', payload: { template: 'SUM(y)', limit: 100 } });
    expect(familyKeyOf(one)).toBe(familyKeyOf(two));
  });

  it('separates two payloads whose shape differs, because that is a different rule', () => {
    const one = candidate({ id: 'a', payload: { template: 'x' } });
    const two = candidate({ id: 'b', payload: { template: 'x', limit: 1 } });
    expect(familyKeyOf(one)).not.toBe(familyKeyOf(two));
  });

  it('separates the two sides of an observation', () => {
    expect(familyKeyOf(candidate({ id: 'a', polarity: 'pass' }))).not.toBe(
      familyKeyOf(candidate({ id: 'b', polarity: 'repair' })),
    );
  });

  it('separates an unclassified observation from a classified one', () => {
    expect(familyKeyOf(candidate({ id: 'a' }))).not.toBe(
      familyKeyOf(candidate({ id: 'b', polarity: 'pass' })),
    );
  });

  it('separates kinds, namespaces and every scope field', () => {
    const base = familyKeyOf(candidate({ id: 'a' }));
    expect(familyKeyOf(candidate({ id: 'a', kind: 'strategy' }))).not.toBe(base);
    expect(familyKeyOf(candidate({ id: 'a', namespace: 'other' }))).not.toBe(base);
    for (const scope of [
      { task: 'bird.repair', domain: 'bird', schemaDigest: 'db_movielens' },
      { task: 'bird.answer', domain: 'bird2', schemaDigest: 'db_movielens' },
      { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_other' },
      { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movielens', intent: 'count' },
      { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movielens', field: 'directorid' },
      { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movielens', reasonCode: 'E_TYPE' },
    ]) {
      expect(familyKeyOf(candidate({ id: 'a', scope }))).not.toBe(base);
    }
  });

  it('is a 16-character content key, stable across calls and processes', () => {
    const key = familyKeyOf(candidate({ id: 'a' }));
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(familyKeyOf(candidate({ id: 'a' }))).toBe(key);
  });

  it('declares the version it was computed under, so a key change cannot be silent', () => {
    expect(FAMILY_KEY_VERSION).toBe('family/1');
  });
});

describe('induceFamilies', () => {
  it('merges paraphrases into one family and counts the wordings it absorbed', () => {
    const families = induceFamilies([
      candidate({ id: 'a', statement: 'Use DISTINCT because a movie repeats once per rating.' }),
      candidate({ id: 'b', statement: 'Use DISTINCT for movie ids: a movie repeats once per rating.' }),
      candidate({ id: 'c', statement: 'Use DISTINCT: a movie repeats once per rating, so count distinct ids.' }),
    ]);
    expect(families).toHaveLength(1);
    expect(families[0]?.variants).toBe(3);
    expect(families[0]?.evidences).toHaveLength(3);
  });

  it('counts support per task when a task was declared, per run otherwise', () => {
    const shared: EvidenceRef = { feedbackId: 'fb_a', runId: 'run_a', at: AT, weight: 0.9, taskId: 'task_1' };
    const second: EvidenceRef = { feedbackId: 'fb_b', runId: 'run_b', at: AT, weight: 0.9, taskId: 'task_1' };
    const third: EvidenceRef = { feedbackId: 'fb_c', runId: 'run_c', at: AT, weight: 0.9, taskId: 'task_2' };

    const oneTask = induceFamilies([
      candidate({ id: 'a', evidence: shared }),
      candidate({ id: 'b', evidence: second }),
    ]);
    expect(oneTask[0]?.observations).toBe(1);

    const twoTasks = induceFamilies([
      candidate({ id: 'a', evidence: shared }),
      candidate({ id: 'b', evidence: third }),
    ]);
    expect(twoTasks[0]?.observations).toBe(2);
  });

  it('counts one run once however many of its events say the same thing', () => {
    const families = induceFamilies([
      candidate({ id: 'a', evidence: { feedbackId: 'fb_1', runId: 'run_1', at: AT, weight: 0.5 } }),
      candidate({ id: 'b', evidence: { feedbackId: 'fb_2', runId: 'run_1', at: AT + 1, weight: 0.5 } }),
    ]);
    expect(families[0]?.observations).toBe(1);
    expect(families[0]?.weight).toBeCloseTo(1.0, 10);
  });

  it('keeps one wording verbatim - the one with the most evidence behind it - and never rewrites', () => {
    const heavy = 'Count DISTINCT movie ids: a movie repeats once per user rating.';
    const families = induceFamilies([
      candidate({ id: 'a', statement: 'Short.', evidence: { feedbackId: 'fb_a', runId: 'a', at: AT, weight: 0.2 } }),
      candidate({ id: 'b', statement: heavy, evidence: { feedbackId: 'fb_b', runId: 'b', at: AT, weight: 0.9 } }),
      candidate({ id: 'c', statement: 'Medium wording.', evidence: { feedbackId: 'fb_c', runId: 'c', at: AT, weight: 0.5 } }),
    ]);
    expect(families[0]?.statement).toBe(heavy);
    expect(families[0]?.representative.statement).toBe(heavy);
  });

  it('breaks a tie on the statement, so the choice does not depend on input order', () => {
    const alpha = 'Alpha wording.';
    const beta = 'Beta wording.';
    const evidence = (id: string): EvidenceRef => ({ feedbackId: `fb_${id}`, runId: id, at: AT, weight: 0.5 });
    const forward = induceFamilies([
      candidate({ id: 'a', statement: beta, evidence: evidence('a') }),
      candidate({ id: 'b', statement: alpha, evidence: evidence('b') }),
    ]);
    const backward = induceFamilies([
      candidate({ id: 'b', statement: alpha, evidence: evidence('b') }),
      candidate({ id: 'a', statement: beta, evidence: evidence('a') }),
    ]);
    expect(forward[0]?.statement).toBe(alpha);
    expect(backward[0]?.statement).toBe(alpha);
  });

  it('is order-independent for the family list as well as the wording', () => {
    const one = candidate({ id: 'a' });
    const two = candidate({ id: 'b', kind: 'strategy' });
    const three = candidate({ id: 'c', scope: { task: 'bird.answer', domain: 'other' } });
    const forward = induceFamilies([one, two, three]).map((family) => family.key);
    const backward = induceFamilies([three, one, two]).map((family) => family.key);
    expect(forward).toEqual(backward);
  });

  it('orders the merged evidence by time then id, so a replay reads the same list', () => {
    const families = induceFamilies([
      candidate({ id: 'a', evidence: { feedbackId: 'fb_b', runId: 'b', at: AT + 5, weight: 0.5 } }),
      candidate({ id: 'b', evidence: { feedbackId: 'fb_a', runId: 'a', at: AT, weight: 0.5 } }),
    ]);
    expect(families[0]?.evidences.map((entry) => entry.feedbackId)).toEqual(['fb_a', 'fb_b']);
  });

  it('returns nothing for no observations, rather than an empty family', () => {
    expect(induceFamilies([])).toEqual([]);
  });

  it('carries the identity fields a reader needs without re-deriving them', () => {
    const families = induceFamilies([candidate({ id: 'a', polarity: 'repair', payload: { sql: 'x' } })]);
    const family = families[0] as Family;
    expect(family.namespace).toBe('acme');
    expect(family.kind).toBe('constraint');
    expect(family.polarity).toBe('repair');
  });
});

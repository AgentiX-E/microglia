/**
 * R297 - the signature: a premise a reader can evaluate.
 *
 * `KnowledgeItem.when` was added in iteration 62 because rules credited with a hurt sat at the same
 * cosine distance from the question that was harmed as rules credited with a help (0.232 vs 0.228,
 * p = 0.86) and the same word coverage (0.133 vs 0.130). The diagnosis was that a statement says what
 * is true and nothing about *when* it is true. `when` closed that gap in the render - it is printed
 * before the statement - but it is free text, so the read path cannot evaluate it. That is why the
 * one stratum that reads positive on both folds, "non-aggregate with a stated premise" (+0.88pp train,
 * +3.68pp dev), could not be acted on automatically: the premise only existed for a human reader.
 *
 * A signature is that premise as data: `{ facets: [{ key, op, value }] }`, derived from the scope the
 * claim was learned under. `matchesSignature` evaluates it on the read side.
 *
 * The properties these tests pin:
 *
 *  1. **Derivation is total and ordered.** Every declared scope field becomes one `eq` facet, in a
 *     fixed order, and a blank field is not a premise.
 *  2. **Evaluation is fail-closed.** A facet whose feature the query does not declare is withheld -
 *     "cannot decide" is not "holds". This is the rule that stops an aggregate rule induced on one
 *     schema from migrating to another, and it is the opposite of `scopeMatches`, which treats a
 *     missing field as a match.
 *  3. **The verdict names its reason**, so a pack can report why it withheld an item instead of
 *     silently shrinking.
 *  4. **Nothing is read from the statement.** A signature over a scope with no facets is empty, and an
 *     empty signature never fits: a claim that states no premise is exactly the claim this project
 *     measured to be harmful.
 */
import { describe, expect, it } from 'vitest';
import type { KnowledgeScope } from '../../protocol/index.js';
import {
  FACET_KEYS,
  SIGNATURE_SCHEMA,
  matchesSignature,
  signatureOf,
  signatureVerdictOf,
} from '../signature.js';

const SCOPE: KnowledgeScope = {
  task: 'bird.answer',
  domain: 'bird',
  schemaDigest: 'db_movielens',
  intent: 'count-distinct',
  field: 'movieid',
  reasonCode: 'E_GROUP',
};

describe('signatureOf', () => {
  it('turns every declared scope field into one equality facet, in a fixed order', () => {
    expect(signatureOf(SCOPE)).toEqual({
      schema: SIGNATURE_SCHEMA,
      facets: [
        { key: 'task', op: 'eq', value: 'bird.answer' },
        { key: 'domain', op: 'eq', value: 'bird' },
        { key: 'schemaDigest', op: 'eq', value: 'db_movielens' },
        { key: 'intent', op: 'eq', value: 'count-distinct' },
        { key: 'field', op: 'eq', value: 'movieid' },
        { key: 'reasonCode', op: 'eq', value: 'E_GROUP' },
      ],
    });
  });

  it('skips fields that were not declared, and fields that are blank', () => {
    expect(signatureOf({ task: 'bird.answer', domain: '  ' })).toEqual({
      schema: SIGNATURE_SCHEMA,
      facets: [{ key: 'task', op: 'eq', value: 'bird.answer' }],
    });
  });

  it('never reads the statement: two claims with one scope have one signature', () => {
    const one = signatureOf({ task: 't', field: 'a' });
    const two = signatureOf({ task: 't', field: 'a' });
    expect(one).toEqual(two);
    expect(one.facets).toHaveLength(2);
  });

  it('declares its schema, so a consumer can refuse a version it does not understand', () => {
    expect(SIGNATURE_SCHEMA).toBe('microglia.signature/1');
  });

  it('names the keys it derives from, in the order it derives them', () => {
    expect(FACET_KEYS).toEqual(['task', 'domain', 'schemaDigest', 'intent', 'field', 'reasonCode']);
  });
});

describe('signatureVerdictOf', () => {
  const signature = signatureOf({ task: 'bird.answer', schemaDigest: 'db_movielens' });

  it('fits when the query declares every feature the premise names, with the same value', () => {
    const verdict = signatureVerdictOf(signature, {
      task: 'bird.answer',
      scope: { schemaDigest: 'db_movielens' },
    });
    expect(verdict).toEqual({ fits: true, reason: 'fits' });
  });

  it('reads a host feature that the scope does not carry', () => {
    const custom = {
      schema: SIGNATURE_SCHEMA,
      facets: [{ key: 'warehouse', op: 'eq' as const, value: 'clickhouse' }],
    };
    expect(
      signatureVerdictOf(custom, { task: 't', features: { warehouse: 'clickhouse' } }).fits,
    ).toBe(true);
  });

  it('withholds when the query does not declare the feature at all', () => {
    const verdict = signatureVerdictOf(signature, { task: 'bird.answer' });
    expect(verdict.fits).toBe(false);
    expect(verdict.reason).toBe('undeclared-feature');
    expect(verdict.facet?.key).toBe('schemaDigest');
  });

  it('withholds when the query declares a different value', () => {
    const verdict = signatureVerdictOf(signature, {
      task: 'bird.answer',
      scope: { schemaDigest: 'db_car' },
    });
    expect(verdict.fits).toBe(false);
    expect(verdict.reason).toBe('value-mismatch');
  });

  it('treats a blank declaration as no declaration, because a blank is not an answer', () => {
    const verdict = signatureVerdictOf(signature, {
      task: 'bird.answer',
      scope: { schemaDigest: '   ' },
    });
    expect(verdict.reason).toBe('undeclared-feature');
  });

  it('never fits an empty signature: a claim that states no premise states nothing to check', () => {
    const empty = { schema: SIGNATURE_SCHEMA, facets: [] } as const;
    expect(signatureVerdictOf(empty, { task: 'anything' })).toEqual({
      fits: false,
      reason: 'no-facets',
    });
  });

  it('enforces a floor on how much premise a claim must state', () => {
    const thin = signatureOf({ task: 'bird.answer' });
    expect(signatureVerdictOf(thin, { task: 'bird.answer' }, { minFacets: 2 })).toMatchObject({
      fits: false,
      reason: 'below-floor',
    });
    expect(signatureVerdictOf(thin, { task: 'bird.answer' }, { minFacets: 1 }).fits).toBe(true);
  });

  it('lets a facet require membership rather than equality', () => {
    const any = {
      schema: SIGNATURE_SCHEMA,
      facets: [{ key: 'domain', op: 'in' as const, value: ['bird', 'spider'] }],
    };
    expect(signatureVerdictOf(any, { task: 't', scope: { domain: 'spider' } }).fits).toBe(true);
    expect(signatureVerdictOf(any, { task: 't', scope: { domain: 'wikisql' } }).fits).toBe(false);
  });

  it('prefers a host-declared feature over the scope field of the same name', () => {
    const custom = {
      schema: SIGNATURE_SCHEMA,
      facets: [{ key: 'domain', op: 'eq' as const, value: 'override' }],
    };
    expect(
      signatureVerdictOf(custom, {
        task: 't',
        scope: { domain: 'scope-value' },
        features: { domain: 'override' },
      }).fits,
    ).toBe(true);
  });

  it('reports the first facet that decided, so a pack can name the reason', () => {
    const verdict = signatureVerdictOf(
      signatureOf({ task: 'bird.answer', domain: 'bird', field: 'movieid' }),
      { task: 'bird.answer', scope: { domain: 'car' } },
    );
    expect(verdict.facet).toEqual({ key: 'domain', op: 'eq', value: 'bird' });
  });

  it('matchesSignature is the boolean face of the same decision', () => {
    expect(matchesSignature(signature, { task: 'bird.answer', scope: { schemaDigest: 'db_car' } })).toBe(false);
    expect(
      matchesSignature(signature, { task: 'bird.answer', scope: { schemaDigest: 'db_movielens' } }),
    ).toBe(true);
  });
});

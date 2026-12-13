/**
 * R297 runtime wiring - the signature gate reaches recall -> buildPack.
 *
 * The signature is the only runtime gate the library evaluates without a host callback: a premise is
 * derived from the claim's own scope, so the check needs no module the bundle cannot afford. That makes
 * it cheap, and cheapness is exactly why it has to be pinned - a gate that costs nothing to call is a
 * gate that gets called on every pack, and the fail-closed rule then turns a host that forgot to declare
 * its schema into a host with an empty memory and no error.
 *
 * The five properties here are falsifiable:
 *
 *  1. **Zero-byte regression.** With no `signature` option the pack carries no `signatureGate` field and
 *     renders exactly as before. An upgrade may not change a published number.
 *  2. **The gate is a premise check, not a relevance check.** A claim whose scope states only the task
 *     name is withheld when the host asks for two facets, and kept when it asks for one.
 *  3. **Fail-closed.** A query that does not declare a feature the premise names withholds the claim. The
 *     pack says `undeclared-feature`, so a host can tell its own misconfiguration from a rule that does
 *     not apply.
 *  4. **Order.** The gate runs before diversification, so a withheld claim does not consume a slot that a
 *     claim which does apply could have filled. This is the difference between filtering and truncating.
 *  5. **Coexistence.** Every earlier gate's reading survives, and the signature reading is added beside
 *     them rather than replacing one.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type { CcGate, DistillCandidate, KnowledgeItem, KnowledgeScope } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { buildPack } from '../pack.js';

const AT = 1_700_000_000_000;

function item(id: string, statement: string, scope: KnowledgeScope): KnowledgeItem {
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope,
    statement,
    evidence: { feedbackId: `fb_${id}`, runId: `run_${id}`, at: AT, weight: 0.9 },
    trust: 0.9,
    dedupeKey: `k_${id}`,
  };
  return { ...createKnowledgeItem(candidate, defaultPolicy, AT, id), status: 'active' };
}

async function storeOf(items: readonly KnowledgeItem[]): Promise<EmbeddedMemory> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  for (const entry of items) await store.putKnowledge(entry);
  return store;
}

const TASK = 'bird.answer';
const QUERY = { task: TASK, text: 'count the distinct movie directors', namespace: 'acme' };

const SPECIFIC: KnowledgeScope = { task: TASK, domain: 'bird', schemaDigest: 'db_movie' };
const ONLY_TASK: KnowledgeScope = { task: TASK };

describe('R297 signature gate - zero-byte regression', () => {
  it('writes no signatureGate field when the host declared no signature', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const pack = await buildPack(QUERY, { memory });
    expect(pack.signatureGate).toBeUndefined();
    expect(pack.ids).toEqual(['a']);
  });

  it('leaves the rendered pack byte-identical when every claim passes the check', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const baseline = await buildPack(QUERY, { memory });
    const signed = await buildPack(QUERY, {
      memory,
      signature: { features: { domain: 'bird', schemaDigest: 'db_movie' } },
    });
    expect(signed.ids).toEqual(baseline.ids);
    expect(signed.hash).toBe(baseline.hash);
    expect(signed.rendered).toBe(baseline.rendered);
    expect(signed.signatureGate).toEqual({
      floor: 1,
      candidates: 1,
      withheld: 0,
      byReason: {},
    });
  });
});

describe('R297 signature gate - a premise, not a relevance score', () => {
  it('keeps a claim whose scope states the case and withholds one that states only the task', async () => {
    const memory = await storeOf([
      item('a', 'count distinct movie ids for director totals', SPECIFIC),
      item('b', 'count movies per year', ONLY_TASK),
    ]);
    const pack = await buildPack(QUERY, {
      memory,
      signature: {
        minFacets: 2,
        features: { domain: 'bird', schemaDigest: 'db_movie' },
      },
    });
    expect(pack.ids).toEqual(['a']);
    expect(pack.signatureGate).toEqual({
      floor: 2,
      candidates: 2,
      withheld: 1,
      byReason: { 'below-floor': 1 },
    });
  });

  it('keeps the task-only claim when the host asks for no more than the task', async () => {
    const memory = await storeOf([item('b', 'count movies per year', ONLY_TASK)]);
    const pack = await buildPack(QUERY, { memory, signature: {} });
    expect(pack.ids).toEqual(['b']);
    expect(pack.signatureGate?.withheld).toBe(0);
  });
});

describe('R297 signature gate - fail-closed', () => {
  it('withholds a claim whose schema the query never declares, and says so', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const pack = await buildPack(QUERY, { memory, signature: {} });
    expect(pack.ids).toEqual([]);
    expect(pack.signatureGate).toEqual({
      floor: 1,
      candidates: 1,
      withheld: 1,
      byReason: { 'undeclared-feature': 1 },
    });
  });

  it('withholds a claim induced on another schema, which is what an aggregate must not cross', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    // Declared as a host feature rather than on the query's scope: retrieval does not filter on it, so
    // this is the case the signature exists for and `scopeMatches` cannot see.
    const pack = await buildPack(QUERY, {
      memory,
      signature: { features: { domain: 'bird', schemaDigest: 'db_car' } },
    });
    expect(pack.ids).toEqual([]);
    expect(pack.signatureGate?.byReason).toEqual({ 'value-mismatch': 1 });
  });

  it('admits the same claim when the query declares what the claim was learned on', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const pack = await buildPack(
      { ...QUERY, scope: { domain: 'bird', schemaDigest: 'db_movie' } },
      { memory, signature: {} },
    );
    expect(pack.ids).toEqual(['a']);
    expect(pack.signatureGate?.withheld).toBe(0);
  });

  it('lets retrieval do its own filtering when the query declares another schema, and reads zero', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const pack = await buildPack(
      { ...QUERY, scope: { schemaDigest: 'db_car' } },
      { memory, signature: {} },
    );
    expect(pack.ids).toEqual([]);
    expect(pack.signatureGate?.candidates).toBe(0);
  });

  it('counts reasons once per withheld claim, so the reasons sum to the withheld count', async () => {
    const memory = await storeOf([
      item('a', 'count distinct movie ids', SPECIFIC),
      item('b', 'count distinct revenue totals', { task: TASK, field: 'revenue' }),
      item('c', 'count movies per year', ONLY_TASK),
    ]);
    const pack = await buildPack(QUERY, {
      memory,
      signature: { minFacets: 2, features: { domain: 'bird', schemaDigest: 'db_movie' } },
    });
    const reading = pack.signatureGate;
    expect(reading?.withheld).toBe(2);
    const total = Object.values(reading?.byReason ?? {}).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(reading?.withheld);
    expect(reading?.byReason).toEqual({ 'below-floor': 1, 'undeclared-feature': 1 });
  });
});

describe('R297 signature gate - order', () => {
  it('withholds before diversification, so a claim that does not apply cannot take the only slot', async () => {
    const memory = await storeOf([
      // The better lexical match, and the one a relevance-only selection keeps.
      item('loud', 'count the distinct movie directors by year', ONLY_TASK),
      // A weaker match that actually applies here.
      item('quiet', 'count directors', SPECIFIC),
    ]);
    const filterAfterSelect = await buildPack(QUERY, { memory, limit: 1 });
    expect(filterAfterSelect.ids).toEqual(['loud']);

    const filtered = await buildPack(QUERY, {
      memory,
      limit: 1,
      signature: { minFacets: 2, features: { domain: 'bird', schemaDigest: 'db_movie' } },
    });
    expect(filtered.ids).toEqual(['quiet']);
  });
});

describe('R297 signature gate - coexistence', () => {
  it('keeps every earlier reading and adds its own', async () => {
    const memory = await storeOf([
      item('a', 'count distinct movie ids', SPECIFIC),
      item('b', 'count movies per year', ONLY_TASK),
    ]);
    const ccGate: CcGate = () => ({ verdict: 'admit', reason: 'clean', flaggedIds: [] });
    const pack = await buildPack(QUERY, {
      memory,
      ccGate,
      signature: { minFacets: 2, features: { domain: 'bird', schemaDigest: 'db_movie' } },
    });
    expect(pack.ccGate?.verdict).toBe('admit');
    expect(pack.signatureGate?.withheld).toBe(1);
    expect(pack.ids).toEqual(['a']);
  });

  it('still reports its reading when an earlier gate emptied the pack', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const ccGate: CcGate = () => ({ verdict: 'block', reason: 'corrupted', flaggedIds: ['a'] });
    const pack = await buildPack(QUERY, { memory, ccGate, signature: {} });
    expect(pack.ids).toEqual([]);
    expect(pack.suppressed).toBe('compositional-block');
    expect(pack.signatureGate).toEqual({
      floor: 1,
      candidates: 1,
      withheld: 1,
      byReason: { 'undeclared-feature': 1 },
    });
  });

  it('is not consulted when the host declared no signature, even beside a gate that is', async () => {
    const memory = await storeOf([item('a', 'count distinct movie ids', SPECIFIC)]);
    const ccGate: CcGate = () => ({ verdict: 'admit', reason: 'clean', flaggedIds: [] });
    const pack = await buildPack(QUERY, { memory, ccGate });
    expect(pack.ccGate?.verdict).toBe('admit');
    expect(pack.signatureGate).toBeUndefined();
  });
});

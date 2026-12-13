/**
 * R267 — the compositional gate wired into the runtime recall path.
 *
 * The gate module itself is a pure function bound by its own three-reader contract. These tests pin the
 * *wiring*: a host injects a gate callback, `buildPack` runs it over the retrieved set after MMR and acts
 * on the verdict. Two properties matter and both are falsifiable here:
 *
 *  1. Zero-byte regression — with no gate injected, every pack is rendered exactly as before, and the new
 *     `ccGate` field does not appear. (The same invariant `speak.test.ts` pins for `decision`.)
 *  2. The gate is a real product decision when a host injects one — `admit` leaves the pack alone,
 *     `quarantine` withholds the flagged ids, `block` yields a named silence a host can tell apart from
 *     "nothing matched". The reading is recorded so product and evaluation agree on what happened.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type { CcGate, CcGateResult, DistillCandidate, KnowledgeItem } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { buildPack } from '../pack.js';

const AT = 1_700_000_000_000;

function item(id: string, statement: string): KnowledgeItem {
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'retail.return', domain: 'retail' },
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

const STRONG = 'A return action carries the item ids being returned for the order.';
const WEAK = 'The order id is required to locate the purchase.';
const QUERY = {
  task: 'retail.return',
  text: 'return the item on this order and refund the customer',
  namespace: 'acme',
};

const gate = (result: Omit<CcGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): CcGate =>
  () => ({ flaggedIds: [], ...result });

describe('R267 recall wiring — zero-byte regression', () => {
  it('writes no ccGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.ccGate).toBeUndefined();
  });

  it('renders byte-identically with no gate versus a gate that admits everything', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    const plain = await buildPack(QUERY, { memory: store });
    const admitted = await buildPack(QUERY, {
      memory: store,
      ccGate: gate({ verdict: 'admit', reason: 'clean' }),
    });
    expect(admitted.rendered).toBe(plain.rendered);
    expect(admitted.ids).toEqual(plain.ids);
    expect(admitted.hash).toBe(plain.hash);
  });

  it('an admit gate still records its observer reading', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: gate({ verdict: 'admit', reason: 'clean' }),
    });
    expect(pack.ccGate?.verdict).toBe('admit');
    expect(pack.ccGate?.withheld).toBe(0);
    expect(pack.ccGate?.candidates).toBeGreaterThan(0);
  });
});

describe('R267 recall wiring — a real product decision', () => {
  it('quarantine withholds the flagged ids and records the withheld count', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: gate({ verdict: 'quarantine', reason: 'same-slot-conflict', flaggedIds: ['k_2'] }),
    });
    expect(pack.ccGate?.verdict).toBe('quarantine');
    expect(pack.ccGate?.withheld).toBe(1);
    expect(pack.ids).not.toContain('k_2');
  });

  it('block yields a named silence distinct from an empty store', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: gate({ verdict: 'block', reason: 'dormant-trigger', flaggedIds: ['k_1', 'k_2'] }),
    });
    expect(pack.ids).toEqual([]);
    expect(pack.suppressed).toBe('compositional-block');
    expect(pack.ccGate?.verdict).toBe('block');
    expect(pack.ccGate?.withheld).toBe(2);
  });

  it('the gate sees the retrieved set after MMR and the live context', async () => {
    const store = await storeOf([item('k_1', STRONG), item('k_2', WEAK)]);
    let seen = 0;
    let seenContext = '';
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: (input) => {
        seen = input.items.length;
        seenContext = input.context;
        return { verdict: 'admit', reason: 'clean', flaggedIds: [] };
      },
    });
    expect(seen).toBe(pack.ccGate?.candidates);
    expect(seenContext).toBe(QUERY.text);
  });

  it('quarantine on an already-empty selection does not fabricate a suppression', async () => {
    const store = await EmbeddedMemory.open(new MemoryJournal());
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: gate({ verdict: 'quarantine', reason: 'same-slot-conflict', flaggedIds: [] }),
    });
    expect(pack.ids).toEqual([]);
    expect(pack.ccGate?.withheld).toBe(0);
    expect(pack.suppressed).toBeUndefined();
  });
});

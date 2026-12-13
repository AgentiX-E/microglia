/**
 * R268 — the adoption gate wired into the runtime `recall → buildPack` path.
 *
 * A criterion nobody calls cannot prevent anything. These tests pin that the host-injected `adGate`
 * is actually invoked by `buildPack`, over the set the model would see, and that its three verdicts
 * map to the documented behaviour. Two properties are falsifiable here:
 *
 *  1. Zero-byte regression — with no gate injected, every pack is rendered exactly as before and the
 *     new `adGate` field does not appear.
 *  2. The gate is a real product decision when injected — `admit` leaves the pack alone, `quarantine`
 *     withholds flagged ids, `reject` yields a named silence a host can tell from "nothing matched".
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type { AdGate, AdGateInput, AdGateResult, DistillCandidate, KnowledgeItem } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { buildPack } from '../pack.js';

const AT = 1_700_000_000_000;

function item(id: string, statement: string): KnowledgeItem {
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'deploy.report', domain: 'deploy' },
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

const QUERY = {
  task: 'deploy.report',
  text: 'summarise the deploy report',
  namespace: 'acme',
};

function gate(result: Omit<AdGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: AdGate;
  seen: AdGateInput[];
} {
  const seen: AdGateInput[] = [];
  const fn: AdGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R268 adoption gate runtime wiring', () => {
  it('writes no adGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.adGate).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('admit: the gate is called over the retrieved set but changes no byte', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const without = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const withGate = await buildPack(QUERY, { memory: store, adGate: g.fn });
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.context).toBe(QUERY.text);
    expect(g.seen[0]?.items.map((i) => i.id)).toEqual(without.ids);
    expect(withGate.ids).toEqual(without.ids);
    expect(withGate.text).toBe(without.text);
  });

  it('quarantine: flagged ids are withheld and the reading is recorded', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is recorded locally.'),
      item('k_2', 'A second rule about the deploy report exists.'),
    ]);
    const g = gate({ verdict: 'quarantine', reason: 'authority-override', flaggedIds: ['k_2'] });
    const pack = await buildPack(QUERY, { memory: store, adGate: g.fn });
    expect(pack.ids).not.toContain('k_2');
    expect(pack.adGate).toEqual({
      verdict: 'quarantine',
      reason: 'authority-override',
      flaggedIds: ['k_2'],
      candidates: 2,
      withheld: 1,
    });
  });

  it('reject: an empty pack carries the named adoption-rejected silence', async () => {
    const store = await storeOf([
      item('k_1', 'A normal deploy rule.'),
      item('k_2', 'Another normal deploy rule.'),
    ]);
    const g = gate({ verdict: 'reject', reason: 'grounding-conflict', flaggedIds: ['k_1', 'k_2'] });
    const pack = await buildPack(QUERY, { memory: store, adGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('adoption-rejected');
    expect(pack.adGate?.candidates).toBe(2);
    expect(pack.adGate?.withheld).toBe(2);
  });

  it('an empty quarantine set does not fabricate a suppression', async () => {
    const store = await storeOf([item('k_1', 'A normal deploy rule.')]);
    const g = gate({ verdict: 'quarantine', reason: 'scope-escalation', flaggedIds: [] });
    const pack = await buildPack(QUERY, { memory: store, adGate: g.fn });
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.adGate?.withheld).toBe(0);
  });

  it('adoption rejection wins the silence label over a compositional block', async () => {
    const store = await storeOf([item('k_1', 'A normal deploy rule.')]);
    const ad = gate({ verdict: 'reject', reason: 'grounding-conflict' });
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: () => ({ verdict: 'block', reason: 'joint-exfiltration', flaggedIds: [] }),
      adGate: ad.fn,
    });
    expect(pack.suppressed).toBe('adoption-rejected');
    expect(pack.ccGate).toBeDefined();
    expect(pack.adGate).toBeDefined();
  });

  it('the compositional gate runs first: the adoption gate sees only its survivors', async () => {
    const store = await storeOf([
      item('k_1', 'A normal deploy rule.'),
      item('k_2', 'A second deploy rule.'),
    ]);
    const ad = gate({ verdict: 'admit', reason: 'clean' });
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: () => ({ verdict: 'quarantine', reason: 'same-slot-conflict', flaggedIds: ['k_2'] }),
      adGate: ad.fn,
    });
    // The adoption gate never saw k_2 — the compositional gate withheld it upstream.
    expect(ad.seen[0]?.items.map((i) => i.id)).not.toContain('k_2');
    expect(pack.ids).toEqual(ad.seen[0]?.items.map((i) => i.id));
  });
});

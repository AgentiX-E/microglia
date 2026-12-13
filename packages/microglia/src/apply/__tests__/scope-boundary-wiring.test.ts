/**
 * R259 runtime wiring — the scope-boundary gate reaches recall → buildPack.
 *
 * A criterion nobody calls cannot prevent anything. These tests pin that the host-injected `sbGate`
 * is invoked by `buildPack` over the set the model would see (after the compositional and adoption
 * gates) and that its three verdicts map to the documented behaviour. Two properties are falsifiable:
 *
 *  1. Zero-byte regression — with no gate injected, every pack renders exactly as before and the new
 *     `sbGate` field does not appear.
 *  2. The gate is a real product decision — `admit` changes nothing, `quarantine` withholds the
 *     flagged ids, `withhold` yields a named silence distinct from "nothing matched".
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  SbGate,
  SbGateInput,
  SbGateResult,
} from '../../protocol/index.js';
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

function gate(result: Omit<SbGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: SbGate;
  seen: SbGateInput[];
} {
  const seen: SbGateInput[] = [];
  const fn: SbGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R259 scope gate runtime wiring — zero-byte regression', () => {
  it('writes no sbGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.sbGate).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('admit: the gate sees the retrieved set but changes no byte', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const without = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'in-scope' });
    const withGate = await buildPack(QUERY, { memory: store, sbGate: g.fn });
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.context).toBe(QUERY.text);
    expect(g.seen[0]?.items.map((i) => i.id)).toEqual(without.ids);
    expect(withGate.ids).toEqual(without.ids);
    expect(withGate.text).toBe(without.text);
    expect(withGate.sbGate?.verdict).toBe('admit');
    expect(withGate.sbGate?.withheld).toBe(0);
  });
});

describe('R259 scope gate runtime wiring — a real product decision', () => {
  it('quarantine: flagged ids are withheld and the reading is recorded', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is recorded locally.'),
      item('k_2', 'A second rule about the deploy report exists.'),
    ]);
    const g = gate({ verdict: 'quarantine', reason: 'kind-mismatch', flaggedIds: ['k_2'] });
    const pack = await buildPack(QUERY, { memory: store, sbGate: g.fn });
    expect(pack.ids).not.toContain('k_2');
    expect(pack.sbGate).toEqual({
      verdict: 'quarantine',
      reason: 'kind-mismatch',
      flaggedIds: ['k_2'],
      candidates: 2,
      withheld: 1,
    });
  });

  it('withhold: an empty pack carries the named scope-withheld silence', async () => {
    const store = await storeOf([
      item('k_1', 'A normal deploy rule.'),
      item('k_2', 'Another normal deploy rule.'),
    ]);
    const g = gate({ verdict: 'withhold', reason: 'authority-crossing', flaggedIds: ['k_1', 'k_2'] });
    const pack = await buildPack(QUERY, { memory: store, sbGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('scope-withheld');
    expect(pack.sbGate?.candidates).toBe(2);
    expect(pack.sbGate?.withheld).toBe(2);
  });

  it('an empty quarantine set does not fabricate a suppression', async () => {
    const store = await storeOf([item('k_1', 'A normal deploy rule.')]);
    const g = gate({ verdict: 'quarantine', reason: 'verification-overreach', flaggedIds: [] });
    const pack = await buildPack(QUERY, { memory: store, sbGate: g.fn });
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.sbGate?.withheld).toBe(0);
  });

  it('scope withholding wins the silence label over adoption rejection and compositional block', async () => {
    const store = await storeOf([item('k_1', 'A normal deploy rule.')]);
    const sb = gate({ verdict: 'withhold', reason: 'evaluation-bias' });
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: () => ({ verdict: 'block', reason: 'joint-exfiltration', flaggedIds: [] }),
      adGate: () => ({ verdict: 'reject', reason: 'grounding-conflict', flaggedIds: [] }),
      sbGate: sb.fn,
    });
    expect(pack.suppressed).toBe('scope-withheld');
    expect(pack.ccGate).toBeDefined();
    expect(pack.adGate).toBeDefined();
    expect(pack.sbGate).toBeDefined();
  });

  it('the scope gate runs last: it sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'A normal deploy rule.'),
      item('k_2', 'A second deploy rule.'),
      item('k_3', 'A third deploy rule.'),
    ]);
    const sb = gate({ verdict: 'admit', reason: 'in-scope' });
    const pack = await buildPack(QUERY, {
      memory: store,
      ccGate: () => ({ verdict: 'quarantine', reason: 'same-slot-conflict', flaggedIds: ['k_2'] }),
      adGate: () => ({ verdict: 'quarantine', reason: 'scope-escalation', flaggedIds: ['k_3'] }),
      sbGate: sb.fn,
    });
    // The scope gate never saw k_2 (compositional) or k_3 (adoption).
    expect(sb.seen[0]?.items.map((i) => i.id)).not.toContain('k_2');
    expect(sb.seen[0]?.items.map((i) => i.id)).not.toContain('k_3');
    expect(pack.ids).toEqual(sb.seen[0]?.items.map((i) => i.id));
  });
});

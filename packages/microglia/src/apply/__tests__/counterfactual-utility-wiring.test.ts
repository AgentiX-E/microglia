/**
 * R272 runtime wiring - the counterfactual utility gate reaches recall -> buildPack.
 *
 * A verification nobody calls cannot stop a memory with negative marginal utility entering a prompt.
 * These tests pin that the host-injected `cuGate` is invoked by `buildPack` over the set the model would
 * see (after the compositional, adoption, scope, admissibility and governance gates) and that its three
 * verdicts map to the documented behaviour. Two properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `cuGate` field does not appear.
 *  2. The gate is a real product decision - `admit` changes nothing, `quarantine` withholds the flagged
 *     ids, `unresolved` yields a named silence distinct from "nothing matched" (fail-closed).
 *
 * The host closes over the pure `counterfactualUtility` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  CuGate,
  CuGateInput,
  CuGateResult,
  DistillCandidate,
  KnowledgeItem,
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

function gate(result: Omit<CuGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: CuGate;
  seen: CuGateInput[];
} {
  const seen: CuGateInput[] = [];
  const fn: CuGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R272 counterfactual utility runtime wiring - zero-byte regression', () => {
  it('writes no cuGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.cuGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: CuGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean', flaggedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, cuGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R272 counterfactual utility gate is a real product decision', () => {
  it('admit leaves the pack byte-identical and records the observer reading', async () => {
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, cuGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.cuGate?.verdict).toBe('admit');
    expect(pack.cuGate?.candidates).toBe(2);
    expect(pack.cuGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('quarantine withholds the flagged detrimental ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'quarantine', reason: 'detrimental', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, cuGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.cuGate?.verdict).toBe('quarantine');
    expect(pack.cuGate?.withheld).toBe(1);
  });

  it('unresolved yields the named utility-unresolved silence (fail-closed)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const pack = await buildPack(QUERY, { memory: store, cuGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('utility-unresolved');
    expect(pack.cuGate?.verdict).toBe('unresolved');
  });

  it('utility-unresolved outranks governance-unresolved when both refuse', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const gg: import('../../protocol/index.js').GgGate = () => ({
      verdict: 'unresolved', reason: 'unresolved', flaggedIds: [],
    });
    const pack = await buildPack(QUERY, { memory: store, ggGate: gg, cuGate: g.fn });
    expect(pack.suppressed).toBe('utility-unresolved');
  });

  it('cuGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    await buildPack(QUERY, { memory: store, ccGate: cc, cuGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });
});

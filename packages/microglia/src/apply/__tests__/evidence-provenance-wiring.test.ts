/**
 * R274 runtime wiring - the evidence-provenance gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot stop a contradicted lesson or a revoked verdict from reaching the
 * prompt. These tests pin that the host-injected `evGate` is invoked by `buildPack` over the set the
 * model would see (after the previous seven gates) and that its verdicts map to the documented
 * behaviour. Two properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `evGate` field does not appear.
 *  2. The gate is a real product decision - `admit` leaves the pack alone, `withdraw` withholds the
 *     flagged ids, and `unresolved` yields a named silence distinct from "nothing matched" (fail-closed).
 *
 * The host closes over the pure `evidenceProvenance` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  EvGate,
  EvGateInput,
  EvGateResult,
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

function gate(result: Omit<EvGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: EvGate;
  seen: EvGateInput[];
} {
  const seen: EvGateInput[] = [];
  const fn: EvGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R274 evidence-provenance runtime wiring - zero-byte regression', () => {
  it('writes no evGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.evGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: EvGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean', flaggedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, evGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R274 evidence-provenance gate is a real product decision', () => {
  it('admit with an empty flag list leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, evGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.evGate?.verdict).toBe('admit');
    expect(pack.evGate?.candidates).toBe(2);
    expect(pack.evGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('withdraw withholds the flagged ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'withdraw', reason: 'contradiction', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, evGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.evGate?.verdict).toBe('withdraw');
    expect(pack.evGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('unresolved yields the named evidence-unresolved silence (fail-closed)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const pack = await buildPack(QUERY, { memory: store, evGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('evidence-unresolved');
    expect(pack.evGate?.verdict).toBe('unresolved');
  });

  it('evidence-unresolved outranks budget-unresolved when both refuse', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const bs: import('../../protocol/index.js').BsGate = () => ({
      verdict: 'unresolved', reason: 'unresolved', selectedIds: [], flaggedIds: [],
    });
    const pack = await buildPack(QUERY, { memory: store, bsGate: bs, evGate: g.fn });
    expect(pack.suppressed).toBe('evidence-unresolved');
  });

  it('evGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    await buildPack(QUERY, { memory: store, ccGate: cc, evGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });
});

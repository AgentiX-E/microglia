/**
 * R270 runtime wiring — retrieval-admissibility reaches recall → buildPack.
 *
 * A verification nobody calls cannot prevent an inadmissible memory entering a prompt. These tests
 * pin that the host-injected `raGate` is invoked by `buildPack` over the set the model would see
 * (after the compositional, adoption and scope gates) and that its three verdicts map to the
 * documented behaviour. Two properties are falsifiable:
 *
 *  1. Zero-byte regression — with no gate injected, every pack renders exactly as before and the new
 *     `raGate` field does not appear.
 *  2. The gate is a real product decision — `admit` changes nothing, `quarantine` withholds the
 *     flagged ids, `unresolved` yields a named silence distinct from "nothing matched" (fail-closed).
 *
 * The host closes over the pure `retrievalAdmissibility` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  RaGate,
  RaGateInput,
  RaGateResult,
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

function gate(result: Omit<RaGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: RaGate;
  seen: RaGateInput[];
} {
  const seen: RaGateInput[] = [];
  const fn: RaGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R270 retrieval-admissibility runtime wiring — zero-byte regression', () => {
  it('writes no raGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.raGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: RaGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean', flaggedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    // Injecting an observer gate that would admit is byte-identical on the pack itself.
    const pack = await buildPack(QUERY, { memory: store, raGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R270 retrieval-admissibility gate is a real product decision', () => {
  it('admit leaves the pack byte-identical and records the observer reading', async () => {
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, raGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.sbGate).toBeUndefined();
    expect(pack.raGate?.verdict).toBe('admit');
    expect(pack.raGate?.candidates).toBe(2);
    expect(pack.raGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('quarantine withholds the flagged ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'quarantine', reason: 'inadmissible', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, raGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.raGate?.verdict).toBe('quarantine');
    expect(pack.raGate?.withheld).toBe(1);
  });

  it('unresolved yields the named admissibility-unresolved silence (fail-closed)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const pack = await buildPack(QUERY, { memory: store, raGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('admissibility-unresolved');
    expect(pack.raGate?.verdict).toBe('unresolved');
  });

  it('the strictest named silence wins when an earlier gate also refused', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved' });
    const ad: import('../../protocol/index.js').AdGate = () => ({
      verdict: 'reject', reason: 'grounding-conflict', flaggedIds: [],
    });
    const pack = await buildPack(QUERY, { memory: store, adGate: ad, raGate: g.fn });
    // The earlier adoption gate emptied the set, so the admissibility gate saw zero candidates but
    // still asserted unresolved; the later (stricter) gate owns the label.
    expect(pack.suppressed).toBe('admissibility-unresolved');
  });

  it('raGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    await buildPack(QUERY, { memory: store, ccGate: cc, raGate: g.fn });
    // The cc gate flagged no ids (empty flaggedIds) but asserted quarantine; survivors unchanged.
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });
});

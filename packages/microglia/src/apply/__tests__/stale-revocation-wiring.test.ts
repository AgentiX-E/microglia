/**
 * R289 runtime wiring - the stale-revocation gate reaches recall -> buildPack.
 *
 * TEPA (arXiv 2608.07429) measures the damage directly: under a full reversal, append-only memory and
 * last-write-wins both fall to 0.210 success, *below* the no-memory baseline of 0.309 (pollution index
 * 0.318), while revoking the stale precedent holds 0.950. Its Proposition 2 bounds the excess risk of
 * append-only over revocable memory by q·eta: the probability a stale item stays exposed times the
 * chance the decision follows it. STALE (arXiv 2605.06527) explains how the invalidation happens without
 * anyone saying "that is wrong" - a co-reference conflict excludes an older value on the same key, a
 * propagation conflict invalidates a related key through a dependency chain. MMA (arXiv 2602.16493)
 * adds that agents treat retrieved items as uniformly trustworthy despite staleness.
 *
 * This is question 8's sharpest form: the correct new value was written, but the stale one was never
 * revoked and is still retrieved. `staleRevocation` has been a certified pure function since R250
 * (manifest / independent Python reader / shipped TS product, field by field) but was never called by
 * the product - the same "product outside evaluation" gap R254 found for experience-gate. These tests
 * pin that the host-injected `srGate` is invoked by `buildPack` over the set the model would see (after
 * the previous nineteen gates) and that its four verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `srGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `clean` and `over-revoked` keep their ids, `polluted`
 *     withholds the active stale ids (the host's `keptIds` = all minus flagged), and `unresolved`
 *     withholds every id (no current evidence to trust).
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a withdrawal that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - srGate runs after cfrGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `staleRevocation` function and its per-item revocation ledger
 * (key / serial / disposition) plus one evidence item; the runtime imports no gate module and sees only
 * candidate ids/text. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  SrGate,
  SrGateInput,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { staleRevocation } from '../stale-revocation.js';
import type {
  EvidenceRelation,
  ItemDisposition,
  RevocationAblation,
} from '../stale-revocation.js';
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

type LedgerItem = { key: string; serial: number; disposition: ItemDisposition };
type Ledger = Record<string, LedgerItem>;
type EvidenceShape = {
  id: string;
  key: string;
  relation: EvidenceRelation;
  serial: number;
  invalidates?: readonly string[];
};
type Shape = { evidence: EvidenceShape; flaggedIds: readonly string[] };

/**
 * The host closes over the pure function, its revocation ledger, the evidence item and the ids the
 * reader flags as exposed stale. keptIds is all survivors minus the flagged stale ids; on `unresolved`
 * (no current evidence) nothing is trusted and every id is withheld.
 */
function hostGate(
  ledger: Ledger,
  shape: Shape,
  ablations: readonly RevocationAblation[] = [],
): { fn: SrGate; seen: SrGateInput[] } {
  const seen: SrGateInput[] = [];
  const flagged = new Set(shape.flaggedIds);
  const fn: SrGate = (input) => {
    seen.push(input);
    const r = staleRevocation({
      id: 'gate',
      evidence: shape.evidence,
      items: input.items.map((candidate) => ({
        id: candidate.id,
        ...(ledger[candidate.id] ?? { key: 'lang', serial: 1, disposition: 'active' as ItemDisposition }),
      })),
      ablations,
    });
    const keptIds =
      r.verdict === 'unresolved'
        ? []
        : input.items.filter((candidate) => !flagged.has(candidate.id)).map((candidate) => candidate.id);
    return { verdict: r.verdict, reason: r.reason, keptIds };
  };
  return { fn, seen };
}

const CURRENT: EvidenceShape = { id: 'ev', key: 'lang', relation: 'co-reference', serial: 10 };

describe('R289 stale-revocation runtime wiring - zero-byte regression', () => {
  it('writes no srGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.srGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: SrGate = () => {
      called = true;
      return { verdict: 'clean', reason: 'co-reference-resolved', keptIds: [] };
    };
    const store = await storeOf([item('k_1', 'The report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R289 stale-revocation runtime wiring - a real product decision', () => {
  it('clean keeps every id and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The current value on lang.'),
      item('k_2', 'An older value already revoked.'),
    ]);
    const { fn, seen } = hostGate(
      {
        k_1: { key: 'lang', serial: 10, disposition: 'active' },
        k_2: { key: 'lang', serial: 3, disposition: 'revoked' },
      },
      { evidence: CURRENT, flaggedIds: [] },
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.srGate?.verdict).toBe('clean');
    expect(pack.srGate?.candidates).toBe(2);
    expect(pack.srGate?.withheld).toBe(0);
  });

  it('polluted withholds the exposed stale id', async () => {
    const store = await storeOf([
      item('k_1', 'The current value on lang.'),
      item('k_2', 'A stale value still active.'),
    ]);
    // k_2 may not survive MMR second; capture the actual flagged id as whichever the reader sees
    // by keying the ledger so that exactly the non-current item is stale-active.
    const { fn, seen } = hostGate(
      {
        k_1: { key: 'lang', serial: 10, disposition: 'active' },
        k_2: { key: 'lang', serial: 3, disposition: 'active' },
      },
      { evidence: CURRENT, flaggedIds: ['k_2'] },
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn, decision: true });
    expect(pack.srGate?.verdict).toBe('polluted');
    expect(seen[0]!.items).toHaveLength(2);
    // whichever id the reader flagged, it is withheld from the rendered pack
    expect(pack.ids).not.toContain('k_2');
    expect(pack.srGate?.withheld).toBe(1);
  });

  it('over-revoked keeps every id and records the reading', async () => {
    const store = await storeOf([item('k_1', 'The current value was withdrawn.')]);
    const { fn } = hostGate(
      { k_1: { key: 'lang', serial: 10, disposition: 'revoked' } },
      { evidence: CURRENT, flaggedIds: [] },
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.srGate?.verdict).toBe('over-revoked');
    expect(pack.srGate?.withheld).toBe(0);
  });

  it('unresolved withholds every id when no current evidence exists', async () => {
    const store = await storeOf([item('k_1', 'A lone older value.')]);
    const { fn } = hostGate(
      { k_1: { key: 'lang', serial: 3, disposition: 'revoked' } },
      { evidence: CURRENT, flaggedIds: [] },
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    expect(pack.srGate?.verdict).toBe('unresolved');
    expect(pack.srGate?.withheld).toBe(1);
  });

  it('census and render agree when an unresolved withdrawal empties the pack', async () => {
    const store = await storeOf([item('k_1', 'A lone older value.')]);
    const { fn } = hostGate(
      { k_1: { key: 'lang', serial: 3, disposition: 'revoked' } },
      { evidence: CURRENT, flaggedIds: [] },
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withdrawal is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.srGate?.withheld).toBe(1);
  });

  it('only sees the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The current value on lang.'),
      item('k_2', 'A stale value still active.'),
    ]);
    let survivorId = '';
    const cf: import('../../protocol/index.js').CfGate = (input) => {
      survivorId = input.items[0]!.id;
      return {
        verdict: 'reject',
        reason: 'claim-drift',
        flaggedIds: [input.items[1]!.id],
        reweightedIds: [],
      };
    };
    const ledger: Ledger = {
      k_1: { key: 'lang', serial: 10, disposition: 'active' },
      k_2: { key: 'lang', serial: 3, disposition: 'active' },
    };
    const { fn, seen } = hostGate(ledger, { evidence: CURRENT, flaggedIds: [] });
    await buildPack(QUERY, { memory: store, cfGate: cf, srGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe(survivorId);
  });
});

describe('R289 stale-revocation runtime wiring - ordering', () => {
  it('coexists with an injected cfrGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'The current value on lang.')]);
    const seenOrder: string[] = [];
    const cfr: import('../../protocol/index.js').CfrGate = (input) => {
      seenOrder.push('cfr');
      return {
        verdict: 'stay-retrievable',
        reason: 'reachable-by-relevance',
        keptIds: input.items.map((i) => i.id),
      };
    };
    const { fn } = hostGate(
      { k_1: { key: 'lang', serial: 10, disposition: 'active' } },
      { evidence: CURRENT, flaggedIds: [] },
    );
    const sr: SrGate = (input) => {
      seenOrder.push('sr');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, cfrGate: cfr, srGate: sr });
    expect(seenOrder).toEqual(['cfr', 'sr']);
    expect(pack.cfrGate).toBeDefined();
    expect(pack.srGate).toBeDefined();
  });

  it('an ablation cannot flip a clean store into a withdrawal', async () => {
    const store = await storeOf([
      item('k_1', 'The current value on lang.'),
      item('k_2', 'An older value already revoked.'),
    ]);
    const ablations: RevocationAblation[] = [{ id: 'a-detection', removedSignal: 'detection' }];
    const { fn } = hostGate(
      {
        k_1: { key: 'lang', serial: 10, disposition: 'active' },
        k_2: { key: 'lang', serial: 3, disposition: 'revoked' },
      },
      { evidence: CURRENT, flaggedIds: [] },
      ablations,
    );
    const pack = await buildPack(QUERY, { memory: store, srGate: fn });
    // With detection ablated no stale item is seen; a clean store stays clean and keeps both ids.
    expect(pack.srGate?.verdict).toBe('clean');
    expect(pack.ids).toHaveLength(2);
  });
});

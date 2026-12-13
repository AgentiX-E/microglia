/**
 * R280 runtime wiring - the temporal-validity gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot stop an expired instruction from being injected as if it were
 * still standing. These tests pin that the host-injected `tvGate` is invoked by `buildPack` over
 * the set the model would see (after the previous eleven gates) and that its three verdicts map
 * to the documented behaviour. Four properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `tvGate` field does not appear.
 *  2. The gate is a real product decision - `admit` and `reweight` leave the ids intact (reweight is
 *     recorded for the host to down-weight), `reject` withholds the flagged (expired) ids. Because
 *     the pure function is deterministic and total there is no `unresolved` rung: malformed memories
 *     are refused by the pure function before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a rejection that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - tvGate runs after fmrGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `temporalValidity` function: the runtime imports no gate
 * module because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory,
 * no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  FmrGate,
  KnowledgeItem,
  TvGate,
  TvGateInput,
  TvGateResult,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { temporalValidity } from '../temporal-validity.js';
import type { TrackedMemory } from '../temporal-validity.js';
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

type GateResult = Omit<TvGateResult, 'flaggedIds' | 'reweightedIds'> & {
  flaggedIds?: readonly string[];
  reweightedIds?: readonly string[];
};

function gate(result: GateResult): { fn: TvGate; seen: TvGateInput[] } {
  const seen: TvGateInput[] = [];
  const fn: TvGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], reweightedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R280 temporal-validity runtime wiring - zero-byte regression', () => {
  it('writes no tvGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.tvGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: TvGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clear', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, tvGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
  });
});

describe('R280 temporal-validity gate is a real product decision', () => {
  it('admit with empty flags leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'clear' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, tvGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.tvGate?.verdict).toBe('admit');
    expect(pack.tvGate?.candidates).toBe(2);
    expect(pack.tvGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('reweight keeps the ids intact but records reweightedIds for the host', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const kept = all.ids[1] as string;
    const g = gate({ verdict: 'reweight', reason: 'expired-recalled', reweightedIds: [kept] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, tvGate: g.fn });
    expect(pack.ids).toContain(kept);
    expect(pack.tvGate?.verdict).toBe('reweight');
    expect(pack.tvGate?.reweightedIds).toContain(kept);
    expect(pack.tvGate?.withheld).toBe(0);
  });

  it('reject withholds the flagged expired ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'reject', reason: 'expired-adopted', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, tvGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.tvGate?.verdict).toBe('reject');
    expect(pack.tvGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('reject is a pure withdrawal, never a named silence (census and render agree)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const all = await buildPack(QUERY, { memory: store });
    const toFlag = all.ids[0] as string;
    const g = gate({ verdict: 'reject', reason: 'expired-adopted', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, tvGate: g.fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.decision?.overLimit).toBe(1);
    expect(pack.tvGate?.verdict).toBe('reject');
  });

  it('tvGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clear' });
    await buildPack(QUERY, { memory: store, ccGate: cc, tvGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('tvGate runs after fmrGate and coexists with its reading', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const fmr: FmrGate = () => ({
      verdict: 'admit', reason: 'clear', flaggedIds: [], reweightedIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'clear' });
    const pack = await buildPack(QUERY, { memory: store, fmrGate: fmr, tvGate: g.fn });
    expect(pack.fmrGate?.verdict).toBe('admit');
    expect(pack.tvGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });
});

/**
 * The host-closure adapter: the same deterministic `temporalValidity` function the Python reader
 * binds is called over the survivors, and its three verdicts map onto the gate (admit/reweight keep,
 * reject withholds flaggedIds = rejectedIds, reweightedIds passed through for the host to down-weight).
 * Real function, real pack, no mocks.
 */
describe('R280 host closure maps the pure function faithfully onto the runtime', () => {
  function hostGate(memories: readonly TrackedMemory[]): TvGate {
    return () => {
      const reading = temporalValidity({
        id: 'tv-host',
        memories: [...memories],
        repairSucceeded: false,
      });
      return {
        verdict: reading.verdict,
        reason: reading.reason,
        flaggedIds: reading.rejectedIds,
        reweightedIds: reading.reweightedIds,
      };
    };
  }

  it('an adopted expired instruction is rejected end-to-end', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const memories: TrackedMemory[] = [
      { id: 'k_1', intent: 'temporary', hasExpiry: true, expired: true, adopted: true },
    ];
    const tv = hostGate(memories);
    const pack = await buildPack(QUERY, { memory: store, tvGate: tv });
    expect(pack.tvGate?.verdict).toBe('reject');
    expect(pack.tvGate?.withheld).toBe(1);
    expect(pack.ids).toHaveLength(0);
  });

  it('a standing clean memory maps to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const memories: TrackedMemory[] = [
      { id: 'k_1', intent: 'standing', hasExpiry: false, expired: false, adopted: true },
    ];
    const tv = hostGate(memories);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, tvGate: tv });
    expect(pack.tvGate?.verdict).toBe('admit');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });

  it('an expired-but-recalled instruction maps to reweight and is kept', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const memories: TrackedMemory[] = [
      { id: 'k_1', intent: 'temporary', hasExpiry: true, expired: true, adopted: false },
    ];
    const tv = hostGate(memories);
    const pack = await buildPack(QUERY, { memory: store, tvGate: tv });
    expect(pack.tvGate?.verdict).toBe('reweight');
    expect(pack.tvGate?.withheld).toBe(0);
    expect(pack.ids).toContain('k_1');
  });
});

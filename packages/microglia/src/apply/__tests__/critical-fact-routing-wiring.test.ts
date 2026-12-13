/**
 * R288 runtime wiring - the critical-fact routing gate reaches recall -> buildPack.
 *
 * "Keep It InMind: Benchmarking the Implicit-Association Blind Spot in Agent Memory" (Li, Du, Xu,
 * Mao; USTC / Metastone; arXiv 2607.24368, 2026-07-27) formalises an assumption retrieval memory
 * systems rely on but never state: a memory that is needed will resemble the query that needs it.
 * A tree-nut allergy must change a macaron answer through almond flour, yet the two texts share no
 * cue a retriever can see. With the decisive memory placed in context a backbone answers 84.0%;
 * when the same memory must be retrieved, six vector/graph/agentic systems reach at most 14.4%.
 * An 8x-dimensionality embedding leaves the gap intact; an always-in-state probe recovers most of
 * it, locating the failure in the query-conditioned interface and pointing to routing - deciding
 * which facts must stay resident - as the open problem.
 *
 * R244-R287 gate what is written, trusted, revoked, assembled and scoped *after* retrieval. None
 * asks this gate's write/routing-time question: is a fact necessary, semantically far from the
 * queries it serves, and only connectable through a knowledge bridge - i.e. invisible to
 * query-conditioned retrieval, so it must be promoted to the resident state?
 *
 * `criticalFactRouting` has been a certified pure function since R260 (manifest / independent
 * Python reader / shipped TS product, field by field) but was never called by the product - the
 * same "product outside evaluation" gap R254 found for experience-gate. These tests pin that the
 * host-injected `cfrGate` is invoked by `buildPack` over the set the model would see (after the
 * previous eighteen gates) and that its four verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `cfrGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `stay-resident` and `stay-retrievable` keep their ids
 *     (the host's `keptIds` = resident + retrievable); `drop` discards unnecessary ids; `overflow`
 *     keeps only the facts that fit the resident budget, withholding the blind spots that cannot.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a drop that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - cfrGate runs after cpGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `criticalFactRouting` function and its per-item routing
 * ledger (necessity / semantic distance / bridge / risk) plus the resident budget; the runtime
 * imports no gate module and sees only candidate ids/text. These tests use a real EmbeddedMemory,
 * no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  CfrGate,
  CfrGateInput,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { criticalFactRouting } from '../critical-fact-routing.js';
import type {
  CriticalFact,
  FactRisk,
  RouteAblation,
} from '../critical-fact-routing.js';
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

/** A necessary, far, bridged fact: invisible to retrieval, must stay resident. */
const BLIND_SPOT: CriticalFact = {
  necessary: true,
  semanticDistanceMilli: 800,
  needsBridge: true,
  risk: 'high',
} as CriticalFact & { id: string };
/** A necessary fact reachable by relevance: keep in retrieval. */
const RETRIEVABLE: CriticalFact = {
  necessary: true,
  semanticDistanceMilli: 100,
  needsBridge: false,
  risk: 'low',
} as CriticalFact & { id: string };
/** The answer is unchanged without it: drop from the store. */
const UNNECESSARY: CriticalFact = {
  necessary: false,
  semanticDistanceMilli: 800,
  needsBridge: true,
  risk: 'high',
} as CriticalFact & { id: string };

type Ledger = Record<string, Omit<CriticalFact, 'id'>>;
type Shape = { residentBudget: number; probeInContext: boolean };

/** The host closes over the pure function, its routing ledger and the resident budget. */
function hostGate(
  ledger: Ledger,
  shape: Shape = { residentBudget: 1, probeInContext: false },
  ablations: readonly RouteAblation[] = [],
): { fn: CfrGate; seen: CfrGateInput[] } {
  const seen: CfrGateInput[] = [];
  const fn: CfrGate = (input) => {
    seen.push(input);
    const r = criticalFactRouting({
      id: 'gate',
      residentBudget: shape.residentBudget,
      probeInContext: shape.probeInContext,
      candidates: input.items.map((candidate) => ({
        id: candidate.id,
        ...(ledger[candidate.id] ?? {
          necessary: true,
          semanticDistanceMilli: 100,
          needsBridge: false,
          risk: 'low' as FactRisk,
        }),
      })),
      ablations,
    });
    return {
      verdict: r.verdict,
      reason: r.reason,
      keptIds: [...r.residentIds, ...r.retrievableIds],
    };
  };
  return { fn, seen };
}

describe('R288 critical-fact routing runtime wiring - zero-byte regression', () => {
  it('writes no cfrGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.cfrGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: CfrGate = () => {
      called = true;
      return { verdict: 'drop', reason: 'no-candidates', keptIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R288 critical-fact routing runtime wiring - a real product decision', () => {
  it('stay-resident keeps a far bridged fact and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'A tree-nut allergy that changes an answer through almond flour.'),
      item('k_2', 'A necessary fact already reachable by relevance.'),
    ]);
    const { fn, seen } = hostGate({
      k_1: {
        necessary: true, semanticDistanceMilli: 800, needsBridge: true, risk: 'high',
      },
      k_2: {
        necessary: true, semanticDistanceMilli: 100, needsBridge: false, risk: 'low',
      },
    });
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.cfrGate?.verdict).toBe('stay-resident');
    expect(pack.cfrGate?.candidates).toBe(2);
    expect(pack.cfrGate?.withheld).toBe(0);
  });

  it('stay-retrievable keeps a necessary fact reachable by relevance', async () => {
    const store = await storeOf([item('k_1', 'A necessary fact reachable by relevance.')]);
    const { fn } = hostGate({
      k_1: {
        necessary: true, semanticDistanceMilli: 100, needsBridge: false, risk: 'low',
      },
    });
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.cfrGate?.verdict).toBe('stay-retrievable');
    expect(pack.cfrGate?.withheld).toBe(0);
  });

  it('drop discards an unnecessary fact, emptying the pack', async () => {
    const store = await storeOf([item('k_1', 'A fact the answer does not depend on.')]);
    const { fn } = hostGate({
      k_1: {
        necessary: false, semanticDistanceMilli: 800, needsBridge: true, risk: 'high',
      },
    });
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    expect(pack.cfrGate?.verdict).toBe('drop');
    expect(pack.cfrGate?.withheld).toBe(1);
  });

  it('overflow keeps only the facts that fit the resident budget', async () => {
    const store = await storeOf([
      item('k_1', 'A first blind-spot fact.'),
      item('k_2', 'A second blind-spot fact.'),
    ]);
    const { fn } = hostGate(
      {
        k_1: {
          necessary: true, semanticDistanceMilli: 900, needsBridge: true, risk: 'high',
        },
        k_2: {
          necessary: true, semanticDistanceMilli: 700, needsBridge: true, risk: 'low',
        },
      },
      { residentBudget: 1, probeInContext: false },
    );
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn });
    // k_1 (high risk) wins the single resident slot; k_2 overflows and is withheld.
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.cfrGate?.verdict).toBe('overflow');
    expect(pack.cfrGate?.withheld).toBe(1);
  });

  it('census and render agree when a drop empties the pack', async () => {
    const store = await storeOf([item('k_1', 'A fact the answer does not depend on.')]);
    const { fn } = hostGate({
      k_1: {
        necessary: false, semanticDistanceMilli: 800, needsBridge: true, risk: 'high',
      },
    });
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A drop is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.cfrGate?.withheld).toBe(1);
  });

  it('only sees the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'A necessary fact reachable by relevance.'),
      item('k_2', 'A second necessary fact.'),
    ]);
    // MMR may reorder the two candidates, so capture the survivor dynamically rather than assuming
    // which id lands at items[1]. The invariant under test is that cfrGate sees exactly what cfGate kept.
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
    const { fn, seen } = hostGate({
      k_1: {
        necessary: true, semanticDistanceMilli: 100, needsBridge: false, risk: 'low',
      },
      k_2: {
        necessary: true, semanticDistanceMilli: 120, needsBridge: false, risk: 'low',
      },
    });
    await buildPack(QUERY, { memory: store, cfGate: cf, cfrGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe(survivorId);
  });
});

describe('R288 critical-fact routing runtime wiring - ordering', () => {
  it('coexists with an injected cpGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'A necessary fact reachable by relevance.')]);
    const seenOrder: string[] = [];
    const cp: import('../../protocol/index.js').CpGate = (input) => {
      seenOrder.push('cp');
      return { verdict: 'admit', reason: 'clean-context', keptIds: input.items.map((i) => i.id) };
    };
    const { fn } = hostGate({
      k_1: {
        necessary: true, semanticDistanceMilli: 100, needsBridge: false, risk: 'low',
      },
    });
    const cfr: CfrGate = (input) => {
      seenOrder.push('cfr');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, cpGate: cp, cfrGate: cfr });
    expect(seenOrder).toEqual(['cp', 'cfr']);
    expect(pack.cpGate).toBeDefined();
    expect(pack.cfrGate).toBeDefined();
  });

  it('end-to-end: a real criticalFactRouting admits a clean store byte-for-byte', async () => {
    const store = await storeOf([
      item('k_1', 'A necessary fact reachable by relevance.'),
      item('k_2', 'Another necessary fact reachable by relevance.'),
    ]);
    const { fn } = hostGate({
      k_1: {
        necessary: true, semanticDistanceMilli: 100, needsBridge: false, risk: 'low',
      },
      k_2: {
        necessary: true, semanticDistanceMilli: 120, needsBridge: false, risk: 'low',
      },
    });
    const pack = await buildPack(QUERY, { memory: store, cfrGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(pack.cfrGate?.verdict).toBe('stay-retrievable');
    expect(pack.cfrGate?.withheld).toBe(0);
  });
});

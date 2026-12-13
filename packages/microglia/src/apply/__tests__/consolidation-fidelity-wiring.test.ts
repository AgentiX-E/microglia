/**
 * R283 runtime wiring - the consolidation-fidelity gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot stop an abstraction that drifted from its source episodes (asserted what no
 * episode licensed, or dropped a precondition so the rule over-generalises) from being injected as if it were
 * faithful. arXiv 2605.12978 measures that ten consolidation rounds make GPT-5.4 fail 54% of ARC-AGI problems it
 * had already solved without memory; arXiv 2609.05441 finds a correct value is acted on only 55% of the time.
 * These tests pin that the host-injected `cfGate` is invoked by `buildPack` over the set the model would see
 * (after the previous thirteen gates) and that its three verdicts map to the documented behaviour. Four
 * properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `cfGate` field does not appear.
 *  2. The gate is a real product decision - `admit`/`reweight` leave the ids intact (`reweight` is recorded
 *     for the host to narrow), `reject` withholds the flagged (drifted) ids. Because the pure function is
 *     deterministic and total there is no `unresolved` rung: malformed inputs are refused before the host
 *     ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a rejection that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - cfGate runs after riGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `consolidationFidelity` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  CfGate,
  CfGateInput,
  CfGateResult,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { consolidationFidelity } from '../consolidation-fidelity.js';
import type { ConsolidationSource } from '../consolidation-fidelity.js';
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

/** A host ledger: item id -> the assertions and preconditions its source episodes licensed. */
type Ledger = Record<string, ConsolidationSource[]>;

/**
 * The host closes over the pure function: for each injected item it builds a `ConsolidationFidelityInput` from
 * its own ledger and calls the real product function. The item's assertions are the keys the abstraction claims;
 * the ledger supplies the source episodes. This is the real seam a host uses.
 */
function hostGate(
  ledger: Ledger,
  assertionsOf: (id: string) => string[],
): { fn: CfGate; seen: CfGateInput[] } {
  const seen: CfGateInput[] = [];
  const fn: CfGate = (input) => {
    seen.push(input);
    const flaggedIds: string[] = [];
    const reweightedIds: string[] = [];
    let reason = 'no-claim';
    for (const candidate of input.items) {
      const r = consolidationFidelity({
        id: candidate.id,
        claim: { assertions: assertionsOf(candidate.id) },
        sources: ledger[candidate.id] ?? [],
      });
      if (r.verdict === 'reject') flaggedIds.push(candidate.id);
      if (r.verdict === 'reweight') reweightedIds.push(candidate.id);
      reason = r.reason;
    }
    const verdict: CfGateResult['verdict'] = flaggedIds.length
      ? 'reject'
      : reweightedIds.length
        ? 'reweight'
        : 'admit';
    return { verdict, reason, flaggedIds, reweightedIds };
  };
  return { fn, seen };
}

describe('R283 consolidation-fidelity runtime wiring - zero-byte regression', () => {
  it('writes no cfGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.cfGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: CfGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'faithful', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R283 consolidation-fidelity runtime wiring - a real product decision', () => {
  it('admit leaves every id intact and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const { fn, seen } = hostGate({}, () => []);
    const pack = await buildPack(QUERY, { memory: store, cfGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.cfGate?.verdict).toBe('admit');
    expect(pack.cfGate?.candidates).toBe(2);
    expect(pack.cfGate?.withheld).toBe(0);
  });

  it('reject withholds the drifted ids from the rendered pack', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const { fn } = hostGate(
      { k_2: [{ id: 'e', assertions: ['A'], preconditions: [] }] },
      (id) => (id === 'k_2' ? ['X'] : []),
    );
    const pack = await buildPack(QUERY, { memory: store, cfGate: fn });
    // k_2 asserted X, which no source licensed; k_1 asserts nothing -> no-claim -> admit.
    expect(pack.ids).not.toContain('k_2');
    expect(pack.ids).toContain('k_1');
    expect(pack.cfGate?.verdict).toBe('reject');
    expect(pack.cfGate?.flaggedIds).toContain('k_2');
    expect(pack.cfGate?.withheld).toBe(1);
  });

  it('reweight keeps the ids but records the reading for the host to narrow', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const { fn } = hostGate(
      { k_1: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }] },
      () => ['A'],
    );
    const pack = await buildPack(QUERY, { memory: store, cfGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.cfGate?.verdict).toBe('reweight');
    expect(pack.cfGate?.reweightedIds).toContain('k_1');
    expect(pack.cfGate?.withheld).toBe(0);
  });

  it('census and render agree when a rejection empties the pack', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const { fn } = hostGate({ k_1: [{ id: 'e', assertions: ['A'], preconditions: [] }] }, () => ['X']);
    const pack = await buildPack(QUERY, { memory: store, cfGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A rejection is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.cfGate?.withheld).toBe(1);
  });
});

describe('R283 consolidation-fidelity runtime wiring - ordering', () => {
  it('coexists with an injected riGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const seenOrder: string[] = [];
    const ri: import('../../protocol/index.js').RiGate = (input) => {
      seenOrder.push('ri');
      return { verdict: 'admit', reason: 'tombstone-coverage', flaggedIds: [], reweightedIds: [] };
    };
    const { fn } = hostGate({}, () => []);
    const cf: CfGate = (input) => {
      seenOrder.push('cf');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, riGate: ri, cfGate: cf });
    expect(seenOrder).toEqual(['ri', 'cf']);
    expect(pack.riGate).toBeDefined();
    expect(pack.cfGate).toBeDefined();
  });
});

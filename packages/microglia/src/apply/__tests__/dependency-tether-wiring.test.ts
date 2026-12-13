/**
 * R284 runtime wiring - the dependency-tether gate reaches recall -> buildPack.
 *
 * A cached verdict can outlive every reason that licensed it. arXiv 2610.25123 (Tether) measures that an
 * agent reading a fact memory publishes 62% of objects whose failure lies upstream (Mem0 42%, A-Mem 8.9%,
 * Graphiti 8.7%); recording the exact object versions a verdict derives from and withdrawing it when any of
 * them is, transitively, failed or superseded anywhere in the store cuts that to 0.3% with 37% fewer checks.
 * The invalidation is non-local: the revocation and the cached verdict never share a retrieval window. This
 * is orthogonal to evGate, which only checks the version pairs the caller hands it for items already in the
 * window; dtGate walks derivation edges across the whole store.
 *
 * These tests pin that the host-injected `dtGate` is invoked by `buildPack` over the set the model would see
 * (after the previous fourteen gates) and that its three verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `dtGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `trust`/`recheck` leave the ids intact (`recheck` is recorded
 *     for the host to narrow), `withdraw` withholds the flagged (stale) ids. The pure function is total, so
 *     there is no `unresolved` rung: malformed inputs are refused before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a withdrawal that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - dtGate runs after cfGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `dependencyTether` function: the runtime imports no gate module,
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  DtGate,
  DtGateInput,
  DtGateResult,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { dependencyTether } from '../dependency-tether.js';
import type {
  DependencyDerivation,
  TetherVersionKey,
} from '../dependency-tether.js';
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

/** A host ledger: item id -> the derivation closure, failures and latest versions it recorded at write time. */
type LedgerEntry = {
  derivedFrom: readonly TetherVersionKey[];
  derivations?: readonly DependencyDerivation[];
  failures?: readonly TetherVersionKey[];
  latest?: readonly TetherVersionKey[];
};
type Ledger = Record<string, LedgerEntry>;

/** The host closes over the pure function and its own per-item dependency ledger. */
function hostGate(ledger: Ledger): { fn: DtGate; seen: DtGateInput[] } {
  const seen: DtGateInput[] = [];
  const fn: DtGate = (input) => {
    seen.push(input);
    const flaggedIds: string[] = [];
    const reweightedIds: string[] = [];
    let reason = 'no-candidates';
    for (const candidate of input.items) {
      const entry = ledger[candidate.id] ?? { derivedFrom: [] };
      const r = dependencyTether({
        id: candidate.id,
        candidates: [{ id: candidate.id, derivedFrom: entry.derivedFrom }],
        derivations: entry.derivations ?? [],
        failures: entry.failures ?? [],
        latest: entry.latest ?? [],
        retrievalWindow: input.context ? [input.context] : [],
      });
      if (r.verdict === 'withdraw') flaggedIds.push(candidate.id);
      if (r.verdict === 'recheck') reweightedIds.push(candidate.id);
      reason = r.reason;
    }
    const verdict: DtGateResult['verdict'] = flaggedIds.length
      ? 'withdraw'
      : reweightedIds.length
        ? 'recheck'
        : 'trust';
    return { verdict, reason, flaggedIds, reweightedIds };
  };
  return { fn, seen };
}

describe('R284 dependency-tether runtime wiring - zero-byte regression', () => {
  it('writes no dtGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.dtGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: DtGate = () => {
      called = true;
      return { verdict: 'trust', reason: 'no-candidates', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R284 dependency-tether runtime wiring - a real product decision', () => {
  it('trust leaves every id intact and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const current = [{ object: 'lib', version: 1 }];
    const { fn, seen } = hostGate({
      k_1: { derivedFrom: current, latest: current },
      k_2: { derivedFrom: current, latest: current },
    });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.dtGate?.verdict).toBe('trust');
    expect(pack.dtGate?.candidates).toBe(2);
    expect(pack.dtGate?.withheld).toBe(0);
  });

  it('withdraw withholds a stale verdict whose upstream dependency failed', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The signing key is valid.'),
    ]);
    const { fn } = hostGate({
      k_2: {
        derivedFrom: [{ object: 'signing-key', version: 1 }],
        failures: [{ object: 'signing-key', version: 1 }],
      },
    });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn });
    expect(pack.ids).not.toContain('k_2');
    expect(pack.ids).toContain('k_1');
    expect(pack.dtGate?.verdict).toBe('withdraw');
    expect(pack.dtGate?.flaggedIds).toContain('k_2');
    expect(pack.dtGate?.withheld).toBe(1);
  });

  it('withdraw reaches a failure two hops away through a derivation edge (non-local)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is published.')]);
    const { fn } = hostGate({
      k_1: {
        derivedFrom: [{ object: 'library', version: 1 }],
        derivations: [
          {
            id: 'd1',
            produces: { object: 'library', version: 1 },
            derivedFrom: [{ object: 'signing-key', version: 1 }],
          },
        ],
        failures: [{ object: 'signing-key', version: 1 }],
      },
    });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.dtGate?.verdict).toBe('withdraw');
    expect(pack.dtGate?.withheld).toBe(1);
  });

  it('recheck keeps the ids but records the reading for the host to narrow', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const { fn } = hostGate({ k_1: { derivedFrom: [] } });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.dtGate?.verdict).toBe('recheck');
    expect(pack.dtGate?.reweightedIds).toContain('k_1');
    expect(pack.dtGate?.withheld).toBe(0);
  });

  it('census and render agree when a withdrawal empties the pack', async () => {
    const store = await storeOf([item('k_1', 'The signing key is valid.')]);
    const { fn } = hostGate({
      k_1: {
        derivedFrom: [{ object: 'signing-key', version: 1 }],
        failures: [{ object: 'signing-key', version: 1 }],
      },
    });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withdrawal is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.dtGate?.withheld).toBe(1);
  });

  it('only sees the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const cf: import('../../protocol/index.js').CfGate = (input) => ({
      verdict: 'reject',
      reason: 'claim-drift',
      flaggedIds: [input.items[1]!.id],
      reweightedIds: [],
    });
    const { fn, seen } = hostGate({});
    await buildPack(QUERY, { memory: store, cfGate: cf, dtGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe('k_1');
  });
});

describe('R284 dependency-tether runtime wiring - ordering', () => {
  it('coexists with an injected cfGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const seenOrder: string[] = [];
    const cf: import('../../protocol/index.js').CfGate = (input) => {
      seenOrder.push('cf');
      return { verdict: 'admit', reason: 'faithful', flaggedIds: [], reweightedIds: [] };
    };
    const { fn } = hostGate({});
    const dt: DtGate = (input) => {
      seenOrder.push('dt');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, cfGate: cf, dtGate: dt });
    expect(seenOrder).toEqual(['cf', 'dt']);
    expect(pack.cfGate).toBeDefined();
    expect(pack.dtGate).toBeDefined();
  });

  it('end-to-end: a real dependencyTether through the host closure into a real pack', async () => {
    const store = await storeOf([
      item('k_1', 'A clean rule.'),
      item('k_2', 'A rule resting on a revoked key.'),
    ]);
    const { fn } = hostGate({
      k_2: {
        derivedFrom: [{ object: 'signing-key', version: 2 }],
        latest: [{ object: 'signing-key', version: 2 }],
        failures: [{ object: 'signing-key', version: 2 }],
      },
    });
    const pack = await buildPack(QUERY, { memory: store, dtGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.dtGate?.reason).toBe('dependency-failed');
  });
});

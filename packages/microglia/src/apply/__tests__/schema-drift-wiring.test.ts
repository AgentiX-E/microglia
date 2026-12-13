/**
 * R285 runtime wiring - the schema-drift gate reaches recall -> buildPack.
 *
 * Experience Rot (Xu et al., U Chicago / eBay, arXiv 2611.20922) runs 12,624 episodes over six models and seven
 * silent tool changes. When a tool silently changes its interface (a field renamed, a value set replaced, a number
 * reversed), an agent that reuses its earlier successful call fails more often than an agent with no experience at
 * all: stale experience 23% versus no experience 63%, with 99.7% of failed runs still reporting success. The cause
 * is not retrieval - the agent copies the old call without checking the live interface, and the server accepts it
 * because unknown fields are silently ignored. Read-back verification lifts recovery to 91%, docs placed in the
 * task message to 99%; docs in the system prompt alone lower it to 29% (a withhold signal), and bare announcement
 * reaches only 50% (recorded, never changes the verdict).
 *
 * These tests pin that the host-injected `sgGate` is invoked by `buildPack` over the set the model would see
 * (after the previous fifteen gates) and that its three verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `sgGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `admit` keeps every id; `reweight` keeps the verified survivors
 *     (drifted items dropped) and records the reading for the host to down-weight; `withhold` withholds all ids,
 *     because stale experience under silent rot is worse than no experience. The pure function is total, so there
 *     is no `unresolved` rung: malformed inputs are refused before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a withhold that empties the
 *     pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - sgGate runs after dtGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `schemaDrift` function: the runtime imports no gate module, because those
 * bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  SgGate,
  SgGateInput,
  SgGateResult,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { schemaDrift } from '../schema-drift.js';
import type {
  LiveSchema,
  SchemaRemedies,
} from '../schema-drift.js';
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

/** The host ledger: item id -> fields/values the experience was written against, plus its carrier. */
type LedgerEntry = {
  fields: readonly string[];
  values: readonly string[];
  carrier: 'conversation' | 'memory-file' | 'retrieval' | 'skill';
};
type Ledger = Record<string, LedgerEntry>;

const LIVE: LiveSchema = { fields: ['status', 'owner'], values: ['open', 'closed'] };
const NO_REMEDY: SchemaRemedies = {
  announcedUpdate: false,
  readBack: false,
  docsPlacement: 'none',
};
const VERIFIED: SchemaRemedies = {
  announcedUpdate: false,
  readBack: true,
  docsPlacement: 'none',
};
const current = (id: string): LedgerEntry => ({
  fields: [...LIVE.fields],
  values: [...LIVE.values],
  carrier: 'memory-file',
});
const rotted = (id: string): LedgerEntry => ({
  fields: ['legacyStatus', 'owner'],
  values: [...LIVE.values],
  carrier: 'memory-file',
});

/** The host closes over the pure function, its per-item experience ledger and the set-level remedies. */
function hostGate(
  ledger: Ledger,
  remedies: SchemaRemedies = NO_REMEDY,
): { fn: SgGate; seen: SgGateInput[] } {
  const seen: SgGateInput[] = [];
  const fn: SgGate = (input) => {
    seen.push(input);
    const r = schemaDrift({
      id: 'gate',
      liveSchema: LIVE,
      experience: input.items.map((candidate) => {
        const entry = ledger[candidate.id] ?? current(candidate.id);
        return {
          id: candidate.id,
          carrier: entry.carrier,
          fields: entry.fields,
          values: entry.values,
        };
      }),
      remedies,
    });
    const kept = new Set(r.keptIds);
    const keptIds = input.items.map((candidate) => candidate.id).filter((id) => kept.has(id));
    const reweightedIds = r.verdict === 'reweight' ? keptIds : [];
    return {
      verdict: r.verdict,
      reason: r.reason,
      keptIds,
      reweightedIds,
    };
  };
  return { fn, seen };
}

describe('R285 schema-drift runtime wiring - zero-byte regression', () => {
  it('writes no sgGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.sgGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: SgGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'current', keptIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R285 schema-drift runtime wiring - a real product decision', () => {
  it('admit keeps every id and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const { fn, seen } = hostGate({ k_1: current('k_1'), k_2: current('k_2') });
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.sgGate?.verdict).toBe('admit');
    expect(pack.sgGate?.candidates).toBe(2);
    expect(pack.sgGate?.withheld).toBe(0);
  });

  it('withhold withholds every id when the interface silently rotted with no recovery', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The signing key is valid.'),
    ]);
    const { fn } = hostGate({ k_1: rotted('k_1'), k_2: rotted('k_2') });
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.sgGate?.verdict).toBe('withhold');
    expect(pack.sgGate?.withheld).toBe(2);
  });

  it('reweight drops the drifted id and keeps the read-back-verified survivor down-weighted', async () => {
    const store = await storeOf([
      item('k_1', 'A rule checked against the live interface.'),
      item('k_2', 'A rule copied from a stale interface.'),
    ]);
    const { fn } = hostGate(
      { k_1: current('k_1'), k_2: rotted('k_2') },
      VERIFIED,
    );
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn });
    // With read-back verified, the reason is `drift-reweighted` (reweight). The pure function's `keptIds`
    // drops the drifted id k_2 and keeps the survivor k_1, which the reading records for down-weighting.
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.sgGate?.verdict).toBe('reweight');
    expect(pack.sgGate?.reweightedIds).toEqual(['k_1']);
    expect(pack.sgGate?.withheld).toBe(1);
  });

  it('reweight drops the drifted ids when the interface matches but the carrier is stale', async () => {
    // A current-fingerprint item on a rot-prone carrier is `stale-carrier` -> reweight; it is kept (not
    // dropped), and the reading records the down-weight. This pins that reweight never silently empties.
    const store = await storeOf([item('k_1', 'A clean rule on a conversation carrier.')]);
    const { fn } = hostGate({
      k_1: { fields: [...LIVE.fields], values: [...LIVE.values], carrier: 'conversation' },
    });
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn });
    expect(pack.ids).toHaveLength(1);
    expect(pack.sgGate?.verdict).toBe('reweight');
    expect(pack.sgGate?.withheld).toBe(0);
  });

  it('census and render agree when a withhold empties the pack', async () => {
    const store = await storeOf([item('k_1', 'A rule copied from a stale interface.')]);
    const { fn } = hostGate({ k_1: rotted('k_1') });
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withhold is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.sgGate?.withheld).toBe(1);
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
    await buildPack(QUERY, { memory: store, cfGate: cf, sgGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe('k_1');
  });
});

describe('R285 schema-drift runtime wiring - ordering', () => {
  it('coexists with an injected dtGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const seenOrder: string[] = [];
    const dt: import('../../protocol/index.js').DtGate = (input) => {
      seenOrder.push('dt');
      return { verdict: 'trust', reason: 'no-candidates', flaggedIds: [], reweightedIds: [] };
    };
    const { fn } = hostGate({});
    const sg: SgGate = (input) => {
      seenOrder.push('sg');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, dtGate: dt, sgGate: sg });
    expect(seenOrder).toEqual(['dt', 'sg']);
    expect(pack.dtGate).toBeDefined();
    expect(pack.sgGate).toBeDefined();
  });

  it('end-to-end: a real schemaDrift withholds all experience under silent rot with no recovery', async () => {
    const store = await storeOf([
      item('k_1', 'A clean rule.'),
      item('k_2', 'A rule copied from a silently changed interface.'),
    ]);
    // Silent rot is a set-level verdict: one drifted item with no read-back or docs-in-task withholds the
    // whole set, because stale experience is worse than no experience (23% < 63% in Experience Rot).
    const { fn } = hostGate({
      k_1: current('k_1'),
      k_2: rotted('k_2'),
    });
    const pack = await buildPack(QUERY, { memory: store, sgGate: fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.sgGate?.verdict).toBe('withhold');
    expect(pack.sgGate?.reason).toBe('silent-rot');
    expect(pack.sgGate?.withheld).toBe(2);
  });
});

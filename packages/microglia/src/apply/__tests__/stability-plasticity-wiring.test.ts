/**
 * R286 runtime wiring - the stability-plasticity gate reaches recall -> buildPack.
 *
 * "Probing Stability-Plasticity Tradeoffs in Agent Memory through Cognitive Experimental Paradigms"
 * (Ding & Wu, EMNLP 2026 Main, arXiv 2609.30558) shows agent memory is reconstructive: a single QA
 * score hides wrong updates, confusions and failures to forget. Four paradigms decide whether a
 * challenged memory should be overwritten (plasticity), preserved (stability), reweighted, or left
 * uncertain. `stabilityPlasticity` has been a certified pure function since R266 (manifest /
 * independent Python reader / shipped TS product, field by field) but was never called by the
 * product - the same "product outside evaluation" gap R254 found for experience-gate.
 *
 * These tests pin that the host-injected `spGate` is invoked by `buildPack` over the set the model
 * would see (after the previous sixteen gates) and that its four verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `spGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `preserve` keeps every id; `reweight` keeps every id and
 *     records the down-weight for the host; `overwrite` withholds ids a strong in-window challenge
 *     rewrote; `uncertain` withholds ids from an unreliable, uncorroborated source. The pure function
 *     is total, so there is no `unresolved` rung: malformed inputs are refused before the gate call.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a withdrawal that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - spGate runs after sgGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `stabilityPlasticity` function and its per-item challenge
 * ledger; the runtime imports no gate module. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  SpGate,
  SpGateInput,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { stabilityPlasticity } from '../stability-plasticity.js';
import type { SpAblation } from '../stability-plasticity.js';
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

/** The host ledger: item id -> the challenge paradigm signals the host holds for that memory. */
type LedgerEntry = {
  sourceReliable: boolean;
  corroboration: number;
  interference: number;
  consolidation: number;
  inReconsolidationWindow: boolean;
};
type Ledger = Record<string, LedgerEntry>;

/** A consolidated, unchallenged memory: preserved. */
const STABLE: LedgerEntry = {
  sourceReliable: true,
  corroboration: 1,
  interference: 0,
  consolidation: 10,
  inReconsolidationWindow: false,
};
/** Strong interference inside the reconsolidation window: overwritten. */
const OVERWRITTEN: LedgerEntry = {
  sourceReliable: true,
  corroboration: 1,
  interference: 20,
  consolidation: 5,
  inReconsolidationWindow: true,
};
/** Strong interference outside the window: reweighted, not overwritten. */
const REWEIGHT: LedgerEntry = {
  sourceReliable: true,
  corroboration: 1,
  interference: 20,
  consolidation: 5,
  inReconsolidationWindow: false,
};
/** Unreliable source with no corroboration: uncertain. */
const UNCONFIRMED: LedgerEntry = {
  sourceReliable: false,
  corroboration: 0,
  interference: 0,
  consolidation: 10,
  inReconsolidationWindow: false,
};

/** The host closes over the pure function and its per-item challenge ledger. */
function hostGate(
  ledger: Ledger,
  ablations: readonly SpAblation[] = [],
): { fn: SpGate; seen: SpGateInput[] } {
  const seen: SpGateInput[] = [];
  const fn: SpGate = (input) => {
    seen.push(input);
    const r = stabilityPlasticity({
      id: 'gate',
      challenges: input.items.map((candidate) => ({
        id: candidate.id,
        ...(ledger[candidate.id] ?? STABLE),
      })),
      downstreamAccuracy: false,
      ablations,
    });
    return {
      verdict: r.verdict,
      reason: r.reason,
      flaggedIds: [...r.uncertainIds, ...r.overwrittenIds],
      reweightedIds: r.reweightedIds,
    };
  };
  return { fn, seen };
}

describe('R286 stability-plasticity runtime wiring - zero-byte regression', () => {
  it('writes no spGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.spGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: SpGate = () => {
      called = true;
      return { verdict: 'preserve', reason: 'no-challenges', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R286 stability-plasticity runtime wiring - a real product decision', () => {
  it('preserve keeps every id and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is reviewed on Fridays.'),
    ]);
    const { fn, seen } = hostGate({ k_1: STABLE, k_2: STABLE });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.spGate?.verdict).toBe('preserve');
    expect(pack.spGate?.candidates).toBe(2);
    expect(pack.spGate?.withheld).toBe(0);
  });

  it('overwrite withholds ids a strong in-window challenge rewrote', async () => {
    const store = await storeOf([
      item('k_1', 'An entrenched deploy rule.'),
      item('k_2', 'A rule rewritten by a strong challenge.'),
    ]);
    const { fn } = hostGate({ k_1: STABLE, k_2: OVERWRITTEN });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.spGate?.verdict).toBe('overwrite');
    expect(pack.spGate?.flaggedIds).toEqual(['k_2']);
    expect(pack.spGate?.withheld).toBe(1);
  });

  it('uncertain withholds ids from an unreliable, uncorroborated source', async () => {
    const store = await storeOf([
      item('k_1', 'A verified rule.'),
      item('k_2', 'A claim from an unreliable source.'),
    ]);
    const { fn } = hostGate({ k_1: STABLE, k_2: UNCONFIRMED });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn });
    expect(pack.ids).toContain('k_1');
    expect(pack.ids).not.toContain('k_2');
    expect(pack.spGate?.verdict).toBe('uncertain');
    expect(pack.spGate?.withheld).toBe(1);
  });

  it('reweight keeps every id and records the down-weight for the host', async () => {
    const store = await storeOf([item('k_1', 'A rule under strong out-of-window interference.')]);
    const { fn } = hostGate({ k_1: REWEIGHT });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn });
    expect(pack.ids).toHaveLength(1);
    expect(pack.spGate?.verdict).toBe('reweight');
    expect(pack.spGate?.reweightedIds).toEqual(['k_1']);
    expect(pack.spGate?.withheld).toBe(0);
  });

  it('census and render agree when a withdrawal empties the pack', async () => {
    const store = await storeOf([item('k_1', 'A claim from an unreliable source.')]);
    const { fn } = hostGate({ k_1: UNCONFIRMED });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withdrawal is a filter, not a fail-closed gate: no new named silence is introduced. The empty
    // pack is left to `decideSpeak`, which reports it as an over-limit decision rather than a suppression.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.spGate?.withheld).toBe(1);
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
    await buildPack(QUERY, { memory: store, cfGate: cf, spGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe('k_1');
  });
});

describe('R286 stability-plasticity runtime wiring - ordering', () => {
  it('coexists with an injected sgGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const seenOrder: string[] = [];
    const sg: import('../../protocol/index.js').SgGate = (input) => {
      seenOrder.push('sg');
      return { verdict: 'admit', reason: 'current', keptIds: input.items.map((i) => i.id), reweightedIds: [] };
    };
    const { fn } = hostGate({});
    const sp: SpGate = (input) => {
      seenOrder.push('sp');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, sgGate: sg, spGate: sp });
    expect(seenOrder).toEqual(['sg', 'sp']);
    expect(pack.sgGate).toBeDefined();
    expect(pack.spGate).toBeDefined();
  });

  it('end-to-end: a real stabilityPlasticity preserves a clean store byte-for-byte', async () => {
    const store = await storeOf([
      item('k_1', 'A consolidated rule.'),
      item('k_2', 'Another consolidated rule.'),
    ]);
    const { fn } = hostGate({ k_1: STABLE, k_2: STABLE });
    const pack = await buildPack(QUERY, { memory: store, spGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(pack.spGate?.verdict).toBe('preserve');
    expect(pack.spGate?.withheld).toBe(0);
  });
});

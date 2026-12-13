/**
 * R301 runtime wiring — the proposer gate reaches recall → buildPack.
 *
 * `proposerValue` (R256) is the last certified criterion with no product call site. It answers a
 * question no gate above asks: not "should this claim be served" but "is this set worth proposing at
 * all" — the price of the paid arm against the fragmentation the deterministic fold left, the witness
 * share, and whether the defect is a chain a cheaper arm should take first. Three of those four
 * signals live in the host's evaluation ledger and none of them is visible from `buildPack`, so the
 * seam is a callback like every gate before it: the host closes over the ladder, the runtime records
 * what it decided and withholds on `abstain`/`reject`.
 *
 * These tests pin the four properties that make the wiring a product decision rather than a field:
 *
 *  1. Zero-byte regression — with no gate injected the pack is exactly what it was and the field does
 *     not appear; an absent gate is never called.
 *  2. The verdicts decide — `admit`/`reweight` keep every id, `abstain`/`reject` empty the set, and a
 *     set emptied this way is decided by `decideSpeak` rather than by a sixth silence name.
 *  3. Position — the gate is asked once, after the experience gate, over the survivors of every earlier
 *     refusal, and it can never resurrect a set an earlier gate withheld.
 *  4. Census agreement — the recorded `candidates`/`withheld` describe the same set the renderer and the
 *     decision read (the R277 last-centimetre bug, one gate later).
 *
 * No mocks: a real `EmbeddedMemory` holds the claims and the gate is a plain function.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  EgGate,
  KnowledgeItem,
  ProposerGate,
  ProposerGateInput,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { buildPack } from '../pack.js';
import { proposerGateReadingOf } from '../proposer-value.js';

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

const TWO: readonly KnowledgeItem[] = [
  item('k_1', 'The deploy report is written in markdown.'),
  item('k_2', 'The deploy report is stored in the archive.'),
];

type Verdict = 'admit' | 'reweight' | 'abstain' | 'reject';

function gate(verdict: Verdict): { fn: ProposerGate; seen: ProposerGateInput[] } {
  const seen: ProposerGateInput[] = [];
  const fn: ProposerGate = (input) => {
    seen.push(input);
    return {
      verdict,
      reason: 'worth-proposing',
      decidingSignal: 'fragmentation',
      estimatedCostMicros: 10_000,
    };
  };
  return { fn, seen };
}

describe('R301 proposer gate runtime wiring — zero-byte regression', () => {
  it('writes no proposerGate field when the host injected none', async () => {
    const store = await storeOf(TWO);
    const pack = await buildPack(QUERY, { memory: store, limit: 2 });
    expect(pack.proposerGate).toBeUndefined();
    expect(pack.ids).toHaveLength(2);
  });

  it('does not call a gate the host never passed', async () => {
    const store = await storeOf(TWO);
    const g = gate('reject');
    const pack = await buildPack(QUERY, { memory: store, limit: 2 });
    expect(g.seen).toHaveLength(0);
    expect(pack.ids).toHaveLength(2);
    expect(pack.proposerGate).toBeUndefined();
  });
});

describe('R301 proposer gate is a real product decision', () => {
  it('admit keeps every id and records the set it priced', async () => {
    const store = await storeOf(TWO);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const g = gate('admit');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn });
    expect(pack.ids).toEqual(all.ids);
    expect(pack.text).toBe(all.text);
    expect(pack.proposerGate).toMatchObject({ verdict: 'admit', candidates: 2, withheld: 0 });
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.candidates).toBe(2);
    expect(g.seen[0]?.context).toBe(QUERY.text);
  });

  it('reweight is a soft signal and keeps every id', async () => {
    const store = await storeOf(TWO);
    const g = gate('reweight');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn });
    expect(pack.ids).toHaveLength(2);
    expect(pack.proposerGate?.withheld).toBe(0);
  });

  it('abstain empties the set without inventing a sixth silence', async () => {
    const store = await storeOf(TWO);
    const g = gate('abstain');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn });
    expect(pack.ids).toEqual([]);
    expect(pack.proposerGate).toMatchObject({ verdict: 'abstain', candidates: 2, withheld: 2 });
    // A withdrawal is not a silence: the five names describe why retrieval could not speak, and none of
    // them is true here. The reading is what says a gate emptied this set.
    expect(pack.suppressed).toBeUndefined();
  });

  it('reject empties the set and the decision to speak follows it', async () => {
    const store = await storeOf(TWO);
    const g = gate('reject');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn, decision: true });
    expect(pack.ids).toEqual([]);
    expect(pack.proposerGate?.withheld).toBe(2);
    expect(pack.decision?.spoke).toBe(false);
  });
});

describe('R301 the gate is asked in the right place', () => {
  it('prices the survivors of the experience gate, not the retrieval', async () => {
    const store = await storeOf(TWO);
    const egSeen: number[] = [];
    const eg: EgGate = () => {
      egSeen.push(1);
      return { verdict: 'abstain', reason: 'no-confident-ledger' };
    };
    const g = gate('admit');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: eg, proposer: g.fn });
    // The experience gate withheld both claims, so the proposer is asked about an empty set — and its
    // `admit` cannot resurrect them.
    expect(egSeen).toHaveLength(1);
    expect(g.seen[0]?.candidates).toBe(0);
    expect(pack.ids).toEqual([]);
    expect(pack.proposerGate).toMatchObject({ candidates: 0, withheld: 0 });
    expect(pack.egGate?.withheld).toBe(2);
  });

  it('records a reading that agrees with the set the renderer serves', async () => {
    const store = await storeOf(TWO);
    const g = gate('admit');
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn, decision: true });
    // The three readers of the same set: what the gate was asked about, what survived it, and what the
    // renderer put in the pack. A gate that reported the retrieval count instead would pass 1 and fail 3.
    expect(pack.proposerGate?.candidates).toBe(2);
    expect(pack.proposerGate?.candidates).toBe(
      (pack.proposerGate?.withheld ?? 0) + pack.ids.length,
    );
    expect(pack.decision?.spoke).toBe(true);
    expect(pack.ids).toHaveLength(2);
  });
});

describe('R301b the pack publishes the certified reading, not the host object', () => {
  it('drops whatever else the host returned', async () => {
    const store = await storeOf(TWO);
    // A host is free to carry its own bookkeeping in its result. The pack owns six fields, and a spread
    // would have made the pack's shape a function of the caller: the JSON would grow a field that no
    // reader of this repository knows about, and the three-reader comparison below would be undecidable.
    const loud = ((input) => ({
      verdict: 'admit',
      reason: 'worth-proposing',
      decidingSignal: 'none',
      estimatedCostMicros: 10_000,
      overBudgetByMicros: 7,
      candidates: 99,
      withheld: 99,
      note: 'host-only',
    })) as unknown as ProposerGate;
    const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: loud });
    expect(pack.proposerGate).toEqual({
      verdict: 'admit',
      reason: 'worth-proposing',
      decidingSignal: 'none',
      estimatedCostMicros: 10_000,
      candidates: 2,
      withheld: 0,
    });
  });

  it('publishes exactly what the certified reader derives', async () => {
    const store = await storeOf(TWO);
    for (const verdict of ['admit', 'reweight', 'abstain', 'reject'] as const) {
      const g = gate(verdict);
      const pack = await buildPack(QUERY, { memory: store, limit: 2, proposer: g.fn });
      const asked = g.seen[0];
      expect(asked).toBeDefined();
      const certified = proposerGateReadingOf(asked?.candidates ?? -1, {
        verdict,
        reason: 'worth-proposing',
        decidingSignal: 'fragmentation',
        estimatedCostMicros: 10_000,
      });
      expect(pack.proposerGate).toEqual(certified);
    }
  });
});

/**
 * R290 runtime wiring - the abstraction-lifecycle gate reaches recall -> buildPack.
 *
 * Anti-Persistence (arXiv 2610.27406, IU + Tencent) names *error reproduction*: a wrong stored
 * abstraction shapes the next execution, that execution becomes the basis for a new abstraction, and
 * the error is re-derived even after the original rule is removed. Averaged over three benchmarks and
 * three backbones it reaches 59.9% held-out success vs 53.5% for trajectory memory, with the lowest
 * mean LLM-call cost; its key mechanism experiment stores vs discards the same synthesised guidance
 * and the discarding variant wins. The design rule is to accumulate trajectories but discard guidance
 * after execution, rebuilding it on demand.
 *
 * `abstractionLifecycle` has been a field-by-field certified pure function since R247 (manifest /
 * independent Python reader / shipped TS product) but was never called by the product - the same
 * "product outside evaluation" gap R254 found for experience-gate. R290 wires it as `alGate`, injected
 * after `srGate`. These tests pin that the host-injected `alGate` is invoked by `buildPack` over the
 * set the model would see (after the previous twenty gates) and that its three dispositions map to
 * documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `alGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `retain` keeps its ids, `ephemeral` withholds the ids the
 *     reader flags as unearned guidance, and `discard` withholds the ids the reader flags as harmful.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug).
 *  4. Ordering - alGate runs after srGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `abstractionLifecycle` function and its per-item ledger
 * (kind / utility), so the runtime imports no gate module and sees only candidate ids/text. These
 * tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  AlGate,
  AlGateInput,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { abstractionLifecycle } from '../abstraction-lifecycle.js';
import type { LifecycleAblation } from '../abstraction-lifecycle.js';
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

type LedgerItem = {
  kind: string;
  utility?: { injected: number; flippedUp: number; flippedDown: number };
};
type Ledger = Record<string, LedgerItem>;
type Shape = { ledger: Ledger; flaggedIds: readonly string[] };

/**
 * The host closes over the pure function and its per-item kind/utility ledger. Each candidate is
 * re-derived through `abstractionLifecycle`; the episode disposition is the strictest of its item
 * decisions (discard > ephemeral > retain). keptIds are every survivor minus the flagged ids, and the
 * reader flags exactly the items whose own disposition is ephemeral or discard.
 */
function hostGate(
  shape: Shape,
  ablations: readonly LifecycleAblation[] = [],
): { fn: AlGate; seen: AlGateInput[] } {
  const seen: AlGateInput[] = [];
  const flagged = new Set(shape.flaggedIds);
  const fn: AlGate = (input) => {
    seen.push(input);
    const readings = input.items.map((candidate) => {
      const entry = shape.ledger[candidate.id] ?? { kind: 'constraint' };
      return abstractionLifecycle(
        { id: candidate.id, kind: entry.kind, utility: entry.utility },
        { ablations },
      );
    });
    const disposition = readings.some((r) => r.disposition === 'discard')
      ? 'discard'
      : readings.some((r) => r.disposition === 'ephemeral')
        ? 'ephemeral'
        : 'retain';
    const reason = readings.find((r) => r.disposition === disposition)?.reason ?? 'no-signal';
    const keptIds = input.items
      .filter((candidate) => !flagged.has(candidate.id))
      .map((candidate) => candidate.id);
    return { disposition, reason, keptIds };
  };
  return { fn, seen };
}

describe('R290 abstraction-lifecycle runtime wiring - zero-byte regression', () => {
  it('writes no alGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.alGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const never: AlGate = () => {
      called = true;
      return { disposition: 'retain', reason: 'event-record', keptIds: [] };
    };
    const store = await storeOf([item('k_1', 'The report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    void never;
  });
});

describe('R290 abstraction-lifecycle runtime wiring - a real product decision', () => {
  it('retain keeps every id and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'A stable rule earned by outcomes.'),
      item('k_2', 'A retained event record.'),
    ]);
    const { fn, seen } = hostGate({
      ledger: {
        k_1: {
          kind: 'constraint',
          utility: { injected: 5, flippedUp: 5, flippedDown: 0 },
        },
        k_2: { kind: 'exemplar' },
      },
      flaggedIds: [],
    });
    const pack = await buildPack(QUERY, { memory: store, alGate: fn });
    expect(pack.ids).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(2);
    expect(seen[0]!.context).toBe(QUERY.text);
    expect(pack.alGate?.disposition).toBe('retain');
    expect(pack.alGate?.candidates).toBe(2);
    expect(pack.alGate?.withheld).toBe(0);
  });

  it('ephemeral withholds the unearned guidance ids', async () => {
    const store = await storeOf([
      item('k_1', 'A positive hint below the injection floor.'),
      item('k_2', 'A no-signal abstraction.'),
    ]);
    const { fn, seen } = hostGate({
      ledger: {
        k_1: {
          kind: 'procedure',
          utility: { injected: 2, flippedUp: 2, flippedDown: 0 },
        },
        k_2: { kind: 'lexicon' },
      },
      flaggedIds: ['k_1', 'k_2'],
    });
    const pack = await buildPack(QUERY, { memory: store, alGate: fn, decision: true });
    expect(pack.alGate?.disposition).toBe('ephemeral');
    expect(seen[0]!.items).toHaveLength(2);
    expect(pack.ids).toHaveLength(0);
    expect(pack.alGate?.withheld).toBe(2);
  });

  it('discard withholds the harmful abstraction ids', async () => {
    const store = await storeOf([
      item('k_1', 'A rule that hurt its outcomes.'),
      item('k_2', 'A stable rule.'),
    ]);
    const { fn } = hostGate({
      ledger: {
        k_1: {
          kind: 'constraint',
          utility: { injected: 10, flippedUp: 2, flippedDown: 7 },
        },
        k_2: {
          kind: 'constraint',
          utility: { injected: 4, flippedUp: 4, flippedDown: 0 },
        },
      },
      flaggedIds: ['k_1'],
    });
    const pack = await buildPack(QUERY, { memory: store, alGate: fn, decision: true });
    expect(pack.alGate?.disposition).toBe('discard');
    expect(pack.alGate?.reason).toBe('harmful-abstraction');
    expect(pack.ids).not.toContain('k_1');
    expect(pack.ids).toContain('k_2');
    expect(pack.alGate?.withheld).toBe(1);
  });

  it('census and render agree when a discard withdrawal empties the pack', async () => {
    const store = await storeOf([item('k_1', 'A lone harmful abstraction.')]);
    const { fn } = hostGate({
      ledger: {
        k_1: {
          kind: 'negative',
          utility: { injected: 3, flippedUp: 0, flippedDown: 3 },
        },
      },
      flaggedIds: ['k_1'],
    });
    const pack = await buildPack(QUERY, { memory: store, alGate: fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // A withdrawal is a filter, not a fail-closed gate: no new named silence is introduced.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.alGate?.withheld).toBe(1);
  });

  it('only sees the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'A retained rule.'),
      item('k_2', 'A harmful rule.'),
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
    const { fn, seen } = hostGate({
      ledger: {
        k_1: {
          kind: 'constraint',
          utility: { injected: 3, flippedUp: 3, flippedDown: 0 },
        },
        k_2: {
          kind: 'constraint',
          utility: { injected: 10, flippedUp: 1, flippedDown: 8 },
        },
      },
      flaggedIds: [],
    });
    await buildPack(QUERY, { memory: store, cfGate: cf, alGate: fn });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.items).toHaveLength(1);
    expect(seen[0]!.items[0]!.id).toBe(survivorId);
  });
});

describe('R290 abstraction-lifecycle runtime wiring - ordering', () => {
  it('coexists with an injected srGate reading and runs after it', async () => {
    const store = await storeOf([item('k_1', 'A retained rule.')]);
    const seenOrder: string[] = [];
    const sr: import('../../protocol/index.js').SrGate = (input) => {
      seenOrder.push('sr');
      return {
        verdict: 'clean',
        reason: 'co-reference-resolved',
        keptIds: input.items.map((i) => i.id),
      };
    };
    const { fn } = hostGate({
      ledger: {
        k_1: {
          kind: 'constraint',
          utility: { injected: 3, flippedUp: 3, flippedDown: 0 },
        },
      },
      flaggedIds: [],
    });
    const al: AlGate = (input) => {
      seenOrder.push('al');
      return fn(input);
    };
    const pack = await buildPack(QUERY, { memory: store, srGate: sr, alGate: al });
    expect(seenOrder).toEqual(['sr', 'al']);
    expect(pack.srGate).toBeDefined();
    expect(pack.alGate).toBeDefined();
  });

  it('an ablation is measured as a flip without changing the shipped decision', async () => {
    const store = await storeOf([item('k_1', 'A rule that hurt its outcomes.')]);
    // harm-detection ablated: the negative net flip is invisible, so the reader would reclassify the
    // rule as ephemeral/no-signal -- the error-reproduction entry point. The ablation is a diagnostic
    // reading, not a product switch: the shipped decision still discards the harmful rule.
    const ablations: LifecycleAblation[] = [
      { id: 'a-harm', removedSignal: 'harm-detection' },
    ];
    let measured: ReturnType<typeof abstractionLifecycle> | undefined;
    const ledger: Shape['ledger'] = {
      k_1: {
        kind: 'constraint',
        utility: { injected: 10, flippedUp: 2, flippedDown: 7 },
      },
    };
    const fn: AlGate = (input) => {
      measured = abstractionLifecycle(
        {
          id: input.items[0]!.id,
          kind: ledger[input.items[0]!.id]!.kind,
          utility: ledger[input.items[0]!.id]!.utility,
        },
        { ablations },
      );
      return {
        disposition: measured.disposition,
        reason: measured.reason,
        keptIds: measured.disposition === 'discard' ? [] : input.items.map((i) => i.id),
      };
    };
    const pack = await buildPack(QUERY, { memory: store, alGate: fn, decision: true });
    expect(measured?.disposition).toBe('discard');
    expect(measured?.ablations[0]).toMatchObject({
      beforeDisposition: 'discard',
      afterDisposition: 'ephemeral',
      changed: true,
    });
    // The shipped gate discards regardless of the ablation; measurement never mutates the decision.
    expect(pack.alGate?.disposition).toBe('discard');
    expect(pack.ids).toHaveLength(0);
  });
});

/**
 * R301 — the proposer gate is reachable through `Microglia.recall`, not only through `buildPack`.
 *
 * The wiring tests in `apply/` prove the decision. This one proves the *plumbing*: the option a host
 * puts on `openMicroglia` reaches the pack on the request path, and an absent option reaches nothing.
 * The distinction is not academic — `egGate` (R292) was wired at `buildPack` and asserted only there,
 * so the field the class stores and the spread that forwards it had no test at all, which is exactly
 * the shape of the gap R254 found ("product outside evaluation") one layer down.
 *
 * Real `EmbeddedMemory`, real clock, no mocks.
 */
import { describe, expect, it } from 'vitest';
import {
  createKnowledgeItem,
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type KnowledgeItem,
  type ProposerGate,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { openMicroglia } from '../index.js';

const AT = 1_700_000_000_000;

function knowledge(id: string): KnowledgeItem {
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
    statement: 'For a trend question over revenue. Use a line chart rather than a bar chart.',
    evidence: { feedbackId: `fb_${id}`, runId: 'run_0', at: AT, weight: 0.9 },
    trust: 0.9,
    dedupeKey: id,
  };
  return createKnowledgeItem(candidate, defaultPolicy, AT, id);
}

async function create(
  proposer?: ProposerGate,
): Promise<{ recall: () => Promise<{ ids: readonly string[]; proposerGate?: unknown }>; close: () => Promise<void> }> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  await store.putKnowledge(knowledge('k_1'));
  const mg = await openMicroglia({
    app: 'nl2charts',
    namespace: 'acme',
    store,
    clock: fixedClock(AT),
    random: mulberry32(7),
    ...(proposer === undefined ? {} : { proposer }),
  });
  return {
    recall: () => mg.recall({ task: 'chart.recommend', text: 'monthly revenue trend in sales' }),
    close: () => mg.close(),
  };
}

const gate: ProposerGate = () => ({
  verdict: 'reject',
  reason: 'over-budget',
  decidingSignal: 'cost',
  estimatedCostMicros: 90_000,
});

describe('R301 proposer gate on the recall path', () => {
  it('forwards the host option to the pack', async () => {
    const { recall, close } = await create(gate);
    const pack = await recall();
    expect(pack.proposerGate).toMatchObject({ verdict: 'reject', candidates: 1, withheld: 1 });
    expect(pack.ids).toEqual([]);
    await close();
  });

  it('leaves the pack alone when the host declared nothing', async () => {
    const { recall, close } = await create();
    const pack = await recall();
    expect(pack.proposerGate).toBeUndefined();
    expect(pack.ids).toEqual(['k_1']);
    await close();
  });
});

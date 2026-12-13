/**
 * R291 runtime wiring - the consistency-admission gate reaches recall -> buildPack.
 *
 * ConsistencyGate (arXiv 2607.22962) shows that novelty/recency/utility admission policies are blind
 * to contamination by construction: a hallucinated detail is as novel, recent and seemingly useful as
 * a correct one, so the only missing criterion is whether the candidate fact is actually supported by
 * the source context it was extracted from. Consistency-admission has been a field-by-field certified
 * pure function since R255 (manifest / independent Python reader / shipped TS product) but was never
 * called by the product - the same "product outside evaluation" gap R254 found for experience-gate,
 * and the last of the four question-8 properties (accuracy, hallucination, temporal validity,
 * evidence chain) left unwired: temporal validity is tvGate, evidence chain is evGate, applicability
 * is apGate, and this gate closes factual support. R291 wires it as `caGate`, injected after `alGate`.
 *
 * These tests pin that the host-injected `caGate` is invoked by `buildPack` over the set the model
 * would see (after the previous twenty-one gates) and that its two verdicts map to documented behaviour:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `caGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `admit` leaves every id alone, `reject` withholds the ids
 *     the reader flags as unsupported (a contradicted or insufficiently supported fact is not injected).
 *     Because the pure function is deterministic and binary, there is no `unresolved` rung: a malformed
 *     support score is refused by the pure function before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug).
 *  4. Ordering - caGate runs after alGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `consistencyAdmission` function and its per-item support
 * evidence, so the runtime imports no gate module and sees only candidate ids/text. These tests use
 * a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  CaGate,
  CaGateInput,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { consistencyAdmission } from '../consistency-admission.js';
import type { ConsistencyEvidence } from '../consistency-admission.js';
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

function gate(result: { verdict: 'admit' | 'reject'; reason: string; keptIds?: readonly string[] }): {
  fn: CaGate;
  seen: CaGateInput[];
} {
  const seen: CaGateInput[] = [];
  const fn: CaGate = (input) => {
    seen.push(input);
    return { verdict: result.verdict, reason: result.reason, keptIds: result.keptIds ?? [] };
  };
  return { fn, seen };
}

describe('R291 consistency-admission runtime wiring - zero-byte regression', () => {
  it('writes no caGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.caGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: CaGate = (input) => {
      called = true;
      return { verdict: 'admit', reason: 'supported', keptIds: input.items.map((c) => c.id) };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, caGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R291 consistency-admission gate is a real product decision', () => {
  it('admit keeps its ids and records the observer, byte-identical to no gate', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const g = gate({ verdict: 'admit', reason: 'supported', keptIds: all.ids });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, caGate: g.fn });
    expect(pack.ids).toEqual(all.ids);
    expect(pack.text).toBe(all.text);
    expect(pack.caGate?.verdict).toBe('admit');
    expect(pack.caGate?.candidates).toBe(2);
    expect(pack.caGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('reject withholds the flagged unsupported ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const kept = [all.ids[0] as string];
    const g = gate({ verdict: 'reject', reason: 'contradicted', keptIds: kept });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, caGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.ids).toEqual(kept);
    expect(pack.caGate?.verdict).toBe('reject');
    expect(pack.caGate?.reason).toBe('contradicted');
    expect(pack.caGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('reject that withholds everything is a pure withdrawal, never a named silence', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'reject', reason: 'contradicted', keptIds: [] });
    const pack = await buildPack(QUERY, { memory: store, caGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    // No new suppression label: an emptied pack is decided by decideSpeak, not by this gate.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.caGate?.verdict).toBe('reject');
  });

  it('caGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'supported', keptIds: all.ids });
    await buildPack(QUERY, { memory: store, caGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('caGate runs after alGate and sees the abstraction-lifecycle survivors', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store });
    const al: import('../../protocol/index.js').AlGate = () => ({
      disposition: 'discard', reason: 'harmful-abstraction', keptIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'supported', keptIds: [] });
    await buildPack(QUERY, { memory: store, alGate: al, caGate: g.fn });
    // alGate discard with held ids removed the survivors; caGate still runs on the post-al set.
    expect(g.seen[0]?.items).toHaveLength(0);
  });

  it('caGate and alGate readings coexist on the same pack', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const al: import('../../protocol/index.js').AlGate = () => ({
      disposition: 'retain', reason: 'stable-help', keptIds: ['k_1'],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'supported', keptIds: all.ids });
    const pack = await buildPack(QUERY, { memory: store, alGate: al, caGate: g.fn });
    expect(pack.alGate?.disposition).toBe('retain');
    expect(pack.caGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });
});

/**
 * The host-closure adapter is where "product uses the measured configuration" is made true: the same
 * deterministic `consistencyAdmission` function the Python reader binds is called over the survivors,
 * and its binary verdict maps to the gate. The host builds one candidate per survivor from its support
 * evidence; a verdict of reject withholds the ids the reader marks unsupported. These tests run the
 * real function through the real pack, no mocks.
 */
describe('R291 host closure maps the pure function faithfully onto the runtime', () => {
  const supported: ConsistencyEvidence = {
    kind: 'samples',
    supportsMilli: [1000, 1000, 1000, 1000, 1000],
  };
  const contradicted: ConsistencyEvidence = {
    kind: 'samples',
    supportsMilli: [0, 0, 0, 0, 0],
  };

  function hostGate(
    evidenceById: Readonly<Record<string, ConsistencyEvidence>>,
  ): CaGate {
    return (input) => {
      const candidates = input.items.map((candidate) => ({
        id: candidate.id,
        evidence: evidenceById[candidate.id] ?? contradicted,
      }));
      const reading = consistencyAdmission({
        id: 'ca-host',
        threshold: { mode: 'fixed', tauMilli: 700 },
        candidates,
      });
      // Set-level verdict: a rejected write means no candidate is trustworthy enough to inject.
      const keptIds = reading.verdict === 'admit' ? input.items.map((candidate) => candidate.id) : [];
      return {
        verdict: reading.verdict,
        reason: reading.reason,
        keptIds,
      };
    };
  }

  it('a contradicted candidate in the set is rejected end-to-end', async () => {
    const store = await storeOf([
      item('good', 'The deploy target is production.'),
      item('bad', 'The deploy target was staging.'),
    ]);
    const ca = hostGate({ good: supported, bad: contradicted });
    const without = await buildPack(QUERY, { memory: store, limit: 2 });
    expect(without.ids).toHaveLength(2);
    const pack = await buildPack(QUERY, { memory: store, limit: 2, caGate: ca });
    expect(pack.caGate?.verdict).toBe('reject');
    expect(pack.caGate?.reason).toBe('contradicted');
    expect(pack.ids).toHaveLength(0);
  });

  it('a fully supported set maps to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('only', 'The deploy report is written in markdown.')]);
    const ca = hostGate({ only: supported });
    const without = await buildPack(QUERY, { memory: store, limit: 2 });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, caGate: ca });
    expect(pack.caGate?.verdict).toBe('admit');
    expect(pack.caGate?.reason).toBe('supported');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });
});

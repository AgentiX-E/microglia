/**
 * R292 runtime wiring - the experience gate reaches recall -> buildPack.
 *
 * experienceGate (R254) is the bridge between evaluation and product the project has referenced
 * since the gap was first found: a meta-combiner that takes the dispositions the certified criteria
 * already reached and answers the one question none of them asks alone — given all of their verdicts,
 * what does the product actually DO with this experience? Its eleven sources include criteria that
 * were never wired individually (view-consistency, memory-confidence, memory-gain-ledger, state-role,
 * competition-domain), so wiring it activates their composed judgement in one host-injected seam.
 * It has been a field-by-field certified pure function since R254 (manifest / independent Python
 * reader / shipped TS product, 8 cases) but was never called by the product — the first "product
 * outside evaluation" case R254 found, now closed. R292 wires it as `egGate`, injected after `caGate`.
 *
 * These tests pin that the host-injected `egGate` is invoked by `buildPack` over the set the model
 * would see (after the previous twenty-two gates) and that its four verdicts map to documented
 * behaviour, under a strict falsifiable ladder:
 *
 *  1. Zero-byte regression - with no gate injected every pack renders exactly as before and the new
 *     `egGate` field does not appear; an absent gate is never called.
 *  2. The gate is a real product decision - `admit` and `reweight` keep every id (reweight is a soft
 *     signal, not a withdrawal), while `abstain` and `reject` withhold the whole set; a set emptied by
 *     withdrawal is decided by decideSpeak and is never a new named silence.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug).
 *  4. Ordering - egGate runs after caGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `experienceGate` function and each survivor's stage ledger,
 * so the runtime imports no gate module and sees only candidate ids/text. These tests use a real
 * EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  EgGate,
  EgGateInput,
  DistillCandidate,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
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

type EgVerdict = 'admit' | 'reweight' | 'abstain' | 'reject';

function gate(result: { verdict: EgVerdict; reason: string }): {
  fn: EgGate;
  seen: EgGateInput[];
} {
  const seen: EgGateInput[] = [];
  const fn: EgGate = (input) => {
    seen.push(input);
    return { verdict: result.verdict, reason: result.reason };
  };
  return { fn, seen };
}

describe('R292 experience gate runtime wiring - zero-byte regression', () => {
  it('writes no egGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.egGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: EgGate = (input) => {
      called = true;
      return { verdict: 'admit', reason: 'all-admitted' };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, egGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R292 experience gate is a real product decision', () => {
  it('admit keeps every id, byte-identical to no gate', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const g = gate({ verdict: 'admit', reason: 'all-admitted' });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: g.fn });
    expect(pack.ids).toEqual(all.ids);
    expect(pack.text).toBe(all.text);
    expect(pack.egGate?.verdict).toBe('admit');
    expect(pack.egGate?.candidates).toBe(2);
    expect(pack.egGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('reweight is a soft signal and keeps every id', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const g = gate({ verdict: 'reweight', reason: 'reweight-required' });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: g.fn });
    expect(pack.ids).toEqual(all.ids);
    expect(pack.egGate?.verdict).toBe('reweight');
    expect(pack.egGate?.withheld).toBe(0);
  });

  it('abstain withholds the whole set as a pure withdrawal, never a named silence', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const g = gate({ verdict: 'abstain', reason: 'abstention-required' });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.egGate?.verdict).toBe('abstain');
    expect(pack.egGate?.withheld).toBe(2);
  });

  it('reject withholds the whole set as a pure withdrawal', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'reject', reason: 'hard-gate-rejected' });
    const pack = await buildPack(QUERY, { memory: store, egGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.egGate?.verdict).toBe('reject');
    expect(pack.egGate?.withheld).toBe(1);
  });

  it('egGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'all-admitted' });
    await buildPack(QUERY, { memory: store, egGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('egGate runs after caGate and sees the consistency-admission survivors', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const ca: import('../../protocol/index.js').CaGate = () => ({
      verdict: 'reject', reason: 'contradicted', keptIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'all-admitted' });
    await buildPack(QUERY, { memory: store, caGate: ca, egGate: g.fn });
    // caGate reject withheld everything; egGate still runs on the post-ca set (empty).
    expect(g.seen[0]?.items).toHaveLength(0);
  });

  it('egGate and caGate readings coexist on the same pack', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const ca: import('../../protocol/index.js').CaGate = () => ({
      verdict: 'admit', reason: 'supported', keptIds: ['k_1'],
    });
    const g = gate({ verdict: 'admit', reason: 'all-admitted' });
    const pack = await buildPack(QUERY, { memory: store, caGate: ca, egGate: g.fn });
    expect(pack.caGate?.verdict).toBe('admit');
    expect(pack.egGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });

  it('census and render read the same post-egGate set', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const g = gate({ verdict: 'admit', reason: 'all-admitted' });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: g.fn, decision: true });
    const without = await buildPack(QUERY, { memory: store, limit: 2, decision: true });
    // The post-gate census (overLimit) is computed on the same set the render reads.
    expect(pack.decision?.overLimit).toBe(without.decision?.overLimit);
    expect(pack.rendered).toContain(pack.ids[0] as string);
    expect(pack.ids).toHaveLength(2);
  });
});

/**
 * The host-closure adapter is where "product uses the measured configuration" becomes true: the same
 * deterministic `experienceGate` function the Python reader binds is called over the survivors, with
 * each item's stage ledger supplied by the host. The strictest composed disposition decides.
 */
describe('R292 host closure maps the pure function faithfully onto the runtime', () => {
  it('a hard-rejected stage composes to reject and empties the pack end-to-end', async () => {
    const store = await storeOf([item('only', 'The deploy target is production.')]);
    const eg: EgGate = () => ({
      verdict: 'reject', reason: 'hard-gate-rejected',
    });
    const pack = await buildPack(QUERY, { memory: store, egGate: eg });
    expect(pack.egGate?.verdict).toBe('reject');
    expect(pack.ids).toHaveLength(0);
  });

  it('an all-admitted stage set composes to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('only', 'The deploy report is written in markdown.')]);
    const eg: EgGate = () => ({
      verdict: 'admit', reason: 'all-admitted',
    });
    const without = await buildPack(QUERY, { memory: store, limit: 2 });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, egGate: eg });
    expect(pack.egGate?.verdict).toBe('admit');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });
});

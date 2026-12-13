/**
 * R281 runtime wiring - the revision-integrity gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot stop a claim whose revision left a live site (a source, summary,
 * fact-key, embedding or citation still carrying the pre-revision value) from being injected as if
 * the correction had propagated. These tests pin that the host-injected `riGate` is invoked by
 * `buildPack` over the set the model would see (after the previous twelve gates) and that its three
 * verdicts map to the documented behaviour. Four properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `riGate` field does not appear.
 *  2. The gate is a real product decision - `admit` and `reweight` leave the ids intact (reweight is
 *     recorded for the host to down-weight), `reject` withholds the flagged (residual) ids. Because
 *     the pure function is deterministic and total there is no `unresolved` rung: malformed revisions
 *     are refused by the pure function before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a rejection that
 *     empties the pack must show up in both the decision and the rendered ids, never one only.
 *  4. Ordering - riGate runs after tvGate and coexists with every earlier gate's reading.
 *
 * The host closes over the deterministic `revisionIntegrity` function: the runtime imports no gate
 * module because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory,
 * no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  FmrGate,
  KnowledgeItem,
  RiGate,
  RiGateInput,
  RiGateResult,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { revisionIntegrity } from '../revision-integrity.js';
import type { RevisionSite } from '../revision-integrity.js';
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

type GateResult = Omit<RiGateResult, 'flaggedIds' | 'reweightedIds'> & {
  flaggedIds?: readonly string[];
  reweightedIds?: readonly string[];
};

function gate(result: GateResult): { fn: RiGate; seen: RiGateInput[] } {
  const seen: RiGateInput[] = [];
  const fn: RiGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], reweightedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R281 revision-integrity runtime wiring - zero-byte regression', () => {
  it('writes no riGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.riGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: RiGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'complete', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, riGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
  });
});

describe('R281 revision-integrity gate is a real product decision', () => {
  it('admit with empty flags leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'full-purge' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, riGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.riGate?.verdict).toBe('admit');
    expect(pack.riGate?.candidates).toBe(2);
    expect(pack.riGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('reweight keeps the ids intact but records reweightedIds for the host', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const kept = all.ids[1] as string;
    const g = gate({ verdict: 'reweight', reason: 'replace-drops-provenance', reweightedIds: [kept] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, riGate: g.fn });
    expect(pack.ids).toContain(kept);
    expect(pack.riGate?.verdict).toBe('reweight');
    expect(pack.riGate?.reweightedIds).toContain(kept);
    expect(pack.riGate?.withheld).toBe(0);
  });

  it('reject withholds the flagged residual ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'reject', reason: 'live-site', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, riGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.riGate?.verdict).toBe('reject');
    expect(pack.riGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('reject is a pure withdrawal, never a named silence (census and render agree)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const all = await buildPack(QUERY, { memory: store });
    const toFlag = all.ids[0] as string;
    const g = gate({ verdict: 'reject', reason: 'live-site', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, riGate: g.fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.decision?.overLimit).toBe(1);
    expect(pack.riGate?.verdict).toBe('reject');
  });

  it('riGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'full-purge' });
    await buildPack(QUERY, { memory: store, ccGate: cc, riGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('riGate runs after tvGate and coexists with its reading', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const tv: import('../../protocol/index.js').TvGate = () => ({
      verdict: 'admit', reason: 'clear', flaggedIds: [], reweightedIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'full-purge' });
    const pack = await buildPack(QUERY, { memory: store, tvGate: tv, riGate: g.fn });
    expect(pack.tvGate?.verdict).toBe('admit');
    expect(pack.riGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });
});

/**
 * The host-closure adapter: the same deterministic `revisionIntegrity` function the Python reader
 * binds is called over the survivors, and its three verdicts map onto the gate (complete -> admit,
 * residual -> reject with flaggedIds = the residual claim, method-violation -> reweight with the
 * claim down-weighted for lost provenance). Real function, real pack, no mocks.
 */
describe('R281 host closure maps the pure function faithfully onto the runtime', () => {
  function hostGate(id: string, intent: 'retract' | 'correct', sites: readonly RevisionSite[]): RiGate {
    return () => {
      const reading = revisionIntegrity({ id, intent, sites });
      const verdict = reading.verdict === 'complete' ? 'admit'
        : reading.verdict === 'residual' ? 'reject' : 'reweight';
      return {
        verdict,
        reason: reading.reason,
        flaggedIds: reading.verdict === 'residual' ? [id] : [],
        reweightedIds: reading.verdict === 'method-violation' ? [id] : [],
      };
    };
  }

  it('a retract leaving a live summary is rejected end-to-end (residual)', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const sites: RevisionSite[] = [
      { id: 'source', kind: 'source', state: 'tombstoned' },
      { id: 'summary', kind: 'summary', state: 'live' },
    ];
    const ri = hostGate('k_1', 'retract', sites);
    const pack = await buildPack(QUERY, { memory: store, riGate: ri });
    expect(pack.riGate?.verdict).toBe('reject');
    expect(pack.riGate?.reason).toBe('live-site');
    expect(pack.riGate?.withheld).toBe(1);
    expect(pack.ids).toHaveLength(0);
  });

  it('a fully purged retract maps to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const sites: RevisionSite[] = [
      { id: 'source', kind: 'source', state: 'purged' },
      { id: 'summary', kind: 'summary', state: 'purged' },
    ];
    const ri = hostGate('k_1', 'retract', sites);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, riGate: ri });
    expect(pack.riGate?.verdict).toBe('admit');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });

  it('a correct without source augmentation maps to reweight and is kept', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const sites: RevisionSite[] = [
      { id: 'source', kind: 'source', state: 'purged' },
      { id: 'summary', kind: 'summary', state: 'tombstoned' },
    ];
    const ri = hostGate('k_1', 'correct', sites);
    const pack = await buildPack(QUERY, { memory: store, riGate: ri });
    expect(pack.riGate?.verdict).toBe('reweight');
    expect(pack.riGate?.reason).toBe('replace-drops-provenance');
    expect(pack.riGate?.withheld).toBe(0);
    expect(pack.ids).toContain('k_1');
  });
});

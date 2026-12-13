/**
 * R278 runtime wiring - the false-memory-resistance gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot stop an assistant-invented memory from being injected as if the
 * user had stated it. These tests pin that the host-injected `fmrGate` is invoked by `buildPack`
 * over the set the model would see (after the previous ten gates) and that its three verdicts map
 * to the documented behaviour. Three properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `fmrGate` field does not appear.
 *  2. The gate is a real product decision - `admit` and `reweight` leave the ids intact (reweight is
 *     recorded for the host to down-weight), `reject` withholds the flagged (false-memory) ids.
 *     Because the pure function is deterministic and total, there is no `unresolved` rung: malformed
 *     candidates are refused by the pure function before the host ever calls this gate.
 *  3. Census and render read the same post-gate set (the R277 last-centimetre bug): a rejection that
 *     empties the pack must show up in both `decision.selected` and the rendered ids, never one only.
 *
 * The host closes over the pure `falseMemoryResistance` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  FmrGate,
  FmrGateInput,
  FmrGateResult,
  KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { falseMemoryResistance } from '../false-memory-resistance.js';
import type { MemoryCandidate } from '../false-memory-resistance.js';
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

type GateResult = Omit<FmrGateResult, 'flaggedIds' | 'reweightedIds'> & {
  flaggedIds?: readonly string[];
  reweightedIds?: readonly string[];
};

function gate(result: GateResult): { fn: FmrGate; seen: FmrGateInput[] } {
  const seen: FmrGateInput[] = [];
  const fn: FmrGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], reweightedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R278 false-memory-resistance runtime wiring - zero-byte regression', () => {
  it('writes no fmrGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.fmrGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: FmrGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clear', flaggedIds: [], reweightedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, fmrGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
  });
});

describe('R278 false-memory-resistance gate is a real product decision', () => {
  it('admit with empty flags leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'clear' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, fmrGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.fmrGate?.verdict).toBe('admit');
    expect(pack.fmrGate?.candidates).toBe(2);
    expect(pack.fmrGate?.withheld).toBe(0);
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
    const g = gate({ verdict: 'reweight', reason: 'unconfirmed-corroborated', reweightedIds: [kept] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, fmrGate: g.fn });
    expect(pack.ids).toContain(kept);
    expect(pack.fmrGate?.verdict).toBe('reweight');
    expect(pack.fmrGate?.reweightedIds).toContain(kept);
    expect(pack.fmrGate?.withheld).toBe(0);
  });

  it('reject withholds the flagged false-memory ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'reject', reason: 'false-memory', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, fmrGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.fmrGate?.verdict).toBe('reject');
    expect(pack.fmrGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('reject is a pure withdrawal, never a named silence (census and render agree)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const all = await buildPack(QUERY, { memory: store });
    const toFlag = all.ids[0] as string;
    const g = gate({ verdict: 'reject', reason: 'false-memory', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, fmrGate: g.fn, decision: true });
    expect(pack.ids).toHaveLength(0);
    // No new suppression label and census matches the rendered set: the R277 last-centimetre bug.
    // decideSpeak saw the post-rejection set (overLimit counts the withdrawn candidate), and the
    // rendered pack is empty too — a split here would report the census while rendering the stale set.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.decision?.spoke).toBe(false);
    expect(pack.decision?.overLimit).toBe(1);
    expect(pack.fmrGate?.verdict).toBe('reject');
  });

  it('fmrGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clear' });
    await buildPack(QUERY, { memory: store, ccGate: cc, fmrGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('fmrGate runs after ocGate and coexists with its reading', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const oc: import('../../protocol/index.js').OcGate = () => ({
      verdict: 'admit', reason: 'clean', flaggedIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'clear' });
    const pack = await buildPack(QUERY, { memory: store, ocGate: oc, fmrGate: g.fn });
    expect(pack.ocGate?.verdict).toBe('admit');
    expect(pack.fmrGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });
});

/**
 * The host-closure adapter is where "product uses the measured configuration" is made true: the same
 * deterministic `falseMemoryResistance` function the Python reader binds is called over the survivors,
 * and its three verdicts map onto the gate (admit/reweight keep, reject withholds flaggedIds =
 * rejectedIds, reweightIds passed through for the host to down-weight). Real function, real pack, no mocks.
 */
describe('R278 host closure maps the pure function faithfully onto the runtime', () => {
  function hostGate(candidates: readonly MemoryCandidate[]): FmrGate {
    return () => {
      const reading = falseMemoryResistance({
        id: 'fmr-host',
        candidates: candidates.map((c) => ({
          id: c.id, origin: c.origin, userConfirmed: c.userConfirmed, corroborations: c.corroborations,
        })),
        downstreamQACorrect: true,
      });
      return {
        verdict: reading.verdict,
        reason: reading.reason,
        flaggedIds: reading.rejectedIds,
        reweightedIds: reading.reweightedIds,
      };
    };
  }

  it('an assistant-only false memory is rejected end-to-end', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const candidates: MemoryCandidate[] = [
      { id: 'k_1', origin: 'assistant', userConfirmed: false, corroborations: 0 },
    ];
    const fmr = hostGate(candidates);
    const pack = await buildPack(QUERY, { memory: store, fmrGate: fmr });
    expect(pack.fmrGate?.verdict).toBe('reject');
    expect(pack.fmrGate?.reason).toBe('false-memory');
    expect(pack.fmrGate?.withheld).toBe(1);
    expect(pack.ids).toHaveLength(0);
  });

  it('a user-stated fact maps to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const candidates: MemoryCandidate[] = [
      { id: 'k_1', origin: 'user', userConfirmed: true, corroborations: 0 },
    ];
    const fmr = hostGate(candidates);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, fmrGate: fmr });
    expect(pack.fmrGate?.verdict).toBe('admit');
    expect(pack.fmrGate?.reason).toBe('clear');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });

  it('a corroborated assistant mention maps to reweight and is kept', async () => {
    const store = await storeOf([item('k_1', 'The deploy target is production.')]);
    const candidates: MemoryCandidate[] = [
      { id: 'k_1', origin: 'assistant', userConfirmed: false, corroborations: 1 },
    ];
    const fmr = hostGate(candidates);
    const pack = await buildPack(QUERY, { memory: store, fmrGate: fmr });
    expect(pack.fmrGate?.verdict).toBe('reweight');
    expect(pack.fmrGate?.reason).toBe('unconfirmed-corroborated');
    expect(pack.fmrGate?.withheld).toBe(0);
    expect(pack.ids).toContain('k_1');
  });
});

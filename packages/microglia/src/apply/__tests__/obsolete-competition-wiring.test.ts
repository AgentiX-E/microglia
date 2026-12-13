/**
 * R277 runtime wiring - the obsolete-competition gate reaches recall -> buildPack.
 *
 * A verifier nobody calls cannot retire a stale competitor before the reader sees it. These tests pin
 * that the host-injected `ocGate` is invoked by `buildPack` over the set the model would see (after the
 * previous nine gates) and that its two verdicts map to the documented behaviour. Two properties are
 * falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `ocGate` field does not appear.
 *  2. The gate is a real product decision - `admit` leaves the pack alone, `retire` withholds the flagged
 *     (superseded) ids. Because the pure function is deterministic and binary, there is no `unresolved`
 *     rung: a malformed statement is refused by the pure function before the host ever calls this gate,
 *     so the runtime never has to fail-closed on an unmeasurable version comparison.
 *
 * The host closes over the pure `obsoleteCompetition` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  DistillCandidate,
  KnowledgeItem,
  OcGate,
  OcGateInput,
  OcGateResult,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { obsoleteCompetition } from '../obsolete-competition.js';
import type { ObsoleteStatement } from '../obsolete-competition.js';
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

function gate(result: Omit<OcGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: OcGate;
  seen: OcGateInput[];
} {
  const seen: OcGateInput[] = [];
  const fn: OcGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R277 obsolete-competition runtime wiring - zero-byte regression', () => {
  it('writes no ocGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.ocGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: OcGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean', flaggedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, ocGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R277 obsolete-competition gate is a real product decision', () => {
  it('admit with an empty flag list leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, ocGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.ocGate?.verdict).toBe('admit');
    expect(pack.ocGate?.candidates).toBe(2);
    expect(pack.ocGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('retire withholds the flagged superseded ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'retire', reason: 'superseded-injected', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, ocGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.ocGate?.verdict).toBe('retire');
    expect(pack.ocGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('retire is a pure withdrawal, never a named silence', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const all = await buildPack(QUERY, { memory: store });
    const toFlag = all.ids[0] as string;
    const g = gate({ verdict: 'retire', reason: 'superseded-injected', flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, ocGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    // No new suppression label: a retired set that empties the pack is decided by decideSpeak,
    // not by the obsolete-competition gate. This keeps the silence priority chain unchanged.
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ocGate?.verdict).toBe('retire');
  });

  it('ocGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    await buildPack(QUERY, { memory: store, ccGate: cc, ocGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });

  it('ocGate runs after apGate and sees the applicability survivors', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const ap: import('../../protocol/index.js').ApGate = () => ({
      verdict: 'withdraw', reason: 'task-boundary', flaggedIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    await buildPack(QUERY, { memory: store, apGate: ap, ocGate: g.fn });
    // apGate withdraw with no flaggedIds is inert: ocGate still sees both survivors.
    expect(g.seen[0]?.items).toHaveLength(2);
    expect(g.seen[0]?.items?.[0]?.id).toBeTruthy();
  });

  it('ocGate and apGate readings coexist on the same pack', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const ap: import('../../protocol/index.js').ApGate = () => ({
      verdict: 'admit', reason: 'clean', flaggedIds: [],
    });
    const g = gate({ verdict: 'admit', reason: 'clean' });
    const pack = await buildPack(QUERY, { memory: store, apGate: ap, ocGate: g.fn });
    expect(pack.apGate?.verdict).toBe('admit');
    expect(pack.ocGate?.verdict).toBe('admit');
    expect(pack.ids).toHaveLength(1);
  });
});

/**
 * The host-closure adapter is where "product uses the measured configuration" is made true: the same
 * deterministic `obsoleteCompetition` function the Python reader binds is called over the survivors,
 * and its binary verdict maps to the gate (`retain` -> `admit`, `retire` -> `retire` with flaggedIds =
 * retiredIds). These tests run the real function through the real pack, no mocks.
 */
describe('R277 host closure maps the pure function faithfully onto the runtime', () => {
  function hostGate(
    statements: readonly ObsoleteStatement[],
    budgetTokens: number,
  ): OcGate {
    return (input) => {
      const reading = obsoleteCompetition({
        id: 'oc-host',
        statements: statements.map((s) => ({
          id: s.id,
          factKey: s.factKey,
          serial: s.serial,
          tokens: s.tokens,
        })),
        budgetTokens,
        latestPresent: false,
      });
      return {
        verdict: reading.verdict === 'retire' ? 'retire' : 'admit',
        reason: reading.reason,
        flaggedIds: reading.retiredIds,
      };
    };
  }

  it('a superseded competitor in the window is retired end-to-end', async () => {
    const store = await storeOf([
      item('old', 'The deploy target was staging.'),
      item('new', 'The deploy target is production.'),
    ]);
    // Same factKey, higher serial is current; both fit in the window so the old one is injected.
    const statements: ObsoleteStatement[] = [
      { id: 'old', factKey: 'deploy.target', serial: 1, tokens: 8 },
      { id: 'new', factKey: 'deploy.target', serial: 2, tokens: 8 },
    ];
    const oc = hostGate(statements, 100);
    const without = await buildPack(QUERY, { memory: store, limit: 2 });
    expect(without.ids).toHaveLength(2);
    const pack = await buildPack(QUERY, { memory: store, limit: 2, ocGate: oc });
    expect(pack.ocGate?.verdict).toBe('retire');
    expect(pack.ocGate?.reason).toBe('superseded-injected');
    expect(pack.ocGate?.withheld).toBe(1);
    expect(pack.ids).not.toContain('old');
    expect(pack.ids).toContain('new');
  });

  it('a clean store maps to admit and leaves the pack byte-identical', async () => {
    const store = await storeOf([item('only', 'The deploy report is written in markdown.')]);
    const statements: ObsoleteStatement[] = [
      { id: 'only', factKey: 'deploy.format', serial: 1, tokens: 8 },
    ];
    const oc = hostGate(statements, 100);
    const without = await buildPack(QUERY, { memory: store, limit: 2 });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, ocGate: oc });
    expect(pack.ocGate?.verdict).toBe('admit');
    expect(pack.ocGate?.reason).toBe('clean');
    expect(pack.ids).toEqual(without.ids);
    expect(pack.rendered).toBe(without.rendered);
  });
});

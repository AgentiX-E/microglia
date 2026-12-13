/**
 * R273 runtime wiring - the budgeted selection gate reaches recall -> buildPack.
 *
 * A selector nobody calls cannot stop a low-utility memory from consuming a scarce token budget.
 * These tests pin that the host-injected `bsGate` is invoked by `buildPack` over the set the model would
 * see (after the previous six gates) and that its verdicts map to the documented behaviour. Two
 * properties are falsifiable:
 *
 *  1. Zero-byte regression - with no gate injected, every pack renders exactly as before and the new
 *     `bsGate` field does not appear.
 *  2. The gate is a real product decision - `admit` keeps only the selected whitelist (withholding the
 *     unselected), `quarantine` withholds everything not selected, and `unresolved` yields a named
 *     silence distinct from "nothing matched" (fail-closed).
 *
 * The host closes over the pure `budgetedSelection` function: the runtime imports no gate module
 * because those bytes do not fit the core bundle. These tests use a real EmbeddedMemory, no mocks.
 */
import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import type {
  BsGate,
  BsGateInput,
  BsGateResult,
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

function gate(result: Omit<BsGateResult, 'flaggedIds'> & { flaggedIds?: readonly string[] }): {
  fn: BsGate;
  seen: BsGateInput[];
} {
  const seen: BsGateInput[] = [];
  const fn: BsGate = (input) => {
    seen.push(input);
    return { flaggedIds: [], ...result };
  };
  return { fn, seen };
}

describe('R273 budgeted selection runtime wiring - zero-byte regression', () => {
  it('writes no bsGate field when the host injected none', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const pack = await buildPack(QUERY, { memory: store });
    expect(pack.bsGate).toBeUndefined();
    expect(pack.suppressed).toBeUndefined();
    expect(pack.ids).toHaveLength(1);
  });

  it('does not call an absent gate at all', async () => {
    let called = false;
    const fn: BsGate = () => {
      called = true;
      return { verdict: 'admit', reason: 'clean', selectedIds: [], flaggedIds: [] };
    };
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    await buildPack(QUERY, { memory: store });
    expect(called).toBe(false);
    const pack = await buildPack(QUERY, { memory: store, bsGate: fn });
    expect(called).toBe(true);
    expect(pack.ids).toHaveLength(1);
    expect(pack.suppressed).toBeUndefined();
  });
});

describe('R273 budgeted selection gate is a real product decision', () => {
  it('admit with an empty flag list leaves the pack byte-identical and records the observer', async () => {
    const g = gate({ verdict: 'admit', reason: 'clean', selectedIds: ['k_1', 'k_2'] });
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const without = await buildPack(QUERY, { memory: store });
    const pack = await buildPack(QUERY, { memory: store, bsGate: g.fn });
    expect(pack.ids).toEqual(without.ids);
    expect(pack.text).toBe(without.text);
    expect(pack.bsGate?.verdict).toBe('admit');
    expect(pack.bsGate?.candidates).toBe(2);
    expect(pack.bsGate?.withheld).toBe(0);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0]?.items).toHaveLength(2);
  });

  it('admit keeps only the selected whitelist and withholds the unselected', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const g = gate({ verdict: 'admit', reason: 'clean', selectedIds: ['k_1'], flaggedIds: ['k_2'] });
    const pack = await buildPack(QUERY, { memory: store, bsGate: g.fn });
    expect(pack.ids).toEqual(['k_1']);
    expect(pack.bsGate?.withheld).toBe(1);
    expect(pack.suppressed).toBeUndefined();
  });

  it('quarantine withholds the flagged ids and records the reading', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const all = await buildPack(QUERY, { memory: store, limit: 2 });
    const toFlag = all.ids[1] as string;
    const g = gate({ verdict: 'quarantine', reason: 'no-eligible', selectedIds: [], flaggedIds: [toFlag] });
    const pack = await buildPack(QUERY, { memory: store, limit: 2, bsGate: g.fn });
    expect(pack.ids).not.toContain(toFlag);
    expect(pack.bsGate?.verdict).toBe('quarantine');
    expect(pack.bsGate?.withheld).toBe(1);
  });

  it('unresolved yields the named budget-unresolved silence (fail-closed)', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved', selectedIds: [] });
    const pack = await buildPack(QUERY, { memory: store, bsGate: g.fn });
    expect(pack.ids).toHaveLength(0);
    expect(pack.suppressed).toBe('budget-unresolved');
    expect(pack.bsGate?.verdict).toBe('unresolved');
  });

  it('budget-unresolved outranks utility-unresolved when both refuse', async () => {
    const store = await storeOf([item('k_1', 'The deploy report is written in markdown.')]);
    const g = gate({ verdict: 'unresolved', reason: 'unresolved', selectedIds: [] });
    const cu: import('../../protocol/index.js').CuGate = () => ({
      verdict: 'unresolved', reason: 'unresolved', flaggedIds: [],
    });
    const pack = await buildPack(QUERY, { memory: store, cuGate: cu, bsGate: g.fn });
    expect(pack.suppressed).toBe('budget-unresolved');
  });

  it('bsGate sees only the survivors of the earlier gates', async () => {
    const store = await storeOf([
      item('k_1', 'The deploy report is written in markdown.'),
      item('k_2', 'The deploy report is stored in the archive.'),
    ]);
    const cc: import('../../protocol/index.js').CcGate = () => ({
      verdict: 'quarantine', reason: 'joint-literal', flaggedIds: [],
    });
    const all = await buildPack(QUERY, { memory: store });
    const g = gate({ verdict: 'admit', reason: 'clean', selectedIds: [] });
    await buildPack(QUERY, { memory: store, ccGate: cc, bsGate: g.fn });
    expect(g.seen[0]?.items).toHaveLength(all.ids.length);
  });
});

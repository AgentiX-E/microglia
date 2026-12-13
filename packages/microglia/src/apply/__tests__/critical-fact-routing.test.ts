/**
 * Behaviour tests for R260 critical-fact routing gate — the routing answer to InMind.
 *
 * Every numeric expectation is hand-derived from the registered ladder and the reported findings of
 * "Keep It InMind: Benchmarking the Implicit-Association Blind Spot in Agent Memory" (arXiv 2607.24368,
 * USTC / Metastone, 2026-07-27): with the decisive memory placed in context the backbone answers 84.0% of
 * indirect queries, but six vector/graph/agentic memory systems reach at most 14.4% when it must be
 * retrieved, despite up to 100% on-demand recall; an 8x-dimensional embedding barely moves the gap; a
 * diagnostic always-in-state probe recovers most of it. Those published rates are registered as constants
 * and are never imported as a microglia score.
 *
 * The gate is a write/routing-time decision: a necessary fact that is semantically far from the queries it
 * must serve and needs a knowledge bridge will never be surfaced by query-conditioned retrieval, so it must
 * be promoted to the resident (always-visible) state. Three falsifiable boundaries are pinned: distance
 * exactly at the floor counts as far; budget overflow uses strict >; and a far fact with no bridge is not
 * a blind spot. High-risk blind spots win the resident slots before low-risk ones when the budget is tight.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  criticalFactRouting,
  DISTANCE_FLOOR_MILLI,
  INMIND_RATES_MILLI,
  FACT_RISKS,
  ROUTE_VERDICTS,
  ROUTE_REASONS,
  ROUTE_SIGNALS,
  ROUTE_ABLATABLE_SIGNALS,
  type CriticalFactRoutingInput,
} from '../critical-fact-routing.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/critical-fact-routing.json`, 'utf8'),
) as { cases: readonly { id: string; input: CriticalFactRoutingInput }[] };

const inputOf = (id: string): CriticalFactRoutingInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('criticalFactRouting — registered ladder', () => {
  it('promotes a necessary, far, bridged fact to resident state', () => {
    const r = criticalFactRouting(inputOf('implicit-association'));
    expect(r.verdict).toBe('stay-resident');
    expect(r.reason).toBe('implicit-association');
    expect(r.decidingSignal).toBe('bridge');
    expect(r.blindSpotCount).toBe(1);
    expect(r.residentIds).toEqual(['f1']);
    expect(r.retrievableIds).toEqual([]);
    expect(r.droppedIds).toEqual([]);
  });

  it('leaves a necessary but semantically near fact in retrieval storage', () => {
    const r = criticalFactRouting(inputOf('retrievable-near'));
    expect(r.verdict).toBe('stay-retrievable');
    expect(r.reason).toBe('retrievable');
    expect(r.decidingSignal).toBe('distance');
    expect(r.blindSpotCount).toBe(0);
    expect(r.retrievableIds).toEqual(['f1']);
    expect(r.residentIds).toEqual([]);
  });

  it('drops a far bridged fact that is not necessary', () => {
    const r = criticalFactRouting(inputOf('unnecessary-far'));
    expect(r.verdict).toBe('drop');
    expect(r.reason).toBe('unnecessary');
    expect(r.decidingSignal).toBe('necessity');
    expect(r.droppedIds).toEqual(['f1']);
  });

  it('does not treat a far fact without a knowledge bridge as a blind spot', () => {
    const r = criticalFactRouting(inputOf('no-bridge-far'));
    expect(r.verdict).toBe('stay-retrievable');
    expect(r.reason).toBe('retrievable');
    expect(r.blindSpotCount).toBe(0);
    expect(r.residentIds).toEqual([]);
    expect(r.retrievableIds).toEqual(['f1']);
  });

  it('treats distance exactly at the floor as far (falsifiable boundary)', () => {
    const r = criticalFactRouting(inputOf('distance-threshold-hit'));
    expect(r.verdict).toBe('stay-resident');
    expect(r.blindSpotCount).toBe(1);
  });

  it('treats one milli below the floor as near (falsifiable boundary)', () => {
    const r = criticalFactRouting(inputOf('distance-threshold-miss'));
    expect(r.verdict).toBe('stay-retrievable');
    expect(r.blindSpotCount).toBe(0);
  });

  it('does not overflow when blind spots exactly equal the budget (falsifiable boundary)', () => {
    const r = criticalFactRouting(inputOf('budget-exact'));
    expect(r.verdict).toBe('stay-resident');
    expect(r.reason).toBe('implicit-association');
    expect(r.overflowCount).toBe(0);
    expect(r.residentIds).toHaveLength(2);
  });

  it('overflows when blind spots exceed the budget, promoting high risk first', () => {
    const r = criticalFactRouting(inputOf('resident-overflow'));
    expect(r.verdict).toBe('overflow');
    expect(r.reason).toBe('resident-overflow');
    expect(r.decidingSignal).toBe('budget');
    expect(r.blindSpotCount).toBe(3);
    expect(r.overflowCount).toBe(1);
    expect(r.residentIds).toEqual(['f-high', 'f-low']);
  });

  it('records the always-in-state probe but never lets it change the verdict', () => {
    const plain = criticalFactRouting(inputOf('implicit-association'));
    const probed = criticalFactRouting(inputOf('probe-in-context-inert'));
    expect(probed.probeInContext).toBe(true);
    expect(probed.verdict).toBe(plain.verdict);
    expect(probed.reason).toBe(plain.reason);
    expect(probed.residentIds).toEqual(plain.residentIds);
  });

  it('treats an empty candidate set as vacuous', () => {
    const r = criticalFactRouting(inputOf('empty'));
    expect(r.verdict).toBe('drop');
    expect(r.reason).toBe('no-candidates');
    expect(r.decidingSignal).toBe('none');
    expect(r.candidateCount).toBe(0);
    expect(r.residentIds).toEqual([]);
  });

  it('lets the strictest rung win when all co-fire', () => {
    const r = criticalFactRouting(inputOf('priority-mixed'));
    expect(r.verdict).toBe('overflow');
    expect(r.reason).toBe('resident-overflow');
    expect(r.blindSpotCount).toBe(2);
    expect(r.retrievableCount).toBe(1);
    expect(r.unnecessaryCount).toBe(1);
  });

  it('partitions candidates into resident / retrievable / dropped', () => {
    const r = criticalFactRouting(inputOf('mixed-routing'));
    expect(r.verdict).toBe('stay-resident');
    expect(r.residentIds).toEqual(['f-blind']);
    expect(r.retrievableIds).toEqual(['f-near']);
    expect(r.droppedIds).toEqual(['f-drop']);
    expect(r.candidateCount).toBe(3);
  });
});

describe('criticalFactRouting — ablation attribution', () => {
  it('names bridge/distance/necessity as decisive or inert', () => {
    const r = criticalFactRouting(inputOf('ablation-decisive'));
    expect(r.ablations).toHaveLength(3);
    const bridge = r.ablations.find((a) => a.id === 'a-bridge');
    const distance = r.ablations.find((a) => a.id === 'a-distance');
    const necessity = r.ablations.find((a) => a.id === 'a-necessity');
    expect(bridge).toMatchObject({ beforeVerdict: 'stay-resident', afterVerdict: 'stay-retrievable', changed: true });
    expect(distance).toMatchObject({ beforeVerdict: 'stay-resident', afterVerdict: 'stay-retrievable', changed: true });
    expect(necessity).toMatchObject({ beforeVerdict: 'stay-resident', afterVerdict: 'drop', changed: true });
  });

  it('exposes the implicit-association verdict when the budget signal is ablated', () => {
    const r = criticalFactRouting(inputOf('ablation-budget'));
    const budget = r.ablations.find((a) => a.id === 'a-budget');
    const distance = r.ablations.find((a) => a.id === 'a-distance');
    expect(budget).toMatchObject({ beforeVerdict: 'overflow', afterVerdict: 'stay-resident', changed: true });
    expect(distance).toMatchObject({ beforeVerdict: 'overflow', afterVerdict: 'stay-retrievable', changed: true });
  });
});

describe('criticalFactRouting — registered constants', () => {
  it('pins the closed vocabularies, floor and published findings', () => {
    expect(DISTANCE_FLOOR_MILLI).toBe(500);
    expect([...FACT_RISKS]).toEqual(['low', 'high']);
    expect([...ROUTE_VERDICTS]).toEqual(['drop', 'stay-retrievable', 'stay-resident', 'overflow']);
    expect([...ROUTE_REASONS]).toEqual([
      'no-candidates', 'unnecessary', 'retrievable', 'implicit-association', 'resident-overflow',
    ]);
    expect([...ROUTE_SIGNALS]).toEqual(['none', 'necessity', 'distance', 'bridge', 'budget']);
    expect([...ROUTE_ABLATABLE_SIGNALS]).toEqual(['bridge', 'distance', 'necessity', 'budget']);
    expect(INMIND_RATES_MILLI).toEqual({
      inContext: 840,
      bestRetrieval: 144,
      naiveRecall: 1000,
      alwaysInState: 688,
      embeddingScale: 8,
    });
  });
});

describe('criticalFactRouting — guards refuse, never default', () => {
  const base = (): CriticalFactRoutingInput => ({
    id: 'cfr-1',
    residentBudget: 2,
    candidates: [
      { id: 'f1', necessary: true, semanticDistanceMilli: 800, needsBridge: true, risk: 'low' },
    ],
    probeInContext: false,
  });

  it('refuses a blank id', () => {
    expect(() => criticalFactRouting({ ...base(), id: ' ' })).toThrow();
  });
  it('refuses a non-integer or negative resident budget', () => {
    expect(() => criticalFactRouting({ ...base(), residentBudget: -1 })).toThrow();
    expect(() => criticalFactRouting({ ...base(), residentBudget: 1.5 })).toThrow();
    expect(() => criticalFactRouting({ ...base(), residentBudget: '2' as never })).toThrow();
    expect(() => criticalFactRouting({ ...base(), residentBudget: Number.NaN })).toThrow();
  });
  it('refuses a non-array candidate set', () => {
    expect(() => criticalFactRouting({ ...base(), candidates: 'no' as unknown as [] })).toThrow();
  });
  it('refuses a malformed candidate', () => {
    expect(() => criticalFactRouting({ ...base(), candidates: [null as never] })).toThrow();
    expect(() => criticalFactRouting({ ...base(), candidates: [[] as never] })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], id: ' ' }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], necessary: 'yes' as never }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], semanticDistanceMilli: 1001 }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], semanticDistanceMilli: -1 }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], semanticDistanceMilli: 1.5 }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], needsBridge: 'yes' as never }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), candidates: [{ ...base().candidates[0], risk: 'bogus' as never }],
    })).toThrow();
  });
  it('refuses duplicate candidate ids', () => {
    expect(() => criticalFactRouting({
      ...base(), candidates: [base().candidates[0], base().candidates[0]],
    })).toThrow();
  });
  it('refuses a non-boolean probeInContext', () => {
    expect(() => criticalFactRouting({ ...base(), probeInContext: 'yes' as never })).toThrow();
  });
  it('refuses malformed ablations', () => {
    expect(() => criticalFactRouting({ ...base(), ablations: 'no' as unknown as [] })).toThrow();
    expect(() => criticalFactRouting({ ...base(), ablations: [null as never] })).toThrow();
    expect(() => criticalFactRouting({ ...base(), ablations: [[] as never] })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), ablations: [{ id: ' ', removedSignal: 'bridge' }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' as never }],
    })).toThrow();
    expect(() => criticalFactRouting({
      ...base(),
      ablations: [{ id: 'a', removedSignal: 'bridge' }, { id: 'a', removedSignal: 'budget' }],
    })).toThrow();
  });
});

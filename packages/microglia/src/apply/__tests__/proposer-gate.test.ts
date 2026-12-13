/**
 * R301b — the gate reading and its two arms, as pure functions.
 *
 * The manifest test compares the product against an independent reader over certified cases. This file pins the
 * properties that make that comparison mean something, at the level where a defect would be introduced:
 *
 *  1. the reading is arithmetic, not opinion — `withheld` is the whole set or nothing and nothing else is possible;
 *  2. the reading is closed — the six declared fields and no others, so the pack's shape cannot depend on its host;
 *  3. `blind` is the ladder's own neutralisation, not a second definition of "muting";
 *  4. `floor` removes the thresholds without removing the price, and still admits an empty set without pretending
 *     it priced something.
 */
import { describe, expect, it } from 'vitest';

import { MicrogliaError } from '../../protocol/index.js';
import {
  PROPOSER_ARMS,
  proposerArmValue,
  proposerGateReadingOf,
  proposerValue,
  type ProposerValueInput,
} from '../proposer-value.js';

const base: ProposerValueInput = {
  id: 'pg-1',
  fragmentationMilli: 600,
  witnessMilli: 700,
  chainedShareMilli: 100,
  candidateCount: 5,
  unitCostMicros: 10_000,
  budgetMicros: 200_000,
};

const withInput = (over: Partial<ProposerValueInput>): ProposerValueInput => ({ ...base, ...over });

describe('R301b the reading is arithmetic', () => {
  it('withholds the set on abstain and reject, and nothing otherwise', () => {
    const pick = { reason: 'worth-proposing', decidingSignal: 'none', estimatedCostMicros: 50_000 };
    expect(proposerGateReadingOf(5, { ...pick, verdict: 'abstain' }).withheld).toBe(5);
    expect(proposerGateReadingOf(5, { ...pick, verdict: 'reject' }).withheld).toBe(5);
    expect(proposerGateReadingOf(5, { ...pick, verdict: 'reweight' }).withheld).toBe(0);
    expect(proposerGateReadingOf(5, { ...pick, verdict: 'admit' }).withheld).toBe(0);
  });

  it('withholds nothing from an empty set even when it refuses it', () => {
    // The one place where "refused" and "withheld" disagree: there was nothing to withhold.
    const reading = proposerGateReadingOf(0, {
      verdict: 'reject',
      reason: 'no-candidates',
      decidingSignal: 'candidate-count',
      estimatedCostMicros: 0,
    });
    expect(reading).toEqual({
      verdict: 'reject',
      reason: 'no-candidates',
      decidingSignal: 'candidate-count',
      estimatedCostMicros: 0,
      candidates: 0,
      withheld: 0,
    });
  });

  it('refuses a candidate count that is not a non-negative integer', () => {
    const pick = { verdict: 'admit' as const, reason: 'worth-proposing', decidingSignal: 'none', estimatedCostMicros: 0 };
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => proposerGateReadingOf(bad, pick)).toThrow(MicrogliaError);
    }
  });

  it('publishes exactly the six declared fields', () => {
    // The pack owns this shape. A spread of the host's result would have let the caller add fields to a pack.
    const reading = proposerGateReadingOf(3, {
      verdict: 'admit',
      reason: 'worth-proposing',
      decidingSignal: 'none',
      estimatedCostMicros: 30_000,
    } as never);
    expect(Object.keys(reading).sort()).toEqual([
      'candidates',
      'decidingSignal',
      'estimatedCostMicros',
      'reason',
      'verdict',
      'withheld',
    ]);
  });
});

describe('R301b the arms', () => {
  it('full is the ladder, unchanged', () => {
    const value = proposerArmValue(base, 'full');
    const plain = proposerValue(base);
    expect({ ...value, ablations: [] }).toEqual({ ...plain, ablations: [] });
    expect(value.ablations).toEqual([]);
  });

  it('blind equals the ladder neutralising the firing value signal', () => {
    // One probe per value signal, each the only rung that fires: the arm and the certified single-signal ablation
    // must reach the same verdict, or "muting" would mean two different things in two places.
    const probes: readonly [ProposerValueInput, 'fragmentation' | 'witness' | 'chaining'][] = [
      [withInput({ fragmentationMilli: 0 }), 'fragmentation'],
      [withInput({ witnessMilli: 100 }), 'witness'],
      [withInput({ chainedShareMilli: 800 }), 'chaining'],
    ];
    for (const [probe, signal] of probes) {
      const ablated = proposerValue({ ...probe, ablations: [{ id: 'a', removedSignal: signal }] });
      expect(ablated.ablations[0]?.changed).toBe(true);
      expect(ablated.ablations[0]?.afterVerdict).toBe(proposerArmValue(probe, 'blind').verdict);
    }
  });

  it('blind keeps the cost rung, because a budget checkpoint is what it is', () => {
    const over = withInput({ candidateCount: 30, fragmentationMilli: 900, witnessMilli: 900 });
    expect(proposerArmValue(over, 'blind').verdict).toBe('reject');
    expect(proposerArmValue(over, 'blind').reason).toBe('over-budget');
  });

  it('floor removes the thresholds but not the price', () => {
    const over = withInput({ candidateCount: 30, fragmentationMilli: 100, witnessMilli: 100, chainedShareMilli: 900 });
    const floor = proposerArmValue(over, 'floor');
    expect(floor.verdict).toBe('admit');
    expect(floor.reason).toBe('worth-proposing');
    expect(floor.decidingSignal).toBe('none');
    expect(floor.estimatedCostMicros).toBe(300_000);
    expect(floor.overBudgetByMicros).toBe(100_000);
    expect(proposerGateReadingOf(30, floor)).toMatchObject({ verdict: 'admit', withheld: 0 });
  });

  it('floor admits an empty set without pretending it priced something', () => {
    const empty = proposerArmValue(withInput({ candidateCount: 0 }), 'floor');
    expect(empty.verdict).toBe('admit');
    expect(empty.estimatedCostMicros).toBe(0);
    expect(empty.candidateCount).toBe(0);
  });

  it('every arm echoes the registered floors and carries no ablation bookkeeping', () => {
    for (const arm of PROPOSER_ARMS) {
      const value = proposerArmValue(base, arm);
      expect(value.fragmentationFloorMilli).toBe(300);
      expect(value.witnessFloorMilli).toBe(500);
      expect(value.chainedCeilingMilli).toBe(300);
      expect(value.ablations).toEqual([]);
      expect(value.id).toBe(base.id);
      expect(value.candidateCount).toBe(base.candidateCount);
    }
  });

  it('is deterministic', () => {
    for (const arm of PROPOSER_ARMS) {
      expect(proposerArmValue(base, arm)).toEqual(proposerArmValue(base, arm));
    }
  });

  it('refuses a malformed input rather than defaulting to admit', () => {
    for (const bad of [
      withInput({ fragmentationMilli: 1001 }),
      withInput({ witnessMilli: -1 }),
      withInput({ chainedShareMilli: 2.5 }),
      withInput({ candidateCount: -1 }),
      withInput({ unitCostMicros: Number.NaN }),
      withInput({ budgetMicros: -1 }),
    ]) {
      expect(() => proposerArmValue(bad, 'blind')).toThrow(MicrogliaError);
    }
  });
});

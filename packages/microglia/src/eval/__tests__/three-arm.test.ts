import { describe, expect, it } from 'vitest';
import { threeArmReading, type ThreeArmArm } from '../three-arm.js';
import type { ArmTask } from '../l4.js';

/**
 * A grid built from indices, so the arithmetic in each assertion can be read off the numbers.
 *
 * `fails` is 1-based and inclusive: `failsFrom(n)` is "every task from n on failed", which makes a row
 * `[1, 41, 61]` say in one glance that each arm passes twenty more tasks than the one before it.
 */
function arm(name: string, count: number, failsFrom: number, servedPacks = count): ThreeArmArm {
  const tasks: readonly ArmTask[] = Array.from({ length: count }, (_, index) => ({
    id: `t${String(index + 1)}`,
    passedAll: index + 1 < failsFrom,
  }));
  return { name, tasks, servedPacks };
}

/** A grid with task indices that pass, for the cases where mixed gains and losses are the point. */
function armOf(name: string, count: number, pass: readonly number[], servedPacks = count): ThreeArmArm {
  const passing = new Set(pass);
  const tasks: readonly ArmTask[] = Array.from({ length: count }, (_, index) => ({
    id: `t${String(index + 1)}`,
    passedAll: passing.has(index + 1),
  }));
  return { name, tasks, servedPacks };
}

describe('three arms, two mechanisms, one net', () => {
  it('splits the net difference into what the store knows and what choosing is worth', () => {
    // 100 tasks, 20 passing at the bottom, 40 in the middle, 60 at the top: every step is +20pp, so a
    // decomposition that mixed up an order or a sign would disagree with three numbers a reader can count.
    const reading = threeArmReading({
      reference: arm('reference', 100, 21, 0),
      held: arm('held', 100, 41),
      live: arm('live', 100, 61),
    });

    expect(reading.knowledge.left).toBe('reference');
    expect(reading.knowledge.right).toBe('held');
    expect(reading.knowledge.comparison.deltaPp).toBeCloseTo(20, 10);
    expect(reading.selection.left).toBe('held');
    expect(reading.selection.right).toBe('live');
    expect(reading.selection.comparison.deltaPp).toBeCloseTo(20, 10);
    expect(reading.net.comparison.deltaPp).toBeCloseTo(40, 10);
    // Additivity is checked inside the function, and reported here so a reader has the residue rather
    // than the promise that there is none.
    expect(reading.additivityPp).toBeCloseTo(0, 10);
    expect(reading.knowledge.comparison).toMatchObject({ paired: 100, lost: 0, gained: 20 });
    expect(reading.selection.comparison).toMatchObject({ paired: 100, lost: 0, gained: 20 });
  });

  it('calls a 20pp gain a benefit, because it clears both the significance bar and the resolution', () => {
    const reading = threeArmReading({
      reference: arm('reference', 100, 21, 0),
      held: arm('held', 100, 41),
      live: arm('live', 100, 61),
    });
    // 20 gains and no losses is p ≈ 1.9e-6 by exact McNemar, and the pair can resolve ~12.5pp at n=100.
    expect(reading.knowledge.verdict.state).toBe('BENEFIT');
    expect(reading.selection.verdict.state).toBe('BENEFIT');
    expect(reading.net.verdict.state).toBe('BENEFIT');
    expect(reading.knowledge.verdict.claim).toContain('+20.00pp');
  });

  it('calls a ranking that costs accuracy harm, not a treatment that needs a bigger sample', () => {
    // The shape this module exists to catch: knowledge helps (+20pp) and per-request ranking gives it back
    // (−30pp), for a net of −10pp. A two-arm reading would report the net and blame the store.
    const reading = threeArmReading({
      reference: arm('reference', 100, 21, 0),
      held: arm('held', 100, 41),
      live: arm('live', 100, 11),
    });
    expect(reading.knowledge.comparison.deltaPp).toBeCloseTo(20, 10);
    expect(reading.selection.comparison.deltaPp).toBeCloseTo(-30, 10);
    expect(reading.net.comparison.deltaPp).toBeCloseTo(-10, 10);
    expect(reading.knowledge.verdict.state).toBe('BENEFIT');
    expect(reading.selection.verdict.state).toBe('HARM');
    expect(reading.net.verdict.state).toBe('HARM');
    // Both arms served a pack, so the revert rule's "below −5pp with a served pack" branch is available and
    // is what fires. An arm whose packs were all empty could not have cost accuracy through its content.
    expect(reading.selection.verdict.reason).toMatch(/pack|pp/);
  });

  it('refuses to call a zero a result, whichever arm it came from', () => {
    const flat = arm('held', 40, 21);
    const reading = threeArmReading({
      reference: arm('reference', 40, 21, 0),
      held: flat,
      live: { ...flat, name: 'live' },
    });
    expect(reading.knowledge.comparison.deltaPp).toBe(0);
    expect(reading.selection.comparison.deltaPp).toBe(0);
    // No task changed hands, so there is no variance to estimate: the resolution is infinite and the state
    // patch carries `null` rather than JSON's silent `Infinity` → `null` conversion.
    expect(reading.knowledge.detectablePp).toBe(Number.POSITIVE_INFINITY);
    expect(reading.knowledge.verdict.state).toBe('UNRESOLVED');
    expect(reading.knowledge.verdict.claim).toBeNull();
    expect(reading.stateDelta[0]?.value.knowledgeHalfWidthPp).toBe(0);
  });

  it('refuses a grid whose arms scored different tasks', () => {
    // The failure this refusal exists for is quiet: a paired test on the intersection hides the difference,
    // and the three deltas would then be arithmetic over three denominators and still add up.
    expect(() =>
      threeArmReading({
        reference: arm('reference', 100, 21, 0),
        held: arm('held', 99, 41),
        live: arm('live', 100, 61),
      }),
    ).toThrow(/did not score the same tasks/);
  });

  it('refuses two arms under one name, which would report selection as exactly zero', () => {
    expect(() =>
      threeArmReading({
        reference: arm('reference', 10, 5, 0),
        held: arm('memory', 10, 6),
        live: arm('memory', 10, 7),
      }),
    ).toThrow(/named distinctly/);
  });

  it('refuses an empty arm rather than dividing by it', () => {
    expect(() =>
      threeArmReading({
        reference: { name: 'reference', tasks: [], servedPacks: 0 },
        held: arm('held', 10, 5),
        live: arm('live', 10, 6),
      }),
    ).toThrow(/scored no tasks/);
  });

  it('is a function of the grid and the seed, so two readers agree byte for byte', () => {
    // Mixed gains and losses on purpose: a uniform grid has one bootstrap draw, so the seed could be
    // ignored and every assertion below would still pass.
    const grid = {
      reference: armOf('reference', 30, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 0),
      held: armOf('held', 30, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 18]),
      live: armOf('live', 30, [1, 3, 4, 5, 6, 7, 8, 9, 10, 16, 17, 18, 19, 20]),
    };
    const one = threeArmReading({ ...grid, seed: 7, resamples: 200 });
    const two = threeArmReading({ ...grid, seed: 7, resamples: 200 });
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    // A discrete delta's percentile interval is often the same draw under any seed — the interval here is a
    // statement about the grid, not about the generator — so what a second seed must reproduce is the point
    // estimate and the exact test, and what it may not do is change them.
    const other = threeArmReading({ ...grid, seed: 11, resamples: 200 });
    expect(other.net.comparison.deltaPp).toBe(one.net.comparison.deltaPp);
    expect(other.net.comparison.p).toBe(one.net.comparison.p);
    expect(other.net.comparison.paired).toBe(one.net.comparison.paired);
  });
});

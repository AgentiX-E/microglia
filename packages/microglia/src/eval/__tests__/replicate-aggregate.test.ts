import { describe, expect, it } from 'vitest';
import {
  aggregateLines,
  replicateAggregateReading,
  signFlipExactP,
  type AggregateGrid,
} from '../replicate-aggregate.js';
import type { ArmTask } from '../l4.js';
import type { ThreeArmArm } from '../three-arm.js';

function tasks(pattern: string): ArmTask[] {
  return [...pattern].map((mark, index) => ({ id: `t${String(index + 1)}`, passedAll: mark === '1' }));
}

function arm(name: string, pattern: string, servedPacks = 1): ThreeArmArm {
  return { name, tasks: tasks(pattern), servedPacks };
}

function grid(label: string, reference: string, held: string, live: string): AggregateGrid {
  return {
    label,
    reference: arm('reference', reference, 0),
    held: arm('held', held),
    live: arm('live', live),
  };
}

describe('signFlipExactP', () => {
  it('is 1 when every task difference is zero and refuses non-integer differences', () => {
    expect(signFlipExactP([0, 0, 0])).toBe(1);
    expect(() => signFlipExactP([1, 0.5])).toThrow(/integer task differences/);
  });

  it('matches the brute-force enumeration of all sign assignments on a small fixture', () => {
    const differences = [1, -1, 2, 0, 1];
    const magnitudes = differences.filter((value) => value !== 0).map(Math.abs);
    const observed = Math.abs(differences.reduce((sum, value) => sum + value, 0));
    let tail = 0;
    for (let mask = 0; mask < 1 << magnitudes.length; mask += 1) {
      let sum = 0;
      for (let bit = 0; bit < magnitudes.length; bit += 1) {
        const magnitude = magnitudes[bit] as number;
        sum += (mask & (1 << bit)) === 0 ? magnitude : -magnitude;
      }
      if (Math.abs(sum) >= observed) tail += 1;
    }
    expect(signFlipExactP(differences)).toBeCloseTo(tail / 2 ** magnitudes.length, 12);
  });

  it('counts both signs as extreme on a symmetric two-task fixture', () => {
    // Observed sum 2; the four assignments give 2, 0, 0, -2, so two of four are at least as extreme.
    expect(signFlipExactP([1, 1])).toBeCloseTo(0.5, 12);
    expect(signFlipExactP([1, -1])).toBeCloseTo(1, 12);
  });
});

describe('replicateAggregateReading', () => {
  it('averages per-task rates across two grids and compares them with the single draws', () => {
    const grids = [
      grid('replicate-1', '1001', '1100', '0111'),
      grid('replicate-2', '1011', '0101', '1101'),
    ];
    const reading = replicateAggregateReading(grids, { resamples: 400 });
    // Per-task rates: ref [1, 0, 0.5, 1], held [0.5, 1, 0, 0.5], live [0.5, 1, 0.5, 1].
    expect(reading.replicates).toBe(2);
    expect(reading.tasks).toBe(4);
    expect(reading.knowledge.deltaPp).toBeCloseTo(-12.5, 10);
    expect(reading.selection.deltaPp).toBeCloseTo(25, 10);
    expect(reading.net.deltaPp).toBeCloseTo(12.5, 10);
    expect(reading.additivityPp).toBeCloseTo(0, 10);
    expect(reading.knowledge.paired).toBe(4);
    expect(reading.knowledge.majority).toBeNull();
    // The aggregated delta is the mean of the replicate deltas, by construction.
    const singleDeltas = reading.knowledge.perReplicate.map((entry) => entry.deltaPp);
    expect(reading.knowledge.deltaPp).toBeCloseTo((singleDeltas[0] as number + (singleDeltas[1] as number)) / 2, 10);
    expect(reading.knowledge.perReplicate.map((entry) => entry.label)).toEqual(['replicate-1', 'replicate-2']);
    expect(reading.knowledge.perReplicate[0]?.deltaPp).toBeCloseTo(0, 10);
    expect(reading.knowledge.perReplicate[1]?.deltaPp).toBeCloseTo(-25, 10);
    expect(reading.knowledge.perReplicate.every((entry) => entry.verdict === 'UNRESOLVED')).toBe(true);
    expect(reading.knowledge.p).toBeCloseTo(signFlipExactP([-1, 2, -1, -1]), 12);
    expect(reading.knowledge.sePp).toBeGreaterThan(0);
    expect(reading.knowledge.mdeRatio).not.toBeNull();
    expect(reading.knowledge.varianceGain).not.toBeNull();
    expect(reading.knowledge.pairingGain).not.toBeNull();
    expect(reading.knowledge.pairingGain as number).toBeGreaterThan(0);
    expect(reading.knowledge.verdict).toBe('UNRESOLVED');
    expect(reading.knowledge.reason).toContain('does not clear');
  });

  it('computes the majority-of-R estimator only for an odd replicate count', () => {
    // Reference passes t2 in two of three grids (majority t2); held passes t2 in all three (majority
    // t2); live passes t3 in two of three (majority t3).
    const grids = [
      grid('replicate-1', '1000', '0100', '0010'),
      grid('replicate-2', '0100', '0100', '0000'),
      grid('replicate-3', '0100', '0100', '0011'),
    ];
    const reading = replicateAggregateReading(grids, { resamples: 400 });
    expect(reading.replicates).toBe(3);
    const majority = reading.knowledge.majority;
    expect(majority).not.toBeNull();
    expect(majority?.lost).toBe(0);
    expect(majority?.gained).toBe(0);
    expect(majority?.deltaPp).toBe(0);
    expect(majority?.detectablePp).toBeNull();
    expect(majority?.verdict).toBe('UNRESOLVED');
    expect(majority?.leftPassRate).toBeCloseTo(0.25, 10);
    expect(majority?.rightPassRate).toBeCloseTo(0.25, 10);
    const selection = reading.selection.majority;
    expect(selection?.leftPassRate).toBeCloseTo(0.25, 10);
    expect(selection?.rightPassRate).toBeCloseTo(0.25, 10);
    expect(selection?.lost).toBe(1);
    expect(selection?.gained).toBe(1);
    expect(selection?.deltaPp).toBe(0);
    expect(selection?.p).toBe(1);
    expect(selection?.detectablePp).toBeCloseTo(99.07, 1);
  });

  it('reports the majority vote changing hands and deterministic intervals', () => {
    const grids = [
      grid('replicate-1', '0000', '0100', '0010'),
      grid('replicate-2', '0000', '0100', '0000'),
      grid('replicate-3', '0000', '0100', '0011'),
    ];
    const first = replicateAggregateReading(grids, { resamples: 500 });
    const second = replicateAggregateReading(grids, { resamples: 500 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    // The default seed and resample count are exercises of the option defaults.
    expect(replicateAggregateReading(grids).knowledge.paired).toBe(4);
    const majority = first.selection.majority;
    expect(majority).not.toBeNull();
    // held majority: only t2; live majority: only t3 -> lost t2, gained t3: the vote sees a swap.
    expect(majority?.lost).toBe(1);
    expect(majority?.gained).toBe(1);
    expect(majority?.deltaPp).toBe(0);
    expect(majority?.p).toBe(1);
    // The linear aggregate keeps the magnitude: t2 -1, t3 +2/3, t4 +1/3, which sum to zero here.
    expect(first.selection.deltaPp).toBeCloseTo(0, 10);
    expect(first.selection.perReplicate.map((entry) => entry.deltaPp)).toEqual([0, -25, 25]);
  });

  it('handles a grid with no variance at all, issuing null ratios and UNRESOLVED verdicts', () => {
    const grids = [
      grid('replicate-1', '1100', '1100', '1100'),
      grid('replicate-2', '1100', '1100', '1100'),
    ];
    const reading = replicateAggregateReading(grids, { resamples: 200 });
    const contrast = reading.knowledge;
    expect(contrast.deltaPp).toBe(0);
    expect(contrast.p).toBe(1);
    expect(contrast.sePp).toBe(0);
    expect(contrast.mdePp).toBeNull();
    expect(contrast.meanSingleMdePp).toBeNull();
    expect(contrast.mdeRatio).toBeNull();
    expect(contrast.halfWidthRatio).toBeNull();
    expect(contrast.varianceGain).toBeNull();
    expect(contrast.pairingGain).toBeNull();
    expect(contrast.verdict).toBe('UNRESOLVED');
    expect(contrast.reason).toContain('could not estimate a minimum detectable difference');
  });

  it('refuses fewer than two grids, duplicate labels, small task sets and mismatched task sets', () => {
    const one = grid('only', '100', '110', '111');
    expect(() => replicateAggregateReading([one])).toThrow(/at least two grids/);
    expect(() => replicateAggregateReading([one, grid('only', '100', '110', '111')])).toThrow(/distinct/);
    const singleTask = grid('single', '1', '1', '1');
    const singleOther = grid('other', '1', '1', '1');
    expect(() => replicateAggregateReading([singleTask, singleOther])).toThrow(/at least two paired tasks/);
    const mismatched = grid('other', '1000', '1100', '1110');
    expect(() => replicateAggregateReading([one, mismatched])).toThrow(/did not score the same tasks/);
  });

  it('refuses a grid whose arms scored different task sets or an empty arm', () => {
    const different: AggregateGrid = {
      label: 'broken',
      reference: arm('reference', '100', 0),
      held: arm('held', '1000'),
      live: arm('live', '111'),
    };
    expect(() => replicateAggregateReading([different, grid('good', '100', '110', '111')])).toThrow(
      /did not score the same tasks/,
    );
    const empty: AggregateGrid = {
      label: 'empty',
      reference: { name: 'reference', tasks: [], servedPacks: 0 },
      held: arm('held', '100'),
      live: arm('live', '111'),
    };
    expect(() => replicateAggregateReading([empty, grid('good', '100', '110', '111')])).toThrow(/scored no tasks/);
  });
});

describe('aggregateLines', () => {
  it('prints one line per contrast with the aggregate, the single draw and the majority', () => {
    const odd = replicateAggregateReading(
      [
        grid('replicate-1', '1001', '1100', '0111'),
        grid('replicate-2', '1011', '0101', '1101'),
        grid('replicate-3', '1001', '1100', '0111'),
      ],
      { resamples: 300 },
    );
    const lines = aggregateLines(odd);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('[aggregate] knowledge: reference -> held delta=');
    expect(lines[0]).toContain('single-mde=');
    expect(lines[0]).toContain('ratio=');
    expect(lines[0]).toContain('majority=');
    expect(lines[1]).toContain('selection: held -> live');
    expect(lines[2]).toContain('net: reference -> live');
    const even = replicateAggregateReading(
      [grid('replicate-1', '1100', '1100', '1100'), grid('replicate-2', '1100', '1100', '1100')],
      { resamples: 200 },
    );
    const flat = aggregateLines(even);
    expect(flat[0]).toContain('mde=inf');
    expect(flat[0]).toContain('single-mde=inf');
    expect(flat[0]).toContain('ratio=n/a');
    expect(flat[0]).toContain('majority=n/a');
  });
});

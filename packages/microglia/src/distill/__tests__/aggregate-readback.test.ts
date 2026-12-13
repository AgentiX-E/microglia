/**
 * The R300 readback, checked against its own arithmetic.
 *
 * `experiments/r300/aggregate-readback.json` is the file the README, the docs and the figure all quote,
 * and it is written by hand from a workflow artefact that does not live in this repository. That is the
 * shape of document this project has already been burned by: a table that keeps rendering after it stops
 * being true, with nothing comparing it to anything.
 *
 * So the gate here is arithmetic rather than re-execution. Every delta is `(gained − lost) / n`, every
 * interval has to contain its own point estimate, the subgroup has to partition the population, the
 * shape histograms have to sum to it, and the two readings that the disposition rests on have to be in
 * the relation the prose claims: the observational partition has to sit outside the causal interval,
 * because that is what "the partition was selection" means in numbers.
 *
 * Nothing here re-runs a model. A transcription error is what this can catch, and a transcription error
 * is what actually goes wrong between an artefact and a paragraph.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Contrast = {
  readonly left: string;
  readonly right: string;
  readonly n: number;
  readonly lost: number;
  readonly gained: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly pValue: number;
};

type Readback = {
  readonly verdict: string;
  readonly population: { readonly n: number; readonly folds: number; readonly per_fold: number };
  readonly arms: readonly { readonly arm: string; readonly accuracy: number }[];
  readonly contrasts: readonly Contrast[];
  readonly subgroup: {
    readonly aggregatePacks: { readonly n: number; readonly lost: number; readonly gained: number; readonly deltaPp: number };
    readonly otherPacks: { readonly n: number; readonly lost: number; readonly gained: number; readonly deltaPp: number };
  };
  readonly observational: {
    readonly devNarrow: { readonly aggregatePacks: { readonly cases: number; readonly deltaPp: number } };
  };
  readonly shape: {
    readonly sizes: Readonly<Record<string, Readonly<Record<string, number>>>>;
    readonly emptyShare: number;
    readonly registeredBand: readonly [number, number];
    readonly questionsLosingAClaim: number;
  };
  readonly perFold: readonly { readonly fold: number; readonly n: number; readonly declarativeDeltaPp: number }[];
  readonly disposition: { readonly rejectAggregates: boolean; readonly permanent: boolean };
};

const path = join(process.cwd(), 'experiments', 'r300', 'aggregate-readback.json');
const readback = JSON.parse(readFileSync(path, 'utf8')) as Readback;

/** Paired delta in percentage points, from the two counts the file records beside it. */
function deltaOf(row: { readonly n: number; readonly lost: number; readonly gained: number }): number {
  return ((row.gained - row.lost) / row.n) * 100;
}

describe('R300 readback', () => {
  it('records a verdict rather than a direction', () => {
    expect(readback.verdict).toBe('null');
  });

  it('recomputes every contrast from the counts it publishes', () => {
    expect(readback.contrasts).toHaveLength(3);
    for (const contrast of readback.contrasts) {
      expect(contrast.n).toBe(800);
      expect(contrast.gained + contrast.lost).toBeLessThanOrEqual(contrast.n);
      expect(contrast.deltaPp).toBeCloseTo(deltaOf(contrast), 2);
      // An interval that does not contain its own estimate is a transcription error, not a reading.
      expect(contrast.ciLowPp).toBeLessThanOrEqual(contrast.deltaPp + 1e-9);
      expect(contrast.ciHighPp).toBeGreaterThanOrEqual(contrast.deltaPp - 1e-9);
      expect(contrast.pValue).toBeGreaterThanOrEqual(0);
      expect(contrast.pValue).toBeLessThanOrEqual(1);
    }
  });

  it('publishes an interval that excludes zero for exactly the arm the prose calls harmful', () => {
    const excluded = readback.contrasts.filter(
      (contrast) => contrast.ciLowPp > 0 || contrast.ciHighPp < 0,
    );
    expect(excluded.map((contrast) => contrast.left)).toEqual(['full-one']);
    expect(excluded[0]?.deltaPp).toBeLessThan(0);
  });

  it('separates the observational partition from the causal interval it was replaced by', () => {
    const declarative = readback.contrasts.find((contrast) => contrast.left === 'full-declarative');
    expect(declarative).toBeDefined();
    const observational = readback.observational.devNarrow.aggregatePacks;
    // The claim the disposition rests on: the −2.98pp the screen was proposed on sits *below* the
    // causal interval, so "selection" is the only reading that fits both numbers.
    expect(observational.deltaPp).toBeLessThan(declarative?.ciLowPp ?? 0);
    expect(declarative?.ciLowPp).toBeLessThan(0);
    expect(declarative?.ciHighPp).toBeGreaterThan(0);
  });

  it('reads the subgroup as a partition of the same 800 questions', () => {
    const { aggregatePacks, otherPacks } = readback.subgroup;
    expect(aggregatePacks.n + otherPacks.n).toBe(readback.population.n);
    expect(aggregatePacks.n).toBe(209);
    expect(aggregatePacks.deltaPp).toBeCloseTo(deltaOf(aggregatePacks), 2);
    expect(otherPacks.deltaPp).toBeCloseTo(deltaOf(otherPacks), 2);
    // The questions the observational partition was about moved by one case each way.
    expect(aggregatePacks.gained).toBe(1);
    expect(aggregatePacks.lost).toBe(1);
  });

  it('publishes a shape that sums to the population, and an empty share inside the registered band', () => {
    for (const [arm, sizes] of Object.entries(readback.shape.sizes)) {
      const total = Object.values(sizes).reduce((sum, count) => sum + count, 0);
      expect(total, arm).toBe(readback.population.n);
    }
    const empty = readback.shape.sizes['full-declarative']?.['0'] ?? 0;
    expect(readback.shape.emptyShare).toBeCloseTo(empty / readback.population.n, 4);
    const [low, high] = readback.shape.registeredBand;
    expect(readback.shape.emptyShare).toBeGreaterThanOrEqual(low);
    expect(readback.shape.emptyShare).toBeLessThanOrEqual(high);
  });

  it('shows the declarative arm moving nothing in any fold, which is what a null looks like', () => {
    expect(readback.perFold).toHaveLength(readback.population.folds);
    expect(readback.perFold.reduce((sum, fold) => sum + fold.n, 0)).toBe(readback.population.n);
    expect(readback.perFold.every((fold) => fold.n === readback.population.per_fold)).toBe(true);
    // Five folds, three cases' worth of movement either way: no fold exceeds 1pp in either direction.
    expect(readback.perFold.every((fold) => Math.abs(fold.declarativeDeltaPp) < 1)).toBe(true);
    const signs = new Set(readback.perFold.map((fold) => Math.sign(fold.declarativeDeltaPp)));
    expect(signs.size).toBeGreaterThan(1);
  });

  it('holds the default the reading decided, and holds it permanently', () => {
    expect(readback.disposition.rejectAggregates).toBe(false);
    expect(readback.disposition.permanent).toBe(true);
  });
});

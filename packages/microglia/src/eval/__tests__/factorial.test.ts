import { describe, expect, it } from 'vitest';
import {
  buildFactorialMatrix,
  factorialLines,
  FACTORIAL_SCHEMA,
  populationVariance,
  RECOVERY_KS,
  type FactorialInput,
  type RecoveryInput,
} from '../factorial.js';

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

function baseInput(): FactorialInput {
  return {
    id: 'fixture-grid',
    command: 'pnpm eval:factorial-matrix -- --record fixture-grid --write',
    lane: 'alfworld',
    metric: 'success@1',
    cells: [
      { model: 'flash', harness: 'pack', wins: 96, n: 100 },
      { model: 'flash', harness: 'none', wins: 72, n: 100 },
      { model: 'pro', harness: 'pack', wins: 44, n: 100 },
      { model: 'pro', harness: 'none', wins: 6, n: 100 },
    ],
    recovery: [
      { model: 'flash', harness: 'pack', anomalyEpisodes: 10, recovered: { '1': 8, '3': 9, '5': 10, '10': 10 } },
      { model: 'flash', harness: 'none', anomalyEpisodes: 20, recovered: { '1': 8, '3': 16, '5': 19, '10': 20 } },
      { model: 'pro', harness: 'pack', anomalyEpisodes: 10, recovered: { '1': 5, '3': 7, '5': 8, '10': 8 } },
      { model: 'pro', harness: 'none', anomalyEpisodes: 10, recovered: { '1': 4, '3': 7, '5': 8, '10': 8 } },
    ],
    sources: [
      { path: 'a.json', kind: 'reading', sha256: SHA_A },
      { path: 'b.json', kind: 'audit', sha256: SHA_B },
    ],
    definitions: { harness: 'the pack arm', recovery: 'anomaly to advancing within k' },
  };
}


function setCells(input: FactorialInput, cells: FactorialInput['cells']): void {
  input.cells = cells;
  const models = [...new Set(cells.map((cell) => cell.model))].sort();
  const harnesses = [...new Set(cells.map((cell) => cell.harness))].sort();
  input.recovery = models.flatMap((model) =>
    harnesses.map((harness) => ({
      model,
      harness,
      anomalyEpisodes: 1,
      recovered: { '1': 0, '3': 1, '5': 1, '10': 1 },
    })),
  );
}

describe('populationVariance', () => {
  it('matches the paper convention of dividing by N in pp^2', () => {
    expect(populationVariance([52.5, 56.5, 65.5])).toBeCloseTo(29.5556, 4);
    expect(populationVariance([71.9, 96.35])).toBeCloseTo(149.4506, 4);
    expect(populationVariance([7])).toBe(0);
  });

  it('refuses an empty vector', () => {
    expect(() => populationVariance([])).toThrow(/at least one value/);
  });
});

describe('buildFactorialMatrix', () => {
  it('computes HV, MV, the ratio, sums of squares, reversals and recovery', () => {
    const record = buildFactorialMatrix(baseInput());
    expect(record.schema).toBe(FACTORIAL_SCHEMA);
    expect(record.design).toMatchObject({
      models: ['flash', 'pro'],
      harnesses: ['none', 'pack'],
      cells: 4,
      replicatesPerCell: 1,
      harness: 'the pack arm',
    });
    expect(record.cells.map((cell) => [cell.model, cell.harness])).toEqual([
      ['flash', 'none'],
      ['flash', 'pack'],
      ['pro', 'none'],
      ['pro', 'pack'],
    ]);
    expect(record.cells[0]).toMatchObject({ wins: 72, n: 100, ratePp: 72 });
    expect(record.cells[0]!.interval.low).toBeLessThan(0.72);
    // HV(flash) = var(72, 96) = 144; HV(pro) = var(6, 44) = 361
    expect(record.variance.hvPp2).toEqual({ flash: 144, pro: 361 });
    // MV(none) = var(72, 6) = 1089; MV(pack) = var(96, 44) = 676
    expect(record.variance.mvPp2).toEqual({ none: 1089, pack: 676 });
    expect(record.variance.meanHvPp2).toBe(252.5);
    expect(record.variance.meanMvPp2).toBe(882.5);
    expect(record.variance.hvOverMv).toBeCloseTo(0.2861, 4);
    expect(record.sumOfSquares.inferential).toBe(false);
    expect(record.sumOfSquares.maxAbsResidualPp).toBeCloseTo((38 - 24) / 4, 4);
    expect(record.sumOfSquares.shares!.model + record.sumOfSquares.shares!.harness +
      record.sumOfSquares.shares!.interaction).toBeCloseTo(1, 3);
    expect(record.reversals.count).toBe(0);
    expect(record.reversals.total).toBe(1);
    expect(record.reversals.ties).toBe(0);
    expect(record.reversals.comparisons[0]).toMatchObject({
      models: ['flash', 'pro'],
      harnesses: ['none', 'pack'],
      reversed: false,
      tie: false,
      firstSign: 1,
      secondSign: 1,
    });
    expect(record.recovery.ks).toEqual([...RECOVERY_KS]);
    const flashPack = record.recovery.cells.find((cell) => cell.model === 'flash' && cell.harness === 'pack')!;
    expect(flashPack.anomalyEpisodes).toBe(10);
    expect(flashPack.perK['1']!.rate).toBeCloseTo(0.8, 6);
    expect(flashPack.perK['1']!.low).toBeLessThan(0.8);
    expect(factorialLines(record)[0]).toContain('hv/mv=0.2861x');
    expect(factorialLines(record)[0]).toContain('shares=model:');
    expect(factorialLines(record)[1]).toContain('rr flash/none');
  });

  it('counts a ranking reversal and keeps ties out of the reversal count', () => {
    const reversed = baseInput();
    setCells(reversed, [
      { model: 'a', harness: 'h1', wins: 80, n: 100 },
      { model: 'b', harness: 'h1', wins: 60, n: 100 },
      { model: 'a', harness: 'h2', wins: 40, n: 100 },
      { model: 'b', harness: 'h2', wins: 70, n: 100 },
    ]);
    const record = buildFactorialMatrix(reversed);
    expect(record.reversals.count).toBe(1);
    expect(record.reversals.comparisons[0]).toMatchObject({ reversed: true, tie: false, firstSign: 1, secondSign: -1 });

    const tied = baseInput();
    setCells(tied, [
      { model: 'a', harness: 'h1', wins: 50, n: 100 },
      { model: 'b', harness: 'h1', wins: 50, n: 100 },
      { model: 'a', harness: 'h2', wins: 60, n: 100 },
      { model: 'b', harness: 'h2', wins: 70, n: 100 },
    ]);
    const tiedRecord = buildFactorialMatrix(tied);
    expect(tiedRecord.reversals.count).toBe(0);
    expect(tiedRecord.reversals.ties).toBe(1);
    expect(tiedRecord.reversals.comparisons[0]).toMatchObject({ reversed: false, tie: true, firstSign: 0, secondSign: -1 });
  });

  it('reports a null ratio when model variance is zero and null shares when every cell is equal', () => {
    const noModelVariance = baseInput();
    setCells(noModelVariance, [
      { model: 'a', harness: 'h1', wins: 50, n: 100 },
      { model: 'b', harness: 'h1', wins: 50, n: 100 },
      { model: 'a', harness: 'h2', wins: 70, n: 100 },
      { model: 'b', harness: 'h2', wins: 70, n: 100 },
    ]);
    const record = buildFactorialMatrix(noModelVariance);
    expect(record.variance.meanMvPp2).toBe(0);
    expect(record.variance.hvOverMv).toBeNull();
    expect(factorialLines(record)[0]).toContain('hv/mv=undefined');

    const flat = baseInput();
    flat.cells = flat.cells.map((cell) => ({ ...cell, wins: 50 }));
    const flatRecord = buildFactorialMatrix(flat);
    expect(flatRecord.sumOfSquares.shares).toBeNull();
    expect(flatRecord.sumOfSquares.totalPp2).toBe(0);
    expect(factorialLines(flatRecord)[0]).toContain('shares=none');
  });

  it('handles zero anomaly episodes with null rates and intervals', () => {
    const input = baseInput();
    input.recovery = input.recovery.map((cell) => ({
      model: cell.model,
      harness: cell.harness,
      anomalyEpisodes: 0,
      recovered: { '1': 0, '3': 0, '5': 0, '10': 0 },
    }));
    const record = buildFactorialMatrix(input);
    expect(record.recovery.cells[0]!.perK['1']).toEqual({ recovered: 0, rate: null, low: null, high: null });
    expect(factorialLines(record)[1]).toContain('k=1:n/a');
  });

  it('rejects every malformed header, source and definition', () => {
    const mutate = (change: (input: FactorialInput) => void): void => {
      const input = baseInput();
      change(input);
      expect(() => buildFactorialMatrix(input)).toThrow(RangeError);
    };
    mutate((input) => { (input as { id: string }).id = ' '; });
    mutate((input) => { (input as { command: string }).command = ''; });
    mutate((input) => { (input as { lane: string }).lane = ''; });
    mutate((input) => { (input as { metric: string }).metric = ''; });
    mutate((input) => { (input as { sources: unknown }).sources = []; });
    mutate((input) => { (input as { sources: unknown }).sources = [{ path: '', kind: 'x', sha256: SHA_A }]; });
    mutate((input) => { (input as { sources: unknown }).sources = [{ path: 'x', kind: '', sha256: SHA_A }]; });
    mutate((input) => { (input as { sources: unknown }).sources = [{ path: 'x', kind: 'y', sha256: 'short' }]; });
    mutate((input) => { (input as { definitions: unknown }).definitions = undefined; });
    mutate((input) => { (input as { definitions: unknown }).definitions = { harness: '', recovery: 'r' }; });
    mutate((input) => { (input as { definitions: unknown }).definitions = { harness: 'h', recovery: '' }; });
  });

  it('rejects malformed cells and non-rectangular or one-level grids', () => {
    const mutate = (cells: unknown): void => {
      const input = baseInput();
      (input as { cells: unknown }).cells = cells;
      expect(() => buildFactorialMatrix(input)).toThrow(RangeError);
    };
    mutate([]);
    mutate([{ model: '', harness: 'h', wins: 1, n: 2 }]);
    mutate([{ model: 'm', harness: '', wins: 1, n: 2 }]);
    mutate([{ model: 'm', harness: 'h', wins: -1, n: 2 }]);
    mutate([{ model: 'm', harness: 'h', wins: 1, n: 0 }]);
    mutate([{ model: 'm', harness: 'h', wins: 3, n: 2 }]);
    mutate([
      { model: 'm', harness: 'h', wins: 1, n: 2 },
      { model: 'm', harness: 'h', wins: 1, n: 2 },
    ]);
    mutate([
      { model: 'a', harness: 'h1', wins: 1, n: 2 },
      { model: 'a', harness: 'h2', wins: 1, n: 2 },
    ]);
    mutate([
      { model: 'a', harness: 'h1', wins: 1, n: 2 },
      { model: 'b', harness: 'h1', wins: 1, n: 2 },
    ]);
    mutate([
      { model: 'a', harness: 'h1', wins: 1, n: 2 },
      { model: 'a', harness: 'h2', wins: 1, n: 2 },
      { model: 'b', harness: 'h1', wins: 1, n: 2 },
    ]);
  });

  it('rejects malformed recovery rows and grids', () => {
    const mutate = (recovery: unknown): void => {
      const input = baseInput();
      (input as { recovery: unknown }).recovery = recovery;
      expect(() => buildFactorialMatrix(input)).toThrow(RangeError);
    };
    mutate([]);
    mutate([{ model: '', harness: 'none', anomalyEpisodes: 1, recovered: { '1': 0, '3': 0, '5': 0, '10': 0 } }]);
    mutate(baseInput().recovery.map((cell) => ({ ...cell, harness: '' })));
    const duplicate = baseInput().recovery.map((cell) => ({ ...cell }));
    mutate([...duplicate, duplicate[0]]);
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, anomalyEpisodes: -1 } : cell));
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, recovered: { '3': 0, '5': 0, '10': 0 } } : cell));
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, recovered: { '1': 99, '3': 0, '5': 0, '10': 0 } } : cell));
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, recovered: { '1': 0, '3': 0, '5': 0, '10': 0, '20': 0 } } : cell));
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, recovered: { '1': 0, '3': 0, '5': 0, '10': 0, '20': 0, '30': 0 } } : cell));
    mutate(baseInput().recovery.slice(1));
    const extra: RecoveryInput[] = [
      ...baseInput().recovery,
      { model: 'extra', harness: 'none', anomalyEpisodes: 1, recovered: { '1': 0, '3': 0, '5': 0, '10': 0 } },
    ];
    mutate(extra);
    mutate(baseInput().recovery.map((cell, index) =>
      index === 0 ? { ...cell, recovered: undefined as unknown as Record<string, number> } : cell));
  });
});

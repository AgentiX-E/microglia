import { describe, expect, it } from 'vitest';
import { noiseFloorLines, noiseFloorOf, noiseFloorSentence, type NoiseReplicate } from '../noise-floor.js';
import type { ArmTask } from '../l4.js';

function tasks(pattern: string): ArmTask[] {
  return [...pattern].map((mark, index) => ({
    id: `t${String(index + 1)}`,
    passedAll: mark === '1',
  }));
}

function replicate(label: string, pattern: string, over: Partial<NoiseReplicate> = {}): NoiseReplicate {
  return { label, tasks: tasks(pattern), ...over };
}

describe('noiseFloorOf', () => {
  it('reduces three draws to pairwise flips, instability and the majority pass rate', () => {
    const reading = noiseFloorOf(
      [
        replicate('a', '11110', { model: 'deepseek/deepseek-flash', sampling: { temperature: 0, seed: 300 } }),
        replicate('b', '11100', { model: 'deepseek/deepseek-flash', sampling: { temperature: 0, seed: 300 } }),
        replicate('c', '11001', { model: 'deepseek/deepseek-flash', sampling: { temperature: 0, seed: 300 } }),
      ],
      { resamples: 200 },
    );
    // Pairwise pairs on 5 tasks: a-b flips t4 (1), a-c flips t3 t4 t5 (3), b-c flips t3 t5 (2).
    expect(reading.replicates).toBe(3);
    expect(reading.tasks).toBe(5);
    expect(reading.pairs.map((pair) => [pair.first, pair.second, pair.flips, pair.lost, pair.gained])).toEqual([
      ['a', 'b', 1, 1, 0],
      ['a', 'c', 3, 2, 1],
      ['b', 'c', 2, 1, 1],
    ]);
    expect(reading.pairs[0]?.deltaPp).toBe(-20);
    expect(reading.pairs[0]?.flipRate).toBeCloseTo(0.2, 10);
    expect(reading.meanFlips).toBeCloseTo(2, 10);
    expect(reading.maxFlips).toBe(3);
    expect(reading.meanFlipRate).toBeCloseTo(2 / 5, 10);
    expect(reading.maxFlipRate).toBeCloseTo(3 / 5, 10);
    expect(reading.meanAbsDeltaPp).toBeCloseTo((20 + 20 + 0) / 3, 10);
    expect(reading.maxAbsDeltaPp).toBe(20);
    expect(reading.unanimousPass).toBe(2);
    expect(reading.unanimousFail).toBe(0);
    expect(reading.splitTasks).toBe(3);
    expect(reading.majorityPassRate).toBeCloseTo(3 / 5, 10);
    expect(reading.sampling).toEqual({ temperature: 0, seed: 300 });
    expect(reading.model).toBe('deepseek/deepseek-flash');
  });

  it('has no majority estimator at an even replicate count and reports absent configuration as null', () => {
    const reading = noiseFloorOf(
      [replicate('a', '110'), replicate('b', '101', { model: '' })],
      { resamples: 100 },
    );
    expect(reading.majorityPassRate).toBeNull();
    expect(reading.sampling).toBeNull();
    expect(reading.model).toBeNull();
    expect(reading.splitTasks).toBe(2);
    expect(reading.unanimousPass).toBe(1);
  });

  it('reports an unestimable resolution for two identical draws without inventing zero', () => {
    const reading = noiseFloorOf(
      [
        replicate('a', '110', { sampling: { temperature: null, seed: 300 } }),
        replicate('b', '110', { sampling: { temperature: null, seed: 300 } }),
      ],
      { resamples: 50 },
    );
    expect(reading.meanFlips).toBe(0);
    expect(reading.maxFlips).toBe(0);
    expect(Number.isFinite(reading.pairs[0]?.detectablePp)).toBe(false);
    expect(reading.splitTasks).toBe(0);
    expect(reading.unanimousPass).toBe(2);
    expect(reading.unanimousFail).toBe(1);
    expect(noiseFloorLines(reading)[0]).toContain('mde=infpp');
  });

  it('uses the committed seed and resample defaults when no options are given', () => {
    const reading = noiseFloorOf([replicate('a', '110'), replicate('b', '101')]);
    expect(reading.meanFlips).toBe(2);
    expect(reading.pairs[0]?.paired).toBe(3);
  });

  it('refuses fewer than two draws', () => {
    expect(() => noiseFloorOf([replicate('a', '11')])).toThrow('at least two replicates');
  });

  it('refuses empty, duplicated or mismatched task sets', () => {
    expect(() => noiseFloorOf([replicate('a', ''), replicate('b', '1')])).toThrow("scored no tasks");
    expect(() =>
      noiseFloorOf([
        { label: 'a', tasks: [{ id: 't1', passedAll: true }, { id: 't1', passedAll: false }] },
        replicate('b', '11'),
      ]),
    ).toThrow("carries task 't1' twice");
    expect(() =>
      noiseFloorOf([
        { label: 'a', tasks: [{ id: 't1', passedAll: true }] },
        { label: 'b', tasks: [{ id: 't2', passedAll: true }] },
      ]),
    ).toThrow('did not score the same tasks');
  });

  it('refuses duplicate labels and draws from different configurations', () => {
    expect(() => noiseFloorOf([replicate('a', '11'), replicate('a', '11')])).toThrow(
      'labels must be distinct',
    );
    expect(() =>
      noiseFloorOf([
        replicate('a', '11', { model: 'one' }),
        replicate('b', '11', { model: 'two' }),
      ]),
    ).toThrow('different models');
    expect(() =>
      noiseFloorOf([
        replicate('a', '11'),
        replicate('b', '11', { model: 'two' }),
      ]),
    ).toThrow('unstated, two');
    expect(() =>
      noiseFloorOf([
        replicate('a', '11', { sampling: { temperature: 0, seed: 300 } }),
        replicate('b', '11', { sampling: { temperature: null, seed: 300 } }),
      ]),
    ).toThrow('different sampling configurations');
    expect(() =>
      noiseFloorOf([
        replicate('a', '11', { sampling: { temperature: 0, seed: 300 } }),
        replicate('b', '11', { sampling: { temperature: 0, seed: 301 } }),
      ]),
    ).toThrow('different sampling configurations');
    expect(() =>
      noiseFloorOf([
        replicate('a', '11', { sampling: { temperature: 0, seed: 300 } }),
        replicate('b', '11'),
      ]),
    ).toThrow('different sampling configurations');
  });
});

describe('noiseFloorLines and noiseFloorSentence', () => {
  it('prints one line per pair and a sentence that names the sampling and majority', () => {
    const reading = noiseFloorOf(
      [
        replicate('replicate-1', '110', { sampling: { temperature: 0.5, seed: 7 } }),
        replicate('replicate-2', '101', { sampling: { temperature: 0.5, seed: 7 } }),
        replicate('replicate-3', '101', { sampling: { temperature: 0.5, seed: 7 } }),
      ],
      { resamples: 100 },
    );
    expect(noiseFloorLines(reading)).toHaveLength(3);
    expect(noiseFloorLines(reading)[0]).toContain('replicate-1 vs replicate-2');
    expect(noiseFloorLines(reading)[0]).toContain('flips=2/3');
    const sentence = noiseFloorSentence(reading);
    expect(sentence).toContain('3 draws x 3 task(s) at temperature=0.5');
    expect(sentence).toContain('majority pass');
  });

  it('names provider-default when the sampling block is absent or its temperature is null, and n/a for even draws', () => {
    const unset = noiseFloorOf(
      [replicate('a', '10'), replicate('b', '10')],
      { resamples: 50 },
    );
    expect(noiseFloorSentence(unset)).toContain('temperature=provider-default');
    expect(noiseFloorSentence(unset)).toContain('majority n/a (even replicates)');
    const pinnedNull = noiseFloorOf(
      [
        replicate('a', '10', { sampling: { temperature: null, seed: 1 } }),
        replicate('b', '10', { sampling: { temperature: null, seed: 1 } }),
      ],
      { resamples: 50 },
    );
    expect(noiseFloorSentence(pinnedNull)).toContain('temperature=provider-default');
  });
});

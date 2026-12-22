import { describe, expect, it } from 'vitest';
import { createBudgetedEmbedder } from '../memory-lane-embedder.js';

function meterOf(tokens: number): () => { model: string; calls: number; inputs: number; tokens: number } {
  return () => ({ model: 'embedding-3', calls: 1, inputs: 1, tokens });
}

describe('the budgeted memory-lane embedder', () => {
  it('meters usage as deltas from the reading taken at creation', async () => {
    let tokens = 100;
    let calls = 1;
    let inputs = 1;
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: (texts) => {
        tokens += texts.length * 10;
        calls += 1;
        inputs += texts.length;
        return Promise.resolve(texts.map((_, index) => [index, 1]));
      },
      meter: () => ({ model: 'embedding-3', calls, inputs, tokens }),
    });
    expect(budgeted.embedder.model).toBe('embedding-3');
    await expect(budgeted.embedder.embed(['a', 'b'])).resolves.toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(budgeted.usage()).toEqual({ model: 'embedding-3', calls: 1, inputs: 2, tokens: 20 });
  });

  it('returns empty output for an empty batch without calling the provider', async () => {
    let called = 0;
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: () => {
        called += 1;
        return Promise.resolve([]);
      },
      meter: meterOf(0),
    });
    await expect(budgeted.embedder.embed([])).resolves.toEqual([]);
    expect(called).toBe(0);
  });

  it('refuses a batch whose character bound would cross the ceiling', async () => {
    let called = 0;
    let tokens = 0;
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: () => {
        called += 1;
        return Promise.resolve([[1]]);
      },
      meter: () => ({ model: 'embedding-3', calls: called, inputs: 0, tokens }),
      ceilingCny: 0.001,
    });
    // 10,000 characters bound at CNY 0.5/M = CNY 0.005, above the 0.001 ceiling.
    await expect(budgeted.embedder.embed(['x'.repeat(10_000)])).rejects.toThrow(
      'embedding ceiling CNY 0.001 would be exceeded by a 1-input batch',
    );
    expect(called).toBe(0);
    await expect(budgeted.embedder.embed(['short'])).resolves.toEqual([[1]]);
    expect(called).toBe(1);
    // The spend reported by the meter after the first call now counts against the ceiling too.
    tokens = 40_000;
    await expect(budgeted.embedder.embed(['short'])).rejects.toThrow('would be exceeded');
  });

  it('uses the default ceiling and refuses a non-positive ceiling', async () => {
    const defaulted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: (texts) => Promise.resolve(texts.map(() => [1])),
      meter: meterOf(0),
    });
    await expect(defaulted.embedder.embed(['tiny'])).resolves.toEqual([[1]]);
    expect(() =>
      createBudgetedEmbedder({
        model: 'embedding-3',
        embed: () => Promise.resolve([]),
        meter: meterOf(0),
        ceilingCny: 0,
      }),
    ).toThrow('embedding ceiling must be a positive number');
    expect(() =>
      createBudgetedEmbedder({
        model: 'embedding-3',
        embed: () => Promise.resolve([]),
        meter: meterOf(0),
        ceilingCny: Number.NaN,
      }),
    ).toThrow('embedding ceiling must be a positive number');
  });
});

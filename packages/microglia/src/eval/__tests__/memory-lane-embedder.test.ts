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
    await expect(budgeted.embedder.embed(['fresh'])).rejects.toThrow('would be exceeded');
  });

  it('caches by text across calls and charges only the provider-bound inputs', async () => {
    let tokens = 0;
    let calls = 0;
    const seen: string[][] = [];
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: (texts) => {
        calls += 1;
        seen.push([...texts]);
        tokens += texts.length * 10;
        return Promise.resolve(texts.map((text) => [text.length]));
      },
      meter: () => ({ model: 'embedding-3', calls, inputs: calls * 10, tokens }),
      ceilingCny: 0.001,
    });
    // 'b' repeats inside the batch and 'a' repeats across calls: the provider sees each once.
    await expect(budgeted.embedder.embed(['a', 'b', 'b'])).resolves.toEqual([[1], [1], [1]]);
    await expect(budgeted.embedder.embed(['a', 'c'])).resolves.toEqual([[1], [1]]);
    expect(seen).toEqual([['a', 'b'], ['c']]);
    expect(budgeted.usage()).toMatchObject({ calls: 2, inputs: 20, tokens: 30 });
    // Cached texts do not count against the ceiling even though the bound alone would exceed it.
    const huge = 'x'.repeat(10_000);
    await expect(budgeted.embedder.embed([huge])).rejects.toThrow('embedding ceiling CNY 0.001');
    await expect(budgeted.embedder.embed([huge])).rejects.toThrow('embedding ceiling CNY 0.001');
  });

  it('refuses a provider reply whose vector count does not match the batch', async () => {
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: () => Promise.resolve([[1]]),
      meter: meterOf(0),
    });
    await expect(budgeted.embedder.embed(['a', 'b'])).rejects.toThrow(
      'embedding provider returned 1 vectors for 2 inputs',
    );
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
  it('serializes concurrent cache misses so one text is bought once', async () => {
    let calls = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const budgeted = createBudgetedEmbedder({
      model: 'embedding-3',
      embed: async (texts) => {
        calls += 1;
        await gate;
        return texts.map((text) => [text.length]);
      },
      meter: meterOf(0),
    });
    const first = budgeted.embedder.embed(['same']);
    const second = budgeted.embedder.embed(['same']);
    release?.();
    await expect(Promise.all([first, second])).resolves.toEqual([[[4]], [[4]]]);
    expect(calls).toBe(1);
  });
});

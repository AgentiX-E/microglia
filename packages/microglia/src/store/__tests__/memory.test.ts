/**
 * `MemoryStore`, held to the port's contract.
 *
 * The suite is shared with the JSONL adapter, so a divergence between the two is a failing test rather
 * than a difference a reader has to notice.
 */
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../memory.js';
import { runConformance } from './conformance.js';

runConformance({ name: 'MemoryStore', make: async () => new MemoryStore() });

describe('MemoryStore specifics', () => {
  it('answers from a copy of the tables it was given, not from a live view', async () => {
    const store = new MemoryStore();
    await store.put('dataset', 'ds_1', { id: 'ds_1' });
    const before = await store.get<{ id: string }>('dataset', 'ds_1');
    await store.put('dataset', 'ds_1', { id: 'ds_2' });
    expect(before).toEqual({ id: 'ds_1' });
  });

  it('keeps two tables apart even when the keys collide', async () => {
    const store = new MemoryStore();
    await store.put('dataset', 'same', { table: 'dataset' });
    await store.put('run', 'same', { table: 'run' });
    expect(await store.get('dataset', 'same')).toEqual({ table: 'dataset' });
    expect(await store.get('run', 'same')).toEqual({ table: 'run' });
  });
});

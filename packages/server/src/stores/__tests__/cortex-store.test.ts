/**
 * The cortex control-plane adapter, over a `Storage`.
 *
 * The storage is shared with the journal's suite (`memory/__tests__/cortex-stand-in.ts`) because R306 gave
 * the structural contract a second reader. Two copies of a foreign contract's behaviour, drifting apart in
 * two test files, is the defect R303 and R304 already paid for; its header says what it is and is not.
 *
 * `InMemoryCortexStorage` is a stand-in for the *driver*, not for the adapter under test: every line of
 * `CortexStore` runs against an object with real state, and the forty conformance cases are the ones the
 * other five stores pass. The `cortex` workflow runs the projection against the real build; when cortex
 * publishes, this suite moves there and the stand-in is deleted.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '@agentix-e/microglia';
import type { ControlPlaneStore } from '@agentix-e/microglia/store';
import { runConformance, eventOf } from '../../../../microglia/src/store/__tests__/conformance.js';
import { InMemoryCortexStorage } from '../../../../microglia/src/eval/in-memory-cortex-storage.js';
import { cortexStore } from '../cortex.js';

/**
 * The storage this file runs against is shared with the journal's suite (`memory/__tests__`), because R306
 * gave the contract a second reader: two copies of a foreign contract's behaviour, drifting apart in two
 * test files, is the defect R303 and R304 already paid for. Its own header says what it is and is not.
 */
runConformance({
  name: 'cortex (its Storage)',
  make: async () => cortexStore(new InMemoryCortexStorage()),
});

describe('cortex: the mapping', () => {
  it('keeps a key that is not a valid cortex tag, and returns it with the value', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    // The composite key carries a separator that no tag filter can see: the row's identity lives in the
    // envelope, and the table name travels as a tag.
    await store.put('run', 'run_1', { arm: 'baseline' });
    const rows = await store.query<{ arm: string }>('run');
    expect(rows).toEqual([{ key: 'run_1', value: { arm: 'baseline' } }]);
  });

  it('orders a listing itself, because the storage does not promise an order', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    for (const key of ['b', 'a', 'c']) await store.put('run', key, { key });
    expect((await store.query('run')).map((row) => row.key)).toEqual(['a', 'b', 'c']);
    expect((await store.query('run', { offset: 1, limit: 1 })).map((row) => row.key)).toEqual(['b']);
  });

  it('pages after the prefix filter rather than instead of it', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    await store.put('run', 'x_1', { n: 1 });
    await store.put('run', 'r_1', { n: 2 });
    await store.put('run', 'r_2', { n: 3 });
    expect((await store.query('run', { keyPrefix: 'r_', limit: 1 })).map((row) => row.key)).toEqual(['r_1']);
  });

  it('names the log head, and refuses to append onto a head whose event is gone', async () => {
    const storage = new InMemoryCortexStorage();
    const store = cortexStore(storage);
    await store.appendEvent(eventOf(1));
    // A store edited under the adapter — a hand fix, a restore of half a backup — leaves a head that
    // names an event nobody kept. Silence would mean the next append overwrites history.
    await storage.del('control_events', 'ev:000000000001');
    // Two different failures live one branch apart: a retry (the same event, stored twice) is a no-op,
    // and a lost row is corruption. They need different messages because they need different remedies.
    await expect(store.appendEvent(eventOf(1))).rejects.toThrow(/the log has none/);
  });

  it('joins a nested transaction rather than opening a second one', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    await store.transaction(async (outer) => {
      await outer.put('dataset', 'ds_1', { id: 'ds_1' });
      await store.transaction(async (inner) => {
        expect(await inner.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
      });
    });
    expect(await store.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
  });

  it('carries tags through the transaction handle', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    await store.transaction(async (tx) => {
      await tx.put('run', 'r_1', { n: 1 }, { tags: ['baseline'] });
    });
    expect((await store.query('run', { tags: ['baseline'] })).map((row) => row.key)).toEqual(['r_1']);
  });

  it('appends inside an open transaction rather than opening a second one', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    await store.transaction(async () => {
      // The public `appendEvent` sees a transaction already open and joins it; a second
      // `storage.transaction` here would either nest on an engine that cannot nest or lose the writes
      // when the outer one rolled back.
      await store.appendEvent(eventOf(1));
    });
    expect((await store.listEvents()).map((event) => event.seq)).toEqual([1]);
  });

  it('leaves the storage open on close, because the host keeps its memories there', async () => {
    const storage = new InMemoryCortexStorage();
    const store = cortexStore(storage);
    await store.close();
    expect(storage.closed).toBe(false);
    await expect(store.get('run', 'x')).rejects.toThrow(MicrogliaError);
  });

  it('refuses a value JSON cannot carry', async () => {
    const store: ControlPlaneStore = cortexStore(new InMemoryCortexStorage());
    await expect(store.put('run', 'x', undefined)).rejects.toThrow(/undefined/);
    expect(await store.get('run', 'x')).toBeUndefined();
  });

  it('treats a table nobody wrote as an empty one, since the storage has no schema', async () => {
    const store = cortexStore(new InMemoryCortexStorage());
    expect(await store.query('never-written')).toEqual([]);
    expect(await store.listEvents()).toEqual([]);
  });
});

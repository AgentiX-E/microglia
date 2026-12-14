/**
 * The cortex adapter, over a `Storage`.
 *
 * ## What the storage below is, and is not
 *
 * `@agentix-e/cortex-*` is not on npm, so the dependency this adapter targets cannot be installed here.
 * The class below implements cortex's documented `Storage` — `put`/`get`/`del`/`query` with tags, a key
 * prefix and a page, plus `transaction` and `close` — and is a stand-in for the *driver*, not for the
 * adapter under test: every line of `CortexStore` runs, against a real object with real state, and the
 * forty conformance cases are the same ones the other five adapters pass.
 *
 * Two properties are deliberately unlike a real engine, because they are the ones the adapter must not
 * depend on. `query` returns rows in insertion order rather than sorted, and `transaction` may hand the
 * callback any object with the three writes. An adapter that quietly relied on either would pass here
 * only if this file stopped being honest.
 *
 * The `cortex` workflow (`scripts/cortex-conformance.mjs`) runs the projection adapter against the real
 * cortex build; when cortex publishes, this suite moves there and this class is deleted.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '@agentix-e/microglia';
import type { ControlPlaneStore } from '@agentix-e/microglia/store';
import { runConformance, eventOf } from '../../../../microglia/src/store/__tests__/conformance.js';
import {
  cortexStore,
  type CortexPutOptions,
  type CortexQueryPredicate,
  type CortexStorage,
  type CortexTransaction,
} from '../cortex.js';

type Row = { value: unknown; tags: string[] };

class StandInStorage implements CortexStorage {
  public readonly tables = new Map<string, Map<string, Row>>();
  public closed = false;

  private table(name: string): Map<string, Row> {
    let rows = this.tables.get(name);
    if (rows === undefined) {
      rows = new Map();
      this.tables.set(name, rows);
    }
    return rows;
  }

  public put(table: string, key: string, value: unknown, opts?: CortexPutOptions): Promise<void> {
    this.table(table).set(key, { value, tags: opts?.tags ?? [] });
    return Promise.resolve();
  }

  public get<T>(table: string, key: string): Promise<T | undefined> {
    return Promise.resolve(this.tables.get(table)?.get(key)?.value as T | undefined);
  }

  public del(table: string, key: string): Promise<void> {
    this.tables.get(table)?.delete(key);
    return Promise.resolve();
  }

  /** Insertion order, deliberately: `Storage.query` promises no order, so the adapter must impose one. */
  public query<T>(table: string, predicate?: CortexQueryPredicate): Promise<T[]> {
    const required = predicate?.tags ?? [];
    const prefix = predicate?.keyPrefix;
    const rows = [...(this.tables.get(table)?.entries() ?? [])]
      .filter(([key]) => prefix === undefined || key.startsWith(prefix))
      .filter(([, row]) => required.every((tag) => row.tags.includes(tag)))
      .map(([, row]) => row.value as T);
    const from = predicate?.offset ?? 0;
    const page = predicate?.limit === undefined ? rows.slice(from) : rows.slice(from, from + predicate.limit);
    return Promise.resolve(page);
  }

  public async transaction<T>(fn: (tx: CortexTransaction) => Promise<T>): Promise<T> {
    const snapshot = new Map(
      [...this.tables].map(([name, rows]) => [name, new Map([...rows].map(([key, row]) => [key, { ...row }]))]),
    );
    try {
      return await fn(this);
    } catch (error) {
      this.tables.clear();
      for (const [name, rows] of snapshot) this.tables.set(name, rows);
      throw error;
    }
  }

  public close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

runConformance({
  name: 'cortex (its Storage)',
  make: async () => cortexStore(new StandInStorage()),
});

describe('cortex: the mapping', () => {
  it('keeps a key that is not a valid cortex tag, and returns it with the value', async () => {
    const store = cortexStore(new StandInStorage());
    // The composite key carries a separator that no tag filter can see: the row's identity lives in the
    // envelope, and the table name travels as a tag.
    await store.put('run', 'run_1', { arm: 'baseline' });
    const rows = await store.query<{ arm: string }>('run');
    expect(rows).toEqual([{ key: 'run_1', value: { arm: 'baseline' } }]);
  });

  it('orders a listing itself, because the storage does not promise an order', async () => {
    const store = cortexStore(new StandInStorage());
    for (const key of ['b', 'a', 'c']) await store.put('run', key, { key });
    expect((await store.query('run')).map((row) => row.key)).toEqual(['a', 'b', 'c']);
    expect((await store.query('run', { offset: 1, limit: 1 })).map((row) => row.key)).toEqual(['b']);
  });

  it('pages after the prefix filter rather than instead of it', async () => {
    const store = cortexStore(new StandInStorage());
    await store.put('run', 'x_1', { n: 1 });
    await store.put('run', 'r_1', { n: 2 });
    await store.put('run', 'r_2', { n: 3 });
    expect((await store.query('run', { keyPrefix: 'r_', limit: 1 })).map((row) => row.key)).toEqual(['r_1']);
  });

  it('names the log head, and refuses to append onto a head whose event is gone', async () => {
    const storage = new StandInStorage();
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
    const store = cortexStore(new StandInStorage());
    await store.transaction(async (outer) => {
      await outer.put('dataset', 'ds_1', { id: 'ds_1' });
      await store.transaction(async (inner) => {
        expect(await inner.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
      });
    });
    expect(await store.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
  });

  it('carries tags through the transaction handle', async () => {
    const store = cortexStore(new StandInStorage());
    await store.transaction(async (tx) => {
      await tx.put('run', 'r_1', { n: 1 }, { tags: ['baseline'] });
    });
    expect((await store.query('run', { tags: ['baseline'] })).map((row) => row.key)).toEqual(['r_1']);
  });

  it('appends inside an open transaction rather than opening a second one', async () => {
    const store = cortexStore(new StandInStorage());
    await store.transaction(async () => {
      // The public `appendEvent` sees a transaction already open and joins it; a second
      // `storage.transaction` here would either nest on an engine that cannot nest or lose the writes
      // when the outer one rolled back.
      await store.appendEvent(eventOf(1));
    });
    expect((await store.listEvents()).map((event) => event.seq)).toEqual([1]);
  });

  it('leaves the storage open on close, because the host keeps its memories there', async () => {
    const storage = new StandInStorage();
    const store = cortexStore(storage);
    await store.close();
    expect(storage.closed).toBe(false);
    await expect(store.get('run', 'x')).rejects.toThrow(MicrogliaError);
  });

  it('refuses a value JSON cannot carry', async () => {
    const store: ControlPlaneStore = cortexStore(new StandInStorage());
    await expect(store.put('run', 'x', undefined)).rejects.toThrow(/undefined/);
    expect(await store.get('run', 'x')).toBeUndefined();
  });

  it('treats a table nobody wrote as an empty one, since the storage has no schema', async () => {
    const store = cortexStore(new StandInStorage());
    expect(await store.query('never-written')).toEqual([]);
    expect(await store.listEvents()).toEqual([]);
  });
});

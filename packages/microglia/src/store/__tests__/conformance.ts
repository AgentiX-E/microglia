/**
 * One conformance suite, run against every adapter.
 *
 * An adapter that passes its own tests proves that it does what it does; a shared suite proves that two
 * adapters do the *same* thing, which is the property the control plane depends on when it lets a host
 * choose a store. The suite is a plain exported function rather than a `*.test.ts` file so that each
 * adapter gets its own test file — and so this file is not collected as a suite with zero adapters.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../../protocol/index.js';
import type { ControlPlaneStore, StoreEvent } from '../port.js';

export type StoreFactory = {
  readonly name: string;
  readonly make: () => Promise<ControlPlaneStore>;
};

/** A well-formed envelope. `seq` and `topic` are the two fields the sequence rules read. */
export function eventOf(seq: number, over: Partial<StoreEvent> = {}): StoreEvent {
  return {
    seq,
    at: 1_760_000_000_000 + seq,
    topic: 'dataset.create',
    payload: { kind: 'dataset.create', datasetId: `ds_${seq}` },
    outcome: { datasetId: `ds_${seq}` },
    stateHash: `state-${seq}`,
    effectHash: `effects-${seq}`,
    ...over,
  };
}

export function runConformance(factory: StoreFactory): void {
  describe(`${factory.name}: rows`, () => {
    it('round-trips a value, and answers `undefined` for a key nobody wrote', async () => {
      const store = await factory.make();
      await store.put('dataset', 'ds_1', { id: 'ds_1', caseCount: 10 });
      expect(await store.get('dataset', 'ds_1')).toEqual({ id: 'ds_1', caseCount: 10 });
      expect(await store.get('dataset', 'ds_2')).toBeUndefined();
      expect(await store.get('nowhere', 'ds_1')).toBeUndefined();
      await store.close();
    });

    it('replaces on a second put rather than merging keys', async () => {
      const store = await factory.make();
      await store.put('dataset', 'ds_1', { a: 1, b: 2 });
      await store.put('dataset', 'ds_1', { a: 3 });
      expect(await store.get('dataset', 'ds_1')).toEqual({ a: 3 });
      await store.close();
    });

    it('deletes, and treats a delete of nothing as done', async () => {
      const store = await factory.make();
      await store.put('pointer', 'live', { promptId: 'p_1' });
      await store.del('pointer', 'live');
      expect(await store.get('pointer', 'live')).toBeUndefined();
      await store.del('pointer', 'live');
      expect(await store.query('pointer')).toEqual([]);
      await store.close();
    });
  });

  describe(`${factory.name}: listings`, () => {
    it('lists by key prefix, sorted, and never by insertion order', async () => {
      const store = await factory.make();
      await store.put('run', 'r_b', { n: 2 });
      await store.put('run', 'r_a', { n: 1 });
      await store.put('run', 'other', { n: 3 });
      const rows = await store.query<{ n: number }>('run', { keyPrefix: 'r_' });
      expect(rows).toEqual([
        { key: 'r_a', value: { n: 1 } },
        { key: 'r_b', value: { n: 2 } },
      ]);
      await store.close();
    });

    it('selects on tags conjunctively', async () => {
      const store = await factory.make();
      await store.put('run', 'r_1', { arm: 'baseline' }, { tags: ['run', 'baseline'] });
      await store.put('run', 'r_2', { arm: 'candidate' }, { tags: ['run', 'candidate'] });
      expect((await store.query('run', { tags: ['run', 'candidate'] })).map((row) => row.key)).toEqual(['r_2']);
      expect((await store.query('run', { tags: ['run', 'neither'] })).map((row) => row.key)).toEqual([]);
      await store.close();
    });

    it('answers an empty list for a table nobody has written', async () => {
      const store = await factory.make();
      expect(await store.query('never-written')).toEqual([]);
      expect(await store.query('never-written', { keyPrefix: 'x', tags: ['x'] })).toEqual([]);
      await store.close();
    });

    it('applies offset before limit, so a page is dense', async () => {
      const store = await factory.make();
      for (const key of ['a', 'b', 'c', 'd']) await store.put('k', key, { key });
      expect((await store.query('k', { offset: 1, limit: 2 })).map((row) => row.key)).toEqual(['b', 'c']);
      expect((await store.query('k', { offset: 3 })).map((row) => row.key)).toEqual(['d']);
      expect((await store.query('k', { offset: 9 })).map((row) => row.key)).toEqual([]);
      expect(await store.query('k', { limit: 0 })).toEqual([]);
      await store.close();
    });
  });

  describe(`${factory.name}: the log`, () => {
    it('accepts a contiguous sequence and lists it in order', async () => {
      const store = await factory.make();
      await store.appendEvent(eventOf(1));
      await store.appendEvent(eventOf(2));
      expect((await store.listEvents()).map((event) => event.seq)).toEqual([1, 2]);
      await store.close();
    });

    it('refuses the first event at any seq but 1', async () => {
      const store = await factory.make();
      await expect(store.appendEvent(eventOf(2))).rejects.toThrow(/not 1/);
      await store.close();
    });

    it('refuses a gap, because a gap is a write that was lost', async () => {
      const store = await factory.make();
      await store.appendEvent(eventOf(1));
      await expect(store.appendEvent(eventOf(3))).rejects.toThrow(/gap/);
      await store.close();
    });

    it('accepts an identical duplicate as a retry and stores one copy', async () => {
      const store = await factory.make();
      await store.appendEvent(eventOf(1));
      await store.appendEvent(eventOf(1));
      expect(await store.listEvents()).toHaveLength(1);
      await store.close();
    });

    it('refuses a duplicate that differs, because that is not a retry', async () => {
      const store = await factory.make();
      await store.appendEvent(eventOf(1));
      await expect(store.appendEvent(eventOf(1, { stateHash: 'other' }))).rejects.toThrow(
        /already appended with different content/,
      );
      await store.close();
    });

    it('filters by `since` and by topic, and caps with `limit`', async () => {
      const store = await factory.make();
      await store.appendEvent(eventOf(1));
      await store.appendEvent(eventOf(2));
      await store.appendEvent(eventOf(3, { topic: 'gate.evaluate' }));
      expect((await store.listEvents({ since: 2 })).map((event) => event.seq)).toEqual([2, 3]);
      expect((await store.listEvents({ topic: 'gate.evaluate' })).map((event) => event.seq)).toEqual([3]);
      expect((await store.listEvents({ limit: 1 })).map((event) => event.seq)).toEqual([1]);
      await store.close();
    });
  });

  describe(`${factory.name}: transactions`, () => {
    it('commits every write the callback made, including the event', async () => {
      const store = await factory.make();
      await store.transaction(async (tx) => {
        await tx.put('dataset', 'ds_1', { id: 'ds_1' });
        await tx.del('dataset', 'ds_0');
        await tx.appendEvent(eventOf(1));
        // A read inside the transaction sees its own writes, or a command could not decide twice.
        expect(await tx.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
      });
      expect(await store.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
      expect(await store.listEvents()).toHaveLength(1);
      await store.close();
    });

    it('rolls back rows and events when the callback throws', async () => {
      const store = await factory.make();
      await store.put('dataset', 'ds_keep', { id: 'ds_keep' });
      await expect(
        store.transaction(async (tx) => {
          await tx.put('dataset', 'ds_gone', { id: 'ds_gone' });
          await tx.appendEvent(eventOf(1));
          throw new Error('half a command');
        }),
      ).rejects.toThrow('half a command');
      expect(await store.get('dataset', 'ds_gone')).toBeUndefined();
      expect(await store.get('dataset', 'ds_keep')).toEqual({ id: 'ds_keep' });
      expect(await store.listEvents()).toEqual([]);
      await store.close();
    });
  });

  describe(`${factory.name}: lifetime`, () => {
    it('refuses work after close, by name rather than by failing obscurely', async () => {
      const store = await factory.make();
      await store.close();
      await expect(store.get('dataset', 'x')).rejects.toThrow(MicrogliaError);
      await expect(store.put('dataset', 'x', {})).rejects.toThrow(/closed/);
      await expect(store.del('dataset', 'x')).rejects.toThrow(/closed/);
      await expect(store.query('dataset')).rejects.toThrow(/closed/);
      await expect(store.appendEvent(eventOf(1))).rejects.toThrow(/closed/);
      await expect(store.listEvents()).rejects.toThrow(/closed/);
      await expect(store.transaction(async () => 1)).rejects.toThrow(/closed/);
    });
  });
}

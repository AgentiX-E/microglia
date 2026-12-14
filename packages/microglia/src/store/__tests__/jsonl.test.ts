/**
 * `JsonlStore`, held to the same contract as the in-memory adapter, plus the two things it can do that
 * the in-memory one cannot: survive a restart, and refuse a log that was damaged.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../../protocol/index.js';
import { JsonlStore, type LineSink } from '../jsonl.js';
import { eventOf, runConformance } from './conformance.js';

type MemorySink = LineSink & { readonly lines: string[] };

function memorySink(initial: readonly string[] = []): MemorySink {
  const lines = [...initial];
  return {
    lines,
    append: (line: string) => {
      lines.push(line);
      return Promise.resolve();
    },
    read: () => Promise.resolve([...lines]),
  };
}

runConformance({ name: 'JsonlStore', make: async () => JsonlStore.open(memorySink()) });

describe('JsonlStore: the line format', () => {
  it('writes one JSON object per line, and reads its own writing back', async () => {
    const sink = memorySink();
    const store = await JsonlStore.open(sink);
    await store.put('dataset', 'ds_1', { id: 'ds_1' }, { tags: ['dataset'] });
    await store.appendEvent(eventOf(1));
    expect(JSON.parse(sink.lines[0] as string)).toEqual({
      v: 1,
      t: 'put',
      table: 'dataset',
      key: 'ds_1',
      value: { id: 'ds_1' },
      tags: ['dataset'],
    });
    expect(JSON.parse(sink.lines[1] as string)).toMatchObject({ v: 1, t: 'event', event: { seq: 1 } });
    await store.close();
  });

  it('writes a transaction as event lines first, then rows', async () => {
    const sink = memorySink();
    const store = await JsonlStore.open(sink);
    await store.transaction(async (tx) => {
      await tx.put('dataset', 'ds_1', { id: 'ds_1' });
      await tx.appendEvent(eventOf(1));
    });
    const kinds = sink.lines.map((line) => (JSON.parse(line) as { t: string }).t);
    expect(kinds).toEqual(['event', 'put']);
    await store.close();
  });

  it('rebuilds rows and events from the log alone: a restart changes nothing', async () => {
    const sink = memorySink();
    const first = await JsonlStore.open(sink);
    await first.put('dataset', 'ds_1', { id: 'ds_1', caseCount: 4 });
    await first.appendEvent(eventOf(1));
    await first.del('missing', 'nothing');
    await first.close();

    const second = await JsonlStore.open(sink);
    expect(await second.get('dataset', 'ds_1')).toEqual({ id: 'ds_1', caseCount: 4 });
    expect((await second.listEvents()).map((event) => event.seq)).toEqual([1]);
    await second.close();
  });

  it('refuses a line that is not JSON, naming the line', async () => {
    const sink = memorySink(['{"v":1,"t":"del","table":"a","key":"b"}', 'not json']);
    await expect(JsonlStore.open(sink)).rejects.toThrow(/line 2 is not JSON/);
  });

  it('refuses a line whose record kind or version it does not know', async () => {
    await expect(JsonlStore.open(memorySink(['{"v":10,"t":"event"}']))).rejects.toThrow(MicrogliaError);
    await expect(JsonlStore.open(memorySink(['{"v":1,"t":"upsert"}']))).rejects.toThrow(
      /not a known record/,
    );
  });

  it('refuses a log whose events have a gap, rather than serving a state it cannot justify', async () => {
    await expect(
      JsonlStore.open(memorySink([JSON.stringify({ v: 1, t: 'event', event: eventOf(1) }), JSON.stringify({ v: 1, t: 'event', event: eventOf(3) })])),
    ).rejects.toThrow(/gap/);
  });

  it('leaves memory untouched when the sink refuses a write', async () => {
    let refuse = false;
    const store = await JsonlStore.open({
      append: () => (refuse ? Promise.reject(new Error('disk full')) : Promise.resolve()),
      read: () => Promise.resolve([]),
    });
    await store.put('dataset', 'ds_1', { id: 'ds_1' });
    refuse = true;
    await expect(store.put('dataset', 'ds_2', { id: 'ds_2' })).rejects.toThrow('disk full');
    expect(await store.get('dataset', 'ds_2')).toBeUndefined();
    expect(await store.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
    await store.close();
  });

  it('restores memory when a transaction fails while flushing', async () => {
    let budget = 1;
    const store = await JsonlStore.open({
      append: () =>
        budget-- > 0 ? Promise.resolve() : Promise.reject(new Error('disk full mid-batch')),
      read: () => Promise.resolve([]),
    });
    await expect(
      store.transaction(async (tx) => {
        await tx.appendEvent(eventOf(1));
        await tx.put('dataset', 'ds_1', { id: 'ds_1' });
      }),
    ).rejects.toThrow('disk full mid-batch');
    expect(await store.get('dataset', 'ds_1')).toBeUndefined();
    expect(await store.listEvents()).toEqual([]);
    await store.close();
  });
});

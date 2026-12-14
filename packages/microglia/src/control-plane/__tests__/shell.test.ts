/**
 * The shell: one command, one transaction, and a queue that a failure cannot poison.
 *
 * Three properties are worth a test each, because each one is a way an imperative shell around a pure
 * core goes wrong: two commands interleaving (both read the same `seq`), a failed command leaving the
 * plane unusable (the queue's promise rejecting for everything behind it), and a half-applied command
 * (rows written, event lost).
 */
import { describe, expect, it } from 'vitest';
import type { ControlPlaneStore, EventFilter, StoreEvent, StorePredicate, StoreRow, StoreTransaction } from '../../store/port.js';
import { MemoryStore } from '../../store/memory.js';
import { createControlPlane } from '../shell.js';
import { script, seed } from './script.js';
import type { CommandInput } from '../commands.js';

const clock = (): number => 1_760_000_000_000;

/** The reference store with one key that refuses to be written, inside a transaction as well. */
class OneKeyRefuses implements ControlPlaneStore {
  private readonly inner = new MemoryStore();
  private readonly key: string;

  public constructor(key: string) {
    this.key = key;
  }

  public get<T>(table: string, key: string): Promise<T | undefined> {
    return this.inner.get<T>(table, key);
  }

  public put(table: string, key: string, value: unknown): Promise<void> {
    if (key === this.key) return Promise.reject(new Error(`writes to ${this.key} are refused`));
    return this.inner.put(table, key, value);
  }

  public del(table: string, key: string): Promise<void> {
    return this.inner.del(table, key);
  }

  public query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> {
    return this.inner.query<T>(table, predicate);
  }

  public appendEvent(event: StoreEvent): Promise<void> {
    return this.inner.appendEvent(event);
  }

  public listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]> {
    return this.inner.listEvents(filter);
  }

  public transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    return this.inner.transaction((tx) =>
      fn({
        get: tx.get,
        del: tx.del,
        appendEvent: tx.appendEvent,
        put: (table, key, value, options) =>
          key === this.key
            ? Promise.reject(new Error(`writes to ${this.key} are refused`))
            : tx.put(table, key, value, options),
      }),
    );
  }

  public close(): Promise<void> {
    return this.inner.close();
  }
}

describe('applying a command', () => {
  it('returns the command’s own answer, both hashes, and the gates it raised', async () => {
    const plane = createControlPlane({ store: new MemoryStore(), clock });
    for (const command of [...seed, ...script.slice(0, 5)]) await plane.apply(command);
    const receipt = await plane.apply(script[5] as CommandInput);
    expect(receipt.result).toMatchObject({ verdict: 'REGRESSION' });
    expect(receipt.stateHash).toMatch(/^[0-9a-f]{16}$/);
    expect(receipt.effectHash).toMatch(/^[0-9a-f]{16}$/);
    expect(receipt.gates).toHaveLength(1);
    expect(receipt.gates[0]).toMatchObject({ gate: 'experiment.compare', verdict: 'REGRESSION' });
  });

  it('serialises two commands that arrive together, so neither reads the other’s `seq`', async () => {
    const store = new MemoryStore();
    const plane = createControlPlane({ store, clock });
    const [left, right] = await Promise.all([
      plane.apply(seed[0] as CommandInput),
      plane.apply({ kind: 'dataset.create', datasetId: 'ds_2', name: 'two', revision: 'd2', caseCount: 2 }),
    ]);
    expect(left.stateHash).not.toBe(right.stateHash);
    expect(plane.state().seq).toBe(2);
    expect(Object.keys(plane.state().datasets).sort()).toEqual(['ds_2', 'ds_refunds']);
    expect((await store.listEvents()).map((event) => event.seq)).toEqual([1, 2]);
  });

  it('stays usable after a refused command: a rejection must not poison the queue', async () => {
    const plane = createControlPlane({ store: new MemoryStore(), clock });
    await expect(
      plane.apply({ kind: 'prompt.promote', promptId: 'nothing' }),
    ).rejects.toThrow(/no prompt version/);
    await plane.apply(seed[0] as CommandInput);
    expect(plane.state().seq).toBe(1);
  });

  it('leaves neither rows nor an event when the store refuses one write', async () => {
    const store = new OneKeyRefuses('ds_refunds');
    const plane = createControlPlane({ store, clock });
    await expect(plane.apply(seed[0] as CommandInput)).rejects.toThrow(/refused/);
    expect(plane.state()).toMatchObject({ datasets: {}, seq: 0 });
    expect(await store.listEvents()).toEqual([]);
    expect(await store.get('dataset', 'ds_refunds')).toBeUndefined();
  });

  it('closes the store it was given, rather than owning a second lifetime', async () => {
    const store = new MemoryStore();
    const plane = createControlPlane({ store, clock });
    await plane.close();
    await expect(store.get('dataset', 'x')).rejects.toThrow(/closed/);
  });
});

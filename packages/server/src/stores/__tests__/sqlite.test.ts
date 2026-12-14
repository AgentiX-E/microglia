/**
 * The SQLite adapter, against the engine.
 *
 * The conformance suite is the SDK's own — imported by relative path rather than copied, because the
 * point of a suite is that two adapters are measured by the *same* one. A copy here would pass forever
 * and prove nothing about the pair.
 *
 * Everything below the suite is the part a shared suite cannot see: who closes the handle, whether the
 * schema is idempotent, and what a nested transaction does.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '@agentix-e/microglia';
import { eventOf, runConformance } from '../../../../microglia/src/store/__tests__/conformance.js';
import { openSqliteStore, sqliteStore, type SqliteDatabase } from '../sqlite.js';

type Handle = SqliteDatabase & { close(): void };

const memory = (): Handle => new DatabaseSync(':memory:') as unknown as Handle;

runConformance({
  name: 'sqlite (node:sqlite)',
  make: () => openSqliteStore(':memory:'),
});

describe('sqlite: the handle', () => {
  it('names the engine it is talking to', async () => {
    const store = await openSqliteStore(':memory:');
    expect(store.engine).toBe('sqlite');
    await store.close();
  });

  it('applies its schema twice without complaint, so a restart is not a migration', async () => {
    const db = memory();
    const first = await sqliteStore({ db });
    await first.put('dataset', 'ds_1', { id: 'ds_1' });
    // A second store over the same handle is what a process restart looks like when the connection is
    // the host's: the tables are already there and the rows are still readable.
    const second = await sqliteStore({ db });
    expect(await second.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
    await second.close();
    db.close();
  });

  it('leaves a caller-owned handle open on close', async () => {
    const db = memory();
    const store = await sqliteStore({ db });
    await store.close();
    // Still usable: the caller opened it, so the caller closes it.
    expect(db.prepare('select 1 as one').all()).toHaveLength(1);
    db.close();
  });

  it('closes a handle it opened itself', async () => {
    const store = await openSqliteStore(':memory:');
    const db = (store as unknown as { driver: { close?: () => void } })['driver'];
    expect(db).toBeDefined();
    await store.close();
    // The store refuses work by name after closing, which is the observable half of owning the handle.
    await expect(store.get('dataset', 'x')).rejects.toThrow(/closed/);
  });

  it('refuses the builtin by name on a runtime that has none', async () => {
    await expect(
      openSqliteStore(':memory:', () => Promise.reject(new Error('no such builtin'))),
    ).rejects.toThrow(/Node 22\.5/);
  });

  it('refuses a value JSON cannot carry, rather than storing its absence', async () => {
    const store = await openSqliteStore(':memory:');
    await expect(store.put('dataset', 'ds_undefined', undefined)).rejects.toThrow(MicrogliaError);
    expect(await store.get('dataset', 'ds_undefined')).toBeUndefined();
    // And the transaction it opened rolled back: appending the first event still sees an empty log.
    expect(await store.listEvents()).toEqual([]);
    await store.close();
  });
});

describe('sqlite: transactions on a connection', () => {
  it('joins a nested transaction instead of opening a second BEGIN', async () => {
    const store = await openSqliteStore(':memory:');
    await store.transaction(async (outer) => {
      await outer.put('dataset', 'ds_outer', { id: 'ds_outer' });
      // A nested call reaches the same handle; a second `BEGIN` here would fail on the engine and
      // succeed on a store that kept no depth.
      await store.transaction(async (inner) => {
        await inner.put('dataset', 'ds_inner', { id: 'ds_inner' });
        expect(await inner.get('dataset', 'ds_outer')).toEqual({ id: 'ds_outer' });
      });
    });
    expect(await store.get('dataset', 'ds_inner')).toEqual({ id: 'ds_inner' });
    await store.close();
  });

  it('rolls a nested write back with the outer throw', async () => {
    const store = await openSqliteStore(':memory:');
    await expect(
      store.transaction(async () => {
        await store.transaction(async (inner) => {
          await inner.put('dataset', 'ds_inner', { id: 'ds_inner' });
        });
        throw new Error('the outer body changed its mind');
      }),
    ).rejects.toThrow('changed its mind');
    expect(await store.get('dataset', 'ds_inner')).toBeUndefined();
    await store.close();
  });

  it('answers a page of one row per unit of work when two are issued together', async () => {
    // The queue exists because `BEGIN` is connection state. Two writes issued without awaiting each
    // other must both land, in some order, and neither may see the other's transaction.
    const store = await openSqliteStore(':memory:');
    await Promise.all([
      store.put('run', 'r_1', { n: 1 }),
      store.put('run', 'r_2', { n: 2 }),
      store.put('run', 'r_3', { n: 3 }),
    ]);
    expect((await store.query('run')).map((row) => row.key)).toEqual(['r_1', 'r_2', 'r_3']);
    await store.close();
  });

  it('refuses a page bound that is not a count, rather than passing it to the engine', async () => {
    const store = await openSqliteStore(':memory:');
    // `limit` and `offset` are written into the statement, so this is the check that keeps a caller's
    // number from becoming syntax. A float would reach SQLite as a float and fail with a message about
    // datatypes, three frames from the call that was wrong.
    await expect(store.query('run', { limit: 1.5 })).rejects.toThrow(/non-negative integer/);
    await expect(store.query('run', { offset: -1 })).rejects.toThrow(/non-negative integer/);
    await store.close();
  });

  it('refuses a write that arrives while a transaction is open', async () => {
    const store = await openSqliteStore(':memory:');
    // The queue is what makes this unambiguous: a public write cannot be deferred behind the open
    // transaction, because by the time it could run the caller's unit of work is already committed.
    await expect(
      store.transaction(async () => {
        await store.put('run', 'r_1', { n: 1 });
      }),
    ).rejects.toThrow(/use the handle/);
    expect(await store.get('run', 'r_1')).toBeUndefined();
    await store.close();
  });

  it('carries tags through the transaction handle', async () => {
    const store = await openSqliteStore(':memory:');
    await store.transaction(async (tx) => {
      await tx.put('run', 'r_1', { n: 1 }, { tags: ['run', 'baseline'] });
    });
    expect((await store.query('run', { tags: ['baseline'] })).map((row) => row.key)).toEqual(['r_1']);
    await store.close();
  });

  it('treats a duplicate appended inside a transaction as a retry', async () => {
    const store = await openSqliteStore(':memory:');
    await store.appendEvent(eventOf(1));
    await store.transaction(async (tx) => {
      await tx.appendEvent(eventOf(1));
    });
    expect(await store.listEvents()).toHaveLength(1);
    await store.close();
  });

  it('keeps a prefix predicate case-sensitive, which LIKE would not', async () => {
    const store = await openSqliteStore(':memory:');
    await store.put('run', 'Run_1', { n: 1 });
    await store.put('run', 'run_2', { n: 2 });
    // SQLite's `LIKE` folds ASCII case, so `LIKE 'run%'` would return both rows and the port's
    // `keyPrefix` would mean something different on this engine than on Postgres.
    expect((await store.query('run', { keyPrefix: 'run' })).map((row) => row.key)).toEqual(['run_2']);
    await store.close();
  });
});

/**
 * The Postgres dialect, its statements executed on a real SQL engine.
 *
 * ## What this file is, and what it is not
 *
 * No Postgres server runs in this repository's CI. Rather than assert the SQL as text — which proves a
 * string, not a statement — the client below executes every statement the dialect produces against
 * SQLite, which accepts `$1` as a named parameter. So the schema, the upsert, the prefix predicate, the
 * page clause and the sequence check are parsed, planned and run by a real engine, and the conformance
 * suite that the SQLite adapter passes is passed here too, statement for statement.
 *
 * What it does not prove: Postgres' type system, its `C` collation, and `on conflict` under concurrent
 * writers. Those are named in `pg.ts` and in the audit rather than implied to be covered.
 *
 * ## The two things the client below has to get right
 *
 * `query(text)` with no values is a statement script (DDL, `begin`, `commit`), and `query(text, values)`
 * is one parameterised statement. node-postgres makes the same distinction, which is why `SqlDriver`
 * separates `exec` from `run` and `all` in the first place.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { runConformance } from '../../../../microglia/src/store/__tests__/conformance.js';
import { pgStore, type PgClient } from '../pg.js';
import type { SqlValue } from '../sql.js';

type Handle = {
  exec(sql: string): void;
  prepare(sql: string): {
    all(params?: Record<string, SqlValue>): readonly Record<string, unknown>[];
  };
  close(): void;
};

/**
 * A `PgClient` whose engine is SQLite.
 *
 * `$1` names travel to SQLite as named parameters, so the statement text is Postgres' and the execution
 * is real. The `bigintAsText` switch reproduces node-postgres' most consequential habit: it returns an
 * `int8` column as a *string*, which is why `SqlStore` reads `seq` and `at` through `Number`.
 */
function pgOverSqlite(options: { readonly bigintAsText?: boolean } = {}): {
  client: PgClient;
  handle: Handle;
  statements: string[];
} {
  const db = new DatabaseSync(':memory:') as unknown as Handle;
  const statements: string[] = [];
  const client: PgClient = {
    async query(text, values) {
      statements.push(text);
      if (values === undefined) {
        db.exec(text);
        return { rows: [] };
      }
      const named: Record<string, SqlValue> = {};
      values.forEach((value, index) => {
        named[`$${String(index + 1)}`] = value;
      });
      const rows = db.prepare(text).all(named);
      if (options.bigintAsText === true) {
        return {
          rows: rows.map((row) => {
            const next: Record<string, unknown> = { ...row };
            for (const column of ['seq', 'at']) {
              if (next[column] !== undefined) next[column] = String(next[column]);
            }
            return next;
          }),
        };
      }
      return { rows };
    },
  };
  return { client, handle: db, statements };
}

runConformance({
  name: 'postgres (its statements, on a real engine)',
  make: async () => pgStore({ client: pgOverSqlite().client }),
});

describe('postgres: the dialect', () => {
  it('names itself, and spells its parameters the way Postgres does', async () => {
    const engine = pgOverSqlite();
    const store = await pgStore({ client: engine.client });
    expect(store.engine).toBe('postgres');
    await store.put('dataset', 'ds_1', { id: 'ds_1' });
    expect(engine.statements.some((sql) => sql.includes('$1'))).toBe(true);
    // And not the other way round: a `?` anywhere would mean the dialect was not applied.
    expect(engine.statements.filter((sql) => sql.includes('?') && sql.includes('cp_'))).toEqual([]);
    await store.close();
  });

  it('reads a bigint column back as a number, whatever the client hands over', async () => {
    const engine = pgOverSqlite({ bigintAsText: true });
    const store = await pgStore({ client: engine.client });
    await store.appendEvent({
      seq: 1,
      at: 1_760_000_000_000,
      topic: 'dataset.create',
      payload: { kind: 'dataset.create' },
      outcome: { datasetId: 'ds_1' },
      stateHash: 's1',
      effectHash: 'e1',
    });
    const [event] = await store.listEvents();
    // node-postgres returns `int8` as a string. A store that passed that through would answer `"1"` for
    // `seq`, and the first `seq + 1` in the control plane would be string concatenation.
    expect(event?.seq).toBe(1);
    expect(event?.at).toBe(1_760_000_000_000);
    await store.close();
  });

  it('opens its schema once, so a second store over one connection is not a migration', async () => {
    const engine = pgOverSqlite();
    const first = await pgStore({ client: engine.client });
    await first.put('dataset', 'ds_1', { id: 'ds_1' });
    const second = await pgStore({ client: engine.client });
    expect(await second.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
    await second.close();
    // One script per store, `create table if not exists` three times inside it: the second open is a
    // no-op on the engine rather than an error, which is what makes a restart a restart.
    expect(engine.statements.filter((sql) => sql.startsWith('create table'))).toHaveLength(2);
  });
});

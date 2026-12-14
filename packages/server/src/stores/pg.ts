/**
 * The Postgres adapter: a client, and the seven statements the store already had.
 *
 * ## The line this adapter can and cannot cross in CI
 *
 * No Postgres server runs in this repository's workflow, so the claim "it works on Postgres" is split
 * into the part that is measured and the part that is not:
 *
 *  - **Measured**: the exact statements this dialect produces are executed against a real SQL step by
 *    step — real parser, real transaction, real parameter binding — in `__tests__/pg.test.ts`, because
 *    SQLite accepts `$1` as a named parameter. The schema, the upsert, the prefix predicate and the
 *    sequence check are therefore proven, not asserted.
 *  - **Not measured**: Postgres' type system (`bigint` width, `text` compared with `C` collation,
 *    `on conflict` under concurrent writers) and the wire protocol of whichever client is passed in.
 *
 * The gap is written down rather than smoothed over. When a server becomes available the same
 * conformance suite runs unchanged — that is what `SqlDriver` is for.
 *
 * ## What the client has to be
 *
 * `query(text, values)` returning `{ rows }` is node-postgres' `Pool` and `Client` signature, and it is
 * also what every other Postgres driver's thin wrapper offers. Nothing here reaches into the client
 * beyond that one method, so `pg`, `postgres.js` and a PgBouncer proxy are all the same argument.
 */
import { POSTGRES, SqlStore, type SqlDriver, type SqlRow, type SqlValue } from './sql.js';

/** One query's answer. `rowCount` and `command` are not read: the port has no use for them. */
export type PgQueryResult = {
  readonly rows: readonly Record<string, unknown>[];
};

/** The one method this adapter needs. node-postgres' `Pool` and `Client` both satisfy it. */
export type PgClient = {
  query(text: string, values?: readonly SqlValue[]): Promise<PgQueryResult>;
};

export type PgStoreOptions = {
  readonly client: PgClient;
};

/** Wrap a Postgres client in the dialect-independent store. The client's lifetime stays the caller's. */
export function pgStore(options: PgStoreOptions): Promise<SqlStore> {
  const client = options.client;
  const driver: SqlDriver = {
    exec: async (sql) => {
      await client.query(sql);
    },
    run: async (sql, params) => {
      await client.query(sql, params);
    },
    all: async (sql, params) => (await client.query(sql, params)).rows as readonly SqlRow[],
  };
  return SqlStore.open({ driver, dialect: POSTGRES });
}

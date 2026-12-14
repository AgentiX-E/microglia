/**
 * The SQLite adapter: a file, a schema, and nothing else.
 *
 * Two ways in. `sqliteStore({ db })` takes a handle the caller opened and does not close it;
 * `openSqliteStore(file)` opens one itself and closes it on `close()`. The distinction is written as a
 * flag rather than inferred, because "who closes this" is the one question a connection wrapper cannot
 * answer by looking at its argument.
 *
 * ## Why `node:sqlite` and not `better-sqlite3`
 *
 * `node:sqlite` ships with Node 22.5 and later, so the adapter has no dependency, no native build and
 * no prebuilt binary to fail on a different libc. The package's own engine floor stays at 20.11 because
 * this adapter is optional: a host on Node 20 imports every other entry and never this one, and
 * `openSqliteStore` refuses by name rather than by a resolution error if the builtin is absent.
 *
 * The import is dynamic and inside the function for the same reason `LineSink` exists: a static
 * `import 'node:sqlite'` would make the module unloadable on a runtime that has no such builtin, and the
 * caller who never opens a database would still pay for it at import time.
 */
import { SQLITE, SqlStore, type SqlDriver, type SqlRow, type SqlValue } from './sql.js';

/** One prepared statement, as `node:sqlite` hands it over. */
export type SqliteStatement = {
  all(...params: readonly SqlValue[]): readonly Record<string, unknown>[];
  run(...params: readonly SqlValue[]): unknown;
};

/** The two methods this adapter needs from a `DatabaseSync`. */
export type SqliteDatabase = {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
};

export type SqliteStoreOptions = {
  readonly db: SqliteDatabase;
  /** True when this store opened the handle and should close it. Defaults to false. */
  readonly ownsConnection?: boolean;
};

/** Wrap a `DatabaseSync`-shaped handle in the dialect-independent store. */
export function sqliteStore(options: SqliteStoreOptions): Promise<SqlStore> {
  const db = options.db;
  const owns = options.ownsConnection ?? false;
  const driver: SqlDriver = {
    exec: (sql) => {
      db.exec(sql);
      return Promise.resolve();
    },
    run: (sql, params) => {
      db.prepare(sql).run(...params);
      return Promise.resolve();
    },
    all: (sql, params) =>
      Promise.resolve(db.prepare(sql).all(...params) as readonly SqlRow[]),
    ...(owns
      ? {
          close: () => {
            (db as SqliteDatabase & { close?: () => void }).close?.();
          },
        }
      : {}),
  };
  return SqlStore.open({ driver, dialect: SQLITE });
}

/** The shape `openSqliteStore` needs from the builtin, declared here so the type does not travel. */
export type NodeSqlite = {
  DatabaseSync: new (path: string) => SqliteDatabase & { close(): void };
};

/**
 * The platform import, in one function.
 *
 * Injected into `openSqliteStore` rather than called there, so the failure path — a runtime that has
 * no `node:sqlite` — is a test rather than a branch nobody runs. That branch matters: the package's own
 * engine floor is Node 20, and a host on Node 20 reaches it by calling this.
 */
export const loadNodeSqlite = (): Promise<NodeSqlite> =>
  import('node:sqlite') as unknown as Promise<NodeSqlite>;

/**
 * Open a SQLite file and return a store that owns it.
 *
 * `:memory:` is a valid path and is what the tests use: a file would make the suite depend on a
 * writable directory and on cleanup, and neither is part of what is being verified.
 */
export async function openSqliteStore(
  file: string,
  load: () => Promise<NodeSqlite> = loadNodeSqlite,
): Promise<SqlStore> {
  let sqlite: NodeSqlite;
  try {
    sqlite = await load();
  } catch {
    throw new Error(
      'openSqliteStore needs `node:sqlite`, which Node 22.5 and later provide. ' +
        'Pass an open handle to `sqliteStore({ db })` on an older runtime.',
    );
  }
  return sqliteStore({ db: new sqlite.DatabaseSync(file), ownsConnection: true });
}

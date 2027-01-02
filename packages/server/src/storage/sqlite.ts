/**
 * The default single-node backend: one SQLite file behind the storage contract.
 *
 * ## One core, two drivers
 *
 * The backend is written against a four-call handle (`exec`, `run`, `all`, `close`) and adapts the
 * two real engines to it: Node's built-in `node:sqlite` (the default, zero install, Node 22.13+)
 * and `better-sqlite3` (an optional peer for Node 20 hosts, extension functions and the transaction
 * helper). Resolution is explicit-then-fallback-then-refuse: naming a driver uses that driver or
 * fails, and naming none tries `node:sqlite`, then `better-sqlite3`, then throws
 * `StorageUnavailable` with the two failures and what to do about them. A host that already opened a
 * connection passes `handle` and keeps ownership of it — the adapter never closes a handle it did
 * not open.
 *
 * ## What the schema is
 *
 * Four tables, all scoped by a serialised `{tenant, app, namespace}` so one file can hold several
 * scopes without a second database:
 *
 *   mg_meta  (key PRIMARY KEY, value)                     schema version
 *   mg_kv    (scope, key PRIMARY KEY, version, value)     one row per key, compare-and-set on version
 *   mg_log   (scope, stream, seq PRIMARY KEY, key, at, payload, idem, fingerprint)
 *   mg_blob  (hash PRIMARY KEY, bytes)                    content-addressed bytes for later layers
 *
 * ## Why versions are random-prefixed counters
 *
 * A version token has to be unique across every write, not just across writes on one connection:
 * two processes writing the same key must never mint the same token or a compare-and-set could
 * match a row it never read. A per-connection random prefix plus a counter gives uniqueness across
 * processes and keeps the token short, so the version never has to be read from the database to be
 * minted.
 *
 * ## Concurrency
 *
 * Both drivers are synchronous, so the hazard is not two threads inside one statement — it is one
 * transaction yielding to another request's statements on the same connection. A small gate serialises
 * operations inside the process, and a transaction holds the gate for its whole callback; nested
 * transactions become SQLite savepoints. Across processes, `BEGIN IMMEDIATE` plus `busy_timeout` lets
 * SQLite do the arbitration, and a lost compare-and-set comes back as `StorageConflict`.
 */
import { randomUUID } from 'node:crypto';
import { canonicalize } from '@agentix-e/microglia/protocol';
import {
  DEFAULT_SCAN_LIMIT,
  StorageConflict,
  StorageError,
  StorageUnavailable,
  type LogAppendOptions,
  type LogAppendResult,
  type LogEntry,
  type LogReadFrom,
  type LogRecord,
  type StorageAdapter,
  type StorageDeleteOptions,
  type StoragePutOptions,
  type StorageRow,
  type StorageScanPage,
  type StorageScanResult,
  type StorageScope,
  type StorageSession,
} from './contract.js';
import { checkStorageScope } from './guard.js';

/** A value a SQLite statement can bind: the scalar types plus bytes for BLOB columns. */
export type SqliteValue = string | number | null | Uint8Array;

/** The four calls this backend makes on a connection. Both shipped drivers are adapted to it. */
export type SqliteHandle = {
  exec(sql: string): void;
  /** Run one statement and report how many rows it changed. */
  run(sql: string, params: readonly SqliteValue[]): number;
  all(sql: string, params: readonly SqliteValue[]): readonly Record<string, SqliteValue>[];
  close(): void;
};

/** The driver name a host can pin. */
export type SqliteDriverName = 'node' | 'better';

/** Replacement module loaders. Present so a bundler-pinned driver, or a test, can supply its own. */
export type SqliteDriverLoaders = {
  readonly node?: () => Promise<unknown>;
  readonly better?: () => Promise<unknown>;
};

export type SqliteStorageOptions = {
  /** Database file; `:memory:` (the default) keeps everything in this process. */
  readonly file?: string;
  /** Pin a driver: `node` for `node:sqlite`, `better` for `better-sqlite3`. */
  readonly driver?: SqliteDriverName;
  /** Alternate module loaders, keyed by driver name. */
  readonly load?: SqliteDriverLoaders;
  /** An already opened handle, adapted by the host. The adapter uses it and never closes it. */
  readonly handle?: SqliteHandle;
};

/** The schema version stamped into `mg_meta`. A database stamped with another value is refused. */
export const SQLITE_SCHEMA_VERSION = '1';

/** The tables and indexes, each `IF NOT EXISTS` so reopening is a no-op. */
const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS mg_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mg_kv (scope TEXT NOT NULL, key TEXT NOT NULL, version TEXT NOT NULL, value BLOB NOT NULL, PRIMARY KEY (scope, key))`,
  `CREATE TABLE IF NOT EXISTS mg_log (scope TEXT NOT NULL, stream TEXT NOT NULL, seq INTEGER NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, payload TEXT NOT NULL, idem TEXT NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY (scope, stream, seq))`,
  `CREATE INDEX IF NOT EXISTS mg_log_idem ON mg_log (scope, stream, idem)`,
  `CREATE INDEX IF NOT EXISTS mg_log_key ON mg_log (scope, stream, key)`,
  `CREATE TABLE IF NOT EXISTS mg_blob (hash TEXT PRIMARY KEY, bytes BLOB NOT NULL)`,
];

type NodeStatement = {
  run(...params: SqliteValue[]): { changes: number | bigint };
  all(...params: SqliteValue[]): readonly Record<string, unknown>[];
};

type NodeDatabase = {
  exec(sql: string): void;
  prepare(sql: string): NodeStatement;
  close(): void;
};

/** The shape of the `node:sqlite` module this adapter needs. */
export type NodeSqliteModule = {
  readonly DatabaseSync: new (file: string) => NodeDatabase;
};

type BetterStatement = {
  run(...params: SqliteValue[]): { changes: number };
  all(...params: SqliteValue[]): readonly Record<string, unknown>[];
};

type BetterDatabase = {
  exec(sql: string): unknown;
  prepare(sql: string): BetterStatement;
  close(): void;
};

/** The shape of the `better-sqlite3` module this adapter needs. */
export type BetterSqlite3Module = {
  readonly default: new (file: string) => BetterDatabase;
};

/** Adapt a `node:sqlite` handle. Statements are cached per connection; BLOBs already arrive as bytes. */
function fromNodeSqlite(db: NodeDatabase): SqliteHandle {
  const cache = new Map<string, NodeStatement>();
  const statement = (sql: string): NodeStatement => {
    let prepared = cache.get(sql);
    if (prepared === undefined) {
      prepared = db.prepare(sql);
      cache.set(sql, prepared);
    }
    return prepared;
  };
  return {
    exec: (sql) => {
      db.exec(sql);
    },
    run: (sql, params) => Number(statement(sql).run(...params).changes),
    all: (sql, params) => statement(sql).all(...params) as readonly Record<string, SqliteValue>[],
    close: () => {
      db.close();
    },
  };
}

/**
 * Adapt a `better-sqlite3` handle. It hands BLOBs back as `Buffer` and wants `Buffer` for binding, so
 * both directions are copied into plain bytes: the contract promises a caller owns the bytes it reads
 * and the bytes it wrote are not aliased to anything the driver still holds.
 */
function fromBetterSqlite(db: BetterDatabase): SqliteHandle {
  const cache = new Map<string, BetterStatement>();
  const statement = (sql: string): BetterStatement => {
    let prepared = cache.get(sql);
    if (prepared === undefined) {
      prepared = db.prepare(sql);
      cache.set(sql, prepared);
    }
    return prepared;
  };
  const bind = (params: readonly SqliteValue[]): SqliteValue[] =>
    params.map((value) => (value instanceof Uint8Array ? Buffer.from(value) : value));
  const rows = (raw: readonly Record<string, unknown>[]): readonly Record<string, SqliteValue>[] =>
    raw.map((row) => {
      const out: Record<string, SqliteValue> = {};
      for (const [key, value] of Object.entries(row)) {
        out[key] = value instanceof Uint8Array ? new Uint8Array(value) : (value as SqliteValue);
      }
      return out;
    });
  return {
    exec: (sql) => {
      db.exec(sql);
    },
    run: (sql, params) => statement(sql).run(...bind(params)).changes,
    all: (sql, params) => rows(statement(sql).all(...bind(params))),
    close: () => {
      db.close();
    },
  };
}

const loadNodeSqlite = (): Promise<unknown> => import('node:sqlite');
const betterPackage = 'better-sqlite3';
const loadBetterSqlite3 = (): Promise<unknown> => import(betterPackage);

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unavailable(tried: readonly string[], failures: readonly string[]): StorageUnavailable {
  return new StorageUnavailable(
    tried,
    `no SQLite engine is available: ${failures.join('; ')}. Install better-sqlite3 as a peer dependency, or run on Node 22.13+ where node:sqlite needs no flag.`,
  );
}

async function openNode(file: string, load: () => Promise<unknown>): Promise<SqliteHandle> {
  const module = (await load()) as NodeSqliteModule;
  return fromNodeSqlite(new module.DatabaseSync(file));
}

async function openBetter(file: string, load: () => Promise<unknown>): Promise<SqliteHandle> {
  const module = (await load()) as BetterSqlite3Module;
  return fromBetterSqlite(new module.default(file));
}

/** Resolve the driver and open the connection, keeping the failure detail for the refusal message. */
async function openHandle(
  file: string,
  options: SqliteStorageOptions,
): Promise<SqliteHandle> {
  const loadNode = options.load?.node ?? loadNodeSqlite;
  const loadBetter = options.load?.better ?? loadBetterSqlite3;
  if (options.driver === 'node') {
    try {
      return await openNode(file, loadNode);
    } catch (error) {
      throw unavailable(['node:sqlite'], [`node:sqlite: ${describeFailure(error)}`]);
    }
  }
  if (options.driver === 'better') {
    try {
      return await openBetter(file, loadBetter);
    } catch (error) {
      throw unavailable(['better-sqlite3'], [`better-sqlite3: ${describeFailure(error)}`]);
    }
  }
  try {
    return await openNode(file, loadNode);
  } catch (nodeError) {
    try {
      return await openBetter(file, loadBetter);
    } catch (betterError) {
      throw unavailable(
        ['node:sqlite', 'better-sqlite3'],
        [`node:sqlite: ${describeFailure(nodeError)}`, `better-sqlite3: ${describeFailure(betterError)}`],
      );
    }
  }
}

/** How many times a busy bootstrap is retried, and how long the n-th wait is. */
const BOOTSTRAP_ATTEMPTS = 8;
const BOOTSTRAP_DELAY_MS = 25;

/** SQLite reports a held lock in more than one shape depending on the driver. */
function isBusy(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as { code?: unknown; errcode?: unknown; message?: unknown };
  if (record.errcode === 5 || record.code === 'SQLITE_BUSY') return true;
  return typeof record.message === 'string' && /database is locked|SQLITE_BUSY/i.test(record.message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Apply pragmas, verify the schema version and create the schema. */
function initialiseOnce(handle: SqliteHandle): void {
  // `busy_timeout` first: a second process opening the same file at the same moment must wait for
  // the first one's schema transactions instead of failing the very first pragma with SQLITE_BUSY.
  handle.exec('PRAGMA busy_timeout = 5000');
  handle.exec('PRAGMA journal_mode = WAL');
  handle.exec('PRAGMA synchronous = NORMAL');
  handle.exec('PRAGMA foreign_keys = ON');
  handle.exec(
    'CREATE TABLE IF NOT EXISTS mg_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  );
  const stamped = handle.all('SELECT value FROM mg_meta WHERE key = ?', ['schema_version'])[0];
  if (stamped !== undefined && String(stamped['value']) !== SQLITE_SCHEMA_VERSION) {
    throw new StorageError(
      'MG_STORAGE_INVALID',
      `sqlite schema version ${String(stamped['value'])} is not supported by this build (expects ${SQLITE_SCHEMA_VERSION})`,
    );
  }
  handle.exec('BEGIN IMMEDIATE');
  try {
    for (const sql of SCHEMA_STATEMENTS) handle.exec(sql);
    handle.run('INSERT INTO mg_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', [
      'schema_version',
      SQLITE_SCHEMA_VERSION,
    ]);
    handle.exec('COMMIT');
  } catch (error) {
    handle.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Initialise a handle, retrying a busy bootstrap.
 *
 * `PRAGMA busy_timeout` makes ordinary statements wait on a lock, but changing `journal_mode` to WAL
 * takes an exclusive lock and can still surface `SQLITE_BUSY` immediately when two processes open a
 * fresh file at the same instant. The window is tiny and the losing process only has to try again;
 * every other failure — a wrong schema version, a corrupt file, a missing table — is thrown on the
 * first attempt because retrying it would never succeed.
 */
async function initialise(handle: SqliteHandle): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= BOOTSTRAP_ATTEMPTS; attempt += 1) {
    try {
      initialiseOnce(handle);
      return;
    } catch (error) {
      lastError = error;
      if (!isBusy(error)) throw error;
      if (attempt < BOOTSTRAP_ATTEMPTS) await sleep(BOOTSTRAP_DELAY_MS * attempt);
    }
  }
  throw lastError;
}

/** Serialises transactions on one connection; the holder releases exactly once. */
class Gate {
  private tail: Promise<void> = Promise.resolve();

  public acquire(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => held);
    return previous.then(() => release);
  }
}

function scopeKeyOf(scope: StorageScope): string {
  return JSON.stringify([scope.tenant, scope.app, scope.namespace]);
}

/** The fingerprint a replay is compared against: property order does not change it. */
function fingerprintOf(records: readonly LogEntry[]): string {
  return JSON.stringify(records.map((record) => [record.key, record.at, canonicalize(record.payload)]));
}

/**
 * Open the default single-node storage backend.
 *
 * ```ts
 * const storage = await sqliteStorage({ file: './microglia.sqlite' });
 * const session = await storage.open({ tenant: 'acme', app: 'app', namespace: 'prod' });
 * ```
 */
export async function sqliteStorage(options: SqliteStorageOptions = {}): Promise<StorageAdapter> {
  const owns = options.handle === undefined;
  const handle = options.handle ?? (await openHandle(options.file ?? ':memory:', options));
  try {
    await initialise(handle);
  } catch (error) {
    if (owns) handle.close();
    throw error;
  }
  const gate = new Gate();
  const boot = randomUUID();
  let versions = 0;
  let savepoints = 0;
  const nextVersion = (): string => `${boot}:${(versions += 1)}`;

  const makeSession = (scope: StorageScope, scopeKey: string, unlocked: boolean): StorageSession => {
    let sessionClosed = false;
    const ensureOpen = (): void => {
      if (sessionClosed) throw new StorageError('MG_STORAGE_CLOSED', 'storage session is closed');
    };
    /** Run one unit of work on the connection, waiting for any open transaction on it. */
    const exclusive = async <T>(fn: () => T): Promise<T> => {
      if (unlocked) return fn();
      const release = await gate.acquire();
      try {
        return fn();
      } finally {
        release();
      }
    };
    const currentVersion = (key: string): string | undefined => {
      const row = handle.all('SELECT version FROM mg_kv WHERE scope = ? AND key = ?', [scopeKey, key])[0];
      return row === undefined ? undefined : String(row['version']);
    };
    /** The conflict a failed precondition raises, naming the versions the store actually holds. */
    const conflict = (key: string, expected: string): StorageConflict =>
      new StorageConflict(key, expected, currentVersion(key) ?? '');
    const inTransaction = <T>(fn: () => T): T => {
      if (unlocked) return fn();
      handle.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        handle.exec('COMMIT');
        return result;
      } catch (error) {
        handle.exec('ROLLBACK');
        throw error;
      }
    };

    const kv: StorageSession['kv'] = {
      get: async (key) => {
        ensureOpen();
        return exclusive((): StorageRow | undefined => {
          const row = handle.all('SELECT version, value FROM mg_kv WHERE scope = ? AND key = ?', [
            scopeKey,
            key,
          ])[0];
          if (row === undefined) return undefined;
          return {
            key,
            value: new Uint8Array(row['value'] as Uint8Array),
            version: String(row['version']),
          };
        });
      },
      put: async (key, value, opts?: StoragePutOptions) => {
        ensureOpen();
        return exclusive(() => {
          const version = nextVersion();
          const ifVersion = opts?.ifVersion;
          if (ifVersion === undefined) {
            handle.run(
              'INSERT INTO mg_kv (scope, key, version, value) VALUES (?, ?, ?, ?) ON CONFLICT(scope, key) DO UPDATE SET version = excluded.version, value = excluded.value',
              [scopeKey, key, version, value],
            );
            return { version };
          }
          if (ifVersion === '') {
            const changes = handle.run(
              'INSERT INTO mg_kv (scope, key, version, value) VALUES (?, ?, ?, ?) ON CONFLICT(scope, key) DO NOTHING',
              [scopeKey, key, version, value],
            );
            if (changes === 0) throw conflict(key, '');
            return { version };
          }
          const changes = handle.run(
            'UPDATE mg_kv SET version = ?, value = ? WHERE scope = ? AND key = ? AND version = ?',
            [version, value, scopeKey, key, ifVersion],
          );
          if (changes === 0) throw conflict(key, ifVersion);
          return { version };
        });
      },
      del: async (key, opts?: StorageDeleteOptions) => {
        ensureOpen();
        await exclusive(() => {
          const ifVersion = opts?.ifVersion;
          if (ifVersion === undefined) {
            handle.run('DELETE FROM mg_kv WHERE scope = ? AND key = ?', [scopeKey, key]);
            return;
          }
          const changes = handle.run('DELETE FROM mg_kv WHERE scope = ? AND key = ? AND version = ?', [
            scopeKey,
            key,
            ifVersion,
          ]);
          if (changes === 0) throw conflict(key, ifVersion);
        });
      },
      scan: async (prefix: string, page?: StorageScanPage) => {
        ensureOpen();
        const limit = page?.limit ?? DEFAULT_SCAN_LIMIT;
        if (!Number.isInteger(limit) || limit < 1) {
          throw new StorageError(
            'MG_STORAGE_INVALID',
            `scan limit must be a positive integer, received ${String(limit)}`,
          );
        }
        return exclusive((): StorageScanResult => {
          const after = page?.after;
          const rows =
            after === undefined
              ? handle.all(
                  'SELECT key, version, value FROM mg_kv WHERE scope = ? AND substr(key, 1, length(?)) = ? ORDER BY key LIMIT ?',
                  [scopeKey, prefix, prefix, limit + 1],
                )
              : handle.all(
                  'SELECT key, version, value FROM mg_kv WHERE scope = ? AND substr(key, 1, length(?)) = ? AND key > ? ORDER BY key LIMIT ?',
                  [scopeKey, prefix, prefix, after, limit + 1],
                );
          const take = rows.slice(0, limit);
          const out: StorageRow[] = take.map((row) => ({
            key: String(row['key']),
            value: new Uint8Array(row['value'] as Uint8Array),
            version: String(row['version']),
          }));
          if (rows.length <= limit) return { rows: out };
          return { rows: out, next: String(take[take.length - 1]!['key']) };
        });
      },
    };

    const log: StorageSession['log'] = {
      append: async (stream: string, records: readonly LogEntry[], opts: LogAppendOptions) => {
        ensureOpen();
        return exclusive((): LogAppendResult => {
          const fingerprint = fingerprintOf(records);
          return inTransaction((): LogAppendResult => {
            const prior = handle.all(
              'SELECT seq, fingerprint FROM mg_log WHERE scope = ? AND stream = ? AND idem = ? ORDER BY seq',
              [scopeKey, stream, opts.idempotencyKey],
            );
            if (prior.length > 0) {
              if (String(prior[0]!['fingerprint']) !== fingerprint) {
                throw new StorageError(
                  'MG_STORAGE_CONFLICT',
                  `idempotency key "${opts.idempotencyKey}" was already used with different content`,
                );
              }
              return { seq: prior.map((row) => Number(row['seq'])), deduped: true };
            }
            const highest = handle.all(
              'SELECT COALESCE(MAX(seq), 0) AS highest FROM mg_log WHERE scope = ? AND stream = ?',
              [scopeKey, stream],
            )[0]!;
            let seq = Number(highest['highest']);
            const assigned: number[] = [];
            for (const record of records) {
              seq += 1;
              assigned.push(seq);
              handle.run(
                'INSERT INTO mg_log (scope, stream, seq, key, at, payload, idem, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [
                  scopeKey,
                  stream,
                  seq,
                  record.key,
                  record.at,
                  JSON.stringify(record.payload),
                  opts.idempotencyKey,
                  fingerprint,
                ],
              );
            }
            return { seq: assigned, deduped: false };
          });
        });
      },
      read: async (stream: string, from?: LogReadFrom, limit?: number) => {
        ensureOpen();
        return exclusive((): readonly LogRecord[] => {
          let lower = from?.seq ?? 1;
          const afterKey = from?.afterKey;
          if (afterKey !== undefined) {
            const found = handle.all(
              'SELECT MIN(seq) AS seq FROM mg_log WHERE scope = ? AND stream = ? AND key = ?',
              [scopeKey, stream, afterKey],
            )[0]?.['seq'];
            if (found !== null && found !== undefined) lower = Math.max(lower, Number(found) + 1);
          }
          const rows =
            limit === undefined
              ? handle.all(
                  'SELECT seq, key, at, payload FROM mg_log WHERE scope = ? AND stream = ? AND seq >= ? ORDER BY seq',
                  [scopeKey, stream, lower],
                )
              : handle.all(
                  'SELECT seq, key, at, payload FROM mg_log WHERE scope = ? AND stream = ? AND seq >= ? ORDER BY seq LIMIT ?',
                  [scopeKey, stream, lower, limit],
                );
          return rows.map((row) => ({
            seq: Number(row['seq']),
            key: String(row['key']),
            at: Number(row['at']),
            payload: JSON.parse(String(row['payload'])) as LogEntry['payload'],
          }));
        });
      },
    };

    const tx = async <T>(fn: (session: StorageSession) => Promise<T>): Promise<T> => {
      ensureOpen();
      if (unlocked) {
        const name = `mg_sp_${(savepoints += 1)}`;
        handle.exec(`SAVEPOINT ${name}`);
        try {
          const result = await fn(makeSession(scope, scopeKey, true));
          handle.exec(`RELEASE ${name}`);
          return result;
        } catch (error) {
          handle.exec(`ROLLBACK TO ${name}`);
          handle.exec(`RELEASE ${name}`);
          throw error;
        }
      }
      const release = await gate.acquire();
      try {
        handle.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(makeSession(scope, scopeKey, true));
          handle.exec('COMMIT');
          return result;
        } catch (error) {
          handle.exec('ROLLBACK');
          throw error;
        }
      } finally {
        release();
      }
    };

    return {
      scope,
      kv,
      log,
      tx,
      close: (): Promise<void> => {
        sessionClosed = true;
        return Promise.resolve();
      },
    };
  };

  return {
    name: 'sqlite',
    capabilities: { transactions: true, rangeScan: true },
    open: async (scope: StorageScope): Promise<StorageSession> => {
      const violations = checkStorageScope(scope);
      if (violations.length > 0) {
        const detail = violations.map((violation) => `${violation.path} ${violation.message}`).join('; ');
        throw new StorageError('MG_STORAGE_INVALID', `invalid storage scope: ${detail}`);
      }
      return makeSession(scope, scopeKeyOf(scope), false);
    },
    ...(owns
      ? {
          close: (): Promise<void> => {
            handle.close();
            return Promise.resolve();
          },
        }
      : {}),
  };
}

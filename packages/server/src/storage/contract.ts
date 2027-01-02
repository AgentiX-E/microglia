/**
 * The storage contract: one port, four capabilities, and the semantics every adapter must share.
 *
 * Microglia's domain stores — the control plane, datasets, ingestion, annotation queues, runners,
 * analytics — all need somewhere to put bytes and an ordered log. They do not need to know whether
 * that somewhere is SQLite, Postgres, a hosted key-value service or a test double. This module is the
 * line between the two: the domain stores depend on `StorageAdapter` and nothing below it, and a host
 * supplies an implementation of the four methods.
 *
 * ## Why the split is `kv` plus `log` rather than one key-value map
 *
 * A key-value map alone can express state and cannot express history. A domain store that commits a
 * mutable snapshot without committing the event that produced it can lose half a command on a crash
 * and still look healthy, and the half it loses is the half that makes the state recoverable. So the
 * port carries two shapes, and they are not interchangeable:
 *
 *  - `kv` holds the latest value of a key, with compare-and-set through `ifVersion`. It is where a
 *    projection lives, and where a lease is claimed without a lock;
 *  - `log` holds append-only records with a stream-local sequence. It is where the reason lives.
 *
 * ## The version, and why `get` returns a row rather than bare bytes
 *
 * A compare-and-set write is only safe if the writer can name the version it read. A `get` that
 * returned bytes alone would force every caller to invent its own way of discovering a version, and
 * the two ways would disagree the first time an adapter changed. Returning the whole `StorageRow`
 * — key, bytes and version — makes the read-then-write cycle one shape on every adapter.
 *
 * ## What is deliberately not here
 *
 * No driver, no connection string, no schema, no transaction control beyond the optional `tx`
 * capability. Those are the adapter's business. This module imports only a JSON type and no Node
 * module, so a host that runs the domain layer in a worker or behind a different runtime can still
 * implement it.
 */
import type { Json } from '@agentix-e/microglia';

/** The capabilities an adapter advertises. The first two are required of every adapter. */
export type StorageCapabilities = {
  /** Multi-key and multi-stream atomic commits through `StorageSession.tx`. */
  readonly transactions: boolean;
  /** Ordered prefix scans with a resumable cursor through `StorageSession.kv.scan`. */
  readonly rangeScan: boolean;
  /** Optional: time-bucket aggregation the analytics layer may push down instead of aggregating. */
  readonly timeBuckets?: boolean;
  /** Optional: full-text search the analytics layer may push down; when absent the layer scans. */
  readonly textSearch?: boolean;
};

/**
 * The three coordinates that partition an adapter's namespace.
 *
 * Every operation happens inside exactly one scope. Isolation is per scope and is a property of the
 * adapter rather than of any domain store: a key written under one scope must never be visible from
 * another, and a stream with the same name in two scopes is two streams.
 */
export type StorageScope = {
  readonly tenant: string;
  readonly app: string;
  readonly namespace: string;
};

/**
 * One stored value.
 *
 * `value` travels as bytes and is not interpreted by the adapter: the domain layer decides whether a
 * row is JSON, a projection or an opaque blob, and an adapter that parsed it would couple itself to
 * one domain. `version` is minted by the adapter on every write and is opaque to callers; it is the
 * value they pass back as `ifVersion`.
 */
export type StorageRow = {
  readonly key: string;
  readonly value: Uint8Array;
  readonly version: string;
};

/** The default page size of `kv.scan` when the caller does not name one. */
export const DEFAULT_SCAN_LIMIT = 100;

/**
 * Options for `kv.put`.
 *
 * `ifVersion` absent means an unconditional overwrite. The empty string means "create only": the
 * write succeeds when the key is absent and throws `StorageConflict` when it is present. Any other
 * string is a compare-and-set against the version a previous read returned.
 */
export type StoragePutOptions = {
  readonly ifVersion?: string;
};

/**
 * Options for `kv.del`.
 *
 * `ifVersion` absent makes a delete of an absent key a no-op. Present, the key must exist and carry
 * exactly that version, or the delete throws `StorageConflict`.
 */
export type StorageDeleteOptions = {
  readonly ifVersion?: string;
};

/**
 * One page request for `kv.scan`.
 *
 * `after` is exclusive: resume strictly after this key, which is the cursor the previous page named
 * as `next`. `limit` must be a positive integer; when absent the adapter applies `DEFAULT_SCAN_LIMIT`.
 */
export type StorageScanPage = {
  readonly after?: string;
  readonly limit?: number;
};

/** One page of a scan, in ascending UTF-8 byte order of key. `next` is absent on the final page. */
export type StorageScanResult = {
  readonly rows: readonly StorageRow[];
  readonly next?: string;
};

/**
 * One record handed to `log.append`, before the adapter assigns its sequence.
 *
 * `key` is the caller's stable identifier for the record and is what `read`'s `afterKey` cursor
 * names. `at` is the caller's timestamp in milliseconds. `payload` is JSON and is stored verbatim.
 */
export type LogEntry = {
  readonly key: string;
  readonly at: number;
  readonly payload: Json;
};

/** One record read back from `log`, carrying the sequence the adapter assigned. */
export type LogRecord = LogEntry & {
  readonly seq: number;
};

/**
 * Options for `log.append`.
 *
 * The key makes the batch idempotent: replaying the same key with the same records returns the
 * original sequences and reports `deduped`. Reusing the key with different records is corruption
 * rather than a retry, and throws `StorageError` with `MG_STORAGE_CONFLICT`.
 */
export type LogAppendOptions = {
  readonly idempotencyKey: string;
};

/** What `log.append` reports: the assigned sequences, in record order, and whether it was a replay. */
export type LogAppendResult = {
  readonly seq: readonly number[];
  readonly deduped: boolean;
};

/**
 * Where `log.read` starts.
 *
 * `seq` is an inclusive lower bound. `afterKey` resumes strictly after the record carrying that key,
 * when the stream has one; an unknown key skips nothing. Both may be supplied, in which case a record
 * must satisfy both to be returned.
 */
export type LogReadFrom = {
  readonly seq?: number;
  readonly afterKey?: string;
};

/**
 * One open handle on one scope.
 *
 * A session is where writes happen and what `close` releases. Closing a session releases only that
 * session: using it afterwards throws `StorageError` with `MG_STORAGE_CLOSED`, and another session on
 * the same adapter keeps working. A session is not a lock — two sessions on one scope see each
 * other's committed writes immediately, and the compare-and-set on `kv.put` is what makes a
 * read-modify-write safe between them.
 */
export interface StorageSession {
  readonly scope: StorageScope;
  readonly kv: {
    get(key: string): Promise<StorageRow | undefined>;
    put(key: string, value: Uint8Array, opts?: StoragePutOptions): Promise<{ version: string }>;
    del(key: string, opts?: StorageDeleteOptions): Promise<void>;
    scan(prefix: string, page?: StorageScanPage): Promise<StorageScanResult>;
  };
  readonly log: {
    append(stream: string, records: readonly LogEntry[], opts: LogAppendOptions): Promise<LogAppendResult>;
    read(stream: string, from?: LogReadFrom, limit?: number): Promise<readonly LogRecord[]>;
  };
  /**
   * Run `fn` against a working copy of the scope and publish its writes together.
   *
   * Present when `capabilities.transactions` is true. A throwing `fn` discards every write, kv and
   * log alike. Nested calls compose: a nested transaction commits into the outer transaction's working
   * copy, and an outer rollback discards it too.
   */
  tx?<T>(fn: (session: StorageSession) => Promise<T>): Promise<T>;
  /** Release this session. Idempotent. */
  close(): Promise<void>;
}

/**
 * What a host implements to plug a storage backend in.
 *
 * `name` is diagnostic and appears in conformance reports; it is not an identifier the domain layer
 * branches on. `open` returns a session for one scope. `close`, when present, releases whatever the
 * adapter itself opened (a connection pool, a file handle); the domain layer only calls it when it
 * owns the adapter.
 */
export interface StorageAdapter {
  readonly name: string;
  readonly capabilities: StorageCapabilities;
  open(scope: StorageScope): Promise<StorageSession>;
  close?(): Promise<void>;
}

/** The JSON-serialisable part of an adapter: what a descriptor schema can validate. */
export type StorageDescriptor = {
  readonly name: string;
  readonly capabilities: StorageCapabilities;
};

/** The failure codes this port raises. `StorageConflict` is the one callers retry on. */
export type StorageErrorCode =
  | 'MG_STORAGE_CONFLICT'
  | 'MG_STORAGE_INVALID'
  | 'MG_STORAGE_CLOSED'
  | 'MG_STORAGE_UNAVAILABLE';

/** The base failure of the storage port. */
export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
  }
}

/**
 * A version precondition failed, or an idempotency key was reused with different content.
 *
 * The fields are what a retry loop needs to tell a lost race from a bug: `expected` is what the
 * caller named (`''` for create-only, the stale version for compare-and-set) and `actual` is what
 * the store held (`''` when the key was absent).
 */
export class StorageConflict extends StorageError {
  readonly key: string;
  readonly expected: string;
  readonly actual: string;

  constructor(key: string, expected: string, actual: string) {
    super(
      'MG_STORAGE_CONFLICT',
      `storage conflict on key "${key}": expected version "${expected.length === 0 ? '(absent)' : expected}", found "${actual.length === 0 ? '(absent)' : actual}"`,
    );
    this.name = 'StorageConflict';
    this.key = key;
    this.expected = expected;
    this.actual = actual;
  }
}

/**
 * No usable engine could be opened for a storage adapter.
 *
 * Distinct from `MG_STORAGE_INVALID`: that code means the caller handed over something malformed,
 * while this one means the machine has no engine the adapter can drive — the fix is to install one
 * or to move to a runtime that ships it, and the message names both the attempted engines and the
 * engine that failed last.
 */
export class StorageUnavailable extends StorageError {
  readonly tried: readonly string[];

  constructor(tried: readonly string[], message: string) {
    super('MG_STORAGE_UNAVAILABLE', message);
    this.name = 'StorageUnavailable';
    this.tried = tried;
  }
}

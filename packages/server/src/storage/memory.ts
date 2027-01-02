/**
 * The reference storage adapter: one process, no disk, gone when it exits.
 *
 * This is the implementation every test and every conformance check runs first, and it is also what
 * a host embeds for a single-process tool that wants the product layers without a database. It is
 * deliberately not clever: a map of maps, an array per stream, and a version counter. Anything a host
 * needs to survive a restart lives in a real adapter, not here.
 *
 * ## The decisions worth knowing
 *
 * 1. **Bytes are copied on the way in and on the way out.** A store that hands back the buffer it
 *    was given is a store where a caller's later mutation changes what was "stored". The reference
 *    adapter copies both directions, and the conformance suite checks both directions.
 * 2. **Versions are minted per write, not per key.** A single counter shared across the adapter means
 *    two writes never produce the same version token even across keys or scopes, so a compare-and-set
 *    that names a version from the wrong key still fails rather than accidentally matching.
 * 3. **Transactions work on a clone.** `tx` clones the scope's state, runs the callback against a
 *    session over the clone, and swaps it in only if the callback resolves. A nested `tx` clones its
 *    parent's working copy, which is why an inner commit that the outer transaction later discards
 *    discards too.
 * 4. **The log is per stream, and the idempotency key is per stream.** Two streams may use the same
 *    idempotency key without colliding, because a key is a retry token for one stream's append.
 * 5. **No capability is advertised that is not implemented.** `timeBuckets` and `textSearch` are
 *    optional push-downs; this adapter leaves them absent so the layers above aggregate and scan.
 */
import type { Json } from '@agentix-e/microglia';
import { canonicalize } from '@agentix-e/microglia/protocol';
import {
  DEFAULT_SCAN_LIMIT,
  StorageConflict,
  StorageError,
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

/** Options for `memoryStorage`. */
export type MemoryStorageOptions = {
  /**
   * Advertise and provide `tx`. When false the session carries no `tx` at all: a transaction is
   * either real or absent, never emulated in a way that would let a caller believe a partial write
   * was atomic. Defaults to true.
   */
  readonly transactions?: boolean;
};

type StoredValue = { readonly value: Uint8Array; readonly version: string };
type StoredRecord = { readonly seq: number; readonly key: string; readonly at: number; readonly payload: Json };
type Idempotent = { readonly fingerprint: string; readonly seqs: readonly number[] };
type StreamState = {
  readonly records: StoredRecord[];
  nextSeq: number;
  readonly idempotency: Map<string, Idempotent>;
};
type ScopeState = {
  readonly values: Map<string, StoredValue>;
  readonly streams: Map<string, StreamState>;
};
type StateCell = { current: ScopeState };

const ENCODER = new TextEncoder();

function createState(): ScopeState {
  return { values: new Map(), streams: new Map() };
}

function cloneState(state: ScopeState): ScopeState {
  const values = new Map<string, StoredValue>();
  for (const [key, stored] of state.values) {
    values.set(key, { value: stored.value.slice(), version: stored.version });
  }
  const streams = new Map<string, StreamState>();
  for (const [name, stream] of state.streams) {
    const idempotency = new Map<string, Idempotent>();
    for (const [key, entry] of stream.idempotency) {
      idempotency.set(key, { fingerprint: entry.fingerprint, seqs: [...entry.seqs] });
    }
    streams.set(name, {
      records: stream.records.map((record) => ({ ...record })),
      nextSeq: stream.nextSeq,
      idempotency,
    });
  }
  return { values, streams };
}

/** Compare two keys by their UTF-8 bytes, which is the order `scan` promises on every adapter. */
function compareKeys(left: string, right: string): number {
  const a = ENCODER.encode(left);
  const b = ENCODER.encode(right);
  const shared = Math.min(a.length, b.length);
  for (let index = 0; index < shared; index += 1) {
    const difference = (a[index] as number) - (b[index] as number);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

function scopeKeyOf(scope: StorageScope): string {
  return JSON.stringify([scope.tenant, scope.app, scope.namespace]);
}

/**
 * A stable fingerprint of one append batch.
 *
 * `canonicalize` sorts object keys, so two batches that differ only in property order are the same
 * batch — which is what a retried request looks like after a JSON round-trip.
 */
function fingerprintOf(records: readonly LogEntry[]): string {
  return JSON.stringify(records.map((record) => [record.key, record.at, canonicalize(record.payload)]));
}

function makeSession(
  scope: StorageScope,
  cell: StateCell,
  nextVersion: () => string,
  transactions: boolean,
): StorageSession {
  let closed = false;
  const ensureOpen = (): void => {
    if (closed) throw new StorageError('MG_STORAGE_CLOSED', 'storage session is closed');
  };

  const kv: StorageSession['kv'] = {
    async get(key: string): Promise<StorageRow | undefined> {
      ensureOpen();
      const stored = cell.current.values.get(key);
      return stored === undefined ? undefined : { key, value: stored.value.slice(), version: stored.version };
    },

    async put(key: string, value: Uint8Array, opts?: StoragePutOptions): Promise<{ version: string }> {
      ensureOpen();
      const current = cell.current.values.get(key);
      const ifVersion = opts?.ifVersion;
      if (ifVersion !== undefined) {
        if (ifVersion === '') {
          if (current !== undefined) throw new StorageConflict(key, '', current.version);
        } else if (current === undefined || current.version !== ifVersion) {
          throw new StorageConflict(key, ifVersion, current?.version ?? '');
        }
      }
      const version = nextVersion();
      cell.current.values.set(key, { value: value.slice(), version });
      return { version };
    },

    async del(key: string, opts?: StorageDeleteOptions): Promise<void> {
      ensureOpen();
      const current = cell.current.values.get(key);
      const ifVersion = opts?.ifVersion;
      if (ifVersion !== undefined && (current === undefined || current.version !== ifVersion)) {
        throw new StorageConflict(key, ifVersion, current?.version ?? '');
      }
      cell.current.values.delete(key);
    },

    async scan(prefix: string, page?: StorageScanPage): Promise<StorageScanResult> {
      ensureOpen();
      const limit = page?.limit ?? DEFAULT_SCAN_LIMIT;
      if (!Number.isInteger(limit) || limit < 1) {
        throw new StorageError(
          'MG_STORAGE_INVALID',
          `scan limit must be a positive integer, received ${String(limit)}`,
        );
      }
      const after = page?.after;
      const entries = [...cell.current.values.entries()]
        .filter(([key]) => key.startsWith(prefix) && (after === undefined || compareKeys(key, after) > 0))
        .sort(([left], [right]) => compareKeys(left, right));
      const take = entries.slice(0, limit);
      const rows: StorageRow[] = take.map(([key, stored]) => ({
        key,
        value: stored.value.slice(),
        version: stored.version,
      }));
      const next = entries.length > limit ? take[take.length - 1]![0] : undefined;
      return next === undefined ? { rows } : { rows, next };
    },
  };

  const log: StorageSession['log'] = {
    async append(stream: string, records: readonly LogEntry[], opts: LogAppendOptions): Promise<LogAppendResult> {
      ensureOpen();
      const streams = cell.current.streams;
      let state = streams.get(stream);
      if (state === undefined) {
        state = { records: [], nextSeq: 1, idempotency: new Map() };
        streams.set(stream, state);
      }
      const fingerprint = fingerprintOf(records);
      const prior = state.idempotency.get(opts.idempotencyKey);
      if (prior !== undefined) {
        if (prior.fingerprint !== fingerprint) {
          throw new StorageError(
            'MG_STORAGE_CONFLICT',
            `idempotency key "${opts.idempotencyKey}" was already used with different content`,
          );
        }
        return { seq: [...prior.seqs], deduped: true };
      }
      const seq: number[] = [];
      for (const record of records) {
        seq.push(state.nextSeq);
        state.records.push({
          seq: state.nextSeq,
          key: record.key,
          at: record.at,
          payload: record.payload,
        });
        state.nextSeq += 1;
      }
      state.idempotency.set(opts.idempotencyKey, { fingerprint, seqs: [...seq] });
      return { seq, deduped: false };
    },

    async read(stream: string, from?: LogReadFrom, limit?: number): Promise<readonly LogRecord[]> {
      ensureOpen();
      const state = cell.current.streams.get(stream);
      if (state === undefined) return [];
      let records: readonly StoredRecord[] = state.records;
      const afterKey = from?.afterKey;
      if (afterKey !== undefined) {
        const index = records.findIndex((record) => record.key === afterKey);
        if (index >= 0) records = records.slice(index + 1);
      }
      const minSeq = from?.seq;
      if (minSeq !== undefined) {
        records = records.filter((record) => record.seq >= minSeq);
      }
      const limited = limit === undefined ? records : records.slice(0, limit);
      return limited.map((record) => ({ ...record }));
    },
  };

  const tx = async <T>(fn: (session: StorageSession) => Promise<T>): Promise<T> => {
    ensureOpen();
    const working: StateCell = { current: cloneState(cell.current) };
    const inner = makeSession(scope, working, nextVersion, transactions);
    const result = await fn(inner);
    cell.current = working.current;
    return result;
  };

  const close = (): Promise<void> => {
    closed = true;
    return Promise.resolve();
  };

  return {
    scope,
    kv,
    log,
    close,
    ...(transactions ? { tx } : {}),
  };
}

/**
 * Create an in-process storage adapter.
 *
 * The adapter keeps state per scope for as long as the adapter object is alive. Two adapters are two
 * independent stores, which is what makes one test file safe to run against another's leftovers: a
 * test that wants a clean store calls `memoryStorage()` rather than clearing a shared one.
 */
export function memoryStorage(options?: MemoryStorageOptions): StorageAdapter {
  const transactions = options?.transactions ?? true;
  const cells = new Map<string, StateCell>();
  let versionCounter = 0;
  const nextVersion = (): string => {
    versionCounter += 1;
    return `v${String(versionCounter)}`;
  };
  return {
    name: 'memory',
    capabilities: { transactions, rangeScan: true },
    async open(scope: StorageScope): Promise<StorageSession> {
      const violations = checkStorageScope(scope);
      if (violations.length > 0) {
        const detail = violations.map((violation) => `${violation.path} ${violation.message}`).join('; ');
        throw new StorageError('MG_STORAGE_INVALID', `invalid storage scope: ${detail}`);
      }
      const key = scopeKeyOf(scope);
      let cell = cells.get(key);
      if (cell === undefined) {
        cell = { current: createState() };
        cells.set(key, cell);
      }
      return makeSession(scope, cell, nextVersion, transactions);
    },
  };
}

/**
 * The control-plane store port.
 *
 * A control plane is a pure function over state, and this is where the state lives. The shape is a
 * deliberate structural copy of `cortex-core`'s `Storage` — `(table, key, value)` rows, a predicate
 * with a key prefix and tags, a transaction callback, `close` — so that a host already running cortex
 * can point one adapter at one database and have both halves read the same tables.
 *
 * Two methods are added rather than copied, and both are additions a control plane cannot do without:
 *
 *  - `appendEvent` / `listEvents`: the event log is the state's only trustworthy source. A store that
 *    can write rows but not the log can commit half a command, and the half it loses is the half that
 *    makes the state recoverable.
 *  - `StoreTransaction.appendEvent`: the same argument, one level down. A transaction that can write
 *    rows and not the log lets a crash leave the rows of an unlogged command behind.
 *
 * One shape is deliberately *not* copied. `Storage.query` returns values; this port returns rows that
 * carry their key. A listing that cannot name its rows forces a second lookup per row, and every
 * caller here (a cycle's runs, a family's prompt versions) needs the name.
 *
 * Everything is asynchronous, including `get`: the local adapters answer immediately, and a signature
 * that promises synchronicity would have to be broken by the first adapter that talks to a socket.
 */
import type { Json } from '../protocol/index.js';

/** One stored row. The key travels with the value because every listing here names what it found. */
export type StoreRow<T = Json> = {
  readonly key: string;
  readonly value: T;
};

/**
 * What a listing may be narrowed by.
 *
 * `keyPrefix` and `tags` are conjunctive, and `limit`/`offset` are applied after both: a predicate
 * that filtered after paginating would return short pages for reasons the caller cannot see.
 */
export type StorePredicate = {
  readonly keyPrefix?: string;
  readonly tags?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
};

export type PutOptions = {
  /** Labels a listing can select on. Replaced wholesale on every `put`, never merged. */
  readonly tags?: readonly string[];
};

/**
 * The event envelope.
 *
 * `payload` is the normalised command and `outcome` is what the caller received, both canonical JSON:
 * the log has to be replayable by a build that is not the one that wrote it, so it may not carry
 * anything a parser cannot reconstruct — no class instances, no `undefined`, no functions.
 *
 * `topic` is a plain string here rather than the command union, because this module sits *below* the
 * control plane: the port must be implementable without importing the thing that uses it. The
 * control plane narrows it, and refuses an envelope whose topic it does not know.
 *
 * `stateHash` and `effectHash` are the two claims that make replay a check rather than a hope: after
 * re-applying an event, both must reproduce bit for bit, or the log and the code have diverged.
 */
export type StoreEvent = {
  readonly seq: number;
  readonly at: number;
  readonly topic: string;
  readonly payload: Json;
  readonly outcome: Json;
  readonly stateHash: string;
  readonly effectHash: string;
};

export type EventFilter = {
  /** Inclusive lower bound on `seq`. */
  readonly since?: number;
  readonly topic?: string;
  readonly limit?: number;
};

/** The writes a transaction offers. Reads are here so a decision can be made inside one. */
export interface StoreTransaction {
  put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void>;
  get<T>(table: string, key: string): Promise<T | undefined>;
  del(table: string, key: string): Promise<void>;
  appendEvent(event: StoreEvent): Promise<void>;
}

export interface ControlPlaneStore {
  get<T>(table: string, key: string): Promise<T | undefined>;
  put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void>;
  del(table: string, key: string): Promise<void>;
  query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]>;
  /**
   * Append one event.
   *
   * The sequence is checked rather than assigned: a gap means a write was lost, and a duplicate means
   * a retry. An identical duplicate is a no-op — every adapter in this repository retries a failed
   * append, and a log that grows a second copy of the same event is a log whose replay double-counts.
   * A duplicate that differs in content is corruption, and says so.
   */
  appendEvent(event: StoreEvent): Promise<void>;
  listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]>;
  transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

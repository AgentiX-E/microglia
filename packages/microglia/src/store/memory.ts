/**
 * The in-memory control-plane store.
 *
 * This is the reference adapter, and it is also the one a test uses to prove a rule before a database
 * is asked to honour it. It therefore implements the port from scratch rather than sharing a base
 * class with the JSONL adapter: two independent implementations that produce the same `stateHash` is
 * evidence, and two subclasses of one implementation agreeing with each other is not.
 *
 * `transaction` copies the tables and restores them on a throw. A copy is affordable here because the
 * control plane's state is small — thousands of rows, not millions — and the alternative (an undo log)
 * is a second implementation of the thing being tested.
 */
import { MicrogliaError, canonicalize } from '../protocol/index.js';
import type { Json } from '../protocol/index.js';
import type {
  ControlPlaneStore,
  EventFilter,
  PutOptions,
  StoreEvent,
  StorePredicate,
  StoreRow,
  StoreTransaction,
} from './port.js';

type Stored = { readonly value: Json; readonly tags: readonly string[] };

export class MemoryStore implements ControlPlaneStore {
  private tables = new Map<string, Map<string, Stored>>();
  private events: StoreEvent[] = [];
  private closed = false;

  private ensureOpen(operation: string): void {
    if (this.closed) {
      throw new MicrogliaError('MG_E_STORE_IO', `store is closed: ${operation}`);
    }
  }

  private tableOf(name: string): Map<string, Stored> {
    let rows = this.tables.get(name);
    if (rows === undefined) {
      rows = new Map();
      this.tables.set(name, rows);
    }
    return rows;
  }

  public async get<T>(table: string, key: string): Promise<T | undefined> {
    this.ensureOpen('get');
    const stored = this.tables.get(table)?.get(key);
    return stored === undefined ? undefined : (stored.value as unknown as T);
  }

  public async put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void> {
    this.ensureOpen('put');
    this.tableOf(table).set(key, { value: value as Json, tags: options?.tags ?? [] });
  }

  public async del(table: string, key: string): Promise<void> {
    this.ensureOpen('del');
    this.tables.get(table)?.delete(key);
  }

  public async query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> {
    this.ensureOpen('query');
    const rows = this.tables.get(table);
    if (rows === undefined) return [];
    const prefix = predicate?.keyPrefix;
    const tags = predicate?.tags ?? [];
    const matched = [...rows.entries()]
      .filter(([key]) => prefix === undefined || key.startsWith(prefix))
      .filter(([, stored]) => tags.every((tag) => stored.tags.includes(tag)))
      // No three-way comparator: a `Map`'s keys are unique, so the equal case cannot arise, and a branch
      // that cannot fire is a line that reads as sorting and behaves as a comment.
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, stored]) => ({ key, value: stored.value as unknown as T }));
    return windowOf(matched, predicate);
  }

  public async appendEvent(event: StoreEvent): Promise<void> {
    this.ensureOpen('appendEvent');
    this.log(event);
  }

  public async listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]> {
    this.ensureOpen('listEvents');
    const since = filter?.since ?? Number.NEGATIVE_INFINITY;
    const matched = this.events.filter(
      (event) => event.seq >= since && (filter?.topic === undefined || event.topic === filter.topic),
    );
    return filter?.limit === undefined ? matched : matched.slice(0, filter.limit);
  }

  public async transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    this.ensureOpen('transaction');
    const tables = this.tables;
    const events = this.events;
    // A copy, not a view: the callback writes through the live store — so a read inside the
    // transaction sees its own writes — and the copy is what gets restored on a throw.
    this.tables = new Map(
      [...tables].map(([name, rows]) => [name, new Map([...rows].map(([key, stored]) => [key, stored]))]),
    );
    this.events = [...events];
    try {
      return await fn(this.handle());
    } catch (error) {
      this.tables = tables;
      this.events = events;
      throw error;
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
  }

  /** The handle a transaction callback receives: the same writes, without opening a second one. */
  private handle(): StoreTransaction {
    return {
      put: (table, key, value, options) => this.put(table, key, value, options),
      get: <T>(table: string, key: string): Promise<T | undefined> => this.get<T>(table, key),
      del: (table, key) => this.del(table, key),
      appendEvent: (event) => this.appendEvent(event),
    };
  }

  /**
   * Append with the sequence rules: a gap is a lost write, an identical duplicate is a retry, and a
   * duplicate that differs in content is corruption. The last two are one branch apart and have
   * opposite remedies — retry, or restore a backup — so they are reported as two errors.
   */
  private log(event: StoreEvent): void {
    const last = this.events[this.events.length - 1];
    if (last === undefined) {
      if (event.seq !== 1) {
        throw new MicrogliaError('MG_E_STORE_CORRUPT', `the first event has seq ${event.seq}, not 1`, {
          seq: event.seq,
        });
      }
    } else if (event.seq === last.seq) {
      if (canonicalize(eventOf(last)) === canonicalize(eventOf(event))) return;
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} was already appended with different content`,
        { seq: event.seq },
      );
    } else if (event.seq !== last.seq + 1) {
      throw new MicrogliaError('MG_E_STORE_CORRUPT', `event ${event.seq} follows ${last.seq}: the log has a gap`, {
        seq: event.seq,
        last: last.seq,
      });
    }
    this.events.push(event);
  }
}

/** The event as canonical JSON — key order is normalised, so two spellings of one event compare equal. */
export function eventOf(event: StoreEvent): Json {
  return [
    event.seq,
    event.at,
    event.topic,
    event.payload,
    event.outcome,
    event.stateHash,
    event.effectHash,
  ];
}

/** `offset` then `limit`, in that order: a predicate that paginated before filtering would return short pages. */
export function windowOf<T>(rows: readonly StoreRow<T>[], predicate?: StorePredicate): readonly StoreRow<T>[] {
  const offset = predicate?.offset ?? 0;
  const limit = predicate?.limit;
  const from = rows.slice(offset);
  return limit === undefined ? from : from.slice(0, limit);
}

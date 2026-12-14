/**
 * The append-only JSONL store.
 *
 * The format is one JSON object per line, and the whole state is a fold over those lines:
 *
 *   {"v":1,"t":"event","event":{...}}                         the command, its outcome, its two hashes
 *   {"v":1,"t":"put","table":"dataset","key":"ds_1","value":{...},"tags":["dataset"]}
 *   {"v":1,"t":"del","table":"pointer","key":"live"}
 *
 * A transaction writes its `event` line **before** its row lines. The log is the truth and the rows are
 * a projection, so the two possible torn states are not equally bad: an event whose rows are missing is
 * repaired by replaying the log, while rows whose event is missing are a state that no replay can
 * explain. The cheaper failure is the one to design for.
 *
 * This adapter holds no file handle. Persistence is a `LineSink` — two methods — because the SDK is
 * bundled for the browser and `node:fs` in a shared module is a build error in a page. The filesystem
 * sink ships with the server package, where a `node:` import is the point rather than a leak.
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
import { eventOf, windowOf } from './memory.js';

/** The two operations a JSONL log needs from whatever holds it. */
export type LineSink = {
  append(line: string): Promise<void>;
  read(): Promise<readonly string[]>;
};

type Stored = { readonly value: Json; readonly tags: readonly string[] };

/** Event lines flush first; everything else keeps its order. */
const rank = (line: Line): number => (line.t === 'event' ? 0 : 1);

type Line =
  | { readonly v: 1; readonly t: 'event'; readonly event: StoreEvent }
  | {
      readonly v: 1;
      readonly t: 'put';
      readonly table: string;
      readonly key: string;
      readonly value: Json;
      readonly tags: readonly string[];
    }
  | { readonly v: 1; readonly t: 'del'; readonly table: string; readonly key: string };

export class JsonlStore implements ControlPlaneStore {
  private readonly sink: LineSink;
  private tables = new Map<string, Map<string, Stored>>();
  private events: StoreEvent[] = [];
  private pending: Line[] = [];
  private closed = false;

  private constructor(sink: LineSink) {
    this.sink = sink;
  }

  /** Read the log back into memory. The sequence rules apply here too, so a truncated log fails loudly. */
  public static async open(sink: LineSink): Promise<JsonlStore> {
    const store = new JsonlStore(sink);
    const lines = await sink.read();
    lines.forEach((text, index) => store.applyLine(text, index + 1));
    return store;
  }

  private ensureOpen(operation: string): void {
    if (this.closed) {
      throw new MicrogliaError('MG_E_STORE_IO', `store is closed: ${operation}`);
    }
  }

  public async get<T>(table: string, key: string): Promise<T | undefined> {
    this.ensureOpen('get');
    const stored = this.tables.get(table)?.get(key);
    return stored === undefined ? undefined : (stored.value as unknown as T);
  }

  public async put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void> {
    this.ensureOpen('put');
    return this.emit({
      v: 1,
      t: 'put',
      table,
      key,
      value: value as Json,
      tags: options?.tags ?? [],
    });
  }

  public async del(table: string, key: string): Promise<void> {
    this.ensureOpen('del');
    return this.emit({ v: 1, t: 'del', table, key });
  }

  public async query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> {
    this.ensureOpen('query');
    const rows = this.tables.get(table);
    if (rows === undefined) return [];
    const prefix = predicate?.keyPrefix;
    const tags = predicate?.tags ?? [];
    const matched: StoreRow<T>[] = [];
    for (const key of [...rows.keys()].sort()) {
      const stored = rows.get(key) as Stored;
      if (prefix !== undefined && !key.startsWith(prefix)) continue;
      if (!tags.every((tag) => stored.tags.includes(tag))) continue;
      matched.push({ key, value: stored.value as unknown as T });
    }
    return windowOf(matched, predicate);
  }

  public async appendEvent(event: StoreEvent): Promise<void> {
    this.ensureOpen('appendEvent');
    return this.emit({ v: 1, t: 'event', event });
  }

  public async listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]> {
    this.ensureOpen('listEvents');
    const since = filter?.since ?? Number.NEGATIVE_INFINITY;
    const matched = this.events.filter(
      (event) => event.seq >= since && (filter?.topic === undefined || event.topic === filter.topic),
    );
    return filter?.limit === undefined ? matched : matched.slice(0, filter.limit);
  }

  /**
   * Buffer a transaction, then flush it as one batch.
   *
   * The buffer is applied to memory as it is built, so a read inside the callback sees the writes; a
   * throw restores both the buffer and the memory, so nothing reaches the sink. The flush itself is
   * line by line and cannot be atomic across a crash — which is why the event line goes first.
   */
  public async transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    this.ensureOpen('transaction');
    const tables = this.tables;
    const events = this.events;
    const buffering = this.buffering;
    const pending = this.pending;
    this.tables = new Map(
      [...tables].map(([name, rows]) => [name, new Map([...rows].map(([key, stored]) => [key, stored]))]),
    );
    this.events = [...events];
    this.buffering = true;
    this.pending = [];
    try {
      const result = await fn(this.handle());
      // Event lines first: a flush that a crash interrupts leaves a log whose rows can be replayed,
      // rather than rows that no log explains.
      const batch = [...this.pending].sort((a, b) => rank(a) - rank(b));
      this.buffering = buffering;
      this.pending = pending;
      for (const line of batch) await this.sink.append(JSON.stringify(line));
      return result;
    } catch (error) {
      this.tables = tables;
      this.events = events;
      this.buffering = buffering;
      this.pending = pending;
      throw error;
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
  }

  private handle(): StoreTransaction {
    return {
      put: (table, key, value, options) => this.put(table, key, value, options),
      get: <T>(table: string, key: string): Promise<T | undefined> => this.get<T>(table, key),
      del: (table, key) => this.del(table, key),
      appendEvent: (event) => this.appendEvent(event),
    };
  }

  private async emit(line: Line): Promise<void> {
    if (this.buffering) {
      this.pending.push(line);
      this.apply(line);
      return;
    }
    // The log first, then memory: a sink that refuses leaves nothing in memory that the log cannot
    // justify, which is the only ordering in which an IO error is recoverable.
    await this.sink.append(JSON.stringify(line));
    this.apply(line);
  }

  private buffering = false;

  private apply(line: Line): void {
    switch (line.t) {
      case 'put': {
        let rows = this.tables.get(line.table);
        if (rows === undefined) {
          rows = new Map();
          this.tables.set(line.table, rows);
        }
        rows.set(line.key, { value: line.value, tags: line.tags });
        return;
      }
      case 'del': {
        this.tables.get(line.table)?.delete(line.key);
        return;
      }
      case 'event': {
        this.log(line.event);
        return;
      }
    }
  }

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

  private applyLine(text: string, lineNumber: number): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new MicrogliaError('MG_E_STORE_CORRUPT', `line ${lineNumber} is not JSON`, { line: lineNumber });
    }
    const line = parsed as Partial<Line> & { readonly v?: number };
    if (line.v !== 1 || (line.t !== 'put' && line.t !== 'del' && line.t !== 'event')) {
      throw new MicrogliaError('MG_E_STORE_CORRUPT', `line ${lineNumber} is not a known record`, {
        line: lineNumber,
      });
    }
    this.apply(line as Line);
  }
}

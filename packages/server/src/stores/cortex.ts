/**
 * Cortex projection adapter.
 *
 * ## What this proves, and what it does not
 *
 * Cortex is not published on npm (verified: every `@agentix-e/cortex-*`
 * package returns 404 from the registry), so this adapter is written against
 * the **structural** `Storage` contract documented in `cortex-core`: a
 * table-oriented KV with `put/get/del/query`. A fake storage in the tests
 * stands in for `SqliteStorage`; nothing here depends on a package that cannot
 * be installed.
 *
 * The projection is deliberate rather than a re-implementation:
 *
 *   microglia KnowledgeItem  ->  cortex MemoryValue   (cognitive layer input)
 *   microglia evidence/scope ->  tags                  (retrieval + audit)
 *   microglia validity       ->  Fact                  (bitemporal projection)
 *
 * Microglia keeps its own journal as the operational source of truth. Cortex
 * receives a projection so its value gates, FSRS scheduling and contradiction
 * resolution can run over the same knowledge — not so that Cortex becomes the
 * feedback ledger, which it has no schema for.
 */
import { MicrogliaError } from '@agentix-e/microglia';
import { canonicalize } from '@agentix-e/microglia/protocol';
import { eventOf, windowOf } from '@agentix-e/microglia/store';
import {
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  tagsOf,
  toCortexFact,
  toCortexMemory,
  type CortexMemoryValue,
  type CortexStorage,
  type CortexTransaction,
} from '@agentix-e/microglia/memory';
import type { KnowledgeItem } from '@agentix-e/microglia';
import type {
  ControlPlaneStore,
  EventFilter,
  PutOptions,
  StoreEvent,
  StorePredicate,
  StoreRow,
  StoreTransaction,
} from '@agentix-e/microglia/store';

/**
 * Re-exported from `@agentix-e/microglia/memory`.
 *
 * The structural copy moved down in R306 when the journal became its second reader: one copy of a foreign
 * contract, two adapters, and the conformance lane comparing it against the real build. The names are kept
 * here so an existing `import { cortexStore, type CortexStorage } from '…/stores'` line still compiles.
 */
export {
  CORTEX_ADMIT_THRESHOLD,
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  tagsOf,
  toCortexFact,
  toCortexMemory,
  type CortexFact,
  type CortexMemoryValue,
  type CortexPutOptions,
  type CortexQueryPredicate,
  type CortexStorage,
  type CortexTransaction,
} from '@agentix-e/microglia/memory';

export type ProjectionOptions = {
  readonly storage: CortexStorage;
  /** Source label recorded on every projected memory. Defaults to `microglia`. */
  readonly source?: string;
};

export class CortexProjection {
  private readonly storage: CortexStorage;
  private readonly source: string;

  public constructor(options: ProjectionOptions) {
    this.storage = options.storage;
    this.source = options.source ?? 'microglia';
  }

  /** Idempotent: projecting the same item twice leaves one memory and one fact. */
  public async project(item: KnowledgeItem): Promise<void> {
    if (!item.namespace) {
      throw new Error('Cannot project knowledge without a namespace');
    }
    await this.storage.put(CORTEX_MEMORY_TABLE, item.id, toCortexMemory(item, this.source), {
      tags: tagsOf(item),
    });
    await this.storage.put(CORTEX_FACT_TABLE, `${item.id}:fact`, toCortexFact(item), {
      tags: tagsOf(item),
    });
  }

  public async projectAll(items: readonly KnowledgeItem[]): Promise<number> {
    for (const item of items) await this.project(item);
    return items.length;
  }

  /** Reads back from cortex's table, proving the projection is inspectable. */
  public read(id: string): Promise<CortexMemoryValue | undefined> {
    return this.storage.get<CortexMemoryValue>(CORTEX_MEMORY_TABLE, id);
  }

  /** Items cortex may act on: those its own write gate would admit. */
  public async admitted(
    namespace: string,
    threshold = 0.5,
  ): Promise<readonly CortexMemoryValue[]> {
    const rows = await this.storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE, {
      tags: [`ns:${namespace}`],
    });
    return rows.filter((memory) => memory.value >= threshold);
  }

  public async remove(item: KnowledgeItem): Promise<void> {
    await this.storage.del(CORTEX_MEMORY_TABLE, item.id);
    await this.storage.del(CORTEX_FACT_TABLE, `${item.id}:fact`);
  }
}

/**
 * The control plane's rows, kept in cortex's storage.
 *
 * ## Why this is not the projection adapter again
 *
 * `CortexProjection` pushes knowledge *into* cortex so cortex's own value gate, scheduling and
 * contradiction resolution can run over it. This is the other direction: it is a `ControlPlaneStore`,
 * so a host that already runs cortex keeps the flywheel's ledger in the database it already has instead
 * of standing up a second one. One connection, two halves — the reason the port is a structural copy of
 * `Storage` in the first place.
 *
 * ## Three mapping decisions
 *
 * 1. **A row is a value that carries its key.** `Storage.query` returns values, and the port promises
 *    rows that name themselves, so the envelope is `{ k, v }`. Nothing else about the value is touched:
 *    a `put` stores what it was given, and a `get` returns it byte for byte after one JSON round trip.
 *
 * 2. **Filtering is cortex's, ordering is ours.** Tags and the key prefix are pushed into cortex's
 *    predicate, because that is what its filter is for. The *order* is not: `Storage.query` does not
 *    promise one, so sorting and paging happen here — which means a page reads the whole table. That
 *    cost is stated rather than hidden: a page whose contents depended on the engine's row order would
 *    be a page that changes when the engine vacuumed.
 *
 * 3. **The log keeps its head in a row.** `appendEvent` needs the last `seq` inside the same
 *    transaction as the append, and a `select max` is not something cortex's predicate can express. The
 *    head row is that `seq`, written in the same transaction as the event it names, so a crash cannot
 *    leave the head ahead of the log.
 */
const CONTROL_ROWS = 'control_rows';
const CONTROL_EVENTS = 'control_events';
const CONTROL_META = 'control_meta';
const LOG_HEAD = 'log-head';
const ROW_TAG = 'cp:row';
const EVENT_TAG = 'cp:event';

type RowEnvelope = { readonly k: string; readonly v: unknown };

/** The three methods a scope offers: the storage itself, or a transaction over it. */
type CortexScope = Pick<CortexTransaction, 'put' | 'get' | 'del'>;

const rowKey = (table: string, key: string): string => `${table}\u0001${key}`;

/** Zero-padded so a key-prefix listing of the log is in `seq` order even before it is sorted. */
const eventKey = (seq: number): string => `ev:${String(seq).padStart(12, '0')}`;

export class CortexStore implements ControlPlaneStore {
  private readonly storage: CortexStorage;
  private closed = false;
  /** The open transaction, if a callback is running. A nested `transaction` joins it. */
  private open: CortexTransaction | undefined;

  private constructor(storage: CortexStorage) {
    this.storage = storage;
  }

  /** No schema to apply: cortex's storage is schema-less, and an unwritten table is an empty one. */
  public static of(storage: CortexStorage): CortexStore {
    return new CortexStore(storage);
  }

  public async get<T>(table: string, key: string): Promise<T | undefined> {
    this.ensureOpen('get');
    return this.read<T>(this.storage, table, key);
  }

  public async put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void> {
    this.ensureOpen('put');
    await this.write(this.storage, table, key, value, options?.tags ?? []);
  }

  public async del(table: string, key: string): Promise<void> {
    this.ensureOpen('del');
    await this.storage.del(CONTROL_ROWS, rowKey(table, key));
  }

  public async query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> {
    this.ensureOpen('query');
    const tags = [ROW_TAG, `t:${table}`, ...(predicate?.tags ?? []).map((tag) => `g:${tag}`)];
    const prefix = predicate?.keyPrefix;
    const rows = await this.storage.query<RowEnvelope>(CONTROL_ROWS, {
      tags,
      ...(prefix === undefined ? {} : { keyPrefix: `${table}\u0001${prefix}` }),
    });
    const matched = rows
      .map((row) => ({ key: row.k, value: row.v as T }))
      // Keys are unique, so the equal case cannot arise; a three-way comparator would be a branch that
      // reads as sorting and can never fire.
      .sort((a, b) => (a.key < b.key ? -1 : 1));
    return windowOf(matched, predicate);
  }

  public async appendEvent(event: StoreEvent): Promise<void> {
    this.ensureOpen('appendEvent');
    if (this.open !== undefined) {
      await this.append(this.open, event);
      return;
    }
    await this.storage.transaction(async (tx) => {
      await this.append(tx, event);
    });
  }

  public async listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]> {
    this.ensureOpen('listEvents');
    const rows = await this.storage.query<StoreEvent>(CONTROL_EVENTS, { tags: [EVENT_TAG] });
    const ordered = rows
      .slice()
      .sort((a, b) => a.seq - b.seq)
      .filter(
        (event) =>
          event.seq >= (filter?.since ?? 0) &&
          (filter?.topic === undefined || event.topic === filter.topic),
      );
    return filter?.limit === undefined ? ordered : ordered.slice(0, filter.limit);
  }

  public async transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    this.ensureOpen('transaction');
    if (this.open !== undefined) return fn(this.handle(this.open));
    return this.storage.transaction(async (tx) => {
      this.open = tx;
      try {
        return await fn(this.handle(tx));
      } finally {
        this.open = undefined;
      }
    });
  }

  public async close(): Promise<void> {
    // The cortex storage's lifetime belongs to the caller: it holds the memories as well as this
    // ledger, and a control plane that closed it would take the host's memory layer down with it.
    this.closed = true;
  }

  private ensureOpen(operation: string): void {
    if (this.closed) {
      throw new MicrogliaError('MG_E_STORE_IO', `store is closed: ${operation}`);
    }
  }

  private async read<T>(scope: CortexScope, table: string, key: string): Promise<T | undefined> {
    const row = await scope.get<RowEnvelope>(CONTROL_ROWS, rowKey(table, key));
    return row === undefined ? undefined : (row.v as T);
  }

  private async write(
    scope: CortexScope,
    table: string,
    key: string,
    value: unknown,
    tags: readonly string[],
  ): Promise<void> {
    if (value === undefined) {
      // The same refusal the SQL adapters make, for the same reason: a row whose value is `undefined`
      // is a row that reads back as absent.
      throw new MicrogliaError(
        'MG_E_STORE_IO',
        'a value that is undefined cannot be stored: JSON has no such value',
      );
    }
    const envelope: RowEnvelope = { k: key, v: value };
    await scope.put(CONTROL_ROWS, rowKey(table, key), envelope, {
      tags: [ROW_TAG, `t:${table}`, ...tags.map((tag) => `g:${tag}`)],
    });
  }

  /**
   * The sequence rules, with the head read inside the transaction that the append belongs to. The
   * messages are the ones the port's conformance suite asserts, because an adapter that satisfied the
   * suite with its own wording would be an adapter the suite could not compare.
   */
  private async append(scope: CortexScope, event: StoreEvent): Promise<void> {
    const head = await scope.get<{ readonly seq: number }>(CONTROL_META, LOG_HEAD);
    const last = head?.seq;
    if (last === undefined) {
      if (event.seq !== 1) {
        throw new MicrogliaError('MG_E_STORE_CORRUPT', `the first event has seq ${event.seq}, not 1`, {
          seq: event.seq,
        });
      }
    } else if (event.seq === last) {
      const stored = await scope.get<StoreEvent>(CONTROL_EVENTS, eventKey(last));
      if (stored === undefined) {
        // A head that names an event nobody kept. Not a retry and not a duplicate: the log lost a row,
        // and the two remedies (retry, restore) are different enough to need different messages.
        throw new MicrogliaError(
          'MG_E_STORE_CORRUPT',
          `the log head names event ${last}, but the log has none`,
          { seq: event.seq, last },
        );
      }
      if (canonicalize(eventOf(stored)) === canonicalize(eventOf(event))) return;
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} was already appended with different content`,
        { seq: event.seq },
      );
    } else if (event.seq !== last + 1) {
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} follows ${last}: the log has a gap`,
        { seq: event.seq, last },
      );
    }
    await scope.put(CONTROL_EVENTS, eventKey(event.seq), event, { tags: [EVENT_TAG] });
    await scope.put(CONTROL_META, LOG_HEAD, { seq: event.seq }, { tags: ['cp:log'] });
  }

  private handle(scope: CortexScope): StoreTransaction {
    return {
      put: (table, key, value, options) => this.write(scope, table, key, value, options?.tags ?? []),
      get: <T>(table: string, key: string): Promise<T | undefined> => this.read<T>(scope, table, key),
      del: (table, key) => scope.del(CONTROL_ROWS, rowKey(table, key)),
      appendEvent: (event) => this.append(scope, event),
    };
  }
}

/** The control-plane store over a cortex `Storage`. */
export function cortexStore(storage: CortexStorage): CortexStore {
  return CortexStore.of(storage);
}

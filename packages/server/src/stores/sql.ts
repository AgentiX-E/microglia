/**
 * One SQL store, two dialects, no ORM.
 *
 * ## Why one implementation and two dialects rather than two adapters
 *
 * SQLite and Postgres differ in exactly one thing this store cares about: how a parameter is spelled
 * (`?` versus `$1`). Everything else — the schema, the upsert, the prefix predicate, the sequence
 * check — is the same text. Two files would be two chances to disagree about whether a failed
 * transaction rolls back, and the disagreement would be invisible because each copy passes its own
 * tests.
 *
 * That claim is not a hope: the Postgres dialect's statements are executed, unmodified, against a real
 * SQLite engine in the tests, because SQLite accepts `$1` as a named parameter. What that proves is
 * syntax and parameter binding, not Postgres' type system — see `pg.ts` for the line between them.
 *
 * ## The driver, and why it is four methods
 *
 * `exec` / `run` / `all` / optional `close` is cortex's `SqlSession` shape, deliberately: one object
 * can drive cortex's `SqlStorage` and this store, so a host that already has a connection has one
 * connection. `exec` carries DDL and `begin`/`commit`/`rollback`, because those are the statements a
 * driver cannot parameterise and therefore cannot express through `run`.
 *
 * ## Three behaviours worth reading before changing anything
 *
 * 1. **A prefix predicate is `substr(k, 1, n) = p`, not `LIKE p || '%'`.** SQLite's `LIKE` folds ASCII
 *    case and Postgres' does not, so the same text would mean two different predicates. `substr` is
 *    case-sensitive on both, needs no escaping of `%` or `_`, and is therefore the only spelling that
 *    cannot be wrong on one engine and right on the other.
 *
 * 2. **Every write outside a transaction opens one.** Tags live in their own table, so a `put` that
 *    wrote the row and then failed on the tags would leave a row listed under a name it no longer
 *    has. Units of work are queued rather than interleaved because `BEGIN`/`COMMIT` are connection
 *    state, not statement state.
 *
 * 3. **`seq` and `at` are read back through `Number`.** They are `bigint` columns because `at` is
 *    milliseconds and exceeds a 32-bit integer; node-postgres returns a bigint as a *string*, so a
 *    cast-free read would hand the caller `"1"` where the port promises `1`, and the first comparison
 *    against a number would fail with a message about nothing.
 */
import { canonicalize } from '@agentix-e/microglia/protocol';
import { MicrogliaError } from '@agentix-e/microglia';
import { eventOf } from '@agentix-e/microglia/store';
import type {
  ControlPlaneStore,
  EventFilter,
  PutOptions,
  StoreEvent,
  StorePredicate,
  StoreRow,
  StoreTransaction,
} from '@agentix-e/microglia/store';

/** What a driver may bind. `Json` values travel as text; see `encode`. */
export type SqlValue = string | number | null;

export type SqlRow = Readonly<Record<string, SqlValue>>;

/** The four methods a connection has to offer. cortex's `SqlSession` is this shape minus nothing. */
export interface SqlDriver {
  /** DDL, and `begin` / `commit` / `rollback`. No parameters, by construction. */
  exec(sql: string): Promise<void>;
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
  all(sql: string, params: readonly SqlValue[]): Promise<readonly SqlRow[]>;
  /** Absent when the caller owns the connection. Called by `close()` when present. */
  close?(): Promise<void> | void;
}

export type SqlDialect = {
  readonly name: 'sqlite' | 'postgres';
  /** The spelling of the `position`-th (1-based) parameter. */
  readonly placeholder: (position: number) => string;
};

/** `?` for SQLite. Positional, so the *n*-th call is the *n*-th `?`. */
export const SQLITE: SqlDialect = { name: 'sqlite', placeholder: () => '?' };

/** `$n` for Postgres. Explicit, so the order of the calls does not have to match the order of use. */
export const POSTGRES: SqlDialect = {
  name: 'postgres',
  placeholder: (position) => `$${String(position)}`,
};

const ROWS = 'cp_row';
const TAGS = 'cp_tag';
const LOG = 'cp_event';

/**
 * The schema, in one string because `exec` accepts a script.
 *
 * `bigint` for `seq` and `at`: SQLite maps any type name containing `INT` to integer affinity, and
 * Postgres needs the width because a millisecond timestamp does not fit in `integer`.
 */
const SCHEMA = [
  `create table if not exists ${ROWS} (tbl text not null, k text not null, v text not null, primary key (tbl, k))`,
  `create table if not exists ${TAGS} (tbl text not null, k text not null, tag text not null, primary key (tbl, k, tag))`,
  `create table if not exists ${LOG} (seq bigint not null primary key, at bigint not null, topic text not null, payload text not null, outcome text not null, state_hash text not null, effect_hash text not null)`,
].join(';\n');

/**
 * Larger than any table this store will hold, and valid in both engines' `LIMIT`.
 *
 * `Number.MAX_SAFE_INTEGER` rather than 2^63-1: the sentinel is written as SQL text, and a value above
 * 2^53 is not representable as a JavaScript number — binding one is how SQLite answers "datatype
 * mismatch" to a page with an offset and no limit.
 */
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * A statement under construction: SQL with placeholders, and the parameters in the order they were
 * asked for. The caller writes `b.add(x)` inside the template and never counts positions by hand.
 */
class Bound {
  private readonly values: SqlValue[] = [];

  public constructor(private readonly dialect: SqlDialect) {}

  public add(value: SqlValue): string {
    this.values.push(value);
    return this.dialect.placeholder(this.values.length);
  }

  public get params(): readonly SqlValue[] {
    return this.values;
  }

  /**
   * `limit`/`offset`, or nothing when neither was asked for.
   *
   * Both are written as SQL text rather than bound: they are counts, not values, and a bound count is
   * a count that can arrive as a float or a string. `whole` is the check that keeps them what they are.
   */
  public page(limit: number | undefined, offset: number | undefined): string {
    if (limit === undefined && offset === undefined) return '';
    // An offset without a limit is a page that starts somewhere and never ends, which SQL spells with
    // a limit nobody reaches rather than with a second clause.
    return ` limit ${whole(limit ?? NO_LIMIT)} offset ${whole(offset ?? 0)}`;
  }
}

export type SqlStoreOptions = {
  readonly driver: SqlDriver;
  readonly dialect: SqlDialect;
};

export class SqlStore implements ControlPlaneStore {
  private readonly driver: SqlDriver;
  private readonly dialect: SqlDialect;
  private closed = false;
  /** Non-zero while a transaction is open on the connection. */
  private depth = 0;
  /** Serialises units of work: `BEGIN`/`COMMIT` are connection state. */
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(options: SqlStoreOptions) {
    this.driver = options.driver;
    this.dialect = options.dialect;
  }

  /**
   * Create the tables and hand back a store.
   *
   * `if not exists` rather than a migration: the schema is three tables whose columns are additive by
   * nature, so the honest version of a migration system here would be a version table nobody reads. A
   * schema this shape that needs versioning is a schema that has outgrown the port.
   */
  public static async open(options: SqlStoreOptions): Promise<SqlStore> {
    const store = new SqlStore(options);
    await store.driver.exec(SCHEMA);
    return store;
  }

  /** The dialect's name, so a report can say which engine answered without a cast. */
  public get engine(): SqlDialect['name'] {
    return this.dialect.name;
  }

  public async get<T>(table: string, key: string): Promise<T | undefined> {
    this.ensureOpen('get');
    const b = new Bound(this.dialect);
    const rows = await this.driver.all(
      `select v from ${ROWS} where tbl = ${b.add(table)} and k = ${b.add(key)}`,
      b.params,
    );
    const first = rows[0];
    return first === undefined ? undefined : (JSON.parse(String(first['v'])) as T);
  }

  public async put(table: string, key: string, value: unknown, options?: PutOptions): Promise<void> {
    this.ensureOutside('put');
    this.ensureOpen('put');
    const encoded = encode(value);
    const tags = options?.tags ?? [];
    await this.unit(async () => {
      await this.replaceTags(table, key, tags);
      await this.insertRow(table, key, encoded);
    });
  }

  public async del(table: string, key: string): Promise<void> {
    this.ensureOutside('del');
    this.ensureOpen('del');
    await this.unit(async () => {
      await this.replaceTags(table, key, []);
      await this.deleteRow(table, key);
    });
  }

  public async query<T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> {
    this.ensureOpen('query');
    const b = new Bound(this.dialect);
    const where = [`tbl = ${b.add(table)}`];
    const prefix = predicate?.keyPrefix;
    if (prefix !== undefined) {
      // Length first, then the prefix: `substr(k, 1, 3) = 'ds_'` is case-sensitive on both engines,
      // which `LIKE 'ds_%'` is not (SQLite folds ASCII case; Postgres does not).
      where.push(`substr(k, 1, ${b.add(prefix.length)}) = ${b.add(prefix)}`);
    }
    for (const tag of predicate?.tags ?? []) {
      where.push(
        `exists (select 1 from ${TAGS} t where t.tbl = ${b.add(table)} and t.k = ${ROWS}.k and t.tag = ${b.add(tag)})`,
      );
    }
    const sql =
      `select k, v from ${ROWS} where ${where.join(' and ')} order by k` +
      b.page(predicate?.limit, predicate?.offset);
    const rows = await this.driver.all(sql, b.params);
    return rows.map((row) => ({ key: String(row['k']), value: JSON.parse(String(row['v'])) as T }));
  }

  public async appendEvent(event: StoreEvent): Promise<void> {
    this.ensureOutside('appendEvent');
    this.ensureOpen('appendEvent');
    await this.unit(async () => {
      if (await this.checkSequence(event)) return;
      await this.insertEvent(event);
    });
  }

  public async listEvents(filter?: EventFilter): Promise<readonly StoreEvent[]> {
    this.ensureOpen('listEvents');
    const b = new Bound(this.dialect);
    const where = [`seq >= ${b.add(filter?.since ?? 0)}`];
    if (filter?.topic !== undefined) where.push(`topic = ${b.add(filter.topic)}`);
    const limit = filter?.limit;
    const sql =
      `select * from ${LOG} where ${where.join(' and ')} order by seq` +
      (limit === undefined ? '' : ` limit ${b.add(limit)}`);
    return (await this.driver.all(sql, b.params)).map((row) => eventFrom(row));
  }

  /**
   * One unit of work, and a nested call joins the open one.
   *
   * The queue is what makes "joins" unambiguous: a write issued while a transaction is open waits for
   * that transaction rather than being committed with it, so `depth > 0` inside `unit` can only mean
   * *this* call is the one that opened it. Two transactions therefore cannot interleave their `BEGIN`
   * on one connection.
   */
  public async transaction<T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> {
    this.ensureOpen('transaction');
    if (this.depth > 0) return fn(this.handle());
    return this.unit(async () => fn(this.handle()));
  }

  public async close(): Promise<void> {
    this.closed = true;
    await this.driver.close?.();
  }

  private ensureOpen(operation: string): void {
    if (this.closed) {
      throw new MicrogliaError('MG_E_STORE_IO', `store is closed: ${operation}`);
    }
  }

  /**
   * A write that arrives while a transaction is open belongs to that transaction, whether or not the
   * caller meant it to: `BEGIN`/`COMMIT` are connection state, so the write would be committed — or
   * rolled back — with somebody else's unit of work. Refusing is the only answer that does not silently
   * attribute a write to the wrong transaction. The transaction handle is the way in, and it exists
   * precisely so that "inside" is a thing a caller says rather than a thing the store guesses.
   */
  private ensureOutside(operation: string): void {
    if (this.depth > 0) {
      throw new MicrogliaError(
        'MG_E_STORE_IO',
        `${operation} was called while a transaction is open: use the handle the callback was given`,
      );
    }
  }

  /** Queue a unit of work and open a transaction around it if none is open. */
  private unit<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      await this.driver.exec('begin');
      this.depth = 1;
      try {
        const value = await fn();
        await this.driver.exec('commit');
        return value;
      } catch (error) {
        await this.driver.exec('rollback');
        throw error;
      } finally {
        this.depth = 0;
      }
    });
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private insertRow(table: string, key: string, encoded: string): Promise<void> {
    const b = new Bound(this.dialect);
    return this.driver.run(
      `insert into ${ROWS} (tbl, k, v) values (${b.add(table)}, ${b.add(key)}, ${b.add(encoded)}) ` +
        `on conflict (tbl, k) do update set v = excluded.v`,
      b.params,
    );
  }

  private deleteRow(table: string, key: string): Promise<void> {
    const b = new Bound(this.dialect);
    return this.driver.run(
      `delete from ${ROWS} where tbl = ${b.add(table)} and k = ${b.add(key)}`,
      b.params,
    );
  }

  private insertEvent(event: StoreEvent): Promise<void> {
    const b = new Bound(this.dialect);
    return this.driver.run(
      `insert into ${LOG} (seq, at, topic, payload, outcome, state_hash, effect_hash) values (` +
        `${b.add(event.seq)}, ${b.add(event.at)}, ${b.add(event.topic)}, ` +
        `${b.add(JSON.stringify(event.payload))}, ${b.add(JSON.stringify(event.outcome))}, ` +
        `${b.add(event.stateHash)}, ${b.add(event.effectHash)})`,
      b.params,
    );
  }

  /** Replace a row's tags wholesale: a `put` states the tags it has, not the tags it adds. */
  private async replaceTags(table: string, key: string, tags: readonly string[]): Promise<void> {
    const b = new Bound(this.dialect);
    await this.driver.run(
      `delete from ${TAGS} where tbl = ${b.add(table)} and k = ${b.add(key)}`,
      b.params,
    );
    for (const tag of tags) {
      const insert = new Bound(this.dialect);
      await this.driver.run(
        `insert into ${TAGS} (tbl, k, tag) values (${insert.add(table)}, ${insert.add(key)}, ${insert.add(tag)})`,
        insert.params,
      );
    }
  }

  /**
   * The sequence rules, read from the log rather than from a counter: a store that remembers the last
   * `seq` in memory is a store whose first append after a restart is unchecked.
   *
   * Answers `true` when the event is an identical retry that is already stored, in which case the caller
   * must not insert it again: the primary key would refuse, and "the retry failed" is the wrong reading
   * of a write that already succeeded.
   */
  private async checkSequence(event: StoreEvent): Promise<boolean> {
    // The last row, not `max(seq)`: the row is what a duplicate has to be compared against, and a
    // second query for it would carry an `undefined` that `max(seq)` has already ruled out — a branch
    // nobody can reach, which is a line that reads as a check and behaves as a comment.
    const rows = await this.driver.all(`select * from ${LOG} order by seq desc limit 1`, []);
    const last = rows[0];
    if (last === undefined) {
      if (event.seq !== 1) {
        throw new MicrogliaError('MG_E_STORE_CORRUPT', `the first event has seq ${event.seq}, not 1`, {
          seq: event.seq,
        });
      }
      return false;
    }
    const lastSeq = Number(last['seq']);
    if (event.seq === lastSeq) {
      if (canonicalize(eventOf(eventFrom(last))) === canonicalize(eventOf(event))) return true;
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} was already appended with different content`,
        { seq: event.seq },
      );
    }
    if (event.seq !== lastSeq + 1) {
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} follows ${lastSeq}: the log has a gap`,
        { seq: event.seq, last: lastSeq },
      );
    }
    return false;
  }

  /** The handle a transaction callback receives. Every method assumes the transaction is open. */
  private handle(): StoreTransaction {
    return {
      put: async (table, key, value, options) => {
        const encoded = encode(value);
        await this.replaceTags(table, key, options?.tags ?? []);
        await this.insertRow(table, key, encoded);
      },
      get: <T>(table: string, key: string): Promise<T | undefined> => this.get<T>(table, key),
      del: async (table, key) => {
        await this.replaceTags(table, key, []);
        await this.deleteRow(table, key);
      },
      appendEvent: async (event) => {
        if (await this.checkSequence(event)) return;
        await this.insertEvent(event);
      },
    };
  }
}

/**
 * A count as SQL text.
 *
 * `page` writes its bounds into the statement, so this is the only place a caller's number becomes
 * syntax: a float, a negative or `NaN` is refused here rather than left for the engine to interpret.
 */
function whole(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new MicrogliaError(
      'MG_E_CONFIG',
      `a page bound must be a non-negative integer, got ${String(value)}`,
    );
  }
  return String(value);
}

/**
 * A value that cannot be persisted is refused here rather than read back as `undefined`.
 *
 * `JSON.stringify(undefined)` is `undefined`, not a string: a store that wrote it would hold a row
 * whose value column was the text `"undefined"` on some engines and absent on others, and in both
 * cases is a row the caller did not put.
 */
function encode(value: unknown): string {
  if (value === undefined) {
    throw new MicrogliaError(
      'MG_E_STORE_IO',
      'a value that is undefined cannot be stored: JSON has no such value',
    );
  }
  return JSON.stringify(value);
}

/** A row as an envelope. `Number` because Postgres returns `bigint` as text. */
function eventFrom(row: SqlRow): StoreEvent {
  return {
    seq: Number(row['seq']),
    at: Number(row['at']),
    topic: String(row['topic']),
    payload: JSON.parse(String(row['payload'])) as StoreEvent['payload'],
    outcome: JSON.parse(String(row['outcome'])) as StoreEvent['outcome'],
    stateHash: String(row['state_hash']),
    effectHash: String(row['effect_hash']),
  };
}

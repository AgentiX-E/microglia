/**
 * Cortex's `Storage` contract, in memory.
 *
 * ## What this is, and what it is not
 *
 * `@agentix-e/cortex-*` is not on npm, so the driver the adapters target cannot be installed here. This
 * class implements cortex's documented `Storage` — `put`/`get`/`del`/`query` with tags, a key prefix and a
 * page, plus `transaction` and `close` — with real state, and it stands in for the *driver*, not for the
 * unit under test: every line of `CortexJournal` and `CortexStore` runs against it, and the conformance
 * cases are the ones the other five stores pass.
 *
 * It lives in `eval` rather than beside either test because R306 gave the contract two readers and a
 * readout — `bin/cortex-memory.ts` builds one to compare the two journals — and the alternative, a copy per
 * test file, is the defect this project has already paid for twice (R303, R304).
 *
 * The `cortex` workflow (`scripts/cortex-conformance.mjs`) runs the projection and the journal against the
 * real cortex build over cortex's own SQLite storage. That lane is what makes the structural copy a checked
 * promise rather than a guess; this class is what makes it testable without a native addon.
 *
 * Three properties are deliberately unlike a real engine, because they are the ones an adapter must not
 * depend on:
 *
 *  - `query` returns insertion order, or reverse insertion order when `reverse` is set. Cortex promises no
 *    order, so an adapter that relied on one would pass here only while this file stopped being honest.
 *  - `transaction` hands the callback `this` and rolls back by restoring a shallow copy.
 *  - `close` only records that it was called. A journal that closed a handle it did not open would take a
 *    host's database down, and this is where that is observable.
 *
 * When cortex publishes, that lane becomes the only one and this class is reduced to a test fixture.
 */
import type {
  CortexPutOptions,
  CortexQueryPredicate,
  CortexStorage,
  CortexTransaction,
} from '../memory/cortex-contract.js';

type Row = { value: unknown; tags: string[] };

export class InMemoryCortexStorage implements CortexStorage {
  public readonly tables = new Map<string, Map<string, Row>>();
  /** Every write in call order, so a test can assert the sequence an adapter chose. */
  public readonly writes: string[] = [];
  public closed = false;

  public constructor(private readonly options: { readonly reverse?: boolean } = {}) {}

  private table(name: string): Map<string, Row> {
    let rows = this.tables.get(name);
    if (rows === undefined) {
      rows = new Map();
      this.tables.set(name, rows);
    }
    return rows;
  }

  public put(table: string, key: string, value: unknown, opts?: CortexPutOptions): Promise<void> {
    this.writes.push(`put ${table} ${key}`);
    this.table(table).set(key, { value, tags: opts?.tags ?? [] });
    return Promise.resolve();
  }

  public get<T>(table: string, key: string): Promise<T | undefined> {
    return Promise.resolve(this.tables.get(table)?.get(key)?.value as T | undefined);
  }

  public del(table: string, key: string): Promise<void> {
    this.writes.push(`del ${table} ${key}`);
    this.tables.get(table)?.delete(key);
    return Promise.resolve();
  }

  /** Insertion order (or its reverse), deliberately: `Storage.query` promises no order at all. */
  public query<T>(table: string, predicate?: CortexQueryPredicate): Promise<T[]> {
    const required = predicate?.tags ?? [];
    const prefix = predicate?.keyPrefix;
    const entries = [...(this.tables.get(table)?.entries() ?? [])];
    if (this.options.reverse === true) entries.reverse();
    const rows = entries
      .filter(([key]) => prefix === undefined || key.startsWith(prefix))
      .filter(([, row]) => required.every((tag) => row.tags.includes(tag)))
      .map(([, row]) => row.value as T);
    const from = predicate?.offset ?? 0;
    const page = predicate?.limit === undefined ? rows.slice(from) : rows.slice(from, from + predicate.limit);
    return Promise.resolve(page);
  }

  public async transaction<T>(fn: (tx: CortexTransaction) => Promise<T>): Promise<T> {
    const snapshot = new Map(
      [...this.tables].map(([name, rows]) => [
        name,
        new Map([...rows].map(([key, row]) => [key, { ...row, tags: [...row.tags] }])),
      ]),
    );
    try {
      return await fn(this);
    } catch (error) {
      this.tables.clear();
      for (const [name, rows] of snapshot) this.tables.set(name, rows);
      throw error;
    }
  }

  public close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

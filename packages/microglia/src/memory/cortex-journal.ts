/**
 * Cortex as the memory layer: a `Journal` over a cortex `Storage`.
 *
 * ## The seam this fills, and why it is a journal rather than a second store
 *
 * `MemoryPort` is the interface `capture` / `distill` / `apply` know about storage, and `Journal` is the
 * narrower one `EmbeddedMemory` knows about: load a snapshot, append a record, rewrite the log. Every
 * ranking decision — scope as an index, BM25 normalisation, the confidence weight, the specificity bonus,
 * the exclusion skip, the erasure re-derivation — lives above that line, in one implementation.
 *
 * So cortex does not get a second memory. It gets a journal, and `EmbeddedMemory.open(new CortexJournal({
 * storage }))` is a cortex-backed memory that answers **the same queries the same way**. A parallel
 * implementation would have been the third time in this project that one contract acquired two readers;
 * the first two ended as defects (R303's subpath case, R304's hard-coded edge count). The differential
 * test in `__tests__/cortex-journal.test.ts` is what keeps that claim honest: two backends, one command
 * script, equal snapshots and equal packs.
 *
 * ## What "cortex is the memory layer" means concretely
 *
 * Two rows per knowledge item, in the same storage:
 *
 * | row | key | who reads it |
 * |---|---|---|
 * | `k:<id>` | the item's own fields | this journal, on `load()` |
 * | `memories` / `<id>` | cortex's `MemoryValue` | cortex's value gate, FSRS scheduler, contradiction pass |
 *
 * The second row is not decoration: it is the admission rule. `load()` serves an item only if its
 * `memories` row exists **and** its `value` is at or above the gate, so a host that erases, evicts or
 * contradicts a memory in cortex stops having it injected without touching microglia's tables. The
 * feedback ledger keeps its own rows because cortex has no schema for events and runs; the *memory* is
 * cortex's.
 *
 * `admit: 0` removes the gate, which is what the differential test uses: with the gate open, the two
 * backends must be indistinguishable. With it closed, the only difference is a named one — the items
 * cortex withheld — and that is a separate assertion rather than a loosened first one.
 *
 * ## Why the storage is not closed by default
 *
 * A journal is handed a storage a host already opened, and `close()` on a connection you did not open takes
 * the host's database down with it — the same rule `server/stores` follows. `closeStorage: true` exists for
 * the caller that owns the handle, and it is opt-in rather than guessed.
 *
 * ## What this journal does not do
 *
 * The gate is read in `load()`, so a memory cortex penalises **during** a session is still served from that
 * session's index until the next `open()`. That is a decision, not an oversight: a host opens one memory per
 * flywheel cycle, the pack is computed once per cycle, and a per-request re-read would put a network round
 * trip (or a database read) inside `search`, which is a pure function today. A host that needs the stricter
 * rule re-opens; a host that keeps one process for weeks needs a different journal, and `admit` is where it
 * would say so.
 */
import { MicrogliaError } from '../protocol/index.js';
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '../protocol/index.js';
import type { CortexMemoryValue, CortexStorage } from './cortex-contract.js';
import { CORTEX_ADMIT_THRESHOLD, CORTEX_MEMORY_TABLE, toCortexMemory } from './cortex-contract.js';
import type { Journal, JournalSnapshot } from './memory-journal.js';

/** Tables this journal owns. Names are prefixed so a cortex host can find them with one listing. */
export const CORTEX_JOURNAL_TABLES = {
  events: 'microglia_events',
  runs: 'microglia_runs',
  knowledge: 'microglia_knowledge',
  erasures: 'microglia_erasures',
} as const;

const KEY = {
  event: 'ev:',
  run: 'run:',
  knowledge: 'k:',
  erasure: 'er:',
} as const;

export type CortexJournalOptions = {
  readonly storage: CortexStorage;
  /**
   * Minimum `value` on the `memories` row for an item to be served.
   *
   * Defaults to cortex's own admission threshold. `0` opens the gate completely — used by the differential
   * test, and by a host that keeps its own admission policy and wants cortex only as storage.
   */
  readonly admit?: number;
  /** Close the storage when this journal closes. Off by default: the handle belongs to the caller. */
  readonly closeStorage?: boolean;
};

export class CortexJournal implements Journal {
  private readonly storage: CortexStorage;
  private readonly admit: number;
  private readonly closeStorage: boolean;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  public constructor(options: CortexJournalOptions) {
    if (!options.storage) {
      throw new MicrogliaError('MG_E_CONFIG', 'CortexJournal requires a storage');
    }
    this.storage = options.storage;
    this.admit = options.admit ?? CORTEX_ADMIT_THRESHOLD;
    this.closeStorage = options.closeStorage ?? false;
  }

  public async load(): Promise<JournalSnapshot> {
    const tables = CORTEX_JOURNAL_TABLES;
    const [eventRows, runRows, itemRows, memories] = await Promise.all([
      this.rows<FeedbackEvent>(tables.events),
      this.rows<RunRecord>(tables.runs),
      this.rows<KnowledgeItem>(tables.knowledge),
      this.storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE),
    ]);
    /**
     * Both sides of the admission rule, read in one pass.
     *
     * Ordered by key rather than by whatever the engine returned: cortex's `query` promises no order, and a
     * snapshot whose iteration follows a B-tree's page layout would make two hosts with the same data
     * disagree about `rewrite()`'s output. The four listings are sorted here for the same reason.
     */
    const admitted = new Map(memories.map((memory) => [memory.id, memory]));
    const knowledge = itemRows
      .filter((item) => {
        const memory = admitted.get(item.id);
        return memory !== undefined && memory.value >= this.admit;
      })
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return {
      events: eventRows.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)),
      runs: runRows.sort((a, b) => (a.id < b.id ? -1 : 1)),
      knowledge,
    };
  }

  public appendEvent(event: FeedbackEvent): Promise<void> {
    const tags = [`ns:${event.namespace}`, `run:${event.runId}`, `session:${event.sessionId}`];
    return this.enqueue((storage) =>
      storage.put(CORTEX_JOURNAL_TABLES.events, `${KEY.event}${event.id}`, event, { tags }),
    );
  }

  public appendRun(run: RunRecord): Promise<void> {
    const tags = [`ns:${run.namespace}`, `task:${run.task}`];
    return this.enqueue((storage) =>
      storage.put(CORTEX_JOURNAL_TABLES.runs, `${KEY.run}${run.id}`, run, { tags }),
    );
  }

  /**
   * Write the item's own row and cortex's `memories` row, in that order, in one transaction.
   *
   * One transaction because the two rows are one fact: a crash between them leaves an item that microglia
   * cannot serve (no memory row) or a memory cortex acts on with nothing behind it (no item row). Both are
   * recoverable by the next distill, but only one of them is *observable* as a defect, and a journal that
   * can be caught half-written is a journal whose erasure report cannot be trusted.
   */
  public writeKnowledge(item: KnowledgeItem): Promise<void> {
    return this.enqueue(async (storage) => {
      const memory = toCortexMemory(item);
      await storage.transaction(async (tx) => {
        await tx.put(CORTEX_JOURNAL_TABLES.knowledge, `${KEY.knowledge}${item.id}`, item, {
          tags: memory.tags,
        });
        await tx.put(CORTEX_MEMORY_TABLE, item.id, memory, { tags: memory.tags });
      });
    });
  }

  /**
   * Replace the log with exactly this snapshot.
   *
   * Deleting is the half `Journal.rewrite` exists for: an erased row has no patch, so the rows that are
   * gone have to be found and removed. The `memories` table is pruned in the same transaction, because an
   * item erased by `forget` must stop being a memory cortex schedules — the alternative is a rule that is
   * deleted from the ledger and reviewed forever.
   */
  public rewrite(snapshot: JournalSnapshot): Promise<void> {
    return this.enqueue(async (storage) => {
      const tables = CORTEX_JOURNAL_TABLES;
      const [events, runs, items] = await Promise.all([
        storage.query<FeedbackEvent>(tables.events),
        storage.query<RunRecord>(tables.runs),
        storage.query<KnowledgeItem>(tables.knowledge),
      ]);
      const keepEvents = new Set(snapshot.events.map((event) => event.id));
      const keepRuns = new Set(snapshot.runs.map((run) => run.id));
      const keepItems = new Map(snapshot.knowledge.map((item) => [item.id, item]));
      await storage.transaction(async (tx) => {
        for (const event of events) {
          if (!keepEvents.has(event.id)) await tx.del(tables.events, `${KEY.event}${event.id}`);
        }
        for (const run of runs) {
          if (!keepRuns.has(run.id)) await tx.del(tables.runs, `${KEY.run}${run.id}`);
        }
        for (const item of items) {
          if (keepItems.has(item.id)) continue;
          await tx.del(tables.knowledge, `${KEY.knowledge}${item.id}`);
          await tx.del(CORTEX_MEMORY_TABLE, item.id);
        }
        for (const item of snapshot.knowledge) {
          const memory = toCortexMemory(item);
          await tx.put(tables.knowledge, `${KEY.knowledge}${item.id}`, item, { tags: memory.tags });
          await tx.put(CORTEX_MEMORY_TABLE, item.id, memory, { tags: memory.tags });
        }
      });
    });
  }

  public appendErasure(tombstone: ErasureTombstone): Promise<void> {
    return this.enqueue((storage) =>
      storage.put(CORTEX_JOURNAL_TABLES.erasures, `${KEY.erasure}${tombstone.id}`, tombstone, {
        tags: tombstone.namespace === undefined ? [] : [`ns:${tombstone.namespace}`],
      }),
    );
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    await this.queue;
    this.closed = true;
    if (this.closeStorage) await this.storage.close();
  }

  private rows<T>(table: string): Promise<T[]> {
    return this.storage.query<T>(table);
  }

  /**
   * One write at a time, in call order.
   *
   * The same queue `JsonlJournal` uses and for the same reason: `putKnowledge` on two items issued without
   * awaiting must not interleave their transactions, and an erasure's rewrite must not run between the two
   * halves of a knowledge write. Storage-level transactions do not help — they are per call, and the order
   * of two calls is what is being fixed here.
   */
  private enqueue(work: (storage: CortexStorage) => Promise<void>): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (this.closed) {
        throw new MicrogliaError('MG_E_NOT_OPEN', 'Journal is not open');
      }
      await work(this.storage);
    });
    return this.queue;
  }
}

/**
 * The SDK's journal, stored in the storage contract.
 *
 * `EmbeddedMemory` reads a `Journal`: load a snapshot, append records, rewrite after an erasure. That
 * contract is what makes a store a store, and it does not name a file or a database. This module is
 * the adapter that fulfils it from a `StorageSession`, so a stateless app can rebuild the facade from
 * whatever backend the host injected — the in-memory reference, SQLite, or anything a host wrote
 * against the contract.
 *
 * ## Why rows in `kv` rather than entries in `log`
 *
 * The log is append-only by contract: there is no delete. Erasure is a legal operation on a journal
 * (`rewrite`), and an erasure that leaves the erased bytes in an append-only stream is not an
 * erasure. So events, runs and knowledge are rows keyed by their own id, `rewrite` deletes the rows
 * the new snapshot does not contain inside the adapter's transaction, and `load` scans each prefix.
 * The order is the key order, which is deterministic because the ids are part of the key.
 *
 * `rewrite` therefore requires an adapter that advertises transactions: a half-applied erasure is
 * worse than a refused one, and an adapter without `tx` cannot promise the rewrite is all-or-nothing.
 *
 * ## Identical writes are replays, different writes are corruption
 *
 * `appendEvent` and `appendRun` use create-only puts. A create-only conflict is either the same
 * record written twice — a retried append, which the journal contract allows — or a different record
 * under the same id, which is corruption. The bytes decide which.
 */
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '@agentix-e/microglia';
import type { Journal, JournalSnapshot } from '@agentix-e/microglia/memory';
import {
  StorageConflict,
  StorageError,
  type StorageRow,
  type StorageSession,
} from './contract.js';

const PREFIX = 'journal/';
const EVENTS = `${PREFIX}events/`;
const RUNS = `${PREFIX}runs/`;
const KNOWLEDGE = `${PREFIX}knowledge/`;
const ERASURES = `${PREFIX}erasures/`;

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function encode(value: unknown): Uint8Array {
  return ENCODER.encode(JSON.stringify(value));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

async function scanAll(session: StorageSession, prefix: string): Promise<StorageRow[]> {
  const rows: StorageRow[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await session.kv.scan(prefix, after === undefined ? undefined : { after });
    rows.push(...page.rows);
    if (page.next === undefined) return rows;
    after = page.next;
  }
}

function decodeRow<T>(row: StorageRow): T {
  try {
    return JSON.parse(DECODER.decode(row.value)) as T;
  } catch (error) {
    throw new StorageError(
      'MG_STORAGE_INVALID',
      `storage row "${row.key}" does not hold valid JSON: ${String(error)}`,
    );
  }
}

/**
 * Write one record that must not change once written.
 *
 * A conflict re-reads the row: identical bytes are a replay and return quietly; different bytes are
 * the caller reusing an id for another record, which is corruption and names the key.
 */
async function putOnce(session: StorageSession, key: string, value: unknown): Promise<void> {
  const bytes = encode(value);
  try {
    await session.kv.put(key, bytes, { ifVersion: '' });
  } catch (error) {
    if (!(error instanceof StorageConflict)) throw error;
    // The conflict promises the row exists; the read only picks its bytes.
    const existing = (await session.kv.get(key)) as StorageRow;
    if (sameBytes(existing.value, bytes)) return;
    throw new StorageError(
      'MG_STORAGE_CONFLICT',
      `storage row "${key}" already exists with different content`,
    );
  }
}

/**
 * A `Journal` over one session.
 *
 * The session's lifetime is the caller's: `close()` here is a no-op because the lease that opened the
 * session closes it after the facade has been closed. The `journal` prefix keeps these rows apart
 * from other domains (idempotency receipts, control-plane state) that share the same scope.
 */
export function storageJournal(session: StorageSession): Journal {
  return {
    async load(): Promise<JournalSnapshot> {
      const events = (await scanAll(session, EVENTS)).map((row) => decodeRow<FeedbackEvent>(row));
      const runs = (await scanAll(session, RUNS)).map((row) => decodeRow<RunRecord>(row));
      const knowledge = (await scanAll(session, KNOWLEDGE)).map((row) =>
        decodeRow<KnowledgeItem>(row),
      );
      return { events, runs, knowledge };
    },

    appendEvent(event: FeedbackEvent): Promise<void> {
      return putOnce(session, `${EVENTS}${event.id}`, event);
    },

    appendRun(run: RunRecord): Promise<void> {
      return putOnce(session, `${RUNS}${run.id}`, run);
    },

    writeKnowledge(item: KnowledgeItem): Promise<void> {
      return session.kv.put(`${KNOWLEDGE}${item.id}`, encode(item)).then(() => undefined);
    },

    async rewrite(snapshot: JournalSnapshot): Promise<void> {
      if (session.tx === undefined) {
        throw new StorageError(
          'MG_STORAGE_INVALID',
          'an erasing journal rewrite needs a transactional storage adapter',
        );
      }
      await session.tx(async (inner) => {
        for (const prefix of [EVENTS, RUNS, KNOWLEDGE]) {
          const rows = await scanAll(inner, prefix);
          for (const row of rows) await inner.kv.del(row.key);
        }
        for (const event of snapshot.events) {
          await inner.kv.put(`${EVENTS}${event.id}`, encode(event));
        }
        for (const run of snapshot.runs) {
          await inner.kv.put(`${RUNS}${run.id}`, encode(run));
        }
        for (const item of snapshot.knowledge) {
          await inner.kv.put(`${KNOWLEDGE}${item.id}`, encode(item));
        }
      });
    },

    appendErasure(tombstone: ErasureTombstone): Promise<void> {
      return putOnce(session, `${ERASURES}${tombstone.id}`, tombstone);
    },

    close(): Promise<void> {
      return Promise.resolve();
    },
  };
}

/** The keys a journal writes under one scope; exported for tests and for hosts sizing their store. */
export const STORAGE_JOURNAL_PREFIXES = { EVENTS, RUNS, KNOWLEDGE, ERASURES } as const;

/**
 * The journal over the storage contract: what the SDK needs from a journal, on rows a host's adapter
 * holds.
 *
 * The conformance suite proves the adapters agree on the contract; these tests prove the bridge
 * keeps the journal's promises on top of it: a snapshot round-trips, an identical append is a replay
 * while a different one under the same id is corruption, keys are read in pages past the default
 * scan size, a corrupt row is refused by name, an erasing rewrite is all-or-nothing and needs a
 * transactional adapter, and erasure tombstones survive a rewrite because a rewrite must not un-log
 * the fact that an erasure happened.
 */
import { describe, expect, it } from 'vitest';
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '@agentix-e/microglia';
import { StorageError, memoryStorage, sqliteStorage, storageJournal } from '../index.js';
import { STORAGE_JOURNAL_PREFIXES } from '../journal.js';

const SCOPE = { tenant: 'tenant', app: 'app', namespace: 'ns' };

const event = (id: string, at = 1): FeedbackEvent =>
  ({ id, at, namespace: 'ns', schema: 'microglia.feedback/1' }) as unknown as FeedbackEvent;
const run = (id: string): RunRecord =>
  ({ id, schema: 'microglia.run/1' }) as unknown as RunRecord;
const item = (id: string): KnowledgeItem =>
  ({ id, schema: 'microglia.knowledge/1' }) as unknown as KnowledgeItem;
const tombstone = (id: string): ErasureTombstone =>
  ({ id, schema: 'microglia.erasure/1', at: 9, selector: {}, erased: {} }) as unknown as ErasureTombstone;

describe('storageJournal: reading and writing a snapshot', () => {
  it('loads an empty scope as an empty snapshot', async () => {
    const session = await memoryStorage().open(SCOPE);
    expect(await storageJournal(session).load()).toEqual({ events: [], runs: [], knowledge: [] });
  });

  it('round-trips events, runs and knowledge, and overwrites knowledge on write', async () => {
    const session = await memoryStorage().open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendEvent(event('e1', 5));
    await journal.appendEvent(event('e2', 3));
    await journal.appendRun(run('r1'));
    await journal.writeKnowledge(item('k1'));
    const first = await journal.load();
    expect(first.events.map((entry) => entry.id)).toEqual(['e1', 'e2']);
    expect(first.runs.map((entry) => entry.id)).toEqual(['r1']);
    expect(first.knowledge.map((entry) => entry.id)).toEqual(['k1']);

    // Knowledge is mutable state: a second write replaces the item rather than adding one.
    const changed = { ...item('k1'), statement: 'changed' } as unknown as KnowledgeItem;
    await journal.writeKnowledge(changed);
    const second = await journal.load();
    expect(second.knowledge).toHaveLength(1);
    expect((second.knowledge[0] as unknown as { statement: string }).statement).toBe('changed');
  });

  it('reads past the default scan page so a scope larger than one page still loads whole', async () => {
    const session = await memoryStorage().open(SCOPE);
    const journal = storageJournal(session);
    for (let index = 0; index < 140; index += 1) {
      await journal.appendEvent(event(`e${String(index).padStart(3, '0')}`, index));
    }
    const loaded = await journal.load();
    expect(loaded.events).toHaveLength(140);
    expect(loaded.events[0]!.id).toBe('e000');
    expect(loaded.events[139]!.id).toBe('e139');
  });

  it('treats an identical append as a replay and a different one under the same id as corruption', async () => {
    const session = await memoryStorage().open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendEvent(event('e1', 5));
    await expect(journal.appendEvent(event('e1', 5))).resolves.toBeUndefined();
    await expect(journal.appendEvent(event('e1', 6))).rejects.toMatchObject({
      code: 'MG_STORAGE_CONFLICT',
    });
    // A shorter payload is also different: the comparison is over bytes, not over a prefix.
    await expect(journal.appendRun(run('r1'))).resolves.toBeUndefined();
    await expect(journal.appendRun({ ...run('r1'), at: 1 } as unknown as RunRecord)).rejects.toMatchObject({
      code: 'MG_STORAGE_CONFLICT',
    });
  });

  it('rethrows a storage failure that is not a conflict, and refuses a corrupt row by name', async () => {
    const adapter = memoryStorage();
    const session = await adapter.open(SCOPE);
    await session.close();
    await expect(storageJournal(session).appendEvent(event('e1'))).rejects.toMatchObject({
      code: 'MG_STORAGE_CLOSED',
    });

    const healthy = await adapter.open(SCOPE);
    await healthy.kv.put(`${STORAGE_JOURNAL_PREFIXES.KNOWLEDGE}broken`, new TextEncoder().encode('{not json'));
    const refusal = await storageJournal(healthy).load().catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(StorageError);
    expect((refusal as StorageError).code).toBe('MG_STORAGE_INVALID');
    expect((refusal as Error).message).toContain('journal/knowledge/broken');
  });
});

describe('storageJournal: erasure', () => {
  it('rewrites the snapshot as one transaction, keeping only what the snapshot names', async () => {
    const session = await memoryStorage().open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendEvent(event('e1'));
    await journal.appendEvent(event('e2'));
    await journal.appendRun(run('r1'));
    await journal.writeKnowledge(item('k1'));
    await journal.writeKnowledge(item('k2'));
    await journal.appendErasure(tombstone('t1'));

    await journal.rewrite({ events: [event('e2')], runs: [], knowledge: [item('k2')] });
    const loaded = await journal.load();
    expect(loaded.events.map((entry) => entry.id)).toEqual(['e2']);
    expect(loaded.runs).toEqual([]);
    expect(loaded.knowledge.map((entry) => entry.id)).toEqual(['k2']);

    // The tombstone is a record of the erasure, not part of the state it erased.
    const rows = await session.kv.scan(STORAGE_JOURNAL_PREFIXES.ERASURES);
    expect(rows.rows.map((row) => row.key)).toEqual(['journal/erasures/t1']);
  });

  it('refuses a rewrite on an adapter without transactions rather than half-erasing', async () => {
    const session = await memoryStorage({ transactions: false }).open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendEvent(event('e1'));
    await expect(journal.rewrite({ events: [], runs: [], knowledge: [] })).rejects.toMatchObject({
      code: 'MG_STORAGE_INVALID',
    });
    expect((await journal.load()).events).toHaveLength(1);
  });

  it('replays an identical tombstone and refuses a different one under the same id', async () => {
    const session = await memoryStorage().open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendErasure(tombstone('t1'));
    await expect(journal.appendErasure(tombstone('t1'))).resolves.toBeUndefined();
    const other = { ...tombstone('t1'), at: 10 } as unknown as ErasureTombstone;
    await expect(journal.appendErasure(other)).rejects.toMatchObject({ code: 'MG_STORAGE_CONFLICT' });
  });

  it('closes without closing the session it borrows, and works on sqlite', async () => {
    const adapter = await sqliteStorage();
    const session = await adapter.open(SCOPE);
    const journal = storageJournal(session);
    await journal.appendEvent(event('e1'));
    await journal.appendErasure(tombstone('t1'));
    await journal.close();
    await journal.rewrite({ events: [event('e1')], runs: [], knowledge: [] });
    expect((await journal.load()).events).toHaveLength(1);
    await session.close();
    await adapter.close?.();
  });
});

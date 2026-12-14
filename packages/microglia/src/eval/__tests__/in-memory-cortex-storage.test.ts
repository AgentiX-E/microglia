/**
 * The in-memory cortex storage, measured on its own.
 *
 * It is a driver stand-in, so the properties worth asserting are the ones an adapter could accidentally
 * depend on: no promised order, a page taken after the filters, a transaction that rolls back, and a delete
 * that reports nothing when the row was never there. Those four are the whole reason the file exists; a test
 * that only wrote and read one row would leave every one of them unmeasured while the adapters above it
 * leaned on them.
 */
import { describe, expect, it } from 'vitest';
import { InMemoryCortexStorage } from '../in-memory-cortex-storage.js';

describe('in-memory cortex storage', () => {
  it('filters by tag, by key prefix, then pages', async () => {
    const storage = new InMemoryCortexStorage();
    await storage.put('memories', 'ns:a:1', { n: 1 }, { tags: ['ns:a'] });
    await storage.put('memories', 'ns:a:2', { n: 2 }, { tags: ['ns:a', 'kind:constraint'] });
    await storage.put('memories', 'ns:b:3', { n: 3 }, { tags: ['ns:b'] });

    expect((await storage.query<{ n: number }>('memories', { tags: ['ns:a'] })).map((row) => row.n)).toEqual([
      1, 2,
    ]);
    expect(
      (await storage.query<{ n: number }>('memories', { tags: ['ns:a', 'kind:constraint'] })).map((row) => row.n),
    ).toEqual([2]);
    expect(
      (await storage.query<{ n: number }>('memories', { keyPrefix: 'ns:a:2' })).map((row) => row.n),
    ).toEqual([2]);
    // The page is taken after the filters, not instead of them: a caller that pages a filtered listing must
    // not receive a row the filter excluded.
    expect(
      (await storage.query<{ n: number }>('memories', { tags: ['ns:a'], offset: 1, limit: 5 })).map((row) => row.n),
    ).toEqual([2]);
    expect(await storage.query('memories', { offset: 9 })).toEqual([]);
  });

  it('answers an unwritten table and a missing key with nothing rather than an error', async () => {
    const storage = new InMemoryCortexStorage();
    expect(await storage.query('never-written')).toEqual([]);
    expect(await storage.get('never-written', 'x')).toBeUndefined();
    // A table that exists and a key that does not are two different absences, and the second is the one a
    // caller reaches after an eviction rather than after a typo.
    await storage.put('t', 'a', { n: 1 });
    expect(await storage.get('t', 'b')).toBeUndefined();
    await expect(storage.del('never-written', 'x')).resolves.toBeUndefined();
  });

  it('returns rows in insertion order, or its reverse when asked', async () => {
    const storage = new InMemoryCortexStorage({ reverse: true });
    for (const key of ['a', 'b', 'c']) await storage.put('t', key, { key });
    expect((await storage.query<{ key: string }>('t')).map((row) => row.key)).toEqual(['c', 'b', 'a']);
  });

  it('rolls the table back to its pre-transaction state when the callback throws', async () => {
    const storage = new InMemoryCortexStorage();
    await storage.put('t', 'kept', { n: 1 });
    await expect(
      storage.transaction(async (tx) => {
        await tx.put('t', 'new', { n: 2 });
        await tx.del('t', 'kept');
        throw new Error('the second half failed');
      }),
    ).rejects.toThrow(/second half/);
    expect((await storage.query<{ n: number }>('t')).map((row) => row.n)).toEqual([1]);
  });

  it('records every write in call order and reports close', async () => {
    const storage = new InMemoryCortexStorage();
    await storage.put('t', 'a', { n: 1 }, { tags: ['x'] });
    await storage.del('t', 'a');
    expect(storage.writes).toEqual(['put t a', 'del t a']);
    expect(storage.closed).toBe(false);
    await storage.close();
    expect(storage.closed).toBe(true);
  });

  it('carries no tags when the caller names none', async () => {
    const storage = new InMemoryCortexStorage();
    await storage.put('t', 'a', { n: 1 });
    expect(storage.tables.get('t')?.get('a')).toEqual({ value: { n: 1 }, tags: [] });
  });
});

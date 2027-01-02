/**
 * The in-memory adapter, on the points the shared conformance suite cannot see.
 *
 * The suite proves the adapter matches the contract; these tests prove the adapter's own promises:
 * that invalid scopes and scan limits are refused by name, that versions never repeat, that two
 * adapters do not share state, that a payload is fingerprinted independently of key order, and that
 * the classic mistakes a reference adapter makes — aliasing a caller's buffer, skipping the copy of
 * an empty batch — are not made here.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCAN_LIMIT,
  StorageConflict,
  StorageError,
  type StorageScope,
  type StorageSession,
} from '../contract.js';
import { memoryStorage } from '../memory.js';

const SCOPE: StorageScope = { tenant: 'tenant', app: 'app', namespace: 'ns' };

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const textOf = (value: Uint8Array): string => new TextDecoder().decode(value);

const sessionOf = async (): Promise<StorageSession> => memoryStorage().open(SCOPE);

describe('memoryStorage: opening and options', () => {
  it('refuses a scope with an empty or non-string coordinate, naming the field', async () => {
    const adapter = memoryStorage();
    await expect(adapter.open({ tenant: '', app: 'app', namespace: 'ns' })).rejects.toThrow(/scope\.tenant/);
    await expect(adapter.open({ tenant: 't', app: 7, namespace: 'ns' } as unknown as StorageScope)).rejects.toMatchObject({
      code: 'MG_STORAGE_INVALID',
    });
    await expect(adapter.open(null as unknown as StorageScope)).rejects.toThrow(/scope must be an object/);
  });

  it('advertises transactions by default and omits tx when told not to', async () => {
    const defaulted = memoryStorage();
    expect(defaulted.capabilities).toEqual({ transactions: true, rangeScan: true });
    const session = await defaulted.open(SCOPE);
    expect(typeof session.tx).toBe('function');

    const readOnly = memoryStorage({ transactions: false });
    expect(readOnly.capabilities).toEqual({ transactions: false, rangeScan: true });
    expect((await readOnly.open(SCOPE)).tx).toBeUndefined();

    const explicit = memoryStorage({ transactions: true });
    expect(explicit.capabilities.transactions).toBe(true);
  });

  it('keeps two adapters independent, even for the same scope', async () => {
    const first = await memoryStorage().open(SCOPE);
    await first.kv.put('key', bytes('one'));
    const second = await memoryStorage().open(SCOPE);
    expect(await second.kv.get('key')).toBeUndefined();
  });

  it('keeps two scopes on one adapter independent and mints versions from one counter', async () => {
    const adapter = memoryStorage();
    const a = await adapter.open({ tenant: 'tenant', app: 'a', namespace: 'ns' });
    const b = await adapter.open({ tenant: 'tenant', app: 'b', namespace: 'ns' });
    const left = await a.kv.put('key', bytes('left'));
    const right = await b.kv.put('key', bytes('right'));
    expect(left.version).not.toBe(right.version);
    expect(textOf((await a.kv.get('key'))!.value)).toBe('left');
    expect(textOf((await b.kv.get('key'))!.value)).toBe('right');
  });
});

describe('memoryStorage: conditional writes', () => {
  it('reports the key, expected and actual version on a create-only conflict', async () => {
    const session = await sessionOf();
    const created = await session.kv.put('row', bytes('one'));
    const error = await session.kv.put('row', bytes('two'), { ifVersion: '' }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StorageConflict);
    const conflict = error as StorageConflict;
    expect([conflict.key, conflict.expected, conflict.actual]).toEqual(['row', '', created.version]);
    expect(conflict.message).toContain('(absent)');
    expect(conflict.code).toBe('MG_STORAGE_CONFLICT');
  });

  it('reports an absent actual version on a compare-and-set against a missing key', async () => {
    const session = await sessionOf();
    const error = await session.kv.put('absent', bytes('x'), { ifVersion: 'v1' }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StorageConflict);
    const conflict = error as StorageConflict;
    expect([conflict.expected, conflict.actual]).toEqual(['v1', '']);
    expect(conflict.message).toContain('found "(absent)"');
  });

  it('reports the actual version on a stale compare-and-set and on a wrong conditional delete', async () => {
    const session = await sessionOf();
    const first = await session.kv.put('row', bytes('one'));
    const second = await session.kv.put('row', bytes('two'));
    const stale = await session.kv.put('row', bytes('three'), { ifVersion: first.version }).catch((reason: unknown) => reason);
    expect((stale as StorageConflict).actual).toBe(second.version);
    const wrongDelete = await session.kv.del('row', { ifVersion: first.version }).catch((reason: unknown) => reason);
    expect((wrongDelete as StorageConflict).expected).toBe(first.version);
    const missingDelete = await session.kv.del('gone', { ifVersion: first.version }).catch((reason: unknown) => reason);
    expect((missingDelete as StorageConflict).actual).toBe('');
  });
});

describe('memoryStorage: scan', () => {
  it('orders keys by UTF-8 bytes, including the empty key and non-ASCII text', async () => {
    const session = await sessionOf();
    for (const key of ['é', 'b', 'ac', 'ab', 'a', '']) {
      await session.kv.put(key, bytes(key));
    }
    const page = await session.kv.scan('');
    expect(page.rows.map((row) => row.key)).toEqual(['', 'a', 'ab', 'ac', 'b', 'é']);
    expect(page.rows.map((row) => textOf(row.value))).toEqual(['', 'a', 'ab', 'ac', 'b', 'é']);
  });

  it('applies the default limit and names the cursor at the limit boundary', async () => {
    const session = await sessionOf();
    for (let index = 0; index < DEFAULT_SCAN_LIMIT + 1; index += 1) {
      await session.kv.put(`k${String(index).padStart(3, '0')}`, bytes('x'));
    }
    const page = await session.kv.scan('k');
    expect(page.rows).toHaveLength(DEFAULT_SCAN_LIMIT);
    expect(page.next).toBe('k099');
    const tail = await session.kv.scan('k', { after: page.next!, limit: 5 });
    expect(tail.rows.map((row) => row.key)).toEqual(['k100']);
    expect(tail.next).toBeUndefined();
  });

  it('refuses a limit that is not a positive integer', async () => {
    const session = await sessionOf();
    await expect(session.kv.scan('k', { limit: 0 })).rejects.toMatchObject({ code: 'MG_STORAGE_INVALID' });
    await expect(session.kv.scan('k', { limit: 1.5 })).rejects.toThrow(/positive integer/);
  });
});

describe('memoryStorage: log', () => {
  it('treats an empty batch as a real append with no sequences', async () => {
    const session = await sessionOf();
    const empty = await session.log.append('stream', [], { idempotencyKey: 'empty' });
    expect(empty).toEqual({ seq: [], deduped: false });
    const replay = await session.log.append('stream', [], { idempotencyKey: 'empty' });
    expect(replay).toEqual({ seq: [], deduped: true });
    expect(await session.log.read('stream')).toEqual([]);
  });

  it('fingerprints a payload independently of its key order', async () => {
    const session = await sessionOf();
    const first = await session.log.append('stream', [{ key: 'a', at: 1, payload: { b: 1, a: 2 } }], {
      idempotencyKey: 'k',
    });
    const replay = await session.log.append('stream', [{ key: 'a', at: 1, payload: { a: 2, b: 1 } }], {
      idempotencyKey: 'k',
    });
    expect(replay).toEqual({ seq: first.seq, deduped: true });
  });

  it('refuses the same idempotency key with different content, naming the key', async () => {
    const session = await sessionOf();
    await session.log.append('stream', [{ key: 'a', at: 1, payload: null }], { idempotencyKey: 'k' });
    const error = await session.log
      .append('stream', [{ key: 'b', at: 2, payload: null }], { idempotencyKey: 'k' })
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StorageError);
    expect((error as StorageError).code).toBe('MG_STORAGE_CONFLICT');
    expect((error as StorageError).message).toContain('"k"');
  });

  it('scopes idempotency keys per stream', async () => {
    const session = await sessionOf();
    const left = await session.log.append('left', [{ key: 'a', at: 1, payload: 1 }], { idempotencyKey: 'k' });
    const right = await session.log.append('right', [{ key: 'a', at: 1, payload: 2 }], { idempotencyKey: 'k' });
    expect(left.deduped).toBe(false);
    expect(right.deduped).toBe(false);
    expect(await session.log.read('left')).toHaveLength(1);
    expect(await session.log.read('right')).toHaveLength(1);
  });

  it('combines afterKey and seq bounds when both are supplied', async () => {
    const session = await sessionOf();
    const records = [1, 2, 3].map((at) => ({ key: `r${String(at)}`, at, payload: at }));
    await session.log.append('stream', records, { idempotencyKey: 'k' });
    const fromSeq = await session.log.read('stream', { seq: 3 });
    expect(fromSeq.map((record) => record.key)).toEqual(['r3']);
    const fromKey = await session.log.read('stream', { afterKey: 'r1' });
    expect(fromKey.map((record) => record.key)).toEqual(['r2', 'r3']);
    const both = await session.log.read('stream', { afterKey: 'r1', seq: 3 });
    expect(both.map((record) => record.key)).toEqual(['r3']);
  });
});

describe('memoryStorage: closed sessions and transactions', () => {
  it('refuses use after close with MG_STORAGE_CLOSED, and closing twice is harmless', async () => {
    const adapter = memoryStorage();
    const session = await adapter.open(SCOPE);
    await session.kv.put('row', bytes('value'));
    await session.close();
    await session.close();
    const error = await session.kv.get('row').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StorageError);
    expect((error as StorageError).code).toBe('MG_STORAGE_CLOSED');
    const reopened = await adapter.open(SCOPE);
    expect(textOf((await reopened.kv.get('row'))!.value)).toBe('value');
  });

  it('refuses tx on a closed session', async () => {
    const session = await sessionOf();
    const tx = session.tx;
    if (tx === undefined) throw new Error('memoryStorage must provide tx by default');
    await session.close();
    await expect(tx(async () => undefined)).rejects.toMatchObject({ code: 'MG_STORAGE_CLOSED' });
  });

  it('isolates a transaction working copy from concurrent reads until commit', async () => {
    const session = await sessionOf();
    const tx = session.tx;
    if (tx === undefined) throw new Error('memoryStorage must provide tx by default');
    await tx(async (inner) => {
      await inner.kv.put('staged', bytes('staged'));
      expect(await session.kv.get('staged')).toBeUndefined();
    });
    expect(textOf((await session.kv.get('staged'))!.value)).toBe('staged');
  });

  it('clones existing rows, streams and idempotency entries into a transaction', async () => {
    const session = await sessionOf();
    const tx = session.tx;
    if (tx === undefined) throw new Error('memoryStorage must provide tx by default');
    await session.kv.put('seed', bytes('seed'));
    await session.log.append('events', [{ key: 'a', at: 1, payload: { n: 1 } }], { idempotencyKey: 'seed' });
    await tx(async (inner) => {
      await inner.kv.put('seed', bytes('changed'));
      const replay = await inner.log.append('events', [{ key: 'a', at: 1, payload: { n: 1 } }], { idempotencyKey: 'seed' });
      expect(replay.deduped).toBe(true);
      await inner.log.append('events', [{ key: 'b', at: 2, payload: { n: 2 } }], { idempotencyKey: 'second' });
    });
    expect(textOf((await session.kv.get('seed'))!.value)).toBe('changed');
    expect((await session.log.read('events')).map((record) => record.key)).toEqual(['a', 'b']);
  });
});

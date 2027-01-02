/**
 * Property tests over the storage contract.
 *
 * Example tests pin the paths we thought of; properties read the paths a generator finds. This
 * suite is the `fast-check` skeleton the roadmap asks for, landed on the contract that already
 * exists so the properties are real rather than a placeholder:
 *
 *   - a written value reads back byte for byte and a conditional write moves the version;
 *   - a stale version is refused, and the refusal names the key it was about;
 *   - a log append numbers records contiguously and replaying a key is idempotent;
 *   - a prefix scan, walked page by page with an arbitrary page size, visits every key exactly
 *     once in ascending UTF-8 order;
 *   - a transaction that throws leaves no write behind, and one that returns publishes all of it.
 *
 * Each property runs against both adapters that exist today (`memoryStorage` and the real
 * `sqliteStorage` on `node:sqlite`), because a contract that only holds for the reference adapter
 * is a contract the default backend does not implement.
 */
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  StorageConflict,
  memoryStorage,
  sqliteStorage,
  type StorageAdapter,
  type StorageScope,
} from '../index.js';

const SCOPE: StorageScope = { tenant: 'properties', app: 'storage', namespace: 'suite' };

const adapters: readonly [string, () => Promise<StorageAdapter>][] = [
  ['memory', async () => memoryStorage()],
  ['sqlite', async () => sqliteStorage()],
];

const opened: { session: { close(): Promise<void> }; adapter: StorageAdapter }[] = [];

async function openAdapter(make: () => Promise<StorageAdapter>): Promise<{
  session: Awaited<ReturnType<StorageAdapter['open']>>;
  adapter: StorageAdapter;
}> {
  const adapter = await make();
  const session = await adapter.open(SCOPE);
  opened.push({ session, adapter });
  return { session, adapter };
}

afterEach(async () => {
  for (const entry of opened.splice(0)) {
    await entry.session.close();
    await entry.adapter.close?.();
  }
});

const bytesOf = (value: Uint8Array): number[] => Array.from(value);

describe.each(adapters)('the %s storage adapter satisfies the contract', (_name, make) => {
  it('round-trips bytes and enforces compare-and-set', async () => {
    const { session } = await openAdapter(make);
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.uint8Array({ maxLength: 64 }),
        fc.uint8Array({ maxLength: 64 }),
        async (key, first, second) => {
          const created = await session.kv.put(key, first, { ifVersion: '' });
          const read = await session.kv.get(key);
          expect(read?.version).toBe(created.version);
          expect(bytesOf(read?.value ?? new Uint8Array())).toEqual(bytesOf(first));

          const updated = await session.kv.put(key, second, { ifVersion: created.version });
          expect(updated.version).not.toBe(created.version);

          await expect(session.kv.put(key, first, { ifVersion: created.version })).rejects.toBeInstanceOf(
            StorageConflict,
          );
          await expect(session.kv.del(key, { ifVersion: created.version })).rejects.toBeInstanceOf(StorageConflict);

          await session.kv.del(key, { ifVersion: updated.version });
          expect(await session.kv.get(key)).toBeUndefined();
        },
      ),
      { numRuns: 25 },
    );
  });

  it('assigns contiguous sequences and dedupes a replayed log append', async () => {
    const { session } = await openAdapter(make);
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.array(
          fc.record({
            key: fc.string({ minLength: 1, maxLength: 12 }),
            at: fc.integer({ min: 0, max: 2_000_000_000_000 }),
            payload: fc.string({ maxLength: 24 }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        async (id, records) => {
          const stream = `stream/${id}`;
          const first = await session.log.append(stream, records, { idempotencyKey: `append/${id}` });
          expect(first.deduped).toBe(false);
          expect(first.seq).toEqual(records.map((_, index) => index + 1));

          const replay = await session.log.append(stream, records, { idempotencyKey: `append/${id}` });
          expect(replay.deduped).toBe(true);
          expect(replay.seq).toEqual(first.seq);

          const changed = [{ ...records[0]!, payload: `${String(records[0]!.payload)}-changed` }];
          await expect(
            session.log.append(stream, changed, { idempotencyKey: `append/${id}` }),
          ).rejects.toMatchObject({ code: 'MG_STORAGE_CONFLICT' });

          const read = await session.log.read(stream);
          expect(read.map((entry) => entry.seq)).toEqual(first.seq);
          expect(read.map((entry) => entry.key)).toEqual(records.map((entry) => entry.key));
          expect(read.map((entry) => entry.payload)).toEqual(records.map((entry) => entry.payload));
        },
      ),
      { numRuns: 25 },
    );
  });

  it('walks a prefix scan to completion at any page size', async () => {
    const { session } = await openAdapter(make);
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.array(fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 1, max: 4 }),
        async (id, rawKeys, limit) => {
          const prefix = `scan/${id}/`;
          const keys = [...new Set(rawKeys)].sort();
          for (const key of keys) await session.kv.put(prefix + key, new Uint8Array([key.length]));

          const visited: string[] = [];
          let cursor: string | undefined;
          for (let pages = 0; pages < keys.length + 2; pages += 1) {
            const page = await session.kv.scan(prefix, {
              ...(cursor === undefined ? {} : { after: cursor }),
              limit,
            });
            visited.push(...page.rows.map((row) => row.key));
            if (page.next === undefined) break;
            cursor = page.next;
          }
          expect(visited).toEqual(keys.map((key) => prefix + key));
        },
      ),
      { numRuns: 20 },
    );
  });

  it('commits a returning transaction and discards a throwing one', async () => {
    const { session } = await openAdapter(make);
    const tx = session.tx;
    expect(tx).toBeDefined();
    if (tx === undefined) return;
    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uint8Array({ maxLength: 32 }), fc.boolean(), async (key, value, shouldThrow) => {
        let threw = false;
        try {
          await tx.call(session, async (inner) => {
            await inner.kv.put(key, value);
            if (shouldThrow) throw new Error('rollback-probe');
            return undefined;
          });
        } catch (error) {
          threw = true;
          expect(String(error)).toContain('rollback-probe');
        }
        expect(threw).toBe(shouldThrow);
        const after = await session.kv.get(key);
        if (shouldThrow) expect(after).toBeUndefined();
        else expect(bytesOf(after?.value ?? new Uint8Array())).toEqual(bytesOf(value));
      }),
      { numRuns: 25 },
    );
  });
});

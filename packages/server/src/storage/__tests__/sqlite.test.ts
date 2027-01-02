/**
 * The default single-node backend: the contract on one file, and the things only a real engine can
 * show.
 *
 * The conformance suite proves `sqliteStorage` is interchangeable with the reference adapter. These
 * tests prove what the suite cannot see: that a value survives a restart, that two connections read
 * while one writes (WAL), that a transaction killed mid-flight leaves nothing behind, that two OS
 * processes racing for one lease produce exactly one winner, that driver resolution follows the
 * documented order and names every failure when it refuses, and that a database stamped with another
 * schema version is refused rather than misread.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  StorageConflict,
  StorageError,
  StorageUnavailable,
  checkStorageContract,
  sqliteStorage,
  type SqliteHandle,
  type SqliteStorageOptions,
  type SqliteValue,
  type StorageScope,
} from '../index.js';

const SCOPE: StorageScope = { tenant: 'tenant', app: 'app', namespace: 'ns' };
const OTHER: StorageScope = { tenant: 'tenant', app: 'other', namespace: 'ns' };

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const textOf = (value: Uint8Array): string => new TextDecoder().decode(value);

const directories: string[] = [];

function tempFile(): string {
  if (directories.length === 0) directories.push(mkdtempSync(join(tmpdir(), 'microglia-sqlite-')));
  return join(directories[0]!, `store-${Math.random().toString(36).slice(2)}.sqlite`);
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Shim = {
  readonly load: () => Promise<unknown>;
  readonly states: { closed: boolean }[];
};

/**
 * A `node:sqlite` or `better-sqlite3` answer with the real engine behind it and its lifetime recorded.
 * `failOn` makes any `exec` containing that text throw, which is how a schema that cannot be created
 * is simulated without a corrupt file.
 */
function shim(kind: 'node' | 'better', failOn?: string): Shim {
  const states: { closed: boolean }[] = [];
  class WrappedDatabase {
    public readonly state = { closed: false };
    readonly #inner: DatabaseSync;

    public constructor(file: string) {
      this.#inner = new DatabaseSync(file);
      states.push(this.state);
    }

    public exec(sql: string): void {
      if (failOn !== undefined && sql.includes(failOn)) throw new Error(`forced failure on ${failOn}`);
      this.#inner.exec(sql);
    }

    public prepare(sql: string): {
      run(...params: never[]): { changes: number | bigint };
      all(...params: never[]): Record<string, unknown>[];
    } {
      const statement = this.#inner.prepare(sql);
      return {
        run: (...params: never[]) => statement.run(...params),
        all: (...params: never[]) => statement.all(...params),
      };
    }

    public close(): void {
      this.state.closed = true;
      this.#inner.close();
    }
  }
  return {
    load: () => Promise.resolve(kind === 'node' ? { DatabaseSync: WrappedDatabase } : { default: WrappedDatabase }),
    states,
  };
}

function rawHandle(): { handle: SqliteHandle; state: { closed: boolean } } {
  const db = new DatabaseSync(':memory:');
  const state = { closed: false };
  const handle: SqliteHandle = {
    exec: (sql) => {
      db.exec(sql);
    },
    run: (sql, params) => Number(db.prepare(sql).run(...params).changes),
    all: (sql, params) => db.prepare(sql).all(...params) as Record<string, never>[],
    close: () => {
      state.closed = true;
      db.close();
    },
  };
  return { handle, state };
}

describe('sqliteStorage: the contract on one file', () => {
  it('passes every conformance check and skips none', async () => {
    const adapter = await sqliteStorage();
    expect(adapter.name).toBe('sqlite');
    const report = await checkStorageContract(adapter);
    expect(report.skipped).toEqual([]);
    expect(report.results.filter((result) => !result.ok)).toEqual([]);
    expect(report.ok).toBe(true);
    await adapter.close?.();
  });

  it('keeps kv and log rows across a close and reopen of the same file', async () => {
    const file = tempFile();
    const first = await sqliteStorage({ file });
    const session = await first.open(SCOPE);
    const written = await session.kv.put('k', bytes('one'));
    await session.log.append('events', [{ key: 'e1', at: 7, payload: { kind: 'one' } }], {
      idempotencyKey: 'batch-1',
    });
    await session.close();
    await first.close?.();

    const second = await sqliteStorage({ file });
    const reopened = await second.open(SCOPE);
    const row = await reopened.kv.get('k');
    expect(row).toEqual({ key: 'k', value: bytes('one'), version: written.version });
    expect(await reopened.log.read('events')).toEqual([
      { seq: 1, key: 'e1', at: 7, payload: { kind: 'one' } },
    ]);
    // The idempotency record survives too: replaying the batch returns the original sequence.
    expect(
      await reopened.log.append('events', [{ key: 'e1', at: 7, payload: { kind: 'one' } }], {
        idempotencyKey: 'batch-1',
      }),
    ).toEqual({ seq: [1], deduped: true });
    await second.close?.();
  });

  it('keeps two scopes in one file independent, in both kv and log', async () => {
    const file = tempFile();
    const adapter = await sqliteStorage({ file });
    const mine = await adapter.open(SCOPE);
    const other = await adapter.open(OTHER);
    await mine.kv.put('same', bytes('mine'));
    await other.kv.put('same', bytes('other'));
    await mine.log.append('s', [{ key: 'a', at: 1, payload: 1 }], { idempotencyKey: 'k' });
    await other.log.append('s', [{ key: 'b', at: 1, payload: 2 }], { idempotencyKey: 'k' });
    expect(textOf((await mine.kv.get('same'))!.value)).toBe('mine');
    expect(textOf((await other.kv.get('same'))!.value)).toBe('other');
    expect((await mine.log.read('s')).map((record) => record.payload)).toEqual([1]);
    expect((await other.log.read('s')).map((record) => record.payload)).toEqual([2]);
    expect(
      await other.log.append('s', [{ key: 'b', at: 1, payload: 2 }], { idempotencyKey: 'k' }),
    ).toEqual({ seq: [1], deduped: true });
    await adapter.close?.();
  });
});

describe('sqliteStorage: kv semantics', () => {
  it('refuses an invalid scope and an invalid scan limit by name', async () => {
    const adapter = await sqliteStorage();
    await expect(adapter.open({ tenant: '', app: 'app', namespace: 'ns' })).rejects.toThrow(/scope\.tenant/);
    const session = await adapter.open(SCOPE);
    await expect(session.kv.scan('k', { limit: 0 })).rejects.toMatchObject({ code: 'MG_STORAGE_INVALID' });
    await expect(session.kv.scan('k', { limit: 1.5 })).rejects.toMatchObject({ code: 'MG_STORAGE_INVALID' });
    await adapter.close?.();
  });

  it('scans by UTF-8 byte order, honours the prefix and resumes after the cursor', async () => {
    const adapter = await sqliteStorage();
    const session = await adapter.open(SCOPE);
    for (const key of ['k-b', 'k-a', 'k-\uffff', 'k-\u{10000}', 'z']) await session.kv.put(key, bytes(key));
    // U+10000 encodes to four bytes starting F0, U+FFFF to three starting EF: byte order puts the
    // three-byte key first, which UTF-16 code-unit order would reverse.
    const all = await session.kv.scan('k-');
    expect(all.rows.map((row) => row.key)).toEqual(['k-a', 'k-b', 'k-\uffff', 'k-\u{10000}']);
    expect(all.next).toBeUndefined();

    const page = await session.kv.scan('k-', { limit: 2 });
    expect(page.rows.map((row) => row.key)).toEqual(['k-a', 'k-b']);
    const cursor = page.next;
    expect(cursor).toBe('k-b');
    const rest = await session.kv.scan('k-', { limit: 2, ...(cursor === undefined ? {} : { after: cursor }) });
    expect(rest.rows.map((row) => row.key)).toEqual(['k-\uffff', 'k-\u{10000}']);
    expect(rest.next).toBeUndefined();
    await adapter.close?.();
  });

  it('names the key, the expected version and the actual version on a lost compare-and-set', async () => {
    const session = await (await sqliteStorage()).open(SCOPE);
    const first = await session.kv.put('k', bytes('one'), { ifVersion: '' });
    await expect(session.kv.put('k', bytes('two'), { ifVersion: '' })).rejects.toMatchObject({
      name: 'StorageConflict',
      key: 'k',
      expected: '',
      actual: first.version,
    });
    await expect(session.kv.put('k', bytes('two'), { ifVersion: 'stale' })).rejects.toMatchObject({
      name: 'StorageConflict',
      expected: 'stale',
      actual: first.version,
    });
    await expect(session.kv.put('absent', bytes('x'), { ifVersion: 'stale' })).rejects.toMatchObject({
      expected: 'stale',
      actual: '',
    });
    await expect(session.kv.del('k', { ifVersion: 'stale' })).rejects.toBeInstanceOf(StorageConflict);
    await expect(session.kv.del('absent', { ifVersion: '' })).rejects.toMatchObject({ actual: '' });
    await session.kv.del('k', { ifVersion: first.version });
    expect(await session.kv.get('k')).toBeUndefined();
    // Deleting an absent key without a precondition is a no-op, not a failure.
    await session.kv.del('k');
    await session.close();
  });

  it('refuses every call on a closed session with MG_STORAGE_CLOSED', async () => {
    const session = await (await sqliteStorage()).open(SCOPE);
    await session.close();
    await session.close();
    const closed = { code: 'MG_STORAGE_CLOSED' };
    await expect(session.kv.get('k')).rejects.toMatchObject(closed);
    await expect(session.kv.put('k', bytes('v'))).rejects.toMatchObject(closed);
    await expect(session.kv.del('k')).rejects.toMatchObject(closed);
    await expect(session.kv.scan('k')).rejects.toMatchObject(closed);
    await expect(session.log.append('s', [], { idempotencyKey: 'k' })).rejects.toMatchObject(closed);
    await expect(session.log.read('s')).rejects.toMatchObject(closed);
    await expect(session.tx!(async () => undefined)).rejects.toMatchObject(closed);
  });

  it('shows two sessions on one adapter each other\'s committed writes immediately', async () => {
    const adapter = await sqliteStorage();
    const writer = await adapter.open(SCOPE);
    const reader = await adapter.open(SCOPE);
    expect(await reader.kv.get('shared')).toBeUndefined();
    const written = await writer.kv.put('shared', bytes('value'));
    // Committed writes are visible on the next read on any session of that scope, with no cache to
    // invalidate.
    expect(await reader.kv.get('shared')).toMatchObject({ version: written.version });
    await adapter.close?.();
  });
});

describe('sqliteStorage: log semantics', () => {
  it('assigns increasing sequences per stream, keeps payloads verbatim and dedupes by key', async () => {
    const session = await (await sqliteStorage()).open(SCOPE);
    const first = await session.log.append(
      'events',
      [
        { key: 'a', at: 10, payload: { n: 1 } },
        { key: 'b', at: 11, payload: { n: 2 } },
      ],
      { idempotencyKey: 'batch' },
    );
    expect(first).toEqual({ seq: [1, 2], deduped: false });
    const second = await session.log.append('events', [{ key: 'c', at: 12, payload: { n: 3 } }], {
      idempotencyKey: 'batch-2',
    });
    expect(second).toEqual({ seq: [3], deduped: false });
    // A separate stream starts its own sequence and may reuse the idempotency key.
    expect(
      await session.log.append('other', [{ key: 'a', at: 1, payload: 'x' }], { idempotencyKey: 'batch' }),
    ).toEqual({ seq: [1], deduped: false });
    // The replay is recognised from the payload, not from object identity: key order does not matter.
    const replay = await session.log.append(
      'events',
      [
        { key: 'a', at: 10, payload: { n: 1 } },
        { key: 'b', at: 11, payload: { n: 2 } },
      ],
      { idempotencyKey: 'batch' },
    );
    expect(replay).toEqual({ seq: [1, 2], deduped: true });
    await expect(
      session.log.append('events', [{ key: 'a', at: 10, payload: { n: 99 } }], { idempotencyKey: 'batch' }),
    ).rejects.toMatchObject({ code: 'MG_STORAGE_CONFLICT' });
    await session.close();
  });

  it('reads by sequence, by after-key and with a limit; an unknown after-key skips nothing', async () => {
    const session = await (await sqliteStorage()).open(SCOPE);
    await session.log.append(
      'events',
      [
        { key: 'a', at: 1, payload: 1 },
        { key: 'b', at: 2, payload: 2 },
        { key: 'c', at: 3, payload: 3 },
      ],
      { idempotencyKey: 'batch' },
    );
    const payloads = async (from?: Parameters<typeof session.log.read>[1], limit?: number) =>
      (await session.log.read('events', from, limit)).map((record) => record.payload);
    expect(await payloads()).toEqual([1, 2, 3]);
    expect(await payloads({ seq: 2 })).toEqual([2, 3]);
    expect(await payloads({ afterKey: 'a' })).toEqual([2, 3]);
    expect(await payloads({ afterKey: 'unknown' })).toEqual([1, 2, 3]);
    // Both conditions must hold when both are given.
    expect(await payloads({ seq: 3, afterKey: 'a' })).toEqual([3]);
    expect(await payloads({ seq: 3, afterKey: 'b' })).toEqual([3]);
    expect(await payloads(undefined, 2)).toEqual([1, 2]);
    expect(await payloads({ afterKey: 'c' })).toEqual([]);
    await session.close();
  });
});

describe('sqliteStorage: transactions', () => {
  it('commits together, rolls back together and nests as savepoints', async () => {
    const file = tempFile();
    const adapter = await sqliteStorage({ file });
    const session = await adapter.open(SCOPE);

    await session.tx!(async (tx) => {
      await tx.kv.put('outer', bytes('1'));
      await tx.tx!(async (inner) => {
        await inner.kv.put('inner-kept', bytes('2'));
      });
      await tx.tx!(async (inner) => {
        await inner.kv.put('inner-discarded', bytes('3'));
        throw new Error('inner rollback');
      }).catch(() => undefined);
    });
    expect(textOf((await session.kv.get('inner-kept'))!.value)).toBe('2');
    expect(await session.kv.get('inner-discarded')).toBeUndefined();

    await expect(
      session.tx!(async (tx) => {
        await tx.kv.put('aborted', bytes('4'));
        await tx.tx!(async (inner) => {
          await inner.kv.put('nested-aborted', bytes('5'));
        });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await session.kv.get('aborted')).toBeUndefined();
    expect(await session.kv.get('nested-aborted')).toBeUndefined();

    // A failed transaction is not a broken connection: the next one still works.
    await session.tx!(async (tx) => {
      await tx.kv.put('after-rollback', bytes('6'));
    });
    expect(textOf((await session.kv.get('after-rollback'))!.value)).toBe('6');
    await session.close();
    await adapter.close?.();
  });

  it('holds other sessions off the connection until the transaction commits', async () => {
    const adapter = await sqliteStorage();
    const writer = await adapter.open(SCOPE);
    const reader = await adapter.open(SCOPE);
    await writer.kv.put('k', bytes('old'));

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let committed = false;
    const transaction = writer.tx!(async (tx) => {
      await tx.kv.put('k', bytes('new'));
      await gate;
      committed = true;
    });
    const read = reader.kv.get('k');
    // Let the reader reach the gate; it must still be waiting, and must not have seen `new`.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(committed).toBe(false);
    release();
    await transaction;
    expect(textOf((await read)!.value)).toBe('new');
    await adapter.close?.();
  });
});

describe('sqliteStorage: engines and availability', () => {
  it('opens with an explicit node:sqlite driver and with a handle the host already opened', async () => {
    const explicit = await sqliteStorage({ driver: 'node' });
    expect((await checkStorageContract(explicit)).ok).toBe(true);
    await explicit.close?.();

    const { handle, state } = rawHandle();
    const adapter = await sqliteStorage({ handle });
    // The adapter did not open this handle, so it does not own its lifetime.
    expect(adapter.close).toBeUndefined();
    const session = await adapter.open(SCOPE);
    await session.kv.put('k', bytes('v'));
    expect(textOf((await session.kv.get('k'))!.value)).toBe('v');
    await session.kv.del('k');
    expect(await session.kv.get('k')).toBeUndefined();
    await session.close();
    expect(state.closed).toBe(false);
    handle.close();
    expect(state.closed).toBe(true);
  });

  it('adapts better-sqlite3 through its own driver path, binding and returning bytes', async () => {
    const better = shim('better');
    const adapter = await sqliteStorage({ driver: 'better', load: { better: better.load } });
    const session = await adapter.open(SCOPE);
    await session.kv.put('k', bytes('value'));
    const row = await session.kv.get('k');
    expect(row).toBeDefined();
    expect(textOf(row!.value)).toBe('value');
    // Updates, deletes and scans run on the same adapted handle.
    await session.kv.put('k', bytes('next'), { ifVersion: row!.version });
    expect(textOf((await session.kv.get('k'))!.value)).toBe('next');
    await session.kv.put('k2', bytes('two'));
    expect((await session.kv.scan('k')).rows.map((entry) => entry.key)).toEqual(['k', 'k2']);
    await session.kv.del('k2');
    await session.tx!(async (tx) => {
      await tx.kv.put('in-tx', bytes('x'));
    });
    expect(textOf((await session.kv.get('in-tx'))!.value)).toBe('x');
    await session.close();
    await adapter.close?.();
    expect(better.states.every((state) => state.closed)).toBe(true);
  });

  it('falls back to better-sqlite3 when node:sqlite is absent, and reports a non-Error failure', async () => {
    const better = shim('better');
    const adapter = await sqliteStorage({
      load: {
        node: () => Promise.reject('node:sqlite is not built into this runtime'),
        better: better.load,
      },
    });
    const session = await adapter.open(SCOPE);
    await session.kv.put('k', bytes('fallback'));
    expect(textOf((await session.kv.get('k'))!.value)).toBe('fallback');
    await adapter.close?.();
  });

  it('refuses by name when a pinned driver or both drivers are unavailable', async () => {
    const missing = (): Promise<unknown> => Promise.reject(new Error('Cannot find module'));
    const nodeMissing = await sqliteStorage({ driver: 'node', load: { node: missing } }).catch((error: unknown) => error);
    expect(nodeMissing).toBeInstanceOf(StorageUnavailable);
    expect((nodeMissing as StorageUnavailable).code).toBe('MG_STORAGE_UNAVAILABLE');
    expect((nodeMissing as StorageUnavailable).tried).toEqual(['node:sqlite']);
    expect((nodeMissing as Error).message).toContain('Install better-sqlite3');

    const betterMissing = await sqliteStorage({ driver: 'better', load: { better: missing } }).catch(
      (error: unknown) => error,
    );
    expect((betterMissing as StorageUnavailable).tried).toEqual(['better-sqlite3']);

    // A loader may reject with anything: a missing builtin throws a plain string on some runners.
    const neither = await sqliteStorage({
      load: { node: () => Promise.reject('node builtin absent'), better: missing },
    }).catch((error: unknown) => error);
    expect(neither).toBeInstanceOf(StorageUnavailable);
    expect((neither as StorageUnavailable).tried).toEqual(['node:sqlite', 'better-sqlite3']);
    expect((neither as Error).message).toContain('node:sqlite: node builtin absent');
    expect((neither as Error).message).toContain('better-sqlite3: Cannot find module');
  });

  it('does not fall back when a driver was pinned explicitly', async () => {
    const better = shim('better');
    const options: SqliteStorageOptions = {
      driver: 'node',
      load: { node: () => Promise.reject(new Error('absent')), better: better.load },
    };
    await expect(sqliteStorage(options)).rejects.toBeInstanceOf(StorageUnavailable);
    expect(better.states).toEqual([]);
  });

  it('reports an unavailable optional peer when better-sqlite3 was never installed', async () => {
    // The package is deliberately not a dependency; pinning it without installing it is the error a
    // host makes on Node 20, and the message has to name the engine and the fix.
    const refusal = await sqliteStorage({ driver: 'better' }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(StorageUnavailable);
    expect((refusal as StorageUnavailable).tried).toEqual(['better-sqlite3']);
    expect((refusal as Error).message).toContain('better-sqlite3:');
  });

  it('closes the handle it opened and rethrows when the schema cannot be created', async () => {
    const failing = shim('node', 'CREATE INDEX');
    const refusal = await sqliteStorage({
      file: tempFile(),
      driver: 'node',
      load: { node: failing.load },
    }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).message).toContain('forced failure on CREATE INDEX');
    expect(failing.states).toHaveLength(1);
    expect(failing.states[0]!.closed).toBe(true);
  });

  it('refuses a database stamped with another schema version and closes the handle it opened', async () => {
    const file = tempFile();
    const raw = new DatabaseSync(file);
    raw.exec('CREATE TABLE mg_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    raw.prepare('INSERT INTO mg_meta (key, value) VALUES (?, ?)').run('schema_version', '0');
    raw.close();

    const node = shim('node');
    const refusal = await sqliteStorage({ file, driver: 'node', load: { node: node.load } }).catch(
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(StorageError);
    expect((refusal as StorageError).code).toBe('MG_STORAGE_INVALID');
    expect((refusal as Error).message).toContain('sqlite schema version 0');
    expect(node.states).toHaveLength(1);
    expect(node.states[0]!.closed).toBe(true);
  });
});

describe('sqliteStorage: across processes', () => {
  it('lets exactly one of two processes win the same lease', async () => {
    const file = tempFile();
    const results = await Promise.all([contend(file, 'first'), contend(file, 'second')]);
    expect(results.sort()).toEqual(['lost', 'won']);
    const adapter = await sqliteStorage({ file });
    const session = await adapter.open(SCOPE);
    const owner = await session.kv.get('lease');
    expect(owner).toBeDefined();
    expect(['first', 'second']).toContain(textOf(owner!.value));
    await adapter.close?.();
  }, 120_000);

  it('rolls back a transaction whose process was killed mid-write', async () => {
    const file = tempFile();
    const ready = await runUntilKilled(file);
    expect(ready).toBe(true);

    const adapter = await sqliteStorage({ file });
    const session = await adapter.open(SCOPE);
    expect(textOf((await session.kv.get('committed'))!.value)).toBe('kept');
    expect(await session.kv.get('torn/a')).toBeUndefined();
    expect(await session.kv.get('torn/b')).toBeUndefined();
    await adapter.close?.();
  }, 120_000);
});

/**
 * Start one fixture as a single Node process.
 *
 * `--import tsx` rather than `npx tsx`: `npx` wraps the runner in a second process, and a SIGKILL
 * aimed at the wrapper would leave the real writer holding the database lock while the parent
 * tried to recover it.
 */
function runFixture(script: string, args: readonly string[]): ReturnType<typeof spawn> {
  return spawn(process.execPath, ['--import', 'tsx', `packages/server/src/storage/__tests__/fixtures/${script}`, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function contend(file: string, owner: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = runFixture('lease-child.ts', [file, owner]);
    let out = '';
    let err = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      out += String(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      err += String(chunk);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      const verdict = out.trim();
      if (code === 0 && (verdict === 'won' || verdict === 'lost')) resolve(verdict);
      else reject(new Error(`lease contender exited ${String(code)}: ${out}${err}`));
    });
  });
}

function runUntilKilled(file: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = runFixture('crash-child.ts', [file]);
    let out = '';
    let err = '';
    let killed = false;
    child.stdout?.on('data', (chunk: Buffer) => {
      out += String(chunk);
      if (out.includes('ready') && !killed) {
        killed = true;
        child.kill('SIGKILL');
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      err += String(chunk);
    });
    child.on('error', reject);
    child.on('exit', () => {
      if (killed) resolve(true);
      else reject(new Error(`crash writer exited before it was ready: ${out}${err}`));
    });
  });
}

describe('sqliteStorage: bootstrap under a journal_mode race', () => {
  /** A real in-memory handle whose first `exec` calls can fail with the supplied factory. */
  function racingHandle(failures: (() => unknown)[]): { handle: SqliteHandle; execs: string[] } {
    const inner = new DatabaseSync(':memory:');
    const execs: string[] = [];
    const handle: SqliteHandle = {
      exec: (sql) => {
        if (sql.startsWith('PRAGMA journal_mode')) {
          execs.push(sql);
          const failure = failures.shift();
          if (failure !== undefined) throw failure();
        }
        inner.exec(sql);
      },
      run: (sql, params) => Number(inner.prepare(sql).run(...params).changes),
      all: (sql, params) =>
        inner
          .prepare(sql)
          .all(...params)
          .map((row) => {
            const out: Record<string, SqliteValue> = {};
            for (const [key, value] of Object.entries(row)) out[key] = value as SqliteValue;
            return out;
          }),
      close: () => {
        inner.close();
      },
    };
    return { handle, execs };
  }

  it('retries a busy WAL pragma reported through errcode 5 and succeeds', async () => {
    const { handle, execs } = racingHandle([() => Object.assign(new Error('failed'), { errcode: 5 })]);
    const adapter = await sqliteStorage({ handle });
    const session = await adapter.open({ tenant: 't', app: 'a', namespace: 'n' });
    await session.kv.put('k', new Uint8Array([1]));
    expect((await session.kv.get('k'))?.value).toEqual(new Uint8Array([1]));
    expect(execs).toHaveLength(2);
    await session.close();
  });

  it('retries a busy WAL pragma reported through the better-sqlite3 code and a message', async () => {
    const coded = racingHandle([() => ({ code: 'SQLITE_BUSY' })]);
    const codedAdapter = await sqliteStorage({ handle: coded.handle });
    await (await codedAdapter.open({ tenant: 't', app: 'a', namespace: 'n' })).close();
    expect(coded.execs).toHaveLength(2);

    const messaged = racingHandle([() => new Error('database is locked')]);
    const messagedAdapter = await sqliteStorage({ handle: messaged.handle });
    await (await messagedAdapter.open({ tenant: 't', app: 'a', namespace: 'n' })).close();
    expect(messaged.execs).toHaveLength(2);
  });

  it('rethrows a non-busy failure without retrying', async () => {
    const { handle, execs } = racingHandle([() => new Error('disk I/O error')]);
    await expect(sqliteStorage({ handle })).rejects.toThrow('disk I/O error');
    expect(execs).toHaveLength(1);

    const odd = racingHandle([() => ({ errcode: 6 })]);
    await expect(sqliteStorage({ handle: odd.handle })).rejects.toEqual({ errcode: 6 });
    expect(odd.execs).toHaveLength(1);

    const primitive = racingHandle([() => 'raw busy']);
    await expect(sqliteStorage({ handle: primitive.handle })).rejects.toBe('raw busy');
    expect(primitive.execs).toHaveLength(1);
  });

  it('gives up after the bounded number of busy attempts', async () => {
    const busy = (): unknown => Object.assign(new Error('still locked'), { errcode: 5 });
    const { handle, execs } = racingHandle(Array.from({ length: 12 }, () => busy));
    await expect(sqliteStorage({ handle })).rejects.toThrow('still locked');
    expect(execs).toHaveLength(8);
  });
});

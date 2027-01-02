/**
 * The conformance suite as a gate: the reference adapter must pass every check, and a deliberately
 * broken adapter must fail the check that names the clause it broke.
 *
 * The second half is the reason this file exists. A conformance suite is a test of adapters; a suite
 * that has never rejected anything is not a test of anything. Each wrapper below introduces one
 * specific defect — a missing log, reversed sequences, a `put` that ignores `ifVersion`, a scan that
 * loses its order, a key that is not idempotent, a generic error where a conflict is promised, an
 * adapter that cannot open — and the report must point at the contract clause rather than at a line.
 */
import { describe, expect, it } from 'vitest';
import type { StorageAdapter, StorageSession } from '../contract.js';
import { checkStorageContract, type StorageConformanceReport } from '../conformance.js';
import { memoryStorage } from '../memory.js';

function wrap(
  base: StorageAdapter,
  decorate: (session: StorageSession) => StorageSession,
): StorageAdapter {
  return {
    name: base.name,
    capabilities: base.capabilities,
    async open(scope) {
      return decorate(await base.open(scope));
    },
  };
}

function resultOf(report: StorageConformanceReport, name: string) {
  const found = report.results.find((result) => result.name === name);
  if (found === undefined) throw new Error(`no conformance result named ${name}`);
  return found;
}

describe('checkStorageContract: the reference adapter', () => {
  it('passes every check and skips none', async () => {
    const report = await checkStorageContract(memoryStorage());
    expect(report.adapter).toBe('memory');
    expect(report.skipped).toEqual([]);
    expect(report.results.filter((result) => !result.ok)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.results.map((result) => result.name)).toEqual([
      'descriptor',
      'session shape',
      'scope isolation',
      'kv round trip',
      'kv overwrite',
      'kv conditional writes',
      'kv delete',
      'kv scan',
      'kv scan cursor stability',
      'log append and read',
      'log idempotency',
      'transaction',
      'close',
    ]);
  });

  it('skips the transaction check, and only that one, when transactions are not advertised', async () => {
    const report = await checkStorageContract(memoryStorage({ transactions: false }));
    expect(report.ok).toBe(true);
    expect(report.skipped).toEqual(['transaction']);
    expect(report.results.some((result) => result.name === 'transaction')).toBe(false);
  });
});

describe('checkStorageContract: injected defects', () => {
  it('names the missing log on a session that omits it', async () => {
    const broken = wrap(memoryStorage(), (session) => ({
      scope: session.scope,
      kv: session.kv,
      close: session.close,
    }) as unknown as StorageSession);
    const report = await checkStorageContract(broken);
    expect(report.ok).toBe(false);
    const shape = resultOf(report, 'session shape');
    expect(shape.ok).toBe(false);
    expect(shape.path).toBe('session.log');
  });

  it('rejects out-of-order sequences from log.append', async () => {
    const reversed = wrap(memoryStorage(), (session) => ({
      ...session,
      log: {
        ...session.log,
        async append(stream, records, opts) {
          const result = await session.log.append(stream, records, opts);
          return { ...result, seq: [...result.seq].reverse() };
        },
      },
    }));
    const report = await checkStorageContract(reversed);
    expect(report.ok).toBe(false);
    const append = resultOf(report, 'log append and read');
    expect(append.ok).toBe(false);
    expect(append.path).toBe('log.append.seq');
  });

  it('rejects a put that silently overwrites instead of honouring ifVersion', async () => {
    const overwriting = wrap(memoryStorage(), (session) => ({
      ...session,
      kv: {
        ...session.kv,
        async put(key, value) {
          return session.kv.put(key, value);
        },
      },
    }));
    const report = await checkStorageContract(overwriting);
    expect(report.ok).toBe(false);
    const conditional = resultOf(report, 'kv conditional writes');
    expect(conditional.ok).toBe(false);
    expect(conditional.path).toBe('kv.put.ifVersion');
  });

  it('rejects an append that forgets its idempotency key', async () => {
    let calls = 0;
    const forgetful = wrap(memoryStorage(), (session) => ({
      ...session,
      log: {
        ...session.log,
        async append(stream, records, opts) {
          calls += 1;
          return session.log.append(stream, records, { idempotencyKey: `${opts.idempotencyKey}-${String(calls)}` });
        },
      },
    }));
    const report = await checkStorageContract(forgetful);
    expect(report.ok).toBe(false);
    const idempotency = resultOf(report, 'log idempotency');
    expect(idempotency.ok).toBe(false);
    expect(idempotency.path).toBe('log.append.deduped');
  });

  it('rejects a scan that returns keys out of order', async () => {
    const unordered = wrap(memoryStorage(), (session) => ({
      ...session,
      kv: {
        ...session.kv,
        async scan(prefix, page) {
          const result = await session.kv.scan(prefix, page);
          return { ...result, rows: [...result.rows].reverse() };
        },
      },
    }));
    const report = await checkStorageContract(unordered);
    expect(report.ok).toBe(false);
    const scan = resultOf(report, 'kv scan');
    expect(scan.ok).toBe(false);
    expect(scan.path).toBe('kv.scan.order');
  });

  it('rejects a conflict that arrives as a generic error rather than a StorageConflict', async () => {
    let puts = 0;
    const generic = wrap(memoryStorage(), (session) => ({
      ...session,
      kv: {
        ...session.kv,
        async put(key, value, opts) {
          if (opts?.ifVersion === '') {
            puts += 1;
            if (puts > 1) throw new Error('generic failure');
          }
          return session.kv.put(key, value, opts);
        },
      },
    }));
    const report = await checkStorageContract(generic);
    expect(report.ok).toBe(false);
    const conditional = resultOf(report, 'kv conditional writes');
    expect(conditional.ok).toBe(false);
    expect(conditional.path).toBe('kv.put.ifVersion');
    expect(conditional.detail).toContain('StorageConflict');
  });

  it('reports a descriptor violation with the adapter field path', async () => {
    const unnamed: StorageAdapter = { ...memoryStorage(), name: '' };
    const report = await checkStorageContract(unnamed);
    expect(report.ok).toBe(false);
    const descriptor = resultOf(report, 'descriptor');
    expect(descriptor.ok).toBe(false);
    expect(descriptor.path).toBe('adapter.name');
  });

  it('re-reads the capabilities when describing the adapter, naming the descriptor path when they turn invalid', async () => {
    let reads = 0;
    const shifty: StorageAdapter = {
      name: 'shifty',
      get capabilities() {
        reads += 1;
        return reads === 1
          ? { transactions: true, rangeScan: true }
          : ({ transactions: true, rangeScan: true, timeBuckets: 'yes' } as unknown as StorageAdapter['capabilities']);
      },
      open: () => Promise.reject(new Error('unused')),
    };
    const report = await checkStorageContract(shifty);
    const descriptor = resultOf(report, 'descriptor');
    expect(descriptor.ok).toBe(false);
    expect(descriptor.path).toBe('descriptor.capabilities.timeBuckets');
  });

  it('reports an adapter that cannot open a session, whether it throws an Error or anything else', async () => {
    const failing: StorageAdapter = {
      name: 'failing',
      capabilities: { transactions: true, rangeScan: true },
      async open() {
        throw new Error('open failed');
      },
    };
    const report = await checkStorageContract(failing);
    expect(report.ok).toBe(false);
    expect(resultOf(report, 'descriptor').ok).toBe(true);
    const session = resultOf(report, 'session shape');
    expect(session.ok).toBe(false);
    expect(session.path).toBeNull();
    expect(session.detail).toBe('open failed');

    const throwing: StorageAdapter = {
      name: 'throwing',
      capabilities: { transactions: true, rangeScan: true },
      async open() {
        throw 'not an error object';
      },
    };
    const thrown = await checkStorageContract(throwing);
    const result = resultOf(thrown, 'session shape');
    expect(result.ok).toBe(false);
    expect(result.path).toBeNull();
    expect(result.detail).toBe('not an error object');
  });
});

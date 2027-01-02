/**
 * The guards and the schema, against every shape they claim to reject.
 *
 * A guard that only sees well-formed input passes forever. Each function here is fed the malformed
 * shapes a host actually produces — a missing capability, a `null` instead of an object, a method
 * that is a string, an optional flag present as a number — and each must name the path that is wrong.
 */
import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../memory.js';
import {
  checkStorageAdapter,
  checkStorageDescriptor,
  checkStorageScope,
  checkStorageSession,
  describeStorage,
} from '../guard.js';
import { STORAGE_CONTRACT_SCHEMA } from '../schema.js';

describe('checkStorageScope', () => {
  it('rejects anything that is not an object, a null and an array included', () => {
    for (const value of [null, 'scope', 42, []]) {
      expect(checkStorageScope(value)).toEqual([{ path: 'scope', message: 'must be an object' }]);
    }
  });

  it('names every coordinate that is missing, empty or not a string', () => {
    expect(checkStorageScope({})).toEqual([
      { path: 'scope.tenant', message: 'must be a non-empty string' },
      { path: 'scope.app', message: 'must be a non-empty string' },
      { path: 'scope.namespace', message: 'must be a non-empty string' },
    ]);
    expect(checkStorageScope({ tenant: '', app: 7, namespace: 'ns' })).toEqual([
      { path: 'scope.tenant', message: 'must be a non-empty string' },
      { path: 'scope.app', message: 'must be a non-empty string' },
    ]);
  });

  it('accepts a scope whose three coordinates are non-empty strings', () => {
    expect(checkStorageScope({ tenant: 't', app: 'a', namespace: 'n' })).toEqual([]);
  });
});

describe('checkStorageDescriptor', () => {
  it('rejects a non-object', () => {
    expect(checkStorageDescriptor(null)).toEqual([{ path: 'descriptor', message: 'must be an object' }]);
  });

  it('reports the name and the capabilities independently', () => {
    expect(checkStorageDescriptor({ name: '' })).toEqual([
      { path: 'descriptor.name', message: 'must be a non-empty string' },
      { path: 'descriptor.capabilities', message: 'must be an object' },
    ]);
    expect(checkStorageDescriptor({ name: 'memory', capabilities: null })).toEqual([
      { path: 'descriptor.capabilities', message: 'must be an object' },
    ]);
  });

  it('requires both required capabilities and validates the optional ones only when present', () => {
    expect(checkStorageDescriptor({ name: 'memory', capabilities: {} })).toEqual([
      { path: 'descriptor.capabilities.transactions', message: 'must be a boolean' },
      { path: 'descriptor.capabilities.rangeScan', message: 'must be a boolean' },
    ]);
    expect(
      checkStorageDescriptor({
        name: 'memory',
        capabilities: { transactions: true, rangeScan: true, timeBuckets: 'yes', textSearch: 1 },
      }),
    ).toEqual([
      { path: 'descriptor.capabilities.timeBuckets', message: 'must be a boolean when present' },
      { path: 'descriptor.capabilities.textSearch', message: 'must be a boolean when present' },
    ]);
  });

  it('accepts a complete descriptor', () => {
    expect(
      checkStorageDescriptor({
        name: 'memory',
        capabilities: { transactions: true, rangeScan: true, timeBuckets: false, textSearch: true },
      }),
    ).toEqual([]);
  });
});

describe('checkStorageAdapter', () => {
  it('rejects a non-object', () => {
    expect(checkStorageAdapter(undefined)).toEqual([{ path: 'adapter', message: 'must be an object' }]);
  });

  it('names a bad name, bad capabilities and a missing open in one pass', () => {
    expect(checkStorageAdapter({ capabilities: { transactions: 'yes', rangeScan: true } })).toEqual([
      { path: 'adapter.name', message: 'must be a non-empty string' },
      { path: 'adapter.capabilities.transactions', message: 'must be a boolean' },
      { path: 'adapter.open', message: 'must be a function' },
    ]);
  });

  it('rejects a close that is present but not callable, and accepts one that is absent', () => {
    const core = { name: 'custom', capabilities: { transactions: false, rangeScan: true }, open: () => Promise.reject(new Error('unused')) };
    expect(checkStorageAdapter({ ...core, close: 'later' })).toEqual([
      { path: 'adapter.close', message: 'must be a function when present' },
    ]);
    expect(checkStorageAdapter(core)).toEqual([]);
    expect(checkStorageAdapter({ ...core, close: () => Promise.resolve() })).toEqual([]);
  });
});

describe('checkStorageSession', () => {
  it('rejects a non-object', () => {
    expect(checkStorageSession(null)).toEqual([{ path: 'session', message: 'must be an object' }]);
  });

  it('reports both method tables when both are missing', () => {
    expect(checkStorageSession({})).toEqual([
      { path: 'session.kv', message: 'must be an object' },
      { path: 'session.log', message: 'must be an object' },
      { path: 'session.close', message: 'must be a function' },
    ]);
  });

  it('names every missing method, a non-callable tx and a non-callable close', () => {
    expect(
      checkStorageSession({
        kv: { get: () => undefined },
        log: {},
        tx: 'sometimes',
        close: undefined,
      }),
    ).toEqual([
      { path: 'session.kv.put', message: 'must be a function' },
      { path: 'session.kv.del', message: 'must be a function' },
      { path: 'session.kv.scan', message: 'must be a function' },
      { path: 'session.log.append', message: 'must be a function' },
      { path: 'session.log.read', message: 'must be a function' },
      { path: 'session.tx', message: 'must be a function when present' },
      { path: 'session.close', message: 'must be a function' },
    ]);
  });

  it('accepts a full session with or without tx', () => {
    const method = (): Promise<never> => Promise.reject(new Error('unused'));
    const base = {
      kv: { get: method, put: method, del: method, scan: method },
      log: { append: method, read: method },
      close: method,
    };
    expect(checkStorageSession(base)).toEqual([]);
    expect(checkStorageSession({ ...base, tx: method })).toEqual([]);
  });
});

describe('describeStorage', () => {
  it('copies the two required flags and omits an optional flag the adapter does not declare', () => {
    expect(describeStorage(memoryStorage())).toEqual({
      name: 'memory',
      capabilities: { transactions: true, rangeScan: true },
    });
    expect(Object.keys(describeStorage(memoryStorage()).capabilities).sort()).toEqual(['rangeScan', 'transactions']);
  });

  it('carries optional flags the adapter declares and drops anything else on the adapter', () => {
    const adapter = {
      name: 'custom',
      capabilities: { transactions: false, rangeScan: true, timeBuckets: true, textSearch: false },
      open: () => Promise.reject(new Error('unused')),
      extra: 'not part of the descriptor',
    };
    expect(describeStorage(adapter)).toEqual({
      name: 'custom',
      capabilities: { transactions: false, rangeScan: true, timeBuckets: true, textSearch: false },
    });
  });
});

describe('STORAGE_CONTRACT_SCHEMA', () => {
  it('agrees with the hand-written guard about the required fields', () => {
    expect(STORAGE_CONTRACT_SCHEMA.$defs.descriptor.required).toEqual(['name', 'capabilities']);
    expect(STORAGE_CONTRACT_SCHEMA.$defs.capabilities.required).toEqual(['transactions', 'rangeScan']);
    expect(STORAGE_CONTRACT_SCHEMA.$defs.scope.required).toEqual(['tenant', 'app', 'namespace']);
    expect(STORAGE_CONTRACT_SCHEMA.$defs.logEntry.required).toEqual(['key', 'at', 'payload']);
    expect(STORAGE_CONTRACT_SCHEMA.$ref).toBe('#/$defs/descriptor');
  });

  it('describes exactly the fields describeStorage emits, with no extras allowed', () => {
    const properties = Object.keys(STORAGE_CONTRACT_SCHEMA.$defs.descriptor.properties).sort();
    expect(properties).toEqual(['capabilities', 'name']);
    expect(STORAGE_CONTRACT_SCHEMA.$defs.descriptor.additionalProperties).toBe(false);
    expect(STORAGE_CONTRACT_SCHEMA.$defs.capabilities.additionalProperties).toBe(false);
    expect(Object.keys(describeStorage(memoryStorage())).sort()).toEqual(properties);
  });
});

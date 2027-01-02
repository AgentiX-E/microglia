/**
 * Hand-written guards for the storage contract.
 *
 * A host implements the port, and a host's mistake should surface as a path — `session.log.append is
 * not a function` — at `open`, not as an `undefined is not a function` inside a domain store three
 * layers up. These guards are the check that turns a broken adapter into a named violation with the
 * path of the offending field.
 *
 * They are hand-written rather than schema-driven because the repository has no runtime dependency
 * and does not intend to acquire one for `ajv`; and because a guard can check more than a schema can
 * describe — that `open` is callable, that a scope's coordinates are non-empty strings, that an
 * optional capability is absent rather than `null`. `schema.ts` carries the same shape as a JSON
 * Schema for readers outside this process, and the conformance suite asserts the two agree on the
 * descriptor.
 *
 * Every function returns a list rather than throwing: a validation that reports one problem at a
 * time makes a host fix its adapter one run at a time.
 */
import type { StorageAdapter, StorageCapabilities, StorageDescriptor } from './contract.js';

/** One contract violation: where it is, and what is wrong with it. */
export type StorageViolation = {
  readonly path: string;
  readonly message: string;
};

const SCOPE_FIELDS = ['tenant', 'app', 'namespace'] as const;
const REQUIRED_CAPABILITIES = ['transactions', 'rangeScan'] as const;
const OPTIONAL_CAPABILITIES = ['timeBuckets', 'textSearch'] as const;
const KV_METHODS = ['get', 'put', 'del', 'scan'] as const;
const LOG_METHODS = ['append', 'read'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function checkCapabilities(value: unknown, prefix: string): StorageViolation[] {
  if (!isRecord(value)) return [{ path: prefix, message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  for (const flag of REQUIRED_CAPABILITIES) {
    if (typeof value[flag] !== 'boolean') {
      violations.push({ path: `${prefix}.${flag}`, message: 'must be a boolean' });
    }
  }
  for (const flag of OPTIONAL_CAPABILITIES) {
    const candidate = value[flag];
    if (candidate !== undefined && typeof candidate !== 'boolean') {
      violations.push({ path: `${prefix}.${flag}`, message: 'must be a boolean when present' });
    }
  }
  return violations;
}

function checkMethods(value: unknown, prefix: string, methods: readonly string[]): StorageViolation[] {
  if (!isRecord(value)) return [{ path: prefix, message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  for (const method of methods) {
    if (typeof value[method] !== 'function') {
      violations.push({ path: `${prefix}.${method}`, message: 'must be a function' });
    }
  }
  return violations;
}

/** Check a scope. Every coordinate must be a non-empty string. */
export function checkStorageScope(value: unknown): readonly StorageViolation[] {
  if (!isRecord(value)) return [{ path: 'scope', message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  for (const field of SCOPE_FIELDS) {
    const entry = value[field];
    if (!isNonEmptyString(entry)) {
      violations.push({ path: `scope.${field}`, message: 'must be a non-empty string' });
    }
  }
  return violations;
}

/** Check the serialisable descriptor against the shape `STORAGE_CONTRACT_SCHEMA` documents. */
export function checkStorageDescriptor(value: unknown): readonly StorageViolation[] {
  if (!isRecord(value)) return [{ path: 'descriptor', message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  if (!isNonEmptyString(value.name)) {
    violations.push({ path: 'descriptor.name', message: 'must be a non-empty string' });
  }
  violations.push(...checkCapabilities(value.capabilities, 'descriptor.capabilities'));
  return violations;
}

/** Check an adapter's structure: name, capabilities, `open`, and `close` when it is present. */
export function checkStorageAdapter(value: unknown): readonly StorageViolation[] {
  if (!isRecord(value)) return [{ path: 'adapter', message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  if (!isNonEmptyString(value.name)) {
    violations.push({ path: 'adapter.name', message: 'must be a non-empty string' });
  }
  violations.push(...checkCapabilities(value.capabilities, 'adapter.capabilities'));
  if (typeof value.open !== 'function') {
    violations.push({ path: 'adapter.open', message: 'must be a function' });
  }
  if (value.close !== undefined && typeof value.close !== 'function') {
    violations.push({ path: 'adapter.close', message: 'must be a function when present' });
  }
  return violations;
}

/** Check an opened session: `kv` and `log` method tables, optional `tx`, and `close`. */
export function checkStorageSession(value: unknown): readonly StorageViolation[] {
  if (!isRecord(value)) return [{ path: 'session', message: 'must be an object' }];
  const violations: StorageViolation[] = [];
  violations.push(...checkMethods(value.kv, 'session.kv', KV_METHODS));
  violations.push(...checkMethods(value.log, 'session.log', LOG_METHODS));
  if (value.tx !== undefined && typeof value.tx !== 'function') {
    violations.push({ path: 'session.tx', message: 'must be a function when present' });
  }
  if (typeof value.close !== 'function') {
    violations.push({ path: 'session.close', message: 'must be a function' });
  }
  return violations;
}

/**
 * The serialisable descriptor of an adapter.
 *
 * Optional capabilities are copied only when the adapter declares them, so the result is exactly the
 * shape `STORAGE_CONTRACT_SCHEMA` accepts with `additionalProperties: false`, whatever extra fields
 * the adapter object happens to carry.
 */
export function describeStorage(adapter: StorageAdapter): StorageDescriptor {
  const { capabilities } = adapter;
  const described: StorageCapabilities = {
    transactions: capabilities.transactions,
    rangeScan: capabilities.rangeScan,
    ...(capabilities.timeBuckets === undefined ? {} : { timeBuckets: capabilities.timeBuckets }),
    ...(capabilities.textSearch === undefined ? {} : { textSearch: capabilities.textSearch }),
  };
  return { name: adapter.name, capabilities: described };
}

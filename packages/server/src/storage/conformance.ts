/**
 * The storage conformance suite: one list of checks every adapter must pass.
 *
 * A shared suite is what makes "interchangeable" a measurement rather than a claim. An adapter that
 * passes its own tests proves it does what its author meant; an adapter that passes this suite proves
 * it does the same thing as every other adapter the repository ships, which is the property the
 * domain stores rely on when a host picks the backend.
 *
 * ## Why a report rather than a vitest file
 *
 * The suite is a plain async function returning a report, not a `describe` block. Two reasons:
 *
 * 1. **The suite must be able to fail on purpose.** A conformance suite that has never failed is
 *    indistinguishable from one that checks nothing, so the tests wrap a deliberately broken adapter
 *    — a session without a log, a log with out-of-order sequences, a `put` that ignores `ifVersion` —
 *    and require the suite to name the failing check and the path. That is only possible when the
 *    result is data.
 * 2. **A host can run it.** A host implementing an adapter can call `checkStorageContract(adapter)`
 *    from a script or a CI job without pulling in a test runner.
 *
 * Every failure carries a path (`kv.put.ifVersion`, `log.append.seq`, `session.log`) so the message
 * names the contract clause that broke, not just the line that noticed.
 */
import {
  StorageConflict,
  type LogEntry,
  type StorageAdapter,
  type StorageRow,
  type StorageScope,
  type StorageSession,
} from './contract.js';
import {
  checkStorageAdapter,
  checkStorageDescriptor,
  checkStorageSession,
  describeStorage,
  type StorageViolation,
} from './guard.js';

/** One check's outcome. `path` is the contract clause that failed, or `null` when the check threw. */
export type StorageCheckResult = {
  readonly name: string;
  readonly ok: boolean;
  readonly path: string | null;
  readonly detail: string;
};

/** What `checkStorageContract` reports for one adapter. */
export type StorageConformanceReport = {
  readonly adapter: string;
  readonly ok: boolean;
  readonly results: readonly StorageCheckResult[];
  /** Checks the adapter's advertised capabilities made inapplicable. */
  readonly skipped: readonly string[];
};

type StorageCheckContext = {
  readonly adapter: StorageAdapter;
  /** Open a session on a scope unique to the calling check, so checks cannot see each other. */
  open(id: string): Promise<StorageSession>;
};

type StorageCheck = {
  readonly name: string;
  readonly requires?: 'transactions';
  run(context: StorageCheckContext): Promise<void>;
};

/** The failure a check raises. Carries the path so the report can name the clause rather than a line. */
class StorageContractFailure extends Error {
  readonly path: string;

  constructor(path: string, detail: string) {
    super(`${path}: ${detail}`);
    this.name = 'StorageContractFailure';
    this.path = path;
  }
}

function probe(condition: boolean, path: string, detail: string): void {
  if (!condition) throw new StorageContractFailure(path, detail);
}

function summarise(violations: readonly StorageViolation[]): string {
  return violations.map((violation) => `${violation.path} ${violation.message}`).join('; ');
}

async function capture<T>(
  fn: () => Promise<T>,
): Promise<{ readonly ok: boolean; readonly value: T | undefined; readonly error: unknown }> {
  try {
    return { ok: true, value: await fn(), error: undefined };
  } catch (error) {
    return { ok: false, value: undefined, error };
  }
}

function requireRow(row: StorageRow | undefined, path: string, detail: string): StorageRow {
  probe(row !== undefined, path, detail);
  return row as StorageRow;
}

function requireFirst<T>(items: readonly T[], path: string, detail: string): T {
  probe(items.length > 0, path, detail);
  return items[0] as T;
}

function cursorOf(value: string | undefined, path: string, detail: string): string {
  probe(value !== undefined, path, detail);
  return value as string;
}

function transactionOf(session: StorageSession): NonNullable<StorageSession['tx']> {
  probe(session.tx !== undefined, 'session.tx', 'an adapter advertising transactions must provide tx');
  return session.tx as NonNullable<StorageSession['tx']>;
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function textOf(value: Uint8Array): string {
  return new TextDecoder().decode(value);
}

function entry(key: string, at: number): LogEntry {
  return { key, at, payload: { key } };
}

const CHECKS: readonly StorageCheck[] = [
  {
    name: 'descriptor',
    async run({ adapter }) {
      const violations = checkStorageAdapter(adapter);
      probe(violations.length === 0, violations[0]?.path ?? 'adapter', `adapter violates the contract: ${summarise(violations)}`);
      const descriptor = describeStorage(adapter);
      const descriptorViolations = checkStorageDescriptor(descriptor);
      probe(
        descriptorViolations.length === 0,
        descriptorViolations[0]?.path ?? 'descriptor',
        `descriptor violates the schema: ${summarise(descriptorViolations)}`,
      );
    },
  },
  {
    name: 'session shape',
    async run({ open }) {
      const session = await open('session-shape');
      const violations = checkStorageSession(session);
      probe(violations.length === 0, violations[0]?.path ?? 'session', `session violates the contract: ${summarise(violations)}`);
      probe(session.scope !== undefined, 'session.scope', 'a session must carry its scope');
      await session.close();
    },
  },
  {
    name: 'scope isolation',
    async run({ open }) {
      const first = await open('isolation-a');
      const second = await open('isolation-b');
      await first.kv.put('shared', bytes('a'));
      await second.kv.put('shared', bytes('b'));
      const fromFirst = requireRow(await first.kv.get('shared'), 'kv.scope', 'the first scope must see what it wrote');
      const fromSecond = requireRow(await second.kv.get('shared'), 'kv.scope', 'the second scope must see what it wrote');
      probe(textOf(fromFirst.value) === 'a', 'kv.scope', 'values must not leak between scopes');
      probe(textOf(fromSecond.value) === 'b', 'kv.scope', 'values must not leak between scopes');
      await first.log.append('stream', [entry('one', 1)], { idempotencyKey: 'k' });
      const otherLog = await second.log.read('stream');
      probe(otherLog.length === 0, 'log.scope', 'streams must be isolated per scope');
      await first.close();
      await second.close();
    },
  },
  {
    name: 'kv round trip',
    async run({ open }) {
      const session = await open('kv-round-trip');
      const input = bytes('hello / world');
      const stored = await session.kv.put('row', input);
      probe(typeof stored.version === 'string', 'kv.put.version', 'put must return a string version');
      probe(stored.version.length > 0, 'kv.put.version', 'put must return a non-empty version');
      input[0] = 0;
      const read = requireRow(await session.kv.get('row'), 'kv.get', 'a written row must be readable');
      probe(read.key === 'row', 'kv.get.key', 'get must return the key it was asked for');
      probe(textOf(read.value) === 'hello / world', 'kv.put.copy', 'put must store a copy of the caller buffer');
      probe(read.version === stored.version, 'kv.get.version', 'get must return the version put returned');
      read.value[0] = 65;
      const again = requireRow(await session.kv.get('row'), 'kv.get', 'the row must still be readable');
      probe(textOf(again.value) === 'hello / world', 'kv.get.copy', 'get must return a fresh copy of the stored bytes');
      const missing = await session.kv.get('absent');
      probe(missing === undefined, 'kv.get', 'an absent key must read as undefined');
      await session.close();
    },
  },
  {
    name: 'kv overwrite',
    async run({ open }) {
      const session = await open('kv-overwrite');
      const first = await session.kv.put('row', bytes('one'));
      const second = await session.kv.put('row', bytes('two'));
      probe(first.version !== second.version, 'kv.put.version', 'an overwrite must mint a new version');
      const read = requireRow(await session.kv.get('row'), 'kv.get', 'the overwritten row must be readable');
      probe(textOf(read.value) === 'two', 'kv.put', 'an unconditional put must replace the value');
      await session.close();
    },
  },
  {
    name: 'kv conditional writes',
    async run({ open }) {
      const session = await open('kv-conditional');
      const created = await session.kv.put('row', bytes('one'), { ifVersion: '' });
      probe(created.version.length > 0, 'kv.put.version', 'a create-only put must return a version');
      const recreate = await capture(() => session.kv.put('row', bytes('two'), { ifVersion: '' }));
      probe(recreate.ok === false, 'kv.put.ifVersion', 'a create-only put over an existing key must throw');
      probe(recreate.error instanceof StorageConflict, 'kv.put.ifVersion', 'a create-only conflict must be a StorageConflict');
      const afterCreate = requireRow(await session.kv.get('row'), 'kv.get', 'the row must remain readable');
      probe(textOf(afterCreate.value) === 'one', 'kv.put.ifVersion', 'a refused create-only put must not change the value');

      const cas = await capture(() => session.kv.put('row', bytes('two'), { ifVersion: created.version }));
      probe(cas.ok === true, 'kv.put.ifVersion', 'a compare-and-set against the current version must succeed');
      const casVersion = requireRow(await session.kv.get('row'), 'kv.get', 'the row must remain readable').version;
      probe(casVersion !== created.version, 'kv.put.version', 'a compare-and-set must mint a new version');

      const stale = await capture(() => session.kv.put('row', bytes('three'), { ifVersion: created.version }));
      probe(stale.ok === false, 'kv.put.ifVersion', 'a compare-and-set against a stale version must throw');
      probe(stale.error instanceof StorageConflict, 'kv.put.ifVersion', 'a stale compare-and-set must be a StorageConflict');

      const absent = await capture(() => session.kv.put('missing', bytes('x'), { ifVersion: created.version }));
      probe(absent.ok === false, 'kv.put.ifVersion', 'a compare-and-set on an absent key must throw');

      const final = requireRow(await session.kv.get('row'), 'kv.get', 'the row must remain readable');
      probe(textOf(final.value) === 'two', 'kv.put.ifVersion', 'refused writes must leave the value alone');
      await session.close();
    },
  },
  {
    name: 'kv delete',
    async run({ open }) {
      const session = await open('kv-delete');
      const first = await session.kv.put('row', bytes('one'));
      const wrong = await capture(() => session.kv.del('row', { ifVersion: 'not-a-version' }));
      probe(wrong.ok === false, 'kv.del.ifVersion', 'a delete with the wrong version must throw');
      const still = requireRow(await session.kv.get('row'), 'kv.get', 'a refused delete must leave the row');
      probe(still.version === first.version, 'kv.del.ifVersion', 'a refused delete must leave the version alone');
      await session.kv.del('row', { ifVersion: first.version });
      probe((await session.kv.get('row')) === undefined, 'kv.del', 'a delete with the current version must remove the row');
      await session.kv.del('row');
      probe((await session.kv.get('row')) === undefined, 'kv.del', 'deleting an absent key must be a no-op');
      const missingConditional = await capture(() => session.kv.del('row', { ifVersion: first.version }));
      probe(missingConditional.ok === false, 'kv.del.ifVersion', 'a conditional delete of an absent key must throw');
      await session.close();
    },
  },
  {
    name: 'kv scan',
    async run({ open }) {
      const session = await open('kv-scan');
      for (const key of ['list/b', 'list/a', 'other/x', 'list/c']) {
        await session.kv.put(key, bytes(key));
      }
      const all = await session.kv.scan('list/');
      probe(
        all.rows.map((row) => row.key).join(',') === 'list/a,list/b,list/c',
        'kv.scan.order',
        'scan must return prefixed keys in ascending byte order',
      );
      probe(all.next === undefined, 'kv.scan.next', 'a complete page must not carry a cursor');
      const page = await session.kv.scan('list/', { limit: 2 });
      probe(
        page.rows.map((row) => row.key).join(',') === 'list/a,list/b',
        'kv.scan.limit',
        'a limited scan must return at most `limit` rows',
      );
      probe(page.next === 'list/b', 'kv.scan.next', 'a truncated page must name its last key as the cursor');
      const rest = await session.kv.scan('list/', { after: 'list/b', limit: 2 });
      probe(
        rest.rows.map((row) => row.key).join(',') === 'list/c',
        'kv.scan.after',
        'scan must resume strictly after the cursor',
      );
      probe(rest.next === undefined, 'kv.scan.next', 'the final page must not carry a cursor');
      const none = await session.kv.scan('absent/');
      probe(none.rows.length === 0, 'kv.scan', 'a prefix nobody wrote must scan empty');
      probe(none.next === undefined, 'kv.scan.next', 'an empty scan must not carry a cursor');
      await session.close();
    },
  },
  {
    name: 'kv scan cursor stability',
    async run({ open }) {
      const session = await open('kv-scan-writes');
      await session.kv.put('k1', bytes('1'));
      await session.kv.put('k2', bytes('2'));
      const first = await session.kv.scan('k', { limit: 1 });
      probe(first.rows.map((row) => row.key).join(',') === 'k1', 'kv.scan.limit', 'the first page must hold the lowest key');
      await session.kv.put('k0', bytes('0'));
      await session.kv.put('k3', bytes('3'));
      const cursor = cursorOf(first.next, 'kv.scan.next', 'a truncated page must name its cursor');
      const second = await session.kv.scan('k', { after: cursor, limit: 5 });
      probe(
        second.rows.map((row) => row.key).join(',') === 'k2,k3',
        'kv.scan.cursor',
        'a resumed scan must skip nothing already seen and must not return keys behind the cursor',
      );
      await session.close();
    },
  },
  {
    name: 'log append and read',
    async run({ open }) {
      const session = await open('log-append-read');
      const empty = await session.log.read('events');
      probe(empty.length === 0, 'log.read', 'an empty stream must read as an empty list');
      const appended = await session.log.append('events', [entry('a', 1), entry('b', 2)], { idempotencyKey: 'first' });
      probe(appended.deduped === false, 'log.append.deduped', 'a fresh append must not be deduped');
      probe(appended.seq.length === 2, 'log.append.seq', 'append must return one seq per record');
      probe(appended.seq.join(',') === '1,2', 'log.append.seq', 'a fresh stream must number records from 1 by one');
      const records = await session.log.read('events');
      probe(records.length === 2, 'log.read', 'read must return every appended record');
      probe(records.map((record) => record.key).join(',') === 'a,b', 'log.read.order', 'read must return records in append order');
      const firstRecord = requireFirst(records, 'log.read', 'read must return the appended records');
      probe(firstRecord.seq === 1, 'log.read.seq', 'read must carry the assigned seq');
      probe(firstRecord.at === 1, 'log.read.at', 'read must carry the caller timestamp');
      probe(firstRecord.payload !== null && typeof firstRecord.payload === 'object', 'log.read.payload', 'read must carry the JSON payload');
      const tail = await session.log.read('events', { seq: 2 });
      probe(tail.length === 1, 'log.read.seq', 'a seq lower bound must exclude earlier records');
      probe(requireFirst(tail, 'log.read.seq', 'the filtered stream must not be empty').key === 'b', 'log.read.seq', 'a seq lower bound must keep the later record');
      const one = await session.log.read('events', undefined, 1);
      probe(one.length === 1, 'log.read.limit', 'limit must cap the records read');
      const afterKey = await session.log.read('events', { afterKey: 'a' });
      probe(afterKey.length === 1, 'log.read.afterKey', 'afterKey must resume after the named record');
      probe(requireFirst(afterKey, 'log.read.afterKey', 'the resumed stream must not be empty').key === 'b', 'log.read.afterKey', 'afterKey must resume strictly after its record');
      const unknownKey = await session.log.read('events', { afterKey: 'nobody' });
      probe(unknownKey.length === 2, 'log.read.afterKey', 'an unknown afterKey must skip nothing');
      await session.close();
    },
  },
  {
    name: 'log idempotency',
    async run({ open }) {
      const session = await open('log-idempotency');
      const batch: readonly LogEntry[] = [entry('a', 1), entry('b', 2)];
      const first = await session.log.append('events', batch, { idempotencyKey: 'k1' });
      const replay = await session.log.append('events', batch, { idempotencyKey: 'k1' });
      probe(replay.deduped === true, 'log.append.deduped', 'a replayed key must be reported as deduped');
      probe(replay.seq.join(',') === first.seq.join(','), 'log.append.idempotency', 'a replay must return the original seqs');
      const records = await session.log.read('events');
      probe(records.length === 2, 'log.append.idempotency', 'a replay must not append a second copy');
      const different = await capture(() => session.log.append('events', [entry('c', 3)], { idempotencyKey: 'k1' }));
      probe(different.ok === false, 'log.append.idempotency', 'the same key with different content must throw');
      const fresh = await session.log.append('events', batch, { idempotencyKey: 'k2' });
      probe(fresh.deduped === false, 'log.append.deduped', 'a new key must append even with identical content');
      probe(fresh.seq.join(',') === '3,4', 'log.append.seq', 'seq must continue from the stream tail');
      await session.close();
    },
  },
  {
    name: 'transaction',
    requires: 'transactions',
    async run({ open }) {
      const session = await open('transaction');
      await session.kv.put('seed', bytes('seed'));
      await session.log.append('seed-stream', [entry('seed', 0)], { idempotencyKey: 'seed' });
      const tx = transactionOf(session);
      await tx(async (inner) => {
        await inner.kv.put('committed', bytes('yes'));
        await inner.log.append('stream', [entry('inside', 1)], { idempotencyKey: 'tx-1' });
      });
      probe((await session.kv.get('committed')) !== undefined, 'tx.commit', 'a committed transaction must publish its kv writes');
      probe((await session.log.read('stream')).length === 1, 'tx.commit', 'a committed transaction must publish its log writes');
      const rolledBack = await capture(() =>
        tx(async (inner) => {
          await inner.kv.put('rolled', bytes('no'));
          await inner.log.append('stream', [entry('outside', 2)], { idempotencyKey: 'tx-2' });
          throw new Error('abort');
        }),
      );
      probe(rolledBack.ok === false, 'tx.rollback', 'a throwing transaction must reject');
      probe((await session.kv.get('rolled')) === undefined, 'tx.rollback', 'a rolled-back transaction must discard kv writes');
      probe((await session.log.read('stream')).length === 1, 'tx.rollback', 'a rolled-back transaction must discard log writes');
      await tx(async (outer) => {
        await outer.kv.put('nested-a', bytes('1'));
        await transactionOf(outer)(async (inner) => {
          await inner.kv.put('nested-b', bytes('2'));
        });
      });
      probe((await session.kv.get('nested-a')) !== undefined, 'tx.nested', 'a committed outer transaction must publish its writes');
      probe((await session.kv.get('nested-b')) !== undefined, 'tx.nested', 'a committed inner transaction must publish its writes');
      const nestedRollback = await capture(() =>
        tx(async (outer) => {
          await outer.kv.put('outer-rollback', bytes('1'));
          await transactionOf(outer)(async (inner) => {
            await inner.kv.put('inner-kept', bytes('2'));
          });
          throw new Error('abort outer');
        }),
      );
      probe(nestedRollback.ok === false, 'tx.rollback', 'a throwing outer transaction must reject');
      probe((await session.kv.get('inner-kept')) === undefined, 'tx.rollback', 'an outer rollback must discard a committed inner transaction');
      await session.close();
    },
  },
  {
    name: 'close',
    async run({ adapter, open }) {
      const first = await open('close');
      await first.kv.put('row', bytes('value'));
      await first.close();
      await first.close();
      const refused = await capture(() => first.kv.get('row'));
      probe(refused.ok === false, 'session.close', 'using a closed session must throw');
      const second = await adapter.open({ tenant: 'conformance', app: 'conformance', namespace: 'close' });
      const row = requireRow(await second.kv.get('row'), 'session.close', 'closing one session must not drop what it wrote');
      probe(textOf(row.value) === 'value', 'session.close', 'a second session must read what the first wrote');
      await second.close();
    },
  },
];

function failureOf(error: unknown): { readonly path: string | null; readonly detail: string } {
  if (error instanceof StorageContractFailure) return { path: error.path, detail: error.message };
  if (error instanceof Error) return { path: null, detail: error.message };
  return { path: null, detail: String(error) };
}

/**
 * Run every conformance check against one adapter.
 *
 * Checks that depend on a capability the adapter does not advertise are reported under `skipped`
 * rather than silently passing: an adapter that says `transactions: false` is telling the truth about
 * itself, and a report that counted the transaction check as passed would overstate what was verified.
 */
export async function checkStorageContract(adapter: StorageAdapter): Promise<StorageConformanceReport> {
  const results: StorageCheckResult[] = [];
  const skipped: string[] = [];
  const context: StorageCheckContext = {
    adapter,
    open: (id: string) =>
      adapter.open({ tenant: 'conformance', app: 'conformance', namespace: id } satisfies StorageScope),
  };
  for (const check of CHECKS) {
    if (check.requires !== undefined && !adapter.capabilities[check.requires]) {
      skipped.push(check.name);
      continue;
    }
    try {
      await check.run(context);
      results.push({ name: check.name, ok: true, path: null, detail: 'ok' });
    } catch (error) {
      const failure = failureOf(error);
      results.push({ name: check.name, ok: false, path: failure.path, detail: failure.detail });
    }
  }
  return {
    adapter: adapter.name,
    ok: results.every((result) => result.ok),
    results,
    skipped,
  };
}

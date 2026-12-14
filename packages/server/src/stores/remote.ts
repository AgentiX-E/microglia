/**
 * A store on the other side of a socket.
 *
 * ## What a network changes about the port, and what it does not
 *
 * The port has eight methods. Seven of them are one request each: a `get` is a read, a `put` is a
 * write, and both are already asynchronous, so the wire adds latency and nothing else. The eighth is
 * `transaction(fn)`, and a callback cannot be sent to another process.
 *
 * Sending it as a *script* is the only honest answer, and it is what this adapter does: the callback
 * runs here against a buffer, records the writes it made, and the buffer is sent as one request that
 * the peer applies inside one transaction. The observable contract is preserved — a throw before the
 * end sends nothing, and the peer either applies every write or none — because the atomicity moved to
 * the only place that can supply it.
 *
 * Two consequences are written down rather than hidden:
 *
 *  - **A read inside the callback sees its own writes and the peer's, and cannot see another writer's
 *    uncommitted work.** This is weaker than a local transaction, which sees the same snapshot
 *    throughout. `tx.get` here consults the buffer first, so the caller's own sequence is coherent.
 *  - **The callback is not replayed.** A retry re-sends a buffer the peer may already have applied, so
 *    the peer's transaction must be idempotent per `put` (`insert ... on conflict` is) and the event
 *    append already treats an identical duplicate as a retry. That is why the log's rules are stated
 *    in the port rather than in an adapter.
 *
 * ## The protocol
 *
 * One POST, one JSON object in, one JSON object out. `handleStoreRpc` is the server half and is
 * deliberately framework-free: a host mounts it on whatever it already runs, and the repository's tests
 * mount it on a real `node:http` server so the client is exercised over a socket rather than over a
 * stub.
 *
 *   POST /   { "op": "get", "table": "run", "key": "r_1" }
 *   200      { "ok": true, "value": { "arm": "baseline" } }
 *   409      { "ok": false, "error": { "code": "MG_E_STORE_CORRUPT", "message": "…" } }
 */
import { MicrogliaError, isMicrogliaError } from '@agentix-e/microglia';
import type { Json, MicrogliaErrorCode } from '@agentix-e/microglia';
import type {
  ControlPlaneStore,
  EventFilter,
  PutOptions,
  StoreEvent,
  StorePredicate,
  StoreRow,
  StoreTransaction,
} from '@agentix-e/microglia/store';

/** A write the peer is asked to apply inside one transaction. Reads are not here: they cannot be batched. */
export type RemoteWrite =
  | {
      readonly op: 'put';
      readonly table: string;
      readonly key: string;
      readonly value: unknown;
      readonly tags?: readonly string[];
    }
  | { readonly op: 'del'; readonly table: string; readonly key: string }
  | { readonly op: 'appendEvent'; readonly event: StoreEvent };

export type RemoteRequest =
  | RemoteWrite
  | { readonly op: 'get'; readonly table: string; readonly key: string }
  | { readonly op: 'query'; readonly table: string; readonly predicate?: StorePredicate }
  | { readonly op: 'listEvents'; readonly filter?: EventFilter }
  | { readonly op: 'tx'; readonly ops: readonly RemoteWrite[] };

export type RpcReply = {
  readonly status: 200 | 400 | 409 | 500;
  readonly body: Json;
};

const OPS = new Set(['get', 'put', 'del', 'query', 'appendEvent', 'listEvents', 'tx']);

/** The status a failure earns. A corruption is a conflict; a refusal is the caller's mistake. */
function statusForCode(code: MicrogliaErrorCode): 400 | 409 | 500 {
  if (code === 'MG_E_STORE_CORRUPT' || code === 'MG_E_RUN_COMMITTED') return 409;
  if (code === 'MG_E_CONFIG' || code === 'MG_E_SCHEMA_INVALID') return 400;
  return 500;
}

function errorBody(error: unknown): Json {
  if (isMicrogliaError(error)) {
    return { ok: false, error: { code: error.code, message: error.message } };
  }
  return { ok: false, error: { code: 'MG_E_STORE_IO', message: String(error) } };
}

function refuse(message: string): RpcReply {
  return { status: 400, body: { ok: false, error: { code: 'MG_E_CONFIG', message } } };
}

/**
 * The server half: apply one JSON request to a store.
 *
 * Validation is explicit and by name, because this function is the trust boundary. A body that is not
 * a request is refused with 400 and a reason, and an operation the peer does not know is refused
 * rather than ignored: a silently dropped `del` is a deletion the caller believes happened.
 */
export async function handleStoreRpc(store: ControlPlaneStore, body: unknown): Promise<RpcReply> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return refuse('body must be an object');
  }
  const request = body as Record<string, unknown>;
  const op = request['op'];
  if (typeof op !== 'string' || !OPS.has(op)) {
    return refuse(`unknown op: ${String(op)}`);
  }
  try {
    switch (op) {
      case 'get': {
        const value = await store.get(request['table'] as string, request['key'] as string);
        return { status: 200, body: { ok: true, value: (value ?? null) as Json } };
      }
      case 'put': {
        await store.put(
          request['table'] as string,
          request['key'] as string,
          request['value'],
          tagsOf(request['tags']),
        );
        return { status: 200, body: { ok: true, value: null } };
      }
      case 'del': {
        await store.del(request['table'] as string, request['key'] as string);
        return { status: 200, body: { ok: true, value: null } };
      }
      case 'query': {
        const rows = await store.query(
          request['table'] as string,
          request['predicate'] as StorePredicate | undefined,
        );
        return { status: 200, body: { ok: true, value: rows as unknown as Json } };
      }
      case 'appendEvent': {
        await store.appendEvent(request['event'] as StoreEvent);
        return { status: 200, body: { ok: true, value: null } };
      }
      case 'listEvents': {
        const events = await store.listEvents(request['filter'] as EventFilter | undefined);
        return { status: 200, body: { ok: true, value: events as unknown as Json } };
      }
      default: {
        const ops = request['ops'];
        if (!Array.isArray(ops) || ops.length === 0) return refuse('a transaction needs at least one write');
        for (const write of ops) {
          const kind = (write as Record<string, unknown>)['op'];
          if (kind !== 'put' && kind !== 'del' && kind !== 'appendEvent') {
            // A read inside a batched transaction would answer from the peer's committed state and
            // miss the writes earlier in the same batch, which is a lie the caller cannot detect.
            return refuse(`a transaction may carry put, del or appendEvent, not ${String(kind)}`);
          }
        }
        await store.transaction(async (tx) => {
          for (const write of ops as readonly RemoteWrite[]) await applyWrite(tx, write);
        });
        return { status: 200, body: { ok: true, value: ops.length } };
      }
    }
  } catch (error) {
    const status = isMicrogliaError(error) ? statusForCode(error.code) : 500;
    return { status, body: errorBody(error) };
  }
}

async function applyWrite(tx: StoreTransaction, write: RemoteWrite): Promise<void> {
  if (write.op === 'put') {
    await tx.put(write.table, write.key, write.value, tagsOf(write.tags));
  } else if (write.op === 'del') {
    await tx.del(write.table, write.key);
  } else {
    await tx.appendEvent(write.event);
  }
}

function tagsOf(raw: unknown): PutOptions | undefined {
  return Array.isArray(raw) ? { tags: raw.map(String) } : undefined;
}

export type RemoteStoreOptions = {
  /** The store's endpoint. One POST per unit of work; no paths, no verbs beyond POST. */
  readonly url: string;
  /** Sent as `authorization: Bearer <token>` when present. */
  readonly token?: string;
  /** Injected so a test on a `node:http` server and a browser `fetch` are the same argument. */
  readonly fetch?: typeof globalThis.fetch;
};

/**
 * A store whose rows live behind `url`.
 *
 * The adapter keeps no cache. A cache would make two clients disagree about a row that only one of
 * them wrote, and the port's whole purpose is that every reader of a control plane sees one state.
 */
export function remoteStore(options: RemoteStoreOptions): ControlPlaneStore {
  const doFetch = options.fetch ?? globalThis.fetch;
  let closed = false;

  const ensureOpen = (operation: string): void => {
    if (closed) throw new MicrogliaError('MG_E_STORE_IO', `store is closed: ${operation}`);
  };

  const call = async <T>(request: RemoteRequest): Promise<T> => {
    ensureOpen(request.op);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (options.token !== undefined) headers['authorization'] = `Bearer ${options.token}`;
    const response = await doFetch(options.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
    });
    const text = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      throw new MicrogliaError('MG_E_STORE_IO', `${request.op}: the peer answered ${String(response.status)} with non-JSON`);
    }
    const envelope = payload as { ok?: unknown; value?: unknown; error?: { code?: string; message?: string } };
    if (envelope.ok !== true) {
      const code = (envelope.error?.code ?? 'MG_E_STORE_IO') as MicrogliaErrorCode;
      throw new MicrogliaError(code, envelope.error?.message ?? `${request.op} was refused`);
    }
    return envelope.value as T;
  };

  return {
    get: <T>(table: string, key: string): Promise<T | undefined> =>
      call<T | null>({ op: 'get', table, key }).then((value) => (value === null ? undefined : value)),
    put: (table: string, key: string, value: unknown, putOptions?: PutOptions): Promise<void> =>
      call<null>({
        op: 'put',
        table,
        key,
        value,
        ...(putOptions?.tags === undefined ? {} : { tags: putOptions.tags }),
      }).then(() => undefined),
    del: (table: string, key: string): Promise<void> =>
      call<null>({ op: 'del', table, key }).then(() => undefined),
    query: <T>(table: string, predicate?: StorePredicate): Promise<readonly StoreRow<T>[]> =>
      call<readonly StoreRow<T>[]>({ op: 'query', table, ...(predicate === undefined ? {} : { predicate }) }),
    appendEvent: (event: StoreEvent): Promise<void> =>
      call<null>({ op: 'appendEvent', event }).then(() => undefined),
    listEvents: (filter?: EventFilter): Promise<readonly StoreEvent[]> =>
      call<readonly StoreEvent[]>({ op: 'listEvents', ...(filter === undefined ? {} : { filter }) }),
    transaction: async <T>(fn: (tx: StoreTransaction) => Promise<T>): Promise<T> => {
      ensureOpen('transaction');
      const pending = new PendingWrites(
        (table, key) => call<unknown>({ op: 'get', table, key }),
      );
      const result = await fn(pending);
      if (pending.writes.length > 0) await call<number>({ op: 'tx', ops: pending.writes });
      return result;
    },
    close: async (): Promise<void> => {
      closed = true;
    },
  };
}

/**
 * The transaction handle a remote callback sees: writes accumulate, reads consult the accumulation
 * first. A `get` that returned the peer's committed value after a `put` in the same callback would be
 * a transaction whose own writes are invisible to itself.
 */
class PendingWrites implements StoreTransaction {
  public readonly writes: RemoteWrite[] = [];
  private readonly overlay = new Map<string, { readonly value: unknown } | null>();

  public constructor(private readonly read: (table: string, key: string) => Promise<unknown>) {}

  public async put(
    table: string,
    key: string,
    value: unknown,
    options?: PutOptions,
  ): Promise<void> {
    this.writes.push({
      op: 'put',
      table,
      key,
      value,
      ...(options?.tags === undefined ? {} : { tags: options.tags }),
    });
    this.overlay.set(`${table}\u0000${key}`, { value });
  }

  public async del(table: string, key: string): Promise<void> {
    this.writes.push({ op: 'del', table, key });
    this.overlay.set(`${table}\u0000${key}`, null);
  }

  public async get<T>(table: string, key: string): Promise<T | undefined> {
    const at = `${table}\u0000${key}`;
    if (this.overlay.has(at)) {
      const seen = this.overlay.get(at);
      return seen === null || seen === undefined ? undefined : (seen.value as T);
    }
    return (await this.read(table, key)) as T | undefined;
  }

  public async appendEvent(event: StoreEvent): Promise<void> {
    this.writes.push({ op: 'appendEvent', event });
  }
}

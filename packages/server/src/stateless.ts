/**
 * The stateless app: one Hono handler, one injected storage adapter, nothing else.
 *
 * ## What "stateless" means here, and how it is checked
 *
 * `createMicrogliaApp` holds no module-level mutable state and no facade between requests. Every
 * request opens a storage session on the configured scope, reads the journal from that session,
 * builds a facade over it, serves the request, and closes both. Two apps in one process share
 * nothing; two replicas over one shared adapter see the same state as soon as a write commits; a
 * restart is invisible because there is nothing in memory to lose. The cost is a per-request read of
 * the scope, which is the honest price of the guarantee and is measured in the repository's
 * throughput notes rather than hidden behind a cache that would have to be invalidated.
 *
 * ## What a host injects
 *
 * - `storage` — the `StorageAdapter` contract from `@agentix-e/microglia-server/storage`. The app
 *   opens a session per request and never closes the adapter; the host owns it.
 * - `scope` — the `{tenant, app, namespace}` partition. Its `app` and `namespace` also name the
 *   facade, so one scope is one application's memory, not a pool shared by callers who forgot to
 *   tell them apart.
 * - `clock` — time for records the facade mints. Pinned in tests; `systemClock` by default.
 * - `ids` — randomness for generated ids. Pinned in tests to replay a sequence; `Math.random` by
 *   default.
 * - `llm` — a model provider for distillation. Absent means the rule interpreter, which never calls
 *   a model; the default deployment makes no model call unless the host installs one.
 *
 * ## Embedding
 *
 * The result carries the Hono app and a plain Fetch handler. A host can `serve({ fetch })` it,
 * forward from an existing Node `http` server, mount it as a Next route handler, or call
 * `app.request` in a test. All four forms run the same routes and return the same bytes; that is
 * asserted in `stateless.test.ts`, not assumed.
 */
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import {
  combineInterpreters,
  createLlmInterpreter,
  ruleInterpreter,
} from '@agentix-e/microglia/distill';
import { openMicroglia, serveOptions, systemClock } from '@agentix-e/microglia';
import type { Clock, Microglia, RandomSource } from '@agentix-e/microglia';
import type { LlmProvider } from '@agentix-e/microglia/transport';
import {
  createLeasedApp,
  type FacadeLease,
  type FeedbackReceipt,
  type IdempotencyStore,
  type MicrogliaHono,
} from './app.js';
import {
  StorageConflict,
  type StorageAdapter,
  type StorageRow,
  type StorageScope,
  type StorageSession,
} from './storage/index.js';
import { storageJournal } from './storage/journal.js';

/** The randomness port. Pin it to replay a sequence of generated ids. */
export type IdSource = {
  readonly random: RandomSource;
};

/** The scope a stateless app uses when the host does not say. */
export const DEFAULT_APP_SCOPE = {
  tenant: 'default',
  app: 'microglia',
  namespace: 'default',
} as const;

export type MicrogliaAppOptions = {
  /** The storage adapter the app reads and writes. The host owns its lifetime. */
  readonly storage: StorageAdapter;
  /** The `{tenant, app, namespace}` partition; `app` and `namespace` also name the facade. */
  readonly scope?: Partial<StorageScope>;
  /** Clock for minted records. Defaults to the system clock. */
  readonly clock?: Clock;
  /** Randomness for generated ids. Defaults to `Math.random`. */
  readonly ids?: IdSource;
  /** Provider for distillation. Absent means the rule interpreter makes no model call. */
  readonly llm?: LlmProvider;
  /** When set, every request must carry `Authorization: Bearer <token>`. */
  readonly token?: string;
  /** Largest accepted body, in bytes. Defaults to 256 KiB. */
  readonly maxBodyBytes?: number;
};

export type MicrogliaApp = {
  /** The Hono app: `app.request`, `app.fetch`, or mount it behind any Fetch router. */
  readonly app: MicrogliaHono;
  /** The Fetch handler alone, so a Node `http` server or a route file needs no Hono import. */
  readonly fetch: (request: Request) => Promise<Response>;
  /**
   * Run `fn` against a facade opened on the same storage the HTTP routes use.
   *
   * This is how a host that embeds the app also calls the library directly (distil on a timer, seed
   * knowledge, read statistics) without keeping a second, possibly stale, facade of its own.
   */
  readonly withMicroglia: <T>(fn: (microglia: Microglia) => Promise<T>) => Promise<T>;
};

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

/** Keys the idempotency receipts live under, beside the journal but not inside it. */
const IDEMPOTENCY_PREFIX = 'idempotency/feedback/';

function scopeOf(partial: Partial<StorageScope> | undefined): StorageScope {
  return { ...DEFAULT_APP_SCOPE, ...partial };
}

function interpreterFor(llm: LlmProvider | undefined): ReturnType<typeof combineInterpreters> | undefined {
  if (llm === undefined) return undefined;
  return combineInterpreters(
    createLlmInterpreter({
      llm: {
        complete: (prompt: string) =>
          llm.complete({ prompt, maxTokens: 2000 }).then((response) => response.text),
      },
    }),
    ruleInterpreter,
  );
}

/**
 * Idempotency kept in storage, so a retry that lands on another replica still finds the receipt.
 *
 * The create-only put is the race: one writer wins, the others read its receipt and answer with it.
 */
function storageIdempotency(session: StorageSession): IdempotencyStore {
  const receiptOf = (row: StorageRow): FeedbackReceipt =>
    JSON.parse(DECODER.decode(row.value)) as FeedbackReceipt;
  return {
    async get(key: string): Promise<FeedbackReceipt | undefined> {
      const row = await session.kv.get(`${IDEMPOTENCY_PREFIX}${key}`);
      return row === undefined ? undefined : receiptOf(row);
    },
    async remember(
      key: string,
      value: FeedbackReceipt,
    ): Promise<{ value: FeedbackReceipt; created: boolean }> {
      try {
        await session.kv.put(`${IDEMPOTENCY_PREFIX}${key}`, ENCODER.encode(JSON.stringify(value)), {
          ifVersion: '',
        });
        return { value, created: true };
      } catch (error) {
        if (!(error instanceof StorageConflict)) throw error;
        // The conflict promises the winning receipt exists; reading it is how this caller learns
        // which run the first request created.
        const row = (await session.kv.get(`${IDEMPOTENCY_PREFIX}${key}`)) as StorageRow;
        return { value: receiptOf(row), created: false };
      }
    },
  };
}

/** Open one lease: a session, a journal over it, and a facade over that. */
async function openLease(scope: StorageScope, options: MicrogliaAppOptions): Promise<FacadeLease> {
  const session = await options.storage.open(scope);
  try {
    const store = await EmbeddedMemory.open(storageJournal(session));
    const interpreter = interpreterFor(options.llm);
    const microglia = await openMicroglia({
      app: scope.app,
      namespace: scope.namespace,
      store,
      clock: options.clock ?? systemClock,
      random: options.ids?.random ?? Math.random,
      ...serveOptions(),
      ...(interpreter === undefined ? {} : { interpreter }),
    });
    return {
      microglia,
      idempotency: storageIdempotency(session),
      release: async (): Promise<void> => {
        await microglia.close();
        await session.close();
      },
    };
  } catch (error) {
    // A facade that never opened still holds the session; close it before the failure travels.
    await session.close();
    throw error;
  }
}

/**
 * Build a stateless app over an injected storage adapter.
 *
 * ```ts
 * const storage = await sqliteStorage({ file: './microglia.sqlite' });
 * const app = createMicrogliaApp({ storage, scope: { app: 'charts', namespace: 'acme' } });
 * export const GET = app.fetch;
 * ```
 */
export function createMicrogliaApp(options: MicrogliaAppOptions): MicrogliaApp {
  const scope = scopeOf(options.scope);
  const app = createLeasedApp({
    lease: () => openLease(scope, options),
    ...(options.token === undefined ? {} : { token: options.token }),
    ...(options.maxBodyBytes === undefined ? {} : { maxBodyBytes: options.maxBodyBytes }),
  });
  return {
    app,
    fetch: (request: Request) => Promise.resolve(app.fetch(request)),
    withMicroglia: async <T>(fn: (microglia: Microglia) => Promise<T>): Promise<T> => {
      const lease = await openLease(scope, options);
      try {
        return await fn(lease.microglia);
      } finally {
        await lease.release();
      }
    },
  };
}

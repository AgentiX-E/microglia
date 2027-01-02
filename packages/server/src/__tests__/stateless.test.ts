/**
 * The stateless app: one storage adapter in, the same routes out.
 *
 * What these tests hold to account: the seven legacy routes answer byte for byte what the facade app
 * answers on the same scripted sequence; two apps in one process share nothing; two apps over one
 * storage behave as two replicas (state and idempotency receipts included); every request releases the
 * session it opened, even when the facade cannot be built or the handler throws; erasure is real on
 * the stored rows; and the four embedding forms — direct handler, standalone listener, Node `http`,
 * and a runtime route handler — return the same bytes.
 */
import { createServer as createNodeServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { describe, expect, it } from 'vitest';
import {
  createKnowledgeItem,
  defaultPolicy,
  mulberry32,
  openMicroglia,
  serveOptions,
} from '@agentix-e/microglia';
import { EmbeddedMemory, MemoryJournal } from '@agentix-e/microglia/memory';
import { createApp, memoryIdempotency } from '../app.js';
import { toNodeHandler } from '../node-adapter.js';
import {
  DEFAULT_APP_SCOPE,
  createMicrogliaApp,
  type MicrogliaApp,
} from '../stateless.js';
import {
  StorageError,
  memoryStorage,
  type StorageAdapter,
  type StorageScope,
  type StorageSession,
} from '../storage/index.js';

const NOW = 1_700_000_000_000;
const SCOPE: Partial<StorageScope> = { app: 'charts', namespace: 'acme' };
const RESOLVED_SCOPE: StorageScope = { tenant: 'default', app: 'charts', namespace: 'acme' };

const edit = {
  run: { task: 'chart.recommend', input: { q: 'sales by month' }, output: { mark: 'line' } },
  feedback: { type: 'edit', after: { mark: 'bar' } },
};

/** An adapter that counts the sessions it opened and closed, and forwards everything else. */
function tracked(base: StorageAdapter): StorageAdapter & { readonly stats: { opened: number; closed: number; adapterClosed: number } } {
  const stats = { opened: 0, closed: 0, adapterClosed: 0 };
  return {
    name: base.name,
    capabilities: base.capabilities,
    async open(scope: StorageScope): Promise<StorageSession> {
      const session = await base.open(scope);
      stats.opened += 1;
      return {
        ...session,
        close: async (): Promise<void> => {
          stats.closed += 1;
          await session.close();
        },
      };
    },
    async close(): Promise<void> {
      stats.adapterClosed += 1;
      await base.close?.();
    },
    stats,
  };
}

async function legacy(): Promise<ReturnType<typeof createApp>> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  const microglia = await openMicroglia({
    app: 'charts',
    namespace: 'acme',
    store,
    clock: { now: () => NOW },
    random: mulberry32(7),
    ...serveOptions(),
  });
  return createApp({ microglia });
}

function stateless(storage: StorageAdapter = memoryStorage()): MicrogliaApp {
  return createMicrogliaApp({
    storage,
    scope: SCOPE,
    clock: { now: () => NOW },
    ids: { random: mulberry32(7) },
  });
}

async function call(
  app: { request(path: string, init?: RequestInit): Response | Promise<Response> },
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: string }> {
  const response = await app.request(path, init);
  return { status: response.status, body: await response.text() };
}

describe('createMicrogliaApp: the legacy routes, byte for byte', () => {
  it('answers the same status and bytes as the facade app on one scripted sequence', async () => {
    const first = await legacy();
    const second = stateless();
    const sequence: { path: string; init?: RequestInit }[] = [
      { path: '/v1/health' },
      {
        path: '/v1/feedback',
        init: {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': 'k1' },
          body: JSON.stringify(edit),
        },
      },
      {
        path: '/v1/feedback',
        init: {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': 'k1' },
          body: JSON.stringify(edit),
        },
      },
      { path: '/v1/recall?task=chart.recommend&text=sales%20by%20month' },
      { path: '/v1/distill', init: { method: 'POST', body: '{}' } },
      { path: '/v1/knowledge?status=all' },
      {
        path: '/v1/forget',
        init: { method: 'POST', body: JSON.stringify({ actorHash: 'nobody' }) },
      },
      {
        path: '/v1/mcp',
        init: { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) },
      },
      { path: '/v1/does-not-exist' },
    ];
    for (const step of sequence) {
      expect(await call(second.app, step.path, step.init)).toEqual(
        await call(first, step.path, step.init),
      );
    }
  });

  it('keeps two apps in one process independent, even with the same scope', async () => {
    const a = stateless();
    const b = stateless();
    await a.app.request('/v1/feedback', { method: 'POST', body: JSON.stringify(edit) });
    const statsA = await a.withMicroglia((microglia) => microglia.stats());
    const statsB = await b.withMicroglia((microglia) => microglia.stats());
    expect(statsA.events).toBe(1);
    expect(statsB.events).toBe(0);
  });
});

describe('createMicrogliaApp: one storage, two replicas', () => {
  it('sees the other replica\'s writes and answers a retry with the receipt the first one created', async () => {
    const storage = memoryStorage();
    const one = stateless(storage);
    const two = stateless(storage);
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'shared' },
      body: JSON.stringify(edit),
    };
    const created = await call(one.app, '/v1/feedback', init);
    expect(created.status).toBe(201);
    const replay = await call(two.app, '/v1/feedback', init);
    expect(replay.status).toBe(200);
    expect(replay.body).toBe(created.body);
    // The distillation the second replica runs sees the event the first one wrote.
    const report = await two.withMicroglia((microglia) => microglia.distill());
    expect(report.events).toBe(1);
  });

  it('answers two concurrent retries with one receipt and one creation', async () => {
    const storage = memoryStorage();
    const one = stateless(storage);
    const two = stateless(storage);
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'race' },
      body: JSON.stringify(edit),
    };
    const [left, right] = await Promise.all([call(one.app, '/v1/feedback', init), call(two.app, '/v1/feedback', init)]);
    expect([left.status, right.status].sort()).toEqual([200, 201]);
    expect(left.body).toBe(right.body);
  });

  it('opens and closes exactly one session per request, including a request that throws', async () => {
    const storage = tracked(memoryStorage());
    const app = stateless(storage);
    await call(app.app, '/v1/health');
    expect(storage.stats.opened).toBe(1);
    expect(storage.stats.closed).toBe(1);
    await call(app.app, '/v1/does-not-exist');
    expect(storage.stats.opened).toBe(2);
    expect(storage.stats.closed).toBe(2);
    await expect(
      app.withMicroglia(() => Promise.reject(new Error('host bug'))),
    ).rejects.toThrow('host bug');
    expect(storage.stats.opened).toBe(3);
    expect(storage.stats.closed).toBe(3);
  });

  it('erases the stored rows and leaves a tombstone when forget runs through the storage journal', async () => {
    const storage = memoryStorage();
    const app = stateless(storage);
    const posted = await call(app.app, '/v1/feedback', {
      method: 'POST',
      body: JSON.stringify({ ...edit, run: { ...edit.run, actorIdHash: 'alice' } }),
    });
    expect(posted.status).toBe(201);
    await app.withMicroglia((microglia) => microglia.distill());
    const before = await storage.open(RESOLVED_SCOPE);
    expect((await before.kv.scan('journal/events/')).rows).toHaveLength(1);
    await before.close();

    const forgotten = await call(app.app, '/v1/forget', {
      method: 'POST',
      body: JSON.stringify({ actorHash: 'alice' }),
    });
    expect(forgotten.status).toBe(200);
    const after = await storage.open(RESOLVED_SCOPE);
    expect((await after.kv.scan('journal/events/')).rows).toEqual([]);
    // The run record is not what the selector names — an actor erasure removes the actor's events and
    // the claims that cited them, and the run history stays, which is the library's erasure semantics.
    expect((await after.kv.scan('journal/runs/')).rows).toHaveLength(1);
    expect((await after.kv.scan('journal/erasures/')).rows).toHaveLength(1);
    await after.close();
  });

  it('answers 500 with the storage code when forget needs a transaction the adapter lacks', async () => {
    const app = stateless(memoryStorage({ transactions: false }));
    await call(app.app, '/v1/feedback', { method: 'POST', body: JSON.stringify(edit) });
    const refused = await call(app.app, '/v1/forget', {
      method: 'POST',
      body: JSON.stringify({ actorHash: 'nobody' }),
    });
    expect(refused.status).toBe(500);
    expect(JSON.parse(refused.body)).toMatchObject({ error: 'MG_STORAGE_INVALID' });
  });

  it('answers 500 with the storage code when the adapter cannot open, or a row cannot be read', async () => {
    const broken: StorageAdapter = {
      name: 'broken',
      capabilities: { transactions: true, rangeScan: true },
      open: () => Promise.reject(new StorageError('MG_STORAGE_UNAVAILABLE', 'no engine installed')),
    };
    const refused = await call(stateless(broken).app, '/v1/health');
    expect(refused.status).toBe(500);
    expect(JSON.parse(refused.body)).toEqual({
      error: 'MG_STORAGE_UNAVAILABLE',
      message: 'no engine installed',
    });

    const storage = tracked(memoryStorage());
    const setup = await storage.open(RESOLVED_SCOPE);
    await setup.kv.put('journal/events/corrupt', new TextEncoder().encode('{broken'));
    await setup.close();
    const corrupt = await call(stateless(storage).app, '/v1/health');
    expect(corrupt.status).toBe(500);
    expect(JSON.parse(corrupt.body)).toMatchObject({ error: 'MG_STORAGE_INVALID' });
    // The session opened for the failed request was released rather than leaked.
    expect(storage.stats.opened).toBe(storage.stats.closed);
  });
});

describe('createMicrogliaApp: scope, clock and ids', () => {
  it('uses the documented default scope when none is given', async () => {
    const storage = memoryStorage();
    const app = createMicrogliaApp({ storage });
    await app.app.request('/v1/feedback', { method: 'POST', body: JSON.stringify(edit) });
    const session = await storage.open(DEFAULT_APP_SCOPE);
    const rows = await session.kv.scan('journal/events/');
    expect(rows.rows).toHaveLength(1);
    await session.close();
  });

  it('takes time and randomness from the injected ports, so a rerun mints the same ids', async () => {
    const first = await call(stateless().app, '/v1/feedback', {
      method: 'POST',
      body: JSON.stringify(edit),
    });
    const second = await call(stateless().app, '/v1/feedback', {
      method: 'POST',
      body: JSON.stringify(edit),
    });
    expect(first).toEqual(second);
    const { runId } = JSON.parse(first.body) as { runId: string };
    expect(runId).toBeTruthy();
  });

  it('wires a model provider into distillation when one is supplied', async () => {
    const llm = {
      id: 'stub',
      complete: () =>
        Promise.resolve({
          text: JSON.stringify({
            candidates: [
              {
                kind: 'constraint',
                statement: 'This workspace reports monthly revenue in thousands',
                scope: { task: 'chart.recommend', domain: 'sales' },
              },
            ],
          }),
          model: 'stub',
        }),
    };
    const app = createMicrogliaApp({ storage: memoryStorage(), scope: SCOPE, llm });
    await call(app.app, '/v1/feedback', { method: 'POST', body: JSON.stringify(edit) });
    const distilled = await call(app.app, '/v1/distill', { method: 'POST', body: '{}' });
    expect(distilled.status).toBe(200);
    expect(JSON.parse(distilled.body)).toMatchObject({ candidates: 1, events: 1 });
  });
});

describe('createMicrogliaApp: options, headers and idempotency edge cases', () => {
  it('keeps a duplicate receipt in the in-process store for the legacy app', async () => {
    const store = memoryIdempotency();
    const first = await store.remember('k', { runId: 'run_1', eventId: 'fb_1' });
    expect(first).toEqual({ value: { runId: 'run_1', eventId: 'fb_1' }, created: true });
    const second = await store.remember('k', { runId: 'run_2', eventId: 'fb_2' });
    expect(second).toEqual({ value: { runId: 'run_1', eventId: 'fb_1' }, created: false });
    expect(await store.get('k')).toEqual({ runId: 'run_1', eventId: 'fb_1' });
    expect(await store.get('missing')).toBeUndefined();
  });

  it('carries every MCP header through and accepts a request that names none', async () => {
    const app = stateless();
    const bare = await app.app.request('/v1/mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(bare.status).toBe(200);
    const named = await app.app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'mcp-protocol-version': '2025-06-18',
        'mcp-method': 'tools/list',
        'mcp-name': 'microglia',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(named.status).toBe(200);
    expect(await named.json()).toMatchObject({ result: { tools: expect.any(Array) } });
  });

  it('rethrows a storage failure from the idempotency claim instead of reading a missing row', async () => {
    const storage: StorageAdapter = {
      name: 'failing-claim',
      capabilities: { transactions: true, rangeScan: true },
      async open(scope) {
        const session = await memoryStorage().open(scope);
        return {
          ...session,
          kv: {
            ...session.kv,
            put: (key, value, opts) =>
              key.startsWith('idempotency/')
                ? Promise.reject(new StorageError('MG_STORAGE_CLOSED', 'claim refused'))
                : session.kv.put(key, value, opts),
          },
        };
      },
    };
    const app = stateless(storage);
    const refused = await call(app.app, '/v1/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'boom' },
      body: JSON.stringify(edit),
    });
    expect(refused.status).toBe(500);
    expect(JSON.parse(refused.body)).toMatchObject({ error: 'MG_STORAGE_CLOSED' });
  });

  it('honours token and maxBodyBytes options on the stateless app', async () => {
    const app = createMicrogliaApp({
      storage: memoryStorage(),
      scope: SCOPE,
      token: 'secret',
      maxBodyBytes: 16,
    });
    const refused = await call(app.app, '/v1/health');
    expect(refused.status).toBe(401);
    const tooLarge = await app.app.request('/v1/feedback', {
      method: 'POST',
      headers: { authorization: 'Bearer secret' },
      body: JSON.stringify(edit),
    });
    expect(tooLarge.status).toBe(413);
    const healed = await app.app.request('/v1/health', { headers: { authorization: 'Bearer secret' } });
    expect(healed.status).toBe(200);
  });

  it('reports the recall decision on the wire when the facade was configured to make one', async () => {
    const store = await EmbeddedMemory.open(new MemoryJournal());
    const microglia = await openMicroglia({
      app: 'charts',
      namespace: 'acme',
      store,
      clock: { now: () => NOW },
      ...serveOptions(),
      speakMargin: 0.1,
    });
    const app = createApp({ microglia });
    const response = await app.request('/v1/recall?task=chart.recommend&text=anything');
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('decision');
  });
});

describe('createMicrogliaApp: the four embedding forms', () => {
  it('answers the same bytes to the direct handler, a standalone listener, raw http and a route handler', async () => {
    const storage = memoryStorage();
    const app = createMicrogliaApp({ storage, scope: SCOPE, clock: { now: () => NOW } });
    await app.withMicroglia(async (microglia) => {
      await microglia.store.putKnowledge(
        createKnowledgeItem(
          {
            namespace: 'acme',
            kind: 'constraint',
            scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
            statement: 'For a trend question over revenue, use a line chart rather than a bar chart.',
            payload: { when: { intent: 'trend' }, then: { mark: 'line' } },
            evidence: { feedbackId: 'fb_1', runId: 'run_0', at: NOW, weight: 0.9 },
            trust: 0.9,
            dedupeKey: 'embedding',
          },
          defaultPolicy,
          NOW,
          'k_embedding',
        ),
      );
    });
    const path = '/v1/knowledge?status=all';
    const expected = await call(app.app, path);
    expect(JSON.parse(expected.body)).toMatchObject({ count: 1 });

    // One: the Fetch handler directly.
    const direct = await app.fetch(new Request(`http://microglia.test${path}`));
    expect({ status: direct.status, body: await direct.text() }).toEqual(expected);

    // Two: a standalone listener through the Node adapter for Hono.
    const standalone = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
    await new Promise<void>((resolve) => standalone.once('listening', () => resolve()));
    try {
      const port = (standalone.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      expect({ status: response.status, body: await response.text() }).toEqual(expected);
    } finally {
      await new Promise<void>((resolve) => standalone.close(() => resolve()));
    }

    // Three: raw node:http through the Node bridge.
    const listener = createNodeServer(toNodeHandler(app));
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', () => resolve()));
    try {
      const port = (listener.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      expect({ status: response.status, body: await response.text() }).toEqual(expected);
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }

    // Four: a runtime route handler — a plain (Request) => Promise<Response>.
    const routeHandler = (request: Request): Promise<Response> => app.fetch(request);
    const handled = await routeHandler(new Request(`http://microglia.test${path}`));
    expect({ status: handled.status, body: await handled.text() }).toEqual(expected);
  });
});

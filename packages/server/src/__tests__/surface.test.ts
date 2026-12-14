/**
 * The control plane over HTTP: the description, the routes, and the failures.
 *
 * The parity of *bytes* is measured in `parity.test.ts`; this file measures the surface — that the
 * description is generated from the library rather than typed into a document, that every route it
 * advertises is one Hono actually holds, and that every adapter it names is exported under the name it
 * claims.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '@agentix-e/microglia';
import { createControlPlane, type CommandInput } from '@agentix-e/microglia/control-plane';
import { MemoryStore } from '@agentix-e/microglia/store';
import * as sdkStore from '@agentix-e/microglia/store';
import * as sdkControl from '@agentix-e/microglia/control-plane';
import * as serverStores from '../stores/index.js';
import {
  SURFACE_ADAPTERS,
  SURFACE_ROUTES,
  createControlRouter,
  describeSurface,
  forward,
} from '../surface.js';

const CLOCK = 1_760_000_000_000;

function router(options: { token?: string; maxBodyBytes?: number } = {}) {
  const plane = createControlPlane({ store: new MemoryStore(), clock: () => CLOCK });
  return { plane, app: createControlRouter({ plane, ...options }) };
}

const post = (app: ReturnType<typeof createControlRouter>, path: string, body: unknown, token?: string) =>
  app.fetch(
    new Request(`http://control.test${path}`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    }),
  );

describe('the description', () => {
  it('is the library’s own inventory, not a second list', () => {
    const surface = describeSurface();
    expect(surface.commands).toEqual(sdkControl.COMMAND_KINDS);
    expect(surface.effects).toEqual(sdkControl.EFFECT_KINDS);
    expect(surface.tables).toEqual(Object.values(sdkControl.TABLES));
    expect(surface.commands).toHaveLength(13);
    expect(surface.effects).toHaveLength(4);
  });

  it('advertises exactly the routes the router holds', () => {
    const { app } = router();
    const held = app.routes
      .filter((route) => route.path !== '/*')
      .map((route) => `${route.method} ${route.path}`)
      .sort();
    const advertised = SURFACE_ROUTES.map((route) => `${route.method} ${route.path}`).sort();
    // A route added to the router and not to `SURFACE_ROUTES` would be a capability nobody can discover;
    // the reverse would be a promise the router does not keep. Both are one comparison.
    expect(held).toEqual(advertised);
  });

  it('names an adapter that is exported under the name it claims', () => {
    const barrels: Readonly<Record<string, Record<string, unknown>>> = {
      '@agentix-e/microglia/store': sdkStore as unknown as Record<string, unknown>,
      '@agentix-e/microglia-server/stores': serverStores as unknown as Record<string, unknown>,
    };
    expect(SURFACE_ADAPTERS.map((adapter) => adapter.name)).toEqual([
      'memory',
      'jsonl',
      'sqlite',
      'postgres',
      'remote',
      'cortex',
    ]);
    for (const adapter of SURFACE_ADAPTERS) {
      const barrel = barrels[adapter.from];
      expect(barrel, adapter.from).toBeDefined();
      expect(typeof barrel?.[adapter.factory], `${adapter.from}#${adapter.factory}`).toBe('function');
    }
  });

  it('carries the surface over the wire in the same shape', async () => {
    const { app } = router();
    const response = await app.fetch(new Request('http://control.test/surface'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify(describeSurface())));
  });
});

describe('the routes', () => {
  it('forwards one command and answers its receipt as JSON text', async () => {
    // A second plane, because the same command applied twice to one plane produces a different state
    // hash the second time — which is the whole reason the receipt carries one.
    const direct = createControlPlane({ store: new MemoryStore(), clock: () => CLOCK });
    const { app } = router();
    const command: CommandInput = {
      kind: 'dataset.create',
      datasetId: 'ds_1',
      name: 'refunds',
      revision: 'd1',
      caseCount: 10,
    };
    const response = await post(app, '/commands', command);
    expect(response.status).toBe(200);
    const text = await response.text();
    // Byte for byte against the handle's own receipt: not "the same fields", the same string. A
    // serialiser that dropped `undefined` or reordered keys is exactly the drift a field comparison
    // would miss, and it is the only thing that can differ between the two paths.
    expect(text).toBe(JSON.stringify(await forward(direct, command)));
  });

  it('answers the state, and rehydrates it from the log', async () => {
    const { app } = router();
    await post(app, '/commands', {
      kind: 'dataset.create',
      datasetId: 'ds_1',
      name: 'refunds',
      revision: 'd1',
      caseCount: 10,
    });
    const state = await app.fetch(new Request('http://control.test/state'));
    expect(((await state.json()) as { datasets: Record<string, unknown> }).datasets['ds_1']).toBeDefined();

    const replay = await post(app, '/rehydrate', {});
    const body = (await replay.json()) as { events: number; state: { datasets: Record<string, unknown> } };
    expect(body.events).toBe(1);
    expect(body.state.datasets['ds_1']).toBeDefined();
  });

  it('answers a log it cannot read as a corruption, not as an empty state', async () => {
    // A store whose log cannot be read is the failure replay exists to catch; the route must say so
    // rather than serve the empty state a silent `[]` would produce.
    class UnreadableLog extends MemoryStore {
      public override listEvents(): Promise<never> {
        return Promise.reject(new MicrogliaError('MG_E_STORE_CORRUPT', 'the log is unreadable'));
      }
    }
    const plane = createControlPlane({ store: new UnreadableLog(), clock: () => CLOCK });
    const app = createControlRouter({ plane });
    const response = await post(app, '/rehydrate', {});
    expect(response.status).toBe(500);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('MG_E_STORE_CORRUPT');
  });

  it('answers an unnamed failure as a server error with its text', async () => {
    // A driver that fails is not a refusal the caller can act on, so it is a 500 with the message
    // rather than a 200 with an empty result — the failure mode a route that swallowed its throw would
    // produce, and the one nobody notices until the numbers are wrong.
    class Unwritable extends MemoryStore {
      public override put(): Promise<never> {
        return Promise.reject(new Error('the disk is full'));
      }
    }
    const plane = createControlPlane({ store: new Unwritable(), clock: () => CLOCK });
    const app = createControlRouter({ plane });
    const response = await post(app, '/commands', {
      kind: 'dataset.create',
      datasetId: 'ds_1',
      name: 'refunds',
      revision: 'd1',
      caseCount: 10,
    });
    expect(response.status).toBe(500);
    expect(((await response.json()) as { error: string }).error).toBe('the disk is full');

    // And the same for a store that throws something that is not an `Error` at all, which host drivers
    // do: a route that assumed `Error` would answer `undefined` as its message.
    class ThrowsAString extends MemoryStore {
      public override put(): Promise<never> {
        return Promise.reject('a driver threw a string');
      }
    }
    const second = createControlRouter({
      plane: createControlPlane({ store: new ThrowsAString(), clock: () => CLOCK }),
    });
    const stringError = await post(second, '/commands', {
      kind: 'dataset.create',
      datasetId: 'ds_1',
      name: 'refunds',
      revision: 'd1',
      caseCount: 10,
    });
    expect(((await stringError.json()) as { error: string }).error).toBe('a driver threw a string');
  });

  it('asks for a token when one is configured, on every route', async () => {
    const { app } = router({ token: 'shared-secret' });
    for (const [path, method] of [
      ['/surface', 'GET'],
      ['/state', 'GET'],
      ['/rehydrate', 'POST'],
      ['/commands', 'POST'],
    ] as const) {
      const request = new Request(`http://control.test${path}`, { method });
      expect((await app.fetch(request)).status, path).toBe(401);
    }
    const allowed = await app.fetch(
      new Request('http://control.test/surface', { headers: { authorization: 'Bearer shared-secret' } }),
    );
    expect(allowed.status).toBe(200);
  });

  it('refuses a body over the ceiling and a body that is not JSON', async () => {
    const { app } = router({ maxBodyBytes: 32 });
    expect((await post(app, '/commands', { kind: 'dataset.create', padding: 'x'.repeat(64) })).status).toBe(413);
    const notJson = await post(app, '/commands', 'not json at all');
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({ error: 'body must be JSON' });
    const notAnObject = await post(app, '/commands', '[1,2,3]');
    expect(notAnObject.status).toBe(400);
    expect(await notAnObject.json()).toEqual({ error: 'body must be a command object' });
  });

  it('maps a refused command to a status and keeps the code', async () => {
    const { app } = router();
    // `dataset.create` with zero cases is refused by the transition, not by the router; the route's job
    // is to hand back the code, because a caller cannot branch on a message.
    const response = await post(app, '/commands', {
      kind: 'dataset.create',
      datasetId: 'ds_0',
      name: 'empty',
      revision: 'd1',
      caseCount: 0,
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string; error: string };
    expect(body.code).toBe('MG_E_CONFIG');
    expect(body.error).toMatch(/caseCount/);
  });

  it('answers an unknown command kind by name', async () => {
    const { app } = router();
    const response = await post(app, '/commands', { kind: 'dataset.annihilate' });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(/dataset\.annihilate/);
  });
});

describe('the presentation face', () => {
  /** A plane that has assessed one cycle, so the route has something to stream. */
  async function assessed() {
    const made = router();
    const outcomes = (passed: number) =>
      Array.from({ length: 4 }, (_, index) => ({ caseId: `c${String(index)}`, passed: index < passed }));
    await made.plane.apply({
      kind: 'dataset.create',
      datasetId: 'ds_1',
      name: 'authored',
      revision: 'd1',
      caseCount: 4,
    });
    await made.plane.apply({
      kind: 'experiment.record',
      runId: 'run_base',
      datasetRevision: 'd1',
      harnessHash: 'h1',
      arm: 'baseline',
      outcomes: outcomes(2),
      costUsd: 0.01,
    });
    await made.plane.apply({
      kind: 'experiment.record',
      runId: 'run_cand',
      datasetRevision: 'd1',
      harnessHash: 'h1',
      arm: 'candidate',
      outcomes: outcomes(4),
      costUsd: 0.02,
    });
    await made.plane.apply({
      kind: 'cycle.assess',
      cycleId: 'cyc_1',
      suiteRevision: 's1',
      baselineRunId: 'run_base',
      candidateRunId: 'run_cand',
      contaminationRate: 0,
    });
    return made;
  }

  it('streams one cycle as server-sent events', async () => {
    const { app } = await assessed();
    const response = await app.fetch(new Request('http://control.test/cycles/cyc_1/agui'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const text = await response.text();
    expect(text.split('\n\n').filter((frame) => frame !== '')).toHaveLength(13);
    expect(text).toContain('event: RUN_STARTED');
    expect(text).toContain('"threadId":"cycle:cyc_1"');
  });

  it('names the cycle it does not have, rather than streaming an empty report', async () => {
    const { app } = await assessed();
    const response = await app.fetch(new Request('http://control.test/cycles/cyc_9/agui'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'no cycle cyc_9' });
  });

  it('is behind the same token as every other route', async () => {
    const made = router({ token: 'secret' });
    const refused = await made.app.fetch(new Request('http://control.test/cycles/cyc_1/agui'));
    expect(refused.status).toBe(401);
  });
});

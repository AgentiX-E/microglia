/**
 * The control plane over HTTP: one description, one forwarder, five routes.
 *
 * ## Why the description is generated rather than written
 *
 * A surface documented in a README is a surface that drifts on the first commit that adds a command. So
 * `describeSurface()` reads the thirteen command names, the four effect kinds and the eight store
 * methods from the SDK's own constants, and lists the routes from the same array the router registers.
 * A test asserts that the routes Hono actually holds are the routes the description advertises, and
 * that every adapter named in the description is exported with the name claimed.
 *
 * ## Why `forward` exists as a function rather than only as a route
 *
 * A host embedding this router and a host calling the SDK directly must get the same answer. The
 * function is the shared path; the route is `forward` plus JSON, and the only thing that can diverge is
 * the JSON. That is what `eval:parity` measures — response *bytes* against the direct receipt's bytes,
 * not two objects compared field by field, because a serialiser that drops `undefined` or reorders keys
 * is exactly the drift an object comparison would miss.
 */
import { Hono } from 'hono';
import { isMicrogliaError } from '@agentix-e/microglia';
import { COMMAND_KINDS, EFFECT_KINDS, TABLES } from '@agentix-e/microglia/control-plane';
import { statusFor } from './app.js';
import { encodeAgUiSse, toAgUiStream } from './agui.js';
import type { Context } from 'hono';
import type {
  CommandInput,
  CommandKind,
  ControlPlane,
  ControlPlaneReceipt,
  EffectKind,
} from '@agentix-e/microglia/control-plane';

/** One route, as data. The router registers exactly these and the description serves exactly these. */
export const SURFACE_ROUTES = [
  { method: 'GET', path: '/surface' },
  { method: 'POST', path: '/commands' },
  { method: 'GET', path: '/state' },
  { method: 'POST', path: '/rehydrate' },
  // The presentation face. It is part of the surface rather than a router of its own because a client that
  // reads `/surface` to discover what this process offers should learn that a cycle can be watched, rather
  // than discover it from a changelog.
  { method: 'GET', path: '/cycles/:cycleId/agui' },
] as const;

export type SurfaceRoute = (typeof SURFACE_ROUTES)[number];

/** An adapter this package ships, named so a host can find the factory it claims exists. */
export type SurfaceAdapter = {
  readonly name: string;
  readonly from: string;
  readonly factory: string;
};

export const SURFACE_ADAPTERS: readonly SurfaceAdapter[] = [
  { name: 'memory', from: '@agentix-e/microglia/store', factory: 'MemoryStore' },
  { name: 'jsonl', from: '@agentix-e/microglia/store', factory: 'JsonlStore' },
  { name: 'sqlite', from: '@agentix-e/microglia-server/stores', factory: 'sqliteStore' },
  { name: 'postgres', from: '@agentix-e/microglia-server/stores', factory: 'pgStore' },
  { name: 'remote', from: '@agentix-e/microglia-server/stores', factory: 'remoteStore' },
  { name: 'cortex', from: '@agentix-e/microglia-server/stores', factory: 'cortexStore' },
];

export type SurfaceDescription = {
  readonly name: 'microglia-control-plane';
  readonly commands: readonly CommandKind[];
  readonly effects: readonly EffectKind[];
  readonly tables: readonly string[];
  readonly routes: readonly SurfaceRoute[];
  readonly adapters: readonly SurfaceAdapter[];
};

/** What this process serves, read from the library rather than restated. */
export function describeSurface(): SurfaceDescription {
  return {
    name: 'microglia-control-plane',
    commands: COMMAND_KINDS,
    effects: EFFECT_KINDS,
    tables: Object.values(TABLES),
    routes: SURFACE_ROUTES,
    adapters: SURFACE_ADAPTERS,
  };
}

export type ControlRouterOptions = {
  /** The plane this process serves. Its store and its clock belong to the caller. */
  readonly plane: ControlPlane;
  /** When set, every request must carry `Authorization: Bearer <token>`. */
  readonly token?: string;
  /** Largest accepted body, in bytes. Defaults to 256 KiB, the same ceiling the ingestion app uses. */
  readonly maxBodyBytes?: number;
};

const DEFAULT_MAX_BODY = 256 * 1024;

/**
 * The forwarding handle: the same call the route makes, without the wire.
 *
 * A host that mounts its own transport (gRPC, a queue, an in-process call) uses this, and the route
 * below uses it too, so there is one implementation of "ask the plane" rather than two that agree today.
 */
export function forward(plane: ControlPlane, command: CommandInput): Promise<ControlPlaneReceipt> {
  return plane.apply(command);
}

export function createControlRouter(options: ControlRouterOptions): Hono {
  const app = new Hono();
  const plane = options.plane;
  const limit = options.maxBodyBytes ?? DEFAULT_MAX_BODY;

  app.use('*', async (c, next) => {
    if (options.token !== undefined) {
      if (c.req.header('authorization') !== `Bearer ${options.token}`) {
        return c.json({ error: 'unauthorized' }, 401);
      }
    }
    await next();
  });

  app.get('/surface', (c) => c.body(JSON.stringify(describeSurface()), 200, JSON_HEADERS));

  app.get('/state', (c) => c.body(JSON.stringify(plane.state()), 200, JSON_HEADERS));

  /**
   * One cycle as a stream the browser can consume.
   *
   * Server-sent events rather than a JSON body: the stream has a shape — run, snapshot, delta, text,
   * interrupt — so a client can draw the frame before the readings arrive. A JSON body would have to be
   * assembled first, and would lose the one property the format exists for.
   */
  app.get('/cycles/:cycleId/agui', (c) => {
    const report = plane.state().cycles[c.req.param('cycleId')];
    if (report === undefined) {
      return c.json({ error: `no cycle ${c.req.param('cycleId')}` }, 404);
    }
    return c.body(encodeAgUiSse(toAgUiStream(report)), 200, {
      ...JSON_HEADERS,
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
    });
  });

  app.post('/rehydrate', async (c) => {
    try {
      const replay = await plane.rehydrate();
      return c.body(
        JSON.stringify({ events: replay.events.length, state: replay.state }),
        200,
        JSON_HEADERS,
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  /**
   * One command in, one receipt out.
   *
   * The body is written with `JSON.stringify` and returned as text rather than through `c.json`, and
   * the difference matters: `c.json` is `JSON.stringify` plus a content type, so the bytes would be the
   * same — but writing it here makes the byte-level claim something a reader can see rather than
   * something they have to know about the framework.
   */
  app.post('/commands', async (c) => {
    const raw = await c.req.text();
    if (raw.length > limit) return c.json({ error: 'body too large', limit }, 413);
    let body: unknown;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      return c.json({ error: 'body must be JSON' }, 400);
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'body must be a command object' }, 400);
    }
    try {
      const receipt = await forward(plane, body as CommandInput);
      return c.body(JSON.stringify(receipt), 200, JSON_HEADERS);
    } catch (error) {
      return failure(c, error);
    }
  });

  return app;
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=UTF-8' };

/**
 * A named failure as a status and a code.
 *
 * The code travels because a caller cannot branch on a message, and the message travels because a
 * human reads the log. An unknown throw is a 500 with its text, never a 200 with an empty result.
 */
function failure(c: Context, error: unknown): Response {
  if (isMicrogliaError(error)) {
    return c.json({ error: error.message, code: error.code }, statusFor(error.code));
  }
  return c.json({ error: error instanceof Error ? error.message : String(error) }, 500);
}

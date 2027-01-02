/**
 * The standalone process: a stateless app over the default single-node storage.
 *
 * `createServer` is a thin wrapper now. It resolves the storage (the host's adapter, or a SQLite file
 * inside `dir`), builds the stateless app over it, and hands back the app plus the control-plane
 * surface when one is supplied. It no longer wires a facade, a journal or a store of its own:
 * everything a request needs is opened from storage for that request and released after it, which
 * is what makes two instances, a restart and a second replica the same thing to this file.
 *
 * The server owns only what it opened. A SQLite file it created is closed by `close()`; a storage
 * adapter the host passed in is not.
 */
import { serve } from '@hono/node-server';
import { join } from 'node:path';
import type { Microglia } from '@agentix-e/microglia';
import type { ControlPlane } from '@agentix-e/microglia/control-plane';
import type { LlmProvider } from '@agentix-e/microglia/transport';
import { sqliteStorage, type StorageAdapter } from './storage/index.js';
import { createMicrogliaApp, type MicrogliaApp } from './stateless.js';
import {
  createControlRouter,
  describeSurface,
  forward,
  type SurfaceDescription,
} from './surface.js';

export type ServerOptions = {
  /** Directory holding the SQLite file the server opens when no `storage` is given. */
  readonly dir?: string;
  /**
   * A storage adapter to serve instead of opening a file. The host keeps ownership: `close()` on the
   * server does not close an adapter it did not open.
   */
  readonly storage?: StorageAdapter;
  /** Tenant coordinate of the storage scope. Defaults to `default`. */
  readonly tenant?: string;
  /** Application coordinate of the scope and name of the facade. Defaults to `microglia`. */
  readonly app?: string;
  /** Namespace coordinate of the scope. Required: retrieval never crosses it. */
  readonly namespace: string;
  readonly token?: string;
  /** When supplied, distillation can turn free-text feedback into typed lessons. */
  readonly llm?: LlmProvider;
  /**
   * The control plane this process also serves.
   *
   * Optional because the two halves answer different questions — "what may be injected" and "what has
   * this flywheel decided" — and a host may run only the first. When supplied, the plane is mounted at
   * `/control` and the process advertises its surface there.
   */
  readonly plane?: ControlPlane;
  /** When set, the control routes require the same bearer token as the ingestion routes. */
  readonly controlToken?: string;
};

/**
 * What a host gets back: the app as a handle, and no socket.
 *
 * Nothing here listens. `listen()` is a separate call because "serve this" and "bind a port" are
 * different decisions — a test mounts `app.fetch`, a supervisor calls `listen`, and a host behind an
 * existing Hono deployment never calls it at all.
 */
export type Server = {
  /** The stateless app: mount `app.fetch`, or hand the server to `listen`. */
  readonly app: MicrogliaApp;
  /** Run `fn` against a facade opened on this server's storage; the facade closes afterwards. */
  readonly use: <T>(fn: (microglia: Microglia) => Promise<T>) => Promise<T>;
  /** The control-plane face: its description, its routes, and the handle the routes use. */
  readonly control?: {
    readonly describe: () => SurfaceDescription;
    readonly app: ReturnType<typeof createControlRouter>;
    readonly forward: (command: Parameters<ControlPlane['apply']>[0]) => ReturnType<ControlPlane['apply']>;
  };
  close(): Promise<void>;
};

export async function createServer(options: ServerOptions): Promise<Server> {
  if (options.storage === undefined && options.dir === undefined) {
    throw new Error('createServer needs a `storage` adapter or a `dir` to open one in');
  }
  let owned: StorageAdapter | undefined;
  let storage: StorageAdapter;
  if (options.storage !== undefined) {
    storage = options.storage;
  } else {
    owned = await sqliteStorage({ file: join(options.dir as string, 'microglia.sqlite') });
    storage = owned;
  }
  const app = createMicrogliaApp({
    storage,
    scope: {
      ...(options.tenant === undefined ? {} : { tenant: options.tenant }),
      app: options.app ?? 'microglia',
      namespace: options.namespace,
    },
    ...(options.token === undefined ? {} : { token: options.token }),
    ...(options.llm === undefined ? {} : { llm: options.llm }),
  });
  const plane = options.plane;
  return {
    app,
    use: (fn) => app.withMicroglia(fn),
    ...(plane === undefined
      ? {}
      : {
          control: {
            describe: () => describeSurface(),
            app: createControlRouter({
              plane,
              ...(options.controlToken === undefined ? {} : { token: options.controlToken }),
            }),
            forward: (command: Parameters<ControlPlane['apply']>[0]) => forward(plane, command),
          },
        }),
    async close() {
      // Only the file this server opened is closed here: a plane or a storage the host brought may be
      // shared with another half of the host, and closing a handle this process did not open is the
      // mistake the adapter table in `stores/` warns about.
      await owned?.close?.();
    },
  };
}

/** Listen on a port. Returns the node server so a host can shut it down. */
export function listen(
  server: Server,
  port: number,
  hostname = '127.0.0.1',
): ReturnType<typeof serve> {
  return serve({ fetch: server.app.fetch, port, hostname });
}

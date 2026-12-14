/**
 * The process a host runs.
 *
 * `createServer` wires the three things a deployment needs — a durable journal, an
 * open facade, and the HTTP app — and returns them separately so a test can mount
 * the app without a socket and a supervisor can close the store on shutdown.
 */
import { serve } from '@hono/node-server';
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { JsonlJournal } from '@agentix-e/microglia/memory/node';
import { openMicroglia, serveOptions } from '@agentix-e/microglia';
import { combineInterpreters, createLlmInterpreter, ruleInterpreter } from '@agentix-e/microglia/distill';
import type { Microglia } from '@agentix-e/microglia';
import type { ControlPlane } from '@agentix-e/microglia/control-plane';
import type { LlmProvider } from '@agentix-e/microglia/transport';
import { createApp } from './app.js';
import { createControlRouter, describeSurface, forward, type SurfaceDescription } from './surface.js';

export type ServerOptions = {
  /** Directory holding the journal. One writer per directory. */
  readonly dir: string;
  readonly app?: string;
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
 * What a host gets back: the two halves as handles, and no socket.
 *
 * Nothing here listens. `listen()` is a separate call because "serve this" and "bind a port" are
 * different decisions — a test mounts `app.fetch`, a supervisor calls `listen`, and a host behind an
 * existing Hono deployment never calls it at all.
 */
export type Server = {
  readonly microglia: Microglia;
  readonly store: EmbeddedMemory;
  readonly app: ReturnType<typeof createApp>;
  /** The control-plane face: its description, its routes, and the handle the routes use. */
  readonly control?: {
    readonly describe: () => SurfaceDescription;
    readonly app: ReturnType<typeof createControlRouter>;
    readonly forward: (command: Parameters<ControlPlane['apply']>[0]) => ReturnType<ControlPlane['apply']>;
  };
  close(): Promise<void>;
};

export async function createServer(options: ServerOptions): Promise<Server> {
  const store = await EmbeddedMemory.open(new JsonlJournal({ dir: options.dir }));
  const llm = options.llm;
  const microglia = await openMicroglia({
    app: options.app ?? 'microglia',
    namespace: options.namespace,
    store,
    // The shipped configuration, from the record rather than from this file: `serveOptions()` is the profile
    // the eval package's control arm also reads, so a knob cannot be won in an arm and lost in a deployment.
    ...serveOptions(),
    ...(llm === undefined
      ? {}
      : {
          interpreter: combineInterpreters(
            createLlmInterpreter({
              llm: {
                complete: (prompt: string) =>
                  llm.complete({ prompt, maxTokens: 2000 }).then((response) => response.text),
              },
            }),
            ruleInterpreter,
          ),
        }),
  });
  const app = createApp({
    microglia,
    ...(options.token === undefined ? {} : { token: options.token }),
  });
  const plane = options.plane;
  return {
    microglia,
    store,
    app,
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
      await microglia.close();
      // The plane's store is not closed here: a plane may be shared with another half of the host, and
      // closing a store this process did not open is the mistake the adapter table in `stores/` warns
      // about. A host that owns it calls `plane.close()`.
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

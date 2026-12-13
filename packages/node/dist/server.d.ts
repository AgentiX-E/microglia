/**
 * The process a host runs.
 *
 * `createServer` wires the three things a deployment needs — a durable journal, an
 * open facade, and the HTTP app — and returns them separately so a test can mount
 * the app without a socket and a supervisor can close the store on shutdown.
 */
import { serve } from '@hono/node-server';
import { EmbeddedMemory } from '@agentix-e/microglia-core/memory';
import type { Microglia } from '@agentix-e/microglia-core';
import type { LlmProvider } from '@agentix-e/microglia-core/providers';
import { createApp } from './app.js';
export type ServerOptions = {
    /** Directory holding the journal. One writer per directory. */
    readonly dir: string;
    readonly app?: string;
    readonly namespace: string;
    readonly token?: string;
    /** When supplied, distillation can turn free-text feedback into typed lessons. */
    readonly llm?: LlmProvider;
};
export type Server = {
    readonly microglia: Microglia;
    readonly store: EmbeddedMemory;
    readonly app: ReturnType<typeof createApp>;
    close(): Promise<void>;
};
export declare function createServer(options: ServerOptions): Promise<Server>;
/** Listen on a port. Returns the node server so a host can shut it down. */
export declare function listen(server: Server, port: number, hostname?: string): ReturnType<typeof serve>;
//# sourceMappingURL=server.d.ts.map
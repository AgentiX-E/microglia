/**
 * The process a host runs.
 *
 * `createServer` wires the three things a deployment needs — a durable journal, an
 * open facade, and the HTTP app — and returns them separately so a test can mount
 * the app without a socket and a supervisor can close the store on shutdown.
 */
import { serve } from '@hono/node-server';
import { EmbeddedMemory } from '@agentix-e/microglia-core/memory';
import { JsonlJournal } from '@agentix-e/microglia-core/memory/node';
import { openMicroglia, serveOptions } from '@agentix-e/microglia-core';
import { combineInterpreters, createLlmInterpreter, ruleInterpreter } from '@agentix-e/microglia-core/distill';
import { createApp } from './app.js';
export async function createServer(options) {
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
                interpreter: combineInterpreters(createLlmInterpreter({
                    llm: {
                        complete: (prompt) => llm.complete({ prompt, maxTokens: 2000 }).then((response) => response.text),
                    },
                }), ruleInterpreter),
            }),
    });
    const app = createApp({
        microglia,
        ...(options.token === undefined ? {} : { token: options.token }),
    });
    return {
        microglia,
        store,
        app,
        async close() {
            await microglia.close();
        },
    };
}
/** Listen on a port. Returns the node server so a host can shut it down. */
export function listen(server, port, hostname = '127.0.0.1') {
    return serve({ fetch: server.app.fetch, port, hostname });
}
//# sourceMappingURL=server.js.map
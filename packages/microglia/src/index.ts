/**
 * `@agentix-e/microglia` — the library a host embeds.
 *
 * One install, one import, and the whole loop:
 *
 *   const mg = await openMicroglia({ app, namespace, store });
 *   const pack = await mg.recall({ task, text, scope });
 *   const run = mg.begin({ task, input, pack });
 *   await run.complete(output);
 *   await run.edit(corrected);
 *   await mg.distill();
 *
 * The modules underneath are also reachable as subpaths, so a host that wants
 * only retrieval can import `@agentix-e/microglia/apply` and leave the
 * distiller out of its bundle. Thirteen subpaths are published; each is one
 * directory under `src/`, and this list is checked against the manifest:
 *
 *   /protocol     contracts, pure algorithms, the 45 publication gates
 *   /evaluator    evaluator programs, deterministic scoring, preference mining
 *   /capture      the facade, feedback normalisation, export
 *   /apply        pack construction, 23 injection gates, MMR, rendering
 *   /distill      rules and model interpreters, generalisation, retrospection
 *   /memory       embedded store, lexical index, the portable journal
 *   /memory/node  the JSONL journal, the only entry that touches the filesystem
 *   /transport    signed delivery events, the model-provider registry
 *   /browser      fetch client and offline outbox
 *   /eval         the benchmark instrument
 *   /sql          the text-to-SQL adapter
 *   /store        the control plane's storage port and two adapters
 *   /control-plane thirteen commands, one pure function, a replayable log
 */
export * from './protocol/domain.js';
export * from './capture/index.js';


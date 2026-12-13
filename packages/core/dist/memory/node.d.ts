/**
 * `@agentix-e/microglia-core/memory/node` — the journal implementation that touches a filesystem.
 *
 * The portable `./memory` entry defines the `MemoryPort` and the in-process index; it must stay
 * importable from a browser, an edge worker or a bundler that refuses `node:` builtins. The JSONL
 * journal is the opposite: it appends to real files with `node:fs/promises`. Keeping the two on
 * separate subpaths is what makes the barrel portable, and the closure walk in
 * `src/__tests__/portable-closure.test.ts` fails if a `node:` specifier ever returns to the
 * portable graph.
 */
export { JsonlJournal, MemoryJournal, ensureParent, journalPath, type Journal, type JournalSnapshot, type JsonlJournalOptions, } from './journal.js';
//# sourceMappingURL=node.d.ts.map
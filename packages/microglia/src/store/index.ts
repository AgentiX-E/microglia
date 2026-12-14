/**
 * `@agentix-e/microglia/store` — the control plane's storage port and two adapters that need nothing.
 *
 *   import { MemoryStore, JsonlStore } from '@agentix-e/microglia/store';
 *   import type { ControlPlaneStore, StoreEvent } from '@agentix-e/microglia/store';
 *
 * The port is a structural copy of `cortex-core`'s `Storage`, with the event log added — a host already
 * running cortex can put both halves on one database without a translation layer.
 *
 * `MemoryStore` is the reference: one process, no disk, gone when it exits. `JsonlStore` writes one JSON
 * object per line through a two-method `LineSink`, which is why this entry has no `node:` import and can
 * be bundled for a browser; the filesystem sink ships with `@agentix-e/microglia-server/stores`, where
 * touching `node:fs` is the job rather than a leak.
 *
 * Both adapters enforce the same sequence rules on the event log — a gap is a lost write, an identical
 * duplicate is a retry, a differing duplicate is corruption — and a test runs one conformance suite
 * against both so that "interchangeable" is measured rather than assumed.
 */
export {
  MemoryStore,
  eventOf,
  windowOf,
} from './memory.js';
export { JsonlStore, type LineSink } from './jsonl.js';
export type {
  ControlPlaneStore,
  EventFilter,
  PutOptions,
  StoreEvent,
  StorePredicate,
  StoreRow,
  StoreTransaction,
} from './port.js';

/**
 * A store, as a file — so that two arms can be served from one copy of it.
 *
 * ## What this closes
 *
 * R308 pinned *which tasks* teach and measured the remainder: two arms learned from the same fifteen
 * failures of the benchmark's own 74-task learn half, and came back with 16 and 17 items of which three
 * statements matched. Re-running the same grid moved `memory − held` by five points, which is the size
 * of the effect the lane exists to measure. The finding was not that the distiller is noisy — that was
 * already known — but that **pinning what is learned is not pinning what is written**, and only the
 * second one makes a re-run of a grid a re-measurement of the same grid.
 *
 * ## What a snapshot is
 *
 * The items a store serves, and nothing else. Not the events and not the runs: those are how a store
 * came to be, and an arm that is served from a snapshot did not observe them. Writing them would claim a
 * capture that did not happen, and the write-side census reads exactly that claim.
 *
 * ## Why the digest is computed here rather than trusted
 *
 * A snapshot is a file that can be edited, and the one thing a file cannot be is its own witness. So the
 * writer stores a digest of the items it wrote, and the reader **recomputes it from the items it is about
 * to load** and refuses a mismatch. That is the same rule `--check` applies to a committed reading: the
 * arithmetic is re-derived from the numbers it is printed beside, so a document cannot outlive a change
 * to what produced it. A snapshot whose digest is taken on faith would make "the two arms read the same
 * store" a claim about a filename.
 *
 * ## Why the canonical form sorts keys
 *
 * `JSON.stringify` preserves insertion order, so two stores holding the same items can serialise
 * differently — a restored item's keys come back in the order the file had them, an item the distiller
 * wrote has the order its constructor used. A digest over that would be a digest of two construction
 * paths, and the first thing it would do is report two identical stores as different. Sorting keys makes
 * the digest a function of the values, which is the only thing it is allowed to be a function of.
 *
 * ## The one field that does not survive JSON, and does survive this
 *
 * `validUntil` and `systemUntil` are `Infinity` while an item is still asserted, and JSON has no
 * `Infinity`: they serialise as `null`. Loading a file with `JSON.parse` alone therefore produces an
 * item whose `validUntil` is `null`, and `validityDecay` subtracts it into `NaN`, which propagates into
 * `confidence` and makes every reloaded rule inactive. The store already solved this for its own
 * persistence (`rehydrateKnowledge`), and this module calls that function rather than writing a second
 * decoder: two decoders of one format is two answers to one question, and the one that drifts is always
 * the one nobody graded.
 */
import { createHash } from 'node:crypto';
import { rehydrateKnowledge, type MemoryPort } from '../memory/index.js';
import type { KnowledgeItem } from '../protocol/index.js';

/** The only version this module writes, and the only one it reads. */
export const STORE_SNAPSHOT_SCHEMA = 'microglia.store-snapshot/1';

/**
 * Where a snapshot came from, so a reader can tell which store this is a copy of.
 *
 * `pin` is carried because a snapshot is usually the output of a pinned learn half, and the pair
 * (corpus, list) is what makes the file reproducible rather than merely present. It is optional because
 * a store built from an unpinned half is a legitimate store; it is simply not one whose provenance can
 * be stated in two fields.
 */
export type StoreSnapshotSource = {
  /** The τ² domain the items were learned in, e.g. `retail`. */
  readonly domain: string;
  /** The pin's own `source` line, when the learn half was rebuilt from a list. */
  readonly pin?: string;
  /** The arm that wrote it, so a snapshot of `held` is not read as a snapshot of `memory`. */
  readonly arm?: string;
};

export type StoreSnapshot = {
  readonly schema: typeof STORE_SNAPSHOT_SCHEMA;
  readonly source: StoreSnapshotSource;
  readonly count: number;
  /** `sha256` of the canonical form of `items`, hex. Recomputed by `restoreInto` before anything loads. */
  readonly digest: string;
  readonly items: readonly KnowledgeItem[];
};

/**
 * JSON with sorted keys, at every depth.
 *
 * Arrays keep their order: it is data. Objects do not: it is a construction artefact. `undefined` members
 * are dropped, which is what `JSON.stringify` does to them anyway — doing it explicitly is what makes the
 * digest stable for an item that carries `when: undefined` in one arm and omits it in the other.
 */
export function canonicalJson(value: unknown): string {
  const walk = (node: unknown): unknown => {
    if (node === null || typeof node !== 'object') {
      // `Infinity` is not representable in JSON and `JSON.stringify` turns it into `null`. Saying so here
      // rather than letting it happen means the round-trip has one documented behaviour instead of one
      // behaviour and one assumption.
      if (typeof node === 'number' && !Number.isFinite(node)) return null;
      return node;
    }
    if (Array.isArray(node)) return node.map(walk);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(node as Record<string, unknown>).sort()) {
      const value = (node as Record<string, unknown>)[key];
      if (value === undefined) continue;
      out[key] = walk(value);
    }
    return out;
  };
  return JSON.stringify(walk(value));
}

/** The digest a reader recomputes: a property of the items, not of the file that carried them. */
export function digestOf(items: readonly KnowledgeItem[]): string {
  return createHash('sha256').update(canonicalJson(items), 'utf8').digest('hex');
}

/**
 * One store, frozen.
 *
 * Two refusals, and both are about a snapshot that would be read as a store it is not:
 *
 *  - **empty.** A file with no items is a store that learned nothing, and restoring it would produce an
 *    arm whose packs are empty for a reason no reader could see. The lane has a name for that state
 *    (`declared-empty`) and it is a declared arm, not a snapshot.
 *  - **duplicate ids.** A store keys items by id, so a file with two rows for one id would restore to a
 *    count one short of its own `count` — and the count is what the reader checks.
 */
export function snapshotOf(
  items: readonly KnowledgeItem[],
  source: StoreSnapshotSource,
): StoreSnapshot {
  if (items.length === 0) {
    throw new Error('a store snapshot needs at least one item: an empty snapshot is a declared-empty arm');
  }
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) {
      throw new Error(`store snapshot carries '${item.id}' twice: a store keys items by id, so one of them would vanish`);
    }
    ids.add(item.id);
  }
  // Sorted by id rather than by the store's own `updatedAt` order: the store's order is a retrieval
  // decision, and a file whose byte content depends on it would change when a timestamp changed.
  const sorted = [...items].sort((left, right) => (left.id < right.id ? -1 : 1));
  return {
    schema: STORE_SNAPSHOT_SCHEMA,
    source,
    count: sorted.length,
    digest: digestOf(sorted),
    items: sorted,
  };
}

/** Parse a snapshot file, refusing a shape this module did not write. */
export function readSnapshot(text: string, path = 'the snapshot'): StoreSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${path} is not JSON`);
  }
  // `typeof [] === 'object'`, so an array would otherwise fall through to the schema check and be refused
  // for declaring an undefined schema — a message about a field rather than about the document.
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path} is not an object`);
  }
  const snapshot = parsed as Partial<StoreSnapshot>;
  if (snapshot.schema !== STORE_SNAPSHOT_SCHEMA) {
    throw new Error(
      `${path} declares schema '${String(snapshot.schema)}' and this reader only knows '${STORE_SNAPSHOT_SCHEMA}'`,
    );
  }
  if (typeof snapshot.digest !== 'string' || snapshot.digest === '') {
    throw new Error(`${path} carries no digest, so its items are a claim with no witness`);
  }
  if (!Array.isArray(snapshot.items)) throw new Error(`${path} carries no items array`);
  if (snapshot.source === undefined || typeof snapshot.source.domain !== 'string') {
    throw new Error(`${path} carries no source domain, so a reader cannot say which store it is a copy of`);
  }
  return {
    schema: STORE_SNAPSHOT_SCHEMA,
    source: snapshot.source,
    count: typeof snapshot.count === 'number' ? snapshot.count : snapshot.items.length,
    digest: snapshot.digest,
    items: snapshot.items,
  };
}

export type RestoreReading = {
  readonly count: number;
  readonly digest: string;
  readonly source: StoreSnapshotSource;
};

/**
 * Load a snapshot into a store, after checking that the file is the file it says it is.
 *
 * The order matters and is the whole point: the digest is recomputed **before** the first item is
 * written, so a snapshot that was edited, truncated or written by a different version leaves the store
 * untouched rather than half-populated. A partial restore would be served, and an arm served a subset of
 * the store its pair was served is a grid whose two halves differ by a variable nobody named.
 */
export async function restoreInto(store: MemoryPort, snapshot: StoreSnapshot): Promise<RestoreReading> {
  const recomputed = digestOf(snapshot.items);
  if (recomputed !== snapshot.digest) {
    throw new Error(
      `the snapshot's items digest to ${recomputed} and the file claims ${snapshot.digest}: the file was ` +
        'edited after it was written, or written by a different version of this writer',
    );
  }
  if (snapshot.count !== snapshot.items.length) {
    throw new Error(
      `the snapshot declares ${String(snapshot.count)} item(s) and carries ${String(snapshot.items.length)}: ` +
        'the count is what a reader checks, so it may not disagree with the rows',
    );
  }
  for (const item of snapshot.items) {
    await store.putKnowledge(rehydrateKnowledge(item));
  }
  return { count: snapshot.items.length, digest: recomputed, source: snapshot.source };
}

/** The line a dispatch prints, and the numbers a reader of the log can compare across arms. */
export function snapshotLine(action: 'wrote' | 'restored', reading: RestoreReading): string {
  return (
    `[tau2] store ${action} from ${reading.source.domain}` +
    `${reading.source.pin === undefined ? '' : ' (pinned)'}: ${String(reading.count)} item(s), ` +
    `digest ${reading.digest.slice(0, 16)}`
  );
}

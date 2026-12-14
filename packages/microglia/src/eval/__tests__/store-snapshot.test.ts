import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  digestOf,
  readSnapshot,
  restoreInto,
  snapshotLine,
  snapshotOf,
  type StoreSnapshot,
} from '../store-snapshot.js';
import {
  createKnowledgeItem,
  defaultPolicy,
  type DistillCandidate,
  type KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal, type MemoryPort } from '../../memory/index.js';

const now = 1_700_000_000_000;

function candidate(overrides: Partial<DistillCandidate> = {}): DistillCandidate {
  return {
    namespace: 'retail',
    kind: 'constraint',
    scope: { task: 'retail/exchange', domain: 'retail', intent: 'refund' },
    statement: 'An exchange of a delivered item inside 30 days is a refund, not a return.',
    evidence: { feedbackId: 'fb_1', runId: 'run_1', at: now, weight: 0.9 },
    trust: 0.9,
    dedupeKey: 'k1',
    ...overrides,
  };
}

function item(overrides: Partial<DistillCandidate> = {}, id = 'k_1'): KnowledgeItem {
  return createKnowledgeItem(candidate(overrides), defaultPolicy, now, id);
}

async function storeOf(items: readonly KnowledgeItem[]): Promise<MemoryPort> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  for (const entry of items) await memory.putKnowledge(entry);
  return memory;
}

describe('a store as a file', () => {
  it('carries exactly the items, and counts them', () => {
    const snapshot = snapshotOf([item({}, 'k_b'), item({}, 'k_a')], { domain: 'retail' });
    expect(snapshot.count).toBe(2);
    expect(snapshot.items.map((entry) => entry.id)).toEqual(['k_a', 'k_b']);
    expect(snapshot.schema).toBe('microglia.store-snapshot/1');
  });

  it('is deterministic: the same items in another order are the same snapshot', () => {
    // The store's own order is `updatedAt` descending, which is a retrieval decision. A file whose bytes
    // depended on it would change when a timestamp changed, and two arms' digests would disagree for a
    // reason that is not about what they were served.
    const first = snapshotOf([item({}, 'k_a'), item({}, 'k_b')], { domain: 'retail' });
    const second = snapshotOf([item({}, 'k_b'), item({}, 'k_a')], { domain: 'retail' });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('refuses an empty store rather than writing a snapshot of nothing', () => {
    expect(() => snapshotOf([], { domain: 'retail' })).toThrow(/at least one item/);
  });

  it('refuses an id twice, because the count it declares would not survive the restore', () => {
    expect(() => snapshotOf([item({}, 'k_a'), item({}, 'k_a')], { domain: 'retail' })).toThrow(
      /carries 'k_a' twice/,
    );
  });

  it('digests the values, not the order the keys were built in', () => {
    // Two objects with the same members in different insertion orders are the same claim. A digest over
    // insertion order would report a restored item as different from the item it was restored from.
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    // Arrays keep their order: it is data, not a construction artefact.
    expect(canonicalJson([2, 1])).toBe('[2,1]');
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it('drops undefined members, so an absent field and an undefined one digest alike', () => {
    expect(canonicalJson({ a: 1, when: undefined })).toBe(canonicalJson({ a: 1 }));
  });

  it('writes a non-finite number as null rather than inventing a number for it', () => {
    // `Infinity` has no JSON form. Saying so here is what makes the restore's rehydration the *only*
    // place the mapping is undone, rather than one of two.
    expect(canonicalJson({ until: Infinity })).toBe('{"until":null}');
  });

  it('digests items by value', () => {
    const one = digestOf([item({}, 'k_a')]);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOf([item({}, 'k_a')])).toBe(one);
    expect(digestOf([item({ statement: 'other' }, 'k_a')])).not.toBe(one);
  });
});

describe('restoring a snapshot into a store', () => {
  it('round-trips through JSON and the real store, keeping what an item says', async () => {
    const original = [item({}, 'k_a'), item({ statement: 'A second rule.' }, 'k_b')];
    const file = JSON.stringify(snapshotOf(original, { domain: 'retail', pin: 'R92', arm: 'held' }));

    const store = await EmbeddedMemory.open(new MemoryJournal());
    const reading = await restoreInto(store, readSnapshot(file));
    expect(reading.count).toBe(2);
    expect(reading.source.arm).toBe('held');

    const back = await store.listKnowledge({});
    expect(back.map((entry) => entry.id).sort()).toEqual(['k_a', 'k_b']);
    expect(back.find((entry) => entry.id === 'k_a')?.statement).toBe(
      'An exchange of a delivered item inside 30 days is a refund, not a return.',
    );
  });

  it('restores an open-ended validity as Infinity, not as the null JSON had to write', async () => {
    // The defect this closes is silent: `validityDecay` subtracts a null `validUntil` into NaN, NaN
    // propagates into confidence, and every restored rule becomes inactive — a store that loads, counts
    // and serves nothing. Asserted on the value rather than on a comment.
    const file = JSON.stringify(snapshotOf([item({}, 'k_a')], { domain: 'retail' }));
    expect(file).toContain('"validUntil":null');

    const store = await EmbeddedMemory.open(new MemoryJournal());
    await restoreInto(store, readSnapshot(file));
    const restored = (await store.listKnowledge({}))[0];
    expect(restored?.validUntil).toBe(Number.POSITIVE_INFINITY);
    expect(restored?.systemUntil).toBe(Number.POSITIVE_INFINITY);
  });

  it('refuses a file whose items no longer add up to its digest', async () => {
    const snapshot = snapshotOf([item({}, 'k_a')], { domain: 'retail' });
    const edited: StoreSnapshot = {
      ...snapshot,
      items: [{ ...snapshot.items[0], statement: 'A rule nobody measured.' } as KnowledgeItem],
    };
    const store = await EmbeddedMemory.open(new MemoryJournal());
    await expect(restoreInto(store, edited)).rejects.toThrow(/digest/);
    // Nothing was written: a partial restore would be served, and an arm served a subset of the store
    // its pair was served is a grid whose halves differ by a variable nobody named.
    expect(await store.listKnowledge({})).toHaveLength(0);
  });

  it('refuses a count that disagrees with the rows it carries', async () => {
    const snapshot = snapshotOf([item({}, 'k_a')], { domain: 'retail' });
    const store = await EmbeddedMemory.open(new MemoryJournal());
    await expect(restoreInto(store, { ...snapshot, count: 3 })).rejects.toThrow(/declares 3 item/);
  });
});

describe('reading a snapshot file', () => {
  const good = (): string => JSON.stringify(snapshotOf([item({}, 'k_a')], { domain: 'retail' }));

  it('reads what this writer wrote', () => {
    const snapshot = readSnapshot(good());
    expect(snapshot.count).toBe(1);
    expect(snapshot.items).toHaveLength(1);
  });

  it('refuses a file that is not JSON', () => {
    expect(() => readSnapshot('not json')).toThrow(/not JSON/);
  });

  it('refuses a document that is not an object', () => {
    expect(() => readSnapshot('[]')).toThrow(/not an object/);
  });

  it('refuses a schema this reader does not know', () => {
    expect(() => readSnapshot(JSON.stringify({ schema: 'microglia.store-snapshot/9' }))).toThrow(
      /only knows 'microglia.store-snapshot\/1'/,
    );
  });

  it('refuses a snapshot with no digest, which would be a claim with no witness', () => {
    expect(() => readSnapshot(JSON.stringify({ schema: 'microglia.store-snapshot/1', items: [] }))).toThrow(
      /no digest/,
    );
  });

  it('refuses items that are not an array', () => {
    expect(() =>
      readSnapshot(JSON.stringify({ schema: 'microglia.store-snapshot/1', digest: 'd', items: {} })),
    ).toThrow(/no items array/);
  });

  it('refuses a source with no domain, because the file would not say which store it copies', () => {
    expect(() =>
      readSnapshot(JSON.stringify({ schema: 'microglia.store-snapshot/1', digest: 'd', items: [] })),
    ).toThrow(/no source domain/);
  });

  it('falls back to the row count when a file carries no count', () => {
    const document = JSON.parse(good()) as Record<string, unknown>;
    delete document['count'];
    expect(readSnapshot(JSON.stringify(document)).count).toBe(1);
  });

  it('names the path it was given, so a refusal in a log points at a file', () => {
    expect(() => readSnapshot('nope', 'eval/stores/r309.json')).toThrow(/eval\/stores\/r309\.json is not JSON/);
  });
});

describe('the line the dispatch prints', () => {
  it('names what was restored and how many items it carries', () => {
    const snapshot = snapshotOf([item({}, 'k_a')], { domain: 'retail', pin: 'R92' });
    const line = snapshotLine('restored', {
      count: snapshot.count,
      digest: snapshot.digest,
      source: snapshot.source,
    });
    expect(line).toContain('store restored from retail (pinned): 1 item(s)');
    expect(line).toContain(snapshot.digest.slice(0, 16));
  });

  it('says which action it was, because a write and a read of one file are different events', () => {
    const reading = { count: 2, digest: 'a'.repeat(64), source: { domain: 'retail' } };
    expect(snapshotLine('wrote', reading)).toContain('store wrote from retail: 2 item(s)');
    expect(snapshotLine('wrote', reading)).not.toContain('(pinned)');
  });
});

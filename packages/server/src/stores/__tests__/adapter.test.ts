import { describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy } from '@agentix-e/microglia';
import type { DistillCandidate } from '@agentix-e/microglia';
import type { CortexMemoryValue, CortexQueryPredicate, CortexStorage } from '../cortex.js';
import {
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  CortexProjection,
  tagsOf,
  toCortexFact,
  toCortexMemory,
} from '../cortex.js';

const at = 1_700_000_000_000;

class FakeCortexStorage implements CortexStorage {
  public readonly tables = new Map<string, Map<string, { value: unknown; tags: string[] }>>();

  public put(
    table: string,
    key: string,
    value: unknown,
    opts?: { tags?: string[] },
  ): Promise<void> {
    const bucket = this.tables.get(table) ?? new Map();
    bucket.set(key, { value, tags: opts?.tags ?? [] });
    this.tables.set(table, bucket);
    return Promise.resolve();
  }

  public get<T>(table: string, key: string): Promise<T | undefined> {
    return Promise.resolve(this.tables.get(table)?.get(key)?.value as T | undefined);
  }

  public del(table: string, key: string): Promise<void> {
    this.tables.get(table)?.delete(key);
    return Promise.resolve();
  }

  public query<T>(table: string, predicate?: CortexQueryPredicate): Promise<T[]> {
    const required = predicate?.tags ?? [];
    const prefix = predicate?.keyPrefix;
    const rows = [...(this.tables.get(table)?.entries() ?? [])]
      .filter(([key]) => prefix === undefined || key.startsWith(prefix))
      .filter(([, row]) => required.every((tag) => row.tags.includes(tag)))
      .map(([, row]) => row.value as T);
    const from = predicate?.offset ?? 0;
    const page = predicate?.limit === undefined ? rows.slice(from) : rows.slice(from, from + predicate.limit);
    return Promise.resolve(page);
  }

  /**
   * The projection adapter never opens a transaction, but cortex's `Storage` has one, and a structural
   * copy that omitted it would be a contract this fake satisfies and the real package does not.
   */
  public async transaction<T>(fn: (tx: CortexStorage) => Promise<T>): Promise<T> {
    return fn(this);
  }

  public close(): Promise<void> {
    this.tables.clear();
    return Promise.resolve();
  }
}

/**
 * A candidate, with `noPayload` as the way to say "a prose lesson" — an absent payload is a state the
 * projector has to handle, and `payload: undefined` is not the same object under
 * `exactOptionalPropertyTypes`: it is a key whose value is not a `Json`, which the compiler refuses.
 */
type ItemOverrides = Partial<Omit<DistillCandidate, 'payload'>> & {
  readonly payload?: NonNullable<DistillCandidate['payload']>;
  readonly noPayload?: true;
};

function item(overrides: ItemOverrides = {}, id = 'k_1') {
  const { noPayload, ...rest } = overrides;
  const candidate: DistillCandidate = {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
    statement: 'For a trend question over revenue. Use a line chart.',
    payload: { when: { intent: 'trend' }, then: { mark: 'line' } },
    evidence: { feedbackId: 'fb_1', runId: 'run_1', at, weight: 0.9 },
    trust: 0.9,
    dedupeKey: id,
    ...rest,
  };
  if (noPayload === true) delete (candidate as { payload?: unknown }).payload;
  return createKnowledgeItem(candidate, defaultPolicy, at, id);
}

describe('projection mapping', () => {
  it('preserves confidence, trust, type, and scope tags', () => {
    const memory = toCortexMemory(item());
    expect(memory.id).toBe('k_1');
    expect(memory.value).toBeCloseTo(memory.confidence, 10);
    expect(memory.sourceTrust).toBe(0.9);
    expect(memory.type).toBe('semantic');
    expect(memory.tags).toContain('ns:acme');
    expect(memory.tags).toContain('domain:sales');
    expect(memory.tags).toContain('intent:trend');
  });

  it('marks an exemplar as episodic and an expired rule as short-lived', () => {
    const exemplar = toCortexMemory(item({ kind: 'exemplar' }));
    expect(exemplar.type).toBe('episodic');

    const expired = toCortexMemory({ ...item(), validUntil: at - 1 });
    expect(expired.stability).toBe(0.5);
  });

  it('carries the item use count as the read count cortex ranks on', () => {
    // `reads` is cortex's retention tie-break — "how many windows have quoted this entry" — and the item's
    // `applied` counts the same event on this side. Resetting it to the factory's zero would tell a consumer
    // that schedules review that a rule used six times had never been read.
    expect(toCortexMemory(item()).reads).toBe(0);
    expect(toCortexMemory({ ...item(), applied: 6 }).reads).toBe(6);
  });

  it('projects bitemporal validity into a fact', () => {
    const fact = toCortexFact(item());
    expect(fact.validFrom).toBe(at);
    expect(fact.validUntil).toBe(Infinity);
    expect(fact.systemUntil).toBe(Infinity);
    expect(fact.source).toBe('microglia:constraint');
    expect(fact.object).toContain('line');
  });

  it('derives a subject and predicate from a statement without a space', () => {
    const fact = toCortexFact({ ...item(), statement: 'Rule.' });
    expect(fact.predicate).toBe('states');
  });

  it('includes every constrained scope dimension exactly once', () => {
    const tags = tagsOf({
      ...item(),
      scope: {
        task: 'chart.recommend',
        domain: 'sales',
        intent: 'trend',
        field: 'revenue',
        reasonCode: 'wrong_chart_type',
        schemaDigest: 'd1',
      },
    });
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags).toContain('field:revenue');
    expect(tags).toContain('reason:wrong_chart_type');
    expect(tags).toContain('schema:d1');
  });
});

describe('projection lifecycle', () => {
  it('writes both a memory and a fact, and reads them back', async () => {
    const storage = new FakeCortexStorage();
    const projection = new CortexProjection({ storage });
    await projection.project(item());

    const memory = await projection.read('k_1');
    expect(memory?.source).toBe('microglia');
    expect(await storage.get(CORTEX_FACT_TABLE, 'k_1:fact')).toBeDefined();
  });

  it('admits only rows above the threshold in the requested namespace', async () => {
    const storage = new FakeCortexStorage();
    const projection = new CortexProjection({ storage });
    await projection.projectAll([
      item({}, 'k_high'),
      { ...item({}, 'k_low'), confidence: 0.2 },
      item({ namespace: 'other' }, 'k_other'),
    ]);

    const admitted = await projection.admitted('acme', 0.5);
    expect(admitted.map((row) => row.id)).toEqual(['k_high']);
  });

  it('removes both projections', async () => {
    const storage = new FakeCortexStorage();
    const projection = new CortexProjection({ storage });
    const knowledge = item();
    await projection.project(knowledge);
    await projection.remove(knowledge);
    expect(await projection.read(knowledge.id)).toBeUndefined();
    expect(await storage.get(CORTEX_FACT_TABLE, `${knowledge.id}:fact`)).toBeUndefined();
  });

  it('refuses to project an item without a namespace', async () => {
    const projection = new CortexProjection({ storage: new FakeCortexStorage() });
    await expect(projection.project({ ...item(), namespace: '' })).rejects.toThrow(/namespace/);
  });

  it('counts a batch projection', async () => {
    const projection = new CortexProjection({ storage: new FakeCortexStorage() });
    expect(await projection.projectAll([item({}, 'a'), item({}, 'b')])).toBe(2);
  });

  it('keeps the memory table addressable by the documented constant', async () => {
    const storage = new FakeCortexStorage();
    await new CortexProjection({ storage }).project(item());
    expect(storage.tables.get(CORTEX_MEMORY_TABLE)?.size).toBe(1);
  });
});

describe('a fact holds a statement as well as a payload', () => {
  it('uses the statement as the object when there is no payload', () => {
    // A prose lesson has no structured payload, and a fact whose object is the
    // string "undefined" would be worse than no projection at all.
    // `item()` already answers a `KnowledgeItem`: the projection takes one, so wrapping it in a second
    // `createKnowledgeItem` — as this did — was a call the compiler refused and the runtime tolerated.
    const prose = item({ noPayload: true, statement: 'Deploy on Fridays is forbidden' });
    const fact = toCortexFact(prose);
    expect(fact.object).toBe('Deploy on Fridays is forbidden');
  });

  it('splits a statement that has no full stop, and one that has no subject', () => {
    // The splitter reads `subject predicate.` out of prose; both boundaries are
    // absent in statements hosts actually write, and a crash on either would take
    // the whole projection down.
    const noDot = toCortexFact(item({ statement: 'Prefer bars always' }));
    expect(noDot.subject).toBe('Prefer');
    expect(noDot.predicate).toBe('bars always');

    const oneWord = toCortexFact(item({ statement: 'Forbidden. Really.' }));
    expect(oneWord.subject).toBe('Forbidden');
    expect(oneWord.predicate).toBe('states');
  });
});

describe('type compatibility', () => {
  it('produces a value assignable to cortex MemoryValue', () => {
    const memory: CortexMemoryValue = toCortexMemory(item());
    expect(typeof memory.stability).toBe('number');
    expect(memory.difficulty).toBeGreaterThanOrEqual(1);
  });

  it('emits exactly the fields cortex createMemory emits', () => {
    // The other half of this pin lives in `scripts/cortex-conformance.mjs`, which compares the projection
    // against the real package. This one is what the local gate can hold: the field set is written down, so a
    // field added to the adapter without a decision shows up as a failing test rather than as a lane that
    // fails the next time somebody looks at it. `reads` is here because the lane caught it missing (the audit record
    // 34.206) — the copy is written against a package that is not on npm, so nothing local could have.
    expect(Object.keys(toCortexMemory(item())).sort()).toEqual([
      'confidence',
      'content',
      'createdAt',
      'difficulty',
      'id',
      'lastAccessedAt',
      'reads',
      'source',
      'sourceTrust',
      'stability',
      'tags',
      'type',
      'value',
    ]);
  });
});

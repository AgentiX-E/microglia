/**
 * The cortex journal, measured against the in-memory one.
 *
 * ## Why the first block is a differential test
 *
 * R306's claim is that cortex does not get a second memory implementation: it gets a journal, and
 * `EmbeddedMemory` above that line is the same code. A claim like that is worth exactly as much as the
 * evidence that two backends answer identically, so the first block runs **one scripted sequence** —
 * events, runs, knowledge, three queries, an erasure — against both and requires the readings to be equal
 * down to the ordered search hits and their scores.
 *
 * The sequence is written once as a function of a `MemoryPort`, not twice as two sets of assertions. If it
 * were copied, the copy would be the defect: the second version would be updated by whoever changed the
 * first, and the test would keep passing while the two backends diverged.
 *
 * ## Why the gate is a separate block
 *
 * With `admit: 0` the two backends must be indistinguishable. With the gate at cortex's threshold they must
 * differ by **exactly the withheld items** — and a test that loosened the first assertion to accommodate
 * the second would have thrown away the property that makes the first one mean anything.
 */
import { describe, expect, it } from 'vitest';
import {
  MicrogliaError,
  createKnowledgeItem,
  defaultPolicy,
  type DistillCandidate,
  type FeedbackEvent,
  type KnowledgeItem,
  type RecallQuery,
  type RunRecord,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal, type MemoryPort } from '../index.js';
import { CortexJournal, CORTEX_JOURNAL_TABLES } from '../cortex-journal.js';
import { CORTEX_MEMORY_TABLE } from '../cortex-contract.js';
import { InMemoryCortexStorage } from '../../eval/in-memory-cortex-storage.js';

const now = 1_700_000_000_000;

function candidate(overrides: Partial<DistillCandidate> = {}): DistillCandidate {
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
    statement: 'For a monthly trend in sales, prefer a line chart.',
    evidence: { feedbackId: 'fb_1', runId: 'run_1', at: now, weight: 0.9 },
    trust: 0.9,
    dedupeKey: 'k1',
    ...overrides,
  };
}

function item(overrides: Partial<DistillCandidate> = {}, id = 'k_1'): KnowledgeItem {
  return createKnowledgeItem(candidate(overrides), defaultPolicy, now, id);
}

function event(id: string, overrides: Partial<FeedbackEvent> = {}): FeedbackEvent {
  return {
    schema: 'microglia.feedback/1',
    id,
    at: now,
    namespace: 'acme',
    sessionId: 's1',
    runId: 'run_1',
    task: 'chart.recommend',
    kind: 'rating',
    actor: { type: 'user' },
    trust: 0.5,
    signal: { type: 'rating', value: 'down', reasons: ['wrong_chart_type'] },
    provenance: { knowledgeIds: [] },
    redactions: 0,
    ...overrides,
  };
}

function run(id: string): RunRecord {
  return {
    schema: 'microglia.run/1',
    id,
    at: now,
    namespace: 'acme',
    sessionId: 's1',
    task: 'chart.recommend',
    input: { question: 'revenue by month' },
    output: { mark: 'bar' },
    provenance: { knowledgeIds: [] },
    feedbackIds: [],
  };
}

const QUERIES: readonly RecallQuery[] = [
  { task: 'chart.recommend', text: 'monthly revenue trend sales', namespace: 'acme' },
  { task: 'chart.recommend', text: 'cancelled orders', namespace: 'acme' },
  { task: 'chart.recommend', text: '', namespace: 'acme', scope: { domain: 'sales' } },
];

/**
 * One sequence, expressed as a function of the port.
 *
 * Everything a caller can observe without reaching into a backend: the two listings, a run, the counts, the
 * ordered search hits and the erasure report. `score` is compared as a number rather than to a rounded
 * string, because "the same pack in the same order" is weaker than "the same rank arithmetic".
 */
async function scripted(memory: MemoryPort): Promise<unknown> {
  await memory.appendEvent(event('fb_1'));
  await memory.appendEvent(event('fb_2', { at: now + 10, runId: 'run_2' }));
  await memory.putRun(run('run_1'));
  // A second run on another task, so the erasure below keeps one and drops the other: a rewrite whose only
  // observable case is "everything went" cannot tell a correct deletion from a loop that deletes always.
  await memory.putRun({ ...run('run_2'), task: 'chart.explain' });
  await memory.putKnowledge(item({}, 'k_line'));
  await memory.putKnowledge(
    item(
      {
        statement: 'Exclude cancelled orders from revenue.',
        evidence: { feedbackId: 'fb_2', runId: 'run_2', at: now, weight: 0.9 },
        dedupeKey: 'k2',
      },
      'k_cancel',
    ),
  );
  await memory.putKnowledge(
    item(
      {
        statement: 'Prefer a bar chart when the question names two categories.',
        trust: 0.2,
        evidence: { feedbackId: 'fb_3', runId: 'run_3', at: now, weight: 0.1 },
        dedupeKey: 'k3',
      },
      'k_quarantine',
    ),
  );
  const hits = [];
  for (const query of QUERIES) {
    hits.push((await memory.search(query)).map((hit) => [hit.item.id, hit.score, hit.lexical]));
  }
  const before = {
    events: await memory.listEvents(),
    runs: [await memory.getRun('run_1'), await memory.getRun('run_2')],
    knowledge: await memory.listKnowledge({ status: 'all' }),
    stats: await memory.stats(),
    hits,
  };
  const report = await memory.forget({ taskId: 'chart.recommend' }, defaultPolicy, now + 1);
  return {
    before,
    report,
    after: {
      events: await memory.listEvents(),
      knowledge: await memory.listKnowledge({ status: 'all' }),
      stats: await memory.stats(),
    },
  };
}

async function openCortex(storage = new InMemoryCortexStorage()): Promise<MemoryPort> {
  return EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
}

describe('cortex journal: the same answers as the in-memory journal', () => {
  it('produces equal readings for one scripted sequence, including scores and the erasure', async () => {
    const reference = await EmbeddedMemory.open(new MemoryJournal());
    const cortex = await openCortex();
    expect(await scripted(cortex)).toEqual(await scripted(reference));
    await reference.close();
    await cortex.close();
  });

  it('answers identically when the storage returns rows in reverse order', async () => {
    // Cortex's `query` promises no order. A journal that took the engine's iteration order as its own
    // would pass the previous test on this stand-in and fail on the first real engine with a different
    // page layout — so the snapshot is sorted by the adapter, and this is what says so.
    const forward = await openCortex(new InMemoryCortexStorage());
    const reverse = await openCortex(new InMemoryCortexStorage({ reverse: true }));
    expect(await scripted(reverse)).toEqual(await scripted(forward));
    await forward.close();
    await reverse.close();
  });

  it('survives a reopen with the two infinite timestamps intact', async () => {
    const storage = new InMemoryCortexStorage();
    const first = await openCortex(storage);
    await first.putKnowledge(item());
    await first.close();

    const second = await openCortex(storage);
    const restored = await second.getKnowledge('k_1');
    expect(restored?.validUntil).toBe(Infinity);
    expect(restored?.systemUntil).toBe(Infinity);
    await second.close();
  });

  it('orders the snapshot by id, not by the order the rows were written', async () => {
    const storage = new InMemoryCortexStorage();
    const first = await openCortex(storage);
    // Written out of order on purpose: a snapshot that kept the engine's order would answer `k_z` first and
    // then compare unequal to itself on a host whose storage paginated differently.
    await first.putKnowledge(item({ statement: 'Zulu rule.', dedupeKey: 'z' }, 'k_z'));
    await first.putKnowledge(item({ statement: 'Alpha rule.', dedupeKey: 'a' }, 'k_a'));
    await first.close();

    const second = await openCortex(storage);
    expect((await second.listKnowledge()).map((row) => row.id)).toEqual(['k_a', 'k_z']);
    await second.close();
  });
});

describe('cortex journal: admission is cortex\'s decision', () => {
  it('withholds at load what the value gate would not admit, and only at load', async () => {
    const storage = new InMemoryCortexStorage();
    const writer = await EmbeddedMemory.open(new CortexJournal({ storage }));
    await writer.putKnowledge(item({}, 'k_strong'));
    await writer.putKnowledge(
      item(
        {
          trust: 0.1,
          evidence: { feedbackId: 'fb_weak', runId: 'run_weak', at: now, weight: 0.05 },
          dedupeKey: 'weak',
        },
        'k_weak',
      ),
    );
    // The session that wrote it serves what it wrote: the gate is read in `load()`, and a host opens a
    // memory per cycle rather than per request. Pinned as an assertion so the boundary is a decision
    // rather than a discovery — see the module note on what this journal does not do.
    expect((await writer.listKnowledge({ status: 'all' })).map((row) => row.id).sort()).toEqual([
      'k_strong',
      'k_weak',
    ]);
    await writer.close();

    const gated = await EmbeddedMemory.open(new CortexJournal({ storage }));
    expect((await gated.listKnowledge({ status: 'all' })).map((row) => row.id)).toEqual(['k_strong']);
    // The pack, not the listing: a quarantined rule is filtered by its status as well, so the weaker
    // claim "it is absent from the pack" would be true even if the gate did nothing. The assertion above
    // (`listKnowledge` after a reopen) is the one that isolates the gate; this one states the outcome a
    // host sees.
    expect(
      (await gated.search({ task: 'chart.recommend', text: 'bar chart two categories', namespace: 'acme' })).map(
        (hit) => hit.item.id,
      ),
    ).toEqual(['k_strong']);
    await gated.close();

    const open = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    expect((await open.listKnowledge({ status: 'all' })).map((row) => row.id).sort()).toEqual([
      'k_strong',
      'k_weak',
    ]);
    await open.close();
  });

  it('stops serving an item whose memory row the host removed from cortex', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    await memory.putKnowledge(item({}, 'k_1'));
    await memory.close();
    expect(await storage.get(CORTEX_MEMORY_TABLE, 'k_1')).toBeDefined();

    // The host's own eviction, contradiction pass or erasure: the memory row goes, the journal row stays.
    await storage.del(CORTEX_MEMORY_TABLE, 'k_1');
    const reopened = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    expect(await reopened.listKnowledge()).toEqual([]);
    await reopened.close();

    // Writing the item again re-admits it: the projection is the admission, not a one-way door.
    const again = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    await again.putKnowledge(item({}, 'k_1'));
    await again.close();
    const third = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    expect((await third.listKnowledge()).map((row) => row.id)).toEqual(['k_1']);
    await third.close();
  });

  it('carries the namespace, task, kind and status as tags, and the applied count as reads', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage }));
    const projected = item({}, 'k_1');
    await memory.putKnowledge(projected);
    await memory.close();

    const rows = await storage.query<{ tags: string[]; reads: number; value: number }>(
      CORTEX_MEMORY_TABLE,
      { tags: ['ns:acme', 'task:chart.recommend'] },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tags).toContain('kind:constraint');
    expect(rows[0]?.tags).toContain('status:active');
    expect(rows[0]?.tags).toContain('intent:trend');
    expect(rows[0]?.reads).toBe(projected.applied);
  });
});

describe('cortex journal: writes, transactions and lifecycle', () => {
  it('writes the item row and the memory row in one transaction, in that order', async () => {
    const storage = new InMemoryCortexStorage();
    const journal = new CortexJournal({ storage });
    await journal.writeKnowledge(item({}, 'k_1'));
    expect(storage.writes).toEqual([
      `put ${CORTEX_JOURNAL_TABLES.knowledge} k:k_1`,
      `put ${CORTEX_MEMORY_TABLE} k_1`,
    ]);
  });

  it('rolls the item row back when the memory row cannot be written', async () => {
    class RefusesMemories extends InMemoryCortexStorage {
      public override put(
        table: string,
        key: string,
        value: unknown,
        opts?: { tags?: string[] },
      ): Promise<void> {
        if (table === CORTEX_MEMORY_TABLE) return Promise.reject(new Error('cortex refused the write'));
        return super.put(table, key, value, opts);
      }
    }
    const storage = new RefusesMemories();
    const journal = new CortexJournal({ storage });
    await expect(journal.writeKnowledge(item({}, 'k_1'))).rejects.toThrow(/refused the write/);
    // Half a write is the failure mode this transaction exists for: an item row with no memory row would
    // be a rule microglia can serve and cortex has never heard of.
    expect(await storage.get(CORTEX_JOURNAL_TABLES.knowledge, 'k:k_1')).toBeUndefined();
    expect(await storage.get(CORTEX_MEMORY_TABLE, 'k_1')).toBeUndefined();
  });

  it('serialises concurrent writes in call order', async () => {
    const storage = new InMemoryCortexStorage();
    const journal = new CortexJournal({ storage });
    await Promise.all([
      journal.writeKnowledge(item({ statement: 'First rule.' }, 'k_1')),
      journal.writeKnowledge(item({ statement: 'Second rule.' }, 'k_2')),
    ]);
    expect(storage.writes).toEqual([
      `put ${CORTEX_JOURNAL_TABLES.knowledge} k:k_1`,
      `put ${CORTEX_MEMORY_TABLE} k_1`,
      `put ${CORTEX_JOURNAL_TABLES.knowledge} k:k_2`,
      `put ${CORTEX_MEMORY_TABLE} k_2`,
    ]);
  });

  it('prunes the rows and the memories an erasure took, and leaves the tombstone', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage }));
    await memory.putKnowledge(item({}, 'k_1'));
    await memory.forget({ ids: ['k_1'] }, defaultPolicy, now);
    await memory.close();

    expect(storage.tables.get(CORTEX_JOURNAL_TABLES.knowledge)?.size).toBe(0);
    expect(storage.tables.get(CORTEX_MEMORY_TABLE)?.size).toBe(0);
    expect(storage.tables.get(CORTEX_JOURNAL_TABLES.erasures)?.size).toBe(1);
  });

  it('erases an event and keeps the rule that cited it, rescored rather than dropped', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    await memory.appendEvent(event('fb_1'));
    await memory.appendEvent(event('fb_2', { at: now + 10, runId: 'run_2' }));
    // Two observations, so erasing one leaves a claim that is still supported — the case a rewrite has to
    // get right, and the one an erasure that dropped everything it touched would get wrong.
    await memory.putKnowledge({
      ...item({}, 'k_1'),
      evidence: [
        { feedbackId: 'fb_1', runId: 'run_1', at: now, weight: 0.9 },
        { feedbackId: 'fb_2', runId: 'run_2', at: now + 10, weight: 0.9 },
      ],
    });
    const report = await memory.forget({ ids: ['fb_1'], namespace: 'acme' }, defaultPolicy, now + 2);
    expect(report.events).toBe(1);
    expect(report.rescored).toBe(1);
    // The rule survives with the evidence that was not erased: an erasure removes a claim only when nothing
    // supports it any more, and a rewrite that dropped every item the selector touched would delete far more
    // than the user asked for.
    expect((await memory.listKnowledge()).map((row) => row.id)).toEqual(['k_1']);
    await memory.close();
    expect(storage.tables.get(CORTEX_JOURNAL_TABLES.events)?.size).toBe(1);
  });

  it('deletes the rows an erasure took, and only those', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    await memory.appendEvent(event('fb_1'));
    await memory.appendEvent(event('fb_2', { runId: 'run_2' }));
    await memory.putRun(run('run_1'));
    await memory.putRun({ ...run('run_2'), task: 'chart.explain' });
    await memory.putKnowledge(item({}, 'k_1'));
    await memory.putKnowledge(
      item(
        {
          statement: 'Another rule.',
          evidence: { feedbackId: 'fb_2', runId: 'run_2', at: now, weight: 0.9 },
          dedupeKey: 'k2',
        },
        'k_2',
      ),
    );

    // Ids rather than a task selector: `forget` matches `event.taskId` and `run.taskId`, and these fixtures
    // carry `task` alone, so an id is the only selector that names a row here. Stated because a test that
    // erased nothing would still pass every assertion about what survived.
    const report = await memory.forget(
      { ids: ['fb_1', 'run_1', 'k_1'], namespace: 'acme' },
      defaultPolicy,
      now + 3,
    );
    expect([report.events, report.runs, report.knowledge]).toEqual([1, 1, 1]);

    const surviving = await Promise.all([
      storage.query<{ id: string }>(CORTEX_JOURNAL_TABLES.events),
      storage.query<{ id: string }>(CORTEX_JOURNAL_TABLES.runs),
      storage.query<{ id: string }>(CORTEX_JOURNAL_TABLES.knowledge),
      storage.query<{ id: string }>(CORTEX_MEMORY_TABLE),
    ]);
    expect(surviving.map((rows) => rows.map((row) => row.id))).toEqual([
      ['fb_2'],
      ['run_2'],
      ['k_2'],
      ['k_2'],
    ]);
    await memory.close();
  });

  it('records a namespaced tombstone as well as a global one', async () => {
    const storage = new InMemoryCortexStorage();
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage }));
    await memory.putKnowledge(item({}, 'k_1'));
    await memory.forget({ ids: ['k_1'], namespace: 'acme' }, defaultPolicy, now);
    await memory.close();
    const rows = await storage.query<{ namespace?: string }>(CORTEX_JOURNAL_TABLES.erasures, {
      tags: ['ns:acme'],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.namespace).toBe('acme');
  });

  it('closes twice without running the queue twice', async () => {
    const storage = new InMemoryCortexStorage();
    const journal = new CortexJournal({ storage, closeStorage: true });
    await journal.close();
    await journal.close();
    expect(storage.closed).toBe(true);
  });

  it('leaves the storage open on close unless the caller owns it', async () => {
    const shared = new InMemoryCortexStorage();
    const borrowed = new CortexJournal({ storage: shared });
    await borrowed.writeKnowledge(item({}, 'k_1'));
    await borrowed.close();
    expect(shared.closed).toBe(false);

    const owned = new InMemoryCortexStorage();
    const journal = new CortexJournal({ storage: owned, closeStorage: true });
    await journal.close();
    expect(owned.closed).toBe(true);
  });

  it('refuses writes after close and reports the code a host can act on', async () => {
    const journal = new CortexJournal({ storage: new InMemoryCortexStorage() });
    await journal.close();
    await expect(journal.appendEvent(event('fb_1'))).rejects.toMatchObject({
      code: 'MG_E_NOT_OPEN',
    });
  });

  it('refuses a journal without a storage', () => {
    expect(() => new CortexJournal({ storage: undefined as never })).toThrow(MicrogliaError);
    expect(() => new CortexJournal({ storage: undefined as never })).toThrow(/requires a storage/);
  });

  it('refuses a snapshot written by another schema rather than reading around it', async () => {
    const storage = new InMemoryCortexStorage();
    await storage.put(
      CORTEX_JOURNAL_TABLES.knowledge,
      'k:k_1',
      { ...item({}, 'k_1'), schema: 'microglia.knowledge/2' },
      { tags: [] },
    );
    await storage.put(CORTEX_MEMORY_TABLE, 'k_1', { id: 'k_1', value: 1 }, { tags: [] });
    await expect(EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }))).rejects.toMatchObject({
      code: 'MG_E_SCHEMA_VERSION',
    });
  });
});

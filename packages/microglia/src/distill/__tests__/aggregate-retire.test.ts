/**
 * Retiring the aggregate claims a store already holds.
 *
 * Turning the screen on stops the next aggregate claim from being written; it does nothing to the ones
 * already there. That is the same asymmetry R297 found for the family key, and it has the same fix: the
 * switch travels with a pass over what exists. What is different is that this pass *withdraws* claims
 * rather than folding them — there is nothing to merge an aggregate into — so the items are retired with
 * a reason that names the screen, and a reader can still see what was withdrawn and why.
 */
import { describe, expect, it } from 'vitest';
import { defaultPolicy, fixedClock, mulberry32 } from '../../protocol/index.js';
import type { KnowledgeItem } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { distill } from '../index.js';
import { retireAggregateClaims } from '../migrate.js';

const at = 1_700_000_000_000;

async function memoryWith(statements: readonly string[]): Promise<EmbeddedMemory> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  const candidates = statements.map((statement, index) => ({
    namespace: 'acme',
    kind: 'constraint' as const,
    scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movie' },
    statement,
    evidence: {
      feedbackId: `fb_${String(index)}`,
      runId: `run_${String(index)}`,
      taskId: `q_${String(index)}`,
      at,
      weight: 0.9,
    },
    trust: 0.9,
    dedupeKey: `fb_${String(index)}`,
  }));
  for (const [index, candidate] of candidates.entries()) {
    await memory.appendEvent({
      schema: 'microglia.feedback/1',
      id: `fb_${String(index)}`,
      at,
      namespace: 'acme',
      sessionId: 's1',
      runId: `run_${String(index)}`,
      task: 'bird.answer',
      kind: 'outcome',
      actor: { type: 'user' },
      trust: 0.9,
      signal: { type: 'outcome', ok: false, code: 'E_WRONG' },
      provenance: { knowledgeIds: [] },
      redactions: 0,
    } as never);
  }
  await distill({
    memory,
    policy: defaultPolicy,
    clock: fixedClock(at + 1),
    random: mulberry32(3),
    interpreter: ({ event }) => candidates.filter((row) => row.evidence.feedbackId === event.id),
  });
  return memory;
}

const live = async (memory: EmbeddedMemory): Promise<readonly KnowledgeItem[]> =>
  memory.listKnowledge({ status: 'active' });

describe('retireAggregateClaims', () => {
  // Two the narrow marker catches, two it does not: one declarative claim, and one aggregate stated
  // with a word the marker deliberately misses. The partition is the point — a screen that took the
  // whole store would be a different, and much easier, thing to test.
  const mixed = [
    'Counting rows uses COUNT on the key column.',
    'Return only the identifier of the winner.',
    'Rank by max of the two scores.',
    'An average is taken over the molecule rows.',
  ];

  it('withdraws the aggregate claims and keeps the declarative ones', async () => {
    const memory = await memoryWith(mixed);
    expect((await live(memory)).length).toBe(4);

    const report = await retireAggregateClaims(memory, { now: at + 10 });
    expect(report).toMatchObject({ scanned: 4, live: 4, retired: 2, kept: 2, wrote: true });
    const kept = await live(memory);
    expect(kept.map((item) => item.statement).sort()).toEqual([
      'An average is taken over the molecule rows.',
      'Return only the identifier of the winner.',
    ]);
  });

  it('is idempotent: a second pass finds nothing to withdraw and writes nothing', async () => {
    const memory = await memoryWith(mixed);
    await retireAggregateClaims(memory, { now: at + 10 });
    const again = await retireAggregateClaims(memory, { now: at + 20 });
    expect(again).toMatchObject({ retired: 0, alreadyRetired: 2, kept: 2, wrote: false });
  });

  it('names the screen in the reason, so a withdrawal is auditable rather than anonymous', async () => {
    const memory = await memoryWith(mixed);
    await retireAggregateClaims(memory, { now: at + 10 });
    const all = await memory.listKnowledge({ status: 'all' });
    const retired = all.filter((item) => item.status === 'retired');
    expect(retired).toHaveLength(2);
    for (const item of retired) expect(item.statusReason).toBe('aggregate-screen');
  });

  it('reports what it would do and writes nothing on a dry run', async () => {
    const memory = await memoryWith(mixed);
    const report = await retireAggregateClaims(memory, { now: at + 10, dryRun: true });
    expect(report).toMatchObject({ retired: 2, kept: 2, wrote: false });
    expect((await live(memory)).length).toBe(4);
  });

  it('takes a predicate, so the wide marker can be measured without a second implementation', async () => {
    const memory = await memoryWith(mixed);
    const report = await retireAggregateClaims(memory, {
      now: at + 10,
      matches: (statement) => /average/i.test(statement),
    });
    expect(report).toMatchObject({ retired: 1, kept: 3 });
  });

  it('folds one namespace and leaves the others alone', async () => {
    const memory = await memoryWith(mixed);
    const report = await retireAggregateClaims(memory, { now: at + 10, namespace: 'other' });
    expect(report).toMatchObject({ scanned: 0, retired: 0, kept: 0, wrote: false });
    expect((await live(memory)).length).toBe(4);
  });
});

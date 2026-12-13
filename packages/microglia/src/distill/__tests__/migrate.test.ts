/**
 * The migration: a store written one-wording-per-item, folded to one-item-per-claim.
 *
 * R297 deferred the write-path switch because it changes what a store *contains*. That is exactly why
 * the migration has to exist before the switch ships: an upgraded host inherits a store of paraphrases,
 * and the family key would only stop the next one from being added.
 */
import { describe, expect, it } from 'vitest';
import { defaultPolicy, fixedClock, mulberry32, type DistillCandidate } from '../../protocol/index.js';
import type { FeedbackEvent, KnowledgeItem } from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { collapseToFamilies, distill } from '../index.js';

const at = 1_700_000_000_000;

function event(id: string): FeedbackEvent {
  return {
    schema: 'microglia.feedback/1',
    id,
    at,
    namespace: 'acme',
    sessionId: 's1',
    runId: `run_${id}`,
    task: 'bird.answer',
    kind: 'outcome',
    actor: { type: 'user' },
    trust: 0.9,
    signal: { type: 'outcome', ok: true, code: 'E_OK' },
    provenance: { knowledgeIds: [] },
    redactions: 0,
  };
}

function candidate(id: string, statement: string, weight = 0.9): DistillCandidate {
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movie' },
    statement,
    evidence: { feedbackId: id, runId: `run_${id}`, taskId: `q_${id}`, at, weight },
    trust: 0.9,
    dedupeKey: id,
  };
}

/** A store written by the pre-R298 path: one item per wording, all of one claim. */
async function legacyStore(claims: readonly DistillCandidate[]): Promise<EmbeddedMemory> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  const byEvent = new Map(claims.map((claim) => [claim.evidence.feedbackId, claim]));
  for (const claim of claims) await memory.appendEvent(event(claim.evidence.feedbackId));
  await distill({
    memory,
    policy: defaultPolicy,
    clock: fixedClock(at),
    random: mulberry32(11),
    identity: 'statement',
    interpreter: ({ event: incoming }) => {
      const claim = byEvent.get(incoming.id);
      return claim === undefined ? [] : [claim];
    },
  });
  return memory;
}

function byStatement(items: readonly KnowledgeItem[], statement: string): KnowledgeItem {
  const found = items.find((item) => item.statement === statement);
  if (found === undefined) throw new Error(`no item stating ${statement}`);
  return found;
}

describe('folding a store to families', () => {
  it('leaves one item per claim, carrying every observation and one statement', async () => {
    const memory = await legacyStore([
      candidate('fb_1', 'count distinct movie ids', 0.9),
      candidate('fb_2', 'for movie counts use COUNT(DISTINCT movieid)', 0.4),
      candidate('fb_3', 'count rows of the movie table', 0.1),
    ]);
    expect(await memory.listKnowledge({ status: 'all' })).toHaveLength(3);

    const report = await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 100 });
    // Two of the three are one claim; "count rows of the movie table" shares the key and not the claim,
    // which is the guard doing the job the key cannot.
    expect(report).toMatchObject({ scanned: 3, families: 2, collapsed: 1, retired: 1, dropped: 1 });

    const live = (await memory.listKnowledge({ status: 'all' })).filter(
      (item) => item.status !== 'retired',
    );
    expect(live).toHaveLength(2);
    const survivor = byStatement(live, 'count distinct movie ids');
    // The wording carried by the most evidence, which is the rule the offline induction uses.
    expect(survivor.support).toBeCloseTo(1.3, 6);
    expect(survivor.evidence.map((row) => row.feedbackId)).toEqual(['fb_1', 'fb_2']);
    expect(live.some((item) => item.statement === 'count rows of the movie table')).toBe(true);

    const retired = await memory.listKnowledge({ status: 'retired' });
    expect(retired).toHaveLength(1);
    expect(retired[0]?.statusReason).toBe(`family-collapse:${survivor.id}`);
    expect(retired[0]?.systemUntil).toBe(at + 100);
  });

  it('is idempotent: a second run finds nothing to fold and rewrites nothing', async () => {
    const memory = await legacyStore([
      candidate('fb_1', 'count distinct movie ids'),
      candidate('fb_2', 'for movie counts use COUNT(DISTINCT movieid)'),
    ]);
    await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 100 });
    const before = await memory.listKnowledge({ status: 'all' });

    const second = await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 200 });
    expect(second).toMatchObject({ scanned: 2, families: 1, collapsed: 0, retired: 0, dropped: 0 });
    expect(await memory.listKnowledge({ status: 'all' })).toEqual(before);
  });

  it('does not resurrect what was already retired', async () => {
    const memory = await legacyStore([
      candidate('fb_1', 'count distinct movie ids'),
      candidate('fb_2', 'for movie counts use COUNT(DISTINCT movieid)'),
    ]);
    const stored = await memory.listKnowledge({ status: 'all' });
    const second = byStatement(stored, 'for movie counts use COUNT(DISTINCT movieid)');
    await memory.putKnowledge({
      ...second,
      status: 'retired',
      statusReason: 'manual',
      systemUntil: at,
      updatedAt: at,
    });

    const report = await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 100 });
    // One live item and one retired twin: there is nothing to merge, and the retired row stays a
    // record of what was withdrawn rather than being folded back into service.
    expect(report).toMatchObject({ families: 1, collapsed: 0, alreadyRetired: 1 });
    const all = await memory.listKnowledge({ status: 'all' });
    expect(all.filter((item) => item.status !== 'retired')).toHaveLength(1);
    expect(all.find((item) => item.statement === 'for movie counts use COUNT(DISTINCT movieid)')?.status).toBe(
      'retired',
    );
  });

  it('keeps a dry run free of writes', async () => {
    const memory = await legacyStore([
      candidate('fb_1', 'count distinct movie ids'),
      candidate('fb_2', 'for movie counts use COUNT(DISTINCT movieid)'),
    ]);
    const before = await memory.listKnowledge({ status: 'all' });
    const report = await collapseToFamilies(memory, {
      policy: defaultPolicy,
      now: at + 100,
      dryRun: true,
    });
    expect(report).toMatchObject({ collapsed: 1, retired: 1, wrote: false });
    expect(await memory.listKnowledge({ status: 'all' })).toEqual(before);
  });

  it('counts twins that disagree about the condition, and never folds ones that disagree about payload', async () => {
    const memory = await legacyStore([
      candidate('fb_1', 'count distinct movie ids'),
      candidate('fb_2', 'for movie counts use COUNT(DISTINCT movieid)'),
    ]);
    const stored = await memory.listKnowledge({ status: 'all' });
    const first = byStatement(stored, 'count distinct movie ids');
    const second = byStatement(stored, 'for movie counts use COUNT(DISTINCT movieid)');
    await memory.putKnowledge({ ...first, payload: { sql: 'SELECT 1' }, when: 'for movie ids' });
    await memory.putKnowledge({ ...second, payload: { sql: 'SELECT 2' }, when: 'for movie counts' });

    const report = await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 100 });
    // The payloads differ, so the pair is two rules rather than two wordings and the pass refuses it:
    // both stay live, each with its own payload and its own condition.
    expect(report.collapsed).toBe(0);
    expect(report.whenConflicts).toBe(0);
    const live = (await memory.listKnowledge({ status: 'all' })).filter(
      (item) => item.status !== 'retired',
    );
    expect(live).toHaveLength(2);
    expect(live.find((item) => item.payload !== undefined && (item.payload as { sql: string }).sql === 'SELECT 1')?.when).toBe(
      'for movie ids',
    );
  });

  it('re-scores the survivor, so three wordings of one claim can corroborate it', async () => {
    // Prose-tier evidence needs two tasks; three wordings are three tasks, which is the corroboration
    // the old unit made impossible to reach.
    const memory = await EmbeddedMemory.open(new MemoryJournal());
    const byEvent = new Map<string, DistillCandidate>();
    const statements = [
      'prefer net revenue for revenue questions',
      'for revenue questions prefer revenue net of tax',
      'prefer net revenue, never gross revenue, for revenue questions',
    ];
    for (const [index, statement] of statements.entries()) {
      const id = `fb_${index}`;
      await memory.appendEvent(event(id));
      byEvent.set(id, {
        ...candidate(id, statement),
        tier: 'user-text',
        scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_fin' },
      });
    }
    await distill({
      memory,
      policy: defaultPolicy,
      clock: fixedClock(at),
      random: mulberry32(3),
      identity: 'statement',
      interpreter: ({ event: incoming }) => {
        const claim = byEvent.get(incoming.id);
        return claim === undefined ? [] : [claim];
      },
    });
    expect(
      (await memory.listKnowledge({ status: 'all' })).every((item) => item.status === 'candidate'),
    ).toBe(true);

    await collapseToFamilies(memory, { policy: defaultPolicy, now: at + 100 });
    const live = (await memory.listKnowledge({ status: 'all' })).filter(
      (item) => item.status !== 'retired',
    );
    expect(live).toHaveLength(1);
    expect(live[0]?.status).toBe('active');
    expect(live[0]?.statusReason).toBe('confidence-cleared');
  });
});

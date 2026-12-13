/**
 * The write-side screen for aggregate claims.
 *
 * R294 partitioned 8,534 recorded BIRD questions by whether their pack carried an aggregate claim.
 * The aggregate half read −2.77pp on dev and −1.85pp on train; the rest read −0.23 and −0.34. These
 * tests pin the predicate the reading used, the refusal it now drives, and the two ways the screen is
 * not allowed to behave: reading the `when` clause, and being on when the host did not ask for it.
 */
import { describe, expect, it } from 'vitest';
import {
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type FeedbackEvent,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { distill, type DistillOptions } from '../index.js';
import { AGGREGATE_MARKER, isAggregateClaim } from '../aggregate.js';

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
    signal: { type: 'outcome', ok: false, code: 'E_WRONG' },
    provenance: { knowledgeIds: [] },
    redactions: 0,
  };
}

function candidate(
  id: string,
  statement: string,
  overrides: Partial<DistillCandidate> = {},
): DistillCandidate {
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_movie' },
    statement,
    evidence: { feedbackId: id, runId: `run_${id}`, taskId: `q_${id}`, at, weight: 0.9 },
    trust: 0.9,
    dedupeKey: id,
    ...overrides,
  };
}

async function run(
  claims: readonly (readonly DistillCandidate[])[],
  overrides: Partial<DistillOptions> = {},
): Promise<{ memory: EmbeddedMemory; report: Awaited<ReturnType<typeof distill>> }> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  for (const group of claims) {
    const first = group[0] as DistillCandidate;
    await memory.appendEvent(event(first.evidence.feedbackId));
  }
  const byEvent = new Map<string, readonly DistillCandidate[]>();
  for (const group of claims) {
    byEvent.set((group[0] as DistillCandidate).evidence.feedbackId, group);
  }
  const report = await distill({
    memory,
    policy: defaultPolicy,
    clock: fixedClock(at + 1),
    random: mulberry32(7),
    interpreter: ({ event: incoming }) => byEvent.get(incoming.id) ?? [],
    ...overrides,
  });
  return { memory, report };
}

describe('the marker is the one R294 partitioned with', () => {
  it('is the four aggregate words as whole words', () => {
    expect(AGGREGATE_MARKER.source).toBe('\\b(count|sum|avg|min|max)\\b');
  });

  it.each([
    ['a count claim', 'Counting rows that satisfy a filter uses COUNT on the key column.'],
    ['a sum claim', 'The total is the sum over line items rather than over orders.'],
    ['a min claim', 'Use min over the two dates.'],
    ['a max claim', 'Rank by max of the two scores.'],
    ['upper case', 'Use COUNT(DISTINCT id).'],
  ])('matches %s', (_label, statement) => {
    expect(isAggregateClaim(statement)).toBe(true);
  });

  it.each([
    ['the noun "maximum", which the narrow marker deliberately misses', 'Return the entity with the maximum value.'],
    ['the noun "average", the widest false negative the marker has', 'An average is taken over the molecule rows.'],
    ['a ratio, which is an aggregate stated as a division', 'The ratio is computed from two counts.'],
    ['a discount, which contains "count" and is not a count', 'A discount applies to the second order.'],
    ['a statement with no aggregate word', 'Return only the identifier of the winner.'],
    ['an empty statement', ''],
  ])('does not match %s', (_label, statement) => {
    expect(isAggregateClaim(statement)).toBe(false);
  });
});

describe('the screen is off until a host asks for it', () => {
  const aggregate = [candidate('fb_1', 'Counting rows uses COUNT on the key column.')];

  it('stores an aggregate claim by default, because the reading is observational', async () => {
    const { memory, report } = await run([aggregate]);
    expect(await memory.listKnowledge({ status: 'all' })).toHaveLength(1);
    expect(report.rejectedAggregate).toBe(0);
  });

  it('refuses it when asked, and counts the refusal apart from the other screens', async () => {
    const { memory, report } = await run([aggregate], { rejectAggregates: true });
    expect(await memory.listKnowledge({ status: 'all' })).toHaveLength(0);
    expect(report.rejectedAggregate).toBe(1);
    expect(report.rejectedUnsafe).toBe(0);
    expect(report.rejectedBorrowed).toBe(0);
    expect(report.created).toBe(0);
  });

  it('keeps the declarative claim in the same batch, so the screen partitions rather than drops', async () => {
    const { memory, report } = await run(
      [aggregate, [candidate('fb_2', 'Return only the identifier of the winner.')]],
      { rejectAggregates: true },
    );
    const kept = await memory.listKnowledge({ status: 'all' });
    expect(kept).toHaveLength(1);
    expect(kept[0]?.statement).toBe('Return only the identifier of the winner.');
    expect(report.created).toBe(1);
    expect(report.rejectedAggregate).toBe(1);
  });

  it('reads the statement, not the condition: a `when` that mentions a count is a scope', async () => {
    const { memory, report } = await run(
      [[candidate('fb_3', 'Return only the identifier of the winner.', { when: 'the question asks for a count' })]],
      { rejectAggregates: true },
    );
    expect(await memory.listKnowledge({ status: 'all' })).toHaveLength(1);
    expect(report.rejectedAggregate).toBe(0);
  });
});

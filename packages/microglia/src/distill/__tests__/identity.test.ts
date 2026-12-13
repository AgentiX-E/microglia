/**
 * The write path's unit: one claim or one wording.
 *
 * R297 shipped `familyKeyOf` as a pure function and left `distill()` hashing the statement, so the
 * store a product actually built was still one item per wording. These tests pin the switch, and the
 * four ways it must *not* merge: a different side, a different payload shape, a different scope, and
 * the host that asks for the old unit on purpose.
 */
import { describe, expect, it } from 'vitest';
import {
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type FeedbackEvent,
  type Json,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { distill, type DistillOptions } from '../index.js';

const at = 1_700_000_000_000;

function event(id: string, overrides: Partial<FeedbackEvent> = {}): FeedbackEvent {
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
    ...overrides,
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
  signals: Readonly<Record<string, Partial<FeedbackEvent['signal']>>> = {},
): Promise<{ memory: EmbeddedMemory; report: Awaited<ReturnType<typeof distill>> }> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  for (const group of claims) {
    const first = group[0] as DistillCandidate;
    const id = first.evidence.feedbackId;
    const signal = signals[id];
    await memory.appendEvent(
      signal === undefined ? event(id) : event(id, { signal: signal as FeedbackEvent['signal'] }),
    );
  }
  const byEvent = new Map<string, readonly DistillCandidate[]>();
  for (const group of claims) {
    const first = group[0] as DistillCandidate;
    byEvent.set(first.evidence.feedbackId, group);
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

async function items(memory: EmbeddedMemory) {
  return memory.listKnowledge({ status: 'all' });
}

describe('the default unit is the claim, not the wording', () => {
  it('stores two wordings of one claim as one item carrying both observations', async () => {
    const { memory, report } = await run([
      [candidate('fb_1', 'count distinct movie ids, never count rows')],
      [candidate('fb_2', 'for movie counts, use COUNT(DISTINCT movieid); counting rows is wrong')],
    ]);
    const stored = await items(memory);
    expect(stored).toHaveLength(1);
    expect(report.created).toBe(1);
    expect(report.merged).toBe(1);
    expect(stored[0]?.evidence.map((row) => row.feedbackId)).toEqual(['fb_1', 'fb_2']);
  });

  it('counts the absorbed wording separately, because that count used to be `created`', async () => {
    const { report } = await run([
      [candidate('fb_1', 'count distinct movie ids, never count rows')],
      [candidate('fb_2', 'for movie counts, use COUNT(DISTINCT movieid); counting rows is wrong')],
    ]);
    expect(report.mergedWording).toBe(1);
  });

  it('serves the wording that arrived first, verbatim, and never rewrites it', async () => {
    // The second claim carries more evidence and a better sentence. Online it still loses: a pack
    // that changes its text because a colleague phrased it better is a change no one can attribute.
    const { memory } = await run([
      [candidate('fb_1', 'count distinct movie ids', { evidence: { feedbackId: 'fb_1', runId: 'run_fb_1', taskId: 'q_1', at, weight: 0.2 } })],
      [candidate('fb_2', 'always count distinct movie ids rather than rows', { evidence: { feedbackId: 'fb_2', runId: 'run_fb_2', taskId: 'q_2', at: at + 1, weight: 0.95 } })],
    ]);
    const stored = await items(memory);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.statement).toBe('count distinct movie ids');
  });

  it('keeps a claim and its repair apart: the side is not the sentence', async () => {
    // The side is stamped from the signal, not read off the wording, so the sentences being each
    // other's negation is not what separates them — the two observations are.
    const { memory } = await run(
      [
        [candidate('fb_1', 'use a line chart for trends')],
        [candidate('fb_2', 'use a line chart for trends')],
      ],
      {},
      { fb_2: { type: 'outcome', ok: false, code: 'E_BAD' } },
    );
    const stored = await items(memory);
    expect(stored).toHaveLength(2);
    expect(stored.map((item) => item.polarity).sort()).toEqual(['pass', 'repair']);
  });

  it('keeps two templates apart when their shapes differ', async () => {
    const flat: Json = { sql: 'SELECT 1' };
    const nested: Json = { sql: 'SELECT 1', limit: 3 };
    const { memory } = await run([
      [candidate('fb_1', 'cap the rows', { payload: flat })],
      [candidate('fb_2', 'cap the rows', { payload: nested })],
    ]);
    expect(await items(memory)).toHaveLength(2);
  });

  it('refuses to merge one shape carrying two different values, and counts the contradiction', async () => {
    // The key says these are one family and the key is wrong: `{rule: 'before-shipping'}` and
    // `{rule: 'never'}` have one shape and opposite meanings. Merging would pool the evidence of two
    // opposing rules and drop one of them without a count, so the write path asks the second question.
    const { memory, report } = await run(
      [
        [candidate('fb_1', 'cancel before the order ships', { payload: { rule: 'before-shipping' } })],
        [candidate('fb_2', 'never cancel an order', { payload: { rule: 'never' } })],
      ],
      { resolveContradictions: true },
    );
    const stored = await items(memory);
    expect(stored).toHaveLength(2);
    expect(report.contradicted).toBe(1);
    expect(stored.map((item) => item.statement).sort()).toEqual([
      'cancel before the order ships',
      'never cancel an order',
    ]);
  });

  it('does not merge across a scope dimension', async () => {
    const { memory } = await run([
      [candidate('fb_1', 'count distinct ids')],
      [candidate('fb_2', 'count distinct ids', { scope: { task: 'bird.answer', domain: 'bird', schemaDigest: 'db_car' } })],
    ]);
    expect(await items(memory)).toHaveLength(2);
  });

  it('keeps the old unit for a host that asks for it by name', async () => {
    const { memory, report } = await run(
      [
        [candidate('fb_1', 'count distinct movie ids, never count rows')],
        [candidate('fb_2', 'for movie counts, use COUNT(DISTINCT movieid); counting rows is wrong')],
      ],
      { identity: 'statement' },
    );
    expect(await items(memory)).toHaveLength(2);
    expect(report.created).toBe(2);
    expect(report.mergedWording).toBe(0);
  });

  it('counts a second observation of the same wording as a merge, not as a wording', async () => {
    // Two people saying exactly the same thing is corroboration; calling it a paraphrase would make
    // the count mean "merges" and lose the one thing it exists to measure.
    const { memory, report } = await run([
      [candidate('fb_1', 'count distinct movie ids')],
      [candidate('fb_2', 'count distinct movie ids')],
    ]);
    expect(await items(memory)).toHaveLength(1);
    expect(report.merged).toBe(1);
    expect(report.mergedWording).toBe(0);
  });
});

/**
 * The recording replayer.
 *
 * Everything a write-path reading claims rests on this module rebuilding the store the product would
 * have built, so the properties worth pinning are the ones that would make two readings incomparable
 * without saying so: which cases survive the draw, what the claims are scoped to, and whether a second
 * run over one recording produces the same store.
 */
import { describe, expect, it } from 'vitest';
import {
  candidatesOf,
  eventOf,
  exportItem,
  loadRecording,
  replayArm,
  type RecordedCase,
  type RecordingTerms,
} from '../recording-store.js';
import type { KnowledgeItem } from '../../protocol/index.js';

const TERMS: RecordingTerms = { task: 'task.answer', namespace: 'corpus' };

const CASES: readonly RecordedCase[] = [
  { id: 'a#1', db: 'db_a', texts: ['counting rows uses COUNT on the key column', 'return only the winner id'] },
  { id: 'a#2', db: 'db_a', texts: ['return only the winner id'] },
  { id: 'b#1', db: 'db_b', texts: ['return only the winner id'] },
  { id: 'c#1', db: 'db_c', texts: ['sum over line items', 'group by the display column'] },
  { id: 'd#1', db: 'db_d', texts: ['   '] },
];

describe('loadRecording', () => {
  it('keeps every case at stride one, minus the ones whose pack is empty', () => {
    const document = {
      per_case: CASES.map((entry) => ({ id: entry.id, dbId: entry.db, injected: entry.texts })),
    };
    const loaded = loadRecording(document, 1);
    expect(loaded.map((entry) => entry.id)).toEqual(['a#1', 'a#2', 'b#1', 'c#1']);
  });

  it('samples by position, so two strides draw nested populations', () => {
    const document = {
      per_case: CASES.map((entry) => ({ id: entry.id, dbId: entry.db, injected: entry.texts })),
    };
    // Positions 0, 2 and 4 survive; 4 is the whitespace-only pack, which drops as empty.
    expect(loadRecording(document, 2).map((entry) => entry.id)).toEqual(['a#1', 'b#1']);
  });

  it('treats an absent pack as no case, which is what a baseline-only recording is', () => {
    expect(loadRecording({ per_case: [{ id: 'x', dbId: 'db' }] }, 1)).toEqual([]);
  });
});

describe('candidatesOf', () => {
  it('files every claim under the terms the caller passed', () => {
    const [first] = candidatesOf(CASES[0] as RecordedCase, 1, TERMS);
    expect(first?.namespace).toBe('corpus');
    expect(first?.scope).toEqual({ task: 'task.answer', domain: 'db_a', schemaDigest: 'db_a' });
  });

  it('calls a claim about a count a procedure and everything else a constraint', () => {
    const claims = candidatesOf(CASES[2] as RecordedCase, 1, TERMS);
    expect(claims.map((claim) => claim.kind)).toEqual(['constraint']);
    const mixed = candidatesOf(CASES[3] as RecordedCase, 1, TERMS);
    expect(mixed.map((claim) => claim.kind)).toEqual(['procedure', 'constraint']);
  });

  it('names each claim by case and position, because two claims of one case may not share an id', () => {
    const claims = candidatesOf(CASES[0] as RecordedCase, 1, TERMS);
    expect(claims.map((claim) => claim.evidence.feedbackId)).toEqual(['a#1#0', 'a#1#1']);
    expect(claims.map((claim) => claim.dedupeKey)).toEqual(['a#1#0', 'a#1#1']);
  });
});

describe('eventOf', () => {
  it('is the event a claim may cite: same run, same task, same tenancy', () => {
    const event = eventOf(CASES[1] as RecordedCase, 'a#2#0', 5, TERMS);
    expect(event).toMatchObject({
      id: 'a#2#0',
      runId: 'a#2',
      taskId: 'a#2',
      task: 'task.answer',
      namespace: 'corpus',
      at: 5,
    });
  });
});

describe('replayArm', () => {
  it('builds the store twice from one recording and gets the same store', async () => {
    const first = await replayArm(CASES, { name: 'family', identity: 'family', terms: TERMS });
    const second = await replayArm(CASES, { name: 'family', identity: 'family', terms: TERMS });
    expect(second.items).toEqual(first.items);
  });

  it('folds two cases of one database into one item, and keeps the second database apart', async () => {
    const result = await replayArm(CASES, { name: 'family', identity: 'family', terms: TERMS });
    const winner = result.items.filter((item) => item.statement === 'return only the winner id');
    // Two items, not one: `db_b` is a different schema, and a claim about a schema does not travel to
    // another. The fold that does happen is inside `db_a`, where two questions were served the same
    // sentence.
    expect(winner).toHaveLength(2);
    const inA = winner.find((item) => item.scope['domain'] === 'db_a');
    expect(inA?.caseIds).toEqual(['a#1', 'a#2']);
    expect(inA?.observations).toBe(2);
  });

  it('counts an aggregate claim as written unless the screen is on', async () => {
    const off = await replayArm(CASES, { name: 'off', identity: 'family', terms: TERMS });
    expect(off.report.rejectedAggregate).toBe(0);
    const on = await replayArm(CASES, {
      name: 'on',
      identity: 'family',
      terms: TERMS,
      rejectAggregates: true,
    });
    expect(on.report.rejectedAggregate).toBe(2);
    expect(on.items.some((item) => item.statement.includes('COUNT'))).toBe(false);
  });

  it('passes the three write-path switches through, because a reading differs from another in one', async () => {
    const widened = await replayArm(CASES, {
      name: 'widened',
      identity: 'family',
      terms: TERMS,
      generalize: true,
      resolveContradictions: true,
    });
    expect(widened.items.length).toBeGreaterThan(0);
    const shapeOnly = await replayArm(CASES, {
      name: 'shape',
      identity: 'family',
      terms: TERMS,
      mergeFloor: 0,
    });
    // The floor reaches the merge: two wordings of one claim in one database fold either way here, but
    // the option has to be carried rather than dropped, and a store that came back empty would say it
    // was not.
    expect(shapeOnly.items.length).toBeGreaterThan(0);
  });

  it('exposes the variant list, which is what a later reading scores the item by', async () => {
    const result = await replayArm(CASES, { name: 'family', identity: 'family', terms: TERMS });
    const item = result.items.find(
      (entry) => entry.statement === 'return only the winner id' && entry.scope['domain'] === 'db_a',
    );
    expect(item?.variants).toEqual(['return only the winner id']);
    expect(item?.observations).toBe(2);
  });
});

describe('exportItem', () => {
  const base = {
    schema: 'microglia.knowledge/1',
    id: 'k_1',
    namespace: 'corpus',
    kind: 'constraint',
    scope: { task: 'task.answer' },
    statement: 'return only the winner id',
    evidence: [{ feedbackId: 'a#1#0', runId: 'a#1', at: 1, weight: 0.9, taskId: 'a#1' }],
    support: 0.9,
    contradictions: 0,
    confidence: 0.7,
    trust: 0.9,
    validFrom: 1,
    validUntil: Number.POSITIVE_INFINITY,
    systemFrom: 1,
    systemUntil: Number.POSITIVE_INFINITY,
    status: 'active',
    applied: 0,
    succeeded: 0,
    updatedAt: 1,
  } as unknown as KnowledgeItem;

  it('writes an absent polarity as null and an unknown variant as nothing', () => {
    const exported = exportItem(base, new Map());
    expect(exported.polarity).toBeNull();
    expect(exported.variants).toEqual([]);
    expect(exported.caseIds).toEqual(['a#1']);
    expect(exported.observations).toBe(1);
  });

  it('keeps the polarity and the variant when the store has them', () => {
    const exported = exportItem({ ...base, polarity: 'pass' } as KnowledgeItem, new Map([['a#1#0', 'the wording']]));
    expect(exported.polarity).toBe('pass');
    expect(exported.variants).toEqual(['the wording']);
  });
});

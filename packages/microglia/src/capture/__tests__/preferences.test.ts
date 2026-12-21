/**
 * Opt-in evaluator intake: preference signals become normalised mining-pool pairs in the event's
 * provenance metadata, readable back by program id, without touching knowledge or credit.
 */
import { describe, expect, it } from 'vitest';
import {
  PREFERENCE_PAIR_SCHEMA,
  fixedClock,
  mulberry32,
  type FeedbackEvent,
  type FeedbackSignal,
  type Json,
  type JsonObject,
  type RunRecord,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import {
  EVALUATOR_INTAKE_KEY,
  buildIntakePair,
  creditOf,
  openMicroglia,
  preferencePairsOf,
  withEvaluatorIntake,
  type EvaluatorIntakeOptions,
} from '../index.js';

const AT = 1_700_000_000_000;
type PreferenceSignal = Extract<FeedbackSignal, { type: 'preference' }>;

const run = { task: 'chart.recommend', id: 'run-1' } as unknown as RunRecord;

function preference(overrides: Partial<PreferenceSignal> = {}): PreferenceSignal {
  return {
    type: 'preference',
    chosenRunId: 'run-a',
    rejectedRunId: 'run-b',
    criterion: 'accuracy',
    ...overrides,
  };
}

function eventOf(
  signal: FeedbackSignal,
  metadata?: JsonObject,
): FeedbackEvent {
  return {
    schema: 'microglia.feedback/1',
    id: 'fb-1',
    at: AT,
    namespace: 'acme',
    sessionId: 'session-1',
    runId: 'run-1',
    task: 'chart.recommend',
    kind: signal.type,
    actor: { type: 'user' },
    trust: 0.8,
    signal,
    provenance: metadata === undefined ? {} : { metadata },
    redactions: 0,
  } as unknown as FeedbackEvent;
}

function intakeMetadata(
  programId: string,
  pair: unknown,
): JsonObject {
  return {
    [EVALUATOR_INTAKE_KEY]: { programId, pair: pair as Json },
  };
}

describe('buildIntakePair', () => {
  it('normalises a preference signal into a deterministic pair', () => {
    const options: EvaluatorIntakeOptions = { programId: 'prog-1' };
    const pair = buildIntakePair(run, preference(), options);
    expect(pair).toMatchObject({
      schema: PREFERENCE_PAIR_SCHEMA,
      task: 'chart.recommend',
      a: 'run-a',
      b: 'run-b',
      outcome: 'a',
      criterion: 'accuracy',
    });
    expect(pair.pairId).toBe(
      buildIntakePair(run, preference(), { programId: 'another' }).pairId,
    );
  });

  it('omits an absent criterion and lets criterionOf override or clear it', () => {
    const noCriterion = buildIntakePair(run, preference({ criterion: undefined }), {
      programId: 'prog-1',
    });
    expect('criterion' in noCriterion).toBe(false);

    const seen: PreferenceSignal[] = [];
    const overridden = buildIntakePair(run, preference(), {
      programId: 'prog-1',
      criterionOf: (signal) => {
        seen.push(signal);
        return 'override';
      },
    });
    expect(overridden.criterion).toBe('override');
    expect(seen).toEqual([preference()]);

    const cleared = buildIntakePair(run, preference(), {
      programId: 'prog-1',
      criterionOf: () => undefined,
    });
    expect('criterion' in cleared).toBe(false);
  });

  it('refuses an empty program id and an invalid pair', () => {
    expect(() => buildIntakePair(run, preference(), { programId: '' })).toThrow(
      /evaluatorIntake\.programId must be a non-empty string/,
    );
    expect(() => buildIntakePair(run, preference(), { programId: '   ' })).toThrow(
      /evaluatorIntake\.programId/,
    );
    expect(() =>
      buildIntakePair(run, preference(), { programId: 9 as unknown as string }),
    ).toThrow(/evaluatorIntake\.programId/);
    expect(() =>
      buildIntakePair(run, preference({ chosenRunId: 'same', rejectedRunId: 'same' }), {
        programId: 'prog-1',
      }),
    ).toThrow(/two distinct candidates/);
  });
});

describe('withEvaluatorIntake', () => {
  it('returns non-preference events unchanged and validates the program id first', () => {
    const rating = eventOf({ type: 'rating', value: 'up', reasons: [] });
    expect(withEvaluatorIntake(rating, run, { programId: 'prog-1' })).toBe(rating);
    expect(() => withEvaluatorIntake(rating, run, { programId: '' })).toThrow(
      /evaluatorIntake\.programId/,
    );
  });

  it('attaches the pair to copied provenance metadata without mutating the event', () => {
    const original = eventOf(preference());
    const result = withEvaluatorIntake(original, run, { programId: 'prog-1' });
    expect(result).not.toBe(original);
    expect(original.provenance.metadata).toBeUndefined();
    const stored = result.provenance.metadata?.[EVALUATOR_INTAKE_KEY] as
      | { programId: string; pair: Json }
      | undefined;
    expect(stored?.programId).toBe('prog-1');
    expect(stored?.pair).toMatchObject({
      schema: PREFERENCE_PAIR_SCHEMA,
      task: 'chart.recommend',
      a: 'run-a',
      b: 'run-b',
      outcome: 'a',
      criterion: 'accuracy',
    });
    expect(result.schema).toBe(original.schema);
    expect(result.signal).toEqual(original.signal);
  });

  it('keeps existing provenance metadata keys', () => {
    const original = eventOf(preference(), { traceId: 't-1', attempt: 2 });
    const result = withEvaluatorIntake(original, run, { programId: 'prog-1' });
    expect(result.provenance.metadata?.traceId).toBe('t-1');
    expect(result.provenance.metadata?.attempt).toBe(2);
    expect(result.provenance.metadata?.[EVALUATOR_INTAKE_KEY]).toBeDefined();
    expect(original.provenance.metadata?.[EVALUATOR_INTAKE_KEY]).toBeUndefined();
  });
});

describe('preferencePairsOf', () => {
  it('reads pairs for one program in event order and skips malformed records', () => {
    const pair = buildIntakePair(run, preference(), { programId: 'prog-1' });
    const other = buildIntakePair(
      run,
      preference({ chosenRunId: 'run-c', rejectedRunId: 'run-d', criterion: 'style' }),
      { programId: 'prog-1' },
    );
    const duplicateWithOtherOutcome = {
      ...pair,
      outcome: 'b',
    } as unknown as unknown;
    const events: FeedbackEvent[] = [
      eventOf(preference()),
      eventOf(preference(), { [EVALUATOR_INTAKE_KEY]: null }),
      eventOf(preference(), { [EVALUATOR_INTAKE_KEY]: 'bad' }),
      eventOf(preference(), { [EVALUATOR_INTAKE_KEY]: [] }),
      eventOf(preference(), intakeMetadata('other', pair)),
      eventOf(preference(), intakeMetadata('prog-1', null)),
      eventOf(preference(), {
        [EVALUATOR_INTAKE_KEY]: {
          programId: 'prog-1',
          pair: { schema: PREFERENCE_PAIR_SCHEMA, task: 't', a: 'same', b: 'same', outcome: 'a' },
        },
      }),
      eventOf(preference(), intakeMetadata('prog-1', pair)),
      eventOf(preference(), intakeMetadata('prog-1', duplicateWithOtherOutcome)),
      eventOf(preference(), intakeMetadata('prog-1', other)),
    ];
    const pairs = preferencePairsOf(events, 'prog-1');
    expect(pairs.map((entry) => entry.pairId)).toEqual([pair.pairId, other.pairId]);
    expect(pairs[0]?.outcome).toBe('a');
    expect(pairs[1]?.criterion).toBe('style');
  });

  it('refuses an empty program id', () => {
    expect(() => preferencePairsOf([], '')).toThrow(/evaluatorIntake\.programId/);
  });
});

describe('capture integration', () => {
  async function host(): Promise<{
    mg: Awaited<ReturnType<typeof openMicroglia>>;
    store: EmbeddedMemory;
  }> {
    const store = await EmbeddedMemory.open(new MemoryJournal());
    const mg = await openMicroglia({
      app: 'nl2charts',
      namespace: 'acme',
      store,
      clock: fixedClock(AT),
      random: mulberry32(7),
    });
    return { mg, store };
  }

  it('leaves preference events untouched by default', async () => {
    const { mg, store } = await host();
    const first = mg.begin({ task: 'chart.recommend', input: { q: 'trend' } });
    const firstRecord = await first.complete({ mark: 'line' });
    const second = mg.begin({ task: 'chart.recommend', input: { q: 'trend' } });
    const secondRecord = await second.complete({ mark: 'bar' });
    const packBefore = await mg.recall({ task: 'chart.recommend', text: 'trend' });
    const event = await first.feedback({
      type: 'preference',
      chosenRunId: firstRecord.id,
      rejectedRunId: secondRecord.id,
      criterion: 'accuracy',
    });
    expect(JSON.stringify(event)).toBe(
      '{"schema":"microglia.feedback/1","id":"fb_01hf7uaq00_fm5my","at":1700000000000,' +
        '"namespace":"acme","sessionId":"default","runId":"run_01hf7uaq00_05zrn",' +
        '"task":"chart.recommend","kind":"preference","actor":{"type":"user"},"trust":0.7,' +
        '"signal":{"type":"preference","chosenRunId":"run_01hf7uaq00_05zrn",' +
        '"rejectedRunId":"run_01hf7uaq00_0zq3z","criterion":"accuracy"},' +
        '"provenance":{"knowledgeIds":[]},"redactions":0}',
    );
    expect(event.provenance.metadata?.[EVALUATOR_INTAKE_KEY]).toBeUndefined();
    const storedEvents = await store.listEvents();
    expect(storedEvents).toHaveLength(1);
    expect(JSON.stringify(storedEvents[0])).toBe(JSON.stringify(event));
    expect(preferencePairsOf(storedEvents, 'prog-1')).toEqual([]);
    expect(creditOf(event.signal)).toBeUndefined();
    expect(await store.listKnowledge()).toHaveLength(0);
    const packAfter = await mg.recall({ task: 'chart.recommend', text: 'trend' });
    expect(packAfter).toEqual(packBefore);
    expect(packAfter.rendered).toBe('');
    await mg.close();
  });

  it('stores an intake pair on preference feedback and never writes knowledge', async () => {
    const { mg, store } = await host();
    const first = mg.begin({ task: 'chart.recommend', input: { q: 'trend' } });
    const firstRecord = await first.complete({ mark: 'line' });
    const second = mg.begin({ task: 'chart.recommend', input: { q: 'trend' } });
    const secondRecord = await second.complete({ mark: 'bar' });
    const event = await first.feedback(
      {
        type: 'preference',
        chosenRunId: firstRecord.id,
        rejectedRunId: secondRecord.id,
        criterion: 'accuracy',
      },
      { evaluatorIntake: { programId: 'prog-1' } },
    );
    const stored = event.provenance.metadata?.[EVALUATOR_INTAKE_KEY] as
      | { programId: string; pair: Json }
      | undefined;
    expect(stored?.programId).toBe('prog-1');
    expect(stored?.pair).toMatchObject({
      task: 'chart.recommend',
      a: firstRecord.id,
      b: secondRecord.id,
      outcome: 'a',
      criterion: 'accuracy',
    });
    const storedEvents = await store.listEvents();
    expect(preferencePairsOf(storedEvents, 'prog-1')).toHaveLength(1);
    expect(preferencePairsOf(storedEvents, 'other-program')).toEqual([]);
    expect(creditOf(event.signal)).toBeUndefined();
    expect(await store.listKnowledge()).toHaveLength(0);
    await mg.close();
  });

  it('does not attach a side record to non-preference feedback', async () => {
    const { mg, store } = await host();
    const handle = mg.begin({ task: 'chart.recommend', input: { q: 'trend' } });
    await handle.complete({ mark: 'line' });
    const event = await handle.rate('up', undefined, {
      evaluatorIntake: { programId: 'prog-1' },
    });
    expect(event.provenance.metadata?.[EVALUATOR_INTAKE_KEY]).toBeUndefined();
    expect(preferencePairsOf(await store.listEvents(), 'prog-1')).toEqual([]);
    await mg.close();
  });
});

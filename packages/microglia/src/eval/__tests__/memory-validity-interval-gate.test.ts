import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_INTERVAL_CONFIG,
  VALIDITY_INTERVAL_LANES,
  VALIDITY_INTERVAL_LIMITATIONS,
  VALIDITY_INTERVAL_METRIC,
  VALIDITY_INTERVAL_SCHEMA,
  buildMemoryValidityIntervalGate,
  checkMemoryValidityIntervalGate,
  memoryValidityIntervalLines,
  validityIntervalSourceOf,
  validityNotes,
  validityQuestionTerms,
  validityRowOf,
  validateValidityIntervalInput,
  type ValidityInput,
  type ValidityRow,
} from '../memory-validity-interval-gate.js';

const SHA = 'a'.repeat(64);

function lmeLine(date: string, text: string): string {
  return `- [${date} (Sat) 10:00] (sess) user: ${text}`;
}

function locomoPack(turns: readonly string[]): string {
  return turns.join(' ');
}

function row(overrides: Partial<ValidityRow> = {}): ValidityRow {
  return {
    id: 'a',
    lane: 'longmemeval-s',
    group: 'knowledge-update',
    adversarial: false,
    correctBefore: true,
    datedNotes: 2,
    matchingNotes: 2,
    multiDate: true,
    goldPresent: true,
    goldInLatest: false,
    goldInOldest: true,
    goldOnlyOlder: true,
    goldOnlyNewer: false,
    ...overrides,
  };
}

function baseRows(): readonly ValidityRow[] {
  return [
    row(),
    row({ id: 'b', goldInLatest: true, goldInOldest: false, goldOnlyOlder: false, goldOnlyNewer: true }),
    row({
      id: 'c',
      lane: 'locomo10',
      group: 'cat4',
      goldPresent: false,
      goldInLatest: false,
      goldInOldest: false,
      goldOnlyOlder: false,
      goldOnlyNewer: false,
      correctBefore: false,
    }),
    row({
      id: 'd',
      lane: 'locomo10',
      group: 'cat4',
      correctBefore: true,
      goldPresent: true,
      goldInLatest: false,
      goldInOldest: true,
      goldOnlyOlder: true,
      goldOnlyNewer: false,
    }),
    row({
      id: 'e',
      lane: 'locomo10',
      group: 'cat4',
      correctBefore: true,
      goldPresent: true,
      goldInLatest: true,
      goldInOldest: false,
      goldOnlyOlder: false,
      goldOnlyNewer: true,
    }),
  ];
}

function input(overrides: Partial<ValidityInput> = {}): ValidityInput {
  return {
    schema: VALIDITY_INTERVAL_SCHEMA,
    source: { path: 'eval/fixtures/memory-validity-interval-gate.json', sha256: SHA },
    config: { ...VALIDITY_INTERVAL_CONFIG },
    sources: [
      {
        lane: 'longmemeval-s',
        arm: 'cortex-notes-window-stem-time-polarity',
        record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
        recordSha256: SHA,
        fixture: 'longmemeval-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-validity-interval-gate -- --derive',
      },
      {
        lane: 'locomo10',
        arm: 'cortex-notes-window-stem-concise-time',
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-validity-interval-gate -- --derive',
      },
    ],
    rows: baseRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-validity-interval-gate module', () => {
  it('declares schema, metric, config, lanes and limitations', () => {
    expect(VALIDITY_INTERVAL_SCHEMA).toBe('microglia.memory-validity-interval-gate/1');
    expect(VALIDITY_INTERVAL_METRIC).toBe('memory-validity-interval@write-deletion-cost/1');
    expect(VALIDITY_INTERVAL_CONFIG).toEqual({ minOverlap: 2 });
    expect(VALIDITY_INTERVAL_LANES).toEqual(['longmemeval-s', 'locomo10']);
    expect(VALIDITY_INTERVAL_LIMITATIONS).toHaveLength(4);
    expect(validityIntervalSourceOf('fixture.json', 'bytes')).toEqual({
      path: 'fixture.json',
      sha256: createHash('sha256').update('bytes').digest('hex'),
    });
  });

  it('parses dated LME lines and LoCoMo markers, skipping lines without timestamps', () => {
    const lme = [
      'Time frame: ignore me',
      lmeLine('2023/05/01', 'my favourite colour is blue'),
      '- [not a date] (x) user: nope',
      lmeLine('2023/06/01', 'my favourite colour is green'),
    ].join('\n');
    const notes = validityNotes(lme, 'longmemeval-s');
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({ text: expect.stringContaining('blue') });
    expect(notes[0]!.timestamp).toBeLessThan(notes[1]!.timestamp);
    expect(validityNotes('no notes here', 'longmemeval-s')).toEqual([]);

    const locomo = locomoPack([
      '[D1:1 @ 1:56 pm on 8 May, 2023] Caroline: my favourite colour is blue',
      '[D2:1 @ 9:00 am on 9 June, 2023] Melanie: my favourite colour is green',
      '[D3:1 @ not a date] Caroline: malformed marker',
    ]);
    const turns = validityNotes(locomo, 'locomo10');
    expect(turns).toHaveLength(2);
    expect(turns[0]!.text).toContain('my favourite colour is blue');
    expect(turns[0]!.timestamp).toBeLessThan(turns[1]!.timestamp);
    expect(validityNotes('no markers', 'locomo10')).toEqual([]);
    const malformed = locomoPack([
      '[D @ 1:56 pm on 8 May, 2023] A: x',
      '[D1 @ 1:56 pm on 8 May, 2023] B: x',
      '[D1: @ 1:56 pm on 8 May, 2023] C: x',
      '[D1:1 @ ] D: x',
      '[D1:2 @ 1:56 pm on 8 May, 2023] Caroline: my favourite colour is blue',
      '[D1:3 @ 1:56 pm on 8 May, 2023]',
    ]);
    const malformedTurns = validityNotes(malformed, 'locomo10');
    expect(malformedTurns).toHaveLength(2);
    expect(malformedTurns[0]!.text).toContain('my favourite colour is blue');
    expect(validityNotes('[D1:4 @ 1:56 pm on 8 May, 2023 no close', 'locomo10')).toEqual([]);
  });

  it('removes participant names from question terms and keeps one term for short questions', () => {
    expect([...validityQuestionTerms('What did Caroline buy at the market?', ['Caroline', 'Melanie'])]).toContain('buy');
    expect([...validityQuestionTerms('What did Caroline buy at the market?', ['Caroline', 'Melanie'])]).not.toContain('carolin');
    expect([...validityQuestionTerms('Eat?', [])]).toEqual(['eat']);
    expect([...validityQuestionTerms('What did Caroline?', ['Caroline'])]).toEqual([]);
  });

  it('derives gold-in-latest and gold-in-oldest under a latest-only and oldest-only view', () => {
    const rendered = [
      lmeLine('2023/05/01', 'my favourite colour is blue'),
      lmeLine('2023/06/01', 'my favourite colour is green'),
    ].join('\n');
    const update = validityRowOf({
      id: 'q1',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correct: true,
      question: 'What is my favourite colour now?',
      gold: 'green',
      speakers: [],
      rendered,
    });
    expect(update).toEqual({
      id: 'q1',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correctBefore: true,
      datedNotes: 2,
      matchingNotes: 2,
      multiDate: true,
      goldPresent: true,
      goldInLatest: true,
      goldInOldest: false,
      goldOnlyOlder: false,
      goldOnlyNewer: true,
    });
    const past = validityRowOf({
      id: 'q2',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correct: true,
      question: 'What was my favourite colour before?',
      gold: 'blue',
      speakers: [],
      rendered,
    });
    expect(past).toMatchObject({ goldInLatest: false, goldInOldest: true, goldOnlyOlder: true, goldOnlyNewer: false });
    const absent = validityRowOf({
      id: 'q3',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correct: false,
      question: 'What is my favourite colour?',
      gold: 'purple',
      speakers: [],
      rendered,
    });
    expect(absent).toMatchObject({ goldPresent: false, goldOnlyOlder: false, goldOnlyNewer: false });
    const noMatch = validityRowOf({
      id: 'q4',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correct: false,
      question: 'Where do I work?',
      gold: 'home',
      speakers: [],
      rendered,
    });
    expect(noMatch).toMatchObject({ matchingNotes: 0, multiDate: false, goldPresent: false });
    const emptyQuestion = validityRowOf({
      id: 'q5',
      lane: 'longmemeval-s',
      group: 'knowledge-update',
      adversarial: false,
      correct: false,
      question: 'Who?',
      gold: 'home',
      speakers: [],
      rendered,
      config: { minOverlap: 1 },
    });
    expect(emptyQuestion.matchingNotes).toBe(0);
    expect(() =>
      validityRowOf({
        id: 'q6',
        lane: 'longmemeval-s',
        group: 'x',
        adversarial: false,
        correct: false,
        question: 'anything',
        gold: 'x',
        speakers: [],
        rendered,
        config: { minOverlap: 0 },
      }),
    ).toThrow(/minOverlap/);
  });

  it('derives a LoCoMo row using speaker-filtered terms and minute-of-day order', () => {
    const rendered = locomoPack([
      '[D1:1 @ 1:56 pm on 8 May, 2023] Caroline: I purchased a red car',
      '[D2:1 @ 9:00 am on 9 June, 2023] Melanie: I purchased a blue car',
    ]);
    const rowValue = validityRowOf({
      id: 'locomo:q0',
      lane: 'locomo10',
      group: 'cat4',
      adversarial: false,
      correct: true,
      question: 'What car did Melanie purchase?',
      gold: 'blue car',
      speakers: ['Caroline', 'Melanie'],
      rendered,
    });
    expect(rowValue).toMatchObject({
      datedNotes: 2,
      matchingNotes: 2,
      multiDate: true,
      goldPresent: true,
      goldInLatest: true,
      goldInOldest: false,
      goldOnlyNewer: true,
    });
  });

  it('prices both deletion policies against the recorded correctness', () => {
    const record = buildMemoryValidityIntervalGate(input(), SHA);
    expect(record.metric).toBe(VALIDITY_INTERVAL_METRIC);
    expect(record.config).toEqual(VALIDITY_INTERVAL_CONFIG);
    expect(record.limitations).toEqual(VALIDITY_INTERVAL_LIMITATIONS);
    expect(record.readings.n).toBe(5);
    expect(record.readings.lanes['longmemeval-s']).toEqual({
      n: 2,
      datedNotes: 4,
      rowsWithDatedNotes: 2,
      rowsWithMatchingNotes: 2,
      rowsWithMultiDate: 2,
      goldPresent: 2,
      goldInLatest: 1,
      goldInOldest: 1,
      goldOnlyOlder: 1,
      goldOnlyNewer: 1,
      correctBefore: 2,
      correctGoldPresent: 2,
      correctGoldOnlyOlder: 1,
      correctGoldOnlyNewer: 1,
      latestOnlyRetained: 1,
      oldestOnlyRetained: 1,
      intervalRetained: 2,
      latestOnlyLossPp: 50,
      oldestOnlyLossPp: 50,
    });
    expect(record.readings.lanes.locomo10).toEqual({
      n: 3,
      datedNotes: 6,
      rowsWithDatedNotes: 3,
      rowsWithMatchingNotes: 3,
      rowsWithMultiDate: 3,
      goldPresent: 2,
      goldInLatest: 1,
      goldInOldest: 1,
      goldOnlyOlder: 1,
      goldOnlyNewer: 1,
      correctBefore: 2,
      correctGoldPresent: 2,
      correctGoldOnlyOlder: 1,
      correctGoldOnlyNewer: 1,
      latestOnlyRetained: 1,
      oldestOnlyRetained: 1,
      intervalRetained: 2,
      latestOnlyLossPp: 33.3333,
      oldestOnlyLossPp: 33.3333,
    });
    expect(record.readings.groups).toEqual([
      { group: 'locomo10:cat4', n: 3, correct: 2, goldPresent: 2, goldOnlyOlder: 1, goldOnlyNewer: 1 },
      {
        group: 'longmemeval-s:knowledge-update',
        n: 2,
        correct: 2,
        goldPresent: 2,
        goldOnlyOlder: 1,
        goldOnlyNewer: 1,
      },
    ]);
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      datedNotesParsed: true,
      goldPresentOnBothLanes: true,
      latestOnlyErasesGold: true,
      oldestOnlyErasesGold: true,
      latestOnlyErasesCorrectGold: true,
      oldestOnlyErasesCorrectGold: true,
      latestOnlyLossAboveFivePoints: true,
      oldestOnlyLossAboveFivePoints: true,
      replicationVerified: true,
    });
    const lines = memoryValidityIntervalLines(record);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('[memory-validity-interval] n=5 groups=2');
    expect(lines[1]).toContain('lane=longmemeval-s n=2 datedNotes=4');
    expect(lines[1]).toContain('latestLossPp=50.0000');
    expect(lines[3]).toContain('group=locomo10:cat4 n=3 correct=2 goldPresent=2');
    expect(lines[5]).toContain('replicationVerified=true');
  });

  it('flags invalidation losses when no erased gold exists', () => {
    const safe = buildMemoryValidityIntervalGate(
      input({
        rows: [
          row({
            lane: 'longmemeval-s',
            goldInLatest: true,
            goldInOldest: true,
            goldOnlyOlder: false,
            goldOnlyNewer: false,
          }),
          row({
            id: 'b',
            lane: 'locomo10',
            group: 'cat4',
            goldPresent: false,
            goldInLatest: false,
            goldInOldest: false,
            goldOnlyOlder: false,
            goldOnlyNewer: false,
          }),
        ],
      }),
      SHA,
    );
    expect(safe.readings.lanes['longmemeval-s'].latestOnlyRetained).toBe(1);
    expect(safe.verdicts.latestOnlyErasesGold).toBe(false);
    expect(safe.verdicts.oldestOnlyErasesGold).toBe(false);
    expect(safe.verdicts.latestOnlyErasesCorrectGold).toBe(false);
    expect(safe.verdicts.oldestOnlyErasesCorrectGold).toBe(false);
    expect(safe.verdicts.latestOnlyLossAboveFivePoints).toBe(false);
    expect(safe.verdicts.oldestOnlyLossAboveFivePoints).toBe(false);
    expect(safe.verdicts.goldPresentOnBothLanes).toBe(false);
    const emptyLane = buildMemoryValidityIntervalGate(
      input({ rows: [row({ lane: 'longmemeval-s' }), row({ id: 'b', lane: 'longmemeval-s' })] }),
      SHA,
    );
    expect(emptyLane.readings.lanes.locomo10.n).toBe(0);
    expect(emptyLane.readings.lanes.locomo10.datedNotes).toBe(0);
    expect(emptyLane.verdicts.datedNotesParsed).toBe(false);
    const inconsistent = buildMemoryValidityIntervalGate(
      input({ rows: [row({ goldInLatest: false, goldInOldest: false, goldOnlyOlder: false, goldOnlyNewer: false })] }),
      SHA,
    );
    expect(inconsistent.verdicts.everyRowLabelled).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryValidityIntervalGate(input(), SHA);
    expect(() => validateValidityIntervalInput(input(), SHA)).not.toThrow();
    expect(() => checkMemoryValidityIntervalGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryValidityIntervalGate({ ...record, metric: 'drifted' } as typeof record, input(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryValidityIntervalGate(null as unknown as typeof record, input(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateValidityIntervalInput(input({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() => validateValidityIntervalInput(input({ source: { path: 'x', sha256: 'c'.repeat(64) } }), SHA)).toThrow(
      /source\.sha256/,
    );
    expect(() => validateValidityIntervalInput(input({ config: null as unknown as ValidityInput['config'] }), SHA)).toThrow(
      /config must be/,
    );
    expect(() => validateValidityIntervalInput(input({ config: { minOverlap: 0 } }), SHA)).toThrow(/minOverlap/);
    expect(() => validateValidityIntervalInput(input({ reference: [1 as unknown as string] }), SHA)).toThrow(/reference/);
    expect(() => validateValidityIntervalInput(input({ notes: 'x' as unknown as readonly string[] }), SHA)).toThrow(/notes/);
    expect(() => validateValidityIntervalInput(input({ sources: [] }), SHA)).toThrow(/one entry per lane/);
    expect(() =>
      validateValidityIntervalInput(
        input({ sources: [null as unknown as ValidityInput['sources'][number], input().sources[1]!] }),
        SHA,
      ),
    ).toThrow(/source must be an object/);
    const source = input().sources[0]!;
    const withSource = (patch: Record<string, unknown>) =>
      input({ sources: [{ ...source, ...patch } as ValidityInput['sources'][number], input().sources[1]!] });
    expect(() => validateValidityIntervalInput(withSource({ lane: 'other' }), SHA)).toThrow(/unknown lane/);
    expect(() => validateValidityIntervalInput(withSource({ arm: '' }), SHA)).toThrow(/source\.arm/);
    expect(() => validateValidityIntervalInput(withSource({ record: '' }), SHA)).toThrow(/source\.record/);
    expect(() => validateValidityIntervalInput(withSource({ recordSha256: 'bad' }), SHA)).toThrow(/recordSha256/);
    expect(() => validateValidityIntervalInput(withSource({ fixture: '' }), SHA)).toThrow(/source\.fixture/);
    expect(() => validateValidityIntervalInput(withSource({ fixtureSha256: 'bad' }), SHA)).toThrow(/fixtureSha256/);
    expect(() => validateValidityIntervalInput(withSource({ derivedBy: '' }), SHA)).toThrow(/derivedBy/);
    expect(() =>
      validateValidityIntervalInput(
        input({ sources: [source, { ...input().sources[1]!, lane: 'longmemeval-s' }] }),
        SHA,
      ),
    ).toThrow(/distinct lanes/);
    expect(() => validateValidityIntervalInput(input({ rows: [] }), SHA)).toThrow(/non-empty/);
    const badRow = (patch: Record<string, unknown>) =>
      ({ ...baseRows()[0]!, ...patch }) as unknown as ValidityRow;
    expect(() => validateValidityIntervalInput(input({ rows: [null as unknown as ValidityRow] }), SHA)).toThrow(
      /row must be an object/,
    );
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row\.id/);
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ lane: 'other' })] }), SHA)).toThrow(/unknown lane/);
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ group: '' })] }), SHA)).toThrow(/no group/);
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(
      /adversarial/,
    );
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ datedNotes: -1 })] }), SHA)).toThrow(/datedNotes/);
    expect(() => validateValidityIntervalInput(input({ rows: [badRow({ matchingNotes: 1.5 })] }), SHA)).toThrow(
      /matchingNotes/,
    );
    const first = baseRows()[0]!;
    expect(() => validateValidityIntervalInput(input({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

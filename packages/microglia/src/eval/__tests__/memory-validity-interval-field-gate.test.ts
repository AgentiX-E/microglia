import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_FIELD_CONFIG,
  VALIDITY_FIELD_LIMITATIONS,
  VALIDITY_FIELD_METRIC,
  VALIDITY_FIELD_SCHEMA,
  buildMemoryValidityFieldGate,
  checkMemoryValidityFieldGate,
  memoryValidityFieldLines,
  stripValidityAnnotations,
  validityFieldAnnotatedPack,
  validityFieldSha256,
  validateValidityFieldInput,
  type MemoryValidityFieldRecord,
  type ValidityFieldInput,
  type ValidityFieldRow,
} from '../memory-validity-interval-field-gate.js';

const SHA = 'a'.repeat(64);
const T0 = Date.UTC(2023, 4, 8, 13, 56);
const T1 = Date.UTC(2023, 4, 9, 9, 0);

type RowOverrides = Partial<ValidityFieldRow>;

function row(id: string, lane: ValidityFieldRow['lane'], group: string, overrides: RowOverrides = {}): ValidityFieldRow {
  return {
    id,
    lane,
    group,
    adversarial: lane === 'locomo10' && group === 'cat5',
    correctBefore: true,
    matchingNotes: 1,
    closedIntervals: 0,
    openIntervals: 1,
    extraChars: 50,
    preserved: true,
    goldPresentBefore: true,
    goldPresentAfter: true,
    ...overrides,
  };
}

function gateRows(): readonly ValidityFieldRow[] {
  return [
    row('a', 'longmemeval-s', 'multi-session', {
      matchingNotes: 2,
      closedIntervals: 1,
      openIntervals: 1,
      extraChars: 100,
    }),
    row('b', 'longmemeval-s', 'knowledge-update', {
      matchingNotes: 0,
      openIntervals: 0,
      extraChars: 0,
      goldPresentBefore: false,
      goldPresentAfter: false,
    }),
    row('c', 'locomo10', 'cat5', {
      adversarial: true,
      correctBefore: false,
      matchingNotes: 3,
      closedIntervals: 2,
      openIntervals: 1,
      extraChars: 150,
      goldPresentBefore: false,
      goldPresentAfter: false,
    }),
    row('d', 'locomo10', 'cat1'),
  ];
}

function gateInput(overrides: Partial<ValidityFieldInput> = {}): ValidityFieldInput {
  return {
    schema: VALIDITY_FIELD_SCHEMA,
    source: { path: 'eval/fixtures/memory-validity-interval-field-gate.json', sha256: SHA },
    config: { ...VALIDITY_FIELD_CONFIG },
    sources: [
      {
        lane: 'longmemeval-s',
        arm: 'cortex-notes-window-stem-time-polarity',
        record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
        recordSha256: SHA,
        fixture: 'longmemeval-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-validity-interval-field-gate -- --derive',
      },
      {
        lane: 'locomo10',
        arm: 'cortex-notes-window-stem-concise-time',
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-validity-interval-field-gate -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-validity-interval-field-gate module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(VALIDITY_FIELD_SCHEMA).toBe('microglia.memory-validity-interval-field-gate/1');
    expect(VALIDITY_FIELD_METRIC).toBe('memory-validity-interval-field@write-render-cost/1');
    expect(VALIDITY_FIELD_CONFIG).toEqual({
      minOverlap: 2,
      maxMeanExtraCharsPerRow: 600,
      maxExtraCnyUpperBound: 3,
    });
    expect(VALIDITY_FIELD_LIMITATIONS).toHaveLength(4);
    expect(validityFieldSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('annotates question-matching LongMemEval-S notes in place and leaves the rest untouched', () => {
    const rendered = [
      'Time frame: prefer the later value.',
      '- [2023/05/08 (Mon) 13:56] (id) user: my charity race time was 4 hours',
      '- [2023/05/09 (Tue) 09:00] (id) user: my charity race time is now 5 hours',
      '- [not a date] (id) user: charity race chat',
      '- [2023/05/10 (Wed) 10:00] (id) user: another charity race later',
      '- [2023/05/11 (Thu) 10:00] (id) user: groceries',
      'plain line about charity race',
    ].join('\n');
    const result = validityFieldAnnotatedPack(rendered, 'longmemeval-s', 'What was my charity race time?', [], {
      ...VALIDITY_FIELD_CONFIG,
      minOverlap: 2,
    });
    expect(result.matchingNotes).toBe(3);
    expect(result.closedIntervals).toBe(2);
    expect(result.openIntervals).toBe(1);
    expect(result.annotated).toContain('- [2023/05/08 (Mon) 13:56] (id) user: my charity race time was 4 hours [valid_from=2023-05-08T13:56Z,valid_to=2023-05-09T09:00Z]');
    expect(result.annotated).toContain('- [2023/05/09 (Tue) 09:00] (id) user: my charity race time is now 5 hours [valid_from=2023-05-09T09:00Z,valid_to=2023-05-10T10:00Z]');
    expect(result.annotated).toContain('- [2023/05/10 (Wed) 10:00] (id) user: another charity race later [valid_from=2023-05-10T10:00Z,valid_to=open]');
    expect(result.annotated).not.toContain('plain line about charity race [');
    expect(stripValidityAnnotations(result.annotated)).toBe(rendered);
  });

  it('ignores malformed LoCoMo markers while annotating valid slices', () => {
    const rendered =
      '[D @ 1:14 pm on 8 May, 2023] A: x\n' +
      '[D1 @ 1:14 pm on 8 May, 2023] B: x\n' +
      '[D1: @ 1:14 pm on 8 May, 2023] C: x\n' +
      '[D1:1 @ ] D: x\n' +
      '[D1:2 @ 1:14 pm on 8 May, 2023] Caroline: charity race was blue\n' +
      '[D1:3 @ 1:14 pm on 8 May, 2023]\n' +
      '[D1:4 @ 1:14 pm on 8 May, 2023 no close';
    const result = validityFieldAnnotatedPack(
      rendered,
      'locomo10',
      'What did Caroline say about her charity race?',
      ['Caroline', 'Melanie'],
      VALIDITY_FIELD_CONFIG,
    );
    expect(result.matchingNotes).toBe(1);
    expect(result.annotated).toContain('[valid_from=2023-05-08T13:14Z,valid_to=open]');
    expect(stripValidityAnnotations(result.annotated)).toBe(rendered);
  });

  it('annotates LoCoMo note slices, supports the one-term fallback and skips bad markers', () => {
    const rendered =
      '- [D1:1 @ 1:14 pm on 8 May, 2023] Caroline: I ran a charity race\n' +
      '- [D1:2 @ 1:15 pm on 8 May, 2023] Melanie: charity race was mental health\n' +
      '- [D1:3 @ not a date] Caroline: charity race\n' +
      '- [D1:4 @ 1:16 pm on 8 May, 2023] Caroline: groceries';
    const result = validityFieldAnnotatedPack(
      rendered,
      'locomo10',
      'What did Caroline say about her charity race?',
      ['Caroline', 'Melanie'],
      VALIDITY_FIELD_CONFIG,
    );
    expect(result.matchingNotes).toBe(2);
    expect(result.closedIntervals).toBe(1);
    expect(result.openIntervals).toBe(1);
    expect(result.annotated).toContain('[valid_from=2023-05-08T13:14Z,valid_to=2023-05-08T13:15Z]');
    expect(result.annotated).toContain('[valid_from=2023-05-08T13:15Z,valid_to=open]');
    expect(stripValidityAnnotations(result.annotated)).toBe(rendered);
    const renderedSingle = '- [D1:1 @ 1:14 pm on 8 May, 2023] Caroline: charity fair\n';
    const singleTerm = validityFieldAnnotatedPack(renderedSingle, 'locomo10', 'charity?', ['Caroline', 'Melanie']);
    expect(singleTerm.matchingNotes).toBe(1);
    const noTerms = validityFieldAnnotatedPack(renderedSingle, 'locomo10', 'Caroline Melanie?', ['Caroline', 'Melanie']);
    expect(noTerms.matchingNotes).toBe(0);
    expect(noTerms.annotated).toBe(renderedSingle);
    expect(() =>
      validityFieldAnnotatedPack('x', 'locomo10', 'q', [], { ...VALIDITY_FIELD_CONFIG, minOverlap: 0 }),
    ).toThrow(/minOverlap/);
    expect(validityFieldAnnotatedPack('x', 'locomo10', 'q', [])).toEqual({
      annotated: 'x',
      matchingNotes: 0,
      closedIntervals: 0,
      openIntervals: 0,
    });
    expect(T0).toBeLessThan(T1);
  });

  it('aggregates per-lane readings, the peak-rate cost ceiling and all verdicts', () => {
    const record = buildMemoryValidityFieldGate(gateInput(), SHA);
    expect(record.metric).toBe(VALIDITY_FIELD_METRIC);
    expect(record.config).toEqual(VALIDITY_FIELD_CONFIG);
    expect(record.limitations).toEqual(VALIDITY_FIELD_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 4,
      rowsAnnotated: 3,
      maxExtraChars: 150,
      lanes: {
        'longmemeval-s': {
          n: 2,
          rowsAnnotated: 1,
          matchingNotes: 2,
          closedIntervals: 1,
          openIntervals: 1,
          rowsPreserved: 2,
          extraChars: 100,
          meanExtraCharsPerRow: 50,
          goldPresentBefore: 1,
          goldPresentAfter: 1,
        },
        locomo10: {
          n: 2,
          rowsAnnotated: 2,
          matchingNotes: 4,
          closedIntervals: 2,
          openIntervals: 2,
          rowsPreserved: 2,
          extraChars: 200,
          meanExtraCharsPerRow: 100,
          goldPresentBefore: 1,
          goldPresentAfter: 1,
        },
      },
      cost: {
        extraChars: 300,
        extraTokensUpperBound: 300,
        peakMissUsdPerMillion: 0.3,
        extraUsdUpperBound: 0.0001,
        extraCnyUpperBound: 0.0007,
      },
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      bothLanesAnnotated: true,
      everyMatchingNoteFielded: true,
      everyRowPreserved: true,
      goldRetainedOnEveryRow: true,
      openSpanOnEveryAnnotatedRow: true,
      meanExtraCharsBelowBudget: true,
      costUpperBoundBelowThreeCny: true,
      replicationVerified: true,
    });
    const lines = memoryValidityFieldLines(record);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('n=4 rowsAnnotated=3 maxExtraChars=150');
    expect(lines[1]).toContain('longmemeval-s n=2 rowsAnnotated=1 matchingNotes=2 closed=1 open=1 preserved=2');
    expect(lines[2]).toContain('locomo10 n=2 rowsAnnotated=2 matchingNotes=4 closed=2 open=2 preserved=2');
    expect(lines[3]).toContain('extraChars=300 extraTokensUpperBound=300 peakMissUsdPerMillion=0.30');
    expect(lines[4]).toContain('replicationVerified=true');
  });

  it('reports failing verdicts for interval, preservation, gold, budget and cost drift', () => {
    const bad = buildMemoryValidityFieldGate(
      gateInput({
        rows: [
          row('x', 'locomo10', 'cat1', {
            matchingNotes: 2,
            closedIntervals: 1,
            openIntervals: 0,
            extraChars: 2000000,
            preserved: false,
            goldPresentBefore: true,
            goldPresentAfter: false,
          }),
          row('y', 'longmemeval-s', 'single-session-user', { adversarial: true }),
          row('z', 'locomo10', 'cat1', { adversarial: false }),
        ],
      }),
      SHA,
    );
    expect(bad.verdicts.everyRowLabelled).toBe(false);
    expect(bad.verdicts.bothLanesAnnotated).toBe(true);
    expect(bad.verdicts.everyMatchingNoteFielded).toBe(false);
    expect(bad.verdicts.everyRowPreserved).toBe(false);
    expect(bad.verdicts.goldRetainedOnEveryRow).toBe(false);
    expect(bad.verdicts.openSpanOnEveryAnnotatedRow).toBe(false);
    expect(bad.verdicts.meanExtraCharsBelowBudget).toBe(false);
    expect(bad.verdicts.costUpperBoundBelowThreeCny).toBe(false);
    expect(bad.verdicts.replicationVerified).toBe(false);
    const singleLane = buildMemoryValidityFieldGate(
      gateInput({ rows: [row('a', 'longmemeval-s', 'multi-session')] }),
      SHA,
    );
    expect(singleLane.readings.lanes.locomo10.meanExtraCharsPerRow).toBe(0);
    expect(singleLane.verdicts.bothLanesAnnotated).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryValidityFieldGate(gateInput(), SHA);
    expect(() => validateValidityFieldInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryValidityFieldGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryValidityFieldGate({ ...record, metric: 'drifted' } as MemoryValidityFieldRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryValidityFieldGate(null as unknown as MemoryValidityFieldRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateValidityFieldInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(
      /source.sha256/,
    );
    expect(() => validateValidityFieldInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() => validateValidityFieldInput(gateInput({ config: null as unknown as ValidityFieldInput['config'] }), SHA)).toThrow(
      /config must be/,
    );
    expect(() =>
      validateValidityFieldInput(
        gateInput({ config: { ...VALIDITY_FIELD_CONFIG, minOverlap: 9 } }),
        SHA,
      ),
    ).toThrow(/config does not match/);
    expect(() => validateValidityFieldInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateValidityFieldInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validateValidityFieldInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateValidityFieldInput(gateInput({ rows: [null as unknown as ValidityFieldRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...gateRows()[0]!, ...patch }) as unknown as ValidityFieldRow;
    expect(() => validateValidityFieldInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateValidityFieldInput(gateInput({ rows: [badRow({ group: '' })] }), SHA)).toThrow(/group/);
    expect(() => validateValidityFieldInput(gateInput({ rows: [badRow({ lane: 'other' })] }), SHA)).toThrow(/lane/);
    expect(() => validateValidityFieldInput(gateInput({ rows: [badRow({ preserved: 'yes' })] }), SHA)).toThrow(
      /preserved/,
    );
    expect(() => validateValidityFieldInput(gateInput({ rows: [badRow({ matchingNotes: -1 })] }), SHA)).toThrow(
      /matchingNotes/,
    );
    const first = gateRows()[0]!;
    expect(() => validateValidityFieldInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

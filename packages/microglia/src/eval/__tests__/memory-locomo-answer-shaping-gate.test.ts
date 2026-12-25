import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ANSWER_SHAPING_CATEGORIES,
  ANSWER_SHAPING_CONFIG,
  ANSWER_SHAPING_GATE_METRIC,
  ANSWER_SHAPING_GATE_SCHEMA,
  ANSWER_SHAPING_LIMITATIONS,
  ANSWER_SHAPING_OUTCOMES,
  ANSWER_SHAPING_SHAPERS,
  answerShapingGateLines,
  answerShapingSha256,
  buildAnswerShapingGate,
  checkAnswerShapingGate,
  validateAnswerShapingInput,
  type AnswerShapingInput,
  type AnswerShapingRow,
  type MemoryAnswerShapingRecord,
} from '../memory-locomo-answer-shaping-gate.js';

const SHA = 'a'.repeat(64);

function baseRow(id: string, patch: Partial<AnswerShapingRow> = {}): AnswerShapingRow {
  return {
    id,
    category: 1,
    adversarial: false,
    outcome: 'outside',
    identityCorrect: true,
    firstClauseCorrect: true,
    monthYearCorrect: true,
    monthYearMatched: false,
    replyTokens: 2,
    shapedTokens: 2,
    ...patch,
  };
}

function mixedRows(): AnswerShapingRow[] {
  return [
    baseRow('abstained-adv', {
      category: 5,
      adversarial: true,
      outcome: 'abstained',
    }),
    baseRow('gain', {
      category: 2,
      identityCorrect: false,
      firstClauseCorrect: false,
      monthYearCorrect: true,
      monthYearMatched: true,
      replyTokens: 5,
      shapedTokens: 2,
    }),
    baseRow('loss', {
      category: 2,
      monthYearCorrect: false,
      monthYearMatched: true,
      replyTokens: 4,
      shapedTokens: 3,
    }),
    baseRow('first-only', {
      category: 3,
      identityCorrect: false,
      firstClauseCorrect: true,
      monthYearCorrect: false,
      monthYearMatched: false,
      replyTokens: 3,
      shapedTokens: 3,
    }),
    baseRow('matched-same', {
      category: 1,
      monthYearMatched: true,
      replyTokens: 3,
      shapedTokens: 2,
    }),
    baseRow('abstained-answerable', {
      category: 5,
      outcome: 'abstained',
      identityCorrect: false,
      firstClauseCorrect: false,
      monthYearCorrect: false,
    }),
  ];
}

function padToSplit(rows: readonly AnswerShapingRow[]): AnswerShapingRow[] {
  const padded = [...rows];
  for (let index = padded.length; index < ANSWER_SHAPING_CONFIG.splitTasks; index += 1) {
    padded.push(baseRow(`pad-${String(index)}`, { category: ANSWER_SHAPING_CATEGORIES[index % 5]! }));
  }
  return padded;
}

function gateInput(overrides: Partial<AnswerShapingInput> = {}): AnswerShapingInput {
  return {
    schema: ANSWER_SHAPING_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-answer-shaping-gate.json', sha256: SHA },
    config: { ...ANSWER_SHAPING_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-answer-shaping-gate -- --derive',
      },
    ],
    rows: padToSplit(mixedRows()),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

function officialRows(): AnswerShapingRow[] {
  const rows: AnswerShapingRow[] = [];
  for (let index = 0; index < ANSWER_SHAPING_CONFIG.splitTasks; index += 1) {
    const category = ANSWER_SHAPING_CATEGORIES[index % 5]!;
    const identity = index < 1208;
    const loss = index >= 1204 && index < 1208;
    const gain = index >= 1208 && index < 1225;
    const matched = index < 159 || loss || gain;
    const monthYear = gain ? true : loss ? false : identity;
    rows.push(
      baseRow(`official-${String(index)}`, {
        category,
        identityCorrect: identity,
        firstClauseCorrect: identity,
        monthYearCorrect: monthYear,
        monthYearMatched: matched,
        replyTokens: matched ? 4 : 2,
        shapedTokens: 2,
      }),
    );
  }
  return rows;
}

describe('memory-locomo-answer-shaping module', () => {
  it('declares schema, metric, config, shapers and limitations', () => {
    expect(ANSWER_SHAPING_GATE_SCHEMA).toBe('microglia.memory-locomo-answer-shaping-gate/1');
    expect(ANSWER_SHAPING_GATE_METRIC).toBe('memory-locomo-answer-shaping@postprocess-ablation/1');
    expect(ANSWER_SHAPING_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      stagedCorrect: 1208,
      firstClauseCorrect: 1208,
      monthYearCorrect: 1221,
      monthYearGains: 17,
      monthYearLosses: 4,
      monthYearMatched: 180,
      sotaReferenceAccuracy: 0.947,
    });
    expect(ANSWER_SHAPING_LIMITATIONS).toHaveLength(4);
    expect(ANSWER_SHAPING_SHAPERS).toEqual(['identity', 'firstClause', 'monthYear']);
    expect(ANSWER_SHAPING_OUTCOMES).toEqual(['outside', 'released', 'abstained']);
    expect(ANSWER_SHAPING_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(answerShapingSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('re-scores the shapers on a mixed split', () => {
    const record = buildAnswerShapingGate(gateInput({ metric: 'custom-metric' }), SHA);
    expect(record.metric).toBe('custom-metric');
    expect(record.readings.n).toBe(1986);
    expect(record.readings.identityCorrect).toBe(1983);
    expect(record.readings.identityAccuracy).toBe(0.9985);
    expect(record.readings.firstClauseCorrect).toBe(1984);
    expect(record.readings.firstClauseDelta).toBe(1);
    expect(record.readings.monthYearCorrect).toBe(1983);
    expect(record.readings.monthYearAccuracy).toBe(0.9985);
    expect(record.readings.monthYearDelta).toBe(0);
    expect(record.readings.monthYearGains).toBe(1);
    expect(record.readings.monthYearLosses).toBe(1);
    expect(record.readings.monthYearMatched).toBe(3);
    expect(record.readings.monthYearMatchedGains).toBe(1);
    expect(record.readings.monthYearMatchedLosses).toBe(1);
    expect(record.readings.gapToSotaPp).toBe(-5.15);
    expect(record.readings.categories[1]).toEqual({
      category: 2,
      n: 398,
      identityCorrect: 397,
      firstClauseCorrect: 397,
      monthYearCorrect: 397,
      monthYearGains: 1,
      monthYearLosses: 1,
      monthYearMatched: 2,
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      identityMatchesStagedGate: false,
      firstClauseNotHarmful: true,
      monthYearNetPositive: false,
      monthYearGainsExceedLosses: false,
      monthYearGainsMatchNetDelta: true,
      monthYearBelowSota: false,
      replicationVerified: false,
    });
    const lines = answerShapingGateLines(record);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('n=1986 identity=1983(0.9985) firstClause=1984(1) monthYear=1983(0.9985) delta=0 gains=1 losses=1');
    expect(lines[1]).toContain('matched=3 matchedGains=1 matchedLosses=1');
    expect(lines[2]).toContain('cat2=n398/id397/first397/month397/gains1/losses1/matched2');
    expect(lines[3]).toContain('monthYearNetPositive=false');
    expect(lines[3]).toContain('replicationVerified=false');

    const harmful = padToSplit(
      mixedRows().map((row) =>
        row.id === 'loss' || row.id === 'matched-same' ? { ...row, firstClauseCorrect: false } : row,
      ),
    );
    const harmed = buildAnswerShapingGate(gateInput({ rows: harmful }), SHA);
    expect(harmed.readings.firstClauseDelta).toBe(-1);
    expect(harmed.verdicts.firstClauseNotHarmful).toBe(false);
  });

  it('holds every verdict on a split shaped like the official one', () => {
    const record = buildAnswerShapingGate(gateInput({ rows: officialRows() }), SHA);
    expect(record.readings.identityCorrect).toBe(1208);
    expect(record.readings.monthYearCorrect).toBe(1221);
    expect(record.readings.monthYearGains).toBe(17);
    expect(record.readings.monthYearLosses).toBe(4);
    expect(record.readings.monthYearMatched).toBe(180);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      identityMatchesStagedGate: true,
      firstClauseNotHarmful: true,
      monthYearNetPositive: true,
      monthYearGainsExceedLosses: true,
      monthYearGainsMatchNetDelta: true,
      monthYearBelowSota: true,
      replicationVerified: true,
    });
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildAnswerShapingGate(gateInput(), SHA);
    expect(() => validateAnswerShapingInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkAnswerShapingGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkAnswerShapingGate({ ...record, metric: 'drifted' } as MemoryAnswerShapingRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkAnswerShapingGate(null as unknown as MemoryAnswerShapingRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateAnswerShapingInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ source: { path: 'x', sha256: 'not-a-digest' } }), 'not-a-digest'),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ config: null as unknown as AnswerShapingInput['config'] }), SHA),
    ).toThrow(/config must be/);
    const configMutations: Array<[string, unknown]> = [
      ['lane', 'other'],
      ['arm', 'other'],
      ['splitTasks', 1],
      ['stagedCorrect', 1],
      ['firstClauseCorrect', 1],
      ['monthYearCorrect', 1],
      ['monthYearGains', 1],
      ['monthYearLosses', 1],
      ['monthYearMatched', 1],
      ['sotaReferenceAccuracy', 0.9],
    ];
    for (const [field, value] of configMutations) {
      expect(() =>
        validateAnswerShapingInput(
          gateInput({ config: { ...ANSWER_SHAPING_CONFIG, [field]: value } as unknown as AnswerShapingInput['config'] }),
          SHA,
        ),
      ).toThrow(/config does not match/);
    }
    expect(() => validateAnswerShapingInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ sources: [null as unknown as AnswerShapingInput['sources'][number]] }), SHA),
    ).toThrow(/source must be/);
    const baseSource = gateInput().sources[0]!;
    const sourceMutations: Array<[Record<string, unknown>, RegExp]> = [
      [{ record: '' }, /source.record/],
      [{ recordSha256: 'bad' }, /recordSha256 must be a sha256/],
      [{ recordSha256: 4 }, /source.recordSha256/],
      [{ fixture: '' }, /source.fixture/],
      [{ fixtureSha256: 'bad' }, /fixtureSha256 must be a sha256/],
      [{ fixtureSha256: 4 }, /source.fixtureSha256/],
      [{ derivedBy: '' }, /source.derivedBy/],
    ];
    for (const [patch, pattern] of sourceMutations) {
      expect(() =>
        validateAnswerShapingInput(
          gateInput({ sources: [{ ...baseSource, ...patch } as unknown as AnswerShapingInput['sources'][number]] }),
          SHA,
        ),
      ).toThrow(pattern);
    }
    expect(() => validateAnswerShapingInput(gateInput({ rows: null as unknown as AnswerShapingRow[] }), SHA)).toThrow(
      /rows must carry/,
    );
    expect(() => validateAnswerShapingInput(gateInput({ rows: [] }), SHA)).toThrow(/rows must carry/);
    expect(() => validateAnswerShapingInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateAnswerShapingInput(gateInput({ reference: [1 as unknown as string] }), SHA)).toThrow(
      /reference/,
    );
    expect(() => validateAnswerShapingInput(gateInput({ notes: [] }), SHA)).toThrow(/notes/);
    expect(() => validateAnswerShapingInput(gateInput({ notes: [''] }), SHA)).toThrow(/notes/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ rows: padToSplit([null as unknown as AnswerShapingRow]) }), SHA),
    ).toThrow(/row must be/);
    const badRow = (patch: Record<string, unknown>) => baseRow('bad', patch as Partial<AnswerShapingRow>);
    expect(() =>
      validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ id: '' })]) }), SHA),
    ).toThrow(/row.id/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ category: 9 })]) }), SHA),
    ).toThrow(/category/);
    expect(() =>
      validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ outcome: 'x' })]) }), SHA),
    ).toThrow(/outcome must be/);
    for (const field of [
      'adversarial',
      'identityCorrect',
      'firstClauseCorrect',
      'monthYearCorrect',
      'monthYearMatched',
    ] as const) {
      expect(() =>
        validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ [field]: 'x' })]) }), SHA),
      ).toThrow(/must be boolean/);
    }
    for (const field of ['replyTokens', 'shapedTokens'] as const) {
      expect(() =>
        validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ [field]: -1 })]) }), SHA),
      ).toThrow(/must be a non-negative integer/);
      expect(() =>
        validateAnswerShapingInput(gateInput({ rows: padToSplit([badRow({ [field]: 1.5 })]) }), SHA),
      ).toThrow(/must be a non-negative integer/);
    }
    const abstained = { adversarial: false, outcome: 'abstained' } as const;
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ ...abstained, identityCorrect: true })]) }),
        SHA,
      ),
    ).toThrow(/abstained row/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ ...abstained, identityCorrect: false, firstClauseCorrect: true })]) }),
        SHA,
      ),
    ).toThrow(/abstained row/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({
          rows: padToSplit([
            badRow({
              ...abstained,
              identityCorrect: false,
              firstClauseCorrect: false,
              monthYearCorrect: true,
            }),
          ]),
        }),
        SHA,
      ),
    ).toThrow(/abstained row/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ monthYearCorrect: false, monthYearMatched: false })]) }),
        SHA,
      ),
    ).toThrow(/disagrees with identity/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ replyTokens: 2, shapedTokens: 3, monthYearMatched: false })]) }),
        SHA,
      ),
    ).toThrow(/differs without a match/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ replyTokens: 2, shapedTokens: 3, monthYearMatched: true })]) }),
        SHA,
      ),
    ).toThrow(/exceeds replyTokens/);
    expect(() =>
      validateAnswerShapingInput(
        gateInput({ rows: padToSplit([badRow({ replyTokens: 1, shapedTokens: 1, monthYearMatched: true })]) }),
        SHA,
      ),
    ).toThrow(/cannot carry a month-year match/);
    const first = mixedRows()[0]!;
    expect(() => validateAnswerShapingInput(gateInput({ rows: padToSplit([first, first]) }), SHA)).toThrow(
      /duplicate row/,
    );
  });
});

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  COMPLETION_LOCOMO_CATEGORIES,
  COMPLETION_LOCOMO_CONFIG,
  COMPLETION_LOCOMO_GATE_METRIC,
  COMPLETION_LOCOMO_GATE_SCHEMA,
  COMPLETION_LOCOMO_LIMITATIONS,
  buildMemoryCompletionLocomoGate,
  checkMemoryCompletionLocomoGate,
  locomoCompletionFeatures,
  locomoCompletionSourceOf,
  locomoPackDias,
  memoryCompletionLocomoLines,
  parseLocomoEvidence,
  validateCompletionLocomoInput,
  type CompletionLocomoInput,
  type CompletionLocomoRow,
} from '../memory-locomo-completion-gate.js';

const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function sessions(): Map<number, Map<number, string>> {
  return new Map<number, Map<number, string>>([
    [1, new Map<number, string>([[1, 'alpha beta'], [2, 'gamma'], [3, 'delta epsilon'], [4, 'zeta eta'], [5, 'theta']])],
    [2, new Map<number, string>([[1, 'iota'], [2, 'kappa']])],
  ]);
}

function row(
  id: string,
  category: CompletionLocomoRow['category'],
  overrides: Partial<CompletionLocomoRow> = {},
): CompletionLocomoRow {
  return {
    id,
    category,
    correct: true,
    evidenceRefs: 3,
    malformedRefs: 0,
    missingRefs: 0,
    recovered: [0, 0, 0],
    addedTurns: [0, 0, 0],
    addedChars: [0, 0, 0],
    goldAdded: [0, 0, 0],
    newlyCompleted: [false, false, false],
    adjacentSessionRefs: 0,
    adjacentSessionChars: 0,
    questionSharedRefs: 0,
    ...overrides,
  };
}

function baseRows(): readonly CompletionLocomoRow[] {
  return [
    row('a', 1),
    row('b', 1, {
      correct: false,
      evidenceRefs: 4,
      malformedRefs: 1,
      missingRefs: 2,
      recovered: [1, 1, 2],
      addedTurns: [4, 8, 12],
      addedChars: [400, 900, 1600],
      goldAdded: [1, 1, 2],
      newlyCompleted: [false, false, true],
      adjacentSessionRefs: 1,
      adjacentSessionChars: 600,
      questionSharedRefs: 1,
    }),
    row('c', 4, { correct: false, evidenceRefs: 2, missingRefs: 2 }),
    row('d', 5, { correct: false, evidenceRefs: 0, malformedRefs: 1 }),
  ];
}

function input(overrides: Partial<CompletionLocomoInput> = {}): CompletionLocomoInput {
  return {
    schema: COMPLETION_LOCOMO_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-completion-gate.json', sha256: SHA },
    config: { ...COMPLETION_LOCOMO_CONFIG, offsets: [...COMPLETION_LOCOMO_CONFIG.offsets] as [number, number, number] },
    sources: [
      {
        arm: COMPLETION_LOCOMO_CONFIG.arm,
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-completion-gate -- --derive',
      },
    ],
    rows: baseRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-completion-gate module', () => {
  it('declares the schema, metric, config, categories and limitations', () => {
    expect(COMPLETION_LOCOMO_GATE_SCHEMA).toBe('microglia.memory-locomo-completion-gate/1');
    expect(COMPLETION_LOCOMO_GATE_METRIC).toBe('memory-locomo-completion@evidence-expansion/1');
    expect(COMPLETION_LOCOMO_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      offsets: [1, 2, 4],
      cap: 32,
    });
    expect(COMPLETION_LOCOMO_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(COMPLETION_LOCOMO_LIMITATIONS).toHaveLength(4);
    expect(COMPLETION_LOCOMO_LIMITATIONS.join(' ')).toContain('malformed');
  });

  it('reads coverage buckets, category gaps, expansion policies and headroom', () => {
    const record = buildMemoryCompletionLocomoGate(input(), SHA);
    expect(record.metric).toBe(COMPLETION_LOCOMO_GATE_METRIC);
    expect(record.config).toEqual(input().config);
    expect(record.sources).toEqual(input().sources);
    expect(record.reference).toEqual(['reference']);
    expect(record.notes).toEqual(['note']);
    expect(record.limitations).toEqual(COMPLETION_LOCOMO_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 4,
      evidenceRefs: 9,
      malformedRefs: 2,
      missingRefs: 4,
      itemsMissing: 2,
      coverage: {
        all: { n: 1, correct: 1, accuracy: 1 },
        partial: { n: 1, correct: 0, accuracy: 0 },
        none: { n: 1, correct: 0, accuracy: 0 },
        noEvidence: { n: 1, correct: 0, accuracy: 0 },
      },
      byCategory: [
        { category: 1, n: 2, evidenceRefs: 7, missingRefs: 2, itemsMissing: 1, correct: 1, accuracy: 0.5 },
        { category: 2, n: 0, evidenceRefs: 0, missingRefs: 0, itemsMissing: 0, correct: 0, accuracy: 0 },
        { category: 3, n: 0, evidenceRefs: 0, missingRefs: 0, itemsMissing: 0, correct: 0, accuracy: 0 },
        { category: 4, n: 1, evidenceRefs: 2, missingRefs: 2, itemsMissing: 1, correct: 0, accuracy: 0 },
        { category: 5, n: 1, evidenceRefs: 0, missingRefs: 0, itemsMissing: 0, correct: 0, accuracy: 0 },
      ],
      policies: [
        { name: 'neighbour1', limit: 1, recovered: 1, recoverShare: 0.25, itemsHelped: 1, newlyCompleted: 0, addedTurns: 4, addedChars: 400, goldAdded: 1, precision: 0.25, meanAddedCharsPerItem: 100 },
        { name: 'neighbour2', limit: 2, recovered: 1, recoverShare: 0.25, itemsHelped: 1, newlyCompleted: 0, addedTurns: 8, addedChars: 900, goldAdded: 1, precision: 0.125, meanAddedCharsPerItem: 225 },
        { name: 'neighbour4', limit: 4, recovered: 2, recoverShare: 0.5, itemsHelped: 1, newlyCompleted: 1, addedTurns: 12, addedChars: 1600, goldAdded: 2, precision: 0.1667, meanAddedCharsPerItem: 400 },
      ],
      adjacentSession: { recovered: 1, recoverShare: 0.25, itemsHelped: 1, addedChars: 600, meanAddedCharsPerItem: 150 },
      lexicalCeiling: { refs: 1, share: 0.25 },
      completionHeadroomPp: 50,
    });
    expect(record.verdicts).toEqual({
      everyItemLabelled: true,
      malformedRefsBelowOnePercent: false,
      mostMissingInMultiHop: false,
      accuracyTracksCoverage: false,
      completionHeadroomBelowFivePoints: false,
      neighbourRecoverBelowQuarter: false,
      neighbourPrecisionBelowOnePercent: false,
      neighbourAddsOverOneThousandChars: false,
      adjacentRecoversMoreThanNeighbour: false,
      adjacentAddsOverTenThousandChars: false,
      lexicalCeilingBelowHalf: true,
      replicationVerified: false,
    });
  });

  it('flips each verdict when its own rows move the other way', () => {
    const clean = buildMemoryCompletionLocomoGate(
      input({
        rows: [
          row('a', 1, { correct: true }),
          row('b', 1, { correct: true, evidenceRefs: 4, missingRefs: 1 }),
          row('b2', 1, { correct: false, evidenceRefs: 2, missingRefs: 1, recovered: [1, 1, 1], addedTurns: [1000, 1000, 1000], addedChars: [2000000, 2000000, 2000000], goldAdded: [20, 20, 20] }),
          row('c', 4, { correct: false, evidenceRefs: 1, missingRefs: 1 }),
        ],
      }),
      SHA,
    );
    expect(clean.verdicts).toMatchObject({
      malformedRefsBelowOnePercent: true,
      mostMissingInMultiHop: true,
      accuracyTracksCoverage: true,
      completionHeadroomBelowFivePoints: false,
      neighbourRecoverBelowQuarter: false,
      neighbourPrecisionBelowOnePercent: false,
      neighbourAddsOverOneThousandChars: true,
      adjacentAddsOverTenThousandChars: false,
    });
    expect(clean.readings.adjacentSession.recovered).toBe(0);
    expect(clean.readings.lexicalCeiling.share).toBe(0);

    const emptyRefs = buildMemoryCompletionLocomoGate(
      input({ rows: [row('a', 1, { evidenceRefs: 0, missingRefs: 0 })] }),
      SHA,
    );
    expect(emptyRefs.verdicts.accuracyTracksCoverage).toBe(false);
    expect(emptyRefs.verdicts.mostMissingInMultiHop).toBe(false);
    expect(emptyRefs.readings.policies[0]?.recoverShare).toBe(0);
    expect(emptyRefs.readings.adjacentSession.recoverShare).toBe(0);

    const adjacentHeavy = buildMemoryCompletionLocomoGate(
      input({
        rows: [
          row('a', 1, { correct: true }),
          row('b', 1, {
            correct: false,
            evidenceRefs: 2,
            missingRefs: 2,
            recovered: [1, 1, 1],
            adjacentSessionRefs: 2,
            adjacentSessionChars: 30000000,
          }),
        ],
      }),
      SHA,
    );
    expect(adjacentHeavy.verdicts.adjacentRecoversMoreThanNeighbour).toBe(true);
    expect(adjacentHeavy.verdicts.adjacentAddsOverTenThousandChars).toBe(true);
    expect(adjacentHeavy.verdicts.neighbourAddsOverOneThousandChars).toBe(false);
  });

  it('validates the input and rejects every malformed field', () => {
    const base = input();
    expect(validateCompletionLocomoInput(base, SHA)).toBe(base);
    expect(buildMemoryCompletionLocomoGate(input({ metric: 'custom@1' }), SHA).metric).toBe('custom@1');
    const expectInvalid = (
      mutate: (value: Record<string, unknown>) => unknown,
      pattern: RegExp,
    ): void => {
      const value = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      mutate(value);
      expect(() => validateCompletionLocomoInput(value, SHA)).toThrow(pattern);
    };
    expect(() => validateCompletionLocomoInput(null, SHA)).toThrow(/input must be an object/);
    expectInvalid((v) => (v['schema'] = 'other'), /schema must be/);
    expectInvalid((v) => (v['metric'] = ''), /metric must be/);
    expectInvalid((v) => (v['metric'] = 5), /metric must be/);
    expectInvalid((v) => (v['source'] = null), /source must be an object/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['path'] = ''), /source.path/);
    expectInvalid((v) => ((v['source'] as Record<string, unknown>)['sha256'] = 'b'.repeat(64)), /source.sha256/);
    expectInvalid((v) => (v['config'] = null), /config must be an object/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['lane'] = 'locomo'), /config.lane/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['arm'] = ''), /config.arm/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['offsets'] = [1, 2]), /config.offsets/);
    expectInvalid((v) => ((v['config'] as Record<string, unknown>)['cap'] = 16), /config.cap/);
    expectInvalid((v) => (v['sources'] = []), /sources must carry one entry/);
    expectInvalid((v) => (v['sources'] = [null]), /sources\[0\]/);
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['arm'] = 'other'),
      /sources\[0\].arm/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['record'] = ''),
      /sources\[0\].record/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['fixture'] = ''),
      /sources\[0\].fixture/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['derivedBy'] = ''),
      /sources\[0\].derivedBy/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['recordSha256'] = 'zz'),
      /recordSha256 must be a sha256 hex/,
    );
    expectInvalid(
      (v) => ((v['sources'] as Record<string, unknown>[])[0]!['fixtureSha256'] = 7),
      /fixtureSha256 must be a sha256 hex/,
    );
    expectInvalid((v) => (v['rows'] = []), /rows must be a non-empty list/);
    expectInvalid((v) => (v['rows'] = [null]), /row 0 must be an object/);
    expectInvalid((v) => ((v['rows'] as Record<string, unknown>[])[0]!['id'] = ''), /row 0\.id/);
    expectInvalid((v) => ((v['rows'] as Record<string, unknown>[])[1]!['id'] = 'a'), /repeats id/);
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['category'] = 0),
      /category must be 1\.\.5/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['correct'] = 'yes'),
      /correct must be a boolean/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['evidenceRefs'] = -1),
      /evidenceRefs/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['malformedRefs'] = 1.5),
      /malformedRefs/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['missingRefs'] = '1'),
      /missingRefs/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['missingRefs'] = 5),
      /missingRefs cannot exceed/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['adjacentSessionRefs'] = -1),
      /adjacentSessionRefs/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['adjacentSessionChars'] = 1.5),
      /adjacentSessionChars/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['questionSharedRefs'] = 'x'),
      /questionSharedRefs/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['recovered'] = [0, 0]),
      /recovered must be a list of three non-negative integers/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['addedTurns'] = [0, -1, 0]),
      /addedTurns must be a list of three non-negative integers/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['addedChars'] = 'x'),
      /addedChars must be a list of three non-negative integers/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['goldAdded'] = [0, 0, 1.5]),
      /goldAdded must be a list of three non-negative integers/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['newlyCompleted'] = [true, false]),
      /newlyCompleted must be a list of three booleans/,
    );
    expectInvalid(
      (v) => ((v['rows'] as Record<string, unknown>[])[0]!['newlyCompleted'] = [true, false, 'yes']),
      /newlyCompleted must be a list of three booleans/,
    );
    expectInvalid((v) => (v['reference'] = 'x'), /reference must be a list/);
    expectInvalid((v) => (v['notes'] = [1]), /notes must be a list/);
  });

  it('recomputes byte for byte and refuses a drifted record', () => {
    const record = buildMemoryCompletionLocomoGate(input(), SHA);
    expect(() => checkMemoryCompletionLocomoGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryCompletionLocomoGate({ ...record, metric: 'drifted' } as typeof record, input(), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkMemoryCompletionLocomoGate(null as unknown as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkMemoryCompletionLocomoGate({ ...record, schema: 'other' } as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validateCompletionLocomoInput(input(), 'b'.repeat(64))).toThrow(/source\.sha256/);
  });

  it('prints the reading lines and derives a source record', () => {
    const record = buildMemoryCompletionLocomoGate(input(), SHA);
    const lines = memoryCompletionLocomoLines(record);
    expect(lines).toHaveLength(13);
    expect(lines[0]).toContain('n=4 refs=9 malformed=2 missing=4 itemsMissing=2 headroomPp=50.0000');
    expect(lines[1]).toContain('coverage all=1@1.0000 partial=1@0.0000 none=1@0.0000 noEvidence=1');
    expect(lines[2]).toBe('[memory-locomo-completion] lexicalCeiling refs=1 share=0.2500');
    expect(lines[3]).toContain('category=1 n=2 refs=7 missing=2 itemsMissing=1 accuracy=0.5000');
    expect(lines[8]).toContain('policy=neighbour1 recovered=1 share=0.2500 helped=1 completed=0');
    expect(lines[10]).toContain('policy=neighbour4 recovered=2 share=0.5000');
    expect(lines[11]).toContain('adjacentSession recovered=1 share=0.2500 helped=1 chars=600 meanChars=150');
    expect(lines[12]).toContain('replicationVerified=false');
    expect(locomoCompletionSourceOf('fixture.json', 'bytes')).toEqual({
      path: 'fixture.json',
      sha256: sha256Hex('bytes'),
    });
  });

  it('parses evidence lists, unique pack ids and the two malformed tokens', () => {
    expect(parseLocomoEvidence(['D1:3; D1:4', ' D', 'D:11:26', 'D1:3', ''])).toEqual({
      valid: ['D1:3', 'D1:4'],
      malformed: 2,
    });
    expect(parseLocomoEvidence(['D9:1 D4:4 D4:6'])).toEqual({
      valid: ['D9:1', 'D4:4', 'D4:6'],
      malformed: 0,
    });
    const rendered =
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Caroline: alpha [D2:1 @ 2:00 pm on 9 June, 2023] Melanie: iota\n- [D1:1 @ 1:00 pm on 8 May, 2023] Caroline: repeat';
    expect(locomoPackDias(rendered)).toEqual(['D1:1', 'D2:1']);
    expect(locomoPackDias('plain text')).toEqual([]);
    expect(
      locomoPackDias(
        '[D @ 1:00 pm on 8 May, 2023] A: x [D1 @ 1:00 pm on 8 May, 2023] B: x ' +
          '[D1: @ 1:00 pm on 8 May, 2023] C: x [D1:1 @ ] D: x ' +
          '[D1:2 @ 1:00 pm on 8 May, 2023] E: ok [D1:3 @ 1:00 pm on 8 May, 2023',
      ),
    ).toEqual(['D1:2']);
  });

  it('measures neighbour, adjacent-session and lexical expansion on one pack', () => {
    const rendered =
      '- [D1:1 @ 1:00 pm on 8 May, 2023] Caroline: alpha beta [D2:1 @ 2:00 pm on 9 June, 2023] Melanie: iota';
    const first = locomoCompletionFeatures(
      rendered,
      'What delta?',
      ['Caroline', 'Melanie'],
      ['D1:1', 'D1:3', 'D1:5', 'D2:2'],
      sessions(),
    );
    expect(first).toEqual({
      evidenceRefs: 4,
      malformedRefs: 0,
      missingRefs: 3,
      recovered: [1, 2, 3],
      addedTurns: [2, 3, 5],
      addedChars: [10, 23, 36],
      goldAdded: [1, 2, 3],
      newlyCompleted: [false, false, true],
      adjacentSessionRefs: 0,
      adjacentSessionChars: 0,
      questionSharedRefs: 1,
    });
    const withThird = sessions();
    withThird.set(3, new Map<number, string>([[1, 'lambda']]));
    const second = locomoCompletionFeatures(
      rendered,
      'What delta?',
      ['Caroline', 'Melanie'],
      ['D1:1', 'D1:3', 'D1:5', 'D2:2', 'D3:1'],
      withThird,
    );
    expect(second.missingRefs).toBe(4);
    expect(second.newlyCompleted).toEqual([false, false, false]);
    expect(second.adjacentSessionRefs).toBe(1);
    expect(second.adjacentSessionChars).toBe(6);
    const capped = locomoCompletionFeatures(
      rendered,
      'What delta?',
      ['Caroline', 'Melanie'],
      ['D1:1', 'D1:3', 'D1:5', 'D2:2'],
      sessions(),
      { offsets: [1, 2, 4], cap: 2 },
    );
    expect(capped.recovered).toEqual([1, 1, 1]);
    expect(capped.addedTurns).toEqual([2, 2, 2]);
    expect(capped.newlyCompleted).toEqual([false, false, false]);
    const absentTurn = locomoCompletionFeatures(
      rendered,
      'What delta?',
      ['Caroline', 'Melanie'],
      ['D1:1', 'D9:9'],
      sessions(),
    );
    expect(absentTurn.missingRefs).toBe(1);
    expect(absentTurn.questionSharedRefs).toBe(0);
    const middle = locomoCompletionFeatures(
      '- [D1:3 @ 1:00 pm on 8 May, 2023] Caroline: delta epsilon',
      'What delta?',
      ['Caroline', 'Melanie'],
      ['D1:1', 'D1:4'],
      sessions(),
    );
    expect(middle.addedTurns).toEqual([2, 4, 4]);
    expect(middle.recovered).toEqual([1, 2, 2]);
    const absentSession = locomoCompletionFeatures(
      '- [D9:1 @ 1:00 pm on 8 May, 2023] Caroline: alpha',
      'What delta?',
      ['Caroline', 'Melanie'],
      [],
      sessions(),
    );
    expect(absentSession.missingRefs).toBe(0);
    expect(absentSession.addedTurns).toEqual([0, 0, 0]);
    const nothing = locomoCompletionFeatures(
      'plain pack without markers',
      'What?',
      ['Caroline', 'Melanie'],
      [],
      sessions(),
    );
    expect(nothing).toEqual({
      evidenceRefs: 0,
      malformedRefs: 0,
      missingRefs: 0,
      recovered: [0, 0, 0],
      addedTurns: [0, 0, 0],
      addedChars: [0, 0, 0],
      goldAdded: [0, 0, 0],
      newlyCompleted: [false, false, false],
      adjacentSessionRefs: 0,
      adjacentSessionChars: 0,
      questionSharedRefs: 0,
    });
  });
});

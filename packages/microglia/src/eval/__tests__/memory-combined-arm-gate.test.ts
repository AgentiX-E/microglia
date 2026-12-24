import { describe, expect, it } from 'vitest';
import {
  COMBINED_ARM_CONFIG,
  COMBINED_ARM_GATE_METRIC,
  COMBINED_ARM_GATE_SCHEMA,
  COMBINED_ARM_LIMITATIONS,
  buildMemoryCombinedArmGate,
  checkMemoryCombinedArmGate,
  combinedArmSourceOf,
  memoryCombinedArmLines,
  validateCombinedArmInput,
  type CombinedArmBilling,
  type CombinedArmInput,
  type CombinedArmRow,
} from '../memory-combined-arm-gate.js';

const SHA = 'a'.repeat(64);

function billing(overrides: Partial<CombinedArmBilling> = {}): CombinedArmBilling {
  return {
    record: 'eval/results/r.json',
    sha256: 'b'.repeat(64),
    arm: 'arm',
    calls: 10,
    promptTokens: 1000,
    cachedTokens: 20,
    completionTokens: 30,
    llmCny: 2,
    coldAdjustedCny: 2.5,
    embeddingTokens: 0,
    embeddingCalls: 0,
    embeddingCny: 0,
    ...overrides,
  };
}

function row(overrides: Partial<CombinedArmRow> = {}): CombinedArmRow {
  return {
    id: 'a',
    questionType: 'knowledge-update',
    lexicalCorrect: true,
    hybridCorrect: true,
    polarityCorrect: true,
    combinedCorrect: true,
    ...overrides,
  };
}

function rows(): readonly CombinedArmRow[] {
  return [
    row(),
    row({
      id: 'b',
      questionType: 'multi-session',
      lexicalCorrect: false,
      hybridCorrect: true,
      polarityCorrect: true,
      combinedCorrect: true,
    }),
    row({
      id: 'c',
      questionType: 'multi-session',
      lexicalCorrect: false,
      hybridCorrect: false,
      polarityCorrect: true,
      combinedCorrect: true,
    }),
    row({
      id: 'd',
      questionType: 'temporal-reasoning',
      lexicalCorrect: true,
      hybridCorrect: false,
      polarityCorrect: false,
      combinedCorrect: false,
    }),
    row({
      id: 'e',
      questionType: 'knowledge-update',
      lexicalCorrect: false,
      hybridCorrect: false,
      polarityCorrect: false,
      combinedCorrect: false,
    }),
  ];
}

function input(overrides: Partial<CombinedArmInput> = {}): CombinedArmInput {
  return {
    schema: COMBINED_ARM_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-combined-arm-gate.json', sha256: SHA },
    config: COMBINED_ARM_CONFIG,
    fixture: { path: 'longmemeval-full.json', sha256: 'c'.repeat(64), tasks: 5, model: 'deepseek-flash', judge: true },
    arms: {
      lexical: billing({ arm: 'lexical', llmCny: 2, coldAdjustedCny: 2.5 }),
      hybrid: billing({
        arm: 'hybrid',
        llmCny: 2,
        coldAdjustedCny: 2.6,
        embeddingTokens: 100,
        embeddingCalls: 2,
        embeddingCny: 3.1,
      }),
      polarity: billing({ arm: 'polarity', llmCny: 2.8, coldAdjustedCny: 2.9 }),
      combined: billing({
        arm: 'combined',
        llmCny: 2.4,
        coldAdjustedCny: 2.8,
        embeddingTokens: 100,
        embeddingCalls: 2,
        embeddingCny: 3.1,
      }),
    },
    rows: rows(),
    reference: ['ref'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory combined-arm gate', () => {
  it('prices the four arms and pairs the combined arm on the same rows', () => {
    const record = buildMemoryCombinedArmGate(input(), SHA);
    expect(record.schema).toBe(COMBINED_ARM_GATE_SCHEMA);
    expect(record.metric).toBe(COMBINED_ARM_GATE_METRIC);
    expect(record.config).toEqual(COMBINED_ARM_CONFIG);
    expect(record.limitations).toEqual(COMBINED_ARM_LIMITATIONS);
    expect(record.readings.arms.lexical).toEqual({
      arm: 'lexical',
      record: 'eval/results/r.json',
      planned: 5,
      correct: 2,
      accuracy: 0.4,
      llmCny: 2,
      coldAdjustedCny: 2.5,
      embeddingCny: 0,
      totalCny: 2,
      coldTotalCny: 2.5,
    });
    expect(record.readings.arms.hybrid.totalCny).toBe(5.1);
    expect(record.readings.arms.polarity).toMatchObject({ correct: 3, accuracy: 0.6, totalCny: 2.8 });
    expect(record.readings.arms.combined).toMatchObject({
      correct: 3,
      accuracy: 0.6,
      totalCny: 5.5,
      coldTotalCny: 5.9,
    });
    expect(record.readings.pairings.combinedVsPolarity).toEqual({
      from: COMBINED_ARM_CONFIG.polarityArm,
      to: COMBINED_ARM_CONFIG.combinedArm,
      n: 5,
      bothCorrect: 3,
      fromOnly: 0,
      toOnly: 0,
      bothWrong: 2,
      gains: 0,
      losses: 0,
      deltaPp: 0,
      mcnemarP: 1,
      fromAccuracy: 0.6,
      toAccuracy: 0.6,
    });
    expect(record.readings.pairings.combinedVsHybrid).toMatchObject({
      bothCorrect: 2,
      fromOnly: 0,
      toOnly: 1,
      bothWrong: 2,
    });
    expect(record.readings.pairings.combinedVsLexical).toMatchObject({
      bothCorrect: 1,
      fromOnly: 1,
      toOnly: 2,
      bothWrong: 1,
    });
    expect(record.readings.strata).toEqual([
      {
        questionType: 'knowledge-update',
        n: 2,
        lexicalCorrect: 1,
        hybridCorrect: 1,
        polarityCorrect: 1,
        combinedCorrect: 1,
      },
      {
        questionType: 'multi-session',
        n: 2,
        lexicalCorrect: 0,
        hybridCorrect: 1,
        polarityCorrect: 2,
        combinedCorrect: 2,
      },
      {
        questionType: 'temporal-reasoning',
        n: 1,
        lexicalCorrect: 1,
        hybridCorrect: 0,
        polarityCorrect: 0,
        combinedCorrect: 0,
      },
    ]);
    expect(record.readings.cost).toEqual({
      combinedEmbeddingCny: 3.1,
      combinedTotalCny: 5.5,
      polarityTotalCny: 2.8,
      combinedSurchargeCny: 2.7,
      combinedColdSurchargeCny: 3,
      combinedCostMultiple: 1.9643,
      combinedEmbeddingShare: 0.5636,
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      fixtureTasksComplete: false,
      combinedAccuracyAboveLexical: true,
      combinedAccuracyEqualsPolarity: true,
      combinedVsPolarityNotSignificant: true,
      combinedVsPolarityNetZero: true,
      combinedVsLexicalSignificant: false,
      combinedVsHybridNotSignificant: true,
      combinedEmbeddingMatchesHybrid: true,
      combinedCostsMoreThanPolarity: true,
      shippingDefaultStaysPolarity: true,
      replicationVerified: false,
    });
    const lines = memoryCombinedArmLines(record);
    expect(lines).toHaveLength(13);
    expect(lines[0]).toBe('[memory-combined-arm] n=5 fixture=cccccccc');
    expect(lines[1]).toContain('arm=lexical lexical correct=2/5=0.4000');
    expect(lines[4]).toContain('arm=combined combined correct=3/5=0.6000');
    expect(lines[4]).toContain('embeddingCny=3.1000 totalCny=5.5000');
    expect(lines[5]).toContain('pairing=combinedVsPolarity gains=0 losses=0 deltaPp=0.0000 p=1.0000');
    expect(lines[8]).toContain('cost combinedSurchargeCny=2.7000');
    expect(lines[9]).toBe(
      '[memory-combined-arm] stratum=knowledge-update n=2 lexical=1 hybrid=1 polarity=1 combined=1',
    );
    expect(lines[12]).toContain('replicationVerified=false');
  });

  it('flips the cost and equality verdicts when the combined arm adds accuracy or loses its embedding', () => {
    const base = input();
    const stronger = buildMemoryCombinedArmGate(
      {
        ...base,
        metric: 'custom-metric',
        fixture: { ...base.fixture, tasks: 4 },
        arms: {
          ...base.arms,
          combined: billing({
            arm: 'combined',
            llmCny: 1.5,
            coldAdjustedCny: 1.5,
            embeddingTokens: 0,
            embeddingCalls: 0,
            embeddingCny: 0,
          }),
        },
        rows: rows().map((entry) => (entry.id === 'e' ? { ...entry, combinedCorrect: true } : entry)),
      },
      SHA,
    );
    expect(stronger.metric).toBe('custom-metric');
    expect(stronger.verdicts.rowsAligned).toBe(false);
    expect(stronger.verdicts.combinedAccuracyEqualsPolarity).toBe(false);
    expect(stronger.verdicts.combinedEmbeddingMatchesHybrid).toBe(false);
    expect(stronger.verdicts.combinedCostsMoreThanPolarity).toBe(false);
    expect(stronger.verdicts.shippingDefaultStaysPolarity).toBe(false);
    expect(stronger.readings.pairings.combinedVsPolarity).toMatchObject({
      gains: 1,
      losses: 0,
      deltaPp: 20,
      mcnemarP: 1,
    });
    expect(stronger.readings.cost.combinedSurchargeCny).toBeLessThan(0);
  });

  it('validates the fixture input and detects drifted records', () => {
    const record = buildMemoryCombinedArmGate(input(), SHA);
    expect(() => validateCombinedArmInput(input(), SHA)).not.toThrow();
    expect(() => checkMemoryCombinedArmGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryCombinedArmGate({ ...record, metric: 'drifted' } as typeof record, input(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryCombinedArmGate(null as unknown as typeof record, input(), SHA)).toThrow(
      /schema mismatch/,
    );
    const configCase = (config: unknown) => input({ config: config as CombinedArmInput['config'] });
    expect(() => validateCombinedArmInput(input({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateCombinedArmInput(input({ source: { path: 'x', sha256: 'd'.repeat(64) } }), SHA),
    ).toThrow(/source\.sha256/);
    expect(() => validateCombinedArmInput(configCase(null), SHA)).toThrow(/config must be/);
    expect(() => validateCombinedArmInput(configCase({ ...COMBINED_ARM_CONFIG, lane: 'other' }), SHA)).toThrow(
      /config\.lane/,
    );
    expect(() =>
      validateCombinedArmInput(configCase({ ...COMBINED_ARM_CONFIG, combinedArm: 'other' }), SHA),
    ).toThrow(/config arms/);
    const fixtureCase = (fixture: unknown) => input({ fixture: fixture as CombinedArmInput['fixture'] });
    expect(() => validateCombinedArmInput(fixtureCase(null), SHA)).toThrow(/fixture must be/);
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, path: '' }), SHA)).toThrow(
      /fixture\.path/,
    );
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, sha256: 'bad' }), SHA)).toThrow(
      /fixture\.sha256/,
    );
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, tasks: 0 }), SHA)).toThrow(
      /fixture\.tasks/,
    );
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, tasks: 1.5 }), SHA)).toThrow(
      /fixture\.tasks/,
    );
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, model: '' }), SHA)).toThrow(
      /fixture\.model/,
    );
    expect(() => validateCombinedArmInput(fixtureCase({ ...input().fixture, judge: 'yes' }), SHA)).toThrow(
      /fixture\.judge/,
    );
    const armsCase = (arms: unknown) => input({ arms: arms as CombinedArmInput['arms'] });
    expect(() => validateCombinedArmInput(armsCase(null), SHA)).toThrow(/arms must be/);
    expect(() => validateCombinedArmInput(armsCase({ ...input().arms, lexical: null }), SHA)).toThrow(
      /arms\.lexical must be/,
    );
    expect(() => validateCombinedArmInput(armsCase({ ...input().arms, combined: null }), SHA)).toThrow(
      /arms\.combined must be/,
    );
    const armCase = (patch: Record<string, unknown>) => {
      const base = input();
      return armsCase({ ...base.arms, combined: { ...base.arms.combined, ...patch } });
    };
    expect(() => validateCombinedArmInput(armCase({ record: '' }), SHA)).toThrow(/arms\.combined\.record/);
    expect(() => validateCombinedArmInput(armCase({ sha256: 'bad' }), SHA)).toThrow(/arms\.combined\.sha256/);
    expect(() => validateCombinedArmInput(armCase({ arm: '' }), SHA)).toThrow(/arms\.combined\.arm/);
    expect(() => validateCombinedArmInput(armCase({ calls: -1 }), SHA)).toThrow(/arms\.combined\.calls/);
    expect(() => validateCombinedArmInput(armCase({ embeddingTokens: 1.5 }), SHA)).toThrow(
      /arms\.combined\.embeddingTokens/,
    );
    expect(() => validateCombinedArmInput(armCase({ llmCny: 'two' }), SHA)).toThrow(/arms\.combined\.llmCny/);
    expect(() => validateCombinedArmInput(armCase({ embeddingCny: -1 }), SHA)).toThrow(
      /arms\.combined\.embeddingCny/,
    );
    expect(() => validateCombinedArmInput(input({ reference: [1 as unknown as string] }), SHA)).toThrow(
      /reference/,
    );
    expect(() => validateCombinedArmInput(input({ notes: 'x' as unknown as readonly string[] }), SHA)).toThrow(
      /notes/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [] }), SHA)).toThrow(/non-empty/);
    const badRow = (patch: Record<string, unknown>) => ({ ...rows()[0]!, ...patch }) as unknown as CombinedArmRow;
    expect(() => validateCombinedArmInput(input({ rows: [null as unknown as CombinedArmRow] }), SHA)).toThrow(
      /row must be an object/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row\.id/);
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ questionType: 'other' })] }), SHA)).toThrow(
      /unknown questionType/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ questionType: 7 })] }), SHA)).toThrow(
      /unknown questionType/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ lexicalCorrect: 'yes' })] }), SHA)).toThrow(
      /lexicalCorrect/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ hybridCorrect: 1 })] }), SHA)).toThrow(
      /hybridCorrect/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ polarityCorrect: null })] }), SHA)).toThrow(
      /polarityCorrect/,
    );
    expect(() => validateCombinedArmInput(input({ rows: [badRow({ combinedCorrect: 'yes' })] }), SHA)).toThrow(
      /combinedCorrect/,
    );
    const first = rows()[0]!;
    expect(() => validateCombinedArmInput(input({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });

  it('hashes a fixture source through the committed helper', () => {
    expect(combinedArmSourceOf('eval/fixtures/memory-combined-arm-gate.json', '{}')).toEqual({
      path: 'eval/fixtures/memory-combined-arm-gate.json',
      sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    });
  });
});

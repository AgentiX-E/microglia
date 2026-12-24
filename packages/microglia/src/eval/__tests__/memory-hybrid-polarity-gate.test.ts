import { describe, expect, it } from 'vitest';
import {
  HYBRID_POLARITY_CONFIG,
  HYBRID_POLARITY_GATE_METRIC,
  HYBRID_POLARITY_GATE_SCHEMA,
  HYBRID_POLARITY_LIMITATIONS,
  buildMemoryHybridPolarityGate,
  checkMemoryHybridPolarityGate,
  hybridPolaritySourceOf,
  memoryHybridPolarityLines,
  validateHybridPolarityInput,
  type HybridArmBilling,
  type HybridPolarityInput,
  type HybridPolarityRow,
} from '../memory-hybrid-polarity-gate.js';

const SHA = 'a'.repeat(64);

function billing(overrides: Partial<HybridArmBilling> = {}): HybridArmBilling {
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

function row(overrides: Partial<HybridPolarityRow> = {}): HybridPolarityRow {
  return {
    id: 'a',
    questionType: 'knowledge-update',
    lexicalCorrect: true,
    hybridCorrect: true,
    polarityCorrect: true,
    ...overrides,
  };
}

function rows(): readonly HybridPolarityRow[] {
  return [
    row(),
    row({ id: 'b', questionType: 'multi-session', lexicalCorrect: false, hybridCorrect: true, polarityCorrect: true }),
    row({ id: 'c', questionType: 'multi-session', lexicalCorrect: false, hybridCorrect: false, polarityCorrect: true }),
    row({ id: 'd', questionType: 'temporal-reasoning', lexicalCorrect: true, hybridCorrect: false, polarityCorrect: false }),
    row({ id: 'e', questionType: 'knowledge-update', lexicalCorrect: false, hybridCorrect: false, polarityCorrect: false }),
  ];
}

function input(overrides: Partial<HybridPolarityInput> = {}): HybridPolarityInput {
  return {
    schema: HYBRID_POLARITY_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-hybrid-polarity-gate.json', sha256: SHA },
    config: HYBRID_POLARITY_CONFIG,
    fixture: { path: 'longmemeval-full.json', sha256: 'c'.repeat(64), tasks: 5, model: 'deepseek-flash', judge: true },
    arms: {
      lexical: billing({ arm: 'lexical', llmCny: 2, coldAdjustedCny: 2.5 }),
      hybrid: billing({ arm: 'hybrid', llmCny: 2, coldAdjustedCny: 2.6, embeddingTokens: 100, embeddingCalls: 2, embeddingCny: 3.1 }),
      polarity: billing({ arm: 'polarity', llmCny: 2.8, coldAdjustedCny: 2.9 }),
    },
    rows: rows(),
    reference: ['ref'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory hybrid-polarity gate', () => {
  it('prices the three arms and pairs them on the same rows', () => {
    const record = buildMemoryHybridPolarityGate(input(), SHA);
    expect(record.schema).toBe(HYBRID_POLARITY_GATE_SCHEMA);
    expect(record.metric).toBe(HYBRID_POLARITY_GATE_METRIC);
    expect(record.config).toEqual(HYBRID_POLARITY_CONFIG);
    expect(record.limitations).toEqual(HYBRID_POLARITY_LIMITATIONS);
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
    expect(record.readings.arms.hybrid.coldTotalCny).toBe(5.7);
    expect(record.readings.arms.polarity).toMatchObject({ correct: 3, accuracy: 0.6, totalCny: 2.8, coldTotalCny: 2.9 });
    expect(record.readings.pairings.polarityVsLexical).toEqual({
      from: HYBRID_POLARITY_CONFIG.lexicalArm,
      to: HYBRID_POLARITY_CONFIG.polarityArm,
      n: 5,
      bothCorrect: 1,
      fromOnly: 1,
      toOnly: 2,
      bothWrong: 1,
      gains: 2,
      losses: 1,
      deltaPp: 20,
      mcnemarP: 1,
      fromAccuracy: 0.4,
      toAccuracy: 0.6,
    });
    expect(record.readings.pairings.hybridVsLexical).toMatchObject({ bothCorrect: 1, fromOnly: 1, toOnly: 1, bothWrong: 2 });
    expect(record.readings.pairings.polarityVsHybrid).toMatchObject({ bothCorrect: 2, fromOnly: 0, toOnly: 1, bothWrong: 2 });
    expect(record.readings.strata).toEqual([
      { questionType: 'knowledge-update', n: 2, lexicalCorrect: 1, hybridCorrect: 1, polarityCorrect: 1 },
      { questionType: 'multi-session', n: 2, lexicalCorrect: 0, hybridCorrect: 1, polarityCorrect: 2 },
      { questionType: 'temporal-reasoning', n: 1, lexicalCorrect: 1, hybridCorrect: 0, polarityCorrect: 0 },
    ]);
    expect(record.readings.cost).toEqual({
      hybridEmbeddingCny: 3.1,
      hybridTotalCny: 5.1,
      polarityTotalCny: 2.8,
      hybridSurchargeCny: 2.3,
      hybridColdSurchargeCny: 2.8,
      hybridCostMultiple: 1.8214,
      hybridEmbeddingShare: 0.6078,
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      fixtureTasksComplete: false,
      polarityAccuracyAboveHybrid: true,
      polarityAccuracyAboveLexical: true,
      hybridAccuracyAboveLexical: false,
      polarityVsHybridNotSignificant: true,
      polarityVsLexicalSignificant: false,
      hybridVsLexicalNotSignificant: true,
      hybridPaysEmbedding: true,
      polarityCheaperThanHybrid: true,
      replicationVerified: false,
    });
    const lines = memoryHybridPolarityLines(record);
    expect(lines).toHaveLength(12);
    expect(lines[0]).toBe('[memory-hybrid-polarity] n=5 fixture=cccccccc');
    expect(lines[1]).toContain('arm=lexical lexical correct=2/5=0.4000');
    expect(lines[2]).toContain('embeddingCny=3.1000');
    expect(lines[4]).toContain('pairing=polarityVsLexical gains=2 losses=1 deltaPp=20.0000 p=1.0000');
    expect(lines[8]).toBe(
      '[memory-hybrid-polarity] stratum=knowledge-update n=2 lexical=1 hybrid=1 polarity=1',
    );
    expect(lines[11]).toContain('replicationVerified=false');
  });

  it('flips the cost and alignment verdicts when the polarity arm carries an embedding bill', () => {
    const base = input();
    const expensive = buildMemoryHybridPolarityGate(
      {
        ...base,
        metric: 'custom-metric',
        fixture: { ...base.fixture, tasks: 4 },
        arms: {
          ...base.arms,
          hybrid: billing({ arm: 'hybrid', llmCny: 2, coldAdjustedCny: 2, embeddingCny: 0 }),
          polarity: billing({ arm: 'polarity', llmCny: 2, coldAdjustedCny: 2, embeddingCny: 1 }),
        },
      },
      SHA,
    );
    expect(expensive.metric).toBe('custom-metric');
    expect(expensive.verdicts.rowsAligned).toBe(false);
    expect(expensive.verdicts.hybridPaysEmbedding).toBe(false);
    expect(expensive.verdicts.polarityCheaperThanHybrid).toBe(false);
    expect(expensive.readings.cost.hybridSurchargeCny).toBe(-1);
  });

  it('validates the fixture input and detects drifted records', () => {
    const record = buildMemoryHybridPolarityGate(input(), SHA);
    expect(() => validateHybridPolarityInput(input(), SHA)).not.toThrow();
    expect(() => checkMemoryHybridPolarityGate(record, input(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryHybridPolarityGate({ ...record, metric: 'drifted' } as typeof record, input(), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkMemoryHybridPolarityGate(null as unknown as typeof record, input(), SHA),
    ).toThrow(/schema mismatch/);
    const configCase = (config: unknown) => input({ config: config as HybridPolarityInput['config'] });
    expect(() => validateHybridPolarityInput(input({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateHybridPolarityInput(input({ source: { path: 'x', sha256: 'd'.repeat(64) } }), SHA),
    ).toThrow(/source\.sha256/);
    expect(() => validateHybridPolarityInput(configCase(null), SHA)).toThrow(/config must be/);
    expect(() => validateHybridPolarityInput(configCase({ ...HYBRID_POLARITY_CONFIG, lane: 'other' }), SHA)).toThrow(
      /config\.lane/,
    );
    expect(() =>
      validateHybridPolarityInput(configCase({ ...HYBRID_POLARITY_CONFIG, polarityArm: 'other' }), SHA),
    ).toThrow(/config arms/);
    const fixtureCase = (fixture: unknown) => input({ fixture: fixture as HybridPolarityInput['fixture'] });
    expect(() => validateHybridPolarityInput(fixtureCase(null), SHA)).toThrow(/fixture must be/);
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, path: '' }), SHA)).toThrow(
      /fixture\.path/,
    );
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, sha256: 'bad' }), SHA)).toThrow(
      /fixture\.sha256/,
    );
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, tasks: 0 }), SHA)).toThrow(
      /fixture\.tasks/,
    );
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, tasks: 1.5 }), SHA)).toThrow(
      /fixture\.tasks/,
    );
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, model: '' }), SHA)).toThrow(
      /fixture\.model/,
    );
    expect(() => validateHybridPolarityInput(fixtureCase({ ...input().fixture, judge: 'yes' }), SHA)).toThrow(
      /fixture\.judge/,
    );
    const armsCase = (arms: unknown) => input({ arms: arms as HybridPolarityInput['arms'] });
    expect(() => validateHybridPolarityInput(armsCase(null), SHA)).toThrow(/arms must be/);
    expect(() => validateHybridPolarityInput(armsCase({ ...input().arms, lexical: null }), SHA)).toThrow(
      /arms\.lexical must be/,
    );
    const armCase = (patch: Record<string, unknown>) => {
      const base = input();
      return armsCase({ ...base.arms, lexical: { ...base.arms.lexical, ...patch } });
    };
    expect(() => validateHybridPolarityInput(armCase({ record: '' }), SHA)).toThrow(/arms\.lexical\.record/);
    expect(() => validateHybridPolarityInput(armCase({ sha256: 'bad' }), SHA)).toThrow(/arms\.lexical\.sha256/);
    expect(() => validateHybridPolarityInput(armCase({ arm: '' }), SHA)).toThrow(/arms\.lexical\.arm/);
    expect(() => validateHybridPolarityInput(armCase({ calls: -1 }), SHA)).toThrow(/arms\.lexical\.calls/);
    expect(() => validateHybridPolarityInput(armCase({ embeddingTokens: 1.5 }), SHA)).toThrow(
      /arms\.lexical\.embeddingTokens/,
    );
    expect(() => validateHybridPolarityInput(armCase({ llmCny: 'two' }), SHA)).toThrow(/arms\.lexical\.llmCny/);
    expect(() => validateHybridPolarityInput(armCase({ embeddingCny: -1 }), SHA)).toThrow(/arms\.lexical\.embeddingCny/);
    expect(() =>
      validateHybridPolarityInput(input({ reference: [1 as unknown as string] }), SHA),
    ).toThrow(/reference/);
    expect(() => validateHybridPolarityInput(input({ notes: 'x' as unknown as readonly string[] }), SHA)).toThrow(
      /notes/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [] }), SHA)).toThrow(/non-empty/);
    const badRow = (patch: Record<string, unknown>) =>
      ({ ...rows()[0]!, ...patch }) as unknown as HybridPolarityRow;
    expect(() => validateHybridPolarityInput(input({ rows: [null as unknown as HybridPolarityRow] }), SHA)).toThrow(
      /row must be an object/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row\.id/);
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ questionType: 'other' })] }), SHA)).toThrow(
      /unknown questionType/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ questionType: 7 })] }), SHA)).toThrow(
      /unknown questionType/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ lexicalCorrect: 'yes' })] }), SHA)).toThrow(
      /lexicalCorrect/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ hybridCorrect: 1 })] }), SHA)).toThrow(
      /hybridCorrect/,
    );
    expect(() => validateHybridPolarityInput(input({ rows: [badRow({ polarityCorrect: null })] }), SHA)).toThrow(
      /polarityCorrect/,
    );
    const first = rows()[0]!;
    expect(() => validateHybridPolarityInput(input({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });

  it('hashes a fixture source through the committed helper', () => {
    expect(hybridPolaritySourceOf('eval/fixtures/memory-hybrid-polarity-gate.json', '{}')).toEqual({
      path: 'eval/fixtures/memory-hybrid-polarity-gate.json',
      sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    });
  });
});

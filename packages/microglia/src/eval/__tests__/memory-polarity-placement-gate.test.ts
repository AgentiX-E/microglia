import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_PLACEMENT_CONFIG,
  POLARITY_PLACEMENT_GATE_METRIC,
  POLARITY_PLACEMENT_GATE_SCHEMA,
  POLARITY_PLACEMENT_LIMITATIONS,
  buildMemoryPolarityPlacementGate,
  checkMemoryPolarityPlacementGate,
  memoryPolarityPlacementLines,
  polarityPlacementSourceOf,
  validatePolarityPlacementInput,
  type PlacementArmBilling,
  type PlacementRow,
  type PolarityPlacementGateInput,
} from '../memory-polarity-placement-gate.js';

const SHA = 'a'.repeat(64);

function billing(arm: string, overrides: Partial<PlacementArmBilling> = {}): PlacementArmBilling {
  return {
    record: `eval/results/${arm}.json`,
    sha256: SHA,
    arm,
    calls: 1000,
    promptTokens: 1_000_000,
    cachedTokens: 0,
    completionTokens: 100_000,
    llmCny: 2,
    coldAdjustedCny: 3,
    embeddingTokens: 0,
    embeddingCalls: 0,
    embeddingCny: 0,
    ...overrides,
  };
}

function smallRows(): readonly PlacementRow[] {
  return [
    { id: 'a', baselineCorrect: true, headCorrect: true, tailCorrect: true, stratum: true },
    { id: 'b', baselineCorrect: true, headCorrect: false, tailCorrect: true, stratum: true },
    { id: 'c', baselineCorrect: false, headCorrect: true, tailCorrect: true, stratum: false },
    { id: 'd', baselineCorrect: false, headCorrect: false, tailCorrect: true, stratum: false },
  ];
}

function smallInput(overrides: Partial<PolarityPlacementGateInput> = {}): PolarityPlacementGateInput {
  const c = POLARITY_PLACEMENT_CONFIG;
  return {
    schema: POLARITY_PLACEMENT_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-polarity-placement-gate.json', sha256: SHA },
    config: { ...c },
    arms: {
      baseline: billing(c.baselineArm, { cachedTokens: 300_000, coldAdjustedCny: 3 }),
      head: billing(c.headArm, { promptTokens: 1_010_000, cachedTokens: 10_000, llmCny: 2.3, coldAdjustedCny: 3.05 }),
      tail: billing(c.tailArm, { promptTokens: 1_020_000, cachedTokens: 0, llmCny: 2.2, coldAdjustedCny: 3.02 }),
    },
    rows: smallRows(),
    cache: {
      priorRecord: 'eval/results/prior.json',
      priorArm: 'cortex-notes-window-stem-time',
      priorTasks: 100,
      sharedPrompts: 84,
      sharedCachedTokens: 276_093,
    },
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-polarity-placement-gate module', () => {
  it('declares schema, metric and the limitation lines', () => {
    expect(POLARITY_PLACEMENT_GATE_SCHEMA).toBe('microglia.memory-polarity-placement-gate/1');
    expect(POLARITY_PLACEMENT_GATE_METRIC).toBe('memory-polarity-placement@frame-order-ablation/1');
    expect(POLARITY_PLACEMENT_LIMITATIONS).toHaveLength(4);
    expect(POLARITY_PLACEMENT_LIMITATIONS.join(' ')).toContain('warm-cache');
    expect(POLARITY_PLACEMENT_CONFIG.tailArm).toBe('cortex-notes-window-stem-time-polarity-tail');
  });

  it('summarises the three arms, the three pairings and the stratum', () => {
    const record = buildMemoryPolarityPlacementGate(smallInput(), SHA);
    expect(record.arms.baseline).toMatchObject({ correct: 2, accuracy: 0.5, cachedShare: 0.3, totalCny: 2 });
    expect(record.arms.head).toMatchObject({ correct: 2, accuracy: 0.5, cachedShare: 0.0099, totalCny: 2.3 });
    expect(record.arms.tail).toMatchObject({ correct: 4, accuracy: 1, cachedShare: 0, totalCny: 2.2 });
    expect(record.pairings.headVsBaseline).toMatchObject({
      bothCorrect: 1, fromOnly: 1, toOnly: 1, bothWrong: 1, deltaPp: 0, mcnemarP: 1,
    });
    expect(record.pairings.tailVsBaseline).toMatchObject({
      bothCorrect: 2, fromOnly: 0, toOnly: 2, bothWrong: 0, deltaPp: 50, mcnemarP: 0.5,
    });
    expect(record.pairings.tailVsHead).toMatchObject({
      bothCorrect: 2, fromOnly: 0, toOnly: 2, bothWrong: 0, deltaPp: 50, mcnemarP: 0.5,
    });
    expect(record.stratum.stratum).toBe('knowledge-update');
    expect(record.stratum.n).toBe(2);
    expect(record.stratum.headVsBaseline).toMatchObject({
      bothCorrect: 1, fromOnly: 1, toOnly: 0, bothWrong: 0, deltaPp: -50, mcnemarP: 1,
      fromAccuracy: 1, toAccuracy: 0.5,
    });
    expect(record.stratum.tailVsBaseline).toMatchObject({
      bothCorrect: 2, fromOnly: 0, toOnly: 0, bothWrong: 0, deltaPp: 0, mcnemarP: 1,
    });
    expect(record.stratum.tailVsHead).toMatchObject({
      bothCorrect: 1, fromOnly: 0, toOnly: 1, bothWrong: 0, deltaPp: 50, mcnemarP: 1,
    });
  });

  it('prices the cold-adjusted bills and records the frame and ordering verdicts', () => {
    const record = buildMemoryPolarityPlacementGate(smallInput(), SHA);
    expect(record.cost).toEqual({
      baselineColdCny: 3,
      headColdCny: 3.05,
      tailColdCny: 3.02,
      headColdGapCny: 0.05,
      tailColdGapCny: 0.02,
      headColdGapShare: 0.0167,
      tailColdGapShare: 0.0067,
      baselineCachedShare: 0.3,
      headCachedShare: 0.0099,
      tailCachedShare: 0,
    });
    expect(record.verdicts).toEqual({
      headAccuracyAboveBaseline: false,
      headDeltaSignificant: false,
      tailAccuracyAboveBaseline: true,
      tailDeltaSignificant: false,
      frameContributes: true,
      orderContributes: false,
      tailRecoversHalfHeadGain: false,
      baselineCacheWarmedByPrior: true,
      coldGapBelowFivePercent: true,
      noEmbeddingBilled: true,
      rowsAligned: true,
      replicationVerified: true,
    });
    expect(record.cache).toEqual({
      priorRecord: 'eval/results/prior.json',
      priorArm: 'cortex-notes-window-stem-time',
      priorTasks: 100,
      sharedPrompts: 84,
      sharedCachedTokens: 276_093,
    });
    expect(record.limitations).toBe(POLARITY_PLACEMENT_LIMITATIONS);
  });

  it('keeps a supplied metric and renders the recomputable lines', () => {
    const record = buildMemoryPolarityPlacementGate(smallInput({ metric: 'custom/1' }), SHA);
    expect(record.metric).toBe('custom/1');
    const lines = memoryPolarityPlacementLines(record);
    expect(lines).toHaveLength(12);
    expect(lines[0]).toContain('baseline=cortex-notes-window-stem-time');
    expect(lines[3]).toContain('cortex-notes-window-stem-time -> cortex-notes-window-stem-time-polarity');
    expect(lines[9]).toContain('headColdGap=0.0500');
    expect(lines[10]).toContain('sharedPrompts=84');
    expect(lines[11]).toContain('frameContributes=true');
  });

  it('hashes a source text', () => {
    const text = 'fixture text';
    expect(polarityPlacementSourceOf('a.json', text)).toEqual({
      path: 'a.json',
      sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    });
  });

  it('accepts the fixture shape and recomputes the record byte for byte', () => {
    const input = smallInput();
    expect(validatePolarityPlacementInput(input, SHA)).toBe(input);
    const record = buildMemoryPolarityPlacementGate(input, SHA);
    expect(() => checkMemoryPolarityPlacementGate(record, input, SHA)).not.toThrow();
    const drifted = { ...record, metric: POLARITY_PLACEMENT_GATE_METRIC };
    expect(() => checkMemoryPolarityPlacementGate(drifted, smallInput({ metric: 'other/1' }), SHA)).toThrow(
      'does not recompute',
    );
    const wrongSchema = { ...record, schema: 'other' } as never;
    expect(() => checkMemoryPolarityPlacementGate(wrongSchema, input, SHA)).toThrow('record schema mismatch');
  });

  it('refuses malformed fixtures field by field', () => {
    const bad = (patch: Record<string, unknown>): unknown => ({
      ...(smallInput() as unknown as Record<string, unknown>),
      ...patch,
    });
    expect(() => validatePolarityPlacementInput(null, SHA)).toThrow('input must be an object');
    expect(() => validatePolarityPlacementInput(bad({ schema: 'x' }), SHA)).toThrow('schema must be');
    expect(() => validatePolarityPlacementInput(smallInput(), 'b'.repeat(64))).toThrow('source.sha256');
    const cases: readonly [unknown, string][] = [
      [bad({ metric: '' }), 'metric must be'],
      [bad({ source: null }), 'source must be'],
      [bad({ source: { path: '', sha256: SHA } }), 'source.path'],
      [bad({ config: null }), 'config must be'],
      [bad({ config: { ...POLARITY_PLACEMENT_CONFIG, lane: '' } }), 'config.lane'],
      [bad({ arms: null }), 'arms must be'],
      [bad({ rows: [] }), 'rows must be'],
      [bad({ cache: null }), 'cache must be'],
      [bad({ reference: 'x' }), 'reference must be'],
      [bad({ notes: [1] }), 'notes must be'],
    ];
    for (const [value, message] of cases) {
      expect(() => validatePolarityPlacementInput(value, SHA)).toThrow(message);
    }
  });

  it('refuses malformed billing, row and cache fields', () => {
    const c = POLARITY_PLACEMENT_CONFIG;
    const arms = smallInput().arms;
    const armsWith = (patch: Partial<PlacementArmBilling>): PolarityPlacementGateInput =>
      smallInput({ arms: { ...arms, head: billing(c.headArm, patch) } });
    expect(() =>
      validatePolarityPlacementInput(smallInput({ arms: { ...arms, head: null as never } }), SHA),
    ).toThrow('arms.head must be an object');
    const billingCases: readonly [Partial<PlacementArmBilling>, string][] = [
      [{ record: '' }, 'record must be'],
      [{ sha256: '' }, 'sha256 must be'],
      [{ arm: '' }, 'arm must be'],
      [{ calls: -1 }, 'calls must be a non-negative integer'],
      [{ promptTokens: 0 }, 'promptTokens must be positive'],
      [{ cachedTokens: 1.5 }, 'cachedTokens must be a non-negative integer'],
      [{ llmCny: -1 }, 'llmCny must be a non-negative number'],
      [{ coldAdjustedCny: -1 }, 'coldAdjustedCny must be'],
      [{ embeddingCny: -1 }, 'embeddingCny must be'],
    ];
    for (const [patch, message] of billingCases) {
      expect(() => validatePolarityPlacementInput(armsWith(patch), SHA)).toThrow(message);
    }
    const rowsWith = (rows: unknown): unknown => ({ ...(smallInput() as unknown as Record<string, unknown>), rows });
    expect(() => validatePolarityPlacementInput(rowsWith([null]), SHA)).toThrow('row 0 must be an object');
    expect(() => validatePolarityPlacementInput(rowsWith([{ ...smallRows()[0], id: '' }]), SHA)).toThrow('row 0.id');
    expect(() => validatePolarityPlacementInput(rowsWith([smallRows()[0], smallRows()[0]]), SHA)).toThrow('repeats id a');
    expect(() => validatePolarityPlacementInput(rowsWith([{ ...smallRows()[0], headCorrect: 1 }]), SHA)).toThrow(
      'row 0.headCorrect',
    );
    const cacheWith = (patch: Record<string, unknown>): unknown => ({
      ...(smallInput() as unknown as Record<string, unknown>),
      cache: { ...smallInput().cache, ...patch },
    });
    const cacheCases: readonly [Record<string, unknown>, string][] = [
      [{ priorRecord: '' }, 'cache.priorRecord must be'],
      [{ priorArm: '' }, 'cache.priorArm must be'],
      [{ priorTasks: -1 }, 'cache.priorTasks must be'],
      [{ sharedPrompts: 1.5 }, 'cache.sharedPrompts must be'],
      [{ sharedCachedTokens: -1 }, 'cache.sharedCachedTokens must be'],
    ];
    for (const [patch, message] of cacheCases) {
      expect(() => validatePolarityPlacementInput(cacheWith(patch), SHA)).toThrow(message);
    }
  });

  it('reads a significant head and tail win and the ordering share', () => {
    const rows: readonly PlacementRow[] = Array.from({ length: 12 }, (_, index) => ({
      id: `r${String(index)}`,
      baselineCorrect: false,
      headCorrect: index < 8,
      tailCorrect: index < 6,
      stratum: true,
    }));
    const record = buildMemoryPolarityPlacementGate(smallInput({ rows }), SHA);
    expect(record.pairings.headVsBaseline).toMatchObject({ toOnly: 8, deltaPp: 66.6667, mcnemarP: 0.0078 });
    expect(record.pairings.tailVsBaseline).toMatchObject({ toOnly: 6, deltaPp: 50, mcnemarP: 0.0313 });
    expect(record.verdicts.headAccuracyAboveBaseline).toBe(true);
    expect(record.verdicts.headDeltaSignificant).toBe(true);
    expect(record.verdicts.tailAccuracyAboveBaseline).toBe(true);
    expect(record.verdicts.tailDeltaSignificant).toBe(true);
    expect(record.verdicts.frameContributes).toBe(true);
    expect(record.verdicts.orderContributes).toBe(true);
    expect(record.verdicts.tailRecoversHalfHeadGain).toBe(true);
    expect(record.verdicts.replicationVerified).toBe(true);
  });

  it('reads the empty stratum and every false verdict outcome', () => {
    const noStratum = smallInput({ rows: smallRows().map((row) => ({ ...row, stratum: false })) });
    const empty = buildMemoryPolarityPlacementGate(noStratum, SHA);
    expect(empty.stratum.n).toBe(0);
    expect(empty.stratum.headVsBaseline).toMatchObject({ n: 0, mcnemarP: 1, deltaPp: 0 });
    expect(empty.stratum.tailVsHead).toMatchObject({ n: 0, mcnemarP: 1 });

    const flat = smallInput({
      rows: smallRows().map((row) => ({ ...row, tailCorrect: row.baselineCorrect })),
    });
    const flatRecord = buildMemoryPolarityPlacementGate(flat, SHA);
    expect(flatRecord.verdicts.tailAccuracyAboveBaseline).toBe(false);
    expect(flatRecord.verdicts.frameContributes).toBe(false);
    expect(flatRecord.verdicts.tailDeltaSignificant).toBe(false);

    const mid = smallInput({
      rows: Array.from({ length: 12 }, (_, index) => ({
        id: `m${String(index)}`,
        baselineCorrect: false,
        headCorrect: index < 8,
        tailCorrect: index < 2,
        stratum: false,
      })),
    });
    expect(buildMemoryPolarityPlacementGate(mid, SHA).verdicts.tailRecoversHalfHeadGain).toBe(false);

    const arms = smallInput().arms;
    const noWarm = buildMemoryPolarityPlacementGate(
      smallInput({ cache: { ...smallInput().cache, sharedPrompts: 0 } }),
      SHA,
    );
    expect(noWarm.verdicts.baselineCacheWarmedByPrior).toBe(false);
    const coldCache = buildMemoryPolarityPlacementGate(
      smallInput({ cache: { ...smallInput().cache, sharedCachedTokens: 1 } }),
      SHA,
    );
    expect(coldCache.verdicts.baselineCacheWarmedByPrior).toBe(false);

    const headExpensive = buildMemoryPolarityPlacementGate(
      smallInput({ arms: { ...arms, head: billing(POLARITY_PLACEMENT_CONFIG.headArm, { coldAdjustedCny: 4 }) } }),
      SHA,
    );
    expect(headExpensive.verdicts.coldGapBelowFivePercent).toBe(false);
    const tailExpensive = buildMemoryPolarityPlacementGate(
      smallInput({ arms: { ...arms, tail: billing(POLARITY_PLACEMENT_CONFIG.tailArm, { coldAdjustedCny: 4 }) } }),
      SHA,
    );
    expect(tailExpensive.verdicts.coldGapBelowFivePercent).toBe(false);

    const baseEmbed = buildMemoryPolarityPlacementGate(
      smallInput({
        arms: { ...arms, baseline: billing(POLARITY_PLACEMENT_CONFIG.baselineArm, { embeddingTokens: 1 }) },
      }),
      SHA,
    );
    expect(baseEmbed.verdicts.noEmbeddingBilled).toBe(false);
    const headEmbed = buildMemoryPolarityPlacementGate(
      smallInput({
        arms: { ...arms, head: billing(POLARITY_PLACEMENT_CONFIG.headArm, { embeddingCny: 0.1 }) },
      }),
      SHA,
    );
    expect(headEmbed.verdicts.noEmbeddingBilled).toBe(false);

    const misaligned = buildMemoryPolarityPlacementGate(
      smallInput({ arms: { ...arms, baseline: billing('other-arm') } }),
      SHA,
    );
    expect(misaligned.verdicts.rowsAligned).toBe(false);
    expect(misaligned.verdicts.replicationVerified).toBe(false);

  });

  // -- more tests --
});

// -- suite end --

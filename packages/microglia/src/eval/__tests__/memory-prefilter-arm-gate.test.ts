import { describe, expect, it } from 'vitest';
import {
  PREFILTER_ARM_CONFIG,
  PREFILTER_ARM_GATE_METRIC,
  PREFILTER_ARM_GATE_SCHEMA,
  PREFILTER_ARM_LIMITATIONS,
  buildMemoryPrefilterArmGate,
  checkMemoryPrefilterArmGate,
  memoryPrefilterArmLines,
  prefilterArmSourceOf,
  validatePrefilterArmInput,
  type MemoryPrefilterArmRecord,
  type PrefilterArmBilling,
  type PrefilterArmGateInput,
  type PrefilterArmRow,
} from '../memory-prefilter-arm-gate.js';

const SHA = 'a'.repeat(64);

function billing(arm: string, over: Partial<PrefilterArmBilling> = {}): PrefilterArmBilling {
  return {
    record: 'record.json',
    sha256: 'b'.repeat(64),
    arm,
    calls: 10,
    promptTokens: 1000,
    completionTokens: 100,
    llmCny: 1,
    embeddingTokens: 0,
    embeddingCalls: 0,
    embeddingCny: 0,
    ...over,
  };
}

function row(id: string, baselineCorrect: boolean, treatmentCorrect: boolean, denseCorrect: boolean): PrefilterArmRow {
  return {
    id,
    baselineCorrect,
    treatmentCorrect,
    denseCorrect,
    baselinePackChars: 100,
    baselinePackIds: 2,
    treatmentPackChars: 200,
    treatmentPackIds: 3,
  };
}

function rows(): PrefilterArmRow[] {
  // 12 tasks: both 1, baseline-only 1, treatment-only 8, both-wrong 2; dense right on 3.
  // Baseline 2/12, treatment 9/12, exact McNemar(8,1) p=0.0391.
  return [
    row('q-1', true, true, true),
    row('q-2', true, false, false),
    ...Array.from({ length: 8 }, (_, index) => row(`q-${String(index + 3)}`, false, true, false)),
    row('q-11', false, false, false),
    row('q-12', false, false, true),
  ];
}

function baseInput(over: Partial<PrefilterArmGateInput> = {}): PrefilterArmGateInput {
  return {
    schema: PREFILTER_ARM_GATE_SCHEMA,
    metric: PREFILTER_ARM_GATE_METRIC,
    source: { path: 'eval/fixtures/memory-prefilter-arm-gate.json', sha256: SHA },
    config: { ...PREFILTER_ARM_CONFIG },
    arms: {
      baseline: billing(PREFILTER_ARM_CONFIG.baselineArm, { llmCny: 2.4588 }),
      treatment: billing(PREFILTER_ARM_CONFIG.treatmentArm, {
        llmCny: 2,
        embeddingTokens: 1000,
        embeddingCalls: 2,
        embeddingCny: 0.0005,
      }),
      dense: billing(PREFILTER_ARM_CONFIG.denseArm, {
        llmCny: 0.8014,
        embeddingTokens: 10000,
        embeddingCalls: 20,
        embeddingCny: 32.6643,
      }),
    },
    prefilter: {
      record: 'poc-memory-lexical-prefilter-r392.json',
      sha256: 'c'.repeat(64),
      lane: PREFILTER_ARM_CONFIG.lane,
      k: PREFILTER_ARM_CONFIG.prefilterK,
      coverage: 0.9652,
      completeShare: 0.944,
      charShare: 0.1,
    },
    rows: rows(),
    reference: ['ref'],
    notes: ['note'],
    ...over,
  };
}

function build(over: Partial<PrefilterArmGateInput> = {}): MemoryPrefilterArmRecord {
  return buildMemoryPrefilterArmGate(baseInput(over), SHA);
}

function refuses(mutate: (draft: Record<string, any>) => void, pattern: RegExp): void {
  const draft = JSON.parse(JSON.stringify(baseInput())) as Record<string, any>;
  mutate(draft);
  expect(() => buildMemoryPrefilterArmGate(draft as PrefilterArmGateInput, SHA)).toThrow(pattern);
}

describe('memory prefiltered-arm gate', () => {
  it('builds the paired table, cost ratios and verdicts from the fixture', () => {
    const record = build();
    expect(record.arms.baseline).toMatchObject({
      arm: PREFILTER_ARM_CONFIG.baselineArm,
      planned: 12,
      correct: 2,
      totalCny: 2.4588,
      embeddingTokens: 0,
    });
    expect(record.arms.treatment).toMatchObject({
      correct: 9,
      accuracy: 0.75,
      meanPackChars: 200,
      meanPackIds: 3,
      totalCny: 2.0005,
    });
    expect(record.arms.dense).toMatchObject({ correct: 2, accuracy: 0.1667, meanPackChars: 0, totalCny: 33.4657 });
    expect(record.paired).toEqual({
      bothCorrect: 1,
      baselineOnly: 1,
      treatmentOnly: 8,
      bothWrong: 2,
      gains: 8,
      losses: 1,
      deltaPp: 58.3333,
      mcnemarP: 0.0391,
      baselineAccuracy: 0.1667,
      treatmentAccuracy: 0.75,
      denseAccuracy: 0.1667,
    });
    expect(record.cost).toEqual({
      charShare: 0.1,
      denseEmbeddingTokens: 10000,
      projectedTokens: 1000,
      measuredTokens: 1000,
      measuredOverProjected: 1,
      denseEmbeddingCny: 32.6643,
      treatmentEmbeddingCny: 0.0005,
      embeddingSavingCny: 32.6638,
      savingMultiple: 65328.6,
      denseTotalCny: 33.4657,
      treatmentTotalCny: 2.0005,
      baselineTotalCny: 2.4588,
    });
    expect(record.verdicts).toEqual({
      treatmentAccuracyAboveBaseline: true,
      pairedDeltaSignificant: true,
      embeddingBelowDenseReference: true,
      totalBelowDenseTotal: true,
      projectionWithinTwentyFivePercent: true,
      coverageAboveNinety: true,
      rowsAligned: true,
      countsConsistent: true,
      spendConsistent: true,
      replicationVerified: true,
    });
    expect(record.limitations).toEqual([...PREFILTER_ARM_LIMITATIONS]);
    const lines = memoryPrefilterArmLines(record);
    expect(lines).toHaveLength(6);
    expect(lines[1]).toContain('arm=cortex-notes-window-stem-time-hybrid-pre32');
    expect(lines[3]).toContain('treatmentOnly=8');
    expect(lines[4]).toContain('savingMultiple=65328.6000');
    expect(lines[5]).toContain('replicationVerified=true');
    expect(JSON.stringify(buildMemoryPrefilterArmGate(baseInput(), SHA))).toBe(JSON.stringify(record));
    checkMemoryPrefilterArmGate(record, baseInput(), SHA);
    expect(prefilterArmSourceOf('x', 'abc').sha256).toHaveLength(64);
    expect(validatePrefilterArmInput(baseInput(), SHA).rows).toHaveLength(12);
  });

  it('turns the outcome verdicts off without breaking replication when the treatment does not win', () => {
    const flat = baseInput({
      rows: rows().map((entry) => ({ ...entry, treatmentCorrect: entry.baselineCorrect })),
      prefilter: { ...baseInput().prefilter, coverage: 0.8, charShare: 0.5 },
    });
    flat.arms.treatment = { ...flat.arms.treatment, embeddingCny: 40, embeddingTokens: 80_000_000 };
    const record = buildMemoryPrefilterArmGate(flat, SHA);
    expect(record.paired.deltaPp).toBe(0);
    expect(record.verdicts.treatmentAccuracyAboveBaseline).toBe(false);
    expect(record.verdicts.pairedDeltaSignificant).toBe(false);
    expect(record.verdicts.embeddingBelowDenseReference).toBe(false);
    expect(record.verdicts.totalBelowDenseTotal).toBe(false);
    expect(record.verdicts.projectionWithinTwentyFivePercent).toBe(false);
    expect(record.verdicts.coverageAboveNinety).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(true);
  });

  it('handles a zero projection and a zero treatment embedding bill without dividing by zero', () => {
    const zero = baseInput({
      prefilter: { ...baseInput().prefilter, charShare: 0 },
    });
    zero.arms.treatment = { ...zero.arms.treatment, embeddingTokens: 0, embeddingCny: 0 };
    const record = buildMemoryPrefilterArmGate(zero, SHA);
    expect(record.cost.projectedTokens).toBe(0);
    expect(record.cost.measuredOverProjected).toBe(0);
    expect(record.cost.savingMultiple).toBe(0);
    expect(record.verdicts.projectionWithinTwentyFivePercent).toBe(false);
  });

  it('uses the default metric when the fixture omits it and copies source metadata', () => {
    const input = baseInput();
    delete (input as { metric?: string }).metric;
    const record = buildMemoryPrefilterArmGate(input, SHA);
    expect(record.metric).toBe(PREFILTER_ARM_GATE_METRIC);
    expect(record.source).toEqual({ path: 'eval/fixtures/memory-prefilter-arm-gate.json', sha256: SHA });
  });

  it('refuses records whose bytes do not recompute', () => {
    const record = build();
    expect(() => checkMemoryPrefilterArmGate({ ...record, schema: 'other' } as MemoryPrefilterArmRecord, baseInput(), SHA)).toThrow(
      'schema mismatch',
    );
    expect(() =>
      checkMemoryPrefilterArmGate({ ...record, paired: { ...record.paired, treatmentOnly: 9 } }, baseInput(), SHA),
    ).toThrow('does not recompute');
  });

  it('validates every malformed shape of the fixture', () => {
    expect(() => buildMemoryPrefilterArmGate(null as unknown as PrefilterArmGateInput, SHA)).toThrow('input must be an object');
    refuses((d) => (d['schema'] = 'other'), /schema must be/);
    refuses((d) => (d['metric'] = ''), /metric must be a non-empty string/);
    refuses((d) => (d['source'] = null), /source must be an object/);
    refuses((d) => (d['source']['path'] = ''), /source\.path must be/);
    refuses((d) => (d['source']['sha256'] = 'd'.repeat(64)), /does not match fixture bytes/);
    refuses((d) => (d['config'] = null), /config must be an object/);
    refuses((d) => (d['config']['lane'] = ''), /config\.lane must be a non-empty string/);
    refuses((d) => (d['config']['prefilterK'] = 0), /config\.prefilterK must be a positive integer/);
    refuses((d) => (d['config']['embeddingRateCnyPerMillionTokens'] = 0), /PerMillionTokens must be a positive number/);
    refuses((d) => (d['arms'] = null), /arms must be an object/);
    refuses((d) => (d['arms']['baseline'] = null), /arms\.baseline must be an object/);
    refuses((d) => (d['arms']['baseline']['record'] = ''), /arms\.baseline\.record must be a non-empty string/);
    refuses((d) => (d['arms']['baseline']['calls'] = 1.5), /arms\.baseline\.calls must be a non-negative integer/);
    refuses((d) => (d['arms']['baseline']['llmCny'] = -1), /arms\.baseline\.llmCny must be a non-negative number/);
    refuses((d) => (d['prefilter'] = null), /prefilter must be an object/);
    refuses((d) => (d['prefilter']['record'] = ''), /prefilter\.record must be a non-empty string/);
    refuses((d) => (d['prefilter']['k'] = 0), /prefilter\.k must be a positive integer/);
    refuses((d) => (d['prefilter']['coverage'] = 2), /prefilter\.coverage must be a rate in \[0, 1\]/);
    refuses((d) => (d['rows'] = []), /rows must be a non-empty list/);
    refuses((d) => (d['rows'][0] = null), /row 0 must be an object/);
    refuses((d) => (d['rows'][0]['id'] = ''), /row 0\.id must be a non-empty string/);
    refuses((d) => (d['rows'][1]['id'] = d['rows'][0]['id']), /row 1 repeats id/);
    refuses((d) => (d['rows'][0]['baselineCorrect'] = 'yes'), /row 0\.baselineCorrect must be a boolean/);
    refuses((d) => (d['rows'][0]['treatmentPackIds'] = -1), /row 0\.treatmentPackIds must be a non-negative integer/);
    refuses((d) => (d['reference'] = [1]), /reference must be a list of strings/);
    refuses((d) => (d['notes'] = 'note'), /notes must be a list of strings/);
  });

  it('marks replication false when the fixture arms, k, lane or pairing drift', () => {
    const wrongArm = baseInput();
    wrongArm.arms.baseline = { ...wrongArm.arms.baseline, arm: 'other' };
    const armRecord = buildMemoryPrefilterArmGate(wrongArm, SHA);
    expect(armRecord.verdicts.rowsAligned).toBe(false);
    expect(armRecord.verdicts.replicationVerified).toBe(false);

    const wrongK = baseInput();
    wrongK.prefilter = { ...wrongK.prefilter, k: 16 };
    const kRecord = buildMemoryPrefilterArmGate(wrongK, SHA);
    expect(kRecord.verdicts.rowsAligned).toBe(false);

    const wrongLane = baseInput();
    wrongLane.prefilter = { ...wrongLane.prefilter, lane: 'locomo10' };
    expect(buildMemoryPrefilterArmGate(wrongLane, SHA).verdicts.rowsAligned).toBe(false);
  });

  it('fails the spend check when the billed embedding CNY contradicts the provider rate', () => {
    const input = baseInput();
    input.arms.treatment = { ...input.arms.treatment, embeddingTokens: 900_000_000, embeddingCny: 0 };
    const record = buildMemoryPrefilterArmGate(input, SHA);
    expect(record.verdicts.spendConsistent).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });
});

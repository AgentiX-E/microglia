import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_ARM_CONFIG,
  POLARITY_ARM_GATE_METRIC,
  POLARITY_ARM_GATE_SCHEMA,
  POLARITY_ARM_LIMITATIONS,
  buildMemoryPolarityArmGate,
  checkMemoryPolarityArmGate,
  memoryPolarityArmLines,
  polarityArmSourceOf,
  validatePolarityArmInput,
  type PolarityArmBilling,
  type PolarityArmGateInput,
  type PolarityArmRow,
} from '../memory-polarity-arm-gate.js';

const SHA = 'a'.repeat(64);

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function billing(arm: string, overrides: Partial<PolarityArmBilling> = {}): PolarityArmBilling {
  return {
    record: `eval/results/${arm}.json`,
    sha256: SHA,
    arm,
    calls: 1000,
    promptTokens: 1_000_000,
    completionTokens: 100_000,
    llmCny: 2,
    embeddingTokens: 0,
    embeddingCalls: 0,
    embeddingCny: 0,
    ...overrides,
  };
}

function row(id: string, baselineCorrect: boolean, treatmentCorrect: boolean, stratum: boolean): PolarityArmRow {
  return { id, baselineCorrect, treatmentCorrect, stratum };
}

function smallRows(): readonly PolarityArmRow[] {
  return [
    row('a', true, true, true),
    row('b', true, false, true),
    row('c', false, true, false),
    row('d', false, false, false),
  ];
}

function smallInput(overrides: Partial<PolarityArmGateInput> = {}): PolarityArmGateInput {
  return {
    schema: POLARITY_ARM_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-polarity-arm-gate.json', sha256: SHA },
    config: { ...POLARITY_ARM_CONFIG },
    arms: {
      baseline: billing(POLARITY_ARM_CONFIG.baselineArm),
      treatment: billing(POLARITY_ARM_CONFIG.treatmentArm, { promptTokens: 1_020_000 }),
    },
    rows: smallRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-polarity-arm-gate module', () => {
  it('declares schema, metric and limitations', () => {
    expect(POLARITY_ARM_GATE_SCHEMA).toBe('microglia.memory-polarity-arm-gate/1');
    expect(POLARITY_ARM_GATE_METRIC).toBe('memory-polarity-arm@paired-accuracy-stratum/1');
    expect(POLARITY_ARM_LIMITATIONS).toHaveLength(3);
    expect(POLARITY_ARM_LIMITATIONS.join(' ')).toContain('McNemar');
  });

  it('summarises arms, pairs rows and slices the knowledge-update stratum', () => {
    const record = buildMemoryPolarityArmGate(smallInput(), SHA);
    expect(record.metric).toBe(POLARITY_ARM_GATE_METRIC);
    expect(record.arms.baseline).toMatchObject({
      arm: POLARITY_ARM_CONFIG.baselineArm,
      planned: 4,
      correct: 2,
      accuracy: 0.5,
      totalCny: 2,
      cnyPerTask: 0.5,
    });
    expect(record.arms.treatment).toMatchObject({
      promptTokens: 1_020_000,
      correct: 2,
      accuracy: 0.5,
      totalCny: 2,
    });
    expect(record.paired).toEqual({
      n: 4,
      bothCorrect: 1,
      baselineOnly: 1,
      treatmentOnly: 1,
      bothWrong: 1,
      gains: 1,
      losses: 1,
      deltaPp: 0,
      mcnemarP: 1,
      baselineAccuracy: 0.5,
      treatmentAccuracy: 0.5,
    });
    expect(record.stratum).toEqual({
      stratum: 'knowledge-update',
      n: 2,
      bothCorrect: 1,
      baselineOnly: 1,
      treatmentOnly: 0,
      bothWrong: 0,
      gains: 0,
      losses: 1,
      deltaPp: -50,
      mcnemarP: 1,
      baselineAccuracy: 1,
      treatmentAccuracy: 0.5,
    });
    expect(record.cost).toEqual({
      baselineTotalCny: 2,
      treatmentTotalCny: 2,
      extraCny: 0,
      extraCnyPerTask: 0,
      promptGrowthShare: 0.02,
      completionGrowthShare: 0,
    });
    expect(record.verdicts).toEqual({
      treatmentAccuracyAboveBaseline: false,
      pairedDeltaSignificant: false,
      stratumAccuracyAboveBaseline: false,
      stratumDeltaSignificant: false,
      strataConsistent: true,
      noEmbeddingBilled: true,
      promptOverheadBelowFivePercent: true,
      rowsAligned: true,
      spendConsistent: true,
      replicationVerified: true,
    });
  });

  it('reads a stratum with no rows as an empty summary with p=1', () => {
    const record = buildMemoryPolarityArmGate(
      smallInput({ rows: [row('a', true, true, false), row('b', false, true, false)] }),
      SHA,
    );
    expect(record.stratum).toEqual({
      stratum: 'knowledge-update',
      n: 0,
      bothCorrect: 0,
      baselineOnly: 0,
      treatmentOnly: 0,
      bothWrong: 0,
      gains: 0,
      losses: 0,
      deltaPp: 0,
      mcnemarP: 1,
      baselineAccuracy: 0,
      treatmentAccuracy: 0,
    });
    expect(record.verdicts.strataConsistent).toBe(true);
  });

  it('turns the outcome verdicts when the treatment gains significantly and costs little', () => {
    const rows = Array.from({ length: 20 }, (_, index) => row(`g${String(index)}`, false, true, true));
    const record = buildMemoryPolarityArmGate(
      smallInput({ rows, arms: { baseline: billing(POLARITY_ARM_CONFIG.baselineArm, { llmCny: 2 }), treatment: billing(POLARITY_ARM_CONFIG.treatmentArm, { llmCny: 2.01, promptTokens: 1_010_000 }) } }),
      SHA,
    );
    expect(record.paired.deltaPp).toBe(100);
    expect(record.paired.mcnemarP).toBeLessThan(0.05);
    expect(record.verdicts).toMatchObject({
      treatmentAccuracyAboveBaseline: true,
      pairedDeltaSignificant: true,
      stratumAccuracyAboveBaseline: true,
      stratumDeltaSignificant: true,
      promptOverheadBelowFivePercent: true,
    });
    expect(record.cost.extraCny).toBe(0.01);
    expect(record.cost.extraCnyPerTask).toBe(0.0005);
  });

  it('flags embedding billed and prompt overhead at or above five percent', () => {
    const record = buildMemoryPolarityArmGate(
      smallInput({
        arms: {
          baseline: billing(POLARITY_ARM_CONFIG.baselineArm),
          treatment: billing(POLARITY_ARM_CONFIG.treatmentArm, {
            promptTokens: 1_060_000,
            embeddingTokens: 1000,
            embeddingCalls: 1,
            embeddingCny: 0.0005,
          }),
        },
      }),
      SHA,
    );
    expect(record.verdicts.noEmbeddingBilled).toBe(false);
    expect(record.verdicts.promptOverheadBelowFivePercent).toBe(false);
    expect(record.cost.promptGrowthShare).toBe(0.06);
  });

  it('flags arm-name misalignment and keeps replicationVerified tied to structure', () => {
    const record = buildMemoryPolarityArmGate(
      smallInput({
        arms: {
          baseline: billing('other-arm'),
          treatment: billing(POLARITY_ARM_CONFIG.treatmentArm),
        },
      }),
      SHA,
    );
    expect(record.verdicts.rowsAligned).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });

  it('keeps an optional metric', () => {
    const record = buildMemoryPolarityArmGate(smallInput({ metric: 'custom@1' }), SHA);
    expect(record.metric).toBe('custom@1');
  });

  it('refuses malformed input fields', () => {
    expect(() => validatePolarityArmInput(null, SHA)).toThrow('input must be an object');
    expect(() => validatePolarityArmInput({ ...smallInput(), schema: 'x' }, SHA)).toThrow('schema must be');
    expect(() => validatePolarityArmInput({ ...smallInput(), metric: '' }, SHA)).toThrow(
      'metric must be a non-empty string',
    );
    expect(() => validatePolarityArmInput({ ...smallInput(), source: null }, SHA)).toThrow('source must be an object');
    expect(() =>
      validatePolarityArmInput({ ...smallInput(), source: { path: '', sha256: SHA } }, SHA),
    ).toThrow('source.path must be a non-empty string');
    expect(() =>
      validatePolarityArmInput({ ...smallInput(), source: { path: 'p', sha256: 'b'.repeat(64) } }, SHA),
    ).toThrow('source.sha256 does not match fixture bytes');
    expect(() => validatePolarityArmInput({ ...smallInput(), config: null }, SHA)).toThrow(
      'config must be an object',
    );
    expect(() =>
      validatePolarityArmInput({ ...smallInput(), config: { ...POLARITY_ARM_CONFIG, lane: '' } }, SHA),
    ).toThrow('config.lane must be a non-empty string');
    expect(() => validatePolarityArmInput({ ...smallInput(), arms: null }, SHA)).toThrow('arms must be an object');
    for (const field of ['reference', 'notes'] as const) {
      expect(() => validatePolarityArmInput({ ...smallInput(), [field]: [1] }, SHA)).toThrow(
        `${field} must be a list of strings`,
      );
    }
  });

  it('validates billing and rows fields', () => {
    const good = billing(POLARITY_ARM_CONFIG.baselineArm);
    const withBilling = (patch: Partial<PolarityArmBilling>) =>
      smallInput({ arms: { baseline: { ...good, ...patch }, treatment: billing(POLARITY_ARM_CONFIG.treatmentArm) } });
    expect(() =>
      validatePolarityArmInput(smallInput({ arms: { baseline: null as unknown as PolarityArmBilling, treatment: good } }), SHA),
    ).toThrow('arms.baseline must be an object');
    for (const field of ['record', 'sha256', 'arm'] as const) {
      expect(() => validatePolarityArmInput(withBilling({ [field]: '' }), SHA)).toThrow(
        `arms.baseline.${field} must be a non-empty string`,
      );
    }
    for (const field of ['calls', 'promptTokens', 'completionTokens', 'embeddingTokens', 'embeddingCalls'] as const) {
      expect(() => validatePolarityArmInput(withBilling({ [field]: -1 }), SHA)).toThrow(
        `arms.baseline.${field} must be a non-negative integer`,
      );
    }
    for (const field of ['llmCny', 'embeddingCny'] as const) {
      expect(() => validatePolarityArmInput(withBilling({ [field]: -1 }), SHA)).toThrow(
        `arms.baseline.${field} must be a non-negative number`,
      );
    }
    const goodRow = smallRows()[0]!;
    const withRows = (rows: unknown) => smallInput({ rows: rows as readonly PolarityArmRow[] });
    expect(() => validatePolarityArmInput(withRows([]), SHA)).toThrow('rows must be a non-empty list');
    expect(() => validatePolarityArmInput(withRows([null]), SHA)).toThrow('row 0 must be an object');
    expect(() => validatePolarityArmInput(withRows([{ ...goodRow, id: '' }]), SHA)).toThrow(
      'row 0.id must be a non-empty string',
    );
    expect(() => validatePolarityArmInput(withRows([goodRow, goodRow]), SHA)).toThrow('row 1 repeats id a');
    for (const field of ['baselineCorrect', 'treatmentCorrect', 'stratum'] as const) {
      expect(() => validatePolarityArmInput(withRows([{ ...goodRow, [field]: 'yes' }]), SHA)).toThrow(
        `row 0.${field} must be a boolean`,
      );
    }
  });

  it('checks a record against its recomputation and refuses drift', () => {
    const input = smallInput();
    const record = buildMemoryPolarityArmGate(input, SHA);
    expect(() => checkMemoryPolarityArmGate(record, input, SHA)).not.toThrow();
    expect(() => checkMemoryPolarityArmGate({ ...record, schema: 'other' }, input, SHA)).toThrow(
      'record schema mismatch',
    );
    expect(() =>
      checkMemoryPolarityArmGate({ ...record, paired: { ...record.paired, n: 9 } }, input, SHA),
    ).toThrow('memory-polarity-arm: the record does not recompute from its inputs');
  });

  it('renders the readback lines', () => {
    const record = buildMemoryPolarityArmGate(smallInput(), SHA);
    const lines = memoryPolarityArmLines(record);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('baseline=cortex-notes-window-stem-time');
    expect(lines[1]).toContain('treatment=cortex-notes-window-stem-time-polarity');
    expect(lines[2]).toContain('paired n=4');
    expect(lines[3]).toContain('stratum=knowledge-update n=2');
    expect(lines[4]).toContain('extraPerTask=0.000000');
    expect(lines[5]).toContain('replicationVerified=true');
  });

  it('hashes fixture bytes into a source descriptor', () => {
    expect(polarityArmSourceOf('a.json', 'text')).toEqual({ path: 'a.json', sha256: sha256Hex('text') });
  });
});

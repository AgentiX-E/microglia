import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_ARM_CONFIG,
  VALIDITY_ARM_GATE_METRIC,
  VALIDITY_ARM_GATE_SCHEMA,
  VALIDITY_ARM_LIMITATIONS,
  buildMemoryValidityArmGate,
  checkMemoryValidityArmGate,
  memoryValidityArmLines,
  validityArmSourceOf,
  validateValidityArmInput,
  type MemoryValidityArmRecord,
  type ValidityArmBilling,
  type ValidityArmInput,
  type ValidityArmRow,
} from '../memory-validity-arm-gate.js';

const SHA = 'a'.repeat(64);

function billing(arm: string, overrides: Partial<ValidityArmBilling> = {}): ValidityArmBilling {
  return {
    record: 'eval/results/record.json',
    sha256: SHA,
    arm,
    calls: 10,
    promptTokens: 1000,
    cachedTokens: 100,
    completionTokens: 50,
    llmCny: 2.5,
    coldAdjustedCny: 2.6,
    ...overrides,
  };
}

function rows(): readonly ValidityArmRow[] {
  return [
    { id: 'r1', questionType: 'knowledge-update', baseCorrect: true, validityCorrect: true },
    { id: 'r2', questionType: 'multi-session', baseCorrect: true, validityCorrect: false },
    { id: 'r3', questionType: 'multi-session', baseCorrect: false, validityCorrect: true },
    { id: 'r4', questionType: 'single-session-assistant', baseCorrect: false, validityCorrect: false },
    { id: 'r5', questionType: 'single-session-preference', baseCorrect: true, validityCorrect: true },
    { id: 'r6', questionType: 'single-session-user', baseCorrect: true, validityCorrect: false },
    { id: 'r7', questionType: 'temporal-reasoning', baseCorrect: false, validityCorrect: true },
  ];
}

function gateInput(overrides: Partial<ValidityArmInput> = {}): ValidityArmInput {
  return {
    schema: VALIDITY_ARM_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-validity-arm-gate.json', sha256: SHA },
    config: { ...VALIDITY_ARM_CONFIG },
    fixture: {
      path: 'longmemeval-full.json',
      sha256: SHA,
      tasks: 7,
      model: 'deepseek-flash',
      judge: true,
    },
    arms: {
      base: billing(VALIDITY_ARM_CONFIG.baseArm),
      validity: billing(VALIDITY_ARM_CONFIG.validityArm, {
        promptTokens: 1400,
        cachedTokens: 120,
        llmCny: 2.7,
        coldAdjustedCny: 2.85,
      }),
    },
    rows: rows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-validity-arm-gate module', () => {
  it('declares schema, metric, config, limitations and source digest', () => {
    expect(VALIDITY_ARM_GATE_SCHEMA).toBe('microglia.memory-validity-arm-gate/1');
    expect(VALIDITY_ARM_GATE_METRIC).toBe('memory-validity-arm@paired-accuracy-cost/1');
    expect(VALIDITY_ARM_CONFIG).toEqual({
      lane: 'longmemeval-s',
      baseArm: 'cortex-notes-window-stem-time-polarity',
      validityArm: 'cortex-notes-window-stem-time-polarity-validity',
      promotionDeltaPp: 1,
      promotionAlpha: 0.05,
      maxColdSurchargeCny: 0.5,
    });
    expect(VALIDITY_ARM_LIMITATIONS).toHaveLength(4);
    expect(validityArmSourceOf('x', 'bytes')).toEqual({
      path: 'x',
      sha256: createHash('sha256').update('bytes').digest('hex'),
    });
  });

  it('pairs the two arms, stratifies by question type and prices the surcharge', () => {
    const record = buildMemoryValidityArmGate(gateInput(), SHA);
    expect(record.metric).toBe(VALIDITY_ARM_GATE_METRIC);
    expect(record.config).toEqual(VALIDITY_ARM_CONFIG);
    expect(record.limitations).toEqual(VALIDITY_ARM_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 7,
      arms: {
        base: {
          arm: 'cortex-notes-window-stem-time-polarity',
          record: 'eval/results/record.json',
          planned: 7,
          correct: 4,
          accuracy: 0.5714,
          calls: 10,
          promptTokens: 1000,
          cachedTokens: 100,
          llmCny: 2.5,
          coldAdjustedCny: 2.6,
        },
        validity: {
          arm: 'cortex-notes-window-stem-time-polarity-validity',
          record: 'eval/results/record.json',
          planned: 7,
          correct: 4,
          accuracy: 0.5714,
          calls: 10,
          promptTokens: 1400,
          cachedTokens: 120,
          llmCny: 2.7,
          coldAdjustedCny: 2.85,
        },
      },
      pairing: {
        from: 'cortex-notes-window-stem-time-polarity',
        to: 'cortex-notes-window-stem-time-polarity-validity',
        n: 7,
        bothCorrect: 2,
        fromOnly: 2,
        toOnly: 2,
        bothWrong: 1,
        gains: 2,
        losses: 2,
        deltaPp: 0,
        mcnemarP: 1,
        fromAccuracy: 0.5714,
        toAccuracy: 0.5714,
      },
      strata: [
        { questionType: 'knowledge-update', n: 1, baseCorrect: 1, validityCorrect: 1 },
        { questionType: 'multi-session', n: 2, baseCorrect: 1, validityCorrect: 1 },
        { questionType: 'single-session-assistant', n: 1, baseCorrect: 0, validityCorrect: 0 },
        { questionType: 'single-session-preference', n: 1, baseCorrect: 1, validityCorrect: 1 },
        { questionType: 'single-session-user', n: 1, baseCorrect: 1, validityCorrect: 0 },
        { questionType: 'temporal-reasoning', n: 1, baseCorrect: 0, validityCorrect: 1 },
      ],
      cost: {
        baseTotalCny: 2.5,
        validityTotalCny: 2.7,
        surchargeCny: 0.2,
        coldBaseCny: 2.6,
        coldValidityCny: 2.85,
        coldSurchargeCny: 0.25,
        costMultiple: 1.08,
        extraPromptTokens: 400,
      },
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      fixtureTasksComplete: false,
      baseArmNameMatches: true,
      validityArmNameMatches: true,
      validityReadsMorePromptTokens: true,
      validityAccuracyNotAboveBase: true,
      validityVsBaseNotSignificant: true,
      promotionFloorNotMet: true,
      coldSurchargeBelowCeiling: true,
      shippingDefaultStaysPolarity: true,
      replicationVerified: false,
    });
    const lines = memoryValidityArmLines(record);
    expect(lines).toHaveLength(12);
    expect(lines[0]).toContain('n=7 fixture=aaaaaaaa');
    expect(lines[1]).toContain('arm=base cortex-notes-window-stem-time-polarity correct=4/7=0.5714');
    expect(lines[2]).toContain('arm=validity cortex-notes-window-stem-time-polarity-validity correct=4/7=0.5714');
    expect(lines[3]).toContain('pairing=validityVsBase bothCorrect=2 fromOnly=2 toOnly=2 bothWrong=1');
    expect(lines[4]).toContain('cost surchargeCny=0.2000 coldSurchargeCny=0.2500 multiple=1.0800 extraPromptTokens=400');
    expect(lines[5]).toContain('stratum=knowledge-update n=1 base=1 validity=1');
    expect(lines[11]).toContain('shippingDefaultStaysPolarity=true replicationVerified=false');
  });

  it('records a significant validity gain that meets the promotion rule', () => {
    const winning = Array.from({ length: 10 }, (_, index) => ({
      id: `w${String(index)}`,
      questionType: 'multi-session',
      baseCorrect: index < 3,
      validityCorrect: true,
    }));
    const record = buildMemoryValidityArmGate(
      gateInput({
        fixture: { path: 'longmemeval-full.json', sha256: SHA, tasks: 10, model: 'deepseek-flash', judge: true },
        arms: {
          base: billing(VALIDITY_ARM_CONFIG.baseArm),
          validity: billing(VALIDITY_ARM_CONFIG.validityArm, { llmCny: 2.6, coldAdjustedCny: 2.7, promptTokens: 1400 }),
        },
        rows: winning,
      }),
      SHA,
    );
    expect(record.verdicts.rowsAligned).toBe(true);
    expect(record.verdicts.validityAccuracyNotAboveBase).toBe(false);
    expect(record.verdicts.validityVsBaseNotSignificant).toBe(false);
    expect(record.verdicts.promotionFloorNotMet).toBe(false);
    expect(record.verdicts.shippingDefaultStaysPolarity).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);

    const expensive = buildMemoryValidityArmGate(
      gateInput({
        fixture: { path: 'longmemeval-full.json', sha256: SHA, tasks: 10, model: 'deepseek-flash', judge: true },
        arms: {
          base: billing(VALIDITY_ARM_CONFIG.baseArm),
          validity: billing(VALIDITY_ARM_CONFIG.validityArm, { llmCny: 4, coldAdjustedCny: 4, promptTokens: 1400 }),
        },
        rows: winning,
      }),
      SHA,
    );
    expect(expensive.verdicts.coldSurchargeBelowCeiling).toBe(false);
    expect(expensive.verdicts.promotionFloorNotMet).toBe(true);
    expect(expensive.verdicts.shippingDefaultStaysPolarity).toBe(true);

    const mismatched = buildMemoryValidityArmGate(
      gateInput({
        fixture: { path: 'longmemeval-full.json', sha256: SHA, tasks: 9, model: 'deepseek-flash', judge: true },
        arms: {
          base: billing('other-arm'),
          validity: billing('another-arm', { promptTokens: 900 }),
        },
      }),
      SHA,
    );
    expect(mismatched.verdicts.rowsAligned).toBe(false);
    expect(mismatched.verdicts.baseArmNameMatches).toBe(false);
    expect(mismatched.verdicts.validityArmNameMatches).toBe(false);
    expect(mismatched.verdicts.validityReadsMorePromptTokens).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryValidityArmGate(gateInput(), SHA);
    expect(() => validateValidityArmInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryValidityArmGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryValidityArmGate({ ...record, metric: 'drifted' } as MemoryValidityArmRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryValidityArmGate(null as unknown as MemoryValidityArmRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateValidityArmInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(
      /source.sha256/,
    );
    expect(() => validateValidityArmInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateValidityArmInput(gateInput({ config: null as unknown as ValidityArmInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateValidityArmInput(gateInput({ config: { ...VALIDITY_ARM_CONFIG, lane: 'locomo10' as 'longmemeval-s' } }), SHA),
    ).toThrow(/config.lane/);
    expect(() =>
      validateValidityArmInput(gateInput({ config: { ...VALIDITY_ARM_CONFIG, baseArm: 'x' } }), SHA),
    ).toThrow(/config arms or promotion rule/);
    expect(() =>
      validateValidityArmInput(gateInput({ config: { ...VALIDITY_ARM_CONFIG, promotionDeltaPp: 2 } }), SHA),
    ).toThrow(/config arms or promotion rule/);
    expect(() =>
      validateValidityArmInput(gateInput({ fixture: null as unknown as ValidityArmInput['fixture'] }), SHA),
    ).toThrow(/fixture must be/);
    expect(() =>
      validateValidityArmInput(gateInput({ fixture: { ...gateInput().fixture, path: '' } }), SHA),
    ).toThrow(/fixture.path/);
    expect(() =>
      validateValidityArmInput(gateInput({ fixture: { ...gateInput().fixture, sha256: 'x' } }), SHA),
    ).toThrow(/fixture.sha256/);
    expect(() =>
      validateValidityArmInput(gateInput({ fixture: { ...gateInput().fixture, tasks: 0 } }), SHA),
    ).toThrow(/positive integer/);
    expect(() =>
      validateValidityArmInput(gateInput({ fixture: { ...gateInput().fixture, model: '' } }), SHA),
    ).toThrow(/fixture.model/);
    expect(() =>
      validateValidityArmInput(
        gateInput({ fixture: { ...gateInput().fixture, judge: 'yes' as unknown as boolean } }),
        SHA,
      ),
    ).toThrow(/fixture.judge/);
    expect(() => validateValidityArmInput(gateInput({ arms: null as unknown as ValidityArmInput['arms'] }), SHA)).toThrow(
      /arms must be/,
    );
    expect(() =>
      validateValidityArmInput(gateInput({ arms: { ...gateInput().arms, base: null as unknown as ValidityArmBilling } }), SHA),
    ).toThrow(/arms.base must be/);
    expect(() =>
      validateValidityArmInput(
        gateInput({ arms: { ...gateInput().arms, base: billing('x', { calls: -1 }) } }),
        SHA,
      ),
    ).toThrow(/arms.base.calls/);
    expect(() =>
      validateValidityArmInput(
        gateInput({ arms: { ...gateInput().arms, base: billing('x', { llmCny: -1 }) } }),
        SHA,
      ),
    ).toThrow(/arms.base.llmCny/);
    expect(() =>
      validateValidityArmInput(
        gateInput({ arms: { ...gateInput().arms, validity: billing('x', { sha256: 'short' }) } }),
        SHA,
      ),
    ).toThrow(/arms.validity.sha256/);
    expect(() =>
      validateValidityArmInput(gateInput({ reference: [1 as unknown as string] }), SHA),
    ).toThrow(/reference/);
    expect(() => validateValidityArmInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() => validateValidityArmInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateValidityArmInput(gateInput({ rows: [null as unknown as ValidityArmRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...rows()[0]!, ...patch }) as unknown as ValidityArmRow;
    expect(() => validateValidityArmInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateValidityArmInput(gateInput({ rows: [badRow({ questionType: 'other' })] }), SHA)).toThrow(
      /unknown questionType/,
    );
    expect(() => validateValidityArmInput(gateInput({ rows: [badRow({ baseCorrect: 'yes' })] }), SHA)).toThrow(
      /booleans/,
    );
    const first = rows()[0]!;
    expect(() => validateValidityArmInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

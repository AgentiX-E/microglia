import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_ARM_CONFIG,
  checkMemoryValidityArmGate,
  memoryValidityArmLines,
  type MemoryValidityArmRecord,
  type ValidityArmInput,
} from '../memory-validity-arm-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-validity-arm-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-validity-arm-gate-r410.json');
const BASE_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-r395.json');
const VALIDITY_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ValidityArmInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ValidityArmInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-validity-arm-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R410 validity-arm gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryValidityArmRecord;
    checkMemoryValidityArmGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('393eadbce986e85c63649b433a01a70bf0e3f7e83238a1d6db652bfd7f18851c');
    expect(sha256(recordText)).toBe('82dd62b3747609ba458059233842b9a7b6dcded9b1c852054cf74b07756d64f3');
    expect(record.limitations).toHaveLength(4);
    expect(memoryValidityArmLines(record)).toHaveLength(12);
    expect(input.rows).toHaveLength(500);
  });

  it('reads the paired table, cost surcharge and strata between polarity and validity', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityArmRecord;
    expect(record.config).toEqual(VALIDITY_ARM_CONFIG);
    expect(record.readings).toEqual({
      n: 500,
      arms: {
        base: {
          arm: 'cortex-notes-window-stem-time-polarity',
          record: 'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
          planned: 500,
          correct: 401,
          accuracy: 0.802,
          calls: 998,
          promptTokens: 1873240,
          cachedTokens: 7673,
          llmCny: 2.8649,
          coldAdjustedCny: 2.873,
        },
        validity: {
          arm: 'cortex-notes-window-stem-time-polarity-validity',
          record: 'eval/results/poc-memory-lane-full-lme-polarity-validity-r410.json',
          planned: 500,
          correct: 394,
          accuracy: 0.788,
          calls: 997,
          promptTokens: 1997701,
          cachedTokens: 145789,
          llmCny: 2.9484,
          coldAdjustedCny: 3.1027,
        },
      },
      pairing: {
        from: 'cortex-notes-window-stem-time-polarity',
        to: 'cortex-notes-window-stem-time-polarity-validity',
        n: 500,
        bothCorrect: 385,
        fromOnly: 16,
        toOnly: 9,
        bothWrong: 90,
        gains: 9,
        losses: 16,
        deltaPp: -1.4,
        mcnemarP: 0.2295,
        fromAccuracy: 0.802,
        toAccuracy: 0.788,
      },
      strata: [
        { questionType: 'knowledge-update', n: 78, baseCorrect: 73, validityCorrect: 72 },
        { questionType: 'multi-session', n: 133, baseCorrect: 77, validityCorrect: 78 },
        { questionType: 'single-session-assistant', n: 56, baseCorrect: 56, validityCorrect: 56 },
        { questionType: 'single-session-preference', n: 30, baseCorrect: 18, validityCorrect: 17 },
        { questionType: 'single-session-user', n: 70, baseCorrect: 70, validityCorrect: 68 },
        { questionType: 'temporal-reasoning', n: 133, baseCorrect: 107, validityCorrect: 103 },
      ],
      cost: {
        baseTotalCny: 2.8649,
        validityTotalCny: 2.9484,
        surchargeCny: 0.0835,
        coldBaseCny: 2.873,
        coldValidityCny: 3.1027,
        coldSurchargeCny: 0.2297,
        costMultiple: 1.0291,
        extraPromptTokens: 124461,
      },
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      fixtureTasksComplete: true,
      baseArmNameMatches: true,
      validityArmNameMatches: true,
      validityReadsMorePromptTokens: true,
      validityAccuracyNotAboveBase: true,
      validityVsBaseNotSignificant: true,
      promotionFloorNotMet: true,
      coldSurchargeBelowCeiling: true,
      shippingDefaultStaysPolarity: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R395 and R410 records and the official LongMemEval-S fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityArmRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.fixture.sha256).toBe(
      'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211',
    );
    expect(record.arms.base.sha256).toBe(sha256(readFileSync(BASE_PATH, 'utf8')));
    expect(record.arms.validity.sha256).toBe(sha256(readFileSync(VALIDITY_PATH, 'utf8')));
    expect(record.arms.base.arm).toBe('cortex-notes-window-stem-time-polarity');
    expect(record.arms.validity.arm).toBe('cortex-notes-window-stem-time-polarity-validity');
    expect(input.rows.every((row) => typeof row.baseCorrect === 'boolean')).toBe(true);
    expect(input.rows.filter((row) => row.validityCorrect).length).toBe(394);
  });
});

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMBINED_ARM_CONFIG,
  checkMemoryCombinedArmGate,
  memoryCombinedArmLines,
  type CombinedArmInput,
  type MemoryCombinedArmRecord,
} from '../memory-combined-arm-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-combined-arm-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-combined-arm-gate-r408.json');

const BOUND = [
  'eval/results/poc-memory-lane-full-lme-window-r391.json',
  'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json',
  'eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
  'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json',
] as const;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: CombinedArmInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<CombinedArmInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-combined-arm-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R408 combined-arm gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryCombinedArmRecord;
    checkMemoryCombinedArmGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('834a07cd5fbf2605d32eb8eb0cf50be4cece685e61e178c673ec0a4d7b70535a');
    expect(sha256(recordText)).toBe('b847e71193c6670365632f91357897b391c03fe53ae8b40937dba91d084054d3');
    expect(record.limitations).toHaveLength(4);
    expect(memoryCombinedArmLines(record)).toHaveLength(16);
    expect(input.rows).toHaveLength(500);
  });

  it('reads the four arm bills, combined pairings and cost multiples', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCombinedArmRecord;
    expect(record.config).toEqual(COMBINED_ARM_CONFIG);
    expect(record.fixture).toEqual({
      path: 'longmemeval-full.json',
      sha256: 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211',
      tasks: 500,
      model: 'deepseek-flash',
      judge: true,
    });
    expect(record.readings.arms.lexical).toMatchObject({
      planned: 500,
      correct: 386,
      accuracy: 0.772,
      llmCny: 2.4588,
      coldAdjustedCny: 2.7946,
      totalCny: 2.4588,
    });
    expect(record.readings.arms.hybrid).toMatchObject({
      correct: 396,
      accuracy: 0.792,
      llmCny: 2.4725,
      coldAdjustedCny: 2.8322,
      embeddingCny: 3.1084,
      totalCny: 5.5809,
      coldTotalCny: 5.9406,
    });
    expect(record.readings.arms.polarity).toMatchObject({
      correct: 401,
      accuracy: 0.802,
      llmCny: 2.8649,
      coldAdjustedCny: 2.873,
      totalCny: 2.8649,
    });
    expect(record.readings.arms.combined).toMatchObject({
      correct: 401,
      accuracy: 0.802,
      llmCny: 2.4869,
      coldAdjustedCny: 2.8773,
      embeddingCny: 3.1084,
      totalCny: 5.5953,
      coldTotalCny: 5.9857,
    });
    expect(record.readings.pairings.combinedVsPolarity).toMatchObject({
      bothCorrect: 382,
      fromOnly: 19,
      toOnly: 19,
      bothWrong: 80,
      gains: 19,
      losses: 19,
      deltaPp: 0,
      mcnemarP: 1,
    });
    expect(record.readings.pairings.combinedVsHybrid).toMatchObject({
      bothCorrect: 389,
      fromOnly: 7,
      toOnly: 12,
      bothWrong: 92,
      deltaPp: 1,
      mcnemarP: 0.3593,
    });
    expect(record.readings.pairings.combinedVsLexical).toMatchObject({
      bothCorrect: 372,
      fromOnly: 14,
      toOnly: 29,
      bothWrong: 85,
      deltaPp: 3,
      mcnemarP: 0.0315,
    });
    expect(record.readings.cost).toEqual({
      combinedEmbeddingCny: 3.1084,
      combinedTotalCny: 5.5953,
      polarityTotalCny: 2.8649,
      combinedSurchargeCny: 2.7304,
      combinedColdSurchargeCny: 3.1127,
      combinedCostMultiple: 1.9531,
      combinedEmbeddingShare: 0.5555,
    });
    expect(record.readings.strata).toHaveLength(6);
    expect(record.readings.strata[1]).toEqual({
      questionType: 'multi-session',
      n: 133,
      lexicalCorrect: 74,
      hybridCorrect: 77,
      polarityCorrect: 77,
      combinedCorrect: 78,
    });
    expect(record.readings.strata[4]).toEqual({
      questionType: 'single-session-user',
      n: 70,
      lexicalCorrect: 68,
      hybridCorrect: 68,
      polarityCorrect: 70,
      combinedCorrect: 68,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the four arm records, the fixture and the verdict lines', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCombinedArmRecord;
    for (const relative of BOUND) {
      const text = readFileSync(resolve(__dirname, '../../../../..', relative), 'utf8');
      const arm = JSON.parse(text) as { fixture: { sha256: string }; arm: string };
      expect(arm.fixture.sha256).toBe(record.fixture.sha256);
      const billing = Object.values(record.arms).find((entry) => entry.record === relative);
      expect(billing).toBeDefined();
      expect(billing?.sha256).toBe(sha256(text));
      expect(billing?.arm).toBe(arm.arm);
    }
    const lines = memoryCombinedArmLines(record);
    expect(lines[0]).toBe('[memory-combined-arm] n=500 fixture=fbad039f');
    expect(lines[4]).toContain('arm=combined cortex-notes-window-stem-time-hybrid-pre32-polarity correct=401/500=0.8020');
    expect(lines[5]).toContain('pairing=combinedVsPolarity gains=19 losses=19 deltaPp=0.0000 p=1.0000');
    expect(lines[8]).toContain('cost combinedSurchargeCny=2.7304 coldSurchargeCny=3.1127 multiple=1.9531 embeddingShare=0.5555');
    expect(lines[15]).toContain('shippingDefaultStaysPolarity=true replicationVerified=true');
  });
});

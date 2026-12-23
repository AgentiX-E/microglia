import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_ARM_CONFIG,
  checkMemoryPolarityArmGate,
  memoryPolarityArmLines,
  type MemoryPolarityArmRecord,
  type PolarityArmGateInput,
} from '../memory-polarity-arm-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-polarity-arm-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-polarity-arm-gate-r395.json');
const TREATMENT_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PolarityArmGateInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PolarityArmGateInput, 'source'>;
  return {
    text,
    input: { ...parsed, source: { path: 'eval/fixtures/memory-polarity-arm-gate.json', sha256: sha256(text) } },
  };
}

describe('R395 polarity-arm record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPolarityArmRecord;
    checkMemoryPolarityArmGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('9e06951b584ee613935ca2c192671960b32a162ca877b794a337486dd1195d6d');
    expect(sha256(recordText)).toBe('65a42004fb581e1514079cac6739dd6d2066d2fe69223fe83d21a554b7a24776');
    expect(record.limitations.length).toBe(3);
    expect(memoryPolarityArmLines(record)).toHaveLength(6);
  });

  it('reads the R395 paired numbers: +3.00pp overall at p=0.0059, +7.69pp on knowledge-update', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPolarityArmRecord;
    expect(record.config).toEqual(POLARITY_ARM_CONFIG);
    expect(input.rows).toHaveLength(500);

    expect(record.arms.baseline).toMatchObject({
      arm: 'cortex-notes-window-stem-time',
      correct: 386,
      accuracy: 0.772,
      calls: 999,
      promptTokens: 1_855_850,
      completionTokens: 183_003,
      llmCny: 2.4588,
      embeddingTokens: 0,
      embeddingCny: 0,
      totalCny: 2.4588,
    });
    expect(record.arms.treatment).toMatchObject({
      arm: 'cortex-notes-window-stem-time-polarity',
      correct: 401,
      accuracy: 0.802,
      calls: 998,
      promptTokens: 1_873_240,
      completionTokens: 196_749,
      llmCny: 2.8649,
      embeddingTokens: 0,
      embeddingCny: 0,
      totalCny: 2.8649,
    });

    expect(record.paired).toEqual({
      n: 500,
      bothCorrect: 380,
      baselineOnly: 6,
      treatmentOnly: 21,
      bothWrong: 93,
      gains: 21,
      losses: 6,
      deltaPp: 3,
      mcnemarP: 0.0059,
      baselineAccuracy: 0.772,
      treatmentAccuracy: 0.802,
    });
    expect(record.stratum).toEqual({
      stratum: 'knowledge-update',
      n: 78,
      bothCorrect: 66,
      baselineOnly: 1,
      treatmentOnly: 7,
      bothWrong: 4,
      gains: 7,
      losses: 1,
      deltaPp: 7.6923,
      mcnemarP: 0.0703,
      baselineAccuracy: 0.859,
      treatmentAccuracy: 0.9359,
    });
    expect(record.cost).toEqual({
      baselineTotalCny: 2.4588,
      treatmentTotalCny: 2.8649,
      extraCny: 0.4061,
      extraCnyPerTask: 0.0008,
      promptGrowthShare: 0.0094,
      completionGrowthShare: 0.0751,
    });
    expect(record.verdicts).toEqual({
      treatmentAccuracyAboveBaseline: true,
      pairedDeltaSignificant: true,
      stratumAccuracyAboveBaseline: true,
      stratumDeltaSignificant: false,
      strataConsistent: true,
      noEmbeddingBilled: true,
      promptOverheadBelowFivePercent: true,
      rowsAligned: true,
      spendConsistent: true,
      replicationVerified: true,
    });
    checkMemoryPolarityArmGate(record, input, sha256(text));
  });

  it('binds the treatment record it was derived from: 500 tasks, judge true, 401 correct, no embedding', () => {
    const raw = JSON.parse(readFileSync(TREATMENT_PATH, 'utf8')) as {
      readonly arm: string;
      readonly judge: boolean;
      readonly planned: number;
      readonly dispatched: number;
      readonly skipped: number;
      readonly stop: string;
      readonly fixture: { readonly sha256: string; readonly tasks: number };
      readonly ceiling: { readonly calls: number; readonly cny: number };
      readonly embedding?: unknown;
      readonly totals: {
        readonly correct: number;
        readonly accuracy: number;
        readonly deterministicCorrect: number;
        readonly parseFailures: number;
        readonly calls: number;
        readonly promptTokens: number;
        readonly cachedTokens: number;
        readonly completionTokens: number;
        readonly cny: number;
      };
      readonly items: readonly { readonly correct: boolean; readonly pack: { readonly rendered: string } }[];
    };
    expect(raw.arm).toBe('cortex-notes-window-stem-time-polarity');
    expect(raw.judge).toBe(true);
    expect(raw.planned).toBe(500);
    expect(raw.dispatched).toBe(500);
    expect(raw.skipped).toBe(0);
    expect(raw.stop).toBe('completed');
    expect(raw.fixture).toEqual({
      sha256: 'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211',
      tasks: 500,
    });
    expect(raw.ceiling).toMatchObject({ calls: 1500, cny: 8 });
    expect(raw.embedding).toBeUndefined();
    expect(raw.totals).toMatchObject({
      correct: 401,
      accuracy: 0.802,
      deterministicCorrect: 296,
      parseFailures: 2,
      calls: 998,
      promptTokens: 1_873_240,
      cachedTokens: 7_673,
      completionTokens: 196_749,
      cny: 2.8649,
    });
    expect(raw.items.filter((item) => item.correct)).toHaveLength(401);
    expect(raw.items.every((item) => item.pack.rendered.includes('Time frame:'))).toBe(true);
    expect(raw.items.filter((item) => item.pack.rendered.length === 0)).toHaveLength(0);
  });
});

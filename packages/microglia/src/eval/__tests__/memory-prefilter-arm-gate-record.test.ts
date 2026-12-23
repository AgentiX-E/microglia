import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PREFILTER_ARM_CONFIG,
  checkMemoryPrefilterArmGate,
  memoryPrefilterArmLines,
  type MemoryPrefilterArmRecord,
  type PrefilterArmGateInput,
} from '../memory-prefilter-arm-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-prefilter-arm-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-prefilter-arm-gate-r394.json');
const TREATMENT_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PrefilterArmGateInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PrefilterArmGateInput, 'source'>;
  return {
    text,
    input: { ...parsed, source: { path: 'eval/fixtures/memory-prefilter-arm-gate.json', sha256: sha256(text) } },
  };
}

describe('R394 prefiltered-arm record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPrefilterArmRecord;
    checkMemoryPrefilterArmGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('d6b14a4f740a3cab279ffe7b78891e766d7baa686d6052817f00f7acac116b33');
    expect(sha256(recordText)).toBe('78201e8a26d46a8cd1513bcb1d9048bd63b8cfacf2dfd39f4d133591fa5bcde9');
    expect(record.limitations.length).toBe(3);
    expect(memoryPrefilterArmLines(record)).toHaveLength(6);
  });

  it('reads the R394 full-split numbers: +2pp over the lexical window at 10.5x lower embedding spend', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPrefilterArmRecord;
    expect(record.config).toEqual(PREFILTER_ARM_CONFIG);
    expect(input.rows).toHaveLength(500);

    // Baseline window arm (R391) and the prefiltered hybrid treatment (R394).
    expect(record.arms.baseline).toMatchObject({
      arm: 'cortex-notes-window-stem-time',
      correct: 386,
      accuracy: 0.772,
      llmCny: 2.4588,
      embeddingCny: 0,
      embeddingTokens: 0,
      totalCny: 2.4588,
    });
    expect(record.arms.treatment).toMatchObject({
      arm: 'cortex-notes-window-stem-time-hybrid-pre32',
      correct: 396,
      accuracy: 0.792,
      llmCny: 2.4725,
      embeddingCny: 3.1084,
      embeddingTokens: 6_216_709,
      totalCny: 5.5809,
    });
    // Dense-pool session hybrid reference (R384).
    expect(record.arms.dense).toMatchObject({
      arm: 'cortex-notes-session-stem-time-hybrid',
      correct: 170,
      accuracy: 0.34,
      llmCny: 0.8014,
      embeddingCny: 32.6643,
      embeddingTokens: 65_328_683,
      totalCny: 33.4657,
    });

    expect(record.paired).toEqual({
      bothCorrect: 374,
      baselineOnly: 12,
      treatmentOnly: 22,
      bothWrong: 92,
      gains: 22,
      losses: 12,
      deltaPp: 2,
      mcnemarP: 0.1214,
      baselineAccuracy: 0.772,
      treatmentAccuracy: 0.792,
      denseAccuracy: 0.34,
    });

    expect(record.cost).toEqual({
      charShare: 0.0969,
      denseEmbeddingTokens: 65_328_683,
      projectedTokens: 6_330_349,
      measuredTokens: 6_216_709,
      measuredOverProjected: 0.982,
      denseEmbeddingCny: 32.6643,
      treatmentEmbeddingCny: 3.1084,
      embeddingSavingCny: 29.5559,
      savingMultiple: 10.5084,
      denseTotalCny: 33.4657,
      treatmentTotalCny: 5.5809,
      baselineTotalCny: 2.4588,
    });

    expect(record.verdicts).toEqual({
      treatmentAccuracyAboveBaseline: true,
      pairedDeltaSignificant: false,
      embeddingBelowDenseReference: true,
      totalBelowDenseTotal: true,
      projectionWithinTwentyFivePercent: true,
      coverageAboveNinety: true,
      rowsAligned: true,
      countsConsistent: true,
      spendConsistent: true,
      replicationVerified: true,
    });
    expect(record.prefilter).toMatchObject({ k: 32, coverage: 0.9652, charShare: 0.0969 });
    checkMemoryPrefilterArmGate(record, input, sha256(text));
  });

  it('binds the treatment record it was derived from: 500 tasks, judge true, 396 correct, no parse ceiling hit', () => {
    const raw = JSON.parse(readFileSync(TREATMENT_PATH, 'utf8')) as {
      readonly arm: string;
      readonly judge: boolean;
      readonly planned: number;
      readonly dispatched: number;
      readonly skipped: number;
      readonly stop: string;
      readonly totals: { readonly correct: number; readonly accuracy: number; readonly parseFailures: number };
      readonly embedding: { readonly tokens: number; readonly cny: number; readonly inputs: number; readonly calls: number };
      readonly items: readonly { readonly correct: boolean; readonly pack: { readonly rendered: string } }[];
    };
    expect(raw.arm).toBe('cortex-notes-window-stem-time-hybrid-pre32');
    expect(raw.judge).toBe(true);
    expect(raw.planned).toBe(500);
    expect(raw.dispatched).toBe(500);
    expect(raw.skipped).toBe(0);
    expect(raw.stop).toBe('completed');
    expect(raw.totals.correct).toBe(396);
    expect(raw.totals.accuracy).toBe(0.792);
    expect(raw.totals.parseFailures).toBe(1);
    expect(raw.embedding).toMatchObject({ tokens: 6_216_709, cny: 3.1084, inputs: 17_261, calls: 1000 });
    expect(raw.items.filter((item) => item.correct)).toHaveLength(396);
    expect(raw.items.every((item) => item.pack.rendered.length <= 16_000)).toBe(true);
    expect(raw.items.filter((item) => item.pack.rendered.length === 0)).toHaveLength(0);
  });
});

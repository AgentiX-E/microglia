import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HYBRID_POLARITY_CONFIG,
  checkMemoryHybridPolarityGate,
  memoryHybridPolarityLines,
  type HybridPolarityInput,
  type MemoryHybridPolarityRecord,
} from '../memory-hybrid-polarity-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-hybrid-polarity-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-hybrid-polarity-gate-r403.json');
const LEXICAL_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-r391.json',
);
const HYBRID_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json',
);
const POLARITY_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: HybridPolarityInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<HybridPolarityInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-hybrid-polarity-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R403 hybrid-polarity gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryHybridPolarityRecord;
    checkMemoryHybridPolarityGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('2d4f523a2aa532f8815b23f63d4e006ddf2355f6f0b4a6094436f2ba3a71b1cc');
    expect(sha256(recordText)).toBe('4d178f6b9e63fc1a5a368f1afb5e9dae237ee28f15d476d2ee863fd4ffe2ab22');
    expect(record.limitations).toHaveLength(3);
    expect(memoryHybridPolarityLines(record)).toHaveLength(15);
    expect(input.rows).toHaveLength(500);
  });

  it('reads the three arm bills, pairwise tables and cost multiples', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryHybridPolarityRecord;
    expect(record.config).toEqual(HYBRID_POLARITY_CONFIG);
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
      planned: 500,
      correct: 396,
      accuracy: 0.792,
      llmCny: 2.4725,
      coldAdjustedCny: 2.8322,
      embeddingCny: 3.1084,
      totalCny: 5.5809,
      coldTotalCny: 5.9406,
    });
    expect(record.readings.arms.polarity).toMatchObject({
      planned: 500,
      correct: 401,
      accuracy: 0.802,
      llmCny: 2.8649,
      coldAdjustedCny: 2.873,
      totalCny: 2.8649,
    });
    expect(record.readings.pairings.polarityVsLexical).toMatchObject({
      bothCorrect: 380,
      fromOnly: 6,
      toOnly: 21,
      bothWrong: 93,
      deltaPp: 3,
      mcnemarP: 0.0059,
    });
    expect(record.readings.pairings.hybridVsLexical).toMatchObject({
      bothCorrect: 374,
      fromOnly: 12,
      toOnly: 22,
      bothWrong: 92,
      deltaPp: 2,
      mcnemarP: 0.1214,
    });
    expect(record.readings.pairings.polarityVsHybrid).toMatchObject({
      bothCorrect: 378,
      fromOnly: 18,
      toOnly: 23,
      bothWrong: 81,
      deltaPp: 1,
      mcnemarP: 0.5327,
    });
    expect(record.readings.cost).toEqual({
      hybridEmbeddingCny: 3.1084,
      hybridTotalCny: 5.5809,
      polarityTotalCny: 2.8649,
      hybridSurchargeCny: 2.716,
      hybridColdSurchargeCny: 3.0676,
      hybridCostMultiple: 1.948,
      hybridEmbeddingShare: 0.557,
    });
    expect(record.readings.strata).toEqual([
      { questionType: 'knowledge-update', n: 78, lexicalCorrect: 67, hybridCorrect: 68, polarityCorrect: 73 },
      { questionType: 'multi-session', n: 133, lexicalCorrect: 74, hybridCorrect: 77, polarityCorrect: 77 },
      { questionType: 'single-session-assistant', n: 56, lexicalCorrect: 55, hybridCorrect: 56, polarityCorrect: 56 },
      { questionType: 'single-session-preference', n: 30, lexicalCorrect: 15, hybridCorrect: 18, polarityCorrect: 18 },
      { questionType: 'single-session-user', n: 70, lexicalCorrect: 68, hybridCorrect: 68, polarityCorrect: 70 },
      { questionType: 'temporal-reasoning', n: 133, lexicalCorrect: 107, hybridCorrect: 109, polarityCorrect: 107 },
    ]);
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the three arm records and the official LongMemEval-S fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryHybridPolarityRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.arms.lexical.sha256).toBe(sha256(readFileSync(LEXICAL_PATH, 'utf8')));
    expect(record.arms.hybrid.sha256).toBe(sha256(readFileSync(HYBRID_PATH, 'utf8')));
    expect(record.arms.polarity.sha256).toBe(sha256(readFileSync(POLARITY_PATH, 'utf8')));
    expect(record.arms.lexical.record).toBe('eval/results/poc-memory-lane-full-lme-window-r391.json');
    expect(record.arms.hybrid.record).toBe(
      'eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-r394.json',
    );
    expect(record.arms.polarity.record).toBe('eval/results/poc-memory-lane-full-lme-window-polarity-r395.json');
    expect(record.arms.hybrid.embeddingTokens).toBe(6216709);
    expect(record.arms.hybrid.embeddingCalls).toBe(1000);
    expect(input.rows.every((row) => row.id.length > 0)).toBe(true);
    expect(new Set(input.rows.map((row) => row.id)).size).toBe(500);
  });
});

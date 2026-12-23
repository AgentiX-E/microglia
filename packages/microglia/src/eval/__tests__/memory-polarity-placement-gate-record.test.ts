import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  POLARITY_PLACEMENT_CONFIG,
  checkMemoryPolarityPlacementGate,
  memoryPolarityPlacementLines,
  type MemoryPolarityPlacementRecord,
  type PolarityPlacementGateInput,
} from '../memory-polarity-placement-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-polarity-placement-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-polarity-placement-gate-r397.json');
const TAIL_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-tail-r397.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PolarityPlacementGateInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PolarityPlacementGateInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-polarity-placement-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R397 polarity placement record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPolarityPlacementRecord;
    checkMemoryPolarityPlacementGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('91f8ce78c692fde47ef7ef1507efea15656f837f433e0e3137db8c34cdf9eadc');
    expect(sha256(recordText)).toBe('59091c3da6421ff040fd77d6b915e9f229b5b87031d0f30aae6cb60e1bb9dab6');
    expect(record.limitations.length).toBe(4);
    expect(memoryPolarityPlacementLines(record)).toHaveLength(12);
  });

  it('reads the placement ablation: frame alone +1.60pp, frame plus ordering +3.00pp', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPolarityPlacementRecord;
    expect(record.config).toEqual(POLARITY_PLACEMENT_CONFIG);
    expect(input.rows).toHaveLength(500);
    expect(record.arms.baseline).toMatchObject({
      arm: 'cortex-notes-window-stem-time',
      correct: 386,
      accuracy: 0.772,
      llmCny: 2.4588,
      coldAdjustedCny: 2.7946,
      cachedTokens: 317309,
    });
    expect(record.arms.head).toMatchObject({
      arm: 'cortex-notes-window-stem-time-polarity',
      correct: 401,
      accuracy: 0.802,
      llmCny: 2.8649,
      coldAdjustedCny: 2.873,
      cachedTokens: 7673,
    });
    expect(record.arms.tail).toMatchObject({
      arm: 'cortex-notes-window-stem-time-polarity-tail',
      correct: 394,
      accuracy: 0.788,
      llmCny: 1.1318,
      coldAdjustedCny: 2.8428,
      cachedTokens: 1616633,
    });
    expect(record.pairings.headVsBaseline).toMatchObject({
      bothCorrect: 380, fromOnly: 6, toOnly: 21, bothWrong: 93, deltaPp: 3, mcnemarP: 0.0059,
    });
    expect(record.pairings.tailVsBaseline).toMatchObject({
      bothCorrect: 375, fromOnly: 11, toOnly: 19, bothWrong: 95, deltaPp: 1.6, mcnemarP: 0.2005,
    });
    expect(record.pairings.tailVsHead).toMatchObject({
      bothCorrect: 387, fromOnly: 14, toOnly: 7, bothWrong: 92, deltaPp: -1.4, mcnemarP: 0.1892,
    });
    expect(record.stratum.headVsBaseline).toMatchObject({ n: 78, deltaPp: 7.6923, mcnemarP: 0.0703 });
    expect(record.stratum.tailVsBaseline).toMatchObject({ n: 78, deltaPp: 6.4103, mcnemarP: 0.1797 });
    expect(record.stratum.tailVsHead).toMatchObject({ n: 78, deltaPp: -1.2821, mcnemarP: 1 });
    expect(record.cost).toEqual({
      baselineColdCny: 2.7946,
      headColdCny: 2.873,
      tailColdCny: 2.8428,
      headColdGapCny: 0.0784,
      tailColdGapCny: 0.0482,
      headColdGapShare: 0.0281,
      tailColdGapShare: 0.0172,
      baselineCachedShare: 0.171,
      headCachedShare: 0.0041,
      tailCachedShare: 0.8634,
    });
    expect(record.cache).toEqual({
      priorRecord: 'eval/results/poc-memory-lane-window-unit-r390.json',
      priorArm: 'cortex-notes-window-stem-time',
      priorTasks: 100,
      sharedPrompts: 84,
      sharedCachedTokens: 276093,
    });
    expect(record.verdicts).toEqual({
      headAccuracyAboveBaseline: true,
      headDeltaSignificant: true,
      tailAccuracyAboveBaseline: true,
      tailDeltaSignificant: false,
      frameContributes: true,
      orderContributes: true,
      tailRecoversHalfHeadGain: true,
      baselineCacheWarmedByPrior: true,
      coldGapBelowFivePercent: true,
      noEmbeddingBilled: true,
      rowsAligned: true,
      replicationVerified: true,
    });
    checkMemoryPolarityPlacementGate(record, input, sha256(text));
  });

  it('binds the R397 tail record it was derived from', () => {
    const raw = JSON.parse(readFileSync(TAIL_PATH, 'utf8')) as Record<string, unknown>;
    expect(raw['arm']).toBe('cortex-notes-window-stem-time-polarity-tail');
    expect(raw['judge']).toBe(true);
    expect(raw['stop']).toBe('completed');
    const fixture = raw['fixture'] as { readonly sha256: string; readonly tasks: number };
    expect(fixture.sha256).toBe('fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211');
    expect(fixture.tasks).toBe(500);
    expect(raw['embedding']).toBeUndefined();
    expect(raw['totals']).toMatchObject({
      correct: 394,
      accuracy: 0.788,
      deterministicCorrect: 296,
      parseFailures: 1,
      calls: 999,
      promptTokens: 1872443,
      cachedTokens: 1616633,
      completionTokens: 189918,
      cny: 1.1318,
    });
    const items = raw['items'] as readonly { readonly pack: { readonly rendered: string } }[];
    expect(items).toHaveLength(500);
    expect(items.every((item) => item.pack.rendered.includes('Time frame:'))).toBe(true);
    expect(items.every((item) => item.pack.rendered.includes('Notes above'))).toBe(true);
  });
});


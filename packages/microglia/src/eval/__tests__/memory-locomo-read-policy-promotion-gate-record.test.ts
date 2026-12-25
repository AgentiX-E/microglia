import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_PROMOTION_CONFIG,
  READ_PROMOTION_LIMITATIONS,
  checkReadPromotionGate,
  readPromotionGateLines,
  type MemoryReadPromotionRecord,
  type ReadPromotionInput,
} from '../memory-locomo-read-policy-promotion-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-promotion-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-policy-promotion-gate-r419.json');
const R418_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-staged-r418.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPromotionInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPromotionInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-promotion-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R419 read-policy promotion record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPromotionRecord;
    checkReadPromotionGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('5fff8bd0199bf1a88a57a1903ae4af413f44731c30caa11b8352cc8da16ab01b');
    expect(sha256(recordText)).toBe('1fa1764d40670aec97bc6116980b5be74cc2963d28e3245ab04d43b186b5b174');
    expect(record.limitations).toEqual(READ_PROMOTION_LIMITATIONS);
    expect(readPromotionGateLines(record)).toHaveLength(7);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the paired promotion decision on the R418 staged record', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPromotionRecord;
    expect(record.config).toEqual(READ_PROMOTION_CONFIG);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.baseCorrect).toBe(1031);
    expect(record.readings.baseAccuracy).toBe(0.5191);
    expect(record.readings.finalCorrect).toBe(1195);
    expect(record.readings.finalAccuracy).toBe(0.6017);
    expect(record.readings.netGain).toBe(164);
    expect(record.readings.netGainPp).toBe(8.2578);
    expect(record.readings.paired).toEqual({
      bothCorrect: 944,
      policyOnlyCorrect: 251,
      baseOnlyCorrect: 87,
      bothWrong: 704,
    });
    expect(record.readings.mcnemarP).toBe(1.405684e-19);
    expect(record.readings.flagged).toBe(667);
    expect(record.readings.checkSupported).toBe(89);
    expect(record.readings.checkUnsupported).toBe(578);
    expect(record.readings.released).toBe(144);
    expect(record.readings.abstained).toBe(434);
    expect(record.readings.outsideFlagged).toBe(89);
    expect(record.readings.unparsedRate).toBe(0);
    expect(record.readings.answerableBaseCorrect).toBe(987);
    expect(record.readings.answerableFinalCorrect).toBe(900);
    expect(record.readings.answerableDelta).toBe(-87);
    expect(record.readings.adversarialBaseCorrect).toBe(44);
    expect(record.readings.adversarialFinalCorrect).toBe(295);
    expect(record.readings.adversarialDelta).toBe(251);
    expect(record.readings.categories).toEqual([
      { category: 1, n: 282, baseCorrect: 116, finalCorrect: 97, delta: -19, gains: 0, losses: 19, lossShareOfBaseCorrect: 0.1638, netNonNegative: false },
      { category: 2, n: 321, baseCorrect: 195, finalCorrect: 183, delta: -12, gains: 0, losses: 12, lossShareOfBaseCorrect: 0.0615, netNonNegative: false },
      { category: 3, n: 96, baseCorrect: 29, finalCorrect: 24, delta: -5, gains: 0, losses: 5, lossShareOfBaseCorrect: 0.1724, netNonNegative: false },
      { category: 4, n: 841, baseCorrect: 647, finalCorrect: 596, delta: -51, gains: 0, losses: 51, lossShareOfBaseCorrect: 0.0788, netNonNegative: false },
      { category: 5, n: 446, baseCorrect: 44, finalCorrect: 295, delta: 251, gains: 251, losses: 0, lossShareOfBaseCorrect: 0, netNonNegative: true },
    ]);
    expect(record.readings.cost).toEqual({
      answerUsd: 0.822,
      answerCny: 5.9184,
      policyUsd: 0.0722,
      policyCny: 0.5198,
      totalUsd: 0.8942,
      totalCny: 6.4382,
      coldAnswerUsd: 3.2298,
      coldAnswerCny: 23.2546,
      coldPolicyUsd: 0.0741,
      coldPolicyCny: 0.5335,
      coldTotalUsd: 3.3039,
      coldTotalCny: 23.7881,
      policyCnyPerNetCorrect: 0.00317,
      policyShareOfTotal: 0.0807,
      policyCalls: 1245,
      policyPeakCalls: 1105,
      policyOffPeakCalls: 140,
      policyPeakShare: 0.8876,
    });
    expect(record.readings.sotaReferenceAccuracy).toBe(0.947);
    expect(record.readings.gapToSotaPp).toBe(34.5288);
    expect(record.readings.criteria).toEqual({
      mcnemarSignificant: true,
      netGainAtLeastTarget: true,
      gainsExceedLosses: true,
      unparsedRateWithinBound: true,
      costMatchesRecorded: true,
      costEfficient: true,
      answerableHarmBounded: true,
      perCategoryNetNonNegative: false,
    });
    expect(record.readings.decision).toBe('conditional');
    expect(record.readings.failedCriteria).toEqual(['perCategoryNetNonNegative']);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecorded: true,
      finalMatchesRecorded: true,
      stageCountsMatchRecorded: true,
      pairedPartitionsRows: true,
      mcnemarSignificant: true,
      netGainAtLeastTarget: true,
      gainsExceedLosses: true,
      unparsedRateWithinBound: true,
      costMatchesRecorded: true,
      costEfficient: true,
      answerableHarmBounded: true,
      perCategoryNetNonNegative: false,
      decisionMatchesRegistered: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R418 staged record', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPromotionRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(source.recordSha256).toBe('b036e17465ddcf51b6425646513055cf126d5d891655537b80abfb9492a4b624');
    expect(source.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(source.derivedBy).toContain('memory-locomo-read-policy-promotion-gate');
    expect(input.rows.filter((row) => row.flagged)).toHaveLength(667);
    expect(input.rows.filter((row) => !row.baseCorrect && row.finalCorrect)).toHaveLength(251);
    expect(input.rows.filter((row) => row.baseCorrect && !row.finalCorrect)).toHaveLength(87);
  });
});

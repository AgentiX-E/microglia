import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_SEEDED_CONFIG,
  READ_POLICY_SEEDED_LIMITATIONS,
  checkReadPolicySeededHeadroomGate,
  readPolicySeededHeadroomGateLines,
  type MemoryReadPolicySeededHeadroomRecord,
  type ReadPolicySeededInput,
} from '../memory-locomo-read-policy-seeded-headroom-gate.js';

const FIXTURE_PATH = resolve(
  __dirname,
  '../../../../../eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json',
);
const RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-locomo-read-policy-seeded-headroom-gate-r423.json',
);
const R418_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-staged-r418.json',
);
const R422_FIXTURE_PATH = resolve(
  __dirname,
  '../../../../../eval/fixtures/memory-locomo-read-policy-evidence-gate.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPolicySeededInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPolicySeededInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R423 answer-seeded evidence headroom record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPolicySeededHeadroomRecord;
    checkReadPolicySeededHeadroomGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('33ddd8fc9ca7d6005d42d77990c368014cac884e0c39a0445a4a0124ad5d7bff');
    expect(sha256(recordText)).toBe('972b66dc863ccff00b325839884b0c5bea821b7abac999e9d61d721284f26288');
    expect(record.limitations).toEqual(READ_POLICY_SEEDED_LIMITATIONS);
    expect(readPolicySeededHeadroomGateLines(record)).toHaveLength(6);
    expect(input.rows).toHaveLength(434);
  });

  it('reads the loss and gain visibility under current and seeded selection', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicySeededHeadroomRecord;
    expect(record.config).toEqual(READ_POLICY_SEEDED_CONFIG);
    const readings = record.readings;
    expect(readings.n).toBe(434);
    expect(readings.counts).toEqual({ loss: 87, gain: 251, neutral: 96 });
    expect(readings.visibility.loss).toEqual({
      n: 87,
      inPack: 85,
      currentCheck: 9,
      currentRescue: 27,
      currentEither: 31,
      seededCheck: 67,
      seededRescue: 71,
      seededEither: 75,
    });
    expect(readings.visibility.gain).toEqual({
      n: 251,
      inPack: 243,
      currentCheck: 179,
      currentRescue: 14,
      currentEither: 185,
      seededCheck: 217,
      seededRescue: 21,
      seededEither: 220,
    });
    expect(readings.visibility.neutral).toEqual({
      n: 96,
      inPack: 67,
      currentCheck: 27,
      currentRescue: 18,
      currentEither: 35,
      seededCheck: 49,
      seededRescue: 38,
      seededEither: 53,
    });
    expect(readings.probe).toEqual({
      rows: 434,
      maxCalls: 868,
      checkPromptChars: 562263,
      rescuePromptChars: 526618,
      maxCheckPromptChars: 1728,
      maxRescuePromptChars: 1675,
      worstCaseCny: 2.5924,
      ceilingCalls: 900,
      ceilingCny: 3,
      expectedCnyLow: 0.3,
      expectedCnyHigh: 0.7,
    });
    expect(readings.thresholds).toEqual({
      lossesReductionTarget: 50,
      lossesHalvedTarget: 30,
      maxAnswerableLossShare: 0.2,
      mcnemarAlpha: 0.001,
      unparsedRateBound: 0.01,
      netGainAtLeast: 164,
    });
    expect(readings.previousFinalCorrect).toBe(1219);
    expect(readings.sotaGapPp).toBe(33.3203);
    expect(record.verdicts).toEqual({
      rowsAlignWithR422: true,
      lossEvidenceInPack: true,
      gainEvidenceInPack: true,
      seededCoversMoreLosses: true,
      seededRetainsGainWitnesses: true,
      probePlanMatchesAbstained: true,
      probeWorstCaseWithinCeiling: true,
      probeExpectedRangeWithinCeiling: true,
      replicationVerified: true,
    });
  });

  it('binds the R418 record and R422 fixture digests', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicySeededHeadroomRecord;
    const source = record.sources[0]!;
    expect(source.record).toBe('eval/results/poc-memory-lane-full-locomo-staged-r418.json');
    expect(source.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(source.recordSha256).toMatch(/^b036e174/);
    expect(source.fixture).toBe('eval/fixtures/memory-locomo-read-policy-evidence-gate.json');
    expect(source.fixtureSha256).toBe(sha256(readFileSync(R422_FIXTURE_PATH, 'utf8')));
    expect(source.fixtureSha256).toMatch(/^d7943caa/);
  });
});

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_HEADROOM_CONFIG,
  READ_POLICY_HEADROOM_LIMITATIONS,
  checkReadPolicyHeadroomGate,
  readPolicyHeadroomGateLines,
  type MemoryReadPolicyHeadroomRecord,
  type ReadPolicyHeadroomInput,
} from '../memory-locomo-read-policy-headroom-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-headroom-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-policy-headroom-gate-r421.json');
const R418_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-staged-r418.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPolicyHeadroomInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPolicyHeadroomInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-headroom-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R421 read-policy evidence headroom record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPolicyHeadroomRecord;
    checkReadPolicyHeadroomGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('72ce534782cac7f89430b83a02de31eb01761d28a363f5bd0a8d50254aca0af8');
    expect(sha256(recordText)).toBe('c5cdde31f58e93df192efee5dfabd9f242d47096b3690f1d4a77d75eb906895e');
    expect(record.limitations).toEqual(READ_POLICY_HEADROOM_LIMITATIONS);
    expect(readPolicyHeadroomGateLines(record)).toHaveLength(6);
    expect(input.rows).toHaveLength(667);
  });

  it('reads the strata, loss headroom and probe registration', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyHeadroomRecord;
    expect(record.config).toEqual(READ_POLICY_HEADROOM_CONFIG);
    const readings = record.readings;
    expect(readings.n).toBe(667);
    expect(readings.counts).toEqual({
      loss: 87,
      gain: 251,
      abstainedAnswerableWrong: 72,
      abstainedAdversarialBaseCorrect: 24,
      released: 144,
      outside: 89,
    });
    expect(readings.loss).toEqual({
      packHasGold: 81,
      currentVisible: 36,
      widerVisible: 53,
      newlyVisibleCheck: 7,
      newlyVisibleRescue: 22,
      newlyVisibleEither: 17,
      unseenEvenWider: 34,
    });
    expect(readings.strata.loss).toEqual({
      n: 87,
      packHasGold: 81,
      currentCheckGold: 31,
      currentRescueGold: 25,
      widerCheckGold: 38,
      widerRescueGold: 47,
      widerCheckAddsTurn: 86,
      widerRescueAddsTurn: 84,
    });
    expect(readings.strata.gain.widerCheckAddsTurn).toBe(248);
    expect(readings.strata.gain.widerRescueAddsTurn).toBe(242);
    expect(readings.strata.abstainedAnswerableWrong).toMatchObject({ n: 72, packHasGold: 57, widerRescueGold: 32 });
    expect(readings.strata.abstainedAdversarialBaseCorrect.n).toBe(24);
    expect(readings.strata.released).toMatchObject({ n: 144, packHasGold: 109, widerRescueGold: 98 });
    expect(readings.strata.outside).toMatchObject({ n: 89, packHasGold: 81, widerCheckGold: 77 });
    expect(readings.probe).toMatchObject({
      rows: 434,
      maxCalls: 868,
      checkPromptChars: 560247,
      rescuePromptChars: 483405,
      maxCheckPromptChars: 1729,
      maxRescuePromptChars: 1632,
      worstCaseCny: 2.4947,
      ceilingCalls: 900,
      ceilingCny: 3,
      expectedCnyLow: 0.4,
      expectedCnyHigh: 0.9,
    });
    expect(readings.thresholds).toEqual({ lossReductionTarget: 77, lossHalfTarget: 43 });
    expect(readings.sotaGapPp).toBe(34.5288);
    expect(record.verdicts).toEqual({
      rowsAlignWithStaged: true,
      goldVisibleInPackForLoss: true,
      widerEvidenceExpandsCoverage: true,
      lossHeadroomAboveTenRows: true,
      gainStratumHasNoGold: true,
      probePlanMatchesAbstained: true,
      probeWorstCaseWithinCeiling: true,
      probeExpectedRangeWithinCeiling: true,
      replicationVerified: true,
    });
  });

  it('binds the source record and full fixture digests', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyHeadroomRecord;
    expect(record.sources[0]!.record).toBe('eval/results/poc-memory-lane-full-locomo-staged-r418.json');
    expect(record.sources[0]!.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(record.sources[0]!.recordSha256).toMatch(/^b036e174/);
    expect(record.sources[0]!.fixture).toBe('locomo-full.json');
    expect(record.sources[0]!.fixtureSha256).toMatch(/^aae63643/);
  });
});

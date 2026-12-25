import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_REFINEMENTS,
  READ_POLICY_RESIDUAL_CONFIG,
  READ_POLICY_RESIDUAL_LIMITATIONS,
  checkReadPolicyResidualGate,
  readPolicyResidualGateLines,
  type MemoryReadPolicyResidualRecord,
  type ReadPolicyResidualInput,
} from '../memory-locomo-read-policy-residual-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-residual-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-policy-residual-gate-r420.json');
const R418_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-staged-r418.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPolicyResidualInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPolicyResidualInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-residual-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R420 read-policy residual record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPolicyResidualRecord;
    checkReadPolicyResidualGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('eb35ba6c624d28d73ac3e1cd6ae055500058c725d9812f4069519135ac7bfc50');
    expect(sha256(recordText)).toBe('46c9ae8715a2b913b2cdeb132bc643bffebf682c39a7862e3936322e1e5cc4dc');
    expect(record.limitations).toEqual(READ_POLICY_RESIDUAL_LIMITATIONS);
    expect(readPolicyResidualGateLines(record)).toHaveLength(6);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the residual buckets, oracle and refinement table', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyResidualRecord;
    expect(record.config).toEqual(READ_POLICY_RESIDUAL_CONFIG);
    const readings = record.readings;
    expect(readings.n).toBe(1986);
    expect(readings.baseCorrect).toBe(1031);
    expect(readings.finalCorrect).toBe(1195);
    expect(readings.residualErrors).toBe(791);
    expect(readings.buckets).toEqual({
      unflaggedWrong: 533,
      outsideFlaggedWrong: 30,
      releasedWrong: 69,
      abstainedAnswerableWrong: 72,
      policyLoss: 87,
    });
    expect(readings.policyGain).toBe(251);
    const cell = (outcome: string, baseCorrect: boolean, finalCorrect: boolean): number =>
      readings.decisionTable.find(
        (entry) => entry.outcome === outcome && entry.baseCorrect === baseCorrect && entry.finalCorrect === finalCorrect,
      )!.n;
    expect(readings.decisionTable).toHaveLength(12);
    expect(cell('outside', true, true)).toBe(845);
    expect(cell('outside', false, false)).toBe(563);
    expect(cell('released', true, true)).toBe(75);
    expect(cell('released', false, false)).toBe(69);
    expect(cell('abstained', true, true)).toBe(24);
    expect(cell('abstained', true, false)).toBe(87);
    expect(cell('abstained', false, true)).toBe(251);
    expect(cell('abstained', false, false)).toBe(72);
    expect(readings.stages).toEqual({
      flagged: 667,
      checkSupported: 89,
      checkUnsupported: 578,
      checkUnparsed: 0,
      rescueSupported: 144,
      rescueUnsupported: 434,
      rescueUnparsed: 0,
      released: 144,
      abstained: 434,
      outsideFlagged: 89,
    });
    expect(readings.flagAdversarial).toBe(306);
    expect(readings.adversarialTasks).toBe(446);
    expect(readings.flagPrecision).toBe(0.4588);
    expect(readings.flagRecall).toBe(0.6861);
    expect(readings.flaggedBaseCorrect).toBe(245);
    expect(readings.unflaggedAdversarial).toEqual({ n: 140, baseCorrect: 19, finalCorrect: 19 });
    expect(readings.oracle).toEqual({
      flagSetCorrect: 1312,
      oracleGain: 117,
      recoverablePolicyLoss: 87,
      recoverableFlaggedAdversarial: 30,
      oracleAccuracy: 0.6606,
    });
    expect(readings.refinements.map((entry) => entry.name)).toEqual([...READ_POLICY_REFINEMENTS]);
    expect(readings.refinements).toEqual([
      { name: 'identity', kind: 'identity', keptFlagRows: null, finalCorrect: 1195, delta: 0, savedLosses: 0, lostGains: 0 },
      { name: 'flagMarginAtLeastOne', kind: 'flag', keptFlagRows: 409, finalCorrect: 1160, delta: -35, savedLosses: 36, lostGains: 71 },
      { name: 'flagMarginAtLeastTwo', kind: 'flag', keptFlagRows: 126, finalCorrect: 1102, delta: -93, savedLosses: 74, lostGains: 167 },
      { name: 'flagSumOtherStrict', kind: 'flag', keptFlagRows: 400, finalCorrect: 1185, delta: -10, savedLosses: 46, lostGains: 56 },
      { name: 'flagCntOtherStrict', kind: 'flag', keptFlagRows: 344, finalCorrect: 1154, delta: -41, savedLosses: 48, lostGains: 89 },
      { name: 'flagNamedZeroOnly', kind: 'flag', keptFlagRows: 8, finalCorrect: 1034, delta: -161, savedLosses: 85, lostGains: 246 },
      { name: 'releaseFullyAttested', kind: 'release', keptFlagRows: null, finalCorrect: 1050, delta: -145, savedLosses: 79, lostGains: 224 },
      { name: 'releaseReplyAtLeastEightTerms', kind: 'release', keptFlagRows: null, finalCorrect: 1197, delta: 2, savedLosses: 3, lostGains: 1 },
      { name: 'releaseReplyAtLeastTenTerms', kind: 'release', keptFlagRows: null, finalCorrect: 1196, delta: 1, savedLosses: 1, lostGains: 0 },
      { name: 'releaseEmptyRescueEvidence', kind: 'release', keptFlagRows: null, finalCorrect: 1192, delta: -3, savedLosses: 2, lostGains: 5 },
      { name: 'releaseAttestedInRescue', kind: 'release', keptFlagRows: null, finalCorrect: 1142, delta: -53, savedLosses: 22, lostGains: 75 },
    ]);
    expect(readings.bestRefinement).toBe('releaseReplyAtLeastEightTerms');
    expect(readings.bestRefinementDelta).toBe(2);
    expect(readings.refinementHeadroomThreshold).toBe(5.85);
    expect(readings.sotaReferenceAccuracy).toBe(0.947);
    expect(readings.gapToSotaPp).toBe(34.5288);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecorded: true,
      finalMatchesRecorded: true,
      residualMatchesRecorded: true,
      bucketsPartitionResidual: true,
      bucketCountsMatchRecorded: true,
      decisionTablePartitionsRows: true,
      stageCountsMatchRecorded: true,
      oracleMatchesRecorded: true,
      flagPrecisionBelowThreshold: true,
      unflaggedAdversarialMatchesRecorded: true,
      refinementTableOrdered: true,
      refinementDeltaMatches: true,
      bestRefinementMatchesRegistered: true,
      zeroCallHeadroomBelowThreshold: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R418 staged record', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyResidualRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(source.recordSha256).toBe('b036e17465ddcf51b6425646513055cf126d5d891655537b80abfb9492a4b624');
    expect(source.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(source.derivedBy).toContain('memory-locomo-read-policy-residual-gate');
    expect(input.rows.filter((row) => row.flagged)).toHaveLength(667);
    expect(input.rows.filter((row) => row.flagged && row.adversarial)).toHaveLength(306);
    expect(input.rows.filter((row) => !row.flagged && row.adversarial)).toHaveLength(140);
  });
});

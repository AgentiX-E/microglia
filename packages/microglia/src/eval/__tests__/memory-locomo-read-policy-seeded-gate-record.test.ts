import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_SEEDED_GATE_CONFIG,
  READ_POLICY_SEEDED_GATE_LIMITATIONS,
  READ_POLICY_SEEDED_PROBE_CONFIG,
  checkReadPolicySeededGate,
  readPolicySeededGateLines,
  readPolicySeededProbeLines,
  readPolicySeededProbeTotals,
  type MemoryReadPolicySeededRecord,
  type ReadPolicySeededGateInput,
  type ReadPolicySeededProbeRecord,
} from '../memory-locomo-read-policy-seeded-gate.js';

const ROOT = resolve(__dirname, '../../../../..');
const FIXTURE_PATH = resolve(ROOT, 'eval/fixtures/memory-locomo-read-policy-seeded-gate.json');
const RECORD_PATH = resolve(ROOT, 'eval/results/poc-memory-locomo-read-policy-seeded-gate-r424.json');
const PROBE_PATH = resolve(ROOT, 'eval/results/poc-memory-locomo-read-policy-seeded-probe-r424.json');
const R418_RECORD_PATH = resolve(ROOT, 'eval/results/poc-memory-lane-full-locomo-staged-r418.json');
const R422_FIXTURE_PATH = resolve(ROOT, 'eval/fixtures/memory-locomo-read-policy-evidence-gate.json');
const R423_FIXTURE_PATH = resolve(ROOT, 'eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPolicySeededGateInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPolicySeededGateInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-seeded-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R424 answer-seeded read-policy gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPolicySeededRecord;
    checkReadPolicySeededGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('1878dd012b795ee3857bc06aac196143470b48b8d29a13a88d4a5876a6b69a54');
    expect(sha256(recordText)).toBe('f4e8b7607a4edd2e61879ac2a030482281d6e76de01fb55636e9e5ad7eb8d905');
    expect(record.limitations).toEqual(READ_POLICY_SEEDED_GATE_LIMITATIONS);
    expect(record.limitations).toHaveLength(4);
    expect(readPolicySeededGateLines(record)).toHaveLength(7);
    expect(input.rows).toHaveLength(667);
  });

  it('replays the paid probe record from its stored replies', () => {
    const probeText = readFileSync(PROBE_PATH, 'utf8');
    const probe = JSON.parse(probeText) as ReadPolicySeededProbeRecord;
    expect(sha256(probeText)).toBe('c6e082c7f88b7fa175900605e4f8eb63daf24222df089f04dde9151e4ad195ac');
    expect(probe.config).toEqual(READ_POLICY_SEEDED_PROBE_CONFIG);
    expect(probe.stop).toBe('completed');
    expect(probe.planned).toBe(434);
    expect(probe.dispatchedRows).toBe(434);
    expect(probe.items).toHaveLength(810);
    expect(JSON.stringify(readPolicySeededProbeTotals(probe.items, probe.model))).toBe(
      JSON.stringify(probe.totals),
    );
    expect(probe.totals).toEqual({
      calls: 810,
      promptTokens: 238057,
      cachedTokens: 10868,
      completionTokens: 3165,
      usd: 0.036,
      cny: 0.2592,
      checkItems: 434,
      rescueItems: 376,
      supported: 75,
      unsupported: 735,
      unparsed: 0,
    });
    expect(probe.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      promptsHashed: true,
      labelsParsed: true,
    });
    expect(readPolicySeededProbeLines(probe)).toHaveLength(3);
  });

  it('reads the precision-candidate outcome on the 667 flagged rows', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicySeededRecord;
    expect(record.config).toEqual(READ_POLICY_SEEDED_GATE_CONFIG);
    const readings = record.readings;
    expect(readings.n).toBe(667);
    expect(readings.reprobed).toBe(434);
    expect(readings.unresampled).toBe(233);
    expect(readings.baseCorrect).toBe(1031);
    expect(readings.stagedFinalCorrect).toBe(1195);
    expect(readings.previousFinalCorrect).toBe(1219);
    expect(readings.finalCorrect).toBe(1241);
    expect(readings.deltaVsBase).toBe(210);
    expect(readings.deltaVsBasePp).toBe(10.574);
    expect(readings.deltaVsStaged).toBe(46);
    expect(readings.deltaVsStagedPp).toBe(2.3162);
    expect(readings.deltaVsPrevious).toBe(22);
    expect(readings.deltaVsPreviousPp).toBe(1.1078);
    expect(readings.losses).toBe(39);
    expect(readings.gains).toBe(249);
    expect(readings.previousLosses).toBe(60);
    expect(readings.previousGains).toBe(248);
    expect(readings.stagedLosses).toBe(87);
    expect(readings.stagedGains).toBe(251);
    expect(readings.pairedVsPrevious).toEqual({
      bothCorrect: 1212,
      newOnly: 29,
      previousOnly: 7,
      bothWrong: 374,
      mcnemarP: 0.0003125512,
    });
    expect(readings.pairedVsBase).toEqual({
      bothCorrect: 992,
      newOnly: 249,
      previousOnly: 39,
      bothWrong: 706,
      mcnemarP: 1.298743e-38,
    });
    expect(readings.unparsed).toBe(0);
    expect(readings.labelCount).toBe(810);
    expect(readings.unparsedRate).toBe(0);
    expect(readings.decision).toBe('precision-candidate');
    expect(readings.failedCriteria).toEqual(['lossesHalved', 'perCategoryNetNonNegative']);
    expect(readings.criteria).toEqual({
      probeCeilingRespected: true,
      unparsedWithinBound: true,
      beatsStaged: true,
      beatsPrevious: true,
      lossesReduced: true,
      lossesHalved: false,
      answerableHarmBounded: true,
      perCategoryNetNonNegative: false,
      mcnemarSignificantVsBase: true,
      mcnemarSignificantVsPrevious: true,
      netGainAtLeastStaged: true,
    });
    expect(readings.sotaGapPp).toBe(32.2126);
    expect(readings.categories).toEqual([
      { category: 1, n: 282, baseCorrect: 116, stagedCorrect: 97, previousCorrect: 104, correct: 110, deltaVsBase: -6, deltaVsStaged: 13, deltaVsPrevious: 6, losses: 6, gains: 0, net: -6, lossShareOfBaseCorrect: 0.0517, netNonNegative: false },
      { category: 2, n: 321, baseCorrect: 195, stagedCorrect: 183, previousCorrect: 187, correct: 184, deltaVsBase: -11, deltaVsStaged: 1, deltaVsPrevious: -3, losses: 11, gains: 0, net: -11, lossShareOfBaseCorrect: 0.0564, netNonNegative: false },
      { category: 3, n: 96, baseCorrect: 29, stagedCorrect: 24, previousCorrect: 24, correct: 25, deltaVsBase: -4, deltaVsStaged: 1, deltaVsPrevious: 1, losses: 4, gains: 0, net: -4, lossShareOfBaseCorrect: 0.1379, netNonNegative: false },
      { category: 4, n: 841, baseCorrect: 647, stagedCorrect: 596, previousCorrect: 612, correct: 629, deltaVsBase: -18, deltaVsStaged: 33, deltaVsPrevious: 17, losses: 18, gains: 0, net: -18, lossShareOfBaseCorrect: 0.0278, netNonNegative: false },
      { category: 5, n: 446, baseCorrect: 44, stagedCorrect: 295, previousCorrect: 292, correct: 293, deltaVsBase: 249, deltaVsStaged: -2, deltaVsPrevious: 1, losses: 0, gains: 249, net: 249, lossShareOfBaseCorrect: 0, netNonNegative: true },
    ]);
    expect(record.verdicts).toEqual({
      rowsAlignWithPrevious: true,
      reprobeMatchesAbstained: true,
      previousRecomputes: true,
      stagedRecomputes: true,
      probeCeilingRespected: true,
      unparsedWithinBound: true,
      categoriesAlign: true,
      decisionMatchesCriteria: true,
      replicationVerified: true,
    });
  });

  it('binds the R418 record, R422 fixture, R423 fixture, probe and full fixture digests', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicySeededRecord;
    const source = record.sources[0]!;
    expect(source.record).toBe('eval/results/poc-memory-lane-full-locomo-staged-r418.json');
    expect(source.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(source.recordSha256).toMatch(/^b036e174/);
    expect(source.previousFixture).toBe('eval/fixtures/memory-locomo-read-policy-evidence-gate.json');
    expect(source.previousFixtureSha256).toBe(sha256(readFileSync(R422_FIXTURE_PATH, 'utf8')));
    expect(source.previousFixtureSha256).toMatch(/^d7943caa/);
    expect(source.headroomFixture).toBe('eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json');
    expect(source.headroomFixtureSha256).toBe(sha256(readFileSync(R423_FIXTURE_PATH, 'utf8')));
    expect(source.headroomFixtureSha256).toMatch(/^33ddd8fc/);
    expect(source.probe).toBe('eval/results/poc-memory-locomo-read-policy-seeded-probe-r424.json');
    expect(source.probeSha256).toBe(sha256(readFileSync(PROBE_PATH, 'utf8')));
    expect(source.probeSha256).toMatch(/^c6e082c7/);
    expect(source.fixture).toBe('locomo-full.json');
    expect(source.fixtureSha256).toMatch(/^aae63643/);
  });
});

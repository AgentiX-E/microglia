import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_POLICY_EVIDENCE_CONFIG,
  READ_POLICY_EVIDENCE_LIMITATIONS,
  buildReadPolicyEvidenceProbeRecord,
  checkReadPolicyEvidenceGate,
  readPolicyEvidenceGateLines,
  readPolicyEvidenceProbeLines,
  type MemoryReadPolicyEvidenceRecord,
  type ReadPolicyEvidenceInput,
  type ReadPolicyEvidenceProbeRecord,
} from '../memory-locomo-read-policy-evidence-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-evidence-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-policy-evidence-gate-r422.json');
const PROBE_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-read-policy-evidence-probe-r422.json');
const R418_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-staged-r418.json');
const HEADROOM_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-headroom-gate.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ReadPolicyEvidenceInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ReadPolicyEvidenceInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-read-policy-evidence-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R422 read-policy evidence gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryReadPolicyEvidenceRecord;
    checkReadPolicyEvidenceGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('d7943caa845f86827e99060fc59f2d4103f1dcd11e57d93c7e558487a1059d56');
    expect(sha256(recordText)).toBe('1939acc614429ef94e224a7cb132bbccc3f9256c3370332a2da5a168eea3b7ed');
    expect(record.limitations).toEqual(READ_POLICY_EVIDENCE_LIMITATIONS);
    expect(readPolicyEvidenceGateLines(record)).toHaveLength(7);
    expect(input.rows).toHaveLength(667);
  });

  it('replays the paid probe record from its stored replies', () => {
    const probeText = readFileSync(PROBE_PATH, 'utf8');
    const probe = JSON.parse(probeText) as ReadPolicyEvidenceProbeRecord;
    const replayed = buildReadPolicyEvidenceProbeRecord({
      config: probe.config,
      model: probe.model,
      source: probe.source,
      parent: probe.parent,
      fixture: probe.fixture,
      ceiling: { calls: probe.ceiling.calls, cny: probe.ceiling.cny },
      planned: probe.planned,
      stop: probe.stop,
      items: probe.items,
    });
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(probe));
    expect(readPolicyEvidenceProbeLines(probe)).toHaveLength(3);
    expect(sha256(probeText)).toBe('4e1b3d4056317e8c5e0e5e76690af63a219ec6cec1d3718f07891d5d3adc40bb');
    expect(probe.totals).toMatchObject({
      calls: 864,
      promptTokens: 245481,
      cachedTokens: 512,
      completionTokens: 3416,
      usd: 0.0388,
      cny: 0.2794,
      checkItems: 434,
      rescueItems: 430,
      supported: 40,
      unsupported: 824,
      unparsed: 0,
    });
    expect(probe.verdicts).toEqual({
      ceilingRespected: true,
      planComplete: true,
      promptsHashed: true,
      labelsParsed: true,
    });
    expect(probe.config).toMatchObject({ checkTurns: 4, rescueTurns: 4, turnChars: 300, probeRows: 434 });
  });

  it('reads the wider-policy price, criteria and precision-candidate decision', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyEvidenceRecord;
    expect(record.config).toEqual(READ_POLICY_EVIDENCE_CONFIG);
    const readings = record.readings;
    expect(readings).toMatchObject({
      n: 667,
      reprobed: 434,
      unresampled: 233,
      baseCorrect: 1031,
      stagedFinalCorrect: 1195,
      finalCorrect: 1219,
      deltaVsBase: 188,
      deltaVsBasePp: 9.4663,
      deltaVsStaged: 24,
      deltaVsStagedPp: 1.2085,
      losses: 60,
      gains: 248,
      stagedLosses: 87,
      stagedGains: 251,
      unparsed: 0,
      labelCount: 864,
      unparsedRate: 0,
      sotaGapPp: 33.3203,
      decision: 'precision-candidate',
      failedCriteria: ['lossesHalved', 'perCategoryNetNonNegative'],
    });
    expect(readings.pairedVsStaged).toEqual({
      bothCorrect: 1192,
      newOnly: 27,
      stagedOnly: 3,
      bothWrong: 400,
      mcnemarP: 0.000008430332,
    });
    expect(readings.pairedVsBase).toEqual({
      bothCorrect: 971,
      newOnly: 248,
      stagedOnly: 60,
      bothWrong: 707,
      mcnemarP: 2.638921e-28,
    });
    expect(readings.criteria).toEqual({
      probeCeilingRespected: true,
      unparsedWithinBound: true,
      beatsStaged: true,
      lossesReduced: true,
      lossesHalved: false,
      answerableHarmBounded: true,
      perCategoryNetNonNegative: false,
      mcnemarSignificantVsBase: true,
      netGainAtLeastStaged: true,
    });
    expect(readings.categories.map((entry) => [entry.category, entry.correct, entry.net, entry.lossShareOfBaseCorrect])).toEqual([
      [1, 104, -12, 0.1034],
      [2, 187, -8, 0.041],
      [3, 24, -5, 0.1724],
      [4, 612, -35, 0.0541],
      [5, 292, 248, 0],
    ]);
    expect(readings.probe).toEqual({
      calls: 864,
      promptTokens: 245481,
      cachedTokens: 512,
      completionTokens: 3416,
      usd: 0.0388,
      cny: 0.2794,
    });
    expect(record.verdicts).toEqual({
      rowsAlignWithStaged: true,
      reprobeMatchesAbstained: true,
      stagedRecomputes: true,
      probeCeilingRespected: true,
      unparsedWithinBound: true,
      categoriesAlign: true,
      decisionMatchesCriteria: true,
      replicationVerified: true,
    });
  });

  it('binds the staged record, headroom fixture, probe and full fixture digests', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryReadPolicyEvidenceRecord;
    const source = record.sources[0]!;
    expect(source.record).toBe('eval/results/poc-memory-lane-full-locomo-staged-r418.json');
    expect(source.recordSha256).toBe(sha256(readFileSync(R418_RECORD_PATH, 'utf8')));
    expect(source.recordSha256).toMatch(/^b036e174/);
    expect(source.headroomFixture).toBe('eval/fixtures/memory-locomo-read-policy-headroom-gate.json');
    expect(source.headroomFixtureSha256).toBe(sha256(readFileSync(HEADROOM_FIXTURE_PATH, 'utf8')));
    expect(source.headroomFixtureSha256).toMatch(/^72ce5347/);
    expect(source.probe).toBe('eval/results/poc-memory-locomo-read-policy-evidence-probe-r422.json');
    expect(source.probeSha256).toBe(sha256(readFileSync(PROBE_PATH, 'utf8')));
    expect(source.fixtureSha256).toMatch(/^aae63643/);
  });
});

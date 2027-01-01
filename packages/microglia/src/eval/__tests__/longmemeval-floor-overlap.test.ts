import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LME_OVERLAP_CANDIDATES,
  LME_OVERLAP_LIMITATIONS,
  LME_OVERLAP_METRIC,
  LME_OVERLAP_SCHEMA,
  buildFloorOverlapRecord,
  floorOverlapLines,
  isCandidateTarget,
  replayFloorOverlap,
  type FloorOverlapRecord,
} from '../longmemeval-floor-overlap.js';
import {
  LME_CONSENSUS_CLAIMED,
  LME_CONSENSUS_FIXTURE_SCHEMA,
  type ConsensusFixture,
  type ConsensusRow,
} from '../longmemeval-consensus-floor.js';

const SOURCE = {
  consensusFixture: 'eval/fixtures/longmemeval-consensus-floor.json',
  consensusFixtureSha256: 'a'.repeat(64),
  consensusRecord: 'eval/results/poc-longmemeval-consensus-floor-r509.json',
  consensusRecordSha256: 'b'.repeat(64),
};

const ARMS = [
  { id: 'sibling', arm: 'cortex-notes-window-stem-time', record: 'eval/results/a.json', sha256: '1'.repeat(64) },
  { id: LME_CONSENSUS_CLAIMED, arm: 'cortex-notes-window-stem-time-budget48k', record: 'eval/results/b.json', sha256: '2'.repeat(64) },
];

function row(
  id: string,
  correct: readonly boolean[],
  taskClass: string,
  reason: string,
): ConsensusRow {
  return { id, type: 'multi-session', reason, taskClass, correct };
}

function fixtureOf(rows: readonly ConsensusRow[]): ConsensusFixture {
  return {
    schema: LME_CONSENSUS_FIXTURE_SCHEMA,
    source: { ledger: 'eval/fixtures/longmemeval-residual-ledger.json', ledgerSha256: 'c'.repeat(64), arms: ARMS },
    tasks: rows.length,
    rows,
  };
}

describe('candidate target predicates', () => {
  it('reproduces the three R502 predicates on a ledger row', () => {
    expect(LME_OVERLAP_CANDIDATES.map((candidate) => candidate.id)).toEqual([
      'read-rehearsal',
      'write-fact-index',
      'abstention-policy',
    ]);
    const full = row('q1', [true, false], 'full', 'answerable');
    expect(isCandidateTarget('read-rehearsal', full)).toBe(true);
    expect(isCandidateTarget('write-fact-index', full)).toBe(false);
    expect(isCandidateTarget('abstention-policy', full)).toBe(false);
    const tokenless = row('q2', [false, false], 'unscored', 'tokenless');
    expect(isCandidateTarget('read-rehearsal', tokenless)).toBe(true);
    expect(isCandidateTarget('write-fact-index', tokenless)).toBe(false);
    for (const taskClass of ['truncated', 'unretGold', 'unretOther', 'numeric']) {
      const coverage = row('q3', [false, false], taskClass, 'answerable');
      expect(isCandidateTarget('write-fact-index', coverage)).toBe(true);
      expect(isCandidateTarget('read-rehearsal', coverage)).toBe(false);
      expect(isCandidateTarget('abstention-policy', coverage)).toBe(false);
    }
    for (const reason of ['abstention', 'preference']) {
      const refusal = row('q4', [false, false], 'unscored', reason);
      expect(isCandidateTarget('abstention-policy', refusal)).toBe(true);
      expect(isCandidateTarget('write-fact-index', refusal)).toBe(false);
      expect(isCandidateTarget('read-rehearsal', refusal)).toBe(false);
    }
  });
});

describe('the overlap record', () => {
  it('splits each candidate target into structural and flippable and gates on structural', () => {
    const rows = [
      row('q1', [true, false], 'full', 'answerable'), // rehearsal target, flippable
      row('q2', [false, false], 'truncated', 'answerable'), // write target, structural
      row('q3', [false, false], 'full', 'abstention'), // rehearsal + refusal target, structural
      row('q4', [true, true], 'full', 'answerable'), // solved by both, not a miss
    ];
    const record = buildFloorOverlapRecord(fixtureOf(rows), SOURCE, LME_CONSENSUS_CLAIMED);
    expect(record.schema).toBe(LME_OVERLAP_SCHEMA);
    expect(record.metric).toBe(LME_OVERLAP_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.dataset).toEqual({
      tasks: 4,
      arms: 2,
      claimedCorrect: 1,
      misses: 3,
      floor: 2,
      flippable: 1,
    });
    expect(record.candidates).toEqual([
      {
        id: 'read-rehearsal',
        side: 'read',
        extraCall: false,
        targeted: 2,
        structural: 1,
        flippable: 1,
        ceilingPp: 50,
        incrementalPp: 25,
        qualifies: false,
        incrementalQualifies: false,
      },
      {
        id: 'write-fact-index',
        side: 'write',
        extraCall: true,
        targeted: 1,
        structural: 1,
        flippable: 0,
        ceilingPp: 25,
        incrementalPp: 25,
        qualifies: false,
        incrementalQualifies: false,
      },
      {
        id: 'abstention-policy',
        side: 'read',
        extraCall: false,
        targeted: 1,
        structural: 1,
        flippable: 0,
        ceilingPp: 25,
        incrementalPp: 25,
        qualifies: false,
        incrementalQualifies: false,
      },
    ]);
    expect(record.verdict).toMatchObject({
      segmentGate: 8,
      bestIncremental: 1,
      bestIncrementalPp: 25,
      anyIncrementalQualifies: false,
      dispatchRecommended: false,
    });
    // all three fail, so the reason uses the plural form
    expect(record.verdict.reason).toContain('fail the 8-structural-target gate');
    expect(record.limitations).toEqual(LME_OVERLAP_LIMITATIONS);
  });

  it('picks the largest structural count as the best candidate', () => {
    const rows = [
      row('q1', [false, false], 'truncated', 'answerable'),
      row('q2', [false, false], 'truncated', 'answerable'),
      row('q3', [false, false], 'full', 'answerable'),
    ];
    const record = buildFloorOverlapRecord(fixtureOf(rows), SOURCE, LME_CONSENSUS_CLAIMED);
    expect(record.verdict.bestIncremental).toBe(2);
    expect(record.verdict.reason).toContain('on write-fact-index');
    expect(record.candidates[0]?.incrementalQualifies).toBe(false);
  });

  it('reports the singular failure form and the every-candidate-passes path', () => {
    const oneFail = [
      ...Array.from({ length: 8 }, (_, index) => row(`t${index}`, [false, false], 'truncated', 'tokenless')),
      row('f1', [false, false], 'full', 'answerable'),
    ];
    const partial = buildFloorOverlapRecord(fixtureOf(oneFail), SOURCE, LME_CONSENSUS_CLAIMED);
    expect(partial.verdict.anyIncrementalQualifies).toBe(true);
    expect(partial.verdict.reason).toContain('abstention-policy fails the 8-structural-target gate');

    const allPass = [
      ...Array.from({ length: 8 }, (_, index) => row(`w${index}`, [false, false], 'truncated', 'tokenless')),
      ...Array.from({ length: 8 }, (_, index) => row(`a${index}`, [false, false], 'full', 'abstention')),
    ];
    const passing = buildFloorOverlapRecord(fixtureOf(allPass), SOURCE, LME_CONSENSUS_CLAIMED);
    expect(passing.verdict.anyIncrementalQualifies).toBe(true);
    expect(passing.verdict.reason).toContain('every candidate clears the 8-structural-target gate');
  });

  it('handles an empty fixture and refuses a missing claimed arm or a damaged source', () => {
    const empty = buildFloorOverlapRecord(fixtureOf([]), SOURCE, LME_CONSENSUS_CLAIMED);
    expect(empty.dataset.tasks).toBe(0);
    expect(empty.verdict.bestIncrementalPp).toBe(0);
    expect(() => buildFloorOverlapRecord(fixtureOf([]), SOURCE, 'missing-arm')).toThrow(
      'needs the claimed arm inside the consensus fixture',
    );
    expect(() => buildFloorOverlapRecord(fixtureOf([]), null, LME_CONSENSUS_CLAIMED)).toThrow(
      'source must name the consensus fixture',
    );
    for (const field of ['consensusFixture', 'consensusFixtureSha256', 'consensusRecord', 'consensusRecordSha256']) {
      expect(() =>
        buildFloorOverlapRecord(fixtureOf([]), { ...SOURCE, [field]: 1 }, LME_CONSENSUS_CLAIMED),
      ).toThrow('source must name the consensus fixture');
    }
  });

  it('replays the record from the fixture and refuses a moved schema, metric or fixture', () => {
    const fixture = fixtureOf([row('q1', [true, false], 'full', 'answerable')]);
    const record = buildFloorOverlapRecord(fixture, SOURCE, LME_CONSENSUS_CLAIMED);
    expect(replayFloorOverlap(record, fixture, LME_CONSENSUS_CLAIMED)).toEqual(record);
    expect(() =>
      replayFloorOverlap({ ...record, schema: 'x' as typeof LME_OVERLAP_SCHEMA }, fixture, LME_CONSENSUS_CLAIMED),
    ).toThrow('record schema mismatch');
    expect(() =>
      replayFloorOverlap({ ...record, metric: 'x' as typeof LME_OVERLAP_METRIC }, fixture, LME_CONSENSUS_CLAIMED),
    ).toThrow('record metric mismatch');
    expect(() => replayFloorOverlap(record, fixtureOf([]), LME_CONSENSUS_CLAIMED)).toThrow(
      'built from a different consensus fixture',
    );
  });

  it('prints one line per candidate plus the verdict and reason', () => {
    const record = buildFloorOverlapRecord(
      fixtureOf([row('q1', [false, false], 'full', 'answerable')]),
      SOURCE,
      LME_CONSENSUS_CLAIMED,
    );
    const lines = floorOverlapLines(record);
    expect(lines[0]).toContain('record=candidate-incremental');
    expect(lines[1]).toContain('dataset tasks=1 arms=2 claimed=0 misses=1 floor=1 flippable=0');
    expect(lines.filter((line) => line.includes('] candidate ')).length).toBe(3);
    expect(lines.some((line) => line.includes('candidate write-fact-index side=write extraCall=true targeted=0'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('verdict segmentGate=8 bestIncremental=1'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('reason read-rehearsal 1 structural (100.00 pp incremental)');
  });
});

describe('the committed overlap ledger on disk', () => {
  it('replays the stored R510 record byte for byte from the committed R509 fixture', () => {
    const root = process.cwd();
    const raw = JSON.parse(
      readFileSync(join(root, 'eval/fixtures/longmemeval-consensus-floor.json'), 'utf8'),
    ) as ConsensusFixture;
    const stored = JSON.parse(
      readFileSync(join(root, 'eval/results/poc-longmemeval-floor-overlap-r510.json'), 'utf8'),
    ) as FloorOverlapRecord;
    const rebuilt = replayFloorOverlap(stored, raw, LME_CONSENSUS_CLAIMED);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(stored));
    expect(rebuilt.dataset).toMatchObject({ tasks: 500, arms: 14, claimedCorrect: 440, misses: 60, floor: 44 });
    expect(rebuilt.verdict).toMatchObject({
      bestIncremental: 20,
      bestIncrementalPp: 4,
      anyIncrementalQualifies: true,
      dispatchRecommended: false,
    });
    const abstention = rebuilt.candidates.find((candidate) => candidate.id === 'abstention-policy');
    expect(abstention).toMatchObject({ targeted: 9, structural: 4, flippable: 5, incrementalPp: 0.8 });
    expect(abstention?.incrementalQualifies).toBe(false);
  });
});

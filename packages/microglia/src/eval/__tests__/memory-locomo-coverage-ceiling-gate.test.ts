import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  COVERAGE_CATEGORIES,
  COVERAGE_CEILING_CONFIG,
  COVERAGE_CEILING_LIMITATIONS,
  COVERAGE_CEILING_METRIC,
  COVERAGE_CEILING_SCHEMA,
  buildCoverageCeilingGate,
  checkCoverageCeilingGate,
  coverageCeilingSha256,
  memoryCoverageCeilingLines,
  validateCoverageCeilingInput,
  type CoverageCeilingInput,
  type CoverageCeilingRow,
  type MemoryCoverageCeilingRecord,
} from '../memory-locomo-coverage-ceiling-gate.js';

const SHA = 'a'.repeat(64);

function row(id: string, category: CoverageCeilingRow['category'], correct: boolean, missing: number): CoverageCeilingRow {
  return { id, category, correct, missing };
}

function gateRows(): readonly CoverageCeilingRow[] {
  return [
    row('k1', 1, true, 0),
    row('k2', 1, false, 1),
    row('k3', 1, false, 2),
    row('t1', 2, true, 0),
    row('t2', 2, true, 0),
    row('p1', 3, false, 2),
    row('p2', 3, true, 1),
    row('s1', 4, true, 0),
    row('a1', 5, false, 1),
  ];
}

function gateInput(overrides: Partial<CoverageCeilingInput> = {}): CoverageCeilingInput {
  return {
    schema: COVERAGE_CEILING_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-coverage-ceiling-gate.json', sha256: SHA },
    config: { ...COVERAGE_CEILING_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-locomo-citation-gate-r406.json',
        recordSha256: SHA,
        fixture: 'eval/fixtures/memory-locomo-citation-gate.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-coverage-ceiling-gate -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-coverage-ceiling module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(COVERAGE_CEILING_SCHEMA).toBe('microglia.memory-locomo-coverage-ceiling/1');
    expect(COVERAGE_CEILING_METRIC).toBe('memory-locomo-coverage-ceiling@oracle-upper-bound/1');
    expect(COVERAGE_CEILING_CONFIG).toEqual({
      lane: 'locomo10',
      splitTasks: 1986,
      maxProjectedGainPp: 5,
      sotaReferenceAccuracy: 0.947,
    });
    expect(COVERAGE_CEILING_LIMITATIONS).toHaveLength(4);
    expect(COVERAGE_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(coverageCeilingSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('projects the oracle ceiling by reassigning missing-citation rows their category complete-row accuracy', () => {
    const record = buildCoverageCeilingGate(gateInput(), SHA);
    expect(record.metric).toBe(COVERAGE_CEILING_METRIC);
    expect(record.config).toEqual(COVERAGE_CEILING_CONFIG);
    expect(record.limitations).toEqual(COVERAGE_CEILING_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 9,
      baseCorrect: 5,
      baseAccuracy: 0.5556,
      projectedCorrect: 6,
      projectedAccuracy: 0.6667,
      gainCorrect: 1,
      gainPp: 11.11,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 28.03,
      categories: [
        {
          category: 1,
          n: 3,
          completeRows: 1,
          completeCorrect: 1,
          completeAccuracy: 1,
          missingRows: 2,
          missingCorrect: 0,
          missingAccuracy: 0,
          expectedMissingCorrect: 2,
          deltaCorrect: 2,
          deltaPp: 100,
        },
        {
          category: 2,
          n: 2,
          completeRows: 2,
          completeCorrect: 2,
          completeAccuracy: 1,
          missingRows: 0,
          missingCorrect: 0,
          missingAccuracy: 0,
          expectedMissingCorrect: 0,
          deltaCorrect: 0,
          deltaPp: 0,
        },
        {
          category: 3,
          n: 2,
          completeRows: 0,
          completeCorrect: 0,
          completeAccuracy: 0,
          missingRows: 2,
          missingCorrect: 1,
          missingAccuracy: 0.5,
          expectedMissingCorrect: 0,
          deltaCorrect: -1,
          deltaPp: -50,
        },
        {
          category: 4,
          n: 1,
          completeRows: 1,
          completeCorrect: 1,
          completeAccuracy: 1,
          missingRows: 0,
          missingCorrect: 0,
          missingAccuracy: 0,
          expectedMissingCorrect: 0,
          deltaCorrect: 0,
          deltaPp: 0,
        },
        {
          category: 5,
          n: 1,
          completeRows: 0,
          completeCorrect: 0,
          completeAccuracy: 0,
          missingRows: 1,
          missingCorrect: 0,
          missingAccuracy: 0,
          expectedMissingCorrect: 0,
          deltaCorrect: 0,
          deltaPp: 0,
        },
      ],
    });
    expect(record.verdicts).toEqual({
      rowsAligned: false,
      baseMatchesRecordedScore: false,
      everyMissingRowProjected: true,
      projectedCeilingAboveBase: true,
      projectedGainBelowFivePoints: false,
      projectedCeilingBelowSixtyPercent: false,
      projectionBelowSotaReference: true,
      replicationVerified: false,
    });
    const lines = memoryCoverageCeilingLines(record);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain('n=9 baseCorrect=5 baseAccuracy=0.5556 projectedCorrect=6 projectedAccuracy=0.6667 gainPp=11.1100');
    expect(lines[1]).toContain('cat1 n=3 complete=1 completeCorrect=1 completeAccuracy=1.0000 missingRows=2');
    expect(lines[6]).toContain('projectedGainBelowFivePoints=false');
    expect(lines[6]).toContain('replicationVerified=false');
  });

  it('holds every verdict on the official split and flags an unchanged projection', () => {
    const rows: CoverageCeilingRow[] = [];
    for (let index = 0; index < 1986; index += 1) {
      const category = ((index % 5) + 1) as CoverageCeilingRow['category'];
      const correct = index < 1047;
      const missing = index >= 1936 ? 1 : 0;
      rows.push(row(`t${String(index)}`, category, correct, missing));
    }
    const record = buildCoverageCeilingGate(gateInput({ rows }), SHA);
    expect(record.verdicts.rowsAligned).toBe(true);
    expect(record.verdicts.baseMatchesRecordedScore).toBe(true);
    expect(record.verdicts.everyMissingRowProjected).toBe(true);
    expect(record.verdicts.projectedCeilingAboveBase).toBe(true);
    expect(record.verdicts.projectedGainBelowFivePoints).toBe(true);
    expect(record.verdicts.projectedCeilingBelowSixtyPercent).toBe(true);
    expect(record.verdicts.projectionBelowSotaReference).toBe(true);
    expect(record.verdicts.replicationVerified).toBe(true);

    const noMissing = rows.map((entry) => ({ ...entry, missing: 0 }));
    const flat = buildCoverageCeilingGate(gateInput({ rows: noMissing }), SHA);
    expect(flat.verdicts.everyMissingRowProjected).toBe(false);
    expect(flat.verdicts.projectedCeilingAboveBase).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildCoverageCeilingGate(gateInput(), SHA);
    expect(() => validateCoverageCeilingInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkCoverageCeilingGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkCoverageCeilingGate({ ...record, metric: 'drifted' } as MemoryCoverageCeilingRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkCoverageCeilingGate(null as unknown as MemoryCoverageCeilingRecord, gateInput(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validateCoverageCeilingInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateCoverageCeilingInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateCoverageCeilingInput(gateInput({ config: null as unknown as CoverageCeilingInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateCoverageCeilingInput(gateInput({ config: { ...COVERAGE_CEILING_CONFIG, splitTasks: 3 } }), SHA),
    ).toThrow(/config does not match/);
    expect(() => validateCoverageCeilingInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateCoverageCeilingInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateCoverageCeilingInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateCoverageCeilingInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [null as unknown as CoverageCeilingRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...gateRows()[0]!, ...patch }) as unknown as CoverageCeilingRow;
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category/);
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [badRow({ correct: 'yes' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [badRow({ missing: -1 })] }), SHA)).toThrow(
      /missing must be/,
    );
    const first = gateRows()[0]!;
    expect(() => validateCoverageCeilingInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CITATION_CATEGORIES,
  CITATION_CONFIG,
  CITATION_GATE_METRIC,
  CITATION_GATE_SCHEMA,
  CITATION_LIMITATIONS,
  buildMemoryCitationGate,
  checkMemoryCitationGate,
  citationGateSha256,
  memoryCitationLines,
  validateCitationInput,
  type CitationInput,
  type CitationRow,
  type MemoryCitationGateRecord,
} from '../memory-locomo-citation-gate.js';

const SHA = 'a'.repeat(64);

type RowOverrides = Partial<CitationRow>;

function row(id: string, category: CitationRow['category'], overrides: RowOverrides = {}): CitationRow {
  return {
    id,
    category,
    adversarial: category === 5,
    correct: true,
    cited: 1,
    present: 1,
    missing: 0,
    missingZeroOverlap: 0,
    missingNamedSpeaker: 0,
    ...overrides,
  };
}

function gateRows(): readonly CitationRow[] {
  return [
    row('m1', 1, {
      correct: false,
      cited: 5,
      present: 2,
      missing: 3,
      missingZeroOverlap: 3,
      missingNamedSpeaker: 3,
    }),
    row('m2', 1, { cited: 5, present: 5 }),
    row('m3', 1, { correct: false, cited: 2, present: 1, missing: 1, missingZeroOverlap: 1, missingNamedSpeaker: 1 }),
    row('t1', 2, { cited: 20, present: 20 }),
    row('o1', 3, { correct: false, cited: 3, present: 1, missing: 2 }),
    row('s1', 4),
    row('a1', 5, { correct: false }),
  ];
}

function gateInput(overrides: Partial<CitationInput> = {}): CitationInput {
  return {
    schema: CITATION_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-citation-gate.json', sha256: SHA },
    config: { ...CITATION_CONFIG },
    sources: [
      {
        arm: 'cortex-notes-window-stem-concise-time',
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-citation-gate -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-citation-gate module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(CITATION_GATE_SCHEMA).toBe('microglia.memory-locomo-citation-gate/1');
    expect(CITATION_GATE_METRIC).toBe('memory-locomo-citation@evidence-recall/1');
    expect(CITATION_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      overlapFloor: 0.8,
      zeroOverlapShareFloor: 0.6,
      namedSpeakerShareFloor: 0.8,
      accuracyGapFloorPp: 10,
    });
    expect(CITATION_LIMITATIONS).toHaveLength(4);
    expect(citationGateSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('summarises citation recall, category readings and multi-hop missing evidence', () => {
    const record = buildMemoryCitationGate(gateInput(), SHA);
    expect(record.metric).toBe(CITATION_GATE_METRIC);
    expect(record.config).toEqual(CITATION_CONFIG);
    expect(record.limitations).toEqual(CITATION_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 7,
      citations: { cited: 37, present: 31, missing: 6, recall: 0.8378 },
      categories: [
        {
          category: 1,
          n: 3,
          correct: 1,
          accuracy: 0.3333,
          cited: 12,
          present: 8,
          missing: 4,
          recall: 0.6667,
          rowsWithMissing: 2,
          accuracyWithMissing: 0,
          accuracyComplete: 1,
          accuracyGapPp: 100,
        },
        {
          category: 2,
          n: 1,
          correct: 1,
          accuracy: 1,
          cited: 20,
          present: 20,
          missing: 0,
          recall: 1,
          rowsWithMissing: 0,
          accuracyWithMissing: 0,
          accuracyComplete: 1,
          accuracyGapPp: 100,
        },
        {
          category: 3,
          n: 1,
          correct: 0,
          accuracy: 0,
          cited: 3,
          present: 1,
          missing: 2,
          recall: 0.3333,
          rowsWithMissing: 1,
          accuracyWithMissing: 0,
          accuracyComplete: 0,
          accuracyGapPp: 0,
        },
        {
          category: 4,
          n: 1,
          correct: 1,
          accuracy: 1,
          cited: 1,
          present: 1,
          missing: 0,
          recall: 1,
          rowsWithMissing: 0,
          accuracyWithMissing: 0,
          accuracyComplete: 1,
          accuracyGapPp: 100,
        },
        {
          category: 5,
          n: 1,
          correct: 0,
          accuracy: 0,
          cited: 1,
          present: 1,
          missing: 0,
          recall: 1,
          rowsWithMissing: 0,
          accuracyWithMissing: 0,
          accuracyComplete: 0,
          accuracyGapPp: 0,
        },
      ],
      multihop: {
        n: 3,
        rowsWithMissing: 2,
        missingShare: 0.6667,
        cited: 12,
        present: 8,
        missing: 4,
        recall: 0.6667,
        missingZeroOverlap: 4,
        missingNamedSpeaker: 4,
        zeroOverlapShare: 1,
        namedSpeakerShare: 1,
      },
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      splitSizeMatchesOfficial: false,
      citationCountsConsistent: true,
      majorityCitationsPresent: true,
      multihopRecallBelowSevenTenths: true,
      openDomainRecallBelowHalf: true,
      multihopMissingRowsAboveHalf: true,
      missingRowsAccuracyBelowComplete: true,
      missingAccuracyGapAboveTenPoints: true,
      missingEvidenceMostlyUnrelated: true,
      missingEvidenceNamesParticipant: true,
      replicationVerified: false,
    });
    const lines = memoryCitationLines(record);
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('n=7 cited=37 present=31 missing=6 recall=0.8378');
    expect(lines[1]).toContain('multihop n=3 rowsWithMissing=2 missingShare=0.6667 recall=0.6667');
    expect(lines[2]).toContain('cat1 n=3 accuracy=0.3333 recall=0.6667');
    expect(lines[3]).toContain('cat2 n=1 accuracy=1.0000 recall=1.0000');
    expect(lines[7]).toContain('replicationVerified=false');
    expect(CITATION_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
  });

  it('reports failing verdicts when citations are complete and counts drift', () => {
    const complete = buildMemoryCitationGate(
      gateInput({
        rows: [
          row('m1', 1, { cited: 2, present: 2 }),
          row('o1', 3, { correct: false, cited: 1, present: 1 }),
          row('a1', 5, { adversarial: false }),
        ],
      }),
      SHA,
    );
    expect(complete.verdicts).toEqual({
      everyRowLabelled: false,
      splitSizeMatchesOfficial: false,
      citationCountsConsistent: true,
      majorityCitationsPresent: true,
      multihopRecallBelowSevenTenths: false,
      openDomainRecallBelowHalf: false,
      multihopMissingRowsAboveHalf: false,
      missingRowsAccuracyBelowComplete: false,
      missingAccuracyGapAboveTenPoints: false,
      missingEvidenceMostlyUnrelated: false,
      missingEvidenceNamesParticipant: false,
      replicationVerified: false,
    });
    const drifted = buildMemoryCitationGate(
      gateInput({ rows: [row('x', 1, { cited: 5, present: 1, missing: 1, missingZeroOverlap: 0, missingNamedSpeaker: 0 })] }),
      SHA,
    );
    expect(drifted.verdicts.citationCountsConsistent).toBe(false);
    expect(drifted.readings.citations.missing).toBe(4);
    const zeroCited = buildMemoryCitationGate(
      gateInput({
        rows: [
          row('z1', 2, { cited: 0, present: 0 }),
          row('z2', 3, { cited: 0, present: 0 }),
          row('z3', 1, { cited: 0, present: 0 }),
        ],
      }),
      SHA,
    );
    expect(zeroCited.readings.citations.recall).toBe(0);
    expect(zeroCited.readings.categories[1].recall).toBe(0);
    expect(zeroCited.readings.multihop.recall).toBe(0);
    expect(zeroCited.readings.multihop.zeroOverlapShare).toBe(0);
    expect(zeroCited.readings.multihop.namedSpeakerShare).toBe(0);
    const empty = buildMemoryCitationGate(
      gateInput({ rows: [row('k', 2)] }),
      SHA,
    );
    expect(empty.readings.multihop.n).toBe(0);
    expect(empty.readings.multihop.missingShare).toBe(0);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryCitationGate(gateInput(), SHA);
    expect(() => validateCitationInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryCitationGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryCitationGate({ ...record, metric: 'drifted' } as MemoryCitationGateRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryCitationGate(null as unknown as MemoryCitationGateRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateCitationInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(
      /source.sha256/,
    );
    expect(() => validateCitationInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() => validateCitationInput(gateInput({ config: null as unknown as CitationInput['config'] }), SHA)).toThrow(
      /config must be/,
    );
    expect(() =>
      validateCitationInput(gateInput({ config: { ...CITATION_CONFIG, splitTasks: 9 } }), SHA),
    ).toThrow(/config does not match/);
    expect(() =>
      validateCitationInput(
        gateInput({ config: { ...CITATION_CONFIG, arm: '' } }),
        SHA,
      ),
    ).toThrow(/config does not match/);
    expect(() => validateCitationInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateCitationInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validateCitationInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateCitationInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateCitationInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() => validateCitationInput(gateInput({ rows: [null as unknown as CitationRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...gateRows()[0]!, ...patch }) as unknown as CitationRow;
    expect(() => validateCitationInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateCitationInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category/);
    expect(() => validateCitationInput(gateInput({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(/booleans/);
    expect(() => validateCitationInput(gateInput({ rows: [badRow({ cited: -1 })] }), SHA)).toThrow(/cited/);
    expect(() => validateCitationInput(gateInput({ rows: [badRow({ cited: 1, present: 2, missing: 0 })] }), SHA)).toThrow(
      /counts exceed cited/,
    );
    expect(() =>
      validateCitationInput(gateInput({ rows: [badRow({ cited: 2, present: 1, missing: 1, missingZeroOverlap: 2 })] }), SHA),
    ).toThrow(/characterisation exceeds missing/);
    const first = gateRows()[0]!;
    expect(() => validateCitationInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

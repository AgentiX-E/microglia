import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  RAW_EVIDENCE_CATEGORIES,
  RAW_EVIDENCE_CONFIG,
  RAW_EVIDENCE_GATE_METRIC,
  RAW_EVIDENCE_GATE_SCHEMA,
  RAW_EVIDENCE_LIMITATIONS,
  RAW_EVIDENCE_SOURCES,
  buildRawEvidenceGate,
  checkRawEvidenceGate,
  rawEvidenceGateLines,
  rawEvidenceSha256,
  validateRawEvidenceInput,
  type MemoryRawEvidenceRecord,
  type RawEvidenceInput,
  type RawEvidenceRow,
} from '../memory-locomo-raw-evidence-gate.js';

const SHA = 'a'.repeat(64);

function row(id: string, patch: Partial<RawEvidenceRow> = {}): RawEvidenceRow {
  return {
    id,
    category: 1,
    adversarial: false,
    baseCorrect: false,
    finalCorrect: false,
    citationMissing: false,
    goldTerms: 0,
    packHits: 0,
    rawEvidenceHits: 0,
    rawTranscriptHits: 0,
    relativeEvidence: false,
    packTurns: 0,
    datedTurns: 0,
    ...patch,
  };
}

function gateRows(): readonly RawEvidenceRow[] {
  return [
    row('r1', {
      goldTerms: 4,
      packHits: 4,
      rawEvidenceHits: 4,
      rawTranscriptHits: 4,
      relativeEvidence: true,
      baseCorrect: true,
      finalCorrect: true,
      packTurns: 2,
      datedTurns: 2,
    }),
    row('r2', {
      goldTerms: 4,
      packHits: 1,
      rawTranscriptHits: 2,
      relativeEvidence: true,
      packTurns: 1,
      datedTurns: 1,
    }),
    row('r3', {
      category: 2,
      goldTerms: 4,
      rawEvidenceHits: 2,
      baseCorrect: true,
      packTurns: 1,
      datedTurns: 1,
    }),
    row('r4', { category: 3 }),
    row('r5', {
      category: 4,
      goldTerms: 4,
      packHits: 4,
      rawEvidenceHits: 4,
      rawTranscriptHits: 4,
      baseCorrect: true,
      finalCorrect: true,
      packTurns: 1,
    }),
    row('r6', { category: 5, goldTerms: 4 }),
    row('r7', {
      goldTerms: 2,
      packHits: 1,
      relativeEvidence: true,
      finalCorrect: true,
      packTurns: 1,
      datedTurns: 1,
    }),
  ];
}

function gateInput(overrides: Partial<RawEvidenceInput> = {}): RawEvidenceInput {
  return {
    schema: RAW_EVIDENCE_GATE_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-raw-evidence-gate.json', sha256: SHA },
    config: { ...RAW_EVIDENCE_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-raw-evidence-gate -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

function officialRows(): RawEvidenceRow[] {
  const rows: RawEvidenceRow[] = [];
  for (let index = 0; index < 1986; index += 1) {
    const finalCorrect = index < 1208;
    const baseCorrect = index < 1047;
    const relativeEvidence = index < 100;
    let packHits = 2;
    let rawEvidenceHits = 2;
    let rawTranscriptHits = 2;
    if (relativeEvidence) {
      // Pack resolves the relative date; raw text does not carry the gold stem.
      rawEvidenceHits = 0;
      rawTranscriptHits = 0;
    } else if (index >= 1900 && index < 1940) {
      // 40 rows are available only in the raw transcript.
      packHits = 0;
      rawEvidenceHits = 0;
      rawTranscriptHits = 2;
    } else if (!finalCorrect) {
      rawEvidenceHits = 0;
      rawTranscriptHits = 0;
    }
    rows.push(
      row(`t${String(index)}`, {
        category: RAW_EVIDENCE_CATEGORIES[index % 5]!,
        adversarial: false,
        baseCorrect,
        finalCorrect: index < 1208 && !(index >= 1900 && index < 1940),
        citationMissing: false,
        goldTerms: 2,
        packHits,
        rawEvidenceHits,
        rawTranscriptHits,
        relativeEvidence,
        packTurns: 1,
        datedTurns: 1,
      }),
    );
  }
  return rows;
}

describe('memory-locomo-raw-evidence module', () => {
  it('declares schema, metric, config, sources and limitations', () => {
    expect(RAW_EVIDENCE_GATE_SCHEMA).toBe('microglia.memory-locomo-raw-evidence-gate/1');
    expect(RAW_EVIDENCE_GATE_METRIC).toBe('memory-locomo-raw-evidence@governance-contrast/1');
    expect(RAW_EVIDENCE_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      availabilityThreshold: 0.5,
      baseCorrect: 1047,
      finalCorrect: 1208,
      sotaReferenceAccuracy: 0.947,
    });
    expect(RAW_EVIDENCE_LIMITATIONS).toHaveLength(4);
    expect(RAW_EVIDENCE_SOURCES).toEqual(['pack', 'rawEvidence', 'rawTranscript']);
    expect(RAW_EVIDENCE_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(rawEvidenceSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('measures availability, governance and residual errors on a synthetic split', () => {
    const record = buildRawEvidenceGate(gateInput(), SHA);
    expect(record.metric).toBe(RAW_EVIDENCE_GATE_METRIC);
    expect(record.config).toEqual(RAW_EVIDENCE_CONFIG);
    expect(record.limitations).toEqual(RAW_EVIDENCE_LIMITATIONS);
    expect(record.readings.n).toBe(7);
    expect(record.readings.baseCorrect).toBe(3);
    expect(record.readings.finalCorrect).toBe(3);
    expect(record.readings.baseAccuracy).toBe(0.4286);
    expect(record.readings.finalAccuracy).toBe(0.4286);
    expect(record.readings.gapToSotaPp).toBe(51.84);
    expect(record.readings.availability).toEqual([
      {
        source: 'pack',
        goldRows: 6,
        availableRows: 3,
        availability: 0.5,
        availableCorrect: 3,
        availableAccuracy: 1,
        oracleCorrect: 3,
        oracleAccuracy: 0.4286,
        headroomPp: 0,
        onlyRows: 1,
      },
      {
        source: 'rawEvidence',
        goldRows: 6,
        availableRows: 3,
        availability: 0.5,
        availableCorrect: 2,
        availableAccuracy: 0.6667,
        oracleCorrect: 4,
        oracleAccuracy: 0.5714,
        headroomPp: 14.2857,
        onlyRows: 1,
      },
      {
        source: 'rawTranscript',
        goldRows: 6,
        availableRows: 3,
        availability: 0.5,
        availableCorrect: 2,
        availableAccuracy: 0.6667,
        oracleCorrect: 4,
        oracleAccuracy: 0.5714,
        headroomPp: 14.2857,
        onlyRows: 1,
      },
    ]);
    expect(record.readings.packOnlyRows).toBe(1);
    expect(record.readings.rawEvidenceOnlyRows).toBe(1);
    expect(record.readings.rawTranscriptOnlyRows).toBe(1);
    expect(record.readings.combinedOracleCorrect).toBe(5);
    expect(record.readings.combinedOracleAccuracy).toBe(0.7143);
    expect(record.readings.combinedHeadroomPp).toBe(28.5714);
    expect(record.readings.categories).toEqual([
      { category: 1, n: 3, goldRows: 3, packAvailable: 2, rawEvidenceAvailable: 1, rawTranscriptAvailable: 2, finalCorrect: 2 },
      { category: 2, n: 1, goldRows: 1, packAvailable: 0, rawEvidenceAvailable: 1, rawTranscriptAvailable: 0, finalCorrect: 0 },
      { category: 3, n: 1, goldRows: 0, packAvailable: 0, rawEvidenceAvailable: 0, rawTranscriptAvailable: 0, finalCorrect: 0 },
      { category: 4, n: 1, goldRows: 1, packAvailable: 1, rawEvidenceAvailable: 1, rawTranscriptAvailable: 1, finalCorrect: 1 },
      { category: 5, n: 1, goldRows: 1, packAvailable: 0, rawEvidenceAvailable: 0, rawTranscriptAvailable: 0, finalCorrect: 0 },
    ]);
    expect(record.readings.governance).toEqual({
      relativeRows: 3,
      packAvailableAmongRelative: 2,
      rawEvidenceAvailableAmongRelative: 1,
      rawTranscriptAvailableAmongRelative: 2,
      packTurns: 6,
      datedTurns: 5,
      markerCoverage: 0.8333,
    });
    expect(record.readings.residual).toEqual({
      finalErrors: 4,
      goldlessErrors: 1,
      packAvailableErrors: 0,
      rawEvidenceAvailableErrors: 1,
      anyAvailableErrors: 2,
      noneAvailableErrors: 2,
    });
    expect(record.verdicts).toEqual({
      rowsAligned: false,
      baseMatchesRecordedScore: false,
      finalMatchesStagedGate: false,
      packAvailabilityAboveRawEvidence: false,
      temporalPackLiftPositive: true,
      packOnlyRowsPositive: true,
      rawEvidenceAddsNoRows: false,
      rawTranscriptAddsRows: true,
      combinedOracleAboveFinal: true,
      mostResidualErrorsAvailable: false,
      governanceMarkersComplete: false,
      replicationVerified: false,
    });
    const lines = rawEvidenceGateLines(record);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('n=7 baseCorrect=3 baseAccuracy=0.4286 finalCorrect=3 finalAccuracy=0.4286');
    expect(lines[1]).toContain('pack=3/6(0.5000) oracle=3(0.4286) headroomPp=0.00 only=1');
    expect(lines[2]).toContain('cat1=n3/gold3/pack2/rawEv1/rawTr2/correct2');
    expect(lines[3]).toContain('relativeRows=3');
    expect(lines[4]).toContain('errors=4 goldless=1');
    expect(lines[5]).toContain('rowsAligned=false');
    expect(lines[5]).toContain('replicationVerified=false');
  });

  it('holds every verdict on a split shaped like the official one', () => {
    const rows = officialRows();
    const record = buildRawEvidenceGate(gateInput({ rows }), SHA);
    expect(record.verdicts.rowsAligned).toBe(true);
    expect(record.verdicts.baseMatchesRecordedScore).toBe(true);
    expect(record.verdicts.finalMatchesStagedGate).toBe(true);
    expect(record.verdicts.packAvailabilityAboveRawEvidence).toBe(true);
    expect(record.verdicts.temporalPackLiftPositive).toBe(true);
    expect(record.verdicts.packOnlyRowsPositive).toBe(true);
    expect(record.verdicts.rawEvidenceAddsNoRows).toBe(true);
    expect(record.verdicts.rawTranscriptAddsRows).toBe(true);
    expect(record.verdicts.combinedOracleAboveFinal).toBe(true);
    expect(record.verdicts.mostResidualErrorsAvailable).toBe(true);
    expect(record.verdicts.governanceMarkersComplete).toBe(true);
    expect(record.verdicts.replicationVerified).toBe(true);

    const goldless = rows.map((entry) => ({ ...entry, goldTerms: 0, packHits: 0, rawEvidenceHits: 0, rawTranscriptHits: 0 }));
    const empty = buildRawEvidenceGate(gateInput({ rows: goldless }), SHA);
    expect(empty.readings.availability[0]?.availability).toBe(0);
    expect(empty.readings.availability[0]?.availableAccuracy).toBe(0);
    const noTurns = rows.map((entry) => ({ ...entry, packTurns: 0, datedTurns: 0 }));
    const unturned = buildRawEvidenceGate(gateInput({ rows: noTurns }), SHA);
    expect(unturned.readings.governance.markerCoverage).toBe(0);
    expect(unturned.verdicts.governanceMarkersComplete).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildRawEvidenceGate(gateInput(), SHA);
    expect(() => validateRawEvidenceInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkRawEvidenceGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkRawEvidenceGate({ ...record, metric: 'drifted' } as MemoryRawEvidenceRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkRawEvidenceGate(null as unknown as MemoryRawEvidenceRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ config: null as unknown as RawEvidenceInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ config: { ...RAW_EVIDENCE_CONFIG, arm: 'other' } }), SHA),
    ).toThrow(/config does not match/);
    expect(() => validateRawEvidenceInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    const baseSource = gateInput().sources[0]!;
    expect(() =>
      validateRawEvidenceInput(
        gateInput({ sources: [{ ...baseSource, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ sources: [{ ...baseSource, recordSha256: 'bad' }] }), SHA),
    ).toThrow(/source digest or path/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ sources: [{ ...baseSource, fixture: '' }] }), SHA),
    ).toThrow(/source digest or path/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ sources: [{ ...baseSource, fixtureSha256: 'bad' }] }), SHA),
    ).toThrow(/source digest or path/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ sources: [{ ...baseSource, derivedBy: '' }] }), SHA),
    ).toThrow(/source digest or path/);
    expect(() => validateRawEvidenceInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateRawEvidenceInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateRawEvidenceInput(gateInput({ reference: [1 as unknown as string] }), SHA)).toThrow(/reference/);
    expect(() => validateRawEvidenceInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ rows: [null as unknown as RawEvidenceRow] }), SHA),
    ).toThrow(/row must be/);
    const badRow = (patch: Record<string, unknown>) => row('bad', patch as Partial<RawEvidenceRow>);
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category/);
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ adversarial: 'x' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ baseCorrect: 'x' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ finalCorrect: 'x' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ citationMissing: 'x' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ relativeEvidence: 'x' })] }), SHA)).toThrow(
      /must be boolean/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ goldTerms: -1 })] }), SHA)).toThrow(
      /goldTerms must be/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ packHits: 1.5 })] }), SHA)).toThrow(
      /packHits must be/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ packHits: 3, goldTerms: 2 })] }), SHA)).toThrow(
      /packHits exceeds goldTerms/,
    );
    expect(() =>
      validateRawEvidenceInput(gateInput({ rows: [badRow({ rawEvidenceHits: 3, goldTerms: 2 })] }), SHA),
    ).toThrow(/rawEvidenceHits exceeds goldTerms/);
    expect(() =>
      validateRawEvidenceInput(gateInput({ rows: [badRow({ rawTranscriptHits: 3, goldTerms: 2 })] }), SHA),
    ).toThrow(/rawTranscriptHits exceeds goldTerms/);
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ packTurns: -1 })] }), SHA)).toThrow(
      /packTurns must be/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ datedTurns: -1 })] }), SHA)).toThrow(
      /datedTurns must be/,
    );
    expect(() => validateRawEvidenceInput(gateInput({ rows: [badRow({ datedTurns: 2, packTurns: 1 })] }), SHA)).toThrow(
      /datedTurns exceeds packTurns/,
    );
    const first = gateRows()[0]!;
    expect(() => validateRawEvidenceInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

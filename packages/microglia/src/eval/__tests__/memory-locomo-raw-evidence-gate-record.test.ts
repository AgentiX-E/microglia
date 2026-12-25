import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RAW_EVIDENCE_CONFIG,
  RAW_EVIDENCE_LIMITATIONS,
  RAW_EVIDENCE_SOURCES,
  checkRawEvidenceGate,
  rawEvidenceGateLines,
  type MemoryRawEvidenceRecord,
  type RawEvidenceInput,
} from '../memory-locomo-raw-evidence-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-raw-evidence-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-raw-evidence-gate-r415.json');
const R392_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json');
const R413_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-rescue-dispatch-gate.json');
const R413_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: RawEvidenceInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<RawEvidenceInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-raw-evidence-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R415 raw-evidence governance record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryRawEvidenceRecord;
    checkRawEvidenceGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('2a6bebd7bb95fcb7b07a2e4989052f17e08ded2b81caaae681bdb7799178a41f');
    expect(sha256(recordText)).toBe('7280545dbd0644244b5007209e61013de326caba660e59b130f85ddaf41c8f56');
    expect(record.limitations).toHaveLength(4);
    expect(record.limitations).toEqual(RAW_EVIDENCE_LIMITATIONS);
    expect(rawEvidenceGateLines(record)).toHaveLength(6);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the governed substrate contrast over the official LoCoMo split', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRawEvidenceRecord;
    expect(record.config).toEqual(RAW_EVIDENCE_CONFIG);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.baseCorrect).toBe(1047);
    expect(record.readings.baseAccuracy).toBe(0.5272);
    expect(record.readings.finalCorrect).toBe(1208);
    expect(record.readings.finalAccuracy).toBe(0.6083);
    expect(record.readings.sotaReferenceAccuracy).toBe(0.947);
    expect(record.readings.gapToSotaPp).toBe(33.87);
    expect(record.readings.availability.map((entry) => entry.source)).toEqual([...RAW_EVIDENCE_SOURCES]);
    expect(record.readings.availability).toEqual([
      {
        source: 'pack',
        goldRows: 1535,
        availableRows: 1402,
        availability: 0.9134,
        availableCorrect: 882,
        availableAccuracy: 0.6291,
        oracleCorrect: 1728,
        oracleAccuracy: 0.8701,
        headroomPp: 26.1833,
        onlyRows: 169,
      },
      {
        source: 'rawEvidence',
        goldRows: 1535,
        availableRows: 1093,
        availability: 0.7121,
        availableCorrect: 704,
        availableAccuracy: 0.6441,
        oracleCorrect: 1597,
        oracleAccuracy: 0.8041,
        headroomPp: 19.5871,
        onlyRows: 0,
      },
      {
        source: 'rawTranscript',
        goldRows: 1535,
        availableRows: 1308,
        availability: 0.8521,
        availableCorrect: 768,
        availableAccuracy: 0.5872,
        oracleCorrect: 1748,
        oracleAccuracy: 0.8802,
        headroomPp: 27.1903,
        onlyRows: 45,
      },
    ]);
    expect(record.readings.packOnlyRows).toBe(169);
    expect(record.readings.rawEvidenceOnlyRows).toBe(0);
    expect(record.readings.rawTranscriptOnlyRows).toBe(45);
    expect(record.readings.combinedOracleCorrect).toBe(1793);
    expect(record.readings.combinedOracleAccuracy).toBe(0.9028);
    expect(record.readings.combinedHeadroomPp).toBe(29.4562);
    expect(record.readings.categories).toEqual([
      { category: 1, n: 282, goldRows: 278, packAvailable: 239, rawEvidenceAvailable: 225, rawTranscriptAvailable: 266, finalCorrect: 102 },
      { category: 2, n: 321, goldRows: 321, packAvailable: 287, rawEvidenceAvailable: 55, rawTranscriptAvailable: 139, finalCorrect: 184 },
      { category: 3, n: 96, goldRows: 96, packAvailable: 53, rawEvidenceAvailable: 16, rawTranscriptAvailable: 66, finalCorrect: 28 },
      { category: 4, n: 841, goldRows: 838, packAvailable: 822, rawEvidenceAvailable: 797, rawTranscriptAvailable: 835, finalCorrect: 597 },
      { category: 5, n: 446, goldRows: 2, packAvailable: 1, rawEvidenceAvailable: 0, rawTranscriptAvailable: 2, finalCorrect: 297 },
    ]);
    expect(record.readings.governance).toEqual({
      relativeRows: 717,
      packAvailableAmongRelative: 541,
      rawEvidenceAvailableAmongRelative: 329,
      rawTranscriptAvailableAmongRelative: 459,
      packTurns: 159420,
      datedTurns: 159420,
      markerCoverage: 1,
    });
    expect(record.readings.residual).toEqual({
      finalErrors: 778,
      goldlessErrors: 151,
      packAvailableErrors: 520,
      rawEvidenceAvailableErrors: 389,
      anyAvailableErrors: 585,
      noneAvailableErrors: 193,
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      finalMatchesStagedGate: true,
      packAvailabilityAboveRawEvidence: true,
      temporalPackLiftPositive: true,
      packOnlyRowsPositive: true,
      rawEvidenceAddsNoRows: true,
      rawTranscriptAddsRows: true,
      combinedOracleAboveFinal: true,
      mostResidualErrorsAvailable: true,
      governanceMarkersComplete: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R392 full record and the R413 staged gate', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRawEvidenceRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const r392 = record.sources[0]!;
    expect(r392.record).toBe('eval/results/poc-memory-lane-full-locomo-window-r392.json');
    expect(r392.recordSha256).toBe(sha256(readFileSync(R392_RECORD_PATH, 'utf8')));
    expect(r392.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(r392.derivedBy).toContain('memory-locomo-raw-evidence-gate');
    const r413 = record.sources[1]!;
    expect(r413.record).toBe('eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json');
    expect(r413.recordSha256).toBe(sha256(readFileSync(R413_RECORD_PATH, 'utf8')));
    expect(r413.fixtureSha256).toBe(sha256(readFileSync(R413_FIXTURE_PATH, 'utf8')));
    expect(r413.derivedBy).toContain('memory-locomo-raw-evidence-gate');
    expect(input.rows.filter((row) => row.baseCorrect).length).toBe(1047);
    expect(input.rows.filter((row) => row.finalCorrect).length).toBe(1208);
    expect(input.rows.every((row) => row.datedTurns === row.packTurns)).toBe(true);
  });
});

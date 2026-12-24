import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COVERAGE_CEILING_CONFIG,
  checkCoverageCeilingGate,
  memoryCoverageCeilingLines,
  type CoverageCeilingInput,
  type MemoryCoverageCeilingRecord,
} from '../memory-locomo-coverage-ceiling-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-coverage-ceiling-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-coverage-ceiling-gate-r411.json');
const R406_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-citation-gate.json');
const R406_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-citation-gate-r406.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: CoverageCeilingInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<CoverageCeilingInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-coverage-ceiling-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R411 coverage-ceiling record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryCoverageCeilingRecord;
    checkCoverageCeilingGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('6a866ef167439332ff7070180b5bd14101a79bff188c9c0255d93eac711f4c1f');
    expect(sha256(recordText)).toBe('54da062cc598cb36c6d8a63438d198af38356c3fa9012f909576e64d3ca3353e');
    expect(record.limitations).toHaveLength(4);
    expect(memoryCoverageCeilingLines(record)).toHaveLength(7);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the oracle ceiling over the official LoCoMo split', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCoverageCeilingRecord;
    expect(record.config).toEqual(COVERAGE_CEILING_CONFIG);
    expect(record.readings).toEqual({
      n: 1986,
      baseCorrect: 1047,
      baseAccuracy: 0.5272,
      projectedCorrect: 1128.9139,
      projectedAccuracy: 0.5684,
      gainCorrect: 81.9139,
      gainPp: 4.12,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 37.86,
      categories: [
        {
          category: 1,
          n: 282,
          completeRows: 121,
          completeCorrect: 63,
          completeAccuracy: 0.5207,
          missingRows: 161,
          missingCorrect: 57,
          missingAccuracy: 0.354,
          expectedMissingCorrect: 83.8327,
          deltaCorrect: 26.8327,
          deltaPp: 16.67,
        },
        {
          category: 2,
          n: 321,
          completeRows: 291,
          completeCorrect: 189,
          completeAccuracy: 0.6495,
          missingRows: 30,
          missingCorrect: 7,
          missingAccuracy: 0.2333,
          expectedMissingCorrect: 19.485,
          deltaCorrect: 12.485,
          deltaPp: 41.62,
        },
        {
          category: 3,
          n: 96,
          completeRows: 48,
          completeCorrect: 26,
          completeAccuracy: 0.5417,
          missingRows: 48,
          missingCorrect: 7,
          missingAccuracy: 0.1458,
          expectedMissingCorrect: 26.0016,
          deltaCorrect: 19.0016,
          deltaPp: 39.59,
        },
        {
          category: 4,
          n: 841,
          completeRows: 802,
          completeCorrect: 645,
          completeAccuracy: 0.8042,
          missingRows: 39,
          missingCorrect: 3,
          missingAccuracy: 0.0769,
          expectedMissingCorrect: 31.3638,
          deltaCorrect: 28.3638,
          deltaPp: 72.73,
        },
        {
          category: 5,
          n: 446,
          completeRows: 424,
          completeCorrect: 43,
          completeAccuracy: 0.1014,
          missingRows: 22,
          missingCorrect: 7,
          missingAccuracy: 0.3182,
          expectedMissingCorrect: 2.2308,
          deltaCorrect: -4.7692,
          deltaPp: -21.68,
        },
      ],
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      everyMissingRowProjected: true,
      projectedCeilingAboveBase: true,
      projectedGainBelowFivePoints: true,
      projectedCeilingBelowSixtyPercent: true,
      projectionBelowSotaReference: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R406 citation fixture and record', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCoverageCeilingRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.recordSha256).toBe(sha256(readFileSync(R406_RECORD_PATH, 'utf8')));
    expect(source.fixtureSha256).toBe(sha256(readFileSync(R406_FIXTURE_PATH, 'utf8')));
    expect(source.derivedBy).toContain('memory-locomo-coverage-ceiling-gate');
    expect(input.rows.every((row) => row.missing >= 0)).toBe(true);
    expect(input.rows.filter((row) => row.correct).length).toBe(1047);
  });
});

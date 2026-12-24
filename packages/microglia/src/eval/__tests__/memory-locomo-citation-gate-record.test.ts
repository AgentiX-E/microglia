import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CITATION_CONFIG,
  checkMemoryCitationGate,
  memoryCitationLines,
  type CitationInput,
  type MemoryCitationGateRecord,
} from '../memory-locomo-citation-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-citation-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-citation-gate-r406.json');
const R392_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: CitationInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<CitationInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-citation-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R406 citation gate record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryCitationGateRecord;
    checkMemoryCitationGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('7ccf24782a90d9c6dab61ec6a40e3973fd1557c5ad477bffb1f940d137800684');
    expect(sha256(recordText)).toBe('7f936e796ee269fb2eca4d0b6eb033aabd13b654b7255484c14ed1673a3d51fa');
    expect(record.limitations).toHaveLength(4);
    expect(memoryCitationLines(record)).toHaveLength(8);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads citation recall by category and the multi-hop missing profile', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCitationGateRecord;
    expect(record.config).toEqual(CITATION_CONFIG);
    expect(record.readings.citations).toEqual({ cited: 2815, present: 2289, missing: 526, recall: 0.8131 });
    expect(record.readings.categories).toEqual([
      {
        category: 1,
        n: 282,
        correct: 120,
        accuracy: 0.4255,
        cited: 884,
        present: 561,
        missing: 323,
        recall: 0.6346,
        rowsWithMissing: 161,
        accuracyWithMissing: 0.354,
        accuracyComplete: 0.5207,
        accuracyGapPp: 16.67,
      },
      {
        category: 2,
        n: 321,
        correct: 196,
        accuracy: 0.6106,
        cited: 375,
        present: 341,
        missing: 34,
        recall: 0.9093,
        rowsWithMissing: 30,
        accuracyWithMissing: 0.2333,
        accuracyComplete: 0.6495,
        accuracyGapPp: 41.62,
      },
      {
        category: 3,
        n: 96,
        correct: 33,
        accuracy: 0.3438,
        cited: 200,
        present: 94,
        missing: 106,
        recall: 0.47,
        rowsWithMissing: 48,
        accuracyWithMissing: 0.1458,
        accuracyComplete: 0.5417,
        accuracyGapPp: 39.59,
      },
      {
        category: 4,
        n: 841,
        correct: 648,
        accuracy: 0.7705,
        cited: 896,
        present: 856,
        missing: 40,
        recall: 0.9554,
        rowsWithMissing: 39,
        accuracyWithMissing: 0.0769,
        accuracyComplete: 0.8042,
        accuracyGapPp: 72.73,
      },
      {
        category: 5,
        n: 446,
        correct: 50,
        accuracy: 0.1121,
        cited: 460,
        present: 437,
        missing: 23,
        recall: 0.95,
        rowsWithMissing: 22,
        accuracyWithMissing: 0.3182,
        accuracyComplete: 0.1014,
        accuracyGapPp: -21.68,
      },
    ]);
    expect(record.readings.multihop).toEqual({
      n: 282,
      rowsWithMissing: 161,
      missingShare: 0.5709,
      cited: 884,
      present: 561,
      missing: 323,
      recall: 0.6346,
      missingZeroOverlap: 209,
      missingNamedSpeaker: 267,
      zeroOverlapShare: 0.6471,
      namedSpeakerShare: 0.8266,
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 record and the official LoCoMo fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryCitationGateRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(source.recordSha256).toBe(sha256(readFileSync(R392_PATH, 'utf8')));
    expect(source.fixture).toBe('locomo-full.json');
    expect(source.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.rows.every((row) => row.present + row.missing === row.cited)).toBe(true);
  });
});

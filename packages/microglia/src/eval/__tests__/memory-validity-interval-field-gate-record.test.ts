import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VALIDITY_FIELD_CONFIG,
  checkMemoryValidityFieldGate,
  memoryValidityFieldLines,
  type MemoryValidityFieldRecord,
  type ValidityFieldInput,
} from '../memory-validity-interval-field-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-validity-interval-field-gate.json');
const RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-validity-interval-field-gate-r405.json',
);
const LME_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-lme-window-polarity-r395.json',
);
const LOCOMO_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: ValidityFieldInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<ValidityFieldInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-validity-interval-field-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R405 validity interval field record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryValidityFieldRecord;
    checkMemoryValidityFieldGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('a21985407acfca1239fa5075e54a9e74e69a3fc816b0f42f4cda3c064b32eacc');
    expect(sha256(recordText)).toBe('d301e4b60f8c1cf98b5d8740fe65c909dd249de0b91dc3fb09fdfe70e8ab3a07');
    expect(record.limitations).toHaveLength(4);
    expect(memoryValidityFieldLines(record)).toHaveLength(5);
    expect(input.rows).toHaveLength(2486);
  });

  it('reads the annotation coverage, preservation and peak-rate cost ceiling', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityFieldRecord;
    expect(record.config).toEqual(VALIDITY_FIELD_CONFIG);
    expect(record.readings).toEqual({
      n: 2486,
      rowsAnnotated: 2312,
      maxExtraChars: 2307,
      lanes: {
        'longmemeval-s': {
          n: 500,
          rowsAnnotated: 496,
          matchingNotes: 4461,
          closedIntervals: 3124,
          openIntervals: 1337,
          rowsPreserved: 500,
          extraChars: 241357,
          meanExtraCharsPerRow: 482.714,
          goldPresentBefore: 244,
          goldPresentAfter: 244,
        },
        locomo10: {
          n: 1986,
          rowsAnnotated: 1816,
          matchingNotes: 13327,
          closedIntervals: 10397,
          openIntervals: 2930,
          rowsPreserved: 1986,
          extraChars: 734876,
          meanExtraCharsPerRow: 370.0282,
          goldPresentBefore: 683,
          goldPresentAfter: 683,
        },
      },
      cost: {
        extraChars: 976233,
        extraTokensUpperBound: 976233,
        peakMissUsdPerMillion: 0.3,
        extraUsdUpperBound: 0.2929,
        extraCnyUpperBound: 2.1089,
      },
    });
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R395 and R392 records and both official fixtures', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryValidityFieldRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const lme = record.sources.find((source) => source.lane === 'longmemeval-s')!;
    const locomo = record.sources.find((source) => source.lane === 'locomo10')!;
    expect(lme.recordSha256).toBe(sha256(readFileSync(LME_RECORD_PATH, 'utf8')));
    expect(locomo.recordSha256).toBe(sha256(readFileSync(LOCOMO_RECORD_PATH, 'utf8')));
    expect(lme.arm).toBe('cortex-notes-window-stem-time-polarity');
    expect(locomo.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(lme.fixtureSha256).toBe('fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211');
    expect(locomo.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.rows.filter((row) => row.lane === 'longmemeval-s')).toHaveLength(500);
    expect(input.rows.filter((row) => row.lane === 'locomo10')).toHaveLength(1986);
    expect(input.rows.every((row) => row.closedIntervals + row.openIntervals === row.matchingNotes)).toBe(true);
  });
});

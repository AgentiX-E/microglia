import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANSWER_SHAPING_CONFIG,
  ANSWER_SHAPING_LIMITATIONS,
  answerShapingGateLines,
  checkAnswerShapingGate,
  type AnswerShapingInput,
  type MemoryAnswerShapingRecord,
} from '../memory-locomo-answer-shaping-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-answer-shaping-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-answer-shaping-gate-r417.json');
const R392_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json');
const R413_FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-rescue-dispatch-gate.json');
const R413_RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: AnswerShapingInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<AnswerShapingInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-answer-shaping-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R417 answer-shaping record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryAnswerShapingRecord;
    checkAnswerShapingGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('c307c384414152193e2e1687b8bbbd90c961cccb5ca6802d8c251c41b5388438');
    expect(sha256(recordText)).toBe('0fe1f5ddf94c0cd41df364e7ca5629b5b555c25f49a9c10c552d2125d8899b13');
    expect(record.limitations).toHaveLength(4);
    expect(record.limitations).toEqual(ANSWER_SHAPING_LIMITATIONS);
    expect(answerShapingGateLines(record)).toHaveLength(4);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the post-processing ablation over the recorded replies', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryAnswerShapingRecord;
    expect(record.config).toEqual(ANSWER_SHAPING_CONFIG);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.identityCorrect).toBe(1208);
    expect(record.readings.identityAccuracy).toBe(0.6083);
    expect(record.readings.firstClauseCorrect).toBe(1208);
    expect(record.readings.firstClauseDelta).toBe(0);
    expect(record.readings.monthYearCorrect).toBe(1221);
    expect(record.readings.monthYearAccuracy).toBe(0.6148);
    expect(record.readings.monthYearDelta).toBe(13);
    expect(record.readings.monthYearGains).toBe(17);
    expect(record.readings.monthYearLosses).toBe(4);
    expect(record.readings.monthYearMatched).toBe(180);
    expect(record.readings.monthYearMatchedGains).toBe(17);
    expect(record.readings.monthYearMatchedLosses).toBe(4);
    expect(record.readings.sotaReferenceAccuracy).toBe(0.947);
    expect(record.readings.gapToSotaPp).toBe(33.22);
    expect(record.readings.categories).toEqual([
      { category: 1, n: 282, identityCorrect: 102, firstClauseCorrect: 102, monthYearCorrect: 102, monthYearGains: 0, monthYearLosses: 0, monthYearMatched: 1 },
      { category: 2, n: 321, identityCorrect: 184, firstClauseCorrect: 184, monthYearCorrect: 197, monthYearGains: 17, monthYearLosses: 4, monthYearMatched: 176 },
      { category: 3, n: 96, identityCorrect: 28, firstClauseCorrect: 28, monthYearCorrect: 28, monthYearGains: 0, monthYearLosses: 0, monthYearMatched: 0 },
      { category: 4, n: 841, identityCorrect: 597, firstClauseCorrect: 597, monthYearCorrect: 597, monthYearGains: 0, monthYearLosses: 0, monthYearMatched: 3 },
      { category: 5, n: 446, identityCorrect: 297, firstClauseCorrect: 297, monthYearCorrect: 297, monthYearGains: 0, monthYearLosses: 0, monthYearMatched: 0 },
    ]);
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      identityMatchesStagedGate: true,
      firstClauseNotHarmful: true,
      monthYearNetPositive: true,
      monthYearGainsExceedLosses: true,
      monthYearGainsMatchNetDelta: true,
      monthYearBelowSota: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R392 and R413 records', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryAnswerShapingRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const r392 = record.sources[0]!;
    expect(r392.recordSha256).toBe(sha256(readFileSync(R392_RECORD_PATH, 'utf8')));
    expect(r392.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(r392.derivedBy).toContain('memory-locomo-answer-shaping-gate');
    const r413 = record.sources[1]!;
    expect(r413.recordSha256).toBe(sha256(readFileSync(R413_RECORD_PATH, 'utf8')));
    expect(r413.fixtureSha256).toBe(sha256(readFileSync(R413_FIXTURE_PATH, 'utf8')));
    expect(r413.derivedBy).toContain('memory-locomo-answer-shaping-gate');
    expect(input.rows.filter((row) => row.identityCorrect).length).toBe(1208);
    expect(input.rows.filter((row) => row.monthYearMatched).length).toBe(180);
    expect(input.rows.filter((row) => row.monthYearCorrect && !row.identityCorrect).length).toBe(17);
    expect(input.rows.filter((row) => row.identityCorrect && !row.monthYearCorrect).length).toBe(4);
  });
});

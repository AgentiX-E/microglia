import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PREMISE_CHECK_CONFIG,
  checkMemoryPremiseCheckGate,
  memoryPremiseCheckLines,
  type MemoryPremiseCheckRecord,
  type PremiseCheckInput,
} from '../memory-locomo-premise-check.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-premise-check-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-premise-check-r401.json');
const PROBE_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-premise-probe-r401.json');
const LOCOMO_RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json',
);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: PremiseCheckInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<PremiseCheckInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-premise-check-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R401 premise check record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryPremiseCheckRecord;
    checkMemoryPremiseCheckGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('0f4cf7295a1f0df6d9dfc6ffae0534e89c265b6f2e45c923b2f53dc2a029f3bb');
    expect(sha256(recordText)).toBe('8289ad9dd9d8293d9a08f369d60120d99c6ecb8d84be179709f59c017df12030');
    expect(record.limitations).toHaveLength(4);
    expect(memoryPremiseCheckLines(record)).toHaveLength(8);
    expect(input.rows).toHaveLength(667);
  });

  it('reads the premise check scores and the two attribution rules', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseCheckRecord;
    expect(record.config).toEqual(PREMISE_CHECK_CONFIG);
    expect(record.readings.n).toBe(667);
    expect(record.readings.flaggedShare).toBe(0.3359);
    expect(record.readings.adversarial).toEqual({
      n: 306,
      correctBefore: 27,
      supported: 3,
      unsupported: 303,
      unparsed: 0,
    });
    expect(record.readings.answerable).toEqual({
      n: 361,
      correctBefore: 221,
      supported: 89,
      unsupported: 272,
      unparsed: 0,
    });
    expect(record.readings.score).toEqual({
      truePositives: 303,
      falsePositives: 272,
      trueNegatives: 89,
      falseNegatives: 3,
      precision: 0.527,
      recall: 0.9902,
      accuracy: 0.5877,
    });
    expect(record.readings.attributionRule.deltaCorrect).toBe(58);
    expect(record.readings.attributionRule.deltaPp).toBe(2.9204);
    expect(record.readings.llmCheckRule.flagged).toBe(575);
    expect(record.readings.llmCheckRule.gained).toBe(276);
    expect(record.readings.llmCheckRule.lost).toBe(159);
    expect(record.readings.llmCheckRule.deltaCorrect).toBe(117);
    expect(record.readings.llmCheckRule.deltaPp).toBe(5.8912);
    expect(record.readings.betterBy).toBe(59);
    expect(record.readings.flaggedCeilingPp).toBe(14.0483);
    expect(record.readings.capturedShareOfCeiling).toBe(0.9892);
    expect(record.readings.probe).toEqual({
      calls: 667,
      promptTokens: 136879,
      cachedTokens: 0,
      completionTokens: 2576,
      usd: 0.0221,
      cny: 0.1591,
    });
    expect(record.readings.probeCnyPerFlaggedRow).toBe(0.0002);
    expect(Object.values(record.verdicts).every((value) => value === true)).toBe(true);
  });

  it('binds the fixture to the R392 record and the R401 probe record', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryPremiseCheckRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(record.sources).toHaveLength(1);
    expect(source.recordSha256).toBe(sha256(readFileSync(LOCOMO_RECORD_PATH, 'utf8')));
    expect(source.probeSha256).toBe(sha256(readFileSync(PROBE_PATH, 'utf8')));
    expect(source.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(source.fixtureSha256).toBe('aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7');
    expect(input.rows.every((row) => row.subjectMismatch)).toBe(true);
    expect(input.rows.filter((row) => row.adversarial)).toHaveLength(306);
    expect(input.rows.filter((row) => row.label === 'unsupported')).toHaveLength(575);
  });
});

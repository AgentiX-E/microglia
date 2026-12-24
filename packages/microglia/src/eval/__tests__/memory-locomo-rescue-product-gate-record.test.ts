import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RESCUE_PRODUCT_CONFIG,
  checkRescueProductGate,
  rescueProductLines,
  type MemoryRescueProductRecord,
  type RescueProductInput,
} from '../memory-locomo-rescue-product-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-rescue-product-gate.json');
const RECORD_PATH = resolve(
  __dirname,
  '../../../../../eval/results/poc-memory-locomo-rescue-product-gate-r412.json',
);
const UPSTREAMS = [
  [
    'eval/results/poc-memory-locomo-premise-gate-r399.json',
    'eval/fixtures/memory-locomo-premise-gate.json',
  ],
  [
    'eval/results/poc-memory-locomo-citation-gate-r406.json',
    'eval/fixtures/memory-locomo-citation-gate.json',
  ],
  [
    'eval/results/poc-memory-locomo-premise-check-r401.json',
    'eval/fixtures/memory-locomo-premise-check-gate.json',
  ],
  [
    'eval/results/poc-memory-locomo-premise-rescue-gate-r404.json',
    'eval/fixtures/memory-locomo-premise-rescue-gate.json',
  ],
] as const;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: RescueProductInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<RescueProductInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-rescue-product-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R412 rescue-product record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryRescueProductRecord;
    checkRescueProductGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('2a79d160d5c743785079deb6dcec81d38d72cbbc087abe30a625936a86dd1452');
    expect(sha256(recordText)).toBe('72572705a9d87f3ad1ad7396bcf79b0d09633726a10365f24be413308f9c4015');
    expect(record.limitations).toHaveLength(4);
    expect(rescueProductLines(record)).toHaveLength(10);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads the official error budget and rescue policy', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRescueProductRecord;
    expect(record.config).toEqual(RESCUE_PRODUCT_CONFIG);
    expect(record.readings).toMatchObject({
      n: 1986,
      baseCorrect: 1047,
      baseAccuracy: 0.5272,
      finalCorrect: 1208,
      finalAccuracy: 0.6083,
      deltaCorrect: 161,
      deltaPp: 8.11,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 33.87,
      baseErrorBudget: {
        adversarialErrors: 396,
        answerableCompleteErrors: 339,
        answerableMissingErrors: 204,
        totalErrors: 939,
      },
      finalErrorBudget: {
        adversarialErrors: 149,
        answerableCompleteErrors: 410,
        answerableMissingErrors: 219,
        totalErrors: 778,
      },
      rescuePolicy: {
        released: 145,
        abstained: 430,
        adversarialGains: 247,
        answerableLosses: 86,
        deltaCorrect: 161,
        precision: 0.6372,
      },
      cost: {
        baseRecordCny: 9.8863,
        parentCheckCny: 0.1591,
        rescueCny: 0.1224,
        layeredTotalCny: 10.1678,
        incrementalReadCny: 0.2815,
      },
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      rescueRowsMatchParentCheck: true,
      finalMatchesRecordedRescueSplit: true,
      rescuePolicyPositive: true,
      rescuePrecisionAboveHalf: true,
      readingErrorsExceedMissingErrors: true,
      adversarialErrorsBelowBase: true,
      gapToSotaAboveThirtyPoints: true,
      replicationVerified: true,
    });
  });

  it('binds every upstream fixture and record digest', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRescueProductRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(record.sources).toHaveLength(4);
    for (const [index, [recordRel, fixtureRel]] of UPSTREAMS.entries()) {
      const source = record.sources[index]!;
      expect(source.record).toBe(recordRel);
      expect(source.fixture).toBe(fixtureRel);
      expect(source.recordSha256).toBe(sha256(readFileSync(resolve(__dirname, '../../../../..', recordRel), 'utf8')));
      expect(source.fixtureSha256).toBe(
        sha256(readFileSync(resolve(__dirname, '../../../../..', fixtureRel), 'utf8')),
      );
      expect(source.derivedBy).toContain('memory-locomo-rescue-product-gate');
    }
    expect(input.rows.every((row) => row.id.length > 0)).toBe(true);
    expect(input.rows.filter((row) => row.rescue === 'released')).toHaveLength(145);
  });
});

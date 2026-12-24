import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RESCUE_DISPATCH_CONFIG,
  checkRescueDispatchGate,
  rescueDispatchLines,
  type MemoryRescueDispatchRecord,
  type RescueDispatchInput,
} from '../memory-locomo-rescue-dispatch-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-rescue-dispatch-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-rescue-dispatch-gate-r413.json');
const UPSTREAM: readonly (readonly [string, string])[] = [
  ['eval/results/poc-memory-locomo-premise-gate-r399.json', 'eval/fixtures/memory-locomo-premise-gate.json'],
  ['eval/results/poc-memory-locomo-premise-check-r401.json', 'eval/fixtures/memory-locomo-premise-check-gate.json'],
  ['eval/results/poc-memory-locomo-premise-rescue-gate-r404.json', 'eval/fixtures/memory-locomo-premise-rescue-gate.json'],
  ['eval/results/poc-memory-locomo-rescue-product-gate-r412.json', 'eval/fixtures/memory-locomo-rescue-product-gate.json'],
];

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: RescueDispatchInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<RescueDispatchInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R413 staged rescue-dispatch record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryRescueDispatchRecord;
    checkRescueDispatchGate(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('35ed348736fe273c5bb113aeff0f388e20bd22ba0bec573cbe4a325f9b9e4f40');
    expect(sha256(recordText)).toBe('963ed33612e409d631db161efe4cecaff880bd859b75d463f54464b2b9e6c820');
    expect(record.limitations).toHaveLength(4);
    expect(rescueDispatchLines(record)).toHaveLength(5);
    expect(record.rows).toHaveLength(1986);
  });

  it('reads the staged policy over the official LoCoMo split', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRescueDispatchRecord;
    expect(record.config).toEqual(RESCUE_DISPATCH_CONFIG);
    expect(record.readings).toEqual({
      n: 1986,
      baseCorrect: 1047,
      baseAccuracy: 0.5272,
      finalCorrect: 1208,
      finalAccuracy: 0.6083,
      deltaCorrect: 161,
      deltaPp: 8.11,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 33.87,
      stages: {
        flagged: 667,
        checkCalls: 667,
        checkSupported: 92,
        checkUnsupported: 575,
        checkUnparsed: 0,
        rescueCalls: 575,
        rescueSupported: 145,
        rescueUnsupported: 430,
        rescueUnparsed: 0,
        released: 145,
        abstained: 430,
      },
      remainingErrors: {
        adversarialErrors: 149,
        answerableCompleteErrors: 410,
        answerableMissingErrors: 219,
        totalErrors: 778,
      },
      cost: {
        baseRecordCny: 9.8863,
        parentCheckCny: 0.1591,
        rescueCny: 0.1224,
        stagedTotalCny: 10.1678,
        incrementalReadCny: 0.2815,
        incrementalCnyPerCorrect: 0.0017,
      },
    });
    expect(record.verdicts).toEqual({
      rowsAligned: true,
      baseMatchesRecordedScore: true,
      flaggedMatchesPremiseGate: true,
      checkRowCountsMatchParentProbe: true,
      rescueRowCountsMatchParentProbe: true,
      onlyUnsupportedInitiatesRescue: true,
      outcomesMatchProductGate: true,
      finalMatchesRecordedRescueSplit: true,
      stagedPolicyPositive: true,
      gapToSotaAboveThirtyPoints: true,
      replicationVerified: true,
    });
  });

  it('binds the committed fixture to all four upstream fixtures and records', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryRescueDispatchRecord;
    expect(record.source.sha256).toBe(sha256(text));
    expect(input.rows).toHaveLength(1986);
    expect(input.rows.filter((row) => row.flagged)).toHaveLength(667);
    expect(input.rows.filter((row) => row.checkLabel !== null)).toHaveLength(667);
    expect(input.rows.filter((row) => row.rescueLabel !== null)).toHaveLength(575);
    expect(record.sources).toHaveLength(UPSTREAM.length);
    record.sources.forEach((source, index) => {
      const [recordPath, fixturePath] = UPSTREAM[index]!;
      expect(source.record).toBe(recordPath);
      expect(source.fixture).toBe(fixturePath);
      expect(source.recordSha256).toBe(sha256(readFileSync(resolve(__dirname, '../../../../../', recordPath), 'utf8')));
      expect(source.fixtureSha256).toBe(
        sha256(readFileSync(resolve(__dirname, '../../../../../', fixturePath), 'utf8')),
      );
      expect(source.derivedBy).toContain('memory-locomo-rescue-dispatch-gate');
    });
  });
});

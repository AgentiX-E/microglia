import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BRIDGE_CONFIG,
  checkMemoryBridgeProjection,
  memoryBridgeProjectionLines,
  type BridgeProjectionInput,
  type MemoryBridgeProjectionRecord,
} from '../memory-locomo-bridge-projection.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-bridge-projection-gate.json');
const RECORD_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-locomo-bridge-projection-gate-r409.json');
const R392_PATH = resolve(__dirname, '../../../../../eval/results/poc-memory-lane-full-locomo-window-r392.json');

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureInput(): { readonly text: string; readonly input: BridgeProjectionInput } {
  const text = readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = JSON.parse(text) as Omit<BridgeProjectionInput, 'source'>;
  return {
    text,
    input: {
      ...parsed,
      source: { path: 'eval/fixtures/memory-locomo-bridge-projection-gate.json', sha256: sha256(text) },
    },
  };
}

describe('R409 bridge projection record', () => {
  it('recomputes the committed record byte for byte from the fixture', () => {
    const { text, input } = fixtureInput();
    const recordText = readFileSync(RECORD_PATH, 'utf8');
    const record = JSON.parse(recordText) as MemoryBridgeProjectionRecord;
    checkMemoryBridgeProjection(record, input, sha256(text));
    expect(JSON.stringify(record)).toBe(JSON.stringify(JSON.parse(recordText)));
    expect(sha256(text)).toBe('3cd63b76de73192691d4340c2c005aa04fd1854b86b8150365a0fe7ec950c6b6');
    expect(sha256(recordText)).toBe('b3bcea4f36c024cb51f669d817d0222fe6d72ef2cbb33c018a42b9cab1c625d3');
    expect(record.limitations).toHaveLength(5);
    expect(memoryBridgeProjectionLines(record)).toHaveLength(9);
    expect(input.rows).toHaveLength(1986);
  });

  it('reads bridge recovery, multi-hop reach and the cost upper bound', () => {
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryBridgeProjectionRecord;
    expect(record.config).toEqual(BRIDGE_CONFIG);
    expect(record.readings.citations).toEqual({
      cited: 2815,
      present: 2289,
      missing: 526,
      recall: 0.8131,
      bridged: 9,
      projectedPresent: 2298,
      projectedRecall: 0.8163,
    });
    expect(record.readings.categories).toEqual([
      { category: 1, n: 282, cited: 884, present: 561, missing: 323, recall: 0.6346, bridged: 6, projectedRecall: 0.6414 },
      { category: 2, n: 321, cited: 375, present: 341, missing: 34, recall: 0.9093, bridged: 0, projectedRecall: 0.9093 },
      { category: 3, n: 96, cited: 200, present: 94, missing: 106, recall: 0.47, bridged: 2, projectedRecall: 0.48 },
      { category: 4, n: 841, cited: 896, present: 856, missing: 40, recall: 0.9554, bridged: 1, projectedRecall: 0.9565 },
      { category: 5, n: 446, cited: 460, present: 437, missing: 23, recall: 0.95, bridged: 0, projectedRecall: 0.95 },
    ]);
    expect(record.readings.multihop).toEqual({
      n: 282,
      rowsWithMissing: 161,
      rowsCompleted: 2,
      rowsCompletedBefore: 121,
      cited: 884,
      present: 561,
      missing: 323,
      recall: 0.6346,
      bridged: 6,
      projectedRecall: 0.6414,
      zeroOverlapMissing: 209,
      zeroOverlapBridged: 2,
      zeroOverlapRecoveredShare: 0.0096,
      namedSpeakerMissing: 267,
      namedSpeakerBridged: 6,
      namedSpeakerRecoveredShare: 0.0225,
    });
    expect(record.readings.cost).toEqual({
      extraChars: 1551746,
      extraTokensUpperBound: 1551746,
      peakMissUsdPerMillion: 0.3,
      extraUsdUpperBound: 0.4655,
      extraCnyUpperBound: 3.3516,
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      splitSizeMatchesOfficial: true,
      countsConsistent: true,
      bridgeTurnsBounded: true,
      bridgeRecoversSomeCitations: true,
      recoveredShareBelowFloor: true,
      zeroOverlapRecoveryBelowFloor: true,
      projectedRecallGainBelowFloor: true,
      bridgeRaisesOverallRecall: true,
      costExceedsCeiling: true,
      bridgeNotPromoted: true,
      replicationVerified: true,
    });
  });

  it('binds the fixture to the R392 record and the official LoCoMo fixture', () => {
    const { text, input } = fixtureInput();
    const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as MemoryBridgeProjectionRecord;
    expect(record.source.sha256).toBe(sha256(text));
    const source = record.sources[0]!;
    expect(source.arm).toBe('cortex-notes-window-stem-concise-time');
    expect(source.recordSha256).toBe(sha256(readFileSync(R392_PATH, 'utf8')));
    expect(source.fixture).toBe('locomo-full.json');
    expect(source.fixtureSha256).toBe(
      'aae63643df2ff7cdba0c020e06dcc2a0ff40b8d88246c8e738608433127c5cf7',
    );
    expect(input.rows.every((row) => row.present + row.missing === row.cited)).toBe(true);
    expect(input.rows.every((row) => row.bridged <= row.missing && row.bridged <= row.bridgeTurns)).toBe(true);
  });
});

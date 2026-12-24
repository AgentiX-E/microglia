import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BRIDGE_CATEGORIES,
  BRIDGE_CONFIG,
  BRIDGE_LIMITATIONS,
  BRIDGE_PROJECTION_METRIC,
  BRIDGE_PROJECTION_SCHEMA,
  bridgeProjectionSha256,
  buildMemoryBridgeProjection,
  checkMemoryBridgeProjection,
  memoryBridgeProjectionLines,
  validateBridgeProjectionInput,
  type BridgeProjectionInput,
  type BridgeProjectionRow,
  type MemoryBridgeProjectionRecord,
} from '../memory-locomo-bridge-projection.js';

const SHA = 'a'.repeat(64);

type RowOverrides = Partial<BridgeProjectionRow>;

function row(id: string, category: BridgeProjectionRow['category'], overrides: RowOverrides = {}): BridgeProjectionRow {
  return {
    id,
    category,
    adversarial: category === 5,
    correct: true,
    cited: 1,
    present: 1,
    missing: 0,
    bridgeTurns: 0,
    bridged: 0,
    zeroOverlapMissing: 0,
    zeroOverlapBridged: 0,
    namedSpeakerMissing: 0,
    namedSpeakerBridged: 0,
    extraChars: 0,
    ...overrides,
  };
}

function gateRows(): readonly BridgeProjectionRow[] {
  return [
    row('m1', 1, {
      correct: false,
      cited: 5,
      present: 2,
      missing: 3,
      bridgeTurns: 2,
      bridged: 2,
      zeroOverlapMissing: 2,
      zeroOverlapBridged: 1,
      namedSpeakerMissing: 2,
      namedSpeakerBridged: 1,
      extraChars: 300,
    }),
    row('m2', 1, { cited: 5, present: 5 }),
    row('m3', 1, {
      correct: false,
      cited: 2,
      present: 1,
      missing: 1,
      bridgeTurns: 1,
      bridged: 1,
      zeroOverlapMissing: 1,
      zeroOverlapBridged: 1,
      namedSpeakerMissing: 1,
      namedSpeakerBridged: 1,
      extraChars: 40,
    }),
    row('t1', 2, { cited: 20, present: 20, bridgeTurns: 2, extraChars: 200 }),
    row('o1', 3, {
      correct: false,
      cited: 3,
      present: 1,
      missing: 2,
      bridgeTurns: 2,
      bridged: 1,
      zeroOverlapMissing: 1,
      zeroOverlapBridged: 1,
      namedSpeakerMissing: 1,
      namedSpeakerBridged: 1,
      extraChars: 120,
    }),
    row('s1', 4),
    row('a1', 5, { correct: false }),
  ];
}

function gateInput(overrides: Partial<BridgeProjectionInput> = {}): BridgeProjectionInput {
  return {
    schema: BRIDGE_PROJECTION_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-bridge-projection-gate.json', sha256: SHA },
    config: { ...BRIDGE_CONFIG },
    sources: [
      {
        arm: 'cortex-notes-window-stem-concise-time',
        record: 'eval/results/poc-memory-lane-full-locomo-window-r392.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-bridge-projection -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-bridge-projection module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(BRIDGE_PROJECTION_SCHEMA).toBe('microglia.memory-locomo-bridge-projection/1');
    expect(BRIDGE_PROJECTION_METRIC).toBe('memory-locomo-bridge@entity-expansion-projection/1');
    expect(BRIDGE_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      topK: 2,
      sharedStemFloor: 1,
      markerChars: 48,
      maxExtraCnyUpperBound: 3,
      minRecoveredShare: 0.05,
      minZeroOverlapRecoveredShare: 0.05,
      minProjectedRecallGain: 0.01,
    });
    expect(BRIDGE_LIMITATIONS).toHaveLength(5);
    expect(bridgeProjectionSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
    expect(BRIDGE_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
  });

  it('projects recovery, category readings, multi-hop reach and cost', () => {
    const record = buildMemoryBridgeProjection(gateInput(), SHA);
    expect(record.metric).toBe(BRIDGE_PROJECTION_METRIC);
    expect(record.config).toEqual(BRIDGE_CONFIG);
    expect(record.limitations).toEqual(BRIDGE_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 7,
      citations: {
        cited: 37,
        present: 31,
        missing: 6,
        recall: 0.8378,
        bridged: 4,
        projectedPresent: 35,
        projectedRecall: 0.9459,
      },
      categories: [
        { category: 1, n: 3, cited: 12, present: 8, missing: 4, recall: 0.6667, bridged: 3, projectedRecall: 0.9167 },
        { category: 2, n: 1, cited: 20, present: 20, missing: 0, recall: 1, bridged: 0, projectedRecall: 1 },
        { category: 3, n: 1, cited: 3, present: 1, missing: 2, recall: 0.3333, bridged: 1, projectedRecall: 0.6667 },
        { category: 4, n: 1, cited: 1, present: 1, missing: 0, recall: 1, bridged: 0, projectedRecall: 1 },
        { category: 5, n: 1, cited: 1, present: 1, missing: 0, recall: 1, bridged: 0, projectedRecall: 1 },
      ],
      multihop: {
        n: 3,
        rowsWithMissing: 2,
        rowsCompleted: 1,
        rowsCompletedBefore: 1,
        cited: 12,
        present: 8,
        missing: 4,
        recall: 0.6667,
        bridged: 3,
        projectedRecall: 0.9167,
        zeroOverlapMissing: 3,
        zeroOverlapBridged: 2,
        zeroOverlapRecoveredShare: 0.6667,
        namedSpeakerMissing: 3,
        namedSpeakerBridged: 2,
        namedSpeakerRecoveredShare: 0.6667,
      },
      cost: {
        extraChars: 660,
        extraTokensUpperBound: 660,
        peakMissUsdPerMillion: 0.3,
        extraUsdUpperBound: 0.0002,
        extraCnyUpperBound: 0.0014,
      },
    });
    expect(record.verdicts).toEqual({
      everyRowLabelled: true,
      splitSizeMatchesOfficial: false,
      countsConsistent: true,
      bridgeTurnsBounded: true,
      bridgeRecoversSomeCitations: true,
      recoveredShareBelowFloor: false,
      zeroOverlapRecoveryBelowFloor: false,
      projectedRecallGainBelowFloor: false,
      bridgeRaisesOverallRecall: true,
      costExceedsCeiling: false,
      bridgeNotPromoted: false,
      replicationVerified: false,
    });
    const lines = memoryBridgeProjectionLines(record);
    expect(lines).toHaveLength(9);
    expect(lines[0]).toContain('n=7 cited=37 present=31 missing=6 recall=0.8378 bridged=4 projectedRecall=0.9459');
    expect(lines[1]).toContain('multihop n=3 rowsWithMissing=2');
    expect(lines[1]).toContain('rowsCompleted=1->2');
    expect(lines[2]).toContain('cat1 n=3 cited=12 present=8 missing=4 recall=0.6667 bridged=3 projectedRecall=0.9167');
    expect(lines[7]).toContain('cost extraChars=660 extraTokensUpperBound=660');
    expect(lines[8]).toContain('bridgeNotPromoted=false replicationVerified=false');
  });

  it('records below-floor recovery, exceeded cost and drifted counts', () => {
    const weak = buildMemoryBridgeProjection(
      gateInput({
        rows: [
          row('a', 1, {
            cited: 100,
            present: 99,
            missing: 1,
            bridgeTurns: 1,
            bridged: 0,
            extraChars: 12_000_000,
          }),
          row('b', 5, { adversarial: false }),
        ],
      }),
      SHA,
    );
    expect(weak.verdicts.bridgeRecoversSomeCitations).toBe(false);
    expect(weak.verdicts.recoveredShareBelowFloor).toBe(true);
    expect(weak.verdicts.zeroOverlapRecoveryBelowFloor).toBe(true);
    expect(weak.verdicts.projectedRecallGainBelowFloor).toBe(true);
    expect(weak.verdicts.bridgeRaisesOverallRecall).toBe(false);
    expect(weak.verdicts.costExceedsCeiling).toBe(true);
    expect(weak.verdicts.bridgeNotPromoted).toBe(true);
    expect(weak.verdicts.everyRowLabelled).toBe(false);
    expect(weak.verdicts.replicationVerified).toBe(false);

    const drifted = buildMemoryBridgeProjection(
      gateInput({ rows: [row('x', 1, { cited: 5, present: 1, missing: 1 })] }),
      SHA,
    );
    expect(drifted.verdicts.countsConsistent).toBe(false);
    expect(drifted.readings.citations.missing).toBe(4);

    const bounded = buildMemoryBridgeProjection(
      gateInput({ rows: [row('x', 1, { bridgeTurns: 3 })] }),
      SHA,
    );
    expect(bounded.verdicts.countsConsistent).toBe(false);
    expect(bounded.verdicts.bridgeTurnsBounded).toBe(false);

    const zeroCited = buildMemoryBridgeProjection(
      gateInput({
        rows: [
          row('z1', 1, { cited: 0, present: 0 }),
          row('z2', 2, { cited: 0, present: 0 }),
          row('z3', 3, { cited: 0, present: 0 }),
          row('z4', 4, { cited: 0, present: 0 }),
          row('z5', 5, { cited: 0, present: 0 }),
        ],
      }),
      SHA,
    );
    expect(zeroCited.readings.citations.recall).toBe(0);
    expect(zeroCited.readings.citations.projectedRecall).toBe(0);
    expect(zeroCited.readings.categories[0]!.recall).toBe(0);
    expect(zeroCited.readings.multihop.recall).toBe(0);
    expect(zeroCited.readings.multihop.projectedRecall).toBe(0);
    expect(zeroCited.readings.multihop.zeroOverlapRecoveredShare).toBe(0);
    expect(zeroCited.readings.multihop.namedSpeakerRecoveredShare).toBe(0);

    const noMultihop = buildMemoryBridgeProjection(gateInput({ rows: [row('k', 2)] }), SHA);
    expect(noMultihop.readings.multihop.n).toBe(0);
    expect(noMultihop.readings.multihop.recall).toBe(0);
    expect(noMultihop.readings.multihop.projectedRecall).toBe(0);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildMemoryBridgeProjection(gateInput(), SHA);
    expect(() => validateBridgeProjectionInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkMemoryBridgeProjection(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkMemoryBridgeProjection({ ...record, metric: 'drifted' } as MemoryBridgeProjectionRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() => checkMemoryBridgeProjection(null as unknown as MemoryBridgeProjectionRecord, gateInput(), SHA)).toThrow(
      /schema mismatch/,
    );
    expect(() => validateBridgeProjectionInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA)).toThrow(
      /source.sha256/,
    );
    expect(() => validateBridgeProjectionInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateBridgeProjectionInput(gateInput({ config: null as unknown as BridgeProjectionInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateBridgeProjectionInput(gateInput({ config: { ...BRIDGE_CONFIG, splitTasks: 9 } }), SHA),
    ).toThrow(/config does not match/);
    expect(() =>
      validateBridgeProjectionInput(gateInput({ config: { ...BRIDGE_CONFIG, arm: '' } }), SHA),
    ).toThrow(/config does not match/);
    expect(() =>
      validateBridgeProjectionInput(gateInput({ config: { ...BRIDGE_CONFIG, minProjectedRecallGain: 0.5 } }), SHA),
    ).toThrow(/config does not match/);
    expect(() => validateBridgeProjectionInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateBridgeProjectionInput(
        gateInput({ sources: [{ ...gateInput().sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateBridgeProjectionInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateBridgeProjectionInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [null as unknown as BridgeProjectionRow] }), SHA)).toThrow(
      /row must be/,
    );
    const badRow = (patch: Record<string, unknown>) => ({ ...gateRows()[0]!, ...patch }) as unknown as BridgeProjectionRow;
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(/category/);
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(
      /booleans/,
    );
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [badRow({ extraChars: -1 })] }), SHA)).toThrow(
      /extraChars/,
    );
    expect(() =>
      validateBridgeProjectionInput(gateInput({ rows: [badRow({ cited: 2, present: 1, missing: 1, bridged: 2 })] }), SHA),
    ).toThrow(/bridged exceeds missing/);
    expect(() =>
      validateBridgeProjectionInput(
        gateInput({
          rows: [
            badRow({
              cited: 2,
              present: 1,
              missing: 1,
              bridged: 0,
              bridgeTurns: 0,
              zeroOverlapMissing: 2,
              zeroOverlapBridged: 0,
              namedSpeakerMissing: 0,
              namedSpeakerBridged: 0,
            }),
          ],
        }),
        SHA,
      ),
    ).toThrow(/zeroOverlapMissing exceeds missing/);
    expect(() =>
      validateBridgeProjectionInput(
        gateInput({
          rows: [
            badRow({
              cited: 3,
              present: 1,
              missing: 2,
              bridged: 1,
              bridgeTurns: 1,
              zeroOverlapMissing: 2,
              zeroOverlapBridged: 2,
            }),
          ],
        }),
        SHA,
      ),
    ).toThrow(/zeroOverlapBridged exceeds/);
    expect(() =>
      validateBridgeProjectionInput(
        gateInput({ rows: [badRow({ cited: 3, present: 1, missing: 2, namedSpeakerMissing: 3 })] }),
        SHA,
      ),
    ).toThrow(/namedSpeakerMissing exceeds missing/);
    expect(() =>
      validateBridgeProjectionInput(
        gateInput({
          rows: [
            badRow({
              cited: 3,
              present: 1,
              missing: 2,
              bridged: 1,
              bridgeTurns: 1,
              namedSpeakerMissing: 2,
              namedSpeakerBridged: 2,
            }),
          ],
        }),
        SHA,
      ),
    ).toThrow(/namedSpeakerBridged exceeds/);
    expect(() =>
      validateBridgeProjectionInput(gateInput({ rows: [badRow({ cited: 3, present: 1, missing: 2, bridged: 1, bridgeTurns: 0 })] }), SHA),
    ).toThrow(/bridgeTurns is inconsistent/);
    const first = gateRows()[0]!;
    expect(() => validateBridgeProjectionInput(gateInput({ rows: [first, first] }), SHA)).toThrow(/duplicate row/);
  });
});

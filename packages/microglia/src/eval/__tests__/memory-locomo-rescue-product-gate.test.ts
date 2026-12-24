import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  RESCUE_PRODUCT_CATEGORIES,
  RESCUE_PRODUCT_CONFIG,
  RESCUE_PRODUCT_CONFIG_DIGEST,
  RESCUE_PRODUCT_LIMITATIONS,
  RESCUE_PRODUCT_METRIC,
  RESCUE_PRODUCT_SCHEMA,
  RESCUE_OUTCOMES,
  buildRescueProductGate,
  checkRescueProductGate,
  rescueProductLines,
  rescueProductSha256,
  validateRescueProductInput,
  type MemoryRescueProductRecord,
  type RescueProductInput,
  type RescueProductRow,
} from '../memory-locomo-rescue-product-gate.js';

const SHA = 'a'.repeat(64);

function row(
  id: string,
  category: RescueProductRow['category'],
  adversarial: boolean,
  baseCorrect: boolean,
  citationMissing: boolean,
  rescue: RescueProductRow['rescue'],
): RescueProductRow {
  return { id, category, adversarial, baseCorrect, citationMissing, rescue };
}

function gateRows(): readonly RescueProductRow[] {
  return [
    row('r1', 1, false, true, false, 'outside'),
    row('r2', 2, false, false, false, 'released'),
    row('r3', 4, false, true, true, 'abstained'),
    row('r4', 5, true, false, true, 'abstained'),
    row('r5', 5, true, false, false, 'abstained'),
    row('r6', 5, true, true, false, 'outside'),
    row('r7', 1, false, false, true, 'outside'),
    row('r8', 5, true, true, true, 'released'),
    row('r9', 5, true, false, false, 'released'),
  ];
}

function gateInput(overrides: Partial<RescueProductInput> = {}): RescueProductInput {
  return {
    schema: RESCUE_PRODUCT_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-rescue-product-gate.json', sha256: SHA },
    config: { ...RESCUE_PRODUCT_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-locomo-premise-gate-r399.json',
        recordSha256: SHA,
        fixture: 'eval/fixtures/memory-locomo-premise-gate.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-rescue-product-gate -- --derive',
      },
    ],
    rows: gateRows(),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-rescue-product module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(RESCUE_PRODUCT_SCHEMA).toBe('microglia.memory-locomo-rescue-product/1');
    expect(RESCUE_PRODUCT_METRIC).toBe('memory-locomo-rescue-product@error-budget/1');
    expect(RESCUE_PRODUCT_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(RESCUE_OUTCOMES).toEqual(['outside', 'released', 'abstained']);
    expect(RESCUE_PRODUCT_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      baseCorrect: 1047,
      parentCheckFlagged: 667,
      rescueRows: 575,
      baseRecordCny: 9.8863,
      parentCheckCny: 0.1591,
      rescueCny: 0.1224,
      sotaReferenceAccuracy: 0.947,
    });
    expect(RESCUE_PRODUCT_LIMITATIONS).toHaveLength(4);
    expect(RESCUE_PRODUCT_CONFIG_DIGEST).toBe(
      createHash('sha256').update(JSON.stringify(RESCUE_PRODUCT_CONFIG)).digest('hex'),
    );
    expect(rescueProductSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('projects the rescue policy readings, strata, error budgets and cost', () => {
    const record = buildRescueProductGate(gateInput(), SHA);
    expect(record.metric).toBe(RESCUE_PRODUCT_METRIC);
    expect(record.config).toEqual(RESCUE_PRODUCT_CONFIG);
    expect(record.limitations).toEqual(RESCUE_PRODUCT_LIMITATIONS);
    expect(record.readings).toEqual({
      n: 9,
      baseCorrect: 4,
      baseAccuracy: 0.4444,
      finalCorrect: 5,
      finalAccuracy: 0.5556,
      deltaCorrect: 1,
      deltaPp: 11.12,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 39.14,
      strata: [
        { adversarial: false, citationMissing: false, n: 2, baseCorrect: 1, baseErrors: 1, finalCorrect: 1, finalErrors: 1 },
        { adversarial: false, citationMissing: true, n: 2, baseCorrect: 1, baseErrors: 1, finalCorrect: 0, finalErrors: 2 },
        { adversarial: true, citationMissing: false, n: 3, baseCorrect: 1, baseErrors: 2, finalCorrect: 2, finalErrors: 1 },
        { adversarial: true, citationMissing: true, n: 2, baseCorrect: 1, baseErrors: 1, finalCorrect: 2, finalErrors: 0 },
      ],
      baseErrorBudget: {
        adversarialErrors: 3,
        answerableCompleteErrors: 1,
        answerableMissingErrors: 1,
        totalErrors: 5,
      },
      finalErrorBudget: {
        adversarialErrors: 1,
        answerableCompleteErrors: 1,
        answerableMissingErrors: 2,
        totalErrors: 4,
      },
      rescuePolicy: {
        released: 3,
        abstained: 3,
        adversarialGains: 2,
        answerableLosses: 1,
        deltaCorrect: 1,
        precision: 0.6667,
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
      rowsAligned: false,
      baseMatchesRecordedScore: false,
      rescueRowsMatchParentCheck: false,
      finalMatchesRecordedRescueSplit: false,
      rescuePolicyPositive: true,
      rescuePrecisionAboveHalf: true,
      readingErrorsExceedMissingErrors: false,
      adversarialErrorsBelowBase: true,
      gapToSotaAboveThirtyPoints: true,
      replicationVerified: false,
    });
    const lines = rescueProductLines(record);
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('n=9 baseCorrect=4 baseAccuracy=0.4444 finalCorrect=5 finalAccuracy=0.5556 deltaCorrect=1 deltaPp=11.1200');
    expect(lines[1]).toContain('stratum adversarial=false citationMissing=false n=2');
    expect(lines[5]).toContain('baseErrors adversarial=3 answerableComplete=1 answerableMissing=1 total=5');
    expect(lines[6]).toContain('finalErrors adversarial=1 answerableComplete=1 answerableMissing=2 total=4');
    expect(lines[7]).toContain('rescuePolicy released=3 abstained=3 adversarialGains=2 answerableLosses=1 deltaCorrect=1 precision=0.6667');
    expect(lines[8]).toContain('layeredTotalCny=10.1678 incrementalReadCny=0.2815');
    expect(lines[9]).toContain('finalMatchesRecordedRescueSplit=false');
    expect(lines[9]).toContain('replicationVerified=false');
  });

  it('handles rows outside any rescue and an all-outside policy', () => {
    const outside = gateRows().map((entry) => ({ ...entry, rescue: 'outside' as const }));
    const record = buildRescueProductGate(gateInput({ rows: outside }), SHA);
    expect(record.readings.rescuePolicy).toEqual({
      released: 0,
      abstained: 0,
      adversarialGains: 0,
      answerableLosses: 0,
      deltaCorrect: 0,
      precision: 0,
    });
    expect(record.verdicts.rescuePolicyPositive).toBe(false);
    expect(record.verdicts.rescuePrecisionAboveHalf).toBe(false);
    expect(record.verdicts.rescueRowsMatchParentCheck).toBe(false);
  });

  it('flags misaligned adversarial/category rows and long gaps that exceed thresholds', () => {
    const misaligned = gateRows().map((entry, index) =>
      index === 0 ? { ...entry, adversarial: true } : entry,
    );
    const record = buildRescueProductGate(gateInput({ rows: misaligned, metric: 'custom/1' }), SHA);
    expect(record.metric).toBe('custom/1');
    expect(record.verdicts.rowsAligned).toBe(false);
    const wide = buildRescueProductGate(
      gateInput({
        rows: gateRows().map((entry) => ({ ...entry, baseCorrect: false, rescue: 'outside' as const })),
      }),
      SHA,
    );
    expect(wide.verdicts.gapToSotaAboveThirtyPoints).toBe(true);
    expect(wide.verdicts.rescuePolicyPositive).toBe(false);
    expect(wide.verdicts.adversarialErrorsBelowBase).toBe(false);
  });

  it('validates inputs and recomputes byte for byte', () => {
    const record = buildRescueProductGate(gateInput(), SHA);
    expect(() => validateRescueProductInput(gateInput(), SHA)).not.toThrow();
    expect(() => checkRescueProductGate(record, gateInput(), SHA)).not.toThrow();
    expect(() =>
      checkRescueProductGate({ ...record, metric: 'drifted' } as MemoryRescueProductRecord, gateInput(), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkRescueProductGate(null as unknown as MemoryRescueProductRecord, gateInput(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkRescueProductGate({ schema: 'other' } as unknown as MemoryRescueProductRecord, gateInput(), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validateRescueProductInput(gateInput({ schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateRescueProductInput(gateInput({ source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateRescueProductInput(gateInput({ config: null as unknown as RescueProductInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateRescueProductInput(gateInput({ config: { ...RESCUE_PRODUCT_CONFIG, splitTasks: 3 } }), SHA),
    ).toThrow(/config does not match/);
    expect(() => validateRescueProductInput(gateInput({ sources: [] }), SHA)).toThrow(/at least one source/);
    const baseSource = gateInput().sources[0]!;
    for (const patch of [
      { record: 4 as unknown as string },
      { recordSha256: 'bad' },
      { fixture: 4 as unknown as string },
      { fixtureSha256: 'bad' },
      { derivedBy: 4 as unknown as string },
    ]) {
      expect(() =>
        validateRescueProductInput(
          gateInput({ sources: [{ ...baseSource, ...patch } as RescueProductInput['sources'][number]] }),
          SHA,
        ),
      ).toThrow(/source digest or path/);
    }
    expect(() => validateRescueProductInput(gateInput({ rows: [] }), SHA)).toThrow(/non-empty/);
    expect(() => validateRescueProductInput(gateInput({ reference: [] }), SHA)).toThrow(/reference/);
    expect(() =>
      validateRescueProductInput(gateInput({ reference: [1 as unknown as string] }), SHA),
    ).toThrow(/reference/);
    expect(() => validateRescueProductInput(gateInput({ notes: [1 as unknown as string] }), SHA)).toThrow(/notes/);
    expect(() =>
      validateRescueProductInput(gateInput({ rows: [null as unknown as RescueProductRow] }), SHA),
    ).toThrow(/row must be/);
    expect(() => validateRescueProductInput(gateInput({ rows: [gateRows()[0]!, gateRows()[0]!] }), SHA)).toThrow(
      /duplicate row/,
    );
    const badRow = (patch: Record<string, unknown>) =>
      ({ ...gateRows()[0]!, ...patch }) as unknown as RescueProductRow;
    expect(() => validateRescueProductInput(gateInput({ rows: [badRow({ id: '' })] }), SHA)).toThrow(/row.id/);
    expect(() => validateRescueProductInput(gateInput({ rows: [badRow({ category: 9 })] }), SHA)).toThrow(
      /category/,
    );
    expect(() => validateRescueProductInput(gateInput({ rows: [badRow({ adversarial: 'yes' })] }), SHA)).toThrow(
      /adversarial/,
    );
    expect(() => validateRescueProductInput(gateInput({ rows: [badRow({ baseCorrect: 'yes' })] }), SHA)).toThrow(
      /baseCorrect/,
    );
    expect(() =>
      validateRescueProductInput(gateInput({ rows: [badRow({ citationMissing: 'yes' })] }), SHA),
    ).toThrow(/citationMissing/);
    expect(() => validateRescueProductInput(gateInput({ rows: [badRow({ rescue: 'stuck' })] }), SHA)).toThrow(
      /rescue must be/,
    );
  });
});

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  RESCUE_DISPATCH_CONFIG,
  RESCUE_DISPATCH_LIMITATIONS,
  RESCUE_DISPATCH_METRIC,
  RESCUE_DISPATCH_SCHEMA,
  buildRescueDispatchGate,
  checkRescueDispatchGate,
  rescueDispatchLines,
  rescueDispatchSha256,
  validateRescueDispatchInput,
  type MemoryRescueDispatchRecord,
  type RescueDispatchInput,
  type RescueDispatchRow,
} from '../memory-locomo-rescue-dispatch-gate.js';

const SHA = 'a'.repeat(64);

function row(id: string, overrides: Partial<RescueDispatchRow> = {}): RescueDispatchRow {
  return {
    id,
    category: 1,
    adversarial: false,
    baseCorrect: false,
    citationMissing: false,
    flagged: false,
    checkLabel: null,
    rescueLabel: null,
    expectedOutcome: 'outside',
    ...overrides,
  };
}

function inputOf(rows: readonly RescueDispatchRow[], overrides: Partial<RescueDispatchInput> = {}): RescueDispatchInput {
  return {
    schema: RESCUE_DISPATCH_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-rescue-dispatch-gate.json', sha256: SHA },
    config: { ...RESCUE_DISPATCH_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-locomo-premise-gate-r399.json',
        recordSha256: SHA,
        fixture: 'eval/fixtures/memory-locomo-premise-gate.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-rescue-dispatch-gate -- --derive',
      },
    ],
    rows,
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

describe('memory-locomo-rescue-dispatch-gate module', () => {
  it('declares schema, metric, config and limitations', () => {
    expect(RESCUE_DISPATCH_SCHEMA).toBe('microglia.memory-locomo-rescue-dispatch-gate/1');
    expect(RESCUE_DISPATCH_METRIC).toBe('memory-locomo-rescue-dispatch@staged-policy/1');
    expect(RESCUE_DISPATCH_CONFIG).toEqual({
      lane: 'locomo10',
      arm: 'cortex-notes-window-stem-concise-time',
      splitTasks: 1986,
      baseCorrect: 1047,
      flaggedTasks: 667,
      checkSupported: 92,
      checkUnsupported: 575,
      rescueRows: 575,
      released: 145,
      abstained: 430,
      finalCorrect: 1208,
      sotaReferenceAccuracy: 0.947,
      baseRecordCny: 9.8863,
      parentCheckCny: 0.1591,
      rescueCny: 0.1224,
    });
    expect(RESCUE_DISPATCH_LIMITATIONS).toHaveLength(4);
    expect(rescueDispatchSha256('bytes')).toBe(createHash('sha256').update('bytes').digest('hex'));
  });

  it('counts every stage label and outcome and prices a zero-net-gain split safely', () => {
    const rows: RescueDispatchRow[] = [
      row('r1', { category: 2, baseCorrect: true, flagged: true, checkLabel: 'supported' }),
      row('r2', {
        category: 3,
        baseCorrect: true,
        flagged: true,
        checkLabel: 'unsupported',
        rescueLabel: 'supported',
        expectedOutcome: 'released',
      }),
      row('r3', {
        category: 5,
        adversarial: true,
        flagged: true,
        checkLabel: 'unsupported',
        rescueLabel: 'unsupported',
        expectedOutcome: 'abstained',
      }),
      row('r4', { citationMissing: true, flagged: true, checkLabel: 'unparsed' }),
      row('r5', {
        baseCorrect: true,
        flagged: true,
        checkLabel: 'unsupported',
        rescueLabel: 'unparsed',
        expectedOutcome: 'abstained',
      }),
      row('r6', { category: 5, adversarial: true, citationMissing: true }),
    ];
    const record = buildRescueDispatchGate(inputOf(rows, { metric: 'custom-metric' }), SHA);
    expect(record.metric).toBe('custom-metric');
    expect(record.readings).toEqual({
      n: 6,
      baseCorrect: 3,
      baseAccuracy: 0.5,
      finalCorrect: 3,
      finalAccuracy: 0.5,
      deltaCorrect: 0,
      deltaPp: 0,
      sotaReferenceAccuracy: 0.947,
      gapToSotaPp: 44.7,
      stages: {
        flagged: 5,
        checkCalls: 5,
        checkSupported: 1,
        checkUnsupported: 3,
        checkUnparsed: 1,
        rescueCalls: 3,
        rescueSupported: 1,
        rescueUnsupported: 1,
        rescueUnparsed: 1,
        released: 1,
        abstained: 2,
      },
      remainingErrors: {
        adversarialErrors: 1,
        answerableCompleteErrors: 1,
        answerableMissingErrors: 1,
        totalErrors: 3,
      },
      cost: {
        baseRecordCny: 9.8863,
        parentCheckCny: 0.1591,
        rescueCny: 0.1224,
        stagedTotalCny: 10.1678,
        incrementalReadCny: 0.2815,
        incrementalCnyPerCorrect: 0,
      },
    });
    expect(record.verdicts).toEqual({
      rowsAligned: false,
      baseMatchesRecordedScore: false,
      flaggedMatchesPremiseGate: false,
      checkRowCountsMatchParentProbe: false,
      rescueRowCountsMatchParentProbe: false,
      onlyUnsupportedInitiatesRescue: true,
      outcomesMatchProductGate: true,
      finalMatchesRecordedRescueSplit: false,
      stagedPolicyPositive: false,
      gapToSotaAboveThirtyPoints: true,
      replicationVerified: false,
    });
    const lines = rescueDispatchLines(record);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('n=6 baseCorrect=3 baseAccuracy=0.5000 finalCorrect=3 finalAccuracy=0.5000');
    expect(lines[1]).toContain('flagged=5 checkCalls=5 checkSupported=1 checkUnsupported=3 checkUnparsed=1');
    expect(lines[1]).toContain('rescueCalls=3 rescueSupported=1 rescueUnsupported=1 rescueUnparsed=1 released=1 abstained=2');
    expect(lines[2]).toContain('adversarial=1 answerableComplete=1 answerableMissing=1 total=3');
    expect(lines[3]).toContain('stagedTotalCny=10.1678 incrementalReadCny=0.2815 incrementalCnyPerCorrect=0.0000');
    expect(lines[4]).toContain('replicationVerified=false');
    expect(JSON.stringify(record)).toBe(
      JSON.stringify(buildRescueDispatchGate(inputOf(rows, { metric: 'custom-metric' }), SHA)),
    );
  });

  it('flags rows whose outcome or check/rescue order disagrees with the product policy', () => {
    const rows: RescueDispatchRow[] = [
      row('x1', {
        flagged: true,
        checkLabel: 'supported',
        rescueLabel: 'supported',
        expectedOutcome: 'released',
      }),
      row('x2', {
        flagged: true,
        checkLabel: 'unsupported',
        rescueLabel: null,
        expectedOutcome: 'outside',
      }),
      row('x3', { flagged: true, checkLabel: null, expectedOutcome: 'outside' }),
      row('x4', { flagged: false, checkLabel: 'supported', expectedOutcome: 'outside' }),
    ];
    const record = buildRescueDispatchGate(inputOf(rows), SHA);
    expect(record.verdicts.outcomesMatchProductGate).toBe(false);
    expect(record.verdicts.onlyUnsupportedInitiatesRescue).toBe(false);
  });

  it('validates every input shape and recomputes byte for byte', () => {
    const rows = [row('r1', { baseCorrect: true })];
    const record = buildRescueDispatchGate(inputOf(rows), SHA);
    expect(() => validateRescueDispatchInput(inputOf(rows), SHA)).not.toThrow();
    expect(() => checkRescueDispatchGate(record, inputOf(rows), SHA)).not.toThrow();
    expect(() =>
      checkRescueDispatchGate({ ...record, metric: 'drifted' } as MemoryRescueDispatchRecord, inputOf(rows), SHA),
    ).toThrow(/does not recompute/);
    expect(() =>
      checkRescueDispatchGate(null as unknown as MemoryRescueDispatchRecord, inputOf(rows), SHA),
    ).toThrow(/schema mismatch/);
    expect(() => validateRescueDispatchInput(inputOf(rows, { schema: 'other' }), SHA)).toThrow(/schema must be/);
    expect(() =>
      validateRescueDispatchInput(inputOf(rows, { source: { path: 'x', sha256: 'b'.repeat(64) } }), SHA),
    ).toThrow(/source.sha256/);
    expect(() =>
      validateRescueDispatchInput(inputOf(rows, { config: null as unknown as RescueDispatchInput['config'] }), SHA),
    ).toThrow(/config must be/);
    expect(() =>
      validateRescueDispatchInput(inputOf(rows, { config: { ...RESCUE_DISPATCH_CONFIG, flaggedTasks: 3 } }), SHA),
    ).toThrow(/config.flaggedTasks/);
    expect(() => validateRescueDispatchInput(inputOf(rows, { sources: [] }), SHA)).toThrow(/at least one source/);
    expect(() =>
      validateRescueDispatchInput(
        inputOf(rows, { sources: [{ ...inputOf(rows).sources[0]!, record: 4 as unknown as string }] }),
        SHA,
      ),
    ).toThrow(/source digest or path/);
    expect(() => validateRescueDispatchInput(inputOf(rows, { rows: [] }), SHA)).toThrow(/non-empty/);
    const first = row('dup');
    expect(() => validateRescueDispatchInput(inputOf([first, first]), SHA)).toThrow(/duplicate row: dup/);
    expect(() =>
      validateRescueDispatchInput(inputOf([null as unknown as RescueDispatchRow]), SHA),
    ).toThrow(/row must be/);
    const bad = (patch: Record<string, unknown>) => ({ ...rows[0]!, ...patch }) as unknown as RescueDispatchRow;
    expect(() => validateRescueDispatchInput(inputOf([bad({ id: '' })]), SHA)).toThrow(/row.id/);
    expect(() => validateRescueDispatchInput(inputOf([bad({ category: 9 })]), SHA)).toThrow(/category/);
    for (const field of ['adversarial', 'baseCorrect', 'citationMissing', 'flagged'] as const) {
      expect(() => validateRescueDispatchInput(inputOf([bad({ [field]: 'yes' })]), SHA)).toThrow(
        new RegExp(`\\.${field} must be boolean`),
      );
    }
    expect(() => validateRescueDispatchInput(inputOf([bad({ checkLabel: 'maybe' })]), SHA)).toThrow(
      /checkLabel must be null or a premise-rescue label/,
    );
    expect(() => validateRescueDispatchInput(inputOf([bad({ rescueLabel: 'maybe' })]), SHA)).toThrow(
      /rescueLabel must be null or a premise-rescue label/,
    );
    expect(() => validateRescueDispatchInput(inputOf([bad({ expectedOutcome: 'done' })]), SHA)).toThrow(
      /expectedOutcome must be outside, released or abstained/,
    );
    expect(() => validateRescueDispatchInput(inputOf(rows, { reference: [] }), SHA)).toThrow(/reference/);
    expect(() => validateRescueDispatchInput(inputOf(rows, { notes: [1 as unknown as string] }), SHA)).toThrow(
      /notes/,
    );
  });
});

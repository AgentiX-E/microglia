import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  READ_PROMOTION_BANDS,
  READ_PROMOTION_CATEGORIES,
  READ_PROMOTION_CONFIG,
  READ_PROMOTION_DECISIONS,
  READ_PROMOTION_LABELS,
  READ_PROMOTION_LIMITATIONS,
  READ_PROMOTION_METRIC,
  READ_PROMOTION_OUTCOMES,
  READ_PROMOTION_SCHEMA,
  buildReadPromotionGate,
  checkReadPromotionGate,
  exactMcNemarP,
  readPromotionGateLines,
  readPromotionSha256,
  validateReadPromotionInput,
  type MemoryReadPromotionRecord,
  type ReadPromotionInput,
  type ReadPromotionRow,
} from '../memory-locomo-read-policy-promotion-gate.js';

const FIXTURE_PATH = resolve(__dirname, '../../../../../eval/fixtures/memory-locomo-read-policy-promotion-gate.json');
const SHA = 'a'.repeat(64);

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fixtureText(): string {
  return readFileSync(FIXTURE_PATH, 'utf8');
}

function fixtureInput(): ReadPromotionInput {
  const text = fixtureText();
  const parsed = JSON.parse(text) as Omit<ReadPromotionInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/memory-locomo-read-policy-promotion-gate.json', sha256: sha256(text) },
  };
}

function cloneInput(): ReadPromotionInput {
  return JSON.parse(JSON.stringify(fixtureInput())) as ReadPromotionInput;
}

function baseRow(id: string, patch: Partial<ReadPromotionRow> = {}): ReadPromotionRow {
  return {
    id,
    category: 1,
    adversarial: false,
    baseCorrect: true,
    finalCorrect: true,
    flagged: false,
    checkLabel: null,
    rescueLabel: null,
    outcome: 'outside',
    answerBand: 'off_peak',
    answerPromptTokens: 0,
    answerCachedTokens: 0,
    answerCompletionTokens: 0,
    answerCalls: 1,
    policyPeakPromptTokens: 0,
    policyPeakCachedTokens: 0,
    policyPeakCompletionTokens: 0,
    policyPeakCalls: 0,
    policyOffPeakPromptTokens: 0,
    policyOffPeakCachedTokens: 0,
    policyOffPeakCompletionTokens: 0,
    policyOffPeakCalls: 0,
    ...patch,
  };
}

function paddedRows(rows: readonly ReadPromotionRow[]): ReadPromotionRow[] {
  const padded = [...rows];
  for (let index = padded.length; index < READ_PROMOTION_CONFIG.splitTasks; index += 1) {
    const category = READ_PROMOTION_CATEGORIES[index % 5]!;
    padded.push(baseRow(`pad-${String(index)}`, { category, adversarial: category === 5 }));
  }
  return padded;
}

function syntheticInput(rows: readonly ReadPromotionRow[], overrides: Partial<ReadPromotionInput> = {}): ReadPromotionInput {
  return {
    schema: READ_PROMOTION_SCHEMA,
    source: { path: 'eval/fixtures/memory-locomo-read-policy-promotion-gate.json', sha256: SHA },
    config: { ...READ_PROMOTION_CONFIG },
    sources: [
      {
        record: 'eval/results/poc-memory-lane-full-locomo-staged-r418.json',
        recordSha256: SHA,
        fixture: 'locomo-full.json',
        fixtureSha256: SHA,
        derivedBy: 'pnpm eval:memory-locomo-read-policy-promotion-gate -- --derive',
      },
    ],
    rows: paddedRows(rows),
    reference: ['reference'],
    notes: ['note'],
    ...overrides,
  };
}

function flaggedRow(id: string, patch: Partial<ReadPromotionRow> = {}): ReadPromotionRow {
  return baseRow(id, {
    flagged: true,
    checkLabel: 'unsupported',
    rescueLabel: 'unsupported',
    outcome: 'abstained',
    finalCorrect: false,
    baseCorrect: true,
    policyOffPeakPromptTokens: 10,
    policyOffPeakCompletionTokens: 2,
    policyOffPeakCalls: 2,
    ...patch,
  });
}

describe('memory-locomo-read-policy-promotion module', () => {
  it('declares schema, metric, config, constants and limitations', () => {
    expect(READ_PROMOTION_SCHEMA).toBe('microglia.memory-locomo-read-policy-promotion-gate/1');
    expect(READ_PROMOTION_METRIC).toBe('memory-locomo-read-policy@promotion-decision/1');
    expect(READ_PROMOTION_CATEGORIES).toEqual([1, 2, 3, 4, 5]);
    expect(READ_PROMOTION_OUTCOMES).toEqual(['outside', 'released', 'abstained']);
    expect(READ_PROMOTION_LABELS).toEqual(['supported', 'unsupported', 'unparsed']);
    expect(READ_PROMOTION_BANDS).toEqual(['peak', 'off_peak']);
    expect(READ_PROMOTION_DECISIONS).toEqual(['promote', 'conditional', 'hold']);
    expect(READ_PROMOTION_CONFIG.expectedDecision).toBe('conditional');
    expect(READ_PROMOTION_CONFIG.expectedFailedCriteria).toEqual(['perCategoryNetNonNegative']);
    expect(READ_PROMOTION_LIMITATIONS).toHaveLength(4);
    expect(readPromotionSha256('bytes')).toBe(sha256('bytes'));
  });

  it('computes the exact two-sided McNemar p value', () => {
    expect(exactMcNemarP(0, 0)).toBe(1);
    expect(exactMcNemarP(5, 5)).toBe(1);
    expect(exactMcNemarP(10, 2)).toBeCloseTo(0.03857421875, 6);
    const real = exactMcNemarP(251, 87);
    expect(real).toBeLessThan(1e-15);
    expect(real).toBe(1.405684e-19);
  });

  it('holds when every criterion fails on an all-correct zero-token split', () => {
    const rows: ReadPromotionRow[] = [];
    for (let index = 0; index < READ_PROMOTION_CONFIG.splitTasks; index += 1) {
      const category = READ_PROMOTION_CATEGORIES[index % 5]!;
      rows.push(baseRow(`flat-${String(index)}`, { category, adversarial: category === 5 }));
    }
    const record = buildReadPromotionGate(syntheticInput(rows), SHA);
    expect(record.metric).toBe(READ_PROMOTION_METRIC);
    expect(record.readings.n).toBe(1986);
    expect(record.readings.baseCorrect).toBe(1986);
    expect(record.readings.finalCorrect).toBe(1986);
    expect(record.readings.netGain).toBe(0);
    expect(record.readings.mcnemarP).toBe(1);
    expect(record.readings.flagged).toBe(0);
    expect(record.readings.unparsedRate).toBe(0);
    expect(record.readings.categories).toHaveLength(5);
    expect(record.readings.categories[0]!.lossShareOfBaseCorrect).toBe(0);
    expect(record.readings.cost.totalUsd).toBe(0);
    expect(record.readings.cost.policyCnyPerNetCorrect).toBeNull();
    expect(record.readings.cost.policyShareOfTotal).toBe(0);
    expect(record.readings.cost.policyPeakShare).toBe(0);
    expect(record.readings.decision).toBe('hold');
    expect(record.readings.failedCriteria).toEqual([
      'mcnemarSignificant',
      'netGainAtLeastTarget',
      'gainsExceedLosses',
      'costMatchesRecorded',
      'costEfficient',
    ]);
    expect(record.verdicts.decisionMatchesRegistered).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
    const lines = readPromotionGateLines(record);
    expect(lines).toHaveLength(7);
    expect(lines[4]).toContain('policyPerNetCorrect=n/a');
  });

  it('holds with a null per-net cost when abstention loses more answers than it recovers', () => {
    const rows: ReadPromotionRow[] = [];
    for (let index = 0; index < 1986; index += 1) {
      const category = READ_PROMOTION_CATEGORIES[index % 5]!;
      if (category === 5) {
        rows.push(
          flaggedRow(`adv-${String(index)}`, {
            category: 5,
            adversarial: true,
            baseCorrect: false,
            finalCorrect: true,
            answerBand: 'peak',
            answerPromptTokens: 100,
            answerCachedTokens: 50,
            answerCompletionTokens: 5,
            policyPeakPromptTokens: 10,
            policyPeakCompletionTokens: 1,
            policyPeakCalls: 2,
            policyOffPeakPromptTokens: 0,
            policyOffPeakCompletionTokens: 0,
            policyOffPeakCalls: 0,
          }),
        );
      } else {
        rows.push(
          flaggedRow(`ans-${String(index)}`, {
            category,
            baseCorrect: true,
            finalCorrect: false,
            answerBand: 'off_peak',
            answerPromptTokens: 100,
            answerCachedTokens: 20,
            answerCompletionTokens: 5,
          }),
        );
      }
    }
    const record = buildReadPromotionGate(syntheticInput(rows), SHA);
    expect(record.readings.finalCorrect).toBeLessThan(record.readings.baseCorrect);
    expect(record.readings.netGain).toBeLessThan(0);
    expect(record.readings.cost.policyCnyPerNetCorrect).toBeNull();
    expect(record.readings.cost.policyPeakShare).toBe(0.1999);
    expect(record.readings.decision).toBe('hold');
  });

  it('promotes when every criterion including the per-category net guard holds', () => {
    const input = cloneInput();
    const mutated = input.rows.map((row) =>
      row.category !== 5 && row.outcome === 'abstained' && row.baseCorrect
        ? { ...row, rescueLabel: 'supported' as const, outcome: 'released' as const, finalCorrect: true }
        : row,
    );
    const record = buildReadPromotionGate({ ...input, rows: mutated }, input.source.sha256);
    expect(record.readings.finalCorrect).toBe(1282);
    expect(record.readings.paired.baseOnlyCorrect).toBe(0);
    expect(record.readings.released).toBe(231);
    expect(record.readings.abstained).toBe(347);
    expect(record.readings.answerableDelta).toBe(0);
    expect(record.readings.criteria.perCategoryNetNonNegative).toBe(true);
    expect(record.readings.criteria.answerableHarmBounded).toBe(true);
    expect(record.readings.decision).toBe('promote');
    expect(record.readings.failedCriteria).toEqual([]);
    expect(record.verdicts.perCategoryNetNonNegative).toBe(true);
    expect(record.verdicts.stageCountsMatchRecorded).toBe(false);
    expect(record.verdicts.decisionMatchesRegistered).toBe(false);
    expect(record.verdicts.replicationVerified).toBe(false);
  });

  it('recomputes the registered record and rejects a tampered copy', () => {
    const input = fixtureInput();
    const text = fixtureText();
    const record = buildReadPromotionGate(input, sha256(text));
    expect(record.metric).toBe(READ_PROMOTION_METRIC);
    const custom = buildReadPromotionGate({ ...input, metric: 'custom-metric' }, sha256(text));
    expect(custom.metric).toBe('custom-metric');
    expect(record.readings.decision).toBe('conditional');
    expect(record.verdicts.replicationVerified).toBe(true);
    expect(() => checkReadPromotionGate(record, input, sha256(text))).not.toThrow();
    const tampered = JSON.parse(JSON.stringify(record)) as MemoryReadPromotionRecord;
    (tampered.readings as { baseCorrect: number }).baseCorrect += 1;
    expect(() => checkReadPromotionGate(tampered, input, sha256(text))).toThrow(/does not recompute/);
    const wrongSchema = { ...record, schema: 'other' } as unknown as MemoryReadPromotionRecord;
    expect(() => checkReadPromotionGate(wrongSchema, input, sha256(text))).toThrow(/schema mismatch/);
  });

  it('rejects every malformed input field', () => {
    const cases: ((input: ReadPromotionInput) => void)[] = [
      (input) => {
        (input as { schema: string }).schema = 'other';
      },
      (input) => {
        input.source.sha256 = 'b'.repeat(64);
      },
      (input) => {
        input.source.sha256 = 'not-a-sha';
      },
      (input) => {
        (input as unknown as { config: unknown }).config = null;
      },
      (input) => {
        (input.config as { arm: string }).arm = 'other';
      },
      (input) => {
        (input.config as { expectedFailedCriteria: unknown }).expectedFailedCriteria = 'x';
      },
      (input) => {
        (input.config as { expectedFailedCriteria: string[] }).expectedFailedCriteria = ['other'];
      },
      (input) => {
        (input as { sources: unknown }).sources = [];
      },
      (input) => {
        (input.sources as unknown[])[0] = null;
      },
      (input) => {
        (input.sources[0] as { record: string }).record = '';
      },
      (input) => {
        (input.sources[0] as { recordSha256: string }).recordSha256 = 'zz';
      },
      (input) => {
        (input.sources[0] as { fixture: string }).fixture = '';
      },
      (input) => {
        (input.sources[0] as { fixtureSha256: string }).fixtureSha256 = 'zz';
      },
      (input) => {
        (input.sources[0] as { derivedBy: string }).derivedBy = '';
      },
      (input) => {
        (input as { rows: unknown }).rows = null;
      },
      (input) => {
        input.rows = input.rows.slice(1);
      },
      (input) => {
        (input as { reference: unknown }).reference = [];
      },
      (input) => {
        (input as { reference: unknown }).reference = [''];
      },
      (input) => {
        (input as { notes: unknown }).notes = [];
      },
      (input) => {
        (input as { notes: unknown }).notes = [''];
      },
      (input) => {
        (input.rows[1] as { id: string }).id = input.rows[0]!.id;
      },
      (input) => {
        (input.rows as unknown[])[0] = null;
      },
      (input) => {
        (input.rows[0] as { id: string }).id = '';
      },
      (input) => {
        (input.rows[0] as { category: number }).category = 9;
      },
      (input) => {
        (input.rows[0] as { adversarial: unknown }).adversarial = 'yes';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.category === 5)!;
        (row as { adversarial: boolean }).adversarial = false;
      },
      (input) => {
        (input.rows[0] as { baseCorrect: unknown }).baseCorrect = 'yes';
      },
      (input) => {
        (input.rows[0] as { finalCorrect: unknown }).finalCorrect = 'yes';
      },
      (input) => {
        (input.rows[0] as { flagged: unknown }).flagged = 'yes';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { checkLabel: unknown }).checkLabel = 'maybe';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel !== null)!;
        (row as { rescueLabel: unknown }).rescueLabel = 'maybe';
      },
      (input) => {
        (input.rows[0] as { outcome: unknown }).outcome = 'pending';
      },
      (input) => {
        const row = input.rows.find((entry) => !entry.flagged)!;
        (row as { checkLabel: string | null }).checkLabel = 'supported';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        (row as { checkLabel: string | null }).checkLabel = null;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.checkLabel !== 'unsupported')!;
        (row as { outcome: string }).outcome = 'abstained';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.checkLabel === 'unsupported')!;
        (row as { rescueLabel: string | null }).rescueLabel = null;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel === 'supported')!;
        (row as { outcome: string }).outcome = 'abstained';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.rescueLabel === 'unsupported')!;
        (row as { outcome: string }).outcome = 'released';
      },
      (input) => {
        const row = input.rows.find((entry) => entry.outcome !== 'abstained')!;
        (row as { finalCorrect: boolean }).finalCorrect = !row.finalCorrect;
      },
      (input) => {
        (input.rows[0] as { answerBand: string }).answerBand = 'mid';
      },
      (input) => {
        (input.rows[0] as { answerPromptTokens: number }).answerPromptTokens = -1;
      },
      (input) => {
        (input.rows[0] as { answerCalls: number }).answerCalls = 0;
      },
      (input) => {
        (input.rows[0] as { policyPeakCalls: number }).policyPeakCalls = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged)!;
        for (const key of [
          'policyPeakPromptTokens',
          'policyPeakCachedTokens',
          'policyPeakCompletionTokens',
          'policyPeakCalls',
          'policyOffPeakPromptTokens',
          'policyOffPeakCachedTokens',
          'policyOffPeakCompletionTokens',
          'policyOffPeakCalls',
        ] as const) {
          (row as unknown as Record<string, number>)[key] = 0;
        }
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.rescueLabel !== null)!;
        (row as { policyPeakCalls: number }).policyPeakCalls = 0;
        (row as { policyOffPeakCalls: number }).policyOffPeakCalls = 1;
      },
      (input) => {
        const row = input.rows.find((entry) => entry.flagged && entry.rescueLabel !== null)!;
        (row as { policyPeakPromptTokens: number }).policyPeakPromptTokens = 0;
        (row as { policyPeakCompletionTokens: number }).policyPeakCompletionTokens = 0;
        (row as { policyPeakCalls: number }).policyPeakCalls = 1;
        (row as { policyOffPeakPromptTokens: number }).policyOffPeakPromptTokens = 0;
        (row as { policyOffPeakCompletionTokens: number }).policyOffPeakCompletionTokens = 0;
        (row as { policyOffPeakCalls: number }).policyOffPeakCalls = 1;
      },
    ];
    for (const [index, mutate] of cases.entries()) {
      const input = cloneInput();
      const expectedSha = input.source.sha256;
      mutate(input);
      expect(() => validateReadPromotionInput(input, expectedSha), `case ${String(index)}`).toThrow(RangeError);
    }
  });
});

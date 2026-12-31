import { describe, expect, it } from 'vitest';
import {
  LME_BUDGET_ARM_BASELINE,
  LME_BUDGET_ARM_NAME,
  LME_BUDGET_ARM_SCHEMA,
  LME_BUDGET_ARM_SPEC,
  armSpecState,
  billCnyOf,
  billUsdOf,
  budgetArmLines,
  buildBudgetArmRecord,
  ceilingOf,
  checkBudgetArmRecord,
  detectBand,
  priceRangeOf,
  projectUsage,
  type LmeBudgetArmInput,
  type LmeBudgetRunInput,
  type LmeBudgetShadowInput,
} from '../longmemeval-budget-arm.js';

const round2 = (value: number): number => Math.round(value * 100) / 100;

const R486_USAGE = { promptTokens: 1856279, cachedTokens: 1595245, completionTokens: 177519 };

function runOf(overrides: Partial<LmeBudgetRunInput> = {}): LmeBudgetRunInput {
  return {
    id: 'r391',
    record: 'eval/results/poc-memory-lane-full-lme-window-r391.json',
    sha256: 'a'.repeat(64),
    arm: 'cortex-notes-window-stem-time',
    meanPackChars: 14814.3,
    usage: { promptTokens: 1855850, cachedTokens: 317309, completionTokens: 183003 },
    usd: 0.3415,
    ...overrides,
  };
}

function runsOf(): readonly LmeBudgetRunInput[] {
  return [
    runOf(),
    runOf({
      id: 'r395',
      meanPackChars: 15001.2,
      usage: { promptTokens: 1873240, cachedTokens: 7673, completionTokens: 196749 },
      usd: 0.3979,
    }),
    runOf({
      id: 'r397',
      meanPackChars: 15001.2,
      usage: { promptTokens: 1872443, cachedTokens: 1616633, completionTokens: 189918 },
      usd: 0.1572,
    }),
    runOf({
      id: 'r410',
      meanPackChars: 15483.9,
      usage: { promptTokens: 1997701, cachedTokens: 145789, completionTokens: 218853 },
      usd: 0.4095,
    }),
    runOf({
      id: 'r486',
      record: 'eval/results/poc-memory-lane-full-lme-window-r486.json',
      meanPackChars: 14816.5,
      usage: R486_USAGE,
      usd: 0.3009,
    }),
  ];
}

function shadowOf(overrides: Partial<LmeBudgetShadowInput> = {}): LmeBudgetShadowInput {
  return {
    record: 'eval/results/poc-longmemeval-write-shadow-r494.json',
    sha256: 'b'.repeat(64),
    config: 'window-1600-budget32k',
    promptRatio: 2.0608,
    recoveredTruncated: 12,
    truncatedTasks: 66,
    netFull: 19,
    projectedDeltaPp: 1.72,
    budgetMeanChars: 30587.08,
    baselineMeanChars: 14842.6,
    projectedArmCny: 4.46,
    baselineArmCny: 2.1665,
    ...overrides,
  };
}

function inputOf(
  runs: readonly LmeBudgetRunInput[] = runsOf(),
  shadow: LmeBudgetShadowInput = shadowOf(),
): LmeBudgetArmInput {
  return { runs, shadow };
}

function smallRuns(): readonly LmeBudgetRunInput[] {
  const usage = { promptTokens: 1000, cachedTokens: 0, completionTokens: 100 };
  return [
    runOf({ id: 'a', meanPackChars: 4000, usage, usd: billUsdOf(usage, 'peak') }),
    runOf({ id: 'b', meanPackChars: 4000, usage, usd: billUsdOf(usage, 'peak') }),
  ];
}

describe('the rate-card arithmetic', () => {
  it('prices a token triple at both bands on the committed card', () => {
    expect(billUsdOf(R486_USAGE, 'peak')).toBeCloseTo(0.3009, 4);
    expect(billUsdOf(R486_USAGE, 'off_peak')).toBeCloseTo(0.1505, 4);
    expect(billCnyOf(R486_USAGE, 'off_peak')).toBeCloseTo(1.0836, 4);
  });

  it('detects the band whose bill equals the recorded usd, and refuses an ambiguous or unmatched one', () => {
    expect(detectBand(R486_USAGE, 0.3009)).toBe('peak');
    expect(detectBand(R486_USAGE, 0.1505)).toBe('off_peak');
    expect(detectBand(R486_USAGE, 0.25)).toBeNull();
    const zero = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };
    expect(detectBand(zero, 0)).toBeNull();
  });

  it('widens a token triple by the prompt ratio under either cache assumption', () => {
    expect(projectUsage(R486_USAGE, 2, 'fixed')).toEqual({
      promptTokens: 1856279 * 2,
      cachedTokens: 1595245,
      completionTokens: 177519,
    });
    expect(projectUsage(R486_USAGE, 2, 'scaled')).toEqual({
      promptTokens: 1856279 * 2,
      cachedTokens: 1595245 * 2,
      completionTokens: 177519,
    });
  });

  it('rounds a ceiling up to the next tenth and reports price ranges', () => {
    expect(ceilingOf(5.301)).toBe(5.4);
    expect(ceilingOf(5.4)).toBe(5.4);
    expect(ceilingOf(0)).toBe(0);
    expect(ceilingOf(-1)).toBe(0);
    expect(priceRangeOf([3, 1, 2], round2)).toEqual({ min: 1, median: 2, max: 3 });
    expect(priceRangeOf([1, 2, 3, 4], round2)).toEqual({ min: 1, median: 2, max: 4 });
    expect(() => priceRangeOf([], round2)).toThrow(/needs at least one value/);
  });
});

describe('the registered budget preset', () => {
  it('is the baseline preset with exactly the limit and the budget doubled', () => {
    expect(LME_BUDGET_ARM_NAME).toBe('cortex-notes-window-stem-time-budget32k');
    expect(armSpecState(LME_BUDGET_ARM_SPEC)).toEqual({
      registered: true,
      changedFields: ['limit', 'maxChars'],
      executable: true,
    });
  });

  it('refuses an unregistered name and a spec that is the baseline itself', () => {
    expect(armSpecState({ ...LME_BUDGET_ARM_SPEC, name: 'not-a-preset' })).toEqual({
      registered: false,
      changedFields: [],
      executable: false,
    });
    expect(
      armSpecState({
        ...LME_BUDGET_ARM_SPEC,
        name: LME_BUDGET_ARM_BASELINE,
        limit: 16,
        maxChars: 16000,
      }),
    ).toEqual({ registered: true, changedFields: [], executable: false });
  });
});

describe('the R495 record', () => {
  it('reproduces every committed run and prices the budget arm across the five cache regimes', () => {
    const record = buildBudgetArmRecord(inputOf());
    expect(record.schema).toBe(LME_BUDGET_ARM_SCHEMA);
    expect(record.rateCard).toMatchObject({
      name: 'deepseek-rate-card',
      model: 'deepseek-flash',
      cnyPerUsd: 7.2,
      peak: { miss: 0.3, hit: 0.006, out: 1.2 },
      offPeak: { miss: 0.15, hit: 0.003, out: 0.6 },
    });
    expect(record.runs.map((row) => row.band)).toEqual([
      'off_peak',
      'off_peak',
      'off_peak',
      'off_peak',
      'peak',
    ]);
    expect(record.runs.map((row) => row.reproduced)).toEqual([true, true, true, true, true]);
    expect(record.runs[0]!.hitShare).toBeCloseTo(0.171, 4);
    expect(record.runs[4]!.hitShare).toBeCloseTo(0.8594, 4);
    expect(record.runs[4]!.offPeakCny).toBeCloseTo(1.0836, 4);
    expect(record.price.offPeakFixed).toEqual({ min: 3.21, median: 4.59, max: 5.24 });
    expect(record.price.offPeakScaled).toEqual({ min: 1.42, median: 4.23, max: 5.07 });
    expect(record.price.baselineOffPeak).toEqual({ min: 1.08, median: 2.46, max: 2.95 });
    expect(record.price.pairBestCny).toBe(4.29);
    expect(record.price.pairMedianCny).toBe(7.05);
    expect(record.price.pairWorstCny).toBe(8.19);
    expect(record.price.pricePerPointCny).toBe(4.1);
    expect(record.r494).toMatchObject({
      promptRatio: 2.0608,
      recoveredTruncated: 12,
      truncatedTasks: 66,
      netFull: 19,
      projectedDeltaPp: 1.72,
      armCny: 4.46,
      pairCny: 6.63,
      baselineCny: 2.17,
    });
    expect(record.ceiling.budgetCny).toBe(5.4);
    expect(record.ceiling.baselineCny).toBe(3.1);
    expect(record.ceiling.pairCny).toBe(8.5);
    expect(record.ceiling.headroomCny).toBeGreaterThan(0);
    expect(record.ceiling.perCallWorstCny.budget).toBeCloseTo(0.1037, 3);
    expect(record.ceiling.perCallWorstCny.baseline).toBeCloseTo(0.071, 3);
    expect(record.gates).toEqual({
      billsReproduce: true,
      bandsDetected: true,
      regimesEnough: true,
      cacheSwampsBand: true,
      specExecutable: true,
      r494WithinRange: true,
      r494CoversWorst: false,
      ceilingCoversWorst: false,
    });
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.confirmationCny).toBe(8.5);
    expect(record.verdict.reason).toContain('CNY 3.21-5.24');
    expect(record.verdict.reason).toContain('no paid arm dispatched');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations).toHaveLength(7);
  });

  it('flags a cache regime that does not swamp the band and an R494 price above the range', () => {
    const record = buildBudgetArmRecord(
      inputOf(smallRuns(), shadowOf({ projectedArmCny: 6, promptRatio: 1.5 })),
    );
    expect(record.gates.regimesEnough).toBe(false);
    expect(record.gates.cacheSwampsBand).toBe(false);
    expect(record.gates.r494CoversWorst).toBe(true);
    expect(record.gates.r494WithinRange).toBe(false);
    expect(record.gates.ceilingCoversWorst).toBe(true);
    expect(record.r494.pairCny).toBe(8.17);
    expect(record.price.pairBestCny).toBeCloseTo(record.price.offPeakFixed.min * 2, 2);
  });

  it('flags an R494 price below the range as neither inside it nor covering the worst case', () => {
    const record = buildBudgetArmRecord(inputOf(runsOf(), shadowOf({ projectedArmCny: 2 })));
    expect(record.gates.r494WithinRange).toBe(false);
    expect(record.gates.r494CoversWorst).toBe(false);
  });

  it('names an undetectable band and fails the reproduction gate when a recorded bill matches no band', () => {
    const runs = runsOf().map((run, index) => (index === 0 ? { ...run, usd: 0.25 } : run));
    const record = buildBudgetArmRecord(inputOf(runs));
    expect(record.runs[0]!.band).toBeNull();
    expect(record.gates.billsReproduce).toBe(false);
    expect(record.gates.bandsDetected).toBe(false);
    expect(budgetArmLines(record)[0]).toContain('band=undetected');
  });

  it('prints one line per run, per projection, the price, the gates and the reason', () => {
    const lines = budgetArmLines(buildBudgetArmRecord(inputOf()));
    expect(lines).toHaveLength(5 + 5 + 3 + 1);
    expect(lines[0]).toContain('run=r391');
    expect(lines[4]).toContain('run=r486 chars=14816.5 band=peak');
    expect(lines[5]).toContain('projection=r391');
    expect(lines[10]).toContain('offPeakFixed=3.21/4.59/5.24');
    expect(lines[11]).toContain('ceilings arm=5.4 baseline=3.1 pair=8.5');
    expect(lines[12]).toContain('dispatchRecommended=false');
    expect(lines[13]).toContain('no paid arm dispatched');
  });
});

describe('validation', () => {
  it('refuses a run list too short, with blank ids, duplicate ids or unreadable numbers', () => {
    const one = [runOf()];
    expect(() => buildBudgetArmRecord(inputOf(one))).toThrow(/at least two committed runs/);
    expect(() => buildBudgetArmRecord(inputOf([runOf({ id: '' }), runOf({ id: 'b' })]))).toThrow(
      /run id must be a non-empty string/,
    );
    expect(() => buildBudgetArmRecord(inputOf([runOf(), runOf()]))).toThrow(/duplicate run id r391/);
    expect(() => buildBudgetArmRecord(inputOf([runOf({ arm: '' }), runOf({ id: 'b' })]))).toThrow(
      /arm must be a non-empty string/,
    );
    expect(() =>
      buildBudgetArmRecord(inputOf([runOf({ meanPackChars: 0 }), runOf({ id: 'b' })])),
    ).toThrow(/meanPackChars must be positive/);
  });

  it('refuses a token triple that is not three non-negative integers with cache inside prompt', () => {
    const bad = (usage: LmeBudgetRunInput['usage']): (() => unknown) => () =>
      buildBudgetArmRecord(inputOf([runOf({ usage }), runOf({ id: 'b' })]));
    expect(bad({ promptTokens: 1.5, cachedTokens: 0, completionTokens: 0 })).toThrow(
      /promptTokens must be a non-negative integer/,
    );
    expect(bad({ promptTokens: 10, cachedTokens: -1, completionTokens: 0 })).toThrow(
      /cachedTokens must be a non-negative integer/,
    );
    expect(bad({ promptTokens: 10, cachedTokens: 0, completionTokens: -1 })).toThrow(
      /completionTokens must be a non-negative integer/,
    );
    expect(bad({ promptTokens: 10, cachedTokens: 11, completionTokens: 0 })).toThrow(
      /cachedTokens exceeds promptTokens/,
    );
  });

  it('refuses a shadow whose ratio, sizes, prices or counts cannot describe a gain', () => {
    const bad = (shadow: Partial<LmeBudgetShadowInput>): (() => unknown) => () =>
      buildBudgetArmRecord(inputOf(runsOf(), shadowOf(shadow)));
    expect(bad({ promptRatio: 1 })).toThrow(/promptRatio must be above 1/);
    expect(bad({ budgetMeanChars: 0 })).toThrow(/budgetMeanChars must be positive/);
    expect(bad({ baselineMeanChars: 0 })).toThrow(/baselineMeanChars must be positive/);
    expect(bad({ projectedArmCny: 0 })).toThrow(/projectedArmCny must be positive/);
    expect(bad({ baselineArmCny: 0 })).toThrow(/baselineArmCny must be positive/);
    expect(bad({ projectedDeltaPp: 0 })).toThrow(/projectedDeltaPp must be positive/);
    expect(bad({ recoveredTruncated: -1 })).toThrow(/recoveredTruncated must be a non-negative integer/);
    expect(bad({ truncatedTasks: 1.5, recoveredTruncated: 1 })).toThrow(
      /truncatedTasks must be a non-negative integer/,
    );
    expect(bad({ recoveredTruncated: 67 })).toThrow(/recoveredTruncated exceeds truncatedTasks/);
    expect(bad({ netFull: 0.5 })).toThrow(/netFull must be an integer/);
  });
});

describe('the replay check', () => {
  it('accepts a record that recomputes to itself and refuses a wrong schema or a drifted record', () => {
    const input = inputOf();
    const record = buildBudgetArmRecord(input);
    expect(() => checkBudgetArmRecord(record, input)).not.toThrow();
    expect(() =>
      checkBudgetArmRecord({ ...record, schema: 'microglia.other/1' } as typeof record, input),
    ).toThrow(/record schema must be microglia.longmemeval-budget-arm\/1/);
    expect(() =>
      checkBudgetArmRecord(
        { ...record, price: { ...record.price, pairMedianCny: 1 } },
        input,
      ),
    ).toThrow(/does not recompute to itself/);
  });
});

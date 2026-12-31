import { describe, expect, it } from 'vitest';
import {
  LME_BUDGET_CONFIRM_METRIC,
  LME_BUDGET_CONFIRM_SCHEMA,
  buildLmeBudgetConfirm,
  checkLmeBudgetConfirm,
  lmeBudgetConfirmLines,
  type LmeBudgetArm,
  type LmeBudgetConfirmConfig,
  type LmeBudgetConfirmInput,
  type LmeBudgetConfirmRecord,
} from '../longmemeval-budget-confirm.js';

const SHA = 'a'.repeat(64);
const CONFIG: LmeBudgetConfirmConfig = {
  alpha: 0.05,
  baselineDriftLimitPp: 2.5,
  maxDiscordance: 0.15,
  baselineCeilingCny: 3.1,
  treatmentCeilingCny: 5.4,
  armCeilingCalls: 1100,
  pairCeilingCny: 8.5,
  pairCeilingCalls: 2200,
  truncatedToFullGate: 6,
  fullNetGainGate: 5,
  mechanismRefuteAtOrBelow: 1,
};

function tasksOf(length: number): readonly string[] {
  return Array.from({ length }, (_, index) => `t${String(index).padStart(3, '0')}`);
}

function armOf(
  id: LmeBudgetArm['id'],
  outcomes: string,
  extra: Partial<LmeBudgetArm> = {},
): LmeBudgetArm {
  const correct = [...outcomes].filter((bit) => bit === '1').length;
  return {
    id,
    arm: `${id}-arm`,
    record: `eval/results/${id}.json`,
    sha256: SHA,
    ...(id === 'baseline' ? { committedArm: 'baseline-arm', committedCorrect: correct } : {}),
    total: outcomes.length,
    correct,
    cny: 1,
    calls: 10,
    parseFailures: 0,
    unscored: [],
    outcomes,
    taskClasses: 'f'.repeat(outcomes.length),
    bands: { peak: 0, offPeak: 2 * outcomes.length },
    replay: { items: outcomes.length, mismatches: 0, totalsAgree: true, verdictsOk: true },
    ...extra,
  };
}

function inputOf(
  baselineOutcomes: string,
  treatmentOutcomes: string,
  extra: {
    baseline?: Partial<LmeBudgetArm>;
    treatment?: Partial<LmeBudgetArm>;
    config?: Partial<LmeBudgetConfirmConfig>;
  } = {},
): LmeBudgetConfirmInput {
  return {
    schema: LME_BUDGET_CONFIRM_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    config: { ...CONFIG, ...extra.config },
    tasks: tasksOf(baselineOutcomes.length),
    arms: [
      armOf('baseline', baselineOutcomes, extra.baseline),
      armOf('treatment', treatmentOutcomes, extra.treatment),
    ],
  };
}

/** 500 tasks: the treatment rescues six, six `truncated` become `full`, full net +6. */
function claimInput(): LmeBudgetConfirmInput {
  return inputOf('0'.repeat(500), '1'.repeat(6) + '0'.repeat(494), {
    baseline: { taskClasses: 't'.repeat(6) + 'f'.repeat(494) },
  });
}

describe('the pre-registered decision rule', () => {
  it('claims when p is below alpha, delta is positive and the mechanism moves', () => {
    const record = buildLmeBudgetConfirm(claimInput());
    expect(record.pair.gains).toBe(6);
    expect(record.pair.losses).toBe(0);
    expect(record.pair.mcnemarP).toBe(0.03125);
    expect(record.pair.discordance).toBe(0.012);
    expect(record.verdict.outcome).toBe('claim');
    expect(record.verdict.claim).toBe(true);
    expect(record.verdict.mechanismRefuted).toBe(false);
    expect(record.verdict.reason).toContain('the rule claims the budget arm');
    expect(record.verdict.reason).not.toContain('mechanism mismatch');
  });

  it('claims with a mechanism mismatch stated when the transition table falls short', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('0'.repeat(500), '1'.repeat(6) + '0'.repeat(494), {
        baseline: { taskClasses: 't'.repeat(6) + 'f'.repeat(494) },
        treatment: { taskClasses: 'f'.repeat(6) + 'o'.repeat(2) + 'f'.repeat(492) },
      }),
    );
    expect(record.mechanism.truncatedToFull).toBe(6);
    expect(record.mechanism.fullNetGain).toBe(4);
    expect(record.mechanism.truncatedToFullOk).toBe(true);
    expect(record.mechanism.fullNetGainOk).toBe(false);
    expect(record.mechanism.mismatch).toBe(true);
    expect(record.mechanism.refuted).toBe(false);
    expect(record.verdict.outcome).toBe('claim');
    expect(record.verdict.reason).toContain('mechanism mismatch: 6 truncated->full, net full 4');
  });

  it('names a short truncated->full column as a mismatch too, and still claims', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('0'.repeat(500), '1'.repeat(6) + '0'.repeat(494), {
        baseline: { taskClasses: 't'.repeat(3) + 'n'.repeat(2) + 'f'.repeat(495) },
        treatment: { taskClasses: 'f'.repeat(500) },
      }),
    );
    expect(record.mechanism.truncatedToFull).toBe(3);
    expect(record.mechanism.fullNetGain).toBe(5);
    expect(record.mechanism.truncatedToFullOk).toBe(false);
    expect(record.mechanism.fullNetGainOk).toBe(true);
    expect(record.mechanism.mismatch).toBe(true);
    expect(record.mechanism.refuted).toBe(false);
    expect(record.verdict.outcome).toBe('claim');
  });

  it('refutes the mechanism instead of claiming when at most one truncated task becomes full', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('0'.repeat(500), '1'.repeat(6) + '0'.repeat(494), {
        baseline: { taskClasses: 't' + 'f'.repeat(499) },
      }),
    );
    expect(record.mechanism.truncatedToFull).toBe(1);
    expect(record.mechanism.refuted).toBe(true);
    expect(record.verdict.outcome).toBe('mechanism_refuted');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.mechanismRefuted).toBe(true);
    expect(record.verdict.reason).toContain("the shadow's mechanism is refuted");
  });

  it('retires a positive delta the sample cannot resolve, and any non-positive delta', () => {
    const weak = buildLmeBudgetConfirm(
      inputOf('0'.repeat(20), '1' + '0'.repeat(19), {
        baseline: { taskClasses: 't'.repeat(2) + 'f'.repeat(18) },
      }),
    );
    expect(weak.pair.deltaPp).toBe(5);
    expect(weak.mechanism.refuted).toBe(false);
    expect(weak.verdict.outcome).toBe('retire');
    expect(weak.verdict.claim).toBe(false);
    expect(weak.verdict.mechanismRefuted).toBe(false);
    expect(weak.verdict.reason).toContain('retires the budget arm');

    const harm = buildLmeBudgetConfirm(inputOf('11' + '0'.repeat(18), '0'.repeat(20)));
    expect(harm.pair.deltaPp).toBe(-10);
    expect(harm.pair.discordance).toBe(0.1);
    expect(harm.verdict.outcome).toBe('retire');
    expect(harm.verdict.mechanismRefuted).toBe(true);
  });

  it('reports a drifting baseline as a drift finding, not a verdict', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('1'.repeat(10) + '0'.repeat(10), '1'.repeat(20), { baseline: { committedCorrect: 0 } }),
    );
    expect(record.drift.baselineDriftPp).toBe(50);
    expect(record.drift.withinLimit).toBe(false);
    expect(record.verdict.outcome).toBe('drift');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.reason).toContain('beyond the 2.5 pp limit');
  });

  it('reports a high-discordance pair as a variance finding', () => {
    const record = buildLmeBudgetConfirm(inputOf('0'.repeat(10), '1'.repeat(10)));
    expect(record.pair.discordance).toBe(1);
    expect(record.verdict.outcome).toBe('variance');
    expect(record.verdict.reason).toContain('a variance finding, not a verdict');
  });

  it('reads a pair as unreadable on a replay failure, a peak turn or a broken ceiling', () => {
    const replayFailed = buildLmeBudgetConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), {
        treatment: { replay: { items: 10, mismatches: 1, totalsAgree: true, verdictsOk: true } },
      }),
    );
    expect(replayFailed.gates.replayOk).toBe(false);
    expect(replayFailed.verdict.outcome).toBe('unreadable');
    expect(replayFailed.verdict.reason).toContain('failed its replay');

    const peakTreatment = buildLmeBudgetConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), { treatment: { bands: { peak: 1, offPeak: 19 } } }),
    );
    expect(peakTreatment.bands.allOffPeak).toBe(false);
    expect(peakTreatment.gates.bandOk).toBe(false);
    expect(peakTreatment.verdict.outcome).toBe('unreadable');
    expect(peakTreatment.verdict.reason).toContain('peak band');

    const peakBaseline = buildLmeBudgetConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), { baseline: { bands: { peak: 2, offPeak: 18 } } }),
    );
    expect(peakBaseline.bands.allOffPeak).toBe(false);
    expect(peakBaseline.gates.bandOk).toBe(false);

    const overCeiling = buildLmeBudgetConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), { baseline: { cny: 4 } }),
    );
    expect(overCeiling.gates.ceilingOk).toBe(false);
    expect(overCeiling.verdict.outcome).toBe('unreadable');
    expect(overCeiling.verdict.reason).toContain('past a ceiling');
  });

  it('checks every ceiling side: arm CNY, arm calls, pair CNY and pair calls', () => {
    expect(
      buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4), { treatment: { cny: 5.5 } })).cost.withinCeiling,
    ).toBe(false);
    expect(
      buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4), { baseline: { calls: 1101 } })).cost.withinCeiling,
    ).toBe(false);
    expect(
      buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4), { treatment: { calls: 1101 } })).cost.withinCeiling,
    ).toBe(false);
    expect(
      buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4), { config: { pairCeilingCny: 1.5 } })).cost
        .withinCeiling,
    ).toBe(false);
    expect(
      buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4), { config: { pairCeilingCalls: 15 } })).cost
        .withinCeiling,
    ).toBe(false);
    const inside = buildLmeBudgetConfirm(inputOf('0'.repeat(4), '0'.repeat(4)));
    expect(inside.cost.withinCeiling).toBe(true);
    expect(inside.gates).toEqual({
      replayOk: true,
      bandOk: true,
      ceilingOk: true,
      driftOk: true,
      discordanceOk: true,
    });
  });
});

describe('the mechanism transition table', () => {
  it('counts both class vectors and lists only non-zero transitions in class order', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('0'.repeat(12), '0'.repeat(12), {
        baseline: { taskClasses: 'ttggoonnccff' },
        treatment: { taskClasses: 'ffggoonnccff' },
      }),
    );
    expect(record.mechanism.baselineClasses).toEqual({
      truncated: 2,
      unretGold: 2,
      unretOther: 2,
      computed: 2,
      numeric: 2,
      full: 2,
      unscored: 0,
    });
    expect(record.mechanism.treatmentClasses).toEqual({
      truncated: 0,
      unretGold: 2,
      unretOther: 2,
      computed: 2,
      numeric: 2,
      full: 4,
      unscored: 0,
    });
    expect(record.mechanism.transitions).toEqual([
      { from: 'truncated', to: 'full', count: 2 },
      { from: 'unretGold', to: 'unretGold', count: 2 },
      { from: 'unretOther', to: 'unretOther', count: 2 },
      { from: 'computed', to: 'computed', count: 2 },
      { from: 'numeric', to: 'numeric', count: 2 },
      { from: 'full', to: 'full', count: 2 },
    ]);
    expect(record.mechanism.truncatedToFull).toBe(2);
    expect(record.mechanism.fullNetGain).toBe(2);
  });

  it('prices a diagnostic block with unscored tasks dropped from the pair', () => {
    const record = buildLmeBudgetConfirm(
      inputOf('0000', '1110', {
        baseline: { unscored: ['t000', 't001'], taskClasses: 'uuff' },
        treatment: { taskClasses: 'ffff' },
      }),
    );
    expect(record.diagnostic).toEqual({
      excludedTasks: 2,
      baselineUnscored: 2,
      treatmentUnscored: 0,
      pairs: 2,
      gains: 1,
      losses: 0,
      deltaPp: 50,
      mcnemarP: 1,
    });
  });

  it('prices a pair whose every task is unscored at zero pairs and p = 1', () => {
    const tasks = tasksOf(4);
    const record = buildLmeBudgetConfirm(
      inputOf('0000', '0000', {
        baseline: { unscored: [...tasks], taskClasses: 'uuuu' },
        treatment: { unscored: [...tasks], parseFailures: 4, taskClasses: 'uuuu' },
      }),
    );
    expect(record.diagnostic.excludedTasks).toBe(4);
    expect(record.diagnostic.pairs).toBe(0);
    expect(record.diagnostic.deltaPp).toBe(0);
    expect(record.diagnostic.mcnemarP).toBe(1);
  });
});

describe('the verdict record shape', () => {
  it('identifies itself, pins the source and prints one line per section', () => {
    const record = buildLmeBudgetConfirm(claimInput());
    expect(record.schema).toBe(LME_BUDGET_CONFIRM_SCHEMA);
    expect(record.metric).toBe(LME_BUDGET_CONFIRM_METRIC);
    expect(record.source.sha256).toBe(SHA);
    expect(record.corpus.tasks).toBe(500);
    expect(record.corpus.arms.map((arm) => arm.id)).toEqual(['baseline', 'treatment']);
    expect(record.corpus.arms[0]?.accuracy).toBe(0);
    expect(record.corpus.arms[1]?.accuracy).toBe(0.012);
    expect(record.limitations.length).toBe(7);

    const lines = lmeBudgetConfirmLines(record);
    expect(lines[0]).toContain(LME_BUDGET_CONFIRM_METRIC);
    expect(lines.some((line) => line.startsWith('pair: gains 6 losses 0 net 6'))).toBe(true);
    expect(lines.some((line) => line.startsWith('bands: baseline peak 0'))).toBe(true);
    expect(lines.some((line) => line.startsWith('mechanism: truncated->full 6, full net 6'))).toBe(true);
    expect(lines.some((line) => line.startsWith('gates: replay true, band true, ceiling true'))).toBe(true);
    expect(lines.at(-1)).toContain('outcome: claim');
  });

  it('recomputes to itself, and refuses a drifted or relabelled record', () => {
    const input = claimInput();
    const record = buildLmeBudgetConfirm(input);
    expect(() => checkLmeBudgetConfirm(record, input)).not.toThrow();
    const drifted: LmeBudgetConfirmRecord = { ...record, pair: { ...record.pair, gains: 7 } };
    expect(() => checkLmeBudgetConfirm(drifted, input)).toThrow('record drifted from inputs');
    expect(() => checkLmeBudgetConfirm({ ...record, schema: 'other' }, input)).toThrow('schema mismatch');
    expect(() => checkLmeBudgetConfirm({ ...record, source: { path: 'x', sha256: 'short' } }, input)).toThrow(
      'source sha256 must be a sha256 hex digest',
    );
    expect(() =>
      checkLmeBudgetConfirm({ ...record, source: { path: 'x', sha256: 'b'.repeat(64) } }, input),
    ).toThrow('source sha256 mismatch');
  });
});

describe('input validation', () => {
  const ok = (): LmeBudgetConfirmInput => inputOf('0'.repeat(10), '0'.repeat(10));
  const expectThrow = (input: LmeBudgetConfirmInput, message: string): void => {
    expect(() => buildLmeBudgetConfirm(input)).toThrow(message);
  };
  const withBaseline = (extra: Partial<LmeBudgetArm>): LmeBudgetConfirmInput => ({
    ...ok(),
    arms: [{ ...(ok().arms[0] as LmeBudgetArm), ...extra }, ok().arms[1] as LmeBudgetArm],
  });

  it('refuses an empty or duplicated task list', () => {
    expectThrow({ ...ok(), tasks: [] }, 'tasks must not be empty');
    expectThrow({ ...ok(), tasks: ['t000', 't000'] }, 'task ids must be unique');
  });

  it('refuses a pair that is not one baseline and one treatment', () => {
    const base = ok();
    expectThrow({ ...base, arms: [base.arms[0] as LmeBudgetArm] }, 'exactly two arms');
    expectThrow(
      { ...base, arms: [base.arms[0] as LmeBudgetArm, { ...(base.arms[0] as LmeBudgetArm) }] },
      'one of each',
    );
    const stray = { ...(base.arms[1] as LmeBudgetArm), id: 'other' } as unknown as LmeBudgetArm;
    expectThrow({ ...base, arms: [base.arms[0] as LmeBudgetArm, stray] }, 'one of each');
    const noBaseline = { ...(base.arms[0] as LmeBudgetArm), id: 'other' } as unknown as LmeBudgetArm;
    expectThrow({ ...base, arms: [noBaseline, base.arms[1] as LmeBudgetArm] }, 'one of each');
  });

  it('refuses a config outside its bounds', () => {
    expectThrow({ ...ok(), config: { ...CONFIG, alpha: 0 } }, 'alpha must lie in (0, 1)');
    expectThrow({ ...ok(), config: { ...CONFIG, baselineDriftLimitPp: -1 } }, 'drift limit must not be negative');
    expectThrow({ ...ok(), config: { ...CONFIG, maxDiscordance: 0 } }, 'discordance limit must lie in (0, 1]');
    expectThrow({ ...ok(), config: { ...CONFIG, baselineCeilingCny: 0 } }, 'each arm ceiling must be positive');
    expectThrow({ ...ok(), config: { ...CONFIG, treatmentCeilingCny: 0 } }, 'each arm ceiling must be positive');
    expectThrow({ ...ok(), config: { ...CONFIG, armCeilingCalls: 0 } }, 'each arm ceiling must be positive');
    expectThrow({ ...ok(), config: { ...CONFIG, pairCeilingCny: 0 } }, 'pair ceiling must be positive');
    expectThrow({ ...ok(), config: { ...CONFIG, pairCeilingCalls: 0 } }, 'pair ceiling must be positive');
  });

  it('requires the baseline to name its committed arm and count', () => {
    expectThrow(withBaseline({ committedArm: undefined }), 'baseline must name its committed arm');
    expectThrow(withBaseline({ committedCorrect: undefined }), 'baseline must name its committed arm');
  });

  it('refuses an arm whose totals, outcomes, classes or replay disagree with its task list', () => {
    expectThrow(withBaseline({ total: 9 }), 'baseline claims 9 tasks');
    expectThrow(withBaseline({ outcomes: '000' }), 'baseline has 3 outcomes for 10 tasks');
    expectThrow(withBaseline({ taskClasses: 'ff' }), 'baseline has 2 task classes for 10 tasks');
    expectThrow(
      withBaseline({ replay: { items: 9, mismatches: 0, totalsAgree: true, verdictsOk: true } }),
      'baseline replayed 9 of 10 items',
    );
    expectThrow(
      withBaseline({ replay: { items: 10, mismatches: -1, totalsAgree: true, verdictsOk: true } }),
      'baseline replay mismatches cannot be negative',
    );
    expectThrow(withBaseline({ outcomes: '000000000x' }), 'baseline outcomes must be 0 or 1');
    expectThrow(withBaseline({ correct: 9 }), 'baseline carries 0 correct but totals say 9');
    expectThrow(withBaseline({ taskClasses: 'fffffffffz' }), 'baseline task class code z is not a locus class');
    expectThrow(
      withBaseline({ bands: { peak: -1, offPeak: 20 } }),
      'baseline band counts cannot be negative',
    );
    expectThrow(
      withBaseline({ bands: { peak: 0, offPeak: -1 } }),
      'baseline band counts cannot be negative',
    );
  });

  it('refuses an unscored list that contradicts the parse failures, the corpus or the outcomes', () => {
    expectThrow(withBaseline({ parseFailures: 2 }), 'names only 0 unscored tasks');
    expectThrow(withBaseline({ unscored: ['zz'] }), 'marks zz unscored, outside the corpus');
    expectThrow(
      inputOf('1000000000', '0000000000', { baseline: { unscored: ['t000'], parseFailures: 1 } }),
      'scores t000 correct although its verdict was unparsed',
    );
  });
});

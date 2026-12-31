import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LME_CONFIRM_METRIC,
  LME_CONFIRM_SCHEMA,
  buildLmeConfirm,
  checkLmeConfirm,
  lmeConfirmLines,
  type LmeConfirmArm,
  type LmeConfirmInput,
  type LmeConfirmRecord,
} from '../longmemeval-confirm.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/longmemeval-confirm.json');

const SHA = 'a'.repeat(64);
const CONFIG = {
  alpha: 0.05,
  baselineDriftLimitPp: 2.5,
  maxDiscordance: 0.1,
  ceilingCny: 6.4,
  ceilingCalls: 2200,
} as const;

function loadFixture(): LmeConfirmInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<LmeConfirmInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/longmemeval-confirm.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

function tasksOf(length: number): readonly string[] {
  return Array.from({ length }, (_, index) => `t${String(index).padStart(2, '0')}`);
}

function armOf(id: LmeConfirmArm['id'], outcomes: string, extra: Partial<LmeConfirmArm> = {}): LmeConfirmArm {
  const correct = [...outcomes].filter((bit) => bit === '1').length;
  return {
    id,
    arm: `${id}-arm`,
    record: `eval/results/${id}.json`,
    sha256: SHA,
    committedArm: `${id}-arm`,
    committedCorrect: correct,
    total: outcomes.length,
    correct,
    cny: 1,
    calls: 10,
    parseFailures: 0,
    unscored: [],
    outcomes,
    replay: { items: outcomes.length, mismatches: 0, totalsAgree: true, verdictsOk: true },
    ...extra,
  };
}

function inputOf(
  baselineOutcomes: string,
  treatmentOutcomes: string,
  extra: { baseline?: Partial<LmeConfirmArm>; treatment?: Partial<LmeConfirmArm> } = {},
): LmeConfirmInput {
  const length = baselineOutcomes.length;
  return {
    schema: LME_CONFIRM_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    config: CONFIG,
    tasks: tasksOf(length),
    arms: [
      armOf('baseline', baselineOutcomes, extra.baseline),
      armOf('treatment', treatmentOutcomes, extra.treatment),
    ],
  };
}

describe('the committed R486 contrast', () => {
  const input = loadFixture();
  const record = buildLmeConfirm(input);

  it('identifies itself, pins the fixture and prints the metric', () => {
    expect(record.schema).toBe(LME_CONFIRM_SCHEMA);
    expect(record.metric).toBe(LME_CONFIRM_METRIC);
    expect(record.source.sha256).toBe(input.source.sha256);
    expect(record.corpus.tasks).toBe(500);
    expect(record.corpus.arms.map((arm) => arm.id)).toEqual(['baseline', 'treatment']);
    expect(record.corpus.arms[0]?.accuracy).toBe(0.788);
    expect(record.corpus.arms[1]?.accuracy).toBe(0.786);
    expect(record.corpus.arms[1]?.parseFailures).toBe(3);
    expect(record.corpus.arms.every((arm) => arm.replayOk)).toBe(true);
  });

  it('recomputes the pair: 12 gains, 13 losses, delta -0.2 pp, exact p 1', () => {
    expect(record.pair).toEqual({
      from: 'baseline',
      to: 'treatment',
      pairs: 500,
      gains: 12,
      losses: 13,
      both: 381,
      neither: 94,
      net: -1,
      deltaPp: -0.2,
      discordance: 0.05,
      mcnemarP: 1,
      ciLowPp: -1.9969,
      ciHighPp: 1.6501,
    });
  });

  it('reads the drift clause: both arms stay within 2.5 pp of their committed accuracy', () => {
    expect(record.drift).toEqual({
      baselineCommittedPp: 77.2,
      baselineObservedPp: 78.8,
      baselineDriftPp: 1.6,
      treatmentCommittedPp: 80.2,
      treatmentObservedPp: 78.6,
      treatmentDriftPp: -1.6,
      limitPp: 2.5,
      withinLimit: true,
    });
  });

  it('prices the round inside its ceiling and passes all four gates', () => {
    expect(record.cost.totalCny).toBe(4.6815);
    expect(record.cost.calls).toBe(1997);
    expect(record.cost.withinCeiling).toBe(true);
    expect(record.gates).toEqual({ replayOk: true, driftOk: true, discordanceOk: true, ceilingOk: true });
  });

  it('drops the nine tasks left without a readable verdict: 10 gains and 10 losses remain', () => {
    expect(record.diagnostic).toEqual({
      excludedTasks: 9,
      baselineUnscored: 3,
      treatmentUnscored: 7,
      pairs: 491,
      gains: 10,
      losses: 10,
      deltaPp: 0,
      mcnemarP: 1,
    });
  });

  it('retires the claim under the pre-registered rule', () => {
    expect(record.verdict.outcome).toBe('retire');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.reason).toContain('does not clear p below 0.05 with a positive delta');
  });

  it('prints one line per section, ending in the outcome', () => {
    const lines = lmeConfirmLines(record);
    expect(lines[0]).toContain(LME_CONFIRM_METRIC);
    expect(lines.some((line) => line.startsWith('pair: gains 12 losses 13 net -1'))).toBe(true);
    expect(lines.some((line) => line.startsWith('gates: replay true, drift true, discordance true, ceiling true'))).toBe(true);
    expect(lines.some((line) => line.startsWith('diagnostic: unscored baseline 3, treatment 7'))).toBe(true);
    expect(lines.at(-1)).toContain('outcome: retire');
  });

  it('recomputes to itself, and refuses a drifted or relabelled record', () => {
    expect(() => checkLmeConfirm(record, input)).not.toThrow();
    const drifted = { ...record, pair: { ...record.pair, gains: 13 } };
    expect(() => checkLmeConfirm(drifted, input)).toThrow('record drifted from inputs');
    expect(() => checkLmeConfirm({ ...record, schema: 'other' }, input)).toThrow('schema mismatch');
    expect(() => checkLmeConfirm({ ...record, source: { path: 'x', sha256: 'short' } }, input)).toThrow(
      'source sha256 must be a sha256 hex digest',
    );
    expect(() =>
      checkLmeConfirm({ ...record, source: { path: 'x', sha256: 'b'.repeat(64) } }, input),
    ).toThrow('source sha256 mismatch');
  });
});

describe('the pre-registered decision rule', () => {
  it('claims when p is below alpha and delta is positive', () => {
    // 60 tasks, the treatment rescues six the baseline missed: 6 gains, 0 losses, p = 0.03125,
    // and the discordance sits on the 0.10 boundary the variance clause allows.
    const record = buildLmeConfirm(inputOf('0'.repeat(60), '1'.repeat(6) + '0'.repeat(54)));
    expect(record.pair.gains).toBe(6);
    expect(record.pair.losses).toBe(0);
    expect(record.pair.mcnemarP).toBe(0.03125);
    expect(record.pair.discordance).toBe(0.1);
    expect(record.verdict.outcome).toBe('claim');
    expect(record.verdict.claim).toBe(true);
    expect(record.verdict.reason).toContain('the rule claims the contrast');
  });

  it('retires a positive delta the sample cannot resolve, and any non-positive delta', () => {
    // One gain out of twenty: positive delta, p = 1.
    const weak = buildLmeConfirm(inputOf('0'.repeat(20), '1' + '0'.repeat(19)));
    expect(weak.pair.deltaPp).toBe(5);
    expect(weak.verdict.outcome).toBe('retire');
    // Two losses out of twenty: negative delta, discordance at the 0.10 boundary, p = 0.5.
    const harm = buildLmeConfirm(inputOf('11' + '0'.repeat(18), '0'.repeat(20)));
    expect(harm.pair.deltaPp).toBe(-10);
    expect(harm.pair.discordance).toBe(0.1);
    expect(harm.verdict.outcome).toBe('retire');
  });

  it('reports a drifting baseline as a drift finding, not a verdict', () => {
    const record = buildLmeConfirm(
      inputOf('1'.repeat(10) + '0'.repeat(10), '1'.repeat(20), { baseline: { committedCorrect: 0 } }),
    );
    expect(record.drift.baselineDriftPp).toBe(50);
    expect(record.drift.withinLimit).toBe(false);
    expect(record.verdict.outcome).toBe('drift');
    expect(record.verdict.claim).toBe(false);
    expect(record.verdict.reason).toContain('beyond the 2.5 pp limit');
  });

  it('reports a high-discordance pair as a variance finding', () => {
    // Ten tasks, every one flipping: discordance 1.0, p ~ 0.002, but the clause fires first.
    const record = buildLmeConfirm(inputOf('0'.repeat(10), '1'.repeat(10)));
    expect(record.pair.discordance).toBe(1);
    expect(record.verdict.outcome).toBe('variance');
    expect(record.verdict.reason).toContain('a variance finding, not a verdict');
  });

  it('reads an unreadable pair when a replay fails or the ceiling is broken', () => {
    const replayFailed = buildLmeConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), {
        treatment: { replay: { items: 10, mismatches: 1, totalsAgree: true, verdictsOk: true } },
      }),
    );
    expect(replayFailed.gates.replayOk).toBe(false);
    expect(replayFailed.verdict.outcome).toBe('unreadable');
    expect(replayFailed.verdict.reason).toContain('failed its replay');

    const overCeiling = buildLmeConfirm(
      inputOf('0'.repeat(10), '1'.repeat(10), { baseline: { cny: 5, calls: 10 }, treatment: { cny: 5, calls: 10 } }),
    );
    expect(overCeiling.gates.ceilingOk).toBe(false);
    expect(overCeiling.verdict.outcome).toBe('unreadable');
    expect(overCeiling.verdict.reason).toContain('past the ceiling');
  });

  it('prices a pair whose every task is unscored at zero pairs and p = 1', () => {
    const tasks = tasksOf(4);
    const record = buildLmeConfirm(
      inputOf('0000', '0000', {
        baseline: { unscored: [...tasks], parseFailures: 0 },
        treatment: { unscored: [...tasks], parseFailures: 4 },
      }),
    );
    expect(record.diagnostic.excludedTasks).toBe(4);
    expect(record.diagnostic.pairs).toBe(0);
    expect(record.diagnostic.deltaPp).toBe(0);
    expect(record.diagnostic.mcnemarP).toBe(1);
  });
});

describe('input validation', () => {
  const ok = (): LmeConfirmInput => inputOf('0'.repeat(10), '0'.repeat(10));
  const expectThrow = (input: LmeConfirmInput, message: string): void => {
    expect(() => buildLmeConfirm(input)).toThrow(message);
  };

  it('refuses an empty or duplicated task list', () => {
    expectThrow({ ...ok(), tasks: [] }, 'tasks must not be empty');
    expectThrow({ ...ok(), tasks: ['t00', 't00'] }, 'task ids must be unique');
  });

  it('refuses a pair that is not one baseline and one treatment', () => {
    const base = ok();
    expectThrow({ ...base, arms: [base.arms[0] as LmeConfirmArm] }, 'exactly two arms');
    expectThrow(
      { ...base, arms: [base.arms[0] as LmeConfirmArm, { ...(base.arms[0] as LmeConfirmArm) }] },
      'one of each',
    );
    const stray = { ...(base.arms[1] as LmeConfirmArm), id: 'other' } as unknown as LmeConfirmArm;
    expectThrow({ ...base, arms: [base.arms[0] as LmeConfirmArm, stray] }, 'one of each');
  });

  it('refuses a config outside its bounds', () => {
    expectThrow({ ...ok(), config: { ...CONFIG, alpha: 0 } }, 'alpha must lie in (0, 1)');
    expectThrow({ ...ok(), config: { ...CONFIG, baselineDriftLimitPp: -1 } }, 'drift limit must not be negative');
    expectThrow({ ...ok(), config: { ...CONFIG, maxDiscordance: 0 } }, 'discordance limit must lie in (0, 1]');
    expectThrow({ ...ok(), config: { ...CONFIG, ceilingCny: 0 } }, 'registered ceiling must be positive');
    expectThrow({ ...ok(), config: { ...CONFIG, ceilingCalls: 0 } }, 'registered ceiling must be positive');
  });

  it('refuses an arm whose totals, outcomes or replay disagree with its task list', () => {
    const base = ok();
    const baseline = base.arms[0] as LmeConfirmArm;
    const withBaseline = (extra: Partial<LmeConfirmArm>): LmeConfirmInput => ({
      ...base,
      arms: [{ ...baseline, ...extra }, base.arms[1] as LmeConfirmArm],
    });
    expectThrow(withBaseline({ total: 9 }), 'baseline claims 9 tasks');
    expectThrow(withBaseline({ outcomes: '000' }), 'baseline has 3 outcomes for 10 tasks');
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
  });

  it('refuses an unscored list that contradicts the parse failures, the corpus or the outcomes', () => {
    const base = ok();
    const baseline = base.arms[0] as LmeConfirmArm;
    const withBaseline = (extra: Partial<LmeConfirmArm>): LmeConfirmInput => ({
      ...base,
      arms: [{ ...baseline, ...extra }, base.arms[1] as LmeConfirmArm],
    });
    expectThrow(withBaseline({ parseFailures: 2 }), 'names only 0 unscored tasks');
    expectThrow(withBaseline({ unscored: ['zz'] }), 'marks zz unscored, outside the corpus');
    expectThrow(
      inputOf('1000000000', '0000000000', { baseline: { unscored: ['t00'], parseFailures: 1 } }),
      'scores t00 correct although its verdict was unparsed',
    );
  });
});

describe('the verdict record shape', () => {
  it('keeps the metric name stable across builds', () => {
    const record: LmeConfirmRecord = buildLmeConfirm(inputOf('0'.repeat(10), '0'.repeat(10)));
    expect(record.metric).toBe(LME_CONFIRM_METRIC);
    expect(record.limitations.length).toBe(5);
    expect(record.verdict.outcome).toBe('retire');
  });
});

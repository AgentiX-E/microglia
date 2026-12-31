import { describe, expect, it } from 'vitest';
import {
  LME_READ_ADMISSION_METRIC,
  LME_READ_ADMISSION_SCHEMA,
  averageRanks,
  buildLmeReadAdmission,
  checkLmeReadAdmission,
  deriveAdmissionRows,
  evidenceRank,
  fisherExactTwoSided,
  lmeReadAdmissionLines,
  mechanismCounts,
  packBullets,
  placementSplit,
  signTestUpper,
  spearman,
  type LmeReadAdmissionArm,
  type LmeReadAdmissionConfig,
  type LmeReadAdmissionInput,
  type LmeReadAdmissionRow,
  type LmeReadAdmissionTask,
} from '../longmemeval-read-admission.js';

const SHA = 'a'.repeat(64);

const CONFIG: LmeReadAdmissionConfig = {
  minAdmittedShare: 0.9,
  placementGapPp: 5,
  alpha: 0.05,
  replicationArms: 1,
  agreementShare: 0.7,
  maxUnstructuredShare: 0.1,
  nextPairCny: 5.3237,
};

function tasks(count: number): LmeReadAdmissionTask[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${String(index).padStart(2, '0')}`,
    type: index % 2 === 0 ? 'multi-session' : 'temporal-reasoning',
    answerSessions: ['answer_a'],
  }));
}

function row(
  id: string,
  correct: boolean,
  admitted: boolean,
  rank: number,
  bullets: number,
): LmeReadAdmissionRow {
  return { id, admitted, rank, bullets, correct };
}

function arm(id: string, rows: readonly LmeReadAdmissionRow[], name = `${id}-arm`): LmeReadAdmissionArm {
  return { id, arm: name, record: `eval/results/${id}.json`, sha256: SHA, rows };
}

/**
 * 40 tasks: the primary arm answers the first 20 right with the evidence in bullet 1 of 4 and the
 * last 20 wrong with it in bullet 4 of 4; the treatment answers those last 20 right from bullet 1,
 * which is the movement the mechanism block is registered to look for.
 */
function baseRows(): { primary: LmeReadAdmissionRow[]; treatment: LmeReadAdmissionRow[] } {
  const ids = tasks(40).map((task) => task.id);
  const primary = ids.map((id, index) =>
    index < 20 ? row(id, true, true, 1, 4) : row(id, false, true, 4, 4),
  );
  const treatment = ids.map((id, index) => row(id, true, true, 1, 4));
  return { primary, treatment };
}

function inputOf(
  rows: { primary: readonly LmeReadAdmissionRow[]; treatment: readonly LmeReadAdmissionRow[] },
  config: Partial<LmeReadAdmissionConfig> = {},
  extraArms: readonly LmeReadAdmissionArm[] = [],
): LmeReadAdmissionInput {
  return {
    schema: LME_READ_ADMISSION_SCHEMA,
    source: { path: 'eval/fixtures/longmemeval-read-admission.json', sha256: SHA },
    config: { ...CONFIG, ...config },
    primary: 'primary',
    treatment: 'treatment',
    tasks: tasks(rows.primary.length),
    arms: [arm('primary', rows.primary), arm('treatment', rows.treatment), ...extraArms],
  };
}

describe('pack parsing', () => {
  it('keeps only the window-unit bullets and drops a header', () => {
    const rendered = 'Time frame: now\n- [2023/05/28] (a) user: x\n- [2023/05/27] (b) user: y\nnot a bullet';
    expect(packBullets(rendered)).toEqual(['- [2023/05/28] (a) user: x', '- [2023/05/27] (b) user: y']);
  });

  it('returns nothing for a pack with no bullet lines', () => {
    expect(packBullets('just prose\nplain')).toEqual([]);
  });

  it('finds the first bullet that carries a session marker', () => {
    const bullets = packBullets('- [d] (answer_b) user: x\n- [d] (answer_a) user: y');
    expect(evidenceRank(bullets, ['answer_a'])).toBe(2);
  });

  it('does not match a session id inside a longer id, because the marker is parenthesised', () => {
    const bullets = packBullets('- [d] (answer_ax) user: x');
    expect(evidenceRank(bullets, ['answer_a'])).toBe(9 - 9);
  });

  it('returns zero when no bullet carries any of the answer sessions', () => {
    const bullets = packBullets('- [d] (other) user: x');
    expect(evidenceRank(bullets, ['answer_a', 'answer_b'])).toBe(0);
  });

  it('derives one row per task in fixture order', () => {
    const fixtureTasks: LmeReadAdmissionTask[] = [
      { id: 'x1', type: 'multi-session', answerSessions: ['answer_a'] },
      { id: 'x2', type: 'temporal-reasoning', answerSessions: ['answer_b'] },
    ];
    const rows = deriveAdmissionRows(fixtureTasks, [
      { id: 'x2', rendered: '- [d] (answer_b) user: y', correct: false },
      { id: 'x1', rendered: 'prose only', correct: true },
    ]);
    expect(rows).toEqual([
      { id: 'x1', admitted: false, rank: 0, bullets: 0, correct: true },
      { id: 'x2', admitted: true, rank: 1, bullets: 1, correct: false },
    ]);
  });

  it('refuses an arm that does not carry every task', () => {
    const fixtureTasks: LmeReadAdmissionTask[] = [{ id: 'x1', type: 'multi-session', answerSessions: ['answer_a'] }];
    expect(() => deriveAdmissionRows(fixtureTasks, [])).toThrow(/no item for task x1/);
  });
});

describe('exact tests', () => {
  it('agrees with a hand-computed 2x2 table', () => {
    // [[1, 1], [1, 1]]: all four allocations of 2 successes over 4 are equally likely, two as extreme.
    expect(fisherExactTwoSided(1, 1, 1, 1)).toBe(1);
    expect(fisherExactTwoSided(10, 0, 0, 10)).toBeLessThan(1e-4);
  });

  it('keeps four significant digits below one part in a million', () => {
    expect(fisherExactTwoSided(20, 0, 0, 20)).toBeLessThan(1e-6);
    expect(fisherExactTwoSided(20, 0, 0, 20)).toBeGreaterThan(0);
  });

  it('returns one for an empty table', () => {
    expect(fisherExactTwoSided(0, 0, 0, 0)).toBe(1);
  });

  it('computes the upper tail of an exact sign test', () => {
    expect(signTestUpper(8, 25)).toBe(0.978357);
    expect(signTestUpper(20, 20)).toBeLessThan(1e-6);
    expect(signTestUpper(0, 0)).toBe(1);
  });
});

describe('ranks and correlation', () => {
  it('gives tied values the average rank', () => {
    expect(averageRanks([0.1, 0.1, 0.2, 0.3])).toEqual([1.5, 1.5, 3, 4]);
  });

  it('is one for a monotone pair, minus one for the reversed pair', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBe(1);
    expect(spearman([1, 2, 3, 4], [40, 30, 20, 10])).toBe(-1);
  });

  it('is zero when a series has no variance, is empty, or the lengths disagree', () => {
    expect(spearman([1, 1, 1], [1, 2, 3])).toBe(0);
    expect(spearman([], [])).toBe(0);
    expect(() => spearman([1, 2], [1])).toThrow(/one length/);
  });
});

describe('placement split', () => {
  it('splits at the median relative rank and returns the exact gap', () => {
    const rows = [
      row('a', true, true, 1, 4),
      row('b', true, true, 2, 4),
      row('c', false, true, 4, 4),
      row('d', false, true, 4, 4),
    ];
    const split = placementSplit(rows);
    expect(split.earlyTasks).toBe(2);
    expect(split.earlyCorrect).toBe(2);
    expect(split.lateTasks).toBe(2);
    expect(split.lateCorrect).toBe(0);
    expect(split.gapPp).toBe(100);
    expect(split.fisherP).toBe(0.333333);
  });

  it('handles an odd admitted count and an empty admitted set', () => {
    const odd = placementSplit([row('a', true, true, 1, 4), row('b', false, true, 4, 4), row('c', false, true, 4, 4)]);
    expect(odd.earlyTasks).toBe(3);
    expect(odd.earlyCorrect).toBe(1);
    const empty = placementSplit([row('a', false, false, 0, 0)]);
    expect(empty).toEqual({ earlyTasks: 0, earlyCorrect: 0, lateTasks: 0, lateCorrect: 0, gapPp: 0, fisherP: 1 });
  });

  it('ignores admitted rows with no bullets', () => {
    const split = placementSplit([row('a', true, true, 0, 0), row('b', true, true, 1, 1)]);
    expect(split.earlyTasks).toBe(1);
    expect(split.lateTasks).toBe(0);
  });
});

describe('mechanism counts', () => {
  it('counts a gain moving earlier and a loss moving later as predicted', () => {
    const baseline = [
      row('a', false, true, 3, 4),
      row('b', true, true, 2, 4),
      row('c', true, true, 2, 4),
      row('d', false, true, 3, 4),
    ];
    const treatment = [
      row('a', true, true, 1, 4),
      row('b', false, true, 4, 4),
      row('c', true, true, 2, 4),
      row('d', false, false, 0, 0),
    ];
    expect(mechanismCounts(baseline, treatment)).toEqual({ pairs: 2, gains: 1, losses: 1, predicted: 2 });
  });

  it('counts a move that is not admitted on either side as a discordant pair that is not predicted', () => {
    const baseline = [row('a', true, true, 2, 4)];
    const treatment = [row('a', false, false, 0, 0)];
    expect(mechanismCounts(baseline, treatment)).toEqual({ pairs: 1, gains: 0, losses: 1, predicted: 0 });
  });
});

describe('build', () => {
  it('recommends the next pair only when saturation, placement, replication and mechanism all hold', () => {
    const record = buildLmeReadAdmission(inputOf(baseRows()));
    expect(record.metric).toBe(LME_READ_ADMISSION_METRIC);
    expect(record.verdict.admissionSaturated).toBe(true);
    expect(record.verdict.placementStrong).toBe(true);
    expect(record.verdict.replicated).toBe(true);
    expect(record.verdict.mechanismConsistent).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(true);
    expect(record.cost).toEqual({ cny: 0, calls: 0 });
    expect(record.primary).toBe('primary');
    expect(record.treatment).toBe('treatment');
    expect(record.mechanism.treatment).toBe('treatment');
    const primary = record.corpus.arms[0];
    expect(primary?.readSideErrors).toBe(20);
    expect(primary?.coverageErrors).toBe(0);
    expect(primary?.readSideShareOfErrors).toBe(1);
    expect(primary?.accuracyGivenAbsent).toBe(0);
    expect(record.types.map((slice) => slice.type)).toEqual(['multi-session', 'temporal-reasoning']);
  });

  it('refuses to recommend when admission itself falls below the registered share', () => {
    const ids = tasks(40).map((task) => task.id);
    const primary = ids.map((id, index) => (index < 20 ? row(id, true, false, 0, 0) : row(id, true, true, 1, 4)));
    const treatment = ids.map((id) => row(id, true, true, 1, 4));
    const record = buildLmeReadAdmission(inputOf({ primary, treatment }));
    expect(record.verdict.admissionSaturated).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('read-side premise is false');
    expect(record.corpus.arms[0]?.accuracyGivenAdmitted).toBe(1);
    expect(record.corpus.arms[0]?.meanRelativeRank).toBe(0.25);
  });

  it('refuses to recommend when the primary placement gap is not strong', () => {
    const ids = tasks(40).map((task) => task.id);
    const all = ids.map((id) => row(id, true, true, 1, 4));
    const record = buildLmeReadAdmission(inputOf({ primary: all, treatment: all }));
    expect(record.verdict.placementStrong).toBe(false);
    expect(record.verdict.reason).toContain('does not clear');
  });

  it('refuses to recommend when the primary placement is unreadable', () => {
    const ids = tasks(10).map((task) => task.id);
    const primary = ids.map((id, index) => (index < 5 ? row(id, true, false, 0, 0) : row(id, true, true, 1, 4)));
    const treatment = ids.map((id) => row(id, true, true, 1, 4));
    const record = buildLmeReadAdmission(inputOf({ primary, treatment }, { minAdmittedShare: 0.1 }));
    expect(record.corpus.arms[0]?.placementReadable).toBe(false);
    expect(record.verdict.placementStrong).toBe(false);
    expect(record.verdict.reason).toContain('unreadable');
  });

  it('refuses to recommend when the sign does not replicate', () => {
    const ids = tasks(40).map((task) => task.id);
    const { primary } = baseRows();
    const treatment = ids.map((id, index) => (index < 20 ? row(id, false, true, 1, 4) : row(id, true, true, 4, 4)));
    const record = buildLmeReadAdmission(inputOf({ primary, treatment }));
    expect(record.verdict.replicated).toBe(false);
    expect(record.verdict.reason).toContain('fewer than 1 other arms');
  });

  it('refuses to recommend when the fresh contrast does not move placement as predicted', () => {
    const { primary } = baseRows();
    const ids = tasks(40).map((task) => task.id);
    const treatment = ids.map((id, index) =>
      index < 20 ? row(id, true, true, 1, 4) : row(id, index < 25, true, 4, 4),
    );
    const record = buildLmeReadAdmission(inputOf({ primary, treatment }));
    expect(record.verdict.replicated).toBe(true);
    expect(record.verdict.mechanismConsistent).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('rank marks difficulty');
  });

  it('treats zero discordant pairs as no mechanism evidence', () => {
    const ids = tasks(4).map((task) => task.id);
    const rows = ids.map((id, index) => row(id, index % 2 === 0, true, 1, 4));
    const record = buildLmeReadAdmission(inputOf({ primary: rows, treatment: rows }, { minAdmittedShare: 0.5 }));
    expect(record.mechanism.pairs).toBe(0);
    expect(record.mechanism.agreementShare).toBe(0);
    expect(record.mechanism.consistent).toBe(false);
  });

  it('counts an arm with no errors and no absent tasks without dividing by zero', () => {
    const ids = tasks(4).map((task) => task.id);
    const all = ids.map((id) => row(id, true, true, 1, 4));
    const record = buildLmeReadAdmission(
      inputOf({ primary: all, treatment: all }, { minAdmittedShare: 1 }),
    );
    const summary = record.corpus.arms[0];
    expect(summary?.readSideShareOfErrors).toBe(0);
    expect(summary?.accuracyGivenAbsent).toBe(0);
    expect(record.verdict.placementStrong).toBe(false);
  });

  it('counts an absent wrong task as a coverage error and an all-absent arm without dividing by zero', () => {
    const ids = tasks(4).map((task) => task.id);
    const primary = [
      row(ids[0] as string, false, false, 0, 0),
      ...ids.slice(1).map((id) => row(id, true, true, 1, 4)),
    ];
    const treatment = ids.map((id) => row(id, true, false, 0, 0));
    const record = buildLmeReadAdmission(inputOf({ primary, treatment }, { minAdmittedShare: 0.1 }));
    expect(record.corpus.arms[0]?.coverageErrors).toBe(1);
    expect(record.corpus.arms[0]?.readSideErrors).toBe(0);
    expect(record.corpus.arms[1]?.accuracyGivenAdmitted).toBe(0);
    expect(record.corpus.arms[1]?.meanRelativeRank).toBe(0);
    expect(record.corpus.arms[1]?.admittedPct).toBe(0);
  });

  it('prints false flags when the verdict does not hold', () => {
    const ids = tasks(4).map((task) => task.id);
    const primary = ids.map((id, index) => (index < 2 ? row(id, true, true, 1, 4) : row(id, false, true, 4, 4)));
    const treatment = ids.map((id, index) => (index < 2 ? row(id, false, true, 1, 4) : row(id, true, true, 4, 4)));
    const lines = lmeReadAdmissionLines(buildLmeReadAdmission(inputOf({ primary, treatment }, { minAdmittedShare: 0.1 })));
    expect(lines.some((line) => line.includes('dispatch false'))).toBe(true);
    expect(lines.some((line) => line.includes('replicated false'))).toBe(true);
  });

  it('prints one line per arm, type and the verdict', () => {
    const lines = lmeReadAdmissionLines(buildLmeReadAdmission(inputOf(baseRows())));
    expect(lines.some((line) => line.startsWith('metric: '))).toBe(true);
    expect(lines.filter((line) => line.startsWith('arm '))).toHaveLength(2);
    expect(lines.filter((line) => line.startsWith('type '))).toHaveLength(2);
    expect(lines.some((line) => line.includes('dispatch true'))).toBe(true);
    expect(lines.some((line) => line.includes('CNY 0'))).toBe(true);
  });
});

describe('validation', () => {
  function bad(mutate: (input: LmeReadAdmissionInput) => LmeReadAdmissionInput, pattern: RegExp): void {
    expect(() => buildLmeReadAdmission(mutate(inputOf(baseRows())))).toThrow(pattern);
  }

  it('rejects an empty or duplicated task list', () => {
    bad((input) => ({ ...input, tasks: [] }), /must not be empty/);
    bad((input) => ({ ...input, tasks: [...input.tasks, input.tasks[0] as LmeReadAdmissionTask] }), /must be unique/);
  });

  it('rejects fewer than two arms or duplicated arm ids', () => {
    bad((input) => ({ ...input, arms: [input.arms[0] as LmeReadAdmissionArm] }), /at least two arms/);
    bad((input) => ({ ...input, arms: [input.arms[0] as LmeReadAdmissionArm, input.arms[0] as LmeReadAdmissionArm] }), /arm ids must be unique/);
  });

  it('rejects a primary or treatment that is not another arm of the corpus', () => {
    bad((input) => ({ ...input, primary: 'ghost' }), /primary arm is not in the corpus/);
    bad((input) => ({ ...input, treatment: 'primary' }), /treatment arm must be another arm/);
    bad((input) => ({ ...input, treatment: 'ghost' }), /treatment arm must be another arm/);
  });

  it('rejects config values outside their ranges', () => {
    bad((input) => ({ ...input, config: { ...input.config, minAdmittedShare: 0 } }), /minAdmittedShare/);
    bad((input) => ({ ...input, config: { ...input.config, alpha: 1 } }), /alpha/);
    bad((input) => ({ ...input, config: { ...input.config, placementGapPp: 0 } }), /placementGapPp/);
    bad((input) => ({ ...input, config: { ...input.config, replicationArms: 2 } }), /replicationArms/);
    bad((input) => ({ ...input, config: { ...input.config, agreementShare: 0 } }), /agreementShare/);
    bad((input) => ({ ...input, config: { ...input.config, maxUnstructuredShare: -1 } }), /maxUnstructuredShare/);
    bad((input) => ({ ...input, config: { ...input.config, nextPairCny: 0 } }), /nextPairCny/);
  });

  it('rejects rows that do not line up with the task list', () => {
    bad(
      (input) => ({
        ...input,
        arms: [arm('primary', input.arms[0]!.rows.slice(0, 3)), input.arms[1] as LmeReadAdmissionArm],
      }),
      /has 3 rows for 40 tasks/,
    );
    bad(
      (input) => ({
        ...input,
        arms: [
          arm('primary', [row('wrong', true, true, 1, 4), ...input.arms[0]!.rows.slice(1)]),
          input.arms[1] as LmeReadAdmissionArm,
        ],
      }),
      /row 0 is task wrong/,
    );
  });

  it('rejects a rank outside the bullet count or an admitted flag that disagrees with it', () => {
    bad(
      (input) => ({
        ...input,
        arms: [arm('primary', [row('t00', true, true, 5, 4), ...input.arms[0]!.rows.slice(1)]), input.arms[1] as LmeReadAdmissionArm],
      }),
      /outside 0\.\.4/,
    );
    bad(
      (input) => ({
        ...input,
        arms: [arm('primary', [row('t00', true, false, 1, 4), ...input.arms[0]!.rows.slice(1)]), input.arms[1] as LmeReadAdmissionArm],
      }),
      /marks admitted=false with rank 1/,
    );
  });
});

describe('check', () => {
  it('accepts the record its own inputs build', () => {
    const input = inputOf(baseRows());
    const record = buildLmeReadAdmission(input);
    expect(() => checkLmeReadAdmission(record, input)).not.toThrow();
  });

  it('rejects a schema change, a source change and a drifted verdict', () => {
    const input = inputOf(baseRows());
    const record = buildLmeReadAdmission(input);
    expect(() => checkLmeReadAdmission({ ...record, schema: 'other' }, input)).toThrow(/schema mismatch/);
    expect(() =>
      checkLmeReadAdmission(record, { ...input, source: { ...input.source, sha256: 'b'.repeat(64) } }),
    ).toThrow(/source sha256 mismatch/);
    expect(() =>
      checkLmeReadAdmission({ ...record, verdict: { ...record.verdict, dispatchRecommended: false } }, input),
    ).toThrow(/drifted/);
  });
});

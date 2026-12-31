import { describe, expect, it } from 'vitest';
import {
  LME_FACT_LOCUS_METRIC,
  LME_FACT_LOCUS_SCHEMA,
  LME_LOCUS_MISSING_CLASSES,
  LME_LOCUS_TASK_CLASSES,
  LME_LOCUS_TOKEN_CLASSES,
  buildLmeFactLocus,
  checkLmeFactLocus,
  classifyToken,
  deriveLocusRows,
  isNumericToken,
  lmeFactLocusLines,
  taskClassOf,
  type LmeFactLocusArm,
  type LmeFactLocusConfig,
  type LmeFactLocusInput,
  type LmeFactLocusItem,
  type LmeFactLocusTask,
  type LmeLocusRow,
  type LmeLocusTaskClass,
  type LmeLocusToken,
  type LmeLocusTokenClass,
} from '../longmemeval-fact-locus.js';
import { tokenHash } from '../longmemeval-fact-coverage.js';

const SHA = 'e'.repeat(64);

const CONFIG: LmeFactLocusConfig = {
  truncationShareGate: 0.5,
  truncationGapPp: 10,
  truncationAlpha: 0.6,
  goldUnseenShareGate: 0.15,
  headTruncationGate: 0.5,
  replicationArms: 1,
  nextPairCny: 5.3237,
};

function countsOf(overrides: Partial<Record<LmeLocusTokenClass, number>> = {}): LmeLocusRow['counts'] {
  const base: Record<LmeLocusTokenClass, number> = {
    present: 1,
    truncated: 0,
    unretGold: 0,
    unretOther: 0,
    computed: 0,
    numeric: 0,
  };
  return { ...base, ...overrides };
}

function row(
  id: string,
  taskClass: LmeLocusTaskClass | 'unscored',
  dose: number | null,
  correct: boolean,
  counts = countsOf(),
): LmeLocusRow {
  return {
    id,
    type: taskClass === 'unscored' ? 'single-session-preference' : 'multi-session',
    abstention: false,
    dose,
    taskClass,
    counts,
    correct,
  };
}

function arm(id: string, rows: readonly LmeLocusRow[], name = `${id}-arm`): LmeFactLocusArm {
  return { id, arm: name, record: `eval/results/${id}.json`, sha256: SHA, rows };
}

/** 13 rows: full 4 (3 right), truncated 3 (1 right), one of each other class, one unscored. */
function baseRows(): LmeLocusRow[] {
  return [
    row('f0', 'full', 0, true),
    row('f1', 'full', 1, true),
    row('f2', 'full', 0, true),
    row('f3', 'full', 0, false),
    row('t0', 'truncated', 0, true, countsOf({ truncated: 1 })),
    row('t1', 'truncated', 0, false, countsOf({ truncated: 1 })),
    row('t2', 'truncated', 2, false, countsOf({ truncated: 1 })),
    row('g0', 'unretGold', 0, false, countsOf({ unretGold: 1 })),
    row('o0', 'unretOther', 0, true, countsOf({ unretOther: 1 })),
    row('c0', 'computed', 1, true, countsOf({ computed: 1 })),
    row('n0', 'numeric', 0, false, countsOf({ numeric: 1 })),
    row('u0', 'unscored', null, true, countsOf({ present: 0 })),
  ];
}

function inputOf(
  primary: readonly LmeLocusRow[] = baseRows(),
  treatment: readonly LmeLocusRow[] = baseRows(),
  config: Partial<LmeFactLocusConfig> = {},
  extraArms: readonly LmeFactLocusArm[] = [],
): LmeFactLocusInput {
  return {
    schema: LME_FACT_LOCUS_SCHEMA,
    source: { path: 'eval/fixtures/longmemeval-fact-locus.json', sha256: SHA },
    dataset: { name: 'LongMemEval-S', tasks: primary.length, releaseSha256: SHA },
    config: { ...CONFIG, ...config },
    primary: 'p',
    treatment: 'q',
    arms: [arm('p', primary), arm('q', treatment), ...extraArms],
  };
}

describe('token helpers', () => {
  it('flags digit, dollar and percent tokens as numeric', () => {
    expect(isNumericToken('12')).toBe(true);
    expect(isNumericToken('$50')).toBe(true);
    expect(isNumericToken('100%')).toBe(true);
    expect(isNumericToken('3rd')).toBe(false);
    expect(isNumericToken('coffee')).toBe(false);
  });

  it('classifies a token in the registered order', () => {
    const token: LmeLocusToken = { hash: tokenHash('x'), numeric: false, sessions: ['answer_a'] };
    expect(classifyToken(token, new Set([tokenHash('x')]), '', ['answer_a'])).toBe('present');
    expect(
      classifyToken({ hash: token.hash, numeric: true, sessions: [] }, new Set(), '', ['answer_a']),
    ).toBe('numeric');
    expect(classifyToken(token, new Set(), '(answer_a) text', ['answer_a'])).toBe('truncated');
    expect(classifyToken(token, new Set(), '(other) text', ['answer_a'])).toBe('unretGold');
    expect(
      classifyToken({ hash: token.hash, numeric: false, sessions: ['other'] }, new Set(), '', ['answer_a']),
    ).toBe('unretOther');
    expect(
      classifyToken({ hash: token.hash, numeric: false, sessions: [] }, new Set(), '', ['answer_a']),
    ).toBe('computed');
  });

  it('picks the task class by fixed precedence and full when nothing is missing', () => {
    expect(taskClassOf(countsOf())).toBe('full');
    expect(taskClassOf(countsOf({ numeric: 1 }))).toBe('numeric');
    expect(taskClassOf(countsOf({ numeric: 1, computed: 1 }))).toBe('computed');
    expect(taskClassOf(countsOf({ computed: 1, unretOther: 1 }))).toBe('unretOther');
    expect(taskClassOf(countsOf({ unretOther: 1, unretGold: 1 }))).toBe('unretGold');
    expect(taskClassOf(countsOf({ unretGold: 1, truncated: 1 }))).toBe('truncated');
  });
});

describe('deriving locus rows', () => {
  function task(id: string, tokens: readonly LmeLocusToken[], overrides: Partial<LmeFactLocusTask> = {}): LmeFactLocusTask {
    return { id, type: 'multi-session', answerSessions: ['answer_a'], abstention: false, tokens, ...overrides };
  }
  function token(word: string, sessions: readonly string[] = [], numeric = false): LmeLocusToken {
    return { hash: tokenHash(word), numeric, sessions };
  }
  function item(id: string, rendered: string, correct: boolean): LmeFactLocusItem {
    return { id, rendered, correct };
  }

  it('derives every token class, the task class, the dose and the unscored population', () => {
    const facts = '- [2023/01/01 (Sun) 00:00] (answer_a) user: alpha';
    const other = '- [2023/01/02 (Mon) 00:00] (other_x) user: noise';
    const bare = '- [2023/01/02 (Mon) 00:00] (unrelated) user: noise';
    const tasks: LmeFactLocusTask[] = [
      task('present', [token('alpha', ['answer_a'])]),
      task('trunc', [token('alpha', ['answer_a']), token('beta', ['answer_a'])]),
      task('gold', [token('beta', ['answer_a'])]),
      task('other', [token('gamma', ['other_x'])]),
      task('computed', [token('delta')]),
      task('numeric', [token('$12', [], true)]),
      task('abstain', [token('alpha', ['answer_a'])], { abstention: true }),
      task('pref', [token('alpha', ['answer_a'])], { type: 'single-session-preference' }),
      task('empty', []),
    ];
    const items: LmeFactLocusItem[] = [
      item('present', `${other}\n${facts}`, true),
      item('trunc', `${other}\n${facts}`, false),
      item('gold', other, false),
      item('other', bare, true),
      item('computed', other, true),
      item('numeric', other, false),
      item('abstain', facts, true),
      item('pref', facts, true),
      item('empty', facts, true),
    ];
    const rows = deriveLocusRows(tasks, items);
    const byId = new Map(rows.map((entry) => [entry.id, entry] as const));
    expect(rows.map((entry) => entry.taskClass)).toEqual([
      'full',
      'truncated',
      'unretGold',
      'unretOther',
      'computed',
      'numeric',
      'unscored',
      'unscored',
      'unscored',
    ]);
    expect(byId.get('present')?.counts.present).toBe(1);
    expect(byId.get('present')?.dose).toBe(1);
    expect(byId.get('trunc')?.counts).toEqual(countsOf({ present: 1, truncated: 1 }));
    expect(byId.get('trunc')?.dose).toBe(1);
    expect(byId.get('gold')?.dose).toBeNull();
    expect(byId.get('numeric')?.counts.numeric).toBe(1);
    expect(byId.get('numeric')?.counts.present).toBe(0);
    expect(byId.get('abstain')?.counts.present).toBe(0);
  });

  it('reads dose zero when the gold marker is the first bullet', () => {
    const taskOne: LmeFactLocusTask = task('t', [token('alpha', ['answer_a'])]);
    const rows = deriveLocusRows(
      [taskOne],
      [item('t', '- [2023/01/01 (Sun) 00:00] (answer_a) user: alpha', true)],
    );
    expect(rows[0]?.dose).toBe(0);
    expect(rows[0]?.taskClass).toBe('full');
  });

  it('throws when an arm has no item for a task', () => {
    const tasks: LmeFactLocusTask[] = [task('missing', [token('alpha', [])])];
    expect(() => deriveLocusRows(tasks, [])).toThrow(/arm has no item for task missing/);
  });

  it('exposes the registered class lists in reporting order', () => {
    expect(LME_LOCUS_TOKEN_CLASSES).toEqual([
      'present',
      'truncated',
      'unretGold',
      'unretOther',
      'computed',
      'numeric',
    ]);
    expect(LME_LOCUS_TASK_CLASSES).toEqual([
      'truncated',
      'unretGold',
      'unretOther',
      'computed',
      'numeric',
      'full',
    ]);
    expect(LME_LOCUS_MISSING_CLASSES).toEqual(['truncated', 'unretGold', 'unretOther', 'computed']);
  });
});

describe('summarising and judging an arm corpus', () => {
  it('recomputes every summary field on the base corpus', () => {
    const record = buildLmeFactLocus(inputOf());
    expect(record.schema).toBe(LME_FACT_LOCUS_SCHEMA);
    expect(record.metric).toBe(LME_FACT_LOCUS_METRIC);
    expect(record.corpus.tasks).toBe(12);
    const primary = record.corpus.arms[0];
    expect(primary?.tasks).toBe(12);
    expect(primary?.correct).toBe(7);
    expect(primary?.accuracyPp).toBe(58.33);
    expect(primary?.unscored).toBe(1);
    expect(primary?.taskClasses).toEqual({
      truncated: 3,
      unretGold: 1,
      unretOther: 1,
      computed: 1,
      numeric: 1,
      full: 4,
    });
    expect(primary?.missingTasks).toBe(6);
    expect(primary?.taskShares).toEqual({
      truncated: 0.5,
      unretGold: 0.1667,
      unretOther: 0.1667,
      computed: 0.1667,
    });
    expect(primary?.missingTokens).toBe(6);
    expect(primary?.tokenShares.truncated).toBe(0.5);
    expect(primary?.tokenClasses).toEqual({
      present: 11,
      truncated: 3,
      unretGold: 1,
      unretOther: 1,
      computed: 1,
      numeric: 1,
    });
    expect(primary?.buckets.full).toEqual({ tasks: 4, correct: 3, accuracyPp: 75 });
    expect(primary?.buckets.truncated).toEqual({ tasks: 3, correct: 1, accuracyPp: 33.33 });
    expect(primary?.truncationGapPp).toBe(41.67);
    expect(primary?.truncationFisherP).toBeGreaterThan(0.05);
    expect(primary?.taskVector).toBe('3/1/1/1/1/4');
    expect(primary?.headErrors).toEqual({
      total: 4,
      full: 1,
      truncated: 1,
      unretGold: 1,
      unretOther: 0,
      computed: 0,
      numeric: 1,
      missing: 2,
      truncatedShare: 0.5,
    });
    expect(record.structural).toEqual({ vectors: ['3/1/1/1/1/4'], identical: true });
    expect(record.verdict).toMatchObject({
      truncationDominant: true,
      truncationCostly: true,
      goldUnseenRare: false,
      headErrorsTruncated: true,
      replicated: true,
      dispatchRecommended: false,
      nextPairCny: 5.3237,
    });
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
  });

  it('keeps probabilities below one in a million in four significant digits', () => {
    const primary: LmeLocusRow[] = [
      ...Array.from({ length: 20 }, (_, index) => row(`f${index}`, 'full', 1, true)),
      ...Array.from({ length: 20 }, (_, index) => row(`t${index}`, 'truncated', 1, false, countsOf({ truncated: 1 }))),
    ];
    const record = buildLmeFactLocus(inputOf(primary, primary));
    const first = record.corpus.arms[0];
    expect(first?.truncationGapPp).toBe(100);
    expect(first?.truncationFisherP).toBeLessThan(1e-6);
    expect(first?.truncationFisherP).toBeGreaterThan(0);
    expect(record.verdict.truncationDominant).toBe(true);
    expect(record.verdict.truncationCostly).toBe(true);
  });

  it('reads gold-session misses as rare once their share is at or below the gate', () => {
    const primary: LmeLocusRow[] = [
      ...Array.from({ length: 6 }, (_, index) => row(`t${index}`, 'truncated', 1, true, countsOf({ truncated: 1 }))),
      row('g0', 'unretGold', 1, false, countsOf({ unretGold: 1 })),
    ];
    const record = buildLmeFactLocus(inputOf(primary, primary, { goldUnseenShareGate: 0.15 }));
    expect(record.corpus.arms[0]?.taskShares.unretGold).toBe(0.1429);
    expect(record.verdict.goldUnseenRare).toBe(true);
  });

  it('reports no truncation gradient when the truncated bucket is empty or the gap is small', () => {
    const primary: LmeLocusRow[] = [
      row('f0', 'full', 1, true),
      row('n0', 'numeric', 1, false, countsOf({ numeric: 1 })),
    ];
    const record = buildLmeFactLocus(inputOf(primary, primary));
    const first = record.corpus.arms[0];
    expect(first?.missingTokens).toBe(0);
    expect(first?.missingTasks).toBe(0);
    expect(first?.tokenShares.truncated).toBe(0);
    expect(first?.taskShares.truncated).toBe(0);
    expect(first?.buckets.truncated).toEqual({ tasks: 0, correct: 0, accuracyPp: 0 });
    expect(first?.truncationFisherP).toBe(1);
    expect(first?.headErrors.truncatedShare).toBe(0);
    expect(record.verdict.truncationDominant).toBe(false);
    expect(record.verdict.truncationCostly).toBe(false);
    expect(record.verdict.headErrorsTruncated).toBe(false);
    expect(record.verdict.replicated).toBe(false);
  });

  it('does not replicate when the other arm is dominated by another class', () => {
    const treatment: LmeLocusRow[] = [
      row('f0', 'full', 0, true),
      row('o0', 'unretOther', 0, false, countsOf({ unretOther: 2 })),
      row('o1', 'unretOther', 0, false, countsOf({ unretOther: 1 })),
    ];
    const primary: LmeLocusRow[] = [
      row('f0', 'full', 0, true),
      row('t0', 'truncated', 0, true, countsOf({ truncated: 1 })),
      row('t1', 'truncated', 0, false, countsOf({ truncated: 1 })),
    ];
    const record = buildLmeFactLocus(inputOf(primary, treatment));
    expect(record.corpus.arms[1]?.taskClasses.unretOther).toBe(2);
    expect(record.verdict.replicated).toBe(false);
    expect(record.structural.identical).toBe(false);
    expect(record.structural.vectors).toEqual(['2/0/0/0/0/1', '0/0/2/0/0/1']);
  });

  it('rejects a schema mismatch, a missing primary or an unhealthy treatment arm', () => {
    const good = inputOf();
    expect(() => buildLmeFactLocus({ ...good, schema: 'other' })).toThrow(/schema mismatch/);
    expect(() => buildLmeFactLocus({ ...good, primary: 'absent' })).toThrow(/primary arm is not in the corpus/);
    expect(() => buildLmeFactLocus({ ...good, treatment: 'absent' })).toThrow(/treatment arm must be another arm/);
    expect(() => buildLmeFactLocus({ ...good, treatment: 'p' })).toThrow(/treatment arm must be another arm/);
  });

  it('checks a record against its inputs and names every drift', () => {
    const input = inputOf();
    const record = buildLmeFactLocus(input);
    expect(() => checkLmeFactLocus(record, input)).not.toThrow();
    expect(() =>
      checkLmeFactLocus({ ...record, schema: 'other' }, input),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkLmeFactLocus(
        { ...record, source: { path: record.source.path, sha256: 'f'.repeat(64) } },
        input,
      ),
    ).toThrow(/source sha256 mismatch/);
    expect(() =>
      checkLmeFactLocus(
        { ...record, verdict: { ...record.verdict, dispatchRecommended: true } },
        input,
      ),
    ).toThrow(/record drifted from inputs/);
  });

  it('renders one line per arm plus the structural, verdict and cost lines', () => {
    const record = buildLmeFactLocus(inputOf());
    const lines = lmeFactLocusLines(record);
    expect(lines[0]).toBe(`metric: ${LME_FACT_LOCUS_METRIC}`);
    expect(lines[1]).toContain('12 tasks, 2 committed arms, primary p');
    expect(lines[2]).toContain('arm p: p-arm acc 58.33 (7/12)');
    expect(lines[2]).toContain('missing-fact tasks 6 truncated 3 (0.5)');
    expect(lines[2]).toContain('gap 41.67 pp');
    expect(lines[2]).toContain('headErrors missing 2 truncated 1 (0.5)');
    const structural = lines.find((line) => line.startsWith('structural:'));
    expect(structural).toBe('structural: 1 distinct task vector(s), identical true');
    const verdict = lines.find((line) => line.startsWith('verdict:'));
    expect(verdict).toContain('truncationDominant true, truncationCostly true, goldUnseenRare false');
    expect(verdict).toContain('headErrorsTruncated true, replicated true, dispatch false');
    expect(lines.at(-1)).toBe('cost: CNY 0, 0 calls');
  });

  it('renders false flags when the verdict is refused on every gate', () => {
    const primary: LmeLocusRow[] = [
      row('f0', 'full', 1, true),
      row('g0', 'unretGold', 1, false, countsOf({ unretGold: 1 })),
    ];
    const record = buildLmeFactLocus(inputOf(primary, primary));
    const verdict = lmeFactLocusLines(record).find((line) => line.startsWith('verdict:')) ?? '';
    expect(verdict).toContain('truncationDominant false, truncationCostly false, goldUnseenRare false');
    expect(verdict).toContain('headErrorsTruncated false, replicated false, dispatch false');
  });
});

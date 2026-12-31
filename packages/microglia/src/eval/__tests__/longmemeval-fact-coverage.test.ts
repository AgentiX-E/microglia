import { describe, expect, it } from 'vitest';
import {
  LME_COVERAGE_CLASSES,
  LME_FACT_COVERAGE_METRIC,
  LME_FACT_COVERAGE_SCHEMA,
  buildLmeFactCoverage,
  checkLmeFactCoverage,
  contentTokens,
  deriveCoverageRows,
  lmeFactCoverageLines,
  tokenHash,
  type LmeFactCoverageArm,
  type LmeFactCoverageConfig,
  type LmeFactCoverageInput,
  type LmeFactCoverageItem,
  type LmeFactCoverageRow,
  type LmeFactCoverageTask,
} from '../longmemeval-fact-coverage.js';

const SHA = 'd'.repeat(64);

const CONFIG: LmeFactCoverageConfig = {
  coverageGapPp: 30,
  coverageAlpha: 0.5,
  replicationArms: 1,
  headMissingGate: 0.5,
  nextPairCny: 5.3237,
};

function goldenTokens(...words: string[]): { answerTokens: number; answerTokenHashes: string[] } {
  const hashes = [...new Set(words.map(tokenHash))].sort();
  return { answerTokens: hashes.length, answerTokenHashes: hashes };
}

function taskOf(id: string, words: string[], overrides: Partial<LmeFactCoverageTask> = {}): LmeFactCoverageTask {
  return {
    id,
    type: 'multi-session',
    answerSessions: ['answer_a'],
    abstention: false,
    ...goldenTokens(...words),
    ...overrides,
  };
}

function pack(dose: number, facts: string): string {
  const lines: string[] = [];
  for (let index = 0; index < dose; index += 1) lines.push(`- [2023/01/01 (Sun) 00:0${index}] (other_${index}) user: noise`);
  lines.push(`- [2023/01/02 (Mon) 00:00] (answer_a) user: ${facts}`);
  return lines.join('\n');
}

function row(id: string, coverage: LmeFactCoverageRow['coverage'], dose: number | null, correct: boolean): LmeFactCoverageRow {
  return { id, type: 'multi-session', abstention: false, dose, coverage, correct };
}

function arm(id: string, rows: readonly LmeFactCoverageRow[], name = `${id}-arm`): LmeFactCoverageArm {
  return { id, arm: name, record: `eval/results/${id}.json`, sha256: SHA, rows };
}

function inputOf(
  rows: { primary: readonly LmeFactCoverageRow[]; treatment: readonly LmeFactCoverageRow[] },
  config: Partial<LmeFactCoverageConfig> = {},
  extraArms: readonly LmeFactCoverageArm[] = [],
  tasksCount = 12,
): LmeFactCoverageInput {
  return {
    schema: LME_FACT_COVERAGE_SCHEMA,
    source: { path: 'eval/fixtures/longmemeval-fact-coverage.json', sha256: SHA },
    dataset: { name: 'LongMemEval-S', tasks: tasksCount, releaseSha256: SHA },
    config: { ...CONFIG, ...config },
    primary: 'p',
    treatment: 'q',
    tasks: Array.from({ length: tasksCount }, (_, index) => ({
      id: `t${index}`,
      type: 'multi-session',
      answerSessions: ['answer_a'],
      abstention: false,
      answerTokens: 0,
      answerTokenHashes: [],
    })),
    arms: [arm('p', rows.primary), arm('q', rows.treatment), ...extraArms],
  };
}

/** 12 tasks: 6 full (4 right), 4 partial (2 right), 2 none (0 right); head errors mix all three. */
function baseRows(): { primary: LmeFactCoverageRow[]; treatment: LmeFactCoverageRow[] } {
  const primary: LmeFactCoverageRow[] = [
    row('a0', 'full', 0, true),
    row('a1', 'full', 1, true),
    row('a2', 'full', 0, true),
    row('a3', 'full', 2, true),
    row('a4', 'full', 0, false),
    row('a5', 'full', 1, false),
    row('a6', 'partial', 0, true),
    row('a7', 'partial', 0, true),
    row('a8', 'partial', 0, false),
    row('a9', 'partial', 3, false),
    row('a10', 'none', 0, false),
    row('a11', 'none', null, false),
  ];
  const treatment = primary.map((entry) => ({ ...entry }));
  return { primary, treatment };
}

describe('content tokens', () => {
  it('keeps value-bearing tokens and drops stopwords, short tokens and punctuation', () => {
    expect(contentTokens("It's in a shoe rack, 100% of $50 in 2023!")).toEqual(['shoe', 'rack', '100%', '$50', '2023']);
    expect(contentTokens('Café crème brûlée')).toEqual(['cafe', 'creme', 'brulee']);
    expect(contentTokens('to of in a')).toEqual([]);
  });

  it('hashes a token to a stable 64-hex digest', () => {
    expect(tokenHash('sneakers')).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash('sneakers')).toBe(tokenHash('sneakers'));
    expect(tokenHash('sneakers')).not.toBe(tokenHash('sneaker'));
  });
});

describe('deriving coverage rows', () => {
  it('assigns full, partial, none and unscored, and the dose from the pack', () => {
    const tasks: LmeFactCoverageTask[] = [
      taskOf('t0', ['sneakers']),
      taskOf('t1', ['sneakers', 'closet']),
      taskOf('t2', ['sneakers']),
      taskOf('t3', ['sneakers'], { abstention: true }),
      taskOf('t4', ['sneakers'], { type: 'single-session-preference' }),
      taskOf('t5', []),
      taskOf('t6', ['sneakers']),
    ];
    const items: LmeFactCoverageItem[] = [
      { id: 't0', rendered: pack(0, 'the sneakers are here'), correct: true },
      { id: 't1', rendered: pack(1, 'the sneakers are here'), correct: false },
      { id: 't2', rendered: pack(2, 'nothing relevant'), correct: false },
      { id: 't3', rendered: pack(0, 'sneakers'), correct: false },
      { id: 't4', rendered: pack(0, 'sneakers'), correct: false },
      { id: 't5', rendered: pack(0, 'sneakers'), correct: false },
      { id: 't6', rendered: '- [2023/01/01 (Sun) 00:00] (other_0) user: no marker', correct: false },
    ];
    const rows = deriveCoverageRows(tasks, items);
    expect(rows.map((entry) => [entry.id, entry.coverage, entry.dose, entry.correct])).toEqual([
      ['t0', 'full', 0, true],
      ['t1', 'partial', 1, false],
      ['t2', 'none', 2, false],
      ['t3', 'unscored', 0, false],
      ['t4', 'unscored', 0, false],
      ['t5', 'unscored', 0, false],
      ['t6', 'none', null, false],
    ]);
    expect(rows[0]?.type).toBe('multi-session');
    expect(rows[0]?.abstention).toBe(false);
  });

  it('refuses an arm that is missing a task', () => {
    expect(() => deriveCoverageRows([taskOf('t0', ['sneakers'])], [])).toThrow(/arm has no item for task t0/);
  });
});

describe('summarising the corpus', () => {
  it('publishes buckets, the gap, the vector, the head errors and the verdict flags', () => {
    const { primary, treatment } = baseRows();
    const record = buildLmeFactCoverage(inputOf({ primary, treatment }));
    const head = record.corpus.arms[0];
    expect(record.schema).toBe(LME_FACT_COVERAGE_SCHEMA);
    expect(record.metric).toBe(LME_FACT_COVERAGE_METRIC);
    expect([...LME_COVERAGE_CLASSES]).toEqual(['full', 'partial', 'none']);
    expect(head?.tasks).toBe(12);
    expect(head?.admitted).toBe(11);
    expect(head?.absent).toBe(1);
    expect(head?.unscored).toBe(0);
    expect(head?.buckets.full).toEqual({ tasks: 6, correct: 4, accuracyPp: 66.67 });
    expect(head?.accuracyPp).toBe(50);
    expect(head?.buckets.partial).toEqual({ tasks: 4, correct: 2, accuracyPp: 50 });
    expect(head?.buckets.none).toEqual({ tasks: 2, correct: 0, accuracyPp: 0 });
    expect(head?.coverageGapPp).toBe(66.67);
    expect(head?.coverageFisherP).toBe(0.428571);
    expect(head?.coverageVector).toBe('6/4/2');
    expect(head?.headErrors).toEqual({
      answerableErrors: 3,
      fullErrors: 1,
      partialErrors: 1,
      noneErrors: 1,
      notFullShare: 0.6667,
    });
    expect(record.structural).toEqual({ vectors: ['6/4/2'], identical: true });
    expect(record.verdict.coverageGradient).toBe(true);
    expect(record.verdict.replicated).toBe(true);
    expect(record.verdict.headFactMissing).toBe(true);
    expect(record.verdict.coverageStructural).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('2/3 head errors not full');
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
  });

  it('reports a different coverage vector across arms and a failed gradient', () => {
    const { primary } = baseRows();
    const treatment: LmeFactCoverageRow[] = primary.map((entry) => ({ ...entry, coverage: 'full', correct: true }));
    const record = buildLmeFactCoverage(inputOf({ primary, treatment }, { replicationArms: 2 }));
    expect(record.structural.vectors).toHaveLength(2);
    expect(record.structural.identical).toBe(false);
    expect(record.verdict.coverageStructural).toBe(false);
    expect(record.verdict.replicated).toBe(false);
  });

  it('handles an arm with no answerable errors and no none bucket', () => {
    const rows = [
      row('a0', 'full', 0, true),
      row('a1', 'full', 1, true),
    ];
    const record = buildLmeFactCoverage(inputOf({ primary: rows, treatment: rows }, {}, [], 2));
    const head = record.corpus.arms[0];
    expect(head?.buckets.none).toEqual({ tasks: 0, correct: 0, accuracyPp: 0 });
    expect(head?.headErrors).toEqual({
      answerableErrors: 0,
      fullErrors: 0,
      partialErrors: 0,
      noneErrors: 0,
      notFullShare: 0,
    });
    expect(head?.coverageGapPp).toBe(100);
    expect(record.verdict.headFactMissing).toBe(false);
    expect(record.verdict.coverageGradient).toBe(false);
  });

  it('keeps a tiny probability at four significant digits', () => {
    const primary = [
      ...Array.from({ length: 20 }, (_, index) => row(`f${index}`, 'full', 0, true)),
      ...Array.from({ length: 20 }, (_, index) => row(`n${index}`, 'none', 0, false)),
    ];
    const record = buildLmeFactCoverage(inputOf({ primary, treatment: primary }, {}, [], 40));
    const head = record.corpus.arms[0];
    expect(head?.coverageFisherP).toBeLessThan(1e-6);
    expect(head?.coverageFisherP).toBeGreaterThan(0);
    expect(head?.coverageGapPp).toBe(100);
  });
});

describe('validation', () => {
  it('rejects a schema, a missing primary and a treatment equal to the primary', () => {
    const { primary, treatment } = baseRows();
    expect(() => buildLmeFactCoverage({ ...inputOf({ primary, treatment }), schema: 'other/1' })).toThrow(/schema mismatch/);
    expect(() => buildLmeFactCoverage({ ...inputOf({ primary, treatment }), primary: 'nope' })).toThrow(
      /primary arm is not in the corpus/,
    );
    expect(() => buildLmeFactCoverage({ ...inputOf({ primary, treatment }), treatment: 'p' })).toThrow(
      /treatment arm must be another arm/,
    );
    expect(() => buildLmeFactCoverage({ ...inputOf({ primary, treatment }), treatment: 'nope' })).toThrow(
      /treatment arm must be another arm/,
    );
  });

  it('check recomputes and rejects a drifted record', () => {
    const { primary, treatment } = baseRows();
    const input = inputOf({ primary, treatment });
    const record = buildLmeFactCoverage(input);
    expect(() => checkLmeFactCoverage(record, input)).not.toThrow();
    expect(() => checkLmeFactCoverage({ ...record, schema: 'other/1' }, input)).toThrow(/schema mismatch/);
    expect(() =>
      checkLmeFactCoverage({ ...record, source: { path: record.source.path, sha256: 'e'.repeat(64) } }, input),
    ).toThrow(/source sha256 mismatch/);
    expect(() =>
      checkLmeFactCoverage({ ...record, verdict: { ...record.verdict, headFactMissing: false } }, input),
    ).toThrow(/record drifted/);
  });
});

describe('lines', () => {
  it('prints one line per arm, the structural line and the verdict', () => {
    const { primary, treatment } = baseRows();
    const lines = lmeFactCoverageLines(buildLmeFactCoverage(inputOf({ primary, treatment })));
    expect(lines[0]).toBe(`metric: ${LME_FACT_COVERAGE_METRIC}`);
    expect(lines[1]).toContain('12 tasks, 2 committed arms, primary p');
    expect(lines[2]).toContain('arm p: p-arm acc 50 (6/12)');
    expect(lines[2]).toContain('vector 6/4/2');
    expect(lines.some((line) => line.includes('structural: 1 distinct coverage vector(s), identical true'))).toBe(true);
    expect(lines.some((line) => line.includes('dispatch false'))).toBe(true);
    expect(lines.some((line) => line.includes('cost: CNY 0, 0 calls'))).toBe(true);
  });
});

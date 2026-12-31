import { describe, expect, it } from 'vitest';
import {
  LME_SUBMISSION_CARD_PATH,
  LME_SUBMISSION_METRIC,
  LME_SUBMISSION_SCHEMA,
  buildLmeSubmission,
  checkLmeSubmission,
  lmeSubmissionLines,
  submissionCard,
  type LmeSubmissionArm,
  type LmeSubmissionInput,
} from '../longmemeval-submission.js';

const SHA = 'a'.repeat(64);

function arm(id: string, extra: Partial<LmeSubmissionArm> = {}): LmeSubmissionArm {
  return {
    id,
    arm: `${id}-layer`,
    record: `eval/results/${id}.json`,
    sha256: SHA,
    tasks: 10,
    correct: 8,
    cny: 0.5,
    calls: 20,
    ...extra,
  };
}

function input(overrides: Partial<LmeSubmissionInput> = {}): LmeSubmissionInput {
  return {
    schema: LME_SUBMISSION_SCHEMA,
    source: { path: 'eval/fixtures/longmemeval-read-admission.json', sha256: SHA },
    dataset: {
      name: 'LongMemEval-S',
      release: 'cleaned release',
      tasks: 10,
      fixtureSha256: SHA,
      columns: ['id', 'type', 'answerSessions'],
      types: [
        { type: 'multi-session', tasks: 6 },
        { type: 'temporal-reasoning', tasks: 4 },
      ],
    },
    model: 'deepseek-flash',
    judge: true,
    arms: [arm('a'), arm('b', { correct: 6, cny: 1.5 })],
    ...overrides,
  };
}

describe('build', () => {
  it('builds one row per arm, the cost totals and the dataset card digest', () => {
    const record = buildLmeSubmission(input());
    expect(record.metric).toBe(LME_SUBMISSION_METRIC);
    expect(record.board).toEqual({
      name: 'LongMemEval-S judge accuracy',
      metric: 'judge accuracy over 500 tasks',
      split: 'official 500-task split',
      officialSubmission: false,
      claimed: false,
    });
    expect(record.arms.map((row) => row.accuracyPp)).toEqual([80, 60]);
    expect(record.arms[0]?.cnyPerTask).toBe(0.05);
    expect(record.cost).toEqual({ cny: 2, calls: 40 });
    expect(record.cardPath).toBe(LME_SUBMISSION_CARD_PATH);
    expect(record.cardSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(record.limitations.some((line) => line.includes('officialSubmission'))).toBe(true);
  });

  it('renders a dataset card that names every type and arm', () => {
    const record = buildLmeSubmission(input());
    const card = submissionCard(record.dataset, record.arms);
    expect(card).toContain('pretty_name: microglia LongMemEval-S derived task metadata');
    expect(card).toContain('| `multi-session` | 6 |');
    expect(card).toContain('| `a` | `a-layer` | 8/10 | 80 | 0.5 |');
    expect(card).toContain('officialSubmission');
    expect(card).toContain('| `answerSessions` |');
  });

  it('prints one line per arm and the totals', () => {
    const lines = lmeSubmissionLines(buildLmeSubmission(input()));
    expect(lines[0]).toBe(`metric: ${LME_SUBMISSION_METRIC}`);
    expect(lines.filter((line) => line.startsWith('arm '))).toHaveLength(2);
    expect(lines.some((line) => line.startsWith('cost: CNY 2, 40 calls'))).toBe(true);
    expect(lines.some((line) => line.includes('officialSubmission false'))).toBe(true);
    expect(lines.some((line) => line.startsWith('card: submission/longmemeval-s/README.md'))).toBe(true);
  });

  it('accepts an arm that answered every task or none of them', () => {
    const record = buildLmeSubmission(
      input({ arms: [arm('full', { correct: 10 }), arm('none', { correct: 0, cny: 0, calls: 0 })] }),
    );
    expect(record.arms[0]?.accuracyPp).toBe(100);
    expect(record.arms[1]?.accuracyPp).toBe(0);
  });
});

describe('validation', () => {
  function bad(overrides: Partial<LmeSubmissionInput>, pattern: RegExp): void {
    expect(() => buildLmeSubmission(input(overrides))).toThrow(pattern);
  }

  it('rejects a malformed fixture digest, zero tasks or a missing column', () => {
    const base = input().dataset;
    bad({ dataset: { ...base, fixtureSha256: 'nope' } }, /fixtureSha256/);
    bad({ dataset: { ...base, tasks: 0, types: [] } }, /tasks must be positive/);
    bad({ dataset: { ...base, columns: ['id', 'type'] } }, /answerSessions/);
  });

  it('rejects types that do not add up to the dataset size', () => {
    const base = input().dataset;
    bad({ dataset: { ...base, types: [{ type: 'multi-session', tasks: 9 }] } }, /sum to 9 tasks/);
  });

  it('rejects an empty, duplicated or mismatched arm list', () => {
    bad({ arms: [] }, /at least one arm/);
    bad({ arms: [arm('a'), arm('a')] }, /arm ids must be unique/);
    bad({ arms: [arm('a', { tasks: 9 })] }, /scored 9 tasks/);
    bad({ arms: [arm('a', { correct: 11 })] }, /answers 11 of 10/);
    bad({ arms: [arm('a', { correct: -1 })] }, /answers -1 of 10/);
    bad({ arms: [arm('a', { cny: -1 })] }, /negative bill/);
    bad({ arms: [arm('a', { calls: -1 })] }, /negative bill/);
  });
});

describe('check', () => {
  it('accepts the record its own inputs build', () => {
    const source = input();
    const record = buildLmeSubmission(source);
    expect(() => checkLmeSubmission(record, source)).not.toThrow();
  });

  it('rejects a schema change, a source change and a drifted reading', () => {
    const source = input();
    const record = buildLmeSubmission(source);
    expect(() => checkLmeSubmission({ ...record, schema: 'other' }, source)).toThrow(/schema mismatch/);
    expect(() =>
      checkLmeSubmission(record, { ...source, source: { ...source.source, sha256: 'b'.repeat(64) } }),
    ).toThrow(/source sha256 mismatch/);
    expect(() =>
      checkLmeSubmission({ ...record, board: { ...record.board, claimed: true } }, source),
    ).toThrow(/drifted/);
  });
});

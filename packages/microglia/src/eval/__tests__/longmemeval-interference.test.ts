import { describe, expect, it } from 'vitest';
import {
  LME_DOSE_BUCKETS,
  LME_INTERFERENCE_METRIC,
  LME_INTERFERENCE_SCHEMA,
  buildLmeInterference,
  checkLmeInterference,
  deriveInterferenceRows,
  doseBucket,
  errorClass,
  lmeInterferenceLines,
  type LmeInterferenceArm,
  type LmeInterferenceConfig,
  type LmeInterferenceInput,
  type LmeInterferenceRow,
  type LmeInterferenceItem,
} from '../longmemeval-interference.js';
import type { LmeReadAdmissionTask } from '../longmemeval-read-admission.js';

const SHA = 'b'.repeat(64);

const CONFIG: LmeInterferenceConfig = {
  k0ShareGate: 0.7,
  doseGapPp: 10,
  doseAlpha: 0.01,
  replicationArms: 1,
  orderCausalGapPp: 10,
  orderCausalAlpha: 0.05,
  nextPairCny: 5.3237,
};

function tasks(count: number): LmeReadAdmissionTask[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${String(index).padStart(2, '0')}`,
    type: index % 2 === 0 ? 'multi-session' : 'temporal-reasoning',
    answerSessions: ['answer_a'],
  }));
}

/** A rendered pack with `dose` non-gold bullets in front of the gold bullet (absent when null). */
function pack(dose: number | null): string {
  const lines: string[] = [];
  const count = dose ?? 3;
  for (let index = 0; index < count; index += 1) {
    lines.push(`- [2023/01/01 (Sun) 0${index}:00] (other_${index}) user: mention ${index}`);
  }
  if (dose !== null) lines.push('- [2023/01/02 (Mon) 00:00] (answer_a) user: the gold fact');
  return lines.join('\n');
}

function row(
  id: string,
  correct: boolean,
  dose: number | null,
  type = 'multi-session',
  abstention = false,
): LmeInterferenceRow {
  return { id, type, abstention, dose, bullets: 4, correct };
}

function arm(id: string, rows: readonly LmeInterferenceRow[], name = `${id}-arm`): LmeInterferenceArm {
  return { id, arm: name, record: `eval/results/${id}.json`, sha256: SHA, rows };
}

function inputOf(
  rows: { primary: readonly LmeInterferenceRow[]; treatment: readonly LmeInterferenceRow[] },
  config: Partial<LmeInterferenceConfig> = {},
  extraArms: readonly LmeInterferenceArm[] = [],
): LmeInterferenceInput {
  const list = tasks(Math.max(rows.primary.length, rows.treatment.length));
  return {
    schema: LME_INTERFERENCE_SCHEMA,
    source: { path: 'eval/fixtures/longmemeval-read-admission.json', sha256: SHA },
    dataset: { name: 'LongMemEval-S', tasks: list.length, fixtureSha256: SHA },
    config: { ...CONFIG, ...config },
    primary: 'p',
    treatment: 'q',
    tasks: list,
    arms: [arm('p', rows.primary), arm('q', rows.treatment), ...extraArms],
  };
}

/** 20 tasks: the primary is right at dose 0 and wrong when buried; the treatment is right at both. */
function baseRows(): { primary: LmeInterferenceRow[]; treatment: LmeInterferenceRow[] } {
  const ids = tasks(20).map((task) => task.id);
  const primary = ids.map((id, index) => row(id, index < 12, index < 12 ? 0 : 2));
  const treatment = ids.map((id) => row(id, true, 2));
  return { primary, treatment };
}

describe('dose helpers', () => {
  it('buckets every dose into the five published buckets', () => {
    expect([0, 1, 2, 3, 5, 6, 12].map(doseBucket)).toEqual(['0', '1', '2', '3-5', '3-5', '6+', '6+']);
    expect([...LME_DOSE_BUCKETS]).toEqual(['0', '1', '2', '3-5', '6+']);
  });

  it('classifies a wrong task from metadata only', () => {
    expect(errorClass(row('t', false, 0, 'multi-session', true))).toBe('abstention');
    expect(errorClass(row('t', false, 0, 'single-session-preference'))).toBe('preference');
    expect(errorClass(row('t', false, 0, 'multi-session'))).toBe('answerable');
  });

  it('derives the dose from the rendered pack, null when no marker is present', () => {
    const list = tasks(3);
    const items: LmeInterferenceItem[] = [
      { id: 't00', rendered: pack(0), correct: true },
      { id: 't01', rendered: pack(2), correct: false },
      { id: 't02', rendered: pack(null), correct: false },
    ];
    const rows = deriveInterferenceRows(list, items);
    expect(rows.map((entry) => [entry.id, entry.dose, entry.bullets, entry.correct])).toEqual([
      ['t00', 0, 1, true],
      ['t01', 2, 3, false],
      ['t02', null, 3, false],
    ]);
    expect(rows[0]?.type).toBe('multi-session');
    expect(rows[0]?.abstention).toBe(false);
  });

  it('refuses an arm that is missing a task', () => {
    expect(() => deriveInterferenceRows(tasks(2), [{ id: 't00', rendered: pack(0), correct: true }])).toThrow(
      /arm has no item for task t01/,
    );
  });
});

describe('summarize across arms', () => {
  it('splits read-side errors at dose 0 and reports the fresh contrast', () => {
    const { primary, treatment } = baseRows();
    const record = buildLmeInterference(inputOf({ primary, treatment }));
    const head = record.corpus.arms[0];
    expect(record.schema).toBe(LME_INTERFERENCE_SCHEMA);
    expect(record.metric).toBe(LME_INTERFERENCE_METRIC);
    expect(head?.tasks).toBe(20);
    expect(head?.correct).toBe(12);
    expect(head?.accuracyPp).toBe(60);
    expect(head?.admitted).toBe(20);
    expect(head?.absent).toBe(0);
    expect(head?.head).toEqual({ tasks: 12, correct: 12, accuracyPp: 100 });
    expect(head?.later).toEqual({ tasks: 8, correct: 0, accuracyPp: 0 });
    expect(head?.doseGapPp).toBe(100);
    expect(head?.readSideErrors).toBe(8);
    expect(head?.headErrors).toBe(0);
    expect(head?.laterErrors).toBe(8);
    expect(head?.headShareOfReadSide).toBe(0);
    expect(head?.headErrorClasses).toEqual({ abstention: 0, preference: 0, answerable: 0 });
    expect(head?.dose.map((bucket) => [bucket.bucket, bucket.tasks, bucket.correct])).toEqual([
      ['0', 12, 12],
      ['1', 0, 0],
      ['2', 8, 0],
      ['3-5', 0, 0],
      ['6+', 0, 0],
    ]);
    expect(record.ordering.gapPp).toBe(100);
    expect(record.ordering.treatmentSide).toEqual({ tasks: 20, correct: 20, accuracyPp: 100 });
    expect(record.ordering.baselineSide).toEqual({ tasks: 8, correct: 0, accuracyPp: 0 });
    expect(record.verdict.doseGradient).toBe(true);
    expect(record.verdict.replicated).toBe(false);
    expect(record.verdict.orderingNotCausal).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
  });

  it('counts head error classes, a dominant head and a replicated sign', () => {
    const ids = tasks(10).map((task) => task.id);
    const primary = [
      row(ids[0] as string, false, 0, 'multi-session', true),
      row(ids[1] as string, false, 0, 'single-session-preference'),
      row(ids[2] as string, false, 0),
      ...ids.slice(3).map((id) => row(id, true, 4)),
    ];
    const treatment = ids.map((id, index) => row(id, index < 5, index < 5 ? 0 : 4));
    const extra = arm('r', ids.map((id, index) => row(id, index < 4, index < 4 ? 0 : 4)));
    const record = buildLmeInterference(inputOf({ primary, treatment }, { replicationArms: 2 }, [extra]));
    const head = record.corpus.arms[0];
    expect(head?.headErrorClasses).toEqual({ abstention: 1, preference: 1, answerable: 1 });
    expect(head?.headShareOfReadSide).toBe(1);
    expect(head?.doseFisherP).toBe(0.008333);
    expect(record.verdict.k0Dominant).toBe(true);
    expect(record.verdict.doseGradient).toBe(false);
    expect(record.verdict.replicated).toBe(true);
    expect(record.replication).toEqual({ arms: 2, sameSign: 2, required: 2, replicated: true });
    expect(record.verdict.reason).toContain('ordering still open');
  });

  it('handles an arm with every task absent without dividing by zero', () => {
    const ids = tasks(6).map((task) => task.id);
    const primary = ids.map((id) => row(id, false, null));
    const treatment = ids.map((id) => row(id, true, 0));
    const record = buildLmeInterference(inputOf({ primary, treatment }));
    const head = record.corpus.arms[0];
    expect(head?.admitted).toBe(0);
    expect(head?.absent).toBe(6);
    expect(head?.head).toEqual({ tasks: 0, correct: 0, accuracyPp: 0 });
    expect(head?.later).toEqual({ tasks: 0, correct: 0, accuracyPp: 0 });
    expect(head?.headShareOfReadSide).toBe(0);
    expect(head?.doseGapPp).toBe(0);
    expect(record.verdict.k0Dominant).toBe(false);
    expect(record.verdict.doseGradient).toBe(false);
    expect(record.verdict.replicated).toBe(true);
  });

  it('keeps a tiny probability at four significant digits', () => {
    const ids = tasks(40).map((task) => task.id);
    const primary = ids.map((id, index) => row(id, index < 20, index < 20 ? 0 : 5));
    const treatment = ids.map((id) => row(id, true, 0));
    const record = buildLmeInterference(inputOf({ primary, treatment }));
    const head = record.corpus.arms[0];
    expect(head?.doseFisherP).toBeLessThan(1e-6);
    expect(head?.doseFisherP).toBeGreaterThan(0);
    expect(head?.doseGapPp).toBe(100);
  });
});

describe('validation', () => {
  it('rejects a schema, a missing primary and a treatment equal to the primary', () => {
    const { primary, treatment } = baseRows();
    expect(() => buildLmeInterference({ ...inputOf({ primary, treatment }), schema: 'other/1' })).toThrow(
      /schema mismatch/,
    );
    expect(() => buildLmeInterference({ ...inputOf({ primary, treatment }), primary: 'nope' })).toThrow(
      /primary arm is not in the corpus/,
    );
    expect(() => buildLmeInterference({ ...inputOf({ primary, treatment }), treatment: 'p' })).toThrow(
      /treatment arm must be another arm/,
    );
    expect(() => buildLmeInterference({ ...inputOf({ primary, treatment }), treatment: 'nope' })).toThrow(
      /treatment arm must be another arm/,
    );
  });

  it('check recomputes and rejects a drifted record', () => {
    const { primary, treatment } = baseRows();
    const input = inputOf({ primary, treatment });
    const record = buildLmeInterference(input);
    expect(() => checkLmeInterference(record, input)).not.toThrow();
    expect(() => checkLmeInterference({ ...record, schema: 'other/1' }, input)).toThrow(/schema mismatch/);
    expect(() =>
      checkLmeInterference({ ...record, source: { path: record.source.path, sha256: 'c'.repeat(64) } }, input),
    ).toThrow(/source sha256 mismatch/);
    expect(() => checkLmeInterference({ ...record, verdict: { ...record.verdict, k0Dominant: true } }, input)).toThrow(
      /record drifted/,
    );
  });
});

describe('lines', () => {
  it('prints one line per arm, the ordering, the replication and the verdict', () => {
    const { primary, treatment } = baseRows();
    const lines = lmeInterferenceLines(buildLmeInterference(inputOf({ primary, treatment })));
    expect(lines[0]).toBe(`metric: ${LME_INTERFERENCE_METRIC}`);
    expect(lines[1]).toContain('20 tasks, 2 committed arms, primary p');
    expect(lines[2]).toContain('arm p: p-arm acc 60 (12/20)');
    expect(lines.some((line) => line.includes('ordering: q later 100 vs baseline later 0, gap 100 pp'))).toBe(true);
    expect(lines.some((line) => line.includes('replication: 0/1 others same sign, required 1, replicated false'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('dispatch false'))).toBe(true);
    expect(lines.some((line) => line.includes('cost: CNY 0, 0 calls'))).toBe(true);
  });
});

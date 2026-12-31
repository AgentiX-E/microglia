import { describe, expect, it } from 'vitest';
import {
  ERROR_AUDIT_VERDICTS,
  LME_ERROR_AUDIT_FIXTURE_SCHEMA,
  LME_ERROR_AUDIT_METRIC,
  LME_ERROR_AUDIT_SCHEMA,
  LME_JUDGE_CAP_TOKENS,
  buildErrorAudit,
  checkErrorAudit,
  errorAuditLines,
  type ErrorAuditArm,
  type ErrorAuditFixture,
  type ErrorAuditRow,
} from '../longmemeval-error-audit.js';

const SOURCE = { path: 'eval/fixtures/longmemeval-error-audit.json', sha256: 'a'.repeat(64) };

function row(id: string, overrides: Partial<ErrorAuditRow> = {}): ErrorAuditRow {
  return {
    id,
    type: 'multi-session',
    baseClass: 'full',
    trtClass: 'full',
    baseCorrect: true,
    trtCorrect: true,
    baseVerdict: 'yes',
    trtVerdict: 'yes',
    baseTail: false,
    trtTail: false,
    baseChars: 100,
    trtChars: 200,
    ...overrides,
  };
}

function arm(id: string, overrides: Partial<ErrorAuditArm> = {}): ErrorAuditArm {
  return {
    id,
    arm: `cortex-${id}`,
    record: `eval/results/${id}.json`,
    sha256: 'b'.repeat(64),
    tasks: 4,
    yes: 3,
    no: 1,
    unparsed: 0,
    answerUnparsed: 0,
    judgeTail: 0,
    tailAtCap: true,
    ...overrides,
  };
}

/** Arm counts derived from rows so the cross-check in `buildErrorAudit` always passes. */
function armFromRows(id: string, rows: readonly ErrorAuditRow[], side: 'base' | 'trt'): ErrorAuditArm {
  const yes = rows.filter((r) => (side === 'base' ? r.baseCorrect : r.trtCorrect)).length;
  const unparsed = rows.filter((r) => (side === 'base' ? r.baseVerdict : r.trtVerdict) === 'unparsed');
  const answerUnparsed = unparsed.filter((r) => !(side === 'base' ? r.baseTail : r.trtTail)).length;
  return arm(id, {
    tasks: rows.length,
    yes,
    no: rows.length - yes - unparsed.length,
    unparsed: unparsed.length,
    answerUnparsed,
    judgeTail: unparsed.length - answerUnparsed,
    tailAtCap: true,
  });
}

function fixtureWith(
  rows: readonly ErrorAuditRow[],
  arms?: readonly ErrorAuditArm[],
  overrides: Partial<ErrorAuditFixture> = {},
): ErrorAuditFixture {
  return {
    schema: LME_ERROR_AUDIT_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S test', tasks: rows.length, releaseSha256: 'c'.repeat(64) },
    judgeCap: LME_JUDGE_CAP_TOKENS,
    arms: arms ?? [armFromRows('base', rows, 'base'), armFromRows('trt', rows, 'trt')],
    primary: 'base',
    treatment: 'trt',
    rows,
    ...overrides,
  };
}

function canonicalRows(): ErrorAuditRow[] {
  return [
    row('r1'),
    row('r2', { type: 'temporal-reasoning', baseCorrect: false, baseVerdict: 'no' }),
    row('r3', { trtClass: 'truncated', trtCorrect: false, trtVerdict: 'no' }),
    row('r4', {
      type: 'single-session-preference',
      trtClass: 'unscored',
      trtCorrect: false,
      trtVerdict: 'unparsed',
      trtTail: true,
    }),
  ];
}

describe('buildErrorAudit', () => {
  it('summarizes the arms, the pair, the residual and emits the metric', () => {
    const record = buildErrorAudit(fixtureWith(canonicalRows()), SOURCE);
    expect(record.schema).toBe(LME_ERROR_AUDIT_SCHEMA);
    expect(record.metric).toBe(LME_ERROR_AUDIT_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.config.tailShareGate).toBe(0.01);
    expect(record.judge.cap).toBe(512);
    expect(record.judge.arms).toHaveLength(2);
    expect(record.judge.arms[0]).toMatchObject({ id: 'base', yes: 3, accuracyPp: 75, tailShare: 0, accuracyWithTailYesPp: 75 });
    expect(record.judge.arms[1]).toMatchObject({
      id: 'trt',
      yes: 2,
      unparsed: 1,
      judgeTail: 1,
      accuracyPp: 50,
      tailShare: 0.25,
      accuracyWithTailYesPp: 75,
    });
    expect(record.judge.totals).toEqual({
      arms: 2,
      tasks: 8,
      yes: 5,
      no: 2,
      unparsed: 1,
      answerUnparsed: 0,
      judgeTail: 1,
      tailShare: 0.125,
    });
    expect(record.pair).toEqual({
      primary: 'base',
      treatment: 'trt',
      baselineCorrect: 3,
      treatmentCorrect: 2,
      gains: 1,
      losses: 2,
      net: -1,
      deltaPp: -25,
      harmRate: 0.6667,
      gainRate: 1,
      lossesWithJudgeTail: 1,
      gainsWithJudgeTail: 0,
      gainsByType: { 'temporal-reasoning': 1 },
      lossesByType: { 'multi-session': 1, 'single-session-preference': 1 },
      gainsByBaseClass: { full: 1 },
      lossesByBaseClass: { full: 2 },
      deltaMinPp: -25,
      deltaMaxPp: 0,
    });
    expect(record.residual).toEqual({
      errors: 2,
      judgeTail: 1,
      adjudicated: 1,
      byClass: { truncated: 1, unscored: 1 },
      byType: { 'multi-session': 1, 'single-session-preference': 1 },
      tailByType: { 'single-session-preference': 1 },
    });
    expect(record.verdict.tailExists).toBe(true);
    expect(record.verdict.tailAtCap).toBe(true);
    expect(record.verdict.tailMaterial).toBe(true);
    expect(record.verdict.tailHarmedPair).toBe(true);
    expect(record.verdict.harmSparse).toBe(false);
    expect(record.verdict.deltaStaysPositive).toBe(false);
    expect(record.verdict.repairRecommended).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations.length).toBeGreaterThan(3);
  });

  it('passes every gate on a sparse-harm, positive-delta fixture', () => {
    const rows: ErrorAuditRow[] = [
      row('gain1', { baseCorrect: false, baseVerdict: 'no' }),
      row('gain2', { baseCorrect: false, baseVerdict: 'no' }),
      row('tail', { trtCorrect: false, trtVerdict: 'unparsed', trtTail: true }),
    ];
    for (let i = 0; i < 22; i += 1) rows.push(row(`both${String(i)}`));
    const record = buildErrorAudit(fixtureWith(rows), SOURCE);
    expect(record.pair.gains).toBe(2);
    expect(record.pair.losses).toBe(1);
    expect(record.pair.deltaPp).toBe(4);
    expect(record.pair.harmRate).toBe(0.0435);
    expect(record.pair.deltaMinPp).toBe(4);
    expect(record.pair.deltaMaxPp).toBe(8);
    expect(record.verdict.harmSparse).toBe(true);
    expect(record.verdict.deltaStaysPositive).toBe(true);
    expect(record.verdict.tailMaterial).toBe(true);
    expect(record.verdict.repairRecommended).toBe(true);
  });

  it('holds the tail gates false when no arm carries a judge tail and scores a zero denominator', () => {
    const rows: ErrorAuditRow[] = [
      row('w1', { baseCorrect: false, baseVerdict: 'no' }),
      row('w2', { baseCorrect: false, baseVerdict: 'no' }),
    ];
    const record = buildErrorAudit(fixtureWith(rows), SOURCE);
    expect(record.pair.harmRate).toBe(0);
    expect(record.pair.gainRate).toBe(1);
    expect(record.judge.totals.judgeTail).toBe(0);
    expect(record.verdict.tailExists).toBe(false);
    expect(record.verdict.tailMaterial).toBe(false);
    expect(record.verdict.tailHarmedPair).toBe(false);
    expect(record.verdict.repairRecommended).toBe(false);
    expect(record.verdict.harmSparse).toBe(true);
    expect(record.verdict.deltaStaysPositive).toBe(true);
  });

  it('reports a cap failure and a baseline tail that narrows the delta floor', () => {
    const rows: ErrorAuditRow[] = [
      row('b1', { baseCorrect: false, baseVerdict: 'unparsed', baseTail: true, trtCorrect: true }),
      row('ok'),
    ];
    const arms = [armFromRows('base', rows, 'base'), armFromRows('trt', rows, 'trt')];
    const capped = [...arms];
    capped[0] = { ...(arms[0] as ErrorAuditArm), tailAtCap: false };
    const record = buildErrorAudit(fixtureWith(rows, capped), SOURCE);
    expect(record.verdict.tailAtCap).toBe(false);
    expect(record.verdict.repairRecommended).toBe(false);
    expect(record.pair.deltaMaxPp).toBe(50);
    expect(record.pair.deltaMinPp).toBe(0);
    expect(record.residual.judgeTail).toBe(0);
  });

  it('rejects a malformed fixture on every checked invariant', () => {
    const rows = canonicalRows();
    expect(() => buildErrorAudit(fixtureWith(rows, undefined, { schema: 'x' }), SOURCE)).toThrow('fixture schema mismatch');
    expect(() => buildErrorAudit(fixtureWith(rows, undefined, { judgeCap: 256 }), SOURCE)).toThrow('fixture judge cap');
    expect(() =>
      buildErrorAudit(fixtureWith(rows, undefined, { dataset: { name: 'x', tasks: 0, releaseSha256: 'c' }, rows: [] }), SOURCE),
    ).toThrow('fixture scores no tasks');
    expect(() => buildErrorAudit(fixtureWith(rows, []), SOURCE)).toThrow('fixture has no arms');
    expect(() =>
      buildErrorAudit(fixtureWith(rows, undefined, { primary: 'other' }), SOURCE),
    ).toThrow('fixture has no primary arm');
    expect(() =>
      buildErrorAudit(fixtureWith(rows, undefined, { treatment: 'other' }), SOURCE),
    ).toThrow('fixture has no treatment arm');
    expect(() => buildErrorAudit(fixtureWith(rows, undefined, { treatment: 'base' }), SOURCE)).toThrow('fixture pair is one arm');
    expect(() =>
      buildErrorAudit(
        fixtureWith(rows, [
          arm('base', { tasks: 4, yes: 1, no: 1, unparsed: 0 }),
          armFromRows('trt', rows, 'trt'),
        ]),
        SOURCE,
      ),
    ).toThrow('verdicts do not sum to its tasks');
    expect(() =>
      buildErrorAudit(
        fixtureWith(rows, [
          armFromRows('base', rows, 'base'),
          arm('trt', { tasks: 4, yes: 2, no: 1, unparsed: 1, answerUnparsed: 0, judgeTail: 0 }),
        ]),
        SOURCE,
      ),
    ).toThrow('unparsed split does not sum');
    expect(() =>
      buildErrorAudit(fixtureWith(rows, undefined, { dataset: { name: 'x', tasks: 5, releaseSha256: 'c' } }), SOURCE),
    ).toThrow('rows do not cover every dataset task');
    expect(() =>
      buildErrorAudit(fixtureWith([row('r1', { baseVerdict: 'no', baseCorrect: true }), row('r2'), row('r3'), row('r4')]), SOURCE),
    ).toThrow('baseline verdict disagrees with correctness');
    expect(() =>
      buildErrorAudit(
        fixtureWith([row('r1', { trtVerdict: 'no', trtCorrect: true }), row('r2'), row('r3'), row('r4')]),
        SOURCE,
      ),
    ).toThrow('treatment verdict disagrees with correctness');
    expect(() =>
      buildErrorAudit(fixtureWith([row('r1', { baseTail: true }), row('r2'), row('r3'), row('r4')]), SOURCE),
    ).toThrow('marks a verdict as judge tail');
    expect(() =>
      buildErrorAudit(fixtureWith([row('r1', { trtTail: true }), row('r2'), row('r3'), row('r4')]), SOURCE),
    ).toThrow('marks a verdict as judge tail');
    expect(ERROR_AUDIT_VERDICTS).toEqual(['yes', 'no', 'unparsed']);
  });

  it('rejects an arm block that disagrees with its rows on either side', () => {
    const rows = canonicalRows();
    const base = armFromRows('base', rows, 'base');
    const trt = armFromRows('trt', rows, 'trt');
    const wrongBase: ErrorAuditArm = { ...base, yes: 2, no: 2 };
    const wrongTrt: ErrorAuditArm = { ...trt, yes: 3, no: 0 };
    expect(() => buildErrorAudit(fixtureWith(rows, [wrongBase, trt]), SOURCE)).toThrow(
      'arm block and rows disagree on the pair',
    );
    expect(() => buildErrorAudit(fixtureWith(rows, [base, wrongTrt]), SOURCE)).toThrow(
      'arm block and rows disagree on the pair',
    );
  });
});

describe('checkErrorAudit', () => {
  it('accepts the rebuilt record and refuses a drifted one', () => {
    const data = fixtureWith(canonicalRows());
    const record = buildErrorAudit(data, SOURCE);
    expect(() => checkErrorAudit(record, data, SOURCE)).not.toThrow();
    expect(() => checkErrorAudit({ ...record, schema: 'x' }, data, SOURCE)).toThrow('schema mismatch');
    expect(() => checkErrorAudit(record, data, { ...SOURCE, sha256: 'd'.repeat(64) })).toThrow('source sha256');
    expect(() => checkErrorAudit({ ...record, pair: { ...record.pair, gains: 0 } }, data, SOURCE)).toThrow('drifted');
  });
});

describe('errorAuditLines', () => {
  it('prints both verdict directions without hidden fields', () => {
    const lines = errorAuditLines(buildErrorAudit(fixtureWith(canonicalRows()), SOURCE));
    expect(lines[0]).toContain(LME_ERROR_AUDIT_METRIC);
    expect(lines[1]).toContain('arms 2, tasks 8, yes 5');
    expect(lines[2]).toContain('trt 2/4 (50%)');
    expect(lines[2]).toContain('at cap true');
    expect(lines[3]).toContain('base -> trt: 3 -> 2 (-25 pp)');
    expect(lines[4]).toContain('errors 2 = judge tail 1 + adjudicated 1');
    expect(lines[5]).toContain('repairRecommended true');
    expect(lines[5]).toContain('dispatch false');
    expect(lines[6]).toContain('CNY 0, 0 calls');
    const trueLines = errorAuditLines(
      buildErrorAudit(
        fixtureWith([
          row('g1', { baseCorrect: false, baseVerdict: 'no' }),
          row('g2', { baseCorrect: false, baseVerdict: 'no' }),
          row('t', { trtCorrect: false, trtVerdict: 'unparsed', trtTail: true }),
          ...Array.from({ length: 22 }, (_, i) => row(`k${String(i)}`)),
        ]),
        SOURCE,
      ),
    );
    expect(trueLines[5]).toContain('tailMaterial true');
    expect(trueLines[5]).toContain('harmSparse true');
    expect(trueLines[5]).toContain('deltaStaysPositive true');
  });
});

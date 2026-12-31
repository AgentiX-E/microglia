import { describe, expect, it } from 'vitest';
import {
  LME_RESIDUALS_FIXTURE_SCHEMA,
  LME_RESIDUALS_METRIC,
  LME_RESIDUALS_SCHEMA,
  RESIDUAL_BUDGET_CONFIG,
  RESIDUAL_NUMERIC_ENUM_BOUND,
  buildResiduals,
  checkResiduals,
  residualLines,
  type ResidualTaskRow,
  type ResidualsFixture,
} from '../longmemeval-residuals.js';

const SOURCE = { path: 'eval/fixtures/longmemeval-residuals.json', sha256: 'a'.repeat(64) };

function numericRow(id: string, overrides: Partial<ResidualTaskRow> = {}): ResidualTaskRow {
  return {
    id,
    type: 'multi-session',
    class: 'numeric',
    correct: true,
    answerSessions: 2,
    visibleAnswerSessions: 1,
    tokens: 3,
    missingTokens: 1,
    missingNumeric: 1,
    numericRecovered: 1,
    digitTwin: false,
    hits: 16,
    configClasses: ['numeric'],
    armCorrect: [true],
    ...overrides,
  };
}

function unretRow(id: string, overrides: Partial<ResidualTaskRow> = {}): ResidualTaskRow {
  return {
    id,
    type: 'temporal-reasoning',
    class: 'unretGold',
    correct: false,
    answerSessions: 1,
    visibleAnswerSessions: 0,
    tokens: 2,
    missingTokens: 1,
    missingNumeric: 0,
    numericRecovered: 0,
    digitTwin: false,
    hits: 16,
    configClasses: ['unretGold'],
    armCorrect: [false],
    ...overrides,
  };
}

function fixture(overrides: Partial<ResidualsFixture> = {}): ResidualsFixture {
  return {
    schema: LME_RESIDUALS_FIXTURE_SCHEMA,
    dataset: { name: 'LongMemEval-S test', tasks: 500, releaseSha256: 'b'.repeat(64) },
    provenance: {
      locusPath: 'eval/fixtures/longmemeval-fact-locus.json',
      locusSha256: 'c'.repeat(64),
      baselineRecord: 'eval/results/poc-memory-lane-full-lme-window-r486.json',
      baselineSha256: 'd'.repeat(64),
      shadowFixturePath: 'eval/fixtures/longmemeval-write-shadow.json',
      shadowFixtureSha256: 'e'.repeat(64),
      locusRecord: 'eval/results/poc-longmemeval-fact-locus-r493.json',
      locusRecordSha256: 'f'.repeat(64),
    },
    arms: ['arm-a'],
    configs: [RESIDUAL_BUDGET_CONFIG],
    hitCap: 16,
    recovery: { bound: RESIDUAL_NUMERIC_ENUM_BOUND, distinctNumericTokens: 3, recoveredTokens: 2 },
    tasks: [
      numericRow('n1'),
      numericRow('n2', { correct: false, missingNumeric: 2, digitTwin: true, type: 'temporal-reasoning' }),
      unretRow('u1'),
    ],
    ...overrides,
  };
}

describe('buildResiduals', () => {
  it('summarizes the two residual cohorts and emits the metric', () => {
    const record = buildResiduals(fixture(), SOURCE);
    expect(record.schema).toBe(LME_RESIDUALS_SCHEMA);
    expect(record.metric).toBe(LME_RESIDUALS_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.dataset.tasks).toBe(500);
    expect(record.armIds).toEqual(['arm-a']);
    expect(record.configs).toEqual([RESIDUAL_BUDGET_CONFIG]);
    expect(record.recovery).toEqual(fixture().recovery);
    expect(record.numeric.tasks).toBe(2);
    expect(record.numeric.correct).toBe(1);
    expect(record.numeric.accuracyPp).toBe(50);
    expect(record.numeric.types).toEqual({ 'multi-session': 1, 'temporal-reasoning': 1 });
    expect(record.numeric.visibleTasks).toBe(2);
    expect(record.numeric.visibleShare).toBe(1);
    expect(record.numeric.answerSessions).toBe(4);
    expect(record.numeric.visibleSessions).toBe(2);
    expect(record.numeric.missingNumericTokens).toBe(3);
    expect(record.numeric.singleMissingTasks).toBe(1);
    expect(record.numeric.multiMissingTasks).toBe(1);
    expect(record.numeric.digitTwinTasks).toBe(1);
    expect(record.numeric.digitTwinShare).toBe(0.5);
    expect(record.numeric.absentTasks).toBe(1);
    expect(record.numeric.absentShare).toBe(0.5);
    expect(record.numeric.digitTwinAccuracyPp).toBe(0);
    expect(record.numeric.absentAccuracyPp).toBe(100);
    expect(record.numeric.maxRecovered).toBe(0);
    expect(record.numeric.armSpreadPp).toBe(0);
    expect(record.numeric.shadow).toEqual([{ name: RESIDUAL_BUDGET_CONFIG, stays: 2, leaves: 0, full: 0 }]);
    expect(record.unretGold.tasks).toBe(1);
    expect(record.unretGold.correct).toBe(0);
    expect(record.unretGold.types).toEqual({ 'temporal-reasoning': 1 });
    expect(record.unretGold.visibleTasks).toBe(0);
    expect(record.unretGold.visibleShare).toBe(0);
    expect(record.unretGold.visibleSessionShare).toBe(0);
    expect(record.unretGold.hitCap).toBe(16);
    expect(record.unretGold.hitsCappedTasks).toBe(1);
    expect(record.unretGold.budgetRecovered).toBe(0);
    expect(record.unretGold.budgetRemaining).toBe(1);
    expect(record.cost).toEqual({ calls: 0, cny: 0 });
    expect(record.limitations.length).toBeGreaterThan(3);
  });

  it('evaluates the gates from raw counts and can hold every one false', () => {
    const numeric = (id: string, correct: boolean): ResidualTaskRow =>
      numericRow(id, {
        correct,
        visibleAnswerSessions: 0,
        digitTwin: true,
        armCorrect: [correct, false],
        configClasses: ['full'],
      });
    const rows = [
      numeric('n1', true),
      numeric('n2', true),
      numeric('n3', true),
      numeric('n4', true),
      numeric('n5', true),
      numeric('n6', true),
      unretRow('u1', { answerSessions: 0, visibleAnswerSessions: 0, armCorrect: [true, true], configClasses: ['full'] }),
    ];
    const record = buildResiduals(fixture({ arms: ['arm-a', 'arm-b'], tasks: rows }), SOURCE);
    expect(record.numeric.maxRecovered).toBe(6);
    expect(record.numeric.armSpreadPp).toBe(100);
    expect(record.numeric.digitTwinAccuracyPp).toBe(100);
    expect(record.numeric.absentAccuracyPp).toBe(0);
    expect(record.numeric.visibleShare).toBe(0);
    expect(record.verdict.numericSessionVisible).toBe(false);
    expect(record.verdict.numericValueAbsent).toBe(false);
    expect(record.verdict.numericDigitTwinMinority).toBe(false);
    expect(record.verdict.numericWriteFormBlind).toBe(false);
    expect(record.verdict.numericArmStable).toBe(false);
    expect(record.verdict.unretDepthRecoverable).toBe(true);
    expect(record.verdict.unretDepthResidual).toBe(false);
    expect(record.verdict.unretZeroAllArms).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
  });

  it('passes the gates on the all-visible, all-absent, stable fixture', () => {
    const record = buildResiduals(fixture(), SOURCE);
    expect(record.verdict.numericSessionVisible).toBe(true);
    expect(record.verdict.numericValueAbsent).toBe(true);
    expect(record.verdict.numericDigitTwinMinority).toBe(false);
    expect(record.verdict.numericWriteFormBlind).toBe(true);
    expect(record.verdict.numericArmStable).toBe(true);
    expect(record.verdict.unretDepthRecoverable).toBe(false);
    expect(record.verdict.unretDepthResidual).toBe(true);
    expect(record.verdict.unretZeroAllArms).toBe(true);
  });

  it('rejects a fixture whose schema, arms, configurations or vectors are malformed', () => {
    expect(() => buildResiduals(fixture({ schema: 'x' }), SOURCE)).toThrow('fixture schema mismatch');
    expect(() => buildResiduals(fixture({ arms: [] }), SOURCE)).toThrow('fixture has no arms');
    expect(() => buildResiduals(fixture({ configs: [] }), SOURCE)).toThrow('fixture has no configurations');
    expect(() => buildResiduals(fixture({ configs: ['other'] }), SOURCE)).toThrow(`no ${RESIDUAL_BUDGET_CONFIG}`);
    expect(() =>
      buildResiduals(fixture({ arms: ['a', 'b'] }), SOURCE),
    ).toThrow('arm vector length mismatch');
    expect(() =>
      buildResiduals(fixture({ tasks: [numericRow('n1', { configClasses: [] }), unretRow('u1')] }), SOURCE),
    ).toThrow('config vector length mismatch');
    expect(() =>
      buildResiduals(fixture({ tasks: [numericRow('n1', { missingNumeric: 0 }), unretRow('u1')] }), SOURCE),
    ).toThrow('has no missing numeric token');
  });

  it('rejects a fixture with an empty cohort', () => {
    expect(() => buildResiduals(fixture({ tasks: [unretRow('u1')] }), SOURCE)).toThrow('no numeric tasks');
    expect(() => buildResiduals(fixture({ tasks: [numericRow('n1')] }), SOURCE)).toThrow('no unretGold tasks');
  });
});

describe('checkResiduals', () => {
  it('accepts the rebuilt record and refuses a drifted one', () => {
    const data = fixture();
    const record = buildResiduals(data, SOURCE);
    expect(() => checkResiduals(record, data, SOURCE)).not.toThrow();
    expect(() => checkResiduals({ ...record, schema: 'x' }, data, SOURCE)).toThrow('schema mismatch');
    expect(() => checkResiduals(record, data, { ...SOURCE, sha256: 'b'.repeat(64) })).toThrow('source sha256');
    expect(() => checkResiduals({ ...record, numeric: { ...record.numeric, correct: 0 } }, data, SOURCE)).toThrow('drifted');
  });
});

describe('residualLines', () => {
  it('prints both verdict directions without hidden fields', () => {
    const lines = residualLines(buildResiduals(fixture(), SOURCE));
    expect(lines[0]).toContain(LME_RESIDUALS_METRIC);
    expect(lines[1]).toContain('numeric: 1/2 (50%)');
    expect(lines[2]).toContain('unretGold: 0/1 (0%)');
    expect(lines[3]).toContain('2/3 distinct numeric tokens');
    expect(lines[4]).toContain('numericValueAbsent true');
    expect(lines[4]).toContain('dispatch false');
    expect(lines[5]).toContain('CNY 0, 0 calls');
    const falseLines = residualLines(
      buildResiduals(
        fixture({
          tasks: [
            numericRow('n1', { visibleAnswerSessions: 0 }),
            unretRow('u1', { armCorrect: [false], configClasses: ['full'] }),
          ],
        }),
        SOURCE,
      ),
    );
    expect(falseLines[4]).toContain('numericSessionVisible false');
    expect(falseLines[2]).toContain('budget32k recovered 1 left 0');
  });
});

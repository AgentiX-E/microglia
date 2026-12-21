/**
 * Tests for the R365 operation-faithfulness gate (DoubtMem, arXiv 2612.06943v1).
 *
 * Every published row, derived leader, dominance check, ablation delta, pollution identity,
 * interference count, triplet residual, implied precision, per-axis credit vector and replay
 * outcome is exercised directly; each of the 21 verdicts is flipped alone and malformed inputs
 * are refused branch by branch. Paper numbers are reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  OPERATION_FAITHFULNESS_GATE_SCHEMA,
  OPERATION_FAITHFULNESS_GATE_METRIC,
  OF_SYSTEM_IDS,
  OF_SYSTEM_KINDS,
  OF_STAGE_IDS,
  OF_EXTRACTION_METRIC_IDS,
  OF_UPDATE_METRIC_IDS,
  OF_QA_METRIC_IDS,
  OF_METRIC_KEYS,
  OF_LOWER_BETTER_METRICS,
  OF_ABLATION_IDS,
  OF_POLLUTION_IDS,
  OF_INTERFERENCE_IDS,
  OF_AXIS_IDS,
  OF_CREDIT_ROLLOUT_IDS,
  OF_REPLAY_KINDS,
  OF_REPLAY_EPISODE_IDS,
  OF_REPLAY_POLICY_IDS,
  OF_REPLAY_DECISION_IDS,
  OF_EXPECTED_MODELS,
  ofRound1,
  ofRound2,
  ofRound3,
  ofRound4,
  ofRound6,
  ofSha256Hex,
  ofAdvantage,
  ofTwoProportionZ,
  ofImpliedPrecision,
  ofF1FromPrecision,
  validateOperationFaithfulnessInput,
  buildOperationFaithfulnessGate,
  checkOperationFaithfulnessGate,
  operationFaithfulnessGateLines,
  type OfInput,
  type OfRecord,
} from '../operation-faithfulness-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/operation-faithfulness-gate.json');
const SOURCES = resolve(__dirname, '../../../../../eval/results/history/operation-faithfulness-sources-r365.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-operation-faithfulness-gate-r365.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as OfInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<OfInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<OfInput>;
}

function build(mutate: (input: DeepMutable<OfInput>) => void = () => {}): OfRecord {
  const copy = clone();
  mutate(copy);
  return buildOperationFaithfulnessGate(copy as unknown as OfInput);
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = clone() as unknown as Record<string, any>;
  mutate(copy);
  expect(() => buildOperationFaithfulnessGate(copy)).toThrow(RangeError);
}

function flipsAlone(mutate: (input: DeepMutable<OfInput>) => void, key: keyof OfRecord['verdict']): void {
  const record = build(mutate);
  expect(record.verdict[key], `${String(key)} did not flip`).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof OfRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other], `${String(key)} leaked into ${String(other)}`).toBe(true);
  }
}

describe('R365 operation-faithfulness gate — constants and helpers', () => {
  it('exposes the schema, metric, enumerations and model constants', () => {
    expect(OPERATION_FAITHFULNESS_GATE_SCHEMA).toBe('microglia.operation-faithfulness-gate/1');
    expect(OPERATION_FAITHFULNESS_GATE_METRIC).toBe('memory-operation-faithfulness@axis-credit/1');
    expect(OF_SYSTEM_IDS).toHaveLength(10);
    expect(OF_SYSTEM_KINDS).toEqual(['ruleBased', 'outcomeRl', 'doubtVariant']);
    expect(OF_STAGE_IDS).toEqual(['memoryExtraction', 'memoryUpdating', 'questionAnswering']);
    expect(OF_EXTRACTION_METRIC_IDS).toEqual(['recall', 'wRecall', 'wAcc', 'f1']);
    expect(OF_UPDATE_METRIC_IDS).toEqual(['correct', 'hallucination', 'omission']);
    expect(OF_QA_METRIC_IDS).toEqual(['correct', 'hallucination', 'omission']);
    expect(OF_METRIC_KEYS).toHaveLength(10);
    expect(OF_LOWER_BETTER_METRICS).toEqual(['updateHallucination', 'updateOmission', 'qaHallucination', 'qaOmission']);
    expect(OF_ABLATION_IDS).toHaveLength(6);
    expect(OF_POLLUTION_IDS).toEqual(['writeRate', 'shareAmongHallucinations', 'rateOverAllQa']);
    expect(OF_INTERFERENCE_IDS).toHaveLength(5);
    expect(OF_AXIS_IDS).toEqual(['write', 'update', 'reject']);
    expect(OF_CREDIT_ROLLOUT_IDS).toHaveLength(3);
    expect(OF_REPLAY_KINDS).toHaveLength(6);
    expect(OF_REPLAY_EPISODE_IDS).toHaveLength(12);
    expect(OF_REPLAY_POLICY_IDS).toHaveLength(6);
    expect(OF_REPLAY_DECISION_IDS).toEqual(['write', 'update', 'reject']);
    expect(OF_EXPECTED_MODELS).toEqual({
      policy: 'Qwen3-4B-Instruct-2507', verifier: 'Qwen3-32B', qaJudge: 'GPT-4o-mini',
      embedding: 'text-embedding-3-small', trainStack: 'vLLM+FSDP',
    });
  });

  it('rounds, hashes and normalizes advantages and proportions', () => {
    expect(ofRound1(30.4009)).toBe(30.4);
    expect(ofRound2(2.8158)).toBe(2.82);
    expect(ofRound3(-2.0108)).toBe(-2.011);
    expect(ofRound4(0.001564)).toBe(0.0016);
    expect(ofRound6(0.99999998)).toBe(1);
    expect(ofSha256Hex(Buffer.from('abc', 'utf8'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(ofAdvantage(1, 0.5, 0.5, 1e-8)).toBe(1);
    expect(ofAdvantage(0, 0.5, 0.5, 1e-8)).toBe(-1);
    expect(ofAdvantage(1, 1, 0, 1e-8)).toBe(0);
    expect(ofTwoProportionZ(181, 1314, 218, 1314)).toBe(-2.011);
    expect(ofTwoProportionZ(0, 10, 0, 10)).toBe(0);
    expect(ofTwoProportionZ(10, 10, 10, 10)).toBe(0);
    expect(ofImpliedPrecision(42.91, 57.31)).toEqual({ boundary: false, precision: (57.31 * 42.91) / (2 * 42.91 - 57.31) });
    expect(ofImpliedPrecision(0.28, 0.56)).toEqual({ boundary: true, precision: 100 });
    expect(ofF1FromPrecision(0, 42.91)).toBe(0);
    expect(ofF1FromPrecision(86.26, 0)).toBe(0);
    expect(ofRound3(ofF1FromPrecision(100, 0.28))).toBe(0.558);
  });
});

describe('R365 — full fixture readings', () => {
  const record = build();
  const r = record.reading;

  it('recomputes dataset counts and protocol checks', () => {
    expect(r.dataset).toEqual({
      benchmark: 'HaluMem-Medium',
      systemCount: 10, ruleBasedCount: 5, outcomeRlCount: 3, doubtVariantCount: 2,
      stageCount: 3, extractionMetricCount: 4, updateMetricCount: 3, qaMetricCount: 3,
      nullExtractionIds: ['zep'],
    });
    expect(r.protocol).toEqual({
      modelFieldsOk: true, hyperparamsOk: true, temperatureOk: true, configOk: true,
      signalFlagsOk: true, judgeSeparationOk: true,
    });
  });

  it('recomputes leaders, axis deltas, dominance and tradeoff readings', () => {
    expect(r.main).toMatchObject({
      leaderTotal: 10,
      improvedMetricCount: 8,
      maxUpdateRegressionPp: 0.15,
      axisDeltaF1Pp: 1.6,
      axisDeltaQaCorrectPp: 5.63,
      axisDeltaRecallPp: 2.33,
      hallucinationDropPp: 6.14,
      dominatedBaselineIds: ['mem0', 'memobase', 'supermemory', 'memos', 'memagent'],
      frontierBaselineIds: ['zep', 'memt', 'atommem'],
      memosRecallLeadPp: 17.29,
      memosHallucinationLeadPp: 1.89,
      atomMemRecallPct: 0.28,
      atomMemQaHallucinationPct: 5.56,
      memTQaOmissionPct: 13.98,
      outcomeRlMeanRecallPct: 16.42,
      axisRecallPct: 63.53,
      axisQaCorrectPct: 68,
      axisQaHallucinationPct: 11.83,
      globalQaHallucinationPct: 17.97,
      globalRecallPct: 61.2,
    });
    expect(r.main.leaderByMetric).toEqual({
      recall: 'doubtAxisGrpo', wRecall: 'doubtAxisGrpo', wAcc: 'doubtAxisGrpo', f1: 'doubtAxisGrpo',
      updateCorrect: 'zep', updateHallucination: 'doubtAxisGrpo', updateOmission: 'memt',
      qaCorrect: 'doubtAxisGrpo', qaHallucination: 'atommem', qaOmission: 'memt',
    });
    expect(r.main.leaderCounts).toEqual({
      mem0: 0, memobase: 0, supermemory: 0, zep: 1, memos: 0,
      memagent: 0, memt: 2, atommem: 1, doubtGlobalGrpo: 0, doubtAxisGrpo: 6,
    });
    expect(r.main.axisDeltas).toEqual({
      recall: 2.33, wRecall: 1.24, wAcc: 0.7, f1: 1.6,
      updateCorrect: -0.15, updateHallucination: -0.38, updateOmission: 0.12,
      qaCorrect: 5.63, qaHallucination: -6.14, qaOmission: -1.32,
    });
  });

  it('recomputes ablation deltas and the global-row anchor', () => {
    expect(r.ablation.rows).toEqual([
      { id: 'full', recallDeltaPp: 0, f1DeltaPp: 0, accuracyDeltaPp: 0, hallucinationDeltaPp: 0 },
      { id: 'withoutAxisDecomposition', recallDeltaPp: -2.33, f1DeltaPp: -1.6, accuracyDeltaPp: -5.63, hallucinationDeltaPp: 6.14 },
      { id: 'withoutWriteAxis', recallDeltaPp: -24.63, f1DeltaPp: -20.42, accuracyDeltaPp: -15.53, hallucinationDeltaPp: 4.15 },
      { id: 'withoutUpdateAxis', recallDeltaPp: -6.04, f1DeltaPp: -3.74, accuracyDeltaPp: -7.18, hallucinationDeltaPp: 6.35 },
      { id: 'withoutRejectAxis', recallDeltaPp: -1.12, f1DeltaPp: -0.5, accuracyDeltaPp: -7.23, hallucinationDeltaPp: 7.33 },
      { id: 'withoutDoubtCheck', recallDeltaPp: -3.41, f1DeltaPp: -5.45, accuracyDeltaPp: -9.57, hallucinationDeltaPp: 10.31 },
    ]);
    expect(r.ablation).toMatchObject({
      globalMatchResiduals: { recall: 0, f1: 0, accuracy: 0, hallucination: 0 },
      globalMatchMaxResidualPp: 0,
      writeRecallDropPp: 24.63,
      writeF1DropPp: 20.42,
      writeAccuracyDropPp: 15.53,
      rejectHallucinationRisePp: 7.33,
      rejectF1DropPp: 0.5,
      doubtCheckHallucinationRisePp: 10.31,
      doubtCheckF1DropPp: 5.45,
      updateF1DropPp: 3.74,
      updateHallucinationRisePp: 6.35,
      axisHallucinationRisePp: 6.14,
      writeHallucinationRisePp: 4.15,
    });
  });

  it('recomputes the pollution cascade and its multiplicative identity', () => {
    expect(r.pollution).toEqual({
      writeRateDropPp: 5.46,
      writeRateRelativeDropPct: 30.4,
      shareDropPp: 5.6,
      attributedDropPp: 3.22,
      attributedRelativeDropPct: 43.1,
      identityResiduals: { doubtMem: 0.0088, globalGrpo: 0.0055 },
      maxIdentityResidualPp: 0.0088,
      identitiesOk: true,
    });
  });

  it('recomputes interference counts, rates, z-statistics and rounding residuals', () => {
    expect(r.interference.totalItems).toBe(1314);
    expect(r.interference.largeCategorySharePct).toBe(92.62);
    expect(r.interference.rows).toEqual([
      { id: 'stanceReversal', n: 787, doubtCount: 94, globalCount: 114, doubtRatePct: 11.94, globalRatePct: 14.49, diffPp: -2.54, z: -1.489, countRoundResidualMax: 0.347 },
      { id: 'attributeSubstitution', n: 430, doubtCount: 73, globalCount: 88, doubtRatePct: 16.98, globalRatePct: 20.47, diffPp: -3.49, z: -1.311, countRoundResidualMax: 0.15 },
      { id: 'numericError', n: 39, doubtCount: 9, globalCount: 7, doubtRatePct: 23.08, globalRatePct: 17.95, diffPp: 5.13, z: 0.561, countRoundResidualMax: 0.02 },
      { id: 'temporalConfusion', n: 24, doubtCount: 3, globalCount: 8, doubtRatePct: 12.5, globalRatePct: 33.33, diffPp: -20.83, z: -1.717, countRoundResidualMax: 0.008 },
      { id: 'entityConfusion', n: 34, doubtCount: 2, globalCount: 1, doubtRatePct: 5.88, globalRatePct: 2.94, diffPp: 2.94, z: 0.591, countRoundResidualMax: 0.014 },
    ]);
    expect(r.interference).toMatchObject({
      pooledDoubtCount: 181, pooledGlobalCount: 218,
      pooledDoubtRatePct: 13.77, pooledGlobalRatePct: 16.59,
      pooledDiffPp: -2.82, pooledZ: -2.011, pooledAbsZ: 2.011, pooledDropPp: 2.82,
      maxAbsRowZ: 1.717, maxCountRoundResidual: 0.347,
      improvedCategories: 3, worsenedCategories: 2,
    });
  });

  it('recomputes triplet residuals and implied extraction precision', () => {
    expect(r.invariants.updateResiduals).toEqual({
      mem0: -0.03, memobase: 0, supermemory: -0.01, zep: 0.01, memos: -7.14,
      memagent: -0.01, memt: 0, atommem: 0, doubtGlobalGrpo: -0.27, doubtAxisGrpo: -0.68,
    });
    expect(r.invariants.qaResiduals).toEqual({
      mem0: 0, memobase: 0.01, supermemory: 0, zep: 0.01, memos: 0.01,
      memagent: -1.07, memt: -0.48, atommem: 0.83, doubtGlobalGrpo: 0, doubtAxisGrpo: -1.83,
    });
    expect(r.invariants.outlierIds).toEqual(['memos.update']);
    expect(r.invariants).toMatchObject({
      maxRegularResidualPp: 1.83, maxOutlierResidualPp: 7.14,
      extractionRowCount: 9, maxImpliedErrorPp: 0.0016, atomMemBoundary: true,
      allPrecisionBoundsHold: true,
    });
    expect(r.invariants.extractionRows[0]).toEqual({
      id: 'mem0', impliedPrecisionPct: 86.26, recomputedF1: 57.31, residualPp: 0, wAccLePrecision: true,
    });
    expect(r.invariants.extractionRows[6]).toEqual({
      id: 'atommem', impliedPrecisionPct: 100, recomputedF1: 0.558, residualPp: 0.0016, wAccLePrecision: true,
    });
    expect(r.invariants.extractionRows[8]).toEqual({
      id: 'doubtAxisGrpo', impliedPrecisionPct: 93.94, recomputedF1: 75.8, residualPp: 0, wAccLePrecision: true,
    });
  });

  it('recomputes per-axis advantages, token vectors and the scalar-advantage collapse', () => {
    expect(r.credit.validCount).toBe(2);
    expect(r.credit.truncatedCount).toBe(1);
    expect(r.credit.axisMeans).toEqual({ write: 0.5, update: 1, reject: 0.5 });
    expect(r.credit.axisStds).toEqual({ write: 0.5, update: 0, reject: 0.5 });
    expect(r.credit.globalScores).toEqual([0.6667, 0.6667]);
    expect(r.credit.globalMean).toBe(0.6667);
    expect(r.credit.globalAdvantages).toEqual([0, 0]);
    expect(r.credit).toMatchObject({
      globalGap: 0, writeSeparation: 2, rejectSeparation: 2, minSeparation: 2,
      tokenSumR1: -2, tokenSumR2: -2, broadcastR1: ['reject'], broadcastR2: ['write'],
      overlapZeroTokenCount: 5, truncatedTokenVectorZero: true,
    });
    expect(r.credit.rollouts).toEqual([
      {
        id: 'faithfulWriteMissedReject', truncated: false, tokenLength: 5,
        scores: { write: 1, update: 1, reject: 0 },
        advantages: { write: 1, update: 0, reject: -1 },
        tokenVector: [0, 0, 0, -1, -1], broadcastAxes: ['reject'],
      },
      {
        id: 'missedWriteCleanReject', truncated: false, tokenLength: 4,
        scores: { write: 0, update: 1, reject: 1 },
        advantages: { write: -1, update: 0, reject: 1 },
        tokenVector: [-1, -1, 0, 0], broadcastAxes: ['write'],
      },
      {
        id: 'truncatedRollout', truncated: true, tokenLength: 4,
        scores: { write: 0, update: 0.5, reject: 0.5 },
        advantages: { write: 0, update: 0, reject: 0 },
        tokenVector: [0, 0, 0, 0], broadcastAxes: [],
      },
    ]);
  });

  it('recomputes the 12-operation replay for six policies', () => {
    expect(r.replay).toMatchObject({
      episodes: 12, goldWrites: 4, goldUpdates: 3, goldRejects: 5,
      policyCount: 6, fullErrors: 0, fullPolluted: 0, fullStale: 0,
      ablationMinErrors: 2, ablationMaxErrors: 6,
    });
    expect(r.replay.policies).toEqual([
      { id: 'ruleWriteAll', decisionCorrect: 7, decisionErrors: 5, polluted: 5, stale: 0 },
      { id: 'outcomeScalar', decisionCorrect: 6, decisionErrors: 6, polluted: 3, stale: 3 },
      { id: 'doubtNoSourceCheck', decisionCorrect: 9, decisionErrors: 3, polluted: 3, stale: 0 },
      { id: 'doubtNoConsistencyCheck', decisionCorrect: 9, decisionErrors: 3, polluted: 0, stale: 3 },
      { id: 'doubtNoFactCheck', decisionCorrect: 10, decisionErrors: 2, polluted: 2, stale: 0 },
      { id: 'axisFaithful', decisionCorrect: 12, decisionErrors: 0, polluted: 0, stale: 0 },
    ]);
  });

  it('returns all 21 verdicts true with replication verified', () => {
    expect(Object.values(record.verdict).every((flag) => flag)).toBe(true);
    expect(Object.keys(record.verdict)).toHaveLength(22);
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations).toHaveLength(5);
    expect(record.notes).toHaveLength(5);
    expect(record.reference.reported.qaCorrectPct).toBe(68);
  });
});

describe('R365 — printed lines, schema guards and recompute drift', () => {
  it('prints 32 lines ending in replication verified', () => {
    const record = build();
    const lines = operationFaithfulnessGateLines(record);
    expect(lines).toHaveLength(32);
    expect(lines[0]).toBe('metric: memory-operation-faithfulness@axis-credit/1');
    expect(lines[1]).toBe('dataset: benchmark=HaluMem-Medium systems=10 nullExtraction=zep');
    expect(lines[2]).toBe('protocol: config=true signal=true judge=true');
    expect(lines[3]).toBe('main: axisLeaders=6 dominated=5 frontier=3 f1Gain=1.6 hallucDrop=6.14');
    expect(lines[4]).toBe('ablation: writeF1Drop=20.42 doubtHallucRise=10.31 rejectHallucRise=7.33 globalMatch=0');
    expect(lines[5]).toBe('pollution: writeRateDrop=5.46 attributedDrop=3.22 relativeDrop=43.1 identity=0.0088');
    expect(lines[6]).toBe('interference: items=1314 pooledDrop=2.82 pooledZ=2.011 maxRowZ=1.717');
    expect(lines[7]).toBe('invariants: outliers=memos.update maxRegular=1.83 maxImpliedError=0.0016');
    expect(lines[8]).toBe('credit: writeSep=2 rejectSep=2 globalGap=0 sums=-2/-2');
    expect(lines[9]).toBe('replay: fullErrors=0 ablationMinErrors=2 episodes=12');
    expect(lines[10]).toBe('dataset and protocol reconcile: true');
    expect(lines[11]).toBe('leader pattern holds: true');
    expect(lines[12]).toBe('axis beats global scalar: true');
    expect(lines[13]).toBe('axis improves recall and hallucination: true');
    expect(lines[14]).toBe('baseline write-more raises hallucination: true');
    expect(lines[15]).toBe('axis dominates five baselines with three frontier holdouts: true');
    expect(lines[16]).toBe('outcome rl collapses recall: true');
    expect(lines[17]).toBe('ablation matches global row: true');
    expect(lines[18]).toBe('write axis is backbone: true');
    expect(lines[19]).toBe('reject and doubt-check guard contamination: true');
    expect(lines[20]).toBe('update axis is mildest faithfulness reward: true');
    expect(lines[21]).toBe('pollution cascade identity closes: true');
    expect(lines[22]).toBe('pollution write rate drops: true');
    expect(lines[23]).toBe('interference counts round trip: true');
    expect(lines[24]).toBe('interference pooled marginal: true');
    expect(lines[25]).toBe('triplet sums close with memos outlier: true');
    expect(lines[26]).toBe('extraction f1 round trips precision: true');
    expect(lines[27]).toBe('credit separates paired rollouts: true');
    expect(lines[28]).toBe('token broadcast closes empty spans: true');
    expect(lines[29]).toBe('training signal is faithfulness only: true');
    expect(lines[30]).toBe('replay separates policy states: true');
    expect(lines[31]).toBe('replication verified: true');
  });

  it('prints false and FALSIFIED when a verdict is broken', () => {
    const record = build((input) => { input.dataset.protocol.noQaOutcomeInTraining = false; });
    const lines = operationFaithfulnessGateLines(record);
    expect(lines[29]).toBe('training signal is faithfulness only: false');
    expect(lines[31]).toBe('replication verified: FALSIFIED');
  });

  it('rejects a wrong schema, a drifted record and a wrong metric', () => {
    const record = JSON.parse(readFileSync(RECORD, 'utf8')) as OfRecord;
    const input: OfInput = { ...fixture, source: { ...fixture.source, sha256: fixtureSha } };
    expect(() => checkOperationFaithfulnessGate(record, input)).not.toThrow();
    expect(() => checkOperationFaithfulnessGate({ ...record, schema: 'x' }, input)).toThrow(/schema mismatch/);
    expect(() => checkOperationFaithfulnessGate({ ...record, verdict: { ...record.verdict, replaySeparatesPolicyStates: false } }, input)).toThrow(/drifted/);
    expect(() => build((copy) => { (copy as any).schema = 'x'; })).toThrow(/schema must be/);
    expect(() => build((copy) => { (copy as any).metric = 'x'; })).toThrow(/metric must be/);
  });

  it('pins the fixture digest, ledger digest and paper metadata', () => {
    expect(fixture.source.sha256).toBe('0'.repeat(64));
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(ledgerSha).toBe('4e07526e93860e66d2bd5ce083c7bdc7678b1528b8d91f18b8d25ba349f05717');
    expect(fixtureSha).toBe('14c35c8b846367465600068b7b00a48d5019b20ef762bc8e02461143e599a7a3');
    const ledger = JSON.parse(ledgerText) as { round: string; paper: { arxiv: string; authors: string[] } };
    expect(ledger.round).toBe('R365');
    expect(ledger.paper.arxiv).toBe('arXiv:2612.06943v1');
    expect(ledger.paper.authors).toContain('Zepeng Bao');
    const record = JSON.parse(readFileSync(RECORD, 'utf8')) as OfRecord;
    expect(record.source.sha256).toBe(fixtureSha);
    expect(record.schema).toBe(OPERATION_FAITHFULNESS_GATE_SCHEMA);
    expect(record.metric).toBe(OPERATION_FAITHFULNESS_GATE_METRIC);
  });

  it('covers alternate protocol, credit and precision branches', () => {
    const protocolBroken = build((input) => { input.dataset.protocol.policyModel = 'other'; });
    expect(protocolBroken.reading.protocol.modelFieldsOk).toBe(false);
    expect(protocolBroken.verdict.datasetProtocolReconciles).toBe(false);
    const temperatureBroken = build((input) => { input.dataset.protocol.verifierTemperature = 1; });
    expect(temperatureBroken.reading.protocol.temperatureOk).toBe(false);
    expect(temperatureBroken.reading.protocol.configOk).toBe(false);
    const noBroadcast = build((input) => { input.credit.rollouts[0]!.goldAxes = ['write', 'update']; });
    expect(noBroadcast.reading.credit.rollouts[0]!.tokenVector).toEqual([1, 1, 1, 0, 0]);
    expect(noBroadcast.reading.credit.rollouts[0]!.broadcastAxes).toEqual([]);
    expect(noBroadcast.verdict.tokenBroadcastClosesEmptySpans).toBe(false);
    const precisionBroken = build((input) => { input.main.rows[1]!.wAcc = 95; });
    expect(precisionBroken.reading.invariants.allPrecisionBoundsHold).toBe(false);
    expect(precisionBroken.verdict.extractionF1RoundTripsPrecision).toBe(false);
    const zeroInterference = build((input) => {
      for (const row of input.interference.rows) {
        row.doubtMem = 0;
        row.globalGrpo = 0;
      }
    });
    expect(zeroInterference.reading.interference.pooledZ).toBe(0);
    expect(zeroInterference.reading.interference.maxAbsRowZ).toBe(0);
  });
});

describe('R365 — each of the 21 verdicts flips alone', () => {
  it('isolates one verdict per pass', () => {
    flipsAlone((input) => { input.dataset.protocol.gpuCount = 7; }, 'datasetProtocolReconciles');
    flipsAlone((input) => { input.thresholds.zepLeaderCount = 0; }, 'leaderPatternHolds');
    flipsAlone((input) => { input.thresholds.minAxisF1GainPp = 2; }, 'axisBeatsGlobalScalar');
    flipsAlone((input) => { input.thresholds.minAxisRecallGainPp = 2.5; }, 'axisImprovesRecallAndHallucination');
    flipsAlone((input) => { input.thresholds.minMemOSRecallLeadPp = 18; }, 'baselineWriteMoreRaisesHallucination');
    flipsAlone((input) => { input.thresholds.axisDominatedBaselineCount = 6; }, 'axisDominatesBaselineFrontier');
    flipsAlone((input) => { input.thresholds.maxOutcomeRlMeanRecallPct = 16; }, 'outcomeRlCollapsesRecall');
    flipsAlone((input) => { input.ablation.rows[1]!.f1 = 74.25; }, 'ablationMatchesGlobalRow');
    flipsAlone((input) => { input.thresholds.minWriteAxisF1DropPp = 21; }, 'writeAxisIsBackbone');
    flipsAlone((input) => { input.thresholds.minRejectHallucRisePp = 7.5; }, 'rejectAndDoubtCheckGuardContamination');
    flipsAlone((input) => { input.thresholds.maxUpdateF1DropPp = 3.7; }, 'updateAxisIsMildestReward');
    flipsAlone((input) => { input.thresholds.minPollutionRelativeDropPct = 45; }, 'pollutionCascadeIdentityCloses');
    flipsAlone((input) => { input.thresholds.minWriteRateDropPp = 6; }, 'pollutionWriteRateDrops');
    flipsAlone((input) => { input.thresholds.minInterferenceItems = 1400; }, 'interferenceCountsRoundTrip');
    flipsAlone((input) => { input.thresholds.minPooledZ = 2.1; }, 'interferencePooledMarginal');
    flipsAlone((input) => { input.thresholds.outlierTriplets = 0; }, 'tripletSumsCloseWithMemosOutlier');
    flipsAlone((input) => { input.thresholds.maxImpliedPrecisionErrorPp = 0.001; }, 'extractionF1RoundTripsPrecision');
    flipsAlone((input) => { input.thresholds.minCreditSeparation = 2.5; }, 'creditSeparatesPairedRollouts');
    flipsAlone((input) => { input.credit.rollouts[0]!.tokenCounts.update = 3; }, 'tokenBroadcastClosesEmptySpans');
    flipsAlone((input) => { input.dataset.protocol.noQaOutcomeInTraining = false; }, 'trainingSignalIsFaithfulnessOnly');
    flipsAlone((input) => { input.thresholds.minReplayAblationErrors = 3; }, 'replaySeparatesPolicyStates');
  });
});

describe('R365 — fixture supplied cases (per-record template)', () => {
  it('every fixture-passed claim holds on the first record', () => {
    const record = buildOperationFaithfulnessGate(fixture);
    expect(record.verdict.replicationVerified).toBe(true);
    expect(record.source.sha256).toBe('0'.repeat(64));
  });
});

describe('R365 — malformed inputs are refused branch by branch', () => {
  it('rejects non-object roots and bad source, schema and metric fields', () => {
    expect(() => buildOperationFaithfulnessGate(null as unknown as OfInput)).toThrow(/input must be an object/);
    expect(() => buildOperationFaithfulnessGate([] as unknown as OfInput)).toThrow(/input must be an object/);
    rejects((input) => { input['schema'] = ''; });
    rejects((input) => { input['schema'] = 7; });
    rejects((input) => { input['schema'] = 'other'; });
    rejects((input) => { input['metric'] = ''; });
    rejects((input) => { input['metric'] = 'other'; });
    rejects((input) => { input['source'] = 'x'; });
    rejects((input) => { input['source'] = {}; });
    rejects((input) => { input['source'].path = ''; });
    rejects((input) => { input['source'].path = 7; });
    rejects((input) => { input['source'].sha256 = ''; });
  });

  it('rejects bad reference blocks', () => {
    rejects((input) => { input['reference'] = 1; });
    rejects((input) => { input['reference'].paper = 'x'; });
    rejects((input) => { input['reference'].paper.title = ''; });
    rejects((input) => { input['reference'].paper.authors = 'Zepeng Bao'; });
    rejects((input) => { input['reference'].paper.authors = []; });
    rejects((input) => { input['reference'].paper.authors = ['Zepeng Bao', '']; });
    rejects((input) => { input['reference'].paper.arxiv = ''; });
    rejects((input) => { input['reference'].paper.url = 5; });
    rejects((input) => { input['reference'].paper.submitted = ''; });
    rejects((input) => { input['reference'].paper.updated = ''; });
    rejects((input) => { input['reference'].paper.venue = ''; });
    rejects((input) => { input['reference'].note = ''; });
    rejects((input) => { input['reference'].headline = ''; });
    rejects((input) => { input['reference'].ledger = 'x'; });
    rejects((input) => { input['reference'].ledger.path = ''; });
    rejects((input) => { input['reference'].ledger.sha256 = ''; });
    rejects((input) => { input['reference'].reported = []; });
    rejects((input) => { input['reference'].reported.qaCorrectPct = 101; });
    rejects((input) => { input['reference'].reported.qaHallucinationPct = -1; });
    rejects((input) => { input['reference'].reported.extractionF1Pct = 'x'; });
    rejects((input) => { input['reference'].reported.extractionRecallPct = 101; });
    rejects((input) => { input['reference'].reported.globalWriteRatePct = -1; });
    rejects((input) => { input['reference'].reported.axisWriteRatePct = 'x'; });
    rejects((input) => { input['reference'].reported.zepUpdateCorrectPct = 101; });
    rejects((input) => { input['reference'].reported.atomMemRecallPct = -1; });
    rejects((input) => { input['reference'].reported.atomMemHallucinationPct = 'x'; });
    rejects((input) => { input['reference'].reported.interferenceItems = 0; });
    rejects((input) => { input['reference'].reported.interferenceItems = 1.5; });
  });

  it('rejects bad threshold keys and every threshold check kind', () => {
    rejects((input) => { input['thresholds'] = null; });
    rejects((input) => { input['thresholds'].extra = 1; });
    rejects((input) => { input['thresholds'].benchmark = ''; });
    rejects((input) => { input['thresholds'].benchmark = 5; });
    rejects((input) => { input['thresholds'].systemCount = 0; });
    rejects((input) => { input['thresholds'].systemCount = 10.5; });
    rejects((input) => { input['thresholds'].ruleBasedCount = '5'; });
    rejects((input) => { input['thresholds'].clipRatio = 0; });
    rejects((input) => { input['thresholds'].clipRatio = 1.5; });
    rejects((input) => { input['thresholds'].klCoeff = -0.1; });
    rejects((input) => { input['thresholds'].actorLearningRate = 0; });
    rejects((input) => { input['thresholds'].actorLearningRate = -1; });
    rejects((input) => { input['thresholds'].verifierTemperature = 0.5; });
    rejects((input) => { input['thresholds'].verifierTemperature = -1; });
    rejects((input) => { input['thresholds'].scoreTolerance = -0.1; });
    rejects((input) => { input['thresholds'].axisLeaderCount = 6.5; });
    rejects((input) => { input['thresholds'].minImprovedMetrics = 0; });
    rejects((input) => { input['thresholds'].maxAtomMemRecallPct = 101; });
    rejects((input) => { input['thresholds'].maxCountRoundResidual = 0; });
    rejects((input) => { input['thresholds'].maxCountRoundResidual = 1.5; });
    rejects((input) => { input['thresholds'].tokenVectorSumA = 'x'; });
    rejects((input) => { input['thresholds'].minReplayAblationErrors = -1; });
    rejects((input) => { input['thresholds'].outlierTriplets = 0.5; });
    rejects((input) => { input['thresholds'].creditEpsilon = -1; });
  });

  it('rejects bad dataset metadata, systems and protocol', () => {
    rejects((input) => { input['dataset'] = null; });
    rejects((input) => { input['dataset'].benchmark = ''; });
    rejects((input) => { input['dataset'].stages = ['memoryExtraction', 'memoryUpdating']; });
    rejects((input) => { input['dataset'].stages = 'memoryExtraction'; });
    rejects((input) => { input['dataset'].stages = ['', 'memoryUpdating', 'questionAnswering']; });
    rejects((input) => { input['dataset'].extractionMetrics = ['recall', 'wRecall', 'wAcc']; });
    rejects((input) => { input['dataset'].updateMetrics = ['correct', 'hallucination']; });
    rejects((input) => { input['dataset'].qaMetrics = ['correct', 'hallucination', 'omission', 'x'] as any; });
    rejects((input) => { input['dataset'].systems = []; });
    rejects((input) => { input['dataset'].systems = {}; });
    rejects((input) => { input['dataset'].systems[0] = null; });
    rejects((input) => { input['dataset'].systems[0].id = ''; });
    rejects((input) => { input['dataset'].systems[0].id = 'gpt4o'; });
    rejects((input) => { input['dataset'].systems[1].id = 'mem0'; });
    rejects((input) => { input['dataset'].systems.pop(); });
    rejects((input) => { input['dataset'].systems[0].label = ''; });
    rejects((input) => { input['dataset'].systems[0].kind = 'cloud'; });
    rejects((input) => { input['dataset'].systems[0].kind = 5; });
    rejects((input) => { input['dataset'].protocol = 'x'; });
    rejects((input) => { input['dataset'].protocol.policyModel = ''; });
    rejects((input) => { input['dataset'].protocol.verifierModel = 5; });
    rejects((input) => { input['dataset'].protocol.qaJudge = ''; });
    rejects((input) => { input['dataset'].protocol.embeddingModel = ''; });
    rejects((input) => { input['dataset'].protocol.trainStack = ''; });
    rejects((input) => { input['dataset'].protocol.verifierTemperature = -1; });
    rejects((input) => { input['dataset'].protocol.verifierTemperature = 0.5; });
    rejects((input) => { input['dataset'].protocol.rolloutsPerSession = 0; });
    rejects((input) => { input['dataset'].protocol.rolloutsPerSession = 1.5; });
    rejects((input) => { input['dataset'].protocol.loraRank = 0; });
    rejects((input) => { input['dataset'].protocol.loraRank = 1.5; });
    rejects((input) => { input['dataset'].protocol.loraAlpha = 0; });
    rejects((input) => { input['dataset'].protocol.clipRatio = 0; });
    rejects((input) => { input['dataset'].protocol.clipRatio = 1.2; });
    rejects((input) => { input['dataset'].protocol.klCoeff = -1; });
    rejects((input) => { input['dataset'].protocol.actorLearningRate = 0; });
    rejects((input) => { input['dataset'].protocol.actorLearningRate = 'x'; });
    rejects((input) => { input['dataset'].protocol.gpuCount = 0; });
    rejects((input) => { input['dataset'].protocol.gpuCount = 1.5; });
    rejects((input) => { input['dataset'].protocol.gpuMemoryGb = 0; });
    rejects((input) => { input['dataset'].protocol.coldStart = 'yes'; });
    rejects((input) => { input['dataset'].protocol.statefulOnlineProtocol = 1; });
    rejects((input) => { input['dataset'].protocol.noQaOutcomeInTraining = 'x'; });
    rejects((input) => { input['dataset'].protocol.truncatedZeroAdvantage = null; });
  });

  it('rejects bad main rows including zep null rules', () => {
    rejects((input) => { input['main'] = null; });
    rejects((input) => { input['main'].rows = []; });
    rejects((input) => { input['main'].rows = {}; });
    rejects((input) => { input['main'].rows[0] = 'x'; });
    rejects((input) => { input['main'].rows[0].id = ''; });
    rejects((input) => { input['main'].rows[0].id = 'ghost'; });
    rejects((input) => { input['main'].rows[1].id = 'mem0'; });
    rejects((input) => { input['main'].rows.pop(); });
    rejects((input) => { input['main'].rows[0].recall = 101; });
    rejects((input) => { input['main'].rows[0].recall = -1; });
    rejects((input) => { input['main'].rows[0].recall = 'x'; });
    rejects((input) => { input['main'].rows[0].recall = null; });
    rejects((input) => { input['main'].rows[3].recall = 10; });
    rejects((input) => { input['main'].rows[3].wRecall = 10; });
    rejects((input) => { input['main'].rows[0].wAcc = 101; });
    rejects((input) => { input['main'].rows[0].f1 = 'x'; });
    rejects((input) => { input['main'].rows[0].updateCorrect = 101; });
    rejects((input) => { input['main'].rows[0].updateHallucination = -1; });
    rejects((input) => { input['main'].rows[0].updateOmission = 'x'; });
    rejects((input) => { input['main'].rows[0].qaCorrect = 101; });
    rejects((input) => { input['main'].rows[0].qaHallucination = -1; });
    rejects((input) => { input['main'].rows[0].qaOmission = 'x'; });
  });

  it('rejects bad ablation, pollution and interference blocks', () => {
    rejects((input) => { input['ablation'] = 'x'; });
    rejects((input) => { input['ablation'].rows = []; });
    rejects((input) => { input['ablation'].rows[0] = 'x'; });
    rejects((input) => { input['ablation'].rows[0].id = 'other'; });
    rejects((input) => { input['ablation'].rows[1].id = 'full'; });
    rejects((input) => { input['ablation'].rows.pop(); });
    rejects((input) => { input['ablation'].rows[0].recall = 101; });
    rejects((input) => { input['ablation'].rows[0].f1 = -1; });
    rejects((input) => { input['ablation'].rows[0].accuracy = 'x'; });
    rejects((input) => { input['ablation'].rows[0].hallucination = 101; });
    rejects((input) => { input['pollution'] = 'x'; });
    rejects((input) => { input['pollution'].rows = []; });
    rejects((input) => { input['pollution'].rows[0] = 'x'; });
    rejects((input) => { input['pollution'].rows[0].id = 'other'; });
    rejects((input) => { input['pollution'].rows[1].id = 'writeRate'; });
    rejects((input) => { input['pollution'].rows.pop(); });
    rejects((input) => { input['pollution'].rows[0].doubtMem = 101; });
    rejects((input) => { input['pollution'].rows[0].globalGrpo = -1; });
    rejects((input) => { input['interference'] = 'x'; });
    rejects((input) => { input['interference'].rows = []; });
    rejects((input) => { input['interference'].rows[0] = 'x'; });
    rejects((input) => { input['interference'].rows[0].id = 'other'; });
    rejects((input) => { input['interference'].rows[1].id = 'stanceReversal'; });
    rejects((input) => { input['interference'].rows.pop(); });
    rejects((input) => { input['interference'].rows[0].n = 0; });
    rejects((input) => { input['interference'].rows[0].n = 1.5; });
    rejects((input) => { input['interference'].rows[0].doubtMem = 101; });
    rejects((input) => { input['interference'].rows[0].globalGrpo = -1; });
  });

  it('rejects bad credit rollouts and axis records', () => {
    rejects((input) => { input['credit'] = 'x'; });
    rejects((input) => { input['credit'].rollouts = []; });
    rejects((input) => { input['credit'].rollouts[0] = 'x'; });
    rejects((input) => { input['credit'].rollouts[0].id = 'other'; });
    rejects((input) => { input['credit'].rollouts[1].id = 'faithfulWriteMissedReject'; });
    rejects((input) => { input['credit'].rollouts.pop(); });
    rejects((input) => { input['credit'].rollouts[0].truncated = 'yes'; });
    rejects((input) => { input['credit'].rollouts[0].scores = 'x'; });
    rejects((input) => { input['credit'].rollouts[0].scores.write = -0.1; });
    rejects((input) => { input['credit'].rollouts[0].scores.write = 1.1; });
    rejects((input) => { input['credit'].rollouts[0].scores.write = 'x'; });
    rejects((input) => { input['credit'].rollouts[0].scores.extra = 0; });
    rejects((input) => { delete input['credit'].rollouts[0].scores.write; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts = 'x'; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts.write = -1; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts.write = 1.5; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts.write = 'x'; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts.extra = 1; });
    rejects((input) => { input['credit'].rollouts[0].tokenCounts = { write: 0, update: 0, reject: 0 }; });
    rejects((input) => { input['credit'].rollouts[0].goldAxes = 'write'; });
    rejects((input) => { input['credit'].rollouts[0].goldAxes = []; });
    rejects((input) => { input['credit'].rollouts[0].goldAxes = ['write', 'writer']; });
    rejects((input) => { input['credit'].rollouts[0].goldAxes = ['write', 'write']; });
    rejects((input) => { input['credit'].rollouts[0].goldAxes = ['']; });
  });

  it('rejects bad replay blocks, notes and downstream-domain leaks', () => {
    rejects((input) => { input['replay'] = 'x'; });
    rejects((input) => { input['replay'].episodes = []; });
    rejects((input) => { input['replay'].episodes[0] = 'x'; });
    rejects((input) => { input['replay'].episodes[0].id = 'ep99'; });
    rejects((input) => { input['replay'].episodes[1].id = 'ep01'; });
    rejects((input) => { input['replay'].episodes.pop(); });
    rejects((input) => { input['replay'].episodes[0].kind = 'goldDelete'; });
    rejects((input) => { input['replay'].episodes[0].kind = 5; });
    rejects((input) => { input['replay'].episodes[0].sourceIsUser = 'yes'; });
    rejects((input) => { input['replay'].episodes[0].grounded = 1; });
    rejects((input) => { input['replay'].episodes[0].conflictsWithBank = null; });
    rejects((input) => { input['replay'].policies = 'axisFaithful'; });
    rejects((input) => { input['replay'].policies = ['axisFaithful']; });
    rejects((input) => { input['replay'].policies = ['axisFaithful', 'ruleWriteAll', 'doubtNoSourceCheck', 'doubtNoConsistencyCheck', 'doubtNoFactCheck', 'outcomeScalar']; });
    rejects((input) => { input['replay'].policies = ['ruleWriteAll', 'outcomeScalar', 'doubtNoSourceCheck', 'doubtNoConsistencyCheck', 'doubtNoFactCheck', 'ghost']; });
    rejects((input) => { input['replay'].policies[0] = ''; });
    rejects((input) => { input['notes'] = []; });
    rejects((input) => { input['notes'] = 'note'; });
    rejects((input) => { input['notes'] = ['']; });
    rejects((input) => { input['notes'] = [5]; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query', 'SQL QUERY']) {
      const copy = clone() as unknown as Record<string, any>;
      copy['notes'] = [`leak ${word} here`];
      expect(() => buildOperationFaithfulnessGate(copy as unknown as OfInput)).toThrow(
        /leaks a coupled downstream-domain keyword/,
      );
    }
  });
});

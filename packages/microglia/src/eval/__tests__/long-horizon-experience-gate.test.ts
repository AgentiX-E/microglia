/**
 * Tests for the R369 long-horizon experience gate (DejaVuBench, arXiv 2612.10884v1).
 *
 * Every suite count, comparison flag, pass-variance maximum, token ratio, harm count, suite delta,
 * lesson gap, marathon oracle/binary/Best-of-N comparison, seed-case range, extractor delta,
 * audit constant, cost ratio and 12-episode memory-reuse error is exercised directly; each of the
 * 22 verdicts is flipped alone and malformed inputs are refused branch by branch. Published
 * numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LHE_GATE_SCHEMA,
  LHE_GATE_METRIC,
  LHE_SUITE_IDS,
  LHE_DETAIL_SUITE_IDS,
  LHE_PRIMARY_MODEL_IDS,
  LHE_PRIMARY_ARM_IDS,
  LHE_MEMORY_ARM_IDS,
  LHE_MAIN_ARM_IDS,
  LHE_MARATHON_MODEL_IDS,
  LHE_COMPARISON_IDS,
  LHE_SEED_CASE_IDS,
  LHE_REPLAY_POLICY_IDS,
  LHE_REPLAY_ABLATION_POLICY_IDS,
  LHE_REPLAY_EPISODE_IDS,
  LHE_REPORTED_KEYS,
  LHE_VERDICT_LINES,
  LHE_SURVEY_TOP_FAILURE,
  lheRound1,
  lheRound2,
  lheRound3,
  lheRound4,
  lheSha256Hex,
  lhePercentOf,
  lheAbsClose,
  lheSum,
  lheMean,
  lheMin,
  lheMax,
  validateLongHorizonExperienceInput,
  buildLongHorizonExperienceGate,
  checkLongHorizonExperienceGate,
  longHorizonExperienceGateLines,
  type LheInput,
  type LheReading,
  type LheRecord,
} from '../long-horizon-experience-gate.js';

const FIXTURE = resolve(
  __dirname,
  '../../../../../eval/fixtures/long-horizon-experience-gate.json',
);
const SOURCES = resolve(
  __dirname,
  '../../../../../eval/results/history/long-horizon-experience-sources-r369.json',
);
const RECORD = resolve(
  __dirname,
  '../../../../../eval/results/poc-long-horizon-experience-gate-r369.json',
);
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as LheInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<LheInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<LheInput>;
}

function build(mutate: (input: DeepMutable<LheInput>) => void = () => {}): LheRecord {
  const copy = clone();
  mutate(copy);
  return buildLongHorizonExperienceGate(copy as unknown as LheInput);
}

function pinnedInput(): LheInput {
  const copy = clone() as unknown as LheInput;
  return { ...copy, source: { ...copy.source, sha256: fixtureSha } };
}

function rejects(mutate: (input: any) => void): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildLongHorizonExperienceGate(copy)).toThrow(RangeError);
}

function flipsAlone(
  mutate: (input: DeepMutable<LheInput>) => void,
  key: keyof LheRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof LheRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other]).toBe(true);
  }
}

const EXPECTED_LINES: string[] = ["metric: memory-long-horizon-transfer@pass-token-variance/1", "dataset: suites=6 cross=3/3 tasks=2017 core=1747 interruptions=200 crossTasks=1947/70 streamM=6-35 seeds=3 attempts=10 compaction=75 topK=10 models=7/6/9 comparison=13/12 prior=9/3/9/0 scales=7/10000/6000-35000 flags=4", "main: rows=30 detail=3x30 models=7/7 arms=6/4 maxResidual=0.05", "variance: memoryCells=63 controlCells=21 maxStd=40.99/4.48 ratio=9.15 overTen=18 controlAtFive=0", "efficiency: cells=21 delta=2.43/0.03/1.45 wins=12/13/13 input=3.36/0.62/0.77 output=0.12/0.38/0.71 eff=2/9/10 harm=1/6/7 range=-29.7..43.7/-39.7..38/-25.9..30.2", "icl: dab=60.35/52.22/-8.13/2.46 pol=47.49/56.17/8.68/6.28 api=49.58/56.31/6.73/3.07 avgDelta=2.43 residual=0", "fileStore: dab=60.93/0.58/0.55 pol=60.8/13.31/0.85 api=35.8/13.78/0.6 harm=6 eff=9 residual=0", "lessonGaps: rows=7 means=13.25/9.06/-4.19 posModels=7/6/2 seeds=15/16/11 residual=0", "marathon: models=6 avg=67.77/38.92/71.12/41.1/45.55 gains=28.85/30.02 minGain=6.7 oraclePos=12 bonWins=1/5/6 ties=2/1 bonAvg=-6.63/22.22 tokensLower=5/3 residual=0", "seedCases: cases=3 arms=4 seeds=3 fees=100/89/0/4 feeIds=100/9/0/2 rebate=80/48/0/14 max=100/89/0/14 means=93.33/48.67/6.67 iclZero=3 memoryPos=6", "extractor: seeds=3 computed=63.27/56.43/-6.83 printed=63.3/56.4/-6.8 deltas=1.8/-17/-5.3 spread=25.7/44.2 residual=0.1", "audit: events=10000 compactions=15 helpful=80 rollouts=93869 probe=80 leak=45/54/83.33 ruleRead=103/120/85.83 survey=102 decline=false topFailure=compaction degradation", "cost: inputK=405.58/1364.04/252.76/314.14 outputK=19.88/2.44/7.51/14.09 inputRatio=3.36/0.62/0.77 outputRatio=0.12/0.38/0.71 residual=0", "replay: episodes=12 policies=6 errors=9/4/7/7/3/0 ablation=3-7 full=0 signatures=6 counts=9/7/7/3/5", "dataset composition reconciles: true", "benchmark comparison reconciles: true", "main table rounds detail: true", "seed variance explodes with memory: true", "memory efficiency not success: true", "efficiency harm counted: true", "ICL tokens inflate: true", "file store API collapse: true", "lesson gap table reconciles: true", "lesson gap heterogeneous: true", "marathon feedback detail matters: true", "marathon retention not retry: true", "seed case variance reconciles: true", "seed case stale and specific: true", "extractor capability minor: true", "audit constants hold: true", "compaction no decline: true", "cost profile quantified: true", "replay control misses lessons: true", "replay memory policies fail on stale: true", "replay reuse blind fails exceptions: true", "replay scoped and detailed clean: true", "replication verified: true"];
const EXPECTED_READING: LheReading = {"dataset": {"suites": 6, "crossTaskSuites": 3, "crossAttemptSuites": 3, "tasksTotal": 2017, "tasksCore": 1747, "interruptions": 200, "crossTaskTasks": 1947, "crossAttemptTasks": 70, "streamMinM": 6, "streamMaxM": 35, "seeds": 3, "maxAttempts": 10, "compactionPct": 75, "topKNotes": 10, "mainModels": 7, "marathonModels": 6, "modelsTotal": 9, "dabStepTasks": 447, "policyDeskTasks": 1000, "policyDeskCore": 900, "policyDeskInterruptions": 100, "apiArchTasks": 500, "apiArchCore": 400, "apiArchInterruptions": 100, "sbvHardTasks": 45, "edgeBenchTasks": 10, "edgeBenchSourceTasks": 51, "sweMarathonTasks": 15, "sweMarathonSourceTasks": 20, "comparisonRows": 13, "priorRows": 12, "priorAgentic": 9, "priorOnline": 3, "priorCrossTask": 9, "priorCrossAttempt": 0, "priorSpecifiedScales": 7, "priorMaxTokenScaleK": 10000, "dejavuMinTokenScaleK": 6000, "dejavuMaxTokenScaleK": 35000, "dejavuFlags": 4}, "main": {"mainRows": 30, "detailRowsPerSuite": 30, "detailSuites": 3, "mainModels": 7, "mainArms": 6, "detailModels": 7, "detailArms": 4, "maxResidual": 0.05}, "variance": {"memoryCells": 63, "controlCells": 21, "maxMemoryStd": 40.99, "maxControlStd": 4.48, "stdRatio": 9.15, "memoryCellsOverTen": 18, "controlCellsAtFive": 0}, "efficiency": {"cells": 21, "iclAvgDelta": 2.43, "fileAvgDelta": 0.03, "mem0AvgDelta": 1.45, "iclWins": 12, "fileWins": 13, "mem0Wins": 13, "iclInputRatio": 3.36, "fileInputRatio": 0.62, "mem0InputRatio": 0.77, "iclOutputRatio": 0.12, "fileOutputRatio": 0.38, "mem0OutputRatio": 0.71, "iclEff": 2, "fileEff": 9, "mem0Eff": 10, "iclHarm": 1, "fileHarm": 6, "mem0Harm": 7, "iclMinDelta": -29.7, "iclMaxDelta": 43.7, "fileMinDelta": -39.7, "fileMaxDelta": 38, "mem0MinDelta": -25.9, "mem0MaxDelta": 30.2}, "icl": {"dabControl": 60.35, "dabIcl": 52.22, "dabDelta": -8.13, "polControl": 47.49, "polIcl": 56.17, "polDelta": 8.68, "apiControl": 49.58, "apiIcl": 56.31, "apiDelta": 6.73, "ratioDab": 2.46, "ratioPol": 6.28, "ratioApi": 3.07, "avgDelta": 2.43, "maxResidual": 0}, "fileStore": {"dabFile": 60.93, "dabDelta": 0.58, "polFile": 60.8, "polDelta": 13.31, "apiFile": 35.8, "apiDrop": 13.78, "ratioDab": 0.55, "ratioPol": 0.85, "ratioApi": 0.6, "harm": 6, "eff": 9, "maxResidual": 0}, "lessonGaps": {"rows": 7, "fileControlMean": 13.25, "mem0ControlMean": 9.06, "mem0FileMean": -4.19, "fileControlPosModels": 7, "mem0ControlPosModels": 6, "mem0FilePosModels": 2, "fileControlSeeds": 15, "mem0ControlSeeds": 16, "mem0FileSeeds": 11, "maxResidual": 0}, "marathon": {"models": 6, "fileOracleAvg": 67.77, "fileBinaryAvg": 38.92, "iclOracleAvg": 71.12, "iclBinaryAvg": 41.1, "bonAvg": 45.55, "fileOracleBinaryGain": 28.85, "iclOracleBinaryGain": 30.02, "minOracleGain": 6.7, "oraclePositiveCells": 12, "fileBinaryBonWins": 1, "fileBinaryBonTies": 2, "fileBinaryBonAvg": -6.63, "fileOracleBonWins": 5, "fileOracleBonTies": 1, "fileOracleBonAvg": 22.22, "fileOracleTokensLower": 5, "fileBinaryTokensLower": 3, "iclOracleBonWins": 6, "maxResidual": 0}, "seedCases": {"cases": 3, "armsPerCase": 4, "seedsPerCase": 3, "feesFileRange": 100, "feesMem0Range": 89, "feesIclRange": 0, "feesControlRange": 4, "feeIdsFileRange": 100, "feeIdsMem0Range": 9, "feeIdsIclRange": 0, "feeIdsControlRange": 2, "rebateFileRange": 80, "rebateMem0Range": 48, "rebateIclRange": 0, "rebateControlRange": 14, "maxFileRange": 100, "maxMem0Range": 89, "maxIclRange": 0, "maxControlRange": 14, "fileRangeMean": 93.33, "mem0RangeMean": 48.67, "controlRangeMean": 6.67, "iclZeroRangeCases": 3, "memoryPositiveRangeCases": 6}, "extractor": {"seeds": 3, "lunaComputed": 63.27, "solComputed": 56.43, "deltaComputed": -6.83, "lunaPrinted": 63.3, "solPrinted": 56.4, "deltaPrinted": -6.8, "delta42": 1.8, "delta43": -17, "delta44": -5.3, "lunaSpread": 25.7, "solSpread": 44.2, "maxResidual": 0.1}, "audit": {"eventsAudited": 10000, "compactionsMin": 15, "helpfulProgressPct": 80, "rolloutsAudited": 93869, "controlProbePct": 80, "rewardLeakRuns": 45, "rewardLeakTotal": 54, "rewardLeakPct": 83.33, "ruleReadTasks": 103, "ruleReadTotal": 120, "ruleReadPct": 85.83, "surveyUsers": 102, "compactionDeclineObserved": false, "surveyTopFailure": "compaction degradation"}, "cost": {"controlInputK": 405.58, "iclInputK": 1364.04, "fileInputK": 252.76, "mem0InputK": 314.14, "controlOutputK": 19.88, "iclOutputK": 2.44, "fileOutputK": 7.51, "mem0OutputK": 14.09, "iclInputRatio": 3.36, "fileInputRatio": 0.62, "mem0InputRatio": 0.77, "iclOutputRatio": 0.12, "fileOutputRatio": 0.38, "mem0OutputRatio": 0.71, "maxResidual": 0}, "replay": {"episodes": 12, "policies": 6, "errors": {"control": 9, "icl": 4, "fileReuseBlind": 7, "mem0AppendOnly": 7, "nativeHarness": 3, "scopedRecheck": 0}, "signatures": {"control": "ep01,ep02,ep03,ep04,ep05,ep06,ep08,ep09,ep11", "icl": "ep03,ep06,ep07,ep11", "fileReuseBlind": "ep03,ep04,ep06,ep07,ep09,ep10,ep11", "mem0AppendOnly": "ep03,ep05,ep06,ep07,ep09,ep11,ep12", "nativeHarness": "ep03,ep06,ep07", "scopedRecheck": ""}, "ablationMin": 3, "ablationMax": 7, "fullErrors": 0, "uniqueSignatures": 6, "needsLessonCount": 9, "staleCount": 7, "shiftCount": 7, "exceptionCount": 3, "detailCount": 5, "controlMatchesLessons": true, "mem0MatchesStale": true, "iclMatchesStaleAndShift": true, "fileCoversShiftOrException": true, "nativeMatchesStaleShiftNoDetail": true, "scopedClean": true}};

describe('R369 — constants, ids and arithmetic helpers', () => {
  it('pins the schema, metric and id tables', () => {
    expect(LHE_GATE_SCHEMA).toBe('microglia.long-horizon-experience-gate/1');
    expect(LHE_GATE_METRIC).toBe('memory-long-horizon-transfer@pass-token-variance/1');
    expect(LHE_SUITE_IDS).toEqual([
      'dabStep', 'policyDesk', 'apiArch', 'sbvHard', 'edgeBenchLite', 'sweMarathon',
    ]);
    expect(LHE_DETAIL_SUITE_IDS).toEqual(['dabStep', 'policyDesk', 'apiArch']);
    expect(LHE_PRIMARY_MODEL_IDS).toHaveLength(7);
    expect(LHE_PRIMARY_MODEL_IDS[0]).toBe('claudeSonnet55');
    expect(LHE_PRIMARY_ARM_IDS).toEqual(['control', 'icl', 'fileStore', 'mem0']);
    expect(LHE_MEMORY_ARM_IDS).toEqual(['icl', 'fileStore', 'mem0']);
    expect(LHE_MAIN_ARM_IDS).toHaveLength(6);
    expect(LHE_MARATHON_MODEL_IDS).toHaveLength(6);
    expect(LHE_COMPARISON_IDS).toHaveLength(13);
    expect(LHE_COMPARISON_IDS[12]).toBe('dejaVuBench');
    expect(LHE_SEED_CASE_IDS).toEqual(['fees', 'feeIds', 'rebate']);
    expect(LHE_REPLAY_POLICY_IDS).toEqual([
      'control', 'icl', 'fileReuseBlind', 'mem0AppendOnly', 'nativeHarness', 'scopedRecheck',
    ]);
    expect(LHE_REPLAY_ABLATION_POLICY_IDS).toEqual([
      'icl', 'fileReuseBlind', 'mem0AppendOnly', 'nativeHarness',
    ]);
    expect(LHE_REPLAY_EPISODE_IDS).toHaveLength(12);
    expect(LHE_REPLAY_EPISODE_IDS[11]).toBe('ep12');
    expect(LHE_REPORTED_KEYS).toHaveLength(25);
    expect(LHE_VERDICT_LINES).toHaveLength(22);
    expect(LHE_SURVEY_TOP_FAILURE).toBe('compaction degradation');
  });

  it('rounds, hashes and aggregates deterministically', () => {
    expect(lheRound1(-29.75)).toBe(-29.7);
    expect(lheRound1(30.15)).toBe(30.2);
    expect(lheRound2(56.155)).toBe(56.16);
    expect(lheRound3(0.050000000000011)).toBe(0.05);
    expect(lheRound4(0.12344)).toBe(0.1234);
    expect(lheSha256Hex(Buffer.from('', 'utf8'))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(lhePercentOf(45, 54)).toBe(83.33);
    expect(lhePercentOf(103, 120)).toBe(85.83);
    expect(lheAbsClose(1.005, 1, 0.01)).toBe(true);
    expect(lheAbsClose(1.02, 1, 0.01)).toBe(false);
    expect(lheSum([1, 2, 3])).toBe(6);
    expect(lheMean([1, 2, 3, 4])).toBe(2.5);
    expect(lheMin([3, 1, 2])).toBe(1);
    expect(lheMax([3, 1, 2])).toBe(3);
  });
});

describe('R369 — fixture, ledger and reference pins', () => {
  it('pins the fixture digest, source ledger digest and paper metadata', () => {
    expect(fixtureSha).toBe('be088615cdc192226e9286bdf86af757be3174f6c73057f2e9041aec9320ce1b');
    expect(ledgerSha).toBe('802ebfd2c2d50ffa2e0d2931ebd6492522e51a15b3bd3aa87bf0b0faf9dce938');
    expect(fixture.source.sha256).toBe('0'.repeat(64));
    expect(fixture.reference.paper.title).toBe(
      'DejaVuBench: Do Agents Learn from Experience over Ultra-Long Horizons?',
    );
    expect(fixture.reference.paper.authors).toEqual([
      'Dongyang Fan', 'Alex Gronskiy', 'JP Vasseur', 'Besmira Nushi',
    ]);
    expect(fixture.reference.paper.arxiv).toBe('arXiv:2612.10884v1');
    expect(fixture.reference.paper.url).toBe('https://arxiv.org/abs/2612.10884');
    expect(fixture.reference.paper.submitted).toBe('2026-12-07');
    expect(fixture.reference.paper.venue).toBe('arXiv preprint (cs.LG)');
    expect(fixture.reference.ledger.path).toBe(
      'eval/results/history/long-horizon-experience-sources-r369.json',
    );
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(fixture.reference.headline).toContain('path-dependent');
    expect(Object.keys(fixture.reference.reported)).toHaveLength(25);
    expect(fixture.reference.reported.suites).toBe(6);
    expect(fixture.reference.reported.tasksTotal).toBe(2017);
    expect(fixture.reference.reported.rolloutsAudited).toBe(93869);
    expect(fixture.notes).toHaveLength(5);
    expect(fixture.notes[0]).toContain('DABStep 447');
  });

  it('recomputes the full reading and passes all 22 verdicts', () => {
    const record = build();
    expect(record.reading).toEqual(EXPECTED_READING);
    expect(Object.keys(record.verdict)).toHaveLength(23);
    expect(record.verdict.replicationVerified).toBe(true);
    for (const key of Object.keys(record.verdict) as (keyof LheRecord['verdict'])[]) {
      expect(record.verdict[key]).toBe(true);
    }
    expect(record.source).toEqual(fixture.source);
    expect(record.reference).toEqual(fixture.reference);
    expect(record.notes).toEqual(fixture.notes);
  });

  it('round-trips the pinned fixture through validation', () => {
    const copy = pinnedInput();
    expect(() => validateLongHorizonExperienceInput(copy)).not.toThrow();
    const record = build();
    const pinned = buildLongHorizonExperienceGate(copy);
    expect(pinned.source.sha256).toBe(fixtureSha);
    expect(pinned.reading).toEqual(record.reading);
    expect(pinned.verdict).toEqual(record.verdict);
  });

  it('prints all 37 gate lines exactly', () => {
    const record = build();
    const lines = longHorizonExperienceGateLines(record);
    expect(lines).toEqual(EXPECTED_LINES);
    expect(lines).toHaveLength(37);
    expect(lines[0]).toBe('metric: memory-long-horizon-transfer@pass-token-variance/1');
    expect(lines[36]).toBe('replication verified: true');
  });

  it('pins four dimensions and five limitations', () => {
    const record = build();
    expect(record.dimensions.map((row) => [row.name, row.status])).toEqual([
      ['arithmetic-recompute', 'comparable'],
      ['published-tables', 'not-comparable'],
      ['fixture-digest', 'comparable'],
      ['microglia-workload', 'not-comparable'],
    ]);
    expect(record.limitations).toHaveLength(5);
    expect(record.limitations[3]).toContain('-5.2');
    expect(record.limitations[4]).toContain('qualitative findings');
  });

  it('recomputes the committed record byte for byte', () => {
    const text = readFileSync(RECORD, 'utf8');
    const record = JSON.parse(text) as LheRecord;
    const input = pinnedInput();
    const validated = checkLongHorizonExperienceGate(record, input);
    expect(validated).toEqual(record);
    expect(record.source.sha256).toBe(fixtureSha);
    expect(record.verdict.replicationVerified).toBe(true);
    expect(JSON.stringify(record)).toBe(JSON.stringify(buildLongHorizonExperienceGate(input)));
  });

  it('refuses schema mismatch, drifted records and non-object records', () => {
    const record = build();
    expect(() =>
      checkLongHorizonExperienceGate({ ...record, schema: 'microglia.other/1' }, pinnedInput()),
    ).toThrow(/record schema mismatch/);
    expect(() =>
      checkLongHorizonExperienceGate(
        { ...record, verdict: { ...record.verdict, datasetCompositionReconciles: false } },
        pinnedInput(),
      ),
    ).toThrow(/record drifted from the fixture recompute/);
    expect(() => checkLongHorizonExperienceGate(null, pinnedInput())).toThrow(RangeError);
    expect(() => checkLongHorizonExperienceGate([], pinnedInput())).toThrow(RangeError);
  });

  it('turns one flipped threshold into a false line and FALSIFIED replication', () => {
    const record = build((input) => {
      input.thresholds.expectedTasksTotal = 2018;
    });
    expect(record.verdict.datasetCompositionReconciles).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    const lines = longHorizonExperienceGateLines(record);
    expect(lines).toContain('dataset composition reconciles: false');
    expect(lines[36]).toBe('replication verified: FALSIFIED');
  });

  it('pins replay error sets, signatures and six-policy ablation', () => {
    const { replay } = build().reading;
    expect(replay.episodes).toBe(12);
    expect(replay.policies).toBe(6);
    expect(replay.errors).toEqual({
      control: 9,
      icl: 4,
      fileReuseBlind: 7,
      mem0AppendOnly: 7,
      nativeHarness: 3,
      scopedRecheck: 0,
    });
    expect(replay.signatures.control).toBe('ep01,ep02,ep03,ep04,ep05,ep06,ep08,ep09,ep11');
    expect(replay.signatures.icl).toBe('ep03,ep06,ep07,ep11');
    expect(replay.signatures.fileReuseBlind).toBe('ep03,ep04,ep06,ep07,ep09,ep10,ep11');
    expect(replay.signatures.mem0AppendOnly).toBe('ep03,ep05,ep06,ep07,ep09,ep11,ep12');
    expect(replay.signatures.nativeHarness).toBe('ep03,ep06,ep07');
    expect(replay.signatures.scopedRecheck).toBe('');
    expect(replay.ablationMin).toBe(3);
    expect(replay.ablationMax).toBe(7);
    expect(replay.fullErrors).toBe(0);
    expect(replay.uniqueSignatures).toBe(6);
    expect(replay.needsLessonCount).toBe(9);
    expect(replay.staleCount).toBe(7);
    expect(replay.shiftCount).toBe(7);
    expect(replay.exceptionCount).toBe(3);
    expect(replay.detailCount).toBe(5);
    expect(replay.controlMatchesLessons).toBe(true);
    expect(replay.mem0MatchesStale).toBe(true);
    expect(replay.iclMatchesStaleAndShift).toBe(true);
    expect(replay.fileCoversShiftOrException).toBe(true);
    expect(replay.nativeMatchesStaleShiftNoDetail).toBe(true);
    expect(replay.scopedClean).toBe(true);
  });

  it('flips each of the 22 verdicts alone', () => {
    flipsAlone((input) => { input.thresholds.expectedTasksTotal = 2018; }, 'datasetCompositionReconciles');
    flipsAlone((input) => { input.thresholds.expectedPriorAgentic = 8; }, 'benchmarkComparisonReconciles');
    flipsAlone((input) => { input.thresholds.maxMainDetailResidual = 0.01; }, 'mainTableRoundsDetail');
    flipsAlone((input) => { input.thresholds.expectedMaxMemoryStd = 41.5; }, 'seedVarianceExplodes');
    flipsAlone((input) => { input.thresholds.maxAvgDeltaPp = 1; }, 'memoryEfficiencyNotSuccess');
    flipsAlone((input) => { input.thresholds.expectedFileHarm = 5; }, 'efficiencyHarmCounted');
    flipsAlone((input) => { input.thresholds.expectedIclInputRatioDab = 2.6; }, 'iclTokensInflate');
    flipsAlone((input) => { input.thresholds.maxApiFilePass = 30; }, 'fileStoreApiCollapse');
    flipsAlone((input) => { input.thresholds.expectedLessonRows = 8; }, 'lessonGapTableReconciles');
    flipsAlone((input) => { input.thresholds.expectedMem0FilePosModels = 3; }, 'lessonGapHeterogeneous');
    flipsAlone((input) => { input.thresholds.minOracleGainPp = 7.5; }, 'marathonFeedbackDetailMatters');
    flipsAlone((input) => { input.thresholds.expectedFileBinaryBonWins = 2; }, 'marathonRetentionNotRetry');
    flipsAlone((input) => { input.thresholds.expectedFeesControlRange = 5; }, 'seedCaseVarianceReconciles');
    flipsAlone((input) => { input.thresholds.expectedIclZeroRangeCases = 2; }, 'seedCaseStaleAndSpecific');
    flipsAlone((input) => { input.thresholds.expectedLunaSpread = 26; }, 'extractorCapabilityMinor');
    flipsAlone((input) => { input.thresholds.expectedRolloutsAudited = 93870; }, 'auditConstantsHold');
    flipsAlone((input) => { input.thresholds.expectCompactionDecline = true; }, 'compactionNoDecline');
    flipsAlone((input) => { input.thresholds.expectedControlInputK = 405; }, 'costProfileQuantified');
    flipsAlone((input) => { input.thresholds.expectedReplayLessons = 10; }, 'replayControlMissesLessons');
    flipsAlone((input) => { input.thresholds.expectedReplayStale = 8; }, 'replayMemoryPoliciesFailOnStale');
    flipsAlone((input) => { input.thresholds.expectedReplayException = 4; }, 'replayReuseBlindFailsExceptions');
    flipsAlone((input) => { input.thresholds.expectedReplayDetail = 6; }, 'replayScopedAndDetailedClean');
  });
});

describe('R369 — malformed inputs are refused branch by branch', () => {
  it('rejects schema, metric, source, paper, ledger and notes faults', () => {
    rejects((input) => { input.schema = 'other'; });
    rejects((input) => { input.metric = 'other'; });
    rejects((input) => { input.source = null; });
    rejects((input) => { input.source.path = ''; });
    rejects((input) => { input.source.sha256 = 'abc'; });
    rejects((input) => { input.source.sha256 = 'A'.repeat(64); });
    rejects((input) => { input.reference = []; });
    rejects((input) => { input.reference.paper.title = ''; });
    rejects((input) => { input.reference.paper.authors = []; });
    rejects((input) => { input.reference.paper.arxiv = 3; });
    rejects((input) => { input.reference.note = ''; });
    rejects((input) => { input.reference.headline = ''; });
    rejects((input) => { input.reference.ledger = null; });
    rejects((input) => { input.reference.ledger.sha256 = '0'.repeat(63); });
    rejects((input) => { delete input.reference.reported.suites; });
    rejects((input) => { input.reference.reported.extra = 1; });
    rejects((input) => { input.reference.reported.suites = 'six'; });
    rejects((input) => { input.reference.reported.suites = Number.NaN; });
    rejects((input) => { input.notes = []; });
    rejects((input) => { input.notes = 'x'; });
    rejects((input) => { input.notes = [1]; });
    rejects((input) => { input.notes = ['']; });
  });

  it('checks every threshold key and each threshold kind', () => {
    rejects((input) => { input.thresholds = []; });
    rejects((input) => { delete input.thresholds.expectedTasksTotal; });
    rejects((input) => { input.thresholds.unknownKey = 1; });
    rejects((input) => { input.thresholds.expectedTasksTotal = '2017'; });
    rejects((input) => { input.thresholds.expectedTasksTotal = 2017.5; });
    rejects((input) => { input.thresholds.expectedTasksTotal = 0; });
    rejects((input) => { input.thresholds.expectedReplayScopedErrors = -1; });
    rejects((input) => { input.thresholds.expectedReplayControlErrors = 1.5; });
    rejects((input) => { input.thresholds.expectedMaxMemoryStd = 101; });
    rejects((input) => { input.thresholds.expectedMaxMemoryStd = -1; });
    rejects((input) => { input.thresholds.expectedControlInputK = 0; });
    rejects((input) => { input.thresholds.benchmark = ''; });
    rejects((input) => { input.thresholds.paperId = 7; });
    rejects((input) => { input.thresholds.expectCompactionDecline = 'false'; });
    rejects((input) => { input.thresholds.maxMainDetailResidual = Number.POSITIVE_INFINITY; });
    for (const key of Object.keys(fixture.thresholds)) {
      rejects((input) => { delete input.thresholds[key]; });
    }
  });

  it('rejects dataset suites, comparison rows and unknown keys', () => {
    rejects((input) => { input.dataset = null; });
    rejects((input) => { input.dataset.suites = input.dataset.suites.slice(0, 5); });
    rejects((input) => { input.dataset.suites[1].id = 'dabStep'; });
    rejects((input) => { input.dataset.suites[0].kind = 'other'; });
    rejects((input) => { input.dataset.suites[0].tasks = 0; });
    rejects((input) => { input.dataset.suites[1].coreTasks = 900.5; });
    rejects((input) => { input.dataset.suites[0].interruptions = -1; });
    rejects((input) => { input.dataset.suites[0].sourceTasks = -1; });
    rejects((input) => { input.dataset.streamMinM = 0; });
    rejects((input) => { input.dataset.seeds = 0; });
    rejects((input) => { input.dataset.compactionPct = 150; });
    rejects((input) => { input.dataset.modelsTotal = 0; });
    rejects((input) => { input.dataset.comparison = input.dataset.comparison.slice(0, 12); });
    rejects((input) => { input.dataset.comparison[1].id = 'locomo'; });
    rejects((input) => { input.dataset.comparison[0].agentic = 1; });
    rejects((input) => { input.dataset.comparison[0].minTokenScaleK = -1; });
    rejects((input) => { input.dataset.extra = 1; });
  });

  it('rejects main and detail table faults', () => {
    rejects((input) => { input.main = input.main.slice(0, 29); });
    rejects((input) => { input.main[1].model = input.main[0].model; input.main[1].arm = input.main[0].arm; });
    rejects((input) => { input.main[0].model = 'other'; });
    rejects((input) => { input.main[0].model = 3; });
    rejects((input) => {
      input.detail.dabStep[0].model = 'deepseekV41Flash';
      input.detail.dabStep[0].arm = 'claudeCode';
    });
    rejects((input) => { input.main[0].arm = 'other'; });
    rejects((input) => { input.main[0].dabStep = null; });
    rejects((input) => { input.main[0].dabStep.pass = 120; });
    rejects((input) => { input.main[0].dabStep.inK = 0; });
    rejects((input) => { input.main[0].dabStep.outK = -1; });
    rejects((input) => { input.main[0].dabStep.passStd = -1; });
    rejects((input) => { input.detail = null; });
    rejects((input) => { input.detail.extra = []; });
    rejects((input) => { input.detail.dabStep = input.detail.dabStep.slice(0, 29); });
    rejects((input) => { input.detail.dabStep[1].model = input.detail.dabStep[0].model; input.detail.dabStep[1].arm = input.detail.dabStep[0].arm; });
    rejects((input) => { input.detail.dabStep[0].arm = 'other'; });
    rejects((input) => { input.detail.dabStep[0].reward = 101; });
    rejects((input) => { input.detail.dabStep[0].turns = 0; });
    rejects((input) => { input.detail.dabStep[0].turnsStd = -1; });
    rejects((input) => { input.detail.dabStep[0].rewardStd = -1; });
    rejects((input) => { input.detail.dabStep[0].outStd = -1; });
  });

  it('rejects lesson-gap, marathon, seed-case, extractor and finding faults', () => {
    rejects((input) => { input.lessonGaps = input.lessonGaps.slice(0, 6); });
    rejects((input) => { input.lessonGaps[1].model = input.lessonGaps[0].model; });
    rejects((input) => { input.lessonGaps[0].model = 'other'; });
    rejects((input) => { input.lessonGaps[0].fileControl = 'x'; });
    rejects((input) => { input.lessonGaps[0].fileControlSeeds = -1; });
    rejects((input) => { input.marathon = input.marathon.slice(0, 5); });
    rejects((input) => { input.marathon[1].model = input.marathon[0].model; });
    rejects((input) => { input.marathon[0].model = 'other'; });
    rejects((input) => { input.marathon[0].fileOracle = null; });
    rejects((input) => { input.marathon[0].fileOracle.tokensM = 0; });
    rejects((input) => { input.marathon[0].fileOracle.passPct = 101; });
    rejects((input) => { input.seedCases = input.seedCases.slice(0, 2); });
    rejects((input) => { input.seedCases[1].id = 'fees'; });
    rejects((input) => { input.seedCases[0].tasks = 0; });
    rejects((input) => { input.seedCases[0].arms = input.seedCases[0].arms.slice(0, 3); });
    rejects((input) => { input.seedCases[0].arms[1].id = 'fileStore'; });
    rejects((input) => { input.seedCases[0].arms[0].seeds = [1, 2]; });
    rejects((input) => { input.seedCases[0].arms[0].seeds = [1, 2, 101]; });
    rejects((input) => { input.extractor = null; });
    rejects((input) => { input.extractor.seeds = input.extractor.seeds.slice(0, 2); });
    rejects((input) => { input.extractor.seeds[0].seed = 0; });
    rejects((input) => { input.extractor.seeds[0].seed = 1; });
    rejects((input) => { input.extractor.seeds[0].luna = 101; });
    rejects((input) => { input.extractor.seeds[0].deltaPrinted = 'x'; });
    rejects((input) => { input.extractor.mean = null; });
    rejects((input) => { input.extractor.mean.sol = 101; });
    rejects((input) => { input.findings = null; });
    rejects((input) => { input.findings.eventsAudited = 0; });
    rejects((input) => { input.findings.helpfulProgressPct = 150; });
    rejects((input) => { input.findings.compactionDeclineObserved = 'false'; });
    rejects((input) => { input.findings.surveyTopFailure = ''; });
  });

  it('rejects replay faults and downstream domain words case-insensitively', () => {
    rejects((input) => { input.replay = null; });
    rejects((input) => { input.replay.episodes = input.replay.episodes.slice(0, 11); });
    rejects((input) => { input.replay.episodes[1].id = 'ep01'; });
    rejects((input) => { input.replay.episodes[0].id = 'ep13'; });
    rejects((input) => { input.replay.episodes[0].needsLesson = 1; });
    rejects((input) => { input.replay.policies = input.replay.policies.slice(0, 5); });
    rejects((input) => { input.replay.policies = 'x'; });
    rejects((input) => { input.replay.policies = [...input.replay.policies].reverse(); });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => { input.notes[0] = `contains ${word} token`; });
      rejects((input) => { input.notes[0] = `CONTAINS ${word.toUpperCase()} TOKEN`; });
    }
  });
});

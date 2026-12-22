/**
 * Tests for the R371 CertMem certain-answer gate (CertMem, arXiv 2612.24625v1).
 *
 * Every dataset cell, main-table average, token cost per correct answer, token-ratio
 * bound, size sweep, outcome split, ablation delta, build-cost ledger entry,
 * perturbation gradient, judge agreement statistic, error attribution, relabel
 * sensitivity, order claim and 12-scenario partial-order replay value is exercised
 * directly; each of the 22 verdicts is flipped alone and malformed inputs are
 * refused branch by branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CCA_GATE_SCHEMA,
  CCA_GATE_METRIC,
  CCA_BACKBONE_IDS,
  CCA_HARNESS_IDS,
  CCA_METHOD_IDS,
  CCA_BENCHMARK_IDS,
  CCA_SIZE_KEYS,
  CCA_SETTING_KEYS,
  CCA_ABLATION_VARIANTS,
  CCA_ERROR_SOURCES,
  CCA_REPLAY_POLICIES,
  CCA_REPLAY_ORDERS,
  CCA_REPLAY_IDS,
  CCA_REPORTED_KEYS,
  CCA_VERDICT_LINES,
  CCA_EXPECTED_MAIN_ROWS,
  CCA_EXPECTED_TOKEN_ROWS,
  CCA_EXPECTED_SIZE_ROWS,
  CCA_EXPECTED_ABLATION_ROWS,
  CCA_EXPECTED_OUTCOME_ROWS,
  CCA_EXPECTED_ERROR_ROWS,
  CCA_EXPECTED_REPLAY_SCENARIOS,
  ccaRound1,
  ccaRound2,
  ccaRound3,
  ccaRound4,
  ccaSha256Hex,
  ccaPercentOf,
  ccaAbsClose,
  ccaSum,
  ccaMean,
  ccaMin,
  ccaMax,
  validateCertMemInput,
  buildCertMemGate,
  checkCertMemGate,
  certMemGateLines,
  type CcaInput,
  type CcaRecord,
} from '../certmem-certain-answer-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/certmem-certain-answer-gate.json');
const SOURCES = resolve(
  __dirname,
  '../../../../../eval/results/history/certmem-certain-answer-sources-r371.json',
);
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-certmem-certain-answer-gate-r371.json');

const fixtureText = readFileSync(FIXTURE, 'utf8');
const ledgerText = readFileSync(SOURCES, 'utf8');
const recordText = readFileSync(RECORD, 'utf8');
const fixture = JSON.parse(fixtureText) as CcaInput;
const record = JSON.parse(recordText) as CcaRecord;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mutation(mutate: (draft: any) => void): CcaInput {
  const draft = clone(fixture) as any;
  mutate(draft);
  return draft as CcaInput;
}

function invalid(mutate: (draft: any) => void, pattern: RegExp): void {
  const draft = mutation(mutate);
  expect(() => validateCertMemInput(draft)).toThrow(pattern);
}

function withThreshold(key: string, value: unknown): CcaInput {
  const draft = clone(fixture) as any;
  draft.thresholds[key] = value;
  return draft as CcaInput;
}

function committedInput(): CcaInput {
  const draft = clone(fixture);
  return {
    ...draft,
    source: { ...draft.source, sha256: ccaSha256Hex(fixtureText) },
  };
}

const EXPECTED_READING = {"dataset":{"memeQuestions":1168,"memeV10Questions":1188,"memeRemovedQuestions":20,"memeRemovedProbes":10,"memeEpisodes":100,"memeFiller":"32k","memeVersion":"v1.1","memeAnswerable":948,"memeUndetermined":220,"memeSplitResidual":0,"memeRemovalResidual":0,"memeProbeResidual":0,"fcQuestions":600,"fcPerSize":200,"fcSingleHop":100,"fcMultiHop":100,"fcSizeSum":600,"fcSplitResidual":0,"fcpoQuestions":586,"fcpoPerSize0":195,"fcpoPerSize1":199,"fcpoPerSize2":192,"fcpoSizeSum":586,"fcpoAnswerable":462,"fcpoUndetermined":124,"fcpoSplitResidual":0,"fcpoUndeterminedMin":36,"fcpoUndeterminedMax":45,"fcpoBoundLow":108,"fcpoBoundHigh":135,"backbones":3,"harnesses":2,"methods":8,"benchmarks":3,"sizes":3,"settings":18},"main":{"rows":24,"avgAccResidual":0.1,"avgWrResidual":0.1,"avgTcResidual":0.1,"maxTcResidual":3.98,"figure1BestOrTied":7,"figure1Settings":9,"figure1MaxGap":1.7,"boundMethods":1,"memeBaselineWrMin":19,"memeBaselineWrMax":51.3,"memeCertAccMin":84.3,"memeCertAccMax":94.7,"memeCertWrMin":4.1,"memeCertWrMax":6.8,"fcMaxGap":2.4,"fcpoCertWrMin":1,"fcpoCertWrMax":3.8,"singleWinnerWrMin":13.1,"singleWinnerWrMax":34.8},"tokens":{"rows":24,"ratioMin":2.08,"ratioMax":45.68,"fewestTcSettings":10,"fewestTcTotal":12},"sizeSweep":{"rows":8,"fullContextFcLoss":31.2,"certMemFcLoss":10.8,"fullContextFcpoWrStart":32.3,"fullContextFcpoWrEnd":63.3,"certMemFcpoWrMax":2.9,"multipleMin":3.52,"multipleMax":21.83},"ablation":{"variants":8,"fullMemeAcc":84.3,"fullMemeWr":6.8,"fullFcpoAcc":93.5,"fullFcpoWr":0.5,"arrivalMemeWr":25.2,"arrivalFcpoWr":46.7,"validTimeMemeWr":25.9,"validTimeFcpoWr":33.2,"totalPriorityFcpoWr":14.6,"noRulesMemeWr":25,"noTopicsMemeAcc":83.8,"noTopicsMemeWr":7.6,"noRelaxFcpoAcc":88.9,"noRelaxFcpoWr":0,"singleLookupMemeAcc":83.9,"singleLookupMemeWr":6.9,"singleLookupFcpoAcc":88.4,"singleLookupFcpoWr":0.5,"relaxGainPp":4.6,"singleLookupFcpoDropPp":5.1,"singleLookupMemeDropPp":0.4,"singleLookupMemeWrRise":0.1},"outcomes":{"rows":8,"maxRowSumResidual":0.1,"cellResidual":0.38,"certFcpoUndAbst":90.7,"certFcpoUndWrong":2.2,"certMemeUndAbst":89.9,"certMemeUndWrong":9.7,"certFcpoAnsRight":93.2,"certFcpoAnsWrong":1.6,"certMemeAnsRight":89.7,"certMemeAnsWrong":4.8,"baselineFcpoUndWrongMin":27.7,"baselineFcpoUndWrongMax":74.2,"baselineMemeUndWrongMin":55.7,"baselineMemeUndWrongMax":94.4},"errors":{"rows":6,"fcSum":216,"fcpoSum":77,"totalSum":293,"labelCount":129,"extractionCount":95,"translationCount":51,"agentCount":18,"labelSharePct":44,"extractionSharePct":32.4,"translationSharePct":17.4,"agentSharePct":6.1,"maxShareResidual":0.043,"sessions":2372,"entityLinking":0,"engine":0},"judge":{"judge":"claudeHaiku55","officialJudge":"gpt4o","agree":140,"total":144,"agreePct":97.2,"officialAgreePct":98.6,"kappa":0.931,"officialKappa":0.965,"disagreements":4,"officialDisagreements":2},"buildCost":{"streams":5,"streamTokensK":64,"questions":199,"certMemCalls":143,"mem0Calls":211,"certMemTokensM":0.41,"mem0TokensM":4.15,"tokenRatio":10.12,"callRatio":1.48,"certPerQuestionK":2.1,"mem0PerQuestionK":20.9,"readPerQuestionK":11},"perturbation":{"shareCount":2,"startSharePct":0,"endSharePct":30,"validTimeWrStart":0,"validTimeWrEnd":50.3,"praWrStart":5,"praWrEnd":47.2,"otherBaselineWrMin":12.1,"otherBaselineWrMax":46.7,"certWrMax":1.5,"certTokensK":11,"fullContextTokensK":551},"order":{"orders":3,"certOrderInvariant":true,"certOrderChanges":0,"arrivalOrderChanges":8},"replay":{"scenarios":12,"undetermined":5,"policies":6,"policy":{"newestArrival":{"correct":2,"wrong":7,"abstain":3,"answers":{"ep01":"Berlin","ep02":"Rome","ep03":"Berlin","ep04":"undetermined","ep05":"undetermined","ep06":"undetermined","ep07":"Bern","ep08":"Berlin","ep09":"Citi","ep10":"Boston","ep11":"Quito","ep12":"undetermined"}},"newestValidTime":{"correct":2,"wrong":7,"abstain":3,"answers":{"ep01":"Berlin","ep02":"Paris","ep03":"Berlin","ep04":"undetermined","ep05":"undetermined","ep06":"undetermined","ep07":"Bern","ep08":"Berlin","ep09":"Citi","ep10":"Boston","ep11":"Quito","ep12":"undetermined"}},"totalPriority":{"correct":8,"wrong":4,"abstain":0,"answers":{"ep01":"Berlin","ep02":"Rome","ep03":"Paris","ep04":"Tamiflu","ep05":"VitaminC","ep06":"undetermined","ep07":"Bern","ep08":"Paris","ep09":"Chase","ep10":"Boston","ep11":"Quito","ep12":"yes"}},"certMemNoRules":{"correct":9,"wrong":0,"abstain":3,"answers":{"ep01":"Berlin","ep02":"undetermined","ep03":"Paris","ep04":"undetermined","ep05":"undetermined","ep06":"undetermined","ep07":"undetermined","ep08":"Paris","ep09":"Chase","ep10":"undetermined","ep11":"undetermined","ep12":"undetermined"}},"alwaysAbstain":{"correct":5,"wrong":0,"abstain":7,"answers":{"ep01":"undetermined","ep02":"undetermined","ep03":"undetermined","ep04":"undetermined","ep05":"undetermined","ep06":"undetermined","ep07":"undetermined","ep08":"undetermined","ep09":"undetermined","ep10":"undetermined","ep11":"undetermined","ep12":"undetermined"}},"certMem":{"correct":12,"wrong":0,"abstain":0,"answers":{"ep01":"Berlin","ep02":"undetermined","ep03":"Paris","ep04":"Tamiflu","ep05":"VitaminC","ep06":"undetermined","ep07":"undetermined","ep08":"Paris","ep09":"Chase","ep10":"undetermined","ep11":"undetermined","ep12":"yes"}}}},"claims":{"figure1BestOrTied":7,"figure1Settings":9,"figure1MaxGapPp":1.7,"wrongBoundPct":15,"correctBoundPct":80,"baselineWrongMinPct":19,"baselineWrongMaxPct":51.3,"certMemMemeAccMin":84.3,"certMemMemeAccMax":94.7,"certMemMemeWrMin":4.1,"certMemMemeWrMax":6.8,"fcMaxGapPp":2.4,"fcpoWrMin":1,"fcpoWrMax":3.8,"singleWinnerFcpoWrMin":13.1,"singleWinnerFcpoWrMax":34.8,"tokenRatioMin":2,"tokenRatioMax":46,"fewestTcSettings":10,"fewestTcTotal":12,"memeAbsenceBaselineMaxPct":34,"memeAbsenceCertMinPct":79,"memeAbsenceCertMaxPct":91,"fcLossFullContextPct":31.3,"fcLossCertMemPct":10.8,"fcpoFullContextWrAt32k":32.3,"fcpoFullContextWrAt262k":63.3,"fcpoCertMemWrMaxPct":3,"fcpoCertMemBelowBaselinesMinX":3.5,"fcpoCertMemBelowBaselinesMaxX":22,"orderIndependenceOrders":3,"arrivalChangesPct":47.1,"errorsSessions":2372,"errorsTotal":293,"errorLabelSharePct":44,"errorExtractionSharePct":32.4,"errorTranslationSharePct":17.4,"errorAgentSharePct":6.1,"relabelSupported":582,"relabelTotal":600,"relabelDiffer":48,"relabelCertMem":90,"relabelBaseline":89.6,"relabelMaxGapOtherBackbones":1.9,"cascadeAccFull":68,"absenceAccFull":79,"cascadeAccNoRules":0,"absenceAccNoRules":4,"aggregationAccNoTopics":62,"aggregationAccTopics":70,"aggregationWrNoTopics":7.6,"aggregationWrTopics":6.8}};
const EXPECTED_LINES = ["metric: certain-answer-reliability@accuracy-wrong-tokens/1","dataset: backbones=3 harnesses=2 methods=8 benchmarks=3 settings=18 meme=1168/948/220 v10=1188 removed=20 fc=600/200 fcpo=586/195+199+192 und=124 sizes=3 residual=0/0","main: rows=24 avgResidual=0.1/0.1/0.1 tcResidual=3.98 bound=1 figure1=7/9 gap=1.7 memeBaselineWr=19-51.3 certMeme=84.3-94.7/4.1-6.8 fcGap=2.4 fcpoCertWr=1-3.8 singleWinnerWr=13.1-34.8","tokens: rows=24 ratio=2.08-45.68 fewestTc=10/12","sizes: rows=8 fcLoss=31.2/10.8 fcpoFullContext=32.3->63.3 certMax=2.9 mult=3.52-21.83","ablation: variants=8 full=84.3/6.8/93.5/0.5 arrival=25.2/46.7 validTime=25.9/33.2 totalPriority=14.6 noRules=25 noTopics=83.8/7.6 noRelax=88.9/0 singleLookup=83.9/6.9/88.4/0.5 deltas=4.6/5.1/0.4/0.1","outcomes: rows=8 rowSumResidual=0.1 cellResidual=0.38 certFcpoUnd=90.7/2.2 certMemeUnd=89.9/9.7 certAns=93.2/1.6/89.7/4.8 baselineFcpoUndWrong=27.7-74.2 baselineMemeUndWrong=55.7-94.4","errors: rows=6 sums=216/77/293 shares=44/32.4/17.4/6.1 counts=129/95/51/18 sessions=2372 link=0 engine=0","judge: claudeHaiku55/gpt4o agree=140/144 pct=97.2/98.6 kappa=0.931/0.965 disagreements=4/2","build: streams=5 tokensK=64 questions=199 calls=143/211 tokensM=0.41/4.15 ratio=10.12/1.48 perQuestionK=2.1/20.9/11","perturbation: shares=0->30 validTime=0->50.3 pra=5->47.2 otherBaselines=12.1-46.7 certMax=1.5 tokens=11/551","order: orders=3 certInvariant=true certChanges=0 arrivalChanges=8","replay: scenarios=12 undetermined=5 policies=6 cert=12/0/0 noRules=9/0/3 arrival=2/7/3 validTime=2/7/3 totalPriority=8/4/0 alwaysAbstain=5/0/7","dataset composition reconciles: true","main averages reconcile: true","token cost per correct reconciles: true","certMem only consistent under bound: true","figure one accuracy claim: true","token ratio bounds: true","size scaling holds: true","outcome split reconciles: true","ablation semantics holds: true","ablation rules topics query holds: true","build cost ledger reconciles: true","perturbation gradient holds: true","judge validation holds: true","error analysis reconciles: true","relabel sensitivity holds: true","order claim holds: true","replay cert sound: true","replay cert no rules: true","replay single winner unsound: true","replay total priority unsound: true","replay always abstain weak: true","replay order invariance: true","replication verified: true"];

const VERDICT_FLIP_THRESHOLDS: readonly (readonly [keyof CcaRecord['verdict'], string, unknown])[] = [
  ['datasetCompositionReconciles', 'expectedMemeEpisodes', 101],
  ['mainAveragesReconcile', 'expectedMainRows', 25],
  ['tokenCostPerCorrectReconciles', 'expectedTokenRows', 25],
  ['certMemOnlyConsistentUnderBound', 'expectedBoundMethods', 2],
  ['figureOneAccuracyClaim', 'expectedFigure1BestOrTied', 8],
  ['tokenRatioBounds', 'expectedFewestTcSettings', 11],
  ['sizeScalingHolds', 'expectedObservedMultipleMinX', 3.6],
  ['outcomeSplitReconciles', 'expectedFcpoOutcomeAnswerable', 463],
  ['ablationSemanticsHolds', 'expectedFullMemeAcc', 80],
  ['ablationRulesTopicsQueryHolds', 'expectedNoRulesMemeWr', 26],
  ['buildCostLedgerReconciles', 'expectedBuildStreams', 6],
  ['perturbationGradientHolds', 'expectedPerturbationShares', 3],
  ['judgeValidationHolds', 'expectedJudgeDisagreements', 5],
  ['errorAnalysisReconciles', 'expectedErrorFc', 217],
  ['relabelSensitivityHolds', 'expectedRelabelBaseline', 89.5],
  ['orderClaimHolds', 'expectedArrivalChangesPct', 47],
  ['replayCertSound', 'expectedReplayCertCorrect', 13],
  ['replayCertNoRules', 'expectedReplayNoRulesCorrect', 10],
  ['replaySingleWinnerUnsound', 'expectedReplayArrivalWrong', 8],
  ['replayTotalPriorityUnsound', 'expectedReplayTotalPriorityWrong', 5],
  ['replayAlwaysAbstainWeak', 'expectedReplayAlwaysAbstainCorrect', 6],
  ['replayOrderInvariance', 'expectedReplayOrderChanges', 9],
];

describe('R371 CertMem certain-answer gate', () => {
  it('exports schema, metric, ids and expected row constants', () => {
    expect(CCA_GATE_SCHEMA).toBe('microglia.certmem-certain-answer-gate/1');
    expect(CCA_GATE_METRIC).toBe('certain-answer-reliability@accuracy-wrong-tokens/1');
    expect(CCA_BACKBONE_IDS).toEqual(['gpt6Luna', 'glm53Flash', 'deepseekV41Flash']);
    expect(CCA_HARNESS_IDS).toEqual(['opencode', 'miniSweAgent']);
    expect(CCA_METHOD_IDS).toHaveLength(8);
    expect(CCA_BENCHMARK_IDS).toEqual(['meme', 'fc', 'fcpo']);
    expect(CCA_SIZE_KEYS).toEqual(['32k', '64k', '262k']);
    expect(CCA_SETTING_KEYS).toHaveLength(6);
    expect(CCA_ABLATION_VARIANTS).toHaveLength(8);
    expect(CCA_ERROR_SOURCES).toHaveLength(6);
    expect(CCA_REPLAY_POLICIES).toHaveLength(6);
    expect(CCA_REPLAY_ORDERS).toEqual(['forward', 'reverse', 'rotate']);
    expect(CCA_REPLAY_IDS).toHaveLength(12);
    expect(CCA_REPORTED_KEYS).toHaveLength(36);
    expect(CCA_VERDICT_LINES).toHaveLength(22);
    expect(CCA_EXPECTED_MAIN_ROWS).toBe(24);
    expect(CCA_EXPECTED_TOKEN_ROWS).toBe(24);
    expect(CCA_EXPECTED_SIZE_ROWS).toBe(8);
    expect(CCA_EXPECTED_ABLATION_ROWS).toBe(8);
    expect(CCA_EXPECTED_OUTCOME_ROWS).toBe(8);
    expect(CCA_EXPECTED_ERROR_ROWS).toBe(6);
    expect(CCA_EXPECTED_REPLAY_SCENARIOS).toBe(12);
  });

  it('pins the fixture, ledger and record sha256 digests', () => {
    expect(ccaSha256Hex(fixtureText)).toBe(
      'd3635b49e733674111ae54b046f9fb0e1780b3bc7d99db8397e8100827002d54',
    );
    expect(ccaSha256Hex(ledgerText)).toBe(
      'ecaa83e4755cda161277078a2802d959800230949a96cdc78af32dc50fdd20ae',
    );
    expect(record.source.sha256).toBe('d3635b49e733674111ae54b046f9fb0e1780b3bc7d99db8397e8100827002d54');
    expect(record.reference.ledger.sha256).toBe(
      'ecaa83e4755cda161277078a2802d959800230949a96cdc78af32dc50fdd20ae',
    );
    expect(record.schema).toBe(CCA_GATE_SCHEMA);
    expect(record.metric).toBe(CCA_GATE_METRIC);
    expect(record.reference.paper.arxiv).toBe('arXiv:2612.24625v1');
    expect(record.reference.paper.submitted).toBe('2026-12-15');
    expect(record.reference.paper.authors).toHaveLength(8);
    expect(record.reference.paper.code).toBe('https://github.com/EonHao/CertMem');
    expect(Object.keys(fixture.thresholds)).toHaveLength(212);
    const ledger = JSON.parse(ledgerText);
    expect(ledger.schema).toBe('microglia.source-ledger/1');
    expect(ledger.round).toBe('R371');
    expect(ledger.protocol.callsMade).toBe(0);
    expect(ledger.protocol.costCny).toBe(0);
    expect(ledger.discoveries).toHaveLength(13);
  });

  it('recomputes the math helpers', () => {
    expect(ccaRound1(84.29)).toBe(84.3);
    expect(ccaRound2(0.3774)).toBe(0.38);
    expect(ccaRound3(0.0314)).toBe(0.031);
    expect(ccaRound4(0.01235)).toBe(0.0124);
    expect(ccaSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(ccaPercentOf(140, 144)).toBeCloseTo(97.2222, 3);
    expect(ccaPercentOf(1, 0)).toBe(0);
    expect(ccaAbsClose(1.70, 1.71, 0.02)).toBe(true);
    expect(ccaAbsClose(1.70, 1.75, 0.02)).toBe(false);
    expect(ccaSum([1, 2, 3.5])).toBe(6.5);
    expect(ccaMean([1, 2, 3])).toBe(2);
    expect(ccaMean([])).toBe(0);
    expect(ccaMin([3, 1, 2])).toBe(1);
    expect(ccaMax([3, 1, 2])).toBe(3);
    expect(ccaMin([])).toBe(0);
    expect(ccaMax([])).toBe(0);
  });

  it('validates the committed fixture and reproduces the exact reading', () => {
    expect(() => validateCertMemInput(fixture)).not.toThrow();
    const built = buildCertMemGate(committedInput());
    expect(built.reading).toEqual(EXPECTED_READING);
    expect(built.verdict.replicationVerified).toBe(true);
    expect(Object.values(built.verdict).every(Boolean)).toBe(true);
    expect(built.dimensions).toHaveLength(4);
    expect(built.dimensions.filter((d) => d.status === 'comparable')).toHaveLength(2);
    expect(built.limitations).toHaveLength(5);
    expect(built.notes).toHaveLength(fixture.notes.length);
  });

  it('emits the exact verdict lines and accepts the committed record', () => {
    const input = committedInput();
    const built = buildCertMemGate(input);
    const lines = certMemGateLines(built);
    expect(lines).toEqual(EXPECTED_LINES);
    expect(lines).toHaveLength(36);
    expect(lines[lines.length - 1]).toBe('replication verified: true');
    expect(checkCertMemGate(record, input)).toEqual(record);
    expect(built).toEqual(record);
  });

  it('rejects a drifted record, a mismatched schema and a non-object record', () => {
    const input = committedInput();
    expect(() => checkCertMemGate({ ...record, metric: 'x' }, input)).toThrow(
      'record drifted from the fixture recompute',
    );
    expect(() => checkCertMemGate({ ...record, schema: 'other/1' }, input)).toThrow(
      'record schema mismatch: expected microglia.certmem-certain-answer-gate/1',
    );
    expect(() => checkCertMemGate(null, input)).toThrow('record: expected object');
  });

  it.each(VERDICT_FLIP_THRESHOLDS)(
    'flips only %s when threshold %s is %s',
    (verdictKey, thresholdKey, value) => {
      const input = withThreshold(thresholdKey, value);
      const built = buildCertMemGate(input);
      const coreKeys = CCA_VERDICT_LINES.map((entry) => entry.key);
      const flipped = coreKeys.filter((key) => !built.verdict[key]);
      expect(flipped).toEqual([verdictKey]);
      expect(built.verdict.replicationVerified).toBe(false);
      const lines = certMemGateLines(built);
      expect(lines[lines.length - 1]).toBe('replication verified: FALSIFIED');
    },
  );

  it('rejects schema, metric, source and reference malformations', () => {
    invalid((d) => { d.schema = 'wrong/1'; }, /schema: expected/);
    invalid((d) => { d.metric = 'wrong/1'; }, /metric: expected/);
    invalid((d) => { d.source.sha256 = 'xyz'; }, /source\.sha256: expected sha256 hex/);
    invalid((d) => { d.source.extra = 1; }, /source: unknown key extra/);
    invalid((d) => { d.reference.paper.code = ''; }, /reference\.paper\.code/);
    invalid((d) => { d.reference.paper.extra = 1; }, /reference\.paper: unknown key extra/);
    invalid((d) => { d.reference.paper.authors = []; }, /authors: expected non-empty list/);
    invalid((d) => { d.reference.reported.memeQuestions = 'x'; }, /reference\.reported\.memeQuestions/);
    invalid((d) => { delete d.reference.reported.benchmark; }, /reference\.reported\.benchmark: missing/);
    invalid((d) => { d.reference.reported.extra = 1; }, /reference\.reported: unknown key extra/);
    invalid((d) => { d.reference.note = ''; }, /reference\.note/);
  });

  it('validates threshold kinds and keys', () => {
    invalid((d) => { delete d.thresholds.expectedMainRows; }, /thresholds\.expectedMainRows: missing/);
    invalid((d) => { d.thresholds.extraKey = 1; }, /thresholds: unknown key extraKey/);
    invalid((d) => { d.thresholds.paperId = ''; }, /thresholds\.paperId/);
    invalid((d) => { d.thresholds.expectedJudgeAgreePct = 101; }, /percent in \[0, 100\]/);
    invalid((d) => { d.thresholds.expectedMainRows = 0; }, /expected positive integer/);
    invalid((d) => { d.thresholds.maxReplayOrderChanges = -1; }, /expected non-negative integer/);
    invalid((d) => { d.thresholds.maxAvgResidual = 0; }, /expected positive number/);
    invalid((d) => { d.thresholds.expectedValidTimeWrStart = Number.NaN; }, /expected finite number/);
  });

  it('rejects dataset malformations', () => {
    invalid((d) => { d.dataset.meme.episodes = 0; }, /dataset\.meme\.episodes/);
    invalid((d) => { d.dataset.meme.extra = 1; }, /dataset\.meme: unknown key extra/);
    invalid((d) => { d.dataset.meme.filler = ''; }, /dataset\.meme\.filler/);
    invalid((d) => { d.dataset.fc.questions = -1; }, /expected non-negative integer/);
    invalid((d) => { d.dataset.fcpo.perSize = [1, 2]; }, /dataset\.fcpo\.perSize: expected three sizes/);
    invalid((d) => { d.dataset.fcpo.perSize[0] = -1; }, /dataset\.fcpo\.perSize\[0\]/);
    invalid((d) => { d.dataset.fcpo.extra = 1; }, /dataset\.fcpo: unknown key extra/);
    invalid((d) => { d.dataset.outcomeCounts.fcpo.answerable = -1; }, /dataset\.outcomeCounts\.fcpo\.answerable/);
    invalid((d) => { d.dataset.outcomeCounts.meme.extra = 1; }, /dataset\.outcomeCounts\.meme: unknown key extra/);
    invalid((d) => { d.dataset.sizes = [32, 64]; }, /dataset\.sizes: expected three sizes/);
    invalid((d) => { d.dataset.sizes = [32, 64, 262.5]; }, /dataset\.sizes\[2\]: expected positive integer/);
    invalid((d) => { d.dataset.backbones = ['gpt6Luna']; }, /dataset\.backbones: expected ids/);
    invalid((d) => { d.dataset.harnesses = 'opencode'; }, /dataset\.harnesses: expected array/);
    invalid((d) => { d.dataset.methods = [1]; }, /dataset\.methods\[0\]: expected non-empty string/);
    invalid((d) => { d.dataset.extra = 1; }, /dataset: unknown key extra/);
  });

  it('rejects main and token malformations', () => {
    invalid((d) => { d.main = {}; }, /main: expected array/);
    invalid((d) => { d.main[0].backbone = 'other'; }, /main\[0\]\.backbone: unknown value other/);
    invalid((d) => { d.main[0].method = 'other'; }, /main\[0\]\.method: unknown value other/);
    invalid((d) => { d.main[0].extra = 1; }, /main\[0\]: unknown key extra/);
    invalid((d) => { delete d.main[0].settings['meme@opencode']; }, /main\[0\]\.settings\.meme@opencode: expected object/);
    invalid((d) => { d.main[0].settings['meme@opencode'].acc = 101; }, /acc: expected percent/);
    invalid((d) => { d.main[0].settings['meme@opencode'].extra = 1; }, /unknown key extra/);
    invalid((d) => { d.main[0].settings['meme@opencode'].tc = 0; }, /tc: expected positive number/);
    invalid((d) => { d.main[0].avg.extra = 1; }, /main\[0\]\.avg: unknown key extra/);
    invalid((d) => { d.tokens[0].tokens['meme@opencode'] = 0; }, /tokens\.meme@opencode: expected positive number/);
    invalid((d) => { d.tokens[0].tokens.extra = 1; }, /tokens\[0\]\.tokens: unknown key extra/);
    invalid((d) => { d.tokens[0].method = 'other'; }, /tokens\[0\]\.method: unknown value other/);
    invalid((d) => { d.tokens = 'x'; }, /tokens: expected array/);
  });

  it('rejects size-sweep and ablation malformations', () => {
    invalid((d) => { d.sizeSweep[0].method = 'other'; }, /sizeSweep\[0\]\.method: unknown value other/);
    invalid((d) => { delete d.sizeSweep[0].fcSubEm['32k']; }, /sizeSweep\[0\]\.fcSubEm\.32k: expected finite number/);
    invalid((d) => { d.sizeSweep[0].fcpoWr.extra = 1; }, /unknown key extra/);
    invalid((d) => { d.sizeSweep[0].extra = 1; }, /sizeSweep\[0\]: unknown key extra/);
    invalid((d) => { d.sizeSweep = null; }, /sizeSweep: expected array/);
    invalid((d) => { d.ablation[0].variant = 'other'; }, /ablation\[0\]\.variant: unknown value other/);
    invalid((d) => { d.ablation[0].memeAcc = 'x'; }, /expected finite number/);
    invalid((d) => { d.ablation[0].memeAcc = 101; }, /percent in \[0, 100\]/);
    invalid((d) => { d.ablation[0].extra = 1; }, /ablation\[0\]: unknown key extra/);
    invalid((d) => { d.ablation = 4; }, /ablation: expected array/);
  });

  it('rejects outcome, error and judge malformations', () => {
    invalid((d) => { d.outcomes[0].method = 'other'; }, /outcomes\[0\]\.method: unknown value other/);
    invalid((d) => { d.outcomes[0].fcpoAnswerableRight = 101; }, /percent in \[0, 100\]/);
    invalid((d) => { d.outcomes[0].extra = 1; }, /outcomes\[0\]: unknown key extra/);
    invalid((d) => { d.outcomes = {}; }, /outcomes: expected array/);
    invalid((d) => { d.errors.rows[0].source = 'other'; }, /errors\.rows\[0\]\.source: unknown value other/);
    invalid((d) => { d.errors.rows[0].fc = -1; }, /errors\.rows\[0\]\.fc: expected non-negative integer/);
    invalid((d) => { d.errors.rows[0].extra = 1; }, /errors\.rows\[0\]: unknown key extra/);
    invalid((d) => { delete d.errors.total.total; }, /errors\.total\.total: expected non-negative integer/);
    invalid((d) => { d.errors.extra = 1; }, /errors: unknown key extra/);
    invalid((d) => { d.judge.agree = -1; }, /judge\.agree: expected non-negative integer/);
    invalid((d) => { d.judge.total = 0; }, /judge\.total: expected positive integer/);
    invalid((d) => { d.judge.kappa = 'x'; }, /judge\.kappa: expected finite number/);
    invalid((d) => { d.judge.extra = 1; }, /judge: unknown key extra/);
  });

  it('rejects build-cost, perturbation and claims malformations', () => {
    invalid((d) => { d.buildCost.streams = 0; }, /buildCost\.streams: expected positive integer/);
    invalid((d) => { d.buildCost.certMemTokensM = 0; }, /buildCost\.certMemTokensM: expected positive number/);
    invalid((d) => { d.buildCost.mem0Calls = -1; }, /buildCost\.mem0Calls: expected non-negative integer/);
    invalid((d) => { d.buildCost.extra = 1; }, /buildCost: unknown key extra/);
    invalid((d) => { d.perturbation.sharesPct = [0]; }, /perturbation\.sharesPct: expected two shares/);
    invalid((d) => { d.perturbation.validTimeOverwriteWr = [0]; }, /expected two values/);
    invalid((d) => { d.perturbation.extra = 1; }, /perturbation: unknown key extra/);
    invalid((d) => { delete d.claims.cascadeAccFull; }, /claims\.cascadeAccFull: expected finite number/);
    invalid((d) => { d.claims.extra = 1; }, /claims: unknown key extra/);
  });

  it('rejects replay malformations', () => {
    invalid((d) => { d.replay.scenarios[0].id = 'ep99'; }, /replay\.scenarios\[0\]\.id: unknown value ep99/);
    invalid((d) => { d.replay.scenarios[0].entries = []; }, /expected at least one entry/);
    invalid((d) => { d.replay.scenarios[0].entries[0].trust = 0; }, /expected positive integer/);
    invalid((d) => { d.replay.scenarios[0].entries[0].validTime = -1; }, /expected non-negative number/);
    invalid((d) => { d.replay.scenarios[0].entries[0].extra = 1; }, /unknown key extra/);
    invalid((d) => { d.replay.scenarios[0].rules[0] = { id: 'r' }; }, /replay\.scenarios\[0\]\.rules\[0\]\.sourceKey/);
    invalid((d) => { d.replay.scenarios[0].deletions.push({ key: 'k' }); }, /deletions\[0\]\.value/);
    invalid((d) => { d.replay.policies = ['certMem']; }, /replay\.policies: expected ids/);
    invalid((d) => { d.replay.orders = ['forward']; }, /replay\.orders: expected ids/);
    invalid((d) => { delete d.replay.gold.ep01; }, /replay\.gold\.ep01: expected non-empty string/);
    invalid((d) => { d.replay.gold.ep99 = 'x'; }, /replay\.gold: unknown key ep99/);
    invalid((d) => { d.replay.extra = 1; }, /replay: unknown key extra/);
  });

  it('rejects empty notes and downstream-domain vocabulary in any casing', () => {
    invalid((d) => { d.notes = []; }, /expected at least one note/);
    for (const word of ['nl2sql', 'Text2Chart', 'DATA2CHARTS', 'select * from', 'SQL QUERY']) {
      const draft = mutation((d) => { d.notes = [`note mentions ${word}`]; });
      expect(() => validateCertMemInput(draft)).toThrow(/coupled downstream-domain keyword/i);
    }
  });

  it('accepts null ablation cells and exercises replay rule paths', () => {
    const built = buildCertMemGate(fixture);
    expect(built.reading.ablation.noRelaxFcpoAcc).toBe(88.9);
    expect(built.reading.ablation.singleLookupFcpoAcc).toBe(88.4);
    expect(built.reading.replay.policy.certMem.answers.ep05).toBe('VitaminC');
    expect(built.reading.replay.policy.certMem.answers.ep06).toBe('undetermined');
    expect(built.reading.replay.policy.certMem.answers.ep12).toBe('yes');
    expect(built.reading.replay.policy.newestArrival.answers.ep01).toBe('Berlin');
    expect(built.reading.replay.policy.newestValidTime.answers.ep02).toBe('Paris');
    expect(built.reading.replay.policy.totalPriority.answers.ep08).toBe('Paris');
    expect(built.reading.replay.policy.alwaysAbstain.answers.ep04).toBe('undetermined');
    expect(built.reading.order.arrivalOrderChanges).toBe(8);
    expect(built.reading.order.certOrderInvariant).toBe(true);
  });
});

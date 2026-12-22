/**
 * Tests for the R372 monotonic-retrieval-paradox gate (MRP, arXiv 2612.28115v1).
 *
 * Every dataset matrix count, Protocol 1 audit reading, BM25 bound, coverage
 * claim, random-arm cell, commitment control, chain calibration, six-system Grid,
 * paired margin, retrieval cell, failure decomposition, intervention, snapshot,
 * completeness prediction, escape-route count, compaction cell, closed-family
 * achievability, 64 Wilson interval and 12-scenario replay value is exercised
 * directly; each of the 24 verdicts is flipped alone and malformed inputs are
 * refused branch by branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MRP_GATE_SCHEMA,
  MRP_GATE_METRIC,
  MRP_BENCHMARK_IDS,
  MRP_FEATURE_STATUSES,
  MRP_PROVENANCES,
  MRP_SCORER_IDS,
  MRP_MAIN_SYSTEM_IDS,
  MRP_RETRIEVAL_SYSTEM_IDS,
  MRP_TEMPLATE_CLASSES,
  MRP_ESCAPE_MECHANISMS,
  MRP_DEPTHS,
  MRP_REPLAY_IDS,
  MRP_REPLAY_POLICIES,
  MRP_REPORTED_KEYS,
  MRP_VERDICT_LINES,
  MRP_EXPECTED_FEATURE_ROWS,
  MRP_EXPECTED_WILSON_INTERVALS,
  MRP_EXPECTED_REPLAY_SCENARIOS,
  mrpRound1,
  mrpRound2,
  mrpRound3,
  mrpRound4,
  mrpSha256Hex,
  mrpPercentOf,
  mrpAbsClose,
  mrpSum,
  mrpMean,
  mrpMin,
  mrpMax,
  mrpWilsonInterval,
  validateMonotonicInput,
  buildMonotonicGate,
  checkMonotonicGate,
  monotonicGateLines,
  type MrpInput,
  type MrpRecord,
} from '../monotonic-retrieval-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/monotonic-retrieval-gate.json');
const SOURCES = resolve(
  __dirname,
  '../../../../../eval/results/history/monotonic-retrieval-sources-r372.json',
);
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-monotonic-retrieval-gate-r372.json');

const fixtureText = readFileSync(FIXTURE, 'utf8');
const ledgerText = readFileSync(SOURCES, 'utf8');
const recordText = readFileSync(RECORD, 'utf8');
const fixture = JSON.parse(fixtureText) as MrpInput;
const record = JSON.parse(recordText) as MrpRecord;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mutation(mutate: (draft: any) => void): MrpInput {
  const draft = clone(fixture) as any;
  mutate(draft);
  return draft as MrpInput;
}

function invalid(mutate: (draft: any) => void, pattern: RegExp): void {
  const draft = mutation(mutate);
  expect(() => validateMonotonicInput(draft)).toThrow(pattern);
}

function withThreshold(key: string, value: unknown): MrpInput {
  const draft = clone(fixture) as any;
  draft.thresholds[key] = value;
  return draft as MrpInput;
}

function committedInput(): MrpInput {
  const draft = clone(fixture);
  return {
    ...draft,
    source: { ...draft.source, sha256: mrpSha256Hex(fixtureText) },
  };
}

const EXPECTED_READING = {"dataset":{"benchmarkCount":6,"featureRows":6,"explicitCarrierAbsent":4,"explicitCarrierPartial":2,"explicitCarrierYes":0,"supersededAbsent":3,"supersededPartial":2,"supersededYes":1,"llmSimProvenance":4,"mixedProvenance":1,"humanProvenance":1,"depths":3,"conversationsPerCell":50,"scorers":5,"mainSystems":6,"retrievalSystems":4,"templateFamilies":5,"candidatePoolTurns":50,"topK":5,"answerModel":"claude-haiku-4-5-20251001","extractionModel":"gpt-4o-mini-2024-07-18","pipelineEmbedder":"mxbai-embed-large-v1"},"protocol1":{"baseConversations":50,"variantsPerConversation":2,"baseUnits":100,"families":5,"comparisons":500,"neutralHistories":100,"cosineMaxAbsScoreDelta":1.4e-07,"cosineNumericFloor":1e-06,"rankChanges":45,"rankDown":12,"rankUp":33,"top5Changes":0,"eligibilityChanges":100,"detectorPositive":100,"detectorNegative":0,"neutralFalsePositives":0,"bm25ScoreMin":0.41,"bm25ScoreMax":2.23,"bm25DropHC":0.032,"bm25DropHN":0.093,"bm25MeanShift":0.007,"bm25Epsilon":0.093,"firedFamilies":1,"firedFamilyFires":100,"regexCoverageNumerator":1,"regexCoverageDenominator":5,"thresholdEvidenceCoveragePct":20,"carrierRecallMinPct":16,"carrierRecallMaxPct":21,"carrierPrecision":1,"templateClassRowsCount":3,"cosineTemplateCoverage":0,"regexTemplateCoverage":1,"mem0TemplateCoverage":5,"mem0MarkerItems":30,"mem0MarkerTotal":30},"randomArm":{"items":30,"forward":15,"reversed":15,"replicates":3,"ingests":180,"calibrationItems":10,"testItems":20,"permutations":20000,"entityRisTest":0.05,"entityRisNull":0,"entityMeanDRN":0.63,"entityMeanDNull":0.17,"entityPermP":0.0006,"markerRisTest":0.7,"markerRisNull":0,"markerMeanDRN":1.63,"markerMeanDNull":0.17,"markerPermP":5e-05,"hrPositive":30,"hnPositive":0,"testPositive":20,"total":30,"testTotal":20,"hrLow":88.6,"hrHigh":100,"hnLow":0,"hnHigh":11.4,"testLow":83.9,"testHigh":100,"hcPositive":19,"hcTotal":30,"hcRuns":58,"hcRunsTotal":90,"hcLow":45.5,"hcHigh":78.1,"hcHnPositive":0,"hcHrPositive":30},"calibration":{"rows":3,"maxAbsDeltaBMean":0.005,"maxAbsDeltaBP5":0.089,"maxAbsDeltaBP95":0.134,"maxFracDeltaHPos":0,"deltaHM1":-1,"deltaHM2":-2,"deltaHM8":-2,"inversionMin":42,"inversionMax":52,"inversionM1":52,"inversionM2":42,"inversionM8":52},"main":{"systems":6,"depths":3,"cells":18,"cosineM1":48,"cosineM8":10,"witnessM8":24,"topicalM1":54,"topicalM2":46,"topicalM8":32,"lexicalM2":36,"lexicalM8":20,"slotM1":48,"slotM2":30,"slotM8":18,"mem0M1":100,"mem0M2":80,"mem0M8":36},"retrieval":{"rows":12,"systems":4,"depths":3,"cosineCoverageMin":48,"cosineCoverageMax":96,"witnessCoverageMin":74,"witnessCoverageMax":96,"twoChannelCoverageMin":76,"twoChannelCoverageMax":96,"mem0CoverageMin":66,"mem0CoverageMax":100,"mem0MentionMin":96,"mem0MentionMax":100,"unresolvedRows":3,"unresolvedMin":10,"unresolvedMax":88},"paired":{"mem0M1MarginPp":46,"mem0M1Low":32,"mem0M1High":60,"mem0M8MarginPp":4,"mem0M8Low":-14,"mem0M8High":22,"mem0M8P":0.83,"twoChannelCosinePMax":0.012,"witnessM2P":0.022,"mem0M8SignificanceP":0.00098,"witnessHit1Delta":22,"witnessHit1Low":12,"witnessHit1High":34,"witnessHit3Delta":30,"witnessHit3Low":18,"witnessHit3High":42,"witnessHitP":6.1e-05,"personaN":139,"personaHit5Gain":14.39,"personaE2eGain":0.7,"cosineM1Superseded":22,"cosineM1Both":30,"contextsSaved":false},"failure":{"rows":3,"correctM1":100,"correctM2":80,"correctM8":36,"supersededM1":0,"supersededM2":14,"supersededM8":46,"neitherM1":0,"neitherM2":6,"neitherM8":18,"staleM8":23,"absentM8":15,"presentM8":8,"finalityNamedM8":15,"finalityNamedPresentM8":7,"staleM2":7,"presentM2":7,"currentOnlyCorrect":44,"currentOnlyTotal":50,"currentOnlyPct":88,"bareStaleTurned":14,"bareStaleTotal":50,"bareDeltaPp":28,"bareLow":16,"bareHigh":40,"bareP":0.00012,"finalityDeltaPp":6,"finalityLow":-6,"finalityHigh":18,"finalityP":0.55,"staleOnlyStale":50,"staleOnlyTotal":50},"snapshots":{"conversations":50,"revisions":400,"revisionsStored":400,"markedConversations":37,"markedCorrect":2,"markedSuperseded":24,"markedAbstain":11,"unmarkedConversations":13,"unmarkedStale":8,"totalStale":32,"coverageAt5":21},"completeness":{"pCal":0.16,"calibrationCount":8,"calibrationTotal":50,"rows":3,"observedM1":16,"observedM2":10,"observedM8":0,"lastCarrierM1":16,"lastCarrierM2":18,"lastCarrierM8":12,"predictionM1Pct":16,"predictionM2Pct":2.56,"predictionM8Fraction":4.294967296000001e-07,"posteriorPredictiveTail":0.057},"escapeRoutes":{"rows":7,"exitsProp1":5,"noExitsProp1":2,"measured":4,"unmeasured":3},"compaction":{"conversations":10,"minTurns":3263,"maxTurns":4336,"keptRecentTurns":400,"summariesNamingEitherValue":0,"summariesTotal":10,"summariesNeverTouch":8,"unrelatedKeywordMatches":2,"stringLevelOnly":true},"achievable":{"scoresMin":100,"scoresMax":100,"low":92.9,"high":100,"embeddings":0,"llmCalls":0,"integrityChecks":2,"carrierCountEnforced":true,"singleTemplateParseEnforced":true},"wilson":{"intervals":64,"maxResidual":0.04938772263660951},"replay":{"scenarios":12,"closedFamilies":8,"policies":3,"policy":{"closedFamilySingleSlot":{"correct":8,"wrong":0,"abstain":4,"answers":{"rp01":"Lisbon","rp02":"Oslo","rp03":"Berlin","rp04":"undetermined","rp05":"Madrid","rp06":"Vienna","rp07":"undetermined","rp08":"Dublin","rp09":"Lisbon","rp10":"Oslo","rp11":"undetermined","rp12":"undetermined"}},"candidateLocal":{"correct":4,"wrong":8,"abstain":0,"answers":{"rp01":"Cairo","rp02":"Cairo","rp03":"Cairo","rp04":"Rome","rp05":"Cairo","rp06":"Cairo","rp07":"Prague","rp08":"Cairo","rp09":"Cairo","rp10":"Cairo","rp11":"Berlin","rp12":"Rome"}},"snapshotTopRanked":{"correct":2,"wrong":10,"abstain":0,"answers":{"rp01":"Cairo","rp02":"Cairo","rp03":"Cairo","rp04":"Cairo","rp05":"Cairo","rp06":"Cairo","rp07":"Prague","rp08":"Cairo","rp09":"Cairo","rp10":"Cairo","rp11":"Berlin","rp12":"Cairo"}}}}};

const EXPECTED_LINES = ["metric: monotonic-retrieval-paradox@state-validity-audit/1","dataset: benchmarks=6 features=6 explicitCarrier=0/2/4 superseded=1/2/3 provenance=4/1/1 depths=3 n=50 scorers=5 systems=6/4 families=5 pool=50 topK=5 models=claude-haiku-4-5-20251001/gpt-4o-mini-2024-07-18/mxbai-embed-large-v1","protocol1: base=50x2=100 families=5 comparisons=500 neutral=100 cosineDelta=1.4e-7 floor=0.000001 ranks=45/12/33 top5=0 eligibility=100/100/0/0 bm25=0.41-2.23 drop=0.032/0.093 shift=0.007 eps=0.093 fired=1/100 regex=1/5 threshold=20 recall=16-21 precision=1 classes=3/0/1/5/30/30","random: items=30/15+15 reps=3 ingests=180 cal=10/20 perm=20000 entity=0.05/0/0.63/0.17/0.0006 marker=0.7/0/1.63/0.17/0.00005 counts=30/0/20/30/20 wilson=88.6/100/0/11.4/83.9/100 hc=19/30/58/90/45.5/78.1/0/30","calibration: rows=3 deltaB=0.005/0.089/0.134 fracPos=0 deltaH=-1/-2/-2 inversion=42-52/52/42/52","main: systems=6 depths=3 cells=18 cosine=48/10 witness8=24 topical=54/46/32 lexical=36/20 slot=48/30/18 mem0=100/80/36","retrieval: rows=12 systems=4 depths=3 cosine=48-96 witness=74-96 twoChannel=76-96 mem0=66-100 mention=96-100 unresolved=3/10-88","paired: mem0=46[32,60]->4[-14,22] p=0.83 twoChannelCosine=0.012 witnessM2=0.022 mem0M8=0.00098 witnessHit=22[12,34]/30[18,42] p=0.000061 persona=139/14.39/0.7 cosineM1=22/30/false","failure: rows=3 correct=100/80/36 superseded=0/14/46 neither=0/6/18 loc=23/15/8 finality=15/7 m2=7/7 intervention=44/50/88 bare=14/50/28/16/40/0.00012 finality=6/-6/18/0.55 staleOnly=50/50","snapshots: conversations=50 revisions=400/400 marked=37/2/24/11 unmarked=13/8 stale=32 coverage=21","completeness: pCal=0.16 cal=8/50 rows=3 observed=16/10/0 last=16/18/12 prediction=16/2.56/4.294967296000001e-7 tail=0.057","escape: rows=7 exits=5/2 measured=4/3","compaction: conversations=10 turns=3263-4336 kept=400 summaries=0/10 never=8 unrelated=2 stringOnly=true","achievable: scores=100-100 interval=92.9-100 embeddings=0 llm=0 checks=2/true/true","wilson: intervals=64 maxResidual=0.04938772263660951","replay: scenarios=12 closed=8 policies=3 closedSlot=8/0/4 candidate=4/8/0 snapshot=2/10/0","dataset composition reconciles: true","protocol1 score rank reconciles: true","protocol1 eligibility reconciles: true","protocol1 bm25 stability holds: true","protocol1 coverage reconciles: true","random arm entity reconciles: true","random arm marker reconciles: true","commitment control reconciles: true","calibration additive holds: true","main accuracy grid reconciles: true","paired margins reconcile: true","metric blindness holds: true","retrieval coverage reconciles: true","failure rates reconcile: true","failure localization holds: true","readout intervention holds: true","snapshot compositionality holds: true","completeness diagnostic holds: true","escape routes audit reconciles: true","compaction case holds: true","wilson intervals reconcile: true","replay closed family exact: true","replay stale ranking holds: true","achievable oracle holds: true","replication verified: true"];

const VERDICT_FLIP_THRESHOLDS: readonly (readonly [keyof MrpRecord['verdict'], string, unknown])[] = [
  ['datasetCompositionReconciles', 'expectedBenchmarks', 7],
  ['protocol1ScoreRankReconciles', 'expectedRankChanges', 46],
  ['protocol1EligibilityReconciles', 'expectedEligibilityChanges', 101],
  ['protocol1Bm25StabilityHolds', 'expectedBm25DropHN', 0.094],
  ['protocol1CoverageReconciles', 'expectedFiredFamilies', 2],
  ['randomArmEntityReconciles', 'expectedEntityRisTest', 0.06],
  ['randomArmMarkerReconciles', 'expectedMarkerRisTest', 0.71],
  ['commitmentControlReconciles', 'expectedHcPositive', 20],
  ['calibrationAdditiveHolds', 'maxAbsDeltaBMean', 0.004],
  ['mainAccuracyGridReconciles', 'expectedMem0M8', 37],
  ['pairedMarginsReconcile', 'expectedMem0M1MarginPp', 47],
  ['metricBlindnessHolds', 'expectedPersonaN', 140],
  ['retrievalCoverageReconciles', 'expectedCosineCoverageMin', 49],
  ['failureRatesReconcile', 'expectedCorrectM2', 81],
  ['failureLocalizationHolds', 'expectedStaleM8', 24],
  ['readoutInterventionHolds', 'expectedCurrentOnlyCorrect', 45],
  ['snapshotCompositionalityHolds', 'expectedMarkedCorrect', 3],
  ['completenessDiagnosticHolds', 'expectedObservedM1', 17],
  ['escapeRoutesAuditReconciles', 'expectedEscapeRows', 8],
  ['compactionCaseHolds', 'expectedCompactionConversations', 11],
  ['wilsonIntervalsReconcile', 'maxWilsonResidual', 0.04],
  ['replayClosedFamilyExact', 'expectedReplayClosedCorrect', 9],
  ['replayStaleRankingHolds', 'expectedReplayCandidateCorrect', 5],
  ['achievableOracleHolds', 'expectedAchievableLow', 93.0],
];

describe('R372 monotonic-retrieval-paradox gate', () => {
  it('exports schema, metric, ids and expected row constants', () => {
    expect(MRP_GATE_SCHEMA).toBe('microglia.monotonic-retrieval-gate/1');
    expect(MRP_GATE_METRIC).toBe('monotonic-retrieval-paradox@state-validity-audit/1');
    expect(MRP_BENCHMARK_IDS).toHaveLength(6);
    expect(MRP_FEATURE_STATUSES).toEqual(['yes', 'partial', 'absent']);
    expect(MRP_PROVENANCES).toEqual(['llmSim', 'mixed', 'human']);
    expect(MRP_SCORER_IDS).toHaveLength(5);
    expect(MRP_MAIN_SYSTEM_IDS).toHaveLength(6);
    expect(MRP_RETRIEVAL_SYSTEM_IDS).toHaveLength(4);
    expect(MRP_TEMPLATE_CLASSES).toHaveLength(3);
    expect(MRP_ESCAPE_MECHANISMS).toHaveLength(7);
    expect(MRP_DEPTHS).toEqual([1, 2, 8]);
    expect(MRP_REPLAY_IDS).toHaveLength(12);
    expect(MRP_REPLAY_POLICIES).toHaveLength(3);
    expect(MRP_REPORTED_KEYS).toHaveLength(47);
    expect(MRP_VERDICT_LINES).toHaveLength(24);
    expect(MRP_EXPECTED_FEATURE_ROWS).toBe(6);
    expect(MRP_EXPECTED_WILSON_INTERVALS).toBe(64);
    expect(MRP_EXPECTED_REPLAY_SCENARIOS).toBe(12);
  });

  it('pins the fixture, ledger and record sha256 digests', () => {
    expect(mrpSha256Hex(fixtureText)).toBe('3a8dc09903985222cd3d58963d379ad500a41268357e463e3cdf144ee0d60248');
    expect(mrpSha256Hex(ledgerText)).toBe('fb9b9c7108c2f509252f5b2afe7430d3302c7be51cc76b96531d536cf6eca6a6');
    expect(record.source.sha256).toBe('3a8dc09903985222cd3d58963d379ad500a41268357e463e3cdf144ee0d60248');
    expect(record.reference.ledger.sha256).toBe('fb9b9c7108c2f509252f5b2afe7430d3302c7be51cc76b96531d536cf6eca6a6');
    expect(record.schema).toBe(MRP_GATE_SCHEMA);
    expect(record.metric).toBe(MRP_GATE_METRIC);
    expect(record.reference.paper.arxiv).toBe('arXiv:2612.28115v1');
    expect(record.reference.paper.submitted).toBe('2026-12-17');
    expect(record.reference.paper.authors).toEqual(['Chi-Jen Wu', 'Jerry Chun-Wei Lin']);
    expect(record.reference.paper.code).toBe('https://github.com/cjwu/mrp');
    expect(Object.keys(fixture.thresholds)).toHaveLength(250);
    const ledger = JSON.parse(ledgerText);
    expect(ledger.schema).toBe('microglia.source-ledger/1');
    expect(ledger.round).toBe('R372');
    expect(ledger.protocol.callsMade).toBe(0);
    expect(ledger.protocol.costCny).toBe(0);
    expect(ledger.discoveries).toHaveLength(14);
  });

  it('recomputes the math helpers', () => {
    expect(mrpRound1(84.29)).toBe(84.3);
    expect(mrpRound2(0.3774)).toBe(0.38);
    expect(mrpRound3(0.0314)).toBe(0.031);
    expect(mrpRound4(0.01235)).toBe(0.0124);
    expect(mrpSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(mrpPercentOf(44, 50)).toBeCloseTo(88, 6);
    expect(mrpPercentOf(1, 0)).toBe(0);
    expect(mrpAbsClose(1.70, 1.71, 0.02)).toBe(true);
    expect(mrpAbsClose(1.70, 1.75, 0.02)).toBe(false);
    expect(mrpSum([1, 2, 3.5])).toBe(6.5);
    expect(mrpMean([1, 2, 3])).toBe(2);
    expect(mrpMean([])).toBe(0);
    expect(mrpMin([3, 1, 2])).toBe(1);
    expect(mrpMax([3, 1, 2])).toBe(3);
    expect(mrpMin([])).toBe(0);
    expect(mrpMax([])).toBe(0);
    const interval = mrpWilsonInterval(19, 30);
    expect(interval.low).toBeCloseTo(45.51, 2);
    expect(interval.high).toBeCloseTo(78.13, 2);
  });

  it('validates the committed fixture and reproduces the exact reading', () => {
    expect(() => validateMonotonicInput(fixture)).not.toThrow();
    const built = buildMonotonicGate(committedInput());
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
    const built = buildMonotonicGate(input);
    const lines = monotonicGateLines(built);
    expect(lines).toEqual(EXPECTED_LINES);
    expect(lines).toHaveLength(41);
    expect(lines[lines.length - 1]).toBe('replication verified: true');
    expect(checkMonotonicGate(record, input)).toEqual(record);
    expect(built).toEqual(record);
  });

  it('rejects a drifted record, a mismatched schema and a non-object record', () => {
    const input = committedInput();
    expect(() => checkMonotonicGate({ ...record, metric: 'x' }, input)).toThrow(
      'record drifted from the fixture recompute',
    );
    expect(() => checkMonotonicGate({ ...record, schema: 'other/1' }, input)).toThrow(
      'record schema mismatch: expected microglia.monotonic-retrieval-gate/1',
    );
    expect(() => checkMonotonicGate(null, input)).toThrow('record: expected object');
  });

  it.each(VERDICT_FLIP_THRESHOLDS)(
    'flips only %s when threshold %s is %s',
    (verdictKey, thresholdKey, value) => {
      const input = withThreshold(thresholdKey, value);
      const built = buildMonotonicGate(input);
      const coreKeys = MRP_VERDICT_LINES.map((entry) => entry.key);
      const flipped = coreKeys.filter((key) => !built.verdict[key]);
      expect(flipped).toEqual([verdictKey]);
      expect(built.verdict.replicationVerified).toBe(false);
      const lines = monotonicGateLines(built);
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
    invalid((d) => { d.reference.reported.replayClosedCorrect = 'x'; }, /reference\.reported\.replayClosedCorrect/);
    invalid((d) => { delete d.reference.reported.benchmark; }, /reference\.reported\.benchmark: missing/);
    invalid((d) => { d.reference.reported.extra = 1; }, /reference\.reported: unknown key extra/);
    invalid((d) => { d.reference.note = ''; }, /reference\.note/);
  });

  it('validates threshold kinds and keys', () => {
    invalid((d) => { delete d.thresholds.expectedMainGridCells; }, /thresholds\.expectedMainGridCells: missing/);
    invalid((d) => { d.thresholds.extraKey = 1; }, /thresholds: unknown key extraKey/);
    invalid((d) => { d.thresholds.expectedAnswerModel = ''; }, /thresholds\.expectedAnswerModel/);
    invalid((d) => { d.thresholds.expectedCompactionStringLevelOnly = 'x'; }, /thresholds\.expectedCompactionStringLevelOnly: expected boolean/);
    invalid((d) => { d.thresholds.expectedThresholdEvidenceCoveragePct = 101; }, /percent in \[0, 100\]/);
    invalid((d) => { d.thresholds.expectedBenchmarks = 0; }, /expected positive integer/);
    invalid((d) => { d.thresholds.expectedTop5Changes = -1; }, /expected non-negative integer/);
    invalid((d) => { d.thresholds.maxCosineDelta = 0; }, /expected positive number/);
    invalid((d) => { d.thresholds.expectedBm25MeanShift = Number.NaN; }, /expected finite number/);
    invalid((d) => { d.thresholds.expectedDeltaHM1 = 'x'; }, /expected finite number/);
  });

  it('rejects dataset malformations', () => {
    invalid((d) => { d.dataset.features[0].benchmark = 'other'; }, /dataset\.features\[0\]\.benchmark: unknown value/);
    invalid((d) => { d.dataset.features[0].currentValue = 'maybe'; }, /dataset\.features\[0\]\.currentValue: unknown value/);
    invalid((d) => { d.dataset.features[0].supersededValue = 'maybe'; }, /dataset\.features\[0\]\.supersededValue: unknown value/);
    invalid((d) => { d.dataset.features[0].explicitCarrier = 'maybe'; }, /dataset\.features\[0\]\.explicitCarrier: unknown value/);
    invalid((d) => { d.dataset.features[0].implicitLabelled = 'maybe'; }, /dataset\.features\[0\]\.implicitLabelled: unknown value/);
    invalid((d) => { d.dataset.features[0].targetRelation = 'maybe'; }, /dataset\.features\[0\]\.targetRelation: unknown value/);
    invalid((d) => { d.dataset.features[0].turnLevelTimestamp = 'maybe'; }, /dataset\.features\[0\]\.turnLevelTimestamp: unknown value/);
    invalid((d) => { d.dataset.features[0].provenance = 'maybe'; }, /dataset\.features\[0\]\.provenance: unknown value/);
    invalid((d) => { d.dataset.features[0].extra = 1; }, /dataset\.features\[0\]: unknown key extra/);
    invalid((d) => { d.dataset.featureNotes.a = ''; }, /dataset\.featureNotes\.a/);
    invalid((d) => { delete d.dataset.featureNotes.f; }, /dataset\.featureNotes\.f/);
    invalid((d) => { d.dataset.featureNotes.extra = 'x'; }, /dataset\.featureNotes: unknown key extra/);
    invalid((d) => { d.dataset.depths = [1, 2]; }, /dataset\.depths: expected numbers/);
    invalid((d) => { d.dataset.conversationsPerCell = 0; }, /dataset\.conversationsPerCell/);
    invalid((d) => { d.dataset.scorers = ['allMiniLm']; }, /dataset\.scorers: expected ids/);
    invalid((d) => { d.dataset.mainSystems = ['cosine']; }, /dataset\.mainSystems: expected ids/);
    invalid((d) => { d.dataset.retrievalSystems = ['cosine']; }, /dataset\.retrievalSystems: expected ids/);
    invalid((d) => { d.dataset.templateFamilies = 0; }, /dataset\.templateFamilies/);
    invalid((d) => { d.dataset.answerModel = ''; }, /dataset\.answerModel/);
    invalid((d) => { d.dataset.extractionModel = ''; }, /dataset\.extractionModel/);
    invalid((d) => { d.dataset.pipelineEmbedder = ''; }, /dataset\.pipelineEmbedder/);
    invalid((d) => { d.dataset.candidatePoolTurns = 0; }, /dataset\.candidatePoolTurns/);
    invalid((d) => { d.dataset.topK = 0; }, /dataset\.topK/);
    invalid((d) => { d.dataset.extra = 1; }, /dataset: unknown key extra/);
    invalid((d) => { d.dataset.benchmarks = 'x'; }, /dataset\.benchmarks: expected array/);
    invalid((d) => { d.dataset.features = 'x'; }, /dataset\.features: expected array/);
  });

  it('rejects protocol1 malformations', () => {
    invalid((d) => { d.protocol1.baseConversations = 0; }, /baseConversations/);
    invalid((d) => { d.protocol1.variantsPerConversation = 0; }, /variantsPerConversation/);
    invalid((d) => { d.protocol1.baseUnits = 0; }, /baseUnits/);
    invalid((d) => { d.protocol1.families = []; }, /families: expected at least one family/);
    invalid((d) => { d.protocol1.familyFireCounts = [1]; }, /familyFireCounts: expected one per family/);
    invalid((d) => { d.protocol1.familyFireCounts[0] = -1; }, /familyFireCounts\[0\]/);
    invalid((d) => { d.protocol1.comparisons = 0; }, /comparisons/);
    invalid((d) => { d.protocol1.neutralHistories = 0; }, /neutralHistories/);
    invalid((d) => { d.protocol1.cosine.maxAbsScoreDelta = -1; }, /cosine\.maxAbsScoreDelta/);
    invalid((d) => { d.protocol1.cosine.numericFloor = 0; }, /cosine\.numericFloor/);
    invalid((d) => { d.protocol1.cosine.rankChanges = -1; }, /rankChanges/);
    invalid((d) => { d.protocol1.cosine.rankDisplacementsDown = -1; }, /rankDisplacementsDown/);
    invalid((d) => { d.protocol1.cosine.rankDisplacementsUp = -1; }, /rankDisplacementsUp/);
    invalid((d) => { d.protocol1.cosine.top5Changes = -1; }, /top5Changes/);
    invalid((d) => { d.protocol1.cosine.extra = 1; }, /protocol1\.cosine: unknown key extra/);
    invalid((d) => { d.protocol1.eligibility.changed = -1; }, /eligibility\.changed/);
    invalid((d) => { d.protocol1.eligibility.detectorPositive = -1; }, /detectorPositive/);
    invalid((d) => { d.protocol1.eligibility.detectorNegative = -1; }, /detectorNegative/);
    invalid((d) => { d.protocol1.eligibility.neutralFalsePositives = -1; }, /neutralFalsePositives/);
    invalid((d) => { d.protocol1.eligibility.extra = 1; }, /protocol1\.eligibility: unknown key extra/);
    invalid((d) => { d.protocol1.bm25.scoreMin = 0; }, /bm25\.scoreMin/);
    invalid((d) => { d.protocol1.bm25.scoreMax = 0; }, /bm25\.scoreMax/);
    invalid((d) => { d.protocol1.bm25.maxDropVsHC = -1; }, /bm25\.maxDropVsHC/);
    invalid((d) => { d.protocol1.bm25.maxDropVsHN = -1; }, /bm25\.maxDropVsHN/);
    invalid((d) => { d.protocol1.bm25.meanShift = 'x'; }, /bm25\.meanShift/);
    invalid((d) => { d.protocol1.bm25.epsilon = -1; }, /bm25\.epsilon/);
    invalid((d) => { d.protocol1.bm25.extra = 1; }, /protocol1\.bm25: unknown key extra/);
    invalid((d) => { d.protocol1.coverage.familyCoverageNumerator = -1; }, /familyCoverageNumerator/);
    invalid((d) => { d.protocol1.coverage.familyCoverageDenominator = 0; }, /familyCoverageDenominator/);
    invalid((d) => { d.protocol1.coverage.thresholdEvidenceCoveragePct = 101; }, /thresholdEvidenceCoveragePct/);
    invalid((d) => { d.protocol1.coverage.carrierRecallMinPct = 101; }, /carrierRecallMinPct/);
    invalid((d) => { d.protocol1.coverage.carrierRecallMaxPct = 101; }, /carrierRecallMaxPct/);
    invalid((d) => { d.protocol1.coverage.carrierPrecision = 101; }, /carrierPrecision/);
    invalid((d) => { d.protocol1.coverage.extra = 1; }, /protocol1\.coverage: unknown key extra/);
    invalid((d) => { d.protocol1.templateClassRows[0].systemClass = 'other'; }, /templateClassRows\[0\]\.systemClass: unknown value/);
    invalid((d) => { d.protocol1.templateClassRows[0].channel = ''; }, /templateClassRows\[0\]\.channel/);
    invalid((d) => { d.protocol1.templateClassRows[0].coverageNumerator = -1; }, /coverageNumerator/);
    invalid((d) => { d.protocol1.templateClassRows[0].coverageDenominator = 0; }, /coverageDenominator/);
    invalid((d) => { d.protocol1.templateClassRows[0].markerItems = -1; }, /markerItems/);
    invalid((d) => { d.protocol1.templateClassRows[0].markerTotal = -1; }, /markerTotal/);
    invalid((d) => { d.protocol1.templateClassRows[0].extra = 1; }, /templateClassRows\[0\]: unknown key extra/);
    invalid((d) => { d.protocol1.templateClassRows = d.protocol1.templateClassRows.slice(0, 2); }, /templateClassRows.systemClass: expected ids/);
    invalid((d) => { d.protocol1.extra = 1; }, /protocol1: unknown key extra/);
  });

  it('rejects randomArm malformations', () => {
    invalid((d) => { d.randomArm.items = 0; }, /randomArm\.items/);
    invalid((d) => { d.randomArm.forward = -1; }, /randomArm\.forward/);
    invalid((d) => { d.randomArm.reversed = -1; }, /randomArm\.reversed/);
    invalid((d) => { d.randomArm.replicates = 0; }, /randomArm\.replicates/);
    invalid((d) => { d.randomArm.ingests = 0; }, /randomArm\.ingests/);
    invalid((d) => { d.randomArm.calibrationItems = 0; }, /randomArm\.calibrationItems/);
    invalid((d) => { d.randomArm.testItems = 0; }, /randomArm\.testItems/);
    invalid((d) => { d.randomArm.permutations = 0; }, /randomArm\.permutations/);
    invalid((d) => { d.randomArm.entity.risTest = 101; }, /randomArm\.entity\.risTest/);
    invalid((d) => { d.randomArm.entity.risNull = 101; }, /randomArm\.entity\.risNull/);
    invalid((d) => { d.randomArm.entity.meanDRN = -1; }, /randomArm\.entity\.meanDRN/);
    invalid((d) => { d.randomArm.entity.meanDNull = -1; }, /randomArm\.entity\.meanDNull/);
    invalid((d) => { d.randomArm.entity.permP = 101; }, /randomArm\.entity\.permP/);
    invalid((d) => { d.randomArm.entity.extra = 1; }, /randomArm\.entity: unknown key extra/);
    invalid((d) => { d.randomArm.marker.risTest = 101; }, /randomArm\.marker\.risTest/);
    invalid((d) => { d.randomArm.marker.extra = 1; }, /randomArm\.marker: unknown key extra/);
    invalid((d) => { d.randomArm.markerCounts.hrPositive = -1; }, /markerCounts\.hrPositive/);
    invalid((d) => { d.randomArm.markerCounts.hnPositive = -1; }, /markerCounts\.hnPositive/);
    invalid((d) => { d.randomArm.markerCounts.testPositive = -1; }, /markerCounts\.testPositive/);
    invalid((d) => { d.randomArm.markerCounts.total = -1; }, /markerCounts\.total/);
    invalid((d) => { d.randomArm.markerCounts.testTotal = -1; }, /markerCounts\.testTotal/);
    invalid((d) => { d.randomArm.markerCounts.hrLow = 101; }, /markerCounts\.hrLow/);
    invalid((d) => { d.randomArm.markerCounts.hrHigh = 101; }, /markerCounts\.hrHigh/);
    invalid((d) => { d.randomArm.markerCounts.hnLow = 101; }, /markerCounts\.hnLow/);
    invalid((d) => { d.randomArm.markerCounts.hnHigh = 101; }, /markerCounts\.hnHigh/);
    invalid((d) => { d.randomArm.markerCounts.testLow = 101; }, /markerCounts\.testLow/);
    invalid((d) => { d.randomArm.markerCounts.testHigh = 101; }, /markerCounts\.testHigh/);
    invalid((d) => { d.randomArm.markerCounts.extra = 1; }, /markerCounts: unknown key extra/);
    invalid((d) => { d.randomArm.commitmentControl.positive = -1; }, /commitmentControl\.positive/);
    invalid((d) => { d.randomArm.commitmentControl.total = -1; }, /commitmentControl\.total/);
    invalid((d) => { d.randomArm.commitmentControl.runs = -1; }, /commitmentControl\.runs/);
    invalid((d) => { d.randomArm.commitmentControl.runsTotal = -1; }, /commitmentControl\.runsTotal/);
    invalid((d) => { d.randomArm.commitmentControl.hnPositive = -1; }, /commitmentControl\.hnPositive/);
    invalid((d) => { d.randomArm.commitmentControl.hrPositive = -1; }, /commitmentControl\.hrPositive/);
    invalid((d) => { d.randomArm.commitmentControl.low = 101; }, /commitmentControl\.low/);
    invalid((d) => { d.randomArm.commitmentControl.high = 101; }, /commitmentControl\.high/);
    invalid((d) => { d.randomArm.commitmentControl.extra = 1; }, /commitmentControl: unknown key extra/);
    invalid((d) => { d.randomArm.extra = 1; }, /randomArm: unknown key extra/);
  });

  it('rejects calibration, main and retrieval malformations', () => {
    invalid((d) => { d.calibration = {}; }, /calibration: expected array/);
    invalid((d) => { d.calibration[0].depth = 0; }, /calibration\[0\]\.depth/);
    invalid((d) => { d.calibration[0].deltaBMean = 'x'; }, /calibration\[0\]\.deltaBMean/);
    invalid((d) => { d.calibration[0].deltaBP5 = 'x'; }, /calibration\[0\]\.deltaBP5/);
    invalid((d) => { d.calibration[0].deltaBP95 = 'x'; }, /calibration\[0\]\.deltaBP95/);
    invalid((d) => { d.calibration[0].deltaH = 1.5; }, /calibration\[0\]\.deltaH/);
    invalid((d) => { d.calibration[0].fracDeltaHPosPct = 101; }, /calibration\[0\]\.fracDeltaHPosPct/);
    invalid((d) => { d.calibration[0].inversionPct = 101; }, /calibration\[0\]\.inversionPct/);
    invalid((d) => { d.calibration[0].extra = 1; }, /calibration\[0\]: unknown key extra/);
    invalid((d) => { d.calibration[1].depth = 3; }, /calibration: expected depths/);
    invalid((d) => { d.main = {}; }, /main: expected array/);
    invalid((d) => { d.main[0].system = 'other'; }, /main\[0\]\.system: unknown value/);
    invalid((d) => { d.main[0].extra = 1; }, /main\[0\]: unknown key extra/);
    invalid((d) => { d.main[0].m1.pct = 101; }, /main\[0\]\.m1\.pct/);
    invalid((d) => { d.main[0].m2.low = -1; }, /main\[0\]\.m2\.low/);
    invalid((d) => { d.main[0].m8.high = 'x'; }, /main\[0\]\.m8\.high/);
    invalid((d) => { d.main = d.main.slice(0, 5); }, /main\.system: expected ids/);
    invalid((d) => { d.retrieval.rows[0].system = 'other'; }, /retrieval\.rows\[0\]\.system: unknown value/);
    invalid((d) => { d.retrieval.rows[0].m1.coverage.pct = 101; }, /m1\.coverage\.pct/);
    invalid((d) => { d.retrieval.rows[0].m1.extra = 1; }, /retrieval\.rows\[0\]\.m1: unknown key extra/);
    invalid((d) => { d.retrieval.rows[0].m2 = {}; }, /m2\.coverage: expected object/);
    invalid((d) => { d.retrieval.rows[0].extra = 1; }, /retrieval\.rows\[0\]: unknown key extra/);
    invalid((d) => { d.retrieval.rows = d.retrieval.rows.slice(0, 3); }, /retrieval\.rows\.system: expected ids/);
    invalid((d) => { d.retrieval.unresolved.m1.pct = 101; }, /unresolved\.m1\.pct/);
    invalid((d) => { d.retrieval.unresolved.extra = 1; }, /retrieval\.unresolved: unknown key extra/);
    invalid((d) => { d.retrieval.extra = 1; }, /retrieval: unknown key extra/);
  });

  it('rejects failure, paired, snapshot and completeness malformations', () => {
    invalid((d) => { d.failure.mem0[0].depth = 0; }, /failure\.mem0\[0\]\.depth/);
    invalid((d) => { d.failure.mem0[0].correct.pct = 101; }, /failure\.mem0\[0\]\.correct\.pct/);
    invalid((d) => { d.failure.mem0[0].extra = 1; }, /failure\.mem0\[0\]: unknown key extra/);
    invalid((d) => { d.failure.mem0[1].depth = 3; }, /failure\.mem0: expected depths/);
    for (const key of ['staleM8', 'absentM8', 'presentM8', 'finalityNamedM8', 'finalityNamedPresentM8',
      'staleM2', 'presentM2']) {
      invalid((d) => { d.failure.localization[key] = -1; }, new RegExp(`failure\\.localization\\.${key}`));
    }
    invalid((d) => { d.failure.localization.extra = 1; }, /failure\.localization: unknown key extra/);
    for (const key of ['currentOnlyCorrect', 'currentOnlyTotal', 'bareStaleTurned', 'bareStaleTotal',
      'staleOnlyStale', 'staleOnlyTotal']) {
      invalid((d) => { d.failure.intervention[key] = -1; }, new RegExp(`failure\\.intervention\\.${key}`));
    }
    for (const key of ['bareDeltaPp', 'bareLow', 'bareHigh', 'bareP', 'finalityDeltaPp', 'finalityLow',
      'finalityHigh', 'finalityP']) {
      invalid((d) => { d.failure.intervention[key] = 'x'; }, new RegExp(`failure\\.intervention\\.${key}`));
    }
    invalid((d) => { d.failure.intervention.extra = 1; }, /failure\.intervention: unknown key extra/);
    invalid((d) => { d.failure.extra = 1; }, /failure: unknown key extra/);
    for (const key of ['m1DeltaPp', 'm1Low', 'm1High', 'm8DeltaPp', 'm8Low', 'm8High']) {
      invalid((d) => { d.paired.mem0TwoChannel[key] = 'x'; }, new RegExp(`paired\\.mem0TwoChannel\\.${key}`));
    }
    invalid((d) => { d.paired.mem0TwoChannel.m8P = 101; }, /paired\.mem0TwoChannel\.m8P/);
    invalid((d) => { d.paired.mem0TwoChannel.extra = 1; }, /paired\.mem0TwoChannel: unknown key extra/);
    invalid((d) => { d.paired.twoChannelCosinePMax = 101; }, /paired\.twoChannelCosinePMax/);
    invalid((d) => { d.paired.witnessM2P = 101; }, /paired\.witnessM2P/);
    invalid((d) => { d.paired.mem0M8P = 101; }, /paired\.mem0M8P/);
    for (const key of ['hit1DeltaPp', 'hit1Low', 'hit1High', 'hit3DeltaPp', 'hit3Low', 'hit3High']) {
      invalid((d) => { d.paired.witnessRetrievalM8[key] = 'x'; }, new RegExp(`paired\\.witnessRetrievalM8\\.${key}`));
    }
    invalid((d) => { d.paired.witnessRetrievalM8.p = 101; }, /paired\.witnessRetrievalM8\.p/);
    invalid((d) => { d.paired.witnessRetrievalM8.extra = 1; }, /paired\.witnessRetrievalM8: unknown key extra/);
    invalid((d) => { d.paired.personaMem.n = 0; }, /paired\.personaMem\.n/);
    invalid((d) => { d.paired.personaMem.hit5GainPp = 'x'; }, /paired\.personaMem\.hit5GainPp/);
    invalid((d) => { d.paired.personaMem.endToEndGainPp = 'x'; }, /paired\.personaMem\.endToEndGainPp/);
    invalid((d) => { d.paired.personaMem.extra = 1; }, /paired\.personaMem: unknown key extra/);
    invalid((d) => { d.paired.cosineM1.supersededPct = 101; }, /paired\.cosineM1\.supersededPct/);
    invalid((d) => { d.paired.cosineM1.bothValuesPct = 101; }, /paired\.cosineM1\.bothValuesPct/);
    invalid((d) => { d.paired.cosineM1.contextsSaved = 'x'; }, /paired\.cosineM1\.contextsSaved/);
    invalid((d) => { d.paired.cosineM1.extra = 1; }, /paired\.cosineM1: unknown key extra/);
    invalid((d) => { d.paired.extra = 1; }, /paired: unknown key extra/);
    for (const key of ['conversations', 'revisions', 'revisionsStored', 'markedConversations',
      'markedCorrect', 'markedSuperseded', 'markedAbstainOrEnumerate', 'unmarkedConversations',
      'unmarkedContributeStale', 'totalStale', 'coverageAt5']) {
      invalid((d) => { d.snapshots[key] = -1; }, new RegExp(`snapshots\\.${key}`));
    }
    invalid((d) => { d.snapshots.extra = 1; }, /snapshots: unknown key extra/);
    invalid((d) => { d.completeness.pCal = 101; }, /completeness\.pCal/);
    invalid((d) => { d.completeness.calibrationCount = -1; }, /completeness\.calibrationCount/);
    invalid((d) => { d.completeness.calibrationTotal = 0; }, /completeness\.calibrationTotal/);
    invalid((d) => { d.completeness.rows[0].depth = 0; }, /completeness\.rows\[0\]\.depth/);
    invalid((d) => { d.completeness.rows[0].observed.pct = 101; }, /completeness\.rows\[0\]\.observed\.pct/);
    invalid((d) => { d.completeness.rows[0].extra = 1; }, /completeness\.rows\[0\]: unknown key extra/);
    invalid((d) => { d.completeness.rows[1].depth = 3; }, /completeness\.rows: expected depths/);
    invalid((d) => { d.completeness.posteriorPredictiveTail = 101; }, /completeness\.posteriorPredictiveTail/);
    invalid((d) => { d.completeness.extra = 1; }, /completeness: unknown key extra/);
  });

  it('rejects escape, compaction, achievable and wilson malformations', () => {
    invalid((d) => { d.escapeRoutes[0].mechanism = 'other'; }, /escapeRoutes\[0\]\.mechanism: unknown value/);
    invalid((d) => { d.escapeRoutes[0].exitsProp1 = 'x'; }, /escapeRoutes\[0\]\.exitsProp1/);
    invalid((d) => { d.escapeRoutes[0].measured = 'x'; }, /escapeRoutes\[0\]\.measured/);
    invalid((d) => { d.escapeRoutes[0].failureSurface = ''; }, /escapeRoutes\[0\]\.failureSurface/);
    invalid((d) => { d.escapeRoutes[0].extra = 1; }, /escapeRoutes\[0\]: unknown key extra/);
    invalid((d) => { d.escapeRoutes = d.escapeRoutes.slice(0, 6); }, /escapeRoutes\.mechanism: expected ids/);
    for (const key of ['conversations', 'minTurns', 'maxTurns', 'keptRecentTurns',
      'summariesNamingEitherValue', 'summariesTotal', 'summariesNeverTouch', 'unrelatedKeywordMatches']) {
      invalid((d) => { d.compaction[key] = -1; }, new RegExp(`compaction\\.${key}`));
    }
    invalid((d) => { d.compaction.stringLevelOnly = 'x'; }, /compaction\.stringLevelOnly/);
    invalid((d) => { d.compaction.extra = 1; }, /compaction: unknown key extra/);
    invalid((d) => { d.achievable.scoresPct = [100, 100]; }, /achievable\.scoresPct: expected three scores/);
    invalid((d) => { d.achievable.scoresPct[0] = 101; }, /achievable\.scoresPct\[0\]/);
    invalid((d) => { d.achievable.low = 101; }, /achievable\.low/);
    invalid((d) => { d.achievable.high = 101; }, /achievable\.high/);
    invalid((d) => { d.achievable.embeddings = -1; }, /achievable\.embeddings/);
    invalid((d) => { d.achievable.llmCalls = -1; }, /achievable\.llmCalls/);
    invalid((d) => { d.achievable.integrityChecks = -1; }, /achievable\.integrityChecks/);
    invalid((d) => { d.achievable.carrierCountEnforced = 'x'; }, /achievable\.carrierCountEnforced/);
    invalid((d) => { d.achievable.singleTemplateParseEnforced = 'x'; }, /achievable\.singleTemplateParseEnforced/);
    invalid((d) => { d.achievable.extra = 1; }, /achievable: unknown key extra/);
    invalid((d) => { d.wilson = {}; }, /wilson: expected array/);
    invalid((d) => { d.wilson[0].id = ''; }, /wilson\[0\]\.id/);
    invalid((d) => { d.wilson[0].k = -1; }, /wilson\[0\]\.k/);
    invalid((d) => { d.wilson[0].n = 0; }, /wilson\[0\]\.n/);
    invalid((d) => { d.wilson[0].k = 31; }, /wilson\[0\]\.k: expected <= n/);
    invalid((d) => { d.wilson[0].low = 101; }, /wilson\[0\]\.low/);
    invalid((d) => { d.wilson[0].high = 101; }, /wilson\[0\]\.high/);
    invalid((d) => { d.wilson[0].extra = 1; }, /wilson\[0\]: unknown key extra/);
    invalid((d) => { d.wilson[1].id = d.wilson[0].id; }, /duplicate/);
  });

  it('rejects replay malformations', () => {
    invalid((d) => { d.replay = {}; }, /replay\.scenarios: expected array/);
    invalid((d) => { d.replay.scenarios[0].id = 'rp99'; }, /replay\.scenarios\[0\]\.id: unknown value/);
    invalid((d) => { d.replay.scenarios[0].depth = 0; }, /replay\.scenarios\[0\]\.depth/);
    invalid((d) => { d.replay.scenarios[0].closedFamily = 'x'; }, /replay\.scenarios\[0\]\.closedFamily/);
    invalid((d) => { d.replay.scenarios[0].commitments = ['Cairo']; }, /commitments: expected at least two values/);
    invalid((d) => { d.replay.scenarios[0].recognized = []; }, /recognized: expected commitments minus one flags/);
    invalid((d) => { d.replay.scenarios[0].recognized[0] = 'x'; }, /recognized\[0\]/);
    invalid((d) => { d.replay.scenarios[0].scores = [0.5]; }, /scores: expected one per value/);
    invalid((d) => { d.replay.scenarios[0].scores[0] = 'x'; }, /scores\[0\]/);
    invalid((d) => { d.replay.scenarios[0].snapshotRanking = []; }, /snapshotRanking: expected at least one value/);
    invalid((d) => { d.replay.scenarios[0].snapshotRanking[0] = ''; }, /snapshotRanking\[0\]/);
    invalid((d) => { d.replay.scenarios[0].extra = 1; }, /replay\.scenarios\[0\]: unknown key extra/);
    invalid((d) => { d.replay.scenarios = d.replay.scenarios.slice(0, 11); }, /replay\.scenarios\.id: expected ids/);
    invalid((d) => { d.replay.policies = ['candidateLocal']; }, /replay\.policies: expected ids/);
    invalid((d) => { d.replay.extra = 1; }, /replay: unknown key extra/);
  });

  it('rejects empty notes and downstream-domain vocabulary in any casing', () => {
    invalid((d) => { d.notes = []; }, /expected at least one note/);
    for (const word of ['nl2sql', 'Text2Chart', 'DATA2CHARTS', 'select * from', 'SQL QUERY']) {
      const draft = mutation((d) => { d.notes = [`note mentions ${word}`]; });
      expect(() => validateMonotonicInput(draft)).toThrow(/coupled downstream-domain keyword/i);
    }
  });

  it('exercises replay answers, wilson entries and threshold edges', () => {
    const built = buildMonotonicGate(fixture);
    expect(built.reading.replay.policy.closedFamilySingleSlot.answers.rp01).toBe('Lisbon');
    expect(built.reading.replay.policy.closedFamilySingleSlot.answers.rp04).toBe('undetermined');
    expect(built.reading.replay.policy.closedFamilySingleSlot.answers.rp07).toBe('undetermined');
    expect(built.reading.replay.policy.candidateLocal.answers.rp04).toBe('Rome');
    expect(built.reading.replay.policy.candidateLocal.answers.rp07).toBe('Prague');
    expect(built.reading.replay.policy.snapshotTopRanked.answers.rp07).toBe('Prague');
    expect(built.reading.replay.policy.snapshotTopRanked.answers.rp11).toBe('Berlin');
    expect(built.reading.retrieval.rows).toBe(12);
    expect(built.reading.wilson.intervals).toBe(64);
    expect(built.reading.paired.contextsSaved).toBe(false);
    expect(built.reading.compaction.stringLevelOnly).toBe(true);
  });
});

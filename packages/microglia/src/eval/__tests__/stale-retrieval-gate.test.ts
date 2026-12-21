/**
 * Tests for the R361 stale-retrieval gate.
 *
 * Arithmetic, deficits, reader gaps and the controlled-pair replay are exercised directly; the
 * committed fixture is perturbed for every verdict, and malformed inputs are refused branch by
 * branch. Published paper numbers are reference only and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  STALE_RETRIEVAL_GATE_SCHEMA,
  STALE_RETRIEVAL_GATE_METRIC,
  ALIAS_LEVELS,
  SIGNAL_REGIMES,
  LATE_LEVELS,
  RANK_ONE_VALUES,
  ANCHORED_POLICIES,
  ANCHOR_FREE_POLICIES,
  READER_POLICIES,
  SYSTEM_IDS,
  VERSION_POLICIES,
  LATE_POLICIES,
  SIGNAL_POLICIES,
  round1,
  round4,
  sha256Hex,
  near,
  validateStaleRetrievalInput,
  buildStaleRetrievalGate,
  checkStaleRetrievalGate,
  staleRetrievalGateLines,
  type StaleRetrievalInput,
  type StaleRetrievalRecord,
} from '../stale-retrieval-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/stale-retrieval-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/stale-retrieval-sources-r361.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as StaleRetrievalInput;

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<StaleRetrievalInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<StaleRetrievalInput>;
}

function build(
  mutate: (input: DeepMutable<StaleRetrievalInput>) => void = () => {},
): StaleRetrievalRecord {
  const copy = clone();
  mutate(copy);
  return buildStaleRetrievalGate(copy as unknown as StaleRetrievalInput);
}

function rejects(
  mutate: (input: DeepMutable<StaleRetrievalInput>) => void,
  pattern: RegExp = /must be|unknown|duplicate|missing|leaks/,
): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildStaleRetrievalGate(copy as unknown as StaleRetrievalInput)).toThrow(pattern);
}

function flips(
  mutate: (input: DeepMutable<StaleRetrievalInput>) => void,
  key: keyof StaleRetrievalRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
}

function row<T extends { readonly policy: string }>(rows: readonly T[], policy: string): T {
  const found = rows.find((entry) => entry.policy === policy);
  if (found === undefined) throw new Error(`missing policy ${policy}`);
  return found;
}

function systemRow<T extends { readonly id: string }>(rows: readonly T[], id: string): T {
  const found = rows.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`missing system ${id}`);
  return found;
}

describe('R361 stale-retrieval gate — constants and helpers', () => {
  it('exposes the schema, metric, enumerations and helpers', () => {
    expect(STALE_RETRIEVAL_GATE_SCHEMA).toBe('microglia.stale-retrieval-gate/1');
    expect(STALE_RETRIEVAL_GATE_METRIC).toBe('stale-retrieval@current-vs-contamination@1');
    expect(ALIAS_LEVELS).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(SIGNAL_REGIMES).toEqual(['clean', 'clockPermuted', 'arrivalPermuted', 'bothPermuted']);
    expect(LATE_LEVELS).toEqual([0, 0.1, 0.25, 0.5]);
    expect(RANK_ONE_VALUES).toEqual(['current', 'stale', 'miss']);
    expect(ANCHORED_POLICIES).toHaveLength(8);
    expect(ANCHOR_FREE_POLICIES).toHaveLength(13);
    expect(READER_POLICIES).toHaveLength(7);
    expect(SYSTEM_IDS).toHaveLength(12);
    expect(VERSION_POLICIES).toHaveLength(8);
    expect(LATE_POLICIES).toHaveLength(5);
    expect(SIGNAL_POLICIES).toHaveLength(11);
    expect(round1(46.14)).toBe(46.1);
    expect(round1(-22.94)).toBe(-22.9);
    expect(round4(0.12344)).toBe(0.1234);
    expect(near(0.925, 0.925, 0.001)).toBe(true);
    expect(near(0.925, 0.93, 0.001)).toBe(false);
    expect(sha256Hex(Buffer.from('r361', 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(Buffer.from('r361', 'utf8'))).toBe(
      sha256Hex(Buffer.from('r361', 'utf8')),
    );
  });
});

describe('R361 stale-retrieval gate — full fixture reading', () => {
  it('recomputes all readings and every verdict is true', () => {
    const record = build();
    expect(record.schema).toBe(STALE_RETRIEVAL_GATE_SCHEMA);
    expect(record.metric).toBe(STALE_RETRIEVAL_GATE_METRIC);

    const d = record.reading.dataset;
    expect(d.changedFacts).toBe(892);
    expect(d.valFacts + d.testFacts).toBe(892);
    expect(d.statements).toBe(995);
    expect(d.anchorFreeAtOne).toBe(472);
    expect(d.fullCorpusStream).toBe(7078);
    expect(d.closedWorldInventory).toBe(2995);

    const a = record.reading.anchored;
    expect(a.rows).toHaveLength(8);
    expect(a.maxTripleGap).toBe(0.001);
    expect(a.storeAllContaminationMin).toBe(0.936);
    expect(a.storeAllContaminationMax).toBe(0.991);
    expect(a.cosineRerankGainPp).toBe(46.1);
    expect(a.bm25RerankGainPp).toBe(53.6);
    expect(a.cosineRerankContaminationDelta).toBe(0);
    expect(a.bm25RerankContaminationDelta).toBe(0);
    expect(a.retentionContaminationMax).toBe(0.137);
    expect(row(a.rows, 'cosine').tripleSum).toBe(1);
    expect(row(a.rows, 'gazetteer').slots).toBe(467);

    const af = record.reading.anchorFree;
    expect(af.oracleAtOne).toBe(0.827);
    expect(af.gazetteerDeficitPp).toBe(65.8);
    expect(af.thresholdDeficitPp).toBe(31.4);
    expect(af.fuzzyDeficitPp).toBe(11.3);
    expect(af.linkerAliasDeficitPp).toBe(5.1);
    expect(af.readPathDeficitPp).toBe(-0.4);
    expect(af.symmetricDeficitPp).toBe(-0.4);
    expect(af.symmetricAliasDeficitPp).toBe(-8.5);
    expect(af.gazetteerGradientDropPp).toBe(80.3);
    expect(af.thresholdGradientDropPp).toBe(34.6);
    expect(af.maxMonotonicViolation).toBe(0);
    expect(row(af.rows, 'gazetteer').deficitComputedPp).toBe(65.8);
    expect(row(af.rows, 'symmetricAlias').anchorOne).toBe(0.912);

    const r = record.reading.reader;
    expect(r.rerankCurrentGainPp).toBe(46.1);
    expect(r.rerankQwenDeltaPp).toBe(-22.9);
    expect(r.rerankGlmDeltaPp).toBe(6.6);
    expect(r.retentionQwenDeltaPp).toBe(42.5);
    expect(r.retentionGlmDeltaPp).toBe(36.8);
    expect(r.pairQwenGapPp).toBe(65.6);
    expect(r.pairGlmGapPp).toBe(29.5);
    expect(r.datedRerankQwenGainPp).toBe(62.8);
    expect(r.datedPairQwenDeltaPp).toBe(0);
    expect(r.datedPairGlmDeltaPp).toBe(1.5);
    expect(r.minAccuracy).toBe(0.327);
    expect(r.maxAccuracy).toBe(0.985);
    expect(r.ceiling).toBe(0.994);
    expect(r.closedBook.qwenNoDate).toBe(0.088);
    expect(r.census.currentInversions).toBe(13);
    expect(r.presentation.beforePp).toBe(-22.9);

    const s = record.reading.systems;
    expect(s.graphitiRecoveryPp).toBe(48.6);
    expect(s.graphitiContaminationDrop).toBe(0.827);
    expect(s.graphitiReaderGainPp).toBe(30);
    expect(s.mem0AttributionGapPp).toBe(34);
    expect(s.eraseGlmHeadroomPp).toBe(3.4);
    expect(s.eraseAnchorFreeDropPp).toBe(24);
    expect(s.graphitiAnchorFreeDropPp).toBe(19.3);
    expect(s.symmetricAnchorFreeDropPp).toBe(8);
    expect(s.mem0AnchorFreeDropPp).toBe(32.7);
    expect(s.sampleFacts).toBe(150);
    expect(s.facts.mem0MismatchedPct).toBe(62);
    expect(s.facts.oldestPolicy).toBe(0.353);

    const vc = record.reading.versionCount;
    expect(vc.counts.twoVersions).toBe(423);
    expect(vc.counts.threePlusVersions).toBe(45);
    expect(vc.cosineRerankDropPp).toBe(43.4);
    expect(vc.lexicalDropPp).toBe(1.8);
    expect(vc.reconsolidationLeadPp).toBe(24.5);
    expect(vc.oracleDropPp).toBe(2.5);

    const lr = record.reading.lateReports;
    expect(lr.overwriteDropPp).toBe(48.6);
    expect(lr.ifNewerDropPp).toBe(0);
    expect(lr.rerankDropPp).toBe(0);
    expect(lr.oracleDropPp).toBe(48.8);
    expect(lr.symmetricDropPp).toBe(49.6);

    const sg = record.reading.signalCorruption;
    expect(sg.clockRerankDropPp).toBe(44.1);
    expect(sg.arrivalGazetteerDropPp).toBe(50);
    expect(sg.clockThresholdDropPp).toBe(0);
    expect(sg.arrivalThresholdDropPp).toBe(40.7);
    expect(sg.clockIfNewerDropPp).toBe(48.4);
    expect(sg.bothMax).toBe(0.477);
    expect(sg.bothMin).toBe(0.447);

    const inv = record.reading.inventoryScale;
    expect(inv.fuzzyIncreasePp).toBe(17.3);
    expect(inv.symmetricIncreasePp).toBe(20.1);
    expect(inv.writeVsSymmetricRealGapPp).toBe(17.1);

    const rp = record.reading.replay;
    expect(rp.episodes).toBe(10);
    expect(rp.top1SameCount).toBe(10);
    expect(rp.currentAt1StoreAllPct).toBe(100);
    expect(rp.currentAt1SymmetricPct).toBe(100);
    expect(rp.storeAllContaminationPct).toBe(60);
    expect(rp.symmetricContaminationPct).toBe(0);
    expect(rp.qwenStoreAllPct).toBe(40);
    expect(rp.qwenSymmetricPct).toBe(100);
    expect(rp.qwenGapPp).toBe(60);
    expect(rp.glmStoreAllPct).toBe(70);
    expect(rp.glmSymmetricPct).toBe(100);
    expect(rp.glmGapPp).toBe(30);

    expect(Object.values(record.verdict).every((value) => value === true)).toBe(true);
    expect(record.dimensions).toHaveLength(4);
    expect(record.dimensions[1]!.status).toBe('not-comparable');
    expect(record.limitations).toHaveLength(5);
    expect(record.reference.paper).toBe('arXiv:2611.19752v1');
    expect(record.notes).toEqual(fixture.notes);
  });

  it('prints deterministic reading lines with all verdicts true', () => {
    const text = staleRetrievalGateLines(build()).join('\n');
    expect(text).toContain('metric: stale-retrieval@current-vs-contamination@1');
    expect(text).toContain(
      'dataset: facts 892 initial 5839 crisp 900 relations 9; splits 424+468; statements 995 anchorFree 472; versions mean 2.1 max 6; aliases 1122 forms 3.5% collide 17% subjects 89%; fullCorpus 6083->7078 inventories 468/2995 years 2010-2020',
    );
    expect(text).toContain(
      'anchored: rows 8 tripleGap 0.001; storeAllContamination 0.936-0.991; rerankGain cosine 46.1 bm25 53.6; rerankContDelta 0/0; retentionContMax 0.137',
    );
    expect(text).toContain(
      'anchorFree: oracle 0.827; deficits threshold 31.4 gazetteer 65.8 fuzzy 11.3 linkerAlias 5.1 readPath -0.4 symmetric -0.4 symmetricAlias -8.5; gradientDrop gazetteer 80.3 threshold 34.6; monotonicViolation 0',
    );
    expect(text).toContain(
      'reader: rerankGain 46.1 qwenDelta -22.9 glmDelta 6.6; retentionQwen 42.5 retentionGlm 36.8; pairQwen 65.6 pairGlm 29.5; datedRerankGain 62.8 datedPairQwen 0 datedPairGlm 1.5; closedBook 0.088/0.244; census 13/42 vs 2/42 restricted 3/24 vs 0/24; range 0.327-0.985 ceiling 0.994',
    );
    expect(text).toContain(
      'systems: graphitiRecovery 48.6 contDrop 0.827 readerGain 30; mem0AttributionGap 34; eraseHeadroom 3.4; anchorFreeDrop erase 24 graphiti 19.3 symmetric 8 mem0 32.7; oldest 0.353 vs 0.007',
    );
    expect(text).toContain(
      'versionCount: n 423/45; rerankDrop 43.4 lexicalDrop 1.8 reconsolidationLead 24.5 oracleDrop 2.5',
    );
    expect(text).toContain(
      'lateReports: overwriteDrop 48.6 ifNewerDrop 0 rerankDrop 0 oracleDrop 48.8 symmetricDrop 49.6',
    );
    expect(text).toContain(
      'signals: clockRerankDrop 44.1 arrivalGazetteerDrop 50 clockThresholdDrop 0 arrivalThresholdDrop 40.7 clockIfNewerDrop 48.4 both 0.447-0.477',
    );
    expect(text).toContain(
      'inventory: fuzzy 11.3-28.6 increase 17.3; symmetric -0.4-19.7 increase 20.1; advantage 9-12.6; realGap 17.1',
    );
    expect(text).toContain(
      'replay: episodes 10 top1Same 10; contamination storeAll 60% symmetric 0%; currentAt1 100/100; qwen 40->100 gap 60; glm 70->100 gap 30',
    );
    expect(text).toContain('replication verified: true');
  });

  it('defaults the metric when absent and honours an explicit metric', () => {
    const copy = clone();
    delete copy.metric;
    const record = buildStaleRetrievalGate(copy as unknown as StaleRetrievalInput);
    expect(record.metric).toBe(STALE_RETRIEVAL_GATE_METRIC);
    const custom = clone();
    custom.metric = 'custom-metric';
    expect(buildStaleRetrievalGate(custom as unknown as StaleRetrievalInput).metric).toBe(
      'custom-metric',
    );
  });
});

describe('R361 stale-retrieval gate — replay arithmetic', () => {
  it('reduces current@1 and flips the replay verdict when a rank-1 answer is stale', () => {
    const record = build((input) => {
      input.replay.episodes[0]!.storeAllRankOne = 'stale';
    });
    expect(record.reading.replay.top1SameCount).toBe(9);
    expect(record.reading.replay.currentAt1StoreAllPct).toBe(90);
    expect(record.reading.replay.currentAt1SymmetricPct).toBe(100);
    expect(record.verdict.replayControlledPairHolds).toBe(false);
    expect(record.verdict.controlledPairProvesCurrentMetricInsufficient).toBe(false);
    const text = staleRetrievalGateLines(record).join('\n');
    expect(text).toContain('currentAt1 90/100');
    expect(text).toContain('replication verified: FALSIFIED');
  });

  it('flags a non-monotone alias gradient', () => {
    const record = build((input) => {
      const gaz = row(input.anchorFree.rows, 'gazetteer');
      gaz.currentByAlias[4] = 0.99;
    });
    expect(record.reading.anchorFree.maxMonotonicViolation).toBeGreaterThan(0);
    expect(record.verdict.aliasWithdrawalCollapsesExactKeying).toBe(false);
  });
});

describe('R361 stale-retrieval gate — verdict perturbations', () => {
  it('flips datasetReconciles', () => {
    flips((input) => {
      input.dataset.valFacts = 423;
    }, 'datasetReconciles');
    flips((input) => {
      input.dataset.crispSingleValue = 901;
    }, 'datasetReconciles');
    flips((input) => {
      input.dataset.yearStart = 2011;
    }, 'datasetReconciles');
    flips((input) => {
      input.dataset.anchorFreeAtOne = 996;
    }, 'datasetReconciles');
  });

  it('flips anchoredRatesReconcile and storeAllContaminated', () => {
    flips((input) => {
      row(input.anchored.rows, 'gazetteer').currentAt1 = 0.97;
    }, 'anchoredRatesReconcile');
    flips((input) => {
      row(input.anchored.rows, 'cosine').missAt1 = 0.02;
    }, 'anchoredRatesReconcile');
    flips((input) => {
      row(input.anchored.rows, 'oracle').currentAt1 = 0.99;
    }, 'anchoredRatesReconcile');
    flips((input) => {
      row(input.anchored.rows, 'cosine').contaminationAt5 = 0.5;
    }, 'storeAllContaminated');
    flips((input) => {
      row(input.anchored.rows, 'bm25').staleAt1 = 0.4;
    }, 'storeAllContaminated');
    flips((input) => {
      row(input.anchored.rows, 'cosineRecency').contaminationAt5 = 0.8;
    }, 'storeAllContaminated');
  });

  it('flips rerankLiftsTopOneNotContamination and retentionClearsContamination', () => {
    flips((input) => {
      row(input.anchored.rows, 'cosineRerank').currentAt1 = 0.9;
    }, 'rerankLiftsTopOneNotContamination');
    flips((input) => {
      row(input.anchored.rows, 'bm25Rerank').currentAt1 = 0.9;
    }, 'rerankLiftsTopOneNotContamination');
    flips((input) => {
      row(input.anchored.rows, 'cosineRerank').contaminationAt5 = 0.9;
    }, 'rerankLiftsTopOneNotContamination');
    flips((input) => {
      row(input.anchored.rows, 'bm25Rerank').currentAt1 = 0.9;
      row(input.anchored.rows, 'bm25').currentAt1 = 0.3;
    }, 'rerankLiftsTopOneNotContamination');
    flips((input) => {
      row(input.anchored.rows, 'reconsolidation').contaminationAt5 = 0.2;
    }, 'retentionClearsContamination');
    flips((input) => {
      row(input.anchored.rows, 'gazetteer').contaminationAt5 = 0.01;
    }, 'retentionClearsContamination');
    flips((input) => {
      row(input.anchored.rows, 'reconsolidation').slots = 600;
    }, 'retentionClearsContamination');
  });

  it('flips aliasWithdrawalCollapsesExactKeying and keyingLadderOrdered', () => {
    flips((input) => {
      row(input.anchorFree.rows, 'gazetteer').currentByAlias[4] = 0.2;
    }, 'aliasWithdrawalCollapsesExactKeying');
    flips((input) => {
      row(input.anchorFree.rows, 'gazetteer').currentByAlias[0] = 0.95;
    }, 'aliasWithdrawalCollapsesExactKeying');
    flips((input) => {
      row(input.anchorFree.rows, 'threshold').currentByAlias[4] = 0.5;
    }, 'aliasWithdrawalCollapsesExactKeying');
    flips((input) => {
      row(input.anchorFree.rows, 'gazetteer').slots = 800;
    }, 'aliasWithdrawalCollapsesExactKeying');
    flips((input) => {
      row(input.anchorFree.rows, 'threshold').slots = 400;
    }, 'aliasWithdrawalCollapsesExactKeying');
    flips((input) => {
      row(input.anchorFree.rows, 'fuzzyLinker').currentByAlias[4] = 0.6;
    }, 'keyingLadderOrdered');
    flips((input) => {
      row(input.anchorFree.rows, 'linkerAlias').currentByAlias[4] = 0.65;
    }, 'keyingLadderOrdered');
    flips((input) => {
      row(input.anchorFree.rows, 'symmetricAlias').currentByAlias[4] = 0.8;
    }, 'keyingLadderOrdered');
  });

  it('flips symmetricKeyingJoinsWriteAndRead', () => {
    flips((input) => {
      row(input.anchorFree.rows, 'readPath').missAt1 = 0.1;
    }, 'symmetricKeyingJoinsWriteAndRead');
    flips((input) => {
      row(input.anchorFree.rows, 'fuzzyLinker').missAt1 = 0.15;
    }, 'symmetricKeyingJoinsWriteAndRead');
    flips((input) => {
      row(input.anchorFree.rows, 'readPath').currentByAlias[4] = 0.8;
    }, 'symmetricKeyingJoinsWriteAndRead');
    flips((input) => {
      row(input.anchorFree.rows, 'readPath').slots = 900;
    }, 'symmetricKeyingJoinsWriteAndRead');
    flips((input) => {
      row(input.anchorFree.rows, 'readPath').contaminationAt5 = 0.5;
    }, 'symmetricKeyingJoinsWriteAndRead');
    flips((input) => {
      row(input.anchorFree.rows, 'symmetricAlias').contaminationAt5 = 0.1;
    }, 'symmetricKeyingJoinsWriteAndRead');
  });

  it('flips readerTrackDivergesFromRetrieval', () => {
    flips((input) => {
      row(input.reader.rows, 'cosineRerank').qwenNoDate = 0.4;
    }, 'readerTrackDivergesFromRetrieval');
    flips((input) => {
      row(input.reader.rows, 'cosineRerank').glmNoDate = 0.65;
    }, 'readerTrackDivergesFromRetrieval');
    flips((input) => {
      row(input.reader.rows, 'cosine').qwenNoDate = 0.7;
    }, 'readerTrackDivergesFromRetrieval');
    flips((input) => {
      row(input.reader.rows, 'symmetric').glmNoDate = 0.9;
    }, 'readerTrackDivergesFromRetrieval');
    flips((input) => {
      row(input.reader.rows, 'cosineRerank').glmNoDate = 0.6;
      row(input.reader.rows, 'cosine').glmNoDate = 0.65;
    }, 'readerTrackDivergesFromRetrieval');
  });

  it('flips controlledPairProvesCurrentMetricInsufficient', () => {
    flips((input) => {
      row(input.reader.rows, 'readPath').currentAt1 = 0.98;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      row(input.reader.rows, 'readPath').contaminationAt5 = 0.9;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      row(input.reader.rows, 'symmetric').qwenNoDate = 0.95;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      row(input.reader.rows, 'symmetric').glmNoDate = 0.9;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      row(input.reader.rows, 'symmetric').qwenNoDate = 0.9;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      row(input.reader.rows, 'symmetric').glmNoDate = 0.68;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.policyPairs = 43;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.currentInversions = 12;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.contaminationInversions = 3;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.restrictedPairs = 25;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.restrictedCurrent = 2;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.restrictedContamination = 1;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.reader.census.currentInversions = 14;
      input.reader.census.policyPairs = 42;
      input.reader.census.restrictedPairs = 24;
      input.reader.census.restrictedCurrent = 15;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.replay.episodes[0]!.qwenCorrectSymmetric = false;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.replay.episodes[0]!.glmCorrectSymmetric = false;
    }, 'controlledPairProvesCurrentMetricInsufficient');
    flips((input) => {
      input.replay.episodes[0]!.storeAllContaminated = false;
    }, 'controlledPairProvesCurrentMetricInsufficient');
  });

  it('flips datesCloseTheGap and presentationOrderMatters', () => {
    flips((input) => {
      input.reader.closedBook.qwenNoDate = 0.1;
    }, 'datesCloseTheGap');
    flips((input) => {
      input.reader.closedBook.glmNoDate = 0.2;
    }, 'datesCloseTheGap');
    flips((input) => {
      row(input.reader.rows, 'cosineRerank').qwenDated = 0.9;
    }, 'datesCloseTheGap');
    flips((input) => {
      row(input.reader.rows, 'readPath').qwenDated = 0.95;
    }, 'datesCloseTheGap');
    flips((input) => {
      row(input.reader.rows, 'symmetric').glmDated = 0.99;
    }, 'datesCloseTheGap');
    flips((input) => {
      row(input.reader.rows, 'symmetric').qwenDated = 0.95;
    }, 'datesCloseTheGap');
    flips((input) => {
      input.reader.presentation.beforePp = -20;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.presentation.afterPp = 10;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.presentation.beforePp = 1;
      input.reader.presentation.afterPp = -1;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.presentation.retentionChangedAnswers = 1;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.ceiling = 0.99;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.rangeMin = 0.3;
    }, 'presentationOrderMatters');
    flips((input) => {
      input.reader.rangeMax = 0.99;
    }, 'presentationOrderMatters');
    flips((input) => {
      row(input.reader.rows, 'readPath').qwenNoDate = 0.4;
    }, 'presentationOrderMatters');
    flips((input) => {
      row(input.reader.rows, 'oracle').qwenNoDate = 0.95;
      row(input.reader.rows, 'oracle').qwenDated = 0.95;
    }, 'presentationOrderMatters');
  });

  it('flips deployedSystemsHeterogeneous', () => {
    flips((input) => {
      systemRow(input.systems.anchored, 'graphitiReturned').curById = 0.4;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'graphitiValidFirst').curById = 0.8;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'graphitiReturned').contaminationAt5 = 0.8;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'graphitiValidFirst').reader = 0.6;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'mem0_0_1_118').curById = 0.9;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'eraseGlm').curByText = 0.9;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchorFree, 'eraseGlm').curByText = 0.8;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchorFree, 'graphitiValidFirst').curByText = 0.7;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchorFree, 'symmetric').curByText = 0.95;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchorFree, 'mem0_2_0_11').curByText = 0.25;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.deployedSystems = 5;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.mem0MismatchedPct = 60;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.attributionOverestimatePp = 33;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.graphitiSupersessions = 150;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.graphitiSupersessionTotal = 180;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.langMemUpdates = 400;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.langMemSlots = 300;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.eraseDeletes = 100;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.eraseRewrites = 50;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.eraseKeeps = 1000;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.eraseMissingVersionPct = 10;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.oldestPolicy = 0.3;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.storeAllOldest = 0.4;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.probesPassed = 3;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      input.systems.facts.probesTotal = 7;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'graphitiReturned').curById = 0.5;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'cosine').curById = 0.3;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'eraseGlm').contaminationAt5 = 0.2;
    }, 'deployedSystemsHeterogeneous');
    flips((input) => {
      systemRow(input.systems.anchored, 'eraseGlm').reader = 0.9;
    }, 'deployedSystemsHeterogeneous');
  });

  it('flips eachFixReadsOneSignal', () => {
    flips((input) => {
      row(input.signalCorruption.rows, 'cosineRerank').values[1] = 0.6;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'gazetteer').values[2] = 0.6;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'threshold').values[1] = 0.7;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'threshold').values[2] = 0.5;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'ifNewerGazetteer').values[1] = 0.6;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'cosineRerank').values[3] = 0.4;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'cosineRecency').values[3] = 0.6;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'cosineRerank').values[0] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'cosineRerank').values[2] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'threshold').values[0] = 0.8;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'threshold').values[3] = 0.5;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'ifNewerGazetteer').values[2] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'readPath').values[0] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'readPath').values[2] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'symmetric').values[1] = 0.9;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      row(input.signalCorruption.rows, 'symmetric').values[2] = 0.4;
    }, 'eachFixReadsOneSignal');
    flips((input) => {
      input.signalCorruption.regimes[1] = 'other';
    }, 'eachFixReadsOneSignal');
  });

  it('flips lateStaleBreaksOverwrite, versionCountHeterogeneous and inventoryScalingHolds', () => {
    flips((input) => {
      row(input.lateReports.rows, 'gazetteer').values[3] = 0.6;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      row(input.lateReports.rows, 'gazetteer').values[1] = 0.9;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      row(input.lateReports.rows, 'ifNewerGazetteer').values[3] = 0.9;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      row(input.lateReports.rows, 'oracle').values[3] = 0.6;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      row(input.lateReports.rows, 'cosineRerank').values[3] = 0.9;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      input.lateReports.levels[1] = 0.2;
    }, 'lateStaleBreaksOverwrite');
    flips((input) => {
      row(input.versionCount.rows, 'cosineRerank').threePlusVersions = 0.6;
    }, 'versionCountHeterogeneous');
    flips((input) => {
      row(input.versionCount.rows, 'gazetteer').twoVersions = 0.9;
    }, 'versionCountHeterogeneous');
    flips((input) => {
      row(input.versionCount.rows, 'reconsolidation').threePlusVersions = 0.6;
    }, 'versionCountHeterogeneous');
    flips((input) => {
      input.versionCount.counts.twoVersions = 422;
    }, 'versionCountHeterogeneous');
    flips((input) => {
      row(input.versionCount.rows, 'oracle').twoVersions = 0.95;
    }, 'versionCountHeterogeneous');
    flips((input) => {
      input.inventoryScale.fuzzyDeficitMax = 15;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.symmetricDeficitMax = 12;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.advantageMinPp = 7;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.advantageMaxPp = 13.5;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.symmetrizationFuzzyPp = 8;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.symmetrizationAliasPp = 8;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.resolverAfterSymmetryPp = 6;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.realCorpusFuzzyDeficit = 20;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.exactDeficit = 60;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.embeddingDeficit = 30;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.openWorldFuzzy = 0.6;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.openWorldDeficit = 10;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.openWorldWriteDeficit = 20;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.scaleOracleLeadPp = 8;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.naturalAliasAdvantageMin = 1;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.naturalAliasAdvantageMax = 4;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.fuzzyDeficitMax = 11.3;
    }, 'inventoryScalingHolds');
    flips((input) => {
      input.inventoryScale.symmetricDeficitMax = 5;
    }, 'inventoryScalingHolds');
  });

  it('flips replayControlledPairHolds on contamination, gaps and replay size', () => {
    flips((input) => {
      input.thresholds.expectedReplayEpisodes = 11;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[0]!.storeAllContaminated = false;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[0]!.qwenCorrectStoreAll = true;
      input.replay.episodes[5]!.qwenCorrectStoreAll = true;
      input.replay.episodes[0]!.qwenCorrectSymmetric = true;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[0]!.qwenCorrectSymmetric = false;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[3]!.glmCorrectStoreAll = false;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[0]!.glmCorrectSymmetric = false;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.replay.episodes[0]!.symmetricRankOne = 'stale';
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.thresholds.minQwenGapPp = 70;
    }, 'replayControlledPairHolds');
    flips((input) => {
      input.thresholds.minGlmGapPp = 35;
    }, 'replayControlledPairHolds');
  });
});

describe('R361 stale-retrieval gate — record checking', () => {
  it('accepts a rebuilt record and refuses schema or byte drift', () => {
    const record = build();
    expect(() => checkStaleRetrievalGate(record, fixture)).not.toThrow();
    expect(() =>
      checkStaleRetrievalGate(null as unknown as StaleRetrievalRecord, fixture),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkStaleRetrievalGate('x' as unknown as StaleRetrievalRecord, fixture),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkStaleRetrievalGate({ ...record, schema: 'other' } as unknown as StaleRetrievalRecord, fixture),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkStaleRetrievalGate(
        { ...record, metric: 'drifted' } as unknown as StaleRetrievalRecord,
        fixture,
      ),
    ).toThrow(/does not recompute/);
  });

  it('pins the source ledger, fixture digest and paper metadata', () => {
    const ledgerText = readFileSync(SOURCES);
    const ledger = JSON.parse(ledgerText.toString('utf8')) as {
      paper: { arxiv: string; title: string; authors: string[]; submitted: string };
      findings: { dataset: { changedFacts: number } };
    };
    expect(ledger.paper.arxiv).toBe('arXiv:2611.19752v1');
    expect(ledger.paper.title).toContain('StaleBench');
    expect(ledger.paper.authors).toEqual(['S M Mahbub Murshed']);
    expect(ledger.paper.submitted).toBe('2026-11-15');
    expect(ledger.findings.dataset.changedFacts).toBe(892);
    const digest = sha256Hex(ledgerText);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(fixture.reference.ledger.sha256).toBe(digest);
    expect(fixture.reference.paper).toBe('arXiv:2611.19752v1');
    expect(fixture.reference.reported.changedFacts).toBe(892);
    expect(fixture.reference.reported.controlledPairQwenGapPp).toBe(65.6);
    expect(fixture.reference.reported.controlledPairGlmGapPp).toBe(29.5);
    const fixtureDigest = sha256Hex(readFileSync(FIXTURE));
    const record = build();
    expect(record.source.sha256).toBe(fixture.source.sha256);
    expect(record.source.path).toBe('eval/fixtures/stale-retrieval-gate.json');
    const committed = JSON.parse(
      readFileSync(resolve(here, '../../../../../eval/results/poc-stale-retrieval-gate-r361.json'), 'utf8'),
    ) as { source: { sha256: string } };
    expect(committed.source.sha256).toBe(fixtureDigest);
  });
});

describe('R361 stale-retrieval gate — input validation', () => {
  it('refuses malformed top-level, source, reference and reported fields', () => {
    expect(() => buildStaleRetrievalGate(null as unknown as StaleRetrievalInput)).toThrow(/object/);
    expect(() =>
      buildStaleRetrievalGate([] as unknown as StaleRetrievalInput),
    ).toThrow(/object/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).schema = 'other';
    }, /schema must be/);
    rejects((input) => {
      input.metric = '';
    }, /metric/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).source = 'x';
    }, /source/);
    rejects((input) => {
      input.source.path = '';
    }, /source.path/);
    rejects((input) => {
      (input.source as unknown as Record<string, unknown>).sha256 = 7;
    }, /source.sha256/);
    rejects((input) => {
      input.source.sha256 = 'abc';
    }, /source.sha256/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).reference = null;
    }, /reference/);
    rejects((input) => {
      input.reference.paper = '';
    }, /reference.paper/);
    rejects((input) => {
      input.reference.note = '';
    }, /reference.note/);
    rejects((input) => {
      (input.reference as unknown as Record<string, unknown>).ledger = null;
    }, /reference.ledger/);
    rejects((input) => {
      input.reference.ledger.path = '';
    }, /reference.ledger.path/);
    rejects((input) => {
      (input.reference.ledger as unknown as Record<string, unknown>).sha256 = 'x';
    }, /reference.ledger.sha256/);
    rejects((input) => {
      (input.reference as unknown as Record<string, unknown>).reported = null;
    }, /reference.reported/);
    rejects((input) => {
      input.reference.reported.changedFacts = 0;
    }, /changedFacts/);
    rejects((input) => {
      input.reference.reported.controlledPairQwenGapPp = -1;
    }, /controlledPairQwenGapPp/);
    rejects((input) => {
      input.reference.reported.controlledPairGlmGapPp = Infinity;
    }, /controlledPairGlmGapPp/);
    rejects((input) => {
      input.reference.reported.headline = '';
    }, /headline/);
  });

  it('refuses malformed thresholds', () => {
    rejects((input) => {
      delete (input.thresholds as unknown as Record<string, unknown>).rateTolerance;
    }, /missing/);
    rejects((input) => {
      input.thresholds.rateTolerance = -1;
    }, /non-negative/);
    rejects((input) => {
      input.thresholds.minStoreAllContamination = 1.5;
    }, /rate/);
    rejects((input) => {
      input.thresholds.maxRetentionContamination = -0.1;
    }, /rate/);
    rejects((input) => {
      input.thresholds.expectedReplayEpisodes = 0;
    }, /positive integer/);
  });

  it('refuses malformed dataset fields', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).dataset = null;
    }, /dataset/);
    rejects((input) => {
      input.dataset.relations = 0;
    }, /positive integer/);
    rejects((input) => {
      input.dataset.meanVersions = -1;
    }, /non-negative/);
    rejects((input) => {
      input.dataset.subjectsWithAliasPct = 101;
    }, /percentage/);
    rejects((input) => {
      input.dataset.aliasCollisionPct = -1;
    }, /percentage/);
  });

  it('refuses malformed anchored and anchor-free rows', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).anchored = 'x';
    }, /anchored/);
    rejects((input) => {
      (input.anchored as unknown as Record<string, unknown>).rows = null;
    }, /non-empty array/);
    rejects((input) => {
      input.anchored.rows = [];
    }, /non-empty array/);
    rejects((input) => {
      (input.anchored.rows as unknown as unknown[])[0] = 'x';
    }, /anchored row/);
    rejects((input) => {
      (input.anchored.rows[0] as unknown as Record<string, unknown>).policy = '';
    }, /anchored.policy/);
    rejects((input) => {
      (input.anchored.rows[0] as unknown as Record<string, unknown>).policy = 'nope';
    }, /unknown policy/);
    rejects((input) => {
      input.anchored.rows[1]!.policy = input.anchored.rows[0]!.policy;
    }, /duplicate/);
    rejects((input) => {
      input.anchored.rows.pop();
    }, /missing policy/);
    rejects((input) => {
      input.anchored.rows[0]!.currentAt1 = 'x' as unknown as number;
    }, /rate/);
    rejects((input) => {
      input.anchored.rows[0]!.currentAt1 = Infinity;
    }, /rate/);
    rejects((input) => {
      input.anchored.rows[0]!.currentAt1 = -0.1;
    }, /rate/);
    rejects((input) => {
      input.anchored.rows[0]!.currentAt1 = 1.1;
    }, /rate/);
    rejects((input) => {
      input.anchored.rows[0]!.slots = 0;
    }, /positive integer/);
    rejects((input) => {
      input.anchorFree.rows[0]!.currentByAlias = 'x' as unknown as number[];
    }, /array of length/);
    rejects((input) => {
      input.anchorFree.rows[0]!.currentByAlias = [0.4, 0.3, 0.2, 0.1];
    }, /array of length/);
    rejects((input) => {
      input.anchorFree.rows[0]!.currentByAlias[0] = 2;
    }, /rate/);
    rejects((input) => {
      input.anchorFree.rows[0]!.slots = 0;
    }, /positive integer/);
  });

  it('refuses malformed reader rows and facts', () => {
    rejects((input) => {
      input.reader.rows[0]!.qwenNoDate = 2;
    }, /rate/);
    rejects((input) => {
      (input.reader as unknown as Record<string, unknown>).closedBook = null;
    }, /closedBook/);
    rejects((input) => {
      input.reader.closedBook.qwenNoDate = 2;
    }, /rate/);
    rejects((input) => {
      input.reader.census.policyPairs = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.reader.presentation.beforePp = 'x' as unknown as number;
    }, /finite number/);
    rejects((input) => {
      input.reader.presentation.afterPp = Infinity;
    }, /finite number/);
    rejects((input) => {
      input.reader.presentation.retentionChangedAnswers = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.reader.ceiling = 2;
    }, /rate/);
    rejects((input) => {
      input.reader.rangeMin = -1;
    }, /rate/);
    rejects((input) => {
      input.reader.rangeMax = 'x' as unknown as number;
    }, /rate/);
  });

  it('refuses malformed system rows and facts', () => {
    rejects((input) => {
      (input.systems as unknown as Record<string, unknown>).sampleFacts = 0;
    }, /positive integer/);
    rejects((input) => {
      input.systems.anchored[0]!.curById = 2;
    }, /rate/);
    rejects((input) => {
      input.systems.anchorFree[0]!.curByText = -1;
    }, /rate/);
    rejects((input) => {
      (input.systems as unknown as Record<string, unknown>).facts = null;
    }, /facts/);
    rejects((input) => {
      input.systems.facts.deployedSystems = 0;
    }, /positive integer/);
    rejects((input) => {
      input.systems.facts.mem0MismatchedPct = 101;
    }, /percentage/);
    rejects((input) => {
      input.systems.facts.attributionOverestimatePp = -1;
    }, /non-negative/);
    rejects((input) => {
      input.systems.facts.graphitiSupersessions = 0;
    }, /positive integer/);
    rejects((input) => {
      input.systems.facts.eraseDeletes = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.systems.facts.oldestPolicy = 2;
    }, /rate/);
    rejects((input) => {
      input.systems.facts.probesTotal = 0;
    }, /positive integer/);
  });

  it('refuses malformed version, late, signal, inventory and replay sections', () => {
    rejects((input) => {
      (input.versionCount as unknown as Record<string, unknown>).counts = null;
    }, /counts/);
    rejects((input) => {
      input.versionCount.counts.twoVersions = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.versionCount.rows[0]!.twoVersions = 2;
    }, /rate/);
    rejects((input) => {
      input.lateReports.levels = [0, 0.1] as unknown as number[];
    }, /array of length/);
    rejects((input) => {
      input.lateReports.levels[0] = 2;
    }, /rate/);
    rejects((input) => {
      input.lateReports.rows[0]!.values = [0.1, 0.2];
    }, /array of length/);
    rejects((input) => {
      input.signalCorruption.regimes = ['clean'];
    }, /array of length/);
    rejects((input) => {
      input.signalCorruption.regimes[0] = '';
    }, /non-empty string/);
    rejects((input) => {
      input.signalCorruption.rows[0]!.values = [0.1];
    }, /array of length/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).inventoryScale = null;
    }, /inventoryScale/);
    rejects((input) => {
      input.inventoryScale.fuzzyDeficitMin = -1;
    }, /non-negative/);
    rejects((input) => {
      input.inventoryScale.symmetricDeficitMin = 'x' as unknown as number;
    }, /finite number/);
    rejects((input) => {
      input.inventoryScale.openWorldFuzzy = 2;
    }, /rate/);
    rejects((input) => {
      input.inventoryScale.naturalAliasAdvantageMin = -1;
    }, /non-negative integer/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).replay = null;
    }, /replay/);
    rejects((input) => {
      (input.replay as unknown as Record<string, unknown>).episodes = 'x';
    }, /non-empty array/);
    rejects((input) => {
      input.replay.episodes = [];
    }, /non-empty array/);
    rejects((input) => {
      (input.replay.episodes as unknown as unknown[])[0] = 'x';
    }, /replay episode/);
    rejects((input) => {
      input.replay.episodes[0]!.id = '';
    }, /id/);
    rejects((input) => {
      input.replay.episodes[1]!.id = input.replay.episodes[0]!.id;
    }, /duplicate/);
    rejects((input) => {
      (input.replay.episodes[0] as unknown as Record<string, unknown>).storeAllRankOne = 7;
    }, /storeAllRankOne/);
    rejects((input) => {
      input.replay.episodes[0]!.storeAllRankOne = 'other' as unknown as 'current';
    }, /storeAllRankOne/);
    rejects((input) => {
      input.replay.episodes[0]!.symmetricRankOne = 'other' as unknown as 'current';
    }, /symmetricRankOne/);
    rejects((input) => {
      (input.replay.episodes[0] as unknown as Record<string, unknown>).qwenCorrectStoreAll = 1;
    }, /boolean/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).notes = 'x';
    }, /array/);
    rejects((input) => {
      input.notes[0] = '';
    }, /non-empty string/);
  });

  it('refuses a fixture whose notes leak a downstream domain word', () => {
    rejects((input) => {
      input.notes.push('this mentions nl2sql');
    }, /leaks domain word/);
  });

  it('accepts the untouched fixture through validateStaleRetrievalInput', () => {
    expect(() => validateStaleRetrievalInput(fixture)).not.toThrow();
  });
});

/**
 * Tests for the R368 derived memory maintenance gate (arXiv 2612.03740v1).
 *
 * Every published DRM-bench count, average column, DUNE gain claim, strongest-baseline lead,
 * propagation accuracy, old-answer residual, ablation delta, sensitivity point, cost ratio and
 * 12-episode graph-propagation error is exercised directly; each of the 22 verdicts is flipped
 * alone and malformed inputs are refused branch by branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA,
  DERIVED_MEMORY_MAINTENANCE_GATE_METRIC,
  MD_COMPOSITION_IDS,
  MD_PRIMARY_IDS,
  MD_PROPAGATION_IDS,
  MD_BELIEF_IDS,
  MD_EXTERNAL_IDS,
  MD_ABLATION_IDS,
  MD_TWO_ROUND_IDS,
  MD_REPLAY_POLICY_IDS,
  MD_REPLAY_EPISODE_IDS,
  MD_REPLAY_ABLATION_POLICY_IDS,
  MD_PRIMARY_METRIC_KEYS,
  MD_PROPAGATION_METRIC_KEYS,
  MD_REPORTED_KEYS,
  MD_VERDICT_LINES,
  mdRound1,
  mdRound2,
  mdRound3,
  mdRound4,
  mdSha256Hex,
  mdPercentOf,
  mdAbsClose,
  mdSum,
  mdMean,
  mdMin,
  mdMax,
  validateDerivedMemoryMaintenanceInput,
  buildDerivedMemoryMaintenanceGate,
  checkDerivedMemoryMaintenanceGate,
  derivedMemoryMaintenanceGateLines,
  type MdInput,
  type MdRecord,
} from '../derived-memory-maintenance-gate.js';

const FIXTURE = resolve(
  __dirname,
  '../../../../../eval/fixtures/derived-memory-maintenance-gate.json',
);
const SOURCES = resolve(
  __dirname,
  '../../../../../eval/results/history/derived-memory-maintenance-sources-r368.json',
);
const RECORD = resolve(
  __dirname,
  '../../../../../eval/results/poc-derived-memory-maintenance-gate-r368.json',
);
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as MdInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<MdInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<MdInput>;
}

function build(mutate: (input: DeepMutable<MdInput>) => void = () => {}): MdRecord {
  const copy = clone();
  mutate(copy);
  return buildDerivedMemoryMaintenanceGate(copy as unknown as MdInput);
}

function pinnedInput(): MdInput {
  const copy = clone() as unknown as MdInput;
  return { ...copy, source: { ...copy.source, sha256: fixtureSha } };
}

function rejects(mutate: (input: any) => void): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildDerivedMemoryMaintenanceGate(copy)).toThrow(RangeError);
}

function flipsAlone(mutate: (input: DeepMutable<MdInput>) => void, key: keyof MdRecord['verdict']): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof MdRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other]).toBe(true);
  }
}

const EXPECTED_LINES = [
  'metric: memory-derived-update@source-vs-derived/1',
  'dataset: scenarios=3200 qa=6400 se=2400 ep=400 tool=400 hops=3/3/2',
  'audit: nodes=56.16 edges=37.38 annot=40/2/50 taxonomy=12x200/5-5-22-7/20',
  'protocol: generator=Qwen-Flash judge=GLM-5.3 topK=10 params=1/1/1/0.8/12/8 iter=200 tol=0.00001',
  'integrity: batch=20 writebacks=40+40 added=80 skipped=0 failed=0',
  'primary: rows=9 avgResidual=0.033 gaps=9.6/14.8/22.2/22.5 lead=2/0.3/12.2/4.8',
  'derived: duneBest=73.6 lagCount=7 duneGap=11.2 powerOverage=0.8 marginMin=4.8',
  'propagation: rows=9 avgResidual=0.033 duneProp=69.7 duneOld=2.4 seBest=80.1 toolOldMax=0',
  'belief: methods=9 dune=56.77 bestBase=37.04 lead=19.73 min=29.53',
  'external: memeCascade=8.54/5 memeDeletion=44/27 mabSF=34/54',
  'ablation: derivedDrop=9 sourceDrop=1.5 f1Rise=2.6/3.2 twoRound=61.5/74/81.5',
  'sensitivity: default=85/79/69/81.2 plateauMin=77 lambda4=74',
  'cost: tokens=11833.62/3632.98 inRatio=3.16 outRatio=6.32 latency=17.912/10.667 trunc=12/200',
  'replay: episodes=12 policies=6 fullErrors=0 ablation=6-10 signatures=6',
  'dataset composition reconciles: true',
  'annotation audit reconciles: true',
  'scenario taxonomy balanced: true',
  'protocol configuration pinned: true',
  'writeback integrity holds: true',
  'main table averages reconcile: true',
  'DUNE gap claims hold: true',
  'DUNE leads strongest baseline: true',
  'DUNE leads every derived column: true',
  'derived lags source mostly: true',
  'propagation averages reconcile: true',
  'propagation ordering holds: true',
  'tool residual zero yet derived low: true',
  'belief judge gap wide: true',
  'external benchmarks mixed: true',
  'component ablation separates derived from F1: true',
  'two-round ablation reconciles: true',
  'sensitivity peaks at default: true',
  'cost profile quantified: true',
  'replay retrieval-only fails on updates: true',
  'replay writeback without propagation persists old: true',
  'replay graph edges and full propagation clean: true',
  'replication verified: true',
];

describe('R368 — constants, ids and arithmetic helpers', () => {
  it('pins the schema, metric and id tables', () => {
    expect(DERIVED_MEMORY_MAINTENANCE_GATE_SCHEMA).toBe(
      'microglia.derived-memory-maintenance-gate/1',
    );
    expect(DERIVED_MEMORY_MAINTENANCE_GATE_METRIC).toBe(
      'memory-derived-update@source-vs-derived/1',
    );
    expect(MD_COMPOSITION_IDS).toEqual(['se', 'ep', 'tool']);
    expect(MD_PRIMARY_IDS).toHaveLength(9);
    expect(MD_PRIMARY_IDS[8]).toBe('dune');
    expect(MD_PROPAGATION_IDS).toBe(MD_PRIMARY_IDS);
    expect(MD_BELIEF_IDS).toEqual([
      'dune', 'mem0', 'hashRag', 'denseRag', 'bm25Rag', 'aMem', 'langmem', 'lightmem', 'powerContext',
    ]);
    expect(MD_EXTERNAL_IDS).toEqual(['memeCascade', 'memeDeletion', 'memoryAgentBenchSF']);
    expect(MD_ABLATION_IDS).toEqual(['dune', 'withoutDependsOn', 'withoutPropagation']);
    expect(MD_TWO_ROUND_IDS).toEqual(['singleActivity', 'simpleInvalidation', 'fullDune']);
    expect(MD_REPLAY_POLICY_IDS).toEqual([
      'retrieveOnly', 'writeBackNoPropagation', 'singleActivity',
      'simpleInvalidation', 'noDerivedEdge', 'fullPropagation',
    ]);
    expect(MD_REPLAY_ABLATION_POLICY_IDS).toEqual([
      'writeBackNoPropagation', 'singleActivity', 'simpleInvalidation', 'noDerivedEdge',
    ]);
    expect(MD_REPLAY_EPISODE_IDS).toHaveLength(12);
    expect(MD_REPLAY_EPISODE_IDS[11]).toBe('ep12');
    expect(MD_PRIMARY_METRIC_KEYS).toHaveLength(16);
    expect(MD_PROPAGATION_METRIC_KEYS).toHaveLength(8);
    expect(MD_REPORTED_KEYS).toHaveLength(27);
    expect(MD_VERDICT_LINES).toHaveLength(22);
  });

  it('rounds, hashes and aggregates deterministically', () => {
    expect(mdRound1(14.75)).toBe(14.8);
    expect(mdRound1(9.649)).toBe(9.6);
    expect(mdRound2(56.155)).toBe(56.16);
    expect(mdRound2(19.725)).toBe(19.73);
    expect(mdRound3(0.0333333)).toBe(0.033);
    expect(mdRound4(0.12345)).toBe(0.1235);
    expect(mdRound4(0.12344)).toBe(0.1234);
    expect(mdSha256Hex(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(mdPercentOf(16, 24)).toBe(66.7);
    expect(mdPercentOf(13, 18)).toBe(72.2);
    expect(mdAbsClose(1.005, 1, 0.01)).toBe(true);
    expect(mdAbsClose(1.02, 1, 0.01)).toBe(false);
    expect(mdSum([1, 2, 3])).toBe(6);
    expect(mdMean([2, 4, 6])).toBe(4);
    expect(mdMin([3, 1, 2])).toBe(1);
    expect(mdMin([1, 1])).toBe(1);
    expect(mdMax([3, 1, 2])).toBe(3);
    expect(mdMax([3, 3])).toBe(3);
  });
});

describe('R368 — fixture digest, full reading and lines', () => {
  it('pins the fixture, ledger and paper reference', () => {
    expect(fixtureSha).toBe(
      '7b2a2db103ba2c5f97bec3ec5220a5619fd7ac386e4d643df4fc42278c4af55f',
    );
    expect(ledgerSha).toBe(
      '710bf147447a23c20d2f9479a67c4cbe19687a5ec6fd15451fac0af41008dddc',
    );
    expect(ledgerText).toContain('"round": "R368"');
    expect(fixture.reference.paper.arxiv).toBe('arXiv:2612.03740v1');
    expect(fixture.reference.paper.submitted).toBe('2026-12-02');
    expect(fixture.reference.paper.authors).toContain('Kexin Ma');
    expect(fixture.reference.paper.title).toBe(
      'DUNE: Keeping Derived Memories Consistent with Changing Facts',
    );
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(build().source.sha256).toBe('0'.repeat(64));
    expect(() => validateDerivedMemoryMaintenanceInput(clone())).not.toThrow();
  });

  it('recomputes every reading section and all 22 verdicts', () => {
    const record = build();
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations).toHaveLength(5);
    expect(record.notes).toEqual(fixture.notes);
    expect(Object.keys(record.verdict)).toHaveLength(23);
    expect(Object.values(record.verdict).every(Boolean)).toBe(true);

    expect(record.reading.dataset).toEqual({
      scenarios: 3200,
      qaPairs: 6400,
      seScenarios: 2400,
      epScenarios: 400,
      toolScenarios: 400,
      seQaPerRound: 4800,
      epQaPerRound: 800,
      toolQaPerRound: 800,
      seHop: 3,
      epHop: 3,
      toolHop: 2,
      seUniquePct: 93,
      seDupPct: 24.69,
      epUniquePct: 99.75,
      epDupPct: 0.8,
      toolUniquePct: 97.25,
      toolDupPct: 5.67,
      nodeMeanF1: 56.16,
      edgeMeanF1: 37.38,
      maxAuditResidualPp: 0,
      annotatedScenarios: 40,
      annotators: 2,
      spotCheckInstances: 50,
      seCategories: 12,
      sePerCategory: 200,
      seCategoryProduct: 2400,
      epSourceClasses: 5,
      epDownstreamClasses: 5,
      epActivities: 22,
      epEvidenceFamilies: 7,
      taxonomyEpScenarios: 400,
      toolCategories: 20,
      taxonomyToolScenarios: 400,
      toolPerCategory: 20,
      multiUpdateSharePct: 30.67,
      uncertaintyAwareSharePct: 18,
    });

    expect(record.reading.protocol).toEqual({
      configOk: true,
      integrityOk: true,
      configFields: 22,
      integrityFields: 8,
      answerModel: 'Qwen-Flash',
      judgeModel: 'GLM-5.3',
      topK: 10,
      lambdaV: 1,
      lambdaC: 1,
      wSupport: 1,
      wContradict: 0.8,
      wDepend: 12,
      wSupersede: 8,
      maxIterations: 200,
      tolerance: 0.00001,
      batchScenarios: 20,
      writebacksPerMode: 40,
      writebackModes: 2,
      writebackAdded: 80,
      writebackSkipped: 0,
      writebackFailed: 0,
    });

    expect(record.reading.primary).toEqual({
      rows: 9,
      maxAverageResidual: 0.033,
      duneF1: 52,
      duneJ: 69.2,
      duneSource: 84.8,
      duneDerived: 73.6,
      f1Gap: 9.6,
      judgeGap: 14.8,
      sourceGap: 22.2,
      derivedGap: 22.5,
      maxGainResidualPp: 0,
      f1Lead: 2,
      sourceLead: 0.3,
      derivedLead: 12.2,
      toolDerivedLead: 4.8,
      maxLeadResidualPp: 0,
      derivedBestColumns: 4,
      derivedMarginMin: 4.8,
      derivedBelowSourceCount: 7,
      duneSourceDerivedGap: 11.2,
      powerMemOverage: 0.8,
      maxLagResidualPp: 0,
    });

    expect(record.reading.propagation).toEqual({
      rows: 9,
      maxAverageResidual: 0.033,
      duneProp: 69.7,
      duneOld: 2.4,
      seBestProp: 80.1,
      duneEpProp: 87.2,
      duneToolProp: 68.1,
      toolOldResidualMax: 0,
      toolZeroResidualMethods: 9,
      toolDerivedMax: 65.3,
      epDerivedMax: 89.3,
      toolBelowEp: true,
      maxOrderResidual: 0,
      maxToolResidualPp: 0,
    });

    expect(record.reading.belief).toEqual({
      methods: 9,
      dunePct: 56.77,
      bestBaselinePct: 37.04,
      leadPp: 19.73,
      minPct: 29.53,
      maxResidualPp: 0,
    });

    expect(record.reading.external).toEqual({
      cases: 3,
      cascadeDune: 8.54,
      cascadeBaseline: 5,
      cascadeGainPp: 3.54,
      deletionDune: 44,
      deletionBaseline: 27,
      deletionGainPp: 17,
      sfDune: 34,
      sfBaseline: 54,
      sfLossPp: 20,
      outcomesOk: true,
      maxResidualPp: 0,
    });

    expect(record.reading.ablation).toEqual({
      variants: 3,
      derivedDrop: 9,
      sourceDrop: 1.5,
      f1RiseMin: 2.6,
      f1RiseMax: 3.2,
      judgeDrop: 5.3,
      jointDropMin: 6.5,
      jointDropMax: 7,
      propDropMin: 7.1,
      propDropMax: 7.7,
      maxResidual: 0,
    });

    expect(record.reading.twoRound).toEqual({
      variants: 3,
      singleSource: 61.5,
      singleDerived: 45.5,
      singleOverall: 53.5,
      simpleSource: 74,
      simpleDerived: 50.5,
      simpleOverall: 62.25,
      fullSource: 81.5,
      fullDerived: 51,
      fullOverall: 66.25,
      invalidationDerivedGap: 0.5,
      invalidationSourceGap: 7.5,
      singleDerivedGap: 5.5,
      singleSourceGap: 20,
      maxResidual: 0,
    });

    expect(record.reading.sensitivity).toEqual({
      points: 5,
      defaultConsistent: true,
      defaultSource: 85,
      defaultDerived: 79,
      defaultJoint: 69,
      defaultProp: 81.2,
      peakDerived: 79,
      peakProp: 81.2,
      supersedeLowDerived: 72,
      supersedeHighDerived: 78,
      priorFourDerived: 74,
      plateauMinDerived: 77,
      maxResidual: 0,
    });

    expect(record.reading.cost).toEqual({
      scenarios: 50,
      responsesChecked: 200,
      calls: 4,
      callsAligned: true,
      duneTotalTokens: 11833.62,
      bm25TotalTokens: 3632.98,
      inputRatio: 3.16,
      outputRatio: 6.32,
      totalRatio: 3.26,
      httpRatio: 1.68,
      rssDiffMiB: 977.64,
      duneHttpSeconds: 17.912,
      bm25HttpSeconds: 10.667,
      duneTruncations: 12,
      maxTokenResidual: 0,
    });

    expect(record.reading.replay).toEqual({
      episodes: 12,
      policies: 6,
      errors: {
        retrieveOnly: 11,
        writeBackNoPropagation: 6,
        singleActivity: 6,
        simpleInvalidation: 6,
        noDerivedEdge: 10,
        fullPropagation: 0,
      },
      signatures: {
        retrieveOnly: 'ep01,ep02,ep03,ep04,ep05,ep06,ep07,ep08,ep09,ep10,ep12',
        writeBackNoPropagation: 'ep01,ep02,ep03,ep04,ep05,ep06',
        singleActivity: 'ep01,ep02,ep05,ep07,ep09,ep12',
        simpleInvalidation: 'ep01,ep03,ep04,ep06,ep08,ep10',
        noDerivedEdge: 'ep01,ep02,ep03,ep04,ep05,ep06,ep07,ep08,ep09,ep10',
        fullPropagation: '',
      },
      ablationMin: 6,
      ablationMax: 10,
      fullErrors: 0,
      uniqueSignatures: 6,
      retrieveOnlyMatchesUpdates: true,
      writeBackErrorsCoverWrites: true,
    });
  });

  it('prints the exact committed 37 lines', () => {
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as MdRecord;
    expect(derivedMemoryMaintenanceGateLines(committed)).toEqual(EXPECTED_LINES);
    expect(committed.source.sha256).toBe(fixtureSha);
    expect(committed.dimensions.map((entry) => entry.name)).toEqual([
      'arithmetic-recompute',
      'published-tables',
      'fixture-digest',
      'microglia-workload',
    ]);
    expect(committed.dimensions.map((entry) => entry.status)).toEqual([
      'comparable', 'not-comparable', 'comparable', 'not-comparable',
    ]);
  });

  it('prints false and FALSIFIED when one verdict fails', () => {
    const broken = build((input) => {
      input.thresholds.expectedDuneProp = 70;
    });
    expect(broken.verdict.propagationOrderingHolds).toBe(false);
    const lines = derivedMemoryMaintenanceGateLines(broken);
    expect(lines).toContain('propagation ordering holds: false');
    expect(lines[lines.length - 1]).toBe('replication verified: FALSIFIED');
  });

  it('accepts the committed record and refuses wrong schema or drift', () => {
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as MdRecord;
    expect(checkDerivedMemoryMaintenanceGate(committed, pinnedInput())).toEqual(committed);
    const wrongSchema = { ...committed, schema: 'x' };
    expect(() => checkDerivedMemoryMaintenanceGate(wrongSchema, pinnedInput())).toThrow(
      /record schema mismatch/,
    );
    const drifted = JSON.parse(JSON.stringify(committed)) as Record<string, any>;
    drifted.verdict.propagationOrderingHolds = false;
    expect(() => checkDerivedMemoryMaintenanceGate(drifted, pinnedInput())).toThrow(
      /record drifted from the fixture recompute/,
    );
    expect(() => checkDerivedMemoryMaintenanceGate(null, pinnedInput())).toThrow(RangeError);
  });
});

describe('R368 — each of the 22 verdicts flips alone', () => {
  it('flips one verdict without moving the other twenty-one', () => {
    flipsAlone((input) => { input.dataset.composition[0]!.uniquePct = 92; }, 'datasetCompositionReconciles');
    flipsAlone((input) => { input.dataset.audit.nodes.mean = 57; }, 'annotationAuditReconciles');
    flipsAlone((input) => { input.dataset.taxonomy.multiUpdateSharePct = 31; }, 'scenarioTaxonomyBalanced');
    flipsAlone((input) => { input.protocol.judgeModel = 'GLM-4'; }, 'protocolConfigurationPinned');
    flipsAlone((input) => { input.protocol.writeback.skipped = 1; }, 'writebackIntegrityHolds');
    flipsAlone((input) => { input.thresholds.maxPrimaryAverageResidual = 0.01; }, 'mainTableAveragesReconcile');
    flipsAlone((input) => { input.thresholds.expectedF1GainPp = 9.8; }, 'duneGapClaimsHold');
    flipsAlone((input) => { input.thresholds.expectedDuneDerivedLead = 12.5; }, 'duneLeadsStrongestBaseline');
    flipsAlone((input) => { input.thresholds.minDuneDerivedMargin = 5; }, 'duneLeadsAllDerivedColumns');
    flipsAlone((input) => { input.thresholds.expectedBaselinesWithDerivedBelowSource = 8; }, 'derivedLagsSourceMostly');
    flipsAlone((input) => { input.thresholds.maxPropagationAverageResidual = 0.01; }, 'propagationAveragesReconcile');
    flipsAlone((input) => { input.thresholds.expectedDuneProp = 70; }, 'propagationOrderingHolds');
    flipsAlone((input) => { input.thresholds.expectedToolDerivedMax = 66; }, 'toolResidualZeroYetDerivedLow');
    flipsAlone((input) => { input.thresholds.expectedDuneBeliefPct = 57; }, 'beliefJudgeGapWide');
    flipsAlone((input) => { input.thresholds.expectedMemeCascadeDunePct = 8.6; }, 'externalBenchmarksMixed');
    flipsAlone((input) => { input.thresholds.expectedAblationDerivedDrop = 9.5; }, 'componentAblationSeparatesDerivedFromF1');
    flipsAlone((input) => { input.thresholds.expectedSingleActivitySource = 62; }, 'twoRoundAblationReconciles');
    flipsAlone((input) => { input.thresholds.expectedDefaultDerived = 80; }, 'sensitivityPeaksAtDefault');
    flipsAlone((input) => { input.thresholds.minCostInputRatio = 3.2; }, 'costProfileQuantified');
    flipsAlone((input) => { input.thresholds.expectedRetrieveOnlyErrors = 10; }, 'replayRetrievalOnlyFailsOnUpdates');
    flipsAlone((input) => { input.thresholds.expectedWriteBackErrors = 5; }, 'replayWriteBackWithoutPropagation');
    flipsAlone((input) => { input.thresholds.minReplayAblationErrors = 7; }, 'replayGraphEdgesAndFullPropagation');
  });
});

describe('R368 — malformed inputs are refused branch by branch', () => {
  it('rejects root, schema, metric, source and reference defects', () => {
    expect(() => buildDerivedMemoryMaintenanceGate(null)).toThrow(RangeError);
    expect(() => buildDerivedMemoryMaintenanceGate([])).toThrow(RangeError);
    expect(() => buildDerivedMemoryMaintenanceGate('x')).toThrow(RangeError);
    rejects((input) => { input.schema = 'x'; });
    rejects((input) => { input.metric = 'x'; });
    rejects((input) => { input.source = null; });
    rejects((input) => { input.source.path = ''; });
    rejects((input) => { input.source.path = 5; });
    rejects((input) => { input.source.sha256 = ''; });
    rejects((input) => { input.source.sha256 = 'xyz'; });
    rejects((input) => { input.source.sha256 = 5; });
    rejects((input) => { input.reference = null; });
    rejects((input) => { input.reference.paper = null; });
    rejects((input) => { input.reference.paper.title = ''; });
    rejects((input) => { input.reference.paper.authors = []; });
    rejects((input) => { input.reference.paper.authors = 'x'; });
    rejects((input) => { input.reference.paper.authors = ['']; });
    rejects((input) => { input.reference.paper.authors = [5]; });
    for (const key of ['arxiv', 'url', 'submitted', 'venue']) {
      rejects((input) => { input.reference.paper[key] = ''; });
    }
    rejects((input) => { input.reference.note = ''; });
    rejects((input) => { input.reference.headline = ''; });
    rejects((input) => { input.reference.ledger = null; });
    rejects((input) => { input.reference.ledger.path = ''; });
    rejects((input) => { input.reference.ledger.sha256 = ''; });
    rejects((input) => { input.reference.reported = null; });
    for (const key of MD_REPORTED_KEYS) {
      rejects((input) => { input.reference.reported[key] = -1; });
      rejects((input) => { input.reference.reported[key] = 'x'; });
    }
    rejects((input) => { delete input.reference.reported.f1GainPp; });
    rejects((input) => { input.reference.reported.extra = 1; });
  });

  it('rejects thresholds defects and every threshold rule type', () => {
    rejects((input) => { input.thresholds = null; });
    rejects((input) => { input.thresholds.extraKey = 1; });
    rejects((input) => { input.thresholds.benchmark = ''; });
    rejects((input) => { input.thresholds.benchmark = 5; });
    rejects((input) => { delete input.thresholds.benchmark; });
    rejects((input) => { input.thresholds.minSeUniquePct = 101; });
    rejects((input) => { input.thresholds.minSeUniquePct = -1; });
    rejects((input) => { input.thresholds.minSeUniquePct = 'x'; });
    rejects((input) => { input.thresholds.expectedTopK = 0; });
    rejects((input) => { input.thresholds.expectedTopK = 1.5; });
    rejects((input) => { input.thresholds.expectedTopK = 'x'; });
    rejects((input) => { input.thresholds.expectedWritebackSkipped = -1; });
    rejects((input) => { input.thresholds.expectedWritebackSkipped = 1.5; });
    rejects((input) => { input.thresholds.expectedWritebackSkipped = 'x'; });
    rejects((input) => { input.thresholds.maxGainResidualPp = 0; });
    rejects((input) => { input.thresholds.maxGainResidualPp = -1; });
    rejects((input) => { input.thresholds.maxGainResidualPp = 'x'; });
    rejects((input) => { input.thresholds.maxGainResidualPp = Number.NaN; });
    rejects((input) => { input.thresholds.maxGainResidualPp = Infinity; });
  });

  it('rejects dataset composition, audit and taxonomy defects', () => {
    rejects((input) => { input.dataset = null; });
    rejects((input) => { input.dataset.composition = null; });
    rejects((input) => { input.dataset.composition = []; });
    rejects((input) => { input.dataset.composition[0] = null; });
    rejects((input) => { input.dataset.composition[0].id = 'ghost'; });
    rejects((input) => { input.dataset.composition[1].id = input.dataset.composition[0].id; });
    for (const key of ['scenarios', 'derivedHop', 'qaPerRound']) {
      rejects((input) => { input.dataset.composition[0][key] = 0; });
      rejects((input) => { input.dataset.composition[0][key] = 1.5; });
      rejects((input) => { input.dataset.composition[0][key] = 'x'; });
    }
    for (const key of ['uniquePct', 'assistantDupPct']) {
      rejects((input) => { input.dataset.composition[0][key] = 101; });
      rejects((input) => { input.dataset.composition[0][key] = -1; });
      rejects((input) => { input.dataset.composition[0][key] = 'x'; });
    }
    rejects((input) => { input.dataset.audit = null; });
    rejects((input) => { input.dataset.audit.nodes = null; });
    for (const key of ['round1', 'round2', 'mean']) {
      rejects((input) => { input.dataset.audit.nodes[key] = 101; });
      rejects((input) => { input.dataset.audit.nodes[key] = -1; });
      rejects((input) => { input.dataset.audit.nodes[key] = 'x'; });
    }
    rejects((input) => { input.dataset.audit.edges = null; });
    rejects((input) => { input.dataset.audit.edges.round1 = 101; });
    rejects((input) => { input.dataset.audit.edges.round2 = -1; });
    rejects((input) => { input.dataset.audit.edges.mean = 'x'; });
    for (const key of ['annotatedScenarios', 'annotators', 'spotCheckInstances']) {
      rejects((input) => { input.dataset.audit[key] = 0; });
      rejects((input) => { input.dataset.audit[key] = 1.5; });
      rejects((input) => { input.dataset.audit[key] = 'x'; });
    }
    rejects((input) => { input.dataset.taxonomy = null; });
    for (const key of [
      'seCategories', 'sePerCategory', 'epSourceClasses', 'epDownstreamClasses',
      'epActivities', 'epEvidenceFamilies', 'epScenarios', 'toolCategories', 'toolScenarios',
    ]) {
      rejects((input) => { input.dataset.taxonomy[key] = 0; });
      rejects((input) => { input.dataset.taxonomy[key] = 1.5; });
      rejects((input) => { input.dataset.taxonomy[key] = 'x'; });
    }
    for (const key of ['multiUpdateSharePct', 'uncertaintyAwareSharePct']) {
      rejects((input) => { input.dataset.taxonomy[key] = 101; });
      rejects((input) => { input.dataset.taxonomy[key] = -1; });
      rejects((input) => { input.dataset.taxonomy[key] = 'x'; });
    }
  });

  it('rejects protocol and writeback defects', () => {
    rejects((input) => { input.protocol = null; });
    for (const key of ['answerModel', 'memoryModel', 'judgeModel', 'sensitivityModel']) {
      rejects((input) => { input.protocol[key] = ''; });
      rejects((input) => { input.protocol[key] = 5; });
    }
    for (const key of [
      'topK', 'rounds', 'probesPerRound', 'maxIterations', 'scenarios', 'qaPairs',
      'beliefQueries', 'ablationScenarios', 'sensitivityScenarios', 'costScenarios',
    ]) {
      rejects((input) => { input.protocol[key] = 0; });
      rejects((input) => { input.protocol[key] = 1.5; });
      rejects((input) => { input.protocol[key] = 'x'; });
    }
    for (const key of [
      'lambdaV', 'lambdaC', 'wSupport', 'wContradict', 'wDepend', 'wSupersede', 'tolerance',
    ]) {
      rejects((input) => { input.protocol[key] = 0; });
      rejects((input) => { input.protocol[key] = -1; });
      rejects((input) => { input.protocol[key] = 'x'; });
    }
    rejects((input) => { input.protocol.writeback = null; });
    for (const key of ['batchScenarios', 'writebacksPerMode', 'modes']) {
      rejects((input) => { input.protocol.writeback[key] = 0; });
      rejects((input) => { input.protocol.writeback[key] = 1.5; });
      rejects((input) => { input.protocol.writeback[key] = 'x'; });
    }
    for (const key of ['added', 'skipped', 'failed']) {
      rejects((input) => { input.protocol.writeback[key] = -1; });
      rejects((input) => { input.protocol.writeback[key] = 1.5; });
      rejects((input) => { input.protocol.writeback[key] = 'x'; });
    }
    rejects((input) => { input.protocol.writeback.qaWritebackRetrieved = 'yes'; });
  });

  it('rejects primary and propagation defects', () => {
    rejects((input) => { input.primary = null; });
    rejects((input) => { input.primary.methods = null; });
    rejects((input) => { input.primary.methods = []; });
    rejects((input) => { input.primary.methods[0] = null; });
    rejects((input) => { input.primary.methods[0].id = 'ghost'; });
    rejects((input) => { input.primary.methods[1].id = input.primary.methods[0].id; });
    for (const key of MD_PRIMARY_METRIC_KEYS) {
      rejects((input) => { input.primary.methods[0][key] = 101; });
      rejects((input) => { input.primary.methods[0][key] = -1; });
      rejects((input) => { input.primary.methods[0][key] = 'x'; });
    }
    rejects((input) => { input.secondary = null; });
    rejects((input) => { input.secondary.propagation = null; });
    rejects((input) => { input.secondary.propagation = []; });
    rejects((input) => { input.secondary.propagation[0] = null; });
    rejects((input) => { input.secondary.propagation[0].id = 'ghost'; });
    rejects((input) => { input.secondary.propagation[1].id = input.secondary.propagation[0].id; });
    for (const key of MD_PROPAGATION_METRIC_KEYS) {
      rejects((input) => { input.secondary.propagation[0][key] = 101; });
      rejects((input) => { input.secondary.propagation[0][key] = -1; });
      rejects((input) => { input.secondary.propagation[0][key] = 'x'; });
    }
  });

  it('rejects belief, external, ablation, two-round, sensitivity and cost defects', () => {
    rejects((input) => { input.secondary.belief = null; });
    rejects((input) => { input.secondary.belief = []; });
    rejects((input) => { input.secondary.belief[0] = null; });
    rejects((input) => { input.secondary.belief[0].id = 'ghost'; });
    rejects((input) => { input.secondary.belief[1].id = input.secondary.belief[0].id; });
    rejects((input) => { input.secondary.belief[0].accuracyPct = 101; });
    rejects((input) => { input.secondary.belief[0].accuracyPct = -1; });
    rejects((input) => { input.secondary.belief[0].accuracyPct = 'x'; });

    rejects((input) => { input.secondary.external = null; });
    rejects((input) => { input.secondary.external = []; });
    rejects((input) => { input.secondary.external[0] = null; });
    rejects((input) => { input.secondary.external[0].id = 'ghost'; });
    rejects((input) => { input.secondary.external[1].id = input.secondary.external[0].id; });
    for (const key of ['dunePct', 'bestBaselinePct']) {
      rejects((input) => { input.secondary.external[0][key] = 101; });
      rejects((input) => { input.secondary.external[0][key] = -1; });
      rejects((input) => { input.secondary.external[0][key] = 'x'; });
    }
    rejects((input) => { input.secondary.external[0].outcome = 'draw'; });
    rejects((input) => { input.secondary.external[0].outcome = 5; });

    rejects((input) => { input.secondary.componentAblation = null; });
    rejects((input) => { input.secondary.componentAblation = []; });
    rejects((input) => { input.secondary.componentAblation[0] = null; });
    rejects((input) => { input.secondary.componentAblation[0].id = 'ghost'; });
    rejects((input) => {
      input.secondary.componentAblation[1].id = input.secondary.componentAblation[0].id;
    });
    for (const key of ['f1', 'judge', 'source', 'derived', 'joint', 'prop']) {
      rejects((input) => { input.secondary.componentAblation[0][key] = 101; });
      rejects((input) => { input.secondary.componentAblation[0][key] = -1; });
      rejects((input) => { input.secondary.componentAblation[0][key] = 'x'; });
    }

    rejects((input) => { input.secondary.twoRoundAblation = null; });
    rejects((input) => { input.secondary.twoRoundAblation = []; });
    rejects((input) => { input.secondary.twoRoundAblation[0] = null; });
    rejects((input) => { input.secondary.twoRoundAblation[0].id = 'ghost'; });
    rejects((input) => {
      input.secondary.twoRoundAblation[1].id = input.secondary.twoRoundAblation[0].id;
    });
    for (const key of ['source', 'derived', 'overall']) {
      rejects((input) => { input.secondary.twoRoundAblation[0][key] = 101; });
      rejects((input) => { input.secondary.twoRoundAblation[0][key] = -1; });
      rejects((input) => { input.secondary.twoRoundAblation[0][key] = 'x'; });
    }

    rejects((input) => { input.secondary.sensitivity = null; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight = null; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight = []; });
    rejects((input) => { input.secondary.sensitivity.currentnessPrior = null; });
    rejects((input) => { input.secondary.sensitivity.currentnessPrior = []; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight[0] = null; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight[0].value = 0; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight[0].value = -1; });
    rejects((input) => { input.secondary.sensitivity.supersedeWeight[0].value = 'x'; });
    for (const key of ['source', 'derived', 'joint', 'prop']) {
      rejects((input) => { input.secondary.sensitivity.supersedeWeight[0][key] = 101; });
      rejects((input) => { input.secondary.sensitivity.supersedeWeight[0][key] = -1; });
      rejects((input) => { input.secondary.sensitivity.supersedeWeight[0][key] = 'x'; });
    }

    rejects((input) => { input.secondary.cost = null; });
    rejects((input) => { input.secondary.cost.dune = null; });
    rejects((input) => { input.secondary.cost.bm25Rag = null; });
    for (const side of ['dune', 'bm25Rag']) {
      rejects((input) => { input.secondary.cost[side].answerCalls = 0; });
      rejects((input) => { input.secondary.cost[side].answerCalls = 1.5; });
      rejects((input) => { input.secondary.cost[side].answerCalls = 'x'; });
      for (const key of [
        'inputTokens', 'outputTokens', 'graphSolveSec', 'retrievalSec', 'peakRssMiB', 'httpSeconds',
      ]) {
        rejects((input) => { input.secondary.cost[side][key] = 0; });
        rejects((input) => { input.secondary.cost[side][key] = -1; });
        rejects((input) => { input.secondary.cost[side][key] = 'x'; });
      }
      rejects((input) => { input.secondary.cost[side].outputCapTokens = 0; });
      rejects((input) => { input.secondary.cost[side].outputCapTokens = 1.5; });
      rejects((input) => { input.secondary.cost[side].outputCapTokens = 'x'; });
      rejects((input) => { input.secondary.cost[side].truncations = -1; });
      rejects((input) => { input.secondary.cost[side].truncations = 1.5; });
      rejects((input) => { input.secondary.cost[side].truncations = 'x'; });
    }
    rejects((input) => { input.secondary.cost.scenarios = 0; });
    rejects((input) => { input.secondary.cost.scenarios = 1.5; });
    rejects((input) => { input.secondary.cost.scenarios = 'x'; });
    rejects((input) => { input.secondary.cost.responsesChecked = 0; });
    rejects((input) => { input.secondary.cost.responsesChecked = 1.5; });
    rejects((input) => { input.secondary.cost.responsesChecked = 'x'; });
  });

  it('rejects replay, notes and downstream-domain leaks', () => {
    rejects((input) => { input.replay = null; });
    rejects((input) => { input.replay.episodes = null; });
    rejects((input) => { input.replay.episodes = []; });
    rejects((input) => { input.replay.episodes[0] = null; });
    rejects((input) => { input.replay.episodes[0].id = 'ep99'; });
    rejects((input) => { input.replay.episodes[1].id = input.replay.episodes[0].id; });
    for (const key of ['updated', 'writeBack', 'supersedes', 'dependsOn', 'recomputable']) {
      rejects((input) => { input.replay.episodes[0][key] = 'yes'; });
      rejects((input) => { input.replay.episodes[0][key] = 1; });
    }
    rejects((input) => { input.replay.policies = null; });
    rejects((input) => { input.replay.policies = ['retrieveOnly']; });
    rejects((input) => { input.replay.policies[0] = ''; });
    rejects((input) => {
      input.replay.policies[0] = 'writeBackNoPropagation';
      input.replay.policies[1] = 'retrieveOnly';
    });
    rejects((input) => { input.notes = null; });
    rejects((input) => { input.notes = []; });
    rejects((input) => { input.notes = ['']; });
    rejects((input) => { input.notes = [5]; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => {
        input.notes = [`leak ${word.toUpperCase()}`];
      });
      expect(() => buildDerivedMemoryMaintenanceGate({
        ...clone(),
        notes: [`leak ${word.toUpperCase()}`],
      } as unknown as MdInput)).toThrow(/leaks a coupled downstream-domain keyword/);
    }
  });
});

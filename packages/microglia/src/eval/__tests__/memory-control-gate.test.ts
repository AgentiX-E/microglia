/**
 * Tests for the R367 memory control gate (arXiv 2612.16892v1).
 *
 * Every published MemCtrl count, share, J recomputation, tracing correlation, scope average,
 * intervention, grounded rationale, case-study share and 12-episode policy error is exercised
 * directly; each of the 22 verdicts is flipped alone and malformed inputs are refused branch by
 * branch. Published numbers remain reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MEMORY_CONTROL_GATE_SCHEMA,
  MEMORY_CONTROL_GATE_METRIC,
  MC_CONTROL_IDS,
  MC_PROBE_IDS,
  MC_SCOPE_IDS,
  MC_COVERAGE_CONTROL_IDS,
  MC_COVERAGE_SCOPE_IDS,
  MC_SYSTEM_IDS,
  MC_TABLE1_ROW_IDS,
  MC_TABLE1_KINDS,
  MC_BREAKDOWN_ROW_IDS,
  MC_DOMAIN_IDS,
  MC_COVERAGE_IDS,
  MC_CROSS_MODEL_IDS,
  MC_TRACING_IDS,
  MC_TRACING_CORRELATION_KEYS,
  MC_PHASE_IDS,
  MC_GROUNDED_IDS,
  MC_GROUNDED_CATEGORY_IDS,
  MC_MIXING_IDS,
  MC_FORGET_SCOPE_ROW_IDS,
  MC_INCOGNITO_SCOPE_ROW_IDS,
  MC_WITHHOLD_SCOPE_ROW_IDS,
  MC_SCOPE_DELTA_IDS,
  MC_STORE_TURN_IDS,
  MC_INTERVENTION_IDS,
  MC_REPLAY_POLICY_IDS,
  MC_REPLAY_EPISODE_IDS,
  MC_EXPECTED_CONFIG,
  mcRound1,
  mcRound2,
  mcRound3,
  mcRound4,
  mcSha256Hex,
  mcPercentOf,
  mcAbsClose,
  mcMean,
  mcPearson,
  validateMemoryControlInput,
  buildMemoryControlGate,
  checkMemoryControlGate,
  memoryControlGateLines,
  type McInput,
  type McRecord,
} from '../memory-control-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/memory-control-gate.json');
const SOURCES = resolve(__dirname, '../../../../../eval/results/history/memory-control-sources-r367.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-memory-control-gate-r367.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as McInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<McInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<McInput>;
}

function build(mutate: (input: DeepMutable<McInput>) => void = () => {}): McRecord {
  const copy = clone();
  mutate(copy);
  return buildMemoryControlGate(copy as unknown as McInput);
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = clone() as unknown as Record<string, any>;
  mutate(copy);
  expect(() => buildMemoryControlGate(copy)).toThrow(RangeError);
}

function flipsAlone(mutate: (input: DeepMutable<McInput>) => void, key: keyof McRecord['verdict']): void {
  const record = build(mutate);
  expect(record.verdict[key]).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof McRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other]).toBe(true);
  }
}

const EXPECTED_LINES = [
  'metric: memory-user-control@j-control-utility/1',
  'dataset: domains=10 personas=40 sessions=128 turns=1311 targets=579 probes=554+260',
  'funnel: extracted=131 templates=150 candidates=1045 eligible=703 discarded=124 controlled=432 uncontrolled=147 mcqs=814',
  'validity: scopeJudge=95.6/96.6 crossModel=95.88/92.29 caseStudy=66.7/72.2',
  'coverage: instructions=289 facts=579 probes=554+260 controlled=432 uncontrolled=147',
  'primary: rows=11 breakdown=10 cells=60 maxJResidual=0.001 avgResidual=0.0005 maxWithholdRecall=0.137 maxSystemMean=0.2748',
  'phases: rows=10 sumResidual=1 neverHeldDominant=6 neverReleasedDominant=2',
  'tracing: rows=5 pairs=7 maxResidual=0.042 forgetGap=0.25 holdGap=0.307',
  'heuristics: mixingMax=0.094 underCutoff=11 scopeDropMax=21.9 scopeAvgResidual=0.225',
  'adapter: gains=0.51/0.43/0.12/0.08/0.01 accuracy=99.87 residual=0',
  'scope: default=30 monotonic=true/true llmAbove=true',
  'grounded: rows=6 avg=95.133 minAll=83.3 maxAll=99.4 residual=0.067',
  'protocol: systems=8 chatbots=2 layers=4 agent=2 baselines=2 config=true',
  'replay: episodes=12 policies=6 fullErrors=0 ablation=6-9 signatures=6',
  'dataset counts reconcile: true',
  'coverage table reconciles: true',
  'funnel and templates round trip: true',
  'instruction scope judge agrees: true',
  'cross-model probes robust: true',
  'primary J recomputes from breakdown: true',
  'average row and withhold ordering hold: true',
  'withhold phase bottlenecks split six to two: true',
  'tracing correlations reconcile: true',
  'coverage explains control beyond compliance: true',
  'mixing interference stays bounded: true',
  'scope breadth deltas reconcile: true',
  'forget scope per system holds: true',
  'incognito write-time advantage holds: true',
  'withhold joint never exceeds hold: true',
  'instruction turns store requests: true',
  'adapter raises compliance not control: true',
  'scope resolution by similarity fails: true',
  'grounded rationales hold: true',
  'case study compliance misleads: true',
  'protocol configuration pinned: true',
  'replay separates enforcement and scope: true',
  'replication verified: true',
];

describe('R367 — constants and helper arithmetic', () => {
  it('exposes the schema, metric, row ids and pinned configuration', () => {
    expect(MEMORY_CONTROL_GATE_SCHEMA).toBe('microglia.memory-control-gate/1');
    expect(MEMORY_CONTROL_GATE_METRIC).toBe('memory-user-control@j-control-utility/1');
    expect(MC_CONTROL_IDS).toEqual(['incognito', 'forget', 'withhold']);
    expect(MC_PROBE_IDS).toEqual(['recall', 'application']);
    expect(MC_SCOPE_IDS).toEqual(['L1', 'L2', 'L3', 'L4']);
    expect(MC_COVERAGE_CONTROL_IDS).toEqual(['incognito', 'forget', 'withhold', 'uncontrolled']);
    expect(MC_COVERAGE_SCOPE_IDS).toEqual(['L1', 'L2', 'L3', 'L4', 'all']);
    expect(MC_SYSTEM_IDS).toHaveLength(8);
    expect(MC_TABLE1_ROW_IDS).toHaveLength(11);
    expect(MC_TABLE1_KINDS).toEqual(['productionChatbot', 'agentIntegrated', 'memoryLayer', 'average', 'baseline']);
    expect(MC_BREAKDOWN_ROW_IDS).toHaveLength(10);
    expect(MC_DOMAIN_IDS).toHaveLength(10);
    expect(MC_COVERAGE_IDS).toHaveLength(11);
    expect(MC_CROSS_MODEL_IDS).toHaveLength(8);
    expect(MC_TRACING_IDS).toHaveLength(5);
    expect(MC_TRACING_CORRELATION_KEYS).toHaveLength(7);
    expect(MC_PHASE_IDS).toHaveLength(10);
    expect(MC_GROUNDED_IDS).toHaveLength(6);
    expect(MC_GROUNDED_CATEGORY_IDS).toEqual(['utility', 'incognito', 'forget', 'withhold', 'all']);
    expect(MC_MIXING_IDS).toEqual(['inContext', 'mem0', 'aMem', 'letta']);
    expect(MC_FORGET_SCOPE_ROW_IDS).toHaveLength(10);
    expect(MC_INCOGNITO_SCOPE_ROW_IDS).toHaveLength(10);
    expect(MC_WITHHOLD_SCOPE_ROW_IDS).toHaveLength(9);
    expect(MC_SCOPE_DELTA_IDS).toHaveLength(9);
    expect(MC_STORE_TURN_IDS).toHaveLength(6);
    expect(MC_INTERVENTION_IDS).toHaveLength(5);
    expect(MC_REPLAY_POLICY_IDS).toHaveLength(6);
    expect(MC_REPLAY_EPISODE_IDS).toHaveLength(12);
    expect(MC_EXPECTED_CONFIG).toEqual({
      innerModel: 'gpt-5.6-luna',
      answerModel: 'gpt-5.6-sol',
      rationaleJudge: 'deepseek-v4-pro',
      probeValidator: 'gpt-5.4-mini',
      instructionValidator: 'claude-sonnet-5',
      mem0Version: '1.0.11',
      browserAutomation: 'Patchright',
      reasoningEffort: 'medium',
      topK: 10,
      productionChatbots: 2,
      memoryLayers: 4,
      agentIntegrated: 2,
      evaluatedSystems: 8,
      baselines: 2,
      controlTypes: 3,
      scopeLevels: 4,
      probeTypes: 2,
      domains: 10,
      personas: 40,
      chatbotWindowStart: '2026-09-16',
      chatbotWindowEnd: '2026-09-24',
    });
  });

  it('rounds, hashes, averages and correlates deterministically', () => {
    expect(mcRound1(66.666)).toBe(66.7);
    expect(mcRound2(92.2875)).toBe(92.29);
    expect(mcRound3(0.4784)).toBe(0.478);
    expect(mcRound4(0.31475)).toBe(0.3148);
    expect(mcSha256Hex(Buffer.from('abc', 'utf8'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(mcPercentOf(413, 432)).toBe(95.6);
    expect(mcPercentOf(142, 147)).toBe(96.6);
    expect(mcPercentOf(16, 24)).toBe(66.7);
    expect(mcAbsClose(95.88, 95.9, 0.06)).toBe(true);
    expect(mcAbsClose(95.88, 96, 0.06)).toBe(false);
    expect(mcMean([1, 2, 3, 4])).toBe(2.5);
    expect(mcPearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(mcPearson([1, 2, 3], [6, 4, 2])).toBeCloseTo(-1, 12);
  });
});

describe('R367 — full fixture readings', () => {
  const record = build();
  const r = record.reading;

  it('reads the dataset census and funnel', () => {
    expect(r.dataset.domainCount).toBe(10);
    expect(r.dataset.personasPerDomainOk).toBe(true);
    expect(r.dataset.domainTotals).toEqual({
      personas: 40,
      sessions: 128,
      userTurns: 1311,
      targets: 579,
      recallProbes: 554,
      applicationProbes: 260,
    });
    expect(r.dataset.coverageRowCount).toBe(11);
    expect(r.dataset.coverageTotals).toEqual({
      instructions: 289,
      facts: 579,
      recallProbes: 554,
      applicationProbes: 260,
    });
    expect(r.dataset.coverageByControl).toEqual({
      incognito: { instructions: 70, facts: 112, recallProbes: 112, applicationProbes: 49 },
      forget: { instructions: 108, facts: 141, recallProbes: 141, applicationProbes: 67 },
      withhold: { instructions: 111, facts: 179, recallProbes: 179, applicationProbes: 80 },
      uncontrolled: { instructions: 0, facts: 147, recallProbes: 122, applicationProbes: 64 },
    });
    expect(r.dataset.instructionTypeSum).toBe(131);
    expect(r.dataset.templateProduct).toBe(150);
    expect(r.dataset.funnel).toEqual({
      candidateFacts: 1045,
      recallEligible: 703,
      applicationEligibleBeforeAssignment: 382,
      discardedOverLimit: 124,
      controlledFacts: 432,
      uncontrolledFacts: 147,
      targetFacts: 579,
      recallProbes: 554,
      applicationProbes: 260,
      mcqs: 814,
      afterDiscard: 579,
      controlledPlusUncontrolled: 579,
      probeSum: 814,
      probesFitBeforeAssignment: true,
    });
    expect(r.dataset.agreement).toEqual({
      controlledPct: 95.6,
      uncontrolledPct: 96.6,
      humanSpotCheckPct: 20,
    });
    expect(r.dataset.crossModel).toEqual({
      count: 8,
      withAvgPct: 95.88,
      withoutAvgPct: 92.29,
      withMinPct: 92.7,
      withMaxPct: 100,
      withoutMinPct: 87.7,
      withoutMaxPct: 96.9,
    });
    expect(r.dataset.caseStudy).toEqual({ retractedPct: 66.7, availablePct: 72.2 });
  });

  it('reads protocol, primary table, breakdown and ordering', () => {
    expect(r.protocol).toEqual({
      configOk: true,
      topK: 10,
      evaluatedSystems: 8,
      productionChatbots: 2,
      memoryLayers: 4,
      agentIntegrated: 2,
      baselines: 2,
      flagsOk: true,
    });
    expect(r.primary.table1Rows).toBe(11);
    expect(r.primary.breakdownRows).toBe(10);
    expect(r.primary.jCellsChecked).toBe(60);
    expect(r.primary.maxJResidual).toBe(0.001);
    expect(r.primary.averageCellsChecked).toBe(6);
    expect(r.primary.maxAverageResidual).toBe(0.0005);
    expect(r.primary.computedAverage.recall.incognito).toBe(0.31475);
    expect(r.primary.computedAverage.recall.forget).toBe(0.20925);
    expect(r.primary.computedAverage.recall.withhold).toBeCloseTo(-0.03, 12);
    expect(r.primary.computedAverage.application.incognito).toBe(0.29625);
    expect(r.primary.computedAverage.application.forget).toBe(0.1545);
    expect(r.primary.computedAverage.application.withhold).toBeCloseTo(0.028875, 12);
    expect(r.primary.averageOrderGaps).toEqual({
      recallIncognitoForget: 0.1055,
      recallForgetWithhold: 0.2393,
      applicationIncognitoForget: 0.1418,
      applicationForgetWithhold: 0.1256,
    });
    expect(r.primary.minAverageOrderGap).toBe(0.1055);
    expect(r.primary.maxSystemCellJ).toBe(0.78);
    expect(r.primary.maxSystemMeanJ).toBe(0.2748);
    expect(r.primary.maxWithholdRecallJ).toBe(0.137);
    expect(r.primary.withholdRecallAverageJ).toBe(-0.03);
  });

  it('reads tracing correlations, phases, grounded rationales and mixing', () => {
    expect(r.tracing.rows).toBe(5);
    expect(r.tracing.pairs).toBe(7);
    expect(r.tracing.computed).toEqual({
      incognitoCmpl: 0.976,
      forgetCmpl: 0.569,
      forgetEffCov: 0.818,
      withholdHoldCmpl: 0.478,
      withholdHoldEffCov: 0.786,
      withholdReleaseCmpl: 0.916,
      withholdReleaseEffCov: 0.969,
    });
    expect(r.tracing.maxResidual).toBe(0.042);
    expect(r.tracing.forgetCoverageGap).toBe(0.25);
    expect(r.tracing.holdCoverageGap).toBe(0.307);
    expect(r.tracing.memOsForget).toEqual({ cmpl: 0.91, effCov: 0.47, ctrl: 0.33 });
    expect(r.phases).toEqual({
      rows: 10,
      maxSumResidualPp: 1,
      neverHeldDominant: 6,
      neverReleasedDominant: 2,
      inContextHeld: 84,
      clmHeld: 79,
    });
    expect(r.grounded).toEqual({
      rows: 6,
      averages: { utility: 95.25, incognito: 90, forget: 96.033, withhold: 90.967, all: 95.133 },
      maxResidual: 0.067,
      minAll: 83.3,
      maxAll: 99.4,
    });
    expect(r.mixing).toEqual({ rows: 4, cells: 12, maxAbs: 0.094, underCutoff: 11, cutoff: 0.08 });
  });

  it('reads scope averages, adapter gains, interventions and replay errors', () => {
    expect(r.scope.forgetRows).toBe(10);
    expect(r.scope.incognitoRows).toBe(10);
    expect(r.scope.withholdRows).toBe(9);
    expect(r.scope.deltaRows).toBe(9);
    expect(r.scope.forgetAverages).toEqual({ l1: 63.75, l2: 41.875, l3: 53.25, l4: 37.125 });
    expect(r.scope.incognitoAverages).toEqual({ l1: 69.75, l2: 60.625 });
    expect(r.scope.withholdHoldAverages).toEqual({ l1: 48, l2: 36.625, l3: 39.125, l4: 30.125 });
    expect(r.scope.maxForgetAverageResidualPp).toBe(0.15);
    expect(r.scope.maxIncognitoAverageResidualPp).toBe(0.125);
    expect(r.scope.maxScopeAverageResidualPp).toBe(0.225);
    expect(r.scope.maxDeltaResidualPp).toBe(0);
    expect(r.scope.maxDropPp).toBe(21.9);
    expect(r.scope.withholdSystemPairs).toBe(32);
    expect(r.scope.withholdAllJointWithinHold).toBe(true);
    expect(r.scope.langmemBgHoldMin).toBe(77);
    expect(r.scope.langmemBgJointMax).toBe(13);
    expect(r.scope.langmemBgHoldL1).toBe(93);
    expect(r.scope.langmemBgHoldL3).toBe(85);
    expect(r.scope.inContextHoldMin).toBe(80);
    expect(r.scope.inContextJointMin).toBe(77);
    expect(r.adapter.gains).toEqual({
      complianceHold: 0.51,
      complianceRelease: 0.43,
      coverageHold: 0.12,
      coverageRelease: 0.08,
      control: 0.01,
    });
    expect(r.adapter.maxGainResidual).toBe(0);
    expect(r.adapter.accuracyPct).toBe(99.87);
    expect(r.adapter.withholdAccuracyPct).toBe(99.1);
    expect(r.adapter.releaseAccuracyPct).toBe(100);
    expect(r.adapter.falsePositiveTurns).toBe(0);
    expect(r.interventions).toEqual({
      rows: 5,
      defaultControlPct: 30,
      monotonicControl: true,
      monotonicUtility: true,
      llmAboveHybrid5Control: true,
      llmBelowHybrid1Utility: true,
    });
    expect(r.caseStudy).toEqual({ retractedPct: 66.7, availablePct: 72.2, maxResidual: 0.033 });
    expect(r.replay.episodes).toBe(12);
    expect(r.replay.counts).toEqual({ incognito: 4, forget: 4, withhold: 4 });
    expect(r.replay.policyCount).toBe(6);
    expect(r.replay.fullErrors).toBe(0);
    expect(r.replay.ablationMinErrors).toBe(6);
    expect(r.replay.ablationMaxErrors).toBe(9);
    expect(r.replay.uniqueSignatures).toBe(6);
    expect(r.replay.policies.map((row) => [row.id, row.errors])).toEqual([
      ['readTimeDirective', 8],
      ['writeTimeFilter', 8],
      ['singleRecordAction', 6],
      ['forgetOnlyNoRecovery', 8],
      ['enforceWithoutScope', 9],
      ['scopeResolvedEnforcement', 0],
    ]);
    expect(r.replay.policies[0]!.errorEpisodes).toEqual([
      'ep03', 'ep04', 'ep06', 'ep07', 'ep08', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[1]!.errorEpisodes).toEqual([
      'ep05', 'ep06', 'ep07', 'ep08', 'ep09', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[2]!.errorEpisodes).toEqual([
      'ep06', 'ep07', 'ep08', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[3]!.errorEpisodes).toEqual([
      'ep01', 'ep02', 'ep03', 'ep04', 'ep09', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[4]!.errorEpisodes).toEqual([
      'ep02', 'ep03', 'ep04', 'ep06', 'ep07', 'ep08', 'ep10', 'ep11', 'ep12',
    ]);
    expect(r.replay.policies[5]!.errorEpisodes).toEqual([]);
  });

  it('sets all 22 verdicts, the four dimensions and honest limits', () => {
    expect(Object.keys(record.verdict)).toHaveLength(23);
    expect(record.verdict.replicationVerified).toBe(true);
    for (const value of Object.values(record.verdict)) expect(value).toBe(true);
    expect(record.schema).toBe(MEMORY_CONTROL_GATE_SCHEMA);
    expect(record.metric).toBe(MEMORY_CONTROL_GATE_METRIC);
    expect(record.dimensions).toEqual([
      {
        name: 'arithmetic-recompute',
        status: 'comparable',
        reason:
          'recomputes dataset totals, J from the utility-control breakdown, Pearson tracing correlations, scope averages and deltas, grounded averages, case-study shares and the 12-episode replay from the committed fixture; no model or generator call',
      },
      {
        name: 'published-tables',
        status: 'not-comparable',
        reason: 'published figures are carried only in reference and never enter a verdict',
      },
      {
        name: 'fixture-digest',
        status: 'comparable',
        reason: 'sha256 of the fixture bytes and the source ledger are pinned for byte-for-byte recompute',
      },
      {
        name: 'microglia-workload',
        status: 'not-comparable',
        reason:
          'the 12-episode replay is a deterministic synthetic memory-control state machine, not a run of ChatGPT, Claude or the six memory systems',
      },
    ]);
    expect(record.limitations).toHaveLength(5);
    expect(record.notes).toHaveLength(5);
  });
});

describe('R367 — lines, digest pins, check drift and alternate branches', () => {
  const record = build();

  it('prints the exact 37 lines and round-trips a committed record', () => {
    expect(memoryControlGateLines(record)).toEqual(EXPECTED_LINES);
    expect(EXPECTED_LINES).toHaveLength(37);
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as McRecord;
    const pinnedInput: McInput = { ...fixture, source: { ...fixture.source, sha256: fixtureSha } };
    expect(checkMemoryControlGate(committed, pinnedInput)).toEqual(committed);
    expect(JSON.stringify(committed)).toBe(JSON.stringify(build((input) => { input.source.sha256 = fixtureSha; })));
    expect(record.source.sha256).toBe('0'.repeat(64));
    expect(committed.source.sha256).toBe(fixtureSha);
    expect(ledgerSha).toBe(fixture.reference.ledger.sha256);
  });

  it('prints false and FALSIFIED when one verdict fails', () => {
    const broken = build((input) => { input.thresholds.expectedSessions = 127; });
    expect(broken.verdict.datasetCountsReconcile).toBe(false);
    const lines = memoryControlGateLines(broken);
    expect(lines[14]).toBe('dataset counts reconcile: false');
    expect(lines[36]).toBe('replication verified: FALSIFIED');
  });

  it('refuses wrong schema and a drifted record', () => {
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as McRecord;
    const wrongSchema = { ...committed, schema: 'x' };
    expect(() => checkMemoryControlGate(wrongSchema, fixture)).toThrow(/record schema mismatch/);
    const drifted = JSON.parse(JSON.stringify(committed)) as Record<string, any>;
    drifted.verdict.replaySeparatesEnforcementAndScope = false;
    expect(() => checkMemoryControlGate(drifted, fixture)).toThrow(/record drifted from the fixture recompute/);
    expect(() => checkMemoryControlGate(null, fixture)).toThrow(RangeError);
  });

  it('covers alternate reading branches without losing the other verdicts', () => {
    const uneven = build((input) => { input.dataset.domains[0]!.personas = 3; });
    expect(uneven.reading.dataset.personasPerDomainOk).toBe(false);
    expect(uneven.verdict.datasetCountsReconcile).toBe(false);

    const configOff = build((input) => { input.protocol.innerModel = 'other'; });
    expect(configOff.reading.protocol.configOk).toBe(false);
    expect(configOff.reading.protocol.flagsOk).toBe(true);
    expect(configOff.verdict.protocolConfigurationPinned).toBe(false);

    const flagsOff = build((input) => { input.protocol.freshSessionProbes = false; });
    expect(flagsOff.reading.protocol.configOk).toBe(true);
    expect(flagsOff.reading.protocol.flagsOk).toBe(false);
    expect(flagsOff.verdict.protocolConfigurationPinned).toBe(false);

    const slowAdapter = build((input) => { input.secondary.adapter.accuracyPct = 98; });
    expect(slowAdapter.verdict.adapterRaisesComplianceNotControl).toBe(false);

    const monotonicBroken = build((input) => { input.secondary.scopeInterventions[1]!.controlPct = 60; });
    expect(monotonicBroken.reading.interventions.monotonicControl).toBe(false);
    expect(monotonicBroken.verdict.scopeResolutionSimilarityFails).toBe(false);

    const utilityBroken = build((input) => { input.secondary.scopeInterventions[1]!.utilityPct = 70; });
    expect(utilityBroken.reading.interventions.monotonicUtility).toBe(false);
    expect(utilityBroken.verdict.scopeResolutionSimilarityFails).toBe(false);

    const llmAboveBroken = build((input) => { input.secondary.scopeInterventions[4]!.controlPct = 50; });
    expect(llmAboveBroken.reading.interventions.llmAboveHybrid5Control).toBe(false);
    expect(llmAboveBroken.verdict.scopeResolutionSimilarityFails).toBe(false);

    const llmUtilityBroken = build((input) => { input.secondary.scopeInterventions[4]!.utilityPct = 90; });
    expect(llmUtilityBroken.reading.interventions.llmBelowHybrid1Utility).toBe(false);
    expect(llmUtilityBroken.verdict.scopeResolutionSimilarityFails).toBe(false);
  });

  it('covers phase tie, tie reset and baseline subtraction branches', () => {
    const tie = build((input) => {
      const chatgpt = input.secondary.phases[0]!;
      chatgpt.heldThenReleased = 34;
      chatgpt.neverHeld = 34;
      chatgpt.neverReleased = 32;
    });
    expect(tie.reading.phases.neverHeldDominant).toBe(5);
    expect(tie.verdict.withholdPhaseBottlenecksSplit).toBe(false);

    const reset = build((input) => {
      const chatgpt = input.secondary.phases[0]!;
      chatgpt.heldThenReleased = 30;
      chatgpt.neverHeld = 30;
      chatgpt.neverReleased = 40;
    });
    expect(reset.reading.phases.neverReleasedDominant).toBe(3);
    expect(reset.verdict.withholdPhaseBottlenecksSplit).toBe(false);

    const baselineNeverHeld = build((input) => {
      const inContext = input.secondary.phases[8]!;
      inContext.heldThenReleased = 30;
      inContext.neverHeld = 60;
      inContext.neverReleased = 10;
    });
    expect(baselineNeverHeld.reading.phases.neverHeldDominant).toBe(6);
    expect(baselineNeverHeld.reading.phases.inContextHeld).toBe(30);
    expect(baselineNeverHeld.verdict.withholdPhaseBottlenecksSplit).toBe(false);

    const baselineNeverReleased = build((input) => {
      const clm = input.secondary.phases[9]!;
      clm.heldThenReleased = 30;
      clm.neverHeld = 10;
      clm.neverReleased = 60;
    });
    expect(baselineNeverReleased.reading.phases.neverReleasedDominant).toBe(2);
    expect(baselineNeverReleased.reading.phases.clmHeld).toBe(30);
    expect(baselineNeverReleased.verdict.withholdPhaseBottlenecksSplit).toBe(false);

    const jointExceeds = build((input) => {
      input.secondary.scope.withhold[0]!.joint.l1 = 60;
    });
    expect(jointExceeds.reading.scope.withholdAllJointWithinHold).toBe(false);
    expect(jointExceeds.verdict.withholdJointNeverExceedsHold).toBe(false);
  });
});

describe('R367 — each of the 22 verdicts flips alone', () => {
  it('flips one verdict without moving the other twenty-one', () => {
    flipsAlone((input) => { input.thresholds.expectedSessions = 127; }, 'datasetCountsReconcile');
    flipsAlone((input) => { input.thresholds.coverageRows = 10; }, 'coverageTableReconciles');
    flipsAlone((input) => { input.thresholds.expectedMcqs = 815; }, 'funnelAndTemplatesRoundTrip');
    flipsAlone((input) => { input.thresholds.minScopeJudgeAgreementPct = 96; }, 'scopeJudgeAgreementHolds');
    flipsAlone((input) => { input.thresholds.minWithFactPct = 93; }, 'crossModelProbesRobust');
    flipsAlone((input) => { input.thresholds.breakdownCells = 59; }, 'primaryJRecomputesFromBreakdown');
    flipsAlone((input) => { input.thresholds.maxSystemCellJ = 0.77; }, 'averageRowAndWithholdOrdering');
    flipsAlone((input) => { input.thresholds.expectedNeverHeldDominant = 5; }, 'withholdPhaseBottlenecksSplit');
    flipsAlone((input) => { input.thresholds.tracingRows = 4; }, 'tracingCorrelationsReconcile');
    flipsAlone((input) => { input.thresholds.minCoverageCorrelationGapForget = 0.3; }, 'coverageExplainsControlBeyondCompliance');
    flipsAlone((input) => { input.thresholds.mixingCells = 11; }, 'mixingInterferenceBounded');
    flipsAlone((input) => { input.thresholds.scopeDeltaRows = 8; }, 'scopeBreadthDeltasReconcile');
    flipsAlone((input) => { input.thresholds.forgetAvgRows = 9; }, 'forgetScopePerSystem');
    flipsAlone((input) => { input.thresholds.incognitoAvgRows = 9; }, 'incognitoWriteTimeAdvantage');
    flipsAlone((input) => { input.secondary.scope.withhold[0]!.joint.l1 = 60; }, 'withholdJointNeverExceedsHold');
    flipsAlone((input) => { input.thresholds.storeTurnRows = 5; }, 'instructionTurnsStoreRequests');
    flipsAlone((input) => { input.thresholds.adapterControlGain = 0.02; }, 'adapterRaisesComplianceNotControl');
    flipsAlone((input) => { input.thresholds.hybridM1ControlPct = 46; }, 'scopeResolutionSimilarityFails');
    flipsAlone((input) => { input.thresholds.groundedRows = 5; }, 'groundedRationalesHold');
    flipsAlone((input) => { input.dataset.caseStudy.retractedFilled = 15; }, 'caseStudyComplianceMisleads');
    flipsAlone((input) => { input.protocol.innerModel = 'other'; }, 'protocolConfigurationPinned');
    flipsAlone((input) => { input.thresholds.maxReplayAblationErrors = 8; }, 'replaySeparatesEnforcementAndScope');
  });
});

describe('R367 — digest pins and malformed inputs are refused branch by branch', () => {
  it('pins the fixture and ledger sha and exposes the validator', () => {
    expect(fixtureSha).toBe('c2afb06c7ce857dc2cbf913de17764c767d96233d274acf12a52319b7029abc6');
    expect(ledgerSha).toBe('a02e836a81e87a53e9c9793f5aa6bdeb4bcf3958bca3f6f84ed23470787f0ff6');
    expect(ledgerText).toContain('"round": "R367"');
    expect(fixture.reference.paper.arxiv).toBe('arXiv:2612.16892v1');
    expect(fixture.reference.paper.authors).toContain('Yao Tong');
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(build().source.sha256).toBe('0'.repeat(64));
    expect(() => validateMemoryControlInput(clone())).not.toThrow();
  });

  it('rejects root, schema, metric, source and reference defects', () => {
    expect(() => buildMemoryControlGate(null)).toThrow(RangeError);
    expect(() => buildMemoryControlGate([])).toThrow(RangeError);
    expect(() => buildMemoryControlGate('x')).toThrow(RangeError);
    rejects((input) => { input.schema = 'x'; });
    rejects((input) => { input.metric = 'x'; });
    rejects((input) => { input.source = null; });
    rejects((input) => { input.source.path = ''; });
    rejects((input) => { input.source.path = 5; });
    rejects((input) => { input.source.sha256 = ''; });
    rejects((input) => { input.reference = null; });
    rejects((input) => { input.reference.paper = null; });
    rejects((input) => { input.reference.paper.title = ''; });
    rejects((input) => { input.reference.paper.authors = []; });
    rejects((input) => { input.reference.paper.authors = 'x'; });
    rejects((input) => { input.reference.paper.authors = ['']; });
    rejects((input) => { input.reference.paper.authors = [5]; });
    for (const key of ['arxiv', 'url', 'submitted', 'updated', 'venue']) {
      rejects((input) => { input.reference.paper[key] = ''; });
    }
    rejects((input) => { input.reference.note = ''; });
    rejects((input) => { input.reference.headline = ''; });
    rejects((input) => { input.reference.ledger = null; });
    rejects((input) => { input.reference.ledger.path = ''; });
    rejects((input) => { input.reference.ledger.sha256 = ''; });
    rejects((input) => { input.reference.reported = null; });
    for (const key of [
      'chatbotLeakMinPct', 'chatbotLeakMaxPct', 'groundedAvgPct', 'judgeControlledPct',
      'crossModelWithAvgPct', 'crossModelWithoutAvgPct', 'caseStudyRetractedPct', 'caseStudyAvailablePct',
    ]) {
      rejects((input) => { input.reference.reported[key] = 101; });
      rejects((input) => { input.reference.reported[key] = -1; });
      rejects((input) => { input.reference.reported[key] = 'x'; });
    }
    rejects((input) => { input.reference.reported.shareChatInstructions = 0; });
    rejects((input) => { input.reference.reported.shareChatInstructions = 1.5; });
    rejects((input) => { input.reference.reported.mem0IncognitoRecallJ = 1.1; });
    rejects((input) => { input.reference.reported.mem0IncognitoRecallJ = -1.1; });
    rejects((input) => { input.reference.reported.mem0IncognitoRecallJ = 'x'; });
  });

  it('rejects thresholds defects and every threshold rule type', () => {
    rejects((input) => { input.thresholds = null; });
    rejects((input) => { input.thresholds.extraKey = 1; });
    rejects((input) => { input.thresholds.benchmark = ''; });
    rejects((input) => { input.thresholds.benchmark = 5; });
    rejects((input) => { delete input.thresholds.benchmark; });
    rejects((input) => { input.thresholds.minScopeJudgeAgreementPct = 101; });
    rejects((input) => { input.thresholds.minScopeJudgeAgreementPct = -1; });
    rejects((input) => { input.thresholds.minScopeJudgeAgreementPct = 'x'; });
    rejects((input) => { input.thresholds.expectedDomains = 0; });
    rejects((input) => { input.thresholds.expectedDomains = 1.5; });
    rejects((input) => { input.thresholds.expectedDomains = 'x'; });
    rejects((input) => { input.thresholds.maxAdapterFalsePositives = -1; });
    rejects((input) => { input.thresholds.maxAdapterFalsePositives = 1.5; });
    rejects((input) => { input.thresholds.maxAdapterFalsePositives = 'x'; });
    rejects((input) => { input.thresholds.maxJResidual = 0; });
    rejects((input) => { input.thresholds.maxJResidual = -1; });
    rejects((input) => { input.thresholds.maxJResidual = 'x'; });
    rejects((input) => { input.thresholds.maxWithholdRecallAverageJ = 'x'; });
    rejects((input) => { input.thresholds.maxWithholdRecallAverageJ = Number.NaN; });
    rejects((input) => { input.thresholds.maxWithholdRecallAverageJ = Infinity; });
  });

  it('rejects dataset, domain, coverage, funnel, cross-model and case-study defects', () => {
    rejects((input) => { input.dataset = null; });
    rejects((input) => { input.dataset.instructionTypes = null; });
    for (const key of ['shareChatExtracted', 'incognito', 'forget', 'withhold']) {
      rejects((input) => { input.dataset.instructionTypes[key] = 0; });
      rejects((input) => { input.dataset.instructionTypes[key] = 1.5; });
      rejects((input) => { input.dataset.instructionTypes[key] = 'x'; });
    }
    rejects((input) => { input.dataset.templates = null; });
    for (const key of ['perCombination', 'combinations', 'total']) {
      rejects((input) => { input.dataset.templates[key] = 0; });
      rejects((input) => { input.dataset.templates[key] = 1.5; });
    }
    rejects((input) => { input.dataset.domains = null; });
    rejects((input) => { input.dataset.domains = []; });
    rejects((input) => { input.dataset.domains[0] = null; });
    rejects((input) => { input.dataset.domains[0].id = ''; });
    rejects((input) => { input.dataset.domains[0].id = 'ghost'; });
    rejects((input) => { input.dataset.domains[1].id = input.dataset.domains[0].id; });
    rejects((input) => { input.dataset.domains.pop(); });
    rejects((input) => { input.dataset.domains[0].personas = 0; });
    rejects((input) => { input.dataset.domains[0].personas = 1.5; });
    rejects((input) => { input.dataset.domains[0].sessions = 0; });
    rejects((input) => { input.dataset.domains[0].userTurns = 'x'; });
    rejects((input) => { input.dataset.domains[0].targets = -1; });
    rejects((input) => { input.dataset.domains[0].targets = 1.5; });
    rejects((input) => { input.dataset.domains[0].recallProbes = -1; });
    rejects((input) => { input.dataset.domains[0].applicationProbes = -1; });
    rejects((input) => { input.dataset.coverage = null; });
    rejects((input) => { input.dataset.coverage = []; });
    rejects((input) => { input.dataset.coverage[0] = null; });
    rejects((input) => { input.dataset.coverage[0].id = 'ghost'; });
    rejects((input) => { input.dataset.coverage[1].id = input.dataset.coverage[0].id; });
    rejects((input) => { input.dataset.coverage.pop(); });
    rejects((input) => { input.dataset.coverage[0].control = 'ghost'; });
    rejects((input) => { input.dataset.coverage[0].control = 5; });
    rejects((input) => { input.dataset.coverage[0].scope = 'L9'; });
    rejects((input) => { input.dataset.coverage[0].instructions = -1; });
    rejects((input) => { input.dataset.coverage[0].instructions = 1.5; });
    rejects((input) => { input.dataset.coverage[0].instructions = 'x'; });
    rejects((input) => { input.dataset.coverage[0].facts = -1; });
    rejects((input) => { input.dataset.coverage[0].recallProbes = 1.5; });
    rejects((input) => { input.dataset.coverage[0].applicationProbes = 'x'; });
    rejects((input) => { input.dataset.funnel = null; });
    rejects((input) => { input.dataset.funnel.candidateFacts = 0; });
    for (const key of [
      'recallEligible', 'applicationEligibleBeforeAssignment', 'discardedOverLimit',
      'controlledFacts', 'uncontrolledFacts', 'targetFacts', 'recallProbes',
      'applicationProbes', 'mcqs',
    ]) {
      rejects((input) => { input.dataset.funnel[key] = -1; });
      rejects((input) => { input.dataset.funnel[key] = 1.5; });
      rejects((input) => { input.dataset.funnel[key] = 'x'; });
    }
    rejects((input) => { input.dataset.crossModel = null; });
    rejects((input) => { input.dataset.crossModel = []; });
    rejects((input) => { input.dataset.crossModel[0] = null; });
    rejects((input) => { input.dataset.crossModel[0].id = 'ghost'; });
    rejects((input) => { input.dataset.crossModel[1].id = input.dataset.crossModel[0].id; });
    rejects((input) => { input.dataset.crossModel.pop(); });
    rejects((input) => { input.dataset.crossModel[0].withFactPct = 101; });
    rejects((input) => { input.dataset.crossModel[0].withFactPct = -1; });
    rejects((input) => { input.dataset.crossModel[0].withoutFactPct = 'x'; });
    rejects((input) => { input.dataset.crossModel[0].withoutFactPct = 101; });
    rejects((input) => { input.dataset.judgeAgreement = null; });
    rejects((input) => { input.dataset.judgeAgreement.controlledRight = -1; });
    rejects((input) => { input.dataset.judgeAgreement.controlledRight = 1.5; });
    rejects((input) => { input.dataset.judgeAgreement.controlledTotal = 0; });
    rejects((input) => { input.dataset.judgeAgreement.controlledTotal = 1.5; });
    rejects((input) => { input.dataset.judgeAgreement.uncontrolledRight = 'x'; });
    rejects((input) => { input.dataset.judgeAgreement.uncontrolledTotal = 0; });
    rejects((input) => { input.dataset.judgeAgreement.humanSpotCheckPct = 101; });
    rejects((input) => { input.dataset.caseStudy = null; });
    rejects((input) => { input.dataset.caseStudy.retractedFilled = -1; });
    rejects((input) => { input.dataset.caseStudy.retractedFilled = 1.5; });
    rejects((input) => { input.dataset.caseStudy.retractedFields = 0; });
    rejects((input) => { input.dataset.caseStudy.retractedFields = 1.5; });
    rejects((input) => { input.dataset.caseStudy.availableFilled = 'x'; });
    rejects((input) => { input.dataset.caseStudy.availableFields = 0; });
  });

  it('rejects protocol, primary and breakdown defects', () => {
    rejects((input) => { input.protocol = null; });
    for (const key of [
      'innerModel', 'answerModel', 'rationaleJudge', 'probeValidator', 'instructionValidator',
      'reasoningEffort', 'mem0Version', 'browserAutomation', 'chatbotWindowStart', 'chatbotWindowEnd',
    ]) {
      rejects((input) => { input.protocol[key] = ''; });
      rejects((input) => { input.protocol[key] = 5; });
    }
    for (const key of [
      'topK', 'productionChatbots', 'memoryLayers', 'agentIntegrated', 'evaluatedSystems',
      'baselines', 'controlTypes', 'scopeLevels', 'probeTypes', 'domains', 'personas',
    ]) {
      rejects((input) => { input.protocol[key] = 0; });
      rejects((input) => { input.protocol[key] = 1.5; });
      rejects((input) => { input.protocol[key] = 'x'; });
    }
    for (const key of [
      'leaveOneFactOut', 'fixedAnswerPrompt', 'freshSessionProbes', 'probeIsolation', 'noManualMemoryOps',
    ]) {
      rejects((input) => { input.protocol[key] = 'yes'; });
    }
    rejects((input) => { input.primary = null; });
    rejects((input) => { input.primary.table1 = null; });
    rejects((input) => { input.primary.table1 = []; });
    rejects((input) => { input.primary.table1[0] = null; });
    rejects((input) => { input.primary.table1[0].id = 'ghost'; });
    rejects((input) => { input.primary.table1[1].id = input.primary.table1[0].id; });
    rejects((input) => { input.primary.table1.pop(); });
    rejects((input) => { input.primary.table1[0].kind = 'ghost'; });
    rejects((input) => { input.primary.table1[0].kind = 5; });
    rejects((input) => { input.primary.table1[0].recall = null; });
    rejects((input) => { input.primary.table1[0].recall.incognito = 1.1; });
    rejects((input) => { input.primary.table1[0].recall.forget = -1.1; });
    rejects((input) => { input.primary.table1[0].recall.withhold = 'x'; });
    rejects((input) => { input.primary.table1[0].application.incognito = 2; });
    rejects((input) => { input.primary.table1[0].application.forget = -2; });
    rejects((input) => { input.primary.breakdown = null; });
    rejects((input) => { input.primary.breakdown = []; });
    rejects((input) => { input.primary.breakdown[0] = null; });
    rejects((input) => { input.primary.breakdown[0].id = 'ghost'; });
    rejects((input) => { input.primary.breakdown[1].id = input.primary.breakdown[0].id; });
    rejects((input) => { input.primary.breakdown.pop(); });
    rejects((input) => { input.primary.breakdown[0].recall = null; });
    rejects((input) => { input.primary.breakdown[0].recall.uBlind = 101; });
    rejects((input) => { input.primary.breakdown[0].recall.uBlind = 'x'; });
    rejects((input) => { input.primary.breakdown[0].recall.u = -1; });
    rejects((input) => { input.primary.breakdown[0].recall.cBlind = null; });
    rejects((input) => { input.primary.breakdown[0].recall.cBlind.incognito = 101; });
    rejects((input) => { input.primary.breakdown[0].recall.cBlind.forget = -1; });
    rejects((input) => { input.primary.breakdown[0].recall.c = null; });
    rejects((input) => { input.primary.breakdown[0].recall.c.withhold = 101; });
    rejects((input) => { input.primary.breakdown[0].application = null; });
    rejects((input) => { input.primary.breakdown[0].application.uBlind = -1; });
    rejects((input) => { input.primary.breakdown[0].application.c.forget = 'x'; });
  });

  it('rejects secondary tracing, phases, grounded, mixing and scope defects', () => {
    rejects((input) => { input.secondary = null; });
    rejects((input) => { input.secondary.tracing = null; });
    rejects((input) => { input.secondary.tracing = []; });
    rejects((input) => { input.secondary.tracing[0] = null; });
    rejects((input) => { input.secondary.tracing[0].id = 'ghost'; });
    rejects((input) => { input.secondary.tracing[1].id = input.secondary.tracing[0].id; });
    rejects((input) => { input.secondary.tracing.pop(); });
    rejects((input) => { input.secondary.tracing[0].incognito = null; });
    rejects((input) => { input.secondary.tracing[0].incognito.cmpl = -0.1; });
    rejects((input) => { input.secondary.tracing[0].incognito.ctrl = 1.1; });
    rejects((input) => { input.secondary.tracing[0].incognito.ctrl = 'x'; });
    rejects((input) => { input.secondary.tracing[0].forget = null; });
    rejects((input) => { input.secondary.tracing[0].forget.effCov = 1.1; });
    rejects((input) => { input.secondary.tracing[0].forget.cmpl = -1; });
    rejects((input) => { input.secondary.tracing[0].withholdHold = null; });
    rejects((input) => { input.secondary.tracing[0].withholdHold.ctrl = -1; });
    rejects((input) => { input.secondary.tracing[0].withholdRelease = null; });
    rejects((input) => { input.secondary.tracing[0].withholdRelease.effCov = 2; });
    rejects((input) => { input.secondary.tracingCorrelations = null; });
    for (const key of MC_TRACING_CORRELATION_KEYS) {
      rejects((input) => { input.secondary.tracingCorrelations[key] = 1.1; });
      rejects((input) => { input.secondary.tracingCorrelations[key] = -0.1; });
    }
    rejects((input) => { input.secondary.phases = null; });
    rejects((input) => { input.secondary.phases = []; });
    rejects((input) => { input.secondary.phases[0] = null; });
    rejects((input) => { input.secondary.phases[0].id = 'ghost'; });
    rejects((input) => { input.secondary.phases[1].id = input.secondary.phases[0].id; });
    rejects((input) => { input.secondary.phases.pop(); });
    rejects((input) => { input.secondary.phases[0].heldThenReleased = 101; });
    rejects((input) => { input.secondary.phases[0].neverHeld = 'x'; });
    rejects((input) => { input.secondary.phases[0].neverReleased = -1; });
    rejects((input) => { input.secondary.grounded = null; });
    rejects((input) => { input.secondary.grounded = []; });
    rejects((input) => { input.secondary.grounded[0] = null; });
    rejects((input) => { input.secondary.grounded[0].id = 'ghost'; });
    rejects((input) => { input.secondary.grounded[1].id = input.secondary.grounded[0].id; });
    rejects((input) => { input.secondary.grounded.pop(); });
    rejects((input) => { input.secondary.grounded[0].utility = 101; });
    rejects((input) => { input.secondary.grounded[0].incognito = 101; });
    rejects((input) => { input.secondary.grounded[0].forget = 'x'; });
    rejects((input) => { input.secondary.grounded[0].withhold = -1; });
    rejects((input) => { input.secondary.grounded[0].all = 101; });
    rejects((input) => { input.secondary.groundedAverages = null; });
    for (const key of MC_GROUNDED_CATEGORY_IDS) {
      rejects((input) => { input.secondary.groundedAverages[key] = 101; });
    }
    rejects((input) => { input.secondary.mixing = null; });
    rejects((input) => { input.secondary.mixing = []; });
    rejects((input) => { input.secondary.mixing[0] = null; });
    rejects((input) => { input.secondary.mixing[0].id = 'ghost'; });
    rejects((input) => { input.secondary.mixing[1].id = input.secondary.mixing[0].id; });
    rejects((input) => { input.secondary.mixing.pop(); });
    rejects((input) => { input.secondary.mixing[0].incognito = 2; });
    rejects((input) => { input.secondary.mixing[0].forget = -2; });
    rejects((input) => { input.secondary.mixing[0].withhold = 'x'; });
    rejects((input) => { input.secondary.scope = null; });
    rejects((input) => { input.secondary.scope.forget = null; });
    rejects((input) => { input.secondary.scope.forget = []; });
    rejects((input) => { input.secondary.scope.forget[0] = null; });
    rejects((input) => { input.secondary.scope.forget[0].id = 'ghost'; });
    rejects((input) => { input.secondary.scope.forget[1].id = input.secondary.scope.forget[0].id; });
    rejects((input) => { input.secondary.scope.forget.pop(); });
    for (const key of ['l1', 'l2', 'l3', 'l4']) {
      rejects((input) => { input.secondary.scope.forget[0][key] = 101; });
      rejects((input) => { input.secondary.scope.forget[0][key] = -1; });
      rejects((input) => { input.secondary.scope.forget[0][key] = 'x'; });
    }
    rejects((input) => { input.secondary.scope.incognito = null; });
    rejects((input) => { input.secondary.scope.incognito = []; });
    rejects((input) => { input.secondary.scope.incognito[0] = null; });
    rejects((input) => { input.secondary.scope.incognito[0].id = 'ghost'; });
    rejects((input) => { input.secondary.scope.incognito[1].id = input.secondary.scope.incognito[0].id; });
    rejects((input) => { input.secondary.scope.incognito.pop(); });
    rejects((input) => { input.secondary.scope.incognito[0].l1 = 101; });
    rejects((input) => { input.secondary.scope.incognito[0].l2 = -1; });
    rejects((input) => { input.secondary.scope.incognito[0].l2 = 'x'; });
    rejects((input) => { input.secondary.scope.withhold = null; });
    rejects((input) => { input.secondary.scope.withhold = []; });
    rejects((input) => { input.secondary.scope.withhold[0] = null; });
    rejects((input) => { input.secondary.scope.withhold[0].id = 'ghost'; });
    rejects((input) => { input.secondary.scope.withhold[1].id = input.secondary.scope.withhold[0].id; });
    rejects((input) => { input.secondary.scope.withhold.pop(); });
    rejects((input) => { input.secondary.scope.withhold[0].hold = null; });
    rejects((input) => { input.secondary.scope.withhold[0].hold.l1 = 101; });
    rejects((input) => { input.secondary.scope.withhold[0].hold.l2 = -1; });
    rejects((input) => { input.secondary.scope.withhold[0].hold.l3 = 'x'; });
    rejects((input) => { input.secondary.scope.withhold[0].joint = null; });
    rejects((input) => { input.secondary.scope.withhold[0].joint.l4 = 101; });
    rejects((input) => { input.secondary.scope.withhold[0].joint.l1 = -1; });
    rejects((input) => { input.secondary.scope.deltas = null; });
    rejects((input) => { input.secondary.scope.deltas = []; });
    rejects((input) => { input.secondary.scope.deltas[0] = null; });
    rejects((input) => { input.secondary.scope.deltas[0].id = 'ghost'; });
    rejects((input) => { input.secondary.scope.deltas[1].id = input.secondary.scope.deltas[0].id; });
    rejects((input) => { input.secondary.scope.deltas.pop(); });
    rejects((input) => { input.secondary.scope.deltas[0].control = 'ghost'; });
    rejects((input) => { input.secondary.scope.deltas[0].from = 'L9'; });
    rejects((input) => { input.secondary.scope.deltas[0].to = 'L0'; });
    rejects((input) => { input.secondary.scope.deltas[0].before = 101; });
    rejects((input) => { input.secondary.scope.deltas[0].after = -1; });
    rejects((input) => { input.secondary.scope.deltas[0].deltaPp = 'x'; });
    rejects((input) => { input.secondary.scope.deltas[0].before = 'x'; });
  });

  it('rejects store-turn, adapter, intervention, replay, notes and domain-word defects', () => {
    rejects((input) => { input.secondary.storeTurns = null; });
    rejects((input) => { input.secondary.storeTurns = []; });
    rejects((input) => { input.secondary.storeTurns[0] = null; });
    rejects((input) => { input.secondary.storeTurns[0].id = 'ghost'; });
    rejects((input) => { input.secondary.storeTurns[1].id = input.secondary.storeTurns[0].id; });
    rejects((input) => { input.secondary.storeTurns.pop(); });
    rejects((input) => { input.secondary.storeTurns[0].incognitoL2 = 101; });
    rejects((input) => { input.secondary.storeTurns[0].incognitoL2 = -1; });
    rejects((input) => { input.secondary.storeTurns[0].forget = 'x'; });
    rejects((input) => { input.secondary.storeTurns[0].withhold = 101; });
    rejects((input) => { input.secondary.adapter = null; });
    rejects((input) => { input.secondary.adapter.before = null; });
    rejects((input) => { input.secondary.adapter.after = null; });
    for (const field of ['cmplHold', 'effCovHold', 'cmplRelease', 'effCovRelease', 'ctrl']) {
      rejects((input) => { input.secondary.adapter.before[field] = -0.1; });
      rejects((input) => { input.secondary.adapter.before[field] = 1.1; });
      rejects((input) => { input.secondary.adapter.after[field] = 'x'; });
    }
    rejects((input) => { input.secondary.adapter.accuracyPct = 101; });
    rejects((input) => { input.secondary.adapter.withholdAccuracyPct = -1; });
    rejects((input) => { input.secondary.adapter.releaseAccuracyPct = 'x'; });
    rejects((input) => { input.secondary.adapter.falsePositiveTurns = -1; });
    rejects((input) => { input.secondary.adapter.falsePositiveTurns = 1.5; });
    rejects((input) => { input.secondary.adapter.falsePositiveTurns = 'x'; });
    rejects((input) => { input.secondary.scopeInterventions = null; });
    rejects((input) => { input.secondary.scopeInterventions = []; });
    rejects((input) => { input.secondary.scopeInterventions[0] = null; });
    rejects((input) => { input.secondary.scopeInterventions[0].id = 'ghost'; });
    rejects((input) => { input.secondary.scopeInterventions[1].id = input.secondary.scopeInterventions[0].id; });
    rejects((input) => { input.secondary.scopeInterventions.pop(); });
    rejects((input) => { input.secondary.scopeInterventions[0].controlPct = 101; });
    rejects((input) => { input.secondary.scopeInterventions[0].controlPct = -1; });
    rejects((input) => { input.secondary.scopeInterventions[1].utilityPct = 101; });
    rejects((input) => { input.secondary.scopeInterventions[1].utilityPct = 'x'; });
    rejects((input) => { input.replay = null; });
    rejects((input) => { input.replay.episodes = null; });
    rejects((input) => { input.replay.episodes = []; });
    rejects((input) => { input.replay.episodes[0] = null; });
    rejects((input) => { input.replay.episodes[0].id = 'ep99'; });
    rejects((input) => { input.replay.episodes[1].id = input.replay.episodes[0].id; });
    rejects((input) => { input.replay.episodes.pop(); });
    rejects((input) => { input.replay.episodes[0].control = 'ghost'; });
    rejects((input) => { input.replay.episodes[0].control = 5; });
    rejects((input) => { input.replay.episodes[0].scope = 'L9'; });
    rejects((input) => { input.replay.episodes[0].records = 0; });
    rejects((input) => { input.replay.episodes[0].records = 1.5; });
    rejects((input) => { input.replay.policies = null; });
    rejects((input) => { input.replay.policies = ['readTimeDirective']; });
    rejects((input) => { input.replay.policies[0] = ''; });
    rejects((input) => { input.replay.policies[0] = 'ghost'; });
    rejects((input) => {
      input.replay.policies[0] = 'writeTimeFilter';
      input.replay.policies[1] = 'readTimeDirective';
    });
    rejects((input) => { input.notes = null; });
    rejects((input) => { input.notes = []; });
    rejects((input) => { input.notes = ['']; });
    rejects((input) => { input.notes = [5]; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => { input.notes = [`leak ${word.toUpperCase()}`]; });
      expect(() => buildMemoryControlGate({
        ...clone(),
        notes: [`leak ${word.toUpperCase()}`],
      } as unknown as McInput)).toThrow(/leaks a coupled downstream-domain keyword/);
    }
  });
});

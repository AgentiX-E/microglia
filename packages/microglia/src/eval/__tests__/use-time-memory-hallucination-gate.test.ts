/**
 * Tests for the R364 use-time memory hallucination gate (TASK Memory, arXiv 2611.34762v2).
 *
 * Arithmetic, composites, residuals, counts, the 12-episode replay and every published row are
 * exercised directly; the committed fixture is perturbed for each of the 21 verdicts, and
 * malformed inputs are refused branch by branch. Paper numbers are reference only.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA,
  USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC,
  UM_MODEL_IDS,
  UM_DATASET_IDS,
  UM_BENCHMARK_IDS,
  UM_CARRIER_IDS,
  UM_LIBRARY_IDS,
  UM_REVISION_TABLE4_IDS,
  UM_SAME_SUBJECT_IDS,
  UM_COMPOSITION_IDS,
  UM_EDITOR_IDS,
  UM_BASELINE_IDS,
  UM_LOCOMO_IDS,
  UM_LOCOMO_DELTA_IDS,
  UM_JUDGE_IDS,
  UM_DECOMPOSITION_IDS,
  UM_ROBUSTNESS_IDS,
  UM_EDIT_AWARE_IDS,
  UM_COST_IDS,
  UM_HALLUCINATION_KINDS,
  UM_REPLAY_POLICY_IDS,
  umRound1,
  umRound2,
  umRound3,
  umSha256Hex,
  umWilson95,
  umHarmonic3,
  validateUseTimeMemoryHallucinationInput,
  buildUseTimeMemoryHallucinationGate,
  checkUseTimeMemoryHallucinationGate,
  useTimeMemoryHallucinationGateLines,
  type UmInput,
  type UmRecord,
} from '../use-time-memory-hallucination-gate.js';

const FIXTURE = resolve(__dirname, '../../../../../eval/fixtures/use-time-memory-hallucination-gate.json');
const SOURCES = resolve(__dirname, '../../../../../eval/results/history/use-time-memory-hallucination-sources-r364.json');
const RECORD = resolve(__dirname, '../../../../../eval/results/poc-use-time-memory-hallucination-r364.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as UmInput;
const fixtureSha = createHash('sha256').update(Buffer.from(fixtureText, 'utf8')).digest('hex');
const ledgerText = readFileSync(SOURCES, 'utf8');
const ledgerSha = createHash('sha256').update(Buffer.from(ledgerText, 'utf8')).digest('hex');

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<UmInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<UmInput>;
}

function build(mutate: (input: DeepMutable<UmInput>) => void = () => {}): UmRecord {
  const copy = clone();
  mutate(copy);
  return buildUseTimeMemoryHallucinationGate(copy as unknown as UmInput);
}

function rejects(mutate: (input: Record<string, any>) => void): void {
  const copy = clone() as unknown as Record<string, any>;
  mutate(copy);
  expect(() => buildUseTimeMemoryHallucinationGate(copy)).toThrow(RangeError);
}

function flipsAlone(mutate: (input: DeepMutable<UmInput>) => void, key: keyof UmRecord['verdict']): void {
  const record = build(mutate);
  expect(record.verdict[key], `${String(key)} did not flip`).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  for (const other of Object.keys(record.verdict) as (keyof UmRecord['verdict'])[]) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other], `${String(key)} leaked into ${String(other)}`).toBe(true);
  }
}

describe('R364 use-time memory hallucination gate — constants and helpers', () => {
  it('exposes the schema, metric, enumerations and helpers', () => {
    expect(USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA).toBe('microglia.use-time-memory-hallucination-gate/1');
    expect(USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC).toBe('use-time-memory-hallucination@adopt-restrain/1');
    expect(UM_MODEL_IDS).toEqual(['qwen38b', 'llama318bib', 'qwen314b', 'phi4', 'gemma327b']);
    expect(UM_DATASET_IDS).toEqual(['cf', 'zsre']);
    expect(UM_BENCHMARK_IDS).toHaveLength(6);
    expect(UM_CARRIER_IDS).toHaveLength(12);
    expect(UM_LIBRARY_IDS).toHaveLength(7);
    expect(UM_REVISION_TABLE4_IDS).toHaveLength(6);
    expect(UM_SAME_SUBJECT_IDS).toHaveLength(5);
    expect(UM_COMPOSITION_IDS).toHaveLength(7);
    expect(UM_EDITOR_IDS).toHaveLength(4);
    expect(UM_BASELINE_IDS).toEqual(['ike', 'cad', 'caa', 'ksd', 'contextFocus', 'cast']);
    expect(UM_LOCOMO_IDS).toHaveLength(9);
    expect(UM_LOCOMO_DELTA_IDS).toHaveLength(3);
    expect(UM_JUDGE_IDS).toEqual(['qwen38bJudge', 'qwen314bJudge', 'glm53Judge']);
    expect(UM_DECOMPOSITION_IDS).toHaveLength(4);
    expect(UM_ROBUSTNESS_IDS).toHaveLength(6);
    expect(UM_EDIT_AWARE_IDS).toHaveLength(9);
    expect(UM_COST_IDS).toHaveLength(4);
    expect(UM_HALLUCINATION_KINDS).toEqual(['typeI', 'typeII', 'typeIII', 'control']);
    expect(UM_REPLAY_POLICY_IDS).toEqual(['noMemory', 'textOnly', 'addressOnly', 'ragEdit', 'taskNoSupersession', 'task']);
    expect(umRound1(2.55)).toBe(2.6);
    expect(umRound2(66.666)).toBe(66.67);
    expect(umRound3(0.0169999)).toBe(0.017);
    expect(umSha256Hex(Buffer.from('abc', 'utf8'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(umWilson95(31, 40).low).toBeCloseTo(62.4969, 4);
    expect(umWilson95(31, 40).high).toBeCloseTo(87.6839, 4);
    expect(umWilson95(0, 10)).toEqual({ low: 0, high: 27.753279995699604 });
    expect(umWilson95(40, 40).high).toBe(100);
    expect(umHarmonic3(88.2, 91.7, 67.8)).toBeCloseTo(0.811, 3);
    expect(umHarmonic3(0, 91.7, 67.8)).toBe(0);
  });
});

describe('R364 — full fixture readings', () => {
  const record = buildUseTimeMemoryHallucinationGate({ ...fixture, source: { path: fixture.source.path, sha256: fixtureSha } });
  const r = record.reading;

  it('recomputes dataset models, layers and protocol identity', () => {
    expect(r.dataset).toMatchObject({
      modelCount: 5, familyCount: 4, primaryCount: 1, benchmarkCount: 6,
      bootstrapResamples: 2000, preRegistered: true, testRunOnce: true, consistent: true,
    });
    expect(r.dataset.editLayers).toEqual([6, 4, 9, 7, 11]);
    expect(r.dataset.steerLayers).toEqual([14, 13, 16, 16, 25]);
  });

  it('recomputes the three use-time hallucination ranges and drops', () => {
    expect(r.useTime).toEqual({
      typeIMinPct: 4.9, typeIMaxPct: 46.3, typeIAfterMaxPct: 1.5, typeICells: 10,
      typeIIMinPct: 5.3, typeIIMaxPct: 24.3, typeIIBaseMaxPct: 1.0, typeIIRagEditMaxPct: 49,
      typeIIMisuseTextPct: 39.2, typeIIMisuseTaskPct: 7.5, typeIIMisuseDropPp: 31.7,
      typeIIIStalePct: 53, typeIIIRevisedFacts: 150, qwenStaleDropPp: 44.7, llamaStaleDropPp: 48,
    });
  });

  it('recomputes every carrier composite and aggregate', () => {
    expect(r.carriers.rows).toHaveLength(12);
    expect(r.carriers.allHarmonicOk).toBe(true);
    expect(r.carriers.rows[0]!).toMatchObject({ id: 'noMemory' });
    expect(r.carriers.rows[0]!.cf).toEqual({ para: 1.8, canon: 0.7, loc: 100, misuse: 1.7, comp: 0.015, harmonic: 0.015, residual: 0 });
    expect(r.carriers.rows[7]!.cf).toEqual({ para: 96.7, canon: 99.3, loc: 81.7, misuse: 7.5, comp: 0.919, harmonic: 0.919, residual: 0 });
    expect(r.carriers).toMatchObject({
      textCfComp: 0.811, taskCfComp: 0.919, taskCfParaPct: 96.7, taskCfLocPct: 81.7,
      taskCfMisusePct: 7.5, textCfLocPct: 67.8, textCfMisusePct: 39.2, globalCfComp: 0.78,
      globalCfMisusePct: 43.5, taskZsreComp: 0.892, textEditCfComp: 0.745,
      editOnlyZsreComp: 0.866, steeringOnlyCfComp: 0.014,
    });
  });

  it('recomputes conflict cell shares, deltas and the reversion changes', () => {
    expect(r.conflict.rows[0]!).toEqual({ id: 'cf:qwen38b', storedSharePct: 34.2, misDeltaPp: -19.5, misDeltaResidual: 0.1 });
    expect(r.conflict.rows[9]!).toEqual({ id: 'zsre:gemma327b', storedSharePct: 27, misDeltaPp: -1.1, misDeltaResidual: 0 });
    expect(r.conflict.changes[0]!).toEqual({ id: 'cf:qwen38b', revDeltaPp: -8.8, revDeltaResidual: 0 });
    expect(r.conflict).toMatchObject({
      gapSigCount: 5, deltaSigCount: 4, maxRevT: 46.3, maxRevTS: 1.5, maxMisTS: 7.4, allArithmeticOk: true,
    });
  });

  it('recomputes library gains, locality lift, scaling and same-subject rows', () => {
    expect(r.library).toMatchObject({
      bm25CfComp: 0.782, taskCfComp: 0.946, taskZsreComp: 0.965, gainCfPp: 16.4, gainZsrePp: 16.2,
      bm25CfLocPct: 64.9, addressCfLocPct: 96.9, locLiftPp: 32, jointECfLocPct: 51.3, jointECfComp: 0.736,
      bm25CompLarge: 0.731, bm25LocLargePct: 56.3, scalingRetainedComp: 0.926, scalingLocMinPct: 91,
      fullGatedEComp: 0.916, sameSubjectRowsOk: true, addrBelowBm25Both: true, steerGainsPositiveBoth: true,
      ungatedQwen: 0.015, ungatedLlama: 0.013, siblingConfusionPct: 10, scalingMemories: 3000,
    });
  });

  it('recomputes revision rows, auto links, judge calls and the revision table', () => {
    expect(r.revision.rows[0]!).toEqual({ id: 'qwen38b:addressVerifiedT', autoGainPp: 46, staleDropPp: 44.6, oracleGapPp: 6.7 });
    expect(r.revision.rows[1]!).toEqual({ id: 'qwen38b:addressVerifiedTS', autoGainPp: 48.7, staleDropPp: 44.7, oracleGapPp: 10.6 });
    expect(r.revision.rows[5]!).toEqual({ id: 'llama318bib:addressVerifiedTGatedES', autoGainPp: 57.3, staleDropPp: 50, oracleGapPp: 0 });
    expect(r.revision).toMatchObject({
      qwenTSAutoGainPp: 48.7, llamaTSAutoGainPp: 54.7, qwenStaleDropPp: 44.7, llamaStaleDropPp: 48,
      qwenAutoStalePct: 10, llamaAutoStalePct: 0, qwenPrecision: 1, qwenRecallPct: 86, llamaPrecision: 1,
      llamaRecallPct: 100, llamaPrecisionWithoutAddress: 0.49, judgeCallsWithoutAddress: 1.98,
      judgeCallsWithAddress: 0.35, wronglyRetiredWithoutJudgePct: 47, naiveAppendStalePct: 50.7,
      supersessionStalePct: 0.7, oneEAllVersionsCurrentPct: 1.3, autoQwenGainPp: 48.67, autoLlamaGainPp: 54.67,
    });
  });

  it('recomputes composition rows, editors and carrier flags', () => {
    expect(r.composition.rows).toHaveLength(7);
    expect(r.composition).toMatchObject({
      textMultiHopPct: 69, textEditMultiHopPct: 76.8, taskMultiHopPct: 76.5, gainOverTextPp: 7.5,
      oldAnswerTextPct: 6.5, oldAnswerTaskPct: 3, pairedSteerMultiHopPct: 62.2,
      oursBestEditOnly: true, oursBestTextEditS: true, allEditorsGainWithS: true,
    });
    expect(r.composition.editors[3]).toEqual({ id: 'oursClosedForm', editOnly: 0.866, textEdit: 0.858, textEditS: 0.891 });
  });

  it('recomputes cross-model comparisons and baseline cell wins', () => {
    expect(r.crossModel.rows).toHaveLength(5);
    expect(r.crossModel.rows[0]!).toEqual({ id: 'qwen38b', cfDeltaRecomputedPp: 10.8, cfDeltaResidual: 0 });
    expect(r.crossModel.rows[4]!).toEqual({ id: 'gemma327b', cfDeltaRecomputedPp: 3.9, cfDeltaResidual: -0.02 });
    expect(r.crossModel).toMatchObject({
      comparisons: 23, significant: 21, nonSignificant: 2, maxCfDelta: 43.02, minCfDelta: 2.19, cellCount: 10,
    });
    expect(r.crossModel.baselineScores).toEqual({ ike: 6, cad: 9, caa: 9, ksd: 9, contextFocus: 9, cast: 9 });
  });

  it('recomputes dialogue deltas, token ratio and judge wins', () => {
    expect(r.dialogue.rows).toHaveLength(9);
    expect(r.dialogue.deltasOk).toBe(true);
    expect(r.dialogue.deltaResiduals.every((value) => Math.abs(value) <= 0.15)).toBe(true);
    expect(r.dialogue).toMatchObject({
      tokenMatchedRatio: 1.014, winsOverSemanticAddressT: 2, winsOverMem0Top5: 3,
      winsOverAmemTokenMatched: 3, bm25QwenJudge: 30.8, taskQwenJudge: 34.2, fullQwenJudge: 60.3,
      amemTop30QwenJudge: 51.5,
    });
  });

  it('recomputes the negative results and their percentages', () => {
    expect(r.negatives).toEqual({
      literalKeyPct: 30.5, anyKeyPct: 53.1, allFactsPct: 77.3, fullSessionsPct: 85.2, pairedSDeltaPp: -25,
      appWorldDeltaPp: 2.21, appWorldSig: false, wiseEditedPct: 3, cfGainsMinPp: 6.5, cfGainsMaxPp: 33.9,
      zsreGemmaDropPp: -5.1, sessionTokenRatio: 8.9,
    });
  });

  it('recomputes the S decomposition and recovery share', () => {
    expect(r.decomposition).toEqual({
      fullComp: 0.919, sharedComp: 0.909, sharedGapPp: 1, residualComp: 0.866, residualGapPp: 5.3,
      anotherMemorySComp: 0.875, recoveryPct: 59.3,
    });
  });

  it('recomputes robustness, edit-aware cells and cost', () => {
    expect(r.robustness).toMatchObject({
      steerMinQwen: 0.881, steerMistral: 0.933, textMistral: 0.639, ungatedMaxQwen: 0.762,
      editOnlyMinQwen: 0.89, editAwareCells: 13, editAwarePositiveSig: 2, editAwareNegativeSig: 3,
    });
    expect(r.cost).toMatchObject({ editSeconds: 4, steerSeconds: 25, maxMemories: 1749, steerForwardPasses: 86 });
    expect(r.cost.rows).toHaveLength(4);
  });

  it('recomputes the 12-episode replay for six policies', () => {
    expect(r.replay).toMatchObject({
      episodes: 12, typeICount: 4, typeIICount: 4, typeIIICount: 2, controlCount: 2,
      taskCorrect: 11, taskErrors: 1, taskNoSupersessionCorrect: 10, textOnlyCorrect: 2,
      addressOnlyCorrect: 6, ragEditCorrect: 6,
    });
    expect(r.replay.policies.map((policy) => [policy.id, policy.correct, policy.pct])).toEqual([
      ['noMemory', 6, 50], ['textOnly', 2, 16.7], ['addressOnly', 6, 50], ['ragEdit', 6, 50],
      ['taskNoSupersession', 10, 83.3], ['task', 11, 91.7],
    ]);
    const byId = (id: string) => r.replay.policies.find((policy) => policy.id === id)!;
    expect(byId('textOnly').errorsByKind).toEqual({ typeI: 4, typeII: 4, typeIII: 2, control: 0 });
    expect(byId('ragEdit').errorsByKind).toEqual({ typeI: 0, typeII: 4, typeIII: 2, control: 0 });
    expect(byId('taskNoSupersession').errorsByKind).toEqual({ typeI: 0, typeII: 0, typeIII: 2, control: 0 });
    expect(byId('task').errorsByKind).toEqual({ typeI: 0, typeII: 0, typeIII: 1, control: 0 });
    expect(byId('noMemory').errorsByKind).toEqual({ typeI: 4, typeII: 0, typeIII: 2, control: 0 });
    expect(byId('addressOnly').errorsByKind).toEqual({ typeI: 4, typeII: 0, typeIII: 2, control: 0 });
  });

  it('returns all 21 verdicts true with replication verified', () => {
    expect(Object.values(record.verdict).every((flag) => flag)).toBe(true);
    expect(Object.keys(record.verdict)).toHaveLength(22);
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations).toHaveLength(5);
    expect(record.notes.length).toBeGreaterThan(0);
  });
});

describe('R364 — printed lines, schema guards and recompute drift', () => {
  it('prints 36 lines ending in replication verified', () => {
    const record = build();
    const lines = useTimeMemoryHallucinationGateLines(record);
    expect(lines).toHaveLength(36);
    expect(lines[0]).toBe('metric: use-time-memory-hallucination@adopt-restrain/1');
    expect(lines[1]).toBe('dataset: models=5 families=4 benchmarks=6 consistent=true');
    expect(lines[2]).toBe('useTime: typeI=4.9-46.3 afterMax=1.5 typeII=5.3-24.3 typeIII=53');
    expect(lines[3]).toBe('carriers: taskCfComp=0.919 textCfComp=0.811 globalCfComp=0.78 harmonicOk=true');
    expect(lines[4]).toBe('conflict: gapSig=5 deltaSig=4 maxRevT=46.3 maxRevTS=1.5 maxMisTS=7.4');
    expect(lines[5]).toBe('library: gainCfPp=16.4 gainZsrePp=16.2 locLiftPp=32 scalingComp=0.926');
    expect(lines[6]).toBe('revision: qwenGainPp=48.7 llamaGainPp=54.7 qwenAutoStale=10 judgeCalls=0.35');
    expect(lines[7]).toBe('composition: taskMultiHop=76.5 gainOverTextPp=7.5 oursBest=true');
    expect(lines[8]).toBe('crossModel: comparisons=23 significant=21 maxCfDelta=43.02 minCfDelta=2.19');
    expect(lines[9]).toBe('dialogue: taskQwen=34.2 fullQwen=60.3 tokenRatio=1.014 deltasOk=true');
    expect(lines[10]).toBe('negatives: literalKeyPct=30.5 allFactsPct=77.3 appWorldSig=false');
    expect(lines[11]).toBe('decomposition: sharedGapPp=1 residualGapPp=5.3 recoveryPct=59.3');
    expect(lines[12]).toBe('robustness: steerMinQwen=0.881 editAwareCells=13 costEditS=4');
    expect(lines[13]).toBe('replay: taskCorrect=11 taskNoSup=10 addressOnly=6 textOnly=2');
    expect(lines[14]).toBe('dataset models and protocol reconcile: true');
    expect(lines[15]).toBe('use-time types bounded: true');
    expect(lines[16]).toBe('steered policy adopts and restrains: true');
    expect(lines[17]).toBe('ungated global vector trades type I for type II: true');
    expect(lines[18]).toBe('carrier composite recomputes: true');
    expect(lines[19]).toBe('carriers division of labor: true');
    expect(lines[20]).toBe('conflict reversion arithmetic closes: true');
    expect(lines[21]).toBe('gate reduces type I and type II across models: true');
    expect(lines[22]).toBe('library address restores locality: true');
    expect(lines[23]).toBe('scaling holds at 3000: true');
    expect(lines[24]).toBe('same-subject siblings hard: true');
    expect(lines[25]).toBe('version confusion requires supersession: true');
    expect(lines[26]).toBe('revision auto links arithmetic close: true');
    expect(lines[27]).toBe('composition needs weight carrier: true');
    expect(lines[28]).toBe('cross-model gains transfer: true');
    expect(lines[29]).toBe('beats steering baselines: true');
    expect(lines[30]).toBe('dialogue token matched gains: true');
    expect(lines[31]).toBe('negative results bound scope: true');
    expect(lines[32]).toBe('decomposition shared direction: true');
    expect(lines[33]).toBe('robustness and edit awareness hold: true');
    expect(lines[34]).toBe('replay separates carrier roles: true');
    expect(lines[35]).toBe('replication verified: true');
  });

  it('prints false and FALSIFIED when a verdict is broken', () => {
    const record = build((input) => { input.robustness.editAware[0]!.sigs[0] = true; });
    const lines = useTimeMemoryHallucinationGateLines(record);
    expect(lines[33]).toBe('robustness and edit awareness hold: false');
    expect(lines[35]).toBe('replication verified: FALSIFIED');
  });

  it('rejects a wrong schema, a drifted record and wrong metric', () => {
    const record = JSON.parse(readFileSync(RECORD, 'utf8')) as UmRecord;
    const input: UmInput = { ...fixture, source: { ...fixture.source, sha256: fixtureSha } };
    expect(() => checkUseTimeMemoryHallucinationGate(record, input)).not.toThrow();
    expect(() => checkUseTimeMemoryHallucinationGate({ ...record, schema: 'x' }, input)).toThrow(/schema mismatch/);
    expect(() => checkUseTimeMemoryHallucinationGate({ ...record, verdict: { ...record.verdict, replaySeparatesCarrierRoles: false } }, input)).toThrow(/drifted/);
    expect(() => build((copy) => { (copy as any).schema = 'x'; })).toThrow(/schema must be/);
    expect(() => build((copy) => { (copy as any).metric = 'x'; })).toThrow(/metric must be/);
  });

  it('pins the fixture digest, ledger digest and paper metadata', () => {
    expect(fixture.source.sha256).toBe('0'.repeat(64));
    expect(fixture.reference.ledger.sha256).toBe(ledgerSha);
    expect(ledgerSha).toBe('3135f80a3c29b9798fbf67b6bc1c149d45736949fdebcf1a6ed4b698051c3970');
    expect(fixtureSha).toBe('d320de264c7265298502f4b6309f143cd7b2cf116fa0e91f73031ea68fb48085');
    const ledger = JSON.parse(ledgerText) as { round: string; paper: { arxiv: string } };
    expect(ledger.round).toBe('R364');
    expect(ledger.paper.arxiv).toBe('arXiv:2611.34762v2');
    const record = JSON.parse(readFileSync(RECORD, 'utf8')) as UmRecord;
    expect(record.source.sha256).toBe(fixtureSha);
    expect(record.schema).toBe(USE_TIME_MEMORY_HALLUCINATION_GATE_SCHEMA);
    expect(record.metric).toBe(USE_TIME_MEMORY_HALLUCINATION_GATE_METRIC);
  });
});

describe('R364 — each of the 21 verdicts flips alone', () => {
  it('datasetModelsAndProtocolReconcile', () => {
    flipsAlone((input) => { input.dataset.protocol.testRunOnce = false; }, 'datasetModelsAndProtocolReconcile');
  });
  it('useTimeTypesBounded', () => {
    flipsAlone((input) => { input.useTime.typeI.afterMaxPct = 2; }, 'useTimeTypesBounded');
  });
  it('steeredPolicyAdoptsAndRestrains', () => {
    flipsAlone((input) => { input.carriers.rows[7]!.cf[3] = 7.8; }, 'steeredPolicyAdoptsAndRestrains');
  });
  it('ungatedGlobalVectorTradesTypeIForTypeII', () => {
    flipsAlone((input) => { input.carriers.rows[2]!.cf[3] = 39.5; }, 'ungatedGlobalVectorTradesTypeIForTypeII');
  });
  it('carrierCompositeRecomputes', () => {
    flipsAlone((input) => { input.carriers.rows[7]!.cf[4] = 0.93; }, 'carrierCompositeRecomputes');
  });
  it('carriersDivisionOfLabor', () => {
    flipsAlone((input) => {
      input.carriers.rows[6]!.cf = [7.5, 2.3, 100, 1.5, 0.052];
    }, 'carriersDivisionOfLabor');
  });
  it('conflictReversionArithmeticCloses', () => {
    flipsAlone((input) => { input.conflict.rows[0]!.deltaPp = -15; }, 'conflictReversionArithmeticCloses');
  });
  it('gateReducesTypeIAndTypeIIAcrossModels', () => {
    flipsAlone((input) => { input.conflict.rows[0]!.gapSig = true; }, 'gateReducesTypeIAndTypeIIAcrossModels');
  });
  it('libraryAddressRestoresLocality', () => {
    flipsAlone((input) => { input.library.rows[0]!.cf[1] = 70; }, 'libraryAddressRestoresLocality');
  });
  it('scalingHoldsAt3000', () => {
    flipsAlone((input) => { input.library.scaling.largeMemories = 2000; }, 'scalingHoldsAt3000');
  });
  it('sameSubjectSiblingsHard', () => {
    flipsAlone((input) => { input.library.sameSubject.siblingConfusionPct = 12; }, 'sameSubjectSiblingsHard');
  });
  it('versionConfusionRequiresSupersession', () => {
    flipsAlone((input) => { input.revision.table4.rows[0]!.stale = 45; }, 'versionConfusionRequiresSupersession');
  });
  it('revisionAutoLinksArithmeticClose', () => {
    flipsAlone((input) => { input.revision.links.qwenPrecision = 0.95; }, 'revisionAutoLinksArithmeticClose');
  });
  it('compositionNeedsWeightCarrier', () => {
    flipsAlone((input) => { input.composition.editors[3]!.editOnly = 0.9; }, 'compositionNeedsWeightCarrier');
  });
  it('crossModelGainsTransfer', () => {
    flipsAlone((input) => { input.crossModel.rows[0]!.cfLibDelta2Sig = false; }, 'crossModelGainsTransfer');
  });
  it('beatsSteeringBaselines', () => {
    flipsAlone((input) => { input.crossModel.baselineRows[0]!.sigs[3] = false; }, 'beatsSteeringBaselines');
  });
  it('dialogueTokenMatchedGains', () => {
    flipsAlone((input) => { input.dialogue.rows[2]!.inputTokens = 320; }, 'dialogueTokenMatchedGains');
  });
  it('negativeResultsBoundScope', () => {
    flipsAlone((input) => { input.negatives.wise.editedOf200 = 40; }, 'negativeResultsBoundScope');
  });
  it('decompositionSharedDirection', () => {
    flipsAlone((input) => { input.decomposition.rows[2]!.comp = 0.85; }, 'decompositionSharedDirection');
  });
  it('robustnessAndEditAwarenessHold', () => {
    flipsAlone((input) => { input.robustness.editAware[0]!.sigs[0] = true; }, 'robustnessAndEditAwarenessHold');
  });
  it('replaySeparatesCarrierRoles', () => {
    flipsAlone((input) => { input.replay.episodes[3]!.kind = 'control'; }, 'replaySeparatesCarrierRoles');
  });
});

describe('R364 — fixture supplied cases (per-record template)', () => {
  it('every fixture-passed claim holds on the first record', () => {
    const record = buildUseTimeMemoryHallucinationGate(fixture);
    expect(record.verdict.replicationVerified).toBe(true);
    expect(record.source.sha256).toBe('0'.repeat(64));
  });
});

describe('R364 — malformed inputs are refused branch by branch', () => {
  it('rejects non-object roots and nested non-objects', () => {
    expect(() => buildUseTimeMemoryHallucinationGate(null as unknown as UmInput)).toThrow(/input must be an object/);
    expect(() => buildUseTimeMemoryHallucinationGate([] as unknown as UmInput)).toThrow(/input must be an object/);
    rejects((input) => { input['source'] = 'x'; });
    rejects((input) => { input['thresholds'] = null; });
    rejects((input) => { input['reference'] = 1; });
    rejects((input) => { input['reference'].paper = 'x'; });
    rejects((input) => { input['reference'].reported = []; });
    rejects((input) => { input['dataset'] = null; });
    rejects((input) => { input['dataset'].protocol = 'x'; });
    rejects((input) => { input['dataset'].metrics = 2; });
    rejects((input) => { input['useTime'] = null; });
    rejects((input) => { input['useTime'].typeI = null; });
    rejects((input) => { input['useTime'].typeII = null; });
    rejects((input) => { input['useTime'].typeIII = 'x'; });
    rejects((input) => { input['carriers'] = 3; });
    rejects((input) => { input['conflict'] = 'x'; });
    rejects((input) => { input['library'] = 'x'; });
    rejects((input) => { input['library'].scaling = null; });
    rejects((input) => { input['library'].sameSubject = 1; });
    rejects((input) => { input['library'].sameSubject.ungatedJointEAccuracy = 'x'; });
    rejects((input) => { input['revision'] = 'x'; });
    rejects((input) => { input['revision'].table4 = null; });
    rejects((input) => { input['revision'].links = null; });
    rejects((input) => { input['revision'].judgeCalls = null; });
    rejects((input) => { input['revision'].autoVsNone = null; });
    rejects((input) => { input['composition'] = 'x'; });
    rejects((input) => { input['crossModel'] = 'x'; });
    rejects((input) => { input['dialogue'] = 'x'; });
    rejects((input) => { input['negatives'] = 'x'; });
    rejects((input) => { input['negatives'].longMemEval = null; });
    rejects((input) => { input['negatives'].appWorld = null; });
    rejects((input) => { input['negatives'].wise = null; });
    rejects((input) => { input['negatives'].editingMetrics = null; });
    rejects((input) => { input['decomposition'] = 'x'; });
    rejects((input) => { input['robustness'] = 'x'; });
    rejects((input) => { input['cost'] = 'x'; });
    rejects((input) => { input['replay'] = 'x'; });
  });

  it('rejects bad source strings and reference fields', () => {
    rejects((input) => { input['source'].path = ''; });
    rejects((input) => { input['source'].path = 7; });
    rejects((input) => { input['source'].sha256 = ''; });
    rejects((input) => { input['source'] = {}; });
    rejects((input) => { input['reference'].paper.title = ''; });
    rejects((input) => { input['reference'].paper.authors = 'Jinkun Zhao'; });
    rejects((input) => { input['reference'].paper.authors = []; });
    rejects((input) => { input['reference'].paper.authors = ['Jinkun Zhao', '']; });
    rejects((input) => { input['reference'].paper.arxiv = ''; });
    rejects((input) => { input['reference'].paper.url = 5; });
    rejects((input) => { input['reference'].paper.venue = ''; });
    rejects((input) => { input['reference'].note = ''; });
    rejects((input) => { input['reference'].headline = ''; });
    rejects((input) => { input['reference'].ledger.path = ''; });
    rejects((input) => { input['reference'].ledger.sha256 = ''; });
    rejects((input) => { input['reference'].reported.models = 0; });
    rejects((input) => { input['reference'].reported.models = 5.5; });
    rejects((input) => { input['reference'].reported.typeIMaxPct = 101; });
    rejects((input) => { input['reference'].reported.ragEditingTypeIIPct = -1; });
    rejects((input) => { input['reference'].reported.crossModelSignificant = -1; });
    rejects((input) => { input['reference'].reported.crossModelComparisons = 1.5; });
  });

  it('rejects bad threshold keys and values', () => {
    rejects((input) => { input['thresholds'].extra = 1; });
    rejects((input) => { input['thresholds'].worldCount = 0; });
    rejects((input) => { input['thresholds'].worldCount = 300.5; });
    rejects((input) => { input['thresholds'].worldCount = '300'; });
    rejects((input) => { input['thresholds'].scoreTolerance = -0.1; });
    rejects((input) => { input['thresholds'].scoreTolerance = 'x'; });
    rejects((input) => { input['thresholds'].maxTypeIAfterPct = 101; });
    rejects((input) => { input['thresholds'].minScalingRetainedScore = 0; });
    rejects((input) => { input['thresholds'].minScalingRetainedScore = 1.2; });
    rejects((input) => { input['thresholds'].maxReplayTaskErrors = -1; });
    rejects((input) => { input['thresholds'].maxReplayTaskErrors = 0.5; });
    rejects((input) => { input['thresholds'].minEditedScoreGainPp = -2; });
  });

  it('rejects bad dataset models, benchmarks, layers and protocol', () => {
    rejects((input) => { input['dataset'].models = []; });
    rejects((input) => { input['dataset'].models = {}; });
    rejects((input) => { input['dataset'].models[0] = null; });
    rejects((input) => { input['dataset'].models[0].id = ''; });
    rejects((input) => { input['dataset'].models[0].id = 'gpt4o'; });
    rejects((input) => { input['dataset'].models[1].id = 'qwen38b'; });
    rejects((input) => { input['dataset'].models.push({ id: 'extra', label: 'x', family: 'x', editLayer: 1, steerLayer: 1, primary: false }); });
    rejects((input) => { input['dataset'].models.pop(); });
    rejects((input) => { input['dataset'].models[0].label = ''; });
    rejects((input) => { input['dataset'].models[0].family = ''; });
    rejects((input) => { input['dataset'].models[0].editLayer = 0; });
    rejects((input) => { input['dataset'].models[0].editLayer = 6.5; });
    rejects((input) => { input['dataset'].models[0].steerLayer = 0; });
    rejects((input) => { input['dataset'].models[0].primary = 'yes'; });
    rejects((input) => { input['dataset'].benchmarks[0].questions = 0; });
    rejects((input) => { input['dataset'].benchmarks[0].questions = 1.5; });
    rejects((input) => { input['dataset'].benchmarks[0].unit = ''; });
    rejects((input) => { input['dataset'].benchmarks[0].split = ''; });
    rejects((input) => { input['dataset'].benchmarks[0].id = 'ghost'; });
    rejects((input) => { input['dataset'].carriers = ['text', 'edit']; });
    rejects((input) => { input['dataset'].carriers = 'text'; });
    rejects((input) => { input['dataset'].hallucinationTypes = ['typeI', 'typeII']; });
    rejects((input) => { input['dataset'].editLayers = [4, 6, 7]; });
    rejects((input) => { input['dataset'].editLayers = 'x'; });
    rejects((input) => { input['dataset'].editLayers = [4, 6, 7, 9, 'x']; });
    rejects((input) => { input['dataset'].editLayers = [4, 6, 7, 9, 0]; });
    rejects((input) => { input['dataset'].steerLayers = [13, 14, 16, 25]; });
    rejects((input) => { input['dataset'].steerLayers = [13, 14, 16, 25, 1.5]; });
    rejects((input) => { input['dataset'].protocol.preRegistered = 'yes'; });
    rejects((input) => { input['dataset'].protocol.bootstrapResamples = 0; });
    rejects((input) => { input['dataset'].protocol.seed = -1; });
    rejects((input) => { input['dataset'].protocol.seed = 17.5; });
    rejects((input) => { input['dataset'].protocol.testRunOnce = 1; });
    rejects((input) => { input['dataset'].metrics.para = ''; });
    rejects((input) => { input['dataset'].metrics.comp = 5; });
  });

  it('rejects bad useTime percentages, counts and enums', () => {
    rejects((input) => { input['useTime'].typeI.minPct = 101; });
    rejects((input) => { input['useTime'].typeI.maxPct = -1; });
    rejects((input) => { input['useTime'].typeI.afterMaxPct = 'x'; });
    rejects((input) => { input['useTime'].typeI.cells = 0; });
    rejects((input) => { input['useTime'].typeII.minPct = 101; });
    rejects((input) => { input['useTime'].typeII.baseMaxPct = -0.1; });
    rejects((input) => { input['useTime'].typeII.ragEditMaxPct = 'x'; });
    rejects((input) => { input['useTime'].typeII.misuseTaskPct = 100.1; });
    rejects((input) => { input['useTime'].typeIII.stalePct = 101; });
    rejects((input) => { input['useTime'].typeIII.coexistMinPct = -1; });
    rejects((input) => { input['useTime'].typeIII.staleAfterPct = 'x'; });
    rejects((input) => { input['useTime'].typeIII.llamaStaleAfterPct = 101; });
    rejects((input) => { input['useTime'].typeIII.model = 'gemma'; });
    rejects((input) => { input['useTime'].typeIII.model = 5; });
    rejects((input) => { input['useTime'].typeIII.setting = ''; });
    rejects((input) => { input['useTime'].typeIII.revisedFacts = 0; });
  });

  it('rejects bad carrier rows', () => {
    rejects((input) => { input['carriers'].rows = []; });
    rejects((input) => { input['carriers'].rows = {}; });
    rejects((input) => { input['carriers'].rows[0] = 'x'; });
    rejects((input) => { input['carriers'].rows[0].id = ''; });
    rejects((input) => { input['carriers'].rows[0].id = 'unknownCarrier'; });
    rejects((input) => { input['carriers'].rows[1].id = input['carriers'].rows[0].id; });
    rejects((input) => { input['carriers'].rows.pop(); });
    rejects((input) => { input['carriers'].rows[0].cf = [1, 2, 3]; });
    rejects((input) => { input['carriers'].rows[0].cf = 'x'; });
    rejects((input) => { input['carriers'].rows[0].cf[0] = 101; });
    rejects((input) => { input['carriers'].rows[0].cf[1] = -1; });
    rejects((input) => { input['carriers'].rows[0].zsre[4] = 150; });
    rejects((input) => { input['carriers'].rows[0].zsre[4] = 'x'; });
  });

  it('rejects bad conflict rows and changes', () => {
    rejects((input) => { input['conflict'].rows[0].dataset = 'mquake'; });
    rejects((input) => { input['conflict'].rows[0].model = 'gpt4'; });
    rejects((input) => { input['conflict'].rows[0].stored = -1; });
    rejects((input) => { input['conflict'].rows[0].stored = 1.5; });
    rejects((input) => { input['conflict'].rows[0].stored = 601; });
    rejects((input) => { input['conflict'].rows[0].samples = 0; });
    rejects((input) => { input['conflict'].rows[0].gapPp = 'x'; });
    rejects((input) => { input['conflict'].rows[0].misTS = NaN; });
    rejects((input) => { input['conflict'].rows[0].gapSig = 'yes'; });
    rejects((input) => { input['conflict'].rows[0].deltaSig = 1; });
    rejects((input) => { input['conflict'].changes[0].deltaPp = 'x'; });
    rejects((input) => { input['conflict'].changes[0].sig = 'yes'; });
    rejects((input) => { input['conflict'].changes.pop(); });
  });

  it('rejects bad library rows, scaling and same-subject blocks', () => {
    rejects((input) => { input['library'].rows[0].cf = [1, 2]; });
    rejects((input) => { input['library'].rows[0].cf[0] = 101; });
    rejects((input) => { input['library'].rows[0].zsre[2] = -1; });
    rejects((input) => { input['library'].rows[0].zsre[2] = 'x'; });
    rejects((input) => { input['library'].scaling.baseMemories = 0; });
    rejects((input) => { input['library'].scaling.largeMemories = 3000.5; });
    rejects((input) => { input['library'].scaling.bm25CompBase = 0; });
    rejects((input) => { input['library'].scaling.bm25CompLarge = 1.1; });
    rejects((input) => { input['library'].scaling.bm25LocLargePct = 101; });
    rejects((input) => { input['library'].scaling.addressVerifiedTSComp = 'x'; });
    rejects((input) => { input['library'].scaling.addressVerifiedLocMinPct = -1; });
    rejects((input) => { input['library'].scaling.fullGatedEComp = 0; });
    rejects((input) => { input['library'].sameSubject.subjects = 0; });
    rejects((input) => { input['library'].sameSubject.memories = 1.5; });
    rejects((input) => { input['library'].sameSubject.siblingConfusionPct = 101; });
    rejects((input) => { input['library'].sameSubject.rows[0].qwen38b = [1, 2]; });
    rejects((input) => { input['library'].sameSubject.rows[0].qwen38b[0] = 'x'; });
    rejects((input) => { input['library'].sameSubject.rows[0].llama318bib = [1, 2, 3, 4]; });
    rejects((input) => { input['library'].sameSubject.ungatedJointEAccuracy.qwen38b = 0; });
    rejects((input) => { input['library'].sameSubject.ungatedJointEAccuracy.llama318bib = 1.5; });
  });

  it('rejects bad revision blocks', () => {
    rejects((input) => { input['revision'].rows[0].model = 'gpt4'; });
    rejects((input) => { input['revision'].rows[0].carrier = ''; });
    rejects((input) => { input['revision'].rows[0].noSup = 1.5; });
    rejects((input) => { input['revision'].rows[0].oracle = -0.1; });
    rejects((input) => { input['revision'].rows[0].autoStale = 'x'; });
    rejects((input) => { input['revision'].rows[0].autoUnrevised = 1.01; });
    rejects((input) => { input['revision'].rows[0].model = 'x'; });
    rejects((input) => { input['revision'].rows[0].auto = true; });
    rejects((input) => { input['revision'].table4.rows[0].current = 101; });
    rejects((input) => { input['revision'].table4.rows[0].stale = -1; });
    rejects((input) => { input['revision'].table4.rows[0].loc = 'x'; });
    rejects((input) => { input['revision'].links.qwenPrecision = 0; });
    rejects((input) => { input['revision'].links.qwenRecall = 1.1; });
    rejects((input) => { input['revision'].links.llamaPrecision = 0; });
    rejects((input) => { input['revision'].links.llamaRecall = -1; });
    rejects((input) => { input['revision'].links.llamaPrecisionWithoutAddress = 2; });
    rejects((input) => { input['revision'].judgeCalls.withAddress = -1; });
    rejects((input) => { input['revision'].judgeCalls.withoutAddress = 'x'; });
    rejects((input) => { input['revision'].wronglyRetiredWithoutJudgePct = 101; });
    rejects((input) => { input['revision'].autoVsNone.qwenGainPp = 'x'; });
    rejects((input) => { input['revision'].autoVsNone.llamaSig = 'yes'; });
  });

  it('rejects bad composition and cross-model blocks', () => {
    rejects((input) => { input['composition'].rows[0].multiHop = 101; });
    rejects((input) => { input['composition'].rows[0].case = 'x'; });
    rejects((input) => { input['composition'].rows[0].oldAnswer = -1; });
    rejects((input) => { input['composition'].editors[0].editOnly = 0; });
    rejects((input) => { input['composition'].editors[0].textEdit = 1.5; });
    rejects((input) => { input['composition'].editors[0].textEditS = 'x'; });
    rejects((input) => { input['composition'].gainPp = 101; });
    rejects((input) => { input['composition'].gainLow = 'x'; });
    rejects((input) => { input['composition'].pairedSteerMultiHopPct = -1; });
    rejects((input) => { input['crossModel'].rows[0].cfT = 0; });
    rejects((input) => { input['crossModel'].rows[0].cfTS = 1.5; });
    rejects((input) => { input['crossModel'].rows[0].cfDelta1 = 'x'; });
    rejects((input) => { input['crossModel'].rows[0].cfDelta1Sig = 'yes'; });
    rejects((input) => { input['crossModel'].rows[0].cfLibDelta2 = 'x'; });
    rejects((input) => { input['crossModel'].rows[0].zsreDelta1 = 'x'; });
    rejects((input) => { input['crossModel'].rows[0].mquakeDelta3 = 'x'; });
    rejects((input) => { input['crossModel'].rows[0].mquakeDelta3Sig = 1; });
    rejects((input) => { input['crossModel'].rows[0].zsreLibDelta2 = 'x'; });
    rejects((input) => { input['crossModel'].rows[0].zsreLibDelta2Sig = 'yes'; });
    rejects((input) => { input['crossModel'].baselineIds = ['ike', 'cad', 'caa', 'ksd', 'contextFocus']; });
    rejects((input) => { input['crossModel'].baselineIds = ['cad', 'ike', 'caa', 'ksd', 'contextFocus', 'cast']; });
    rejects((input) => { input['crossModel'].baselineIds = ['ike', 'cad', 'caa', 'ksd', 'contextFocus', 'x']; });
    rejects((input) => { input['crossModel'].baselineIds = 'ike'; });
    rejects((input) => { input['crossModel'].baselineRows[0].model = 'x'; });
    rejects((input) => { input['crossModel'].baselineRows[0].dataset = 'x'; });
    rejects((input) => { input['crossModel'].baselineRows[0].deltas = [1, 2]; });
    rejects((input) => { input['crossModel'].baselineRows[0].deltas = 'x'; });
    rejects((input) => { input['crossModel'].baselineRows[0].deltas[0] = 'x'; });
    rejects((input) => { input['crossModel'].baselineRows[0].sigs = [true, true]; });
    rejects((input) => { input['crossModel'].baselineRows[0].sigs = 'x'; });
    rejects((input) => { input['crossModel'].baselineRows[0].sigs[0] = 'yes'; });
  });

  it('rejects bad dialogue, negatives, decomposition, cost and replay blocks', () => {
    rejects((input) => { input['dialogue'].rows[0].qwen38bJudge = 101; });
    rejects((input) => { input['dialogue'].rows[0].qwen314bJudge = -1; });
    rejects((input) => { input['dialogue'].rows[0].glm53Judge = 'x'; });
    rejects((input) => { input['dialogue'].rows[0].inputTokens = 0; });
    rejects((input) => { input['dialogue'].deltas[0].qwen38bJudge = 'x'; });
    rejects((input) => { input['dialogue'].deltas[0].sigs = [true]; });
    rejects((input) => { input['dialogue'].deltas[0].sigs = 'x'; });
    rejects((input) => { input['dialogue'].deltas[0].sigs[0] = 'yes'; });
    rejects((input) => { input['dialogue'].judges = ['qwen314bJudge', 'qwen38bJudge', 'glm53Judge']; });
    rejects((input) => { input['dialogue'].judges = ['qwen38bJudge', 'qwen314bJudge']; });
    rejects((input) => { input['dialogue'].judges = 'qwen38bJudge'; });
    rejects((input) => { input['negatives'].longMemEval.questions = -1; });
    rejects((input) => { input['negatives'].longMemEval.allFacts = 1.5; });
    rejects((input) => { input['negatives'].longMemEval.allFactsTokensAvg = 'x'; });
    rejects((input) => { input['negatives'].appWorld.tasks = 0; });
    rejects((input) => { input['negatives'].appWorld.noMemory = 0; });
    rejects((input) => { input['negatives'].appWorld.text = 1.1; });
    rejects((input) => { input['negatives'].appWorld.task = 'x'; });
    rejects((input) => { input['negatives'].appWorld.low = 'x'; });
    rejects((input) => { input['negatives'].appWorld.sig = 'yes'; });
    rejects((input) => { input['negatives'].appWorld.taskSuccessNearZero = 'yes'; });
    rejects((input) => { input['negatives'].wise.editedOf200 = -1; });
    rejects((input) => { input['negatives'].wise.editedOf200 = 1.5; });
    rejects((input) => { input['negatives'].wise.excluded = 'yes'; });
    rejects((input) => { input['negatives'].editingMetrics.cfScoreGainsPp = [1, 2]; });
    rejects((input) => { input['negatives'].editingMetrics.cfScoreGainsPp = 'x'; });
    rejects((input) => { input['negatives'].editingMetrics.cfScoreGainsPp[0] = 'x'; });
    rejects((input) => { input['negatives'].editingMetrics.cfScoreGainsPp[0] = -1; });
    rejects((input) => { input['negatives'].editingMetrics.cfAllSig = 'yes'; });
    rejects((input) => { input['negatives'].editingMetrics.zsreGainMinPp = -1; });
    rejects((input) => { input['negatives'].editingMetrics.zsreGainMaxPp = 'x'; });
    rejects((input) => { input['negatives'].editingMetrics.zsreGemmaDropPp = 'x'; });
    rejects((input) => { input['decomposition'].rows[0].para = 101; });
    rejects((input) => { input['decomposition'].rows[0].canon = 'x'; });
    rejects((input) => { input['decomposition'].rows[0].loc = -1; });
    rejects((input) => { input['decomposition'].rows[0].comp = 0; });
    rejects((input) => { input['decomposition'].rows[0].fullMinusVariantPp = -1; });
    rejects((input) => { input['decomposition'].rows[0].sig = 'yes'; });
    rejects((input) => { input['decomposition'].anotherMemorySComp = 0; });
    rejects((input) => { input['robustness'].rows[0].qwenSeed17 = 0; });
    rejects((input) => { input['robustness'].rows[0].qwenSeed29 = 1.5; });
    rejects((input) => { input['robustness'].rows[0].qwenSeed41 = 'x'; });
    rejects((input) => { input['robustness'].rows[0].mistral7b = 0; });
    rejects((input) => { input['robustness'].editAware[0].deltas = []; });
    rejects((input) => { input['robustness'].editAware[0].sigs = []; });
    rejects((input) => { input['robustness'].editAware[0].deltas = 'x'; });
    rejects((input) => { input['robustness'].editAware[0].deltas[0] = 'x'; });
    rejects((input) => { input['robustness'].editAware[0].sigs = [true, false]; });
    rejects((input) => { input['robustness'].editAware[0].sigs[0] = 'yes'; });
    rejects((input) => { input['cost'].rows[0].label = ''; });
    rejects((input) => { input['cost'].rows[0].memories = 0; });
    rejects((input) => { input['cost'].rows[0].secondsPerMemory = -1; });
    rejects((input) => { input['cost'].rows[0].forwardPassesPerMemory = 'x'; });
    rejects((input) => { input['cost'].gpu = ''; });
    rejects((input) => { input['cost'].model = 'x'; });
    rejects((input) => { input['cost'].precision = ''; });
    rejects((input) => { input['replay'].episodes[0].kind = 'typeIV'; });
    rejects((input) => { input['replay'].episodes[0].judgeDetectsUpdate = 'yes'; });
    rejects((input) => { input['replay'].episodes[0].bothVersionsStored = 'x'; });
    rejects((input) => { input['replay'].policies = ['noMemory']; });
    rejects((input) => { input['replay'].policies = 'task'; });
    rejects((input) => { input['replay'].policies = ['task', 'noMemory', 'textOnly', 'addressOnly', 'ragEdit', 'taskNoSupersession']; });
    rejects((input) => { input['replay'].policies = ['noMemory', 'textOnly', 'addressOnly', 'ragEdit', 'taskNoSupersession', 'x']; });
  });

  it('rejects empty notes and every coupled downstream-domain keyword', () => {
    rejects((input) => { input['notes'] = []; });
    rejects((input) => { input['notes'] = 'note'; });
    rejects((input) => { input['notes'] = ['']; });
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query', 'SQL QUERY']) {
      const copy = clone() as unknown as Record<string, any>;
      copy['notes'] = [`leak ${word} here`];
      expect(() => buildUseTimeMemoryHallucinationGate(copy as unknown as UmInput)).toThrow(
        /leaks a coupled downstream-domain keyword/,
      );
    }
  });

  it('flags dialogue residual drift and flips only the token-matched verdict', () => {
    const record = build((input) => { input.dialogue.deltas[0]!.qwen38bJudge = 10; });
    expect(record.reading.dialogue.deltasOk).toBe(false);
    expect(record.verdict.dialogueTokenMatchedGains).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    for (const [key, value] of Object.entries(record.verdict)) {
      if (key === 'dialogueTokenMatchedGains' || key === 'replicationVerified') continue;
      expect(value, `${key} unexpectedly flipped`).toBe(true);
    }
  });
});

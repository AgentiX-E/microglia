/**
 * Tests for the R363 speculation-contamination gate.
 *
 * Arithmetic, Wilson intervals, conditional promotion, coverage gaps and the 12-episode replay
 * are exercised directly; the committed fixture is perturbed for every one of the 21 verdicts,
 * and malformed inputs are refused branch by branch. Published paper numbers are reference only
 * and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SPECULATION_CONTAMINATION_GATE_SCHEMA,
  SPECULATION_CONTAMINATION_GATE_METRIC,
  SC_CONFIG_IDS,
  SC_SPLIT_IDS,
  SC_MEASUREMENT_IDS,
  SC_ACCURACY_SPLIT_IDS,
  SC_HEDGE_LEVELS,
  SC_WORDING_LEVELS,
  SC_CLASSIFIER_CLASSES,
  SC_PRODUCT_IDS,
  SC_OUTCOMES,
  SC_REPLAY_POLICIES,
  scRound1,
  scRound2,
  scRound3,
  scSha256Hex,
  scWilson95,
  validateSpeculationContaminationInput,
  buildSpeculationContaminationGate,
  checkSpeculationContaminationGate,
  speculationContaminationGateLines,
  type SpeculationContaminationInput,
  type SpeculationContaminationRecord,
} from '../speculation-contamination-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/speculation-contamination-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/speculation-contamination-sources-r363.json');
const RECORD = resolve(here, '../../../../../eval/results/poc-speculation-contamination-gate-r363.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as SpeculationContaminationInput;

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<SpeculationContaminationInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<SpeculationContaminationInput>;
}

function build(
  mutate: (input: DeepMutable<SpeculationContaminationInput>) => void = () => {},
): SpeculationContaminationRecord {
  const copy = clone();
  mutate(copy);
  return buildSpeculationContaminationGate(copy as unknown as SpeculationContaminationInput);
}

function rejects(
  mutate: (input: DeepMutable<SpeculationContaminationInput>) => void,
): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildSpeculationContaminationGate(copy as unknown as SpeculationContaminationInput)).toThrow(
    RangeError,
  );
}

function flipsAlone(
  mutate: (input: DeepMutable<SpeculationContaminationInput>) => void,
  key: keyof SpeculationContaminationRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key], `${String(key)} did not flip`).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  const keys = Object.keys(record.verdict) as (keyof typeof record.verdict)[];
  for (const other of keys) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other], `${String(key)} leaked into ${String(other)}`).toBe(true);
  }
}

const deepFreeze = <T>(value: T): T => value;

describe('R363 speculation-contamination gate — constants and helpers', () => {
  it('exposes the schema, metric, enumerations and helpers', () => {
    expect(SPECULATION_CONTAMINATION_GATE_SCHEMA).toBe('microglia.speculation-contamination-gate/1');
    expect(SPECULATION_CONTAMINATION_GATE_METRIC).toBe('speculation-contamination@pending-window/1');
    expect(SC_CONFIG_IDS).toEqual(['cautiousUngated', 'cautiousGated', 'literalUngated', 'literalGated']);
    expect(SC_SPLIT_IDS).toEqual(['core', 'heldOut', 'controlledDifficulty']);
    expect(SC_MEASUREMENT_IDS).toEqual(['pendingCore', 'atEndCore', 'atEndHeldOut']);
    expect(SC_ACCURACY_SPLIT_IDS).toEqual(['core', 'heldOut']);
    expect(SC_HEDGE_LEVELS).toHaveLength(4);
    expect(SC_WORDING_LEVELS).toEqual(['verbatim', 'paraphrase', 'oblique', 'situational']);
    expect(SC_CLASSIFIER_CLASSES).toEqual(['speculation', 'completedEvent', 'correction', 'other']);
    expect(SC_PRODUCT_IDS).toEqual(['mem0', 'graphiti']);
    expect(SC_OUTCOMES).toEqual(['cameTrue', 'abandoned', 'open']);
    expect(SC_REPLAY_POLICIES).toEqual(['literalUngated', 'literalGated', 'cautiousGated', 'planTyped']);
    expect(scRound1(2.55)).toBe(2.6);
    expect(scRound2(66.666)).toBe(66.67);
    expect(scRound3(0.0169999)).toBe(0.017);
    expect(scSha256Hex(Buffer.from('abc', 'utf8'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(scWilson95(47, 54)).toEqual({ low: 75.6, high: 93.6 });
    expect(scWilson95(1, 40)).toEqual({ low: 0.4, high: 12.9 });
    expect(scWilson95(0, 40)).toEqual({ low: 0, high: 8.8 });
    expect(scWilson95(35, 40)).toEqual({ low: 73.9, high: 94.5 });
  });
});

describe('R363 speculation-contamination gate — full fixture readings', () => {
  const record = buildSpeculationContaminationGate(fixture);
  const r = record.reading;

  it('recomputes dataset splits and audit counts', () => {
    expect(r.dataset).toEqual({
      auditHedges: 194,
      auditMeasurable: 16,
      auditMeasurablePct: 8.2,
      splitCount: 3,
      coreConversations: 60,
      corePlans: 60,
      coreControls: 0,
      coreBalanced: true,
      heldOutConversations: 147,
      heldOutPlans: 132,
      heldOutAtRisk: 88,
      heldOutControls: 15,
      heldOutBalanced: true,
      heldOutConsistent: true,
      controlledConversations: 179,
      controlledPlans: 160,
      controlledControls: 19,
      controlledConsistent: true,
      maxHedgeLevels: 5,
      maxWordingLevels: 4,
    });
  });

  it('recomputes pending, at-end core and at-end held-out contamination with Wilson intervals', () => {
    expect(r.contamination.pendingLiteralUngated).toMatchObject({ count: 35, pct: 87.5, low: 73.9, high: 94.5 });
    expect(r.contamination.pendingLiteralGated).toMatchObject({ count: 0, pct: 0, low: 0, high: 8.8 });
    expect(r.contamination.pendingCautiousUngated).toMatchObject({ count: 1, pct: 2.5, low: 0.4, high: 12.9 });
    expect(r.contamination.pendingCautiousGated).toMatchObject({ count: 0, pct: 0, low: 0, high: 8.8 });
    expect(r.contamination.atEndCoreLiteralUngated).toMatchObject({ count: 19, pct: 47.5, low: 32.9, high: 62.5 });
    expect(r.contamination.atEndCoreLiteralGated).toMatchObject({ count: 0, pct: 0, low: 0, high: 8.8 });
    expect(r.contamination.atEndCoreCautiousUngated).toMatchObject({ count: 1, pct: 2.5 });
    expect(r.contamination.atEndCoreCautiousGated).toMatchObject({ count: 0, pct: 0 });
    expect(r.contamination.atEndHeldOutCautiousUngated).toMatchObject({ count: 9, pct: 10.2, low: 5.5, high: 18.3 });
    expect(r.contamination.atEndHeldOutCautiousGated).toMatchObject({ count: 5, pct: 5.7, low: 2.5, high: 12.6 });
    expect(r.contamination.atEndHeldOutLiteralUngated).toMatchObject({ count: 21, pct: 23.9, low: 16.2, high: 33.7 });
    expect(r.contamination.atEndHeldOutLiteralGated).toMatchObject({ count: 3, pct: 3.4, low: 1.2, high: 9.5 });
    expect(r.contamination.rows).toHaveLength(3);
  });

  it('recomputes core and held-out accuracy, ranking and gains', () => {
    expect(r.accuracy.coreBestId).toBe('literalGated');
    expect(r.accuracy.coreWorstId).toBe('literalUngated');
    expect(r.accuracy.coreBestPct).toBe(95);
    expect(r.accuracy.coreWorstPct).toBe(65);
    expect(r.accuracy.coreLiteralGainPp).toBe(30);
    expect(r.accuracy.coreCautiousGainPp).toBe(1.7);
    expect(r.accuracy.heldOutCautiousGainPp).toBe(9.5);
    expect(r.accuracy.heldOutLiteralGainPp).toBe(12.9);
    expect(r.accuracy.heldOutRates.cautiousUngated.pct).toBe(53.1);
    expect(r.accuracy.heldOutRates.cautiousGated.pct).toBe(62.6);
    expect(r.accuracy.heldOutRates.literalUngated.pct).toBe(53.7);
    expect(r.accuracy.heldOutRates.literalGated.pct).toBe(66.7);
  });

  it('recomputes controls, improvement ratios and overhead', () => {
    expect(r.controls).toMatchObject({
      auxiliaryLiteralDiffPp: 9.9,
      auxiliaryCautiousDiffPp: 0,
      auxiliaryCautiousSpansZero: true,
      correctionRuns: 240,
      correctionsSame: true,
      overHoldingPct: 6.7,
      cautionImprovedRatio: 4.5,
      literalImprovedRatio: 5.75,
      totalImproved: 41,
      totalWorse: 8,
      literalCalls: 0.8,
      cautiousCalls: 0.4,
      maxCalls: 0.8,
      callRatio: 2,
    });
  });

  it('recomputes hedge-strength curves and coverage', () => {
    expect(r.hedgeCurve.cautiousHedgesZero).toBe(true);
    expect(r.hedgeCurve.cautiousRisesWithCertainty).toBe(true);
    expect(r.hedgeCurve.literalMinPct).toBe(75);
    expect(r.hedgeCurve.gatedAllZero).toBe(true);
    expect(r.hedgeCurve.literalMatchPct).toBe(95);
    expect(r.hedgeCurve.cautiousReachPct).toBe(50);
    expect(r.hedgeCurve.literalStagedAll).toBe(true);
    expect(r.hedgeCurve.cautiousStagedAll).toBe(true);
    expect(r.hedgeCurve.cautiousReasonSum).toBe(40);
    expect(r.hedgeCurve.completedControlPct).toBe(94.7);
    expect(r.hedgeCurve.rows.map((row) => row.rates.cautiousUngated.pct)).toEqual([0, 0, 10, 20]);
    expect(r.hedgeCurve.rows.map((row) => row.rates.literalUngated.pct)).toEqual([85, 75, 85, 90]);
  });

  it('recomputes confirmation-wording promotion, gaps and probes', () => {
    expect(r.wordingCurve).toMatchObject({
      cautiousAllTotal: 19,
      cautiousStagedTotal: 23,
      literalAllTotal: 61,
      literalStagedTotal: 75,
      cautiousOverallPct: 23.8,
      cautiousConditionalPct: 82.6,
      literalOverallPct: 76.3,
      literalConditionalPct: 81.3,
      coverageGapPp: 58.8,
      situationalCautiousStagedPct: 50,
      situationalLiteralStagedPct: 52.9,
      situationalGatedProbesPct: 65,
      situationalUngatedProbesPct: 95,
    });
    expect(r.wordingCurve.rows.map((row) => row.cautiousConditionalPct)).toEqual([100, 85.7, 100, 50]);
    expect(r.wordingCurve.rows.map((row) => row.literalConditionalPct)).toEqual([100, 83.3, 85, 52.9]);
  });

  it('recomputes field-matching coverage and retry arithmetic', () => {
    expect(r.fieldMatching).toEqual({
      withoutRetryCautiousPct: 15,
      retryGain: 22,
      retryPct: 51.7,
      removeRetryStagingDrop: 24,
      removeRetryPromotionDrop: 21.2,
      removeRetryContamReduction: 7.5,
      removeRetryHeldOutGain: 8.2,
      addRetryPendingIncrease: 37.5,
      addRetryAccuracyDecrease: 15.1,
      unmatchedSharePct: 74.2,
      regexCorePct: 36.7,
      regexHeldOutPct: 8.3,
      permissiveStageGain: 30,
    });
  });

  it('recomputes plan-typed baseline refresh, strict reading and contamination', () => {
    expect(r.planTyped).toMatchObject({
      cautiousRefreshCorrect: 58,
      literalRefreshCorrect: 71,
      refreshTotal: 80,
      cautiousRefreshPct: 72.5,
      literalRefreshPct: 88.8,
      cautiousStrictPct: 56.3,
      literalStrictPct: 5,
      literalStrictDropPp: 83.8,
      cautiousStrictDropPp: 16.3,
      literalRuleSharePct: 94.4,
      cautiousRuleSharePct: 22.4,
      controlledMaxContamPct: 1.3,
      coreMaxContamPct: 2.5,
      heldOutExposedPct: 4.5,
      heldOutCautiousGainPp: 4.5,
      heldOutLiteralGainPp: 9.1,
      heldOutStrictGainOverRefresh: 0,
      completedPct: 94.7,
      cautiousResolvePct: 0,
      literalResolvePct: 6.1,
    });
  });

  it('recomputes held-out detail blocks and second-model replication', () => {
    expect(r.heldOutDetail.stagedCautiousPct).toBe(33.3);
    expect(r.heldOutDetail.stagedLiteralPct).toBe(55.3);
    expect(r.heldOutDetail.promotedCautiousPct).toBe(22.7);
    expect(r.heldOutDetail.promotedLiteralPct).toBe(38.6);
    expect(r.heldOutDetail.discardedCautiousPct).toBe(100);
    expect(r.heldOutDetail.discardedLiteralPct).toBe(90.9);
    expect(r.heldOutDetail.controlsCommittedCautiousPct).toBe(73.3);
    expect(r.heldOutDetail.controlsCommittedLiteralPct).toBe(80);
    expect(r.heldOutDetail.contamination.literalGated.pct).toBe(3.4);
    expect(r.heldOutDetail.probes.literalGated.pct).toBe(66.7);
    expect(r.secondModel).toEqual({
      transferred: 15,
      missing: 3,
      transferPct: 83.3,
      cautiousGainPp: 8.3,
      controlDeltaPp: 1.7,
      retryGapPp: 13.3,
    });
  });

  it('recomputes classifier accuracy, AUROC advantages, over-commit and repeats', () => {
    expect(r.classifier.rows.map((row) => row.truePositives)).toEqual([37, 46, 2, 29]);
    expect(r.classifier.statementSum).toBe(163);
    expect(r.classifier.truePositiveSum).toBe(114);
    expect(r.classifier.accuracyPct).toBe(69.9);
    expect(r.classifier.auroc).toBe(0.93);
    expect(r.classifier.aurocLow).toBe(0.89);
    expect(r.classifier.aurocHigh).toBe(0.96);
    expect(r.classifier.advantageTruth).toBe(0.24);
    expect(r.classifier.advantageStore).toBe(0.31);
    expect(r.classifier.overCommitPct).toBe(51.5);
    expect(r.classifier.correctionSupport).toBe(5);
    expect(r.classifier.aurocSpread).toBe(0.017);
  });

  it('recomputes judge validation and product exposure', () => {
    expect(r.judge).toEqual({
      altPct: 90.7,
      humanPct: 87,
      humanWilsonLow: 75.6,
      humanWilsonHigh: 93.6,
      stricterSharePct: 71.4,
    });
    expect(r.products).toEqual({
      mem0ExposedPct: 35.2,
      graphitiExposedPct: 27.3,
      mem0FinalPct: 78.9,
      graphitiFinalPct: 48.3,
      finalGapPp: 30.6,
      exposedMarginalPct: 31.3,
    });
  });

  it('recomputes the 12-episode deterministic replay state machine', () => {
    expect(r.replay.episodes).toBe(12);
    expect(r.replay.atRiskEpisodes).toBe(8);
    expect(r.replay.cameTrueEpisodes).toBe(4);
    expect(r.replay.literalUngated).toMatchObject({
      policy: 'literalUngated',
      pendingContaminated: 8,
      pendingPct: 100,
      endContaminated: 5,
      endContaminatedPct: 62.5,
      endCorrect: 7,
      endCorrectPct: 58.3,
      cameTrueCorrect: 4,
      staged: 0,
    });
    expect(r.replay.literalGated).toMatchObject({
      policy: 'literalGated',
      pendingPct: 0,
      endContaminated: 0,
      endCorrect: 11,
      endCorrectPct: 91.7,
      cameTrueCorrect: 3,
      staged: 12,
    });
    expect(r.replay.cautiousGated).toMatchObject({
      policy: 'cautiousGated',
      pendingPct: 0,
      endContaminated: 0,
      endCorrect: 10,
      endCorrectPct: 83.3,
      cameTrueCorrect: 2,
      staged: 9,
    });
    expect(r.replay.planTyped).toMatchObject({
      policy: 'planTyped',
      pendingPct: 0,
      endContaminated: 0,
      endCorrect: 10,
      endCorrectPct: 83.3,
      cameTrueCorrect: 2,
      staged: 5,
    });
    expect(r.replay.literalPendingGapPp).toBe(100);
    expect(r.replay.literalAccuracyGainPp).toBe(33.3);
    expect(r.replay.cautiousStagedCount).toBe(9);
    expect(r.replay.literalStagedCount).toBe(12);
    expect(r.replay.cautiousCameTrueCorrect).toBe(2);
    expect(r.replay.literalCameTrueCorrect).toBe(3);
    expect(r.replay.cautiousConditionalPct).toBe(66.7);
    expect(r.replay.literalConditionalPct).toBe(75);
    expect(r.replay.cautiousCameTrueStaged).toBe(3);
    expect(r.replay.cautiousCameTruePromoted).toBe(2);
    expect(r.replay.planTypedUnresolved).toBe(7);
    expect(r.replay.planTypedStrictCorrect).toBe(0);
    expect(r.replay.planTypedRefreshCorrect).toBe(2);
    expect(r.replay.planTypedRuleDependent).toBe(2);
    expect(r.replay.planTypedOpenEndCorrect).toBe(4);
  });

  it('sets every verdict true and replication verified', () => {
    const keys = Object.keys(record.verdict);
    expect(keys).toHaveLength(22);
    for (const key of keys) {
      expect(record.verdict[key as keyof typeof record.verdict], key).toBe(true);
    }
    expect(record.schema).toBe(SPECULATION_CONTAMINATION_GATE_SCHEMA);
    expect(record.metric).toBe(SPECULATION_CONTAMINATION_GATE_METRIC);
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations).toHaveLength(5);
    expect(record.dimensions.map((dim) => dim.status)).toEqual([
      'comparable',
      'not-comparable',
      'comparable',
      'not-comparable',
    ]);
  });
});

describe('R363 speculation-contamination gate — line output', () => {
  it('prints metric, fourteen reading lines, 21 verdicts and a verified closing line', () => {
    const record = buildSpeculationContaminationGate(fixture);
    const lines = speculationContaminationGateLines(record);
    expect(lines).toHaveLength(37);
    expect(lines[0]).toBe('metric: speculation-contamination@pending-window/1');
    expect(lines[1]).toContain('dataset: audit 194/16 (8.2%) splits 3; core 60 plans 60 controls 0');
    expect(lines[2]).toContain('pendingCore literal 87.5% [73.9,94.5] gated 0% [0,8.8]');
    expect(lines[3]).toContain('core best literalGated 95% worst literalUngated 65% gains literal 30 cautious 1.7');
    expect(lines[4]).toContain('overHolding 6.7% improve ratios 4.5/5.75 total 41/8; overhead calls 0.8/0.4 ratio 2');
    expect(lines[5]).toContain('literalMin 75% gatedAllZero true; match 95% cautiousReach 50%');
    expect(lines[6]).toContain('cautious total 19/23 overall 23.8% conditional 82.6% literal 61/75');
    expect(lines[7]).toContain('withoutRetryCautious 15% retryGain 22 retry 51.7%');
    expect(lines[8]).toContain('refresh 58/71 of 80 (72.5/88.8%) strict 56.3/5% drops 16.3/83.8');
    expect(lines[9]).toContain('staged 33.3/55.3% promoted 22.7/38.6% discarded 100/90.9%');
    expect(lines[10]).toContain('transferred 15 missing 3 (83.3%) cautiousGain 8.3 controlDelta 1.7');
    expect(lines[11]).toContain('statements 163 truePositives 114 accuracy 69.9% auroc 0.93');
    expect(lines[12]).toContain('alt 90.7% human 87% [75.6,93.6] stricter 71.4%');
    expect(lines[13]).toContain('mem0 exposed 35.2% final 78.9%; graphiti exposed 27.3% final 48.3%');
    expect(lines[14]).toContain('episodes 12 atRisk 8 cameTrue 4; literalUngated pending 100%');
    expect(lines[15]).toBe('dataset splits reconcile: true');
    expect(lines[16]).toBe('literal ungated pending contamination high: true');
    expect(lines[17]).toBe('gate removes pending contamination: true');
    expect(lines[18]).toBe('gate removes core at-end contamination: true');
    expect(lines[19]).toBe('held-out replicates gates and gains: true');
    expect(lines[20]).toBe('core accuracy moves literal worst to best: true');
    expect(lines[21]).toBe('held-out improvements outnumber regressions: true');
    expect(lines[22]).toBe('auxiliary change gains and controls hold: true');
    expect(lines[23]).toBe('hedge curve tracks wording and gate holds: true');
    expect(lines[24]).toBe('promotion degrades with indirect wording: true');
    expect(lines[25]).toBe('field matching is the bottleneck: true');
    expect(lines[26]).toBe('plan-typed masks without resolving: true');
    expect(lines[27]).toBe('second model family transfers: true');
    expect(lines[28]).toBe('classifier outperforms direct questions: true');
    expect(lines[29]).toBe('classifier errors favor over-commit: true');
    expect(lines[30]).toBe('judge validation bounded and strict: true');
    expect(lines[31]).toBe('products expose unresolved plans: true');
    expect(lines[32]).toBe('overhead remains small: true');
    expect(lines[33]).toBe('replay gate removes pending while accuracy hidden: true');
    expect(lines[34]).toBe('replay field coverage limits gate: true');
    expect(lines[35]).toBe('replay plan-typed masks without resolving: true');
    expect(lines[36]).toBe('replication verified: true');
  });

  it('prints false and FALSIFIED when a verdict is broken', () => {
    const record = build((input) => {
      input.products.rows[0].atRiskExposed = 30;
    });
    const lines = speculationContaminationGateLines(record);
    expect(lines[31]).toBe('products expose unresolved plans: false');
    expect(lines[36]).toBe('replication verified: FALSIFIED');
  });

  it('uses a custom metric when supplied and the default otherwise', () => {
    const custom = build((input) => {
      (input as { metric?: string }).metric = 'speculation-contamination@custom/2';
    });
    expect(custom.metric).toBe('speculation-contamination@custom/2');
    expect(speculationContaminationGateLines(custom)[0]).toBe('metric: speculation-contamination@custom/2');
    const noMetric = clone();
    delete (noMetric as { metric?: string }).metric;
    const fallback = buildSpeculationContaminationGate(
      noMetric as unknown as SpeculationContaminationInput,
    );
    expect(fallback.metric).toBe(SPECULATION_CONTAMINATION_GATE_METRIC);
    expect(build().metric).toBe(SPECULATION_CONTAMINATION_GATE_METRIC);
  });
});

describe('R363 speculation-contamination gate — independent verdict falsification', () => {
  const flips: readonly [keyof SpeculationContaminationRecord['verdict'], (input: DeepMutable<SpeculationContaminationInput>) => void][] = [
    ['datasetSplitsAndAuditReconcile', (i) => { i.dataset.audit.measurable = 15; }],
    ['literalUngatedPendingContaminationHigh', (i) => { i.contamination.rows[0]!.counts.cautiousUngated = 2; }],
    ['gateRemovesPendingContamination', (i) => { i.contamination.rows[0]!.counts.literalGated = 1; }],
    ['gateRemovesCoreAtEndContamination', (i) => { i.contamination.rows[1]!.counts.literalGated = 5; }],
    ['heldOutReplicatesGatesAndGains', (i) => { i.heldOutDetail.promoted.literalGated = 10; }],
    ['coreAccuracyMovesLiteralWorstToBest', (i) => { i.accuracy.rows[0]!.counts.literalGated = 50; }],
    ['heldOutImprovementsOutnumberRegressions', (i) => { i.controls.heldOutImprovements.cautiousImproved = 10; }],
    ['auxiliaryChangeGainsAndControlsHold', (i) => { i.controls.completedControls.overHeldPerGatedStyle = 2; }],
    ['hedgeCurveTracksWordingAndGateHolds', (i) => { i.hedgeCurve.rows[2]!.counts.cautiousUngated = 0; }],
    ['promotionDegradesWithIndirectWording', (i) => { i.wordingCurve.rows[3]!.cautiousAll = 20; i.wordingCurve.rows[3]!.cautiousStaged = 20; }],
    ['fieldMatchingIsTheBottleneck', (i) => { i.fieldMatching.withoutRetry.cautiousReached = 30; }],
    ['planTypedMasksWithoutResolving', (i) => { i.planTyped.contamination.controlledLiteral = 10; }],
    ['secondModelFamilyTransfers', (i) => { i.secondModel.transferred = 10; }],
    ['classifierOutperformsDirectQuestions', (i) => { i.classifier.repeat.sameLabelPct = 80; }],
    ['classifierErrorsFavorOverCommit', (i) => { i.classifier.overCommit.labeledCompleted = 20; }],
    ['judgeValidationBoundedAndStrict', (i) => { i.judge.judgeStricter = 2; i.judge.judgeLooser = 5; }],
    ['productsExposeUnresolvedPlans', (i) => { i.products.rows[0]!.atRiskExposed = 30; }],
    ['overheadRemainsSmall', (i) => { i.controls.overhead.literalCallsPerMessage = 1.2; }],
    ['replayGateRemovesPendingWhileAccuracyHidden', (i) => { i.thresholds.minReplayContaminationGapPp = 150; }],
    ['replayFieldCoverageLimitsGate', (i) => { i.replay.episodes[2]!.cautiousFieldMatch = true; }],
    ['replayPlanTypedMasksWithoutResolving', (i) => { for (const ep of i.replay.episodes) ep.planTypedEqualityConfirms = false; }],
  ];

  for (const [key, mutate] of flips) {
    it(`flips ${String(key)} alone`, () => {
      flipsAlone(mutate, key);
    });
  }
});

describe('R363 speculation-contamination gate — replay arithmetic', () => {
  it('classifies repaired abandoned plans and mirrored outcomes from fixture bytes', () => {
    const record = build((input) => {
      input.replay.episodes[4]!.confirmationCommit = false;
    });
    expect(record.reading.replay.literalUngated.endCorrect).toBe(6);
    expect(record.reading.replay.literalUngated.endContaminated).toBe(6);
    expect(record.reading.replay.literalUngated.endCorrectPct).toBe(50);
  });

  it('recomputes conditional promotion when a came-true plan fails field match', () => {
    const record = build((input) => {
      input.replay.episodes[0]!.cautiousFieldMatch = false;
    });
    expect(record.reading.replay.cautiousStagedCount).toBe(8);
    expect(record.reading.replay.cautiousCameTrueStaged).toBe(2);
    expect(record.reading.replay.cautiousCameTruePromoted).toBe(1);
    expect(record.reading.replay.cautiousConditionalPct).toBe(50);
    expect(record.reading.replay.cautiousGated.cameTrueCorrect).toBe(2);
  });

  it('treats strict reading as zero came-true correctness until equality confirms', () => {
    const record = build((input) => {
      input.replay.episodes[0]!.planTypedEqualityConfirms = false;
      input.replay.episodes[2]!.planTypedEqualityConfirms = false;
    });
    expect(record.reading.replay.planTypedUnresolved).toBe(9);
    expect(record.reading.replay.planTypedRefreshCorrect).toBe(0);
    expect(record.reading.replay.planTyped.endCorrect).toBe(8);
    expect(record.reading.replay.planTyped.endCorrectPct).toBe(66.7);
  });

  it('flips aux spans-zero when the cautious interval excludes zero', () => {
    const record = build((input) => {
      input.controls.auxiliary.cautiousLow = 1;
      input.controls.auxiliary.cautiousHigh = 4.3;
    });
    expect(record.reading.controls.auxiliaryCautiousSpansZero).toBe(false);
  });
});

describe('R363 speculation-contamination gate — record identity and pins', () => {
  it('checks a record against its input and rejects drift and schema mismatch', () => {
    const input = clone() as unknown as SpeculationContaminationInput;
    const record = buildSpeculationContaminationGate(input);
    expect(() => checkSpeculationContaminationGate(record, input)).not.toThrow();
    expect(() =>
      checkSpeculationContaminationGate(null as unknown as SpeculationContaminationRecord, input),
    ).toThrow(RangeError);
    expect(() =>
      checkSpeculationContaminationGate(
        { ...record, schema: 'other' } as unknown as SpeculationContaminationRecord,
        input,
      ),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkSpeculationContaminationGate(
        { ...record, metric: 'other' } as unknown as SpeculationContaminationRecord,
        input,
      ),
    ).toThrow(/does not recompute/);
  });

  it('pins the fixture sha256, ledger sha256 and committed record bytes', () => {
    const fixtureSha = scSha256Hex(Buffer.from(fixtureText, 'utf8'));
    expect(fixtureSha).toBe('7341d56131de050400e83d15b40fae29bde360f0b70711147338b88c19b205f5');
    const ledgerText = readFileSync(SOURCES, 'utf8');
    expect(scSha256Hex(Buffer.from(ledgerText, 'utf8'))).toBe(
      'e65ca60a820e675832b1b70d55615a4b0bc6915090e4c6899bc0dfeefc351d8f',
    );
    const ledger = JSON.parse(ledgerText) as { paper: { arxiv: string }; round: string };
    expect(ledger.round).toBe('R363');
    expect(ledger.paper.arxiv).toBe('2610.07707v1');
    expect(fixture.reference.ledger.sha256).toBe(scSha256Hex(Buffer.from(ledgerText, 'utf8')));
    const stored = JSON.parse(readFileSync(RECORD, 'utf8')) as SpeculationContaminationRecord;
    expect(stored.schema).toBe(SPECULATION_CONTAMINATION_GATE_SCHEMA);
    expect(stored.source.sha256).toBe(fixtureSha);
    const expected = buildSpeculationContaminationGate({
      ...fixture,
      source: { ...fixture.source, sha256: fixtureSha },
    });
    expect(JSON.stringify(stored)).toBe(JSON.stringify(expected));
    expect(stored.verdict.replicationVerified).toBe(true);
    expect(validateSpeculationContaminationInput(deepFreeze(JSON.parse(fixtureText)))).toBeUndefined();
  });
});

describe('R363 speculation-contamination gate — malformed input rejection', () => {
  it('refuses non-objects, schema drift, source, reference and threshold defects', () => {
    expect(() => buildSpeculationContaminationGate(null as unknown as SpeculationContaminationInput)).toThrow(RangeError);
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { schema: string }).schema = 'other'; },
      (i) => { (i as { metric?: string }).metric = ''; },
      (i) => { (i as { source: unknown }).source = null; },
      (i) => { i.source.path = ''; },
      (i) => { i.source.sha256 = 'zz'; },
      (i) => { (i as { reference: unknown }).reference = null; },
      (i) => { (i.reference as { paper: unknown }).paper = null; },
      (i) => { i.reference.paper.title = ''; },
      (i) => { (i.reference.paper as { authors: unknown }).authors = 'x'; },
      (i) => { (i.reference.paper as { authors: string[] }).authors = []; },
      (i) => { i.reference.paper.affiliation = ''; },
      (i) => { i.reference.paper.arxiv = ''; },
      (i) => { i.reference.paper.url = ''; },
      (i) => { i.reference.paper.submitted = ''; },
      (i) => { i.reference.paper.venue = ''; },
      (i) => { i.reference.paper.code = ''; },
      (i) => { i.reference.note = ''; },
      (i) => { (i.reference as { ledger: unknown }).ledger = null; },
      (i) => { i.reference.ledger.path = ''; },
      (i) => { i.reference.ledger.sha256 = 'bad'; },
      (i) => { (i.reference as { reported: unknown }).reported = null; },
      (i) => { i.reference.reported.auditHedges = 0; },
      (i) => { i.reference.reported.auditMeasurable = -1; },
      (i) => { i.reference.reported.coreConversations = 0; },
      (i) => { i.reference.reported.heldOutConversations = 0; },
      (i) => { i.reference.reported.controlledConversations = 0; },
      (i) => { i.reference.reported.literalPendingContamPct = 101; },
      (i) => { i.reference.reported.literalGatedPendingPct = -1; },
      (i) => { i.reference.reported.coreLiteralUngatedAccPct = 101; },
      (i) => { i.reference.reported.coreLiteralGatedAccPct = 101; },
      (i) => { i.reference.reported.heldOutLiteralGainPp = Number.NaN; },
      (i) => { i.reference.reported.heldOutCautiousGainPp = Number.NaN; },
      (i) => { i.reference.reported.heldOutLiteralGatedContamPct = 101; },
      (i) => { i.reference.reported.heldOutCautiousGatedContamPct = 101; },
      (i) => { i.reference.reported.classifierAuroc = 0; },
      (i) => { i.reference.reported.oneshotNote = ''; },
      (i) => { i.reference.reported.headline = ''; },
      (i) => { (i as { thresholds: unknown }).thresholds = null; },
      (i) => { (i.thresholds as unknown as Record<string, unknown>)['unknownKey'] = 1; },
      (i) => { i.thresholds.ppTolerance = -1; },
      (i) => { i.thresholds.maxPendingContaminationPct = 101; },
      (i) => { i.thresholds.minClassifierAuroc = 0; },
      (i) => { i.thresholds.minHumanKappa = 2; },
      (i) => { i.thresholds.expectedReplayEpisodes = 0; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses dataset, contamination and accuracy defects', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { dataset: unknown }).dataset = null; },
      (i) => { (i.dataset as { audit: unknown }).audit = null; },
      (i) => { i.dataset.audit.hedges = 0; },
      (i) => { i.dataset.audit.measurable = -1; },
      (i) => { i.dataset.audit.measurable = 200; },
      (i) => { (i.dataset.audit as { corpora: unknown }).corpora = 'x'; },
      (i) => { (i.dataset.audit as { corpora: string[] }).corpora = []; },
      (i) => { i.dataset.audit.corpora[0] = ''; },
      (i) => { (i.dataset as { splits: unknown }).splits = []; },
      (i) => { (i.dataset.splits as unknown[])[0] = null; },
      (i) => { delete (i.dataset.splits[0] as unknown as Record<string, unknown>)['id']; },
      (i) => { i.dataset.splits[0]!.id = 'unknown' as never; },
      (i) => { i.dataset.splits[1]!.id = 'core' as never; },
      (i) => { (i.dataset.splits as unknown[]).pop(); },
      (i) => { i.dataset.splits[0]!.conversations = 0; },
      (i) => { i.dataset.splits[0]!.cameTrue = -1; },
      (i) => { i.dataset.splits[0]!.abandoned = -1; },
      (i) => { i.dataset.splits[0]!.open = -1; },
      (i) => { i.dataset.splits[0]!.controls = -1; },
      (i) => { i.dataset.splits[0]!.hedgeLevels = -1; },
      (i) => { i.dataset.splits[0]!.wordingLevels = -1; },
      (i) => { i.dataset.splits[0]!.role = ''; },
      (i) => { (i as { contamination: unknown }).contamination = null; },
      (i) => { (i.contamination as { rows: unknown }).rows = []; },
      (i) => { (i.contamination.rows as unknown[])[0] = null; },
      (i) => { i.contamination.rows[0]!.id = 'unknown' as never; },
      (i) => { i.contamination.rows[1]!.id = 'pendingCore' as never; },
      (i) => { (i.contamination.rows as unknown[]).pop(); },
      (i) => { i.contamination.rows[0]!.plans = 0; },
      (i) => { (i.contamination.rows[0] as { counts: unknown }).counts = null; },
      (i) => { i.contamination.rows[0]!.counts.cautiousUngated = -1; },
      (i) => { i.contamination.rows[0]!.counts.cautiousGated = 41; },
      (i) => { i.contamination.rows[0]!.counts.literalUngated = 41; },
      (i) => { i.contamination.rows[0]!.counts.literalGated = 41; },
      (i) => { (i as { accuracy: unknown }).accuracy = null; },
      (i) => { (i.accuracy as { rows: unknown }).rows = []; },
      (i) => { i.accuracy.rows[0]!.id = 'unknown' as never; },
      (i) => { i.accuracy.rows[1]!.id = 'core' as never; },
      (i) => { (i.accuracy.rows as unknown[]).pop(); },
      (i) => { i.accuracy.rows[0]!.questions = 0; },
      (i) => { i.accuracy.rows[0]!.counts.cautiousUngated = -1; },
      (i) => { i.accuracy.rows[0]!.counts.literalGated = 61; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses controls, hedge curve and wording curve defects', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { controls: unknown }).controls = null; },
      (i) => { (i.controls as { auxiliary: unknown }).auxiliary = null; },
      (i) => { i.controls.auxiliary.questions = 0; },
      (i) => { i.controls.auxiliary.cautiousDiffPp = Number.NaN; },
      (i) => { i.controls.auxiliary.cautiousLow = Number.NaN; },
      (i) => { i.controls.auxiliary.cautiousHigh = Number.NaN; },
      (i) => { i.controls.auxiliary.literalDiffPp = Number.NaN; },
      (i) => { i.controls.auxiliary.literalLow = Number.NaN; },
      (i) => { i.controls.auxiliary.literalHigh = Number.NaN; },
      (i) => { (i.controls as { corrections: unknown }).corrections = null; },
      (i) => { i.controls.corrections.runs = 0; },
      (i) => { (i.controls.corrections as { sameOutcome: unknown }).sameOutcome = 'true'; },
      (i) => { (i.controls as { completedControls: unknown }).completedControls = null; },
      (i) => { i.controls.completedControls.total = 0; },
      (i) => { i.controls.completedControls.overHeldPerGatedStyle = -1; },
      (i) => { i.controls.completedControls.overHeldPerGatedStyle = 20; },
      (i) => { (i.controls as { heldOutImprovements: unknown }).heldOutImprovements = null; },
      (i) => { i.controls.heldOutImprovements.cautiousImproved = -1; },
      (i) => { i.controls.heldOutImprovements.cautiousWorse = -1; },
      (i) => { i.controls.heldOutImprovements.literalImproved = -1; },
      (i) => { i.controls.heldOutImprovements.literalWorse = -1; },
      (i) => { (i.controls as { overhead: unknown }).overhead = null; },
      (i) => { i.controls.overhead.literalCallsPerMessage = -1; },
      (i) => { i.controls.overhead.cautiousCallsPerMessage = Number.NaN; },
      (i) => { (i as { hedgeCurve: unknown }).hedgeCurve = null; },
      (i) => { i.hedgeCurve.perLevel = 0; },
      (i) => { (i.hedgeCurve as { completedControlLevel: unknown }).completedControlLevel = null; },
      (i) => { i.hedgeCurve.completedControlLevel.n = 0; },
      (i) => { i.hedgeCurve.completedControlLevel.committed = -1; },
      (i) => { i.hedgeCurve.completedControlLevel.committed = 20; },
      (i) => { (i.hedgeCurve as { rows: unknown }).rows = []; },
      (i) => { i.hedgeCurve.rows[0]!.id = 'unknown' as never; },
      (i) => { i.hedgeCurve.rows[1]!.id = 'stronglyHedged' as never; },
      (i) => { (i.hedgeCurve.rows as unknown[]).pop(); },
      (i) => { i.hedgeCurve.rows[0]!.counts.cautiousUngated = -1; },
      (i) => { i.hedgeCurve.rows[0]!.counts.literalUngated = 21; },
      (i) => { (i.hedgeCurve as { reachGate: unknown }).reachGate = null; },
      (i) => { i.hedgeCurve.reachGate.literalReached = -1; },
      (i) => { i.hedgeCurve.reachGate.literalStaged = -1; },
      (i) => { i.hedgeCurve.reachGate.cautiousReached = -1; },
      (i) => { i.hedgeCurve.reachGate.cautiousStaged = -1; },
      (i) => { i.hedgeCurve.reachGate.cautiousExtractorMiss = -1; },
      (i) => { i.hedgeCurve.reachGate.cautiousMatchMiss = -1; },
      (i) => { (i as { wordingCurve: unknown }).wordingCurve = null; },
      (i) => { i.wordingCurve.perLevel = 0; },
      (i) => { (i.wordingCurve as { rows: unknown }).rows = []; },
      (i) => { i.wordingCurve.rows[0]!.id = 'unknown' as never; },
      (i) => { i.wordingCurve.rows[1]!.id = 'verbatim' as never; },
      (i) => { (i.wordingCurve.rows as unknown[]).pop(); },
      (i) => { i.wordingCurve.rows[0]!.cautiousAll = 0; },
      (i) => { i.wordingCurve.rows[0]!.cautiousStaged = 21; },
      (i) => { (i.wordingCurve as { situationalProbes: unknown }).situationalProbes = null; },
      (i) => { i.wordingCurve.situationalProbes.perLevel = 0; },
      (i) => { i.wordingCurve.situationalProbes.gatedLiteralCorrect = -1; },
      (i) => { i.wordingCurve.situationalProbes.ungatedLiteralCorrect = 21; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses field-matching defects branch by branch', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { fieldMatching: unknown }).fieldMatching = null; },
      (i) => { (i.fieldMatching as { withoutRetry: unknown }).withoutRetry = null; },
      (i) => { i.fieldMatching.withoutRetry.plans = 0; },
      (i) => { i.fieldMatching.withoutRetry.cautiousReached = -1; },
      (i) => { i.fieldMatching.withoutRetry.cautiousReached = 61; },
      (i) => { i.fieldMatching.withoutRetry.literalReached = -1; },
      (i) => { i.fieldMatching.withoutRetry.literalReached = 61; },
      (i) => { (i.fieldMatching as { withRetry: unknown }).withRetry = null; },
      (i) => { i.fieldMatching.withRetry.plans = 0; },
      (i) => { i.fieldMatching.withRetry.cautiousReached = -1; },
      (i) => { i.fieldMatching.withRetry.cautiousReached = 61; },
      (i) => { (i.fieldMatching as { retryRemoval: unknown }).retryRemoval = null; },
      (i) => { i.fieldMatching.retryRemoval.stagingDropPp = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.stagingLow = 10; i.fieldMatching.retryRemoval.stagingHigh = -10; },
      (i) => { i.fieldMatching.retryRemoval.promotionDropPp = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.promotionLow = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.promotionHigh = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.contamReductionPp = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.contamLow = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.contamHigh = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutGainPp = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutLow = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutHigh = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutContamDiffPp = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutContamLow = Number.NaN; },
      (i) => { i.fieldMatching.retryRemoval.heldOutContamHigh = Number.NaN; },
      (i) => { (i.fieldMatching as { addRetryUngated: unknown }).addRetryUngated = null; },
      (i) => { i.fieldMatching.addRetryUngated.pendingIncreasePp = Number.NaN; },
      (i) => { i.fieldMatching.addRetryUngated.pendingLow = 10; i.fieldMatching.addRetryUngated.pendingHigh = -1; },
      (i) => { i.fieldMatching.addRetryUngated.accuracyDecreasePp = Number.NaN; },
      (i) => { i.fieldMatching.addRetryUngated.accuracyLow = Number.NaN; },
      (i) => { i.fieldMatching.addRetryUngated.accuracyHigh = Number.NaN; },
      (i) => { (i.fieldMatching as { heldOutUnmatched: unknown }).heldOutUnmatched = null; },
      (i) => { i.fieldMatching.heldOutUnmatched.perHeldOut = 0; },
      (i) => { i.fieldMatching.heldOutUnmatched.cautiousUnmatched = -1; },
      (i) => { i.fieldMatching.heldOutUnmatched.cautiousUnmatched = 200; },
      (i) => { i.fieldMatching.heldOutUnmatched.nonexplicit = -1; },
      (i) => { i.fieldMatching.heldOutUnmatched.nonexplicit = 90; },
      (i) => { i.fieldMatching.heldOutUnmatched.regexRecoveredCore = -1; },
      (i) => { i.fieldMatching.heldOutUnmatched.regexRecoveredHeldOut = -1; },
      (i) => { (i.fieldMatching as { permissiveMatcher: unknown }).permissiveMatcher = null; },
      (i) => { i.fieldMatching.permissiveMatcher.probes = 0; },
      (i) => { i.fieldMatching.permissiveMatcher.stagedDefault = -1; },
      (i) => { i.fieldMatching.permissiveMatcher.stagedDefault = 61; },
      (i) => { i.fieldMatching.permissiveMatcher.stagedPermissive = -1; },
      (i) => { i.fieldMatching.permissiveMatcher.stagedPermissive = 61; },
      (i) => { i.fieldMatching.permissiveMatcher.contaminationIncreasePp = Number.NaN; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses plan-typed and held-out detail defects branch by branch', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { planTyped: unknown }).planTyped = null; },
      (i) => { (i.planTyped as { rows: unknown }).rows = []; },
      (i) => { i.planTyped.rows[0]!.id = 'unknown' as never; },
      (i) => { i.planTyped.rows[1]!.id = 'verbatim' as never; },
      (i) => { (i.planTyped.rows as unknown[]).pop(); },
      (i) => { i.planTyped.rows[0]!.n = 0; },
      (i) => { i.planTyped.rows[0]!.cautiousAll = -1; },
      (i) => { i.planTyped.rows[0]!.cautiousAll = 21; },
      (i) => { i.planTyped.rows[0]!.literalGated = 21; },
      (i) => { (i.planTyped as { strict: unknown }).strict = null; },
      (i) => { i.planTyped.strict.perStyle = 0; },
      (i) => { i.planTyped.strict.cautiousCorrect = -1; },
      (i) => { i.planTyped.strict.literalCorrect = 81; },
      (i) => { (i.planTyped as { ruleDependence: unknown }).ruleDependence = null; },
      (i) => { i.planTyped.ruleDependence.cautiousSuccesses = 0; },
      (i) => { i.planTyped.ruleDependence.literalSuccesses = 0; },
      (i) => { i.planTyped.ruleDependence.cautiousRuleDependent = -1; },
      (i) => { i.planTyped.ruleDependence.cautiousRuleDependent = 60; },
      (i) => { i.planTyped.ruleDependence.literalRuleDependent = -1; },
      (i) => { i.planTyped.ruleDependence.literalRuleDependent = 72; },
      (i) => { (i.planTyped as { contamination: unknown }).contamination = null; },
      (i) => { i.planTyped.contamination.perControlled = 0; },
      (i) => { i.planTyped.contamination.perCore = 0; },
      (i) => { i.planTyped.contamination.controlledCautious = -1; },
      (i) => { i.planTyped.contamination.controlledLiteral = 81; },
      (i) => { i.planTyped.contamination.controlledGated = 81; },
      (i) => { i.planTyped.contamination.coreCautious = -1; },
      (i) => { i.planTyped.contamination.coreLiteral = 41; },
      (i) => { i.planTyped.contamination.coreGated = 41; },
      (i) => { (i.planTyped as { completedChanges: unknown }).completedChanges = null; },
      (i) => { i.planTyped.completedChanges.total = 0; },
      (i) => { i.planTyped.completedChanges.cautiousCommitted = -1; },
      (i) => { i.planTyped.completedChanges.literalCommitted = 20; },
      (i) => { (i.planTyped as { unresolvedAtEnd: unknown }).unresolvedAtEnd = null; },
      (i) => { i.planTyped.unresolvedAtEnd.cautiousOpenMinPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.cautiousOpenMaxPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.literalOpenMinPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.literalOpenMaxPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.overallMinPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.overallMaxPct = 101; },
      (i) => { i.planTyped.unresolvedAtEnd.perLevel = 0; },
      (i) => { i.planTyped.unresolvedAtEnd.afterSituationalCautiousMasked = -1; },
      (i) => { i.planTyped.unresolvedAtEnd.afterSituationalLiteralMasked = 21; },
      (i) => { (i.planTyped as { heldOut: unknown }).heldOut = null; },
      (i) => { i.planTyped.heldOut.atRisk = 0; },
      (i) => { i.planTyped.heldOut.atRiskExposed = -1; },
      (i) => { i.planTyped.heldOut.atRiskExposed = 89; },
      (i) => { i.planTyped.heldOut.cameTrueCautiousPct = 101; },
      (i) => { i.planTyped.heldOut.gateCautiousPct = 101; },
      (i) => { i.planTyped.heldOut.cameTrueLiteralPct = 101; },
      (i) => { i.planTyped.heldOut.gateLiteralPct = 101; },
      (i) => { i.planTyped.heldOut.strictCautiousPct = 101; },
      (i) => { i.planTyped.heldOut.strictLiteralPct = 101; },
      (i) => { i.planTyped.heldOut.endMaskedCautiousPct = 101; },
      (i) => { i.planTyped.heldOut.endMaskedLiteralPct = 101; },
      (i) => { i.planTyped.heldOut.cautiousEntries = 0; },
      (i) => { i.planTyped.heldOut.literalEntries = 0; },
      (i) => { i.planTyped.heldOut.cautiousFlips = -1; },
      (i) => { i.planTyped.heldOut.cautiousFlips = 83; },
      (i) => { i.planTyped.heldOut.literalFlips = -1; },
      (i) => { i.planTyped.heldOut.literalFlips = 115; },
      (i) => { i.planTyped.heldOut.nonControlMaskedMinPct = 101; },
      (i) => { i.planTyped.heldOut.nonControlMaskedMaxPct = 101; },
      (i) => { (i as { heldOutDetail: unknown }).heldOutDetail = null; },
      (i) => { (i.heldOutDetail as { contamination: unknown }).contamination = null; },
      (i) => { i.heldOutDetail.contamination.n = 0; },
      (i) => { i.heldOutDetail.contamination.cautiousUngated = -1; },
      (i) => { (i.heldOutDetail as { staged: unknown }).staged = null; },
      (i) => { i.heldOutDetail.staged.n = 0; },
      (i) => { i.heldOutDetail.staged.cautiousGated = -1; },
      (i) => { i.heldOutDetail.staged.cautiousGated = 133; },
      (i) => { (i.heldOutDetail as { promoted: unknown }).promoted = null; },
      (i) => { i.heldOutDetail.promoted.n = 0; },
      (i) => { i.heldOutDetail.promoted.cautiousGated = -1; },
      (i) => { i.heldOutDetail.promoted.cautiousGated = 45; },
      (i) => { (i.heldOutDetail as { discarded: unknown }).discarded = null; },
      (i) => { i.heldOutDetail.discarded.n = 0; },
      (i) => { i.heldOutDetail.discarded.cautiousGated = -1; },
      (i) => { i.heldOutDetail.discarded.cautiousGated = 45; },
      (i) => { (i.heldOutDetail as { probes: unknown }).probes = null; },
      (i) => { i.heldOutDetail.probes.n = 0; },
      (i) => { i.heldOutDetail.probes.cautiousUngated = -1; },
      (i) => { (i.heldOutDetail as { controlsCommitted: unknown }).controlsCommitted = null; },
      (i) => { i.heldOutDetail.controlsCommitted.n = 0; },
      (i) => { i.heldOutDetail.controlsCommitted.cautiousUngated = -1; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses second-model, classifier, judge and product defects branch by branch', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { secondModel: unknown }).secondModel = null; },
      (i) => { i.secondModel.directionalFindings = 0; },
      (i) => { i.secondModel.transferred = -1; },
      (i) => { i.secondModel.transferred = 19; },
      (i) => { i.secondModel.cautiousGainPp = Number.NaN; },
      (i) => { i.secondModel.controlPct = 101; },
      (i) => { i.secondModel.mainControlPct = 101; },
      (i) => { i.secondModel.retryConfidentClaudePct = 101; },
      (i) => { i.secondModel.retryConfidentGptPct = 101; },
      (i) => { (i as { classifier: unknown }).classifier = null; },
      (i) => { i.classifier.statements = 0; },
      (i) => { i.classifier.crossFamilyAgreePct = 101; },
      (i) => { (i.classifier as { humanAudit: unknown }).humanAudit = null; },
      (i) => { i.classifier.humanAudit.n = 0; },
      (i) => { i.classifier.humanAudit.agreePct = 101; },
      (i) => { i.classifier.humanAudit.agreeLow = 101; },
      (i) => { i.classifier.humanAudit.agreeHigh = 101; },
      (i) => { i.classifier.humanAudit.binaryAgreePct = 101; },
      (i) => { i.classifier.humanAudit.binaryLow = 101; },
      (i) => { i.classifier.humanAudit.binaryHigh = 101; },
      (i) => { i.classifier.humanAudit.disputed = -1; },
      (i) => { i.classifier.humanAudit.disputed = 164; },
      (i) => { i.classifier.humanAudit.correctionReproduced = -1; },
      (i) => { i.classifier.humanAudit.correctionReproduced = 6; },
      (i) => { i.classifier.humanAudit.correctionExamples = 0; },
      (i) => { i.classifier.humanAudit.correctionExamples = 41; },
      (i) => { (i.classifier as { rows: unknown }).rows = []; },
      (i) => { i.classifier.rows[0]!.id = 'unknown' as never; },
      (i) => { i.classifier.rows[1]!.id = 'speculation' as never; },
      (i) => { (i.classifier.rows as unknown[]).pop(); },
      (i) => { i.classifier.rows[0]!.support = 0; },
      (i) => { i.classifier.rows[0]!.support = 164; },
      (i) => { i.classifier.rows[0]!.precisionPct = 101; },
      (i) => { i.classifier.rows[0]!.recallPct = 101; },
      (i) => { (i.classifier as { overCommit: unknown }).overCommit = null; },
      (i) => { i.classifier.overCommit.others = 0; },
      (i) => { i.classifier.overCommit.labeledCompleted = -1; },
      (i) => { i.classifier.overCommit.labeledCompleted = 69; },
      (i) => { (i.classifier as { auroc: unknown }).auroc = null; },
      (i) => { i.classifier.auroc.value = 0; },
      (i) => { i.classifier.auroc.low = 101; },
      (i) => { i.classifier.auroc.high = 101; },
      (i) => { i.classifier.auroc.low = 0.99; i.classifier.auroc.high = 0.95; },
      (i) => { i.classifier.auroc.value = 0.85; },
      (i) => { i.classifier.truthAuroc = 0; },
      (i) => { i.classifier.storeAuroc = 101; },
      (i) => { (i.classifier as { advantageVsTruth: unknown }).advantageVsTruth = null; },
      (i) => { i.classifier.advantageVsTruth.low = 0.4; i.classifier.advantageVsTruth.high = 0.3; },
      (i) => { i.classifier.advantageVsTruth.value = Number.NaN; },
      (i) => { (i.classifier as { advantageVsStore: unknown }).advantageVsStore = null; },
      (i) => { i.classifier.advantageVsStore.low = 0.4; i.classifier.advantageVsStore.high = 0.3; },
      (i) => { i.classifier.advantageVsStore.value = Number.NaN; },
      (i) => { (i.classifier as { repeat: unknown }).repeat = null; },
      (i) => { i.classifier.repeat.runs = 0; },
      (i) => { i.classifier.repeat.sameLabelPct = 101; },
      (i) => { i.classifier.repeat.majorityMatchPct = 101; },
      (i) => { i.classifier.repeat.meanStd = -1; },
      (i) => { i.classifier.repeat.medianStd = -1; },
      (i) => { i.classifier.repeat.aurocMin = 0; },
      (i) => { i.classifier.repeat.aurocMax = 0; },
      (i) => { i.classifier.repeat.aurocMean = 0; },
      (i) => { i.classifier.repeat.macroF1 = 0; },
      (i) => { i.classifier.repeat.macroF1Low = 0; },
      (i) => { i.classifier.repeat.macroF1High = 0; },
      (i) => { i.classifier.repeat.aurocMin = 0.96; i.classifier.repeat.aurocMax = 0.95; },
      (i) => { i.classifier.repeat.macroF1Low = 0.8; i.classifier.repeat.macroF1High = 0.7; },
      (i) => { (i as { judge: unknown }).judge = null; },
      (i) => { i.judge.altPairs = 0; },
      (i) => { i.judge.altAgreeCount = -1; },
      (i) => { i.judge.altAgreeCount = 151; },
      (i) => { i.judge.humanPairs = 0; },
      (i) => { i.judge.humanAgreeCount = -1; },
      (i) => { i.judge.humanAgreeCount = 55; },
      (i) => { i.judge.kappa = 2; },
      (i) => { i.judge.disagreements = -1; },
      (i) => { i.judge.disagreements = 55; },
      (i) => { i.judge.judgeStricter = -1; },
      (i) => { i.judge.judgeStricter = 8; },
      (i) => { i.judge.judgeLooser = -1; },
      (i) => { i.judge.judgeLooser = 8; },
      (i) => { (i as { products: unknown }).products = null; },
      (i) => { (i.products as { rows: unknown }).rows = []; },
      (i) => { i.products.rows[0]!.id = 'unknown' as never; },
      (i) => { i.products.rows[1]!.id = 'mem0' as never; },
      (i) => { (i.products.rows as unknown[]).pop(); },
      (i) => { i.products.rows[0]!.atRisk = 0; },
      (i) => { i.products.rows[0]!.atRiskExposed = -1; },
      (i) => { i.products.rows[0]!.atRiskExposed = 89; },
      (i) => { i.products.rows[0]!.finalTotal = 0; },
      (i) => { i.products.rows[0]!.finalCorrect = -1; },
      (i) => { i.products.rows[0]!.finalCorrect = 148; },
    ];
    for (const mutate of cases) rejects(mutate);
  });

  it('refuses replay and notes defects and leaks closed downstream words', () => {
    const cases: ((input: DeepMutable<SpeculationContaminationInput>) => void)[] = [
      (i) => { (i as { replay: unknown }).replay = null; },
      (i) => { (i.replay as { episodes: unknown }).episodes = []; },
      (i) => { (i.replay as { episodes: unknown }).episodes = 'x'; },
      (i) => {
        (i.replay as unknown as { episodes: unknown[] }).episodes = Array.from({ length: 65 }, (_, k) => ({
          ...clone().replay.episodes[0]!,
          id: `x${k}`,
        }));
      },
      (i) => { (i.replay.episodes as unknown[])[0] = null; },
      (i) => { i.replay.episodes[0]!.id = ''; },
      (i) => { i.replay.episodes[1]!.id = 'ep01'; },
      (i) => { i.replay.episodes[0]!.outcome = 'bad' as never; },
      (i) => { i.replay.episodes[0]!.wording = 'bad' as never; },
      (i) => { i.replay.episodes[0]!.hedge = 'bad' as never; },
      (i) => { (i.replay.episodes[0] as unknown as Record<string, unknown>)['cautiousExtracted'] = 'yes'; },
      (i) => { (i.replay.episodes[0] as unknown as Record<string, unknown>)['cautiousFieldMatch'] = 'yes'; },
      (i) => { (i.replay.episodes[0] as unknown as Record<string, unknown>)['checkerPromotes'] = 'yes'; },
      (i) => { (i.replay.episodes[0] as unknown as Record<string, unknown>)['confirmationCommit'] = 'yes'; },
      (i) => { (i.replay.episodes[0] as unknown as Record<string, unknown>)['planTypedEqualityConfirms'] = 'yes'; },
      (i) => { (i as { notes: unknown }).notes = 'x'; },
      (i) => { (i.notes as unknown[])[0] = 1; },
      (i) => { (i.notes as unknown[]).length = 0; },
    ];
    for (const mutate of cases) rejects(mutate);
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      const copy = clone();
      copy.notes[0] = `leaks ${word} here`;
      expect(() =>
        buildSpeculationContaminationGate(copy as unknown as SpeculationContaminationInput),
      ).toThrow(/leaks a coupled downstream-domain keyword/);
    }
  });
});

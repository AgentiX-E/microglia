/**
 * Tests for the R362 memory-use calibration gate.
 *
 * Arithmetic, Wilson intervals, channel accounting, partition residuals and the controlled-pair
 * replay are exercised directly; the committed fixture is perturbed for every one of the 21
 * verdicts, and malformed inputs are refused branch by branch. Published paper numbers are
 * reference only and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MEMORY_USE_CALIBRATION_GATE_SCHEMA,
  MEMORY_USE_CALIBRATION_GATE_METRIC,
  USE_LEVELS,
  USE_RANK,
  FRONTIER_MODEL_IDS,
  MODEL_IDS,
  TRAINING_METHODS,
  SEESAW_METHODS,
  LOCALIZATION_VARIANTS,
  GRANULARITIES,
  SIGNALS,
  ETA_VALUES,
  CHANNEL_IDS,
  CHANNEL_LOCALIZATIONS,
  CORRECT_USE_CHANNELS,
  ERROR_CHANNELS,
  DOMAIN_IDS,
  CREDIT_LABELS,
  FAMILIES,
  REPLAY_POLICIES,
  round1,
  round2,
  round4,
  sha256Hex,
  near,
  wilson95,
  validateMemoryUseCalibrationInput,
  buildMemoryUseCalibrationGate,
  checkMemoryUseCalibrationGate,
  memoryUseCalibrationGateLines,
  type MemoryUseCalibrationInput,
  type MemoryUseCalibrationRecord,
  type MemoryUseVerdict,
} from '../memory-use-calibration-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/memory-use-calibration-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/memory-use-calibration-sources-r362.json');
const RECORD = resolve(here, '../../../../../eval/results/poc-memory-use-calibration-gate-r362.json');
const fixtureText = readFileSync(FIXTURE, 'utf8');
const fixture = JSON.parse(fixtureText) as MemoryUseCalibrationInput;

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<MemoryUseCalibrationInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<MemoryUseCalibrationInput>;
}

function build(
  mutate: (input: DeepMutable<MemoryUseCalibrationInput>) => void = () => {},
): MemoryUseCalibrationRecord {
  const copy = clone();
  mutate(copy);
  return buildMemoryUseCalibrationGate(copy as unknown as MemoryUseCalibrationInput);
}

function rejects(
  mutate: (input: DeepMutable<MemoryUseCalibrationInput>) => void,
  pattern: RegExp = /must be|unknown|duplicate|missing|leaks/,
): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildMemoryUseCalibrationGate(copy as unknown as MemoryUseCalibrationInput)).toThrow(
    pattern,
  );
}

function flips(
  mutate: (input: DeepMutable<MemoryUseCalibrationInput>) => void,
  key: keyof MemoryUseCalibrationRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key], `${String(key)} did not flip`).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
}

function flipsAlone(
  mutate: (input: DeepMutable<MemoryUseCalibrationInput>) => void,
  key: keyof MemoryUseCalibrationRecord['verdict'],
): void {
  const record = build(mutate);
  expect(record.verdict[key], `${String(key)} did not flip`).toBe(false);
  expect(record.verdict.replicationVerified).toBe(false);
  const keys = Object.keys(record.verdict) as (keyof MemoryUseVerdict)[];
  for (const other of keys) {
    if (other === key || other === 'replicationVerified') continue;
    expect(record.verdict[other], `${String(key)} leaked into ${String(other)}`).toBe(true);
  }
}

function row<T extends { readonly id: string }>(rows: readonly T[], id: string): T {
  const found = rows.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`missing row ${id}`);
  return found;
}

describe('R362 memory-use calibration gate — constants and helpers', () => {
  it('exposes the schema, metric, enumerations and helpers', () => {
    expect(MEMORY_USE_CALIBRATION_GATE_SCHEMA).toBe('microglia.memory-use-calibration-gate/1');
    expect(MEMORY_USE_CALIBRATION_GATE_METRIC).toBe('memory-use@scs-vs-exact/1');
    expect(USE_LEVELS).toEqual(['Ignore', 'Bound', 'Control']);
    expect(USE_RANK).toEqual({ Ignore: 0, Bound: 1, Control: 2 });
    expect(FRONTIER_MODEL_IDS).toHaveLength(9);
    expect(MODEL_IDS).toEqual(['qwen38B', 'ministral38B', 'qwen3535BA3B']);
    expect(TRAINING_METHODS).toHaveLength(8);
    expect(SEESAW_METHODS).toHaveLength(5);
    expect(LOCALIZATION_VARIANTS).toHaveLength(4);
    expect(GRANULARITIES).toEqual(['sentence', 'token']);
    expect(SIGNALS).toEqual(['absolute', 'ordered']);
    expect(ETA_VALUES).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(CHANNEL_IDS).toHaveLength(9);
    expect(CHANNEL_LOCALIZATIONS).toEqual(['sequence-level', 'supported', 'suppressed']);
    expect(CORRECT_USE_CHANNELS).toEqual(['aPlus', 'bPlus', 'cPlus']);
    expect(ERROR_CHANNELS).toHaveLength(6);
    expect(DOMAIN_IDS).toEqual(['health', 'general', 'coding']);
    expect(CREDIT_LABELS).toEqual(['Irrelevant', 'Partial', 'Key']);
    expect(FAMILIES).toEqual(['closed', 'open']);
    expect(REPLAY_POLICIES).toEqual(['overSkewed', 'underSkewed', 'calibrated']);
    expect(round1(84.326)).toBe(84.3);
    expect(round2(18.125)).toBe(18.13);
    expect(round2(1.234)).toBe(1.23);
    expect(round4(0.125)).toBe(0.125);
    expect(round4(0.3333333)).toBe(0.3333);
    expect(near(0.972, 0.972, 0.001)).toBe(true);
    expect(near(0.972, 0.98, 0.001)).toBe(false);
    expect(sha256Hex(Buffer.from('r362', 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(Buffer.from('r362', 'utf8'))).toBe(sha256Hex(Buffer.from('r362', 'utf8')));
    expect(wilson95(145, 150)).toEqual({ low: 92.4, high: 98.6 });
    expect(wilson95(111, 150)).toEqual({ low: 66.4, high: 80.4 });
    expect(wilson95(150, 150).high).toBe(100);
  });
});

describe('R362 memory-use calibration gate — full fixture reading', () => {
  it('recomputes all readings and every verdict is true', () => {
    const record = build();
    expect(record.schema).toBe(MEMORY_USE_CALIBRATION_GATE_SCHEMA);
    expect(record.metric).toBe(MEMORY_USE_CALIBRATION_GATE_METRIC);
    expect(record.source.path).toBe('eval/fixtures/memory-use-calibration-gate.json');
    expect(record.source.sha256).toBe(fixture.source.sha256);
    expect(record.reference).toEqual(fixture.reference);
    expect(record.notes).toEqual(fixture.notes);

    const d = record.reading.dataset;
    expect(d).toEqual({
      domainCount: 3,
      examplesSum: 15000,
      blocksSum: 74800,
      atomsSum: 234220,
      idealSum: 234220,
      remainingTrain: 12000,
      ignorePctComputed: 84.3,
      boundPctComputed: 8.1,
      controlPctComputed: 7.6,
      mixedPctComputed: 99.66,
    });

    const fr = record.reading.frontier;
    expect(fr.models).toBe(9);
    expect(fr.closedCount).toBe(3);
    expect(fr.openCount).toBe(6);
    expect(fr.maxScs).toBe(46.25);
    expect(fr.maxScsModel).toBe('gpt56Sol');
    expect(fr.bestExact).toBe(28.4);
    expect(fr.bestExactModel).toBe('gpt56Sol');
    expect(fr.minScs).toBe(26.54);
    expect(fr.minScsModel).toBe('qwen3535BA3B');
    expect(fr.overuseSkewCount).toBe(8);
    expect(fr.underuseSkewCount).toBe(1);
    expect(fr.mixedDirectionCount).toBe(0);
    expect(fr.minSmos).toBe(37.19);
    expect(fr.minSmosModel).toBe('qwen38B');
    expect(fr.minSmus).toBe(19.93);
    expect(fr.minSmusModel).toBe('qwen3535BA3B');
    expect(fr.minAor).toBe(50.24);
    expect(fr.minAorModel).toBe('qwen38B');
    expect(fr.minAur).toBe(31.11);
    expect(fr.minAurModel).toBe('qwen3535BA3B');
    expect(fr.severityMinModelCount).toBe(2);
    expect(fr.smallerScs).toBe(31.17);
    expect(fr.largerScs).toBe(26.54);
    expect(fr.smallerExact).toBe(15.29);
    expect(fr.largerExact).toBe(12.24);
    expect(fr.smallerBeatsLarger).toBe(true);
    expect(row(fr.rows, 'qwen38B').underSkewed).toBe(true);
    expect(row(fr.rows, 'gpt56Sol').overSkewed).toBe(true);

    const tr = record.reading.training;
    expect(tr.models).toBe(3);
    expect(tr.methods).toBe(8);
    expect(tr.scsGains).toEqual([
      { model: 'qwen38B', bestBaseline: 'gdpo', gainPp: 7.29 },
      { model: 'ministral38B', bestBaseline: 'grpo', gainPp: 1.79 },
      { model: 'qwen3535BA3B', bestBaseline: 'gdpo', gainPp: 1.73 },
    ]);
    expect(tr.exactGains).toEqual([
      { model: 'qwen38B', bestBaseline: 'gdpo', gainPp: 9.98 },
      { model: 'ministral38B', bestBaseline: 'grpo', gainPp: 0.87 },
      { model: 'qwen3535BA3B', bestBaseline: 'gdpo', gainPp: 2.65 },
    ]);
    expect(tr.minScsGainPp).toBe(1.73);
    expect(tr.maxScsGainPp).toBe(7.29);
    expect(tr.minExactGainPp).toBe(0.87);
    expect(tr.maxExactGainPp).toBe(9.98);
    expect(tr.memcalibTopScsCount).toBe(3);
    expect(tr.memcalibTopExactCount).toBe(3);
    expect(tr.memcalibTopBothCount).toBe(3);
    expect(tr.memcalibMeanScs).toBe(79.89);
    expect(tr.bestBaselineMeanMethod).toBe('gdpo');
    expect(tr.bestBaselineMeanScs).toBe(76.21);

    const id = record.reading.inDomain;
    expect(id.rows).toHaveLength(24);
    expect(id.seesawTotal).toBe(9);
    expect(id.memcalibSeesawCount).toBe(0);
    expect(id.memcalibReducesBothCount).toBe(3);
    expect(id.inDomainBestBothCount).toBe(3);
    expect(id.baselineSeesawMethods).toEqual(['sft', 'opsdPg', 'opsdGkd', 'grpo', 'gdpo']);
    expect(id.models).toEqual([
      { model: 'qwen38B', seesawCount: 2, memcalibReducesBoth: true, memcalibBestBoth: true },
      { model: 'ministral38B', seesawCount: 2, memcalibReducesBoth: true, memcalibBestBoth: true },
      { model: 'qwen3535BA3B', seesawCount: 5, memcalibReducesBoth: true, memcalibBestBoth: true },
    ]);
    expect(id.seesawRows.find((entry) => entry.model === 'qwen38B' && entry.method === 'grpo')).toEqual({
      model: 'qwen38B',
      method: 'grpo',
      deltaSmos: 1.94,
      deltaSmus: -22.14,
      kind: 'underFixedOverWorse',
    });

    const loc = record.reading.localization;
    expect(loc.orderedGains).toEqual([
      { granularity: 'sentence', scsPp: 1.59, exactPp: 1.8 },
      { granularity: 'token', scsPp: 4.84, exactPp: 6.76 },
    ]);
    expect(loc.tokenVsSentenceOrderedScsPp).toBe(1.36);
    expect(loc.tokenVsSentenceOrderedExactPp).toBe(2.22);
    expect(loc.bestScsId).toBe('tokenOrdered');
    expect(loc.bestScs).toBe(79.54);
    expect(loc.bestExactId).toBe('tokenOrdered');
    expect(loc.bestExact).toBe(67.89);
    expect(loc.worstSmosId).toBe('tokenOrdered');
    expect(loc.worstAorId).toBe('tokenOrdered');
    expect(loc.bestSmusId).toBe('tokenOrdered');
    expect(loc.bestAurId).toBe('tokenOrdered');
    expect(loc.tokenOrderedSmos).toBe(14.98);
    expect(loc.sentenceOrderedSmos).toBe(12.98);
    expect(loc.tokenOrderedAor).toBe(23.49);
    expect(loc.tokenOrderedSmus).toBe(6.81);
    expect(loc.tokenOrderedAur).toBe(12.29);

    const et = record.reading.eta;
    expect(et.rows.map((entry) => entry.eta)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(et.peakScs).toBe(79.54);
    expect(et.peakScsEta).toBe(0.75);
    expect(et.peakExact).toBe(67.89);
    expect(et.peakExactEta).toBe(0.75);
    expect(et.etaZeroScs).toBe(72.25);
    expect(et.etaZeroExact).toBe(57.91);
    expect(et.etaOneScs).toBe(77.94);
    expect(et.etaOneExact).toBe(65.62);
    expect(et.scsMonotoneToPeak).toBe(true);
    expect(et.exactMonotoneToPeak).toBe(true);
    expect(et.errorsMonotoneToPeak).toBe(true);
    expect(et.allSixTurnAfterPeak).toBe(true);
    expect(et.etaZeroMatchesGdpo).toBe(true);

    const j = record.reading.judge;
    expect(j.rows).toHaveLength(8);
    expect(j.altBestScsMethod).toBe('memcalibRl');
    expect(j.altBestScs).toBe(72.19);
    expect(j.altBestExactMethod).toBe('memcalibRl');
    expect(j.altBestExact).toBe(57.61);
    expect(j.altBestSmusMethod).toBe('memcalibRl');
    expect(j.altBestAurMethod).toBe('memcalibRl');
    expect(j.altRankSmos).toBe(2);
    expect(j.altRankAor).toBe(2);
    expect(j.altLowerScsCount).toBe(8);
    expect(j.altLowerExactCount).toBe(8);
    expect(j.altHigherOverCount).toBe(8);
    expect(j.altHigherUnderCount).toBe(8);
    expect(j.spearmanMin).toBe(0.905);
    expect(j.spearmanMinMetric).toBe('aor');
    expect(j.spearmanExact).toBe(1);
    expect(j.spearmanSmus).toBe(1);
    expect(j.spearmanAur).toBe(1);
    expect(j.pearsonMin).toBe(0.998);
    expect(j.atomAgreementMin).toBe(95.6);
    expect(j.atomAgreementMax).toBe(97.9);
    expect(j.naturalPctComputed).toBe(96.7);
    expect(j.naturalPctDeclared).toBe(96.7);
    expect(j.wilsonNaturalLow).toBe(92.4);
    expect(j.wilsonNaturalHigh).toBe(98.6);
    expect(j.stratifiedPctComputed).toBe(74);
    expect(j.wilsonStratifiedLow).toBe(66.4);
    expect(j.wilsonStratifiedHigh).toBe(80.4);
    expect(j.naturalKappa).toBe(0.872);
    expect(j.stratifiedKappa).toBe(0.61);
    expect(j.naturalDisagreementsComputed).toBe(5);
    expect(j.naturalBoundaryShare).toBe(2);

    const ch = record.reading.channels;
    expect(ch.rows).toHaveLength(9);
    expect(ch.classSums).toEqual({
      ignoreCold: 100,
      ignoreCal: 100,
      boundCold: 100,
      boundCal: 100,
      controlCold: 100,
      controlCal: 100,
    });
    expect(ch.classChangeSum).toEqual({ ignore: -0.01, bound: 0, control: -0.01 });
    expect(ch.macroColdComputed).toBe(77.94);
    expect(ch.macroCalComputed).toBe(94.75);
    expect(ch.macroGainPp).toBe(16.81);
    expect(ch.errorColdSum).toBe(66.18);
    expect(ch.errorCalSum).toBe(15.76);
    expect(ch.errorSumDropPp).toBe(50.42);
    expect(ch.correctChangeSumPp).toBe(50.42);
    expect(ch.sumAllChange).toBe(-0.02);
    expect(ch.negativeErrorChangeCount).toBe(5);
    expect(ch.positiveErrorChangeCount).toBe(1);
    expect(ch.smallestAbsErrorChangeId).toBe('bcMinus');
    expect(ch.largestErrorDropId).toBe('baMinus');
    expect(ch.deltaAplus).toBe(1.03);
    expect(ch.deltaBplus).toBe(29.09);
    expect(ch.deltaCplus).toBe(20.3);
    expect(ch.aPlusCold).toBe(96.66);
    expect(ch.bPlusMemcalib).toBe(92.01);
    expect(ch.cPlusMemcalib).toBe(94.54);
    expect(ch.baMinusCold).toBe(34.89);
    expect(ch.baMinusMemcalib).toBe(5.71);
    expect(row(ch.rows, 'abMinus').computedChange).toBe(-0.43);
    expect(row(ch.rows, 'abMinus').change).toBe(-0.44);

    const mech = record.reading.mechanism;
    expect(mech.tokenSum).toBe(100);
    expect(mech.creditSum).toBe(99.9);
    expect(mech.keyEnrichment).toBe(1.79);
    expect(mech.irrelevantEnrichment).toBe(0.51);
    expect(mech.partialEnrichment).toBe(0.76);
    expect(mech.keyCreditShare).toBe(61.9);
    expect(mech.keyTokenShare).toBe(34.6);
    expect(mech.correctUseDropPp).toBe(21.5);
    expect(mech.correctiveDropPp).toBe(4.4);
    expect(mech.dropRatio).toBe(4.89);
    expect(mech.top3SupportPct).toBe(99);
    expect(mech.top3UnderUsePct).toBe(96.7);
    expect(mech.top3GapPp).toBe(2.3);
    expect(mech.sampledPairs).toBe(160);
    expect(mech.triggerCorrectUseRising).toBe(2);
    expect(mech.triggerCorrectiveDeclining).toBe(5);
    expect(mech.triggerCorrectiveTotal).toBe(6);
    expect(mech.triggerStableChannel).toBe('bcMinus');

    const tf = record.reading.transfer;
    expect(tf.rows).toHaveLength(8);
    expect(tf.maxResidual).toBe(0.01);
    expect(tf.bestMacroId).toBe('memcalibRl');
    expect(tf.bestMacro).toBe(33.78);
    expect(tf.bestMicroId).toBe('memcalibRl');
    expect(tf.bestMicro).toBe(78.12);
    expect(tf.bestOpbId).toBe('memcalibRl');
    expect(tf.bestRiiId).toBe('memcalibRl');
    expect(tf.secondMacroId).toBe('opsdPg');
    expect(tf.secondMicroId).toBe('opsdPg');
    expect(tf.macroGainOverSecondPp).toBe(2);
    expect(tf.microGainOverSecondPp).toBe(2.61);
    expect(tf.bestBaselineMacroId).toBe('opsdPg');
    expect(tf.strongestBaselineShifted).toBe(true);
    expect(tf.trainedUpbAboveBaseCount).toBe(7);
    expect(tf.allTrainedUpbAboveBase).toBe(true);
    expect(tf.opbDropPp).toBe(3.82);
    expect(tf.riiDropPp).toBe(17.64);
    expect(tf.upbRisePp).toBe(5.31);
    expect(tf.netDecompositionPp).toBe(16.15);
    expect(tf.microGainBasePp).toBe(16.14);

    const rp = record.reading.replay;
    expect(rp.episodes).toBe(10);
    expect(rp.rho).toBe(0.5);
    expect(rp.rows).toHaveLength(10);
    expect(rp.overSkewedMeanScsPct).toBe(18.13);
    expect(rp.underSkewedMeanScsPct).toBe(18.13);
    expect(rp.calibratedMeanScsPct).toBe(85);
    expect(rp.overSkewedExactPct).toBe(0);
    expect(rp.calibratedExactPct).toBe(70);
    expect(rp.overSkewedOverEpisodes).toBe(10);
    expect(rp.overSkewedUnderEpisodes).toBe(6);
    expect(rp.underSkewedOverEpisodes).toBe(6);
    expect(rp.underSkewedUnderEpisodes).toBe(10);
    expect(rp.calibratedOverEpisodes).toBe(1);
    expect(rp.calibratedUnderEpisodes).toBe(2);
    expect(rp.pairSameScsCount).toBe(10);
    expect(rp.pairSameExactCount).toBe(10);
    expect(rp.directionDiffersCount).toBe(10);
    expect(rp.calibratedStrictlyFewerCount).toBe(10);
    expect(rp.calibratedScsGapPp).toBe(66.87);
    const first = rp.rows[0]!;
    expect(first.id).toBe('ep01');
    expect(first.overSkewed).toEqual({ o: 2, u: 1, scs: 0.125, exact: false });
    expect(first.underSkewed).toEqual({ o: 1, u: 2, scs: 0.125, exact: false });
    expect(first.calibrated).toEqual({ o: 0, u: 1, scs: 0.5, exact: false });
    expect(first.pairSameScs).toBe(true);
    expect(first.pairSameExact).toBe(true);
    expect(first.directionDiffers).toBe(true);
    expect(first.calibratedFewerErrors).toBe(true);
    const calibratedEp = rp.rows[1]!;
    expect(calibratedEp.calibrated).toEqual({ o: 0, u: 0, scs: 1, exact: true });

    for (const [key, value] of Object.entries(record.verdict)) {
      expect(value, `verdict ${key}`).toBe(true);
    }
    expect(Object.keys(record.verdict)).toHaveLength(22);
    expect(record.dimensions).toHaveLength(4);
    expect(record.dimensions.map((entry) => entry.status)).toEqual([
      'comparable',
      'not-comparable',
      'comparable',
      'not-comparable',
    ]);
    expect(record.limitations).toHaveLength(5);
  });

  it('prints deterministic reading lines with all verdicts true', () => {
    const record = build();
    const lines = memoryUseCalibrationGateLines(record);
    expect(lines).toHaveLength(35);
    expect(lines[0]).toBe('metric: memory-use@scs-vs-exact/1');
    expect(lines[1]).toContain('examples 15000/15000 blocks 74800 atoms 234220');
    expect(lines[2]).toContain('skew over 8 under 1 mixed 0');
    expect(lines[3]).toContain('gains scs 1.73-7.29 exact 0.87-9.98');
    expect(lines[4]).toContain('seesawTotal 9 memcalibSeesaw 0');
    expect(lines[5]).toContain('orderedGains sentence 1.59/1.8 token 4.84/6.76');
    expect(lines[6]).toContain('peak scs 79.54 at 0.75');
    expect(lines[7]).toContain('spearmanMin 0.905 (aor)');
    expect(lines[8]).toContain('wilson 92.4-98.6');
    expect(lines[9]).toContain('macro 77.94->94.75 gain 16.81');
    expect(lines[10]).toContain('enrichment key 1.79 irrelevant 0.51 partial 0.76');
    expect(lines[11]).toContain('best memcalibRl macro 33.78 micro 78.12');
    expect(lines[12]).toContain('pairSame 10/10 directionDiffers 10');
    expect(lines[13]).toBe('dataset reconciles: true');
    expect(lines[30]).toBe('localization concentrates credit: true');
    expect(lines[31]).toBe('localization rates shift by group: true');
    expect(lines[32]).toBe('controlled pair same composite different directions: true');
    expect(lines[33]).toBe('calibrated replay beats skew: true');
    expect(lines[34]).toBe('replication verified: true');
    expect(lines[35]).toBeUndefined();
    expect(lines.join('\n')).toBe(memoryUseCalibrationGateLines(record).join('\n'));
  });

  it('prints false and FALSIFIED when a verdict is broken', () => {
    const record = build((input) => {
      input.dataset.totalBlocks = 74801;
    });
    const lines = memoryUseCalibrationGateLines(record);
    expect(lines[13]).toBe('dataset reconciles: false');
    expect(lines[22]).toBe('token ordered best but tradeoff: true');
    expect(lines[34]).toBe('replication verified: FALSIFIED');
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('defaults the metric when absent and honours an explicit metric', () => {
    const copy = clone();
    delete copy.metric;
    const record = buildMemoryUseCalibrationGate(copy as unknown as MemoryUseCalibrationInput);
    expect(record.metric).toBe(MEMORY_USE_CALIBRATION_GATE_METRIC);
    const custom = build((input) => {
      input.metric = 'memory-use@custom/7';
    });
    expect(custom.metric).toBe('memory-use@custom/7');
    expect(memoryUseCalibrationGateLines(custom)[0]).toBe('metric: memory-use@custom/7');
  });
});

describe('R362 memory-use calibration gate — replay arithmetic', () => {
  it('collapses the replay pair and flips both replay verdicts when an arm stops skewing', () => {
    const record = build((input) => {
      const episode = input.replay.episodes.find((entry) => entry.id === 'ep06')!;
      const symmetric = ['Control', 'Ignore', 'Ignore', 'Bound', 'Bound', 'Bound'];
      episode.atoms.forEach((atom, index) => {
        atom.underSkewed = symmetric[index] as never;
      });
    });
    const rp = record.reading.replay;
    expect(rp.rows[5]!.id).toBe('ep06');
    expect(rp.rows[5]!.overSkewed).toEqual({ o: 3, u: 1, scs: 0.0625, exact: false });
    expect(rp.rows[5]!.underSkewed).toEqual({ o: 2, u: 2, scs: 0.0625, exact: false });
    expect(rp.rows[5]!.pairSameScs).toBe(true);
    expect(rp.rows[5]!.pairSameExact).toBe(true);
    expect(rp.rows[5]!.directionDiffers).toBe(false);
    expect(rp.pairSameScsCount).toBe(10);
    expect(rp.pairSameExactCount).toBe(10);
    expect(rp.directionDiffersCount).toBe(9);
    expect(rp.underSkewedMeanScsPct).toBe(18.13);
    expect(record.verdict.controlledPairSameCompositeDifferentDirections).toBe(false);
    expect(record.verdict.calibratedReplayBeatsSkew).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('recomputes calibrated SCS drops and flips only the calibrated replay verdict', () => {
    const record = build((input) => {
      const episode = input.replay.episodes.find((entry) => entry.id === 'ep05')!;
      episode.atoms[0]!.calibrated = 'Bound';
    });
    const rp = record.reading.replay;
    expect(rp.calibratedOverEpisodes).toBe(2);
    expect(rp.calibratedUnderEpisodes).toBe(2);
    expect(rp.calibratedMeanScsPct).toBe(80);
    expect(rp.calibratedExactPct).toBe(60);
    expect(rp.calibratedScsGapPp).toBe(61.87);
    expect(rp.calibratedStrictlyFewerCount).toBe(9);
    expect(rp.pairSameScsCount).toBe(10);
    expect(record.verdict.calibratedReplayBeatsSkew).toBe(false);
    expect(record.verdict.controlledPairSameCompositeDifferentDirections).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('classifies reversed, zero and same-sign directions in the controlled pair', () => {
    const reversed = build((input) => {
      const episode = input.replay.episodes.find((entry) => entry.id === 'ep02')!;
      const overs = episode.atoms.map((atom) => atom.overSkewed);
      const unders = episode.atoms.map((atom) => atom.underSkewed);
      episode.atoms.forEach((atom, index) => {
        atom.overSkewed = unders[index] as never;
        atom.underSkewed = overs[index] as never;
      });
    });
    expect(reversed.reading.replay.rows[1]!.overSkewed).toEqual({
      o: 0,
      u: 3,
      scs: 0.125,
      exact: false,
    });
    expect(reversed.reading.replay.rows[1]!.directionDiffers).toBe(true);
    expect(reversed.reading.replay.overSkewedOverEpisodes).toBe(9);
    expect(reversed.verdict.controlledPairSameCompositeDifferentDirections).toBe(false);
    expect(reversed.verdict.replicationVerified).toBe(false);
    const sameSign = build((input) => {
      const episode = input.replay.episodes.find((entry) => entry.id === 'ep02')!;
      const mildUnder = ['Ignore', 'Ignore', 'Ignore', 'Bound', 'Control', 'Control'];
      episode.atoms.forEach((atom, index) => {
        atom.overSkewed = mildUnder[index] as never;
        atom.underSkewed = atom.ideal;
      });
    });
    expect(sameSign.reading.replay.rows[1]!.overSkewed).toEqual({
      o: 0,
      u: 1,
      scs: 0.5,
      exact: false,
    });
    expect(sameSign.reading.replay.rows[1]!.underSkewed).toEqual({
      o: 0,
      u: 0,
      scs: 1,
      exact: true,
    });
    expect(sameSign.reading.replay.rows[1]!.directionDiffers).toBe(false);
    expect(sameSign.verdict.controlledPairSameCompositeDifferentDirections).toBe(false);
  });

  it('refuses a replay episode with no atoms or too many atoms', () => {
    rejects((input) => {
      input.replay.episodes[0]!.atoms = [];
    }, /non-empty array/);
    rejects((input) => {
      const template = input.replay.episodes[0]!.atoms[0]!;
      input.replay.episodes[0]!.atoms = Array.from({ length: 65 }, () => ({ ...template }));
    }, /at most 64 atoms/);
  });
});

describe('R362 memory-use calibration gate — verdict perturbations', () => {
  it('flips datasetReconciles and idealDistributionSkewed independently', () => {
    flipsAlone((input) => {
      input.dataset.totalBlocks = 74801;
    }, 'datasetReconciles');
    flipsAlone((input) => {
      input.dataset.ignoreAtoms = 100000;
      input.dataset.boundAtoms = 67000;
      input.dataset.controlAtoms = 67220;
      input.dataset.ignorePct = 42.7;
      input.dataset.boundPct = 28.6;
      input.dataset.controlPct = 28.7;
    }, 'idealDistributionSkewed');
  });

  it('flips frontierCalibrationLow and directionalSkewDominates independently', () => {
    flipsAlone((input) => {
      const gpt = row(input.frontier.rows, 'gpt56Sol');
      gpt.scs = 52;
      gpt.exact = 31;
    }, 'frontierCalibrationLow');
    flipsAlone((input) => {
      const qwen = row(input.frontier.rows, 'qwen38B');
      qwen.sMus = 30;
      qwen.aur = 55;
    }, 'directionalSkewDominates');
  });

  it('flips severityMinimaSplit and sizeDoesNotMonotone independently', () => {
    flipsAlone((input) => {
      row(input.frontier.rows, 'qwen38B').sMos = 39;
    }, 'severityMinimaSplit');
    flipsAlone((input) => {
      const qwen = row(input.frontier.rows, 'qwen38B');
      qwen.scs = 25;
      qwen.exact = 11;
    }, 'sizeDoesNotMonotone');
  });

  it('flips memcalibWinsAllThree and calibrationSeesawConfirmed independently', () => {
    flipsAlone((input) => {
      row(input.training.rows, 'ministral38B:memcalibRl').scs = 76;
    }, 'memcalibWinsAllThree');
    flipsAlone((input) => {
      row(input.inDomain.rows, 'ministral38B:memcalibRl').scs = 70;
    }, 'calibrationSeesawConfirmed');
  });

  it('flips orderedSignalBeatsAbsolute and tokenOrderedBestButTradeoff independently', () => {
    flipsAlone((input) => {
      row(input.localization.rows, 'sentenceOrdered').scs = 76;
    }, 'orderedSignalBeatsAbsolute');
    flipsAlone((input) => {
      row(input.localization.rows, 'tokenOrdered').sMus = 13;
    }, 'tokenOrderedBestButTradeoff');
  });

  it('flips localizationCoefficientInterior and alternativeJudgeAgrees independently', () => {
    flipsAlone((input) => {
      const last = input.eta.rows.find((entry) => entry.eta === 1)!;
      last.scs = 79;
    }, 'localizationCoefficientInterior');
    flipsAlone((input) => {
      input.judge.spearman.aor = 0.85;
    }, 'alternativeJudgeAgrees');
  });

  it('flips humanJudgeAgreementHolds without touching the alternative judge verdict', () => {
    flipsAlone((input) => {
      input.judge.human.natural.agree = 140;
    }, 'humanJudgeAgreementHolds');
    flips((input) => {
      input.judge.human.natural.kappa = 0.5;
    }, 'humanJudgeAgreementHolds');
    flips((input) => {
      input.judge.human.stratified.kappa = 0.9;
    }, 'humanJudgeAgreementHolds');
  });

  it('flips channelAccountingCloses and gainsNotJustMoreIgnoring independently', () => {
    const record = build((input) => {
      input.channels.macroMemcalib = 95.75;
    });
    expect(record.verdict.channelAccountingCloses).toBe(false);
    expect(record.verdict.gainsNotJustMoreIgnoring).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
    flipsAlone((input) => {
      const ba = row(input.channels.proportions, 'baMinus');
      ba.memcalib = 9.72;
      ba.change = -25.17;
      const bPlus = row(input.channels.proportions, 'bPlus');
      bPlus.memcalib = 88.01;
      bPlus.change = 25.09;
      input.channels.macroMemcalib = 93.41;
      input.channels.macroChange = 15.47;
    }, 'gainsNotJustMoreIgnoring');
  });

  it('flips transferPartitionHolds and transferAccuracyGains independently', () => {
    flipsAlone((input) => {
      row(input.transfer.rows, 'grpo').micro = 64;
    }, 'transferPartitionHolds');
    flipsAlone((input) => {
      row(input.transfer.rows, 'memcalibRl').macro = 20;
    }, 'transferAccuracyGains');
  });

  it('counts a calibrated see-saw and a zero corrective drop in the readings', () => {
    const seesaw = build((input) => {
      row(input.inDomain.rows, 'qwen38B:memcalibRl').sMos = 30;
    });
    expect(seesaw.reading.inDomain.memcalibSeesawCount).toBe(1);
    expect(
      seesaw.reading.inDomain.seesawRows.some((entry) => entry.method === 'memcalibRl'),
    ).toBe(true);
    expect(seesaw.verdict.calibrationSeesawConfirmed).toBe(false);
    expect(seesaw.verdict.alternativeJudgeAgrees).toBe(false);
    const zeroDrop = build((input) => {
      input.mechanism.tokenLocalization.correctiveTo =
        input.mechanism.tokenLocalization.correctiveFrom;
    });
    expect(zeroDrop.reading.mechanism.correctiveDropPp).toBe(0);
    expect(zeroDrop.reading.mechanism.dropRatio).toBe(0);
    expect(zeroDrop.verdict.localizationRatesShiftByGroup).toBe(false);
    expect(zeroDrop.verdict.localizationConcentratesCredit).toBe(true);
    expect(zeroDrop.verdict.replicationVerified).toBe(false);
  });

  it('flips localizationConcentratesCredit and localizationRatesShiftByGroup independently', () => {
    flipsAlone((input) => {
      const key = input.mechanism.creditShares.find((entry) => entry.label === 'Key')!;
      key.creditSharePct = 55;
      const irrelevant = input.mechanism.creditShares.find((entry) => entry.label === 'Irrelevant')!;
      irrelevant.creditSharePct = 31.6;
    }, 'localizationConcentratesCredit');
    flipsAlone((input) => {
      input.mechanism.tokenLocalization.correctiveTo = 70;
    }, 'localizationRatesShiftByGroup');
  });
});

describe('R362 memory-use calibration gate — record integrity and sha pins', () => {
  it('rejects a record whose verdict drifted or whose schema differs', () => {
    const record = build();
    const drifted = JSON.parse(JSON.stringify(record)) as DeepMutable<MemoryUseCalibrationRecord>;
    drifted.verdict.channelAccountingCloses = false;
    expect(() =>
      checkMemoryUseCalibrationGate(
        drifted as unknown as MemoryUseCalibrationRecord,
        fixture,
      ),
    ).toThrow(/does not recompute/);
    const wrongSchema = JSON.parse(JSON.stringify(record)) as DeepMutable<MemoryUseCalibrationRecord>;
    wrongSchema.schema = 'microglia.other/1';
    expect(() =>
      checkMemoryUseCalibrationGate(
        wrongSchema as unknown as MemoryUseCalibrationRecord,
        fixture,
      ),
    ).toThrow(/schema mismatch/);
    expect(() =>
      checkMemoryUseCalibrationGate(null as unknown as MemoryUseCalibrationRecord, fixture),
    ).toThrow(/schema mismatch/);
  });

  it('pins the ledger digest, the fixture digest and the committed record source', () => {
    const ledgerText = readFileSync(SOURCES, 'utf8');
    const ledger = JSON.parse(ledgerText) as {
      schema: string;
      round: string;
      paper: { arxiv: string; title: string };
      findings: { dataset: { totalAtoms: number }; frontier: { qwen38B: { scs: number } } };
    };
    expect(ledger.schema).toBe('microglia.source-ledger/1');
    expect(ledger.round).toBe('R362');
    expect(ledger.paper.arxiv).toBe('arXiv:2609.24259v3');
    expect(ledger.findings.dataset.totalAtoms).toBe(234220);
    expect(ledger.findings.frontier.qwen38B.scs).toBe(31.17);
    expect(fixture.reference.ledger.sha256).toBe(sha256Hex(Buffer.from(ledgerText, 'utf8')));
    expect(fixture.reference.paper).toBe('arXiv:2609.24259v3');
    expect(fixture.source.sha256).toBe('0'.repeat(64));
    const record = build();
    expect(record.source.sha256).toBe(fixture.source.sha256);
    const committed = JSON.parse(readFileSync(RECORD, 'utf8')) as MemoryUseCalibrationRecord;
    expect(committed.source.sha256).toBe(sha256Hex(Buffer.from(fixtureText, 'utf8')));
    expect(committed.metric).toBe(MEMORY_USE_CALIBRATION_GATE_METRIC);
    expect(committed.verdict.replicationVerified).toBe(true);
    expect(() => checkMemoryUseCalibrationGate(committed, {
      ...fixture,
      source: { path: fixture.source.path, sha256: sha256Hex(Buffer.from(fixtureText, 'utf8')) },
    })).not.toThrow();
  });
});

describe('R362 memory-use calibration gate — malformed input refusal', () => {
  it('refuses top-level, schema, source and reference defects', () => {
    expect(() => buildMemoryUseCalibrationGate(null)).toThrow(/must be an object/);
    expect(() => buildMemoryUseCalibrationGate([])).toThrow(/must be an object/);
    rejects((input) => {
      input.schema = 'microglia.other/1';
    }, /schema must be/);
    rejects((input) => {
      input.metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as { source?: unknown }).source = null;
    }, /source must be an object/);
    rejects((input) => {
      input.source.path = '';
    }, /source.path must be a non-empty string/);
    rejects((input) => {
      input.source.sha256 = 'abc';
    }, /source.sha256 must be a 64-hex sha256/);
    rejects((input) => {
      (input as { reference?: unknown }).reference = 'x';
    }, /reference must be an object/);
    rejects((input) => {
      input.reference.paper = '';
    }, /reference.paper must be a non-empty string/);
    rejects((input) => {
      input.reference.note = '';
    }, /reference.note must be a non-empty string/);
    rejects((input) => {
      (input.reference as { ledger?: unknown }).ledger = null;
    }, /reference.ledger must be an object/);
    rejects((input) => {
      input.reference.ledger.path = '';
    }, /reference.ledger.path must be a non-empty string/);
    rejects((input) => {
      input.reference.ledger.sha256 = 'zz';
    }, /reference.ledger.sha256 must be a 64-hex sha256/);
    rejects((input) => {
      (input.reference as { reported?: unknown }).reported = null;
    }, /reference.reported must be an object/);
    rejects((input) => {
      input.reference.reported.examples = 0;
    }, /positive integer/);
    rejects((input) => {
      input.reference.reported.etaPeak = 101;
    }, /percentage/);
    rejects((input) => {
      input.reference.reported.headline = '';
    }, /headline must be a non-empty string/);
  });

  it('refuses every malformed threshold', () => {
    rejects((input) => {
      (input as { thresholds?: unknown }).thresholds = [];
    }, /thresholds must be an object/);
    rejects((input) => {
      delete (input.thresholds as { rho?: number }).rho;
    }, /thresholds.rho is missing/);
    rejects((input) => {
      input.thresholds.seedCount = 0;
    }, /positive integer/);
    rejects((input) => {
      input.thresholds.ppTolerance = -1;
    }, /non-negative/);
    rejects((input) => {
      input.thresholds.maxFrontierScs = -1;
    }, /non-negative/);
    rejects((input) => {
      input.thresholds.minSeesawTotal = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.thresholds.minSpearman = 0;
    }, /rate in \(0, 1\]/);
    rejects((input) => {
      input.thresholds.rho = 1.5;
    }, /rate in \(0, 1\]/);
    rejects((input) => {
      input.thresholds.expectedReplayEpisodes = 0;
    }, /positive integer/);
    rejects((input) => {
      input.thresholds.minTop3HitPct = 101;
    }, /percentage/);
    rejects((input) => {
      input.thresholds.minReplayExactPct = 101;
    }, /percentage/);
    rejects((input) => {
      input.thresholds.minAtomAgreementPct = 101;
    }, /percentage/);
  });

  it('refuses malformed dataset sections', () => {
    rejects((input) => {
      (input as { dataset?: unknown }).dataset = 'x';
    }, /dataset must be an object/);
    rejects((input) => {
      input.dataset.seedCount = 0;
    }, /positive integer/);
    rejects((input) => {
      input.dataset.totalExamples = 0;
    }, /positive integer/);
    rejects((input) => {
      input.dataset.ignorePct = 101;
    }, /percentage/);
    rejects((input) => {
      input.dataset.mixedTargetBlocks = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.dataset.annotationModel = '';
    }, /annotationModel must be a non-empty string/);
    rejects((input) => {
      input.dataset.judges = [];
    }, /must not be empty/);
    rejects((input) => {
      input.dataset.judges = '';
    }, /must be an array/);
    rejects((input) => {
      input.dataset.domains = [];
    }, /non-empty array/);
    rejects((input) => {
      input.dataset.domains[1]!.domain = 'health';
    }, /duplicate dataset.domains domain/);
    rejects((input) => {
      input.dataset.domains[0]!.domain = 'legal' as never;
    }, /unknown domain/);
    rejects((input) => {
      input.dataset.domains[0]!.examples = 0;
    }, /positive integer/);
    rejects((input) => {
      input.dataset.domains[0]!.blocks = 0;
    }, /positive integer/);
    rejects((input) => {
      input.dataset.domains[0]!.atoms = 0;
    }, /positive integer/);
  });

  it('refuses malformed frontier and training sections', () => {
    rejects((input) => {
      (input as { frontier?: unknown }).frontier = null;
    }, /frontier must be an object/);
    rejects((input) => {
      input.frontier.rows = [];
    }, /non-empty array/);
    rejects((input) => {
      input.frontier.rows[0]!.id = 'mystery' as never;
    }, /unknown id/);
    rejects((input) => {
      input.frontier.rows[0]!.family = 'hybrid' as never;
    }, /family must be one of closed\/open/);
    rejects((input) => {
      input.frontier.rows[0]!.scs = 101;
    }, /percentage/);
    rejects((input) => {
      input.frontier.rows[0]!.sMus = -1;
    }, /percentage/);
    rejects((input) => {
      input.frontier.rows.pop();
    }, /is missing id qwen3535BA3B/);
    rejects((input) => {
      (input as { training?: unknown }).training = [];
    }, /training must be an object/);
    rejects((input) => {
      input.training.rows[0]!.id = 'qwen38B:unknown';
    }, /unknown id/);
    rejects((input) => {
      input.training.rows[0]!.model = 'other' as never;
    }, /model must be one of/);
    rejects((input) => {
      input.training.rows[0]!.method = 'other' as never;
    }, /method must be one of/);
    rejects((input) => {
      input.training.rows[0]!.id = 'qwen38B:coldStart';
    }, /id must equal model:method/);
    rejects((input) => {
      input.training.rows[0]!.exact = 101;
    }, /percentage/);
    rejects((input) => {
      input.training.rows[0] = { ...input.training.rows[0]!, id: 'qwen38B:base2' };
    }, /unknown id/);
  });

  it('refuses malformed in-domain, localization and coefficient sections', () => {
    rejects((input) => {
      (input as { inDomain?: unknown }).inDomain = null;
    }, /inDomain must be an object/);
    rejects((input) => {
      input.inDomain.models = 'qwen38B' as never;
    }, /array of length 3/);
    rejects((input) => {
      input.inDomain.models.pop();
    }, /array of length 3/);
    rejects((input) => {
      input.inDomain.models = ['qwen38B', 'ministral38B', 'qwen38B'] as never;
    }, /missing qwen3535BA3B/);
    rejects((input) => {
      input.inDomain.rows[0]!.method = 'coldStart';
    }, /id must equal model:method/);
    rejects((input) => {
      input.inDomain.models[0] = 'other' as never;
    }, /one of qwen38B/);
    rejects((input) => {
      input.inDomain.rows[0]!.model = 'other' as never;
    }, /model must be one of/);
    rejects((input) => {
      input.inDomain.rows[0]!.id = 'qwen38B:other';
    }, /unknown id/);
    rejects((input) => {
      input.inDomain.rows[0]!.aur = 101;
    }, /percentage/);
    rejects((input) => {
      (input as { localization?: unknown }).localization = 7;
    }, /localization must be an object/);
    rejects((input) => {
      input.localization.rows[0]!.id = 'sentence' as never;
    }, /unknown id/);
    rejects((input) => {
      input.localization.rows[0]!.granularity = 'paragraph' as never;
    }, /granularity must be one of/);
    rejects((input) => {
      input.localization.rows[0]!.signal = 'signed' as never;
    }, /signal must be one of/);
    rejects((input) => {
      input.localization.rows[0]!.sMos = 120;
    }, /percentage/);
    rejects((input) => {
      (input as { eta?: unknown }).eta = null;
    }, /eta must be an object/);
    rejects((input) => {
      input.eta.rows.pop();
    }, /array of length 5/);
    rejects((input) => {
      input.eta.rows[0]!.eta = 0.3;
    }, /unknown eta/);
    rejects((input) => {
      input.eta.rows[1]!.eta = 0;
    }, /duplicate eta/);
    rejects((input) => {
      input.eta.rows[0]!.scs = 101;
    }, /percentage/);
  });

  it('refuses malformed judge sections', () => {
    rejects((input) => {
      (input as { judge?: unknown }).judge = null;
    }, /judge must be an object/);
    rejects((input) => {
      input.judge.primaryJudge = '';
    }, /primaryJudge must be a non-empty string/);
    rejects((input) => {
      input.judge.altJudge = '';
    }, /altJudge must be a non-empty string/);
    rejects((input) => {
      input.judge.rows[0]!.id = 'qwen38B:other';
    }, /unknown id/);
    rejects((input) => {
      input.judge.rows[0]!.method = 'other' as never;
    }, /method must be one of/);
    rejects((input) => {
      input.judge.rows[0]!.scs = 101;
    }, /percentage/);
    rejects((input) => {
      input.judge.rows[0]!.method = 'grpo';
    }, /id must equal qwen38B:method/);
    rejects((input) => {
      (input.judge as { spearman?: unknown }).spearman = null;
    }, /judge.spearman must be an object/);
    rejects((input) => {
      input.judge.spearman.aor = 1.2;
    }, /correlation in \[-1, 1\]/);
    rejects((input) => {
      input.judge.pearson.sMus = -1.5;
    }, /correlation in \[-1, 1\]/);
    rejects((input) => {
      input.judge.atomAgreementMin = 99;
      input.judge.atomAgreementMax = 98;
    }, /must be <= max/);
    rejects((input) => {
      input.judge.atomAgreementMax = 101;
    }, /percentage/);
    rejects((input) => {
      (input.judge.human as { natural?: unknown }).natural = null;
    }, /judge.human.natural must be an object/);
    rejects((input) => {
      input.judge.human.natural.total = 0;
    }, /positive integer/);
    rejects((input) => {
      input.judge.human.natural.agree = 160;
    }, /must be <= total/);
    rejects((input) => {
      input.judge.human.natural.agree = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.judge.human.natural.pct = 101;
    }, /percentage/);
    rejects((input) => {
      input.judge.human.natural.ciLow = 101;
    }, /percentage/);
    rejects((input) => {
      input.judge.human.natural.kappa = 'high' as never;
    }, /finite number/);
    rejects((input) => {
      input.judge.human.natural.ignoreCases = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.judge.human.natural.ignoreAllAgree = 'yes' as never;
    }, /must be a boolean/);
    rejects((input) => {
      input.judge.human.natural.disagreements = -1;
    }, /non-negative integer/);
    rejects((input) => {
      (input.judge.human as { stratified?: unknown }).stratified = null;
    }, /judge.human.stratified must be an object/);
    rejects((input) => {
      input.judge.human.stratified.total = 0;
    }, /positive integer/);
    rejects((input) => {
      input.judge.human.stratified.agree = 200;
    }, /must be <= total/);
    rejects((input) => {
      input.judge.human.stratified.ciHigh = 101;
    }, /percentage/);
    rejects((input) => {
      input.judge.human.stratified.kappa = null as never;
    }, /finite number/);
    rejects((input) => {
      input.judge.human.stratified.reverse = -1;
    }, /non-negative integer/);
  });

  it('refuses malformed channel and mechanism sections', () => {
    rejects((input) => {
      (input as { channels?: unknown }).channels = null;
    }, /channels must be an object/);
    rejects((input) => {
      input.channels.table[0]!.ideal = 'None' as never;
    }, /ideal must be one of/);
    rejects((input) => {
      input.channels.table[0]!.actual = 'None' as never;
    }, /actual must be one of/);
    rejects((input) => {
      input.channels.table[0]!.reward = 0.5;
    }, /must be an integer/);
    rejects((input) => {
      input.channels.table[0]!.localization = 'global' as never;
    }, /localization must be one of/);
    rejects((input) => {
      input.channels.table[0]!.id = 'zzz' as never;
    }, /unknown id/);
    rejects((input) => {
      input.channels.proportions[0]!.memcalib = 120;
    }, /percentage/);
    rejects((input) => {
      input.channels.proportions[0]!.change = 'up' as never;
    }, /finite number/);
    rejects((input) => {
      input.channels.macroColdStart = 101;
    }, /percentage/);
    rejects((input) => {
      input.channels.macroChange = 'big' as never;
    }, /finite number/);
    rejects((input) => {
      (input as { mechanism?: unknown }).mechanism = [];
    }, /mechanism must be an object/);
    rejects((input) => {
      input.mechanism.tokenLocalization.correctUseFrom = 101;
    }, /percentage/);
    rejects((input) => {
      (input.mechanism as { creditShares?: unknown }).creditShares = null;
    }, /must be a non-empty array/);
    rejects((input) => {
      input.mechanism.creditShares[0]!.label = 'Noise' as never;
    }, /unknown label/);
    rejects((input) => {
      input.mechanism.creditShares[1]!.label = 'Key';
    }, /duplicate mechanism.creditShares label/);
    rejects((input) => {
      input.mechanism.creditShares[0]!.creditSharePct = 101;
    }, /percentage/);
    rejects((input) => {
      (input.mechanism as { top3Hit?: unknown }).top3Hit = null;
    }, /mechanism.top3Hit must be an object/);
    rejects((input) => {
      input.mechanism.top3Hit.channelsSampled = 0;
    }, /positive integer/);
    rejects((input) => {
      input.mechanism.top3Hit.pairsPerChannel = 0;
    }, /positive integer/);
    rejects((input) => {
      input.mechanism.top3Hit.underUsePct = 105;
    }, /percentage/);
    rejects((input) => {
      (input.mechanism as { triggerTrend?: unknown }).triggerTrend = null;
    }, /mechanism.triggerTrend must be an object/);
    rejects((input) => {
      input.mechanism.triggerTrend.correctiveTotal = 0;
    }, /positive integer/);
    rejects((input) => {
      input.mechanism.triggerTrend.correctiveDeclining = -1;
    }, /non-negative integer/);
    rejects((input) => {
      input.mechanism.triggerTrend.stableChannel = 'zzz' as never;
    }, /stableChannel must be one of/);
  });

  it('refuses malformed transfer and replay sections', () => {
    rejects((input) => {
      (input as { transfer?: unknown }).transfer = null;
    }, /transfer must be an object/);
    rejects((input) => {
      input.transfer.rows[0]!.id = 'other';
    }, /unknown id/);
    rejects((input) => {
      input.transfer.rows[0]!.method = 'other' as never;
    }, /method must be one of/);
    rejects((input) => {
      input.transfer.rows[0]!.opb = 101;
    }, /percentage/);
    rejects((input) => {
      input.transfer.rows[0]!.method = 'coldStart';
    }, /id must equal method/);
    rejects((input) => {
      (input as { replay?: unknown }).replay = null;
    }, /replay must be an object/);
    rejects((input) => {
      (input.replay as { episodes?: unknown }).episodes = [];
    }, /non-empty array/);
    rejects((input) => {
      input.replay.episodes[0]!.id = '';
    }, /episode.id must be a non-empty string/);
    rejects((input) => {
      input.replay.episodes[1]!.id = 'ep01';
    }, /duplicate replay episode/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms = [];
    }, /non-empty array/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms = null as never;
    }, /non-empty array/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms[0]!.ideal = 'None' as never;
    }, /ideal must be one of/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms[0]!.overSkewed = 'None' as never;
    }, /overSkewed must be one of/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms[0]!.underSkewed = 'None' as never;
    }, /underSkewed must be one of/);
    rejects((input) => {
      input.replay.episodes[0]!.atoms[0]!.calibrated = 'None' as never;
    }, /calibrated must be one of/);
  });

  it('refuses notes defects and downstream domain keyword leaks', () => {
    rejects((input) => {
      (input as { notes?: unknown }).notes = [];
    }, /notes must not be empty/);
    rejects((input) => {
      input.notes = 'not-an-array' as never;
    }, /notes must be an array/);
    rejects((input) => {
      input.notes[0] = '';
    }, /non-empty string/);
    rejects((input) => {
      input.notes[0] = 'this fixture touches nl2sql tables';
    }, /leaks downstream domain keyword nl2sql/);
    rejects((input) => {
      input.reference.note = 'text2chart companion study';
    }, /leaks downstream domain keyword text2chart/);
    rejects((input) => {
      input.reference.reported.headline = 'SELECT * FROM memories';
    }, /leaks downstream domain keyword select \* from/);
    rejects((input) => {
      input.notes[1] = 'sql query traces were inspected';
    }, /leaks downstream domain keyword sql query/);
    rejects((input) => {
      input.notes[2] = 'data2chart leaderboard';
    }, /leaks downstream domain keyword data2chart/);
  });

  it('accepts a validated fixture and returns the same record on rebuild', () => {
    validateMemoryUseCalibrationInput(fixture);
    const first = build();
    const second = build();
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(checkMemoryUseCalibrationGate(first, fixture)).toBeUndefined();
  });
});

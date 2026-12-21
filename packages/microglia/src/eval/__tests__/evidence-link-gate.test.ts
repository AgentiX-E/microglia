/**
 * Tests for the R354 evidence-link gate.
 *
 * Helper arithmetic and the deterministic evidence-descent replay are exercised on
 * hand-built episodes; every aggregate verdict has a perturbing fixture clone that flips it
 * and flips replicationVerified with it. Published paper figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  EVIDENCE_LINK_GATE_SCHEMA,
  EVIDENCE_LINK_GATE_METRIC,
  MAIN_METHODS,
  SUITE_NAMES,
  GAIN_BENCHMARKS,
  GAIN_METHODS,
  SUBSET_BENCHMARKS,
  SUBSET_METHODS,
  CROSS_SUITES,
  BUILD_IDS,
  DEMO_POLICIES,
  EPISODE_KINDS,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  percentagePoint,
  mean4,
  simulateEvidenceEpisode,
  evaluateEvidencePolicy,
  evaluateEvidenceKinds,
  buildEvidenceLinkGate,
  checkEvidenceLinkGate,
  evidenceLinkGateLines,
  type EvidenceEpisode,
  type EvidenceLinkInput,
  type EvidenceLinkRecord,
} from '../evidence-link-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/evidence-link-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/evidence-link-sources-r354.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as EvidenceLinkInput;

function clone(): EvidenceLinkInput {
  return JSON.parse(JSON.stringify(fixture)) as EvidenceLinkInput;
}

function build(mutate: (input: EvidenceLinkInput) => void = () => {}): EvidenceLinkRecord {
  const copy = clone();
  mutate(copy);
  return buildEvidenceLinkGate(copy);
}

function obj(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function episode(partial: Partial<EvidenceEpisode> & { id: string }): EvidenceEpisode {
  return {
    id: partial.id,
    kind: partial.kind ?? 'correct',
    detailMissing: partial.detailMissing ?? false,
    linkDepth: partial.linkDepth ?? 2,
    evidenceCatches: partial.evidenceCatches ?? false,
    withoutMemoryWorks: partial.withoutMemoryWorks ?? true,
    blocked: partial.blocked ?? false,
    difficulty: partial.difficulty ?? 'easy',
  };
}

describe('evidence-link gate helpers', () => {
  it('round4, ratio4, ratePct, percentagePoint and mean4 handle zero denominators', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7)).toBe(7);
    expect(ratio4(1, 4)).toBe(0.25);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 4)).toBe(25);
    expect(ratePct(1, 0)).toBe(0);
    expect(percentagePoint(0.0321)).toBe(3.21);
    expect(mean4([1, 2, 3])).toBe(2);
    expect(mean4([])).toBe(0);
  });

  it('sha256Hex matches node crypto and pins the committed source ledger', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
    const bytes = readFileSync(SOURCES);
    expect(sha256Hex(bytes)).toBe(fixture.reference.ledger.sha256);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('exposes stable constants', () => {
    expect(EVIDENCE_LINK_GATE_SCHEMA).toBe('microglia.evidence-link-gate/1');
    expect(EVIDENCE_LINK_GATE_METRIC).toBe('evidence-link@wikitrace@1');
    expect(MAIN_METHODS).toEqual([
      'noMemory',
      'awm',
      'reasoningBank',
      'expeL',
      'insightsOnly',
      'wikiTrace',
    ]);
    expect(SUITE_NAMES).toHaveLength(8);
    expect(GAIN_BENCHMARKS).toEqual(['ALF', 'Sci', 'PC', 'Tau', 'AppWorld']);
    expect(GAIN_METHODS).toEqual(['awm', 'reasoningBank', 'expeL', 'insightsOnly', 'wikiTrace']);
    expect(SUBSET_BENCHMARKS).toEqual(['PC', 'Sci']);
    expect(SUBSET_METHODS).toEqual(['insightsOnly', 'wikiTrace']);
    expect(CROSS_SUITES).toEqual(['Craft-seen', 'Craft-unseen', 'Sci']);
    expect(BUILD_IDS).toHaveLength(6);
    expect(DEMO_POLICIES).toEqual([
      'insightsOnly',
      'alwaysDescend',
      'triggeredDescend',
      'evidenceGate',
    ]);
    expect(EPISODE_KINDS).toEqual(['correct', 'wrong', 'outOfScope', 'conflicting', 'failedSource']);
  });

  it('simulates every evidence-descent policy branch deterministically', () => {
    const correct = episode({ id: 'c', kind: 'correct', linkDepth: 2 });
    const missing = episode({
      id: 'm',
      kind: 'correct',
      detailMissing: true,
      linkDepth: 1,
      evidenceCatches: true,
    });
    const wrong = episode({
      id: 'w',
      kind: 'wrong',
      linkDepth: 2,
      evidenceCatches: true,
      blocked: true,
      withoutMemoryWorks: false,
    });
    const shallowWrong = episode({
      id: 'sw',
      kind: 'wrong',
      linkDepth: 1,
      evidenceCatches: false,
      blocked: true,
      withoutMemoryWorks: true,
    });
    const unlinked = episode({
      id: 'u',
      kind: 'wrong',
      linkDepth: 0,
      evidenceCatches: false,
      blocked: true,
      withoutMemoryWorks: true,
    });

    expect(simulateEvidenceEpisode(correct, 'insightsOnly')).toEqual({ success: true, reads: 0 });
    expect(simulateEvidenceEpisode(missing, 'insightsOnly')).toEqual({ success: false, reads: 0 });
    expect(simulateEvidenceEpisode(correct, 'alwaysDescend')).toEqual({ success: true, reads: 2 });
    expect(simulateEvidenceEpisode(wrong, 'alwaysDescend')).toEqual({ success: true, reads: 2 });
    expect(simulateEvidenceEpisode(shallowWrong, 'alwaysDescend')).toEqual({
      success: false,
      reads: 1,
    });
    expect(simulateEvidenceEpisode(unlinked, 'alwaysDescend')).toEqual({
      success: false,
      reads: 0,
    });
    expect(simulateEvidenceEpisode(correct, 'triggeredDescend')).toEqual({
      success: true,
      reads: 0,
    });
    expect(simulateEvidenceEpisode(missing, 'triggeredDescend')).toEqual({
      success: true,
      reads: 1,
    });
    expect(simulateEvidenceEpisode(unlinked, 'triggeredDescend')).toEqual({
      success: false,
      reads: 0,
    });
    expect(simulateEvidenceEpisode(wrong, 'evidenceGate')).toEqual({ success: true, reads: 2 });
    expect(simulateEvidenceEpisode(shallowWrong, 'evidenceGate')).toEqual({
      success: true,
      reads: 1,
    });
    expect(simulateEvidenceEpisode(unlinked, 'evidenceGate')).toEqual({
      success: true,
      reads: 0,
    });
    expect(simulateEvidenceEpisode(missing, 'evidenceGate')).toEqual({
      success: true,
      reads: 1,
    });
    expect(
      simulateEvidenceEpisode(
        episode({ id: 'nocatch', kind: 'wrong', linkDepth: 2, blocked: true }),
        'evidenceGate',
      ),
    ).toEqual({ success: false, reads: 2 });
    expect(simulateEvidenceEpisode(correct, 'evidenceGate')).toEqual({ success: true, reads: 0 });
  });

  it('evaluates a policy and kind breakdown on hand-built episodes and empty input', () => {
    const episodes = [
      episode({ id: 'a', kind: 'correct' }),
      episode({ id: 'b', kind: 'wrong', linkDepth: 2, evidenceCatches: true, blocked: true }),
    ];
    expect(evaluateEvidencePolicy(episodes, 'evidenceGate')).toEqual({
      successPct: 100,
      meanReads: 1,
      totalReads: 2,
    });
    expect(evaluateEvidencePolicy([], 'insightsOnly')).toEqual({
      successPct: 0,
      meanReads: 0,
      totalReads: 0,
    });
    const kinds = evaluateEvidenceKinds(episodes, 'evidenceGate');
    expect(kinds.correct).toEqual({ successes: 1, total: 1 });
    expect(kinds.wrong).toEqual({ successes: 1, total: 1 });
    expect(kinds.outOfScope).toEqual({ successes: 0, total: 0 });
    expect(kinds.conflicting).toEqual({ successes: 0, total: 0 });
    expect(kinds.failedSource).toEqual({ successes: 0, total: 0 });
    const emptyKinds = evaluateEvidenceKinds([], 'insightsOnly');
    expect(emptyKinds.correct.total).toBe(0);
    expect(emptyKinds.failedSource.successes).toBe(0);
  });
});

describe('evidence-link gate readings', () => {
  it('reconciles the main table averages and ranks every suite', () => {
    const record = build();
    const m = record.reading.main;
    expect(m.rows.noMemory.computedAvg).toBe(79.4875);
    expect(m.rows.awm.computedAvg).toBe(81.5875);
    expect(m.rows.reasoningBank.computedAvg).toBe(81.725);
    expect(m.rows.expeL.computedAvg).toBe(80.2875);
    expect(m.rows.insightsOnly.computedAvg).toBe(87.025);
    expect(m.rows.wikiTrace.computedAvg).toBe(90.2125);
    expect(m.rows.wikiTrace.gap).toBe(0.0125);
    expect(m.maxAbsGap).toBe(0.025);
    expect(m.suiteWinners).toEqual({
      'ALF-seen': 'wikiTrace',
      'ALF-unseen': 'wikiTrace',
      'Sci-seen': 'wikiTrace',
      'Sci-unseen': 'wikiTrace',
      'PC-normal': 'wikiTrace',
      'PC-challenge': 'wikiTrace',
      'Tau-retail': 'wikiTrace',
      AppWorld: 'wikiTrace',
    });
    expect(m.wikiTraceBestOnAllSuites).toBe(true);
    expect(m.gainOverNoMemory).toBe(10.725);
    expect(m.gainOverInsights).toBe(3.1875);
    expect(m.gainOverBestBaseline).toBe(8.4875);
  });

  it('recomputes gain and regression rates and ranks per benchmark', () => {
    const record = build();
    const g = record.reading.gainReg;
    const wikiAlf = g.rows.wikiTrace.ALF;
    expect(wikiAlf.gainCount).toBe(8.7);
    expect(wikiAlf.gainRatePct).toBe(87);
    expect(wikiAlf.recomputedGainRatePct).toBe(87);
    expect(wikiAlf.gainGapPp).toBe(0);
    expect(wikiAlf.recomputedRegRatePct).toBe(0.7556);
    expect(wikiAlf.regGapPp).toBe(0.2444);
    const wikiSci = g.rows.wikiTrace.Sci;
    expect(wikiSci.recomputedGainRatePct).toBe(68.9655);
    expect(wikiSci.gainGapPp).toBe(0.0345);
    expect(wikiSci.recomputedRegRatePct).toBe(4.6479);
    expect(wikiSci.regGapPp).toBe(0.3521);
    const wikiTau = g.rows.wikiTrace.Tau;
    expect(wikiTau.recomputedGainRatePct).toBe(38.3333);
    expect(wikiTau.gainGapPp).toBe(0.6667);
    expect(wikiTau.recomputedRegRatePct).toBe(7.5714);
    expect(wikiTau.regGapPp).toBe(0.4286);
    expect(g.rows.insightsOnly.Tau.gainGapPp).toBe(1);
    expect(g.maxRateGapPp).toBe(1);
    expect(g.gainWinners).toEqual({
      ALF: 'wikiTrace',
      Sci: 'wikiTrace',
      PC: 'wikiTrace',
      Tau: 'insightsOnly',
      AppWorld: 'wikiTrace',
    });
    expect(g.regWinners).toEqual({
      ALF: 'wikiTrace',
      Sci: 'wikiTrace',
      PC: 'wikiTrace',
      Tau: 'wikiTrace',
      AppWorld: 'wikiTrace',
    });
    expect(g.gainBenchmarksWon).toBe(4);
    expect(g.regBenchmarksWon).toBe(5);
    expect(g.totals.wikiTrace).toEqual({ gain: 112.7, reg: 26 });
    expect(g.totals.insightsOnly).toEqual({ gain: 98, reg: 39 });
    expect(g.overall).toEqual({
      rerunRegressionPct: 9.7,
      insightsRegressionPct: 6.5,
      wikiTraceRegressionPct: 4.5,
      suitesLowerThanInsights: 7,
      suitesTotal: 8,
      gainOverRerunPp: { existingMin: 7, existingMax: 14, insightsOnly: 27, wikiTrace: 35 },
      errorRegressionRatio: 0.5,
    });
  });

  it('derives degradation and trigger readings', () => {
    const d = build().reading.degradation;
    expect(d.failureAttribution).toEqual({
      attributedPct: 52,
      wrongItemPct: 20,
      otherLinkedPct: 32,
      unlinkedPct: 48,
    });
    expect(d.descent).toEqual({
      easyDescendPct: 22,
      hardDescendPct: 44,
      hardOverEasyRatio: 2,
      advantageMinPp: 1.6,
      advantageMaxPp: 4.7,
      descentVsStayPp: { easy: 1.8, medium: 3.7, hard: 4.1 },
      descentVsStayMonotone: true,
      stayAdvantageMinPp: 0.6,
      stayAdvantageMaxPp: 12.4,
      stayUsedInsightsPct: [19, 28],
      descentUsedInsightsPct: [38, 57],
      insightGapMinPp: 10,
      insightGapMaxPp: 38,
    });
    expect(d.triggers).toEqual({
      triggeredByBlockOrSuspicionPct: 36,
      triggerLeadPp: 10.4,
      noErrorDescentLeadPp: 3.7,
      bestBlockedAttemptLeadPp: 17.3,
      routineCheckPct: 38,
      routineCheckSimilarRunPct: 90,
      routineLeadPp: 3.4,
      changedPlanPct: 43,
      reviseInsightPct: 24,
      addDetailPct: 14,
      uncoveredFactPct: 4,
      planPartsSumPct: 42,
      planPartsGapPp: 1,
      changedPlanLeadPp: 8.3,
      confirmOnlyLeadPp: 4.4,
      kappaTrigger: 0.77,
      kappaTarget: 0.63,
    });
  });

  it('reads subset ordering and regression drops', () => {
    const s = build().reading.subsets;
    expect(s.failureOnlyRegressionPct.PC).toEqual({ insightsOnly: 9.3, wikiTrace: 7.1 });
    expect(s.failureOnlyRegressionPct.Sci).toEqual({ insightsOnly: 9.4, wikiTrace: 8.9 });
    expect(s.ranks.PC.wikiTrace).toEqual({ successOnly: 3, failureOnly: 2, mixed: 1 });
    expect(s.orderingHolds).toBe(true);
    expect(s.failureOnlyLowersWikiTrace).toBe(true);
    expect(s.failureOnlyDropPp).toEqual({ PC: 2.2, Sci: 0.5 });
  });

  it('reads cost, build-budget and cross-model tables', () => {
    const c = build().reading.cost;
    expect(c.testTime).toEqual({
      multiplier: 1.17,
      gainPp: 3.2,
      extraCostPct: 17,
      extraPerGainPp: 5.3125,
    });
    expect(c.build.rows).toHaveLength(6);
    expect(c.build.wikiTraceAvg).toBe(90.2);
    expect(c.build.maxBaselineAvg).toBe(87);
    expect(c.build.bestAugmentedAvg).toBe(83.8);
    expect(c.build.wikiTraceMultiplier).toBe(1);
    expect(c.build.allRowsBelow).toBe(true);
    expect(c.crossModel.suites).toEqual(['Craft-seen', 'Craft-unseen', 'Sci']);
    expect(c.crossModel.rows.noMemory.computedAvg).toBe(71.2);
    expect(c.crossModel.rows.awm.computedAvg).toBe(68.2333);
    expect(c.crossModel.rows.reasoningBank.computedAvg).toBe(72.9667);
    expect(c.crossModel.rows.expeL.computedAvg).toBe(78.2);
    expect(c.crossModel.rows.insightsOnly.computedAvg).toBe(90.8667);
    expect(c.crossModel.rows.wikiTrace.computedAvg).toBe(92.6667);
    expect(c.crossModel.maxAbsGap).toBe(0.0333);
    expect(c.crossModel.wikiTraceBestOnAllSuites).toBe(true);
    expect(c.crossModel.gainOverNoMemory).toBe(21.4667);
    expect(c.crossModel.gainOverInsights).toBe(1.8);
  });

  it('replays evidence policies and kind breakdowns on the fixture', () => {
    const demo = build().reading.demo;
    expect(demo.policies.insightsOnly).toEqual({
      successPct: 16.6667,
      meanReads: 0,
      totalReads: 0,
    });
    expect(demo.policies.alwaysDescend).toEqual({
      successPct: 58.3333,
      meanReads: 1.1667,
      totalReads: 14,
    });
    expect(demo.policies.triggeredDescend).toEqual({
      successPct: 58.3333,
      meanReads: 0.9167,
      totalReads: 11,
    });
    expect(demo.policies.evidenceGate).toEqual({
      successPct: 91.6667,
      meanReads: 0.9167,
      totalReads: 11,
    });
    expect(demo.byKind.insightsOnly.correct).toEqual({ successes: 2, total: 4 });
    expect(demo.byKind.alwaysDescend.failedSource).toEqual({ successes: 0, total: 2 });
    expect(demo.byKind.triggeredDescend.conflicting).toEqual({ successes: 1, total: 1 });
    expect(demo.byKind.evidenceGate.wrong).toEqual({ successes: 3, total: 3 });
    expect(demo.byKind.evidenceGate.failedSource).toEqual({ successes: 2, total: 2 });
    expect(demo.gateGainPp).toBe(75);
    expect(demo.triggeredReadSaving).toBe(0.25);
    expect(demo.gateVsTriggeredGainPp).toBe(33.3334);
    expect(demo.gateFailedIds).toEqual(['e09']);
    expect(demo.gateWorseThanInsightsIds).toEqual([]);
  });
});

describe('evidence-link gate verdict and falsification', () => {
  it('reports every verdict true and replication verified', () => {
    const record = build();
    expect(record.schema).toBe(EVIDENCE_LINK_GATE_SCHEMA);
    expect(record.metric).toBe(EVIDENCE_LINK_GATE_METRIC);
    expect(record.source.sha256).toBe(fixture.source.sha256);
    const verdict = record.verdict;
    for (const [key, value] of Object.entries(verdict)) {
      expect(value, key).toBe(true);
    }
    expect(record.dimensions.map((dimension) => dimension.status)).toEqual([
      'comparable',
      'not-comparable',
      'comparable',
      'not-comparable',
    ]);
    expect(record.limitations.length).toBeGreaterThan(3);
    const lines = evidenceLinkGateLines(record);
    expect(lines[0]).toBe('metric: evidence-link@wikitrace@1');
    expect(lines.at(-1)).toBe('replication verified: true');
    expect(lines.join('\n')).toContain('main:');
    expect(lines.join('\n')).toContain('gain/reg:');
    expect(lines.join('\n')).toContain('demo:');
  });

  it('uses the supplied metric and notes and supports a custom metric', () => {
    const record = build((input) => {
      obj(input)['metric'] = 'evidence-link@custom@1';
    });
    expect(record.metric).toBe('evidence-link@custom@1');
    const noMetric = build((input) => {
      delete obj(input)['metric'];
    });
    expect(noMetric.metric).toBe(EVIDENCE_LINK_GATE_METRIC);
  });

  it('flips averageArithmeticReconciles via a shifted reported average', () => {
    const record = build((input) => {
      obj(input.main.rows[0])['avg'] = 80.5;
    });
    expect(record.verdict.averageArithmeticReconciles).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(evidenceLinkGateLines(record).at(-1)).toBe('replication verified: FALSIFIED');
  });

  it('flips averageArithmeticReconciles via a shifted cross-model average', () => {
    const record = build((input) => {
      obj(input.cost.crossModel.rows[0])['avg'] = 81.2;
    });
    expect(record.verdict.averageArithmeticReconciles).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkedMemoryBestOnEverySuite when a suite ties the top score', () => {
    const record = build((input) => {
      const scores = obj(input.main.rows[1])['scores'] as number[];
      scores[0] = 98.7;
    });
    expect(record.reading.main.suiteWinners['ALF-seen']).toBe('awm');
    expect(record.reading.main.wikiTraceBestOnAllSuites).toBe(false);
    expect(record.verdict.evidenceLinkedMemoryBestOnEverySuite).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkedMemoryBestOnEverySuite when one suite loses', () => {
    const record = build((input) => {
      const scores = obj(input.main.rows[5])['scores'] as number[];
      scores[0] = 90;
    });
    expect(record.reading.main.suiteWinners['ALF-seen']).toBe('insightsOnly');
    expect(record.verdict.evidenceLinkedMemoryBestOnEverySuite).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkBeatsAverages via each margin threshold', () => {
    const noMemory = build((input) => {
      obj(input.thresholds)['minGainOverNoMemory'] = 11;
    });
    expect(noMemory.verdict.evidenceLinkBeatsAverages).toBe(false);
    const insights = build((input) => {
      obj(input.thresholds)['minGainOverInsights'] = 4;
    });
    expect(insights.verdict.evidenceLinkBeatsAverages).toBe(false);
    const baseline = build((input) => {
      obj(input.thresholds)['minGainOverBestBaseline'] = 9;
    });
    expect(baseline.verdict.evidenceLinkBeatsAverages).toBe(false);
    expect(baseline.verdict.replicationVerified).toBe(false);
  });

  it('flips gainRateArithmeticHolds via a mismatched printed rate', () => {
    const record = build((input) => {
      const cell = obj(input.gainReg.rows[4].cells)['Tau'] as {
        gainRatePct: number;
      };
      cell.gainRatePct = 46;
    });
    expect(record.verdict.gainRateArithmeticHolds).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkHighestGain via a stricter benchmark count', () => {
    const record = build((input) => {
      obj(input.thresholds)['minGainBenchmarksWon'] = 5;
    });
    expect(record.verdict.evidenceLinkHighestGain).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkLowestRegression when a benchmark regression rises', () => {
    const record = build((input) => {
      const cell = obj(input.gainReg.rows[4].cells)['ALF'] as { regCount: number };
      cell.regCount = 10;
    });
    expect(record.reading.gainReg.regWinners.ALF).toBe('insightsOnly');
    expect(record.verdict.evidenceLinkLowestRegression).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips linkedEvidenceCutsRegressions via each overall comparison', () => {
    const highRegression = build((input) => {
      obj(input.gainReg.overall)['wikiTraceRegressionPct'] = 7;
    });
    expect(highRegression.verdict.linkedEvidenceCutsRegressions).toBe(false);
    const rerun = build((input) => {
      obj(input.gainReg.overall)['rerunRegressionPct'] = 6.5;
    });
    expect(rerun.verdict.linkedEvidenceCutsRegressions).toBe(false);
    const suites = build((input) => {
      obj(input.gainReg.overall)['suitesLowerThanInsights'] = 5;
    });
    expect(suites.verdict.linkedEvidenceCutsRegressions).toBe(false);
    const gain = build((input) => {
      const block = obj(input.gainReg.overall.gainOverRerunPp);
      block['wikiTrace'] = 27;
    });
    expect(gain.verdict.linkedEvidenceCutsRegressions).toBe(false);
    const existing = build((input) => {
      const block = obj(input.gainReg.overall.gainOverRerunPp);
      block['existingMax'] = 30;
    });
    expect(existing.verdict.linkedEvidenceCutsRegressions).toBe(false);
    const ratio = build((input) => {
      obj(input.gainReg.overall)['errorRegressionRatio'] = 0.6;
    });
    expect(ratio.verdict.linkedEvidenceCutsRegressions).toBe(false);
    expect(ratio.verdict.replicationVerified).toBe(false);
  });

  it('flips memoryFailuresTraceToFollowedItems via attribution bounds', () => {
    const low = build((input) => {
      const block = obj(input.degradation.failureAttribution);
      block['attributedPct'] = 40;
      block['wrongItemPct'] = 20;
    });
    expect(low.verdict.memoryFailuresTraceToFollowedItems).toBe(false);
    const wrongOnly = build((input) => {
      const block = obj(input.degradation.failureAttribution);
      block['wrongItemPct'] = 52;
    });
    expect(wrongOnly.reading.degradation.failureAttribution.otherLinkedPct).toBe(0);
    expect(wrongOnly.verdict.memoryFailuresTraceToFollowedItems).toBe(false);
    const allLinked = build((input) => {
      const block = obj(input.degradation.failureAttribution);
      block['attributedPct'] = 100;
    });
    expect(allLinked.reading.degradation.failureAttribution.unlinkedPct).toBe(0);
    expect(allLinked.verdict.memoryFailuresTraceToFollowedItems).toBe(false);
    const lowWrong = build((input) => {
      obj(input.degradation.failureAttribution)['wrongItemPct'] = 10;
    });
    expect(lowWrong.verdict.memoryFailuresTraceToFollowedItems).toBe(false);
    expect(lowWrong.verdict.replicationVerified).toBe(false);
  });

  it('flips descentConcentratesOnHard when hard and easy converge', () => {
    const ratio = build((input) => {
      obj(input.degradation.descent)['easyDescendPct'] = 25;
    });
    expect(ratio.verdict.descentConcentratesOnHard).toBe(false);
    const equal = build((input) => {
      obj(input.degradation.descent)['easyDescendPct'] = 44;
    });
    expect(equal.verdict.descentConcentratesOnHard).toBe(false);
    expect(equal.verdict.replicationVerified).toBe(false);
  });

  it('flips descentPaysOff via each advantage condition', () => {
    const max = build((input) => {
      obj(input.thresholds)['minAdvantageMaxPp'] = 5;
    });
    expect(max.verdict.descentPaysOff).toBe(false);
    const min = build((input) => {
      obj(input.degradation.descent)['advantageMinPp'] = 0;
    });
    expect(min.verdict.descentPaysOff).toBe(false);
    const monotone = build((input) => {
      const block = obj(input.degradation.descent.descentVsStayPp);
      block['medium'] = 1;
    });
    expect(monotone.verdict.descentPaysOff).toBe(false);
    const hard = build((input) => {
      obj(input.degradation.descent.descentVsStayPp)['hard'] = 3;
    });
    expect(hard.verdict.descentPaysOff).toBe(false);
    const stay = build((input) => {
      obj(input.degradation.descent)['stayAdvantageMinPp'] = 0;
    });
    expect(stay.verdict.descentPaysOff).toBe(false);
    expect(stay.verdict.replicationVerified).toBe(false);
  });

  it('flips descentReducesInsightReliance when descent reports more use', () => {
    const record = build((input) => {
      obj(input.degradation.descent)['descentUsedInsightsPct'] = [20, 25];
    });
    expect(record.verdict.descentReducesInsightReliance).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceConsultationChangesPlans via each trigger threshold', () => {
    const triggerPct = build((input) => {
      const block = obj(input.degradation.triggers);
      block['triggeredByBlockOrSuspicionPct'] = 20;
    });
    expect(triggerPct.verdict.evidenceConsultationChangesPlans).toBe(false);
    const triggerLead = build((input) => {
      obj(input.degradation.triggers)['triggerLeadPp'] = 5;
    });
    expect(triggerLead.verdict.evidenceConsultationChangesPlans).toBe(false);
    const bestLead = build((input) => {
      obj(input.degradation.triggers)['bestBlockedAttemptLeadPp'] = 10;
    });
    expect(bestLead.verdict.evidenceConsultationChangesPlans).toBe(false);
    const routinePct = build((input) => {
      obj(input.degradation.triggers)['routineCheckPct'] = 20;
    });
    expect(routinePct.verdict.evidenceConsultationChangesPlans).toBe(false);
    const similar = build((input) => {
      obj(input.degradation.triggers)['routineCheckSimilarRunPct'] = 70;
    });
    expect(similar.verdict.evidenceConsultationChangesPlans).toBe(false);
    const changed = build((input) => {
      obj(input.degradation.triggers)['changedPlanPct'] = 30;
    });
    expect(changed.verdict.evidenceConsultationChangesPlans).toBe(false);
    const parts = build((input) => {
      const block = obj(input.degradation.triggers);
      block['reviseInsightPct'] = 10;
    });
    expect(parts.reading.degradation.triggers.planPartsGapPp).toBe(15);
    expect(parts.verdict.evidenceConsultationChangesPlans).toBe(false);
    const lead = build((input) => {
      const block = obj(input.degradation.triggers);
      block['changedPlanLeadPp'] = 4;
      block['confirmOnlyLeadPp'] = 4;
    });
    expect(lead.verdict.evidenceConsultationChangesPlans).toBe(false);
    const kappa = build((input) => {
      obj(input.degradation.triggers)['kappaTrigger'] = 0.5;
    });
    expect(kappa.verdict.evidenceConsultationChangesPlans).toBe(false);
    const kappaTarget = build((input) => {
      obj(input.degradation.triggers)['kappaTarget'] = 0.4;
    });
    expect(kappaTarget.verdict.evidenceConsultationChangesPlans).toBe(false);
    expect(kappaTarget.verdict.replicationVerified).toBe(false);
  });

  it('flips failureDerivedMemoryHelpsMost via ordering or regression drop', () => {
    const ordering = build((input) => {
      const rank = obj(input.subsets.ranks[0]) as {
        successOnly: number;
        failureOnly: number;
        mixed: number;
      };
      rank.failureOnly = 3;
      rank.successOnly = 2;
    });
    expect(ordering.reading.subsets.orderingHolds).toBe(false);
    expect(ordering.verdict.failureDerivedMemoryHelpsMost).toBe(false);
    const drop = build((input) => {
      const row = obj(input.subsets.rows[1]) as { failureOnlyRegressionPct: number };
      row.failureOnlyRegressionPct = 10;
    });
    expect(drop.reading.subsets.failureOnlyLowersWikiTrace).toBe(false);
    expect(drop.verdict.failureDerivedMemoryHelpsMost).toBe(false);
    expect(drop.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceLinkCostIsBounded via each cost guard', () => {
    const multiplier = build((input) => {
      obj(input.thresholds)['maxTestTimeMultiplier'] = 1.1;
    });
    expect(multiplier.verdict.evidenceLinkCostIsBounded).toBe(false);
    const gain = build((input) => {
      obj(input.thresholds)['minTestTimeGainPp'] = 4;
    });
    expect(gain.verdict.evidenceLinkCostIsBounded).toBe(false);
    const perGain = build((input) => {
      obj(input.thresholds)['maxExtraCostPerGainPp'] = 5;
    });
    expect(perGain.verdict.evidenceLinkCostIsBounded).toBe(false);
    const below = build((input) => {
      obj(input.cost.buildRows[1])['avg'] = 91;
    });
    expect(below.reading.cost.build.allRowsBelow).toBe(false);
    expect(below.verdict.evidenceLinkCostIsBounded).toBe(false);
    const buildMultiplier = build((input) => {
      obj(input.cost.buildRows[5])['multiplier'] = 2;
    });
    expect(buildMultiplier.verdict.evidenceLinkCostIsBounded).toBe(false);
    const suite = build((input) => {
      const scores = obj(input.cost.crossModel.rows[5])['scores'] as number[];
      scores[0] = 90;
    });
    expect(suite.reading.cost.crossModel.wikiTraceBestOnAllSuites).toBe(false);
    expect(suite.verdict.evidenceLinkCostIsBounded).toBe(false);
    const noMemory = build((input) => {
      obj(input.thresholds)['minCrossModelGainOverNoMemory'] = 25;
    });
    expect(noMemory.verdict.evidenceLinkCostIsBounded).toBe(false);
    const insights = build((input) => {
      obj(input.thresholds)['minCrossModelGainOverInsights'] = 2;
    });
    expect(insights.verdict.evidenceLinkCostIsBounded).toBe(false);
    expect(insights.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceGateReplayRecoversDegradation via each demo guard', () => {
    const weak = build((input) => {
      const first = obj(input.demo.episodes[4]) as {
        linkDepth: number;
        evidenceCatches: boolean;
        withoutMemoryWorks: boolean;
      };
      first.linkDepth = 0;
      first.evidenceCatches = false;
      first.withoutMemoryWorks = false;
    });
    expect(weak.reading.demo.gateFailedIds).toEqual(['e05', 'e09']);
    expect(weak.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const gatePct = build((input) => {
      obj(input.thresholds)['minGateDemoPct'] = 95;
    });
    expect(gatePct.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const gain = build((input) => {
      obj(input.thresholds)['minGateDemoGainPp'] = 80;
    });
    expect(gain.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const reads = build((input) => {
      obj(input.thresholds)['maxGateMeanReads'] = 0.5;
    });
    expect(reads.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const triggeredEqual = build((input) => {
      const first = obj(input.demo.episodes[0]) as {
        kind: string;
        blocked: boolean;
        evidenceCatches: boolean;
      };
      first.kind = 'wrong';
      first.blocked = false;
      first.evidenceCatches = true;
    });
    expect(triggeredEqual.reading.demo.policies.triggeredDescend.successPct).toBe(50);
    expect(triggeredEqual.reading.demo.policies.alwaysDescend.successPct).toBe(58.3333);
    expect(triggeredEqual.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const worse = build((input) => {
      const second = obj(input.demo.episodes[8]) as {
        kind: string;
        blocked: boolean;
        linkDepth: number;
        withoutMemoryWorks: boolean;
      };
      second.kind = 'correct';
      second.blocked = true;
      second.linkDepth = 0;
      second.withoutMemoryWorks = false;
    });
    expect(worse.reading.demo.gateWorseThanInsightsIds).toEqual(['e09']);
    expect(worse.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    const failedSource = build((input) => {
      const firstSource = obj(input.demo.episodes[10]) as { kind: string };
      const secondSource = obj(input.demo.episodes[11]) as { kind: string };
      firstSource.kind = 'wrong';
      secondSource.kind = 'wrong';
    });
    expect(failedSource.reading.demo.byKind.evidenceGate.failedSource.total).toBe(0);
    expect(failedSource.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
    expect(failedSource.verdict.replicationVerified).toBe(false);
  });

  it('flips evidenceGateReplayRecoversDegradation when the gate has no gain over insights', () => {
    const record = build((input) => {
      obj(input.thresholds)['minGateDemoGainPp'] = 60;
      const gate = obj(input.demo.episodes[8]) as { blocked: boolean };
      gate.blocked = false;
      const first = obj(input.demo.episodes[0]) as { detailMissing: boolean };
      first.detailMissing = true;
    });
    expect(record.verdict.evidenceGateReplayRecoversDegradation).toBe(false);
  });

  it('refuses a record that does not recompute and accepts a fresh one', () => {
    const record = build();
    checkEvidenceLinkGate(record, fixture);
    const drifted = JSON.parse(JSON.stringify(record)) as EvidenceLinkRecord;
    obj(drifted.verdict)['replicationVerified'] = false;
    expect(() => checkEvidenceLinkGate(drifted, fixture)).toThrow(/does not recompute/);
    const badSchema = JSON.parse(JSON.stringify(record)) as { schema: string };
    badSchema.schema = 'microglia.other/1';
    expect(() => checkEvidenceLinkGate(badSchema as never, fixture)).toThrow(/schema mismatch/);
    expect(() => checkEvidenceLinkGate(null as never, fixture)).toThrow(/schema mismatch/);
  });
});

describe('evidence-link gate validation', () => {
  function rejects(mutate: (input: EvidenceLinkInput) => void, pattern: RegExp): void {
    expect(() => build(mutate)).toThrow(pattern);
  }

  it('validates the envelope, source, reference and thresholds', () => {
    expect(() => buildEvidenceLinkGate(null as never)).toThrow(/schema mismatch/);
    rejects((input) => {
      obj(input)['schema'] = 'other';
    }, /schema mismatch/);
    rejects((input) => {
      obj(input)['metric'] = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      obj(input)['source'] = 'x';
    }, /source must be an object/);
    rejects((input) => {
      obj(input.source)['path'] = '';
    }, /source\.path must be a non-empty string/);
    rejects((input) => {
      obj(input.source)['sha256'] = 'abc';
    }, /source sha256 must be a sha256 hex digest/);
    rejects((input) => {
      obj(input)['reference'] = [];
    }, /reference must be an object/);
    rejects((input) => {
      obj(input.reference)['paper'] = '';
    }, /reference\.paper must be a non-empty string/);
    rejects((input) => {
      obj(input.reference)['note'] = '';
    }, /reference\.note must be a non-empty string/);
    rejects((input) => {
      obj(input.reference)['reported'] = 7;
    }, /reference\.reported must be an object/);
    rejects((input) => {
      obj(input.reference)['ledger'] = 'x';
    }, /reference\.ledger must be an object/);
    rejects((input) => {
      obj(input.reference.ledger)['path'] = '';
    }, /reference\.ledger\.path must be a non-empty string/);
    rejects((input) => {
      obj(input.reference.ledger)['sha256'] = 'zz';
    }, /reference\.ledger\.sha256 must be a sha256 hex digest/);
    rejects((input) => {
      obj(input)['thresholds'] = [];
    }, /thresholds must be an object/);
    for (const key of Object.keys(fixture.thresholds)) {
      rejects((input) => {
        obj(input.thresholds)[key] = -1;
      }, new RegExp(`thresholds\\.${key} must be non-negative`));
    }
    rejects((input) => {
      obj(input.thresholds)['avgTolerance'] = 'wide';
    }, /thresholds\.avgTolerance must be a finite number/);
    rejects((input) => {
      obj(input)['notes'] = 'x';
    }, /notes must be an array/);
    rejects((input) => {
      (input.notes as unknown as string[])[0] = '';
    }, /notes\[0\] must be a non-empty string/);
  });

  it('validates the main table', () => {
    rejects((input) => {
      obj(input)['main'] = [];
    }, /main must be an object/);
    rejects((input) => {
      obj(input.main)['suites'] = 'x';
    }, /main\.suites must be an array/);
    rejects((input) => {
      obj(input.main)['suites'] = ['a'];
    }, /main\.suites must have 8 entries/);
    rejects((input) => {
      (input.main.suites as unknown as string[])[0] = '';
    }, /main\.suites\[0\] must be a non-empty string/);
    rejects((input) => {
      (input.main.suites as unknown as string[])[1] = input.main.suites[0] as string;
    }, /main\.suites must be unique/);
    rejects((input) => {
      obj(input.main)['rows'] = 'x';
    }, /main\.rows must be an array/);
    rejects((input) => {
      obj(input.main)['rows'] = [];
    }, /main rows must have 6 entries/);
    rejects((input) => {
      (input.main.rows as unknown as unknown[])[0] = 'x';
    }, /main\[0\] must be an object/);
    rejects((input) => {
      obj(input.main.rows[0])['id'] = 'other';
    }, /main\[0\]\.id must be noMemory/);
    rejects((input) => {
      obj(input.main.rows[0])['scores'] = 'x';
    }, /main\[0\]\.scores must have 8 scores/);
    rejects((input) => {
      const scores = obj(input.main.rows[0])['scores'] as number[];
      scores[0] = 150;
    }, /main\[0\]\.scores\[0\] must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.main.rows[0])['sd'] = 'x';
    }, /main\[0\]\.sd must have 8 deviations/);
    rejects((input) => {
      const sd = obj(input.main.rows[0])['sd'] as number[];
      sd[0] = -1;
    }, /main\[0\]\.sd\[0\] must be non-negative/);
    rejects((input) => {
      obj(input.main.rows[0])['avg'] = -1;
    }, /main\[0\]\.avg must be a percentage in \[0, 100\]/);
  });

  it('validates gain and regression rows', () => {
    rejects((input) => {
      obj(input)['gainReg'] = 1;
    }, /gainReg must be an object/);
    rejects((input) => {
      obj(input.gainReg)['benchmarks'] = [];
    }, /gainReg\.benchmarks must have 5 entries/);
    rejects((input) => {
      (input.gainReg.benchmarks as unknown as string[])[0] = 'Other';
    }, /gainReg\.benchmarks\[0\] must be ALF/);
    rejects((input) => {
      obj(input.gainReg)['eligible'] = 'x';
    }, /gainReg\.eligible must be an object/);
    rejects((input) => {
      obj(input.gainReg.eligible)['ALF'] = 'x';
    }, /gainReg\.eligible\.ALF must be an object/);
    rejects((input) => {
      obj(input.gainReg.eligible.ALF)['gain'] = 0;
    }, /gainReg\.eligible\.ALF\.gain must be a positive integer/);
    rejects((input) => {
      obj(input.gainReg.eligible.ALF)['reg'] = 0;
    }, /gainReg\.eligible\.ALF\.reg must be a positive integer/);
    rejects((input) => {
      obj(input.gainReg)['rows'] = [];
    }, /gainReg rows must have 5 entries/);
    rejects((input) => {
      (input.gainReg.rows as unknown as unknown[])[0] = 'x';
    }, /gainReg\[0\] must be an object/);
    rejects((input) => {
      obj(input.gainReg.rows[0])['id'] = 'other';
    }, /gainReg\[0\]\.id must be awm/);
    rejects((input) => {
      obj(input.gainReg.rows[0])['cells'] = 'x';
    }, /gainReg\[0\]\.cells must be an object/);
    rejects((input) => {
      obj(input.gainReg.rows[0].cells)['ALF'] = 'x';
    }, /gainReg\[0\]\.cells\.ALF must be an object/);
    rejects((input) => {
      obj(input.gainReg.rows[0].cells.ALF)['gainCount'] = -1;
    }, /gainReg\[0\]\.cells\.ALF\.gainCount must be non-negative/);
    rejects((input) => {
      obj(input.gainReg.rows[0].cells.ALF)['regCount'] = -1;
    }, /gainReg\[0\]\.cells\.ALF\.regCount must be non-negative/);
    rejects((input) => {
      obj(input.gainReg.rows[0].cells.ALF)['gainRatePct'] = 101;
    }, /gainReg\[0\]\.cells\.ALF\.gainRatePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.gainReg.rows[0].cells.ALF)['regRatePct'] = 101;
    }, /gainReg\[0\]\.cells\.ALF\.regRatePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.gainReg)['overall'] = 'x';
    }, /gainReg\.overall must be an object/);
    rejects((input) => {
      obj(input.gainReg.overall)['rerunRegressionPct'] = 101;
    }, /gainReg\.overall\.rerunRegressionPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.gainReg.overall)['insightsRegressionPct'] = 101;
    }, /gainReg\.overall\.insightsRegressionPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.gainReg.overall)['wikiTraceRegressionPct'] = 101;
    }, /gainReg\.overall\.wikiTraceRegressionPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.gainReg.overall)['suitesLowerThanInsights'] = -1;
    }, /gainReg\.overall\.suitesLowerThanInsights must be a non-negative integer/);
    rejects((input) => {
      obj(input.gainReg.overall)['suitesTotal'] = 0;
    }, /gainReg\.overall\.suitesTotal must be a positive integer/);
    rejects((input) => {
      obj(input.gainReg.overall)['suitesLowerThanInsights'] = 9;
    }, /suitesLowerThanInsights must not exceed suitesTotal/);
    rejects((input) => {
      obj(input.gainReg.overall)['gainOverRerunPp'] = 'x';
    }, /gainOverRerunPp must be an object/);
    rejects((input) => {
      obj(input.gainReg.overall.gainOverRerunPp)['existingMin'] = -1;
    }, /gainOverRerunPp\.existingMin must be non-negative/);
    rejects((input) => {
      obj(input.gainReg.overall.gainOverRerunPp)['existingMax'] = 3;
    }, /existingMin must not exceed existingMax/);
    rejects((input) => {
      obj(input.gainReg.overall.gainOverRerunPp)['insightsOnly'] = -1;
    }, /gainOverRerunPp\.insightsOnly must be non-negative/);
    rejects((input) => {
      obj(input.gainReg.overall.gainOverRerunPp)['wikiTrace'] = -1;
    }, /gainOverRerunPp\.wikiTrace must be non-negative/);
    rejects((input) => {
      obj(input.gainReg.overall)['errorRegressionRatio'] = 2;
    }, /gainReg\.overall\.errorRegressionRatio must be a unit-interval rate/);
  });

  it('validates degradation and trigger rows', () => {
    rejects((input) => {
      obj(input)['degradation'] = [];
    }, /degradation must be an object/);
    rejects((input) => {
      obj(input.degradation)['failureAttribution'] = [];
    }, /failureAttribution must be an object/);
    rejects((input) => {
      obj(input.degradation.failureAttribution)['attributedPct'] = 101;
    }, /failureAttribution\.attributedPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.failureAttribution)['wrongItemPct'] = 101;
    }, /failureAttribution\.wrongItemPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.failureAttribution)['wrongItemPct'] = 60;
    }, /wrongItemPct must not exceed attributedPct/);
    rejects((input) => {
      obj(input.degradation)['descent'] = [];
    }, /degradation\.descent must be an object/);
    rejects((input) => {
      obj(input.degradation.descent)['easyDescendPct'] = 101;
    }, /descent\.easyDescendPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.descent)['hardDescendPct'] = 101;
    }, /descent\.hardDescendPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.descent)['advantageMinPp'] = -1;
    }, /descent\.advantageMinPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.descent)['advantageMaxPp'] = 1;
    }, /advantageMinPp must not exceed advantageMaxPp/);
    rejects((input) => {
      obj(input.degradation.descent)['descentVsStayPp'] = [];
    }, /descent\.descentVsStayPp must be an object/);
    rejects((input) => {
      obj(input.degradation.descent.descentVsStayPp)['easy'] = -1;
    }, /descentVsStayPp\.easy must be non-negative/);
    rejects((input) => {
      obj(input.degradation.descent.descentVsStayPp)['medium'] = -1;
    }, /descentVsStayPp\.medium must be non-negative/);
    rejects((input) => {
      obj(input.degradation.descent.descentVsStayPp)['hard'] = -1;
    }, /descentVsStayPp\.hard must be non-negative/);
    rejects((input) => {
      obj(input.degradation.descent)['stayAdvantageMinPp'] = -1;
    }, /descent\.stayAdvantageMinPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.descent)['stayAdvantageMaxPp'] = 0;
    }, /stayAdvantageMinPp must not exceed stayAdvantageMaxPp/);
    rejects((input) => {
      obj(input.degradation.descent)['stayUsedInsightsPct'] = [19];
    }, /descent\.stayUsedInsightsPct must be a two-entry array/);
    rejects((input) => {
      obj(input.degradation.descent)['stayUsedInsightsPct'] = [101, 102];
    }, /stayUsedInsightsPct\[0\] must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.descent)['stayUsedInsightsPct'] = [30, 20];
    }, /stayUsedInsightsPct\[0\] must not exceed stayUsedInsightsPct\[1\]/);
    rejects((input) => {
      obj(input.degradation.descent)['descentUsedInsightsPct'] = [1];
    }, /descent\.descentUsedInsightsPct must be a two-entry array/);
    rejects((input) => {
      obj(input.degradation.descent)['descentUsedInsightsPct'] = [10, 5];
    }, /descentUsedInsightsPct\[0\] must not exceed descentUsedInsightsPct\[1\]/);
    rejects((input) => {
      obj(input.degradation)['triggers'] = [];
    }, /degradation\.triggers must be an object/);
    rejects((input) => {
      obj(input.degradation.triggers)['triggeredByBlockOrSuspicionPct'] = 101;
    }, /triggers\.triggeredByBlockOrSuspicionPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['triggerLeadPp'] = -1;
    }, /triggers\.triggerLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['noErrorDescentLeadPp'] = -1;
    }, /triggers\.noErrorDescentLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['bestBlockedAttemptLeadPp'] = -1;
    }, /triggers\.bestBlockedAttemptLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['routineCheckPct'] = 101;
    }, /triggers\.routineCheckPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['routineCheckSimilarRunPct'] = 101;
    }, /triggers\.routineCheckSimilarRunPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['routineLeadPp'] = -1;
    }, /triggers\.routineLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['changedPlanPct'] = 101;
    }, /triggers\.changedPlanPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['reviseInsightPct'] = 101;
    }, /triggers\.reviseInsightPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['addDetailPct'] = 101;
    }, /triggers\.addDetailPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['uncoveredFactPct'] = 101;
    }, /triggers\.uncoveredFactPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.degradation.triggers)['changedPlanLeadPp'] = -1;
    }, /triggers\.changedPlanLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['confirmOnlyLeadPp'] = -1;
    }, /triggers\.confirmOnlyLeadPp must be non-negative/);
    rejects((input) => {
      obj(input.degradation.triggers)['kappaTrigger'] = 2;
    }, /triggers\.kappaTrigger must be a unit-interval rate/);
    rejects((input) => {
      obj(input.degradation.triggers)['kappaTarget'] = 2;
    }, /triggers\.kappaTarget must be a unit-interval rate/);
  });

  it('validates subset rows and ranks', () => {
    rejects((input) => {
      obj(input)['subsets'] = [];
    }, /subsets must be an object/);
    rejects((input) => {
      obj(input.subsets)['benchmarks'] = [];
    }, /subsets\.benchmarks must have 2 entries/);
    rejects((input) => {
      (input.subsets.benchmarks as unknown as string[])[0] = 'Other';
    }, /subsets\.benchmarks\[0\] must be PC/);
    rejects((input) => {
      obj(input.subsets)['methods'] = [];
    }, /subsets\.methods must have 2 entries/);
    rejects((input) => {
      (input.subsets.methods as unknown as string[])[0] = 'other';
    }, /subsets\.methods\[0\] must be insightsOnly/);
    rejects((input) => {
      obj(input.subsets)['rows'] = [];
    }, /subsets\.rows must have 4 entries/);
    rejects((input) => {
      (input.subsets.rows as unknown as unknown[])[0] = 'x';
    }, /subsets\.rows\[0\] must be an object/);
    rejects((input) => {
      obj(input.subsets.rows[0])['benchmark'] = 'Other';
    }, /subsets\.rows\[0\]\.benchmark is not a known subset benchmark/);
    rejects((input) => {
      obj(input.subsets.rows[0])['method'] = 'other';
    }, /subsets\.rows\[0\]\.method is not a known subset method/);
    rejects((input) => {
      obj(input.subsets.rows[1])['benchmark'] = 'PC';
      obj(input.subsets.rows[1])['method'] = 'insightsOnly';
    }, /subsets\.rows entries must be unique/);
    rejects((input) => {
      obj(input.subsets.rows[0])['failureOnlyRegressionPct'] = 101;
    }, /subsets\.rows\[0\]\.failureOnlyRegressionPct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.subsets)['ranks'] = [];
    }, /subsets\.ranks must have 4 entries/);
    rejects((input) => {
      (input.subsets.ranks as unknown as unknown[])[0] = 'x';
    }, /subsets\.ranks\[0\] must be an object/);
    rejects((input) => {
      obj(input.subsets.ranks[0])['benchmark'] = 'Other';
    }, /subsets\.ranks\[0\]\.benchmark is not a known subset benchmark/);
    rejects((input) => {
      obj(input.subsets.ranks[0])['method'] = 'other';
    }, /subsets\.ranks\[0\]\.method is not a known subset method/);
    rejects((input) => {
      obj(input.subsets.ranks[1])['benchmark'] = 'PC';
      obj(input.subsets.ranks[1])['method'] = 'insightsOnly';
    }, /subsets\.ranks entries must be unique/);
    rejects((input) => {
      obj(input.subsets.ranks[0])['mixed'] = 4;
    }, /subsets\.ranks\[0\]\.mixed must be a rank in 1\.\.3/);
  });

  it('validates cost, build-budget and cross-model tables', () => {
    rejects((input) => {
      obj(input)['cost'] = [];
    }, /cost must be an object/);
    rejects((input) => {
      obj(input.cost)['testTime'] = [];
    }, /cost\.testTime must be an object/);
    rejects((input) => {
      obj(input.cost.testTime)['multiplier'] = -1;
    }, /testTime\.multiplier must be non-negative/);
    rejects((input) => {
      obj(input.cost.testTime)['gainPp'] = -1;
    }, /testTime\.gainPp must be non-negative/);
    rejects((input) => {
      obj(input.cost)['buildRows'] = [];
    }, /cost\.buildRows must have 6 entries/);
    rejects((input) => {
      (input.cost.buildRows as unknown as unknown[])[0] = 'x';
    }, /cost\.buildRows\[0\] must be an object/);
    rejects((input) => {
      obj(input.cost.buildRows[0])['id'] = 'other';
    }, /cost\.buildRows\[0\]\.id must be noMemory/);
    rejects((input) => {
      obj(input.cost.buildRows[0])['multiplier'] = -1;
    }, /buildRows\[0\]\.multiplier must be non-negative/);
    rejects((input) => {
      obj(input.cost.buildRows[0])['avg'] = 101;
    }, /buildRows\[0\]\.avg must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.cost)['crossModel'] = [];
    }, /cost\.crossModel must be an object/);
    rejects((input) => {
      obj(input.cost.crossModel)['suites'] = [];
    }, /crossModel\.suites must have 3 entries/);
    rejects((input) => {
      (input.cost.crossModel.suites as unknown as string[])[0] = 'Other';
    }, /crossModel\.suites\[0\] must be Craft-seen/);
    rejects((input) => {
      obj(input.cost.crossModel)['rows'] = [];
    }, /crossModel rows must have 6 entries/);
    rejects((input) => {
      (input.cost.crossModel.rows as unknown as unknown[])[0] = 'x';
    }, /crossModel\[0\] must be an object/);
    rejects((input) => {
      obj(input.cost.crossModel.rows[0])['id'] = 'other';
    }, /crossModel\[0\]\.id must be noMemory/);
    rejects((input) => {
      obj(input.cost.crossModel.rows[0])['scores'] = [];
    }, /crossModel\[0\]\.scores must have 3 scores/);
    rejects((input) => {
      const scores = obj(input.cost.crossModel.rows[0])['scores'] as number[];
      scores[0] = 101;
    }, /crossModel\[0\]\.scores\[0\] must be a percentage in \[0, 100\]/);
    rejects((input) => {
      obj(input.cost.crossModel.rows[0])['avg'] = 101;
    }, /crossModel\[0\]\.avg must be a percentage in \[0, 100\]/);
  });

  it('validates demo episodes and refuses domain keywords', () => {
    rejects((input) => {
      obj(input)['demo'] = [];
    }, /demo must be an object/);
    rejects((input) => {
      obj(input.demo)['episodes'] = [];
    }, /demo\.episodes must be a non-empty array/);
    rejects((input) => {
      (input.demo.episodes as unknown as unknown[])[0] = 'x';
    }, /demo\.episodes\[0\] must be an object/);
    rejects((input) => {
      obj(input.demo.episodes[0])['id'] = '';
    }, /demo\.episodes\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      obj(input.demo.episodes[1])['id'] = 'e01';
    }, /demo episode ids must be unique/);
    rejects((input) => {
      obj(input.demo.episodes[0])['kind'] = 'other';
    }, /demo\.episodes\[0\]\.kind is not a known episode kind/);
    rejects((input) => {
      obj(input.demo.episodes[0])['detailMissing'] = 'yes';
    }, /demo\.episodes\[0\]\.detailMissing must be a boolean/);
    rejects((input) => {
      obj(input.demo.episodes[0])['evidenceCatches'] = 'yes';
    }, /demo\.episodes\[0\]\.evidenceCatches must be a boolean/);
    rejects((input) => {
      obj(input.demo.episodes[0])['withoutMemoryWorks'] = 'yes';
    }, /demo\.episodes\[0\]\.withoutMemoryWorks must be a boolean/);
    rejects((input) => {
      obj(input.demo.episodes[0])['blocked'] = 'yes';
    }, /demo\.episodes\[0\]\.blocked must be a boolean/);
    rejects((input) => {
      obj(input.demo.episodes[0])['linkDepth'] = 3;
    }, /demo\.episodes\[0\]\.linkDepth must be 0, 1 or 2/);
    rejects((input) => {
      obj(input.demo.episodes[0])['difficulty'] = 'medium';
    }, /demo\.episodes\[0\]\.difficulty is not a known difficulty/);
    rejects((input) => {
      (input.notes as unknown as string[])[0] = 'mentions nl2sql here';
    }, /fixture leaks domain word: nl2sql/);
  });
});

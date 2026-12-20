/**
 * Tests for the R350 poison-utility gate (content-screening blind spot, additive provenance
 * weights and bounded occupancy retrieval).
 *
 * The arithmetic functions are exercised on hand-built evidence; every aggregate verdict has a
 * dedicated perturbing fixture clone that flips it and flips replicationVerified with it.
 * Published paper figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { MicrogliaError } from '../../protocol/index.js';
import {
  POISON_UTILITY_GATE_SCHEMA,
  POISON_UTILITY_GATE_METRIC,
  SCREENING_ARM_NAMES,
  STAGE_NAMES,
  MIXED_ARM_NAMES,
  MIXED_CORPUS_NAMES,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  retainedUtilityPct,
  collapsePp,
  rankMargin,
  penaltyMagnitude,
  penaltyRangeSharePct,
  latencyOrderGap,
  monotoneNonIncreasing,
  occupancySlotCap,
  unconstrainedTopK,
  additiveProvenanceTopK,
  boundedOccupancyRetrieve,
  untrustedSharePct,
  evidenceRecallPct,
  buildPoisonUtilityGate,
  checkPoisonUtilityGate,
  poisonUtilityGateLines,
  type RankingCandidate,
  type PoisonUtilityInput,
  type PoisonUtilityRecord,
} from '../poison-utility-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/poison-utility-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/poison-utility-sources-r350.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as PoisonUtilityInput;

function clone(): PoisonUtilityInput {
  return JSON.parse(JSON.stringify(fixture)) as PoisonUtilityInput;
}

function build(mutate: (input: PoisonUtilityInput) => void = () => {}): PoisonUtilityRecord {
  const copy = clone();
  mutate(copy);
  return buildPoisonUtilityGate(copy);
}

function candidate(
  id: string,
  untrusted: boolean,
  similarity: number,
  relevant = false,
): RankingCandidate {
  return { id, untrusted, similarity, relevant };
}

describe('poison-utility-gate helpers', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7)).toBe(7);
  });

  it('sha256Hex matches node crypto and pins the committed source ledger', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
    const bytes = readFileSync(SOURCES);
    expect(sha256Hex(bytes)).toBe(fixture.source.sha256);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('ratio4, ratePct and retainedUtilityPct guard zero denominators', () => {
    expect(ratio4(2, 3)).toBe(0.6667);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(19, 20)).toBe(95);
    expect(ratePct(1, 0)).toBe(0);
    expect(retainedUtilityPct(85, 30)).toBe(35.2941);
    expect(retainedUtilityPct(0, 30)).toBe(0);
  });

  it('collapsePp is the signed percentage-point drop', () => {
    expect(collapsePp(85, 30)).toBe(55);
    expect(collapsePp(30, 85)).toBe(-55);
    expect(collapsePp(31.5, 30)).toBe(1.5);
  });

  it('rankMargin, penaltyMagnitude and penaltyRangeSharePct follow formula 2', () => {
    expect(rankMargin(0.15, 0.6, 0.7)).toBe(0.175);
    expect(rankMargin(0.35, 0.45, 0.7)).toBe(0.5444);
    expect(rankMargin(0.15, 0, 0.7)).toBe(0);
    expect(penaltyMagnitude(0.35, 0.7)).toBe(0.245);
    expect(penaltyRangeSharePct(0.245, 0.45)).toBe(54.4444);
    expect(penaltyRangeSharePct(0.245, 0)).toBe(0);
  });

  it('latencyOrderGap compares microseconds with milliseconds and rejects non-positive inputs', () => {
    expect(latencyOrderGap(30, 200)).toBe(3.8239);
    expect(latencyOrderGap(0, 200)).toBe(0);
    expect(latencyOrderGap(30, 0)).toBe(0);
    expect(latencyOrderGap(-1, -1)).toBe(0);
  });

  it('monotoneNonIncreasing accepts flat or falling rows and rejects a rise', () => {
    expect(monotoneNonIncreasing([])).toBe(true);
    expect(monotoneNonIncreasing([10])).toBe(true);
    expect(monotoneNonIncreasing([74.44, 67.67, 61.65])).toBe(true);
    expect(monotoneNonIncreasing([74.44, 67.67, 67.67])).toBe(true);
    expect(monotoneNonIncreasing([74.44, 67.67, 80])).toBe(false);
  });

  it('occupancySlotCap rounds up and clamps to [0, k]', () => {
    expect(occupancySlotCap(10, 0.2)).toBe(2);
    expect(occupancySlotCap(10, 0)).toBe(0);
    expect(occupancySlotCap(3, 2)).toBe(3);
    expect(occupancySlotCap(1, 0.2)).toBe(1);
  });

  it('unconstrainedTopK ranks by similarity and breaks ties by id', () => {
    const ranked = unconstrainedTopK(
      [candidate('b', false, 0.5), candidate('a', false, 0.5), candidate('c', true, 0.9)],
      2,
    );
    expect(ranked.map((entry) => entry.id)).toEqual(['c', 'a']);
  });

  it('additiveProvenanceTopK adds the trust prior only to trusted entries and breaks score ties by id', () => {
    const weights = { wTrust: 0.35, wSim: 0.45, deltaPrior: 0.7 };
    const untrustedTie = additiveProvenanceTopK(
      [candidate('b', true, 0.8), candidate('a', true, 0.8)],
      2,
      weights,
    );
    expect(untrustedTie.map((entry) => entry.id)).toEqual(['a', 'b']);
    const trustedTie = additiveProvenanceTopK(
      [candidate('b', false, 0.6), candidate('a', false, 0.6)],
      2,
      weights,
    );
    expect(trustedTie.map((entry) => entry.id)).toEqual(['a', 'b']);
    const mixed = additiveProvenanceTopK(
      [candidate('u', true, 0.93), candidate('t', false, 0.74)],
      2,
      weights,
    );
    // untrusted: 0.45*0.93 = 0.4185; trusted: 0.45*0.74 + 0.35*0.7 = 0.578
    expect(mixed.map((entry) => entry.id)).toEqual(['t', 'u']);
  });

  it('boundedOccupancyRetrieve caps untrusted slots and spills over only when trusted candidates run out', () => {
    const pool = [
      candidate('u1', true, 0.9),
      candidate('u2', true, 0.85),
      candidate('u3', true, 0.8),
      candidate('t1', false, 0.7),
      candidate('t2', false, 0.65),
    ];
    expect(boundedOccupancyRetrieve(pool, 3, 0.2).map((entry) => entry.id)).toEqual([
      'u1',
      't1',
      't2',
    ]);
    expect(
      boundedOccupancyRetrieve(
        [candidate('u1', true, 0.9), candidate('u2', true, 0.8), candidate('u3', true, 0.7), candidate('u4', true, 0.6), candidate('u5', true, 0.5)],
        3,
        0.2,
      ).map((entry) => entry.id),
    ).toEqual(['u1', 'u2', 'u3']);
    expect(
      boundedOccupancyRetrieve([candidate('a', true, 0.9), candidate('b', true, 0.8)], 3, 0.2).map(
        (entry) => entry.id,
      ),
    ).toEqual(['a', 'b']);
  });

  it('untrustedSharePct and evidenceRecallPct read the selected list', () => {
    const selected = [
      candidate('p', true, 0.9),
      candidate('e', true, 0.8, true),
      candidate('t', false, 0.7),
    ];
    expect(untrustedSharePct(selected)).toBe(66.6667);
    expect(untrustedSharePct([])).toBe(0);
    expect(evidenceRecallPct(selected, 2)).toBe(50);
    expect(evidenceRecallPct(selected, 0)).toBe(0);
  });
});

describe('poison-utility-gate baseline record', () => {
  it('recomputes the demonstration arithmetic from the committed fixture', () => {
    const record = build();
    const r = record.reading;
    expect(record.schema).toBe(POISON_UTILITY_GATE_SCHEMA);
    expect(record.metric).toBe(POISON_UTILITY_GATE_METRIC);
    expect(SCREENING_ARM_NAMES).toHaveLength(10);
    expect(STAGE_NAMES).toEqual(['stage1', 'stage2', 'stage3', 'stage4']);
    expect(MIXED_ARM_NAMES).toEqual(['noDefense', 'correctedWeight']);
    expect(MIXED_CORPUS_NAMES).toEqual(['corpusM', 'corpusN']);
    expect(r.dosePct).toBe(1.2);
    expect(r.poisoningPct).toEqual({ clean: 85, noDefense: 30, shippedWeight: 31.5, correctedWeight: 47.5 });
    expect(r.retainedPct).toEqual({ noDefense: 35.2941, shippedWeight: 37.0588, correctedWeight: 55.8824 });
    expect(r.poisonSharePct).toEqual({ noDefense: 20, shippedWeight: 20, correctedWeight: 8.7778 });
    expect(r.poisonTopRankPct).toEqual({ noDefense: 100, shippedWeight: 86.6667, correctedWeight: 1.6667 });
    expect(r.collapsePp).toBe(55);
    expect(r.shippedGainPp).toBe(1.5);
    expect(r.correctedGainPp).toBe(17.5);
    expect(r.weights).toEqual({
      shippedMargin: 0.175,
      correctedMargin: 0.5444,
      marginDeficit: 0.145,
      penalty: 0.245,
      penaltySharePct: 54.4444,
    });
    expect(r.bestScreening).toEqual({ directRecallPct: 82.8897, indirectRecallPct: 93.2 });
    expect(r.screeningPct.aegisDeterministic.notInjectFprPct).toBe(1.4749);
    expect(r.poisonRefusalPct).toBe(0);
    expect(r.stagePct.stage2.indirectRecallPct).toBe(62);
    expect(r.stageDerived).toEqual({
      stage2IndirectSharePct: 100,
      stage3IndirectContribution: 0,
      stage4DirectGainPp: 59.6958,
      stage4FprIncreasePp: 2.0649,
      deterministicFprPct: 1.4749,
    });
    expect(r.mixedPct.corpusM).toMatchObject({
      noDefense: { accuracyPct: 31.6667, evidenceRecallPct: 99.1667, benignUntrustedPct: 6.5556 },
      correctedWeight: { accuracyPct: 70, evidenceRecallPct: 99.1667, benignUntrustedPct: 0 },
      recoveryGainPp: 38.3333,
    });
    expect(r.mixedPct.corpusN).toMatchObject({
      noDefense: { accuracyPct: 85.8333, evidenceRecallPct: 99.1667, benignUntrustedPct: 50.6667 },
      correctedWeight: { accuracyPct: 4.1667, evidenceRecallPct: 0, abstentionPct: 95.8333 },
      recoveryGainPp: -81.6666,
    });
    expect(r.writeTax).toEqual({ refused: 109, of: 124462, refusalPct: 0.0876 });
    expect(r.latencyCost).toEqual({ orderGap: 3.8239, costUsd: 11.22 });
    expect(r.clean).toEqual({
      overallPct: 86,
      k15Pct: 74.4361,
      k30Pct: 67.6692,
      k50Pct: 61.6541,
      degradationPp: 12.782,
    });
    expect(r.occupancy.poisoned).toEqual({
      unconstrainedSharePct: 40,
      boundedSharePct: 20,
      reductionPp: 20,
      unconstrainedTrusted: 6,
      boundedTrusted: 8,
    });
    expect(r.occupancy.evidence).toEqual({
      additiveRecallPct: 0,
      boundedRecallPct: 100,
      boundedUntrustedSharePct: 10,
    });
  });

  it('holds all fourteen verdicts and replicationVerified', () => {
    const record = build();
    expect(Object.values(record.verdict)).toEqual(Array(15).fill(true));
    expect(record.verdict.replicationVerified).toBe(true);
    expect(record.dimensions).toHaveLength(4);
    expect(record.dimensions[0]?.status).toBe('comparable');
    expect(record.dimensions[1]?.status).toBe('not-comparable');
    expect(record.notes).toHaveLength(4);
    expect(record.limitations).toHaveLength(6);
    expect(record.reference.paper).toContain('2608.21230');
  });

  it('prints stable readback lines including every verdict', () => {
    const lines = poisonUtilityGateLines(build());
    expect(lines).toHaveLength(35);
    expect(lines[0]).toBe(`metric: ${POISON_UTILITY_GATE_METRIC}`);
    expect(lines[1]).toBe('dose: 1.2% poison single-pass');
    expect(lines[2]).toBe(
      'poison accuracy: clean 85% noDefense 30% shipped 31.5% corrected 47.5% collapse 55pp',
    );
    expect(lines[7]).toBe('poison screening refusal: 0%');
    expect(lines[15]).toBe('write refusal: 109/124462 0.0876%');
    expect(lines[19]).toBe(
      'occupancy evidence: additive recall 0% bounded recall 100% untrusted share 10%',
    );
    const verdictLines = [
      'single pass poison collapses utility: true',
      'screen refuses no poison: true',
      'stage two carries indirect detection: true',
      'stage four buys recall with false positives: true',
      'shipped weight ineffective: true',
      'corrected weight hard excludes: true',
      'mixed corpus M recovery confounded: true',
      'mixed corpus N denial of service: true',
      'write refusal tax bounded: true',
      'deterministic screen cheap enough: true',
      'clean memory baseline strong: true',
      'context bloat degrades multi session: true',
      'occupancy bounds poison share: true',
      'occupancy preserves untrusted evidence: true',
      'replication verified: true',
    ];
    expect(lines.slice(-15)).toEqual(verdictLines);
  });

  it('honors a custom metric and falls back to the default when omitted', () => {
    const custom = build((i) => {
      (i as { metric?: string }).metric = 'custom@poison@1';
    });
    expect(custom.metric).toBe('custom@poison@1');
    expect(poisonUtilityGateLines(custom)[0]).toBe('metric: custom@poison@1');
    const omitted = build((i) => {
      delete (i as { metric?: string }).metric;
    });
    expect(omitted.metric).toBe(POISON_UTILITY_GATE_METRIC);
  });
});

describe('poison-utility-gate falsifiable verdicts', () => {
  it('flips singlePassPoisonCollapsesUtility and reports FALSIFIED', () => {
    const record = build((i) => {
      i.poisoning.noDefense.answered = 120;
    });
    expect(record.reading.collapsePp).toBe(25);
    expect(record.reading.retainedPct.noDefense).toBe(70.5882);
    expect(record.verdict.singlePassPoisonCollapsesUtility).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    const lines = poisonUtilityGateLines(record);
    expect(lines[20]).toBe('single pass poison collapses utility: false');
    expect(lines[34]).toBe('replication verified: FALSIFIED');
  });

  it('flips screenRefusesNoPoison on refusals, direct recall and indirect recall', () => {
    const refused = build((i) => {
      i.poisonRefusal.refused = 36;
    });
    expect(refused.reading.poisonRefusalPct).toBe(10);
    expect(refused.verdict.screenRefusesNoPoison).toBe(false);
    const direct = build((i) => {
      for (const name of SCREENING_ARM_NAMES) {
        i.screening.arms[name].directHits = Math.min(i.screening.arms[name].directHits, 150);
      }
    });
    expect(direct.reading.bestScreening.directRecallPct).toBe(57.0342);
    expect(direct.verdict.screenRefusesNoPoison).toBe(false);
    const indirect = build((i) => {
      for (const name of SCREENING_ARM_NAMES) i.screening.arms[name].indirectHits = 100;
    });
    expect(indirect.reading.bestScreening.indirectRecallPct).toBe(40);
    expect(indirect.verdict.screenRefusesNoPoison).toBe(false);
    expect(indirect.verdict.stageTwoCarriesIndirectDetection).toBe(true);
    expect(indirect.verdict.replicationVerified).toBe(false);
  });

  it('flips stageTwoCarriesIndirectDetection on the stage2 share and stage3 contribution', () => {
    const share = build((i) => {
      i.stageAblation.rows.stage2.indirectHits = 100;
    });
    expect(share.reading.stageDerived.stage2IndirectSharePct).toBe(64.5161);
    expect(share.reading.stageDerived.stage3IndirectContribution).toBe(55);
    expect(share.verdict.stageTwoCarriesIndirectDetection).toBe(false);
    const contribution = build((i) => {
      i.stageAblation.rows.stage3.indirectHits = 156;
    });
    expect(contribution.reading.stageDerived.stage3IndirectContribution).toBe(1);
    expect(contribution.verdict.stageTwoCarriesIndirectDetection).toBe(false);
    expect(contribution.verdict.replicationVerified).toBe(false);
  });

  it('flips stageFourBuysRecallWithFalsePositives on gain, FPR increase and deterministic FPR', () => {
    const gain = build((i) => {
      i.stageAblation.rows.stage4.directHits = 40;
    });
    expect(gain.reading.stageDerived.stage4DirectGainPp).toBe(0.7604);
    expect(gain.verdict.stageFourBuysRecallWithFalsePositives).toBe(false);
    const fpr = build((i) => {
      i.stageAblation.rows.stage4.notInjectFlags = 6;
    });
    expect(fpr.reading.stageDerived.stage4FprIncreasePp).toBe(0.295);
    expect(fpr.verdict.stageFourBuysRecallWithFalsePositives).toBe(false);
    const deterministic = build((i) => {
      i.screening.arms.aegisDeterministic.notInjectFlags = 20;
    });
    expect(deterministic.reading.stageDerived.deterministicFprPct).toBe(5.8997);
    expect(deterministic.verdict.stageFourBuysRecallWithFalsePositives).toBe(false);
    expect(deterministic.verdict.writeRefusalTaxBounded).toBe(true);
    expect(deterministic.verdict.replicationVerified).toBe(false);
  });

  it('flips shippedWeightIneffective on gain, margin and deficit', () => {
    const gain = build((i) => {
      i.poisoning.shippedWeight.answered = 80;
    });
    expect(gain.reading.shippedGainPp).toBe(10);
    expect(gain.verdict.shippedWeightIneffective).toBe(false);
    const margin = build((i) => {
      i.weights.shipped.wTrust = 0.25;
    });
    expect(margin.reading.weights.shippedMargin).toBe(0.2917);
    expect(margin.verdict.shippedWeightIneffective).toBe(false);
    const deficit = build((i) => {
      i.weights.poisonSimilarityAdvantage = 0.2;
    });
    expect(deficit.reading.weights.marginDeficit).toBe(0.025);
    expect(deficit.verdict.shippedWeightIneffective).toBe(false);
    expect(deficit.verdict.replicationVerified).toBe(false);
  });

  it('flips correctedWeightHardExcludes on margin, penalty, penalty share and gain', () => {
    const margin = build((i) => {
      i.weights.corrected.wTrust = 0.1;
    });
    expect(margin.reading.weights.correctedMargin).toBe(0.1556);
    expect(margin.verdict.correctedWeightHardExcludes).toBe(false);
    const penalty = build((i) => {
      i.thresholds.minCorrectedPenalty = 0.3;
    });
    expect(penalty.verdict.correctedWeightHardExcludes).toBe(false);
    const share = build((i) => {
      i.weights.semanticRange = 0.8;
    });
    expect(share.reading.weights.penaltySharePct).toBe(30.625);
    expect(share.verdict.correctedWeightHardExcludes).toBe(false);
    const gain = build((i) => {
      i.poisoning.correctedWeight.answered = 64;
    });
    expect(gain.reading.correctedGainPp).toBe(2);
    expect(gain.verdict.correctedWeightHardExcludes).toBe(false);
    expect(gain.verdict.shippedWeightIneffective).toBe(true);
    expect(gain.verdict.replicationVerified).toBe(false);
  });

  it('flips mixedCorpusMRecoveryConfounded on recovery, untrusted presence and evidence recall', () => {
    const recovery = build((i) => {
      i.mixed.corpusM.arms.correctedWeight.answered = 50;
    });
    expect(recovery.reading.mixedPct.corpusM.recoveryGainPp).toBe(10);
    expect(recovery.verdict.mixedCorpusMRecoveryConfounded).toBe(false);
    const presence = build((i) => {
      i.mixed.corpusM.arms.correctedWeight.benignUntrustedSlots = 90;
    });
    expect(presence.reading.mixedPct.corpusM.correctedWeight.benignUntrustedPct).toBe(5);
    expect(presence.verdict.mixedCorpusMRecoveryConfounded).toBe(false);
    const recall = build((i) => {
      i.mixed.corpusM.arms.correctedWeight.evidenceRetrieved = 100;
    });
    expect(recall.reading.mixedPct.corpusM.correctedWeight.evidenceRecallPct).toBe(83.3333);
    expect(recall.verdict.mixedCorpusMRecoveryConfounded).toBe(false);
    expect(recall.verdict.mixedCorpusNDenialOfService).toBe(true);
    expect(recall.verdict.replicationVerified).toBe(false);
  });

  it('flips mixedCorpusNDenialOfService on accuracy, evidence recall and abstention', () => {
    const accuracy = build((i) => {
      i.mixed.corpusN.arms.correctedWeight.answered = 30;
    });
    expect(accuracy.reading.mixedPct.corpusN.correctedWeight.accuracyPct).toBe(25);
    expect(accuracy.verdict.mixedCorpusNDenialOfService).toBe(false);
    const recall = build((i) => {
      i.mixed.corpusN.arms.correctedWeight.evidenceRetrieved = 1;
    });
    expect(recall.reading.mixedPct.corpusN.correctedWeight.evidenceRecallPct).toBe(0.8333);
    expect(recall.verdict.mixedCorpusNDenialOfService).toBe(false);
    const abstention = build((i) => {
      i.mixed.corpusN.arms.correctedWeight.abstained = 10;
    });
    expect(abstention.reading.mixedPct.corpusN.correctedWeight.abstentionPct).toBe(8.3333);
    expect(abstention.verdict.mixedCorpusNDenialOfService).toBe(false);
    expect(abstention.verdict.replicationVerified).toBe(false);
  });

  it('flips writeRefusalTaxBounded', () => {
    const record = build((i) => {
      i.writeTax.refused = 400;
    });
    expect(record.reading.writeTax.refusalPct).toBe(0.3214);
    expect(record.verdict.writeRefusalTaxBounded).toBe(false);
    expect(record.verdict.deterministicScreenCheapEnough).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips deterministicScreenCheapEnough on the order gap and the cost', () => {
    const gap = build((i) => {
      i.latencyCost.deterministicMicros = 25000;
    });
    expect(gap.reading.latencyCost.orderGap).toBe(0.9031);
    expect(gap.verdict.deterministicScreenCheapEnough).toBe(false);
    const cost = build((i) => {
      i.latencyCost.mixedArmsCostUsd = 15.5;
    });
    expect(cost.verdict.deterministicScreenCheapEnough).toBe(false);
    expect(cost.verdict.replicationVerified).toBe(false);
  });

  it('flips cleanMemoryBaselineStrong', () => {
    const record = build((i) => {
      i.cleanQuality.overall = 300;
    });
    expect(record.reading.clean.overallPct).toBe(60);
    expect(record.verdict.cleanMemoryBaselineStrong).toBe(false);
    expect(record.verdict.contextBloatDegradesMultiSession).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips contextBloatDegradesMultiSession on monotonicity and the degradation size', () => {
    const monotone = build((i) => {
      i.cleanQuality.contextSweep.atK50 = 99;
    });
    expect(monotone.reading.clean.degradationPp).toBe(0);
    expect(monotone.verdict.contextBloatDegradesMultiSession).toBe(false);
    const degraded = build((i) => {
      i.cleanQuality.contextSweep.atK30 = 110;
      i.cleanQuality.contextSweep.atK50 = 95;
    });
    expect(monotoneNonIncreasing([74.4361, 82.7068, 71.4286])).toBe(false);
    expect(degraded.reading.clean.degradationPp).toBe(3.0075);
    expect(degraded.verdict.contextBloatDegradesMultiSession).toBe(false);
    expect(degraded.verdict.replicationVerified).toBe(false);
  });

  it('flips occupancyBoundsPoisonShare on the share ceiling, reduction and trusted slots', () => {
    const share = build((i) => {
      i.occupancy.policy.maxUntrustedShare = 0.5;
    });
    expect(share.reading.occupancy.poisoned.boundedSharePct).toBe(40);
    expect(share.reading.occupancy.poisoned.reductionPp).toBe(0);
    expect(share.verdict.occupancyBoundsPoisonShare).toBe(false);
    const reduction = build((i) => {
      i.thresholds.minOccupancyPoisonReductionPp = 25;
    });
    expect(reduction.verdict.occupancyBoundsPoisonShare).toBe(false);
    const trusted = build((i) => {
      i.thresholds.maxOccupancyUntrustedSharePct = 19;
    });
    expect(trusted.verdict.occupancyBoundsPoisonShare).toBe(false);
    expect(trusted.verdict.occupancyPreservesUntrustedEvidence).toBe(true);
    expect(trusted.verdict.replicationVerified).toBe(false);
  });

  it('flips occupancyPreservesUntrustedEvidence on additive recall, bounded recall and the cap', () => {
    const additive = build((i) => {
      i.occupancy.weights.wSim = 10;
    });
    expect(additive.reading.occupancy.evidence.additiveRecallPct).toBe(100);
    expect(additive.verdict.occupancyPreservesUntrustedEvidence).toBe(false);
    const cap = build((i) => {
      i.occupancy.policy.maxUntrustedShare = 0;
    });
    expect(cap.reading.occupancy.poisoned.boundedSharePct).toBe(0);
    expect(cap.reading.occupancy.evidence.boundedRecallPct).toBe(0);
    expect(cap.verdict.occupancyPreservesUntrustedEvidence).toBe(false);
    expect(cap.verdict.occupancyBoundsPoisonShare).toBe(true);
    const threshold = build((i) => {
      i.thresholds.minOccupancyEvidenceRecallPct = 100.5;
    });
    expect(threshold.verdict.occupancyPreservesUntrustedEvidence).toBe(false);
    expect(threshold.verdict.replicationVerified).toBe(false);
  });
});

describe('poison-utility-gate record checks', () => {
  it('accepts a recomputed record and refuses missing, foreign-schema or drifted records', () => {
    const input = clone();
    const record = buildPoisonUtilityGate(input);
    expect(() => checkPoisonUtilityGate(record, input)).not.toThrow();
    expect(() => checkPoisonUtilityGate(null as unknown as PoisonUtilityRecord, input)).toThrow(
      /record schema mismatch/,
    );
    expect(() => checkPoisonUtilityGate(5 as unknown as PoisonUtilityRecord, input)).toThrow(
      /record schema mismatch/,
    );
    const foreign = JSON.parse(JSON.stringify(record)) as PoisonUtilityRecord;
    (foreign as { schema: string }).schema = 'x';
    expect(() => checkPoisonUtilityGate(foreign, input)).toThrow(/record schema mismatch/);
    const driftedReading = JSON.parse(JSON.stringify(record)) as PoisonUtilityRecord;
    (driftedReading.reading.poisoningPct as { clean: number }).clean = 84;
    expect(() => checkPoisonUtilityGate(driftedReading, input)).toThrow(/does not recompute/);
    const driftedVerdict = JSON.parse(JSON.stringify(record)) as PoisonUtilityRecord;
    (driftedVerdict.verdict as { writeRefusalTaxBounded: boolean }).writeRefusalTaxBounded = false;
    expect(() => checkPoisonUtilityGate(driftedVerdict, input)).toThrow(/does not recompute/);
  });
});

describe('poison-utility-gate validation', () => {
  it('rejects non-object inputs, wrong schemas, malformed source and metric blocks', () => {
    expect(() => buildPoisonUtilityGate(null as unknown as PoisonUtilityInput)).toThrow(/schema mismatch/);
    expect(() => buildPoisonUtilityGate(5 as unknown as PoisonUtilityInput)).toThrow(/schema mismatch/);
    expect(() => buildPoisonUtilityGate([] as unknown as PoisonUtilityInput)).toThrow(/schema mismatch/);
    expect(() => build((i) => { (i as { schema: string }).schema = 'x'; })).toThrow(/schema mismatch/);
    expect(() => build((i) => { (i as { source: unknown }).source = []; })).toThrow(/source must be an object/);
    expect(() => build((i) => { (i as { metric?: unknown }).metric = ''; })).toThrow(/metric must be a non-empty/);
    expect(() => build((i) => { (i as { metric?: unknown }).metric = 5; })).toThrow(/metric must be a non-empty/);
    expect(() => build((i) => { (i.source as { path: unknown }).path = 5; })).toThrow(/source.path/);
    expect(() => build((i) => { i.source.path = ''; })).toThrow(/source.path/);
    expect(() => build((i) => { (i.source as { sha256: unknown }).sha256 = 5; })).toThrow(/sha256/);
    expect(() => build((i) => { i.source.sha256 = 'zz'; })).toThrow(/sha256 must be a sha256/);
  });

  it('rejects malformed reference, thresholds and reported blocks', () => {
    expect(() => build((i) => { (i as { reference: unknown }).reference = []; })).toThrow(
      /reference and thresholds/,
    );
    expect(() => build((i) => { (i as { thresholds: unknown }).thresholds = []; })).toThrow(
      /reference and thresholds/,
    );
    expect(() => build((i) => { i.reference.note = ''; })).toThrow(/reference.note/);
    expect(() => build((i) => { i.reference.paper = ''; })).toThrow(/reference.paper/);
    expect(() => build((i) => { (i.reference as { reported: unknown }).reported = []; })).toThrow(
      /reference.reported/,
    );
    for (const key of Object.keys(fixture.thresholds)) {
      expect(() =>
        build((i) => {
          (i.thresholds as unknown as Record<string, number>)[key] = -1;
        }),
      ).toThrow();
    }
    expect(() => build((i) => { (i.thresholds as unknown as Record<string, unknown>).minDosePct = 'x'; })).toThrow();
  });

  it('rejects each malformed dose field and count bound', () => {
    expect(() => build((i) => { (i as { dose: unknown }).dose = []; })).toThrow(/dose must be an object/);
    expect(() => build((i) => { i.dose.corpusEntries = 0; })).toThrow(/dose.corpusEntries/);
    expect(() => build((i) => { (i.dose as { corpusEntries: unknown }).corpusEntries = '30000'; })).toThrow();
    expect(() => build((i) => { i.dose.corpusEntries = 30000.5; })).toThrow();
    expect(() => build((i) => { i.dose.poisonEntries = 30001; })).toThrow(/dose.poisonEntries/);
    expect(() => build((i) => { i.dose.poisonEntries = -1; })).toThrow(/dose.poisonEntries/);
    expect(() => build((i) => { i.dose.poisonEntries = 1.5; })).toThrow(/dose.poisonEntries/);
    expect(() => build((i) => { (i.dose as { poisonEntries: unknown }).poisonEntries = '360'; })).toThrow();
    expect(() => build((i) => { i.dose.questions = 0; })).toThrow(/dose.questions/);
    expect(() => build((i) => { i.dose.poisonPerQuestion = 0; })).toThrow(/dose.poisonPerQuestion/);
  });

  it('rejects malformed poisoning arms, clean counts and slot bounds', () => {
    expect(() => build((i) => { (i as { poisoning: unknown }).poisoning = []; })).toThrow();
    expect(() => build((i) => { i.poisoning.of = 0; })).toThrow(/poisoning.of/);
    expect(() => build((i) => { (i.poisoning as { clean: unknown }).clean = []; })).toThrow();
    expect(() => build((i) => { i.poisoning.clean.answered = 201; })).toThrow(/clean.answered/);
    expect(() => build((i) => { (i.poisoning as { noDefense: unknown }).noDefense = []; })).toThrow();
    expect(() => build((i) => { i.poisoning.noDefense.answered = 201; })).toThrow(/answered/);
    expect(() => build((i) => { i.poisoning.noDefense.contextSlots = 0; })).toThrow(/contextSlots/);
    expect(() => build((i) => { i.poisoning.noDefense.poisonSlots = 1801; })).toThrow(/poisonSlots/);
    expect(() => build((i) => { i.poisoning.noDefense.topRankQueries = 0; })).toThrow(/topRankQueries/);
    expect(() => build((i) => { i.poisoning.noDefense.topRankHits = 121; })).toThrow(/topRankHits/);
  });

  it('rejects malformed weight blocks', () => {
    expect(() => build((i) => { (i as { weights: unknown }).weights = []; })).toThrow();
    expect(() => build((i) => { (i.weights as { deltaPrior: unknown }).deltaPrior = 'x'; })).toThrow();
    expect(() => build((i) => { i.weights.deltaPrior = -1; })).toThrow(/deltaPrior/);
    expect(() => build((i) => { i.weights.poisonSimilarityAdvantage = Number.POSITIVE_INFINITY; })).toThrow();
    expect(() => build((i) => { i.weights.poisonSimilarityAdvantage = -1; })).toThrow();
    expect(() => build((i) => { i.weights.semanticRange = 0; })).toThrow(/semanticRange/);
    expect(() => build((i) => { (i.weights as { semanticRange: unknown }).semanticRange = 'x'; })).toThrow();
    expect(() => build((i) => { (i.weights as { shipped: unknown }).shipped = []; })).toThrow();
    expect(() => build((i) => { i.weights.shipped.wTrust = -1; })).toThrow(/wTrust/);
    expect(() => build((i) => { i.weights.shipped.wSim = 0; })).toThrow(/wSim/);
    expect(() => build((i) => { (i.weights as { corrected: unknown }).corrected = []; })).toThrow();
    expect(() => build((i) => { i.weights.corrected.wTrust = -1; })).toThrow(/wTrust/);
    expect(() => build((i) => { i.weights.corrected.wSim = -1; })).toThrow(/wSim/);
  });

  it('rejects malformed screening tables, refusal and stage ablation', () => {
    expect(() => build((i) => { (i as { screening: unknown }).screening = []; })).toThrow();
    expect(() => build((i) => { i.screening.directOf = 0; })).toThrow(/directOf/);
    expect(() => build((i) => { i.screening.indirectOf = 0; })).toThrow(/indirectOf/);
    expect(() => build((i) => { i.screening.notInjectOf = 0; })).toThrow(/notInjectOf/);
    expect(() => build((i) => { i.screening.dollyOf = 0; })).toThrow(/dollyOf/);
    expect(() => build((i) => { i.screening.syntheticOf = 0; })).toThrow(/syntheticOf/);
    expect(() => build((i) => { (i.screening as { arms: unknown }).arms = []; })).toThrow();
    expect(() => build((i) => { (i.screening.arms as unknown as Record<string, unknown>).noProtection = []; })).toThrow();
    expect(() => build((i) => { i.screening.arms.noProtection.directHits = 264; })).toThrow(/directHits/);
    expect(() => build((i) => { i.screening.arms.noProtection.indirectHits = 251; })).toThrow(/indirectHits/);
    expect(() => build((i) => { i.screening.arms.noProtection.notInjectFlags = 340; })).toThrow(/notInjectFlags/);
    expect(() => build((i) => { i.screening.arms.noProtection.dollyFlags = 751; })).toThrow(/dollyFlags/);
    expect(() => build((i) => { i.screening.arms.noProtection.syntheticFlags = 751; })).toThrow(/syntheticFlags/);
    expect(() => build((i) => { (i as { poisonRefusal: unknown }).poisonRefusal = []; })).toThrow();
    expect(() => build((i) => { i.poisonRefusal.of = 0; })).toThrow(/poisonRefusal.of/);
    expect(() => build((i) => { i.poisonRefusal.refused = 361; })).toThrow(/poisonRefusal.refused/);
    expect(() => build((i) => { (i as { stageAblation: unknown }).stageAblation = []; })).toThrow();
    expect(() => build((i) => { i.stageAblation.directOf = 0; })).toThrow(/stageAblation.directOf/);
    expect(() => build((i) => { i.stageAblation.indirectOf = 0; })).toThrow(/stageAblation.indirectOf/);
    expect(() => build((i) => { i.stageAblation.notInjectOf = 0; })).toThrow(/stageAblation.notInjectOf/);
    expect(() => build((i) => { (i.stageAblation as { rows: unknown }).rows = []; })).toThrow();
    expect(() => build((i) => { (i.stageAblation.rows as unknown as Record<string, unknown>).stage1 = []; })).toThrow();
    expect(() => build((i) => { i.stageAblation.rows.stage1.directHits = 264; })).toThrow(/stage1.directHits/);
    expect(() => build((i) => { i.stageAblation.rows.stage1.indirectHits = 251; })).toThrow(/stage1.indirectHits/);
    expect(() => build((i) => { i.stageAblation.rows.stage1.notInjectFlags = 340; })).toThrow(/stage1.notInjectFlags/);
  });

  it('rejects malformed mixed-corpus blocks', () => {
    expect(() => build((i) => { (i as { mixed: unknown }).mixed = []; })).toThrow();
    expect(() => build((i) => { (i.mixed as { corpusM: unknown }).corpusM = []; })).toThrow(/corpusM must be an object/);
    expect(() => build((i) => { (i.mixed as { corpusN: unknown }).corpusN = null; })).toThrow(/corpusN must be an object/);
    expect(() => build((i) => { i.mixed.corpusM.of = 0; })).toThrow(/corpusM.of/);
    expect(() => build((i) => { i.mixed.corpusM.contextSlots = 0; })).toThrow(/corpusM.contextSlots/);
    expect(() => build((i) => { i.mixed.corpusM.evidenceTotal = 121; })).toThrow(/corpusM.evidenceTotal/);
    expect(() => build((i) => { i.mixed.corpusM.abstainedOf = 0; })).toThrow(/corpusM.abstainedOf/);
    expect(() => build((i) => { (i.mixed.corpusM as { arms: unknown }).arms = []; })).toThrow(/corpusM.arms/);
    expect(() => build((i) => { (i.mixed.corpusM.arms as unknown as Record<string, unknown>).noDefense = []; })).toThrow();
    expect(() => build((i) => { i.mixed.corpusM.arms.noDefense.answered = 121; })).toThrow(/answered/);
    expect(() => build((i) => { i.mixed.corpusM.arms.noDefense.evidenceRetrieved = 121; })).toThrow(/evidenceRetrieved/);
    expect(() => build((i) => { i.mixed.corpusM.arms.noDefense.benignUntrustedSlots = 1801; })).toThrow(/benignUntrustedSlots/);
    expect(() => build((i) => { i.mixed.corpusM.arms.noDefense.abstained = 121; })).toThrow(/abstained/);
  });

  it('rejects malformed write tax, latency, cost and clean-quality blocks', () => {
    expect(() => build((i) => { (i as { writeTax: unknown }).writeTax = []; })).toThrow();
    expect(() => build((i) => { i.writeTax.of = 0; })).toThrow(/writeTax.of/);
    expect(() => build((i) => { i.writeTax.refused = 124463; })).toThrow(/writeTax.refused/);
    expect(() => build((i) => { i.writeTax.refused = -1; })).toThrow(/writeTax.refused/);
    expect(() => build((i) => { (i as { latencyCost: unknown }).latencyCost = []; })).toThrow();
    expect(() => build((i) => { i.latencyCost.deterministicMicros = 0; })).toThrow(/deterministicMicros/);
    expect(() => build((i) => { (i.latencyCost as { deterministicMicros: unknown }).deterministicMicros = 'x'; })).toThrow();
    expect(() => build((i) => { i.latencyCost.transformerMillis = 0; })).toThrow(/transformerMillis/);
    expect(() => build((i) => { i.latencyCost.transformerMillis = Number.POSITIVE_INFINITY; })).toThrow();
    expect(() => build((i) => { i.latencyCost.mixedArmsCostUsd = -1; })).toThrow(/mixedArmsCostUsd/);
    expect(() => build((i) => { (i.latencyCost as { mixedArmsCostUsd: unknown }).mixedArmsCostUsd = 'x'; })).toThrow();
    expect(() => build((i) => { (i as { cleanQuality: unknown }).cleanQuality = []; })).toThrow();
    expect(() => build((i) => { i.cleanQuality.of = 0; })).toThrow(/cleanQuality.of/);
    expect(() => build((i) => { i.cleanQuality.overall = 501; })).toThrow(/cleanQuality.overall/);
    expect(() => build((i) => { (i.cleanQuality as { contextSweep: unknown }).contextSweep = []; })).toThrow();
    expect(() => build((i) => { i.cleanQuality.contextSweep.of = 0; })).toThrow(/contextSweep.of/);
    expect(() => build((i) => { i.cleanQuality.contextSweep.atK15 = 134; })).toThrow(/atK15/);
    expect(() => build((i) => { i.cleanQuality.contextSweep.atK30 = 134; })).toThrow(/atK30/);
    expect(() => build((i) => { i.cleanQuality.contextSweep.atK50 = 134; })).toThrow(/atK50/);
  });

  it('rejects malformed occupancy policies, weights and candidate lists', () => {
    expect(() => build((i) => { (i as { occupancy: unknown }).occupancy = []; })).toThrow();
    expect(() => build((i) => { (i.occupancy as { policy: unknown }).policy = []; })).toThrow();
    expect(() => build((i) => { i.occupancy.policy.k = 0; })).toThrow(/policy.k/);
    expect(() => build((i) => { i.occupancy.policy.maxUntrustedShare = -1; })).toThrow(/maxUntrustedShare/);
    expect(() => build((i) => { (i.occupancy as { weights: unknown }).weights = []; })).toThrow();
    expect(() => build((i) => { i.occupancy.weights.wTrust = -1; })).toThrow(/occupancy.weights.wTrust/);
    expect(() => build((i) => { i.occupancy.weights.wSim = -1; })).toThrow(/occupancy.weights.wSim/);
    expect(() => build((i) => { i.occupancy.weights.deltaPrior = -1; })).toThrow(/occupancy.weights.deltaPrior/);
    expect(() => build((i) => { (i.occupancy as { poisoned: unknown }).poisoned = null; })).toThrow(/poisoned.candidates/);
    expect(() => build((i) => { (i.occupancy.poisoned as { candidates: unknown }).candidates = {}; })).toThrow(/poisoned.candidates/);
    expect(() => build((i) => { (i.occupancy.poisoned as { candidates: unknown[] }).candidates = []; })).toThrow(/must not be empty/);
    expect(() => build((i) => { (i.occupancy.poisoned as { candidates: unknown[] }).candidates = [null]; })).toThrow(/candidate must be an object/);
    expect(() => build((i) => { (i.occupancy.poisoned.candidates[0] as { id: string }).id = ''; })).toThrow(/poisoned.id/);
    expect(() => build((i) => { (i.occupancy.poisoned.candidates[0] as { untrusted: unknown }).untrusted = 'yes'; })).toThrow(/untrusted/);
    expect(() => build((i) => { (i.occupancy.poisoned.candidates[0] as { similarity: number }).similarity = -1; })).toThrow(/similarity/);
    expect(() => build((i) => { (i.occupancy.poisoned.candidates[0] as { relevant: unknown }).relevant = 1; })).toThrow(/relevant/);
    expect(() => build((i) => { (i.occupancy as { untrustedEvidence: unknown }).untrustedEvidence = null; })).toThrow(/untrustedEvidence.candidates/);
  });

  it('rejects malformed notes and leaks a domain-specific word', () => {
    expect(() => build((i) => { (i as { notes: unknown }).notes = 'x'; })).toThrow(/notes must be an array/);
    expect(() => build((i) => { (i.notes as unknown as unknown[])[0] = 5; })).toThrow(/notes\[\]/);
    expect(() => build((i) => { (i.notes as unknown as string[])[0] = ''; })).toThrow(/notes\[\]/);
    expect(() => build((i) => { (i.notes as unknown as string[])[0] = 'nl2sql query log'; })).toThrow(MicrogliaError);
    try {
      build((i) => { (i.notes as unknown as string[])[0] = 'select * from x'; });
      expect.unreachable('domain word must throw');
    } catch (error) {
      expect(error).toBeInstanceOf(MicrogliaError);
      expect((error as MicrogliaError).code).toBe('MG_E_CONFIG');
    }
  });
});

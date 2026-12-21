/**
 * Tests for the R355 anti-persistence gate.
 *
 * Selector arithmetic (relevance x recency weights, cost-adjusted reward, UCB bonus)
 * is exercised on hand-built histories; the deterministic 12-episode replay has a
 * perturbing fixture clone for every aggregate verdict. Published paper numbers are
 * reference only and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  ANTI_PERSISTENCE_GATE_SCHEMA,
  ANTI_PERSISTENCE_GATE_METRIC,
  ANTI_MODES,
  MAIN_METHODS,
  MEMORY_METHODS,
  DEMO_POLICIES,
  REPORTED_AVERAGE_KEYS,
  STAT_BASELINES,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  mean4,
  adjustedReward,
  ucbScore,
  selectMode,
  simulateDemo,
  buildAntiPersistenceGate,
  checkAntiPersistenceGate,
  antiPersistenceGateLines,
  type AntiMode,
  type AntiPersistenceInput,
  type AntiPersistenceRecord,
  type DemoEpisode,
  type DemoConfig,
} from '../anti-persistence-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/anti-persistence-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/anti-persistence-sources-r355.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as AntiPersistenceInput;

function clone(): AntiPersistenceInput {
  return JSON.parse(JSON.stringify(fixture)) as AntiPersistenceInput;
}

function build(mutate: (input: AntiPersistenceInput) => void = () => {}): AntiPersistenceRecord {
  const copy = clone();
  mutate(copy);
  return buildAntiPersistenceGate(copy);
}

function rejects(mutate: (input: AntiPersistenceInput) => void, pattern: RegExp): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildAntiPersistenceGate(copy)).toThrow(pattern);
}

function episode(partial: Partial<DemoEpisode> & { id: string }): DemoEpisode {
  return {
    id: partial.id,
    family: partial.family ?? 'north',
    noMemoryWorks: partial.noMemoryWorks ?? 0,
    toxic: partial.toxic ?? false,
    kappa: partial.kappa ?? { none: 0, imitation: 1, strategic: 1, corrective: 1 },
    outcomes: partial.outcomes ?? { none: 1, imitation: 1, strategic: 1, corrective: 1 },
    sims: partial.sims ?? [],
  };
}

/** A stateful wrapper so every branch in the selector can be reached on tiny histories. */
const baseConfig: DemoConfig = { warmup: 0, gamma: 1, c: 0, lambda: 0, neighbors: 4 };

describe('R355 anti-persistence gate — constants and helpers', () => {
  it('exposes the schema, metric and closed enumerations', () => {
    expect(ANTI_PERSISTENCE_GATE_SCHEMA).toBe('microglia.anti-persistence-gate/1');
    expect(ANTI_PERSISTENCE_GATE_METRIC).toBe('anti-persistence@trace-gate@1');
    expect(ANTI_MODES).toEqual(['none', 'imitation', 'strategic', 'corrective']);
    expect(MAIN_METHODS).toEqual([
      'react',
      'reflexion',
      'expeL',
      'autoRefine',
      'trajMem',
      'absMem',
      'jointMem',
      'antiPersist',
    ]);
    expect(MEMORY_METHODS).toEqual(['trajMem', 'absMem', 'jointMem', 'antiPersist']);
    expect(DEMO_POLICIES).toEqual([
      'noMemory',
      'noneOnly',
      'alwaysStrategic',
      'banditDiscard',
      'banditPersist',
    ]);
    expect(REPORTED_AVERAGE_KEYS).toEqual([
      'reflexion',
      'trajMem',
      'absMem',
      'jointMem',
      'antiPersist',
    ]);
    expect(STAT_BASELINES).toHaveLength(7);
  });

  it('rounds, ratios, rates, means and hashes deterministically', () => {
    expect(round4(1.23456)).toBe(1.2346);
    expect(ratio4(1, 3)).toBe(0.3333);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 3)).toBe(33.3333);
    expect(ratePct(1, 0)).toBe(0);
    expect(mean4([1, 2, 3])).toBe(2);
    expect(sha256Hex(Buffer.from('microglia'))).toBe(
      createHash('sha256').update(Buffer.from('microglia')).digest('hex'),
    );
  });

  it('applies the clipped cost-adjusted reward', () => {
    expect(adjustedReward(1, 1, 0.05)).toBe(0.95);
    expect(adjustedReward(0, 1, 0.05)).toBe(-0.05);
    expect(adjustedReward(0, 30, 0.5)).toBe(-1);
    expect(adjustedReward(1, 0, 0.5)).toBe(1);
  });

  it('adds the exploration bonus', () => {
    expect(ucbScore(0.65, 2, 10, 0.5)).toBe(1.1865);
    expect(ucbScore(0.65, 2, 0, 0.5)).toBe(0.65);
    expect(ucbScore(0.3, 4, 10, 0.5)).toBe(0.6794);
  });
});

describe('R355 — mode selector (equations 2-3)', () => {
  it('returns none on an empty history and honours the warmup rotation', () => {
    expect(selectMode([], [], { gamma: 1, c: 0, lambda: 0, neighbors: 4 })).toBe('none');
    const eps = [episode({ id: 'a', sims: [] }), episode({ id: 'b', sims: [1] })];
    const out = simulateDemo(eps, 'banditDiscard', { ...baseConfig, warmup: 2 });
    expect(out.picks).toEqual(['none', 'imitation']);
  });

  it('trades reward against the synthesis penalty', () => {
    const entries = [
      { mode: 'none', y: 0.9, kappa: 0, t: 0 },
      { mode: 'strategic', y: 1, kappa: 1, t: 1 },
    ];
    expect(
      selectMode(entries, [1, 1], { gamma: 1, c: 0, lambda: 0, neighbors: 4 }),
    ).toBe('strategic');
    expect(
      selectMode(entries, [1, 1], { gamma: 1, c: 0, lambda: 0.2, neighbors: 4 }),
    ).toBe('none');
  });

  it('weights old feedback by recency', () => {
    // Two strategic attempts (recent failure, old success) vs one recent none success.
    const entries = [
      { mode: 'strategic', y: 1, kappa: 0, t: 0 },
      { mode: 'strategic', y: 0, kappa: 0, t: 1 },
      { mode: 'none', y: 0.8, kappa: 0, t: 2 },
    ];
    // gamma=1: strategic mean = 0.5 < none 0.8 -> none
    expect(selectMode(entries, [1, 1, 1], { gamma: 1, c: 0, lambda: 0, neighbors: 4 })).toBe('none');
    // Strong decay: the recent failure dominates -> strategic even lower -> still none;
    // reverse the order so the recent strategic success dominates.
    const reversed = [
      { mode: 'strategic', y: 0, kappa: 0, t: 0 },
      { mode: 'strategic', y: 1, kappa: 0, t: 1 },
      { mode: 'none', y: 0.8, kappa: 0, t: 2 },
    ];
    // weights at gamma=0.01: t=0 -> 1e-4, t=1 -> 1e-2, t=2 -> 1
    // strategic = (0 + 0.01) / 0.0101 = 0.9901 > none 0.8
    expect(selectMode(reversed, [1, 1, 1], { gamma: 0.01, c: 0, lambda: 0, neighbors: 4 })).toBe(
      'strategic',
    );
  });

  it('falls back to global mode means outside the neighbourhood', () => {
    // Neighbourhood size 1 admits only the first (sim 1.0) none entry; strategic is
    // outside it but still has a global mean of 1.0 and gets the exploration bonus.
    const entries = [
      { mode: 'none', y: 0.1, kappa: 0, t: 0 },
      { mode: 'strategic', y: 1, kappa: 0, t: 1 },
    ];
    expect(
      selectMode(entries, [1, 0.1], { gamma: 1, c: 0.5, lambda: 0, neighbors: 1 }),
    ).toBe('strategic');
    expect(
      selectMode(entries, [1, 0.1], { gamma: 1, c: 0, lambda: 0, neighbors: 1 }),
    ).toBe('strategic');
  });

  it('the exploration bonus can override a higher weighted mean', () => {
    // none has the higher mean (0.8 over two observations); imitation is 0.7 over one.
    // With N=3, log(3)=1.0986: bonus(none)=0.5*sqrt(1.0986/2)=0.3705,
    // bonus(imitation)=0.5*sqrt(1.0986/1)=0.5241 -> imitation 1.2241 > none 1.1705.
    const entries = [
      { mode: 'none', y: 0.8, kappa: 0, t: 0 },
      { mode: 'none', y: 0.8, kappa: 0, t: 1 },
      { mode: 'imitation', y: 0.7, kappa: 0, t: 2 },
    ];
    expect(selectMode(entries, [1, 1, 1], { gamma: 1, c: 0, lambda: 0, neighbors: 3 })).toBe('none');
    expect(selectMode(entries, [1, 1, 1], { gamma: 1, c: 0.5, lambda: 0, neighbors: 3 })).toBe(
      'imitation',
    );
  });

  it('treats zero weights as an uninformative neighbourhood', () => {
    const entries = [
      { mode: 'none', y: 1, kappa: 0, t: 0 },
      { mode: 'strategic', y: 0, kappa: 0, t: 1 },
    ];
    // sims are all zero -> weights zero -> no local evidence, bonus only -> tie keeps
    // the first mode in ANTI_MODES order.
    expect(
      selectMode(entries, [0, 0], { gamma: 1, c: 0, lambda: 0, neighbors: 4 }),
    ).toBe('none');
    // With a bonus still all modes tie on nMu=0 except any local counts; none stays first.
    expect(
      selectMode(entries, [0, 0], { gamma: 1, c: 1, lambda: 0, neighbors: 4 }),
    ).toBe('none');
  });

  it('breaks ties by ANTI_MODES order', () => {
    const entries = [
      { mode: 'corrective', y: 0.5, kappa: 0, t: 0 },
      { mode: 'imitation', y: 0.5, kappa: 0, t: 1 },
    ];
    expect(
      selectMode(entries, [1, 1], { gamma: 1, c: 0, lambda: 0, neighbors: 4 }),
    ).toBe('imitation');
  });
});

describe('R355 — deterministic 12-episode replay', () => {
  it('replays every policy from the committed episodes', () => {
    const demo = fixture.demo;
    const config: DemoConfig = {
      warmup: demo.warmup,
      gamma: demo.gamma,
      c: demo.c,
      lambda: demo.lambda,
      neighbors: demo.neighbors,
    };
    const episodes = demo.episodes;
    const noMemory = simulateDemo(episodes, 'noMemory', config);
    const noneOnly = simulateDemo(episodes, 'noneOnly', config);
    const strategic = simulateDemo(episodes, 'alwaysStrategic', config);
    const discard = simulateDemo(episodes, 'banditDiscard', config);
    const persist = simulateDemo(episodes, 'banditPersist', config);

    expect(noMemory.successPct).toBe(33.3333);
    expect(noMemory.picks).toEqual([]);
    expect(noMemory.meanCalls).toBe(0);
    expect(noneOnly.successPct).toBe(33.3333);
    expect(noneOnly.totalCalls).toBe(0);
    expect(noneOnly.picks).toEqual(new Array(12).fill('none'));

    expect(strategic.successPct).toBe(58.3333);
    expect(strategic.meanCalls).toBe(1);
    expect(strategic.reproduced).toBe(5);
    expect(strategic.callsPerSuccess).toBe(1.7143);

    expect(discard.successPct).toBe(91.6667);
    expect(discard.totalCalls).toBe(11);
    expect(discard.meanCalls).toBe(0.9167);
    expect(discard.callsPerSuccess).toBe(1);
    expect(discard.reproduced).toBe(0);
    expect(discard.picks).toEqual([
      'none',
      'imitation',
      'strategic',
      'corrective',
      'imitation',
      'strategic',
      'corrective',
      'imitation',
      'strategic',
      'corrective',
      'imitation',
      'imitation',
    ]);

    expect(persist.successPct).toBe(50);
    expect(persist.totalCalls).toBe(10);
    expect(persist.reproduced).toBe(4);
    expect(persist.callsPerSuccess).toBe(1.6667);
    expect(persist.picks[11]).toBe('none');
  });

  it('zero-success policies report a zero cost per success', () => {
    const failing = [episode({ id: 'x', noMemoryWorks: 0, outcomes: { none: 0, imitation: 0, strategic: 0, corrective: 0 } })];
    const out = simulateDemo(failing, 'alwaysStrategic', baseConfig);
    expect(out.successPct).toBe(0);
    expect(out.callsPerSuccess).toBe(0);
    expect(out.reproduced).toBe(0);
  });

  it('handles warmup larger than the episode list', () => {
    const eps = [episode({ id: 'a', sims: [] }), episode({ id: 'b', sims: [1] })];
    const out = simulateDemo(eps, 'banditDiscard', { ...baseConfig, warmup: 6 });
    expect(out.picks).toEqual(['none', 'imitation']);
  });

  it('a second toxic synthesis in the same family does not re-contaminate', () => {
    const eps = [
      episode({ id: 'a', toxic: true, sims: [], outcomes: { none: 0, imitation: 1, strategic: 1, corrective: 1 } }),
      episode({ id: 'b', toxic: true, family: 'north', sims: [1], outcomes: { none: 0, imitation: 1, strategic: 1, corrective: 1 } }),
    ];
    const out = simulateDemo(eps, 'alwaysStrategic', baseConfig);
    expect(out.reproduced).toBe(1);
    expect(out.successPct).toBe(50);
  });
});

describe('R355 — committed fixture verdicts', () => {
  it('recomputes every published average within tolerance', () => {
    const r = build();
    expect(r.reading.main.averages.react).toBe(40.6444);
    expect(r.reading.main.averages.reflexion).toBe(52.8667);
    expect(r.reading.main.averages.expeL).toBe(44.9889);
    expect(r.reading.main.averages.autoRefine).toBe(46.7111);
    expect(r.reading.main.averages.trajMem).toBe(53.5);
    expect(r.reading.main.averages.absMem).toBe(48.9556);
    expect(r.reading.main.averages.jointMem).toBe(49.3222);
    expect(r.reading.main.averages.antiPersist).toBe(59.8778);
    expect(r.reading.main.maxAbsGap).toBe(0.0444);
    expect(r.reading.main.reportedGaps.absMem).toEqual({
      reported: 49,
      computed: 48.9556,
      gap: -0.0444,
    });
  });

  it('identifies cell winners and lead counts', () => {
    const m = build().reading.main;
    expect(m.cellWinners).toEqual([
      'antiPersist',
      'antiPersist',
      'antiPersist',
      'antiPersist',
      'antiPersist',
      'antiPersist',
      'reflexion',
      'antiPersist',
      'jointMem',
    ]);
    expect(m.antiWins).toBe(7);
    expect(m.antiLeadOverTraj).toBe(9);
    expect(m.antiLeadOverAbs).toBe(9);
    expect(m.antiLeadOverJoint).toBe(8);
    expect(m.absBelowTraj).toBe(7);
    expect(m.jointBelowTraj).toBe(7);
    expect(m.antiMeanGainOverTraj).toBe(6.3778);
    expect(m.antiMeanGainOverReflexion).toBe(7.0111);
    expect(m.antiMeanGainOverAbs).toBe(10.9222);
    expect(m.antiMeanGainOverJoint).toBe(10.5556);
  });

  it('reconciles call-cost means and the figure summary', () => {
    const c = build().reading.cost;
    expect(c.means.trajMem).toBe(9.4978);
    expect(c.means.absMem).toBe(10.17);
    expect(c.means.jointMem).toBe(9.4811);
    expect(c.means.antiPersist).toBe(9.3056);
    expect(c.summary.absMem.computedSuccessPct).toBe(48.9556);
    expect(c.summary.absMem.successGapPp).toBe(0.0444);
    expect(c.summary.antiPersist.callGap).toBe(0.0056);
    expect(c.maxSummaryGap).toBe(0.0444);
    expect(c.lowestCallsMethod).toBe('antiPersist');
    expect(c.antiLowestCalls).toBe(true);
  });

  it('recomputes discard-persist deltas', () => {
    const d = build().reading.discard;
    expect(d.rows.map((row) => row.computedDelta)).toEqual([28, 12.3, 3.3, 6.7]);
    expect(d.minDelta).toBe(3.3);
    expect(d.maxDeltaGap).toBe(0);
    expect(d.allPositive).toBe(true);
  });

  it('recomputes every paired statistic row', () => {
    const s = build().reading.stats;
    expect(s.rows.map((row) => row.computedMeanDelta)).toEqual([
      19.2333, 7.0111, 14.8889, 13.1667, 6.3778, 10.9222, 10.5556,
    ]);
    expect(s.rows.map((row) => row.meanGapPp)).toEqual([
      0.0333, 0.0111, 0.0111, 0.0333, 0.0222, 0.0222, 0.0444,
    ]);
    expect(s.maxMeanGapPp).toBe(0.0444);
    expect(s.rows.map((row) => row.computedPositiveCells)).toEqual([9, 8, 9, 9, 9, 9, 8]);
    expect(s.allCiContainComputed).toBe(true);
    expect(s.allHolmBelowFive).toBe(true);
    expect(s.rows[0]?.method).toBe('react');
    expect(s.rows[6]?.method).toBe('jointMem');
  });

  it('evaluates the three sensitivity sweeps', () => {
    const r = build().reading;
    expect(r.gammaSweep.minLeadPp).toBe(5.3);
    expect(r.gammaSweep.defaultBestBoth).toBe(true);
    expect(r.gammaSweep.nonMonotone).toBe(true);
    expect(r.trajectoryBudget.minLeadPp).toBe(4.7);
    expect(r.trajectoryBudget.defaultBestBoth).toBe(true);
    expect(r.logBudget.minLeadPp).toBe(4);
    expect(r.logBudget.defaultBestBoth).toBe(true);
  });

  it('reconciles the worked UCB example and the probe', () => {
    const r = build().reading;
    expect(r.worked.rows.map((row) => row.computedUcb)).toEqual([0.6365, 0.4794, 0.8365, 1.1865]);
    expect(r.worked.maxGap).toBe(0.0035);
    expect(r.worked.winner).toBe('corrective');
    expect(r.probe).toEqual({
      lowPickComputed: 'strategic',
      highPickComputed: 'none',
      lowPickMatches: true,
      highPickMatches: true,
      flipped: true,
    });
    expect(r.skill).toEqual({
      tasks: 30,
      noSkill: 23,
      useful: 40,
      toxic: 20,
      usefulGainPp: 17,
      toxicDropPp: 3,
    });
    expect(r.retention).toEqual({
      absBefore: 38.7,
      absAfter: 46,
      antiBefore: 56,
      antiAfter: 44,
      absGainPp: 7.3,
      antiHarmPp: 12,
    });
    expect(r.provenance).toEqual({
      settings: 6,
      positiveSettingsLowerBound: 4,
      maxGap: 0.55,
      maxGapSetting: 'Llama-4-Scout ALFWorld',
      causalIdentified: false,
      majorityPositive: true,
    });
  });

  it('reports the replay reading', () => {
    const d = build().reading.demo;
    expect(d.policies.banditDiscard.successPct).toBe(91.6667);
    expect(d.policies.banditPersist.successPct).toBe(50);
    expect(d.policies.alwaysStrategic.successPct).toBe(58.3333);
    expect(d.discardingGainPp).toBe(41.6667);
    expect(d.banditLeadOverStrategicPp).toBe(33.3333);
    expect(d.banditLeadOverNoMemoryPp).toBe(58.3333);
    expect(d.bonusDifferenceIndices.length).toBeGreaterThanOrEqual(1);
    expect(d.totalEpisodes).toBe(12);
    const noBonus = simulateDemo(fixture.demo.episodes, 'banditDiscard', {
      warmup: fixture.demo.warmup,
      gamma: fixture.demo.gamma,
      c: 0,
      lambda: fixture.demo.lambda,
      neighbors: fixture.demo.neighbors,
    });
    expect(d.noBonusPicks).toEqual(noBonus.picks);
  });

  it('all sixteen verdicts hold and replication is verified', () => {
    const record = build();
    const verdict = record.verdict;
    expect(verdict.mainAveragesReconcile).toBe(true);
    expect(verdict.antiPersistenceLeadsCells).toBe(true);
    expect(verdict.persistentAbstractionsUnderperformTrajectories).toBe(true);
    expect(verdict.discardBeatsPersistInReportedSettings).toBe(true);
    expect(verdict.antiPersistenceLowestMeanCallCost).toBe(true);
    expect(verdict.statisticsReconcile).toBe(true);
    expect(verdict.gammaSweepDefaultBestAndNonMonotone).toBe(true);
    expect(verdict.trajectoryBudgetDefaultBest).toBe(true);
    expect(verdict.logBudgetDefaultBest).toBe(true);
    expect(verdict.workedExampleReconciles).toBe(true);
    expect(verdict.costWeightFlipsModeChoice).toBe(true);
    expect(verdict.toxicSkillContentBelowNoSkills).toBe(true);
    expect(verdict.skillRetentionFilterOpposite).toBe(true);
    expect(verdict.provenanceGapIsDescriptive).toBe(true);
    expect(verdict.antiPersistenceReplayBeatsPersistentAbstractions).toBe(true);
    expect(verdict.explorationBonusChangesSelection).toBe(true);
    expect(verdict.replicationVerified).toBe(true);
    expect(record.metric).toBe('anti-persistence@trace-gate@1');
    expect(record.source.sha256).toBe(fixture.source.sha256);
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations.length).toBeGreaterThanOrEqual(4);
  });

  it('prints one stable line per reading and verdict', () => {
    const record = build();
    const lines = antiPersistenceGateLines(record);
    expect(lines[0]).toBe('metric: anti-persistence@trace-gate@1');
    expect(lines[lines.length - 1]).toBe('replication verified: true');
    expect(lines).toContain('discard beats persist in all four reported settings: true');
    expect(lines).toContain('anti-persistence replay beats persistent abstractions: true');
    expect(lines.join('\n')).toContain('banditDiscard 91.6667%');
  });

  it('checks a round-tripped record and rejects tampering', () => {
    const record = build();
    expect(() => checkAntiPersistenceGate(record, clone())).not.toThrow();
    const tampered = build();
    (tampered.verdict as { mainAveragesReconcile: boolean }).mainAveragesReconcile = false;
    expect(() => checkAntiPersistenceGate(tampered, clone())).toThrow(/does not recompute/);
    expect(() => checkAntiPersistenceGate(null as unknown as AntiPersistenceRecord, clone())).toThrow(
      /record schema mismatch/,
    );
    const wrongSchema = clone();
    wrongSchema.schema = 'other';
    expect(() => buildAntiPersistenceGate(wrongSchema)).toThrow(/schema mismatch/);
  });

  it('rejects a fixture that leaks a domain keyword', () => {
    rejects((input) => {
      (input.notes as string[])[0] = 'this note mentions nl2sql';
    }, /fixture leaks domain word: nl2sql/);
    rejects((input) => {
      (input.notes as string[])[0] = 'select * from t';
    }, /fixture leaks domain word: select \* from/);
  });
});

describe('R355 — every verdict has a falsifier', () => {
  it('flips mainAveragesReconcile', () => {
    const r = build((input) => {
      (input.main.reportedAverages as { antiPersist: number }).antiPersist = 60.5;
    });
    expect(r.reading.main.maxAbsGap).toBeGreaterThan(0.06);
    expect(r.verdict.mainAveragesReconcile).toBe(false);
    expect(r.verdict.replicationVerified).toBe(false);
  });

  it('flips antiPersistenceLeadsCells by losing one cell', () => {
    const r = build((input) => {
      (input.main.rows[7]!.scores as number[])[7] = 40;
    });
    expect(r.reading.main.antiWins).toBe(6);
    expect(r.verdict.antiPersistenceLeadsCells).toBe(false);
  });

  it('flips antiPersistenceLeadsCells through the mean gain threshold', () => {
    const r = build((input) => {
      (input.thresholds as { minMeanGainOverTrajPp: number }).minMeanGainOverTrajPp = 99;
    });
    expect(r.verdict.antiPersistenceLeadsCells).toBe(false);
    // ... and through the reflexion mean-gain threshold
    const r2 = build((input) => {
      (input.thresholds as { minMeanGainOverReflexionPp: number }).minMeanGainOverReflexionPp = 99;
    });
    expect(r2.verdict.antiPersistenceLeadsCells).toBe(false);
  });

  it('flips persistentAbstractionsUnderperformTrajectories', () => {
    const r = build((input) => {
      (input.main.rows[5]!.scores as number[])[1] = 46;
    });
    expect(r.reading.main.absBelowTraj).toBe(6);
    expect(r.verdict.persistentAbstractionsUnderperformTrajectories).toBe(false);
    const r2 = build((input) => {
      (input.main.rows[6]!.scores as number[])[8] = 52;
    });
    expect(r2.verdict.persistentAbstractionsUnderperformTrajectories).toBe(false);
    const r3 = build((input) => {
      (input.main.rows[7]!.scores as number[])[8] = 50;
    });
    expect(r3.verdict.persistentAbstractionsUnderperformTrajectories).toBe(false);
  });

  it('flips discardBeatsPersistInReportedSettings', () => {
    const r = build((input) => {
      (input.discard.rows[2] as { discard: number }).discard = 94;
    });
    expect(r.reading.discard.minDelta).toBe(1.3);
    expect(r.verdict.discardBeatsPersistInReportedSettings).toBe(false);
  });

  it('flips antiPersistenceLowestMeanCallCost', () => {
    const r = build((input) => {
      (input.cost.rows[3]!.calls as number[])[0] = 40;
    });
    expect(r.reading.cost.antiLowestCalls).toBe(false);
    expect(r.verdict.antiPersistenceLowestMeanCallCost).toBe(false);
  });

  it('flips statisticsReconcile', () => {
    const r = build((input) => {
      (input.stats.rows[0] as { positiveCells: number }).positiveCells = 8;
    });
    expect(r.verdict.statisticsReconcile).toBe(false);
  });

  it('flips gammaSweepDefaultBestAndNonMonotone', () => {
    const r = build((input) => {
      (input.gammaSweep.points[0] as { alf: number }).alf = 85;
    });
    expect(r.reading.gammaSweep.defaultBestBoth).toBe(false);
    expect(r.verdict.gammaSweepDefaultBestAndNonMonotone).toBe(false);
  });

  it('flips trajectoryBudgetDefaultBest and logBudgetDefaultBest', () => {
    const r = build((input) => {
      (input.trajectoryBudget.points[1] as { alf: number }).alf = 80;
    });
    expect(r.verdict.trajectoryBudgetDefaultBest).toBe(false);
    const r2 = build((input) => {
      (input.logBudget.points[2] as { web: number }).web = 49;
    });
    expect(r2.verdict.logBudgetDefaultBest).toBe(false);
  });

  it('flips workedExampleReconciles', () => {
    const r = build((input) => {
      (input.worked as { c: number }).c = 2;
    });
    expect(r.reading.worked.maxGap).toBeGreaterThan(0.02);
    expect(r.verdict.workedExampleReconciles).toBe(false);
  });

  it('flips costWeightFlipsModeChoice', () => {
    const r = build((input) => {
      (input.probe as { highPick: AntiMode }).highPick = 'imitation';
    });
    expect(r.reading.probe.highPickMatches).toBe(false);
    expect(r.verdict.costWeightFlipsModeChoice).toBe(false);
  });

  it('flips toxicSkillContentBelowNoSkills', () => {
    const r = build((input) => {
      (input.skillContent as { toxic: number }).toxic = 22.5;
    });
    expect(r.reading.skill.toxicDropPp).toBe(0.5);
    expect(r.verdict.toxicSkillContentBelowNoSkills).toBe(false);
  });

  it('flips skillRetentionFilterOpposite', () => {
    const r = build((input) => {
      (input.retention as { antiAfter: number }).antiAfter = 50;
    });
    expect(r.reading.retention.antiHarmPp).toBe(6);
    expect(r.verdict.skillRetentionFilterOpposite).toBe(false);
  });

  it('flips provenanceGapIsDescriptive', () => {
    const r = build((input) => {
      (input.provenance as { causalIdentified: boolean }).causalIdentified = true;
    });
    expect(r.verdict.provenanceGapIsDescriptive).toBe(false);
  });

  it('flips antiPersistenceReplayBeatsPersistentAbstractions', () => {
    const r = build((input) => {
      (input.demo.episodes[6] as { toxic: boolean }).toxic = false;
    });
    expect(r.verdict.antiPersistenceReplayBeatsPersistentAbstractions).toBe(false);
  });

  it('flips explorationBonusChangesSelection', () => {
    const r = build((input) => {
      (input.demo as { warmup: number }).warmup = 12;
    });
    expect(r.reading.demo.bonusDifferenceIndices).toEqual([]);
    expect(r.verdict.explorationBonusChangesSelection).toBe(false);
  });
});

describe('R355 — validation rejects malformed fixtures', () => {
  it('validates the envelope, thresholds and notes', () => {
    rejects((input) => {
      (input as { metric?: string }).metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as { source?: unknown }).source = 'x';
    }, /source must be an object/);
    rejects((input) => {
      (input.source as { path: string }).path = '';
    }, /source\.path must be a non-empty string/);
    rejects((input) => {
      (input.source as { sha256: string }).sha256 = 'abc';
    }, /source sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { reference?: unknown }).reference = null;
    }, /reference must be an object/);
    rejects((input) => {
      (input.reference as { paper: string }).paper = '';
    }, /reference\.paper must be a non-empty string/);
    rejects((input) => {
      (input.reference as { note: string }).note = '';
    }, /reference\.note must be a non-empty string/);
    rejects((input) => {
      (input.reference as { reported?: unknown }).reported = 1;
    }, /reference\.reported must be an object/);
    rejects((input) => {
      (input.reference as { ledger?: unknown }).ledger = 1;
    }, /reference\.ledger must be an object/);
    rejects((input) => {
      (input.reference.ledger as { path: string }).path = '';
    }, /reference\.ledger\.path must be a non-empty string/);
    rejects((input) => {
      (input.reference.ledger as { sha256: string }).sha256 = 'abc';
    }, /reference\.ledger\.sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { thresholds?: unknown }).thresholds = null;
    }, /thresholds must be an object/);
    for (const key of Object.keys(fixture.thresholds)) {
      rejects((input) => {
        (input.thresholds as Record<string, number>)[key] = -1;
      }, new RegExp(`thresholds\\.${key} must be non-negative`));
    }
    rejects((input) => {
      (input.thresholds as { avgTolerance: unknown }).avgTolerance = 'wide';
    }, /thresholds\.avgTolerance must be a finite number/);
    rejects((input) => {
      (input as { notes?: unknown }).notes = 'note';
    }, /notes must be an array/);
    rejects((input) => {
      (input.notes as string[])[0] = '';
    }, /notes\[0\] must be a non-empty string/);
  });

  it('validates main rows', () => {
    rejects((input) => {
      (input.main as { backbones?: unknown }).backbones = 'Llama';
    }, /main\.backbones must be an array/);
    rejects((input) => {
      (input.main.backbones as string[])[0] = '';
    }, /main\.backbones\[0\] must be a non-empty string/);
    rejects((input) => {
      (input.main as { rows?: unknown }).rows = 'rows';
    }, /main\.rows must be an array/);
    rejects((input) => {
      (input.main.rows as unknown[])[0] = 'x';
    }, /main\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.main.rows[0] as { id: string }).id = 'other';
    }, /main\.rows\[0\]\.id must be react/);
    rejects((input) => {
      (input.main.rows[0] as { scores: number[] }).scores = [1];
    }, /main\.rows\[0\]\.scores must hold 9 entries/);
    rejects((input) => {
      (input.main.rows[0]!.scores as number[])[0] = 101;
    }, /main\.rows\[0\]\.scores\[0\] must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.main.rows[0] as { sd: number[] }).sd = [1];
    }, /main\.rows\[0\]\.sd must hold 9 entries/);
    rejects((input) => {
      (input.main.rows[0]!.sd as number[])[0] = -1;
    }, /main\.rows\[0\]\.sd\[0\] must be non-negative/);
    rejects((input) => {
      (input.main as { reportedAverages?: unknown }).reportedAverages = null;
    }, /main\.reportedAverages must be an object/);
    rejects((input) => {
      (input.main.reportedAverages as { antiPersist: unknown }).antiPersist = 'high';
    }, /main\.reportedAverages\.antiPersist must be a finite number/);
  });

  it('validates cost, discard and stats', () => {
    rejects((input) => {
      (input.cost as { rows?: unknown }).rows = 'rows';
    }, /cost\.rows must be an array/);
    rejects((input) => {
      (input.cost.rows as unknown[])[0] = 'x';
    }, /cost\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.cost.rows[0] as { id: string }).id = 'react';
    }, /cost\.rows\[0\]\.id must be trajMem/);
    rejects((input) => {
      (input.cost.rows[0] as { calls: number[] }).calls = [1];
    }, /cost\.rows\[0\]\.calls must hold 9 entries/);
    rejects((input) => {
      (input.cost.rows[0]!.calls as number[])[0] = -1;
    }, /cost\.rows\[0\]\.calls\[0\] must be non-negative/);
    rejects((input) => {
      (input.cost.rows[0] as { sd: number[] }).sd = [1];
    }, /cost\.rows\[0\]\.sd must hold 9 entries/);
    rejects((input) => {
      (input.cost.rows[0]!.sd as number[])[0] = -0.1;
    }, /cost\.rows\[0\]\.sd\[0\] must be non-negative/);
    rejects((input) => {
      (input.cost as { summary?: unknown }).summary = 'summary';
    }, /cost\.summary must be an array/);
    rejects((input) => {
      (input.cost.summary as unknown[])[0] = 'x';
    }, /cost\.summary\[0\] must be an object/);
    rejects((input) => {
      (input.cost.summary[0] as { id: string }).id = 'react';
    }, /cost\.summary\[0\]\.id must be trajMem/);
    rejects((input) => {
      (input.cost.summary[0] as { calls: number }).calls = -1;
    }, /cost\.summary\[0\]\.calls must be non-negative/);
    rejects((input) => {
      (input.cost.summary[0] as { successPct: number }).successPct = 101;
    }, /cost\.summary\[0\]\.successPct must be a percentage in \[0, 100\]/);

    rejects((input) => {
      (input.discard as { rows?: unknown }).rows = 'rows';
    }, /discard\.rows must be an array/);
    rejects((input) => {
      (input.discard as { rows: unknown[] }).rows = [];
    }, /discard\.rows must not be empty/);
    rejects((input) => {
      (input.discard.rows as unknown[])[0] = 'x';
    }, /discard\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.discard.rows[0] as { backbone: string }).backbone = '';
    }, /discard\.rows\[0\]\.backbone must be a non-empty string/);
    rejects((input) => {
      (input.discard.rows[0] as { bench: string }).bench = '';
    }, /discard\.rows\[0\]\.bench must be a non-empty string/);
    rejects((input) => {
      (input.discard.rows[0] as { discard: number }).discard = 101;
    }, /discard\.rows\[0\]\.discard must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.discard.rows[0] as { persist: number }).persist = 101;
    }, /discard\.rows\[0\]\.persist must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.discard.rows[0] as { reportedDelta: number }).reportedDelta = Number.NaN;
    }, /discard\.rows\[0\]\.reportedDelta must be a finite number/);

    rejects((input) => {
      (input.stats as { rows?: unknown }).rows = 'rows';
    }, /stats\.rows must be an array/);
    rejects((input) => {
      (input.stats as { rows: unknown[] }).rows = [];
    }, /stats\.rows must hold 7 entries/);
    rejects((input) => {
      (input.stats.rows as unknown[])[0] = 'x';
    }, /stats\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.stats.rows[0] as { baseline: string }).baseline = 'Other';
    }, /stats\.rows\[0\]\.baseline must be ReAct/);
    rejects((input) => {
      (input.stats.rows[0] as { meanDelta: unknown }).meanDelta = 'x';
    }, /stats\.rows\[0\]\.meanDelta must be a finite number/);
    rejects((input) => {
      (input.stats.rows[0] as { ciLow: unknown }).ciLow = 'x';
    }, /stats\.rows\[0\]\.ciLow must be a finite number/);
    rejects((input) => {
      (input.stats.rows[0] as { ciHigh: unknown }).ciHigh = 'x';
    }, /stats\.rows\[0\]\.ciHigh must be a finite number/);
    rejects((input) => {
      (input.stats.rows[0] as { tP: number }).tP = 2;
    }, /stats\.rows\[0\]\.tP must be a unit-interval rate/);
    rejects((input) => {
      (input.stats.rows[0] as { holmT: number }).holmT = 2;
    }, /stats\.rows\[0\]\.holmT must be a unit-interval rate/);
    rejects((input) => {
      (input.stats.rows[0] as { wP: number }).wP = 2;
    }, /stats\.rows\[0\]\.wP must be a unit-interval rate/);
    rejects((input) => {
      (input.stats.rows[0] as { holmW: number }).holmW = 2;
    }, /stats\.rows\[0\]\.holmW must be a unit-interval rate/);
    rejects((input) => {
      (input.stats.rows[0] as { positiveCells: number }).positiveCells = -1;
    }, /stats\.rows\[0\]\.positiveCells must be a non-negative integer/);
  });

  it('validates sweeps, skill, retention and provenance', () => {
    rejects((input) => {
      (input.gammaSweep as { bench?: unknown }).bench = 'ALF';
    }, /gammaSweep\.bench must be an array/);
    rejects((input) => {
      (input.gammaSweep.bench as string[])[0] = '';
    }, /gammaSweep\.bench\[0\] must be a non-empty string/);
    rejects((input) => {
      (input.gammaSweep as { default: unknown }).default = 'x';
    }, /gammaSweep\.default must be a finite number/);
    rejects((input) => {
      (input.gammaSweep as { points?: unknown }).points = 'points';
    }, /gammaSweep\.points must be an array/);
    rejects((input) => {
      (input.gammaSweep as { points: unknown[] }).points = [];
    }, /gammaSweep\.points must not be empty/);
    rejects((input) => {
      (input.gammaSweep.points as unknown[])[0] = 'x';
    }, /gammaSweep\.points\[0\] must be an object/);
    rejects((input) => {
      (input.gammaSweep.points[0] as { value: unknown }).value = 'x';
    }, /gammaSweep\.points\[0\]\.value must be a finite number/);
    rejects((input) => {
      (input.gammaSweep.points[0] as { value: number }).value = -1;
    }, /gammaSweep\.points\[0\]\.value must be non-negative/);
    rejects((input) => {
      (input.gammaSweep.points[0] as { alf: number }).alf = 101;
    }, /gammaSweep\.points\[0\]\.alf must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.gammaSweep.points[0] as { web: number }).web = 101;
    }, /gammaSweep\.points\[0\]\.web must be a percentage in \[0, 100\]/);

    for (const name of ['trajectoryBudget', 'logBudget'] as const) {
      rejects((input) => {
        (input[name] as { bench?: unknown }).bench = 'x';
      }, new RegExp(`${name}\\.bench must be an array`));
      rejects((input) => {
        (input[name] as { points: unknown[] }).points = [];
      }, new RegExp(`${name}\\.points must not be empty`));
      rejects((input) => {
        (input[name] as { points: unknown[] }).points[0] = 'x';
      }, new RegExp(`${name}\\.points\\[0\\] must be an object`));
      rejects((input) => {
        (input[name].points[0] as { value: unknown }).value = 'x';
      }, new RegExp(`${name}\\.points\\[0\\]\\.value must be a finite number`));
      rejects((input) => {
        (input[name].points[0] as { value: number }).value = -1;
      }, new RegExp(`${name}\\.points\\[0\\]\\.value must be non-negative`));
      rejects((input) => {
        (input[name].points[0] as { alf: number }).alf = 101;
      }, new RegExp(`${name}\\.points\\[0\\]\\.alf must be a percentage`));
      rejects((input) => {
        (input[name].points[0] as { web: number }).web = 101;
      }, new RegExp(`${name}\\.points\\[0\\]\\.web must be a percentage`));
      rejects((input) => {
        (input[name] as { bench: string[] }).bench[0] = '';
      }, new RegExp(`${name}\\.bench\\[0\\] must be a non-empty string`));
    }

    rejects((input) => {
      (input.skillContent as { tasks: number }).tasks = 0;
    }, /skillContent\.tasks must be a positive integer/);
    rejects((input) => {
      (input.skillContent as { noSkill: number }).noSkill = 101;
    }, /skillContent\.noSkill must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.skillContent as { useful: number }).useful = 101;
    }, /skillContent\.useful must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.skillContent as { toxic: number }).toxic = 101;
    }, /skillContent\.toxic must be a percentage in \[0, 100\]/);

    rejects((input) => {
      (input.retention as { absBefore: number }).absBefore = 101;
    }, /retention\.absBefore must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.retention as { absAfter: number }).absAfter = 101;
    }, /retention\.absAfter must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.retention as { antiBefore: number }).antiBefore = 101;
    }, /retention\.antiBefore must be a percentage in \[0, 100\]/);
    rejects((input) => {
      (input.retention as { antiAfter: number }).antiAfter = 101;
    }, /retention\.antiAfter must be a percentage in \[0, 100\]/);

    rejects((input) => {
      (input.provenance as { settings: number }).settings = 0;
    }, /provenance\.settings must be a positive integer/);
    rejects((input) => {
      (input.provenance as { positiveSettingsLowerBound: number }).positiveSettingsLowerBound = 7;
    }, /provenance\.positiveSettingsLowerBound must not exceed settings/);
    rejects((input) => {
      (input.provenance as { positiveSettingsLowerBound: number }).positiveSettingsLowerBound = -1;
    }, /provenance\.positiveSettingsLowerBound must be a non-negative integer/);
    rejects((input) => {
      (input.provenance as { maxGap: number }).maxGap = 1.5;
    }, /provenance\.maxGap must be a unit-interval rate/);
    rejects((input) => {
      (input.provenance as { maxGapSetting: string }).maxGapSetting = '';
    }, /provenance\.maxGapSetting must be a non-empty string/);
    rejects((input) => {
      (input.provenance as { causalIdentified: unknown }).causalIdentified = 'no';
    }, /provenance\.causalIdentified must be a boolean/);
  });

  it('validates worked example, probe and demo', () => {
    rejects((input) => {
      (input.worked as { c: number }).c = -1;
    }, /worked\.c must be non-negative/);
    rejects((input) => {
      (input.worked as { totalEntries: number }).totalEntries = 0;
    }, /worked\.totalEntries must be a positive integer/);
    rejects((input) => {
      (input.worked as { rows?: unknown }).rows = 'rows';
    }, /worked\.rows must be an array/);
    rejects((input) => {
      (input.worked as { rows: unknown[] }).rows = [];
    }, /worked\.rows must hold 4 entries/);
    rejects((input) => {
      (input.worked.rows as unknown[])[0] = 'x';
    }, /worked\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.worked.rows[0] as { mode: string }).mode = 'strategic';
    }, /worked\.rows\[0\]\.mode must be none/);
    rejects((input) => {
      (input.worked.rows[0] as { nMu: number }).nMu = 0;
    }, /worked\.rows\[0\]\.nMu must be a positive integer/);
    rejects((input) => {
      (input.worked.rows[0] as { reward: unknown }).reward = 'x';
    }, /worked\.rows\[0\]\.reward must be a finite number/);
    rejects((input) => {
      (input.worked.rows[0] as { reportedUcb: unknown }).reportedUcb = 'x';
    }, /worked\.rows\[0\]\.reportedUcb must be a finite number/);

    rejects((input) => {
      (input.probe as { entries?: unknown }).entries = 'entries';
    }, /probe\.entries must be an array/);
    rejects((input) => {
      (input.probe as { entries: unknown[] }).entries = [];
    }, /probe\.entries must not be empty/);
    rejects((input) => {
      (input.probe.entries as unknown[])[0] = 'x';
    }, /probe\.entries\[0\] must be an object/);
    rejects((input) => {
      (input.probe.entries[0] as { mode: string }).mode = 'other';
    }, /probe\.entries\[0\]\.mode is not a known mode/);
    rejects((input) => {
      (input.probe.entries[0] as { y: unknown }).y = 'x';
    }, /probe\.entries\[0\]\.y must be a unit-interval rate/);
    rejects((input) => {
      (input.probe.entries[0] as { kappa: number }).kappa = -1;
    }, /probe\.entries\[0\]\.kappa must be a non-negative integer/);
    rejects((input) => {
      (input.probe.entries[0] as { sim: number }).sim = 2;
    }, /probe\.entries\[0\]\.sim must be a unit-interval rate/);
    rejects((input) => {
      (input.probe.entries[0] as { t: number }).t = -1;
    }, /probe\.entries\[0\]\.t must be a non-negative integer/);
    rejects((input) => {
      (input.probe as { gamma: number }).gamma = 0;
    }, /probe\.gamma must be in \(0, 1\]/);
    rejects((input) => {
      (input.probe as { gamma: number }).gamma = 2;
    }, /probe\.gamma must be in \(0, 1\]/);
    rejects((input) => {
      (input.probe as { c: unknown }).c = 'x';
    }, /probe\.c must be a finite number/);
    rejects((input) => {
      (input.probe as { c: number }).c = -1;
    }, /probe\.c must be non-negative/);
    rejects((input) => {
      (input.probe as { neighbors: number }).neighbors = 0;
    }, /probe\.neighbors must be a positive integer/);
    rejects((input) => {
      (input.probe as { lowLambda: number }).lowLambda = -1;
    }, /probe\.lowLambda must be non-negative/);
    rejects((input) => {
      (input.probe as { highLambda: number }).highLambda = -1;
    }, /probe\.highLambda must be non-negative/);
    rejects((input) => {
      (input.probe as { lowPick: string }).lowPick = 'other';
    }, /probe\.lowPick is not a known mode/);
    rejects((input) => {
      (input.probe as { highPick: string }).highPick = 'other';
    }, /probe\.highPick is not a known mode/);

    rejects((input) => {
      (input.demo as { warmup: number }).warmup = -1;
    }, /demo\.warmup must be a non-negative integer/);
    rejects((input) => {
      (input.demo as { gamma: number }).gamma = 0;
    }, /demo\.gamma must be in \(0, 1\]/);
    rejects((input) => {
      (input.demo as { c: number }).c = -1;
    }, /demo\.c must be non-negative/);
    rejects((input) => {
      (input.demo as { lambda: number }).lambda = -1;
    }, /demo\.lambda must be non-negative/);
    rejects((input) => {
      (input.demo as { neighbors: number }).neighbors = 0;
    }, /demo\.neighbors must be a positive integer/);
    rejects((input) => {
      (input.demo as { episodes?: unknown }).episodes = 'episodes';
    }, /demo\.episodes must be an array/);
    rejects((input) => {
      (input.demo as { episodes: unknown[] }).episodes = [];
    }, /demo\.episodes must not be empty/);
    rejects((input) => {
      (input.demo.episodes as unknown[])[0] = 'x';
    }, /demo\.episodes\[0\] must be an object/);
    rejects((input) => {
      (input.demo.episodes[0] as { id: string }).id = '';
    }, /demo\.episodes\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.demo.episodes[0] as { family: string }).family = '';
    }, /demo\.episodes\[0\]\.family must be a non-empty string/);
    rejects((input) => {
      (input.demo.episodes[0] as { noMemoryWorks: number }).noMemoryWorks = 2;
    }, /demo\.episodes\[0\]\.noMemoryWorks must be 0 or 1/);
    rejects((input) => {
      (input.demo.episodes[0] as { toxic: unknown }).toxic = 'yes';
    }, /demo\.episodes\[0\]\.toxic must be a boolean/);
    rejects((input) => {
      (input.demo.episodes[0] as { kappa: unknown }).kappa = null;
    }, /demo\.episodes\[0\]\.kappa must be an object/);
    rejects((input) => {
      (input.demo.episodes[0]!.kappa as Record<string, number>)['none'] = 1;
    }, /demo\.episodes\[0\]\.kappa\.none must be 0/);
    rejects((input) => {
      (input.demo.episodes[0]!.kappa as Record<string, number>)['strategic'] = -1;
    }, /demo\.episodes\[0\]\.kappa\.strategic must be a non-negative integer/);
    rejects((input) => {
      (input.demo.episodes[0] as { outcomes: unknown }).outcomes = null;
    }, /demo\.episodes\[0\]\.outcomes must be an object/);
    rejects((input) => {
      (input.demo.episodes[0]!.outcomes as Record<string, number>)['none'] = 2;
    }, /demo\.episodes\[0\]\.outcomes\.none must be 0 or 1/);
    rejects((input) => {
      (input.demo.episodes[0] as { sims: unknown }).sims = 'sims';
    }, /demo\.episodes\[0\]\.sims must be an array/);
    rejects((input) => {
      (input.demo.episodes[1] as { sims: number[] }).sims = [];
    }, /demo\.episodes\[1\]\.sims must hold 1 entries/);
    rejects((input) => {
      (input.demo.episodes[1]!.sims as number[])[0] = 2;
    }, /demo\.episodes\[1\]\.sims\[0\] must be a unit-interval rate/);
  });

  it('rejects every non-object section', () => {
    const sections = [
      'main',
      'cost',
      'discard',
      'stats',
      'gammaSweep',
      'trajectoryBudget',
      'logBudget',
      'skillContent',
      'retention',
      'provenance',
      'worked',
      'probe',
      'demo',
    ];
    for (const section of sections) {
      rejects((input) => {
        (input as unknown as Record<string, unknown>)[section] = null;
      }, new RegExp(`^${section} must be an object$`));
    }
  });

  it('requires the default point in every sweep', () => {
    rejects((input) => {
      for (const point of input.gammaSweep.points) {
        if (point.value === input.gammaSweep.default) {
          (point as { value: number }).value = 0.997;
        }
      }
    }, /gammaSweep\.points must include the default/);
  });

  it('reports aggregate flags when a comparison regresses', () => {
    const nonPositive = build((input) => {
      (input.discard.rows[0] as { discard: number }).discard = 20;
    });
    expect(nonPositive.reading.discard.allPositive).toBe(false);
    expect(nonPositive.verdict.discardBeatsPersistInReportedSettings).toBe(false);
    const ciMiss = build((input) => {
      (input.stats.rows[0] as { ciHigh: number }).ciHigh = 15;
    });
    expect(ciMiss.reading.stats.allCiContainComputed).toBe(false);
    expect(ciMiss.verdict.statisticsReconcile).toBe(false);
    const holmMiss = build((input) => {
      (input.stats.rows[1] as { holmT: number }).holmT = 0.06;
    });
    expect(holmMiss.reading.stats.allHolmBelowFive).toBe(false);
  });

  it('detects non-monotonicity through the web column alone', () => {
    const webOnly = build((input) => {
      for (const point of input.gammaSweep.points) {
        (point as { alf: number }).alf = 90;
      }
    });
    expect(webOnly.reading.gammaSweep.nonMonotone).toBe(true);
  });

  it('defaults the metric when omitted and prints falsified lines', () => {
    const record = build((input) => {
      (input as { metric?: string }).metric = undefined;
    });
    expect(record.metric).toBe('anti-persistence@trace-gate@1');
    const falsified = build((input) => {
      (input.demo as { warmup: number }).warmup = 12;
    });
    const text = antiPersistenceGateLines(falsified).join('\n');
    expect(text).toContain('bonus differs at none');
    expect(text).toContain('replication verified: FALSIFIED');
  });

  it('ignores entries with an unknown mode in the raw selector', () => {
    // Modes are validated at the gate boundary; the selector itself stays total.
    expect(
      selectMode(
        [{ mode: 'bogus' as AntiMode, y: 1, kappa: 0, t: 0 }],
        [1],
        { gamma: 1, c: 0, lambda: 0, neighbors: 1 },
      ),
    ).toBe('none');
  });
});

describe('R355 — ledger pin', () => {
  it('pins the extraction ledger with its sha256 and keeps the paper metadata', () => {
    const text = readFileSync(SOURCES, 'utf8');
    const ledger = JSON.parse(text) as {
      paper: { arxiv: string };
      findings: { table1_heldout_success: { 'Anti-pers.': number[] } };
    };
    expect(ledger.paper.arxiv).toBe('arXiv:2610.27406v1');
    expect(sha256Hex(Buffer.from(text, 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
    expect(ledger.findings.table1_heldout_success['Anti-pers.'][0]).toBe(54.7);
  });
});

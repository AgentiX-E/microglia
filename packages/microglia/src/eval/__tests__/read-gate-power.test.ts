import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  READ_GATE_POWER_METRIC,
  READ_GATE_POWER_SCHEMA,
  binomialCdfAtMost,
  buildReadGatePower,
  checkReadGatePower,
  exactMcNemarP,
  logGamma,
  minDetectableEffectPp,
  netInterval,
  normalCdf,
  pairedPower,
  pairsForEightyPower,
  readGatePowerLines,
  wilsonInterval,
  type ReadGatePowerInput,
  type ReadGatePowerRecord,
} from '../read-gate-power.js';
import type { ReplayConfig, ReplayFold, ReplayItem } from '../read-gate-replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/read-gate-power.json');

function loadFixture(): ReadGatePowerInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<ReadGatePowerInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/read-gate-power.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

const SHA = 'a'.repeat(64);
const GATE: ReplayConfig = { minTreatmentEffect: 0.05, harmTolerance: 0.05, minEpisodes: 1 };

function item(id: string, kept: number, broke: number, episodes = kept + broke): ReplayItem {
  return { id, episodes, kept, broke };
}

function fold(id: string, items: readonly ReplayItem[], paired = 2, recordSha256 = SHA): ReplayFold {
  const episodes = items.reduce((sum, row) => sum + row.episodes, 0);
  const kept = items.reduce((sum, row) => sum + row.kept, 0);
  const broke = items.reduce((sum, row) => sum + row.broke, 0);
  return {
    id,
    record: `eval/results/${id}.json`,
    recordSha256,
    paired,
    renders: episodes,
    repairs: kept,
    breaks: broke,
    deltaPp: 0,
    items,
  };
}

function inputOf(folds: readonly ReplayFold[], overrides: Partial<ReadGatePowerInput> = {}): ReadGatePowerInput {
  return {
    schema: READ_GATE_POWER_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    gate: GATE,
    folds,
    simulation: { replications: 8, seed: 1 },
    planned: { tasks: 114, trialsPerTask: 4, arms: 2, perTrajectoryUsd: 0.00558, cnyPerUsd: 7.2 },
    effectsPp: [1, 3],
    ...overrides,
  };
}

const strongFold = (): ReplayFold => fold('a', [item('s', 1, 0, 1)], 3);
const strongCounterFold = (): ReplayFold => fold('b', [item('s', 5, 0, 5)], 3);

describe('special functions', () => {
  it('evaluates log-gamma at the integers and the half', () => {
    expect(logGamma(1)).toBeCloseTo(0, 10);
    expect(logGamma(2)).toBeCloseTo(0, 10);
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 10);
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 8);
  });

  it('sums the binomial tail exactly, including the trivial trial count', () => {
    expect(binomialCdfAtMost(0, 0)).toBe(1);
    expect(binomialCdfAtMost(2, 0)).toBeCloseTo(0.25, 12);
    expect(binomialCdfAtMost(2, 1)).toBeCloseTo(0.75, 12);
    expect(binomialCdfAtMost(2, 2)).toBeCloseTo(1, 12);
    expect(binomialCdfAtMost(2, -1)).toBe(0);
  });

  it('computes the exact two-sided McNemar p-value and mirrors the pair counts', () => {
    expect(exactMcNemarP(0, 0)).toBe(1);
    expect(exactMcNemarP(1, 0)).toBe(1);
    expect(exactMcNemarP(5, 2)).toBeCloseTo(0.453125, 12);
    expect(exactMcNemarP(2, 5)).toBeCloseTo(0.453125, 12);
    expect(exactMcNemarP(12, 0)).toBeCloseTo(0.00048828125, 12);
    expect(exactMcNemarP(26, 36)).toBeCloseTo(0.252854, 5);
  });

  it('builds a Wilson interval that pins the endpoints and widens at the centre', () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
    const zero = wilsonInterval(0, 10);
    expect(zero.low).toBe(0);
    expect(zero.high).toBeCloseTo(0.2775, 3);
    const full = wilsonInterval(10, 10);
    expect(full.low).toBeCloseTo(0.7225, 3);
    expect(full.high).toBeCloseTo(1, 12);
    const half = wilsonInterval(5, 10);
    expect(half.low).toBeCloseTo(0.2366, 3);
    expect(half.high).toBeCloseTo(0.7634, 3);
  });

  it('maps the kept-share interval back to percentage points and handles an empty discordance', () => {
    expect(netInterval(0, 0, 10)).toEqual({ ciLowPp: 0, ciHighPp: 0 });
    const baseline = netInterval(26, 36, 291);
    expect(baseline.ciLowPp).toBe(-8.3188);
    expect(baseline.ciHighPp).toBe(1.847);
    const lofo = netInterval(5, 2, 291);
    expect(lofo.ciLowPp).toBe(-0.6787);
    expect(lofo.ciHighPp).toBe(2.0099);
  });

  it('evaluates the normal CDF on both signs and in the tail', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 8);
    expect(normalCdf(1.959963984540054)).toBeCloseTo(0.975, 6);
    expect(normalCdf(-1.959963984540054)).toBeCloseTo(0.025, 6);
    expect(normalCdf(8)).toBeCloseTo(1, 10);
    expect(normalCdf(-8)).toBeCloseTo(0, 10);
  });

  it('computes paired power, required pairs and the minimum detectable effect', () => {
    const q = 62 / 291;
    expect(pairedPower(456, q, 0)).toBeCloseTo(0.05, 3);
    expect(pairedPower(456, q, 1)).toBe(0.0749);
    expect(pairedPower(456, q, -3)).toBe(pairedPower(456, q, 3));
    expect(pairsForEightyPower(q, 0)).toBeNull();
    expect(pairsForEightyPower(0.5, 10)).toBe(393);
    expect(pairsForEightyPower(0.5, -10)).toBe(393);
    expect(minDetectableEffectPp(456, q)).toBe(6.0559);
  });
});

describe('the committed fixture, priced', () => {
  const input = loadFixture();
  const record = buildReadGatePower(input);

  it('recomputes the corpus and both exact arms from the committed folds', () => {
    expect(record.corpus).toEqual({
      folds: 6,
      rows: 56,
      items: 43,
      paired: 291,
      kept: 26,
      broke: 36,
      discordant: 62,
      discordantRate: 0.2131,
    });
    expect(record.arms.baseline).toEqual({
      kept: 26,
      broke: 36,
      discordant: 62,
      netPp: -3.4364,
      mcnemarP: 0.252854,
      ciLowPp: -8.3188,
      ciHighPp: 1.847,
    });
    expect(record.arms.insample).toEqual({
      kept: 12,
      broke: 0,
      discordant: 12,
      netPp: 4.1237,
      mcnemarP: 0.000488,
      ciLowPp: 2.1238,
      ciHighPp: 4.1237,
    });
    expect(record.arms.lofo).toEqual({
      kept: 5,
      broke: 2,
      discordant: 7,
      netPp: 1.0309,
      mcnemarP: 0.453125,
      ciLowPp: -0.6787,
      ciHighPp: 2.0099,
    });
  });

  it('calibrates both arms against the null and finds the in-sample gain ordinary', () => {
    expect(record.nullCalibration.insample).toEqual({
      replications: 1000,
      seed: 481,
      observedPp: 4.1237,
      meanPp: 4.9605,
      sdPp: 1.3698,
      p95Pp: 7.2165,
      exceedShare: 0.76,
    });
    expect(record.nullCalibration.lofo).toEqual({
      replications: 1000,
      seed: 481,
      observedPp: 1.0309,
      meanPp: 0.0072,
      sdPp: 0.8206,
      p95Pp: 1.3746,
      exceedShare: 0.116,
    });
  });

  it('prices the planned run and its power at the registered design', () => {
    expect(record.planned).toEqual({
      tasks: 114,
      trialsPerTask: 4,
      arms: 2,
      pairsPerArm: 456,
      trajectories: 912,
      perTrajectoryUsd: 0.00558,
      cnyPerUsd: 7.2,
      paidUsd: 5.089,
      paidCny: 36.6408,
    });
    expect(record.power.mde80Pp).toBe(6.0559);
    expect(record.power.atObservedEffectPp).toBe(0.0764);
    expect(record.power.byEffect.map((row) => [row.effectPp, row.pairs, row.power])).toEqual([
      [1, 456, 0.0749],
      [2, 456, 0.1524],
      [3, 456, 0.284],
      [5, 456, 0.638],
    ]);
    expect(record.power.requiredPairsByEffect).toEqual([
      { effectPp: 1, pairs: 16724 },
      { effectPp: 2, pairs: 4181 },
      { effectPp: 3, pairs: 1859 },
      { effectPp: 5, pairs: 669 },
    ]);
    expect(record.power.requiredPairsForObserved).toBe(15736);
    expect(record.power.requiredCnyForObserved).toBe(1264.4191);
  });

  it('files the verdict the numbers imply', () => {
    expect(record.verdict).toEqual({
      baselineHarmSignificant: false,
      insampleSignificant: true,
      lofoSignificant: false,
      insampleWithinNull: true,
      lofoWithinNull: true,
      plannedRunAdequate: false,
      dispatchRecommended: false,
    });
    expect(record.metric).toBe(READ_GATE_POWER_METRIC);
    expect(record.dimensions.map((dimension) => dimension.status)).toEqual([
      'comparable',
      'not-comparable',
      'not-comparable',
    ]);
    expect(record.limitations.length).toBeGreaterThanOrEqual(4);
  });

  it('prints the audit lines including the withheld dispatch', () => {
    const text = readGatePowerLines(record).join('\n');
    expect(text).toContain('corpus: 6 folds, 56 rows, 43 items, 291 pairs, 62 discordant');
    expect(text).toContain('baseline: -3.4364 pp (kept 26, broke 36, p 0.252854');
    expect(text).toContain('planned: 114 tasks x 4 trials x 2 arms = 912 trajectories, $5.089 / CNY 36.6408');
    expect(text).toContain('mde80 6.0559 pp');
    expect(text).toContain('dispatch recommended: FALSE');
  });

  it('passes its own check and refuses a drifted record', () => {
    expect(() => checkReadGatePower(record, input)).not.toThrow();
    const drifted = { ...record, arms: { ...record.arms, lofo: { ...record.arms.lofo, netPp: 99 } } };
    expect(() => checkReadGatePower(drifted, input)).toThrow('record drifted from inputs');
  });
});

describe('branches the committed fixture does not reach', () => {
  it('prints an undefined requirement when the lofo arm estimates no effect', () => {
    const alone = fold('only', [item('solo', 1, 0, 1)]);
    const record = buildReadGatePower(inputOf([alone]));
    expect(record.arms.lofo.netPp).toBe(0);
    expect(record.power.requiredPairsForObserved).toBeNull();
    expect(record.power.requiredCnyForObserved).toBeNull();
    expect(record.verdict.plannedRunAdequate).toBe(false);
    const text = readGatePowerLines(record).join('\n');
    expect(text).toContain('required pairs at observed lofo effect: undefined (CNY undefined)');
  });

  it('recommends a dispatch only when the run is powered and the lofo arm clears the null', () => {
    const folds = [strongFold(), strongCounterFold()];
    const powered = buildReadGatePower(
      inputOf(folds, { simulation: { replications: 4, seed: 0 } }),
    );
    expect(powered.verdict.plannedRunAdequate).toBe(true);
    expect(powered.verdict.lofoWithinNull).toBe(false);
    expect(powered.verdict.dispatchRecommended).toBe(true);
    expect(readGatePowerLines(powered).join('\n')).toContain('dispatch recommended: true');

    const insideNull = buildReadGatePower(inputOf(folds, { simulation: { replications: 4, seed: 1 } }));
    expect(insideNull.verdict.plannedRunAdequate).toBe(true);
    expect(insideNull.verdict.lofoWithinNull).toBe(true);
    expect(insideNull.verdict.dispatchRecommended).toBe(false);
  });

  it('refuses rows on the episode floor, a non-positive effect and a harm above tolerance', () => {
    const config: ReplayConfig = { minTreatmentEffect: 0.1, harmTolerance: 0.05, minEpisodes: 2 };
    const thin = item('thin', 1, 0, 1);
    const flat = item('flat', 1, 1, 2);
    const leaky = item('leaky', 3, 1, 4);
    const good = item('good', 3, 0, 4);
    const record = buildReadGatePower(
      inputOf([fold('a', [thin, flat, leaky, good]), fold('b', [thin, flat, leaky, good])], { gate: config }),
    );
    expect(record.arms.insample.kept).toBe(6);
    expect(record.arms.insample.broke).toBe(0);
    expect(record.arms.insample.discordant).toBe(6);
    expect(record.arms.lofo.kept).toBe(6);
  });

  it('sums shared item evidence across more than one other fold', () => {
    const a = fold('a', [item('k', 1, 0, 1)]);
    const b = fold('b', [item('k', 1, 0, 1)]);
    const c = fold('c', [item('k', 1, 0, 1)]);
    const record = buildReadGatePower(inputOf([a, b, c], { simulation: { replications: 2, seed: 3 } }));
    expect(record.arms.lofo.kept).toBe(3);
    expect(record.arms.lofo.broke).toBe(0);
  });

  it('keeps a caller-supplied metric and defaults otherwise', () => {
    const folds = [fold('a', [item('k', 1, 0, 1)])];
    expect(buildReadGatePower(inputOf(folds, { metric: 'custom-metric' })).metric).toBe('custom-metric');
    expect(buildReadGatePower(inputOf(folds)).metric).toBe(READ_GATE_POWER_METRIC);
  });
});

describe('validation', () => {
  const good = [fold('a', [item('k', 1, 0, 1)])];

  it('rejects a foreign schema and a non-hex digest', () => {
    expect(() => buildReadGatePower({ ...inputOf(good), schema: 'microglia.other/1' })).toThrow(/schema must be/);
    expect(() =>
      buildReadGatePower({ ...inputOf(good), source: { path: 'inline', sha256: 'nope' } }),
    ).toThrow(/sha256 hex digest/);
  });

  it('rejects empty folds and malformed fold rows', () => {
    expect(() => buildReadGatePower(inputOf([]))).toThrow(/folds must not be empty/);
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', 1, 0, 1)]), fold('a', [item('j', 1, 0, 1)])]))).toThrow(
      /duplicate fold id a/,
    );
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', 1, 0, 1)], 0)]))).toThrow(/no paired trials/);
    expect(() => buildReadGatePower(inputOf([fold('a', [], 1)]))).toThrow(/no attributed rows/);
    expect(() =>
      buildReadGatePower(inputOf([fold('a', [item('k', 1, 0, 1), item('k', 0, 1, 1)])])),
    ).toThrow(/repeats item k/);
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', 0, 0, 0)])]))).toThrow(/has no episodes/);
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', -1, 0, 2)])]))).toThrow(/negative count/);
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', 0, -1, 2)])]))).toThrow(/negative count/);
    expect(() => buildReadGatePower(inputOf([fold('a', [item('k', 3, 3, 4)])]))).toThrow(/more outcomes than episodes/);
  });

  it('rejects malformed gate, simulation and planned designs', () => {
    expect(() => buildReadGatePower(inputOf(good, { gate: { ...GATE, minEpisodes: 0 } }))).toThrow(
      /gate\.minEpisodes/,
    );
    expect(() => buildReadGatePower(inputOf(good, { gate: { ...GATE, minEpisodes: 1.5 } }))).toThrow(
      /gate\.minEpisodes/,
    );
    expect(() => buildReadGatePower(inputOf(good, { simulation: { replications: 1, seed: 1 } }))).toThrow(
      /simulation\.replications/,
    );
    expect(() => buildReadGatePower(inputOf(good, { simulation: { replications: 2.5, seed: 1 } }))).toThrow(
      /simulation\.replications/,
    );
    expect(() => buildReadGatePower(inputOf(good, { simulation: { replications: 2, seed: -1 } }))).toThrow(
      /simulation\.seed/,
    );
    expect(() => buildReadGatePower(inputOf(good, { simulation: { replications: 2, seed: 0.5 } }))).toThrow(
      /simulation\.seed/,
    );
  });

  it('rejects malformed planned runs and effect axes', () => {
    const planned = (patch: Partial<ReadGatePowerInput['planned']>): ReadGatePowerInput =>
      inputOf(good, { planned: { tasks: 114, trialsPerTask: 4, arms: 2, perTrajectoryUsd: 0.00558, cnyPerUsd: 7.2, ...patch } });
    expect(() => buildReadGatePower(planned({ tasks: 0 }))).toThrow(/planned\.tasks/);
    expect(() => buildReadGatePower(planned({ tasks: 1.5 }))).toThrow(/planned\.tasks/);
    expect(() => buildReadGatePower(planned({ trialsPerTask: 0 }))).toThrow(/planned\.trialsPerTask/);
    expect(() => buildReadGatePower(planned({ trialsPerTask: 1.5 }))).toThrow(/planned\.trialsPerTask/);
    expect(() => buildReadGatePower(planned({ arms: 1 }))).toThrow(/planned\.arms/);
    expect(() => buildReadGatePower(planned({ arms: 2.5 }))).toThrow(/planned\.arms/);
    expect(() => buildReadGatePower(planned({ perTrajectoryUsd: -0.01 }))).toThrow(/perTrajectoryUsd/);
    expect(() => buildReadGatePower(planned({ cnyPerUsd: 0 }))).toThrow(/cnyPerUsd/);
    expect(() => buildReadGatePower(inputOf(good, { effectsPp: [] }))).toThrow(/effectsPp must not be empty/);
    expect(() => buildReadGatePower(inputOf(good, { effectsPp: [1, 0] }))).toThrow(/effectsPp entries must be positive/);
  });
});

describe('checkReadGatePower', () => {
  const input = inputOf([fold('a', [item('k', 1, 0, 1)])]);
  const record = buildReadGatePower(input);

  it('rejects a schema mismatch and a malformed digest', () => {
    const wrongSchema = { ...record, schema: 'other' } as unknown as ReadGatePowerRecord;
    expect(() => checkReadGatePower(wrongSchema, input)).toThrow(/schema mismatch/);
    const badDigest = { ...record, source: { path: 'inline', sha256: 'nope' } };
    expect(() => checkReadGatePower(badDigest, input)).toThrow(/sha256 hex digest/);
  });

  it('rejects a source mismatch and a record built from other inputs', () => {
    const otherSource = { ...record, source: { path: 'inline', sha256: 'b'.repeat(64) } };
    expect(() => checkReadGatePower(otherSource, input)).toThrow(/sha256 mismatch/);
    const other = buildReadGatePower(inputOf([fold('a', [item('k', 1, 1, 2)])]));
    expect(() => checkReadGatePower(other, input)).toThrow(/record drifted from inputs/);
  });
});

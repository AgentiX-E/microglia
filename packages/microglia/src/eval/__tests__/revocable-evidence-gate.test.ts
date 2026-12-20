/**
 * Tests for the R349 revocable-evidence gate (keyed precedent lifecycle under stale-memory drift).
 *
 * The lifecycle functions are exercised on hand-built evidence streams; every aggregate verdict has
 * a dedicated perturbing fixture clone that flips it and flips replicationVerified with it.
 * Published paper figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { MicrogliaError } from '../../protocol/index.js';
import {
  REVOCABLE_EVIDENCE_GATE_SCHEMA,
  REVOCABLE_EVIDENCE_GATE_METRIC,
  PRECEDENT_STATES,
  DRIFT_METHOD_NAMES,
  STABLE_METHOD_NAMES,
  EXECUTABLE_METHOD_NAMES,
  PREFERENCE_METHOD_NAMES,
  ABLATION_METHOD_NAMES,
  SINGLE_HOP_METHOD_NAMES,
  NOISE_METHOD_NAMES,
  NOISE_LEVELS,
  SCALE_METHOD_NAMES,
  DEFAULT_LIFECYCLE_POLICY,
  DEFAULT_TRIAL_POLICY,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  isKeyConflict,
  posteriorMean,
  recentSuccessRate,
  shouldRevoke,
  promotionReady,
  trialValidationPasses,
  monotoneNonIncreasing,
  memoryPollutionIndex,
  retrieveActive,
  replayLifecycle,
  buildRevocableEvidenceGate,
  checkRevocableEvidenceGate,
  revocableEvidenceGateLines,
  type EvidenceEvent,
  type LifecyclePolicy,
  type RevocableEvidenceInput,
  type RevocableEvidenceRecord,
} from '../revocable-evidence-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/revocable-evidence-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/revocable-evidence-sources-r349.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as RevocableEvidenceInput;

function clone(): RevocableEvidenceInput {
  return JSON.parse(JSON.stringify(fixture)) as RevocableEvidenceInput;
}

function build(mutate: (input: RevocableEvidenceInput) => void = () => {}): RevocableEvidenceRecord {
  const copy = clone();
  mutate(copy);
  return buildRevocableEvidenceGate(copy);
}

function event(key: string, value: string, outcome: boolean, trialPassed?: boolean): EvidenceEvent {
  return trialPassed === undefined ? { key, value, outcome } : { key, value, outcome, trialPassed };
}

describe('revocable-evidence-gate helpers', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7)).toBe(7);
  });

  it('sha256Hex matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('ratio4 and ratePct guard zero denominators', () => {
    expect(ratio4(2, 3)).toBe(0.6667);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(19, 20)).toBe(95);
    expect(ratePct(1, 0)).toBe(0);
  });

  it('isKeyConflict requires the same key and a different value', () => {
    expect(isKeyConflict('tool.format', 'csv', 'tool.format', 'json')).toBe(true);
    expect(isKeyConflict('tool.format', 'csv', 'tool.backend', 'json')).toBe(false);
    expect(isKeyConflict('tool.format', 'csv', 'tool.format', 'csv')).toBe(false);
  });

  it('posteriorMean uses the Beta prior and accepts a custom policy', () => {
    expect(posteriorMean({ support: 3, conflict: 2 })).toBeCloseTo(4 / 7, 12);
    expect(posteriorMean({ support: 0, conflict: 0 })).toBeCloseTo(0.5, 12);
    expect(posteriorMean({ support: 1, conflict: 0 }, { ...DEFAULT_LIFECYCLE_POLICY, alpha: 2, beta: 3 })).toBeCloseTo(
      3 / 6,
      12,
    );
  });

  it('recentSuccessRate is zero for an empty window and a fraction otherwise', () => {
    expect(recentSuccessRate([])).toBe(0);
    expect(recentSuccessRate([true, false, false])).toBeCloseTo(1 / 3, 12);
  });

  it('shouldRevoke covers every clause path', () => {
    // posterior clause true, recent window too short
    expect(shouldRevoke({ support: 0, conflict: 5 }, [])).toBe(true);
    // observations too few even though the posterior is low
    expect(shouldRevoke({ support: 0, conflict: 3 }, [])).toBe(false);
    // both clauses false
    expect(shouldRevoke({ support: 10, conflict: 0 }, [true, true, true])).toBe(false);
    // recent clause true while the posterior is high
    expect(shouldRevoke({ support: 10, conflict: 0 }, [false, false, false])).toBe(true);
    // sufficient observations but posterior is not below theta
    expect(shouldRevoke({ support: 4, conflict: 1 }, [false, true, true])).toBe(false);
  });

  it('promotionReady requires enough support plus posterior or trial evidence', () => {
    expect(promotionReady({ support: 2, conflict: 0 }, DEFAULT_LIFECYCLE_POLICY)).toBe(false);
    expect(promotionReady({ support: 3, conflict: 0 })).toBe(true);
    expect(promotionReady({ support: 3, conflict: 2 }, DEFAULT_LIFECYCLE_POLICY, true)).toBe(true);
    expect(promotionReady({ support: 3, conflict: 2 }, DEFAULT_LIFECYCLE_POLICY, false)).toBe(false);
    expect(
      promotionReady({ support: 3, conflict: 0 }, { ...DEFAULT_LIFECYCLE_POLICY, thetaPromote: 0.9 }),
    ).toBe(false);
  });

  it('trialValidationPasses checks share, support success and an empty budget', () => {
    expect(trialValidationPasses({ positive: 0, of: 0, supportSuccesses: 0 })).toBe(false);
    expect(trialValidationPasses({ positive: 2, of: 3, supportSuccesses: 1 })).toBe(true);
    expect(trialValidationPasses({ positive: 2, of: 3, supportSuccesses: 1 }, DEFAULT_TRIAL_POLICY)).toBe(true);
    expect(trialValidationPasses({ positive: 1, of: 3, supportSuccesses: 1 })).toBe(false);
    expect(trialValidationPasses({ positive: 2, of: 3, supportSuccesses: 0 })).toBe(false);
  });

  it('monotoneNonIncreasing accepts flat or falling rows and rejects a rise', () => {
    expect(monotoneNonIncreasing([])).toBe(true);
    expect(monotoneNonIncreasing([95])).toBe(true);
    expect(monotoneNonIncreasing([95, 91, 88.5, 77.5])).toBe(true);
    expect(monotoneNonIncreasing([95, 91, 91, 77.5])).toBe(true);
    expect(monotoneNonIncreasing([95, 91, 88.5, 100])).toBe(false);
  });

  it('memoryPollutionIndex is positive when memory scores below no memory and zero without a base', () => {
    expect(memoryPollutionIndex(0, 0.2)).toBe(0);
    expect(memoryPollutionIndex(0.31, 0.21)).toBeCloseTo(0.1 / 0.31, 12);
    expect(memoryPollutionIndex(0.3, 0.4)).toBeLessThan(0);
  });
});

describe('revocable-evidence-gate keyed precedent lifecycle', () => {
  it('promotes a precedent only on the third support and keeps it retrievable', () => {
    const events = [event('tool.format', 'csv', true)];
    expect(replayLifecycle(events)).toMatchObject({
      active: [],
      revoked: [],
      hypotheses: [{ key: 'tool.format', value: 'csv', support: 1, conflict: 0, state: 'hypothesis' }],
    });
    const two = replayLifecycle([event('tool.format', 'csv', true), event('tool.format', 'csv', true)]);
    expect(two.active).toEqual([]);
    expect(two.hypotheses[0]?.support).toBe(2);
    const three = replayLifecycle([
      event('tool.format', 'csv', true),
      event('tool.format', 'csv', true),
      event('tool.format', 'csv', true),
    ]);
    expect(three.hypotheses).toEqual([]);
    expect(three.active).toEqual([
      { key: 'tool.format', value: 'csv', support: 3, conflict: 0, state: 'active' },
    ]);
    expect(PRECEDENT_STATES).toEqual(['hypothesis', 'active', 'revoked']);
  });

  it('revokes an active precedent after conflicting failures through the recent-success clause', () => {
    const events = [
      event('tool.format', 'csv', true),
      event('tool.format', 'csv', true),
      event('tool.format', 'csv', true),
      event('tool.format', 'csv', true),
      event('tool.format', 'json', false),
      event('tool.format', 'json', false),
    ];
    const four = replayLifecycle(events.slice(0, 4));
    expect(four.active).toEqual([
      { key: 'tool.format', value: 'csv', support: 4, conflict: 0, state: 'active' },
    ]);
    const five = replayLifecycle(events.slice(0, 5));
    expect(five.active[0]?.conflict).toBe(1);
    expect(five.revoked).toEqual([]);
    const six = replayLifecycle(events);
    expect(six.active).toEqual([]);
    expect(six.revoked).toEqual([
      { key: 'tool.format', value: 'csv', support: 4, conflict: 2, state: 'revoked' },
    ]);
    expect(six.recent['tool.format']).toEqual([true, false, false]);
    expect(retrieveActive(six, 'tool.format')).toEqual([]);
  });

  it('revokes through the posterior clause once observations and posterior both cross the floor', () => {
    const policy: LifecyclePolicy = { ...DEFAULT_LIFECYCLE_POLICY, recentFloor: 0 };
    const seed = [
      event('api.limit', '5/s', true),
      event('api.limit', '5/s', true),
      event('api.limit', '5/s', true),
    ];
    const failures = Array.from({ length: 9 }, () => event('api.limit', '10/s', false));
    const eight = replayLifecycle([...seed, ...failures.slice(0, 8)], policy);
    expect(eight.active).toEqual([
      { key: 'api.limit', value: '5/s', support: 3, conflict: 8, state: 'active' },
    ]);
    expect(eight.revoked).toEqual([]);
    const nine = replayLifecycle([...seed, ...failures], policy);
    expect(nine.active).toEqual([]);
    expect(nine.revoked).toEqual([
      { key: 'api.limit', value: '5/s', support: 3, conflict: 9, state: 'revoked' },
    ]);
  });

  it('keeps other keys untouched when one key fails', () => {
    const events = [
      event('key.a', 'v1', true),
      event('key.a', 'v1', true),
      event('key.a', 'v1', true),
      event('key.b', 'w1', false),
      event('key.b', 'w1', false),
      event('key.b', 'w1', false),
    ];
    const store = replayLifecycle(events);
    expect(store.active).toEqual([{ key: 'key.a', value: 'v1', support: 3, conflict: 0, state: 'active' }]);
    expect(store.revoked).toEqual([]);
    expect(store.recent['key.b']).toEqual([false, false, false]);
    expect(retrieveActive(store, 'key.a')).toHaveLength(1);
    expect(retrieveActive(store, 'key.b')).toEqual([]);
    expect(retrieveActive(store, 'key.z')).toEqual([]);
  });

  it('lets a contradictory successful value coexist until revocation thresholds are met', () => {
    const events = [
      event('ui.theme', 'light', true),
      event('ui.theme', 'light', true),
      event('ui.theme', 'light', true),
      event('ui.theme', 'dark', true),
      event('ui.theme', 'dark', true),
      event('ui.theme', 'dark', true),
    ];
    const store = replayLifecycle(events);
    expect(retrieveActive(store, 'ui.theme')).toEqual([
      { key: 'ui.theme', value: 'light', support: 3, conflict: 3, state: 'active' },
      { key: 'ui.theme', value: 'dark', support: 3, conflict: 0, state: 'active' },
    ]);
  });

  it('promotes a candidate through trial validation when the posterior is below threshold', () => {
    const policy: LifecyclePolicy = { ...DEFAULT_LIFECYCLE_POLICY, thetaPromote: 0.99 };
    const three = [
      event('cache.ttl', '60', true),
      event('cache.ttl', '60', true),
      event('cache.ttl', '60', true),
    ];
    const waiting = replayLifecycle(three, policy);
    expect(waiting.active).toEqual([]);
    expect(waiting.hypotheses).toEqual([
      { key: 'cache.ttl', value: '60', support: 3, conflict: 0, state: 'hypothesis' },
    ]);
    const promoted = replayLifecycle([...three, event('cache.ttl', '60', true, true)], policy);
    expect(promoted.hypotheses).toEqual([]);
    expect(promoted.active).toEqual([
      { key: 'cache.ttl', value: '60', support: 4, conflict: 0, state: 'active' },
    ]);
  });

  it('honours a proposalSupport of one and both promotion outcomes', () => {
    const eager: LifecyclePolicy = { ...DEFAULT_LIFECYCLE_POLICY, proposalSupport: 1, thetaPromote: 0.4 };
    const immediate = replayLifecycle([event('slot', 'a', true)], eager);
    expect(immediate.hypotheses).toEqual([]);
    expect(immediate.active).toEqual([{ key: 'slot', value: 'a', support: 1, conflict: 0, state: 'active' }]);

    const strict: LifecyclePolicy = { ...DEFAULT_LIFECYCLE_POLICY, proposalSupport: 1, thetaPromote: 0.9 };
    const one = replayLifecycle([event('slot', 'a', true)], strict);
    expect(one.hypotheses).toEqual([{ key: 'slot', value: 'a', support: 1, conflict: 0, state: 'hypothesis' }]);
    const two = replayLifecycle([event('slot', 'a', true), event('slot', 'a', true)], strict);
    expect(two.hypotheses).toEqual([{ key: 'slot', value: 'a', support: 2, conflict: 0, state: 'hypothesis' }]);
    const trial = replayLifecycle(
      [event('slot', 'a', true), event('slot', 'a', true), event('slot', 'a', true, true)],
      strict,
    );
    expect(trial.hypotheses).toEqual([]);
    expect(trial.active).toEqual([{ key: 'slot', value: 'a', support: 3, conflict: 0, state: 'active' }]);

    const twoPending = replayLifecycle(
      [event('slot', 'a', true), event('slot', 'b', true), event('slot', 'a', true)],
      strict,
    );
    expect(twoPending.hypotheses).toEqual([
      { key: 'slot', value: 'a', support: 2, conflict: 0, state: 'hypothesis' },
      { key: 'slot', value: 'b', support: 1, conflict: 0, state: 'hypothesis' },
    ]);
  });
});

describe('revocable-evidence-gate fixture and baseline record', () => {
  it('pins the committed source extraction ledger by sha256', () => {
    const ledger = readFileSync(SOURCES);
    expect(fixture.schema).toBe(REVOCABLE_EVIDENCE_GATE_SCHEMA);
    expect(fixture.metric).toBe(REVOCABLE_EVIDENCE_GATE_METRIC);
    expect(fixture.source.path).toBe('eval/results/history/revocable-evidence-sources-r349.json');
    expect(fixture.source.sha256).toBe(sha256Hex(ledger));
    const ledgerJson = JSON.parse(ledger.toString('utf8')) as { schema: string; reported: Record<string, unknown> };
    expect(ledgerJson.schema).toBe('microglia.source-ledger/1');
    expect(fixture.reference.reported).toEqual(ledgerJson.reported);
    expect(fixture.reference.paper).toContain('2608.07429');
  });

  it('computes every baseline reading from the committed counts', () => {
    const record = build();
    const r = record.reading;
    expect(r.lifecyclePolicy).toEqual({
      alpha: 1,
      beta: 1,
      thetaRevoke: 0.3,
      thetaPromote: 0.6,
      proposalSupport: 3,
      minObservations: 5,
      recentWindow: 3,
      recentFloor: 0.34,
    });
    expect(r.driftReversalPct).toEqual({
      appendOnly: 21,
      lastWriteWins: 21,
      noMemory: 31,
      tepa: 95,
      reactiveForgetting: 79.5,
      oracleReset: 81,
      withoutRevocation: 21,
    });
    expect(r.driftStablePct).toEqual({ appendOnly: 95, lastWriteWins: 95, noMemory: 31, tepa: 95 });
    expect(r.executablePct).toEqual({
      appendOnly: 20.5,
      lastWriteWins: 20.5,
      noMemory: 30,
      tepa: 95,
      reactiveForgetting: 79,
    });
    expect(r.preferencePct).toEqual({
      appendOnly: 14,
      lastWriteWins: 68.5,
      noMemory: 83.5,
      tepaFull: 91,
      tepaWithoutTrial: 80,
    });
    expect(r.ablationPct).toEqual({ full: 95, withoutRevocation: 21, reactiveForgetting: 79.5, oracleReset: 81 });
    expect(r.singleHopPct).toEqual({
      appendOnly: 58.3333,
      temporalRecency: 51,
      noRevocation: 63,
      lastWriteWins: 89,
      tepa: 89,
    });
    expect(r.boundaryPct).toEqual({
      multiHopTepa: 4,
      multiHopAppendOnly: 8,
      multiHopTemporal: 7,
      long32kTepa: 68,
      long262kTepa: 0,
    });
    expect(r.keyNoisePct).toEqual({
      tepa: [95, 91, 88.5, 77.5],
      appendOnly: [21, 21, 21, 21.5],
      lastWriteWins: [21, 21, 21, 21.5],
      reactiveForgetting: [79.5, 74.5, 73, 61.5],
    });
    expect(r.pollution).toEqual({ controlledAppend: 0.3226, controlledLastWrite: 0.3226, executableAppend: 0.3167 });
    expect(r.trialValidation).toEqual({ positive: 2, of: 3, supportSuccesses: 1, share: 0.6667, passes: true });
    expect(r.scalability).toEqual({
      updatePremium100kPct: 17.0909,
      updatePremium1MPct: 16.5909,
      queryRatio100k: 0.8963,
      queryRatio1M: 0.7544,
      appendBlowup100k: 3814.6806,
      appendBlowup1M: 13309.8007,
    });
    expect(r.gains).toEqual({
      reversalGainPp: 74,
      reversalOverNoMemoryPp: 64,
      executableGainPp: 74.5,
      revocationCollapsePp: 74,
      withoutRevocationSlackPp: 0,
      selectiveOverReactivePp: 15.5,
      selectiveOverOraclePp: 14,
      freshMemoryAdvantagePp: 64,
      preferenceOverNoMemoryPp: 7.5,
      preferenceOverLastWritePp: 22.5,
      preferenceTrialGainPp: 11,
      cleanParityPp: 0,
      cleanOverNoRevocationPp: 26,
      multiHopTepaMinusAppendPp: -4,
      noiseAdvantageAt20Pp: 56,
      noiseDegradationPp: 17.5,
    });
  });

  it('verifies all thirteen verdicts and the replication conjunction on the baseline', () => {
    const record = build();
    expect(record.schema).toBe(REVOCABLE_EVIDENCE_GATE_SCHEMA);
    expect(record.metric).toBe(REVOCABLE_EVIDENCE_GATE_METRIC);
    expect(record.verdict).toEqual({
      staleMemoryWorseThanNoMemory: true,
      revocationBeatsBaselines: true,
      revocationBeatsNoMemory: true,
      executableDriftReplicates: true,
      withoutRevocationCollapses: true,
      selectiveRevocationBeatsGlobalReset: true,
      freshMemoryRetainedValue: true,
      preferenceTrialValidationHelps: true,
      cleanSingleHopParity: true,
      keyNoiseDurability: true,
      boundaryMultiHopCeilingDisclosed: true,
      longContextDegradesDisclosed: true,
      lifecycleCostBounded: true,
      replicationVerified: true,
    });
    expect(record.dimensions).toHaveLength(4);
    expect(record.notes).toEqual(fixture.notes);
    expect(record.limitations.length).toBeGreaterThanOrEqual(6);
  });

  it('supports a custom metric label without changing arithmetic', () => {
    const record = build((i) => {
      (i as { metric?: string }).metric = 'custom@revocable@1';
    });
    expect(record.metric).toBe('custom@revocable@1');
    expect(revocableEvidenceGateLines(record)[0]).toBe('metric: custom@revocable@1');
  });

  it('falls back to the gate metric when the fixture omits one', () => {
    const record = build((i) => {
      delete (i as { metric?: string }).metric;
    });
    expect(record.metric).toBe(REVOCABLE_EVIDENCE_GATE_METRIC);
  });

  it('prints the full recomputable line set', () => {
    const lines = revocableEvidenceGateLines(build());
    expect(lines).toHaveLength(31);
    expect(lines[0]).toBe(`metric: ${REVOCABLE_EVIDENCE_GATE_METRIC}`);
    expect(lines).toContain('controlled reversal: append 21% lww 21% nomem 31% tepa 95% reactive 79.5% oracle 81%');
    expect(lines).toContain('pollution mpi: append 0.3226 lww 0.3226 executable 0.3167');
    expect(lines).toContain('revocation gains: vs baselines 74pp vs nomem 64pp executable 74.5pp');
    expect(lines).toContain('without revocation: 21% collapse 74pp slack 0pp');
    expect(lines).toContain(
      'global reset: reactive 79.5% oracle 81% selective over reactive 15.5pp over oracle 14pp',
    );
    expect(lines).toContain(
      'fresh memory: stable append 95% lww 95% tepa 95% nomem 31% advantage 64pp',
    );
    expect(lines).toContain(
      'preference: tepaFull 91% nomem 83.5% lww 68.5% append 14% without trial 80% trial gain 11pp',
    );
    expect(lines).toContain(
      'trial validation: positive 2/3 share 0.6667 support successes 1 passes true',
    );
    expect(lines).toContain(
      'clean single hop: tepa 89% lww 89% noRevocation 63% append 58.3333% parity 0pp gain over noRev 26pp',
    );
    expect(lines).toContain('boundary multi-hop: tepa 4% append 8% temporal 7% delta -4pp');
    expect(lines).toContain('boundary long context: 32k 68% 262k 0%');
    expect(lines).toContain('key noise tepa: 0% 95% 5% 91% 10% 88.5% 20% 77.5%');
    expect(lines).toContain('key noise append: 0% 21% 5% 21% 10% 21% 20% 21.5%');
    expect(lines).toContain('noise durability: advantage at 20% 56pp degradation 17.5pp');
    expect(lines).toContain('scalability 100k: update premium 17.0909% query ratio 0.8963');
    expect(lines).toContain(
      'scalability 1M: update premium 16.5909% query ratio 0.7544 append query blowup 13309.8007x',
    );
    expect(lines.filter((line) => line.endsWith(': true'))).toHaveLength(14);
    expect(lines[30]).toBe('replication verified: true');
  });

  it('checks a matching record and refuses a drifted or malformed one', () => {
    const record = build();
    expect(() => checkRevocableEvidenceGate(record, fixture)).not.toThrow();
    expect(() =>
      checkRevocableEvidenceGate(null as unknown as RevocableEvidenceRecord, fixture),
    ).toThrow('record schema mismatch');
    expect(() =>
      checkRevocableEvidenceGate({ ...record, schema: 'other' }, fixture),
    ).toThrow('record schema mismatch');
    const drifted = JSON.parse(JSON.stringify(record)) as RevocableEvidenceRecord;
    (drifted.verdict as { lifecycleCostBounded: boolean }).lifecycleCostBounded = false;
    expect(() => checkRevocableEvidenceGate(drifted, fixture)).toThrow('does not recompute');
  });

  it('prints FALSIFIED when a verdict is flipped', () => {
    const falsified = build((i) => {
      i.thresholds.minPollutionMpi = 0.4;
    });
    expect(revocableEvidenceGateLines(falsified)[30]).toBe('replication verified: FALSIFIED');
    expect(revocableEvidenceGateLines(falsified)).toContain('stale memory worse than no memory: false');
  });
});

describe('revocable-evidence-gate verdict perturbations', () => {
  it('flips staleMemoryWorseThanNoMemory on either pollution index', () => {
    const first = build((i) => {
      i.thresholds.minPollutionMpi = 0.4;
    });
    expect(first.verdict.staleMemoryWorseThanNoMemory).toBe(false);
    expect(first.verdict.replicationVerified).toBe(false);
    const second = build((i) => {
      i.drift.methods.noMemory.reversed = 200;
      i.thresholds.minReversalGainPp = 70;
    });
    expect(second.verdict.staleMemoryWorseThanNoMemory).toBe(true);
    expect(second.verdict.revocationBeatsBaselines).toBe(false);
  });

  it('flips revocationBeatsBaselines on the threshold, the baseline count and the no-memory comparison', () => {
    const gain = build((i) => {
      i.thresholds.minReversalGainPp = 99;
    });
    expect(gain.verdict.staleMemoryWorseThanNoMemory).toBe(true);
    expect(gain.verdict.revocationBeatsBaselines).toBe(false);
    expect(gain.verdict.replicationVerified).toBe(false);
    const baseline = build((i) => {
      i.drift.methods.lastWriteWins.reversed = 190;
    });
    expect(baseline.verdict.staleMemoryWorseThanNoMemory).toBe(false);
    const noMemory = build((i) => {
      i.thresholds.minReversalGainPp = 70;
      i.drift.methods.noMemory.reversed = 200;
    });
    expect(noMemory.reading.gains.reversalGainPp).toBe(74);
    expect(noMemory.verdict.revocationBeatsBaselines).toBe(false);
    expect(noMemory.verdict.replicationVerified).toBe(false);
  });

  it('flips revocationBeatsNoMemory and exits the replication chain there', () => {
    const record = build((i) => {
      i.thresholds.minOverNoMemoryPp = 99;
    });
    expect(record.verdict.revocationBeatsBaselines).toBe(true);
    expect(record.verdict.revocationBeatsNoMemory).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips executableDriftReplicates on each of its three operands', () => {
    const gain = build((i) => {
      i.thresholds.minExecutableGainPp = 99;
    });
    expect(gain.verdict.executableDriftReplicates).toBe(false);
    const rate = build((i) => {
      i.thresholds.minExecutableRatePct = 99;
    });
    expect(rate.verdict.executableDriftReplicates).toBe(false);
    const pollution = build((i) => {
      i.executable.methods.noMemory.reversed = 30;
    });
    expect(pollution.reading.pollution.executableAppend).toBeLessThan(0);
    expect(pollution.verdict.executableDriftReplicates).toBe(false);
    expect(pollution.verdict.revocationBeatsNoMemory).toBe(true);
    expect(pollution.verdict.replicationVerified).toBe(false);
  });

  it('flips withoutRevocationCollapses on the collapse size and the slack', () => {
    const collapse = build((i) => {
      i.thresholds.minRevocationCollapsePp = 99;
    });
    expect(collapse.verdict.withoutRevocationCollapses).toBe(false);
    const slack = build((i) => {
      i.ablations.methods.withoutRevocation.reversed = 60;
    });
    expect(slack.reading.gains.revocationCollapsePp).toBe(65);
    expect(slack.reading.gains.withoutRevocationSlackPp).toBe(9);
    expect(slack.verdict.withoutRevocationCollapses).toBe(false);
    expect(slack.verdict.executableDriftReplicates).toBe(true);
    expect(slack.verdict.replicationVerified).toBe(false);
  });

  it('flips selectiveRevocationBeatsGlobalReset on the threshold and the oracle gap', () => {
    const threshold = build((i) => {
      i.thresholds.minSelectiveOverResetPp = 99;
    });
    expect(threshold.verdict.selectiveRevocationBeatsGlobalReset).toBe(false);
    const oracle = build((i) => {
      i.drift.methods.oracleReset.reversed = 190;
    });
    expect(oracle.reading.gains.selectiveOverOraclePp).toBe(0);
    expect(oracle.verdict.selectiveRevocationBeatsGlobalReset).toBe(false);
    expect(oracle.verdict.withoutRevocationCollapses).toBe(true);
    expect(oracle.verdict.replicationVerified).toBe(false);
  });

  it('flips freshMemoryRetainedValue and exits the chain there', () => {
    const record = build((i) => {
      i.thresholds.minFreshMemoryAdvantagePp = 99;
    });
    expect(record.verdict.selectiveRevocationBeatsGlobalReset).toBe(true);
    expect(record.verdict.freshMemoryRetainedValue).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips preferenceTrialValidationHelps on each of its four operands', () => {
    const passes = build((i) => {
      i.preference.trialValidation.positive = 1;
    });
    expect(passes.reading.trialValidation.passes).toBe(false);
    expect(passes.verdict.preferenceTrialValidationHelps).toBe(false);
    const trialGain = build((i) => {
      i.preference.methods.tepaWithoutTrial.reversed = 185;
    });
    expect(trialGain.reading.gains.preferenceTrialGainPp).toBe(-1.5);
    expect(trialGain.verdict.preferenceTrialValidationHelps).toBe(false);
    const lastWrite = build((i) => {
      i.preference.methods.lastWriteWins.reversed = 170;
    });
    expect(lastWrite.reading.gains.preferenceOverLastWritePp).toBe(6);
    expect(lastWrite.verdict.preferenceTrialValidationHelps).toBe(false);
    const noMemory = build((i) => {
      i.preference.methods.noMemory.reversed = 200;
    });
    expect(noMemory.reading.gains.preferenceOverNoMemoryPp).toBe(-9);
    expect(noMemory.verdict.preferenceTrialValidationHelps).toBe(false);
    expect(noMemory.verdict.freshMemoryRetainedValue).toBe(true);
    expect(noMemory.verdict.replicationVerified).toBe(false);
  });

  it('flips cleanSingleHopParity on parity and gain over no-revocation', () => {
    const parity = build((i) => {
      i.singleHop.methods.tepa.matched = 270;
    });
    expect(parity.reading.gains.cleanParityPp).toBe(1);
    expect(parity.verdict.cleanSingleHopParity).toBe(false);
    const gain = build((i) => {
      i.singleHop.methods.noRevocation.matched = 267;
    });
    expect(gain.reading.gains.cleanOverNoRevocationPp).toBe(0);
    expect(gain.verdict.cleanSingleHopParity).toBe(false);
    expect(gain.verdict.preferenceTrialValidationHelps).toBe(true);
    expect(gain.verdict.replicationVerified).toBe(false);
  });

  it('flips keyNoiseDurability on advantage, degradation and monotonicity', () => {
    const advantage = build((i) => {
      i.thresholds.minNoiseAdvantagePp = 99;
    });
    expect(advantage.verdict.keyNoiseDurability).toBe(false);
    const degradation = build((i) => {
      i.keyNoise.methods.tepa = [200, 182, 177, 155];
    });
    expect(degradation.reading.gains.noiseDegradationPp).toBe(22.5);
    expect(degradation.verdict.keyNoiseDurability).toBe(false);
    const spike = build((i) => {
      i.keyNoise.methods.tepa = [190, 182, 177, 200];
    });
    expect(spike.reading.gains.noiseDegradationPp).toBe(-5);
    expect(spike.reading.gains.noiseAdvantageAt20Pp).toBe(78.5);
    expect(spike.verdict.keyNoiseDurability).toBe(false);
    expect(spike.verdict.cleanSingleHopParity).toBe(true);
    expect(spike.verdict.replicationVerified).toBe(false);
  });

  it('flips boundaryMultiHopCeilingDisclosed on delta and the multi-hop rate', () => {
    const delta = build((i) => {
      i.boundary.multiHop.tepa = 10;
    });
    expect(delta.reading.gains.multiHopTepaMinusAppendPp).toBe(2);
    expect(delta.verdict.boundaryMultiHopCeilingDisclosed).toBe(false);
    const rate = build((i) => {
      i.boundary.multiHop.tepa = 20;
      i.boundary.multiHop.appendOnly = 40;
    });
    expect(rate.reading.gains.multiHopTepaMinusAppendPp).toBe(-20);
    expect(rate.verdict.boundaryMultiHopCeilingDisclosed).toBe(false);
    expect(rate.verdict.keyNoiseDurability).toBe(true);
    expect(rate.verdict.replicationVerified).toBe(false);
  });

  it('flips longContextDegradesDisclosed on each of its three operands', () => {
    const floor = build((i) => {
      i.thresholds.minLongContextRatePct = 99;
    });
    expect(floor.verdict.longContextDegradesDisclosed).toBe(false);
    const ceiling = build((i) => {
      i.boundary.longContext32k.tepa = 90;
    });
    expect(ceiling.verdict.longContextDegradesDisclosed).toBe(false);
    const far = build((i) => {
      i.boundary.longContext262k.tepa = 5;
    });
    expect(far.verdict.longContextDegradesDisclosed).toBe(false);
    expect(far.verdict.boundaryMultiHopCeilingDisclosed).toBe(true);
    expect(far.verdict.replicationVerified).toBe(false);
  });

  it('flips lifecycleCostBounded on each of its five operands', () => {
    const premium100k = build((i) => {
      i.thresholds.maxUpdateCostPremiumPct = 10;
    });
    expect(premium100k.verdict.lifecycleCostBounded).toBe(false);
    const premium1M = build((i) => {
      i.scalability.at1M.tepaLifecycle.update = 0.6;
    });
    expect(premium1M.reading.scalability.updatePremium1MPct).toBe(36.3636);
    expect(premium1M.verdict.lifecycleCostBounded).toBe(false);
    const query100k = build((i) => {
      i.thresholds.maxQueryCostRatio = 0.8;
    });
    expect(query100k.verdict.lifecycleCostBounded).toBe(false);
    const query1M = build((i) => {
      i.thresholds.maxQueryCostRatio = 0.77;
      i.scalability.at100k.tepaLifecycle.query = 0.18;
      i.scalability.at1M.tepaLifecycle.query = 0.4;
    });
    expect(query1M.reading.scalability.queryRatio100k).toBe(0.7469);
    expect(query1M.reading.scalability.queryRatio1M).toBe(1.0025);
    expect(query1M.verdict.lifecycleCostBounded).toBe(false);
    const blowup = build((i) => {
      i.scalability.at1M.appendScan.query = 3;
    });
    expect(blowup.reading.scalability.appendBlowup1M).toBe(9.9668);
    expect(blowup.verdict.lifecycleCostBounded).toBe(false);
    expect(blowup.verdict.longContextDegradesDisclosed).toBe(true);
    expect(blowup.verdict.replicationVerified).toBe(false);
  });
});

describe('revocable-evidence-gate validation', () => {
  it('rejects a non-object input and a wrong schema', () => {
    expect(() => buildRevocableEvidenceGate(null as unknown as RevocableEvidenceInput)).toThrow();
    expect(() => build((i) => { (i as { schema: string }).schema = 'x'; })).toThrow();
  });

  it('rejects a malformed source block', () => {
    expect(() => build((i) => { (i as { source: unknown }).source = []; })).toThrow();
    expect(() => build((i) => { i.source.path = ''; })).toThrow();
    expect(() => build((i) => { (i.source as { path: unknown }).path = 5; })).toThrow();
    expect(() => build((i) => { (i.source as { sha256: unknown }).sha256 = 5; })).toThrow();
    expect(() => build((i) => { i.source.sha256 = 'zz'; })).toThrow();
  });

  it('rejects malformed reference, thresholds and reported blocks', () => {
    expect(() => build((i) => { (i as { reference: unknown }).reference = []; })).toThrow();
    expect(() => build((i) => { (i as { thresholds: unknown }).thresholds = []; })).toThrow();
    expect(() => build((i) => { i.reference.note = ''; })).toThrow();
    expect(() => build((i) => { i.reference.paper = ''; })).toThrow();
    expect(() => build((i) => { (i.reference as { reported: unknown }).reported = []; })).toThrow();
  });

  it('rejects each malformed threshold', () => {
    for (const key of Object.keys(fixture.thresholds)) {
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = -1; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = Number.NaN; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, unknown>)[key] = '1'; })).toThrow();
    }
  });

  it('rejects a malformed lifecycle policy', () => {
    expect(() => build((i) => { (i as { lifecycle: unknown }).lifecycle = []; })).toThrow();
    expect(() => build((i) => { (i.lifecycle as { alpha: unknown }).alpha = 'x'; })).toThrow();
    expect(() => build((i) => { i.lifecycle.thetaRevoke = -1; })).toThrow();
    expect(() => build((i) => { i.lifecycle.trialBudget = 0; })).toThrow();
    expect(() => build((i) => { i.lifecycle.trialBudget = 2.5; })).toThrow();
    expect(() => build((i) => { (i.lifecycle as { trialBudget: unknown }).trialBudget = '3'; })).toThrow();
    expect(() => build((i) => { i.lifecycle.trialPositiveShare = -1; })).toThrow();
    expect(() => build((i) => { i.lifecycle.trialSupportSuccesses = 4; })).toThrow();
  });

  it('rejects malformed count-table groups and readings', () => {
    expect(() => build((i) => { (i as { drift: unknown }).drift = []; })).toThrow();
    expect(() => build((i) => { i.drift.of = 0; })).toThrow();
    expect(() => build((i) => { i.drift.of = 2.5; })).toThrow();
    expect(() => build((i) => { (i.drift as { of: unknown }).of = '200'; })).toThrow();
    expect(() => build((i) => { (i.drift as { methods: unknown }).methods = []; })).toThrow();
    expect(() =>
      build((i) => { delete (i.drift.methods as unknown as Record<string, unknown>).tepa; }),
    ).toThrow();
    expect(() => build((i) => { i.drift.methods.appendOnly.reversed = -1; })).toThrow();
    expect(() => build((i) => { i.drift.methods.lastWriteWins.reversed = 201; })).toThrow();
    expect(() => build((i) => { i.drift.methods.noMemory.reversed = 1.5; })).toThrow();
    expect(() =>
      build((i) => { (i.drift.methods.reactiveForgetting as { reversed: unknown }).reversed = 'x'; }),
    ).toThrow();
    expect(() => build((i) => { (i.drift as { stable: unknown }).stable = []; })).toThrow();
    expect(() =>
      build((i) => { delete (i.drift.stable.methods as unknown as Record<string, unknown>).tepa; }),
    ).toThrow();
    expect(() => build((i) => { i.drift.stable.methods.appendOnly.solved = 300; })).toThrow();
    expect(() => build((i) => { (i as { executable: unknown }).executable = []; })).toThrow();
    expect(() => build((i) => { (i.preference as { trialValidation: unknown }).trialValidation = []; })).toThrow();
    expect(() => build((i) => { i.preference.trialValidation.of = 0; })).toThrow();
    expect(() => build((i) => { i.preference.trialValidation.positive = 4; })).toThrow();
    expect(() => build((i) => { i.preference.trialValidation.supportSuccesses = -1; })).toThrow();
    expect(() => build((i) => { (i.ablations as { methods: unknown }).methods = []; })).toThrow();
    expect(() => build((i) => { (i as { singleHop: unknown }).singleHop = []; })).toThrow();
  });

  it('rejects each malformed boundary block', () => {
    expect(() => build((i) => { (i as { boundary: unknown }).boundary = []; })).toThrow();
    expect(() => build((i) => { i.boundary.of = 0; })).toThrow();
    expect(() => build((i) => { (i.boundary as { multiHop: unknown }).multiHop = []; })).toThrow();
    expect(() => build((i) => { i.boundary.multiHop.tepa = -1; })).toThrow();
    expect(() => build((i) => { i.boundary.multiHop.appendOnly = 101; })).toThrow();
    expect(() => build((i) => { (i.boundary.multiHop as { temporalRecency: unknown }).temporalRecency = 'x'; })).toThrow();
    expect(() => build((i) => { (i.boundary as { longContext32k: unknown }).longContext32k = []; })).toThrow();
    expect(() => build((i) => { i.boundary.longContext32k.tepa = 200; })).toThrow();
    expect(() => build((i) => { (i.boundary as { longContext262k: unknown }).longContext262k = []; })).toThrow();
    expect(() => build((i) => { i.boundary.longContext262k.tepa = 1.5; })).toThrow();
  });

  it('rejects each malformed key-noise block', () => {
    expect(() => build((i) => { (i as { keyNoise: unknown }).keyNoise = []; })).toThrow();
    expect(() => build((i) => { (i.keyNoise as { levels: unknown }).levels = 'x'; })).toThrow();
    expect(() => build((i) => { (i.keyNoise as { levels: number[] }).levels = [0, 5, 10]; })).toThrow();
    expect(() => build((i) => { (i.keyNoise as { levels: number[] }).levels = [0, 5, 10, 30]; })).toThrow();
    expect(() => build((i) => { i.keyNoise.of = 0; })).toThrow();
    expect(() => build((i) => { (i.keyNoise as { methods: unknown }).methods = []; })).toThrow();
    expect(() =>
      build((i) => { (i.keyNoise.methods as unknown as Record<string, unknown>).tepa = 190; }),
    ).toThrow();
    expect(() => build((i) => { (i.keyNoise.methods as unknown as Record<string, number[]>).tepa = [190, 182, 177]; })).toThrow();
    expect(() =>
      build((i) => { (i.keyNoise.methods as unknown as Record<string, number[]>).appendOnly = [42, 42, 42, -1]; }),
    ).toThrow();
    expect(() =>
      build((i) => { (i.keyNoise.methods as unknown as Record<string, number[]>).lastWriteWins = [42, 42, 42, 201]; }),
    ).toThrow();
    expect(() =>
      build((i) => { (i.keyNoise.methods as unknown as Record<string, number[]>).reactiveForgetting = [159, 149, 146, 1.5]; }),
    ).toThrow();
  });

  it('rejects each malformed scalability block', () => {
    expect(() => build((i) => { (i as { scalability: unknown }).scalability = []; })).toThrow();
    expect(() => build((i) => { (i.scalability as { at100k: unknown }).at100k = []; })).toThrow();
    expect(() => build((i) => { (i.scalability as { at1M: unknown }).at1M = []; })).toThrow();
    expect(() =>
      build((i) => { (i.scalability.at100k as unknown as Record<string, unknown>).appendScan = []; }),
    ).toThrow();
    expect(() =>
      build((i) => { (i.scalability.at1M.lastWriteWins as { update: unknown }).update = 'x'; }),
    ).toThrow();
    expect(() => build((i) => { i.scalability.at1M.lastWriteWins.update = Number.POSITIVE_INFINITY; })).toThrow();
    expect(() => build((i) => { i.scalability.at1M.lastWriteWins.update = 0; })).toThrow();
    expect(() => build((i) => { i.scalability.at1M.lastWriteWins.query = -1; })).toThrow();
    expect(() => build((i) => { (i.scalability.at100k.appendScan as { query: unknown }).query = 'x'; })).toThrow();
  });

  it('rejects malformed notes and leaks a domain-specific word', () => {
    expect(() => build((i) => { (i as { notes: unknown }).notes = 'x'; })).toThrow();
    expect(() => build((i) => { (i.notes as unknown as unknown[])[0] = 5; })).toThrow();
    expect(() => build((i) => { (i.notes as unknown as string[])[0] = ''; })).toThrow();
    expect(() => build((i) => { (i.notes as unknown as string[])[0] = 'nl2sql query log'; })).toThrow(MicrogliaError);
    try {
      build((i) => { (i.notes as unknown as string[])[0] = 'select * from x'; });
      expect.unreachable('domain word must throw');
    } catch (error) {
      expect(error).toBeInstanceOf(MicrogliaError);
      expect((error as MicrogliaError).code).toBe('MG_E_CONFIG');
    }
  });

  it('keeps the exported constant lists aligned with the fixture tables', () => {
    expect(DRIFT_METHOD_NAMES).toEqual(Object.keys(fixture.drift.methods));
    expect(STABLE_METHOD_NAMES).toEqual(Object.keys(fixture.drift.stable.methods));
    expect(EXECUTABLE_METHOD_NAMES).toEqual(Object.keys(fixture.executable.methods));
    expect(PREFERENCE_METHOD_NAMES).toEqual(Object.keys(fixture.preference.methods));
    expect(ABLATION_METHOD_NAMES).toEqual(Object.keys(fixture.ablations.methods));
    expect(SINGLE_HOP_METHOD_NAMES).toEqual(Object.keys(fixture.singleHop.methods));
    expect(NOISE_METHOD_NAMES).toEqual(Object.keys(fixture.keyNoise.methods));
    expect(NOISE_LEVELS).toEqual(fixture.keyNoise.levels);
    expect(SCALE_METHOD_NAMES).toEqual(Object.keys(fixture.scalability.at100k));
  });
});

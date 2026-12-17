/**
 * Tests for the R344 bounded-retention gate (TraceRetain replay).
 *
 * TDD: these tests were written before the module. Every verdict has a dedicated
 * perturbing input that flips it and flips replicationVerified with it; pure
 * arithmetic is recomputed from the fixture, never read from a stored number.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  BOUNDED_RETENTION_GATE_SCHEMA,
  BOUNDED_RETENTION_GATE_METRIC,
  round4,
  sha256Hex,
  featureVector,
  retentionScore,
  evictLowest,
  fifoRetained,
  precisionDrop,
  signTestTwoSided,
  wilsonInterval,
  capacityRatio,
  buildBoundedRetentionGate,
  checkBoundedRetentionGate,
  boundedRetentionGateLines,
  type BoundedRetentionInput,
  type BoundedRetentionRecord,
  type MemoryEntry,
} from '../bounded-retention-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/bounded-retention-gate.json');
const R323 = resolve(here, '../../../../../eval/results/history/alfworld-r323-reading.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as BoundedRetentionInput;

function clone(): BoundedRetentionInput {
  return JSON.parse(JSON.stringify(fixture)) as BoundedRetentionInput;
}
function mem(id: string, patch: Partial<MemoryEntry>): MemoryEntry {
  const base = fixture.memories.find((m) => m.id === id)!;
  return { ...base, ...patch };
}

describe('bounded-retention-gate pure arithmetic', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(1)).toBe(1);
  });

  it('sha256Hex matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('feature vector maps a successful specific frequent memory high and a failed distractor low', () => {
    const fv = featureVector(fixture.memories[0]!, 8);
    expect(fv.success).toBe(1);
    expect(fv.recency).toBe(0.1); // 1 - age 0.9
    expect(fv.specificity).toBe(0.9);
    expect(fv.lowRedundancy).toBe(0.9); // 1 - redundancy 0.1
    expect(fv.similarity).toBe(0.6);
    const distractor = featureVector(fixture.memories[2]!, 8);
    expect(distractor.success).toBe(0);
    expect(distractor.lowRedundancy).toBe(0.1);
  });

  it('feature vector guards a zero or single access-count bank', () => {
    const fv = featureVector(mem('m1', { accessCount: 0 }), 0);
    expect(Number.isFinite(fv.logFrequency)).toBe(true);
    expect(fv.logFrequency).toBe(0);
  });

  it('retention score is the weight dot product, rounded', () => {
    const fv = featureVector(fixture.memories[1]!, 8);
    expect(retentionScore(fv, fixture.weights)).toBe(0.8925);
  });

  it('retention score rejects a weight vector of the wrong length', () => {
    const fv = featureVector(fixture.memories[0]!, 8);
    expect(() => retentionScore(fv, [1, 2])).toThrow();
  });

  it('evictLowest removes the lowest-scoring entries down to capacity', () => {
    const r = evictLowest(fixture.memories, fixture.weights, 2);
    expect(r.retained.sort()).toEqual(['m1', 'm2']);
    expect(r.evicted.sort()).toEqual(['m3', 'm4']);
  });

  it('evictLowest keeps everyone when capacity exceeds the bank', () => {
    const r = evictLowest(fixture.memories, fixture.weights, 10);
    expect(r.evicted).toEqual([]);
    expect(r.retained).toHaveLength(4);
  });

  it('evictLowest removes everyone at capacity zero', () => {
    const r = evictLowest(fixture.memories, fixture.weights, 0);
    expect(r.retained).toEqual([]);
    expect(r.evicted).toHaveLength(4);
  });

  it('fifoRetained keeps the first entries in insertion order', () => {
    expect(fifoRetained(fixture.insertionOrder, 2)).toEqual(['m3', 'm4']);
  });

  it('precisionDrop is clean minus noisy in percentage points', () => {
    expect(precisionDrop({ clean: 16.9, noisy: 16.6 })).toBe(0.3);
    expect(precisionDrop({ clean: 15.8, noisy: 3.8 })).toBe(12);
  });

  it('signTestTwoSided matches the exact two-sided binomial p', () => {
    expect(signTestTwoSided(10, 1)).toBe(0.0117);
    expect(signTestTwoSided(8, 2)).toBe(0.1094);
    expect(signTestTwoSided(11, 2)).toBe(0.0225);
  });

  it('signTestTwoSided is symmetric and bounded in [0,1]', () => {
    expect(signTestTwoSided(1, 10)).toBe(signTestTwoSided(10, 1));
    expect(signTestTwoSided(0, 0)).toBe(1);
    expect(signTestTwoSided(5, 5)).toBeLessThanOrEqual(1);
  });

  it('signTestTwoSided rejects negative counts', () => {
    expect(() => signTestTwoSided(-1, 2)).toThrow();
  });

  it('wilsonInterval matches the committed held-out figures', () => {
    const hi = wilsonInterval(49, 50);
    expect(hi.low).toBe(0.895);
    expect(hi.high).toBe(0.9965);
    const lo = wilsonInterval(39, 50);
    expect(lo.low).toBe(0.6476);
    expect(lo.high).toBe(0.8725);
  });

  it('wilsonInterval bounds extreme counts and rejects invalid n', () => {
    expect(wilsonInterval(0, 10).low).toBe(0);
    expect(wilsonInterval(10, 10).high).toBe(1);
    expect(() => wilsonInterval(11, 10)).toThrow();
    expect(() => wilsonInterval(1, 0)).toThrow();
  });

  it('capacityRatio is unbounded over bounded', () => {
    expect(capacityRatio(400, 50)).toBe(8);
    expect(() => capacityRatio(400, 0)).toThrow();
  });
});

describe('bounded-retention-gate build and verdicts', () => {
  it('builds a fully replicated record from the fixture', () => {
    const r = buildBoundedRetentionGate(fixture);
    expect(r.schema).toBe(BOUNDED_RETENTION_GATE_SCHEMA);
    expect(r.metric).toBe(BOUNDED_RETENTION_GATE_METRIC);
    expect(r.verdict.replicationVerified).toBe(true);
    for (const [k, v] of Object.entries(r.verdict)) {
      if (k === 'replicationVerified') continue;
      expect(v, k).toBe(true);
    }
  });

  it('records the eviction and the similarity inversion', () => {
    const r = buildBoundedRetentionGate(fixture);
    expect(r.eviction.retained.sort()).toEqual(['m1', 'm2']);
    expect(r.eviction.evicted.sort()).toEqual(['m3', 'm4']);
    expect(r.eviction.fifoRetained).toEqual(['m3', 'm4']);
    expect(r.eviction.similarityLeader).toBe('m3');
    expect(r.eviction.scoreLeader).toBe('m2');
  });

  it('recomputes precision drops, sign p-values and capacity ratio', () => {
    const r = buildBoundedRetentionGate(fixture);
    expect(r.retrieval.dropPp.unbounded).toBe(7.8);
    expect(r.retrieval.dropPp.fifoK50).toBe(12);
    expect(r.retrieval.dropPp.traceCemK50).toBe(0.3);
    expect(r.significance.p.traceCemK50).toBe(0.0117);
    expect(r.significance.p.fifoK50).toBe(0.1094);
    expect(r.efficiency.capacityRatio).toBe(8);
  });

  it('FLIP similarityTrapProven: make the distractor the least similar', () => {
    const input = clone();
    const ms = input.memories.find((m) => m.id === 'm3')!;
    ms.similarity = 0.01;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.similarityTrapProven).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP retentionEvictsDistractors: raise distractor utility above a useful memory', () => {
    const input = clone();
    input.memories.find((m) => m.id === 'm3')!.utility = 1;
    input.memories.find((m) => m.id === 'm3')!.success = true;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.retentionEvictsDistractors).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP fifoKeepsDistractors: put useful memories first in insertion order', () => {
    const input = clone();
    input.insertionOrder = ['m1', 'm2', 'm3', 'm4'];
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.fifoKeepsDistractors).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP cacheCollapseExceedsRetention: flatten the FIFO drop', () => {
    const input = clone();
    input.measurement.precisionP5.fifoK50.noisy = 15;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.cacheCollapseExceedsRetention).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP unboundedDegrades: remove the unbounded drop', () => {
    const input = clone();
    input.measurement.precisionP5.unbounded.noisy = 20.2;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.unboundedDegrades).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP retentionPrecisionStable: collapse the TraceRetain-CEM precision', () => {
    const input = clone();
    input.measurement.precisionP5.traceCemK50.noisy = 10;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.retentionPrecisionStable).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP significanceOnlyForRetention: make the FIFO sign test significant', () => {
    const input = clone();
    input.measurement.signTests.fifoK50 = { gained: 14, lost: 1 };
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.significanceOnlyForRetention).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP boundedCutsFootprint: shrink the unbounded bank', () => {
    const input = clone();
    input.measurement.capacity.unboundedAt100 = 50;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.boundedCutsFootprint).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP heldOutTransfer: tie held-out memory with no memory', () => {
    const input = clone();
    input.measurement.heldOut.traceCemK50.solved = 39;
    const v = buildBoundedRetentionGate(input).verdict;
    expect(v.heldOutTransfer).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

describe('bounded-retention-gate validation, check and lines', () => {
  it('rejects a wrong schema', () => {
    const input = clone();
    (input as { schema: string }).schema = 'x';
    expect(() => buildBoundedRetentionGate(input)).toThrow();
  });

  it('rejects a malformed source sha256', () => {
    const input = clone();
    input.source.sha256 = 'zzz';
    expect(() => buildBoundedRetentionGate(input)).toThrow();
  });

  it('rejects a domain-specific schema (directive 7/8)', () => {
    const input = clone();
    (input as unknown as { reference: { note: string } }).reference.note = 'select * from a text2chart table';
    expect(() => buildBoundedRetentionGate(input)).toThrow();
  });

  it('rejects unknown memory ids in insertion order and duplicate ids', () => {
    const a = clone();
    a.insertionOrder = ['m1', 'ghost'];
    expect(() => buildBoundedRetentionGate(a)).toThrow();
    const b = clone();
    b.insertionOrder = ['m1', 'm1', 'm3', 'm4'];
    expect(() => buildBoundedRetentionGate(b)).toThrow();
  });

  it('source sha256 matches the committed real R323 artefact', () => {
    const bytes = readFileSync(R323);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.source.sha256);
  });

  it('check accepts a byte-exact record and refuses a drifted one', () => {
    const input = clone();
    const record = buildBoundedRetentionGate(input);
    expect(() => checkBoundedRetentionGate(record, input)).not.toThrow();
    const drift = JSON.parse(JSON.stringify(record)) as BoundedRetentionRecord;
    (drift.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkBoundedRetentionGate(drift, input)).toThrow();
  });

  it('check refuses a null or wrong-schema record', () => {
    const input = clone();
    expect(() => checkBoundedRetentionGate(null as unknown as BoundedRetentionRecord, input)).toThrow();
    const bad = buildBoundedRetentionGate(input);
    (bad as { schema: string }).schema = 'x';
    expect(() => checkBoundedRetentionGate(bad, input)).toThrow();
  });

  it('lines report the decision and every verdict', () => {
    const lines = boundedRetentionGateLines(buildBoundedRetentionGate(fixture));
    const text = lines.join('\n');
    expect(text).toContain('metric: bounded-retention@traceretain-similarity-not-utility@1');
    expect(text).toContain('similarity leader: m3');
    expect(text).toContain('retention retained: m1,m2');
    expect(text).toContain('fifo retained: m3,m4');
    expect(text).toContain('replication verified: true');
    expect(lines.filter((l) => l.endsWith(': true')).length).toBeGreaterThanOrEqual(9);
  });

  it('lines mark a falsified gate', () => {
    const input = clone();
    input.measurement.precisionP5.unbounded.noisy = 20.2;
    const lines = boundedRetentionGateLines(buildBoundedRetentionGate(input));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });

  it('honours an explicit custom metric', () => {
    const input = clone();
    input.metric = 'custom@bounded-retention@1';
    expect(buildBoundedRetentionGate(input).metric).toBe('custom@bounded-retention@1');
  });

  it('falls back to the default metric when none is supplied', () => {
    const input = clone();
    delete (input as { metric?: string }).metric;
    expect(buildBoundedRetentionGate(input).metric).toBe(BOUNDED_RETENTION_GATE_METRIC);
  });
});

describe('bounded-retention-gate validation boundaries', () => {
  it('featureVector rejects a non-integer or negative accessCount and maxAccess', () => {
    expect(() => featureVector(mem('m1', { accessCount: -1 }), 8)).toThrow();
    expect(() => featureVector(mem('m1', { accessCount: 1.5 }), 8)).toThrow();
    expect(() => featureVector(fixture.memories[0]!, -1)).toThrow();
    expect(() => featureVector(fixture.memories[0]!, 1.5)).toThrow();
  });

  it('featureVector rejects an out-of-range feature', () => {
    expect(() => featureVector(mem('m1', { specificity: 1.1 }), 8)).toThrow();
    expect(() => featureVector(mem('m1', { age: -0.1 }), 8)).toThrow();
  });

  it('retentionScore rejects a non-finite weight', () => {
    const fv = featureVector(fixture.memories[0]!, 8);
    expect(() => retentionScore(fv, [NaN, 0, 0, 0, 0, 0, 0])).toThrow();
  });

  it('evictLowest rejects a bad capacity and an empty bank', () => {
    expect(() => evictLowest(fixture.memories, fixture.weights, -1)).toThrow();
    expect(() => evictLowest(fixture.memories, fixture.weights, 1.5)).toThrow();
    expect(() => evictLowest([], fixture.weights, 2)).toThrow();
  });

  it('evictLowest breaks score ties by id', () => {
    const tied: MemoryEntry[] = [
      mem('m2', { id: 'b' }),
      mem('m2', { id: 'a' }),
    ];
    const r = evictLowest(tied, fixture.weights, 1);
    expect(r.retained).toEqual(['a']);
    expect(r.evicted).toEqual(['b']);
  });

  it('fifoRetained rejects a bad capacity and an empty order', () => {
    expect(() => fifoRetained(fixture.insertionOrder, -1)).toThrow();
    expect(() => fifoRetained([], 2)).toThrow();
  });

  it('precisionDrop rejects a non-finite reading', () => {
    expect(() => precisionDrop({ clean: NaN, noisy: 1 })).toThrow();
  });

  it('finite/rate/nonEmpty helpers reject wrong types through the schema', () => {
    const a = clone();
    (a as unknown as { source: { path: number } }).source.path = 123;
    expect(() => buildBoundedRetentionGate(a)).toThrow();
    const b = clone();
    b.thresholds.significanceAlpha = 2;
    expect(() => buildBoundedRetentionGate(b)).toThrow();
    const c = clone();
    c.thresholds.significanceAlpha = NaN;
    expect(() => buildBoundedRetentionGate(c)).toThrow();
  });

  it('validate rejects bad weights, capacity and memories', () => {
    const a = clone();
    (a as unknown as { weights: number[] }).weights = [1, 2];
    expect(() => buildBoundedRetentionGate(a)).toThrow();
    const b = clone();
    (b as unknown as { capacity: number }).capacity = -1;
    expect(() => buildBoundedRetentionGate(b)).toThrow();
    const c = clone();
    (c as unknown as { memories: unknown[] }).memories = [];
    expect(() => buildBoundedRetentionGate(c)).toThrow();
  });

  it('validate rejects a duplicate memory id in the bank', () => {
    const input = clone();
    input.memories = [...input.memories, mem('m1', { id: 'm1' })];
    expect(() => buildBoundedRetentionGate(input)).toThrow();
  });

  it('validate rejects an insertionOrder that repeats an id', () => {
    const input = clone();
    input.insertionOrder = ['m1', 'm1', 'm3', 'm4'];
    expect(() => buildBoundedRetentionGate(input)).toThrow(/repeats/);
  });

  it('validate rejects a missing precision and a missing sign test', () => {
    const a = clone();
    delete (a.measurement.precisionP5 as Record<string, unknown>)['fifoK50'];
    expect(() => buildBoundedRetentionGate(a)).toThrow();
    const b = clone();
    delete (b.measurement.signTests as Record<string, unknown>)['fifoK50'];
    expect(() => buildBoundedRetentionGate(b)).toThrow();
  });

  it('validate rejects a bad sign count', () => {
    const a = clone();
    a.measurement.signTests.fifoK50 = { gained: -1, lost: 2 };
    expect(() => buildBoundedRetentionGate(a)).toThrow();
  });

  it('validate rejects a malformed held-out block', () => {
    const a = clone();
    delete (a.measurement.heldOut as Record<string, unknown>)['traceCemK50'];
    expect(() => buildBoundedRetentionGate(a)).toThrow();
    const b = clone();
    b.measurement.heldOut.traceCemK50 = { solved: 51, of: 50 };
    expect(() => buildBoundedRetentionGate(b)).toThrow();
  });
});

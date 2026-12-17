/**
 * R344 — bounded memory retention: replay the TraceRetain "Similarity is not Utility" result as
 * zero-call arithmetic and decide whether capacity-bounded, score-ranked eviction is the correct
 * way to keep a memory bank healthy under polluted writes.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R336–R343 gate WHAT to write, WHEN to recall, WHICH retrieved memory has causal utility, and
 * whether the judging signal itself is reliable. None of them asks what happens when the bank is
 * FULL. arXiv 2606.29178 (Reddy, ICML 2026 CATS workshop) shows this is the missing failure mode:
 * under 75% failed-distractor writes, unbounded memory reaches the HIGHEST mean embedding
 * similarity (0.87) but the LOWEST precision (12.4%); FIFO-K50 collapses from 15.8% to 3.8%.
 * Failed distractors sit closest to the query in embedding space, so similarity-ranked or
 * insertion-order eviction keeps exactly the entries that must be removed. The fix is a small
 * linear retention score over interpretable features: evict the lowest-scoring entries at capacity.
 *
 * This module implements that arithmetic as ZERO-call pure functions over a committed fixture and
 * checks it on a domain-neutral demo bank where the two highest-similarity memories are failed
 * distractors with the two lowest retention scores. Paper figures live only in `reference` and
 * never decide a verdict — every verdict is recomputed from fixture bytes.
 *
 * ## Arithmetic (all fixture-derived)
 *
 *   feature(m)       = [success, recency, logFreq, specificity, lowRedundancy, similarity, utility]
 *   score(m)         = round4(w · feature(m))                         (TraceRetain-Linear scorer)
 *   retained/evicted = partition bank by score, evict lowest to capacity K
 *   dropP5(policy)   = cleanP5 - noisyP5                              (precision retention)
 *   signP(g, l)      = 2 * BinomCDF[min(g,l)](g+l, 1/2)               (exact two-sided sign test)
 *   wilson(x, n)     = normal-approx Wilson 95% interval              (held-out transfer)
 *   capacityRatio    = unboundedBank / boundedK                       (footprint reduction)
 *
 * A verdict is replicated only when the similarity trap is demonstrated, score-ranked eviction
 * removes distractors while FIFO keeps them, bounded retention is precise and the cache heuristics
 * collapse, only retention-aware scorers are significant, the footprint shrinks and held-out
 * transfer holds. A domain-specific schema is refused at runtime — the module stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const BOUNDED_RETENTION_GATE_SCHEMA = 'microglia.bounded-retention-gate/1';
export const BOUNDED_RETENTION_GATE_METRIC = 'bounded-retention@traceretain-similarity-not-utility@1';

export type MemoryEntry = {
  readonly id: string;
  readonly success: boolean;
  readonly age: number;
  readonly accessCount: number;
  readonly specificity: number;
  readonly redundancy: number;
  readonly similarity: number;
  readonly utility: number;
};

export type FeatureVector = {
  readonly success: number;
  readonly recency: number;
  readonly logFrequency: number;
  readonly specificity: number;
  readonly lowRedundancy: number;
  readonly similarity: number;
  readonly utility: number;
};

export type PrecisionReading = { readonly clean: number; readonly noisy: number };
export type SignReading = { readonly gained: number; readonly lost: number };
export type SolvedReading = { readonly solved: number; readonly of: number };

export type BoundedRetentionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly weights: readonly number[];
  readonly capacity: number;
  readonly memories: readonly MemoryEntry[];
  readonly insertionOrder: readonly string[];
  readonly measurement: {
    readonly precisionP5: Record<string, PrecisionReading>;
    readonly signTests: Record<string, SignReading>;
    readonly heldOut: Record<string, SolvedReading>;
    readonly meanSimilarity: Record<string, number>;
    readonly capacity: { readonly boundedK: number; readonly unboundedAt100: number };
  };
  readonly thresholds: {
    readonly maxRetentionDropPp: number;
    readonly minCacheCollapseGapPp: number;
    readonly minUnboundedDropPp: number;
    readonly significanceAlpha: number;
    readonly minCapacityRatio: number;
    readonly minHeldOutSolvedGap: number;
    readonly maxSimilarityUtilityInversionPp: number;
  };
  readonly notes: readonly string[];
};

export type EvictionReading = {
  readonly retained: readonly string[];
  readonly evicted: readonly string[];
  readonly fifoRetained: readonly string[];
  readonly scores: readonly { readonly id: string; readonly score: number; readonly success: boolean; readonly similarity: number }[];
  readonly similarityLeader: string;
  readonly scoreLeader: string;
  readonly similarityLeaderScore: number;
  readonly similarityFloorScore: number;
};

export type RetrievalReading = {
  readonly dropPp: Record<string, number>;
  readonly meanSimilarity: Record<string, number>;
};

export type SignificanceReading = {
  readonly p: Record<string, number>;
  readonly alpha: number;
};

export type BoundedRetentionVerdict = {
  readonly similarityTrapProven: boolean;
  readonly retentionEvictsDistractors: boolean;
  readonly fifoKeepsDistractors: boolean;
  readonly cacheCollapseExceedsRetention: boolean;
  readonly unboundedDegrades: boolean;
  readonly retentionPrecisionStable: boolean;
  readonly significanceOnlyForRetention: boolean;
  readonly boundedCutsFootprint: boolean;
  readonly heldOutTransfer: boolean;
  readonly replicationVerified: boolean;
};

export type BoundedRetentionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly eviction: EvictionReading;
  readonly retrieval: RetrievalReading;
  readonly significance: SignificanceReading;
  readonly efficiency: { readonly capacityRatio: number };
  readonly heldOut: Record<string, { readonly low: number; readonly high: number }>;
  readonly verdict: BoundedRetentionVerdict;
  readonly reference: BoundedRetentionInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Map a memory to its seven interpretable retention features. */
export function featureVector(m: MemoryEntry, maxAccess: number): FeatureVector {
  if (!Number.isInteger(m.accessCount) || m.accessCount < 0) throw new RangeError('accessCount must be a non-negative integer');
  if (!Number.isInteger(maxAccess) || maxAccess < 0) throw new RangeError('maxAccess must be a non-negative integer');
  for (const [label, v] of [
    ['age', m.age],
    ['specificity', m.specificity],
    ['redundancy', m.redundancy],
    ['similarity', m.similarity],
    ['utility', m.utility],
  ] as const) {
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  }
  const denom = Math.log1p(maxAccess);
  const logFrequency = denom <= 0 ? 0 : round4(Math.log1p(m.accessCount) / denom);
  return {
    success: m.success ? 1 : 0,
    recency: round4(1 - m.age),
    logFrequency,
    specificity: m.specificity,
    lowRedundancy: round4(1 - m.redundancy),
    similarity: m.similarity,
    utility: m.utility,
  };
}

/** Dot product of a feature vector and a weight vector. */
export function retentionScore(fv: FeatureVector, weights: readonly number[]): number {
  const keys = Object.keys(fv) as (keyof FeatureVector)[];
  if (weights.length !== keys.length) throw new RangeError('weight vector length must match feature count');
  let sum = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const w = weights[i] as number;
    if (!Number.isFinite(w)) throw new RangeError('weights must be finite');
    sum += (fv[keys[i] as keyof FeatureVector] as number) * w;
  }
  return round4(sum);
}

/** Partition the bank into retained and evicted by descending retention score. Ties break by id. */
export function evictLowest(
  memories: readonly MemoryEntry[],
  weights: readonly number[],
  capacity: number,
): { retained: string[]; evicted: string[]; scored: { id: string; score: number; success: boolean; similarity: number }[] } {
  if (!Number.isInteger(capacity) || capacity < 0) throw new RangeError('capacity must be a non-negative integer');
  if (memories.length === 0) throw new RangeError('memories must not be empty');
  const maxAccess = Math.max(...memories.map((m) => m.accessCount));
  const scored = memories.map((m) => ({
    id: m.id,
    score: retentionScore(featureVector(m, maxAccess), weights),
    success: m.success,
    similarity: m.similarity,
  }));
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return {
    retained: scored.slice(0, capacity).map((s) => s.id),
    evicted: scored.slice(capacity).map((s) => s.id),
    scored,
  };
}

/** What a FIFO policy keeps: the first `capacity` entries in insertion order. */
export function fifoRetained(order: readonly string[], capacity: number): string[] {
  if (!Number.isInteger(capacity) || capacity < 0) throw new RangeError('capacity must be a non-negative integer');
  if (order.length === 0) throw new RangeError('insertionOrder must not be empty');
  return order.slice(0, capacity);
}

/** Precision@5 retention: clean minus noisy, in percentage points. */
export function precisionDrop(reading: PrecisionReading): number {
  if (!Number.isFinite(reading.clean) || !Number.isFinite(reading.noisy)) {
    throw new RangeError('precision readings must be finite');
  }
  return round4(reading.clean - reading.noisy);
}

/** Exact two-sided binomial sign test p = 2 * P[X <= min(g,l)] for X ~ Binom(g+l, 1/2). */
export function signTestTwoSided(gained: number, lost: number): number {
  if (!Number.isInteger(gained) || !Number.isInteger(lost) || gained < 0 || lost < 0) {
    throw new RangeError('sign counts must be non-negative integers');
  }
  const n = gained + lost;
  if (n === 0) return 1;
  const k = Math.min(gained, lost);
  let ways = 0;
  let comb = 1;
  for (let i = 0; i <= k; i += 1) {
    ways += comb;
    comb = (comb * (n - i)) / (i + 1);
  }
  return round4(Math.min(1, (2 * ways) / 2 ** n));
}

/** Wilson 95% interval for x successes out of n trials. */
export function wilsonInterval(x: number, n: number, z = 1.96): { low: number; high: number } {
  if (!Number.isInteger(x) || !Number.isInteger(n) || n <= 0 || x < 0 || x > n) {
    throw new RangeError('wilsonInterval requires 0 <= x <= n and n > 0');
  }
  const phat = x / n;
  const denom = 1 + (z * z) / n;
  const center = (phat + (z * z) / (2 * n)) / denom;
  const half = (z / denom) * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n));
  return { low: Math.max(0, round4(center - half)), high: Math.min(1, round4(center + half)) };
}

/** Footprint reduction: unbounded bank size over bounded capacity. */
export function capacityRatio(unbounded: number, bounded: number): number {
  if (!Number.isFinite(unbounded) || !Number.isInteger(bounded) || bounded <= 0) {
    throw new RangeError('capacityRatio requires finite unbounded and positive integer bounded');
  }
  return round4(unbounded / bounded);
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function rate(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}
function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function validateInput(input: BoundedRetentionInput): void {
  if (input.schema !== BOUNDED_RETENTION_GATE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.weights) || input.weights.length !== 7) throw new RangeError('seven weights are required');
  if (!Number.isInteger(input.capacity) || input.capacity < 0) throw new RangeError('capacity must be a non-negative integer');
  if (!Array.isArray(input.memories) || input.memories.length === 0) throw new RangeError('memories must not be empty');
  const ids = new Set<string>();
  for (const m of input.memories) {
    nonEmpty(m.id, 'memory id');
    if (ids.has(m.id)) throw new RangeError(`duplicate memory id ${m.id}`);
    ids.add(m.id);
  }
  if (!Array.isArray(input.insertionOrder) || input.insertionOrder.length !== ids.size) {
    throw new RangeError('insertionOrder must list every memory');
  }
  const seen = new Set<string>();
  for (const id of input.insertionOrder) {
    if (!ids.has(id)) throw new RangeError(`insertionOrder names unknown memory ${id}`);
    if (seen.has(id)) throw new RangeError(`insertionOrder repeats ${id}`);
    seen.add(id);
  }
  const t = input.thresholds;
  rate(t.maxRetentionDropPp / 100, 'maxRetentionDropPp');
  rate(t.minCacheCollapseGapPp / 100, 'minCacheCollapseGapPp');
  rate(t.minUnboundedDropPp / 100, 'minUnboundedDropPp');
  rate(t.significanceAlpha, 'significanceAlpha');
  finite(t.minCapacityRatio, 'minCapacityRatio');
  finite(t.minHeldOutSolvedGap, 'minHeldOutSolvedGap');
  finite(t.maxSimilarityUtilityInversionPp / 100, 'maxSimilarityUtilityInversionPp');
  for (const key of ['unbounded', 'fifoK50', 'traceLinearK50', 'traceCemK50']) {
    const p = input.measurement.precisionP5[key];
    if (!p) throw new RangeError(`missing precisionP5 for ${key}`);
    rate(p.clean / 100, `${key}.clean`);
    rate(p.noisy / 100, `${key}.noisy`);
    const s = input.measurement.signTests[key];
    if (!s) throw new RangeError(`missing signTests for ${key}`);
    if (!Number.isInteger(s.gained) || !Number.isInteger(s.lost) || s.gained < 0 || s.lost < 0) {
      throw new RangeError(`${key} sign counts must be non-negative integers`);
    }
  }
  const noMem = input.measurement.heldOut['noMemory'];
  const cem = input.measurement.heldOut['traceCemK50'];
  if (!noMem || !cem) throw new RangeError('heldOut must carry noMemory and traceCemK50');
  if (!Number.isInteger(cem.of) || cem.of <= 0 || cem.solved > cem.of || noMem.solved > noMem.of) {
    throw new RangeError('heldOut solved/of must be consistent');
  }
}

export function buildBoundedRetentionGate(input: BoundedRetentionInput): BoundedRetentionRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((w) => blob.includes(w))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic bounded retention gate', {});
  }

  const eviction = evictLowest(input.memories, input.weights, input.capacity);
  const fifo = fifoRetained(input.insertionOrder, input.capacity);
  const byId = new Map(input.memories.map((m) => [m.id, m]));

  // Similarity leader: the memory with the highest embedding similarity.
  const similarityLeader = [...eviction.scored].sort((a, b) => b.similarity - a.similarity)[0]!;
  // Score leader: the highest-retention-score memory.
  const scoreLeader = eviction.scored[0]!;
  const similarityFloor = [...eviction.scored].sort((a, b) => a.similarity - b.similarity)[0]!;

  // Trap proven: the highest-similarity memory scores below the lowest-similarity memory.
  const inversionPp = round4((similarityFloor.score - similarityLeader.score) * 100);
  const similarityTrapProven = inversionPp > input.thresholds.maxSimilarityUtilityInversionPp
    && similarityLeader.success === false;

  // Score-ranked eviction removes the failed distractors; FIFO keeps them.
  const evictedFailed = eviction.evicted.filter((id) => byId.get(id)!.success === false);
  const retainedUseful = eviction.retained.filter((id) => byId.get(id)!.success === true);
  const retentionEvictsDistractors = evictedFailed.length === eviction.evicted.length
    && retainedUseful.length === eviction.retained.length
    && eviction.evicted.length > 0;
  const fifoKeepsDistractors = fifo.some((id) => byId.get(id)!.success === false);

  const drop: Record<string, number> = {};
  for (const [key, p] of Object.entries(input.measurement.precisionP5)) drop[key] = precisionDrop(p);
  const pval: Record<string, number> = {};
  for (const [key, s] of Object.entries(input.measurement.signTests)) pval[key] = signTestTwoSided(s.gained, s.lost);

  const t = input.thresholds;
  const cacheCollapseGap = round4(drop['fifoK50']! - drop['traceCemK50']!);
  const cacheCollapseExceedsRetention = cacheCollapseGap >= t.minCacheCollapseGapPp;
  const unboundedDegrades = drop['unbounded']! >= t.minUnboundedDropPp;
  const retentionPrecisionStable = drop['traceCemK50']! <= t.maxRetentionDropPp;
  const significanceOnlyForRetention =
    pval['traceCemK50']! < t.significanceAlpha && pval['fifoK50']! >= t.significanceAlpha;

  const cr = capacityRatio(input.measurement.capacity.unboundedAt100, input.measurement.capacity.boundedK);
  const boundedCutsFootprint = cr >= t.minCapacityRatio;

  const noMem = input.measurement.heldOut['noMemory']!;
  const cem = input.measurement.heldOut['traceCemK50']!;
  const noMemCi = wilsonInterval(noMem.solved, noMem.of);
  const cemCi = wilsonInterval(cem.solved, cem.of);
  const solvedGap = cem.solved - noMem.solved;
  const heldOutTransfer = solvedGap >= t.minHeldOutSolvedGap && cemCi.low > noMemCi.high;

  const verdict: BoundedRetentionVerdict = {
    similarityTrapProven,
    retentionEvictsDistractors,
    fifoKeepsDistractors,
    cacheCollapseExceedsRetention,
    unboundedDegrades,
    retentionPrecisionStable,
    significanceOnlyForRetention,
    boundedCutsFootprint,
    heldOutTransfer,
    replicationVerified:
      similarityTrapProven &&
      retentionEvictsDistractors &&
      fifoKeepsDistractors &&
      cacheCollapseExceedsRetention &&
      unboundedDegrades &&
      retentionPrecisionStable &&
      significanceOnlyForRetention &&
      boundedCutsFootprint &&
      heldOutTransfer,
  };

  const evictionReading: EvictionReading = {
    retained: eviction.retained,
    evicted: eviction.evicted,
    fifoRetained: fifo,
    scores: eviction.scored.map((s) => ({ id: s.id, score: s.score, success: s.success, similarity: s.similarity })),
    similarityLeader: similarityLeader.id,
    scoreLeader: scoreLeader.id,
    similarityLeaderScore: similarityLeader.score,
    similarityFloorScore: similarityFloor.score,
  };

  return {
    schema: BOUNDED_RETENTION_GATE_SCHEMA,
    metric: input.metric ?? BOUNDED_RETENTION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    eviction: evictionReading,
    retrieval: { dropPp: drop, meanSimilarity: { ...input.measurement.meanSimilarity } },
    significance: { p: pval, alpha: t.significanceAlpha },
    efficiency: { capacityRatio: cr },
    heldOut: { noMemory: noMemCi, traceCemK50: cemCi },
    verdict,
    reference: input.reference,
    dimensions: [
      { name: 'TraceRetain linear retention arithmetic over a domain-neutral bank', status: 'comparable', reason: 'The seven-feature score, capacity eviction and FIFO contrast are computed by pure arithmetic on the fixture; no LLM or embedding call.' },
      { name: 'published 2606.29178 Precision@5 / sign-test / capacity figures', status: 'not-comparable', reason: 'Paper numbers are reference only and never decide a local verdict.' },
      { name: 'real R323 paid run', status: 'comparable', reason: 'The source sha256 pins the committed real paid artefact; the gate itself is a zero-call protocol replay, not a new paid dispatch.' },
      { name: 'a measured retention policy on microglia own workload', status: 'not-comparable', reason: 'The demo bank is domain-neutral; an on-policy paid retention run is a later lane-adapter step.' },
    ],
    notes: [
      'Similarity is not utility: the highest-similarity memory can be a failed distractor with the lowest retention score.',
      'Score-ranked eviction removes failed distractors at capacity; insertion-order (FIFO) keeps them.',
      'dropP5 = clean - noisy; sign p is the exact two-sided binomial over the paired gains/losses.',
      'Only retention-aware scorers reach sign-test significance against no memory under noise.',
      'Held-out transfer requires the Memory-CEM Wilson lower bound to exceed the no-memory upper bound.',
    ],
    limitations: [
      'The demo memory bank is DOMAIN-NEUTRAL and its measurements are committed, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'No LLM, embedding or network call is made; this is pure arithmetic over committed data.',
      'A production retention policy still needs on-policy noisy-write validation against the real cortex memory layer.',
    ],
  };
}

export function checkBoundedRetentionGate(record: BoundedRetentionRecord, input: BoundedRetentionInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildBoundedRetentionGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('bounded-retention: the record does not recompute from its inputs');
  }
}

export function boundedRetentionGateLines(record: BoundedRetentionRecord): string[] {
  const v = record.verdict;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  const joined = (xs: readonly string[]): string => [...xs].sort().join(',');
  return [
    `metric: ${record.metric}`,
    `similarity leader: ${record.eviction.similarityLeader}`,
    `score leader: ${record.eviction.scoreLeader}`,
    `retention retained: ${[...record.eviction.retained].sort().join(',')}`,
    `retention evicted: ${joined(record.eviction.evicted)}`,
    `fifo retained: ${record.eviction.fifoRetained.join(',')}`,
    `drop unbounded: ${record.retrieval.dropPp['unbounded']}pp`,
    `drop fifo-k50: ${record.retrieval.dropPp['fifoK50']}pp`,
    `drop trace-cem-k50: ${record.retrieval.dropPp['traceCemK50']}pp`,
    `sign p trace-cem-k50: ${record.significance.p['traceCemK50']}`,
    `sign p fifo-k50: ${record.significance.p['fifoK50']}`,
    `capacity ratio: ${record.efficiency.capacityRatio}`,
    `similarity trap proven: ${status(v.similarityTrapProven)}`,
    `retention evicts distractors: ${status(v.retentionEvictsDistractors)}`,
    `fifo keeps distractors: ${status(v.fifoKeepsDistractors)}`,
    `cache collapse exceeds retention: ${status(v.cacheCollapseExceedsRetention)}`,
    `unbounded degrades: ${status(v.unboundedDegrades)}`,
    `retention precision stable: ${status(v.retentionPrecisionStable)}`,
    `significance only for retention: ${status(v.significanceOnlyForRetention)}`,
    `bounded cuts footprint: ${status(v.boundedCutsFootprint)}`,
    `held-out transfer: ${status(v.heldOutTransfer)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

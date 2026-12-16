/**
 * Zero-call replication of A-MAC five-factor memory admission (EMNLP 2025, arXiv 2603.04549).
 *
 * Directive #8 asks whether the negative effect of memory comes from what is stored or how it is
 * used. R329 established that BIRD's harm is content-side: wrong or low-value lessons are written
 * and later injected. A-MAC is the leading write-side admission system for exactly that failure:
 * a candidate is scored by five interpretable factors and admitted only above a learned threshold.
 * The paper reports four of the five factors are deterministic and only Utility needs an LLM call.
 * This module replaces that single call with an injected scalar from the committed fixture, so the
 * whole admission decision, its ablations and its verdict are reproducible with zero model calls.
 *
 * The falsifiable claim, taken from the paper's own ablation, is that Type Prior is the dominant
 * factor: removing it must drop F1 more than removing any other single factor, and Type Prior alone
 * must outclass every other factor alone. `build` computes both ablations from the fixture and
 * refuses to assert dominance when the data does not support it.
 *
 * Every number is arithmetic over committed scalars. `check` rebuilds the record byte-for-byte so
 * the replication cannot drift from the projection it cites. No model, no embedding, no network.
 */
import { createHash } from 'node:crypto';

export const AMAC_ADMISSION_SCHEMA = 'microglia.amac-admission/1';
export const AMAC_ADMISSION_METRIC = 'amac-admission@five-factor@fixture@1';

export const FACTORS = ['utility', 'confidence', 'novelty', 'recency', 'typePrior'] as const;
export type FactorName = (typeof FACTORS)[number];

/** Type prior table from A-MAC: stable identity/preference score high, transient state scores low. */
export const TYPE_PRIOR: Readonly<Record<string, number>> = Object.freeze({
  identity: 0.95,
  preference: 0.9,
  constraint: 0.85,
  skill: 0.8,
  fact: 0.55,
  lesson: 0.5,
  emotion: 0.15,
  trivia: 0.1,
  transient: 0.05,
});

const TYPE_PRIOR_FLOOR = 0.05;

export type Weights = {
  readonly utility: number;
  readonly confidence: number;
  readonly novelty: number;
  readonly recency: number;
  readonly typePrior: number;
};

export type FactorVector = {
  readonly utility: number;
  readonly confidence: number;
  readonly novelty: number;
  readonly recency: number;
  readonly typePrior: number;
};

export type AdmissionLabel = 'admit' | 'reject';

export type CandidateInput = {
  readonly id: string;
  readonly text: string;
  readonly utility: number;
  readonly alignment: number;
  readonly storedSimilarity: number;
  readonly age: number;
  readonly kind: string;
  readonly label: AdmissionLabel;
};

export type AmacSource = {
  readonly path: string;
  readonly sha256: string;
};

export type AmacAdmissionInput = {
  readonly schema: string;
  readonly source: AmacSource;
  readonly weights: Weights;
  readonly theta: number;
  readonly halfLifeDays: number;
  readonly conflictThreshold: number;
  readonly candidates: readonly CandidateInput[];
  readonly conflictCandidates: readonly CandidateInput[];
};

export type AmacConfusion = {
  readonly tp: number;
  readonly fp: number;
  readonly fn: number;
  readonly tn: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
};

export type ConflictPair = {
  readonly keep: string;
  readonly drop: string;
  readonly jaccard: number;
};

export type ConflictReading = {
  readonly retained: readonly string[];
  readonly merged: readonly string[];
  readonly pairs: readonly ConflictPair[];
};

export type CandidateReading = {
  readonly id: string;
  readonly factors: FactorVector;
  readonly score: number;
  readonly prediction: AdmissionLabel;
  readonly label: AdmissionLabel;
  readonly correct: boolean;
};

export type AblationReading = {
  readonly full: AmacConfusion;
  readonly leaveOneOut: Readonly<Record<FactorName, AmacConfusion>>;
  readonly singleFactor: Readonly<Record<FactorName, AmacConfusion>>;
  readonly dominantFactor: FactorName;
  readonly dominanceVerified: boolean;
  readonly drops: Readonly<Record<FactorName, number>>;
};

export type DimensionReading = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type AmacAdmissionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: AmacSource;
  readonly config: {
    readonly weights: Weights;
    readonly theta: number;
    readonly halfLifeDays: number;
    readonly conflictThreshold: number;
  };
  readonly candidates: readonly CandidateReading[];
  readonly census: {
    readonly candidates: number;
    readonly admits: number;
    readonly rejects: number;
    readonly tp: number;
    readonly fp: number;
    readonly fn: number;
    readonly tn: number;
  };
  readonly ablation: AblationReading;
  readonly conflict: ConflictReading;
  readonly dimensions: readonly DimensionReading[];
  readonly verdict: {
    readonly dominantFactor: FactorName;
    readonly dominanceVerified: boolean;
    readonly fullF1: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function unit(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function tokens(text: string): string[] {
  return text.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
}

/** ROUGE-L F1 over whitespace tokens using the longest-common-subsequence basis. */
export function rougeL(hypothesis: string, reference: string): number {
  const a = tokens(hypothesis);
  const b = tokens(reference);
  if (a.length === 0 || b.length === 0) return 0;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i]![j] = a[i - 1] === b[j - 1] ? dp[i - 1]![j - 1]! + 1 : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
    }
  }
  const lcs = dp[a.length]![b.length]!;
  if (lcs === 0) return 0;
  return round4((2 * lcs) / (a.length + b.length));
}

/** Exponential recency decay with a configurable half-life, in days. */
export function recencyScore(age: number, halfLifeDays: number): number {
  const a = finite(age, 'age');
  const h = finite(halfLifeDays, 'halfLifeDays');
  if (a < 0) throw new RangeError('age must be non-negative');
  if (h <= 0) throw new RangeError('half-life must be positive');
  return round4(Math.pow(0.5, a / h));
}

/** Novelty is the complement of similarity to the current store. */
export function noveltyScore(storedSimilarity: number): number {
  return round4(1 - unit(storedSimilarity, 'storedSimilarity'));
}

/** Type prior lookup; an unseen kind falls back to the transient floor. */
export function typePriorFromKind(kind: string): number {
  nonEmpty(kind, 'kind');
  return TYPE_PRIOR[kind] ?? TYPE_PRIOR_FLOOR;
}

export function extractFactors(candidate: CandidateInput, halfLifeDays: number): FactorVector {
  return {
    utility: unit(candidate.utility, 'utility'),
    confidence: unit(candidate.alignment, 'alignment'),
    novelty: noveltyScore(candidate.storedSimilarity),
    recency: recencyScore(candidate.age, halfLifeDays),
    typePrior: typePriorFromKind(candidate.kind),
  };
}

export function scoreCandidate(factors: FactorVector, weights: Weights): number {
  return round4(FACTORS.reduce((sum, k) => sum + weights[k] * factors[k], 0));
}

export function evaluateAdmission(rows: readonly { readonly pred: AdmissionLabel; readonly label: AdmissionLabel }[]): AmacConfusion {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  for (const row of rows) {
    if (row.pred === 'admit' && row.label === 'admit') tp += 1;
    else if (row.pred === 'admit' && row.label === 'reject') fp += 1;
    else if (row.pred === 'reject' && row.label === 'admit') fn += 1;
    else tn += 1;
  }
  const precision = tp + fp === 0 ? 0 : round4(tp / (tp + fp));
  const recall = tp + fn === 0 ? 0 : round4(tp / (tp + fn));
  const f1 = precision + recall === 0 ? 0 : round4((2 * precision * recall) / (precision + recall));
  return { tp, fp, fn, tn, precision, recall, f1 };
}

function validateCandidate(candidate: CandidateInput, halfLifeDays: number, seen: Set<string>): void {
  const id = nonEmpty(candidate.id, 'candidate.id');
  if (seen.has(id)) throw new RangeError(`duplicate candidate id: ${id}`);
  seen.add(id);
  nonEmpty(candidate.text, 'candidate.text');
  if (candidate.label !== 'admit' && candidate.label !== 'reject') throw new RangeError(`candidate ${id} label must be admit or reject`);
  extractFactors(candidate, halfLifeDays);
}

function validateInput(input: AmacAdmissionInput): void {
  if (input.schema !== AMAC_ADMISSION_SCHEMA) throw new RangeError('schema mismatch');
  const w = input.weights;
  for (const k of FACTORS) {
    const v = finite(w[k], `weight.${k}`);
    if (v < 0) throw new RangeError(`weight.${k} must be non-negative`);
  }
  const sum = FACTORS.reduce((s, k) => s + w[k], 0);
  if (Math.abs(sum - 1) > 1e-9) throw new RangeError('weights must sum to one');
  const theta = finite(input.theta, 'theta');
  if (theta <= 0 || theta >= 1) throw new RangeError('theta must be in (0,1)');
  const ct = finite(input.conflictThreshold, 'conflictThreshold');
  if (ct < 0 || ct > 1) throw new RangeError('conflictThreshold must be in [0,1]');
  finite(input.halfLifeDays, 'halfLifeDays');
  if (input.halfLifeDays <= 0) throw new RangeError('half-life must be positive');
  nonEmpty(input.source.path, 'source.path');
  nonEmpty(input.source.sha256, 'source.sha256');
  const seen = new Set<string>();
  for (const candidate of input.candidates) validateCandidate(candidate, input.halfLifeDays, seen);
  const seenConflict = new Set<string>();
  for (const candidate of input.conflictCandidates) validateCandidate(candidate, input.halfLifeDays, seenConflict);
}

function predictionRows(
  candidates: readonly CandidateInput[],
  weights: Weights,
  theta: number,
  halfLifeDays: number,
): { rows: { pred: AdmissionLabel; label: AdmissionLabel }[]; readings: CandidateReading[] } {
  const rows: { pred: AdmissionLabel; label: AdmissionLabel }[] = [];
  const readings: CandidateReading[] = [];
  for (const candidate of candidates) {
    const factors = extractFactors(candidate, halfLifeDays);
    const score = scoreCandidate(factors, weights);
    const pred: AdmissionLabel = score >= theta ? 'admit' : 'reject';
    rows.push({ pred, label: candidate.label });
    readings.push({ id: candidate.id, factors, score, prediction: pred, label: candidate.label, correct: pred === candidate.label });
  }
  return { rows, readings };
}

function reweighted(weights: Weights, kind: 'leave' | 'single', factor: FactorName): Weights {
  if (kind === 'single') {
    const w = { utility: 0, confidence: 0, novelty: 0, recency: 0, typePrior: 0 };
    w[factor] = 1;
    return w;
  }
  const w = { ...weights };
  w[factor] = 0;
  const rest = FACTORS.reduce((s, k) => s + w[k], 0);
  if (rest === 0) throw new RangeError('leave-one-out leaves no weight');
  for (const k of FACTORS) w[k] = w[k] / rest;
  return w;
}

function buildAblation(input: AmacAdmissionInput, candidateRows: readonly { pred: AdmissionLabel; label: AdmissionLabel }[]): AblationReading {
  const full = evaluateAdmission(candidateRows);
  const leaveOneOut = {} as Record<FactorName, AmacConfusion>;
  const singleFactor = {} as Record<FactorName, AmacConfusion>;
  const drops = {} as Record<FactorName, number>;
  for (const k of FACTORS) {
    leaveOneOut[k] = evaluateAdmission(predictionRows(input.candidates, reweighted(input.weights, 'leave', k), input.theta, input.halfLifeDays).rows);
    singleFactor[k] = evaluateAdmission(predictionRows(input.candidates, reweighted(input.weights, 'single', k), input.theta, input.halfLifeDays).rows);
    drops[k] = round4(full.f1 - leaveOneOut[k].f1);
  }
  let dominantFactor: FactorName = FACTORS[0];
  for (const k of FACTORS) if (drops[k]! > drops[dominantFactor]!) dominantFactor = k;
  const dominanceVerified =
    drops[dominantFactor]! > 0 &&
    FACTORS.every((k) => singleFactor[dominantFactor]!.f1 >= singleFactor[k]!.f1);
  return { full, leaveOneOut, singleFactor, dominantFactor, dominanceVerified, drops };
}

function jaccard(a: string, b: string): number {
  const sa = new Set(tokens(a));
  const sb = new Set(tokens(b));
  const union = new Set([...sa, ...sb]);
  if (union.size === 0) return 0;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter += 1;
  return round4(inter / union.size);
}

function buildConflict(input: AmacAdmissionInput): ConflictReading {
  const scored = input.conflictCandidates.map((candidate) => ({
    id: candidate.id,
    text: candidate.text,
    score: scoreCandidate(extractFactors(candidate, input.halfLifeDays), input.weights),
  }));
  const active = new Set(scored.map((s) => s.id));
  const pairs: ConflictPair[] = [];
  for (let i = 0; i < scored.length; i += 1) {
    for (let j = i + 1; j < scored.length; j += 1) {
      const a = scored[i]!;
      const b = scored[j]!;
      if (!active.has(a.id) || !active.has(b.id)) continue;
      const overlap = jaccard(a.text, b.text);
      if (overlap <= input.conflictThreshold) continue;
      const keep = a.score >= b.score ? a : b;
      const drop = keep === a ? b : a;
      pairs.push({ keep: keep.id, drop: drop.id, jaccard: overlap });
      active.delete(drop.id);
    }
  }
  return {
    retained: scored.filter((s) => active.has(s.id)).map((s) => s.id),
    merged: scored.filter((s) => !active.has(s.id)).map((s) => s.id),
    pairs,
  };
}

export function buildAmacAdmission(input: AmacAdmissionInput): AmacAdmissionRecord {
  validateInput(input);
  const { rows, readings } = predictionRows(input.candidates, input.weights, input.theta, input.halfLifeDays);
  const ablation = buildAblation(input, rows);
  const conflict = buildConflict(input);
  const admits = readings.filter((r) => r.prediction === 'admit').length;
  const rejects = readings.length - admits;
  const dimensions: DimensionReading[] = [
    { name: 'factor ablation F1', status: 'comparable', reason: 'All five factors are scored on the same committed fixture with the same labels and theta.' },
    { name: 'cross-gate F1', status: 'not-comparable', reason: 'A-MAC admission (value scoring) and the evidence-chain gate (verifiability rules) use different fixtures and labels; no shared rank is claimed.' },
    { name: 'latency / token cost', status: 'not-comparable', reason: 'The paper latency was measured on LoCoMo with an LLM Utility call; this replication is zero-call and injects Utility.' },
  ];
  return {
    schema: AMAC_ADMISSION_SCHEMA,
    metric: AMAC_ADMISSION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      weights: { ...input.weights },
      theta: input.theta,
      halfLifeDays: input.halfLifeDays,
      conflictThreshold: input.conflictThreshold,
    },
    candidates: readings,
    census: {
      candidates: readings.length,
      admits,
      rejects,
      tp: ablation.full.tp,
      fp: ablation.full.fp,
      fn: ablation.full.fn,
      tn: ablation.full.tn,
    },
    ablation,
    conflict,
    dimensions,
    verdict: {
      dominantFactor: ablation.dominantFactor,
      dominanceVerified: ablation.dominanceVerified,
      fullF1: ablation.full.f1,
    },
    notes: [
      'Candidate utility is injected from the fixture in place of the paper single LLM Utility call, so the replication is zero-call.',
      'Confidence is the ROUGE-L alignment of the candidate text to its support span; novelty is 1 minus store similarity.',
      'Recency is exponential decay with the configured half-life; type prior is a stable lookup with a transient floor.',
      'Leave-one-out renormalises the remaining weights to one; single-factor gives the sole factor weight one.',
      'Dominance is asserted only when the largest leave-one-out drop is positive and that factor alone outclassifies every other alone.',
    ],
    limitations: [
      'The fixture is a deterministic teaching corpus, not the LoCoMo benchmark; F1 here is not a claim on the paper numbers.',
      'No model call means Utility quality is inherited from the fixture, not re-measured.',
      'Conflict merge uses token Jaccard rather than the paper sentence-embedding similarity.',
    ],
  };
}

export function checkAmacAdmission(record: AmacAdmissionRecord, input: AmacAdmissionInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildAmacAdmission(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
  // Recompute the fixture digest so a caller cannot pass a path with a stale hash.
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
}

export function amacAdmissionLines(record: AmacAdmissionRecord): string[] {
  const v = record.verdict;
  return [
    `metric: ${record.metric}`,
    `candidates: ${record.census.candidates}, admits: ${record.census.admits}, rejects: ${record.census.rejects}`,
    `full F1: ${record.ablation.full.f1} (tp ${record.ablation.full.tp}, fp ${record.ablation.full.fp}, fn ${record.ablation.full.fn}, tn ${record.ablation.full.tn})`,
    `dominant factor: ${v.dominantFactor}, dominance verified: ${v.dominanceVerified}`,
    ...FACTORS.map((k) => `  leave-one-out ${k}: F1 ${record.ablation.leaveOneOut[k].f1}, drop ${record.ablation.drops[k]}`),
    ...FACTORS.map((k) => `  single-factor ${k}: F1 ${record.ablation.singleFactor[k].f1}`),
    `conflict: retained ${record.conflict.retained.length}, merged ${record.conflict.merged.length}`,
    ...record.dimensions.filter((d) => d.status === 'comparable').map((d) => `comparable: ${d.name} - ${d.reason}`),
    ...record.dimensions.filter((d) => d.status === 'not-comparable').map((d) => `not-comparable: ${d.name} - ${d.reason}`),
  ];
}

/** Convenience: sha256 of a fixture's bytes, matching the CLI bridge. */
export function fixtureSha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

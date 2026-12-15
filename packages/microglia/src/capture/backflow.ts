/**
 * The backflow admission gate: a bidirectional case gate plus a contamination audit over data
 * returning from a run into the suite factory.
 *
 * ## The question this answers
 *
 * Gate two of the implementation plan asks whether data flowing back from an evaluation run can be
 * intercepted automatically by a bidirectional gate and a contamination audit, with the interception
 * rate on the record. The two directions are the factory's G4/G5 pair: the oracle solution must pass
 * the verifier (a case nobody can solve is not a case) and the empty patch must fail it (a case that
 * an empty answer solves is not a test). Around that pair sits the audit that the whitepaper's
 * second axiom requires — when knowledge has been packed into a run, or a case came from the frozen
 * holdout, or the provenance digest no longer matches the content, the candidate is rejected before
 * it can re-enter the suite.
 *
 * ## The ladder (strict priority, not construction order)
 *
 * Every candidate is checked against all six rungs, and the first that fires decides the reason:
 *
 * 1. `holdout-leak` — the candidate is flagged `holdout`, or its content digest is registered in the
 *    release's frozen holdout digest set. Holdout material never enters search feedback.
 * 2. `eval-contamination` — the candidate was exposed to evaluation feedback (`exposedInEval`), or
 *    its digest is in the release's exposed digest set. A case whose answer was already packed into
 *    a run is an open-book exam.
 * 3. `lineage-broken` — the recomputed content digest disagrees with `provenance.contentDigest`, or
 *    the candidate's `suiteRevision` is not the frozen release's. Both mean the candidate is not the
 *    object the provenance describes.
 * 4. `oracle-failed` — the oracle answer does not match the expected answer after whitespace
 *    normalisation (trim, collapse runs). The case is unsolvable as written.
 * 5. `empty-patch-passes` — the empty patch matches the expected answer under the same
 *    normalisation. The case is vacuous.
 * 6. `duplicate` — an identical content digest was already admitted earlier in the batch; the first
 *    occurrence wins and later copies are rejected.
 *
 * Contamination reasons outrank case-quality reasons because a polluted case must not be described
 * merely as weak; it has to be intercepted as polluted. The interception rate is reported as
 * rejected over candidates with a Wilson 95% interval (the same score formula as the evaluation
 * layer uses, re-derived here because the core layer may not import evaluation).
 *
 * ## Discipline
 *
 * Pure and deterministic: no clock, no network, no model, zero cost. Every field is validated and a
 * malformed candidate is refused rather than defaulted; a stored audit that does not recompute from
 * the embedded release and candidates is refused rather than printed.
 */
import { hashJson, type Json } from '../protocol/index.js';

/** The stored document schema: release, candidates and the audit that must recompute. */
export const BACKFLOW_SCHEMA = 'microglia.backflow/1';

/** The audit report schema, stored under `audit` and returned by `adjudicateBackflow`. */
export const BACKFLOW_REPORT_SCHEMA = 'microglia.backflow-report/1';

/** The closed vocabulary of interception reasons, ordered by strict priority. */
export const BACKFLOW_REASONS = [
  'holdout-leak',
  'eval-contamination',
  'lineage-broken',
  'oracle-failed',
  'empty-patch-passes',
  'duplicate',
] as const;

export type BackflowReason = (typeof BACKFLOW_REASONS)[number];

/** The closed vocabulary of verdicts. */
export const BACKFLOW_VERDICTS = ['admit', 'reject'] as const;

export type BackflowVerdict = (typeof BACKFLOW_VERDICTS)[number];

/** A candidate case returning from a run into the suite. */
export type BackflowCandidate = {
  readonly id: string;
  readonly task: string;
  readonly input: string;
  readonly expected: string;
  readonly oracle: string;
  readonly emptyPatch: string;
  readonly holdout: boolean;
  readonly provenance: {
    readonly runId: string;
    readonly model: string;
    readonly suiteRevision: string;
    readonly contentDigest: string;
    readonly exposedInEval: boolean;
  };
};

/** The frozen release the batch is checked against. */
export type BackflowRelease = {
  readonly suiteRevision: string;
  readonly holdoutDigests: readonly string[];
  readonly exposedDigests: readonly string[];
};

/** The input fields `adjudicateBackflow` reads from a backflow document. */
export type BackflowInput = {
  readonly schema: typeof BACKFLOW_SCHEMA;
  readonly id: string;
  readonly release: BackflowRelease;
  readonly candidates: readonly BackflowCandidate[];
};

/** One adjudicated candidate. */
export type BackflowRow = {
  readonly id: string;
  readonly digest: string;
  readonly verdict: BackflowVerdict;
  readonly reason: BackflowReason | null;
};

/** The audit report for a batch: totals, the rate with its Wilson interval, and one row each. */
export type BackflowAudit = {
  readonly schema: typeof BACKFLOW_REPORT_SCHEMA;
  readonly id: string;
  readonly totals: {
    readonly candidates: number;
    readonly admitted: number;
    readonly rejected: number;
    readonly interceptionRate: number;
    readonly wilsonLow: number;
    readonly wilsonHigh: number;
  };
  readonly reasons: readonly { readonly reason: BackflowReason; readonly count: number }[];
  readonly rows: readonly BackflowRow[];
};

const HEX16 = /^[0-9a-f]{16}$/;

function objectOf(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError(`${what} must be an object`);
  }
  return value as Record<string, unknown>;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${what} must be a non-empty string`);
  }
  return value;
}

function stringOf(value: unknown, what: string): string {
  if (typeof value !== 'string') {
    throw new RangeError(`${what} must be a string`);
  }
  return value;
}

function boolOf(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') {
    throw new RangeError(`${what} must be a boolean`);
  }
  return value;
}

function digestOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || !HEX16.test(value)) {
    throw new RangeError(`${what} must be a 16-character lowercase hex digest`);
  }
  return value;
}

function digestListOf(value: unknown, what: string): readonly string[] {
  if (!Array.isArray(value)) {
    throw new RangeError(`${what} must be a list of digests`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  value.forEach((entry, index) => {
    const digest = digestOf(entry, `${what}[${String(index)}]`);
    if (seen.has(digest)) {
      throw new RangeError(`${what} repeats digest ${digest}`);
    }
    seen.add(digest);
    out.push(digest);
  });
  return out;
}

function releaseOf(value: unknown): BackflowRelease {
  const release = objectOf(value, 'release');
  return {
    suiteRevision: digestOf(release['suiteRevision'], 'release.suiteRevision'),
    holdoutDigests: digestListOf(release['holdoutDigests'], 'release.holdoutDigests'),
    exposedDigests: digestListOf(release['exposedDigests'], 'release.exposedDigests'),
  };
}

function candidateOf(value: unknown, index: number): BackflowCandidate {
  const row = objectOf(value, `candidates[${String(index)}]`);
  const id = nonEmpty(row['id'], `candidates[${String(index)}].id`);
  const task = nonEmpty(row['task'], `${id}: task`);
  const input = nonEmpty(row['input'], `${id}: input`);
  const expected = nonEmpty(row['expected'], `${id}: expected`);
  const oracle = stringOf(row['oracle'], `${id}: oracle`);
  const emptyPatch = stringOf(row['emptyPatch'], `${id}: emptyPatch`);
  const holdout = boolOf(row['holdout'], `${id}: holdout`);
  const provenance = objectOf(row['provenance'], `${id}: provenance`);
  const runId = nonEmpty(provenance['runId'], `${id}: provenance.runId`);
  const model = nonEmpty(provenance['model'], `${id}: provenance.model`);
  const suiteRevision = digestOf(provenance['suiteRevision'], `${id}: provenance.suiteRevision`);
  const contentDigest = digestOf(provenance['contentDigest'], `${id}: provenance.contentDigest`);
  const exposedInEval = boolOf(provenance['exposedInEval'], `${id}: provenance.exposedInEval`);
  return {
    id,
    task,
    input,
    expected,
    oracle,
    emptyPatch,
    holdout,
    provenance: { runId, model, suiteRevision, contentDigest, exposedInEval },
  };
}

/** Whitespace-insensitive canonical form for the offline exact verifier. Case is significant. */
function normaliseAnswer(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** The content digest a candidate's provenance must carry: canonical over its five content fields. */
export function backflowDigestOf(content: {
  readonly task: string;
  readonly input: string;
  readonly expected: string;
  readonly oracle: string;
  readonly emptyPatch: string;
}): string {
  const payload: Json = {
    task: content.task,
    input: content.input,
    expected: content.expected,
    oracle: content.oracle,
    emptyPatch: content.emptyPatch,
  };
  return hashJson(payload);
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Two-sided Wilson 95% interval for a proportion, clamped to [0, 1]. */
function wilsonBounds(rate: number, n: number): { readonly low: number; readonly high: number } {
  const z = 1.96;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = (rate + z2 / (2 * n)) / denominator;
  const spread = (z / denominator) * Math.sqrt((rate * (1 - rate)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, centre - spread), high: Math.min(1, centre + spread) };
}

/**
 * Adjudicate a backflow document: validate the release and every candidate, run the six-rung ladder
 * over the batch, and return the audit. When the document carries an `audit`, it must equal the
 * recomputed one; a stored audit that no longer recomputes is refused.
 */
export function adjudicateBackflow(document: unknown): BackflowAudit {
  const doc = objectOf(document, 'backflow document');
  if (doc['schema'] !== BACKFLOW_SCHEMA) {
    throw new RangeError(`not a ${BACKFLOW_SCHEMA} document`);
  }
  const id = nonEmpty(doc['id'], 'backflow id');
  const release = releaseOf(doc['release']);
  const rawCandidates = doc['candidates'];
  if (!Array.isArray(rawCandidates) || rawCandidates.length === 0) {
    throw new RangeError('candidates must be a non-empty list');
  }
  const candidates = rawCandidates.map((entry, index) => candidateOf(entry, index));
  const ids = new Set<string>();
  for (const candidate of candidates) {
    if (ids.has(candidate.id)) {
      throw new RangeError(`duplicate candidate id '${candidate.id}'`);
    }
    ids.add(candidate.id);
  }
  const holdout = new Set(release.holdoutDigests);
  const exposed = new Set(release.exposedDigests);
  const admitted = new Set<string>();
  const counts: Record<BackflowReason, number> = {
    'holdout-leak': 0,
    'eval-contamination': 0,
    'lineage-broken': 0,
    'oracle-failed': 0,
    'empty-patch-passes': 0,
    duplicate: 0,
  };
  const rows: BackflowRow[] = [];
  let admittedCount = 0;
  for (const candidate of candidates) {
    const digest = backflowDigestOf(candidate);
    const expected = normaliseAnswer(candidate.expected);
    let reason: BackflowReason | null = null;
    if (candidate.holdout || holdout.has(digest)) {
      reason = 'holdout-leak';
    } else if (candidate.provenance.exposedInEval || exposed.has(digest)) {
      reason = 'eval-contamination';
    } else if (
      candidate.provenance.suiteRevision !== release.suiteRevision ||
      candidate.provenance.contentDigest !== digest
    ) {
      reason = 'lineage-broken';
    } else if (normaliseAnswer(candidate.oracle) !== expected) {
      reason = 'oracle-failed';
    } else if (normaliseAnswer(candidate.emptyPatch) === expected) {
      reason = 'empty-patch-passes';
    } else if (admitted.has(digest)) {
      reason = 'duplicate';
    }
    if (reason === null) {
      admitted.add(digest);
      admittedCount += 1;
      rows.push({ id: candidate.id, digest, verdict: 'admit', reason: null });
    } else {
      counts[reason] += 1;
      rows.push({ id: candidate.id, digest, verdict: 'reject', reason });
    }
  }
  const total = candidates.length;
  const rejected = total - admittedCount;
  const rawRate = rejected / total;
  const bounds = wilsonBounds(rawRate, total);
  const audit: BackflowAudit = {
    schema: BACKFLOW_REPORT_SCHEMA,
    id,
    totals: {
      candidates: total,
      admitted: admittedCount,
      rejected,
      interceptionRate: round4(rawRate),
      wilsonLow: round4(bounds.low),
      wilsonHigh: round4(bounds.high),
    },
    reasons: BACKFLOW_REASONS.map((reason) => ({ reason, count: counts[reason] })),
    rows,
  };
  if (doc['audit'] !== undefined && JSON.stringify(doc['audit']) !== JSON.stringify(audit)) {
    throw new RangeError('backflow audit does not recompute');
  }
  return audit;
}

/** Render an audit as deterministic lines: a totals line, a reason line, and one line per row. */
export function backflowLines(audit: BackflowAudit): string[] {
  const { totals } = audit;
  const lines: string[] = [
    `[backflow] ${audit.id} candidates=${String(totals.candidates)} admitted=${String(totals.admitted)} ` +
      `rejected=${String(totals.rejected)} interception=${totals.interceptionRate.toFixed(4)} ` +
      `[${totals.wilsonLow.toFixed(4)}, ${totals.wilsonHigh.toFixed(4)}]`,
    `[backflow]   reasons ${audit.reasons.map((entry) => `${entry.reason}=${String(entry.count)}`).join(' ')}`,
  ];
  for (const row of audit.rows) {
    const suffix = row.reason === null ? '' : ` ${row.reason}`;
    lines.push(`[backflow]   ${row.verdict} ${row.id}${suffix} digest=${row.digest}`);
  }
  return lines;
}

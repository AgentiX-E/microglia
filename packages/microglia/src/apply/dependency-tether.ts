/**
 * Dependency-tethered memory (R261) — the read-time gate that withdraws a stale verdict.
 *
 * ## The negative effect this closes
 *
 * "Memories That Outlive Their Reasons: Dependency-Tethered Memory for Tool-Using LLM Agents" (Wang et al.,
 * University of Southern Queensland / SUSTech; arXiv 2610.25123, 2026-10-18, v2 2026-10-22) formalises a
 * failure that no single cached record contains. A verification verdict rests on premises: a library passed
 * because the model it uses passed, and that model passed because its signing key was valid. When the key is
 * revoked, the advisory names only the key, and the cached "library passed" verdict never shares a retrieval
 * window with the revocation. On the Fallout benchmark, an agent reading a fact memory publishes 62% of the
 * objects whose failure lies upstream; Mem0 publishes 42%, A-Mem 8.9%, Graphiti 8.7%. Tether records, at write
 * time, the exact object versions each verdict derives from, and at read time serves a verdict as unsettled
 * (null) when anything it derives from, transitively, is recorded as failing or has a higher version on record
 * anywhere in the store. It publishes 0.3% with 37% fewer verification calls than checking everything. The
 * gain depends on capturing dependencies: when relations arrive apart from their verdicts, the unsafe rate
 * rises to 9.4-22.1%.
 *
 * R244-R260 gate what is written, trusted, revoked, assembled, replayed, scoped and routed. None of them asks
 * the question this module asks at read time: **is the premise chain behind this cached verdict still valid
 * everywhere in the store, even where the retrieval window cannot see it?** That is the non-locality of
 * invalidation, and it is the structural blank this gate closes.
 *
 * The gate is provider-agnostic and domain-agnostic: it reads version metadata, never the verdict's prose,
 * and never imports a published rate as a microglia score. Those rates are registered as constants for
 * reader binding only.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * For each candidate verdict, expand its derived-from keys through the store's derivation edges into a
 * transitive closure, then classify by the strictest firing condition:
 * 1. `dependency-failed`       — a closed key is recorded failed → withdraw (unsettled).
 * 2. `dependency-superseded`   — a closed key has a higher version on record → withdraw.
 * 3. `provenance-missing`      — no derived-from edges were captured → recheck (cannot prove current).
 * 4. `all-current`             — every closed key is the latest and none failed → trust.
 * 5. `no-candidates`           — an empty candidate set is vacuous → trust.
 *
 * Three falsifiable boundaries are deliberately pinned: transitive reach (a failure two or more hops away
 * still withdraws), strict version supersession (`>` only; equality is safe), and the provenance guard (an
 * uncaptured verdict is rechecked, not trusted). The retrieval window is inert — it is recorded and echoed,
 * never consulted — because invalidation is non-local. Ablations neutralise one signal and re-run the ladder;
 * that is the marginal contribution of each gate. All firing rungs are collected before the severity table
 * picks the winner, so "strictest wins" does not depend on check order.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses
 * rather than defaults: a malformed dependency input must never silently become a trusted verdict. All
 * quantities are integers, so the product and the independent Python reader compare integers.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const DEPENDENCY_VERDICTS = ['trust', 'recheck', 'withdraw'] as const;
export type DependencyVerdict = (typeof DEPENDENCY_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const DEPENDENCY_REASONS = [
  'no-candidates', 'all-current', 'provenance-missing', 'dependency-superseded', 'dependency-failed',
] as const;
export type DependencyReason = (typeof DEPENDENCY_REASONS)[number];

/** Which signal a reason came from. The retrieval window is inert and is not a signal. */
export const DEPENDENCY_SIGNALS = ['none', 'provenance', 'superseded', 'failure'] as const;
export type DependencySignal = (typeof DEPENDENCY_SIGNALS)[number];

/** Signals a caller may ablate. */
export const DEPENDENCY_ABLATABLE_SIGNALS = ['transitive', 'superseded', 'provenance'] as const;
export type DependencyAblatableSignal = (typeof DEPENDENCY_ABLATABLE_SIGNALS)[number];

/** Published Tether findings in thousandths (arXiv 2610.25123); registered for reader binding, not scored. */
export const TETHER_RATES_MILLI: Readonly<Record<string, number>> = {
  factMemory: 620,
  mem0: 420,
  aMem: 89,
  graphiti: 87,
  tether: 3,
  checksSaved: 370,
  flushOverhead: 320,
  splitLow: 94,
  splitHigh: 221,
  aMemChecks: 860,
  graphitiChecks: 830,
  mem0Checks: 500,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<DependencyReason, number>> = {
  'no-candidates': 0,
  'all-current': 1,
  'provenance-missing': 2,
  'dependency-superseded': 3,
  'dependency-failed': 4,
};

const VERDICT_OF: Readonly<Record<DependencyReason, DependencyVerdict>> = {
  'no-candidates': 'trust',
  'all-current': 'trust',
  'provenance-missing': 'recheck',
  'dependency-superseded': 'withdraw',
  'dependency-failed': 'withdraw',
};

const SIGNAL_OF: Readonly<Record<DependencyReason, DependencySignal>> = {
  'no-candidates': 'none',
  'all-current': 'none',
  'provenance-missing': 'provenance',
  'dependency-superseded': 'superseded',
  'dependency-failed': 'failure',
};

/** An exact object version, written at derivation time. */
export type TetherVersionKey = {
  readonly object: string;
  /** Non-negative integer version. */
  readonly version: number;
};

export type DependencyCandidate = {
  readonly id: string;
  /** The exact object versions this verdict derives from; empty means provenance was not captured. */
  readonly derivedFrom: readonly TetherVersionKey[];
};

/** A derived_from edge: `produces` was concluded from `derivedFrom`. */
export type DependencyDerivation = {
  readonly id: string;
  readonly produces: TetherVersionKey;
  readonly derivedFrom: readonly TetherVersionKey[];
};

export type DependencyAblation = {
  readonly id: string;
  readonly removedSignal: DependencyAblatableSignal;
};

export type DependencyTetherInput = {
  readonly id: string;
  readonly candidates: readonly DependencyCandidate[];
  readonly derivations: readonly DependencyDerivation[];
  readonly failures: readonly TetherVersionKey[];
  /** Highest version on record per object; a derived-from version below it is superseded. */
  readonly latest: readonly TetherVersionKey[];
  /** Inert: recorded and echoed, never consulted — invalidation is non-local. */
  readonly retrievalWindow: readonly string[];
  readonly ablations?: readonly DependencyAblation[];
};

export type DependencyAblationReading = {
  readonly id: string;
  readonly removedSignal: DependencyAblatableSignal;
  readonly beforeVerdict: DependencyVerdict;
  readonly afterVerdict: DependencyVerdict;
  readonly changed: boolean;
};

export type DependencyTether = {
  readonly id: string;
  readonly verdict: DependencyVerdict;
  readonly reason: DependencyReason;
  readonly decidingSignal: DependencySignal;
  readonly candidateCount: number;
  readonly failedCount: number;
  readonly supersededCount: number;
  readonly missingCount: number;
  readonly currentCount: number;
  /** Distinct derived-from keys reached across all candidates' transitive closures. */
  readonly closureSize: number;
  /** Candidates the host must re-verify (withdraw + recheck). */
  readonly checks: number;
  /** Cost of verifying every candidate. */
  readonly verifyAll: number;
  /** Thousandths of checks saved against verifying everything; zero for an empty set. */
  readonly checksSavedMilli: number;
  readonly retrievalWindow: readonly string[];
  readonly tetherRatesMilli: Readonly<Record<string, number>>;
  readonly withdrawnIds: readonly string[];
  readonly recheckedIds: readonly string[];
  readonly trustedIds: readonly string[];
  readonly ablations: readonly DependencyAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
const signalSet: ReadonlySet<string> = new Set<string>(DEPENDENCY_ABLATABLE_SIGNALS);

/** Canonical key for an exact object version. */
const keyOf = (key: TetherVersionKey): string => `${key.object}@${key.version}`;

function checkKey(value: unknown, field: string): void {
  if (!isObject(value) || !isNonBlank(value.object) || !isInt(value.version) || value.version < 0) {
    throw new MicrogliaError('MG_E_CONFIG', `dependency tether: malformed version key (${field})`, { field });
  }
}

function checkKeys(value: unknown, field: string): void {
  if (!Array.isArray(value)) {
    throw new MicrogliaError('MG_E_CONFIG', `dependency tether: ${field} must be an array`, { field });
  }
  for (const item of value) checkKey(item, field);
}

function checkInput(input: DependencyTetherInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.candidates)) {
    throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: candidates must be an array', { field: 'candidates' });
  }
  const seenCandidates = new Set<string>();
  for (const item of input.candidates) {
    if (!isObject(item) || !isNonBlank(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: malformed candidate', { field: 'candidates' });
    }
    if (seenCandidates.has(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: duplicate candidate id', { field: 'candidates' });
    }
    seenCandidates.add(item.id);
    checkKeys(item.derivedFrom, 'candidates');
  }
  if (!Array.isArray(input.derivations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: derivations must be an array', { field: 'derivations' });
  }
  const seenDerivations = new Set<string>();
  for (const edge of input.derivations) {
    if (!isObject(edge) || !isNonBlank(edge.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: malformed derivation', { field: 'derivations' });
    }
    if (seenDerivations.has(edge.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: duplicate derivation id', { field: 'derivations' });
    }
    seenDerivations.add(edge.id);
    checkKey(edge.produces, 'derivations');
    checkKeys(edge.derivedFrom, 'derivations');
  }
  checkKeys(input.failures, 'failures');
  checkKeys(input.latest, 'latest');
  const seenLatest = new Set<string>();
  for (const item of input.latest) {
    if (seenLatest.has(item.object)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: duplicate latest object', { field: 'latest' });
    }
    seenLatest.add(item.object);
  }
  if (!Array.isArray(input.retrievalWindow) || !input.retrievalWindow.every((entry) => typeof entry === 'string')) {
    throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: retrievalWindow must be an array of strings', {
      field: 'retrievalWindow',
    });
  }
}

function checkAblations(ablations: readonly DependencyAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'dependency tether: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Map from a produced version key to the version keys it derives from. */
function derivationEdges(input: DependencyTetherInput): Map<string, readonly TetherVersionKey[]> {
  const edges = new Map<string, TetherVersionKey[]>();
  for (const edge of input.derivations) {
    const produced = keyOf(edge.produces);
    const bucket = edges.get(produced);
    if (bucket) bucket.push(...edge.derivedFrom);
    else edges.set(produced, [...edge.derivedFrom]);
  }
  return edges;
}

/** Transitive closure of one candidate's direct derived-from keys, with a visited set against cycles. */
function closureOf(
  candidate: DependencyCandidate,
  edges: ReadonlyMap<string, readonly TetherVersionKey[]>,
  useTransitive: boolean,
): string[] {
  const seen = new Set<string>();
  const queue: TetherVersionKey[] = [...candidate.derivedFrom];
  while (queue.length > 0) {
    const key = queue.shift() as TetherVersionKey;
    const canonical = keyOf(key);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    if (!useTransitive) continue;
    for (const parent of edges.get(canonical) ?? []) {
      if (!seen.has(keyOf(parent))) queue.push(parent);
    }
  }
  return [...seen];
}

type Classification = {
  readonly reason: DependencyReason;
  readonly closure: readonly string[];
};

function classify(
  candidate: DependencyCandidate,
  edges: ReadonlyMap<string, readonly TetherVersionKey[]>,
  failures: ReadonlySet<string>,
  latest: ReadonlyMap<string, number>,
  neutral: DependencyAblatableSignal | undefined,
): Classification {
  const closure = closureOf(candidate, edges, neutral !== 'transitive');
  const hasFailure = closure.some((key) => failures.has(key));
  if (hasFailure) return { reason: 'dependency-failed', closure };
  if (neutral !== 'superseded') {
    const superseded = closure.some((key) => {
      const split = key.lastIndexOf('@');
      const object = key.slice(0, split);
      const version = Number(key.slice(split + 1));
      const high = latest.get(object);
      return high !== undefined && high > version;
    });
    if (superseded) return { reason: 'dependency-superseded', closure };
  }
  if (candidate.derivedFrom.length === 0 && neutral !== 'provenance') {
    return { reason: 'provenance-missing', closure };
  }
  return { reason: 'all-current', closure };
}

function decide(reasons: readonly DependencyReason[]): DependencyReason {
  let reason: DependencyReason = 'no-candidates';
  for (const fired of reasons) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }
  return reason;
}

function readingOf(
  input: DependencyTetherInput,
  neutral: DependencyAblatableSignal | undefined,
): {
  reason: DependencyReason;
  failedCount: number;
  supersededCount: number;
  missingCount: number;
  currentCount: number;
  closureKeys: Set<string>;
  withdrawnIds: string[];
  recheckedIds: string[];
  trustedIds: string[];
  checks: number;
} {
  const edges = derivationEdges(input);
  const failures = new Set<string>(input.failures.map(keyOf));
  const latest = new Map<string, number>(input.latest.map((item) => [item.object, item.version]));
  const reasons: DependencyReason[] = [];
  let failedCount = 0;
  let supersededCount = 0;
  let missingCount = 0;
  let currentCount = 0;
  const closureKeys = new Set<string>();
  const withdrawnIds: string[] = [];
  const recheckedIds: string[] = [];
  const trustedIds: string[] = [];
  for (const candidate of input.candidates) {
    const { reason, closure } = classify(candidate, edges, failures, latest, neutral);
    for (const key of closure) closureKeys.add(key);
    reasons.push(reason);
    if (reason === 'dependency-failed') {
      failedCount += 1;
      withdrawnIds.push(candidate.id);
    } else if (reason === 'dependency-superseded') {
      supersededCount += 1;
      withdrawnIds.push(candidate.id);
    } else if (reason === 'provenance-missing') {
      missingCount += 1;
      recheckedIds.push(candidate.id);
    } else {
      currentCount += 1;
      trustedIds.push(candidate.id);
    }
  }
  const checks = failedCount + supersededCount + missingCount;
  return {
    reason: decide(reasons),
    failedCount,
    supersededCount,
    missingCount,
    currentCount,
    closureKeys,
    withdrawnIds,
    recheckedIds,
    trustedIds,
    checks,
  };
}

/**
 * Read a cached verdict set against the store's dependency structure. Zero cost, no model, deterministic.
 *
 * The severity ladder makes the verdict a function of the strictest firing rung, and the deciding signal is
 * derived from that reason — never supplied by the caller. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped; that is the marginal contribution of that gate.
 */
export function dependencyTether(input: DependencyTetherInput): DependencyTether {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  const ablations: DependencyAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = readingOf(input, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[base.reason];
    const afterVerdict = VERDICT_OF[after.reason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  const verifyAll = input.candidates.length;
  const checksSavedMilli = verifyAll === 0 ? 0 : Math.round(((verifyAll - base.checks) * 1000) / verifyAll);

  return {
    id: input.id,
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    decidingSignal: SIGNAL_OF[base.reason],
    candidateCount: verifyAll,
    failedCount: base.failedCount,
    supersededCount: base.supersededCount,
    missingCount: base.missingCount,
    currentCount: base.currentCount,
    closureSize: base.closureKeys.size,
    checks: base.checks,
    verifyAll,
    checksSavedMilli,
    retrievalWindow: input.retrievalWindow,
    tetherRatesMilli: TETHER_RATES_MILLI,
    withdrawnIds: base.withdrawnIds,
    recheckedIds: base.recheckedIds,
    trustedIds: base.trustedIds,
    ablations,
  };
}

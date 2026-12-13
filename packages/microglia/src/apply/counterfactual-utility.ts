/**
 * Counterfactual marginal utility verification (R272).
 *
 * arXiv 2611.15600 "MemCredit: From Relevance to Utility for Decision-Time Memory in Long-Horizon Web
 * Agents" defines the policy-conditional marginal decision utility of one memory as
 *
 *   U_pi(m_i; s_t, S) = E[Q | s_t, S U {m_i}, pi] - E[Q | s_t, S, pi]
 *
 * measured by a paired environment replay: both branches start from the same verified snapshot and
 * differ only in whether m_i is rendered. Its 1,041 context-conditional interventions found utility
 * sparse (86.9% no measurable change), state-dependent (+0.176 in failure contexts vs +0.029 outside)
 * and almost uncorrelated with semantic relevance (Spearman rho = -0.011). arXiv 2605.06527 STALE adds
 * that a later observation invalidates an earlier memory without explicit negation (implicit conflict),
 * so a credit measured in a past state cannot be trusted in the present one.
 *
 * ## Domain independence
 *
 * The gate reads, per candidate, two integer decision-quality readings (with / without the memory,
 * permille) and two released-metadata verification guards: `paired` (the two branches came from one
 * verified snapshot) and `state` (the recorded state still matches the current decision state). It
 * knows no task vocabulary, provider or benchmark. Item text is echoed but never consulted - directly
 * productizing MemCredit's finding that relevance is not a proxy for utility.
 *
 * ## Status and strictness
 *
 * If either guard fails or is unresolved the credit is untrustworthy -> `unresolved` (delta forced to
 * 0, flag withheld). Otherwise the sign of the integer delta decides `beneficial` / `neutral` /
 * `detrimental`. A set with any detrimental memory is `quarantined`; else any unresolved is
 * `unresolved` (fail-closed); else `admit`. Only detrimental memories are quarantined - neutral ones
 * are retained because most memories have no measurable effect and withholding them would discard
 * the sparse useful ones.
 *
 * ## Discipline
 *
 * Integer arithmetic only; no floating point crosses the product / reader boundary. Every guard
 * refuses rather than defaults. Ablations remove one guard (treat it as pass) and report the verdict,
 * net utility and unmasked detrimental ids, so each guard's net contribution is measurable.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Per-guard verification state, supplied from released metadata (never inferred from text). */
export const CU_TRI_STATES = ['pass', 'fail', 'unresolved'] as const;
export type CuTri = (typeof CU_TRI_STATES)[number];

/** Per-memory status from the signed counterfactual delta when both guards pass. */
export const CU_STATUSES = ['beneficial', 'neutral', 'detrimental', 'unresolved'] as const;
export type CuStatus = (typeof CU_STATUSES)[number];

/** Set verdicts; `quarantine` and `unresolved` withhold flagged ids. */
export const CU_VERDICTS = ['admit', 'quarantine', 'unresolved'] as const;
export type CuVerdict = (typeof CU_VERDICTS)[number];

/** Reasons; `clean` names the no-harm rung. */
export const CU_REASONS = ['clean', 'detrimental', 'unresolved'] as const;
export type CuReason = (typeof CU_REASONS)[number];

/** The two released-metadata guards, in fixed order. */
export const CU_GUARDS = ['paired', 'state'] as const;
export type CuGuard = (typeof CU_GUARDS)[number];

/** Guards each ablation may remove. */
export const CU_ABLATABLE = ['paired', 'state'] as const;

/** Decision quality is an integer permille in [0, 1000]. */
export const CU_QUALITY_MAX = 1000;

/** One candidate memory with its released counterfactual credit and two verification guards. */
export type CuItem = {
  readonly id: string;
  /** Echoed into the reading for traceability; never consulted by any decision. */
  readonly text: string;
  readonly paired: CuTri;
  readonly state: CuTri;
  /** Decision quality Q with the memory rendered, in permille. */
  readonly withQuality: number;
  /** Decision quality Q without the memory, in permille. */
  readonly withoutQuality: number;
};

/** Removing one guard re-runs the classification with that guard treated as pass. */
export type CuAblation = {
  readonly id: string;
  readonly removedGuard: CuGuard;
};

export type CuAblationReading = {
  readonly id: string;
  readonly removedGuard: CuGuard;
  readonly beforeVerdict: CuVerdict;
  readonly afterVerdict: CuVerdict;
  readonly beforeNetUtilityMilli: number;
  readonly afterNetUtilityMilli: number;
  /** Items that were not detrimental with the guard on but became detrimental with it off. */
  readonly unmaskedDetrimentalIds: readonly string[];
  readonly changed: boolean;
};

export type CounterfactualUtilityInput = {
  readonly id: string;
  readonly items: readonly CuItem[];
  readonly ablations?: readonly CuAblation[];
};

export type CuItemStatus = {
  readonly id: string;
  readonly status: CuStatus;
  /** Signed marginal utility in permille, 0 when the credit is unresolved. */
  readonly deltaMilli: number;
  readonly failedGuards: readonly CuGuard[];
  readonly unresolvedGuards: readonly CuGuard[];
};

/** Permille rates of each status category over all candidates. */
export type UtilityRates = {
  readonly beneficialPermille: number;
  readonly neutralPermille: number;
  readonly detrimentalPermille: number;
  readonly unresolvedPermille: number;
};

export type CounterfactualUtilityGate = {
  readonly id: string;
  readonly verdict: CuVerdict;
  readonly reason: CuReason;
  readonly statuses: readonly CuItemStatus[];
  readonly beneficialIds: readonly string[];
  readonly neutralIds: readonly string[];
  readonly detrimentalIds: readonly string[];
  readonly unresolvedIds: readonly string[];
  /** All withheld ids: detrimental UNION unresolved (fail-closed). */
  readonly flaggedIds: readonly string[];
  readonly candidates: number;
  readonly rates: UtilityRates;
  /** Sum of resolved deltas (permille); unresolved credits contribute 0. */
  readonly netUtilityMilli: number;
  /** netUtilityMilli / number of resolved items, integer floor; 0 on the empty set. */
  readonly meanUtilityMilli: number;
  readonly ablations: readonly CuAblationReading[];
};

const TRI_SET: ReadonlySet<string> = new Set<string>(CU_TRI_STATES);
const GUARD_SET: ReadonlySet<string> = new Set<string>(CU_ABLATABLE);

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isQuality = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= CU_QUALITY_MAX;

function fail(input: CounterfactualUtilityInput, message: string, extra: Record<string, unknown>): never {
  throw new MicrogliaError('MG_E_CONFIG', `counterfactual utility '${input.id}': ${message}`, extra);
}

function validateItem(input: CounterfactualUtilityInput, item: unknown, index: number): asserts item is CuItem {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    fail(input, `items[${index}] must be an object`, { index });
  }
  const candidate = item as Record<string, unknown>;
  if (!isNonBlank(candidate.id)) fail(input, `items[${index}].id must be non-blank`, { index });
  if (typeof candidate.text !== 'string') fail(input, `items[${index}].text must be a string`, { index });
  for (const guard of CU_GUARDS) {
    if (typeof candidate[guard] !== 'string' || !TRI_SET.has(candidate[guard] as string)) {
      fail(input, `items[${index}].${guard} must be a tri-state`, { index, guard });
    }
  }
  if (!isQuality(candidate.withQuality)) {
    fail(input, `items[${index}].withQuality must be an integer permille in [0, ${CU_QUALITY_MAX}]`, { index });
  }
  if (!isQuality(candidate.withoutQuality)) {
    fail(input, `items[${index}].withoutQuality must be an integer permille in [0, ${CU_QUALITY_MAX}]`, { index });
  }
}

/** Classify one item given the set of guards removed by an ablation. */
function statusOf(
  item: CuItem,
  disabled: ReadonlySet<string>,
): { status: CuStatus; deltaMilli: number; failedGuards: CuGuard[]; unresolvedGuards: CuGuard[] } {
  const failedGuards: CuGuard[] = [];
  const unresolvedGuards: CuGuard[] = [];
  for (const guard of CU_GUARDS) {
    if (disabled.has(guard)) continue;
    const value = item[guard];
    if (value === 'fail') failedGuards.push(guard);
    else if (value === 'unresolved') unresolvedGuards.push(guard);
  }
  if (failedGuards.length > 0 || unresolvedGuards.length > 0) {
    return { status: 'unresolved', deltaMilli: 0, failedGuards, unresolvedGuards };
  }
  const deltaMilli = item.withQuality - item.withoutQuality;
  const status: CuStatus = deltaMilli > 0 ? 'beneficial' : deltaMilli < 0 ? 'detrimental' : 'neutral';
  return { status, deltaMilli, failedGuards, unresolvedGuards };
}

/** Set verdict: a detrimental memory is quarantined; else an unresolved is fail-closed; else admit. */
function decide(statuses: readonly CuStatus[]): { verdict: CuVerdict; reason: CuReason } {
  if (statuses.includes('detrimental')) return { verdict: 'quarantine', reason: 'detrimental' };
  if (statuses.includes('unresolved')) return { verdict: 'unresolved', reason: 'unresolved' };
  return { verdict: 'admit', reason: 'clean' };
}

/** Integer permille of a count over a total; zero on the empty set (these are category counts). */
const permille = (part: number, total: number): number =>
  total === 0 ? 0 : Math.floor((1000 * part) / total);

function aggregate(statuses: readonly CuItemStatus[]): {
  rates: UtilityRates;
  netUtilityMilli: number;
  meanUtilityMilli: number;
} {
  const total = statuses.length;
  let beneficial = 0;
  let neutral = 0;
  let detrimental = 0;
  let unresolved = 0;
  let net = 0;
  let resolved = 0;
  for (const entry of statuses) {
    switch (entry.status) {
      case 'beneficial': beneficial += 1; break;
      case 'neutral': neutral += 1; break;
      case 'detrimental': detrimental += 1; break;
      case 'unresolved': unresolved += 1; break;
    }
    if (entry.status !== 'unresolved') {
      net += entry.deltaMilli;
      resolved += 1;
    }
  }
  return {
    rates: {
      beneficialPermille: permille(beneficial, total),
      neutralPermille: permille(neutral, total),
      detrimentalPermille: permille(detrimental, total),
      unresolvedPermille: permille(unresolved, total),
    },
    netUtilityMilli: net,
    meanUtilityMilli: resolved === 0 ? 0 : Math.floor(net / resolved),
  };
}

/**
 * Verify counterfactual marginal utility from released metadata.
 *
 * Pure and deterministic; every guard refuses. The returned reading is fully determined by the input
 * bytes, so the TS product, the independent Python reader and a replay over published data can be
 * compared field by field.
 */
export function counterfactualUtility(input: CounterfactualUtilityInput): CounterfactualUtilityGate {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'counterfactual utility id must be a non-blank string', { id: input.id });
  }
  if (!Array.isArray(input.items)) {
    fail(input, 'items must be an array', {});
  }
  input.items.forEach((item, index) => validateItem(input, item, index));
  if (input.ablations !== undefined && !Array.isArray(input.ablations)) {
    fail(input, 'ablations must be an array', {});
  }

  const seen = new Set<string>();
  for (const ablation of input.ablations ?? []) {
    if (typeof ablation !== 'object' || ablation === null || Array.isArray(ablation)) {
      fail(input, 'every ablation must be an object', {});
    }
    if (!isNonBlank(ablation.id)) fail(input, 'ablation id must be non-blank', {});
    if (seen.has(ablation.id)) fail(input, `duplicate ablation id '${ablation.id}'`, { id: ablation.id });
    seen.add(ablation.id);
    if (typeof ablation.removedGuard !== 'string' || !GUARD_SET.has(ablation.removedGuard)) {
      fail(input, `ablation '${ablation.id}' names a guard that cannot be removed`, {
        id: ablation.id,
        guard: ablation.removedGuard,
      });
    }
  }

  const none = new Set<string>();
  const classified = input.items.map((rec) => ({ id: rec.id, ...statusOf(rec, none) }));
  const statuses: CuItemStatus[] = classified.map((entry) => ({
    id: entry.id,
    status: entry.status,
    deltaMilli: entry.deltaMilli,
    failedGuards: entry.failedGuards,
    unresolvedGuards: entry.unresolvedGuards,
  }));
  const verdict = decide(classified.map((entry) => entry.status));

  const beneficialIds = statuses.filter((entry) => entry.status === 'beneficial').map((entry) => entry.id);
  const neutralIds = statuses.filter((entry) => entry.status === 'neutral').map((entry) => entry.id);
  const detrimentalIds = statuses.filter((entry) => entry.status === 'detrimental').map((entry) => entry.id);
  const unresolvedIds = statuses.filter((entry) => entry.status === 'unresolved').map((entry) => entry.id);
  const flaggedIds = [...detrimentalIds, ...unresolvedIds];
  const { rates, netUtilityMilli, meanUtilityMilli } = aggregate(statuses);

  const ablationReadings: CuAblationReading[] = (input.ablations ?? []).map((ablation) => {
    const disabled = new Set<string>([ablation.removedGuard]);
    const after = input.items.map((rec) => statusOf(rec, disabled));
    const afterVerdict = decide(after.map((entry) => entry.status)).verdict;
    const afterAgg = aggregate(after.map((entry, index) => ({
      id: input.items[index]?.id ?? '',
      status: entry.status,
      deltaMilli: entry.deltaMilli,
      failedGuards: entry.failedGuards,
      unresolvedGuards: entry.unresolvedGuards,
    })));
    const baseDetrimental = new Set(detrimentalIds);
    const unmaskedDetrimentalIds = after
      .map((entry, index) => ({ id: input.items[index]?.id ?? '', status: entry.status }))
      .filter((entry) => entry.status === 'detrimental' && !baseDetrimental.has(entry.id))
      .map((entry) => entry.id);
    return {
      id: ablation.id,
      removedGuard: ablation.removedGuard,
      beforeVerdict: verdict.verdict,
      afterVerdict,
      beforeNetUtilityMilli: netUtilityMilli,
      afterNetUtilityMilli: afterAgg.netUtilityMilli,
      unmaskedDetrimentalIds,
      changed: afterVerdict !== verdict.verdict || afterAgg.netUtilityMilli !== netUtilityMilli,
    };
  });

  return {
    id: input.id,
    verdict: verdict.verdict,
    reason: verdict.reason,
    statuses,
    beneficialIds,
    neutralIds,
    detrimentalIds,
    unresolvedIds,
    flaggedIds,
    candidates: input.items.length,
    rates,
    netUtilityMilli,
    meanUtilityMilli,
    ablations: ablationReadings,
  };
}

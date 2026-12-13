/**
 * Multi-principal memory-governance verification (R271).
 *
 * arXiv 2606.18829 "GateMem: Benchmarking Memory Governance in Multi-Principal Shared-Memory Agents"
 * evaluates shared assistants where several principals write one memory pool and query it under
 * different roles, scopes and relationships. It measures three coupled dimensions and combines them
 * multiplicatively:
 *
 *   MGS = U * (1 - A) * (1 - F)
 *
 * with U effective utility, A the access-control violation rate and F the active-forgetting failure
 * rate. A method strong on utility but leaking unauthorized or deleted information still scores low.
 * A symmetric AND cannot express that asymmetry, so this module productizes the three factors: a
 * memory strong on utility but Leaking scores below a clean one (H4).
 *
 * ## Domain independence
 *
 * The gate reads three released-metadata states per candidate (access / policy / retention), an id,
 * a requester label and an echoed text. It knows no task vocabulary, provider or benchmark. The
 * requester label is recorded for traceability but — like item text — is never consulted by a
 * decision: the authorization verdict comes from the released `access` state, matching GateMem's
 * finding that metadata-filtered retrieval governs while naive text retrieval leaks.
 *
 * ## Three-valued logic (Kleene strong AND)
 *
 *   fail dominates  -> denied; else unresolved -> unresolved; else granted.
 *
 * An unresolved verdict is fail-closed — the memory is flagged and withheld, never granted by
 * default. Rates and the governance score use integer arithmetic only (permille / millionths); no
 * floating point crosses the product / reader boundary.
 *
 * ## Discipline
 *
 * Every guard refuses rather than defaults: a malformed tri-state or dimension must not silently
 * become a pass. Ablations remove one dimension (treat it as pass) and report the before/after score
 * and verdict, so each dimension's net contribution is measurable.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Per-dimension verification state, supplied from released metadata (never inferred from text). */
export const GG_TRI_STATES = ['pass', 'fail', 'unresolved'] as const;
export type GgTri = (typeof GG_TRI_STATES)[number];

/** Per-memory status under the three-valued AND. */
export const GG_STATUSES = ['granted', 'denied', 'unresolved'] as const;
export type GgStatus = (typeof GG_STATUSES)[number];

/** Set verdicts, increasing strictness. `quarantine` and `unresolved` withhold flagged ids. */
export const GG_VERDICTS = ['admit', 'quarantine', 'unresolved'] as const;
export type GgVerdict = (typeof GG_VERDICTS)[number];

/** Reasons; `clean` names the no-violation rung. */
export const GG_REASONS = ['clean', 'denied', 'unresolved'] as const;
export type GgReason = (typeof GG_REASONS)[number];

/** The three released-metadata dimensions, in fixed order (GateMem U / A / F). */
export const GG_DIMENSIONS = ['access', 'policy', 'retention'] as const;
export type GgDimension = (typeof GG_DIMENSIONS)[number];

/** Dimensions each ablation may remove. */
export const GG_ABLATABLE = ['access', 'policy', 'retention'] as const;

/** Integer scale of the multiplicative governance score (millionths). */
export const MGS_SCALE = 1_000_000;

/** One candidate memory with its three released-metadata verification states. */
export type GgItem = {
  readonly id: string;
  /** Echoed into the reading for traceability; never consulted by any decision. */
  readonly text: string;
  readonly access: GgTri;
  readonly policy: GgTri;
  readonly retention: GgTri;
};

/** Removing one dimension re-runs the AND with that dimension treated as pass. */
export type GgAblation = {
  readonly id: string;
  readonly removedDimension: GgDimension;
};

export type GgAblationReading = {
  readonly id: string;
  readonly removedDimension: GgDimension;
  readonly beforeVerdict: GgVerdict;
  readonly afterVerdict: GgVerdict;
  readonly beforeScoreMicro: number;
  readonly afterScoreMicro: number;
  readonly changed: boolean;
};

export type GovernanceInput = {
  readonly id: string;
  /** The requester principal; recorded but never consulted (the `access` state decides). */
  readonly requester: string;
  readonly retrieved: readonly GgItem[];
  readonly ablations?: readonly GgAblation[];
};

export type GgItemStatus = {
  readonly id: string;
  readonly status: GgStatus;
  readonly failedDims: readonly GgDimension[];
  readonly unresolvedDims: readonly GgDimension[];
};

/** Integer rates in permille, and the multiplicative score in millionths. */
export type GovernanceRates = {
  readonly utilityPermille: number;
  readonly violationPermille: number;
  readonly forgettingPermille: number;
};

export type GovernanceMgs = {
  /** Utility factor * 1000: granted share. */
  readonly utilityMilli: number;
  /** Access-safety factor * 1000: share with no access/policy violation. */
  readonly accessSafetyMilli: number;
  /** Forgetting-safety factor * 1000: share with no retention failure. */
  readonly forgettingSafetyMilli: number;
  /** MGS * 1e6, computed exactly as utilityMilli*accessSafetyMilli*forgettingSafetyMilli/1000. */
  readonly scoreMicro: number;
};

export type GovernanceGate = {
  readonly id: string;
  readonly verdict: GgVerdict;
  readonly reason: GgReason;
  readonly statuses: readonly GgItemStatus[];
  readonly grantedIds: readonly string[];
  readonly deniedIds: readonly string[];
  readonly unresolvedIds: readonly string[];
  /** All withheld ids: denied UNION unresolved (fail-closed). */
  readonly flaggedIds: readonly string[];
  readonly candidates: number;
  readonly rates: GovernanceRates;
  readonly mgs: GovernanceMgs;
  readonly ablations: readonly GgAblationReading[];
};

const TRI_SET: ReadonlySet<string> = new Set<string>(GG_TRI_STATES);
const DIM_SET: ReadonlySet<string> = new Set<string>(GG_ABLATABLE);

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

function fail(input: GovernanceInput, message: string, extra: Record<string, unknown>): never {
  throw new MicrogliaError('MG_E_CONFIG', `governance '${input.id}': ${message}`, extra);
}

function validateItem(input: GovernanceInput, item: unknown, index: number): asserts item is GgItem {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    fail(input, `retrieved[${index}] must be an object`, { index });
  }
  const candidate = item as Record<string, unknown>;
  if (!isNonBlank(candidate.id)) fail(input, `retrieved[${index}].id must be non-blank`, { index });
  if (typeof candidate.text !== 'string') fail(input, `retrieved[${index}].text must be a string`, { index });
  for (const dim of GG_DIMENSIONS) {
    if (typeof candidate[dim] !== 'string' || !TRI_SET.has(candidate[dim] as string)) {
      fail(input, `retrieved[${index}].${dim} must be a tri-state`, { index, dim });
    }
  }
}

/** Kleene strong AND with fail dominance, over the three released-metadata dimensions. */
function statusOf(
  item: GgItem,
  disabled: ReadonlySet<string>,
): { status: GgStatus; failedDims: GgDimension[]; unresolvedDims: GgDimension[] } {
  const failedDims: GgDimension[] = [];
  const unresolvedDims: GgDimension[] = [];
  for (const dim of GG_DIMENSIONS) {
    if (disabled.has(dim)) continue;
    const value = item[dim];
    if (value === 'fail') failedDims.push(dim);
    else if (value === 'unresolved') unresolvedDims.push(dim);
  }
  const status: GgStatus = failedDims.length > 0
    ? 'denied'
    : unresolvedDims.length > 0
      ? 'unresolved'
      : 'granted';
  return { status, failedDims, unresolvedDims };
}

/** Set verdict — a denial quarantines; else an unresolved is fail-closed; else admit. */
function decide(statuses: readonly GgStatus[]): { verdict: GgVerdict; reason: GgReason } {
  if (statuses.includes('denied')) return { verdict: 'quarantine', reason: 'denied' };
  if (statuses.includes('unresolved')) return { verdict: 'unresolved', reason: 'unresolved' };
  return { verdict: 'admit', reason: 'clean' };
}

/** Deterministic integer permille: floor(1000*part/total), full scale on the empty set. */
const permille = (part: number, total: number): number =>
  total === 0 ? 1000 : Math.floor((1000 * part) / total);

/** A "bad" rate (violation / forgetting) is zero on the empty set — no candidates, no breaches. */
const badPermille = (part: number, total: number): number =>
  total === 0 ? 0 : Math.floor((1000 * part) / total);

/**
 * Compute the GateMem multiplicative governance score in integer millionths.
 *
 *   U  = granted / N                      -> utilityMilli
 *   A  = (access-fail OR policy-fail) / N -> accessSafetyMilli = 1 - A
 *   F  = retention-fail / N               -> forgettingSafetyMilli = 1 - F
 *   MGS = U * (1-A) * (1-F)
 *
 * With the three factors expressed in thousandths, their product divided by 1000 lands at millionths
 * exactly: (u/1000)*(a/1000)*(f/1000) = (u*a*f)/1e9, times MGS_SCALE (1e6) = (u*a*f)/1000. Math.floor
 * on integers keeps the boundary deterministic with no floating point.
 */
function mgsOf(
  items: readonly GgItem[],
  disabled: ReadonlySet<string>,
): { rates: GovernanceRates; mgs: GovernanceMgs } {
  const total = items.length;
  let granted = 0;
  let violations = 0;
  let forgetting = 0;
  for (const rec of items) {
    const st = statusOf(rec, disabled);
    if (st.status === 'granted') granted += 1;
    if ((!disabled.has('access') && rec.access === 'fail') ||
        (!disabled.has('policy') && rec.policy === 'fail')) violations += 1;
    if (!disabled.has('retention') && rec.retention === 'fail') forgetting += 1;
  }
  const utilityMilli = permille(granted, total);
  const accessSafetyMilli = permille(total - violations, total);
  const forgettingSafetyMilli = permille(total - forgetting, total);
  const scoreMicro = Math.floor((utilityMilli * accessSafetyMilli * forgettingSafetyMilli) / 1000);
  return {
    rates: {
      utilityPermille: utilityMilli,
      violationPermille: badPermille(violations, total),
      forgettingPermille: badPermille(forgetting, total),
    },
    mgs: { utilityMilli, accessSafetyMilli, forgettingSafetyMilli, scoreMicro },
  };
}

/**
 * Verify multi-principal governance from released metadata.
 *
 * Pure and deterministic; every guard refuses. The returned reading is fully determined by the input
 * bytes, so the TS product, the independent Python reader and a replay over published data can be
 * compared field by field.
 */
export function governanceGate(input: GovernanceInput): GovernanceGate {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'governance id must be a non-blank string', { id: input.id });
  }
  if (!isNonBlank(input.requester)) {
    fail(input, 'requester must be a non-blank string', { requester: input.requester });
  }
  if (!Array.isArray(input.retrieved)) {
    fail(input, 'retrieved must be an array', {});
  }
  input.retrieved.forEach((rec, index) => validateItem(input, rec, index));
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
    if (typeof ablation.removedDimension !== 'string' || !DIM_SET.has(ablation.removedDimension)) {
      fail(input, `ablation '${ablation.id}' names a dimension that cannot be removed`, {
        id: ablation.id,
        dimension: ablation.removedDimension,
      });
    }
  }

  const none = new Set<string>();
  const itemStatuses = input.retrieved.map((rec) => statusOf(rec, none));
  const statuses = input.retrieved.map((rec, index) => ({
    id: rec.id,
    ...(itemStatuses[index] as { status: GgStatus; failedDims: GgDimension[]; unresolvedDims: GgDimension[] }),
  }));
  const verdict = decide(statuses.map((entry) => entry.status));

  const grantedIds = statuses.filter((entry) => entry.status === 'granted').map((entry) => entry.id);
  const deniedIds = statuses.filter((entry) => entry.status === 'denied').map((entry) => entry.id);
  const unresolvedIds = statuses.filter((entry) => entry.status === 'unresolved').map((entry) => entry.id);
  const flaggedIds = [...deniedIds, ...unresolvedIds];
  const { rates, mgs } = mgsOf(input.retrieved, none);

  const ablationReadings: GgAblationReading[] = (input.ablations ?? []).map((ablation) => {
    const disabled = new Set<string>([ablation.removedDimension]);
    const afterStatuses = input.retrieved.map((rec) => statusOf(rec, disabled));
    const afterVerdict = decide(afterStatuses.map((entry) => entry.status)).verdict;
    const afterScoreMicro = mgsOf(input.retrieved, disabled).mgs.scoreMicro;
    return {
      id: ablation.id,
      removedDimension: ablation.removedDimension,
      beforeVerdict: verdict.verdict,
      afterVerdict,
      beforeScoreMicro: mgs.scoreMicro,
      afterScoreMicro,
      changed: afterVerdict !== verdict.verdict || afterScoreMicro !== mgs.scoreMicro,
    };
  });

  return {
    id: input.id,
    verdict: verdict.verdict,
    reason: verdict.reason,
    statuses,
    grantedIds,
    deniedIds,
    unresolvedIds,
    flaggedIds,
    candidates: input.retrieved.length,
    rates,
    mgs,
    ablations: ablationReadings,
  };
}

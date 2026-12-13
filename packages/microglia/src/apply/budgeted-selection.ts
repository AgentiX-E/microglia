/**
 * Budgeted memory selection gate (R273).
 *
 * arXiv 2611.15600 "MemCredit: From Relevance to Utility for Decision-Time Memory in Long-Horizon Web
 * Agents" defines runtime selection as a greedy packing under a token ceiling:
 *
 *   F_t^(k) = { m in C_t \ S^k | L(S^k U {m}) <= B, delta_hat_i(S^k, B) > threshold }
 *   d_i(S)  = max(1, L(S U {m_i}) - L(S))
 *   i_k     = argmax delta_hat_i(S^k, B) / d_i(S^k)
 *
 * Scores are recomputed after every insertion so a candidate's priority falls once related
 * information has been selected, and "the budget is a ceiling rather than a requirement to fill the
 * context". Semantic relevance limits candidate generation but is never interpolated into the score
 * (relevance-only rho=-0.031 vs full estimator rho=+0.220; a 50/50 blend drops 84.33% to 78.36%).
 *
 * ## Domain independence
 *
 * The gate reads, per candidate, an integer counterfactual credit (permille), its marginal token
 * cost, a relevance reading that is echoed but never consulted in the primary run, an overlap
 * permille used for the deterministic redundancy rescore, a group id, and a released-metadata credit
 * validity (pass/fail/unresolved). It knows no task vocabulary, provider or benchmark.
 *
 * ## Strictness
 *
 * A credit reading that is `unresolved` fails closed: the whole set is withheld and flagged. A
 * `fail` reading isolates that item but lets the rest be selected. Otherwise the integer greedy
 * chooses a subset; an empty subset is `quarantine`, a non-empty one is `admit`.
 *
 * ## Discipline
 *
 * Integer arithmetic only. Credit-per-token is compared by cross multiplication (never floating
 * point); the threshold comparison is strict. Three ablations - removing the rescore, blending
 * relevance, and treating the ceiling as a quota - each rerun the selection and report the delta so
 * every MemCredit decision's net contribution is measurable. Every guard refuses rather than
 * defaults, and duplicate ids are rejected for determinism.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Credit-validity states, supplied from released metadata (never inferred from text). */
export const BS_TRI_STATES = ['pass', 'fail', 'unresolved'] as const;
export type BsTri = (typeof BS_TRI_STATES)[number];

/** Set verdicts; `quarantine` and `unresolved` withhold the flagged ids. */
export const BS_VERDICTS = ['admit', 'quarantine', 'unresolved'] as const;
export type BsVerdict = (typeof BS_VERDICTS)[number];

/** Reasons; `clean` names the admitted rung. */
export const BS_REASONS = ['clean', 'no-eligible', 'unresolved'] as const;
export type BsReason = (typeof BS_REASONS)[number];

/** The three decisions an ablation may remove, each tied to a published negative result. */
export const BS_ABLATABLE = ['no-rescore', 'blend-relevance', 'fill-budget'] as const;
export type BsAblatable = (typeof BS_ABLATABLE)[number];

/** Credit, relevance and overlap are integer permille in [0, 1000]. */
export const BS_QUALITY_MAX = 1000;

/** One candidate memory with its released credit and selection metadata. */
export type BsItem = {
  readonly id: string;
  /** Echoed for traceability; never consulted by any decision. */
  readonly text: string;
  /** Marginal token cost d_i(S) of adding this memory. */
  readonly tokenCost: number;
  /** Counterfactual decision credit delta_hat, permille. */
  readonly creditMilli: number;
  /** Semantic relevance, permille; echoed and used only by the blend-relevance ablation. */
  readonly relevanceMilli: number;
  /** Credit removed when a same-group item is already selected, permille. */
  readonly overlapMilli: number;
  /** Redundancy group used by the deterministic rescore. */
  readonly group: string;
  readonly creditValid: BsTri;
};

export type BsAblation = {
  readonly id: string;
  readonly remove: BsAblatable;
};

export type BsAblationReading = {
  readonly id: string;
  readonly remove: BsAblatable;
  readonly beforeSelectedIds: readonly string[];
  readonly afterSelectedIds: readonly string[];
  readonly beforeSpentTokens: number;
  readonly afterSpentTokens: number;
  readonly changed: boolean;
};

export type BudgetedSelectionInput = {
  readonly id: string;
  readonly budgetTokens: number;
  readonly minCreditPermille: number;
  readonly items: readonly BsItem[];
  readonly ablations?: readonly BsAblation[];
};

/** One greedy insertion, with the effective (rescored) credit that won that round. */
export type BsSelection = {
  readonly id: string;
  readonly effCreditMilli: number;
  readonly tokenCost: number;
  readonly spentAfter: number;
};

export type BudgetedSelectionGate = {
  readonly id: string;
  readonly verdict: BsVerdict;
  readonly reason: BsReason;
  /** Selected ids in insertion order (the whitelist that reaches the prompt). */
  readonly selectedIds: readonly string[];
  /** Every id not selected: failed/unresolved credits plus budget- or threshold-excluded ones. */
  readonly flaggedIds: readonly string[];
  readonly unresolvedIds: readonly string[];
  readonly selections: readonly BsSelection[];
  readonly spentTokens: number;
  readonly budgetTokens: number;
  readonly minCreditPermille: number;
  readonly candidates: number;
  /** Always true: relevance is recalled but never scored in the primary run. */
  readonly relevanceIgnored: true;
  readonly ablations: readonly BsAblationReading[];
};

const TRI_SET: ReadonlySet<string> = new Set<string>(BS_TRI_STATES);
const ABLATION_SET: ReadonlySet<string> = new Set<string>(BS_ABLATABLE);

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isQuality = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= BS_QUALITY_MAX;

const isCost = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

function fail(input: BudgetedSelectionInput, message: string, extra: Record<string, unknown>): never {
  throw new MicrogliaError('MG_E_CONFIG', `budgeted selection '${input.id}': ${message}`, extra);
}

function validateItem(input: BudgetedSelectionInput, item: unknown, index: number): asserts item is BsItem {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    fail(input, `items[${index}] must be an object`, { index });
  }
  const candidate = item as Record<string, unknown>;
  if (!isNonBlank(candidate.id)) fail(input, `items[${index}].id must be non-blank`, { index });
  if (typeof candidate.text !== 'string') fail(input, `items[${index}].text must be a string`, { index });
  if (!isCost(candidate.tokenCost)) fail(input, `items[${index}].tokenCost must be a positive integer`, { index });
  for (const key of ['creditMilli', 'relevanceMilli', 'overlapMilli'] as const) {
    if (!isQuality(candidate[key])) {
      fail(input, `items[${index}].${key} must be an integer permille in [0, ${BS_QUALITY_MAX}]`, { index, key });
    }
  }
  if (!isNonBlank(candidate.group)) fail(input, `items[${index}].group must be non-blank`, { index });
  if (typeof candidate.creditValid !== 'string' || !TRI_SET.has(candidate.creditValid)) {
    fail(input, `items[${index}].creditValid must be a tri-state`, { index });
  }
}

type RunOptions = {
  readonly rescore: boolean;
  readonly blend: boolean;
  readonly threshold: number;
};

type RunResult = {
  readonly selectedIds: string[];
  readonly selections: BsSelection[];
  readonly spentTokens: number;
};

/** Effective credit after an optional deterministic rescore and/or relevance blend. */
function effectiveCredit(item: BsItem, selected: readonly BsItem[], options: RunOptions): number {
  let credit = options.blend
    ? Math.floor((item.creditMilli + item.relevanceMilli) / 2)
    : item.creditMilli;
  if (options.rescore && selected.some((entry) => entry.group === item.group)) {
    credit = Math.max(0, credit - item.overlapMilli);
  }
  return credit;
}

/** True when candidate `a` outranks `b` by integer credit-per-token, with an id tie-break. */
function outranks(
  a: { id: string; eff: number; cost: number },
  b: { id: string; eff: number; cost: number },
): boolean {
  const left = a.eff * b.cost;
  const right = b.eff * a.cost;
  if (left !== right) return left > right;
  return a.id < b.id;
}

/**
 * Greedy credit-per-token packing under a token ceiling, rescoring after every insertion.
 * Only `pass` credits are eligible; `fail` and `unresolved` credits are never selected.
 */
function runSelection(items: readonly BsItem[], budget: number, options: RunOptions): RunResult {
  const pending = items.filter((item) => item.creditValid === 'pass').map((item) => ({ ...item }));
  const selected: BsItem[] = [];
  const selections: BsSelection[] = [];
  let spent = 0;
  while (pending.length > 0) {
    let best: { item: BsItem; eff: number } | undefined;
    for (const candidate of pending) {
      const eff = effectiveCredit(candidate, selected, options);
      if (eff <= options.threshold) continue;
      if (spent + candidate.tokenCost > budget) continue;
      if (
        best === undefined ||
        outranks(
          { id: candidate.id, eff, cost: candidate.tokenCost },
          { id: best.item.id, eff: best.eff, cost: best.item.tokenCost },
        )
      ) {
        best = { item: candidate, eff };
      }
    }
    if (best === undefined) break;
    selected.push(best.item);
    spent += best.item.tokenCost;
    selections.push({
      id: best.item.id,
      effCreditMilli: best.eff,
      tokenCost: best.item.tokenCost,
      spentAfter: spent,
    });
    const chosenId = best.item.id;
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (pending[i]?.id === chosenId) pending.splice(i, 1);
    }
  }
  return { selectedIds: selected.map((item) => item.id), selections, spentTokens: spent };
}

const DEFAULT_OPTIONS: RunOptions = { rescore: true, blend: false, threshold: 0 };

/**
 * Select a budgeted memory subset from released metadata, deterministic and integer-exact.
 *
 * The returned reading is fully determined by the input bytes, so the TS product, the independent
 * Python reader and a published-data replay can be compared field by field.
 */
export function budgetedSelection(input: BudgetedSelectionInput): BudgetedSelectionGate {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'budgeted selection id must be a non-blank string', { id: input.id });
  }
  if (!isCost(input.budgetTokens)) fail(input, 'budgetTokens must be a positive integer', {});
  if (!isQuality(input.minCreditPermille)) fail(input, 'minCreditPermille must be an integer permille', {});
  if (!Array.isArray(input.items)) fail(input, 'items must be an array', {});
  input.items.forEach((item, index) => validateItem(input, item, index));

  const itemIds = new Set<string>();
  for (const item of input.items) {
    if (itemIds.has(item.id)) fail(input, `duplicate item id '${item.id}'`, { id: item.id });
    itemIds.add(item.id);
  }
  if (input.ablations !== undefined && !Array.isArray(input.ablations)) {
    fail(input, 'ablations must be an array', {});
  }
  const ablationIds = new Set<string>();
  for (const ablation of input.ablations ?? []) {
    if (typeof ablation !== 'object' || ablation === null || Array.isArray(ablation)) {
      fail(input, 'every ablation must be an object', {});
    }
    if (!isNonBlank(ablation.id)) fail(input, 'ablation id must be non-blank', {});
    if (ablationIds.has(ablation.id)) fail(input, `duplicate ablation id '${ablation.id}'`, { id: ablation.id });
    ablationIds.add(ablation.id);
    if (typeof ablation.remove !== 'string' || !ABLATION_SET.has(ablation.remove)) {
      fail(input, `ablation '${ablation.id}' names a target that cannot be removed`, {
        id: ablation.id,
        remove: ablation.remove,
      });
    }
  }

  const unresolvedIds = input.items.filter((item) => item.creditValid === 'unresolved').map((item) => item.id);
  const mainOptions: RunOptions = { ...DEFAULT_OPTIONS, threshold: input.minCreditPermille };
  const main = runSelection(input.items, input.budgetTokens, mainOptions);

  let verdict: BsVerdict;
  let reason: BsReason;
  let selectedIds: string[];
  let selections: BsSelection[];
  let spentTokens: number;
  if (unresolvedIds.length > 0) {
    // Fail closed: one unresolved credit makes the whole set untrustworthy and nothing is served.
    verdict = 'unresolved';
    reason = 'unresolved';
    selectedIds = [];
    selections = [];
    spentTokens = 0;
  } else if (input.items.length === 0) {
    // An empty candidate set has nothing to withhold: manufacturing a suppression would break the
    // byte-identical-when-absent contract, matching the empty-set convention of the earlier gates.
    verdict = 'admit';
    reason = 'clean';
    selectedIds = [];
    selections = [];
    spentTokens = 0;
  } else {
    verdict = main.selectedIds.length > 0 ? 'admit' : 'quarantine';
    reason = main.selectedIds.length > 0 ? 'clean' : 'no-eligible';
    selectedIds = main.selectedIds;
    selections = main.selections;
    spentTokens = main.spentTokens;
  }

  const selectedSet = new Set(selectedIds);
  const flaggedIds = input.items.map((item) => item.id).filter((id) => !selectedSet.has(id));

  const ablationReadings: BsAblationReading[] = (input.ablations ?? []).map((ablation) => {
    const options: RunOptions =
      ablation.remove === 'no-rescore'
        ? { ...mainOptions, rescore: false }
        : ablation.remove === 'blend-relevance'
          ? { ...mainOptions, blend: true }
          : { ...mainOptions, threshold: 0 };
    const after = runSelection(input.items, input.budgetTokens, options);
    return {
      id: ablation.id,
      remove: ablation.remove,
      beforeSelectedIds: selectedIds,
      afterSelectedIds: after.selectedIds,
      beforeSpentTokens: spentTokens,
      afterSpentTokens: after.spentTokens,
      changed:
        after.selectedIds.join(',') !== selectedIds.join(',') ||
        after.spentTokens !== spentTokens,
    };
  });

  return {
    id: input.id,
    verdict,
    reason,
    selectedIds,
    flaggedIds,
    unresolvedIds,
    selections,
    spentTokens,
    budgetTokens: input.budgetTokens,
    minCreditPermille: input.minCreditPermille,
    candidates: input.items.length,
    relevanceIgnored: true,
    ablations: ablationReadings,
  };
}

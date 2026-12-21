/**
 * Evaluator-evolution evidence: the small, comparable records a proposal loop produces.
 *
 * The evaluator layer (R356) describes a judge as data and scores it deterministically. This module
 * adds the evidence vocabulary the evolution loop (R357) writes — a declared edit, its M
 * (implementation) record, its G (effectiveness) record, its held-out validation record, the split
 * assignment they were computed on, and the call budget — plus the pure arithmetic the records
 * are graded with: a deterministic normal quantile, the alpha-spending threshold `z_k`, and an
 * exact one-sided sign test. Nothing here calls a model, reads a clock, or knows what a task is
 * about; it validates data and computes numbers.
 */
import { MicrogliaError } from './errors.js';
import type {
  EvaluatorField,
  EvaluatorProgram,
  EvaluatorRetirement,
  EvaluatorRule,
  EvaluatorTier,
} from './evaluator-program.js';

export const EVALUATOR_EVIDENCE_SCHEMA = 'microglia.evaluator-evidence/1' as const;
export const EVALUATOR_SPLITS_SCHEMA = 'microglia.evaluator-splits/1' as const;

/** The five gate ids the evaluator layer owns, in publication order. */
export const EVALUATOR_GATE_IDS = {
  programValid: 'V52-evaluator-program-valid',
  mgSeparated: 'V53-evaluator-mg-separated',
  confirmHeldout: 'V54-evaluator-confirm-heldout',
  retirementComplete: 'V55-evaluator-retirement-complete',
  costBudget: 'V56-evaluator-cost-budget',
} as const;

export const EVALUATOR_GATE_ORDER: readonly string[] = [
  EVALUATOR_GATE_IDS.programValid,
  EVALUATOR_GATE_IDS.mgSeparated,
  EVALUATOR_GATE_IDS.confirmHeldout,
  EVALUATOR_GATE_IDS.retirementComplete,
  EVALUATOR_GATE_IDS.costBudget,
];

export type EvaluatorVerdict = 'a' | 'b' | 'tie' | 'abstain';

export type EvidenceSplitKind = 'FIT' | 'CHECK' | 'CONFIRM';
export type EvidenceRefSplit = EvidenceSplitKind | 'PROGRAM';

/** A pointer from an evidence record back to the artefact it was computed from. */
export interface EvaluatorEvidenceRef {
  readonly split: EvidenceRefSplit;
  readonly id: string;
  readonly digest?: string;
}

/**
 * A single proposed change to a program, stated explicitly so the implementation check can
 * re-apply it deterministically and compare digests instead of trusting a rationale.
 */
export type DeclaredEdit =
  | {
      readonly kind: 'change-utility';
      readonly field: string;
      readonly value: string;
      readonly utility: number;
    }
  | { readonly kind: 'add-rule'; readonly rule: EvaluatorRule }
  | {
      readonly kind: 'add-field';
      readonly group: string;
      readonly field: EvaluatorField;
      readonly rule: EvaluatorRule;
    }
  | { readonly kind: 'retire'; readonly id: string; readonly reason: string }
  | {
      readonly kind: 'fix';
      readonly field: string;
      readonly utilities: Readonly<Record<string, number>>;
      readonly tier?: EvaluatorTier;
    };

export type EditApplication =
  | { readonly ok: true; readonly program: EvaluatorProgram }
  | { readonly ok: false; readonly detail: string };

export interface MRecord {
  readonly kind: 'M';
  readonly edit: DeclaredEdit;
  readonly beforeDigest: string;
  readonly afterDigest: string;
  readonly implemented: boolean;
  readonly detail: string;
  readonly refs: readonly EvaluatorEvidenceRef[];
}

export interface SliceResult {
  readonly slice: string;
  readonly total: number;
  readonly improved: number;
  readonly regressed: number;
  readonly delta: number;
  readonly harmed: boolean;
  readonly refs: readonly EvaluatorEvidenceRef[];
}

export interface GRecord {
  readonly kind: 'G';
  readonly split: 'CHECK';
  readonly splitDigest: string;
  readonly beforeDigest: string;
  readonly afterDigest: string;
  readonly total: number;
  readonly moved: number;
  readonly improved: number;
  readonly regressed: number;
  readonly gain: number;
  readonly signP: number;
  readonly slices: readonly SliceResult[];
  readonly passed: boolean;
  readonly detail: string;
  readonly refs: readonly EvaluatorEvidenceRef[];
}

export interface ValidateRecord {
  readonly kind: 'validate';
  readonly split: 'CONFIRM';
  readonly splitDigest: string;
  readonly beforeDigest: string;
  readonly afterDigest: string;
  readonly k: number;
  readonly alpha: number;
  readonly zK: number;
  readonly z: number;
  readonly confirmN: number;
  readonly minPerSelection: number;
  readonly moved: number;
  readonly improved: number;
  readonly regressed: number;
  readonly passed: boolean;
  readonly detail: string;
  readonly refs: readonly EvaluatorEvidenceRef[];
}

export interface SplitAssignment {
  readonly split: EvidenceSplitKind;
  readonly ids: readonly string[];
  readonly digest: string;
}

export interface SplitRecord {
  readonly schema: typeof EVALUATOR_SPLITS_SCHEMA;
  readonly seed: number;
  readonly fit: SplitAssignment;
  readonly check: SplitAssignment;
  readonly confirm: SplitAssignment;
  readonly unused: number;
}

export interface AcceptedEditEvidence {
  readonly edit: DeclaredEdit;
  readonly m: MRecord;
  readonly g: GRecord;
  readonly validation: ValidateRecord;
}

export interface BudgetRecord {
  readonly maxCalls: number;
  readonly calls: number;
  readonly prefilterHits: number;
  readonly stopped: boolean;
}

export interface EvaluatorEvidence {
  readonly schema: typeof EVALUATOR_EVIDENCE_SCHEMA;
  readonly program: EvaluatorProgram;
  readonly digest: string;
  readonly splits: SplitRecord;
  readonly accepted: readonly AcceptedEditEvidence[];
  readonly retired: readonly EvaluatorRetirement[];
  readonly budget: BudgetRecord;
}

const MAX_ID = 128;
const MAX_TEXT = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, max = MAX_ID): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function configError(message: string): never {
  throw new MicrogliaError('MG_E_CONFIG', message);
}

/** Acklam's rational approximation; accurate to better than 1e-8 over (0, 1). */
const NORMAL_A = [
  -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
  -3.066479806614716e1, 2.506628277459239,
];
const NORMAL_B = [
  -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
  -1.328068155288572e1,
];
const NORMAL_C = [
  -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
  4.374664141464968, 2.938163982698783,
];
const NORMAL_D = [
  7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
];
const P_LOW = 0.02425;
const P_HIGH = 1 - P_LOW;

function poly(coefficients: readonly number[], x: number): number {
  let total = 0;
  for (const coefficient of coefficients) total = total * x + coefficient;
  return total;
}

/** Standard-normal quantile function. Deterministic and dependency-free. */
export function normalQuantile(p: number): number {
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || p >= 1) {
    configError('normalQuantile needs a probability strictly between 0 and 1');
  }
  if (p < P_LOW) {
    const q = Math.sqrt(-2 * Math.log(p));
    return poly(NORMAL_C, q) / (poly(NORMAL_D, q) * q + 1);
  }
  if (p <= P_HIGH) {
    const q = p - 0.5;
    const r = q * q;
    return (poly(NORMAL_A, r) * q) / (poly(NORMAL_B, r) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -poly(NORMAL_C, q) / (poly(NORMAL_D, q) * q + 1);
}

/**
 * The k-th selection threshold under alpha spending.
 *
 * Each confirmation is charged `alpha / (k * (k + 1))`, so the k-th selection is tested against a
 * threshold that rises with k: a candidate that only became significant after k looks is rejected
 * by construction. Raising k by one shrinks the budget for the new trial and leaves the total
 * spend across `k` trials at `alpha * k / (k + 1)`, below `alpha` for every finite k.
 */
export function alphaSpendZ(k: number, alpha: number): number {
  if (!Number.isInteger(k) || k < 1) configError('alphaSpendZ needs an integer k >= 1');
  if (typeof alpha !== 'number' || !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    configError('alphaSpendZ needs alpha strictly between 0 and 1');
  }
  const share = alpha / (k * (k + 1));
  if (share <= 0) configError('alpha spending underflowed: alpha / (k * (k + 1)) is not positive');
  return normalQuantile(1 - share);
}

/**
 * Exact one-sided sign-test p-value: P(X >= improved) for X ~ Binomial(improved + regressed, 1/2).
 *
 * Computed in log space so it stays well defined for large moved counts, where a direct binomial
 * product would underflow or overflow.
 */
export function signTestOneSidedP(improved: number, regressed: number): number {
  if (!Number.isInteger(improved) || improved < 0) configError('improved must be a non-negative integer');
  if (!Number.isInteger(regressed) || regressed < 0) configError('regressed must be a non-negative integer');
  const n = improved + regressed;
  if (n === 0) return 1;
  let logCombination = 0;
  for (let i = 1; i <= improved; i += 1) logCombination += Math.log(n - i + 1) - Math.log(i);
  const logs: number[] = [];
  let maximum = Number.NEGATIVE_INFINITY;
  for (let i = improved; i <= n; i += 1) {
    if (i > improved) logCombination += Math.log(n - i + 1) - Math.log(i);
    const logTerm = logCombination - n * Math.LN2;
    logs.push(logTerm);
    if (logTerm > maximum) maximum = logTerm;
  }
  let total = 0;
  for (const logTerm of logs) total += Math.exp(logTerm - maximum);
  return total * Math.exp(maximum);
}

/** Normal-approximation z statistic of the sign test: (improved - regressed) / sqrt(moved). */
export function signTestZ(improved: number, regressed: number): number {
  if (!Number.isInteger(improved) || improved < 0) configError('improved must be a non-negative integer');
  if (!Number.isInteger(regressed) || regressed < 0) configError('regressed must be a non-negative integer');
  const moved = improved + regressed;
  if (moved === 0) return 0;
  return (improved - regressed) / Math.sqrt(moved);
}

function readUtilities(value: unknown, path: string): Readonly<Record<string, number>> | string {
  if (!isRecord(value)) return `${path} must be an object`;
  const keys = Object.keys(value);
  if (keys.length === 0) return `${path} must name at least one value`;
  const out: Record<string, number> = {};
  for (const key of keys) {
    const raw = value[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return `${path}.${key} must be a finite number`;
    out[key] = raw;
  }
  return out;
}

function readStringList(value: unknown, path: string): readonly string[] | string {
  if (!Array.isArray(value) || value.length === 0) return `${path} must be a non-empty string array`;
  const out: string[] = [];
  for (const entry of value) {
    if (!isNonEmptyString(entry)) return `${path} must hold non-empty strings`;
    out.push(entry);
  }
  return out;
}

function readRule(value: unknown, path: string): EvaluatorRule | string {
  if (!isRecord(value)) return `${path} must be an object`;
  if (!isNonEmptyString(value.field)) return `${path}.field must be a non-empty string`;
  const utilities = readUtilities(value.utilities, `${path}.utilities`);
  if (typeof utilities === 'string') return utilities;
  let when: Readonly<Record<string, readonly string[]>> | undefined;
  if (value.when !== undefined) {
    if (!isRecord(value.when)) return `${path}.when must be an object`;
    const conditions: Record<string, readonly string[]> = {};
    for (const key of Object.keys(value.when)) {
      const list = readStringList(value.when[key], `${path}.when.${key}`);
      if (typeof list === 'string') return list;
      conditions[key] = list;
    }
    when = conditions;
  }
  if (value.tier !== undefined && value.tier !== 'decisive' && value.tier !== 'additive') {
    return `${path}.tier must be decisive or additive`;
  }
  return {
    field: value.field,
    utilities,
    ...(when === undefined ? {} : { when }),
    ...(value.tier === undefined ? {} : { tier: value.tier }),
  };
}

function readField(value: unknown, path: string): EvaluatorField | string {
  if (!isRecord(value)) return `${path} must be an object`;
  if (!isNonEmptyString(value.id)) return `${path}.id must be a non-empty string`;
  if (typeof value.definition !== 'string' || value.definition.trim().length === 0 || value.definition.length > MAX_TEXT) {
    return `${path}.definition must be a non-empty string of at most ${MAX_TEXT} characters`;
  }
  if (value.list !== undefined && value.list !== true) return `${path}.list must be true when present`;
  if (value.ordered !== undefined && typeof value.ordered !== 'boolean') {
    return `${path}.ordered must be a boolean`;
  }
  if (value.na !== undefined && typeof value.na !== 'boolean') return `${path}.na must be a boolean`;
  if (
    value.direction !== undefined &&
    value.direction !== 'higher-better' &&
    value.direction !== 'lower-better'
  ) {
    return `${path}.direction must be higher-better or lower-better`;
  }
  let values: readonly string[] | undefined;
  if (value.values !== undefined) {
    const list = readStringList(value.values, `${path}.values`);
    if (typeof list === 'string') return list;
    values = list;
  }
  if (value.list === true && values !== undefined) return `${path}: a list field cannot declare values`;
  return {
    id: value.id,
    definition: value.definition,
    ...(values === undefined ? {} : { values }),
    ...(value.ordered === undefined ? {} : { ordered: value.ordered }),
    ...(value.direction === undefined ? {} : { direction: value.direction }),
    ...(value.list === true ? { list: true as const } : {}),
    ...(value.na === undefined ? {} : { na: value.na }),
  };
}

export type EditValidation =
  | { readonly ok: true; readonly edit: DeclaredEdit }
  | { readonly ok: false; readonly detail: string };

/** Structural validation of a declared edit; semantic validity is checked when it is applied. */
export function validateDeclaredEdit(input: unknown): EditValidation {
  if (!isRecord(input)) return { ok: false, detail: 'edit must be an object' };
  switch (input.kind) {
    case 'change-utility': {
      if (!isNonEmptyString(input.field)) return { ok: false, detail: 'change-utility.field must be a non-empty string' };
      if (!isNonEmptyString(input.value)) return { ok: false, detail: 'change-utility.value must be a non-empty string' };
      if (typeof input.utility !== 'number' || !Number.isFinite(input.utility)) {
        return { ok: false, detail: 'change-utility.utility must be a finite number' };
      }
      return {
        ok: true,
        edit: { kind: 'change-utility', field: input.field, value: input.value, utility: input.utility },
      };
    }
    case 'add-rule': {
      const rule = readRule(input.rule, 'add-rule.rule');
      if (typeof rule === 'string') return { ok: false, detail: rule };
      return { ok: true, edit: { kind: 'add-rule', rule } };
    }
    case 'add-field': {
      if (!isNonEmptyString(input.group)) return { ok: false, detail: 'add-field.group must be a non-empty string' };
      const field = readField(input.field, 'add-field.field');
      if (typeof field === 'string') return { ok: false, detail: field };
      const rule = readRule(input.rule, 'add-field.rule');
      if (typeof rule === 'string') return { ok: false, detail: rule };
      return { ok: true, edit: { kind: 'add-field', group: input.group, field, rule } };
    }
    case 'retire': {
      if (!isNonEmptyString(input.id)) return { ok: false, detail: 'retire.id must be a non-empty string' };
      if (!isNonEmptyString(input.reason, MAX_TEXT)) {
        return { ok: false, detail: `retire.reason must be a non-empty string of at most ${MAX_TEXT} characters` };
      }
      return { ok: true, edit: { kind: 'retire', id: input.id, reason: input.reason } };
    }
    case 'fix': {
      if (!isNonEmptyString(input.field)) return { ok: false, detail: 'fix.field must be a non-empty string' };
      const utilities = readUtilities(input.utilities, 'fix.utilities');
      if (typeof utilities === 'string') return { ok: false, detail: utilities };
      if (input.tier !== undefined && input.tier !== 'decisive' && input.tier !== 'additive') {
        return { ok: false, detail: 'fix.tier must be decisive or additive' };
      }
      return {
        ok: true,
        edit: {
          kind: 'fix',
          field: input.field,
          utilities,
          ...(input.tier === undefined ? {} : { tier: input.tier }),
        },
      };
    }
    default:
      return { ok: false, detail: 'edit.kind must be change-utility, add-rule, add-field, retire or fix' };
  }
}

export { isRecord as isEvidenceRecord, isNonEmptyString as isEvidenceId };

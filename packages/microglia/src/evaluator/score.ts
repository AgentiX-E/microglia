/**
 * Deterministic scoring of an evaluator program over candidate observations.
 *
 * The program is data; the arithmetic is here. A candidate's total is the sum of its rule
 * contributions, where a `decisive` rule is multiplied by `DECISIVE_MULTIPLIER` so that one
 * decisive observation outranks any plausible number of additive rules. No model is consulted and
 * no ordering of object keys can change the result: the loop runs over the program's declared
 * order, and ties are a value rather than a coin flip.
 *
 * Input validation is deliberately strict in the fail-closed direction: an observation for an
 * undeclared field, a value outside the declared domain, a duplicate observation, or a `null` for a
 * field that did not declare `na` is refused with a named code rather than scored as zero. Silently
 * ignoring input is how an evaluator quietly stops measuring what its author thinks it measures.
 */
import {
  DECISIVE_MULTIPLIER,
  validateEvaluatorProgram,
  type EvaluatorField,
  type EvaluatorProgram,
  type EvaluatorRule,
  type EvaluatorTier,
} from '../protocol/evaluator-program.js';
import { MicrogliaError } from '../protocol/errors.js';

export type ObservationValue = string | readonly string[] | null;

export interface FieldObservation {
  readonly field: string;
  readonly value: ObservationValue;
}

export interface CandidateObservation {
  readonly candidate: string;
  readonly sheet: Readonly<Record<string, string>>;
  readonly observations: readonly FieldObservation[];
}

export interface RuleScore {
  readonly field: string;
  readonly value: ObservationValue;
  readonly contribution: number;
  readonly tier: EvaluatorTier;
}

export interface ScoreBreakdown {
  readonly candidate: string;
  readonly total: number;
  readonly decisive: number;
  readonly additive: number;
  readonly byRule: readonly RuleScore[];
  /** Declared observation fields the candidate did not supply, or supplied as `null`. */
  readonly missing: readonly string[];
}

export type ScoreResult =
  | { readonly ok: true; readonly scoring: boolean; readonly scores: readonly ScoreBreakdown[] }
  | { readonly ok: false; readonly code: 'MG_E_EVAL_PROGRAM' | 'MG_E_EVAL_INPUT'; readonly detail: string };

export interface Comparison {
  readonly winner: string | null;
  readonly margin: number;
  readonly tie: boolean;
}

type GroupField = {
  readonly field: EvaluatorField;
  readonly enumerated: readonly string[] | undefined;
  readonly list: boolean;
};

type Compiled = {
  readonly fields: ReadonlyMap<string, GroupField>;
  readonly sheet: ReadonlyMap<string, EvaluatorField>;
};

function compile(program: EvaluatorProgram): Compiled {
  const fields = new Map<string, GroupField>();
  for (const group of program.groups) {
    for (const field of group.fields) {
      fields.set(field.id, {
        field,
        enumerated: field.list === true ? undefined : (field.values as readonly string[]),
        list: field.list === true,
      });
    }
  }
  const sheet = new Map<string, EvaluatorField>();
  for (const field of program.sheet) sheet.set(field.id, field);
  return { fields, sheet };
}

function inputError(detail: string): ScoreResult {
  return { ok: false, code: 'MG_E_EVAL_INPUT', detail };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkSheet(
  candidate: string,
  raw: unknown,
  sheet: ReadonlyMap<string, EvaluatorField>,
): string | null {
  if (!isRecord(raw)) return `candidate ${candidate} sheet must be an object`;
  for (const key of Object.keys(raw)) {
    const field = sheet.get(key);
    if (field === undefined) return `candidate ${candidate} has an undeclared sheet field ${key}`;
    const value = raw[key];
    if (typeof value !== 'string') {
      return `candidate ${candidate} sheet field ${key} must be a string`;
    }
    const declared = field.values as readonly string[];
    if (!declared.includes(value)) {
      return `candidate ${candidate} sheet field ${key} value ${value} is not declared`;
    }
  }
  return null;
}

function checkValue(
  candidate: string,
  field: GroupField,
  value: unknown,
): string | null {
  if (value === null) {
    return field.field.na === true
      ? null
      : `candidate ${candidate} field ${field.field.id} does not allow null`;
  }
  if (field.list) {
    if (!Array.isArray(value)) {
      return `candidate ${candidate} field ${field.field.id} expects a list of strings`;
    }
    for (const item of value) {
      if (typeof item !== 'string') {
        return `candidate ${candidate} field ${field.field.id} expects a list of strings`;
      }
    }
    return null;
  }
  if (typeof value !== 'string') {
    return `candidate ${candidate} field ${field.field.id} expects a single value`;
  }
  if (field.enumerated !== undefined && !field.enumerated.includes(value)) {
    return `candidate ${candidate} field ${field.field.id} value ${value} is not declared`;
  }
  return null;
}

function ruleApplies(
  rule: EvaluatorRule,
  sheet: Readonly<Record<string, string>>,
): boolean {
  if (rule.when === undefined) return true;
  for (const key of Object.keys(rule.when)) {
    const actual = sheet[key];
    const allowed = rule.when[key] as readonly string[];
    if (actual === undefined || !allowed.includes(actual)) return false;
  }
  return true;
}

function baseContribution(
  rule: EvaluatorRule,
  value: ObservationValue,
  list: boolean,
): number {
  if (value === null) return 0;
  if (list) {
    const seen = new Set<string>();
    let total = 0;
    for (const item of value as readonly string[]) {
      if (seen.has(item)) continue;
      seen.add(item);
      total += rule.utilities[item] ?? 0;
    }
    return total;
  }
  return rule.utilities[value as string] ?? 0;
}

function scoreOne(
  raw: unknown,
  compiled: Compiled,
  program: EvaluatorProgram,
): ScoreBreakdown | string {
  if (!isRecord(raw)) return 'candidate observation must be an object';
  const id = raw.candidate;
  if (typeof id !== 'string' || id.length === 0) return 'candidate must be a non-empty string';
  const checkedSheet = checkSheet(id, raw.sheet, compiled.sheet);
  if (checkedSheet !== null) return checkedSheet;
  const sheet = raw.sheet as Readonly<Record<string, string>>;
  if (!Array.isArray(raw.observations)) return `candidate ${id} observations must be an array`;
  const supplied = new Map<string, ObservationValue>();
  for (const entry of raw.observations) {
    if (!isRecord(entry)) return `candidate ${id} observation must be an object`;
    const fieldName = entry.field;
    if (typeof fieldName !== 'string' || fieldName.length === 0) {
      return `candidate ${id} observation field must be a non-empty string`;
    }
    const field = compiled.fields.get(fieldName);
    if (field === undefined) {
      return `candidate ${id} observes an undeclared field ${fieldName}`;
    }
    if (supplied.has(fieldName)) return `candidate ${id} observes ${fieldName} twice`;
    const valueError = checkValue(id, field, entry.value);
    if (valueError !== null) return valueError;
    supplied.set(fieldName, entry.value as ObservationValue);
  }
  const missing: string[] = [];
  for (const name of compiled.fields.keys()) {
    const value = supplied.get(name);
    if (value === undefined || value === null) missing.push(name);
  }
  let decisive = 0;
  let additive = 0;
  const byRule: RuleScore[] = [];
  for (const rule of program.rules) {
    if (!ruleApplies(rule, sheet)) continue;
    const field = compiled.fields.get(rule.field) as GroupField;
    const value = supplied.get(rule.field) ?? null;
    const tier: EvaluatorTier = rule.tier ?? 'additive';
    const base = baseContribution(rule, value, field.list);
    const contribution = tier === 'decisive' ? base * DECISIVE_MULTIPLIER : base;
    if (tier === 'decisive') decisive += contribution;
    else additive += contribution;
    byRule.push({ field: rule.field, value, contribution, tier });
  }
  return {
    candidate: id,
    total: decisive + additive,
    decisive,
    additive,
    byRule,
    missing,
  };
}

/**
 * Score every candidate observation against a validated program.
 *
 * The scorer refuses an invalid program with `MG_E_EVAL_PROGRAM` and malformed observations with
 * `MG_E_EVAL_INPUT`; a program with zero rules is valid and returns `scoring: false` alongside zero
 * totals, so a caller can tell "this program cannot score" from "both candidates scored zero".
 */
export function scoreEvaluatorProgram(
  program: EvaluatorProgram,
  observation: unknown,
): ScoreResult {
  const validated = validateEvaluatorProgram(program);
  if (!validated.ok) {
    return { ok: false, code: 'MG_E_EVAL_PROGRAM', detail: validated.issues.join('; ') };
  }
  if (!Array.isArray(observation)) return inputError('observation must be an array');
  const compiled = compile(validated.program);
  const seen = new Set<string>();
  const scores: ScoreBreakdown[] = [];
  for (const raw of observation) {
    const scored = scoreOne(raw, compiled, validated.program);
    if (typeof scored === 'string') return inputError(scored);
    if (seen.has(scored.candidate)) {
      return inputError(`duplicate candidate ${scored.candidate}`);
    }
    seen.add(scored.candidate);
    scores.push(scored);
  }
  return { ok: true, scoring: validated.program.rules.length > 0, scores };
}

/**
 * Compare scored candidates: highest total wins, and a gap no larger than `tieTolerance` is a tie.
 *
 * A single candidate wins with margin zero; an empty list is a tie with no winner. The margin is
 * the gap between first and second place, never first and last, so a third candidate cannot change
 * how close the top two were.
 */
export function compareCandidates(
  scores: readonly ScoreBreakdown[],
  tieTolerance = 0,
): Comparison {
  if (typeof tieTolerance !== 'number' || !Number.isFinite(tieTolerance) || tieTolerance < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'tieTolerance must be a finite number >= 0');
  }
  if (scores.length === 0) return { winner: null, margin: 0, tie: true };
  const sorted = [...scores].sort((left, right) => right.total - left.total);
  const top = sorted[0] as ScoreBreakdown;
  if (sorted.length === 1) return { winner: top.candidate, margin: 0, tie: false };
  const second = sorted[1] as ScoreBreakdown;
  const margin = top.total - second.total;
  if (margin <= tieTolerance) return { winner: null, margin, tie: true };
  return { winner: top.candidate, margin, tie: false };
}

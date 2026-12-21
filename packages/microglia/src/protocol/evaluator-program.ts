/**
 * The evaluator-program artifact: a data-defined judge, not a prompt constant.
 *
 * Until now every judgement the library could make was hard-coded in a module or a prompt string, so
 * two runs that disagreed could not be told apart by anything a host could diff, version or roll
 * back. A program is a declarative JSON document — task-level `sheet` fields, per-candidate
 * observation `groups`, a flat rule list that maps observed values to utilities, and an explicit
 * `retired` ledger — addressed by a canonical digest. Nothing here calls a model, reads a file or
 * knows what a downstream task is about: it validates and hashes data.
 *
 * The validator reports every issue it finds as a string rather than throwing or stopping at the
 * first, because a program is edited by humans and machines alike and an editor that reports one
 * error per round trip is an editor people abandon. Dynamic inputs are unknown, so every access is
 * guarded; the strict types only bind callers that already hold a validated program.
 */
import { hashJson } from './hash.js';
import type { Json } from './types.js';

export const EVALUATOR_PROGRAM_SCHEMA = 'microglia.evaluator-program/1' as const;

/** A decisive rule multiplies its utility by this constant so it dominates any additive total. */
export const DECISIVE_MULTIPLIER = 1000;

export type EvaluatorDirection = 'higher-better' | 'lower-better';
export type EvaluatorTier = 'decisive' | 'additive';
export type EvaluatorRetirementKind = 'field' | 'rule';

export interface EvaluatorField {
  readonly id: string;
  readonly definition: string;
  readonly values?: readonly string[];
  readonly ordered?: boolean;
  readonly direction?: EvaluatorDirection;
  readonly list?: true;
  readonly na?: boolean;
}

export interface EvaluatorRule {
  readonly field: string;
  readonly utilities: Readonly<Record<string, number>>;
  readonly when?: Readonly<Record<string, readonly string[]>>;
  readonly tier?: EvaluatorTier;
}

export interface EvaluatorGroup {
  readonly id: string;
  readonly fields: readonly EvaluatorField[];
}

export interface EvaluatorRetirement {
  readonly id: string;
  readonly kind: EvaluatorRetirementKind;
  readonly reason: string;
}

export interface EvaluatorProgram {
  readonly schema: typeof EVALUATOR_PROGRAM_SCHEMA;
  readonly id: string;
  readonly sheet: readonly EvaluatorField[];
  readonly groups: readonly EvaluatorGroup[];
  readonly rules: readonly EvaluatorRule[];
  readonly retired: readonly EvaluatorRetirement[];
  readonly promptVersion: string;
}

export type ProgramValidation =
  | { readonly ok: true; readonly program: EvaluatorProgram }
  | { readonly ok: false; readonly issues: readonly string[] };

const MAX_ID = 128;
const MAX_TEXT = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, max = MAX_ID): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

/** A field declaration as the validator sees it: the id and kind that rules may refer to. */
type LiveField = {
  readonly id: string;
  readonly enumerated: readonly string[] | undefined;
  readonly list: boolean;
};

type SheetField = LiveField;

function validateValues(path: string, raw: Record<string, unknown>, issues: string[]): readonly string[] | undefined {
  if (raw.list !== undefined && raw.list !== true) {
    issues.push(`${path}.list must be true when present`);
  }
  if (raw.list === true && raw.values !== undefined) {
    issues.push(`${path}: a list field cannot declare values`);
    return undefined;
  }
  if (raw.values === undefined) return undefined;
  if (!Array.isArray(raw.values)) {
    issues.push(`${path}.values must be an array`);
    return undefined;
  }
  const values: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw.values) {
    if (typeof entry !== 'string' || entry.length === 0) {
      issues.push(`${path}.values must contain non-empty strings`);
      continue;
    }
    if (seen.has(entry)) {
      issues.push(`${path}.values has duplicate ${entry}`);
      continue;
    }
    seen.add(entry);
    values.push(entry);
  }
  if (values.length === 0) issues.push(`${path}.values must not be empty`);
  return values;
}

function validateField(
  path: string,
  raw: unknown,
  issues: string[],
  seen: Set<string>,
): LiveField | undefined {
  if (!isRecord(raw)) {
    issues.push(`${path} must be an object`);
    return undefined;
  }
  const id = raw.id;
  if (!isNonEmptyString(id)) {
    issues.push(`${path}.id must be a non-empty string of at most ${MAX_ID} characters`);
  }
  if (!isNonEmptyString(raw.definition, MAX_TEXT)) {
    issues.push(`${path}.definition must be a non-empty string of at most ${MAX_TEXT} characters`);
  }
  if (isNonEmptyString(id)) {
    if (seen.has(id)) issues.push(`duplicate field id ${id}`);
    seen.add(id);
  }
  const values = validateValues(path, raw, issues);
  if (raw.list !== true && raw.values === undefined) {
    issues.push(`${path}.values must be declared unless list is true`);
  }
  if (raw.ordered !== undefined && typeof raw.ordered !== 'boolean') {
    issues.push(`${path}.ordered must be a boolean`);
  }
  if (raw.ordered === true && (values === undefined || values.length < 2)) {
    issues.push(`${path}.ordered requires at least two values`);
  }
  if (raw.direction !== undefined) {
    if (raw.direction !== 'higher-better' && raw.direction !== 'lower-better') {
      issues.push(`${path}.direction must be higher-better or lower-better`);
    } else if (raw.ordered !== true) {
      issues.push(`${path}.direction requires ordered: true`);
    }
  }
  if (raw.na !== undefined && typeof raw.na !== 'boolean') {
    issues.push(`${path}.na must be a boolean`);
  }
  if (!isNonEmptyString(id)) return undefined;
  const list = raw.list === true;
  return { id, enumerated: list ? undefined : values, list };
}

function validateUtilities(
  path: string,
  field: LiveField,
  raw: unknown,
  issues: string[],
): void {
  if (!isRecord(raw)) {
    issues.push(`${path}.utilities must be an object`);
    return;
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) issues.push(`${path}.utilities must declare at least one value`);
  for (const key of keys) {
    if (key.length === 0) issues.push(`${path}.utilities has an empty key`);
    if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key])) {
      issues.push(`${path}.utilities.${key} must be a finite number`);
    }
    if (field.enumerated !== undefined && !field.enumerated.includes(key)) {
      issues.push(`${path}.utilities has undeclared value ${key} for field ${field.id}`);
    }
  }
}

function validateWhen(
  path: string,
  raw: unknown,
  sheet: ReadonlyMap<string, SheetField>,
  issues: string[],
): void {
  if (!isRecord(raw)) {
    issues.push(`${path}.when must be an object`);
    return;
  }
  for (const key of Object.keys(raw)) {
    const condition = raw[key];
    const target = sheet.get(key);
    if (target === undefined) {
      issues.push(`${path}.when.${key} is not a declared sheet field`);
      continue;
    }
    if (target.enumerated === undefined) {
      issues.push(`${path}.when.${key} requires an enumerated sheet field`);
      continue;
    }
    if (!Array.isArray(condition) || condition.length === 0) {
      issues.push(`${path}.when.${key} must be a non-empty array of values`);
      continue;
    }
    for (const value of condition) {
      if (typeof value !== 'string' || !target.enumerated.includes(value)) {
        issues.push(`${path}.when.${key} has undeclared value ${String(value)}`);
      }
    }
  }
}

/**
 * Validate an unknown document and return either the program or every issue found.
 *
 * Rules a reader can rely on: every rule names exactly one declared field; utilities only name
 * values the field declares (any key for a free list); ordered and direction are coherent; `when`
 * keys are declared sheet fields with declared values; retired ids are never live; no id repeats.
 * A program with zero rules is valid — it is a protocol artifact for observation only, and the
 * scorer reports `scoring: false` for it rather than pretending an empty rule list scores zero.
 */
export function validateEvaluatorProgram(input: unknown): ProgramValidation {
  const issues: string[] = [];
  if (!isRecord(input)) return { ok: false, issues: ['program must be an object'] };
  if (input.schema !== EVALUATOR_PROGRAM_SCHEMA) {
    issues.push(`schema must be ${EVALUATOR_PROGRAM_SCHEMA}`);
  }
  if (!isNonEmptyString(input.id)) {
    issues.push(`id must be a non-empty string of at most ${MAX_ID} characters`);
  }
  if (!isNonEmptyString(input.promptVersion, 64)) {
    issues.push('promptVersion must be a non-empty string of at most 64 characters');
  }

  const seenIds = new Set<string>();
  const sheet = new Map<string, SheetField>();
  if (!Array.isArray(input.sheet)) {
    issues.push('sheet must be an array');
  } else {
    input.sheet.forEach((raw, index) => {
      const path = `sheet[${index}]`;
      if (isRecord(raw) && raw.list === true) {
        issues.push(`${path}: a sheet field cannot be a list`);
      }
      const live = validateField(path, raw, issues, seenIds);
      if (live !== undefined) sheet.set(live.id, live);
    });
  }

  const fields = new Map<string, LiveField>();
  const groupIds = new Set<string>();
  if (!Array.isArray(input.groups)) {
    issues.push('groups must be an array');
  } else {
    input.groups.forEach((rawGroup, index) => {
      const path = `groups[${index}]`;
      if (!isRecord(rawGroup)) {
        issues.push(`${path} must be an object`);
        return;
      }
      if (!isNonEmptyString(rawGroup.id)) {
        issues.push(`${path}.id must be a non-empty string of at most ${MAX_ID} characters`);
      } else if (groupIds.has(rawGroup.id)) {
        issues.push(`duplicate group id ${rawGroup.id}`);
      } else {
        groupIds.add(rawGroup.id);
      }
      if (!Array.isArray(rawGroup.fields)) {
        issues.push(`${path}.fields must be an array`);
        return;
      }
      rawGroup.fields.forEach((rawField, fieldIndex) => {
        const live = validateField(`${path}.fields[${fieldIndex}]`, rawField, issues, seenIds);
        if (live !== undefined) fields.set(live.id, live);
      });
    });
  }

  if (!Array.isArray(input.rules)) {
    issues.push('rules must be an array');
  } else {
    const ruleFields = new Set<string>();
    input.rules.forEach((raw, index) => {
      const path = `rules[${index}]`;
      if (!isRecord(raw)) {
        issues.push(`${path} must be an object`);
        return;
      }
      const fieldId = raw.field;
      if (!isNonEmptyString(fieldId)) {
        issues.push(`${path}.field must be a non-empty string`);
        return;
      }
      if (ruleFields.has(fieldId)) issues.push(`duplicate rule for field ${fieldId}`);
      ruleFields.add(fieldId);
      const live = fields.get(fieldId);
      if (live === undefined) {
        issues.push(`${path}.field ${fieldId} is not a declared field`);
      } else {
        validateUtilities(path, live, raw.utilities, issues);
      }
      if (raw.when !== undefined) validateWhen(path, raw.when, sheet, issues);
      if (
        raw.tier !== undefined &&
        raw.tier !== 'decisive' &&
        raw.tier !== 'additive'
      ) {
        issues.push(`${path}.tier must be decisive or additive`);
      }
    });
  }

  const liveIds = new Set<string>([...sheet.keys(), ...fields.keys()]);
  for (const rule of Array.isArray(input.rules) ? input.rules : []) {
    if (isRecord(rule) && typeof rule.field === 'string') liveIds.add(rule.field);
  }

  if (!Array.isArray(input.retired)) {
    issues.push('retired must be an array');
  } else {
    const retiredIds = new Set<string>();
    input.retired.forEach((raw, index) => {
      const path = `retired[${index}]`;
      if (!isRecord(raw)) {
        issues.push(`${path} must be an object`);
        return;
      }
      if (!isNonEmptyString(raw.id)) {
        issues.push(`${path}.id must be a non-empty string of at most ${MAX_ID} characters`);
      } else {
        if (retiredIds.has(raw.id)) issues.push(`duplicate retired id ${raw.id}`);
        retiredIds.add(raw.id);
        if (liveIds.has(raw.id)) issues.push(`retired id ${raw.id} is still live`);
      }
      if (raw.kind !== 'field' && raw.kind !== 'rule') {
        issues.push(`${path}.kind must be field or rule`);
      }
      if (!isNonEmptyString(raw.reason, MAX_TEXT)) {
        issues.push(`${path}.reason must be a non-empty string of at most ${MAX_TEXT} characters`);
      }
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, program: input as unknown as EvaluatorProgram };
}

function fieldJson(field: EvaluatorField): Json {
  return {
    id: field.id,
    definition: field.definition,
    ...(field.values === undefined ? {} : { values: [...field.values] }),
    ordered: field.ordered === true,
    ...(field.direction === undefined ? {} : { direction: field.direction }),
    list: field.list === true,
    na: field.na === true,
  };
}

function ruleJson(rule: EvaluatorRule): Json {
  const utilities: Record<string, Json> = {};
  for (const key of Object.keys(rule.utilities).sort()) {
    utilities[key] = rule.utilities[key] as number;
  }
  const when: Record<string, Json> = {};
  for (const key of Object.keys(rule.when ?? {}).sort()) {
    when[key] = [...((rule.when as Readonly<Record<string, readonly string[]>>)[key] as readonly string[])];
  }
  return {
    field: rule.field,
    utilities,
    ...(rule.when === undefined ? {} : { when }),
    tier: rule.tier ?? 'additive',
  };
}

/** The canonical JSON form the digest is taken over; defaults are normalised so equal programs agree. */
export function evaluatorProgramJson(program: EvaluatorProgram): Json {
  return {
    schema: program.schema,
    id: program.id,
    promptVersion: program.promptVersion,
    sheet: program.sheet.map(fieldJson),
    groups: program.groups.map((group) => ({
      id: group.id,
      fields: group.fields.map(fieldJson),
    })),
    rules: program.rules.map(ruleJson),
    retired: program.retired
      .map((entry) => ({ id: entry.id, kind: entry.kind, reason: entry.reason }))
      .sort((left, right) => left.id.localeCompare(right.id)),
  };
}

/** Canonical content hash of a validated program: identical programs hash identically. */
export function evaluatorDigest(program: EvaluatorProgram): string {
  return hashJson(evaluatorProgramJson(program));
}

export interface EvaluatorProgramDiff {
  readonly fieldsAdded: readonly string[];
  readonly fieldsRemoved: readonly string[];
  readonly fieldsChanged: readonly string[];
  readonly rulesAdded: readonly string[];
  readonly rulesRemoved: readonly string[];
  readonly rulesChanged: readonly string[];
  readonly sheetChanged: boolean;
  readonly retiredAdded: readonly string[];
  readonly retiredRemoved: readonly string[];
  readonly idChanged: boolean;
  readonly promptVersionChanged: boolean;
}

function fieldMap(program: EvaluatorProgram): Map<string, string> {
  const map = new Map<string, string>();
  for (const field of [...program.sheet, ...program.groups.flatMap((group) => group.fields)]) {
    map.set(field.id, hashJson(fieldJson(field)));
  }
  return map;
}

function ruleMap(program: EvaluatorProgram): Map<string, string> {
  const map = new Map<string, string>();
  for (const rule of program.rules) map.set(rule.field, hashJson(ruleJson(rule)));
  return map;
}

function retirementMap(program: EvaluatorProgram): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of program.retired) {
    map.set(entry.id, hashJson({ id: entry.id, kind: entry.kind, reason: entry.reason }));
  }
  return map;
}

function diffMaps(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): { added: string[]; removed: string[]; changed: string[] } {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [id, value] of after) {
    const previous = before.get(id);
    if (previous === undefined) added.push(id);
    else if (previous !== value) changed.push(id);
  }
  for (const id of before.keys()) {
    if (!after.has(id)) removed.push(id);
  }
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

/**
 * Structural difference between two programs, keyed by field and rule identity.
 *
 * The implementation check in a proposal loop needs "does this edit change exactly what it said it
 * changes", and that question is a digest comparison per entity rather than a textual diff. A
 * retired entry whose text changed counts as both removed and added: it is not the same exclusion
 * any more, and a caller that wants to see it as a change would otherwise miss it.
 */
export function diffEvaluatorPrograms(before: EvaluatorProgram, after: EvaluatorProgram): EvaluatorProgramDiff {
  const fields = diffMaps(fieldMap(before), fieldMap(after));
  const rules = diffMaps(ruleMap(before), ruleMap(after));
  const retired = diffMaps(retirementMap(before), retirementMap(after));
  return {
    fieldsAdded: fields.added,
    fieldsRemoved: fields.removed,
    fieldsChanged: fields.changed,
    rulesAdded: rules.added,
    rulesRemoved: rules.removed,
    rulesChanged: rules.changed,
    sheetChanged: hashJson(before.sheet.map(fieldJson)) !== hashJson(after.sheet.map(fieldJson)),
    retiredAdded: [...retired.added, ...retired.changed].sort(),
    retiredRemoved: [...retired.removed, ...retired.changed].sort(),
    idChanged: before.id !== after.id,
    promptVersionChanged: before.promptVersion !== after.promptVersion,
  };
}

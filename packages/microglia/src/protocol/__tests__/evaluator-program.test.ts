/**
 * The evaluator-program contract: every rejection path, canonical hashing and structural diff.
 *
 * These tests are the validator's specification: each issue string is produced by a document
 * that breaks exactly that rule, and the valid fixtures beside them prove the rule is a gate and
 * not a blanket refusal.
 */
import { describe, expect, it } from 'vitest';
import {
  DECISIVE_MULTIPLIER,
  EVALUATOR_PROGRAM_SCHEMA,
  diffEvaluatorPrograms,
  evaluatorDigest,
  evaluatorProgramJson,
  validateEvaluatorProgram,
  type EvaluatorProgram,
} from '../evaluator-program.js';

function base(): EvaluatorProgram {
  return {
    schema: EVALUATOR_PROGRAM_SCHEMA,
    id: 'program-1',
    promptVersion: 'evaluator-prompt/1',
    sheet: [
      {
        id: 'language',
        definition: 'Which language is the task in?',
        values: ['en', 'fr'],
      },
    ],
    groups: [
      {
        id: 'quality',
        fields: [
          {
            id: 'accuracy',
            definition: 'Is the answer factually accurate?',
            values: ['high', 'mid', 'low'],
            ordered: true,
            direction: 'higher-better',
            na: true,
          },
          { id: 'notes', definition: 'List any notable phrases', list: true, na: true },
        ],
      },
      {
        id: 'style',
        fields: [{ id: 'tone', definition: 'Is the tone acceptable?', values: ['good', 'bad'] }],
      },
    ],
    rules: [
      { field: 'accuracy', utilities: { high: 2, mid: 0, low: -2 } },
      { field: 'tone', utilities: { good: 1, bad: -1 }, when: { language: ['en'] }, tier: 'decisive' },
      { field: 'notes', utilities: { helpful: 1, noisy: -3 } },
    ],
    retired: [],
  };
}

function clone(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(base())) as Record<string, unknown>;
}

function issuesOf(input: unknown): readonly string[] {
  const result = validateEvaluatorProgram(input);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.issues;
}

describe('constants', () => {
  it('pins the schema string and decisive multiplier', () => {
    expect(EVALUATOR_PROGRAM_SCHEMA).toBe('microglia.evaluator-program/1');
    expect(DECISIVE_MULTIPLIER).toBe(1000);
  });
});

describe('validateEvaluatorProgram — accepted documents', () => {
  it('accepts the fixture program and returns it unchanged', () => {
    const program = base();
    const result = validateEvaluatorProgram(program);
    expect(result).toEqual({ ok: true, program });
  });

  it('accepts a program with zero rules (observation-only artifact)', () => {
    const program = { ...base(), rules: [] };
    expect(validateEvaluatorProgram(program).ok).toBe(true);
  });

  it('accepts a rule without when or tier and a field without optional flags', () => {
    const program = base();
    const trimmed: EvaluatorProgram = {
      ...program,
      sheet: [{ id: 'language', definition: 'language', values: ['en'] }],
      groups: [{ id: 'g', fields: [{ id: 'flag', definition: 'flag', values: ['yes', 'no'] }] }],
      rules: [{ field: 'flag', utilities: { yes: 1, no: 0 } }],
      retired: [{ id: 'old', kind: 'field', reason: 'tried before' }],
    };
    expect(validateEvaluatorProgram(trimmed).ok).toBe(true);
  });

  it('accepts a lower-better ordered field and a rule without a when condition', () => {
    const edited = clone();
    (edited.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[0]!.direction =
      'lower-better';
    expect(validateEvaluatorProgram(edited).ok).toBe(true);
  });
});

describe('validateEvaluatorProgram — top-level issues', () => {
  it('rejects non-objects', () => {
    for (const bad of [null, [], 'text', 7]) {
      expect(issuesOf(bad)).toEqual(['program must be an object']);
    }
  });

  it('rejects wrong schema, blank id and long promptVersion together', () => {
    const doc = clone();
    doc.schema = 'other';
    doc.id = '';
    doc.promptVersion = 'x'.repeat(65);
    expect(issuesOf(doc)).toEqual([
      `schema must be ${EVALUATOR_PROGRAM_SCHEMA}`,
      'id must be a non-empty string of at most 128 characters',
      'promptVersion must be a non-empty string of at most 64 characters',
    ]);
  });

  it('rejects non-string id and promptVersion', () => {
    const doc = clone();
    doc.id = 42;
    doc.promptVersion = null;
    const issues = issuesOf(doc);
    expect(issues).toContain('id must be a non-empty string of at most 128 characters');
    expect(issues).toContain('promptVersion must be a non-empty string of at most 64 characters');
  });
});

describe('validateEvaluatorProgram — fields', () => {
  it('rejects sheets and groups that are not arrays', () => {
    const doc = clone();
    doc.sheet = 'nope';
    doc.groups = {};
    const issues = issuesOf(doc);
    expect(issues).toContain('sheet must be an array');
    expect(issues).toContain('groups must be an array');
  });

  it('rejects a non-object sheet field', () => {
    const doc = clone();
    (doc.sheet as unknown[]).push('field');
    expect(issuesOf(doc)).toContain('sheet[1] must be an object');
  });

  it('rejects a list sheet field', () => {
    const doc = clone();
    doc.sheet = [{ id: 'tags', definition: 'tags', list: true }];
    doc.rules = [];
    expect(issuesOf(doc)).toContain('sheet[0]: a sheet field cannot be a list');
  });

  it('rejects a list flag that is not true', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[1]!.list = false;
    const issues = issuesOf(doc);
    expect(issues).toContain('groups[0].fields[1].list must be true when present');
  });

  it('rejects a list field that also declares values', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[1]!.values = ['a'];
    expect(issuesOf(doc)).toContain('groups[0].fields[1]: a list field cannot declare values');
  });

  it('rejects a non-list field that declares no values', () => {
    const doc = clone();
    delete (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields[0]!.values;
    expect(issuesOf(doc)).toContain('groups[1].fields[0].values must be declared unless list is true');
  });

  it('rejects values that are not an array', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields[0]!.values = 'good';
    expect(issuesOf(doc)).toContain('groups[1].fields[0].values must be an array');
  });

  it('rejects empty, duplicate and non-string value entries', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields[0]!.values = [
      '',
      3,
      'good',
      'good',
    ];
    const issues = issuesOf(doc);
    expect(issues).toContain('groups[1].fields[0].values must contain non-empty strings');
    expect(issues).toContain('groups[1].fields[0].values has duplicate good');
  });

  it('rejects an empty values list', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields[0]!.values = [];
    expect(issuesOf(doc)).toContain('groups[1].fields[0].values must not be empty');
  });

  it('rejects duplicate field ids across the sheet and groups', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields.push({
      id: 'language',
      definition: 'dup',
      values: ['x'],
    });
    expect(issuesOf(doc)).toContain('duplicate field id language');
  });

  it('rejects a blank field id and a blank definition', () => {
    const doc = clone();
    const field = (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[1]!.fields[0]!;
    field.id = ' ';
    field.definition = '';
    const issues = issuesOf(doc);
    expect(issues).toContain('groups[1].fields[0].id must be a non-empty string of at most 128 characters');
    expect(issues).toContain('groups[1].fields[0].definition must be a non-empty string of at most 500 characters');
  });

  it('rejects a non-boolean ordered flag', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[0]!.ordered = 'yes';
    expect(issuesOf(doc)).toContain('groups[0].fields[0].ordered must be a boolean');
  });

  it('requires at least two values when ordered is true', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[0]!.values = ['only'];
    expect(issuesOf(doc)).toContain('groups[0].fields[0].ordered requires at least two values');
  });

  it('rejects an unknown direction and a direction without ordered', () => {
    const doc = clone();
    const field = (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[0]!;
    field.direction = 'sideways';
    const issues = issuesOf(doc);
    expect(issues).toContain('groups[0].fields[0].direction must be higher-better or lower-better');
    field.direction = 'higher-better';
    delete field.ordered;
    expect(issuesOf(doc)).toContain('groups[0].fields[0].direction requires ordered: true');
  });

  it('rejects a non-boolean na flag', () => {
    const doc = clone();
    (doc.groups as Array<{ fields: Array<Record<string, unknown>> }>)[0]!.fields[0]!.na = 1;
    expect(issuesOf(doc)).toContain('groups[0].fields[0].na must be a boolean');
  });

  it('rejects a non-object group, blank group id and duplicate group ids', () => {
    const doc = clone();
    doc.groups = [
      'group',
      { id: '', fields: [] },
      { id: 'quality', fields: [] },
      { id: 'quality', fields: 'fields' },
    ];
    const issues = issuesOf(doc);
    expect(issues).toContain('groups[0] must be an object');
    expect(issues).toContain('groups[1].id must be a non-empty string of at most 128 characters');
    expect(issues).toContain('duplicate group id quality');
    expect(issues).toContain('groups[3].fields must be an array');
  });
});

describe('validateEvaluatorProgram — rules', () => {
  it('rejects a rules field that is not an array', () => {
    const doc = clone();
    doc.rules = {};
    expect(issuesOf(doc)).toContain('rules must be an array');
  });

  it('rejects a non-object rule and a blank field reference', () => {
    const doc = clone();
    doc.rules = ['rule', { field: '' }];
    const issues = issuesOf(doc);
    expect(issues).toContain('rules[0] must be an object');
    expect(issues).toContain('rules[1].field must be a non-empty string');
  });

  it('rejects a rule naming an undeclared field', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>).push({
      field: 'ghost',
      utilities: { x: 1 },
    });
    expect(issuesOf(doc)).toContain('rules[3].field ghost is not a declared field');
  });

  it('rejects duplicate rules for the same field', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>).push({
      field: 'accuracy',
      utilities: { high: 1 },
    });
    expect(issuesOf(doc)).toContain('duplicate rule for field accuracy');
  });

  it('rejects utilities that are not an object, empty, blank-keyed or non-finite', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>)[0]!.utilities = 5;
    let issues = issuesOf(doc);
    expect(issues).toContain('rules[0].utilities must be an object');
    (doc.rules as Array<Record<string, unknown>>)[0]!.utilities = {};
    issues = issuesOf(doc);
    expect(issues).toContain('rules[0].utilities must declare at least one value');
    (doc.rules as Array<Record<string, unknown>>)[0]!.utilities = { '': 1, high: Number.NaN };
    issues = issuesOf(doc);
    expect(issues).toContain('rules[0].utilities has an empty key');
    expect(issues).toContain('rules[0].utilities.high must be a finite number');
  });

  it('rejects a utility key outside an enumerated field domain', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>)[0]!.utilities = { high: 1, extreme: 2 };
    expect(issuesOf(doc)).toContain('rules[0].utilities has undeclared value extreme for field accuracy');
  });

  it('rejects a when condition that is not an object', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>)[0]!.when = [];
    expect(issuesOf(doc)).toContain('rules[0].when must be an object');
  });

  it('rejects when keys that are not declared sheet fields', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>)[0]!.when = { topic: ['x'] };
    expect(issuesOf(doc)).toContain('rules[0].when.topic is not a declared sheet field');
  });

  it('rejects when on a sheet field without enumeration', () => {
    const doc = clone();
    doc.sheet = [{ id: 'language', definition: 'language' }];
    (doc.rules as Array<Record<string, unknown>>)[0]!.when = { language: ['en'] };
    expect(issuesOf(doc)).toContain('rules[0].when.language requires an enumerated sheet field');
  });

  it('rejects a non-array or empty when condition and undeclared condition values', () => {
    const doc = clone();
    const rule = (doc.rules as Array<Record<string, unknown>>)[0]!;
    rule.when = { language: 'en' };
    let issues = issuesOf(doc);
    expect(issues).toContain('rules[0].when.language must be a non-empty array of values');
    rule.when = { language: [] };
    issues = issuesOf(doc);
    expect(issues).toContain('rules[0].when.language must be a non-empty array of values');
    rule.when = { language: ['de'] };
    issues = issuesOf(doc);
    expect(issues).toContain('rules[0].when.language has undeclared value de');
  });

  it('rejects an unknown tier', () => {
    const doc = clone();
    (doc.rules as Array<Record<string, unknown>>)[0]!.tier = 'mandatory';
    expect(issuesOf(doc)).toContain('rules[0].tier must be decisive or additive');
  });
});

describe('validateEvaluatorProgram — retired ledger', () => {
  it('rejects a retired ledger that is not an array', () => {
    const doc = clone();
    doc.retired = 'none';
    expect(issuesOf(doc)).toContain('retired must be an array');
  });

  it('rejects non-object entries, blank ids, duplicates, live ids, wrong kinds and blank reasons', () => {
    const doc = clone();
    doc.retired = [
      'entry',
      { id: '', kind: 'x', reason: '' },
      { id: 'accuracy', kind: 'field', reason: 'still live' },
      { id: 'old', kind: 'other', reason: '' },
      { id: 'old', kind: 'rule', reason: 'again' },
    ];
    const issues = issuesOf(doc);
    expect(issues).toContain('retired[0] must be an object');
    expect(issues).toContain('retired[1].id must be a non-empty string of at most 128 characters');
    expect(issues).toContain('retired[1].kind must be field or rule');
    expect(issues).toContain('retired[1].reason must be a non-empty string of at most 500 characters');
    expect(issues).toContain('retired id accuracy is still live');
    expect(issues).toContain('retired[3].kind must be field or rule');
    expect(issues).toContain('duplicate retired id old');
  });

  it('treats a rule target as a live id for retirement', () => {
    const doc = clone();
    doc.retired = [{ id: 'tone', kind: 'rule', reason: 'tried' }];
    expect(issuesOf(doc)).toContain('retired id tone is still live');
  });
});

describe('canonical form and digest', () => {
  it('produces a json form with defaults filled and keys sorted', () => {
    const json = evaluatorProgramJson(base());
    expect(json).toMatchObject({
      schema: EVALUATOR_PROGRAM_SCHEMA,
      id: 'program-1',
      promptVersion: 'evaluator-prompt/1',
    });
    expect((json as { rules: Array<{ tier: string }> }).rules[0]?.tier).toBe('additive');
  });

  it('hashes identically across key order and explicit default values', () => {
    const program = base();
    const reordered = JSON.parse(JSON.stringify(program), (key, value) => {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value).reverse());
      }
      return value;
    }) as EvaluatorProgram;
    const explicit: EvaluatorProgram = {
      ...program,
      groups: program.groups.map((group) => ({
        ...group,
        fields: group.fields.map((field) => ({
          ...field,
          ordered: field.ordered ?? false,
          na: field.na ?? false,
        })),
      })),
      rules: program.rules.map((rule) => ({ ...rule, tier: rule.tier ?? 'additive' })),
    };
    expect(evaluatorDigest(reordered)).toBe(evaluatorDigest(program));
    expect(evaluatorDigest(explicit)).toBe(evaluatorDigest(program));
  });

  it('sorts retired entries before hashing so their order cannot change the digest', () => {
    const program = base();
    const two: EvaluatorProgram = {
      ...program,
      retired: [
        { id: 'b', kind: 'field', reason: 'r' },
        { id: 'a', kind: 'rule', reason: 'r' },
      ],
    };
    const swapped: EvaluatorProgram = { ...two, retired: [...two.retired].reverse() };
    expect(evaluatorDigest(swapped)).toBe(evaluatorDigest(two));
  });

  it('changes when any material value changes', () => {
    const program = base();
    const changed: EvaluatorProgram = {
      ...program,
      rules: program.rules.map((rule, index) =>
        index === 0 ? { ...rule, utilities: { high: 3, mid: 0, low: -2 } } : rule,
      ),
    };
    expect(evaluatorDigest(changed)).not.toBe(evaluatorDigest(program));
  });
});

describe('diffEvaluatorPrograms', () => {
  it('reports no changes for identical programs', () => {
    const diff = diffEvaluatorPrograms(base(), base());
    expect(diff).toEqual({
      fieldsAdded: [],
      fieldsRemoved: [],
      fieldsChanged: [],
      rulesAdded: [],
      rulesRemoved: [],
      rulesChanged: [],
      sheetChanged: false,
      retiredAdded: [],
      retiredRemoved: [],
      idChanged: false,
      promptVersionChanged: false,
    });
  });

  it('reports added, removed and changed fields and rules', () => {
    const before = base();
    const after: EvaluatorProgram = {
      ...before,
      id: 'program-2',
      promptVersion: 'evaluator-prompt/2',
      sheet: [{ id: 'language', definition: 'Which language?', values: ['en', 'fr'] }],
      groups: [
        { ...before.groups[0]!, fields: [{ ...before.groups[0]!.fields[0]!, definition: 'changed' }] },
        {
          id: 'style',
          fields: [
            { id: 'tone', definition: 'tone', values: ['good', 'bad'] },
            { id: 'fresh', definition: 'fresh field', values: ['x'] },
          ],
        },
      ],
      rules: [
        { field: 'accuracy', utilities: { high: 5, mid: 0, low: -2 } },
        { field: 'fresh', utilities: { x: 1 } },
      ],
      retired: [{ id: 'gone', kind: 'field', reason: 'retired now' }],
    };
    const diff = diffEvaluatorPrograms(before, after);
    expect(diff.idChanged).toBe(true);
    expect(diff.promptVersionChanged).toBe(true);
    expect(diff.sheetChanged).toBe(true);
    expect(diff.fieldsAdded).toEqual(['fresh']);
    expect(diff.fieldsRemoved).toEqual(['notes']);
    expect(diff.fieldsChanged).toEqual(['accuracy', 'language', 'tone']);
    expect(diff.rulesAdded).toEqual(['fresh']);
    expect(diff.rulesRemoved).toEqual(['notes', 'tone']);
    expect(diff.rulesChanged).toEqual(['accuracy']);
    expect(diff.retiredAdded).toEqual(['gone']);
    expect(diff.retiredRemoved).toEqual([]);
  });

  it('treats a changed retirement entry as removed and added', () => {
    const before: EvaluatorProgram = {
      ...base(),
      retired: [{ id: 'old', kind: 'field', reason: 'first reason' }],
    };
    const after: EvaluatorProgram = {
      ...before,
      retired: [{ id: 'old', kind: 'field', reason: 'second reason' }],
    };
    const diff = diffEvaluatorPrograms(before, after);
    expect(diff.retiredAdded).toEqual(['old']);
    expect(diff.retiredRemoved).toEqual(['old']);
  });

  it('reports a removed retirement entry', () => {
    const before: EvaluatorProgram = {
      ...base(),
      retired: [{ id: 'old', kind: 'rule', reason: 'first reason' }],
    };
    const diff = diffEvaluatorPrograms(before, base());
    expect(diff.retiredRemoved).toEqual(['old']);
    expect(diff.retiredAdded).toEqual([]);
  });
});

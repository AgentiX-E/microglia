/**
 * Evaluator evidence vocabulary and arithmetic: deterministic normal quantile, alpha-spending
 * threshold, exact sign-test p-value, sign-test z, and structural validation of declared edits.
 */
import { describe, expect, it } from 'vitest';
import {
  EVALUATOR_GATE_IDS,
  EVALUATOR_GATE_ORDER,
  alphaSpendZ,
  isEvidenceId,
  isEvidenceRecord,
  normalQuantile,
  signTestOneSidedP,
  signTestZ,
  validateDeclaredEdit,
} from '../evaluator-trace.js';

describe('gate ids', () => {
  it('lists the five evaluator gates in publication order', () => {
    expect([...EVALUATOR_GATE_ORDER]).toEqual([
      'V52-evaluator-program-valid',
      'V53-evaluator-mg-separated',
      'V54-evaluator-confirm-heldout',
      'V55-evaluator-retirement-complete',
      'V56-evaluator-cost-budget',
    ]);
    expect(Object.values(EVALUATOR_GATE_IDS)).toEqual([...EVALUATOR_GATE_ORDER]);
  });
});

describe('normalQuantile', () => {
  it('returns the standard quantiles', () => {
    expect(normalQuantile(0.5)).toBeCloseTo(0, 10);
    expect(normalQuantile(0.975)).toBeCloseTo(1.9599639845, 6);
    expect(normalQuantile(0.999)).toBeCloseTo(3.0902323062, 6);
    expect(normalQuantile(0.001)).toBeCloseTo(-3.0902323062, 6);
    expect(normalQuantile(0.02)).toBeCloseTo(-2.0537489106, 6);
    expect(normalQuantile(0.98)).toBeCloseTo(2.0537489106, 6);
  });

  it('refuses probabilities outside (0, 1)', () => {
    for (const bad of [0, 1, -0.1, 1.2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => normalQuantile(bad)).toThrow(/strictly between 0 and 1/);
    }
  });
});

describe('alphaSpendZ', () => {
  it('rises with k so a candidate tried k times faces a stricter threshold', () => {
    const z1 = alphaSpendZ(1, 0.05);
    const z2 = alphaSpendZ(2, 0.05);
    const z3 = alphaSpendZ(3, 0.05);
    expect(z1).toBeCloseTo(1.9599639845, 6);
    expect(z2).toBeCloseTo(normalQuantile(1 - 0.05 / 6), 10);
    expect(z2).toBeGreaterThan(z1);
    expect(z3).toBeGreaterThan(z2);
  });

  it('refuses an invalid k or alpha and an underflowing share', () => {
    expect(() => alphaSpendZ(0, 0.05)).toThrow(/integer k >= 1/);
    expect(() => alphaSpendZ(1.5, 0.05)).toThrow(/integer k >= 1/);
    expect(() => alphaSpendZ(1, 0)).toThrow(/alpha strictly between/);
    expect(() => alphaSpendZ(1, 1)).toThrow(/alpha strictly between/);
    expect(() => alphaSpendZ(1, Number.NaN)).toThrow(/alpha strictly between/);
    expect(() => alphaSpendZ(1e200, 1e-300)).toThrow(/alpha spending underflowed/);
  });
});

describe('signTestOneSidedP', () => {
  it('computes exact binomial tail probabilities', () => {
    expect(signTestOneSidedP(0, 0)).toBe(1);
    expect(signTestOneSidedP(1, 0)).toBeCloseTo(0.5, 12);
    expect(signTestOneSidedP(2, 0)).toBeCloseTo(0.25, 12);
    expect(signTestOneSidedP(1, 1)).toBeCloseTo(0.75, 12);
    expect(signTestOneSidedP(5, 0)).toBeCloseTo(1 / 32, 12);
    expect(signTestOneSidedP(10, 2)).toBeCloseTo(79 / 4096, 12);
    expect(signTestOneSidedP(0, 5)).toBeCloseTo(1, 12);
    expect(signTestOneSidedP(300, 250)).toBeGreaterThan(0);
    expect(signTestOneSidedP(300, 250)).toBeLessThan(0.05);
  });

  it('refuses negative or fractional counts', () => {
    expect(() => signTestOneSidedP(-1, 0)).toThrow(/improved must be a non-negative integer/);
    expect(() => signTestOneSidedP(0.5, 0)).toThrow(/improved must be a non-negative integer/);
    expect(() => signTestOneSidedP(0, -1)).toThrow(/regressed must be a non-negative integer/);
    expect(() => signTestOneSidedP(0, 1.2)).toThrow(/regressed must be a non-negative integer/);
  });
});

describe('signTestZ', () => {
  it('computes the normal-approximation z statistic', () => {
    expect(signTestZ(0, 0)).toBe(0);
    expect(signTestZ(5, 0)).toBeCloseTo(Math.sqrt(5), 12);
    expect(signTestZ(3, 1)).toBeCloseTo(1, 12);
    expect(signTestZ(1, 3)).toBeCloseTo(-1, 12);
  });

  it('refuses invalid counts', () => {
    expect(() => signTestZ(-1, 0)).toThrow(/improved must be a non-negative integer/);
    expect(() => signTestZ(0, 3.5)).toThrow(/regressed must be a non-negative integer/);
  });
});

describe('validateDeclaredEdit', () => {
  it('accepts every edit kind with its optional fields', () => {
    expect(validateDeclaredEdit({ kind: 'change-utility', field: 'accuracy', value: 'low', utility: 3 })).toEqual({
      ok: true,
      edit: { kind: 'change-utility', field: 'accuracy', value: 'low', utility: 3 },
    });
    expect(
      validateDeclaredEdit({
        kind: 'add-rule',
        rule: {
          field: 'tone',
          utilities: { good: 1, bad: -1 },
          when: { lang: ['en'] },
          tier: 'decisive',
        },
      }),
    ).toEqual({
      ok: true,
      edit: {
        kind: 'add-rule',
        rule: { field: 'tone', utilities: { good: 1, bad: -1 }, when: { lang: ['en'] }, tier: 'decisive' },
      },
    });
    expect(
      validateDeclaredEdit({
        kind: 'add-rule',
        rule: { field: 'tone', utilities: { good: 1 } },
      }),
    ).toEqual({
      ok: true,
      edit: { kind: 'add-rule', rule: { field: 'tone', utilities: { good: 1 } } },
    });
    expect(
      validateDeclaredEdit({
        kind: 'add-field',
        group: 'g',
        field: {
          id: 'clarity',
          definition: 'is it clear?',
          values: ['yes', 'no'],
          ordered: true,
          direction: 'higher-better',
          na: true,
        },
        rule: { field: 'clarity', utilities: { yes: 1 } },
      }),
    ).toEqual({
      ok: true,
      edit: {
        kind: 'add-field',
        group: 'g',
        field: {
          id: 'clarity',
          definition: 'is it clear?',
          values: ['yes', 'no'],
          ordered: true,
          direction: 'higher-better',
          na: true,
        },
        rule: { field: 'clarity', utilities: { yes: 1 } },
      },
    });
    expect(
      validateDeclaredEdit({
        kind: 'add-field',
        group: 'g',
        field: { id: 'notes', definition: 'notes', list: true },
        rule: { field: 'notes', utilities: { x: 1 } },
      }),
    ).toEqual({
      ok: true,
      edit: {
        kind: 'add-field',
        group: 'g',
        field: { id: 'notes', definition: 'notes', list: true },
        rule: { field: 'notes', utilities: { x: 1 } },
      },
    });
    expect(validateDeclaredEdit({ kind: 'retire', id: 'accuracy', reason: 'no signal' })).toEqual({
      ok: true,
      edit: { kind: 'retire', id: 'accuracy', reason: 'no signal' },
    });
    expect(
      validateDeclaredEdit({ kind: 'fix', field: 'accuracy', utilities: { high: 1 }, tier: 'decisive' }),
    ).toEqual({
      ok: true,
      edit: { kind: 'fix', field: 'accuracy', utilities: { high: 1 }, tier: 'decisive' },
    });
    expect(validateDeclaredEdit({ kind: 'fix', field: 'accuracy', utilities: { high: 1 } })).toEqual({
      ok: true,
      edit: { kind: 'fix', field: 'accuracy', utilities: { high: 1 } },
    });
  });

  it('refuses malformed edits with a written reason', () => {
    const bad = (input: unknown, pattern: RegExp): void => {
      const result = validateDeclaredEdit(input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.detail).toMatch(pattern);
    };
    bad(null, /edit must be an object/);
    bad([], /edit must be an object/);
    bad({ kind: 'unknown' }, /edit.kind must be/);
    bad({ kind: 'change-utility', field: '', value: 'x', utility: 1 }, /field must be/);
    bad({ kind: 'change-utility', field: 'f', value: '', utility: 1 }, /value must be/);
    bad({ kind: 'change-utility', field: 'f', value: 'x', utility: '1' }, /utility must be/);
    bad({ kind: 'change-utility', field: 'f', value: 'x', utility: Number.NaN }, /utility must be/);
    bad({ kind: 'add-rule', rule: null }, /add-rule.rule must be an object/);
    bad({ kind: 'add-rule', rule: { field: '', utilities: { a: 1 } } }, /rule.field must be/);
    bad({ kind: 'add-rule', rule: { field: 'f', utilities: null } }, /utilities must be an object/);
    bad({ kind: 'add-rule', rule: { field: 'f', utilities: {} } }, /must name at least one value/);
    bad({ kind: 'add-rule', rule: { field: 'f', utilities: { a: 'x' } } }, /must be a finite number/);
    bad({ kind: 'add-rule', rule: { field: 'f', utilities: { a: 1 }, when: null } }, /\.when must be an object/);
    bad(
      { kind: 'add-rule', rule: { field: 'f', utilities: { a: 1 }, when: { lang: [] } } },
      /non-empty string array/,
    );
    bad(
      { kind: 'add-rule', rule: { field: 'f', utilities: { a: 1 }, when: { lang: [''] } } },
      /hold non-empty strings/,
    );
    bad(
      { kind: 'add-rule', rule: { field: 'f', utilities: { a: 1 }, tier: 'huge' } },
      /tier must be decisive or additive/,
    );
    bad(
      { kind: 'add-field', group: '', field: { id: 'x', definition: 'd' }, rule: { field: 'x', utilities: { a: 1 } } },
      /group must be/,
    );
    bad({ kind: 'add-field', group: 'g', field: 'nope', rule: { field: 'x', utilities: { a: 1 } } }, /field must be an object/);
    bad(
      { kind: 'add-field', group: 'g', field: { id: '', definition: 'd' }, rule: { field: 'x', utilities: { a: 1 } } },
      /field.id must be/,
    );
    bad(
      { kind: 'add-field', group: 'g', field: { id: 'x', definition: '' }, rule: { field: 'x', utilities: { a: 1 } } },
      /field.definition must be/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'x'.repeat(501) },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.definition must be/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', list: false },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.list must be true/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', ordered: 'yes' },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.ordered must be a boolean/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', na: 1 },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.na must be a boolean/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', direction: 'sideways' },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.direction must be/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', values: 'yes' },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /field.values must be a non-empty string array/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd', list: true, values: ['a'] },
        rule: { field: 'x', utilities: { a: 1 } },
      },
      /list field cannot declare values/,
    );
    bad(
      {
        kind: 'add-field',
        group: 'g',
        field: { id: 'x', definition: 'd' },
        rule: { field: '', utilities: { a: 1 } },
      },
      /rule.field must be/,
    );
    bad({ kind: 'retire', id: '', reason: 'r' }, /retire.id must be/);
    bad({ kind: 'retire', id: 'x', reason: '' }, /retire.reason must be/);
    bad({ kind: 'fix', field: '', utilities: { a: 1 } }, /fix.field must be/);
    bad({ kind: 'fix', field: 'f', utilities: {} }, /must name at least one value/);
    bad({ kind: 'fix', field: 'f', utilities: { a: 1 }, tier: 'other' }, /fix.tier must be/);
  });
});

describe('shared evidence guards', () => {
  it('recognises records and non-empty strings', () => {
    expect(isEvidenceRecord({})).toBe(true);
    expect(isEvidenceRecord([])).toBe(false);
    expect(isEvidenceRecord(null)).toBe(false);
    expect(isEvidenceId('ok')).toBe(true);
    expect(isEvidenceId('   ')).toBe(false);
    expect(isEvidenceId(5)).toBe(false);
  });
});

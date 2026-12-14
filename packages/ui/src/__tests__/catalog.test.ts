/**
 * The catalogue is the security boundary, so these cases are about what it *refuses*.
 *
 * A props table that accepts everything would pass every test that only checks the happy path, and the
 * component it would accept is the one nobody registered. Each `bindProps` case below therefore names a
 * different way for a line to be wrong, and each one asserts the sentence a consumer will print — a
 * refusal without a reason is a refusal a host will work around.
 */
import { describe, expect, it } from 'vitest';
import {
  BADGE_VERDICTS,
  CATALOG,
  bindProps,
  describeProblem,
  isBadgeVerdict,
  negotiate,
  specOf,
  typeNameOf,
} from '../catalog.js';

describe('the catalogue', () => {
  it('lists the four components a report is drawn with, under one version', () => {
    expect(CATALOG.version).toBe('catalog/1');
    expect(CATALOG.components.map((spec) => spec.name)).toEqual([
      'Card',
      'CardHeader',
      'Metric',
      'GateBadge',
    ]);
  });

  it('finds a component by name and returns undefined for one it does not list', () => {
    expect(specOf(CATALOG, 'Metric')?.props).toEqual({
      label: 'string',
      value: 'number',
      uncertainty: 'number',
    });
    expect(specOf(CATALOG, 'Chart')).toBeUndefined();
  });

  it('declares children as a shape rather than a prop, so a header cannot take child names', () => {
    expect(specOf(CATALOG, 'Card')?.children).toBe(true);
    expect(specOf(CATALOG, 'Card')?.props).toEqual({});
    expect(specOf(CATALOG, 'CardHeader')?.children).toBe(false);
  });
});

describe('negotiation', () => {
  it('is complete when the client offered every component', () => {
    const result = negotiate(CATALOG, ['Card', 'CardHeader', 'Metric', 'GateBadge']);
    expect(result).toEqual({
      version: 'catalog/1',
      agreed: ['Card', 'CardHeader', 'Metric', 'GateBadge'],
      missing: [],
      complete: true,
    });
  });

  it('agrees on the intersection in catalogue order, not in the order the client offered', () => {
    const result = negotiate(CATALOG, ['GateBadge', 'Card']);
    expect(result.agreed).toEqual(['Card', 'GateBadge']);
    expect(result.missing).toEqual(['CardHeader', 'Metric']);
    expect(result.complete).toBe(false);
  });

  it('does not agree to a component the catalogue does not list, however the client spells it', () => {
    const result = negotiate(CATALOG, ['Card', 'Chart', 'metric']);
    expect(result.agreed).toEqual(['Card']);
    expect(result.missing).toHaveLength(3);
  });

  it('agrees on nothing when nothing was offered, and says so rather than throwing', () => {
    expect(negotiate(CATALOG, []).agreed).toEqual([]);
  });
});

describe('binding positional props', () => {
  it('binds a metric by position', () => {
    const bound = bindProps(CATALOG, 'Metric', ['pass^1', 0.8333, 0.02], false);
    expect(bound).toEqual({
      ok: true,
      props: { label: 'pass^1', value: 0.8333, uncertainty: 0.02 },
    });
  });

  it('binds a card with children and no props', () => {
    expect(bindProps(CATALOG, 'Card', [], true)).toEqual({ ok: true, props: {} });
  });

  it('refuses a component that is not in the catalogue', () => {
    const bound = bindProps(CATALOG, 'Chart', [], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('Chart is not in the catalogue');
  });

  it('refuses children where the component takes none', () => {
    const bound = bindProps(CATALOG, 'CardHeader', ['t', 's'], true);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('CardHeader takes no children');
  });

  it('refuses a missing child list where the component takes one', () => {
    const bound = bindProps(CATALOG, 'Card', [], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('Card takes child names and none were given');
  });

  it('counts arity rather than padding, so a short line is refused', () => {
    const bound = bindProps(CATALOG, 'Metric', ['pass^1', 0.5], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('Metric takes 3 props, got 2');
  });

  it('refuses a number where a string is declared', () => {
    const bound = bindProps(CATALOG, 'CardHeader', [7, 'cycle c7'], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('CardHeader.title is a string, got number');
  });

  it('refuses a string where a number is declared', () => {
    const bound = bindProps(CATALOG, 'Metric', ['pass^1', '0.5', 0.02], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe('Metric.value is a number, got string');
  });

  it('refuses a verdict outside the four the badge may show', () => {
    const bound = bindProps(CATALOG, 'GateBadge', ['MAYBE', 'no idea'], false);
    expect(bound.ok).toBe(false);
    if (bound.ok) throw new Error('unreachable');
    expect(describeProblem(bound.problem)).toBe(
      `GateBadge.verdict: expected one of ${BADGE_VERDICTS.join(', ')}, got "MAYBE"`,
    );
  });

  it('names the JSON type it saw, including null and array', () => {
    expect(typeNameOf(null)).toBe('null');
    expect(typeNameOf([1])).toBe('array');
    expect(typeNameOf(1)).toBe('number');
    expect(typeNameOf('x')).toBe('string');
    expect(typeNameOf(true)).toBe('boolean');
  });

  it('accepts only the four verdict words as a badge value', () => {
    for (const verdict of BADGE_VERDICTS) expect(isBadgeVerdict(verdict)).toBe(true);
    expect(isBadgeVerdict('PASSED')).toBe(false);
    expect(isBadgeVerdict(1)).toBe(false);
    expect(isBadgeVerdict(null)).toBe(false);
  });
});

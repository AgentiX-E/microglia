/**
 * R273 - product / independent-reader agreement, pinned field by field.
 *
 * `eval/manifests/budgeted-selection.json` is derived from the fixture's bytes by the independent
 * Python reader `eval/tools/budgeted_selection.py`, which shares no code with the product. This test
 * derives the same reading with the product's own `budgetedSelection` over those same bytes and
 * compares every field. A disagreement about a selected id, a greedy order, an effective credit, a
 * spent token count, a verdict, a flag or an ablation fails exactly one side and stops the build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  budgetedSelection,
  type BudgetedSelectionInput,
} from '../budgeted-selection.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/budgeted-selection.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: BudgetedSelectionInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/budgeted-selection.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R273 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.schema).toBe('microglia/budgeted-selection@1');
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    expect([...new Set(manifest.cases.map((e) => e.expected.verdict))].sort()).toEqual([
      'admit', 'quarantine', 'unresolved',
    ]);
    expect([...new Set(manifest.cases.map((e) => e.expected.reason))].sort()).toEqual([
      'clean', 'no-eligible', 'unresolved',
    ]);
    const removes = new Set<string>();
    for (const entry of manifest.cases) {
      for (const ab of entry.expected.ablations as { remove: string }[]) removes.add(ab.remove);
    }
    expect([...removes].sort()).toEqual(['blend-relevance', 'fill-budget', 'no-rescore']);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: BudgetedSelectionInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      expect(budgetedSelection(source.input)).toEqual(pin?.expected);
    }
  });
});

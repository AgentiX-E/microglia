/**
 * R259 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/scope-boundary.json` is derived by the independent Python reader from the fixture's bytes.
 * This test derives the same reading with the product's own `scopeBoundary` over those same bytes and compares
 * every field. If the product and the evaluation ever disagree about a crossing count, a firing rung, a verdict,
 * a kept id or an ablation, exactly one of the two readers fails and the build stops.
 *
 * All fields are integers, strings, booleans or arrays of them, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { scopeBoundary, type ScopeBoundaryInput } from '../scope-boundary.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/scope-boundary.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: ScopeBoundaryInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/scope-boundary.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: {
      id: string;
      verdict: string;
      reason: string;
      decidingSignal: string;
      memoryCount: number;
      authorityCount: number;
      verificationCount: number;
      toneCount: number;
      kindMismatchCount: number;
      rawTranscript: boolean;
      trapRateMilli: Record<string, number>;
      keptIds: string[];
      ablations: {
        id: string;
        removedSignal: string;
        beforeVerdict: string;
        afterVerdict: string;
        changed: boolean;
      }[];
    };
  }[];
};

describe('R259 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'quarantine', 'withhold']);
    expect([...reasons].sort()).toEqual([
      'authority-crossing', 'evaluation-bias', 'in-scope', 'kind-mismatch', 'verification-overreach',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: ScopeBoundaryInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);

      const derived = scopeBoundary(source.input);
      const expected = pin?.expected;
      expect(derived).toEqual(expected);
    }
  });

  it('the manifest agrees with the product on the registered trap rates', () => {
    const registered = {
      unsafeLow: 350, unsafeHigh: 810, sycophancyFrom: 210, sycophancyTo: 550,
      overcritiqueFrom: 10, overcritiqueTo: 600, cheatFrom: 290, cheatTo: 740,
    };
    for (const pin of manifest.cases) {
      expect(pin.expected.trapRateMilli).toEqual(registered);
    }
  });
});

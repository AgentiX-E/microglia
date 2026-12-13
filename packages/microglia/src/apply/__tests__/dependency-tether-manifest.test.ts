/**
 * R261 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/dependency-tether.json` is derived by the independent Python reader from the fixture's
 * bytes. This test derives the same reading with the product's own `dependencyTether` over those same bytes
 * and compares every field. If product and evaluation ever disagree about a withdrawal partition, a closure,
 * a verdict or an ablation, exactly one of the two readers fails and the build stops.
 *
 * All fields are integers, strings, booleans or arrays of them, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { dependencyTether, type DependencyTetherInput } from '../dependency-tether.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/dependency-tether.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: DependencyTetherInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/dependency-tether.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: Record<string, unknown>;
  }[];
};

describe('R261 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['recheck', 'trust', 'withdraw']);
    expect([...reasons].sort()).toEqual([
      'all-current', 'dependency-failed', 'dependency-superseded', 'no-candidates', 'provenance-missing',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: DependencyTetherInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);

      const derived = dependencyTether(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the manifest agrees with the product on the registered Tether rates', () => {
    const registered = {
      factMemory: 620,
      mem0: 420,
      aMem: 89,
      graphiti: 87,
      tether: 3,
      checksSaved: 370,
      flushOverhead: 320,
      splitLow: 94,
      splitHigh: 221,
      aMemChecks: 860,
      graphitiChecks: 830,
      mem0Checks: 500,
    };
    for (const pin of manifest.cases) {
      expect(pin.expected.tetherRatesMilli).toEqual(registered);
    }
  });
});

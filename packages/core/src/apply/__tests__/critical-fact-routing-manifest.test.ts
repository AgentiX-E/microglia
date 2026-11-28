/**
 * R260 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/critical-fact-routing.json` is derived by the independent Python reader from the fixture's
 * bytes. This test derives the same reading with the product's own `criticalFactRouting` over those same bytes
 * and compares every field. If product and evaluation ever disagree about a routing partition, a firing rung,
 * a verdict, a resident id or an ablation, exactly one of the two readers fails and the build stops.
 *
 * All fields are integers, strings, booleans or arrays of them, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { criticalFactRouting, type CriticalFactRoutingInput } from '../critical-fact-routing.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/critical-fact-routing.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: CriticalFactRoutingInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/critical-fact-routing.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: Record<string, unknown>;
  }[];
};

describe('R260 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['drop', 'overflow', 'stay-resident', 'stay-retrievable']);
    expect([...reasons].sort()).toEqual([
      'implicit-association', 'no-candidates', 'resident-overflow', 'retrievable', 'unnecessary',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: CriticalFactRoutingInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);

      const derived = criticalFactRouting(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the manifest agrees with the product on the registered InMind rates', () => {
    const registered = {
      inContext: 840,
      bestRetrieval: 144,
      naiveRecall: 1000,
      alwaysInState: 688,
      embeddingScale: 8,
    };
    for (const pin of manifest.cases) {
      expect(pin.expected.inmindRatesMilli).toEqual(registered);
    }
  });
});

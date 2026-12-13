/**
 * R266 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/stability-plasticity.json` is derived by the independent Python reader from the fixture's bytes.
 * This test derives the same reading with the product's own `stabilityPlasticity` over those same bytes and compares
 * every field. If product and evaluation ever disagree about a challenge partition, an instability ratio, a verdict
 * or an ablation, exactly one of the two readers fails and the build stops.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { stabilityPlasticity, type StabilityPlasticityInput } from '../stability-plasticity.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/stability-plasticity.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: StabilityPlasticityInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/stability-plasticity.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R266 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['overwrite', 'preserve', 'reweight', 'uncertain']);
    expect([...reasons].sort()).toEqual([
      'consolidated', 'interference-reweight', 'misinformation-unconfirmed', 'no-challenges',
      'reconsolidation-overwrite',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: StabilityPlasticityInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      const derived = stabilityPlasticity(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the manifest agrees with the product on the registered published scores', () => {
    const registered = {
      fullContext: 888, amem: 884, mem0: 415, langmem: 652,
      graphiti: 625, memoryos: 603, episodes: 56, paradigms: 4,
    };
    for (const pin of manifest.cases) expect(pin.expected.ratesMilli).toEqual(registered);
  });
});

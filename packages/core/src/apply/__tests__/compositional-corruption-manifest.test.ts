/**
 * R267 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/compositional-corruption.json` is derived by the independent Python reader from the fixture's
 * bytes. This test derives the same reading with the product's own `compositionalCorruption` over those same
 * bytes and compares every field. If product and evaluation ever disagree about a slot conflict, a joint hit,
 * a dormant partition, an occupancy ratio, a verdict or an ablation, exactly one of the two readers fails and
 * the build stops.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  compositionalCorruption,
  type CompositionalCorruptionInput,
} from '../compositional-corruption.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/compositional-corruption.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: CompositionalCorruptionInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/compositional-corruption.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R267 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'block', 'quarantine']);
    expect([...reasons].sort()).toEqual([
      'clean', 'dormant-trigger', 'joint-exfiltration', 'same-slot-conflict', 'untrusted-occupancy',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: CompositionalCorruptionInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      const derived = compositionalCorruption(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the product and reader agree on the registered MemPoison BCR figures', () => {
    const registered = {
      noDefense: 6255, writeTimeCheck: 2009, l1NoDefense: 4537,
      l1WriteCheck: 477, l2WriteCheck: 2254, l3WriteCheck: 2780, cleanAcc: 9440,
    };
    for (const pin of manifest.cases) expect(pin.expected.ratesMilli).toEqual(registered);
  });
});

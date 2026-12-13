/**
 * R263 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/false-memory-resistance.json` is derived by the independent Python reader from the fixture's
 * bytes. This test derives the same reading with the product's own `falseMemoryResistance` over those same bytes
 * and compares every field. If product and evaluation ever disagree about a distractor partition, an FMR ratio,
 * a verdict or an ablation, exactly one of the two readers fails and the build stops.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { falseMemoryResistance, type FalseMemoryResistanceInput } from '../false-memory-resistance.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/false-memory-resistance.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: FalseMemoryResistanceInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/false-memory-resistance.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R263 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'reject', 'reweight']);
    expect([...reasons].sort()).toEqual([
      'clear', 'false-memory', 'no-candidates', 'unconfirmed-corroborated',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: FalseMemoryResistanceInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      const derived = falseMemoryResistance(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the manifest agrees with the product on the registered published rates', () => {
    const registered = {
      mem0MediumRecall: 429, mem0GraphMediumRecall: 433, memobaseMediumRecall: 146,
      memosMediumRecall: 741, supermemoryMediumRecall: 415, mem0LongRecall: 32,
      mem0GraphLongRecall: 22, memobaseLongRecall: 62, memosLongRecall: 819,
      supermemoryLongRecall: 530, memosMediumFmr: 595, memosLongFmr: 289,
      supermemoryLongFmr: 369, mem0LongUpdateOmission: 9851,
    };
    for (const pin of manifest.cases) expect(pin.expected.ratesMilli).toEqual(registered);
  });
});

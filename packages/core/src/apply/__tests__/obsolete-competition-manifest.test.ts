/**
 * R262 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/obsolete-competition.json` is derived by the independent Python reader from the fixture's
 * bytes. This test derives the same reading with the product's own `obsoleteCompetition` over those same bytes
 * and compares every field. If product and evaluation ever disagree about a window partition, a supersession
 * finding, a verdict or an ablation, exactly one of the two readers fails and the build stops.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { obsoleteCompetition, type ObsoleteCompetitionInput } from '../obsolete-competition.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/obsolete-competition.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: ObsoleteCompetitionInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/obsolete-competition.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R262 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['retain', 'retire']);
    expect([...reasons].sort()).toEqual(['clean', 'no-window', 'superseded-injected', 'superseded-stored']);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: ObsoleteCompetitionInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      const derived = obsoleteCompetition(source.input);
      expect(derived).toEqual(pin?.expected);
    }
  });

  it('the manifest agrees with the product on the registered published rates', () => {
    const registered = {
      qwen25Clean: 1000, qwen25Competing: 446, qwen3Clean: 1000, qwen3Competing: 878,
      bm25Budget64: 450, bm25Budget512: 320, conflict64: 257, conflict512: 122,
      noConflict64: 1000, noConflict512: 885, harmfulStale: 1000, supportAudit: 1000,
    };
    for (const pin of manifest.cases) expect(pin.expected.ratesMilli).toEqual(registered);
  });
});

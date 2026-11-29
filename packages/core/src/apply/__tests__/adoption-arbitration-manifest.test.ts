/**
 * R268 — product / independent-reader agreement, pinned field by field.
 *
 * `eval/manifests/adoption-arbitration.json` is derived from the fixture's bytes by the independent
 * Python reader `eval/tools/adoption_arbitration.py`, which shares no code with the product. This
 * test derives the same reading with the product's own `adoptionArbitration` over those same bytes
 * and compares every field. A disagreement about a signal, a flag, a verdict or an ablation fails
 * exactly one side and stops the build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  adoptionArbitration,
  type AdoptionArbitrationInput,
} from '../adoption-arbitration.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/adoption-arbitration.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: AdoptionArbitrationInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/adoption-arbitration.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R268 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.schema).toBe('microglia/adoption-arbitration@1');
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'quarantine', 'reject']);
    expect([...reasons].sort()).toEqual([
      'authority-override', 'clean', 'grounding-conflict', 'scope-escalation',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: AdoptionArbitrationInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      const derived = adoptionArbitration(source.input);
      // The product records flaggedIds in encounter order; the independent reader sorts them.
      // Both are set-equivalent, so compare the canonical form the manifest pins.
      const canonical = {
        ...derived,
        flaggedIds: [...derived.flaggedIds].sort(),
      };
      expect(canonical).toEqual(pin?.expected);
    }
  });
});

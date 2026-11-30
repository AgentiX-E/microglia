/**
 * R275 - product / independent-reader agreement, pinned field by field.
 *
 * `eval/manifests/applicability-gate.json` is derived from the fixture's bytes by the independent
 * Python reader `eval/tools/applicability_gate.py`, which shares no code with the product. This test
 * derives the same reading with the product's own `applicabilityGate` over those same bytes and
 * compares every field. A disagreement about a withdrawn id, a verdict, a flag, a published constant
 * or an ablation fails exactly one side and stops the build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  applicabilityGate,
  type ApplicabilityGateInput,
} from '../applicability-gate.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/applicability-gate.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: ApplicabilityGateInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/applicability-gate.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R275 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.schema).toBe('microglia/applicability-gate@1');
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    expect([...new Set(manifest.cases.map((e) => e.expected.verdict))].sort()).toEqual([
      'admit', 'unresolved', 'withdraw',
    ]);
    expect([...new Set(manifest.cases.map((e) => e.expected.reason))].sort()).toEqual([
      'belief-distortion', 'clean', 'no-candidates', 'reasoning-fixation', 'stale-fixation', 'unresolved',
    ]);
    const removes = new Set<string>();
    for (const entry of manifest.cases) {
      for (const ab of entry.expected.ablations as { remove: string }[]) removes.add(ab.remove);
    }
    expect([...removes].sort()).toEqual(['no-applicability-check', 'no-trap-detection', 'trust-all']);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: ApplicabilityGateInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      expect(applicabilityGate(source.input)).toEqual(pin?.expected);
    }
  });
});

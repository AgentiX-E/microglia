/**
 * R274 - product / independent-reader agreement, pinned field by field.
 *
 * `eval/manifests/evidence-provenance.json` is derived from the fixture's bytes by the independent
 * Python reader `eval/tools/evidence_provenance.py`, which shares no code with the product. This test
 * derives the same reading with the product's own `evidenceProvenance` over those same bytes and
 * compares every field. A disagreement about a descent id, a verified or contradicted id, a revoked
 * version, a verdict, a flag or an ablation fails exactly one side and stops the build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  evidenceProvenance,
  type EvidenceProvenanceInput,
} from '../evidence-provenance.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/evidence-provenance.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: EvidenceProvenanceInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/evidence-provenance.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R274 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.schema).toBe('microglia/evidence-provenance@1');
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    expect([...new Set(manifest.cases.map((e) => e.expected.verdict))].sort()).toEqual([
      'admit', 'unresolved', 'withdraw',
    ]);
    expect([...new Set(manifest.cases.map((e) => e.expected.reason))].sort()).toEqual([
      'clean', 'contradiction', 'dependency-revoked', 'no-candidates', 'unresolved',
    ]);
    const removes = new Set<string>();
    for (const entry of manifest.cases) {
      for (const ab of entry.expected.ablations as { remove: string }[]) removes.add(ab.remove);
    }
    expect([...removes].sort()).toEqual(['no-descent', 'no-tether', 'trust-text']);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: EvidenceProvenanceInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      expect(evidenceProvenance(source.input)).toEqual(pin?.expected);
    }
  });
});

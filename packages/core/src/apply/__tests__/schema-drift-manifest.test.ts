/**
 * R258 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/schema-drift.json` is derived by the independent Python reader from the fixture's bytes. This
 * test derives the same reading with the product's own `schemaDrift` over those same bytes and compares every
 * field. If the product and the evaluation ever disagree about a drift count, a carrier risk, a firing rung, a
 * verdict, a kept id or an ablation, exactly one of the two readers fails and the build stops.
 *
 * All fields are integers, strings, booleans or arrays of them, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { schemaDrift, type SchemaDriftInput } from '../schema-drift.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/schema-drift.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: SchemaDriftInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/schema-drift.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: {
      id: string;
      verdict: string;
      reason: string;
      decidingSignal: string;
      experienceCount: number;
      driftCount: number;
      staleCarrierCount: number;
      hasReadBack: boolean;
      docsPlacement: string;
      announcedUpdate: boolean;
      rotFloorMilli: number;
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

describe('R258 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'reweight', 'withhold']);
    expect([...reasons].sort()).toEqual([
      'current',
      'drift-reweighted',
      'silent-rot',
      'stale-carrier',
      'system-prompt-rot',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: SchemaDriftInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);

      const derived = schemaDrift(source.input);
      const expected = pin?.expected;
      expect(derived).toEqual(expected);
    }
  });

  it('the manifest agrees with the product on the registered rot floor', () => {
    for (const pin of manifest.cases) {
      expect(pin.expected.rotFloorMilli).toBe(500);
    }
  });
});

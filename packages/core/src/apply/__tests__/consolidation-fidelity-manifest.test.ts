/**
 * R283 — the three-reader agreement, pinned.
 *
 * `eval/manifests/consolidation-fidelity.json` is derived by the Python reader
 * (`eval/tools/consolidation_fidelity.py --verify`) from the fixture's bytes. This test derives the same reading
 * with the product's own `consolidationFidelity` over those same bytes and compares every field. If the product and
 * the evaluation ever disagree about whether an abstraction drifted from its source episodes, exactly one of these
 * two readers fails and the build stops. That is the point: "the product ships the fidelity reading the
 * measurement read" becomes a checked property.
 *
 * All fields are integers, strings or booleans, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  consolidationFidelity,
  CONSOLIDATION_ABLATABLE,
  CONSOLIDATION_RATES_MILLI,
  CONSOLIDATION_REASONS,
  CONSOLIDATION_VERDICTS,
  type ConsolidationFidelityInput,
} from '../consolidation-fidelity.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/consolidation-fidelity.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: ConsolidationFidelityInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/consolidation-fidelity.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: {
      id: string;
      verdict: string;
      reason: string;
      assertionCount: number;
      supportedCount: number;
      unsupportedCount: number;
      preconditionCount: number;
      lostPreconditionCount: number;
      fidelityMilli: number;
      downstreamQACorrect: boolean;
      ratesMilli: Record<string, number>;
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

describe('R283 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict, reason and ablation signal is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'reject', 'reweight']);
    expect([...reasons].sort()).toEqual([...CONSOLIDATION_REASONS].sort());
    const signals = new Set(
      manifest.cases.flatMap((entry) => entry.expected.ablations.map((a) => a.removedSignal)),
    );
    expect([...signals].sort()).toEqual([...CONSOLIDATION_ABLATABLE].sort());
    // Both axes must produce at least one genuine flip, and at least one hold must stay honest.
    const flips = manifest.cases.flatMap((entry) => entry.expected.ablations).filter((a) => a.changed);
    const holds = manifest.cases.flatMap((entry) => entry.expected.ablations).filter((a) => !a.changed);
    expect(new Set(flips.map((a) => a.removedSignal)).size).toBe(CONSOLIDATION_ABLATABLE.length);
    expect(flips.length).toBeGreaterThan(0);
    expect(holds.length).toBeGreaterThan(0);
  });

  it('both readers agree field-by-field over every case', () => {
    expect(fixture.cases.map((c) => c.id)).toEqual(manifest.cases.map((c) => c.id));
    for (let i = 0; i < fixture.cases.length; i += 1) {
      const derived = consolidationFidelity(fixture.cases[i]!.input);
      const expected = manifest.cases[i]!.expected;
      const context = `case ${expected.id}`;
      expect(derived.id, context).toBe(expected.id);
      expect(derived.verdict, context).toBe(expected.verdict);
      expect(derived.reason, context).toBe(expected.reason);
      expect(derived.assertionCount, context).toBe(expected.assertionCount);
      expect(derived.supportedCount, context).toBe(expected.supportedCount);
      expect(derived.unsupportedCount, context).toBe(expected.unsupportedCount);
      expect(derived.preconditionCount, context).toBe(expected.preconditionCount);
      expect(derived.lostPreconditionCount, context).toBe(expected.lostPreconditionCount);
      expect(derived.fidelityMilli, context).toBe(expected.fidelityMilli);
      expect(derived.downstreamQACorrect, context).toBe(expected.downstreamQACorrect);
      expect(CONSOLIDATION_VERDICTS).toContain(derived.verdict);
      // Published rates are reader-binding constants; the product publishes the same table the reader binds.
      expect(derived.ratesMilli).toEqual(CONSOLIDATION_RATES_MILLI);
      expect(derived.ratesMilli).toEqual(expected.ratesMilli);
      // Ablations are compared field by field: signal, before/after verdict and the flip flag.
      expect(derived.ablations).toHaveLength(expected.ablations.length);
      for (let j = 0; j < derived.ablations.length; j += 1) {
        expect(derived.ablations[j]!.id, context).toBe(expected.ablations[j]!.id);
        expect(derived.ablations[j]!.removedSignal, context).toBe(expected.ablations[j]!.removedSignal);
        expect(derived.ablations[j]!.beforeVerdict, context).toBe(expected.ablations[j]!.beforeVerdict);
        expect(derived.ablations[j]!.afterVerdict, context).toBe(expected.ablations[j]!.afterVerdict);
        expect(derived.ablations[j]!.changed, context).toBe(expected.ablations[j]!.changed);
      }
    }
  });
});

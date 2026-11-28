/**
 * R257 — product / evaluation agreement, pinned field by field.
 *
 * `eval/manifests/context-pollution.json` is derived by the independent Python reader from the fixture's bytes. This
 * test derives the same reading with the product's own `contextPollution` over those same bytes and compares every
 * field. If the product and the evaluation ever disagree about a share, a format, a firing rung, a verdict, a kept
 * id or an ablation, exactly one of the two readers fails and the build stops.
 *
 * All fields are integers, strings or arrays of them, so there is no float comparison here.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { contextPollution, type ContextPollutionInput } from '../context-pollution.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/context-pollution.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: ContextPollutionInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/context-pollution.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: {
    id: string;
    expected: {
      id: string;
      verdict: string;
      reason: string;
      decidingSignal: string;
      format: string;
      totalTokens: number;
      logTokens: number;
      feedbackTokens: number;
      logShareMilli: number;
      feedbackShareMilli: number;
      overBudgetByTokens: number;
      itemCount: number;
      logShareFloorMilli: number;
      tokenThreshold: number;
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

describe('R257 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict and reason is exercised by the fixture', () => {
    const verdicts = new Set(manifest.cases.map((entry) => entry.expected.verdict));
    const reasons = new Set(manifest.cases.map((entry) => entry.expected.reason));
    expect([...verdicts].sort()).toEqual(['admit', 'memoryless', 'trim']);
    expect([...reasons].sort()).toEqual([
      'clean-context',
      'feedback-dominant',
      'log-present',
      'no-items',
      'over-budget',
      'siLo-log-dominant',
    ]);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: ContextPollutionInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);

      const derived = contextPollution(source.input);
      const expected = pin?.expected;
      expect(derived).toEqual(expected);
    }
  });

  it('the manifest agrees with the product on the registered constants', () => {
    for (const pin of manifest.cases) {
      expect(pin.expected.logShareFloorMilli).toBe(500);
      expect(pin.expected.tokenThreshold).toBe(600);
    }
  });
});

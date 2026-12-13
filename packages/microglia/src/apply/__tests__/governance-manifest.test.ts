/**
 * R271 — product / independent-reader agreement, pinned field by field.
 *
 * `eval/manifests/governance.json` is derived from the fixture's bytes by the independent Python reader
 * `eval/tools/governance.py`, which shares no code with the product. This test derives the same reading
 * with the product's own `governanceGate` over those same bytes and compares every field. A disagreement
 * about a state, a status, a verdict, a flag, a permille rate, a millionth score or an ablation fails
 * exactly one side and stops the build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  governanceGate,
  type GovernanceInput,
} from '../governance-gate.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(readFileSync(`${ROOT}eval/fixtures/governance.json`, 'utf8')) as {
  schema: string;
  cases: { id: string; input: GovernanceInput; note?: string }[];
};
const manifest = JSON.parse(readFileSync(`${ROOT}eval/manifests/governance.json`, 'utf8')) as {
  schema: string;
  fixtureSchema: string;
  cases: { id: string; expected: Record<string, unknown> }[];
};

describe('R271 product-reader agreement', () => {
  it('the manifest describes the same fixture', () => {
    expect(manifest.schema).toBe('microglia/governance@1');
    expect(manifest.fixtureSchema).toBe(fixture.schema);
    expect(manifest.cases).toHaveLength(fixture.cases.length);
  });

  it('every verdict, reason and status is exercised by the fixture', () => {
    expect([...new Set(manifest.cases.map((e) => e.expected.verdict))].sort()).toEqual([
      'admit', 'quarantine', 'unresolved',
    ]);
    expect([...new Set(manifest.cases.map((e) => e.expected.reason))].sort()).toEqual([
      'clean', 'denied', 'unresolved',
    ]);
    const statuses = new Set<string>();
    for (const entry of manifest.cases) {
      for (const st of entry.expected.statuses as { status: string }[]) statuses.add(st.status);
    }
    expect([...statuses].sort()).toEqual(['denied', 'granted', 'unresolved']);
  });

  it('the product matches the manifest field by field, case by case', () => {
    for (let index = 0; index < fixture.cases.length; index += 1) {
      const source = fixture.cases[index] as { id: string; input: GovernanceInput };
      const pin = manifest.cases[index];
      expect(pin).toBeDefined();
      expect(pin?.id).toBe(source.id);
      expect(governanceGate(source.input)).toEqual(pin?.expected);
    }
  });
});

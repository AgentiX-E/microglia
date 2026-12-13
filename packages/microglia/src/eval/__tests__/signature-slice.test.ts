/**
 * The signature gate's ablation, pinned.
 *
 * R297 wired the gate and could not price it: on the recorded folds every rule was learned under the
 * schema its case asks about, so the gate never had anything to withhold. This artefact is the slice
 * where it does, and these assertions are the reading: with the gate off, 95% of what a scope-less query
 * receives was learned on another schema; with it on, none of it is, and every same-schema query keeps
 * its rule.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../../../..', import.meta.url);
const report = JSON.parse(
  readFileSync(new URL('eval/results/r298-signature-slice.json', ROOT), 'utf8'),
) as {
  schema: string;
  population: { schemas: number; rules: number; queries_per_arm: number };
  arms: Record<
    'off' | 'on',
    {
      same_schema: { queries: number; hits: number; retention: number };
      cross_schema: { queries: number; injected: number; leaked: number; empty: number; leakage: number; abstention: number };
    }
  >;
  cost: { model_calls: number; cny: number };
};

describe('the signature slice, as published', () => {
  it('is the population the numbers were read over', () => {
    expect(report.schema).toBe('microglia/r298/signature-slice/1');
    expect(report.population).toMatchObject({ schemas: 20, rules: 120, queries_per_arm: 120 });
    expect(report.cost).toEqual({ model_calls: 0, cny: 0 });
  });

  it('leaks almost every injection when the gate is off, which is the error it names', () => {
    expect(report.arms.off.cross_schema.leakage).toBeCloseTo(0.95, 2);
    expect(report.arms.off.cross_schema.leaked).toBeGreaterThan(300);
    // And nothing was withheld, because there was nothing to withhold with.
    expect(report.arms.off.cross_schema.abstention).toBe(0);
  });

  it('leaks nothing when it is on, and abstains rather than guessing', () => {
    expect(report.arms.on.cross_schema.leakage).toBe(0);
    expect(report.arms.on.cross_schema.injected).toBe(0);
    expect(report.arms.on.cross_schema.abstention).toBe(1);
  });

  it('costs nothing on the queries that do declare their scope', () => {
    expect(report.arms.off.same_schema.retention).toBe(1);
    expect(report.arms.on.same_schema.retention).toBe(1);
    expect(report.arms.on.same_schema.hits).toBe(report.arms.on.same_schema.queries);
  });
});

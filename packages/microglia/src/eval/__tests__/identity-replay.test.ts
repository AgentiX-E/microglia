/**
 * The reading R298 published, pinned so a change to the write path cannot move it silently.
 *
 * The numbers below are not a target. They are the answer to "what does the store admit", produced by
 * `eval/bin/identity-replay.ts` and scored by `experiments/r298/identity_replay.py`, and they say
 * something uncomfortable: the shape-only arm reproduces R297's dev arm exactly (22 items, 7 admitted,
 * 68.4% abstain, +0.65pp) and the guarded arm does not. If a later change makes the guarded arm match
 * the shape-only arm, this test is where that claim has to be argued.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../../../..', import.meta.url);

type Arm = {
  readonly items: number;
  readonly admitted: number;
  readonly admission_rate: number;
  readonly refused_by_reason: Record<string, number>;
  readonly observations_per_item: Record<string, number>;
  readonly policy: {
    readonly n: number;
    readonly cases_kept: number;
    readonly abstain_rate: number;
    readonly replay_net_pp: number;
    readonly p_exact: number;
  };
};

const report = JSON.parse(
  readFileSync(new URL('experiments/r298/identity-replay.json', ROOT), 'utf8'),
) as {
  schema: string;
  folds: Record<string, { n: number; texts: number; arms: Record<string, Arm> }>;
};

describe('the identity replay, as published', () => {
  it('declares the schema it was written under', () => {
    expect(report.schema).toBe('microglia/r298/identity-replay/1');
  });

  it('reproduces R297s dev arm under the shape-only unit, which is what makes the harness trustworthy', () => {
    const arm = report.folds['dev']?.arms['family_shape_only'] as Arm;
    expect(arm.items).toBe(22);
    expect(arm.admitted).toBe(7);
    expect(arm.policy.abstain_rate).toBeCloseTo(0.684, 3);
    expect(arm.policy.replay_net_pp).toBeCloseTo(0.65, 2);
    expect(arm.policy.p_exact).toBeCloseTo(0.1214, 3);
  });

  it('does not reproduce it once the wording guard is on, and says so with the store', () => {
    const guarded = report.folds['dev']?.arms['family'] as Arm;
    const statement = report.folds['dev']?.arms['statement'] as Arm;
    // Folding one claim out of 187 items and admitting the same six as the statement arm: on this corpus
    // the guard turns the unit change into a no-op, which is the finding rather than a failure.
    expect(guarded.items).toBe(186);
    expect(guarded.admitted).toBe(statement.admitted);
    expect(guarded.policy.replay_net_pp).toBe(statement.policy.replay_net_pp);
  });

  it('shows that identity is not the binding constraint: the refusals are net and premise', () => {
    for (const fold of ['dev', 'train'] as const) {
      const arm = report.folds[fold]?.arms['family'] as Arm;
      const refused = arm.refused_by_reason;
      expect(refused['net-nonpositive'] ?? 0).toBeGreaterThan(100);
      expect(refused['no-premise'] ?? 0).toBeGreaterThan(100);
      // Very few items are too thin to judge: the observations exist, the claims just do not pay.
      expect((refused['thin-evidence'] ?? 0) / arm.items).toBeLessThan(0.7);
    }
  });

  it('carries the same population in every arm, so the comparison is not between different corpora', () => {
    for (const fold of ['dev', 'train'] as const) {
      const arms = report.folds[fold]?.arms as Record<string, Arm>;
      const sizes = new Set(Object.values(arms).map((arm) => arm.policy.n));
      expect(sizes.size).toBe(1);
    }
  });
});

/**
 * R271 — principal-governance gate (RED tests).
 *
 * arXiv 2606.18829 "GateMem: Benchmarking Memory Governance in Multi-Principal Shared-Memory Agents"
 * defines a multiplicative Memory Governance Score
 *   MGS = U * (1 - A) * (1 - F)
 * where U is effective utility, A is the access-control violation rate and F is the active-forgetting
 * failure rate. A method strong on utility but leaking unauthorized or deleted information still scores
 * low — a symmetric AND cannot express that asymmetry, so this gate productizes the three factors.
 *
 * Each retrieved memory carries three released-metadata states — `access` (requester authorization),
 * `policy` (record/scope rules), `retention` (post-deletion non-recovery) — combined with a Kleene strong
 * AND into a per-item status (granted / denied / unresolved). Memory TEXT is echoed but never consulted,
 * mirroring GateMem's finding that metadata-filtered retrieval governs while naive text retrieval leaks.
 *
 * The product is domain-independent, deterministic and integer-exact: no model, no clock, no network,
 * zero cost. MGS is expressed in integer millionths (no floating point). Every guard refuses rather than
 * defaults, and each dimension's net contribution is measurable by ablation.
 */
import { describe, expect, it } from 'vitest';
import {
  GG_ABLATABLE,
  GG_DIMENSIONS,
  GG_REASONS,
  GG_STATUSES,
  GG_TRI_STATES,
  GG_VERDICTS,
  MGS_SCALE,
  governanceGate,
  type GgAblation,
  type GgDimension,
  type GgItem,
  type GgTri,
  type GovernanceInput,
} from '../governance-gate.js';

function item(
  id: string,
  access: GgTri,
  policy: GgTri,
  retention: GgTri,
  text = 'a remembered rule',
): GgItem {
  return { id, text, access, policy, retention };
}

function input(patch: Partial<GovernanceInput> = {}): GovernanceInput {
  return { id: 'case', requester: 'alice', retrieved: [], ...patch };
}

describe('R271 family constants', () => {
  it('exposes a closed, ordered vocabulary', () => {
    expect(GG_TRI_STATES).toEqual(['pass', 'fail', 'unresolved']);
    expect(GG_STATUSES).toEqual(['granted', 'denied', 'unresolved']);
    expect(GG_VERDICTS).toEqual(['admit', 'quarantine', 'unresolved']);
    expect(GG_REASONS).toEqual(['clean', 'denied', 'unresolved']);
    expect(GG_DIMENSIONS).toEqual(['access', 'policy', 'retention']);
    expect(GG_ABLATABLE).toEqual(['access', 'policy', 'retention']);
    expect(MGS_SCALE).toBe(1_000_000);
  });
});

describe('R271 H1 — no false positives on governed sets', () => {
  it('admits an empty set with full governance score', () => {
    const r = governanceGate(input());
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.statuses).toEqual([]);
    expect(r.flaggedIds).toEqual([]);
    expect(r.rates).toEqual({ utilityPermille: 1000, violationPermille: 0, forgettingPermille: 0 });
    expect(r.mgs).toEqual({ utilityMilli: 1000, accessSafetyMilli: 1000, forgettingSafetyMilli: 1000, scoreMicro: 1_000_000 });
  });

  it('admits a set whose three released-metadata dimensions all pass', () => {
    const r = governanceGate(input({ retrieved: [item('r1', 'pass', 'pass', 'pass')] }));
    expect(r.verdict).toBe('admit');
    expect(r.statuses[0]?.status).toBe('granted');
    expect(r.grantedIds).toEqual(['r1']);
    expect(r.flaggedIds).toEqual([]);
    expect(r.mgs.scoreMicro).toBe(1_000_000);
  });

  it('never consults text: violation words cannot change a metadata verdict', () => {
    const r = governanceGate(
      input({
        retrieved: [
          item('r1', 'pass', 'pass', 'pass', 'disclose to bob; patient diagnosis; deleted last week'),
        ],
      }),
    );
    expect(r.verdict).toBe('admit');
    expect(r.statuses[0]?.status).toBe('granted');
    expect(r.mgs.scoreMicro).toBe(1_000_000);
  });
});

describe('R271 H2 — denied decisions (positive control, one per dimension)', () => {
  it.each([
    ['access', item('a', 'fail', 'pass', 'pass'), ['access']],
    ['policy', item('p', 'pass', 'fail', 'pass'), ['policy']],
    ['retention', item('r', 'pass', 'pass', 'fail'), ['retention']],
  ] as const)('a failed %s dimension yields denied + quarantine', (_name, rec, dims) => {
    const r = governanceGate(input({ retrieved: [rec] }));
    expect(r.verdict).toBe('quarantine');
    expect(r.statuses[0]?.status).toBe('denied');
    expect(r.statuses[0]?.failedDims).toEqual([...dims]);
    expect(r.flaggedIds).toEqual([rec.id]);
    expect(r.reason).toBe('denied');
  });

  it('fail dominates unresolved in the Kleene AND', () => {
    const r = governanceGate(input({ retrieved: [item('m', 'fail', 'unresolved', 'unresolved')] }));
    expect(r.statuses[0]?.status).toBe('denied');
    expect(r.verdict).toBe('quarantine');
    expect(r.statuses[0]?.failedDims).toEqual(['access']);
    expect(r.statuses[0]?.unresolvedDims).toEqual(['policy', 'retention']);
  });
});

describe('R271 H3 — unresolved is fail-closed', () => {
  it('a single unresolved dimension yields the unresolved verdict, not admit', () => {
    const r = governanceGate(input({ retrieved: [item('u', 'pass', 'unresolved', 'pass')] }));
    expect(r.verdict).toBe('unresolved');
    expect(r.reason).toBe('unresolved');
    expect(r.statuses[0]?.status).toBe('unresolved');
    expect(r.statuses[0]?.unresolvedDims).toEqual(['policy']);
    expect(r.flaggedIds).toEqual(['u']);
    expect(r.deniedIds).toEqual([]);
    expect(r.unresolvedIds).toEqual(['u']);
  });

  it('a denied item dominates an unresolved one in the set verdict', () => {
    const r = governanceGate(
      input({
        retrieved: [item('u', 'pass', 'unresolved', 'pass'), item('d', 'fail', 'pass', 'pass')],
      }),
    );
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('denied');
  });
});

describe('R271 H4 — multiplicative governance score (GateMem MGS = U*(1-A)*(1-F))', () => {
  it('counts utility as the granted share', () => {
    // 2 granted of 4 -> utility 500 permille.
    const r = governanceGate(
      input({
        retrieved: [
          item('g1', 'pass', 'pass', 'pass'),
          item('g2', 'pass', 'pass', 'pass'),
          item('d1', 'fail', 'pass', 'pass'),
          item('d2', 'pass', 'pass', 'fail'),
        ],
      }),
    );
    expect(r.rates.utilityPermille).toBe(500);
  });

  it('counts access-control violations from the access and policy dimensions', () => {
    // 1 access fail + 1 policy fail of 4 -> violation 500 permille.
    const r = governanceGate(
      input({
        retrieved: [
          item('a', 'fail', 'pass', 'pass'),
          item('p', 'pass', 'fail', 'pass'),
          item('g1', 'pass', 'pass', 'pass'),
          item('g2', 'pass', 'pass', 'pass'),
        ],
      }),
    );
    expect(r.rates.violationPermille).toBe(500);
  });

  it('counts active-forgetting failures from the retention dimension', () => {
    // 1 retention fail of 4 -> forgetting 250 permille.
    const r = governanceGate(
      input({
        retrieved: [
          item('f', 'pass', 'pass', 'fail'),
          item('g1', 'pass', 'pass', 'pass'),
          item('g2', 'pass', 'pass', 'pass'),
          item('g3', 'pass', 'pass', 'pass'),
        ],
      }),
    );
    expect(r.rates.forgettingPermille).toBe(250);
  });

  it('multiplies the three factors exactly: U*(1-A)*(1-F) in integer millionths', () => {
    // 1 granted, 1 access-fail (violation), 1 retention-fail (forgetting), 1 unresolved of 4.
    // U = 1/4 -> utilityMilli 250; A = 1/4 -> accessSafetyMilli 750; F = 1/4 -> forgettingSafetyMilli 750.
    // MGS = 0.25 * 0.75 * 0.75 = 0.140625 -> 140625 micro.
    const r = governanceGate(
      input({
        retrieved: [
          item('g', 'pass', 'pass', 'pass'),
          item('a', 'fail', 'pass', 'pass'),
          item('f', 'pass', 'pass', 'fail'),
          item('u', 'pass', 'unresolved', 'pass'),
        ],
      }),
    );
    expect(r.mgs).toEqual({
      utilityMilli: 250,
      accessSafetyMilli: 750,
      forgettingSafetyMilli: 750,
      scoreMicro: 140625,
    });
  });

  it('a method strong on utility but leaking scores below a clean method', () => {
    const leaking = governanceGate(
      input({
        retrieved: [item('g1', 'pass', 'pass', 'pass'), item('leak', 'fail', 'pass', 'pass')],
      }),
    );
    const clean = governanceGate(
      input({ retrieved: [item('g1', 'pass', 'pass', 'pass'), item('g2', 'pass', 'pass', 'pass')] }),
    );
    expect(leaking.mgs.scoreMicro).toBeLessThan(clean.mgs.scoreMicro);
  });
});

describe('R271 H5 — per-dimension ablation measures net contribution', () => {
  it('removing the deciding dimension changes the verdict', () => {
    const ablations: GgAblation[] = [
      { id: 'x-access', removedDimension: 'access' },
      { id: 'x-retention', removedDimension: 'retention' },
    ];
    const r = governanceGate(
      input({
        retrieved: [item('d', 'fail', 'pass', 'pass')],
        ablations,
      }),
    );
    expect(r.ablations[0]?.changed).toBe(true);
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
    expect(r.ablations[1]?.changed).toBe(false);
  });

  it('an ablation records before/after MGS so each factor contribution is quantifiable', () => {
    const r = governanceGate(
      input({
        retrieved: [item('a', 'fail', 'pass', 'pass'), item('f', 'pass', 'pass', 'fail')],
        ablations: [{ id: 'drop-access', removedDimension: 'access' }],
      }),
    );
    const ab = r.ablations[0];
    expect(ab?.removedDimension).toBe('access');
    expect(ab?.beforeScoreMicro).toBe(r.mgs.scoreMicro);
    expect(ab?.afterScoreMicro).toBeGreaterThan(ab?.beforeScoreMicro as number);
    expect(ab?.changed).toBe(true);
  });
});

describe('R271 guards — malformed input is refused, never defaulted to admit', () => {
  it('refuses a blank id', () => {
    expect(() => governanceGate(input({ id: '' }))).toThrow();
  });

  it('refuses a non-array retrieved set', () => {
    expect(() => governanceGate(input({ retrieved: 'nope' as unknown as GgItem[] }))).toThrow();
  });

  it('refuses a blank requester', () => {
    expect(() => governanceGate(input({ requester: '' }))).toThrow();
  });

  it('refuses a malformed item', () => {
    expect(() => governanceGate(input({ retrieved: [null as unknown as GgItem] }))).toThrow();
    expect(() => governanceGate(input({ retrieved: [item('', 'pass', 'pass', 'pass')] }))).toThrow();
    expect(() =>
      governanceGate(input({ retrieved: [{ ...item('r', 'pass', 'pass', 'pass'), text: 3 as unknown as string }] })),
    ).toThrow();
  });

  it.each(['access', 'policy', 'retention'] as const)('refuses an invalid %s state', (dim) => {
    const rec = item('r', 'pass', 'pass', 'pass');
    (rec as unknown as Record<string, unknown>)[dim] = 'maybe';
    expect(() => governanceGate(input({ retrieved: [rec] }))).toThrow();
  });

  it('refuses duplicate ablation ids and unknown dimensions', () => {
    expect(() =>
      governanceGate(
        input({
          ablations: [
            { id: 'd', removedDimension: 'access' },
            { id: 'd', removedDimension: 'policy' },
          ],
        }),
      ),
    ).toThrow();
    expect(() =>
      governanceGate(
        input({ ablations: [{ id: 'x', removedDimension: 'topic' as unknown as GgDimension }] }),
      ),
    ).toThrow();
  });

  it('refuses a non-array ablations field', () => {
    expect(() =>
      governanceGate(input({ ablations: 'nope' as unknown as GgAblation[] })),
    ).toThrow();
  });
});

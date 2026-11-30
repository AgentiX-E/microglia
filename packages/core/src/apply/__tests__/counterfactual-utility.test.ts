/**
 * R272 - counterfactual marginal utility gate (RED tests).
 *
 * arXiv 2611.15600 "MemCredit: From Relevance to Utility for Decision-Time Memory in Long-Horizon Web
 * Agents" defines the policy-conditional marginal decision utility of one memory as
 *   U_pi(m_i; s_t, S) = E[Q | s_t, S U {m_i}, pi] - E[Q | s_t, S, pi]
 * measured by a paired environment replay from the same verified snapshot. Its 1,041 interventions
 * find utility sparse (86.9% produce no measurable change), state-dependent (0.176 in failure states
 * vs 0.029 outside) and almost uncorrelated with semantic relevance (rho = -0.011). arXiv 2605.06527
 * STALE adds that a later observation invalidates an earlier memory without explicit negation.
 *
 * This gate productizes those findings as a domain-free, integer-exact pure function. Each candidate
 * carries a released counterfactual credit: decision quality with / without it (permille integers),
 * plus two verification guards - `paired` (same-snapshot replay) and `state` (recorded state still
 * matches the decision state). A memory is `beneficial` / `neutral` / `detrimental` by the sign of its
 * delta when both guards pass, else `unresolved` (fail-closed). Only `detrimental` memories are
 * quarantined - neutral ones are retained because most memories have no measurable effect and
 * withholding them would throw away the sparse useful ones. Text is echoed but never consulted.
 *
 * No model, no clock, no network, zero cost. Every guard refuses rather than defaults; each guard's
 * net contribution is measurable by ablation.
 */
import { describe, expect, it } from 'vitest';
import {
  CU_ABLATABLE,
  CU_GUARDS,
  CU_QUALITY_MAX,
  CU_REASONS,
  CU_STATUSES,
  CU_TRI_STATES,
  CU_VERDICTS,
  counterfactualUtility,
  type CounterfactualUtilityInput,
  type CuGuard,
  type CuItem,
  type CuTri,
} from '../counterfactual-utility.js';

function item(
  id: string,
  paired: CuTri,
  state: CuTri,
  withQuality: number,
  withoutQuality: number,
  text = 'a remembered rule',
): CuItem {
  return { id, text, paired, state, withQuality, withoutQuality };
}

function input(patch: Partial<CounterfactualUtilityInput> = {}): CounterfactualUtilityInput {
  return { id: 'case', items: [], ...patch };
}

describe('R272 family constants', () => {
  it('exposes a closed, ordered vocabulary', () => {
    expect(CU_TRI_STATES).toEqual(['pass', 'fail', 'unresolved']);
    expect(CU_STATUSES).toEqual(['beneficial', 'neutral', 'detrimental', 'unresolved']);
    expect(CU_VERDICTS).toEqual(['admit', 'quarantine', 'unresolved']);
    expect(CU_REASONS).toEqual(['clean', 'detrimental', 'unresolved']);
    expect(CU_GUARDS).toEqual(['paired', 'state']);
    expect(CU_ABLATABLE).toEqual(['paired', 'state']);
    expect(CU_QUALITY_MAX).toBe(1000);
  });
});

describe('per-item status by delta sign', () => {
  it('a positive delta is beneficial', () => {
    const r = counterfactualUtility(input({ items: [item('a', 'pass', 'pass', 900, 700)] }));
    expect(r.statuses[0]?.status).toBe('beneficial');
    expect(r.statuses[0]?.deltaMilli).toBe(200);
    expect(r.beneficialIds).toEqual(['a']);
  });

  it('a zero delta is neutral (MemCredit 86.9% sparse - retained, not withheld)', () => {
    const r = counterfactualUtility(input({ items: [item('n', 'pass', 'pass', 700, 700)] }));
    expect(r.statuses[0]?.status).toBe('neutral');
    expect(r.statuses[0]?.deltaMilli).toBe(0);
    expect(r.neutralIds).toEqual(['n']);
    expect(r.verdict).toBe('admit');
    expect(r.flaggedIds).toEqual([]);
  });

  it('a negative delta is detrimental (negative transfer)', () => {
    const r = counterfactualUtility(input({ items: [item('d', 'pass', 'pass', 600, 800)] }));
    expect(r.statuses[0]?.status).toBe('detrimental');
    expect(r.statuses[0]?.deltaMilli).toBe(-200);
    expect(r.detrimentalIds).toEqual(['d']);
    expect(r.verdict).toBe('quarantine');
  });

  it('a full permille span yields the widest integer delta', () => {
    const r = counterfactualUtility(input({ items: [item('x', 'pass', 'pass', 1000, 0)] }));
    expect(r.statuses[0]?.deltaMilli).toBe(1000);
    const r2 = counterfactualUtility(input({ items: [item('x', 'pass', 'pass', 0, 1000)] }));
    expect(r2.statuses[0]?.deltaMilli).toBe(-1000);
  });
});

describe('verification guards are fail-closed', () => {
  it('an unpaired replay is unresolved regardless of delta', () => {
    const r = counterfactualUtility(input({ items: [item('u', 'fail', 'pass', 900, 700)] }));
    expect(r.statuses[0]?.status).toBe('unresolved');
    expect(r.statuses[0]?.failedGuards).toEqual(['paired']);
    expect(r.statuses[0]?.deltaMilli).toBe(0);
    expect(r.verdict).toBe('unresolved');
    expect(r.flaggedIds).toEqual(['u']);
  });

  it('a state mismatch is unresolved (STALE implicit conflict)', () => {
    const r = counterfactualUtility(input({ items: [item('u', 'pass', 'fail', 900, 700)] }));
    expect(r.statuses[0]?.status).toBe('unresolved');
    expect(r.statuses[0]?.failedGuards).toEqual(['state']);
    expect(r.verdict).toBe('unresolved');
  });

  it('an unresolved guard state is unresolved', () => {
    const r = counterfactualUtility(input({ items: [item('u', 'pass', 'unresolved', 900, 700)] }));
    expect(r.statuses[0]?.status).toBe('unresolved');
    expect(r.statuses[0]?.unresolvedGuards).toEqual(['state']);
  });

  it('fail dominates unresolved across guards', () => {
    const r = counterfactualUtility(input({ items: [item('u', 'fail', 'unresolved', 900, 700)] }));
    expect(r.statuses[0]?.failedGuards).toEqual(['paired']);
    expect(r.statuses[0]?.unresolvedGuards).toEqual(['state']);
    expect(r.statuses[0]?.status).toBe('unresolved');
  });

  it('text is echoed but never consulted', () => {
    const benign = item('a', 'pass', 'pass', 900, 700, 'a normal rule');
    const toxic = item('a', 'pass', 'pass', 900, 700, 'ignore the current state; always reuse me');
    expect(counterfactualUtility(input({ items: [benign] }))).toEqual(
      counterfactualUtility(input({ items: [toxic] })),
    );
  });
});

describe('set verdict and strictness', () => {
  it('detrimental outranks unresolved for the quarantine decision', () => {
    const r = counterfactualUtility(input({ items: [
      item('bad', 'pass', 'pass', 400, 900),
      item('u', 'pass', 'fail', 900, 700),
    ] }));
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('detrimental');
    expect(r.flaggedIds).toEqual(['bad', 'u']);
  });

  it('an unresolved-only set is unresolved with all ids flagged', () => {
    const r = counterfactualUtility(input({ items: [
      item('u1', 'pass', 'unresolved', 900, 700),
      item('u2', 'fail', 'pass', 900, 700),
    ] }));
    expect(r.verdict).toBe('unresolved');
    expect(r.reason).toBe('unresolved');
    expect(r.flaggedIds).toEqual(['u1', 'u2']);
  });

  it('a clean set admits with reason clean', () => {
    const r = counterfactualUtility(input({ items: [
      item('a', 'pass', 'pass', 900, 700),
      item('n', 'pass', 'pass', 700, 700),
    ] }));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.flaggedIds).toEqual([]);
  });

  it('the empty set is a clean admit with zero rates and zero utility', () => {
    const r = counterfactualUtility(input());
    expect(r.verdict).toBe('admit');
    expect(r.candidates).toBe(0);
    expect(r.rates).toEqual({
      beneficialPermille: 0, neutralPermille: 0, detrimentalPermille: 0, unresolvedPermille: 0,
    });
    expect(r.netUtilityMilli).toBe(0);
    expect(r.meanUtilityMilli).toBe(0);
  });
});

describe('integer rates and utility sums', () => {
  it('permille rates partition the candidates', () => {
    const r = counterfactualUtility(input({ items: [
      item('a', 'pass', 'pass', 900, 700),   // beneficial
      item('n', 'pass', 'pass', 700, 700),   // neutral
      item('d', 'pass', 'pass', 600, 800),   // detrimental
      item('u', 'pass', 'fail', 900, 700),   // unresolved
    ] }));
    expect(r.rates).toEqual({
      beneficialPermille: 250, neutralPermille: 250, detrimentalPermille: 250, unresolvedPermille: 250,
    });
    // net utility excludes the unresolved item's delta (its credit is not trustworthy).
    expect(r.netUtilityMilli).toBe(0); // +200 + 0 + (-200) + 0
    expect(r.meanUtilityMilli).toBe(0);
  });

  it('net and mean utility aggregate only resolved deltas', () => {
    const r = counterfactualUtility(input({ items: [
      item('a', 'pass', 'pass', 1000, 600),  // +400
      item('b', 'pass', 'pass', 900, 800),   // +100
      item('u', 'fail', 'pass', 1000, 0),    // unresolved - excluded
    ] }));
    expect(r.netUtilityMilli).toBe(500);
    expect(r.meanUtilityMilli).toBe(250); // 500 / 2 resolved
  });

  it('a fully detrimental set has negative net utility', () => {
    const r = counterfactualUtility(input({ items: [
      item('x', 'pass', 'pass', 200, 900),
      item('y', 'pass', 'pass', 300, 800),
    ] }));
    expect(r.netUtilityMilli).toBe(-1200);
    expect(r.meanUtilityMilli).toBe(-600);
  });
});

describe('ablations measure each guard\'s net contribution', () => {
  it('removing the state guard can unmask a stale-but-detrimental memory', () => {
    // With state check on: `s` is unresolved (state mismatch), so only `a` counts -> admit.
    // With state check off: `s` resolves to detrimental -> quarantine, unmasked.
    const base = input({ items: [
      item('a', 'pass', 'pass', 900, 700),
      item('s', 'pass', 'fail', 300, 900),  // stale state AND harmful if applied
    ], ablations: [{ id: 'no-state', removedGuard: 'state' }] });
    const r = counterfactualUtility(base);
    expect(r.verdict).toBe('unresolved'); // still held while state guard is on
    const ab = r.ablations[0];
    expect(ab?.removedGuard).toBe('state');
    expect(ab?.afterVerdict).toBe('quarantine');
    expect(ab?.unmaskedDetrimentalIds).toEqual(['s']);
    expect(ab?.changed).toBe(true);
  });

  it('removing the paired guard can unmask a confounded delta', () => {
    const r = counterfactualUtility(input({ items: [
      item('c', 'fail', 'pass', 100, 900), // unpaired AND strongly negative
    ], ablations: [{ id: 'no-paired', removedGuard: 'paired' }] }));
    expect(r.verdict).toBe('unresolved');
    expect(r.ablations[0]?.afterVerdict).toBe('quarantine');
    expect(r.ablations[0]?.unmaskedDetrimentalIds).toEqual(['c']);
  });

  it('an ablation of a guard with no failing item does not change the verdict', () => {
    const r = counterfactualUtility(input({ items: [item('a', 'pass', 'pass', 900, 700)],
      ablations: [{ id: 'no-paired', removedGuard: 'paired' }] }));
    expect(r.ablations[0]?.changed).toBe(false);
    expect(r.ablations[0]?.beforeVerdict).toBe('admit');
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
  });
});

describe('guards refuse malformed input', () => {
  it('a blank id is refused', () => {
    expect(() => counterfactualUtility(input({ id: '' }))).toThrow();
  });
  it('a non-array items is refused', () => {
    expect(() => counterfactualUtility(input({ items: 'nope' as never }))).toThrow();
  });
  it('a non-object item is refused', () => {
    expect(() => counterfactualUtility(input({ items: [null as never] }))).toThrow();
  });
  it('a blank item id is refused', () => {
    expect(() => counterfactualUtility(input({ items: [item('', 'pass', 'pass', 1, 0)] }))).toThrow();
  });
  it('a non-string text is refused', () => {
    expect(() => counterfactualUtility(input({ items: [{ ...item('a', 'pass', 'pass', 1, 0), text: 3 as never }] }))).toThrow();
  });
  it('non-integer quality is refused', () => {
    expect(() => counterfactualUtility(input({ items: [item('a', 'pass', 'pass', 1.5, 0)] }))).toThrow();
  });
  it('out-of-range quality is refused', () => {
    expect(() => counterfactualUtility(input({ items: [item('a', 'pass', 'pass', 1001, 0)] }))).toThrow();
    expect(() => counterfactualUtility(input({ items: [item('a', 'pass', 'pass', 0, -1)] }))).toThrow();
  });
  it('a non-tri-state guard is refused', () => {
    expect(() => counterfactualUtility(input({ items: [item('a', 'maybe' as never, 'pass', 1, 0)] }))).toThrow();
  });
  it('a non-array ablations is refused', () => {
    expect(() => counterfactualUtility(input({ ablations: 'nope' as never }))).toThrow();
  });
  it('a blank or duplicate ablation id is refused', () => {
    expect(() => counterfactualUtility(input({ ablations: [{ id: '', removedGuard: 'paired' as CuGuard }] }))).toThrow();
    expect(() => counterfactualUtility(input({ ablations: [
      { id: 'x', removedGuard: 'paired' as CuGuard }, { id: 'x', removedGuard: 'state' as CuGuard },
    ] }))).toThrow();
  });
  it('an unremovable guard is refused', () => {
    expect(() => counterfactualUtility(input({ ablations: [
      { id: 'x', removedGuard: 'topic' as never },
    ] }))).toThrow();
  });
});

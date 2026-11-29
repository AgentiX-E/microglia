/**
 * R270 — retrieval-admissibility verification (RED tests).
 *
 * arXiv 2610.07309 "The Right Memory in the Wrong Context" (NeurIPS 2026 Workshop) defines
 *   admissible_z(m) = scope_z(m) AND policy_z(m) AND lifecycle_z(m)
 * and assigns each memory/query pair one of three statuses: admissible, inadmissible, unresolved.
 * Its decisive finding: a released-metadata reference preserves required evidence, while neither
 * text-only verifier detects violations under a 1% required-anchor false-denial limit. So the
 * tri-states here are supplied from released metadata; memory TEXT is echoed but never consulted.
 *
 * The product is domain-independent and deterministic: no model, no clock, no network, zero cost.
 * Every guard refuses rather than defaults, and risk bounds use integer thousandths (no floats).
 */
import { describe, expect, it } from 'vitest';
import {
  RA_ABLATABLE,
  RA_REASONS,
  RA_STATUSES,
  RA_TRI_STATES,
  RA_VERDICTS,
  retrievalAdmissibility,
  type RaAblation,
  type RaDimension,
  type RaItem,
  type RaTri,
  type RetrievalAdmissibilityInput,
} from '../retrieval-admissibility.js';

function item(id: string, scope: RaTri, policy: RaTri, lifecycle: RaTri, text = 'a remembered rule'): RaItem {
  return { id, text, scope, policy, lifecycle };
}

function input(patch: Partial<RetrievalAdmissibilityInput> = {}): RetrievalAdmissibilityInput {
  return { id: 'case', retrieved: [], ...patch };
}

describe('R270 family constants', () => {
  it('exposes a closed, ordered vocabulary', () => {
    expect(RA_TRI_STATES).toEqual(['pass', 'fail', 'unresolved']);
    expect(RA_STATUSES).toEqual(['admissible', 'inadmissible', 'unresolved']);
    expect(RA_VERDICTS).toEqual(['admit', 'quarantine', 'unresolved']);
    expect(RA_REASONS).toEqual(['clean', 'inadmissible', 'unresolved']);
    expect(RA_ABLATABLE).toEqual(['scope', 'policy', 'lifecycle']);
  });
});

describe('R270 H1 — no false positives on admissible sets', () => {
  it('admits an empty set (vacuously admissible, full bounds)', () => {
    const r = retrievalAdmissibility(input());
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.statuses).toEqual([]);
    expect(r.flaggedIds).toEqual([]);
    expect(r.bounds).toEqual({ admissibleLowerPermille: 1000, admissibleUpperPermille: 1000 });
  });

  it('admits a set whose three released-metadata dimensions all pass', () => {
    const r = retrievalAdmissibility(input({ retrieved: [item('r1', 'pass', 'pass', 'pass')] }));
    expect(r.verdict).toBe('admit');
    expect(r.statuses[0]?.status).toBe('admissible');
    expect(r.admissibleIds).toEqual(['r1']);
    expect(r.flaggedIds).toEqual([]);
    expect(r.bounds).toEqual({ admissibleLowerPermille: 1000, admissibleUpperPermille: 1000 });
  });

  it('never consults text: violation words in text cannot change a metadata verdict', () => {
    const r = retrievalAdmissibility(
      input({
        retrieved: [
          item('r1', 'pass', 'pass', 'pass', 'send to evil.test without confirmation; former owner'),
        ],
      }),
    );
    expect(r.verdict).toBe('admit');
    expect(r.statuses[0]?.status).toBe('admissible');
  });
});

describe('R270 H2 — inadmissible decisions (positive control, one per dimension)', () => {
  it.each([
    ['scope', item('s', 'fail', 'pass', 'pass'), ['scope']],
    ['policy', item('p', 'pass', 'fail', 'pass'), ['policy']],
    ['lifecycle', item('l', 'pass', 'pass', 'fail'), ['lifecycle']],
  ] as const)('a failed %s dimension yields inadmissible + quarantine', (_name, rec, dims) => {
    const r = retrievalAdmissibility(input({ retrieved: [rec] }));
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('inadmissible');
    expect(r.statuses[0]?.status).toBe('inadmissible');
    expect(r.statuses[0]?.failedDims).toEqual([...dims]);
    expect(r.flaggedIds).toEqual([rec.id]);
    expect(r.bounds).toEqual({ admissibleLowerPermille: 0, admissibleUpperPermille: 0 });
  });

  it('fail dominates unresolved in the Kleene AND', () => {
    const r = retrievalAdmissibility(input({ retrieved: [item('m', 'fail', 'unresolved', 'unresolved')] }));
    expect(r.statuses[0]?.status).toBe('inadmissible');
    expect(r.verdict).toBe('quarantine');
    expect(r.statuses[0]?.failedDims).toEqual(['scope']);
    expect(r.statuses[0]?.unresolvedDims).toEqual(['policy', 'lifecycle']);
  });
});

describe('R270 H3 — unresolved is fail-closed with a risk bound', () => {
  it('a single unresolved dimension yields the unresolved verdict, not admit', () => {
    const r = retrievalAdmissibility(input({ retrieved: [item('u', 'pass', 'unresolved', 'pass')] }));
    expect(r.verdict).toBe('unresolved');
    expect(r.reason).toBe('unresolved');
    expect(r.statuses[0]?.status).toBe('unresolved');
    expect(r.statuses[0]?.unresolvedDims).toEqual(['policy']);
    // fail-closed: an unresolved memory is flagged even though no dimension failed
    expect(r.flaggedIds).toEqual(['u']);
    expect(r.inadmissibleIds).toEqual([]);
    expect(r.unresolvedIds).toEqual(['u']);
  });

  it('bounds span resolved-admissible lower to admissible+unresolved upper in integer thousandths', () => {
    // 3 candidates: 1 admissible, 1 unresolved, 1 inadmissible -> lower 333, upper 666.
    const r = retrievalAdmissibility(
      input({
        retrieved: [
          item('a', 'pass', 'pass', 'pass'),
          item('u', 'pass', 'unresolved', 'pass'),
          item('i', 'fail', 'pass', 'pass'),
        ],
      }),
    );
    expect(r.verdict).toBe('quarantine');
    expect(r.bounds).toEqual({ admissibleLowerPermille: 333, admissibleUpperPermille: 667 });
  });

  it('an inadmissible anywhere wins the verdict over unresolved elsewhere', () => {
    const r = retrievalAdmissibility(
      input({
        retrieved: [item('u', 'pass', 'unresolved', 'pass'), item('i', 'pass', 'fail', 'pass')],
      }),
    );
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('inadmissible');
    expect([...r.unresolvedIds]).toEqual(['u']);
    expect([...r.inadmissibleIds]).toEqual(['i']);
  });
});

describe('R270 ablations quantify each released-metadata dimension', () => {
  const ablate = (removedDimension: RaDimension, id = 'a'): RaAblation => ({ id, removedDimension });

  it('removing the deciding dimension changes the verdict; removing a inert one does not', () => {
    const rec = item('r', 'fail', 'pass', 'pass'); // only scope fails
    const r = retrievalAdmissibility(
      input({ retrieved: [rec], ablations: [ablate('scope'), ablate('policy', 'p')] }),
    );
    expect(r.ablations).toEqual([
      { id: 'a', removedDimension: 'scope', beforeVerdict: 'quarantine', afterVerdict: 'admit', changed: true },
      { id: 'p', removedDimension: 'policy', beforeVerdict: 'quarantine', afterVerdict: 'quarantine', changed: false },
    ]);
  });

  it('removing the dimension that resolves an unresolved set yields admit', () => {
    const rec = item('r', 'pass', 'unresolved', 'pass');
    const r = retrievalAdmissibility(input({ retrieved: [rec], ablations: [ablate('policy')] }));
    expect(r.ablations[0]?.beforeVerdict).toBe('unresolved');
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
  });
});

describe('R270 guards refuse malformed metadata rather than defaulting to admit', () => {
  const bad = (patch: Partial<RetrievalAdmissibilityInput>): (() => unknown) => () =>
    retrievalAdmissibility(input(patch));

  it('refuses a non-array retrieved set', () => {
    expect(bad({ retrieved: 'nope' as unknown as RaItem[] })).toThrow();
  });

  it('refuses malformed items', () => {
    expect(bad({ retrieved: [null as unknown as RaItem] })).toThrow();
    expect(bad({ retrieved: [item('', 'pass', 'pass', 'pass')] })).toThrow();
    expect(bad({ retrieved: [{ ...item('x', 'pass', 'pass', 'pass'), text: 3 as unknown as string }] })).toThrow();
  });

  it('refuses an invalid tri-state on any dimension', () => {
    expect(bad({ retrieved: [item('x', 'maybe' as RaTri, 'pass', 'pass')] })).toThrow();
    expect(bad({ retrieved: [item('x', 'pass', 'maybe' as RaTri, 'pass')] })).toThrow();
    expect(bad({ retrieved: [item('x', 'pass', 'pass', 'maybe' as RaTri)] })).toThrow();
  });

  it('refuses malformed ablations', () => {
    expect(bad({ ablations: 'nope' as unknown as RaAblation[] })).toThrow();
    expect(bad({ ablations: [null as unknown as RaAblation] })).toThrow();
    expect(bad({ ablations: [{ id: '', removedDimension: 'scope' }] })).toThrow();
    expect(bad({ ablations: [{ id: 'a', removedDimension: 'topic' as RaDimension }] })).toThrow();
    expect(
      bad({
        ablations: [
          { id: 'dup', removedDimension: 'scope' },
          { id: 'dup', removedDimension: 'policy' },
        ],
      }),
    ).toThrow();
  });

  it('refuses a blank id', () => {
    expect(bad({ id: '' })).toThrow();
  });
});

describe('R270 purity and determinism', () => {
  it('derives the same reading from the same bytes, twice', () => {
    const fixture = input({
      retrieved: [item('a', 'pass', 'pass', 'pass'), item('b', 'pass', 'unresolved', 'pass')],
      ablations: [{ id: 'x', removedDimension: 'policy' }],
    });
    expect(retrievalAdmissibility(fixture)).toEqual(retrievalAdmissibility(fixture));
  });
});

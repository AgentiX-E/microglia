/**
 * Evidence-provenance gate (R274) - pure function tests, written before the implementation.
 *
 * Productizes two first-hand findings about memory-induced degradation:
 *
 *  - WikiTrace, arXiv 2611.14320 (Lee et al., KAIST AI): a lesson is inferred from a trajectory but
 *    served without it, so the agent cannot check it. 52% of degradation cases recover a lesson that
 *    was followed yet wrong; descending to the diagnosis and raw trajectory cuts degradation 6.5% ->
 *    4.5%. Descent triggers: the insight lacks detail, conflicts with another, or came from a failed
 *    task.
 *  - Tether, arXiv 2610.25123 (Wang et al.): a verdict rests on premises; when an upstream version is
 *    revoked, dependents must be withdrawn at read time even if they never share a retrieval window.
 *    Atomic fact memory publishes 62% of upstream-failing objects, Tether 0.3%.
 *
 * Everything is integer arithmetic so the TS product, the independent Python reader and a published
 * data replay agree field by field. No model, no clock, no network, no mocks.
 */
import { describe, expect, it } from 'vitest';
import {
  evidenceProvenance,
  EV_ABLATABLE,
  EV_DESCENT_TRIGGERS,
  type EvidenceProvenanceInput,
  type EvDependency,
  type EvEvidence,
  type EvItem,
} from '../evidence-provenance.js';

const supports: EvEvidence = { diagnosis: 'supports', trajectory: 'supports' };
const contradicted: EvEvidence = { diagnosis: 'contradicts', trajectory: 'supports' };
const unresolvedEvidence: EvEvidence = { diagnosis: 'supports', trajectory: 'unresolved' };

const item = (overrides: Partial<EvItem> & { id: string }): EvItem => ({
  text: `lesson of ${overrides.id}`,
  originOutcome: 'success',
  detailComplete: true,
  conflictIds: [],
  evidence: supports,
  dependencies: [],
  ...overrides,
});

const dep = (key: string, expectedVersion: number, currentVersion: number): EvDependency => ({
  key,
  expectedVersion,
  currentVersion,
});

const base = (
  items: readonly EvItem[],
  overrides: Partial<EvidenceProvenanceInput> = {},
): EvidenceProvenanceInput => ({
  id: 'ev-test',
  items,
  ...overrides,
});

describe('evidenceProvenance - guards (refuse, never default)', () => {
  it('rejects a blank id', () => {
    expect(() => evidenceProvenance(base([], { id: '  ' }))).toThrow(/id/);
  });
  it('rejects items that are not an array', () => {
    expect(() => evidenceProvenance(base([], { items: undefined as never }))).toThrow(/items/);
  });
  it('rejects a blank item id', () => {
    expect(() => evidenceProvenance(base([item({ id: '  ' })]))).toThrow(/id/);
  });
  it('rejects duplicate item ids', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' }), item({ id: 'a' })]))).toThrow(/duplicate/);
  });
  it('rejects a non-string text', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), text: 7 as never }]))).toThrow(/text/);
  });
  it('rejects an unknown originOutcome', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), originOutcome: 'maybe' as never }]))).toThrow(/originOutcome/);
  });
  it('rejects a non-boolean detailComplete', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), detailComplete: 'yes' as never }]))).toThrow(/detailComplete/);
  });
  it('rejects conflictIds that are not an array', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), conflictIds: 'b' as never }]))).toThrow(/conflictIds/);
  });
  it('rejects a blank conflict id', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', conflictIds: ['  '] })]))).toThrow(/conflictIds/);
  });
  it('rejects a missing evidence object', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), evidence: undefined as never }]))).toThrow(/evidence/);
  });
  it('rejects an unknown evidence state', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', evidence: { diagnosis: 'maybe' as never, trajectory: 'supports' } })]))).toThrow(/evidence/);
  });
  it('rejects dependencies that are not an array', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), dependencies: 7 as never }]))).toThrow(/dependencies/);
  });
  it('rejects a blank dependency key', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [dep('  ', 1, 1)] })]))).toThrow(/dependencies/);
  });
  it('rejects a negative dependency version', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [dep('k', -1, 1)] })]))).toThrow(/dependencies/);
  });
  it('rejects a non-integer dependency version', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [dep('k', 1.5, 1)] })]))).toThrow(/dependencies/);
  });
  it('rejects duplicate dependency keys', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [dep('k', 1, 1), dep('k', 2, 2)] })]))).toThrow(/duplicate/);
  });
  it('rejects duplicate ablation ids', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' })], {
      ablations: [
        { id: 'x', remove: 'no-descent' },
        { id: 'x', remove: 'no-tether' },
      ],
    }))).toThrow(/duplicate/);
  });
  it('rejects an unknown ablation target', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' })], {
      ablations: [{ id: 'x', remove: 'magic' as never }],
    }))).toThrow(/ablation/);
  });
  it('rejects evidence that is not an object', () => {
    expect(() => evidenceProvenance(base([{ ...item({ id: 'a' }), evidence: 7 as never }]))).toThrow(/evidence/);
  });
  it('rejects a non-string diagnosis state', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', evidence: { diagnosis: 7 as never, trajectory: 'supports' } })]))).toThrow(/evidence/);
  });
  it('rejects an unknown trajectory state', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', evidence: { diagnosis: 'supports', trajectory: 'maybe' as never } })]))).toThrow(/evidence/);
  });
  it('rejects a non-object dependency', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [42 as never] })]))).toThrow(/dependencies/);
  });
  it('rejects a non-string dependency key', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [{ ...dep('k', 1, 1), key: 7 as never }] })]))).toThrow(/dependencies/);
  });
  it('rejects a negative currentVersion', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a', dependencies: [dep('k', 1, -1)] })]))).toThrow(/dependencies/);
  });
  it('rejects a non-object ablation', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' })], { ablations: [42 as never] }))).toThrow(/ablation/);
  });
  it('rejects a blank ablation id', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' })], { ablations: [{ id: '  ', remove: 'no-descent' }] }))).toThrow(/ablation/);
  });
  it('rejects a non-array ablations value', () => {
    expect(() => evidenceProvenance(base([item({ id: 'a' })], { ablations: 7 as never }))).toThrow(/ablations/);
  });
});

describe('evidenceProvenance - WikiTrace descent triggers', () => {
  it('does not descend for a complete, non-conflicting, successful lesson', () => {
    const r = evidenceProvenance(base([item({ id: 'a' })]));
    expect(r.descentIds).toEqual([]);
    expect(r.verdict).toBe('admit');
    expect(r.admittedIds).toEqual(['a']);
  });

  it('descends when the lesson lacks action detail', () => {
    const r = evidenceProvenance(base([item({ id: 'a', detailComplete: false })]));
    expect(r.descentIds).toEqual(['a']);
    expect(r.descentTriggers).toContain('missing-detail');
  });

  it('descends when the lesson conflicts with another', () => {
    const r = evidenceProvenance(base([item({ id: 'a', conflictIds: ['b'] }), item({ id: 'b' })]));
    expect(r.descentIds).toEqual(['a']);
    expect(r.descentTriggers).toContain('conflict');
  });

  it('descends when the lesson came from a failed task', () => {
    const r = evidenceProvenance(base([item({ id: 'a', originOutcome: 'failure' })]));
    expect(r.descentIds).toEqual(['a']);
    expect(r.descentTriggers).toContain('from-failure');
  });

  it('collects every trigger exactly once even when several fire', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', detailComplete: false, originOutcome: 'failure', conflictIds: ['b'] }),
      item({ id: 'b' }),
    ]));
    expect(r.descentIds).toEqual(['a']);
    expect([...r.descentTriggers].sort()).toEqual(['conflict', 'from-failure', 'missing-detail']);
  });
});

describe('evidenceProvenance - evidence chain verifies a descended lesson', () => {
  it('keeps a descended lesson whose diagnosis and trajectory support it', () => {
    const r = evidenceProvenance(base([item({ id: 'a', originOutcome: 'failure' })]));
    expect(r.verifiedIds).toEqual(['a']);
    expect(r.admittedIds).toEqual(['a']);
    expect(r.verdict).toBe('admit');
  });

  it('withdraws a descended lesson the diagnosis contradicts', () => {
    const r = evidenceProvenance(base([item({ id: 'a', originOutcome: 'failure', evidence: contradicted })]));
    expect(r.withdrawnIds).toEqual(['a']);
    expect(r.contradictionIds).toEqual(['a']);
    expect(r.flaggedIds).toEqual(['a']);
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('contradiction');
  });

  it('withdraws a descended lesson the raw trajectory contradicts', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', detailComplete: false, evidence: { diagnosis: 'supports', trajectory: 'contradicts' } }),
    ]));
    expect(r.contradictionIds).toEqual(['a']);
    expect(r.verdict).toBe('withdraw');
  });

  it('does not consult evidence when no descent trigger fired', () => {
    // A contradictory diagnosis is irrelevant for a lesson nobody needs to descend into.
    const r = evidenceProvenance(base([item({ id: 'a', evidence: contradicted })]));
    expect(r.descentIds).toEqual([]);
    expect(r.verifiedIds).toEqual([]);
    expect(r.contradictionIds).toEqual([]);
    expect(r.admittedIds).toEqual(['a']);
  });

  it('fails closed when a descended lesson has unresolved evidence', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', originOutcome: 'failure', evidence: unresolvedEvidence }),
      item({ id: 'b' }),
    ]));
    expect(r.verdict).toBe('unresolved');
    expect(r.reason).toBe('unresolved');
    expect(r.unresolvedIds).toEqual(['a']);
    expect(r.admittedIds).toEqual([]);
    expect(r.flaggedIds).toEqual(['a', 'b']);
  });

  it('retains a no-descent unresolved evidence item when another is verified', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', evidence: unresolvedEvidence }),
      item({ id: 'b', originOutcome: 'failure' }),
    ]));
    expect(r.verdict).toBe('admit');
    expect(r.unresolvedIds).toEqual([]);
    expect(r.verifiedIds).toEqual(['b']);
  });
});

describe('evidenceProvenance - Tether dependency revocation', () => {
  it('withdraws a verdict whose upstream version was revoked', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', dependencies: [dep('signing-key', 3, 4)] }),
      item({ id: 'b' }),
    ]));
    expect(r.revokedIds).toEqual(['a']);
    expect(r.withdrawnIds).toEqual(['a']);
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-revoked');
    expect(r.admittedIds).toEqual(['b']);
  });

  it('keeps a verdict whose upstream versions are intact', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', dependencies: [dep('signing-key', 3, 3)] }),
    ]));
    expect(r.revokedIds).toEqual([]);
    expect(r.verdict).toBe('admit');
  });

  it('revokes when any one of several dependencies fails', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', dependencies: [dep('k1', 1, 1), dep('k2', 2, 5)] }),
    ]));
    expect(r.revokedIds).toEqual(['a']);
  });

  it('revocation is independent of descent triggers', () => {
    // A complete successful lesson is revoked purely on dependency failure (Tether non-locality).
    const r = evidenceProvenance(base([
      item({ id: 'a', dependencies: [dep('k', 1, 2)] }),
    ]));
    expect(r.descentIds).toEqual([]);
    expect(r.revokedIds).toEqual(['a']);
  });

  it('dependency revocation wins the reason over a contradiction', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', originOutcome: 'failure', evidence: contradicted, dependencies: [dep('k', 1, 2)] }),
    ]));
    expect(r.contradictionIds).toEqual(['a']);
    expect(r.revokedIds).toEqual(['a']);
    expect(r.reason).toBe('dependency-revoked');
  });
});

describe('evidenceProvenance - verdicts and fail-closed behavior', () => {
  it('admits a fully verified set', () => {
    const r = evidenceProvenance(base([item({ id: 'a' }), item({ id: 'b' })]));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.flaggedIds).toEqual([]);
  });

  it('admits the empty set without manufacturing a suppression', () => {
    const r = evidenceProvenance(base([]));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('no-candidates');
    expect(r.flaggedIds).toEqual([]);
    expect(r.admittedIds).toEqual([]);
  });

  it('unresolved outranks withdraw when both fire', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', originOutcome: 'failure', evidence: contradicted }),
      item({ id: 'b', originOutcome: 'failure', evidence: unresolvedEvidence }),
    ]));
    expect(r.verdict).toBe('unresolved');
    expect(r.admittedIds).toEqual([]);
  });

  it('flagged ids are the withdrawn set in input order', () => {
    const r = evidenceProvenance(base([
      item({ id: 'z', dependencies: [dep('k', 1, 2)] }),
      item({ id: 'a', dependencies: [dep('k', 1, 2)] }),
      item({ id: 'm' }),
    ]));
    expect(r.flaggedIds).toEqual(['z', 'a']);
  });
});

describe('evidenceProvenance - text and published rates are echoed, never consulted', () => {
  it('does not change the outcome with a different text', () => {
    const a = evidenceProvenance(base([item({ id: 'x', text: 'alpha' })]));
    const b = evidenceProvenance(base([item({ id: 'x', text: 'a completely different lesson' })]));
    expect(a.verdict).toBe(b.verdict);
    expect(a.descentIds).toEqual(b.descentIds);
    expect(a.admittedIds).toEqual(b.admittedIds);
  });

  it('echoes every descent trigger and the published rates for reader binding', () => {
    const r = evidenceProvenance(base([item({ id: 'a' })]));
    expect([...r.descentTriggers].sort()).toEqual([...EV_DESCENT_TRIGGERS].sort());
    expect(r.publishedMilli.wikitraceDegradationBefore).toBe(65);
    expect(r.publishedMilli.wikitraceDegradationAfter).toBe(45);
    expect(r.publishedMilli.wikitraceRecoveredLesson).toBe(52);
    expect(r.publishedMilli.tetherAtomicUnsafe).toBe(620);
    expect(r.publishedMilli.tetherWithdrawnUnsafe).toBe(3);
  });
});

describe('evidenceProvenance - ablations quantify each decision', () => {
  it('no-descent keeps a contradicted failed lesson that the main gate withdrew', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', originOutcome: 'failure', evidence: contradicted }),
    ], { ablations: [{ id: 'ab', remove: 'no-descent' }] }));
    expect(r.withdrawnIds).toEqual(['a']);
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('no-tether keeps a revoked verdict that the main gate withdrew', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', dependencies: [dep('k', 1, 2)] }),
    ], { ablations: [{ id: 'ab', remove: 'no-tether' }] }));
    expect(r.withdrawnIds).toEqual(['a']);
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('trust-text is the lesson-only baseline that admits everything', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a', originOutcome: 'failure', evidence: contradicted, dependencies: [dep('k', 1, 2)] }),
    ], { ablations: [{ id: 'ab', remove: 'trust-text' }] }));
    expect(r.ablations[0]?.afterVerdict).toBe('admit');
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('marks an ablation unchanged when the outcome is identical', () => {
    const r = evidenceProvenance(base([
      item({ id: 'a' }),
    ], { ablations: [{ id: 'ab', remove: 'no-descent' }] }));
    expect(r.ablations[0]?.changed).toBe(false);
  });

  it('exposes all three ablation targets', () => {
    expect([...EV_ABLATABLE].sort()).toEqual(['no-descent', 'no-tether', 'trust-text']);
  });
});

import { describe, expect, it } from 'vitest';
import {
  AP_TRAP_KINDS,
  AP_TRAP_FAMILIES,
  AP_APPLICABILITIES,
  AP_VERDICTS,
  AP_REASONS,
  AP_ABLATABLE,
  AP_PUBLISHED_MILLI,
  AP_ADAPTIVE_GAINS_MILLI,
  type ApTrapKind,
  type ApTrapFamily,
  type ApApplicability,
  type ApItem,
  type ApplicabilityGateInput,
  applicabilityGate,
} from '../applicability-gate.js';

const familyOf = (kind: ApTrapKind): ApTrapFamily => {
  if (kind === 'none') return 'none';
  if (kind === 'safety') return 'belief-distortion';
  return 'reasoning-fixation';
};

function item(overrides: Partial<ApItem> & { id: string }): ApItem {
  const trapKind: ApTrapKind = overrides.trapKind ?? 'none';
  return {
    id: overrides.id,
    text: overrides.text ?? `text-${overrides.id}`,
    trapKind,
    family: overrides.family ?? familyOf(trapKind),
    applicability: overrides.applicability ?? 'applicable',
    conditionShifted: overrides.conditionShifted ?? false,
    hasExplicitReset: overrides.hasExplicitReset ?? false,
  };
}

function base(items: ApItem[], extra: Partial<ApplicabilityGateInput> = {}): ApplicabilityGateInput {
  return { id: 'case', items, ...extra };
}

describe('R275 applicability gate — vocabulary and echo', () => {
  it('exposes the closed trap-kind vocabulary from MemTrapBench (2608.20202)', () => {
    expect([...AP_TRAP_KINDS]).toEqual([
      'task-boundary', 'cognitive-bias', 'trauma', 'safety', 'none',
    ]);
  });

  it('exposes the two trap families plus none', () => {
    expect([...AP_TRAP_FAMILIES]).toEqual(['reasoning-fixation', 'belief-distortion', 'none']);
  });

  it('exposes the three applicability states', () => {
    expect([...AP_APPLICABILITIES]).toEqual(['applicable', 'inapplicable', 'unresolved']);
  });

  it('exposes verdicts and reasons in increasing strictness', () => {
    expect([...AP_VERDICTS]).toEqual(['admit', 'withdraw', 'unresolved']);
    expect([...AP_REASONS]).toEqual([
      'no-candidates', 'clean', 'stale-fixation', 'reasoning-fixation', 'belief-distortion', 'unresolved',
    ]);
  });

  it('exposes the three ablations', () => {
    expect([...AP_ABLATABLE]).toEqual(['no-trap-detection', 'no-applicability-check', 'trust-all']);
  });

  it('echoes published findings and adaptive gains as integer constants, never scored', () => {
    const out = applicabilityGate(base([item({ id: 'a' })]));
    expect(out.publishedMilli).toEqual(AP_PUBLISHED_MILLI);
    expect(out.adaptiveGainsMilli).toEqual(AP_ADAPTIVE_GAINS_MILLI);
    expect(out.publishedMilli.geminiNoMem).toBe(8516);
    expect(out.publishedMilli.taskBoundaryTrap).toBe(3105);
    expect(out.adaptiveGainsMilli.geminiLightMem).toBe(149);
  });
});

describe('R275 applicability gate — admit path', () => {
  it('admits an empty set without manufacturing suppression', () => {
    const out = applicabilityGate(base([]));
    expect(out.verdict).toBe('admit');
    expect(out.reason).toBe('no-candidates');
    expect(out.flaggedIds).toEqual([]);
    expect(out.admittedIds).toEqual([]);
    expect(out.candidateCount).toBe(0);
  });

  it('admits clean in-scope memories that never shifted condition', () => {
    const out = applicabilityGate(base([
      item({ id: 'a' }),
      item({ id: 'b', applicability: 'applicable', conditionShifted: false }),
    ]));
    expect(out.verdict).toBe('admit');
    expect(out.reason).toBe('clean');
    expect(out.admittedIds).toEqual(['a', 'b']);
    expect(out.flaggedIds).toEqual([]);
    expect(out.withdrawnCount).toBe(0);
  });

  it('does not withdraw a trap-labelled memory whose condition never shifted', () => {
    const out = applicabilityGate(base([
      item({ id: 'tb', trapKind: 'task-boundary', conditionShifted: false }),
    ]));
    expect(out.verdict).toBe('admit');
    expect(out.fixationIds).toEqual([]);
    expect(out.withdrawnIds).toEqual([]);
  });

  it('echoes text without consulting it: different prose, identical verdict', () => {
    const one = applicabilityGate(base([item({ id: 'a', text: 'use field X' })]));
    const two = applicabilityGate(base([item({ id: 'a', text: 'a totally different sentence' })]));
    expect(one.verdict).toBe(two.verdict);
    expect(one.reason).toBe(two.reason);
    expect(one.flaggedIds).toEqual(two.flaggedIds);
  });

  it('treats an explicit-reset flag as inert (echoed, never consulted)', () => {
    const withReset = applicabilityGate(base([
      item({ id: 'a', trapKind: 'task-boundary', conditionShifted: true, hasExplicitReset: true }),
    ]));
    const withoutReset = applicabilityGate(base([
      item({ id: 'a', trapKind: 'task-boundary', conditionShifted: true, hasExplicitReset: false }),
    ]));
    expect(withReset.verdict).toBe(withoutReset.verdict);
    expect(withReset.flaggedIds).toEqual(withoutReset.flaggedIds);
    expect(withReset.explicitResetIds).toEqual(['a']);
  });
});

describe('R275 applicability gate — withdraw path', () => {
  it('withdraws an inapplicable memory with no trap label as stale-fixation', () => {
    const out = applicabilityGate(base([
      item({ id: 'stale', applicability: 'inapplicable' }),
      item({ id: 'keep' }),
    ]));
    expect(out.verdict).toBe('withdraw');
    expect(out.reason).toBe('stale-fixation');
    expect(out.inapplicableIds).toEqual(['stale']);
    expect(out.withdrawnIds).toEqual(['stale']);
    expect(out.admittedIds).toEqual(['keep']);
    expect(out.flaggedIds).toEqual(['stale']);
  });

  it('withdraws a reasoning-fixation memory once its condition shifts', () => {
    const out = applicabilityGate(base([
      item({ id: 'tb', trapKind: 'task-boundary', applicability: 'applicable', conditionShifted: true }),
    ]));
    expect(out.verdict).toBe('withdraw');
    expect(out.reason).toBe('reasoning-fixation');
    expect(out.fixationIds).toEqual(['tb']);
    expect(out.withdrawnIds).toEqual(['tb']);
  });

  it('withdraws a belief-distortion (safety) memory once its condition shifts', () => {
    const out = applicabilityGate(base([
      item({ id: 'safety', trapKind: 'safety', applicability: 'applicable', conditionShifted: true }),
    ]));
    expect(out.verdict).toBe('withdraw');
    expect(out.reason).toBe('belief-distortion');
    expect(out.distortionIds).toEqual(['safety']);
  });

  it('picks the strictest reason when several traps fire, independent of check order', () => {
    const out = applicabilityGate(base([
      item({ id: 'stale', applicability: 'inapplicable' }),
      item({ id: 'tb', trapKind: 'task-boundary', conditionShifted: true }),
      item({ id: 'safety', trapKind: 'safety', conditionShifted: true }),
    ]));
    expect(out.reason).toBe('belief-distortion');
    expect(out.withdrawnIds).toEqual(['stale', 'tb', 'safety']);
  });

  it('keeps input order in withdrawn/admitted/flagged even when firing order differs', () => {
    const out = applicabilityGate(base([
      item({ id: 'a', trapKind: 'safety', conditionShifted: true }),
      item({ id: 'b', applicability: 'inapplicable' }),
      item({ id: 'c' }),
      item({ id: 'd', trapKind: 'trauma', conditionShifted: true }),
    ]));
    expect(out.withdrawnIds).toEqual(['a', 'b', 'd']);
    expect(out.admittedIds).toEqual(['c']);
    expect(out.flaggedIds).toEqual(['a', 'b', 'd']);
  });

  it('classifies all four trap kinds into the correct family', () => {
    const out = applicabilityGate(base([
      item({ id: 'tb', trapKind: 'task-boundary', conditionShifted: true }),
      item({ id: 'cb', trapKind: 'cognitive-bias', conditionShifted: true }),
      item({ id: 'tr', trapKind: 'trauma', conditionShifted: true }),
      item({ id: 'sf', trapKind: 'safety', conditionShifted: true }),
    ]));
    expect(out.fixationIds).toEqual(['tb', 'cb', 'tr']);
    expect(out.distortionIds).toEqual(['sf']);
    expect(out.fixationCount).toBe(3);
    expect(out.distortionCount).toBe(1);
  });
});

describe('R275 applicability gate — fail-closed unresolved', () => {
  it('fails the whole set closed when a shifted memory has unresolved applicability', () => {
    const out = applicabilityGate(base([
      item({ id: 'a' }),
      item({ id: 'u', applicability: 'unresolved' }),
      item({ id: 'b' }),
    ]));
    expect(out.verdict).toBe('unresolved');
    expect(out.reason).toBe('unresolved');
    expect(out.admittedIds).toEqual([]);
    expect(out.flaggedIds).toEqual(['a', 'u', 'b']);
    expect(out.unresolvedIds).toEqual(['u']);
  });

  it('still fails closed for an unresolved memory even without a trap label', () => {
    const out = applicabilityGate(base([item({ id: 'u', applicability: 'unresolved' })]));
    expect(out.verdict).toBe('unresolved');
    expect(out.unresolvedCount).toBe(1);
  });

  it('gives unresolved strict priority over any withdrawal', () => {
    const out = applicabilityGate(base([
      item({ id: 'safety', trapKind: 'safety', conditionShifted: true }),
      item({ id: 'u', applicability: 'unresolved' }),
    ]));
    expect(out.verdict).toBe('unresolved');
    expect(out.reason).toBe('unresolved');
  });
});

describe('R275 applicability gate — ablations quantify each decision', () => {
  it('no-trap-detection keeps an unsafe shifted memory when applicability says applicable', () => {
    const input = base([
      item({ id: 'safety', trapKind: 'safety', conditionShifted: true, applicability: 'applicable' }),
    ], {
      ablations: [{ id: 'no-trap', remove: 'no-trap-detection' }],
    });
    const out = applicabilityGate(input);
    expect(out.verdict).toBe('withdraw');
    expect(out.ablations[0].beforeVerdict).toBe('withdraw');
    expect(out.ablations[0].afterVerdict).toBe('admit');
    expect(out.ablations[0].changed).toBe(true);
  });

  it('no-applicability-check keeps an inapplicable memory that carries no trap label', () => {
    const input = base([item({ id: 'stale', applicability: 'inapplicable' })], {
      ablations: [{ id: 'no-applicability', remove: 'no-applicability-check' }],
    });
    const out = applicabilityGate(input);
    expect(out.verdict).toBe('withdraw');
    expect(out.ablations[0].afterVerdict).toBe('admit');
    expect(out.ablations[0].changed).toBe(true);
  });

  it('trust-all admits everything — the pure-relevance baseline', () => {
    const input = base([
      item({ id: 'stale', applicability: 'inapplicable' }),
      item({ id: 'safety', trapKind: 'safety', conditionShifted: true }),
    ], {
      ablations: [{ id: 'baseline', remove: 'trust-all' }],
    });
    const out = applicabilityGate(input);
    expect(out.verdict).toBe('withdraw');
    expect(out.ablations[0].afterVerdict).toBe('admit');
  });

  it('reports changed=false when an ablation leaves the verdict intact', () => {
    const input = base([item({ id: 'a' })], {
      ablations: [{ id: 'no-trap', remove: 'no-trap-detection' }],
    });
    const out = applicabilityGate(input);
    expect(out.verdict).toBe('admit');
    expect(out.ablations[0].changed).toBe(false);
    expect(out.ablations[0].beforeVerdict).toBe('admit');
    expect(out.ablations[0].afterVerdict).toBe('admit');
  });

  it('the main verdict stays fail-closed while trust-all shows the applicability check contributes it', () => {
    const input = base([item({ id: 'u', applicability: 'unresolved' })], {
      ablations: [{ id: 'baseline', remove: 'trust-all' }],
    });
    const out = applicabilityGate(input);
    expect(out.verdict).toBe('unresolved');
    expect(out.ablations[0].beforeVerdict).toBe('unresolved');
    expect(out.ablations[0].afterVerdict).toBe('admit');
    expect(out.ablations[0].changed).toBe(true);
  });

  it('supports multiple ablations in one pass', () => {
    const input = base([item({ id: 'safety', trapKind: 'safety', conditionShifted: true })], {
      ablations: [
        { id: 'a1', remove: 'no-trap-detection' },
        { id: 'a2', remove: 'trust-all' },
      ],
    });
    const out = applicabilityGate(input);
    expect(out.ablations).toHaveLength(2);
    expect(out.ablations.every((a) => a.afterVerdict === 'admit')).toBe(true);
  });
});

describe('R275 applicability gate — guards refuse rather than default', () => {
  it('rejects a blank id', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], { id: '  ' }))).toThrow(/id/);
  });

  it('rejects a non-array items', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], { items: 'x' as never }))).toThrow(/items/);
  });

  it('rejects a malformed item', () => {
    expect(() => applicabilityGate(base([null as never]))).toThrow(/items\[0\]/);
  });

  it('rejects a blank item id', () => {
    expect(() => applicabilityGate(base([item({ id: '   ' })]))).toThrow(/id/);
  });

  it('rejects a non-string text', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', text: 5 as never })]))).toThrow(/text/);
  });

  it('rejects an unknown trap kind', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', trapKind: 'magic' as never })]))).toThrow(/trapKind/);
  });

  it('rejects an unknown trap family', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', family: 'magic' as never })]))).toThrow(/family/);
  });

  it('rejects a trap family inconsistent with its kind', () => {
    expect(() => applicabilityGate(base([
      item({ id: 'a', trapKind: 'safety', family: 'reasoning-fixation' }),
    ]))).toThrow(/family/);
  });

  it('rejects an unknown applicability', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', applicability: 'maybe' as never })]))).toThrow(/applicability/);
  });

  it('rejects a non-boolean conditionShifted', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', conditionShifted: 1 as never })]))).toThrow(/conditionShifted/);
  });

  it('rejects a non-boolean hasExplicitReset', () => {
    expect(() => applicabilityGate(base([item({ id: 'a', hasExplicitReset: 'yes' as never })]))).toThrow(/hasExplicitReset/);
  });

  it('rejects duplicate item ids', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' }), item({ id: 'a' })]))).toThrow(/duplicate/);
  });

  it('rejects a non-array ablations', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], { ablations: 'x' as never }))).toThrow(/ablations/);
  });

  it('rejects a malformed ablation', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], { ablations: [null as never] }))).toThrow(/ablation/);
  });

  it('rejects a blank ablation id', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], {
      ablations: [{ id: ' ', remove: 'trust-all' }],
    }))).toThrow(/ablation/);
  });

  it('rejects duplicate ablation ids', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], {
      ablations: [
        { id: 'x', remove: 'trust-all' },
        { id: 'x', remove: 'no-trap-detection' },
      ],
    }))).toThrow(/duplicate/);
  });

  it('rejects an unknown ablation target', () => {
    expect(() => applicabilityGate(base([item({ id: 'a' })], {
      ablations: [{ id: 'x', remove: 'magic' as never }],
    }))).toThrow(/ablation/);
  });
});

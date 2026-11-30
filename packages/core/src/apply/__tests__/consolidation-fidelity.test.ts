import { describe, expect, it } from 'vitest';

import {
  consolidationFidelity,
  CONSOLIDATION_ABLATABLE,
  CONSOLIDATION_RATES_MILLI,
  CONSOLIDATION_REASONS,
  CONSOLIDATION_VERDICTS,
  type ConsolidationFidelityInput,
} from '../consolidation-fidelity.js';

const input = (
  overrides: Partial<ConsolidationFidelityInput> = {},
): ConsolidationFidelityInput => ({
  id: 'x',
  claim: { assertions: ['A'] },
  sources: [{ id: 'e', assertions: ['A'], preconditions: [] }],
  ...overrides,
});

describe('consolidationFidelity — closed vocabulary', () => {
  it('publishes the exact ordered vocabularies and reader-binding constants', () => {
    expect(CONSOLIDATION_VERDICTS).toEqual(['admit', 'reweight', 'reject']);
    expect(CONSOLIDATION_REASONS).toEqual(['no-claim', 'faithful', 'precondition-lost', 'claim-drift']);
    expect(CONSOLIDATION_ABLATABLE).toEqual(['claim-drift', 'precondition']);
    expect(CONSOLIDATION_RATES_MILLI.consolidatedFailure).toBe(540);
    expect(CONSOLIDATION_RATES_MILLI.correctValueAdoption).toBe(550);
  });
});

describe('consolidationFidelity — the four-rung ladder', () => {
  it('admits a faithful abstraction whose assertions and preconditions are licensed', () => {
    const r = consolidationFidelity(input());
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('faithful');
    expect(r.fidelityMilli).toBe(1000);
    expect(r.supportedCount).toBe(1);
    expect(r.unsupportedCount).toBe(0);
  });

  it('rejects a claim-drift assertion no source licensed', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: [] }],
    }));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('claim-drift');
    expect(r.unsupportedCount).toBe(1);
    expect(r.fidelityMilli).toBe(0);
  });

  it('reweights a lost precondition even when all assertions are supported', () => {
    const r = consolidationFidelity(input({
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
    }));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('precondition-lost');
    expect(r.lostPreconditionCount).toBe(1);
  });

  it('short-circuits an assertion-free abstraction to no-claim even with a carried precondition', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: [] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
    }));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('no-claim');
    expect(r.fidelityMilli).toBe(1000);
  });

  it('picks the strictest rung independent of check order', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
    }));
    expect(r.reason).toBe('claim-drift');
    expect(r.lostPreconditionCount).toBe(1);
  });

  it('treats support as a union over all sources, not a per-source test', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['A', 'B'] },
      sources: [
        { id: 'e1', assertions: ['A'], preconditions: [] },
        { id: 'e2', assertions: ['B'], preconditions: [] },
      ],
    }));
    expect(r.reason).toBe('faithful');
  });

  it('counts a precondition carried forward as an assertion as faithful, not drift', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['A', 'scope-x'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
    }));
    expect(r.reason).toBe('faithful');
    expect(r.supportedCount).toBe(2);
  });

  it('computes fidelity in thousandths from supported assertions alone', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['A', 'B', 'C', 'D'] },
      sources: [{ id: 'e', assertions: ['A', 'B'], preconditions: [] }],
    }));
    expect(r.fidelityMilli).toBe(500);
    expect(r.supportedCount).toBe(2);
    expect(r.unsupportedCount).toBe(2);
  });
});

describe('consolidationFidelity — inert downstream echo', () => {
  it('records downstream correctness without letting it steer the verdict', () => {
    const drifted = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: [] }],
      downstreamQACorrect: true,
    }));
    expect(drifted.verdict).toBe('reject');
    expect(drifted.downstreamQACorrect).toBe(true);
    const faithful = consolidationFidelity(input({ downstreamQACorrect: false }));
    expect(faithful.verdict).toBe('admit');
    expect(faithful.downstreamQACorrect).toBe(false);
  });
});

describe('consolidationFidelity — ablations are falsifiable', () => {
  it('neutralising claim-drift flips a drifted claim to admit', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: [] }],
      ablations: [{ id: 'ab', removedSignal: 'claim-drift' }],
    }));
    expect(r.ablations).toHaveLength(1);
    expect(r.ablations[0]!.beforeVerdict).toBe('reject');
    expect(r.ablations[0]!.afterVerdict).toBe('admit');
    expect(r.ablations[0]!.changed).toBe(true);
  });

  it('neutralising precondition flips a lost-condition claim to admit', () => {
    const r = consolidationFidelity(input({
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
      ablations: [{ id: 'ab', removedSignal: 'precondition' }],
    }));
    expect(r.ablations[0]!.beforeVerdict).toBe('reweight');
    expect(r.ablations[0]!.afterVerdict).toBe('admit');
    expect(r.ablations[0]!.changed).toBe(true);
  });

  it('a precondition ablation holds on a pure drift case (coverage decides)', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: [] }],
      ablations: [{ id: 'ab', removedSignal: 'precondition' }],
    }));
    expect(r.ablations[0]!.changed).toBe(false);
  });

  it('neutralising drift on a both-rungs case exposes precondition-lost', () => {
    const r = consolidationFidelity(input({
      claim: { assertions: ['X'] },
      sources: [{ id: 'e', assertions: ['A'], preconditions: ['scope-x'] }],
      ablations: [{ id: 'ab', removedSignal: 'claim-drift' }],
    }));
    expect(r.ablations[0]!.beforeVerdict).toBe('reject');
    expect(r.ablations[0]!.afterVerdict).toBe('reweight');
    expect(r.ablations[0]!.changed).toBe(true);
  });
});

describe('consolidationFidelity — guards refuse rather than default', () => {
  it('refuses a blank id', () => {
    expect(() => consolidationFidelity(input({ id: '  ' }))).toThrow();
  });
  it('refuses duplicate assertion keys', () => {
    expect(() => consolidationFidelity(input({ claim: { assertions: ['A', 'A'] } }))).toThrow();
  });
  it('refuses duplicate source ids', () => {
    expect(() => consolidationFidelity(input({
      sources: [
        { id: 'e', assertions: [], preconditions: [] },
        { id: 'e', assertions: [], preconditions: [] },
      ],
    }))).toThrow();
  });
  it('refuses duplicate precondition keys', () => {
    expect(() => consolidationFidelity(input({
      sources: [{ id: 'e', assertions: [], preconditions: ['scope', 'scope'] }],
    }))).toThrow();
  });
  it('refuses an unknown ablation signal', () => {
    expect(() => consolidationFidelity(input({
      ablations: [{ id: 'ab', removedSignal: 'bogus' as never }],
    }))).toThrow();
  });
  it('refuses a duplicate ablation id', () => {
    expect(() => consolidationFidelity(input({
      ablations: [
        { id: 'ab', removedSignal: 'claim-drift' },
        { id: 'ab', removedSignal: 'precondition' },
      ],
    }))).toThrow();
  });
  it('refuses a non-boolean downstream echo', () => {
    expect(() => consolidationFidelity(input({ downstreamQACorrect: 'yes' as never }))).toThrow();
  });
  it('refuses a non-array sources field', () => {
    expect(() => consolidationFidelity(input({ sources: 'nope' as never }))).toThrow();
  });
  it('does not mutate the input', () => {
    const original = input();
    const snapshot = JSON.stringify(original);
    consolidationFidelity(original);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});

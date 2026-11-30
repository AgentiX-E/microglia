/**
 * Budgeted selection gate (R273) - pure function tests, written before the implementation.
 *
 * Productizes MemCredit (arXiv 2611.15600) runtime: select greedily by credit per marginal token,
 * rescore after every insertion so related information already in the set lowers a candidate's
 * priority, treat the budget as a ceiling rather than a quota, and keep semantic relevance out of
 * the utility score. Everything is integer arithmetic so the TS product, the independent Python
 * reader and a published-data replay agree field by field.
 */
import { describe, expect, it } from 'vitest';
import {
  budgetedSelection,
  BS_QUALITY_MAX,
  type BudgetedSelectionInput,
  type BsItem,
} from '../budgeted-selection.js';

const item = (overrides: Partial<BsItem> & { id: string }): BsItem => ({
  text: `text of ${overrides.id}`,
  tokenCost: 1,
  creditMilli: 500,
  relevanceMilli: 0,
  overlapMilli: 0,
  group: `g-${overrides.id}`,
  creditValid: 'pass',
  ...overrides,
});

const base = (items: BsItem[], overrides: Partial<BudgetedSelectionInput> = {}): BudgetedSelectionInput => ({
  id: 'bs-test',
  budgetTokens: 100,
  minCreditPermille: 0,
  items,
  ...overrides,
});

describe('budgetedSelection - guards (refuse, never default)', () => {
  it('rejects a blank id', () => {
    expect(() => budgetedSelection(base([], { id: '  ' }))).toThrow(/id/);
  });
  it('rejects a non-integer budget', () => {
    expect(() => budgetedSelection(base([], { budgetTokens: 1.5 }))).toThrow(/budgetTokens/);
  });
  it('rejects a non-positive budget', () => {
    expect(() => budgetedSelection(base([], { budgetTokens: 0 }))).toThrow(/budgetTokens/);
  });
  it('rejects an out-of-range threshold', () => {
    expect(() => budgetedSelection(base([], { minCreditPermille: BS_QUALITY_MAX + 1 }))).toThrow(/minCreditPermille/);
  });
  it('rejects items that are not an array', () => {
    expect(() => budgetedSelection(base([], { items: undefined as never }))).toThrow(/items/);
  });
  it('rejects a blank item id', () => {
    expect(() => budgetedSelection(base([{ ...item({ id: 'x' }), id: '  ' }]))).toThrow(/id/);
  });
  it('rejects a non-positive token cost', () => {
    expect(() => budgetedSelection(base([item({ id: 'a', tokenCost: 0 })]))).toThrow(/tokenCost/);
  });
  it('rejects an out-of-range credit', () => {
    expect(() => budgetedSelection(base([item({ id: 'a', creditMilli: BS_QUALITY_MAX + 1 })]))).toThrow(/creditMilli/);
  });
  it('rejects an invalid creditValid tri-state', () => {
    expect(() => budgetedSelection(base([{ ...item({ id: 'a' }), creditValid: 'yes' as never }]))).toThrow(/creditValid/);
  });
  it('rejects duplicate item ids', () => {
    expect(() => budgetedSelection(base([item({ id: 'a' }), item({ id: 'a' })]))).toThrow(/duplicate/);
  });
  it('rejects duplicate ablation ids', () => {
    const input = base([item({ id: 'a' })], {
      ablations: [
        { id: 'x', remove: 'no-rescore' },
        { id: 'x', remove: 'fill-budget' },
      ],
    });
    expect(() => budgetedSelection(input)).toThrow(/duplicate/);
  });
  it('rejects an unknown ablation target', () => {
    const input = base([item({ id: 'a' })], {
      ablations: [{ id: 'x', remove: 'magic' as never }],
    });
    expect(() => budgetedSelection(input)).toThrow(/ablation/);
  });
});

describe('budgetedSelection - greedy credit-per-token selection', () => {
  it('picks the highest credit per marginal token first', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 500, tokenCost: 10 }),
      item({ id: 'B', creditMilli: 300, tokenCost: 3 }),
      item({ id: 'C', creditMilli: 400, tokenCost: 4 }),
    ]));
    expect(r.selectedIds).toEqual(['B', 'C', 'A']);
    expect(r.spentTokens).toBe(17);
    expect(r.flaggedIds).toEqual([]);
  });

  it('uses integer cross multiplication, not floating point ratios', () => {
    // 700*6 = 4200 < 690*7 = 4830, so B wins despite a smaller raw credit.
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 700, tokenCost: 7 }),
      item({ id: 'B', creditMilli: 690, tokenCost: 6 }),
    ]));
    expect(r.selectedIds).toEqual(['B', 'A']);
  });

  it('breaks ties deterministically by id', () => {
    const r = budgetedSelection(base([
      item({ id: 'Z', creditMilli: 500, tokenCost: 5 }),
      item({ id: 'A', creditMilli: 500, tokenCost: 5 }),
    ]));
    expect(r.selectedIds).toEqual(['A', 'Z']);
  });

  it('treats the budget as a ceiling, not a quota to fill', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 900, tokenCost: 6 }),
      item({ id: 'B', creditMilli: 800, tokenCost: 5 }),
      item({ id: 'C', creditMilli: 100, tokenCost: 1 }),
    ], { budgetTokens: 6 }));
    expect(r.selectedIds).toEqual(['B', 'C']);
    expect(r.spentTokens).toBe(6);
    expect(r.reason).toBe('clean');
  });

  it('excludes candidates below the credit threshold', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 600 }),
      item({ id: 'B', creditMilli: 400 }),
    ], { minCreditPermille: 500 }));
    expect(r.selectedIds).toEqual(['A']);
    expect(r.flaggedIds).toEqual(['B']);
  });

  it('never spends more than the budget', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 900, tokenCost: 4 }),
      item({ id: 'B', creditMilli: 800, tokenCost: 4 }),
    ], { budgetTokens: 5 }));
    expect(r.selectedIds).toHaveLength(1);
    expect(r.spentTokens).toBeLessThanOrEqual(5);
  });
});

describe('budgetedSelection - iterative rescoring (redundancy penalty)', () => {
  it('reduces a candidate credit once a same-group item is selected', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 800, group: 'g', overlapMilli: 500 }),
      item({ id: 'B', creditMilli: 700, group: 'g', overlapMilli: 500 }),
    ]));
    expect(r.selectedIds).toEqual(['A', 'B']);
    expect(r.selections[1]?.effCreditMilli).toBe(200);
  });

  it('can push a defeated candidate below the threshold', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 800, group: 'g', overlapMilli: 500 }),
      item({ id: 'B', creditMilli: 700, group: 'g', overlapMilli: 500 }),
    ], { minCreditPermille: 300 }));
    expect(r.selectedIds).toEqual(['A']);
    expect(r.flaggedIds).toEqual(['B']);
  });

  it('does not penalize a different group', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 800, group: 'g1', overlapMilli: 500 }),
      item({ id: 'B', creditMilli: 700, group: 'g2', overlapMilli: 500 }),
    ]));
    expect(r.selectedIds).toEqual(['A', 'B']);
    expect(r.selections[1]?.effCreditMilli).toBe(700);
  });

  it('clamps a fully discounted credit to zero', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 800, group: 'g', overlapMilli: 1000 }),
      item({ id: 'B', creditMilli: 700, group: 'g', overlapMilli: 1000 }),
    ]));
    expect(r.selectedIds).toEqual(['A']);
    expect(r.selections[1]).toBeUndefined();
  });
});

describe('budgetedSelection - verdicts and fail-closed behavior', () => {
  it('admits a normal selection', () => {
    const r = budgetedSelection(base([item({ id: 'A', creditMilli: 700 })]));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
  });

  it('quarantines when nothing clears the threshold', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 100 }),
      item({ id: 'B', creditMilli: 200 }),
    ], { minCreditPermille: 500 }));
    expect(r.verdict).toBe('quarantine');
    expect(r.selectedIds).toEqual([]);
    expect(r.flaggedIds).toEqual(['A', 'B']);
  });

  it('fails closed to unresolved when a credit reading is unresolved', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 900 }),
      item({ id: 'B', creditValid: 'unresolved' }),
    ]));
    expect(r.verdict).toBe('unresolved');
    expect(r.reason).toBe('unresolved');
    expect(r.selectedIds).toEqual([]);
    expect(r.flaggedIds).toEqual(['A', 'B']);
  });

  it('isolates a failed credit reading but still selects the rest', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 900 }),
      item({ id: 'B', creditValid: 'fail' }),
    ]));
    expect(r.verdict).toBe('admit');
    expect(r.selectedIds).toEqual(['A']);
    expect(r.flaggedIds).toEqual(['B']);
    expect(r.unresolvedIds).toEqual([]);
  });

  it('admits the empty set without manufacturing a suppression', () => {
    const r = budgetedSelection(base([]));
    expect(r.verdict).toBe('admit');
    expect(r.selectedIds).toEqual([]);
    expect(r.flaggedIds).toEqual([]);
  });
});

describe('budgetedSelection - relevance is recalled, never scored', () => {
  it('does not let a high-relevance low-credit item into the selection', () => {
    const r = budgetedSelection(base([
      item({ id: 'A', creditMilli: 100, relevanceMilli: 1000 }),
      item({ id: 'B', creditMilli: 800, relevanceMilli: 0 }),
    ]));
    expect(r.selectedIds).toEqual(['B', 'A']);
    expect(r.selections[0]?.id).toBe('B');
    expect(r.relevanceIgnored).toBe(true);
  });
});

describe('budgetedSelection - ablations quantify each MemCredit decision', () => {
  it('no-rescore exposes a candidate that the redundancy penalty had removed', () => {
    const input = base([
      item({ id: 'A', creditMilli: 800, group: 'g', overlapMilli: 500 }),
      item({ id: 'B', creditMilli: 700, group: 'g', overlapMilli: 500 }),
    ], {
      minCreditPermille: 300,
      ablations: [{ id: 'ab-no-rescore', remove: 'no-rescore' }],
    });
    const r = budgetedSelection(input);
    expect(r.selectedIds).toEqual(['A']);
    expect(r.ablations[0]?.afterSelectedIds).toEqual(['A', 'B']);
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('blend-relevance lets a high-relevance low-credit item win (the -5.97pp trap)', () => {
    const input = base([
      item({ id: 'A', creditMilli: 900, relevanceMilli: 0 }),
      item({ id: 'B', creditMilli: 100, relevanceMilli: 1000 }),
    ], {
      budgetTokens: 1,
      ablations: [{ id: 'ab-blend', remove: 'blend-relevance' }],
    });
    const r = budgetedSelection(input);
    expect(r.selectedIds).toEqual(['A']);
    expect(r.ablations[0]?.afterSelectedIds).toEqual(['B']);
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('fill-budget admits below-threshold items when the ceiling is treated as a quota', () => {
    const input = base([
      item({ id: 'A', creditMilli: 600 }),
      item({ id: 'B', creditMilli: 400 }),
      item({ id: 'C', creditMilli: 100 }),
    ], {
      minCreditPermille: 500,
      ablations: [{ id: 'ab-fill', remove: 'fill-budget' }],
    });
    const r = budgetedSelection(input);
    expect(r.selectedIds).toEqual(['A']);
    expect(r.ablations[0]?.afterSelectedIds).toEqual(['A', 'B', 'C']);
    expect(r.ablations[0]?.afterSpentTokens).toBe(3);
    expect(r.ablations[0]?.changed).toBe(true);
  });

  it('marks an ablation unchanged when the outcome is identical', () => {
    const input = base([item({ id: 'A', creditMilli: 900 })], {
      ablations: [{ id: 'ab-same', remove: 'no-rescore' }],
    });
    const r = budgetedSelection(input);
    expect(r.ablations[0]?.changed).toBe(false);
  });
});

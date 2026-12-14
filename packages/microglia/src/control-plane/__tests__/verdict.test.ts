/**
 * The verdict rule, tested on its own inputs.
 *
 * `decide` is separated from `compareRuns` so that the four states can be reached without building a
 * corpus for each: the interesting cases (an interval that is exactly zero-wide and sits below zero, a
 * comparison that is clean but inconclusive) are arithmetic, and a test that had to construct them
 * through a dataset would be testing the dataset.
 */
import { describe, expect, it } from 'vitest';
import { decide, decisionOf, rateOf } from '../verdict.js';

describe('the four states', () => {
  it('refuses to draw a verdict from a comparison it has already refused', () => {
    expect(decide(['dataset-revision'], 0.9, 0.5, 1, 0, 9)).toBe('INCONCLUSIVE');
  });

  it('reads a strictly positive interval as an improvement', () => {
    expect(decide([], 0.2, 0.01, 0.4, 2, 12)).toBe('IMPROVEMENT');
  });

  it('reads a strictly negative interval as a regression, including one that touches zero nowhere', () => {
    expect(decide([], -0.3, -0.5, -0.01, 12, 2)).toBe('REGRESSION');
  });

  it('reads two arms that agree case for case as a pass', () => {
    expect(decide([], 0, 0, 0, 0, 0)).toBe('PASS');
  });

  it('refuses to call a moved point estimate with a spanning interval anything but inconclusive', () => {
    // This is the case the whole rule exists for: +8pp, and the interval crosses zero.
    expect(decide([], 0.08, -0.02, 0.19, 3, 11)).toBe('INCONCLUSIVE');
  });

  it('does not call a discordant comparison a pass even when the two totals are equal', () => {
    expect(decide([], 0, -0.1, 0.1, 4, 4)).toBe('INCONCLUSIVE');
  });
});

describe('the decision a host acts on', () => {
  it('admits what improved or held, withholds a regression, and defers the rest', () => {
    expect(decisionOf('IMPROVEMENT')).toBe('admit');
    expect(decisionOf('PASS')).toBe('admit');
    expect(decisionOf('REGRESSION')).toBe('withhold');
    expect(decisionOf('INCONCLUSIVE')).toBe('unresolved');
  });

  it('rates an empty arm at zero rather than at NaN', () => {
    expect(rateOf([])).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  REVERT_DELTA_BAR_PP,
  REVERT_P_BAR,
  REVERT_SAMPLE_FLOOR,
  type PairedReading,
  revertRule,
} from '../l4-revert.js';

/**
 * The R45 revert rule is a governance invariant, not an interpretation. It was
 * registered in prereg/R45-admission.md and re-stated unchanged in R46, R47 and
 * R48: "If l4-paired is significantly negative, OR falls below -5pp with a
 * served pack, revert on the reading, not on the explanation."
 *
 * `l4-paired` is the gate in l4-pair.ts that pairs the memory arm against the
 * memory-free reference arm inside ONE dispatch. It is NOT the cross-run delta
 * between two memory arms, which measures a treatment's contribution. The
 * offline R48 verifier once bound this rule to the cross-run delta and wrongly
 * reported `revert=false`; the audit record 34.35 records that defect. These tests encode
 * the rule against real committed readings so a future verifier cannot repeat
 * the mistake, and the function's type rejects a cross-run reading outright.
 */
const FIXTURE = join(process.cwd(), 'eval/fixtures/tau2-l4-paired-readings.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
  readonly description: string;
  readonly readings: readonly {
    readonly id: string;
    readonly run: string;
    readonly artefact: string;
    readonly l4Paired: PairedReading;
    readonly servedPacks: number;
    readonly expected: { readonly fires: boolean; readonly branch: string };
  }[];
};

const within = (deltaPp: number, p: number, paired = 50): PairedReading => ({
  scope: 'within-run',
  deltaPp,
  p,
  paired,
});

const cross = (deltaPp: number, p: number, paired = 50): PairedReading => ({
  scope: 'cross-run',
  deltaPp,
  p,
  paired,
});

describe('revertRule — the registered R45 invariant', () => {
  it('exports the two registered thresholds', () => {
    expect(REVERT_DELTA_BAR_PP).toBe(-5);
    expect(REVERT_P_BAR).toBe(0.05);
  });

  it('reproduces every real committed reading exactly', () => {
    // R49 (-4.00pp at p=0.6875 with 949 served packs) joined the fixture with
    // R50: it is the reading that fires neither branch, and the one that made
    // the old `delta >= 0 && p < 0.05` gate unreachable.
    expect(fixture.readings).toHaveLength(3);
    for (const row of fixture.readings) {
      const verdict = revertRule(row.l4Paired, row.servedPacks);
      expect({ id: row.id, fires: verdict.fires }, row.id).toEqual({
        id: row.id,
        fires: row.expected.fires,
      });
      expect(verdict.branch, row.id).toBe(row.expected.branch);
    }
  });

  it('R47 +12pp does not fire on either branch', () => {
    const r47 = fixture.readings.find((r) => r.id === 'R47')!;
    const v = revertRule(r47.l4Paired, r47.servedPacks);
    expect(v.fires).toBe(false);
    expect(v.branch).toBe('clear');
  });

  it('R48 -6pp with 965 served packs is withheld: no interval was recorded to resolve the bar', () => {
    // R311: absence of an interval is "not resolved", not a licence to fire on the point estimate. The
    // reading is kept and named `below-bar-under-powered`; the significant branch is where an unresolvable
    // row may still revert, and R48's p is 0.4531.
    const r48 = fixture.readings.find((r) => r.id === 'R48')!;
    const v = revertRule(r48.l4Paired, r48.servedPacks);
    expect(v.fires).toBe(false);
    expect(v.branch).toBe('below-bar-under-powered');
    expect(r48.l4Paired.p).toBeGreaterThan(REVERT_P_BAR);
    expect(v.reason).toMatch(/served/i);
    expect(v.reason).toMatch(/not estimated/);
  });

  it('fires on the significant-negative branch for a negative delta at p < 0.05', () => {
    const v = revertRule(within(-2, 0.01), 1491);
    expect(v.fires).toBe(true);
    expect(v.branch).toBe('significantly-negative');
  });

  it('does not fire for a positive delta at p < 0.05', () => {
    const v = revertRule(within(2, 0.01), 1491);
    expect(v.fires).toBe(false);
  });

  it('does not fire for a non-significant negative delta above the -5pp bar', () => {
    const v = revertRule(within(-4, 0.45), 1491);
    expect(v.fires).toBe(false);
    expect(v.branch).toBe('clear');
  });

  it('the -5pp bar is strict: exactly -5 does not fire the below-bar branch', () => {
    const v = revertRule(within(-5, 0.45), 1491);
    expect(v.fires).toBe(false);
  });

  it('the p bar is strict: exactly 0.05 does not fire the significant branch', () => {
    const v = revertRule(within(-2, 0.05), 1491);
    expect(v.fires).toBe(false);
  });

  it('a served pack is required for the below-bar branch', () => {
    const v = revertRule(within(-6, 0.45), 0);
    expect(v.fires).toBe(false);
    expect(v.branch).toBe('clear');
  });

  it('significant-negative branch fires even with zero served packs', () => {
    const v = revertRule(within(-2, 0.01), 0);
    expect(v.fires).toBe(true);
    expect(v.branch).toBe('significantly-negative');
  });

  it('refuses a cross-run reading instead of silently grading it', () => {
    expect(() => revertRule(cross(-4, 0.6875), 965)).toThrow(/cross-run/i);
    expect(() => revertRule(cross(-6, 0.01), 965)).toThrow(/cross-run/i);
  });

  it('refuses a non-finite or out-of-range reading', () => {
    expect(() => revertRule(within(Number.NaN, 0.4), 965)).toThrow(/finite/i);
    expect(() => revertRule(within(-6, 1.5), 965)).toThrow(/range/i);
    expect(() => revertRule(within(-6, -0.1), 965)).toThrow(/range/i);
    expect(() => revertRule(within(-6, 0.4), -1)).toThrow(/served/i);
    expect(() => revertRule(within(-6, 0.4), Number.NaN)).toThrow(/served/i);
  });

  it('a zero paired count is not a reading', () => {
    expect(() => revertRule(within(-6, 0.4, 0), 965)).toThrow(/paired/i);
  });
});

/**
 * R309's amendment: the below-bar branch now needs a sample that could have resolved the bar.
 *
 * The reading that bought this is R308's: `selection` at -8.33pp over 24 paired tasks, whose own
 * bootstrap interval was roughly ±21pp. The rule fired, so a mechanism whose interval straddled zero was
 * recorded as a harm — and 0.01pp was the difference between that and a `clear`.
 */
describe('the below-bar branch and the sample it rests on', () => {
  const withInterval = (deltaPp: number, ciHighPp: number, paired: number): PairedReading => ({
    scope: 'within-run',
    deltaPp,
    p: 0.3,
    paired,
    ciHighPp,
  });

  it('exports the floor as part of the rule rather than as a number at a call site', () => {
    expect(REVERT_SAMPLE_FLOOR).toBe(40);
  });

  it('withholds the revert on the R308 reading: below the bar, under the floor, interval over zero', () => {
    const verdict = revertRule(withInterval(-8.33, 12.5, 24), 24);
    expect(verdict.fires).toBe(false);
    expect(verdict.branch).toBe('below-bar-under-powered');
    // Both facts are in the sentence: an artefact that said only "did not fire" would be read as a pass.
    expect(verdict.reason).toMatch(/n=24 is under the 40-task floor/);
    expect(verdict.reason).toMatch(/the interval \(12.50pp\)/);
    expect(verdict.reason).toMatch(/could not resolve the bar/);
  });

  it('fires when the interval ends below zero and the pair is at the floor', () => {
    // R311: both resolutions are required. An interval below zero at the floor fires and names both facts.
    const verdict = revertRule(withInterval(-8.33, -1.2, 40), 24);
    expect(verdict.fires).toBe(true);
    expect(verdict.branch).toBe('below-bar-with-served-pack');
    expect(verdict.reason).toMatch(/ends at -1.20pp/);
    expect(verdict.reason).toMatch(/n=40 is at or above the 40-task floor/);
  });

  it('withholds when the interval ends below zero but the pair is under the floor', () => {
    const verdict = revertRule(withInterval(-8.33, -1.2, 24), 24);
    expect(verdict.fires).toBe(false);
    expect(verdict.branch).toBe('below-bar-under-powered');
    expect(verdict.reason).toMatch(/ends at -1.20pp, below zero/);
    expect(verdict.reason).toMatch(/n=24 is under the 40-task floor/);
  });

  it('withholds at the floor when no interval was recorded', () => {
    // A point estimate alone is not resolved harm, whatever the count: R311 registered this after R310's
    // same-store reading graded HARM through the count while its interval contained zero.
    const verdict = revertRule(within(-6, 0.45, REVERT_SAMPLE_FLOOR), 949);
    expect(verdict.fires).toBe(false);
    expect(verdict.branch).toBe('below-bar-under-powered');
    expect(verdict.reason).toMatch(/n=40 is at or above the 40-task floor/);
    expect(verdict.reason).toMatch(/not estimated/);
  });

  it('withholds at the floor when the interval still contains zero, as R310 net did', () => {
    const verdict = revertRule(withInterval(-10, 2.5, 40), 40);
    expect(verdict.fires).toBe(false);
    expect(verdict.branch).toBe('below-bar-under-powered');
    expect(verdict.reason).toMatch(/n=40 is at or above the 40-task floor/);
    expect(verdict.reason).toMatch(/the interval \(2.50pp\) does not exclude zero/);
  });

  it('does not fire one task under the floor with no interval to resolve it', () => {
    const verdict = revertRule(within(-6, 0.45, REVERT_SAMPLE_FLOOR - 1), 949);
    expect(verdict.fires).toBe(false);
    expect(verdict.branch).toBe('below-bar-under-powered');
    // An unmetered interval is named as unmetered rather than reported as zero: a zero would read as an
    // interval that resolves the effect.
    expect(verdict.reason).toMatch(/not estimated/);
  });

  it('leaves the significant branch untouched: a p-value is its own resolution', () => {
    // n=10 would be under the floor, and the significant branch still fires — the amendment is about a
    // branch that quotes a delta without a precision, not about lowering any bar.
    const verdict = revertRule(within(-7, 0.001, 10), 0);
    expect(verdict.fires).toBe(true);
    expect(verdict.branch).toBe('significantly-negative');
  });

  it('refuses an interval it cannot read rather than treating it as resolved', () => {
    expect(() => revertRule(withInterval(-8, Number.NaN, 24), 24)).toThrow(/upper bound must be finite/);
    expect(() => revertRule(withInterval(-8, Number.POSITIVE_INFINITY, 24), 24)).toThrow(
      /upper bound must be finite/,
    );
  });

  it('says "clear" only when the bar was not crossed at all', () => {
    // The distinction the name is for: -4pp on a small sample is clear, and -8.33pp on a small sample is
    // not clear, it is unmeasured. Collapsing them is the defect the branch exists to prevent.
    expect(revertRule(within(-4, 0.45, 12), 949).branch).toBe('clear');
    expect(revertRule(within(-8, 0.45, 12), 949).branch).toBe('below-bar-under-powered');
  });
});

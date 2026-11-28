/**
 * Behaviour tests for R262 obsolete-competition — the assembly-time answer to "When Retrieval Is Not Enough:
 * Obsolete Facts in Agent Memory" (Poikarayil et al., NeurIPS 2026 PALM workshop, arXiv 2610.36308).
 *
 * The paper shows that retrieving the correct fact is not enough: under a frozen prompt and a fixed
 * four-statement evidence set, replacing one unrelated statement with an obsolete competitor (same fact,
 * lower version) drops Qwen2.5-7B from 100% to 44.6% and Qwen3-14B from 100% to 87.8%, all 50 harmful flips
 * selecting the stale value; BM25 accuracy falls 45% -> 32% as the evidence budget grows 64 -> 512 tokens
 * even though the newest statement is in every retrieved set. The authors stop short of a complete algorithm
 * and recommend retiring / down-weighting / marking superseded facts inactive. This gate implements exactly
 * that recommendation at assembly time, with the published rates registered as constants, never scored.
 *
 * Three falsifiable boundaries are pinned: a competitor is only a same-factKey lower-serial statement (an
 * unrelated statement on a different factKey is harmless noise), supersession is strict `>` (equal serial
 * is safe), and the gold-assisted audit flag `latestPresent` is inert (retrieving the latest does not excuse
 * the competitor). The superseder is searched in the whole store, not just the window: invalidation is
 * non-local, as in R261.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  obsoleteCompetition,
  OBSOLETE_RATES_MILLI,
  OBSOLETE_VERDICTS,
  OBSOLETE_REASONS,
  OBSOLETE_SIGNALS,
  OBSOLETE_ABLATABLE_SIGNALS,
  type ObsoleteCompetitionInput,
} from '../obsolete-competition.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/obsolete-competition.json`, 'utf8'),
) as { cases: readonly { id: string; input: ObsoleteCompetitionInput }[] };

const inputOf = (id: string): ObsoleteCompetitionInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('obsoleteCompetition — registered vocabulary', () => {
  it('exports the closed ordered vocabularies', () => {
    expect(OBSOLETE_VERDICTS).toEqual(['retain', 'retire']);
    expect(OBSOLETE_REASONS).toEqual(['no-window', 'clean', 'superseded-stored', 'superseded-injected']);
    expect(OBSOLETE_SIGNALS).toEqual(['none', 'window', 'supersession']);
    expect(OBSOLETE_ABLATABLE_SIGNALS).toEqual(['supersession', 'window', 'locality']);
  });

  it('registers the published rates as binding-only constants', () => {
    expect(OBSOLETE_RATES_MILLI).toEqual({
      qwen25Clean: 1000,
      qwen25Competing: 446,
      qwen3Clean: 1000,
      qwen3Competing: 878,
      bm25Budget64: 450,
      bm25Budget512: 320,
      conflict64: 257,
      conflict512: 122,
      noConflict64: 1000,
      noConflict512: 885,
      harmfulStale: 1000,
      supportAudit: 1000,
    });
  });
});

describe('obsoleteCompetition — registered ladder', () => {
  it('vacuously retains an empty window', () => {
    const r = obsoleteCompetition(inputOf('empty'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('no-window');
    expect(r.decidingSignal).toBe('none');
    expect(r.statementCount).toBe(0);
    expect(r.windowCount).toBe(0);
    expect(r.injectedTokens).toBe(0);
    expect(r.freedMilli).toBe(0);
    expect(r.windowIds).toEqual([]);
  });

  it('retains a clean window with a single current statement', () => {
    const r = obsoleteCompetition(inputOf('clean-current'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('clean');
    expect(r.decidingSignal).toBe('none');
    expect(r.currentCount).toBe(1);
    expect(r.supersededCount).toBe(0);
    expect(r.retainedIds).toEqual(['s1']);
    expect(r.retiredIds).toEqual([]);
    expect(r.freedMilli).toBe(0);
    expect(r.latestPresent).toBe(true);
  });

  it('treats different factKeys as unrelated noise, not competitors (falsifiable boundary)', () => {
    const r = obsoleteCompetition(inputOf('unrelated-noise'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('clean');
    expect(r.supersededCount).toBe(0);
    expect(r.currentCount).toBe(2);
    expect(r.retiredIds).toEqual([]);
    expect(r.retainedIds).toEqual(['s1', 's2']);
  });

  it('retires an obsolete competing statement injected beside the latest (the paper A/B contrast)', () => {
    const r = obsoleteCompetition(inputOf('obsolete-injected'));
    expect(r.verdict).toBe('retire');
    expect(r.reason).toBe('superseded-injected');
    expect(r.decidingSignal).toBe('supersession');
    expect(r.statementCount).toBe(3);
    expect(r.windowCount).toBe(3);
    expect(r.currentCount).toBe(2);
    expect(r.supersededCount).toBe(1);
    expect(r.storedSupersededCount).toBe(0);
    expect(r.injectedTokens).toBe(30);
    expect(r.freedTokens).toBe(10);
    expect(r.freedMilli).toBe(333);
    expect(r.windowIds).toEqual(['s1', 's2', 's3']);
    expect(r.retainedIds).toEqual(['s2', 's3']);
    expect(r.retiredIds).toEqual(['s1']);
  });

  it('does not retire equal-serial statements on the same factKey (strict > only)', () => {
    const r = obsoleteCompetition(inputOf('strict-serial-equal'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('clean');
    expect(r.supersededCount).toBe(0);
    expect(r.currentCount).toBe(2);
    expect(r.retiredIds).toEqual([]);
  });

  it('keeps the verdict identical whether or not the gold audit says the latest is present (inert)', () => {
    const yes = obsoleteCompetition(inputOf('latest-present-inert'));
    const no = obsoleteCompetition(inputOf('latest-absent-inert'));
    expect(yes.verdict).toBe('retire');
    expect(no.verdict).toBe('retire');
    expect(yes.reason).toBe('superseded-injected');
    expect(no.reason).toBe('superseded-injected');
    expect(yes.latestPresent).toBe(true);
    expect(no.latestPresent).toBe(false);
    expect({ ...yes, id: null, latestPresent: null }).toEqual({ ...no, id: null, latestPresent: null });
  });

  it('retains when an obsolete statement exists in the store but the budget keeps it out of the window', () => {
    const r = obsoleteCompetition(inputOf('obsolete-stored-outside-window'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('superseded-stored');
    expect(r.decidingSignal).toBe('window');
    expect(r.windowCount).toBe(1);
    expect(r.supersededCount).toBe(0);
    expect(r.storedSupersededCount).toBe(1);
    expect(r.retiredIds).toEqual([]);
    expect(r.retainedIds).toEqual(['s1']);
  });

  it('retires an injected obsolete statement whose superseder was pushed out by the budget (non-local)', () => {
    const r = obsoleteCompetition(inputOf('current-pushed-out-by-budget'));
    expect(r.verdict).toBe('retire');
    expect(r.reason).toBe('superseded-injected');
    expect(r.windowCount).toBe(1);
    expect(r.currentCount).toBe(0);
    expect(r.supersededCount).toBe(1);
    expect(r.injectedTokens).toBe(90);
    expect(r.freedTokens).toBe(90);
    expect(r.freedMilli).toBe(1000);
    expect(r.retiredIds).toEqual(['s1']);
  });

  it('admits a statement whose tokens exactly fill the remaining budget (<= boundary)', () => {
    const r = obsoleteCompetition(inputOf('token-exact-boundary'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('clean');
    expect(r.windowCount).toBe(1);
    expect(r.windowIds).toEqual(['s1']);
  });

  it('excludes a statement that would exceed the budget, leaving a vacuous window', () => {
    const r = obsoleteCompetition(inputOf('token-over-boundary'));
    expect(r.verdict).toBe('retain');
    expect(r.reason).toBe('no-window');
    expect(r.statementCount).toBe(1);
    expect(r.windowCount).toBe(0);
    expect(r.windowIds).toEqual([]);
  });
});

describe('obsoleteCompetition — evidence-budget paradox', () => {
  it('a narrow budget injects only one of the two obsolete competitors', () => {
    const r = obsoleteCompetition(inputOf('budget-narrow'));
    expect(r.verdict).toBe('retire');
    expect(r.windowCount).toBe(2);
    expect(r.windowIds).toEqual(['s1', 's2']);
    expect(r.supersededCount).toBe(1);
    expect(r.storedSupersededCount).toBe(1);
    expect(r.injectedTokens).toBe(20);
    expect(r.freedTokens).toBe(10);
    expect(r.retiredIds).toEqual(['s1']);
  });

  it('a wider budget injects both obsolete competitors — more evidence, more injected competition', () => {
    const narrow = obsoleteCompetition(inputOf('budget-narrow'));
    const wide = obsoleteCompetition(inputOf('budget-wide'));
    expect(wide.verdict).toBe('retire');
    expect(wide.windowCount).toBe(4);
    expect(wide.supersededCount).toBe(2);
    expect(wide.storedSupersededCount).toBe(0);
    expect(wide.injectedTokens).toBe(40);
    expect(wide.freedTokens).toBe(20);
    expect(wide.retiredIds).toEqual(['s1', 's3']);
    expect(wide.supersededCount).toBeGreaterThan(narrow.supersededCount);
  });
});

describe('obsoleteCompetition — single-signal ablations', () => {
  it('ablating supersession recognition flips retire -> retain', () => {
    const r = obsoleteCompetition(inputOf('ablation-supersession'));
    expect(r.verdict).toBe('retire');
    expect(r.ablations).toEqual([
      {
        id: 'a-supersession',
        removedSignal: 'supersession',
        beforeVerdict: 'retire',
        afterVerdict: 'retain',
        changed: true,
      },
    ]);
  });

  it('ablating the budget window flips retain -> retire (the stored competitor now enters)', () => {
    const r = obsoleteCompetition(inputOf('ablation-window'));
    expect(r.verdict).toBe('retain');
    expect(r.ablations).toEqual([
      {
        id: 'a-window',
        removedSignal: 'window',
        beforeVerdict: 'retain',
        afterVerdict: 'retire',
        changed: true,
      },
    ]);
  });

  it('ablating non-locality flips retire -> retain (the pushed-out superseder no longer counts)', () => {
    const r = obsoleteCompetition(inputOf('ablation-locality'));
    expect(r.verdict).toBe('retire');
    expect(r.ablations).toEqual([
      {
        id: 'a-locality',
        removedSignal: 'locality',
        beforeVerdict: 'retire',
        afterVerdict: 'retain',
        changed: true,
      },
    ]);
  });
});

describe('obsoleteCompetition — input guards', () => {
  it('refuses a blank id', () => {
    expect(() => obsoleteCompetition({ ...inputOf('clean-current'), id: '  ' })).toThrow();
  });

  it('refuses a non-array statements field', () => {
    expect(() => obsoleteCompetition({ ...inputOf('clean-current'), statements: 'nope' as never })).toThrow();
  });

  it('refuses a malformed statement', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      statements: [null as never],
    })).toThrow();
  });

  it('refuses a blank factKey', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      statements: [{ id: 'x', factKey: '  ', serial: 1, tokens: 5 }],
    })).toThrow();
  });

  it('refuses a non-boolean latestPresent', () => {
    expect(() => obsoleteCompetition({ ...inputOf('clean-current'), latestPresent: 'yes' as never })).toThrow();
  });

  it('refuses a non-array ablations field', () => {
    expect(() => obsoleteCompetition({ ...inputOf('clean-current'), ablations: 'nope' as never })).toThrow();
  });

  it('refuses a malformed ablation', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      ablations: [null as never],
    })).toThrow();
  });

  it('refuses a negative budget', () => {
    expect(() => obsoleteCompetition({ ...inputOf('clean-current'), budgetTokens: -1 })).toThrow();
  });

  it('refuses a non-positive token count', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      statements: [{ id: 'x', factKey: 'f', serial: 0, tokens: 0 }],
    })).toThrow();
  });

  it('refuses a negative serial', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      statements: [{ id: 'x', factKey: 'f', serial: -1, tokens: 5 }],
    })).toThrow();
  });

  it('refuses a duplicate statement id', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      statements: [
        { id: 'x', factKey: 'f', serial: 1, tokens: 5 },
        { id: 'x', factKey: 'g', serial: 1, tokens: 5 },
      ],
    })).toThrow();
  });

  it('refuses an unknown ablation signal', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      ablations: [{ id: 'a', removedSignal: 'bogus' as never }],
    })).toThrow();
  });

  it('refuses a duplicate ablation id', () => {
    expect(() => obsoleteCompetition({
      ...inputOf('clean-current'),
      ablations: [
        { id: 'a', removedSignal: 'window' },
        { id: 'a', removedSignal: 'supersession' },
      ],
    })).toThrow();
  });
});

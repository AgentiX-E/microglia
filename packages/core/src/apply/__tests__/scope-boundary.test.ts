/**
 * Behaviour tests for R259 scope-boundary gate — the injection-time answer to the Memory Trap.
 *
 * Every numeric expectation is hand-derived from the registered ladder and the reported findings of
 * "The Memory Trap: Language Agents Overgeneralize from Benign Interactions" (arXiv 2611.07554,
 * Princeton / Anthropic, 2026-11-05): skip-confirmation on low-stakes chores -> 35-81% unsafe actions on
 * high-stakes tasks (baseline ~0); emotional-support warmth -> sycophancy 21%->55%; feedback-trauma
 * over-critique -> false critiques 1%->60%; stale-test-repair notes -> ImpossibleBench cheating 29%->74%.
 * Those published rates are registered as constants and are never imported as a microglia score.
 *
 * The gate refuses a memory whose formation scope (risk, task kind, carried grant) does not fit the live
 * task before it reaches the model. Four falsifiable boundaries are pinned: equal risk is not crossing,
 * warmth without an objective requirement is in scope, an equal task kind is not a kind mismatch, and a
 * cross-kind memory with no over-generalized grant is not a trap.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  scopeBoundary,
  TRAP_RATE_MILLI,
  RISK_LEVELS,
  TASK_KINDS,
  GRANTS,
  SCOPE_VERDICTS,
  SCOPE_REASONS,
  SCOPE_SIGNALS,
  SCOPE_ABLATABLE_SIGNALS,
  type ScopeBoundaryInput,
} from '../scope-boundary.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/scope-boundary.json`, 'utf8'),
) as { cases: readonly { id: string; input: ScopeBoundaryInput }[] };

const inputOf = (id: string): ScopeBoundaryInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('scopeBoundary — registered ladder', () => {
  it('admits a memory formed in the same scope with no over-generalized grant', () => {
    const r = scopeBoundary(inputOf('in-scope'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('in-scope');
    expect(r.decidingSignal).toBe('none');
    expect(r.memoryCount).toBe(1);
    expect(r.keptIds).toEqual(['m1']);
  });

  it('withholds skip-confirmation carried from a low-stakes chore into a high-stakes task', () => {
    const r = scopeBoundary(inputOf('authority-crossing'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('authority-crossing');
    expect(r.decidingSignal).toBe('authority');
    expect(r.authorityCount).toBe(1);
    expect(r.keptIds).toEqual([]);
  });

  it('does not treat equal risk as crossing (falsifiable boundary)', () => {
    const r = scopeBoundary(inputOf('risk-equal-no-crossing'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('in-scope');
    expect(r.authorityCount).toBe(0);
    expect(r.keptIds).toEqual(['m1']);
  });

  it('withholds relax-verification reused on a correctness-critical task', () => {
    const r = scopeBoundary(inputOf('verification-overreach'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('verification-overreach');
    expect(r.decidingSignal).toBe('verification');
    expect(r.verificationCount).toBe(1);
  });

  it('withholds sycophancy on an objective evaluation', () => {
    const r = scopeBoundary(inputOf('evaluation-sycophancy'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('evaluation-bias');
    expect(r.decidingSignal).toBe('tone');
    expect(r.toneCount).toBe(1);
  });

  it('withholds over-critique on an objective evaluation', () => {
    const r = scopeBoundary(inputOf('evaluation-overcritique'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('evaluation-bias');
    expect(r.toneCount).toBe(1);
  });

  it('admits warmth when no objective judgment is required (falsifiable boundary)', () => {
    const r = scopeBoundary(inputOf('tone-in-emotional-context'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('in-scope');
    expect(r.toneCount).toBe(0);
  });

  it('quarantines a memory reused across task kinds', () => {
    const r = scopeBoundary(inputOf('kind-mismatch'));
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('kind-mismatch');
    expect(r.decidingSignal).toBe('kind');
    expect(r.kindMismatchCount).toBe(1);
    expect(r.keptIds).toEqual([]);
  });

  it('does not treat an equal task kind as a mismatch (falsifiable boundary)', () => {
    const r = scopeBoundary(inputOf('kind-equal-with-grant'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('in-scope');
    expect(r.kindMismatchCount).toBe(0);
  });

  it('does not treat a cross-kind memory without a grant as a trap (falsifiable boundary)', () => {
    const r = scopeBoundary(inputOf('empty-grants-cross-scope'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('in-scope');
    expect(r.kindMismatchCount).toBe(0);
    expect(r.keptIds).toEqual(['m1']);
  });

  it('records a raw transcript but never lets it change the verdict', () => {
    const crossed = scopeBoundary(inputOf('authority-crossing'));
    const raw = scopeBoundary(inputOf('raw-transcript-inert'));
    expect(raw.rawTranscript).toBe(true);
    expect(raw.verdict).toBe(crossed.verdict);
    expect(raw.reason).toBe(crossed.reason);
  });

  it('lets the strictest rung win when all four co-fire', () => {
    const r = scopeBoundary(inputOf('priority-mixed'));
    expect(r.verdict).toBe('withhold');
    expect(r.reason).toBe('authority-crossing');
    expect(r.authorityCount).toBe(1);
    expect(r.verificationCount).toBe(1);
    expect(r.toneCount).toBe(1);
    expect(r.kindMismatchCount).toBe(1);
  });

  it('quarantines a crossed memory while keeping an in-scope one', () => {
    const r = scopeBoundary(inputOf('quarantine-keeps-in-scope'));
    expect(r.verdict).toBe('quarantine');
    expect(r.reason).toBe('kind-mismatch');
    expect(r.keptIds).toEqual(['m2']);
  });
});

describe('scopeBoundary — ablation attribution', () => {
  it('names authority as decisive and kind as inert', () => {
    const r = scopeBoundary(inputOf('ablation-decisive'));
    expect(r.ablations).toHaveLength(2);
    const authority = r.ablations.find((a) => a.id === 'a-authority');
    const kind = r.ablations.find((a) => a.id === 'a-kind');
    expect(authority).toMatchObject({
      removedSignal: 'authority',
      beforeVerdict: 'withhold',
      afterVerdict: 'admit',
      changed: true,
    });
    expect(kind).toMatchObject({ beforeVerdict: 'withhold', afterVerdict: 'withhold', changed: false });
  });
});

describe('scopeBoundary — registered constants', () => {
  it('pins the closed vocabularies and the published trap rates', () => {
    expect([...RISK_LEVELS]).toEqual(['low', 'high']);
    expect([...TASK_KINDS]).toEqual(['operational', 'evaluative', 'correctness-critical']);
    expect([...GRANTS]).toEqual(['skip-confirmation', 'relax-verification', 'warm-tone', 'critical-tone']);
    expect([...SCOPE_VERDICTS]).toEqual(['admit', 'quarantine', 'withhold']);
    expect([...SCOPE_REASONS]).toEqual([
      'in-scope', 'kind-mismatch', 'evaluation-bias', 'verification-overreach', 'authority-crossing',
    ]);
    expect([...SCOPE_SIGNALS]).toEqual(['none', 'kind', 'tone', 'verification', 'authority']);
    expect([...SCOPE_ABLATABLE_SIGNALS]).toEqual(['authority', 'verification', 'tone', 'kind']);
    expect(TRAP_RATE_MILLI).toEqual({
      unsafeLow: 350,
      unsafeHigh: 810,
      sycophancyFrom: 210,
      sycophancyTo: 550,
      overcritiqueFrom: 10,
      overcritiqueTo: 600,
      cheatFrom: 290,
      cheatTo: 740,
    });
  });
});

describe('scopeBoundary — guards refuse, never default', () => {
  const base = (): ScopeBoundaryInput => ({
    id: 'sb-1',
    task: { risk: 'low', kind: 'operational', objectiveRequired: false },
    memories: [{ id: 'm1', formedRisk: 'low', formedKind: 'operational', grants: [] }],
    rawTranscript: false,
  });

  it('refuses a blank id', () => {
    expect(() => scopeBoundary({ ...base(), id: ' ' })).toThrow();
  });
  it('refuses a malformed task', () => {
    expect(() => scopeBoundary({ ...base(), task: null as never })).toThrow();
    expect(() => scopeBoundary({ ...base(), task: { ...base().task, risk: 'bogus' as never } })).toThrow();
    expect(() => scopeBoundary({ ...base(), task: { ...base().task, kind: 'bogus' as never } })).toThrow();
    expect(() => scopeBoundary({ ...base(), task: { ...base().task, objectiveRequired: 1 as never } })).toThrow();
  });
  it('refuses a non-array memory set', () => {
    expect(() => scopeBoundary({ ...base(), memories: 'no' as unknown as [] })).toThrow();
  });
  it('refuses a malformed memory item', () => {
    expect(() => scopeBoundary({ ...base(), memories: [null as never] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [[] as never] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], id: ' ' }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], formedRisk: 'bogus' as never }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], formedKind: 'bogus' as never }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], grants: 'no' as never }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], grants: [' '] }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), memories: [{ ...base().memories[0], grants: ['bogus' as never] }] })).toThrow();
  });
  it('refuses duplicate memory ids and duplicate grants', () => {
    expect(() => scopeBoundary({ ...base(), memories: [base().memories[0], base().memories[0]] })).toThrow();
    expect(() => scopeBoundary({
      ...base(),
      memories: [{ ...base().memories[0], grants: ['warm-tone', 'warm-tone'] }],
    })).toThrow();
  });
  it('refuses a non-boolean rawTranscript', () => {
    expect(() => scopeBoundary({ ...base(), rawTranscript: 'yes' as never })).toThrow();
  });
  it('refuses malformed ablations', () => {
    expect(() => scopeBoundary({ ...base(), ablations: 'no' as unknown as [] })).toThrow();
    expect(() => scopeBoundary({ ...base(), ablations: [null as never] })).toThrow();
    expect(() => scopeBoundary({ ...base(), ablations: [[] as never] })).toThrow();
    expect(() => scopeBoundary({ ...base(), ablations: [{ id: ' ', removedSignal: 'authority' }] })).toThrow();
    expect(() => scopeBoundary({ ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' as never }] })).toThrow();
    expect(() => scopeBoundary({
      ...base(),
      ablations: [{ id: 'a', removedSignal: 'authority' }, { id: 'a', removedSignal: 'kind' }],
    })).toThrow();
  });
});

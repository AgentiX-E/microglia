/**
 * Behaviour tests for R261 dependency-tethered memory — the read-time withdrawal answer to Tether.
 *
 * Every numeric expectation is hand-derived from the registered ladder and the reported findings of
 * "Memories That Outlive Their Reasons: Dependency-Tethered Memory for Tool-Using LLM Agents"
 * (Wang et al., USQ / SUSTech; arXiv 2610.25123, 2026-10-18, v2 2026-10-22): a verdict rests on premises;
 * when a signing key is revoked, a cached "library passed" verdict built on it must be withdrawn at read
 * time because the failure and the verdict never share a retrieval window. Fact memory publishes 62% of
 * upstream-failing objects, Mem0 42%, A-Mem/Graphiti 8.9%/8.7%, Tether 0.3% with 37% fewer checks.
 * Those published rates are registered as constants and are never imported as a microglia score.
 *
 * The gate is a read-time withdrawal decision: a cached verdict whose derived-from closure reaches a failed
 * or superseded version, anywhere in the store, is withdrawn (unsettled) so the host re-checks instead of
 * acting on a stale conclusion. Three falsifiable boundaries are pinned: transitive reach (a failure two or
 * more hops away still withdraws), strict version supersession (equal version is safe), and provenance guard
 * (a verdict with no captured dependencies is rechecked, not trusted). The retrieval window is inert.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  dependencyTether,
  TETHER_RATES_MILLI,
  DEPENDENCY_VERDICTS,
  DEPENDENCY_REASONS,
  DEPENDENCY_SIGNALS,
  DEPENDENCY_ABLATABLE_SIGNALS,
  type DependencyTetherInput,
} from '../dependency-tether.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/dependency-tether.json`, 'utf8'),
) as { cases: readonly { id: string; input: DependencyTetherInput }[] };

const inputOf = (id: string): DependencyTetherInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('dependencyTether — registered ladder', () => {
  it('trusts a verdict whose derived-from versions are all current', () => {
    const r = dependencyTether(inputOf('all-current'));
    expect(r.verdict).toBe('trust');
    expect(r.reason).toBe('all-current');
    expect(r.decidingSignal).toBe('none');
    expect(r.currentCount).toBe(1);
    expect(r.trustedIds).toEqual(['c1']);
    expect(r.checks).toBe(0);
  });

  it('withdraws a verdict on a directly failed dependency', () => {
    const r = dependencyTether(inputOf('dependency-failed'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-failed');
    expect(r.decidingSignal).toBe('failure');
    expect(r.failedCount).toBe(1);
    expect(r.withdrawnIds).toEqual(['c1']);
    expect(r.checks).toBe(1);
  });

  it('withdraws when the failure is two hops away (transitive reach)', () => {
    const r = dependencyTether(inputOf('transitive-failure'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-failed');
    expect(r.failedCount).toBe(1);
    expect(r.closureSize).toBe(2);
    expect(r.withdrawnIds).toEqual(['c1']);
  });

  it('withdraws a verdict whose dependency has a higher version on record', () => {
    const r = dependencyTether(inputOf('dependency-superseded'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-superseded');
    expect(r.decidingSignal).toBe('superseded');
    expect(r.supersededCount).toBe(1);
  });

  it('does not supersede on an equal version (falsifiable boundary)', () => {
    const r = dependencyTether(inputOf('version-equal-current'));
    expect(r.verdict).toBe('trust');
    expect(r.reason).toBe('all-current');
    expect(r.supersededCount).toBe(0);
  });

  it('does not taint a verdict on a different version of the same object (falsifiable boundary)', () => {
    const r = dependencyTether(inputOf('version-mismatch-failure'));
    expect(r.verdict).toBe('trust');
    expect(r.reason).toBe('all-current');
    expect(r.failedCount).toBe(0);
  });

  it('rechecks a verdict with no captured provenance (falsifiable boundary)', () => {
    const r = dependencyTether(inputOf('provenance-missing'));
    expect(r.verdict).toBe('recheck');
    expect(r.reason).toBe('provenance-missing');
    expect(r.decidingSignal).toBe('provenance');
    expect(r.missingCount).toBe(1);
    expect(r.recheckedIds).toEqual(['c1']);
    expect(r.checks).toBe(1);
  });

  it('withdraws a three-hop failure even when the failed root is absent from the window', () => {
    const r = dependencyTether(inputOf('non-local-withdrawal'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-failed');
    expect(r.closureSize).toBe(3);
    expect(r.retrievalWindow).toEqual(['grouse', 'aspen']);
  });

  it('keeps the verdict identical when the window does name the failed root (inert window)', () => {
    const nonLocal = dependencyTether(inputOf('non-local-withdrawal'));
    const windowed = dependencyTether(inputOf('window-inert'));
    expect(windowed.retrievalWindow).toContain('onyx');
    expect(windowed.verdict).toBe(nonLocal.verdict);
    expect(windowed.reason).toBe(nonLocal.reason);
    expect(windowed.withdrawnIds).toEqual(nonLocal.withdrawnIds);
    expect(windowed.closureSize).toBe(nonLocal.closureSize);
  });

  it('treats an empty candidate set as vacuous', () => {
    const r = dependencyTether(inputOf('empty'));
    expect(r.verdict).toBe('trust');
    expect(r.reason).toBe('no-candidates');
    expect(r.decidingSignal).toBe('none');
    expect(r.candidateCount).toBe(0);
    expect(r.checks).toBe(0);
    expect(r.checksSavedMilli).toBe(0);
  });

  it('lets the strictest rung win when all co-fire', () => {
    const r = dependencyTether(inputOf('priority-mixed'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-failed');
    expect(r.failedCount).toBe(1);
    expect(r.supersededCount).toBe(1);
    expect(r.missingCount).toBe(1);
    expect(r.currentCount).toBe(1);
  });

  it('partitions candidates and accounts for the checks saved over verifying everything', () => {
    const r = dependencyTether(inputOf('mixed-partition'));
    expect(r.verdict).toBe('withdraw');
    expect(r.trustedIds).toEqual(['a', 'b']);
    expect(r.recheckedIds).toEqual(['c']);
    expect(r.withdrawnIds).toEqual(['d', 'e', 'f']);
    expect(r.candidateCount).toBe(6);
    expect(r.checks).toBe(4);
    expect(r.verifyAll).toBe(6);
    expect(r.checksSavedMilli).toBe(333);
  });

  it('keeps the closure complete under a shared producer and a diamond dependency graph', () => {
    const r = dependencyTether(inputOf('shared-producer-diamond'));
    expect(r.verdict).toBe('withdraw');
    expect(r.reason).toBe('dependency-failed');
    // root@1, midA@1, midB@1, leafX@2 — each reached key counted once despite three paths to leafX.
    expect(r.closureSize).toBe(4);
    expect(r.withdrawnIds).toEqual(['c1']);
  });
});

describe('dependencyTether — ablation attribution', () => {
  it('names transitive as decisive and superseded/provenance as inert for a two-hop failure', () => {
    const r = dependencyTether(inputOf('ablation-transitive'));
    const transitive = r.ablations.find((a) => a.id === 'a-transitive');
    const superseded = r.ablations.find((a) => a.id === 'a-superseded');
    const provenance = r.ablations.find((a) => a.id === 'a-provenance');
    expect(transitive).toMatchObject({ beforeVerdict: 'withdraw', afterVerdict: 'trust', changed: true });
    expect(superseded).toMatchObject({ beforeVerdict: 'withdraw', afterVerdict: 'withdraw', changed: false });
    expect(provenance).toMatchObject({ beforeVerdict: 'withdraw', afterVerdict: 'withdraw', changed: false });
  });

  it('names superseded as decisive for a stale version', () => {
    const r = dependencyTether(inputOf('ablation-superseded'));
    const superseded = r.ablations.find((a) => a.id === 'a-superseded');
    const transitive = r.ablations.find((a) => a.id === 'a-transitive');
    expect(superseded).toMatchObject({ beforeVerdict: 'withdraw', afterVerdict: 'trust', changed: true });
    expect(transitive).toMatchObject({ beforeVerdict: 'withdraw', afterVerdict: 'withdraw', changed: false });
  });

  it('names provenance as decisive for an uncaptured verdict', () => {
    const r = dependencyTether(inputOf('ablation-provenance'));
    const provenance = r.ablations.find((a) => a.id === 'a-provenance');
    expect(provenance).toMatchObject({ beforeVerdict: 'recheck', afterVerdict: 'trust', changed: true });
  });
});

describe('dependencyTether — registered constants', () => {
  it('pins the closed vocabularies and the published findings', () => {
    expect([...DEPENDENCY_VERDICTS]).toEqual(['trust', 'recheck', 'withdraw']);
    expect([...DEPENDENCY_REASONS]).toEqual([
      'no-candidates', 'all-current', 'provenance-missing', 'dependency-superseded', 'dependency-failed',
    ]);
    expect([...DEPENDENCY_SIGNALS]).toEqual(['none', 'provenance', 'superseded', 'failure']);
    expect([...DEPENDENCY_ABLATABLE_SIGNALS]).toEqual(['transitive', 'superseded', 'provenance']);
    expect(TETHER_RATES_MILLI).toEqual({
      factMemory: 620,
      mem0: 420,
      aMem: 89,
      graphiti: 87,
      tether: 3,
      checksSaved: 370,
      flushOverhead: 320,
      splitLow: 94,
      splitHigh: 221,
      aMemChecks: 860,
      graphitiChecks: 830,
      mem0Checks: 500,
    });
  });
});

describe('dependencyTether — guards refuse, never default', () => {
  const base = (): DependencyTetherInput => ({
    id: 'dt-1',
    candidates: [{ id: 'c1', derivedFrom: [{ object: 'lib', version: 2 }] }],
    derivations: [],
    failures: [],
    latest: [],
    retrievalWindow: [],
  });

  it('refuses a blank id', () => {
    expect(() => dependencyTether({ ...base(), id: ' ' })).toThrow();
  });
  it('refuses a non-array candidates/derivations/failures/latest/window', () => {
    expect(() => dependencyTether({ ...base(), candidates: 'no' as never })).toThrow();
    expect(() => dependencyTether({ ...base(), derivations: 'no' as never })).toThrow();
    expect(() => dependencyTether({ ...base(), failures: 'no' as never })).toThrow();
    expect(() => dependencyTether({ ...base(), latest: 'no' as never })).toThrow();
    expect(() => dependencyTether({ ...base(), retrievalWindow: 'no' as never })).toThrow();
  });
  it('refuses a malformed candidate or version key', () => {
    expect(() => dependencyTether({ ...base(), candidates: [null as never] })).toThrow();
    expect(() => dependencyTether({ ...base(), candidates: [{ id: ' ', derivedFrom: [] }] })).toThrow();
    expect(() => dependencyTether({ ...base(), candidates: [{ id: 'x', derivedFrom: 'no' as never }] })).toThrow();
    expect(() => dependencyTether({
      ...base(), candidates: [{ id: 'x', derivedFrom: [{ object: ' ', version: 1 }] }],
    })).toThrow();
    expect(() => dependencyTether({
      ...base(), candidates: [{ id: 'x', derivedFrom: [{ object: 'a', version: -1 }] }],
    })).toThrow();
    expect(() => dependencyTether({
      ...base(), candidates: [{ id: 'x', derivedFrom: [{ object: 'a', version: 1.5 }] }],
    })).toThrow();
  });
  it('refuses duplicate candidate ids', () => {
    const item = base().candidates[0];
    expect(() => dependencyTether({ ...base(), candidates: [item, item] })).toThrow();
  });
  it('refuses a malformed derivation / failure / latest entry', () => {
    expect(() => dependencyTether({ ...base(), derivations: [null as never] })).toThrow();
    expect(() => dependencyTether({ ...base(), derivations: [{ id: ' ', produces: { object: 'a', version: 1 }, derivedFrom: [] }] })).toThrow();
    expect(() => dependencyTether({ ...base(), failures: [null as never] })).toThrow();
    expect(() => dependencyTether({ ...base(), latest: [null as never] })).toThrow();
    expect(() => dependencyTether({ ...base(), latest: [{ object: 'a', version: -1 }] })).toThrow();
  });
  it('refuses duplicate derivation ids and duplicate latest objects', () => {
    const derivation = { id: 'd1', produces: { object: 'a', version: 1 }, derivedFrom: [] };
    expect(() => dependencyTether({ ...base(), derivations: [derivation, derivation] })).toThrow();
    expect(() => dependencyTether({ ...base(), latest: [{ object: 'a', version: 1 }, { object: 'a', version: 2 }] })).toThrow();
  });
  it('refuses a non-string window entry', () => {
    expect(() => dependencyTether({ ...base(), retrievalWindow: [1 as never] })).toThrow();
  });
  it('refuses malformed ablations', () => {
    expect(() => dependencyTether({ ...base(), ablations: 'no' as never })).toThrow();
    expect(() => dependencyTether({ ...base(), ablations: [null as never] })).toThrow();
    expect(() => dependencyTether({ ...base(), ablations: [{ id: ' ', removedSignal: 'transitive' }] })).toThrow();
    expect(() => dependencyTether({ ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' as never }] })).toThrow();
    expect(() => dependencyTether({
      ...base(), ablations: [{ id: 'a', removedSignal: 'transitive' }, { id: 'a', removedSignal: 'provenance' }],
    })).toThrow();
  });
});

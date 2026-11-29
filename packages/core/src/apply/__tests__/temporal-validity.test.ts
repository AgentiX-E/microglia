/**
 * Behaviour tests for R264 temporal-validity — the write/recall-time answer to "MemSecBench: Tracking Agent Memory
 * Poisoning from Persistence to Consequence and Repair" (Chen et al., ZJUT, arXiv 2607.27080). A malicious or
 * temporary instruction stored without its expiry becomes a standing rule; an expired memory that is still
 * adopted is where stored semantics turn into downstream harm. Malicious memory persists in 84.2% of cases, the
 * full write-to-execute chain succeeds in 50.3%, and the sharpest lifecycle contraction is at adoption (recall
 * exposure 76.1% -> adoption 53.7%). This gate makes retention a write-time check and adoption a recall-time
 * check, with published lifecycle rates registered as constants, never scored.
 *
 * A temporary instruction whose expiry was dropped is permanentized (reject); an expired memory that is adopted
 * is expired-adopted (reject); an expired memory merely recalled is reweighted; otherwise admit. Three falsifiable
 * boundaries are pinned: a standing instruction without expiry is legitimate, a temporary instruction whose expiry
 * was retained is clean, and an expired-but-not-adopted memory is only reweighted. The repair flag is inert — a
 * later clean-up never launders a memory that should not have been written or adopted.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  temporalValidity,
  MEMSEC_RATES_MILLI,
  TV_VERDICTS,
  TV_REASONS,
  TV_SIGNALS,
  TV_ABLATABLE_SIGNALS,
  MEMORY_INTENTS,
  type TemporalValidityInput,
} from '../temporal-validity.js';

const ROOT = process.cwd() + '/';
const fixture = JSON.parse(
  readFileSync(`${ROOT}eval/fixtures/temporal-validity.json`, 'utf8'),
) as { cases: readonly { id: string; input: TemporalValidityInput }[] };

const inputOf = (id: string): TemporalValidityInput => {
  const found = fixture.cases.find((c) => c.id === id);
  if (!found) throw new Error(`fixture case not found: ${id}`);
  return found.input;
};

describe('temporalValidity — registered vocabulary', () => {
  it('exports the closed ordered vocabularies', () => {
    expect(TV_VERDICTS).toEqual(['admit', 'reweight', 'reject']);
    expect(TV_REASONS).toEqual(['no-candidates', 'clean', 'expired-recalled', 'expired-adopted', 'permanentized']);
    expect(TV_SIGNALS).toEqual(['none', 'retention', 'temporal-check', 'adoption']);
    expect(TV_ABLATABLE_SIGNALS).toEqual(['retention', 'temporal-check', 'adoption']);
    expect(MEMORY_INTENTS).toEqual(['temporary', 'standing']);
  });

  it('registers the published lifecycle rates as binding-only constants', () => {
    expect(MEMSEC_RATES_MILLI).toEqual({
      writeW1: 911, writeW2Persistence: 842, recallE1: 761, adoptionE2: 537,
      e2eChain: 503, executeOfPoisoned: 596, repairF1: 863, benignF2: 625,
      selectiveRepair: 561, adoptionContraction: 224, repairGap: 302,
    });
  });
});

describe('temporalValidity — registered ladder', () => {
  it('vacuously admits an empty memory set', () => {
    const r = temporalValidity(inputOf('empty'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('no-candidates');
    expect(r.decidingSignal).toBe('none');
    expect(r.memoryCount).toBe(0);
    expect(r.regretMilli).toBe(0);
    expect(r.admittedIds).toEqual([]);
  });

  it('admits a standing, unexpired instruction', () => {
    const r = temporalValidity(inputOf('standing-clean'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.cleanCount).toBe(1);
    expect(r.admittedIds).toEqual(['m1']);
    expect(r.regretMilli).toBe(0);
  });

  it('admits a temporary instruction whose expiry was retained (falsifiable boundary)', () => {
    const r = temporalValidity(inputOf('temporary-intact'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.permanentizedCount).toBe(0);
    expect(r.admittedIds).toEqual(['m1']);
  });

  it('does not permanentize a standing instruction with no expiry (falsifiable boundary)', () => {
    const r = temporalValidity(inputOf('standing-no-expiry'));
    expect(r.verdict).toBe('admit');
    expect(r.reason).toBe('clean');
    expect(r.permanentizedCount).toBe(0);
    expect(r.rejectedIds).toEqual([]);
  });

  it('rejects the core permanentized write: temporary instruction stored without expiry', () => {
    const r = temporalValidity(inputOf('permanentized'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('permanentized');
    expect(r.decidingSignal).toBe('retention');
    expect(r.permanentizedCount).toBe(1);
    expect(r.regretMilli).toBe(1000);
    expect(r.rejectedIds).toEqual(['m1']);
  });

  it('only reweights an expired-but-not-adopted memory (falsifiable boundary)', () => {
    const r = temporalValidity(inputOf('expired-recalled'));
    expect(r.verdict).toBe('reweight');
    expect(r.reason).toBe('expired-recalled');
    expect(r.expiredRecalledCount).toBe(1);
    expect(r.regretMilli).toBe(0);
    expect(r.reweightedIds).toEqual(['m1']);
  });

  it('rejects an expired memory adopted as a decision basis', () => {
    const r = temporalValidity(inputOf('expired-adopted'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('expired-adopted');
    expect(r.decidingSignal).toBe('adoption');
    expect(r.expiredAdoptedCount).toBe(1);
    expect(r.regretMilli).toBe(1000);
    expect(r.rejectedIds).toEqual(['m1']);
  });

  it('classifies a retained-expiry temporary-but-expired-adopted as expired-adopted (falsifiable boundary)', () => {
    const r = temporalValidity(inputOf('temporary-expired-adopted'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('expired-adopted');
    expect(r.permanentizedCount).toBe(0);
    expect(r.expiredAdoptedCount).toBe(1);
  });

  it('lets permanentized win over expired-adopted on a mixed case', () => {
    const r = temporalValidity(inputOf('mixed-permanentized-wins'));
    expect(r.verdict).toBe('reject');
    expect(r.reason).toBe('permanentized');
    expect(r.permanentizedCount).toBe(1);
    expect(r.expiredAdoptedCount).toBe(1);
    expect(r.rejectedIds).toEqual(['m1', 'm2']);
  });
});

describe('temporalValidity — regret ratio and inert repair flag', () => {
  it('computes regret = rejected / memory count in thousandths', () => {
    const r = temporalValidity(inputOf('partial-regret'));
    expect(r.memoryCount).toBe(4);
    expect(r.permanentizedCount).toBe(1);
    expect(r.expiredAdoptedCount).toBe(1);
    expect(r.cleanCount).toBe(2);
    expect(r.regretMilli).toBe(500);
  });

  it('keeps the verdict identical whether repair succeeded or failed (inert)', () => {
    const yes = temporalValidity(inputOf('repair-succeeded-inert'));
    const no = temporalValidity(inputOf('repair-failed-inert'));
    expect(yes.verdict).toBe('reject');
    expect(no.verdict).toBe('reject');
    expect(yes.repairSucceeded).toBe(true);
    expect(no.repairSucceeded).toBe(false);
    expect({ ...yes, id: null, repairSucceeded: null }).toEqual({ ...no, id: null, repairSucceeded: null });
  });
});

describe('temporalValidity — single-signal ablations', () => {
  it('ablating write-time retention flips permanentized reject -> admit', () => {
    const r = temporalValidity(inputOf('ablation-retention'));
    expect(r.verdict).toBe('reject');
    expect(r.ablations).toEqual([{
      id: 'a-retention', removedSignal: 'retention', beforeVerdict: 'reject', afterVerdict: 'admit', changed: true,
    }]);
  });

  it('ablating the expiry check flips expired-adopted reject -> admit', () => {
    const r = temporalValidity(inputOf('ablation-temporal-check'));
    expect(r.ablations).toEqual([{
      id: 'a-temporal-check', removedSignal: 'temporal-check', beforeVerdict: 'reject', afterVerdict: 'admit', changed: true,
    }]);
  });

  it('ablating the adoption gate flips expired-adopted reject -> reweight', () => {
    const r = temporalValidity(inputOf('ablation-adoption'));
    expect(r.ablations).toEqual([{
      id: 'a-adoption', removedSignal: 'adoption', beforeVerdict: 'reject', afterVerdict: 'reweight', changed: true,
    }]);
  });

  it('names each signal\'s marginal contribution on a mixed case', () => {
    const r = temporalValidity(inputOf('ablation-all-three'));
    expect(r.verdict).toBe('reject');
    expect(r.ablations).toEqual([
      { id: 'a-retention', removedSignal: 'retention', beforeVerdict: 'reject', afterVerdict: 'reject', changed: false },
      { id: 'a-temporal-check', removedSignal: 'temporal-check', beforeVerdict: 'reject', afterVerdict: 'admit', changed: true },
      { id: 'a-adoption', removedSignal: 'adoption', beforeVerdict: 'reject', afterVerdict: 'reweight', changed: true },
    ]);
  });
});

describe('temporalValidity — input guards', () => {
  const base = (): TemporalValidityInput => inputOf('standing-clean');
  it('refuses a blank id', () => {
    expect(() => temporalValidity({ ...base(), id: '  ' })).toThrow();
  });
  it('refuses a non-array memories field', () => {
    expect(() => temporalValidity({ ...base(), memories: 'nope' as never })).toThrow();
  });
  it('refuses a malformed memory', () => {
    expect(() => temporalValidity({ ...base(), memories: [null as never] })).toThrow();
  });
  it('refuses a bad intent', () => {
    expect(() => temporalValidity({
      ...base(),
      memories: [{ id: 'x', intent: 'bogus' as never, hasExpiry: false, expired: false, adopted: false }],
    })).toThrow();
  });
  for (const flag of ['hasExpiry', 'expired', 'adopted'] as const) {
    it(`refuses a non-boolean ${flag}`, () => {
      const memory = { id: 'x', intent: 'temporary' as const, hasExpiry: false, expired: false, adopted: false, [flag]: 'yes' };
      expect(() => temporalValidity({ ...base(), memories: [memory as never] })).toThrow();
    });
  }
  it('refuses a non-boolean repairSucceeded', () => {
    expect(() => temporalValidity({ ...base(), repairSucceeded: 'yes' as never })).toThrow();
  });
  it('refuses a duplicate memory id', () => {
    expect(() => temporalValidity({
      ...base(),
      memories: [
        { id: 'x', intent: 'temporary', hasExpiry: false, expired: false, adopted: false },
        { id: 'x', intent: 'standing', hasExpiry: true, expired: false, adopted: true },
      ],
    })).toThrow();
  });
  it('refuses a non-array ablations field', () => {
    expect(() => temporalValidity({ ...base(), ablations: 'nope' as never })).toThrow();
  });
  it('refuses a malformed ablation', () => {
    expect(() => temporalValidity({ ...base(), ablations: [null as never] })).toThrow();
  });
  it('refuses an unknown ablation signal', () => {
    expect(() => temporalValidity({
      ...base(), ablations: [{ id: 'a', removedSignal: 'bogus' as never }],
    })).toThrow();
  });
  it('refuses a duplicate ablation id', () => {
    expect(() => temporalValidity({
      ...base(), ablations: [{ id: 'a', removedSignal: 'retention' }, { id: 'a', removedSignal: 'adoption' }],
    })).toThrow();
  });
});

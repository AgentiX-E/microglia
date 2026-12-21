/**
 * Evaluator gates V52–V56: one passing bundle, then one targeted failure per refusal path.
 * Evidence is plain data; malformed records are supplied through casts to prove the gates fail
 * closed instead of throwing or passing vacuously.
 */
import { describe, expect, it } from 'vitest';
import { evaluatorDigest, EVALUATOR_PROGRAM_SCHEMA, type EvaluatorProgram } from '../../protocol/evaluator-program.js';
import type { ValidityGate } from '../../protocol/gates.js';
import {
  EVALUATOR_EVIDENCE_SCHEMA,
  EVALUATOR_GATE_IDS,
  EVALUATOR_GATE_ORDER,
  EVALUATOR_SPLITS_SCHEMA,
  type AcceptedEditEvidence,
  type DeclaredEdit,
  type EvaluatorEvidence,
  type SplitRecord,
} from '../../protocol/evaluator-trace.js';
import { evaluatorGateList } from '../gates.js';

function program(overrides: Partial<EvaluatorProgram> = {}): EvaluatorProgram {
  return {
    schema: EVALUATOR_PROGRAM_SCHEMA,
    id: 'gate-fixture',
    promptVersion: 'prompt/1',
    sheet: [{ id: 'lang', definition: 'task language', values: ['en', 'fr'] }],
    groups: [
      {
        id: 'g',
        fields: [
          {
            id: 'accuracy',
            definition: 'accurate?',
            values: ['high', 'mid', 'low'],
            ordered: true,
            direction: 'higher-better',
            na: true,
          },
          { id: 'style', definition: 'style?', values: ['good', 'bad'], na: true },
        ],
      },
    ],
    rules: [
      { field: 'accuracy', utilities: { high: 2, mid: 1, low: 0 } },
      { field: 'style', utilities: { good: 1, bad: -1 } },
    ],
    retired: [],
    ...overrides,
  };
}

function splits(overrides: Partial<SplitRecord> = {}): SplitRecord {
  return {
    schema: EVALUATOR_SPLITS_SCHEMA,
    seed: 7,
    fit: { split: 'FIT', ids: ['f1'], digest: 'fit-digest' },
    check: { split: 'CHECK', ids: ['c1'], digest: 'check-digest' },
    confirm: { split: 'CONFIRM', ids: ['k1'], digest: 'confirm-digest' },
    unused: 0,
    ...overrides,
  };
}

function accepted(): AcceptedEditEvidence {
  const edit: DeclaredEdit = { kind: 'change-utility', field: 'accuracy', value: 'low', utility: 3 };
  return {
    edit,
    m: {
      kind: 'M',
      edit,
      beforeDigest: 'before',
      afterDigest: 'after',
      implemented: true,
      detail: 'applied',
      refs: [{ split: 'FIT', id: 'f1' }],
    },
    g: {
      kind: 'G',
      split: 'CHECK',
      splitDigest: 'check-digest',
      beforeDigest: 'before',
      afterDigest: 'after',
      total: 5,
      moved: 5,
      improved: 5,
      regressed: 0,
      gain: 1,
      signP: 0.01,
      slices: [],
      passed: true,
      detail: 'ok',
      refs: [{ split: 'CHECK', id: 'c1' }],
    },
    validation: {
      kind: 'validate',
      split: 'CONFIRM',
      splitDigest: 'confirm-digest',
      beforeDigest: 'before',
      afterDigest: 'after',
      k: 1,
      alpha: 0.05,
      zK: 2,
      z: 2.5,
      confirmN: 6,
      minPerSelection: 1,
      moved: 6,
      improved: 6,
      regressed: 0,
      passed: true,
      detail: 'ok',
      refs: [{ split: 'CONFIRM', id: 'k1' }],
    },
  };
}

function evidence(overrides: Record<string, unknown> = {}): EvaluatorEvidence {
  const baseProgram = program();
  return {
    schema: EVALUATOR_EVIDENCE_SCHEMA,
    program: baseProgram,
    digest: evaluatorDigest(baseProgram),
    splits: splits(),
    accepted: [accepted()],
    retired: [],
    budget: { maxCalls: 32, calls: 3, prefilterHits: 1, stopped: false },
    ...overrides,
  } as unknown as EvaluatorEvidence;
}

function gateOf(record: EvaluatorEvidence, id: string): ValidityGate {
  const gate = evaluatorGateList(record).find((entry) => entry.id === id);
  if (gate === undefined) throw new Error(`missing gate ${id}`);
  return gate;
}

function acceptedWith(overrides: {
  m?: unknown;
  g?: unknown;
  validation?: unknown;
}): AcceptedEditEvidence {
  const base = accepted();
  return {
    ...base,
    ...(overrides.m === undefined && !('m' in overrides) ? {} : { m: overrides.m }),
    ...(overrides.g === undefined && !('g' in overrides) ? {} : { g: overrides.g }),
    ...(overrides.validation === undefined && !('validation' in overrides)
      ? {}
      : { validation: overrides.validation }),
  } as AcceptedEditEvidence;
}

describe('evaluatorGateList', () => {
  it('omits all gates when no evolution evidence was supplied', () => {
    expect(evaluatorGateList(undefined)).toEqual([]);
  });

  it('passes a complete evidence bundle in publication order', () => {
    const gates = evaluatorGateList(evidence());
    expect(gates.map((gate) => gate.id)).toEqual([...EVALUATOR_GATE_ORDER]);
    expect(gates.every((gate) => gate.pass && gate.blocking)).toBe(true);
    const byId = new Map(gates.map((gate) => [gate.id, gate]));
    expect(byId.get(EVALUATOR_GATE_IDS.programValid)?.actual).toContain(
      'program gate-fixture: digest',
    );
    expect(byId.get(EVALUATOR_GATE_IDS.mgSeparated)?.actual).toBe(
      '1 accepted edit(s): M and G separated and addressed',
    );
    expect(byId.get(EVALUATOR_GATE_IDS.confirmHeldout)?.actual).toBe(
      '1 accepted edit(s) validated on disjoint CONFIRM pairs',
    );
    expect(byId.get(EVALUATOR_GATE_IDS.retirementComplete)?.actual).toBe(
      '0 retirement(s), none live',
    );
    expect(byId.get(EVALUATOR_GATE_IDS.costBudget)?.actual).toBe(
      '3/32 call(s), 1 prefilter hit(s), stopped=false',
    );
  });

  it('refuses an invalid program, a missing digest and a digest mismatch in V52', () => {
    const invalid = gateOf(
      evidence({ program: { ...program(), schema: 'wrong' }, digest: 42 }),
      EVALUATOR_GATE_IDS.programValid,
    );
    expect(invalid.pass).toBe(false);
    expect(invalid.actual).toMatch(/^invalid program: schema must be/);

    const missing = gateOf(evidence({ digest: 42 }), EVALUATOR_GATE_IDS.programValid);
    expect(missing.pass).toBe(false);
    expect(missing.actual).toContain('recorded missing');

    const tampered = gateOf(evidence({ digest: 'tampered' }), EVALUATOR_GATE_IDS.programValid);
    expect(tampered.pass).toBe(false);
    expect(tampered.actual).toContain('recorded tampered');
  });

  it('refuses every malformed M and G combination in V53', () => {
    const withAccepted = (entries: readonly unknown[]): ValidityGate =>
      gateOf(evidence({ accepted: entries }), EVALUATOR_GATE_IDS.mgSeparated);

    const none = withAccepted([]);
    expect(none.pass).toBe(false);
    expect(none.actual).toContain('no accepted edit carries M and G evidence');

    const notArray = withAccepted('nope');
    expect(notArray.pass).toBe(false);
    expect(notArray.actual).toContain('no accepted edit carries M and G evidence');

    const missingEntry = withAccepted([undefined]);
    expect(missingEntry.pass).toBe(false);
    expect(missingEntry.actual).toContain('accepted[0] lacks a passing M record');
    expect(missingEntry.actual).toContain('accepted[0] lacks a passing G record');

    const wrongKindAndFlags = withAccepted([
      acceptedWith({
        m: { kind: 'X', implemented: true },
        g: { kind: 'Y', passed: true },
      }),
      acceptedWith({
        m: { kind: 'M', implemented: false },
        g: { kind: 'G', passed: false },
      }),
    ]);
    expect(wrongKindAndFlags.actual).toContain('accepted[0] lacks a passing M record');
    expect(wrongKindAndFlags.actual).toContain('accepted[0] lacks a passing G record');
    expect(wrongKindAndFlags.actual).toContain('accepted[1] lacks a passing M record');
    expect(wrongKindAndFlags.actual).toContain('accepted[1] lacks a passing G record');

    const brokenRefs = withAccepted([
      acceptedWith({
        m: { ...accepted().m, refs: 'none', beforeDigest: 'same', afterDigest: 'same' },
        g: { ...accepted().g, refs: [] },
      }),
      acceptedWith({
        m: { ...accepted().m, refs: [] },
        g: { ...accepted().g, refs: 'none' },
      }),
    ]);
    expect(brokenRefs.actual).toContain('accepted[0] M record has no evidence reference');
    expect(brokenRefs.actual).toContain('accepted[0] M record shows no program change');
    expect(brokenRefs.actual).toContain('accepted[0] G record has no evidence reference');
    expect(brokenRefs.actual).toContain('accepted[1] M record has no evidence reference');
    expect(brokenRefs.actual).toContain('accepted[1] G record has no evidence reference');

    const mismatched = withAccepted([
      acceptedWith({
        m: { ...accepted().m },
        g: {
          ...accepted().g,
          split: 'FIT',
          splitDigest: 'other',
          afterDigest: 'different',
        },
      }),
    ]);
    expect(mismatched.actual).toContain('computed on FIT, not CHECK');
    expect(mismatched.actual).toContain('does not match the CHECK split digest');
    expect(mismatched.actual).toContain('M and G records describe different produced programs');

    const missingM = withAccepted([
      acceptedWith({
        m: undefined,
        g: { ...accepted().g },
      }),
    ]);
    expect(missingM.actual).toContain('accepted[0] lacks a passing M record');
    expect(missingM.actual).not.toContain('describe different produced programs');
  });

  it('refuses malformed splits and every malformed validate(k) record in V54', () => {
    const withEvidence = (overrides: Record<string, unknown>): ValidityGate =>
      gateOf(evidence(overrides), EVALUATOR_GATE_IDS.confirmHeldout);

    for (const malformed of [
      { splits: undefined },
      { splits: {} },
      { splits: { fit: { ids: [] }, check: { ids: [] }, confirm: undefined } },
      { splits: { fit: { ids: [] }, check: { ids: [] }, confirm: { ids: 'bad' } } },
    ]) {
      const gate = withEvidence({ ...malformed, accepted: [] });
      expect(gate.pass).toBe(false);
      expect(gate.actual).toContain('splits overlap on malformed');
      expect(gate.actual).toContain('no accepted edit has a held-out validation');
    }

    const overlap = withEvidence({
      splits: splits({
        fit: { split: 'FIT', ids: ['f1', 'shared'], digest: 'fit-digest' },
        check: { split: 'CHECK', ids: ['c1', 'shared'], digest: 'check-digest' },
      }),
      accepted: [],
    });
    expect(overlap.actual).toContain('splits overlap on shared');

    const missingValidation = withEvidence({
      accepted: [acceptedWith({ validation: { kind: 'other' } }), acceptedWith({ validation: undefined })],
    });
    expect(missingValidation.actual).toContain('accepted[0] has no validate(k) record');
    expect(missingValidation.actual).toContain('accepted[1] has no validate(k) record');

    const v = accepted().validation;
    const badSplit = withEvidence({
      accepted: [acceptedWith({ validation: { ...v, split: 'CHECK', splitDigest: 'other' } })],
    });
    expect(badSplit.actual).toContain('validated on CHECK, not CONFIRM');
    expect(badSplit.actual).toContain('does not match the CONFIRM split digest');

    const badK = withEvidence({
      accepted: [
        acceptedWith({ validation: { ...v, k: 0 } }),
        acceptedWith({ validation: { ...v, k: 1.5 } }),
      ],
    });
    expect(badK.actual).toContain('accepted[0] has an invalid k');
    expect(badK.actual).toContain('accepted[1] has an invalid k');

    const tooFew = withEvidence({
      accepted: [
        acceptedWith({ validation: { ...v, confirmN: undefined } }),
        acceptedWith({ validation: { ...v, minPerSelection: undefined } }),
        acceptedWith({ validation: { ...v, k: 2, confirmN: 1, minPerSelection: 1 } }),
      ],
    });
    expect(tooFew.actual).toContain('accepted[0] CONFIRM holds too few pairs for k selections');
    expect(tooFew.actual).toContain('accepted[1] CONFIRM holds too few pairs for k selections');
    expect(tooFew.actual).toContain('accepted[2] CONFIRM holds too few pairs for k selections');

    const notPassed = withEvidence({
      accepted: [acceptedWith({ validation: { ...v, passed: false } })],
    });
    expect(notPassed.actual).toContain('validation did not pass');

    const badZ = withEvidence({
      accepted: [
        acceptedWith({ validation: { ...v, z: undefined } }),
        acceptedWith({ validation: { ...v, zK: undefined, z: 2.5 } }),
        acceptedWith({ validation: { ...v, z: 1, zK: 2 } }),
      ],
    });
    expect(badZ.actual).toContain('accepted[0] z did not reach z_k');
    expect(badZ.actual).toContain('accepted[1] z did not reach z_k');
    expect(badZ.actual).toContain('accepted[2] z did not reach z_k');

    const loose = withEvidence({
      accepted: [
        acceptedWith({ validation: { ...v, zK: 1, z: 2 } }),
        acceptedWith({ validation: { ...v, alpha: 0 } }),
      ],
    });
    expect(loose.actual).toContain('accepted[0] z_k is looser than alpha spending allows');
    expect(loose.actual).toContain('accepted[1] alpha-spending threshold is not computable');
  });

  it('validates retirement completeness across ledger and program records', () => {
    const retiredProgram = program({
      groups: [
        {
          id: 'g',
          fields: [{ id: 'accuracy', definition: 'accurate?', values: ['high', 'mid', 'low'], na: true }],
        },
      ],
      rules: [{ field: 'accuracy', utilities: { high: 2, mid: 1, low: 0 } }],
      retired: [{ id: 'style', kind: 'field', reason: 'dropped' }],
    });
    const complete = gateOf(
      evidence({
        program: retiredProgram,
        digest: evaluatorDigest(retiredProgram),
        retired: [{ id: 'style', kind: 'field', reason: 'dropped' }],
      }),
      EVALUATOR_GATE_IDS.retirementComplete,
    );
    expect(complete.pass).toBe(true);
    expect(complete.actual).toBe('1 retirement(s), none live');

    const nonRecordProgram = gateOf(
      evidence({ program: null, retired: 'nope' }),
      EVALUATOR_GATE_IDS.retirementComplete,
    );
    expect(nonRecordProgram.pass).toBe(true);
    expect(nonRecordProgram.actual).toBe('0 retirement(s), none live');

    const missingArrays = gateOf(
      evidence({
        program: { sheet: 'bad', groups: 'bad', rules: 'bad', retired: 'bad' },
        retired: [],
      }),
      EVALUATOR_GATE_IDS.retirementComplete,
    );
    expect(missingArrays.pass).toBe(true);

    const malformedMembers = gateOf(
      evidence({
        program: {
          sheet: [null, { id: 5 }, { id: 'sheet-live' }],
          groups: [
            null,
            { fields: 'bad' },
            { fields: [null, { id: 7 }, { id: 'accuracy' }, { id: 'group-live' }] },
          ],
          rules: [null, { field: 9 }, { field: 'rule-live' }],
          retired: [null, { id: 5 }, { id: 'missing' }, { id: 'covered' }],
        },
        retired: [
          null,
          { id: 'covered', kind: 'field', reason: 'dropped' },
          { id: '', kind: 'field', reason: 'why' },
          { id: 'ok', kind: 'field', reason: '' },
          { id: 'long', kind: 'field', reason: 'r'.repeat(501) },
          { id: 'accuracy', kind: 'field', reason: 'still live field' },
          { id: 'rule-live', kind: 'field', reason: 'still live rule' },
          { id: 9, kind: 'field', reason: 'why' },
        ],
      }),
      EVALUATOR_GATE_IDS.retirementComplete,
    );
    expect(malformedMembers.pass).toBe(false);
    expect(malformedMembers.actual).toContain('a retirement record lacks an id or a reason');
    expect(malformedMembers.actual).toContain('retired id accuracy is still live');
    expect(malformedMembers.actual).toContain('retired id rule-live is still live');
    expect(malformedMembers.actual).toContain(
      'program retirement missing is missing from the evidence ledger',
    );
    expect(malformedMembers.actual).not.toContain('covered is missing');
  });

  it('checks the call budget and records exhaustion in V56', () => {
    const missing = gateOf(evidence({ budget: null }), EVALUATOR_GATE_IDS.costBudget);
    expect(missing.pass).toBe(false);
    expect(missing.actual).toBe('budget record is missing');

    const invalidBudget = gateOf(evidence({ budget: 42 }), EVALUATOR_GATE_IDS.costBudget);
    expect(invalidBudget.pass).toBe(false);
    expect(invalidBudget.actual).toBe('budget record is missing');

    const malformed: Record<string, unknown>[] = [
      { maxCalls: 1.5, calls: 0, prefilterHits: 0, stopped: false },
      { maxCalls: 2, calls: '0', prefilterHits: 0, stopped: false },
      { maxCalls: 2, calls: 0, prefilterHits: 1.5, stopped: false },
      { maxCalls: 0, calls: 0, prefilterHits: 0, stopped: false },
      { maxCalls: 2, calls: -1, prefilterHits: 0, stopped: false },
      { maxCalls: 2, calls: 0, prefilterHits: -1, stopped: false },
    ];
    for (const budget of malformed) {
      const gate = gateOf(evidence({ budget }), EVALUATOR_GATE_IDS.costBudget);
      expect(gate.pass).toBe(false);
      expect(gate.actual).toBe('budget record is missing');
    }

    const under = gateOf(
      evidence({ budget: { maxCalls: 4, calls: 1, prefilterHits: 2, stopped: true } }),
      EVALUATOR_GATE_IDS.costBudget,
    );
    expect(under.pass).toBe(true);
    expect(under.actual).toBe('1/4 call(s), 2 prefilter hit(s), stopped=true');

    const exhausted = gateOf(
      evidence({ budget: { maxCalls: 4, calls: 4, prefilterHits: 0, stopped: true } }),
      EVALUATOR_GATE_IDS.costBudget,
    );
    expect(exhausted.pass).toBe(true);
    expect(exhausted.actual).toBe('4/4 call(s), 0 prefilter hit(s), stopped=true');

    const silentExhaustion = gateOf(
      evidence({ budget: { maxCalls: 4, calls: 4, prefilterHits: 0, stopped: false } }),
      EVALUATOR_GATE_IDS.costBudget,
    );
    expect(silentExhaustion.pass).toBe(false);
    expect(silentExhaustion.actual).toContain('exhausted without a recorded stop');

    const overspent = gateOf(
      evidence({ budget: { maxCalls: 4, calls: 5, prefilterHits: 0, stopped: true } }),
      EVALUATOR_GATE_IDS.costBudget,
    );
    expect(overspent.pass).toBe(false);
    expect(overspent.actual).toBe('5/4 call(s), 0 prefilter hit(s), stopped=true');
  });
});

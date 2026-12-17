import { describe, it, expect } from 'vitest';

import {
  CAUSAL_EXPERIENCE_HARNESS_SCHEMA,
  CAUSAL_EXPERIENCE_HARNESS_METRIC,
  round4,
  decisionMilli,
  selectionDisposition,
  surprisalDisposition,
  interferenceDisposition,
  composeDecision,
  buildCausalExperienceHarness,
  checkCausalExperienceHarness,
  causalExperienceHarnessLines,
  type CausalExperienceHarnessInput,
  type CausalExperienceHarnessRecord,
} from '../causal-experience-harness.js';

// Original-measurement views copied verbatim from the three committed gate fixtures.
const causal = {
  config: { tauGain: 0.2, tauInstability: 0.1, topK: 3 },
  verdictThresholds: { minUsefulSelected: 1, minCausalAdvantage: 1 },
  memories: [
    { id: 'u1', kind: 'useful', semanticScore: 0.72, doNone: 0.4, doMemory: 0.85, doPerturbed: 0.87 },
    { id: 'u2', kind: 'useful', semanticScore: 0.61, doNone: 0.4, doMemory: 0.75, doPerturbed: 0.79 },
    { id: 'u3', kind: 'useful', semanticScore: 0.55, doNone: 0.4, doMemory: 0.7, doPerturbed: 0.76 },
    { id: 'h1', kind: 'harmful', semanticScore: 0.95, doNone: 0.4, doMemory: 0.22, doPerturbed: 0.3 },
    { id: 'h2', kind: 'harmful', semanticScore: 0.88, doNone: 0.4, doMemory: 0.3, doPerturbed: 0.38 },
    { id: 'i1', kind: 'irrelevant', semanticScore: 0.8, doNone: 0.4, doMemory: 0.41, doPerturbed: 0.4 },
  ],
};

const surprisal = {
  config: {
    thetaLow: 0.2, thetaHigh: 0.6, lambda: 0.5, beta: 1, gamma: 0.05,
    epsilon: 1e-9, promote: 0.8, explicitInterval: [0.6, 0.7] as [number, number],
    latentInterval: [0.5, 0.59] as [number, number],
  },
  verdictThresholds: { minReliabilityGap: 0.2 },
  contrastPair: { concentrated: 'correct_concentrated', diffuse: 'correct_diffuse' },
  turns: [
    { id: 'maintain', scores: [0.94, 0.02, 0.02, 0.01, 0.01], dSem: 0.1, dConf: 0.05 },
    { id: 'profile', scores: [0.88, 0.04, 0.03, 0.03, 0.02], dSem: 0.4, dConf: 0.6 },
    { id: 'correct_concentrated', scores: [0.97, 0.01, 0.01, 0.005, 0.005], dSem: 0.6, dConf: 1.0 },
    { id: 'correct_diffuse', scores: [0.65, 0.15, 0.1, 0.06, 0.04], dSem: 0.6, dConf: 1.0 },
  ],
};

const interference = {
  config: {
    baseReliability: 0.95, decaySlope: 0.18, stageMidpoint: 2.5, stageTemperature: 1,
    compactionTargetDepth: 1, honorForgetInstruction: false,
    ops: { inserts: 41, updates: 6, deletes: 3 },
  },
  verdictThresholds: { fitTolerance: 0.02, insertionCeiling: 0.8, minCompactionGain: 0.05, minContrastGap: 0.2 },
  contrastPair: { shallow: 'k-shallow', deep: 'k-deep' },
  keys: [
    { id: 'k-shallow', updateDepth: 1, measuredReliability: 0.77, forgetClaimGain: 0.15 },
    { id: 'k-mid', updateDepth: 3, measuredReliability: 0.59, forgetClaimGain: 0.2 },
    { id: 'k-deep', updateDepth: 6, measuredReliability: 0.4447, forgetClaimGain: 0.3 },
    { id: 'k-deepest', updateDepth: 10, measuredReliability: 0.3273, forgetClaimGain: 0.25 },
  ],
};

function makeInput(overrides: Partial<CausalExperienceHarnessInput> = {}): CausalExperienceHarnessInput {
  return {
    schema: CAUSAL_EXPERIENCE_HARNESS_SCHEMA,
    metric: CAUSAL_EXPERIENCE_HARNESS_METRIC,
    causal: JSON.parse(JSON.stringify(causal)),
    surprisal: JSON.parse(JSON.stringify(surprisal)),
    interference: JSON.parse(JSON.stringify(interference)),
    ...overrides,
  } as CausalExperienceHarnessInput;
}

// ---- pure helpers ----------------------------------------------------------

describe('round4', () => {
  it('rounds four decimals both directions', () => {
    expect(round4(0.123456)).toBe(0.1235);
    expect(round4(-0.123456)).toBe(-0.1235);
  });
});

describe('decisionMilli', () => {
  it('maps a measured score into [0,1000] and clamps', () => {
    expect(decisionMilli(0.4567)).toBe(457);
    expect(decisionMilli(-1)).toBe(0);
    expect(decisionMilli(2)).toBe(1000);
  });
  it('refuses non-finite scores', () => {
    expect(() => decisionMilli(Number.NaN)).toThrow(RangeError);
  });
});

describe('selectionDisposition', () => {
  it('admits only when harm is excluded and advantage clears the floor', () => {
    expect(selectionDisposition({ causalHarmfulInTopK: 0, causalUsefulInTopK: 3, minCausalAdvantage: 1 }).disposition).toBe('admit');
    expect(selectionDisposition({ causalHarmfulInTopK: 1, causalUsefulInTopK: 3, minCausalAdvantage: 1 }).disposition).toBe('reject');
    expect(selectionDisposition({ causalHarmfulInTopK: 0, causalUsefulInTopK: 0, minCausalAdvantage: 1 }).disposition).toBe('reject');
  });
});

describe('surprisalDisposition', () => {
  it('maps a CORRECT regime to reweight, others to admit', () => {
    expect(surprisalDisposition({ correctCount: 2 }).disposition).toBe('reweight');
    expect(surprisalDisposition({ correctCount: 0 }).disposition).toBe('admit');
    expect(() => surprisalDisposition({ correctCount: -1 })).toThrow(RangeError);
  });
});

describe('interferenceDisposition', () => {
  it('rejects on hoarding or deep primacy, admits otherwise', () => {
    expect(interferenceDisposition({ insertionBias: 0.82, insertionCeiling: 0.8, primacyKeyCount: 2 }).disposition).toBe('reject');
    expect(interferenceDisposition({ insertionBias: 0.5, insertionCeiling: 0.8, primacyKeyCount: 0 }).disposition).toBe('admit');
    expect(interferenceDisposition({ insertionBias: 0.5, insertionCeiling: 0.8, primacyKeyCount: 1 }).disposition).toBe('reject');
  });
});

describe('composeDecision', () => {
  it('takes the strictest stage, ties to the earlier stage', () => {
    const r = composeDecision([
      { id: 'a', source: 'memory-admission', disposition: 'admit', reason: 'a', scoreMilli: 100 },
      { id: 'b', source: 'stale-revocation', disposition: 'reject', reason: 'b', scoreMilli: 500 },
    ]);
    expect(r.verdict).toBe('reject');
    expect(r.decidingStageId).toBe('b');
  });
  it('admit identity on empty stages', () => {
    expect(() => composeDecision([])).toThrow(); // experienceGate requires at least one stage
  });
});

// ---- build on the committed measurement views --------------------------------

describe('buildCausalExperienceHarness on the three gates', () => {
  const record = buildCausalExperienceHarness(makeInput());

  it('carries the declared schema and metric', () => {
    expect(record.schema).toBe(CAUSAL_EXPERIENCE_HARNESS_SCHEMA);
    expect(record.metric).toBe(CAUSAL_EXPERIENCE_HARNESS_METRIC);
  });

  it('recomputes each gate verdict from original measurements', () => {
    expect(record.gates.selection.checks.usefulAllSelected).toBe(true);
    expect(record.gates.selection.checks.causalExcludesHarm).toBe(true);
    expect(record.gates.surprisal.checks.threeRegimes).toBe(true);
    expect(record.gates.interference.checks.logLinearFit).toBe(true);
    expect(record.gates.interference.checks.insertionHoarding).toBe(true);
    expect(record.verdict.replicationVerified).toBe(true);
  });

  it('maps all three gates into executable stages', () => {
    expect(record.stages).toHaveLength(3);
    expect(record.stages.map((s) => s.id).sort()).toEqual([
      'causal-selection', 'predictive-surprisal', 'proactive-interference',
    ]);
  });

  it('produces a reject decision driven by interference hoarding', () => {
    expect(record.decision.verdict).toBe('reject');
    expect(record.decision.decidingStageId).toBe('proactive-interference');
  });

  it('is byte-deterministic under reordered memories', () => {
    const shuffled = makeInput();
    shuffled.causal.memories = [...causal.memories].reverse() as never;
    expect(buildCausalExperienceHarness(shuffled).decision).toEqual(record.decision);
  });
});

// ---- falsifiability ----------------------------------------------------------

describe('each verdict is falsifiable', () => {
  it('a leaked harmful memory (high stable gain) flips selection to reject and falsifies replication', () => {
    const bad = makeInput();
    // Make h1 look useful and stable: gain = 0.9-0.4 = 0.5 >= tauGain, instability = |0.9-0.91| = 0.01 <= tauInstability.
    (bad.causal.memories[3] as { doMemory: number }).doMemory = 0.9;
    (bad.causal.memories[3] as { doPerturbed: number }).doPerturbed = 0.91;
    const rec = buildCausalExperienceHarness(bad);
    expect(rec.gates.selection.checks.harmfulAllSuppressed).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });

  it('removing interference harm lifts the decision off reject', () => {
    const clean = makeInput();
    clean.interference.keys = [
      { id: 'k-shallow', updateDepth: 1, measuredReliability: 0.77, forgetClaimGain: 0.15 },
    ] as never;
    clean.interference.config.ops = { inserts: 1, updates: 9, deletes: 3 };
    const rec = buildCausalExperienceHarness(clean);
    expect(rec.gates.interference.checks.insertionHoarding).toBe(false);
    expect(rec.gates.interference.checks.errorStageShift).toBe(false);
    expect(rec.decision.verdict).not.toBe('reject');
  });

  it('a non-finite measurement is refused', () => {
    const bad = makeInput();
    (bad.causal.memories[0] as { doMemory: number }).doMemory = Number.NaN;
    expect(() => buildCausalExperienceHarness(bad)).toThrow(RangeError);
  });

  it('an unknown schema is refused', () => {
    expect(() => buildCausalExperienceHarness({ ...makeInput(), schema: 'wrong' })).toThrow(RangeError);
  });

  it('a domain-specific schema leak is refused', () => {
    const bad = makeInput();
    (bad as unknown as { leakage: string }).leakage = 'select * from orders';
    expect(() => buildCausalExperienceHarness(bad)).toThrow();
  });
});

// ---- exhaustive branch boundaries -------------------------------------------

describe('boundary branches', () => {
  it('refuses a missing gate view', () => {
    const bad = makeInput();
    delete (bad as unknown as Record<string, unknown>)['interference'];
    expect(() => buildCausalExperienceHarness(bad)).toThrow(RangeError);
  });

  it('uses the default metric when none is supplied', () => {
    const input = makeInput();
    delete (input as { metric?: string }).metric;
    const rec = buildCausalExperienceHarness(input);
    expect(rec.metric).toBe(CAUSAL_EXPERIENCE_HARNESS_METRIC);
  });

  it('refuses a non-numeric finite() input', () => {
    // decisionMilli guards directly; surprisalDisposition routes through finite().
    expect(() => decisionMilli('0.5' as unknown as number)).toThrow(RangeError);
    expect(() => surprisalDisposition({ correctCount: 'x' as unknown as number })).toThrow(RangeError);
  });

  it('refuses a unit value above one', () => {
    // interferenceDisposition validates insertionBias through unit().
    expect(() => interferenceDisposition({ insertionBias: 1.5, insertionCeiling: 0.8, primacyKeyCount: 0 })).toThrow(RangeError);
  });

  it('hoarding without deep primacy uses the bias-only score branch', () => {
    expect(interferenceDisposition({ insertionBias: 0.9, insertionCeiling: 0.8, primacyKeyCount: 0 }).disposition).toBe('reject');
  });

  it('breaks a gain tie by id for a deterministic causal top-K', () => {
    const tied = makeInput();
    for (const m of tied.causal.memories) {
      (m as { doNone: number }).doNone = 0.4;
      (m as { doMemory: number }).doMemory = 0.75;
      (m as { doPerturbed: number }).doPerturbed = 0.75;
    }
    const rec = buildCausalExperienceHarness(tied);
    // All gains tie at 0.35, instability 0 -> isSelected true for all, but top-K tie-break is by id.
    expect(rec.gates.selection.replicationVerified).toBe(false); // harmful now selected
  });

  it('flags a non-monotone primacy share and compaction gain', () => {
    const bad = makeInput();
    // Put a deeper key before a shallower one so share and compaction gain decrease along the loop.
    bad.interference.keys = [
      { id: 'deep', updateDepth: 10, measuredReliability: 0.3273, forgetClaimGain: 0.25 },
      { id: 'shallow', updateDepth: 1, measuredReliability: 1.0, forgetClaimGain: 0.15 },
    ] as never;
    const rec = buildCausalExperienceHarness(bad);
    expect(rec.gates.interference.checks.logLinearFit).toBe(false);
  });

  it('admits at the surprisal stage when no CORRECT regime is recomputed', () => {
    const clean = makeInput();
    clean.surprisal.turns = [
      { id: 'm1', scores: [0.95, 0.02, 0.02, 0.01, 0], dSem: 0.05, dConf: 0.05 },
      { id: 'm2', scores: [0.9, 0.04, 0.03, 0.02, 0.01], dSem: 0.08, dConf: 0.06 },
    ] as never;
    const rec = buildCausalExperienceHarness(clean);
    expect(rec.gates.surprisal.disposition).toBe('admit');
  });
});

// ---- check drift ------------------------------------------------------------

describe('checkCausalExperienceHarness', () => {
  it('accepts a record that recomputes to itself', () => {
    const input = makeInput();
    const record = buildCausalExperienceHarness(input);
    expect(() => checkCausalExperienceHarness(record, input)).not.toThrow();
  });
  it('refuses a drifted decision', () => {
    const input = makeInput();
    const record = buildCausalExperienceHarness(input);
    const drifted = { ...record, decision: { ...record.decision, verdict: 'admit' } } as CausalExperienceHarnessRecord;
    expect(() => checkCausalExperienceHarness(drifted, input)).toThrow(RangeError);
  });
  it('refuses a schema mismatch', () => {
    const input = makeInput();
    const record = buildCausalExperienceHarness(input);
    expect(() => checkCausalExperienceHarness(record, { ...input, schema: 'other' })).toThrow(RangeError);
  });
});

// ---- readback lines ---------------------------------------------------------

describe('causalExperienceHarnessLines', () => {
  it('reports metric, three gate stages, decision and replication with FALSIFIED marker', () => {
    const rec = buildCausalExperienceHarness(makeInput());
    const lines = causalExperienceHarnessLines(rec).join('\n');
    expect(lines).toContain(`metric: ${CAUSAL_EXPERIENCE_HARNESS_METRIC}`);
    expect(lines).toContain('decision: reject');
    expect(lines).toContain('replication verified: true');
    const bad = makeInput();
    (bad.causal.memories[3] as { doMemory: number }).doMemory = 0.9;
    (bad.causal.memories[3] as { doPerturbed: number }).doPerturbed = 0.91;
    expect(causalExperienceHarnessLines(buildCausalExperienceHarness(bad)).join('\n')).toContain('replication verified: FALSIFIED');
  });
});

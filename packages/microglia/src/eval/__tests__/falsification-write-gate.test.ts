import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FALSIFICATION_WRITE_GATE_SCHEMA,
  FALSIFICATION_WRITE_GATE_METRIC,
  round4,
  sha256Hex,
  delta,
  measuredGain,
  falsificationFailureRate,
  regressionDamage,
  recalibratedBeta,
  commitDecision,
  buildFalsificationWriteGate,
  checkFalsificationWriteGate,
  falsificationWriteGateLines,
  type FalsificationWriteGateInput,
  type FalsificationWriteGateRecord,
} from '../falsification-write-gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function committedRecord(): FalsificationWriteGateRecord {
  const bytes = readFileSync(
    path.resolve(here, '../../../../../eval/results/poc-falsification-write-gate-r342.json'),
  );
  return JSON.parse(bytes.toString('utf8')) as FalsificationWriteGateRecord;
}

const input: FalsificationWriteGateInput = (() => {
  const fixturePath = path.resolve(here, '../../../../../eval/fixtures/falsification-write-gate.json');
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as unknown;
  return {
    ...(parsed as Omit<FalsificationWriteGateInput, 'source'>),
    source: {
      path: 'eval/fixtures/falsification-write-gate.json',
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  };
})();

function clone(value: FalsificationWriteGateInput): FalsificationWriteGateInput {
  return JSON.parse(JSON.stringify(value)) as FalsificationWriteGateInput;
}

// ---- pure arithmetic (Eq.6 / Eq.7 / Eq.8) ---------------------------------

describe('round4 / sha256Hex', () => {
  it('rounds four decimals both ways', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(-0.12345)).toBe(-0.1234);
  });
  it('hashes bytes with node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

describe('delta (Eq.6)', () => {
  it('is with-hypothesis minus without-hypothesis', () => {
    expect(delta(0.8, 0.3)).toBe(0.5);
    expect(delta(0.2, 0.9)).toBeCloseTo(-0.7, 10);
  });
});

describe('measuredGain (Eq.7 G-hat)', () => {
  it('is the mean of target-transfer deltas', () => {
    expect(measuredGain([0.5, 0.3, 0.4])).toBeCloseTo(0.4, 10);
  });
  it('rejects an empty target set', () => {
    expect(() => measuredGain([])).toThrow(RangeError);
  });
});

describe('falsificationFailureRate (Eq.7 P_fail-hat)', () => {
  it('counts probes failing the delta floor OR the expected-effect check', () => {
    const probes = [
      { delta: 0.1, expectedEffect: true },   // pass
      { delta: -0.2, expectedEffect: true },  // fail by delta
      { delta: 0.3, expectedEffect: false },  // fail by expected effect
      { delta: -0.05, expectedEffect: false }, // fail by both, counted once
    ];
    expect(falsificationFailureRate(probes, 0)).toBe(0.75);
  });
  it('uses a strict-less-than delta floor with epsilon tolerance', () => {
    const probes = [
      { delta: -0.05, expectedEffect: true },
      { delta: -0.03, expectedEffect: true },
    ];
    expect(falsificationFailureRate(probes, 0.05)).toBe(0);
    expect(falsificationFailureRate(probes, 0.04)).toBe(0.5);
  });
  it('rejects an empty falsification set', () => {
    expect(() => falsificationFailureRate([], 0)).toThrow(RangeError);
  });
});

describe('regressionDamage (Eq.7 D_reg-hat)', () => {
  it('is the mean of clipped negative deltas', () => {
    expect(regressionDamage([-0.2, 0.1, -0.4, 0])).toBeCloseTo(0.15, 10);
  });
  it('rejects an empty regression set', () => {
    expect(() => regressionDamage([])).toThrow(RangeError);
  });
});

describe('recalibratedBeta', () => {
  it('maps the measured flip-noise floor to the regression tolerance', () => {
    expect(recalibratedBeta(0.125)).toBe(0.125);
    expect(recalibratedBeta(0.15)).toBe(0.15);
  });
  it('rejects a non-rate flip floor', () => {
    expect(() => recalibratedBeta(-0.1)).toThrow(RangeError);
    expect(() => recalibratedBeta(2)).toThrow(RangeError);
  });
});

describe('commitDecision (Eq.8 + refine/reject)', () => {
  const t = { eta: 0.03, delta: 0.05, beta: 0.125 };
  it('commits when all three gates pass', () => {
    expect(commitDecision(0.2, 0, 0, t)).toBe('commit');
  });
  it('rejects when gain is below eta', () => {
    expect(commitDecision(0.01, 0, 0, t)).toBe('reject');
  });
  it('refines when exactly one risk gate fails but gain is high', () => {
    expect(commitDecision(0.2, 0.2, 0, t)).toBe('refine');
    expect(commitDecision(0.2, 0, 0.3, t)).toBe('refine');
  });
  it('rejects when both risk gates fail', () => {
    expect(commitDecision(0.2, 0.2, 0.3, t)).toBe('reject');
  });
  it('rejects a low-gain hypothesis even if a risk gate also fails', () => {
    expect(commitDecision(0.01, 0.2, 0, t)).toBe('reject');
  });
});

// ---- committed fixture ----------------------------------------------------

describe('committed fixture', () => {
  it('declares the schema, metric and six real R323 kinds', () => {
    expect(input.schema).toBe(FALSIFICATION_WRITE_GATE_SCHEMA);
    expect(input.hypotheses).toHaveLength(6);
    expect(input.hypotheses.map((h) => h.kindId).sort()).toEqual([
      'clean', 'cool', 'examine', 'heat', 'put', 'puttwo',
    ]);
    expect(input.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('transcribes the real examine harm counts and the noise floor', () => {
    const examine = input.hypotheses.find((h) => h.kindId === 'examine')!;
    expect(examine.games).toBe(31);
    expect(examine.controlOnly).toBe(5);
    expect(examine.treatmentOnly).toBe(8);
    expect(input.noise.meanFlipRate).toBe(0.125);
  });
});

describe('buildFalsificationWriteGate on the committed fixture', () => {
  const record = buildFalsificationWriteGate(input);

  it('reports the recalibrated beta equal to the measured flip-noise floor', () => {
    expect(record.thresholds.beta).toBe(0.125);
    expect(record.thresholds.betaSource).toBe('noise-floor-recalibrated');
  });

  it('commits the five clean lessons and rejects the harmful one', () => {
    const byId = Object.fromEntries(record.hypotheses.map((h) => [h.id, h]));
    for (const id of ['h-heat', 'h-cool', 'h-clean', 'h-put', 'h-puttwo']) {
      expect(byId[id]!.decision).toBe('commit');
    }
    expect(byId['h-examine']!.decision).toBe('reject');
  });

  it('reproduces the real paired gains for each kind', () => {
    const byId = Object.fromEntries(record.hypotheses.map((h) => [h.id, h]));
    expect(byId['h-heat']!.gain).toBeCloseTo(0.6923, 3);
    expect(byId['h-examine']!.gain).toBeCloseTo(0.0968, 3);
    expect(byId['h-examine']!.falsificationFailure).toBeCloseTo(0.1613, 3);
    expect(byId['h-examine']!.regressionDamage).toBeCloseTo(0.1613, 3);
  });

  it('grades all nine named verdicts true plus the composite', () => {
    expect(record.verdict).toEqual({
      cleanHypothesesCommitted: true,
      harmfulHypothesisRejected: true,
      gainOnlyAdmitsHarm: true,
      falsificationGateActive: true,
      regressionGateActive: true,
      cleanBelowNoise: true,
      betaRecalibrated: true,
      ablationGuardActive: true,
      replicationVerified: true,
    });
  });

  it('shows the gain-only ablation admits the harmful lesson', () => {
    expect(record.ablation.gainOnlyExamineDecision).toBe('commit');
    expect(record.ablation.fullExamineDecision).toBe('reject');
    expect(record.ablation.harmfulAdmittedByGainOnly).toBe(1);
    expect(record.ablation.harmfulAdmittedByFullGate).toBe(0);
  });

  it('uses the default metric when none is supplied', () => {
    const noMetric = clone(input) as Omit<FalsificationWriteGateInput, 'metric'> & { metric?: string };
    delete noMetric.metric;
    expect(buildFalsificationWriteGate(noMetric as FalsificationWriteGateInput).metric).toBe(
      FALSIFICATION_WRITE_GATE_METRIC,
    );
  });

  it('is deterministic under hypothesis reordering', () => {
    const shuffled = clone(input);
    shuffled.hypotheses = [...shuffled.hypotheses].reverse();
    expect(buildFalsificationWriteGate(shuffled)).toEqual(record);
  });
});

// ---- falsifiability: each verdict can be flipped ---------------------------

describe('falsifiability of each verdict', () => {
  it('flips cleanHypothesesCommitted when a clean gain drops below eta', () => {
    const bad = clone(input);
    bad.hypotheses = bad.hypotheses.map((h) =>
      h.id === 'h-heat' ? { ...h, treatmentOnly: 1, controlOnly: 0 } : h,
    );
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.cleanHypothesesCommitted).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips harmfulHypothesisRejected when examine carries no harm', () => {
    const bad = clone(input);
    bad.hypotheses = bad.hypotheses.map((h) =>
      h.id === 'h-examine' ? { ...h, controlOnly: 0 } : h,
    );
    bad.harmfulKinds = [];
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.harmfulHypothesisRejected).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips gainOnlyAdmitsHarm when eta is raised past the harmful gain', () => {
    const bad = clone(input);
    bad.thresholds = { ...bad.thresholds, eta: 0.2 };
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.gainOnlyAdmitsHarm).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips falsificationGateActive when delta is loosened past the harm rate', () => {
    const bad = clone(input);
    bad.thresholds = { ...bad.thresholds, delta: 0.2 };
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.falsificationGateActive).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips regressionGateActive when beta is loosened past the damage', () => {
    const bad = clone(input);
    bad.noise = { ...bad.noise, meanFlipRate: 0.2 };
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.regressionGateActive).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips cleanBelowNoise when a clean lesson carries harm above noise', () => {
    const bad = clone(input);
    bad.hypotheses = bad.hypotheses.map((h) =>
      h.id === 'h-heat' ? { ...h, controlOnly: 10 } : h,
    );
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.cleanBelowNoise).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips betaRecalibrated when beta is hard-coded to the paper default', () => {
    const bad = clone(input);
    bad.thresholds = { ...bad.thresholds, betaSource: 'paper-default' };
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.betaRecalibrated).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
  it('flips ablationGuardActive when the harmful gain is below eta', () => {
    const bad = clone(input);
    bad.thresholds = { ...bad.thresholds, eta: 0.2 };
    const v = buildFalsificationWriteGate(bad).verdict;
    expect(v.ablationGuardActive).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

// ---- validation branches ---------------------------------------------------

describe('validateInput branches', () => {
  it('rejects a schema mismatch', () => {
    const bad = clone(input); bad.schema = 'wrong';
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects an empty source path', () => {
    const bad = clone(input); bad.source = { ...bad.source, path: '' };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a malformed source sha256', () => {
    const bad = clone(input); bad.source = { ...bad.source, sha256: 'xyz' };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects empty hypotheses', () => {
    const bad = clone(input); bad.hypotheses = [];
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects duplicate hypothesis ids', () => {
    const bad = clone(input); bad.hypotheses[1] = { ...bad.hypotheses[1]!, id: 'h-heat' };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a fractional games count', () => {
    const bad = clone(input); bad.hypotheses[0] = { ...bad.hypotheses[0]!, games: 1.5 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a zero games count', () => {
    const bad = clone(input); bad.hypotheses[0] = { ...bad.hypotheses[0]!, games: 0 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects controlOnly above games', () => {
    const bad = clone(input); bad.hypotheses[0] = { ...bad.hypotheses[0]!, controlOnly: 999 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects treatmentOnly above games', () => {
    const bad = clone(input); bad.hypotheses[0] = { ...bad.hypotheses[0]!, treatmentOnly: 999 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a non-finite eta', () => {
    const bad = clone(input); bad.thresholds = { ...bad.thresholds, eta: Number.NaN };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a negative eta', () => {
    const bad = clone(input); bad.thresholds = { ...bad.thresholds, eta: -0.1 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects an out-of-range delta', () => {
    const bad = clone(input); bad.thresholds = { ...bad.thresholds, delta: 2 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a negative epsilon', () => {
    const bad = clone(input); bad.thresholds = { ...bad.thresholds, epsilon: -1 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects an unknown betaSource', () => {
    const bad = clone(input); bad.thresholds = { ...bad.thresholds, betaSource: 'magic' as never };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects an out-of-range flip floor', () => {
    const bad = clone(input); bad.noise = { ...bad.noise, meanFlipRate: 3 };
    expect(() => buildFalsificationWriteGate(bad)).toThrow(RangeError);
  });
  it('rejects a domain-specific schema leak', () => {
    const bad = clone(input);
    bad.hypotheses[0] = { ...bad.hypotheses[0]!, label: 'write SELECT * FROM the table' };
    expect(() => buildFalsificationWriteGate(bad)).toThrow();
  });
});

// ---- check drift -----------------------------------------------------------

describe('checkFalsificationWriteGate', () => {
  it('accepts the committed record that recomputes to itself', () => {
    expect(() => checkFalsificationWriteGate(committedRecord(), input)).not.toThrow();
  });
  it('refuses a drifted verdict', () => {
    const record = committedRecord();
    const drifted = {
      ...record,
      verdict: { ...record.verdict, replicationVerified: false },
    } as FalsificationWriteGateRecord;
    expect(() => checkFalsificationWriteGate(drifted, input)).toThrow(RangeError);
  });
  it('refuses a schema mismatch', () => {
    expect(() => checkFalsificationWriteGate(committedRecord(), { ...input, schema: 'wrong' })).toThrow(RangeError);
  });
});

// ---- readback lines --------------------------------------------------------

describe('falsificationWriteGateLines', () => {
  it('prints a falsifiable readback', () => {
    const lines = falsificationWriteGateLines(buildFalsificationWriteGate(input));
    expect(lines).toContain('replication verified: true');
    expect(lines).toContain('beta (recalibrated): 0.125');
    expect(lines).toContain('harmful examine decision: reject');
    expect(lines).toContain('gain-only ablation decision: commit');
  });
  it('prints FALSIFIED when a verdict is flipped', () => {
    const bad = clone(input);
    bad.thresholds = { ...bad.thresholds, eta: 0.2 };
    const lines = falsificationWriteGateLines(buildFalsificationWriteGate(bad));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });
});

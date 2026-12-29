import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COUNTERFACTUAL_READ_GATE_METRIC,
  COUNTERFACTUAL_READ_GATE_SCHEMA,
  buildCounterfactualReadGate,
  checkCounterfactualReadGate,
  counterfactualReadGateLines,
  sha256Hex,
  type CounterfactualReadGateInput,
  type ReadCandidate,
} from '../counterfactual-read-gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/counterfactual-read-gate.json');

function loadFixture(): CounterfactualReadGateInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<CounterfactualReadGateInput, 'source'>;
  return {
    ...parsed,
    source: {
      path: 'eval/fixtures/counterfactual-read-gate.json',
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  };
}

function candidate(id: string, train: ReadCandidate['train'], holdout: ReadCandidate['holdout'] = train): ReadCandidate {
  return { id, train, holdout };
}

const CONFIG = { minTreatmentEffect: 0.05, harmTolerance: 0.05, preserveHelp: 0.75 };

function inputOf(candidates: readonly ReadCandidate[]): CounterfactualReadGateInput {
  return {
    schema: COUNTERFACTUAL_READ_GATE_SCHEMA,
    source: { path: 'inline', sha256: '0'.repeat(64) },
    reference: { note: 'reference only', papers: [], reported: {} },
    config: CONFIG,
    candidates,
  };
}

describe('sha256Hex', () => {
  it('hashes a string and a buffer to the same digest', () => {
    expect(sha256Hex('microglia')).toBe(sha256Hex(Buffer.from('microglia', 'utf8')));
    expect(sha256Hex('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the committed fixture', () => {
  const record = buildCounterfactualReadGate(loadFixture());

  it('admits exactly the record with a positive, harmless treatment effect', () => {
    expect(record.candidates.map((c) => c.id)).toEqual(['useful-rule', 'harmful-rule', 'inert-rule', 'mixed-rule']);
    expect(record.candidates.filter((c) => c.decision === 'admit').map((c) => c.id)).toEqual(['useful-rule']);
  });

  it('reads the four teaching candidates as useful, harmful, inert and mixed', () => {
    const [useful, harmful, inert, mixed] = record.candidates;
    expect(useful.treatmentEffect).toBeGreaterThan(0);
    expect(useful.harmRate).toBe(0);
    expect(harmful.harmRate).toBeGreaterThan(CONFIG.harmTolerance);
    expect(harmful.decision).toBe('refuse');
    expect(inert.treatmentEffect).toBe(0);
    expect(inert.decision).toBe('refuse');
    expect(mixed.decision).toBe('refuse');
  });

  it('scores the three arms on the same held-out pairs', () => {
    expect(record.arms.never.pairs).toBe(record.arms.always.pairs);
    expect(record.arms.always.pairs).toBe(record.arms.gate.pairs);
    expect(record.arms.gate.accuracy).toBeGreaterThan(record.arms.always.accuracy);
    expect(record.arms.always.accuracy).toBeGreaterThan(record.arms.never.accuracy);
  });

  it('holds every verdict and keeps the paper numbers out of the arithmetic', () => {
    expect(record.verdict).toEqual({
      gateBeatsNever: true,
      gateBeatsAlways: true,
      harmDrops: true,
      helpPreserved: true,
      noHarmAdmitted: true,
      gateValid: true,
    });
    expect(record.totals.gateHarm).toBe(0);
    expect(record.totals.alwaysHarm).toBeGreaterThan(0);
    const withoutReference = buildCounterfactualReadGate({
      ...loadFixture(),
      reference: { note: 'nothing', papers: [], reported: { conmemAccuracy: 0 } },
    });
    expect(withoutReference.arms).toEqual(record.arms);
    expect(withoutReference.verdict).toEqual(record.verdict);
  });

  it('marks only the within-fixture comparison as comparable', () => {
    expect(record.dimensions.map((d) => d.status)).toEqual(['comparable', 'not-comparable', 'not-comparable']);
  });

  it('recomputes to itself under the checker', () => {
    expect(() => checkCounterfactualReadGate(record, loadFixture())).not.toThrow();
  });
});

describe('reading a single candidate', () => {
  it('refuses a rule whose lift is at or below the minimum effect', () => {
    const record = buildCounterfactualReadGate(inputOf([candidate('flat', [[0, 0], [1, 1], [0, 0], [1, 1]])]));
    expect(record.candidates[0]!.treatmentEffect).toBe(0);
    expect(record.candidates[0]!.decision).toBe('refuse');
  });

  it('admits a rule with a positive lift and a tolerable harm rate', () => {
    const train: ReadCandidate['train'] = [
      ...Array.from({ length: 5 }, () => [0, 1] as const),
      ...Array.from({ length: 5 }, () => [1, 1] as const),
      [1, 0],
      ...Array.from({ length: 9 }, () => [0, 0] as const),
    ];
    const record = buildCounterfactualReadGate(inputOf([candidate('mostly-useful', train)]));
    expect(record.candidates[0]!.treatmentEffect).toBeGreaterThan(CONFIG.minTreatmentEffect);
    expect(record.candidates[0]!.harmRate).toBeLessThanOrEqual(CONFIG.harmTolerance);
    expect(record.candidates[0]!.decision).toBe('admit');
  });

  it('counts help and harm from the contrast, not from the marginals', () => {
    const train: ReadCandidate['train'] = [[0, 1], [1, 0], [1, 1], [0, 0]];
    const record = buildCounterfactualReadGate(inputOf([candidate('balanced', train)]));
    expect(record.candidates[0]!.helpRate).toBe(0.25);
    expect(record.candidates[0]!.harmRate).toBe(0.25);
    expect(record.candidates[0]!.treatmentEffect).toBe(0);
  });
});

describe('the three arms', () => {
  it('serves the store when nothing is admitted, so gate equals never', () => {
    const record = buildCounterfactualReadGate(inputOf([candidate('harmful', [[1, 0], [1, 0], [0, 0], [0, 0]])]));
    expect(record.candidates[0]!.decision).toBe('refuse');
    expect(record.arms.gate).toEqual(record.arms.never);
    expect(record.verdict.gateBeatsNever).toBe(false);
    expect(record.verdict.gateValid).toBe(false);
  });

  it('serves the store when everything is admitted, so gate equals always', () => {
    const record = buildCounterfactualReadGate(inputOf([candidate('useful', [[0, 1], [0, 1], [0, 1], [0, 1]])]));
    expect(record.arms.gate).toEqual(record.arms.always);
    expect(record.verdict.gateBeatsAlways).toBe(false);
    expect(record.verdict.gateValid).toBe(false);
  });

  it('falsifies the gate when admitted help collapses below the preserve floor', () => {
    const strong: ReadCandidate['train'] = [[0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [1, 0], [1, 0], [1, 0], [1, 0]];
    const record = buildCounterfactualReadGate(inputOf([candidate('noisy', strong)]));
    expect(record.candidates[0]!.decision).toBe('refuse');
    expect(record.totals.gateHelp).toBe(0);
    expect(record.totals.alwaysHelp).toBe(6);
    expect(record.verdict.helpPreserved).toBe(false);
    expect(record.verdict.gateValid).toBe(false);
  });

  it('reports an admitted record that still harms when the tolerance allows it', () => {
    const leaky: ReadCandidate['train'] = [
      ...Array.from({ length: 8 }, () => [0, 1] as const),
      [1, 0],
      ...Array.from({ length: 11 }, () => [0, 0] as const),
    ];
    const harmful: ReadCandidate['train'] = [
      ...Array.from({ length: 10 }, () => [1, 1] as const),
      [1, 0],
      [1, 0],
      ...Array.from({ length: 8 }, () => [0, 0] as const),
    ];
    const record = buildCounterfactualReadGate(inputOf([candidate('leaky', leaky), candidate('harmful', harmful)]));
    expect(record.candidates.map((c) => c.decision)).toEqual(['admit', 'refuse']);
    expect(record.totals.gateHarm).toBe(1);
    expect(record.totals.alwaysHarm).toBe(3);
    expect(record.verdict.harmDrops).toBe(true);
    expect(record.verdict.noHarmAdmitted).toBe(false);
    expect(record.verdict.gateValid).toBe(false);
  });
});

describe('validation', () => {
  it('refuses a foreign schema', () => {
    expect(() => buildCounterfactualReadGate({ ...inputOf([candidate('a', [[0, 1]], [[0, 1]])]), schema: 'other/1' })).toThrow(RangeError);
  });

  it('refuses an empty candidate list', () => {
    expect(() => buildCounterfactualReadGate(inputOf([]))).toThrow(/candidates must not be empty/);
  });

  it('refuses an empty training contrast', () => {
    expect(() => buildCounterfactualReadGate(inputOf([candidate('a', [], [[0, 1]])]))).toThrow(/empty training contrast/);
  });

  it('refuses an empty held-out contrast', () => {
    expect(() => buildCounterfactualReadGate(inputOf([candidate('a', [[0, 1]], [])]))).toThrow(/empty held-out contrast/);
  });
});

describe('the checker', () => {
  const input = inputOf([candidate('useful', [[0, 1], [0, 1], [0, 1], [0, 1]])]);

  it('rejects a record whose schema drifted', () => {
    const record = buildCounterfactualReadGate(input);
    expect(() => checkCounterfactualReadGate({ ...record, schema: 'other/1' }, input)).toThrow(/schema mismatch/);
  });

  it('rejects a record whose source digest drifted', () => {
    const record = buildCounterfactualReadGate(input);
    expect(() => checkCounterfactualReadGate({ ...record, source: { path: 'x', sha256: 'a'.repeat(64) } }, input)).toThrow(
      /source sha256 mismatch/,
    );
  });

  it('rejects a source digest that is not a sha256 hex digest', () => {
    const short = 'abc';
    const bad = { ...input, source: { path: 'x', sha256: short } };
    const record = buildCounterfactualReadGate(bad);
    expect(() => checkCounterfactualReadGate(record, bad)).toThrow(/must be a sha256 hex digest/);
  });

  it('rejects a record whose arms drifted', () => {
    const record = buildCounterfactualReadGate(input);
    const tampered = { ...record, arms: { ...record.arms, gate: { pairs: 4, successes: 0, accuracy: 0 } } };
    expect(() => checkCounterfactualReadGate(tampered, input)).toThrow(/drifted from inputs/);
  });
});

describe('the printed lines', () => {
  it('names the admitted candidates and the six verdicts', () => {
    const record = buildCounterfactualReadGate(loadFixture());
    const lines = counterfactualReadGateLines(record);
    expect(lines[0]).toBe(`metric: ${COUNTERFACTUAL_READ_GATE_METRIC}`);
    expect(lines[1]).toBe('candidates: 4 (admitted: useful-rule)');
    expect(lines.at(-1)).toBe('gate valid: true');
  });

  it('says none when no candidate is admitted', () => {
    const record = buildCounterfactualReadGate(inputOf([candidate('harmful', [[1, 0], [1, 0], [0, 0], [0, 0]])]));
    expect(counterfactualReadGateLines(record)[1]).toBe('candidates: 1 (admitted: none)');
    expect(counterfactualReadGateLines(record).at(-1)).toBe('gate valid: FALSIFIED');
  });

  it('carries an explicit metric when one is supplied', () => {
    const record = buildCounterfactualReadGate({ ...inputOf([candidate('useful', [[0, 1]])]), metric: 'custom/1' });
    expect(record.metric).toBe('custom/1');
  });
});

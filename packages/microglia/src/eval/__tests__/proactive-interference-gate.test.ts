import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROACTIVE_INTERFERENCE_GATE_SCHEMA,
  sigmoid,
  clamp,
  round4,
  logLinearReliability,
  primacyShare,
  errorStage,
  insertionBias,
  forgetGain,
  compactionGain,
  sha256Hex,
  buildProactiveInterferenceGate,
  checkProactiveInterferenceGate,
  proactiveInterferenceGateLines,
  type ProactiveInterferenceGateInput,
  type GateKey,
} from '../proactive-interference-gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/proactive-interference-gate.json');

function loadFixture(): ProactiveInterferenceGateInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<ProactiveInterferenceGateInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/proactive-interference-gate.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// ---- pure math -------------------------------------------------------------

describe('sigmoid', () => {
  it('maps zero to one half', () => {
    expect(sigmoid(0)).toBe(0.5);
  });
  it('is monotonic increasing and bounded', () => {
    expect(sigmoid(-10)).toBeGreaterThan(0);
    expect(sigmoid(10)).toBeLessThan(1);
    expect(sigmoid(2)).toBeGreaterThan(sigmoid(1));
  });
});

describe('clamp', () => {
  it('returns the value inside the interval and clamps outside', () => {
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
  });
});

describe('round4', () => {
  it('rounds to four decimal places', () => {
    expect(round4(0.123456)).toBe(0.1235);
  });
});

describe('sha256Hex', () => {
  it('matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

describe('logLinearReliability', () => {
  it('decays log-linearly with same-key update depth', () => {
    expect(logLinearReliability(1, 0.95, 0.18)).toBeCloseTo(0.77, 10);
    expect(logLinearReliability(6, 0.95, 0.18)).toBeCloseTo(0.4447, 4);
    expect(logLinearReliability(10, 0.95, 0.18)).toBeCloseTo(0.3273, 4);
  });
  it('is strictly decreasing in depth', () => {
    expect(logLinearReliability(2, 0.95, 0.18)).toBeGreaterThan(logLinearReliability(8, 0.95, 0.18));
  });
  it('clamps into [0,1] at zero depth and very large depth', () => {
    expect(logLinearReliability(0, 0.95, 0.18)).toBe(0.95);
    expect(logLinearReliability(1000000, 0.95, 0.18)).toBe(0);
  });
  it('rejects a base or slope outside its domain', () => {
    expect(() => logLinearReliability(1, 1.5, 0.18)).toThrow(/base must be in \[0,1\]/);
    expect(() => logLinearReliability(1, 0.95, 0)).toThrow(/slope must be positive/);
    expect(() => logLinearReliability(-1, 0.95, 0.18)).toThrow(/depth must be a non-negative integer/);
    expect(() => logLinearReliability(1.5, 0.95, 0.18)).toThrow(/depth must be a non-negative integer/);
  });
});

describe('primacyShare', () => {
  it('is a sigmoid centred at the midpoint', () => {
    expect(primacyShare(2.5, 2.5, 1)).toBe(0.5);
    expect(primacyShare(6, 2.5, 1)).toBeGreaterThan(0.5);
    expect(primacyShare(1, 2.5, 1)).toBeLessThan(0.5);
  });
  it('rejects a non-positive temperature', () => {
    expect(() => primacyShare(3, 2.5, 0)).toThrow(/temperature must be positive/);
  });
  it('rejects a negative depth', () => {
    expect(() => primacyShare(-1, 2.5, 1)).toThrow(/depth must be non-negative/);
  });
});

describe('errorStage', () => {
  it('labels shallow interference RECENCY and deep interference PRIMACY', () => {
    expect(errorStage(1, 2.5, 1)).toBe('RECENCY');
    expect(errorStage(6, 2.5, 1)).toBe('PRIMACY');
    expect(errorStage(2.5, 2.5, 1)).toBe('RECENCY');
  });
});

describe('insertionBias', () => {
  it('is inserts over all mutating operations', () => {
    expect(insertionBias({ inserts: 41, updates: 6, deletes: 3 })).toBe(0.82);
  });
  it('rejects empty or invalid operation counts', () => {
    expect(() => insertionBias({ inserts: 0, updates: 0, deletes: 0 })).toThrow(/no mutating operations/);
    expect(() => insertionBias({ inserts: -1, updates: 6, deletes: 3 })).toThrow(/inserts must be a non-negative integer/);
    expect(() => insertionBias({ inserts: 41, updates: 1.5, deletes: 3 })).toThrow(/updates must be a non-negative integer/);
    expect(() => insertionBias({ inserts: 41, updates: 6, deletes: -2 })).toThrow(/deletes must be a non-negative integer/);
  });
});

describe('forgetGain', () => {
  it('is zero when the forget instruction is ignored, regardless of the claim', () => {
    expect(forgetGain(0.30, false)).toBe(0);
    expect(forgetGain(0.30, true)).toBe(0.30);
  });
  it('rejects a negative claim', () => {
    expect(() => forgetGain(-0.1, false)).toThrow(/claimGain must be non-negative/);
  });
  it('rejects a non-boolean honor flag', () => {
    expect(() => forgetGain(0.3, 1 as unknown as boolean)).toThrow(/honor must be a boolean/);
  });
  it('rejects a non-numeric claim', () => {
    expect(() => forgetGain('x' as unknown as number, false)).toThrow(/claimGain must be a finite number/);
  });
});

describe('compactionGain', () => {
  it('is positive for deep keys and zero once already compacted', () => {
    expect(compactionGain(6, 0.95, 0.18, 1)).toBeCloseTo(0.3253, 4);
    expect(compactionGain(1, 0.95, 0.18, 1)).toBe(0);
  });
  it('is monotone increasing in depth', () => {
    expect(compactionGain(10, 0.95, 0.18, 1)).toBeGreaterThan(compactionGain(3, 0.95, 0.18, 1));
  });
  it('rejects a target depth above the current depth', () => {
    expect(() => compactionGain(1, 0.95, 0.18, 3)).toThrow(/targetDepth must not exceed depth/);
  });
});

// ---- build + verdicts ------------------------------------------------------

describe('buildProactiveInterferenceGate', () => {
  it('computes per-key readings from the fixture', () => {
    const rec = buildProactiveInterferenceGate(loadFixture());
    expect(rec.keys).toHaveLength(4);
    const deep = rec.keys.find((k) => k.id === 'k-deep')!;
    expect(deep.predictedReliability).toBe(0.4447);
    expect(deep.errorStage).toBe('PRIMACY');
    expect(deep.compactionGain).toBe(0.3253);
    expect(deep.forgetActualGain).toBe(0);
  });
  it('produces all six verdicts true on the committed fixture', () => {
    const v = buildProactiveInterferenceGate(loadFixture()).verdict;
    expect(v.logLinearFit).toBe(true);
    expect(v.errorStageShift).toBe(true);
    expect(v.insertionBiasHoarding).toBe(true);
    expect(v.forgetNoRescue).toBe(true);
    expect(v.compactionGainMonotone).toBe(true);
    expect(v.contrastReliabilityOrdering).toBe(true);
    expect(v.replicationVerified).toBe(true);
  });
  it('reports insertion bias and contrast gap in totals', () => {
    const t = buildProactiveInterferenceGate(loadFixture()).totals;
    expect(t.insertionBias).toBe(0.82);
    expect(t.contrastReliabilityGap).toBe(0.3253);
  });
});

// ---- falsifiability --------------------------------------------------------

describe('falsifiability', () => {
  it('a tampered measured reliability falsifies logLinearFit', () => {
    const inp = loadFixture();
    const keys: GateKey[] = inp.keys.map((k) => k.id === 'k-deep' ? { ...k, measuredReliability: 0.9 } : k);
    const rec = buildProactiveInterferenceGate({ ...inp, keys });
    expect(rec.verdict.logLinearFit).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });
  it('removing deep interference falsifies errorStageShift', () => {
    const inp = loadFixture();
    const keys: GateKey[] = inp.keys.map((k) => ({ ...k, updateDepth: 1, measuredReliability: 0.77 }));
    const rec = buildProactiveInterferenceGate({ ...inp, keys });
    expect(rec.verdict.errorStageShift).toBe(false);
  });
  it('lowering the insertion rate below the ceiling falsifies insertionBiasHoarding', () => {
    const inp = loadFixture();
    const config = { ...inp.config, ops: { inserts: 4, updates: 40, deletes: 6 } };
    const rec = buildProactiveInterferenceGate({ ...inp, config });
    expect(rec.verdict.insertionBiasHoarding).toBe(false);
  });
  it('honoring the forget instruction falsifies forgetNoRescue', () => {
    const inp = loadFixture();
    const config = { ...inp.config, honorForgetInstruction: true };
    const rec = buildProactiveInterferenceGate({ ...inp, config });
    expect(rec.verdict.forgetNoRescue).toBe(false);
  });
  it('removing compaction headroom falsifies compactionGainMonotone', () => {
    const inp = loadFixture();
    const config = { ...inp.config, compactionTargetDepth: 1000000 };
    const rec = buildProactiveInterferenceGate({ ...inp, config });
    expect(rec.verdict.compactionGainMonotone).toBe(false);
  });
  it('raising the contrast gap threshold falsifies contrastReliabilityOrdering', () => {
    const inp = loadFixture();
    const rec = buildProactiveInterferenceGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minContrastGap: 0.9 } });
    expect(rec.verdict.contrastReliabilityOrdering).toBe(false);
  });
});

// ---- validation ------------------------------------------------------------

describe('input validation', () => {
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, schema: 'wrong' })).toThrow(/schema mismatch/);
  });
  it('rejects a bad source sha256 and an empty source path', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, source: { path: inp.source.path, sha256: 'nope' } })).toThrow(/source sha256 must be a sha256 hex digest/);
    expect(() => buildProactiveInterferenceGate({ ...inp, source: { path: '', sha256: inp.source.sha256 } })).toThrow(/source.path must be a non-empty string/);
  });
  it('rejects empty keys and a duplicate key id', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, keys: [] })).toThrow(/keys must not be empty/);
    const keys: GateKey[] = [inp.keys[0], { ...inp.keys[0] }, ...inp.keys.slice(1)];
    expect(() => buildProactiveInterferenceGate({ ...inp, keys })).toThrow(/duplicate key id/);
  });
  it('rejects an out-of-range measured reliability and a negative claim', () => {
    const inp = loadFixture();
    const keys1: GateKey[] = [{ ...inp.keys[0], measuredReliability: 1.2 }, ...inp.keys.slice(1)];
    expect(() => buildProactiveInterferenceGate({ ...inp, keys: keys1 })).toThrow(/measuredReliability must be in \[0,1\]/);
    const keys2: GateKey[] = [{ ...inp.keys[0], forgetClaimGain: -0.1 }, ...inp.keys.slice(1)];
    expect(() => buildProactiveInterferenceGate({ ...inp, keys: keys2 })).toThrow(/forgetClaimGain must be non-negative/);
  });
  it('rejects an invalid base, slope, midpoint, temperature or target depth', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, config: { ...inp.config, baseReliability: 2 } })).toThrow(/base must be in \[0,1\]/);
    expect(() => buildProactiveInterferenceGate({ ...inp, config: { ...inp.config, decaySlope: 0 } })).toThrow(/slope must be positive/);
    expect(() => buildProactiveInterferenceGate({ ...inp, config: { ...inp.config, stageTemperature: 0 } })).toThrow(/temperature must be positive/);
    expect(() => buildProactiveInterferenceGate({ ...inp, config: { ...inp.config, compactionTargetDepth: -1 } })).toThrow(/compactionTargetDepth must be a non-negative integer/);
  });
  it('rejects a non-boolean honor flag', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, config: { ...inp.config, honorForgetInstruction: 1 as unknown as boolean } })).toThrow(/honorForgetInstruction must be a boolean/);
  });
  it('rejects a contrast id not present in keys', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, contrastPair: { shallow: 'k-shallow', deep: 'missing' } })).toThrow(/contrast id not found in keys/);
  });
  it('rejects invalid verdict thresholds', () => {
    const inp = loadFixture();
    expect(() => buildProactiveInterferenceGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, fitTolerance: 0 } })).toThrow(/fitTolerance must be positive/);
    expect(() => buildProactiveInterferenceGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, insertionCeiling: 1.5 } })).toThrow(/insertionCeiling must be in \[0,1\]/);
    expect(() => buildProactiveInterferenceGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minCompactionGain: -1 } })).toThrow(/minCompactionGain must be non-negative/);
    expect(() => buildProactiveInterferenceGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minContrastGap: -1 } })).toThrow(/minContrastGap must be non-negative/);
  });
});

// ---- CLI lines + byte check ------------------------------------------------

describe('proactiveInterferenceGateLines', () => {
  it('prints every verdict, totals and key count', () => {
    const lines = proactiveInterferenceGateLines(buildProactiveInterferenceGate(loadFixture()));
    expect(lines.some((l) => l.includes('log-linear fit: true'))).toBe(true);
    expect(lines.some((l) => l.includes('insertion bias: 0.82'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: true'))).toBe(true);
  });
  it('prints false and FALSIFIED when the record is degraded', () => {
    const rec = buildProactiveInterferenceGate(loadFixture());
    const falsified = { ...rec, verdict: { ...rec.verdict, logLinearFit: false, replicationVerified: false } };
    const lines = proactiveInterferenceGateLines(falsified);
    expect(lines.some((l) => l.includes('log-linear fit: false'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: FALSIFIED'))).toBe(true);
  });
});

describe('checkProactiveInterferenceGate', () => {
  it('accepts a record rebuilt from the same inputs', () => {
    const inp = loadFixture();
    const rec = buildProactiveInterferenceGate(inp);
    expect(() => checkProactiveInterferenceGate(rec, inp)).not.toThrow();
  });
  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildProactiveInterferenceGate(inp);
    const changed = { ...rec, totals: { ...rec.totals, insertionBias: 0 } };
    expect(() => checkProactiveInterferenceGate(changed as typeof rec, inp)).toThrow(/record drifted/);
  });
  it('rejects a schema or source mismatch', () => {
    const inp = loadFixture();
    const rec = buildProactiveInterferenceGate(inp);
    expect(() => checkProactiveInterferenceGate({ ...rec, schema: 'wrong' }, inp)).toThrow(/schema mismatch/);
    expect(() => checkProactiveInterferenceGate({ ...rec, source: { ...rec.source, sha256: 'bad' } }, inp)).toThrow(/source sha256 mismatch/);
  });
  it('rejects a non-hex digest shared by record and input', () => {
    const inp = loadFixture();
    const rec = buildProactiveInterferenceGate(inp);
    const badInp = { ...inp, source: { ...inp.source, sha256: 'nothex' } };
    const badRec = { ...rec, source: { ...rec.source, sha256: 'nothex' } };
    expect(() => checkProactiveInterferenceGate(badRec, badInp)).toThrow(/source sha256 must be a sha256 hex digest/);
  });
});

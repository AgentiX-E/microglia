import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PREDICTIVE_SURPRISAL_GATE_SCHEMA,
  sigmoid,
  clamp,
  round4,
  retrievalReliability,
  rawSurprisal,
  effectiveSurprisal,
  gateAction,
  maintainUpdate,
  correctUpdate,
  profileInit,
  sha256Hex,
  buildPredictiveSurprisalGate,
  checkPredictiveSurprisalGate,
  predictiveSurprisalGateLines,
  type PredictiveSurprisalGateInput,
  type TurnInput,
} from '../predictive-surprisal-gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/predictive-surprisal-gate.json');

function loadFixture(): PredictiveSurprisalGateInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<PredictiveSurprisalGateInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/predictive-surprisal-gate.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// ---- pure math -------------------------------------------------------------

describe('sigmoid', () => {
  it('maps zero to one half', () => {
    expect(sigmoid(0)).toBe(0.5);
  });
  it('is monotonic increasing and bounded in (0,1)', () => {
    expect(sigmoid(-10)).toBeGreaterThan(0);
    expect(sigmoid(10)).toBeLessThan(1);
    expect(sigmoid(2)).toBeGreaterThan(sigmoid(1));
  });
});

describe('clamp', () => {
  it('returns the value inside the interval', () => {
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
  it('clamps below and above', () => {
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

describe('retrievalReliability', () => {
  it('is high for a concentrated top-K and low for a diffuse one', () => {
    const concentrated = retrievalReliability([0.97, 0.01, 0.01, 0.005, 0.005], 1e-9);
    const diffuse = retrievalReliability([0.65, 0.15, 0.1, 0.06, 0.04], 1e-9);
    expect(concentrated).toBeGreaterThan(diffuse);
    expect(concentrated).toBeGreaterThan(0.8);
    expect(diffuse).toBeLessThan(0.5);
  });
  it('is one for a single-item top-K', () => {
    expect(retrievalReliability([1], 1e-9)).toBe(1);
  });
  it('rejects an empty score set', () => {
    expect(() => retrievalReliability([], 1e-9)).toThrow(/scores must not be empty/);
  });
  it('rejects a negative score', () => {
    expect(() => retrievalReliability([-0.1, 0.9], 1e-9)).toThrow(/scores must be non-negative/);
  });
  it('rejects a non-finite score', () => {
    expect(() => retrievalReliability([Number.NaN, 0.9], 1e-9)).toThrow(/scores must be finite/);
  });
  it('rejects a non-positive epsilon', () => {
    expect(() => retrievalReliability([0.5, 0.5], 0)).toThrow(/epsilon must be positive/);
  });
});

describe('rawSurprisal', () => {
  it('is the lambda-weighted mix of semantic deviation and contradiction', () => {
    expect(rawSurprisal(0.6, 1.0, 0.5)).toBe(0.8);
    expect(rawSurprisal(1, 0, 0.5)).toBe(0.5);
  });
  it('rejects out-of-range deviation, contradiction or lambda', () => {
    expect(() => rawSurprisal(-0.1, 0.5, 0.5)).toThrow(/dSem must be in \[0,1\]/);
    expect(() => rawSurprisal(0.5, 1.1, 0.5)).toThrow(/dConf must be in \[0,1\]/);
    expect(() => rawSurprisal(0.5, 0.5, 1.5)).toThrow(/lambda must be in \[0,1\]/);
  });
});

describe('effectiveSurprisal', () => {
  it('is reliability times raw surprisal', () => {
    expect(effectiveSurprisal(0.5, 0.8)).toBe(0.4);
  });
});

describe('gateAction', () => {
  it('maps the three regimes at the paper thresholds', () => {
    expect(gateAction(0.06, 0.2, 0.6)).toBe('MAINTAIN');
    expect(gateAction(0.335, 0.2, 0.6)).toBe('PROFILE');
    expect(gateAction(0.713, 0.2, 0.6)).toBe('CORRECT');
  });
  it('is inclusive on the low threshold and exclusive above the high', () => {
    expect(gateAction(0.2, 0.2, 0.6)).toBe('MAINTAIN');
    expect(gateAction(0.6, 0.2, 0.6)).toBe('PROFILE');
    expect(gateAction(0.6000001, 0.2, 0.6)).toBe('CORRECT');
  });
  it('rejects unordered or out-of-range thresholds', () => {
    expect(() => gateAction(0.3, 0.6, 0.2)).toThrow(/thetaLow must be less than thetaHigh/);
    expect(() => gateAction(0.3, -0.1, 0.6)).toThrow(/thetaLow must be in \[0,1\]/);
    expect(() => gateAction(0.3, 0.2, 1.1)).toThrow(/thetaHigh must be in \[0,1\]/);
  });
});

describe('maintainUpdate', () => {
  it('reinforces toward one', () => {
    expect(maintainUpdate(0.6, 0.5)).toBe(0.8);
    expect(maintainUpdate(0.85, 0.2)).toBe(0.88);
  });
  it('leaves the weight when evidence strength is zero', () => {
    expect(maintainUpdate(0.7, 0)).toBe(0.7);
  });
  it('rejects out-of-range weight or evidence strength', () => {
    expect(() => maintainUpdate(1.1, 0.5)).toThrow(/weight must be in \[0,1\]/);
    expect(() => maintainUpdate(0.5, -0.1)).toThrow(/eta must be in \[0,1\]/);
  });
});

describe('correctUpdate', () => {
  it('softly decays a contradicted belief and preserves a non-contradicted one', () => {
    expect(correctUpdate(0.9, 0.7132, 0.8, 1)).toBeLessThan(0.9);
    expect(correctUpdate(0.75, 0.7132, 0, 1)).toBe(0.75);
  });
  it('rejects invalid inputs', () => {
    expect(() => correctUpdate(1.1, 0.5, 0.2, 1)).toThrow(/weight must be in \[0,1\]/);
    expect(() => correctUpdate(0.5, -0.1, 0.2, 1)).toThrow(/surprisal must be non-negative/);
    expect(() => correctUpdate(0.5, 0.5, 1.1, 1)).toThrow(/zeta must be in \[0,1\]/);
    expect(() => correctUpdate(0.5, 0.5, 0.2, 0)).toThrow(/beta must be positive/);
  });
});

describe('profileInit', () => {
  it('initialises a below-promotion hypothesis for the explicit interval', () => {
    const w = profileInit(0.3354, 0.72, [0.6, 0.7]);
    expect(w).toBeGreaterThan(0.6);
    expect(w).toBeLessThan(0.8);
  });
  it('clips initial confidence into the category interval', () => {
    expect(profileInit(0.3354, 0.99, [0.5, 0.59])).toBeLessThanOrEqual(0.59);
    expect(profileInit(0.3354, 0.01, [0.5, 0.59])).toBeGreaterThanOrEqual(0.5);
  });
  it('rejects an invalid interval', () => {
    expect(() => profileInit(0.3, 0.6, [0.7, 0.6])).toThrow(/interval min must be less than max/);
  });
});

// ---- build / check / lines -------------------------------------------------

describe('buildPredictiveSurprisalGate', () => {
  it('builds a record whose six verdicts all hold on the fixture', () => {
    const rec = buildPredictiveSurprisalGate(loadFixture());
    expect(rec.verdict.reliabilityOrdering).toBe(true);
    expect(rec.verdict.threeRegimesPresent).toBe(true);
    expect(rec.verdict.diffuseDowngradesCorrect).toBe(true);
    expect(rec.verdict.hypothesisBelowPromotion).toBe(true);
    expect(rec.verdict.correctTargetsOnlyContradicted).toBe(true);
    expect(rec.verdict.maintainStaysBounded).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });
  it('recomputes the four turn readings with the paper thresholds', () => {
    const rec = buildPredictiveSurprisalGate(loadFixture());
    const byId = (id: string) => rec.turns.find((t) => t.id === id)!;
    expect(byId('maintain').action).toBe('MAINTAIN');
    expect(byId('profile').action).toBe('PROFILE');
    expect(byId('correct_concentrated').action).toBe('CORRECT');
    expect(byId('correct_diffuse').action).toBe('PROFILE');
    expect(byId('correct_concentrated').reliability).toBeGreaterThan(byId('correct_diffuse').reliability);
    expect(byId('correct_concentrated').rawSurprisal).toBe(byId('correct_diffuse').rawSurprisal);
  });
  it('records reliability gap and the threshold', () => {
    const rec = buildPredictiveSurprisalGate(loadFixture());
    expect(rec.totals.reliabilityGap).toBeGreaterThanOrEqual(loadFixture().verdictThresholds.minReliabilityGap);
    expect(rec.config.thetaLow).toBe(0.2);
    expect(rec.config.thetaHigh).toBe(0.6);
    expect(rec.config.lambda).toBe(0.5);
  });
  it('is reproducible from the same input bytes', () => {
    const a = buildPredictiveSurprisalGate(loadFixture());
    const b = buildPredictiveSurprisalGate(loadFixture());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('checkPredictiveSurprisalGate', () => {
  it('accepts a self-consistent record', () => {
    const inp = loadFixture();
    expect(() => checkPredictiveSurprisalGate(buildPredictiveSurprisalGate(inp), inp)).not.toThrow();
  });
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    const rec = { ...buildPredictiveSurprisalGate(inp), schema: 'wrong' } as never;
    expect(() => checkPredictiveSurprisalGate(rec, inp)).toThrow(/schema mismatch/);
  });
  it('rejects a source hash mismatch', () => {
    const inp = loadFixture();
    const rec = buildPredictiveSurprisalGate(inp);
    expect(() => checkPredictiveSurprisalGate({ ...rec, source: { ...rec.source, sha256: 'a'.repeat(64) } }, inp)).toThrow(/source sha256 mismatch/);
  });
  it('rejects a non-hex record hash', () => {
    const inp = loadFixture();
    const rec = buildPredictiveSurprisalGate(inp);
    const bad = { ...inp, source: { ...inp.source, sha256: 'xyz' } };
    expect(() => checkPredictiveSurprisalGate({ ...rec, source: { ...rec.source, sha256: 'xyz' } }, bad)).toThrow(/sha256 must be a sha256 hex digest/);
  });
  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildPredictiveSurprisalGate(inp);
    expect(() => checkPredictiveSurprisalGate({ ...rec, verdict: { ...rec.verdict, reliabilityOrdering: false } }, inp)).toThrow(/record drifted/);
  });
});

describe('predictiveSurprisalGateLines', () => {
  it('prints metric, all verdicts, the gap and the regime counts', () => {
    const rec = buildPredictiveSurprisalGate(loadFixture());
    const lines = predictiveSurprisalGateLines(rec);
    expect(lines.some((l) => l.includes('metric: predictive-surprisal-gate'))).toBe(true);
    expect(lines.some((l) => l.includes('reliability ordering: true'))).toBe(true);
    expect(lines.some((l) => l.includes('diffuse downgrades correct: true'))).toBe(true);
    expect(lines.some((l) => l.includes('hypothesis below promotion: true'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: true'))).toBe(true);
    expect(lines.some((l) => l.includes('reliability gap:'))).toBe(true);
  });
  it('prints FALSIFIED when replication fails', () => {
    const inp = loadFixture();
    const bad = { ...inp, verdictThresholds: { ...inp.verdictThresholds, minReliabilityGap: 0.99 } };
    const lines = predictiveSurprisalGateLines(buildPredictiveSurprisalGate(bad));
    expect(lines.some((l) => l.includes('reliability ordering: false'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: FALSIFIED'))).toBe(true);
  });
});

// ---- falsifiability --------------------------------------------------------

describe('falsifiability', () => {
  it('a larger reliability-gap threshold flips reliabilityOrdering false', () => {
    const inp = loadFixture();
    const rec = buildPredictiveSurprisalGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minReliabilityGap: 0.99 } });
    expect(rec.verdict.reliabilityOrdering).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });
  it('making the diffuse retrieval concentrated removes the downgrade', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = inp.turns.map((t) =>
      t.id === 'correct_diffuse'
        ? { ...t, scores: [0.97, 0.01, 0.01, 0.005, 0.005] }
        : t);
    const rec = buildPredictiveSurprisalGate({ ...inp, turns });
    expect(rec.verdict.diffuseDowngradesCorrect).toBe(false);
  });
  it('collapsing all surprisal to MAINTAIN removes the three-regime coverage', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = inp.turns.map((t) => ({ ...t, dSem: 0, dConf: 0 }));
    const rec = buildPredictiveSurprisalGate({ ...inp, turns });
    expect(rec.verdict.threeRegimesPresent).toBe(false);
  });
  it('a promotion threshold below the hypothesis weight flips hypothesisBelowPromotion false', () => {
    const inp = loadFixture();
    const rec = buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, promote: 0.5 } });
    expect(rec.verdict.hypothesisBelowPromotion).toBe(false);
  });
  it('removing all contradiction evidence stops the targeted decay', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = inp.turns.map((t) => ({
      ...t,
      correctBeliefs: t.correctBeliefs.map((b) => ({ ...b, contradictionSeverity: 0 })),
    }));
    const rec = buildPredictiveSurprisalGate({ ...inp, turns });
    expect(rec.verdict.correctTargetsOnlyContradicted).toBe(false);
  });
  it('zero evidence strength stops maintained beliefs from being reinforced', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = inp.turns.map((t) => ({
      ...t,
      maintainBeliefs: t.maintainBeliefs.map((b) => ({ ...b, evidenceStrength: 0 })),
    }));
    const rec = buildPredictiveSurprisalGate({ ...inp, turns });
    expect(rec.verdict.maintainStaysBounded).toBe(false);
  });
});

// ---- validation ------------------------------------------------------------

describe('input validation', () => {
  it('rejects a wrong schema', () => {
    expect(() => buildPredictiveSurprisalGate({ ...loadFixture(), schema: 'x' })).toThrow(/schema mismatch/);
  });
  it('rejects an empty turn set', () => {
    expect(() => buildPredictiveSurprisalGate({ ...loadFixture(), turns: [] })).toThrow(/turns must not be empty/);
  });
  it('rejects duplicate turn ids', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = [...inp.turns, { ...inp.turns[0] }];
    expect(() => buildPredictiveSurprisalGate({ ...inp, turns })).toThrow(/duplicate turn id/);
  });
  it('rejects an empty source path', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, source: { ...inp.source, path: '' } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-numeric source path', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, source: { ...inp.source, path: 7 as unknown as string } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-hex fixture source sha256', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, source: { ...inp.source, sha256: 'nope' } })).toThrow(/source sha256 must be a sha256 hex digest/);
  });
  it('rejects a non-finite minReliabilityGap', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minReliabilityGap: Number.NaN } })).toThrow(/must be a finite number/);
  });
  it('rejects a contrast id that does not exist', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, contrastPair: { ...inp.contrastPair, diffuse: 'missing' } })).toThrow(/contrast id not found/);
  });
  it('rejects a non-string turn id', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = [{ ...inp.turns[0], id: 5 as unknown as string }, ...inp.turns.slice(1)];
    expect(() => buildPredictiveSurprisalGate({ ...inp, turns })).toThrow(/id must be a non-empty string/);
  });
  it('rejects a turn with out-of-range dSem', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = [{ ...inp.turns[0], dSem: 1.5 }, ...inp.turns.slice(1)];
    expect(() => buildPredictiveSurprisalGate({ ...inp, turns })).toThrow(/dSem must be in \[0,1\]/);
  });
  it('rejects unordered thresholds in config', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, thetaLow: 0.7, thetaHigh: 0.2 } })).toThrow(/thetaLow must be less than thetaHigh/);
  });
  it('rejects a non-positive beta', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, beta: 0 } })).toThrow(/beta must be positive/);
  });
  it('rejects a non-positive gamma', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, gamma: 0 } })).toThrow(/gamma must be positive/);
  });
  it('rejects a non-positive epsilon', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, epsilon: 0 } })).toThrow(/epsilon must be positive/);
  });
  it('rejects an inverted explicit interval', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, explicitInterval: [0.7, 0.6] } })).toThrow(/explicitInterval min must be less than max/);
  });
  it('rejects an inverted latent interval', () => {
    const inp = loadFixture();
    expect(() => buildPredictiveSurprisalGate({ ...inp, config: { ...inp.config, latentInterval: [0.59, 0.5] } })).toThrow(/latentInterval min must be less than max/);
  });
  it('handles a latent-category hypothesis via the latent interval', () => {
    const inp = loadFixture();
    const turns: TurnInput[] = inp.turns.map((t) => t.id === 'profile'
      ? { ...t, hypotheses: [{ id: 'h1', category: 'latent' as const, initialConfidence: 0.55 }] }
      : t);
    const rec = buildPredictiveSurprisalGate({ ...inp, turns });
    expect(rec.turns.find((t) => t.id === 'profile')?.hypothesisWeights[0]?.category).toBe('latent');
    expect(rec.verdict.hypothesisBelowPromotion).toBe(true);
  });
});

// ---- real fixture smoke ----------------------------------------------------

describe('real fixture smoke', () => {
  it('the committed fixture reproduces its own digest and a passing record', () => {
    const inp = loadFixture();
    expect(inp.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    const rec = buildPredictiveSurprisalGate(inp);
    checkPredictiveSurprisalGate(rec, inp);
    expect(rec.verdict.replicationVerified).toBe(true);
    expect(rec.turns).toHaveLength(4);
  });
});

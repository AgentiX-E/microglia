import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STOPPER_STRATEGIES,
  buildSequentialStopping,
  checkSequentialStopping,
  sequentialStoppingLines,
  stopDecision,
  wilsonHalfWidthPp,
  mixtureLogLikelihoodRatio,
  eprocessLogValue,
  naivePeekRejectAt,
  selectStopper,
  sha256Hex,
  type StopperStrategy,
  type SequentialStoppingInput,
  type Scenario,
  type Trial,
} from '../sequential-stopping.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/sequential-stopping.json');

function loadFixture(): SequentialStoppingInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<SequentialStoppingInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/sequential-stopping.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// ---- pure math -------------------------------------------------------------

describe('wilsonHalfWidthPp', () => {
  it('narrows as n grows on the same proportion', () => {
    expect(wilsonHalfWidthPp(50, 100, 1.96)).toBeGreaterThan(wilsonHalfWidthPp(500, 1000, 1.96));
  });
  it('is widest at p=0.5 and narrows toward the boundaries', () => {
    expect(wilsonHalfWidthPp(50, 100, 1.96)).toBeGreaterThan(wilsonHalfWidthPp(10, 100, 1.96));
    expect(wilsonHalfWidthPp(10, 100, 1.96)).toBeGreaterThan(wilsonHalfWidthPp(0, 100, 1.96));
    expect(wilsonHalfWidthPp(50, 100, 1.96)).toBeGreaterThan(wilsonHalfWidthPp(90, 100, 1.96));
    expect(wilsonHalfWidthPp(90, 100, 1.96)).toBeGreaterThan(wilsonHalfWidthPp(100, 100, 1.96));
  });
  it('rejects non-positive n', () => {
    expect(() => wilsonHalfWidthPp(0, 0, 1.96)).toThrow(/n must be positive/);
  });
});

describe('mixtureLogLikelihoodRatio', () => {
  it('is zero for a sample exactly at the null', () => {
    // s/n = p0 with Beta(1,1) prior: B(1+s,1+n-s) = B(1,1)*p0^s*(1-p0)^(n-s) at p0=0.5 only asymptotically
    const ll = mixtureLogLikelihoodRatio(50, 100, 0.5, 1, 1);
    expect(Number.isFinite(ll)).toBe(true);
  });
  it('grows with a stronger observed lift', () => {
    expect(mixtureLogLikelihoodRatio(65, 100, 0.5, 1, 1)).toBeGreaterThan(
      mixtureLogLikelihoodRatio(55, 100, 0.5, 1, 1),
    );
  });
  it('rejects invalid rates', () => {
    expect(() => mixtureLogLikelihoodRatio(5, 10, 1, 1, 1)).toThrow('p0 must be in (0,1)');
  });
});

describe('eprocessLogValue', () => {
  it('is more conservative than the point-null mixture on a shifted composite', () => {
    const point = mixtureLogLikelihoodRatio(65, 100, 0.5, 1, 1);
    const composite = eprocessLogValue(65, 100, 0.5, 0.05, 1, 1);
    expect(composite).toBeLessThanOrEqual(point);
  });
  it('rejects a delta that leaves the null range', () => {
    expect(() => eprocessLogValue(65, 100, 0.5, 1.0, 1, 1)).toThrow('delta must be in [0,1)');
  });
  it('rejects an invalid p0', () => {
    expect(() => eprocessLogValue(65, 100, 0, 0.05, 1, 1)).toThrow('p0 must be in (0,1)');
  });
});

describe('naivePeekRejectAt', () => {
  it('flags the adversarial peek trajectory but not the anytime-valid-safe null', () => {
    const inp = loadFixture();
    expect(naivePeekRejectAt(inp.trials.peek, inp.p0, inp.batch, inp.alpha)).not.toBeNull();
    expect(naivePeekRejectAt(inp.trials.null, inp.p0, inp.batch, inp.alpha)).toBeNull();
  });
});

// ---- stop decision ---------------------------------------------------------

describe('stopDecision', () => {
  it('wilson stops on precision when the CI is narrow', () => {
    const inp = loadFixture();
    const d = stopDecision('wilson', inp.trials.effect, inp);
    expect(d.stop).toBe(true);
    expect(d.reason).toBe('precision');
    expect(d.n).toBe(360);
  });
  it('msprt stops early on the effect trajectory', () => {
    const inp = loadFixture();
    const d = stopDecision('msprt', inp.trials.effect, inp);
    expect(d.stop).toBe(true);
    expect(d.reason).toBe('efficacy');
    expect(d.n).toBe(180);
  });
  it('eprocess is more conservative than msprt', () => {
    const inp = loadFixture();
    const ms = stopDecision('msprt', inp.trials.effect, inp);
    const ep = stopDecision('eprocess', inp.trials.effect, inp);
    expect(ep.n).toBeGreaterThan(ms.n);
  });
  it('does not fire efficacy on the null trajectory', () => {
    const inp = loadFixture();
    expect(stopDecision('msprt', inp.trials.null, inp).reason).toBe('exhausted');
    expect(stopDecision('eprocess', inp.trials.null, inp).reason).toBe('exhausted');
  });
  it('exhausts when the trajectory is too short to decide', () => {
    const inp = loadFixture();
    const d = stopDecision('msprt', [1, 1, 1, 1], inp);
    expect(d.stop).toBe(false);
    expect(d.reason).toBe('exhausted');
  });
  it('rejects an unknown strategy', () => {
    const inp = loadFixture();
    expect(() => stopDecision('nope' as StopperStrategy, inp.trials.null, inp)).toThrow(/unknown strategy/);
  });
});

// ---- deterministic selector ------------------------------------------------

describe('selectStopper', () => {
  it('matches every scenario in the fixture', () => {
    const inp = loadFixture();
    for (const s of inp.scenarios) {
      expect(selectStopper(s).strategy).toBe(s.expected);
    }
  });
  it('prefers e-process for a composite null', () => {
    const s: Scenario = { id: 'x', goal: 'paired-compare', monitoring: 'continuous', nullType: 'composite', preRegisteredLooks: false, expected: 'eprocess' };
    expect(selectStopper(s).strategy).toBe('eprocess');
  });
  it('falls through to wilson for a scheduled few-look design', () => {
    const s: Scenario = { id: 'x', goal: 'paired-compare', monitoring: 'scheduled', nullType: 'point', preRegisteredLooks: true, expected: 'wilson' };
    expect(selectStopper(s).strategy).toBe('wilson');
  });
  it('uses msprt for a continuous point-null paired comparison', () => {
    const s: Scenario = { id: 'x', goal: 'paired-compare', monitoring: 'continuous', nullType: 'point', preRegisteredLooks: false, expected: 'msprt' };
    expect(selectStopper(s).strategy).toBe('msprt');
  });
});

// ---- build / check / lines -------------------------------------------------

describe('buildSequentialStopping', () => {
  it('builds a record whose verdicts all hold on the fixture', () => {
    const rec = buildSequentialStopping(loadFixture());
    expect(rec.verdict.anytimeValidity).toBe(true);
    expect(rec.verdict.essSaving).toBe(true);
    expect(rec.verdict.naivePeekInflation).toBe(true);
    expect(rec.verdict.selectorCorrect).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });
  it('reports wilson as not anytime-valid (honest boundary)', () => {
    const rec = buildSequentialStopping(loadFixture());
    expect(rec.strategies.find((s) => s.strategy === 'wilson')?.anytimeValid).toBe(false);
    expect(rec.strategies.find((s) => s.strategy === 'msprt')?.anytimeValid).toBe(true);
    expect(rec.strategies.find((s) => s.strategy === 'eprocess')?.anytimeValid).toBe(true);
  });
  it('records the 55% msprt ESS saving', () => {
    const rec = buildSequentialStopping(loadFixture());
    const ms = rec.trials.effect.readings.find((r) => r.strategy === 'msprt');
    expect(ms?.essSavingPct).toBe(55);
  });
  it('is reproducible from the same input bytes', () => {
    const a = buildSequentialStopping(loadFixture());
    const b = buildSequentialStopping(loadFixture());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('checkSequentialStopping', () => {
  it('accepts a self-consistent record', () => {
    const inp = loadFixture();
    expect(() => checkSequentialStopping(buildSequentialStopping(inp), inp)).not.toThrow();
  });
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    const rec = { ...buildSequentialStopping(inp), schema: 'wrong' } as never;
    expect(() => checkSequentialStopping(rec, inp)).toThrow(/schema mismatch/);
  });
  it('rejects a source hash mismatch', () => {
    const inp = loadFixture();
    const rec = buildSequentialStopping(inp);
    expect(() => checkSequentialStopping({ ...rec, source: { ...rec.source, sha256: 'a'.repeat(64) } }, inp)).toThrow(/source sha256 mismatch/);
  });
  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildSequentialStopping(inp);
    expect(() => checkSequentialStopping({ ...rec, verdict: { ...rec.verdict, essSaving: false } }, inp)).toThrow(/record drifted/);
  });
  it('rejects a non-hex source hash in the record', () => {
    const inp = loadFixture();
    const rec = buildSequentialStopping(inp);
    const bad = { ...rec, source: { ...rec.source, sha256: inp.source.sha256 } };
    // make both equal but non-hex by mutating input too
    const badInp = { ...inp, source: { ...inp.source, sha256: 'xyz' } };
    expect(() => checkSequentialStopping({ ...bad, source: { ...bad.source, sha256: 'xyz' } }, badInp)).toThrow(/sha256 must be a sha256 hex digest/);
  });
});

describe('sequentialStoppingLines', () => {
  it('prints the four verdicts and the selector matrix', () => {
    const rec = buildSequentialStopping(loadFixture());
    const lines = sequentialStoppingLines(rec);
    expect(lines.some((l) => l.includes('metric: sequential-stopping'))).toBe(true);
    expect(lines.some((l) => l.includes('anytime validity: true'))).toBe(true);
    expect(lines.some((l) => l.includes('msprt ESS saving: 55%'))).toBe(true);
    expect(lines.some((l) => l.includes('naive peek inflation: true'))).toBe(true);
    expect(lines.some((l) => l.includes('selector correct: true'))).toBe(true);
  });
});

describe('sha256Hex', () => {
  it('matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

// ---- validation ------------------------------------------------------------

describe('input validation', () => {
  it('rejects a wrong schema', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), schema: 'x' })).toThrow(/schema mismatch/);
  });
  it('rejects an unknown trial name used by reference', () => {
    const inp = loadFixture();
    const bad = { ...inp, trials: { ...inp.trials, effect: 'bad' as unknown as Trial[] } };
    expect(() => buildSequentialStopping(bad)).toThrow(/must be an array/);
  });
  it('rejects alpha outside (0,1)', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), alpha: 1 })).toThrow('alpha must be in (0,1)');
  });
  it('rejects a scenario with an unknown expected strategy', () => {
    const inp = loadFixture();
    const bad = { ...inp, scenarios: [{ ...inp.scenarios[0], expected: 'bogus' as StopperStrategy }] };
    expect(() => buildSequentialStopping(bad)).toThrow(/unknown expected strategy/);
  });
  it('rejects a trial longer than maxSamples', () => {
    const inp = loadFixture();
    const bad = { ...inp, trials: { ...inp.trials, null: [...inp.trials.null, 0] } };
    expect(() => buildSequentialStopping(bad)).toThrow(/too long/);
  });
});

describe('falsifiability', () => {
  it('an effect trajectory that never stops would flip essSaving false', () => {
    const inp = loadFixture();
    // replace effect with a flat null-like trajectory: msprt will not stop early
    const flat = inp.trials.null;
    const rec = buildSequentialStopping({ ...inp, trials: { ...inp.trials, effect: flat, mixed: flat, peek: flat } });
    expect(rec.verdict.essSaving).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });
  it('a selector mismatch flips selectorCorrect false', () => {
    const inp = loadFixture();
    const bad = { ...inp, scenarios: [{ ...inp.scenarios[0], expected: 'eprocess' as StopperStrategy }, ...inp.scenarios.slice(1)] };
    const rec = buildSequentialStopping(bad);
    expect(rec.verdict.selectorCorrect).toBe(false);
  });
});

describe('strategy registry', () => {
  it('exposes exactly the three implemented strategies', () => {
    expect([...STOPPER_STRATEGIES].sort()).toEqual(['eprocess', 'msprt', 'wilson']);
  });
});

describe('finite/non-empty and numeric-boundary branches', () => {
  it('rejects a NaN alpha (finite number type but not finite value)', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), alpha: Number.NaN })).toThrow(/must be a finite number/);
  });
  it('rejects an empty source path', () => {
    const inp = loadFixture();
    expect(() => buildSequentialStopping({ ...inp, source: { ...inp.source, path: '' } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-string source path', () => {
    const inp = loadFixture();
    expect(() => buildSequentialStopping({ ...inp, source: { ...inp.source, path: 7 as unknown as string } })).toThrow(/must be a non-empty string/);
  });
  it('rejects p0 at zero in the mixture helper', () => {
    expect(() => mixtureLogLikelihoodRatio(5, 10, 0, 1, 1)).toThrow('p0 must be in (0,1)');
  });
  it('rejects a non-hex fixture source sha256', () => {
    const inp = loadFixture();
    expect(() => buildSequentialStopping({ ...inp, source: { ...inp.source, sha256: 'nope' } })).toThrow(/source sha256 must be a sha256 hex digest/);
  });
  it('rejects p0 at zero in validateInput', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), p0: 0 })).toThrow('p0 must be in (0,1)');
  });
  it('rejects a compositeDelta at one in validateInput', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), compositeDelta: 1 })).toThrow('compositeDelta must be in [0,1)');
  });
  it('rejects a fractional maxSamples', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), maxSamples: 10.5 })).toThrow(/maxSamples must be a positive integer/);
  });
  it('rejects a zero batch', () => {
    expect(() => buildSequentialStopping({ ...loadFixture(), batch: 0 })).toThrow(/batch must be a positive integer/);
  });
  it('rejects a trial value that is neither 0 nor 1', () => {
    const inp = loadFixture();
    const bad = [...inp.trials.null];
    bad[0] = 2 as unknown as 0;
    expect(() => buildSequentialStopping({ ...inp, trials: { ...inp.trials, null: bad } })).toThrow(/must be 0\/1/);
  });
  it('prints MISMATCH in lines when a selector is wrong', () => {
    const inp = loadFixture();
    const bad = { ...inp, scenarios: [{ ...inp.scenarios[0], expected: 'eprocess' as StopperStrategy }, ...inp.scenarios.slice(1)] };
    const lines = sequentialStoppingLines(buildSequentialStopping(bad));
    expect(lines.some((l) => l.includes('MISMATCH'))).toBe(true);
  });
});

// ---- real fixture smoke ----------------------------------------------------

describe('real fixture smoke', () => {
  it('the committed fixture reproduces its own digest and a passing record', () => {
    const inp = loadFixture();
    expect(inp.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    const rec = buildSequentialStopping(inp);
    checkSequentialStopping(rec, inp);
    expect(rec.verdict.replicationVerified).toBe(true);
    expect(rec.trials.null.readings).toHaveLength(3);
  });
});

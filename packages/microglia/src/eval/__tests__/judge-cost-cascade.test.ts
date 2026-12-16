import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  JUDGE_COST_CASCADE_SCHEMA,
  buildJudgeCostCascade,
  checkJudgeCostCascade,
  judgeCostCascadeLines,
  savingPct,
  sha256Hex,
  type JudgeCostCascadeInput,
  type Check,
} from '../judge-cost-cascade.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/judge-cost-cascade.json');

function loadFixture(): JudgeCostCascadeInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<JudgeCostCascadeInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/judge-cost-cascade.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// ---- pure math -------------------------------------------------------------

describe('savingPct', () => {
  it('computes the reduction from a baseline to a smaller cascade value', () => {
    expect(savingPct(100, 25)).toBe(75);
  });
  it('returns zero when the cascade costs the same as the baseline', () => {
    expect(savingPct(100, 100)).toBe(0);
  });
  it('rounds to two decimals', () => {
    expect(savingPct(3, 1)).toBe(66.67);
  });
  it('rejects a non-positive baseline', () => {
    expect(() => savingPct(0, 0)).toThrow(/baseline must be positive/);
  });
  it('rejects a negative cascade value', () => {
    expect(() => savingPct(100, -1)).toThrow(/cascade must be non-negative/);
  });
});

describe('sha256Hex', () => {
  it('matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

// ---- build / check / lines -------------------------------------------------

describe('buildJudgeCostCascade', () => {
  it('builds a record whose verdicts all hold on the fixture', () => {
    const rec = buildJudgeCostCascade(loadFixture());
    expect(rec.verdict.prefilterShareMeetsTarget).toBe(true);
    expect(rec.verdict.verdictDeltaWithinTolerance).toBe(true);
    expect(rec.verdict.inputSavingInRange).toBe(true);
    expect(rec.verdict.outputSavingInRange).toBe(true);
    expect(rec.verdict.callsReduce).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });
  it('records the three tiers in the registry', () => {
    const rec = buildJudgeCostCascade(loadFixture());
    expect(rec.tiers.map((t) => t.tier)).toEqual(['cheap-prefilter', 'composite', 'toon']);
    expect(rec.tiers.every((t) => t.isLlmCall === false || t.isLlmCall === true)).toBe(true);
    expect(rec.tiers.find((t) => t.tier === 'cheap-prefilter')?.isLlmCall).toBe(false);
  });
  it('reports the 0.75 prefilter share and the 8.33 verdict-change pct', () => {
    const rec = buildJudgeCostCascade(loadFixture());
    expect(rec.totals.prefilterShare).toBe(0.75);
    expect(rec.totals.verdictChangePct).toBe(8.33);
  });
  it('reports the token and call savings', () => {
    const rec = buildJudgeCostCascade(loadFixture());
    expect(rec.totals.baselineCalls).toBe(72);
    expect(rec.totals.cascadeCalls).toBe(3);
    expect(rec.totals.callsSavingPct).toBe(95.83);
    expect(rec.totals.inputSavingPct).toBe(96.25);
    expect(rec.totals.outputSavingPct).toBe(90);
  });
  it('is reproducible from the same input bytes', () => {
    const a = buildJudgeCostCascade(loadFixture());
    const b = buildJudgeCostCascade(loadFixture());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('checkJudgeCostCascade', () => {
  it('accepts a self-consistent record', () => {
    const inp = loadFixture();
    expect(() => checkJudgeCostCascade(buildJudgeCostCascade(inp), inp)).not.toThrow();
  });
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    const rec = { ...buildJudgeCostCascade(inp), schema: 'wrong' } as never;
    expect(() => checkJudgeCostCascade(rec, inp)).toThrow(/schema mismatch/);
  });
  it('rejects a source hash mismatch', () => {
    const inp = loadFixture();
    const rec = buildJudgeCostCascade(inp);
    expect(() => checkJudgeCostCascade({ ...rec, source: { ...rec.source, sha256: 'a'.repeat(64) } }, inp)).toThrow(/source sha256 mismatch/);
  });
  it('rejects a non-hex source hash in the record', () => {
    const inp = loadFixture();
    const rec = buildJudgeCostCascade(inp);
    const badInp = { ...inp, source: { ...inp.source, sha256: 'xyz' } };
    expect(() => checkJudgeCostCascade({ ...rec, source: { ...rec.source, sha256: 'xyz' } }, badInp)).toThrow(/sha256 must be a sha256 hex digest/);
  });
  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildJudgeCostCascade(inp);
    expect(() => checkJudgeCostCascade({ ...rec, verdict: { ...rec.verdict, callsReduce: false } }, inp)).toThrow(/record drifted/);
  });
});

describe('judgeCostCascadeLines', () => {
  it('prints the metric, all verdicts and the totals', () => {
    const rec = buildJudgeCostCascade(loadFixture());
    const lines = judgeCostCascadeLines(rec);
    expect(lines.some((l) => l.includes('metric: judge-cost-cascade'))).toBe(true);
    expect(lines.some((l) => l.includes('prefilter share meets target: true'))).toBe(true);
    expect(lines.some((l) => l.includes('verdict delta within tolerance: true'))).toBe(true);
    expect(lines.some((l) => l.includes('input saving in range: true'))).toBe(true);
    expect(lines.some((l) => l.includes('output saving in range: true'))).toBe(true);
    expect(lines.some((l) => l.includes('calls reduce: true'))).toBe(true);
    expect(lines.some((l) => l.includes('prefilter share: 0.75'))).toBe(true);
    expect(lines.some((l) => l.includes('input saving: 96.25%'))).toBe(true);
  });
  it('prints FALSIFIED in the verdict line when replication fails', () => {
    const inp = loadFixture();
    const bad = { ...inp, verdictThresholds: { ...inp.verdictThresholds, minPrefilterShare: 0.99 } };
    const lines = judgeCostCascadeLines(buildJudgeCostCascade(bad));
    expect(lines.some((l) => l.includes('prefilter share meets target: false'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: FALSIFIED'))).toBe(true);
  });
});

// ---- falsifiability --------------------------------------------------------

describe('falsifiability', () => {
  it('a stricter prefilter-share target flips prefilterShareMeetsTarget false', () => {
    const inp = loadFixture();
    const rec = buildJudgeCostCascade({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minPrefilterShare: 0.99 } });
    expect(rec.verdict.prefilterShareMeetsTarget).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });
  it('extra prefilter disagreements flip verdictDeltaWithinTolerance false', () => {
    const inp = loadFixture();
    const checks = inp.checks.map((c) => ({ ...c, prefilterAgrees: false }));
    const rec = buildJudgeCostCascade({ ...inp, checks });
    expect(rec.verdict.verdictDeltaWithinTolerance).toBe(false);
  });
  it('inflated cascade input tokens flip inputSavingInRange false', () => {
    const inp = loadFixture();
    const checks = inp.checks.map((c) => ({ ...c, cascadeInputTokens: c.baselineInputTokens }));
    const rec = buildJudgeCostCascade({ ...inp, checks });
    expect(rec.verdict.inputSavingInRange).toBe(false);
  });
  it('a cascade that never reduces calls flips callsReduce false', () => {
    const inp = loadFixture();
    const checks = inp.checks.map((c) => ({ ...c, cascadeCalls: c.baselineCalls }));
    const rec = buildJudgeCostCascade({ ...inp, checks });
    expect(rec.verdict.callsReduce).toBe(false);
  });
});

// ---- validation ------------------------------------------------------------

describe('input validation', () => {
  it('rejects a wrong schema', () => {
    expect(() => buildJudgeCostCascade({ ...loadFixture(), schema: 'x' })).toThrow(/schema mismatch/);
  });
  it('rejects an empty check set', () => {
    expect(() => buildJudgeCostCascade({ ...loadFixture(), checks: [] })).toThrow(/checks must not be empty/);
  });
  it('rejects an empty source path', () => {
    const inp = loadFixture();
    expect(() => buildJudgeCostCascade({ ...inp, source: { ...inp.source, path: '' } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-numeric source path', () => {
    const inp = loadFixture();
    expect(() => buildJudgeCostCascade({ ...inp, source: { ...inp.source, path: 7 as unknown as string } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a NaN threshold', () => {
    const inp = loadFixture();
    expect(() => buildJudgeCostCascade({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minPrefilterShare: Number.NaN } })).toThrow(/must be a finite number/);
  });
  it('rejects a prefilterShare threshold outside [0,1]', () => {
    const inp = loadFixture();
    expect(() => buildJudgeCostCascade({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minPrefilterShare: 1.5 } })).toThrow(/minPrefilterShare must be in \[0,1\]/);
  });
  it('rejects a non-hex fixture source sha256', () => {
    const inp = loadFixture();
    expect(() => buildJudgeCostCascade({ ...inp, source: { ...inp.source, sha256: 'nope' } })).toThrow(/source sha256 must be a sha256 hex digest/);
  });
  it('rejects a check whose baselineCalls is not a positive integer', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], baselineCalls: 0 }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/baselineCalls must be a positive integer/);
  });
  it('rejects a check whose cascadeInputTokens is not a non-negative integer', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], cascadeInputTokens: -1 }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/cascadeInputTokens must be a non-negative integer/);
  });
  it('rejects a check whose cascadeCalls exceeds baselineCalls', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], cascadeCalls: 999 }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/cascadeCalls must not exceed baselineCalls/);
  });
  it('rejects a check with a non-boolean prefilterResolves', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], prefilterResolves: 1 as unknown as boolean }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/prefilterResolves must be a boolean/);
  });
  it('rejects a check with a non-boolean prefilterAgrees', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], prefilterAgrees: 1 as unknown as boolean }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/prefilterAgrees must be a boolean/);
  });
  it('rejects a non-string check id', () => {
    const inp = loadFixture();
    const checks: Check[] = [{ ...inp.checks[0], id: 5 as unknown as string }, ...inp.checks.slice(1)];
    expect(() => buildJudgeCostCascade({ ...inp, checks })).toThrow(/id must be a non-empty string/);
  });
});

// ---- real fixture smoke ----------------------------------------------------

describe('real fixture smoke', () => {
  it('the committed fixture reproduces its own digest and a passing record', () => {
    const inp = loadFixture();
    expect(inp.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    const rec = buildJudgeCostCascade(inp);
    checkJudgeCostCascade(rec, inp);
    expect(rec.verdict.replicationVerified).toBe(true);
    expect(rec.checks.readings).toHaveLength(12);
  });
});

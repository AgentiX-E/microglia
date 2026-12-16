import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PREFIX_BATCH_SCHEDULE_SCHEMA,
  buildPrefixBatchSchedule,
  checkPrefixBatchSchedule,
  prefixBatchScheduleLines,
  effectiveScheduleFactor,
  inputCost,
  savingPct,
  sha256Hex,
  type PrefixBatchScheduleInput,
} from '../prefix-batch-schedule.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/prefix-batch-schedule.json');

function loadFixture(): PrefixBatchScheduleInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<PrefixBatchScheduleInput, 'source'>;
  return { ...parsed, source: { path: 'eval/fixtures/prefix-batch-schedule.json', sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// ---- pure math -------------------------------------------------------------

describe('savingPct', () => {
  it('computes a reduction from a positive baseline', () => {
    expect(savingPct(3.3, 0.84)).toBe(74.55);
  });
  it('returns zero for no reduction', () => {
    expect(savingPct(5, 5)).toBe(0);
  });
  it('rejects a non-positive baseline', () => {
    expect(() => savingPct(0, 0)).toThrow(/baseline must be positive/);
  });
  it('rejects a negative optimized cost', () => {
    expect(() => savingPct(1, -1)).toThrow(/optimized must be non-negative/);
  });
});

describe('inputCost', () => {
  const rates = { inputPerM: 3, cachedInputPerM: 0.3 };
  it('prices the prefix at the cache-hit rate when caching is on', () => {
    // 600k*0.3 + 200k*3 = 180000 + 600000 = 780000 / 1e6 = 0.78
    expect(inputCost(600000, 200000, rates, true)).toBe(0.78);
  });
  it('prices all input at the peak rate when caching is off', () => {
    // (600k+200k)*3 / 1e6 = 2.4
    expect(inputCost(600000, 200000, rates, false)).toBe(2.4);
  });
});

describe('effectiveScheduleFactor', () => {
  it('is 1 with no schedule levers', () => {
    expect(effectiveScheduleFactor(false, false, false)).toBe(1);
  });
  it('is 0.5 with exactly one of batch/off-peak', () => {
    expect(effectiveScheduleFactor(true, false, false)).toBe(0.5);
    expect(effectiveScheduleFactor(false, true, false)).toBe(0.5);
  });
  it('caps at 0.5 when both levers are on and stacking is conservative', () => {
    expect(effectiveScheduleFactor(true, true, false)).toBe(0.5);
  });
  it('naively multiplies to 0.25 only when naiveStack is explicitly enabled', () => {
    expect(effectiveScheduleFactor(true, true, true)).toBe(0.25);
  });
});

describe('sha256Hex', () => {
  it('matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update(Buffer.from('abc')).digest('hex'));
  });
});

// ---- build / check / lines -------------------------------------------------

describe('buildPrefixBatchSchedule', () => {
  it('builds a record whose verdicts all hold on the fixture', () => {
    const rec = buildPrefixBatchSchedule(loadFixture());
    expect(rec.verdict.prefixCacheEffective).toBe(true);
    expect(rec.verdict.scheduleDiscountCapped).toBe(true);
    expect(rec.verdict.savingInConservativeBand).toBe(true);
    expect(rec.verdict.monotoneInPrefix).toBe(true);
    expect(rec.verdict.replicationVerified).toBe(true);
  });
  it('reports the conservative 74.55% saving and the naive 91.36% contrast', () => {
    const rec = buildPrefixBatchSchedule(loadFixture());
    expect(rec.cost.baselineCost).toBe(3.3);
    expect(rec.cost.optimizedCost).toBe(0.84);
    expect(rec.cost.conservativeSavingPct).toBe(74.55);
    expect(rec.cost.naiveStackedSavingPct).toBe(91.36);
    expect(rec.cost.scheduleFactor).toBe(0.5);
  });
  it('is reproducible from the same input bytes', () => {
    const a = buildPrefixBatchSchedule(loadFixture());
    const b = buildPrefixBatchSchedule(loadFixture());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('checkPrefixBatchSchedule', () => {
  it('accepts a self-consistent record', () => {
    const inp = loadFixture();
    expect(() => checkPrefixBatchSchedule(buildPrefixBatchSchedule(inp), inp)).not.toThrow();
  });
  it('rejects a schema mismatch', () => {
    const inp = loadFixture();
    const rec = { ...buildPrefixBatchSchedule(inp), schema: 'wrong' } as never;
    expect(() => checkPrefixBatchSchedule(rec, inp)).toThrow(/schema mismatch/);
  });
  it('rejects a source hash mismatch', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule(inp);
    expect(() => checkPrefixBatchSchedule({ ...rec, source: { ...rec.source, sha256: 'b'.repeat(64) } }, inp)).toThrow(/source sha256 mismatch/);
  });
  it('rejects a non-hex source hash in the record', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule(inp);
    const badInp = { ...inp, source: { ...inp.source, sha256: 'xyz' } };
    expect(() => checkPrefixBatchSchedule({ ...rec, source: { ...rec.source, sha256: 'xyz' } }, badInp)).toThrow(/sha256 must be a sha256 hex digest/);
  });
  it('rejects a drifted record', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule(inp);
    expect(() => checkPrefixBatchSchedule({ ...rec, verdict: { ...rec.verdict, scheduleDiscountCapped: false } }, inp)).toThrow(/record drifted/);
  });
});

describe('prefixBatchScheduleLines', () => {
  it('prints the metric, verdicts and the conservative-vs-naive contrast', () => {
    const rec = buildPrefixBatchSchedule(loadFixture());
    const lines = prefixBatchScheduleLines(rec);
    expect(lines.some((l) => l.includes('metric: prefix-batch-schedule'))).toBe(true);
    expect(lines.some((l) => l.includes('prefix cache effective: true'))).toBe(true);
    expect(lines.some((l) => l.includes('schedule discount capped: true'))).toBe(true);
    expect(lines.some((l) => l.includes('saving in conservative band: true'))).toBe(true);
    expect(lines.some((l) => l.includes('monotone in prefix: true'))).toBe(true);
    expect(lines.some((l) => l.includes('conservative saving: 74.55%'))).toBe(true);
    expect(lines.some((l) => l.includes('naive stacked saving: 91.36%'))).toBe(true);
  });
  it('prints FALSIFIED when replication fails', () => {
    const inp = loadFixture();
    const bad = { ...inp, levers: { ...inp.levers, naiveStack: true } };
    const lines = prefixBatchScheduleLines(buildPrefixBatchSchedule(bad));
    expect(lines.some((l) => l.includes('schedule discount capped: false'))).toBe(true);
    expect(lines.some((l) => l.includes('replication verified: FALSIFIED'))).toBe(true);
  });
});

// ---- validation ------------------------------------------------------------

describe('input validation', () => {
  it('rejects a wrong schema', () => {
    expect(() => buildPrefixBatchSchedule({ ...loadFixture(), schema: 'x' })).toThrow(/schema mismatch/);
  });
  it('rejects an empty source path', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, source: { ...inp.source, path: '' } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-string source path', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, source: { ...inp.source, path: 7 as unknown as string } })).toThrow(/must be a non-empty string/);
  });
  it('rejects a non-hex fixture sha256', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, source: { ...inp.source, sha256: 'nope' } })).toThrow(/source sha256 must be a sha256 hex digest/);
  });
  it('rejects a NaN threshold', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minSavingPct: Number.NaN } })).toThrow(/must be a finite number/);
  });
  it('rejects a negative prefix token count', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, workload: { ...inp.workload, prefixTokens: -1 } })).toThrow(/prefixTokens must be non-negative/);
  });
  it('rejects a zero rate', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, rateCard: { ...inp.rateCard, inputPerM: 0 } })).toThrow(/inputPerM must be positive/);
  });
  it('rejects a cached rate above the peak rate', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, rateCard: { ...inp.rateCard, cachedInputPerM: 5 } })).toThrow(/cachedInputPerM must not exceed inputPerM/);
  });
  it('rejects a non-positive cached rate', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, rateCard: { ...inp.rateCard, cachedInputPerM: 0 } })).toThrow(/cachedInputPerM must be positive/);
  });
  it('rejects a non-positive output rate', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, rateCard: { ...inp.rateCard, outputPerM: 0 } })).toThrow(/outputPerM must be positive/);
  });
  it('rejects a non-boolean cache lever', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, levers: { ...inp.levers, cache: 1 as unknown as boolean } })).toThrow(/cache must be a boolean/);
  });
  it('rejects minSavingPct above maxSavingPct', () => {
    const inp = loadFixture();
    expect(() => buildPrefixBatchSchedule({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minSavingPct: 90 } })).toThrow(/minSavingPct must not exceed maxSavingPct/);
  });
});

// ---- falsifiability --------------------------------------------------------

describe('falsifiability', () => {
  it('disabling the cache flips prefixCacheEffective false', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule({ ...inp, levers: { ...inp.levers, cache: false } });
    expect(rec.verdict.prefixCacheEffective).toBe(false);
    expect(rec.verdict.replicationVerified).toBe(false);
  });
  it('naive stacking flips scheduleDiscountCapped false', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule({ ...inp, levers: { ...inp.levers, naiveStack: true } });
    expect(rec.verdict.scheduleDiscountCapped).toBe(false);
    expect(rec.cost.scheduleFactor).toBe(0.25);
  });
  it('a too-high saving band flips savingInConservativeBand false', () => {
    const inp = loadFixture();
    const rec = buildPrefixBatchSchedule({ ...inp, verdictThresholds: { ...inp.verdictThresholds, minSavingPct: 80, maxSavingPct: 85 } });
    expect(rec.verdict.savingInConservativeBand).toBe(false);
  });
});

// ---- real fixture smoke ----------------------------------------------------

describe('real fixture smoke', () => {
  it('the committed fixture reproduces its own digest and a passing record', () => {
    const inp = loadFixture();
    expect(inp.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    const rec = buildPrefixBatchSchedule(inp);
    checkPrefixBatchSchedule(rec, inp);
    expect(rec.verdict.replicationVerified).toBe(true);
  });
});

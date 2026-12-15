import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import {
  buildCrossRepVariance,
  checkCrossRepVariance,
  crossRepVarianceLines,
  CROSS_REP_VARIANCE_SCHEMA,
  CROSS_REP_VARIANCE_METRIC,
  type CrossRepVarianceInput,
  type RepInput,
} from '../cross-rep-variance.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../../../');

function rep(id: string, group: string, control: readonly boolean[], treatment: readonly boolean[]): RepInput {
  return { id, group, control, treatment };
}

function sha(seed: string): string {
  // A deterministic 64-hex placeholder; the module checks shape, not provenance.
  const hex = [...seed].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return (hex + '0'.repeat(64)).slice(0, 64);
}

function fixture(): CrossRepVarianceInput {
  return {
    id: 'poc-cross-rep-variance',
    command: 'pnpm eval:cross-rep-variance -- --record poc-cross-rep-variance-r327 --write',
    sources: [
      { path: 'a.json', sha256: sha('a') },
      { path: 'b.json', sha256: sha('b') },
      { path: 'c.json', sha256: sha('c') },
      { path: 'd.json', sha256: sha('d') },
    ],
    controlArm: 'reference',
    treatmentArm: 'memory',
    reps: [
      rep('rA-1', 'rA', [false, false, true, true], [true, false, true, false]),
      rep('rA-2', 'rA', [false, true, true, true], [true, true, false, true]),
      rep('rB-1', 'rB', [false, false, false, true], [true, true, false, true]),
      rep('rB-2', 'rB', [false, false, true, true], [true, true, true, false]),
    ],
  };
}

describe('cross-rep variance projection', () => {
  it('fixes the schema and metric', () => {
    expect(CROSS_REP_VARIANCE_SCHEMA).toBe('microglia.cross-rep-variance/1');
    expect(CROSS_REP_VARIANCE_METRIC).toBe('gain-regression@cross-rep@success@1');
  });

  it('computes each rep 2x2 contingency from paired wins', () => {
    const record = buildCrossRepVariance(fixture());
    const first = record.reps[0]!;
    expect(first.games).toBe(4);
    // control [F,F,T,T], treatment [T,F,T,F] -> gain(0), bothLose(1), bothWin(2), regression(3)
    expect(first.flips).toEqual({ gain: 1, regression: 1, bothWin: 1, bothLose: 1, gainEligible: 2, regressionEligible: 2 });
    expect(first.gain.ratePct).toBe(50);
    expect(first.regression.ratePct).toBe(50);
    expect(first.netDeltaPp).toBe(0);
  });

  it('keeps Wilson intervals on each rep eligible set', () => {
    const first = buildCrossRepVariance(fixture()).reps[0]!;
    expect(first.gain.ciLowPct).toBeLessThan(first.gain.ratePct);
    expect(first.gain.ciHighPct).toBeGreaterThan(first.gain.ratePct);
    expect(first.gain.ciHighPct).toBeLessThanOrEqual(100);
    expect(first.regression.ciLowPct).toBeGreaterThanOrEqual(0);
  });

  it('summarizes overall with sample SD, SE and t interval', () => {
    const record = buildCrossRepVariance(fixture());
    const gain = record.overall.gain!;
    expect(gain.n).toBe(4);
    expect(gain.meanPct).toBeGreaterThan(0);
    expect(gain.sdPct).toBeGreaterThan(0);
    expect(gain.sePct).toBeCloseTo(gain.sdPct / Math.sqrt(gain.n), 3);
    expect(gain.tCritical).toBe(3.182); // df = 3
    expect(gain.ciLowPct).toBeCloseTo(gain.meanPct - gain.tCritical * gain.sePct, 2);
    expect(gain.ciHighPct).toBeCloseTo(gain.meanPct + gain.tCritical * gain.sePct, 2);
    expect(gain.minPct).toBeLessThanOrEqual(gain.meanPct);
    expect(gain.maxPct).toBeGreaterThanOrEqual(gain.meanPct);
  });

  it('groups reps and summarizes each group', () => {
    const record = buildCrossRepVariance(fixture());
    expect(record.byGroup.map((g) => g.group)).toEqual(['rA', 'rB']);
    expect(record.byGroup[0]!.reps).toBe(2);
    expect(record.byGroup[0]!.gain.n).toBe(2);
    expect(record.byGroup[0]!.gain.tCritical).toBe(12.706); // df = 1
    expect(record.byGroup[1]!.gain.tCritical).toBe(12.706);
  });

  it('counts sign flips and zero-eligible reps', () => {
    const record = buildCrossRepVariance(fixture());
    expect(record.signFlips).toEqual({ netNegative: 0, gainZero: 0, regressionZero: 1 });
  });

  it('reports a correct census', () => {
    const record = buildCrossRepVariance(fixture());
    expect(record.census).toEqual({ reps: 4, groups: 2, games: 16, gains: 6, regressions: 3 });
  });

  it('records arm names and metric on the record', () => {
    const record = buildCrossRepVariance(fixture());
    expect(record.controlArm).toBe('reference');
    expect(record.treatmentArm).toBe('memory');
    expect(record.metric).toBe(CROSS_REP_VARIANCE_METRIC);
  });

  it('produces deterministic census and per-rep lines', () => {
    const lines = crossRepVarianceLines(buildCrossRepVariance(fixture()));
    // 1 census + 4 reps + 2 groups + 1 overall = 8
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('reps=4 groups=2 games=16');
    expect(lines[1]).toContain('[cross-rep] rA-1 (rA)');
    expect(lines[1]).toContain('Gain=50.00%');
    expect(lines[6]).toContain('group=rB n=2');
    expect(lines[7]).toContain('overall');
  });

  it('round-trips through check', () => {
    const input = fixture();
    const record = buildCrossRepVariance(input);
    expect(() => checkCrossRepVariance(record, input)).not.toThrow();
  });

  it('refuses a stored record of the wrong schema', () => {
    const input = fixture();
    const record = JSON.parse(JSON.stringify(buildCrossRepVariance(input)));
    record.schema = 'microglia.wrong/1';
    expect(() => checkCrossRepVariance(record, input)).toThrow(/record is not/);
  });

  it('refuses a drifted stored record', () => {
    const input = fixture();
    const record = buildCrossRepVariance(input);
    (record as any).census.gains = 999;
    expect(() => checkCrossRepVariance(record, input)).toThrow(/does not recompute/);
  });
});

describe('cross-rep variance input validation', () => {
  it('refuses empty or non-list reps', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, reps: [] })).toThrow(/reps/);
    expect(() => buildCrossRepVariance({ ...base, reps: 'x' as any })).toThrow(/reps must be a list/);
  });

  it('refuses fewer than two reps', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, reps: [base.reps[0]!] })).toThrow(/at least two reps/);
  });

  it('refuses a group with a single rep', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, reps: [base.reps[0]!, base.reps[2]!] })).toThrow(/at least two reps/);
  });

  it('refuses a malformed rep object', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, reps: [null, base.reps[1]!, base.reps[2]!, base.reps[3]!] })).toThrow(/not an object/);
  });

  it('refuses empty or duplicate rep ids', () => {
    const base = fixture();
    const dup = [base.reps[0]!, { ...base.reps[0]! }, base.reps[2]!, base.reps[3]!];
    expect(() => buildCrossRepVariance({ ...base, reps: dup })).toThrow(/duplicate rep id/);
    const empty = [...base.reps];
    (empty[0] as any).id = '';
    expect(() => buildCrossRepVariance({ ...base, reps: empty })).toThrow(/rep id/);
  });

  it('refuses an empty or non-list game array', () => {
    const base = fixture();
    const bad = [...base.reps];
    bad[0] = { ...base.reps[0]!, control: [] };
    expect(() => buildCrossRepVariance({ ...base, reps: bad })).toThrow(/at least one game/);
    const bad2 = [...base.reps];
    bad2[0] = { ...base.reps[0]!, treatment: 'x' as any };
    expect(() => buildCrossRepVariance({ ...base, reps: bad2 })).toThrow(/treatment must be a list/);
    const bad3 = [...base.reps];
    bad3[0] = { ...base.reps[0]!, control: 'x' as any };
    expect(() => buildCrossRepVariance({ ...base, reps: bad3 })).toThrow(/control must be a list/);
  });

  it('refuses mismatched control and treatment lengths', () => {
    const base = fixture();
    const bad = [...base.reps];
    (bad[0] as any).treatment = [true, false];
    expect(() => buildCrossRepVariance({ ...base, reps: bad })).toThrow(/same number of games/);
  });

  it('refuses non-boolean wins', () => {
    const base = fixture();
    const bad = [...base.reps];
    bad[0] = { ...base.reps[0]!, control: [true, false, 1, true] as any };
    expect(() => buildCrossRepVariance({ ...base, reps: bad })).toThrow(/control win/);
    const bad2 = [...base.reps];
    bad2[0] = { ...base.reps[0]!, treatment: [true, false, true, null] as any };
    expect(() => buildCrossRepVariance({ ...base, reps: bad2 })).toThrow(/treatment win/);
  });

  it('refuses reps with different game counts', () => {
    const base = fixture();
    const bad = [...base.reps];
    (bad[1] as any).control = [true, false, true];
    (bad[1] as any).treatment = [true, true, false];
    expect(() => buildCrossRepVariance({ ...base, reps: bad })).toThrow(/game count/);
  });

  it('refuses empty arm names', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, controlArm: '' })).toThrow(/controlArm/);
    expect(() => buildCrossRepVariance({ ...base, treatmentArm: '' })).toThrow(/treatmentArm/);
  });

  it('refuses empty or malformed sources', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, sources: [] })).toThrow(/sources/);
    expect(() => buildCrossRepVariance({ ...base, sources: [{ path: '', sha256: sha('a') }] })).toThrow(/source path/);
    expect(() => buildCrossRepVariance({ ...base, sources: [{ path: 'a.json', sha256: 'xyz' }] })).toThrow(/sha256/);
  });

  it('refuses a non-object source', () => {
    const base = fixture();
    expect(() => buildCrossRepVariance({ ...base, sources: [null] })).toThrow(/not an object/);
  });

  it('refuses duplicate source paths', () => {
    const base = fixture();
    const sources = [...base.sources, { ...base.sources[0]! }];
    expect(() => buildCrossRepVariance({ ...base, sources })).toThrow(/duplicate source path/);
  });

  it('refuses an empty rep group', () => {
    const base = fixture();
    const reps = [...base.reps];
    reps[0] = { ...base.reps[0]!, group: '' };
    expect(() => buildCrossRepVariance({ ...base, reps })).toThrow(/rep group/);
  });

  it('falls back to the normal critical value beyond 30 degrees of freedom', () => {
    const base = fixture();
    // 32 reps -> df=31 overall -> tCritical falls back to Z95 (1.96).
    const reps = Array.from({ length: 32 }, (_, i) =>
      rep(`r${String(i)}`, i % 2 === 0 ? 'gA' : 'gB', [false, true, false, true], [true, true, false, false]),
    );
    const record = buildCrossRepVariance({ ...base, reps });
    expect(record.overall.gain.tCritical).toBeCloseTo(1.959963984540054, 6);
  });
});

describe('cross-rep variance on the real archived arms', () => {
  function realRep(repId: string, group: string): RepInput {
    const read = (arm: string): boolean[] => {
      const d = JSON.parse(readFileSync(path.join(REPO_ROOT, 'eval/results/history', `${repId}-arm-${arm}.json`), 'utf8'));
      return d.per_task.map((task: any) => Boolean(task.outcomes[0]));
    };
    const control = read('reference');
    const treatment = read('memory');
    expect(control).toHaveLength(40);
    expect(treatment).toHaveLength(40);
    return rep(repId, group, control, treatment);
  }

  function realInput(): CrossRepVarianceInput {
    const source = (p: string) => ({ path: p, sha256: sha(p) });
    return {
      id: 'poc-cross-rep-variance-r327',
      command: 'pnpm eval:cross-rep-variance -- --record poc-cross-rep-variance-r327 --write',
      sources: [
        source('eval/results/history/r312-rep1-arm-reference.json'),
        source('eval/results/history/r312-rep1-arm-memory.json'),
        source('eval/results/history/r314-rep4-arm-reference.json'),
        source('eval/results/history/r314-rep4-arm-memory.json'),
      ],
      controlArm: 'reference',
      treatmentArm: 'memory',
      reps: [
        realRep('r312-rep1', 'r312'),
        realRep('r312-rep2', 'r312'),
        realRep('r312-rep3', 'r312'),
        realRep('r314-rep1', 'r314'),
        realRep('r314-rep2', 'r314'),
        realRep('r314-rep3', 'r314'),
        realRep('r314-rep4', 'r314'),
      ],
    };
  }

  it('reproduces the seven-rep census', () => {
    const record = buildCrossRepVariance(realInput());
    expect(record.census).toEqual({ reps: 7, groups: 2, games: 280, gains: 23, regressions: 11 });
    expect(record.signFlips).toEqual({ netNegative: 1, gainZero: 0, regressionZero: 1 });
  });

  it('reproduces the overall Gain/Regression/Net summaries', () => {
    const record = buildCrossRepVariance(realInput());
    expect(record.overall.gain.meanPct).toBe(60.4762);
    expect(record.overall.gain.sdPct).toBe(19.3581);
    expect(record.overall.gain.sePct).toBe(7.3167);
    expect(record.overall.gain.tCritical).toBe(2.447);
    expect(record.overall.gain.ciLowPct).toBe(42.5723);
    expect(record.overall.gain.ciHighPct).toBe(78.3801);
    expect(record.overall.regression.meanPct).toBe(4.5421);
    expect(record.overall.regression.ciLowPct).toBe(1.5236);
    expect(record.overall.regression.ciHighPct).toBe(7.5605);
    expect(record.overall.net.meanPct).toBe(4.2857);
    expect(record.overall.net.ciLowPct).toBe(1.0946);
    expect(record.overall.net.ciHighPct).toBe(7.4769);
  });

  it('exposes the store-configuration sensitivity as a group gap', () => {
    const record = buildCrossRepVariance(realInput());
    const r312 = record.byGroup.find((g) => g.group === 'r312')!;
    const r314 = record.byGroup.find((g) => g.group === 'r314')!;
    expect(r312.gain.meanPct).toBe(41.1111);
    expect(r314.gain.meanPct).toBe(75);
    expect(r314.gain.meanPct - r312.gain.meanPct).toBeCloseTo(33.8889, 3);
    expect(r312.net.minPct).toBe(-2.5); // a negative net in the older store configuration
    expect(r314.net.minPct).toBeGreaterThan(0);
  });
});

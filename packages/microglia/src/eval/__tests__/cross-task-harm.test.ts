/**
 * The cross-task harm audit is arithmetic over archived published scalars. These tests pin every
 * branch: validation of each field, count/rate exchange, direction and resolve logic, recovery
 * share clamping, byte-for-byte check, print lines and the comparability dimensions. A smoke over
 * the seven real archived artefacts pins the published reading so the narrative cannot drift.
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  BREAK_EVEN_EXCHANGE,
  CROSS_TASK_HARM_METRIC,
  CROSS_TASK_HARM_SCHEMA,
  buildCrossTaskHarm,
  checkCrossTaskHarm,
  crossTaskHarmLines,
  type CrossTaskHarmInput,
  type TaskInput,
} from '../cross-task-harm.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../../../');

const SOURCES = [
  { path: 'a.json', sha256: 'a'.repeat(64) },
  { path: 'b.json', sha256: 'b'.repeat(64) },
];

function task(over: Partial<TaskInput> & { task: string }): TaskInput {
  const base: TaskInput = {
    task: over.task,
    metric: 'acc',
    benchmark: 'bench',
    helps: 18,
    harms: 2,
    repairable: 20,
    breakable: 20,
    netPp: 8,
    netInterval: { lowPct: 2, highPct: 14 },
    mechanism: 'usage-side',
    gate: { bestRecoveryPp: 0, ceilingPp: 0, anyGateClears: false },
  };
  // Copy only keys actually present, so explicit null / malformed overrides survive for validation tests.
  for (const key of Object.keys(over) as (keyof TaskInput)[]) {
    (base as Record<string, unknown>)[key] = (over as Record<string, unknown>)[key];
  }
  return base;
}

function fixture(): CrossTaskHarmInput {
  return {
    id: 'poc-cross-task-harm',
    command: 'pnpm eval:cross-task-harm -- --record poc-cross-task-harm-r329 --write',
    sources: SOURCES,
    tasks: [
      // Strong positive exchange, positive resolved effect, no gate.
      task({ task: 'alf', helps: 90, harms: 10, repairable: 100, breakable: 100, netPp: 5, netInterval: { lowPct: 1, highPct: 9 } }),
      // Sub-break-even exchange, negative resolved effect, gate recovers 1 of ceiling 5.
      task({
        task: 'bird',
        helps: 40,
        harms: 60,
        repairable: 100,
        breakable: 100,
        netPp: -0.7,
        netInterval: { lowPct: -1.2, highPct: -0.2 },
        mechanism: 'mixed',
        gate: { bestRecoveryPp: 1, ceilingPp: 5, anyGateClears: false },
      }),
    ],
  };
}

describe('cross-task harm projection', () => {
  it('fixes schema, metric and break-even constant', () => {
    expect(CROSS_TASK_HARM_SCHEMA).toBe('microglia.cross-task-harm/1');
    expect(CROSS_TASK_HARM_METRIC).toBe('cross-task-harm@exchange@success-and-exec@1');
    expect(BREAK_EVEN_EXCHANGE).toBe(1);
  });

  it('computes count and rate exchange with pays flag', () => {
    const r = buildCrossTaskHarm(fixture());
    const alf = r.tasks[0]!.exchange;
    expect(alf.countExchange).toBe(9);
    expect(alf.rateExchange).toBe(9);
    expect(alf.repairRatePct).toBe(90);
    expect(alf.breakRatePct).toBe(10);
    expect(alf.pays).toBe(true);
    const bird = r.tasks[1]!.exchange;
    expect(bird.countExchange).toBe(0.6667);
    expect(bird.rateExchange).toBe(0.6667);
    expect(bird.pays).toBe(false);
  });

  it('uses a different denominator so count and rate exchange diverge', () => {
    // helps/harms = 50/50 = 1.0 (pays at break-even), but repairs over a large eligible set is
    // 10% and breaks over a small eligible set is 50%, so the rate exchange is 0.2.
    const r = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 't', helps: 50, harms: 50, repairable: 500, breakable: 100, netPp: 0, netInterval: { lowPct: -1, highPct: 1 } }),
      ],
    });
    const ex = r.tasks[0]!.exchange;
    expect(ex.countExchange).toBe(1);
    expect(ex.rateExchange).toBe(0.2);
    expect(ex.pays).toBe(true);
  });

  it('returns null exchange when there are no harms', () => {
    const r = buildCrossTaskHarm({ ...fixture(), tasks: [task({ task: 't', helps: 5, harms: 0 })] });
    expect(r.tasks[0]!.exchange.countExchange).toBeNull();
    expect(r.tasks[0]!.exchange.rateExchange).toBeNull();
    expect(r.tasks[0]!.exchange.pays).toBe(false);
  });

  it('reports zero rates when an eligible set is empty', () => {
    const r = buildCrossTaskHarm({ ...fixture(), tasks: [task({ task: 't', helps: 0, harms: 0, repairable: 0, breakable: 0 })] });
    expect(r.tasks[0]!.exchange.repairRatePct).toBe(0);
    expect(r.tasks[0]!.exchange.breakRatePct).toBe(0);
    expect(r.tasks[0]!.exchange.exchangeInterval).toBeNull();
  });

  it('computes a Wilson flip interval on helps/(helps+harms)', () => {
    const r = buildCrossTaskHarm(fixture());
    const ci = r.tasks[0]!.exchange.exchangeInterval!;
    expect(ci.lowPct).toBeLessThan(90);
    expect(ci.highPct).toBeGreaterThan(90);
    expect(ci.lowPct).toBeGreaterThan(0);
  });

  it('resolves direction only when the interval excludes zero', () => {
    const r = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 'pos', netPp: 5, netInterval: { lowPct: 1, highPct: 9 } }),
        task({ task: 'neg', netPp: -5, netInterval: { lowPct: -9, highPct: -1 } }),
        task({ task: 'amb', netPp: 5, netInterval: { lowPct: -1, highPct: 9 } }),
        task({ task: 'zero-low', netPp: 5, netInterval: { lowPct: 0, highPct: 9 } }),
      ],
    });
    expect(r.tasks[0]!.direction).toBe('positive');
    expect(r.tasks[0]!.netResolves).toBe(true);
    expect(r.tasks[1]!.direction).toBe('negative');
    expect(r.tasks[2]!.direction).toBe('unresolved');
    expect(r.tasks[2]!.netResolves).toBe(false);
    expect(r.tasks[3]!.direction).toBe('unresolved');
  });

  it('clamps the recovery/ceiling share to [0,1] and handles a zero ceiling', () => {
    const r = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 'over', gate: { bestRecoveryPp: 8, ceilingPp: 5, anyGateClears: false } }),
        task({ task: 'neg', gate: { bestRecoveryPp: -1, ceilingPp: 5, anyGateClears: false } }),
        task({ task: 'zero', gate: { bestRecoveryPp: 3, ceilingPp: 0, anyGateClears: false } }),
      ],
    });
    expect(r.tasks[0]!.recoveryShare).toBe(1);
    expect(r.tasks[1]!.recoveryShare).toBe(0);
    expect(r.tasks[2]!.recoveryShare).toBe(0);
  });

  it('marks the verdict non-homogeneous when directions differ', () => {
    const r = buildCrossTaskHarm(fixture());
    expect(r.verdict).toEqual({ tasks: 2, positiveCount: 1, negativeCount: 1, exchangeGap: 8.3333, homogeneous: false });
    expect(r.census).toEqual({ tasks: 2, sources: 2, helps: 130, harms: 70, gatesCleared: 0 });
  });

  it('marks homogeneous only when all tasks share one resolved direction', () => {
    const allPos = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 'a', netPp: 5, netInterval: { lowPct: 1, highPct: 9 } }),
        task({ task: 'b', netPp: 6, netInterval: { lowPct: 2, highPct: 10 } }),
      ],
    });
    expect(allPos.verdict.homogeneous).toBe(true);
    const allNeg = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 'a', netPp: -5, netInterval: { lowPct: -9, highPct: -1 } }),
        task({ task: 'b', netPp: -6, netInterval: { lowPct: -10, highPct: -2 } }),
      ],
    });
    expect(allNeg.verdict.homogeneous).toBe(true);
    // An unresolved task makes it non-homogeneous.
    const mixed = buildCrossTaskHarm({
      ...fixture(),
      tasks: [task({ task: 'a' }), task({ task: 'b', netInterval: { lowPct: -1, highPct: 9 } })],
    });
    expect(mixed.verdict.homogeneous).toBe(false);
  });

  it('reports a null exchangeGap when fewer than two tasks carry a ratio', () => {
    const r = buildCrossTaskHarm({ ...fixture(), tasks: [task({ task: 'only', harms: 0 })] });
    expect(r.verdict.exchangeGap).toBeNull();
  });

  it('declares the five comparability dimensions', () => {
    const r = buildCrossTaskHarm(fixture());
    expect(r.dimensions.map((d) => d.status)).toEqual([
      'comparable',
      'comparable',
      'not-comparable',
      'not-comparable',
      'not-comparable',
    ]);
    expect(r.dimensions.every((d) => d.reason.length > 0)).toBe(true);
  });

  it('counts cleared gates in the census', () => {
    const r = buildCrossTaskHarm({
      ...fixture(),
      tasks: [
        task({ task: 'a', gate: { bestRecoveryPp: 1, ceilingPp: 2, anyGateClears: true } }),
        task({ task: 'b', gate: { bestRecoveryPp: 0, ceilingPp: 2, anyGateClears: false } }),
      ],
    });
    expect(r.census.gatesCleared).toBe(1);
  });

  it('recomputes byte-for-byte and refuses a drifted or wrong-schema record', () => {
    const input = fixture();
    const record = buildCrossTaskHarm(input);
    expect(() => checkCrossTaskHarm(record, input)).not.toThrow();
    const drifted: unknown = JSON.parse(JSON.stringify(record));
    (drifted as { id: string }).id = 'drifted';
    expect(() => checkCrossTaskHarm(drifted as never, input)).toThrow(/does not recompute/);
    expect(() => checkCrossTaskHarm({ ...record, schema: 'wrong' } as never, input)).toThrow(/not a/);
    expect(() => checkCrossTaskHarm(null as never, input)).toThrow(/not a/);
  });

  it('prints a census, one line per task/dimension and a verdict', () => {
    const lines = crossTaskHarmLines(buildCrossTaskHarm(fixture()));
    expect(lines[0]).toContain('tasks=2 sources=2 helps=130 harms=70');
    expect(lines.some((l) => l.includes('alf/') && l.includes('exchange=9.0000') && l.includes('dir=positive'))).toBe(true);
    expect(lines.some((l) => l.includes('bird/') && l.includes('pays=false') && l.includes('dir=negative'))).toBe(true);
    expect(lines.some((l) => l.includes('dim exchange ratio=comparable'))).toBe(true);
    expect(lines.some((l) => l.includes('dim accuracy level=not-comparable'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('verdict tasks=2 positive=1 negative=1');
  });

  it('prints n/a for a null exchange and a null gap', () => {
    const r = buildCrossTaskHarm({ ...fixture(), tasks: [task({ task: 'only', helps: 0, harms: 0 })] });
    const lines = crossTaskHarmLines(r);
    expect(lines.some((l) => l.includes('exchange=n/a') && l.includes('rate=n/a'))).toBe(true);
    expect(lines.some((l) => l.includes('flipci=[n/a]'))).toBe(true); // no flips at all
    expect(lines[lines.length - 1]).toContain('exchangeGap=n/a');
  });
});

describe('cross-task harm validation', () => {
  const bad = (mutate: (input: CrossTaskHarmInput) => unknown, message: string) => {
    const input = fixture();
    expect(() => buildCrossTaskHarm(mutate(input) as never)).toThrow(message);
  };

  it('rejects a non-empty id and command requirement', () => {
    bad((i) => ({ ...i, id: '' }), /id must be a non-empty string/);
    bad((i) => ({ ...i, command: 1 }), /command must be a non-empty string/);
  });

  it('rejects malformed sources', () => {
    bad((i) => ({ ...i, sources: [] }), /sources must be a non-empty list/);
    bad((i) => ({ ...i, sources: 'x' }), /sources must be a non-empty list/);
    bad((i) => ({ ...i, sources: [null] }), /a source is not an object/);
    bad((i) => ({ ...i, sources: [{ path: '', sha256: 'a'.repeat(64) }] }), /source path/);
    bad((i) => ({ ...i, sources: [{ path: 'a', sha256: 'xyz' }] }), /sha256 must be 64/);
    bad((i) => ({ ...i, sources: [{ path: 'a', sha256: 'a'.repeat(64) }, { path: 'a', sha256: 'b'.repeat(64) }] }), /duplicate source path/);
  });

  it('rejects malformed task lists', () => {
    bad((i) => ({ ...i, tasks: [] }), /tasks must be a non-empty list/);
    bad((i) => ({ ...i, tasks: 'x' }), /tasks must be a non-empty list/);
    bad((i) => ({ ...i, tasks: [null] }), /a task is not an object/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a' }), task({ task: 'a' })] }), /duplicate task/);
  });

  it('rejects malformed task scalar fields', () => {
    bad((i) => ({ ...i, tasks: [task({ task: '' })] }), /task must be a non-empty string/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', metric: 1 })] }), /a.metric must be a non-empty string/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', benchmark: '' })] }), /a.benchmark must be a non-empty string/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', helps: -1 })] }), /helps must be a non-negative integer/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', helps: 1.5 })] }), /helps must be a non-negative integer/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', harms: 'x' })] }), /harms must be a finite number/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', repairable: 4, helps: 5 })] }), /helps exceed the repairable set/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', breakable: 4, harms: 5 })] }), /harms exceed the breakable set/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', netPp: 101 })] }), /netPp must be a percentage/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', netPp: 'x' })] }), /netPp must be a finite number/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', mechanism: 'magic' })] }), /invalid mechanism class/);
  });

  it('rejects malformed net intervals', () => {
    bad((i) => ({ ...i, tasks: [task({ task: 'a', netInterval: null })] }), /netInterval is not an object/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', netInterval: { lowPct: 5, highPct: 1 } })] }), /low exceeds high/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', netInterval: { lowPct: 'x', highPct: 1 } })] }), /lowPct must be a finite number/);
  });

  it('rejects malformed gate readings', () => {
    bad((i) => ({ ...i, tasks: [task({ task: 'a', gate: null })] }), /gate is not an object/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', gate: { bestRecoveryPp: 'x', ceilingPp: 1, anyGateClears: false } })] }), /bestRecoveryPp must be a finite number/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', gate: { bestRecoveryPp: 1, ceilingPp: -1, anyGateClears: false } })] }), /ceilingPp must be non-negative/);
    bad((i) => ({ ...i, tasks: [task({ task: 'a', gate: { bestRecoveryPp: 1, ceilingPp: 1, anyGateClears: 'x' } })] }), /anyGateClears is not a boolean/);
  });
});

describe('cross-task harm real archived smoke', () => {
  it('pins the published ALFWorld-vs-BIRD reading over the seven real artefacts', () => {
    const files = [
      'poc-gain-regression-r326.json',
      'poc-cross-rep-variance-r327.json',
      'poc-stall-mechanics-r328.json',
      'poc-admission.json',
      'poc-out-of-sample.json',
      'poc-validity.json',
      'poc-ledger.json',
    ];
    const texts = files.map((f) => readFileSync(path.join(REPO_ROOT, `eval/results/${f}`), 'utf8'));
    type Contingency = { gain: number; regression: number; gainEligible: number; regressionEligible: number };
    type GainDoc = { pairs: { contingency: Contingency }[] };
    type VarDoc = { overall: { net: { meanPct: number; ciLowPct: number; ciHighPct: number } } };
    type StallDoc = { overall: unknown[] };
    type ExchangeCell = { repaired: number; broken: number; repairable: number; breakable: number };
    type AdmissionDoc = { exchange: { all: ExchangeCell }; ceiling: { admissionPp: number } };
    type OosDoc = {
      train: { clustered: { pointPp: number; lowPp: number; highPp: number }; gate: { improvementPp: number } };
    };
    type ValidityDoc = { verdicts: unknown[] };
    type LedgerDoc = { replication: { rules: number } };
    const gain = JSON.parse(texts[0]!) as GainDoc;
    const variance = JSON.parse(texts[1]!) as VarDoc;
    const stall = JSON.parse(texts[2]!) as StallDoc;
    const admission = JSON.parse(texts[3]!) as AdmissionDoc;
    const oos = JSON.parse(texts[4]!) as OosDoc;
    const validity = JSON.parse(texts[5]!) as ValidityDoc;
    const ledger = JSON.parse(texts[6]!) as LedgerDoc;

    const alfHelps = gain.pairs.reduce((s, p) => s + p.contingency.gain, 0);
    const alfHarms = gain.pairs.reduce((s, p) => s + p.contingency.regression, 0);
    const alfRepairable = gain.pairs.reduce((s, p) => s + p.contingency.gainEligible, 0);
    const alfBreakable = gain.pairs.reduce((s, p) => s + p.contingency.regressionEligible, 0);
    const ex = admission.exchange.all;
    const clustered = oos.train.clustered;

    const input: CrossTaskHarmInput = {
      id: 'poc-cross-task-harm-r329',
      command: 'pnpm eval:cross-task-harm -- --record poc-cross-task-harm-r329 --write',
      sources: files.map((f, i) => ({
        path: `eval/results/${f}`,
        sha256: createHash('sha256').update(texts[i]!, 'utf8').digest('hex'),
      })),
      tasks: [
        task({
          task: 'alfworld',
          metric: 'success@1',
          benchmark: 'ALFWorld QCRI 274 games',
          helps: alfHelps,
          harms: alfHarms,
          repairable: alfRepairable,
          breakable: alfBreakable,
          netPp: variance.overall.net.meanPct,
          netInterval: { lowPct: variance.overall.net.ciLowPct, highPct: variance.overall.net.ciHighPct },
          mechanism: 'usage-side',
          gate: { bestRecoveryPp: 0, ceilingPp: 0, anyGateClears: false },
        }),
        task({
          task: 'bird',
          metric: 'execution accuracy',
          benchmark: 'BIRD train 7000 / dev 1534',
          helps: ex.repaired,
          harms: ex.broken,
          repairable: ex.repairable,
          breakable: ex.breakable,
          netPp: clustered.pointPp,
          netInterval: { lowPct: clustered.lowPp, highPct: clustered.highPp },
          mechanism: 'mixed',
          gate: { bestRecoveryPp: oos.train.gate.improvementPp, ceilingPp: admission.ceiling.admissionPp, anyGateClears: false },
        }),
      ],
    };
    // Touch the three extra sources so the smoke fails if any is malformed for the CLI bridge.
    expect(stall.overall.length).toBeGreaterThan(0);
    expect(validity.verdicts.length).toBeGreaterThan(0);
    expect(ledger.replication.rules).toBeGreaterThan(0);

    const stored = JSON.parse(readFileSync(path.join(REPO_ROOT, 'eval/results/poc-cross-task-harm-r329.json'), 'utf8'));
    expect(() => checkCrossTaskHarm(stored, input)).not.toThrow();
    const record = buildCrossTaskHarm(input);
    expect(record.census).toEqual({ tasks: 2, sources: 7, helps: 368, harms: 247, gatesCleared: 0 });
    expect(record.verdict).toEqual({ tasks: 2, positiveCount: 1, negativeCount: 1, exchangeGap: 17.311, homogeneous: false });
    const alf = record.tasks.find((t) => t.task === 'alfworld')!;
    expect(alf.exchange.countExchange).toBe(18.1);
    expect(alf.direction).toBe('positive');
    const bird = record.tasks.find((t) => t.task === 'bird')!;
    expect(bird.exchange.countExchange).toBe(0.789);
    expect(bird.direction).toBe('negative');
    expect(bird.recoveryShare).toBe(0.1925);
  });
});

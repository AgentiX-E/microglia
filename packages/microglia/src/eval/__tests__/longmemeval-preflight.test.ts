import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LME_PREFLIGHT_METRIC,
  LME_PREFLIGHT_SCHEMA,
  buildLmePreflight,
  checkLmePreflight,
  lmePreflightLines,
  type LmeArm,
  type LmePreflightInput,
  type LmePreflightRecord,
} from '../longmemeval-preflight.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/longmemeval-preflight.json');

const SHA = 'a'.repeat(64);
const CONFIG = {
  alpha: 0.05,
  replications: 200,
  seed: 485,
  minimumPower: 0.8,
  ceilingHeadroom: 0.1,
} as const;

function loadFixture(): LmePreflightInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<LmePreflightInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/longmemeval-preflight.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

function arm(id: string, outcomes: string, extra: Partial<LmeArm> = {}): LmeArm {
  return {
    id,
    arm: `arm-${id}`,
    record: `eval/results/${id}.json`,
    sha256: SHA,
    total: outcomes.length,
    correct: [...outcomes].filter((bit) => bit === '1').length,
    cny: 1,
    calls: 8,
    outcomes,
    ...extra,
  };
}

/** 12 tasks: `a` reads six right, `b` reads all twelve, `c` ten. */
function corpus(): { readonly tasks: readonly string[]; readonly arms: readonly LmeArm[] } {
  return {
    tasks: Array.from({ length: 12 }, (_, index) => `t${String(index).padStart(2, '0')}`),
    arms: [arm('a', '000000111111'), arm('b', '111111111111'), arm('c', '111111111100')],
  };
}

function inputOf(overrides: Partial<LmePreflightInput> = {}): LmePreflightInput {
  const { tasks, arms } = corpus();
  return {
    schema: LME_PREFLIGHT_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    config: CONFIG,
    tasks,
    arms,
    reference: [],
    stratum: { name: 'knowledge-update', ids: [tasks[0] as string, tasks[1] as string] },
    ...overrides,
  };
}

describe('the committed LongMemEval family', () => {
  const input = loadFixture();
  const record = buildLmePreflight(input);

  it('identifies itself and pins the fixture bytes', () => {
    expect(record.schema).toBe(LME_PREFLIGHT_SCHEMA);
    expect(record.metric).toBe(LME_PREFLIGHT_METRIC);
    expect(record.source.sha256).toBe(input.source.sha256);
  });

  it('reads six arms and all fifteen contrasts', () => {
    expect(record.corpus.tasks).toBe(500);
    expect(record.corpus.arms).toHaveLength(6);
    expect(record.contrasts).toHaveLength(15);
    expect(record.family.arms).toBe(6);
    expect(record.family.contrasts).toBe(15);
    expect(record.corpus.arms.find((row) => row.id === 'r395')?.correct).toBe(401);
    expect(record.corpus.arms.find((row) => row.id === 'r395')?.accuracy).toBe(0.802);
  });

  it('reproduces every pair the cortex-gain record names', () => {
    const pair = record.contrasts.find((row) => row.id === 'r391->r395');
    expect(pair?.gains).toBe(21);
    expect(pair?.losses).toBe(6);
    expect(pair?.deltaPp).toBe(3);
    expect(pair?.mcnemarP).toBe(0.005925);
    expect(record.family.best.id).toBe('r391->r395');
  });

  it('does not let the winner of fifteen contrasts pass the family test', () => {
    expect(record.family.best.mcnemarP).toBeLessThan(0.01);
    expect(record.family.bonferroniP).toBe(0.088875);
    expect(record.family.observedMaxAbsNet).toBe(15);
    expect(record.family.permutationP).toBe(0.10725);
    expect(record.family.nullMaxMean).toBe(10.1845);
    expect(record.family.nullMaxP95).toBe(16);
    expect(record.verdict.familySurvives).toBe(false);
    expect(record.verdict.claimAvailable).toBe(false);
  });

  it('prices the one pre-registered contrast that could settle it', () => {
    const pr = record.preregistration;
    expect(pr.contrast).toBe('r391->r395');
    expect(pr.discordance).toBe(0.054);
    expect(pr.mde80Pp).toBe(2.9115);
    expect(pr.powerAtOnePp).toBe(0.1609);
    expect(pr.powerAtTwoPp).toBe(0.4859);
    expect(pr.powerAtThreePp).toBe(0.823);
    expect(pr.powerAtFivePp).toBe(0.9978);
    expect(pr.powerAtObserved).toBe(0.823);
    expect(pr.powerAtCiLow).toBe(0.1606);
    expect(pr.pairsForTwoPp).toBe(1060);
    expect(pr.pairsForThreePp).toBe(471);
    expect(pr.twoArmCny).toBe(5.3237);
    expect(pr.ceilingCny).toBe(5.8561);
    expect(pr.calls).toBe(1997);
    expect(pr.ceilingCalls).toBe(2197);
    expect(record.verdict.dispatchRecommended).toBe(true);
  });

  it('describes where the gains sit without testing the stratum', () => {
    expect(record.stratum.name).toBe('knowledge-update');
    expect(record.stratum.tasks).toBe(78);
    expect(record.stratum.gains).toBe(7);
    expect(record.stratum.losses).toBe(1);
    expect(record.stratum.deltaPp).toBe(7.6923);
    expect(record.stratum.outsideTasks).toBe(422);
    expect(record.stratum.outsideGains).toBe(14);
    expect(record.stratum.outsideLosses).toBe(5);
    expect(record.stratum.outsideDeltaPp).toBe(2.1327);
  });

  it('recomputes to itself and refuses a drifted record', () => {
    const checked = buildLmePreflight(input);
    expect(() => checkLmePreflight(checked, input)).not.toThrow();
    const drifted: LmePreflightRecord = { ...checked, verdict: { ...checked.verdict, dispatchRecommended: false } };
    expect(() => checkLmePreflight(drifted, input)).toThrow(/drifted/);
    expect(() => checkLmePreflight({ ...checked, schema: 'other' }, input)).toThrow(/schema mismatch/);
    expect(() => checkLmePreflight({ ...checked, source: { path: 'x', sha256: 'not-hex' } }, input)).toThrow(/sha256 hex/);
    expect(() => checkLmePreflight({ ...checked, source: { path: 'x', sha256: 'b'.repeat(64) } }, input)).toThrow(
      /source sha256 mismatch/,
    );
  });

  it('prints the reading in the order a reader needs', () => {
    const lines = lmePreflightLines(record);
    expect(lines[0]).toBe(`metric: ${LME_PREFLIGHT_METRIC}`);
    expect(lines).toContain('corpus: 500 tasks, 6 arms, 15 contrasts');
    expect(lines.some((line) => line.startsWith('best contrast: r391->r395'))).toBe(true);
    expect(lines.some((line) => line.startsWith('max statistic: observed 15'))).toBe(true);
    expect(lines.some((line) => line.includes('family survives: false'))).toBe(true);
    expect(lines.at(-1)).toBe('dispatch recommended: true');
  });
});

describe('a synthetic family', () => {
  it('orders contrasts by arm order and picks the smallest exact p', () => {
    const record = buildLmePreflight(inputOf());
    expect(record.contrasts.map((row) => row.id)).toEqual(['a->b', 'a->c', 'b->c']);
    expect(record.family.best.id).toBe('a->b');
    expect(record.family.best.gains).toBe(6);
    expect(record.family.best.losses).toBe(0);
    expect(record.family.best.deltaPp).toBe(50);
    expect(record.family.best.mcnemarP).toBe(0.03125);
    expect(record.family.bonferroniP).toBe(0.09375);
    expect(record.family.observedMaxAbsNet).toBe(6);
    const aToC = record.contrasts.find((row) => row.id === 'a->c');
    expect(aToC?.gains).toBe(6);
    expect(aToC?.losses).toBe(2);
    expect(aToC?.net).toBe(4);
    const bToC = record.contrasts.find((row) => row.id === 'b->c');
    expect(bToC?.net).toBe(-2);
  });

  it('reports the stratum as the slice of the corpus it names', () => {
    const record = buildLmePreflight(inputOf());
    expect(record.stratum.tasks).toBe(2);
    expect(record.stratum.outsideTasks).toBe(10);
    expect(record.stratum.gains).toBe(2);
    expect(record.stratum.losses).toBe(0);
    expect(record.stratum.outsideGains).toBe(4);
    expect(record.stratum.outsideLosses).toBe(0);
  });

  it('recommends a dispatch only when the family fails and power clears the bar', () => {
    const record = buildLmePreflight(inputOf());
    expect(record.family.permutationP).toBe(0.035);
    expect(record.verdict.familySurvives).toBe(true);
    expect(record.verdict.claimAvailable).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);

    const strict = { ...CONFIG, alpha: 0.01 };
    const easier = buildLmePreflight(inputOf({ config: { ...strict, minimumPower: 0.5 } }));
    expect(easier.verdict.familySurvives).toBe(false);
    expect(easier.preregistration.powerAtObserved).toBe(0.6878);
    expect(easier.verdict.dispatchRecommended).toBe(true);

    const underpowered = buildLmePreflight(inputOf({ config: strict }));
    expect(underpowered.verdict.dispatchRecommended).toBe(false);
  });

  it('breaks a tie on the wider net and then on the pair id', () => {
    const arms = [arm('a', '0000'), arm('b', '1100'), arm('c', '1100')];
    const record = buildLmePreflight(
      inputOf({
        tasks: ['t1', 't2', 't3', 't4'],
        arms,
        stratum: { name: 'knowledge-update', ids: ['t1'] },
      }),
    );
    // a->b and a->c both gain two with no loss; b->c never disagrees.
    expect(record.contrasts.map((row) => [row.id, row.net, row.mcnemarP])).toEqual([
      ['a->b', 2, 0.5],
      ['a->c', 2, 0.5],
      ['b->c', 0, 1],
    ]);
    expect(record.family.best.id).toBe('a->b');
  });

  it('prints a single-arm-free reading with the verdict flags', () => {
    const record = buildLmePreflight(inputOf());
    const lines = lmePreflightLines(record);
    expect(lines.some((line) => line.startsWith('arm a: arm-a correct 6 (0.5)'))).toBe(true);
    expect(lines.some((line) => line.includes('preregistration: a->b, 12 pairs'))).toBe(true);
    expect(lines.some((line) => line.startsWith('stratum knowledge-update: 2 tasks'))).toBe(true);
    expect(lines.some((line) => line.startsWith('outside knowledge-update: 10 tasks'))).toBe(true);
    expect(lines.at(-1)).toBe('dispatch recommended: FALSE');
  });
});

describe('validation', () => {
  const base = inputOf();

  it('refuses an empty or duplicated task list', () => {
    expect(() => buildLmePreflight(inputOf({ tasks: [] }))).toThrow(/tasks must not be empty/);
    expect(() => buildLmePreflight(inputOf({ tasks: ['t1', 't1'] }))).toThrow(/task ids must be unique/);
  });

  it('refuses a single arm or two arms with one id', () => {
    expect(() => buildLmePreflight(inputOf({ arms: [arm('a', '000000111111')] }))).toThrow(/at least two arms/);
    expect(() =>
      buildLmePreflight(inputOf({ arms: [arm('a', '000000111111'), arm('a', '111111111111')] })),
    ).toThrow(/arm ids must be unique/);
  });

  it('refuses a configuration outside its domain', () => {
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, alpha: 0 } }))).toThrow(/alpha must lie/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, alpha: 1 } }))).toThrow(/alpha must lie/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, replications: 0 } }))).toThrow(/positive integer/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, replications: 1.5 } }))).toThrow(/positive integer/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, seed: -1 } }))).toThrow(/non-negative integer/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, seed: 1.2 } }))).toThrow(/non-negative integer/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, minimumPower: 0 } }))).toThrow(/minimum power/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, minimumPower: 1.5 } }))).toThrow(/minimum power/);
    expect(() => buildLmePreflight(inputOf({ config: { ...CONFIG, ceilingHeadroom: -0.1 } }))).toThrow(
      /ceiling headroom/,
    );
  });

  it('refuses an arm whose outcomes do not match its totals', () => {
    expect(() =>
      buildLmePreflight(
        inputOf({ arms: [arm('a', '0101'), arm('b', '111111111111'), arm('c', '111111111100')] }),
      ),
    ).toThrow(/has 4 outcomes for 12 tasks/);
    expect(() =>
      buildLmePreflight(
        inputOf({ arms: [arm('a', '000000111111', { total: 13 }), arm('b', '111111111111'), arm('c', '111111111100')] }),
      ),
    ).toThrow(/claims 13 tasks/);
    expect(() =>
      buildLmePreflight(
        inputOf({ arms: [arm('a', '00000011111x'), arm('b', '111111111111'), arm('c', '111111111100')] }),
      ),
    ).toThrow(/must be 0 or 1/);
    expect(() =>
      buildLmePreflight(
        inputOf({ arms: [arm('a', '000000111111', { correct: 5 }), arm('b', '111111111111'), arm('c', '111111111100')] }),
      ),
    ).toThrow(/carries 6 correct/);
  });

  it('refuses a reference pair it cannot reproduce', () => {
    expect(() =>
      buildLmePreflight(
        inputOf({
          reference: [{ from: 'a', to: 'b', paired: 12, gains: 6, losses: 0, deltaPp: 50, exactMcNemarP: 0.03125 }],
        }),
      ),
    ).not.toThrow();
    expect(() =>
      buildLmePreflight(
        inputOf({
          reference: [{ from: 'a', to: 'b', paired: 12, gains: 6, losses: 0, deltaPp: 49, exactMcNemarP: 0.03125 }],
        }),
      ),
    ).toThrow(/does not reproduce/);
    expect(() =>
      buildLmePreflight(
        inputOf({
          reference: [{ from: 'b', to: 'a', paired: 12, gains: 0, losses: 6, deltaPp: -50, exactMcNemarP: 0.03125 }],
        }),
      ),
    ).toThrow(/not in the family/);
    expect(() =>
      buildLmePreflight(
        inputOf({
          reference: [{ from: 'a', to: 'z', paired: 12, gains: 0, losses: 0, deltaPp: 0, exactMcNemarP: 1 }],
        }),
      ),
    ).toThrow(/names an unknown arm/);
  });

  it('refuses a stratum that is empty or outside the corpus', () => {
    expect(() => buildLmePreflight(inputOf({ stratum: { name: 'knowledge-update', ids: [] } }))).toThrow(
      /at least one task/,
    );
    expect(() =>
      buildLmePreflight(inputOf({ stratum: { name: 'knowledge-update', ids: ['t00', 'nope'] } })),
    ).toThrow(/names 1 tasks outside the corpus/);
  });

  it('keeps the fixture order of tasks as the arm order', () => {
    const record = buildLmePreflight(base);
    expect(record.corpus.tasks).toBe(12);
    expect(record.corpus.arms.map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(record.limitations.length).toBeGreaterThan(0);
  });
});

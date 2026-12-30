import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PAIR_UNIT_POWER_METRIC,
  PAIR_UNIT_POWER_SCHEMA,
  buildPairUnitPower,
  checkPairUnitPower,
  pairUnitPowerLines,
  type DesignRow,
  type PairUnitInput,
  type RepeatFold,
  type UnitFold,
} from '../pair-unit-power.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/pair-unit-power.json');

const SHA = 'b'.repeat(64);
const ASSUMPTIONS = { discordance: 0.2131, perTrajectoryUsd: 0.00558, cnyPerUsd: 7.2, replications: 200, seed: 484 } as const;

function loadFixture(): PairUnitInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<PairUnitInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/pair-unit-power.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

function fold(id: string, paired: number, evaluated: readonly string[], k: number | null = 1): UnitFold {
  return {
    id,
    record: `eval/results/${id}.json`,
    recordSha256: SHA,
    paired,
    evaluated,
    k,
    gained: 1,
    lost: 1,
    deltaPp: 0,
  };
}

function repeatFold(id: string, tasks: readonly { id: string; memory: boolean; reference: boolean }[]): RepeatFold {
  return { id, tasks };
}

const REPEATS = {
  provenance: [{ path: '.cache/x/memory.json', sha256: SHA }],
  folds: [
    repeatFold('a', [
      { id: 't1', memory: true, reference: false },
      { id: 't2', memory: false, reference: true },
      { id: 't3', memory: true, reference: true },
    ]),
    repeatFold('b', [
      { id: 't1', memory: true, reference: false },
      { id: 't2', memory: false, reference: false },
      { id: 't3', memory: false, reference: true },
    ]),
  ],
};

const DESIGNS: readonly DesignRow[] = [
  { id: 'official-40x1', label: 'one trial', tasks: 40, trials: 1, rho: 0 },
  { id: 'crossfit-114x6', label: 'planned', tasks: 114, trials: 6, rho: 0 },
  { id: 'crossfit-114x6-rho02', label: 'planned at rho 0.2', tasks: 114, trials: 6, rho: 0.2 },
];

function inputOf(overrides: Partial<PairUnitInput> = {}): PairUnitInput {
  return {
    schema: PAIR_UNIT_POWER_SCHEMA,
    assumptions: ASSUMPTIONS,
    pooled: { kept: 26, broke: 36, deltaPp: -3.4364, p: 0.252854 },
    folds: [
      fold('a', 3, ['t1', 't2', 't3']),
      fold('b', 3, ['t1', 't2', 't3']),
      fold('c', 2, [], null),
    ],
    repeats: REPEATS,
    designs: DESIGNS,
    lanes: [{ id: 'longmemeval', pairs: 500, discordant: 27 }],
    source: { path: 'inline', sha256: SHA },
    ...overrides,
  };
}

describe('the committed audit', () => {
  const input = loadFixture();
  const record = buildPairUnitPower(input);

  it('identifies itself and pins the fixture bytes', () => {
    expect(record.schema).toBe(PAIR_UNIT_POWER_SCHEMA);
    expect(record.metric).toBe(PAIR_UNIT_POWER_METRIC);
    expect(record.source).toEqual(input.source);
    expect(record.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads the unit off the folds: every scored fold pairs the tasks it evaluated, none ran more than one trial', () => {
    expect(record.unit).toEqual({
      folds: 6,
      scoredFolds: 5,
      pairedEqualsEvaluated: 5,
      foldsWithTrials: 0,
      pairUnit: 'task',
      episodesPerPairAtK1: 1,
    });
  });

  it('counts the tasks the 291 pairs actually hold', () => {
    expect(record.replication.pairs).toBe(291);
    expect(record.replication.tasks).toBe(114);
    expect(record.replication.maxAppearances).toBe(4);
    expect(record.replication.inflation).toBe(2.5526);
  });

  it('measures the repeat inflation instead of assuming it', () => {
    expect(record.repeat.folds).toBe(2);
    expect(record.repeat.tasks).toBe(40);
    expect(record.repeat.pairs).toBe(80);
    expect(record.repeat.gains).toBe(7);
    expect(record.repeat.losses).toBe(9);
    expect(record.repeat.naiveP).toBe(0.803619);
    expect(record.repeat.clusterP).toBe(0.812047);
    expect(record.repeat.discordantCorrelation).toBe(0.0102);
    expect(record.repeat.memoryOutcomeCorrelation).toBeGreaterThan(0.3);
    expect(record.repeat.referenceOutcomeCorrelation).toBeGreaterThan(0.2);
    expect(record.repeat.designEffect).toBe(1.0102);
  });

  it('prices every design in task pairs and in episodes', () => {
    const planned = record.designs.find((design) => design.id === 'crossfit-114x6');
    expect(planned).toBeDefined();
    expect(planned).toMatchObject({
      taskPairs: 114,
      episodes: 684,
      trajectories: 1368,
      costUsd: 7.6334,
      costCny: 54.9605,
      mde80TaskPp: 12.1129,
      mde80EpisodePp: 4.9451,
      powerAtFivePpTask: 0.2117,
    });
  });

  it('shows the episode MDE moving with the within-task correlation', () => {
    const flat = record.designs.find((design) => design.id === 'crossfit-114x6');
    const rho02 = record.designs.find((design) => design.id === 'crossfit-114x6-rho02');
    const rho03 = record.designs.find((design) => design.id === 'crossfit-114x6-rho03');
    expect(rho02?.mde80EpisodePp).toBe(6.9934);
    expect(rho03?.mde80EpisodePp).toBe(7.8189);
    expect(flat?.mde80EpisodePp).toBeLessThan(rho02?.mde80EpisodePp ?? 0);
    expect(rho02?.mde80EpisodePp).toBeLessThan(rho03?.mde80EpisodePp ?? 0);
    // The task-level figure does not move with rho: trials buy no task pairs.
    expect(rho02?.mde80TaskPp).toBe(flat?.mde80TaskPp);
  });

  it('prices the LongMemEval lane at its own discordance', () => {
    const lane = record.lanes[0];
    expect(lane?.id).toBe('longmemeval');
    expect(lane?.pairs).toBe(500);
    expect(lane?.discordance).toBe(0.054);
    expect(lane?.mde80Pp).toBe(2.9115);
    expect(lane?.pairsForFivePp).toBe(170);
    expect(lane?.powerAtFivePp).toBe(0.9978);
  });

  it('withdraws the planned dispatch and names the lane that can carry the claim', () => {
    expect(record.verdict).toMatchObject({
      unitMatchesPlan: false,
      plannedPairs: 684,
      planTaskPairs: 114,
      retailTaskPairs: 114,
      retailMde80Pp: 12.1129,
      tasksNeededForFivePp: 670,
      retailMultipleNeeded: 5.8772,
      clusteredAgreesWithNaive: true,
      dispatchRecommended: false,
      recommendedLane: 'longmemeval',
    });
  });
});

describe('validation', () => {
  it('refuses a foreign schema', () => {
    expect(() => buildPairUnitPower(inputOf({ schema: 'microglia.other/1' }))).toThrow(/schema must be/);
  });

  it('refuses a source that is not a sha256 digest', () => {
    expect(() => buildPairUnitPower(inputOf({ source: { path: 'x', sha256: 'nope' } }))).toThrow(/sha256 hex/);
  });

  it('refuses out-of-range assumptions', () => {
    const bad = (patch: Partial<PairUnitInput['assumptions']>) =>
      inputOf({ assumptions: { ...ASSUMPTIONS, ...patch } });
    expect(() => buildPairUnitPower(bad({ discordance: 0 }))).toThrow(/discordance/);
    expect(() => buildPairUnitPower(bad({ perTrajectoryUsd: 0 }))).toThrow(/perTrajectoryUsd/);
    expect(() => buildPairUnitPower(bad({ cnyPerUsd: 0 }))).toThrow(/cnyPerUsd/);
    expect(() => buildPairUnitPower(bad({ replications: 0 }))).toThrow(/replications/);
    expect(() => buildPairUnitPower(bad({ seed: -1 }))).toThrow(/seed/);
  });

  it('refuses an empty, duplicate or malformed fold list', () => {
    expect(() => buildPairUnitPower(inputOf({ folds: [] }))).toThrow(/folds must not be empty/);
    expect(() => buildPairUnitPower(inputOf({ folds: [fold('a', 2, [], null)] }))).toThrow(
      /at least one fold must name the tasks it evaluated/,
    );
    expect(() => buildPairUnitPower(inputOf({ folds: [fold('a', 2, ['t1', 't2']), fold('a', 2, ['t1', 't2'])] }))).toThrow(
      /duplicate fold/,
    );
    expect(() => buildPairUnitPower(inputOf({ folds: [fold('a', 0, ['t1'])] }))).toThrow(/paired must be positive/);
    expect(() => buildPairUnitPower(inputOf({ folds: [fold('a', 2, ['t1', 't2'], 0)] }))).toThrow(/non-integer or non-positive k/);
  });

  it('refuses designs or lanes that cannot be priced', () => {
    expect(() => buildPairUnitPower(inputOf({ designs: [] }))).toThrow(/designs must not be empty/);
    expect(() =>
      buildPairUnitPower(inputOf({ designs: [{ id: 'x', label: 'x', tasks: 0, trials: 1, rho: 0 }, ...DESIGNS] })),
    ).toThrow(/tasks must be a positive integer/);
    expect(() =>
      buildPairUnitPower(inputOf({ designs: [{ id: 'x', label: 'x', tasks: 1, trials: 0, rho: 0 }, ...DESIGNS] })),
    ).toThrow(/trials must be a positive integer/);
    expect(() =>
      buildPairUnitPower(inputOf({ designs: [{ id: 'x', label: 'x', tasks: 1, trials: 1, rho: 1 }, ...DESIGNS] })),
    ).toThrow(/rho must be in/);
    expect(() => buildPairUnitPower(inputOf({ lanes: [] }))).toThrow(/lanes must not be empty/);
    expect(() => buildPairUnitPower(inputOf({ lanes: [{ id: 'x', pairs: 0, discordant: 0 }] }))).toThrow(/pairs must be positive/);
    expect(() => buildPairUnitPower(inputOf({ lanes: [{ id: 'x', pairs: 10, discordant: 11 }] }))).toThrow(
      /discordant must be between/,
    );
  });

  it('requires the planned design to be priced by id', () => {
    const designs = DESIGNS.filter((design) => design.id !== 'crossfit-114x6');
    expect(() => buildPairUnitPower(inputOf({ designs }))).toThrow(/crossfit-114x6/);
  });
});

describe('the repeat reading', () => {
  it('refuses anything other than two folds', () => {
    expect(() =>
      buildPairUnitPower(inputOf({ repeats: { provenance: [], folds: [REPEATS.folds[0] as RepeatFold] } })),
    ).toThrow(/exactly two folds/);
  });

  it('refuses two folds that do not score the same tasks', () => {
    const shifted = repeatFold('b', [
      { id: 't1', memory: true, reference: false },
      { id: 't2', memory: false, reference: false },
    ]);
    expect(() => buildPairUnitPower(inputOf({ repeats: { provenance: [], folds: [REPEATS.folds[0] as RepeatFold, shifted] } }))).toThrow(
      /do not score the same tasks/,
    );
  });

  it('refuses two folds with no tasks', () => {
    const empty = repeatFold('a', []);
    expect(() => buildPairUnitPower(inputOf({ repeats: { provenance: [], folds: [empty, repeatFold('b', [])] } }))).toThrow(
      /at least one task/,
    );
  });

  it('returns zero correlation when one side has no variance or no discordance', () => {
    const first = repeatFold('a', [
      { id: 't1', memory: true, reference: false },
      { id: 't2', memory: true, reference: true },
    ]);
    const second = repeatFold('b', [
      { id: 't1', memory: true, reference: true },
      { id: 't2', memory: true, reference: true },
    ]);
    const record = buildPairUnitPower(inputOf({ repeats: { provenance: [], folds: [first, second] } }));
    expect(record.repeat.discordantCorrelation).toBe(0);
    expect(record.repeat.memoryOutcomeCorrelation).toBe(0);
  });

  it('refuses a task missing from the second fold', () => {
    const first = repeatFold('a', [
      { id: 't1', memory: true, reference: false },
      { id: 't9', memory: true, reference: true },
    ]);
    const second = repeatFold('b', [
      { id: 't1', memory: true, reference: false },
      { id: 't2', memory: true, reference: true },
    ]);
    expect(() => buildPairUnitPower(inputOf({ repeats: { provenance: [], folds: [first, second] } }))).toThrow(
      /missing from the second repeat fold/,
    );
  });
});

describe('a fold set that pairs fewer or more units than it scored', () => {
  it('reports the mismatch rather than trusting the label', () => {
    const record = buildPairUnitPower(
      inputOf({
        folds: [fold('a', 2, ['t1', 't2', 't3']), fold('b', 3, ['t1', 't2', 't3'])],
      }),
    );
    expect(record.unit.scoredFolds).toBe(2);
    expect(record.unit.pairedEqualsEvaluated).toBe(1);
    expect(record.verdict.unitMatchesPlan).toBe(false);
  });

  it('counts a fold with trials above one', () => {
    const record = buildPairUnitPower(
      inputOf({
        folds: [fold('a', 3, ['t1', 't2', 't3'], 4), fold('b', 3, ['t1', 't2', 't3'])],
      }),
    );
    expect(record.unit.foldsWithTrials).toBe(1);
  });

  it('accepts a planned design whose episodes equal its task pairs', () => {
    const designs: readonly DesignRow[] = DESIGNS.map((design) =>
      design.id === 'crossfit-114x6' ? { ...design, trials: 1, rho: 0 } : design,
    );
    const record = buildPairUnitPower(inputOf({ designs }));
    expect(record.verdict.unitMatchesPlan).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(false);
  });
});

describe('check and print', () => {
  const input = loadFixture();
  const record = buildPairUnitPower(input);

  it('accepts the record it built', () => {
    expect(() => checkPairUnitPower(record, input)).not.toThrow();
  });

  it('refuses a foreign schema, a malformed digest and a mismatched digest', () => {
    expect(() => checkPairUnitPower({ ...record, schema: 'other' }, input)).toThrow(/schema mismatch/);
    expect(() => checkPairUnitPower({ ...record, source: { path: 'x', sha256: 'nope' } }, input)).toThrow(/sha256 hex/);
    expect(() => checkPairUnitPower({ ...record, source: { path: 'x', sha256: SHA } }, input)).toThrow(/source sha256 mismatch/);
  });

  it('refuses a drifted record', () => {
    const drifted = { ...record, verdict: { ...record.verdict, dispatchRecommended: true } };
    expect(() => checkPairUnitPower(drifted, input)).toThrow(/drifted/);
  });

  it('prints the audit lines a reader quotes', () => {
    const lines = pairUnitPowerLines(record);
    expect(lines[0]).toBe(`metric: ${PAIR_UNIT_POWER_METRIC}`);
    expect(lines.some((line) => line.includes('5 of 5 scored folds pair exactly the tasks they evaluated'))).toBe(true);
    expect(lines.some((line) => line.includes('291 pairs over 114 distinct tasks'))).toBe(true);
    expect(lines.some((line) => line.includes('dispatch recommended: FALSE'))).toBe(true);
    expect(lines.some((line) => line.includes('longmemeval'))).toBe(true);
    expect(lines.some((line) => line.includes('unit matches plan: false'))).toBe(true);
    expect(lines.some((line) => line.includes('clustered agrees with naive: true'))).toBe(true);
  });

  it('recommends a dispatch only when the plan is matched and its MDE clears five points', () => {
    const designs: readonly DesignRow[] = DESIGNS.map((design) =>
      design.id === 'crossfit-114x6' ? { ...design, tasks: 3000, trials: 1, rho: 0 } : design,
    );
    const wide = buildPairUnitPower(
      inputOf({
        designs,
        folds: [fold('a', 3, ['t1', 't2', 't3']), fold('b', 3, ['t1', 't2', 't3']), fold('c', 3, ['t1', 't2', 't3'])],
      }),
    );
    expect(wide.verdict.unitMatchesPlan).toBe(true);
    expect(wide.verdict.dispatchRecommended).toBe(true);
    expect(pairUnitPowerLines(wide).some((line) => line.includes('dispatch recommended: true'))).toBe(true);
  });
});

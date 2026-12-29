import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POOL_LEVELS,
  READ_GATE_POOL_METRIC,
  READ_GATE_POOL_SCHEMA,
  buildReadGatePool,
  checkReadGatePool,
  cochranQ,
  dlTau2,
  groupKeyOf,
  readGatePoolLines,
  type ItemFeature,
  type ReadGatePoolInput,
  type ReadGatePoolRecord,
} from '../read-gate-pool.js';
import type { ReplayConfig, ReplayFold, ReplayItem } from '../read-gate-replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/read-gate-pool.json');

function loadFixture(): ReadGatePoolInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<ReadGatePoolInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/read-gate-pool.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

const SHA = 'a'.repeat(64);
const GATE: ReplayConfig = { minTreatmentEffect: 0.05, harmTolerance: 0.05, minEpisodes: 1 };

function item(id: string, kept: number, broke: number, episodes = kept + broke): ReplayItem {
  return { id, episodes, kept, broke };
}

function fold(id: string, items: readonly ReplayItem[], paired?: number): ReplayFold {
  const episodes = items.reduce((sum, row) => sum + row.episodes, 0);
  const kept = items.reduce((sum, row) => sum + row.kept, 0);
  const broke = items.reduce((sum, row) => sum + row.broke, 0);
  return {
    id,
    record: `eval/results/${id}.json`,
    recordSha256: SHA,
    paired: paired ?? episodes,
    renders: episodes,
    repairs: kept,
    breaks: broke,
    deltaPp: 0,
    items,
  };
}

function feature(id: string, kind: string, field: string, status: string): ItemFeature {
  return { id, kind, field, status };
}

function inputOf(
  folds: readonly ReplayFold[],
  features: readonly ItemFeature[] = [],
  overrides: Partial<ReadGatePoolInput> = {},
): ReadGatePoolInput {
  return {
    schema: READ_GATE_POOL_SCHEMA,
    source: { path: 'inline', sha256: SHA },
    gate: GATE,
    folds,
    features,
    permutation: { replications: 200, seed: 7 },
    ...overrides,
  };
}

describe('group keys', () => {
  const features = new Map<string, ItemFeature>([
    ['a', feature('a', 'constraint', 'actions', 'active')],
  ]);

  it('files the item rung under the id itself and the global rung under one key', () => {
    expect(groupKeyOf('item', 'a', features)).toBe('a');
    expect(groupKeyOf('global', 'a', features)).toBe('all');
  });

  it('composes kind, kind+field and kind+field+status in order', () => {
    expect(groupKeyOf('kind', 'a', features)).toBe('constraint');
    expect(groupKeyOf('kind+field', 'a', features)).toBe('constraint|actions');
    expect(groupKeyOf('kind+field+status', 'a', features)).toBe('constraint|actions|active');
  });

  it('files an item with no recovered feature row under unknown at every attribute rung', () => {
    expect(groupKeyOf('kind', 'missing', features)).toBe('unknown');
    expect(groupKeyOf('kind+field', 'missing', features)).toBe('unknown');
    expect(groupKeyOf('kind+field+status', 'missing', features)).toBe('unknown');
  });

  it('declares the ladder from finest to coarsest', () => {
    expect(POOL_LEVELS).toEqual(['item', 'kind', 'kind+field', 'kind+field+status', 'global']);
  });
});

describe('Cochran Q and tau2', () => {
  it('skips items with no discordant event and reports how many were tested', () => {
    const { q, tested } = cochranQ(
      [
        { id: 'a', discordant: 0, kept: 0 },
        { id: 'b', discordant: 4, kept: 4 },
        { id: 'c', discordant: 4, kept: 0 },
      ],
      0.5,
    );
    expect(tested).toBe(2);
    expect(q).toBeCloseTo(8, 10);
  });

  it('contributes nothing when the pooled rate leaves no variance', () => {
    expect(cochranQ([{ id: 'a', discordant: 3, kept: 3 }], 1).q).toBe(0);
    expect(cochranQ([{ id: 'a', discordant: 3, kept: 0 }], 0).q).toBe(0);
  });

  it('is zero when every item matches the pooled rate', () => {
    const rows = [
      { id: 'a', discordant: 2, kept: 1 },
      { id: 'b', discordant: 6, kept: 3 },
    ];
    expect(cochranQ(rows, 0.5).q).toBeCloseTo(0, 10);
  });

  it('returns no tau2 when there are no discordant events at all', () => {
    expect(dlTau2(0, 1, [0, 0])).toBeNull();
  });

  it('returns no tau2 when one item holds every discordant event', () => {
    expect(dlTau2(0, 0, [5, 0])).toBeNull();
  });

  it('clamps tau2 at zero when Q is below its degrees of freedom', () => {
    expect(dlTau2(3, 10, [4, 4, 4])).toBe(0);
  });

  it('computes the DerSimonian-Laird variance above the degrees of freedom', () => {
    const value = dlTau2(25, 24, [10, 10, 10]) as number;
    expect(value).toBeCloseTo(1 / (30 - 300 / 30), 10);
  });
});

describe('the committed ladder', () => {
  const input = loadFixture();
  const record = buildReadGatePool(input);

  it('identifies itself and pins the fixture bytes', () => {
    expect(record.schema).toBe(READ_GATE_POOL_SCHEMA);
    expect(record.metric).toBe(READ_GATE_POOL_METRIC);
    expect(record.source.path).toBe('eval/fixtures/read-gate-pool.json');
    expect(record.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads the same corpus as R480 and R481', () => {
    expect(record.corpus.folds).toBe(6);
    expect(record.corpus.rows).toBe(56);
    expect(record.corpus.items).toBe(43);
    expect(record.corpus.paired).toBe(291);
    expect(record.corpus.kept).toBe(26);
    expect(record.corpus.broke).toBe(36);
    expect(record.corpus.discordant).toBe(62);
  });

  it('reports how much of the corpus the recovered features cover', () => {
    expect(record.corpus.itemsWithFeatures).toBe(30);
    expect(record.corpus.episodesWithFeatures).toBe(138);
    expect(record.corpus.featureShareOfItems).toBeCloseTo(30 / 43, 4);
    expect(record.corpus.featureShareOfEpisodes).toBeCloseTo(138 / 291, 4);
  });

  it('puts the item rung at +1.03 pp out of fold and +3.09 pp in sample', () => {
    const itemRung = record.levels[0] as (typeof record.levels)[number];
    expect(itemRung.level).toBe('item');
    expect(itemRung.groups).toBe(43);
    expect(itemRung.insample.admitted).toBe(10);
    expect(itemRung.insample.kept).toBe(9);
    expect(itemRung.insample.broke).toBe(0);
    expect(itemRung.insample.netPp).toBeCloseTo(3.0928, 4);
    expect(itemRung.lofo.coveredRows).toBe(24);
    expect(itemRung.lofo.admitted).toBe(7);
    expect(itemRung.lofo.kept).toBe(5);
    expect(itemRung.lofo.broke).toBe(2);
    expect(itemRung.lofo.netPp).toBeCloseTo(1.0309, 4);
    expect(itemRung.lofo.mcnemarP).toBeCloseTo(0.453125, 6);
  });

  it('finds every coarse rung no better than the item rung and two of them refusing everything', () => {
    const byLevel = new Map(record.levels.map((reading) => [reading.level, reading]));
    expect((byLevel.get('kind') as (typeof record.levels)[number]).lofo.admitted).toBe(0);
    expect((byLevel.get('kind') as (typeof record.levels)[number]).lofo.coveredRows).toBe(56);
    expect((byLevel.get('kind+field') as (typeof record.levels)[number]).lofo.netPp).toBeCloseTo(-1.0309, 4);
    expect((byLevel.get('kind+field+status') as (typeof record.levels)[number]).lofo.netPp).toBeCloseTo(0.3436, 4);
    expect((byLevel.get('global') as (typeof record.levels)[number]).lofo.admitted).toBe(0);
    for (const reading of record.levels) {
      expect(reading.lofo.netPp).toBeLessThanOrEqual((byLevel.get('item') as (typeof record.levels)[number]).lofo.netPp);
    }
  });

  it('reports no item-level heterogeneity beyond a single rate', () => {
    expect(record.heterogeneity.items).toBe(43);
    expect(record.heterogeneity.tested).toBe(25);
    expect(record.heterogeneity.discordant).toBe(62);
    expect(record.heterogeneity.kept).toBe(26);
    expect(record.heterogeneity.q).toBeCloseTo(25.3123, 4);
    expect(record.heterogeneity.df).toBe(24);
    expect(record.heterogeneity.tau2).toBeCloseTo(0.0233, 4);
    expect(record.heterogeneity.permutationP).toBeGreaterThan(0.05);
  });

  it('holds the dispatch: pooling does not beat the item rung and heterogeneity is not detected', () => {
    expect(record.verdict).toEqual({
      featurePoolingBeatsItemLofo: false,
      bestLevelTurnsPositive: true,
      bestLevelSignificant: false,
      heterogeneityDetected: false,
      dispatchRecommended: false,
    });
  });

  it('recomputes to the committed record byte for byte', () => {
    const stored = JSON.parse(
      readFileSync(path.resolve(here, '../../../../../eval/results/poc-read-gate-pool-r482.json'), 'utf8'),
    ) as ReadGatePoolRecord;
    expect(JSON.stringify(stored)).toBe(JSON.stringify(record));
    expect(() => checkReadGatePool(stored, input)).not.toThrow();
  });

  it('prints the ladder, the heterogeneity test and the four verdict lines', () => {
    const lines = readGatePoolLines(record);
    expect(lines.join('\n')).toContain('features: 30 of 43 items');
    expect(lines.join('\n')).toContain('kind+field+status');
    expect(lines.join('\n')).toContain('heterogeneity detected: FALSE');
    expect(lines.join('\n')).toContain('dispatch recommended: FALSE');
  });
});

describe('synthetic ladders', () => {
  it('lets a coarse rung win when three sparse items share one kind and the same direction', () => {
    const folds = [
      fold('f1', [item('a1', 3, 0, 3)]),
      fold('f2', [item('a2', 3, 0, 3)]),
      fold('f3', [item('a3', 3, 0, 3)]),
    ];
    const features = [
      feature('a1', 'procedure', 'none', 'active'),
      feature('a2', 'procedure', 'none', 'active'),
      feature('a3', 'procedure', 'none', 'active'),
    ];
    const record = buildReadGatePool(inputOf(folds, features));
    const kindRung = record.levels.find((reading) => reading.level === 'kind') as (typeof record.levels)[number];
    expect(kindRung.lofo.admitted).toBe(3);
    expect(kindRung.lofo.kept).toBe(9);
    expect(kindRung.lofo.netPp).toBeCloseTo(100, 4);
    expect(record.verdict.featurePoolingBeatsItemLofo).toBe(true);
    expect(record.verdict.bestLevelSignificant).toBe(true);
    expect(record.verdict.bestLevelTurnsPositive).toBe(true);
    expect(record.verdict.heterogeneityDetected).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
  });

  it('detects heterogeneity and recommends the run when one item keeps and another breaks', () => {
    const folds = [
      fold('f1', [item('good', 5, 0, 5), item('bad', 0, 5, 5)]),
      fold('f2', [item('good', 5, 0, 5), item('bad', 0, 5, 5)]),
    ];
    const record = buildReadGatePool(inputOf(folds));
    expect(record.heterogeneity.q).toBeGreaterThan(4);
    expect(record.heterogeneity.permutationP).toBeLessThan(0.05);
    expect(record.verdict.heterogeneityDetected).toBe(true);
    expect(record.verdict.bestLevelTurnsPositive).toBe(true);
    expect(record.verdict.bestLevelSignificant).toBe(true);
    expect(record.verdict.dispatchRecommended).toBe(true);
  });

  it('files ids without a feature row under unknown so the ladder still covers them', () => {
    const folds = [fold('f1', [item('m1', 2, 0, 2), item('m2', 2, 0, 2)])];
    const record = buildReadGatePool(inputOf(folds));
    const kindRung = record.levels.find((reading) => reading.level === 'kind') as (typeof record.levels)[number];
    expect(kindRung.groups).toBe(1);
    expect(record.corpus.itemsWithFeatures).toBe(0);
    expect(record.corpus.featureShareOfEpisodes).toBe(0);
  });

  it('counts a held-out row as covered only when its group has evidence in the other folds', () => {
    const folds = [fold('f1', [item('solo', 2, 0, 2)]), fold('f2', [item('other', 1, 1, 2)])];
    const record = buildReadGatePool(inputOf(folds));
    const itemRung = record.levels[0] as (typeof record.levels)[number];
    expect(itemRung.lofo.rows).toBe(2);
    expect(itemRung.lofo.coveredRows).toBe(0);
    expect(itemRung.lofo.admitted).toBe(0);
  });

  it('orders items deterministically so two runs agree on the permutation stream', () => {
    const folds = [
      fold('f1', [item('z', 2, 0, 2), item('a', 0, 2, 2)]),
      fold('f2', [item('m', 1, 1, 2)]),
    ];
    const forward = buildReadGatePool(inputOf(folds));
    const reversed = buildReadGatePool(
      inputOf([fold('f1', [item('a', 0, 2, 2), item('z', 2, 0, 2)]), fold('f2', [item('m', 1, 1, 2)])]),
    );
    expect(forward.heterogeneity).toEqual(reversed.heterogeneity);
    expect(forward.heterogeneity.tested).toBe(3);
  });

  it('handles a corpus where no pair is discordant', () => {
    const folds = [fold('f1', [item('flat', 0, 0, 4)]), fold('f2', [item('flat', 0, 0, 4)])];
    const record = buildReadGatePool(inputOf(folds));
    expect(record.corpus.discordant).toBe(0);
    expect(record.heterogeneity.share).toBe(0);
    expect(record.heterogeneity.q).toBe(0);
    expect(record.heterogeneity.permutationP).toBe(1);
    expect(record.verdict.dispatchRecommended).toBe(false);
  });

  it('refuses an item whose pooled evidence has harm above tolerance', () => {
    const folds = [fold('f1', [item('x', 2, 2, 4)]), fold('f2', [item('x', 2, 2, 4)])];
    const record = buildReadGatePool(inputOf(folds));
    const itemRung = record.levels[0] as (typeof record.levels)[number];
    expect(itemRung.insample.admitted).toBe(0);
    expect(itemRung.lofo.admitted).toBe(0);
  });

  it('admits an item only after its pooled episodes clear the episode floor', () => {
    const folds = [
      fold('f1', [item('x', 1, 0, 1)]),
      fold('f2', [item('x', 1, 0, 1)]),
      fold('f3', [item('x', 1, 0, 1)]),
    ];
    const strict = buildReadGatePool(inputOf(folds, [], { gate: { ...GATE, minEpisodes: 4 } }));
    const loose = buildReadGatePool(inputOf(folds));
    expect((strict.levels[0] as (typeof strict.levels)[number]).insample.admitted).toBe(0);
    expect((loose.levels[0] as (typeof loose.levels)[number]).insample.admitted).toBe(3);
  });
});

describe('validation', () => {
  const base = (): ReadGatePoolInput => inputOf([fold('f1', [item('a', 1, 0, 1)])]);

  it('rejects a foreign schema', () => {
    expect(() => buildReadGatePool({ ...base(), schema: 'other/1' })).toThrow(/schema must be/);
  });

  it('rejects a source digest that is not a sha256', () => {
    expect(() => buildReadGatePool({ ...base(), source: { path: 'inline', sha256: 'abc' } })).toThrow(/sha256/);
  });

  it('rejects an empty fold list', () => {
    expect(() => buildReadGatePool({ ...base(), folds: [] })).toThrow(/folds must not be empty/);
  });

  it('rejects duplicate folds, zero pairs and empty rows', () => {
    const one = fold('f1', [item('a', 1, 0, 1)]);
    expect(() => buildReadGatePool(inputOf([one, one]))).toThrow(/duplicate fold id/);
    expect(() => buildReadGatePool(inputOf([fold('f1', [item('a', 1, 0, 1)], 0)]))).toThrow(/no paired trials/);
    expect(() => buildReadGatePool(inputOf([fold('f1', [], 5)]))).toThrow(/no attributed rows/);
  });

  it('rejects duplicate items and impossible counts inside a fold', () => {
    expect(() => buildReadGatePool(inputOf([fold('f1', [item('a', 1, 0, 1), item('a', 1, 0, 1)])]))).toThrow(
      /repeats item/,
    );
    expect(() => buildReadGatePool(inputOf([fold('f1', [item('a', 0, 0, 0)], 5)]))).toThrow(/no episodes/);
    expect(() =>
      buildReadGatePool(inputOf([fold('f1', [{ id: 'a', episodes: 1, kept: -1, broke: 0 }])])),
    ).toThrow(/negative count/);
    expect(() =>
      buildReadGatePool(inputOf([fold('f1', [{ id: 'a', episodes: 1, kept: 1, broke: 1 }])])),
    ).toThrow(/more outcomes than episodes/);
  });

  it('rejects a non-integer episode floor and a tolerance outside the unit interval', () => {
    const one = [fold('f1', [item('a', 1, 0, 1)])];
    expect(() => buildReadGatePool(inputOf(one, [], { gate: { ...GATE, minEpisodes: 0 } }))).toThrow(
      /minEpisodes/,
    );
    expect(() => buildReadGatePool(inputOf(one, [], { gate: { ...GATE, harmTolerance: 1.5 } }))).toThrow(
      /harmTolerance/,
    );
  });

  it('rejects duplicate feature rows and empty attributes', () => {
    const one = [fold('f1', [item('a', 1, 0, 1)])];
    expect(() =>
      buildReadGatePool(inputOf(one, [feature('a', 'k', 'f', 's'), feature('a', 'k', 'f', 's')])),
    ).toThrow(/duplicate feature row/);
    expect(() => buildReadGatePool(inputOf(one, [feature('a', '', 'f', 's')]))).toThrow(/empty attribute/);
  });

  it('rejects a degenerate permutation plan', () => {
    const one = [fold('f1', [item('a', 1, 0, 1)])];
    expect(() => buildReadGatePool(inputOf(one, [], { permutation: { replications: 1, seed: 1 } }))).toThrow(
      /replications/,
    );
    expect(() => buildReadGatePool(inputOf(one, [], { permutation: { replications: 4, seed: -1 } }))).toThrow(/seed/);
  });
});

describe('check and drift', () => {
  const input = loadFixture();
  const record = buildReadGatePool(input);

  it('refuses a record built from other bytes', () => {
    expect(() => checkReadGatePool(record, { ...input, source: { path: 'inline', sha256: 'b'.repeat(64) } })).toThrow(
      /source sha256 mismatch/,
    );
    expect(() => checkReadGatePool({ ...record, schema: 'other/1' }, input)).toThrow(/schema mismatch/);
  });

  it('refuses a record whose numbers drifted', () => {
    const edited: ReadGatePoolRecord = {
      ...record,
      levels: [{ ...(record.levels[0] as (typeof record.levels)[number]), groups: 44 }, ...record.levels.slice(1)],
    };
    expect(() => checkReadGatePool(edited, input)).toThrow(/drifted/);
  });

  it('accepts an override metric so a reader can name a sub-read', () => {
    const custom = buildReadGatePool({ ...input, metric: 'read-gate-pool@custom/1' });
    expect(custom.metric).toBe('read-gate-pool@custom/1');
  });
});

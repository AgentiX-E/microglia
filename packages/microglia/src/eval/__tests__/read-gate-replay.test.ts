import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  READ_GATE_REPLAY_METRIC,
  READ_GATE_REPLAY_SCHEMA,
  buildReadGateReplay,
  checkReadGateReplay,
  readGateReplayLines,
  replaySha256Hex,
  type ReadGateReplayInput,
  type ReadGateReplayRecord,
  type ReplayConfig,
  type ReplayFold,
  type ReplayGrid,
  type ReplayItem,
} from '../read-gate-replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, '../../../../../eval/fixtures/read-gate-replay.json');

function loadFixture(): ReadGateReplayInput {
  const bytes = readFileSync(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as Omit<ReadGateReplayInput, 'source'>;
  return {
    ...parsed,
    source: { path: 'eval/fixtures/read-gate-replay.json', sha256: createHash('sha256').update(bytes).digest('hex') },
  };
}

const CONFIG: ReplayConfig = { minTreatmentEffect: 0.05, harmTolerance: 0.05, minEpisodes: 1 };
const GRID: ReplayGrid = { minTreatmentEffects: [0.05], harmTolerances: [0.05], minEpisodes: [1] };
const ZERO_SHA = '0'.repeat(64);

function item(id: string, kept: number, broke: number, episodes = kept + broke): ReplayItem {
  return { id, episodes, kept, broke };
}

function fold(id: string, items: readonly ReplayItem[], overrides: Partial<ReplayFold> = {}): ReplayFold {
  const episodes = items.reduce((sum, row) => sum + row.episodes, 0);
  const kept = items.reduce((sum, row) => sum + row.kept, 0);
  const broke = items.reduce((sum, row) => sum + row.broke, 0);
  const paired = overrides.paired ?? episodes;
  return {
    id,
    record: `eval/results/${id}.json`,
    recordSha256: ZERO_SHA,
    paired,
    renders: episodes,
    repairs: kept,
    breaks: broke,
    deltaPp: Math.round((10_000 * (kept - broke)) / paired) / 100,
    items,
    ...overrides,
  };
}

function inputOf(
  folds: readonly ReplayFold[],
  config: ReplayConfig = CONFIG,
  grid: ReplayGrid = GRID,
  metric?: string,
): ReadGateReplayInput {
  return {
    schema: READ_GATE_REPLAY_SCHEMA,
    ...(metric === undefined ? {} : { metric }),
    source: { path: 'inline', sha256: ZERO_SHA },
    config,
    grid,
    folds,
  };
}

describe('replaySha256Hex', () => {
  it('hashes strings and buffers alike to a 64-hex digest', () => {
    expect(replaySha256Hex('microglia')).toBe(replaySha256Hex(Buffer.from('microglia', 'utf8')));
    expect(replaySha256Hex('microglia')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the committed fixture replays as the folds read', () => {
  const input = loadFixture();
  const record = buildReadGateReplay(input);

  it('reads six folds, 56 rows and 43 items of which 32 appear in one fold only', () => {
    expect(record.corpus.folds).toBe(6);
    expect(record.corpus.rows).toBe(56);
    expect(record.corpus.items).toBe(43);
    expect(record.corpus.itemsInOneFold).toBe(32);
  });

  it('recomputes the committed pooled marginal effect of -3.44 pp', () => {
    expect(record.corpus.paired).toBe(291);
    expect(record.corpus.repairs).toBe(26);
    expect(record.corpus.breaks).toBe(36);
    expect(record.corpus.pooledDeltaPp).toBe(-3.4364);
    expect(record.arms.baseline.netPp).toBe(record.corpus.pooledDeltaPp);
    expect(record.arms.baseline.rows).toBe(56);
    expect(record.verdict.invariantsHold).toBe(true);
  });

  it('turns the pooled effect positive in-sample and clears harm there', () => {
    expect(record.arms.insample.rows).toBe(10);
    expect(record.arms.insample.kept).toBe(12);
    expect(record.arms.insample.broke).toBe(0);
    expect(record.arms.insample.netPp).toBe(4.1237);
    expect(record.verdict.insampleTurnsPositive).toBe(true);
    expect(record.verdict.insampleHarmFree).toBe(true);
  });

  it('keeps a smaller positive effect out of fold and fails to clear harm there', () => {
    expect(record.arms.lofo.rows).toBe(7);
    expect(record.arms.lofo.kept).toBe(5);
    expect(record.arms.lofo.broke).toBe(2);
    expect(record.arms.lofo.netPp).toBe(1.0309);
    expect(record.verdict.lofoTurnsPositive).toBe(true);
    expect(record.verdict.lofoHarmFree).toBe(false);
    expect(record.verdict.externalGateValid).toBe(false);
  });

  it('records the grid maximum for both arms without tuning', () => {
    expect(record.grid.points.length).toBe(9 * 4 * 5);
    expect(record.grid.bestLofo.lofoNetPp).toBe(1.3746);
    expect(record.grid.bestLofo.minTreatmentEffect).toBe(0.2);
    expect(record.grid.bestLofo.harmTolerance).toBe(0);
    expect(record.grid.bestInsample.insampleNetPp).toBe(4.1237);
  });

  it('reads harm as a long tail, not a handful of bad records', () => {
    expect(record.concentration.breaks).toBe(36);
    expect(record.concentration.rowsWithBreaks).toBe(20);
    expect(record.concentration.top1Share).toBe(0.2222);
    expect(record.concentration.top3Share).toBe(0.4167);
    expect(record.concentration.top5Share).toBe(0.5278);
    expect(record.concentration.top10Share).toBe(0.7222);
  });

  it('states the metric, scope dimensions and limits the claim', () => {
    expect(record.metric).toBe(READ_GATE_REPLAY_METRIC);
    expect(record.dimensions.map((d) => d.status)).toEqual(['comparable', 'not-comparable', 'not-comparable']);
    expect(record.limitations.length).toBeGreaterThanOrEqual(4);
  });

  it('reports the arms and the falsified verdict when asked for its lines', () => {
    const text = readGateReplayLines(record).join('\n');
    expect(text).toContain('baseline pooled: -3.4364 pp over 291 pairs');
    expect(text).toContain('insample: 4.1237 pp (rows 10, kept 12, broke 0)');
    expect(text).toContain('lofo: 1.0309 pp (rows 7, kept 5, broke 2)');
    expect(text).toContain('invariants hold: true');
    expect(text).toContain('external gate valid: FALSIFIED');
  });

  it('prints an external verdict as true when the out-of-fold arm is valid', () => {
    const a = fold('a', [item('k', 1, 0, 1), item('bad', 0, 1, 1)]);
    const b = fold('b', [item('k', 1, 0, 1)]);
    const record = buildReadGateReplay(inputOf([a, b]));
    expect(readGateReplayLines(record).join('\n')).toContain('external gate valid: true');
  });

  it('passes its own check and refuses a drifted record', () => {
    expect(() => checkReadGateReplay(record, input)).not.toThrow();
    const drifted = { ...record, arms: { ...record.arms, lofo: { ...record.arms.lofo, netPp: 99 } } };
    expect(() => checkReadGateReplay(drifted, input)).toThrow('record drifted from inputs');
  });
});

describe('validation', () => {
  it('rejects a foreign schema', () => {
    const input = { ...inputOf([fold('a', [item('k1', 1, 0)])]), schema: 'microglia.other/1' };
    expect(() => buildReadGateReplay(input)).toThrow(/schema must be/);
  });

  it('rejects an empty fold list and an empty grid axis', () => {
    expect(() => buildReadGateReplay(inputOf([]))).toThrow(/folds must not be empty/);
    expect(() =>
      buildReadGateReplay(inputOf([fold('a', [item('k1', 1, 0)])], CONFIG, { ...GRID, minTreatmentEffects: [] })),
    ).toThrow(/grid axes must not be empty/);
    expect(() =>
      buildReadGateReplay(inputOf([fold('a', [item('k1', 1, 0)])], CONFIG, { ...GRID, harmTolerances: [] })),
    ).toThrow(/grid axes must not be empty/);
    expect(() =>
      buildReadGateReplay(inputOf([fold('a', [item('k1', 1, 0)])], CONFIG, { ...GRID, minEpisodes: [] })),
    ).toThrow(/grid axes must not be empty/);
  });

  it('rejects a repeated fold id, zero paired trials and a fold with no rows', () => {
    const one = fold('a', [item('k1', 1, 0)]);
    expect(() => buildReadGateReplay(inputOf([one, one]))).toThrow(/duplicate fold id a/);
    expect(() => buildReadGateReplay(inputOf([fold('a', [item('k1', 1, 0)], { paired: 0 })]))).toThrow(/no paired trials/);
    expect(() => buildReadGateReplay(inputOf([fold('a', [], { paired: 5 })]))).toThrow(/no attributed rows/);
  });

  it('rejects a fold without a sha256 digest', () => {
    const bad = fold('a', [item('k1', 1, 0)], { recordSha256: 'not-a-digest' });
    expect(() => buildReadGateReplay(inputOf([bad]))).toThrow(/no sha256/);
  });

  it('rejects a repeated item id inside one fold', () => {
    const bad = fold('a', [item('k1', 1, 0), item('k1', 0, 1)]);
    expect(() => buildReadGateReplay(inputOf([bad]))).toThrow(/repeats item k1/);
  });

  it('rejects impossible item counts', () => {
    expect(() => buildReadGateReplay(inputOf([fold('a', [item('k1', 0, 0, 0)], { paired: 1 })]))).toThrow(/has no episodes/);
    expect(() => buildReadGateReplay(inputOf([fold('a', [item('k1', -1, 0, 2)])]))).toThrow(/negative count/);
    expect(() => buildReadGateReplay(inputOf([fold('a', [item('k1', 3, 3, 4)])]))).toThrow(/more outcomes than episodes/);
  });
});

describe('the rule and the two replays', () => {
  it('refuses below the episode floor, at a non-positive effect and above the harm ceiling', () => {
    const quiet = item('quiet', 0, 0, 5);
    const flat = item('flat', 1, 1, 2);
    const leaky = item('leaky', 1, 1, 2);
    const thin = item('thin', 1, 0, 1);
    const config: ReplayConfig = { minTreatmentEffect: 0.1, harmTolerance: 0.05, minEpisodes: 2 };
    const record = buildReadGateReplay(inputOf([fold('a', [quiet, flat, leaky, thin])], config));
    expect(record.arms.insample.rows).toBe(0);
    expect(record.arms.insample.netPp).toBe(0);
  });

  it('admits a record whose effect clears the floor and whose harm stays inside the ceiling', () => {
    const good = item('good', 3, 0, 4);
    const record = buildReadGateReplay(inputOf([fold('a', [good])]));
    expect(record.arms.insample.rows).toBe(1);
    expect(record.arms.insample.kept).toBe(3);
    expect(record.arms.insample.netPp).toBe(75);
  });

  it('decides in-sample on the row itself and out-of-fold on the other folds', () => {
    const first = fold('first', [item('shared', 1, 0, 2)]);
    const second = fold('second', [item('shared', 0, 1, 2)]);
    const record = buildReadGateReplay(inputOf([first, second]));
    expect(record.arms.insample.rows).toBe(1);
    expect(record.arms.insample.kept).toBe(1);
    expect(record.arms.insample.broke).toBe(0);
    expect(record.arms.lofo.rows).toBe(1);
    expect(record.arms.lofo.kept).toBe(0);
    expect(record.arms.lofo.broke).toBe(1);
    expect(record.arms.lofo.netPp).toBe(-25);
    expect(record.verdict.lofoTurnsPositive).toBe(false);
    expect(record.verdict.lofoHarmFree).toBe(false);
    expect(record.verdict.externalGateValid).toBe(false);
  });

  it('refuses an item that has no evidence outside the held-out fold', () => {
    const only = fold('only', [item('solo', 4, 0, 4)]);
    const record = buildReadGateReplay(inputOf([only]));
    expect(record.arms.insample.rows).toBe(1);
    expect(record.arms.lofo.rows).toBe(0);
    expect(record.arms.lofo.netPp).toBe(0);
  });

  it('sums the evidence of the same item across the other folds before deciding', () => {
    const a = fold('a', [item('k', 1, 0, 1), item('bad', 0, 1, 1)]);
    const b = fold('b', [item('k', 1, 0, 1)]);
    const c = fold('c', [item('k', 2, 0, 2)]);
    const record = buildReadGateReplay(inputOf([a, b, c]));
    expect(record.arms.baseline.netPp).toBe(60);
    expect(record.arms.lofo.rows).toBe(3);
    expect(record.arms.lofo.kept).toBe(4);
    expect(record.arms.lofo.broke).toBe(0);
    expect(record.arms.lofo.netPp).toBe(80);
    expect(record.verdict.lofoTurnsPositive).toBe(true);
    expect(record.verdict.lofoHarmFree).toBe(true);
    expect(record.verdict.externalGateValid).toBe(true);
  });

  it('reports a fold whose rows do not add up and a stored delta that does not match', () => {
    const rowsMismatch = fold('bad-rows', [item('k', 1, 0, 1)], { repairs: 2 });
    expect(buildReadGateReplay(inputOf([rowsMismatch])).corpus.foldSumsMatch).toBe(false);
    expect(buildReadGateReplay(inputOf([rowsMismatch])).verdict.invariantsHold).toBe(false);

    const deltaMismatch = fold('bad-delta', [item('k', 1, 0, 1)], { deltaPp: 50 });
    const record = buildReadGateReplay(inputOf([deltaMismatch]));
    expect(record.corpus.foldSumsMatch).toBe(true);
    expect(record.corpus.deltasMatch).toBe(false);
    expect(record.verdict.invariantsHold).toBe(false);
  });

  it('reports zero concentration shares when nothing broke', () => {
    const record = buildReadGateReplay(inputOf([fold('a', [item('k', 2, 0, 2)])]));
    expect(record.concentration.breaks).toBe(0);
    expect(record.concentration.rowsWithBreaks).toBe(0);
    expect(record.concentration.top1Share).toBe(0);
    expect(record.concentration.top10Share).toBe(0);
  });

  it('keeps a caller-supplied metric and the default otherwise', () => {
    const folds = [fold('a', [item('k', 1, 0, 1)])];
    expect(buildReadGateReplay(inputOf(folds)).metric).toBe(READ_GATE_REPLAY_METRIC);
    expect(buildReadGateReplay(inputOf(folds, CONFIG, GRID, 'custom-metric')).metric).toBe('custom-metric');
  });
});

describe('checkReadGateReplay', () => {
  const input = inputOf([fold('a', [item('k', 1, 0, 1)])]);
  const record = buildReadGateReplay(input);

  it('rejects a schema, a digest and a source mismatch', () => {
    const wrongSchema = { ...record, schema: 'other' } as unknown as ReadGateReplayRecord;
    expect(() => checkReadGateReplay(wrongSchema, input)).toThrow(/schema mismatch/);

    const badDigest = { ...record, source: { path: 'inline', sha256: 'nope' } };
    expect(() => checkReadGateReplay(badDigest, input)).toThrow(/sha256 mismatch/);

    const wrongSource = { ...record, source: { path: 'inline', sha256: 'a'.repeat(64) } };
    expect(() => checkReadGateReplay(wrongSource, { ...input, source: { path: 'inline', sha256: 'b'.repeat(64) } })).toThrow(
      /sha256 mismatch/,
    );

    const hexButOther = { ...record, source: { path: 'inline', sha256: 'c'.repeat(64) } };
    expect(() => checkReadGateReplay(hexButOther, { ...input, source: { path: 'inline', sha256: 'd'.repeat(64) } })).toThrow(
      /sha256 mismatch/,
    );
  });

  it('rejects a record whose source digest is not a hex digest', () => {
    const inputWithOddSource = { ...input, source: { path: 'inline', sha256: 'z'.repeat(64) } };
    const recordWithOddSource = buildReadGateReplay(inputWithOddSource);
    expect(() => checkReadGateReplay(recordWithOddSource, inputWithOddSource)).toThrow(/sha256 hex digest/);
  });

  it('rejects a record built from other inputs', () => {
    const other = buildReadGateReplay(inputOf([fold('a', [item('k', 1, 1, 2)])]));
    expect(() => checkReadGateReplay(other, input)).toThrow(/record drifted from inputs/);
  });
});

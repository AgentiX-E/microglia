import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LME_NOISE_FIXTURE_SCHEMA,
  LME_NOISE_LIMITATIONS,
  LME_NOISE_METRIC,
  LME_NOISE_SCHEMA,
  buildReplicateNoiseRecord,
  checkNoiseFixture,
  deriveReplicateNoise,
  replayReplicateNoise,
  replicateNoiseLines,
  signTestP,
  type NoiseFixture,
  type NoiseItem,
  type NoisePairSpec,
  type NoiseSourceArm,
  type ReplicateNoiseRecord,
} from '../longmemeval-replicate-noise.js';

const SOURCE = {
  fixture: 'eval/fixtures/longmemeval-replicate-noise.json',
  fixtureSha256: 'a'.repeat(64),
};

function item(id: string, hash: string, correct: boolean): NoiseItem {
  return { id, promptSha256: hash, correct };
}

function arm(id: string, name: string, cny: number, items: readonly NoiseItem[]): NoiseSourceArm {
  return { id, arm: name, record: `eval/results/${id}.json`, sha256: '0'.repeat(64), cny, items };
}

function pair(id: string, a: string, b: string): NoisePairSpec {
  return { id, arm: 'same-arm', a, b };
}

function fixtureOf(
  records: readonly NoiseSourceArm[],
  pairs: readonly NoisePairSpec[],
  ladder: readonly NoisePairSpec[] = [],
): NoiseFixture {
  return { schema: LME_NOISE_FIXTURE_SCHEMA, source: { records }, pairs, ladder };
}

describe('the exact two-sided sign test', () => {
  it('returns 1 with no discordant tasks and follows the binomial tails', () => {
    expect(signTestP(0, 0)).toBe(1);
    expect(signTestP(1, 0)).toBe(1);
    expect(signTestP(23, 6)).toBe(0.0347);
    expect(signTestP(24, 5)).toBe(0.0066);
  });

  it('caps the doubled tail at 1 on a symmetric split', () => {
    expect(signTestP(4, 2)).toBe(1);
    expect(signTestP(2, 1)).toBe(1);
  });
});

describe('the replicate ledger on small fixtures', () => {
  it('splits the agreement table, keeps matched and full counts apart and places the gates', () => {
    const fixture = fixtureOf(
      [
        arm('a', 'same-arm', 1.5, [item('q1', 'h1', true), item('q2', 'h2', true), item('q3', 'h3', false)]),
        arm('b', 'same-arm', 0.5, [item('q1', 'h1', false), item('q2', 'h2', false), item('q3', 'h3', true)]),
        arm('c', 'other-arm', 2, [item('q1', 'hx', true), item('q2', 'hx', true), item('q3', 'hx', true)]),
      ],
      [pair('rep', 'a', 'b')],
      [pair('rung', 'a', 'c')],
    );
    const record = buildReplicateNoiseRecord(fixture, SOURCE);
    expect(record.schema).toBe(LME_NOISE_SCHEMA);
    expect(record.metric).toBe(LME_NOISE_METRIC);
    expect(record.source).toEqual(SOURCE);
    expect(record.dataset).toEqual({ records: 3, tasks: 3, pairs: 1, ladderPairs: 1, minPromptMatched: 3 });
    const replicate = record.replicates[0]!;
    expect(replicate.costCny).toEqual({ a: 1.5, b: 0.5 });
    expect(replicate.all).toEqual({
      tasks: 3,
      promptMatched: 3,
      promptMismatched: 0,
      bothCorrect: 0,
      bothWrong: 0,
      aOnly: 2,
      bOnly: 1,
      discordant: 3,
      discordancePp: 100,
      netTasks: -1,
      netPp: -33.33,
      signTestP: 1,
    });
    expect(replicate.matched).toEqual(replicate.all);
    expect(record.ladder[0]!.all.netTasks).toBe(1);
    expect(record.ladder[0]!.all.bothCorrect).toBe(2);
    expect(record.band).toEqual({ tasks: 1, pp: 33.33, maxDiscordant: 3, maxDiscordantPp: 100 });
    expect(record.references).toEqual({
      selfCheckGate: { tasks: 8, insideBand: false },
      flippablePool: { tasks: 16, insideDiscordance: false, aboveBand: true },
    });
    expect(record.verdict.ladderOutsideBand).toBe(false);
    expect(record.verdict.dispatchRecommended).toBe(false);
    expect(record.verdict.reason).toContain('the claimed rungs (rung 1 tasks) do not all sit outside that band');
    expect(record.verdict.reason).toContain('sits outside the band');
    expect(record.verdict.reason).toContain('sits outside the replicate discordance and above the band');
    expect(record.limitations).toEqual(LME_NOISE_LIMITATIONS);
  });

  it('reads a gate inside the band and a flippable pool inside the discordance but inside the band', () => {
    const a = arm('a', 'same-arm', 1, Array.from({ length: 20 }, (_, index) => item(`q${index}`, `h${index}`, false)));
    const b = arm('b', 'same-arm', 1, Array.from({ length: 20 }, (_, index) => item(`q${index}`, `h${index}`, true)));
    const record = buildReplicateNoiseRecord(fixtureOf([a, b], [pair('rep', 'a', 'b')], [pair('rung', 'a', 'b')]), SOURCE);
    expect(record.band).toEqual({ tasks: 20, pp: 100, maxDiscordant: 20, maxDiscordantPp: 100 });
    expect(record.references.selfCheckGate.insideBand).toBe(true);
    expect(record.references.flippablePool).toEqual({ tasks: 16, insideDiscordance: true, aboveBand: false });
    expect(record.verdict.reason).toContain('the 8-task self-check gate sits inside the band');
    expect(record.verdict.reason).toContain('sits inside the replicate discordance and inside the band');
    expect(record.verdict.ladderOutsideBand).toBe(false);
  });

  it('reads a gate inside the band beside a flippable pool outside the discordance', () => {
    const a = arm('a', 'same-arm', 1, Array.from({ length: 10 }, (_, index) => item(`q${index}`, `h${index}`, false)));
    const b = arm(
      'b',
      'same-arm',
      1,
      Array.from({ length: 10 }, (_, index) => item(`q${index}`, `h${index}`, index !== 0)),
    );
    const record = buildReplicateNoiseRecord(fixtureOf([a, b], [pair('rep', 'a', 'b')]), SOURCE);
    expect(record.band.tasks).toBe(9);
    expect(record.references.selfCheckGate.insideBand).toBe(true);
    expect(record.references.flippablePool).toEqual({ tasks: 16, insideDiscordance: false, aboveBand: true });
    expect(record.verdict.reason).toContain('sits outside the replicate discordance and above the band');
  });

  it('marks a rung outside the band when identical draws leave no band at all', () => {
    const a = arm('a', 'same-arm', 1, [item('q1', 'h1', true), item('q2', 'h2', false)]);
    const b = arm('b', 'same-arm', 1, [item('q1', 'h1', true), item('q2', 'h2', false)]);
    const c = arm('c', 'other-arm', 1, [item('q1', 'hx', true), item('q2', 'hx', true)]);
    const record = buildReplicateNoiseRecord(fixtureOf([a, b, c], [pair('rep', 'a', 'b')], [pair('rung', 'a', 'c')]), SOURCE);
    expect(record.band).toEqual({ tasks: 0, pp: 0, maxDiscordant: 0, maxDiscordantPp: 0 });
    expect(record.replicates[0]!.all.bothWrong).toBe(1);
    expect(record.replicates[0]!.all.signTestP).toBe(1);
    expect(record.verdict.ladderOutsideBand).toBe(true);
    expect(record.verdict.reason).toContain('the claimed rungs (rung 1 tasks) all sit outside that band');
  });

  it('separates prompt-matched rows from the full table, even when none matched', () => {
    const fixture = fixtureOf(
      [
        arm('a', 'same-arm', 1, [item('q1', 'h1', true), item('q2', 'h2', true)]),
        arm('b', 'same-arm', 1, [item('q1', 'h1', true), item('q2', 'hx', false)]),
      ],
      [pair('rep', 'a', 'b')],
    );
    const record = buildReplicateNoiseRecord(fixture, SOURCE);
    expect(record.dataset.minPromptMatched).toBe(1);
    expect(record.replicates[0]!.all).toMatchObject({
      promptMatched: 1,
      promptMismatched: 1,
      bothCorrect: 1,
      aOnly: 1,
      discordant: 1,
      netTasks: -1,
    });
    expect(record.replicates[0]!.matched).toMatchObject({ tasks: 1, bothCorrect: 1, discordant: 0, signTestP: 1 });

    const noneMatched = buildReplicateNoiseRecord(
      fixtureOf(
        [
          arm('a', 'same-arm', 1, [item('q1', 'h1', true)]),
          arm('b', 'same-arm', 1, [item('q1', 'hx', false)]),
        ],
        [pair('rep', 'a', 'b')],
      ),
      SOURCE,
    );
    expect(noneMatched.replicates[0]!.matched).toEqual({
      tasks: 0,
      promptMatched: 0,
      promptMismatched: 0,
      bothCorrect: 0,
      bothWrong: 0,
      aOnly: 0,
      bOnly: 0,
      discordant: 0,
      discordancePp: 0,
      netTasks: 0,
      netPp: 0,
      signTestP: 1,
    });
  });

  it('refuses a damaged fixture, a mixed-arm replicate pair and missing records', () => {
    const a = arm('a', 'arm-one', 1, [item('q1', 'h1', true), item('q2', 'h2', true)]);
    const b = arm('b', 'arm-one', 1, [item('q1', 'h1', true), item('q3', 'h3', true)]);
    expect(() => buildReplicateNoiseRecord(fixtureOf([a, b], [pair('rep', 'a', 'b')]), SOURCE)).toThrow(
      'pair rep misses task q2 in b',
    );
    const shorter = arm('c', 'arm-one', 1, [item('q1', 'h1', true)]);
    const extra = arm('d', 'arm-one', 1, [item('q1', 'h1', true), item('q2', 'h2', true)]);
    expect(() => buildReplicateNoiseRecord(fixtureOf([shorter, extra], [pair('rep', 'c', 'd')]), SOURCE)).toThrow(
      'pair rep has records of different task counts',
    );
    const other = arm('e', 'arm-two', 1, [item('q1', 'h1', true), item('q2', 'h2', true)]);
    expect(() => buildReplicateNoiseRecord(fixtureOf([a, other], [pair('rep', 'a', 'e')]), SOURCE)).toThrow(
      'replicate pair rep mixes two arms',
    );
    expect(() => buildReplicateNoiseRecord(fixtureOf([a], [pair('rep', 'a', 'missing')]), SOURCE)).toThrow(
      'pair rep names a record the fixture does not carry',
    );
    expect(() => buildReplicateNoiseRecord(fixtureOf([a], []), SOURCE)).toThrow('needs at least one replicate pair');
    expect(() =>
      buildReplicateNoiseRecord(
        { ...fixtureOf([a], [pair('rep', 'a', 'a')]), schema: 'x' as typeof LME_NOISE_FIXTURE_SCHEMA },
        SOURCE,
      ),
    ).toThrow('replicate noise fixture schema mismatch: x');
  });
});

describe('deriving and checking the fixture', () => {
  const parsed = {
    arm: 'cortex-notes-window-stem-time',
    totals: { cny: 1.25 },
    items: [
      { id: 'q1', promptSha256: 'h1', correct: true, answer: 'never kept' },
      { id: 'q2', promptSha256: 'h2', correct: false },
    ],
  };

  it('keeps the digest fields and drops the answer text', () => {
    const fixture = deriveReplicateNoise(
      [{ id: 'a', record: 'eval/results/a.json', sha256: 'a'.repeat(64), parsed }],
      { pairs: [pair('rep', 'a', 'a')], ladder: [pair('rung', 'a', 'a')] },
    );
    expect(fixture.schema).toBe(LME_NOISE_FIXTURE_SCHEMA);
    expect(fixture.source.records).toEqual([
      {
        id: 'a',
        arm: 'cortex-notes-window-stem-time',
        record: 'eval/results/a.json',
        sha256: 'a'.repeat(64),
        cny: 1.25,
        items: [item('q1', 'h1', true), item('q2', 'h2', false)],
      },
    ]);
    expect(JSON.stringify(fixture)).not.toContain('never kept');
    expect(fixture.pairs).toEqual([pair('rep', 'a', 'a')]);
    expect(checkNoiseFixture(fixture)).toEqual(fixture);
  });

  it('refuses an empty, duplicated or malformed arm input', () => {
    const input = { id: 'a', record: 'eval/results/a.json', sha256: 'a'.repeat(64) };
    expect(() => deriveReplicateNoise([], { pairs: [], ladder: [] })).toThrow('needs at least one arm record');
    expect(() =>
      deriveReplicateNoise(
        [{ ...input, parsed }, { ...input, parsed }],
        { pairs: [pair('rep', 'a', 'a')], ladder: [] },
      ),
    ).toThrow('duplicate record id a');
    expect(() => deriveReplicateNoise([{ ...input, parsed: {} }], { pairs: [pair('rep', 'a', 'a')], ladder: [] })).toThrow(
      'arm record a must carry an items array',
    );
    expect(() =>
      deriveReplicateNoise([{ ...input, parsed: { items: [] } }], { pairs: [pair('rep', 'a', 'a')], ladder: [] }),
    ).toThrow('arm record a must carry an arm name and a totals cost');
    expect(() =>
      deriveReplicateNoise(
        [{ ...input, parsed: { arm: 'x', totals: {}, items: [] } }],
        { pairs: [pair('rep', 'a', 'a')], ladder: [] },
      ),
    ).toThrow('arm record a must carry an arm name and a totals cost');
    expect(() =>
      deriveReplicateNoise(
        [{ ...input, parsed: { arm: 'x', totals: { cny: 1 }, items: [{ id: 'q1', promptSha256: 'h', correct: 'yes' }] } }],
        { pairs: [pair('rep', 'a', 'a')], ladder: [] },
      ),
    ).toThrow('arm record a item must carry id, promptSha256 and correct');
    expect(() =>
      deriveReplicateNoise(
        [
          {
            ...input,
            parsed: {
              arm: 'x',
              totals: { cny: 1 },
              items: [
                { id: 'q1', promptSha256: 'h', correct: true },
                { id: 'q1', promptSha256: 'h', correct: false },
              ],
            },
          },
        ],
        { pairs: [pair('rep', 'a', 'a')], ladder: [] },
      ),
    ).toThrow('arm record a carries a duplicate task id');
  });

  it('checks the structural form of a fixture field by field', () => {
    const good = deriveReplicateNoise(
      [{ id: 'a', record: 'eval/results/a.json', sha256: 'a'.repeat(64), parsed }],
      { pairs: [pair('rep', 'a', 'a')], ladder: [pair('rung', 'a', 'a')] },
    );
    const record = good.source.records[0]!;
    expect(() => checkNoiseFixture(null)).toThrow('must be an object');
    expect(() => checkNoiseFixture({ ...good, schema: 'x' })).toThrow('fixture schema must be');
    expect(() => checkNoiseFixture({ ...good, source: {} })).toThrow('source must carry at least one record');
    expect(() => checkNoiseFixture({ ...good, source: { records: [{ ...record, cny: '1' }] } })).toThrow(
      'must carry id, arm, record, sha256, cny and items',
    );
    expect(() => checkNoiseFixture({ ...good, source: { records: [{ ...record, items: [] }] } })).toThrow(
      'must carry id, arm, record, sha256, cny and items',
    );
    expect(() =>
      checkNoiseFixture({ ...good, source: { records: [{ ...record, items: [{ id: 'q1', promptSha256: 'h' }] }] } }),
    ).toThrow('item must carry id, promptSha256 and correct');
    expect(() => checkNoiseFixture({ ...good, pairs: [] })).toThrow('pairs must be a non-empty array');
    expect(() => checkNoiseFixture({ ...good, pairs: [{ id: 'rep', arm: 'x', a: 'a' }] })).toThrow(
      'pairs entry must carry id, arm, a and b',
    );
    expect(() => checkNoiseFixture({ ...good, ladder: [] })).toThrow('ladder must be a non-empty array');
    expect(() => checkNoiseFixture({ ...good, ladder: [{ id: 'rung', arm: 'x', a: 'a' }] })).toThrow(
      'ladder entry must carry id, arm, a and b',
    );
  });

  it('replays the record and refuses a moved schema, metric or record count', () => {
    const fixture = fixtureOf(
      [
        arm('a', 'same-arm', 1, [item('q1', 'h1', true)]),
        arm('b', 'same-arm', 0.5, [item('q1', 'h1', false)]),
      ],
      [pair('rep', 'a', 'b')],
    );
    const record = buildReplicateNoiseRecord(fixture, SOURCE);
    expect(replayReplicateNoise(record, fixture)).toEqual(record);
    expect(() =>
      replayReplicateNoise({ ...record, schema: 'x' as typeof LME_NOISE_SCHEMA }, fixture),
    ).toThrow('record schema mismatch');
    expect(() =>
      replayReplicateNoise({ ...record, metric: 'x' as typeof LME_NOISE_METRIC }, fixture),
    ).toThrow('record metric mismatch');
    expect(() =>
      replayReplicateNoise({ ...record, dataset: { ...record.dataset, records: 5 } }, fixture),
    ).toThrow('built from a different fixture');
  });
});

describe('the readback lines', () => {
  it('prints one replicate line per pair, a ladder line per rung and the verdict', () => {
    const fixture = fixtureOf(
      [
        arm('a', 'same-arm', 1.5, [item('q1', 'h1', true)]),
        arm('b', 'same-arm', 0.5, [item('q1', 'h1', false)]),
        arm('c', 'other-arm', 2, [item('q1', 'hx', true)]),
      ],
      [pair('rep', 'a', 'b')],
      [pair('rung', 'a', 'c')],
    );
    const lines = replicateNoiseLines(buildReplicateNoiseRecord(fixture, SOURCE));
    expect(lines[0]).toContain('record=same-arm-noise');
    expect(lines[1]).toContain('dataset records=3 tasks=1 pairs=1 ladderPairs=1 minPromptMatched=1');
    expect(lines[2]).toContain('] replicate rep arm=same-arm a=a b=b promptMatched=1/1');
    expect(lines[2]).toContain('costCny=1.5000/0.5000');
    expect(lines[3]).toContain('] ladder rung arm=same-arm a=a b=c');
    expect(lines[4]).toContain('band tasks=1 pp=100.00 maxDiscordant=1 maxDiscordantPp=100.00');
    expect(lines[5]).toContain('references selfCheckGate=8 insideBand=false');
    expect(lines[6]).toContain('verdict ladderOutsideBand=false dispatchRecommended=false');
    expect(lines[7]).toContain('reason two draws of one arm disagree on 1-1 of 1 tasks');
  });
});

describe('the committed R511 ledger on disk', () => {
  it('replays byte for byte and places the band against the rungs and the gates', () => {
    const root = process.cwd();
    const raw = checkNoiseFixture(
      JSON.parse(readFileSync(join(root, 'eval/fixtures/longmemeval-replicate-noise.json'), 'utf8')),
    );
    const stored = JSON.parse(
      readFileSync(join(root, 'eval/results/poc-longmemeval-replicate-noise-r511.json'), 'utf8'),
    ) as ReplicateNoiseRecord;
    const rebuilt = replayReplicateNoise(stored, raw);
    expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(stored));
    expect(rebuilt.dataset).toEqual({ records: 7, tasks: 500, pairs: 3, ladderPairs: 2, minPromptMatched: 486 });
    expect(rebuilt.band).toEqual({ tasks: 11, pp: 2.2, maxDiscordant: 23, maxDiscordantPp: 4.6 });
    expect(rebuilt.references).toEqual({
      selfCheckGate: { tasks: 8, insideBand: true },
      flippablePool: { tasks: 16, insideDiscordance: true, aboveBand: true },
    });
    expect(rebuilt.verdict.ladderOutsideBand).toBe(true);
    const budget = rebuilt.replicates.find((entry) => entry.id === 'budget32k');
    expect(budget?.all).toMatchObject({ promptMatched: 500, discordant: 23, netTasks: 11 });
    expect(budget?.costCny).toEqual({ a: 3.0233, b: 1.0253 });
    const polarity = rebuilt.replicates.find((entry) => entry.id === 'polarity');
    expect(polarity?.all).toMatchObject({ promptMatched: 486, discordant: 22, netTasks: -8 });
    expect(polarity?.matched).toMatchObject({ tasks: 486, discordant: 21, netTasks: -7 });
    const window = rebuilt.replicates.find((entry) => entry.id === 'window');
    expect(window?.all).toMatchObject({ promptMatched: 500, discordant: 20, netTasks: 2 });
    expect(rebuilt.ladder.map((entry) => [entry.id, entry.all.netTasks])).toEqual([
      ['r496-budget32k', 19],
      ['r500-budget48k', 14],
    ]);
    expect(rebuilt.verdict.reason).toContain('two draws of one arm disagree on 20-23 of 500 tasks');
  });
});

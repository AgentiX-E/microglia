import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The public-matrix command, run as a command: the four committed-shaped sources projected
 * into one QCRI-complete matrix, the recompute, and every refusal a malformed source, an
 * incomplete arm document or a hand-edited record meets.
 */

const BIN = 'packages/microglia/src/eval/bin/public-matrix.ts';
const CROSSFIT = 'eval/results/poc-crossfit-arms-r315.json';
const BIRD = 'eval/results/poc-sota-bird-dev-R300-aggregate-screen.json';
const BIRD_FULL = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const REPLAY = 'eval/results/negative-effect-replay.json';
const ALF_R186 = 'eval/results/history/alfworld-r186-reading.json';
const ALF_R188 = 'eval/results/history/alfworld-r188-reading.json';
const ALF_R323 = 'eval/results/history/alfworld-r323-reading.json';
const COMMIT = 'fc0055dc4e0a316c3f83133267fbd6faaa770992';

type ArmName = 'reference' | 'held' | 'live';

function armPath(label: string, arm: ArmName): string {
  const suffix = arm === 'live' ? 'memory' : arm;
  return `eval/results/history/r315-${label}-arm-${suffix}.json`;
}

function armDoc(arm: ArmName): Record<string, any> {
  return {
    model: 'deepseek/deepseek-flash',
    metrics: { k: 4, tasks: 2, pass4: 0.5 },
    tau2: {
      tasks: 2,
      trials: 4,
      cost: { usd: 0.1 },
      usage: { calls: 100 },
      ...(arm === 'reference' ? {} : { benchmark: { commit: COMMIT, judge: 'deepseek/deepseek-flash' } }),
    },
  };
}

function tasks(label: string): { id: string; passed_all: boolean }[] {
  return [
    { id: `${label}/1`, passed_all: true },
    { id: `${label}/2`, passed_all: false },
  ];
}

type Fixture = {
  crossfit: Record<string, any>;
  arms: Record<string, Record<string, any>>;
  bird: Record<string, any>;
  birdFull: Record<string, any>;
  replay: Record<string, any>;
  alfworld: Record<string, Record<string, any>>;
};

function fixture(): Fixture {
  const arms: Record<string, Record<string, any>> = {};
  for (const label of ['official', 'swapped']) {
    for (const arm of ['reference', 'held', 'live'] as const) {
      arms[armPath(label, arm)] = armDoc(arm);
    }
  }
  const fold = (label: string): Record<string, any> => ({
    label,
    arms: {
      reference: { servedPacks: 1, tasks: tasks(label) },
      held: { servedPacks: 1, tasks: tasks(label) },
      live: { servedPacks: 2, tasks: tasks(label) },
    },
  });
  const sourceRow = (label: string): Record<string, ArmName> => ({
    reference: armPath(label, 'reference'),
    held: armPath(label, 'held'),
    live: armPath(label, 'live'),
  });
  const unresolved = { deltaPp: 0, ciLowPp: -5, ciHighPp: 5, p: 1, detectablePp: 10, verdict: { state: 'UNRESOLVED' } };
  return {
    crossfit: {
      schema: 'microglia.crossfit-arms/1',
      id: 'poc-crossfit-arms-r315',
      source: [sourceRow('official'), sourceRow('swapped')],
      configuration: {
        model: 'deepseek/deepseek-flash',
        sampling: { temperature: 0, seed: 300 },
        memoryLayer: { kind: 'cortex', storage: 'SqliteStorage', admit: 0.5 },
      },
      folds: [fold('official'), fold('swapped')],
      reading: { knowledge: unresolved, selection: unresolved, net: unresolved },
    },
    arms,
    birdFull: {
      id: 'poc-sota-bird-dev-R319-bird-dev-bill',
      model: 'deepseek-flash',
      dataset: 'BIRD dev',
      dataset_digest: 'd98b0e3fd87106e9',
      dataset_pinned: true,
      prompt_version: 'sql-prompt/3',
      scored_by: 'multiset',
      n: { eval: 1534 },
      calls: 200,
      usage: { usd: 0.2 },
      config: { split: 'dev', folds: 5, seed: 7, arms: ['none', 'full'] },
      metrics: { accuracy_without_memory: 0.55 },
      arms: [
        {
          arm: 'full',
          n: 1534,
          accuracy: 0.56,
          delta_pp: 1,
          ci_low_pp: -1,
          ci_high_pp: 3,
          p_value: 0.5,
          gained: 40,
          lost: 30,
          mean_pack_ids: 1.2,
        },
      ],
    },
    bird: {
      id: 'poc-sota-bird-dev-R300-aggregate-screen',
      model: 'deepseek-flash',
      dataset: 'BIRD dev',
      dataset_digest: 'd98b0e3fd87106e9',
      dataset_pinned: true,
      prompt_version: 'sql-prompt/3',
      scored_by: 'multiset',
      n: { eval: 100 },
      calls: 500,
      usage: { usd: 0.1 },
      config: { split: 'dev', folds: 5, seed: 7, arms: ['none', 'full'] },
      metrics: { accuracy_without_memory: 0.6 },
      arms: [
        {
          arm: 'full',
          n: 100,
          accuracy: 0.61,
          delta_pp: 1,
          ci_low_pp: -2,
          ci_high_pp: 4,
          p_value: 0.7,
          gained: 5,
          lost: 4,
          mean_pack_ids: 1.5,
        },
      ],
    },
    replay: {
      signals: {
        'gate-a': { alpha: { ablated: 2, flipped: 1 }, beta: { ablated: 2, flipped: 1 } },
        'gate-b': { gamma: { ablated: 1, flipped: 0 } },
      },
      hypotheses: {
        H6_ablation_dimensions: {
          dimensions: 3,
          decisive: 2,
          declared_inert: ['gate-b/gamma'],
        },
      },
    },
    alfworld: {
      [ALF_R186]: {
        bill: { usd: 0.2, calls: 200 },
        readings: [
          {
            treatment: 'always-in@kind+anyline',
            control: 'none@anyline',
            games: 10,
            wins: { 'always-in@kind+anyline': 7, 'none@anyline': 4 },
            rate: { 'always-in@kind+anyline': 0.7, 'none@anyline': 0.4 },
            paired: { delta: 0.3, ci_low: 0.1, ci_high: 0.5, p_two_sided: 0.01, seed: 20261120 },
            mde: 0.1,
            discordant: { total: 4, treatment_only: 3, control_only: 1 },
          },
          {
            treatment: 'always-in@kind+anyline',
            control: 'always-in@anyline',
            games: 10,
            wins: { 'always-in@kind+anyline': 7, 'always-in@anyline': 6 },
            rate: { 'always-in@kind+anyline': 0.7, 'always-in@anyline': 0.6 },
            paired: { delta: 0.1, ci_low: 0, ci_high: 0.2, p_two_sided: 0.5, seed: 20261120 },
            mde: 0.04,
            discordant: { total: 2, treatment_only: 1, control_only: 1 },
          },
        ],
      },
      [ALF_R188]: {
        bill: { usd: 0.1, calls: 100 },
        readings: [
          {
            treatment: 'always-in@turn',
            control: 'always-in@turnplacebo',
            games: 10,
            wins: { 'always-in@turn': 6, 'always-in@turnplacebo': 7 },
            rate: { 'always-in@turn': 0.6, 'always-in@turnplacebo': 0.7 },
            paired: { delta: -0.1, ci_low: -0.3, ci_high: 0.1, p_two_sided: 0.6, seed: 20261120 },
            mde: 0.05,
            discordant: { total: 2, treatment_only: 1, control_only: 1 },
          },
        ],
      },
    },
  };
}

function writeAt(root: string, rel: string, value: unknown): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
}

function writeTree(root: string, fx: Fixture): void {
  for (const [rel, doc] of Object.entries(fx.arms)) writeAt(root, rel, doc);
  for (const [rel, doc] of Object.entries(fx.alfworld)) writeAt(root, rel, doc);
  writeAt(root, CROSSFIT, fx.crossfit);
  writeAt(root, BIRD, fx.bird);
  writeAt(root, BIRD_FULL, fx.birdFull);
  writeAt(root, REPLAY, fx.replay);
}

function run(args: readonly string[], out: string, source: string): { code: number; out: string } {
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8',
      env: { ...process.env, POC_RESULT_DIR: out, POC_MATRIX_SOURCE_ROOT: source },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return { code: 0, out: stdout };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

function workspace(fx: Fixture = fixture()): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'public-matrix-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  writeTree(source, fx);
  return { out, source };
}

function recordPath(out: string, name: string): string {
  return join(out, `${name}.json`);
}

describe('the public-matrix command', () => {
  it('projects three certified sources into a QCRI-complete matrix and recomputes it', () => {
    const { out, source } = workspace();
    const name = 'poc-public-matrix-fixture';
    const written = run(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(
      `[matrix] ${name} arms=3 contrasts=8 qcri=11/11 noise=1/4/3 dimensions=2/3 gaps=6 cost=$1.2 (CNY 8.64) calls=1600`,
    );
    expect(written.out).toContain('[matrix] tau2-crossfit/knowledge delta=0.00pp [-5.00, 5.00] p=1.0000 mde=10.00pp UNRESOLVED');
    expect(written.out).toContain('[matrix] bird-dev/full-vs-none delta=1.00pp [-2.00, 4.00] p=0.7000');
    expect(written.out).toContain(
      '[matrix] alfworld/kind+anyline-vs-none-anyline delta=30.00pp [10.00, 50.00] p=0.0100 mde=10.00pp BENEFIT noise=significant',
    );
    expect(written.out).toContain(
      '[matrix] alfworld/turn-vs-turnplacebo delta=-10.00pp [-30.00, 10.00] p=0.6000 mde=5.00pp UNRESOLVED noise=resolved-null',
    );
    expect(written.out).toContain('[matrix] wrote');
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.public-matrix/1');
    expect(record['id']).toBe(name);
    expect(record['command']).toBe(`pnpm eval:public-matrix -- --record ${name} --write`);
    expect(record['sources']).toHaveLength(10);
    expect(record['census']['cost']).toEqual({ usd: 1.2, cny: 8.64, calls: 1600 });
    expect(record['census']['qcri']).toEqual({ rows: 11, complete: 11, failed: 0 });
    expect(record['census']['dimensions']).toBe(3);
    expect(record['census']['decisive']).toBe(2);
    expect(record['census']['declaredInert']).toBe(1);
    expect(record['census']['gaps']).toBe(6);
    expect(record['contrasts'].map((row: { id: string }) => row.id)).toEqual([
      'tau2-crossfit/knowledge',
      'tau2-crossfit/selection',
      'tau2-crossfit/net',
      'bird-dev/full-vs-none',
      'bird-dev-full/full-vs-none',
      'alfworld/kind+anyline-vs-none-anyline',
      'alfworld/kind+anyline-vs-anyline',
      'alfworld/turn-vs-turnplacebo',
    ]);
    expect(record['contrasts'][4]).toMatchObject({
      id: 'bird-dev-full/full-vs-none',
      deltaPp: 1,
      noise: { state: 'resolved-null' },
      cost: { usd: 0.2, cny: 1.44, calls: 200, tasks: 1534 },
    });
    expect(record['contrasts'][4]['card']['sample']).toBe(1534);
    expect(record['contrasts'][4]['card']['split']).toBe('dev (5-fold cross-fit, full learning)');
    expect(record['contrasts'][5]['noise']).toMatchObject({ state: 'significant' });
    expect(record['contrasts'][5]['card']['judge']).toEqual({ kind: 'none' });
    expect(record['contrasts'][5]['card']['memoryLayer']).toBe(
      'microglia rule bank (rendered whole per episode)',
    );
    expect(record['arms'][0]['rawTrajectoryRef']).toBe(
      `${armPath('official', 'reference')}, ${armPath('swapped', 'reference')}`,
    );
    expect(record['arms'][0]['card']['memoryLayer']).toBeNull();
    expect(record['arms'][1]['card']['memoryLayer']).toBe('cortex:SqliteStorage:admit=0.5');
    expect(record['arms'][0]['card']['datasetVersion']).toBe(`v1.0.1@${COMMIT.slice(0, 12)}`);
    expect(record['arms'][0]['card']['harnessHash']).toMatch(/^[0-9a-f]{16}$/);
    expect(record['arms'][0]['qcri']['ok']).toBe(true);
    expect(record['dimensions'][0]).toMatchObject({ id: 'gate-a/alpha', flipSharePp: 50, decisive: true });
    expect(record['contrasts'][3]['card']['judge']).toEqual({ kind: 'none' });

    const checked = run(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain(`[matrix] ${name}: the public matrix recomputes to itself`);

    // No --write leaves the directory alone; no --record falls back to the default name.
    const dry = run(['--record', 'dry'], out, source);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain('[matrix] dry arms=3 contrasts=8');
    expect(existsSync(recordPath(out, 'dry'))).toBe(false);
    const bare = run(['--record'], out, source);
    expect(bare.code).toBe(0);
    expect(bare.out).toContain('[matrix] poc-public-matrix arms=3');
    const unnamed = run(['--write'], out, source);
    expect(unnamed.code).toBe(0);
    expect(existsSync(recordPath(out, 'poc-public-matrix'))).toBe(true);
  });

  it('accepts an admit-less layer and deduplicates a shared arm document path', () => {
    const layered = fixture();
    layered.crossfit['configuration']['memoryLayer']['admit'] = null;
    const first = workspace(layered);
    const written = run(['--record', 'admitless', '--write'], first.out, first.source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(first.out, 'admitless'), 'utf8')) as Record<string, any>;
    expect(record['arms'][1]['card']['memoryLayer']).toBe('cortex:SqliteStorage:admit=none');
    expect(run(['--check', '--record', 'admitless'], first.out, first.source).code).toBe(0);

    // The reference and live labels pointing at the same live document still build, and the
    // contraposed trajectory reference lists that path once.
    const shared = fixture();
    for (const label of ['official', 'swapped']) {
      shared.crossfit['source'].find((row: Record<string, string>) => row['live'] === armPath(label, 'live'))['reference'] =
        armPath(label, 'live');
    }
    const second = workspace(shared);
    const sharedRun = run(['--record', 'shared', '--write'], second.out, second.source);
    expect(sharedRun.code).toBe(0);
    const sharedRecord = JSON.parse(readFileSync(recordPath(second.out, 'shared'), 'utf8')) as Record<string, any>;
    expect(sharedRecord['arms'][0]['rawTrajectoryRef']).toBe(
      `${armPath('official', 'live')}, ${armPath('swapped', 'live')}`,
    );
    expect(sharedRecord['contrasts'][2]['rawTrajectoryRef']).toBe(
      `${armPath('official', 'live')}, ${armPath('swapped', 'live')}`,
    );
  });

  it('refuses to check a record that is absent, malformed, of the wrong schema, edited or stale', () => {
    const { out, source } = workspace();
    const absent = run(['--check', '--record', 'absent'], out, source);
    expect(absent.code).toBe(1);
    expect(absent.out).toContain('no reading at');
    writeAt(out, 'not-json.json', 'not json');
    expect(run(['--check', '--record', 'not-json'], out, source).out).toContain('no reading at');
    writeAt(out, 'array.json', []);
    const array = run(['--check', '--record', 'array'], out, source);
    expect(array.code).toBe(1);
    expect(array.out).toContain('is not an object');
    writeAt(out, 'wrong-schema.json', { schema: 'other/1' });
    const wrong = run(['--check', '--record', 'wrong-schema'], out, source);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('is not a microglia.public-matrix/1 record');

    expect(run(['--record', 'base', '--write'], out, source).code).toBe(0);
    const basePath = recordPath(out, 'base');
    const valid = readFileSync(basePath, 'utf8');
    const tampered = JSON.parse(valid) as Record<string, any>;
    tampered['census']['cost']['usd'] = 99;
    writeFileSync(basePath, JSON.stringify(tampered));
    const edited = run(['--check', '--record', 'base'], out, source);
    expect(edited.code).toBe(1);
    expect(edited.out).toContain('does not recompute from its sources');
    writeFileSync(basePath, valid);

    // A fresh build that throws after the stored record passes its schema is also refused.
    const broken = fixture();
    broken.crossfit['reading']['knowledge']['deltaPp'] = 999;
    writeTree(source, broken);
    const stale = run(['--check', '--record', 'base'], out, source);
    expect(stale.code).toBe(1);
    expect(stale.out).toContain('the interval does not contain its own delta');
  });

  it('refuses unreadable, non-JSON, non-object and mislabelled source documents', () => {
    const cases: [string, (fx: Fixture) => void, (source: string) => void, RegExp][] = [
      [
        'missing bird',
        () => undefined,
        (source) => rmSync(join(source, BIRD)),
        /cannot read 'eval\/results\/poc-sota-bird-dev-R300-aggregate-screen.json'/,
      ],
      [
        'broken JSON',
        () => undefined,
        (source) => writeAt(source, CROSSFIT, '{not json'),
        /is not JSON/,
      ],
      ['crossfit array', () => undefined, (source) => writeAt(source, CROSSFIT, []), /is not an object/],
      [
        'wrong crossfit schema',
        (fx) => {
          fx.crossfit['schema'] = 'other/1';
        },
        () => undefined,
        /is not a crossfit-arms record/,
      ],
      [
        'source and fold counts differ',
        (fx) => {
          fx.crossfit['folds'].pop();
        },
        () => undefined,
        /carries 2 source sets for 1 folds/,
      ],
      [
        'arm document is an array',
        () => undefined,
        (source) => writeAt(source, armPath('official', 'held'), []),
        /is not an object/,
      ],
      [
        'arm document is missing',
        () => undefined,
        (source) => rmSync(join(source, armPath('swapped', 'live'))),
        /cannot read 'eval\/results\/history\/r315-swapped-arm-memory.json'/,
      ],
    ];
    cases.forEach(([label, mutate, corrupt, expected]) => {
      const fx = fixture();
      mutate(fx);
      const { out, source } = workspace(fx);
      corrupt(source);
      const result = run(['--record', 'case', '--write'], out, source);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    });
  });

  it('refuses incomplete, contradictory or absent tau arm metadata', () => {
    type Case = [string, (fx: Fixture) => void, RegExp];
    const heldOfficial = (fx: Fixture): Record<string, any> => fx.arms[armPath('official', 'held')];
    const cases: Case[] = [
      [
        'no model',
        (fx) => {
          fx.crossfit['configuration']['model'] = null;
        },
        /states no model/,
      ],
      [
        'no sampling',
        (fx) => {
          fx.crossfit['configuration']['sampling'] = null;
        },
        /states no sampling block/,
      ],
      [
        'no memory layer',
        (fx) => {
          fx.crossfit['configuration']['memoryLayer'] = null;
        },
        /states no memory layer/,
      ],
      [
        'arm model disagrees',
        (fx) => {
          heldOfficial(fx)['model'] = 'other/model';
        },
        /records model 'other\/model', which disagrees/,
      ],
      [
        'no benchmark block',
        (fx) => {
          delete heldOfficial(fx)['tau2']['benchmark'];
        },
        /carries no tau2\.benchmark commit and judge/,
      ],
      [
        'benchmark commit is not a string',
        (fx) => {
          heldOfficial(fx)['tau2']['benchmark']['commit'] = 5;
        },
        /carries no tau2\.benchmark commit and judge/,
      ],
      [
        'benchmark judge is not a string',
        (fx) => {
          delete heldOfficial(fx)['tau2']['benchmark']['judge'];
        },
        /carries no tau2\.benchmark commit and judge/,
      ],
      [
        'commit disagreement',
        (fx) => {
          fx.arms[armPath('swapped', 'held')]['tau2']['benchmark']['commit'] = 'other';
        },
        /disagree about the benchmark commit/,
      ],
      [
        'judge disagreement',
        (fx) => {
          fx.arms[armPath('swapped', 'held')]['tau2']['benchmark']['judge'] = 'other';
        },
        /disagree about the judge/,
      ],
      [
        'trials disagreement',
        (fx) => {
          fx.arms[armPath('swapped', 'held')]['tau2']['trials'] = 3;
        },
        /disagree about trials/,
      ],
      [
        'missing metric k',
        (fx) => {
          delete heldOfficial(fx)['metrics']['k'];
        },
        /records no metric k/,
      ],
      [
        'k disagreement',
        (fx) => {
          fx.arms[armPath('swapped', 'held')]['metrics']['k'] = 5;
        },
        /disagree about k/,
      ],
      [
        'no memory-side arm at all',
        (fx) => {
          fx.crossfit['folds'] = [];
          fx.crossfit['source'] = [];
        },
        /no memory-side τ² arm states the benchmark commit and judge/,
      ],
    ];
    cases.forEach(([label, mutate, expected]) => {
      const fx = fixture();
      mutate(fx);
      const { out, source } = workspace(fx);
      const result = run(['--record', 'case', '--write'], out, source);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    });
  });

  it('refuses mislabelled BIRD and replay documents, and tolerates an empty gate cell map', () => {
    const cases: [string, (fx: Fixture) => void, RegExp][] = [
      [
        'wrong BIRD id',
        (fx) => {
          fx.bird['id'] = 'other';
        },
        /is not the R300 BIRD dev record/,
      ],
      [
        'wrong BIRD dataset',
        (fx) => {
          fx.bird['dataset'] = 'BIRD train';
        },
        /is not the R300 BIRD dev record/,
      ],
      [
        'unpinned BIRD digest',
        (fx) => {
          fx.bird['dataset_pinned'] = false;
        },
        /does not pin its dataset digest/,
      ],
      [
        'wrong BIRD full id',
        (fx) => {
          fx.birdFull['id'] = 'other';
        },
        /is not the R319 BIRD full dev record/,
      ],
      [
        'wrong BIRD full dataset',
        (fx) => {
          fx.birdFull['dataset'] = 'BIRD train';
        },
        /is not the R319 BIRD full dev record/,
      ],
      [
        'unpinned BIRD full digest',
        (fx) => {
          fx.birdFull['dataset_pinned'] = false;
        },
        /does not pin its dataset digest/,
      ],
      [
        'BIRD full is not the dev split',
        (fx) => {
          fx.birdFull['config']['split'] = 'minidev';
        },
        /is not the dev split/,
      ],
      [
        'BIRD full is not 1,534 questions',
        (fx) => {
          fx.birdFull['n']['eval'] = 800;
        },
        /evaluates 800 questions, not the full 1,534 dev/,
      ],
      [
        'BIRD full carries no usage block',
        (fx) => {
          delete fx.birdFull['usage'];
        },
        /carries no usage block/,
      ],
      [
        'BIRD full usage is zero',
        (fx) => {
          fx.birdFull['usage']['usd'] = 0;
        },
        /usage\.usd must be positive/,
      ],
      [
        'BIRD full calls is not an integer',
        (fx) => {
          fx.birdFull['calls'] = 1.5;
        },
        /calls must be a non-negative integer/,
      ],
      [
        'BIRD full carries no full row',
        (fx) => {
          fx.birdFull['arms'] = [];
        },
        /must carry exactly one 'full' arm row/,
      ],
      [
        'BIRD full carries two full rows',
        (fx) => {
          fx.birdFull['arms'].push({ ...fx.birdFull['arms'][0] });
        },
        /must carry exactly one 'full' arm row/,
      ],
      [
        'dimension count disagrees',
        (fx) => {
          fx.replay['hypotheses']['H6_ablation_dimensions']['dimensions'] = 4;
        },
        /H6 states 4 dimensions, the signals carry 3/,
      ],
      [
        'decisive count disagrees',
        (fx) => {
          fx.replay['hypotheses']['H6_ablation_dimensions']['decisive'] = 1;
        },
        /H6 states 1 decisive dimensions, the signals show 2/,
      ],
      [
        'declared-inert dimension is absent',
        (fx) => {
          fx.replay['hypotheses']['H6_ablation_dimensions']['declared_inert'] = ['gate-z/missing'];
        },
        /declared-inert dimension 'gate-z\/missing' is not in the signals/,
      ],
      [
        'reading interval does not contain its delta',
        (fx) => {
          fx.crossfit['reading']['knowledge']['deltaPp'] = 999;
        },
        /the interval does not contain its own delta/,
      ],
    ];
    cases.forEach(([label, mutate, expected]) => {
      const fx = fixture();
      mutate(fx);
      const { out, source } = workspace(fx);
      const result = run(['--record', 'case', '--write'], out, source);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    });

    const emptyGate = fixture();
    emptyGate.replay['signals'] = {
      'gate-a': { alpha: { ablated: 2, flipped: 1 } },
      'gate-b': null,
    };
    emptyGate.replay['hypotheses']['H6_ablation_dimensions'] = {
      dimensions: 1,
      decisive: 1,
      declared_inert: [],
    };
    const { out, source } = workspace(emptyGate);
    const result = run(['--record', 'null-gate', '--write'], out, source);
    expect(result.code).toBe(0);
    expect(result.out).toContain('dimensions=1/1');
  });

  it('refuses corrupt ALFWorld readings: bills, rates, paired intervals, seeds and missing comparisons', () => {
    type Case = [string, (fx: Fixture) => void, RegExp];
    const first = (fx: Fixture): Record<string, any> => fx.alfworld[ALF_R186]['readings'][0];
    const second = (fx: Fixture): Record<string, any> => fx.alfworld[ALF_R186]['readings'][1];
    const r188 = (fx: Fixture): Record<string, any> => fx.alfworld[ALF_R188]['readings'][0];
    const cases: Case[] = [
      [
        'missing reading file',
        () => undefined,
        /cannot read 'eval\/results\/history\/alfworld-r188-reading\.json'/,
      ],
      [
        'negative bill',
        (fx) => {
          fx.alfworld[ALF_R188]['bill']['usd'] = -1;
        },
        /bill\.usd must be non-negative/,
      ],
      [
        'non-integer calls',
        (fx) => {
          fx.alfworld[ALF_R188]['bill']['calls'] = 1.5;
        },
        /bill\.calls must be a non-negative integer/,
      ],
      [
        'empty readings',
        (fx) => {
          fx.alfworld[ALF_R188]['readings'] = [];
        },
        /readings must be a non-empty list/,
      ],
      [
        'missing treatment',
        (fx) => {
          first(fx)['treatment'] = '';
        },
        /treatment must be a non-empty string/,
      ],
      [
        'missing control',
        (fx) => {
          first(fx)['control'] = ' ';
        },
        /control must be a non-empty string/,
      ],
      [
        'same arm twice',
        (fx) => {
          first(fx)['control'] = first(fx)['treatment'];
        },
        /treatment and control must differ/,
      ],
      [
        'games disagree across readings',
        (fx) => {
          r188(fx)['games'] = 11;
          r188(fx)['wins'] = { 'always-in@turn': 6, 'always-in@turnplacebo': 7 };
        },
        /games 11 disagrees with 10/,
      ],
      [
        'wins exceed games',
        (fx) => {
          first(fx)['wins']['none@anyline'] = 11;
        },
        /wins exceed games/,
      ],
      [
        'rate outside [0, 1]',
        (fx) => {
          first(fx)['rate']['none@anyline'] = 1.5;
        },
        /rate\[none@anyline\] must be in \[0, 1\]/,
      ],
      [
        'rate disagrees with wins over games',
        (fx) => {
          first(fx)['rate']['none@anyline'] = 0.3;
        },
        /rate\[none@anyline\] disagrees with wins over games/,
      ],
      [
        'probability out of range',
        (fx) => {
          first(fx)['paired']['p_two_sided'] = 2;
        },
        /must be in \[0, 1\]/,
      ],
      [
        'seed disagrees between readings',
        (fx) => {
          second(fx)['paired']['seed'] = 7;
        },
        /paired\.seed 7 disagrees with 20261120/,
      ],
      [
        'reversed interval',
        (fx) => {
          first(fx)['paired']['ci_low'] = 0.6;
        },
        /paired\.ci_low exceeds paired\.ci_high/,
      ],
      [
        'interval misses its delta',
        (fx) => {
          first(fx)['paired']['delta'] = 0.9;
        },
        /paired interval does not contain its delta/,
      ],
      [
        'delta disagrees with win rates',
        (fx) => {
          first(fx)['paired']['delta'] = 0.05;
          first(fx)['paired']['ci_low'] = -0.1;
          first(fx)['paired']['ci_high'] = 0.2;
        },
        /paired\.delta disagrees with the win rates/,
      ],
      [
        'mde out of range',
        (fx) => {
          first(fx)['mde'] = 0;
        },
        /mde must be in \(0, 1\]/,
      ],
      [
        'discordant parts do not sum',
        (fx) => {
          first(fx)['discordant']['control_only'] = 2;
        },
        /discordant parts do not sum to total/,
      ],
      [
        'discordant total exceeds games',
        (fx) => {
          first(fx)['discordant'] = { total: 11, treatment_only: 10, control_only: 1 };
        },
        /discordant total exceeds games/,
      ],
      [
        'missing registered comparison',
        (fx) => {
          fx.alfworld[ALF_R186]['readings'] = [second(fx)];
        },
        /missing registered comparison 'always-in@kind\+anyline->none@anyline'/,
      ],
    ];
    cases.forEach(([label, mutate, expected]) => {
      const fx = fixture();
      mutate(fx);
      const { out, source } = workspace(fx);
      if (label === 'missing reading file') rmSync(join(source, ALF_R188));
      const result = run(['--record', 'case', '--write'], out, source);
      if (result.code !== 1) throw new Error(`${label}: accepted (${result.out})`);
      if (!expected.test(result.out)) throw new Error(`${label}: unexpected message: ${result.out}`);
    });
  });
  it('projects the R323 cross-backbone reading as a fourth ALFWorld contrast with its own card', () => {
    const fx = fixture();
    fx.alfworld[ALF_R323] = {
      bill: { usd: 0.5, calls: 300 },
      readings: [
        {
          model: 'deepseek-v4-pro',
          treatment: 'always-in@kind+anyline',
          control: 'none@anyline',
          games: 10,
          wins: { 'always-in@kind+anyline': 4, 'none@anyline': 1 },
          rate: { 'always-in@kind+anyline': 0.4, 'none@anyline': 0.1 },
          paired: { delta: 0.3, ci_low: 0.1, ci_high: 0.5, p_two_sided: 0.01, seed: 20261120 },
          mde: 0.1,
          discordant: { total: 4, treatment_only: 3, control_only: 1 },
        },
      ],
    };
    const { out, source } = workspace(fx);
    const name = 'poc-public-matrix-r324';
    const written = run(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(
      `[matrix] ${name} arms=3 contrasts=9 qcri=12/12 noise=2/4/3 dimensions=2/3 gaps=6 cost=$1.7 (CNY 12.24) calls=1900`,
    );
    expect(written.out).toContain(
      '[matrix] alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro delta=30.00pp [10.00, 50.00] p=0.0100 mde=10.00pp BENEFIT noise=significant',
    );
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    expect(record['sources']).toHaveLength(11);
    const pro = record['contrasts'].find((row: { id: string }) =>
      row.id === 'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro');
    expect(pro.model).toBe('deepseek-v4-pro');
    expect(pro.card.model).toBe('deepseek-v4-pro');
    expect(pro.card.command).toContain('backbone=deepseek-v4-pro');
    expect(pro.qcri.ok).toBe(true);
    const flash = record['contrasts'].find((row: { id: string }) => row.id === 'alfworld/kind+anyline-vs-none-anyline');
    expect(flash.model).toBe('deepseek-flash');
    expect(flash.card.model).toBe('deepseek-flash');
    expect(run(['--check', '--record', name], out, source).code).toBe(0);
  });

  it('refuses a model-less R323 reading and a reading whose model conflicts with its sibling', () => {
    for (const mutate of [
      (doc: Record<string, any>) => {
        delete doc['readings'][0]['model'];
      },
      (doc: Record<string, any>) => {
        doc['readings'][0]['model'] = '';
      },
      (doc: Record<string, any>) => {
        doc['readings'].push({ ...doc['readings'][0], model: 'other' });
      },
    ]) {
      const fx = fixture();
      const doc: Record<string, any> = {
        bill: { usd: 0.5, calls: 300 },
        readings: [
          {
            model: 'deepseek-v4-pro',
            treatment: 'always-in@kind+anyline',
            control: 'none@anyline',
            games: 10,
            wins: { 'always-in@kind+anyline': 4, 'none@anyline': 1 },
            rate: { 'always-in@kind+anyline': 0.4, 'none@anyline': 0.1 },
            paired: { delta: 0.3, ci_low: 0.1, ci_high: 0.5, p_two_sided: 0.01, seed: 20261120 },
            mde: 0.1,
            discordant: { total: 4, treatment_only: 3, control_only: 1 },
          },
        ],
      };
      mutate(doc);
      fx.alfworld[ALF_R323] = doc;
      const { out, source } = workspace(fx);
      const result = run(['--record', 'poc-public-matrix-r324', '--write'], out, source);
      expect(result.code).toBe(1);
      expect(result.out).toMatch(/model/);
    }
  });

});

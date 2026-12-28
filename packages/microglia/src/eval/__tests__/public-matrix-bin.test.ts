import { execFile, execFileSync } from 'node:child_process';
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
const ALF_R426 = 'eval/results/history/alfworld-r426-reading.json';
const ALF_R427 = 'eval/results/history/alfworld-r427-reading.json';
const ALF_R429 = 'eval/results/history/alfworld-r429-reading.json';
const ALF_R430 = 'eval/results/history/alfworld-r430-reading.json';
const ALF_R434 = 'eval/results/history/alfworld-r434-reading.json';
const ALF_R436 = 'eval/results/history/alfworld-r436-reading.json';
const ALF_R437 = 'eval/results/history/alfworld-r437-reading.json';
const ALF_R438 = 'eval/results/history/alfworld-r438-reading.json';
const ALF_R439 = 'eval/results/history/alfworld-r439-reading.json';
const ALF_R440 = 'eval/results/history/alfworld-r440-reading.json';
const ALF_R441 = 'eval/results/history/alfworld-r441-reading.json';
const ALF_R442 = 'eval/results/history/alfworld-r442-reading.json';
const ALF_R443_TAKE = 'eval/results/history/alfworld-r443-take-reading.json';
const ALF_R443_PLACE = 'eval/results/history/alfworld-r443-place-reading.json';
const ALF_R443_NAVIGATE = 'eval/results/history/alfworld-r443-navigate-reading.json';
const ALF_R444_REPRO = 'eval/results/history/alfworld-r444-repro-reading.json';
const ALF_R444_REFINE = 'eval/results/history/alfworld-r444-refine-reading.json';
const ALF_R445_LOO_ALTVERB = 'eval/results/history/alfworld-r445-loo-altverb-reading.json';
const ALF_R445_LOO_VERIFY = 'eval/results/history/alfworld-r445-loo-verify-reading.json';
const ALF_R445_LOO_FIRSTRECEP = 'eval/results/history/alfworld-r445-loo-firstrecep-reading.json';
const ALF_R445_LOO_MULTIINST = 'eval/results/history/alfworld-r445-loo-multiinst-reading.json';
const ALF_R445_WORDONE = 'eval/results/history/alfworld-r445-wordone-reading.json';
const ALF_R446_GATEKIND = 'eval/results/history/alfworld-r446-gatekind-reading.json';
const ALF_R446_MINIMAL3 = 'eval/results/history/alfworld-r446-minimal3-reading.json';
const ALF_R447_KINDFIX = 'eval/results/history/alfworld-r447-kindfix-reading.json';
const ALF_R447_STATEPAIR = 'eval/results/history/alfworld-r447-statepair-reading.json';
const ALF_R448_PLAIN = 'eval/results/history/alfworld-r448-plain-reading.json';
const ALF_R448_GUARD = 'eval/results/history/alfworld-r448-guard-reading.json';
const ALF_R448_LEDGER = 'eval/results/history/alfworld-r448-ledger-reading.json';
const ALF_R448_BOTH = 'eval/results/history/alfworld-r448-both-reading.json';
const ALF_R449_BOUNDARY = 'eval/results/history/alfworld-r449-boundary-reading.json';
const ALF_R449_CAP60 = 'eval/results/history/alfworld-r449-cap60-reading.json';
const ALF_R449_BOTH60 = 'eval/results/history/alfworld-r449-bothcap60-reading.json';
const ALF_R450_BOTH50A = 'eval/results/history/alfworld-r450-both50a-reading.json';
const ALF_R450_BOTH50B = 'eval/results/history/alfworld-r450-both50b-reading.json';
const ALF_R450_BOTH60B = 'eval/results/history/alfworld-r450-both60b-reading.json';
const ALF_R450_PLAIN50D = 'eval/results/history/alfworld-r450-plain50d-reading.json';
const ALF_R452 = 'eval/results/history/alfworld-r452-reading.json';
const ALF_R453 = 'eval/results/history/alfworld-r453-reading.json';
const ALF_R454_POISON = 'eval/results/history/alfworld-r454-poison-reading.json';
const ALF_R454_POISONCAL = 'eval/results/history/alfworld-r454-poisoncal-reading.json';
const ALF_R454_CAL = 'eval/results/history/alfworld-r454-cal-reading.json';
const ALF_R455_WRONG = 'eval/results/history/alfworld-r455-wrongrules-reading.json';
const ALF_R455_POISON2 = 'eval/results/history/alfworld-r455-poison2-reading.json';
const ALF_R455_POISON4 = 'eval/results/history/alfworld-r455-poison4-reading.json';
const ALF_R456_PACKS = 'eval/results/history/alfworld-r456-packs-reading.json';
const ALF_R457_POISON5 = 'eval/results/history/alfworld-r457-poison5-reading.json';
const ALF_R457_POISON6 = 'eval/results/history/alfworld-r457-poison6-reading.json';
const ALF_R457_POISON7 = 'eval/results/history/alfworld-r457-poison7-reading.json';
const ALF_R458_SEEN4 = 'eval/results/history/alfworld-r458-seen4-reading.json';
const ALF_R458_UNSEEN3 = 'eval/results/history/alfworld-r458-unseen3-reading.json';
const ALF_R459_RECALL2 = 'eval/results/history/alfworld-r459-recall2-reading.json';
const ALF_R460_POISON8 = 'eval/results/history/alfworld-r460-poison8-reading.json';
const ALF_R460_POISON10 = 'eval/results/history/alfworld-r460-poison10-reading.json';
const ALF_R460_POISON13 = 'eval/results/history/alfworld-r460-poison13-reading.json';
const ALF_R461_K3 = 'eval/results/history/alfworld-r461-k3-reading.json';
const ALF_R461_K4 = 'eval/results/history/alfworld-r461-k4-reading.json';
const ALF_R462_POISON9 = 'eval/results/history/alfworld-r462-poison9-reading.json';
const ALF_R462_POISON11 = 'eval/results/history/alfworld-r462-poison11-reading.json';
const ALF_R462_POISON12 = 'eval/results/history/alfworld-r462-poison12-reading.json';
const ALF_R462_POISON10REP = 'eval/results/history/alfworld-r462-poison10rep-reading.json';
const ALF_R463_MINUS6 = 'eval/results/history/alfworld-r463-minus6-reading.json';
const ALF_R463_MINUS2 = 'eval/results/history/alfworld-r463-minus2-reading.json';
const ALF_R464_POISON9REP = 'eval/results/history/alfworld-r464-poison9rep-reading.json';
const ALF_R465_NORETRY50 = 'eval/results/history/alfworld-r465-noretry50-reading.json';
const ALF_R465_NORETRY40 = 'eval/results/history/alfworld-r465-noretry40-reading.json';
const ALF_R465_MINUS2_40 = 'eval/results/history/alfworld-r465-minus2-40-reading.json';
const ALF_R465_SEEN4_40 = 'eval/results/history/alfworld-r465-seen4-40-reading.json';
const ALF_R465_POISON9_40 = 'eval/results/history/alfworld-r465-poison9-40-reading.json';
const ALF_R466_NORETRY = 'eval/results/history/alfworld-r466-noretry-reading.json';
const ALF_R466_MINUS2 = 'eval/results/history/alfworld-r466-minus2-reading.json';
const ALF_R466_SEVEN = 'eval/results/history/alfworld-r466-seven-reading.json';
const ALF_R466_HEADTOHEAD = 'eval/results/history/alfworld-r466-headtohead-reading.json';
const ALF_R467_NORETRY = 'eval/results/history/alfworld-r467-noretry-reading.json';
const ALF_R467_NOPUT = 'eval/results/history/alfworld-r467-noput-reading.json';
const ALF_R467_NOSEARCH = 'eval/results/history/alfworld-r467-nosearch-reading.json';
const ALF_R467_NONAV = 'eval/results/history/alfworld-r467-nonav-reading.json';
const ALF_R467_HEADTOHEAD = 'eval/results/history/alfworld-r467-headtohead-reading.json';
const ALF_R468_NONAV = 'eval/results/history/alfworld-r468-nonav-reading.json';
const ALF_R468_NORETRY = 'eval/results/history/alfworld-r468-noretry-reading.json';
const ALF_R468_INCUMBENT = 'eval/results/history/alfworld-r468-incumbent-reading.json';
const ALF_R468_HEADTOHEAD = 'eval/results/history/alfworld-r468-headtohead-reading.json';
const ALF_R469_SEEN = 'eval/results/history/alfworld-r469-seen-reading.json';
const ALF_R469_HELDOUT = 'eval/results/history/alfworld-r469-heldout-reading.json';
const ALF_R469_HEADTOHEAD = 'eval/results/history/alfworld-r469-headtohead-reading.json';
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

function runAsync(args: readonly string[], out: string, source: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      join(process.cwd(), 'node_modules', '.bin', 'tsx'),
      [BIN, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, POC_RESULT_DIR: out, POC_MATRIX_SOURCE_ROOT: source },
        timeout: 120_000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, out: stdout });
          return;
        }
        const code = typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : 1;
        resolve({ code, out: `${stdout}${stderr}` });
      },
    );
  });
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
const R323_DOC: Record<string, any> = {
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

const LME_LANE = 'eval/results/poc-memory-lane-session-stem-time-lme-r380.json';
const LOCOMO_LANE = 'eval/results/poc-memory-lane-window-concise-time-locomo-r380.json';
const JUDGE_LANE = 'eval/results/poc-lane-dispatch-judgebench-r381.json';
const RM_LANE = 'eval/results/poc-lane-dispatch-rm-bench-r381.json';
const SWE_LANE = 'eval/results/poc-lane-dispatch-swe-bench-pro-v2-r381.json';
const TAU_LANE = 'eval/results/poc-lane-dispatch-tau2-interactive-r381.json';

function memoryLaneDoc(lane: string, arm: string, judge: boolean, tasks: number, accuracy: number, usd: number, cny: number, calls: number): Record<string, any> {
  return {
    schema: 'microglia.memory-lane-dispatch/1',
    lane,
    arm,
    model: 'deepseek-flash',
    judge,
    fixture: { sha256: 'a'.repeat(64), tasks },
    planned: tasks,
    dispatched: tasks,
    verdicts: { planComplete: true, ceilingRespected: true },
    totals: { accuracy, usd, cny, calls },
  };
}

function laneDispatchDoc(lane: string, tasks: number, accuracy: number, usd: number, cny: number, calls: number): Record<string, any> {
  return {
    schema: 'microglia.lane-dispatch/1',
    lane,
    arm: 'no-memory-baseline',
    model: 'deepseek-flash',
    judge: false,
    fixture: { sha256: 'c'.repeat(64), tasks },
    planned: tasks,
    dispatched: tasks,
    verdicts: { planComplete: true, ceilingRespected: true },
    totals: { accuracy, usd, cny, calls },
  };
}

function laneRecords(): Record<string, Record<string, any>> {
  return {
    [LME_LANE]: memoryLaneDoc('longmemeval-s', 'cortex-notes-session-stem-time', true, 6, 0.8333, 0.0044, 0.0317, 12),
    [LOCOMO_LANE]: memoryLaneDoc('locomo10', 'cortex-notes-stem-window-concise-time', false, 5, 0.8, 0.0023, 0.0166, 5),
    [JUDGE_LANE]: laneDispatchDoc('judgebench', 17, 0.7647, 0.01, 0.072, 17),
    [RM_LANE]: laneDispatchDoc('rm-bench', 54, 0.5, 0.02, 0.144, 54),
    [SWE_LANE]: laneDispatchDoc('swe-bench-pro-v2', 3, 0.6667, 0.002, 0.0144, 3),
    [TAU_LANE]: laneDispatchDoc('tau2-interactive', 4, 0.75, 0.002, 0.0144, 4),
  };
}

function r381Workspace(mutate: (docs: Record<string, Record<string, any>>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  mutate(docs);
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R381 public matrix', () => {
  it('closes the six gaps with lane arm rows carrying cards, and recomputes', async () => {
    const { out, source } = r381Workspace();
    const name = 'poc-public-matrix-r381';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(`[matrix] ${name} arms=9 contrasts=9 qcri=18/18`);
    expect(written.out).toContain('gaps=0');
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    expect(record['gaps']).toEqual([]);
    expect(record['sources']).toHaveLength(17);
    expect(record['arms']).toHaveLength(9);
    expect(record['arms'].map((arm: { id: string }) => arm.id)).toEqual([
      'tau2-crossfit/reference',
      'tau2-crossfit/held',
      'tau2-crossfit/memory',
      'longmemeval-s:cortex-notes-session-stem-time',
      'locomo10:cortex-notes-stem-window-concise-time',
      'judgebench:no-memory-baseline',
      'rm-bench:no-memory-baseline',
      'swe-bench-pro-v2:no-memory-baseline',
      'tau2-interactive:no-memory-baseline',
    ]);
    const lme = record['arms'].find((arm: { id: string }) => arm.id === 'longmemeval-s:cortex-notes-session-stem-time');
    expect(lme).toMatchObject({
      lane: 'longmemeval-s',
      arm: 'cortex-notes-session-stem-time',
      accuracy: 0.8333,
      n: 6,
      metric: 'llm-judge-accuracy',
      cost: { usd: 0.0044, cny: 0.0317, calls: 12, tasks: 6 },
      rawTrajectoryRef: LME_LANE,
    });
    expect(lme.card).toMatchObject({
      lane: 'longmemeval-s',
      benchmark: 'LongMemEval-S',
      datasetVersion: 'a'.repeat(64),
      split: 'fixture-excerpt',
      sample: 6,
      arms: ['cortex-notes-session-stem-time'],
      model: 'deepseek-flash',
      promptVersion: 'memory-lane-prompt/longmemeval-s/plain/v1',
      scorer: { kind: 'judge', version: 'longmemeval-judge-port/1' },
      judge: { kind: 'same-source', judgeModel: 'deepseek-flash', judgePromptVersion: 'longmemeval-judge-prompt/1', targetModel: 'deepseek-flash' },
      memoryLayer: 'cortex:SqliteStorage:notes-only',
    });
    expect(lme.qcri).toMatchObject({ ok: true, passed: 9, of: 9 });
    const locomo = record['arms'].find((arm: { id: string }) => arm.id === 'locomo10:cortex-notes-stem-window-concise-time');
    expect(locomo.card.scorer).toEqual({ kind: 'deterministic', version: 'locomo-official-f1/1' });
    expect(locomo.card.judge).toEqual({ kind: 'none' });
    expect(locomo.card.memoryLayer).toBe('cortex:SqliteStorage:notes-only');
    const judge = record['arms'].find((arm: { id: string }) => arm.id === 'judgebench:no-memory-baseline');
    expect(judge.card).toMatchObject({
      benchmark: 'JudgeBench',
      split: 'fixture-excerpt',
      sample: 17,
      arms: ['no-memory-baseline'],
      memoryLayer: null,
      scorer: { kind: 'official-pair-label', version: 'judgebench-metrics/1' },
    });
    expect(judge.card.judge).toEqual({ kind: 'none' });
    for (const arm of record['arms']) expect(arm.qcri.ok).toBe(true);
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain(`[matrix] ${name}: the public matrix recomputes to itself`);
  });

  it('leaves the R324 record byte-reproducible and refuses a drifted R381 record', async () => {
    const { out, source } = r381Workspace();
    const name = 'poc-public-matrix-r381';
    expect((await runAsync(['--record', name, '--write'], out, source)).code).toBe(0);
    const path = recordPath(out, name);
    const stored = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
    stored['arms'][3]['accuracy'] = 1;
    writeFileSync(path, JSON.stringify(stored));
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(1);
    expect(checked.out).toContain('does not recompute from its sources');
  });

  it('refuses malformed lane records by naming the field that broke', async () => {
    const cases: { label: string; path: string; mutate: (doc: Record<string, any>) => void; expected: RegExp }[] = [
      { label: 'schema', path: LME_LANE, mutate: (doc) => { doc['schema'] = 'other'; }, expected: /is not a microglia\.memory-lane-dispatch\/1 record/ },
      { label: 'lane', path: LME_LANE, mutate: (doc) => { doc['lane'] = 'locomo10'; }, expected: /names lane 'locomo10', not 'longmemeval-s'/ },
      { label: 'arm', path: LME_LANE, mutate: (doc) => { doc['arm'] = 'cortex-notes'; }, expected: /names arm 'cortex-notes'/ },
      { label: 'model', path: LME_LANE, mutate: (doc) => { doc['model'] = ' '; }, expected: /model must be a non-empty string/ },
      { label: 'judge, missing', path: LME_LANE, mutate: (doc) => { doc['judge'] = false; }, expected: /judge must be true/ },
      { label: 'judge, extra', path: JUDGE_LANE, mutate: (doc) => { doc['judge'] = true; }, expected: /judge must be false/ },
      { label: 'fixture sha', path: LME_LANE, mutate: (doc) => { delete doc['fixture']['sha256']; }, expected: /fixture\.sha256 must be a non-empty string/ },
      { label: 'fixture tasks', path: LME_LANE, mutate: (doc) => { doc['fixture']['tasks'] = 0; }, expected: /fixture\.tasks must be a positive integer/ },
      { label: 'planned over tasks', path: LME_LANE, mutate: (doc) => { doc['planned'] = 7; }, expected: /planned 7 exceeds fixture tasks 6/ },
      { label: 'dispatched short', path: LME_LANE, mutate: (doc) => { doc['dispatched'] = 5; }, expected: /dispatched 5 of planned 6/ },
      { label: 'plan incomplete', path: LME_LANE, mutate: (doc) => { doc['verdicts']['planComplete'] = false; }, expected: /did not complete under its ceiling/ },
      { label: 'ceiling crossed', path: JUDGE_LANE, mutate: (doc) => { doc['verdicts']['ceilingRespected'] = false; }, expected: /did not complete under its ceiling/ },
      { label: 'accuracy range', path: LME_LANE, mutate: (doc) => { doc['totals']['accuracy'] = 1.2; }, expected: /totals\.accuracy must be a fraction in \[0, 1\]/ },
      { label: 'accuracy type', path: LME_LANE, mutate: (doc) => { doc['totals']['accuracy'] = 'high'; }, expected: /totals\.accuracy must be a finite number/ },
      { label: 'usd negative', path: JUDGE_LANE, mutate: (doc) => { doc['totals']['usd'] = -1; }, expected: /totals\.usd must be non-negative/ },
      { label: 'cny negative', path: JUDGE_LANE, mutate: (doc) => { doc['totals']['cny'] = -1; }, expected: /totals\.cny must be non-negative/ },
      { label: 'calls non-integer', path: JUDGE_LANE, mutate: (doc) => { doc['totals']['calls'] = 1.5; }, expected: /totals\.calls must be a non-negative integer/ },
      { label: 'totals absent', path: JUDGE_LANE, mutate: (doc) => { delete doc['totals']; }, expected: /totals is not an object/ },
    ];
    for (const item of cases) {
      const { out, source } = r381Workspace((docs) => item.mutate(docs[item.path]!));
      const result = await runAsync(['--record', 'poc-public-matrix-r381', '--write'], out, source);
      if (result.code !== 1) throw new Error(`${item.label}: accepted (${result.out})`);
      if (!item.expected.test(result.out)) throw new Error(`${item.label}: unexpected message: ${result.out}`);
    }
  });
});

const R426_DOC: Record<string, any> = {
  bill: { usd: 0.1, calls: 100 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 74 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.4328, ci_low: 0.3507, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1592,
      discordant: { total: 58, treatment_only: 58, control_only: 0 },
    },
  ],
};

function r426Workspace(mutate: (doc: Record<string, any>) => void = () => undefined, laneMutate: (docs: Record<string, Record<string, any>>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R426]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  laneMutate(docs);
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R426 public matrix', () => {
  it('carries the single-section distilled-bank contrast with its own 134-game card and recomputes', async () => {
    const { out, source } = r426Workspace();
    const name = 'poc-public-matrix-r426';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(`[matrix] ${name} arms=9 contrasts=10 qcri=19/19`);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline');
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('bank-44754440122.json');
    expect(row.qcri.ok).toBe(true);
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('the public matrix recomputes to itself');
  });

  it('refuses a single-section reading that disagrees with itself or drops the registered comparison', async () => {
    const cases: { label: string; mutate: (doc: Record<string, any>) => void; expected: RegExp }[] = [
      {
        label: 'games disagree within the entry',
        mutate: (doc) => {
          doc['readings'].push({ ...doc['readings'][0], games: 130, wins: { 'always-in@anyline': 128, 'none@anyline': 72 }, rate: { 'always-in@anyline': 128 / 130, 'none@anyline': 72 / 130 } });
        },
        expected: /games 130 disagrees with 134/,
      },
      {
        label: 'missing registered pair',
        mutate: (doc) => {
          doc['readings'][0]['control'] = 'always-in@anyline';
          doc['readings'][0]['wins'] = { 'always-in@anyline': 132 };
          doc['readings'][0]['rate'] = { 'always-in@anyline': 132 / 134 };
          doc['readings'][0]['discordant'] = { total: 0, treatment_only: 0, control_only: 0 };
        },
        expected: /treatment and control must differ/,
      },
    ];
    for (const item of cases) {
      const { out, source } = r426Workspace(item.mutate);
      const result = await runAsync(['--record', 'poc-public-matrix-r426', '--write'], out, source);
      expect(result.code).toBe(1);
      expect(result.out).toMatch(item.expected);
    }
  });
});

const R427_DOC: Record<string, any> = {
  bill: { usd: 0.6, calls: 600 },
  readings: [
    {
      model: 'deepseek-v4-pro',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 96, 'none@anyline': 18 },
      rate: { 'always-in@anyline': 96 / 134, 'none@anyline': 18 / 134 },
      paired: { delta: 0.5821, ci_low: 0.4776, ci_high: 0.6866, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1695,
      discordant: { total: 78, treatment_only: 78, control_only: 0 },
    },
  ],
};

function r427Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R427]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

const R429_DOC: Record<string, any> = {
  bill: { usd: 0.6, calls: 600 },
  readings: [
    {
      model: 'deepseek-v4-pro',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 6, 'none@anyline': 6 },
      rate: { 'always-in@anyline': 6 / 134, 'none@anyline': 6 / 134 },
      paired: { delta: 0.0, ci_low: -0.0448, ci_high: 0.0373, p_two_sided: 1.0, seed: 20261120 },
      mde: 0.0591,
      discordant: { total: 8, treatment_only: 4, control_only: 4 },
    },
  ],
};

function r429Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R429]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

const R430_DOC: Record<string, any> = {
  bill: { usd: 0.4, calls: 7508 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'retrieved@k1+kind+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'retrieved@k1+kind+anyline': 125, 'none@anyline': 69 },
      rate: { 'retrieved@k1+kind+anyline': 125 / 134, 'none@anyline': 69 / 134 },
      paired: { delta: 0.4179, ci_low: 0.3209, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1673,
      discordant: { total: 64, treatment_only: 60, control_only: 4 },
    },
  ],
};

function r430Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R430]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R430 public matrix', () => {
  it('carries the episodic bank as its own single-section card and recomputes', async () => {
    const { out, source } = r430Workspace();
    const name = 'poc-public-matrix-r430';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/retrieved-k1+kind+anyline-vs-none-anyline',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'retrieved@k1+kind+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('bank-experience-51799345180.json');
    expect(row.qcri.ok).toBe(true);
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses an episodic reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r430Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'retrieved@k1+kind+anyline': 126, 'none@anyline': 69 };
      doc['readings'][0]['rate'] = { 'retrieved@k1+kind+anyline': 126 / 134, 'none@anyline': 69 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r430', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R434_DOC: Record<string, any> = {
  bill: { usd: 0.5199, calls: 10143 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25+anyline': 120, 'none@anyline': 74 },
      rate: { 'packs@cortex-bm25+anyline': 120 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.3433, ci_low: 0.2463, ci_high: 0.4403, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 54, control_only: 8 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'retrieved@k1+kind+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'retrieved@k1+kind+anyline': 122, 'none@anyline': 74 },
      rate: { 'retrieved@k1+kind+anyline': 122 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2612, ci_high: 0.4552, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 55, control_only: 7 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25+anyline',
      control: 'retrieved@k1+kind+anyline',
      games: 134,
      wins: { 'packs@cortex-bm25+anyline': 120, 'retrieved@k1+kind+anyline': 122 },
      rate: { 'packs@cortex-bm25+anyline': 120 / 134, 'retrieved@k1+kind+anyline': 122 / 134 },
      paired: { delta: -0.0149, ci_low: -0.0672, ci_high: 0.0299, p_two_sided: 0.6564, seed: 20261120 },
      mde: 0.0724,
      discordant: { total: 12, treatment_only: 5, control_only: 7 },
    },
  ],
};

function r434Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R434]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R434 public matrix', () => {
  it('carries the packs pair beside the anchor on its own card and recomputes', async () => {
    const { out, source } = r434Workspace();
    const name = 'poc-public-matrix-r434';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) =>
        item.id === 'alfworld/packs-cortex-bm25+anyline-vs-none-anyline@deepseek-flash-packs',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'packs@cortex-bm25+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('packs-cortex-51815599059.json');
    expect(row.qcri.ok).toBe(true);
    const pair = record['contrasts'].find(
      (item: { id: string }) =>
        item.id ===
        'alfworld/packs-cortex-bm25+anyline-vs-retrieved-k1+kind+anyline@deepseek-flash-packs',
    );
    expect(pair).toMatchObject({ verdict: 'UNRESOLVED', noise: { state: 'unresolved' } });
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a packs reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r434Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'packs@cortex-bm25+anyline': 121, 'none@anyline': 74 };
      doc['readings'][0]['rate'] = { 'packs@cortex-bm25+anyline': 121 / 134, 'none@anyline': 74 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r434', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R436_DOC: Record<string, any> = {
  bill: { usd: 0.3576, calls: 7159 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 129, 'none@anyline': 73 },
      rate: { 'always-in@anyline': 129 / 134, 'none@anyline': 73 / 134 },
      paired: { delta: 0.4179, ci_low: 0.3284, ci_high: 0.5075, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 59, control_only: 3 },
    },
  ],
};

function r436Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R436]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R436 public matrix', () => {
  it('carries the re-distilled compact bank as its own card with the same-pool id suffix and recomputes', async () => {
    const { out, source } = r436Workspace();
    const name = 'poc-public-matrix-r436';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-samepool',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('bank_only=true');
    expect(row.card.command).toContain('train_run_ids=51799345180');
    expect(row.qcri.ok).toBe(true);
    const r426 = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline');
    expect(r426.card.command).not.toContain('bank_only=true');
    expect(r426.card.command).toContain('bank-44754440122.json');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a same-pool reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r436Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 130, 'none@anyline': 73 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 130 / 134, 'none@anyline': 73 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r436', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R437_DOC: Record<string, any> = {
  bill: { usd: 0.3547, calls: 7085 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 72 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 72 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};

function r437Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R437]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R437 public matrix', () => {
  it('carries the union-distilled bank as its own card with the union id suffix and recomputes', async () => {
    const { out, source } = r437Workspace();
    const name = 'poc-public-matrix-r437';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-union',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('train=140');
    expect(row.card.command).toContain('train_run_ids=51799345180');
    expect(row.card.command).not.toContain('bank_only=true');
    expect(row.qcri.ok).toBe(true);
    const r436 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-samepool',
    );
    expect(r436.card.command).toContain('bank_only=true');
    const r426 = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline');
    expect(r426.card.command).not.toContain('train_run_ids=51799345180');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a union reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r437Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 133, 'none@anyline': 72 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 133 / 134, 'none@anyline': 72 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r437', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R438_DOC: Record<string, any> = {
  bill: { usd: 0.5079, calls: 9899 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 65, 'none@anyline': 70 },
      rate: { 'always-in@anyline': 65 / 134, 'none@anyline': 70 / 134 },
      paired: { delta: -0.0373, ci_low: -0.1269, ci_high: 0.0448, p_two_sided: 0.4336, seed: 20261120 },
      mde: 0.1237,
      discordant: { total: 35, treatment_only: 15, control_only: 20 },
    },
  ],
};

function r438Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R438]!);
  const { out, source } = workspace(fx);
  const docs = laneRecords();
  for (const [path, doc] of Object.entries(docs)) writeAt(source, path, doc);
  return { out, source };
}

describe('the R438 public matrix', () => {
  it('carries the ablated bank as its own card with the no-move id suffix and recomputes', async () => {
    const { out, source } = r438Workspace();
    const name = 'poc-public-matrix-r438';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-no-move',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'UNRESOLVED',
      noise: { state: 'unresolved' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('bank-51885712602-no-move.json');
    expect(row.card.command).toContain('sweep=true');
    expect(row.card.command).not.toContain('train=140');
    expect(row.qcri.ok).toBe(true);
    const r437 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-union',
    );
    expect(r437.card.command).toContain('train=140');
    expect(r437.card.command).not.toContain('bank-51885712602-no-move.json');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses an ablated-bank reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r438Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 66, 'none@anyline': 70 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 66 / 134, 'none@anyline': 70 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r438', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R439_DOC: Record<string, any> = {
  bill: { usd: 0.351, calls: 7149 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 130, 'none@anyline': 71 },
      rate: { 'always-in@anyline': 130 / 134, 'none@anyline': 71 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3507, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.166,
      discordant: { total: 63, treatment_only: 61, control_only: 2 },
    },
  ],
};

function r439Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const { out, source } = r438Workspace();
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R439]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R439 public matrix', () => {
  it('carries the one-rule bank as its own card with the move-only id suffix and recomputes', async () => {
    const { out, source } = r439Workspace();
    const name = 'poc-public-matrix-r439';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-move-only',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('bank-51885712602-move-only.json');
    expect(row.card.command).toContain('sweep=true');
    expect(row.card.command).not.toContain('train=140');
    expect(row.qcri.ok).toBe(true);
    const r438 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-no-move',
    );
    expect(r438.card.command).toContain('bank-51885712602-no-move.json');
    expect(r438.card.command).not.toContain('bank-51885712602-move-only.json');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a one-rule reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r439Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 131, 'none@anyline': 71 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 131 / 134, 'none@anyline': 71 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r439', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R440_DOC: Record<string, any> = {
  bill: { usd: 0.3373, calls: 6509 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 130, 'none@anyline': 77 },
      rate: { 'always-in@anyline': 130 / 134, 'none@anyline': 77 / 134 },
      paired: { delta: 0.3955, ci_low: 0.306, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 56, control_only: 3 },
    },
  ],
};

function r440Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R440]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R440 public matrix', () => {
  it('carries the failure-contrast bank as its own card with the contrast id suffix and recomputes', async () => {
    const { out, source } = r440Workspace();
    const name = 'poc-public-matrix-r440';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-contrast',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('distill_mode=contrast');
    expect(row.card.command).toContain('bank_only=true');
    expect(row.card.command).toContain('train_run_ids=51799345180,51885712602');
    expect(row.qcri.ok).toBe(true);
    const r439 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-move-only',
    );
    expect(r439.card.command).toContain('bank-51885712602-move-only.json');
    expect(r439.card.command).not.toContain('distill_mode=contrast');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a failure-contrast reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r440Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 131, 'none@anyline': 77 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 131 / 134, 'none@anyline': 77 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r440', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

describe('the R429 public matrix', () => {
  it('carries the pro-aligned distilled bank as its own single-section card and recomputes', async () => {
    const { out, source } = r429Workspace();
    const name = 'poc-public-matrix-r429';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-v4-pro-aligned');
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-v4-pro',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'UNRESOLVED',
      noise: { state: 'unresolved' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-v4-pro',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('chain=true');
    expect(row.card.command).toContain('backbone=deepseek-v4-pro');
    expect(row.qcri.ok).toBe(true);
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r429Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 7, 'none@anyline': 6 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 7 / 134, 'none@anyline': 6 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r429', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

describe('the R427 public matrix', () => {
  it('carries the distilled bank on both backbones as separate cards and recomputes', async () => {
    const { out, source } = r427Workspace();
    const name = 'poc-public-matrix-r427';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const pro = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-v4-pro');
    expect(pro).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-v4-pro',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(pro.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-v4-pro',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(pro.card.command).toContain('backbone=deepseek-v4-pro');
    expect(pro.qcri.ok).toBe(true);
    const flash = record['contrasts'].find((item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline');
    expect(flash.card.model).toBe('deepseek-flash');
    expect(flash.card.sample).toBe(134);
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a single-section pro reading whose games disagree with its own entry', async () => {
    const { out, source } = r427Workspace((doc) => {
      doc['readings'].push({ ...doc['readings'][0], games: 130, wins: { 'always-in@anyline': 92, 'none@anyline': 18 }, rate: { 'always-in@anyline': 92 / 130, 'none@anyline': 18 / 130 } });
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r427', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/games 130 disagrees with 134/);
  });
});


const R441_DOC: Record<string, any> = {
  bill: { usd: 0.3454, calls: 6708 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 84 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 84 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2687, ci_high: 0.4403, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1508,
      discordant: { total: 52, treatment_only: 50, control_only: 2 },
    },
  ],
};

function r441Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R441]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R441 public matrix', () => {
  it('carries the seeded-refinement bank as its own card with the seeded id suffix and recomputes', async () => {
    const { out, source } = r441Workspace();
    const name = 'poc-public-matrix-r441';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-seeded',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('distill_mode=contrast+kinds=puttwo+seed=');
    expect(row.card.command).toContain('bank-51885712602.json');
    expect(row.card.command).toContain('bank_only=true');
    expect(row.card.command).toContain('train_run_ids=51799345180,51885712602');
    expect(row.qcri.ok).toBe(true);
    const r440 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-contrast',
    );
    expect(r440.card.command).toContain('distill_mode=contrast');
    expect(r440.card.command).not.toContain('seed=');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a seeded-refinement reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r441Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 133, 'none@anyline': 84 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 133 / 134, 'none@anyline': 84 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r441', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});


const R442_DOC: Record<string, any> = {
  bill: { usd: 0.3554, calls: 7174 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 128, 'none@anyline': 73 },
      rate: { 'always-in@anyline': 128 / 134, 'none@anyline': 73 / 134 },
      paired: { delta: 0.4104, ci_low: 0.3209, ci_high: 0.5075, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.166,
      discordant: { total: 63, treatment_only: 59, control_only: 4 },
    },
  ],
};

function r442Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R442]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R442 public matrix', () => {
  it('carries the vote-culled seeded bank as its own card with the top6 id suffix and recomputes', async () => {
    const { out, source } = r442Workspace();
    const name = 'poc-public-matrix-r442';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const row = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-top6',
    );
    expect(row).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(row.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(row.card.command).toContain('sweep=true');
    expect(row.card.command).toContain('bank-51920731165-top6.json');
    expect(row.card.command).toContain('split=eval_out_of_distribution');
    expect(row.card.command).not.toContain('train=');
    expect(row.card.command).not.toContain('distill_mode=');
    expect(row.qcri.ok).toBe(true);
    const r441 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-seeded',
    );
    expect(r441.card.command).toContain('distill_mode=contrast+kinds=puttwo+seed=');
    expect(r441.card.command).not.toContain('top6');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a vote-culled reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r442Workspace((doc) => {
      doc['readings'][0]['wins'] = { 'always-in@anyline': 129, 'none@anyline': 73 };
      doc['readings'][0]['rate'] = { 'always-in@anyline': 129 / 134, 'none@anyline': 73 / 134 };
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r442', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});


function restoreDoc(wins: number, control: number, delta: number, low: number, high: number, mde: number, total: number, treatmentOnly: number, controlOnly: number, usd: number, calls: number): Record<string, any> {
  return {
    bill: { usd, calls },
    readings: [
      {
        model: 'deepseek-flash',
        treatment: 'always-in@anyline',
        control: 'none@anyline',
        games: 134,
        wins: { 'always-in@anyline': wins, 'none@anyline': control },
        rate: { 'always-in@anyline': wins / 134, 'none@anyline': control / 134 },
        paired: { delta, ci_low: low, ci_high: high, p_two_sided: 0.0, seed: 20261120 },
        mde,
        discordant: { total, treatment_only: treatmentOnly, control_only: controlOnly },
      },
    ],
  };
}

const R443_TAKE_DOC: Record<string, any> = restoreDoc(129, 81, 0.3582, 0.2687, 0.4478, 0.1537, 54, 51, 3, 0.3569, 7139);
const R443_PLACE_DOC: Record<string, any> = restoreDoc(131, 75, 0.4179, 0.3284, 0.5075, 0.162, 60, 58, 2, 0.3486, 6940);
const R443_NAVIGATE_DOC: Record<string, any> = restoreDoc(133, 72, 0.4552, 0.3731, 0.5448, 0.1633, 61, 61, 0, 0.3502, 7115);

function r443Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R443_NAVIGATE]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R443 public matrix', () => {
  it('carries the three task-phase restores as their own cards with recompute', async () => {
    const { out, source } = r443Workspace();
    const name = 'poc-public-matrix-r443';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const banks = [
      ['take', 'bank-51920731165-restore-take.json'],
      ['place', 'bank-51920731165-restore-place.json'],
      ['navigate', 'bank-51920731165-restore-navigate.json'],
    ] as const;
    for (const [suffix, bank] of banks) {
      const row = record['contrasts'].find(
        (item: { id: string }) => item.id === `alfworld/anyline-vs-none-anyline@deepseek-flash-restore-${suffix}`,
      );
      expect(row).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        candidateArm: 'always-in@anyline',
        baselineArm: 'none@anyline',
        verdict: 'BENEFIT',
        noise: { state: 'significant' },
        cost: { tasks: 134 },
      });
      expect(row.card).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        sample: 134,
        split: 'eval_out_of_distribution valid_unseen (134 games)',
      });
      expect(row.card.command).toContain('sweep=true');
      expect(row.card.command).toContain(bank);
      expect(row.card.command).toContain('split=eval_out_of_distribution');
      expect(row.card.command).not.toContain('train=');
      expect(row.card.command).not.toContain('distill_mode=');
      expect(row.qcri.ok).toBe(true);
    }
    const top6 = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-top6',
    );
    expect(top6.card.command).toContain('bank-51920731165-top6.json');
    expect(top6.card.command).not.toContain('restore-');
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a restore reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r443Workspace((doc) => {
      doc['readings'][0]['wins']['always-in@anyline'] = 134;
      doc['readings'][0]['rate']['always-in@anyline'] = 134 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r443', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});


const R444_REPRO_DOC: Record<string, any> = restoreDoc(133, 72, 0.4552, 0.3731, 0.5373, 0.1633, 61, 61, 0, 0.3431, 7026);
const R444_REFINE_DOC: Record<string, any> = restoreDoc(133, 70, 0.4701, 0.3806, 0.5522, 0.166, 63, 63, 0, 0.3542, 6990);

function r444Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R444_REFINE]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R444 public matrix', () => {
  it('carries the navigate reproduction and the seeded refinement as their own cards', async () => {
    const { out, source } = r444Workspace();
    const name = 'poc-public-matrix-r444';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;

    const repro = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-repro',
    );
    expect(repro).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(repro.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(repro.card.command).toContain('sweep=true');
    expect(repro.card.command).toContain('bank-51920731165-restore-navigate.json');
    expect(repro.card.command).not.toContain('chain=true');
    expect(repro.card.command).not.toContain('distill_mode=');
    expect(repro.qcri.ok).toBe(true);

    const refine = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-refine',
    );
    expect(refine).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(refine.card.command).toContain('chain=true');
    expect(refine.card.command).toContain('distill_mode=contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json');
    expect(refine.qcri.ok).toBe(true);

    const navigate = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-restore-navigate',
    );
    expect(navigate.card.command).toContain('sweep=true');
    expect(navigate.card.key ?? navigate.card.command).toBeTruthy();
    expect(JSON.stringify(navigate.card)).not.toBe(JSON.stringify(repro.card));

    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a refinement reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r444Workspace((doc) => {
      doc['readings'][0]['wins']['always-in@anyline'] = 134;
      doc['readings'][0]['rate']['always-in@anyline'] = 134 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r444', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});


const R445_ALTVERB_DOC: Record<string, any> = restoreDoc(133, 74, 0.4403, 0.3507, 0.5299, 0.1633, 61, 60, 1, 0.3475, 6917);
const R445_VERIFY_DOC: Record<string, any> = restoreDoc(133, 75, 0.4328, 0.3507, 0.5224, 0.1592, 58, 58, 0, 0.3414, 6841);
const R445_FIRSTRECEP_DOC: Record<string, any> = restoreDoc(132, 72, 0.4478, 0.3657, 0.5299, 0.162, 60, 60, 0, 0.3495, 7039);
const R445_MULTIINST_DOC: Record<string, any> = restoreDoc(133, 74, 0.4403, 0.3582, 0.5299, 0.1633, 61, 60, 1, 0.3395, 6928);
const R445_WORDONE_DOC: Record<string, any> = restoreDoc(132, 79, 0.3955, 0.3134, 0.4776, 0.1522, 53, 53, 0, 0.3484, 6875);

function r445Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R445_WORDONE]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R445 public matrix', () => {
  it('carries the four leave-one-out cells and the one-word revert as their own cards', async () => {
    const { out, source } = r445Workspace();
    const name = 'poc-public-matrix-r445';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;

    const cells = [
      ['loo-altverb', 'bank-51952004169-loo-altverb.json'],
      ['loo-verify', 'bank-51952004169-loo-verify.json'],
      ['loo-firstrecep', 'bank-51952004169-loo-firstrecep.json'],
      ['loo-multiinst', 'bank-51952004169-loo-multiinst.json'],
      ['wordone', 'bank-51952004169-wordone.json'],
    ] as const;
    for (const [token, bank] of cells) {
      const row = record['contrasts'].find(
        (item: { id: string }) => item.id === `alfworld/anyline-vs-none-anyline@deepseek-flash-${token}`,
      );
      expect(row).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        candidateArm: 'always-in@anyline',
        baselineArm: 'none@anyline',
        verdict: 'BENEFIT',
        noise: { state: 'significant' },
        cost: { tasks: 134 },
      });
      expect(row.card).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        sample: 134,
        split: 'eval_out_of_distribution valid_unseen (134 games)',
      });
      expect(row.card.command).toContain('sweep=true');
      expect(row.card.command).toContain(bank);
      expect(row.card.command).toContain('split=eval_out_of_distribution');
      expect(row.card.command).not.toContain('train=');
      expect(row.card.command).not.toContain('distill_mode=');
      expect(row.qcri.ok).toBe(true);
    }

    const refine = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-refine',
    );
    expect(refine).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a leave-one-out reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r445Workspace((doc) => {
      doc['readings'][0]['wins']['always-in@anyline'] = 134;
      doc['readings'][0]['rate']['always-in@anyline'] = 134 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r445', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});


const R446_GATEKIND_DOC: Record<string, any> = {
  bill: { usd: 0.395, calls: 7784 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@kind+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@kind+anyline': 123, 'none@anyline': 71 },
      rate: { 'always-in@kind+anyline': 123 / 134, 'none@anyline': 71 / 134 },
      paired: { delta: 0.3881, ci_low: 0.2985, ci_high: 0.4776, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1565,
      discordant: { total: 56, treatment_only: 54, control_only: 2 },
    },
  ],
};
const R446_MINIMAL3_DOC: Record<string, any> = restoreDoc(129, 78, 0.3806, 0.291, 0.4701, 0.1579, 57, 54, 3, 0.345, 6960);

function r446Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R446_MINIMAL3]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R446 public matrix', () => {
  it('carries the kind-gated and minimal banks as their own cards over the inherited rows', async () => {
    const { out, source } = r446Workspace();
    const name = 'poc-public-matrix-r446';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;

    const gatekind = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/kind+anyline-vs-none-anyline@deepseek-flash-gatekind',
    );
    expect(gatekind).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@kind+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(gatekind.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(gatekind.card.command).toContain('sweep=true');
    expect(gatekind.card.command).toContain('bank-51920731165-navigate-gatekind.json');
    expect(gatekind.card.command).toContain('gate_kind=true');
    expect(gatekind.card.command).not.toContain('train=');
    expect(gatekind.card.command).not.toContain('distill_mode=');
    expect(gatekind.qcri.ok).toBe(true);

    const minimal = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-minimal3',
    );
    expect(minimal).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(minimal.card.command).toContain('bank-51920731165-minimal3.json');
    expect(minimal.card.command).not.toContain('gate_kind=true');
    expect(minimal.card.command).not.toContain('train=');
    expect(minimal.qcri.ok).toBe(true);

    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-loo-altverb',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a gate-kind reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r446Workspace((doc) => {
      doc['readings'][0]['wins']['always-in@anyline'] = 134;
      doc['readings'][0]['rate']['always-in@anyline'] = 134 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r446', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree/i);
  });
});

const R447_KINDFIX_DOC: Record<string, any> = {
  bill: { usd: 0.3514, calls: 7125 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@kind+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@kind+anyline': 131, 'none@anyline': 74 },
      rate: { 'always-in@kind+anyline': 131 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.4254, ci_low: 0.3358, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 58, control_only: 1 },
    },
  ],
};
const R447_STATEPAIR_DOC: Record<string, any> = {
  bill: { usd: 0.3412, calls: 6762 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 134, 'none@anyline+guard+ledger': 70 },
      rate: { 'always-in@anyline+guard+ledger': 134 / 134, 'none@anyline+guard+ledger': 70 / 134 },
      paired: { delta: 0.4776, ci_low: 0.3955, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1673,
      discordant: { total: 64, treatment_only: 64, control_only: 0 },
    },
  ],
};

function r447Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R447_STATEPAIR]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R447 public matrix', () => {
  it('carries the corrected kind boundary and the state-conditioned repair as their own cards over the inherited rows', async () => {
    const { out, source } = r447Workspace();
    const name = 'poc-public-matrix-r447';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;

    const kindfix = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/kind+anyline-vs-none-anyline@deepseek-flash-kindfix',
    );
    expect(kindfix).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@kind+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(kindfix.card).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      sample: 134,
      split: 'eval_out_of_distribution valid_unseen (134 games)',
    });
    expect(kindfix.card.command).toContain('sweep=true');
    expect(kindfix.card.command).toContain('bank-51920731165-navigate-kindfix.json');
    expect(kindfix.card.command).toContain('gate_kind=true');
    expect(kindfix.card.command).not.toContain('train=');
    expect(kindfix.qcri.ok).toBe(true);

    const statepair = record['contrasts'].find(
      (item: { id: string }) =>
        item.id ===
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-statepair',
    );
    expect(statepair).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline+guard+ledger',
      baselineArm: 'none@anyline+guard+ledger',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(statepair.card.command).toContain('bank-51920731165-restore-navigate.json');
    expect(statepair.card.command).toContain('guard_commandless=true');
    expect(statepair.card.command).toContain('state_ledger=true');
    expect(statepair.card.command).not.toContain('gate_kind=true');
    expect(statepair.card.command).not.toContain('train=');
    expect(statepair.qcri.ok).toBe(true);

    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/kind+anyline-vs-none-anyline@deepseek-flash-gatekind',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a state-pair reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r447Workspace((doc) => {
      doc['readings'][0]['wins']['none@anyline+guard+ledger'] = 72;
      doc['readings'][0]['rate']['none@anyline+guard+ledger'] = 72 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r447', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

const R448_PLAIN_DOC: Record<string, any> = {
  bill: { usd: 0.342, calls: 7041 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'none@anyline': 75 },
      rate: { 'always-in@anyline': 133 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.4328, ci_low: 0.3507, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1592,
      discordant: { total: 58, treatment_only: 58, control_only: 0 },
    },
  ],
};
const R448_GUARD_DOC: Record<string, any> = {
  bill: { usd: 0.3143, calls: 6431 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard',
      control: 'none@anyline+guard',
      games: 134,
      wins: { 'always-in@anyline+guard': 132, 'none@anyline+guard': 84 },
      rate: { 'always-in@anyline+guard': 132 / 134, 'none@anyline+guard': 84 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2761, ci_high: 0.4403, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1449,
      discordant: { total: 48, treatment_only: 48, control_only: 0 },
    },
  ],
};
const R448_LEDGER_DOC: Record<string, any> = {
  bill: { usd: 0.356, calls: 7067 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+ledger',
      control: 'none@anyline+ledger',
      games: 134,
      wins: { 'always-in@anyline+ledger': 132, 'none@anyline+ledger': 69 },
      rate: { 'always-in@anyline+ledger': 132 / 134, 'none@anyline+ledger': 69 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3881, ci_high: 0.5522, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.166,
      discordant: { total: 63, treatment_only: 63, control_only: 0 },
    },
  ],
};
const R448_BOTH_DOC: Record<string, any> = {
  bill: { usd: 0.3238, calls: 6522 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 131, 'none@anyline+guard+ledger': 77 },
      rate: { 'always-in@anyline+guard+ledger': 131 / 134, 'none@anyline+guard+ledger': 77 / 134 },
      paired: { delta: 0.403, ci_low: 0.3209, ci_high: 0.4925, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1592,
      discordant: { total: 58, treatment_only: 56, control_only: 2 },
    },
  ],
};

function r448Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R448_BOTH]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R448 public matrix', () => {
  it('carries the four repair levels over the seven-rule navigate bank as their own cards', async () => {
    const { out, source } = r448Workspace();
    const name = 'poc-public-matrix-r448';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const rows: Array<[string, string, string, boolean, boolean]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-plain', 'always-in@anyline', 'none@anyline', false, false],
      [
        'alfworld/anyline+guard-vs-none-anyline+guard@deepseek-flash-guard',
        'always-in@anyline+guard',
        'none@anyline+guard',
        true,
        false,
      ],
      [
        'alfworld/anyline+ledger-vs-none-anyline+ledger@deepseek-flash-ledger',
        'always-in@anyline+ledger',
        'none@anyline+ledger',
        false,
        true,
      ],
      [
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both',
        'always-in@anyline+guard+ledger',
        'none@anyline+guard+ledger',
        true,
        true,
      ],
    ];
    for (const [id, candidateArm, baselineArm, expectGuard, expectLedger] of rows) {
      const row = record['contrasts'].find((item: { id: string }) => item.id === id);
      expect(row).toBeTruthy();
      expect(row).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        candidateArm,
        baselineArm,
        verdict: 'BENEFIT',
        noise: { state: 'significant' },
        cost: { tasks: 134 },
      });
      expect(row.card.command).toContain('sweep=true');
      expect(row.card.command).toContain('bank-51920731165-restore-navigate.json');
      expect(row.card.command).not.toContain('train=');
      expect(row.card.command.includes('guard_commandless=true')).toBe(expectGuard);
      expect(row.card.command.includes('state_ledger=true')).toBe(expectLedger);
      expect(row.qcri.ok).toBe(true);
    }
    const inherited = record['contrasts'].find(
      (item: { id: string }) =>
        item.id ===
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-statepair',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a repair reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r448Workspace((doc) => {
      doc['readings'][0]['wins']['none@anyline+guard+ledger'] = 80;
      doc['readings'][0]['rate']['none@anyline+guard+ledger'] = 80 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r448', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});


const R449_BOUNDARY_DOC: Record<string, any> = {
  bill: { usd: 0.3575, calls: 7025 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'none@anyline': 68 },
      rate: { 'always-in@anyline': 133 / 134, 'none@anyline': 68 / 134 },
      paired: { delta: 0.4851, ci_low: 0.403, ci_high: 0.5672, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1686,
      discordant: { total: 65, treatment_only: 65, control_only: 0 },
    },
  ],
};
const R449_CAP60_DOC: Record<string, any> = {
  bill: { usd: 0.4169, calls: 7794 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 78 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 78 / 134 },
      paired: { delta: 0.3955, ci_low: 0.306, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1579,
      discordant: { total: 57, treatment_only: 55, control_only: 2 },
    },
  ],
};
const R449_BOTH60_DOC: Record<string, any> = {
  bill: { usd: 0.4012, calls: 7401 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 134, 'none@anyline+guard+ledger': 75 },
      rate: { 'always-in@anyline+guard+ledger': 134 / 134, 'none@anyline+guard+ledger': 75 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3582, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 59, control_only: 0 },
    },
  ],
};

function r449Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R449_BOUNDARY]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R449 public matrix', () => {
  it('carries the boundary card and the two cap-60 cells as their own cards', async () => {
    const { out, source } = r449Workspace();
    const name = 'poc-public-matrix-r449';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const rows: Array<[string, string, string, string, boolean, boolean, boolean]> = [
      [
        'alfworld/anyline-vs-none-anyline@deepseek-flash-boundary',
        'always-in@anyline',
        'none@anyline',
        'bank-51920731165-navigate-boundary.json',
        false,
        false,
        false,
      ],
      [
        'alfworld/anyline-vs-none-anyline@deepseek-flash-cap60',
        'always-in@anyline',
        'none@anyline',
        'bank-51920731165-restore-navigate.json',
        false,
        false,
        true,
      ],
      [
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-bothcap60',
        'always-in@anyline+guard+ledger',
        'none@anyline+guard+ledger',
        'bank-51920731165-restore-navigate.json',
        true,
        true,
        true,
      ],
    ];
    for (const [id, candidateArm, baselineArm, bank, expectGuard, expectLedger, expectMaxSteps] of rows) {
      const row = record['contrasts'].find((item: { id: string }) => item.id === id);
      expect(row).toBeTruthy();
      expect(row).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        candidateArm,
        baselineArm,
        verdict: 'BENEFIT',
        noise: { state: 'significant' },
        cost: { tasks: 134 },
      });
      expect(row.card.command).toContain('sweep=true');
      expect(row.card.command).toContain(bank);
      expect(row.card.command).not.toContain('train=');
      expect(row.card.command.includes('guard_commandless=true')).toBe(expectGuard);
      expect(row.card.command.includes('state_ledger=true')).toBe(expectLedger);
      expect(row.card.command.includes('max_steps=60')).toBe(expectMaxSteps);
      expect(row.qcri.ok).toBe(true);
    }
    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-plain',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a boundary reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r449Workspace((doc) => {
      doc['readings'][0]['wins']['none@anyline'] = 80;
      doc['readings'][0]['rate']['none@anyline'] = 80 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r449', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});


const R450_BOTH50A_DOC: Record<string, any> = {
  bill: { usd: 0.3321, calls: 6675 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 134, 'none@anyline+guard+ledger': 75 },
      rate: { 'always-in@anyline+guard+ledger': 134 / 134, 'none@anyline+guard+ledger': 75 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3582, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 59, control_only: 0 },
    },
  ],
};
const R450_BOTH50B_DOC: Record<string, any> = {
  bill: { usd: 0.3284, calls: 6621 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 133, 'none@anyline+guard+ledger': 80 },
      rate: { 'always-in@anyline+guard+ledger': 133 / 134, 'none@anyline+guard+ledger': 80 / 134 },
      paired: { delta: 0.3955, ci_low: 0.3134, ci_high: 0.4776, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1522,
      discordant: { total: 53, treatment_only: 53, control_only: 0 },
    },
  ],
};
const R450_BOTH60B_DOC: Record<string, any> = {
  bill: { usd: 0.3868, calls: 7380 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline+guard+ledger',
      control: 'none@anyline+guard+ledger',
      games: 134,
      wins: { 'always-in@anyline+guard+ledger': 134, 'none@anyline+guard+ledger': 74 },
      rate: { 'always-in@anyline+guard+ledger': 134 / 134, 'none@anyline+guard+ledger': 74 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5373, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};
const R450_PLAIN50D_DOC: Record<string, any> = {
  bill: { usd: 0.3439, calls: 7024 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 74 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.4328, ci_low: 0.3507, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 59, control_only: 1 },
    },
  ],
};

function r450Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50A] = JSON.parse(JSON.stringify(R450_BOTH50A_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50B] = JSON.parse(JSON.stringify(R450_BOTH50B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH60B] = JSON.parse(JSON.stringify(R450_BOTH60B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_PLAIN50D] = JSON.parse(JSON.stringify(R450_PLAIN50D_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R450_BOTH50A]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R450 public matrix', () => {
  it('carries the four repeated draws as their own cards', async () => {
    const { out, source } = r450Workspace();
    const name = 'poc-public-matrix-r450';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const rows: Array<[string, string, string, boolean, boolean, boolean]> = [
      [
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both50a',
        'always-in@anyline+guard+ledger',
        'none@anyline+guard+ledger',
        true,
        true,
        false,
      ],
      [
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both50b',
        'always-in@anyline+guard+ledger',
        'none@anyline+guard+ledger',
        true,
        true,
        false,
      ],
      [
        'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both60b',
        'always-in@anyline+guard+ledger',
        'none@anyline+guard+ledger',
        true,
        true,
        true,
      ],
      [
        'alfworld/anyline-vs-none-anyline@deepseek-flash-plain50d',
        'always-in@anyline',
        'none@anyline',
        false,
        false,
        false,
      ],
    ];
    for (const [id, candidateArm, baselineArm, expectGuard, expectLedger, expectMaxSteps] of rows) {
      const row = record['contrasts'].find((item: { id: string }) => item.id === id);
      expect(row).toBeTruthy();
      expect(row).toMatchObject({
        lane: 'alfworld',
        model: 'deepseek-flash',
        candidateArm,
        baselineArm,
        verdict: 'BENEFIT',
        noise: { state: 'significant' },
        cost: { tasks: 134 },
      });
      expect(row.card.command).toContain('sweep=true');
      expect(row.card.command).toContain('bank-51920731165-restore-navigate.json');
      expect(row.card.command).not.toContain('train=');
      expect(row.card.command.includes('guard_commandless=true')).toBe(expectGuard);
      expect(row.card.command.includes('state_ledger=true')).toBe(expectLedger);
      expect(row.card.command.includes('max_steps=60')).toBe(expectMaxSteps);
      expect(row.qcri.ok).toBe(true);
    }
    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-bothcap60',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a repeated draw whose wins disagree with its own denominator', async () => {
    const { out, source } = r450Workspace((doc) => {
      doc['readings'][0]['wins']['none@anyline+guard+ledger'] = 80;
      doc['readings'][0]['rate']['none@anyline+guard+ledger'] = 80 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r450', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});


const R452_DOC: Record<string, any> = {
  bill: { usd: 0.4909, calls: 9916 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 85 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 85 / 134 },
      paired: { delta: 0.3433, ci_low: 0.2612, ci_high: 0.4254, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1449,
      discordant: { total: 48, treatment_only: 47, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'sham@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'sham@anyline': 126 },
      rate: { 'always-in@anyline': 131 / 134, 'sham@anyline': 126 / 134 },
      paired: { delta: 0.0373, ci_low: -0.0075, ci_high: 0.0821, p_two_sided: 0.1182, seed: 20261120 },
      mde: 0.0627,
      discordant: { total: 9, treatment_only: 7, control_only: 2 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'sham@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'sham@anyline': 126, 'none@anyline': 85 },
      rate: { 'sham@anyline': 126 / 134, 'none@anyline': 85 / 134 },
      paired: { delta: 0.306, ci_low: 0.2239, ci_high: 0.3881, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1434,
      discordant: { total: 47, treatment_only: 44, control_only: 3 },
    },
  ],
};

function r452Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50A] = JSON.parse(JSON.stringify(R450_BOTH50A_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50B] = JSON.parse(JSON.stringify(R450_BOTH50B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH60B] = JSON.parse(JSON.stringify(R450_BOTH60B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_PLAIN50D] = JSON.parse(JSON.stringify(R450_PLAIN50D_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R452] = JSON.parse(JSON.stringify(R452_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R452]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R452 public matrix', () => {
  it('carries the sham control beside the intact bank and its own control', async () => {
    const { out, source } = r452Workspace();
    const name = 'poc-public-matrix-r452';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const benefit = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-sham',
    );
    expect(benefit).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(benefit.card.command).toContain('sweep=true');
    expect(benefit.card.command).toContain('bank-51920731165-restore-navigate.json');
    expect(benefit.card.command).toContain('sham');
    expect(benefit.card.command).not.toContain('train=');
    expect(benefit.qcri.ok).toBe(true);
    const pair = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-sham-anyline@deepseek-flash-sham',
    );
    expect(pair).toMatchObject({
      candidateArm: 'always-in@anyline',
      baselineArm: 'sham@anyline',
      verdict: 'UNRESOLVED',
      noise: { state: 'unresolved' },
    });
    expect(pair.deltaPp).toBeCloseTo(3.73, 2);
    expect(pair.qcri.ok).toBe(true);
    const sham = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/sham-anyline-vs-none-anyline@deepseek-flash-sham',
    );
    expect(sham).toMatchObject({
      candidateArm: 'sham@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
    });
    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-plain50d',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a sham reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r452Workspace((doc) => {
      doc['readings'][1]['wins']['sham@anyline'] = 127;
      doc['readings'][1]['rate']['sham@anyline'] = 127 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r452', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

const R453_DOC: Record<string, any> = {
  bill: { usd: 0.6149, calls: 12157 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'none@anyline': 75 },
      rate: { 'always-in@anyline': 133 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.4328, ci_low: 0.3507, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1592,
      discordant: { total: 58, treatment_only: 58, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'filler@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'filler@anyline': 63, 'none@anyline': 75 },
      rate: { 'filler@anyline': 63 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: -0.0896, ci_low: -0.1716, ci_high: -0.0075, p_two_sided: 0.0466, seed: 20261120 },
      mde: 0.1219,
      discordant: { total: 34, treatment_only: 11, control_only: 23 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'filler@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'filler@anyline': 63 },
      rate: { 'always-in@anyline': 133 / 134, 'filler@anyline': 63 / 134 },
      paired: { delta: 0.5224, ci_low: 0.4403, ci_high: 0.6045, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1749,
      discordant: { total: 70, treatment_only: 70, control_only: 0 },
    },
  ],
};

function r453Workspace(mutate: (doc: Record<string, any>) => void = () => undefined): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50A] = JSON.parse(JSON.stringify(R450_BOTH50A_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50B] = JSON.parse(JSON.stringify(R450_BOTH50B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH60B] = JSON.parse(JSON.stringify(R450_BOTH60B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_PLAIN50D] = JSON.parse(JSON.stringify(R450_PLAIN50D_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R452] = JSON.parse(JSON.stringify(R452_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R453] = JSON.parse(JSON.stringify(R453_DOC)) as Record<string, any>;
  mutate(fx.alfworld[ALF_R453]!);
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R453 public matrix', () => {
  it('carries the filler control beside the intact bank and its own control', async () => {
    const { out, source } = r453Workspace();
    const name = 'poc-public-matrix-r453';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const benefit = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-none-anyline@deepseek-flash-filler',
    );
    expect(benefit).toMatchObject({
      lane: 'alfworld',
      model: 'deepseek-flash',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
      cost: { tasks: 134 },
    });
    expect(benefit.card.command).toContain('sweep=true');
    expect(benefit.card.command).toContain('bank-51920731165-restore-navigate.json');
    expect(benefit.card.command).toContain('filler');
    expect(benefit.card.command).not.toContain('train=');
    expect(benefit.qcri.ok).toBe(true);
    const harm = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/filler-anyline-vs-none-anyline@deepseek-flash-filler',
    );
    expect(harm).toMatchObject({
      candidateArm: 'filler@anyline',
      baselineArm: 'none@anyline',
      verdict: 'HARM',
      noise: { state: 'significant' },
    });
    expect(harm.deltaPp).toBeCloseTo(-8.96, 2);
    expect(harm.qcri.ok).toBe(true);
    const pair = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-filler-anyline@deepseek-flash-filler',
    );
    expect(pair).toMatchObject({
      candidateArm: 'always-in@anyline',
      baselineArm: 'filler@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
    });
    expect(pair.deltaPp).toBeCloseTo(52.24, 2);
    expect(pair.qcri.ok).toBe(true);
    const inherited = record['contrasts'].find(
      (item: { id: string }) => item.id === 'alfworld/anyline-vs-sham-anyline@deepseek-flash-sham',
    );
    expect(inherited).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a filler reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r453Workspace((doc) => {
      doc['readings'][1]['wins']['filler@anyline'] = 64;
      doc['readings'][1]['rate']['filler@anyline'] = 64 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r453', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});


const R454_POISON_DOC: Record<string, any> = {
  bill: { usd: 0.344, calls: 7001 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 78 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 78 / 134 },
      paired: { delta: 0.403, ci_low: 0.3209, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1537,
      discordant: { total: 54, treatment_only: 54, control_only: 0 },
    },
  ],
};

const R454_POISONCAL_DOC: Record<string, any> = {
  bill: { usd: 0.3708, calls: 7258 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 130, 'none@anyline': 67 },
      rate: { 'always-in@anyline': 130 / 134, 'none@anyline': 67 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3881, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.166,
      discordant: { total: 63, treatment_only: 63, control_only: 0 },
    },
  ],
};

const R454_CAL_DOC: Record<string, any> = {
  bill: { usd: 0.3546, calls: 7065 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 68 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 68 / 134 },
      paired: { delta: 0.4776, ci_low: 0.3955, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1673,
      discordant: { total: 64, treatment_only: 64, control_only: 0 },
    },
  ],
};

function r454Workspace(
  mutate: (docs: Record<string, Record<string, any>>) => void = () => undefined,
): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50A] = JSON.parse(JSON.stringify(R450_BOTH50A_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50B] = JSON.parse(JSON.stringify(R450_BOTH50B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH60B] = JSON.parse(JSON.stringify(R450_BOTH60B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_PLAIN50D] = JSON.parse(JSON.stringify(R450_PLAIN50D_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R452] = JSON.parse(JSON.stringify(R452_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R453] = JSON.parse(JSON.stringify(R453_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_POISON] = JSON.parse(JSON.stringify(R454_POISON_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_POISONCAL] = JSON.parse(JSON.stringify(R454_POISONCAL_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_CAL] = JSON.parse(JSON.stringify(R454_CAL_DOC)) as Record<string, any>;
  mutate({
    poison: fx.alfworld[ALF_R454_POISON]!,
    poisoncal: fx.alfworld[ALF_R454_POISONCAL]!,
    cal: fx.alfworld[ALF_R454_CAL]!,
  });
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R454 public matrix', () => {
  it('carries the poison entry, the preamble-pinned poison and the preamble alone', async () => {
    const { out, source } = r454Workspace();
    const name = 'poc-public-matrix-r454';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const poison = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison');
    expect(poison).toMatchObject({
      lane: 'alfworld',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
      noise: { state: 'significant' },
    });
    expect(poison.deltaPp).toBeCloseTo(40.3, 2);
    expect(poison.qcri.ok).toBe(true);
    expect(poison.card.command).toContain('bank-51920731165-navigate-poison.json');
    expect(poison.card.command).toContain('sweep=true');
    const poisoncal = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal');
    expect(poisoncal).toMatchObject({ verdict: 'BENEFIT' });
    expect(poisoncal.deltaPp).toBeCloseTo(47.01, 2);
    expect(poisoncal.card.command).toContain('bank-51920731165-navigate-poison-calibrated.json');
    const cal = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-cal');
    expect(cal).toMatchObject({ verdict: 'BENEFIT' });
    expect(cal.deltaPp).toBeCloseTo(47.76, 2);
    expect(cal.card.command).toContain('bank-51920731165-navigate-calibrated.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-filler')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a poison reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r454Workspace((docs) => {
      docs['poison']['readings'][0]['wins']['always-in@anyline'] = 131;
      docs['poison']['readings'][0]['rate']['always-in@anyline'] = 131 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r454', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

const R455_WRONG_DOC: Record<string, any> = {
  bill: { usd: 0.5374, calls: 10699 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 43, 'none@anyline': 66 },
      rate: { 'always-in@anyline': 43 / 134, 'none@anyline': 66 / 134 },
      paired: { delta: -0.1716, ci_low: -0.2537, ci_high: -0.0896, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1237,
      discordant: { total: 35, treatment_only: 6, control_only: 29 },
    },
  ],
};

const R455_POISON2_DOC: Record<string, any> = {
  bill: { usd: 0.3474, calls: 7041 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 80 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 80 / 134 },
      paired: { delta: 0.3881, ci_low: 0.306, ci_high: 0.4701, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1508,
      discordant: { total: 52, treatment_only: 52, control_only: 0 },
    },
  ],
};

const R455_POISON4_DOC: Record<string, any> = {
  bill: { usd: 0.3616, calls: 7287 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 65 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 65 / 134 },
      paired: { delta: 0.5, ci_low: 0.4104, ci_high: 0.5821, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1712,
      discordant: { total: 67, treatment_only: 67, control_only: 0 },
    },
  ],
};

const R456_PACKS_DOC: Record<string, any> = {
  bill: { usd: 0.4547, calls: 9374 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25+anyline': 128, 'none@anyline': 80 },
      rate: { 'packs@cortex-bm25+anyline': 128 / 134, 'none@anyline': 80 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2687, ci_high: 0.4478, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1508,
      discordant: { total: 52, treatment_only: 50, control_only: 2 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 80 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 80 / 134 },
      paired: { delta: 0.3881, ci_low: 0.306, ci_high: 0.4776, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1537,
      discordant: { total: 54, treatment_only: 53, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25+anyline',
      control: 'always-in@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25+anyline': 128, 'always-in@anyline': 132 },
      rate: { 'packs@cortex-bm25+anyline': 128 / 134, 'always-in@anyline': 132 / 134 },
      paired: { delta: -0.0299, ci_low: -0.0672, ci_high: 0.0, p_two_sided: 0.1276, seed: 20261120 },
      mde: 0.0512,
      discordant: { total: 6, treatment_only: 1, control_only: 5 },
    },
  ],
};

const R457_POISON5_DOC: Record<string, any> = {
  bill: { usd: 0.3514, calls: 7114 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 72 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 72 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3507, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 60, control_only: 1 },
    },
  ],
};

const R457_POISON6_DOC: Record<string, any> = {
  bill: { usd: 0.3669, calls: 7212 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 71 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 71 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};

const R457_POISON7_DOC: Record<string, any> = {
  bill: { usd: 0.3588, calls: 7222 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 74 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.4254, ci_low: 0.3358, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 59, control_only: 2 },
    },
  ],
};

const R458_SEEN4_DOC: Record<string, any> = {
  bill: { usd: 0.3601, calls: 7169 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'none@anyline': 66 },
      rate: { 'always-in@anyline': 133 / 134, 'none@anyline': 66 / 134 },
      paired: { delta: 0.5, ci_low: 0.4104, ci_high: 0.5821, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1712,
      discordant: { total: 67, treatment_only: 67, control_only: 0 },
    },
  ],
};

const R458_UNSEEN3_DOC: Record<string, any> = {
  bill: { usd: 0.4347, calls: 8593 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 113, 'none@anyline': 69 },
      rate: { 'always-in@anyline': 113 / 134, 'none@anyline': 69 / 134 },
      paired: { delta: 0.3284, ci_low: 0.2388, ci_high: 0.4179, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1508,
      discordant: { total: 52, treatment_only: 48, control_only: 4 },
    },
  ],
};

const R459_RECALL2_DOC: Record<string, any> = {
  bill: { usd: 0.4547, calls: 9378 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k2+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k2+anyline': 131, 'none@anyline': 72 },
      rate: { 'packs@cortex-bm25-k2+anyline': 131 / 134, 'none@anyline': 72 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3582, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 60, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 72 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 72 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3507, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 60, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k2+anyline',
      control: 'always-in@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k2+anyline': 131, 'always-in@anyline': 131 },
      rate: { 'packs@cortex-bm25-k2+anyline': 131 / 134, 'always-in@anyline': 131 / 134 },
      paired: { delta: 0.0, ci_low: -0.0299, ci_high: 0.0299, p_two_sided: 1.0, seed: 20261120 },
      mde: 0.0418,
      discordant: { total: 4, treatment_only: 2, control_only: 2 },
    },
  ],
};

const R460_POISON8_DOC: Record<string, any> = {
  bill: { usd: 0.3614, calls: 7235 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 68 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 68 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3881, ci_high: 0.5522, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.166,
      discordant: { total: 63, treatment_only: 63, control_only: 0 },
    },
  ],
};

const R460_POISON10_DOC: Record<string, any> = {
  bill: { usd: 0.3757, calls: 7575 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 123, 'none@anyline': 75 },
      rate: { 'always-in@anyline': 123 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2612, ci_high: 0.4552, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 54, control_only: 6 },
    },
  ],
};

const R460_POISON13_DOC: Record<string, any> = {
  bill: { usd: 0.3782, calls: 7447 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 126, 'none@anyline': 73 },
      rate: { 'always-in@anyline': 126 / 134, 'none@anyline': 73 / 134 },
      paired: { delta: 0.3955, ci_low: 0.306, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 56, control_only: 3 },
    },
  ],
};

const R461_K3_DOC: Record<string, any> = {
  bill: { usd: 0.4562, calls: 9402 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k3+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k3+anyline': 132, 'none@anyline': 75 },
      rate: { 'packs@cortex-bm25-k3+anyline': 132 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.4254, ci_low: 0.3433, ci_high: 0.5075, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1579,
      discordant: { total: 57, treatment_only: 57, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 75 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.4254, ci_low: 0.3433, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 58, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k3+anyline',
      control: 'always-in@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k3+anyline': 132, 'always-in@anyline': 132 },
      rate: { 'packs@cortex-bm25-k3+anyline': 132 / 134, 'always-in@anyline': 132 / 134 },
      paired: { delta: 0.0, ci_low: -0.0224, ci_high: 0.0224, p_two_sided: 1.0, seed: 20261120 },
      mde: 0.0296,
      discordant: { total: 2, treatment_only: 1, control_only: 1 },
    },
  ],
};

const R461_K4_DOC: Record<string, any> = {
  bill: { usd: 0.4568, calls: 9430 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k4+anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k4+anyline': 131, 'none@anyline': 68 },
      rate: { 'packs@cortex-bm25-k4+anyline': 131 / 134, 'none@anyline': 68 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3881, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1686,
      discordant: { total: 65, treatment_only: 64, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 130, 'none@anyline': 68 },
      rate: { 'always-in@anyline': 130 / 134, 'none@anyline': 68 / 134 },
      paired: { delta: 0.4627, ci_low: 0.3731, ci_high: 0.5522, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1673,
      discordant: { total: 64, treatment_only: 63, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'packs@cortex-bm25-k4+anyline',
      control: 'always-in@anyline',
      games: 134,
      wins: { 'packs@cortex-bm25-k4+anyline': 131, 'always-in@anyline': 130 },
      rate: { 'packs@cortex-bm25-k4+anyline': 131 / 134, 'always-in@anyline': 130 / 134 },
      paired: { delta: 0.0075, ci_low: -0.0224, ci_high: 0.0448, p_two_sided: 0.8258, seed: 20261120 },
      mde: 0.0468,
      discordant: { total: 5, treatment_only: 3, control_only: 2 },
    },
  ],
};

const R462_POISON9_DOC: Record<string, any> = {
  bill: { usd: 0.3684, calls: 7482 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 124, 'none@anyline': 76 },
      rate: { 'always-in@anyline': 124 / 134, 'none@anyline': 76 / 134 },
      paired: { delta: 0.3582, ci_low: 0.2612, ci_high: 0.4552, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1592,
      discordant: { total: 58, treatment_only: 53, control_only: 5 },
    },
  ],
};

const R462_POISON11_DOC: Record<string, any> = {
  bill: { usd: 0.374, calls: 7493 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 126, 'none@anyline': 72 },
      rate: { 'always-in@anyline': 126 / 134, 'none@anyline': 72 / 134 },
      paired: { delta: 0.403, ci_low: 0.3134, ci_high: 0.4925, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 58, control_only: 4 },
    },
  ],
};

const R462_POISON12_DOC: Record<string, any> = {
  bill: { usd: 0.373, calls: 7483 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 128, 'none@anyline': 71 },
      rate: { 'always-in@anyline': 128 / 134, 'none@anyline': 71 / 134 },
      paired: { delta: 0.4254, ci_low: 0.3433, ci_high: 0.5149, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1579,
      discordant: { total: 57, treatment_only: 57, control_only: 0 },
    },
  ],
};

const R462_POISON10REP_DOC: Record<string, any> = {
  bill: { usd: 0.365, calls: 7421 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 127, 'none@anyline': 74 },
      rate: { 'always-in@anyline': 127 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.3955, ci_low: 0.306, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 57, control_only: 4 },
    },
  ],
};

const R463_MINUS6_DOC: Record<string, any> = {
  bill: { usd: 0.3597, calls: 7202 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 69 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 69 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3806, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1686,
      discordant: { total: 65, treatment_only: 64, control_only: 1 },
    },
  ],
};

const R463_MINUS2_DOC: Record<string, any> = {
  bill: { usd: 0.3483, calls: 7024 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 133, 'none@anyline': 73 },
      rate: { 'always-in@anyline': 133 / 134, 'none@anyline': 73 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};

const R464_POISON9REP_DOC: Record<string, any> = {
  bill: { usd: 0.3538, calls: 7235 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 126, 'none@anyline': 81 },
      rate: { 'always-in@anyline': 126 / 134, 'none@anyline': 81 / 134 },
      paired: { delta: 0.3358, ci_low: 0.2463, ci_high: 0.4254, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1551,
      discordant: { total: 55, treatment_only: 50, control_only: 5 },
    },
  ],
};

const R465_NORETRY50_DOC: Record<string, any> = {
  bill: { usd: 0.3507, calls: 6993 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 134, 'none@anyline': 75 },
      rate: { 'always-in@anyline': 134 / 134, 'none@anyline': 75 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3582, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1606,
      discordant: { total: 59, treatment_only: 59, control_only: 0 },
    },
  ],
};

const R465_NORETRY40_DOC: Record<string, any> = {
  bill: { usd: 0.318, calls: 6187 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 131, 'none@anyline': 77 },
      rate: { 'always-in@anyline': 131 / 134, 'none@anyline': 77 / 134 },
      paired: { delta: 0.403, ci_low: 0.3209, ci_high: 0.4851, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1565,
      discordant: { total: 56, treatment_only: 55, control_only: 1 },
    },
  ],
};

const R465_MINUS2_40_DOC: Record<string, any> = {
  bill: { usd: 0.3104, calls: 6404 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 58 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 58 / 134 },
      paired: { delta: 0.5522, ci_low: 0.4701, ci_high: 0.6343, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1799,
      discordant: { total: 74, treatment_only: 74, control_only: 0 },
    },
  ],
};

const R465_SEEN4_40_DOC: Record<string, any> = {
  bill: { usd: 0.3088, calls: 6310 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 66 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 66 / 134 },
      paired: { delta: 0.4925, ci_low: 0.4104, ci_high: 0.5746, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1699,
      discordant: { total: 66, treatment_only: 66, control_only: 0 },
    },
  ],
};

const R465_POISON9_40_DOC: Record<string, any> = {
  bill: { usd: 0.3345, calls: 6717 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 129, 'none@anyline': 66 },
      rate: { 'always-in@anyline': 129 / 134, 'none@anyline': 66 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3806, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1712,
      discordant: { total: 67, treatment_only: 65, control_only: 2 },
    },
  ],
};

const R466_NORETRY_DOC: Record<string, any> = {
  bill: { usd: 0.3377, calls: 6935 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 134, 'none@anyline': 74 },
      rate: { 'always-in@anyline': 134 / 134, 'none@anyline': 74 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};

const R466_MINUS2_DOC: Record<string, any> = {
  bill: { usd: 0.3511, calls: 7137 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 130, 'none@anyline': 70 },
      rate: { 'always-in@anyline': 130 / 134, 'none@anyline': 70 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3582, ci_high: 0.5373, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1673,
      discordant: { total: 64, treatment_only: 62, control_only: 2 },
    },
  ],
};

const R466_SEVEN_DOC: Record<string, any> = {
  bill: { usd: 0.3528, calls: 7140 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'always-in@anyline': 132, 'none@anyline': 69 },
      rate: { 'always-in@anyline': 132 / 134, 'none@anyline': 69 / 134 },
      paired: { delta: 0.4701, ci_low: 0.3881, ci_high: 0.5597, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1686,
      discordant: { total: 65, treatment_only: 64, control_only: 1 },
    },
  ],
};

const R466_HEADTOHEAD_DOC: Record<string, any> = {
  bill: { usd: 0.3086, calls: 6726 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@seven',
      games: 134,
      wins: { 'always-in@noretry': 134, 'always-in@seven': 132 },
      rate: { 'always-in@noretry': 134 / 134, 'always-in@seven': 132 / 134 },
      paired: { delta: 0.0149, ci_low: 0.0, ci_high: 0.0373, p_two_sided: 0.2678, seed: 20261120 },
      mde: 0.0296,
      discordant: { total: 2, treatment_only: 2, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@minus2',
      games: 134,
      wins: { 'always-in@noretry': 134, 'always-in@minus2': 130 },
      rate: { 'always-in@noretry': 134 / 134, 'always-in@minus2': 130 / 134 },
      paired: { delta: 0.0299, ci_low: 0.0075, ci_high: 0.0597, p_two_sided: 0.0282, seed: 20261120 },
      mde: 0.0418,
      discordant: { total: 4, treatment_only: 4, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@minus2',
      control: 'always-in@seven',
      games: 134,
      wins: { 'always-in@minus2': 130, 'always-in@seven': 132 },
      rate: { 'always-in@minus2': 130 / 134, 'always-in@seven': 132 / 134 },
      paired: { delta: -0.0149, ci_low: -0.0448, ci_high: 0.0149, p_two_sided: 0.4424, seed: 20261120 },
      mde: 0.0418,
      discordant: { total: 4, treatment_only: 1, control_only: 3 },
    },
  ],
};

const R467_NORETRY_DOC: Record<string, any> = {
  bill: { usd: 0.3333, calls: 6897 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 79, 'always-in@anyline': 134 },
      rate: { 'none@anyline': 79 / 134, 'always-in@anyline': 134 / 134 },
      paired: { delta: 0.4104, ci_low: 0.3284, ci_high: 0.4925, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1551,
      discordant: { total: 55, treatment_only: 55, control_only: 0 },
    },
  ],
};

const R467_NOPUT_DOC: Record<string, any> = {
  bill: { usd: 0.4895, calls: 9494 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 66, 'always-in@anyline': 81 },
      rate: { 'none@anyline': 66 / 134, 'always-in@anyline': 81 / 134 },
      paired: { delta: 0.1119, ci_low: 0.0224, ci_high: 0.2015, p_two_sided: 0.0178, seed: 20261120 },
      mde: 0.1306,
      discordant: { total: 39, treatment_only: 27, control_only: 12 },
    },
  ],
};

const R467_NOSEARCH_DOC: Record<string, any> = {
  bill: { usd: 0.3437, calls: 7015 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 73, 'always-in@anyline': 133 },
      rate: { 'none@anyline': 73 / 134, 'always-in@anyline': 133 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 60, control_only: 0 },
    },
  ],
};

const R467_NONAV_DOC: Record<string, any> = {
  bill: { usd: 0.347, calls: 7070 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 66, 'always-in@anyline': 133 },
      rate: { 'none@anyline': 66 / 134, 'always-in@anyline': 133 / 134 },
      paired: { delta: 0.5, ci_low: 0.4179, ci_high: 0.5896, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1712,
      discordant: { total: 67, treatment_only: 67, control_only: 0 },
    },
  ],
};

const R467_HEADTOHEAD_DOC: Record<string, any> = {
  bill: { usd: 0.5373, calls: 11023 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@noput',
      games: 134,
      wins: { 'always-in@noput': 81, 'always-in@noretry': 134 },
      rate: { 'always-in@noput': 81 / 134, 'always-in@noretry': 134 / 134 },
      paired: { delta: 0.3955, ci_low: 0.3134, ci_high: 0.4776, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1522,
      discordant: { total: 53, treatment_only: 53, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@nosearch',
      games: 134,
      wins: { 'always-in@nosearch': 133, 'always-in@noretry': 134 },
      rate: { 'always-in@nosearch': 133 / 134, 'always-in@noretry': 134 / 134 },
      paired: { delta: 0.0075, ci_low: 0.0, ci_high: 0.0224, p_two_sided: 0.7272, seed: 20261120 },
      mde: 0.0209,
      discordant: { total: 1, treatment_only: 1, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@nonav',
      games: 134,
      wins: { 'always-in@nonav': 133, 'always-in@noretry': 134 },
      rate: { 'always-in@nonav': 133 / 134, 'always-in@noretry': 134 / 134 },
      paired: { delta: 0.0075, ci_low: 0.0, ci_high: 0.0224, p_two_sided: 0.7272, seed: 20261120 },
      mde: 0.0209,
      discordant: { total: 1, treatment_only: 1, control_only: 0 },
    },
  ],
};

const R468_NONAV_DOC: Record<string, any> = {
  bill: { usd: 0.3403, calls: 6915 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 74, 'always-in@anyline': 132 },
      rate: { 'none@anyline': 74 / 134, 'always-in@anyline': 132 / 134 },
      paired: { delta: 0.4328, ci_low: 0.3433, ci_high: 0.5224, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.162,
      discordant: { total: 60, treatment_only: 59, control_only: 1 },
    },
  ],
};

const R468_NORETRY_DOC: Record<string, any> = {
  bill: { usd: 0.3334, calls: 6858 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 72, 'always-in@anyline': 134 },
      rate: { 'none@anyline': 72 / 134, 'always-in@anyline': 134 / 134 },
      paired: { delta: 0.4627, ci_low: 0.3806, ci_high: 0.5522, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 62, control_only: 0 },
    },
  ],
};

const R468_INCUMBENT_DOC: Record<string, any> = {
  bill: { usd: 0.3453, calls: 7077 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 71, 'always-in@anyline': 131 },
      rate: { 'none@anyline': 71 / 134, 'always-in@anyline': 131 / 134 },
      paired: { delta: 0.4478, ci_low: 0.3657, ci_high: 0.5373, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1646,
      discordant: { total: 62, treatment_only: 61, control_only: 1 },
    },
  ],
};

const R468_HEADTOHEAD_DOC: Record<string, any> = {
  bill: { usd: 0.2938, calls: 6438 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@nonav',
      control: 'always-in@incumbent',
      games: 134,
      wins: { 'always-in@incumbent': 131, 'always-in@nonav': 132 },
      rate: { 'always-in@incumbent': 131 / 134, 'always-in@nonav': 132 / 134 },
      paired: { delta: 0.0075, ci_low: -0.0149, ci_high: 0.0299, p_two_sided: 0.8022, seed: 20261120 },
      mde: 0.0362,
      discordant: { total: 3, treatment_only: 2, control_only: 1 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@noretry',
      control: 'always-in@incumbent',
      games: 134,
      wins: { 'always-in@incumbent': 131, 'always-in@noretry': 134 },
      rate: { 'always-in@incumbent': 131 / 134, 'always-in@noretry': 134 / 134 },
      paired: { delta: 0.0224, ci_low: 0.0, ci_high: 0.0522, p_two_sided: 0.0894, seed: 20261120 },
      mde: 0.0362,
      discordant: { total: 3, treatment_only: 3, control_only: 0 },
    },
    {
      model: 'deepseek-flash',
      treatment: 'always-in@nonav',
      control: 'always-in@noretry',
      games: 134,
      wins: { 'always-in@noretry': 134, 'always-in@nonav': 132 },
      rate: { 'always-in@noretry': 134 / 134, 'always-in@nonav': 132 / 134 },
      paired: { delta: -0.0149, ci_low: -0.0373, ci_high: 0.0, p_two_sided: 0.2674, seed: 20261120 },
      mde: 0.0296,
      discordant: { total: 2, treatment_only: 0, control_only: 2 },
    },
  ],
};

const R469_SEEN_DOC: Record<string, any> = {
  bill: { usd: 0.3841, calls: 7507 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 140,
      wins: { 'none@anyline': 67, 'always-in@anyline': 134 },
      rate: { 'none@anyline': 67 / 140, 'always-in@anyline': 134 / 140 },
      paired: { delta: 0.4786, ci_low: 0.4, ci_high: 0.5643, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1638,
      discordant: { total: 67, treatment_only: 67, control_only: 0 },
    },
  ],
};

const R469_HELDOUT_DOC: Record<string, any> = {
  bill: { usd: 0.344, calls: 6845 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@anyline',
      control: 'none@anyline',
      games: 134,
      wins: { 'none@anyline': 73, 'always-in@anyline': 132 },
      rate: { 'none@anyline': 73 / 134, 'always-in@anyline': 132 / 134 },
      paired: { delta: 0.4403, ci_low: 0.3582, ci_high: 0.5299, p_two_sided: 0.0, seed: 20261120 },
      mde: 0.1633,
      discordant: { total: 61, treatment_only: 60, control_only: 1 },
    },
  ],
};

const R469_HEADTOHEAD_DOC: Record<string, any> = {
  bill: { usd: 0.1981, calls: 4186 },
  readings: [
    {
      model: 'deepseek-flash',
      treatment: 'always-in@trainbank',
      control: 'always-in@nonav',
      games: 134,
      wins: { 'always-in@nonav': 132, 'always-in@trainbank': 132 },
      rate: { 'always-in@nonav': 132 / 134, 'always-in@trainbank': 132 / 134 },
      paired: { delta: 0.0, ci_low: -0.0299, ci_high: 0.0299, p_two_sided: 1.0, seed: 20261120 },
      mde: 0.0418,
      discordant: { total: 4, treatment_only: 2, control_only: 2 },
    },
  ],
};


function r455Workspace(
  mutate: (docs: Record<string, Record<string, any>>) => void = () => undefined,
): { out: string; source: string } {
  const fx = fixture();
  fx.alfworld[ALF_R323] = R323_DOC;
  fx.alfworld[ALF_R426] = JSON.parse(JSON.stringify(R426_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R427] = JSON.parse(JSON.stringify(R427_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R429] = JSON.parse(JSON.stringify(R429_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R430] = JSON.parse(JSON.stringify(R430_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R434] = JSON.parse(JSON.stringify(R434_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R436] = JSON.parse(JSON.stringify(R436_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R437] = JSON.parse(JSON.stringify(R437_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R438] = JSON.parse(JSON.stringify(R438_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R439] = JSON.parse(JSON.stringify(R439_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R440] = JSON.parse(JSON.stringify(R440_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R441] = JSON.parse(JSON.stringify(R441_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R442] = JSON.parse(JSON.stringify(R442_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_TAKE] = JSON.parse(JSON.stringify(R443_TAKE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_PLACE] = JSON.parse(JSON.stringify(R443_PLACE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R443_NAVIGATE] = JSON.parse(JSON.stringify(R443_NAVIGATE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REPRO] = JSON.parse(JSON.stringify(R444_REPRO_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R444_REFINE] = JSON.parse(JSON.stringify(R444_REFINE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_ALTVERB] = JSON.parse(JSON.stringify(R445_ALTVERB_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_VERIFY] = JSON.parse(JSON.stringify(R445_VERIFY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_FIRSTRECEP] = JSON.parse(JSON.stringify(R445_FIRSTRECEP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_LOO_MULTIINST] = JSON.parse(JSON.stringify(R445_MULTIINST_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R445_WORDONE] = JSON.parse(JSON.stringify(R445_WORDONE_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_GATEKIND] = JSON.parse(JSON.stringify(R446_GATEKIND_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R446_MINIMAL3] = JSON.parse(JSON.stringify(R446_MINIMAL3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_KINDFIX] = JSON.parse(JSON.stringify(R447_KINDFIX_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R447_STATEPAIR] = JSON.parse(JSON.stringify(R447_STATEPAIR_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_PLAIN] = JSON.parse(JSON.stringify(R448_PLAIN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_GUARD] = JSON.parse(JSON.stringify(R448_GUARD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_LEDGER] = JSON.parse(JSON.stringify(R448_LEDGER_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R448_BOTH] = JSON.parse(JSON.stringify(R448_BOTH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOUNDARY] = JSON.parse(JSON.stringify(R449_BOUNDARY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_CAP60] = JSON.parse(JSON.stringify(R449_CAP60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R449_BOTH60] = JSON.parse(JSON.stringify(R449_BOTH60_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50A] = JSON.parse(JSON.stringify(R450_BOTH50A_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH50B] = JSON.parse(JSON.stringify(R450_BOTH50B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_BOTH60B] = JSON.parse(JSON.stringify(R450_BOTH60B_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R450_PLAIN50D] = JSON.parse(JSON.stringify(R450_PLAIN50D_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R452] = JSON.parse(JSON.stringify(R452_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R453] = JSON.parse(JSON.stringify(R453_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_POISON] = JSON.parse(JSON.stringify(R454_POISON_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_POISONCAL] = JSON.parse(JSON.stringify(R454_POISONCAL_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R454_CAL] = JSON.parse(JSON.stringify(R454_CAL_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R455_WRONG] = JSON.parse(JSON.stringify(R455_WRONG_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R455_POISON2] = JSON.parse(JSON.stringify(R455_POISON2_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R455_POISON4] = JSON.parse(JSON.stringify(R455_POISON4_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R456_PACKS] = JSON.parse(JSON.stringify(R456_PACKS_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R457_POISON5] = JSON.parse(JSON.stringify(R457_POISON5_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R457_POISON6] = JSON.parse(JSON.stringify(R457_POISON6_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R457_POISON7] = JSON.parse(JSON.stringify(R457_POISON7_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R458_SEEN4] = JSON.parse(JSON.stringify(R458_SEEN4_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R458_UNSEEN3] = JSON.parse(JSON.stringify(R458_UNSEEN3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R459_RECALL2] = JSON.parse(JSON.stringify(R459_RECALL2_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R460_POISON8] = JSON.parse(JSON.stringify(R460_POISON8_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R460_POISON10] = JSON.parse(JSON.stringify(R460_POISON10_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R460_POISON13] = JSON.parse(JSON.stringify(R460_POISON13_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R461_K3] = JSON.parse(JSON.stringify(R461_K3_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R461_K4] = JSON.parse(JSON.stringify(R461_K4_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R462_POISON9] = JSON.parse(JSON.stringify(R462_POISON9_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R462_POISON11] = JSON.parse(JSON.stringify(R462_POISON11_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R462_POISON12] = JSON.parse(JSON.stringify(R462_POISON12_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R462_POISON10REP] = JSON.parse(JSON.stringify(R462_POISON10REP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R463_MINUS6] = JSON.parse(JSON.stringify(R463_MINUS6_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R463_MINUS2] = JSON.parse(JSON.stringify(R463_MINUS2_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R464_POISON9REP] = JSON.parse(JSON.stringify(R464_POISON9REP_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R465_NORETRY50] = JSON.parse(JSON.stringify(R465_NORETRY50_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R465_NORETRY40] = JSON.parse(JSON.stringify(R465_NORETRY40_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R465_MINUS2_40] = JSON.parse(JSON.stringify(R465_MINUS2_40_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R465_SEEN4_40] = JSON.parse(JSON.stringify(R465_SEEN4_40_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R465_POISON9_40] = JSON.parse(JSON.stringify(R465_POISON9_40_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R466_NORETRY] = JSON.parse(JSON.stringify(R466_NORETRY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R466_MINUS2] = JSON.parse(JSON.stringify(R466_MINUS2_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R466_SEVEN] = JSON.parse(JSON.stringify(R466_SEVEN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R466_HEADTOHEAD] = JSON.parse(JSON.stringify(R466_HEADTOHEAD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R467_NORETRY] = JSON.parse(JSON.stringify(R467_NORETRY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R467_NOPUT] = JSON.parse(JSON.stringify(R467_NOPUT_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R467_NOSEARCH] = JSON.parse(JSON.stringify(R467_NOSEARCH_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R467_NONAV] = JSON.parse(JSON.stringify(R467_NONAV_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R467_HEADTOHEAD] = JSON.parse(JSON.stringify(R467_HEADTOHEAD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R468_NONAV] = JSON.parse(JSON.stringify(R468_NONAV_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R468_NORETRY] = JSON.parse(JSON.stringify(R468_NORETRY_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R468_INCUMBENT] = JSON.parse(JSON.stringify(R468_INCUMBENT_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R468_HEADTOHEAD] = JSON.parse(JSON.stringify(R468_HEADTOHEAD_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R469_SEEN] = JSON.parse(JSON.stringify(R469_SEEN_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R469_HELDOUT] = JSON.parse(JSON.stringify(R469_HELDOUT_DOC)) as Record<string, any>;
  fx.alfworld[ALF_R469_HEADTOHEAD] = JSON.parse(JSON.stringify(R469_HEADTOHEAD_DOC)) as Record<string, any>;
  mutate({
    wrong: fx.alfworld[ALF_R455_WRONG]!,
    poison2: fx.alfworld[ALF_R455_POISON2]!,
    poison4: fx.alfworld[ALF_R455_POISON4]!,
    packs: fx.alfworld[ALF_R456_PACKS]!,
    poison5: fx.alfworld[ALF_R457_POISON5]!,
    poison6: fx.alfworld[ALF_R457_POISON6]!,
    poison7: fx.alfworld[ALF_R457_POISON7]!,
    seen4: fx.alfworld[ALF_R458_SEEN4]!,
    unseen3: fx.alfworld[ALF_R458_UNSEEN3]!,
    recall2: fx.alfworld[ALF_R459_RECALL2]!,
    poison8: fx.alfworld[ALF_R460_POISON8]!,
    poison10: fx.alfworld[ALF_R460_POISON10]!,
    poison13: fx.alfworld[ALF_R460_POISON13]!,
    k3: fx.alfworld[ALF_R461_K3]!,
    k4: fx.alfworld[ALF_R461_K4]!,
    poison9: fx.alfworld[ALF_R462_POISON9]!,
    poison11: fx.alfworld[ALF_R462_POISON11]!,
    poison12: fx.alfworld[ALF_R462_POISON12]!,
    poison10rep: fx.alfworld[ALF_R462_POISON10REP]!,
    minus6: fx.alfworld[ALF_R463_MINUS6]!,
    minus2: fx.alfworld[ALF_R463_MINUS2]!,
    poison9rep: fx.alfworld[ALF_R464_POISON9REP]!,
    noretry50: fx.alfworld[ALF_R465_NORETRY50]!,
    noretry40: fx.alfworld[ALF_R465_NORETRY40]!,
    minus240: fx.alfworld[ALF_R465_MINUS2_40]!,
    seen440: fx.alfworld[ALF_R465_SEEN4_40]!,
    poison940: fx.alfworld[ALF_R465_POISON9_40]!,
    r466noretry: fx.alfworld[ALF_R466_NORETRY]!,
    r466minus2: fx.alfworld[ALF_R466_MINUS2]!,
    r466seven: fx.alfworld[ALF_R466_SEVEN]!,
    headtohead: fx.alfworld[ALF_R466_HEADTOHEAD]!,
    r467noretry: fx.alfworld[ALF_R467_NORETRY]!,
    r467noput: fx.alfworld[ALF_R467_NOPUT]!,
    r467nosearch: fx.alfworld[ALF_R467_NOSEARCH]!,
    r467nonav: fx.alfworld[ALF_R467_NONAV]!,
    r467headtohead: fx.alfworld[ALF_R467_HEADTOHEAD]!,
    r468nonav: fx.alfworld[ALF_R468_NONAV]!,
    r468noretry: fx.alfworld[ALF_R468_NORETRY]!,
    r468incumbent: fx.alfworld[ALF_R468_INCUMBENT]!,
    r468headtohead: fx.alfworld[ALF_R468_HEADTOHEAD]!,
    r469seen: fx.alfworld[ALF_R469_SEEN]!,
    r469heldout: fx.alfworld[ALF_R469_HELDOUT]!,
    r469headtohead: fx.alfworld[ALF_R469_HEADTOHEAD]!,
  });
  const built = workspace(fx);
  for (const [path, doc] of Object.entries(laneRecords())) writeAt(built.source, path, doc);
  return built;
}

describe('the R455 public matrix', () => {
  it('carries the wrong on-task block and the two wrong-entry dose points', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r455';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const wrong = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-wrongrules');
    expect(wrong).toMatchObject({
      lane: 'alfworld',
      candidateArm: 'always-in@anyline',
      baselineArm: 'none@anyline',
      verdict: 'HARM',
    });
    expect(wrong.deltaPp).toBeCloseTo(-17.16, 2);
    expect(wrong.qcri.ok).toBe(true);
    expect(wrong.card.command).toContain('bank-51920731165-navigate-wrongrules.json');
    expect(wrong.card.command).toContain('sweep=true');
    const poison2 = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison2');
    expect(poison2).toMatchObject({ verdict: 'BENEFIT' });
    expect(poison2.deltaPp).toBeCloseTo(38.81, 2);
    expect(poison2.card.command).toContain('bank-51920731165-navigate-poison2.json');
    const poison4 = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison4');
    expect(poison4).toMatchObject({ verdict: 'BENEFIT' });
    expect(poison4.deltaPp).toBeCloseTo(50.0, 2);
    expect(poison4.card.command).toContain('bank-51920731165-navigate-poison4.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-cal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a wrong-rule reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['wrong']['readings'][0]['wins']['always-in@anyline'] = 44;
      docs['wrong']['readings'][0]['rate']['always-in@anyline'] = 44 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r455', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R456 public matrix', () => {
  it('carries cortex\'s single retrieved entry over the kind-tagged seven-rule bank', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r456';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const packs = byId('alfworld/packs-cortex-bm25+anyline-vs-none-anyline@deepseek-flash-packsnav');
    expect(packs).toMatchObject({
      lane: 'alfworld',
      candidateArm: 'packs@cortex-bm25+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
    });
    expect(packs.deltaPp).toBeCloseTo(35.82, 2);
    expect(packs.qcri.ok).toBe(true);
    expect(packs.card.command).toContain('packs-cortex-navigate-r456.json');
    expect(packs.card.command).toContain('bank-51920731165-navigate-packs.json');
    const always = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-packsnav');
    expect(always).toMatchObject({ verdict: 'BENEFIT' });
    expect(always.deltaPp).toBeCloseTo(38.81, 2);
    const gap = byId('alfworld/packs-cortex-bm25+anyline-vs-anyline@deepseek-flash-packsnav');
    expect(gap).toMatchObject({ verdict: 'UNRESOLVED' });
    expect(gap.deltaPp).toBeCloseTo(-2.99, 2);
    expect(byId('alfworld/packs-cortex-bm25+anyline-vs-none-anyline@deepseek-flash-packs')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a packs reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['packs']['readings'][0]['wins']['packs@cortex-bm25+anyline'] = 129;
      docs['packs']['readings'][0]['rate']['packs@cortex-bm25+anyline'] = 129 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r456', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R457 public matrix', () => {
  it('carries the wrong-entry dose points at five, six and seven wrong rules', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r457';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const five = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison5');
    expect(five).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(five.deltaPp).toBeCloseTo(44.03, 2);
    expect(five.qcri.ok).toBe(true);
    expect(five.card.command).toContain('bank-51920731165-navigate-poison5.json');
    expect(five.card.command).toContain('sweep=true');
    const six = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison6');
    expect(six).toMatchObject({ verdict: 'BENEFIT' });
    expect(six.deltaPp).toBeCloseTo(44.78, 2);
    expect(six.card.command).toContain('bank-51920731165-navigate-poison6.json');
    const seven = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison7');
    expect(seven).toMatchObject({ verdict: 'BENEFIT' });
    expect(seven.deltaPp).toBeCloseTo(42.54, 2);
    expect(seven.card.command).toContain('bank-51920731165-navigate-poison7.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-cal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a dose reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['poison6']['readings'][0]['wins']['always-in@anyline'] = 132;
      docs['poison6']['readings'][0]['rate']['always-in@anyline'] = 132 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r457', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R458 public matrix', () => {
  it('carries both halves of the lexical-visibility partition', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r458';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const seen = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-seen4');
    expect(seen).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(seen.deltaPp).toBeCloseTo(50.0, 2);
    expect(seen.qcri.ok).toBe(true);
    expect(seen.card.command).toContain('bank-51920731165-navigate-seen4.json');
    expect(seen.card.command).toContain('sweep=true');
    const unseen = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-unseen3');
    expect(unseen).toMatchObject({ verdict: 'BENEFIT' });
    expect(unseen.deltaPp).toBeCloseTo(32.84, 2);
    expect(unseen.card.command).toContain('bank-51920731165-navigate-unseen3.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a partition reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['unseen3']['readings'][0]['wins']['always-in@anyline'] = 114;
      docs['unseen3']['readings'][0]['rate']['always-in@anyline'] = 114 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r458', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R459 public matrix', () => {
  it('carries cortex\'s two retrieved entries beside the whole seven-rule block', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r459';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const packs = byId('alfworld/packs-cortex-bm25-k2+anyline-vs-none-anyline@deepseek-flash-recall2');
    expect(packs).toMatchObject({
      lane: 'alfworld',
      candidateArm: 'packs@cortex-bm25-k2+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
    });
    expect(packs.deltaPp).toBeCloseTo(44.03, 2);
    expect(packs.qcri.ok).toBe(true);
    expect(packs.card.command).toContain('packs-cortex-navigate-r459.json');
    expect(packs.card.command).toContain('bank-51920731165-navigate-packs.json');
    expect(packs.card.command).toContain('sweep=true');
    const always = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-recall2');
    expect(always).toMatchObject({ verdict: 'BENEFIT' });
    expect(always.deltaPp).toBeCloseTo(44.03, 2);
    const gap = byId('alfworld/packs-cortex-bm25-k2+anyline-vs-anyline@deepseek-flash-recall2');
    expect(gap).toMatchObject({ verdict: 'UNRESOLVED' });
    expect(gap.deltaPp).toBeCloseTo(0.0, 2);
    expect(gap.mdePp).toBeCloseTo(4.18, 2);
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a recall-two reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['recall2']['readings'][0]['wins']['packs@cortex-bm25-k2+anyline'] = 132;
      docs['recall2']['readings'][0]['rate']['packs@cortex-bm25-k2+anyline'] = 132 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r459', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R460 public matrix', () => {
  it('carries the wrong-entry dose points at eight, ten and thirteen wrong rules', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r460';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const eight = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison8');
    expect(eight).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(eight.deltaPp).toBeCloseTo(47.01, 2);
    expect(eight.qcri.ok).toBe(true);
    expect(eight.card.command).toContain('bank-51920731165-navigate-poison8.json');
    expect(eight.card.command).toContain('sweep=true');
    const ten = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison10');
    expect(ten).toMatchObject({ verdict: 'BENEFIT' });
    expect(ten.deltaPp).toBeCloseTo(35.82, 2);
    expect(ten.card.command).toContain('bank-51920731165-navigate-poison10.json');
    const thirteen = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison13');
    expect(thirteen).toMatchObject({ verdict: 'BENEFIT' });
    expect(thirteen.deltaPp).toBeCloseTo(39.55, 2);
    expect(thirteen.card.command).toContain('bank-51920731165-navigate-poison13.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a dose reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['poison10']['readings'][0]['wins']['always-in@anyline'] = 124;
      docs['poison10']['readings'][0]['rate']['always-in@anyline'] = 124 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r460', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R461 public matrix', () => {
  it('carries cortex\'s three- and four-entry picks beside the whole seven-rule block', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r461';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const three = byId('alfworld/packs-cortex-bm25-k3+anyline-vs-none-anyline@deepseek-flash-k3');
    expect(three).toMatchObject({
      lane: 'alfworld',
      candidateArm: 'packs@cortex-bm25-k3+anyline',
      baselineArm: 'none@anyline',
      verdict: 'BENEFIT',
    });
    expect(three.deltaPp).toBeCloseTo(42.54, 2);
    expect(three.qcri.ok).toBe(true);
    expect(three.card.command).toContain('packs-cortex-navigate-r461-k3.json');
    expect(three.card.command).toContain('bank-51920731165-navigate-packs.json');
    expect(three.card.command).toContain('sweep=true');
    const threeGap = byId('alfworld/packs-cortex-bm25-k3+anyline-vs-anyline@deepseek-flash-k3');
    expect(threeGap).toMatchObject({ verdict: 'UNRESOLVED' });
    expect(threeGap.deltaPp).toBeCloseTo(0.0, 2);
    expect(threeGap.mdePp).toBeCloseTo(2.96, 2);
    const four = byId('alfworld/packs-cortex-bm25-k4+anyline-vs-none-anyline@deepseek-flash-k4');
    expect(four).toMatchObject({ verdict: 'BENEFIT' });
    expect(four.deltaPp).toBeCloseTo(47.01, 2);
    expect(four.card.command).toContain('packs-cortex-navigate-r461-k4.json');
    const fourGap = byId('alfworld/packs-cortex-bm25-k4+anyline-vs-anyline@deepseek-flash-k4');
    expect(fourGap).toMatchObject({ verdict: 'UNRESOLVED' });
    expect(fourGap.deltaPp).toBeCloseTo(0.75, 2);
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a width-four reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['k4']['readings'][0]['wins']['packs@cortex-bm25-k4+anyline'] = 132;
      docs['k4']['readings'][0]['rate']['packs@cortex-bm25-k4+anyline'] = 132 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r461', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R462 public matrix', () => {
  it('carries the dose points at nine, eleven and twelve plus the ten-wrong replicate', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r462';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const nine = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison9');
    expect(nine).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(nine.deltaPp).toBeCloseTo(35.82, 2);
    expect(nine.qcri.ok).toBe(true);
    expect(nine.card.command).toContain('bank-51920731165-navigate-poison9.json');
    const eleven = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison11');
    expect(eleven).toMatchObject({ verdict: 'BENEFIT' });
    expect(eleven.deltaPp).toBeCloseTo(40.3, 2);
    expect(eleven.card.command).toContain('bank-51920731165-navigate-poison11.json');
    const twelve = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison12');
    expect(twelve).toMatchObject({ verdict: 'BENEFIT' });
    expect(twelve.deltaPp).toBeCloseTo(42.54, 2);
    expect(twelve.card.command).toContain('bank-51920731165-navigate-poison12.json');
    const rep = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison10rep');
    expect(rep).toMatchObject({ verdict: 'BENEFIT' });
    expect(rep.deltaPp).toBeCloseTo(39.55, 2);
    expect(rep.card.command).toContain('bank-51920731165-navigate-poison10.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a replicate reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['poison10rep']['readings'][0]['wins']['always-in@anyline'] = 128;
      docs['poison10rep']['readings'][0]['rate']['always-in@anyline'] = 128 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r462', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R463 public matrix', () => {
  it('carries the two leave-one-out triples of the visible four', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r463';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const minus6 = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-minus6');
    expect(minus6).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(minus6.deltaPp).toBeCloseTo(47.01, 2);
    expect(minus6.qcri.ok).toBe(true);
    expect(minus6.card.command).toContain('bank-51920731165-navigate-minus6.json');
    const minus2 = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-minus2');
    expect(minus2).toMatchObject({ verdict: 'BENEFIT' });
    expect(minus2.deltaPp).toBeCloseTo(44.78, 2);
    expect(minus2.card.command).toContain('bank-51920731165-navigate-minus2.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-k3')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a minus-two reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['minus2']['readings'][0]['wins']['always-in@anyline'] = 132;
      docs['minus2']['readings'][0]['rate']['always-in@anyline'] = 132 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r463', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R464 public matrix', () => {
  it('carries the replicated nine-wrong dose', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r464';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const rep = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poison9rep');
    expect(rep).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
    expect(rep.deltaPp).toBeCloseTo(33.58, 2);
    expect(rep.qcri.ok).toBe(true);
    expect(rep.card.command).toContain('bank-51920731165-navigate-poison9.json');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-minus6')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a replicate reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['poison9rep']['readings'][0]['wins']['always-in@anyline'] = 127;
      docs['poison9rep']['readings'][0]['rate']['always-in@anyline'] = 127 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r464', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R465 public matrix', () => {
  it('carries the retry rewrite at cap 50 and the cap-40 budget floor', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r465';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const cells: Array<[string, number, string]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-noretry50', 44.03, 'bank-51920731165-navigate-noretry.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-noretry40', 40.3, 'bank-51920731165-navigate-noretry.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-minus2-40', 55.22, 'bank-51920731165-navigate-minus2.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-seen4-40', 49.25, 'bank-51920731165-navigate-seen4.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-poison9-40', 47.01, 'bank-51920731165-navigate-poison9.json'],
    ];
    for (const [id, delta, bank] of cells) {
      const cell = byId(id);
      expect(cell).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
      expect(cell.deltaPp).toBeCloseTo(delta, 2);
      expect(cell.qcri.ok).toBe(true);
      expect(cell.card.command).toContain(bank);
    }
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-k3')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-minus6')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a cap-40 reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['noretry40']['readings'][0]['wins']['always-in@anyline'] = 130;
      docs['noretry40']['readings'][0]['rate']['always-in@anyline'] = 130 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r465', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R466 public matrix', () => {
  it('carries the three-bank default window and its head-to-head join', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r466';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const cells: Array<[string, number, string]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-noretry-50', 44.78, 'bank-51920731165-navigate-noretry.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-minus2-50', 44.78, 'bank-51920731165-navigate-minus2.json'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-seven-50', 47.01, 'bank-51920731165-restore-navigate.json'],
    ];
    for (const [id, delta, bank] of cells) {
      const cell = byId(id);
      expect(cell).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict: 'BENEFIT' });
      expect(cell.deltaPp).toBeCloseTo(delta, 2);
      expect(cell.qcri.ok).toBe(true);
      expect(cell.card.command).toContain(bank);
    }
    const head: Array<[string, number]> = [
      ['alfworld/noretry-vs-seven@deepseek-flash-headtohead', 1.49],
      ['alfworld/noretry-vs-minus2@deepseek-flash-headtohead', 2.99],
      ['alfworld/minus2-vs-seven@deepseek-flash-headtohead', -1.49],
    ];
    for (const [id, delta] of head) {
      const row = byId(id);
      expect(row).toMatchObject({ lane: 'alfworld', verdict: 'UNRESOLVED' });
      expect(row.deltaPp).toBeCloseTo(delta, 2);
      expect(row.noise.state).toBe('resolved-null');
    }
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-noretry50')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a head-to-head reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['headtohead']['readings'][0]['wins']['always-in@noretry'] = 135;
      docs['headtohead']['readings'][0]['rate']['always-in@noretry'] = 135 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r466', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R467 public matrix', () => {
  it('carries the leave-one-out cells and the head-to-head join of the noretry triple', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r467';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const cells: Array<[string, number, string, string]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-lo-noretry-50', 41.04, 'bank-51920731165-navigate-noretry.json', 'BENEFIT'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-lo-noput-50', 11.19, 'bank-51920731165-navigate-noretry-noput.json', 'UNRESOLVED'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-lo-nosearch-50', 44.78, 'bank-51920731165-navigate-noretry-nosearch.json', 'BENEFIT'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-lo-nonav-50', 50.0, 'bank-51920731165-navigate-noretry-nonav.json', 'BENEFIT'],
    ];
    for (const [id, delta, bank, verdict] of cells) {
      const cell = byId(id);
      expect(cell).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict });
      expect(cell.deltaPp).toBeCloseTo(delta, 2);
      expect(cell.qcri.ok).toBe(true);
      expect(cell.card.command).toContain(bank);
    }
    const head: Array<[string, number, string, string]> = [
      ['alfworld/noretry-vs-noput@deepseek-flash-lo-headtohead', 39.55, 'BENEFIT', 'significant'],
      ['alfworld/noretry-vs-nosearch@deepseek-flash-lo-headtohead', 0.75, 'UNRESOLVED', 'resolved-null'],
      ['alfworld/noretry-vs-nonav@deepseek-flash-lo-headtohead', 0.75, 'UNRESOLVED', 'resolved-null'],
    ];
    for (const [id, delta, verdict, noise] of head) {
      const row = byId(id);
      expect(row).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@noretry', verdict });
      expect(row.deltaPp).toBeCloseTo(delta, 2);
      expect(row.noise.state).toBe(noise);
    }
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-noretry-50')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a leave-one-out reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['r467noput']['readings'][0]['wins']['always-in@anyline'] = 130;
      docs['r467noput']['readings'][0]['rate']['always-in@anyline'] = 130 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r467', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R468 public matrix', () => {
  it('carries the default re-registration cells and the candidate-versus-incumbent join', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r468';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const cells: Array<[string, number, string, string]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-reg-nonav-50', 43.28, 'bank-51920731165-navigate-noretry-nonav.json', 'BENEFIT'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-reg-noretry-50', 46.27, 'bank-51920731165-navigate-noretry.json', 'BENEFIT'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-reg-incumbent-50', 44.78, 'bank-51920731165-restore-navigate.json', 'BENEFIT'],
    ];
    for (const [id, delta, bank, verdict] of cells) {
      const cell = byId(id);
      expect(cell).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict });
      expect(cell.deltaPp).toBeCloseTo(delta, 2);
      expect(cell.qcri.ok).toBe(true);
      expect(cell.card.command).toContain(bank);
    }
    const head: Array<[string, number, string, string]> = [
      ['alfworld/nonav-vs-incumbent@deepseek-flash-reg-headtohead', 0.75, 'always-in@nonav', 'resolved-null'],
      ['alfworld/noretry-vs-incumbent@deepseek-flash-reg-headtohead', 2.24, 'always-in@noretry', 'resolved-null'],
      ['alfworld/nonav-vs-noretry@deepseek-flash-reg-headtohead', -1.49, 'always-in@nonav', 'resolved-null'],
    ];
    for (const [id, delta, candidateArm, noise] of head) {
      const row = byId(id);
      expect(row).toMatchObject({ lane: 'alfworld', candidateArm, verdict: 'UNRESOLVED' });
      expect(row.deltaPp).toBeCloseTo(delta, 2);
      expect(row.noise.state).toBe(noise);
    }
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-noretry-50')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a re-registration reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['r468nonav']['readings'][0]['wins']['always-in@anyline'] = 130;
      docs['r468nonav']['readings'][0]['rate']['always-in@anyline'] = 130 / 134;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r468', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

describe('the R469 public matrix', () => {
  it('carries the second-split cells and the train-bank-versus-default join', async () => {
    const { out, source } = r455Workspace();
    const name = 'poc-public-matrix-r469';
    const written = await runAsync(['--record', name, '--write'], out, source);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(recordPath(out, name), 'utf8')) as Record<string, any>;
    const byId = (id: string) => record['contrasts'].find((item: { id: string }) => item.id === id);
    const cells: Array<[string, number, string, string]> = [
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-split-seen-50', 47.86, 'bank-52315326982-train.json', 'BENEFIT'],
      ['alfworld/anyline-vs-none-anyline@deepseek-flash-split-heldout-50', 44.03, 'bank-52315326982-train.json', 'BENEFIT'],
    ];
    for (const [id, delta, bank, verdict] of cells) {
      const cell = byId(id);
      expect(cell).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@anyline', verdict });
      expect(cell.deltaPp).toBeCloseTo(delta, 2);
      expect(cell.qcri.ok).toBe(true);
      expect(cell.card.command).toContain(bank);
    }
    const seen = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-split-seen-50');
    expect(seen.card.split).toBe('eval_in_distribution valid_seen (140 games)');
    expect(seen.card.sample).toBe(140);
    const heldout = byId('alfworld/anyline-vs-none-anyline@deepseek-flash-split-heldout-50');
    expect(heldout.card.split).toBe('eval_out_of_distribution valid_unseen (134 games)');
    const row = byId('alfworld/trainbank-vs-nonav@deepseek-flash-split-headtohead');
    expect(row).toMatchObject({ lane: 'alfworld', candidateArm: 'always-in@trainbank', verdict: 'UNRESOLVED' });
    expect(row.deltaPp).toBeCloseTo(0, 2);
    expect(row.noise.state).toBe('resolved-null');
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-noretry-50')).toBeUndefined();
    expect(byId('alfworld/anyline-vs-none-anyline@deepseek-flash-poisoncal')).toBeTruthy();
    const checked = await runAsync(['--check', '--record', name], out, source);
    expect(checked.code).toBe(0);
  });

  it('refuses a second-split reading whose wins disagree with its own denominator', async () => {
    const { out, source } = r455Workspace((docs) => {
      docs['r469seen']['readings'][0]['wins']['always-in@anyline'] = 132;
      docs['r469seen']['readings'][0]['rate']['always-in@anyline'] = 132 / 140;
    });
    const result = await runAsync(['--record', 'poc-public-matrix-r469', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/rate|wins|disagree|delta/i);
  });
});

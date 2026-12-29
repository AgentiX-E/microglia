/**
 * The ALFWorld submission package as a process: certified matrix and audit in, one recomputable
 * package out, with every malformed or stale source refused before a byte is written.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { harnessCard, qcriCheck } from '../harness-card.js';
import { PUBLIC_MATRIX_SCHEMA } from '../public-matrix.js';

const BIN = 'packages/microglia/src/eval/bin/alfworld-submission.ts';
const MATRIX = 'eval/results/poc-public-matrix-r324.json';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const FLASH_ID = 'alfworld/kind+anyline-vs-none-anyline';
const PRO_ID = 'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro';
const TREATMENT = 'always-in@kind+anyline';
const CONTROL = 'none@anyline';

function card(model: string): ReturnType<typeof harnessCard> {
  return harnessCard({
    lane: 'alfworld',
    benchmark: 'json_2.1.1',
    datasetVersion: 'json_2.1.1',
    split: 'valid_unseen+valid_seen',
    sample: 4,
    arms: [CONTROL, TREATMENT],
    model,
    promptVersion: 'rule-bank-1',
    scorer: { kind: 'execution', version: 'json_2.1.1' },
    sampling: { temperature: 0, seed: 20261120, trials: 1, k: null },
    memoryLayer: 'microglia rule bank',
    command: `pnpm dispatch --backbone ${model}`,
  });
}

function contrast(id: string, model: string, baselineWins: number, candidateWins: number): Record<string, any> {
  const baseline = baselineWins / 4;
  const candidate = candidateWins / 4;
  const delta = Math.round((candidate - baseline) * 100 * 10000) / 10000;
  const c = card(model);
  const cost = { usd: 1, cny: 7.2, calls: 20, tasks: 4 };
  return {
    id,
    lane: 'alfworld',
    model,
    metric: 'success@1',
    contrast: `${TREATMENT} vs ${CONTROL}`,
    baselineArm: CONTROL,
    candidateArm: TREATMENT,
    baselineAccuracy: baseline,
    candidateAccuracy: candidate,
    deltaPp: delta,
    ciLowPp: delta - 10,
    ciHighPp: delta + 10,
    p: 0.01,
    mdePp: 8,
    verdict: 'BENEFIT',
    noise: { state: 'significant', mdePp: 8, effectToMde: delta / 8, fivePpResolvable: false },
    cost,
    card: c,
    rawTrajectoryRef: `eval/results/history/alfworld-${model}-reading.json`,
    qcri: qcriCheck({
      metric: 'success@1',
      magnitude: delta / 100,
      interval: { low: (delta - 10) / 100, high: (delta + 10) / 100 },
      cost,
      card: c,
      rawTrajectoryRef: `eval/results/history/alfworld-${model}-reading.json`,
    }),
  };
}

function cell(model: string, arm: string, wins: number, usd: number, calls: number): Record<string, any> {
  return {
    model,
    arm,
    games: 4,
    cost: { usd, calls },
    episodes: Array.from({ length: 4 }, (_, index) => [
      `game-${index}`,
      'examine',
      index < wins,
      2,
      2,
      false,
      false,
      '00',
    ]),
  };
}

function fixture(): Record<string, any> {
  return {
    [MATRIX]: {
      schema: PUBLIC_MATRIX_SCHEMA,
      id: 'poc-public-matrix-r324',
      command: 'pnpm eval:public-matrix -- --record poc-public-matrix-r324 --write',
      sources: [],
      census: {},
      arms: [],
      contrasts: [contrast(FLASH_ID, 'deepseek-flash', 3, 4), contrast(PRO_ID, 'deepseek-v4-pro', 1, 3)],
      dimensions: [],
      gaps: [],
    },
    [AUDIT_PATH]: {
      schema: 'microglia.alfworld-audit/1',
      id: 'alfworld-audit-r324',
      cells: [
        cell('deepseek-flash', TREATMENT, 4, 0.4, 16),
        cell('deepseek-flash', CONTROL, 3, 0.6, 24),
        cell('deepseek-v4-pro', TREATMENT, 3, 0.8, 32),
        cell('deepseek-v4-pro', CONTROL, 1, 1.2, 48),
      ],
    },
  };
}

function workspace(files: Record<string, unknown> = fixture()): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'alfworld-submission-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  for (const [rel, value] of Object.entries(files)) {
    const path = join(source, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { out, source };
}

function run(args: readonly string[], out: string, source?: string): { code: number; out: string } {
  const env = { ...process.env, POC_ALFWORLD_SUBMISSION_RESULT_DIR: out };
  if (source !== undefined) env['POC_ALFWORLD_SUBMISSION_SOURCE_ROOT'] = source;
  else delete env['POC_ALFWORLD_SUBMISSION_SOURCE_ROOT'];
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    });
    return { code: 0, out: stdout };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

function mutate(mutator: (files: Record<string, any>) => void): { code: number; out: string } {
  const files = fixture();
  mutator(files);
  const { out, source } = workspace(files);
  return run(['--record', 'bad', '--write'], out, source);
}

describe('the alfworld-submission command', () => {
  it('writes a package from certified sources and recomputes it byte for byte', () => {
    const { out, source } = workspace();
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[alfworld-submission] fixture models=deepseek-flash,deepseek-v4-pro arms=4 rows=2 qcri=6/6');
    expect(written.out).toContain('cost=$3.0000 (CNY 21.6000) calls=120');
    expect(written.out).toContain('delta=+25.00pp');
    expect(written.out).toContain('$0.1000/game CNY 0.7200/game');
    expect(written.out).toContain('[alfworld-submission] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.alfworld-submission/1');
    expect(record['board']['officialSubmission']).toBe(false);
    expect(record['sources'].map((entry: { path: string }) => entry.path)).toEqual([MATRIX, AUDIT_PATH]);
    expect(record['sources'][0]['sha256']).toMatch(/^[0-9a-f]{64}$/);
    const checked = run(['--check', '--record', 'fixture'], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('recomputes to itself');
    const dry = run(['--record', 'dry'], out, source);
    expect(dry.code).toBe(0);
    expect(existsSync(join(out, 'dry.json'))).toBe(false);
    const bare = run(['--write'], out, source);
    expect(bare.code).toBe(0);
    expect(existsSync(join(out, 'poc-alfworld-submission.json'))).toBe(true);
  });

  it('projects the real committed matrix and audit without a model call', () => {
    const { out } = workspace({});
    const written = run(['--record', 'real', '--write'], out);
    expect(written.code).toBe(0);
    const record = JSON.parse(readFileSync(join(out, 'real.json'), 'utf8')) as Record<string, any>;
    expect(record['census']).toEqual({
      models: 2,
      arms: 4,
      rows: 2,
      qcri: { rows: 6, complete: 6 },
      usd: 5.21526,
      cny: 37.5499,
      calls: 35716,
    });
    expect(record['rows'].map((row: { model: string; deltaPp: number }) => [row.model, row.deltaPp])).toEqual([
      ['deepseek-flash', 24.45],
      ['deepseek-v4-pro', 37.96],
    ]);
    expect(record['arms'][0]['cost']['usdPerGame']).toBe(0.000761);
    expect(record['arms'][2]['cost']['usdPerGame']).toBe(0.006517);
    expect(run(['--check', '--record', 'real'], out).code).toBe(0);
  });

  it('refuses a missing record, a wrong schema and a record that no longer recomputes', () => {
    const { out, source } = workspace();
    const missing = run(['--check', '--record', 'absent'], out, source);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('no package at');
    writeFileSync(join(out, 'wrong.json'), JSON.stringify({ schema: 'other' }));
    const wrong = run(['--check', '--record', 'wrong'], out, source);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('is not a microglia.alfworld-submission/1 record');
    const written = run(['--record', 'stable', '--write'], out, source);
    expect(written.code).toBe(0);
    const path = join(out, 'stable.json');
    const stored = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
    stored['rows'][0]['deltaPp'] += 1;
    writeFileSync(path, JSON.stringify(stored));
    const stale = run(['--check', '--record', 'stable'], out, source);
    expect(stale.code).toBe(1);
    expect(stale.out).toContain('does not recompute');
  });

  it('refuses an unreadable, non-JSON or wrongly labelled source', () => {
    const missing = mutate((files) => {
      delete files[MATRIX];
    });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read');
    const broken = mutate((files) => {
      files[MATRIX] = 'not json';
    });
    expect(broken.code).toBe(1);
    expect(broken.out).toContain('is not JSON');
    const wrongMatrix = mutate((files) => {
      files[MATRIX]['schema'] = 'other';
    });
    expect(wrongMatrix.code).toBe(1);
    expect(wrongMatrix.out).toContain('not a microglia.public-matrix/1 record');
    const wrongAudit = mutate((files) => {
      files[AUDIT_PATH]['schema'] = 'other';
    });
    expect(wrongAudit.code).toBe(1);
    expect(wrongAudit.out).toContain('not an alfworld-audit record');
  });

  it('refuses a trace or card that cannot support the published row', () => {
    const wins = mutate((files) => {
      files[AUDIT_PATH]['cells'][0]['episodes'] = cell('deepseek-flash', TREATMENT, 3, 0.4, 16).episodes;
    });
    expect(wins.code).toBe(1);
    expect(wins.out).toContain('trace has 3 wins');
    const hash = mutate((files) => {
      files[MATRIX]['contrasts'][0]['card']['promptVersion'] = 'edited';
    });
    expect(hash.code).toBe(1);
    expect(hash.out).toContain('Harness Card hash does not recompute');
    const cellMissing = mutate((files) => {
      files[AUDIT_PATH]['cells'].pop();
    });
    expect(cellMissing.code).toBe(1);
    expect(cellMissing.out).toContain('no cell for');
    const extraFiles = fixture();
    extraFiles[MATRIX]['contrasts'].push(contrast('alfworld/extra', 'deepseek-flash', 3, 4));
    const extraSpace = workspace(extraFiles);
    const extra = run(['--record', 'extra', '--write'], extraSpace.out, extraSpace.source);
    expect(extra.code).toBe(0);
  });
});

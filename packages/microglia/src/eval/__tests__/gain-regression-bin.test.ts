/**
 * The Gain/Regression projection as a process: audited episodes and certified deltas in, one
 * recomputable projection out, with every malformed or disagreeing source refused before a byte is
 * written, plus a smoke against the real r324 audit.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../bin/lib.js';
import { PUBLIC_MATRIX_SCHEMA } from '../public-matrix.js';

const BIN = 'packages/microglia/src/eval/bin/gain-regression.ts';
const MATRIX = 'eval/results/poc-public-matrix-r324.json';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const FLASH_ID = 'alfworld/kind+anyline-vs-none-anyline';
const PRO_ID = 'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro';
const TREATMENT = 'always-in@kind+anyline';
const CONTROL = 'none@anyline';

type Row = readonly [string, string, boolean, number, number, boolean, boolean, string];

/** A four-game pair with one gain, one regression, one both-win and one both-lose. */
function cell(model: string, arm: string, kind: 'T' | 'C'): Record<string, any> {
  const make = (game: number, tWon: boolean, cWon: boolean, trace: string): Row => [
    `game-${String(game)}`, 'examine', arm === TREATMENT ? tWon : cWon,
    tWon && cWon ? 12 : 50, tWon && cWon ? 12 : 50, !tWon && !cWon, false, arm === TREATMENT ? trace : '00',
  ];
  const episodes = [
    make(0, true, false, '00'),   // gain
    make(1, false, true, '000111111100000000'), // regression, recovers at k=10
    make(2, true, true, '00'),    // both win
    make(3, false, false, '00'),  // both lose
  ];
  void kind;
  return { model, arm, games: 4, episodes };
}

function contrast(id: string, model: string): Record<string, any> {
  return { id, lane: 'alfworld', model, metric: 'success@1', baselineArm: CONTROL, candidateArm: TREATMENT,
    baselineAccuracy: 0.5, candidateAccuracy: 0.5, deltaPp: 0, ciLowPp: -10, ciHighPp: 10, p: 1, mdePp: 8,
    verdict: 'BENEFIT', noise: {}, cost: {}, card: {}, rawTrajectoryRef: '', qcri: {} };
}

function fixture(): Record<string, any> {
  return {
    [MATRIX]: {
      schema: PUBLIC_MATRIX_SCHEMA, id: 'poc-public-matrix-r324', command: '', sources: [],
      census: {}, arms: [], dimensions: [], gaps: [],
      contrasts: [contrast(FLASH_ID, 'deepseek-flash'), contrast(PRO_ID, 'deepseek-v4-pro')],
    },
    [AUDIT_PATH]: {
      schema: 'microglia.alfworld-audit/1', id: 'alfworld-audit-r324', max_steps: 50, recovery_ks: [1, 3, 5, 10],
      cells: [
        cell('deepseek-flash', TREATMENT, 'T'), cell('deepseek-flash', CONTROL, 'C'),
        cell('deepseek-v4-pro', TREATMENT, 'T'), cell('deepseek-v4-pro', CONTROL, 'C'),
      ],
      harm: {
        'deepseek-flash': { helped: 1, harmed: 1 },
        'deepseek-v4-pro': { helped: 1, harmed: 1 },
      },
    },
  };
}

function workspace(files: Record<string, unknown>): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'gain-regression-bin-'));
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
  const env = { ...process.env, POC_GAIN_REGRESSION_RESULT_DIR: out };
  if (source !== undefined) env['POC_GAIN_REGRESSION_SOURCE_ROOT'] = source;
  else delete env['POC_GAIN_REGRESSION_SOURCE_ROOT'];
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000,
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

describe('the gain-regression command', () => {
  it('writes a projection from audited sources and recomputes it byte for byte', () => {
    const { out, source } = workspace(fixture());
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[gain-regression] fixture models=deepseek-flash,deepseek-v4-pro games=8 gain=2 regression=2 discordant=4');
    expect(written.out).toContain('Gain=50.00%');
    expect(written.out).toContain('Regression=50.00%');
    expect(written.out).toContain('[gain-regression] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.gain-regression/1');
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(0);
    expect(check.out).toContain('recomputes to itself');
  });

  it('refuses a check with nothing written', () => {
    const { out, source } = workspace(fixture());
    const check = run(['--check', '--record', 'absent'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('no projection');
  });

  it('refuses a stored projection that has drifted after a check', () => {
    const { out, source } = workspace(fixture());
    expect(run(['--record', 'fixture', '--write'], out, source).code).toBe(0);
    const path = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(path, 'utf8'));
    record.pairs[0].regression.ratePct += 1;
    writeFileSync(path, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('does not recompute');
  });

  it('refuses a harm block that disagrees with the audited flips', () => {
    const result = mutate((files) => { files[AUDIT_PATH].harm['deepseek-flash'].harmed = 2; });
    expect(result.code).toBe(1);
    expect(result.out).toContain('harm');
  });

  it('refuses a matrix delta the trace cannot reproduce', () => {
    const result = mutate((files) => { files[MATRIX].contrasts[0].deltaPp = 20; });
    expect(result.code).toBe(1);
    expect(result.out).toContain('delta');
  });

  it('smoke: projects the real r324 audit with the published Gain/Regression', () => {
    const root = mkdtempSync(join(tmpdir(), 'gain-regression-real-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = run(['--record', 'real', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('models=deepseek-flash,deepseek-v4-pro games=548');
    expect(written.out).toContain('Gain=93.51%');
    expect(written.out).toContain('Regression=2.54%');
    expect(written.out).toContain('Gain=42.25%');
    expect(written.out).toContain('Regression=31.25%');
    expect(existsSync(join(out, 'real.json'))).toBe(true);
    const check = run(['--check', '--record', 'real'], out);
    expect(check.code).toBe(0);
    void repoRoot;
  });
});

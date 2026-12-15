/**
 * The cross-replication variance projection as a process: seven archived arm pairs in, one
 * recomputable projection out, with every malformed source refused before a byte is written, plus a
 * smoke against the real archived tau2-bench arms.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = 'packages/microglia/src/eval/bin/cross-rep-variance.ts';
const REPS = [
  ['r312-rep1', 'r312'],
  ['r312-rep2', 'r312'],
  ['r312-rep3', 'r312'],
  ['r314-rep1', 'r314'],
  ['r314-rep2', 'r314'],
  ['r314-rep3', 'r314'],
  ['r314-rep4', 'r314'],
] as const;

function armPath(rep: string, arm: string): string {
  return `eval/results/history/${rep}-arm-${arm}.json`;
}

/** Four games with per-rep flips that vary by rep group. */
function arm(wins: readonly boolean[]): Record<string, any> {
  return { per_task: wins.map((won) => ({ id: `g-${String(wins.indexOf(won))}`, outcomes: [won] })) };
}

function fixture(): Record<string, unknown> {
  const control = [
    [false, false, true, true],
    [false, true, true, true],
    [false, false, false, true],
    [false, false, true, true],
    [false, false, true, true],
    [false, false, true, true],
    [false, false, true, true],
  ];
  const treatment = [
    [true, false, true, false],
    [true, true, false, true],
    [true, true, false, true],
    [true, true, true, false],
    [true, true, true, false],
    [true, true, true, false],
    [true, true, true, false],
  ];
  const files: Record<string, unknown> = {};
  REPS.forEach(([rep], i) => {
    files[armPath(rep, 'reference')] = arm(control[i]!);
    files[armPath(rep, 'memory')] = arm(treatment[i]!);
  });
  return files;
}

function workspace(files: Record<string, unknown>): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'cross-rep-variance-bin-'));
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
  const env = { ...process.env, POC_CROSS_REP_VARIANCE_RESULT_DIR: out };
  if (source !== undefined) env['POC_CROSS_REP_VARIANCE_SOURCE_ROOT'] = source;
  else delete env['POC_CROSS_REP_VARIANCE_SOURCE_ROOT'];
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

describe('the cross-rep variance command', () => {
  it('writes a projection from archived arms and recomputes it byte for byte', () => {
    const { out, source } = workspace(fixture());
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[cross-rep] fixture reps=7 groups=2 games=28');
    expect(written.out).toContain('[cross-rep] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.cross-rep-variance/1');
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
    const file = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8'));
    record.census.gains = 999;
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('does not recompute');
  });

  it('refuses a malformed arm source', () => {
    const files = fixture();
    files[armPath('r312-rep1', 'reference')] = { per_task: 'not-a-list' };
    const { out, source } = workspace(files);
    const result = run(['--record', 'bad', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toContain('per_task');
  });

  it('smoke: projects the real archived arms with the published spread', () => {
    const root = mkdtempSync(join(tmpdir(), 'cross-rep-variance-real-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = run(['--record', 'real', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('reps=7 groups=2 games=280 gains=23 regressions=11');
    expect(written.out).toContain('group=r314 n=4 Gain=75.00');
    expect(written.out).toContain('group=r312 n=3 Gain=41.11');
    expect(existsSync(join(out, 'real.json'))).toBe(true);
    const check = run(['--check', '--record', 'real'], out);
    expect(check.code).toBe(0);
  });
});

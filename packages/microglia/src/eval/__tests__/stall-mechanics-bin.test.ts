/**
 * The no-op stall decomposition as a process: one archived audit in, one recomputable projection
 * out, with every malformed source refused before a byte is written, plus a smoke against the real
 * archived ALFWorld audit.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = 'packages/microglia/src/eval/bin/stall-mechanics.ts';
const AUDIT_REL = 'eval/results/history/alfworld-audit-r324.json';

function cell(model: string, arm: string, rows: readonly unknown[]): Record<string, unknown> {
  return { model, arm, episodes: rows };
}

function episode(id: string, won: boolean, steps: number, trace: string): unknown[] {
  return [id, 'put', won, steps, 1, false, false, trace];
}

/** Two models, each with a control + treatment cell carrying one paired game. */
function audit(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    schema: 'microglia.alfworld-audit/1',
    no_op_chars: 16,
    cells: [
      cell('m1', 'none@anyline', [episode('g1', false, 7, '0001111')]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ],
    ...over,
  };
}

function workspace(value: unknown): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'stall-mechanics-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  const path = join(source, AUDIT_REL);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
  return { out, source };
}

function run(args: readonly string[], out: string, source?: string): { code: number; out: string } {
  const env = { ...process.env, POC_STALL_MECHANICS_RESULT_DIR: out };
  if (source !== undefined) env['POC_STALL_MECHANICS_SOURCE_ROOT'] = source;
  else delete env['POC_STALL_MECHANICS_SOURCE_ROOT'];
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

describe('the stall-mechanics command', () => {
  it('writes a projection from the archived audit and recomputes it byte for byte', () => {
    const { out, source } = workspace(audit());
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[stall-mech] fixture models=1 games=1 gains=1');
    expect(written.out).toContain('[stall-mech] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, unknown>;
    expect(record['schema']).toBe('microglia.stall-mechanics/1');
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(0);
    expect(check.out).toContain('recomputes to itself');
  });

  it('refuses a check with nothing written', () => {
    const { out, source } = workspace(audit());
    const check = run(['--check', '--record', 'absent'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('no projection');
  });

  it('refuses a stored projection that drifted after a check', () => {
    const { out, source } = workspace(audit());
    expect(run(['--record', 'fixture', '--write'], out, source).code).toBe(0);
    const file = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>;
    record['census']['gains'] = 999;
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('does not recompute');
  });

  it('refuses a wrong-schema record', () => {
    const { out, source } = workspace(audit());
    expect(run(['--record', 'fixture', '--write'], out, source).code).toBe(0);
    const file = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>;
    record['schema'] = 'wrong';
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('not a microglia.stall-mechanics');
  });

  it('refuses malformed JSON and non-object audits', () => {
    const badJson = workspace('{not json');
    expect(run(['--record', 'x', '--write'], badJson.out, badJson.source).code).toBe(1);
    const empty = workspace('[]');
    const result = run(['--record', 'x', '--write'], empty.out, empty.source);
    expect(result.code).toBe(1);
  });

  it('refuses an audit with no cells, bad cells and a missing arm', () => {
    const noCells = workspace(audit({ cells: [] }));
    expect(run(['--record', 'x', '--write'], noCells.out, noCells.source).code).toBe(1);
    const badCell = workspace(audit({ cells: [null] }));
    expect(run(['--record', 'x', '--write'], badCell.out, badCell.source).code).toBe(1);
    const oneArm = workspace(audit({ cells: [cell('m1', 'none@anyline', [episode('g1', false, 7, '000')])] }));
    expect(run(['--record', 'x', '--write'], oneArm.out, oneArm.source).code).toBe(1);
  });

  it('refuses duplicate cells and a mismatched no-op sentinel', () => {
    const dup = workspace(audit({ cells: [cell('m1', 'none@anyline', [episode('g1', false, 7, '000')]), cell('m1', 'none@anyline', [episode('g1', false, 7, '000')])] }));
    expect(run(['--record', 'x', '--write'], dup.out, dup.source).code).toBe(1);
    const sentinel = workspace(audit({ no_op_chars: 8 }));
    expect(run(['--record', 'x', '--write'], sentinel.out, sentinel.source).code).toBe(1);
  });

  it('refuses malformed episode rows and mismatched game sets', () => {
    const shortRow = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [[['g1'], 'put', false, 7]]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ] }));

    expect(run(['--record', 'x', '--write'], shortRow.out, shortRow.source).code).toBe(1);
    // Different counts hit the explicit length guard.
    const mismatch = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [episode('g1', false, 7, '000')]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000'), episode('g2', true, 4, '0000')]),
    ] }));
    const result = run(['--record', 'x', '--write'], mismatch.out, mismatch.source);
    expect(result.code).toBe(1);
    expect(result.out).toContain('game sets differ');
    // Same count but a different id hits the missing-game guard.
    const missing = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [episode('g1', false, 7, '000')]),
      cell('m1', 'always-in@kind+anyline', [episode('g2', true, 4, '0000')]),
    ] }));
    const missingResult = run(['--record', 'x', '--write'], missing.out, missing.source);
    expect(missingResult.code).toBe(1);
    expect(missingResult.out).toContain('missing from');
  });

  it('refuses malformed episode fields before writing', () => {
    const badWon = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [['g1', 'put', 'yes', 7, 1, false, false, '000']]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ] }));
    expect(run(['--record', 'x', '--write'], badWon.out, badWon.source).code).toBe(1);
    const badTrace = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [['g1', 'put', false, 7, 1, false, false, '00x']]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ] }));
    expect(run(['--record', 'x', '--write'], badTrace.out, badTrace.source).code).toBe(1);
    const badSteps = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [['g1', 'put', false, -1, 1, false, false, '000']]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ] }));
    expect(run(['--record', 'x', '--write'], badSteps.out, badSteps.source).code).toBe(1);
    const dupEp = workspace(audit({ cells: [
      cell('m1', 'none@anyline', [episode('g1', false, 7, '000'), episode('g1', false, 7, '000')]),
      cell('m1', 'always-in@kind+anyline', [episode('g1', true, 4, '0000')]),
    ] }));
    expect(run(['--record', 'x', '--write'], dupEp.out, dupEp.source).code).toBe(1);
  });

  it('smoke: projects the real archived audit with the published stall reading', () => {
    const root = mkdtempSync(join(tmpdir(), 'stall-mechanics-real-'));
    const out = join(root, 'out');
    mkdirSync(out);
    const written = run(['--record', 'real', '--write'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('models=2 games=548 gains=181 regressions=10 bothWin=203 bothLose=154 emptyTraces=5');
    expect(written.out).toContain('deepseek-v4-pro regression games=5 treat(no-op=34.4 term=25.6');
    expect(written.out).toContain('deepseek-v4-pro K=10 induced=3/5');
    expect(existsSync(join(out, 'real.json'))).toBe(true);
    const check = run(['--check', '--record', 'real'], out);
    expect(check.code).toBe(0);
  });
});

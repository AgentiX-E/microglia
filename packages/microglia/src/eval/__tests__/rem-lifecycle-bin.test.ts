/**
 * The rem-lifecycle command as a process: one fixture in, one recomputable record out, with every
 * malformed fixture and drifted record refused before a byte is trusted, plus a smoke against the
 * real committed fixture.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';

const BIN = 'packages/microglia/src/eval/bin/rem-lifecycle.ts';
const FIXTURE = 'eval/fixtures/rem-lifecycle.json';

function loadRealFixture(): Record<string, unknown> {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, unknown>;
}

function workspace(fixture: Record<string, unknown> | string): { out: string; fixture: string } {
  const root = mkdtempSync(join(tmpdir(), 'rem-lifecycle-bin-'));
  const out = join(root, 'out');
  const fixtureFile = join(root, 'fixture.json');
  mkdirSync(out);
  const payload = typeof fixture === 'string' ? fixture : JSON.stringify(fixture);
  writeFileSync(fixtureFile, payload);
  return { out, fixture: fixtureFile };
}

function run(args: readonly string[], out: string, fixture: string): { code: number; out: string } {
  const env = { ...process.env, POC_REM_LIFECYCLE_RESULT_DIR: out, POC_REM_LIFECYCLE_FIXTURE: fixture };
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

describe('the rem-lifecycle command', () => {
  it('writes a record from the fixture and recomputes it byte for byte', () => {
    const ws = workspace(loadRealFixture());
    const written = run(['--record', 'fixture', '--write'], ws.out, ws.fixture);
    expect(written.code).toBe(0);
    expect(written.out).toContain('metric: rem-lifecycle@use-side@fixture@1');
    expect(written.out).toContain('[rem-lifecycle] wrote');
    const record = JSON.parse(readFileSync(join(ws.out, 'fixture.json'), 'utf8')) as Record<string, unknown>;
    expect(record['schema']).toBe('microglia.rem-lifecycle/1');
    const check = run(['--check', '--record', 'fixture'], ws.out, ws.fixture);
    expect(check.code).toBe(0);
    expect(check.out).toContain('recomputes to itself');
  });

  it('refuses a check with nothing written', () => {
    const ws = workspace(loadRealFixture());
    const check = run(['--check', '--record', 'absent'], ws.out, ws.fixture);
    expect(check.code).toBe(1);
    expect(check.out).toContain('no record');
  });

  it('refuses a stored record that drifted after a check', () => {
    const ws = workspace(loadRealFixture());
    expect(run(['--record', 'fixture', '--write'], ws.out, ws.fixture).code).toBe(0);
    const file = join(ws.out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    (record['verdict'] as Record<string, unknown>)['replicationVerified'] = false;
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], ws.out, ws.fixture);
    expect(check.code).toBe(1);
    expect(check.out).toContain('drifted');
  });

  it('refuses a stored record with the wrong schema', () => {
    const ws = workspace(loadRealFixture());
    expect(run(['--record', 'fixture', '--write'], ws.out, ws.fixture).code).toBe(0);
    const file = join(ws.out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    record['schema'] = 'wrong';
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], ws.out, ws.fixture);
    expect(check.code).toBe(1);
    expect(check.out).toContain('not a microglia.rem-lifecycle/1');
  });

  it('refuses a non-JSON fixture', () => {
    const ws = workspace('not json');
    const result = run(['--record', 'x', '--write'], ws.out, ws.fixture);
    expect(result.code).toBe(1);
    expect(result.out).toContain('not JSON');
  });

  it('refuses a missing fixture', () => {
    const ws = workspace(loadRealFixture());
    const result = run(['--record', 'x', '--write'], ws.out, join(tmpdir(), 'no-such-rem-fixture.json'));
    expect(result.code).toBe(1);
    expect(result.out).toContain('cannot read fixture');
  });

  it('derives the source hash from the fixture bytes, not an inline field', () => {
    const ws = workspace(loadRealFixture());
    expect(run(['--record', 'x', '--write'], ws.out, ws.fixture).code).toBe(0);
    const record = JSON.parse(readFileSync(join(ws.out, 'x.json'), 'utf8')) as { source: { sha256: string } };
    const expected = createHash('sha256').update(readFileSync(ws.fixture)).digest('hex');
    expect(record['source']['sha256']).toBe(expected);
  });

  it('smokes the real committed fixture with all verdicts verified', () => {
    const ws = workspace(loadRealFixture());
    const written = run(['--record', 'real'], ws.out, FIXTURE);
    expect(written.code).toBe(0);
    expect(written.out).toContain('form ordering: true');
    expect(written.out).toContain('compression ratio: 311.11x, verified: true');
    expect(written.out).toContain('gate trigger step: 5, exposures: 1, evicted after step: 5');
    expect(written.out).toContain('lifecycle dominance: true');
    expect(written.out).toContain('misfit observed: true');
    expect(written.out).toContain('replication verified: true');
  });
});

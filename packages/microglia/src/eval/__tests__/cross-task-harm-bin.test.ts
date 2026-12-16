/**
 * The cross-task harm audit as a process: seven archived projections in, one recomputable audit out,
 * with every malformed or disagreeing source refused before a byte is written, plus a smoke against
 * the seven real archived artefacts.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = 'packages/microglia/src/eval/bin/cross-task-harm.ts';
const FILES = [
  'eval/results/poc-gain-regression-r326.json',
  'eval/results/poc-cross-rep-variance-r327.json',
  'eval/results/poc-stall-mechanics-r328.json',
  'eval/results/poc-admission.json',
  'eval/results/poc-out-of-sample.json',
  'eval/results/poc-validity.json',
  'eval/results/poc-ledger.json',
];

function exchange(repaired: number, broken: number): Record<string, unknown> {
  return { repaired, broken, repairable: repaired * 5, breakable: broken * 5, netPp: -0.5 };
}

function docs(over: Record<string, unknown> = {}): Record<string, Record<string, unknown>> {
  const gain = {
    schema: 'microglia.gain-regression/1',
    pairs: [
      { contingency: { gain: 9, regression: 1, gainEligible: 10, regressionEligible: 10 } },
    ],
  };
  const variance = { overall: { net: { meanPct: 5, ciLowPct: 1, ciHighPct: 9 } } };
  const stall = { overall: [{ threshold: 10, inducedRegression: { ratePct: 30 } }] };
  const admission = { exchange: { all: exchange(4, 6) }, ceiling: { admissionPp: 5 } };
  const clustered = { pointPp: -0.5, lowPp: -1, highPct: 0, lowPct: -1, highPp: -0.1 };
  const oos = { train: { clustered, gate: { improvementPp: 1 } } };
  const validity = { verdicts: [{ id: 'P1', holds: true }] };
  const ledger = { replication: { rules: 5, correlation: -0.1, reliability: -0.3 } };
  const out: Record<string, Record<string, unknown>> = {
    [FILES[0]!]: gain,
    [FILES[1]!]: variance,
    [FILES[2]!]: stall,
    [FILES[3]!]: admission,
    [FILES[4]!]: oos,
    [FILES[5]!]: validity,
    [FILES[6]!]: ledger,
  };
  for (const [key, value] of Object.entries(over)) out[key] = value as Record<string, unknown>;
  return out;
}

function workspace(values: Record<string, unknown> | string): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'cross-task-harm-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  const payload = typeof values === 'string' ? docs() : docs(values);
  for (const [rel, value] of Object.entries(payload)) {
    const path = join(source, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  }
  if (typeof values === 'string') writeFileSync(join(source, FILES[3]!), values);
  return { out, source };
}

function run(args: readonly string[], out: string, source?: string): { code: number; out: string } {
  const env = { ...process.env, POC_CROSS_TASK_HARM_RESULT_DIR: out };
  if (source !== undefined) env['POC_CROSS_TASK_HARM_SOURCE_ROOT'] = source;
  else delete env['POC_CROSS_TASK_HARM_SOURCE_ROOT'];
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

describe('the cross-task-harm command', () => {
  it('writes an audit from the archived projections and recomputes it byte for byte', () => {
    const { out, source } = workspace(docs());
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[cross-harm] fixture tasks=2 sources=7');
    expect(written.out).toContain('[cross-harm] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, unknown>;
    expect(record['schema']).toBe('microglia.cross-task-harm/1');
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(0);
    expect(check.out).toContain('recomputes to itself');
  });

  it('refuses a check with nothing written', () => {
    const { out, source } = workspace(docs());
    const check = run(['--check', '--record', 'absent'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('no audit');
  });

  it('refuses a stored audit that drifted after a check', () => {
    const { out, source } = workspace(docs());
    expect(run(['--record', 'fixture', '--write'], out, source).code).toBe(0);
    const file = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    (record['verdict'] as Record<string, unknown>)['positiveCount'] = 999;
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('does not recompute');
  });

  it('refuses a stored record with the wrong schema', () => {
    const { out, source } = workspace(docs());
    expect(run(['--record', 'fixture', '--write'], out, source).code).toBe(0);
    const file = join(out, 'fixture.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    record['schema'] = 'wrong';
    writeFileSync(file, JSON.stringify(record));
    const check = run(['--check', '--record', 'fixture'], out, source);
    expect(check.code).toBe(1);
    expect(check.out).toContain('not a microglia.cross-task-harm/1');
  });

  it('refuses a non-JSON archive and a wrong-schema stored record', () => {
    const { out, source } = workspace('not json');
    expect(run(['--record', 'x', '--write'], out, source).code).toBe(1);
    const good = workspace(docs());
    expect(run(['--record', 'x', '--write'], good.out, good.source).code).toBe(0);
    writeFileSync(join(good.out, 'x.json'), '}{');
    expect(run(['--check', '--record', 'x'], good.out, good.source).code).toBe(1);
  });

  it('refuses a malformed gain pairs list', () => {
    const altered = docs({ [FILES[0]!]: { schema: 'microglia.gain-regression/1' } });
    const { out, source } = workspace(altered);
    expect(run(['--record', 'x', '--write'], out, source).code).toBe(1);
  });

  it('refuses a net that disagrees across archives', () => {
    const altered = docs();
    const admission = altered[FILES[3]!]!;
    (admission['exchange'] as Record<string, unknown>)['all'] = { repaired: 4, broken: 6, repairable: 20, breakable: 30, netPp: -2 };
    const { out, source } = workspace(altered);
    const result = run(['--record', 'x', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toContain('train net disagrees');
  });

  it('refuses a missing validity verdicts list', () => {
    const altered = docs({ [FILES[5]!]: { verdicts: [] } });
    const { out, source } = workspace(altered);
    const result = run(['--record', 'x', '--write'], out, source);
    expect(result.code).toBe(1);
    expect(result.out).toContain('no verdicts');
  });

  it('refuses a non-finite exchange scalar', () => {
    const altered = docs();
    const admission = altered[FILES[3]!]!;
    (admission['exchange'] as Record<string, unknown>)['all'] = { repaired: 'x', broken: 6, repairable: 20, breakable: 30, netPp: -0.5 };
    const { out, source } = workspace(altered);
    expect(run(['--record', 'x', '--write'], out, source).code).toBe(1);
  });

  it('smokes the seven real archived artefacts', () => {
    const { out } = workspace(docs());
    const written = run(['--record', 'real'], out);
    expect(written.code).toBe(0);
    expect(written.out).toContain('alfworld/ALFWorld QCRI 274 games helps=181 harms=10 exchange=18.1000');
    expect(written.out).toContain('bird/BIRD train 7000 / dev 1534 helps=187 harms=237 exchange=0.7890 rate=1.0992 pays=false');
    expect(written.out).toContain('verdict tasks=2 positive=1 negative=1');
  });
});


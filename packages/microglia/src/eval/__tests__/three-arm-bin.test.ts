import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The three-arm command, run as a command.
 *
 * Three refusals and two round trips are asserted here rather than in the module's suite, because all five
 * are properties of the *process*: what it exits with, what it prints, and whether the artefact it writes
 * recomputes. `--check` in particular is only meaningful against a file on disk, and a check that read the
 * reading from memory would pass after the committed file had been edited by hand.
 */

const BIN = 'packages/microglia/src/eval/bin/three-arm.ts';

type Row = { id: string; passed_all: boolean; successes?: number; trials?: number };

function arm(rows: readonly Row[], served: number | undefined, extra: Record<string, unknown> = {}) {
  return {
    id: 'poc-l4',
    model: 'deepseek-chat',
    metrics: { pass4: 0.5, k: 1, tasks: rows.length },
    ...(served === undefined ? {} : { tau2: { recall: { served } } }),
    per_task: rows,
    ...extra,
  };
}

/** `count` tasks where the first `pass` pass, so an arm's row count and its score are one decision. */
function rows(count: number, pass: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    passed_all: index < pass,
    successes: index < pass ? 1 : 0,
    trials: 1,
  }));
}

function run(args: readonly string[], dir: string, files: Record<string, unknown> = {}): { code: number; out: string } {
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(value));
  }
  try {
    const out = execFileSync('npx', ['tsx', BIN, ...args], {
      encoding: 'utf8',
      env: { ...process.env, POC_RESULT_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return { code: 0, out };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

/**
 * The three paths, resolved against the directory the fixtures were written into.
 *
 * Absolute rather than relative because the command runs with the repository as its working directory: a
 * relative path would have the test pass or fail on where `npx` was started from, which is the kind of
 * coupling that makes a suite green on one machine and red on another.
 */
function paths(dir: string): readonly string[] {
  return [
    '--reference',
    join(dir, 'reference.json'),
    '--held',
    join(dir, 'held.json'),
    '--live',
    join(dir, 'live.json'),
  ];
}

describe('the three-arm command', () => {
  it('refuses a grid with an arm missing, by name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(['--reference', join(dir, 'reference.json')], dir);
    expect(code).toBe(1);
    expect(out).toContain('needs three scored artefacts');
  });

  it('refuses a file it cannot read rather than reporting a delta of zero', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(paths(dir), dir);
    expect(code).toBe(1);
    expect(out).toContain('cannot read');
  });

  it('refuses an arm with no rows, which would pair against nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(paths(dir), dir, {
      'reference.json': arm([], 0),
      'held.json': arm(rows(10, 4), 10),
      'live.json': arm(rows(10, 6), 10),
    });
    expect(code).toBe(1);
    expect(out).toContain('carries no per_task rows');
  });

  it('refuses a pack-serving arm whose census is missing, because zero disables the harm branch', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(paths(dir), dir, {
      'reference.json': arm(rows(10, 3), 0),
      'held.json': arm(rows(10, 5), undefined),
      'live.json': arm(rows(10, 7), 10),
    });
    expect(code).toBe(1);
    expect(out).toContain('no tau2.recall.served');
  });

  it('prints the three contrasts and writes a reading that recomputes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const grid = {
      'reference.json': arm(rows(100, 20), 0),
      'held.json': arm(rows(100, 40), 100),
      'live.json': arm(rows(100, 60), 100),
    };
    const written = run([...paths(dir), '--write'], dir, grid);
    expect(written.code).toBe(0);
    expect(written.out).toContain('knowledge: reference -> held delta=20.00pp');
    expect(written.out).toContain('selection: held -> live delta=20.00pp');
    expect(written.out).toContain('net: reference -> live delta=40.00pp');
    expect(written.out).toContain('additive: residue 0.00e+0pp');

    const record = JSON.parse(readFileSync(join(dir, 'poc-three-arm.json'), 'utf8')) as {
      reading: { net: { deltaPp: number; verdict: string } };
      stateDelta: readonly { op: string; path: string; value: { net: string; paired: number } }[];
    };
    expect(record.reading.net.deltaPp).toBeCloseTo(40, 10);
    expect(record.reading.net.verdict).toBe('BENEFIT');
    expect(record.stateDelta[0]?.path).toBe('/hostArms');
    expect(record.stateDelta[0]?.value.net).toBe('BENEFIT');
    expect(record.stateDelta[0]?.value.paired).toBe(100);

    // The check reads the artefact, not the inputs: a reading that recomputed from the inputs would pass
    // even after the committed file had been edited by hand.
    const checked = run(['--check'], dir);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('recomputes to itself');
  });

  it('fails the check when the committed reading was edited by hand', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const grid = {
      'reference.json': arm(rows(100, 20), 0),
      'held.json': arm(rows(100, 40), 100),
      'live.json': arm(rows(100, 60), 100),
    };
    expect(run([...paths(dir), '--write'], dir, grid).code).toBe(0);
    const path = join(dir, 'poc-three-arm.json');
    const record = JSON.parse(readFileSync(path, 'utf8')) as { reading: { net: { deltaPp: number } } };
    // One digit: the kind of edit a reader makes when copying a number into a report by hand.
    record.reading.net.deltaPp = 41;
    writeFileSync(path, JSON.stringify(record));
    const checked = run(['--check'], dir);
    expect(checked.code).toBe(1);
    expect(checked.out).toContain('does not recompute from its own rows');
  });

  it('keeps two grids apart, so the second does not overwrite the reading of the first', () => {
    // R308 runs the same decomposition on the benchmark's forty held-out tasks with the learn half pinned.
    // One record name meant the check chain validated whichever grid ran last, while the other's numbers
    // were still quoted from `history/`.
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const grid = {
      'reference.json': arm(rows(100, 20), 0),
      'held.json': arm(rows(100, 40), 100),
      'live.json': arm(rows(100, 60), 100),
    };
    expect(run([...paths(dir), '--write'], dir, grid).code).toBe(0);
    const named = run([...paths(dir), '--write', '--record', 'poc-three-arm-r308'], dir, grid);
    expect(named.code).toBe(0);
    expect(named.out).toContain(join(dir, 'poc-three-arm-r308.json'));

    // Both files exist, and each check reads its own.
    expect(run(['--check'], dir).code).toBe(0);
    const second = run(['--check', '--record', 'poc-three-arm-r308'], dir);
    expect(second.code).toBe(0);
    expect(second.out).toContain('recomputes to itself');

    // Editing the named record must not affect the default one: two names, two readers.
    const path = join(dir, 'poc-three-arm-r308.json');
    const record = JSON.parse(readFileSync(path, 'utf8')) as { reading: { selection: { deltaPp: number } } };
    record.reading.selection.deltaPp = 0;
    writeFileSync(path, JSON.stringify(record));
    expect(run(['--check', '--record', 'poc-three-arm-r308'], dir).code).toBe(1);
    expect(run(['--check'], dir).code).toBe(0);
  });

  it('refuses a record name it has never written, by path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(['--check', '--record', 'poc-three-arm-r999'], dir);
    expect(code).toBe(1);
    expect(out).toContain(join(dir, 'poc-three-arm-r999.json'));
  });

  it('re-derives a stale record from its own rows instead of asking for a hand edit', () => {
    // R309 changed the revert rule (a sample floor). R307's three-arm record was graded by the old rule,
    // and `--check` refused it — correctly, because the reading no longer recomputed. The rows are the
    // evidence and the reading is a function of them, so `--rewrite` recomputes rather than editing.
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const grid = {
      'reference.json': arm(rows(100, 20), 0),
      'held.json': arm(rows(100, 40), 100),
      'live.json': arm(rows(100, 60), 100),
    };
    expect(run([...paths(dir), '--write'], dir, grid).code).toBe(0);
    const path = join(dir, 'poc-three-arm.json');
    const record = JSON.parse(readFileSync(path, 'utf8')) as {
      reading: { net: { deltaPp: number; verdict: string } };
      source: { reference: string };
    };
    // Break the stored reading the way a rule change does: the numbers stay, the verdict is re-graded.
    record.reading.net.verdict = 'UNRESOLVED';
    const stale = record.reading.net.deltaPp;
    writeFileSync(path, JSON.stringify(record));
    expect(run(['--check'], dir).code).toBe(1);

    const rewritten = run(['--rewrite'], dir);
    expect(rewritten.code).toBe(0);
    expect(rewritten.out).toContain('rewrote');
    // The rows were not touched: the same delta, re-graded to the verdict the rows imply.
    const after = JSON.parse(readFileSync(path, 'utf8')) as typeof record;
    expect(after.reading.net.deltaPp).toBeCloseTo(stale, 10);
    expect(after.reading.net.verdict).toBe('BENEFIT');
    expect(after.source.reference).toBe(record.source.reference);
    expect(run(['--check'], dir).code).toBe(0);
  });

  it('refuses to rewrite a record that does not exist, by path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(['--rewrite', '--record', 'poc-three-arm-r999'], dir);
    expect(code).toBe(1);
    expect(out).toContain(join(dir, 'poc-three-arm-r999.json'));
  });

  it('fails the check with nothing to check, rather than passing on an absent file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'three-arm-'));
    const { code, out } = run(['--check'], dir);
    expect(code).toBe(1);
    expect(out).toContain('A check with nothing to check is not a pass');
  });
});

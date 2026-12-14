import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The noise-floor command, run as a command: the write, the recompute and every refusal the
 * workflow's replicate loop can hit before it uploads a record.
 */

const BIN = 'packages/microglia/src/eval/bin/noise-floor.ts';

function doc(pattern: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const rows = [...pattern].map((mark, index) => ({
    id: `t${String(index + 1)}`,
    passed_all: mark === '1',
    successes: mark === '1' ? 1 : 0,
    trials: 1,
  }));
  return {
    id: 'poc-l4',
    model: 'deepseek/deepseek-flash',
    metrics: { pass4: 0.6, k: 1, tasks: rows.length },
    per_task: rows,
    tau2: { sampling: { temperature: 0, seed: 300 }, cost: { usd: 0.088 } },
    usage: { calls: 100, cost: { usd: 0.088 } },
    ...extra,
  };
}

function run(args: readonly string[], dir: string): { code: number; out: string } {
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

function writeDocs(dir: string, patterns: readonly string[]): string[] {
  return patterns.map((pattern, index) => {
    const path = join(dir, `r${String(index + 1)}.json`);
    writeFileSync(path, JSON.stringify(doc(pattern)));
    return path;
  });
}

function replicateArgs(paths: readonly string[]): string[] {
  return paths.flatMap((path) => ['--replicate', path]);
}

describe('the noise-floor command', () => {
  it('writes a record from repeated draws and recomputes it from its own rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const paths = writeDocs(dir, ['11110', '11100', '11001']);
    const written = run([...replicateArgs(paths), '--write'], dir);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[noise-floor] replicate-1 vs replicate-2: flips=1/5');
    expect(written.out).toContain('[noise-floor] wrote');
    const record = JSON.parse(readFileSync(join(dir, 'poc-noise-floor.json'), 'utf8')) as {
      schema: string;
      source: string[];
      replicates: {
        label: string;
        source: string;
        model: string;
        sampling: { temperature: number | null; seed: number };
        pass4: number;
        costUsd: number;
        calls: number;
        tasks: { id: string; passed_all: boolean }[];
      }[];
      reading: { replicates: number; tasks: number; majorityPassRate: number; meanFlips: number };
    };
    expect(record.schema).toBe('microglia.noise-floor/1');
    expect(record.source).toEqual(paths);
    expect(record.replicates).toHaveLength(3);
    expect(record.replicates[0]).toMatchObject({
      label: 'replicate-1',
      source: paths[0],
      model: 'deepseek/deepseek-flash',
      sampling: { temperature: 0, seed: 300 },
      pass4: 0.6,
      costUsd: 0.088,
      calls: 100,
    });
    expect(record.replicates[0]?.tasks).toHaveLength(5);
    expect(record.reading).toMatchObject({ replicates: 3, tasks: 5, majorityPassRate: 0.6, meanFlips: 2 });

    const checked = run(['--check'], dir);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('recomputes to itself');
    expect(checked.out).toContain('3 draws x 5 task(s) at temperature=0');
  });

  it('prints the reading without writing when --write is not given', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const paths = writeDocs(dir, ['110', '101']);
    const printed = run(replicateArgs(paths), dir);
    expect(printed.code).toBe(0);
    expect(printed.out).toContain('2 draws x 3 task(s)');
    expect(existsSync(join(dir, 'poc-noise-floor.json'))).toBe(false);
  });

  it('stores absent or non-numeric configuration as null rather than inventing values', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const a = join(dir, 'a.json');
    const b = join(dir, 'b.json');
    const bare = doc('110', { model: '', metrics: { pass4: 'n/a' }, tau2: {}, usage: { calls: 'many' } });
    writeFileSync(a, JSON.stringify(bare));
    writeFileSync(b, JSON.stringify(bare));
    const written = run([...replicateArgs([a, b]), '--write'], dir);
    expect(written.code).toBe(0);
    expect(written.out).toContain('temperature=provider-default');
    const record = JSON.parse(readFileSync(join(dir, 'poc-noise-floor.json'), 'utf8')) as {
      replicates: {
        source: string;
        model: string | null;
        sampling: unknown;
        pass4: unknown;
        costUsd: unknown;
        calls: unknown;
      }[];
      reading: { sampling: unknown; model: unknown; majorityPassRate: unknown };
    };
    expect(record.replicates[0]).toMatchObject({
      model: null,
      sampling: null,
      pass4: null,
      costUsd: null,
      calls: null,
    });
    expect(record.reading.sampling).toBeNull();
    expect(record.reading.model).toBeNull();
    expect(record.reading.majorityPassRate).toBeNull();
  });

  it('refuses an invocation with too few draws, a missing path or an unreadable file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    expect(run([], dir).out).toContain('at least two draws');
    expect(run(['--replicate', join(dir, 'a.json')], dir).out).toContain('at least two draws');
    expect(run(['--replicate'], dir).out).toContain('--replicate needs a path');
    const missing = run(
      ['--replicate', join(dir, 'nope.json'), '--replicate', join(dir, 'nope2.json')],
      dir,
    );
    expect(missing.out).toContain('cannot read');
    const notObject = join(dir, 'list.json');
    writeFileSync(notObject, '[]');
    const b = writeDocs(dir, ['11'])[0] as string;
    expect(run(['--replicate', notObject, '--replicate', b], dir).out).toContain('not an artefact object');
  });

  it('refuses a draw with no rows, a malformed row or a malformed sampling block', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const good = writeDocs(dir, ['11'])[0] as string;
    const noRows = join(dir, 'norows.json');
    writeFileSync(noRows, JSON.stringify({ model: 'm', per_task: [] }));
    expect(run(['--replicate', noRows, '--replicate', good], dir).out).toContain('carries no per_task rows');

    const badRow = join(dir, 'badrow.json');
    writeFileSync(badRow, JSON.stringify({ per_task: [1] }));
    expect(run(['--replicate', badRow, '--replicate', good], dir).out).toContain('malformed per_task row');

    const badShape = join(dir, 'badshape.json');
    writeFileSync(
      badShape,
      JSON.stringify({ per_task: [{ id: 3, passed_all: 'yes' }] }),
    );
    expect(run(['--replicate', badShape, '--replicate', good], dir).out).toContain(
      'without a string id and boolean passed_all',
    );

    const badSampling = join(dir, 'badsampling.json');
    writeFileSync(
      badSampling,
      JSON.stringify({ per_task: [{ id: 't1', passed_all: true }, { id: 't2', passed_all: true }], tau2: { sampling: { temperature: 'hot', seed: 1 } } }),
    );
    expect(run(['--replicate', badSampling, '--replicate', good], dir).out).toContain(
      'sampling.temperature must be null or a finite number',
    );
  });

  it('refuses two draws that did not score the same tasks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const a = writeDocs(dir, ['110', '101']);
    const written = run(replicateArgs(a), dir);
    expect(written.code).toBe(0);
    const other = join(dir, 'other.json');
    writeFileSync(other, JSON.stringify(doc('11')));
    const refused = run(['--replicate', a[0] as string, '--replicate', other], dir);
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('did not score the same tasks');
  });

  it('refuses to check a record that is missing, of another schema, or hand-edited', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    expect(run(['--check'], dir).out).toContain('no reading at');

    const paths = writeDocs(dir, ['110', '101']);
    expect(run([...replicateArgs(paths), '--write'], dir).code).toBe(0);
    const recordPath = join(dir, 'poc-noise-floor.json');
    const original = readFileSync(recordPath, 'utf8');

    const wrongSchema = JSON.parse(original) as { schema: string };
    wrongSchema.schema = 'other/1';
    writeFileSync(recordPath, JSON.stringify(wrongSchema));
    expect(run(['--check'], dir).out).toContain("schema is 'other/1'");

    const edited = JSON.parse(original) as { reading: { meanFlips: number } };
    edited.reading.meanFlips = 99;
    writeFileSync(recordPath, JSON.stringify(edited));
    expect(run(['--check'], dir).out).toContain('does not recompute from its own rows');

    writeFileSync(recordPath, JSON.stringify({ schema: 'microglia.noise-floor/1', replicates: [] }));
    expect(run(['--check'], dir).out).toContain('no replicate rows');
    writeFileSync(
      recordPath,
      JSON.stringify({
        schema: 'microglia.noise-floor/1',
        replicates: [
          { label: 'a', tasks: [] },
          { label: 'b', tasks: [{ id: 't1', passed_all: true }] },
        ],
      }),
    );
    expect(run(['--check'], dir).out).toContain('has no label or no task rows');
    writeFileSync(
      recordPath,
      JSON.stringify({
        schema: 'microglia.noise-floor/1',
        replicates: [
          { label: 'a', tasks: [{ id: 't1', passed_all: 'x' }] },
          { label: 'b', tasks: [{ id: 't1', passed_all: true }] },
        ],
      }),
    );
    expect(run(['--check'], dir).out).toContain('no id or no boolean passed_all');
    writeFileSync(
      recordPath,
      JSON.stringify({
        schema: 'microglia.noise-floor/1',
        replicates: [
          { label: 'a', tasks: [{ id: 't1', passed_all: true }] },
          { label: 'b', tasks: [{ id: 't2', passed_all: true }] },
        ],
      }),
    );
    expect(run(['--check'], dir).out).toContain('did not score the same tasks');
  });

  it('names a second record with --record and refuses a flag without a name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-floor-'));
    const paths = writeDocs(dir, ['11110', '11100', '11001']);
    const written = run([...replicateArgs(paths), '--record', 'poc-noise-floor-r314', '--write'], dir);
    expect(written.code).toBe(0);
    expect(written.out).toContain('wrote');
    expect(written.out).toContain('poc-noise-floor-r314.json');
    const checked = run(['--check', '--record', 'poc-noise-floor-r314'], dir);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('poc-noise-floor-r314: the noise floor recomputes to itself');
    const unnamed = run([...replicateArgs(paths), '--record'], dir);
    expect(unnamed.code).toBe(1);
    expect(unnamed.out).toContain('--record needs a name');
  });
});

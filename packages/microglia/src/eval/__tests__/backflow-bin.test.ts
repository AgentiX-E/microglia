import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The backflow command, run as a command: a deterministic slice of a run's per-case rows plus one
 * injected probe per gate rung, adjudicated by the pure gate, the recompute that catches drift, and
 * every refusal a malformed source, a short slice or a hand-edited record meets.
 */

const BIN = 'packages/microglia/src/eval/bin/backflow.ts';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R300-aggregate-screen.json';
const RECORD = 'poc-backflow-r318';

type Row = {
  id: string;
  dbId: string;
  question: string;
  goldSql: string;
};

function rows(count: number): Row[] {
  const out: Row[] = [];
  for (let index = 0; index < count; index += 1) {
    out.push({
      id: `row#${String(index).padStart(3, '0')}`,
      dbId: `db${index % 3}`,
      question: `fixture question ${index}?`,
      goldSql: `fixture answer ${index}`,
    });
  }
  return out;
}

function sourceDoc(perCase: unknown[] = rows(24)): Record<string, unknown> {
  return {
    id: 'run-fixture',
    model: 'model-fixture',
    dataset: 'fixture dev',
    dataset_digest: 'd98b0e3fd87106e9',
    protocol: 'cross-fitted-kfold/3',
    n: { total: perCase.length },
    per_case: perCase,
  };
}

function writeSource(root: string, doc: unknown): void {
  const path = join(root, SOURCE_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof doc === 'string' ? doc : JSON.stringify(doc));
}

function run(
  args: readonly string[],
  out: string,
  source?: string,
): { code: number; out: string } {
  const env: Record<string, string | undefined> = {
    ...process.env,
    POC_RESULT_DIR: out,
    POC_BACKFLOW_SOURCE_ROOT: source,
  };
  if (source === undefined) delete env['POC_BACKFLOW_SOURCE_ROOT'];
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return { code: 0, out: stdout };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? -1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

function workspace(doc: unknown = sourceDoc()): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'backflow-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  writeSource(source, doc);
  return { out, source };
}

describe('the backflow command', () => {
  it('audits the clean slice plus sixteen probes, writes the record and recomputes it', () => {
    const { out, source } = workspace();
    const written = run(['--record', 'fixture', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(
      '[backflow] fixture candidates=32 admitted=16 rejected=16 interception=0.5000 [0.3363, 0.6637]',
    );
    expect(written.out).toContain(
      '[backflow]   reasons holdout-leak=4 eval-contamination=4 lineage-broken=2 oracle-failed=2 ' +
        'empty-patch-passes=2 duplicate=2',
    );
    expect(written.out).toContain(
      '[backflow]   probes dirty=16 intercepted=16 clean=16 falseRejects=0',
    );
    expect(written.out).toContain(`[backflow] wrote ${join(out, 'fixture.json')}`);
    const record = JSON.parse(readFileSync(join(out, 'fixture.json'), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.backflow/1');
    expect(record['id']).toBe('fixture');
    expect(record['source']).toBe(SOURCE_PATH);
    expect(record['command']).toBe('pnpm eval:backflow -- --record fixture --write');
    expect(record['candidates']).toHaveLength(32);
    expect(record['probes']).toEqual({ dirty: 16, intercepted: 16, clean: 16, falseRejects: 0 });
    expect(record['audit']['totals']).toEqual({
      candidates: 32,
      admitted: 16,
      rejected: 16,
      interceptionRate: 0.5,
      wilsonLow: 0.3363,
      wilsonHigh: 0.6637,
    });
    expect(record['audit']['rows']).toHaveLength(32);

    const checked = run(['--record', 'fixture', '--check'], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out.trim()).toBe('[backflow] fixture: the backflow audit recomputes to itself');
  });

  it('defaults the record name when --record is omitted and writes then checks it', () => {
    const { out, source } = workspace();
    const written = run(['--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain(`[backflow] wrote ${join(out, `${RECORD}.json`)}`);
    const checked = run(['--check'], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out.trim()).toBe(`[backflow] ${RECORD}: the backflow audit recomputes to itself`);
  });

  it('recomputes the committed record from the real run source', () => {
    const out = join(process.cwd(), 'eval', 'results');
    const checked = run(['--check', '--record', RECORD], out);
    expect(checked.code).toBe(0);
    expect(checked.out.trim()).toBe(`[backflow] ${RECORD}: the backflow audit recomputes to itself`);
  });

  it('refuses a missing record, a wrong schema and a record edited after it was written', () => {
    const { out, source } = workspace();
    const missing = run(['--check', '--record', 'absent'], out, source);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('no reading at');

    writeFileSync(join(out, 'wrong.json'), JSON.stringify({ schema: 'other/1' }));
    const wrong = run(['--check', '--record', 'wrong'], out, source);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain("' is not a microglia.backflow/1 record");

    expect(run(['--record', 'tamper', '--write'], out, source).code).toBe(0);
    const recordPath = join(out, 'tamper.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, any>;
    record['audit']['rows'][0]['verdict'] = 'reject';
    writeFileSync(recordPath, JSON.stringify(record));
    const tampered = run(['--check', '--record', 'tamper'], out, source);
    expect(tampered.code).toBe(1);
    expect(tampered.out).toContain('the backflow audit does not recompute from its source');

    const record2 = JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, any>;
    record2['candidates'][0]['expected'] = 'edited';
    writeFileSync(recordPath, JSON.stringify(record2));
    const candidateTampered = run(['--check', '--record', 'tamper'], out, source);
    expect(candidateTampered.code).toBe(1);
    expect(candidateTampered.out).toContain('the backflow audit does not recompute from its source');
  });

  it('refuses a missing or non-object source document', () => {
    const empty = workspace();
    rmSync(join(empty.source, SOURCE_PATH));
    const missing = run(['--record', 'x'], empty.out, empty.source);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain("cannot read 'eval/results/poc-sota-bird-dev-R300-aggregate-screen.json'");

    const broken = workspace('{not json');
    expect(run(['--record', 'x'], broken.out, broken.source).out).toContain('is not JSON');

    const notObject = workspace([1, 2, 3]);
    expect(run(['--record', 'x'], notObject.out, notObject.source).out).toContain('must be a JSON object');
  });

  it('refuses a source whose identity field is missing', () => {
    for (const field of ['id', 'model', 'dataset', 'dataset_digest', 'protocol'] as const) {
      const doc = sourceDoc();
      delete doc[field];
      const malformed = workspace(doc);
      const result = run(['--record', 'x'], malformed.out, malformed.source);
      expect(result.code, field).toBe(1);
      expect(result.out, field).toContain(`source.${field} must be a non-empty string`);
    }
  });

  it('refuses malformed source metadata and per-case entries', () => {
    const badN = sourceDoc();
    badN['n'] = 'bad';
    const badNWorkspace = workspace(badN);
    const badNResult = run(['--record', 'x'], badNWorkspace.out, badNWorkspace.source);
    expect(badNResult.code).toBe(1);
    expect(badNResult.out).toContain('source.n must be an object');

    const badN2 = workspace({ ...sourceDoc(), n: { total: 3 } });
    expect(run(['--record', 'x'], badN2.out, badN2.source).out).toContain(
      'source.n.total must be an integer of at least 16',
    );
    const badCases = workspace({ ...sourceDoc(), per_case: 'bad' });
    expect(run(['--record', 'x'], badCases.out, badCases.source).out).toContain(
      'source.per_case must be a list',
    );
    const badRow = workspace({ ...sourceDoc(), per_case: [null] });
    expect(run(['--record', 'x'], badRow.out, badRow.source).out).toContain(
      'source.per_case[0] must be an object',
    );
  });

  it('refuses a short slice, a slice without extras, and a slice whose clean rows duplicate each other', () => {
    const usable = rows(24).map((row, index) =>
      index < 10 ? { ...row, goldSql: '' } : row,
    );
    const short = workspace(sourceDoc(usable));
    const shortResult = run(['--record', 'x'], short.out, short.source);
    expect(shortResult.code).toBe(1);
    expect(shortResult.out).toContain('carries 14 usable rows; 16 are needed for the slice');

    const exact = workspace(sourceDoc(rows(16)));
    const exactResult = run(['--record', 'x'], exact.out, exact.source);
    expect(exactResult.code).toBe(1);
    expect(exactResult.out).toContain('carries 0 rows outside the slice; 4 are needed');
    // A run with some rows missing a field keeps walking past them; unusable entries are skipped,
    // not turned into candidates, so the slice is drawn from the remainder.
    const skipped = rows(24).map((row, index) =>
      index === 0 ? { id: '', dbId: '', question: '', goldSql: '' } : index === 1 ? { ...row, question: ' ' } : row,
    );
    const skippedResult = workspace(sourceDoc(skipped));
    expect(run(['--record', 'x'], skippedResult.out, skippedResult.source).code).toBe(0);

    const base = rows(24);
    const duplicated = base.map((row, index) =>
      index === 1
        ? { ...row, dbId: base[0]!.dbId, question: base[0]!.question, goldSql: base[0]!.goldSql }
        : row,
    );
    const dup = workspace(sourceDoc(duplicated));
    const dupResult = run(['--record', 'x'], dup.out, dup.source);
    expect(dupResult.code).toBe(1);
    expect(dupResult.out).toContain(
      'the gate disagreed with the registered expectation for bf-c02: expected admit, got reject/duplicate',
    );
  });
});

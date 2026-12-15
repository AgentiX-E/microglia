import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The harm-audit command, run as a command: a small fixture record through --write, the committed
 * record through --check, and every refusal a malformed source or record meets.
 */

const BIN = 'packages/microglia/src/eval/bin/harm-audit.ts';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const RECORD = 'poc-harm-audit-r320';

function caseRow(index: number): Record<string, unknown> {
  const gained = index === 1;
  const lost = index === 2;
  return {
    id: `row#${String(index)}`,
    dbId: index % 2 === 0 ? 'db-x' : 'db-y',
    correct: gained,
    withoutMemoryCorrect: lost,
    predictedSql: `SELECT ${String(index + 1)}`,
    baselineSql: 'SELECT 0',
    parseOk: true,
    execOk: true,
    coverage: 0.25,
    packIdList: [`rule-${String(index % 2)}`],
  };
}

function sourceDoc(rows: unknown[] = [caseRow(0), caseRow(1), caseRow(2), caseRow(3)]): Record<string, unknown> {
  return {
    id: 'poc-sota-bird-dev-R319-bird-dev-bill',
    dataset: 'BIRD dev',
    n: { eval: rows.length },
    per_case: rows,
  };
}

function writeSource(root: string, doc: unknown): void {
  const path = join(root, SOURCE_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof doc === 'string' ? doc : JSON.stringify(doc));
}

function run(args: readonly string[], out: string, source?: string): { code: number; out: string } {
  const env: Record<string, string | undefined> = {
    ...process.env,
    POC_RESULT_DIR: out,
  };
  if (source === undefined) delete env['POC_HARM_AUDIT_SOURCE_ROOT'];
  else env['POC_HARM_AUDIT_SOURCE_ROOT'] = source;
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

function workspace(doc: unknown = sourceDoc()): { root: string; out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'harm-audit-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  writeSource(source, doc);
  return { root, out, source };
}

describe('the harm-audit command', () => {
  it('writes the default record, prints every stratum and recomputes it', () => {
    const { root, out, source } = workspace();
    try {
      const written = run(['--write'], out, source);
      expect(written.code).toBe(0);
      expect(written.out).toContain('[harm-audit] n=4 mutated=4 rate=1.0000 precision=0.5000');
      expect(written.out).toContain('[harm-audit] classes stable-correct=0 stable-wrong=2 gained=1 lost=1');
      expect(written.out).toContain(`[harm-audit] wrote ${join(out, `${RECORD}.json`)}`);
      const record = JSON.parse(readFileSync(join(out, `${RECORD}.json`), 'utf8')) as Record<string, any>;
      expect(record['schema']).toBe('microglia.harm-audit/1');
      expect(record['id']).toBe(RECORD);
      expect(record['source']).toBe(SOURCE_PATH);
      expect(record['prereg']).toBe('prereg/R320-harm-audit.md');
      expect(record['command']).toBe(`pnpm eval:harm-audit -- --record ${RECORD} --write`);
      expect(record['report']['n']).toBe(4);
      expect(record['report']['mutation']['mutated']).toBe(4);
      const checked = run(['--check'], out, source);
      expect(checked.code).toBe(0);
      expect(checked.out.trim()).toBe(`[harm-audit] ${RECORD}: the harm audit recomputes to itself`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('writes a named record without a trailing flag value and refuses an empty name', () => {
    const { root, out, source } = workspace();
    try {
      const written = run(['--record', 'fixture', '--write'], out, source);
      expect(written.code).toBe(0);
      expect(written.out).toContain(`[harm-audit] wrote ${join(out, 'fixture.json')}`);
      const checked = run(['--check', '--record', 'fixture'], out, source);
      expect(checked.code).toBe(0);
      const refused = run(['--record', '', '--write'], out, source);
      expect(refused.code).toBe(1);
      expect(refused.out).toContain('[harm-audit] --record needs a name');
      const bare = run(['--record'], out, source);
      expect(bare.code).toBe(1);
      expect(bare.out).toContain('[harm-audit] --record needs a name');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('recomputes the committed record from the real R319 source', () => {
    const out = join(process.cwd(), 'eval', 'results');
    const checked = run(['--check', '--record', RECORD], out);
    expect(checked.code).toBe(0);
    expect(checked.out.trim()).toBe(`[harm-audit] ${RECORD}: the harm audit recomputes to itself`);
  });

  it('refuses a source it cannot read or parse', () => {
    const missing = run(['--write'], tmpdir(), join(tmpdir(), 'no-such-harm-audit-src'));
    expect(missing.code).toBe(1);
    expect(missing.out).toContain("[harm-audit] cannot read 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json'");

    const { root, out, source } = workspace('not json');
    try {
      const badJson = run(['--write'], out, source);
      expect(badJson.code).toBe(1);
      expect(badJson.out).toContain('is not JSON');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a source whose identity, sample or rows do not match the schema', () => {
    const cases: readonly [string, unknown, string][] = [
      ['a list instead of an object', [] as unknown[], 'is not an object'],
      ['another id', { ...sourceDoc(), id: 'other' }, "is 'other', not 'poc-sota-bird-dev-R319-bird-dev-bill'"],
      ['another dataset', { ...sourceDoc(), dataset: 'BIRD train' }, "is dataset 'BIRD train', not 'BIRD dev'"],
      ['a non-integer sample', { ...sourceDoc(), n: { eval: 'four' } }, 'source.n.eval must be a positive integer'],
      ['a zero sample', { ...sourceDoc(), n: { eval: 0 } }, 'source.n.eval must be a positive integer'],
      ['no per_case', { ...sourceDoc(), per_case: undefined }, 'source.per_case must be a non-empty list'],
      ['an empty per_case', { ...sourceDoc(), per_case: [] }, 'source.per_case must be a non-empty list'],
      ['a truncated per_case', { ...sourceDoc(), n: { eval: 9 } }, 'source carries 4 cases but n.eval states 9'],
      ['a row that is not an object', sourceDoc([null]), 'source.per_case[0] is not an object'],
      ['a packIdList that is not a list', sourceDoc([{ ...caseRow(0), packIdList: 'rule-0' }]), 'packIdList must be a list'],
      ['an empty rule id', sourceDoc([{ ...caseRow(0), packIdList: [''] }]), 'packIdList[0] must be a non-empty string'],
      ['a non-numeric coverage', sourceDoc([{ ...caseRow(0), coverage: '0.5' }]), 'coverage must be a finite number'],
      ['a missing id', sourceDoc([{ ...caseRow(0), id: '' }]), '].id must be a non-empty string'],
      ['a non-boolean flag', sourceDoc([{ ...caseRow(0), correct: 'yes' }]), '].correct must be a boolean'],
    ];
    for (const [name, doc, expected] of cases) {
      const { root, out, source } = workspace(doc);
      try {
        const result = run(['--write'], out, source);
        expect(result.code, name).toBe(1);
        expect(result.out, name).toContain(expected);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  it('refuses a check with no record, a foreign schema or a hand-edited number', () => {
    const { root, out, source } = workspace();
    try {
      const absent = run(['--check'], out, source);
      expect(absent.code).toBe(1);
      expect(absent.out).toContain('no reading at');
      const path = join(out, 'fixture.json');
      writeFileSync(path, JSON.stringify({ schema: 'other/1' }));
      const foreign = run(['--check', '--record', 'fixture'], out, source);
      expect(foreign.code).toBe(1);
      expect(foreign.out).toContain('is not a microglia.harm-audit/1 record');
      writeFileSync(path, JSON.stringify({ schema: 'microglia.harm-audit/1', id: 'fixture', report: { n: 99 } }));
      const tampered = run(['--check', '--record', 'fixture'], out, source);
      expect(tampered.code).toBe(1);
      expect(tampered.out).toContain('does not recompute from its source');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

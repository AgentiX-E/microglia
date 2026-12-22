import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The gate-headroom command, run as a command: a small fixture record through --write, the
 * committed record through --check, and every refusal a malformed source or record meets.
 */

const BIN = 'packages/microglia/src/eval/bin/gate-headroom.ts';
const SOURCE_PATH = 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json';
const RECORD = 'poc-gate-headroom-r321';

const ITEMS: Record<string, unknown>[] = [
  { fold: 0, id: 'r1', statement: 'alpha rule', when: 'alpha', domain: 'db-a' },
  { fold: 1, id: 'r1', statement: 'beta rule', when: null, domain: null },
];

function caseRow(index: number): Record<string, unknown> {
  const gained = index % 2 === 0;
  return {
    id: `row#${String(index)}`,
    dbId: 'db-a',
    fold: index < 2 ? 0 : 1,
    difficulty: 'simple',
    question: 'alpha beta',
    correct: gained,
    withoutMemoryCorrect: !gained,
    coverage: gained ? 0.8 : 0.2,
    packChars: gained ? 100 : 40,
    packIdList: ['r1'],
  };
}

function sourceDoc(
  rows: unknown[] = [caseRow(0), caseRow(1), caseRow(2), caseRow(3)],
  items: unknown[] = ITEMS,
): Record<string, unknown> {
  return {
    id: 'poc-sota-bird-dev-R319-bird-dev-bill',
    dataset: 'BIRD dev',
    n: { eval: rows.length },
    items,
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
  if (source === undefined) delete env['POC_GATE_HEADROOM_SOURCE_ROOT'];
  else env['POC_GATE_HEADROOM_SOURCE_ROOT'] = source;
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
  const root = mkdtempSync(join(tmpdir(), 'gate-headroom-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  writeSource(source, doc);
  return { root, out, source };
}

describe('the gate-headroom command', () => {
  it('writes the default record, prints every reading and recomputes it', () => {
    const { root, out, source } = workspace();
    try {
      const written = run(['--write'], out, source);
      expect(written.code).toBe(0);
      expect(written.out).toContain(
        '[gate-headroom] n=4 ceiling=+50.00pp none=0.5000 memory=0.5000 delta=+0.00pp mde=140.10pp',
      );
      expect(written.out).toContain('[gate-headroom] feature coverage auc=1.0000 z=+1.55 p=0.1213 holm=0.9707 clears=false');
      expect(written.out).toContain('[gate-headroom] verdict no-gate actionable=0');
      expect(written.out).toContain(`[gate-headroom] wrote ${join(out, `${RECORD}.json`)}`);
      const record = JSON.parse(readFileSync(join(out, `${RECORD}.json`), 'utf8')) as Record<string, any>;
      expect(record['schema']).toBe('microglia.gate-headroom/1');
      expect(record['id']).toBe(RECORD);
      expect(record['source']).toBe(SOURCE_PATH);
      expect(record['prereg']).toBe('prereg/R321-gate-headroom.md');
      expect(record['command']).toBe(`pnpm eval:gate-headroom -- --record ${RECORD} --write`);
      expect(record['report']['n']).toBe(4);
      expect(record['report']['features']).toHaveLength(8);
      expect(record['report']['policies']).toHaveLength(8);
      expect(record['report']['verdict']).toBe('no-gate');
      const checked = run(['--check'], out, source);
      expect(checked.code).toBe(0);
      expect(checked.out.trim()).toBe(`[gate-headroom] ${RECORD}: the gate headroom recomputes to itself`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('writes a named record without a trailing flag value and refuses an empty name', () => {
    const { root, out, source } = workspace();
    try {
      const written = run(['--record', 'fixture', '--write'], out, source);
      expect(written.code).toBe(0);
      expect(written.out).toContain(`[gate-headroom] wrote ${join(out, 'fixture.json')}`);
      const checked = run(['--check', '--record', 'fixture'], out, source);
      expect(checked.code).toBe(0);
      const refused = run(['--record', '', '--write'], out, source);
      expect(refused.code).toBe(1);
      expect(refused.out).toContain('[gate-headroom] --record needs a name');
      const bare = run(['--record'], out, source);
      expect(bare.code).toBe(1);
      expect(bare.out).toContain('[gate-headroom] --record needs a name');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('recomputes the committed record from the real R319 source', () => {
    const out = join(process.cwd(), 'eval', 'results');
    const checked = run(['--check', '--record', RECORD], out);
    expect(checked.code).toBe(0);
    expect(checked.out.trim()).toBe(`[gate-headroom] ${RECORD}: the gate headroom recomputes to itself`);
  });

  it('refuses a source it cannot read or parse', () => {
    const missing = run(['--write'], tmpdir(), join(tmpdir(), 'no-such-gate-headroom-src'));
    expect(missing.code).toBe(1);
    expect(missing.out).toContain("[gate-headroom] cannot read 'eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json'");

    const { root, out, source } = workspace('not json');
    try {
      const badJson = run(['--write'], out, source);
      expect(badJson.code).toBe(1);
      expect(badJson.out).toContain('is not JSON');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a source whose identity, sample, rows or items do not match the schema', () => {
    const cases: readonly [string, unknown, string][] = [
      ['a list instead of an object', [] as unknown[], 'is not an object'],
      ['another id', { ...sourceDoc(), id: 'other' }, "is 'other', not 'poc-sota-bird-dev-R319-bird-dev-bill'"],
      ['another dataset', { ...sourceDoc(), dataset: 'BIRD train' }, "is dataset 'BIRD train', not 'BIRD dev'"],
      ['a non-integer sample', { ...sourceDoc(), n: { eval: 'four' } }, 'source.n.eval must be a positive integer'],
      ['a zero sample', { ...sourceDoc(), n: { eval: 0 } }, 'source.n.eval must be a positive integer'],
      ['no per_case', { ...sourceDoc(), per_case: undefined }, 'source.per_case must be a non-empty list'],
      ['an empty per_case', { ...sourceDoc(), per_case: [] }, 'source.per_case must be a non-empty list'],
      ['a truncated per_case', { ...sourceDoc(), n: { eval: 9 } }, 'source carries 4 cases but n.eval states 9'],
      ['no items', { ...sourceDoc(), items: undefined }, 'source.items must be a non-empty list'],
      ['empty items', sourceDoc(undefined, []), 'source.items must be a non-empty list'],
      ['a duplicate item key', sourceDoc(undefined, [...ITEMS, ITEMS[0]]), "two rows for fold 0 and id 'r1'"],
      ['an item without an id', sourceDoc(undefined, [{ ...ITEMS[0], id: '' }]), 'source.items[0].id must be a non-empty string'],
      ['an item with a non-integer fold', sourceDoc(undefined, [{ ...ITEMS[0], fold: 0.5 }]), 'source.items[0].fold must be an integer'],
      ['an item with an empty statement', sourceDoc(undefined, [{ ...ITEMS[0], statement: '' }]), 'source.items[0].statement must be a non-empty string'],
      ['an item with a numeric when', sourceDoc(undefined, [{ ...ITEMS[0], when: 5 }]), 'source.items[0].when must be a string or null'],
      ['an item with a numeric domain', sourceDoc(undefined, [{ ...ITEMS[0], domain: 5 }]), 'source.items[0].domain must be a string or null'],
      ['a row that is not an object', sourceDoc([null]), 'source.per_case[0] is not an object'],
      ['a packIdList that is not a list', sourceDoc([{ ...caseRow(0), packIdList: 'r1' }]), 'packIdList must be a list'],
      ['an empty rule id', sourceDoc([{ ...caseRow(0), packIdList: [''] }]), 'packIdList[0] must be a non-empty string'],
      [
        'a served id with no item in its own fold',
        sourceDoc([{ ...caseRow(0), fold: 2, packIdList: ['r1'] }]),
        "names 'r1', which has no item row in fold 2",
      ],
      ['a non-numeric coverage', sourceDoc([{ ...caseRow(0), coverage: '0.5' }]), 'coverage must be a finite number'],
      ['a non-numeric pack length', sourceDoc([{ ...caseRow(0), packChars: '100' }]), 'packChars must be a finite number'],
      ['a non-integer row fold', sourceDoc([{ ...caseRow(0), fold: 1.5 }]), 'fold must be an integer'],
      ['a missing id', sourceDoc([{ ...caseRow(0), id: '' }]), '].id must be a non-empty string'],
      ['a missing dbId', sourceDoc([{ ...caseRow(0), dbId: '' }]), '].dbId must be a non-empty string'],
      ['a missing difficulty', sourceDoc([{ ...caseRow(0), difficulty: '' }]), '].difficulty must be a non-empty string'],
      ['a missing question', sourceDoc([{ ...caseRow(0), question: '' }]), '].question must be a non-empty string'],
      ['a non-boolean flag', sourceDoc([{ ...caseRow(0), correct: 'yes' }]), '].correct must be a boolean'],
      ['a non-boolean baseline flag', sourceDoc([{ ...caseRow(0), withoutMemoryCorrect: 1 }]), '].withoutMemoryCorrect must be a boolean'],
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
  }, 120_000);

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
      expect(foreign.out).toContain('is not a microglia.gate-headroom/1 record');
      writeFileSync(path, JSON.stringify({ schema: 'microglia.gate-headroom/1', id: 'fixture', report: { n: 99 } }));
      const tampered = run(['--check', '--record', 'fixture'], out, source);
      expect(tampered.code).toBe(1);
      expect(tampered.out).toContain('does not recompute from its source');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

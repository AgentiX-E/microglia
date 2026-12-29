import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The factorial-matrix command as a process: the two committed ALFWorld readings and the audit
 * record in, one recomputable 2x2 projection out, and every malformed source refused before write.
 */

const BIN = 'packages/microglia/src/eval/bin/factorial-matrix.ts';
const FLASH = 'eval/results/history/alfworld-r186-reading.json';
const PRO = 'eval/results/history/alfworld-r323-reading.json';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r324.json';
const TREATMENT = 'always-in@kind+anyline';
const CONTROL = 'none@anyline';

function readingDoc(treatment: number, control: number, model?: string): Record<string, any> {
  return {
    bill: { usd: 1, calls: 100 },
    readings: [
      {
        ...(model === undefined ? {} : { model }),
        treatment: TREATMENT,
        control: CONTROL,
        games: 2,
        wins: { [TREATMENT]: treatment, [CONTROL]: control },
        rate: { [TREATMENT]: treatment / 2, [CONTROL]: control / 2 },
        paired: { delta: 0.5, ci_low: 0.1, ci_high: 0.9, p_two_sided: 0.5, seed: 1 },
        mde: 0.5,
        discordant: { total: 1, treatment_only: 1, control_only: 0 },
      },
    ],
  };
}

function auditCell(model: string, arm: string, won: boolean[], recovered = 1): Record<string, any> {
  return {
    model,
    arm,
    games: 2,
    episodes: won.map((value, index) => [`g${index}`, 'examine', value, 2, 2, false, false, '0']),
    cost: { usd: 0.1, calls: 10, slices: 1 },
    recovery: {
      anomalyEpisodes: 1,
      perK: {
        '1': { recovered, rate: recovered, ciLow: 0, ciHigh: 1 },
        '3': { recovered, rate: recovered, ciLow: 0, ciHigh: 1 },
        '5': { recovered, rate: recovered, ciLow: 0, ciHigh: 1 },
        '10': { recovered, rate: recovered, ciLow: 0, ciHigh: 1 },
      },
    },
  };
}

function fixture(): Record<string, any> {
  return {
    [FLASH]: readingDoc(2, 1),
    [PRO]: readingDoc(1, 0, 'deepseek-v4-pro'),
    [AUDIT_PATH]: {
      schema: 'microglia.alfworld-audit/1',
      id: 'alfworld-audit-r324',
      recovery_ks: [1, 3, 5, 10],
      cells: [
        auditCell('deepseek-flash', TREATMENT, [true, true]),
        auditCell('deepseek-flash', CONTROL, [true, false]),
        auditCell('deepseek-v4-pro', TREATMENT, [true, false]),
        auditCell('deepseek-v4-pro', CONTROL, [false, false]),
      ],
    },
  };
}

function writeTree(root: string, files: Record<string, unknown>): void {
  for (const [rel, value] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
  }
}

function workspace(files: Record<string, unknown> = fixture()): { out: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), 'factorial-bin-'));
  const out = join(root, 'out');
  const source = join(root, 'src');
  mkdirSync(out);
  mkdirSync(source);
  writeTree(source, files);
  return { out, source };
}

function run(args: readonly string[], out: string, source: string): { code: number; out: string } {
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8',
      env: { ...process.env, POC_FACTORIAL_RESULT_DIR: out, POC_FACTORIAL_SOURCE_ROOT: source },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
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
  return run(['--record', 'fixture', '--write'], out, source);
}

describe('the factorial-matrix command', () => {
  it('projects the 2x2 grid and recomputes it byte for byte', () => {
    const { out, source } = workspace();
    const written = run(['--record', 'fixture-grid', '--write'], out, source);
    expect(written.code).toBe(0);
    expect(written.out).toContain('[factorial] fixture-grid cells=4 models=deepseek-flash,deepseek-v4-pro');
    expect(written.out).toContain('hv/mv=');
    expect(written.out).toContain('[factorial] rr deepseek-flash/always-in@kind+anyline episodes=1');
    expect(written.out).toContain('[factorial] wrote');
    const record = JSON.parse(readFileSync(join(out, 'fixture-grid.json'), 'utf8')) as Record<string, any>;
    expect(record['schema']).toBe('microglia.factorial-matrix/1');
    expect(record['design']['cells']).toBe(4);
    expect(record['sources'].map((source: { path: string }) => source.path)).toEqual([AUDIT_PATH, FLASH, PRO]);
    expect(record['sources'][0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(record['cells'].map((cell: { wins: number }) => cell.wins)).toEqual([2, 1, 1, 0]);
    expect(record['variance']['meanMvPp2']).toBeGreaterThan(0);
    const checked = run(['--check', '--record', 'fixture-grid'], out, source);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('the factorial matrix recomputes to itself');
    const dry = run(['--record', 'dry'], out, source);
    expect(dry.code).toBe(0);
    expect(existsSync(join(out, 'dry.json'))).toBe(false);
    const bare = run(['--write'], out, source);
    expect(bare.code).toBe(0);
    expect(existsSync(join(out, 'poc-factorial-matrix.json'))).toBe(true);
  });

  it('refuses a missing record, a wrong schema and a record that no longer recomputes', () => {
    const { out, source } = workspace();
    const missing = run(['--check', '--record', 'absent'], out, source);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('no reading at');
    writeFileSync(join(out, 'wrong.json'), JSON.stringify({ schema: 'other' }));
    const wrong = run(['--check', '--record', 'wrong'], out, source);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('is not a microglia.factorial-matrix/1 record');
    expect(run(['--record', 'tampered', '--write'], out, source).code).toBe(0);
    const recordPath = join(out, 'tampered.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, any>;
    record['variance']['meanMvPp2'] = 0;
    writeFileSync(recordPath, JSON.stringify(record));
    const tampered = run(['--check', '--record', 'tampered'], out, source);
    expect(tampered.code).toBe(1);
    expect(tampered.out).toContain('does not recompute from its sources');
  });

  it('refuses malformed reading and audit sources', () => {
    const cases: [string, (files: Record<string, any>) => void, RegExp][] = [
      ['missing reading file', (files) => { delete files[FLASH]; }, /cannot read/],
      ['invalid JSON', (files) => { files[PRO] = '{oops'; }, /is not JSON/],
      ['empty readings', (files) => { files[FLASH] = { readings: [] }; }, /readings must be a non-empty list/],
      ['non-object reading doc', (files) => { files[FLASH] = []; }, /is not an object/],
      ['no matching reading', (files) => {
        files[FLASH].readings[0].control = 'other';
      }, /no 'always-in@kind\+anyline vs none@anyline' reading/],
      ['bad games', (files) => { files[FLASH].readings[0].games = 0; }, /games must be a positive integer/],
      ['bad wins', (files) => { files[FLASH].readings[0].wins[TREATMENT] = 9; }, /wins\[/],
      ['empty model', (files) => { files[PRO].readings[0].model = ''; }, /empty model/],
      ['conflicting models', (files) => {
        files[FLASH].readings[0].model = 'one';
        files[FLASH].readings.push({ ...files[FLASH].readings[0], model: 'two' });
      }, /disagree about their model/],
      ['no model and no legacy default', (files) => { delete files[PRO].readings[0].model; }, /no legacy default/],
      ['same model both sides', (files) => { files[PRO].readings[0].model = 'deepseek-flash'; }, /same model/],
      ['bad audit schema', (files) => { files[AUDIT_PATH].schema = 'other'; }, /is not an alfworld-audit record/],
      ['bad audit ks', (files) => { files[AUDIT_PATH].recovery_ks = [1, 3]; }, /recovery_ks must be/],
      ['empty audit cells', (files) => { files[AUDIT_PATH].cells = []; }, /cells must be a non-empty list/],
      ['audit not object', (files) => { files[AUDIT_PATH] = []; }, /is not an object/],
      ['duplicate audit cell', (files) => {
        files[AUDIT_PATH].cells.push(files[AUDIT_PATH].cells[0]);
      }, /duplicate cell/],
      ['audit episode count mismatch', (files) => {
        files[AUDIT_PATH].cells[0].episodes.push(files[AUDIT_PATH].cells[0].episodes[0]);
      }, /carries 3 episodes for 2 games/],
      ['missing audit cell', (files) => { files[AUDIT_PATH].cells.pop(); }, /no cell for/],
      ['audited games disagree', (files) => {
        files[AUDIT_PATH].cells[0].games = 3;
        files[AUDIT_PATH].cells[0].episodes.push(['g2', 'examine', false, 2, 2, false, false, '0']);
      }, /audits 3 games/],
      ['audited wins disagree', (files) => {
        files[AUDIT_PATH].cells[0].episodes[0][2] = false;
      }, /trace has 1 wins/],
      ['missing recovered count', (files) => {
        delete files[AUDIT_PATH].cells[0].recovery.perK['3'];
      }, /no recovered count at k=3/],
      ['non-integer recovered count', (files) => {
        files[AUDIT_PATH].cells[0].recovery.perK['3'].recovered = 1.5;
      }, /no recovered count at k=3/],
      ['extra audit cell', (files) => {
        files[AUDIT_PATH].cells.push(auditCell('third', CONTROL, [false, false]));
      }, /carries 5 cells for a 4-cell grid/],
    ];
    for (const [label, mutator, pattern] of cases) {
      const result = mutate(mutator);
      expect(result.code, label).toBe(1);
      expect(result.out, label).toMatch(pattern);
    }
  });
});

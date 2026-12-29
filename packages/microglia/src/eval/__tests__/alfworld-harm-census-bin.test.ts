/**
 * The harm census command as a process: archived shards in, one compact audit and one recomputable
 * record out, with every malformed or missing source refused before a byte is written.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTROL_ARM, DISTILLED_ARM, PACKS_ARM, RETRIEVED_ARM } from '../alfworld-harm-census.js';

const BIN = 'packages/microglia/src/eval/bin/alfworld-harm-census.ts';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r434.json';
const R426 = 'eval/results/history/alfworld-r426-reading.json';
const R434 = 'eval/results/history/alfworld-r434-reading.json';
const RECORD = 'poc-alfworld-harm-census-r435.json';

function raw(gamefile: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gamefile,
    task_kind: 'heat',
    won: true,
    calls: 10,
    steps: 10,
    invalid_actions: 0,
    budget_exhausted: false,
    pack_chars: 100,
    pack_digest: 'd',
    commands: ['go to x', 'move x to y'],
    ...overrides,
  };
}

function slice(arm: string, episodes: Record<string, unknown>[]): string {
  return JSON.stringify({ summary: { model: 'deepseek-flash', arm_label: arm }, episodes });
}

function readings(): { r426: string; r434: string } {
  return {
    r434: JSON.stringify({
      readings: [
        { treatment: PACKS_ARM, control: CONTROL_ARM, games: 3, wins: { [PACKS_ARM]: 2, [CONTROL_ARM]: 2 }, engagement: { harmed: 1, diverged: 2, harm_share: 0.5 } },
        { treatment: RETRIEVED_ARM, control: CONTROL_ARM, games: 3, wins: { [RETRIEVED_ARM]: 3, [CONTROL_ARM]: 2 }, engagement: { harmed: 0, diverged: 1, harm_share: 0 } },
      ],
      carried: {
        [PACKS_ARM]: { mean: 1, by_chars: { '100': 3 } },
        [RETRIEVED_ARM]: { mean: 1, by_chars: { '100': 3 } },
      },
    }),
    r426: JSON.stringify({
      readings: [
        { treatment: DISTILLED_ARM, control: CONTROL_ARM, games: 3, wins: { [DISTILLED_ARM]: 3, [CONTROL_ARM]: 2 }, engagement: { harmed: 0, diverged: 1, harm_share: 0 } },
      ],
      carried: { [DISTILLED_ARM]: { mean: 4, by_chars: { '1312': 3 } } },
    }),
  };
}

function shards(): Record<string, string> {
  return {
    'arm-none-0.json': slice(CONTROL_ARM, [
      raw('g0', { won: true, calls: 2, steps: 2 }),
      raw('g1', { won: true, calls: 4, steps: 4 }),
      raw('g2', { won: false, calls: 50, steps: 50, budget_exhausted: true, pack_chars: 0, pack_digest: '' }),
    ]),
    'arm-packs-0.json': slice(PACKS_ARM, [
      raw('g0', { won: true, calls: 2, steps: 2 }),
      raw('g1', { won: false, calls: 50, steps: 50, budget_exhausted: true, invalid_actions: 9 }),
      raw('g2', { won: true, calls: 20, steps: 20 }),
    ]),
    'arm-retrieved-0.json': slice(RETRIEVED_ARM, [
      raw('g0', { won: true, calls: 2, steps: 2 }),
      raw('g1', { won: true, calls: 4, steps: 4 }),
      raw('g2', { won: true, calls: 20, steps: 20 }),
    ]),
  };
}

type Workspace = { root: string; source: string; out: string; slices: string };

function workspace(files: Record<string, string | null> = {}): Workspace {
  const root = mkdtempSync(join(tmpdir(), 'harm-census-bin-'));
  const source = join(root, 'src');
  const out = join(root, 'out');
  const slices = join(root, 'slices');
  mkdirSync(source, { recursive: true });
  mkdirSync(out, { recursive: true });
  mkdirSync(slices, { recursive: true });
  for (const [name, text] of Object.entries(shards())) writeFileSync(join(slices, name), text);
  const base: Record<string, string> = { [R426]: readings().r426, [R434]: readings().r434 };
  for (const [rel, text] of Object.entries({ ...base, ...files })) {
    if (text === null) continue;
    const path = join(source, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return { root, source, out, slices };
}

function run(args: readonly string[], space: Workspace): { code: number; out: string } {
  const env = {
    ...process.env,
    POC_HARM_CENSUS_SOURCE_ROOT: space.source,
    POC_HARM_CENSUS_RESULT_DIR: space.out,
  };
  try {
    const stdout = execFileSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [BIN, ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    });
    return { code: 0, out: stdout };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failed.status ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

describe('the alfworld-harm-census command', () => {
  it('writes the audit and the record, then recomputes to itself', () => {
    const space = workspace();
    const wrote = run(['--write', '--slices', space.slices, '--run', '7'], space);
    expect(wrote.code).toBe(0);
    expect(wrote.out).toContain('[alfworld-harm-census] packs=2/3 harmed=1 at_cap=1/1');
    expect(wrote.out).toContain('wrote eval/results/history/alfworld-audit-r434.json');
    expect(existsSync(join(space.source, AUDIT_PATH))).toBe(true);
    expect(existsSync(join(space.out, RECORD))).toBe(true);
    const audit = JSON.parse(readFileSync(join(space.source, AUDIT_PATH), 'utf8')) as Record<string, any>;
    expect(audit.schema).toBe('microglia.alfworld-harm-audit/1');
    expect(audit.id).toBe('alfworld-audit-r434');
    expect(audit.source.run).toBe(7);
    expect(audit.source.shards).toHaveLength(3);
    expect(audit.cells.map((cell: any) => cell.arm)).toEqual([CONTROL_ARM, PACKS_ARM, RETRIEVED_ARM]);
    const checked = run(['--check'], space);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('the census recomputes to itself');
  });

  it('honours --audit, --out and --r426 overrides', () => {
    const space = workspace();
    const custom = 'eval/results/history/elsewhere.json';
    const wrote = run(['--write', '--slices', space.slices, '--audit', custom], space);
    expect(wrote.code).toBe(0);
    expect(existsSync(join(space.source, custom))).toBe(true);
    const outFile = join(space.root, 'custom-record.json');
    const wroteAgain = run(['--write', '--slices', space.slices, '--audit', custom, '--out', outFile], space);
    expect(wroteAgain.code).toBe(0);
    expect(existsSync(outFile)).toBe(true);
    const checked = run(['--check', '--audit', custom, '--out', outFile], space);
    expect(checked.code).toBe(0);
    const withReading = run(['--check', '--audit', custom, '--out', outFile, '--r426', R426, '--r434', R434], space);
    expect(withReading.code).toBe(0);
  });

  it('refuses a record that drifted', () => {
    const space = workspace();
    expect(run(['--write', '--slices', space.slices], space).code).toBe(0);
    const path = join(space.out, RECORD);
    const record = JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>;
    record.arms[PACKS_ARM].wins = 99;
    writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
    const checked = run(['--check'], space);
    expect(checked.code).toBe(1);
    expect(checked.out).toContain('does not recompute to itself');
  });

  it('refuses a check with nothing to check', () => {
    const space = workspace();
    expect(run(['--write', '--slices', space.slices], space).code).toBe(0);
    rmSync(join(space.out, RECORD));
    const missingRecord = run(['--check'], space);
    expect(missingRecord.code).toBe(1);
    expect(missingRecord.out).toContain('no record at');
    const noAudit = workspace({ [AUDIT_PATH]: null });
    const missingAudit = run(['--check'], noAudit);
    expect(missingAudit.code).toBe(1);
    expect(missingAudit.out).toContain('cannot read the harm audit');
  });

  it('refuses an invocation that names neither mode, both modes, or no shards', () => {
    const space = workspace();
    const neither = run([], space);
    expect(neither.code).toBe(1);
    expect(neither.out).toContain('name --write or --check');
    const both = run(['--write', '--check'], space);
    expect(both.code).toBe(1);
    expect(both.out).toContain('exclusive');
    const noSlices = run(['--write'], space);
    expect(noSlices.code).toBe(1);
    expect(noSlices.out).toContain('--write needs --slices');
    const absent = run(['--write', '--slices', join(space.root, 'absent')], space);
    expect(absent.code).toBe(1);
    expect(absent.out).toContain('no shard directory');
    const empty = mkdtempSync(join(tmpdir(), 'harm-census-empty-'));
    const none = run(['--write', '--slices', empty], space);
    expect(none.code).toBe(1);
    expect(none.out).toContain('no arm-*.json shards');
  });

  it('refuses a bad shard or a reading that cannot be read', () => {
    const space = workspace();
    writeFileSync(join(space.slices, 'arm-bad-0.json'), '{');
    const badShard = run(['--write', '--slices', space.slices], space);
    expect(badShard.code).toBe(1);
    expect(badShard.out).toContain('cannot parse slice');
    const noReading = workspace({ [R434]: null });
    const missing = run(['--write', '--slices', noReading.slices], noReading);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read the R434 reading');
    const badReading = workspace({ [R426]: '{' });
    const broken = run(['--write', '--slices', badReading.slices], badReading);
    expect(broken.code).toBe(1);
    expect(broken.out).toContain('is not JSON');
  });

  it('refuses a reading that disagrees with the shards it was handed', () => {
    const space = workspace({
      [R434]: JSON.stringify({
        readings: [
          { treatment: PACKS_ARM, control: CONTROL_ARM, games: 3, wins: { [PACKS_ARM]: 3, [CONTROL_ARM]: 2 }, engagement: { harmed: 0, diverged: 1, harm_share: 0 } },
          { treatment: RETRIEVED_ARM, control: CONTROL_ARM, games: 3, wins: { [RETRIEVED_ARM]: 3, [CONTROL_ARM]: 2 }, engagement: { harmed: 0, diverged: 1, harm_share: 0 } },
        ],
        carried: {
          [PACKS_ARM]: { mean: 1, by_chars: { '100': 3 } },
          [RETRIEVED_ARM]: { mean: 1, by_chars: { '100': 3 } },
        },
      }),
    });
    const failed = run(['--write', '--slices', space.slices], space);
    expect(failed.code).toBe(1);
    expect(failed.out).toContain('the reading has 3 wins and the audit 2');
  });
});

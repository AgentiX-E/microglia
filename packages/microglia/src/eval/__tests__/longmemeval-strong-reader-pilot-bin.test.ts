import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The strong-reader command, run as a command: `--derive` reproduces the committed targets fixture
 * from the committed R500 record and the R515 anatomy fixture without a call, and a missing
 * fixture, a bad fixture, a missing record and a non-released full fixture are refused with a
 * reason.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-strong-reader-pilot.ts';

function run(args: readonly string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      'npx',
      ['tsx', BIN, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, ...env },
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, out: stdout });
          return;
        }
        const status =
          typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : -1;
        resolve({ code: status, out: `${stdout ?? ''}${stderr ?? ''}` });
      },
    );
  });
}

describe('the strong-reader command', () => {
  it('derives the committed targets fixture from the committed records without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r518-'));
    const target = join(dir, 'targets.json');
    const result = await run(['--derive'], { POC_STRONG_TARGETS: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('500 rows (60 wrong, 19 comprehension first)');
    expect(readFileSync(target, 'utf8')).toBe(
      readFileSync('eval/fixtures/longmemeval-strong-reader-targets-r518.json', 'utf8'),
    );
  });

  it('refuses a run without a full-fixture directory', async () => {
    const check = await run(['--check'], {});
    expect(check.code).toBe(1);
    expect(check.out).toContain('--check needs --fixture');
    const write = await run(['--write'], {});
    expect(write.code).toBe(1);
    expect(write.out).toContain('--write needs --fixture');
  });

  it('refuses a missing record and a full fixture that is not the released split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r518-bad-'));
    const missing = await run(['--check', '--fixture', dir], { POC_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    writeFileSync(
      join(dir, 'poc-longmemeval-strong-reader-r518.json'),
      JSON.stringify({ schema: 'other/1' }),
      'utf8',
    );
    writeFileSync(join(dir, 'longmemeval-full.json'), '[]', 'utf8');
    const wrongFull = await run(['--check', '--fixture', dir], { POC_RESULT_DIR: dir });
    expect(wrongFull.code).toBe(1);
    expect(wrongFull.out).toContain('the full fixture is not the released LongMemEval-S fixture');
  });

  it('refuses a bad targets fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r518-fixture-'));
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'other/1' }), 'utf8');
    writeFileSync(
      join(dir, 'poc-longmemeval-strong-reader-r518.json'),
      JSON.stringify({ schema: 'x' }),
      'utf8',
    );
    const runBad = await run(['--check', '--fixture', dir], {
      POC_RESULT_DIR: dir,
      POC_STRONG_TARGETS: bad,
    });
    expect(runBad.code).toBe(1);
    expect(runBad.out).toContain('strong-reader targets schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check', '--fixture', dir], {
      POC_RESULT_DIR: dir,
      POC_STRONG_TARGETS: notJson,
    });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('strong-reader targets fixture is not JSON');
  });
});

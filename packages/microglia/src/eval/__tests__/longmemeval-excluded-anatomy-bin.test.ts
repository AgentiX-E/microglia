import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The excluded-anatomy command: `--derive` reproduces the committed 19-row fixture from the four
 * committed records without a call; `--write` and `--check` agree byte for byte; missing, bad and
 * tampered fixtures and records are refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-excluded-anatomy.ts';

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

describe('the excluded-anatomy command', () => {
  it('derives the committed fixture byte for byte without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-excl-'));
    const target = join(dir, 'excluded.json');
    const result = await run(['--derive'], { POC_EXCLUDED_ANATOMY_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('19 rows');
    expect(readFileSync(target, 'utf8')).toBe(
      readFileSync('eval/fixtures/longmemeval-excluded-anatomy-r520.json', 'utf8'),
    );
  });

  it('writes and checks the committed record byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-record-'));
    const written = await run(['--write', '--record', 'poc-longmemeval-excluded-anatomy-r520'], {
      POC_RESULT_DIR: dir,
    });
    expect(written.code).toBe(0);
    expect(written.out).toContain('retire');
    expect(readFileSync(join(dir, 'poc-longmemeval-excluded-anatomy-r520.json'), 'utf8')).toBe(
      readFileSync('eval/results/poc-longmemeval-excluded-anatomy-r520.json', 'utf8'),
    );
    const checked = await run(['--check', '--record', 'poc-longmemeval-excluded-anatomy-r520'], {
      POC_RESULT_DIR: dir,
    });
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('byte-for-byte replay: ok');
  });

  it('refuses a missing fixture, a bad fixture, a missing record and a tampered record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-excl-bad-'));
    const missing = await run(['--check'], { POC_EXCLUDED_ANATOMY_FIXTURE: join(dir, 'nope.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read excluded anatomy fixture');

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'bad/1' }), 'utf8');
    const wrongSchema = await run(['--check'], { POC_EXCLUDED_ANATOMY_FIXTURE: bad });
    expect(wrongSchema.code).toBe(1);
    expect(wrongSchema.out).toContain('excluded anatomy fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_EXCLUDED_ANATOMY_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('excluded anatomy fixture is not JSON');

    const noRecord = await run(['--check', '--record', 'poc-longmemeval-excluded-anatomy-r520'], {
      POC_RESULT_DIR: dir,
    });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const tampered = readFileSync('eval/results/poc-longmemeval-excluded-anatomy-r520.json', 'utf8').replace(
      '"ceilingPp": 3.8',
      '"ceilingPp": 4.8',
    );
    writeFileSync(join(dir, 'poc-longmemeval-excluded-anatomy-r520.json'), tampered, 'utf8');
    const drift = await run(['--check', '--record', 'poc-longmemeval-excluded-anatomy-r520'], {
      POC_RESULT_DIR: dir,
    });
    expect(drift.code).toBe(1);
    expect(drift.out).toContain('excluded anatomy record drifted');
  });
});

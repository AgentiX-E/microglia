import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The read-loss command: `--derive` reproduces the committed 22-row fixture from the committed R520
 * probe fixture and record without a call; `--write` and `--check` agree byte for byte; missing, bad
 * and tampered fixtures and records are refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-read-loss-anatomy.ts';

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

describe('the read-loss command', () => {
  it('derives the committed fixture byte for byte without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r521-derive-'));
    const target = join(dir, 'read-loss.json');
    const result = await run(['--derive'], { POC_READ_LOSS_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('22 rows');
    expect(readFileSync(target, 'utf8')).toBe(
      readFileSync('eval/fixtures/longmemeval-read-loss-anatomy-r521.json', 'utf8'),
    );
  });

  it('writes and checks the committed record byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r521-record-'));
    const written = await run(['--write', '--record', 'poc-longmemeval-read-loss-anatomy-r521'], {
      POC_RESULT_DIR: dir,
    });
    expect(written.code).toBe(0);
    expect(written.out).toContain('candidacy-bound');
    expect(written.out).toContain('144 of 193');
    expect(readFileSync(join(dir, 'poc-longmemeval-read-loss-anatomy-r521.json'), 'utf8')).toBe(
      readFileSync('eval/results/poc-longmemeval-read-loss-anatomy-r521.json', 'utf8'),
    );
    const checked = await run(['--check', '--record', 'poc-longmemeval-read-loss-anatomy-r521'], {
      POC_RESULT_DIR: dir,
    });
    expect(checked.code).toBe(0);
    expect(checked.out).toContain('193 extracted -> 193 admitted -> 49 candidates');
    expect(checked.out).toContain('byte-for-byte replay: ok');
  });

  it('prints the record lines when asked to write without a record name', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r521-default-'));
    const result = await run(['--write'], { POC_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(result.out).toContain('metric: longmemeval-read-loss-anatomy@note-funnel@zero-call/1');
  });

  it('refuses a missing fixture, a bad fixture, a missing record and a tampered record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r521-bad-'));
    const missing = await run(['--check'], { POC_READ_LOSS_FIXTURE: join(dir, 'nope.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read read-loss fixture');

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'bad/1' }), 'utf8');
    const wrongSchema = await run(['--check'], { POC_READ_LOSS_FIXTURE: bad });
    expect(wrongSchema.code).toBe(1);
    expect(wrongSchema.out).toContain('read-loss fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_READ_LOSS_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('read-loss fixture is not JSON');

    const noRecord = await run(['--check', '--record', 'poc-longmemeval-read-loss-anatomy-r521'], {
      POC_RESULT_DIR: dir,
    });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const tampered = readFileSync('eval/results/poc-longmemeval-read-loss-anatomy-r521.json', 'utf8').replace(
      '"lostCandidacy": 144',
      '"lostCandidacy": 145',
    );
    writeFileSync(join(dir, 'poc-longmemeval-read-loss-anatomy-r521.json'), tampered, 'utf8');
    const drift = await run(['--check', '--record', 'poc-longmemeval-read-loss-anatomy-r521'], {
      POC_RESULT_DIR: dir,
    });
    expect(drift.code).toBe(1);
    expect(drift.out).toContain('read-loss anatomy record drifted');
  });
});

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The selective-probe command: `--derive` reproduces the committed 22-task fixture from the
 * released split, R514's rank table and R506's pilot record without an API call. `--check`
 * refuses a missing or tampered fixture, a missing record and a bad record.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-selective-probe.ts';
const FULL = process.env['RUNNER_TEMP']
  ? join(process.env['RUNNER_TEMP'], 'full-fixtures', 'longmemeval-full.json')
  : '/tmp/full-fixtures/longmemeval-full.json';

function run(args: readonly string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      'npx',
      ['tsx', BIN, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, ...env, NODE_OPTIONS: '--max-old-space-size=10240' },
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

describe('the selective-probe command', () => {
  it('derives the committed 22-task fixture byte for byte without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-probe-'));
    const target = join(dir, 'probe.json');
    const result = await run(['--derive', '--full', FULL], { POC_SELECTIVE_PROBE_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('22 top-1 selections');
    expect(readFileSync(target, 'utf8')).toBe(
      readFileSync('eval/fixtures/longmemeval-selective-probe-r520.json', 'utf8'),
    );
  });

  it('refuses --derive without a released full fixture', async () => {
    const result = await run(['--derive'], {});
    expect(result.code).toBe(1);
    expect(result.out).toContain('--derive needs --full');
  });

  it('refuses a full fixture that is not the released split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-badfull-'));
    const bad = join(dir, 'fake.json');
    writeFileSync(bad, '[]', 'utf8');
    const result = await run(['--derive', '--full', bad], {});
    expect(result.code).toBe(1);
    expect(result.out).toContain('the full fixture is not the released LongMemEval-S fixture');
  });

  it('refuses a missing fixture, a bad fixture and a missing record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-missing-'));
    const missing = await run(['--check'], { POC_SELECTIVE_PROBE_FIXTURE: join(dir, 'nope.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read selective probe fixture');

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'bad/1' }), 'utf8');
    const wrongSchema = await run(['--check'], { POC_SELECTIVE_PROBE_FIXTURE: bad });
    expect(wrongSchema.code).toBe(1);
    expect(wrongSchema.out).toContain('selective probe fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_SELECTIVE_PROBE_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('selective probe fixture is not JSON');

    const noRecord = await run(['--check', '--record', 'poc-longmemeval-selective-probe-r520'], {
      POC_RESULT_DIR: dir,
    });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');
  });

  it('refuses a record whose fixture sha256 drifted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r520-drift-'));
    const fixture = JSON.parse(
      readFileSync('eval/fixtures/longmemeval-selective-probe-r520.json', 'utf8'),
    ) as Record<string, unknown>;
    fixture['tasks'] = [];
    const drifted = join(dir, 'drifted.json');
    writeFileSync(drifted, JSON.stringify(fixture), 'utf8');
    const result = await run(['--check'], {
      POC_SELECTIVE_PROBE_FIXTURE: drifted,
      POC_RESULT_DIR: dir,
    });
    expect(result.code).toBe(1);
    expect(result.out).toContain('selective probe tasks must carry');
  });
});

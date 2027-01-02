import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The oracle-breadth command: `--derive` reproduces the committed 22-target fixture from the
 * released split and the committed R520 probe fixture without a call; `--check` replays the paid
 * record byte for byte and refuses a missing or tampered fixture and record.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-oracle-breadth-pilot.ts';
const FIXTURE = 'eval/fixtures/longmemeval-oracle-breadth-r523.json';
const RECORD = 'poc-longmemeval-oracle-breadth-r523';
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

describe('the oracle-breadth command', () => {
  it('derives the committed 22-target fixture byte for byte without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r523-derive-'));
    const target = join(dir, 'oracle-breadth.json');
    const result = await run(['--derive', '--full', FULL], { POC_ORACLE_BREADTH_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('22 gold-evidence selections and 69 sessions');
    expect(readFileSync(target, 'utf8')).toBe(readFileSync(FIXTURE, 'utf8'));
  });

  it('refuses --derive without a released full fixture', async () => {
    const result = await run(['--derive'], {});
    expect(result.code).toBe(1);
    expect(result.out).toContain('--derive needs --full');
  });

  it('refuses a full fixture that is not the released split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r523-badfull-'));
    const bad = join(dir, 'fake.json');
    writeFileSync(bad, '[]', 'utf8');
    const result = await run(['--derive', '--full', bad], {});
    expect(result.code).toBe(1);
    expect(result.out).toContain('the full fixture is not the released LongMemEval-S fixture');
  });

  it('replays the committed record from its stored replies', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('metric: longmemeval-oracle-breadth@gold-evidence@22-task-paid/1');
    expect(result.out).toContain('breadth: 22 targets, 69 gold sessions (mean 3.14), 21 multi-session');
    expect(result.out).toContain('byte-for-byte replay: ok');
  });

  it('refuses a missing fixture, a bad fixture and a non-JSON fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r523-missing-'));
    const missing = await run(['--check'], { POC_ORACLE_BREADTH_FIXTURE: join(dir, 'nope.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read oracle-breadth fixture');

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ schema: 'bad/1' }), 'utf8');
    const wrongSchema = await run(['--check'], { POC_ORACLE_BREADTH_FIXTURE: bad });
    expect(wrongSchema.code).toBe(1);
    expect(wrongSchema.out).toContain('oracle-breadth fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_ORACLE_BREADTH_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('oracle-breadth fixture is not JSON');
  });

  it('refuses a missing record and a tampered record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r523-record-'));
    const noRecord = await run(['--check', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const parsed = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as {
      totals: Record<string, unknown>;
    };
    parsed.totals['cny'] = 9.9;
    writeFileSync(join(dir, `${RECORD}.json`), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    const drift = await run(['--check', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(drift.code).toBe(1);
    expect(drift.out).toContain('drifted from its replay');
  });
});

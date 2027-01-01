import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The selective-index command, run as a command: the committed R514 ledger replays byte for byte,
 * `--write` rebuilds the same bytes from the committed fixture, and a tampered, missing or foreign
 * record, a fixture without a full-split path and a bad fixture are refused with a reason.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-selective-index.ts';
const RECORD = 'poc-longmemeval-selective-index-r514';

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
        const status = typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : -1;
        resolve({ code: status, out: `${stdout ?? ''}${stderr ?? ''}` });
      },
    );
  });
}

describe('the selective-index command', () => {
  it('replays the committed R514 ledger and prints every top-k row, the ingest row and the verdict', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('population: 500 tasks, 22 misses, 8 recoveries');
    expect(result.out).toContain('top-2: calls 1000');
    expect(result.out).toContain('ingest over-window-sessions: calls 22933');
    expect(result.out).toContain('verdict: outcome retire, bestAffordableK 1, bestAffordableRecovered 6 (1.20 pp)');
  });

  it('rebuilds the record byte for byte from the committed fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r514-'));
    const result = await run(['--write', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(readFileSync(`eval/results/${RECORD}.json`, 'utf8'));
  });

  it('refuses a tampered, missing or foreign record, a bad fixture and a derive without a split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r514-bad-'));
    const missing = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const record = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as Record<string, unknown>;
    const verdict = record['verdict'] as Record<string, unknown>;
    const tampered = { ...record, verdict: { ...verdict, outcome: 'proceed' } };
    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify(tampered), 'utf8');
    const drifted = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from inputs');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('is not a microglia.longmemeval-selective-index/1 record');

    const badFixture = join(dir, 'bad.json');
    writeFileSync(badFixture, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const badRun = await run(['--write'], { POC_RESULT_DIR: dir, POC_SELECTIVE_INDEX_FIXTURE: badFixture });
    expect(badRun.code).toBe(1);
    expect(badRun.out).toContain('selective-index fixture schema must be');

    const noSplit = await run(['--derive'], {});
    expect(noSplit.code).toBe(1);
    expect(noSplit.out).toContain('--derive needs --full-fixture');
  });
});

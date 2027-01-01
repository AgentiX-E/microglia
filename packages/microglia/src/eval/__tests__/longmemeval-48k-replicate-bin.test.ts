import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The four-pair replicate command, run as a command: the committed R513 ledger replays byte for
 * byte, `--derive` rebuilds the extended fixture from the R511 fixture and the R512 second draw,
 * and a tampered, missing or foreign record is refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-48k-replicate.ts';
const RECORD = 'poc-longmemeval-replicate-noise-r513';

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

describe('the four-pair replicate command', () => {
  it('replays the committed R513 ledger and prints the budget48k pair beside the band', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('dataset records=8 tasks=500 pairs=4 ladderPairs=2 minPromptMatched=486');
    expect(result.out).toContain('replicate budget48k arm=cortex-notes-window-stem-time-budget48k');
    expect(result.out).toContain('promptMatched=500/500');
    expect(result.out).toContain('band tasks=11 pp=2.20 maxDiscordant=23 maxDiscordantPp=4.60');
  });

  it('derives the extended fixture byte for byte from the base fixture and the second draw', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r513-'));
    const out = join(dir, 'extended.json');
    const result = await run(['--derive'], { POC_48K_FIXTURE: out });
    expect(result.code).toBe(0);
    expect(result.out).toContain('derived');
    expect(readFileSync(out, 'utf8')).toBe(readFileSync('eval/fixtures/longmemeval-replicate-noise-r513.json', 'utf8'));
  });

  it('refuses a tampered, missing or foreign record and reports the reason', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r513-bad-'));
    const missing = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const record = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as Record<string, unknown>;
    const band = record['band'] as Record<string, unknown>;
    const tampered = { ...record, band: { ...band, tasks: 12 } };
    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify(tampered), 'utf8');
    const drifted = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from its replay');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('is not a microglia.longmemeval-replicate-noise/1 record');
  });
});

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The reader-pricing command, run as a command: the committed R516 ledger replays byte for byte,
 * `--derive` reproduces the committed fixture from the committed records, `--write` rebuilds the
 * same bytes, and a tampered, missing or foreign record and a bad fixture are refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-reader-pricing.ts';
const RECORD = 'poc-longmemeval-reader-pricing-r516';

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

describe('the reader-pricing command', () => {
  it('replays the committed R516 ledger and prints baseline, candidates and verdict', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('baseline: 500 answer calls + 499 judge calls, CNY 2.9955');
    expect(result.out).toContain('candidate decompose-then-answer: deepseek-flash');
    expect(result.out).toContain('verdict: outcome proceed, recommended decompose-then-answer');
    expect(result.out).toContain('dispatch false');
  });

  it('derives the committed fixture from the committed records without a call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r516-'));
    const target = join(dir, 'fixture.json');
    const result = await run(['--derive'], { POC_PRICING_FIXTURE: target });
    expect(result.code).toBe(0);
    expect(result.out).toContain('500 rows, replicate prompt matches 500');
    expect(readFileSync(target, 'utf8')).toBe(
      readFileSync('eval/fixtures/longmemeval-reader-pricing-r516.json', 'utf8'),
    );
  });

  it('rebuilds the record byte for byte from the committed fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r516-write-'));
    const result = await run(['--write', '--record', RECORD], { POC_PRICING_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(
      readFileSync(`eval/results/${RECORD}.json`, 'utf8'),
    );
  });

  it('refuses a missing, tampered or foreign record and a missing or bad fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r516-bad-'));
    const missing = await run(['--check'], { POC_PRICING_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const record = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as Record<string, unknown>;
    const verdict = record['verdict'] as Record<string, unknown>;
    writeFileSync(
      join(dir, `${RECORD}.json`),
      JSON.stringify({ ...record, verdict: { ...verdict, outcome: 'retire' } }),
      'utf8',
    );
    const drifted = await run(['--check'], { POC_PRICING_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from inputs');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_PRICING_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('is not a microglia.longmemeval-reader-pricing/1 record');

    const absent = await run(['--write'], {
      POC_PRICING_RESULT_DIR: dir,
      POC_PRICING_FIXTURE: join(dir, 'nope.json'),
    });
    expect(absent.code).toBe(1);
    expect(absent.out).toContain('cannot read pricing fixture');

    const badFixture = join(dir, 'bad.json');
    writeFileSync(badFixture, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const badRun = await run(['--write'], { POC_PRICING_RESULT_DIR: dir, POC_PRICING_FIXTURE: badFixture });
    expect(badRun.code).toBe(1);
    expect(badRun.out).toContain('fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_PRICING_RESULT_DIR: dir, POC_PRICING_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('pricing fixture is not JSON');
  });
});

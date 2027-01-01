import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The comprehension-anatomy command, run as a command: the committed R515 ledger replays byte for
 * byte, `--write` rebuilds the same bytes from the committed fixture, and a tampered, missing or
 * foreign record, a fixture without a full-split path, a bad fixture and a non-released full fixture
 * are refused with a reason.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-comprehension-anatomy.ts';
const RECORD = 'poc-longmemeval-comprehension-anatomy-r515';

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

describe('the comprehension-anatomy command', () => {
  it('replays the committed R515 ledger and prints population, packs, placement, answer and verdict', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('population: 500 tasks, 60 misses — comprehension 19, coverage 22, excluded 19');
    expect(result.out).toContain('placement: gold at head 15 (78.95%), top two 15, tail 1, missing 0');
    expect(result.out).toContain('verdict: readerCeiling true');
    expect(result.out).toContain('nextLever reader-reasoning');
  });

  it('rebuilds the record byte for byte from the committed fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r515-'));
    const result = await run(['--write', '--record', RECORD], { POC_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(readFileSync(`eval/results/${RECORD}.json`, 'utf8'));
  });

  it('refuses a tampered, missing or foreign record, a bad fixture, a non-released full fixture and a derive without a split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r515-bad-'));
    const missing = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const record = JSON.parse(readFileSync(`eval/results/${RECORD}.json`, 'utf8')) as Record<string, unknown>;
    const verdict = record['verdict'] as Record<string, unknown>;
    const tampered = { ...record, verdict: { ...verdict, readerCeiling: false } };
    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify(tampered), 'utf8');
    const drifted = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from inputs');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('is not a microglia.longmemeval-comprehension-anatomy/1 record');

    const badFixture = join(dir, 'bad.json');
    writeFileSync(badFixture, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const badRun = await run(['--write'], { POC_RESULT_DIR: dir, POC_ANATOMY_FIXTURE: badFixture });
    expect(badRun.code).toBe(1);
    expect(badRun.out).toContain('anatomy fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_RESULT_DIR: dir, POC_ANATOMY_FIXTURE: notJson });
    expect(parseRun.code).toBe(1);
    expect(parseRun.out).toContain('anatomy fixture is not JSON');

    const noSplit = await run(['--derive'], {});
    expect(noSplit.code).toBe(1);
    expect(noSplit.out).toContain('--derive needs --full-fixture');

    const wrongFull = join(dir, 'wrong-full.json');
    writeFileSync(wrongFull, '[]', 'utf8');
    const wrongSha = await run(['--derive', '--full-fixture', wrongFull], {});
    expect(wrongSha.code).toBe(1);
    expect(wrongSha.out).toContain('the full fixture sha256 is not the released LongMemEval-S fixture');
  });
});

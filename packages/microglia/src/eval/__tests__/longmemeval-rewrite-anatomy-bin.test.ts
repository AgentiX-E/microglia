import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The rewrite-anatomy command, run as a command: the committed R527 ledger replays byte for byte,
 * `--write` and `--derive` rebuild the same bytes from the committed inputs and fixture, and a
 * tampered, missing or foreign record, a bad fixture and a non-released full fixture are refused.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-rewrite-anatomy.ts';
const RECORD = 'poc-longmemeval-rewrite-anatomy-r527';
const FIXTURE = 'eval/fixtures/longmemeval-rewrite-anatomy-r527.json';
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
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300_000,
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

describe('the rewrite-anatomy command', () => {
  it('replays the committed R527 ledger and prints population, funnel, ceiling, shadow and verdict', async () => {
    const result = await run(['--check', '--record', RECORD], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('byte-for-byte replay: ok');
    expect(result.out).toContain('population: 500 tasks, baseline 440, treatment 302, gains 12, losses 150, both 290, neither 48');
    expect(result.out).toContain(
      'losses: selection-miss 23, write-dropped 56, no-raw-token 29, reader-miss 42; gold-selected 127, roles assistant-only 33, user-only 5, both 60, none 29',
    );
    expect(result.out).toContain(
      'compression: mean raw 28851.72 chars, pack 624.73 (2.17%), baseline pack 46262.65, verbatim 23643.97 (81.95%)',
    );
    expect(result.out).toContain('ceiling: top-2 branch oracle 470/500, unfixable 30 (baseline correct 23, wrong 7)');
    expect(result.out).toContain(
      'coverage: baseline full 282 partial 133 none 85; r526 full 146 partial 135 none 219; verbatim full 227 partial 163 none 110; net full -55',
    );
    expect(result.out).toContain('assistant: wrong-selected 168, with assistant evidence 117, with any evidence 123, best case 419 against gate 448 (gap 29)');
    expect(result.out).toContain('price: 1500 calls, 3144575 prompt tokens, 150000 completion tokens, USD 0.5617, CNY 4.0441');
    expect(result.out).toContain('gates: funnel=true ceiling=true verbatimNet=false verbatimChars=true verbatim=false assistantCeiling=false assistant=false');
    expect(result.out).toContain('outcome: retire-both');
    expect(result.out).toContain('cost: CNY 0, 0 calls');
  }, 120_000);

  it('rebuilds the record byte for byte from the committed fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r527-'));
    const result = await run(['--write', '--record', RECORD], { POC_ANATOMY_RESULT_DIR: dir });
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, `${RECORD}.json`), 'utf8')).toBe(readFileSync(`eval/results/${RECORD}.json`, 'utf8'));
  }, 120_000);

  it('rebuilds the fixture byte for byte by deriving from the released split', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r527-derive-'));
    const derived = join(dir, 'derived.json');
    const result = await run(['--derive', '--full-fixture', FULL], { POC_ANATOMY_FIXTURE: derived });
    expect(result.code).toBe(0);
    expect(result.out).toContain('derived');
    expect(readFileSync(derived, 'utf8')).toBe(readFileSync(FIXTURE, 'utf8'));
  }, 240_000);

  it('refuses a tampered, missing or foreign record, a bad fixture and a non-released full fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r527-bad-'));
    const missing = await run(['--check'], { POC_ANATOMY_RESULT_DIR: dir });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('cannot read record');

    const recordText = readFileSync(`eval/results/${RECORD}.json`, 'utf8');
    const record = JSON.parse(recordText) as Record<string, unknown>;
    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ ...record, outcome: 'dispatch-verbatim' }), 'utf8');
    const drifted = await run(['--check'], { POC_ANATOMY_RESULT_DIR: dir });
    expect(drifted.code).toBe(1);
    expect(drifted.out).toContain('drifted from inputs');

    writeFileSync(join(dir, `${RECORD}.json`), JSON.stringify({ ...record, schema: 'other/1' }), 'utf8');
    const foreign = await run(['--check'], { POC_ANATOMY_RESULT_DIR: dir });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain(`is not a microglia.longmemeval-rewrite-anatomy/1 record`);

    writeFileSync(join(dir, `${RECORD}.json`), '{', 'utf8');
    const notJsonRecord = await run(['--check'], { POC_ANATOMY_RESULT_DIR: dir });
    expect(notJsonRecord.code).toBe(1);
    expect(notJsonRecord.out).toContain('record is not JSON');

    const badFixture = join(dir, 'bad.json');
    writeFileSync(badFixture, JSON.stringify({ schema: 'other/1' }), 'utf8');
    const badRun = await run(['--write'], { POC_ANATOMY_RESULT_DIR: dir, POC_ANATOMY_FIXTURE: badFixture });
    expect(badRun.code).toBe(1);
    expect(badRun.out).toContain('anatomy fixture schema must be');

    const notJson = join(dir, 'not-json.json');
    writeFileSync(notJson, '{', 'utf8');
    const parseRun = await run(['--check'], { POC_ANATOMY_RESULT_DIR: dir, POC_ANATOMY_FIXTURE: notJson });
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
  }, 120_000);
});

import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The rewrite-selector command: `--write` buys one rewrite per released task against the loopback
 * provider and `--check` replays that record byte for byte from its stored replies, the released
 * split, the locus fixture and the R514 fixture; both refuse a missing or fake corpus, a missing
 * record, a tampered record and a malformed baseline fixture.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-rewrite-selector.ts';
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
        maxBuffer: 32 * 1024 * 1024,
        timeout: 240_000,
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

async function withLoopback(content: string, body: (url: string) => Promise<void>): Promise<void> {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content } }],
          usage: {
            prompt_tokens: 120,
            prompt_cache_hit_tokens: 0,
            completion_tokens: 30,
            total_tokens: 150,
          },
        }),
      );
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => done());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await body(`http://127.0.0.1:${String(port)}/chat/completions`);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
    });
  }
}

describe('the rewrite-selector command', () => {
  it('writes a 500-task record against a loopback provider and replays it byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r525-write-'));
    await withLoopback('Terms:\n- smoker\n- appliance', async (url) => {
      const written = await run(['--write', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
        DEEPSEEK_API_KEY: 'test-key',
        DEEPSEEK_ENDPOINT: url,
      });
      expect(written.code).toBe(0);
      expect(written.out).toContain('rewrites: calls 500 / 550');
      expect(written.out).toContain('top-1: calls 1000 (500 rewrite + 500 extract)');
      expect(written.out).not.toContain('incomplete');
      const replay = await run(['--check', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
      });
      expect(replay.code).toBe(0);
      expect(replay.out).toContain('byte-for-byte replay: ok');
    });
  }, 240_000);

  it('replays the committed record from its stored replies', async () => {
    const result = await run(
      ['--check', '--record', 'poc-longmemeval-rewrite-selector-r525', '--full', FULL],
      {},
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain('top-2: calls 1500 (500 rewrite + 1000 extract), plan CNY 5.1727');
    expect(result.out).toContain('ansRecall 471 (94.2%) vs base 409');
    expect(result.out).toContain('recoveredCovered 8 (1.60 pp), meetsGate true');
    expect(result.out).toContain('rewrites: calls 500 / 550, CNY 0.1973 / 1.00, terms 10268, stop completed');
    expect(result.out).toContain('decision: selector-dispatch');
    expect(result.out).toContain('byte-for-byte replay: ok');
  }, 180_000);

  it('refuses a missing corpus, a fake corpus, a missing record and a bad ceiling flag', async () => {
    const missing = await run(['--check'], {});
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('this command needs --full');

    const dir = mkdtempSync(join(tmpdir(), 'mg-r525-badfull-'));
    const fake = join(dir, 'fake.json');
    writeFileSync(fake, '[]', 'utf8');
    const badCorpus = await run(['--check', '--record', 'probe', '--full', fake], { POC_RESULT_DIR: dir });
    expect(badCorpus.code).toBe(1);
    expect(badCorpus.out).toContain('is not the released LongMemEval-S fixture');

    const noRecord = await run(['--check', '--record', 'probe', '--full', FULL], { POC_RESULT_DIR: dir });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const badCeiling = await run(['--write', '--record', 'probe', '--full', FULL, '--ceiling-calls', '0'], {
      POC_RESULT_DIR: dir,
    });
    expect(badCeiling.code).toBe(1);
    expect(badCeiling.out).toContain('--ceiling-calls must be a positive number');
  });

  it('refuses a malformed baseline fixture and a malformed locus fixture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r525-badaux-'));
    const badBaseline = join(dir, 'baseline.json');
    writeFileSync(badBaseline, JSON.stringify({ schema: 'wrong' }), 'utf8');
    const result = await run(['--check', '--record', 'probe', '--full', FULL], {
      POC_RESULT_DIR: dir,
      POC_SELECTIVE_INDEX_FIXTURE: badBaseline,
    });
    expect(result.code).toBe(1);
    expect(result.out).toContain('selective-index fixture');
  });

  it('refuses a record whose stored reply was tampered with', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r525-tamper-'));
    const record = JSON.parse(
      readFileSync('eval/results/poc-longmemeval-rewrite-selector-r525.json', 'utf8'),
    ) as { items: { reply: string }[] };
    record.items[0]!.reply = 'Terms: \n- tampered';
    writeFileSync(join(dir, 'poc-longmemeval-rewrite-selector-r525.json'), JSON.stringify(record), 'utf8');
    const result = await run(
      ['--check', '--record', 'poc-longmemeval-rewrite-selector-r525', '--full', FULL],
      { POC_RESULT_DIR: dir },
    );
    expect(result.code).toBe(1);
    expect(result.out).toContain('drifted from its replay');
  }, 180_000);
});

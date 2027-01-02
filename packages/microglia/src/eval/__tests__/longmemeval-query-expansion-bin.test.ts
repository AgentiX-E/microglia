import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The query-expansion command: `--write` buys one call per target against the loopback provider
 * and `--check` replays that record byte for byte from its stored replies and the released split;
 * both refuse a missing or fake corpus, a missing record and a tampered record.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-query-expansion.ts';
const RECORD = 'poc-longmemeval-query-expansion-r524';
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
        timeout: 180_000,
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

async function withLoopback(
  content: string,
  body: (url: string) => Promise<void>,
): Promise<void> {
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

describe('the query-expansion command', () => {
  it('writes a record against a loopback provider and replays it byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r524-write-'));
    await withLoopback('smoker\nbought', async (url) => {
      const written = await run(['--write', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
        DEEPSEEK_API_KEY: 'test-key',
        DEEPSEEK_ENDPOINT: url,
      });
      expect(written.code).toBe(0);
      expect(written.out).toContain('calls: 22 / 30');
      expect(written.out).toContain('condition: base goldAtK k=1/2/3/5/8/10 10/19/22/30/41/43');
      const replay = await run(['--check', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
      });
      expect(replay.code).toBe(0);
      expect(replay.out).toContain('byte-for-byte replay: ok');
    });
  });

  it('replays the committed record from its stored replies', async () => {
    const result = await run(['--check', '--record', RECORD, '--full', FULL], {});
    expect(result.code).toBe(0);
    expect(result.out).toContain('metric: longmemeval-query-expansion@query-side-selector@22-task-paid/1');
    expect(result.out).toContain(
      'condition: base goldAtK k=1/2/3/5/8/10 10/19/22/30/41/43, full-cover@5 4/22, recovered-cover@5 1/8',
    );
    expect(result.out).toContain('decision: expansion-viable');
    expect(result.out).toContain('byte-for-byte replay: ok');
  });

  it('refuses a run without a corpus and a corpus that is not the released split', async () => {
    const missing = await run(['--check'], {});
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('this command needs --full');

    const dir = mkdtempSync(join(tmpdir(), 'mg-r524-badfull-'));
    const bad = join(dir, 'fake.json');
    writeFileSync(bad, '[]', 'utf8');
    const wrong = await run(['--check', '--full', bad], {});
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('the full fixture is not the released LongMemEval-S fixture');
  });

  it('refuses a missing record and a tampered record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r524-record-'));
    const none = await run(['--check', '--record', 'probe', '--full', FULL], { POC_RESULT_DIR: dir });
    expect(none.code).toBe(1);
    expect(none.out).toContain('cannot read record');

    await withLoopback('smoker', async (url) => {
      const written = await run(['--write', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
        DEEPSEEK_API_KEY: 'test-key',
        DEEPSEEK_ENDPOINT: url,
      });
      expect(written.code).toBe(0);
    });
    const parsed = JSON.parse(readFileSync(join(dir, 'probe.json'), 'utf8')) as {
      totals: Record<string, unknown>;
    };
    parsed.totals['cny'] = 9.9;
    writeFileSync(join(dir, 'probe.json'), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    const drift = await run(['--check', '--record', 'probe', '--full', FULL], { POC_RESULT_DIR: dir });
    expect(drift.code).toBe(1);
    expect(drift.out).toContain('drifted from its replay');
  });

  it('refuses a record whose items are malformed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r524-malformed-'));
    writeFileSync(
      join(dir, 'probe.json'),
      JSON.stringify({ items: [{ id: 'x', promptSha256: 'nope', reply: '', usage: {}, band: 'peak', calls: 1 }], stop: 'completed' }),
      'utf8',
    );
    const result = await run(['--check', '--record', 'probe', '--full', FULL], { POC_RESULT_DIR: dir });
    expect(result.code).toBe(1);
    expect(result.out).toContain('promptSha256 must be a sha256 hex digest');
  });
});

import { execFile } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The rewrite-arm command: `--write` buys one rewrite, two extractions, one answer and one judge
 * per released task against the loopback provider and `--check` replays that record byte for byte
 * from its stored replies, the released split, the locus fixture, the R514 fixture and the
 * committed R500 48k baseline; both refuse a missing or fake corpus, a missing record, a tampered
 * record and a malformed staged baseline.
 */

const BIN = 'packages/microglia/src/eval/bin/longmemeval-rewrite-arm.ts';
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
        timeout: 600_000,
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

describe('the rewrite-arm command', () => {
  it('writes a 500-task record against a loopback provider, replays it and flags a tampered reply', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r526-write-'));
    await withLoopback('pet cat', async (url) => {
      const written = await run(['--write', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
        DEEPSEEK_API_KEY: 'test-key',
        DEEPSEEK_ENDPOINT: url,
      });
      expect(written.code).toBe(0);
      expect(written.out).toContain('dispatched=500 stop=completed');
      expect(written.out).toContain('answers parsed=500 parseFailures=0 judged=500');
      expect(written.out).toContain('spend calls=2500');
      expect(written.out).toContain('verdict outcome=retire');
      const replay = await run(['--check', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
      });
      expect(replay.code).toBe(0);
      expect(replay.out).toContain('byte-for-byte replay: ok');

      const recordPath = join(dir, 'probe.json');
      const record = JSON.parse(readFileSync(recordPath, 'utf8')) as { items: { rewrite: { reply: string } }[] };
      record.items[0]!.rewrite.reply = 'dog';
      writeFileSync(recordPath, JSON.stringify(record), 'utf8');
      const tampered = await run(['--check', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
      });
      expect(tampered.code).toBe(1);
      expect(tampered.out).toContain('drifted from its replay');
    });
  }, 600_000);

  it('replays the committed record from its stored replies', async () => {
    const result = await run(
      ['--check', '--record', 'poc-longmemeval-rewrite-arm-r526', '--full', FULL],
      {},
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain('selection k=2 ansRecall=459 tokRecall=349 missCovered=20 recoveredCovered=8');
    expect(result.out).toContain('terms=10268 notes=8453 packChars=312366 emptyExtractions=22');
    expect(result.out).toContain('answers parsed=500 parseFailures=0 judged=500 correct=302 accuracy=0.6040');
    expect(result.out).toContain('spend calls=2500');
    expect(result.out).toContain('cny=2.5193');
    expect(result.out).toContain('pair pairs=500 gains=12 losses=150 net=-138 deltaPp=-27.6000');
    expect(result.out).toContain('gates ceiling=true plan=true judge=true prompts=true band=true parse=true baseline=true deltaGate=false mcnemar=true');
    expect(result.out).toContain('verdict outcome=retire claim=false');
    expect(result.out).toContain('byte-for-byte replay: ok');
  }, 180_000);

  it('refuses a missing corpus, a fake corpus, a missing record and bad flags', async () => {
    const missing = await run(['--check'], {});
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('this command needs --full');

    const dir = mkdtempSync(join(tmpdir(), 'mg-r526-badfull-'));
    const fake = join(dir, 'fake.json');
    writeFileSync(fake, '[]', 'utf8');
    const badCorpus = await run(['--check', '--record', 'probe', '--full', fake], { POC_RESULT_DIR: dir });
    expect(badCorpus.code).toBe(1);
    expect(badCorpus.out).toContain('is not the released LongMemEval-S fixture');

    const noRecord = await run(['--check', '--record', 'probe', '--full', FULL], { POC_RESULT_DIR: dir });
    expect(noRecord.code).toBe(1);
    expect(noRecord.out).toContain('cannot read record');

    const badCeiling = await run(['--write', '--record', 'probe', '--full', FULL, '--ceiling-cny', '0'], {
      POC_RESULT_DIR: dir,
    });
    expect(badCeiling.code).toBe(1);
    expect(badCeiling.out).toContain('--ceiling-cny must be a positive number');
  });

  it('refuses every malformed staged baseline shape before any call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-r526-badbase-'));
    const cases: readonly [unknown, string][] = [
      [{ schema: 'wrong' }, 'not a memory-lane-dispatch record'],
      [{ schema: 'microglia.memory-lane-dispatch/1', arm: 'other' }, 'is other, not cortex-notes-window-stem-time-budget48k'],
      [{ schema: 'microglia.memory-lane-dispatch/1', arm: 'cortex-notes-window-stem-time-budget48k' }, 'carries no items or totals'],
      [{ schema: 'microglia.memory-lane-dispatch/1', arm: 'cortex-notes-window-stem-time-budget48k', items: [], totals: {} }, 'has 0 items, not 500'],
      [
        {
          schema: 'microglia.memory-lane-dispatch/1',
          arm: 'cortex-notes-window-stem-time-budget48k',
          items: [],
          totals: { correct: 440, cny: 2.9952, calls: 999 },
        },
        'has 0 items, not 500',
      ],
      [
        {
          schema: 'microglia.memory-lane-dispatch/1',
          arm: 'cortex-notes-window-stem-time-budget48k',
          items: Array.from({ length: 500 }, () => ({ id: 'x' })),
          totals: { correct: 440, cny: 2.9952, calls: 999 },
        },
        'must carry an id and a correct flag',
      ],
      [
        {
          schema: 'microglia.memory-lane-dispatch/1',
          arm: 'cortex-notes-window-stem-time-budget48k',
          items: Array.from({ length: 500 }, () => ({ id: 'x', correct: true })),
          totals: { correct: 1, cny: 2.9952, calls: 999 },
        },
        'totals disagree with the committed R500 48k record',
      ],
    ];
    for (const [index, [doc, text]] of cases.entries()) {
      const path = join(dir, `baseline-${String(index)}.json`);
      writeFileSync(path, JSON.stringify(doc), 'utf8');
      const result = await run(['--write', '--record', 'probe', '--full', FULL], {
        POC_RESULT_DIR: dir,
        POC_RWA_BASELINE: path,
      });
      expect(result.code).toBe(1);
      expect(result.out).toContain(text);
    }
  }, 180_000);
});

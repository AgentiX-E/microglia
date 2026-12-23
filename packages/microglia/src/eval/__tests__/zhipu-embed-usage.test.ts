import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type EmbedRequest = { readonly model: string; readonly input: readonly string[] };

async function withZhipu(
  handler: (request: EmbedRequest, count: number) => { status?: number; body: unknown },
  run: (url: string, requests: EmbedRequest[]) => Promise<void>,
): Promise<void> {
  const requests: EmbedRequest[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as EmbedRequest;
      requests.push(body);
      const reply = handler(body, requests.length);
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => done());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${String(port)}/embeddings`, requests);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => done());
    });
  }
}

describe('the eval embedding client usage meter', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    process.env['ZHIPU_API_KEY'] = 'test-key';
    process.env['ZHIPU_MIN_INTERVAL_MS'] = '0';
  });

  afterEach(() => {
    for (const key of ['ZHIPU_API_KEY', 'ZHIPU_URL', 'ZHIPU_MODEL', 'ZHIPU_MIN_INTERVAL_MS']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('reads provider tokens, sorts vectors by index and splits batches at 64 inputs', async () => {
    await withZhipu(
      (request) => ({
        body: {
          data: request.input
            .map((_, index) => ({ index, embedding: [index, request.input.length] }))
            .reverse(),
          usage: { prompt_tokens: request.input.length * 3, total_tokens: request.input.length * 3 },
        },
      }),
      async (url, requests) => {
        process.env['ZHIPU_URL'] = url;
        process.env['ZHIPU_MODEL'] = 'embedding-3';
        const lib = await import('../bin/lib.js');
        expect(lib.zhipuEmbeddingModel()).toBe('embedding-3');
        const before = lib.embeddingMeter();
        await expect(lib.embed([])).resolves.toEqual([]);
        const vectors = await lib.embed(['a', 'b']);
        expect(vectors).toEqual([
          [0, 2],
          [1, 2],
        ]);
        const one = lib.embeddingMeter();
        expect(requests).toHaveLength(1);
        expect(one.calls - before.calls).toBe(1);
        expect(one.inputs - before.inputs).toBe(2);
        expect(one.tokens - before.tokens).toBe(6);

        const many = Array.from({ length: 65 }, (_, index) => `t${String(index)}`);
        const bulk = await lib.embed(many);
        expect(bulk).toHaveLength(65);
        expect(bulk[64]).toEqual([0, 1]);
        const two = lib.embeddingMeter();
        expect(requests).toHaveLength(3);
        expect(two.calls - one.calls).toBe(2);
        expect(two.inputs - one.inputs).toBe(65);
        expect(two.tokens - one.tokens).toBe(65 * 3);
      },
    );
  });

  it('splits over-long inputs at the byte bound and pools their vectors back to one per input', async () => {
    const long = 'a'.repeat(3072 * 2 + 10);
    await withZhipu(
      (request) => ({
        body: {
          data: request.input.map((text, index) => ({
            index,
            embedding: [Buffer.byteLength(text, 'utf8')],
          })),
          usage: { prompt_tokens: request.input.length * 3072 },
        },
      }),
      async (url, requests) => {
        process.env['ZHIPU_URL'] = url;
        const lib = await import('../bin/lib.js');
        const before = lib.embeddingMeter();
        const vectors = await lib.embed(['short', long]);
        expect(requests).toHaveLength(1);
        expect(requests[0]!.input.map((text) => Buffer.byteLength(text, 'utf8'))).toEqual([
          5, 3072, 3072, 10,
        ]);
        expect(vectors).toEqual([
          [5],
          [(3072 + 3072 + 10) / 3],
        ]);
        const after = lib.embeddingMeter();
        expect(after.calls - before.calls).toBe(1);
        expect(after.inputs - before.inputs).toBe(4);
        expect(after.tokens - before.tokens).toBe(4 * 3072);
      },
    );
  });

  it('refuses a reply that carries no usage block', async () => {
    await withZhipu(
      () => ({ body: { data: [{ index: 0, embedding: [1] }] } }),
      async (url) => {
        process.env['ZHIPU_URL'] = url;
        const lib = await import('../bin/lib.js');
        await expect(lib.embed(['a'])).rejects.toThrow(
          'Zhipu embedding reply carried no usage.prompt_tokens',
        );
      },
    );
  });
});

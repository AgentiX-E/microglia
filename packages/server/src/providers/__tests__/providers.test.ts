import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deepseekProvider, deepseekFactory } from '../deepseek.js';
import { zhipuEmbeddings, zhipuFactory } from '../zhipu.js';

const servers: Server[] = [];

/** A real HTTP peer speaking the two vendor shapes, so the adapter is tested over the wire. */
async function peer(
  handler: (path: string, body: unknown) => { status: number; body: unknown; headers?: Record<string, string> },
): Promise<string> {
  const server = createHttpServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => {
      raw += String(chunk);
    });
    request.on('end', () => {
      const result = handler(request.url ?? '/', JSON.parse(raw === '' ? '{}' : raw));
      response.writeHead(result.status, { 'content-type': 'application/json', ...(result.headers ?? {}) });
      response.end(JSON.stringify(result.body));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('deepseek provider', () => {
  it('sends the request shape and reads the reply', async () => {
    let seen: Record<string, unknown> = {};
    const base = await peer((_path, body) => {
      seen = body as Record<string, unknown>;
      return { status: 200, body: { choices: [{ message: { content: 'hello' } }], usage: { total_tokens: 7 } } };
    });
    const provider = deepseekProvider({ apiKey: 'k', baseUrl: base });
    const reply = await provider.complete({ prompt: 'q', system: 's', maxTokens: 32 });
    expect(reply.text).toBe('hello');
    expect(reply.tokens).toBe(7);
    expect(seen['model']).toBe('deepseek-chat');
    expect((seen['messages'] as unknown[]).length).toBe(2);
  });

  it('surfaces a provider failure as a named error', async () => {
    const base = await peer(() => ({ status: 500, body: { error: 'down' } }));
    await expect(deepseekProvider({ apiKey: 'k', baseUrl: base }).complete({ prompt: 'q' })).rejects.toThrow(
      /DeepSeek returned 500/,
    );
  });

  it('tolerates a reply with no choices and no usage', async () => {
    const base = await peer(() => ({ status: 200, body: {} }));
    const reply = await deepseekProvider({ apiKey: 'k', baseUrl: base }).complete({ prompt: 'q' });
    expect(reply.text).toBe('');
    expect(reply.tokens).toBeUndefined();
  });

  it('requires a key in the declarative form', () => {
    expect(() => deepseekFactory({})).toThrow(/apiKey/);
    expect(deepseekFactory({ apiKey: 'k', model: 'deepseek-reasoner' }).id).toBe('deepseek:deepseek-reasoner');
  });
});

describe('zhipu embeddings', () => {
  it('returns one vector per input', async () => {
    const base = await peer(() => ({ status: 200, body: { data: [{ embedding: [1, 2] }, { embedding: [3, 4] }] } }));
    const vectors = await zhipuEmbeddings({ apiKey: 'k', baseUrl: base }).embed(['a', 'b']);
    expect(vectors).toEqual([[1, 2], [3, 4]]);
  });

  it('does not call the provider for an empty batch', async () => {
    const vectors = await zhipuEmbeddings({ apiKey: 'k', baseUrl: 'http://127.0.0.1:1' }).embed([]);
    expect(vectors).toEqual([]);
  });

  it('treats a reply with no vectors as a mismatch', async () => {
    const base = await peer(() => ({ status: 200, body: {} }));
    await expect(zhipuEmbeddings({ apiKey: 'k', baseUrl: base }).embed(['a'])).rejects.toThrow(/different number/);
  });

  it('rejects a mismatched reply and a missing key', async () => {
    const base = await peer(() => ({ status: 200, body: { data: [{ embedding: [1] }] } }));
    await expect(zhipuEmbeddings({ apiKey: 'k', baseUrl: base }).embed(['a', 'b'])).rejects.toThrow(/different number/);
    expect(() => zhipuFactory({})).toThrow(/apiKey/);
    expect(zhipuFactory({ apiKey: 'k' }).id).toBe('zhipu:embedding-3');
  });

  it('surfaces a provider failure on a non-retryable status', async () => {
    const base = await peer(() => ({ status: 400, body: { error: 'bad request' } }));
    await expect(
      zhipuEmbeddings({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 }).embed(['a']),
    ).rejects.toThrow(/Zhipu returned 400/);
  });

  it('paces a 1302 rate limit, backs off, and succeeds on the next attempt', async () => {
    let calls = 0;
    const waits: number[] = [];
    const base = await peer(() => {
      calls += 1;
      return calls === 1
        ? { status: 429, body: { error: { code: 1302, message: 'rate limit reached' } } }
        : { status: 200, body: { data: [{ embedding: [1, 2] }] } };
    });
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      baseUrl: base,
      minIntervalMs: 0,
      baseDelayMs: 1_000,
      random: () => 0,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await expect(provider.embed(['a'])).resolves.toEqual([[1, 2]]);
    expect(calls).toBe(2);
    expect(waits).toEqual([500]);
  });

  it('honours Retry-After on a 1305 overload reply', async () => {
    let calls = 0;
    const waits: number[] = [];
    const base = await peer(() => {
      calls += 1;
      return calls === 1
        ? {
            status: 429,
            body: { error: { code: 1305, message: 'model overloaded' } },
            headers: { 'retry-after': '2' },
          }
        : { status: 200, body: { data: [{ embedding: [3] }] } };
    });
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      baseUrl: base,
      minIntervalMs: 0,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await expect(provider.embed(['a'])).resolves.toEqual([[3]]);
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  it('stops at once on terminal 429 codes instead of burning retries', async () => {
    let calls = 0;
    const waits: number[] = [];
    const base = await peer(() => {
      calls += 1;
      return { status: 429, body: { code: 1113, msg: 'account in arrears' } };
    });
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      baseUrl: base,
      minIntervalMs: 0,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await expect(provider.embed(['a'])).rejects.toMatchObject({
      code: 'MG_E_PROVIDER_MISSING',
      details: { status: 429, attempts: 1, code: '1113' },
    });
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });

  it('treats a named terminal 429 type the same way', async () => {
    let calls = 0;
    const base = await peer(() => {
      calls += 1;
      return { status: 429, body: { error: { type: 'API_KEY_QUOTA_EXHAUSTED', message: 'key exhausted' } } };
    });
    await expect(
      zhipuEmbeddings({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 }).embed(['a']),
    ).rejects.toThrow(/Zhipu returned 429 \(API_KEY_QUOTA_EXHAUSTED\)/);
    expect(calls).toBe(1);
  });

  it('stops after maxAttempts on a persistent throttle', async () => {
    let calls = 0;
    const waits: number[] = [];
    const base = await peer(() => {
      calls += 1;
      return { status: 429, body: { error: { code: 1302, message: 'rate limit reached' } } };
    });
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      baseUrl: base,
      minIntervalMs: 0,
      maxAttempts: 3,
      baseDelayMs: 100,
      random: () => 0,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await expect(provider.embed(['a'])).rejects.toMatchObject({
      code: 'MG_E_PROVIDER_MISSING',
      details: { status: 429, attempts: 3 },
    });
    expect(calls).toBe(3);
    expect(waits).toEqual([50, 100]);
  });

  it('retries an unclassified 429 whose body has no usable code', async () => {
    const responses = [
      () => new Response('not json', { status: 429 }),
      () => new Response('null', { status: 429 }),
      () => new Response(JSON.stringify({}), { status: 429 }),
      () => new Response(JSON.stringify({ data: [{ embedding: [7] }] }), { status: 200 }),
    ];
    let index = 0;
    const fetchImpl = (async () => {
      const make = responses[Math.min(index, responses.length - 1)] as () => Response;
      index += 1;
      return make();
    }) as unknown as typeof fetch;
    const waits: number[] = [];
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      fetch: fetchImpl,
      minIntervalMs: 0,
      maxAttempts: 4,
      baseDelayMs: 100,
      random: () => 0,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await expect(provider.embed(['a'])).resolves.toEqual([[7]]);
    expect(index).toBe(4);
    expect(waits).toEqual([50, 100, 200]);
  });

  it('retries a network fault and returns the last failure when attempts run out', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) throw new Error('socket hang up');
      return new Response(JSON.stringify({ data: [{ embedding: [5] }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = zhipuEmbeddings({
      apiKey: 'k',
      fetch: fetchImpl,
      minIntervalMs: 0,
      baseDelayMs: 100,
      random: () => 0,
      sleep: async () => undefined,
    });
    await expect(provider.embed(['a'])).resolves.toEqual([[5]]);
    expect(calls).toBe(2);

    const alwaysFail = (async () => {
      throw new Error('socket hang up');
    }) as unknown as typeof fetch;
    await expect(
      zhipuEmbeddings({
        apiKey: 'k',
        fetch: alwaysFail,
        minIntervalMs: 0,
        maxAttempts: 2,
        sleep: async () => undefined,
      }).embed(['a']),
    ).rejects.toThrow(/socket hang up/);
  });

  it('refuses a non-retryable empty reply body and an invalid attempt count', async () => {
    const fetchImpl = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
    await expect(
      zhipuEmbeddings({ apiKey: 'k', fetch: fetchImpl, minIntervalMs: 0 }).embed(['a']),
    ).rejects.toMatchObject({ code: 'MG_E_PROVIDER_MISSING', details: { status: 403 } });
    expect(() => zhipuEmbeddings({ apiKey: 'k', maxAttempts: 0 })).toThrow(/positive integer/);
  });

  it('uses the real timer and default schedule when nothing is injected', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: { code: 1302 } }), { status: 429 })
        : new Response(JSON.stringify({ data: [{ embedding: [9] }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = zhipuEmbeddings({ apiKey: 'k', fetch: fetchImpl });
    const pending = provider.embed(['a']);
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual([[9]]);
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it('lets the declarative form set the model and the base URL', async () => {
    // The factory is what a config file reaches, so an ignored `model` would mean a
    // deployment silently ran a different model than it declared — and an ignored
    // `baseUrl` would mean it called the vendor instead of the gateway.
    let path = '';
    const base = await peer((url) => {
      path = url;
      return { status: 200, body: { data: [{ embedding: [0.1, 0.2] }] } };
    });
    const provider = zhipuFactory({ apiKey: 'k', model: 'embedding-3', baseUrl: base });
    expect(provider.id).toBe('zhipu:embedding-3');
    const vectors = await provider.embed(['hello']);
    expect(vectors).toEqual([[0.1, 0.2]]);
    expect(path).toBe('/embeddings');
  });

  it('refuses a reply whose entry holds no vector, instead of indexing an empty one', async () => {
    // The count would have matched: two inputs, two entries. An empty vector would
    // then reach the index, where every comparison against it is meaningless and no
    // consumer could tell that from a genuine miss.
    const base = await peer(() => ({ status: 200, body: { data: [{}, { embedding: [1] }] } }));
    const provider = zhipuEmbeddings({ apiKey: 'k', baseUrl: base });
    await expect(provider.embed(['a', 'b'])).rejects.toThrow(/no vector/);
    const zero = await peer(() => ({ status: 200, body: { data: [{ embedding: [] }] } }));
    await expect(zhipuEmbeddings({ apiKey: 'k', baseUrl: zero }).embed(['a'])).rejects.toThrow(/no vector/);
  });
});

describe('the declarative form of both providers', () => {
  it('falls back to the documented default model when the config names none', async () => {
    const base = await peer(() => ({ status: 200, body: { choices: [{ message: { content: 'ok' } }] } }));
    const provider = deepseekFactory({ apiKey: 'k', baseUrl: base });
    expect(provider.id).toBe('deepseek:deepseek-chat');
  });

  it('gives deepseek the model and base URL it was configured with', async () => {
    let path = '';
    const base = await peer((url) => {
      path = url;
      return { status: 200, body: { choices: [{ message: { content: 'ok' } }] } };
    });
    const provider = deepseekFactory({ apiKey: 'k', model: 'deepseek-reasoner', baseUrl: base });
    expect(provider.id).toBe('deepseek:deepseek-reasoner');
    const reply = await provider.complete({ prompt: 'q' });
    expect(reply.model).toBe('deepseek-reasoner');
    expect(path).toBe('/chat/completions');
  });
});

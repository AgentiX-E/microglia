/**
 * The 2026-07-28 surface, one branch per conformance case.
 *
 * Every negative case below is a branch the specification's own fixture walks: the order in which a server
 * answers `406`, `-32700`, `-32600`, `-32602`, `-32020` and `-32022` is what a client's era probe reads to
 * decide whether to fall back, so a handler that returned the right code for the wrong reason would still
 * break the client that depends on the order. The HTTP cases go through `createApp` rather than calling the
 * handler directly, because the era routing is part of the contract: the same path serves both revisions.
 */
import { describe, expect, it } from 'vitest';
import { EmbeddedMemory, MemoryJournal } from '@agentix-e/microglia/memory';
import { openMicroglia, type Microglia } from '@agentix-e/microglia';
import { createApp } from '../app.js';
import { RPC_INVALID_PARAMS, RPC_INVALID_REQUEST, RPC_METHOD_NOT_FOUND, RPC_PARSE_ERROR } from '../mcp.js';
import {
  MCP_META_KEYS,
  MODERN_CACHE_SCOPE,
  MODERN_CACHE_TTL_MS,
  MODERN_INSTRUCTIONS,
  MODERN_PROTOCOL,
  MODERN_PROTOCOL_VERSIONS,
  MODERN_TOOLS,
  RPC_HEADER_MISMATCH,
  RPC_UNSUPPORTED_PROTOCOL_VERSION,
  createModernMcpHandler,
  isModernRequest,
  type ModernHeaders,
  type ModernReply,
  type ModernRequest,
} from '../mcp-modern.js';

async function facade(): Promise<Microglia> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  return openMicroglia({ app: 'modern-test', namespace: 'acme', store, clock: { now: () => 1_700_000_000_000 } });
}

const CLIENT_META = {
  [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL,
  [MCP_META_KEYS.clientInfo]: { name: 'conformance', version: '0' },
  [MCP_META_KEYS.clientCapabilities]: {},
};

const ACCEPT = 'application/json, text/event-stream';

type BodyOptions = {
  readonly params?: Record<string, unknown>;
  readonly meta?: unknown;
  readonly id?: number | string | null;
  readonly omitId?: boolean;
  readonly jsonrpc?: string;
};

function envelope(method: string, options: BodyOptions = {}): string {
  const params: Record<string, unknown> = { ...(options.params ?? {}), _meta: options.meta ?? CLIENT_META };
  const body: Record<string, unknown> = { jsonrpc: options.jsonrpc ?? '2.0', method, params };
  if (options.omitId !== true) body['id'] = options.id ?? 7;
  return JSON.stringify(body);
}

function headers(overrides: Partial<ModernHeaders> = {}): ModernHeaders {
  return { accept: ACCEPT, protocolVersion: MODERN_PROTOCOL, method: 'tools/list', ...overrides };
}

const respond = (handler: ReturnType<typeof createModernMcpHandler>, request: ModernRequest): Promise<ModernReply> =>
  handler(request);

type Envelope = {
  readonly jsonrpc: string;
  readonly id: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: Record<string, unknown> };
  readonly result?: Record<string, unknown>;
};

function envelopeOf(reply: ModernReply): Envelope {
  return reply.body as Envelope;
}

describe('the era probe', () => {
  it('reads the header first, and the body when the header is missing', () => {
    expect(isModernRequest(MODERN_PROTOCOL, undefined)).toBe(true);
    expect(isModernRequest(undefined, { params: { _meta: CLIENT_META } })).toBe(true);
    expect(isModernRequest('2025-06-18', { params: { _meta: CLIENT_META } })).toBe(true);
    expect(isModernRequest(undefined, { params: { _meta: {} } })).toBe(false);
    expect(isModernRequest(undefined, { params: {} })).toBe(false);
    expect(isModernRequest(undefined, {})).toBe(false);
    expect(isModernRequest(undefined, 'not an object')).toBe(false);
  });
});

describe('the transport contract', () => {
  it('answers 406 before it reads the body, when either media type is missing', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    for (const accept of [undefined, 'application/json', 'text/event-stream', 'text/plain']) {
      const reply = await respond(handler, {
        headers: { ...headers(), ...(accept === undefined ? { accept: undefined } : { accept }) } as ModernHeaders,
        raw: 'not json at all',
      });
      expect(reply.status).toBe(406);
      expect(reply.body).toEqual({
        error: 'not acceptable',
        detail: 'POST requires Accept: application/json, text/event-stream',
      });
    }
  });

  it('answers a parse error with -32700, and a non-request envelope with -32600', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const broken = await respond(handler, { headers: headers(), raw: '{' });
    expect(broken.status).toBe(400);
    expect(envelopeOf(broken).error?.code).toBe(RPC_PARSE_ERROR);

    for (const raw of ['[]', '42', JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'tools/list', params: {} })]) {
      const reply = await respond(handler, { headers: headers(), raw });
      expect(reply.status).toBe(400);
      expect(envelopeOf(reply).error?.code).toBe(RPC_INVALID_REQUEST);
    }

    const noMethod = await respond(handler, {
      headers: headers(),
      raw: JSON.stringify({ jsonrpc: '2.0', id: 'a', method: '', params: {} }),
    });
    expect(envelopeOf(noMethod).id).toBe('a');
    expect(envelopeOf(noMethod).error?.code).toBe(RPC_INVALID_REQUEST);

    const numeric = await respond(handler, {
      headers: headers(),
      raw: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 9, params: {} }),
    });
    expect(envelopeOf(numeric).id).toBe(3);
  });

  it('requires params to be an object, and answers with the id it was given', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    for (const params of [undefined, [], 'text']) {
      const raw = JSON.stringify({ jsonrpc: '2.0', id: 'p', method: 'tools/list', params });
      const reply = await respond(handler, { headers: headers(), raw });
      expect(reply.status).toBe(400);
      expect(envelopeOf(reply).error?.code).toBe(RPC_INVALID_PARAMS);
      expect(envelopeOf(reply).error?.message).toBe('Invalid params: params must be an object');
    }
  });
});

describe('per-request metadata and headers', () => {
  it('refuses a request with no protocol header before it looks at _meta', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: { accept: ACCEPT, method: 'tools/list' },
      raw: envelope('tools/list'),
    });
    expect(reply.status).toBe(400);
    expect(envelopeOf(reply).error?.code).toBe(RPC_HEADER_MISMATCH);
    expect(envelopeOf(reply).error?.message).toBe('Header mismatch: MCP-Protocol-Version header is required');
  });

  it('requires _meta and each of its three keys, in the order the revision states', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const noMeta = await respond(handler, {
      headers: headers(),
      raw: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(envelopeOf(noMeta).error?.code).toBe(RPC_INVALID_PARAMS);
    expect(envelopeOf(noMeta).error?.message).toBe('Invalid params: params._meta is required and must be an object');

    const versionKey = `params._meta['${MCP_META_KEYS.protocolVersion}']`;
    const noVersion = await respond(handler, {
      headers: headers(),
      raw: envelope('tools/list', { meta: { ...CLIENT_META, [MCP_META_KEYS.protocolVersion]: 20260728 } }),
    });
    expect(envelopeOf(noVersion).error?.message).toBe(
      `Invalid params: ${versionKey} is required and must be a string`,
    );
  });

  it('refuses a header that disagrees with _meta, and a version it does not serve', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const disagree = await respond(handler, {
      headers: headers({ protocolVersion: '2025-11-25' }),
      raw: envelope('tools/list'),
    });
    expect(disagree.status).toBe(400);
    expect(envelopeOf(disagree).error?.code).toBe(RPC_HEADER_MISMATCH);
    expect(envelopeOf(disagree).error?.message).toBe(
      'Header mismatch: MCP-Protocol-Version header does not match params._meta',
    );

    const old = '2025-11-25';
    const unsupported = await respond(handler, {
      headers: headers({ protocolVersion: old }),
      raw: envelope('tools/list', {
        meta: { ...CLIENT_META, [MCP_META_KEYS.protocolVersion]: old },
      }),
    });
    expect(unsupported.status).toBe(400);
    expect(envelopeOf(unsupported).error?.code).toBe(RPC_UNSUPPORTED_PROTOCOL_VERSION);
    expect(envelopeOf(unsupported).error?.data).toEqual({
      supported: MODERN_PROTOCOL_VERSIONS,
      requested: old,
    });
  });

  it('requires clientInfo and clientCapabilities as objects', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const noInfo = await respond(handler, {
      headers: headers(),
      raw: envelope('tools/list', {
        meta: { [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL, [MCP_META_KEYS.clientCapabilities]: {} },
      }),
    });
    expect(envelopeOf(noInfo).error?.message).toBe(
      `Invalid params: params._meta['${MCP_META_KEYS.clientInfo}'] is required and must be an object`,
    );

    const noCaps = await respond(handler, {
      headers: headers(),
      raw: envelope('tools/list', {
        meta: { [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL, [MCP_META_KEYS.clientInfo]: {} },
      }),
    });
    expect(envelopeOf(noCaps).error?.message).toBe(
      `Invalid params: params._meta['${MCP_META_KEYS.clientCapabilities}'] is required and must be an object`,
    );
  });

  it('requires Mcp-Method to mirror the body, and answers 400 -32020 when it does not', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    for (const method of [undefined, 'tools/call']) {
      const reply = await respond(handler, {
        headers: { accept: ACCEPT, protocolVersion: MODERN_PROTOCOL, ...(method === undefined ? {} : { method }) },
        raw: envelope('tools/list'),
      });
      expect(reply.status).toBe(400);
      expect(envelopeOf(reply).error?.code).toBe(RPC_HEADER_MISMATCH);
      expect(envelopeOf(reply).error?.message).toBe(
        'Header mismatch: Mcp-Method header is required and must match the body method',
      );
    }
  });

  it('requires Mcp-Name to mirror params.name on tools/call', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'tools/call' }),
      raw: envelope('tools/call', { params: { name: 'microglia_recall', arguments: {} } }),
    });
    expect(reply.status).toBe(400);
    expect(envelopeOf(reply).error?.code).toBe(RPC_HEADER_MISMATCH);
    expect(envelopeOf(reply).error?.message).toBe(
      'Header mismatch: Mcp-Name header is required and must match params.name',
    );
  });
});

describe('server/discover and the two list/call methods', () => {
  it('answers server/discover with the five required fields and the server identity', async () => {
    const handler = createModernMcpHandler({ microglia: await facade(), serverName: 'acme-memory', version: '9.9.9' });
    const reply = await respond(handler, {
      headers: headers({ method: 'server/discover' }),
      raw: envelope('server/discover'),
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {
        resultType: 'complete',
        supportedVersions: [MODERN_PROTOCOL],
        capabilities: { tools: {} },
        ttlMs: MODERN_CACHE_TTL_MS,
        cacheScope: MODERN_CACHE_SCOPE,
        _meta: { [MCP_META_KEYS.serverInfo]: { name: 'acme-memory', version: '9.9.9' } },
        instructions: MODERN_INSTRUCTIONS,
      },
    });
  });

  it('lists the two tools in one deterministic order, with caching hints', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const first = await respond(handler, { headers: headers(), raw: envelope('tools/list') });
    const second = await respond(handler, { headers: headers(), raw: envelope('tools/list', { id: 8 }) });
    const result = envelopeOf(first).result as {
      tools: readonly { name: string }[];
      resultType: string;
      ttlMs: number;
      cacheScope: string;
      _meta: Record<string, unknown>;
    };
    expect(first.status).toBe(200);
    expect(result.tools.map((tool) => tool.name)).toEqual(['microglia_feedback', 'microglia_recall']);
    expect(result.tools.map((tool) => tool.name)).toEqual(MODERN_TOOLS.map((tool) => tool.name));
    expect(result.resultType).toBe('complete');
    expect(result.ttlMs).toBe(MODERN_CACHE_TTL_MS);
    expect(result.cacheScope).toBe(MODERN_CACHE_SCOPE);
    expect(result._meta).toEqual({ [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL });
    expect((envelopeOf(second).result as { tools: unknown }).tools).toEqual(result.tools);
  });

  it('refuses initialize with 404 and names server/discover as the replacement', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'initialize' }),
      raw: envelope('initialize'),
    });
    expect(reply.status).toBe(404);
    expect(envelopeOf(reply).error?.code).toBe(RPC_METHOD_NOT_FOUND);
    expect(envelopeOf(reply).error?.message).toContain('server/discover');
  });

  it('refuses an unknown method with 404 and -32601', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'resources/list' }),
      raw: envelope('resources/list'),
    });
    expect(reply.status).toBe(404);
    expect(envelopeOf(reply).error).toEqual({ code: RPC_METHOD_NOT_FOUND, message: "Method not found: 'resources/list'" });
  });

  it('answers a notification with 202 and no body', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'server/discover' }),
      raw: envelope('server/discover', { omitId: true }),
    });
    expect(reply).toEqual({ status: 202 });
  });

  it('runs microglia_recall with the modern result envelope', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'tools/call', name: 'microglia_recall' }),
      raw: envelope('tools/call', {
        params: { name: 'microglia_recall', arguments: { taskType: 'chart.recommend', question: 'which chart?' } },
      }),
    });
    expect(reply.status).toBe(200);
    const result = envelopeOf(reply).result as {
      resultType: string;
      content: readonly { type: string; text: string }[];
      isError: boolean;
      _meta: Record<string, unknown>;
    };
    expect(result.resultType).toBe('complete');
    expect(result.content).toEqual([{ type: 'text', text: '' }]);
    expect(result.isError).toBe(false);
    expect(result._meta[MCP_META_KEYS.protocolVersion]).toBe(MODERN_PROTOCOL);
    expect(result._meta['ids']).toEqual([]);
    expect(typeof result._meta['hash']).toBe('string');
  });

  it('reports an unknown run as a tool error inside a 200, with the modern envelope', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'tools/call', name: 'microglia_feedback' }),
      raw: envelope('tools/call', {
        params: { name: 'microglia_feedback', arguments: { runId: 'run_missing', kind: 'rating', value: 'up' } },
      }),
    });
    expect(reply.status).toBe(200);
    const result = envelopeOf(reply).result as {
      resultType: string;
      content: readonly { type: string; text: string }[];
      isError: boolean;
      _meta: Record<string, unknown>;
    };
    expect(result.resultType).toBe('complete');
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("No run 'run_missing' in this namespace.");
    expect(result._meta[MCP_META_KEYS.protocolVersion]).toBe(MODERN_PROTOCOL);
  });

  it('refuses a call whose tool name is missing, empty or unknown', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    for (const name of [undefined, '']) {
      const reply = await respond(handler, {
        headers: headers({ method: 'tools/call', ...(name === undefined ? {} : { name }) }),
        raw: envelope('tools/call', { params: { ...(name === undefined ? {} : { name }), arguments: {} } }),
      });
      expect(reply.status).toBe(400);
      expect(envelopeOf(reply).error?.code).toBe(RPC_INVALID_PARAMS);
      expect(envelopeOf(reply).error?.message).toBe('Invalid params: params.name must be a non-empty string');
    }

    const unknown = await respond(handler, {
      headers: headers({ method: 'tools/call', name: 'microglia_forget' }),
      raw: envelope('tools/call', { params: { name: 'microglia_forget', arguments: {} } }),
    });
    expect(unknown.status).toBe(400);
    expect(envelopeOf(unknown).error?.code).toBe(RPC_INVALID_PARAMS);
    expect(envelopeOf(unknown).error?.message).toBe("Invalid params: unknown tool 'microglia_forget'");
    expect(envelopeOf(unknown).error?.data).toEqual({ tools: ['microglia_feedback', 'microglia_recall'] });
  });

  it('turns a malformed call into -32602 with the reason the shared tool layer gave', async () => {
    const handler = createModernMcpHandler({ microglia: await facade() });
    const reply = await respond(handler, {
      headers: headers({ method: 'tools/call', name: 'microglia_recall' }),
      raw: envelope('tools/call', {
        params: { name: 'microglia_recall', arguments: { taskType: 'chart.recommend' } },
      }),
    });
    expect(reply.status).toBe(400);
    expect(envelopeOf(reply).error?.code).toBe(RPC_INVALID_PARAMS);
    expect(envelopeOf(reply).error?.message).toBe('Invalid params: `question` must be a non-empty string');
  });
});

describe('the HTTP path serves both eras', () => {
  it('routes a modern header to the modern handler and a legacy body to the legacy one', async () => {
    const microglia = await facade();
    const app = createApp({ microglia });

    const discover = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: ACCEPT,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'server/discover',
      },
      body: envelope('server/discover'),
    });
    expect(discover.status).toBe(200);
    expect(((await discover.json()) as Envelope).result?.['supportedVersions']).toEqual([MODERN_PROTOCOL]);

    const legacy = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
    });
    expect(legacy.status).toBe(200);
    expect(((await legacy.json()) as Envelope).result?.['protocolVersion']).toBe('2025-06-18');
  });

  it('routes a headerless body whose _meta is modern to the modern handler, and answers -32020', async () => {
    const app = createApp({ microglia: await facade() });
    const reply = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { accept: ACCEPT, 'content-type': 'application/json', 'mcp-method': 'tools/list' },
      body: envelope('tools/list'),
    });
    expect(reply.status).toBe(400);
    const body = (await reply.json()) as Envelope;
    expect(body.error?.code).toBe(RPC_HEADER_MISMATCH);
    expect(body.error?.message).toBe('Header mismatch: MCP-Protocol-Version header is required');
  });

  it('answers 406 and 400 from the modern handler, and 202 for a notification with no body', async () => {
    const app = createApp({ microglia: await facade() });
    const notAcceptable = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'tools/list',
      },
      body: envelope('tools/list'),
    });
    expect(notAcceptable.status).toBe(406);
    expect(await notAcceptable.json()).toEqual({
      error: 'not acceptable',
      detail: 'POST requires Accept: application/json, text/event-stream',
    });

    const parseError = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: ACCEPT,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'tools/list',
      },
      body: '{',
    });
    expect(parseError.status).toBe(400);
    expect(((await parseError.json()) as Envelope).error?.code).toBe(RPC_PARSE_ERROR);

    const notification = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: ACCEPT,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'server/discover',
      },
      body: envelope('server/discover', { omitId: true }),
    });
    expect(notification.status).toBe(202);
    expect(await notification.text()).toBe('');
  });

  it('refuses initialize over the modern era with 404', async () => {
    const app = createApp({ microglia: await facade() });
    const reply = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: ACCEPT,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'initialize',
      },
      body: envelope('initialize'),
    });
    expect(reply.status).toBe(404);
    expect(((await reply.json()) as Envelope).error?.code).toBe(RPC_METHOD_NOT_FOUND);
  });

  it('keeps the bearer token check in front of both eras', async () => {
    const app = createApp({ microglia: await facade(), token: 'secret' });
    const reply = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        accept: ACCEPT,
        'content-type': 'application/json',
        'mcp-protocol-version': MODERN_PROTOCOL,
        'mcp-method': 'server/discover',
      },
      body: envelope('server/discover'),
    });
    expect(reply.status).toBe(401);
  });
});

/**
 * The 2026-07-28 MCP surface: stateless, self-describing, discoverable.
 *
 * The revision retired the handshake and the session. Every request carries its own protocol version,
 * client identity and client capabilities in `params._meta`, mirrors three of its fields into headers a
 * gateway can route on, and may land on any replica behind a round-robin balancer with no shared state.
 * `server/discover` is the optional call that replaces `initialize`: a client that wants the capabilities
 * up front asks once; a client that already knows the version inlines its calls.
 *
 * ## Why this is a separate handler and not a branch inside `createMcpHandler`
 *
 * The two eras disagree on almost every response byte. Legacy `tools/call` returns `{content, isError}`
 * and reports a malformed call as `-32602` with a tool-flavoured message; modern returns
 * `{resultType: 'complete', content, isError, _meta}` and rejects `initialize` with `404` and `-32601`.
 * Folding the two into one function would put a version check in front of every field. Two handlers over
 * one tool implementation (`mcp-tools.ts`) keep each wire honest, and the shared module is what stops the
 * answers from diverging.
 *
 * ## The dual-era endpoint
 *
 * `POST /v1/mcp` serves both eras: a request whose `MCP-Protocol-Version` header (or `_meta` version) names
 * `2026-07-28` is read by this handler, anything else by the legacy one. A server that speaks only modern
 * would answer a `2025-11-25` request with `-32022`; this one speaks both, so `-32022` fires only when the
 * handler is handed a version it truly does not serve — which is what the unit test does directly.
 *
 * ## Validation order
 *
 * The order below is the one the specification's own conformance fixture checks, and it matters: `Accept`
 * is an HTTP matter and answers `406` before any JSON is read; a parse error is `-32700`; an envelope that
 * is not a request is `-32600`; body shape is `-32602`; header/body disagreement is `-32020`; a version this
 * endpoint does not serve is `-32022`. A server that checked version first would answer a malformed body
 * with the wrong code, and a client's fallback probe — which reads the code to decide whether to speak
 * legacy — would take the wrong branch.
 */
import type { JsonRpcId, JsonRpcResponse, McpOptions } from './mcp.js';
import { RPC_INVALID_PARAMS, RPC_INVALID_REQUEST, RPC_METHOD_NOT_FOUND, RPC_PARSE_ERROR } from './mcp.js';
import { MCP_TOOLS, asRecord, invokeMcpTool, type McpTool } from './mcp-tools.js';

/** The revision this handler implements. */
export const MODERN_PROTOCOL = '2026-07-28';
/** What `server/discover` advertises and what `-32022` carries as `supported`. */
export const MODERN_PROTOCOL_VERSIONS = [MODERN_PROTOCOL] as const;

/** The `_meta` keys the revision names. String keys with a slash, so they cannot collide with a host's. */
export const MCP_META_KEYS = {
  protocolVersion: 'io.modelcontextprotocol/protocolVersion',
  clientInfo: 'io.modelcontextprotocol/clientInfo',
  clientCapabilities: 'io.modelcontextprotocol/clientCapabilities',
  serverInfo: 'io.modelcontextprotocol/serverInfo',
} as const;

/** JSON-RPC codes this revision adds. */
export const RPC_HEADER_MISMATCH = -32020;
export const RPC_UNSUPPORTED_PROTOCOL_VERSION = -32022;

/**
 * Zero, and private: two tools whose names cannot change while the process runs. A catalogue that
 * advertised a longer TTL would be claiming a caching story the server has not agreed to provide.
 */
export const MODERN_CACHE_TTL_MS = 0;
export const MODERN_CACHE_SCOPE = 'private';

/** What `server/discover` says about how to use the server. One sentence, in the voice of the tool list. */
export const MODERN_INSTRUCTIONS =
  'Call microglia_recall before answering to read what this workspace has learned; call ' +
  'microglia_feedback when an answer was wrong so the correction becomes a convention.';

/**
 * The tool list in a deterministic order — sorted by name, once, at module load.
 *
 * The revision requires list results to come back in a deterministic order so an upstream prompt cache
 * stays warm across reconnects. Sorting here rather than in the handler makes the guarantee a property of
 * the value: there is no code path that can emit a different order.
 */
export const MODERN_TOOLS: readonly McpTool[] = [...MCP_TOOLS].sort((a, b) => a.name.localeCompare(b.name));

/** The headers this handler reads, already lower-cased by any HTTP layer that reaches it. */
export type ModernHeaders = {
  readonly accept?: string;
  readonly protocolVersion?: string;
  readonly method?: string;
  readonly name?: string;
};

export type ModernRequest = {
  readonly headers: ModernHeaders;
  /** The raw request body, unparsed: `406` is decided before the parser is allowed to see it. */
  readonly raw: string;
};

/**
 * Either a JSON-RPC envelope, or the plain `{error, detail}` body the transport answers with when the
 * request never reached JSON-RPC (`406`).
 */
export type ModernBody =
  | JsonRpcResponse
  | { readonly error: string; readonly detail: string };

export type ModernReply = {
  readonly status: 200 | 202 | 400 | 404 | 406;
  readonly body?: ModernBody;
};

/**
 * Whether a request belongs to the modern era.
 *
 * The header decides for a well-formed modern client; the body covers the case the conformance fixture
 * calls N8 — a modern `_meta` with the header missing — so the client gets `-32020` with the reason instead
 * of a legacy `-32601` that would send its fallback probe down the wrong branch.
 */
export function isModernRequest(protocolVersionHeader: string | undefined, body: unknown): boolean {
  if (protocolVersionHeader === MODERN_PROTOCOL) return true;
  const envelope = asRecord(body);
  if (envelope === undefined) return false;
  const params = asRecord(envelope['params']);
  if (params === undefined) return false;
  const meta = asRecord(params['_meta']);
  if (meta === undefined) return false;
  return meta[MCP_META_KEYS.protocolVersion] === MODERN_PROTOCOL;
}

function success(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function failure(id: JsonRpcId, code: number, message: string, data?: unknown): ModernReply {
  return {
    status: 400,
    body: {
      jsonrpc: '2.0',
      id,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    },
  };
}

export type ModernMcpHandler = (request: ModernRequest) => Promise<ModernReply>;

export function createModernMcpHandler(options: McpOptions): ModernMcpHandler {
  const serverInfo = {
    name: options.serverName ?? 'microglia',
    version: options.version ?? '0.1.0',
  };
  const meta = { [MCP_META_KEYS.protocolVersion]: MODERN_PROTOCOL };

  return async ({ headers, raw }) => {
    const accept = headers.accept ?? '';
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      return {
        status: 406,
        body: { error: 'not acceptable', detail: 'POST requires Accept: application/json, text/event-stream' },
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return failure(null, RPC_PARSE_ERROR, 'Parse error');
    }

    const envelope = asRecord(parsed);
    if (envelope === undefined || envelope['jsonrpc'] !== '2.0') {
      return failure(null, RPC_INVALID_REQUEST, 'Invalid Request: body must be a single JSON-RPC request object');
    }

    const rawId = envelope['id'];
    const id: JsonRpcId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null;
    const hasId = Object.prototype.hasOwnProperty.call(envelope, 'id');

    const method = envelope['method'];
    if (typeof method !== 'string' || method.length === 0) {
      return failure(id, RPC_INVALID_REQUEST, 'Invalid Request: `method` must be a non-empty string');
    }

    const params = asRecord(envelope['params']);
    if (params === undefined) {
      return failure(id, RPC_INVALID_PARAMS, 'Invalid params: params must be an object');
    }

    const headerVersion = headers.protocolVersion;
    if (headerVersion === undefined || headerVersion.length === 0) {
      return failure(id, RPC_HEADER_MISMATCH, 'Header mismatch: MCP-Protocol-Version header is required');
    }

    const requestMeta = asRecord(params['_meta']);
    if (requestMeta === undefined) {
      return failure(id, RPC_INVALID_PARAMS, 'Invalid params: params._meta is required and must be an object');
    }

    const metaVersion = requestMeta[MCP_META_KEYS.protocolVersion];
    if (typeof metaVersion !== 'string') {
      return failure(
        id,
        RPC_INVALID_PARAMS,
        `Invalid params: params._meta['${MCP_META_KEYS.protocolVersion}'] is required and must be a string`,
      );
    }

    if (headerVersion !== metaVersion) {
      return failure(
        id,
        RPC_HEADER_MISMATCH,
        'Header mismatch: MCP-Protocol-Version header does not match params._meta',
      );
    }

    if (!(MODERN_PROTOCOL_VERSIONS as readonly string[]).includes(metaVersion)) {
      return failure(id, RPC_UNSUPPORTED_PROTOCOL_VERSION, 'Unsupported protocol version', {
        supported: MODERN_PROTOCOL_VERSIONS,
        requested: metaVersion,
      });
    }

    if (asRecord(requestMeta[MCP_META_KEYS.clientInfo]) === undefined) {
      return failure(
        id,
        RPC_INVALID_PARAMS,
        `Invalid params: params._meta['${MCP_META_KEYS.clientInfo}'] is required and must be an object`,
      );
    }

    if (asRecord(requestMeta[MCP_META_KEYS.clientCapabilities]) === undefined) {
      return failure(
        id,
        RPC_INVALID_PARAMS,
        `Invalid params: params._meta['${MCP_META_KEYS.clientCapabilities}'] is required and must be an object`,
      );
    }

    if (headers.method !== method) {
      return failure(
        id,
        RPC_HEADER_MISMATCH,
        'Header mismatch: Mcp-Method header is required and must match the body method',
      );
    }

    if (method === 'tools/call' && headers.name !== params['name']) {
      return failure(
        id,
        RPC_HEADER_MISMATCH,
        'Header mismatch: Mcp-Name header is required and must match params.name',
      );
    }

    // `initialize` is a method this revision *removed*; the message names the replacement so a client can
    // switch eras in one step instead of probing.
    if (method === 'initialize') {
      return {
        status: 404,
        body: {
          jsonrpc: '2.0',
          id,
          error: {
            code: RPC_METHOD_NOT_FOUND,
            message:
              'Method not found. This server implements the 2026-07-28 stateless protocol; send ' +
              'server/discover instead of initialize.',
          },
        },
      };
    }

    if (method !== 'server/discover' && method !== 'tools/list' && method !== 'tools/call') {
      return {
        status: 404,
        body: {
          jsonrpc: '2.0',
          id,
          error: { code: RPC_METHOD_NOT_FOUND, message: `Method not found: '${method}'` },
        },
      };
    }

    // A notification carries no id and is owed no body; 202 says "received", which is all one can be owed.
    if (!hasId) return { status: 202 };

    if (method === 'server/discover') {
      return {
        status: 200,
        body: success(id, {
          resultType: 'complete',
          supportedVersions: MODERN_PROTOCOL_VERSIONS,
          capabilities: { tools: {} },
          ttlMs: MODERN_CACHE_TTL_MS,
          cacheScope: MODERN_CACHE_SCOPE,
          _meta: { [MCP_META_KEYS.serverInfo]: serverInfo },
          instructions: MODERN_INSTRUCTIONS,
        }),
      };
    }

    if (method === 'tools/list') {
      return {
        status: 200,
        body: success(id, {
          tools: MODERN_TOOLS,
          resultType: 'complete',
          ttlMs: MODERN_CACHE_TTL_MS,
          cacheScope: MODERN_CACHE_SCOPE,
          _meta: meta,
        }),
      };
    }

    const toolName = params['name'];
    if (typeof toolName !== 'string' || toolName.length === 0) {
      return failure(id, RPC_INVALID_PARAMS, 'Invalid params: params.name must be a non-empty string');
    }
    if (!MODERN_TOOLS.some((tool) => tool.name === toolName)) {
      return {
        status: 400,
        body: {
          jsonrpc: '2.0',
          id,
          error: {
            code: RPC_INVALID_PARAMS,
            message: `Invalid params: unknown tool '${toolName}'`,
            data: { tools: MODERN_TOOLS.map((tool) => tool.name) },
          },
        },
      };
    }
    const outcome = await invokeMcpTool(options.microglia, params);
    if (outcome.kind === 'invalid') {
      return failure(id, RPC_INVALID_PARAMS, `Invalid params: ${outcome.message}`, outcome.data);
    }
    return {
      status: 200,
      body: success(id, {
        resultType: 'complete',
        content: [{ type: 'text', text: outcome.text }],
        isError: outcome.isError,
        _meta: { ...meta, ...(outcome.meta ?? {}) },
      }),
    };
  };
}

/** Re-exported so a host importing only this file still sees the tool type. */
export type { McpTool };
/** Re-exported for callers that validate a tool name without importing the handler. */
export { MCP_TOOLS };

/**
 * The MCP surface: two tools, and nothing else.
 *
 * An agent that can ask will ask too often — every turn, for every question — so
 * the surface is deliberately two calls: look up what this workspace has learned,
 * and say that an answer was wrong. Anything larger turns the library into a second
 * product with its own tool taxonomy, and the gate in §17.21 measures exactly that
 * risk (≤2 calls per task; an agent that recalls every turn has replaced a prompt
 * block with a latency tax).
 *
 * ## One deviation from the written contract, and why
 *
 * §17.21 sketched `microglia_feedback` as `{taskId, kind, after}`. The shipped tool
 * takes **`runId`**, because feedback in this library attaches to a *run* — one
 * immutable generation — and a task can have several attempts. A task id alone
 * cannot say which attempt the user was judging, and guessing "the last one" would
 * blame a generation that may have been correct. The schema below is the corrected
 * contract; §17.21 carries the note.
 *
 * ## Transport
 *
 * JSON-RPC 2.0 over HTTP (`POST /v1/mcp`), one request per call, no SSE. That is
 * enough for a tool caller and testable without a socket dance; stdio is a
 * transport, not a behaviour, and can be added without touching this file.
 */
import type { JsonObject, Microglia } from '@agentix-e/microglia';
import { MCP_TOOLS, asRecord, invokeMcpTool } from './mcp-tools.js';

export { MCP_TOOLS, type McpTool } from './mcp-tools.js';

/** Newest first; the negotiated version is echoed when a client asks for one we serve. */
export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2024-11-05'] as const;
export const MCP_LATEST_PROTOCOL = MCP_PROTOCOL_VERSIONS[0];

export type JsonRpcId = string | number | null;

export type JsonRpcResponse = {
  readonly jsonrpc: '2.0';
  readonly id: JsonRpcId;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
};

/** JSON-RPC codes this server returns. Tool failures are results, not codes. */
export const RPC_PARSE_ERROR = -32700;
export const RPC_INVALID_REQUEST = -32600;
export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INVALID_PARAMS = -32602;

export type McpOptions = {
  readonly microglia: Microglia;
  readonly serverName?: string;
  readonly version?: string;
};

function failure(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

function success(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

/**
 * A tool's outcome, in the shape MCP expects.
 *
 * A failure that the *tool* produced (an unknown run, an invalid edit) comes back
 * as `isError: true` with a message, not as a protocol error: the model is supposed
 * to read it and try something else. A malformed *request* is a protocol error,
 * because no amount of model reasoning fixes a missing field.
 */
function toolText(text: string, isError = false, meta?: JsonObject): unknown {
  return {
    content: [{ type: 'text', text }],
    isError,
    ...(meta === undefined ? {} : { _meta: meta }),
  };
}

export type McpHandler = (request: unknown) => Promise<JsonRpcResponse | undefined>;

export function createMcpHandler(options: McpOptions): McpHandler {
  const name = options.serverName ?? 'microglia';
  const version = options.version ?? '0.1.0';

  async function callTool(params: Record<string, unknown>, id: JsonRpcId): Promise<JsonRpcResponse> {
    const outcome = await invokeMcpTool(options.microglia, params);
    if (outcome.kind === 'invalid') {
      return failure(id, RPC_INVALID_PARAMS, outcome.message, outcome.data);
    }
    return success(id, toolText(outcome.text, outcome.isError, outcome.meta));
  }

  return async (request: unknown) => {
    // A batch is legal JSON-RPC and not part of MCP's tool flow; refusing it is
    // clearer than answering half of one.
    if (Array.isArray(request)) {
      return failure(null, RPC_INVALID_REQUEST, 'Batch requests are not supported');
    }
    const body = asRecord(request);
    if (body === undefined) return failure(null, RPC_INVALID_REQUEST, 'A request must be an object');
    if (body['jsonrpc'] !== '2.0') return failure(null, RPC_INVALID_REQUEST, '`jsonrpc` must be "2.0"');

    const method = body['method'];
    if (typeof method !== 'string') return failure(null, RPC_INVALID_REQUEST, '`method` must be a string');
    const hasId = Object.prototype.hasOwnProperty.call(body, 'id');
    const rawId = body['id'];
    const id: JsonRpcId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null;
    const rawParams = body['params'];
    const params = rawParams === undefined ? {} : asRecord(rawParams);
    if (params === undefined) return failure(id, RPC_INVALID_PARAMS, '`params` must be an object');

    if (method === 'initialize') {
      const requested = params['protocolVersion'];
      const negotiated =
        typeof requested === 'string' && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
          ? requested
          : MCP_LATEST_PROTOCOL;
      return success(id, {
        protocolVersion: negotiated,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name, version },
      });
    }

    // Notifications carry no id and take no response — `initialized` is the one a
    // client always sends, and answering it breaks strict clients.
    if (!hasId) return undefined;

    if (method === 'ping') return success(id, {});
    if (method === 'tools/list') return success(id, { tools: MCP_TOOLS });
    if (method === 'tools/call') return callTool(params, id);
    return failure(id, RPC_METHOD_NOT_FOUND, `Unknown method '${method}'`);
  };
}

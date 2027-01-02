/**
 * `@agentix-e/microglia-server` — the server half of the library.
 *
 * The stateless app is the entry everything else is built on: `createMicrogliaApp({ storage, scope })`
 * opens the scope per request, serves, and releases, so two replicas, a restart and a second store are
 * the same thing to it. `createServer` wraps it with the default SQLite file and the control plane;
 * `createLeasedApp` is the Hono router it mounts; `createApp` remains the in-process facade form.
 */
export {
  createApp,
  createLeasedApp,
  memoryIdempotency,
  statusFor,
  type AppOptions,
  type FacadeLease,
  type FeedbackReceipt,
  type IdempotencyStore,
  type LeasedAppOptions,
  type MicrogliaHono,
} from './app.js';
export {
  MCP_LATEST_PROTOCOL,
  MCP_PROTOCOL_VERSIONS,
  MCP_TOOLS,
  RPC_INVALID_PARAMS,
  RPC_INVALID_REQUEST,
  RPC_METHOD_NOT_FOUND,
  RPC_PARSE_ERROR,
  createMcpHandler,
  type JsonRpcResponse,
  type McpHandler,
  type McpOptions,
  type McpTool,
} from './mcp.js';
export {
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
  type ModernBody,
  type ModernHeaders,
  type ModernMcpHandler,
  type ModernReply,
  type ModernRequest,
} from './mcp-modern.js';
export { createServer, listen, type Server, type ServerOptions } from './server.js';
export { toNodeHandler, type FetchApp, type NodeHandler } from './node-adapter.js';
export {
  DEFAULT_APP_SCOPE,
  createMicrogliaApp,
  type IdSource,
  type MicrogliaApp,
  type MicrogliaAppOptions,
} from './stateless.js';
export {
  DEFAULT_TITLE,
  decodeAgUiSse,
  encodeAgUiSse,
  factsOf,
  toAgUiStream,
  type StreamOptions,
} from './agui.js';
export { verifyParity, type ParityMismatch, type ParityReport, type ParityScript, type VerifyOptions } from './parity.js';
export {
  SURFACE_ADAPTERS,
  SURFACE_ROUTES,
  createControlRouter,
  describeSurface,
  forward,
  type ControlRouterOptions,
  type SurfaceAdapter,
  type SurfaceDescription,
  type SurfaceRoute,
} from './surface.js';
export { deepseekProvider, deepseekFactory, DEEPSEEK_BASE, type DeepSeekOptions } from './providers/deepseek.js';
export { zhipuEmbeddings, zhipuFactory, ZHIPU_BASE, type ZhipuOptions } from './providers/zhipu.js';


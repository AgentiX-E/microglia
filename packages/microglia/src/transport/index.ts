/**
 * `@agentix-e/microglia/transport` — everything that leaves the process, as a contract.
 *
 * Two directions, one seam. Outbound to a host: signed webhook events, so a receiver
 * can prove the bytes it got are the bytes that were sent. Outbound to a model: the
 * provider contracts and their registry, so an embedding or a rewrite call is a
 * configuration rather than a code change.
 *
 * Both live behind one subpath because both are "the wire": a host that embeds the
 * library and never pushes and never calls a model pays for neither, and a host that
 * does both imports one name. The signer is pure JavaScript (`hmacSha256Hex`), so this
 * entry stays free of `node:` and can be bundled for an edge runtime.
 */
export {
  knowledgeEvents,
  snapshotOf,
  taskCompleted,
  type DeliveryEvent,
  type DeliveryItem,
  type DeliveryType,
  type DraftEvent,
  type KnowledgeSnapshot,
} from './events.js';
export {
  SIGNATURE_HEADER,
  WebhookDispatcher,
  eventId,
  type DeliveryAttempt,
  type DeliveryResult,
  type DeliveryTarget,
  type DispatcherOptions,
  type FetchLike,
  type HttpResponseLike,
} from './dispatcher.js';
export { hmacSha256Hex, sha256Hex } from './sha256.js';
export type {
  EmbeddingProvider,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  ProviderConfig,
  ProviderFactory,
  ProviderKind,
  Resolved,
} from './types.js';
export { listProviders, registerProvider, resolveProvider } from './registry.js';
export {
  RateLimiter,
  isRetryableStatus,
  retryAfterMs,
  retryDelayMs,
  type RateLimiterOptions,
} from './rate-limit.js';

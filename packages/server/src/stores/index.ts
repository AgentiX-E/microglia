/**
 * `@agentix-e/microglia-server/stores` — storage adapters that stay outside the SDK.
 *
 * The SDK defines the port (`MemoryPort`, `Journal`) and ships a pure-JavaScript
 * implementation. Anything that needs a driver, a socket, or a schema owned by
 * another system is an adapter, and adapters live here so that installing the SDK
 * never installs a database.
 */
export {
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  CortexProjection,
  tagsOf,
  toCortexFact,
  toCortexMemory,
  type CortexFact,
  type CortexMemoryValue,
  type CortexStorage,
} from './cortex.js';

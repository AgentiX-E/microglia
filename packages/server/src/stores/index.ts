/**
 * `@agentix-e/microglia-server/stores` — every adapter the SDK deliberately does not ship.
 *
 * The SDK defines the port (`ControlPlaneStore`) and ships two adapters that need nothing: `MemoryStore`
 * and `JsonlStore`, whose only dependency is a two-method `LineSink`. Anything that touches a driver, a
 * socket, a file or another system's schema is an adapter, and adapters live here so that installing the
 * SDK never installs a database.
 *
 *   import { openSqliteStore, sqliteStore } from '@agentix-e/microglia-server/stores';
 *   import { cortexStore, fsSink, remoteStore } from '@agentix-e/microglia-server/stores';
 *
 * Six adapters, one contract, one conformance suite:
 *
 * | adapter | engine | how it is verified |
 * |---|---|---|
 * | `MemoryStore` (SDK) | none | the suite |
 * | `JsonlStore` (SDK) | a `LineSink` | the suite, over memory and over a real file |
 * | `sqliteStore` | `node:sqlite` | the suite, against the engine |
 * | `pgStore` | Postgres | the suite, its own statements executed on a real SQL engine |
 * | `remoteStore` | HTTP | the suite, over a real socket |
 * | `cortexStore` | a cortex `Storage` | the suite, over a real `Storage` implementation |
 *
 * `openSqliteStore` is the only factory that opens its own handle. Every other one takes something the
 * caller opened, because a library that closes a connection it did not open takes a host's database
 * down with it.
 */
export {
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  CortexProjection,
  CortexStore,
  cortexStore,
  tagsOf,
  toCortexFact,
  toCortexMemory,
  type CortexFact,
  type CortexMemoryValue,
  type CortexPutOptions,
  type CortexQueryPredicate,
  type CortexStorage,
  type CortexTransaction,
} from './cortex.js';
export { fsSink, type FsSinkOptions } from './fs.js';
export { pgStore, type PgClient, type PgQueryResult, type PgStoreOptions } from './pg.js';
export {
  handleStoreRpc,
  remoteStore,
  type RemoteRequest,
  type RemoteStoreOptions,
  type RemoteWrite,
  type RpcReply,
} from './remote.js';
export {
  POSTGRES,
  SQLITE,
  SqlStore,
  type SqlDialect,
  type SqlDriver,
  type SqlRow,
  type SqlStoreOptions,
  type SqlValue,
} from './sql.js';
export {
  openSqliteStore,
  sqliteStore,
  type SqliteDatabase,
  type SqliteStatement,
  type SqliteStoreOptions,
} from './sqlite.js';

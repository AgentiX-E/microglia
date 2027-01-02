/**
 * `@agentix-e/microglia-server/storage` — one storage contract, its guards, its conformance suite
 * and the in-memory reference adapter.
 *
 *   import { memoryStorage, checkStorageContract } from '@agentix-e/microglia-server/storage';
 *
 * A host that wants a different backend implements `StorageAdapter` from this entry and hands it to
 * the server; the domain stores never see the driver. The descriptor's JSON Schema ships as a value
 * (`STORAGE_CONTRACT_SCHEMA`) so an adapter written in another language can be checked against the
 * same shape the hand-written guards check here. `memoryStorage` is the reference adapter the
 * conformance suite runs on, and `sqliteStorage` is the single-node default: `node:sqlite` when the
 * runtime has it, an optional `better-sqlite3` peer otherwise, and `StorageUnavailable` when neither.
 * `storageJournal` builds the core journal contract on top of any adapter's `kv` log rows.
 */
export {
  DEFAULT_SCAN_LIMIT,
  StorageConflict,
  StorageError,
  StorageUnavailable,
  type LogAppendOptions,
  type LogAppendResult,
  type LogEntry,
  type LogReadFrom,
  type LogRecord,
  type StorageAdapter,
  type StorageCapabilities,
  type StorageDeleteOptions,
  type StorageDescriptor,
  type StorageErrorCode,
  type StoragePutOptions,
  type StorageRow,
  type StorageScanPage,
  type StorageScanResult,
  type StorageScope,
  type StorageSession,
} from './contract.js';
export {
  checkStorageAdapter,
  checkStorageDescriptor,
  checkStorageScope,
  checkStorageSession,
  describeStorage,
  type StorageViolation,
} from './guard.js';
export { STORAGE_CONTRACT_SCHEMA } from './schema.js';
export {
  checkStorageContract,
  type StorageCheckResult,
  type StorageConformanceReport,
} from './conformance.js';
export { memoryStorage, type MemoryStorageOptions } from './memory.js';
export { STORAGE_JOURNAL_PREFIXES, storageJournal } from './journal.js';
export {
  SQLITE_SCHEMA_VERSION,
  sqliteStorage,
  type SqliteDriverLoaders,
  type SqliteDriverName,
  type SqliteHandle,
  type SqliteStorageOptions,
  type SqliteValue,
} from './sqlite.js';

/**
 * `@agentix-e/microglia-memory` — embedded storage and retrieval.
 *
 * The default is a directory of JSONL files plus an in-process index. No native
 * dependency, no service, and no migration: a host can inspect the store with
 * `tail`. Larger deployments swap the journal, not the API.
 *
 * This entry is portable on purpose: it re-exports the `Journal` *interface* and the in-process
 * index, never the filesystem implementation. The JSONL journal lives on `./node` so that a browser
 * bundle, an edge worker, or any bundler that rejects `node:` builtins can import the barrel.
 */
export type {
  EventFilter,
  KnowledgeFilter,
  MemoryPort,
  MemoryStats,
  SearchHit,
} from './port.js';

export type { Journal, JournalSnapshot } from './memory-journal.js';
export { MemoryJournal } from './memory-journal.js';

/**
 * Cortex's storage contract and the journal that makes cortex a memory layer.
 *
 * Exported from the portable entry rather than from `./node` because neither file imports anything: a
 * `Storage` is an object the host hands over, and a browser host with a cortex store uses the same journal.
 */
export {
  CORTEX_ADMIT_THRESHOLD,
  CORTEX_FACT_TABLE,
  CORTEX_MEMORY_TABLE,
  tagsOf,
  toCortexFact,
  toCortexMemory,
  type CortexFact,
  type CortexMemoryValue,
  type CortexPutOptions,
  type CortexQueryPredicate,
  type CortexStorage,
  type CortexTransaction,
} from './cortex-contract.js';
export { CORTEX_JOURNAL_TABLES, CortexJournal, type CortexJournalOptions } from './cortex-journal.js';

export { LexicalIndex } from './lexical-index.js';
export {
  EmbeddedMemory,
  rehydrateKnowledge,
  type EmbeddedMemorySemantic,
  type MemoryEmbedder,
} from './store.js';

export {
  ASK_SOURCES,
  SERVING_DEFAULTS,
  SERVING_PLACEMENTS,
  SETTLEMENT_GRADES,
  type AskSource,
  type ServingDefaults,
  type ServingPlacement,
  type SettlementGrade,
} from './serving.js';
export { MIN_EVIDENCE, assessRead, assessWrite, tally } from './admission.js';
export {
  PREMISE_RESCUE_EVIDENCE_LIMITS,
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  parsePremiseRescueLabel,
  premiseAttributionFlag,
  premiseRescueNamedSpeakers,
  premiseRescueOutcome,
  premiseRescueReleasesAbstention,
  selectPremiseCheckEvidence,
  selectPremiseRescueEvidence,
  type PremiseRescueEvidenceLimits,
  type PremiseRescueEvidenceTurn,
  type PremiseRescueLabel,
  type PremiseRescueOutcome,
} from './premise-rescue.js';
export {
  formatValidityField,
  isoUtcMinute,
  validityFieldsFor,
  type ValidityAnnotatedEntry,
  type ValidityEntry,
  type ValidityField,
} from './validity-interval.js';
export type { Admission, MemoryCandidate, MemoryKind, Observation, RefusalReason } from './admission.js';

export {
  POLARITY_HEAD_LINES,
  QUESTION_PAST_MARKERS,
  contentWords,
  lineTimestamp,
  parsePolarityPackLines,
  polarityAppendPack,
  polarityFrame,
  polarityReadPack,
  polarityTailFrame,
  questionPolarity,
  type PolarityPackLine,
  type QuestionPolarity,
} from './polarity-read.js';

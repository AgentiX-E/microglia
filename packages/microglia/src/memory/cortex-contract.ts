/**
 * Cortex's storage and memory contracts, in one place.
 *
 * `@agentix-e/cortex-*` is not on npm yet, so microglia cannot `import type` from it. Every adapter that
 * talks to a cortex store therefore carries a **structural** copy of the shapes it writes, and R306 moved
 * that copy here — into the portable memory entry — because the third consumer made the old arrangement
 * dangerous. Before this module there were two readers of one foreign contract (`server/stores/cortex.ts`
 * for the control plane and the projection), and the second one to be written would have copied the first
 * one's types by hand. Two copies of a contract that is checked by nothing but the compiler is how the
 * `reads` field went missing for a week: cortex began emitting it, one copy gained it, and the lane that
 * compares against the real build is what noticed.
 *
 * So: one copy, three consumers, and `scripts/cortex-conformance.mjs` compares it field by field against
 * the real cortex build in the `cortex` workflow. When cortex publishes, this file becomes a set of
 * `import type` lines and nothing else changes.
 *
 * ## What each table holds
 *
 * | table | key | value | written by |
 * |---|---|---|---|
 * | `memories` | the knowledge id | cortex's `MemoryValue` | the projection, and `CortexJournal` |
 * | `facts` | `<id>:fact` | cortex's `Fact` | the projection |
 *
 * `memories` is the row cortex acts on: its value gate reads `value`, its scheduler reads `stability` and
 * `reads`, and its contradiction pass reads the tags. A knowledge item with no row there is invisible to
 * cortex, which is exactly what "cortex is the memory layer" has to mean.
 */
import type { KnowledgeItem } from '../protocol/index.js';

/**
 * Structural copy of cortex's `MemoryValue`.
 *
 * Re-declared rather than imported because the package is not on npm; checked against the documented
 * shape by the conformance lane at the call site rather than behind a version range that cannot resolve.
 */
export type CortexMemoryValue = {
  id: string;
  content: string;
  value: number;
  confidence: number;
  source: string;
  sourceTrust: number;
  type: 'episodic' | 'semantic' | 'procedural';
  tags: string[];
  createdAt: number;
  lastAccessedAt: number;
  stability: number;
  difficulty: number;
  /**
   * How many times this memory has been read back, which is cortex's retention tie-break.
   *
   * Added after the `cortex` lane caught its absence: cortex's `createMemory` began emitting it, the
   * structural copy did not, and the conformance comparison refused the projection on a key set that
   * differed by one field. The local suite could not have seen it — the copy is written against a package
   * that is not on npm — which is what the lane is for.
   */
  reads: number;
};

export type CortexFact = {
  id: string;
  subject: string;
  predicate: string;
  object: string;
  validFrom: number;
  validUntil: number;
  systemFrom: number;
  systemUntil: number;
  source: string;
  sourceTrust: number;
  confidence: number;
};

/** Per-row options, as `cortex-core` declares them. `ttlMs` is carried but not used by these adapters. */
export type CortexPutOptions = {
  readonly ttlMs?: number;
  readonly tags?: string[];
};

/** What a listing may be narrowed by. */
export type CortexQueryPredicate = {
  readonly tags?: string[];
  readonly keyPrefix?: string;
  readonly limit?: number;
  readonly offset?: number;
};

/** The three writes a cortex transaction offers. */
export interface CortexTransaction {
  put(table: string, key: string, value: unknown, opts?: CortexPutOptions): Promise<void>;
  get<T>(table: string, key: string): Promise<T | undefined>;
  del(table: string, key: string): Promise<void>;
}

/**
 * The subset of `cortex-core`'s `Storage` microglia's adapters need.
 *
 * Widened in R304 to the whole interface — `transaction`, `close`, and a predicate with `keyPrefix` and
 * `offset` — because the control-plane adapter needs all three. Before that, this copy was the shape one
 * projection happened to use, which is a dangerous thing to publish as "cortex's contract": a host would
 * implement it, the compiler would agree, and the first call to `transaction` would fail at runtime.
 */
export interface CortexStorage {
  put(table: string, key: string, value: unknown, opts?: CortexPutOptions): Promise<void>;
  get<T>(table: string, key: string): Promise<T | undefined>;
  del(table: string, key: string): Promise<void>;
  query<T>(table: string, predicate?: CortexQueryPredicate): Promise<T[]>;
  transaction<T>(fn: (tx: CortexTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Cortex's cognitive-layer table. One row per knowledge item. */
export const CORTEX_MEMORY_TABLE = 'memories';

/** Cortex's propositional table. One row per projected item, holding the statement split into a triple. */
export const CORTEX_FACT_TABLE = 'facts';

/**
 * The value below which cortex's own gate would not admit a memory.
 *
 * Stated here rather than taken from cortex because the constant is a property of cortex's *policy*, and
 * the adapter that reads rows has to be able to recognise "this host has not admitted it" without an
 * import. The conformance lane reads it off the real build when cortex publishes a knob for it.
 */
export const CORTEX_ADMIT_THRESHOLD = 0.5;

/**
 * Map a knowledge item into cortex's `MemoryValue`.
 *
 * Field choices that matter:
 *  - `value` is the fused confidence, which is what cortex's write gate reads.
 *  - `sourceTrust` is preserved from the item, so quarantine decisions survive the projection.
 *  - `tags` carry namespace and scope, because cortex's `QueryPredicate` filters on exact tags and has no
 *    notion of our scope object.
 *  - `type` is `semantic` for constraints and `episodic` for exemplars: a rule is knowledge, a worked
 *    example is an experience.
 */
export function toCortexMemory(item: KnowledgeItem, source = 'microglia'): CortexMemoryValue {
  return {
    id: item.id,
    content: item.statement,
    value: item.confidence,
    confidence: item.confidence,
    source,
    sourceTrust: item.trust,
    type: item.kind === 'exemplar' ? 'episodic' : 'semantic',
    tags: tagsOf(item),
    createdAt: item.createdAt,
    lastAccessedAt: item.updatedAt,
    // Cortex's FSRS defaults: one day of stability, mid difficulty. An expired rule is projected at the
    // floor so a consumer that schedules review does not treat it as durable.
    stability: item.validUntil === Infinity ? 1 : 0.5,
    difficulty: 5,
    // Cortex's `reads` is "how many windows have quoted this entry", the observed count its retention rank
    // tie-breaks on. `item.applied` is the same event counted on this side — "runs in which this item was
    // retrieved and injected" — so the projection carries the count rather than resetting it to the
    // factory's zero: a consumer that schedules review would otherwise treat a rule used a hundred times
    // as unread.
    reads: item.applied,
  };
}

export function toCortexFact(item: KnowledgeItem): CortexFact {
  const [subject, predicate] = splitStatement(item.statement);
  return {
    id: `${item.id}:fact`,
    subject,
    predicate,
    object: item.payload === undefined ? item.statement : JSON.stringify(item.payload),
    validFrom: item.validFrom,
    validUntil: item.validUntil,
    systemFrom: item.systemFrom,
    systemUntil: item.systemUntil,
    source: `microglia:${item.kind}`,
    sourceTrust: item.trust,
    confidence: item.confidence,
  };
}

export function tagsOf(item: KnowledgeItem): string[] {
  const scope = item.scope;
  const tags = [
    `ns:${item.namespace}`,
    `task:${scope.task}`,
    `kind:${item.kind}`,
    `status:${item.status}`,
  ];
  if (scope.domain) tags.push(`domain:${scope.domain}`);
  if (scope.schemaDigest) tags.push(`schema:${scope.schemaDigest}`);
  if (scope.intent) tags.push(`intent:${scope.intent}`);
  if (scope.field) tags.push(`field:${scope.field}`);
  if (scope.reasonCode) tags.push(`reason:${scope.reasonCode}`);
  return tags;
}

function splitStatement(statement: string): [string, string] {
  const dot = statement.indexOf('.');
  const head = dot === -1 ? statement : statement.slice(0, dot);
  const space = head.indexOf(' ');
  if (space === -1) return [head, 'states'];
  return [head.slice(0, space), head.slice(space + 1)];
}

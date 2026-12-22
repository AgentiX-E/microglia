/**
 * Cortex memory arm for the long-conversation lanes: turn-level ingestion, lexical retrieval, one pack.
 *
 * ## What this arm is for
 *
 * P0b measured the two memory lanes on an empty pack: it proved the ceiling, the parser, the scorer and
 * the replay, and said in the record that it was not a statement about memory. This module is the other
 * arm. It turns a lane transcript into memory in cortex's own store and asks that store for the notes a
 * question should be answered from, so the dispatch can compare the two arms on the same fixture, the
 * same model and the same ceiling.
 *
 * ## Why the ingestion and the retrieval are this simple
 *
 * The arm has to be **replayable without the store**: a record carries the rendered pack and the prompt
 * hash per item, so anyone can recompute the prompt from the fixture bytes. That rules out anything the
 * store cannot reproduce from the transcript alone. The two choices that follow are deliberate:
 *
 * - **Extraction is verbatim, one item per turn.** No model writes the memory, so the arm adds zero
 *   calls beyond the answer and the judge, and the same transcript always produces the same store. The
 *   turn's session id and timestamp travel with the text, because the temporal and knowledge-update
 *   questions in LongMemEval are answered from exactly those headers.
 * - **Retrieval is lexical top-k under a character budget.** The store is `EmbeddedMemory` over a
 *   `CortexJournal`, so ranking is the product's own BM25 and cortex's admission gate decides which
 *   rows are visible. A pack that does not fit the budget stops growing rather than truncating a line
 *   in the middle: half a statement is a note nobody wrote.
 *
 * A model-extracted summary arm is a separate treatment and would be a new arm, not a change to this
 * one: mixing the two under one name is how a comparison stops being one.
 *
 * ## What "cortex is the memory layer" means here
 *
 * The storage is a cortex `Storage`. Offline tests use `InMemoryCortexStorage`; the workflow passes
 * `CORTEX_STORAGE_DIST` pointing at cortex's own `SqliteStorage`, so both the `memories` rows and the
 * admission gate are cortex's, and `scripts/cortex-conformance.mjs` keeps the structural contract
 * honest against the real build.
 */
import { pathToFileURL } from 'node:url';
import { createKnowledgeItem, defaultPolicy, type KnowledgeItem } from '../protocol/index.js';
import {
  CortexJournal,
  EmbeddedMemory,
  type CortexStorage,
  type MemoryPort,
  type SearchHit,
} from '../memory/index.js';
import type { LocomoTask, LongMemEvalTask, MemoryLanePack } from './memory-lane-adapters.js';

/** The arm name written into every record this arm produces. */
export const CORTEX_MEMORY_ARM = 'cortex-memory';
/** The scope task every lane memory is filed under; the namespace is the task id. */
export const CORTEX_LANE_TASK = 'memory.lane';
/** Retrieval depth asked of the store before the character budget is applied. */
export const CORTEX_PACK_LIMIT = 8;
/** Characters of rendered notes one prompt may carry. */
export const CORTEX_PACK_MAX_CHARS = 4000;
/** The fixed clock ingestion runs against, so two runs produce the same confidence values. */
export const CORTEX_LANE_NOW = 1_700_000_000_000;
/** Source trust of a transcript turn: the host read it, nobody paraphrased it. */
export const CORTEX_TURN_TRUST = 0.95;
/** Evidence weight of one turn, which has to clear the policy's `minSupport`. */
export const CORTEX_TURN_WEIGHT = 0.9;

/** What the cortex arm adds to the record's limitations, in place of the empty-pack sentence. */
export const CORTEX_ARM_LIMITATIONS: readonly string[] = [
  'the cortex arm ingests one verbatim memory item per transcript turn (no model call) and retrieves a lexical top-k pack under a character budget; the rendered pack is stored per item so the prompt hash replays without the store',
  'cortex\'s admission gate decides which rows are visible: an item whose value is under the gate is withheld at open, and the pack reflects the rows that survived',
  'the arm is a treatment, not a leaderboard cell: the fixture is a six-question and five-question excerpt, so a delta between arms is a mechanism reading at that size',
];

export type CortexLaneTask = LongMemEvalTask | LocomoTask;

/** The CLI spelling of the memory choice, resolved strictly so a typo cannot run the baseline arm. */
export type MemoryArmChoice = 'none' | 'cortex';

type CortexStorageModule = {
  readonly SqliteStorage?: new (options: { readonly filename?: string }) => CortexStorage;
};

function isLongMemEval(task: CortexLaneTask): task is LongMemEvalTask {
  return task.benchmark === 'longmemeval-s';
}

/** One line per statement: newlines inside a turn collapse so one memory stays one bullet. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The CLI memory choice: empty or `none` is the empty-pack baseline, `cortex` is this arm. */
export function memoryArmChoiceOf(value: string): MemoryArmChoice {
  const raw = value.trim();
  if (raw === '' || raw === 'none') return 'none';
  if (raw === 'cortex') return 'cortex';
  throw new RangeError(`memory layer must be none or cortex, not '${value}'`);
}

/** What each turn of a lane task becomes as a memory statement, in lane order. */
export function laneTurnStatements(task: CortexLaneTask): readonly string[] {
  if (isLongMemEval(task)) {
    return task.history.map((message) =>
      oneLine(`[${message.at}] (${message.sessionId}) ${message.role}: ${message.content}`),
    );
  }
  const locomo = task as LocomoTask;
  return locomo.history.map((message) => {
    const caption = message.caption === undefined ? '' : ` [image: ${message.caption}]`;
    return oneLine(`[${message.diaId} @ ${message.at}] ${message.speaker}: ${message.content}${caption}`);
  });
}

/**
 * The knowledge items one task contributes: one host-asserted exemplar per turn.
 *
 * The tier is `host-asserted` because the host read the transcript rather than the user writing a
 * claim; the policy therefore admits one observation, which is the difference between a stored turn
 * and a user-text claim that needs corroboration. Ids carry the turn index so two roles of a turn can
 * never collide, and the namespace is the task id so one store can hold a whole lane without tasks
 * reading each other's memories.
 */
export function laneTurnItems(task: CortexLaneTask): readonly KnowledgeItem[] {
  return laneTurnStatements(task).map((statement, index) =>
    createKnowledgeItem(
      {
        namespace: task.id,
        kind: 'exemplar',
        scope: { task: CORTEX_LANE_TASK },
        statement,
        evidence: {
          feedbackId: `lane:${task.id}`,
          runId: `lane:${task.id}`,
          at: CORTEX_LANE_NOW,
          weight: CORTEX_TURN_WEIGHT,
        },
        trust: CORTEX_TURN_TRUST,
        dedupeKey: `${task.id}#${String(index)}`,
        tier: 'host-asserted',
      },
      defaultPolicy,
      CORTEX_LANE_NOW,
      `${task.id}#m${String(index).padStart(4, '0')}`,
    ),
  );
}

/** Write one task's turns into the memory. Returns how many items were written. */
export async function ingestLaneTask(memory: MemoryPort, task: CortexLaneTask): Promise<number> {
  const items = laneTurnItems(task);
  for (const item of items) await memory.putKnowledge(item);
  return items.length;
}

/**
 * Render the store's hits as a pack, stopping before a line that would exceed the budget.
 *
 * The stopping rule is `break`, not `continue`: hits arrive best first, and skipping an oversized hit
 * to reach a weaker one would make the pack depend on the length of memories that did not make it.
 */
export function renderPackHits(hits: readonly SearchHit[], maxChars: number = CORTEX_PACK_MAX_CHARS): MemoryLanePack {
  if (!Number.isInteger(maxChars) || maxChars < 0) {
    throw new RangeError('maxChars must be a non-negative integer');
  }
  let rendered = '';
  const ids: string[] = [];
  for (const hit of hits) {
    const line = `- ${oneLine(hit.item.statement)}`;
    const next = rendered === '' ? line : `${rendered}\n${line}`;
    if (next.length > maxChars) break;
    rendered = next;
    ids.push(hit.item.id);
  }
  return { rendered, ids };
}

export type CortexLanePackOptions = {
  readonly limit?: number;
  readonly maxChars?: number;
};

/** Ask the memory for the notes one question is answered from. */
export async function cortexLanePack(
  memory: MemoryPort,
  task: CortexLaneTask,
  options: CortexLanePackOptions = {},
): Promise<MemoryLanePack> {
  const hits = await memory.search({
    task: CORTEX_LANE_TASK,
    text: task.question,
    namespace: task.id,
    limit: options.limit ?? CORTEX_PACK_LIMIT,
  });
  return renderPackHits(hits, options.maxChars ?? CORTEX_PACK_MAX_CHARS);
}

/** The seam the dispatch drives: a named arm that answers the pack for each task, and can close. */
export type CortexLaneArm = {
  readonly name: typeof CORTEX_MEMORY_ARM;
  packFor(task: CortexLaneTask): Promise<MemoryLanePack>;
  close(): Promise<void>;
};

export type OpenCortexLaneArmOptions = {
  readonly storage: CortexStorage;
  readonly admit?: number;
};

/**
 * Open a cortex-backed arm over a storage.
 *
 * `admit` is forwarded only when given: the journal's default is cortex's own threshold, and passing
 * `undefined` explicitly would read as "configured" in a caller that logs its options.
 */
export async function openCortexLaneArm(options: OpenCortexLaneArmOptions): Promise<CortexLaneArm> {
  const journal = new CortexJournal({
    storage: options.storage,
    ...(options.admit === undefined ? {} : { admit: options.admit }),
  });
  const memory = await EmbeddedMemory.open(journal);
  return {
    name: CORTEX_MEMORY_ARM,
    packFor: async (task: CortexLaneTask): Promise<MemoryLanePack> => {
      await ingestLaneTask(memory, task);
      return cortexLanePack(memory, task);
    },
    close: () => memory.close(),
  };
}

/**
 * Open cortex's own SQLite storage from the build `CORTEX_STORAGE_DIST` names.
 *
 * The module is loaded at runtime rather than imported so the package keeps no build-time dependency
 * on a repository that is not on npm yet; `CORTEX_STORAGE_FILE` names the database file and an unset
 * value means cortex's `:memory:` default.
 */
export async function openCortexLaneStorage(
  env: Readonly<Record<string, string | undefined>>,
): Promise<CortexStorage> {
  const dist = (env['CORTEX_STORAGE_DIST'] ?? '').trim();
  if (dist === '') {
    throw new RangeError(
      'memory layer cortex requires CORTEX_STORAGE_DIST pointing at cortex-storage\'s sqlite module',
    );
  }
  const loaded = (await import(pathToFileURL(dist).href)) as CortexStorageModule;
  if (typeof loaded.SqliteStorage !== 'function') {
    throw new RangeError(`cortex build at ${dist} exports no SqliteStorage`);
  }
  const file = (env['CORTEX_STORAGE_FILE'] ?? '').trim();
  return new loaded.SqliteStorage(file === '' ? {} : { filename: file });
}

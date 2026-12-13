/**
 * The in-memory journal.
 *
 * It is a value, not a file: no `node:` import reaches this module, so the portable `./memory` entry
 * can export it for tests and ephemeral hosts without dragging a filesystem into a browser bundle.
 * The JSONL implementation that does touch disk lives in `./journal.ts` and is published on
 * `./memory/node`.
 */
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '../kernel/index.js';
export type JournalSnapshot = {
    readonly events: readonly FeedbackEvent[];
    readonly runs: readonly RunRecord[];
    readonly knowledge: readonly KnowledgeItem[];
};
export interface Journal {
    load(): Promise<JournalSnapshot>;
    appendEvent(event: FeedbackEvent): Promise<void>;
    appendRun(run: RunRecord): Promise<void>;
    writeKnowledge(item: KnowledgeItem): Promise<void>;
    /**
     * Replace the stored log with exactly this snapshot.
     *
     * Erasure is the one operation a delta cannot express: a deleted row has no
     * patch. Rewriting is therefore part of the journal contract rather than a
     * host concern, and `load()` must return the rewritten state afterwards.
     */
    rewrite(snapshot: JournalSnapshot): Promise<void>;
    /** Record that an erasure happened, never what it contained. */
    appendErasure(tombstone: ErasureTombstone): Promise<void>;
    close(): Promise<void>;
}
export declare class MemoryJournal implements Journal {
    private events;
    private runs;
    private knowledge;
    private readonly erasures;
    load(): Promise<JournalSnapshot>;
    appendEvent(event: FeedbackEvent): Promise<void>;
    appendRun(run: RunRecord): Promise<void>;
    writeKnowledge(item: KnowledgeItem): Promise<void>;
    rewrite(snapshot: JournalSnapshot): Promise<void>;
    appendErasure(tombstone: ErasureTombstone): Promise<void>;
    close(): Promise<void>;
}
//# sourceMappingURL=memory-journal.d.ts.map
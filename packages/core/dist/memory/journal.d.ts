import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '../kernel/index.js';
import type { Journal, JournalSnapshot } from './memory-journal.js';
export type { Journal, JournalSnapshot } from './memory-journal.js';
export { MemoryJournal } from './memory-journal.js';
export type JsonlJournalOptions = {
    /** Directory holding `events.jsonl`, `runs.jsonl`, `knowledge.jsonl`. */
    readonly dir: string;
    /** Rewrite the knowledge file on open to drop superseded snapshots. */
    readonly compactOnOpen?: boolean;
};
export declare class JsonlJournal implements Journal {
    private readonly dir;
    private readonly compactOnOpen;
    private queue;
    private opened;
    constructor(options: JsonlJournalOptions);
    load(): Promise<JournalSnapshot>;
    appendEvent(event: FeedbackEvent): Promise<void>;
    appendRun(run: RunRecord): Promise<void>;
    writeKnowledge(item: KnowledgeItem): Promise<void>;
    rewrite(snapshot: JournalSnapshot): Promise<void>;
    appendErasure(tombstone: ErasureTombstone): Promise<void>;
    close(): Promise<void>;
    private enqueue;
    private enqueueRewrite;
    private replace;
    private rewriteKnowledge;
}
export declare function journalPath(dir: string, file: 'events' | 'runs' | 'knowledge'): string;
/** Ensure a parent directory exists before a host writes alongside the journal. */
export declare function ensureParent(path: string): Promise<void>;
//# sourceMappingURL=journal.d.ts.map
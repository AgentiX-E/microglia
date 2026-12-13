import type { ErasureReport, ErasureSelector, FeedbackEvent, KnowledgeItem, Policy, RecallQuery, RunRecord } from '../kernel/index.js';
import type { Journal } from './memory-journal.js';
import type { EventFilter, KnowledgeFilter, MemoryPort, MemoryStats, SearchHit } from './port.js';
export declare class EmbeddedMemory implements MemoryPort {
    private readonly journal;
    private readonly events;
    private readonly runs;
    private readonly knowledge;
    private index;
    private closed;
    private constructor();
    static open(journal: Journal): Promise<EmbeddedMemory>;
    appendEvent(event: FeedbackEvent): Promise<void>;
    getEvent(id: string): Promise<FeedbackEvent | undefined>;
    listEvents(filter?: EventFilter): Promise<readonly FeedbackEvent[]>;
    putRun(run: RunRecord): Promise<void>;
    getRun(id: string): Promise<RunRecord | undefined>;
    putKnowledge(item: KnowledgeItem): Promise<void>;
    getKnowledge(id: string): Promise<KnowledgeItem | undefined>;
    listKnowledge(filter?: KnowledgeFilter): Promise<readonly KnowledgeItem[]>;
    /**
     * Rank = 0.65 * normalised BM25 + 0.35 * confidence + a small specificity
     * bonus. The weights are stated rather than learned because a host must be
     * able to explain why a rule reached the prompt.
     */
    search(query: RecallQuery): Promise<readonly SearchHit[]>;
    /**
     * Erase by selector, then re-derive every claim that cited the erased events.
     *
     * Three things happen, in this order, and the order is the design: the events
     * and runs go, the claims that cited them are rebuilt from the evidence that
     * survives (losing their tier if the promotion rested on an erased outcome),
     * and a tombstone records that a selector was applied. The tombstone never
     * carries a statement or a payload — a record of the erased data would defeat
     * the erasure it documents.
     */
    forget(selector: ErasureSelector, policy: Policy, at: number): Promise<ErasureReport>;
    stats(): Promise<MemoryStats>;
    close(): Promise<void>;
    private indexKnowledge;
    private assertOpen;
    private assertNamespace;
}
/**
 * JSON has no `Infinity`: a persisted `validUntil` comes back as `null`.
 *
 * Without this mapping, `validityDecay` subtracts `null` and produces `NaN`,
 * which propagates into `confidence` and silently makes every reloaded rule
 * inactive. The round-trip is therefore part of the contract, and it is tested.
 */
export declare function rehydrateKnowledge(item: KnowledgeItem): KnowledgeItem;
//# sourceMappingURL=store.d.ts.map
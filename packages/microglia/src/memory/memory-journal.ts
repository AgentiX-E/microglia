/**
 * The in-memory journal.
 *
 * It is a value, not a file: no `node:` import reaches this module, so the portable `./memory` entry
 * can export it for tests and ephemeral hosts without dragging a filesystem into a browser bundle.
 * The JSONL implementation that does touch disk lives in `./journal.ts` and is published on
 * `./memory/node`.
 */
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '../protocol/index.js';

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

export class MemoryJournal implements Journal {
  private events: FeedbackEvent[] = [];
  private runs: RunRecord[] = [];
  private knowledge = new Map<string, KnowledgeItem>();
  private readonly erasures: ErasureTombstone[] = [];

  public load(): Promise<JournalSnapshot> {
    return Promise.resolve({
      events: [...this.events],
      runs: [...this.runs],
      knowledge: [...this.knowledge.values()],
    });
  }

  public appendEvent(event: FeedbackEvent): Promise<void> {
    this.events.push(event);
    return Promise.resolve();
  }

  public appendRun(run: RunRecord): Promise<void> {
    this.runs.push(run);
    return Promise.resolve();
  }

  public writeKnowledge(item: KnowledgeItem): Promise<void> {
    this.knowledge.set(item.id, item);
    return Promise.resolve();
  }

  public rewrite(snapshot: JournalSnapshot): Promise<void> {
    this.events = [...snapshot.events];
    this.runs = [...snapshot.runs];
    this.knowledge = new Map(snapshot.knowledge.map((item) => [item.id, item]));
    return Promise.resolve();
  }

  public appendErasure(tombstone: ErasureTombstone): Promise<void> {
    // Held in memory for the same reason the log is: a test can assert the
    // tombstone exists without a directory on disk.
    this.erasures.push(tombstone);
    return Promise.resolve();
  }

  public close(): Promise<void> {
    return Promise.resolve();
  }
}

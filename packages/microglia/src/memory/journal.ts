/**
 * Append-only journal — the filesystem implementation.
 *
 * `MemoryJournal` (in memory, portable) is defined in `./memory-journal.ts` and re-exported here so
 * that a single `./memory/node` import offers both. This module is the only one that touches disk;
 * `node:` imports here are why the entry is a separate subpath rather than part of `./memory`.
 *
 * Knowledge is written as full snapshots rather than deltas: a snapshot is
 * idempotent, survives a torn append better than a partial patch, and makes
 * `compact()` a filter rather than a replay engine.
 */
import { MicrogliaError } from '../protocol/index.js';
import type { ErasureTombstone, FeedbackEvent, KnowledgeItem, RunRecord } from '../protocol/index.js';
import type { Journal, JournalSnapshot } from './memory-journal.js';
import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export type { Journal, JournalSnapshot } from './memory-journal.js';

export { MemoryJournal } from './memory-journal.js';

export type JsonlJournalOptions = {
  /** Directory holding `events.jsonl`, `runs.jsonl`, `knowledge.jsonl`. */
  readonly dir: string;
  /** Rewrite the knowledge file on open to drop superseded snapshots. */
  readonly compactOnOpen?: boolean;
};

export class JsonlJournal implements Journal {
  private readonly dir: string;
  private readonly compactOnOpen: boolean;
  private queue: Promise<void> = Promise.resolve();
  private opened = false;

  public constructor(options: JsonlJournalOptions) {
    if (!options.dir) {
      throw new MicrogliaError('MG_E_CONFIG', 'JsonlJournal requires a directory');
    }
    this.dir = options.dir;
    this.compactOnOpen = options.compactOnOpen ?? false;
  }

  public async load(): Promise<JournalSnapshot> {
    await mkdir(this.dir, { recursive: true });
    this.opened = true;
    const events = await readLines<FeedbackEvent>(join(this.dir, 'events.jsonl'), 'events');
    const runs = await readLines<RunRecord>(join(this.dir, 'runs.jsonl'), 'runs');
    const knowledgeLines = await readLines<KnowledgeItem>(
      join(this.dir, 'knowledge.jsonl'),
      'knowledge',
    );
    const latest = new Map<string, KnowledgeItem>();
    for (const item of knowledgeLines) latest.set(item.id, item);
    if (this.compactOnOpen && knowledgeLines.length > latest.size) {
      await this.rewriteKnowledge([...latest.values()]);
    }
    return { events, runs, knowledge: [...latest.values()] };
  }

  public appendEvent(event: FeedbackEvent): Promise<void> {
    return this.enqueue('events.jsonl', event);
  }

  public appendRun(run: RunRecord): Promise<void> {
    return this.enqueue('runs.jsonl', run);
  }

  public writeKnowledge(item: KnowledgeItem): Promise<void> {
    return this.enqueue('knowledge.jsonl', item);
  }

  public rewrite(snapshot: JournalSnapshot): Promise<void> {
    return this.enqueueRewrite(snapshot);
  }

  public appendErasure(tombstone: ErasureTombstone): Promise<void> {
    return this.enqueue('erasures.jsonl', tombstone);
  }

  public async close(): Promise<void> {
    await this.queue;
    this.opened = false;
  }

  private enqueue(file: string, value: unknown): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (!this.opened) {
        throw new MicrogliaError('MG_E_NOT_OPEN', 'Journal is not open');
      }
      const handle = await open(join(this.dir, file), 'a');
      try {
        await handle.write(`${JSON.stringify(value)}\n`);
        // fsync per record: losing a feedback event on crash costs more than a
        // system call, and the volume is tens per minute, not thousands.
        await handle.sync();
      } finally {
        await handle.close();
      }
    });
    return this.queue;
  }

  private enqueueRewrite(snapshot: JournalSnapshot): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (!this.opened) {
        throw new MicrogliaError('MG_E_NOT_OPEN', 'Journal is not open');
      }
      await this.replace(journalPath(this.dir, 'events'), snapshot.events);
      await this.replace(journalPath(this.dir, 'runs'), snapshot.runs);
      await this.replace(journalPath(this.dir, 'knowledge'), snapshot.knowledge);
    });
    return this.queue;
  }

  private async replace(target: string, rows: readonly unknown[]): Promise<void> {
    const temp = `${target}.tmp`;
    // One file at a time, each renamed into place: a crash between the two
    // leaves a store that has erased the events but not the knowledge, which
    // the next `forget` re-derives from the same selector rather than losing data.
    await writeFile(temp, serialiseRows(rows), 'utf8');
    await rename(temp, target);
  }

  private async rewriteKnowledge(items: readonly KnowledgeItem[]): Promise<void> {
    const target = join(this.dir, 'knowledge.jsonl');
    const temp = `${target}.tmp`;
    // The same serialisation as `replace`, and the same reason: two writers of one file that
    // disagree about what an empty list looks like is how a file acquires a lone newline that every
    // reader has to tolerate and no test can see.
    await writeFile(temp, serialiseRows(items), 'utf8');
    await rename(temp, target);
  }
}

async function readLines<T>(path: string, label: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new MicrogliaError('MG_E_STORE_IO', `Cannot read ${label}`, {
      path,
      cause: String(error),
    });
  }
  const out: T[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || line.trim() === '') continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch (error) {
      // A corrupt line is reported with its number rather than skipped: silently
      // dropping feedback would make the flywheel quietly lossy.
      throw new MicrogliaError('MG_E_STORE_CORRUPT', `Invalid JSON in ${label}`, {
        path,
        line: i + 1,
        cause: String(error),
      });
    }
  }
  return out;
}

/** Exposed for hosts that keep their journal elsewhere and only need the path helper. */
/**
 * One JSON object per line, with a newline after every row and none for an empty list.
 *
 * The newline is written per row rather than joined between rows and appended once, because that
 * shape needs `rows.length === 0 ? '' : '\n'` — a branch whose empty side only fires when an erase
 * took the last row, which is a real store and a rare one. Appending per row is the same bytes for
 * every input, including none, and it is the same statement written without a conditional.
 */
function serialiseRows(rows: readonly unknown[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join('');
}

export function journalPath(dir: string, file: 'events' | 'runs' | 'knowledge'): string {
  return join(dir, `${file}.jsonl`);
}

/** Ensure a parent directory exists before a host writes alongside the journal. */
export async function ensureParent(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

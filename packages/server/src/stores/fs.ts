/**
 * The filesystem sink the SDK's JSONL adapter deliberately does not ship.
 *
 * `./store` has no `node:` import because the SDK is bundled for a browser, so its JSONL adapter takes
 * a two-method `LineSink` (`append`, `read`) and leaves persistence to whoever can promise it. This is
 * that promise for a process: one file, one line per record, one writer.
 *
 * ## Three behaviours
 *
 * 1. **The directory is created on the first append, not on construction.** A sink that made a
 *    directory when it was built would leave one behind for a store that was never written to, and the
 *    empty directory is indistinguishable from a journal that lost its contents.
 *
 * 2. **`read` answers an empty list for a file that does not exist.** That is the state of a store
 *    that has never been written, and it is not an error. Every other I/O failure is thrown, because a
 *    journal that silently reads as empty is a journal whose contents have been replaced by silence.
 *
 * 3. **A blank line is skipped.** A process killed mid-write can leave a trailing newline or a partial
 *    line; the newline is harmless and the partial line is not, so the blank is dropped and the
 *    partial is handed to the parser to refuse. Filtering it here would turn a truncated record into a
 *    missing one, and "the log is one event short" is the failure the sequence check exists to catch.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { LineSink } from '@agentix-e/microglia/store';

export type FsSinkOptions = {
  /** The journal file. Its parent directory is created on first append. */
  readonly file: string;
};

/** One file, one line per record, one writer. */
export function fsSink(options: FsSinkOptions): LineSink {
  const file = options.file;
  let prepared = false;

  return {
    async append(line: string): Promise<void> {
      if (!prepared) {
        await mkdir(dirname(file), { recursive: true });
        prepared = true;
      }
      await appendFile(file, `${line}\n`, 'utf8');
    },
    async read(): Promise<readonly string[]> {
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
      return text.split('\n').filter((line) => line.trim() !== '');
    },
  };
}

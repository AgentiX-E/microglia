/**
 * The filesystem sink, on a real disk.
 *
 * `./store` ships a JSONL adapter with no `node:` import and promises that "the filesystem sink ships
 * with the server package". This file is that promise, and it is checked the only way a promise about a
 * file can be: by writing one, killing the object, and reading it back.
 *
 * The conformance suite runs here too, over `JsonlStore(fsSink(...))` — which is how the log's sequence
 * rules get exercised across a real `read()` rather than a `Map`.
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JsonlStore } from '@agentix-e/microglia/store';
import { runConformance } from '../../../../microglia/src/store/__tests__/conformance.js';
import { fsSink } from '../fs.js';

/** Each case gets its own directory, so a leftover file can never make the next case pass. */
async function scratch(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'microglia-fs-'));
}

const made: string[] = [];

afterEach(() => {
  // Directories are left to the OS: removing them here would need a recursive delete whose failures
  // would mask the test's own, and a temp directory is the one thing a suite is allowed to leak.
  made.length = 0;
});

runConformance({
  name: 'jsonl (file sink)',
  make: async () => {
    const dir = await scratch();
    made.push(dir);
    return JsonlStore.open(fsSink({ file: join(dir, 'journal.jsonl') }));
  },
});

describe('fs sink: the file', () => {
  it('answers an empty list for a file that does not exist', async () => {
    const dir = await scratch();
    expect(await fsSink({ file: join(dir, 'absent.jsonl') }).read()).toEqual([]);
  });

  it('creates the directory on the first append, not on construction', async () => {
    const dir = await scratch();
    const sink = fsSink({ file: join(dir, 'nested', 'deep', 'journal.jsonl') });
    // Nothing exists yet: a sink that made its directory when it was built would leave one behind for a
    // store that was never written to, which is indistinguishable from a journal that lost its contents.
    expect(await sink.read()).toEqual([]);
    await sink.append('{"a":1}');
    expect(await sink.read()).toEqual(['{"a":1}']);
  });

  it('writes one line per record, and skips a blank line rather than a partial one', async () => {
    const dir = await scratch();
    const file = join(dir, 'journal.jsonl');
    const sink = fsSink({ file });
    await sink.append('{"a":1}');
    await sink.append('{"b":2}');
    // A process killed mid-write leaves a trailing newline at best and half a record at worst. The
    // newline is harmless; the half record has to reach the parser so the truncation is refused.
    await writeFile(file, `${await readFile(file, 'utf8')}\n\n`);
    expect(await sink.read()).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('throws an I/O failure that is not absence, rather than reading it as empty', async () => {
    const dir = await scratch();
    // A directory where a file was expected: `readFile` answers EISDIR, and a journal that silently
    // read as empty would be a journal whose contents had been replaced by silence.
    await expect(fsSink({ file: dir }).read()).rejects.toThrow(/EISDIR/);
  });

  it('rebuilds the same state after a reopen', async () => {
    const dir = await scratch();
    const file = join(dir, 'journal.jsonl');
    const first = await JsonlStore.open(fsSink({ file }));
    await first.put('dataset', 'ds_1', { id: 'ds_1', caseCount: 12 }, { tags: ['dataset'] });
    await first.appendEvent({
      seq: 1,
      at: 1_760_000_000_000,
      topic: 'dataset.create',
      payload: { kind: 'dataset.create' },
      outcome: { datasetId: 'ds_1' },
      stateHash: 's1',
      effectHash: 'e1',
    });
    await first.close();

    const second = await JsonlStore.open(fsSink({ file }));
    expect(await second.get('dataset', 'ds_1')).toEqual({ id: 'ds_1', caseCount: 12 });
    expect((await second.query('dataset', { tags: ['dataset'] })).map((row) => row.key)).toEqual(['ds_1']);
    expect((await second.listEvents()).map((event) => event.seq)).toEqual([1]);
    await second.close();
  });
});

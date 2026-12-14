/**
 * Replay: the same log, three stores, one hash — and a log that does not rebuild is refused.
 *
 * The equality test is the point of the store port. Three adapters that were written independently are
 * driven through the same thirteen commands; if their final `stateHash` and `effectHash` agree, the
 * commands are a function of the log rather than of the store, and a host may change databases without
 * changing its answers.
 *
 * The refusal tests are the other half: a log with a gap, an edited state hash, an unknown command, or a
 * topic that disagrees with its payload must all fail loudly. A rehydrate that shrugs is a rehydrate that
 * serves a state no command sequence ever produced.
 */
import { mkdtemp, readFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../../protocol/index.js';
import type { ControlPlaneStore, StoreEvent } from '../../store/port.js';
import { JsonlStore, type LineSink } from '../../store/jsonl.js';
import { MemoryStore } from '../../store/memory.js';
import { createControlPlane, type ControlPlane } from '../shell.js';
import { fold, rehydrate } from '../rehydrate.js';
import { parseEvent } from '../events.js';
import { script, seed } from './script.js';
import type { CommandInput } from '../commands.js';

const commands: readonly CommandInput[] = [...seed, ...script];

function memorySink(): LineSink & { readonly lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    append: (line: string) => {
      lines.push(line);
      return Promise.resolve();
    },
    read: () => Promise.resolve([...lines]),
  };
}

function fileSink(path: string): LineSink {
  return {
    append: async (line: string) => {
      await appendFile(path, `${line}\n`, 'utf8');
    },
    read: async () => {
      const text = await readFile(path, 'utf8').catch(() => '');
      return text.split('\n').filter((line) => line.length > 0);
    },
  };
}

async function drive(
  store: ControlPlaneStore,
  list: readonly CommandInput[] = commands,
): Promise<{ plane: ControlPlane; stateHash: string; effectHash: string }> {
  let clock = 1_760_000_000_000;
  const plane = createControlPlane({ store, clock: () => clock++ });
  let receipt = await plane.apply(list[0] as CommandInput);
  for (const command of list.slice(1)) receipt = await plane.apply(command);
  return { plane, stateHash: receipt.stateHash, effectHash: receipt.effectHash };
}

describe('one log, three stores, one answer', () => {
  it('produces the same state hash and the same effect hash through memory, a memory sink and a file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'microglia-store-'));
    const memory = await drive(new MemoryStore());
    const buffered = await drive(await JsonlStore.open(memorySink()));
    const file = await drive(await JsonlStore.open(fileSink(join(dir, 'log.jsonl'))));

    expect(buffered.stateHash).toBe(memory.stateHash);
    expect(file.stateHash).toBe(memory.stateHash);
    expect(buffered.effectHash).toBe(memory.effectHash);
    expect(file.effectHash).toBe(memory.effectHash);
    expect(file.plane.state()).toEqual(memory.plane.state());
  });

  it('replays a file back to the state that wrote it, after a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'microglia-restart-'));
    const path = join(dir, 'log.jsonl');
    const live = await drive(await JsonlStore.open(fileSink(path)));

    const reopened = await JsonlStore.open(fileSink(path));
    const replay = await rehydrate(reopened);
    expect(replay.events).toHaveLength(commands.length);
    expect(replay.state).toEqual(live.plane.state());
    expect(replay.state.seq).toBe(commands.length);
  });

  it('folds a log into the same state the plane reached, event by event', async () => {
    const store = new MemoryStore();
    const { plane } = await drive(store);
    const events = (await store.listEvents()).map(parseEvent);
    expect(fold(events)).toEqual(plane.state());
    // Folding a suffix onto a state gives the same answer as folding the whole log: the fold is a fold.
    expect(fold(events.slice(6), fold(events.slice(0, 6)))).toEqual(plane.state());
  });

  it('rehydrates through a plane and keeps applying from where the log stopped', async () => {
    const store = new MemoryStore();
    await drive(store);
    const plane = createControlPlane({ store, clock: () => 1_760_000_100_000 });
    const replay = await plane.rehydrate();
    expect(replay.state.seq).toBe(commands.length);
    const receipt = await plane.apply({
      kind: 'gate.evaluate',
      subject: 'cycle',
      id: 'cyc_1',
    });
    expect(receipt.result).toMatchObject({ verdict: 'REGRESSION', decision: 'withhold' });
    expect(plane.state().seq).toBe(commands.length + 1);
  });
});

describe('a log that does not rebuild', () => {
  const tampered = async (mutate: (events: StoreEvent[]) => StoreEvent[]): Promise<StoreEvent[]> => {
    const store = new MemoryStore();
    await drive(store);
    const events = (await store.listEvents()).map((event) => ({ ...event }));
    return mutate(events);
  };

  const rehydrateFrom = (events: readonly StoreEvent[]): void => {
    fold(events.map(parseEvent));
  };

  it('refuses a state hash that the command does not reproduce', async () => {
    const events = await tampered((list) => {
      const [first, ...rest] = list;
      return [{ ...(first as StoreEvent), stateHash: 'deadbeefdeadbeef' }, ...rest];
    });
    expect(() => rehydrateFrom(events)).toThrow(/replays to state/);
  });

  it('refuses an effect hash that the command does not reproduce', async () => {
    const events = await tampered((list) => {
      const [first, ...rest] = list;
      return [{ ...(first as StoreEvent), effectHash: 'deadbeefdeadbeef' }, ...rest];
    });
    expect(() => rehydrateFrom(events)).toThrow(/replays to effects/);
  });

  it('refuses a gap, which is a write that was lost', async () => {
    const events = await tampered((list) => [...list.slice(0, 3), ...list.slice(4)]);
    expect(() => rehydrateFrom(events)).toThrow(/cannot follow seq/);
  });

  it('refuses a topic this build does not implement', async () => {
    const events = await tampered((list) => {
      const [first, ...rest] = list;
      return [{ ...(first as StoreEvent), topic: 'dataset.delete' }, ...rest];
    });
    expect(() => rehydrateFrom(events)).toThrow(/unknown command/);
  });

  it('refuses a topic that disagrees with the payload it carries', async () => {
    const events = await tampered((list) => {
      const [first, ...rest] = list;
      return [{ ...(first as StoreEvent), payload: { kind: 'gate.evaluate', subject: 'cycle', id: 'x' } }, ...rest];
    });
    expect(() => rehydrateFrom(events)).toThrow(MicrogliaError);
  });

  it('refuses a payload that is not a command at all', () => {
    const event = {
      seq: 1,
      at: 0,
      topic: 'dataset.create',
      payload: 7,
      outcome: null,
      stateHash: 'a',
      effectHash: 'b',
    } as unknown as StoreEvent;
    expect(() => parseEvent(event)).toThrow(/not an object/);
  });
});

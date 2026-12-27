import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CORTEX_PACKS_SELECTOR,
  PACKS_NOW,
  PACKS_SCHEMA,
  PACKS_SCHEMA_RANKED,
  PacksError,
  buildCortexPacks,
  buildCortexRankedPacks,
  taskKindOf,
} from '../alfworld-cortex-packs.js';
import { repoRoot } from '../bin/lib.js';
import { createKnowledgeItem, defaultPolicy } from '../../protocol/index.js';
import { CortexJournal, EmbeddedMemory } from '../../memory/index.js';
import { InMemoryCortexStorage } from '../in-memory-cortex-storage.js';

const PUT_GAME = 'json_2.1.1/valid_unseen/pick_and_place_simple-Mug-None-Desk-1/trial_T1/game.tw-pddl';
const PUT_TWO_GAME = 'json_2.1.1/valid_unseen/pick_two_obj_and_place-Book-2/trial_T2/game.tw-pddl';
const COOL_GAME = 'json_2.1.1/valid_unseen/pick_cool_then_place_in_recep-Apple-1/trial_T3/game.tw-pddl';
const EXAMINE_GAME = 'json_2.1.1/valid_unseen/look_at_obj_in_light-Bowl-None-DeskLamp-1/trial_T4/game.tw-pddl';

function putBank(): string {
  return JSON.stringify({
    schema: 'microglia.alfworld-bank/1',
    render: 'transcript',
    entries: [
      { text: 'put the mug on the desk. open the drawer.', kinds: ['put'], votes: 1 },
      { text: 'cool the apple in the fridge. open the fridge.', kinds: ['cool'], votes: 1 },
      { text: 'put the book on the shelf. open the cabinet.', kinds: ['put'], votes: 1 },
    ],
  });
}

function smallOpenings(): string {
  const opening = (task: string): string =>
    `-= Welcome to TextWorld, ALFRED! =-\n\nYou are in the middle of a room.\n\nYour task is to: ${task}`;
  return JSON.stringify({
    schema: 'microglia.alfworld-openings/1',
    run: 1,
    split: 'eval_out_of_distribution',
    episodes: 3,
    games: [
      { gamefile: PUT_GAME, opening: opening('put the mug on the desk.') },
      { gamefile: COOL_GAME, opening: opening('cool the apple in the fridge.') },
      { gamefile: PUT_TWO_GAME, opening: opening('zzz qqq.') },
    ],
  });
}

function input(overrides: Partial<Parameters<typeof buildCortexPacks>[0]> = {}): Parameters<typeof buildCortexPacks>[0] {
  return {
    bankText: putBank(),
    openingsText: smallOpenings(),
    bankPath: 'banks/bank.json',
    openingsPath: 'openings.json',
    ...overrides,
  };
}

describe('taskKindOf', () => {
  it('reads the task kind out of the split directory above the game file', () => {
    expect(taskKindOf(PUT_GAME)).toBe('put');
    expect(taskKindOf(PUT_TWO_GAME)).toBe('puttwo');
    expect(taskKindOf(COOL_GAME)).toBe('cool');
    expect(taskKindOf(EXAMINE_GAME)).toBe('examine');
    expect(taskKindOf('x/pick_clean_then_place_in_recep-Cloth-1/trial/game.tw-pddl')).toBe('clean');
    expect(taskKindOf('x/pick_heat_then_place_in_recep-Potato-1/trial/game.tw-pddl')).toBe('heat');
  });

  it('refuses a game file whose path names none of the six kinds', () => {
    expect(() => taskKindOf('x/some_other_task-1/trial/game.tw-pddl')).toThrow(PacksError);
  });

  it('skips the file name in the same walk the driver uses', () => {
    // The half of `task_kind_of` that walks downward past `game.tw-pddl`: a path whose file is named after a
    // prefix would otherwise match on its own name.
    expect(taskKindOf('x/pick_cool_then_place_in_recep-Apple-1/game.tw-pddl')).toBe('cool');
  });
});

describe('buildCortexPacks', () => {
  it('picks the best-overlapping same-kind transcript from cortex\'s own store per game', async () => {
    const fixture = await buildCortexPacks(input());
    expect(fixture.schema).toBe(PACKS_SCHEMA);
    expect(fixture.selector).toBe(CORTEX_PACKS_SELECTOR);
    expect(fixture.registration).toBe('R432');
    expect(fixture.games.map((game) => game.gamefile)).toEqual([PUT_GAME, COOL_GAME, PUT_TWO_GAME]);
    const byGame = new Map(fixture.games.map((game) => [game.gamefile, game]));
    expect(byGame.get(PUT_GAME)).toMatchObject({ task_kind: 'put', entry: 0 });
    expect(byGame.get(COOL_GAME)).toMatchObject({ task_kind: 'cool', entry: 1 });
  });

  it('records a game whose opening shares no content word with its own kind as an empty pick', async () => {
    const fixture = await buildCortexPacks(input());
    const empty = fixture.games.find((game) => game.gamefile === PUT_TWO_GAME);
    expect(empty).toEqual({ gamefile: PUT_TWO_GAME, task_kind: 'puttwo', entry: null, score: null });
    expect(fixture.stats).toEqual({ games: 3, with_entry: 2, empty: 1, by_kind: { cool: 1, put: 1, puttwo: 1 } });
  });

  it('gates the pool to the game\'s own kind rather than reading the whole bank', async () => {
    // The `cool` entry shares `open` and `the` with the put opening; a retriever that ignored the namespace
    // could return it, and the fixture would then carry a frozen transcript for the wrong task family.
    const fixture = await buildCortexPacks(
      input({
        openingsText: JSON.stringify({
          schema: 'microglia.alfworld-openings/1',
          games: [{ gamefile: PUT_GAME, opening: 'You are in a room.\n\nYour task is to: open the fridge and cool the apple.' }],
        }),
      }),
    );
    const pick = fixture.games[0]!;
    expect(pick.task_kind).toBe('put');
    expect(pick.entry).toBe(0);
  });

  it('records the provenance of both inputs, by path and by content', async () => {
    const bankText = putBank();
    const openingsText = smallOpenings();
    const fixture = await buildCortexPacks(input({ bankText, openingsText, bankPath: 'a/b.json', openingsPath: 'c/d.json' }));
    expect(fixture.source.bank).toEqual({
      path: 'a/b.json',
      sha256: createHash('sha256').update(bankText, 'utf8').digest('hex'),
      entries: 3,
    });
    expect(fixture.source.openings).toEqual({
      path: 'c/d.json',
      sha256: createHash('sha256').update(openingsText, 'utf8').digest('hex'),
    });
    expect(fixture.source.split).toBe('eval_out_of_distribution');
    expect(fixture.source.games).toBe(3);
    expect(fixture.retrieval).toEqual({
      store: 'CortexJournal over InMemoryCortexStorage + EmbeddedMemory',
      mode: 'lexical-bm25',
      gate: 'task-kind namespace',
      limit: 1,
      stemming: false,
    });
  });

  it('rounds the score and rebuilds the same bytes twice', async () => {
    const first = await buildCortexPacks(input());
    const second = await buildCortexPacks(input());
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    for (const game of first.games) {
      if (game.score !== null) expect(Math.round(game.score * 10_000) / 10_000).toBe(game.score);
    }
  });

  it('keeps the entry indexes lined up with the bank when one entry is tagged with two kinds', async () => {
    const bank = JSON.parse(putBank());
    bank.entries[1].kinds = ['cool', 'put'];
    const fixture = await buildCortexPacks(input({ bankText: JSON.stringify(bank) }));
    // The put pool is entries 0, 1 and 2; the cool-tagged entry does not displace entry 0 for the mug game.
    expect(fixture.games.find((game) => game.gamefile === PUT_GAME)!.entry).toBe(0);
    expect(fixture.games.find((game) => game.gamefile === COOL_GAME)!.entry).toBe(1);
  });

  it('accepts an explicit selector token and refuses one that is not a label token', async () => {
    const fixture = await buildCortexPacks(input({ selector: 'cortex-bm25-r432' }));
    expect(fixture.selector).toBe('cortex-bm25-r432');
    await expect(buildCortexPacks(input({ selector: 'Cortex BM25' }))).rejects.toThrow(PacksError);
    await expect(buildCortexPacks(input({ selector: '' }))).rejects.toThrow(PacksError);
  });

  it('refuses a bank or openings file that is not JSON', async () => {
    await expect(buildCortexPacks(input({ bankText: 'not json' }))).rejects.toThrow(PacksError);
    await expect(buildCortexPacks(input({ openingsText: 'not json' }))).rejects.toThrow(PacksError);
  });

  it('refuses a bank that is the wrong schema, empty, or carries an entry without text or kind', async () => {
    const mutate = async (change: (bank: { schema: string; entries: unknown[] }) => void): Promise<void> => {
      const bank = JSON.parse(putBank()) as { schema: string; entries: unknown[] };
      change(bank);
      await expect(buildCortexPacks(input({ bankText: JSON.stringify(bank) }))).rejects.toThrow(PacksError);
    };
    await mutate((bank) => {
      bank.schema = 'microglia.alfworld-bank/0';
    });
    await mutate((bank) => {
      bank.entries = [];
    });
    await mutate((bank) => {
      bank.entries[0] = 7;
    });
    await mutate((bank) => {
      bank.entries[0] = { text: '', kinds: ['put'] };
    });
    await mutate((bank) => {
      bank.entries[0] = { text: 'x' };
    });
    await mutate((bank) => {
      bank.entries[0] = { text: 'x', kinds: [] };
    });
    await mutate((bank) => {
      bank.entries[0] = { text: 'x', kinds: ['swim'] };
    });
    await mutate((bank) => {
      bank.entries[0] = { text: 'x', kinds: 'put' };
    });
  });

  it('refuses openings that are the wrong schema, empty, duplicated, or name a game with no kind', async () => {
    const opts = { opening: 'You are in a room.\n\nYour task is to: put the mug on the desk.' };
    const mutate = async (change: (payload: { schema: string; games: unknown[] }) => void): Promise<void> => {
      const payload = JSON.parse(smallOpenings()) as { schema: string; games: unknown[] };
      change(payload);
      await expect(buildCortexPacks(input({ openingsText: JSON.stringify(payload) }))).rejects.toThrow(PacksError);
    };
    await mutate((payload) => {
      payload.schema = 'microglia.alfworld-openings/0';
    });
    await mutate((payload) => {
      payload.games = [];
    });
    await mutate((payload) => {
      payload.games[1] = { gamefile: PUT_GAME, ...opts };
    });
    await mutate((payload) => {
      payload.games[0] = { gamefile: PUT_GAME, opening: '' };
    });
    await mutate((payload) => {
      payload.games[0] = { gamefile: 'x/no_kind_here/trial/game.tw-pddl', ...opts };
    });
    await mutate((payload) => {
      payload.games[0] = { gamefile: PUT_GAME, opening: 'You are in a room.' };
    });
    await mutate((payload) => {
      payload.games[0] = { opening: opts.opening };
    });
  });

  it('reads the committed bank and openings into the same fixture the repository holds', async () => {
    const bankPath = 'eval/drivers/alfworld/banks/bank-experience-51799345180.json';
    const openingsPath = 'eval/drivers/alfworld/openings-51815599059.json';
    const fixturePath = 'eval/drivers/alfworld/packs-cortex-51815599059.json';
    const built = await buildCortexPacks({
      bankText: readFileSync(repoRoot(bankPath), 'utf8'),
      openingsText: readFileSync(repoRoot(openingsPath), 'utf8'),
      bankPath,
      openingsPath,
    });
    const stored = JSON.parse(readFileSync(repoRoot(fixturePath), 'utf8')) as unknown;
    expect(stored).toEqual(built);
    expect(built.games).toHaveLength(134);
    expect(built.stats).toEqual({ games: 134, with_entry: 134, empty: 0, by_kind: expect.objectContaining({ clean: 31 }) });
  });

  it('writes cortex items with the lane\'s own item shape and admits every one of them', async () => {
    // The store the fixture is read from is cortex's: a `CortexJournal` over a `Storage`, a `memories` row
    // per item, and the admission gate deciding visibility. This test reads the store the module writes.
    const storage = new InMemoryCortexStorage();
    const journal = new CortexJournal({ storage });
    const memory = await EmbeddedMemory.open(journal);
    try {
      const entry = JSON.parse(putBank()).entries[0] as { text: string; kinds: string[] };
      const item = createKnowledgeItem(
        {
          namespace: 'put',
          kind: 'exemplar',
          scope: { task: 'alfworld.experience' },
          statement: entry.text,
          evidence: { feedbackId: 'alfworld:0', runId: 'alfworld:0', at: PACKS_NOW, weight: 0.9 },
          trust: 0.95,
          dedupeKey: 'alfworld#0#put',
          tier: 'host-asserted',
        },
        defaultPolicy,
        PACKS_NOW,
        'alfworld#0#put',
      );
      await memory.putKnowledge(item);
      const hits = await memory.search({ task: 'alfworld.experience', text: 'put the mug on the desk', namespace: 'put', limit: 1 });
      expect(hits.map((hit) => hit.item.id)).toEqual(['alfworld#0#put']);
    } finally {
      await memory.close();
    }
  });
});

describe('buildCortexRankedPacks', () => {
  it('carries up to `limit` entries per game, best first, under the ranked schema', async () => {
    const fixture = await buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459' });
    expect(fixture.schema).toBe(PACKS_SCHEMA_RANKED);
    expect(fixture.selector).toBe(CORTEX_PACKS_SELECTOR);
    expect(fixture.registration).toBe('R459');
    expect(fixture.retrieval.limit).toBe(2);
    const byGame = new Map(fixture.games.map((game) => [game.gamefile, game]));
    expect(byGame.get(PUT_GAME)).toMatchObject({ task_kind: 'put', entries: [0, 2] });
    // The cool pool holds a single entry, so a game cannot carry more than its pool: one entry, one score.
    expect(byGame.get(COOL_GAME)).toMatchObject({ task_kind: 'cool', entries: [1] });
    expect(byGame.get(COOL_GAME)!.scores).toHaveLength(1);
    expect(byGame.get(PUT_TWO_GAME)).toEqual({ gamefile: PUT_TWO_GAME, task_kind: 'puttwo', entries: [], scores: [] });
  });

  it('records how many games are full, with an entry, empty, and how many entries travelled', async () => {
    const fixture = await buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459' });
    expect(fixture.stats).toEqual({
      games: 3,
      with_entry: 2,
      empty: 1,
      full: 1,
      entries: 3,
      by_kind: { cool: 1, put: 1, puttwo: 1 },
    });
  });

  it('keeps the head of every ranked pick equal to the single pick the R432 builder makes', async () => {
    const single = await buildCortexPacks(input());
    const ranked = await buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459' });
    for (const game of single.games) {
      const pick = ranked.games.find((candidate) => candidate.gamefile === game.gamefile)!;
      expect(pick.entries[0] ?? null).toBe(game.entry);
      expect(pick.scores[0] ?? null).toBe(game.score);
    }
  });

  it('records the ranked provenance of both inputs, the limit and the registration', async () => {
    const bankText = putBank();
    const openingsText = smallOpenings();
    const fixture = await buildCortexRankedPacks({
      bankText,
      openingsText,
      bankPath: 'a/b.json',
      openingsPath: 'c/d.json',
      limit: 2,
      registration: 'R459',
    });
    expect(fixture.source.bank).toEqual({
      path: 'a/b.json',
      sha256: createHash('sha256').update(bankText, 'utf8').digest('hex'),
      entries: 3,
    });
    expect(fixture.source.openings.sha256).toBe(createHash('sha256').update(openingsText, 'utf8').digest('hex'));
    expect(fixture.retrieval).toEqual({
      store: 'CortexJournal over InMemoryCortexStorage + EmbeddedMemory',
      mode: 'lexical-bm25',
      gate: 'task-kind namespace',
      limit: 2,
      stemming: false,
    });
  });

  it('rounds every score and rebuilds the same updated bytes twice', async () => {
    const first = await buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459' });
    const second = await buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459' });
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    for (const game of first.games) {
      for (const score of game.scores) expect(Math.round(score * 10_000) / 10_000).toBe(score);
    }
  });

  it('refuses a limit below two, a fractional limit, or a selector that is not a label token', async () => {
    await expect(buildCortexRankedPacks({ ...input(), limit: 1, registration: 'R459' })).rejects.toThrow(PacksError);
    await expect(buildCortexRankedPacks({ ...input(), limit: 0, registration: 'R459' })).rejects.toThrow(PacksError);
    await expect(buildCortexRankedPacks({ ...input(), limit: 2.5, registration: 'R459' })).rejects.toThrow(PacksError);
    await expect(
      buildCortexRankedPacks({ ...input(), limit: 2, registration: 'R459', selector: 'Cortex BM25' }),
    ).rejects.toThrow(PacksError);
  });

  it('reads the committed navigate bank into the ranked fixture the repository holds', async () => {
    const bankPath = 'eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json';
    const openingsPath = 'eval/drivers/alfworld/openings-51815599059.json';
    const fixturePath = 'eval/drivers/alfworld/packs-cortex-navigate-r459.json';
    const built = await buildCortexRankedPacks({
      bankText: readFileSync(repoRoot(bankPath), 'utf8'),
      openingsText: readFileSync(repoRoot(openingsPath), 'utf8'),
      bankPath,
      openingsPath,
      limit: 2,
      selector: 'cortex-bm25-k2',
      registration: 'R459',
    });
    const stored = JSON.parse(readFileSync(repoRoot(fixturePath), 'utf8')) as unknown;
    expect(stored).toEqual(built);
    expect(built.games).toHaveLength(134);
    expect(built.stats).toMatchObject({ games: 134, empty: 0, entries: 268, full: 134 });
  });
});

describe('the R461 ranked fixtures at three and four', () => {
  const bankPath = 'eval/drivers/alfworld/banks/bank-51920731165-navigate-packs.json';
  const openingsPath = 'eval/drivers/alfworld/openings-51815599059.json';
  const fixtures = [
    { limit: 3, selector: 'cortex-bm25-k3', path: 'eval/drivers/alfworld/packs-cortex-navigate-r461-k3.json', entries: 402 },
    { limit: 4, selector: 'cortex-bm25-k4', path: 'eval/drivers/alfworld/packs-cortex-navigate-r461-k4.json', entries: 536 },
  ] as const;

  it('asks the same store for three and for four entries per game and matches the committed fixtures', async () => {
    for (const fixture of fixtures) {
      const built = await buildCortexRankedPacks({
        bankText: readFileSync(repoRoot(bankPath), 'utf8'),
        openingsText: readFileSync(repoRoot(openingsPath), 'utf8'),
        bankPath,
        openingsPath,
        limit: fixture.limit,
        selector: fixture.selector,
        registration: 'R461',
      });
      const stored = JSON.parse(readFileSync(repoRoot(fixture.path), 'utf8')) as unknown;
      expect(stored).toEqual(built);
      expect(built.games).toHaveLength(134);
      expect(built.stats).toMatchObject({ games: 134, with_entry: 134, empty: 0, full: 134, entries: fixture.entries });
      expect(built.retrieval.limit).toBe(fixture.limit);
      for (const game of built.games) expect(game.entries).toHaveLength(fixture.limit);
    }
  });

  it('keeps each wider pick a strict prefix extension of the narrower one', async () => {
    const read = (name: string) =>
      JSON.parse(readFileSync(repoRoot(`eval/drivers/alfworld/${name}`), 'utf8')) as {
        games: { gamefile: string; entries: number[] }[];
      };
    const two = new Map(read('packs-cortex-navigate-r459.json').games.map((game) => [game.gamefile, game.entries]));
    const three = read('packs-cortex-navigate-r461-k3.json').games;
    const four = read('packs-cortex-navigate-r461-k4.json').games;
    expect(three).toHaveLength(134);
    expect(four).toHaveLength(134);
    for (const game of three) {
      expect(game.entries.slice(0, 2)).toEqual(two.get(game.gamefile));
      expect(new Set(game.entries).size).toBe(3);
    }
    for (const game of four) {
      const narrower = three.find((item) => item.gamefile === game.gamefile);
      expect(game.entries.slice(0, 3)).toEqual(narrower?.entries);
      expect(new Set(game.entries).size).toBe(4);
    }
  });
});

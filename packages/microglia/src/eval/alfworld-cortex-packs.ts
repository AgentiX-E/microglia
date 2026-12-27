/**
 * R432: the cortex retriever's pack for each held-out ALFWorld game, computed offline.
 *
 * ## What this is for
 *
 * R431 recorded the 134 held-out openings; R430 showed a lexical anchor over the 69-transcript episodic
 * bank lifting `deepseek-flash` from 51.49% to 93.28% on that split. The next registered pair changes the
 * **retriever** and nothing else: cortex's own storage and BM25 (`CortexJournal` + `EmbeddedMemory`, the
 * path `memory-lane-cortex-arm.ts` already drives) proposes the entry, microglia renders the same pack.
 * The driver retrieves once, at the opening, so that proposal is a pure function of the committed bank and
 * the committed openings — a fixture, computed with zero model calls, that the paid sweep replays.
 *
 * ## R459: the same store at width two
 *
 * R456 read one BM25 entry per game at 128/134 and R458 showed the four entries a top-3 returns carry the
 * whole block's gain. `buildCortexRankedPacks` asks the same store for `limit` entries instead of one and
 * writes schema `microglia.alfworld-packs/2`, one ranked list per game. Nothing else differs — same item
 * filing, same namespace gate, same fixed clock — so the two fixtures on one bank are one retriever at two
 * widths and not two retrievers.
 *
 * ## What "the same pool" means
 *
 * `agent.py`'s `retrieved@k1+kind` arm runs the kind gate before its anchor: only entries tagged with the
 * game's task kind are eligible. The cortex store enforces the same pool as a namespace, one per kind, so
 * the two retrievers are asked about the same candidates and the fixture cannot smuggle in an entry from
 * another task family.
 *
 * ## What it refuses
 *
 * Every refusal names the sentence a reader needs to fix it: a bank that is not `microglia.alfworld-bank/1`,
 * an untagged or mis-tagged entry (a namespace it cannot be filed under), a game file whose path names none
 * of the six kinds, an opening without its task line, a duplicated game, a selector token the arm label
 * could not carry, a ranked width below two or not an integer. Nothing here is silently repaired: a fixture
 * built from a repaired input would score a prompt nobody registered.
 */
import { createHash } from 'node:crypto';
import { createKnowledgeItem } from '../protocol/index.js';
import { defaultPolicy } from '../protocol/index.js';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';

/** Schema of the per-game pack fixture the driver's `packs` arm replays. */
export const PACKS_SCHEMA = 'microglia.alfworld-packs/1';
/** Schema of the ranked fixture (R459): up to `limit` bank indexes per game, best first. */
export const PACKS_SCHEMA_RANKED = 'microglia.alfworld-packs/2';
/** The selector token this retriever carries into the arm label; a label is one retriever. */
export const CORTEX_PACKS_SELECTOR = 'cortex-bm25';
/** The scope every episodic entry is filed under; the namespace is the task kind (R432). */
export const ALFWORLD_EXPERIENCE_TASK = 'alfworld.experience';
/** The fixed clock ingestion runs against, as the lane arm does, so confidence is reproducible. */
export const PACKS_NOW = 1_700_000_000_000;
/** Source trust of a transcript the host read: nobody paraphrased it. */
export const PACK_TRUST = 0.95;
/** Evidence weight of one transcript, which has to clear the policy's `minSupport`. */
export const PACK_WEIGHT = 0.9;

const BANK_SCHEMA = 'microglia.alfworld-bank/1';
const OPENINGS_SCHEMA = 'microglia.alfworld-openings/1';
const TASK_LINE = 'Your task is to:';
const SELECTOR_TOKEN = /^[a-z0-9][a-z0-9.-]*$/;

/** The six task kinds the split publishes, as the driver's `task_kind_of` knows them. */
export const TASK_KINDS: readonly string[] = ['put', 'clean', 'heat', 'cool', 'examine', 'puttwo'];

/**
 * The directory prefixes the split nests as `<task type>/<trial>/game.tw-pddl`.
 *
 * A structural copy of `agent.py`'s `TASK_KIND_PREFIXES`: `test_packs.py` holds the fixture's per-game
 * `task_kind` against the driver's own `task_kind_of`, so a drift between the two tables is a test failure
 * rather than a silent disagreement about which pool a game reads.
 */
export const TASK_KIND_PREFIXES: readonly (readonly [string, string])[] = [
  ['pick_and_place', 'put'],
  ['pick_clean_then_place', 'clean'],
  ['pick_heat_then_place', 'heat'],
  ['pick_cool_then_place', 'cool'],
  ['look_at_obj', 'examine'],
  ['pick_two_obj', 'puttwo'],
];

/** A fixture or input this module will not build one from. */
export class PacksError extends Error {}

/** Which of the six task types a game belongs to, decided by the directory the split names. */
export function taskKindOf(gamefile: string): string {
  for (const part of gamefile.split('/').reverse()) {
    if (part.endsWith('.pddl') || part.startsWith('game.')) continue;
    for (const [prefix, kind] of TASK_KIND_PREFIXES) {
      if (part.startsWith(prefix)) return kind;
    }
  }
  throw new PacksError(`no task type matches the path of ${gamefile}; the six the split publishes are known by prefix`);
}

/** One bank entry as this module files it: its text and the task kinds it may be retrieved for. */
export type CortexPackEntry = {
  readonly text: string;
  readonly kinds: readonly string[];
};

/** Where both inputs came from: their paths, their bytes' sha256 and the corpus they cover. */
export type PacksSource = {
  readonly bank: { readonly path: string; readonly sha256: string; readonly entries: number };
  readonly openings: { readonly path: string; readonly sha256: string };
  readonly split: string;
  readonly games: number;
};

/** How the store was asked: the same five fields in both schemas, with the width in `limit`. */
export type PacksRetrieval = {
  readonly store: string;
  readonly mode: string;
  readonly gate: string;
  readonly limit: number;
  readonly stemming: boolean;
};

/** One game's pick: the bank entry index, or none when no same-kind entry shares a token with the opening. */
export type PackPick = {
  readonly gamefile: string;
  readonly task_kind: string;
  readonly entry: number | null;
  readonly score: number | null;
};

/** R459: one game's ranked pick, best first, at most `limit` entries. */
export type RankedPackPick = {
  readonly gamefile: string;
  readonly task_kind: string;
  readonly entries: readonly number[];
  readonly scores: readonly number[];
};

/** The fixture the driver's `packs` arm replays, one pick per held-out game. */
export type PacksFixture = {
  readonly schema: string;
  readonly selector: string;
  readonly registration: string;
  readonly source: PacksSource;
  readonly retrieval: PacksRetrieval;
  readonly stats: {
    readonly games: number;
    readonly with_entry: number;
    readonly empty: number;
    readonly by_kind: Readonly<Record<string, number>>;
  };
  readonly games: readonly PackPick[];
};

/** R459's fixture: the same store at `limit` entries per game, ranked. */
export type RankedPacksFixture = {
  readonly schema: string;
  readonly selector: string;
  readonly registration: string;
  readonly source: PacksSource;
  readonly retrieval: PacksRetrieval;
  readonly stats: {
    readonly games: number;
    readonly with_entry: number;
    readonly empty: number;
    readonly full: number;
    readonly entries: number;
    readonly by_kind: Readonly<Record<string, number>>;
  };
  readonly games: readonly RankedPackPick[];
};

/** What the builder reads: both files as bytes (their sha256 is their provenance) and by path. */
export type PacksInput = {
  readonly bankText: string;
  readonly openingsText: string;
  readonly bankPath: string;
  readonly openingsPath: string;
  readonly split?: string;
  readonly selector?: string;
  readonly registration?: string;
};

/** R459's builder input: the single-pick input plus the width the store is asked for. */
export type RankedPacksInput = PacksInput & { readonly limit: number; readonly registration: string };

type JsonObject = Record<string, unknown>;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function objectOf(value: unknown, what: string): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new PacksError(`${what} is not an object`);
  }
  return value as JsonObject;
}

function arrayOf(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new PacksError(`${what} is not a list`);
  return value as readonly unknown[];
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new PacksError(`${what} is not JSON: ${(error as Error).message.slice(0, 120)}`);
  }
}

function readBank(text: string): readonly CortexPackEntry[] {
  const bank = objectOf(parseJson(text, 'the bank'), 'the bank');
  if (bank['schema'] !== BANK_SCHEMA) {
    throw new PacksError(`the bank's schema is ${String(bank['schema'])!}, not ${BANK_SCHEMA}`);
  }
  const entries = arrayOf(bank['entries'], 'the bank entries');
  if (entries.length === 0) throw new PacksError('the bank holds no entries: there is nothing to retrieve from');
  return entries.map((value, index) => {
    const entry = objectOf(value, `bank entry ${String(index)}`);
    const statement = entry['text'];
    if (typeof statement !== 'string' || statement === '') {
      throw new PacksError(`bank entry ${String(index)} has no text`);
    }
    const kinds = arrayOf(entry['kinds'], `bank entry ${String(index)}'s kinds`);
    if (kinds.length === 0) {
      throw new PacksError(`bank entry ${String(index)} is untagged: an entry with no kind has no pool to be read from`);
    }
    for (const kind of kinds) {
      if (typeof kind !== 'string' || !TASK_KINDS.includes(kind)) {
        throw new PacksError(`bank entry ${String(index)} names kind ${String(kind)!}, which is not one of ${TASK_KINDS.join(', ')}`);
      }
    }
    return { text: statement, kinds: kinds as readonly string[] };
  });
}

type OpeningGame = { readonly gamefile: string; readonly opening: string; readonly kind: string };

function readOpenings(text: string): readonly OpeningGame[] {
  const payload = objectOf(parseJson(text, 'the openings'), 'the openings');
  if (payload['schema'] !== OPENINGS_SCHEMA) {
    throw new PacksError(`the openings' schema is ${String(payload['schema'])!}, not ${OPENINGS_SCHEMA}`);
  }
  const games = arrayOf(payload['games'], 'the openings games');
  if (games.length === 0) throw new PacksError('the openings hold no games');
  const seen = new Set<string>();
  return games.map((value, index) => {
    const game = objectOf(value, `opening ${String(index)}`);
    const gamefile = game['gamefile'];
    if (typeof gamefile !== 'string' || gamefile === '') {
      throw new PacksError(`opening ${String(index)} has no gamefile`);
    }
    if (seen.has(gamefile)) throw new PacksError(`${gamefile} appears twice in the openings`);
    seen.add(gamefile);
    const opening = game['opening'];
    if (typeof opening !== 'string' || opening === '') {
      throw new PacksError(`${gamefile}'s opening is empty`);
    }
    if (!opening.includes(TASK_LINE)) {
      throw new PacksError(`${gamefile}'s opening carries no "${TASK_LINE}": the driver would refuse the game`);
    }
    let kind: string;
    try {
      kind = taskKindOf(gamefile);
    } catch (error) {
      throw new PacksError(`${gamefile}: ${(error as Error).message}`);
    }
    return { gamefile, opening, kind };
  });
}

/** The item id one entry is filed under in one kind's namespace. */
export function packItemId(index: number, kind: string): string {
  return `alfworld#${String(index)}#${kind}`;
}

/** What the store returned for one game: bank indexes with rounded scores, best first. */
type RankedHit = { readonly entry: number; readonly score: number };

/** Every opening's hits, read once by both schemas. */
type Retrieved = {
  readonly entries: readonly CortexPackEntry[];
  readonly games: readonly OpeningGame[];
  readonly hits: ReadonlyMap<string, readonly RankedHit[]>;
};

function selectorOf(input: PacksInput): string {
  const selector = input.selector ?? CORTEX_PACKS_SELECTOR;
  if (!SELECTOR_TOKEN.test(selector)) {
    throw new PacksError(`selector ${JSON.stringify(selector)} is not a label token: use [a-z0-9][a-z0-9.-]*`);
  }
  return selector;
}

function provenance(input: PacksInput, entries: number, games: number): PacksSource {
  return {
    bank: { path: input.bankPath, sha256: sha256(input.bankText), entries },
    openings: { path: input.openingsPath, sha256: sha256(input.openingsText) },
    split: input.split ?? 'eval_out_of_distribution',
    games,
  };
}

function retrievalOf(limit: number): PacksRetrieval {
  return {
    store: 'CortexJournal over InMemoryCortexStorage + EmbeddedMemory',
    mode: 'lexical-bm25',
    gate: 'task-kind namespace',
    limit,
    stemming: false,
  };
}

function sortedKindsOf(games: readonly OpeningGame[]): Record<string, number> {
  const byKind: Record<string, number> = {};
  for (const game of games) byKind[game.kind] = (byKind[game.kind] ?? 0) + 1;
  return Object.fromEntries(Object.entries(byKind).sort(([left], [right]) => (left < right ? -1 : 1)));
}

/**
 * File every bank entry into cortex's store under each of its kinds, then ask the store for the top
 * `limit` entries of every opening. The one place a search happens: both schemas read this result.
 */
async function retrieve(input: PacksInput, limit: number): Promise<Retrieved> {
  const entries = readBank(input.bankText);
  const games = [...readOpenings(input.openingsText)].sort((left, right) => (left.gamefile < right.gamefile ? -1 : 1));

  const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
  const indexById = new Map<string, number>();
  try {
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]!;
      for (const kind of entry.kinds) {
        const id = packItemId(index, kind);
        indexById.set(id, index);
        await memory.putKnowledge(
          createKnowledgeItem(
            {
              namespace: kind,
              kind: 'exemplar',
              scope: { task: ALFWORLD_EXPERIENCE_TASK },
              statement: entry.text,
              evidence: {
                feedbackId: `alfworld:${String(index)}`,
                runId: `alfworld:${String(index)}`,
                at: PACKS_NOW,
                weight: PACK_WEIGHT,
              },
              trust: PACK_TRUST,
              dedupeKey: id,
              tier: 'host-asserted',
            },
            defaultPolicy,
            PACKS_NOW,
            id,
          ),
        );
      }
    }

    const hits = new Map<string, readonly RankedHit[]>();
    for (const game of games) {
      const found = await memory.search({
        task: ALFWORLD_EXPERIENCE_TASK,
        text: game.opening,
        namespace: game.kind,
        limit,
      });
      hits.set(
        game.gamefile,
        found.map((hit) => ({
          entry: indexById.get(hit.item.id)!,
          score: Math.round(hit.score * 10_000) / 10_000,
        })),
      );
    }
    return { entries, games, hits };
  } finally {
    await memory.close();
  }
}

/**
 * Build the per-game fixture: file every bank entry into cortex's store under each of its kinds, then ask
 * the store for the one entry each opening should carry.
 */
export async function buildCortexPacks(input: PacksInput): Promise<PacksFixture> {
  const selector = selectorOf(input);
  const { entries, games, hits } = await retrieve(input, 1);
  const picks: PackPick[] = [];
  let withEntry = 0;
  for (const game of games) {
    const hit = hits.get(game.gamefile)![0];
    if (hit === undefined) {
      picks.push({ gamefile: game.gamefile, task_kind: game.kind, entry: null, score: null });
      continue;
    }
    withEntry += 1;
    picks.push({ gamefile: game.gamefile, task_kind: game.kind, entry: hit.entry, score: hit.score });
  }
  return {
    schema: PACKS_SCHEMA,
    selector,
    registration: input.registration ?? 'R432',
    source: provenance(input, entries.length, games.length),
    retrieval: retrievalOf(1),
    stats: { games: games.length, with_entry: withEntry, empty: games.length - withEntry, by_kind: sortedKindsOf(games) },
    games: picks,
  };
}

/**
 * R459: the same store asked for `limit` entries per game instead of one.
 *
 * The ranked fixture carries each game's list best first: `entries` are bank indexes, `scores` are the
 * store's scores rounded to four places, and a game whose pool shares no token with its opening carries two
 * empty lists. A width below two is refused because that fixture is R432's, and one schema per width keeps
 * a reader from mistaking a short ranked list for a single pick.
 */
export async function buildCortexRankedPacks(input: RankedPacksInput): Promise<RankedPacksFixture> {
  if (!Number.isInteger(input.limit) || input.limit < 2) {
    throw new PacksError(
      `limit ${String(input.limit)} is not an integer of two or more: the ranked builder is the store at a width above one`,
    );
  }
  const selector = selectorOf(input);
  const { entries, games, hits } = await retrieve(input, input.limit);
  const picks: RankedPackPick[] = [];
  let withEntry = 0;
  let full = 0;
  let carried = 0;
  for (const game of games) {
    const found = hits.get(game.gamefile)!;
    if (found.length > 0) withEntry += 1;
    if (found.length === input.limit) full += 1;
    carried += found.length;
    picks.push({
      gamefile: game.gamefile,
      task_kind: game.kind,
      entries: found.map((hit) => hit.entry),
      scores: found.map((hit) => hit.score),
    });
  }
  return {
    schema: PACKS_SCHEMA_RANKED,
    selector,
    registration: input.registration,
    source: provenance(input, entries.length, games.length),
    retrieval: retrievalOf(input.limit),
    stats: {
      games: games.length,
      with_entry: withEntry,
      empty: games.length - withEntry,
      full,
      entries: carried,
      by_kind: sortedKindsOf(games),
    },
    games: picks,
  };
}

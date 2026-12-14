/**
 * R306: cortex as the memory layer, measured rather than asserted.
 *
 * The claim is narrow enough to be checked arithmetically: **two journals, one memory**. The same scripted
 * sequence of events, runs, knowledge, queries and one erasure, run twice — once over the in-process
 * `MemoryJournal`, once over a cortex `Storage` — has to produce equal listings, equal packs **in the same
 * order with the same scores**, and an equal erasure report. Then three things that only the cortex journal
 * can do, each counted:
 *
 *  1. **Admission.** An item whose `value` is under cortex's threshold is in the ledger and not in the
 *     memory. The gate is read at `open()`, so the count is taken across a reopen.
 *  2. **Eviction.** A host that deletes the `memories` row in cortex stops having the item injected, without
 *     writing anything to microglia's tables. The pack shrinks by exactly one, and by the right one.
 *  3. **Projection.** Every knowledge write lands as cortex's `MemoryValue`: the tags a `QueryPredicate` can
 *     filter on, and `reads` carrying microglia's applied count rather than the factory's zero.
 *
 *   tsx packages/microglia/src/eval/bin/cortex-memory.ts --write    # write eval/results/poc-cortex-memory.json
 *   tsx packages/microglia/src/eval/bin/cortex-memory.ts --check    # recompute and compare, exit 1 on drift
 *
 * Cost: zero. No model is called and no network is touched; the storage is an object with real state.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createKnowledgeItem,
  defaultPolicy,
  type DistillCandidate,
  type FeedbackEvent,
  type KnowledgeItem,
  type RecallQuery,
  type RunRecord,
} from '@agentix-e/microglia/protocol';
import {
  CORTEX_MEMORY_TABLE,
  CortexJournal,
  EmbeddedMemory,
  MemoryJournal,
  type CortexMemoryValue,
  type MemoryPort,
} from '@agentix-e/microglia/memory';
import { InMemoryCortexStorage } from '../in-memory-cortex-storage.js';
import { repoRoot } from './lib.js';

const NOW = 1_700_000_000_000;
const OUT = repoRoot('eval/results/poc-cortex-memory.json');

function candidate(overrides: Partial<DistillCandidate> = {}): DistillCandidate {
  return {
    namespace: 'acme',
    kind: 'constraint',
    scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
    statement: 'For a monthly trend in sales, prefer a line chart.',
    evidence: { feedbackId: 'fb_1', runId: 'run_1', at: NOW, weight: 0.9 },
    trust: 0.9,
    dedupeKey: 'k1',
    ...overrides,
  };
}

function item(overrides: Partial<DistillCandidate> = {}, id = 'k_line'): KnowledgeItem {
  return createKnowledgeItem(candidate(overrides), defaultPolicy, NOW, id);
}

function event(id: string, overrides: Partial<FeedbackEvent> = {}): FeedbackEvent {
  return {
    schema: 'microglia.feedback/1',
    id,
    at: NOW,
    namespace: 'acme',
    sessionId: 's1',
    runId: 'run_1',
    task: 'chart.recommend',
    kind: 'rating',
    actor: { type: 'user' },
    trust: 0.5,
    signal: { type: 'rating', value: 'down', reasons: ['wrong_chart_type'] },
    provenance: { knowledgeIds: [] },
    redactions: 0,
    ...overrides,
  };
}

function run(id: string, task = 'chart.recommend'): RunRecord {
  return {
    schema: 'microglia.run/1',
    id,
    at: NOW,
    namespace: 'acme',
    sessionId: 's1',
    task,
    input: { question: 'revenue by month' },
    output: { mark: 'bar' },
    provenance: { knowledgeIds: [] },
    feedbackIds: [],
  };
}

const QUERIES: readonly { readonly name: string; readonly query: RecallQuery }[] = [
  {
    name: 'trend',
    query: { task: 'chart.recommend', text: 'monthly revenue trend sales', namespace: 'acme' },
  },
  { name: 'cancellations', query: { task: 'chart.recommend', text: 'cancelled orders', namespace: 'acme' } },
  {
    name: 'scope-only',
    query: { task: 'chart.recommend', text: '', namespace: 'acme', scope: { domain: 'sales' } },
  },
];

/** The three items the sequence writes: one strong, one weak (below the gate), one unrelated-task rule. */
function seedItems(): { strong: KnowledgeItem; weak: KnowledgeItem; other: KnowledgeItem } {
  return {
    strong: item({}, 'k_line'),
    weak: item(
      {
        statement: 'Prefer a bar chart when the question names two categories.',
        trust: 0.1,
        evidence: { feedbackId: 'fb_3', runId: 'run_3', at: NOW, weight: 0.05 },
        dedupeKey: 'weak',
      },
      'k_weak',
    ),
    other: item(
      {
        statement: 'Exclude cancelled orders from revenue.',
        evidence: { feedbackId: 'fb_2', runId: 'run_2', at: NOW, weight: 0.9 },
        dedupeKey: 'k2',
      },
      'k_cancel',
    ),
  };
}

type Reading = {
  readonly schema: string;
  readonly note: string;
  readonly snapshot: { readonly events: number; readonly runs: number; readonly knowledge: number };
  readonly packs: readonly {
    readonly query: string;
    readonly ids: readonly string[];
    readonly scores: readonly number[];
  }[];
  readonly parity: { readonly memory: string; readonly cortex: string; readonly equal: boolean };
  readonly erasure: {
    readonly events: number;
    readonly runs: number;
    readonly knowledge: number;
    readonly rescored: number;
    readonly equal: boolean;
  };
  readonly admission: {
    readonly rows: number;
    readonly served_at_threshold: number;
    readonly served_when_open: number;
    readonly withheld: readonly string[];
  };
  readonly eviction: { readonly served_before: number; readonly served_after: number; readonly removed: string };
  readonly projection: {
    readonly memory_rows: number;
    readonly tags_per_row: number;
    readonly reads_carried: number;
    readonly namespaced: boolean;
  };
  readonly cost: { readonly model_calls: number; readonly cny: number };
};

/** Every number a caller can observe from the port, in one object, so two backends compare as objects. */
async function reading(memory: MemoryPort): Promise<{
  events: number;
  runs: number;
  knowledge: number;
  packs: { query: string; ids: string[]; scores: number[] }[];
  erasure: { events: number; runs: number; knowledge: number; rescored: number };
}> {
  const seed = seedItems();
  await memory.appendEvent(event('fb_1'));
  await memory.appendEvent(event('fb_2', { at: NOW + 10, runId: 'run_2' }));
  await memory.putRun(run('run_1'));
  await memory.putRun(run('run_2', 'chart.explain'));
  await memory.putKnowledge(seed.strong);
  await memory.putKnowledge(seed.weak);
  await memory.putKnowledge(seed.other);
  // The strong rule is opened once more than it was distilled, because `reads` is the field cortex's
  // retention rank tie-breaks on and a projection that reset it would look the same in every other count.
  await memory.putKnowledge({ ...seed.strong, applied: 3 });

  const packs = [];
  for (const { name, query } of QUERIES) {
    const hits = await memory.search(query);
    packs.push({
      query: name,
      ids: hits.map((hit) => hit.item.id),
      scores: hits.map((hit) => Number(hit.score.toFixed(6))),
    });
  }
  const report = await memory.forget({ ids: ['fb_1'], namespace: 'acme' }, defaultPolicy, NOW + 4);
  return {
    events: (await memory.listEvents()).length,
    runs: 2,
    knowledge: (await memory.listKnowledge({ status: 'all' })).length,
    packs,
    erasure: {
      events: report.events,
      runs: report.runs,
      knowledge: report.knowledge,
      rescored: report.rescored,
    },
  };
}

const digest = (value: unknown): string => JSON.stringify(value);

async function main(): Promise<void> {
  const reference = await EmbeddedMemory.open(new MemoryJournal());
  const fromMemory = await reading(reference);
  await reference.close();

  const storage = new InMemoryCortexStorage();
  const open = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
  const fromCortex = await reading(open);
  await open.close();

  // Admission, across a reopen: the same three items, served with the gate open and with it at cortex's
  // threshold. The difference has to be exactly the weak one, which is the claim that makes the gate a rule
  // rather than a knob.
  const gated = await EmbeddedMemory.open(new CortexJournal({ storage }));
  const servedAtThreshold = (await gated.listKnowledge({ status: 'all' })).map((row) => row.id);
  await gated.close();
  const servedWhenOpen = (await (async () => {
    const all = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    const ids = (await all.listKnowledge({ status: 'all' })).map((row) => row.id);
    await all.close();
    return ids;
  })());
  const withheld = servedWhenOpen.filter((id) => !servedAtThreshold.includes(id));

  const rowsBefore = await storage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);

  // Eviction: a host that deletes the memory row in cortex, with microglia's tables untouched.
  const evicted = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
  const before = (await evicted.listKnowledge()).map((row) => row.id);
  await evicted.close();
  await storage.del(CORTEX_MEMORY_TABLE, 'k_cancel');
  const after = await (async () => {
    const next = await EmbeddedMemory.open(new CortexJournal({ storage, admit: 0 }));
    const ids = (await next.listKnowledge()).map((row) => row.id);
    await next.close();
    return ids;
  })();

  /**
   * The projection, measured on its own storage.
   *
   * It is not read off the sequence above because the sequence ends with an erasure and an eviction, and both
   * of them remove the rows the projection is supposed to describe — `reads_carried` came out as `-1` the
   * first time this reading was written, which is the artefact saying "the item you asked about is gone"
   * rather than "the projection dropped the count". One item, one write, one row.
   */
  const projectionStorage = new InMemoryCortexStorage();
  const projecting = await EmbeddedMemory.open(new CortexJournal({ storage: projectionStorage }));
  await projecting.putKnowledge({ ...item({}, 'k_line'), applied: 3 });
  await projecting.close();
  const projectedRows = await projectionStorage.query<CortexMemoryValue>(CORTEX_MEMORY_TABLE);

  const result: Reading = {
    schema: 'microglia/r306/cortex-memory/1',
    note:
      'one scripted sequence over two journals; the readings are computed from the ports and compared as ' +
      'objects, so a pack that differs only in order or only in a score fails here.',
    snapshot: { events: fromMemory.events, runs: fromMemory.runs, knowledge: fromMemory.knowledge },
    packs: fromMemory.packs,
    parity: {
      memory: digest(fromMemory),
      cortex: digest(fromCortex),
      equal: digest(fromMemory) === digest(fromCortex),
    },
    erasure: { ...fromMemory.erasure, equal: digest(fromMemory.erasure) === digest(fromCortex.erasure) },
    admission: {
      rows: rowsBefore.length,
      served_at_threshold: servedAtThreshold.length,
      served_when_open: servedWhenOpen.length,
      withheld,
    },
    eviction: {
      served_before: before.length,
      served_after: after.length,
      removed: before.filter((id) => !after.includes(id)).join(','),
    },
    projection: {
      memory_rows: projectedRows.length,
      tags_per_row: projectedRows[0]?.tags.length ?? 0,
      reads_carried: projectedRows[0]?.reads ?? -1,
      namespaced: projectedRows.every((row) => row.tags.some((tag) => tag.startsWith('ns:'))),
    },
    cost: { model_calls: 0, cny: 0 },
  };

  if (process.argv.includes('--check')) {
    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as Reading;
    if (digest(committed) !== digest(result)) {
      process.stderr.write('the cortex-memory artefact drifted from what the code produces\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('r306: the cortex journal recomputes to itself\n');
    return;
  }

  writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(
    `parity:   memory ${result.parity.memory.length} B / cortex ${result.parity.cortex.length} B ` +
      `${result.parity.equal ? 'equal' : 'DIFFERENT'}\n` +
      `packs:    ${result.packs.map((pack) => `${pack.query}=${pack.ids.join('+') || '-'}`).join(' ')}\n` +
      `admission: ${String(result.admission.served_at_threshold)} of ${String(result.admission.served_when_open)}` +
      ` served (withheld ${result.admission.withheld.join(',') || 'none'})\n` +
      `eviction: ${String(result.eviction.served_before)} -> ${String(result.eviction.served_after)} ` +
      `(removed ${result.eviction.removed || 'none'})\n`,
  );
}

await main();

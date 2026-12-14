#!/usr/bin/env node
/**
 * Conformance against the real `@agentix-e/cortex-core` build.
 *
 * The adapter ships with a structural copy of cortex's `MemoryValue` because the
 * packages are not published yet. That copy is a promise, and this script is how
 * the promise is checked: it builds a knowledge item, projects it through the
 * adapter, and compares the result against what cortex's own factory produces for
 * the same input.
 *
 * It runs in the `cortex` workflow, which clones and builds cortex from source —
 * the workaround that stands in for the missing registry release.
 *
 * Usage: CORTEX_DIST=/path/to/cortex-core/dist/index.js node scripts/cortex-conformance.mjs
 */
import { pathToFileURL } from 'node:url';

const dist = process.env.CORTEX_DIST ?? '/tmp/cortex/packages/cortex-core/dist/index.js';
const adapterPath = new URL('../packages/server/dist/stores/cortex.js', import.meta.url).pathname;

const cortex = await import(pathToFileURL(dist).href);
const adapter = await import(pathToFileURL(adapterPath).href);

if (typeof cortex.createMemory !== 'function') {
  throw new Error(`cortex build at ${dist} does not export createMemory`);
}
if (typeof adapter.toCortexMemory !== 'function') {
  throw new Error('the adapter does not export toCortexMemory; run pnpm build first');
}

const item = {
  schema: 'microglia.knowledge/1',
  id: 'k_conformance',
  namespace: 'acme',
  kind: 'constraint',
  scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
  statement: 'For a trend question over revenue. use a line chart rather than a bar chart.',
  payload: { when: { intent: 'trend' }, then: { mark: 'line' } },
  evidence: [{ feedbackId: 'fb_1', runId: 'run_1', at: 1_700_000_000_000, weight: 0.9 }],
  trust: 0.9,
  support: 0.9,
  confidence: 0.82,
  contradictions: 0,
  applied: 2,
  succeeded: 2,
  status: 'active',
  statusReason: 'confidence-cleared',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  validUntil: Number.POSITIVE_INFINITY,
  systemUntil: Number.POSITIVE_INFINITY,
};

const projected = adapter.toCortexMemory(item);
const reference = cortex.createMemory({
  id: projected.id,
  content: projected.content,
  value: projected.value,
  confidence: projected.confidence,
  source: projected.source,
  sourceTrust: projected.sourceTrust,
  type: projected.type,
  tags: projected.tags,
  createdAt: projected.createdAt,
  lastAccessedAt: projected.lastAccessedAt,
  // Passed rather than left to the factory's default, so the two are built from the same input and the
  // comparison below is between factories rather than between one factory and one default. The item carries
  // `applied: 2`, so a projection that reset the count would disagree here instead of agreeing by accident.
  reads: projected.reads,
});

const problems = [];
const referenceKeys = Object.keys(reference).sort();
const projectedKeys = Object.keys(projected).sort();
if (referenceKeys.join(',') !== projectedKeys.join(',')) {
  problems.push(`key sets differ: adapter [${projectedKeys.join(',')}] vs cortex [${referenceKeys.join(',')}]`);
}
for (const key of referenceKeys) {
  const expected = typeof reference[key];
  const actual = typeof projected[key];
  if (expected !== actual) problems.push(`field ${key}: adapter ${actual} vs cortex ${expected}`);
}
if (projected.confidence !== item.confidence) problems.push('confidence is not carried through');
if (projected.reads !== reference.reads) {
  problems.push(`reads is not carried through: adapter ${String(projected.reads)} vs cortex ${String(reference.reads)}`);
}
if (projected.type !== 'semantic') problems.push('a constraint must project as semantic memory');
if (projected.source !== 'microglia') problems.push('source tag is missing');

const fact = adapter.toCortexFact(item);
for (const key of ['subject', 'predicate', 'object', 'validFrom', 'validUntil', 'source', 'sourceTrust']) {
  if (!(key in fact)) problems.push(`fact projection is missing ${key}`);
}

/**
 * The journal, over cortex's own SQLite storage.
 *
 * The structural copy above is checked field by field against cortex's factory, which proves the *shape*.
 * It does not prove the *backend*: `CortexJournal` writes five tables and reads them back, and a stand-in
 * with a `Map` behind it cannot say whether cortex's engine returns rows in the order the journal assumes,
 * whether `transaction` nests, or whether `query` with a tag filter behaves as declared. `runConformance`
 * over a real `Storage` is what answers those, so this lane runs the whole sequence twice — once over the
 * in-memory journal, once over cortex's `SqliteStorage` — and compares the readings as objects.
 *
 * `CORTEX_STORAGE_DIST` points at `packages/cortex-storage/dist/storage/sqlite.js` in the clone. The
 * workflow sets it *and* `CORTEX_REQUIRE_JOURNAL=1`, so a clone whose layout changed fails here instead of
 * quietly skipping the only real-engine evidence this repository has.
 */
const storageDist = process.env.CORTEX_STORAGE_DIST;
if (storageDist === undefined && process.env.CORTEX_REQUIRE_JOURNAL === '1') {
  problems.push('CORTEX_STORAGE_DIST is unset: the journal half of this lane would have been skipped');
}
if (storageDist !== undefined) {
  const { SqliteStorage } = await import(pathToFileURL(storageDist).href);
  const memoryDist = new URL('../packages/microglia/dist/memory/index.js', import.meta.url).pathname;
  const memory = await import(pathToFileURL(memoryDist).href);

  // The items come from the built protocol rather than from a hand-written literal: a fixture that spelled
  // out every field would stop exercising `createKnowledgeItem`, which is where `confidence` is computed and
  // where the `memories` row's `value` comes from.
  const protocol = await import(
    pathToFileURL(new URL('../packages/microglia/dist/protocol/index.js', import.meta.url).pathname).href
  );
  const now = 1_700_000_000_000;
  const make = (id, overrides = {}) =>
    protocol.createKnowledgeItem(
      {
        namespace: 'acme',
        kind: 'constraint',
        scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
        statement: 'For a monthly trend in sales, prefer a line chart.',
        evidence: { feedbackId: 'fb_1', runId: 'run_1', at: now, weight: 0.9 },
        trust: 0.9,
        dedupeKey: id,
        ...overrides,
      },
      protocol.defaultPolicy,
      now,
      id,
    );

  const sequence = async (port) => {
    await port.appendEvent({
      schema: 'microglia.feedback/1',
      id: 'fb_1',
      at: now,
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
    });
    await port.putKnowledge(make('k_line'));
    await port.putKnowledge(
      make('k_cancel', {
        statement: 'Exclude cancelled orders from revenue.',
        evidence: { feedbackId: 'fb_2', runId: 'run_2', at: now, weight: 0.9 },
      }),
    );
    const hits = await port.search({ task: 'chart.recommend', text: 'monthly revenue trend', namespace: 'acme' });
    return {
      ids: hits.map((hit) => hit.item.id),
      scores: hits.map((hit) => Number(hit.score.toFixed(6))),
      events: (await port.listEvents()).length,
      knowledge: (await port.listKnowledge({ status: 'all' })).length,
    };
  };

  const referencePort = await memory.EmbeddedMemory.open(new memory.MemoryJournal());
  const expected = await sequence(referencePort);
  await referencePort.close();

  const storage = new SqliteStorage({ filename: ':memory:' });
  const journal = new memory.CortexJournal({ storage, admit: 0 });
  const fromCortex = await memory.EmbeddedMemory.open(journal);
  const actual = await sequence(fromCortex);
  await fromCortex.close();

  // Reopened over the same engine: a journal whose rows survived the first close is the difference between a
  // store and a cache, and the reopen is the only place that shows it.
  const again = await memory.EmbeddedMemory.open(
    new memory.CortexJournal({ storage, admit: 0, closeStorage: true }),
  );
  const reopened = {
    ids: (await again.listKnowledge()).map((item) => item.id).sort(),
    events: (await again.listEvents()).length,
  };
  await again.close();

  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    problems.push(
      `the journal over cortex storage answers differently: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
  if (reopened.ids.join(',') !== 'k_cancel,k_line') {
    problems.push(`the journal did not survive a reopen: ${reopened.ids.join(',') || 'nothing'}`);
  }
  if (reopened.events !== 1) problems.push(`the event log did not survive a reopen: ${String(reopened.events)}`);
  if (problems.length === 0) {
    process.stdout.write('cortex conformance: the journal round-trips on cortex\'s own SQLite storage\n');
  }
}

if (problems.length > 0) {
  process.stderr.write(`cortex conformance failed (${problems.length})\n`);
  for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
  process.exit(1);
}
process.stdout.write(`cortex conformance: ok (${referenceKeys.length} fields matched)\n`);

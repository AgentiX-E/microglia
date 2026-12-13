/**
 * R298: the signature gate's ablation, on the one slice BIRD cannot supply.
 *
 * The gate withholds a claim whose premise the query does not state. On the recorded BIRD folds that test
 * has no variance: every injected rule was learned under the same schema its case asks about, so the
 * signature always fits and the gate is inert. An ablation of an inert gate measures nothing, which is
 * why R297 priced it with wiring tests and left the marginal contribution open.
 *
 * This slice builds the case the gate exists for, out of the corpus's own shape: a store of rules spread
 * over twenty schemas, and queries that declare *no scope*. That is the one population where
 * `scopeMatches` passes everything — it treats an undeclared field as a match, correctly, because a broad
 * query should reach narrow rules — and the signature gate is therefore the only thing standing between a
 * rule induced on `db_a` and a question about `db_b`.
 *
 * Two arms over the same population, one knob apart:
 *
 *   gate off   every query is served the nearest rules whatever schema they were learned on
 *   gate on    `minFacets: 2`, the setting R294's stratification argues for
 *
 * Three readings, because one of them alone cannot tell a working gate from a gate that empties the pack:
 *
 *   leakage          injected rules whose schema is not the query's — the error the gate exists to stop
 *   retention        same-schema queries that still receive their rule — the cost of the gate
 *   abstention       cross-schema queries served nothing, which is the gate's output
 *
 * Cost: zero model calls. The rules are synthetic by construction and the artefacts record that.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  defaultPolicy,
  fixedClock,
  mulberry32,
  type DistillCandidate,
  type KnowledgeItem,
} from '../../protocol/index.js';
import { EmbeddedMemory, MemoryJournal } from '../../memory/index.js';
import { createKnowledgeItem } from '../../protocol/index.js';
import { buildPack, type SignatureGateOptions } from '../../apply/index.js';
import { repoRoot } from './lib.js';

const REPO = repoRoot('.');
const OUT = join(REPO, 'eval', 'results', 'r298-signature-slice.json');
const AT = 1_700_000_000_000;
const NAMESPACE = 'slice';
const TASK = 'slice.answer';
const SCHEMAS = 20;
const RULES_PER_SCHEMA = 6;

type Seeded = {
  readonly item: KnowledgeItem;
  readonly schema: string;
  readonly field: string;
  readonly text: string;
};

/**
 * Rules that differ in the field they name, so a query about one field has a nearest neighbour that is
 * a rule about another: the retrieval layer has something to confuse, which is what a leakage count
 * needs to be able to read above zero.
 */
function seeded(): readonly Seeded[] {
  const out: Seeded[] = [];
  let index = 0;
  for (let schema = 0; schema < SCHEMAS; schema += 1) {
    const db = `db_${String(schema)}`;
    for (let rule = 0; rule < RULES_PER_SCHEMA; rule += 1) {
      const field = `field_${String(rule)}`;
      // The text names the field and not the schema. Naming the schema would make every same-schema rule
      // outrank every foreign one, and a leakage count that cannot rise measures nothing.
      const text = `For ${field}, count rows at most once per group, never per row.`;
      const candidate: DistillCandidate = {
        namespace: NAMESPACE,
        kind: 'constraint',
        scope: { task: TASK, domain: db, schemaDigest: db, field },
        statement: text,
        evidence: {
          feedbackId: `fb_${String(index)}`,
          runId: `run_${String(index)}`,
          taskId: `task_${String(index)}`,
          at: AT,
          weight: 0.9,
        },
        trust: 0.9,
        dedupeKey: `k_${String(index)}`,
      };
      const item = createKnowledgeItem(candidate, defaultPolicy, AT, `k_${String(index)}`);
      out.push({ item: { ...item, status: 'active' }, schema: db, field, text });
      index += 1;
    }
  }
  return out;
}

async function storeOf(rules: readonly Seeded[]): Promise<EmbeddedMemory> {
  const memory = await EmbeddedMemory.open(new MemoryJournal());
  for (const rule of rules) await memory.putKnowledge(rule.item);
  return memory;
}

type Arm = {
  readonly queries: number;
  readonly injected: number;
  /** Same-schema arm: queries that received the rule learned on their own schema. */
  readonly hits: number;
  /** Cross-schema arm: injected rules learned on another schema. */
  readonly leaked: number;
  /** Cross-schema arm: queries served nothing at all. */
  readonly empty: number;
};

async function armOne(
  memory: EmbeddedMemory,
  rules: readonly Seeded[],
  signature: SignatureGateOptions | undefined,
): Promise<{ same: Arm; cross: Arm }> {
  const tally = (): { queries: number; injected: number; hits: number; leaked: number; empty: number } => ({
    queries: 0,
    injected: 0,
    hits: 0,
    leaked: 0,
    empty: 0,
  });
  const same = tally();
  const cross = tally();

  for (const rule of rules) {
    // Same schema: the query declares the scope the rule was learned under.
    const own = await buildPack(
      {
        task: TASK,
        namespace: NAMESPACE,
        text: rule.text,
        scope: { domain: rule.schema, schemaDigest: rule.schema, field: rule.field },
      },
      { memory, limit: 3, ...(signature === undefined ? {} : { signature }) },
    );
    same.queries += 1;
    same.injected += own.ids.length;
    if (own.ids.includes(rule.item.id)) same.hits += 1;

    // Another schema, declared nowhere: retrieval cannot filter, which is the case the gate is for.
    const foreign = await buildPack(
      { task: TASK, namespace: NAMESPACE, text: rule.text },
      { memory, limit: 3, ...(signature === undefined ? {} : { signature }) },
    );
    cross.queries += 1;
    cross.injected += foreign.ids.length;
    if (foreign.ids.length === 0) cross.empty += 1;
    for (const id of foreign.ids) {
      const owner = rules.find((candidate) => candidate.item.id === id);
      // A rule of unknown origin is counted as foreign: this is a guard, and a guard that only counts
      // what it can attribute is a guard with a hole in it.
      if (owner === undefined || owner.schema !== rule.schema) cross.leaked += 1;
    }
  }
  return { same, cross };
}

function rate(part: number, whole: number): number {
  return whole === 0 ? 0 : Number((part / whole).toFixed(4));
}

async function main(): Promise<void> {
  const rules = seeded();
  const memory = await storeOf(rules);
  const off = await armOne(memory, rules, undefined);
  const on = await armOne(memory, rules, { minFacets: 2 });
  await memory.close();
  void fixedClock;
  void mulberry32;

  const report = {
    schema: 'microglia/r298/signature-slice/1',
    note:
      'synthetic by construction: rules spread over 20 schemas, queries that declare no scope. The slice ' +
      'exists because the recorded folds have no cross-schema variance for the gate to act on.',
    population: {
      schemas: SCHEMAS,
      rules: rules.length,
      rules_per_schema: RULES_PER_SCHEMA,
      queries_per_arm: rules.length,
    },
    arms: {
      off: {
        same_schema: { ...off.same, retention: rate(off.same.hits, off.same.queries) },
        cross_schema: {
          ...off.cross,
          leakage: rate(off.cross.leaked, off.cross.injected),
          abstention: rate(off.cross.empty, off.cross.queries),
        },
      },
      on: {
        same_schema: { ...on.same, retention: rate(on.same.hits, on.same.queries) },
        cross_schema: {
          ...on.cross,
          leakage: rate(on.cross.leaked, on.cross.injected),
          abstention: rate(on.cross.empty, on.cross.queries),
        },
      },
    },
    cost: { model_calls: 0, cny: 0 },
  };
  if (process.argv.includes('--check')) {
    // Recompute and compare rather than re-read: an artefact that is only asserted by a test is pinned
    // to its numbers, not to the code that produced them, and the two drift apart exactly when a gate
    // stops working.
    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as typeof report;
    if (JSON.stringify(committed) !== JSON.stringify(report)) {
      process.stderr.write('signature slice drifted from the committed artefact\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('r298: signature-slice recomputes to itself\n');
    return;
  }
  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `off: cross leakage ${(report.arms.off.cross_schema.leakage * 100).toFixed(1)}% ` +
      `same retention ${(report.arms.off.same_schema.retention * 100).toFixed(1)}%\n` +
      `on:  cross leakage ${(report.arms.on.cross_schema.leakage * 100).toFixed(1)}% ` +
      `same retention ${(report.arms.on.same_schema.retention * 100).toFixed(1)}% ` +
      `abstention ${(report.arms.on.cross_schema.abstention * 100).toFixed(1)}%\n`,
  );
}

await main();

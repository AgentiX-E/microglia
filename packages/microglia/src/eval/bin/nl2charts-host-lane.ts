/**
 * R474: the microglia-owned host lane — paired evaluation through the published host pipeline.
 *
 *   pnpm eval:nl2charts-host-lane -- --write
 *   pnpm eval:nl2charts-host-lane -- --check
 *
 * The fixture lives in this repository (`eval/fixtures/nl2charts-host-lane.json`), imports the
 * **published** `@agentix-e/nl2charts-ai` package from the registry and resolves `@agentix-e/microglia`
 * from the workspace. Nothing is cloned from the host repository and microglia is not published to
 * run it. The seam check below drives the real pipeline with a scripted provider: zero model calls,
 * zero network, so a CI run proves the connector and the record at cost zero. A live dispatch uses
 * the same fixture and connector with the host's HTTP provider.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildAskMessages,
  createPipeline,
  readStatement,
  type LlmMessage,
  type LlmProvider,
  type SchemaTable,
} from '@agentix-e/nl2charts-ai';
import { fixedClock } from '@agentix-e/microglia';
import { openMicroglia, type Microglia } from '@agentix-e/microglia/capture';
import { EmbeddedMemory, MemoryJournal } from '@agentix-e/microglia/memory';
import {
  buildHostLaneRecord,
  hostLaneLine,
  type HostLaneCase,
  type HostLaneRecord,
} from '../host-lane.js';
import { createHostConnector } from '../nl2charts-host-connector.js';
import { HOST_RULE_STATEMENT, hostRuleInterpreter } from '../nl2charts-host-pack.js';
import { repoRoot } from './lib.js';

const FIXTURE_PATH = 'eval/fixtures/nl2charts-host-lane.json';
const RECORD_PATH = 'eval/results/poc-nl2charts-host-lane-r474.json';
const HOST_PACKAGE = '@agentix-e/nl2charts-ai';
const MICROGLIA_PACKAGE = '@agentix-e/microglia';
const NAMESPACE = 'host-lane-r474';
const PROMPT_VERSION = 'host-lane-r474';

interface LaneEntry {
  readonly id: string;
  readonly question: string;
  readonly wrongSql: string;
  readonly goldSql: string;
}

interface LaneFixture {
  readonly id: string;
  readonly task: string;
  readonly domain: string;
  readonly intent: string;
  readonly setup: readonly string[];
  readonly schema: readonly SchemaTable[];
  readonly teaching: readonly LaneEntry[];
  readonly cases: readonly LaneEntry[];
}

type Verdict = 'match' | 'values' | 'column-count' | 'execution';

type SqlRows = { readonly ok: true; readonly rows: readonly (readonly unknown[])[] } | { readonly ok: false };

const FEEDBACK: Record<'values' | 'column-count', string> = {
  values:
    'The previous statement executed but returned the wrong values. Write a corrected SQL statement for the question.',
  'column-count':
    'The previous statement executed but returned the wrong number of columns. Write a corrected SQL statement for the question.',
};

function fail(message: string): never {
  process.stderr.write(`nl2charts-host-lane: ${message}\n`);
  process.exit(1);
}

function loadFixture(): LaneFixture {
  const raw = readFileSync(repoRoot(FIXTURE_PATH), 'utf8');
  return JSON.parse(raw) as LaneFixture;
}

function openDatabase(fixture: LaneFixture): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  for (const statement of fixture.setup) db.exec(statement);
  return db;
}

function rowsOf(db: DatabaseSync, sql: string): SqlRows {
  try {
    const statement = db.prepare(sql);
    const rows = statement.all() as Record<string, unknown>[];
    return { ok: true, rows: rows.map((row) => Object.values(row)) };
  } catch {
    return { ok: false };
  }
}

function cellKey(value: unknown): string {
  return typeof value === 'bigint' ? value.toString() : JSON.stringify(value);
}

function judge(db: DatabaseSync, sql: string, goldRows: readonly (readonly unknown[])[]): Verdict {
  if (sql.trim() === '') return 'execution';
  const result = rowsOf(db, sql);
  if (!result.ok) return 'execution';
  if (result.rows.length === 0 || goldRows.length === 0) {
    return result.rows.length === goldRows.length ? 'match' : 'values';
  }
  const width = goldRows[0]?.length ?? 0;
  if (result.rows.some((row) => row.length !== width)) return 'column-count';
  const actual = result.rows.map((row) => row.map(cellKey).join('\u0001')).sort();
  const expected = goldRows.map((row) => row.map(cellKey).join('\u0001')).sort();
  return actual.length === expected.length && actual.every((value, index) => value === expected[index])
    ? 'match'
    : 'values';
}

function scriptedProvider(entries: readonly LaneEntry[]): LlmProvider {
  return {
    id: 'scripted',
    model: 'scripted',
    async complete(request) {
      const firstUser = request.messages.find((message) => message.role === 'user');
      const text = firstUser?.content ?? '';
      const entry = entries.find((candidate) => text.includes(candidate.question));
      if (entry === undefined) throw new Error('scripted provider: the request names no fixture question');
      const repair = request.messages.length > 2;
      const carriesRule = request.messages.some((message) => message.content.includes(HOST_RULE_STATEMENT));
      const statement = repair && carriesRule ? entry.goldSql : entry.wrongSql;
      return { text: `\`\`\`sql\n${statement}\n\`\`\``, model: 'scripted' };
    },
  };
}

async function hostRepair(options: {
  readonly provider: LlmProvider;
  readonly db: DatabaseSync;
  readonly schema: readonly SchemaTable[];
  readonly question: string;
  readonly firstSql: string;
  readonly verdict: 'values' | 'column-count';
  readonly goldRows: readonly (readonly unknown[])[];
  readonly pack?: string;
}): Promise<boolean> {
  const built = buildAskMessages({ question: options.question, schema: options.schema, linking: false });
  const memory = options.pack?.trim() ?? '';
  const feedback = FEEDBACK[options.verdict];
  const user = memory.length === 0 ? feedback : `${feedback}\n\n${memory}`;
  const messages: LlmMessage[] = [
    ...built.messages,
    { role: 'assistant', content: options.firstSql },
    { role: 'user', content: user },
  ];
  const reply = await options.provider.complete({ messages, temperature: 0 });
  const statement = readStatement(reply.text).sql;
  return judge(options.db, statement, options.goldRows) === 'match';
}

/** Teach the house convention from two corrections, distil, and return the active rule count. */
async function teach(mg: Microglia, fixture: LaneFixture): Promise<number> {
  for (const entry of fixture.teaching) {
    const task = mg.openTask({ taskId: entry.id, taskType: fixture.task });
    const run = task.begin({
      attempt: 1,
      input: { question: entry.question, domain: fixture.domain, intent: fixture.intent },
      model: 'scripted',
      promptVersion: PROMPT_VERSION,
      domainPack: 'nl2charts-host-lane',
    });
    await run.complete({ sql: entry.wrongSql });
    await run.edit({ sql: entry.goldSql }, { note: 'house convention' });
    await task.complete({ status: 'accepted' });
  }
  await mg.distill({ generalize: true });
  const items = await mg.store.listKnowledge({ namespace: NAMESPACE, status: 'all' });
  return items.filter((item) => item.kind === 'constraint' && item.statement === HOST_RULE_STATEMENT).length;
}

async function evaluate(fixture: LaneFixture): Promise<{
  readonly cases: readonly HostLaneCase[];
  readonly rules: number;
}> {
  const store = await EmbeddedMemory.open(new MemoryJournal());
  const mg = await openMicroglia({
    app: 'nl2charts-host-lane',
    namespace: NAMESPACE,
    store,
    interpreter: hostRuleInterpreter,
    clock: fixedClock(1_700_000_000_000),
  });
  try {
    const rules = await teach(mg, fixture);
    if (rules < 1) fail('teaching distilled no rule; the lane has nothing to recall');
    const probe = await mg.recall({
      task: fixture.task,
      text: 'What was the revenue?',
      scope: { domain: fixture.domain, intent: fixture.intent },
    });
    if (!probe.rendered.includes(HOST_RULE_STATEMENT)) {
      fail('the distilled rule does not render in a probe recall; the fixture cannot measure a pack');
    }
    const db = openDatabase(fixture);
    const provider = scriptedProvider(fixture.cases);
    const scopeOf = (question: string): { domain: string; intent: string } | undefined =>
      fixture.cases.some((entry) => entry.question === question)
        ? { domain: fixture.domain, intent: fixture.intent }
        : undefined;
    const results: HostLaneCase[] = [];
    for (const entry of fixture.cases) {
      const gold = rowsOf(db, entry.goldSql);
      if (!gold.ok) fail(`gold statement for ${entry.id} does not execute`);
      const control = createPipeline({ provider, maxRepairs: 0, linking: false });
      const controlFirst = await control.ask({ question: entry.question, schema: fixture.schema });
      const controlVerdict = judge(db, controlFirst.sql, gold.rows);
      let controlPassed = controlVerdict === 'match';
      if (!controlPassed && (controlVerdict === 'values' || controlVerdict === 'column-count')) {
        controlPassed = await hostRepair({
          provider,
          db,
          schema: fixture.schema,
          question: entry.question,
          firstSql: controlFirst.sql,
          verdict: controlVerdict,
          goldRows: gold.rows,
        });
      }
      const connector = createHostConnector({
        microglia: mg,
        task: fixture.task,
        model: 'scripted',
        promptVersion: PROMPT_VERSION,
        domainPack: 'nl2charts-host-lane',
        scopeOf,
      });
      const memory = createPipeline({
        provider,
        maxRepairs: 0,
        linking: false,
        observability: connector.observability,
        onTraceStart: connector.onTraceStart,
        recallOnFailure: connector.recallOnFailure,
      });
      const memoryFirst = await memory.ask({ question: entry.question, schema: fixture.schema });
      const traceId = memoryFirst.traceId ?? '';
      if (traceId === '') fail(`${entry.id}: the memory arm allocated no trace id`);
      await connector.record(traceId, { sql: memoryFirst.sql });
      const memoryVerdict = judge(db, memoryFirst.sql, gold.rows);
      let memoryPassed = memoryVerdict === 'match';
      let repairs = 0;
      let packs = 0;
      if (!memoryPassed && (memoryVerdict === 'values' || memoryVerdict === 'column-count')) {
        repairs = 1;
        await connector.rate(traceId, 'down', [memoryVerdict]);
        const pack = await connector.recallForReason(traceId, memoryVerdict, entry.question);
        if (pack !== undefined) packs = 1;
        memoryPassed = await hostRepair({
          provider,
          db,
          schema: fixture.schema,
          question: entry.question,
          firstSql: memoryFirst.sql,
          verdict: memoryVerdict,
          goldRows: gold.rows,
          ...(pack === undefined ? {} : { pack }),
        });
      }
      results.push({ id: entry.id, controlPassed, memoryPassed, repairs, packs });
    }
    db.close();
    return { cases: results, rules };
  } finally {
    await mg.close();
  }
}

function packageVersionOf(name: string, fromPackageJson: string): string {
  const require = createRequire(fromPackageJson);
  const entry = require.resolve(name);
  const manifestPath = join(dirname(entry), '..', 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: unknown };
  if (typeof manifest.version !== 'string') throw new Error(`${name} has no version in ${manifestPath}`);
  return manifest.version;
}

function microgliaVersion(): string {
  const manifest = JSON.parse(readFileSync(repoRoot('packages/microglia/package.json'), 'utf8')) as {
    version?: unknown;
  };
  if (typeof manifest.version !== 'string') throw new Error('packages/microglia/package.json has no version');
  return manifest.version;
}

function buildRecord(fixture: LaneFixture, cases: readonly HostLaneCase[], rules: number): HostLaneRecord {
  const record = buildHostLaneRecord({
    mode: 'seam',
    claim: 'seam verification with a scripted provider; zero model calls; no accuracy claim',
    dependency: {
      host: { name: HOST_PACKAGE, version: packageVersionOf(HOST_PACKAGE, repoRoot('package.json')) },
      microglia: { name: MICROGLIA_PACKAGE, version: microgliaVersion(), resolution: 'workspace' },
    },
    teaching: { cases: fixture.teaching.length, rules, rule: HOST_RULE_STATEMENT },
    cases,
    modelCalls: 0,
    cny: 0,
  });
  if (record.paired.controlPassed !== 0 || record.paired.memoryPassed !== record.paired.cases) {
    fail('the seam check expects control 0 passed and memory every case passed');
  }
  if (cases.some((entry) => entry.repairs !== 1 || entry.packs !== 1)) {
    fail('every seam case must take one host repair and receive one recalled pack');
  }
  return record;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const write = argv.includes('--write');
  if (check && write) fail('--write and --check are exclusive');
  if (!check && !write) fail('name --write or --check');
  const fixture = loadFixture();
  const { cases, rules } = await evaluate(fixture);
  const record = buildRecord(fixture, cases, rules);
  const text = `${JSON.stringify(record, null, 2)}\n`;
  const line = hostLaneLine(record);
  if (write) {
    writeFileSync(repoRoot(RECORD_PATH), text, 'utf8');
    process.stdout.write(`${line}\n[nl2charts-host-lane] wrote ${RECORD_PATH}\n`);
    return;
  }
  const stored = readFileSync(repoRoot(RECORD_PATH), 'utf8');
  if (stored !== text) {
    fail(`${RECORD_PATH} does not recompute to itself: rebuild it with --write and read the diff as the change`);
  }
  process.stdout.write(`${line}\n[nl2charts-host-lane] ${RECORD_PATH}: the record recomputes to itself\n`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

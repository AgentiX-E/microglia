/**
 * Memory LoCoMo premise-rescue command: paid probe, offline gate derivation and replay.
 *
 *   pnpm eval:memory-locomo-premise-rescue -- --run --record poc-memory-locomo-premise-rescue-probe-r404 --write
 *   pnpm eval:memory-locomo-premise-rescue -- --check-probe --record poc-memory-locomo-premise-rescue-probe-r404
 *   pnpm eval:memory-locomo-premise-rescue -- --derive
 *   pnpm eval:memory-locomo-premise-rescue -- --check --record poc-memory-locomo-premise-rescue-gate-r404
 *
 * `--run` needs DEEPSEEK_API_KEY and the official LoCoMo full fixture at `POC_LPRES_LOCOMO_FIXTURE`;
 * it reads the committed R392 window record (`POC_LPRES_RECORD`) and the R401 premise-check fixture
 * (`POC_LPRES_PARENT`), sends one rescue prompt for every row the R401 check labelled UNSUPPORTED
 * under both ceilings, and writes the raw probe record. `--check-probe` recomputes every prompt
 * digest, label and total from the stored replies without a network call. `--derive` joins the raw
 * probe record with the R401 gate fixture and writes the rescue gate fixture; `--check` recomputes
 * the gate record byte for byte from that fixture.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bandOf, billOf } from '../cost.js';
import { CNY_PER_USD, dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import {
  PREMISE_RESCUE_CONFIG,
  PREMISE_RESCUE_METRIC,
  PREMISE_RESCUE_PROBE_SCHEMA,
  PREMISE_RESCUE_SCHEMA,
  buildMemoryPremiseRescueGate,
  buildPremiseRescuePrompt,
  buildPremiseRescueProbeRecord,
  checkMemoryPremiseRescueGate,
  memoryPremiseRescueLines,
  parsePremiseCheckLabel,
  premiseRescueWorstCaseCny,
  rescueEvidence,
  type MemoryPremiseRescueRecord,
  type PremiseRescueInput,
  type PremiseRescueProbeRecord,
  type PremiseRescueRow,
  type PremiseRescueSource,
} from '../memory-locomo-premise-rescue.js';
import { premiseProbeTotals, type PremiseProbeItem } from '../memory-locomo-premise-check.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR = process.env['POC_LPRES_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_LPRES_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-premise-rescue-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-rescue-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const PARENT_FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-check-gate.json';
const PARENT_RECORD_REL = 'eval/results/poc-memory-locomo-premise-check-r401.json';
const PROBE_NAME = 'poc-memory-locomo-premise-rescue-probe-r404';
const RECORD_NAME = 'poc-memory-locomo-premise-rescue-gate-r404';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Committed R401 LoCoMo premise-check gate fixture and record (667 attribution-flagged rows, 575 UNSUPPORTED).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
  'Adversarial correctness is the official locomoItemMetric category-5 phrase test (no information available / not mentioned).',
];

const NOTES = [
  'The probe sends one rescue prompt per row the R401 premise check labelled UNSUPPORTED and stores the raw replies; the gate releases the R401 abstention exactly when the rescue reply parses SUPPORTED.',
  'Every prompt digest, label and total recomputes from the stored replies; the gate fixture and record recompute byte for byte from their inputs.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-premise-rescue] ${message}\n`);
  process.exit(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    fail(`cannot read ${name} at ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    fail(`${name} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type RescueTask = {
  readonly id: string;
  readonly category: 1 | 2 | 3 | 4 | 5;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly prompt: string;
};

type ParentRow = {
  readonly id: string;
  readonly category: number;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly label: string;
};

function readParent(): { readonly text: string; readonly rows: readonly ParentRow[] } {
  const path = (process.env['POC_LPRES_PARENT'] ?? '').trim() || join(ROOT, PARENT_FIXTURE_REL);
  const text = readText(path, 'R401 premise-check fixture');
  const parsed = parseJson(text, 'R401 premise-check fixture');
  if (!isRecord(parsed) || parsed['schema'] !== 'microglia.memory-locomo-premise-check/1' || !Array.isArray(parsed['rows'])) {
    fail('R401 premise-check fixture must carry schema microglia.memory-locomo-premise-check/1 and rows');
  }
  const rows: ParentRow[] = [];
  for (const raw of parsed['rows'] as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['correctBefore'] !== 'boolean' ||
      typeof raw['label'] !== 'string'
    ) {
      fail('R401 premise-check row is malformed');
    }
    rows.push({
      id: raw['id'],
      category: raw['category'],
      adversarial: raw['adversarial'],
      correctBefore: raw['correctBefore'],
      label: raw['label'],
    });
  }
  return { text, rows };
}

function readSourceRecord(): { readonly text: string; readonly parsed: unknown; readonly path: string } {
  const path = (process.env['POC_LPRES_RECORD'] ?? '').trim() || join(ROOT, RECORD_REL);
  const text = readText(path, 'R392 window record');
  return { text, parsed: parseJson(text, 'R392 window record'), path: RECORD_REL };
}

function readParentRecord(): { readonly text: string } {
  const path = (process.env['POC_LPRES_PARENT_RECORD'] ?? '').trim() || join(ROOT, PARENT_RECORD_REL);
  return { text: readText(path, 'R401 premise-check record') };
}

function readFullFixture(): { readonly text: string; readonly parsed: unknown } {
  const path = (process.env['POC_LPRES_LOCOMO_FIXTURE'] ?? '').trim();
  if (path === '') fail('POC_LPRES_LOCOMO_FIXTURE must name the official LoCoMo full fixture');
  const text = readText(path, 'LoCoMo full fixture');
  return { text, parsed: parseJson(text, 'LoCoMo full fixture') };
}

function rescueTasks(parent: readonly ParentRow[], record: unknown, conversations: unknown): readonly RescueTask[] {
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R392 window record must carry items');
  const qaById = new Map<string, { readonly qa: Record<string, unknown>; readonly speakers: readonly string[] }>();
  for (const conversation of conversations) {
    if (
      !isRecord(conversation) ||
      typeof conversation['sample_id'] !== 'string' ||
      !Array.isArray(conversation['qa']) ||
      !isRecord(conversation['conversation'])
    ) {
      fail('LoCoMo conversation must carry sample_id, conversation and qa');
    }
    const conv = conversation['conversation'];
    const speakers = [conv['speaker_a'], conv['speaker_b']].filter((name): name is string => typeof name === 'string');
    if (speakers.length !== 2) fail(`conversation ${conversation['sample_id']} must name two speakers`);
    for (const [index, qa] of (conversation['qa'] as unknown[]).entries()) {
      if (!isRecord(qa)) fail('LoCoMo qa entry must be an object');
      qaById.set(`${conversation['sample_id']}:q${String(index)}`, { qa, speakers });
    }
  }
  const packs = new Map<string, string>();
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string' || !isRecord(raw['pack'])) {
      fail('R392 item must carry an id and a pack');
    }
    const rendered = raw['pack']['rendered'];
    if (typeof rendered !== 'string') fail(`task ${raw['id']} has no rendered pack`);
    packs.set(raw['id'], rendered);
  }
  const tasks: RescueTask[] = [];
  for (const row of parent) {
    if (row.label !== 'unsupported') continue;
    const entry = qaById.get(row.id);
    if (entry === undefined) fail(`R401 fixture names a question the official fixture does not carry: ${row.id}`);
    const rendered = packs.get(row.id);
    if (rendered === undefined) fail(`R392 record is missing the pack for ${row.id}`);
    const question = entry.qa['question'];
    if (typeof question !== 'string') fail(`task ${row.id} has no question string`);
    const evidence = rescueEvidence(rendered, question, entry.speakers);
    tasks.push({
      id: row.id,
      category: row.category as 1 | 2 | 3 | 4 | 5,
      adversarial: row.adversarial,
      correctBefore: row.correctBefore,
      prompt: buildPremiseRescuePrompt(question, evidence, entry.speakers),
    });
  }
  return tasks;
}

async function run(recordName: string, write: boolean): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const model = flag('--model') || 'deepseek-flash';
  const ceilingCalls = Number(flag('--ceiling-calls') || '700');
  const ceilingCny = Number(flag('--ceiling-cny') || '2');
  const deadlineMin = Number(flag('--deadline-min') || '15');
  const parent = readParent();
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  const tasks = rescueTasks(parent.rows, sourceRecord.parsed, fixture.parsed);
  const apiKey = dispatchCredential(process.env);
  const client = new LlmClient({
    apiKey,
    model,
    maxCalls: ceilingCalls,
    thinking: 'off',
    deadline: Date.now() + deadlineMin * 60_000,
  });
  const items: PremiseProbeItem[] = [];
  let stop: PremiseRescueProbeRecord['stop'] = 'completed';
  const wave = 4;
  for (let start = 0; start < tasks.length && stop === 'completed'; start += wave) {
    const batch = tasks.slice(start, start + wave);
    const spentCny = billOf(client.usage, model).usd * CNY_PER_USD;
    const worst = batch.reduce((sum, task) => sum + premiseRescueWorstCaseCny(task.prompt.length, model), 0);
    if (spentCny + worst > ceilingCny) {
      stop = 'cost-ceiling';
      break;
    }
    if (client.stats.calls + batch.length > ceilingCalls) {
      stop = 'call-ceiling';
      break;
    }
    const replies = await Promise.all(
      batch.map(async (task) => client.chat(task.prompt, PREMISE_RESCUE_CONFIG.maxOutputTokens)),
    );
    for (const [index, task] of batch.entries()) {
      const reply = replies[index]!;
      items.push({
        id: task.id,
        promptSha256: sha256Hex(task.prompt),
        promptChars: task.prompt.length,
        reply: reply.text,
        label: parsePremiseCheckLabel(reply.text),
        usage: {
          promptTokens: reply.promptTokens,
          cachedTokens: reply.cachedTokens,
          completionTokens: reply.completionTokens,
        },
        band: bandOf(new Date()),
        calls: reply.attempts,
      });
    }
  }
  const record = buildPremiseRescueProbeRecord({
    config: PREMISE_RESCUE_CONFIG,
    model,
    source: { path: RECORD_REL, sha256: sha256Hex(sourceRecord.text) },
    parent: { path: PARENT_FIXTURE_REL, sha256: sha256Hex(parent.text), rows: parent.rows.length },
    fixture: { path: 'locomo-full.json', sha256: sha256Hex(fixture.text), tasks: 1986 },
    ceiling: { calls: ceilingCalls, cny: ceilingCny },
    planned: tasks.length,
    stop,
    items,
  });
  process.stdout.write(
    `[memory-locomo-premise-rescue-probe] planned=${String(tasks.length)} dispatched=${String(record.dispatched)} stop=${record.stop} calls=${String(record.totals.calls)} cny=${record.totals.cny.toFixed(4)} supported=${String(record.totals.supported)} unsupported=${String(record.totals.unsupported)} unparsed=${String(record.totals.unparsed)}\n`,
  );
  if (write) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${recordName}.json\n`);
  }
}

function checkProbe(recordName: string): void {
  const recordText = readText(join(RESULT_DIR, `${recordName}.json`), 'probe record');
  const record = parseJson(recordText, 'probe record') as PremiseRescueProbeRecord;
  if (record.schema !== PREMISE_RESCUE_PROBE_SCHEMA) fail(`probe schema mismatch: ${String(record.schema)}`);
  const parent = readParent();
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  if (record.source.sha256 !== sha256Hex(sourceRecord.text)) fail('probe source record digest drifted');
  if (record.parent.sha256 !== sha256Hex(parent.text)) fail('probe parent fixture digest drifted');
  if (record.fixture.sha256 !== sha256Hex(fixture.text)) fail('probe fixture digest drifted');
  const tasks = new Map(rescueTasks(parent.rows, sourceRecord.parsed, fixture.parsed).map((task) => [task.id, task]));
  if (tasks.size !== record.planned) fail('probe planned count drifted');
  for (const item of record.items) {
    const task = tasks.get(item.id);
    if (task === undefined) fail(`probe item ${item.id} is not UNSUPPORTED in the R401 fixture`);
    if (sha256Hex(task.prompt) !== item.promptSha256 || task.prompt.length !== item.promptChars) {
      fail(`probe prompt digest drifted for ${item.id}`);
    }
    if (parsePremiseCheckLabel(item.reply) !== item.label) fail(`probe label drifted for ${item.id}`);
  }
  const totals = premiseProbeTotals(record.items, record.model);
  if (JSON.stringify(totals) !== JSON.stringify(record.totals)) fail('probe totals do not recompute');
  process.stdout.write(
    `[memory-locomo-premise-rescue-probe] replay ok dispatched=${String(record.dispatched)} calls=${String(totals.calls)} cny=${totals.cny.toFixed(4)} supported=${String(totals.supported)} unsupported=${String(totals.unsupported)} unparsed=${String(totals.unparsed)}\n`,
  );
}

function derive(): void {
  const probePath = (process.env['POC_LPRES_PROBE'] ?? '').trim() || join(ROOT, 'eval/results', `${PROBE_NAME}.json`);
  const probeText = readText(probePath, 'probe record');
  const probe = parseJson(probeText, 'probe record') as PremiseRescueProbeRecord;
  if (probe.schema !== PREMISE_RESCUE_PROBE_SCHEMA) fail('probe schema mismatch');
  const parent = readParent();
  const parentRecord = readParentRecord();
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  if (probe.source.sha256 !== sha256Hex(sourceRecord.text)) fail('probe source record digest drifted');
  if (probe.parent.sha256 !== sha256Hex(parent.text)) fail('probe parent fixture digest drifted');
  if (probe.fixture.sha256 !== sha256Hex(fixture.text)) fail('probe fixture digest drifted');
  const tasks = rescueTasks(parent.rows, sourceRecord.parsed, fixture.parsed);
  const byId = new Map(probe.items.map((item) => [item.id, item]));
  if (probe.items.length !== tasks.length) fail('probe item count does not match the rescue rows');
  const rows: PremiseRescueRow[] = tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) fail(`probe record is missing rescue row ${task.id}`);
    return {
      id: task.id,
      category: task.category,
      adversarial: task.adversarial,
      correctBefore: task.correctBefore,
      label: parsePremiseCheckLabel(item.reply),
    };
  });
  const totals = premiseProbeTotals(probe.items, probe.model);
  if (JSON.stringify(totals) !== JSON.stringify(probe.totals)) fail('probe totals do not recompute');
  const sources: PremiseRescueSource[] = [
    {
      arm: PREMISE_RESCUE_CONFIG.arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(sourceRecord.text),
      parentCheckRecord: PARENT_RECORD_REL,
      parentCheckRecordSha256: sha256Hex(parentRecord.text),
      parentFixture: PARENT_FIXTURE_REL,
      parentFixtureSha256: sha256Hex(parent.text),
      probe: `eval/results/${PROBE_NAME}.json`,
      probeSha256: sha256Hex(probeText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixture.text),
      derivedBy: 'pnpm eval:memory-locomo-premise-rescue -- --derive',
    },
  ];
  const probeCost = {
    calls: totals.calls,
    promptTokens: totals.promptTokens,
    cachedTokens: totals.cachedTokens,
    completionTokens: totals.completionTokens,
    usd: totals.usd,
    cny: totals.cny,
  };
  const payload = { config: PREMISE_RESCUE_CONFIG, sources, probe: probeCost, rows };
  const next = {
    schema: PREMISE_RESCUE_SCHEMA,
    metric: PREMISE_RESCUE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function gateInput(text: string): PremiseRescueInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PREMISE_RESCUE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PREMISE_RESCUE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PremiseRescueInput, 'source'>),
    source: { path: FIXTURE_REL, sha256: sha256Hex(text) },
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  if (has('--derive')) {
    derive();
    return;
  }
  if (has('--check-probe')) {
    checkProbe(flag('--record') || PROBE_NAME);
    return;
  }
  if (has('--run')) {
    run(flag('--record') || PROBE_NAME, has('--write')).catch((error: unknown) => {
      fail(error instanceof Error ? error.message : String(error));
    });
    return;
  }
  const recordName = flag('--record') || RECORD_NAME;
  const fixtureText = readText(FIXTURE, 'fixture');
  const input = gateInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryPremiseRescueRecord;
    checkMemoryPremiseRescueGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPremiseRescueLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPremiseRescueGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPremiseRescueLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

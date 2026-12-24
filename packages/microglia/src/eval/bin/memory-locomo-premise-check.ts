/**
 * Memory LoCoMo premise-check command: paid probe, offline gate derivation and replay.
 *
 *   pnpm eval:memory-locomo-premise-check -- --run --record poc-memory-locomo-premise-probe-r401 --write
 *   pnpm eval:memory-locomo-premise-check -- --check-probe --record poc-memory-locomo-premise-probe-r401
 *   pnpm eval:memory-locomo-premise-check -- --derive
 *   pnpm eval:memory-locomo-premise-check -- --check --record poc-memory-locomo-premise-check-r401
 *
 * `--run` needs DEEPSEEK_API_KEY and the official LoCoMo full fixture at `POC_LPCHK_LOCOMO_FIXTURE`;
 * it reads the committed R392 window record (`POC_LPCHK_RECORD`), sends one check prompt per
 * attribution-flagged row under both ceilings, and writes the raw probe record. `--check-probe`
 * recomputes every prompt digest, label and total from the stored replies without a network call.
 * `--derive` joins the raw probe record with the R392 record (`POC_LPCHK_PROBE`) and writes the
 * gate fixture; `--check` recomputes the gate record byte for byte from that fixture.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bandOf, billOf } from '../cost.js';
import { CNY_PER_USD, DISPATCH_CREDENTIAL_NAME, dispatchCredential } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import {
  PREMISE_CHECK_CONFIG,
  PREMISE_CHECK_METRIC,
  PREMISE_CHECK_SCHEMA,
  buildMemoryPremiseCheckGate,
  buildPremiseCheckPrompt,
  buildPremiseProbeRecord,
  checkMemoryPremiseCheckGate,
  memoryPremiseCheckLines,
  parsePremiseCheckLabel,
  premiseCheckEvidence,
  premiseCheckWorstCaseCny,
  premiseProbeTotals,
  type MemoryPremiseCheckRecord,
  type PremiseCheckInput,
  type PremiseCheckRow,
  type PremiseCheckSource,
  type PremiseProbeItem,
  type PremiseProbeRecord,
} from '../memory-locomo-premise-check.js';
import { locomoPremiseFeatures } from '../memory-locomo-premise-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR = process.env['POC_LPCHK_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE = process.env['POC_LPCHK_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-premise-check-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-premise-check-gate.json';
const RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-window-r392.json';
const RECORD_NAME = 'poc-memory-locomo-premise-check-r401';
const PROBE_NAME = 'poc-memory-locomo-premise-probe-r401';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed full-split record of the R392 LoCoMo window arm (eval/results/poc-memory-lane-full-locomo-window-r392.json).',
  'Committed raw probe record of the R401 premise check (eval/results/poc-memory-locomo-premise-probe-r401.json).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
  'Adversarial correctness is the official locomoItemMetric category-5 phrase test (no information available / not mentioned).',
];

const NOTES = [
  'The probe sends one check prompt per row flagged by the R399 attribution rule and stores the raw replies; the gate prices UNSUPPORTED as an abstain decision against the recorded R392 replies.',
  'Every prompt digest, label and total recomputes from the stored replies; the gate fixture and record recompute byte for byte from their inputs.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-premise-check] ${message}\n`);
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
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

type FlaggedTask = {
  readonly id: string;
  readonly category: 1 | 2 | 3 | 4 | 5;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly prompt: string;
};

type LocomoRecordItem = {
  readonly id: string;
  readonly pack?: { readonly rendered?: unknown };
  readonly answer?: { readonly reply?: unknown };
  readonly correct?: unknown;
};

function flaggedTasks(record: unknown, conversations: unknown): readonly FlaggedTask[] {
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
  const tasks: FlaggedTask[] = [];
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('R392 item must carry an id');
    const item = raw as LocomoRecordItem & { readonly id: string };
    const entry = qaById.get(item.id);
    if (entry === undefined) fail(`R392 record names a question the fixture does not carry: ${item.id}`);
    const { qa, speakers } = entry;
    const question = qa['question'];
    const category = qa['category'];
    if (typeof question !== 'string' || typeof category !== 'number' || ![1, 2, 3, 4, 5].includes(category)) {
      fail(`task ${item.id} has no question or category 1..5`);
    }
    const rendered = item.pack?.rendered;
    if (typeof rendered !== 'string') fail(`task ${item.id} has no rendered pack`);
    const reply = item.answer?.reply;
    if (typeof reply !== 'string') fail(`task ${item.id} has no recorded reply`);
    if (typeof item.correct !== 'boolean') fail(`task ${item.id} has no boolean correctness`);
    const adversarialAnswer = typeof qa['adversarial_answer'] === 'string' ? qa['adversarial_answer'] : undefined;
    const features = locomoPremiseFeatures(rendered, question, reply, speakers, adversarialAnswer);
    if (!(features.namedSpeaker && features.subjectMismatch)) continue;
    const evidence = premiseCheckEvidence(rendered, question, speakers);
    tasks.push({
      id: item.id,
      category: category as 1 | 2 | 3 | 4 | 5,
      adversarial: category === 5,
      correctBefore: item.correct,
      prompt: buildPremiseCheckPrompt(question, evidence),
    });
  }
  return tasks;
}

function readSourceRecord(): { readonly text: string; readonly parsed: unknown; readonly path: string } {
  const path = (process.env['POC_LPCHK_RECORD'] ?? '').trim() || join(ROOT, RECORD_REL);
  const text = readText(path, 'R392 window record');
  return { text, parsed: parseJson(text, 'R392 window record'), path: RECORD_REL };
}

function readFullFixture(): { readonly text: string; readonly parsed: unknown } {
  const path = (process.env['POC_LPCHK_LOCOMO_FIXTURE'] ?? '').trim();
  if (path === '') fail('POC_LPCHK_LOCOMO_FIXTURE must name the official LoCoMo full fixture');
  const text = readText(path, 'LoCoMo full fixture');
  return { text, parsed: parseJson(text, 'LoCoMo full fixture') };
}

async function run(recordName: string, write: boolean): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const model = flag('--model') || 'deepseek-flash';
  const ceilingCalls = Number(flag('--ceiling-calls') || '1600');
  const ceilingCny = Number(flag('--ceiling-cny') || '3');
  const deadlineMin = Number(flag('--deadline-min') || '20');
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  const tasks = flaggedTasks(sourceRecord.parsed, fixture.parsed);
  const apiKey = dispatchCredential(process.env);
  const client = new LlmClient({
    apiKey,
    model,
    maxCalls: ceilingCalls,
    thinking: 'off',
    deadline: Date.now() + deadlineMin * 60_000,
  });
  const items: PremiseProbeItem[] = [];
  let stop: PremiseProbeRecord['stop'] = 'completed';
  const wave = 4;
  for (let start = 0; start < tasks.length && stop === 'completed'; start += wave) {
    const batch = tasks.slice(start, start + wave);
    const spentCny = billOf(client.usage, model).usd * CNY_PER_USD;
    const worst = batch.reduce((sum, task) => sum + premiseCheckWorstCaseCny(task.prompt.length, model), 0);
    if (spentCny + worst > ceilingCny) {
      stop = 'cost-ceiling';
      break;
    }
    if (client.stats.calls + batch.length > ceilingCalls) {
      stop = 'call-ceiling';
      break;
    }
    const replies = await Promise.all(
      batch.map(async (task) => client.chat(task.prompt, PREMISE_CHECK_CONFIG.maxOutputTokens)),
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
  const record = buildPremiseProbeRecord({
    config: PREMISE_CHECK_CONFIG,
    model,
    source: { path: RECORD_REL, sha256: sha256Hex(sourceRecord.text) },
    fixture: { path: 'locomo-full.json', sha256: sha256Hex(fixture.text), tasks: 1986 },
    ceiling: { calls: ceilingCalls, cny: ceilingCny },
    planned: tasks.length,
    stop,
    items,
  });
  process.stdout.write(
    `[memory-loco-premise-probe] planned=${String(tasks.length)} dispatched=${String(record.dispatched)} stop=${record.stop} calls=${String(record.totals.calls)} cny=${record.totals.cny.toFixed(4)} supported=${String(record.totals.supported)} unsupported=${String(record.totals.unsupported)} unparsed=${String(record.totals.unparsed)}\n`,
  );
  if (write) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${recordName}.json\n`);
  }
}

function checkProbe(recordName: string): void {
  const recordText = readText(join(RESULT_DIR, `${recordName}.json`), 'probe record');
  const record = parseJson(recordText, 'probe record') as PremiseProbeRecord;
  if (record.schema !== 'microglia.memory-locomo-premise-probe/1') {
    fail(`probe schema mismatch: ${String(record.schema)}`);
  }
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  if (record.source.sha256 !== sha256Hex(sourceRecord.text)) fail('probe source record digest drifted');
  if (record.fixture.sha256 !== sha256Hex(fixture.text)) fail('probe fixture digest drifted');
  const tasks = new Map(flaggedTasks(sourceRecord.parsed, fixture.parsed).map((task) => [task.id, task]));
  if (tasks.size !== record.planned) fail('probe planned count drifted');
  for (const item of record.items) {
    const task = tasks.get(item.id);
    if (task === undefined) fail(`probe item ${item.id} is not flagged by the R399 rule`);
    if (sha256Hex(task.prompt) !== item.promptSha256 || task.prompt.length !== item.promptChars) {
      fail(`probe prompt digest drifted for ${item.id}`);
    }
    if (parsePremiseCheckLabel(item.reply) !== item.label) fail(`probe label drifted for ${item.id}`);
  }
  const totals = premiseProbeTotals(record.items, record.model);
  if (JSON.stringify(totals) !== JSON.stringify(record.totals)) fail('probe totals do not recompute');
  process.stdout.write(
    `[memory-loco-premise-probe] replay ok dispatched=${String(record.dispatched)} calls=${String(totals.calls)} cny=${totals.cny.toFixed(4)} supported=${String(totals.supported)} unsupported=${String(totals.unsupported)} unparsed=${String(totals.unparsed)}\n`,
  );
}

function derive(): void {
  const probePath = (process.env['POC_LPCHK_PROBE'] ?? '').trim() || join(ROOT, 'eval/results', `${PROBE_NAME}.json`);
  const probeText = readText(probePath, 'probe record');
  const probe = parseJson(probeText, 'probe record') as PremiseProbeRecord;
  if (probe.schema !== 'microglia.memory-locomo-premise-probe/1') fail('probe schema mismatch');
  const sourceRecord = readSourceRecord();
  const fixture = readFullFixture();
  if (probe.source.sha256 !== sha256Hex(sourceRecord.text)) fail('probe source record digest drifted');
  if (probe.fixture.sha256 !== sha256Hex(fixture.text)) fail('probe fixture digest drifted');
  const tasks = flaggedTasks(sourceRecord.parsed, fixture.parsed);
  const byId = new Map(probe.items.map((item) => [item.id, item]));
  if (probe.items.length !== tasks.length) fail('probe item count does not match the flagged rows');
  const rows: PremiseCheckRow[] = tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) fail(`probe record is missing flagged row ${task.id}`);
    return {
      id: task.id,
      category: task.category,
      adversarial: task.adversarial,
      correctBefore: task.correctBefore,
      subjectMismatch: true,
      label: parsePremiseCheckLabel(item.reply),
    };
  });
  const totals = premiseProbeTotals(probe.items, probe.model);
  if (JSON.stringify(totals) !== JSON.stringify(probe.totals)) fail('probe totals do not recompute');
  const sources: PremiseCheckSource[] = [
    {
      arm: PREMISE_CHECK_CONFIG.arm,
      record: RECORD_REL,
      recordSha256: sha256Hex(sourceRecord.text),
      probe: `eval/results/${PROBE_NAME}.json`,
      probeSha256: sha256Hex(probeText),
      fixture: 'locomo-full.json',
      fixtureSha256: sha256Hex(fixture.text),
      derivedBy: 'pnpm eval:memory-locomo-premise-check -- --derive',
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
  const payload = { config: PREMISE_CHECK_CONFIG, sources, probe: probeCost, rows };
  const next = {
    schema: PREMISE_CHECK_SCHEMA,
    metric: PREMISE_CHECK_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function gateInput(text: string): PremiseCheckInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== PREMISE_CHECK_SCHEMA) {
    fail(`fixture schema mismatch: expected ${PREMISE_CHECK_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<PremiseCheckInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryPremiseCheckRecord;
    checkMemoryPremiseCheckGate(record, input, sha256Hex(fixtureText));
    for (const line of memoryPremiseCheckLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildMemoryPremiseCheckGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of memoryPremiseCheckLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

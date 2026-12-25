/**
 * Read-policy evidence-widened probe command: paid probe, offline derivation and replay.
 *
 *   pnpm eval:memory-locomo-read-policy-evidence-gate -- --run --record poc-memory-locomo-read-policy-evidence-probe-r422 --write
 *   pnpm eval:memory-locomo-read-policy-evidence-gate -- --check-probe --record poc-memory-locomo-read-policy-evidence-probe-r422
 *   pnpm eval:memory-locomo-read-policy-evidence-gate -- --derive
 *   pnpm eval:memory-locomo-read-policy-evidence-gate -- --record poc-memory-locomo-read-policy-evidence-gate-r422 --write
 *   pnpm eval:memory-locomo-read-policy-evidence-gate -- --check --record poc-memory-locomo-read-policy-evidence-gate-r422
 *
 * `--run` reads the R418 staged record, the R421 headroom fixture and the official LoCoMo full
 * fixture, sends the wider check (and, only after an UNSUPPORTED check, the wider rescue) for the
 * 434 abstained rows under the pre-registered call and CNY ceilings, and writes the raw probe
 * record. `--check-probe` recomputes every prompt digest, label and total from the stored replies.
 * `--derive` joins the raw probe with the two fixtures and writes the 667-row gate fixture.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bandOf, billOf } from '../cost.js';
import { CNY_PER_USD, dispatchCredential, worstCaseCallCny } from '../memory-lane-dispatch.js';
import { LlmClient } from '../model-client.js';
import {
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  parsePremiseRescueLabel,
} from '../../memory/premise-rescue.js';
import { locomoTasks, type LocomoTask } from '../memory-lane-adapters.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import {
  READ_POLICY_EVIDENCE_CONFIG,
  READ_POLICY_EVIDENCE_LIMITS,
  READ_POLICY_EVIDENCE_METRIC,
  READ_POLICY_EVIDENCE_PROBE_CONFIG,
  READ_POLICY_EVIDENCE_PROBE_METRIC,
  READ_POLICY_EVIDENCE_PROBE_SCHEMA,
  READ_POLICY_EVIDENCE_SCHEMA,
  buildReadPolicyEvidenceGate,
  buildReadPolicyEvidenceProbeRecord,
  checkReadPolicyEvidenceGate,
  readPolicyEvidenceGateLines,
  readPolicyEvidenceProbeLines,
  readPolicyEvidenceProbeTotals,
  selectWiderCheckEvidence,
  selectWiderRescueEvidence,
  type MemoryReadPolicyEvidenceRecord,
  type ReadPolicyEvidenceCategory,
  type ReadPolicyEvidenceInput,
  type ReadPolicyEvidenceLabel,
  type ReadPolicyEvidenceOutcome,
  type ReadPolicyEvidenceProbeItem,
  type ReadPolicyEvidenceProbeRecord,
  type ReadPolicyEvidenceRow,
  type ReadPolicyEvidenceSource,
} from '../memory-locomo-read-policy-evidence-gate.js';
import {
  READ_POLICY_HEADROOM_SCHEMA,
  type ReadPolicyHeadroomOutcome,
} from '../memory-locomo-read-policy-headroom-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_LPRE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_LPRE_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-policy-evidence-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-evidence-gate.json';
const R418_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-staged-r418.json';
const HEADROOM_FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-headroom-gate.json';
const LOCOMO_FIXTURE_REL = 'locomo-full.json';
const PROBE_NAME = 'poc-memory-locomo-read-policy-evidence-probe-r422';
const RECORD_NAME = 'poc-memory-locomo-read-policy-evidence-gate-r422';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed R418 full-split staged record of the default LoCoMo window arm with readPolicy=premise-rescue (eval/results/poc-memory-lane-full-locomo-staged-r418.json).',
  'Committed R421 evidence headroom fixture (667 flagged rows, 434 abstained probe rows, registered wider limits and ceilings).',
  'Product prompts memory/premise-rescue buildPremiseCheckPrompt and buildPremiseRescuePrompt with the wider evidence selection eval/memory-locomo-read-policy-evidence-gate (4 turns, 300 characters).',
];

const NOTES = [
  'The probe sends the wider check to the 434 abstained rows and the wider rescue only after an UNSUPPORTED check; the 233 staged released and outside rows keep their recorded decision.',
  'Every prompt digest, label and total recomputes from the stored replies; the gate recomputes byte for byte from its fixture.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-locomo-read-policy-evidence] ${message}\n`);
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
    fail(`cannot read ${name} at ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not valid JSON`);
  }
}

type Materials = {
  readonly locomoText: string;
  readonly recordText: string;
  readonly record: { readonly items: readonly Record<string, unknown>[] };
  readonly headroomText: string;
  readonly headroomRows: readonly { readonly id: string; readonly category: number; readonly adversarial: boolean; readonly baseCorrect: boolean; readonly outcome: string }[];
  readonly taskById: ReadonlyMap<string, LocomoTask>;
};

function loadMaterials(): Materials {
  const locomoPath = (process.env['POC_LPRE_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const recordPath = (process.env['POC_LPRE_RECORD'] ?? '').trim() || join(ROOT, R418_RECORD_REL);
  const recordText = readText(recordPath, 'R418 staged record');
  const headroomPath = (process.env['POC_LPRE_HEADROOM'] ?? '').trim() || join(ROOT, HEADROOM_FIXTURE_REL);
  const headroomText = readText(headroomPath, 'R421 headroom fixture');
  const locomo = parseJson(locomoText, 'LoCoMo full fixture');
  const record = parseJson(recordText, 'R418 staged record');
  const headroom = parseJson(headroomText, 'R421 headroom fixture');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R418 staged record must carry items');
  if (!isRecord(headroom) || headroom['schema'] !== READ_POLICY_HEADROOM_SCHEMA || !Array.isArray(headroom['rows'])) {
    fail(`R421 headroom fixture must carry schema ${READ_POLICY_HEADROOM_SCHEMA} and rows`);
  }
  const headroomRows: { id: string; category: number; adversarial: boolean; baseCorrect: boolean; outcome: string }[] = [];
  for (const raw of headroom['rows'] as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['category'] !== 'number' ||
      typeof raw['adversarial'] !== 'boolean' ||
      typeof raw['baseCorrect'] !== 'boolean' ||
      typeof raw['outcome'] !== 'string'
    ) {
      fail('R421 headroom row is malformed');
    }
    headroomRows.push({
      id: raw['id'],
      category: raw['category'],
      adversarial: raw['adversarial'],
      baseCorrect: raw['baseCorrect'],
      outcome: raw['outcome'],
    });
  }
  const taskById = new Map<string, LocomoTask>();
  for (const task of locomoTasks(locomo)) taskById.set(task.id, task);
  const items = (record['items'] as unknown[]).map((raw) => {
    if (!isRecord(raw)) fail('R418 item must be an object');
    return raw;
  });
  return { locomoText, recordText, record: { items }, headroomText, headroomRows, taskById };
}

function packById(materials: Materials): ReadonlyMap<string, string> {
  const packs = new Map<string, string>();
  for (const item of materials.record.items) {
    const id = item['id'];
    const pack = item['pack'];
    if (typeof id !== 'string' || !isRecord(pack) || typeof pack['rendered'] !== 'string') {
      fail('R418 item must carry an id and a rendered pack');
    }
    packs.set(id, pack['rendered']);
  }
  return packs;
}

type ProbeTask = {
  readonly id: string;
  readonly checkPrompt: string;
  readonly rescuePrompt: string;
};

function probeTasks(materials: Materials): readonly ProbeTask[] {
  const packs = packById(materials);
  const tasks: ProbeTask[] = [];
  for (const row of materials.headroomRows) {
    if (row.outcome !== 'abstained') continue;
    const task = materials.taskById.get(row.id);
    if (task === undefined) fail(`R421 fixture names a question the official fixture does not carry: ${row.id}`);
    const rendered = packs.get(row.id);
    if (rendered === undefined) fail(`R418 record is missing the pack for ${row.id}`);
    const speakers = [...new Set(task.history.map((message) => message.speaker))];
    const turns = locomoPackTurns(rendered);
    tasks.push({
      id: row.id,
      checkPrompt: buildPremiseCheckPrompt(
        task.question,
        selectWiderCheckEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS),
      ),
      rescuePrompt: buildPremiseRescuePrompt(
        task.question,
        selectWiderRescueEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS),
        speakers,
      ),
    });
  }
  if (tasks.length !== READ_POLICY_EVIDENCE_PROBE_CONFIG.probeRows) {
    fail(`expected ${String(READ_POLICY_EVIDENCE_PROBE_CONFIG.probeRows)} probe rows, found ${String(tasks.length)}`);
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
  const ceilingCalls = Number(flag('--ceiling-calls') || String(READ_POLICY_EVIDENCE_CONFIG.probeCeilingCalls));
  const ceilingCny = Number(flag('--ceiling-cny') || String(READ_POLICY_EVIDENCE_CONFIG.probeCeilingCny));
  const deadlineMin = Number(flag('--deadline-min') || '20');
  const materials = loadMaterials();
  const tasks = probeTasks(materials);
  const apiKey = dispatchCredential(process.env);
  const client = new LlmClient({
    apiKey,
    model,
    maxCalls: ceilingCalls,
    thinking: 'off',
    deadline: Date.now() + deadlineMin * 60_000,
  });
  const items: ReadPolicyEvidenceProbeItem[] = [];
  let stop: ReadPolicyEvidenceProbeRecord['stop'] = 'completed';
  const maxOutput = READ_POLICY_EVIDENCE_PROBE_CONFIG.maxOutputTokens;
  const pushItem = (id: string, stage: 'check' | 'rescue', prompt: string, reply: { text: string; promptTokens: number; cachedTokens: number; completionTokens: number; attempts: number }): void => {
    items.push({
      id,
      stage,
      promptSha256: sha256Hex(prompt),
      promptChars: prompt.length,
      reply: reply.text,
      label: parsePremiseRescueLabel(reply.text),
      usage: {
        promptTokens: reply.promptTokens,
        cachedTokens: reply.cachedTokens,
        completionTokens: reply.completionTokens,
      },
      band: bandOf(new Date()),
      calls: reply.attempts,
    });
  };
  const wave = 4;
  for (let start = 0; start < tasks.length && stop === 'completed'; start += wave) {
    const batch = tasks.slice(start, start + wave);
    const checkWorst = batch.reduce((sum, task) => sum + worstCaseCallCny(task.checkPrompt.length, maxOutput, model), 0);
    const spent = billOf(client.usage, model).usd * CNY_PER_USD;
    if (spent + checkWorst > ceilingCny) {
      stop = 'cost-ceiling';
      break;
    }
    if (client.stats.calls + batch.length > ceilingCalls) {
      stop = 'call-ceiling';
      break;
    }
    const checkReplies = await Promise.all(batch.map(async (task) => client.chat(task.checkPrompt, maxOutput)));
    const rescueTasks: { task: ProbeTask; index: number }[] = [];
    for (const [index, task] of batch.entries()) {
      const reply = checkReplies[index]!;
      pushItem(task.id, 'check', task.checkPrompt, reply);
      if (parsePremiseRescueLabel(reply.text) === 'unsupported') rescueTasks.push({ task, index });
    }
    if (rescueTasks.length > 0) {
      const rescueWorst = rescueTasks.reduce((sum, entry) => sum + worstCaseCallCny(entry.task.rescuePrompt.length, maxOutput, model), 0);
      const spentAfterCheck = billOf(client.usage, model).usd * CNY_PER_USD;
      if (spentAfterCheck + rescueWorst > ceilingCny) {
        stop = 'cost-ceiling';
        break;
      }
      if (client.stats.calls + rescueTasks.length > ceilingCalls) {
        stop = 'call-ceiling';
        break;
      }
      const rescueReplies = await Promise.all(rescueTasks.map(async (entry) => client.chat(entry.task.rescuePrompt, maxOutput)));
      for (const [position, entry] of rescueTasks.entries()) {
        pushItem(entry.task.id, 'rescue', entry.task.rescuePrompt, rescueReplies[position]!);
      }
    }
  }
  const record = buildReadPolicyEvidenceProbeRecord({
    config: READ_POLICY_EVIDENCE_PROBE_CONFIG,
    model,
    source: { path: R418_RECORD_REL, sha256: sha256Hex(materials.recordText) },
    parent: { path: HEADROOM_FIXTURE_REL, sha256: sha256Hex(materials.headroomText), rows: materials.headroomRows.length },
    fixture: { path: 'locomo-full.json', sha256: sha256Hex(materials.locomoText), tasks: READ_POLICY_EVIDENCE_PROBE_CONFIG.splitTasks },
    ceiling: { calls: ceilingCalls, cny: ceilingCny },
    planned: tasks.length,
    stop,
    items,
  });
  for (const line of readPolicyEvidenceProbeLines(record)) process.stdout.write(`${line}\n`);
  if (write) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`wrote ${recordName}.json\n`);
  }
}

function checkProbe(recordName: string): void {
  const recordText = readText(join(RESULT_DIR, `${recordName}.json`), 'probe record');
  const record = parseJson(recordText, 'probe record') as ReadPolicyEvidenceProbeRecord;
  if (!isRecord(record) || record.schema !== READ_POLICY_EVIDENCE_PROBE_SCHEMA) {
    fail(`probe schema mismatch: ${String(isRecord(record) ? record['schema'] : '')}`);
  }
  const materials = loadMaterials();
  if (record.source.sha256 !== sha256Hex(materials.recordText)) fail('probe source record digest drifted');
  if (record.parent.sha256 !== sha256Hex(materials.headroomText)) fail('probe parent fixture digest drifted');
  if (record.fixture.sha256 !== sha256Hex(materials.locomoText)) fail('probe fixture digest drifted');
  const tasks = new Map(probeTasks(materials).map((task) => [task.id, task]));
  if (record.planned !== tasks.size) fail('probe planned count drifted');
  const seen = new Set<string>();
  for (const item of record.items) {
    const task = tasks.get(item.id);
    if (task === undefined) fail(`probe item ${item.id} is not an R418 abstained row`);
    const prompt = item.stage === 'check' ? task.checkPrompt : task.rescuePrompt;
    if (sha256Hex(prompt) !== item.promptSha256 || prompt.length !== item.promptChars) {
      fail(`probe prompt digest drifted for ${item.id}:${item.stage}`);
    }
    if (parsePremiseRescueLabel(item.reply) !== item.label) fail(`probe label drifted for ${item.id}:${item.stage}`);
    const key = `${item.id}:${item.stage}`;
    if (seen.has(key)) fail(`duplicate probe item ${key}`);
    seen.add(key);
  }
  const totals = readPolicyEvidenceProbeTotals(record.items, record.model);
  if (JSON.stringify(totals) !== JSON.stringify(record.totals)) fail('probe totals do not recompute');
  for (const line of readPolicyEvidenceProbeLines(record)) process.stdout.write(`${line}\n`);
  process.stdout.write('byte-for-byte recompute: ok\n');
}

function derive(): void {
  const probePath = (process.env['POC_LPRE_PROBE'] ?? '').trim() || join(ROOT, 'eval/results', `${PROBE_NAME}.json`);
  const probeText = readText(probePath, 'probe record');
  const probe = parseJson(probeText, 'probe record') as ReadPolicyEvidenceProbeRecord;
  if (!isRecord(probe) || probe.schema !== READ_POLICY_EVIDENCE_PROBE_SCHEMA) fail('probe schema mismatch');
  const materials = loadMaterials();
  if (probe.source.sha256 !== sha256Hex(materials.recordText)) fail('probe source record digest drifted');
  if (probe.parent.sha256 !== sha256Hex(materials.headroomText)) fail('probe parent fixture digest drifted');
  if (probe.fixture.sha256 !== sha256Hex(materials.locomoText)) fail('probe fixture digest drifted');
  const tasks = probeTasks(materials);
  if (probe.planned !== tasks.length) fail('probe planned count drifted');
  const totals = readPolicyEvidenceProbeTotals(probe.items, probe.model);
  if (JSON.stringify(totals) !== JSON.stringify(probe.totals)) fail('probe totals do not recompute');
  const labelled = new Map<string, { check?: ReadPolicyEvidenceLabel; rescue?: ReadPolicyEvidenceLabel }>();
  for (const item of probe.items) {
    const entry = labelled.get(item.id) ?? {};
    if (item.stage === 'check') entry.check = item.label;
    else entry.rescue = item.label;
    labelled.set(item.id, entry);
  }
  const rows: ReadPolicyEvidenceRow[] = [];
  for (const row of materials.headroomRows) {
    const recordedOutcome = row.outcome as ReadPolicyEvidenceOutcome;
    const category = row.category as ReadPolicyEvidenceCategory;
    if (recordedOutcome !== 'abstained') {
      rows.push({
        id: row.id,
        category,
        adversarial: row.adversarial,
        baseCorrect: row.baseCorrect,
        recordedOutcome,
        outcome: recordedOutcome,
        checkLabel: null,
        rescueLabel: null,
      });
      continue;
    }
    const entry = labelled.get(row.id);
    if (entry === undefined || entry.check === undefined) fail(`probe record is missing the check item for ${row.id}`);
    const checkLabel = entry.check;
    if (checkLabel === 'unsupported') {
      if (entry.rescue === undefined) fail(`probe record is missing the rescue item for ${row.id}`);
      rows.push({
        id: row.id,
        category,
        adversarial: row.adversarial,
        baseCorrect: row.baseCorrect,
        recordedOutcome,
        outcome: entry.rescue === 'supported' ? 'released' : 'abstained',
        checkLabel,
        rescueLabel: entry.rescue,
      });
    } else {
      if (entry.rescue !== undefined) fail(`probe record carries a rescue item after a non-abstaining check for ${row.id}`);
      rows.push({
        id: row.id,
        category,
        adversarial: row.adversarial,
        baseCorrect: row.baseCorrect,
        recordedOutcome,
        outcome: 'outside',
        checkLabel,
        rescueLabel: null,
      });
    }
  }
  const probeCost = {
    calls: totals.calls,
    promptTokens: totals.promptTokens,
    cachedTokens: totals.cachedTokens,
    completionTokens: totals.completionTokens,
    usd: totals.usd,
    cny: totals.cny,
  };
  const sources: ReadPolicyEvidenceSource[] = [
    {
      record: R418_RECORD_REL,
      recordSha256: sha256Hex(materials.recordText),
      headroomFixture: HEADROOM_FIXTURE_REL,
      headroomFixtureSha256: sha256Hex(materials.headroomText),
      probe: `eval/results/${PROBE_NAME}.json`,
      probeSha256: sha256Hex(probeText),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(materials.locomoText),
      derivedBy: 'pnpm eval:memory-locomo-read-policy-evidence-gate -- --derive',
    },
  ];
  const payload = { config: READ_POLICY_EVIDENCE_CONFIG, sources, probe: probeCost, rows };
  const next = {
    schema: READ_POLICY_EVIDENCE_SCHEMA,
    metric: READ_POLICY_EVIDENCE_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): ReadPolicyEvidenceInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_POLICY_EVIDENCE_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_POLICY_EVIDENCE_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadPolicyEvidenceInput, 'source'>),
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
  const input = fixtureInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryReadPolicyEvidenceRecord;
    checkReadPolicyEvidenceGate(record, input, sha256Hex(fixtureText));
    for (const line of readPolicyEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadPolicyEvidenceGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readPolicyEvidenceGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

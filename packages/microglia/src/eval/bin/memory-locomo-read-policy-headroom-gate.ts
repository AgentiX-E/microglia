/**
 * Read-policy evidence headroom command: committed fixture in, recomputable headroom record out.
 *
 *   pnpm eval:memory-locomo-read-policy-headroom-gate -- --derive
 *   pnpm eval:memory-locomo-read-policy-headroom-gate -- --record poc-memory-locomo-read-policy-headroom-gate-r421 --write
 *   pnpm eval:memory-locomo-read-policy-headroom-gate -- --check --record poc-memory-locomo-read-policy-headroom-gate-r421
 *
 * `--derive` reads the official LoCoMo full fixture and the committed R418 staged record, measures
 * the gold-word visibility of the current and the wider evidence selections on the 667 flagged
 * rows, prices the wider prompts at the peak rate card for the 434 abstained rows, and writes the
 * fixture. `--check` recomputes the record from the fixture bytes with no model call.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import {
  buildPremiseCheckPrompt,
  buildPremiseRescuePrompt,
  premiseRescueNamedSpeakers,
  selectPremiseCheckEvidence,
  selectPremiseRescueEvidence,
} from '../../memory/premise-rescue.js';
import { stemToken } from '../../protocol/index.js';
import {
  LOCOMO_CORRECT_THRESHOLD,
  LOCOMO_LANE,
  locomoItemMetric,
  locomoTasks,
  type LocomoTask,
} from '../memory-lane-adapters.js';
import { worstCaseCallCny } from '../memory-lane-dispatch.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import {
  READ_POLICY_EVIDENCE_LIMITS,
  READ_POLICY_EVIDENCE_PROBE_CONFIG,
  selectWiderCheckEvidence,
  selectWiderRescueEvidence,
} from '../memory-locomo-read-policy-evidence-gate.js';
import {
  READ_POLICY_HEADROOM_CONFIG,
  READ_POLICY_HEADROOM_METRIC,
  READ_POLICY_HEADROOM_SCHEMA,
  buildReadPolicyHeadroomGate,
  checkReadPolicyHeadroomGate,
  readPolicyHeadroomGateLines,
  type MemoryReadPolicyHeadroomRecord,
  type ReadPolicyHeadroomCategory,
  type ReadPolicyHeadroomInput,
  type ReadPolicyHeadroomOutcome,
  type ReadPolicyHeadroomRow,
  type ReadPolicyHeadroomSource,
} from '../memory-locomo-read-policy-headroom-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RPRH_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RPRH_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-policy-headroom-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-headroom-gate.json';
const RECORD_NAME = 'poc-memory-locomo-read-policy-headroom-gate-r421';
const R418_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-staged-r418.json';
const LOCOMO_FIXTURE_REL = 'locomo-full.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed R418 full-split staged record of the default LoCoMo window arm with readPolicy=premise-rescue (eval/results/poc-memory-lane-full-locomo-staged-r418.json).',
  'Current evidence selection memory/premise-rescue selectPremiseCheckEvidence and selectPremiseRescueEvidence (2 turns, 400 characters).',
  'Wider evidence selection eval/memory-locomo-read-policy-evidence-gate selectWiderCheckEvidence and selectWiderRescueEvidence (4 turns, 300 characters).',
  'Tokens: memory/polarity-read.contentWords stopwords and protocol/stem.stemToken.',
];

const NOTES = [
  'The gate replays one committed staged record and its rendered packs to measure the gold-word visibility of the current and the wider evidence selections; no model, embedding or network call is made.',
  'The registered probe re-reads the 434 abstained rows with the wider selection, at most 868 calls, ceiling 900 calls and 3 CNY; the worst-case peak-rate bill is 2.4947 CNY and the expected range is 0.40 to 0.90 CNY.',
];

function fail(message: string): never {
  process.stderr.write(`[memory-read-policy-headroom] ${message}\n`);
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

function stemsOf(text: string): readonly string[] {
  return contentWords(text).map((word) => stemToken(word));
}

function derive(): void {
  const locomoPath = (process.env['POC_RPRH_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const r418Text = readText(join(ROOT, R418_RECORD_REL), 'R418 staged record');
  const conversations = parseJson(locomoText, 'LoCoMo full fixture');
  const record = parseJson(r418Text, 'R418 staged record');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R418 staged record must carry items');
  if (record['readPolicy'] !== READ_POLICY_HEADROOM_CONFIG.readPolicy) {
    fail('R418 record is not the staged premise-rescue run');
  }
  if (record['lane'] !== LOCOMO_LANE) fail('R418 record lane is not locomo10');
  const taskById = new Map<string, LocomoTask>();
  for (const task of locomoTasks(conversations)) taskById.set(task.id, task);

  const rows: ReadPolicyHeadroomRow[] = [];
  const probeIds: string[] = [];
  let checkPromptChars = 0;
  let rescuePromptChars = 0;
  let maxCheckPromptChars = 0;
  let maxRescuePromptChars = 0;
  let worstCaseCny = 0;
  for (const raw of record['items'] as unknown[]) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('R418 item must carry id');
    const id = raw['id'];
    const task = taskById.get(id);
    if (task === undefined) fail(`no official qa for ${id}`);
    const rescue = raw['rescue'];
    if (rescue === undefined) continue;
    if (!isRecord(rescue) || !isRecord(rescue['check'])) fail(`R418 item ${id}.rescue must carry a check`);
    const recordedOutcome = rescue['outcome'];
    if (recordedOutcome !== 'outside' && recordedOutcome !== 'released' && recordedOutcome !== 'abstained') {
      fail(`R418 item ${id}.rescue.outcome is invalid`);
    }
    const pack = raw['pack'];
    if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`R418 item ${id} must carry a rendered pack`);
    const answer = raw['answer'];
    if (!isRecord(answer) || typeof answer['reply'] !== 'string') fail(`R418 item ${id} must carry a reply`);
    const speakers = [...new Set(task.history.map((message) => message.speaker))];
    const turns = locomoPackTurns(pack['rendered']);
    const named = premiseRescueNamedSpeakers(task.question, speakers);
    const namedLower = new Set(named.map((name) => name.toLowerCase()));
    const speakerStems = new Set(speakers.flatMap((name) => stemsOf(name)));
    const gold = task.category === 3 ? task.answer.split(';')[0]!.trim() : task.answer;
    const goldTerms = task.category === 5 || gold === '' ? [] : [...new Set(stemsOf(gold))].filter((term) => !speakerStems.has(term));
    const questionTerms = new Set([...new Set(stemsOf(task.question))].filter((term) => !speakerStems.has(term)));
    const turnInfo = turns.map((turn) => {
      const turnTerms = new Set(stemsOf(turn.text));
      let overlap = 0;
      for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
      const goldHit = goldTerms.some((term) => turnTerms.has(term));
      return { speaker: turn.speaker, overlap, empty: turn.text.length === 0, goldHit, named: namedLower.has(turn.speaker.toLowerCase()) };
    });
    const goldHit = (evidence: readonly { readonly text: string }[]): boolean =>
      goldTerms.length > 0 && evidence.some((turn) => goldTerms.some((term) => stemsOf(turn.text).includes(term)));
    const turnKey = (turn: { readonly speaker: string; readonly text: string }): string => `${turn.speaker}\u0000${turn.text}`;
    const currentCheck = selectPremiseCheckEvidence(turns, task.question, speakers);
    const currentRescue = selectPremiseRescueEvidence(turns, task.question, speakers);
    const widerCheck = selectWiderCheckEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS);
    const widerRescue = selectWiderRescueEvidence(turns, task.question, speakers, READ_POLICY_EVIDENCE_LIMITS);
    const currentCheckKeys = new Set(currentCheck.map(turnKey));
    const currentRescueKeys = new Set(currentRescue.map(turnKey));
    const outcome = recordedOutcome as ReadPolicyHeadroomOutcome;
    rows.push({
      id,
      category: task.category as ReadPolicyHeadroomCategory,
      adversarial: task.category === 5,
      baseCorrect: locomoItemMetric(task, answer['reply']) >= LOCOMO_CORRECT_THRESHOLD,
      outcome,
      packHasGold: turnInfo.some((turn) => turn.goldHit),
      namedGoldTurns: turnInfo.filter((turn) => turn.named && turn.goldHit).length,
      anyOverlapTurns: turnInfo.filter((turn) => turn.overlap > 0).length,
      namedOverlapTurns: turnInfo.filter((turn) => turn.overlap > 0 && turn.named).length,
      currentCheckGold: goldHit(currentCheck),
      currentRescueGold: goldHit(currentRescue),
      widerCheckGold: goldHit(widerCheck),
      widerRescueGold: goldHit(widerRescue),
      widerCheckAddsTurn: widerCheck.some((turn) => !currentCheckKeys.has(turnKey(turn))),
      widerRescueAddsTurn: widerRescue.some((turn) => !currentRescueKeys.has(turnKey(turn))),
    });
    if (outcome === 'abstained') {
      probeIds.push(id);
      const checkPrompt = buildPremiseCheckPrompt(task.question, widerCheck);
      const rescuePrompt = buildPremiseRescuePrompt(task.question, widerRescue, speakers);
      checkPromptChars += checkPrompt.length;
      rescuePromptChars += rescuePrompt.length;
      maxCheckPromptChars = Math.max(maxCheckPromptChars, checkPrompt.length);
      maxRescuePromptChars = Math.max(maxRescuePromptChars, rescuePrompt.length);
      worstCaseCny +=
        worstCaseCallCny(checkPrompt.length, READ_POLICY_EVIDENCE_PROBE_CONFIG.maxOutputTokens, 'deepseek-flash') +
        worstCaseCallCny(rescuePrompt.length, READ_POLICY_EVIDENCE_PROBE_CONFIG.maxOutputTokens, 'deepseek-flash');
    }
  }
  if (probeIds.length !== READ_POLICY_HEADROOM_CONFIG.probeRows) {
    fail(`expected ${String(READ_POLICY_HEADROOM_CONFIG.probeRows)} abstained rows, found ${String(probeIds.length)}`);
  }
  const derivedBy = 'pnpm eval:memory-locomo-read-policy-headroom-gate -- --derive';
  const sources: ReadPolicyHeadroomSource[] = [
    {
      record: R418_RECORD_REL,
      recordSha256: sha256Hex(r418Text),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(locomoText),
      derivedBy,
    },
  ];
  const probe = {
    rows: probeIds.length,
    maxCalls: probeIds.length * 2,
    checkPromptChars: checkPromptChars,
    rescuePromptChars: rescuePromptChars,
    maxCheckPromptChars: maxCheckPromptChars,
    maxRescuePromptChars: maxRescuePromptChars,
    worstCaseCny: Math.round(worstCaseCny * 10000) / 10000,
    ceilingCalls: READ_POLICY_HEADROOM_CONFIG.probeCeilingCalls,
    ceilingCny: READ_POLICY_HEADROOM_CONFIG.probeCeilingCny,
    expectedCnyLow: READ_POLICY_HEADROOM_CONFIG.probeExpectedCnyLow,
    expectedCnyHigh: READ_POLICY_HEADROOM_CONFIG.probeExpectedCnyHigh,
  };
  const payload = { config: READ_POLICY_HEADROOM_CONFIG, sources, probe, rows };
  const next = {
    schema: READ_POLICY_HEADROOM_SCHEMA,
    metric: READ_POLICY_HEADROOM_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows, ${String(probeIds.length)} probe rows)\n`);
  process.stdout.write(`probe worstCaseCny=${probe.worstCaseCny.toFixed(4)} checkPromptChars=${String(checkPromptChars)} rescuePromptChars=${String(rescuePromptChars)}\n`);
}

function fixtureInput(text: string): ReadPolicyHeadroomInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_POLICY_HEADROOM_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_POLICY_HEADROOM_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadPolicyHeadroomInput, 'source'>),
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
  const recordName = flag('--record') || RECORD_NAME;
  const fixtureText = readText(FIXTURE, 'fixture');
  const input = fixtureInput(fixtureText);
  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    const record = parseJson(text, `record ${recordName}`) as MemoryReadPolicyHeadroomRecord;
    checkReadPolicyHeadroomGate(record, input, sha256Hex(fixtureText));
    for (const line of readPolicyHeadroomGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadPolicyHeadroomGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readPolicyHeadroomGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

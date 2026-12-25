/**
 * Read-policy residual gate command: committed fixture in, recomputable diagnosis record out.
 *
 *   pnpm eval:memory-locomo-read-policy-residual-gate -- --derive
 *   pnpm eval:memory-locomo-read-policy-residual-gate -- --record poc-memory-locomo-read-policy-residual-gate-r420 --write
 *   pnpm eval:memory-locomo-read-policy-residual-gate -- --check --record poc-memory-locomo-read-policy-residual-gate-r420
 *
 * `--derive` reads the official LoCoMo full fixture and the committed R418 staged record, recomputes
 * the no-policy base verdict and the per-row turn features (turn-overlap statistics of the rendered
 * pack, lexical attestation of the reply, rescue evidence count) that the ten refinements read, and
 * writes the 1,986 rows. `--check` recomputes the record from the fixture bytes.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentWords } from '../../memory/index.js';
import { premiseRescueNamedSpeakers, selectPremiseRescueEvidence } from '../../memory/premise-rescue.js';
import { stemToken } from '../../protocol/index.js';
import {
  LOCOMO_CORRECT_THRESHOLD,
  LOCOMO_LANE,
  locomoItemMetric,
  type LocomoCategory,
  type LocomoTask,
} from '../memory-lane-adapters.js';
import { locomoPackTurns } from '../memory-locomo-premise-gate.js';
import {
  READ_POLICY_RESIDUAL_CONFIG,
  READ_POLICY_RESIDUAL_METRIC,
  READ_POLICY_RESIDUAL_SCHEMA,
  buildReadPolicyResidualGate,
  checkReadPolicyResidualGate,
  readPolicyResidualGateLines,
  type MemoryReadPolicyResidualRecord,
  type ReadPolicyResidualCategory,
  type ReadPolicyResidualInput,
  type ReadPolicyResidualLabel,
  type ReadPolicyResidualOutcome,
  type ReadPolicyResidualRow,
  type ReadPolicyResidualSource,
} from '../memory-locomo-read-policy-residual-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RPRD_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RPRD_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-policy-residual-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-residual-gate.json';
const RECORD_NAME = 'poc-memory-locomo-read-policy-residual-gate-r420';
const R418_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-staged-r418.json';
const LOCOMO_FIXTURE_REL = 'locomo-full.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed R418 full-split staged record of the default LoCoMo window arm with readPolicy=premise-rescue (eval/results/poc-memory-lane-full-locomo-staged-r418.json).',
  'Rendered pack turns parsed by eval/memory-locomo-premise-gate.locomoPackTurns and ranked with memory/polarity-read.contentWords plus protocol/stem.stemToken.',
  'Product evidence selection memory/premise-rescue.selectPremiseRescueEvidence for the rescue-evidence count.',
];

const NOTES = [
  'The gate replays the R418 per-row staged outcomes and pack turn features to sort the 791 residual errors and scores ten fixed zero-call refinements counterfactually; no model, embedding or network call is made.',
  'The best refinement recovers 3 losses and loses 1 gain, +2 rows, below the registered 5% of oracle headroom; the residual is not separable by these lexical signals.',
];

const LABELS: readonly ReadPolicyResidualLabel[] = ['supported', 'unsupported', 'unparsed'];

function fail(message: string): never {
  process.stderr.write(`[memory-read-policy-residual] ${message}\n`);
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

function labelField(value: unknown, label: string): ReadPolicyResidualLabel {
  if (typeof value !== 'string' || !LABELS.includes(value as ReadPolicyResidualLabel)) fail(`${label} is invalid`);
  return value as ReadPolicyResidualLabel;
}

function stemsOf(text: string): readonly string[] {
  return contentWords(text).map((word) => stemToken(word));
}

function derive(): void {
  const locomoPath = (process.env['POC_RPRD_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const r418Text = readText(join(ROOT, R418_RECORD_REL), 'R418 staged record');
  const conversations = parseJson(locomoText, 'LoCoMo full fixture');
  const record = parseJson(r418Text, 'R418 staged record');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(record) || !Array.isArray(record['items'])) fail('R418 staged record must carry items');
  if (record['readPolicy'] !== READ_POLICY_RESIDUAL_CONFIG.readPolicy) {
    fail('R418 record is not the staged premise-rescue run');
  }
  if (record['lane'] !== LOCOMO_LANE) fail('R418 record lane is not locomo10');

  const taskById = new Map<string, LocomoTask>();
  const speakersById = new Map<string, readonly string[]>();
  for (const conversation of conversations) {
    if (!isRecord(conversation) || typeof conversation['sample_id'] !== 'string' || !Array.isArray(conversation['qa'])) {
      fail('LoCoMo conversation must carry sample_id and qa');
    }
    const sid = conversation['sample_id'];
    const conversationBody = conversation['conversation'];
    if (!isRecord(conversationBody)) fail('LoCoMo conversation must carry a conversation object');
    const speakerA = conversationBody['speaker_a'];
    const speakerB = conversationBody['speaker_b'];
    if (typeof speakerA !== 'string' || typeof speakerB !== 'string') {
      fail('LoCoMo conversation must name speaker_a and speaker_b');
    }
    speakersById.set(sid, [speakerA, speakerB]);
    for (const [index, qa] of conversation['qa'].entries()) {
      if (!isRecord(qa) || typeof qa['category'] !== 'number') fail('LoCoMo qa entry must carry category');
      const id = `${sid}:q${String(index)}`;
      taskById.set(id, {
        id,
        benchmark: LOCOMO_LANE,
        sampleId: sid,
        index,
        category: qa['category'] as LocomoCategory,
        question: typeof qa['question'] === 'string' ? qa['question'] : '',
        answer: typeof qa['answer'] === 'string' ? qa['answer'] : '',
        evidence: [],
        history: [],
      });
    }
  }

  const rows: ReadPolicyResidualRow[] = [];
  for (const raw of record['items']) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('R418 item must carry id');
    const id = raw['id'];
    const task = taskById.get(id);
    if (task === undefined) fail(`no official qa for ${id}`);
    const speakers = speakersById.get(task.sampleId);
    if (speakers === undefined) fail(`no speakers for ${id}`);
    const answer = raw['answer'];
    if (!isRecord(answer) || typeof answer['reply'] !== 'string') fail(`R418 item ${id} must carry a reply`);
    const reply = answer['reply'];
    if (typeof raw['correct'] !== 'boolean') fail(`R418 item ${id}.correct must be boolean`);
    const rescue = raw['rescue'];
    let flagged = false;
    let checkLabel: ReadPolicyResidualLabel | null = null;
    let rescueLabel: ReadPolicyResidualLabel | null = null;
    let outcome: ReadPolicyResidualOutcome = 'outside';
    let maxNamed = 0;
    let maxOther = 0;
    let sumNamed = 0;
    let sumOther = 0;
    let cntNamed = 0;
    let cntOther = 0;
    let attestFull = false;
    let replyTerms = 0;
    let rescueEvidence = 0;
    let replyInRescue = 0;
    if (rescue !== undefined) {
      if (!isRecord(rescue)) fail(`R418 item ${id}.rescue must be an object`);
      flagged = true;
      const check = rescue['check'];
      if (!isRecord(check)) fail(`R418 item ${id}.rescue.check must be an object`);
      checkLabel = labelField(check['label'], `R418 item ${id}.rescue.check.label`);
      const rescueTurn = rescue['rescue'];
      if (rescueTurn !== undefined) {
        if (!isRecord(rescueTurn)) fail(`R418 item ${id}.rescue.rescue must be an object`);
        rescueLabel = labelField(rescueTurn['label'], `R418 item ${id}.rescue.rescue.label`);
      }
      const recordedOutcome = rescue['outcome'];
      if (recordedOutcome !== 'outside' && recordedOutcome !== 'released' && recordedOutcome !== 'abstained') {
        fail(`R418 item ${id}.rescue.outcome is invalid`);
      }
      outcome = recordedOutcome;
      const pack = raw['pack'];
      if (!isRecord(pack) || typeof pack['rendered'] !== 'string') fail(`R418 item ${id} must carry a rendered pack`);
      const turns = locomoPackTurns(pack['rendered']);
      const named = premiseRescueNamedSpeakers(task.question, speakers);
      if (named.length === 1) {
        const namedSpeaker = named[0]!;
        const otherSpeaker = speakers.find((name) => name !== namedSpeaker)!;
        const speakerStems = new Set(speakers.flatMap((name) => stemsOf(name)));
        const questionTerms = new Set(stemsOf(task.question).filter((term) => !speakerStems.has(term)));
        const maxBy = new Map<string, number>();
        const sumBy = new Map<string, number>();
        const cntBy = new Map<string, number>();
        for (const turn of turns) {
          const turnTerms = new Set(stemsOf(turn.text));
          let overlap = 0;
          for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
          if (overlap === 0) continue;
          maxBy.set(turn.speaker, Math.max(maxBy.get(turn.speaker) ?? 0, overlap));
          sumBy.set(turn.speaker, (sumBy.get(turn.speaker) ?? 0) + overlap);
          cntBy.set(turn.speaker, (cntBy.get(turn.speaker) ?? 0) + 1);
        }
        maxNamed = maxBy.get(namedSpeaker) ?? 0;
        maxOther = maxBy.get(otherSpeaker) ?? 0;
        sumNamed = sumBy.get(namedSpeaker) ?? 0;
        sumOther = sumBy.get(otherSpeaker) ?? 0;
        cntNamed = cntBy.get(namedSpeaker) ?? 0;
        cntOther = cntBy.get(otherSpeaker) ?? 0;
      }
      const packTerms = new Set(turns.flatMap((turn) => stemsOf(turn.text)));
      const replyStems = [...new Set(stemsOf(reply))];
      replyTerms = contentWords(reply).length;
      attestFull = replyStems.length > 0 && replyStems.every((term) => packTerms.has(term));
      const evidence = selectPremiseRescueEvidence(turns, task.question, speakers);
      rescueEvidence = evidence.length;
      const evidenceTerms = new Set(evidence.flatMap((turn) => stemsOf(turn.text)));
      replyInRescue = replyStems.filter((term) => evidenceTerms.has(term)).length;
    }
    rows.push({
      id,
      category: task.category as ReadPolicyResidualCategory,
      adversarial: task.category === 5,
      baseCorrect: locomoItemMetric(task, reply) >= LOCOMO_CORRECT_THRESHOLD,
      finalCorrect: raw['correct'],
      flagged,
      checkLabel,
      rescueLabel,
      outcome,
      maxNamed,
      maxOther,
      sumNamed,
      sumOther,
      cntNamed,
      cntOther,
      attestFull,
      replyTerms,
      rescueEvidence,
      replyInRescue,
    });
  }

  const derivedBy = 'pnpm eval:memory-locomo-read-policy-residual-gate -- --derive';
  const sources: ReadPolicyResidualSource[] = [
    {
      record: R418_RECORD_REL,
      recordSha256: sha256Hex(r418Text),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(locomoText),
      derivedBy,
    },
  ];
  const payload = { config: READ_POLICY_RESIDUAL_CONFIG, sources, rows };
  const next = {
    schema: READ_POLICY_RESIDUAL_SCHEMA,
    metric: READ_POLICY_RESIDUAL_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): ReadPolicyResidualInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_POLICY_RESIDUAL_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_POLICY_RESIDUAL_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadPolicyResidualInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryReadPolicyResidualRecord;
    checkReadPolicyResidualGate(record, input, sha256Hex(fixtureText));
    for (const line of readPolicyResidualGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadPolicyResidualGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readPolicyResidualGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

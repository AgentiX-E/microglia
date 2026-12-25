/**
 * Read-policy promotion gate command: committed fixture in, recomputable decision record out.
 *
 *   pnpm eval:memory-locomo-read-policy-promotion-gate -- --derive
 *   pnpm eval:memory-locomo-read-policy-promotion-gate -- --record poc-memory-locomo-read-policy-promotion-gate-r419 --write
 *   pnpm eval:memory-locomo-read-policy-promotion-gate -- --check --record poc-memory-locomo-read-policy-promotion-gate-r419
 *
 * `--derive` reads the official LoCoMo full fixture and the committed R418 staged record, recomputes
 * the no-policy base verdict for each recorded reply with the official item metric, pairs it with
 * the recorded staged outcome and per-stage token usage, and writes the 1,986 rows. `--check`
 * recomputes the record from the fixture bytes and fails on any byte of drift.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCOMO_CORRECT_THRESHOLD,
  LOCOMO_LANE,
  locomoItemMetric,
  type LocomoCategory,
  type LocomoTask,
} from '../memory-lane-adapters.js';
import {
  READ_PROMOTION_CONFIG,
  READ_PROMOTION_METRIC,
  READ_PROMOTION_SCHEMA,
  buildReadPromotionGate,
  checkReadPromotionGate,
  readPromotionGateLines,
  type MemoryReadPromotionRecord,
  type ReadPromotionBand,
  type ReadPromotionCategory,
  type ReadPromotionInput,
  type ReadPromotionLabel,
  type ReadPromotionOutcome,
  type ReadPromotionRow,
  type ReadPromotionSource,
} from '../memory-locomo-read-policy-promotion-gate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const RESULT_DIR =
  process.env['POC_RPP_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? join(ROOT, 'eval/results');
const FIXTURE =
  process.env['POC_RPP_FIXTURE'] ?? join(ROOT, 'eval/fixtures/memory-locomo-read-policy-promotion-gate.json');
const FIXTURE_REL = 'eval/fixtures/memory-locomo-read-policy-promotion-gate.json';
const RECORD_NAME = 'poc-memory-locomo-read-policy-promotion-gate-r419';
const R418_RECORD_REL = 'eval/results/poc-memory-lane-full-locomo-staged-r418.json';
const LOCOMO_FIXTURE_REL = 'locomo-full.json';

const REFERENCE = [
  'Official LoCoMo full fixture (10 conversations, 1,986 questions: 1,540 answerable and 446 adversarial).',
  'Committed R418 full-split staged record of the default LoCoMo window arm with readPolicy=premise-rescue (eval/results/poc-memory-lane-full-locomo-staged-r418.json).',
  'Official LoCoMo item metric and 0.5 threshold from eval/memory-lane-adapters.locomoItemMetric for the no-policy base verdict.',
  'Committed rate card eval/manifests/model-rates.json read through eval/cost.billOf for warm and cold CNY.',
];

const NOTES = [
  'The gate pairs the no-policy verdict recomputed from each recorded reply with the staged outcome recorded by R418 and applies the promotion rule fixed in the config; no model, embedding or network call is made.',
  'The decision is promote when every criterion holds, conditional when only perCategoryNetNonNegative fails, and hold otherwise; the R418 record lands on conditional with that single blocking criterion.',
];

const LABELS: readonly ReadPromotionLabel[] = ['supported', 'unsupported', 'unparsed'];
const BANDS: readonly ReadPromotionBand[] = ['peak', 'off_peak'];

function fail(message: string): never {
  process.stderr.write(`[memory-read-promotion] ${message}\n`);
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

function integerField(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) fail(`${label} must be a non-negative integer`);
  return value;
}

function bandField(value: unknown, label: string): ReadPromotionBand {
  if (typeof value !== 'string' || !BANDS.includes(value as ReadPromotionBand)) fail(`${label} must be peak or off_peak`);
  return value as ReadPromotionBand;
}

function labelField(value: unknown, label: string): ReadPromotionLabel {
  if (typeof value !== 'string' || !LABELS.includes(value as ReadPromotionLabel)) fail(`${label} is invalid`);
  return value as ReadPromotionLabel;
}

type StageUsage = {
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly band: ReadPromotionBand;
  readonly calls: number;
};

function stageOf(value: unknown, label: string): StageUsage {
  if (!isRecord(value)) fail(`${label} must be an object`);
  const usage = value['usage'];
  if (!isRecord(usage)) fail(`${label}.usage must be an object`);
  return {
    promptTokens: integerField(usage['promptTokens'], `${label}.usage.promptTokens`),
    cachedTokens: integerField(usage['cachedTokens'], `${label}.usage.cachedTokens`),
    completionTokens: integerField(usage['completionTokens'], `${label}.usage.completionTokens`),
    band: bandField(value['band'], `${label}.band`),
    calls: integerField(value['calls'], `${label}.calls`),
  };
}

function derive(): void {
  const locomoPath = (process.env['POC_RPP_LOCOMO_FIXTURE'] ?? '/tmp/full-fixtures/locomo-full.json').trim();
  const locomoText = readText(locomoPath, 'LoCoMo full fixture');
  const r418Text = readText(join(ROOT, R418_RECORD_REL), 'R418 staged record');
  const conversations = parseJson(locomoText, 'LoCoMo full fixture');
  const base = parseJson(r418Text, 'R418 staged record');
  if (!Array.isArray(conversations)) fail('LoCoMo full fixture must be a list');
  if (!isRecord(base) || !Array.isArray(base['items'])) fail('R418 staged record must carry items');
  if (base['readPolicy'] !== READ_PROMOTION_CONFIG.readPolicy) fail('R418 record is not the staged premise-rescue run');
  if (base['lane'] !== LOCOMO_LANE) fail('R418 record lane is not locomo10');

  const taskById = new Map<string, LocomoTask>();
  for (const conversation of conversations) {
    if (!isRecord(conversation) || typeof conversation['sample_id'] !== 'string' || !Array.isArray(conversation['qa'])) {
      fail('LoCoMo conversation must carry sample_id and qa');
    }
    const sid = conversation['sample_id'];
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

  const rows: ReadPromotionRow[] = [];
  for (const raw of base['items']) {
    if (!isRecord(raw) || typeof raw['id'] !== 'string') fail('R418 item must carry id');
    const id = raw['id'];
    const task = taskById.get(id);
    if (task === undefined) fail(`no official qa for ${id}`);
    const answer = raw['answer'];
    if (!isRecord(answer) || typeof answer['reply'] !== 'string') fail(`R418 item ${id} must carry a reply`);
    const answerStage = stageOf(answer, `R418 item ${id}.answer`);
    if (typeof raw['correct'] !== 'boolean') fail(`R418 item ${id}.correct must be boolean`);
    const rescue = raw['rescue'];
    let flagged = false;
    let checkLabel: ReadPromotionLabel | null = null;
    let rescueLabel: ReadPromotionLabel | null = null;
    let outcome: ReadPromotionOutcome = 'outside';
    let peakPrompt = 0;
    let peakCached = 0;
    let peakCompletion = 0;
    let peakCalls = 0;
    let offPrompt = 0;
    let offCached = 0;
    let offCompletion = 0;
    let offCalls = 0;
    if (rescue !== undefined) {
      if (!isRecord(rescue)) fail(`R418 item ${id}.rescue must be an object`);
      flagged = true;
      const check = rescue['check'];
      if (check === undefined) fail(`R418 item ${id}.rescue must carry a check turn`);
      const checkStage = stageOf(check, `R418 item ${id}.rescue.check`);
      if (!isRecord(check)) fail(`R418 item ${id}.rescue.check must be an object`);
      checkLabel = labelField(check['label'], `R418 item ${id}.rescue.check.label`);
      const stages: StageUsage[] = [checkStage];
      const rescueTurn = rescue['rescue'];
      if (rescueTurn !== undefined) {
        const rescueStage = stageOf(rescueTurn, `R418 item ${id}.rescue.rescue`);
        if (!isRecord(rescueTurn)) fail(`R418 item ${id}.rescue.rescue must be an object`);
        rescueLabel = labelField(rescueTurn['label'], `R418 item ${id}.rescue.rescue.label`);
        stages.push(rescueStage);
      }
      for (const stage of stages) {
        if (stage.band === 'peak') {
          peakPrompt += stage.promptTokens;
          peakCached += stage.cachedTokens;
          peakCompletion += stage.completionTokens;
          peakCalls += stage.calls;
        } else {
          offPrompt += stage.promptTokens;
          offCached += stage.cachedTokens;
          offCompletion += stage.completionTokens;
          offCalls += stage.calls;
        }
      }
      const recordedOutcome = rescue['outcome'];
      if (recordedOutcome !== 'outside' && recordedOutcome !== 'released' && recordedOutcome !== 'abstained') {
        fail(`R418 item ${id}.rescue.outcome is invalid`);
      }
      outcome = recordedOutcome;
    }
    rows.push({
      id,
      category: task.category as ReadPromotionCategory,
      adversarial: task.category === 5,
      baseCorrect: locomoItemMetric(task, answer['reply']) >= LOCOMO_CORRECT_THRESHOLD,
      finalCorrect: raw['correct'],
      flagged,
      checkLabel,
      rescueLabel,
      outcome,
      answerBand: answerStage.band,
      answerPromptTokens: answerStage.promptTokens,
      answerCachedTokens: answerStage.cachedTokens,
      answerCompletionTokens: answerStage.completionTokens,
      answerCalls: answerStage.calls,
      policyPeakPromptTokens: peakPrompt,
      policyPeakCachedTokens: peakCached,
      policyPeakCompletionTokens: peakCompletion,
      policyPeakCalls: peakCalls,
      policyOffPeakPromptTokens: offPrompt,
      policyOffPeakCachedTokens: offCached,
      policyOffPeakCompletionTokens: offCompletion,
      policyOffPeakCalls: offCalls,
    });
  }

  const derivedBy = 'pnpm eval:memory-locomo-read-policy-promotion-gate -- --derive';
  const sources: ReadPromotionSource[] = [
    {
      record: R418_RECORD_REL,
      recordSha256: sha256Hex(r418Text),
      fixture: LOCOMO_FIXTURE_REL,
      fixtureSha256: sha256Hex(locomoText),
      derivedBy,
    },
  ];
  const payload = { config: READ_PROMOTION_CONFIG, sources, rows };
  const next = {
    schema: READ_PROMOTION_SCHEMA,
    metric: READ_PROMOTION_METRIC,
    source: { path: FIXTURE_REL, sha256: sha256Hex(JSON.stringify(payload)) },
    ...payload,
    reference: REFERENCE,
    notes: NOTES,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(next)}\n`, 'utf8');
  process.stdout.write(`wrote ${FIXTURE} (${String(rows.length)} rows)\n`);
}

function fixtureInput(text: string): ReadPromotionInput {
  const parsed = parseJson(text, `fixture ${FIXTURE}`) as Record<string, unknown>;
  if (parsed['schema'] !== READ_PROMOTION_SCHEMA) {
    fail(`fixture schema mismatch: expected ${READ_PROMOTION_SCHEMA}, got ${String(parsed['schema'])}`);
  }
  return {
    ...(parsed as unknown as Omit<ReadPromotionInput, 'source'>),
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
    const record = parseJson(text, `record ${recordName}`) as MemoryReadPromotionRecord;
    checkReadPromotionGate(record, input, sha256Hex(fixtureText));
    for (const line of readPromotionGateLines(record)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }
  const record = buildReadPromotionGate(input, sha256Hex(fixtureText));
  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of readPromotionGateLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

main();

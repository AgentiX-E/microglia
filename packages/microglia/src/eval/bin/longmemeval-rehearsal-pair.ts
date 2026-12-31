/**
 * R503 confirm command: the staged 48k baseline and the fresh rehearsal arm in, one recomputable
 * verdict out.
 *
 *   pnpm eval:longmemeval-rehearsal-pair -- --derive
 *   pnpm eval:longmemeval-rehearsal-pair -- --write
 *   pnpm eval:longmemeval-rehearsal-pair -- --check --record poc-longmemeval-rehearsal-pair-r503
 *
 * `--derive` replays both records — every item's stored reply is re-parsed with the lane's own
 * parser under the arm's own answer style, its judge verdict re-read, its correctness re-derived,
 * its billing bands tallied and its R493 task class re-derived from the rendered pack against the
 * locus fixture — then writes the fixture the module reads. `--check` re-hashes both arm records
 * against the fixture and rebuilds the record from the fixture bytes, refusing a drifted record.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LME_BUDGET_CLASS_CODES } from '../longmemeval-budget-confirm.js';
import {
  LME_REHEARSAL_SCHEMA,
  buildLmeRehearsalPair,
  checkLmeRehearsalPair,
  lmeRehearsalPairLines,
  type LmeRehearsalArm,
  type LmeRehearsalArmId,
  type LmeRehearsalConfig,
  type LmeRehearsalInput,
  type LmeRehearsalRecord,
  type LmeRehearsalReplay,
} from '../longmemeval-rehearsal-pair.js';
import { deriveLocusRows, type LmeFactLocusTask } from '../longmemeval-fact-locus.js';
import { answerStyleOf } from '../memory-lane-cortex-arm.js';
import { MEMORY_LANE_DISPATCH_SCHEMA, parseJudgeVerdict, type JudgeVerdict } from '../memory-lane-dispatch.js';
import { parseMemoryLaneCandidate, type AnswerStyle } from '../memory-lane-adapters.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_REHEARSAL_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE =
  process.env['POC_REHEARSAL_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-rehearsal-pair-r503.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-rehearsal-pair-r503.json';
const LOCUS_FIXTURE = join(repoRoot('.'), 'eval/fixtures/longmemeval-fact-locus.json');
const RECORD_NAME = 'poc-longmemeval-rehearsal-pair-r503';

const CONFIG: LmeRehearsalConfig = {
  alpha: 0.05,
  deltaGatePp: 1.5,
  treatmentParseFailureLimit: 10,
  baselineArm: 'cortex-notes-window-stem-time-budget48k',
  baselineCorrect: 440,
  baselineCny: 2.9952,
  treatmentCeilingCny: 6,
  treatmentCeilingCalls: 1100,
  pairCeilingCny: 9.4,
  pairCeilingCalls: 2100,
};

const ARMS: readonly { readonly id: LmeRehearsalArmId; readonly file: string }[] = [
  { id: 'baseline', file: 'poc-memory-lane-full-lme-window-budget48k-r500.json' },
  { id: 'treatment', file: 'poc-memory-lane-full-lme-window-rehearsal-r503.json' },
];

type LaneItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly answer: { readonly reply: string; readonly band: string };
  readonly judge?: { readonly reply: string; readonly band: string };
  readonly parsed: boolean;
  readonly judgeVerdict: JudgeVerdict | null;
  readonly judgeCorrect: boolean | null;
  readonly correct: boolean;
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly judge: boolean;
  readonly stop: string;
  readonly items: readonly LaneItem[];
  readonly totals: {
    readonly tasks: number;
    readonly correct: number;
    readonly accuracy: number;
    readonly parseFailures: number;
    readonly cny: number;
    readonly calls: number;
  };
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly judgeComplete: boolean;
    readonly promptsHashed: boolean;
  };
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-rehearsal-pair] ${message}\n`);
  process.exit(1);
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

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Re-derive one item's correctness from its stored replies under the arm's own answer style. */
function replayItem(item: LaneItem, style: AnswerStyle): {
  readonly ok: boolean;
  readonly answerParsed: boolean;
  readonly verdict: JudgeVerdict;
} {
  const parsed = parseMemoryLaneCandidate(item.answer.reply, style) !== undefined;
  let verdict: JudgeVerdict;
  let judgeCorrect: boolean;
  if (!parsed) {
    verdict = 'unparsed';
    judgeCorrect = false;
  } else if (item.judge !== undefined) {
    verdict = parseJudgeVerdict(item.judge.reply);
    judgeCorrect = verdict === 'yes';
  } else {
    verdict = 'unparsed';
    judgeCorrect = false;
  }
  const ok =
    item.parsed === parsed &&
    item.judgeVerdict === verdict &&
    item.judgeCorrect === judgeCorrect &&
    item.correct === judgeCorrect;
  return { ok, answerParsed: parsed, verdict };
}

function bandOfTurn(band: string, name: string): 'peak' | 'off_peak' {
  if (band === 'peak' || band === 'off_peak') return band;
  fail(`${name} carries unknown band ${band}`);
}

function replayRecord(record: LaneRecord, name: string): {
  readonly replay: LmeRehearsalReplay;
  readonly unscored: readonly string[];
  readonly bands: { readonly peak: number; readonly offPeak: number };
} {
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) fail(`${name} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  if (record.lane !== 'longmemeval-s') fail(`${name} is lane ${record.lane}, not longmemeval-s`);
  if (record.judge !== true) fail(`${name} was dispatched without the judge; the pair this round bought is judged`);
  const style = answerStyleOf(record.arm);
  let mismatches = 0;
  let correct = 0;
  let answerFailures = 0;
  let peak = 0;
  let offPeak = 0;
  const unscored: string[] = [];
  for (const item of record.items) {
    const replayed = replayItem(item, style);
    if (!replayed.ok) mismatches += 1;
    if (item.correct) correct += 1;
    if (!replayed.answerParsed) answerFailures += 1;
    if (replayed.verdict === 'unparsed') unscored.push(item.id);
    if (bandOfTurn(item.answer.band, `${name} item ${item.id} answer`) === 'peak') peak += 1;
    else offPeak += 1;
    if (item.judge !== undefined) {
      if (bandOfTurn(item.judge.band, `${name} item ${item.id} judge`) === 'peak') peak += 1;
      else offPeak += 1;
    }
  }
  const items = record.items.length;
  const totalsAgree =
    record.totals.tasks === items &&
    record.totals.correct === correct &&
    Math.abs(record.totals.accuracy - round4(correct / items)) < 1e-9 &&
    record.totals.parseFailures === answerFailures;
  const { ceilingRespected, planComplete, judgeComplete, promptsHashed } = record.verdicts;
  return {
    replay: {
      items,
      mismatches,
      totalsAgree,
      verdictsOk: ceilingRespected && planComplete && judgeComplete && promptsHashed && record.stop === 'completed',
    },
    unscored,
    bands: { peak, offPeak },
  };
}

function deriveFixture(): void {
  const locusText = readText(LOCUS_FIXTURE, 'locus fixture');
  const locus = parseJson(locusText, 'locus fixture') as { readonly tasks: readonly LmeFactLocusTask[] };
  if (!Array.isArray(locus.tasks) || locus.tasks.length === 0) fail('the locus fixture carries no tasks');

  const loaded = ARMS.map((arm) => {
    const text = readText(join(repoRoot('.'), 'eval/results', arm.file), `arm record ${arm.file}`);
    const record = parseJson(text, `arm record ${arm.file}`) as LaneRecord;
    const { replay, unscored, bands } = replayRecord(record, arm.file);
    return { arm, text, record, replay, unscored, bands };
  });

  const ids = loaded[0]?.record.items.map((item) => item.id) ?? [];
  if (ids.length === 0) fail('the baseline record carries no items');
  const abstentionById = new Map(locus.tasks.map((task) => [task.id, task.abstention] as const));
  const abstention = ids.filter((id) => abstentionById.get(id) === true);

  const arms: LmeRehearsalArm[] = loaded.map(({ arm, text, record, replay, unscored, bands }) => {
    const byId = new Map(record.items.map((item) => [item.id, item.correct] as const));
    const outcomes = ids.map((id) => {
      const correct = byId.get(id);
      if (correct === undefined) fail(`arm ${arm.id} does not score task ${id}`);
      return correct ? '1' : '0';
    });
    const rows = deriveLocusRows(
      locus.tasks,
      record.items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
    );
    const classesById = new Map(rows.map((row) => [row.id, row.taskClass] as const));
    const taskClasses = ids
      .map((id) => {
        const taskClass = classesById.get(id);
        if (taskClass === undefined) fail(`locus rows do not cover task ${id}`);
        return LME_BUDGET_CLASS_CODES[taskClass];
      })
      .join('');
    return {
      id: arm.id,
      arm: record.arm,
      record: `eval/results/${arm.file}`,
      sha256: sha256(text),
      total: record.totals.tasks,
      correct: record.totals.correct,
      cny: record.totals.cny,
      calls: record.totals.calls,
      parseFailures: record.totals.parseFailures,
      unscored,
      outcomes: outcomes.join(''),
      taskClasses,
      bands,
      replay,
    };
  });

  const body = { schema: LME_REHEARSAL_SCHEMA, config: CONFIG, tasks: ids, abstention, arms };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-rehearsal-pair] derived ${FIXTURE} from the staged baseline and the fresh arm\n`);
}

function inputFromFixture(): LmeRehearsalInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<LmeRehearsalInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function verifyRecordHashes(input: LmeRehearsalInput): void {
  for (const arm of input.arms) {
    const path = join(repoRoot('.'), arm.record);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      fail(`arm record ${arm.record} named by the fixture is missing`);
    }
    if (sha256(text) !== arm.sha256) fail(`arm record ${arm.record} changed since the fixture was derived; re-derive it`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index === -1 ? '' : (argv[index + 1] ?? '');
  };
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flag('--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();
  verifyRecordHashes(input);

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as LmeRehearsalRecord;
    if (record.schema !== LME_REHEARSAL_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_REHEARSAL_SCHEMA} record`);
    }
    try {
      checkLmeRehearsalPair(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-rehearsal-pair] ${name}: the verdict recomputes to itself\n`);
    return;
  }

  let record: LmeRehearsalRecord;
  try {
    record = buildLmeRehearsalPair(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeRehearsalPairLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-rehearsal-pair] wrote ${recordFile}\n`);
  }
}

await main();

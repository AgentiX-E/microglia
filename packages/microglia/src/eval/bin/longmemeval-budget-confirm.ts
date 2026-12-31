/**
 * R496 confirm command: the two fresh LongMemEval-S budget-pair records in, one recomputable
 * verdict out.
 *
 *   pnpm eval:longmemeval-budget-confirm -- --derive
 *   pnpm eval:longmemeval-budget-confirm -- --record poc-longmemeval-budget-confirm-r496 --write
 *   pnpm eval:longmemeval-budget-confirm -- --check --record poc-longmemeval-budget-confirm-r496
 *
 * `--derive` replays both records — every item's stored reply is re-parsed with the lane's own
 * parser and judge-verdict reader, its correctness re-derived, its billing bands tallied and its
 * R493 task class re-derived from the rendered pack against the locus fixture — then writes the
 * fixture the module reads. `--check` re-hashes both arm records against the fixture and rebuilds
 * the record from the fixture bytes, refusing a drifted record.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_BUDGET_CLASS_CODES,
  LME_BUDGET_CONFIRM_SCHEMA,
  buildLmeBudgetConfirm,
  checkLmeBudgetConfirm,
  lmeBudgetConfirmLines,
  type LmeBudgetArm,
  type LmeBudgetArmId,
  type LmeBudgetConfirmInput,
  type LmeBudgetConfirmRecord,
  type LmeBudgetReplay,
} from '../longmemeval-budget-confirm.js';
import { deriveLocusRows, type LmeFactLocusTask } from '../longmemeval-fact-locus.js';
import {
  MEMORY_LANE_DISPATCH_SCHEMA,
  parseJudgeVerdict,
  type JudgeVerdict,
} from '../memory-lane-dispatch.js';
import { parseMemoryLaneCandidate } from '../memory-lane-adapters.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_BUDGET_CONFIRM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_BUDGET_CONFIRM_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-budget-confirm.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-budget-confirm.json';
const LOCUS_FIXTURE = join(repoRoot('.'), 'eval/fixtures/longmemeval-fact-locus.json');
const RECORD_NAME = 'poc-longmemeval-budget-confirm-r496';

const CONFIG = {
  alpha: 0.05,
  baselineDriftLimitPp: 2.5,
  maxDiscordance: 0.15,
  baselineCeilingCny: 3.1,
  treatmentCeilingCny: 5.4,
  armCeilingCalls: 1100,
  pairCeilingCny: 8.5,
  pairCeilingCalls: 2200,
  truncatedToFullGate: 6,
  fullNetGainGate: 5,
  mechanismRefuteAtOrBelow: 1,
} as const;

/** The fresh budget pair and the committed arm the fresh baseline is compared with. */
const ARMS: readonly {
  readonly id: LmeBudgetArmId;
  readonly file: string;
  readonly committedFile?: string;
}[] = [
  {
    id: 'baseline',
    file: 'poc-memory-lane-full-lme-window-r496.json',
    committedFile: 'poc-memory-lane-full-lme-window-r486.json',
  },
  { id: 'treatment', file: 'poc-memory-lane-full-lme-window-budget32k-r496.json' },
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
  process.stderr.write(`[longmemeval-budget-confirm] ${message}\n`);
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

/** Re-derive one item's correctness from its stored replies, exactly as `memory-lane-dispatch` did. */
function replayItem(item: LaneItem): { readonly ok: boolean; readonly answerParsed: boolean; readonly verdict: JudgeVerdict } {
  const parsed = parseMemoryLaneCandidate(item.answer.reply) !== undefined;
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
  readonly replay: LmeBudgetReplay;
  readonly unscored: readonly string[];
  readonly bands: { readonly peak: number; readonly offPeak: number };
} {
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) fail(`${name} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  if (record.lane !== 'longmemeval-s') fail(`${name} is lane ${record.lane}, not longmemeval-s`);
  if (record.judge !== true) fail(`${name} was dispatched without the judge; the pair this round bought is judged`);
  let mismatches = 0;
  let correct = 0;
  let answerFailures = 0;
  let peak = 0;
  let offPeak = 0;
  const unscored: string[] = [];
  for (const item of record.items) {
    const replayed = replayItem(item);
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
    const committedText =
      arm.committedFile === undefined
        ? undefined
        : readText(join(repoRoot('.'), 'eval/results', arm.committedFile), `committed record ${arm.committedFile}`);
    const committed =
      committedText === undefined ? undefined : (parseJson(committedText, `committed record ${arm.committedFile}`) as LaneRecord);
    if (committed !== undefined && record.arm !== committed.arm) {
      fail(`${arm.file} reads ${record.arm} but its committed counterpart reads ${committed.arm}`);
    }
    const { replay, unscored, bands } = replayRecord(record, arm.file);
    return { arm, text, record, committed, replay, unscored, bands };
  });

  const ids = loaded[0]?.record.items.map((item) => item.id) ?? [];
  if (ids.length === 0) fail('the baseline record carries no items');

  const arms: LmeBudgetArm[] = loaded.map(({ arm, text, record, committed, replay, unscored, bands }) => {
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
      ...(committed === undefined
        ? {}
        : { committedArm: committed.arm, committedCorrect: committed.totals.correct }),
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

  const body = { schema: LME_BUDGET_CONFIRM_SCHEMA, config: CONFIG, tasks: ids, arms };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-budget-confirm] derived ${FIXTURE} from two fresh arm records\n`);
}

function inputFromFixture(): LmeBudgetConfirmInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<LmeBudgetConfirmInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function verifyRecordHashes(input: LmeBudgetConfirmInput): void {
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
    const record = stored as LmeBudgetConfirmRecord;
    if (record.schema !== LME_BUDGET_CONFIRM_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_BUDGET_CONFIRM_SCHEMA} record`);
    }
    try {
      checkLmeBudgetConfirm(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-budget-confirm] ${name}: the verdict recomputes to itself\n`);
    return;
  }

  let record: LmeBudgetConfirmRecord;
  try {
    record = buildLmeBudgetConfirm(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeBudgetConfirmLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-budget-confirm] wrote ${recordFile}\n`);
  }
}

await main();

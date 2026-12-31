/**
 * R486 confirm command: the two fresh LongMemEval-S arm records in, one recomputable verdict out.
 *
 *   pnpm eval:longmemeval-confirm -- --derive
 *   pnpm eval:longmemeval-confirm -- --record poc-longmemeval-confirm-r486 --write
 *   pnpm eval:longmemeval-confirm -- --check --record poc-longmemeval-confirm-r486
 *
 * `--derive` replays both records — every item's stored reply is re-parsed with the lane's own
 * parser and judge-verdict reader and its correctness re-derived — then writes the fixture the
 * module reads. `--check` re-hashes both arm records against the fixture, rebuilds the record from
 * the fixture bytes and refuses a drifted record.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_CONFIRM_SCHEMA,
  buildLmeConfirm,
  checkLmeConfirm,
  lmeConfirmLines,
  type LmeConfirmArm,
  type LmeConfirmArmId,
  type LmeConfirmInput,
  type LmeConfirmRecord,
  type LmeConfirmReplay,
} from '../longmemeval-confirm.js';
import {
  MEMORY_LANE_DISPATCH_SCHEMA,
  parseJudgeVerdict,
  type JudgeVerdict,
} from '../memory-lane-dispatch.js';
import { parseMemoryLaneCandidate } from '../memory-lane-adapters.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_CONFIRM_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_CONFIRM_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-confirm.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-confirm.json';
const RECORD_NAME = 'poc-longmemeval-confirm-r486';

const CONFIG = {
  alpha: 0.05,
  baselineDriftLimitPp: 2.5,
  maxDiscordance: 0.1,
  ceilingCny: 6.4,
  ceilingCalls: 2200,
} as const;

/** The fresh pair and the committed arm each draw is compared with for the drift clause. */
const ARMS: readonly {
  readonly id: LmeConfirmArmId;
  readonly file: string;
  readonly committedFile: string;
}[] = [
  {
    id: 'baseline',
    file: 'poc-memory-lane-full-lme-window-r486.json',
    committedFile: 'poc-memory-lane-full-lme-window-r391.json',
  },
  {
    id: 'treatment',
    file: 'poc-memory-lane-full-lme-window-polarity-r486.json',
    committedFile: 'poc-memory-lane-full-lme-window-polarity-r395.json',
  },
];

type LaneItem = {
  readonly id: string;
  readonly answer: { readonly reply: string };
  readonly judge?: { readonly reply: string };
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
  process.stderr.write(`[longmemeval-confirm] ${message}\n`);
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

function replayRecord(record: LaneRecord, name: string): {
  readonly replay: LmeConfirmReplay;
  readonly unscored: readonly string[];
} {
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) fail(`${name} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  if (record.lane !== 'longmemeval-s') fail(`${name} is lane ${record.lane}, not longmemeval-s`);
  if (record.judge !== true) fail(`${name} was dispatched without the judge; the pair this round bought is judged`);
  let mismatches = 0;
  let correct = 0;
  let answerFailures = 0;
  const unscored: string[] = [];
  for (const item of record.items) {
    const replayed = replayItem(item);
    if (!replayed.ok) mismatches += 1;
    if (item.correct) correct += 1;
    if (!replayed.answerParsed) answerFailures += 1;
    if (replayed.verdict === 'unparsed') unscored.push(item.id);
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
      verdictsOk: ceilingRespected && planComplete && judgeComplete && promptsHashed,
    },
    unscored,
  };
}

function deriveFixture(): void {
  const loaded = ARMS.map((arm) => {
    const text = readText(join(repoRoot('.'), 'eval/results', arm.file), `arm record ${arm.file}`);
    const committedText = readText(
      join(repoRoot('.'), 'eval/results', arm.committedFile),
      `committed record ${arm.committedFile}`,
    );
    const record = parseJson(text, `arm record ${arm.file}`) as LaneRecord;
    const committed = parseJson(committedText, `committed record ${arm.committedFile}`) as LaneRecord;
    if (record.arm !== committed.arm) {
      fail(`${arm.file} reads ${record.arm} but its committed counterpart reads ${committed.arm}`);
    }
    const { replay, unscored } = replayRecord(record, arm.file);
    return { arm, text, record, committed, replay, unscored };
  });

  const ids = loaded[0]?.record.items.map((item) => item.id) ?? [];
  if (ids.length === 0) fail('the baseline record carries no items');

  const arms: LmeConfirmArm[] = loaded.map(({ arm, text, record, committed, replay, unscored }) => {
    const byId = new Map(record.items.map((item) => [item.id, item.correct] as const));
    const outcomes = ids.map((id) => {
      const correct = byId.get(id);
      if (correct === undefined) fail(`arm ${arm.id} does not score task ${id}`);
      return correct ? '1' : '0';
    });
    return {
      id: arm.id,
      arm: record.arm,
      record: `eval/results/${arm.file}`,
      sha256: sha256(text),
      committedArm: committed.arm,
      committedCorrect: committed.totals.correct,
      total: record.totals.tasks,
      correct: record.totals.correct,
      cny: record.totals.cny,
      calls: record.totals.calls,
      parseFailures: record.totals.parseFailures,
      unscored,
      outcomes: outcomes.join(''),
      replay,
    };
  });

  const body = { schema: LME_CONFIRM_SCHEMA, config: CONFIG, tasks: ids, arms };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-confirm] derived ${FIXTURE} from two fresh arm records\n`);
}

function inputFromFixture(): LmeConfirmInput {
  const text = readText(FIXTURE, 'fixture');
  const parsed = parseJson(text, 'fixture') as Omit<LmeConfirmInput, 'source'>;
  return { ...parsed, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function verifyRecordHashes(input: LmeConfirmInput): void {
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
    const record = stored as LmeConfirmRecord;
    if (record.schema !== LME_CONFIRM_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_CONFIRM_SCHEMA} record`);
    }
    try {
      checkLmeConfirm(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-confirm] ${name}: the verdict recomputes to itself\n`);
    return;
  }

  let record: LmeConfirmRecord;
  try {
    record = buildLmeConfirm(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeConfirmLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-confirm] wrote ${recordFile}\n`);
  }
}

await main();

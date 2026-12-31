/**
 * R498 readback command: the ten committed LongMemEval-S records and the R493 locus fixture in,
 * one recomputable error-audit record out.
 *
 *   pnpm eval:longmemeval-error-audit -- --derive
 *   pnpm eval:longmemeval-error-audit -- --write
 *   pnpm eval:longmemeval-error-audit -- --check --record poc-longmemeval-error-audit-r498
 *
 * `--derive` counts, per committed arm, the stored judge verdicts and splits the unparsed ones
 * into answer-unparsed and judge-tail items (empty reply at the 512-token cap), and writes for the
 * R496 pair one row per task with its class, verdicts, correctness and pack lengths; no token
 * text, no session text and no reply text is stored. `--write` and `--check` rebuild the record
 * from the fixture and compare bytes. Zero model calls, zero embedder calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ERROR_AUDIT_VERDICTS,
  LME_ERROR_AUDIT_FIXTURE_SCHEMA,
  LME_ERROR_AUDIT_SCHEMA,
  LME_JUDGE_CAP_TOKENS,
  buildErrorAudit,
  checkErrorAudit,
  errorAuditLines,
  type ErrorAuditArm,
  type ErrorAuditFixture,
  type ErrorAuditRecord,
  type ErrorAuditRow,
  type ErrorAuditVerdictValue,
} from '../longmemeval-error-audit.js';
import {
  LME_FACT_LOCUS_SCHEMA,
  deriveLocusRows,
  type LmeFactLocusTask,
  type LmeLocusRow,
} from '../longmemeval-fact-locus.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_ERROR_AUDIT_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_ERROR_AUDIT_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-error-audit.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-error-audit.json';
const RECORD_NAME = 'poc-longmemeval-error-audit-r498';
const LOCUS_REL = 'eval/fixtures/longmemeval-fact-locus.json';
const PRIMARY_ID = 'r496-window';
const TREATMENT_ID = 'r496-budget32k';

/** The ten committed 500-task LongMemEval-S arms, in the R493 order plus the R496 fresh pair. */
const ARMS: readonly { readonly id: string; readonly file: string }[] = [
  { id: 'r391-window', file: 'poc-memory-lane-full-lme-window-r391.json' },
  { id: 'r394-hybrid', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'r395-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'r397-tail', file: 'poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'r407-hybrid-polarity', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'r410-validity', file: 'poc-memory-lane-full-lme-polarity-validity-r410.json' },
  { id: 'r486-window', file: 'poc-memory-lane-full-lme-window-r486.json' },
  { id: 'r486-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r486.json' },
  { id: PRIMARY_ID, file: 'poc-memory-lane-full-lme-window-r496.json' },
  { id: TREATMENT_ID, file: 'poc-memory-lane-full-lme-window-budget32k-r496.json' },
];

type LocusFixture = {
  readonly schema: string;
  readonly dataset: ErrorAuditFixture['dataset'];
  readonly tasks: readonly LmeFactLocusTask[];
};

type LaneItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct: boolean;
  readonly parsed: boolean;
  readonly judgeVerdict: string | null;
  readonly judge?: {
    readonly reply: string;
    readonly usage: { readonly completionTokens: number };
  };
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly items: readonly LaneItem[];
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-error-audit] ${message}\n`);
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

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function readLane(file: string, name: string): { record: LaneRecord; text: string } {
  const text = readText(join(repoRoot('.'), 'eval/results', file), name);
  const record = parseJson(text, name) as LaneRecord;
  if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
    fail(`${file} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (record.lane !== 'longmemeval-s') fail(`${file} is lane ${record.lane}, not longmemeval-s`);
  return { record, text };
}

function verdictOf(item: LaneItem, label: string): ErrorAuditVerdictValue {
  const value = String(item.judgeVerdict);
  if (!(ERROR_AUDIT_VERDICTS as readonly string[]).includes(value)) {
    fail(`${label} ${item.id}: unexpected judge verdict ${value}`);
  }
  return value as ErrorAuditVerdictValue;
}

/** True when the item is an unparsed verdict with no judge reply: an empty reply at the cap. */
function isJudgeTail(item: LaneItem): boolean {
  if (item.judgeVerdict !== 'unparsed') return false;
  if (!item.parsed) return false;
  const judge = item.judge;
  return judge !== undefined && judge.reply === '' && judge.usage.completionTokens === LME_JUDGE_CAP_TOKENS;
}

function summarizeArm(id: string, file: string, text: string, record: LaneRecord): ErrorAuditArm {
  let yes = 0;
  let no = 0;
  let unparsed = 0;
  let answerUnparsed = 0;
  let judgeTail = 0;
  for (const item of record.items) {
    const verdict = verdictOf(item, file);
    if (verdict === 'yes') yes += 1;
    else if (verdict === 'no') no += 1;
    else {
      unparsed += 1;
      if (!item.parsed) answerUnparsed += 1;
      else judgeTail += 1;
    }
  }
  const tailItems = record.items.filter((item) => item.judgeVerdict === 'unparsed' && item.parsed);
  const tailAtCap = tailItems.every((item) => isJudgeTail(item));
  return {
    id,
    arm: record.arm,
    record: `eval/results/${file}`,
    sha256: sha256(text),
    tasks: record.items.length,
    yes,
    no,
    unparsed,
    answerUnparsed,
    judgeTail,
    tailAtCap,
  };
}

function pairRows(
  locus: LocusFixture,
  baseline: LaneRecord,
  treatment: LaneRecord,
): ErrorAuditRow[] {
  const baselineRows = deriveLocusRows(
    locus.tasks,
    baseline.items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
  );
  const treatmentRows = deriveLocusRows(
    locus.tasks,
    treatment.items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
  );
  const baseById = new Map(baseline.items.map((item) => [item.id, item] as const));
  const trtById = new Map(treatment.items.map((item) => [item.id, item] as const));
  const baseRowById = new Map<string, LmeLocusRow>(baselineRows.map((row) => [row.id, row] as const));
  const trtRowById = new Map<string, LmeLocusRow>(treatmentRows.map((row) => [row.id, row] as const));
  const rows: ErrorAuditRow[] = [];
  for (const task of locus.tasks) {
    const base = baseById.get(task.id);
    const trt = trtById.get(task.id);
    const baseRow = baseRowById.get(task.id);
    const trtRow = trtRowById.get(task.id);
    if (base === undefined || trt === undefined || baseRow === undefined || trtRow === undefined) {
      fail(`task ${task.id} is missing from the R496 pair records`);
    }
    rows.push({
      id: task.id,
      type: task.type,
      baseClass: baseRow.taskClass,
      trtClass: trtRow.taskClass,
      baseCorrect: base.correct,
      trtCorrect: trt.correct,
      baseVerdict: verdictOf(base, 'baseline'),
      trtVerdict: verdictOf(trt, 'treatment'),
      baseTail: base.judgeVerdict === 'unparsed' && base.parsed,
      trtTail: trt.judgeVerdict === 'unparsed' && trt.parsed,
      baseChars: base.pack.rendered.length,
      trtChars: trt.pack.rendered.length,
    });
  }
  return rows;
}

function deriveFixture(): void {
  const locusText = readText(join(repoRoot('.'), LOCUS_REL), 'locus fixture');
  const locus = parseJson(locusText, 'locus fixture') as LocusFixture;
  if (locus.schema !== LME_FACT_LOCUS_SCHEMA) fail(`locus fixture is not ${LME_FACT_LOCUS_SCHEMA}`);
  const arms: ErrorAuditArm[] = [];
  const lanes = new Map<string, LaneRecord>();
  for (const entry of ARMS) {
    const lane = readLane(entry.file, `arm record ${entry.file}`);
    lanes.set(entry.id, lane.record);
    arms.push(summarizeArm(entry.id, entry.file, lane.text, lane.record));
  }
  const baseline = lanes.get(PRIMARY_ID);
  const treatment = lanes.get(TREATMENT_ID);
  if (baseline === undefined || treatment === undefined) fail('the R496 pair records are missing from the arm list');
  const rows = pairRows(locus, baseline, treatment);
  const fixture: ErrorAuditFixture = {
    schema: LME_ERROR_AUDIT_FIXTURE_SCHEMA,
    dataset: locus.dataset,
    judgeCap: LME_JUDGE_CAP_TOKENS,
    arms,
    primary: PRIMARY_ID,
    treatment: TREATMENT_ID,
    rows,
  };
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  process.stdout.write(`[longmemeval-error-audit] derived ${FIXTURE} from ${arms.length} arms and ${rows.length} pair rows\n`);
}

function inputFromFixture(): { fixture: ErrorAuditFixture; source: { path: string; sha256: string } } {
  const text = readText(FIXTURE, 'error-audit fixture');
  const fixture = parseJson(text, 'error-audit fixture') as ErrorAuditFixture;
  if (fixture.schema !== LME_ERROR_AUDIT_FIXTURE_SCHEMA) {
    fail(`fixture is not a ${LME_ERROR_AUDIT_FIXTURE_SCHEMA} fixture`);
  }
  return { fixture, source: { path: FIXTURE_REL, sha256: sha256(text) } };
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--derive')) {
    deriveFixture();
    return;
  }
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const { fixture, source } = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as ErrorAuditRecord;
    if (record.schema !== LME_ERROR_AUDIT_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_ERROR_AUDIT_SCHEMA} record`);
    }
    try {
      checkErrorAudit(record, fixture, source);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-error-audit] ${name}: the record recomputes to itself\n`);
    return;
  }

  let record: ErrorAuditRecord;
  try {
    record = buildErrorAudit(fixture, source);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of errorAuditLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-error-audit] wrote ${recordFile}\n`);
  }
}

main();

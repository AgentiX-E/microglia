/**
 * R490 — the public submission pack for the LongMemEval-S lane: a Harness Card, the committed arms
 * as rows, and the Hugging Face dataset card of the derived task metadata.
 *
 * The rule this pack follows is the one R325 set for the ALFWorld pack: a submission names its
 * command, its bytes and its reading, and says what it does not claim. Two sentences decide this
 * one. First, `officialSubmission: false` — the LongMemEval results table has not received a row
 * from this project, and nothing in this record is a leaderboard entry. Second, no memory gain is
 * claimed on this lane: R486's pre-registered contrast came back null (delta -0.20 pp, exact
 * McNemar p = 1) and R488 closed the read-side admission question (evidence admitted 96.8-98.0%,
 * placement a symptom of retrieval, not a lever). So the pack is a *harness card*: the dataset,
 * the model, the judge, the eight committed arms with their committed bills, and the one card that
 * can be published without a claim — the dataset card for the derived task metadata.
 *
 * Everything is recomputed from bytes already in the repository: no model call, no network request,
 * CNY 0. `submissionCard` is a pure function of the record's dataset and arms, so the card file
 * `submission/longmemeval-s/README.md` cannot drift from the record that names it.
 */
import { createHash } from 'node:crypto';

export const LME_SUBMISSION_SCHEMA = 'microglia.longmemeval-submission/1';
export const LME_SUBMISSION_METRIC = 'longmemeval-submission@harness-card@committed-arm/1';

/** The path the dataset card is written to, relative to the repository root. */
export const LME_SUBMISSION_CARD_PATH = 'submission/longmemeval-s/README.md';

export type LmeSubmissionArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly cny: number;
  readonly calls: number;
};

export type LmeSubmissionType = {
  readonly type: string;
  readonly tasks: number;
};

export type LmeSubmissionDataset = {
  readonly name: string;
  readonly release: string;
  readonly tasks: number;
  readonly fixtureSha256: string;
  readonly columns: readonly string[];
  readonly types: readonly LmeSubmissionType[];
};

export type LmeSubmissionInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: LmeSubmissionDataset;
  readonly model: string;
  readonly judge: boolean;
  readonly arms: readonly LmeSubmissionArm[];
};

export type LmeSubmissionRow = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly correct: number;
  readonly tasks: number;
  readonly accuracyPp: number;
  readonly cny: number;
  readonly calls: number;
  readonly cnyPerTask: number;
};

export type LmeSubmissionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: LmeSubmissionDataset;
  readonly model: string;
  readonly judge: boolean;
  readonly board: {
    readonly name: string;
    readonly metric: string;
    readonly split: string;
    readonly officialSubmission: boolean;
    readonly claimed: boolean;
  };
  readonly arms: readonly LmeSubmissionRow[];
  readonly cost: { readonly cny: number; readonly calls: number };
  readonly cardPath: string;
  readonly cardSha256: string;
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  'No leaderboard entry: officialSubmission is false and the LongMemEval results table has not received a row from this project.',
  'No memory gain is claimed on this lane: the pre-registered R486 contrast was null (delta -0.20 pp, exact McNemar p = 1) and R488 closed read-side admission.',
  'The dataset card describes derived task metadata (id, type, official answer session ids) only; it redistributes no conversations and no answers.',
  'Each arm is one committed pass at temperature 0 under a per-run ceiling; costs are the bills those records carry, not a price list.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function rowOf(arm: LmeSubmissionArm): LmeSubmissionRow {
  return {
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    correct: arm.correct,
    tasks: arm.tasks,
    accuracyPp: round4((100 * arm.correct) / arm.tasks),
    cny: arm.cny,
    calls: arm.calls,
    cnyPerTask: round4(arm.cny / arm.tasks),
  };
}

/** The Hugging Face dataset card of the derived task metadata, as a pure function of the record's inputs. */
export function submissionCard(dataset: LmeSubmissionDataset, arms: readonly LmeSubmissionRow[]): string {
  const types = dataset.types.map((entry) => `| \`${entry.type}\` | ${entry.tasks} |`).join('\n');
  const armLines = arms
    .map((arm) => `| \`${arm.id}\` | \`${arm.arm}\` | ${arm.correct}/${arm.tasks} | ${arm.accuracyPp} | ${arm.cny} |`)
    .join('\n');
  return `---
pretty_name: microglia LongMemEval-S derived task metadata
license: mit
language:
- en
tags:
- agent-memory
- long-horizon-memory
- evaluation
size_categories:
- n<1K
---

# microglia LongMemEval-S derived task metadata

Derived task metadata for the 500-task LongMemEval-S split: for each official question, its
\`question_id\`, its \`question_type\` and its official \`answer_session_ids\`. No conversation text,
no answer string and no model output is redistributed here; the upstream release is named below and
stays the source of truth.

## Upstream

- Dataset: ${dataset.name}
- Release: ${dataset.release}
- Full fixture sha256 read by \`--derive\`: \`${dataset.fixtureSha256}\`
- Tasks: ${dataset.tasks}

## Columns

| column | type | meaning |
| --- | --- | --- |
| \`id\` | string | official \`question_id\` |
| \`type\` | string | official \`question_type\` |
| \`answerSessions\` | list<string> | official \`answer_session_ids\` (formatted as \`(<id>)\` markers in a rendered pack) |

## Question types

| type | tasks |
| --- | ---: |
${types}

## Recompute

The fixture \`eval/fixtures/longmemeval-read-admission.json\` is derived from the upstream release,
never hand-edited. Rebuild it with:

\`\`\`bash
pnpm eval:lane-full-fixtures -- --lanes longmemeval-s --out-dir /tmp/lme-full
pnpm eval:longmemeval-read-admission -- --derive --full-fixture /tmp/lme-full/longmemeval-full.json
\`\`\`

## Committed arms that read these tasks

The arms below were scored on this split by the microglia memory-lane harness. They are listed as a
harness record, not as a leaderboard entry: \`officialSubmission\` is false and no memory gain is
claimed (the pre-registered R486 contrast was null).

| arm id | memory layer | correct/tasks | accuracy pp | CNY |
| --- | --- | ---: | ---: | ---: |
${armLines}
`;
}

function validate(input: LmeSubmissionInput): void {
  const { dataset, arms } = input;
  if (!/^[0-9a-f]{64}$/.test(dataset.fixtureSha256)) {
    throw new RangeError('fixtureSha256 must be a sha256 hex digest');
  }
  if (dataset.tasks <= 0) throw new RangeError('dataset tasks must be positive');
  if (!dataset.columns.includes('answerSessions')) {
    throw new RangeError('the dataset card needs the answerSessions column');
  }
  const typeTotal = dataset.types.reduce((sum, entry) => sum + entry.tasks, 0);
  if (typeTotal !== dataset.tasks) {
    throw new RangeError(`question types sum to ${typeTotal} tasks, not ${dataset.tasks}`);
  }
  if (arms.length === 0) throw new RangeError('a submission pack needs at least one arm');
  if (new Set(arms.map((arm) => arm.id)).size !== arms.length) {
    throw new RangeError('arm ids must be unique');
  }
  for (const arm of arms) {
    if (arm.tasks !== dataset.tasks) {
      throw new RangeError(`arm ${arm.id} scored ${arm.tasks} tasks, not ${dataset.tasks}`);
    }
    if (arm.correct < 0 || arm.correct > arm.tasks) {
      throw new RangeError(`arm ${arm.id} answers ${arm.correct} of ${arm.tasks} correctly`);
    }
    if (arm.cny < 0 || arm.calls < 0) throw new RangeError(`arm ${arm.id} carries a negative bill`);
  }
}

export function buildLmeSubmission(input: LmeSubmissionInput): LmeSubmissionRecord {
  validate(input);
  const rows = input.arms.map(rowOf);
  const card = submissionCard(input.dataset, rows);
  return {
    schema: input.schema,
    metric: LME_SUBMISSION_METRIC,
    source: input.source,
    dataset: input.dataset,
    model: input.model,
    judge: input.judge,
    board: {
      name: 'LongMemEval-S judge accuracy',
      metric: 'judge accuracy over 500 tasks',
      split: 'official 500-task split',
      officialSubmission: false,
      claimed: false,
    },
    arms: rows,
    cost: {
      cny: round4(input.arms.reduce((sum, arm) => sum + arm.cny, 0)),
      calls: input.arms.reduce((sum, arm) => sum + arm.calls, 0),
    },
    cardPath: LME_SUBMISSION_CARD_PATH,
    cardSha256: sha256(card),
    limitations: LIMITATIONS,
  };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function checkLmeSubmission(record: LmeSubmissionRecord, input: LmeSubmissionInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLmeSubmission(input))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function lmeSubmissionLines(record: LmeSubmissionRecord): string[] {
  return [
    `metric: ${record.metric}`,
    `dataset: ${record.dataset.name}, ${record.dataset.tasks} tasks, fixture sha256 ${record.dataset.fixtureSha256}`,
    `board: ${record.board.name} (${record.board.metric}), split ${record.board.split}, officialSubmission ${record.board.officialSubmission}, claimed ${record.board.claimed}`,
    ...record.arms.map(
      (arm) =>
        `arm ${arm.id}: ${arm.arm} ${arm.correct}/${arm.tasks} = ${arm.accuracyPp} pp, CNY ${arm.cny} (${arm.cnyPerTask}/task), ${arm.calls} calls`,
    ),
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
    `card: ${record.cardPath} sha256 ${record.cardSha256}`,
  ];
}

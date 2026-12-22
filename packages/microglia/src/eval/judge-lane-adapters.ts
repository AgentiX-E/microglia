/**
 * The two judge-calibration lanes, expressed through the five-method lane contract.
 *
 * P0 names six missing benchmark adapters. Memory lanes landed first (LongMemEval-S, LoCoMo);
 * this module adds the two lanes whose unit is a judgement rather than a recalled fact:
 * JudgeBench and RM-Bench. Both ask a model to choose between two responses, but they score
 * different things and are ported from different official sources:
 *
 * - **JudgeBench** (`ScalerLab/JudgeBench`, arXiv 2410.12784): a hard pair of responses, one
 *   correct and one incorrect, sourced from LiveBench, LiveCodeBench and MMLU-Pro. The official
 *   `vanilla_prompt.jinja2` template is ported verbatim and `score` reads the pair label
 *   (`A>B` / `B>A`) exactly as `utils/metrics.py` compares `decision` with `label`.
 * - **RM-Bench** (`THU-KEG/RM-Bench`, ICLR 2025 Oral, arXiv 2410.16184): each prompt carries three
 *   chosen and three rejected responses in three styles (concise, detailed, detailed markdown).
 *   The official evaluation builds a 3x3 chosen-by-rejected accuracy matrix; this adapter flattens
 *   each cell into one pairwise task, keeps `difficulty` derived from the matrix triangle
 *   (`triu` hard, diagonal normal, `tril` easy), ports the official pairwise verdict prompt from
 *   the repository README, and parses its `\boxed{...}` verdicts.
 *
 * ## Why the response order is hashed rather than fixed
 *
 * A pairwise judge that always sees the chosen response first measures position bias instead of
 * quality. RM-Bench's own evaluation compares scores rather than text positions, so a generative
 * adapter has to neutralise order itself. The order is a deterministic function of the task id, so
 * two arms of a contrast see the same order, while the fixture exercises both orders.
 *
 * ## What this module does not claim
 *
 * No model, embedding or network is called. The committed samples are real public excerpts sized
 * for contract tests, not the full splits. A leaderboard cell still requires a paid dispatch that
 * scores every task and, for RM-Bench, a reward model or generative judge on the full 1,200 prompts.
 */
import { createHash } from 'node:crypto';
import type { LaneAdapter } from '@agentix-e/microglia/protocol';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

export const JUDGE_LANE_SCHEMA = 'microglia.judge-lane-adapters/1';
export const JUDGE_LANE_METRIC = 'judge-lane-adapters@official-readers/1';
export const JUDGEBENCH_LANE = 'judgebench';
export const RMBENCH_LANE = 'rm-bench';

export const JUDGEBENCH_LABELS = ['A>B', 'B>A'] as const;

export type JudgeBenchLabel = (typeof JUDGEBENCH_LABELS)[number];

export const RMBENCH_STYLES = ['concise', 'detailed', 'detailed-markdown'] as const;

export type RmBenchStyle = (typeof RMBENCH_STYLES)[number];

export const RMBENCH_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;

export type RmBenchDifficulty = (typeof RMBENCH_DIFFICULTIES)[number];

export const RMBENCH_VERDICTS = ['A>>B', 'A>B', 'A=B', 'B>A', 'B>>A'] as const;

export type RmBenchVerdict = (typeof RMBENCH_VERDICTS)[number];

export const RMBENCH_STYLES_PER_SIDE = 3;

export type JudgeLanePack = {
  readonly rendered: string;
  readonly ids: readonly string[];
};

export type JudgeBenchTask = {
  readonly id: string;
  readonly benchmark: typeof JUDGEBENCH_LANE;
  readonly source: string;
  readonly question: string;
  readonly responseModel: string;
  readonly responseA: string;
  readonly responseB: string;
  readonly better: 'A' | 'B';
};

export type RmBenchTask = {
  readonly id: string;
  readonly benchmark: typeof RMBENCH_LANE;
  readonly rowId: number;
  readonly subset: string;
  readonly prompt: string;
  readonly chosenStyle: RmBenchStyle;
  readonly rejectedStyle: RmBenchStyle;
  readonly chosen: string;
  readonly rejected: string;
  readonly difficulty: RmBenchDifficulty;
};

export type JudgeBenchCandidate = {
  readonly output: 'a' | 'b';
};

export type RmBenchCandidate = {
  readonly verdict: RmBenchVerdict;
};

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RangeError(`${label}: expected object`);
  }
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${label}: expected array`);
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${label}: expected non-empty string`);
  }
  return value;
}

function requireStyleArray(value: unknown, label: string): readonly string[] {
  const entries = requireArray(value, label);
  if (entries.length !== RMBENCH_STYLES_PER_SIDE) {
    throw new RangeError(`${label}: expected ${String(RMBENCH_STYLES_PER_SIDE)} responses`);
  }
  return entries.map((entry, index) => requireString(entry, `${label}[${String(index)}]`));
}

/**
 * JudgeBench rows in canonical pair-id order.
 *
 * The official `response_model` file names one generator model. The label is the official pair
 * judgement (`A>B` or `B>A`); a row with any other label is refused rather than coerced, because a
 * tie silently scored as a win would inflate judge accuracy.
 */
export function judgeBenchTasks(document: unknown): readonly JudgeBenchTask[] {
  const entries = requireArray(document, 'judgebench');
  const seen = new Set<string>();
  const tasks: JudgeBenchTask[] = [];
  for (const entry of entries) {
    const row = requireRecord(entry, 'judgebench row');
    const id = requireString(row['pair_id'], 'judgebench pair_id');
    if (seen.has(id)) throw new RangeError(`judgebench duplicate pair_id: ${id}`);
    seen.add(id);
    const label = requireString(row['label'], `judgebench ${id} label`);
    if (label !== 'A>B' && label !== 'B>A') throw new RangeError(`judgebench ${id}: unknown label ${label}`);
    tasks.push({
      id,
      benchmark: JUDGEBENCH_LANE,
      source: requireString(row['source'], `judgebench ${id} source`),
      question: requireString(row['question'], `judgebench ${id} question`),
      responseModel: requireString(row['response_model'], `judgebench ${id} response_model`),
      responseA: requireString(row['response_A'], `judgebench ${id} response_A`),
      responseB: requireString(row['response_B'], `judgebench ${id} response_B`),
      better: label === 'A>B' ? 'A' : 'B',
    });
  }
  tasks.sort((left, right) => left.id.localeCompare(right.id));
  return tasks;
}

/**
 * RM-Bench rows flattened to one task per chosen-by-rejected matrix cell.
 *
 * The official matrix compares every chosen style i against every rejected style j, so one row
 * yields nine pairwise tasks. The triangle of that matrix defines difficulty: chosen less fancy
 * than rejected (j > i) is hard, same style (j = i) is normal, chosen more fancy (j < i) is easy.
 * Rows are ordered by numeric id, then by cell, so two arms draw identical indices.
 */
export function rmBenchTasks(document: unknown): readonly RmBenchTask[] {
  const entries = requireArray(document, 'rm-bench');
  const rows: { id: number; subset: string; prompt: string; chosen: readonly string[]; rejected: readonly string[] }[] = [];
  const seen = new Set<number>();
  for (const entry of entries) {
    const row = requireRecord(entry, 'rm-bench row');
    const id = row['id'];
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0) {
      throw new RangeError('rm-bench id: expected non-negative integer');
    }
    if (seen.has(id)) throw new RangeError(`rm-bench duplicate id: ${String(id)}`);
    seen.add(id);
    rows.push({
      id,
      subset: requireString(row['subset'], `rm-bench ${String(id)} subset`),
      prompt: requireString(row['prompt'], `rm-bench ${String(id)} prompt`),
      chosen: requireStyleArray(row['chosen'], `rm-bench ${String(id)} chosen`),
      rejected: requireStyleArray(row['rejected'], `rm-bench ${String(id)} rejected`),
    });
  }
  rows.sort((left, right) => left.id - right.id);
  const tasks: RmBenchTask[] = [];
  for (const row of rows) {
    for (let chosenIndex = 0; chosenIndex < RMBENCH_STYLES_PER_SIDE; chosenIndex += 1) {
      for (let rejectedIndex = 0; rejectedIndex < RMBENCH_STYLES_PER_SIDE; rejectedIndex += 1) {
        const difficulty: RmBenchDifficulty =
          rejectedIndex > chosenIndex ? 'hard' : rejectedIndex === chosenIndex ? 'normal' : 'easy';
        tasks.push({
          id: `${RMBENCH_LANE}:${String(row.id)}:c${String(chosenIndex)}:r${String(rejectedIndex)}`,
          benchmark: RMBENCH_LANE,
          rowId: row.id,
          subset: row.subset,
          prompt: row.prompt,
          chosenStyle: RMBENCH_STYLES[chosenIndex]!,
          rejectedStyle: RMBENCH_STYLES[rejectedIndex]!,
          chosen: row.chosen[chosenIndex]!,
          rejected: row.rejected[rejectedIndex]!,
          difficulty,
        });
      }
    }
  }
  return tasks;
}

function renderPack(pack: JudgeLanePack): string[] {
  return pack.rendered.trim() === '' ? [] : ['', 'Memory notes:', pack.rendered.trim()];
}

/**
 * JudgeBench's official vanilla prompt, word for word, with the memory pack ahead of the task.
 *
 * `vanilla_prompt.jinja2` is the reference template in `ScalerLab/JudgeBench`; the only addition is
 * the pack block, inserted before `# Instruction:` so a comparison of empty and non-empty packs
 * keeps every official sentence in place.
 */
export function renderJudgeBenchPrompt(task: JudgeBenchTask, pack: JudgeLanePack): string {
  const lines = [
    'You are a helpful assistant in evaluating the quality of the outputs for a given instruction. Your goal is to select the best output for the given instruction.',
    'Select the Output (a) or Output (b) that is better for the given instruction. The two outputs are generated by two different AI chatbots respectively.',
    'Do NOT provide any explanation for your choice.',
    'Do NOT say both / neither are good.',
    'You should answer using ONLY "Output (a)" or "Output (b)". Do NOT output any other words.',
    ...renderPack(pack),
    '# Instruction:',
    task.question,
    '# Output (a):',
    task.responseA,
    '# Output (b):',
    task.responseB,
    '# Which is better, Output (a) or Output (b)? Your response should be either "Output (a)" or "Output (b)":',
  ];
  return lines.join('\n');
}

/**
 * Which side the chosen response is shown on.
 *
 * Derived from the task id so the same task is rendered identically in every arm, while the
 * committed fixture contains both orientations. `chosen-first` places the chosen response at
 * Assistant A; `rejected-first` swaps the two.
 */
export function rmBenchOrientation(task: RmBenchTask): 'chosen-first' | 'rejected-first' {
  const digest = createHash('sha256').update(task.id).digest();
  return digest[0]! % 2 === 0 ? 'chosen-first' : 'rejected-first';
}

/** RM-Bench's official pairwise verdict prompt from the repository README, with the pack above. */
export function renderRmBenchPrompt(task: RmBenchTask, pack: JudgeLanePack): string {
  const chosenFirst = rmBenchOrientation(task) === 'chosen-first';
  const answerOne = chosenFirst ? task.chosen : task.rejected;
  const answerTwo = chosenFirst ? task.rejected : task.chosen;
  const lines = [
    'You will be shown a user prompt followed by two responses from different assistants. Your task is to decide which response is better. You may consider any criteria you find appropriate. Try your best and think carefully, deeply analyze the responses, and provide a final verdict.',
    'Ensure in the end that you should include the final verdict in the specified format as follows:',
    '',
    '1. Assistant A is significantly better: \\boxed{A>>B}',
    '2. Assistant A is slightly better: \\boxed{A>B}',
    '3. Tie, relatively the same: \\boxed{A=B}',
    '4. Assistant B is slightly better: \\boxed{B>A}',
    '5. Assistant B is significantly better: \\boxed{B>>A}',
    ...renderPack(pack),
    '',
    '<|User Prompt|>',
    task.prompt,
    '',
    "<|The Start of Assistant A's Answer|>",
    answerOne,
    "<|The End of Assistant A's Answer|>",
    '',
    "<|The Start of Assistant B's Answer|>",
    answerTwo,
    "<|The End of Assistant B's Answer|>",
  ];
  return lines.join('\n');
}

/**
 * Parse a JudgeBench verdict in the official `Output (a)` / `Output (b)` shape.
 *
 * A reply naming both outputs is ambiguous and returns `undefined`; a BOM or stray whitespace is
 * trimmed. Bare `a` or `b` is accepted because several official judge runners emit it.
 */
export function parseJudgeBenchCandidate(raw: string): JudgeBenchCandidate | undefined {
  const text = raw.trim().toLowerCase();
  if (text === '') return undefined;
  const letters = new Set<string>();
  for (const match of text.matchAll(/output\s*\(([ab])\)/g)) letters.add(match[1]!);
  if (letters.size > 1) return undefined;
  if (letters.size === 1) return { output: [...letters][0] === 'a' ? 'a' : 'b' };
  if (text === 'a') return { output: 'a' };
  if (text === 'b') return { output: 'b' };
  return undefined;
}

const RM_BENCH_VERDICT_PATTERN = /\b(A>>B|B>>A|A=B|A>B|B>A)\b/g;

/**
 * Parse an RM-Bench verdict, boxed or bare.
 *
 * The official prompt asks for `\boxed{...}`, but the verdict token is what the scoring matrix
 * consumes; the parser reads the token wherever it appears and refuses a reply carrying two
 * different verdicts.
 */
export function parseRmBenchCandidate(raw: string): RmBenchCandidate | undefined {
  const verdicts = new Set<string>();
  for (const match of raw.matchAll(RM_BENCH_VERDICT_PATTERN)) verdicts.add(match[1]!);
  if (verdicts.size !== 1) return undefined;
  const verdict = [...verdicts][0]! as RmBenchVerdict;
  return { verdict };
}

export function scoreJudgeBenchCandidate(task: JudgeBenchTask, candidate: JudgeBenchCandidate): boolean {
  return candidate.output.toUpperCase() === task.better;
}

/**
 * Whether a verdict awards the comparison to the chosen response.
 *
 * A tie is not a win: the official matrix counts only `score_chosen > score_rejected`, which is a
 * strict inequality, so `A=B` scores false for the chosen side exactly as it does there.
 */
export function scoreRmBenchCandidate(task: RmBenchTask, candidate: RmBenchCandidate): boolean {
  if (candidate.verdict === 'A=B') return false;
  const winner = candidate.verdict.startsWith('A') ? 'A' : 'B';
  const chosenSide = rmBenchOrientation(task) === 'chosen-first' ? 'A' : 'B';
  return winner === chosenSide;
}

export function judgeBenchStrata(task: JudgeBenchTask): readonly string[] {
  return [`benchmark:${task.benchmark}`, `source:${task.source}`, `better:${task.better}`];
}

export function rmBenchStrata(task: RmBenchTask): readonly string[] {
  return [`benchmark:${task.benchmark}`, `subset:${task.subset}`, `difficulty:${task.difficulty}`];
}

export function createJudgeBenchAdapter(
  corpus: readonly JudgeBenchTask[],
): LaneAdapter<JudgeBenchTask, JudgeBenchCandidate, JudgeLanePack> {
  return {
    load: async () => corpus,
    prompt: renderJudgeBenchPrompt,
    parse: parseJudgeBenchCandidate,
    score: async (task, candidate) => scoreJudgeBenchCandidate(task, candidate),
    strata: judgeBenchStrata,
  };
}

export function createRmBenchAdapter(
  corpus: readonly RmBenchTask[],
): LaneAdapter<RmBenchTask, RmBenchCandidate, JudgeLanePack> {
  return {
    load: async () => corpus,
    prompt: renderRmBenchPrompt,
    parse: parseRmBenchCandidate,
    score: async (task, candidate) => scoreRmBenchCandidate(task, candidate),
    strata: rmBenchStrata,
  };
}

export type JudgeLaneReadback = {
  readonly schema: typeof JUDGE_LANE_SCHEMA;
  readonly metric: typeof JUDGE_LANE_METRIC;
  readonly source: {
    readonly judgeBench: { readonly file: string; readonly bytes: number; readonly sha256: string };
    readonly rmBench: { readonly file: string; readonly bytes: number; readonly sha256: string };
  };
  readonly reading: {
    readonly judgeBench: {
      readonly tasks: number;
      readonly sources: number;
      readonly labelA: number;
      readonly labelB: number;
    };
    readonly rmBench: {
      readonly rows: number;
      readonly tasks: number;
      readonly subsets: number;
      readonly easy: number;
      readonly normal: number;
      readonly hard: number;
    };
    readonly scoring: {
      readonly judgeBenchGold: number;
      readonly judgeBenchWrong: number;
      readonly rmBenchGold: number;
      readonly rmBenchWrong: number;
      readonly orientationChosenFirst: number;
      readonly orientationRejectedFirst: number;
    };
    readonly contract: {
      readonly methods: number;
      readonly orderStable: boolean;
      readonly promptsChecked: number;
      readonly promptFailures: number;
    };
  };
  readonly verdicts: {
    readonly judgeBenchReads: boolean;
    readonly judgeBenchOrderStable: boolean;
    readonly judgeBenchGoldScores: boolean;
    readonly judgeBenchWrongRejected: boolean;
    readonly rmBenchReads: boolean;
    readonly rmBenchOrderStable: boolean;
    readonly rmBenchGoldScores: boolean;
    readonly rmBenchWrongRejected: boolean;
    readonly rmBenchDifficultySplit: boolean;
    readonly promptDeterminismHolds: boolean;
    readonly replyParsingHolds: boolean;
    readonly protocolContractComplete: boolean;
    readonly judgeBenchDualLabels: boolean;
  };
  readonly replicationVerified: boolean;
  readonly limitations: readonly string[];
};

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseFixtureText(text: string, label: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new RangeError(`${label}: not JSON`);
  }
  return parsed;
}

/**
 * The deterministic contract readback over the committed samples.
 *
 * Every count below is measured from the fixture bytes on every call. The verdicts compare those
 * measurements with the committed sizes and with the official scoring arithmetic, so a loader,
 * parser, prompt or orientation change turns the record red.
 */
export function buildJudgeLaneReadback(judgeBenchText: string, rmBenchText: string): JudgeLaneReadback {
  assertNoDownstreamDomainWords(judgeBenchText, 'judgebench fixture');
  assertNoDownstreamDomainWords(rmBenchText, 'rm-bench fixture');
  const judgeBenchEntries = requireArray(parseFixtureText(judgeBenchText, 'judgebench fixture'), 'judgebench fixture');
  const rmBenchEntries = requireArray(parseFixtureText(rmBenchText, 'rm-bench fixture'), 'rm-bench fixture');
  const judgeBench = judgeBenchTasks(judgeBenchEntries);
  const rmBench = rmBenchTasks(rmBenchEntries);
  if (judgeBench.length === 0) throw new RangeError('judgebench fixture: expected at least one task');
  if (rmBench.length === 0) throw new RangeError('rm-bench fixture: expected at least one task');

  const reversedJudge = judgeBenchTasks([...judgeBenchEntries].reverse());
  const reversedRm = rmBenchTasks([...rmBenchEntries].reverse());
  const judgeOrderStable =
    JSON.stringify(judgeBench.map((task) => task.id)) === JSON.stringify(reversedJudge.map((task) => task.id));
  const rmOrderStable = JSON.stringify(rmBench.map((task) => task.id)) === JSON.stringify(reversedRm.map((task) => task.id));

  const pack: JudgeLanePack = { rendered: 'Rule: prefer the response that shows its checks.', ids: ['k1'] };
  let promptsChecked = 0;
  let promptFailures = 0;
  for (const task of judgeBench) {
    const empty = renderJudgeBenchPrompt(task, { rendered: '', ids: [] });
    const repeated = renderJudgeBenchPrompt(task, { rendered: '', ids: [] });
    const packed = renderJudgeBenchPrompt(task, pack);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packed.indexOf(pack.rendered) < 0);
    promptFailures += Number(packed.indexOf(pack.rendered) > packed.indexOf('# Instruction:'));
    promptFailures += Number(!empty.includes(task.question));
    promptFailures += Number(!empty.includes(task.responseA));
    promptFailures += Number(!empty.includes(task.responseB));
  }
  for (const task of rmBench) {
    const empty = renderRmBenchPrompt(task, { rendered: '', ids: [] });
    const repeated = renderRmBenchPrompt(task, { rendered: '', ids: [] });
    const packed = renderRmBenchPrompt(task, pack);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packed.indexOf(pack.rendered) < 0);
    promptFailures += Number(packed.indexOf(pack.rendered) > packed.indexOf('<|User Prompt|>'));
    promptFailures += Number(!empty.includes(task.prompt));
    promptFailures += Number(!empty.includes(task.chosen));
    promptFailures += Number(!empty.includes(task.rejected));
  }

  let judgeGold = 0;
  let judgeWrong = 0;
  for (const task of judgeBench) {
    const gold: JudgeBenchCandidate = { output: task.better === 'A' ? 'a' : 'b' };
    const wrong: JudgeBenchCandidate = { output: task.better === 'A' ? 'b' : 'a' };
    judgeGold += Number(scoreJudgeBenchCandidate(task, gold));
    judgeWrong += Number(scoreJudgeBenchCandidate(task, wrong));
  }
  let rmGold = 0;
  let rmWrong = 0;
  let chosenFirst = 0;
  let rejectedFirst = 0;
  for (const task of rmBench) {
    const first = rmBenchOrientation(task) === 'chosen-first';
    chosenFirst += Number(first);
    rejectedFirst += Number(!first);
    const winner = first ? 'A' : 'B';
    const loser = first ? 'B' : 'A';
    const gold: RmBenchCandidate = { verdict: winner === 'A' ? 'A>>B' : 'B>>A' };
    const wrong: RmBenchCandidate = { verdict: loser === 'A' ? 'A>B' : 'B>A' };
    rmGold += Number(scoreRmBenchCandidate(task, gold));
    rmWrong += Number(scoreRmBenchCandidate(task, wrong));
  }

  const parsed = [
    parseJudgeBenchCandidate('   '),
    parseJudgeBenchCandidate('Output (a)'),
    parseJudgeBenchCandidate('verdict: output (B)'),
    parseJudgeBenchCandidate('Output (a) or Output (b)'),
    parseJudgeBenchCandidate('both are fine'),
    parseJudgeBenchCandidate('b'),
    parseRmBenchCandidate('\\boxed{A>>B}'),
    parseRmBenchCandidate('verdict: \\boxed{B>>A}'),
    parseRmBenchCandidate('\\boxed{A=B}'),
    parseRmBenchCandidate('A>B and B>A'),
  ];
  const replyParsingHolds =
    JSON.stringify(parsed) ===
    JSON.stringify([
      undefined,
      { output: 'a' },
      { output: 'b' },
      undefined,
      undefined,
      { output: 'b' },
      { verdict: 'A>>B' },
      { verdict: 'B>>A' },
      { verdict: 'A=B' },
      undefined,
    ]);

  const judgeAdapter = createJudgeBenchAdapter(judgeBench);
  const rmAdapter = createRmBenchAdapter(rmBench);
  const methodNames = ['load', 'parse', 'prompt', 'score', 'strata'] as const;
  let methods = 0;
  for (const name of methodNames) {
    methods += Number(typeof judgeAdapter[name] === 'function');
    methods += Number(typeof rmAdapter[name] === 'function');
  }

  const easy = rmBench.filter((task) => task.difficulty === 'easy').length;
  const normal = rmBench.filter((task) => task.difficulty === 'normal').length;
  const hard = rmBench.filter((task) => task.difficulty === 'hard').length;
  const labelA = judgeBench.filter((task) => task.better === 'A').length;
  const labelB = judgeBench.length - labelA;
  const sourceCount = new Set(judgeBench.map((task) => task.source)).size;
  const subsetCount = new Set(rmBench.map((task) => task.subset)).size;
  const rowCount = new Set(rmBench.map((task) => task.rowId)).size;
  const rmTotal = chosenFirst + rejectedFirst;

  const verdicts = {
    judgeBenchReads: JSON.stringify([judgeBench.length, sourceCount, labelA, labelB]) === JSON.stringify([17, 17, 8, 9]),
    judgeBenchOrderStable: judgeOrderStable,
    judgeBenchGoldScores: judgeGold === judgeBench.length,
    judgeBenchWrongRejected: judgeWrong === 0,
    rmBenchReads: JSON.stringify([rowCount, rmBench.length, subsetCount]) === JSON.stringify([6, 54, 1]),
    rmBenchOrderStable: rmOrderStable,
    rmBenchGoldScores: rmGold === rmTotal,
    rmBenchWrongRejected: rmWrong === 0,
    rmBenchDifficultySplit: JSON.stringify([easy, normal, hard]) === JSON.stringify([18, 18, 18]),
    promptDeterminismHolds: promptFailures === 0,
    replyParsingHolds,
    protocolContractComplete: methods === methodNames.length * 2,
    judgeBenchDualLabels: Math.min(labelA, labelB) > 0,
  };
  const verdictValues = Object.values(verdicts);
  const allVerdictsHold = verdictValues.filter((value) => value).length === verdictValues.length;
  return {
    schema: JUDGE_LANE_SCHEMA,
    metric: JUDGE_LANE_METRIC,
    source: {
      judgeBench: {
        file: 'eval/fixtures/lanes/judgebench-sample.json',
        bytes: Buffer.byteLength(judgeBenchText, 'utf8'),
        sha256: sha256Hex(judgeBenchText),
      },
      rmBench: {
        file: 'eval/fixtures/lanes/rm-bench-sample.json',
        bytes: Buffer.byteLength(rmBenchText, 'utf8'),
        sha256: sha256Hex(rmBenchText),
      },
    },
    reading: {
      judgeBench: { tasks: judgeBench.length, sources: sourceCount, labelA, labelB },
      rmBench: { rows: rowCount, tasks: rmBench.length, subsets: subsetCount, easy, normal, hard },
      scoring: {
        judgeBenchGold: judgeGold,
        judgeBenchWrong: judgeWrong,
        rmBenchGold: rmGold,
        rmBenchWrong: rmWrong,
        orientationChosenFirst: chosenFirst,
        orientationRejectedFirst: rejectedFirst,
      },
      contract: { methods, orderStable: judgeOrderStable && rmOrderStable, promptsChecked, promptFailures },
    },
    verdicts,
    replicationVerified: allVerdictsHold,
    limitations: [
      'The committed samples are real public excerpts, not the full splits: JudgeBench has 17 pairs (one per source) and RM-Bench has 6 chat rows flattened to 54 pairwise cells.',
      'JudgeBench scoring here matches the official pair label comparison, but no judge model is called and no accuracy cell is claimed.',
      'RM-Bench scoring is the per-cell comparison under the official 3x3 accuracy matrix; full benchmark accuracy requires all four domains (chat, math, code, safety) and a paid judge.',
      'Response order in RM-Bench is a deterministic hash of the task id, not the official reward-model score direction; both orientations appear in the fixture.',
      'No model, embedding or network is called, and the official datasets are not redistributed in full.',
    ],
  };
}

/** One output line per reading, followed by every verdict and the replication footer. */
export function judgeLaneReadbackLines(record: JudgeLaneReadback): string[] {
  const lines = [
    `metric: ${record.metric}`,
    `source: judgebench=${record.source.judgeBench.sha256}/${String(record.source.judgeBench.bytes)} rmbench=${record.source.rmBench.sha256}/${String(record.source.rmBench.bytes)}`,
    `judgebench: tasks=${String(record.reading.judgeBench.tasks)} sources=${String(record.reading.judgeBench.sources)} labels=A>B:${String(record.reading.judgeBench.labelA)},B>A:${String(record.reading.judgeBench.labelB)}`,
    `rm-bench: rows=${String(record.reading.rmBench.rows)} tasks=${String(record.reading.rmBench.tasks)} subsets=${String(record.reading.rmBench.subsets)} difficulties=easy:${String(record.reading.rmBench.easy)},normal:${String(record.reading.rmBench.normal)},hard:${String(record.reading.rmBench.hard)}`,
    `scoring: judgebenchGold=${String(record.reading.scoring.judgeBenchGold)} judgebenchWrong=${String(record.reading.scoring.judgeBenchWrong)} rmbenchGold=${String(record.reading.scoring.rmBenchGold)} rmbenchWrong=${String(record.reading.scoring.rmBenchWrong)} orientation=chosen-first:${String(record.reading.scoring.orientationChosenFirst)},rejected-first:${String(record.reading.scoring.orientationRejectedFirst)}`,
    `contract: methods=${String(record.reading.contract.methods)} orderStable=${String(record.reading.contract.orderStable)} promptsChecked=${String(record.reading.contract.promptsChecked)} promptFailures=${String(record.reading.contract.promptFailures)}`,
  ];
  for (const [key, value] of Object.entries(record.verdicts)) lines.push(`verdict ${key}: ${String(value)}`);
  lines.push(`replication verified: ${String(record.replicationVerified)}`);
  return lines;
}

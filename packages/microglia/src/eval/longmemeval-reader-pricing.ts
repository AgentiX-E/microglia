/**
 * R516: what does a reader-side candidate cost on the measured 48k arm?
 *
 * ## The question
 *
 * R515 measured the 19 comprehension misses of the claimed 48k arm and found a reader ceiling: the
 * gold bullet is bullet 1 for 15 of 19, every answer token is present in the pack, only 10 of 19
 * answers occur verbatim, 5 of 19 replies refuse and 16 of 19 miss again in the R512 replicate.
 * Every mechanism priced so far on this lane was a retrieval or write-side mechanism (R505
 * unselective index CNY 98.6544, R514 selective index at most 6 of 8 recoveries inside CNY 6, R503
 * rehearsal unparsed on 13 of 29, R508 self-check net -19). The reader itself has never been
 * priced, and a reader change is only admissible if it fits the CNY 6 arm ceiling on the full
 * 500-task split.
 *
 * ## What this ledger measures
 *
 * Three reader-side candidates are priced at zero calls from the per-task token flow the R500 48k
 * record actually moved (answer prompt, cached prompt and completion tokens for each of 500 tasks,
 * plus the 499 judge calls the record paid):
 *
 *  - `stronger-reader`: the 500 answer calls run on `deepseek-v4-pro` with the same token flow.
 *  - `decompose-then-answer`: pass 1 emits a bounded plan (384 completion tokens) over the same
 *    prompt, pass 2 answers from the question plus that plan (120 + 384 prompt tokens, 512
 *    completion tokens) without re-reading the pack.
 *  - `second-read`: pass 2 reads the full pack again with the same prefix and answers with at most
 *    512 completion tokens. R503 and R508 already refuted this mechanism on the lane; it is priced
 *    as a control so the ceiling is shown to exclude it on price as well as on evidence.
 *
 * Every call is priced at the committed off-peak row of `eval/manifests/model-rates.json` through
 * `cost.ts`, at the fixed CNY 7.2 conversion. The baseline is recomputed from the same token flow
 * so the recorded CNY 2.9952 is tested rather than quoted. Zero model calls, zero embedder calls,
 * and `dispatchRecommended` is always false: a ledger never authorises a purchase.
 */
import { RATE_CARD, bandsFor, type BandRates } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from './longmemeval-read-admission.js';

export const LME_READER_PRICING_SCHEMA = 'microglia.longmemeval-reader-pricing/1';
export const LME_READER_PRICING_METRIC = 'longmemeval-reader-pricing@zero-call/1';
export const LME_READER_PRICING_FIXTURE_SCHEMA = 'microglia.longmemeval-reader-pricing-fixture/1';
export const LME_READER_PRICING_FIXTURE_REL = 'eval/fixtures/longmemeval-reader-pricing-r516.json';

/** The recorded bill of the claimed 48k arm (R500 totals.cny), which the token flow must reproduce. */
export const LME_READER_PRICING_RECORDED_CNY = 2.9952;

/** The registered split: 500 tasks, 440 of them correct in the claimed 48k arm. */
export const LME_READER_PRICING_TASKS = 500;
export const LME_READER_PRICING_CORRECT = 440;

/** The gates and planning constants fixed in the registration. */
export const LME_READER_PRICING_GATES = {
  /** CNY ceiling one arm's mechanism spend is allowed to reach (the R505/R514 gate). */
  armCeilingCny: 6,
  /** Recovered tasks that clear the +1.5 pp gate on 500 tasks (8 x 0.2 pp = 1.6 pp). */
  recoveryGate: 8,
  /** Accuracy points one recovered task is worth on the 500-task split. */
  taskPp: 0.2,
  /** Comprehension misses R515 measured as the reader ceiling population. */
  comprehensionMisses:19,
  /** Output cap of the decomposition pass. */
  planOutTokens: 384,
  /** Output cap of the answer pass. */
  answerOutTokens: 512,
  /** Instruction tokens prepended to the second pass of the two-pass candidates. */
  passOverheadTokens: 120,
  /** Tolerance of the baseline-vs-record reproducibility test, in CNY. */
  baselineToleranceCny: 0.01,
} as const;

export type ReaderPricingRow = {
  readonly id: string;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly judgePromptTokens: number;
  readonly judgeCachedTokens: number;
  readonly judgeCompletionTokens: number;
};

export type ReaderPricingFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: {
    readonly treatmentPath: string;
    readonly treatmentSha256: string;
    readonly replicatePath: string;
    readonly replicateSha256: string;
  };
  /** Tasks whose prompt sha256 is identical in the R512 replicate (the two arms saw one prompt). */
  readonly replicatePromptMatches: number;
  readonly rows: readonly ReaderPricingRow[];
};

export type ReaderPricingSource = { readonly path: string; readonly sha256: string };

export type ReaderCandidateId = 'stronger-reader' | 'decompose-then-answer' | 'second-read';

export type ReaderCandidate = {
  readonly id: ReaderCandidateId;
  /** The reader model the answer calls are billed to. */
  readonly model: string;
  /** Answer calls the candidate issues across the split (judge calls are listed separately). */
  readonly answerCalls: number;
  readonly judgeCalls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly answerCny: number;
  readonly judgeCny: number;
  readonly totalCny: number;
  /** Total divided by the recomputed baseline, four decimals. */
  readonly multiplier: number;
  /** Incremental CNY over the recomputed baseline. */
  readonly deltaCny: number;
  /** Total with every cached prompt token billed at the miss rate, a no-cache bound. */
  readonly noCacheTotalCny: number;
  readonly fitsCeiling: boolean;
  /** True when an earlier round already measured this mechanism on the lane and it lost. */
  readonly mechanismRefuted: boolean;
  /** Comprehension misses the candidate replaces the answer call for (R515 population). */
  readonly targets: number;
  /** Tasks correct at the gate of 8 recoveries (440 + 8). */
  readonly gateTasks: number;
  readonly gateAccuracy: number;
  /** Tasks correct if all 19 comprehension misses recovered (440 + 19). */
  readonly ceilingTasks: number;
  readonly ceilingAccuracy: number;
};

export type ReaderPricingVerdict = {
  readonly armCeilingCny: number;
  readonly recoveryGate: number;
  readonly gatePp: number;
  readonly comprehensionMisses: number;
  readonly comprehensionPp: number;
  readonly baselineCny: number;
  readonly recordedBaselineCny: number;
  readonly recordDeltaCny: number;
  readonly baselineReproduces: boolean;
  readonly affordableIds: readonly ReaderCandidateId[];
  /** Cheapest affordable unrefuted candidate, empty when none qualifies. */
  readonly recommended: ReaderCandidateId | '';
  readonly recommendedTotalCny: number;
  readonly recommendedDeltaCny: number;
  readonly headroomCny: number;
  readonly deltaPerPpCny: number;
  readonly gateTasks: number;
  readonly gateAccuracy: number;
  readonly ceilingTasks: number;
  readonly ceilingAccuracy: number;
  readonly outcome: 'proceed' | 'retire';
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type ReaderPricingRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: ReaderPricingSource;
  readonly dataset: ReaderPricingFixture['dataset'];
  readonly provenance: ReaderPricingFixture['provenance'];
  readonly replicatePromptMatches: number;
  readonly rates: {
    readonly card: string;
    readonly defaultModel: string;
    readonly cnyPerUsd: number;
    readonly flash: BandRates;
    readonly pro: BandRates;
  };
  readonly baseline: {
    readonly answerCalls: number;
    readonly judgeCalls: number;
    readonly promptTokens: number;
    readonly cachedTokens: number;
    readonly completionTokens: number;
    readonly answerCny: number;
    readonly judgeCny: number;
    readonly totalCny: number;
  };
  readonly candidates: readonly ReaderCandidate[];
  readonly verdict: ReaderPricingVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

export const LME_READER_PRICING_LIMITATIONS: readonly string[] = [
  'No answer is generated, no embedder is called and no accuracy is measured: every figure is a token count or a rate-card price.',
  'The per-task token flow is the measured R500 flow of the flash arm; a stronger reader or a decomposed reader would emit different completion lengths, so the plan caps (384 and 512 tokens) are planning constants rather than measurements.',
  'Prefix-cache behaviour is carried over from the flash arm for the stronger-reader candidate; the no-cache total is reported beside it because a different model id is a different cache namespace in practice.',
  'The two-pass candidates assume pass 1 sees the same prompt and the same cache split as the R500 answer call, and that pass 2 pays no cache because it begins with a different instruction and a plan the provider has never seen.',
  'Judge calls are held at the 499 measured flash judge calls; a stronger reader changes the replies being judged, which can change judge prompt lengths and with them the judge bill slightly.',
  'The accuracy projections are arithmetic: 440 baseline tasks plus 8 at the gate and 19 at the R515 comprehension ceiling, assuming recovered tasks cost nothing on the 440 already correct.',
  'The ledger never authorises a purchase: dispatchRecommended is always false and no paid arm is registered by it.',
];

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new RangeError(`${name} must be an object`);
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireInt(value: unknown, name: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}`);
  }
  return value;
}

/** The off-peak row for a model, refusing a model the committed card does not price. */
export function readerRatesOf(model: string): BandRates {
  const rates = bandsFor(model);
  if (rates === undefined) throw new RangeError(`the rate card does not price ${model}`);
  return rates.off_peak;
}

function usdOf(rate: BandRates, promptTokens: number, cachedTokens: number, outputTokens: number): number {
  const miss = promptTokens - cachedTokens;
  return (miss * rate.miss + cachedTokens * rate.hit + outputTokens * rate.out) / 1_000_000;
}

function cnyOf(rate: BandRates, promptTokens: number, cachedTokens: number, outputTokens: number): number {
  return usdOf(rate, promptTokens, cachedTokens, outputTokens) * CNY_PER_USD;
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateReaderPricingFixture(value: unknown): ReaderPricingFixture {
  const record = requireRecord(value, 'fixture');
  if (record['schema'] !== LME_READER_PRICING_FIXTURE_SCHEMA) {
    throw new RangeError(`fixture schema must be ${LME_READER_PRICING_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = requireRecord(record['dataset'], 'fixture.dataset');
  const provenanceRaw = requireRecord(record['provenance'], 'fixture.provenance');
  const matches = requireInt(record['replicatePromptMatches'], 'fixture.replicatePromptMatches', 0);
  const rowsRaw = record['rows'];
  if (!Array.isArray(rowsRaw) || rowsRaw.length === 0) {
    throw new RangeError('fixture.rows must be a non-empty array');
  }
  const seen = new Set<string>();
  const rows: ReaderPricingRow[] = [];
  for (let index = 0; index < rowsRaw.length; index += 1) {
    const row = requireRecord(rowsRaw[index], `fixture.rows[${index}]`);
    const id = requireString(row['id'], `fixture.rows[${index}].id`);
    if (seen.has(id)) throw new RangeError(`fixture.rows[${index}].id duplicates task ${id}`);
    seen.add(id);
    const promptTokens = requireInt(row['promptTokens'], `fixture.rows[${index}].promptTokens`, 1);
    const cachedTokens = requireInt(row['cachedTokens'], `fixture.rows[${index}].cachedTokens`, 0);
    if (cachedTokens > promptTokens) {
      throw new RangeError(`fixture.rows[${index}].cachedTokens cannot exceed promptTokens`);
    }
    rows.push({
      id,
      promptTokens,
      cachedTokens,
      completionTokens: requireInt(row['completionTokens'], `fixture.rows[${index}].completionTokens`, 0),
      judgePromptTokens: requireInt(row['judgePromptTokens'], `fixture.rows[${index}].judgePromptTokens`, 0),
      judgeCachedTokens: requireInt(row['judgeCachedTokens'], `fixture.rows[${index}].judgeCachedTokens`, 0),
      judgeCompletionTokens: requireInt(
        row['judgeCompletionTokens'],
        `fixture.rows[${index}].judgeCompletionTokens`,
        0,
      ),
    });
  }
  const tasks = requireInt(datasetRaw['tasks'], 'fixture.dataset.tasks', 1);
  if (rows.length !== tasks) {
    throw new RangeError(`fixture.dataset.tasks ${tasks} does not match ${rows.length} rows`);
  }
  if (matches > tasks) throw new RangeError('fixture.replicatePromptMatches cannot exceed tasks');
  return {
    schema: LME_READER_PRICING_FIXTURE_SCHEMA,
    dataset: {
      name: requireString(datasetRaw['name'], 'fixture.dataset.name'),
      tasks,
      releaseSha256: requireString(datasetRaw['releaseSha256'], 'fixture.dataset.releaseSha256'),
    },
    provenance: {
      treatmentPath: requireString(provenanceRaw['treatmentPath'], 'fixture.provenance.treatmentPath'),
      treatmentSha256: requireString(provenanceRaw['treatmentSha256'], 'fixture.provenance.treatmentSha256'),
      replicatePath: requireString(provenanceRaw['replicatePath'], 'fixture.provenance.replicatePath'),
      replicateSha256: requireString(provenanceRaw['replicateSha256'], 'fixture.provenance.replicateSha256'),
    },
    replicatePromptMatches: matches,
    rows,
  };
}

type UsageTriple = { readonly promptTokens: number; readonly cachedTokens: number; readonly completionTokens: number };

function usageOf(value: unknown, name: string): UsageTriple {
  const usage = requireRecord(value, name);
  const promptTokens = requireInt(usage['promptTokens'], `${name}.promptTokens`, 1);
  const cachedTokens = requireInt(usage['cachedTokens'], `${name}.cachedTokens`, 0);
  if (cachedTokens > promptTokens) throw new RangeError(`${name}.cachedTokens cannot exceed promptTokens`);
  return {
    promptTokens,
    cachedTokens,
    completionTokens: requireInt(usage['completionTokens'], `${name}.completionTokens`, 0),
  };
}

function answeredItemsOf(record: unknown, label: string): Record<string, unknown>[] {
  const root = requireRecord(record, label);
  const items = root['items'];
  if (!Array.isArray(items) || items.length === 0) throw new RangeError(`${label}.items must be a non-empty array`);
  return items.map((item, index) => requireRecord(item, `${label}.items[${index}]`));
}

/**
 * Derive the reader-pricing fixture from the committed R500 48k record and its R512 replicate.
 *
 * Only per-task token counts are stored: no question, no answer, no reply and no pack text. The
 * token flow is the primary evidence, so a record that does not carry one item per task, or whose
 * task count disagrees with the registration, is refused rather than partially priced.
 */
export function deriveReaderPricingFixture(
  treatment: unknown,
  replicate: unknown,
  provenance: ReaderPricingFixture['provenance'],
): ReaderPricingFixture {
  const root = requireRecord(treatment, 'treatment record');
  if (root['schema'] !== 'microglia.memory-lane-dispatch/1') {
    throw new RangeError('treatment record is not a microglia.memory-lane-dispatch/1 record');
  }
  const lane = requireString(root['lane'], 'treatment record.lane');
  if (lane !== 'longmemeval-s') throw new RangeError('treatment record is not the longmemeval-s lane');
  requireString(root['arm'], 'treatment record.arm');
  const totals = requireRecord(root['totals'], 'treatment record.totals');
  const tasks = requireInt(totals['tasks'], 'treatment record.totals.tasks', 1);
  const correct = requireInt(totals['correct'], 'treatment record.totals.correct', 0);
  if (correct > tasks) throw new RangeError('treatment record.totals.correct cannot exceed tasks');
  if (tasks !== LME_READER_PRICING_TASKS) {
    throw new RangeError('treatment record is not the registered 500-task split');
  }
  if (correct !== LME_READER_PRICING_CORRECT) {
    throw new RangeError('treatment record is not the registered 440/500 claimed arm');
  }
  const items = answeredItemsOf(treatment, 'treatment record');
  if (items.length !== tasks) {
    throw new RangeError('treatment record must carry one item per task');
  }
  const replicateItems = answeredItemsOf(replicate, 'replicate record');
  if (replicateItems.length !== tasks) {
    throw new RangeError('replicate record must carry one item per task');
  }
  const replicateById = new Map<string, Record<string, unknown>>();
  for (const item of replicateItems) {
    const id = requireString(item['id'], 'replicate record item.id');
    if (replicateById.has(id)) throw new RangeError(`replicate record duplicates task ${id}`);
    replicateById.set(id, item);
  }
  const seen = new Set<string>();
  let replicatePromptMatches = 0;
  const rows: ReaderPricingRow[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const id = requireString(item['id'], `treatment record.items[${index}].id`);
    if (seen.has(id)) throw new RangeError(`treatment record duplicates task ${id}`);
    seen.add(id);
    const answer = requireRecord(item['answer'], `treatment record.items[${index}].answer`);
    const usage = usageOf(answer['usage'], `treatment record.items[${index}].answer.usage`);
    const judge = item['judge'];
    let judgeUsage: UsageTriple = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };
    if (judge !== undefined && judge !== null) {
      const judgeRecord = requireRecord(judge, `treatment record.items[${index}].judge`);
      if (judgeRecord['usage'] !== undefined) {
        judgeUsage = usageOf(judgeRecord['usage'], `treatment record.items[${index}].judge.usage`);
      }
    }
    const replicate = replicateById.get(id);
    if (replicate === undefined) throw new RangeError(`replicate record has no item for task ${id}`);
    const promptSha = item['promptSha256'];
    if (typeof promptSha === 'string' && replicate['promptSha256'] === promptSha) replicatePromptMatches += 1;
    rows.push({
      id,
      promptTokens: usage.promptTokens,
      cachedTokens: usage.cachedTokens,
      completionTokens: usage.completionTokens,
      judgePromptTokens: judgeUsage.promptTokens,
      judgeCachedTokens: judgeUsage.cachedTokens,
      judgeCompletionTokens: judgeUsage.completionTokens,
    });
  }
  return {
    schema: LME_READER_PRICING_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks,
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    },
    provenance,
    replicatePromptMatches,
    rows,
  };
}

function sumOf(rows: readonly ReaderPricingRow[], pick: (row: ReaderPricingRow) => number): number {
  return rows.reduce((sum, row) => sum + pick(row), 0);
}

function baselineOf(rows: readonly ReaderPricingRow[], flash: BandRates): ReaderPricingRecord['baseline'] {
  let answerCny = 0;
  let judgeCny = 0;
  let judgeCalls = 0;
  for (const row of rows) {
    answerCny += cnyOf(flash, row.promptTokens, row.cachedTokens, row.completionTokens);
    if (row.judgePromptTokens > 0) {
      judgeCalls += 1;
      judgeCny += cnyOf(flash, row.judgePromptTokens, row.judgeCachedTokens, row.judgeCompletionTokens);
    }
  }
  const answerRounded = round4(answerCny);
  const judgeRounded = round4(judgeCny);
  return {
    answerCalls: rows.length,
    judgeCalls,
    promptTokens: sumOf(rows, (row) => row.promptTokens),
    cachedTokens: sumOf(rows, (row) => row.cachedTokens),
    completionTokens: sumOf(rows, (row) => row.completionTokens),
    answerCny: answerRounded,
    judgeCny: judgeRounded,
    totalCny: round4(answerRounded + judgeRounded),
  };
}

type CandidateSkeleton = {
  readonly id: ReaderCandidateId;
  readonly model: string;
  readonly answerCalls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly answerCny: number;
  readonly noCacheAnswerCny: number;
  readonly mechanismRefuted: boolean;
};

function candidateOf(
  skeleton: CandidateSkeleton,
  baseline: ReaderPricingRecord['baseline'],
  gates: typeof LME_READER_PRICING_GATES,
): ReaderCandidate {
  const answerCny = round4(skeleton.answerCny);
  const totalCny = round4(answerCny + baseline.judgeCny);
  const noCacheTotalCny = round4(round4(skeleton.noCacheAnswerCny) + baseline.judgeCny);
  const gateTasks = LME_READER_PRICING_CORRECT + gates.recoveryGate;
  const ceilingTasks = LME_READER_PRICING_CORRECT + gates.comprehensionMisses;
  const tasks = LME_READER_PRICING_TASKS;
  return {
    id: skeleton.id,
    model: skeleton.model,
    answerCalls: skeleton.answerCalls,
    judgeCalls: baseline.judgeCalls,
    promptTokens: skeleton.promptTokens,
    cachedTokens: skeleton.cachedTokens,
    completionTokens: skeleton.completionTokens,
    answerCny,
    judgeCny: baseline.judgeCny,
    totalCny,
    multiplier: round4(totalCny / baseline.totalCny),
    deltaCny: round4(totalCny - baseline.totalCny),
    noCacheTotalCny,
    fitsCeiling: totalCny <= gates.armCeilingCny,
    mechanismRefuted: skeleton.mechanismRefuted,
    targets: gates.comprehensionMisses,
    gateTasks,
    gateAccuracy: round4(gateTasks / tasks),
    ceilingTasks,
    ceilingAccuracy: round4(ceilingTasks / tasks),
  };
}

function buildCandidates(
  rows: readonly ReaderPricingRow[],
  baseline: ReaderPricingRecord['baseline'],
  flash: BandRates,
  pro: BandRates,
): ReaderCandidate[] {
  const gates = LME_READER_PRICING_GATES;
  const tasks = rows.length;
  const promptSum = sumOf(rows, (row) => row.promptTokens);
  const cachedSum = sumOf(rows, (row) => row.cachedTokens);
  const completionSum = sumOf(rows, (row) => row.completionTokens);

  // A — model swap: the same token flow billed at the stronger model's row.
  let swapCny = 0;
  let swapNoCacheCny = 0;
  for (const row of rows) {
    swapCny += cnyOf(pro, row.promptTokens, row.cachedTokens, row.completionTokens);
    swapNoCacheCny += cnyOf(pro, row.promptTokens, 0, row.completionTokens);
  }

  // B — decompose then answer: pass 1 pays the pack prompt and a bounded plan, pass 2 pays the
  // instruction plus plan with no cache and a capped answer.
  let planCny = 0;
  let planNoCacheCny = 0;
  for (const row of rows) {
    planCny += cnyOf(flash, row.promptTokens, row.cachedTokens, gates.planOutTokens);
    planCny += cnyOf(flash, gates.passOverheadTokens + gates.planOutTokens, 0, gates.answerOutTokens);
    planNoCacheCny += cnyOf(flash, row.promptTokens, 0, gates.planOutTokens);
    planNoCacheCny += cnyOf(flash, gates.passOverheadTokens + gates.planOutTokens, 0, gates.answerOutTokens);
  }

  // C — second read: pass 2 repeats the full prompt and caps the answer at 512 tokens.
  let rereadCny = 0;
  let rereadNoCacheCny = 0;
  for (const row of rows) {
    rereadCny += cnyOf(flash, row.promptTokens, row.cachedTokens, row.completionTokens);
    rereadCny += cnyOf(flash, row.promptTokens, row.cachedTokens, gates.answerOutTokens);
    rereadNoCacheCny += cnyOf(flash, row.promptTokens, 0, row.completionTokens);
    rereadNoCacheCny += cnyOf(flash, row.promptTokens, 0, gates.answerOutTokens);
  }

  return [
    candidateOf(
      {
        id: 'stronger-reader',
        model: 'deepseek-v4-pro',
        answerCalls: tasks,
        promptTokens: promptSum,
        cachedTokens: cachedSum,
        completionTokens: completionSum,
        answerCny: swapCny,
        noCacheAnswerCny: swapNoCacheCny,
        mechanismRefuted: false,
      },
      baseline,
      gates,
    ),
    candidateOf(
      {
        id: 'decompose-then-answer',
        model: 'deepseek-flash',
        answerCalls: tasks * 2,
        promptTokens: promptSum + tasks * (gates.passOverheadTokens + gates.planOutTokens),
        cachedTokens: cachedSum,
        completionTokens: tasks * (gates.planOutTokens + gates.answerOutTokens),
        answerCny: planCny,
        noCacheAnswerCny: planNoCacheCny,
        mechanismRefuted: false,
      },
      baseline,
      gates,
    ),
    candidateOf(
      {
        id: 'second-read',
        model: 'deepseek-flash',
        answerCalls: tasks * 2,
        promptTokens: promptSum * 2,
        cachedTokens: cachedSum * 2,
        completionTokens: completionSum + tasks * gates.answerOutTokens,
        answerCny: rereadCny,
        noCacheAnswerCny: rereadNoCacheCny,
        mechanismRefuted: true,
      },
      baseline,
      gates,
    ),
  ];
}

/** Decide the recommendation from priced candidates: cheapest affordable unrefuted wins. */
export function readerPricingVerdict(
  baseline: ReaderPricingRecord['baseline'],
  candidates: readonly ReaderCandidate[],
): ReaderPricingVerdict {
  const gates = LME_READER_PRICING_GATES;
  const delta = round4(baseline.totalCny - LME_READER_PRICING_RECORDED_CNY);
  const baselineReproduces = Math.abs(delta) <= gates.baselineToleranceCny;
  const affordable = candidates.filter((candidate) => candidate.fitsCeiling);
  const eligible = affordable.filter((candidate) => !candidate.mechanismRefuted);
  const ordered = [...eligible].sort((left, right) => {
    if (left.totalCny !== right.totalCny) return left.totalCny - right.totalCny;
    return left.id.localeCompare(right.id);
  });
  const chosen = ordered[0];
  const gatePp = round4(gates.recoveryGate * gates.taskPp);
  const comprehensionPp = round4(gates.comprehensionMisses * gates.taskPp);
  const gateTasks = LME_READER_PRICING_CORRECT + gates.recoveryGate;
  const ceilingTasks = LME_READER_PRICING_CORRECT + gates.comprehensionMisses;
  const recommended = chosen === undefined ? '' : chosen.id;
  const outcome: 'proceed' | 'retire' = chosen === undefined ? 'retire' : 'proceed';
  const reason =
    chosen === undefined
      ? `no unrefuted candidate fits CNY ${gates.armCeilingCny}; affordable ${affordable.length} of ${candidates.length}`
      : `${chosen.id} totals CNY ${chosen.totalCny.toFixed(4)} (${chosen.multiplier.toFixed(2)}x baseline, +CNY ${chosen.deltaCny.toFixed(4)}), the cheapest of ${eligible.length} affordable unrefuted candidate${eligible.length === 1 ? '' : 's'}`;
  return {
    armCeilingCny: gates.armCeilingCny,
    recoveryGate: gates.recoveryGate,
    gatePp,
    comprehensionMisses: gates.comprehensionMisses,
    comprehensionPp,
    baselineCny: baseline.totalCny,
    recordedBaselineCny: LME_READER_PRICING_RECORDED_CNY,
    recordDeltaCny: delta,
    baselineReproduces,
    affordableIds: affordable.map((candidate) => candidate.id),
    recommended,
    recommendedTotalCny: chosen === undefined ? 0 : chosen.totalCny,
    recommendedDeltaCny: chosen === undefined ? 0 : chosen.deltaCny,
    headroomCny: chosen === undefined ? 0 : round4(gates.armCeilingCny - chosen.totalCny),
    deltaPerPpCny: chosen === undefined ? 0 : round6(chosen.deltaCny / gatePp),
    gateTasks,
    gateAccuracy: round4(gateTasks / LME_READER_PRICING_TASKS),
    ceilingTasks,
    ceilingAccuracy: round4(ceilingTasks / LME_READER_PRICING_TASKS),
    outcome,
    dispatchRecommended: false,
    reason,
  };
}

/** Build the pricing record from a validated fixture; every number is arithmetic over its rows. */
export function buildReaderPricingRecord(
  fixture: ReaderPricingFixture,
  source: ReaderPricingSource,
): ReaderPricingRecord {
  const flash = readerRatesOf('deepseek-flash');
  const pro = readerRatesOf('deepseek-v4-pro');
  const baseline = baselineOf(fixture.rows, flash);
  const candidates = buildCandidates(fixture.rows, baseline, flash, pro);
  const verdict = readerPricingVerdict(baseline, candidates);
  if (!verdict.baselineReproduces) {
    throw new RangeError(
      `baseline CNY ${baseline.totalCny.toFixed(4)} does not reproduce the recorded CNY ${LME_READER_PRICING_RECORDED_CNY.toFixed(4)}`,
    );
  }
  return {
    schema: LME_READER_PRICING_SCHEMA,
    metric: LME_READER_PRICING_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    replicatePromptMatches: fixture.replicatePromptMatches,
    rates: {
      card: RATE_CARD.name,
      defaultModel: RATE_CARD.defaultModel,
      cnyPerUsd: CNY_PER_USD,
      flash,
      pro,
    },
    baseline,
    candidates,
    verdict,
    limitations: LME_READER_PRICING_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and refuse any byte that drifted from the inputs. */
export function checkReaderPricingRecord(
  record: ReaderPricingRecord,
  fixture: ReaderPricingFixture,
  source: ReaderPricingSource,
): void {
  if (record.schema !== LME_READER_PRICING_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildReaderPricingRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** The record's stdout reading: baseline, one line per candidate, verdict and cost. */
export function readerPricingLines(record: ReaderPricingRecord): string[] {
  const { baseline, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `baseline: ${baseline.answerCalls} answer calls + ${baseline.judgeCalls} judge calls, CNY ${baseline.totalCny.toFixed(4)} (recorded ${verdict.recordedBaselineCny.toFixed(4)}, delta ${verdict.recordDeltaCny.toFixed(4)}), tokens ${baseline.promptTokens} in / ${baseline.cachedTokens} cached / ${baseline.completionTokens} out`,
    ...record.candidates.map(
      (candidate) =>
        `candidate ${candidate.id}: ${candidate.model}, calls ${candidate.answerCalls}, CNY ${candidate.totalCny.toFixed(4)} (${candidate.multiplier.toFixed(2)}x, +${candidate.deltaCny.toFixed(4)}), noCache CNY ${candidate.noCacheTotalCny.toFixed(4)}, fits ${String(candidate.fitsCeiling)}, refuted ${String(candidate.mechanismRefuted)}, gate ${candidate.gateTasks} (${(candidate.gateAccuracy * 100).toFixed(1)}%), ceiling ${candidate.ceilingTasks} (${(candidate.ceilingAccuracy * 100).toFixed(1)}%)`,
    ),
    `verdict: outcome ${verdict.outcome}, recommended ${verdict.recommended || 'none'}, total CNY ${verdict.recommendedTotalCny.toFixed(4)}, headroom CNY ${verdict.headroomCny.toFixed(4)}, deltaPerPp CNY ${verdict.deltaPerPpCny.toFixed(6)}, dispatch ${String(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

/**
 * R493: where do the missing facts live? Source-session visibility on the eight committed
 * LongMemEval-S arms, at zero calls.
 *
 * R492 showed that an answerable gold token absent from the rendered pack is a property of the
 * shared retrieval set and write form (the coverage vector is identical on all eight arms), and
 * split the answerable head errors into `full` (fact present, answer wrong) and not full (fact
 * missing). This round asks the one question that decides what the next paid pair can buy: for a gold
 * token that is absent from the pack, is the raw text carrying it in a session that is *visible* in
 * the pack (the write form stored a window and cut the token out: `truncated`), in a gold session
 * that was never retrieved (`unretGold`), in another session that was never retrieved
 * (`unretOther`), or in no session of the official haystack at all (`computed`)?
 *
 * The derived fixture stores, per gold token, only its SHA-256 hash, a `numeric` flag for
 * digit/`$`/`%`-only tokens (whose lexical location is unreadable) and the sorted official session
 * ids whose raw text contains the token; no token text and no session text is stored. The record
 * publishes per arm the token classes, task classes (fixed precedence: truncated, unretGold,
 * unretOther, computed, numeric), the accuracy of each class, the full-minus-truncated gap with its
 * exact two-sided Fisher p, the head-error split, and whether the task-class vector is identical
 * across the eight arms. The registration's amendment states the thresholds were written after an
 * exploratory tally, so every probability is descriptive and the study authorises no purchase.
 */
import { fisherExactTwoSided, evidenceRank, packBullets } from './longmemeval-read-admission.js';
import { contentTokens, tokenHash } from './longmemeval-fact-coverage.js';

export const LME_FACT_LOCUS_SCHEMA = 'microglia.longmemeval-fact-locus/1';
export const LME_FACT_LOCUS_METRIC = 'longmemeval-fact-locus@source-session-visibility@committed-arm/1';

/** Every class a gold token can take against one rendered pack, in reporting order. */
export const LME_LOCUS_TOKEN_CLASSES = [
  'present',
  'truncated',
  'unretGold',
  'unretOther',
  'computed',
  'numeric',
] as const;

export type LmeLocusTokenClass = (typeof LME_LOCUS_TOKEN_CLASSES)[number];

/** Every class an answerable task can take; `full` is every gold token present, `unscored` excluded. */
export const LME_LOCUS_TASK_CLASSES = [
  'truncated',
  'unretGold',
  'unretOther',
  'computed',
  'numeric',
  'full',
] as const;

export type LmeLocusTaskClass = (typeof LME_LOCUS_TASK_CLASSES)[number];

/** The four non-numeric missing classes whose shares have a denominator, in precedence order. */
export const LME_LOCUS_MISSING_CLASSES = ['truncated', 'unretGold', 'unretOther', 'computed'] as const;

export type LmeLocusMissingClass = (typeof LME_LOCUS_MISSING_CLASSES)[number];

export type LmeFactLocusConfig = {
  /** Primary task share of `truncated` among non-numeric-missing tasks that makes truncation dominant. */
  readonly truncationShareGate: number;
  /** Primary full-minus-truncated accuracy gap in pp that makes truncation costly. */
  readonly truncationGapPp: number;
  readonly truncationAlpha: number;
  /** Primary task share of `unretGold` at or below which gold-session misses are rare. */
  readonly goldUnseenShareGate: number;
  /** Share of non-numeric-missing head errors that must be `truncated`. */
  readonly headTruncationGate: number;
  /** Number of other arms that must repeat `truncated` as the largest missing-task class. */
  readonly replicationArms: number;
  /** Price of the next fresh LongMemEval pair (R485) this study does not buy. */
  readonly nextPairCny: number;
};

export type LmeLocusToken = {
  /** SHA-256 hex of the content token; the token text itself is not stored. */
  readonly hash: string;
  /** True for digit/`$`/`%`-only tokens, whose lexical location cannot be read. */
  readonly numeric: boolean;
  /** Sorted official haystack session ids whose raw text contains the token; empty when none does. */
  readonly sessions: readonly string[];
};

export type LmeFactLocusTask = {
  readonly id: string;
  readonly type: string;
  readonly answerSessions: readonly string[];
  readonly abstention: boolean;
  readonly tokens: readonly LmeLocusToken[];
};

export type LmeFactLocusItem = {
  readonly id: string;
  readonly rendered: string;
  readonly correct: boolean;
};

export type LmeLocusRow = {
  readonly id: string;
  readonly type: string;
  readonly abstention: boolean;
  /** Bullets before the first gold bullet; null when the pack carries no gold marker. */
  readonly dose: number | null;
  readonly taskClass: LmeLocusTaskClass | 'unscored';
  readonly counts: Readonly<Record<LmeLocusTokenClass, number>>;
  readonly correct: boolean;
};

export type LmeFactLocusArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly rows: readonly LmeLocusRow[];
};

export type LmeFactLocusInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly config: LmeFactLocusConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly arms: readonly LmeFactLocusArm[];
};

export type LmeLocusBucket = {
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type LmeLocusHeadErrors = {
  readonly total: number;
  readonly full: number;
  readonly truncated: number;
  readonly unretGold: number;
  readonly unretOther: number;
  readonly computed: number;
  readonly numeric: number;
  /** Answerable head errors carrying at least one non-numeric missing token. */
  readonly missing: number;
  /** `truncated` over `missing`, four places; zero when `missing` is zero. */
  readonly truncatedShare: number;
};

export type LmeFactLocusArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly unscored: number;
  readonly tokenClasses: Readonly<Record<LmeLocusTokenClass, number>>;
  /** Non-numeric missing tokens: truncated + unretGold + unretOther + computed. */
  readonly missingTokens: number;
  readonly tokenShares: Readonly<Record<LmeLocusMissingClass, number>>;
  readonly taskClasses: Readonly<Record<LmeLocusTaskClass, number>>;
  /** Tasks with at least one non-numeric missing token. */
  readonly missingTasks: number;
  readonly taskShares: Readonly<Record<LmeLocusMissingClass, number>>;
  readonly buckets: Readonly<Record<LmeLocusTaskClass, LmeLocusBucket>>;
  readonly truncationGapPp: number;
  readonly truncationFisherP: number;
  /** `truncated/unretGold/unretOther/computed/numeric/full` task counts. */
  readonly taskVector: string;
  readonly headErrors: LmeLocusHeadErrors;
};

export type LmeFactLocusVerdict = {
  readonly truncationDominant: boolean;
  readonly truncationCostly: boolean;
  readonly goldUnseenRare: boolean;
  readonly headErrorsTruncated: boolean;
  readonly replicated: boolean;
  readonly dispatchRecommended: boolean;
  readonly nextPairCny: number;
  readonly reason: string;
};

export type LmeFactLocusRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly config: LmeFactLocusConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeFactLocusArmSummary[] };
  readonly structural: { readonly vectors: readonly string[]; readonly identical: boolean };
  readonly verdict: LmeFactLocusVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

const EMPTY_TOKEN_COUNTS: Readonly<Record<LmeLocusTokenClass, number>> = {
  present: 0,
  truncated: 0,
  unretGold: 0,
  unretOther: 0,
  computed: 0,
  numeric: 0,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Probabilities keep six decimals, and four significant digits once they fall below that. */
function roundP(value: number): number {
  if (value >= 1e-6) return Math.round(value * 1_000_000) / 1_000_000;
  return Number(value.toPrecision(4));
}

function share(correct: number, tasks: number): number {
  return tasks === 0 ? 0 : round2((100 * correct) / tasks);
}

function fraction(part: number, whole: number): number {
  return whole === 0 ? 0 : round4(part / whole);
}

/** True for a gold token that carries only digits, `$` or `%`: its lexical location is unreadable. */
export function isNumericToken(token: string): boolean {
  return /^[0-9$%]+$/.test(token);
}

/** Classify one gold token against one rendered pack. */
export function classifyToken(
  token: LmeLocusToken,
  present: ReadonlySet<string>,
  rendered: string,
  answerSessions: readonly string[],
): LmeLocusTokenClass {
  if (present.has(token.hash)) return 'present';
  if (token.numeric) return 'numeric';
  if (token.sessions.some((session) => rendered.includes(`(${session})`))) return 'truncated';
  if (token.sessions.some((session) => answerSessions.includes(session))) return 'unretGold';
  if (token.sessions.length > 0) return 'unretOther';
  return 'computed';
}

/** The task class from its six token counts, by the registered precedence; `full` when nothing is missing. */
export function taskClassOf(counts: Readonly<Record<LmeLocusTokenClass, number>>): LmeLocusTaskClass {
  if (counts.truncated > 0) return 'truncated';
  if (counts.unretGold > 0) return 'unretGold';
  if (counts.unretOther > 0) return 'unretOther';
  if (counts.computed > 0) return 'computed';
  if (counts.numeric > 0) return 'numeric';
  return 'full';
}

/** Re-derive every arm-task's token and task classes from its rendered pack. */
export function deriveLocusRows(
  tasks: readonly LmeFactLocusTask[],
  items: readonly LmeFactLocusItem[],
): LmeLocusRow[] {
  const byId = new Map(items.map((item) => [item.id, item] as const));
  return tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) throw new RangeError(`arm has no item for task ${task.id}`);
    const bullets = packBullets(item.rendered);
    const rank = evidenceRank(bullets, task.answerSessions);
    const dose = rank === 0 ? null : rank - 1;
    const excluded =
      task.abstention || task.type === 'single-session-preference' || task.tokens.length === 0;
    if (excluded) {
      return {
        id: task.id,
        type: task.type,
        abstention: task.abstention,
        dose,
        taskClass: 'unscored',
        counts: { ...EMPTY_TOKEN_COUNTS },
        correct: item.correct,
      };
    }
    const present = new Set(contentTokens(item.rendered).map(tokenHash));
    const counts: Record<LmeLocusTokenClass, number> = { ...EMPTY_TOKEN_COUNTS };
    for (const token of task.tokens) {
      const tokenClass = classifyToken(token, present, item.rendered, task.answerSessions);
      counts[tokenClass] += 1;
    }
    return {
      id: task.id,
      type: task.type,
      abstention: task.abstention,
      dose,
      taskClass: taskClassOf(counts),
      counts,
      correct: item.correct,
    };
  });
}

function bucketOf(rows: readonly LmeLocusRow[], taskClass: LmeLocusTaskClass): LmeLocusBucket {
  const scoped = rows.filter((row) => row.taskClass === taskClass);
  const correct = scoped.filter((row) => row.correct).length;
  return { tasks: scoped.length, correct, accuracyPp: share(correct, scoped.length) };
}

function headErrorsOf(rows: readonly LmeLocusRow[]): LmeLocusHeadErrors {
  const wrong = rows.filter((row) => row.dose === 0 && row.taskClass !== 'unscored' && !row.correct);
  const count = (taskClass: LmeLocusTaskClass): number =>
    wrong.filter((row) => row.taskClass === taskClass).length;
  const full = count('full');
  const truncated = count('truncated');
  const unretGold = count('unretGold');
  const unretOther = count('unretOther');
  const computed = count('computed');
  const numeric = count('numeric');
  const missing = truncated + unretGold + unretOther + computed;
  return {
    total: full + truncated + unretGold + unretOther + computed + numeric,
    full,
    truncated,
    unretGold,
    unretOther,
    computed,
    numeric,
    missing,
    truncatedShare: fraction(truncated, missing),
  };
}

function summarizeArm(arm: LmeFactLocusArm): LmeFactLocusArmSummary {
  const rows = arm.rows;
  const scored = rows.filter((row) => row.taskClass !== 'unscored');
  const correct = rows.filter((row) => row.correct).length;
  const tokenClasses: Record<LmeLocusTokenClass, number> = { ...EMPTY_TOKEN_COUNTS };
  for (const row of scored) {
    for (const tokenClass of LME_LOCUS_TOKEN_CLASSES) tokenClasses[tokenClass] += row.counts[tokenClass];
  }
  const missingTokens =
    tokenClasses.truncated + tokenClasses.unretGold + tokenClasses.unretOther + tokenClasses.computed;
  const tokenShares: Record<LmeLocusMissingClass, number> = {
    truncated: fraction(tokenClasses.truncated, missingTokens),
    unretGold: fraction(tokenClasses.unretGold, missingTokens),
    unretOther: fraction(tokenClasses.unretOther, missingTokens),
    computed: fraction(tokenClasses.computed, missingTokens),
  };
  const taskClasses: Record<LmeLocusTaskClass, number> = {
    truncated: 0,
    unretGold: 0,
    unretOther: 0,
    computed: 0,
    numeric: 0,
    full: 0,
  };
  for (const row of rows) {
    if (row.taskClass !== 'unscored') taskClasses[row.taskClass] += 1;
  }
  const missingTasks =
    taskClasses.truncated + taskClasses.unretGold + taskClasses.unretOther + taskClasses.computed;
  const taskShares: Record<LmeLocusMissingClass, number> = {
    truncated: fraction(taskClasses.truncated, missingTasks),
    unretGold: fraction(taskClasses.unretGold, missingTasks),
    unretOther: fraction(taskClasses.unretOther, missingTasks),
    computed: fraction(taskClasses.computed, missingTasks),
  };
  const buckets: Record<LmeLocusTaskClass, LmeLocusBucket> = {
    truncated: bucketOf(rows, 'truncated'),
    unretGold: bucketOf(rows, 'unretGold'),
    unretOther: bucketOf(rows, 'unretOther'),
    computed: bucketOf(rows, 'computed'),
    numeric: bucketOf(rows, 'numeric'),
    full: bucketOf(rows, 'full'),
  };
  const truncatedBucket = buckets.truncated;
  const fullBucket = buckets.full;
  return {
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    tasks: rows.length,
    correct,
    accuracyPp: share(correct, rows.length),
    unscored: rows.length - scored.length,
    tokenClasses,
    missingTokens,
    tokenShares,
    taskClasses,
    missingTasks,
    taskShares,
    buckets,
    truncationGapPp: round2(fullBucket.accuracyPp - truncatedBucket.accuracyPp),
    truncationFisherP: roundP(
      fisherExactTwoSided(
        fullBucket.correct,
        fullBucket.tasks - fullBucket.correct,
        truncatedBucket.correct,
        truncatedBucket.tasks - truncatedBucket.correct,
      ),
    ),
    taskVector: LME_LOCUS_TASK_CLASSES.map((taskClass) => taskClasses[taskClass]).join('/'),
    headErrors: headErrorsOf(rows),
  };
}

function largestMissingClass(summary: LmeFactLocusArmSummary): LmeLocusMissingClass {
  let largest: LmeLocusMissingClass = 'truncated';
  for (const taskClass of LME_LOCUS_MISSING_CLASSES) {
    if (summary.taskClasses[taskClass] > summary.taskClasses[largest]) largest = taskClass;
  }
  return largest;
}

export function buildLmeFactLocus(input: LmeFactLocusInput): LmeFactLocusRecord {
  if (input.schema !== LME_FACT_LOCUS_SCHEMA) throw new RangeError('schema mismatch');
  const summaries = input.arms.map(summarizeArm);
  const primary = summaries.find((arm) => arm.id === input.primary);
  if (primary === undefined) throw new RangeError('primary arm is not in the corpus');
  const treatment = summaries.find((arm) => arm.id === input.treatment);
  if (treatment === undefined || treatment.id === primary.id) {
    throw new RangeError('treatment arm must be another arm of the corpus');
  }
  const config = input.config;
  const others = summaries.filter((arm) => arm.id !== primary.id);
  const replicated =
    others.filter((arm) => arm.missingTasks > 0 && largestMissingClass(arm) === 'truncated').length >=
    config.replicationArms;
  const vectors = [...new Set(summaries.map((arm) => arm.taskVector))];
  const identical = vectors.length === 1;
  const truncationDominant = primary.taskShares.truncated >= config.truncationShareGate;
  const truncationCostly =
    primary.truncationGapPp >= config.truncationGapPp && primary.truncationFisherP < config.truncationAlpha;
  const goldUnseenRare = primary.taskShares.unretGold <= config.goldUnseenShareGate;
  const headErrorsTruncated = primary.headErrors.truncatedShare >= config.headTruncationGate;
  const verdict: LmeFactLocusVerdict = {
    truncationDominant,
    truncationCostly,
    goldUnseenRare,
    headErrorsTruncated,
    replicated,
    dispatchRecommended: false,
    nextPairCny: config.nextPairCny,
    reason: `truncated ${primary.taskClasses.truncated}/${primary.missingTasks} missing-fact tasks (${primary.taskShares.truncated}), unretGold ${primary.taskClasses.unretGold} (${primary.taskShares.unretGold}), full-truncated ${primary.truncationGapPp} pp (p ${primary.truncationFisherP}), ${primary.headErrors.truncated}/${primary.headErrors.missing} missing head errors truncated; no paid arm dispatched`,
  };
  return {
    schema: input.schema,
    metric: LME_FACT_LOCUS_METRIC,
    source: input.source,
    dataset: input.dataset,
    config,
    primary: input.primary,
    treatment: input.treatment,
    corpus: { tasks: primary.tasks, arms: summaries },
    structural: { vectors, identical },
    verdict,
    limitations: [
      'The registration was amended after an exploratory tally on the primary arm: every probability is descriptive.',
      'Location is lexical: a token is attributed to every session whose raw text contains it after the R492 tokenizer, so a common word or a paraphrase can put a token in a session that does not answer the question.',
      'Visibility is the R488 marker test: a session counts as visible when its `(id)` marker appears in a rendered bullet, not when the bullet carries the sentence that answers the question.',
      'Numeric gold tokens (`$`, `%` and digits only) are separated because incidental digit occurrences and currency formatting make their lexical location unreadable; they are excluded from the missing-token shares.',
      'Only answerable tasks are scored (abstention ids, rubric-scored preference items and tokenless answers are unscored); task class precedence is truncated > unretGold > unretOther > computed > numeric.',
      'The two hybrid retrieval arms render a slightly different retrieval set (task vector 63/6/28/5/44/244 against 64/9/26/5/42/244 on the other six); R492 coverage classes still agree on all eight, so the difference sits in numeric and other-session tokens.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

export function checkLmeFactLocus(record: LmeFactLocusRecord, input: LmeFactLocusInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLmeFactLocus(input))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function lmeFactLocusLines(record: LmeFactLocusRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { verdict } = record;
  const armLine = (arm: LmeFactLocusArmSummary): string =>
    `arm ${arm.id}: ${arm.arm} acc ${arm.accuracyPp} (${arm.correct}/${arm.tasks}), missing-fact tasks ${arm.missingTasks} truncated ${arm.taskClasses.truncated} (${arm.taskShares.truncated}) unretGold ${arm.taskClasses.unretGold} unretOther ${arm.taskClasses.unretOther} computed ${arm.taskClasses.computed} numeric ${arm.taskClasses.numeric}, missing tokens ${arm.missingTokens} truncated ${arm.tokenShares.truncated} unretGold ${arm.tokenShares.unretGold} unretOther ${arm.tokenShares.unretOther} computed ${arm.tokenShares.computed}, full ${arm.buckets.full.accuracyPp} truncated ${arm.buckets.truncated.accuracyPp} gap ${arm.truncationGapPp} pp (p ${arm.truncationFisherP}), headErrors missing ${arm.headErrors.missing} truncated ${arm.headErrors.truncated} (${arm.headErrors.truncatedShare})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, ${record.corpus.arms.length} committed arms, primary ${record.primary}`,
    ...record.corpus.arms.map(armLine),
    `structural: ${record.structural.vectors.length} distinct task vector(s), identical ${flag(record.structural.identical)}`,
    `verdict: truncationDominant ${flag(verdict.truncationDominant)}, truncationCostly ${flag(verdict.truncationCostly)}, goldUnseenRare ${flag(verdict.goldUnseenRare)}, headErrorsTruncated ${flag(verdict.headErrorsTruncated)}, replicated ${flag(verdict.replicated)}, dispatch ${flag(verdict.dispatchRecommended)} (next pair CNY ${verdict.nextPairCny}) — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

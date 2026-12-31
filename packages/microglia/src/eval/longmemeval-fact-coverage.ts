/**
 * R492: is the fact even in the pack? Lexical gold coverage on the eight committed LongMemEval-S
 * arms, at zero calls.
 *
 * R491 showed that 74 of the fresh baseline's 91 read-side errors already have the gold session as
 * the first bullet, and that 67 of those 74 are answerable items. R492 asks whether the *fact* is
 * in the pack at all: for every answerable task the content tokens of the gold answer are derived
 * (lowercased, NFKD-normalised, `[a-z0-9$%]` runs, length at least 2, not a stopword), stored in
 * the fixture as sorted SHA-256 hashes only, and searched in the token-hash set of the rendered
 * pack. A task is `full` when every gold token occurs in the pack, `partial` when some do and
 * `none` when none do; abstention items, rubric-scored preference items and answers with no
 * content token are `unscored` and counted.
 *
 * The record publishes, per arm, the accuracy of the three coverage classes with the full-minus-none
 * gap and its exact two-sided Fisher p, the coverage vector, the split of the answerable head
 * errors (dose 0) by coverage class, and whether all eight arms carry the same coverage vector. The
 * registration's amendment states the classification was written after an exploratory tally, so
 * every probability is descriptive and the study authorises no purchase.
 */
import { createHash } from 'node:crypto';
import { evidenceRank, fisherExactTwoSided, packBullets } from './longmemeval-read-admission.js';

export const LME_FACT_COVERAGE_SCHEMA = 'microglia.longmemeval-fact-coverage/1';
export const LME_FACT_COVERAGE_METRIC = 'longmemeval-fact-coverage@lexical-gold-coverage@committed-arm/1';

/** The three scored coverage classes, in decreasing order of presence. */
export const LME_COVERAGE_CLASSES = ['full', 'partial', 'none'] as const;

export type LmeCoverageClass = (typeof LME_COVERAGE_CLASSES)[number];

/** Function words dropped before hashing; kept in the record so a rebuild uses the same set. */
export const LME_STOPWORDS: readonly string[] = [
  'the', 'and', 'a', 'an', 'of', 'to', 'in', 'is', 'it', 'my', 'you', 'your', 'with', 'for', 'on',
  'at', 'that', 'this', 'was', 'were', 'be', 'are', 'as', 'by', 'from', 'have', 'has', 'had', 'i',
  'we', 'they', 'he', 'she', 'them', 'his', 'her', 'their', 'not', 'no', 'but', 'or', 'if', 'then',
  'than', 'so', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'just', 'also',
  'very',
];

export type LmeFactCoverageConfig = {
  /** full minus none accuracy gap in pp that makes the coverage gradient hold. */
  readonly coverageGapPp: number;
  readonly coverageAlpha: number;
  readonly replicationArms: number;
  /** Share of answerable head errors that are not `full` that makes the fact-missing story hold. */
  readonly headMissingGate: number;
  /** Price of the next fresh LongMemEval pair (R485) this study does not buy. */
  readonly nextPairCny: number;
};

export type LmeFactCoverageTask = {
  readonly id: string;
  readonly type: string;
  readonly answerSessions: readonly string[];
  readonly abstention: boolean;
  /** Number of distinct content tokens of the gold answer. */
  readonly answerTokens: number;
  /** Sorted SHA-256 hex of each distinct content token; the token text itself is not stored. */
  readonly answerTokenHashes: readonly string[];
};

export type LmeFactCoverageItem = {
  readonly id: string;
  readonly rendered: string;
  readonly correct: boolean;
};

export type LmeFactCoverageRow = {
  readonly id: string;
  readonly type: string;
  readonly abstention: boolean;
  /** Bullets before the first gold bullet; null when the pack carries no gold marker. */
  readonly dose: number | null;
  readonly coverage: LmeCoverageClass | 'unscored';
  readonly correct: boolean;
};

export type LmeFactCoverageArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly rows: readonly LmeFactCoverageRow[];
};

export type LmeFactCoverageInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly config: LmeFactCoverageConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly tasks: readonly LmeFactCoverageTask[];
  readonly arms: readonly LmeFactCoverageArm[];
};

export type LmeCoverageBucket = {
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type LmeHeadCoverageErrors = {
  readonly answerableErrors: number;
  readonly fullErrors: number;
  readonly partialErrors: number;
  readonly noneErrors: number;
  /** (partial + none) errors over all answerable head errors, rounded to four places. */
  readonly notFullShare: number;
};

export type LmeFactCoverageArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly admitted: number;
  readonly absent: number;
  readonly unscored: number;
  readonly buckets: Readonly<Record<LmeCoverageClass, LmeCoverageBucket>>;
  readonly coverageGapPp: number;
  readonly coverageFisherP: number;
  /** `full/partial/none` task counts. */
  readonly coverageVector: string;
  readonly headErrors: LmeHeadCoverageErrors;
};

export type LmeFactCoverageVerdict = {
  readonly coverageGradient: boolean;
  readonly replicated: boolean;
  readonly headFactMissing: boolean;
  readonly coverageStructural: boolean;
  readonly dispatchRecommended: boolean;
  readonly nextPairCny: number;
  readonly reason: string;
};

export type LmeFactCoverageRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly config: LmeFactCoverageConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeFactCoverageArmSummary[] };
  readonly structural: { readonly vectors: readonly string[]; readonly identical: boolean };
  readonly verdict: LmeFactCoverageVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

const STOP_SET: ReadonlySet<string> = new Set(LME_STOPWORDS);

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

/** The lowercased NFKD content tokens of a text: `[a-z0-9$%]` runs, length at least 2, no stopword. */
export function contentTokens(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9$%]+/g, ' ')
    .split(' ')
    .filter((token) => token.length >= 2 && !STOP_SET.has(token));
}

/** SHA-256 hex of one token, the only form the derived fixture stores. */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Re-derive the per-task coverage rows from one arm's rendered packs. */
export function deriveCoverageRows(
  tasks: readonly LmeFactCoverageTask[],
  items: readonly LmeFactCoverageItem[],
): LmeFactCoverageRow[] {
  const byId = new Map(items.map((item) => [item.id, item] as const));
  return tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) throw new RangeError(`arm has no item for task ${task.id}`);
    const bullets = packBullets(item.rendered);
    const rank = evidenceRank(bullets, task.answerSessions);
    const present = new Set(contentTokens(item.rendered).map(tokenHash));
    const hit = task.answerTokenHashes.filter((hash) => present.has(hash)).length;
    const excluded =
      task.abstention || task.type === 'single-session-preference' || task.answerTokenHashes.length === 0;
    const coverage: LmeCoverageClass | 'unscored' = excluded
      ? 'unscored'
      : hit === task.answerTokenHashes.length
        ? 'full'
        : hit > 0
          ? 'partial'
          : 'none';
    return {
      id: task.id,
      type: task.type,
      abstention: task.abstention,
      dose: rank === 0 ? null : rank - 1,
      coverage,
      correct: item.correct,
    };
  });
}

function bucketOf(rows: readonly LmeFactCoverageRow[], coverage: LmeCoverageClass): LmeCoverageBucket {
  const scoped = rows.filter((row) => row.coverage === coverage);
  const correct = scoped.filter((row) => row.correct).length;
  return { tasks: scoped.length, correct, accuracyPp: share(correct, scoped.length) };
}

function headErrorsOf(rows: readonly LmeFactCoverageRow[]): LmeHeadCoverageErrors {
  const wrong = rows.filter((row) => row.dose === 0 && row.coverage !== 'unscored' && !row.correct);
  const fullErrors = wrong.filter((row) => row.coverage === 'full').length;
  const partialErrors = wrong.filter((row) => row.coverage === 'partial').length;
  const noneErrors = wrong.filter((row) => row.coverage === 'none').length;
  const answerableErrors = fullErrors + partialErrors + noneErrors;
  return {
    answerableErrors,
    fullErrors,
    partialErrors,
    noneErrors,
    notFullShare: answerableErrors === 0 ? 0 : round4((partialErrors + noneErrors) / answerableErrors),
  };
}

function summarizeArm(arm: LmeFactCoverageArm): LmeFactCoverageArmSummary {
  const rows = arm.rows;
  const correct = rows.filter((row) => row.correct).length;
  const full = bucketOf(rows, 'full');
  const partial = bucketOf(rows, 'partial');
  const none = bucketOf(rows, 'none');
  return {
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    tasks: rows.length,
    correct,
    accuracyPp: share(correct, rows.length),
    admitted: rows.filter((row) => row.dose !== null).length,
    absent: rows.filter((row) => row.dose === null).length,
    unscored: rows.filter((row) => row.coverage === 'unscored').length,
    buckets: { full, partial, none },
    coverageGapPp: round2(full.accuracyPp - none.accuracyPp),
    coverageFisherP: roundP(
      fisherExactTwoSided(full.correct, full.tasks - full.correct, none.correct, none.tasks - none.correct),
    ),
    coverageVector: `${full.tasks}/${partial.tasks}/${none.tasks}`,
    headErrors: headErrorsOf(rows),
  };
}

export function buildLmeFactCoverage(input: LmeFactCoverageInput): LmeFactCoverageRecord {
  if (input.schema !== LME_FACT_COVERAGE_SCHEMA) throw new RangeError('schema mismatch');
  const summaries = input.arms.map(summarizeArm);
  const primary = summaries.find((arm) => arm.id === input.primary);
  if (primary === undefined) throw new RangeError('primary arm is not in the corpus');
  const treatment = summaries.find((arm) => arm.id === input.treatment);
  if (treatment === undefined || treatment.id === primary.id) {
    throw new RangeError('treatment arm must be another arm of the corpus');
  }
  const config = input.config;
  const others = summaries.filter((arm) => arm.id !== primary.id);
  const sameSign = others.filter((arm) => arm.coverageGapPp > 0).length;
  const replicated = sameSign >= config.replicationArms;
  const vectors = [...new Set(summaries.map((arm) => arm.coverageVector))];
  const coverageStructural = vectors.length === 1;
  const coverageGradient = primary.coverageGapPp >= config.coverageGapPp && primary.coverageFisherP < config.coverageAlpha;
  const headFactMissing = primary.headErrors.notFullShare >= config.headMissingGate;
  const verdict: LmeFactCoverageVerdict = {
    coverageGradient,
    replicated,
    headFactMissing,
    coverageStructural,
    dispatchRecommended: false,
    nextPairCny: config.nextPairCny,
    reason: `full ${primary.buckets.full.accuracyPp} pp vs none ${primary.buckets.none.accuracyPp} pp; ${primary.headErrors.partialErrors + primary.headErrors.noneErrors}/${primary.headErrors.answerableErrors} head errors not full; coverage vector ${primary.coverageVector} identical across arms ${coverageStructural}; no paid arm dispatched`,
  };
  return {
    schema: input.schema,
    metric: LME_FACT_COVERAGE_METRIC,
    source: input.source,
    dataset: input.dataset,
    config,
    primary: input.primary,
    treatment: input.treatment,
    corpus: { tasks: input.tasks.length, arms: summaries },
    structural: { vectors, identical: coverageStructural },
    verdict,
    limitations: [
      'The registration was amended after an exploratory tally on the same committed records: every probability is descriptive.',
      'Coverage is lexical: the fixture stores content-token hashes, so a paraphrased answer that never repeats the gold wording counts as missing, and a coincidence can count as present.',
      'Token hashes are a set: repetition and position are not weighted, and answers whose content tokens are all stopwords are unscored with the rest of the excluded population.',
      'Only answerable tasks are scored (abstention ids, rubric-scored preference items and tokenless answers are unscored); coverage is a property of the retrieval set, so differences across arms are expected to be zero by construction.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

export function checkLmeFactCoverage(record: LmeFactCoverageRecord, input: LmeFactCoverageInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLmeFactCoverage(input))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function lmeFactCoverageLines(record: LmeFactCoverageRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { verdict } = record;
  const armLine = (arm: LmeFactCoverageArmSummary): string =>
    `arm ${arm.id}: ${arm.arm} acc ${arm.accuracyPp} (${arm.correct}/${arm.tasks}), full ${arm.buckets.full.correct}/${arm.buckets.full.tasks} (${arm.buckets.full.accuracyPp}) partial ${arm.buckets.partial.correct}/${arm.buckets.partial.tasks} (${arm.buckets.partial.accuracyPp}) none ${arm.buckets.none.correct}/${arm.buckets.none.tasks} (${arm.buckets.none.accuracyPp}) gap ${arm.coverageGapPp} pp (p ${arm.coverageFisherP}) vector ${arm.coverageVector} headErrors full ${arm.headErrors.fullErrors} partial ${arm.headErrors.partialErrors} none ${arm.headErrors.noneErrors}`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, ${record.corpus.arms.length} committed arms, primary ${record.primary}`,
    ...record.corpus.arms.map(armLine),
    `structural: ${record.structural.vectors.length} distinct coverage vector(s), identical ${flag(record.structural.identical)}`,
    `verdict: gradient ${flag(verdict.coverageGradient)}, replicated ${flag(verdict.replicated)}, headFactMissing ${flag(verdict.headFactMissing)}, structural ${flag(verdict.coverageStructural)}, dispatch ${flag(verdict.dispatchRecommended)} (next pair CNY ${verdict.nextPairCny}) — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

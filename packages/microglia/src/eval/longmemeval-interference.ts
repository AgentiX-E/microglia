/**
 * R491: the interference dose of a remembered pack, read back from the eight committed
 * LongMemEval-S arms at zero calls.
 *
 * R488 established that the gold evidence is admitted on 96.8-98.0% of tasks and that its rank
 * inside the pack is a symptom of retrieval rather than a lever. R491 asks the next question the
 * read side has to answer before any money moves: when the answer is wrong, how many bullets
 * stood in front of the right one, and is the failure a ranking failure or a use failure?
 *
 * For every arm-task the pack is split into its window-unit bullets (`- [` lines) and the dose `k`
 * is the number of bullets before the first bullet carrying an official `answer_session_ids`
 * marker (`k = 0` means the gold session is the first bullet). Tasks with no marker are `absent`
 * and carry no dose. The record publishes, per arm, the accuracy of each dose bucket, the error
 * split between `k = 0` and `k >= 1`, and the class of every `k = 0` error from metadata only
 * (official abstention ids, rubric-scored preference items, the rest answerable). The fresh R486
 * pair is then used as the only contrast on the lane: the polarity form pushes the gold session
 * later by construction, so if ordering were the cause its `k >= 1` accuracy would drop.
 *
 * Every probability is descriptive (see the registration's amendment): the study authorises no
 * purchase in any outcome.
 */
import {
  evidenceRank,
  fisherExactTwoSided,
  packBullets,
  type LmeReadAdmissionTask,
} from './longmemeval-read-admission.js';

export const LME_INTERFERENCE_SCHEMA = 'microglia.longmemeval-interference/1';
export const LME_INTERFERENCE_METRIC = 'longmemeval-interference@interference-dose@committed-arm/1';

/** The dose buckets published per arm, in increasing order. */
export const LME_DOSE_BUCKETS = ['0', '1', '2', '3-5', '6+'] as const;

export type LmeInterferenceConfig = {
  /** Share of read-side errors sitting at k = 0 that makes the head dominant. */
  readonly k0ShareGate: number;
  /** Accuracy gap in pp between k = 0 and k >= 1 that makes the gradient hold. */
  readonly doseGapPp: number;
  readonly doseAlpha: number;
  readonly replicationArms: number;
  readonly orderCausalGapPp: number;
  readonly orderCausalAlpha: number;
  /** Price of the next fresh LongMemEval pair (R485) this study does not buy. */
  readonly nextPairCny: number;
};

export type LmeInterferenceItem = {
  readonly id: string;
  readonly rendered: string;
  readonly correct: boolean;
};

export type LmeInterferenceRow = {
  readonly id: string;
  /** Question type from the derived fixture metadata. */
  readonly type: string;
  /** Official abstention item (`_abs` id suffix). */
  readonly abstention: boolean;
  /** Bullets before the first gold bullet; null when the pack carries no gold marker. */
  readonly dose: number | null;
  readonly bullets: number;
  readonly correct: boolean;
};

export type LmeInterferenceArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly rows: readonly LmeInterferenceRow[];
};

export type LmeInterferenceInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly fixtureSha256: string };
  readonly config: LmeInterferenceConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly tasks: readonly LmeReadAdmissionTask[];
  readonly arms: readonly LmeInterferenceArm[];
};

export type LmeDoseBucket = {
  readonly bucket: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type LmeDoseSide = {
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type LmeErrorClasses = {
  readonly abstention: number;
  readonly preference: number;
  readonly answerable: number;
};

export type LmeInterferenceArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly admitted: number;
  readonly absent: number;
  /** Admitted tasks whose gold session is the first bullet. */
  readonly head: LmeDoseSide;
  /** Admitted tasks with at least one other bullet in front of the gold session. */
  readonly later: LmeDoseSide;
  readonly doseGapPp: number;
  readonly doseFisherP: number;
  readonly readSideErrors: number;
  readonly headErrors: number;
  readonly laterErrors: number;
  /** Share of read-side errors sitting at k = 0, rounded to four places. */
  readonly headShareOfReadSide: number;
  readonly headErrorClasses: LmeErrorClasses;
  readonly dose: readonly LmeDoseBucket[];
};

export type LmeInterferenceReplication = {
  readonly arms: number;
  readonly sameSign: number;
  readonly required: number;
  readonly replicated: boolean;
};

export type LmeInterferenceOrdering = {
  readonly treatment: string;
  readonly treatmentSide: LmeDoseSide;
  readonly baselineSide: LmeDoseSide;
  readonly gapPp: number;
  readonly fisherP: number;
};

export type LmeInterferenceVerdict = {
  readonly k0Dominant: boolean;
  readonly doseGradient: boolean;
  readonly replicated: boolean;
  readonly orderingNotCausal: boolean;
  readonly dispatchRecommended: boolean;
  readonly nextPairCny: number;
  readonly reason: string;
};

export type LmeInterferenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: { readonly name: string; readonly tasks: number; readonly fixtureSha256: string };
  readonly config: LmeInterferenceConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeInterferenceArmSummary[] };
  readonly replication: LmeInterferenceReplication;
  readonly ordering: LmeInterferenceOrdering;
  readonly verdict: LmeInterferenceVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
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

/** The dose bucket of a defined dose. */
export function doseBucket(dose: number): string {
  if (dose <= 2) return LME_DOSE_BUCKETS[dose] as string;
  if (dose <= 5) return '3-5';
  return '6+';
}

/** The error class of a wrong task, from fixture metadata only. */
export function errorClass(row: LmeInterferenceRow): keyof LmeErrorClasses {
  if (row.abstention) return 'abstention';
  if (row.type === 'single-session-preference') return 'preference';
  return 'answerable';
}

/** Re-derive the per-task dose rows from one arm's rendered packs. */
export function deriveInterferenceRows(
  tasks: readonly LmeReadAdmissionTask[],
  items: readonly LmeInterferenceItem[],
): LmeInterferenceRow[] {
  const byId = new Map(items.map((item) => [item.id, item] as const));
  return tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) throw new RangeError(`arm has no item for task ${task.id}`);
    const bullets = packBullets(item.rendered);
    const rank = evidenceRank(bullets, task.answerSessions);
    return {
      id: task.id,
      type: task.type,
      abstention: task.id.endsWith('_abs'),
      dose: rank === 0 ? null : rank - 1,
      bullets: bullets.length,
      correct: item.correct,
    };
  });
}

function sideOf(rows: readonly LmeInterferenceRow[]): LmeDoseSide {
  const correct = rows.filter((row) => row.correct).length;
  return { tasks: rows.length, correct, accuracyPp: share(correct, rows.length) };
}

function summarizeArm(arm: LmeInterferenceArm): LmeInterferenceArmSummary {
  const correct = arm.rows.filter((row) => row.correct).length;
  const admitted = arm.rows.filter((row) => row.dose !== null);
  const head = admitted.filter((row) => row.dose === 0);
  const later = admitted.filter((row) => row.dose !== null && row.dose > 0);
  const headSide = sideOf(head);
  const laterSide = sideOf(later);
  const headErrors = headSide.tasks - headSide.correct;
  const laterErrors = laterSide.tasks - laterSide.correct;
  const readSideErrors = headErrors + laterErrors;
  const headErrorClasses: { abstention: number; preference: number; answerable: number } = {
    abstention: 0,
    preference: 0,
    answerable: 0,
  };
  for (const row of head) {
    if (!row.correct) headErrorClasses[errorClass(row)] += 1;
  }
  const dose = LME_DOSE_BUCKETS.map((bucket) => {
    const rows = admitted.filter((row) => row.dose !== null && doseBucket(row.dose) === bucket);
    const hits = rows.filter((row) => row.correct).length;
    return { bucket, tasks: rows.length, correct: hits, accuracyPp: share(hits, rows.length) };
  });
  return {
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    tasks: arm.rows.length,
    correct,
    accuracyPp: share(correct, arm.rows.length),
    admitted: admitted.length,
    absent: arm.rows.length - admitted.length,
    head: headSide,
    later: laterSide,
    doseGapPp: round2(headSide.accuracyPp - laterSide.accuracyPp),
    doseFisherP: roundP(
      fisherExactTwoSided(
        headSide.correct,
        headSide.tasks - headSide.correct,
        laterSide.correct,
        laterSide.tasks - laterSide.correct,
      ),
    ),
    readSideErrors,
    headErrors,
    laterErrors,
    headShareOfReadSide: readSideErrors === 0 ? 0 : round4(headErrors / readSideErrors),
    headErrorClasses,
    dose,
  };
}

export function buildLmeInterference(input: LmeInterferenceInput): LmeInterferenceRecord {
  if (input.schema !== LME_INTERFERENCE_SCHEMA) throw new RangeError('schema mismatch');
  const summaries = input.arms.map(summarizeArm);
  const primary = summaries.find((arm) => arm.id === input.primary);
  if (primary === undefined) throw new RangeError('primary arm is not in the corpus');
  const treatment = summaries.find((arm) => arm.id === input.treatment);
  if (treatment === undefined || treatment.id === primary.id) {
    throw new RangeError('treatment arm must be another arm of the corpus');
  }
  const config = input.config;
  const others = summaries.filter((arm) => arm.id !== primary.id);
  const sameSign = others.filter((arm) => arm.doseGapPp > 0).length;
  const replicated = sameSign >= config.replicationArms;
  const ordering: LmeInterferenceOrdering = {
    treatment: treatment.id,
    treatmentSide: treatment.later,
    baselineSide: primary.later,
    gapPp: round2(treatment.later.accuracyPp - primary.later.accuracyPp),
    fisherP: roundP(
      fisherExactTwoSided(
        treatment.later.correct,
        treatment.later.tasks - treatment.later.correct,
        primary.later.correct,
        primary.later.tasks - primary.later.correct,
      ),
    ),
  };
  const k0Dominant = primary.headShareOfReadSide >= config.k0ShareGate;
  const doseGradient = primary.doseGapPp >= config.doseGapPp && primary.doseFisherP < config.doseAlpha;
  const orderingNotCausal = ordering.gapPp >= config.orderCausalGapPp && ordering.fisherP < config.orderCausalAlpha;
  const verdict: LmeInterferenceVerdict = {
    k0Dominant,
    doseGradient,
    replicated,
    orderingNotCausal,
    dispatchRecommended: false,
    nextPairCny: config.nextPairCny,
    reason: `head holds ${primary.headErrors}/${primary.readSideErrors} read-side errors; ordering ${
      orderingNotCausal ? 'not causal' : 'still open'
    }; no paid arm dispatched`,
  };
  return {
    schema: input.schema,
    metric: LME_INTERFERENCE_METRIC,
    source: input.source,
    dataset: input.dataset,
    config,
    primary: input.primary,
    treatment: input.treatment,
    corpus: { tasks: input.tasks.length, arms: summaries },
    replication: { arms: others.length, sameSign, required: config.replicationArms, replicated },
    ordering,
    verdict,
    limitations: [
      'The registration was amended after an exploratory aggregate count on the same committed records: every probability is descriptive.',
      'Dose counts bullets, not tokens or sessions: a pack can carry several bullets of the same session, so k is a position in the rendered note list, not a count of competing facts.',
      'Error classes come from fixture metadata (abstention id suffix, rubric-scored preference type); answerable errors are not judged for whether the gold value was stated.',
      'The fresh pair is the only contrast; the other six arms are replication of a sign, not six independent tests.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

export function checkLmeInterference(record: LmeInterferenceRecord, input: LmeInterferenceInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLmeInterference(input))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function lmeInterferenceLines(record: LmeInterferenceRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { verdict } = record;
  const armLine = (arm: LmeInterferenceArmSummary): string =>
    `arm ${arm.id}: ${arm.arm} acc ${arm.accuracyPp} (${arm.correct}/${arm.tasks}), admitted ${arm.admitted}, dose0 ${arm.head.correct}/${arm.head.tasks} vs later ${arm.later.correct}/${arm.later.tasks} gap ${arm.doseGapPp} pp (p ${arm.doseFisherP}), errors head ${arm.headErrors}/${arm.readSideErrors} (${arm.headShareOfReadSide})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.tasks} tasks, ${record.corpus.arms.length} committed arms, primary ${record.primary}`,
    ...record.corpus.arms.map(armLine),
    `ordering: ${record.ordering.treatment} later ${record.ordering.treatmentSide.accuracyPp} vs baseline later ${record.ordering.baselineSide.accuracyPp}, gap ${record.ordering.gapPp} pp (p ${record.ordering.fisherP})`,
    `replication: ${record.replication.sameSign}/${record.replication.arms} others same sign, required ${record.replication.required}, replicated ${flag(record.replication.replicated)}`,
    `verdict: headDominant ${flag(verdict.k0Dominant)}, gradient ${flag(verdict.doseGradient)}, replicated ${flag(verdict.replicated)}, orderingNotCausal ${flag(verdict.orderingNotCausal)}, dispatch ${flag(verdict.dispatchRecommended)} (next pair CNY ${verdict.nextPairCny}) — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

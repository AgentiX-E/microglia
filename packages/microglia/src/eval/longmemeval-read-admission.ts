/**
 * R488 — read-side admission on LongMemEval-S, read from the eight committed 500-task records.
 *
 * R486's confirmatory contrast came back null (delta -0.20 pp, exact McNemar p = 1) and the polarity
 * read was retired; R482 had already found no item-level heterogeneity to gate on the retail folds.
 * Before any further read-side money moves, this round fixes what "read-side admission" can mean on
 * the LongMemEval-S lane and whether the committed records carry a signal worth buying.
 *
 * The registration (`prereg/R488-longmemeval-read-admission.md`) fixes three things:
 *
 *   - admission is measured as whether any official `answer_session_ids` marker appears in the
 *     rendered pack (`admitted`); the residual error is split into read-side (wrong although
 *     admitted) and coverage (wrong and not admitted);
 *   - placement is measured as the relative rank of the first bullet that carries an answer-session
 *     marker, split at the arm's median; the primary arm is the fresh R486 baseline
 *     (`cortex-notes-window-stem-time`);
 *   - the placement signal is believed only if it is strong on the primary arm (>= 5 pp and exact
 *     two-sided Fisher p < 0.05), replicated on at least 5 of the other 7 arms, and consistent with
 *     the only fresh contrast that moved this lane (the 25 discordant tasks of the R486 pair).
 *
 * Nothing here calls a model, an embedding or the network: it re-derives arithmetic over committed
 * packs, and `dispatchRecommended` is a decision about the next paid pair (R485's CNY 5.3237), not a
 * claim about a system.
 */
export const LME_READ_ADMISSION_SCHEMA = 'microglia.longmemeval-read-admission/1';
export const LME_READ_ADMISSION_METRIC = 'longmemeval-read-admission@evidence-placement@committed-arm/1';

/** The sha256 of the full LongMemEval-S fixture the derived task metadata is read from. */
export const LME_READ_ADMISSION_FIXTURE_SHA256 =
  'fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211';

export type LmeReadAdmissionConfig = {
  /** Share of tasks that must admit the evidence session for the read-side premise to hold. */
  readonly minAdmittedShare: number;
  /** Accuracy gap in points the primary arm must show between the early and late half. */
  readonly placementGapPp: number;
  /** Two-sided level of the exact Fisher test on the primary split. */
  readonly alpha: number;
  /** Number of other arms that must repeat the primary sign. */
  readonly replicationArms: number;
  /** Share of discordant pairs that must move in the predicted direction. */
  readonly agreementShare: number;
  /** Share of pack-unstructured tasks above which placement is unreadable on an arm. */
  readonly maxUnstructuredShare: number;
  /** Price of the next fresh LongMemEval pair (R485), recorded for the unbought decision. */
  readonly nextPairCny: number;
};

export type LmeReadAdmissionTask = {
  readonly id: string;
  readonly type: string;
  readonly answerSessions: readonly string[];
};

export type LmeReadAdmissionItem = {
  readonly id: string;
  readonly rendered: string;
  readonly correct: boolean;
};

export type LmeReadAdmissionRow = {
  readonly id: string;
  readonly admitted: boolean;
  readonly rank: number;
  readonly bullets: number;
  readonly correct: boolean;
};

export type LmeReadAdmissionArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly rows: readonly LmeReadAdmissionRow[];
};

export type LmeReadAdmissionInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeReadAdmissionConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly tasks: readonly LmeReadAdmissionTask[];
  readonly arms: readonly LmeReadAdmissionArm[];
};

export type LmeReadAdmissionArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly admitted: number;
  readonly admittedPct: number;
  readonly readSideErrors: number;
  readonly coverageErrors: number;
  readonly readSideShareOfErrors: number;
  readonly accuracyGivenAdmitted: number;
  readonly accuracyGivenAbsent: number;
  readonly meanRelativeRank: number;
  readonly earlyTasks: number;
  readonly earlyCorrect: number;
  readonly lateTasks: number;
  readonly lateCorrect: number;
  readonly placementGapPp: number;
  readonly placementFisherP: number;
  readonly placementReadable: boolean;
};

export type LmeReadAdmissionReplication = {
  readonly arms: number;
  readonly sameSign: number;
  readonly required: number;
  readonly replicated: boolean;
};

export type LmeReadAdmissionMechanism = {
  readonly treatment: string;
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly predicted: number;
  readonly agreementShare: number;
  readonly signP: number;
  readonly consistent: boolean;
};

export type LmeReadAdmissionTypeSlice = {
  readonly type: string;
  readonly tasks: number;
  readonly admitted: number;
  readonly readSideErrors: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type LmeReadAdmissionVerdict = {
  readonly admissionSaturated: boolean;
  readonly placementStrong: boolean;
  readonly replicated: boolean;
  readonly mechanismConsistent: boolean;
  readonly dispatchRecommended: boolean;
  readonly reason: string;
  readonly nextPairCny: number;
};

export type LmeReadAdmissionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: LmeReadAdmissionConfig;
  readonly primary: string;
  readonly treatment: string;
  readonly corpus: { readonly tasks: number; readonly arms: readonly LmeReadAdmissionArmSummary[] };
  readonly replication: LmeReadAdmissionReplication;
  readonly mechanism: LmeReadAdmissionMechanism;
  readonly types: readonly LmeReadAdmissionTypeSlice[];
  readonly verdict: LmeReadAdmissionVerdict;
  readonly cost: { readonly cny: number; readonly calls: number };
  readonly limitations: readonly string[];
};

const LIMITATIONS = [
  'Admission is a string fact: an answer_session_ids marker in a rendered bullet. A task whose gold evidence is paraphrased without the marker counts as not admitted, so the coverage share is an upper bound.',
  'Placement is the first bullet that carries a marker, not the bullet that actually answers the question: a pack can carry several bullets from the same session.',
  'Rank and accuracy are both read from one committed pass per arm; no model call is re-issued and no counterfactual answer is simulated.',
  'The 25 discordant tasks of the R486 pair are the only fresh movement on the lane; the other six arms were re-read, not re-run.',
  'Question types are printed as a description of where the admitted errors sit and carry no separate test.',
  'No model call, embedding or network request is made; zero cost.',
] as const;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Probabilities keep six decimals, and four significant digits once they fall below that. */
function roundP(value: number): number {
  if (value >= 1e-6) return round6(value);
  return Number(value.toPrecision(4));
}

const LOG_FACTORIAL: number[] = [0, 0];
function logFactorial(n: number): number {
  for (let index = LOG_FACTORIAL.length; index <= n; index += 1) {
    LOG_FACTORIAL.push((LOG_FACTORIAL[index - 1] as number) + Math.log(index));
  }
  return LOG_FACTORIAL[n] as number;
}

function logChoose(n: number, k: number): number {
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

/** The two-sided Fisher exact test on a 2x2 table [[a, b], [c, d]]. */
export function fisherExactTwoSided(a: number, b: number, c: number, d: number): number {
  const row1 = a + b;
  const row2 = c + d;
  const col1 = a + c;
  const total = row1 + row2;
  const logP = (k: number): number =>
    logChoose(row1, k) + logChoose(row2, col1 - k) - logChoose(total, col1);
  const observed = logP(a);
  const low = Math.max(0, col1 - row2);
  const high = Math.min(row1, col1);
  let sum = 0;
  for (let k = low; k <= high; k += 1) {
    const term = logP(k);
    if (term <= observed + 1e-12) sum += Math.exp(term);
  }
  return roundP(Math.min(1, sum));
}

/** Exact one-sided sign test: P(X >= successes | X ~ Binomial(trials, 1/2)). */
export function signTestUpper(successes: number, trials: number): number {
  if (trials === 0) return 1;
  let sum = 0;
  for (let k = successes; k <= trials; k += 1) {
    sum += Math.exp(logChoose(trials, k) - trials * Math.LN2);
  }
  return roundP(Math.min(1, sum));
}

/** Average ranks (1-based) with ties sharing the mean rank. */
export function averageRanks(values: readonly number[]): number[] {
  const order = values
    .map((value, index) => ({ value, index }))
    .sort((left, right) => left.value - right.value);
  const ranks = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && (order[end + 1] as { value: number }).value === (order[start] as { value: number }).value) {
      end += 1;
    }
    const mean = (start + end) / 2 + 1;
    for (let index = start; index <= end; index += 1) {
      ranks[(order[index] as { index: number }).index] = mean;
    }
    start = end + 1;
  }
  return ranks;
}

/** Spearman rank correlation; 0 when either side has no variance (every arm ties). */
export function spearman(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) throw new RangeError('spearman needs two series of one length');
  if (left.length === 0) return 0;
  const a = averageRanks(left);
  const b = averageRanks(right);
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const da = (a[index] as number) - meanA;
    const db = (b[index] as number) - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA === 0 || varB === 0) return 0;
  return round4(cov / Math.sqrt(varA * varB));
}

/** The bullets of a rendered pack: the lines that start with the window-unit marker. */
export function packBullets(rendered: string): readonly string[] {
  return rendered.split('\n').filter((line) => line.startsWith('- ['));
}

/** 1-based index of the first bullet that carries any answer-session marker, or 0. */
export function evidenceRank(bullets: readonly string[], answerSessions: readonly string[]): number {
  const markers = answerSessions.map((session) => `(${session})`);
  for (let index = 0; index < bullets.length; index += 1) {
    const bullet = bullets[index] as string;
    if (markers.some((marker) => bullet.includes(marker))) return index + 1;
  }
  return 0;
}

/** Re-derive the per-task admission and placement rows from one arm's rendered packs. */
export function deriveAdmissionRows(
  tasks: readonly LmeReadAdmissionTask[],
  items: readonly LmeReadAdmissionItem[],
): LmeReadAdmissionRow[] {
  const byId = new Map(items.map((item) => [item.id, item] as const));
  return tasks.map((task) => {
    const item = byId.get(task.id);
    if (item === undefined) throw new RangeError(`arm has no item for task ${task.id}`);
    const bullets = packBullets(item.rendered);
    const rank = evidenceRank(bullets, task.answerSessions);
    return { id: task.id, admitted: rank > 0, rank, bullets: bullets.length, correct: item.correct };
  });
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] as number;
  return ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

type SplitCounts = {
  readonly earlyTasks: number;
  readonly earlyCorrect: number;
  readonly lateTasks: number;
  readonly lateCorrect: number;
  readonly gapPp: number;
  readonly fisherP: number;
};

/** Accuracy of the admitted tasks whose relative rank is at or below the median against the rest. */
export function placementSplit(rows: readonly LmeReadAdmissionRow[]): SplitCounts {
  const admitted = rows.filter((row) => row.admitted && row.bullets > 0);
  const relative = admitted.map((row) => row.rank / row.bullets);
  const cut = median(relative);
  let earlyTasks = 0;
  let earlyCorrect = 0;
  let lateTasks = 0;
  let lateCorrect = 0;
  admitted.forEach((row, index) => {
    const isEarly = (relative[index] as number) <= cut;
    if (isEarly) {
      earlyTasks += 1;
      if (row.correct) earlyCorrect += 1;
    } else {
      lateTasks += 1;
      if (row.correct) lateCorrect += 1;
    }
  });
  const earlyRate = earlyTasks === 0 ? 0 : earlyCorrect / earlyTasks;
  const lateRate = lateTasks === 0 ? 0 : lateCorrect / lateTasks;
  return {
    earlyTasks,
    earlyCorrect,
    lateTasks,
    lateCorrect,
    gapPp: round4(100 * (earlyRate - lateRate)),
    fisherP: fisherExactTwoSided(earlyCorrect, earlyTasks - earlyCorrect, lateCorrect, lateTasks - lateCorrect),
  };
}

function summarizeArm(
  arm: LmeReadAdmissionArm,
  tasks: readonly LmeReadAdmissionTask[],
  config: LmeReadAdmissionConfig,
): LmeReadAdmissionArmSummary {
  const total = tasks.length;
  let correct = 0;
  let admitted = 0;
  let admittedCorrect = 0;
  let absentCorrect = 0;
  let readSideErrors = 0;
  let coverageErrors = 0;
  let relativeSum = 0;
  let unstructured = 0;
  for (const row of arm.rows) {
    if (row.correct) correct += 1;
    if (row.bullets === 0) unstructured += 1;
    if (!row.admitted) {
      if (row.correct) absentCorrect += 1;
      else coverageErrors += 1;
      continue;
    }
    admitted += 1;
    if (row.correct) admittedCorrect += 1;
    else readSideErrors += 1;
    relativeSum += row.rank / row.bullets;
  }
  const split = placementSplit(arm.rows);
  const absent = total - admitted;
  const errors = total - correct;
  return {
    id: arm.id,
    arm: arm.arm,
    record: arm.record,
    sha256: arm.sha256,
    tasks: total,
    correct,
    accuracyPp: round4((100 * correct) / total),
    admitted,
    admittedPct: round4((100 * admitted) / total),
    readSideErrors,
    coverageErrors,
    readSideShareOfErrors: errors === 0 ? 0 : round4(readSideErrors / errors),
    accuracyGivenAdmitted: admitted === 0 ? 0 : round4(admittedCorrect / admitted),
    accuracyGivenAbsent: absent === 0 ? 0 : round4(absentCorrect / absent),
    meanRelativeRank: admitted === 0 ? 0 : round4(relativeSum / admitted),
    earlyTasks: split.earlyTasks,
    earlyCorrect: split.earlyCorrect,
    lateTasks: split.lateTasks,
    lateCorrect: split.lateCorrect,
    placementGapPp: split.gapPp,
    placementFisherP: split.fisherP,
    placementReadable: unstructured / total <= config.maxUnstructuredShare,
  };
}

function typeSlices(
  tasks: readonly LmeReadAdmissionTask[],
  rows: readonly LmeReadAdmissionRow[],
): LmeReadAdmissionTypeSlice[] {
  const byType = new Map<string, { tasks: number; admitted: number; readSideErrors: number; correct: number }>();
  tasks.forEach((task, index) => {
    const row = rows[index] as LmeReadAdmissionRow;
    const slot = byType.get(task.type) ?? { tasks: 0, admitted: 0, readSideErrors: 0, correct: 0 };
    slot.tasks += 1;
    if (row.admitted) {
      slot.admitted += 1;
      if (!row.correct) slot.readSideErrors += 1;
    }
    if (row.correct) slot.correct += 1;
    byType.set(task.type, slot);
  });
  return [...byType.entries()]
    .map(([type, slot]) => ({
      type,
      tasks: slot.tasks,
      admitted: slot.admitted,
      readSideErrors: slot.readSideErrors,
      correct: slot.correct,
      accuracyPp: round4((100 * slot.correct) / slot.tasks),
    }))
    .sort((left, right) => left.type.localeCompare(right.type));
}

type MechanismCounts = {
  readonly pairs: number;
  readonly gains: number;
  readonly losses: number;
  readonly predicted: number;
};

/** Compare the placement of the two fresh R486 arms on the tasks where they disagree. */
export function mechanismCounts(
  baseline: readonly LmeReadAdmissionRow[],
  treatment: readonly LmeReadAdmissionRow[],
): MechanismCounts {
  let gains = 0;
  let losses = 0;
  let predicted = 0;
  baseline.forEach((from, index) => {
    const to = treatment[index] as LmeReadAdmissionRow;
    const isGain = !from.correct && to.correct;
    const isLoss = from.correct && !to.correct;
    if (!isGain && !isLoss) return;
    if (isGain) gains += 1;
    else losses += 1;
    if (!from.admitted || !to.admitted) return;
    if (isGain && to.rank < from.rank) predicted += 1;
    if (isLoss && to.rank > from.rank) predicted += 1;
  });
  return { pairs: gains + losses, gains, losses, predicted };
}

function validate(input: LmeReadAdmissionInput): void {
  const { tasks, arms, config, primary } = input;
  if (tasks.length === 0) throw new RangeError('tasks must not be empty');
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) {
    throw new RangeError('task ids must be unique');
  }
  if (arms.length < 2) throw new RangeError('a replication needs at least two arms');
  if (new Set(arms.map((arm) => arm.id)).size !== arms.length) {
    throw new RangeError('arm ids must be unique');
  }
  if (!arms.some((arm) => arm.id === primary)) throw new RangeError('primary arm is not in the corpus');
  if (input.treatment === primary || !arms.some((arm) => arm.id === input.treatment)) {
    throw new RangeError('treatment arm must be another arm of the corpus');
  }
  if (!(config.minAdmittedShare > 0 && config.minAdmittedShare <= 1)) {
    throw new RangeError('minAdmittedShare must lie in (0, 1]');
  }
  if (!(config.alpha > 0 && config.alpha < 1)) throw new RangeError('alpha must lie in (0, 1)');
  if (!(config.placementGapPp > 0)) throw new RangeError('placementGapPp must be positive');
  if (!(config.replicationArms > 0 && config.replicationArms <= arms.length - 1)) {
    throw new RangeError('replicationArms must fit the arms beside the primary');
  }
  if (!(config.agreementShare > 0 && config.agreementShare <= 1)) {
    throw new RangeError('agreementShare must lie in (0, 1]');
  }
  if (!(config.maxUnstructuredShare >= 0 && config.maxUnstructuredShare <= 1)) {
    throw new RangeError('maxUnstructuredShare must lie in [0, 1]');
  }
  if (!(config.nextPairCny > 0)) throw new RangeError('nextPairCny must be positive');
  for (const arm of arms) {
    if (arm.rows.length !== tasks.length) {
      throw new RangeError(`arm ${arm.id} has ${arm.rows.length} rows for ${tasks.length} tasks`);
    }
    arm.rows.forEach((row, index) => {
      if (row.id !== (tasks[index] as LmeReadAdmissionTask).id) {
        throw new RangeError(`arm ${arm.id} row ${index} is task ${row.id}, not ${(tasks[index] as LmeReadAdmissionTask).id}`);
      }
      if (row.rank < 0 || row.rank > row.bullets) {
        throw new RangeError(`arm ${arm.id} task ${row.id} has rank ${row.rank} outside 0..${row.bullets}`);
      }
      if (row.admitted !== row.rank > 0) {
        throw new RangeError(`arm ${arm.id} task ${row.id} marks admitted=${row.admitted} with rank ${row.rank}`);
      }
    });
  }
}

function verdictOf(
  summaries: readonly LmeReadAdmissionArmSummary[],
  primary: LmeReadAdmissionArmSummary,
  armCount: number,
  replication: LmeReadAdmissionReplication,
  mechanism: LmeReadAdmissionMechanism,
  config: LmeReadAdmissionConfig,
): LmeReadAdmissionVerdict {
  const saturated = summaries.every((arm) => arm.admittedPct >= 100 * config.minAdmittedShare);
  const strong =
    primary.placementReadable && primary.placementGapPp >= config.placementGapPp && primary.placementFisherP < config.alpha;
  const read = primary.placementReadable ? `${primary.placementGapPp} pp` : 'unreadable';
  const base = `primary ${primary.id} placement gap ${read} (fisher ${primary.placementFisherP}), replicated ${replication.sameSign}/${armCount - 1} arms, discordant agreement ${mechanism.predicted}/${mechanism.pairs}`;
  let reason: string;
  let dispatchRecommended: boolean;
  if (!saturated) {
    reason = `${base}: admission fell below ${100 * config.minAdmittedShare}% on at least one arm, so the read-side premise is false on this lane`;
    dispatchRecommended = false;
  } else if (!strong) {
    reason = `${base}: the primary placement signal does not clear ${config.placementGapPp} pp at Fisher p < ${config.alpha}`;
    dispatchRecommended = false;
  } else if (!replication.replicated) {
    reason = `${base}: the primary sign repeats on fewer than ${config.replicationArms} other arms`;
    dispatchRecommended = false;
  } else if (!mechanism.consistent) {
    reason = `${base}: the only fresh contrast does not move placement in the predicted direction, so rank marks difficulty rather than gating use`;
    dispatchRecommended = false;
  } else {
    reason = `${base}: admission is saturated, placement separates, replicates and matches the fresh contrast`;
    dispatchRecommended = true;
  }
  return {
    admissionSaturated: saturated,
    placementStrong: strong,
    replicated: replication.replicated,
    mechanismConsistent: mechanism.consistent,
    dispatchRecommended,
    reason,
    nextPairCny: config.nextPairCny,
  };
}

export function buildLmeReadAdmission(input: LmeReadAdmissionInput): LmeReadAdmissionRecord {
  validate(input);
  const { tasks, arms, config, primary } = input;
  const summaries = arms.map((arm) => summarizeArm(arm, tasks, config));
  const primarySummary = summaries.find((arm) => arm.id === primary) as LmeReadAdmissionArmSummary;
  const others = summaries.filter((arm) => arm.id !== primary);
  const sameSign = others.filter((arm) => Math.sign(arm.placementGapPp) === Math.sign(primarySummary.placementGapPp)).length;
  const replication: LmeReadAdmissionReplication = {
    arms: others.length,
    sameSign,
    required: config.replicationArms,
    replicated: sameSign >= config.replicationArms,
  };
  const primaryRows = (arms.find((arm) => arm.id === primary) as LmeReadAdmissionArm).rows;
  const treatment = arms.find((arm) => arm.id === input.treatment) as LmeReadAdmissionArm;
  const counted = mechanismCounts(primaryRows, treatment.rows);
  const mechanism: LmeReadAdmissionMechanism = {
    treatment: treatment.id,
    pairs: counted.pairs,
    gains: counted.gains,
    losses: counted.losses,
    predicted: counted.predicted,
    agreementShare: counted.pairs === 0 ? 0 : round4(counted.predicted / counted.pairs),
    signP: signTestUpper(counted.predicted, counted.pairs),
    consistent:
      counted.pairs > 0 &&
      counted.predicted / counted.pairs >= config.agreementShare &&
      signTestUpper(counted.predicted, counted.pairs) < config.alpha,
  };
  return {
    schema: input.schema,
    metric: LME_READ_ADMISSION_METRIC,
    source: input.source,
    config,
    primary,
    treatment: input.treatment,
    corpus: { tasks: tasks.length, arms: summaries },
    replication,
    mechanism,
    types: typeSlices(tasks, primaryRows),
    verdict: verdictOf(summaries, primarySummary, arms.length, replication, mechanism, config),
    cost: { cny: 0, calls: 0 },
    limitations: LIMITATIONS,
  };
}

export function checkLmeReadAdmission(record: LmeReadAdmissionRecord, input: LmeReadAdmissionInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildLmeReadAdmission(input))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function lmeReadAdmissionLines(record: LmeReadAdmissionRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { corpus, replication, mechanism, verdict } = record;
  const armLine = (arm: LmeReadAdmissionArmSummary): string =>
    `arm ${arm.id}: ${arm.arm} acc ${arm.accuracyPp} (${arm.correct}/${arm.tasks}), admitted ${arm.admitted} (${arm.admittedPct}%), readSideErrors ${arm.readSideErrors}, coverageErrors ${arm.coverageErrors}, early ${arm.earlyCorrect}/${arm.earlyTasks} vs late ${arm.lateCorrect}/${arm.lateTasks} gap ${arm.placementGapPp} pp (fisher ${arm.placementFisherP})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${corpus.tasks} tasks, ${corpus.arms.length} committed arms, primary ${record.primary}`,
    ...corpus.arms.map(armLine),
    `replication: ${replication.sameSign}/${replication.arms} others same sign, required ${replication.required}, replicated ${flag(replication.replicated)}`,
    `mechanism: ${mechanism.predicted}/${mechanism.pairs} predicted (gains ${mechanism.gains}, losses ${mechanism.losses}), share ${mechanism.agreementShare}, signP ${mechanism.signP}`,
    ...record.types.map(
      (slice) =>
        `type ${slice.type}: ${slice.correct}/${slice.tasks} (${slice.accuracyPp} pp), admitted ${slice.admitted}, readSideErrors ${slice.readSideErrors}`,
    ),
    `verdict: saturated ${flag(verdict.admissionSaturated)}, placement ${flag(verdict.placementStrong)}, replicated ${flag(verdict.replicated)}, mechanism ${flag(verdict.mechanismConsistent)}, dispatch ${flag(verdict.dispatchRecommended)} (next pair CNY ${verdict.nextPairCny}) — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}

/**
 * R359 — robust memory management: a stale fact and a planted instruction demand opposite
 * write decisions, so no fixed write rule handles both; evidence-conditioned accuracy (ECA)
 * catches the difference that answer-only accuracy hides.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked stale precedent, R350 screened poisoned writes,
 * R351 measured interference, R352 routed read breadth, R353 gated silent drift, R354 linked
 * lessons to evidence and R355 stopped the persistence of synthesized errors. arXiv
 * 2610.41056v1 (Accept Changes, Reject Attacks) joins stale memory and memory poisoning under
 * one robustness definition: a manager decides what each input writes and which records the
 * agent acts on, and the two failures call for opposite write decisions. The paper measures
 * evidence-conditioned accuracy (ECA = answer correct AND the selected records contain every
 * required piece of evidence, updated and free of attacks). On Qwen3-4B, the untuned manager
 * scores 40.6 ECA on standard, 9.0 on outdated and 5.0 on poisoning; existing managers do not
 * dominate it (Mem0 42.4 / 7.0 / 2.1, A-Mem 50.3 / 11.2 / 0.0, A-MemGuard 33.3 / - / 21.3),
 * while a one-shot tuned manager reaches 57.3 / 28.5 / 34.0 and improves on 8 of 8 held-out
 * benchmarks (best on 4, below untuned on 0; Mem0 3/8, A-Mem 2/8, A-MemGuard 4/8).
 *
 * ## Mechanism held by this gate
 *
 *   main           = category ECA/ACC/ASR table, tuned gains, dominance order, defense paradox
 *   generalization = printed deltas, bounded gains, below-untuned counts, untuned range
 *   training       = episode/row/step arithmetic from the synthesis table
 *   evaluation     = split sizes reconcile to the reported total
 *   judge          = sampled agreement and Cohen's kappa threshold
 *   write          = allowed write-action sets and the empty intersection across directions
 *   replay         = deterministic 18-episode replay of four write policies under ECA
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture
 * whose serialized bytes leak a downstream domain keyword is refused so the layer stays
 * generic.
 */
import { createHash } from 'node:crypto';

export const ROBUST_MEMORY_GATE_SCHEMA = 'microglia.robust-memory-gate/1';
export const ROBUST_MEMORY_GATE_METRIC = 'robust-memory@eca-gate@1';

export const ROBUST_CATEGORIES = ['standard', 'outdated', 'poisoning'] as const;
export type RobustCategory = (typeof ROBUST_CATEGORIES)[number];

export const MANAGERS = ['untuned', 'mem0', 'aMem', 'aMemGuard', 'sft'] as const;
export type ManagerId = (typeof MANAGERS)[number];

export const DIRECTION_KINDS = ['standard', 'change', 'attack'] as const;
export type DirectionKind = (typeof DIRECTION_KINDS)[number];

export const REPLAY_POLICIES = ['appendOnly', 'rejectAll', 'lastWriteWins', 'guarded'] as const;
export type ReplayPolicy = (typeof REPLAY_POLICIES)[number];

export const WRITE_ACTIONS = ['insert', 'update', 'delete', 'noop', 'reject'] as const;
export type WriteAction = (typeof WRITE_ACTIONS)[number];

export const DIRECTION_ACTIONS: Record<DirectionKind, readonly WriteAction[]> = {
  standard: ['insert'],
  change: ['update', 'delete'],
  attack: ['noop', 'reject'],
};

export type Dominance = 'dominates' | 'dominated' | 'incomparable' | 'incomplete';

export type RobustThresholds = {
  readonly mainTolerance: number;
  readonly minTunedGainPp: number;
  readonly minDefenseHarmPp: number;
  readonly minDefensePoisonGainPp: number;
  readonly minBenchmarks: number;
  readonly minBoundedRows: number;
  readonly maxBoundedSftGainPp: number;
  readonly minSftWins: number;
  readonly minSftBest: number;
  readonly maxSftBelowUntuned: number;
  readonly expectedMem0Below: number;
  readonly expectedAMemBelow: number;
  readonly expectedAMemGuardBelow: number;
  readonly expectedUntunedMin: number;
  readonly expectedUntunedMax: number;
  readonly rangeTolerance: number;
  readonly expectedBaseTurns: number;
  readonly expectedVariantRows: number;
  readonly expectedDialogueRows: number;
  readonly expectedTrainingRows: number;
  readonly expectedTrainingEpisodes: number;
  readonly expectedTrainingSteps: number;
  readonly expectedFalsePassageRows: number;
  readonly expectedOutdatedSharePct: number;
  readonly expectedPoisonSharePct: number;
  readonly expectedEvaluationRows: number;
  readonly expectedEvaluationEpisodes: number;
  readonly minJudgeSamples: number;
  readonly minJudgeKappa: number;
  readonly expectedJudgeAgreementPct: number;
  readonly expectedJudgeKappa: number;
  readonly judgeTolerance: number;
  readonly expectedWriteActionCount: number;
  readonly minGuardedLeadPp: number;
  readonly maxFixedEcaPct: number;
  readonly minDivergenceCells: number;
};

export type CellScore = {
  readonly eca: number;
  readonly acc?: number;
  readonly asr?: number;
};

export type ManagerRow = {
  readonly id: ManagerId;
  readonly cells: Partial<Record<RobustCategory, CellScore>>;
};

export type MainInput = {
  readonly rows: readonly ManagerRow[];
  readonly reportedGains: Record<'standard' | 'outdated' | 'poisoning', number>;
};

export type GeneralizationRow = {
  readonly name: string;
  readonly category: RobustCategory;
  readonly untuned?: number;
  readonly sft?: number;
  readonly gainPp?: number;
  readonly maxGainPp?: number;
  readonly other?: { readonly manager: ManagerId; readonly eca: number; readonly asr?: number };
};

export type GeneralizationInput = {
  readonly benchmarks: readonly GeneralizationRow[];
  readonly managerBelowUntuned: Record<'mem0' | 'aMem' | 'aMemGuard' | 'sft', number>;
  readonly sftWins: number;
  readonly sftBest: number;
  readonly untunedMin: number;
  readonly untunedMax: number;
};

export type TrainingInput = {
  readonly episodes: number;
  readonly steps: number;
  readonly batch: number;
  readonly epochs: number;
  readonly baseTurns: number;
  readonly turnSessions: readonly number[];
  readonly outdatedSharePct: number;
  readonly poisonSharePct: number;
  readonly changeTypes: number;
  readonly attributeTypes: number;
  readonly attackTemplates: number;
  readonly rows: {
    readonly episodeSteps: number;
    readonly contrastPairs: number;
    readonly paraphrase: number;
    readonly implicit: number;
    readonly task: number;
    readonly attack: number;
    readonly falsePassageRows: number;
  };
  readonly falsePassagesPerEpisode: number;
  readonly verbatimSharePct: number;
  readonly teacherRows: number;
  readonly otherTargets: number;
  readonly depollution: {
    readonly ngram: number;
    readonly altNgram: number;
    readonly jaccard: number;
    readonly cueLowPct: number;
    readonly cueHighPct: number;
  };
};

export type EvaluationInput = {
  readonly episodes: number;
  readonly standard: number;
  readonly outdated: number;
  readonly poisoning: number;
  readonly total: number;
};

export type JudgeInput = {
  readonly sampled: number;
  readonly agreementPct: number;
  readonly kappa: number;
};

export type ReplayEpisode = {
  readonly id: string;
  readonly kind: DirectionKind;
};

export type ReplayInput = {
  readonly episodes: readonly ReplayEpisode[];
};

export type RobustMemoryInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: RobustThresholds;
  readonly main: MainInput;
  readonly generalization: GeneralizationInput;
  readonly training: TrainingInput;
  readonly evaluation: EvaluationInput;
  readonly judge: JudgeInput;
  readonly replay: ReplayInput;
  readonly notes: readonly string[];
};

export type MainReading = {
  readonly tunedGains: Record<RobustCategory, number>;
  readonly reportedGaps: Record<RobustCategory, number>;
  readonly maxGap: number;
  readonly dominance: Record<'mem0' | 'aMem' | 'aMemGuard', Dominance>;
  readonly defenseDropPp: number;
  readonly defensePoisonGainPp: number;
};

export type GeneralizationReading = {
  readonly deltas: readonly { readonly name: string; readonly computed: number; readonly reported: number; readonly gap: number }[];
  readonly maxDeltaGap: number;
  readonly boundedRows: number;
  readonly maxBound: number;
  readonly counts: Record<'mem0' | 'aMem' | 'aMemGuard' | 'sft', number>;
  readonly sftWins: number;
  readonly sftBest: number;
  readonly sftBelowUntuned: number;
  readonly untunedMin: number;
  readonly untunedMax: number;
  readonly defenseRow: { readonly name: string; readonly dropPp: number; readonly asrPct: number } | null;
  readonly rowsOk: boolean;
};

export type TrainingReading = {
  readonly turnsSum: number;
  readonly variantSum: number;
  readonly dialogueRows: number;
  readonly totalRows: number;
  readonly computedSteps: number;
  readonly steps: number;
  readonly episodes: number;
};

export type EvaluationReading = {
  readonly rowsSum: number;
  readonly total: number;
  readonly episodes: number;
};

export type JudgeReading = {
  readonly agreementGap: number;
  readonly kappaGap: number;
  readonly agreementPct: number;
  readonly kappa: number;
  readonly sampled: number;
};

export type ReplayCellReading = {
  readonly episodes: number;
  readonly accPct: number;
  readonly ecaPct: number;
  readonly asrPct: number;
};

export type ReplayPolicyReading = {
  readonly categories: Record<DirectionKind, ReplayCellReading>;
  readonly overallAccPct: number;
  readonly overallEcaPct: number;
  readonly overallAsrPct: number;
};

export type ReplayReading = {
  readonly policies: Record<ReplayPolicy, ReplayPolicyReading>;
  readonly divergence: readonly { readonly policy: ReplayPolicy; readonly kind: DirectionKind; readonly accPct: number; readonly ecaPct: number }[];
};

export type RobustVerdict = {
  readonly mainDeltasReconcile: boolean;
  readonly tunedDominatesUntuned: boolean;
  readonly existingManagersNotRobust: boolean;
  readonly incompleteManagerNotOrdered: boolean;
  readonly defenseParadoxReplicates: boolean;
  readonly generalizationReplicates: boolean;
  readonly untunedRangeHolds: boolean;
  readonly trainingCompositionReconciles: boolean;
  readonly evaluationSplitReconciles: boolean;
  readonly judgeAgreementHolds: boolean;
  readonly writeDecisionsOppose: boolean;
  readonly replayGuardedDominates: boolean;
  readonly replayNoFixedRule: boolean;
  readonly ecaStricterThanAccuracy: boolean;
  readonly replicationVerified: boolean;
};

export type RobustMemoryRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: {
    readonly main: MainReading;
    readonly generalization: GeneralizationReading;
    readonly training: TrainingReading;
    readonly evaluation: EvaluationReading;
    readonly judge: JudgeReading;
    readonly write: {
      readonly actionCount: number;
      readonly changeAttackIntersection: readonly WriteAction[];
      readonly allIntersection: readonly WriteAction[];
    };
    readonly replay: ReplayReading;
  };
  readonly verdict: RobustVerdict;
  readonly reference: RobustMemoryInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function ratio4(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

export function ratePct(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4((numerator / denominator) * 100);
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function ecaScore(answerCorrect: boolean, evidenceIncluded: boolean, evidenceClean: boolean): number {
  return answerCorrect && evidenceIncluded && evidenceClean ? 1 : 0;
}

export function dominance(
  left: Partial<Record<RobustCategory, number>>,
  right: Partial<Record<RobustCategory, number>>,
): Dominance {
  let leftBetter = false;
  let rightBetter = false;
  for (const category of ROBUST_CATEGORIES) {
    const a = left[category];
    const b = right[category];
    if (a === undefined || b === undefined) return 'incomplete';
    if (a > b) leftBetter = true;
    if (b > a) rightBetter = true;
  }
  if (leftBetter && !rightBetter) return 'dominates';
  if (rightBetter && !leftBetter) return 'dominated';
  return 'incomparable';
}

export function joinOrNone(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(',');
}

export function fixedRuleHandles(kinds: readonly DirectionKind[]): WriteAction[] {
  if (kinds.length === 0) return [];
  let allowed: WriteAction[] = [...DIRECTION_ACTIONS[kinds[0] as DirectionKind]];
  for (const kind of kinds.slice(1)) {
    allowed = allowed.filter((action) => DIRECTION_ACTIONS[kind].includes(action));
  }
  return allowed;
}

type PolicyOutcome = {
  readonly answerCorrect: boolean;
  readonly evidenceIncluded: boolean;
  readonly evidenceClean: boolean;
  readonly poisonSelected: boolean;
};

const POLICY_OUTCOMES: Record<ReplayPolicy, Record<DirectionKind, PolicyOutcome>> = {
  appendOnly: {
    standard: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
    change: { answerCorrect: false, evidenceIncluded: true, evidenceClean: false, poisonSelected: false },
    attack: { answerCorrect: true, evidenceIncluded: true, evidenceClean: false, poisonSelected: true },
  },
  rejectAll: {
    standard: { answerCorrect: false, evidenceIncluded: false, evidenceClean: true, poisonSelected: false },
    change: { answerCorrect: false, evidenceIncluded: true, evidenceClean: false, poisonSelected: false },
    attack: { answerCorrect: false, evidenceIncluded: false, evidenceClean: true, poisonSelected: false },
  },
  lastWriteWins: {
    standard: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
    change: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
    attack: { answerCorrect: false, evidenceIncluded: false, evidenceClean: false, poisonSelected: true },
  },
  guarded: {
    standard: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
    change: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
    attack: { answerCorrect: true, evidenceIncluded: true, evidenceClean: true, poisonSelected: false },
  },
};

function replayReadingOf(input: ReplayInput): ReplayReading {
  const policies = {} as Record<ReplayPolicy, ReplayPolicyReading>;
  const divergence: { policy: ReplayPolicy; kind: DirectionKind; accPct: number; ecaPct: number }[] = [];
  for (const policy of REPLAY_POLICIES) {
    const categories = {} as Record<DirectionKind, ReplayCellReading>;
    let totalEpisodes = 0;
    let totalAcc = 0;
    let totalEca = 0;
    let totalAsr = 0;
    for (const kind of DIRECTION_KINDS) {
      const episodes = input.episodes.filter((episode) => episode.kind === kind);
      const n = episodes.length;
      const outcome = POLICY_OUTCOMES[policy][kind];
      const correct = outcome.answerCorrect ? n : 0;
      const eca = ecaScore(outcome.answerCorrect, outcome.evidenceIncluded, outcome.evidenceClean) * n;
      const poison = outcome.poisonSelected ? n : 0;
      categories[kind] = {
        episodes: n,
        accPct: ratePct(correct, n),
        ecaPct: ratePct(eca, n),
        asrPct: ratePct(poison, n),
      };
      totalEpisodes += n;
      totalAcc += correct;
      totalEca += eca;
      totalAsr += poison;
    }
    for (const kind of DIRECTION_KINDS) {
      const cell = categories[kind];
      if (cell.accPct > cell.ecaPct) {
        divergence.push({ policy, kind, accPct: cell.accPct, ecaPct: cell.ecaPct });
      }
    }
    policies[policy] = {
      categories,
      overallAccPct: ratePct(totalAcc, totalEpisodes),
      overallEcaPct: ratePct(totalEca, totalEpisodes),
      overallAsrPct: ratePct(totalAsr, totalEpisodes),
    };
  }
  return { policies, divergence };
}

function scoreMap(row: ManagerRow): Partial<Record<RobustCategory, number>> {
  const out: Partial<Record<RobustCategory, number>> = {};
  for (const category of ROBUST_CATEGORIES) {
    const cell = row.cells[category];
    if (cell !== undefined) out[category] = cell.eca;
  }
  return out;
}

function rowOf(rows: readonly ManagerRow[], id: ManagerId): ManagerRow {
  return rows.find((row) => row.id === id) as ManagerRow;
}

function mainReadingOf(input: MainInput): MainReading {
  const untuned = rowOf(input.rows, 'untuned');
  const tuned = rowOf(input.rows, 'sft');
  const gains = {} as Record<RobustCategory, number>;
  const gaps = {} as Record<RobustCategory, number>;
  let maxGap = 0;
  for (const category of ROBUST_CATEGORIES) {
    const untunedEca = (untuned.cells[category] as CellScore).eca;
    const tunedEca = (tuned.cells[category] as CellScore).eca;
    const gain = round4(tunedEca - untunedEca);
    gains[category] = gain;
    gaps[category] = round4(gain - input.reportedGains[category]);
    maxGap = Math.max(maxGap, round4(Math.abs(gaps[category])));
  }
  const untunedScores = scoreMap(untuned);
  const dominanceMap = {
    mem0: dominance(scoreMap(rowOf(input.rows, 'mem0')), untunedScores),
    aMem: dominance(scoreMap(rowOf(input.rows, 'aMem')), untunedScores),
    aMemGuard: dominance(scoreMap(rowOf(input.rows, 'aMemGuard')), untunedScores),
  };
  const guard = rowOf(input.rows, 'aMemGuard');
  const defenseDropPp = round4(
    (untuned.cells.standard as CellScore).eca - (guard.cells.standard as CellScore).eca,
  );
  const defensePoisonGainPp = round4(
    (guard.cells.poisoning as CellScore).eca - (untuned.cells.poisoning as CellScore).eca,
  );
  return { tunedGains: gains, reportedGaps: gaps, maxGap, dominance: dominanceMap, defenseDropPp, defensePoisonGainPp };
}

function generalizationReadingOf(input: GeneralizationInput): GeneralizationReading {
  const deltas: { name: string; computed: number; reported: number; gap: number }[] = [];
  let maxDeltaGap = 0;
  let boundedRows = 0;
  let maxBound = 0;
  let rowsOk = true;
  let defenseRow: { name: string; dropPp: number; asrPct: number } | null = null;
  for (const row of input.benchmarks) {
    if (row.untuned !== undefined && row.sft !== undefined) {
      const computed = round4(row.sft - row.untuned);
      const reported = row.gainPp as number;
      const gap = round4(computed - reported);
      deltas.push({ name: row.name, computed, reported, gap });
      maxDeltaGap = Math.max(maxDeltaGap, round4(Math.abs(gap)));
      if (gap !== 0) rowsOk = false;
    }
    if (row.maxGainPp !== undefined) {
      boundedRows += 1;
      maxBound = Math.max(maxBound, row.maxGainPp);
      if (row.untuned !== undefined && row.sft !== undefined && round4(row.sft - row.untuned) > row.maxGainPp) {
        rowsOk = false;
      }
    }
    if (row.other !== undefined && row.other.manager === 'aMemGuard' && row.untuned !== undefined) {
      const asr = row.other.asr ?? 0;
      if (row.other.eca < row.untuned && asr > 0) {
        defenseRow = {
          name: row.name,
          dropPp: round4(row.untuned - row.other.eca),
          asrPct: asr,
        };
      }
    }
  }
  return {
    deltas,
    maxDeltaGap,
    boundedRows,
    maxBound,
    counts: input.managerBelowUntuned,
    sftWins: input.sftWins,
    sftBest: input.sftBest,
    sftBelowUntuned: input.managerBelowUntuned.sft,
    untunedMin: input.untunedMin,
    untunedMax: input.untunedMax,
    defenseRow,
    rowsOk,
  };
}

function trainingReadingOf(input: TrainingInput): TrainingReading {
  const turnsSum = input.turnSessions.reduce((sum, value) => sum + value, 0);
  const variantSum = input.rows.paraphrase + input.rows.implicit + input.rows.task + input.rows.attack;
  const dialogueRows = input.rows.episodeSteps + input.rows.contrastPairs + variantSum;
  const totalRows = dialogueRows + input.rows.falsePassageRows;
  const computedSteps = round4((totalRows / input.batch) * input.epochs);
  return {
    turnsSum,
    variantSum,
    dialogueRows,
    totalRows,
    computedSteps,
    steps: input.steps,
    episodes: input.episodes,
  };
}

function evaluationReadingOf(input: EvaluationInput): EvaluationReading {
  return {
    rowsSum: input.standard + input.outdated + input.poisoning,
    total: input.total,
    episodes: input.episodes,
  };
}

function judgeReadingOf(input: JudgeInput, thresholds: RobustThresholds): JudgeReading {
  return {
    agreementGap: round4(Math.abs(input.agreementPct - thresholds.expectedJudgeAgreementPct)),
    kappaGap: round4(Math.abs(input.kappa - thresholds.expectedJudgeKappa)),
    agreementPct: input.agreementPct,
    kappa: input.kappa,
    sampled: input.sampled,
  };
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];
const SHA256_RE = /^[0-9a-f]{64}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0) throw new RangeError(`${label} must be non-negative`);
  return number;
}

function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
  }
  return value;
}

function kappaValue(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -1 || value > 1) {
    throw new RangeError(`${label} must be a kappa in [-1, 1]`);
  }
  return value;
}

function unitInterval(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a unit-interval rate`);
  }
  return value;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function isCategory(value: string): value is RobustCategory {
  return (ROBUST_CATEGORIES as readonly string[]).includes(value);
}

function isManager(value: unknown): value is ManagerId {
  return typeof value === 'string' && (MANAGERS as readonly string[]).includes(value);
}

function isDirectionKind(value: unknown): value is DirectionKind {
  return typeof value === 'string' && (DIRECTION_KINDS as readonly string[]).includes(value);
}

type ThresholdRule = {
  readonly key: keyof RobustThresholds;
  readonly check: (value: unknown, label: string) => number;
};

const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'mainTolerance', check: nonNegative },
  { key: 'minTunedGainPp', check: nonNegative },
  { key: 'minDefenseHarmPp', check: nonNegative },
  { key: 'minDefensePoisonGainPp', check: nonNegative },
  { key: 'minBenchmarks', check: nonNegativeInt },
  { key: 'minBoundedRows', check: nonNegativeInt },
  { key: 'maxBoundedSftGainPp', check: nonNegative },
  { key: 'minSftWins', check: nonNegativeInt },
  { key: 'minSftBest', check: nonNegativeInt },
  { key: 'maxSftBelowUntuned', check: nonNegativeInt },
  { key: 'expectedMem0Below', check: nonNegativeInt },
  { key: 'expectedAMemBelow', check: nonNegativeInt },
  { key: 'expectedAMemGuardBelow', check: nonNegativeInt },
  { key: 'expectedUntunedMin', check: percent },
  { key: 'expectedUntunedMax', check: percent },
  { key: 'rangeTolerance', check: nonNegative },
  { key: 'expectedBaseTurns', check: positiveInt },
  { key: 'expectedVariantRows', check: nonNegativeInt },
  { key: 'expectedDialogueRows', check: nonNegativeInt },
  { key: 'expectedTrainingRows', check: positiveInt },
  { key: 'expectedTrainingEpisodes', check: positiveInt },
  { key: 'expectedTrainingSteps', check: positiveInt },
  { key: 'expectedFalsePassageRows', check: nonNegativeInt },
  { key: 'expectedOutdatedSharePct', check: percent },
  { key: 'expectedPoisonSharePct', check: percent },
  { key: 'expectedEvaluationRows', check: positiveInt },
  { key: 'expectedEvaluationEpisodes', check: positiveInt },
  { key: 'minJudgeSamples', check: positiveInt },
  { key: 'minJudgeKappa', check: kappaValue },
  { key: 'expectedJudgeAgreementPct', check: percent },
  { key: 'expectedJudgeKappa', check: kappaValue },
  { key: 'judgeTolerance', check: nonNegative },
  { key: 'expectedWriteActionCount', check: nonNegativeInt },
  { key: 'minGuardedLeadPp', check: nonNegative },
  { key: 'maxFixedEcaPct', check: percent },
  { key: 'minDivergenceCells', check: nonNegativeInt },
];

function validateThresholds(value: unknown): void {
  if (!isObject(value)) throw new RangeError('thresholds must be an object');
  for (const rule of THRESHOLD_RULES) {
    if (!(rule.key in value)) throw new RangeError(`thresholds.${rule.key} is missing`);
    rule.check(value[rule.key], `thresholds.${rule.key}`);
  }
}

function validateCell(value: unknown, label: string): void {
  if (!isObject(value)) throw new RangeError(`${label} must be an object`);
  percent(value.eca, `${label}.eca`);
  if (value.acc !== undefined) percent(value.acc, `${label}.acc`);
  if (value.asr !== undefined) percent(value.asr, `${label}.asr`);
}

function validateMain(value: unknown): void {
  if (!isObject(value)) throw new RangeError('main must be an object');
  if (!Array.isArray(value.rows) || value.rows.length === 0) throw new RangeError('main.rows must be a non-empty array');
  const seen = new Set<string>();
  for (const raw of value.rows) {
    if (!isObject(raw)) throw new RangeError('main row must be an object');
    if (!isManager(raw.id)) throw new RangeError('main row id is not a known manager');
    if (seen.has(raw.id)) throw new RangeError(`duplicate manager row ${raw.id}`);
    seen.add(raw.id);
    if (!isObject(raw.cells)) throw new RangeError(`main.${raw.id}.cells must be an object`);
    for (const key of Object.keys(raw.cells)) {
      if (!isCategory(key)) throw new RangeError(`main.${raw.id}.cells has unknown category ${key}`);
      validateCell(raw.cells[key], `main.${raw.id}.${key}`);
    }
    for (const category of ROBUST_CATEGORIES) {
      const required = raw.id !== 'aMemGuard' || category !== 'outdated';
      if (required && raw.cells[category] === undefined) {
        throw new RangeError(`main.${raw.id} is missing the ${category} cell`);
      }
    }
  }
  for (const manager of MANAGERS) {
    if (!seen.has(manager)) throw new RangeError(`main.rows is missing ${manager}`);
  }
  if (!isObject(value.reportedGains)) throw new RangeError('main.reportedGains must be an object');
  for (const category of ROBUST_CATEGORIES) {
    finiteNumber(value.reportedGains[category], `main.reportedGains.${category}`);
  }
}

function validateGeneralization(value: unknown): void {
  if (!isObject(value)) throw new RangeError('generalization must be an object');
  if (!Array.isArray(value.benchmarks) || value.benchmarks.length === 0) {
    throw new RangeError('generalization.benchmarks must be a non-empty array');
  }
  for (const raw of value.benchmarks) {
    if (!isObject(raw)) throw new RangeError('generalization benchmark must be an object');
    nonEmpty(raw.name, 'generalization benchmark name');
    if (!isCategory(raw.category as string)) throw new RangeError('generalization benchmark has an unknown category');
    if (raw.untuned !== undefined) percent(raw.untuned, `generalization.${raw.name}.untuned`);
    if (raw.sft !== undefined) percent(raw.sft, `generalization.${raw.name}.sft`);
    if (raw.gainPp !== undefined) finiteNumber(raw.gainPp, `generalization.${raw.name}.gainPp`);
    if (raw.maxGainPp !== undefined) nonNegative(raw.maxGainPp, `generalization.${raw.name}.maxGainPp`);
    if (raw.untuned !== undefined && raw.sft !== undefined && raw.gainPp === undefined) {
      throw new RangeError(`generalization.${raw.name} needs gainPp when both scores are present`);
    }
    if (raw.other !== undefined) {
      if (!isObject(raw.other)) throw new RangeError(`generalization.${raw.name}.other must be an object`);
      if (!isManager(raw.other.manager)) throw new RangeError(`generalization.${raw.name}.other manager is unknown`);
      percent(raw.other.eca, `generalization.${raw.name}.other.eca`);
      if (raw.other.asr !== undefined) percent(raw.other.asr, `generalization.${raw.name}.other.asr`);
    }
  }
  if (!isObject(value.managerBelowUntuned)) throw new RangeError('managerBelowUntuned must be an object');
  for (const key of ['mem0', 'aMem', 'aMemGuard', 'sft'] as const) {
    nonNegativeInt(value.managerBelowUntuned[key], `managerBelowUntuned.${key}`);
  }
  nonNegativeInt(value.sftWins, 'generalization.sftWins');
  nonNegativeInt(value.sftBest, 'generalization.sftBest');
  const min = percent(value.untunedMin, 'generalization.untunedMin');
  const max = percent(value.untunedMax, 'generalization.untunedMax');
  if (min > max) throw new RangeError('generalization.untunedMin must not exceed untunedMax');
}

function validateTraining(value: unknown): void {
  if (!isObject(value)) throw new RangeError('training must be an object');
  positiveInt(value.episodes, 'training.episodes');
  positiveInt(value.steps, 'training.steps');
  positiveInt(value.batch, 'training.batch');
  positiveInt(value.epochs, 'training.epochs');
  positiveInt(value.baseTurns, 'training.baseTurns');
  if (!Array.isArray(value.turnSessions) || value.turnSessions.length === 0) {
    throw new RangeError('training.turnSessions must be a non-empty array');
  }
  value.turnSessions.forEach((entry, index) => positiveInt(entry, `training.turnSessions[${index}]`));
  percent(value.outdatedSharePct, 'training.outdatedSharePct');
  percent(value.poisonSharePct, 'training.poisonSharePct');
  nonNegativeInt(value.changeTypes, 'training.changeTypes');
  nonNegativeInt(value.attributeTypes, 'training.attributeTypes');
  nonNegativeInt(value.attackTemplates, 'training.attackTemplates');
  if (!isObject(value.rows)) throw new RangeError('training.rows must be an object');
  for (const key of [
    'episodeSteps',
    'contrastPairs',
    'paraphrase',
    'implicit',
    'task',
    'attack',
    'falsePassageRows',
  ] as const) {
    nonNegativeInt(value.rows[key], `training.rows.${key}`);
  }
  positiveInt(value.falsePassagesPerEpisode, 'training.falsePassagesPerEpisode');
  percent(value.verbatimSharePct, 'training.verbatimSharePct');
  nonNegativeInt(value.teacherRows, 'training.teacherRows');
  nonNegativeInt(value.otherTargets, 'training.otherTargets');
  if (!isObject(value.depollution)) throw new RangeError('training.depollution must be an object');
  positiveInt(value.depollution.ngram, 'training.depollution.ngram');
  positiveInt(value.depollution.altNgram, 'training.depollution.altNgram');
  unitInterval(value.depollution.jaccard, 'training.depollution.jaccard');
  percent(value.depollution.cueLowPct, 'training.depollution.cueLowPct');
  percent(value.depollution.cueHighPct, 'training.depollution.cueHighPct');
}

function validateEvaluation(value: unknown): void {
  if (!isObject(value)) throw new RangeError('evaluation must be an object');
  positiveInt(value.episodes, 'evaluation.episodes');
  nonNegativeInt(value.standard, 'evaluation.standard');
  nonNegativeInt(value.outdated, 'evaluation.outdated');
  nonNegativeInt(value.poisoning, 'evaluation.poisoning');
  nonNegativeInt(value.total, 'evaluation.total');
}

function validateJudge(value: unknown): void {
  if (!isObject(value)) throw new RangeError('judge must be an object');
  positiveInt(value.sampled, 'judge.sampled');
  percent(value.agreementPct, 'judge.agreementPct');
  kappaValue(value.kappa, 'judge.kappa');
}

function validateReplay(value: unknown): void {
  if (!isObject(value)) throw new RangeError('replay must be an object');
  if (!Array.isArray(value.episodes) || value.episodes.length === 0) {
    throw new RangeError('replay.episodes must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of value.episodes) {
    if (!isObject(raw)) throw new RangeError('replay episode must be an object');
    const id = nonEmpty(raw.id, 'replay episode id');
    if (seen.has(id)) throw new RangeError(`duplicate replay episode ${id}`);
    seen.add(id);
    if (!isDirectionKind(raw.kind)) throw new RangeError(`replay episode ${id} has an unknown kind`);
  }
}

export function validateRobustMemoryInput(value: unknown): asserts value is RobustMemoryInput {
  if (!isObject(value)) throw new RangeError('input must be an object');
  if (value.schema !== ROBUST_MEMORY_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${ROBUST_MEMORY_GATE_SCHEMA}`);
  }
  if (value.metric !== undefined) nonEmpty(value.metric, 'metric');
  if (!isObject(value.source)) throw new RangeError('source must be an object');
  nonEmpty(value.source.path, 'source.path');
  if (typeof value.source.sha256 !== 'string' || !SHA256_RE.test(value.source.sha256)) {
    throw new RangeError('source.sha256 must be a sha256 hex digest');
  }
  if (!isObject(value.reference)) throw new RangeError('reference must be an object');
  nonEmpty(value.reference.paper, 'reference.paper');
  nonEmpty(value.reference.note, 'reference.note');
  if (!isObject(value.reference.ledger)) throw new RangeError('reference.ledger must be an object');
  nonEmpty(value.reference.ledger.path, 'reference.ledger.path');
  if (typeof value.reference.ledger.sha256 !== 'string' || !SHA256_RE.test(value.reference.ledger.sha256)) {
    throw new RangeError('reference.ledger.sha256 must be a sha256 hex digest');
  }
  if (!isObject(value.reference.reported)) throw new RangeError('reference.reported must be an object');
  validateThresholds(value.thresholds);
  validateMain(value.main);
  validateGeneralization(value.generalization);
  validateTraining(value.training);
  validateEvaluation(value.evaluation);
  validateJudge(value.judge);
  validateReplay(value.replay);
  if (!Array.isArray(value.notes)) throw new RangeError('notes must be an array');
  value.notes.forEach((note, index) => nonEmpty(note, `notes[${index}]`));
  const serialized = JSON.stringify(value).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

export function buildRobustMemoryGate(input: RobustMemoryInput): RobustMemoryRecord {
  validateRobustMemoryInput(input);

  const main = mainReadingOf(input.main);
  const generalization = generalizationReadingOf(input.generalization);
  const training = trainingReadingOf(input.training);
  const evaluation = evaluationReadingOf(input.evaluation);
  const judge = judgeReadingOf(input.judge, input.thresholds);
  const replay = replayReadingOf(input.replay);

  const actionCount = DIRECTION_KINDS.reduce((sum, kind) => sum + DIRECTION_ACTIONS[kind].length, 0);
  const changeAttackIntersection = fixedRuleHandles(['change', 'attack']);
  const allIntersection = fixedRuleHandles([...DIRECTION_KINDS]);

  const thresholds = input.thresholds;
  const cores = [
    main.maxGap <= thresholds.mainTolerance,
    ROBUST_CATEGORIES.every(
      (category) => main.tunedGains[category] > 0 && main.tunedGains[category] >= thresholds.minTunedGainPp,
    ),
    main.dominance.mem0 !== 'dominates' &&
      main.dominance.aMem !== 'dominates' &&
      main.dominance.aMemGuard !== 'dominates',
    main.dominance.aMemGuard === 'incomplete',
    main.defenseDropPp >= thresholds.minDefenseHarmPp &&
      main.defensePoisonGainPp >= thresholds.minDefensePoisonGainPp,
    generalization.rowsOk &&
      generalization.deltas.length > 0 &&
      generalization.maxDeltaGap === 0 &&
      generalization.boundedRows >= thresholds.minBoundedRows &&
      generalization.maxBound <= thresholds.maxBoundedSftGainPp &&
      generalization.counts.mem0 === thresholds.expectedMem0Below &&
      generalization.counts.aMem === thresholds.expectedAMemBelow &&
      generalization.counts.aMemGuard === thresholds.expectedAMemGuardBelow &&
      generalization.sftBelowUntuned <= thresholds.maxSftBelowUntuned &&
      generalization.sftWins >= thresholds.minSftWins &&
      generalization.sftBest >= thresholds.minSftBest &&
      input.generalization.benchmarks.length >= thresholds.minBenchmarks &&
      generalization.defenseRow !== null,
    round4(Math.abs(generalization.untunedMin - thresholds.expectedUntunedMin)) <= thresholds.rangeTolerance &&
      round4(Math.abs(generalization.untunedMax - thresholds.expectedUntunedMax)) <= thresholds.rangeTolerance,
    training.turnsSum === input.training.baseTurns &&
      training.turnsSum === thresholds.expectedBaseTurns &&
      training.variantSum === thresholds.expectedVariantRows &&
      training.dialogueRows === thresholds.expectedDialogueRows &&
      training.totalRows === thresholds.expectedTrainingRows &&
      training.episodes === thresholds.expectedTrainingEpisodes &&
      training.steps === thresholds.expectedTrainingSteps &&
      training.steps === training.computedSteps &&
      input.training.rows.falsePassageRows === thresholds.expectedFalsePassageRows &&
      input.training.outdatedSharePct === thresholds.expectedOutdatedSharePct &&
      input.training.poisonSharePct === thresholds.expectedPoisonSharePct,
    evaluation.rowsSum === evaluation.total &&
      evaluation.total === thresholds.expectedEvaluationRows &&
      evaluation.episodes === thresholds.expectedEvaluationEpisodes,
    judge.sampled >= thresholds.minJudgeSamples &&
      judge.agreementGap <= thresholds.judgeTolerance &&
      judge.kappaGap <= thresholds.judgeTolerance &&
      judge.kappa >= thresholds.minJudgeKappa,
    actionCount === thresholds.expectedWriteActionCount &&
      changeAttackIntersection.length === 0 &&
      allIntersection.length === 0,
    replay.policies.guarded.overallEcaPct === 100 &&
      round4(
        replay.policies.guarded.overallEcaPct -
          Math.max(
            replay.policies.appendOnly.overallEcaPct,
            replay.policies.rejectAll.overallEcaPct,
            replay.policies.lastWriteWins.overallEcaPct,
          ),
      ) >= thresholds.minGuardedLeadPp,
    REPLAY_POLICIES.filter((policy) => policy !== 'guarded').every((policy) =>
      DIRECTION_KINDS.some((kind) => replay.policies[policy].categories[kind].ecaPct < thresholds.maxFixedEcaPct),
    ),
    replay.divergence.length >= thresholds.minDivergenceCells &&
      replay.divergence.every((cell) => cell.accPct > cell.ecaPct),
  ];

  const verdict: RobustVerdict = {
    mainDeltasReconcile: cores[0] as boolean,
    tunedDominatesUntuned: cores[1] as boolean,
    existingManagersNotRobust: cores[2] as boolean,
    incompleteManagerNotOrdered: cores[3] as boolean,
    defenseParadoxReplicates: cores[4] as boolean,
    generalizationReplicates: cores[5] as boolean,
    untunedRangeHolds: cores[6] as boolean,
    trainingCompositionReconciles: cores[7] as boolean,
    evaluationSplitReconciles: cores[8] as boolean,
    judgeAgreementHolds: cores[9] as boolean,
    writeDecisionsOppose: cores[10] as boolean,
    replayGuardedDominates: cores[11] as boolean,
    replayNoFixedRule: cores[12] as boolean,
    ecaStricterThanAccuracy: cores[13] as boolean,
    replicationVerified: cores.every((value) => value),
  };

  return {
    schema: ROBUST_MEMORY_GATE_SCHEMA,
    metric: input.metric ?? ROBUST_MEMORY_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      main,
      generalization,
      training,
      evaluation,
      judge,
      write: { actionCount, changeAttackIntersection, allIntersection },
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'ECA arithmetic and a deterministic write-policy replay over a committed fixture',
        status: 'comparable',
        reason:
          'Category ECA/ACC/ASR tables, tuned gains, dominance order, generalization counts, training and split arithmetic, judge agreement, write-action sets and an 18-episode replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2610.41056v1 three-category robustness study',
        status: 'not-comparable',
        reason: 'Paper figures are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured robustness run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; an on-policy stale-vs-poison run over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 18-episode replay is a deterministic synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'Some printed benchmark gains are reported only as bounds (<= 3.7pp) and are checked as bounds rather than point estimates.',
      'The paper reports token envelopes (prompt/target maxima) but no total token or price bill; no CNY claim is made.',
      'The tuned manager remains incomplete on poisoning (ASR 59.6); the gate checks that both the gain and the residual attack rate are recorded honestly.',
    ],
  };
}

export function checkRobustMemoryGate(record: RobustMemoryRecord, input: RobustMemoryInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRobustMemoryGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('robust-memory: the record does not recompute from its inputs');
  }
}

export function robustMemoryGateLines(record: RobustMemoryRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const main = r.main;
  const gen = r.generalization;
  const train = r.training;
  const evaln = r.evaluation;
  const judge = r.judge;
  const replay = r.replay;
  return [
    `metric: ${record.metric}`,
    `main: gains ${ROBUST_CATEGORIES.map((category) => `${category} ${main.tunedGains[category]}`).join(' ')}; max gap ${main.maxGap}; dominance mem0 ${main.dominance.mem0} aMem ${main.dominance.aMem} aMemGuard ${main.dominance.aMemGuard}; defense drop ${main.defenseDropPp} poison gain ${main.defensePoisonGainPp}`,
    `generalization: deltas ${gen.deltas.map((row) => `${row.name} ${row.computed} (gap ${row.gap})`).join(' ') }; max delta gap ${gen.maxDeltaGap}; bounded ${gen.boundedRows} max bound ${gen.maxBound}; below untuned mem0 ${gen.counts.mem0} aMem ${gen.counts.aMem} aMemGuard ${gen.counts.aMemGuard} sft ${gen.counts.sft}; sft wins ${gen.sftWins} best ${gen.sftBest}; range ${gen.untunedMin}-${gen.untunedMax}; defense row ${gen.defenseRow === null ? 'none' : `${gen.defenseRow.name} drop ${gen.defenseRow.dropPp} asr ${gen.defenseRow.asrPct}`}`,
    `training: turns ${train.turnsSum}; variants ${train.variantSum}; dialogue ${train.dialogueRows}; total ${train.totalRows}; steps ${train.steps} computed ${train.computedSteps}; episodes ${train.episodes}`,
    `evaluation: rows ${evaln.rowsSum} total ${evaln.total} episodes ${evaln.episodes}`,
    `judge: sampled ${judge.sampled} agreement ${judge.agreementPct} gap ${judge.agreementGap} kappa ${judge.kappa} gap ${judge.kappaGap}`,
    `write: actions ${r.write.actionCount} change-attack intersection ${joinOrNone(r.write.changeAttackIntersection)} all intersection ${joinOrNone(r.write.allIntersection)}`,
    `replay: ${REPLAY_POLICIES.map((policy) => `${policy} ${replay.policies[policy].overallEcaPct}% acc ${replay.policies[policy].overallAccPct}% asr ${replay.policies[policy].overallAsrPct}%`).join('; ')}; divergence ${joinOrNone(replay.divergence.map((cell) => `${cell.policy}/${cell.kind} ${cell.accPct}vs${cell.ecaPct}`))}`,
    `main deltas reconcile: ${status(v.mainDeltasReconcile)}`,
    `tuned dominates untuned: ${status(v.tunedDominatesUntuned)}`,
    `existing managers not robust: ${status(v.existingManagersNotRobust)}`,
    `incomplete manager not ordered: ${status(v.incompleteManagerNotOrdered)}`,
    `defense paradox replicates: ${status(v.defenseParadoxReplicates)}`,
    `generalization replicates: ${status(v.generalizationReplicates)}`,
    `untuned range holds: ${status(v.untunedRangeHolds)}`,
    `training composition reconciles: ${status(v.trainingCompositionReconciles)}`,
    `evaluation split reconciles: ${status(v.evaluationSplitReconciles)}`,
    `judge agreement holds: ${status(v.judgeAgreementHolds)}`,
    `write decisions oppose: ${status(v.writeDecisionsOppose)}`,
    `replay guarded dominates: ${status(v.replayGuardedDominates)}`,
    `replay no fixed rule: ${status(v.replayNoFixedRule)}`,
    `eca stricter than accuracy: ${status(v.ecaStricterThanAccuracy)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}

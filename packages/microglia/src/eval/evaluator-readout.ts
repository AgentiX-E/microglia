/**
 * R358 — the EvaluatorOpt P4 offline evidence readout.
 *
 * The evolution loop (R357) can produce an evolved evaluator with M/G/validate evidence, but a
 * mechanism that has never been read out on an untouched pair set is still a hypothesis. This module
 * is the instrument-side readout: it replays a committed, repo-owned fixture through the real
 * `EvaluatorEvolver` (with a scripted, zero-call proposer), scores seed and every accepted lineage
 * version on an independent task-disjoint evaluation split, and publishes the paired reading the
 * issue's P4 protocol asks for:
 *
 *   - seed vs evolved decisive-pair accuracy, with a task-clustered paired bootstrap interval and
 *     an exact one-sided sign test on the moved pairs;
 *   - Cohen's kappa against the adjudicated human labels, plus the pre-adjudication inter-rater
 *     kappa that sets the human ceiling;
 *   - position flip rate under an AB/BA order swap for both evaluators;
 *   - the call budget the evolution spent (and the prefilter hits it recorded);
 *   - a lineage ablation (seed, then every accepted version) so each edit's held-out contribution
 *     is visible rather than attributed to the loop as a whole.
 *
 * The verdict is honest by construction: a readout that misses its pre-registered minimum
 * detectable effect or whose interval touches zero says `no-improvement`, never `improved`. The
 * fixture is offline and paid=false, so every number is regenerated at CNY 0 from committed bytes.
 * A `/2` Harness Card binds the reading to the evolved evaluator digest and calibration figures.
 */
import { fixedClock } from '../protocol/clock.js';
import { mulberry32 } from '../protocol/ids.js';
import {
  evaluatorDigest,
  validateEvaluatorProgram,
  type EvaluatorProgram,
} from '../protocol/evaluator-program.js';
import {
  normalisePreferencePair,
  resolveAnnotation,
  type PreferencePair,
} from '../protocol/preference.js';
import { signTestOneSidedP } from '../protocol/evaluator-trace.js';
import { compareCandidates, scoreEvaluatorProgram, type CandidateObservation } from '../evaluator/score.js';
import {
  EvaluatorEvolver,
  evolutionEvidence,
  type EvaluatorProposer,
  type EvolutionState,
  type EvolverConfig,
  type ProposalOutcome,
} from '../evaluator/evolve.js';
import { evaluatorGateList } from '../evaluator/gates.js';
import { agreementReport, cohenKappa, type JudgedPair } from './agreement.js';
import {
  EVALUATOR_EVOLUTION_SCORER,
  harnessCardV2,
  qcriCheck,
  type HarnessCardV2,
  type QcriReport,
} from './harness-card.js';

export const EVALUATOR_READOUT_SCHEMA = 'microglia.evaluator-readout/1' as const;
export const EVALUATOR_READOUT_METRIC = 'seed-vs-evolved@evaluator-readout@1';
export const EVALUATOR_READOUT_COMMAND =
  'pnpm eval:evaluator-readout -- --check --record poc-evaluator-readout-r358';

export type ReadoutPrereg = {
  readonly alpha: number;
  readonly mdePp: number;
  readonly resamples: number;
  readonly seed: number;
  readonly minTasks: number;
};

export type ReadoutProvider = {
  readonly kind: 'offline-fixture';
  readonly model: string;
  readonly paid: false;
};

export type ReadoutSource = {
  readonly path: string;
  readonly sha256: string;
};

export type ReadoutObservationEntry = {
  readonly pairId: string;
  readonly candidates: readonly CandidateObservation[];
};

export type ReadoutEvolutionInput = {
  readonly config: EvolverConfig;
  readonly pairs: readonly PreferencePair[];
  readonly observations: readonly ReadoutObservationEntry[];
  readonly proposals: readonly ProposalOutcome[];
};

export type ReadoutEvaluationInput = {
  readonly pairs: readonly PreferencePair[];
  readonly observations: readonly ReadoutObservationEntry[];
};

export type EvaluatorReadoutInput = {
  readonly schema: typeof EVALUATOR_READOUT_SCHEMA;
  readonly metric: string;
  readonly description?: string;
  readonly source: ReadoutSource;
  readonly prereg: ReadoutPrereg;
  readonly provider: ReadoutProvider;
  readonly seedProgram: EvaluatorProgram;
  readonly evolution: ReadoutEvolutionInput;
  readonly evaluation: ReadoutEvaluationInput;
};

export type ReadoutInterval = {
  readonly low: number;
  readonly high: number;
  readonly point: number;
};

export type ReadoutAccuracy = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly abstain: number;
  readonly tie: number;
  readonly interval: ReadoutInterval;
};

export type ReadoutKappa = {
  readonly n: number;
  readonly decisive: number;
  readonly accuracy: number;
  readonly kappa: number | null;
  readonly kappaCI: ReadoutInterval | null;
  readonly mcc: number | null;
  readonly notEstimable: string | null;
};

export type ReadoutPosition = {
  readonly pairs: number;
  readonly flips: number;
  readonly flipRate: number;
};

export type ReadoutAdjudication = {
  readonly annotatedPairs: number;
  readonly disputes: number;
  readonly adjudicated: number;
  readonly raterN: number;
  readonly interRaterKappa: number | null;
};

export type ReadoutAblationRow = {
  readonly versionId: string;
  readonly parent: string | null;
  readonly split: 'W' | 'R' | 'B';
  readonly digest: string;
  readonly correct: number;
  readonly accuracy: number;
};

export type ReadoutGateRow = {
  readonly id: string;
  readonly pass: boolean;
  readonly actual: string;
};

export type EvaluatorReadoutRecord = {
  readonly schema: typeof EVALUATOR_READOUT_SCHEMA;
  readonly metric: typeof EVALUATOR_READOUT_METRIC;
  readonly description: string | null;
  readonly source: ReadoutSource;
  readonly prereg: ReadoutPrereg;
  readonly provider: ReadoutProvider;
  readonly evolution: {
    readonly seedDigest: string;
    readonly evolvedDigest: string;
    readonly promptVersion: string;
    readonly acceptedEdits: number;
    readonly versions: number;
    readonly report: EvolutionState['report'];
    readonly budget: EvolutionState['budget'];
    readonly splits: {
      readonly fit: number;
      readonly check: number;
      readonly confirm: number;
      readonly unused: number;
      readonly seed: number;
      readonly confirmDigest: string;
    };
    readonly gates: readonly ReadoutGateRow[];
    readonly gatesAllPass: boolean;
  };
  readonly evaluation: {
    readonly n: number;
    readonly tasks: number;
    readonly seed: ReadoutAccuracy;
    readonly evolved: ReadoutAccuracy;
    readonly delta: {
      readonly point: number;
      readonly interval: ReadoutInterval;
      readonly improvedPairs: number;
      readonly regressedPairs: number;
      readonly movedPairs: number;
      readonly signP: number;
    };
    readonly kappa: {
      readonly seed: ReadoutKappa;
      readonly evolved: ReadoutKappa;
    };
    readonly position: {
      readonly seed: ReadoutPosition;
      readonly evolved: ReadoutPosition;
    };
    readonly adjudication: ReadoutAdjudication;
    readonly ablation: readonly ReadoutAblationRow[];
  };
  readonly verdict: {
    readonly label: 'improved' | 'no-improvement';
    readonly deltaPp: number;
    readonly ciLowPp: number;
    readonly ciHighPp: number;
    readonly mdePp: number;
    readonly mdeMet: boolean;
    readonly ciExcludesZero: boolean;
  };
  readonly harnessCard: HarnessCardV2;
  readonly qcri: QcriReport;
};

type Verdict = 'a' | 'b' | 'tie' | 'abstain';

type PairEvaluation = {
  readonly pairId: string;
  readonly task: string;
  readonly outcome: 'a' | 'b';
  readonly verdict: Verdict;
  readonly correct: boolean;
};

const HEX64 = /^[0-9a-f]{64}$/;

function fail(message: string): never {
  throw new RangeError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) fail(`${what} must be a non-empty string`);
  return value;
}

function preregOf(raw: unknown): ReadoutPrereg {
  if (!isRecord(raw)) fail('prereg must be an object');
  const alpha = raw['alpha'];
  if (typeof alpha !== 'number' || !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    fail('prereg.alpha must be a finite number strictly between 0 and 1');
  }
  const mdePp = raw['mdePp'];
  if (typeof mdePp !== 'number' || !Number.isFinite(mdePp) || mdePp < 0) {
    fail('prereg.mdePp must be a finite number >= 0');
  }
  const resamples = raw['resamples'];
  if (typeof resamples !== 'number' || !Number.isInteger(resamples) || resamples < 1) {
    fail('prereg.resamples must be a positive integer');
  }
  const seed = raw['seed'];
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    fail('prereg.seed must be a finite number');
  }
  const minTasks = raw['minTasks'];
  if (typeof minTasks !== 'number' || !Number.isInteger(minTasks) || minTasks < 1) {
    fail('prereg.minTasks must be a positive integer');
  }
  return { alpha, mdePp, resamples, seed, minTasks };
}

function providerOf(raw: unknown): ReadoutProvider {
  if (!isRecord(raw)) fail('provider must be an object');
  if (raw['kind'] !== 'offline-fixture') fail('provider.kind must be offline-fixture for the zero-call readout');
  if (raw['paid'] !== false) fail('provider.paid must be false for the zero-call readout');
  const model = nonEmpty(raw['model'], 'provider.model');
  return { kind: 'offline-fixture', model, paid: false };
}

function sourceOf(raw: unknown): ReadoutSource {
  if (!isRecord(raw)) fail('source must be an object');
  const path = nonEmpty(raw['path'], 'source.path');
  const sha256 = raw['sha256'];
  if (typeof sha256 !== 'string' || !HEX64.test(sha256)) {
    fail('source.sha256 must be 64 lowercase hex characters');
  }
  return { path, sha256 };
}

function pairsOf(raw: unknown, label: string, requireDecisive: boolean): readonly PreferencePair[] {
  if (!Array.isArray(raw) || raw.length === 0) fail(`${label}.pairs must be a non-empty array`);
  const pairs: PreferencePair[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const pair = normalisePreferencePair(entry);
    if (requireDecisive && pair.outcome !== 'a' && pair.outcome !== 'b') {
      fail(`${label} pair ${pair.pairId} must carry a decisive a/b label`);
    }
    if (seen.has(pair.pairId)) fail(`duplicate pairId ${pair.pairId} in ${label}`);
    seen.add(pair.pairId);
    pairs.push(pair);
  }
  return pairs;
}

function observationsOf(
  raw: unknown,
  label: string,
  pairs: readonly PreferencePair[],
): ReadonlyMap<string, readonly CandidateObservation[]> {
  if (!Array.isArray(raw)) fail(`${label}.observations must be an array`);
  const map = new Map<string, readonly CandidateObservation[]>();
  for (const entry of raw) {
    if (!isRecord(entry)) fail(`${label}.observations entry must be an object`);
    const pairId = nonEmpty(entry['pairId'], `${label}.observations.pairId`);
    const candidates = entry['candidates'];
    if (!Array.isArray(candidates) || candidates.length === 0) {
      fail(`${label}.observations[${pairId}].candidates must be a non-empty array`);
    }
    if (map.has(pairId)) fail(`duplicate observation pairId ${pairId} in ${label}`);
    map.set(pairId, candidates as readonly CandidateObservation[]);
  }
  for (const pair of pairs) {
    const pool = map.get(pair.pairId);
    if (
      pool === undefined ||
      !pool.some((item) => item.candidate === pair.a) ||
      !pool.some((item) => item.candidate === pair.b)
    ) {
      fail(`${label} pair ${pair.pairId} has no complete candidate observation pair`);
    }
  }
  return map;
}

function declaredFields(program: EvaluatorProgram): ReadonlySet<string> {
  const out = new Set<string>();
  for (const group of program.groups) {
    for (const field of group.fields) out.add(field.id);
  }
  return out;
}

function project(fields: ReadonlySet<string>, candidate: CandidateObservation): CandidateObservation {
  return {
    ...candidate,
    observations: candidate.observations.filter((entry) => fields.has(entry.field)),
  };
}

function verdictOf(
  program: EvaluatorProgram,
  fields: ReadonlySet<string>,
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
  reversed: boolean,
): Verdict {
  const pool = observations.get(pair.pairId) as readonly CandidateObservation[];
  const first = pool.find((item) => item.candidate === pair.a) as CandidateObservation;
  const second = pool.find((item) => item.candidate === pair.b) as CandidateObservation;
  const ordered = reversed ? [second, first] : [first, second];
  const scored = scoreEvaluatorProgram(program, ordered.map((item) => project(fields, item)));
  if (!scored.ok) fail(`scoring pair ${pair.pairId} failed: ${scored.code}: ${scored.detail}`);
  const comparison = compareCandidates(scored.scores, 0);
  if (comparison.winner === null) return 'tie';
  return comparison.winner === pair.a ? 'a' : 'b';
}

function evaluate(
  program: EvaluatorProgram,
  pairs: readonly PreferencePair[],
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): readonly PairEvaluation[] {
  const fields = declaredFields(program);
  return pairs.map((pair) => {
    const outcome = pair.outcome as 'a' | 'b';
    const verdict = verdictOf(program, fields, pair, observations, false);
    return {
      pairId: pair.pairId,
      task: pair.task,
      outcome,
      verdict,
      correct: verdict === outcome,
    };
  });
}

function accuracyOf(
  rows: readonly PairEvaluation[],
  alpha: number,
  resamples: number,
  seed: number,
): ReadoutAccuracy {
  const n = rows.length;
  const correct = rows.filter((row) => row.correct).length;
  const abstain = rows.filter((row) => row.verdict === 'abstain').length;
  const tie = rows.filter((row) => row.verdict === 'tie').length;
  const interval = clusterMeanInterval(
    rows.map((row) => ({ cluster: row.task, value: row.correct ? 1 : 0 })),
    alpha,
    resamples,
    seed,
  );
  return { n, correct, accuracy: round6(correct / n), abstain, tie, interval };
}

function clusterMeanInterval(
  rows: readonly { readonly cluster: string; readonly value: number }[],
  alpha: number,
  resamples: number,
  seed: number,
): ReadoutInterval {
  const clusters = new Map<string, { sum: number; count: number }>();
  for (const row of rows) {
    const entry = clusters.get(row.cluster);
    if (entry === undefined) clusters.set(row.cluster, { sum: row.value, count: 1 });
    else {
      entry.sum += row.value;
      entry.count += 1;
    }
  }
  const keys = [...clusters.keys()].sort();
  const sums = keys.map((key) => (clusters.get(key) as { sum: number; count: number }).sum);
  const counts = keys.map((key) => (clusters.get(key) as { sum: number; count: number }).count);
  const totalSum = sums.reduce((total, value) => total + value, 0);
  const totalCount = counts.reduce((total, value) => total + value, 0);
  const random = mulberry32(seed);
  const draws: number[] = [];
  for (let draw = 0; draw < resamples; draw += 1) {
    let sum = 0;
    let count = 0;
    for (let pick = 0; pick < keys.length; pick += 1) {
      const index = Math.floor(random() * keys.length);
      sum += sums[index] as number;
      count += counts[index] as number;
    }
    draws.push(sum / count);
  }
  draws.sort((left, right) => left - right);
  const lowIndex = Math.floor((alpha / 2) * (draws.length - 1));
  const highIndex = Math.ceil((1 - alpha / 2) * (draws.length - 1));
  return {
    low: round6(draws[lowIndex] as number),
    high: round6(draws[highIndex] as number),
    point: round6(totalSum / totalCount),
  };
}

function kappaOf(
  rows: readonly PairEvaluation[],
  resamples: number,
  seed: number,
): ReadoutKappa {
  const judged: JudgedPair[] = rows
    .filter((row) => row.verdict === 'a' || row.verdict === 'b')
    .map((row) => ({ reference: row.outcome === 'a', measured: row.verdict === 'a' }));
  const report = agreementReport(judged, { seed, resamples });
  return {
    n: rows.length,
    decisive: judged.length,
    accuracy: round6(report.accuracy),
    kappa: report.kappa === undefined ? null : round6(report.kappa),
    kappaCI:
      report.kappaCI === undefined
        ? null
        : {
            low: round6(report.kappaCI.low),
            high: round6(report.kappaCI.high),
            point: round6(report.kappaCI.point),
          },
    mcc: report.mcc === undefined ? null : round6(report.mcc),
    notEstimable: report.notEstimable ?? null,
  };
}

function positionOf(
  program: EvaluatorProgram,
  pairs: readonly PreferencePair[],
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): ReadoutPosition {
  const fields = declaredFields(program);
  const flips = pairs.filter(
    (pair) => verdictOf(program, fields, pair, observations, false) !== verdictOf(program, fields, pair, observations, true),
  ).length;
  return { pairs: pairs.length, flips, flipRate: round6(flips / pairs.length) };
}

function adjudicationOf(pairs: readonly PreferencePair[]): ReadoutAdjudication {
  let annotatedPairs = 0;
  let disputes = 0;
  let adjudicated = 0;
  const binary: JudgedPair[] = [];
  for (const pair of pairs) {
    if (pair.annotators === undefined) continue;
    annotatedPairs += 1;
    const resolution = resolveAnnotation(pair.annotators, pair.adjudicator);
    if (resolution.outcome !== pair.outcome) {
      fail(`adjudicated label for ${pair.pairId} disagrees with the annotation protocol`);
    }
    const first = pair.annotators[0] as (typeof pair.annotators)[number];
    const second = pair.annotators[1] as (typeof pair.annotators)[number];
    if (first.choice !== second.choice) disputes += 1;
    if (resolution.rule === 'adjudicated') adjudicated += 1;
    if (first.choice !== 'tie' && second.choice !== 'tie') {
      binary.push({ reference: first.choice === 'a', measured: second.choice === 'a' });
    }
  }
  const kappa = cohenKappa(binary);
  return {
    annotatedPairs,
    disputes,
    adjudicated,
    raterN: binary.length,
    interRaterKappa: kappa === undefined ? null : round6(kappa),
  };
}

function scriptedProposer(replies: readonly ProposalOutcome[]): EvaluatorProposer {
  let index = 0;
  return {
    propose: async (): Promise<ProposalOutcome> => {
      const reply = replies[index];
      index += 1;
      return reply ?? { kind: 'none', rationale: 'no further fixture proposal' };
    },
  };
}

async function runEvolution(
  seedProgram: EvaluatorProgram,
  pairs: readonly PreferencePair[],
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
  proposals: readonly ProposalOutcome[],
  config: EvolverConfig,
): Promise<EvolutionState> {
  const evolver = new EvaluatorEvolver({
    evaluator: seedProgram,
    pairs,
    observations,
    proposer: scriptedProposer(proposals),
    config,
    clock: fixedClock(0),
  });
  return evolver.run();
}

/**
 * Replay the fixture through the real evolution loop and read out seed vs evolved on the
 * independent evaluation pairs. Fails closed on malformed input and never hides a negative result.
 */
export async function buildEvaluatorReadout(input: EvaluatorReadoutInput): Promise<EvaluatorReadoutRecord> {
  if (!isRecord(input) || input.schema !== EVALUATOR_READOUT_SCHEMA) {
    fail(`readout input must carry schema ${EVALUATOR_READOUT_SCHEMA}`);
  }
  if (input.metric !== EVALUATOR_READOUT_METRIC) {
    fail(`readout metric must be ${EVALUATOR_READOUT_METRIC}`);
  }
  const description =
    input.description === undefined ? null : nonEmpty(input.description, 'description');
  const source = sourceOf(input.source);
  const prereg = preregOf(input.prereg);
  const provider = providerOf(input.provider);
  const validatedSeed = validateEvaluatorProgram(input.seedProgram);
  if (!validatedSeed.ok) fail(`seedProgram is invalid: ${validatedSeed.issues.join('; ')}`);
  const seedProgram = validatedSeed.program;

  const evolutionPairs = pairsOf(input.evolution.pairs, 'evolution', false);
  const evolutionObservations = observationsOf(
    input.evolution.observations,
    'evolution',
    evolutionPairs,
  );
  if (!Array.isArray(input.evolution.proposals)) fail('evolution.proposals must be an array');
  const evaluationPairs = pairsOf(input.evaluation.pairs, 'evaluation', true);
  const evaluationObservations = observationsOf(
    input.evaluation.observations,
    'evaluation',
    evaluationPairs,
  );
  const evolutionTasks = new Set(evolutionPairs.map((pair) => pair.task));
  const overlapping = [...new Set(evaluationPairs.map((pair) => pair.task))].filter((task) =>
    evolutionTasks.has(task),
  );
  if (overlapping.length > 0) {
    fail(`evaluation tasks overlap evolution tasks: ${overlapping.slice(0, 5).join(', ')}`);
  }
  const evaluationTasks = new Set(evaluationPairs.map((pair) => pair.task));
  if (evaluationTasks.size < prereg.minTasks) {
    fail(`evaluation has ${evaluationTasks.size} task(s), below the pre-registered minimum ${prereg.minTasks}`);
  }

  const state = await runEvolution(
    seedProgram,
    evolutionPairs,
    evolutionObservations,
    input.evolution.proposals,
    input.evolution.config,
  );
  const evidence = evolutionEvidence(state);
  const evolvedProgram = evidence.program;
  const evolvedDigest = evidence.digest;
  const gates = evaluatorGateList(evidence).map((gate) => ({
    id: gate.id,
    pass: gate.pass,
    actual: gate.actual,
  }));

  const seedRows = evaluate(seedProgram, evaluationPairs, evaluationObservations);
  const evolvedRows = evaluate(evolvedProgram, evaluationPairs, evaluationObservations);
  const seedAccuracy = accuracyOf(seedRows, prereg.alpha, prereg.resamples, prereg.seed);
  const evolvedAccuracy = accuracyOf(evolvedRows, prereg.alpha, prereg.resamples, prereg.seed + 1);
  // Paired differences, so the interval is for the evolved-minus-seed delta rather than two
  // independently resampled accuracies.
  const deltas = seedRows.map((row, index) => ({
    cluster: row.task,
    value: ((evolvedRows[index] as PairEvaluation).correct ? 1 : 0) - (row.correct ? 1 : 0),
  }));
  const deltaInterval = clusterMeanInterval(deltas, prereg.alpha, prereg.resamples, prereg.seed + 2);
  const improvedPairs = deltas.filter((row) => row.value > 0).length;
  const regressedPairs = deltas.filter((row) => row.value < 0).length;
  const deltaPoint = round6((evolvedAccuracy.correct - seedAccuracy.correct) / evaluationPairs.length);
  const signP = round6(signTestOneSidedP(improvedPairs, regressedPairs));

  const seedKappa = kappaOf(seedRows, prereg.resamples, prereg.seed + 3);
  const evolvedKappa = kappaOf(evolvedRows, prereg.resamples, prereg.seed + 4);
  if (evolvedKappa.kappa === null) {
    fail(`evolved kappa is not estimable on this evaluation set (${String(evolvedKappa.notEstimable)})`);
  }

  const ablation = state.versions.map((version) => {
    const rows = evaluate(version.program, evaluationPairs, evaluationObservations);
    const correct = rows.filter((row) => row.correct).length;
    return {
      versionId: version.id,
      parent: version.parent ?? null,
      split: version.split,
      digest: version.digest,
      correct,
      accuracy: round6(correct / evaluationPairs.length),
    };
  });

  const deltaPp = round2(deltaPoint * 100);
  const ciLowPp = round2(deltaInterval.low * 100);
  const ciHighPp = round2(deltaInterval.high * 100);
  const ciExcludesZero = deltaInterval.low > 0;
  const mdeMet = deltaPp >= prereg.mdePp;
  const label = ciExcludesZero && mdeMet ? 'improved' : 'no-improvement';

  const seedPosition = positionOf(seedProgram, evaluationPairs, evaluationObservations);
  const evolvedPosition = positionOf(evolvedProgram, evaluationPairs, evaluationObservations);
  const card = harnessCardV2({
    lane: 'evaluator-readout',
    benchmark: 'repo-owned offline preference fixture',
    datasetVersion: `sha256:${source.sha256.slice(0, 16)}`,
    split: 'independent evaluation pairs (task-disjoint from evolution)',
    sample: evaluationPairs.length,
    arms: ['seed', 'evolved'],
    model: 'none (deterministic evaluator)',
    promptVersion: evolvedProgram.promptVersion,
    scorer: { kind: 'evaluator-program', version: EVALUATOR_EVOLUTION_SCORER },
    sampling: { temperature: 0, seed: prereg.seed, trials: 1, k: null },
    memoryLayer: null,
    command: EVALUATOR_READOUT_COMMAND,
    evaluatorDigest: evolvedDigest,
    evaluatorPromptVersion: evolvedProgram.promptVersion,
    calibration: {
      kappa: evolvedKappa.kappa,
      positionFlipRate: evolvedPosition.flipRate,
      n: evaluationPairs.length,
    },
  });
  const qcri = qcriCheck({
    metric: 'decisive-pair accuracy delta (evolved - seed)',
    magnitude: deltaPoint,
    interval: { low: deltaInterval.low, high: deltaInterval.high },
    cost: { usd: 0, cny: 0, calls: state.budget.calls },
    card,
    rawTrajectoryRef: 'eval/results/poc-evaluator-readout-r358.json',
  });

  const record: EvaluatorReadoutRecord = {
    schema: EVALUATOR_READOUT_SCHEMA,
    metric: EVALUATOR_READOUT_METRIC,
    description,
    source,
    prereg,
    provider,
    evolution: {
      seedDigest: evaluatorDigest(seedProgram),
      evolvedDigest,
      promptVersion: evolvedProgram.promptVersion,
      acceptedEdits: evidence.accepted.length,
      versions: state.versions.length,
      report: state.report,
      budget: state.budget,
      splits: {
        fit: state.splits.fit.ids.length,
        check: state.splits.check.ids.length,
        confirm: state.splits.confirm.ids.length,
        unused: state.splits.unused,
        seed: state.splits.seed,
        confirmDigest: state.splits.confirm.digest,
      },
      gates,
      gatesAllPass: gates.every((gate) => gate.pass),
    },
    evaluation: {
      n: evaluationPairs.length,
      tasks: evaluationTasks.size,
      seed: seedAccuracy,
      evolved: evolvedAccuracy,
      delta: {
        point: deltaPoint,
        interval: deltaInterval,
        improvedPairs,
        regressedPairs,
        movedPairs: improvedPairs + regressedPairs,
        signP,
      },
      kappa: { seed: seedKappa, evolved: evolvedKappa },
      position: { seed: seedPosition, evolved: evolvedPosition },
      adjudication: adjudicationOf(evaluationPairs),
      ablation,
    },
    verdict: {
      label,
      deltaPp,
      ciLowPp,
      ciHighPp,
      mdePp: prereg.mdePp,
      mdeMet,
      ciExcludesZero,
    },
    harnessCard: card,
    qcri,
  };
  return record;
}

/** Recompute the record from the fixture and refuse any stored record whose fields drifted. */
export async function checkEvaluatorReadout(
  record: unknown,
  input: EvaluatorReadoutInput,
): Promise<EvaluatorReadoutRecord> {
  const expected = await buildEvaluatorReadout(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('evaluator readout record drifted from its fixture recomputation');
  }
  return expected;
}

/** Human-readable lines for the command output; no hidden inference beyond the record. */
export function readoutLines(record: EvaluatorReadoutRecord): readonly string[] {
  const pct = (value: number): string => `${(value * 100).toFixed(2)}%`;
  const e = record.evaluation;
  const v = record.verdict;
  return [
    `${record.metric}: n=${String(e.n)} tasks=${String(e.tasks)} seed=${pct(e.seed.accuracy)} evolved=${pct(e.evolved.accuracy)} delta=${v.deltaPp >= 0 ? '+' : ''}${v.deltaPp.toFixed(2)}pp CI=[${v.ciLowPp.toFixed(2)}, ${v.ciHighPp.toFixed(2)}]pp signP=${e.delta.signP.toFixed(6)} verdict=${v.label}`,
    `evolution: versions=${String(record.evolution.versions)} accepted=${String(record.evolution.acceptedEdits)} calls=${String(record.evolution.budget.calls)} prefilterHits=${String(record.evolution.budget.prefilterHits)} gates=${String(record.evolution.gates.filter((gate) => gate.pass).length)}/${String(record.evolution.gates.length)}`,
    `calibration: seedKappa=${e.kappa.seed.kappa === null ? 'n/a' : e.kappa.seed.kappa.toFixed(4)} evolvedKappa=${e.kappa.evolved.kappa === null ? 'n/a' : e.kappa.evolved.kappa.toFixed(4)} seedFlip=${e.position.seed.flipRate.toFixed(4)} evolvedFlip=${e.position.evolved.flipRate.toFixed(4)} interRaterKappa=${e.adjudication.interRaterKappa === null ? 'n/a' : e.adjudication.interRaterKappa.toFixed(4)} disputes=${String(e.adjudication.disputes)}`,
    `ablation: ${e.ablation.map((row) => `${row.versionId}=${pct(row.accuracy)}`).join(' ')}`,
    `harness: card=${record.harnessCard.schema} evaluatorDigest=${record.harnessCard.evaluatorDigest ?? 'null'} qcri=${String(record.qcri.passed)}/${String(record.qcri.of)} paid=${String(record.provider.paid)}`,
  ];
}

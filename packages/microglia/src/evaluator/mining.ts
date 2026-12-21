/**
 * Preference mining: score evaluator signals on labelled pairs, de-correlate them by group, and
 * pick the pairs where the signals disagree.
 *
 * The mechanism is taken from EvalOpt (arXiv 2612.02431), whose mining half exists because labelled
 * preference pairs are the expensive resource: sampling pairs the current evaluator is already
 * confident about teaches it nothing, while pairs on which independent evaluator groups disagree
 * are where the decisive labels are. Two correlated signals (say, two probes reading the same field)
 * share a group and cast one vote per group, so adding a near-duplicate signal cannot manufacture
 * agreement. A seeded deterministic order makes the same pool and seed select the same pairs.
 *
 * The signal list is an injected port: `evaluator` and `field` signals score a declared program
 * here with no model call; a `callable` signal is an escape hatch for a host's in-memory judge and
 * is tagged non-reproducible in the report, never logged and never serialized.
 */
import { MicrogliaError } from '../protocol/errors.js';
import { hashText } from '../protocol/hash.js';
import {
  validateEvaluatorProgram,
  type EvaluatorProgram,
} from '../protocol/evaluator-program.js';
import type { PreferencePair } from '../protocol/preference.js';
import {
  compareCandidates,
  scoreEvaluatorProgram,
  type CandidateObservation,
} from './score.js';

export const EVALUATOR_MINING_SCHEMA = 'microglia.evaluator-mining/1' as const;

export type SignalVerdict = 'a' | 'b' | 'tie' | 'abstain';

export type PreferenceSignal =
  | {
    readonly kind: 'evaluator';
    readonly evaluatorId: string;
    readonly program: EvaluatorProgram;
    readonly group?: string;
  }
  | {
    readonly kind: 'field';
    readonly evaluatorId: string;
    readonly field: string;
    readonly program: EvaluatorProgram;
    readonly group?: string;
  }
  | {
    readonly kind: 'callable';
    readonly evaluatorId: string;
    readonly judge: (
      pair: PreferencePair,
      observations: readonly CandidateObservation[],
    ) => SignalVerdict | undefined;
    readonly group?: string;
  };

export interface SignalScore {
  readonly signal: number;
  readonly evaluatorId: string;
  readonly kind: PreferenceSignal['kind'];
  readonly group: string;
  readonly reproducible: boolean;
  readonly pairId: string;
  readonly verdict: SignalVerdict;
}

export interface GroupVote {
  readonly a: number;
  readonly b: number;
  readonly abstain: number;
}

export interface MiningOptions {
  readonly n: number;
  readonly seed: number;
  readonly maxPerTask?: number;
  readonly anchorShare?: number;
  readonly minVotes?: number;
}

export interface GroupTally {
  readonly group: string;
  readonly votes: number;
  readonly abstain: number;
}

export interface MiningReport {
  readonly schema: typeof EVALUATOR_MINING_SCHEMA;
  readonly considered: number;
  readonly selected: number;
  readonly anchors: number;
  readonly decisiveLabels: number;
  readonly byGroup: readonly GroupTally[];
  readonly seed: number;
}

export interface MiningSelection {
  readonly selected: readonly PreferencePair[];
  readonly report: MiningReport;
}

function configError(message: string): never {
  throw new MicrogliaError('MG_E_CONFIG', message);
}

function signalGroup(signal: PreferenceSignal, index: number): string {
  const group = signal.group ?? signal.evaluatorId;
  if (typeof group !== 'string' || group.trim().length === 0) {
    configError(`signals[${index}] must name a non-empty evaluatorId or group`);
  }
  return group;
}

function candidateObservations(
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): readonly [CandidateObservation, CandidateObservation] | undefined {
  const pool = observations.get(pair.pairId);
  if (pool === undefined) return undefined;
  const first = pool.find((entry) => entry.candidate === pair.a);
  const second = pool.find((entry) => entry.candidate === pair.b);
  if (first === undefined || second === undefined) return undefined;
  return [first, second];
}

function verdictOfPairs(
  program: EvaluatorProgram,
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): SignalVerdict {
  const validated = validateEvaluatorProgram(program);
  if (!validated.ok) return 'abstain';
  const two = candidateObservations(pair, observations);
  if (two === undefined) return 'abstain';
  const scored = scoreEvaluatorProgram(validated.program, two);
  if (!scored.ok || !scored.scoring) return 'abstain';
  const comparison = compareCandidates(scored.scores);
  if (comparison.winner === null) return 'tie';
  return comparison.winner === pair.a ? 'a' : 'b';
}

function hasLiveField(program: EvaluatorProgram, field: string): boolean {
  return program.groups.some((group) => group.fields.some((entry) => entry.id === field));
}

function fieldProgram(program: EvaluatorProgram, field: string): EvaluatorProgram {
  return {
    ...program,
    rules: program.rules.filter((rule) => rule.field === field),
  };
}

function callableVerdict(
  signal: Extract<PreferenceSignal, { kind: 'callable' }>,
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): SignalVerdict {
  let raw: unknown;
  try {
    raw = signal.judge(pair, observations.get(pair.pairId) ?? []);
  } catch {
    return 'abstain';
  }
  return raw === 'a' || raw === 'b' || raw === 'tie' || raw === 'abstain' ? raw : 'abstain';
}

function validateSignal(signal: PreferenceSignal, index: number): void {
  if (typeof signal.evaluatorId !== 'string' || signal.evaluatorId.trim().length === 0) {
    configError(`signals[${index}].evaluatorId must be a non-empty string`);
  }
  if (signal.kind === 'field' && (typeof signal.field !== 'string' || signal.field.trim().length === 0)) {
    configError(`signals[${index}].field must be a non-empty string`);
  }
  if (signal.kind !== 'evaluator' && signal.kind !== 'field' && signal.kind !== 'callable') {
    configError(`signals[${index}].kind must be evaluator, field or callable`);
  }
}

/**
 * Score every signal on every pair, in input order.
 *
 * A missing or invalid observation is an `abstain`, never an exception: the whole point of a mining
 * pool is to compare signals that may not all be defined on every pair. A callable signal that
 * throws or returns something other than a verdict is also an `abstain`, so one broken host judge
 * cannot stop a mining run.
 */
export function scoreSignals(
  signals: readonly PreferenceSignal[],
  pairs: readonly PreferencePair[],
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): readonly SignalScore[] {
  const out: SignalScore[] = [];
  signals.forEach((signal, index) => {
    validateSignal(signal, index);
    const group = signalGroup(signal, index);
    for (const pair of pairs) {
      let verdict: SignalVerdict;
      if (signal.kind === 'callable') {
        verdict = callableVerdict(signal, pair, observations);
      } else if (signal.kind === 'evaluator') {
        verdict = verdictOfPairs(signal.program, pair, observations);
      } else if (signal.kind === 'field' && hasLiveField(signal.program, signal.field)) {
        verdict = verdictOfPairs(fieldProgram(signal.program, signal.field), pair, observations);
      } else {
        verdict = 'abstain';
      }
      out.push({
        signal: index,
        evaluatorId: signal.evaluatorId,
        kind: signal.kind,
        group,
        reproducible: signal.kind !== 'callable',
        pairId: pair.pairId,
        verdict,
      });
    }
  });
  return out;
}

/** One vote per (pair, group): a group's non-abstain majority decides, ties and empties abstain. */
function groupVoteOf(scores: readonly SignalScore[]): SignalVerdict {
  let a = 0;
  let b = 0;
  for (const score of scores) {
    if (score.verdict === 'a') a += 1;
    else if (score.verdict === 'b') b += 1;
  }
  if (a > b) return 'a';
  if (b > a) return 'b';
  return 'abstain';
}

function votesByPairAndGroup(
  scores: readonly SignalScore[],
): Map<string, Map<string, SignalVerdict>> {
  const grouped = new Map<string, Map<string, SignalScore[]>>();
  for (const score of scores) {
    const perPair = grouped.get(score.pairId) ?? new Map<string, SignalScore[]>();
    const list = perPair.get(score.group) ?? [];
    list.push(score);
    perPair.set(score.group, list);
    grouped.set(score.pairId, perPair);
  }
  const votes = new Map<string, Map<string, SignalVerdict>>();
  for (const [pairId, groups] of grouped) {
    const perGroup = new Map<string, SignalVerdict>();
    for (const [group, list] of groups) perGroup.set(group, groupVoteOf(list));
    votes.set(pairId, perGroup);
  }
  return votes;
}

/**
 * Aggregate signal verdicts into per-pair group votes, keeping pairs with at least `minVotes`
 * non-abstain group votes.
 *
 * The returned map is keyed by pair id in the order the pairs were supplied. Groups sort by name
 * inside the vote table so the tally does not depend on the order signals were listed in.
 */
export function groupVotes(
  scores: readonly SignalScore[],
  pairs: readonly PreferencePair[],
  minVotes: number,
): Map<string, GroupVote> {
  if (!Number.isFinite(minVotes) || minVotes < 0) {
    configError('minVotes must be a finite number >= 0');
  }
  const table = votesByPairAndGroup(scores);
  const out = new Map<string, GroupVote>();
  for (const pair of pairs) {
    const perGroup = table.get(pair.pairId);
    if (perGroup === undefined) continue;
    let a = 0;
    let b = 0;
    let abstain = 0;
    for (const group of [...perGroup.keys()].sort()) {
      const vote = perGroup.get(group);
      if (vote === 'a') a += 1;
      else if (vote === 'b') b += 1;
      else abstain += 1;
    }
    if (a + b >= minVotes) out.set(pair.pairId, { a, b, abstain });
  }
  return out;
}

function tallyByGroup(scores: readonly SignalScore[]): readonly GroupTally[] {
  const perGroup = new Map<string, { votes: number; abstain: number }>();
  const votes = votesByPairAndGroup(scores);
  const groups = [...new Set(scores.map((score) => score.group))].sort();
  for (const group of groups) perGroup.set(group, { votes: 0, abstain: 0 });
  for (const perPair of votes.values()) {
    for (const [group, vote] of perPair) {
      const tally = perGroup.get(group) as { votes: number; abstain: number };
      if (vote === 'abstain') tally.abstain += 1;
      else tally.votes += 1;
    }
  }
  return [...perGroup.entries()].map(([group, tally]) => ({ group, ...tally }));
}

function hashOrder(kind: string, seed: number, pairId: string): string {
  return hashText(`${kind}:${String(seed)}:${pairId}`);
}

function orderedByHash(
  pairs: readonly PreferencePair[],
  kind: string,
  seed: number,
): readonly PreferencePair[] {
  return [...pairs].sort((left, right) =>
    `${hashOrder(kind, seed, left.pairId)}:${left.pairId}`.localeCompare(
      `${hashOrder(kind, seed, right.pairId)}:${right.pairId}`,
    ),
  );
}

function checkOptions(options: MiningOptions, poolSize: number): void {
  if (!Number.isInteger(options.n) || options.n < 0) {
    configError('n must be a non-negative integer');
  }
  if (options.n > poolSize) {
    configError('n must not exceed the pair pool size');
  }
  if (typeof options.seed !== 'number' || !Number.isFinite(options.seed)) {
    configError('seed must be a finite number');
  }
  if (options.maxPerTask !== undefined && (!Number.isInteger(options.maxPerTask) || options.maxPerTask <= 0)) {
    configError('maxPerTask must be a positive integer when present');
  }
  if (
    options.anchorShare !== undefined &&
    (typeof options.anchorShare !== 'number' ||
      !Number.isFinite(options.anchorShare) ||
      options.anchorShare < 0 ||
      options.anchorShare > 1)
  ) {
    configError('anchorShare must be between 0 and 1');
  }
  if (options.minVotes !== undefined && (!Number.isInteger(options.minVotes) || options.minVotes < 0)) {
    configError('minVotes must be a non-negative integer when present');
  }
}

/**
 * Select a mining batch: hard pairs first (signals disagree), then seeded anchors, then fill.
 *
 * Hard pairs are ordered by the absolute difference between their group votes — smallest margin
 * first — with a seeded hash as the tie-break, because a pair split 1-1 is more informative than
 * one split 3-1. `maxPerTask` caps one task's prominence in the hard batch. Anchors are drawn from
 * the whole pool regardless of disagreement so an annotator's calibration set is not a sample of
 * only confusing pairs. The returned report is the deterministic audit of what was selected.
 */
export function selectHardPairs(
  pairs: readonly PreferencePair[],
  scores: readonly SignalScore[],
  options: MiningOptions,
): MiningSelection {
  checkOptions(options, pairs.length);
  const minVotes = options.minVotes ?? 2;
  const share = options.anchorShare ?? 0;
  const anchorCount = Math.min(options.n, Math.floor(options.n * share));
  const hardQuota = options.n - anchorCount;
  const votes = groupVotes(scores, pairs, minVotes);
  const byId = new Map(pairs.map((pair) => [pair.pairId, pair]));

  const hard = [...votes.entries()]
    .filter(([, vote]) => vote.a > 0 && vote.b > 0)
    .map(([pairId, vote]) => ({ pair: byId.get(pairId) as PreferencePair, margin: Math.abs(vote.a - vote.b) }))
    .sort((left, right) => {
      if (left.margin !== right.margin) return left.margin - right.margin;
      return `${hashOrder('hard', options.seed, left.pair.pairId)}:${left.pair.pairId}`.localeCompare(
        `${hashOrder('hard', options.seed, right.pair.pairId)}:${right.pair.pairId}`,
      );
    });

  const selected: PreferencePair[] = [];
  const usedTasks = new Map<string, number>();
  for (const entry of hard) {
    if (selected.length >= hardQuota) break;
    const count = usedTasks.get(entry.pair.task) ?? 0;
    if (options.maxPerTask !== undefined && count >= options.maxPerTask) continue;
    usedTasks.set(entry.pair.task, count + 1);
    selected.push(entry.pair);
  }
  const picked = new Set(selected.map((pair) => pair.pairId));

  const anchors = orderedByHash(
    pairs.filter((pair) => !picked.has(pair.pairId)),
    'anchor',
    options.seed,
  ).slice(0, anchorCount);
  for (const pair of anchors) {
    selected.push(pair);
    picked.add(pair.pairId);
  }
  const fill = orderedByHash(
    pairs.filter((pair) => !picked.has(pair.pairId)),
    'fill',
    options.seed,
  ).slice(0, options.n - selected.length);
  selected.push(...fill);

  const report: MiningReport = {
    schema: EVALUATOR_MINING_SCHEMA,
    considered: pairs.length,
    selected: selected.length,
    anchors: anchors.length,
    decisiveLabels: selected.filter((pair) => pair.outcome === 'a' || pair.outcome === 'b').length,
    byGroup: tallyByGroup(scores),
    seed: options.seed,
  };
  return { selected, report };
}

/**
 * The control plane's state: what a flywheel knows after a sequence of commands.
 *
 * Every field is JSON. That is not a stylistic preference — the state's hash is what the log uses to
 * say "this is what the world was after this event", and a `Date`, a `Map` or an `undefined` would
 * hash differently in two builds of the same code. Absence is `null`, ordering is by `seq`, and the
 * records are plain objects so a store can hand them back without a revival step.
 */
import type { Arm, EvaluatorMethod, Outcome, DatasetSource } from './commands.js';

export type Verdict = 'PASS' | 'REGRESSION' | 'INCONCLUSIVE' | 'IMPROVEMENT';

/** What the apply path asks of a gate: may this go live, may it not, or can nobody say yet. */
export type Decision = 'admit' | 'withhold' | 'unresolved';

export type DatasetRecord = {
  readonly id: string;
  readonly name: string;
  readonly revision: string;
  readonly caseCount: number;
  readonly source: DatasetSource;
  readonly at: number;
};

export type EvaluatorRecord = {
  readonly id: string;
  readonly name: string;
  readonly method: EvaluatorMethod;
  readonly version: string;
  readonly kappa: number;
  readonly at: number;
};

export type RuleRecord = {
  readonly id: string;
  readonly evaluatorId: string;
  readonly sampleRate: number;
  readonly threshold: number;
  readonly enabled: boolean;
  readonly at: number;
};

export type RunRecord = {
  readonly id: string;
  readonly datasetRevision: string;
  readonly harnessHash: string;
  readonly arm: Arm;
  readonly outcomes: readonly Outcome[];
  readonly costUsd: number;
  /** Derived from `outcomes` rather than accepted from the caller: one source of truth for a rate. */
  readonly score: number;
  readonly at: number;
};

export type PromptRecord = {
  readonly id: string;
  readonly family: string;
  readonly body: string;
  readonly at: number;
};

/** The pointer the apply path reads to decide which prompt version is live, when one is. */
export type LivePointer = {
  readonly promptId: string;
  readonly seq: number;
  readonly at: number;
};

export type LabelRecord = {
  readonly id: string;
  readonly target: string;
  readonly value: string;
  readonly actor: string;
  readonly at: number;
};

export type AblationRecord = {
  readonly id: string;
  readonly dimension: string;
  readonly cases: number;
  readonly onPasses: number;
  readonly offPasses: number;
  readonly delta: number;
  readonly at: number;
};

/** The measurement policy a comparison was made under, recorded so it can be re-run rather than guessed. */
export type MeasurementPolicy = {
  readonly draws: number;
  readonly maxContamination: number;
};

/**
 * One flywheel cycle's reading.
 *
 * The published contract is `{cycleId, suiteRevision, baselineRunId, candidateRunId, delta, ci95,
 * costUsd, contaminationRate, verdict, rollbackReady}`. Three fields are added and each earns its place:
 * `blockers` (a four-state verdict that cannot say what stopped it is not actionable), `cases` (a delta
 * over eleven pairs and a delta over eleven hundred are not the same claim), and `policy` (without it a
 * re-evaluation has to guess the settings it is re-evaluating).
 */
export type CycleReport = {
  readonly cycleId: string;
  readonly suiteRevision: string;
  readonly baselineRunId: string;
  readonly candidateRunId: string;
  readonly delta: number;
  readonly ci95: readonly [number, number];
  readonly costUsd: number;
  readonly contaminationRate: number;
  readonly verdict: Verdict;
  readonly rollbackReady: boolean;
  readonly blockers: readonly string[];
  readonly cases: number;
  readonly policy: MeasurementPolicy;
  readonly seq: number;
  readonly at: number;
};

export type RollbackRecord = {
  readonly id: string;
  readonly cycleId: string;
  readonly reason: string;
  readonly verdict: Verdict;
  readonly at: number;
};

export type ControlState = {
  /** The last applied event's sequence. Zero before the first command. */
  readonly seq: number;
  readonly datasets: Readonly<Record<string, DatasetRecord>>;
  readonly evaluators: Readonly<Record<string, EvaluatorRecord>>;
  readonly rules: Readonly<Record<string, RuleRecord>>;
  readonly runs: Readonly<Record<string, RunRecord>>;
  readonly prompts: Readonly<Record<string, PromptRecord>>;
  readonly live: LivePointer | null;
  readonly labels: Readonly<Record<string, LabelRecord>>;
  readonly ablations: Readonly<Record<string, AblationRecord>>;
  readonly cycles: Readonly<Record<string, CycleReport>>;
  readonly rollbacks: Readonly<Record<string, RollbackRecord>>;
  /**
   * True when the most recent assessment was a regression that nobody has prepared a rollback for.
   * A sticky flag would be a worse design: what a host needs to know is "may I promote right now",
   * and that answer has to change when the rollback is prepared.
   */
  readonly rollbackReady: boolean;
};

export const EMPTY_STATE: ControlState = {
  seq: 0,
  datasets: {},
  evaluators: {},
  rules: {},
  runs: {},
  prompts: {},
  live: null,
  labels: {},
  ablations: {},
  cycles: {},
  rollbacks: {},
  rollbackReady: false,
};

/** The table each record is materialised in. One name per record type, so a listing can be exact. */
export const TABLES = {
  dataset: 'dataset',
  evaluator: 'evaluator',
  rule: 'rule',
  run: 'run',
  prompt: 'prompt',
  pointer: 'pointer',
  label: 'label',
  ablation: 'ablation',
  rollback: 'rollback',
} as const;

export type TableName = (typeof TABLES)[keyof typeof TABLES];

/** The single row in `pointer`: what is live is either named here or absent, never a tombstone. */
export const LIVE_KEY = 'live';

/** The state's cycles, newest first by `seq`. Used where "the latest assessment" is the question. */
export function latestCycle(state: ControlState): CycleReport | undefined {
  let latest: CycleReport | undefined;
  for (const cycle of Object.values(state.cycles)) {
    if (latest === undefined || cycle.seq > latest.seq) latest = cycle;
  }
  return latest;
}

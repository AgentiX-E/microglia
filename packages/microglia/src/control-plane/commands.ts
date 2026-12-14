/**
 * The thirteen commands, and the one place their defaults are filled.
 *
 * A command is what a host asks a flywheel to do; the *normalised* command is what the log records. The
 * two are different types on purpose: the input has optional fields because a caller should not have to
 * write `draws: 2000` to compare two runs, and the normalised command has none because two spellings of
 * one request must hash the same. `experiment.compare` with and without `draws` is one event, not two,
 * and the only way to keep that true is to fill the default before anything is hashed.
 *
 * `Normalised<T>` strips the optionality off every field of every member of the union. Hand-writing
 * thirteen normalised twins would be thirteen more places for a field to be forgotten; this is one.
 */
import { MicrogliaError, contentKey } from '../protocol/index.js';

/** How a dataset's cases were obtained. */
export type DatasetSource = 'authored' | 'traces';

/** How an evaluator reaches a verdict. */
export type EvaluatorMethod = 'exact' | 'rubric' | 'pairwise';

/** Which side of a comparison a run belongs to. */
export type Arm = 'baseline' | 'candidate';

/** One case's outcome in one arm. The pair, not the total, is the unit of analysis. */
export type Outcome = {
  readonly caseId: string;
  readonly passed: boolean;
};

export type DatasetCreateInput = {
  readonly kind: 'dataset.create';
  readonly datasetId: string;
  readonly name: string;
  readonly revision: string;
  readonly caseCount: number;
};

export type DatasetFromTracesInput = {
  readonly kind: 'dataset.fromTraces';
  readonly datasetId: string;
  readonly name: string;
  readonly revision: string;
  readonly traceIds: readonly string[];
  /** Collapse repeated trace ids before counting. Defaults to `true`: a repeated trace is one case. */
  readonly dedupe?: boolean;
};

export type EvaluatorRegisterInput = {
  readonly kind: 'evaluator.register';
  readonly evaluatorId: string;
  readonly name: string;
  readonly method: EvaluatorMethod;
  readonly version: string;
  /** Agreement with a second reader, measured before registration. */
  readonly kappa: number;
};

export type OnlineRuleInput = {
  readonly kind: 'online.rule';
  readonly ruleId: string;
  readonly evaluatorId: string;
  readonly sampleRate: number;
  readonly threshold: number;
  readonly enabled: boolean;
};

export type ExperimentRecordInput = {
  readonly kind: 'experiment.record';
  readonly runId: string;
  readonly datasetRevision: string;
  readonly harnessHash: string;
  readonly arm: Arm;
  readonly outcomes: readonly Outcome[];
  readonly costUsd: number;
};

export type ExperimentCompareInput = {
  readonly kind: 'experiment.compare';
  readonly baselineRunId: string;
  readonly candidateRunId: string;
  /** Bootstrap resamples. Defaults to 2000, which is what a two-decimal interval needs. */
  readonly draws?: number;
  /** Share of cases that entered the dataset through the arm under test. Defaults to 0. */
  readonly contaminationRate?: number;
  /** Largest contamination a comparison may carry and still be admissible. Defaults to 0.05. */
  readonly maxContamination?: number;
};

export type PromptVersionInput = {
  readonly kind: 'prompt.version';
  readonly promptId: string;
  readonly family: string;
  readonly body: string;
};

export type PromptPromoteInput = {
  readonly kind: 'prompt.promote';
  readonly promptId: string;
};

export type LabelAttachInput = {
  readonly kind: 'label.attach';
  readonly target: string;
  readonly value: string;
  readonly actor: string;
  /** Defaults to a content key over `(target, value, actor)`: the same label twice is one label. */
  readonly labelId?: string;
};

export type AblationRecordInput = {
  readonly kind: 'ablation.record';
  readonly ablationId: string;
  readonly dimension: string;
  readonly cases: number;
  readonly onPasses: number;
  readonly offPasses: number;
};

export type CycleAssessInput = {
  readonly kind: 'cycle.assess';
  readonly cycleId: string;
  readonly suiteRevision: string;
  readonly baselineRunId: string;
  readonly candidateRunId: string;
  /**
   * Required rather than defaulted, unlike the ad-hoc comparison: this number is what decides whether a
   * flywheel may promote, and a caller that forgot it would be promoted on a zero it never measured.
   */
  readonly contaminationRate: number;
  readonly draws?: number;
  readonly maxContamination?: number;
};

export type RollbackPrepareInput = {
  readonly kind: 'rollback.prepare';
  readonly cycleId: string;
  readonly reason: string;
  /** Prepare against a cycle that is not a regression. Defaults to `false`. */
  readonly force?: boolean;
};

export type GateEvaluateInput = {
  readonly kind: 'gate.evaluate';
  readonly subject: 'cycle' | 'promotion';
  readonly id: string;
};

export type CommandInput =
  | DatasetCreateInput
  | DatasetFromTracesInput
  | EvaluatorRegisterInput
  | OnlineRuleInput
  | ExperimentRecordInput
  | ExperimentCompareInput
  | PromptVersionInput
  | PromptPromoteInput
  | LabelAttachInput
  | AblationRecordInput
  | CycleAssessInput
  | RollbackPrepareInput
  | GateEvaluateInput;

/** Every command kind, in the order the reference script runs them. */
export const COMMAND_KINDS = [
  'dataset.create',
  'dataset.fromTraces',
  'evaluator.register',
  'online.rule',
  'experiment.record',
  'experiment.compare',
  'prompt.version',
  'prompt.promote',
  'label.attach',
  'ablation.record',
  'cycle.assess',
  'rollback.prepare',
  'gate.evaluate',
] as const;

export type CommandKind = (typeof COMMAND_KINDS)[number];

/** Strips optionality from every field of every member, so a defaulted command has one spelling. */
export type Normalised<T> = T extends unknown ? { readonly [K in keyof T]-?: T[K] } : never;

export type Command = Normalised<CommandInput>;

export const DEFAULT_DRAWS = 2000;
export const DEFAULT_MAX_CONTAMINATION = 0.05;

/** The label's identity is its content: the same person attaching the same word twice is one label. */
export function labelIdOf(target: string, value: string, actor: string): string {
  return `lb_${contentKey(`${target}|${value}|${actor}`).slice(0, 10)}`;
}

/**
 * Fill every optional field with its default.
 *
 * The switch below covers the commands that *have* optional fields and passes the rest through
 * unchanged — which is why the kind is checked first. Before R304 it was not, and a command kind from
 * outside the type system (a JSON body, a stored row, a hand-written script) reached `applyCommand`,
 * whose switch is exhaustive by *type* and therefore fell through to `undefined`. The caller saw a
 * `TypeError` about a property of nothing; over HTTP that became a 500 for what is a client mistake.
 */
export function normaliseCommand(input: CommandInput): Command {
  if (!isCommandKind((input as { readonly kind?: unknown }).kind)) {
    throw new MicrogliaError(
      'MG_E_CONFIG',
      `unknown command kind: ${String((input as { readonly kind?: unknown }).kind)}`,
    );
  }
  switch (input.kind) {
    case 'dataset.fromTraces':
      return { ...input, dedupe: input.dedupe ?? true };
    case 'experiment.compare':
      return {
        ...input,
        draws: input.draws ?? DEFAULT_DRAWS,
        contaminationRate: input.contaminationRate ?? 0,
        maxContamination: input.maxContamination ?? DEFAULT_MAX_CONTAMINATION,
      };
    case 'cycle.assess':
      return {
        ...input,
        draws: input.draws ?? DEFAULT_DRAWS,
        maxContamination: input.maxContamination ?? DEFAULT_MAX_CONTAMINATION,
      };
    case 'label.attach':
      return { ...input, labelId: input.labelId ?? labelIdOf(input.target, input.value, input.actor) };
    case 'rollback.prepare':
      return { ...input, force: input.force ?? false };
    default:
      // No optional field to fill: the command is already its own normal form. Every kind lands either
      // here or in one of the six cases above, so a fourteenth command has one place to be considered.
      return input as Command;
  }
}

/** True when `value` is a command kind this build knows. */
export function isCommandKind(value: unknown): value is CommandKind {
  return typeof value === 'string' && (COMMAND_KINDS as readonly string[]).includes(value);
}

/**
 * Read a command back out of a log line.
 *
 * The log is written by another process, possibly another version; a line that names a command this
 * build does not implement has to be refused rather than replayed with the fields it happens to carry.
 */
export function parseCommand(value: unknown): Command {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MicrogliaError('MG_E_STORE_CORRUPT', 'a logged command is not an object');
  }
  const kind = (value as { readonly kind?: unknown }).kind;
  if (!isCommandKind(kind)) {
    throw new MicrogliaError('MG_E_STORE_CORRUPT', `a logged command names an unknown kind: ${String(kind)}`);
  }
  return normaliseCommand(value as CommandInput);
}

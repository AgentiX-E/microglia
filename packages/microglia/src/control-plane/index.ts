/**
 * `@agentix-e/microglia/control-plane` — thirteen commands, one pure function, and a log that proves it.
 *
 *   import { createControlPlane } from '@agentix-e/microglia/control-plane';
 *   import { MemoryStore } from '@agentix-e/microglia/store';
 *
 *   const plane = createControlPlane({ store: new MemoryStore() });
 *   await plane.apply({ kind: 'dataset.create', datasetId: 'ds_1', name: 'refunds', revision: 'r1', caseCount: 120 });
 *
 * The state is a fold over commands, so nothing here is authoritative except the log: `transition` is a
 * pure function of `(state, command, at)`, `fold` replays it, and every event carries the hashes of the
 * state and the effects it produced so that a replay that disagrees with the log fails loudly instead of
 * quietly serving a state no command sequence ever produced.
 *
 * Thirteen commands cover the flywheel's lifecycle: dataset creation (authored or from traces),
 * evaluator registration, online sampling rules, experiment recording and comparison, prompt versioning
 * and promotion, labels, ablations, cycle assessment, rollback preparation, and the read-only gate
 * question a host asks before it promotes anything.
 */
export {
  COMMAND_KINDS,
  DEFAULT_DRAWS,
  DEFAULT_MAX_CONTAMINATION,
  isCommandKind,
  labelIdOf,
  normaliseCommand,
  parseCommand,
  type AblationRecordInput,
  type Arm,
  type Command,
  type CommandInput,
  type CommandKind,
  type CycleAssessInput,
  type DatasetCreateInput,
  type DatasetFromTracesInput,
  type DatasetSource,
  type EvaluatorMethod,
  type EvaluatorRegisterInput,
  type ExperimentCompareInput,
  type ExperimentRecordInput,
  type GateEvaluateInput,
  type LabelAttachInput,
  type Normalised,
  type OnlineRuleInput,
  type Outcome,
  type PromptPromoteInput,
  type PromptVersionInput,
  type RollbackPrepareInput,
} from './commands.js';
export { commandOf, parseEvent, type ControlEvent } from './events.js';
export {
  EFFECT_KINDS,
  transition,
  type ControlContext,
  type Effect,
  type EffectKind,
  type GateEmission,
  type Transition,
} from './core.js';
export { fold, rehydrate, type Replay } from './rehydrate.js';
export {
  applyEffects,
  createControlPlane,
  type ControlPlane,
  type ControlPlaneOptions,
  type ControlPlaneReceipt,
} from './shell.js';
export {
  EMPTY_STATE,
  LIVE_KEY,
  TABLES,
  latestCycle,
  type AblationRecord,
  type ControlState,
  type CycleReport,
  type DatasetRecord,
  type Decision,
  type EvaluatorRecord,
  type LabelRecord,
  type LivePointer,
  type MeasurementPolicy,
  type PromptRecord,
  type RollbackRecord,
  type RuleRecord,
  type RunRecord,
  type TableName,
  type Verdict,
} from './state.js';
export { compareRuns, decide, decisionOf, rateOf, type Comparison } from './verdict.js';

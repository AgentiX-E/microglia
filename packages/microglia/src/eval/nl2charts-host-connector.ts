/**
 * R474 — the host connector for the microglia-owned host lane.
 *
 * This is the adapter the lane installs into the **published** host pipeline's hooks
 * (`observability`, `onTraceStart`, `recallOnFailure`) and drives through microglia's public
 * facade. It is evaluation-side code, not product code: microglia ships generic capture/recall
 * primitives and the host ships the three generic seams; this file is where a test welds them.
 *
 * The contract is small on purpose. A trace opens one microglia task, every generation attempt is
 * one run, a failed attempt is completed with its failure mark and recorded as a negative outcome,
 * and `record` completes the accepted answer so feedback (rating / edit) can be filed against it.
 * Recall happens after a failure or on a host-verifier reason, never before the first answer, and
 * an empty pack returns `undefined` so the host prompt stays byte-identical.
 */
import type { PipelineOptions, RepairFailure, TraceStart } from '@agentix-e/nl2charts-ai';
import type { Json } from '@agentix-e/microglia';
import type { KnowledgePack } from '@agentix-e/microglia/protocol';
import type { Microglia, RunHandle, TaskHandle } from '@agentix-e/microglia/capture';

export type HostScope = {
  readonly domain?: string;
  readonly intent?: string;
};

export type HostConnectorOptions = {
  readonly microglia: Microglia;
  readonly task?: string;
  readonly model?: string;
  readonly promptVersion?: string;
  readonly domainPack?: string;
  /** Host-owned scope derived from the request; the lane keys it by the question text. */
  readonly scopeOf?: (question: string) => HostScope | undefined;
  readonly onError?: (error: unknown, operation: 'trace' | 'recall' | 'record' | 'feedback') => void;
};

export type HostConnector = {
  /** Pass to `PipelineOptions.observability`, also what allocates the trace id. */
  readonly observability: NonNullable<PipelineOptions['observability']>;
  readonly onTraceStart: (start: TraceStart) => void;
  readonly recallOnFailure: (failure: RepairFailure) => Promise<string | undefined>;
  readonly recallForReason: (traceId: string, reason: string, question: string) => Promise<string | undefined>;
  readonly record: (traceId: string, output: Json) => Promise<void>;
  readonly edit: (traceId: string, after: Json, note?: string) => Promise<void>;
  readonly rate: (traceId: string, value: 'up' | 'down', reasons?: readonly string[]) => Promise<void>;
};

type AttemptState = {
  readonly handle: RunHandle;
  readonly attempt: number;
};

type FailureMark = {
  readonly failureClass: string;
  readonly code?: string;
};

type TraceState = {
  readonly task: TaskHandle;
  question?: string | undefined;
  scope?: HostScope | undefined;
  attempts: number;
  current?: AttemptState | undefined;
  lastFailure?: FailureMark | undefined;
  pendingPack?: KnowledgePack | undefined;
  finalRun?: RunHandle | undefined;
};

export function createHostConnector(options: HostConnectorOptions): HostConnector {
  const microglia = options.microglia;
  const taskType = options.task ?? 'query';
  const states = new Map<string, TraceState>();

  const report = (error: unknown, operation: 'trace' | 'recall' | 'record' | 'feedback'): void => {
    if (options.onError === undefined) return;
    try {
      options.onError(error, operation);
    } catch {
      // A reporter that throws is isolated on the same rule as every hook.
    }
  };

  const ensureState = (traceId: string): TraceState => {
    const existing = states.get(traceId);
    if (existing !== undefined) return existing;
    const state: TraceState = {
      task: microglia.openTask({ taskId: traceId, taskType }),
      attempts: 0,
    };
    states.set(traceId, state);
    return state;
  };

  const requireState = (traceId: string, operation: string): TraceState => {
    const state = states.get(traceId);
    if (state === undefined) throw new Error(`host connector: no trace '${traceId}' to ${operation}`);
    return state;
  };

  const beginAttempt = (state: TraceState): AttemptState => {
    const attempt = state.attempts + 1;
    const handle = state.task.begin({
      attempt,
      input: { question: state.question ?? '' },
      ...(state.pendingPack === undefined ? {} : { pack: state.pendingPack }),
      ...(options.model === undefined ? {} : { model: options.model }),
      ...(options.promptVersion === undefined ? {} : { promptVersion: options.promptVersion }),
      ...(options.domainPack === undefined ? {} : { domainPack: options.domainPack }),
    });
    state.attempts = attempt;
    state.pendingPack = undefined;
    const current: AttemptState = { handle, attempt };
    state.current = current;
    return current;
  };

  const closeFailed = async (state: TraceState): Promise<void> => {
    const current = state.current;
    if (current === undefined) return;
    const mark: FailureMark = state.lastFailure ?? { failureClass: 'unknown' };
    state.current = undefined;
    await current.handle.complete({ failed: true, failureClass: mark.failureClass });
    await current.handle.outcome(false, mark.failureClass, mark.code ?? mark.failureClass);
  };

  const recall = async (
    state: TraceState | undefined,
    question: string,
    reasonCode: string,
  ): Promise<KnowledgePack> => {
    const scope: HostScope = state?.scope ?? options.scopeOf?.(question) ?? {};
    return microglia.recall({
      task: taskType,
      text: question,
      scope: {
        ...scope,
        reasonCode,
      },
    });
  };

  const textOf = (pack: KnowledgePack): string | undefined =>
    pack.rendered.trim().length === 0 ? undefined : pack.rendered;

  const onTraceStart = (start: TraceStart): void => {
    if (start.traceId === '') return;
    try {
      const state = ensureState(start.traceId);
      state.question = start.question;
      state.scope = options.scopeOf?.(start.question);
    } catch (error) {
      report(error, 'trace');
    }
  };

  const observability: NonNullable<PipelineOptions['observability']> = {
    onEvent: (event) => {
      if (event.traceId === '') return;
      if (event.kind !== 'stage' || event.phase !== 'start') return;
      if (event.stage !== 'generate' && event.stage !== 'repair') return;
      try {
        const state = states.get(event.traceId);
        if (state === undefined || state.current !== undefined) return;
        beginAttempt(state);
      } catch (error) {
        report(error, 'trace');
      }
    },
    onFailure: (failure) => {
      if (failure.traceId === '') return;
      try {
        const state = ensureState(failure.traceId);
        state.lastFailure = {
          failureClass: failure.failureClass ?? 'unknown',
          ...(failure.errorCode === undefined ? {} : { code: failure.errorCode }),
        };
      } catch (error) {
        report(error, 'trace');
      }
    },
  };

  const recallOnFailure = async (failure: RepairFailure): Promise<string | undefined> => {
    try {
      if (failure.traceId === '') return undefined;
      const state = ensureState(failure.traceId);
      state.question ??= failure.question;
      await closeFailed(state);
      state.lastFailure = undefined;
      const pack = await recall(state, failure.question, failure.failureClass);
      state.pendingPack = pack;
      return textOf(pack);
    } catch (error) {
      report(error, 'recall');
      return undefined;
    }
  };

  const recallForReason = async (
    traceId: string,
    reason: string,
    question: string,
  ): Promise<string | undefined> => {
    try {
      if (traceId === '') return undefined;
      const state = ensureState(traceId);
      state.question ??= question;
      const pack = await recall(state, question, reason);
      return textOf(pack);
    } catch (error) {
      report(error, 'recall');
      return undefined;
    }
  };

  const record = async (traceId: string, output: Json): Promise<void> => {
    const state = requireState(traceId, 'record');
    if (state.finalRun !== undefined) throw new Error(`host connector: trace '${traceId}' is already recorded`);
    const current = state.current ?? beginAttempt(state);
    await current.handle.complete(output);
    await state.task.complete({ status: 'accepted' });
    state.finalRun = current.handle;
    state.current = undefined;
  };

  const finalRunOf = (traceId: string, operation: 'feedback'): RunHandle => {
    const state = requireState(traceId, operation);
    if (state.finalRun === undefined) throw new Error(`host connector: record trace '${traceId}' before feedback`);
    return state.finalRun;
  };

  const edit = async (traceId: string, after: Json, note?: string): Promise<void> => {
    try {
      const run = finalRunOf(traceId, 'feedback');
      await run.edit(after, note === undefined ? undefined : { note });
    } catch (error) {
      report(error, 'feedback');
      throw error;
    }
  };

  const rate = async (traceId: string, value: 'up' | 'down', reasons?: readonly string[]): Promise<void> => {
    const run = finalRunOf(traceId, 'feedback');
    await run.rate(value, reasons);
  };

  return {
    observability,
    onTraceStart,
    recallOnFailure,
    recallForReason,
    record,
    edit,
    rate,
  };
}

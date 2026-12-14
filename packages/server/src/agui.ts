/**
 * The producer half: one cycle report in, thirteen ordered events out.
 *
 * The stream is not a serialisation of the report — it is a *narrative* with a fixed shape, and the shape is
 * what a client can rely on:
 *
 * ```
 *   RUN_STARTED           the run exists
 *   STATE_SNAPSHOT        everything that does not change: the cycle, the revision, the agreed catalogue
 *   STEP_STARTED          the measurement step begins
 *   STATE_DELTA           the readings arrive
 *   STEP_FINISHED
 *   TEXT_MESSAGE_START
 *   TEXT_MESSAGE_CONTENT  ×4 — the screen, in the line language
 *   TEXT_MESSAGE_END
 *   CUSTOM                the interrupt: the next action needs a human
 *   RUN_FINISHED
 * ```
 *
 * Ten types, thirteen events, four text deltas. Those three numbers are the contract this file keeps, and
 * `eval:agui` reads them back from the produced stream rather than from this comment.
 *
 * **Why the delta and not the whole report.** A snapshot that carried the readings would make the delta
 * decorative, and a client that drew the snapshot and ignored the delta would look correct until the first
 * stream where they disagreed. Splitting them by *lifetime* — what the cycle is, versus what it measured —
 * gives the delta a job: it is the only way the numbers reach a screen, so a decoder that drops it draws a
 * frame with no readings, which is a failure a test can see.
 *
 * **Why the interrupt is always sent.** A stream whose shape depended on the verdict would give a client two
 * shapes to handle and one of them rarely exercised. The question changes with the verdict — prepare a
 * rollback, or promote the cycle — and the proposal's hash travels with it, so the answer is refusable
 * either way.
 */
import { hashJson } from '@agentix-e/microglia/protocol';
import type { Json } from '@agentix-e/microglia/protocol';
import type { CycleReport } from '@agentix-e/microglia/control-plane';
import {
  CATALOG,
  reportLines,
  round4,
  type AgUiEvent,
  type ReportFacts,
} from '@agentix-e/microglia-ui';

/** The heading a report carries when the caller has no better word for the flywheel it belongs to. */
export const DEFAULT_TITLE = 'Flywheel cycle';

/**
 * The facts a screen shows, derived from a report.
 *
 * Public because a host that renders the report itself needs exactly these four numbers rounded exactly this
 * way; a second rounder is a second screen that differs in the last digit.
 */
export function factsOf(report: CycleReport, title: string = DEFAULT_TITLE): ReportFacts {
  const [low, high] = report.ci95;
  const blockers = report.blockers;
  return {
    title,
    subtitle: `cycle ${report.cycleId}`,
    metricLabel: 'delta pass^1',
    value: round4(report.delta),
    uncertainty: round4((high - low) / 2),
    verdict: report.verdict,
    // The reason a badge prints. Blockers win because they are why a reading was refused; without one, the
    // interval's relationship to zero is the whole story.
    reason:
      blockers.length > 0
        ? blockers.slice(0, 2).join('; ')
        : `interval ${low > 0 || high < 0 ? 'excludes' : 'includes'} zero`,
  };
}

export type StreamOptions = {
  readonly title?: string;
  /** The components the client said it can draw. Defaults to the whole catalogue, which is what a bundled UI offers. */
  readonly offered?: readonly string[];
};

/**
 * One report as thirteen events.
 *
 * Deterministic: the run id is derived from the cycle and its sequence number, the proposal's hash is the
 * hash of the proposal, and nothing reads a clock. Two hubs asked for the same cycle produce the same bytes,
 * which is what makes `eval:agui` able to compare two stores' streams.
 */
export function toAgUiStream(
  report: CycleReport,
  options: StreamOptions = {},
): readonly AgUiEvent[] {
  const facts = factsOf(report, options.title ?? DEFAULT_TITLE);
  const offered = options.offered ?? CATALOG.components.map((spec) => spec.name);
  const lines = reportLines(facts);
  const runId = `run:${report.cycleId}:${String(report.seq)}`;
  const messageId = `msg:${report.cycleId}`;
  const proposal = proposalFor(report);
  const interrupt = {
    actionId: `act:${report.cycleId}:${String(report.seq)}`,
    question:
      report.verdict === 'REGRESSION'
        ? `Prepare a rollback for ${report.cycleId}?`
        : `Promote ${report.cycleId}?`,
    proposal,
    contentHash: hashJson(proposal),
  };
  return [
    { type: 'RUN_STARTED', runId, threadId: `cycle:${report.cycleId}` },
    {
      type: 'STATE_SNAPSHOT',
      snapshot: {
        cycleId: report.cycleId,
        suiteRevision: report.suiteRevision,
        catalog: [...offered],
        report: {
          baselineRunId: report.baselineRunId,
          candidateRunId: report.candidateRunId,
          cases: report.cases,
        },
      },
    },
    { type: 'STEP_STARTED', stepName: 'measure' },
    { type: 'STATE_DELTA', delta: readingPatches(report) },
    { type: 'STEP_FINISHED', stepName: 'measure' },
    { type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' },
    ...lines.map(
      (delta): AgUiEvent => ({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta }),
    ),
    { type: 'TEXT_MESSAGE_END', messageId },
    {
      type: 'CUSTOM',
      name: 'interrupt',
      value: interrupt as unknown as Json,
    },
    { type: 'RUN_FINISHED', runId },
  ];
}

/** What the measurement contributed, as patches. Separate from the snapshot by lifetime, not by size. */
function readingPatches(report: CycleReport): readonly {
  readonly op: 'add';
  readonly path: string;
  readonly value: Json;
}[] {
  const [low, high] = report.ci95;
  const patches: { op: 'add'; path: string; value: Json }[] = [
    { op: 'add', path: '/report/delta', value: round4(report.delta) },
    { op: 'add', path: '/report/ci95', value: [round4(low), round4(high)] },
    { op: 'add', path: '/report/costUsd', value: report.costUsd },
    { op: 'add', path: '/report/contaminationRate', value: report.contaminationRate },
    { op: 'add', path: '/report/verdict', value: report.verdict },
    { op: 'add', path: '/report/rollbackReady', value: report.rollbackReady },
  ];
  for (const [index, blocker] of report.blockers.entries()) {
    patches.push({ op: 'add', path: `/report/blockers/${String(index)}`, value: blocker });
  }
  return patches;
}

/** The command a human is being asked to approve. */
function proposalFor(report: CycleReport): Json {
  if (report.verdict === 'REGRESSION') {
    return {
      command: 'rollback.prepare',
      cycleId: report.cycleId,
      reason:
        report.blockers[0] ?? `candidate regressed by ${String(round4(report.delta))} pass^1`,
    };
  }
  return {
    command: 'cycle.promote',
    cycleId: report.cycleId,
    suiteRevision: report.suiteRevision,
  };
}

/**
 * The stream as server-sent events.
 *
 * Both an `event:` line and a `data:` line: the first is for a human reading `curl` output, the second is
 * the payload. A consumer that reads only `data` (the AG-UI convention) loses nothing, and one that routes
 * on `event` does not have to parse to dispatch.
 */
export function encodeAgUiSse(events: readonly AgUiEvent[]): string {
  return events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
}

/**
 * Read a stream back off the wire.
 *
 * Used by the replay check and by any host that stores the frames rather than the events. A frame without a
 * `data:` line is skipped rather than reported: SSE allows comments and keep-alives, and a decoder that
 * failed on `: ping` would fail on every proxy that adds one.
 */
export function decodeAgUiSse(text: string): readonly AgUiEvent[] {
  const events: AgUiEvent[] = [];
  for (const frame of text.split('\n\n')) {
    const data = frame
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('');
    if (data === '') continue;
    events.push(JSON.parse(data) as AgUiEvent);
  }
  return events;
}

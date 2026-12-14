/**
 * The producer, measured against the four numbers it promises.
 *
 * The interesting cases are not "the stream has thirteen events" — they are the ones where a stream could
 * still have thirteen events and mean something else: a delta that repeats the snapshot, a badge whose
 * reason contradicts its interval, a proposal whose hash is not the hash of the proposal. Each of those is a
 * case below.
 */
import { describe, expect, it } from 'vitest';
import { hashJson } from '@agentix-e/microglia/protocol';
import type { CycleReport } from '@agentix-e/microglia/control-plane';
import { CATALOG, decodeAgUi, interruptOf, renderLines, sameTree, bundledNodes } from '@agentix-e/microglia-ui';
import { DEFAULT_TITLE, decodeAgUiSse, encodeAgUiSse, factsOf, toAgUiStream } from '../agui.js';

const BASE: CycleReport = {
  cycleId: 'cyc_1',
  suiteRevision: 's1',
  baselineRunId: 'run_base',
  candidateRunId: 'run_cand',
  delta: 0.0208,
  ci95: [0.0061, 0.0355],
  costUsd: 0.03,
  contaminationRate: 0.01,
  verdict: 'IMPROVEMENT',
  rollbackReady: false,
  blockers: [],
  cases: 10,
  policy: { draws: 2_000, maxContamination: 0.05 },
  seq: 4,
  at: 1_760_000_000_000,
};

const REGRESSED: CycleReport = {
  ...BASE,
  delta: -0.2,
  ci95: [-0.31, -0.09],
  verdict: 'REGRESSION',
  rollbackReady: true,
  blockers: ['rollback-pending'],
};

describe('the stream a report becomes', () => {
  const stream = toAgUiStream(BASE);

  it('is thirteen events over ten types', () => {
    expect(stream).toHaveLength(13);
    expect(new Set(stream.map((event) => event.type)).size).toBe(10);
  });

  it('carries exactly four text deltas, which are the four lines of the screen', () => {
    const contents = stream.filter((event) => event.type === 'TEXT_MESSAGE_CONTENT');
    expect(contents).toHaveLength(4);
    expect(contents.map((event) => (event.type === 'TEXT_MESSAGE_CONTENT' ? event.delta : ''))[0]).toBe(
      'root = Card(["header", "metric", "gate"])',
    );
  });

  it('opens the run before it says anything and closes it after', () => {
    expect(stream[0]?.type).toBe('RUN_STARTED');
    expect(stream[stream.length - 1]?.type).toBe('RUN_FINISHED');
  });

  it('keeps the readings out of the snapshot, so the delta has a job', () => {
    const snapshot = stream[1];
    expect(snapshot?.type).toBe('STATE_SNAPSHOT');
    const body = snapshot?.type === 'STATE_SNAPSHOT' ? (snapshot.snapshot as Record<string, unknown>) : {};
    expect(body.report).toEqual({
      baselineRunId: 'run_base',
      candidateRunId: 'run_cand',
      cases: 10,
    });
    const delta = stream[3];
    expect(delta?.type).toBe('STATE_DELTA');
  });

  it('derives the run id from the cycle and its sequence, so two hubs produce the same bytes', () => {
    expect(stream[0]).toEqual({
      type: 'RUN_STARTED',
      runId: 'run:cyc_1:4',
      threadId: 'cycle:cyc_1',
    });
    expect(JSON.stringify(toAgUiStream(BASE))).toBe(JSON.stringify(stream));
  });

  it('sends the whole catalogue when the caller offered nothing else', () => {
    const snapshot = stream[1];
    const body =
      snapshot?.type === 'STATE_SNAPSHOT' ? (snapshot.snapshot as Record<string, unknown>) : {};
    expect(body.catalog).toEqual(CATALOG.components.map((spec) => spec.name));
  });

  it('sends only what the client offered, because that is what it can draw', () => {
    const narrow = toAgUiStream(BASE, { offered: ['Card', 'Metric'] });
    const snapshot = narrow[1];
    const body =
      snapshot?.type === 'STATE_SNAPSHOT' ? (snapshot.snapshot as Record<string, unknown>) : {};
    expect(body.catalog).toEqual(['Card', 'Metric']);
  });
});

describe('the facts a screen shows', () => {
  it('turns an interval into a half-width, which is what an uncertainty is', () => {
    const facts = factsOf(BASE);
    expect(facts.uncertainty).toBe(0.0147);
    expect(facts.value).toBe(0.0208);
    expect(facts.subtitle).toBe('cycle cyc_1');
    expect(facts.title).toBe(DEFAULT_TITLE);
  });

  it('prints the interval rather than a blocker when there is no blocker', () => {
    expect(factsOf(BASE).reason).toBe('interval excludes zero');
    expect(factsOf({ ...BASE, delta: 0.01, ci95: [-0.01, 0.02] }).reason).toBe(
      'interval includes zero',
    );
  });

  it('prints the blockers when there are any, because they are why the reading was refused', () => {
    expect(factsOf(REGRESSED).reason).toBe('rollback-pending');
  });

  it('takes a title from its caller, and rounds the reading to the digit a screen shows', () => {
    const facts = factsOf({ ...BASE, delta: 0.02083333 }, 'Refund flywheel');
    expect(facts.title).toBe('Refund flywheel');
    expect(facts.value).toBe(0.0208);
  });
});

describe('the interrupt', () => {
  it('asks to prepare a rollback when the cycle regressed', () => {
    const interrupt = interruptOf(toAgUiStream(REGRESSED)[11] ?? { type: 'RUN_FINISHED', runId: '' });
    expect(interrupt?.question).toBe('Prepare a rollback for cyc_1?');
    expect(interrupt?.proposal).toEqual({
      command: 'rollback.prepare',
      cycleId: 'cyc_1',
      reason: 'rollback-pending',
    });
  });

  it('names the reading when no blocker explains it', () => {
    const regressed = toAgUiStream({ ...REGRESSED, blockers: [] })[11] ?? null;
    const interrupt = regressed === null ? null : interruptOf(regressed);
    expect(interrupt?.proposal).toEqual({
      command: 'rollback.prepare',
      cycleId: 'cyc_1',
      reason: 'candidate regressed by -0.2 pass^1',
    });
  });

  it('asks to promote a cycle that did not regress', () => {
    const interrupt = interruptOf(toAgUiStream(BASE)[11] ?? { type: 'RUN_FINISHED', runId: '' });
    expect(interrupt?.question).toBe('Promote cyc_1?');
    expect(interrupt?.proposal).toEqual({
      command: 'cycle.promote',
      cycleId: 'cyc_1',
      suiteRevision: 's1',
    });
  });

  it('carries the hash of the proposal it carries, so the answer can be checked', () => {
    const interrupt = interruptOf(toAgUiStream(REGRESSED)[11] ?? { type: 'RUN_FINISHED', runId: '' });
    expect(interrupt?.contentHash).toBe(hashJson(interrupt?.proposal as never));
  });
});

describe('what the consumer makes of it', () => {
  it('draws the same screen the producer drew', () => {
    const stream = toAgUiStream(BASE);
    const decoded = decodeAgUi(stream, CATALOG);
    expect(decoded.problems).toEqual([]);
    const custom = renderLines(decoded.lines);
    expect(custom.problems).toEqual([]);
    expect(sameTree(bundledNodes(factsOf(BASE))[0]?.node ?? null, custom.root)).toBe(true);
  });

  it('reads the readings off the delta, not the snapshot', () => {
    const decoded = decodeAgUi(toAgUiStream(REGRESSED), CATALOG);
    const report = (decoded.state as Record<string, unknown>).report as Record<string, unknown>;
    expect(report.delta).toBe(-0.2);
    expect(report.verdict).toBe('REGRESSION');
    expect(report.rollbackReady).toBe(true);
    expect(report.blockers).toEqual(['rollback-pending']);
  });

  it('keeps the run and the thread, so two cycles are two threads', () => {
    const decoded = decodeAgUi(toAgUiStream(BASE), CATALOG);
    expect(decoded.runId).toBe('run:cyc_1:4');
    expect(decoded.threadId).toBe('cycle:cyc_1');
  });
});

describe('the wire', () => {
  const stream = toAgUiStream(BASE);
  const text = encodeAgUiSse(stream);

  it('writes one frame per event, each with an event name and a payload', () => {
    expect(text.split('\n\n').filter((frame) => frame !== '')).toHaveLength(13);
    expect(text.startsWith('event: RUN_STARTED\ndata: {"type":"RUN_STARTED"')).toBe(true);
  });

  it('reads back the same events it wrote', () => {
    expect(decodeAgUiSse(text)).toEqual(stream);
  });

  it('skips a keep-alive frame rather than failing on every proxy that adds one', () => {
    expect(decodeAgUiSse(': ping\n\n')).toEqual([]);
    expect(decodeAgUiSse('event: X\ndata: {"type":"STEP_STARTED","stepName":"a"}\n\n')).toEqual([
      { type: 'STEP_STARTED', stepName: 'a' },
    ]);
  });
});

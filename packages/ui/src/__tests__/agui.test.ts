/**
 * The decoder, and the round trip a human approval has to survive.
 *
 * Two things are asserted here that a simpler decoder would skip. The first is that a stream reassembles
 * into *both* a state and a screen: a delta after a snapshot has to land somewhere a renderer can read, and
 * four text deltas have to be four lines. The second is that an approval is refusable — not because
 * anybody expects a hostile client, but because the window between showing a proposal and executing it is
 * exactly where the proposal can change.
 */
import { describe, expect, it } from 'vitest';
import { hashJson } from '@agentix-e/microglia/protocol';
import type { Json } from '@agentix-e/microglia/protocol';
import {
  AGUI_EVENT_TYPES,
  actionResponseFor,
  decodeAgUi,
  interruptOf,
  isAgUiEventType,
  streamDigest,
  toolCallEvents,
  verifyActionResponse,
  type AgUiEvent,
} from '../agui.js';
import { CATALOG } from '../catalog.js';
import { reportLines } from '../render.js';

const PROPOSAL: Json = {
  command: 'rollback.prepare',
  cycleId: 'cyc_1',
  reason: 'candidate regressed on refunds',
};

const LINES = reportLines({
  title: 'Refund flywheel',
  subtitle: 'cycle cyc_1',
  metricLabel: 'pass^1',
  value: 0.4,
  uncertainty: 0.02,
  verdict: 'REGRESSION',
  reason: 'interval excludes zero',
});

/** The same thirteen events a producer writes, in the same order. */
const STREAM: readonly AgUiEvent[] = [
  { type: 'RUN_STARTED', runId: 'run_cyc_1', threadId: 'cycle:cyc_1' },
  {
    type: 'STATE_SNAPSHOT',
    snapshot: {
      cycleId: 'cyc_1',
      suiteRevision: 's1',
      catalog: ['Card', 'CardHeader', 'Metric', 'GateBadge'],
      report: {},
    },
  },
  { type: 'STEP_STARTED', stepName: 'report' },
  {
    type: 'STATE_DELTA',
    delta: [
      { op: 'add', path: '/report/value', value: 0.4 },
      { op: 'add', path: '/report/ci95/0', value: 0.02 },
      { op: 'add', path: '/report/blocks/0', value: 'rollback-pending' },
    ],
  },
  { type: 'STEP_FINISHED', stepName: 'report' },
  { type: 'TEXT_MESSAGE_START', messageId: 'msg_cyc_1', role: 'assistant' },
  ...LINES.map(
    (line): AgUiEvent => ({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg_cyc_1', delta: line }),
  ),
  { type: 'TEXT_MESSAGE_END', messageId: 'msg_cyc_1' },
  {
    type: 'CUSTOM',
    name: 'interrupt',
    value: {
      actionId: 'act_cyc_1',
      question: 'Prepare the rollback?',
      proposal: PROPOSAL,
      contentHash: hashJson(PROPOSAL),
    },
  },
  { type: 'RUN_FINISHED', runId: 'run_cyc_1' },
];

describe('the event vocabulary', () => {
  it('is sixteen types, and names them all', () => {
    expect(AGUI_EVENT_TYPES).toHaveLength(16);
    expect(new Set(AGUI_EVENT_TYPES).size).toBe(16);
  });

  it('recognises a type it lists and refuses one it does not', () => {
    expect(isAgUiEventType('STATE_DELTA')).toBe(true);
    expect(isAgUiEventType('TOOL_CALL_START')).toBe(true);
    // Reasoning and subagent events are on AG-UI's longer list and not on this product's.
    expect(isAgUiEventType('REASONING_START')).toBe(false);
    expect(isAgUiEventType(7)).toBe(false);
  });
});

describe('decoding a stream', () => {
  const decoded = decodeAgUi(STREAM, CATALOG);

  it('reassembles the four lines in the order they arrived', () => {
    expect(decoded.lines).toEqual(LINES);
    expect(decoded.lines).toHaveLength(4);
  });

  it('applies the delta to the snapshot, including array growth', () => {
    expect(decoded.state).toEqual({
      cycleId: 'cyc_1',
      suiteRevision: 's1',
      catalog: ['Card', 'CardHeader', 'Metric', 'GateBadge'],
      report: { value: 0.4, ci95: [0.02], blocks: ['rollback-pending'] },
    });
  });

  it('reads the catalogue negotiation out of the snapshot', () => {
    expect(decoded.negotiation).toEqual({
      version: 'catalog/1',
      agreed: ['Card', 'CardHeader', 'Metric', 'GateBadge'],
      missing: [],
      complete: true,
    });
  });

  it('finds the interrupt, with the fingerprint it was sent with', () => {
    expect(decoded.interrupt?.actionId).toBe('act_cyc_1');
    expect(decoded.interrupt?.contentHash).toBe(hashJson(PROPOSAL));
  });

  it('reports no problem with the stream the producer writes', () => {
    expect(decoded.problems).toEqual([]);
  });

  it('names the run and the thread it belongs to', () => {
    expect(decoded.runId).toBe('run_cyc_1');
    expect(decoded.threadId).toBe('cycle:cyc_1');
  });

  it('reports a snapshot, a second run start, and a second finish instead of stopping at the first', () => {
    const broken: AgUiEvent[] = [
      { type: 'RUN_STARTED', runId: 'a', threadId: 't' },
      { type: 'RUN_STARTED', runId: 'b', threadId: 't' },
      { type: 'STATE_SNAPSHOT', snapshot: {} },
      { type: 'STATE_SNAPSHOT', snapshot: {} },
      { type: 'RUN_FINISHED', runId: 'a' },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    expect(decodeAgUi(broken).problems).toEqual([
      'a second RUN_STARTED for b',
      'a second STATE_SNAPSHOT; a stream has one',
      'a second RUN_FINISHED',
    ]);
  });

  it('reports a stream that ends without a finish', () => {
    const abandoned: AgUiEvent[] = [
      { type: 'RUN_STARTED', runId: 'a', threadId: 't' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
    ];
    expect(decodeAgUi(abandoned).problems).toEqual(['the stream ended without RUN_FINISHED or RUN_ERROR']);
  });

  it('reports a message the run left open, which is text a reader never saw the end of', () => {
    const unfinished: AgUiEvent[] = [
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'x' },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    expect(decodeAgUi(unfinished).problems).toEqual(['m1 was never ended']);
  });

  it('reports content and ends that do not belong to the open message', () => {
    const tangled: AgUiEvent[] = [
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm2', delta: 'x' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm3', role: 'assistant' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    expect(decodeAgUi(tangled).problems).toEqual([
      'content for m2, which is not the open message',
      'a second message while m1 is open',
      'm1 ended while m3 was open',
      'm3 was never ended',
    ]);
  });

  it('reports a delta that arrives before the snapshot it edits', () => {
    const early: AgUiEvent[] = [
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/a', value: 1 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    expect(decodeAgUi(early).problems).toEqual(['a STATE_DELTA before any STATE_SNAPSHOT']);
  });

  it('reports a second interrupt, because two approvals in one run is not a question', () => {
    const twice: AgUiEvent[] = [
      STREAM[11] as AgUiEvent,
      STREAM[11] as AgUiEvent,
    ];
    expect(decodeAgUi(twice).problems).toEqual([
      'a second interrupt in one run',
      'the stream ended without RUN_FINISHED or RUN_ERROR',
    ]);
  });

  it('reports a write into a null value through an object key and through an array slot', () => {
    const nulls: AgUiEvent[] = [
      { type: 'STATE_SNAPSHOT', snapshot: { a: null, list: [null] } },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/a/b', value: 1 }] },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/list/0/x', value: 1 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    const result = decodeAgUi(nulls);
    expect(result.problems).toEqual(['/a/b writes into a null', '/list/0/x writes into a null']);
    expect(result.state).toEqual({ a: null, list: [null] });
  });

  it('reports a patch with no path, an index that is not one, and a write into a scalar', () => {
    const patches: AgUiEvent[] = [
      { type: 'STATE_SNAPSHOT', snapshot: { a: 1, list: [1] } },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '', value: 0 }] },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/list/x', value: 0 }] },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/a/b', value: 0 }] },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/list/3', value: 9 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    const result = decodeAgUi(patches);
    expect(result.problems).toEqual([
      'a delta with no path',
      '/list/x is not an array index',
      '/a/b writes into a number',
    ]);
    expect(result.state).toEqual({ a: 1, list: [1, null, null, 9] });
  });

  it('reads an array index when the path descends through an array, in range and out of it', () => {
    const throughList: AgUiEvent[] = [
      { type: 'STATE_SNAPSHOT', snapshot: { list: [1] } },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/list/0/x', value: 0 }] },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/list/9/x', value: 0 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    const result = decodeAgUi(throughList);
    expect(result.problems).toEqual(['/list/0/x writes into a number']);
    // An index past the end is a new slot, so the container is created and padded: `add` grows an array.
    expect(result.state).toEqual({ list: [1, null, null, null, null, null, null, null, null, { x: 0 }] });
  });

  it('reports a path that descends through a scalar before it reaches the write', () => {
    const through: AgUiEvent[] = [
      { type: 'STATE_SNAPSHOT', snapshot: { a: 1 } },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/a/b/c', value: 0 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    // The message names the whole path that was attempted, not the segment that failed: the caller wrote one
    // path and has to find it in one glance.
    expect(decodeAgUi(through).problems).toEqual(['/a/b/c writes into a number']);
  });

  it('escapes a pointer segment, so a key with a slash is addressable', () => {
    const escaped: AgUiEvent[] = [
      { type: 'STATE_SNAPSHOT', snapshot: {} },
      { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/a~1b', value: 1 }] },
      { type: 'RUN_FINISHED', runId: 'a' },
    ];
    expect(decodeAgUi(escaped).state).toEqual({ 'a/b': 1 });
  });

  it('survives a snapshot that is not an object, and a catalogue that is not a list', () => {
    expect(decodeAgUi([{ type: 'STATE_SNAPSHOT', snapshot: 3 }]).negotiation).toBeNull();
    expect(
      decodeAgUi([
        { type: 'STATE_SNAPSHOT', snapshot: { catalog: [1, 'Card'] } },
      ]).negotiation,
    ).toEqual({ version: 'unknown', agreed: ['Card'], missing: [], complete: true });
  });

  it('answers a negotiation from a catalogue it was given', () => {
    const partial = decodeAgUi(
      [{ type: 'STATE_SNAPSHOT', snapshot: { catalog: ['Card'] } }],
      CATALOG,
    );
    expect(partial.negotiation?.missing).toEqual(['CardHeader', 'Metric', 'GateBadge']);
  });
});

describe('interrupts and responses', () => {
  const interrupt = {
    actionId: 'act_1',
    question: 'Prepare the rollback?',
    proposal: PROPOSAL,
    contentHash: hashJson(PROPOSAL),
  };

  it('reads an interrupt only from the custom event that carries one', () => {
    expect(interruptOf(STREAM[11] as AgUiEvent)).not.toBeNull();
    expect(interruptOf(STREAM[0] as AgUiEvent)).toBeNull();
    expect(
      interruptOf({ type: 'CUSTOM', name: 'something-else', value: { actionId: 'a' } }),
    ).toBeNull();
    expect(interruptOf({ type: 'CUSTOM', name: 'interrupt', value: 7 })).toBeNull();
    expect(
      interruptOf({ type: 'CUSTOM', name: 'interrupt', value: { actionId: 'a', question: 'q' } }),
    ).toBeNull();
    expect(
      interruptOf({
        type: 'CUSTOM',
        name: 'interrupt',
        value: { actionId: 1, question: 'q', proposal: null, contentHash: 'h' },
      }),
    ).toBeNull();
  });

  it('accepts a response that approves the content it was shown', () => {
    const response = actionResponseFor(interrupt, true);
    expect(verifyActionResponse(interrupt, response)).toEqual({ ok: true });
  });

  it('carries a note when one was written, and none when it was not', () => {
    const withNote = actionResponseFor(interrupt, false, 'needs a second reviewer');
    expect(withNote).toEqual({
      type: 'CUSTOM',
      name: 'action_response',
      value: {
        actionId: 'act_1',
        accepted: false,
        contentHash: interrupt.contentHash,
        note: 'needs a second reviewer',
      },
    });
    const without = actionResponseFor(interrupt, true);
    expect(without.type === 'CUSTOM' ? without.value : null).toEqual({
      actionId: 'act_1',
      accepted: true,
      contentHash: interrupt.contentHash,
    });
  });

  it('refuses a response that is not one', () => {
    expect(verifyActionResponse(interrupt, STREAM[0] as AgUiEvent)).toEqual({
      ok: false,
      reason: 'not an action response',
    });
    expect(
      verifyActionResponse(interrupt, { type: 'CUSTOM', name: 'action_response', value: 'yes' }),
    ).toEqual({ ok: false, reason: 'an action response carries an object' });
  });

  it('refuses a response to a different question', () => {
    const other = actionResponseFor({ ...interrupt, actionId: 'act_2' }, true);
    expect(verifyActionResponse(interrupt, other)).toEqual({
      ok: false,
      reason: 'answers act_2, not act_1',
    });
  });

  it('refuses an interrupt whose own hash does not describe its proposal', () => {
    // This is the case that makes the check worth having: a stream assembled by something other than the
    // producer can carry any proposal next to any hash, and answering it approves a question nobody asked.
    const tampered = { ...interrupt, proposal: { command: 'promote' } as Json };
    expect(verifyActionResponse(tampered, actionResponseFor(interrupt, true))).toEqual({
      ok: false,
      reason: 'the interrupt does not describe its own proposal',
    });
  });

  it('refuses a response that approves different content', () => {
    const response: AgUiEvent = {
      type: 'CUSTOM',
      name: 'action_response',
      value: { actionId: 'act_1', accepted: true, contentHash: '0000000000000000' },
    };
    expect(verifyActionResponse(interrupt, response)).toEqual({
      ok: false,
      reason: 'the response approves different content',
    });
  });
});

describe('the stream digest', () => {
  it('is the same for two streams that differ only in key order', () => {
    const a: readonly AgUiEvent[] = [{ type: 'STEP_STARTED', stepName: 'report' }];
    const b: readonly AgUiEvent[] = [{ stepName: 'report', type: 'STEP_STARTED' } as AgUiEvent];
    expect(streamDigest(a)).toBe(streamDigest(b));
  });

  it('is sixteen hex characters, so a stream can be compared by value', () => {
    expect(streamDigest(STREAM)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('the six events a tool call and a failure add', () => {
  const CALL = {
    toolCallId: 'call_1',
    toolCallName: 'microglia_recall',
    args: '{"taskType":"chart.recommend"}',
    result: '{"ids":[]}',
  };

  const toolStream: readonly AgUiEvent[] = [
    { type: 'RUN_STARTED', runId: 'run_1', threadId: 'thread_1' },
    { type: 'MESSAGES_SNAPSHOT', messages: [{ id: 'm1', role: 'user', content: 'hi' }] },
    ...toolCallEvents(CALL),
    {
      type: 'STATE_SNAPSHOT',
      snapshot: { catalog: ['Card', 'CardHeader', 'Metric', 'GateBadge'] },
    },
    { type: 'STEP_STARTED', stepName: 'recall' },
    { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/report/value', value: 0.1 }] },
    { type: 'STEP_FINISHED', stepName: 'recall' },
    { type: 'TEXT_MESSAGE_START', messageId: 'msg_1', role: 'assistant' },
    { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg_1', delta: 'root = Card(["header"])' },
    { type: 'TEXT_MESSAGE_END', messageId: 'msg_1' },
    { type: 'CUSTOM', name: 'interrupt', value: { actionId: 'a1', question: 'q', proposal: PROPOSAL, contentHash: hashJson(PROPOSAL) } },
    { type: 'RUN_FINISHED', runId: 'run_1' },
  ];

  it('writes a tool call as four events and reads it back as one call', () => {
    expect(toolCallEvents(CALL).map((event) => event.type)).toEqual([
      'TOOL_CALL_START',
      'TOOL_CALL_ARGS',
      'TOOL_CALL_END',
      'TOOL_CALL_RESULT',
    ]);
    const decoded = decodeAgUi(toolStream, CATALOG);
    expect(decoded.problems).toEqual([]);
    expect(decoded.toolCalls).toEqual([
      { toolCallId: 'call_1', toolCallName: 'microglia_recall', args: CALL.args, result: CALL.result },
    ]);
    expect(decoded.messages).toEqual([{ id: 'm1', role: 'user', content: 'hi' }]);
    expect(decoded.error).toBeNull();
  });

  it('reads fifteen types out of one success stream, and the sixteenth out of a failed one', () => {
    expect(new Set(toolStream.map((event) => event.type)).size).toBe(15);
    const failed: AgUiEvent[] = [
      { type: 'RUN_STARTED', runId: 'run_2', threadId: 'thread_2' },
      { type: 'RUN_ERROR', message: 'provider refused', code: 'rate_limit' },
    ];
    const decoded = decodeAgUi(failed);
    expect(new Set([...toolStream, ...failed].map((event) => event.type))).toEqual(new Set(AGUI_EVENT_TYPES));
    expect(decoded.problems).toEqual([]);
    expect(decoded.error).toEqual({ message: 'provider refused', code: 'rate_limit' });
    expect(decodeAgUi([failed[0] as AgUiEvent, { type: 'RUN_ERROR', message: 'aborted' }]).error).toEqual({
      message: 'aborted',
      code: null,
    });
  });

  it('concatenates argument chunks, and reports a result that arrives before the call or an end twice', () => {
    const stream: AgUiEvent[] = [
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 't' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"a":' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '1}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_RESULT', messageId: 'tool:c1', toolCallId: 'c1', content: 'ok' },
      { type: 'RUN_FINISHED', runId: 'r' },
      { type: 'TOOL_CALL_RESULT', messageId: 'tool:ghost', toolCallId: 'ghost', content: 'x' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'ghost', delta: '{}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 't' },
    ];
    const decoded = decodeAgUi(stream);
    expect(decoded.toolCalls).toEqual([
      { toolCallId: 'c1', toolCallName: 't', args: '{"a":1}', result: 'ok' },
    ]);
    expect(decoded.problems).toEqual([
      'a result for ghost, which has not started',
      'arguments for ghost, which has not started',
      'c1 ended while it was not open',
      'a second TOOL_CALL_START for c1',
    ]);
  });

  it('reports a tool call that never ended, a second messages snapshot and an error after the end', () => {
    const stream: AgUiEvent[] = [
      { type: 'MESSAGES_SNAPSHOT', messages: [] },
      { type: 'MESSAGES_SNAPSHOT', messages: [] },
      { type: 'TOOL_CALL_START', toolCallId: 'c9', toolCallName: 't' },
      { type: 'RUN_FINISHED', runId: 'r' },
      { type: 'RUN_ERROR', message: 'late' },
    ];
    const decoded = decodeAgUi(stream);
    expect(decoded.problems).toEqual([
      'a second MESSAGES_SNAPSHOT; a stream has one',
      'c9 was never ended',
      'a RUN_ERROR after the run ended',
    ]);
    // The terminal error is not recorded when it arrived after the run had already finished.
    expect(decoded.error).toBeNull();
  });
});

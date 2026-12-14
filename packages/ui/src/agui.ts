/**
 * The decoder: an ordered stream of AG-UI events back into a screen, and an answer back into a stream.
 *
 * AG-UI is a protocol with three roles — a producer writes events, a consumer draws them, and a human
 * approves a step — and this file is the consumer half for the two non-obvious edges:
 *
 *  * **events → screen.** The state arrives in two pieces (a snapshot and a delta), the text arrives in
 *    four, and the catalogue arrives inside the snapshot. A decoder that reassembled the screen by
 *    re-deriving it from the run id would be a second, weaker source of truth; this one only concatenates
 *    what was sent.
 *  * **human → events.** Approval is not a boolean. The interrupt carries a hash of the *proposal* the
 *    human was shown, and the response carries the hash back. A response whose hash does not match is
 *    refused, because the failure it prevents — approve A, execute B — is silent otherwise, and the
 *    window between showing and executing is exactly where a proposal can change.
 *
 * Ten event types, closed. AG-UI's own list is longer; the ones not here are the ones this product never
 * emits, and a decoder that accepted them would be accepting a stream from a producer it has no contract
 * with. `AGUI_EVENT_TYPES` is the same list as data, so a test can assert the count without parsing types.
 */
import { canonicalize, contentKey, hashJson } from '@agentix-e/microglia/protocol';
import type { Json } from '@agentix-e/microglia/protocol';
import { negotiate, type Catalog, type Negotiation } from './catalog.js';

export const AGUI_EVENT_TYPES = [
  'RUN_STARTED',
  'STATE_SNAPSHOT',
  'STEP_STARTED',
  'STATE_DELTA',
  'STEP_FINISHED',
  'TEXT_MESSAGE_START',
  'TEXT_MESSAGE_CONTENT',
  'TEXT_MESSAGE_END',
  'CUSTOM',
  'RUN_FINISHED',
] as const;

export type AgUiEventType = (typeof AGUI_EVENT_TYPES)[number];

export type JsonPatch = {
  readonly op: 'add' | 'replace';
  /** A JSON pointer: `/report/value`, `/lines/0`. Two levels are all this stream needs. */
  readonly path: string;
  readonly value: Json;
};

export type AgUiEvent =
  | { readonly type: 'RUN_STARTED'; readonly runId: string; readonly threadId: string }
  | { readonly type: 'STATE_SNAPSHOT'; readonly snapshot: Json }
  | { readonly type: 'STEP_STARTED'; readonly stepName: string }
  | { readonly type: 'STATE_DELTA'; readonly delta: readonly JsonPatch[] }
  | { readonly type: 'STEP_FINISHED'; readonly stepName: string }
  | {
      readonly type: 'TEXT_MESSAGE_START';
      readonly messageId: string;
      readonly role: 'assistant';
    }
  | {
      readonly type: 'TEXT_MESSAGE_CONTENT';
      readonly messageId: string;
      readonly delta: string;
    }
  | { readonly type: 'TEXT_MESSAGE_END'; readonly messageId: string }
  | { readonly type: 'CUSTOM'; readonly name: string; readonly value: Json }
  | { readonly type: 'RUN_FINISHED'; readonly runId: string };

export function isAgUiEventType(value: unknown): value is AgUiEventType {
  return typeof value === 'string' && (AGUI_EVENT_TYPES as readonly string[]).includes(value);
}

/**
 * The proposal a human is shown, and the fingerprint of it.
 *
 * `contentHash` is 64 bits of canonical JSON — the same function that hashes a receipt and a state, so a
 * host does not have two ideas of what "the same content" means.
 */
export type Interrupt = {
  readonly actionId: string;
  readonly question: string;
  readonly proposal: Json;
  readonly contentHash: string;
};

export function interruptOf(event: AgUiEvent): Interrupt | null {
  if (event.type !== 'CUSTOM' || event.name !== 'interrupt') return null;
  const value = event.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const actionId = value.actionId;
  const question = value.question;
  const proposal = value.proposal;
  const contentHash = value.contentHash;
  if (typeof actionId !== 'string' || typeof question !== 'string') return null;
  if (typeof contentHash !== 'string' || proposal === undefined) return null;
  return { actionId, question, proposal, contentHash };
}

/** The event a consumer sends back. Its only job is to be refusable. */
export function actionResponseFor(
  interrupt: Interrupt,
  accepted: boolean,
  note?: string,
): AgUiEvent {
  return {
    type: 'CUSTOM',
    name: 'action_response',
    value: {
      actionId: interrupt.actionId,
      accepted,
      contentHash: interrupt.contentHash,
      ...(note === undefined ? {} : { note }),
    },
  };
}

export type ResponseVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * Whether a response answers the interrupt that was shown.
 *
 * Three checks, and the third is the one that matters: the proposal is re-hashed here rather than trusted.
 * An interrupt whose own `contentHash` does not describe its `proposal` is a stream that was assembled by
 * something other than the producer, and answering it would be answering a question nobody asked.
 */
export function verifyActionResponse(
  interrupt: Interrupt,
  response: AgUiEvent,
): ResponseVerdict {
  if (response.type !== 'CUSTOM' || response.name !== 'action_response') {
    return { ok: false, reason: 'not an action response' };
  }
  const value = response.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'an action response carries an object' };
  }
  if (value.actionId !== interrupt.actionId) {
    return {
      ok: false,
      reason: `answers ${String(value.actionId)}, not ${interrupt.actionId}`,
    };
  }
  const recomputed = hashJson(interrupt.proposal);
  if (recomputed !== interrupt.contentHash) {
    return { ok: false, reason: 'the interrupt does not describe its own proposal' };
  }
  if (value.contentHash !== interrupt.contentHash) {
    return { ok: false, reason: 'the response approves different content' };
  }
  return { ok: true };
}

export type Decoded = {
  readonly runId: string | null;
  readonly threadId: string | null;
  readonly negotiation: Negotiation | null;
  /** Every `TEXT_MESSAGE_CONTENT` delta, in order. */
  readonly lines: readonly string[];
  readonly interrupt: Interrupt | null;
  /** The snapshot with every delta applied. `{}` when no snapshot arrived. */
  readonly state: Json;
  readonly problems: readonly string[];
};

/**
 * Reassemble a stream.
 *
 * Problems are collected rather than thrown: a decoder that stopped at the first oddity would report one
 * error per run, and the interesting failures — a delta before its snapshot, two interrupts in one run —
 * are the second and third ones.
 */
export function decodeAgUi(events: readonly AgUiEvent[], catalog?: Catalog): Decoded {
  const problems: string[] = [];
  const lines: string[] = [];
  let runId: string | null = null;
  let threadId: string | null = null;
  let negotiation: Negotiation | null = null;
  let interrupt: Interrupt | null = null;
  let state: Json = {};
  let sawSnapshot = false;
  let openMessage: string | null = null;
  let finished = false;

  for (const event of events) {
    switch (event.type) {
      case 'RUN_STARTED':
        if (runId !== null) problems.push(`a second RUN_STARTED for ${event.runId}`);
        runId = event.runId;
        threadId = event.threadId;
        break;
      case 'STATE_SNAPSHOT':
        if (sawSnapshot) problems.push('a second STATE_SNAPSHOT; a stream has one');
        state = event.snapshot;
        sawSnapshot = true;
        negotiation = negotiationIn(event.snapshot, catalog);
        break;
      case 'STATE_DELTA':
        if (!sawSnapshot) problems.push('a STATE_DELTA before any STATE_SNAPSHOT');
        for (const patch of event.delta) state = applyPatch(state, patch, problems);
        break;
      case 'STEP_STARTED':
      case 'STEP_FINISHED':
        break;
      case 'TEXT_MESSAGE_START':
        if (openMessage !== null) problems.push(`a second message while ${openMessage} is open`);
        openMessage = event.messageId;
        break;
      case 'TEXT_MESSAGE_CONTENT':
        if (openMessage !== event.messageId) {
          problems.push(`content for ${event.messageId}, which is not the open message`);
        }
        lines.push(event.delta);
        break;
      case 'TEXT_MESSAGE_END':
        if (openMessage !== event.messageId) {
          problems.push(`${event.messageId} ended while ${String(openMessage)} was open`);
        } else {
          openMessage = null;
        }
        break;
      case 'CUSTOM': {
        const interruptValue = interruptOf(event);
        if (interruptValue !== null) {
          if (interrupt !== null) problems.push('a second interrupt in one run');
          interrupt = interruptValue;
        }
        break;
      }
      case 'RUN_FINISHED':
        if (finished) problems.push('a second RUN_FINISHED');
        finished = true;
        if (openMessage !== null) problems.push(`${openMessage} was never ended`);
        break;
    }
  }
  if (!finished) problems.push('the stream ended without RUN_FINISHED');
  return { runId, threadId, negotiation, lines, interrupt, state, problems };
}

/** The negotiation a snapshot carries, if it carries one. */
function negotiationIn(snapshot: Json, catalog: Catalog | undefined): Negotiation | null {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const offered = snapshot.catalog;
  if (!Array.isArray(offered)) return null;
  const names = offered.filter((entry): entry is string => typeof entry === 'string');
  if (catalog === undefined) return { version: 'unknown', agreed: names, missing: [], complete: true };
  return negotiate(catalog, names);
}

function applyPatch(state: Json, patch: JsonPatch, problems: string[]): Json {
  const segments = patch.path.split('/').slice(1).map((segment) => decodeSegment(segment));
  if (segments.length === 0) {
    problems.push(`a delta with no path`);
    return state;
  }
  const write = (current: Json, depth: number): Json => {
    const segment = segments[depth] as string;
    if (depth === segments.length - 1) {
      return setKey(current, segment, patch.value, problems, patch);
    }
    // `add` creates the container it needs. Without this a delta could only fill a shape the snapshot
    // already declared, and every new field would need a snapshot change — which is the opposite of what a
    // delta is for. The container's kind is read from the next segment: digits mean an array, anything else
    // an object, which is the one inference JSON pointers leave available.
    // `depth < segments.length - 1` here, so there is always a segment below this one to read the kind from.
    const child = hasKey(current, segment)
      ? readKey(current, segment)
      : emptyFor(segments[depth + 1] as string);
    return setKey(current, segment, write(child, depth + 1), problems, patch);
  };
  return write(state, 0);
}

const INDEX = /^(0|[1-9][0-9]*)$/;

/** The container a missing segment needs, read from the segment below it. */
function emptyFor(segment: string): Json {
  return INDEX.test(segment) ? [] : {};
}

function hasKey(current: Json, key: string): boolean {
  if (Array.isArray(current)) {
    return INDEX.test(key) && Number(key) < current.length;
  }
  if (current === null || typeof current !== 'object') return false;
  return Object.hasOwn(current, key);
}

function decodeSegment(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function readKey(current: Json, key: string): Json {
  if (Array.isArray(current)) return current[Number(key)] ?? null;
  if (current === null || typeof current !== 'object') return null;
  return current[key] ?? null;
}

function setKey(
  current: Json,
  key: string,
  value: Json,
  problems: string[],
  patch: JsonPatch,
): Json {
  if (Array.isArray(current)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0) {
      problems.push(`${patch.path} is not an array index`);
      return current;
    }
    const copy = [...current];
    while (copy.length < index) copy.push(null);
    copy[index] = value;
    return copy;
  }
  if (current !== null && typeof current === 'object') {
    return { ...current, [key]: value };
  }
  problems.push(`${patch.path} writes into a ${current === null ? 'null' : typeof current}`);
  return current;
}

/** A stream as one string, for an assertion that the wire changed nothing. */
export function streamDigest(events: readonly AgUiEvent[]): string {
  return contentKey(canonicalize(events as unknown as Json));
}

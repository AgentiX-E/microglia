/**
 * Rebuilding the state from the log, and refusing a log that does not rebuild.
 *
 * Every event carries two hashes: the state it produced and the effects it asked for. Replay recomputes
 * both and compares. That turns "the log is complete" from an assertion into arithmetic — a truncated
 * log fails on the gap, a reordered log fails on the first state hash, and an edited one fails on the
 * hash of the event it was edited in.
 *
 * The check is worth its two hashes because of the failure it catches: a store that writes rows but
 * drops the occasional event looks healthy for months, and the state it serves is a state that no
 * sequence of commands ever produced.
 */
import { MicrogliaError, hashJson } from '../protocol/index.js';
import type { Json } from '../protocol/index.js';
import type { ControlPlaneStore, StoreEvent } from '../store/port.js';
import { commandOf, parseEvent, type ControlEvent } from './events.js';
import { transition, type Effect } from './core.js';
import { EMPTY_STATE, type ControlState } from './state.js';

export type Replay = {
  readonly state: ControlState;
  readonly events: readonly ControlEvent[];
};

const jsonOf = (value: unknown): Json => value as Json;

/**
 * Fold a log into a state.
 *
 * `into` exists so that a caller can replay a suffix onto a state it already holds; the default is the
 * empty state, which is what a cold start is.
 */
export function fold(events: readonly ControlEvent[], into: ControlState = EMPTY_STATE): ControlState {
  let state = into;
  for (const event of events) {
    if (event.seq !== state.seq + 1) {
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} cannot follow seq ${state.seq}`,
        { seq: event.seq, expected: state.seq + 1 },
      );
    }
    const command = commandOf(event);
    if (command.kind !== event.topic) {
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `event ${event.seq} is logged as ${event.topic} but carries a ${command.kind}`,
        { seq: event.seq },
      );
    }
    const applied = transition(state, command, { at: event.at });
    verify(event, applied, nonEventEffects(applied.effects));
    state = applied.state;
  }
  return state;
}

function verify(
  event: ControlEvent,
  applied: { readonly state: ControlState },
  effects: readonly Effect[],
): void {
  const stateHash = hashJson(jsonOf(applied.state));
  if (stateHash !== event.stateHash) {
    throw new MicrogliaError(
      'MG_E_STORE_CORRUPT',
      `event ${event.seq} replays to state ${stateHash}, but the log claims ${event.stateHash}`,
      { seq: event.seq, expected: event.stateHash, actual: stateHash },
    );
  }
  const effectHash = hashJson(jsonOf(effects));
  if (effectHash !== event.effectHash) {
    throw new MicrogliaError(
      'MG_E_STORE_CORRUPT',
      `event ${event.seq} replays to effects ${effectHash}, but the log claims ${event.effectHash}`,
      { seq: event.seq, expected: event.effectHash, actual: effectHash },
    );
  }
}

const nonEventEffects = (effects: readonly Effect[]): readonly Effect[] =>
  effects.filter((effect) => effect.type !== 'event');

/** Read a store's log and rebuild the state it describes. */
export async function rehydrate(store: ControlPlaneStore): Promise<Replay> {
  const stored: readonly StoreEvent[] = await store.listEvents();
  const events = stored.map(parseEvent);
  return { state: fold(events), events };
}

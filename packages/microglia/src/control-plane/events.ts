/**
 * The control plane's event envelope, and the reader that refuses one it cannot replay.
 *
 * `topic` is narrowed from `string` to `CommandKind` here rather than in the port, because the port must
 * be implementable without importing the thing that uses it. The narrowing is checked at the boundary:
 * a log line naming a command this build does not implement is refused with `MG_E_STORE_CORRUPT`
 * instead of being replayed with whatever fields it happens to carry.
 */
import { MicrogliaError } from '../protocol/index.js';
import type { StoreEvent } from '../store/port.js';
import { isCommandKind, parseCommand, type Command, type CommandKind } from './commands.js';

export type ControlEvent = StoreEvent & { readonly topic: CommandKind };

/** The command an event logged, normalised. The payload is the only copy; there is no second field. */
export function commandOf(event: ControlEvent): Command {
  return parseCommand(event.payload);
}

/** Narrow a stored envelope, refusing one that names a command this build cannot apply. */
export function parseEvent(event: StoreEvent): ControlEvent {
  if (!isCommandKind(event.topic)) {
    throw new MicrogliaError(
      'MG_E_STORE_CORRUPT',
      `event ${event.seq} names an unknown command: ${event.topic}`,
      { seq: event.seq },
    );
  }
  parseCommand(event.payload);
  return event as ControlEvent;
}

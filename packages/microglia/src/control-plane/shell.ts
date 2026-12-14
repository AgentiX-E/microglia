/**
 * The imperative shell around the pure core.
 *
 * The core decides; this applies. Everything impure in a control plane is here — the clock, the store,
 * the queue that keeps two commands from interleaving — and nothing here decides anything. The split is
 * what makes the core testable without a clock and the shell replaceable without retesting the rules.
 *
 * One command is one transaction. A `put` that fails half way leaves neither rows nor an event, because
 * a state that is ahead of its log is a state the log cannot explain, and the repair for that is a
 * restore rather than a replay.
 */
import type { Json } from '../protocol/index.js';
import type { ControlPlaneStore } from '../store/port.js';
import type { CommandInput } from './commands.js';
import type { GateEmission } from './core.js';
import { transition, type Effect } from './core.js';
import { rehydrate as rehydrateStore, type Replay } from './rehydrate.js';
import { EMPTY_STATE, type ControlState } from './state.js';

export type ControlPlaneReceipt = {
  /** The command's own answer: the identity it created, the verdict it reached, the score it derived. */
  readonly result: Json;
  /** The state after the command, as the log records it. */
  readonly stateHash: string;
  /** The effects the command asked for, as the log records them. */
  readonly effectHash: string;
  /** Gates raised by this command, in emission order. The caller must not have to ask for these. */
  readonly gates: readonly GateEmission[];
};

export type ControlPlane = {
  /** The current state. A snapshot, not a reference: a caller may hold it across an await. */
  readonly state: () => ControlState;
  readonly apply: (command: CommandInput) => Promise<ControlPlaneReceipt>;
  readonly rehydrate: () => Promise<Replay>;
  readonly close: () => Promise<void>;
};

export type ControlPlaneOptions = {
  readonly store: ControlPlaneStore;
  /**
   * Milliseconds since the epoch. Required rather than defaulted to `Date.now`: this module is part of
   * `./control-plane`, whose source is scanned for the seven symbols that would make a command mean
   * something different on the next run, and a default here would be the one expression the scan finds.
   * A caller writes `clock: () => Date.now()` once and owns the decision.
   */
  readonly clock: () => number;
};

/** Apply an effect list in one transaction, and hand the gates back to the caller. */
export async function applyEffects(
  store: ControlPlaneStore,
  effects: readonly Effect[],
): Promise<readonly GateEmission[]> {
  const gates: GateEmission[] = [];
  let event: Extract<Effect, { type: 'event' }> | undefined;
  for (const effect of effects) {
    if (effect.type === 'gate') gates.push(effect.gate);
    if (effect.type === 'event') event = effect;
  }
  await store.transaction(async (tx) => {
    for (const effect of effects) {
      if (effect.type === 'store.put') {
        await tx.put(effect.table, effect.key, effect.value, { tags: [...effect.tags] });
      }
      if (effect.type === 'store.del') {
        await tx.del(effect.table, effect.key);
      }
    }
    // The event is appended inside the same transaction, and last: a log line for a command whose rows
    // were refused would be a claim the store cannot honour.
    if (event !== undefined) await tx.appendEvent(event.event);
  });
  return gates;
}

/**
 * Open a control plane over a store.
 *
 * `apply` is serialised: two commands that arrive together must not both read the same `seq`, and a
 * queue is the only place that can be enforced without a lock the store may not have. The queue is a
 * promise chain rather than a lock object because a rejection must not poison it — a failed command
 * leaves the plane usable, which is the whole point of failing without writing.
 */
export function createControlPlane(options: ControlPlaneOptions): ControlPlane {
  const store = options.store;
  const clock = options.clock;
  let state: ControlState = EMPTY_STATE;
  let queue: Promise<unknown> = Promise.resolve();

  const serialise = <T>(fn: () => Promise<T>): Promise<T> => {
    const result = queue.then(fn);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  return {
    state: () => state,
    apply: (command) =>
      serialise(async () => {
        const applied = transition(state, command, { at: clock() });
        const gates = await applyEffects(store, applied.effects);
        state = applied.state;
        const event = applied.effects[applied.effects.length - 1] as Extract<Effect, { type: 'event' }>;

        return {
          result: applied.result,
          stateHash: event.event.stateHash,
          effectHash: event.event.effectHash,
          gates,
        };
      }),
    rehydrate: () =>
      serialise(async () => {
        const replay = await rehydrateStore(store);
        state = replay.state;
        return replay;
      }),
    close: () => store.close(),
  };
}

/**
 * `serverMatchesSdk`: the check that the HTTP face and the library are one implementation.
 *
 * ## Why "the same receipt" is not enough
 *
 * A host mounts this router so that its other services can ask the flywheel questions. The failure that
 * motivates this module is quiet: the route works, the fields are there, and one of them is `undefined`
 * after a JSON round trip because the serialiser dropped it, or the numbers arrive as strings because a
 * column was `bigint`. A field-by-field comparison passes all three.
 *
 * So the comparison is on **bytes**: `JSON.stringify(receipt)` from a plane driven directly, against the
 * response body from a plane driven through the router. Two planes, not one — a command applied twice to
 * the same plane produces a different state hash the second time, which would make the check compare a
 * receipt to its own sequel.
 *
 * Three further claims come with it, because a byte match on receipts alone would be satisfied by two
 * implementations that agree on every *answer* and disagree on the state they leave behind:
 *
 *  - the two planes end on the same `stateHash`;
 *  - replaying each plane's log reproduces that state, so the log is not merely equal but sufficient;
 *  - the effect census of the command sequence is the one the design claims, counted rather than quoted.
 *
 * `verifyParity` is exported because a host that wraps its own transport — a queue, a gRPC gateway, a
 * serverless handler — has the same question to answer about its wrapper.
 */
import { hashJson } from '@agentix-e/microglia/protocol';
import { EMPTY_STATE, createControlPlane, transition } from '@agentix-e/microglia/control-plane';
import { MemoryStore } from '@agentix-e/microglia/store';
import { createControlRouter } from './surface.js';
import type { Json } from '@agentix-e/microglia';
import type {
  CommandInput,
  ControlPlane,
  EffectKind,
} from '@agentix-e/microglia/control-plane';

/** The command sequence to run. `seed` is state that existed before the window; only `commands` are counted. */
export type ParityScript = {
  readonly clock: number;
  readonly seed: readonly CommandInput[];
  readonly commands: readonly CommandInput[];
};

export type ParityMismatch = {
  readonly index: number;
  readonly kind: string;
  /** What the router answered, truncated: enough to recognise, short enough to print. */
  readonly served: string;
  readonly direct: string;
};

export type ParityReport = {
  readonly schema: 'microglia/r304/server-parity/1';
  readonly note: string;
  readonly commands: { readonly seeded: number; readonly counted: number };
  readonly receipts: {
    readonly compared: number;
    readonly identical_bytes: number;
    /**
     * How large the compared bodies were.
     *
     * A 13/13 is only interesting if the thirteen are not empty: a router that answered `{}` to every
     * command would match a plane that did the same, and the reading would be true and worthless. The
     * smallest body is the number that rules that out.
     */
    readonly bytes: { readonly min: number; readonly max: number; readonly total: number };
    readonly mismatches: readonly ParityMismatch[];
  };
  readonly effects: Readonly<Record<EffectKind, number>>;
  readonly state: {
    readonly direct: string;
    readonly served: string;
    readonly equal: boolean;
    readonly replay_equal: boolean;
  };
  readonly serverMatchesSdk: boolean;
  readonly cost: { readonly model_calls: number; readonly cny: number };
};

export type VerifyOptions = {
  readonly script: ParityScript;
  /**
   * Defaults to an in-memory plane on the script's clock. Injected so a host can check its own, and
   * allowed to be asynchronous because a real store is opened, not constructed.
   */
  readonly makePlane?: () => ControlPlane | Promise<ControlPlane>;
};

/**
 * Run the script twice — once through the router, once through the plane — and compare.
 *
 * The two planes share the script's constant clock rather than a counter: a receipt contains the state
 * hash, which contains the clock reading, so two planes that read the clock at different instants could
 * disagree for a reason that has nothing to do with the wire.
 */
export async function verifyParity(options: VerifyOptions): Promise<ParityReport> {
  const script = options.script;
  // The default plane: in memory, on the script's clock, and a fresh one per call so that nothing the
  // first run wrote can be read by the second.
  const makePlane =
    options.makePlane ??
    ((): ControlPlane => createControlPlane({ store: new MemoryStore(), clock: () => script.clock }));
  const direct = await makePlane();
  const served = await makePlane();
  const app = createControlRouter({ plane: served });

  const send = async (command: CommandInput): Promise<string> => {
    const response = await app.fetch(
      new Request('http://control.test/commands', {
        method: 'POST',
        body: JSON.stringify(command),
        headers: { 'content-type': 'application/json' },
      }),
    );
    const text = await response.text();
    if (response.status !== 200) {
      throw new Error(`the router refused ${command.kind} with ${String(response.status)}: ${text}`);
    }
    return text;
  };

  // The window opens after the seed, on both planes, so the comparison starts from the same state.
  for (const command of script.seed) {
    await direct.apply(command);
    await send(command);
  }

  const mismatches: ParityMismatch[] = [];
  const sizes: number[] = [];
  let identical = 0;
  for (const [index, command] of script.commands.entries()) {
    const receipt = JSON.stringify(await direct.apply(command));
    const text = await send(command);
    sizes.push(new TextEncoder().encode(receipt).length);
    if (text === receipt) {
      identical += 1;
    } else {
      mismatches.push({
        index,
        kind: command.kind,
        served: text.slice(0, 240),
        direct: receipt.slice(0, 240),
      });
    }
  }

  const effects = census(script);
  // An empty script would make `min` the identity of `Math.min`, and `Infinity` serialises to `null`.
  const bytes =
    sizes.length === 0
      ? { min: 0, max: 0, total: 0 }
      : {
          min: sizes.reduce((low, size) => Math.min(low, size), Number.POSITIVE_INFINITY),
          max: sizes.reduce((high, size) => Math.max(high, size), 0),
          total: sizes.reduce((sum, size) => sum + size, 0),
        };
  const directState = hashJson(direct.state() as unknown as Json);
  const servedState = hashJson(served.state() as unknown as Json);
  const [directReplay, servedReplay] = await Promise.all([direct.rehydrate(), served.rehydrate()]);
  const replayEqual =
    hashJson(directReplay.state as unknown as Json) === directState &&
    hashJson(servedReplay.state as unknown as Json) === servedState;

  return {
    schema: 'microglia/r304/server-parity/1',
    note:
      'two planes on one constant clock: the receipt bytes of a command applied directly against the ' +
      'response body of the same command sent through the router. The effect census is counted by folding ' +
      'the script through the pure transition, not quoted from a document.',
    commands: { seeded: script.seed.length, counted: script.commands.length },
    receipts: {
      compared: script.commands.length,
      identical_bytes: identical,
      bytes,
      mismatches,
    },
    effects,
    state: { direct: directState, served: servedState, equal: directState === servedState, replay_equal: replayEqual },
    // `compared > 0` is not decoration. A script with no commands would compare nothing and agree about
    // all of it, and "nothing disagreed" is the shape every vacuous check has; a parity claim needs at
    // least one command to be a claim about.
    serverMatchesSdk:
      script.commands.length > 0 && mismatches.length === 0 && directState === servedState && replayEqual,
    cost: { model_calls: 0, cny: 0 },
  };
}

/** How the effect census is counted: fold the script, tally each effect by kind. */
function census(script: ParityScript): Record<EffectKind, number> {
  let state = EMPTY_STATE;
  for (const command of script.seed) {
    state = transition(state, command, { at: script.clock }).state;
  }
  const counts: Record<EffectKind, number> = { 'store.put': 0, 'store.del': 0, event: 0, gate: 0 };
  for (const command of script.commands) {
    const applied = transition(state, command, { at: script.clock });
    for (const effect of applied.effects) counts[effect.type] += 1;
    state = applied.state;
  }
  return counts;
}

/**
 * The held arm: one pack, served for the whole phase.
 *
 * ## Why it is called `held` and not `frozen`
 *
 * This repository already says "the frozen store" about a different thing: the learn half's store, which
 * stops learning while the evaluation phase runs (`Tau2Raw.test`'s own comment). Two meanings of one word
 * in one lane is how a reader ends up comparing the wrong two arms, so the thing this file does — hold one
 * *answer* — is named for the answer.
 *
 * ## Why this arm exists
 *
 * Every τ² arm this project has published compares a wrapper served by a store against τ²'s own agent,
 * and the diff between those two objects is large: the store's knowledge, the wrapper's prompt, the
 * `<rules>` block, the tool-name guard, the recall call. R93 measured that diff at −2.50pp and could not
 * read it, and R101 bought the `scaffold` arm — the same wrapper over an empty store — to remove the
 * wrapper from it. What remained after both is still two things:
 *
 *  - **what the store knows** (`scaffold` → `memory` says what knowledge is worth), and
 *  - **when it says it** (`memory` re-ranks on every request; nothing yet measures an arm that does not).
 *
 * The second half is the one the product's claim rests on. "Which knowledge is served at which moment"
 * is microglia's decision procedure, and an arm whose pack is fixed has the knowledge and not the
 * decision. If `memory` beats `held`, the decision is worth something; if it does not, the cost of
 * choosing per turn is being paid for nothing, which is a reading this repository has never taken.
 *
 * ## What "held" is, exactly
 *
 * The first request is answered by the live host — the same recall, the same store, the same knobs —
 * and that answer is replayed for every request after it. Not a summary of the store, not "all items
 * rendered": those two would move the *content* as well, and an arm that moves two things measures
 * neither. One retrieval, held. A host that injects a memory block it computed once at session start is
 * the shape this reproduces, and that shape is the industry default.
 *
 * ## Three decisions, each a way this could have been about something else
 *
 *  1. **An empty first answer is held too.** The obvious alternative — re-ask when the pack is empty —
 *     makes the arm live again exactly on the requests where a store has least to say, which is where
 *     the difference between ranking and replaying is largest. Held means held, including silence.
 *  2. **A failed first call holds nothing.** The facade turns a throw into a 500 and the agent
 *     continues with no pack; caching that would convert a transient provider or socket failure into a
 *     permanent empty memory for the phase. The retry is deliberate and its cost is a second call.
 *  3. **The census counts requests, not answers.** `asked` is how many times the host was consulted and
 *     `replayed` how many answers came from the snapshot; `asked + replayed` is every request the facade
 *     saw. A phase reading `asked = 1, replayed = 74` is the arm working; one reading `asked = 75` is a
 *     dispatch that forgot the variable, and those two must never print the same sentence.
 */
import type { FacadeRecall } from './tau2-facade.js';

/** What the held arm did: one retrieval, then replays. */
export type HeldCensus = {
  /** Requests that reached the host. One, on any phase longer than nothing. */
  readonly asked: number;
  /** Requests answered from the snapshot instead. */
  readonly replayed: number;
  /** The snapshot's rendered length, in characters: the block every request carried. */
  readonly renderedChars: number;
};

export type HeldServe = {
  /** The facade callback, with the first answer held. */
  readonly recall: FacadeRecall;
  /** The census, as of now. Read at the end of the phase, when every request has been made. */
  readonly census: () => HeldCensus;
};

/** One facade answer: the block, and the census the host chose to send with it. */
type Answer = Awaited<ReturnType<FacadeRecall>>;

export function holdServe(recall: FacadeRecall): HeldServe {
  // `undefined` means "not yet", which is a different state from "the answer was empty": the empty
  // answer is an answer. A sentinel object would have been the third representation of absent here.
  let held: Answer | undefined;
  let asked = 0;
  let replayed = 0;

  const serve: FacadeRecall = async (input) => {
    if (held !== undefined) {
      replayed += 1;
      // A copy rather than the stored object: the facade serialises what it is given, and a caller that
      // replaced a field on the way out would edit the snapshot for every request after it.
      return { ...held };
    }
    // Not counted until it answers: a throw is a request the host did not answer, and counting it would
    // make `asked + replayed` disagree with the requests the facade received on exactly the phases whose
    // log a reader needs it to agree with.
    const answer = await recall(input);
    asked += 1;
    held = { ...answer };
    return answer;
  };

  return {
    recall: serve,
    census: () => ({
      asked,
      replayed,
      renderedChars: held === undefined ? 0 : held.rendered.length,
    }),
  };
}

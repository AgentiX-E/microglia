/**
 * Which store a dispatch is served from, and the three shapes that are refused.
 *
 * A store arrives one of two ways: it is **built** (the learn half runs, the distiller writes, the passes
 * run) or it is **restored** from a snapshot. The second way exists because a build is sampled: R308 ran
 * one grid twice from the same pinned list and the two stores came back 16 against 17 items, moving
 * `memory − held` by five points. A grid whose treatment is "one identical store, served two ways" has to
 * *have* one identical store, and the only way to have one is to stop building it twice.
 *
 * This module is the decision, separated from the driver so it can be tested without a τ² checkout, a
 * provider or an episode — the same reason `tau2-arm-kind.ts` exists. Its three refusals are the shapes in
 * which a dispatch would describe two different experiments at once:
 *
 *  - **read and write.** A dispatch that restores a store and also writes one is not describable: the file
 *    it writes is not the file it read, so which store its arms were served is a question about ordering
 *    that no reader of the artefact could answer.
 *  - **read and pin.** A pin rebuilds the learn half from a list of failures. A restore does not build a
 *    learn half at all, so a pin beside it is a variable that changed nothing — and a variable that changed
 *    nothing is worse than an absent one, because the next reader credits it with the result.
 *  - **read and a pass.** The recurrence pass and the support floor both *rewrite* the store they are
 *    given. Restoring a snapshot and then folding its items together is a third store: not the one the
 *    other arm was served, and not the one the writer measured. A dispatch that wants a pass wants to
 *    build, and the pin/snapshot pair is what makes that build reproducible.
 *
 * Everything else is allowed, including a write with a pin (that is how a snapshot is produced) and a
 * write with a pass (that is how the committed store was produced).
 */

export type StoreSourceInput = {
  /** `TAU_STORE_FILE`: the snapshot to be served from. Absent is how a shell passes an unset variable. */
  readonly storeFile?: string;
  /** `TAU_STORE_WRITE`: where a built store is written for a later arm to be served from. */
  readonly storeWrite?: string;
  /** `TAU_PIN_FILE`: the list the learn half is rebuilt from, when it is rebuilt. */
  readonly pinFile?: string;
  /** Whether this dispatch runs the recurrence pass. */
  readonly consolidates: boolean;
  /** Whether this dispatch applies the support floor, which retires items. */
  readonly supportFloor: boolean;
  /**
   * Whether this dispatch declared its store empty (`TAU_SCAFFOLD=empty-pack`).
   *
   * A declared-empty arm is the control for *having* a store, so restoring one would hand the control the
   * treatment's store and label it the control. The two are contradictory descriptions of one run.
   */
  readonly declaresEmptyStore?: boolean;
};

export type StoreSource = {
  /** Empty when the store is built rather than restored. */
  readonly read: string;
  /** Empty when the store is not written out. */
  readonly write: string;
};

function nonEmpty(value: string | undefined): string {
  return (value ?? '').trim();
}

/**
 * Resolve the dispatch's store source, refusing a shape that names two experiments.
 *
 * Throws rather than returning a refusal value: every caller is a run whose next step is a paid episode,
 * and a run that continued past this with a store it could not describe would produce a number, not a
 * measurement.
 */
export function storeSourceOf(input: StoreSourceInput): StoreSource {
  const read = nonEmpty(input.storeFile);
  const write = nonEmpty(input.storeWrite);
  const pin = nonEmpty(input.pinFile);

  if (read !== '' && write !== '') {
    throw new Error(
      `TAU_STORE_FILE and TAU_STORE_WRITE are both set ('${read}', '${write}'): a dispatch that restores a ` +
        'store and also writes one is describing two stores, and which of them its arms were served is not ' +
        'recorded anywhere the artefact can be read against',
    );
  }
  if (read !== '' && input.declaresEmptyStore === true) {
    throw new Error(
      `TAU_STORE_FILE ('${read}') on a declared-empty arm: the arm is the control for having a store, so ` +
        'restoring one would hand the control the treatment and keep the label',
    );
  }
  if (read !== '') {
    if (pin !== '') {
      throw new Error(
        `TAU_STORE_FILE ('${read}') with TAU_PIN_FILE ('${pin}'): a restored store has no learn half, so the ` +
          'pin changed nothing on this dispatch — unset it rather than leave a variable that will be credited ' +
          'with the result',
      );
    }
    if (input.consolidates) {
      throw new Error(
        'TAU_STORE_FILE with a recurrence pass: the pass rewrites the store it is given, so a restored store ' +
          'plus a pass is a third store — neither the one the other arm was served nor the one the writer ' +
          'measured',
      );
    }
    if (input.supportFloor) {
      throw new Error(
        'TAU_STORE_FILE with a support floor: the floor retires items, so a restored store plus a floor is a ' +
          'subset of the snapshot under a name that says it is the snapshot',
      );
    }
  }
  return { read, write };
}

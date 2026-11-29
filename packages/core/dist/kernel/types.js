/**
 * Public type surface for Microglia.
 *
 * The schema strings are literal versions rather than free-form metadata: a
 * persisted event is read by a future version of this library, and a version
 * that cannot name the shape it is reading cannot migrate it. Bumping a schema
 * string is therefore a breaking change with an explicit migration.
 */
export const TIER_RANK = {
    'user-text': 0,
    'structured-edit': 1,
    outcome: 2,
    'host-asserted': 3,
};
/** The five ways a pack comes back empty. */
export const SPEAK_SILENCES = [
    /** The store returned no candidate at all. */
    'nothing-matched',
    /** Every candidate covered too little of the question to be shown. */
    'nothing-covered',
    /** Every candidate had been observed fewer times than the corroboration floor requires. */
    'nothing-corroborated',
    /** The host asked for no room (`limit` 0), so nothing could be carried. */
    'nothing-selected',
    /** The ranking had two top answers and no reason to prefer either. */
    'no-leader',
];
export const SHAPE_MODES = ['per-failure', 'collapse'];
//# sourceMappingURL=types.js.map
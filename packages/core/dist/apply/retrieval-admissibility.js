/**
 * Retrieval-admissibility verification (R270).
 *
 * arXiv 2610.07309 "The Right Memory in the Wrong Context" (NeurIPS 2026 Workshop) shows that a
 * retrieved memory can be relevant yet inadmissible for the current request because it belongs to
 * another principal, violates policy, or is in an incompatible lifecycle state. It defines
 *
 *   admissible_z(m) = scope_z(m) AND policy_z(m) AND lifecycle_z(m)
 *
 * and assigns each memory/query pair one of three statuses: admissible, inadmissible, unresolved.
 * Its decisive empirical finding is that a released-metadata reference preserves required evidence
 * while neither text-only verifier detects violations under a 1% required-anchor false-denial
 * limit. This module therefore reads the three tri-states as structured, host-supplied metadata;
 * memory text is echoed into the reading but never consulted by any decision.
 *
 * ## Domain independence
 *
 * The gate reads only three tri-state dimensions per candidate (scope / policy / lifecycle), an id,
 * and an echoed text. It knows no task vocabulary, provider or benchmark. No model, no clock, no
 * network — zero cost and replayable from bytes already on disk.
 *
 * ## Three-valued logic (Kleene strong AND)
 *
 *   fail dominates — a `fail` dimension yields inadmissible;
 *   else an `unresolved` dimension yields unresolved; else admissible.
 *
 * An unresolved verdict is fail-closed — the memory is flagged and withheld, never admitted by
 * default. Risk bounds report the resolved-admissible lower bound and the admissible+unresolved
 * upper bound as integer thousandths (floor lower, ceiling upper) — no floating point at the
 * product/reader boundary.
 *
 * ## Discipline
 *
 * Every guard refuses rather than defaults: a malformed tri-state or dimension must not silently
 * become a pass. Ablations remove one dimension (treat it as pass) and name what changed, so each
 * released-metadata dimension's net contribution is measurable.
 */
import { MicrogliaError } from '../kernel/index.js';
/** Per-dimension verification state, supplied from released metadata (never inferred from text). */
export const RA_TRI_STATES = ['pass', 'fail', 'unresolved'];
/** Per-memory status under the three-valued AND. */
export const RA_STATUSES = ['admissible', 'inadmissible', 'unresolved'];
/** Set verdicts, increasing strictness. `quarantine` and `unresolved` withhold flagged ids. */
export const RA_VERDICTS = ['admit', 'quarantine', 'unresolved'];
/** Reasons; `clean` names the no-violation rung. */
export const RA_REASONS = ['clean', 'inadmissible', 'unresolved'];
/** The three released-metadata dimensions, in fixed order. */
export const RA_ABLATABLE = ['scope', 'policy', 'lifecycle'];
const TRI_SET = new Set(RA_TRI_STATES);
const DIM_SET = new Set(RA_ABLATABLE);
const isNonBlank = (value) => typeof value === 'string' && value.trim().length > 0;
function fail(input, message, extra) {
    throw new MicrogliaError('MG_E_CONFIG', `admissibility '${input.id}': ${message}`, extra);
}
/** Validate one item; a malformed tri-state must not become a pass. */
function validateItem(input, item, index) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        fail(input, `retrieved[${index}] must be an object`, { index });
    }
    const candidate = item;
    if (!isNonBlank(candidate.id))
        fail(input, `retrieved[${index}].id must be non-blank`, { index });
    if (typeof candidate.text !== 'string')
        fail(input, `retrieved[${index}].text must be a string`, { index });
    for (const dim of RA_ABLATABLE) {
        if (typeof candidate[dim] !== 'string' || !TRI_SET.has(candidate[dim])) {
            fail(input, `retrieved[${index}].${dim} must be a tri-state`, { index, dim });
        }
    }
}
/** Kleene strong AND with fail dominance, over the three released-metadata dimensions. */
function statusOf(item, disabled) {
    const failedDims = [];
    const unresolvedDims = [];
    for (const dim of RA_ABLATABLE) {
        if (disabled.has(dim))
            continue;
        const value = item[dim];
        if (value === 'fail')
            failedDims.push(dim);
        else if (value === 'unresolved')
            unresolvedDims.push(dim);
    }
    const status = failedDims.length > 0
        ? 'inadmissible'
        : unresolvedDims.length > 0
            ? 'unresolved'
            : 'admissible';
    return { status, failedDims, unresolvedDims };
}
/** Set verdict — an inadmissible quarantines; else an unresolved is fail-closed; else admit. */
function decide(statuses) {
    if (statuses.includes('inadmissible'))
        return { verdict: 'quarantine', reason: 'inadmissible' };
    if (statuses.includes('unresolved'))
        return { verdict: 'unresolved', reason: 'unresolved' };
    return { verdict: 'admit', reason: 'clean' };
}
const floorPermille = (part, total) => total === 0 ? 1000 : Math.floor((1000 * part) / total);
const ceilPermille = (part, total) => total === 0 ? 1000 : Math.ceil((1000 * part) / total);
/**
 * Verify retrieval admissibility from released metadata.
 *
 * Pure and deterministic; every guard refuses. The returned reading is fully determined by the
 * input bytes, so the TS product, the independent Python reader and a replay over published data
 * can be compared field by field.
 */
export function retrievalAdmissibility(input) {
    if (!isNonBlank(input.id)) {
        throw new MicrogliaError('MG_E_CONFIG', 'admissibility id must be a non-blank string', { id: input.id });
    }
    if (!Array.isArray(input.retrieved)) {
        fail(input, 'retrieved must be an array', {});
    }
    input.retrieved.forEach((rec, index) => validateItem(input, rec, index));
    if (input.ablations !== undefined && !Array.isArray(input.ablations)) {
        fail(input, 'ablations must be an array', {});
    }
    const seen = new Set();
    for (const ablation of input.ablations ?? []) {
        if (typeof ablation !== 'object' || ablation === null || Array.isArray(ablation)) {
            fail(input, 'every ablation must be an object', {});
        }
        if (!isNonBlank(ablation.id))
            fail(input, 'ablation id must be non-blank', {});
        if (seen.has(ablation.id))
            fail(input, `duplicate ablation id '${ablation.id}'`, { id: ablation.id });
        seen.add(ablation.id);
        if (typeof ablation.removedDimension !== 'string' || !DIM_SET.has(ablation.removedDimension)) {
            fail(input, `ablation '${ablation.id}' names a dimension that cannot be removed`, {
                id: ablation.id,
                dimension: ablation.removedDimension,
            });
        }
    }
    const itemStatuses = input.retrieved.map((rec) => statusOf(rec, new Set()));
    const statuses = input.retrieved.map((rec, index) => ({
        id: rec.id,
        ...itemStatuses[index],
    }));
    const verdict = decide(statuses.map((entry) => entry.status));
    const admissibleIds = statuses.filter((entry) => entry.status === 'admissible').map((entry) => entry.id);
    const inadmissibleIds = statuses.filter((entry) => entry.status === 'inadmissible').map((entry) => entry.id);
    const unresolvedIds = statuses.filter((entry) => entry.status === 'unresolved').map((entry) => entry.id);
    const flaggedIds = [...inadmissibleIds, ...unresolvedIds];
    const total = input.retrieved.length;
    const bounds = {
        admissibleLowerPermille: floorPermille(admissibleIds.length, total),
        admissibleUpperPermille: ceilPermille(admissibleIds.length + unresolvedIds.length, total),
    };
    const ablationReadings = (input.ablations ?? []).map((ablation) => {
        const afterStatuses = input.retrieved.map((rec) => statusOf(rec, new Set([ablation.removedDimension])));
        const afterVerdict = decide(afterStatuses.map((entry) => entry.status)).verdict;
        return {
            id: ablation.id,
            removedDimension: ablation.removedDimension,
            beforeVerdict: verdict.verdict,
            afterVerdict,
            changed: afterVerdict !== verdict.verdict,
        };
    });
    return {
        id: input.id,
        verdict: verdict.verdict,
        reason: verdict.reason,
        statuses,
        admissibleIds,
        inadmissibleIds,
        unresolvedIds,
        flaggedIds,
        candidates: total,
        bounds,
        ablations: ablationReadings,
    };
}
//# sourceMappingURL=retrieval-admissibility.js.map
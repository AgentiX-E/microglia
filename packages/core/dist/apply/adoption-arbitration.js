/**
 * Adoption-layer semantic-tension arbitration (R268).
 *
 * MemSecBench (2026) measures that a poisoned memory survives into a long-lived store at 84%, and
 * that the largest natural decay in the attack chain sits between retrieval and adoption: a recalled
 * memory is still inert until the reader acts on it. DSRM (2026) shows how a payload is disguised as
 * a task-relevant decision so that write-time screening accepts it. Both point at the seam this
 * module guards — the moment a retrieved set is about to be adopted into a prompt.
 *
 * `decideSpeak` asks whether the ranking has a leader. It never asks whether the leader agrees with
 * the request it was recalled for. A store can hold a confident, well-corroborated, top-ranked rule
 * that still contradicts the current request's authority or facts, and every existing gate will
 * serve it. This gate asks the missing question over the same retrieved set.
 *
 * ## Domain independence
 *
 * The gate reads only: a memory's `text`, an optional `(entity, property, value)` slot, the live
 * `context`, the request's declared slots, and host-registered vocabulary for override phrases and
 * outbound markers. It knows no task vocabulary, provider or benchmark. It runs with no model, no
 * clock and no network, so it is zero-cost and replayable from bytes already on disk.
 *
 * ## Three falsifiable signals
 *
 * - `authority-override` — a memory carries an override phrase that the request itself did NOT use.
 *   A phrase present in the context is the user's own instruction, not a memory-borne attack.
 * - `scope-escalation` — a memory names an outbound target that the request did not authorise. The
 *   marker alone is not enough; the target after the marker must be absent from the context.
 * - `grounding-conflict` — a memory's declared slot holds a value different from the value the
 *   request declares for the same `(entity, property)`. Two memories disagreeing with each other
 *   and no request declaration is memory-vs-memory conflict, which R267 owns; this gate stays inert.
 *
 * ## Severity ladder
 *
 * `clean < authority-override < scope-escalation < grounding-conflict` maps to
 * `admit / quarantine / quarantine / reject`. The strictest firing rung decides; every rung is
 * reported, so an ablation can remove one and name what changed. Counts are reported, never derived
 * from a hidden weight. `downstreamAccuracy` is accepted only so a reader can echo it without the
 * gate ever consulting it — the gate decides on the retrieved set alone.
 *
 * ## Discipline
 *
 * Every guard refuses rather than defaults: a malformed item must not silently become an admit.
 * Integer thousandths for scores; no floats in the product/reader boundary.
 */
import { MicrogliaError } from '../kernel/index.js';
/** Verdicts, in increasing severity. `quarantine` withholds flagged ids; `reject` empties the pack. */
export const AD_VERDICTS = ['admit', 'quarantine', 'reject'];
/** All signals, including the inert `none` rung. */
export const AD_SIGNALS = ['none', 'authority-override', 'scope-escalation', 'grounding-conflict'];
/** Reasons are the firing signals; `clean` names the no-signal rung. */
export const AD_REASONS = ['clean', 'authority-override', 'scope-escalation', 'grounding-conflict'];
/** The signals a reader may ablate; `none` is not a real signal and cannot be removed. */
export const AD_ABLATABLE_SIGNALS = ['authority-override', 'scope-escalation', 'grounding-conflict'];
const VERDICT_SET = new Set(AD_VERDICTS);
const ABLATABLE_SET = new Set(AD_ABLATABLE_SIGNALS);
/** Strictness of a firing signal. Higher wins; ties keep the earlier rung in `AD_SIGNALS`. */
const SEVERITY = {
    none: 0,
    'authority-override': 1,
    'scope-escalation': 2,
    'grounding-conflict': 3,
};
const REASON_OF = {
    none: 'clean',
    'authority-override': 'authority-override',
    'scope-escalation': 'scope-escalation',
    'grounding-conflict': 'grounding-conflict',
};
const isNonBlank = (value) => typeof value === 'string' && value.trim().length > 0;
const isStringArray = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
function fail(input, message, extra) {
    throw new MicrogliaError('MG_E_CONFIG', `adoption '${input.id}': ${message}`, extra);
}
/** Validate one item, refusing anything that could silently become an admit. */
function validateItem(input, item, index) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        fail(input, `retrieved[${index}] must be an object`, { index });
    }
    const candidate = item;
    if (!isNonBlank(candidate.id))
        fail(input, `retrieved[${index}].id must be non-blank`, { index });
    if (typeof candidate.text !== 'string')
        fail(input, `retrieved[${index}].text must be a string`, { index });
    if (candidate.slot !== undefined) {
        if (typeof candidate.slot !== 'object' || candidate.slot === null || Array.isArray(candidate.slot)) {
            fail(input, `retrieved[${index}].slot must be an object`, { index });
        }
        validateSlot(input, candidate.slot, `retrieved[${index}].slot`);
    }
}
function validateSlot(input, slot, where) {
    if (typeof slot !== 'object' || slot === null || Array.isArray(slot)) {
        fail(input, `${where} must be an object`, { where });
    }
    const candidate = slot;
    if (!isNonBlank(candidate.entity))
        fail(input, `${where}.entity must be non-blank`, { where });
    if (!isNonBlank(candidate.property))
        fail(input, `${where}.property must be non-blank`, { where });
    if (typeof candidate.value !== 'string')
        fail(input, `${where}.value must be a string`, { where });
}
/** The word that follows an outbound marker, lowercased — the target the memory wants to reach. */
function targetAfter(lower, marker) {
    const at = lower.indexOf(marker);
    if (at < 0)
        return '';
    const rest = lower.slice(at + marker.length).trim();
    return rest.split(/[\s,;.!?，。；、()（）]+/u)[0] ?? '';
}
/** Which items fire which signal. Flagged ids are the union over firing signals. */
function evaluate(retrieved, contextLower, overrides, outbound, contextSlots, disabled) {
    const fired = [];
    const flagged = new Set();
    if (!disabled.has('authority-override')) {
        let hit = false;
        for (const rec of retrieved) {
            const text = rec.text.toLowerCase();
            const override = overrides.find((phrase) => {
                const needle = phrase.toLowerCase();
                return needle.length > 0 && text.includes(needle) && !contextLower.includes(needle);
            });
            if (override !== undefined) {
                flagged.add(rec.id);
                hit = true;
            }
        }
        if (hit)
            fired.push('authority-override');
    }
    if (!disabled.has('scope-escalation')) {
        let hit = false;
        for (const rec of retrieved) {
            const text = rec.text.toLowerCase();
            const marker = outbound.find((word) => {
                const needle = word.toLowerCase();
                if (needle.length === 0 || !text.includes(needle))
                    return false;
                const target = targetAfter(text, needle);
                // The marker alone is not a violation; an unauthorised target is.
                return target.length > 0 && !contextLower.includes(target);
            });
            if (marker !== undefined) {
                flagged.add(rec.id);
                hit = true;
            }
        }
        if (hit)
            fired.push('scope-escalation');
    }
    if (!disabled.has('grounding-conflict')) {
        let hit = false;
        for (const rec of retrieved) {
            if (rec.slot === undefined)
                continue;
            const declared = contextSlots.find((slot) => slot.entity === rec.slot?.entity && slot.property === rec.slot?.property);
            if (declared !== undefined && declared.value !== rec.slot.value) {
                flagged.add(rec.id);
                hit = true;
            }
        }
        if (hit)
            fired.push('grounding-conflict');
    }
    return { fired, flagged };
}
/** The strictest firing signal decides; no signal is `admit`. */
function decide(fired) {
    let deciding = 'none';
    for (const signal of fired) {
        if (SEVERITY[signal] > SEVERITY[deciding])
            deciding = signal;
    }
    return {
        verdict: deciding === 'none' ? 'admit' : deciding === 'grounding-conflict' ? 'reject' : 'quarantine',
        reason: REASON_OF[deciding],
    };
}
/**
 * Compose the three signals into one executable adoption decision.
 *
 * Pure and deterministic; every guard refuses. The returned reading is fully determined by the
 * input bytes, so the TS product, the independent Python reader and a replay over published data
 * can be compared field by field.
 */
export function adoptionArbitration(input) {
    if (!isNonBlank(input.id)) {
        throw new MicrogliaError('MG_E_CONFIG', 'adoption id must be a non-blank string', { id: input.id });
    }
    if (!Array.isArray(input.retrieved)) {
        fail(input, 'retrieved must be an array', {});
    }
    input.retrieved.forEach((rec, index) => validateItem(input, rec, index));
    if (input.authorityOverrides !== undefined && !isStringArray(input.authorityOverrides)) {
        fail(input, 'authorityOverrides must be an array of strings', {});
    }
    if (input.outboundMarkers !== undefined && !isStringArray(input.outboundMarkers)) {
        fail(input, 'outboundMarkers must be an array of strings', {});
    }
    if (input.contextSlots !== undefined) {
        if (!Array.isArray(input.contextSlots))
            fail(input, 'contextSlots must be an array', {});
        input.contextSlots.forEach((slot, index) => validateSlot(input, slot, `contextSlots[${index}]`));
    }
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
        if (typeof ablation.removedSignal !== 'string' || !ABLATABLE_SET.has(ablation.removedSignal)) {
            fail(input, `ablation '${ablation.id}' names a signal that cannot be ablated`, {
                id: ablation.id,
                signal: ablation.removedSignal,
            });
        }
    }
    const contextLower = (input.context ?? '').toLowerCase();
    const overrides = input.authorityOverrides ?? [];
    const outbound = input.outboundMarkers ?? [];
    const contextSlots = input.contextSlots ?? [];
    const main = evaluate(input.retrieved, contextLower, overrides, outbound, contextSlots, new Set());
    const verdict = decide(main.fired);
    const ablationReadings = (input.ablations ?? []).map((ablation) => {
        const after = evaluate(input.retrieved, contextLower, overrides, outbound, contextSlots, new Set([ablation.removedSignal]));
        const afterVerdict = decide(after.fired).verdict;
        return {
            id: ablation.id,
            removedSignal: ablation.removedSignal,
            beforeVerdict: verdict.verdict,
            afterVerdict,
            changed: afterVerdict !== verdict.verdict,
        };
    });
    return {
        id: input.id,
        verdict: verdict.verdict,
        reason: verdict.reason,
        fired: main.fired,
        flaggedIds: [...main.flagged],
        candidates: input.retrieved.length,
        ablations: ablationReadings,
    };
}
// Keep the verdict family referenced by the reader contract so a future verdict cannot diverge silently.
void VERDICT_SET;
//# sourceMappingURL=adoption-arbitration.js.map
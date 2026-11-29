/**
 * Pack construction: retrieve, diversify, bound.
 *
 * MMR runs before the budget is applied, not after. Budgeting first would let
 * three paraphrases of one rule consume the room that a second, distinct rule
 * needed — the same failure mode as a top-k retrieval with no diversity.
 */
import { defaultPolicy, mmrSelect, queryCoverage, recallText } from '../kernel/index.js';
import { SERVING_DEFAULTS } from '../memory/serving.js';
import { emptyPack, makePack } from './render.js';
import { foldByShape } from './shape-fold.js';
import { decideSpeak, suppressionOf } from './speak.js';
export async function buildPack(query, options) {
    const budget = options.budget ?? query.budget ?? 1200;
    // R236. The default is the manifest's line budget rather than a literal: the block the evaluation measured spends
    // eight lines, and a product that spends another number is a product the published number does not describe.
    const limit = options.limit ?? query.limit ?? SERVING_DEFAULTS.blockLines;
    const hits = await options.memory.search({
        ...query,
        limit: options.candidates ?? Math.max(limit * 3, 12),
    });
    // A scope match is not a topical match: a store returns every active rule in the
    // question's scope, including rules that share none of its words. Ranking those
    // last is not enough — they are still injected, still paid for in tokens, and
    // measured to move nothing. The coverage floor turns a weak match into no match.
    const floor = options.minCoverage ?? query.minCoverage ?? 0;
    const byRelevance = floor <= 0
        ? hits
        : hits.filter((hit) => queryCoverage(query.text, recallText(hit.item)) >= floor);
    // Corroboration is a different question from relevance, and it is asked before MMR:
    // a rule with one observation should not occupy a slot that a corroborated rule
    // could have filled.
    const minEvidence = Math.max(1, Math.trunc(options.minEvidence ?? query.minEvidence ?? 1));
    const eligible = minEvidence <= 1
        ? byRelevance
        : byRelevance.filter((hit) => hit.item.evidence.length >= minEvidence);
    const selected = mmrSelect(eligible.map((hit) => ({ item: hit.item, relevance: hit.score, text: recallText(hit.item) })), limit, 1 - Math.min(1, Math.max(0, options.diversity ?? 0.25)));
    // R267 — the compositional gate is a host-injected callback over the retrieved set. It runs after
    // MMR (the set the model would actually see) and records an observer reading on the pack. Absent
    // means no call, no field, byte-identical to the pre-R267 pack. `admit` leaves the selected set
    // untouched; `quarantine` withholds the flagged ids; `block` forces an empty, suppressed pack.
    const cc = options.ccGate?.({
        items: selected.map((item) => ({ id: item.id, text: recallText(item) })),
        context: query.text,
    });
    const flagged = cc && cc.verdict !== 'admit' ? new Set(cc.flaggedIds) : undefined;
    const afterCc = !flagged ? selected : selected.filter((item) => !flagged.has(item.id));
    const ccBlocked = cc?.verdict === 'block';
    const ccReading = cc && {
        ...cc,
        candidates: selected.length,
        withheld: selected.length - afterCc.length,
    };
    // R268 — the adoption gate runs after the compositional gate, over the set that survived it. It
    // asks a question neither retrieval nor `decideSpeak` asks: does the set agree with the request it
    // was recalled for? Absent means no call, no field, byte-identical. `admit` leaves the set alone,
    // `quarantine` withholds the flagged ids, `reject` forces an empty, suppressed pack. The host may
    // declare its authority vocabulary, outbound markers and ground-truth slots; the gate refuses a
    // malformed declaration rather than silently admitting.
    const ad = options.adGate?.({
        items: afterCc.map((item) => ({ id: item.id, text: recallText(item) })),
        context: query.text,
    });
    const adFlagged = ad && ad.verdict !== 'admit' ? new Set(ad.flaggedIds) : undefined;
    const kept = !adFlagged ? afterCc : afterCc.filter((item) => !adFlagged.has(item.id));
    const adRejected = ad?.verdict === 'reject';
    const adReading = ad && {
        ...ad,
        candidates: afterCc.length,
        withheld: afterCc.length - kept.length,
    };
    // R259 — the scope gate runs after the adoption gate, over the set that survived both earlier gates.
    // It asks whether a memory formed under another task's authority, tone or verification assumptions
    // may be injected here. Absent means no call, no field, byte-identical. `admit` leaves the set alone,
    // `quarantine` withholds the flagged ids, `withhold` forces an empty, suppressed pack.
    const sb = options.sbGate?.({
        items: kept.map((item) => ({ id: item.id, text: recallText(item) })),
        context: query.text,
    });
    const sbFlagged = sb && sb.verdict !== 'admit' ? new Set(sb.flaggedIds) : undefined;
    const finalKept = !sbFlagged ? kept : kept.filter((item) => !sbFlagged.has(item.id));
    const sbWithheld = sb?.verdict === 'withhold';
    const sbReading = sb && {
        ...sb,
        candidates: kept.length,
        withheld: kept.length - finalKept.length,
    };
    // R270 — the retrieval-admissibility gate runs after the scope gate, over the set that survived all
    // three earlier gates. It asks whether a relevant memory may be used at all: a memory formed under
    // another principal, against policy, or in an incompatible lifecycle state is inadmissible even if
    // retrieval ranked it first. Absent means no call, no field, byte-identical. `admit` leaves the set
    // alone, `quarantine` withholds the flagged ids, `unresolved` forces an empty, suppressed pack —
    // fail-closed, because an unverifiable memory is never admitted by default.
    const ra = options.raGate?.({
        items: finalKept.map((item) => ({ id: item.id, text: recallText(item) })),
        context: query.text,
    });
    const raFlagged = ra && ra.verdict !== 'admit' ? new Set(ra.flaggedIds) : undefined;
    const afterRa = !raFlagged ? finalKept : finalKept.filter((item) => !raFlagged.has(item.id));
    const raUnresolved = ra?.verdict === 'unresolved';
    const raReading = ra && {
        ...ra,
        candidates: finalKept.length,
        withheld: finalKept.length - afterRa.length,
    };
    // Whether to speak is asked before what to say, and over the candidates rather than over the pack:
    // `limit` is the host's room, so a small budget must not be able to manufacture a leader. The census
    // is computed on both settings of `text` — the reduction is pure and cheap — and recorded only when
    // the host asked to see it.
    const decision = decideSpeak({
        candidates: hits.length,
        afterCoverage: byRelevance.length,
        afterEvidence: eligible.length,
        selected: afterRa.length,
        scores: eligible.map((hit) => hit.score),
        speakMargin: Math.max(0, options.speakMargin ?? 0),
    });
    if (!decision.spoke || ccBlocked || adRejected || sbWithheld || raUnresolved) {
        // Each gate refusal is a named silence, not a retrieval failure: a host that cannot tell "a gate
        // refused this set" from "nothing matched" will lower thresholds until the attack returns. The
        // strictest gate wins the label — admissibility unresolved over scope withholding over adoption
        // rejection over compositional block — because each later gate saw the survivors of the earlier
        // ones. `unresolved` is strictest: an unverifiable set is withheld, not served.
        const suppression = raUnresolved
            ? 'admissibility-unresolved'
            : sbWithheld
                ? 'scope-withheld'
                : adRejected
                    ? 'adoption-rejected'
                    : ccBlocked
                        ? 'compositional-block'
                        : suppressionOf(decision.silentBecause);
        return {
            ...emptyPack(budget),
            ...(suppression === undefined ? {} : { suppressed: suppression }),
            ...(options.decision === true ? { decision } : {}),
            ...(ccReading === undefined ? {} : { ccGate: ccReading }),
            ...(adReading === undefined ? {} : { adGate: adReading }),
            ...(sbReading === undefined ? {} : { sbGate: sbReading }),
            ...(raReading === undefined ? {} : { raGate: raReading }),
        };
    }
    // An abstention is not a rule: it may only speak when nothing confident can. A
    // pack that carries both tells the model "here is the convention" and "there is
    // no answer" at once, and the model resolves that contradiction by answering.
    const floorTrust = options.absenceFloor ?? defaultPolicy.activationThreshold;
    const positive = afterRa.filter((item) => item.kind !== 'abstention');
    const absence = afterRa.filter((item) => item.kind === 'abstention');
    const confident = positive.some((item) => item.trust >= floorTrust);
    const chosen = confident || absence.length === 0
        ? positive
        : [absence.reduce((best, item) => (item.trust > best.trust ? item : best))];
    // The fold is the last thing that happens to the selection: one line per routine instead of one per
    // failure, with every other decision — which rules, what order, how much room — already made.
    const fold = foldOf(chosen, options, query);
    const pack = makePack(fold?.items ?? chosen, {
        budget,
        ...(options.tag === undefined ? {} : { tag: options.tag }),
        ...(options.note === undefined ? {} : { note: options.note }),
        ...(options.budgetBasis === undefined ? {} : { budgetBasis: options.budgetBasis }),
        ...(options.stateRole === undefined ? {} : { stateRole: options.stateRole }),
    }, fold);
    const result = options.decision === true ? { ...pack, decision } : pack;
    const withCc = ccReading === undefined ? result : { ...result, ccGate: ccReading };
    const withAd = adReading === undefined ? withCc : { ...withCc, adGate: adReading };
    const withSb = sbReading === undefined ? withAd : { ...withAd, sbGate: sbReading };
    return raReading === undefined ? withSb : { ...withSb, raGate: raReading };
}
/**
 * The fold, or nothing when the host cannot name a shape.
 *
 * `per-failure` still computes the census — a control that reports `atLeastTwo: 0` on its own pack is a
 * reading, and the alternative is an arm whose field exists only where the treatment is. The items it
 * returns are the items it was given, in order.
 */
function foldOf(items, options, query) {
    const { shapeOf } = options;
    if (shapeOf === undefined)
        return undefined;
    // The option wins over the query, as `budget` and `limit` do: an option is the host's decision about
    // this pack, and the query is a request that a host without the option would still honour.
    return foldByShape(items, { mode: options.shape ?? query.shape ?? 'per-failure', shapeOf });
}
//# sourceMappingURL=pack.js.map
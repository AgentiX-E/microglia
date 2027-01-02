#!/usr/bin/env node
/**
 * Bundle-size gate: what a browser host actually ships.
 *
 * The library's promise is "no runtime dependency", and a promise about bytes is
 * worth nothing unless it is measured on the artefact a consumer bundles. Two
 * facts come out of one esbuild run:
 *
 *   1. **it bundles for the browser at all** — `platform: browser` makes a Node
 *      builtin an error, so a `node:fs` that crept into a shared module fails here
 *      rather than in someone's page;
 *   2. **it stays small** — the minified and gzipped sizes are compared against a
 *      ceiling, and a dependency that doubles the bundle cannot land quietly.
 *
 * The ceilings are **regression ceilings, not targets**: each is the measured size
 * at the commit that introduced this gate, rounded up to leave room for small
 * changes and no room for a dependency. Raising one is a decision that has to be
 * written down next to the number.
 *
 * `--probe` halves the first ceiling and expects the gate to fail. A budget that
 * cannot be exceeded is not a gate, and this is how the check proves it is wired.
 */
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

/**
 * Measured 2026-10-22, esbuild 0.28.2, target es2022, minified ESM.
 *
 * Raised twice on 2026-10-25, for one feature family rather than for drift:
 *
 *   42,000 -> 43,000 (gzip 15,000 -> 15,500): `when` on every item, `minEvidence` on the
 *   pack, and `corroborationShare`/`observationsOf`/`Microglia.corroboration`.
 *   43,000 -> 44,000 (gzip 15,500 -> 16,000): `corroborationFloor`, the cached share on
 *   the recall path, and `KnowledgePack.suppressed` - the enforcement of the same
 *   measurement, which would otherwise ship as advice in a document.
 *
 * Written down instead of adjusted silently, because a ceiling nobody argues about is a
 * ceiling that only ever moves one way by accident.
 *
 * Raised once on 2026-11-07, 44,000 -> 46,000 raw (gzip untouched: 15,191 measured
 * against a 16,000 ceiling):
 *
 *   `protocol/admission.ts` — the write-time decision (`add` / `update` / `noop` against
 *   the top-s nearest memories), its two configurable bounds, the validation that makes
 *   a bad bound a thrown error rather than a silent default, and the lexical
 *   neighbourhood that a store without embeddings uses. Measured 45,309 raw at this
 *   commit. It ships because the distiller calls it and the next arm varies it; a
 *   mechanism that only exists in a document is not a mechanism.
 *
 * Raised once on 2026-11-08, 46,000 -> 47,000 raw (gzip untouched: 15,4xx measured
 * against a 16,000 ceiling), for one capability:
 *
 *   `RecallQuery.note` and `budgetBasis` — the note becomes a rendering option of one
 *   recall, and the character budget declares whether the wrapper is charged to it. Both
 *   are what make three note levels comparable over one store (R53), and the alternative
 *   was a treatment whose arms carried different packs. Measured 46,136 raw at this
 *   commit, so the raise is 864 bytes of headroom rather than a new allowance.
 *
 * Raised once on 2026-11-12, 47,000 -> 47,500 raw and 16,000 -> 16,200 gzip (the first
 * time the gzip ceiling has moved), for one correction:
 *
 *   the reference exemption in `protocol/guard.ts` — the phone rule no longer replaces a
 *   bare digit run under a reference key, and both redaction entry points carry the key
 *   that decides. It is the difference between a store that quotes a product id and one
 *   that says `product_id="[phone]"`, which R88 measured as 46 of 128 entity values lost
 *   before persistence. Measured 47,375 raw and 16,025 gzip at this commit, so the raise
 *   is 125 raw and 175 gzip of headroom: the smallest raise this gate has taken, and
 *   still a deliberate one. Anything that needed more than a thousand bytes would be a
 *   mechanism rather than a correction, and would have to be argued on its own.
 *
 * Raised once on 2026-11-14, 47,500 -> 50,600 raw and 16,200 -> 17,400 gzip, for one mechanism
 * and the thing that makes its switch reachable:
 *
 *   `apply/shape-fold.ts` (1,250 B of the measurement) — R109's fold: one line per routine instead of
 *   one per failure, the medoid that survives it, and the support census the artefact reads. It ships
 *   because the arm it prices is the only store-side mechanism left with a counted target (53 shapes,
 *   5 taught by three tasks) and because a mechanism that exists only in a document is not a mechanism.
 *   `protocol/recall-query.ts` (1,004 B) — the wire's field list, moved out of the HTTP package. This is
 *   the part that is not optional: the driver grades the arm through its own facade, the facade read
 *   `task` and `text` and dropped every other pair, and the switch R109 needs would have been inert in
 *   exactly the way the prefix arm's four knobs were. One parser, two callers.
 *   The rest is the `fold` field on the pack, the hook in `buildPack`, and the two names of the mode.
 *   Measured 50,478 raw and 17,203 gzip at this commit: 122 bytes of raw headroom and 197 of gzip, so
 *   the raise is an allowance for what shipped rather than for what might.
 *
 * Raised once on 2026-11-14, 50,600 -> 51,000 raw (gzip untouched: 17,291 measured against the 17,400
 * ceiling), for one field:
 *
 *   `KnowledgePolarity` — the side a lesson came from, derived by `polarityFor` from the event's own
 *   signal rather than from its kind, carried on the item and adopted once through a merge. It is 388
 *   bytes of raw bundle and it is the difference between a retrospection lane that can be fed and one
 *   that has to refuse: without a side, a consolidator reads `kind`, the τ² distiller writes `exemplar`
 *   for a correction and a success alike, and every real store of corrections reads as a store of
 *   successes. Measured 50,886 raw at this commit, so the raise is 114 bytes of headroom — the same
 *   shape as the guard correction above, and for the same reason: a field is not a mechanism, and
 *   anything larger would have to be argued as one.
 *
 * Raised once on 2026-11-15, 51,000 -> 52,500 raw and 17,400 -> 17,900 gzip, for one mechanism:
 *
 *   `apply/speak.ts` — the decision whether the pack speaks at all: `decideSpeak` reduces the
 *   population the store returned to the five states a silence can be in (`nothing-matched`,
 *   `nothing-covered`, `nothing-corroborated`, `nothing-selected`, `no-leader`), the margin between the
 *   top two candidates that separates a store with an answer from a store with several, and
 *   `suppressionOf`, which decides which of those a host is allowed to read as deliberate. It ships
 *   because `served 162 of 162` was a default rather than a coverage — at floor 0 no request could be
 *   refused — and because the retention curve on the same 650 pairs is a cliff (0.10 serves 154, 0.15
 *   serves 75), so a relevance floor can withhold half the traffic or none of it and never the
 *   contested half. The rest is `KnowledgePack.decision`, the second value of `suppressed`, the hook in
 *   `buildPack` and one host-level pass-through. It is a mechanism rather than a correction by this
 *   file's own rule, and it is argued as one.
 *
 * Raised once on 2026-11-18, 52,500 -> 53,000 raw and 17,900 -> 18,300 gzip, for one mechanism:
 *
 *   the exclusion path — `RecallQuery.exclude` on the type, its validation in `protocol/recall-query.ts`
 *   (one shape test and one count bound, so a caller's own list cannot arrive longer than the corpus it
 *   addresses), and the skip inside `EmbeddedMemory.search` that keeps a withheld item out of the
 *   candidate set *before* ranking. It ships because R143's two folds priced the quantity it acts on:
 *   renders per servable item was 3.6 on the fold whose store kept eleven items and 25.0 on the fold
 *   that kept three, with the harm share following it from 8.33% to 23.81%, and the item that took
 *   twelve renders on the rich fold repaired nothing while the three that did were served five, six and
 *   one time. A post-filter over the finished pack would have changed the dose instead of the
 *   allocation, which is a different experiment and one this record has already priced. Measured 52,781
 *   raw and 18,006 gzip at this commit, so the raise is 219 raw and 294 gzip of headroom: a mechanism
 *   rather than a correction by this file's own rule, argued as one.
 *
 * Raised on 2026-11-22, 53,000 -> 54,000 raw and 18,300 -> 18,500 gzip, for one mechanism: the shipping
 * contract. `protocol/serve-profile.ts` holds the five knobs a deployment ships plus the one function that turns
 * them into `openMicroglia` options, and it is in the bundle because the product reads it: `createServer` spreads
 * `serveOptions()` so a knob an arm won cannot be lost in a deployment, and the audit beside it refuses a value
 * the record and the product disagree about. Measured 53,788 raw and 18,389 gzip at this commit, so the raise is
 * 212 raw and 111 gzip of headroom. A mechanism rather than a correction, by this file's own rule.
 *
 * Raised on 2026-11-27, 54,000 -> 56,000 raw and 18,500 -> 19,000 gzip, for one mechanism: the read-time
 * state resolver. `apply/state-role.ts` computes the three roles from the four clocks and the contradiction count
 * already on every item, and resolves claim revisions by a deterministic serial-max — the assembly step A-TMA and
 * Freshness locate the harm, reproduced here at ¥0 with no model called. It is in the bundle because the product
 * reads it: `renderPack` prints `state` when a caller passes `stateRole`, and the switch composes with the existing
 * knobs without changing their bytes. Measured 55,071 raw and 18,865 gzip at this commit, so the raise is 929 raw
 * and 135 gzip of headroom. A mechanism rather than a correction, by this file's own rule.
 *
 * Raised on 2026-11-29, 19,000 -> 19,100 gzip (raw untouched: 55,477 measured against the 56,000
 * ceiling), for one mechanism: the compositional-corruption gate hook in `buildPack`. It is a host-injected
 * callback, not the gate module — the module's 6.6 KB cannot fit this bundle, so the host closes over it and
 * the runtime only carries the call, the flagged-id filter, the named `compositional-block` silence and the
 * observer reading on the pack. It ships because a criterion no product call can reach prevents nothing, which
 * is the product/evaluation split standing question 6 keeps probing; the default stays absent so every pack
 * written before the hook is byte-identical. Measured 55,477 raw and 19,054 gzip at this commit, so the raise is
 * 46 gzip of headroom: the smallest this gate has taken, and a mechanism by this file's own rule.
 *
 * Raised again on 2026-11-29, 19,100 -> 19,300 gzip (raw 55,890 against the 56,000 ceiling), for a second
 * mechanism: the adoption-arbitration gate hook (R268). MemSecBench (2026) locates the attack chain's largest
 * decay between retrieval and adoption, where `decideSpeak` asked only about ranking shape. The runtime carries
 * the host-injected `adGate` call, the flagged-id filter, the named `adoption-rejected` silence and its observer
 * reading — not the pure gate module, which the host closes over. It runs after the compositional gate over the
 * same set, is absent by default, and changes no byte when absent or when it admits. This is a mechanism by this
 * file's own rule, not padding; the measured 19,206 gzip leaves 94 bytes of headroom.
 *
 * Raised again on 2026-11-29, 56,000 -> 56,600 raw and 19,300 -> 19,500 gzip, for a third mechanism:
 * the scope-boundary gate hook (R259). A memory formed under one task's authority, tone or verification
 * assumptions can be reused where they are forbidden — the "using memory the wrong way" half of the
 * negative-effect question. The runtime carries only the host-injected `sbGate` call, the flagged-id
 * filter, the named `scope-withheld` silence and its observer reading; the pure gate module stays with
 * the host. It runs after the adoption gate over the survivors, is absent by default, and changes no
 * byte when absent or admitting. Three gates in one seam still compose as one decision, each named, so a
 * host can tell which gate refused. Measured 56,306 raw and 19,340 gzip at this commit, so the raise is
 * 294 raw and 160 gzip of headroom: a mechanism by this file's own rule, not padding.
 *
 * Raised again on 2026-11-30, 56,600 -> 56,900 raw and 19,500 -> 19,600 gzip, for a fourth mechanism:
 * the retrieval-admissibility gate hook (R270, arXiv 2610.07309). A relevant memory can still be
 * inadmissible — another principal, a policy violation or an incompatible lifecycle state — and text-only
 * verification cannot detect it (the paper's decisive finding). The runtime carries only the host-injected
 * `raGate` call, the flagged-id filter, the named `admissibility-unresolved` fail-closed silence and its
 * observer reading; the pure gate module stays with the host. It runs after the scope gate over the
 * survivors, is absent by default, and changes no byte when absent or admitting. Measured 56,739 raw and
 * 19,464 gzip at this commit, so the raise is 161 raw and 136 gzip of headroom: a mechanism by this file's
 * own rule, not padding.
 *
 * Raised again on 2026-11-30, 56,900 -> 57,300 raw and 19,600 -> 19,800 gzip, for a fifth mechanism:
 * the multi-principal governance gate hook (R271, arXiv 2606.18829). A memory can be admitted by every
 * earlier gate yet still be unauthorized for this requester, retained past a deletion request, or governed
 * by record/scope policy — GateMem's MGS = U*(1-A)*(1-F) makes a leaky-but-useful method score low. The
 * runtime carries only the host-injected `ggGate` call, the flagged-id filter, the named
 * `governance-unresolved` fail-closed silence and its observer reading; the pure gate module stays with the
 * host. It runs after the admissibility gate over the survivors, is absent by default, and changes no byte
 * when absent or admitting. Measured 57,184 raw and 19,605 gzip at this commit, so the raise is 116 raw
 * and 195 gzip of headroom: a mechanism by this file's own rule, not padding.
 *
 * Raised again on 2026-11-30, 57,300 -> 57,900 raw and 19,800 -> 19,900 gzip, for a sixth mechanism:
 * the counterfactual utility gate hook (R272, arXiv 2611.15600 MemCredit / 2605.06527 STALE). A memory
 * can be admissible and governed yet still carry negative marginal decision utility — a stale or
 * verbatim-replayed experience that makes the present decision worse (negative transfer). The runtime
 * carries only the host-injected `cuGate` call, the flagged-detrimental-id filter, the named
 * `utility-unresolved` fail-closed silence and its observer reading; neutral memories are retained
 * because utility is sparse; the pure gate module stays with the host. It runs after the governance
 * gate over the survivors, is absent by default, and changes no byte when absent or admitting.
 * Measured 57,607 raw and 19,730 gzip at this commit, so the raise is 293 raw and 170 gzip of headroom:
 * a mechanism by this file's own rule, not padding.
 *
 * Raised again on 2026-11-30, 57,900 -> 58,500 raw and 19,900 -> 20,100 gzip, for a seventh mechanism:
 * the budgeted selection gate hook (R273, arXiv 2611.15600 MemCredit). A memory can pass every earlier
 * gate yet still consume a token budget better spent on a smaller, higher-credit set; MemCredit's greedy
 * credit-per-token selection with post-insertion rescoring and a budget-as-ceiling beats relevance
 * retrieval most under tight budgets. The runtime carries only the host-injected `bsGate` call, the
 * flagged-id filter, the named `budget-unresolved` fail-closed silence and its observer reading; the pure
 * gate module stays with the host. It runs after the utility gate over the survivors, is absent by
 * default, and changes no byte when absent or admitting. Measured 58,014 raw and 19,849 gzip at this
 * commit, so the raise is 486 raw and 251 gzip of headroom: a mechanism by this file's own rule, not padding.
 *
 * R274 added an eighth hook, the evidence-provenance gate (`evGate`, arXiv 2611.14320 WikiTrace and
 * 2610.25123 Tether): the runtime carries only the injected call, the flagged-id filter, the named
 * `evidence-unresolved` fail-closed silence and its observer reading; the pure gate stays with the
 * host. Measured 58,420 raw and 19,955 gzip at this commit — inside the existing 58,500 / 20,100
 * ceiling with 80 raw and 145 gzip of headroom — so no raise was needed: an eighth observer hook is
 * the same mechanism as the seventh, and this file's rule is to raise only on measurement, never on
 * anticipation. The ceiling stays put until a measured commit crosses it.
 *
 * R275 added a ninth hook, the applicability gate (`apGate`, arXiv 2608.20202 MemTrapBench): the
 * runtime carries only the injected call, the flagged-id filter, the named `applicability-unresolved`
 * fail-closed silence and its observer reading; the pure gate stays with the host. Measured 58,834
 * raw and 20,085 gzip at this commit — raw crossed the 58,500 ceiling by 334, so the raw ceiling is
 * raised deliberately to 59,400 (566 headroom). Gzip stayed inside 20,100 and is left unchanged:
 * this file raises only the dimension that measurement crossed, never the other on anticipation.
 *
 * R277 added a tenth hook, the obsolete-competition gate (`ocGate`, arXiv 2610.36308 Obsolete Facts):
 * the runtime carries only the injected call, the flagged-id filter and its observer reading. Unlike
 * the fail-closed gates it has no named silence — the pure function is binary and always decides, so
 * retire that empties the pack is left to `decideSpeak`. Measured 59,184 raw and 20,184 gzip at this
 * commit — raw stayed inside 59,400, gzip crossed 20,100 by 84, so the gzip ceiling is raised
 * deliberately to 20,300 (116 headroom on the measured value, and only the dimension that crossed).
 *
 * R278 added an eleventh hook, the false-memory-resistance gate (`fmrGate`, arXiv 2511.03506 HaluMem,
 * EMNLP 2026): the runtime carries only the injected call, the flagged-id filter and its observer
 * reading. Like ocGate it has no named silence — the pure function is deterministic and total, so a
 * pack emptied by rejection is left to `decideSpeak`. Measured 59,543 raw and 20,275 gzip at this
 * commit — raw crossed 59,400 by 143, so the raw ceiling is raised deliberately to 59,650 (107 headroom).
 * Gzip stayed inside 20,300 and is left unchanged: this file raises only the dimension that crossed.
 *
 * R280 added a twelfth hook, the temporal-validity gate (`tvGate`, arXiv 2605.06527 STALE / 2609.33517
 * TRACE): the runtime carries only the injected call, the flagged-id filter and its observer reading,
 * plus the shared census/render set moving from the fmr to the tv survivors. Like fmrGate it has no
 * named silence. Measured 59,892 raw and 20,386 gzip at this commit — raw crossed 59,650 by 242 and
 * gzip crossed 20,300 by 86, so both dimensions are raised deliberately to 59,950 (58 headroom) and
 * 20,450 (64 headroom). Both crossed, so both ceilings move; this file raises only what crossed.
 *
 * R281 added a thirteenth hook, the revision-integrity gate (`riGate`, arXiv 2610.18052 Bemula): the
 * runtime carries only the injected call, the flagged-id filter and its observer reading, plus the shared
 * census/render set moving from the tv to the ri survivors. Like fmrGate/tvGate it has no named silence.
 * Measured 60,241 raw and 20,487 gzip at this commit — raw crossed 59,950 by 291 and gzip crossed 20,450
 * by 37, so both dimensions are raised deliberately to 60,300 (59 headroom) and 20,600 (113 headroom).
 * Both crossed, so both ceilings move; this file raises only what crossed.
 *
 * R282 added the real two-axis ablations to the revision-integrity product (the `REVISION_ABLATABLE`
 * vocabulary, a `checkAblations` guard and a shared `readingOf` used by both the base and ablated
 * paths). Measured 60,241 raw and 20,487 gzip — identical to R281 because the refactor exchanged the
 * single function body for a shared reader rather than adding weight. Neither dimension crossed, so
 * the ceilings stay put: a budget is raised only when a measured commit actually crosses it.
 *
 * R283 wired the fourteenth gate (consolidation fidelity). The CfGate type family, the pack.ts call
 * site and the capture-layer passthrough add real bytes: measured 60,592 raw (292 over the 60,300
 * ceiling) and 20,586 gzip (14 under the 20,600 ceiling). Raw crossed, so raw is raised deliberately
 * to 60,750 (158 headroom). Gzip did not cross but sits 14 B from the ceiling, which is inside normal
 * build variance, so it is raised to 20,750 as well rather than leaving CI on a knife edge. Both moves
 * are recorded beside the measurement that forced them.
 *
 * R284 wired the fifteenth gate (dependency tether). The DtGate type family, the pack.ts call site and
 * the capture-layer passthrough add real bytes: measured 60,942 raw (192 over the 60,750 ceiling) and
 * 20,691 gzip (59 under the 20,750 ceiling). Raw crossed, so raw is raised deliberately to 61,250
 * (308 headroom). Gzip did not cross, so it stays put. Only the dimension that crossed moves.
 *
 * R285 wired the sixteenth gate (schema drift). The SgGate type family, the pack.ts call site and the
 * capture-layer passthrough add real bytes: measured 61,289 raw (39 over the 61,250 ceiling) and 20,782
 * gzip (32 over the 20,750 ceiling). Both crossed, so both are raised deliberately to 61,400 (111 headroom)
 * and 20,900 (118 headroom). Both moves are recorded beside the measurement that forced them.
 *
 * R286 wired the seventeenth gate (stability plasticity). The SpGate type family, the pack.ts call site
 * and the capture-layer passthrough add real bytes: measured 61,640 raw (240 over the 61,400 ceiling) and
 * 20,879 gzip (21 under the 20,900 ceiling). Raw crossed, so raw is raised deliberately to 61,800 (160
 * headroom). Gzip did not cross but sits 21 B from the ceiling — a knife edge inside normal build variance
 * (cf. R283), so it is raised to 20,950 (71 headroom) rather than leaving CI on the edge. Both moves are
 * recorded beside the measurement that forced them.
 *
 * R287 wired the eighteenth gate (context pollution). The CpGate type family, the pack.ts call site and
 * the capture-layer passthrough add real bytes: measured 61,987 raw (187 over the 61,800 ceiling) and
 * 20,978 gzip (28 over the 20,950 ceiling). Both crossed, so both are raised deliberately to 62,150
 * (163 headroom) and 21,050 (72 headroom). Both moves are recorded beside the measurement that forced them.
 *
 * R288 wired the nineteenth gate (critical-fact routing). The CfrGate type family, the pack.ts call site
 * and the capture-layer passthrough add real bytes: measured 62,343 raw (193 over the 62,150 ceiling) and
 * 21,067 gzip (17 over the 21,050 ceiling). Both crossed, so both are raised deliberately to 62,550
 * (207 headroom) and 21,150 (83 headroom). Both moves are recorded beside the measurement that forced them.
 *
 * R289 wired the twentieth gate (stale revocation). The SrGate type family, the pack.ts call site, the
 * capture-layer passthrough and the ablation-aware staleRevocation reader add real bytes: measured 62,690
 * raw (140 over the 62,550 ceiling) and 21,157 gzip (7 over the 21,150 ceiling). Both crossed, so both
 * are raised deliberately to 62,850 (160 headroom) and 21,300 (143 headroom), each recorded beside the
 * measurement that forced it.
 *
 * R290 wired the twenty-first gate (abstraction lifecycle). The AlGate type family, the pack.ts call site,
 * the capture-layer passthrough and the ablation-aware abstractionLifecycle reader add real bytes: measured
 * 63,037 raw (187 over the 62,850 ceiling) while gzip 21,234 stayed under 21,300. Only raw crossed, so only
 * raw is raised deliberately to 63,250 (213 headroom), recorded beside the measurement that forced it.
 *
 * R291 wired the twenty-second gate (consistency admission). The CaGate type family, the pack.ts call
 * site and the capture-layer passthrough add real bytes: measured 63,384 raw (134 over the 63,250
 * ceiling) and 21,327 gzip (27 over the 21,300 ceiling). Both crossed, so both are raised deliberately
 * to 63,550 (166 headroom) and 21,550 (223 headroom), each recorded beside the measurement that
 * forced it.
 *
 * R292 wired the twenty-third gate (experience gate). The EgGate type family, the set-level filter call
 * site and the capture-layer passthrough add real bytes: measured 63,733 raw (183 over the 63,550
 * ceiling) while gzip 21,435 stayed under 21,550. Only raw crossed, so only raw is raised deliberately
 * to 63,900 (167 headroom), recorded beside the measurement that forced it.
 *
 *
 * R298 moved the write path onto the claim and had to ship `sameClaim` with it: the key groups, and the
 * guard is what stops two opposing rules of one shape from pooling their evidence. That is `distill/family.ts`
 * (774 B) plus the tokenizer it shares with `consolidateKnowledge` (469 B) plus the identity switch and the
 * clustering in `distill/distiller.ts`. Measured 66,467 raw / 22,318 gzip against the R297 ceilings, so both
 * are raised deliberately: 67,600 raw (1,133 headroom) and 22,500 gzip (182). The alternative was a guard
 * that exists only in the offline consolidation pass, which is the pass a product does not run.
 * R297 wired the twenty-fourth gate, and it is the first one whose bytes are *inside* this bundle rather
 * than behind a host callback. The other twenty-three are `*Gate` options the host closes over, which is
 * why their cost here is a type family and a call site. A premise, by contrast, is derived from the
 * claim's own scope, so `apply/signature.ts` (1,075 B minified from source) ships: `signatureOf`,
 * `signatureVerdictOf` and the set-level `signatureGate`, plus the `signatureFloor` passthrough in
 * capture. Measured 65,360 raw and 21,950 gzip at this commit - the largest single raise this gate has
 * taken, and the one worth arguing: 1,460 raw is not drift, it is a mechanism, and the alternative was a
 * write-path rule that exists only in a document. It ships with `minFacets: 2` described in the docs as
 * the setting the measurement argues for and NOT as the default, because the check is fail-closed and an
 * upgrade must not empty a host's memory. Raised to 65,600 (240 headroom) and 22,050 (100 headroom).
 *
 * R301b made the twenty-fifth gate's reading checkable, and the check is shipped code rather than a note:
 * `proposerGateReadingOf` is the only place the `withheld` count is computed (the pack calls it), and
 * `proposerArmValue` with `PROPOSER_ARMS` is the three-arm matrix a host uses to price the gate against a
 * budget-only gate on its own traffic before switching it on. Measured 67,317 raw (283 under the 67,600
 * ceiling) and 22,646 gzip (146 over the 22,500 ceiling). Only gzip crossed, so only gzip is raised
 * deliberately, to 22,800 (154 headroom).
 *
 * R318 shipped the backflow admission gate (`capture/backflow.ts`) in the capture barrel: the pure
 * bidirectional case gate and contamination audit, including the strict-precedence adjudicator, its
 * full document validation, the Wilson interval and the `[backflow]` audit printer. Measured 71,740 raw
 * (4,140 over the 67,600 ceiling) and 24,175 gzip (1,375 over the 22,800 ceiling). Both crossed, so both
 * are raised deliberately to 71,900 (160 headroom) and 24,300 (125 headroom). It ships in core rather
 * than behind a host hook because it is the mechanism that decides which returned data is admissible;
 * a gate that only existed in a script would leave the product able to admit what the audit rejects.
 *
 * R357 shipped the opt-in evaluator preference intake seam (`capture/preferences.ts`) in the capture
 * barrel: `buildIntakePair`, `withEvaluatorIntake` and `preferencePairsOf` — the pure functions that
 * turn a captured preference pair into an evaluator program's own field shape and read accepted pairs
 * back without a model call. It is in the bundle because the capture path is the product's write path:
 * leaving it only in the evaluator package would mean a host could run the evolution loop but never
 * feed it a preference. Measured 75,197 raw (3,297 over the 71,900 ceiling) and 25,228 gzip (928 over
 * the 24,300 ceiling). Both crossed, so both are raised deliberately to 75,400 (203 headroom) and
 * 25,350 (122 headroom). A mechanism rather than drift by this file's own rule, argued as one.
 *
 * R378 shipped `protocol/stem.ts` (the Porter stemmer, lifted out of the LoCoMo lane adapter so one copy
 * serves both the official F1 scorer and the store) and the stemmed lexical lookup in
 * `memory/lexical-index.ts` plus `EmbeddedMemory.search`: `RecallQuery.stemming` selects the stem
 * postings map, so a host can retrieve "Researching" for a question about "research" without changing
 * the ranking of any request that does not ask for it. Measured 78,483 raw (3,083 over the 75,400
 * ceiling) and 26,342 gzip (992 over the 25,350 ceiling). Both crossed, so both are raised deliberately
 * to 78,750 (267 headroom) and 26,600 (258 headroom). This is the retrieval half of the "remembered
 * the wrong thing" question: R378's offline evidence-recall record shows turn-level surface retrieval
 * covering 2 of 5 LoCoMo evidence sets, 3 of 5 with stems, and 4 of 5 with session digests and stems.
 *
 * Raised once on 2027-01-02, 78,750 -> 80,000 raw and 26,600 -> 27,000 gzip, for a security hardening pass:
 *
 *   the backtracking regular expressions flagged by code scanning in `protocol/guard.ts`'s row-reference
 *   scanner, `sql/sql-guard.ts` and `sql/value-samples.ts` were replaced with linear character scanners,
 *   and `protocol/diff.ts` with `Object.defineProperty`/`Reflect.deleteProperty` calls that cannot touch
 *   `__proto__`. Measured 79,724 raw and 26,799 gzip at this commit: both crossed, and both are raised
 *   deliberately to 80,000 (276 headroom) and 27,000 (201 headroom). A parser that turns a trailing-comma
 *   list into quadratic time on untrusted text is a denial-of-service bug, not a style preference; the
 *   bytes are the cost of the fix.
 */
const BUDGETS = [
  { name: 'browser', entry: 'packages/microglia/dist/browser/index.js', raw: 3200, gzip: 1600 },
  { name: 'core', entry: 'packages/microglia/dist/index.js', raw: 80000, gzip: 27000 },
];

const probe = process.argv.includes('--probe');

async function measure(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    write: false,
    logLevel: 'silent',
  });
  const [file] = result.outputFiles;
  return { raw: file.contents.length, gzip: gzipSync(file.contents, { level: 9 }).length };
}

const rows = [];
let failed = false;

for (const [index, budget] of BUDGETS.entries()) {
  let size;
  try {
    size = await measure(budget.entry);
  } catch (error) {
    process.stderr.write(
      `bundle:size — ${budget.name} does not bundle for the browser: ${String(error).split('\n')[0]}\n`,
    );
    process.exit(1);
  }
  // The probe only needs one row to prove the comparison is live.
  const scale = probe && index === 0 ? 0.5 : 1;
  const rawBudget = Math.round(budget.raw * scale);
  const gzipBudget = Math.round(budget.gzip * scale);
  const pass = size.raw <= rawBudget && size.gzip <= gzipBudget;
  if (!pass) failed = true;
  rows.push({ name: budget.name, ...size, rawBudget, gzipBudget, pass });
}

const width = Math.max(...rows.map((row) => row.name.length));
for (const row of rows) {
  process.stdout.write(
    `  ${row.pass ? 'PASS' : 'FAIL'} ${row.name.padEnd(width)}  raw ${String(row.raw).padStart(6)} / ${String(row.rawBudget).padStart(6)} B   gzip ${String(row.gzip).padStart(6)} / ${String(row.gzipBudget).padStart(6)} B\n`,
  );
}

if (probe) {
  // The probe's contract is the opposite of the gate's: it must fail.
  if (failed) {
    process.stdout.write('bundle:size probe ok: a halved budget was rejected\n');
    process.exit(0);
  }
  process.stderr.write('bundle:size probe FAILED: a halved budget was accepted, so the gate is inert\n');
  process.exit(1);
}

if (failed) {
  process.stderr.write('bundle:size — a bundle exceeded its ceiling; raise the budget deliberately or remove the weight\n');
  process.exit(1);
}
process.stdout.write('bundle:size ok\n');

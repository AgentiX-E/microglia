/**
 * A pre-registration is a file, and the file is checkable.
 *
 * The project has pre-registered every stage since R5, in prose, in the registration log. That worked
 * because one author wrote both the prediction and the result. It does not survive a second
 * author, and it does not survive a dispatch at 2am: the prediction is a paragraph forty
 * screens above the number, and nothing refuses a run whose prediction was never written.
 *
 * So a pre-registration becomes a document with a machine-readable header — the arms, the
 * sample, the gates the run will be judged by — and two prose sections that must exist and
 * must be more than a placeholder. The validator is deliberately narrow: it does not judge
 * whether a prediction is *good*, only whether it was made before the run and can be false.
 * A file with no `## Refutation` section is not a pre-registration; it is an advertisement.
 *
 * The header is a small subset of YAML — `key: value` lines between `---` markers — parsed by
 * hand. A YAML dependency for six scalar fields would be the largest thing in this package.
 */
import { TRACE_CLAIM_RANGE } from './trace-claims.js';
import type { RunGate } from './artifact-schema.js';
import { splitProvider } from './model-id.js';
import { detectableDelta } from './detectable.js';
import { SERVE_ANCHORS } from './serve-anchor.js';
import { SERVE_ROTATIONS } from './serve-rotation.js';

export type Prereg = {
  readonly id: string;
  readonly step: string;
  readonly opened: string;
  readonly arms: readonly string[];
  readonly sample: number;
  /**
   * Questions to skip before `sample`, when the registration scores a slice that does not start at
   * the corpus's first question.
   *
   * A `loo` draw is a (rule, question) pair and cannot be drawn twice, so a top-up of draws is a
   * claim about a *different* population of questions. `sample` alone could only ever describe a
   * prefix, which is why R78 was first written as "the same 2,000 questions, more draws" — a
   * dispatch that would have re-bought every pair R77 had already spent.
   *
   * Absent means zero: every registration before R78 is the corpus's first `sample` questions.
   */
  readonly offset?: number;
  readonly gates: readonly string[];
  /**
   * The recall floor this dispatch applies, when it is a use-side arm. Absent
   * means the as-is configuration. A declared floor is a registration, not a
   * knob: `prereg-floor.ts` recomputes it from the committed histogram before
   * the lane may apply it.
   */
  readonly recallFloor?: number;
  /**
   * Whether this registration measures a WITHIN-RUN pair of recall facades:
   * one dispatch, one store, two `minCoverage` rungs. `off` (or an absent key)
   * keeps every earlier registration on the single-facade path. The value is a
   * declaration, not a knob: `prereg-pair.ts` refuses a pair with no
   * non-zero registered `recallFloor`.
   */
  readonly facadePair?: 'as-is-floored' | 'off';
  /**
   * Whether this registration runs R53's three note levels as three facades of ONE dispatch.
   *
   * `off` (or an absent key) keeps every earlier registration on the single-note path. The
   * value is a declaration, not a knob: the level set is the registered one (`none`,
   * `standard`, `hardened`), and a registration that pairs the floor with the note would
   * vary two treatments at once.
   */
  readonly facadeNotes?: 'three-level' | 'off';
  /**
   * Whether this registration runs R109a's two pack units as two facades of ONE dispatch.
   *
   * `off` (or an absent key) keeps every earlier registration on the single-unit path. The value is a
   * declaration, not a knob: the unit set is the registered one (`per-failure`, `collapse`), and a
   * registration that paired the unit with the floor or with the note would vary two treatments at once,
   * which the driver refuses before its first model call.
   */
  readonly facadeShapes?: 'two-unit' | 'off';
  /**
   * The planted distractor arms this registration runs, when it runs any.
   *
   * R57 declared three — `far`, `near`, `adversarial` — and dispatched them one at a time, because
   * the arm lived in a repository variable and a variable is global: three arms meant three
   * dispatches, each waiting six hours for the last, and a fourth experiment that forgot to clear
   * the variable would have measured a distractor it never asked for. A property of the experiment
   * belongs in the registration, exactly as the scenario pair and the recall floor do, so this is
   * where the arm list lives and the workflow fans it out into one job per arm.
   *
   * Absent means one arm with no plant, which is what every registration before R57 is.
   */
  readonly plantedArms?: readonly string[];
  /**
   * The sampling temperature a draw-based registration runs at, when it moves it.
   *
   * Absent means the lane's own default, which is what every sampling run before R70 used.
   * `SOTA_SAMPLE_TEMPERATURE` was a **repository variable**, and a variable is global: R69 measured
   * a pool at T = 0.7 and R70 wanted the same arms at T = 1.0, which on a variable is two
   * dispatches separated by a mutation every other queued run then inherits — the exact shape that
   * made `SOTA_MODEL` a per-dispatch input. Temperature is a property of the experiment, so it is
   * declared here, beside the arms and for the same reason, and the workflow reads it from the file
   * rather than from a variable nobody re-reads.
   *
   * A registration declares one temperature because it runs one dispatch: R69's two-dispatch design
   * was split into R69 (width at the default) and R70 (heat) when this key was added, since one
   * header cannot be honest about two temperatures.
   */
  readonly sampleTemperature?: number;
  /**
   * Where a top-up registration's draw plan lives, when it buys draws for named rules.
   *
   * R77 measured that 113 of 472 rules never fired and that 105 of them hold fewer than five draws, so
   * the experiment it left behind is not a pruning but a purchase: 346 draws aimed at the rules that are
   * short. A randomised `loo` draw cannot aim, and the plan is a property of the experiment exactly as
   * the arms and the temperature are, so it is declared here rather than in a dispatch field — the
   * workflow's input budget is full and a repository variable is global.
   *
   * Absent means the lane withholds by its own hash, which is what every registration before R78 does.
   */
  readonly looTargets?: string;
  /**
   * The scenario pair this registration executes, when it pins one.
   *
   * Absent means "whatever the lane is configured with", which is what every registration
   * before R54 meant. Present means the dispatch overrides the repository variables, and a
   * run whose artefact records a different pair measured a different experiment.
   */
  readonly trainDomain?: string;
  readonly testDomain?: string;
  /**
   * The domain recall is asked in. It must equal `trainDomain` when both are declared: a
   * recall scope that is neither the store's domain nor the question's is a third thing,
   * and no registration has a prediction about it.
   */
  readonly recallDomain?: string;
  /**
   * The model this registration runs, when it pins one.
   *
   * Absent means "whatever the lane is configured with", which is what every registration before R82
   * meant. Present means the dispatch is *that* model or it is not this experiment: R82's whole claim
   * is that one variable moved — the backbone — and a claim of that shape cannot be checked from an
   * artefact that does not know which model produced it.
   *
   * The id is checked here rather than at dispatch because the header is validated by `pnpm check` on
   * every push, while a dispatch's `backbone` input is typeable by anyone and reaches a paid run.
   */
  readonly backbone?: string;
  /**
   * The split this registration scores, when the header names one.
   *
   * `sample` alone does not fix a population. 1,534 questions is `dev`, 350 is `minidev` and 7,829 is
   * `train`, so a header saying `sample: 1534` and a dispatch saying `split: minidev` agree about
   * nothing while `populationAgainstRegistration` finds the limit correct — which is exactly what R81's
   * fourth dispatch did: it named 1,534, ran 350, and published under the registration's name for
   * $0.0973. The arm list had this check first; the population is the older and larger claim.
   *
   * Absent keeps every earlier registration unconstrained: a file that never stated its split is not
   * thereby wrong, and a dispatch that states none is checked against nothing.
   */
  readonly split?: string;
  /**
   * Which lane this registration is allowed to speak from: `product`, `transfer` or `hostile`.
   *
   * S2c fixed the partition on 2026-11-08 — τ² same-domain carries product evidence, τ² cross-domain
   * carries a transfer reading, and BIRD carries the hostile case and may be quoted for its negative
   * delta and its exchange-rate arithmetic and nothing else. That decision lived only in prose, and
   * three days later a report quoted BIRD's absolute accuracy beside a leaderboard row anyway. A rule
   * that nothing can object to is a note; this field is what makes it a check.
   *
   * Absent means every registration written before the field, which is most of them: the split already
   * fixes BIRD's role, and refusing the backlog would be a migration rather than a guard.
   */
  readonly lane?: string;
  /**
   * Which shape of claim the distiller is asked for: `lesson`, `procedure`, `repair` or `lexicon`.
   *
   * R56's entire treatment is this switch. It has been resolvable since the τ² driver was written —
   * `resolveDistillForm` reads `TAU_DISTILL_FORM`, refuses nothing and defaults to `lesson` — and it
   * could not be varied by a dispatch until the workflow passed the variable, which it now does from
   * `vars`. A repository variable is global: it is one experiment's setting applied to every queued
   * dispatch, two forms cannot be run side by side, and a forgotten value keys a run that its
   * registration never described. That is the shape R68 closed for the model and R84 for the thinking
   * regime, and this field is the third time the same fix is applied to the same defect.
   *
   * `trace` is deliberately not a value here: the unit decides it (`unit === 'trace' ? 'trace' : …`),
   * so a header that named it would be declaring a switch the lane never reads.
   */
  readonly distillForm?: string;
  /**
   * Whether this dispatch distils one correction per failed task, or the attempt's trace.
   *
   * R58 wrote that "a unit is a property of the experiment rather than of the run" and then left it in
   * `vars.TAU_DISTILL_UNIT` anyway — which is the same defect one field over, and it was live: when R56
   * was finally written, that variable still held `trace` from the recurrence arm, so a registration
   * whose store is built from corrections would have run the trace arm under its own name and its
   * artefact would have agreed with the variable rather than with the registration.
   */
  readonly distillUnit?: string;
  /**
   * Which trajectories teach: `edited` (the failures a correction was written for) or `all`.
   *
   * R62's entire treatment is this switch and its header named nothing, so the dispatch would have
   * read `vars.TAU_DISTILL_SCOPE` — the fifth time a switch that belongs to one experiment was kept
   * where every experiment reads it. The variable is still set to `all` from the round that first
   * needed it, which is what makes the defect live rather than theoretical: a correction arm
   * dispatched today would teach from every trajectory while its registration described a store
   * built from failures.
   */
  readonly distillScope?: string;
  /**
   * Whether this arm stops after the learning half, because the census is the reading.
   *
   * R118. A registration whose claim is about a *census* — how many replies were blank, how the four
   * states divided — is buying an evaluation it will not read: forty tasks resolve ±10pp, and R104's
   * own `pass^4` could not be ordered against anything. Learned from R104's `distillScope`: a switch
   * that belongs to one experiment and lives in a repository variable is dispatched under another
   * experiment's value, so this one is a header field and `prereg.ts` refuses a value that is not a
   * boolean rather than letting `''` read as false.
   */
  readonly learnOnly?: boolean;
  /**
   * Whether the store's recurrence pass runs on this unit.
   *
   * R121. `consolidateKnowledge` is invoked only under `distillUnit: trace`, and every arm since R104
   * runs `correction`, so the store has kept one item per correction while its own two censuses priced
   * 39-53 claims with support up to 5. The switch is a header rather than a repository variable for
   * R56's reason -- a global would let a dispatch publish the control under the treatment's name -- and
   * absent means the pass runs exactly where it always ran, so no older artefact is reinterpreted.
   */
  readonly consolidate?: boolean;
  /**
   * Whether this arm replays the learn half's cases with the store, to separate a misapplied item from a
   * wrong one.
   *
   * R132. Every held-out number this lane publishes mixes two failures — an item that is wrong and an item
   * that is right but applied where it does not belong — and R123's 56.7% harm share cannot say which. The
   * learn half already ran every training task with no memory, so replaying them with the store asks whether
   * an item repairs the case it was written from. It is a second paid phase over the same store, which is why
   * it is a registration's switch rather than something every dispatch inherits: a push run must not buy it,
   * and an arm whose question is a held-out score must not pay for a reading it will not quote.
   */
  readonly rehearsal?: boolean;
  /**
   * R133: whether the replay is compared with a fresh no-memory draw of the same tasks.
   *
   * A second paid phase, so it is a header and not a repository variable, and it is refused without
   * `rehearsal`: a comparison needs both sides.
   */
  readonly rehearsalControl?: boolean;
  /**
   * Which key the recurrence pass compares items by: their scope (the default) or the routine behind them.
   *
   * R124. R121 measured the default's cost — `scope.intent` is a phrase the distiller writes per episode, so
   * 64 items made 60 buckets and 4 of 2,016 pairs were tested. `routine` supplies the key the fold and the
   * merge census already share. Absent means the scope, which is what every artefact before R124 ran.
   */
  readonly consolidateKey?: 'scope' | 'routine';
  /**
   * Whether that key removes pairs or only describes them.
   *
   * R139. R121 and R124 both treated a key mismatch as a finding — two items filed differently are
   * not one claim — which the pass cannot know before it reads them. The store R137 wrote makes the
   * cost exact: **1,953** live pairs, **35** at or above the 0.60 floor, and **all 35 cross-key**, so
   * the pass could reach none of them and `sup2` stayed at 2 of 66 while the store held six
   * paraphrases of one sentence. `all` stops the key removing pairs; the claim guards still decide.
   *
   * Absent means `key`, which is what every artefact before this header measured. A registration
   * that names it without `consolidate: true` is refused for `consolidateKey`'s reason.
   */
  readonly consolidateLinkage?: 'key' | 'all';
  /**
   * How many distinct tasks must stand behind an item before the recall path may serve it.
   *
   * R141. Absent means 1, which serves every item and is what every artefact before this header measured.
   * The floor is applied after the recurrence pass, so the items it removes are the ones no second task
   * agreed with — R139 measured that every negative-net item in its arm was one of those. A floor above 1
   * therefore needs `consolidate: true`, since the support it reads is the pass's output.
   */
  readonly serveSupport?: number;
  /**
   * How far ahead of its runner-up the best candidate must be for the pack to be served at all.
   *
   * R123. The lane has served a pack on every request for twelve rounds and `served 162 of 162` was read as
   * coverage; it is a default, because the floor that would refuse a request was never above 0 and the first
   * rung that withholds anything withholds 87 of 162. Absent means 0, which serves every non-empty pack and
   * is what every artefact before R123 measured.
   *
   * A header rather than a repository variable for R56's reason: a global would let a dispatch publish the
   * control under the treatment's name. It is also the one switch here that changes what reaches the prompt
   * without changing the store, so the readback is `diagnostics.memory` rather than a census of items.
   */
  readonly speakMargin?: number;
  /**
   * R125: how many trials per task this arm buys, when it names a number.
   *
   * A `TAU_TRIALS` repository variable applies to every queued dispatch, which is the defect the `TAU_*`
   * audit was written against one layer up: an experiment's resolution is a property of the experiment.
   * Naming it here also lets the header be refused when the arm cannot fit one job — see the ceiling below.
   */
  readonly trials?: number;
  /**
   * The effect this registration claims, in percentage points, when it claims one.
   *
   * Absent on most headers, and its absence is a statement: R118 asks for a census and buys one arm,
   * which is right. Present, it commits the registration to two things a claim needs and an
   * experiment does not: a control arm to differ from, and a sample that could have resolved the
   * difference if it were there. R104 bought one arm and published a `pass^4`, and nothing in the
   * header had to say which of those two it was.
   */
  readonly effectClaimPp?: number;
  /**
   * The most claims one trace may teach, when this registration is a trace arm.
   *
   * R58's prose says "up to three claims per trace" and its header said nothing, so the dispatch read
   * `vars.TAU_TRACE_CLAIMS` — which held **6**, left there by the round that asked whether the cap
   * binds. A run at six is a different treatment from the one R58 describes, and a ceiling is neither
   * more nor less a property of the experiment than the unit it applies to.
   */
  readonly traceClaims?: number;
  /**
   * How many tasks the learning half draws, and how many the evaluation half scores.
   *
   * R86 was dispatched with one cap — `l4_tasks = 10` — and that cap silently bound *both* halves, so
   * a census of distillation faults bought five learning tasks, one failure and a single call. The two
   * numbers are in different units: the quantity a store question asks about is produced by the
   * learning half, and the evaluation only decides how much of the run is spent grading something the
   * registration may not report. Absent means the repository variables stand, exactly as before.
   */
  readonly trainTasks?: number;
  readonly testTasks?: number;
  /**
   * The ceiling on one stored record, in characters, when the unit is `raw`.
   *
   * R85 ran at the module default of 700 and clipped **twelve of twelve** records, which turned the
   * record arm into the summary arm it exists to be the control for. 700 was borrowed from R84's
   * 640-character *trace* statement ceiling, and a record is a question plus an answer rather than a
   * summary of one call: `eval/tools/record_length_census.py` puts the retail record length at p50
   * 744, p95 1260 and max 1532. Absent means the module default, so every published arm keeps the
   * reading it was published with.
   */
  readonly rawCeiling?: number;
  /**
   * The characters of knowledge one recall may carry, in characters.
   *
   * The other half of `rawCeiling`, and the half that was never registered. The two numbers are
   * coupled: a pack charges a fixed wrapper plus a line per item, so at 1,200 characters a record in
   * this arm's shape can state **810** and anything longer is dropped at render —
   * `maxStatementChars` measures it against the real renderer rather than deriving it a second time.
   * `eval/tools/record_length_census.py` puts 41.2% of the retail corpus above 810, so an arm that
   * raises the ceiling without raising the budget writes, for two records in five, text the model
   * never sees, and the artefact reports it as a request with nothing relevant.
   *
   * A registration that states both is checked — `prereg-pack.ts` refuses a ceiling above the capacity,
   * because the choice being made there is "write records to drop them" and it has to be made
   * deliberately rather than by inheritance. The check lives there and not here for the reason the
   * import-closure test enforces: this file is read by jobs that run *before* the build, so it cannot
   * reach the renderer that measures capacity. A registration that states only the ceiling keeps the
   * lane's 1,200 — the number every published arm ran with — and `prereg-caps` prints the capacity it
   * implies so the mismatch is visible in the dispatch log even where it is not refused.
   */
  readonly packBudget?: number;
  /**
   * How many items a pack may serve, when the arm wants fewer than the host would hand it.
   *
   * R134. The budget above bounds a pack in *characters*, and R133's readback showed what that leaves:
   * 3.975 items and 2,239 of a 2,400-character budget on every request, with 161 items dropped for size
   * over 40 requests. A character budget cannot state "one script", because how many scripts fit depends
   * on how long the distiller happened to write them — so an arm whose treatment is "the agent is handed
   * one procedure instead of four" needs a count, not a length.
   *
   * Absent keeps the host's room, which is what every arm published before this header ran with. The
   * host clamps it the same way it clamps a request's `limit`: a declared count is the arm's decision, and
   * a pack cannot be emptied by a registration that asks for zero.
   */
  readonly packLimit?: number;
  /**
   * The list of learn-half failures this arm rebuilds its store from, as a path inside the repository.
   *
   * R91. R90's readback showed that the store is a *draw*: it is made from whichever learn tasks failed,
   * the learn half is one trial per task, and two runs of the same configuration wrote 12 and 15
   * corrections with 8 ids in common. A registration that changes one variable therefore could not,
   * until this key existed, differ by one variable — the store moved underneath the treatment.
   *
   * The value is a path rather than an id so the list itself is in the diff a reviewer reads, and it is
   * restricted to `eval/pins/` so a header cannot point at a file that arrived from somewhere else. The
   * list is small (one line per failed task), it is priced against the pinned τ² corpus in the same
   * checkout, and a run that carries it skips the learn half entirely — 57 episodes it no longer pays
   * for, and a store that is identical across two dispatches by construction rather than by luck.
   */
  readonly storePin?: string;
  /**
   * The store both memory arms are served from, R309.
   *
   * `storePin` fixed *which tasks* taught and left the distiller free; R308 measured what that leaves: two
   * arms, one list, 16 items against 17, and `memory − held` moving five points between two runs of one
   * grid. A snapshot fixes the items themselves, so a dispatch that names one is a grid whose two memory
   * arms are served the same store by construction rather than by luck — which is the only form of the
   * three-arm decomposition in which `selection` is a measurement of *choosing* rather than of *writing*.
   *
   * Restricted to `eval/stores/*.json` for the reason every pin is restricted to `eval/pins/`: a header a
   * paid dispatch reads must not be able to name a file outside the repository, and a directory whose
   * contents are a diff is what makes the treatment reviewable. Refused together with `storePin`: a
   * restored store has no learn half for a pin to describe, and the driver refuses the pair outright.
   */
  readonly storeFile?: string;
  /**
   * Whether this arm runs the split the benchmark publishes.
   *
   * R92. τ² ships `data/tau2/domains/<domain>/split_tasks.json` with **74 train and 40 test** tasks for
   * retail. This lane has always cut the corpus itself (`TRAIN_SHARE = 0.5` → 57/57), so its held-out
   * halves were sets the benchmark does not define — and the competitor's 67.5% is measured on the 40.
   * A number produced on a different split cannot be ranked against one produced on this one, whatever
   * the metric agrees on.
   *
   * `official` is the document's own direction and `official-swapped` the reverse; absent means the lane
   * cuts the pool as every arm before R92 did, which keeps their readings as published.
   */
  readonly taskSplit?: string;
  /**
   * The share of the pool the learning half takes, on a split this lane cuts itself.
   *
   * R142. `TAU_TRAIN_SHARE` has existed since the lane was written and no registration has ever stated
   * it, so the boundary between learning and evaluation has been a repository variable — the same defect
   * class the store pin and the serve floor were moved out of for: a dispatch that changes the held-out
   * population without saying so produces a number nobody can compare to its predecessor.
   *
   * Stated as a share rather than as counts, because the pool is the corpus's: `0.5` over retail's 114
   * tasks is 57/57 and stays 57/57 when the corpus is re-listed, which two counts would not. Refused
   * together with `taskSplit`, because the benchmark's own halves are not cut by a share and a header
   * that named both would be read by one line and ignored by the other.
   */
  readonly trainShare?: number;
  /**
   * The benchmark release this registration's number is about.
   *
   * R92. The port to v1.0.1 was forced by a dispatch that died on a file v0.2.0 does not ship, and by the
   * finding that 0 of 114 retail task bodies survive the boundary — so the release is not a property of the
   * machine a run happened on, it is part of what the number means. Stating it here makes the two places a
   * release can be chosen (this header and `vars.TAU_VERSION`) comparable, and the driver refuses a run
   * whose pinned release differs from the one the registration names.
   *
   * Absent means the registration makes no claim, which is what every arm before R92 says: their numbers
   * were produced on v0.2.0, before the artefact carried a release at all.
   */
  readonly release?: string;
  /**
   * The recall queries this arm replays, as a path inside the repository.
   *
   * R92. A pack is a function of (store, query, pack options). R91 held the first fixed and the pack still
   * moved — `meanChars` 1,812.1 against R90's 1,825.3, coverage p50 0.2857 against 0.28 — because the query
   * is the user simulator's sampled first turn and no arm had ever recorded it. A pack experiment (one
   * store, two floors, two diversities, two budgets) prices its options only if the question is held fixed.
   *
   * Absent is the honest default for any arm quoting an absolute benchmark number: a fixed phrasing is a
   * retrieval stimulus no user types, and pinning one would be measuring against a sentence the corpus does
   * not contain. The key exists so that a *pack* arm can say it held the question, and so that the value it
   * names is in the diff rather than in a job variable.
   */
  readonly queryPin?: string;
  /**
   * Where the admitted items are served from: the recall pack, or a prefix of the system prompt.
   *
   * R55.1's second arm. It is not a tidiness switch: the SOTA holder's published cell injects *every*
   * admitted guideline into the system prompt in both ReAct phases, with no retrieval and no budget —
   * 31 bullets, billed twice a turn — while this lane serves 1.42 items through a 1,200-character pack.
   * Two different doses, and until this key existed neither could be named in a registration, which is
   * why Appendix N's comparison has been arithmetic rather than a measurement.
   */
  readonly packMode?: string;
  /**
   * Whether a scope-matched rule must share a word with the request before it may be served.
   *
   * R150's switch, and the third axis of a serve. `RecallQuery.anchoring` has always been a published
   * contract — `'scope'` lets structure alone justify a rule, `'lexical'` requires a word in common — and
   * the τ² lane has only ever run the first, because no registration could name the second. It is not a
   * `packMode`: that names where a pack is served from, and a filter on what may appear inside it is a
   * different question with a different default.
   */
  readonly serveAnchor?: string;
  /**
   * Whether a registration bounds how far one item may travel inside the phase.
   *
   * R152's switch, and the first serving policy this lane has registered that acts on *allocation* rather
   * than on selection: every other gate here decides whether a pack is served, and this one decides which
   * item fills it. The cap is not in the header because it is arithmetic over the store the run will build
   * (`ceil(requests / servable)`); the header names the policy, and the artefact records the number it
   * resolved to, so a registration can be graded on a share it could not have known in advance.
   */
  readonly serveRotation?: string;
  /**
   * What the pack is made of at serve time: the block the store rendered, or one sentence written for this
   * request and discarded once the episode is over.
   *
   * R204. Every arm before it injected the block, so `rendered` is the default and an absent header is that
   * arm. `guidance` is the transient arm: the same records are read, one model call turns them into one
   * sentence for the request at hand, and nothing is written back — so the store is the same size at the end
   * of the phase as at the start, which is the one property that separates this arm from every lesson arm
   * in the record.
   *
   * It is a header rather than a dispatch input because it changes what the model reads: an arm served the
   * other body under this registration's name is a different treatment wearing the same label, which is the
   * defect the floor, the form, the unit, the shape and the rotation before it were all moved here to close.
   */
  readonly serveBody?: string;
  /**
   * The unit this registration's packs are written in: one line per failure, or one per routine.
   *
   * R109's switch, registered the same way the pack mode is and for the same reason: the arm is one
   * variable, and a variable that lives only in a repository setting is global — one registration's
   * unit applied to every queued dispatch, with no way to run the other one beside it.
   */
  readonly packShape?: string;
  /**
   * Which bar this registration's absolute score is graded by: a point estimate, or an interval's
   * lower bound.
   *
   * R120. R119's file states its bar in prose — "to be called above 0.575 the interval's lower bound
   * must clear it, which needs p ≥ 0.75" — while the gate compared a point to `published + 5pp`. One
   * dispatch, two bars, and the gate's was the lenient one: a run at 0.63 would have been green under a
   * registration that says the claim cannot be made below 0.75. A bar that lives only in prose is a bar
   * the gate cannot read, so it becomes a header, and the gate states which of the two it applied.
   *
   * Absent means `point`, because that is what every dispatch before R120 ran and an artefact's verdict
   * must not change retrospectively because a second ruler was added to the file.
   */
  readonly claimRuler?: 'point' | 'interval';
  /**
   * Whether this registration's dispatch asks the model to think.
   *
   * R84 asks a question the record cannot answer without it: R82 measured the expensive backbone 6.00pp
   * **below** the cheap one on the same 350 questions, paired, and the only regime it held fixed is this
   * switch. `SOTA_THINKING` is a **repository variable**, which is the shape R68 closed for the model —
   * one registration's setting is every queued dispatch's setting, and two regimes cannot be run side by
   * side. The dispatch menu is full at twenty-five inputs, so the header is where the regime belongs:
   * a property of the experiment, read before the first call, and refused if the variable disagrees with
   * it rather than silently preferred by either.
   *
   * Absent means the variable decides, which is what every registration before R84 is.
   */
  readonly thinking?: 'on' | 'off';
  /** One bullet per prediction: a claim that can be checked against the artefact. */
  readonly prediction: readonly string[];
  /** One bullet per condition under which the stage is abandoned. */
  readonly refutation: readonly string[];
  readonly file: string;
};

export type PreregProblem = {
  readonly where: string;
  readonly problem: string;
};

/**
 * The gate names a LongMemEval lane record carries as its verdict object.
 *
 * The tau2 protocol numbers its gates (`V1` … `V56`); `memory-lane-dispatch` does not. Its artefact
 * has a `verdicts` object with four booleans and no numeric gate list, so a registration naming the
 * LongMemEval lane as the experiment it describes had no gate it could declare, and R486's
 * registration was pushed without a header and failed the repository gate. Accepting the four
 * verdict names is the honest vocabulary — they are the exact fields the record is judged by, not a
 * translation layer that would let a registration name a gate the lane never emits.
 */
export const MEMORY_LANE_GATE_NAMES = [
  'ceilingRespected',
  'planComplete',
  'judgeComplete',
  'promptsHashed',
] as const;

/** A token a header's `gates` list accepts: a tau2 gate code, or one of the LongMemEval verdicts. */
export function isGateToken(token: string): boolean {
  return /^V\d+$/.test(token) || (MEMORY_LANE_GATE_NAMES as readonly string[]).includes(token);
}

export type PreregReading = {
  readonly prereg: Prereg | undefined;
  readonly problems: readonly PreregProblem[];
};

const REQUIRED_KEYS = ['id', 'step', 'opened', 'arms', 'sample', 'gates'] as const;
/**
 * The optional keys, all of which keep a registration opened before them valid.
 *
 * `trainDomain`/`testDomain`/`recallDomain` were added by R54 for a reason the lane had
 * already paid for: R51 registered three predictions about a within-scenario run, and the
 * dispatch inherited `TAU_TEST_DOMAIN=airline` from a repository variable set for the
 * transfer arm, so the readback graded a retail store answering airline questions. The
 * scenario is a property of the experiment, exactly as the recall floor is, and a property
 * of the experiment belongs in the registration rather than in whichever variable happened
 * to be set the day it ran.
 */
const HEADER_KEYS = [
  ...REQUIRED_KEYS,
  'recallFloor',
  'facadePair',
  'facadeNotes',
  'facadeShapes',
  'trainDomain',
  'testDomain',
  'recallDomain',
  'plantedArms',
  'temperature',
  'looTargets',
  'offset',
  'backbone',
  'split',
  'lane',
  'distillForm',
  'distillUnit',
  'distillScope',
  'learnOnly',
  'rehearsal',
  'rehearsalControl',
  'consolidate',
  'consolidateKey',
  'consolidateLinkage',
  'serveSupport',
  'speakMargin',
  'trials',
  'effectClaimPp',
  'traceClaims',
  'trainTasks',
  'testTasks',
  'rawCeiling',
  'packBudget',
  'packLimit',
  'storePin',
  'storeFile',
  'taskSplit',
  'trainShare',
  'queryPin',
  'release',
  'packMode',
  'packShape',
  'serveAnchor',
  'serveRotation',
  'serveBody',
  'claimRuler',
  'thinking',
] as const;

/**
 * The splits a header may name.
 *
 * Stated here rather than imported from the lane so a registration can be read — and `pnpm check`
 * can validate every header on every push — without a dependency on the file that runs the run. A
 * registration naming a split the lane cannot serve would otherwise be discovered by the first model
 * call of a paid dispatch, which is the class of check this file exists to move earlier.
 */
/**
 * The task splits a registration may name, and the two directions of the published one.
 *
 * R143. One document (`split_tasks.json`) states the boundary and two directions read it: the store learns
 * from its train half and answers its test half, or the reverse. The pair is a cross-fit — every task is
 * answered by a memory that never saw it, and the two arms pool to the whole corpus — which is the only
 * population on this lane that can resolve a ten-point effect. A share, a percentage or a count would be a
 * boundary this repository chose; these two are the boundary the benchmark chose, read either way round.
 */
const TASK_SPLITS: ReadonlySet<string> = new Set(['official', 'official-swapped']);
const HEADER_SPLITS: ReadonlySet<string> = new Set(['minidev', 'dev', 'train']);

/**
 * The three roles S2c assigns, and the only three a header may name.
 *
 * No synonyms, for the reason `thinking` has none: a header is read by every later dispatch and
 * compared against a rule, so a role spellable as `sota` or `leaderboard` or `Product` is a role that
 * cannot be compared. The member order is the order of the S2c table, product first.
 */
const HEADER_LANES: ReadonlySet<string> = new Set(['product', 'transfer', 'hostile']);

/**
 * The forms the distiller can be asked for, minus `trace`.
 *
 * Mirrors `resolveDistillForm`'s accepted set, which is the one the lane can actually render. Stated
 * here rather than imported because a registration is checked on every push, without the driver, and
 * because a divergence between the two lists should be a failing test rather than an import edge.
 */
const HEADER_FORMS: ReadonlySet<string> = new Set(['lesson', 'procedure', 'repair', 'lexicon']);

/** The two units `resolveDistillUnit` accepts, and nothing else: `correction` is the published one. */
const HEADER_UNITS: ReadonlySet<string> = new Set(['correction', 'trace', 'raw']);

/** The two populations `resolveDistillScope` accepts: the failures, or every trajectory. */
const HEADER_SCOPES: ReadonlySet<string> = new Set(['edited', 'all']);

/** The two spellings a boolean header field may take. `1`/`yes` are refused: a header is prose. */
const HEADER_BOOLEANS: ReadonlySet<string> = new Set(['true', 'false']);

/** The two places a pack may be served from. `retrieved` is the lane's own protocol. */
const HEADER_PACK_MODES: ReadonlySet<string> = new Set(['retrieved', 'prefix']);
/**
 * The two bars an absolute score can be graded by, spelled here for `HEADER_PACK_MODES`' reason.
 *
 * `point` is `score >= published + bar`. `interval` is `score - halfWidth(score, n) > published`: the
 * registration's own sentence, made readable by the gate instead of restated in a comment.
 */
const HEADER_CLAIM_RULERS: ReadonlySet<string> = new Set(['point', 'interval']);
/**
 * The two units, spelled here for `HEADER_PACK_MODES`' reason and one of its own.
 *
 * It was imported from the core package first, and `prereg-imports.test.ts` refused it: reading a
 * registration happens before anything is built, so this file's relative closure may not reach a package
 * whose entry point is `dist/`. That guard is right and the import was wrong. A copy risks drift, so the
 * test beside the pack's own plan asserts the two sets are equal — the drift is caught by a test rather
 * than by a comment asking future editors to be careful.
 */
export const HEADER_PACK_SHAPES: ReadonlySet<string> = new Set(['per-failure', 'collapse']);

/**
 * The two anchors a registration may name, taken from the module that resolves them.
 *
 * R150. Spelled once: a header that accepted a value the wire refuses would be a registration naming a filter
 * the run cannot apply, and the readback would grade the arm the header described rather than the one that ran.
 */
const HEADER_SERVE_ANCHORS: ReadonlySet<string> = new Set(SERVE_ANCHORS);

/**
 * The serving policies a header may name.
 *
 * R152. Spelled once, for the reason the anchor set above is: a header that accepted a mode the driver
 * refuses would be a registration naming a policy no run can apply.
 */
const HEADER_SERVE_ROTATIONS: ReadonlySet<string> = new Set(SERVE_ROTATIONS);

/**
 * The bodies a pack may be made of, spelled once for the reason above.
 *
 * R204. Two values and no synonyms, because the artefact compares this string across folds: an arm that
 * declared `per-request` and one that declared `guidance` would be one treatment under two names, and the
 * pool key would separate two halves of the same experiment.
 */
export const HEADER_SERVE_BODIES: ReadonlySet<string> = new Set(['rendered', 'guidance']);

/**
 * The largest number of episodes one dispatch carries.
 *
 * Measured, not assumed: R123a and R124 each spent about 165 minutes on 160 episodes **including** the
 * learning half, which is 0.75 minutes an episode plus roughly 40 for the store, against a 240-minute job
 * limit. A registration above this is not wrong about the science; it is wrong about the machine.
 */
export const DISPATCH_EPISODE_CEILING = 300;
const LANE_LIST = 'product, transfer or hostile';
type HeaderKey = (typeof HEADER_KEYS)[number];

/** A bullet has to carry a claim; ten characters is a draft marker with punctuation. */
const MIN_CLAIM = 20;

/**
 * Angle brackets and the two words a draft is marked with.
 *
 * Assembled from pieces because the repository audit forbids those words in source, and a
 * validator that trips the check it is part of would be a joke at its own expense.
 */
const DRAFT_WORDS = ['TO' + 'DO', 'TB' + 'D'];
const PLACEHOLDER = new RegExp(`<[^>\\n]*>|\\b(${DRAFT_WORDS.join('|')})\\b`);

function isHeaderKey(key: string): key is HeaderKey {
  return (HEADER_KEYS as readonly string[]).includes(key);
}

/**
 * Split the document into its header and its body.
 *
 * A missing header is reported as one problem rather than as six missing fields: the file is
 * the wrong shape, and listing the consequences of that hides the cause.
 */
function splitDocument(markdown: string): {
  readonly header: readonly string[] | undefined;
  readonly body: string | undefined;
  readonly problems: readonly PreregProblem[];
} {
  const lines = markdown.split('\n');
  if (lines[0]?.trim() !== '---') {
    return { header: undefined, body: undefined, problems: [{ where: 'header', problem: 'the file must open with a --- header block' }] };
  }
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (close === -1) {
    return { header: undefined, body: undefined, problems: [{ where: 'header', problem: 'the header block is never closed' }] };
  }
  return { header: lines.slice(1, close), body: lines.slice(close + 1).join('\n'), problems: [] };
}

/** `key: value` pairs, with the two list-valued keys split on commas. */
function readHeader(
  lines: readonly string[],
  problems: PreregProblem[],
): Map<HeaderKey, string> {
  const values = new Map<HeaderKey, string>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf(':');
    if (at === -1) {
      problems.push({ where: `header '${trimmed}'`, problem: 'expected key: value' });
      continue;
    }
    const key = trimmed.slice(0, at).trim();
    const value = trimmed.slice(at + 1).trim();
    if (!isHeaderKey(key)) {
      problems.push({ where: `header '${key}'`, problem: `unknown key; known keys are ${HEADER_KEYS.join(', ')}` });
      continue;
    }
    if (values.has(key)) {
      problems.push({ where: `header '${key}'`, problem: 'declared twice' });
      continue;
    }
    values.set(key, value);
  }
  return values;
}

/** The bullets under a `## <name>` heading, up to the next heading of the same or higher level. */
function sectionBullets(body: string, name: string): readonly string[] | undefined {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${name.toLowerCase()}`);
  if (start === -1) return undefined;
  const bullets: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('## ')) break;
    if (trimmed.startsWith('- ')) {
      const claim = trimmed.slice(2).trim();
      if (claim !== '') bullets.push(claim);
    }
  }
  return bullets;
}

/**
 * Read a pre-registration, and say everything that stops it being one.
 *
 * `file` is used for two things: the id has to agree with it (so a renamed file cannot claim
 * to be another stage's registration) and every problem names it, because a repository full
 * of these needs the message to point at the file rather than at a line in a validator.
 */
export function readPrereg(markdown: string, file: string): PreregReading {
  const { header, body, problems } = splitDocument(markdown);
  if (header === undefined || body === undefined) return { prereg: undefined, problems };

  const collected: PreregProblem[] = [...problems];
  const values = readHeader(header, collected);

  for (const key of REQUIRED_KEYS) {
    if (!values.has(key)) collected.push({ where: `header '${key}'`, problem: 'is required' });
  }

  const floorText = values.get('recallFloor');
  let recallFloor: number | undefined;
  if (floorText !== undefined) {
    const parsed = Number(floorText);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      collected.push({
        where: `header 'recallFloor'`,
        problem: 'is not a finite number in the unit interval',
      });
    } else {
      recallFloor = parsed;
    }
  }

  const pairText = values.get('facadePair');
  let facadePair: Prereg['facadePair'];
  if (pairText !== undefined) {
    if (pairText !== 'as-is-floored' && pairText !== 'off') {
      collected.push({
        where: `header 'facadePair'`,
        problem: `must be 'as-is-floored' or 'off', received '${pairText}'`,
      });
    } else {
      facadePair = pairText;
    }
  }

  const notesText = values.get('facadeNotes');
  let facadeNotes: Prereg['facadeNotes'];
  if (notesText !== undefined) {
    if (notesText !== 'three-level' && notesText !== 'off') {
      collected.push({
        where: `header 'facadeNotes'`,
        problem: `must be 'three-level' or 'off', received '${notesText}'`,
      });
    } else {
      facadeNotes = notesText;
    }
  }
  if (facadeNotes === 'three-level' && facadePair === 'as-is-floored') {
    collected.push({
      where: `header 'facadeNotes'`,
      problem: 'a three-level note arm and a paired recall facade vary two treatments in one dispatch',
    });
  }

  const shapesText = values.get('facadeShapes');
  let facadeShapes: Prereg['facadeShapes'];
  if (shapesText !== undefined) {
    if (shapesText !== 'two-unit' && shapesText !== 'off') {
      collected.push({
        where: `header 'facadeShapes'`,
        problem: `must be 'two-unit' or 'off', received '${shapesText}'`,
      });
    } else {
      facadeShapes = shapesText;
    }
  }
  // One dispatch varies one thing. Checked here as well as in the driver because a registration that
  // declares two treatments is refused at read time, before a dispatch is queued and paid for, and the
  // driver's refusal is the second line of defence rather than the only one.
  if (facadeShapes === 'two-unit' && facadePair === 'as-is-floored') {
    collected.push({
      where: `header 'facadeShapes'`,
      problem: 'a two-unit arm and a paired recall facade vary two treatments in one dispatch',
    });
  }
  if (facadeShapes === 'two-unit' && facadeNotes === 'three-level') {
    collected.push({
      where: `header 'facadeShapes'`,
      problem: 'a two-unit arm and a three-level note arm vary two treatments in one dispatch',
    });
  }
  // A unit is not a pack mode: `packShape` names the one unit a single-unit dispatch renders, and this
  // header renders both. Declaring both would leave the driver two answers to one question.
  if (facadeShapes === 'two-unit' && values.get('packShape') !== undefined) {
    collected.push({
      where: `header 'facadeShapes'`,
      problem: "a two-unit arm renders both units, so 'packShape' cannot also name one",
    });
  }
  // R111: a fold's supply is the store's, and the store's supply is the population's.
  //
  // R104 is why. Its premise quotes R99's census — 73 records, 53 routines, ten of them taught by
  // two tasks — and it declared no population, so the dispatch resolved `TAU_DISTILL_SCOPE` from a
  // repository variable that was empty and the driver fell back to `edited`: fifteen corrections
  // from fifteen failures instead of seventy-three from every trajectory. Fifteen records cannot
  // hold the ten corroborated routines the arm's own premise is about, so the treatment that was
  // dispatched is not the treatment that was registered, and nothing in the header said which
  // population the claim lived in. Every other switch in this family — the floor, the pair, the note
  // levels, the units, the form — is refused when a two-unit arm leaves it to a variable, because a
  // variable is global and the fold is exactly the treatment whose supply it decides.
  if (facadeShapes === 'two-unit' && values.get('distillScope') === undefined) {
    collected.push({
      where: `header 'facadeShapes'`,
      problem:
        'a two-unit arm folds a store, and the store is the population: declare distillScope ' +
        "(edited or all) so the supply the claim is about is the registration's rather than a variable's",
    });
  }

  if (facadePair === 'as-is-floored' && (recallFloor === undefined || recallFloor <= 0)) {
    collected.push({
      where: `header 'facadePair'`,
      problem: 'a paired facade needs a positive recallFloor declared in the same registration',
    });
  }

  // R54: the scenario pair. A domain is a lowercase word, not a path or an expression, because
  // it is pasted into `TAU_TRAIN_DOMAIN` and a value that means something to a shell is a value
  // that can change the experiment between the registration and the run.
  const domainOf = (key: 'trainDomain' | 'testDomain' | 'recallDomain'): string | undefined => {
    const text = values.get(key);
    if (text === undefined) return undefined;
    if (!/^[a-z][a-z0-9]*$/.test(text)) {
      collected.push({
        where: `header '${key}'`,
        problem: `'${text}' is not a scenario name such as retail or airline`,
      });
      return undefined;
    }
    return text;
  };
  const trainDomain = domainOf('trainDomain');
  const testDomain = domainOf('testDomain');
  const recallDomain = domainOf('recallDomain');
  if (recallDomain !== undefined && trainDomain !== undefined && recallDomain !== trainDomain) {
    collected.push({
      where: `header 'recallDomain'`,
      problem:
        'must equal trainDomain: recall is asked in the store\'s own scenario, and a third ' +
        'domain is an experiment no registration has a prediction about',
    });
  }
  if (recallDomain !== undefined && trainDomain === undefined) {
    collected.push({
      where: `header 'recallDomain'`,
      problem: 'needs trainDomain declared beside it, or the pair it is checked against is a variable',
    });
  }

  // R57: the planted arms, one job each. A name is a lowercase word because it is pasted into
  // `TAU_PLANTED_RULES` and indexed into `eval/planted/<domain>.json`; a name with punctuation in it
  // would be an arm nobody can dispatch and a file nobody can find. Duplicates are refused rather
  // than collapsed: two legs writing the same artefact directory is a race, not a repeat.
  const plantedText = values.get('plantedArms');
  let plantedArms: readonly string[] | undefined;
  if (plantedText !== undefined) {
    const names = plantedText
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
    if (names.length === 0) {
      collected.push({ where: `header 'plantedArms'`, problem: 'declares no arm' });
    }
    for (const name of names) {
      if (!/^[a-z][a-z0-9-]*$/.test(name)) {
        collected.push({
          where: `header 'plantedArms'`,
          problem: `'${name}' is not an arm name such as near or adversarial`,
        });
      }
    }
    if (new Set(names).size !== names.length) {
      collected.push({ where: `header 'plantedArms'`, problem: 'an arm is listed twice' });
    }
    plantedArms = names;
  }

  const id = values.get('id') ?? '';
  const stem = file.slice(file.lastIndexOf('/') + 1).replace(/\.md$/, '');
  if (id !== '' && id !== stem) {
    collected.push({ where: 'header id', problem: `'${id}' does not match the file name '${stem}'` });
  }
  const step = values.get('step') ?? '';
  if (step !== '' && !/^[A-Z]\d+(\.\d+)*[a-z]?$/.test(step)) {
    collected.push({ where: 'header step', problem: `'${step}' is not a stage identifier such as R8.3` });
  }
  const opened = values.get('opened') ?? '';
  if (opened !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(opened) || Number.isNaN(Date.parse(opened)))) {
    collected.push({ where: 'header opened', problem: `'${opened}' is not a calendar date` });
  }
  const arms = listOf(values.get('arms') ?? '', collected);
  // R70: the temperature, which every draw in a run is sampled at.
  //
  // The bound is closed at zero now, and it used to be open, for a reason the first version stated and
  // then applied to the wrong set of registrations: "a zero here is a deterministic run wearing a
  // sampling arm's name, and it would be reported as a pool of identical draws without saying so."
  // That is exactly right **for a registration that declares a `sample-<n>` arm**, and it is wrong for
  // every other one — a run of `none` and `loo` at temperature zero is the lane's ordinary
  // deterministic form, and R77 cannot be registered at all without expressing it.
  //
  // So the rule follows the reason rather than the number: a sampling arm at zero is refused, because
  // its five draws would be one draw reported five times; a registration without one may pin zero,
  // because there is no pool for it to degenerate.
  const temperatureText = values.get('temperature');
  let sampleTemperature: number | undefined;
  if (temperatureText !== undefined) {
    const parsed = Number(temperatureText);
    const sampled = arms.some((arm) => arm.startsWith('sample-'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2) {
      collected.push({
        where: `header 'temperature'`,
        problem: `'${temperatureText}' is not a finite number in [0, 2]`,
      });
    } else if (parsed === 0 && sampled) {
      collected.push({
        where: `header 'temperature'`,
        problem: 'is zero for a registration that runs a sample-<n> arm, whose draws would all be one draw',
      });
    } else {
      sampleTemperature = parsed;
    }
  }
  // R82: the backbone, which is the one variable that registration moves.
  //
  // A model id is a lowercase word with dashes, dots and at most one `provider/` prefix — the shape
  // `splitProvider` understands — because it is pasted into `SOTA_MODEL` and compared to the id the
  // client actually sends. A value the lane cannot send is refused here rather than at the first call.
  const backboneText = values.get('backbone');
  let backbone: string | undefined;
  if (backboneText !== undefined) {
    if (!/^[a-z0-9][a-z0-9._-]*([:/][a-z0-9][a-z0-9._-]*)?$/i.test(backboneText)) {
      collected.push({
        where: `header 'backbone'`,
        problem:
        `'${backboneText}' is not a model id such as deepseek-flash, deepseek/deepseek-flash or ` +
        'zhipu:glm-4.7-flashx',
      });
    } else {
      backbone = backboneText;
    }
  }

  // The split, which is the other half of the population `sample` only half describes.
  //
  // Validated against the three the workflow offers rather than against a pattern: a header is read
  // before its dispatch spends anything, and `Dev` or `minidev2` would be a dispatch the lane cannot
  // serve finding out at the first model call.
  const splitText = values.get('split');
  let split: string | undefined;
  if (splitText !== undefined) {
    if (!HEADER_SPLITS.has(splitText)) {
      collected.push({
        where: `header 'split'`,
        problem: `'${splitText}' is not one of ${[...HEADER_SPLITS].join(', ')}`,
      });
    } else {
      split = splitText;
    }
  }

  // Which lane may quote this run. Read here rather than inferred at report time because the report
  // is written by whoever is holding the number, and that is exactly the layer that got it wrong.
  const laneText = values.get('lane');
  let lane: string | undefined;
  if (laneText !== undefined) {
    if (!HEADER_LANES.has(laneText)) {
      collected.push({
        where: `header 'lane'`,
        problem: `'${laneText}' is not one of ${LANE_LIST}`,
      });
    } else {
      lane = laneText;
    }
  }

  // The shape of claim the distiller is asked for. R56's one variable, and the third instance of a
  // switch that could only be varied by a repository variable — one experiment's setting applied to
  // every queued dispatch, with nothing in the registration to contradict it.
  const formText = values.get('distillForm');
  let distillForm: string | undefined;
  if (formText !== undefined) {
    if (!HEADER_FORMS.has(formText)) {
      collected.push({
        where: `header 'distillForm'`,
        problem: `'${formText}' is not one of ${[...HEADER_FORMS].join(', ')}`,
      });
    } else {
      distillForm = formText;
    }
  }

  // Which trajectory teaches this dispatch. R58 declared it a property of the experiment and left it in
  // a variable; the variable still held the other arm's value three weeks later.
  const unitText = values.get('distillUnit');
  let distillUnit: string | undefined;
  if (unitText !== undefined) {
    if (!HEADER_UNITS.has(unitText)) {
      collected.push({
        where: `header 'distillUnit'`,
        problem: `'${unitText}' is not one of ${[...HEADER_UNITS].join(', ')}`,
      });
    } else {
      distillUnit = unitText;
    }
  }

  // Which trajectories teach. R62's one variable, and the fifth switch to move out of a repository
  // variable — a header that names it makes the two populations dispatchable side by side.
  const scopeText = values.get('distillScope');
  let distillScope: string | undefined;
  if (scopeText !== undefined) {
    if (!HEADER_SCOPES.has(scopeText)) {
      collected.push({
        where: `header 'distillScope'`,
        problem: `'${scopeText}' is not one of ${[...HEADER_SCOPES].join(', ')}`,
      });
    } else {
      distillScope = scopeText;
    }
  }

  // R121: whether the store's recurrence pass runs on this unit. A boolean rather than a mode name,
  // because the pass has one meaning and the question is only whether it is invoked — `distillUnit`
  // already decides which items it would see.
  const consolidateText = values.get('consolidate');
  let consolidate: boolean | undefined;
  if (consolidateText !== undefined) {
    if (!HEADER_BOOLEANS.has(consolidateText)) {
      collected.push({
        where: `header 'consolidate'`,
        problem: `'${consolidateText}' is not one of ${[...HEADER_BOOLEANS].join(', ')}`,
      });
    } else {
      consolidate = consolidateText === 'true';
    }
  }
  // R124: the key the pass compares items by. Only meaningful when the pass runs, so a registration that
  // names it without `consolidate: true` is refused rather than silently measured as the control.
  const consolidateKeyText = values.get('consolidateKey');
  let consolidateKey: 'scope' | 'routine' | undefined;
  if (consolidateKeyText !== undefined) {
    if (consolidateKeyText !== 'scope' && consolidateKeyText !== 'routine') {
      collected.push({
        where: `header 'consolidateKey'`,
        problem: `'${consolidateKeyText}' is not one of scope, routine`,
      });
    } else {
      consolidateKey = consolidateKeyText;
    }
  }
  if (consolidateKey !== undefined && consolidate !== true) {
    collected.push({
      where: `header 'consolidateKey'`,
      problem: 'the key decides how the recurrence pass compares items, so it needs consolidate: true',
    });
  }
  // R139: the key is a prior or it is a verdict, and that is a second decision. Read here so a misspelt
  // value refuses the registration rather than being resolved to the control inside a dispatch.
  const consolidateLinkageText = values.get('consolidateLinkage');
  let consolidateLinkage: 'key' | 'all' | undefined;
  if (consolidateLinkageText !== undefined) {
    if (consolidateLinkageText !== 'key' && consolidateLinkageText !== 'all') {
      collected.push({
        where: `header 'consolidateLinkage'`,
        problem: `'${consolidateLinkageText}' is not one of key, all`,
      });
    } else {
      consolidateLinkage = consolidateLinkageText;
    }
  }
  // R141: the support floor. Read here so a misspelt value refuses the registration rather than resolving to
  // the control inside a dispatch — and so the round that names it has to say what it expects to be removed.
  const serveSupportText = values.get('serveSupport');
  let serveSupport: number | undefined;
  if (serveSupportText !== undefined) {
    if (!/^[0-9]+$/.test(serveSupportText)) {
      collected.push({
        where: `header 'serveSupport'`,
        problem: `'${serveSupportText}' is not a non-negative integer`,
      });
    } else {
      serveSupport = Number(serveSupportText);
    }
  }
  if (consolidateLinkage !== undefined && consolidate !== true) {
    collected.push({
      where: `header 'consolidateLinkage'`,
      problem: 'the linkage decides whether the recurrence pass filters pairs, so it needs consolidate: true',
    });
  }
  // R141's floor and the pass it reads. Without the recurrence pass every item is written from one
  // correction, so its support is 1 by construction and a floor above 1 retires the whole store: the arm
  // would serve no memory at all under the treatment's name. Refused here rather than measured there,
  // because a transfer that fell to zero for this reason reads exactly like a floor that did not work.
  if (serveSupport !== undefined && serveSupport > 1 && consolidate !== true) {
    collected.push({
      where: `header 'serveSupport'`,
      problem: 'the floor reads the support the recurrence pass computes, so a floor above 1 needs consolidate: true',
    });
  }
  // R121's switch and the unit it cannot apply to. `raw` writes one verbatim event per episode and the
  // pass merges claims; asking for both is not an arm, and a dispatch that ran it would score a store the
  // registration does not describe.
  if (consolidate === true && distillUnit === 'raw') {
    collected.push({
      where: `header 'consolidate'`,
      problem: 'the recurrence pass merges claims and the raw unit stores episodes, so it cannot run there',
    });
  }
  // Whether the arm stops after the learning half. Its claim is a census, and an evaluation it will
  // not read is the cheapest thing on this roster to not buy.
  const learnOnlyText = values.get('learnOnly');
  let learnOnly: boolean | undefined;
  if (learnOnlyText !== undefined) {
    if (!HEADER_BOOLEANS.has(learnOnlyText)) {
      collected.push({
        where: `header 'learnOnly'`,
        problem: `'${learnOnlyText}' is not one of ${[...HEADER_BOOLEANS].join(', ')}`,
      });
    } else {
      learnOnly = learnOnlyText === 'true';
    }
  }

  // R132: the replay of the learn half's own cases. A second paid phase, so the header states it and the
  // dispatch inherits it -- and a `learnOnly` arm refuses it. The first version of this refusal said the arm
  // "would have nothing to pair against", which is false: the replay pairs against the **learn** half's
  // rewards, and a learn-only arm runs that half. What is actually wrong with the combination is what the arm
  // would publish -- a store graded on the cases it was written from, as its only result -- and a refusal that
  // names the wrong reason is worse than none, because it prices a fix (change the pairing) that is not needed.
  const rehearsalText = values.get('rehearsal');
  let rehearsal: boolean | undefined;
  if (rehearsalText !== undefined) {
    if (!HEADER_BOOLEANS.has(rehearsalText)) {
      collected.push({
        where: `header 'rehearsal'`,
        problem: `'${rehearsalText}' is not one of ${[...HEADER_BOOLEANS].join(', ')}`,
      });
    } else {
      rehearsal = rehearsalText === 'true';
    }
  }
  if (rehearsal === true && learnOnly === true) {
    collected.push({
      where: `header 'rehearsal'`,
      problem:
        'a learnOnly arm publishes no held-out reading, so a replay would be its only result -- a store ' +
        'graded on the cases it was written from',
    });
  }

  // R133: the control is the denominator the replay's four cells do not have. It is refused without the
  // rehearsal, because a second no-memory baseline that nothing is compared against is a phase whose only
  // product is a bill.
  const rehearsalControlText = values.get('rehearsalControl');
  let rehearsalControl: boolean | undefined;
  if (rehearsalControlText !== undefined) {
    if (!HEADER_BOOLEANS.has(rehearsalControlText)) {
      collected.push({
        where: `header 'rehearsalControl'`,
        problem: `'${rehearsalControlText}' is not one of ${[...HEADER_BOOLEANS].join(', ')}`,
      });
    } else {
      rehearsalControl = rehearsalControlText === 'true';
    }
  }
  if (rehearsalControl === true && rehearsal !== true) {
    collected.push({
      where: `header 'rehearsalControl'`,
      problem: 'a control is a comparison, and this registration buys no rehearsal for it to be compared with',
    });
  }

  // R123: the gate on whether a pack is served. A number, and refusing a negative or non-finite one
  // matters more than usual here: `0` is the default and it is *not* "off" — it is "serve every non-empty
  // pack" — so a misspelt value that fell back to 0 would publish the control under the treatment's name.
  const speakMarginText = values.get('speakMargin');
  let speakMargin: number | undefined;
  if (speakMarginText !== undefined) {
    const parsed = Number(speakMarginText);
    if (!Number.isFinite(parsed) || parsed < 0) {
      collected.push({
        where: `header 'speakMargin'`,
        problem: `'${speakMarginText}' is not a finite number >= 0`,
      });
    } else {
      speakMargin = parsed;
    }
  }
  // A learning-only arm serves no pack, so a margin on it would be a switch with nothing to gate — the
  // same defect as `consolidateKey` without `consolidate`. Refused here rather than read as inert.
  if (speakMargin !== undefined && learnOnly === true) {
    collected.push({
      where: `header 'speakMargin'`,
      problem: 'a learnOnly arm serves no pack, so a margin has nothing to withhold',
    });
  }

  // R125: the trial count, refused when the arm cannot be paid for in one job.
  //
  // The ceiling is measured rather than assumed: two dispatches at 160 episodes took 169 and 162 minutes
  // including the learning half, which is 0.75 minutes an episode plus about 40, against a 240-minute job
  // limit. 300 episodes is therefore the largest arm one dispatch carries, and a registration above it is
  // not wrong about the science — it is wrong about the machine, and the fix is a split rather than a
  // smaller claim.
  const trialsText = values.get('trials');
  let trials: number | undefined;
  if (trialsText !== undefined) {
    const parsed = Number(trialsText);
    if (!Number.isInteger(parsed) || parsed < 1) {
      collected.push({
        where: `header 'trials'`,
        problem: `'${trialsText}' is not a whole number of trials >= 1`,
      });
    } else {
      trials = parsed;
      const tasks = Number(values.get('testTasks') ?? 40);
      const episodes = parsed * (Number.isFinite(tasks) && tasks > 0 ? tasks : 40);
      if (episodes > DISPATCH_EPISODE_CEILING) {
        collected.push({
          where: `header 'trials'`,
          problem:
            `${String(parsed)} trial(s) over ${String(tasks)} task(s) is ${String(episodes)} episode(s), ` +
            `above the ${String(DISPATCH_EPISODE_CEILING)} one 240-minute job carries at the measured ` +
            '0.75 minutes an episode; split the arm rather than shrinking the claim',
        });
      }
    }
  }

  // R132: the replay is two more halves of episodes on the same clock, and a job that outlives its limit
  // produces nothing — the failure mode is not a refusal but a cancelled run whose learning half was paid for.
  // The learn half runs once and the replay runs it again, so a rehearsal arm carries `trials * testTasks +
  // 2 * trainTasks` episodes. Only checked when the registration states both caps, because a cap of "all" is
  // not a number this file can read without the benchmark's task list.
  if (rehearsal === true) {
    const testTasks = Number(values.get('testTasks') ?? 40);
    const trainTasks = Number(values.get('trainTasks') ?? 40);
    const armTrials = trials ?? 4;
    // The third pass is the control replay, which runs the learn half a third time with the store off.
    const passes = rehearsalControl === true ? 3 : 2;
    // Both counts are already the lane's forty when the header omits them, and a header that states one the
    // parser refused never reaches a reader: `episodes` is NaN and no ceiling is compared. The two `> 0 ? : 40`
    // fallbacks that stood here were unreachable for that reason and are deleted rather than covered -- the
    // count a registration declares and the count its arm carries are the same number or the arm is refused.
    const episodes = armTrials * testTasks + passes * trainTasks;
    if (episodes > DISPATCH_EPISODE_CEILING) {
      collected.push({
        where: `header 'rehearsal'`,
        problem:
          // The two counts printed are the two the arithmetic used, not the two the header happened to spell:
          // a header of `trainTasks: all` resolves to 40 and a sentence reporting `NaN learned` beside a total
          // computed from 40 is a reading whose own numbers do not reconstruct it (the audit record 34.168's family).
          `a replay adds the learn half a second time, so this arm carries ${String(episodes)} episode(s) ` +
          `(${String(armTrials)} x ${String(testTasks)} evaluated + ${String(passes)} x ${String(trainTasks)} ` +
          'learned), above ' +
          `the ${String(DISPATCH_EPISODE_CEILING)} one 240-minute job carries at the measured 0.75 minutes an ` +
          'episode; lower the trial count or split the arm',
      });
    }
  }

  // The effect this registration claims, when it claims one. A number rather than a boolean, because
  // the question it has to answer is not "does this arm claim an effect" but "could this sample have
  // seen the effect it claims" — and only the size of the claim can be compared with the floor.
  const claimText = values.get('effectClaimPp');
  let effectClaimPp: number | undefined;
  if (claimText !== undefined) {
    const parsed = Number(claimText);
    if (!Number.isFinite(parsed)) {
      collected.push({
        where: `header 'effectClaimPp'`,
        problem: `'${claimText}' is not a number of percentage points`,
      });
    } else {
      effectClaimPp = parsed;
    }
  }

  // Which ceiling a trace arm runs at. R60 made the ceiling a switch and left it in a variable; R58's
  // text assumes three and the variable held six.
  const claimsText = values.get('traceClaims');
  let traceClaims: number | undefined;
  if (claimsText !== undefined) {
    const parsed = Number(claimsText);
    if (
      !Number.isInteger(parsed) ||
      parsed < TRACE_CLAIM_RANGE.min ||
      parsed > TRACE_CLAIM_RANGE.max
    ) {
      collected.push({
        where: `header 'traceClaims'`,
        problem: `'${claimsText}' is not an integer in ${String(TRACE_CLAIM_RANGE.min)}..${String(
          TRACE_CLAIM_RANGE.max,
        )}`,
      });
    } else {
      traceClaims = parsed;
    }
  }

  /** A cap on one half of the split: a whole number of tasks, zero meaning every one of them. */
  const cap = (key: 'trainTasks' | 'testTasks'): number | undefined => {
    const text = values.get(key);
    if (text === undefined) return undefined;
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed < 0) {
      collected.push({ where: `header '${key}'`, problem: `'${text}' is not a count of tasks` });
      return undefined;
    }
    return parsed;
  };
  const trainTasks = cap('trainTasks');
  const testTasks = cap('testTasks');

  /**
   * The record ceiling: a whole number of characters above the truncation marker.
   *
   * Two characters is the marker's own length, and a record sliced to it is a record whose entire
   * text is " …" -- stored, counted, and serving nothing. `rawLogInterpreterFor` refuses the same
   * value at the boundary; the duplication is deliberate, because a header is validated on every
   * push and a dispatch is paid for once.
   */
  const rawCeiling = ((): number | undefined => {
    const text = values.get('rawCeiling');
    if (text === undefined) return undefined;
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed < 3) {
      collected.push({
        where: `header 'rawCeiling'`,
        problem: `'${text}' is not a ceiling a record can fit in`,
      });
      return undefined;
    }
    return parsed;
  })();

  /**
   * The pack's budget, and the ceiling checked against what it can carry.
   *
   * The check is only made when both numbers are declared, and that is a deliberate limit rather than a
   * convenience: every arm published before this header ran at 1,200 and keeps the reading it was
   * published with, and a validator that refused those retroactively would be editing finished runs
   * rather than preventing the next mistake. A registration that states both is making a decision about
   * the pair, and the decision is checked.
   */
  const packBudget = ((): number | undefined => {
    const text = values.get('packBudget');
    if (text === undefined) return undefined;
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed < 1) {
      collected.push({
        where: `header 'packBudget'`,
        problem: `'${text}' is not a budget a pack can carry in characters`,
      });
      return undefined;
    }
    return parsed;
  })();

  const packLimit = ((): number | undefined => {
    const text = values.get('packLimit');
    if (text === undefined) return undefined;
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed < 1) {
      collected.push({
        where: `header 'packLimit'`,
        problem: `'${text}' is not a number of items a pack can serve`,
      });
      return undefined;
    }
    return parsed;
  })();

  // Where the admitted items are served from. R55.1's second arm, and the seventh switch to move out of
  // a repository variable: an arm that renders every admitted item into the system prompt is a different
  // treatment from one that retrieves two, and a run that cannot say which it ran measured neither.
  /**
   * The pinned failure list, and the shape a path has to have to be one.
   *
   * R91. The path is restricted to `eval/pins/*.json` rather than merely "a path": a header read by a
   * paid dispatch must not be able to name a file outside the repository, and the restriction is also
   * what makes the list reviewable — every pin lives in one directory whose contents are a diff.
   */
  const storePinText = values.get('storePin');
  let storePin: string | undefined;
  if (storePinText !== undefined) {
    if (!/^eval\/pins\/[A-Za-z0-9._-]+\.json$/.test(storePinText)) {
      collected.push({
        where: `header 'storePin'`,
        problem: `'${storePinText}' is not a pin under eval/pins/`,
      });
    } else {
      storePin = storePinText;
    }
  }

  /**
   * The snapshot the memory arms are served from, held to the same rule as a pin.
   *
   * The regex and the directory are different and the reason is the same: one reviewable directory, no
   * path that leaves the repository, and the file itself in the diff.
   */
  const storeFileText = values.get('storeFile');
  let storeFile: string | undefined;
  if (storeFileText !== undefined) {
    if (!/^eval\/stores\/[A-Za-z0-9._-]+\.json$/.test(storeFileText)) {
      collected.push({
        where: `header 'storeFile'`,
        problem: `'${storeFileText}' is not a snapshot under eval/stores/`,
      });
    } else {
      storeFile = storeFileText;
    }
  }
  if (storeFile !== undefined && storePin !== undefined) {
    collected.push({
      where: `headers 'storeFile' and 'storePin'`,
      problem:
        'a restored store has no learn half, so the pin would name a variable that changed nothing — ' +
        'unset storePin rather than leave it to be credited with the result',
    });
  }

  /**
   * The published split, and the values that name it.
   *
   * A header that could say `half` or `0.65` would be a share by another spelling, and the whole point of
   * this key is that the boundary is read from the corpus's own file rather than chosen by a number.
   *
   * R143 adds the second value: `official-swapped` runs the same document with the halves exchanged, so two
   * arms — one each way — are a cross-fit over the whole corpus in which every task is answered by a memory
   * that never saw it. The direction is still the benchmark's, which is why it is a value of this key rather
   * than a header of its own.
   */
  const taskSplitText = values.get('taskSplit');
  let taskSplit: string | undefined;
  if (taskSplitText !== undefined) {
    if (!TASK_SPLITS.has(taskSplitText)) {
      collected.push({
        where: `header 'taskSplit'`,
        problem: `'${taskSplitText}' is not one of ${[...TASK_SPLITS].join(', ')}`,
      });
    } else {
      taskSplit = taskSplitText;
    }
  }

  /**
   * The share this lane cuts its own boundary at, when the arm states one.
   *
   * A share is a decimal and nothing else: `half`, `50%` and `0.5` are three spellings of one number and
   * only one of them is a number, which is the rule `taskSplit` follows for the same reason — a header a
   * later dispatch compares against a variable must not be interpretable in two ways. Zero and one are
   * refused by value rather than by range: a share of one holds nothing out, and a share of zero learns
   * from nothing, and both would produce a run whose two halves are one half.
   */
  const trainShareText = values.get('trainShare');
  let trainShare: number | undefined;
  if (trainShareText !== undefined) {
    const parsed = /^0?\.[0-9]+$/.test(trainShareText) ? Number(trainShareText) : Number.NaN;
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= 1) {
      collected.push({
        where: `header 'trainShare'`,
        problem: `'${trainShareText}' is not a share strictly between zero and one`,
      });
    } else {
      trainShare = parsed;
    }
  }
  // Both would be read by one line and ignored by the other: the benchmark's halves are not cut by a
  // share, and a registration that names both has stated a boundary it cannot have.
  if (trainShare !== undefined && taskSplit !== undefined) {
    collected.push({
      where: `headers 'taskSplit' and 'trainShare'`,
      problem: 'a registration names the split or its share, never both',
    });
  }

  /**
   * The query pin, held to the same rule as the store pin.
   *
   * Same directory, same restriction, same reason: a header read by a paid dispatch must not be able to
   * name a file outside the repository, and every pin living in one reviewable directory is what makes the
   * pinned stimulus part of the diff rather than part of the job configuration.
   */
  const queryPinText = values.get('queryPin');
  let queryPin: string | undefined;
  if (queryPinText !== undefined) {
    if (!/^eval\/pins\/[A-Za-z0-9._-]+\.json$/.test(queryPinText)) {
      collected.push({
        where: `header 'queryPin'`,
        problem: `'${queryPinText}' is not a pin under eval/pins/`,
      });
    } else {
      queryPin = queryPinText;
    }
  }

  // R92: a tag, not a range and not a branch. The driver compares it against the release the workflow
  // pinned, so a header that says `latest` or `v1.0` would be a claim nothing can hold it to.
  const releaseText = values.get('release');
  let release: string | undefined;
  if (releaseText !== undefined) {
    if (!/^v\d+\.\d+\.\d+$/.test(releaseText)) {
      collected.push({
        where: `header 'release'`,
        problem: `'${releaseText}' is not a release tag (v<major>.<minor>.<patch>)`,
      });
    } else {
      release = releaseText;
    }
  }

  const packShapeText = values.get('packShape');
  let packShape: string | undefined;
  if (packShapeText !== undefined) {
    if (!HEADER_PACK_SHAPES.has(packShapeText)) {
      collected.push({
        where: `header 'packShape'`,
        problem: `'${packShapeText}' is not one of ${[...HEADER_PACK_SHAPES].join(', ')}`,
      });
    } else {
      packShape = packShapeText;
    }
  }

  const packModeText = values.get('packMode');
  let packMode: string | undefined;
  if (packModeText !== undefined) {
    if (!HEADER_PACK_MODES.has(packModeText)) {
      collected.push({
        where: `header 'packMode'`,
        problem: `'${packModeText}' is not one of ${[...HEADER_PACK_MODES].join(', ')}`,
      });
    } else {
      packMode = packModeText;
    }
  }

  const serveAnchorText = values.get('serveAnchor');
  let serveAnchor: string | undefined;
  if (serveAnchorText !== undefined) {
    if (!HEADER_SERVE_ANCHORS.has(serveAnchorText)) {
      collected.push({
        where: `header 'serveAnchor'`,
        problem: `'${serveAnchorText}' is not one of ${[...HEADER_SERVE_ANCHORS].join(', ')}`,
      });
    } else {
      serveAnchor = serveAnchorText;
    }
  }

  // R152: the serving policy. Refused on an unknown spelling like the anchor above, because a mode the
  // driver does not know would run the identity and the registration would be graded on a treatment it
  // never declared. `off` is accepted and means the same request as an absent key — a registration is
  // allowed to state that it relies on the default, which is what makes a rotation arm's control explicit.
  const serveRotationText = values.get('serveRotation');
  let serveRotation: string | undefined;
  if (serveRotationText !== undefined) {
    if (!HEADER_SERVE_ROTATIONS.has(serveRotationText)) {
      collected.push({
        where: `header 'serveRotation'`,
        problem: `'${serveRotationText}' is not one of ${[...HEADER_SERVE_ROTATIONS].join(', ')}`,
      });
    } else {
      serveRotation = serveRotationText;
    }
  }

  // R204: what the pack is made of. Refused on an unknown spelling like the two above, and for the same
  // reason: a body the driver does not know would run the block under the transient arm's name.
  const serveBodyText = values.get('serveBody');
  let serveBody: string | undefined;
  if (serveBodyText !== undefined) {
    if (!HEADER_SERVE_BODIES.has(serveBodyText)) {
      collected.push({
        where: `header 'serveBody'`,
        problem: `'${serveBodyText}' is not one of ${[...HEADER_SERVE_BODIES].join(', ')}`,
      });
    } else {
      serveBody = serveBodyText;
    }
  }

  const claimRulerText = values.get('claimRuler');  let claimRuler: 'point' | 'interval' | undefined;
  if (claimRulerText !== undefined) {
    if (!HEADER_CLAIM_RULERS.has(claimRulerText)) {
      collected.push({
        where: `header 'claimRuler'`,
        problem: `'${claimRulerText}' is not one of ${[...HEADER_CLAIM_RULERS].join(', ')}`,
      });
    } else {
      claimRuler = claimRulerText === 'interval' ? 'interval' : 'point';
    }
  }

  // The thinking regime, which R84 needs and which has no dispatch field to live in.
  //
  // Two values and no synonyms. `SOTA_THINKING` accepts `enabled`, `disabled`, `true` and `false`
  // because a human types it into a variable box once; a header is read by every later dispatch and
  // compared against that variable, so a declaration spelled four ways is a declaration that cannot be
  // compared. Refused here rather than at the first call, like every other header value.
  const thinkingText = values.get('thinking');
  let thinking: 'on' | 'off' | undefined;
  if (thinkingText !== undefined) {
    if (thinkingText !== 'on' && thinkingText !== 'off') {
      collected.push({
        where: `header 'thinking'`,
        problem: `'${thinkingText}' is not on or off`,
      });
    } else {
      thinking = thinkingText;
    }
  }

  // A plan path is read by the lane, so a path outside the repository is either a typo or a dispatch
  // reading whatever the runner happens to have there. Refused here rather than at read time, because a
  // registration's header is checked before its dispatch spends anything.
  const looTargetsText = values.get('looTargets');
  let looTargets: string | undefined;
  if (looTargetsText !== undefined) {
    const segments = looTargetsText.split('/');
    if (
      looTargetsText === '' ||
      looTargetsText.startsWith('/') ||
      segments.includes('..') ||
      !looTargetsText.endsWith('.json')
    ) {
      collected.push({
        where: `header 'looTargets'`,
        problem: `'${looTargetsText}' is not a repository-relative .json path`,
      });
    } else {
      looTargets = looTargetsText;
    }
  }

  const gates = listOf(values.get('gates') ?? '', collected);
  for (const gate of gates) {
    if (!isGateToken(gate)) {
      collected.push({
        where: 'header gates',
        problem: `'${gate}' is not a gate code such as V30, nor a LongMemEval verdict such as ceilingRespected`,
      });
    }
  }
  if (new Set(gates).size !== gates.length) {
    collected.push({ where: 'header gates', problem: 'a gate is listed twice' });
  }
  const sampleText = values.get('sample') ?? '';
  const sample = Number(sampleText);
  if (sampleText !== '' && (!Number.isInteger(sample) || sample < 1)) {
    collected.push({ where: 'header sample', problem: `'${sampleText}' is not a positive integer` });
  }
  // An offset is a count of skipped questions, so zero is a legal value and a negative one is not.
  // A header that said `offset: -1` would otherwise be read as "start at the beginning" by a slice
  // and as "start one early" by a reader, which is the kind of disagreement a header exists to stop.
  let offset: number | undefined;
  const offsetText = values.get('offset');
  if (offsetText !== undefined) {
    const parsed = Number(offsetText);
    if (!Number.isInteger(parsed) || parsed < 0) {
      collected.push({
        where: 'header offset',
        problem: `'${offsetText}' is not a non-negative integer`,
      });
    } else {
      offset = parsed;
    }
  }

  const placeholder = PLACEHOLDER.exec(markdown);
  if (placeholder !== null) {
    collected.push({ where: 'body', problem: `unfilled placeholder '${placeholder[0]}'` });
  }

  for (const [name, label] of [['prediction', 'prediction'], ['refutation', 'refutation']] as const) {
    const bullets = sectionBullets(body, name === 'prediction' ? 'Prediction' : 'Refutation');
    if (bullets === undefined) {
      collected.push({ where: `## ${capitalise(label)}`, problem: 'section is missing' });
      continue;
    }
    if (bullets.length === 0) {
      collected.push({ where: `## ${capitalise(label)}`, problem: 'section has no bullet' });
      continue;
    }
    for (const bullet of bullets) {
      if (bullet.length < MIN_CLAIM) {
        collected.push({ where: `## ${capitalise(label)}`, problem: `'${bullet}' is too short to be a claim` });
      }
    }
  }

  // A claimed effect is a relation between three header fields, so no single field's parser can
  // check it: the claim, the sample that would have to resolve it, and the arms that could differ.
  // Run here, after every field is parsed and before anything is returned, it can report a header
  // that is wrong in both ways at once rather than one round trip at a time.
  if (effectClaimPp !== undefined) {
    for (const problem of claimAgainstResolution({ effectClaimPp, sample, arms }).problems) {
      collected.push({ where: `header 'effectClaimPp'`, problem });
    }
  }

  const prediction = sectionBullets(body, 'Prediction') ?? [];
  const refutation = sectionBullets(body, 'Refutation') ?? [];
  if (collected.length > 0) return { prereg: undefined, problems: collected };
  return {
    prereg: {
      id,
      step,
      opened,
      arms,
      sample,
      gates,
      ...(offset === undefined ? {} : { offset }),
      ...(recallFloor === undefined ? {} : { recallFloor }),
      ...(facadePair === undefined ? {} : { facadePair }),
      ...(facadeNotes === undefined ? {} : { facadeNotes }),
      ...(looTargets === undefined ? {} : { looTargets }),
      ...(trainDomain === undefined ? {} : { trainDomain }),
      ...(testDomain === undefined ? {} : { testDomain }),
      ...(recallDomain === undefined ? {} : { recallDomain }),
      ...(plantedArms === undefined ? {} : { plantedArms }),
      ...(sampleTemperature === undefined ? {} : { sampleTemperature }),
      ...(backbone === undefined ? {} : { backbone }),
      ...(split === undefined ? {} : { split }),
      ...(lane === undefined ? {} : { lane }),
      ...(distillForm === undefined ? {} : { distillForm }),
      ...(distillUnit === undefined ? {} : { distillUnit }),
      ...(distillScope === undefined ? {} : { distillScope }),
      ...(learnOnly === undefined ? {} : { learnOnly }),
      ...(rehearsal === undefined ? {} : { rehearsal }),
      ...(rehearsalControl === undefined ? {} : { rehearsalControl }),
      ...(consolidate === undefined ? {} : { consolidate }),
      ...(consolidateKey === undefined ? {} : { consolidateKey }),
      ...(consolidateLinkage === undefined ? {} : { consolidateLinkage }),
      ...(serveSupport === undefined ? {} : { serveSupport }),
      ...(serveBody === undefined ? {} : { serveBody }),
      ...(speakMargin === undefined ? {} : { speakMargin }),
      ...(trials === undefined ? {} : { trials }),
      ...(effectClaimPp === undefined ? {} : { effectClaimPp }),
      ...(traceClaims === undefined ? {} : { traceClaims }),
      ...(trainTasks === undefined ? {} : { trainTasks }),
      ...(testTasks === undefined ? {} : { testTasks }),
      ...(rawCeiling === undefined ? {} : { rawCeiling }),
      ...(packBudget === undefined ? {} : { packBudget }),
      ...(packLimit === undefined ? {} : { packLimit }),
      ...(storePin === undefined ? {} : { storePin }),
      ...(storeFile === undefined ? {} : { storeFile }),
      ...(taskSplit === undefined ? {} : { taskSplit }),
      ...(trainShare === undefined ? {} : { trainShare }),
      ...(queryPin === undefined ? {} : { queryPin }),
      ...(release === undefined ? {} : { release }),
      ...(packMode === undefined ? {} : { packMode }),
      ...(claimRuler === undefined ? {} : { claimRuler }),
      ...(packShape === undefined ? {} : { packShape }),
      ...(serveAnchor === undefined ? {} : { serveAnchor }),
      ...(serveRotation === undefined ? {} : { serveRotation }),
      ...(facadeShapes === undefined ? {} : { facadeShapes }),
      ...(thinking === undefined ? {} : { thinking }),
      prediction,
      refutation,
      file,
    },
    problems: [],
  };
}

/**
 * The planted arms one dispatch runs, as the matrix a workflow fans out over.
 *
 * `['']` rather than `[]` when a registration plants nothing: a matrix with no values is not a job at
 * all, and `''` is the value the driver already reads as "plant nothing" — so the unplanted leg needs
 * no branch in the lane and no second code path in the workflow.
 */
export function plantedArmMatrix(prereg: Prereg): readonly string[] {
  const arms = prereg.plantedArms ?? [];
  return arms.length === 0 ? [''] : [...arms];
}

function capitalise(text: string): string {
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

function listOf(raw: string, problems: PreregProblem[]): readonly string[] {
  const parts = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (parts.length === 0) problems.push({ where: 'header', problem: 'a comma-separated list is required' });
  return parts;
}

/**
 * The gate a run fails when its pre-registration is missing or malformed.
 *
 * Kept here rather than in the runner so that a dispatch, a test and an artefact review all
 * judge the file the same way.
 */
export function preregGate(reading: PreregReading, name = 'preregistration'): RunGate {
  if (reading.prereg === undefined) {
    const first = reading.problems[0];
    return {
      code: 'V30',
      name,
      ok: false,
      detail:
        first === undefined
          ? 'no pre-registration'
          : `${reading.problems.length} problem(s) in the pre-registration, first at ${first.where}: ${first.problem}`,
    };
  }
  const { id, arms, sample } = reading.prereg;
  return {
    code: 'V30',
    name,
    ok: true,
    detail: `${id} fixes ${arms.join(', ')} at n=${sample} with ${reading.prereg.gates.join(', ')}`,
  };
}

export type GateAgreement = {
  readonly ok: boolean;
  readonly detail: string;
};

/**
 * The gate code out of the id an artefact records.
 *
 * An artefact names a gate `V17-net-sign` and a header names it `V17`: the code is the part the two
 * files have in common and the slug is a reading aid for whoever opens the JSON. A gate whose id
 * carries no slug is already a code, which is why the separator is searched for rather than assumed.
 */
function gateCode(gate: string): string {
  const at = gate.indexOf('-');
  return at === -1 ? gate : gate.slice(0, at);
}

/**
 * The gate list a pre-registration names, against the gate list its run emitted.
 *
 * R16's header was written by copying R15's file: seven transfer gates, when the arm set was four
 * dose points and a replica and the run could only emit the ten gates every dispatch emits. The
 * pre-registration passed validation, the run passed its gates, and the two disagreed — which is
 * the same defect as R12's admission, R13's ledger and R15's V14/V17, a field that was true when
 * it was written and silently stopped being true when the thing it described changed.
 *
 * It is checked here, offline, because both sides of the claim are files: the header in `prereg/`
 * and the `gates` array in the artefact. A dispatch cannot see this — it holds one of the two —
 * but the repository holds both, and `eval:protocol` reads them for every artefact that names a
 * pre-registration.
 *
 * Equality in both directions is the point. A gate the file names and the run never emits means
 * the file describes a different experiment; a gate the run emits and the file does not name means
 * the run was judged by a criterion it was not registered against.
 */
export function preregGateAgreement(prereg: Prereg, emitted: readonly string[]): GateAgreement {
  const declared = new Set(prereg.gates);
  // An artefact names a gate `V17-net-sign` and a header names it `V17`: the code is the part the
  // two files have in common, and the slug is a reading aid for whoever opens the JSON. Comparing
  // the two as written would fail every gate whose artefact id carries a name, which is all of
  // them.
  const ran = new Set(emitted.map(gateCode));
  const absent = prereg.gates.filter((gate) => !ran.has(gate));
  const unnamed = [...ran].filter((gate) => !declared.has(gate));
  if (absent.length === 0 && unnamed.length === 0) {
    return {
      ok: true,
      detail: `${declared.size} declared gate(s), every one emitted and none unannounced`,
    };
  }
  const parts: string[] = [];
  if (absent.length > 0) parts.push(`declares ${absent.join(', ')}, which the run never emitted`);
  if (unnamed.length > 0) parts.push(`does not name ${unnamed.join(', ')}, which the run emitted`);
  return { ok: false, detail: parts.join('; ') };
}


/**
 * Whether a registration enables the within-run paired facade.
 *
 * The workflow feeds this straight into `TAU_FACADE_PAIR`. A registration that
 * is absent, `off`, or was refused by `readPrereg` can never enable a pair, so
 * a dispatch cannot turn on two facades without a pre-registration that also
 * declares the floor it will apply.
 */
export function facadePairSwitch(prereg: Prereg): boolean {
  return prereg.facadePair === 'as-is-floored';
}

/**
 * Whether the arms a dispatch buys are the arms its registration declares.
 *
 * The sampled arms travel in `SOTA_ARMS` — a dispatch input — while the registration declares the
 * same list in its header. Two representations of one fact, and this repository has paid for that
 * shape three times: `retry-values` was registered while the arm did not exist, `sample-5-exec`
 * existed as a parseable formula but not as a name in `OPTIONAL_ARMS`, and R67's dispatch read
 * `gated,oracle` from the menu default while its file said something else entirely. `pnpm check`
 * validates the header against `OPTIONAL_ARMS`; until now nothing compared it with the thing the run
 * actually buys, which is the only comparison that matters at run time.
 *
 * `none` and `full` are always measured and are not always written into a header, so they are dropped
 * from both sides before the comparison. Order is not a fact here: the lanes fan arms out and sort
 * their own output, so both sides are sorted before they are reported.
 *
 * The relation is **equality, in both directions**, and the first version of this function got that
 * wrong in a way worth recording. It asked only whether every declared arm was bought — which is
 * vacuously true when the header declares nothing beyond the baselines, and R72's header declares
 * exactly `full`. A dispatch of `gated,oracle` against it passed the check, ran a different
 * experiment from the one the file describes, and spent 7,235 calls before the budget forecast
 * noticed the arithmetic. "Every element of the empty set is bought" is true and useless; the arm a
 * run buys that its registration never names is the failure mode that costs money, and it is the one
 * the one-directional reading cannot see.
 *
 * The counter-argument for containment was R66: its header names `retry-values` while its dispatch
 * bought `retry-blank,retry-values`, because a treatment without its control is not a measurement.
 * The answer is to write the control into the header — it is the commitment, and a commitment that
 * omits half of what it buys is the defect, not the dispatch. R66's header now names both.
 */
export function armsAgainstRegistration(
  prereg: Pick<Prereg, 'arms'> | undefined,
  requested: Iterable<string>,
): {
  readonly ok: boolean;
  readonly declared: readonly string[];
  readonly requested: readonly string[];
  readonly unbought: readonly string[];
  readonly undeclared: readonly string[];
} {
  const declared = essentialArms(prereg?.arms ?? []);
  const bought = essentialArms(requested);
  const unbought = declared.filter((arm) => !bought.includes(arm));
  const undeclared = bought.filter((arm) => !declared.includes(arm));
  // A registration with no header is a hand run: there is no claim to disagree with.
  const ok = prereg === undefined || (unbought.length === 0 && undeclared.length === 0);
  return { ok, declared, requested: bought, unbought, undeclared };
}

/** A registration's claimed effect beside the smallest effect its own sample could resolve. */
export type ClaimResolution = {
  readonly ok: boolean;
  /** The claimed effect in percentage points, or `null` when the header claims none. */
  readonly claimPp: number | null;
  /**
   * The minimum detectable difference at **complete discordance**, in percentage points.
   *
   * Complete discordance is the floor of the floor: it assumes every pair changed hands, which no
   * run does, so this is the smallest effect the design could resolve under the most favourable
   * outcome it could possibly have. A claim below it is unresolvable before the run starts rather
   * than merely unlikely after it, and that is the only kind of resolution statement that can be
   * made about a registration — the discordance is not known until the run is paid for.
   */
  readonly floorPp: number | null;
  readonly problems: readonly string[];
};

/**
 * Whether a registration could resolve the effect it claims.
 *
 * Two things follow from claiming an effect rather than asking for a census, and the header had no
 * way to say either before this. First, a claim needs a control: R104 bought `memory` alone and
 * published a `pass^4` against a published bar, which is a comparison between a run and a number
 * from another paper rather than between two arms of one dispatch. Second, a claim needs a sample
 * that could have seen it: the τ² lane's whole retail split at k=4 is 460 episodes, and even there
 * the floor is 13.06pp, so a 5pp claim on this lane is not a measurement of anything.
 *
 * Both checks report together. A reader who fixes the arm list and is then told about the sample has
 * been sent round the same loop twice for one edit.
 */
export function claimAgainstResolution(
  prereg: Pick<Prereg, 'effectClaimPp' | 'sample' | 'arms' | 'testTasks'> | undefined,
): ClaimResolution {
  if (prereg?.effectClaimPp === undefined) return { ok: true, claimPp: null, floorPp: null, problems: [] };
  const claimPp = prereg.effectClaimPp;
  // The unit matters and it is not `sample`. `sample` is episodes everywhere on this record, and a
  // paired delta is measured over **tasks**: the τ² pair artefact reads `paired: 68` for a dispatch
  // whose registration says `sample: 272`, because one task contributes four episodes and one
  // pairing. A floor computed over 272 would be 16.99pp where the truth is 33.98pp — the same
  // arithmetic, a denominator eighteen points too generous, and a gate that passes claims its own
  // design cannot see. `testTasks` is the task count when a header states one; a BIRD header has no
  // such field because a question and a task are the same thing there.
  const resolvedOn = prereg.testTasks ?? prereg.sample;
  const floorPp = detectableDelta(resolvedOn, 1) * 100;
  const problems: string[] = [];
  if (!(claimPp > 0)) {
    problems.push(
      `a claimed effect of ${String(claimPp)}pp is not a claim about a difference; a registration ` +
        `that claims none should omit 'effectClaimPp' rather than write a positive that is not one`,
    );
  } else if (claimPp <= floorPp) {
    problems.push(
      `a claim of ${claimPp.toFixed(2)}pp on ${String(resolvedOn)} paired tasks cannot be resolved: ` +
        `this design's floor is ${floorPp.toFixed(2)}pp even if every pair disagrees, so the run ` +
        `could not see the effect it was bought to measure`,
    );
  }
  // The arms are counted before the baselines are filtered: `none` and `full` are a control and a
  // treatment, and `essentialArms` removes both, which would leave a two-arm BIRD header reading as
  // a single arm and a one-arm L4 header reading as none.
  const distinct = [...new Set(prereg.arms)].sort();
  if (distinct.length < 2) {
    // The whole list is named rather than its first element: `distinct[0] ?? ''` would have been a
    // fallback no branch can reach, and a join needs none.
    const named = distinct.length === 0 ? 'nothing' : distinct.map((arm) => `'${arm}'`).join(', ');
    problems.push(
      `a registration that claims an effect must buy a control: its arms name only ${named}, ` +
        `so no delta of its own exists`,
    );
  }
  return { ok: problems.length === 0, claimPp, floorPp, problems };
}

/**
 * How a dispatch's population disagrees with the one its registration names.
 *
 * `sample` has been in the header since the first registration and nothing ever compared it with
 * what the lane actually drew: R77 declares `sample: 2000` and the dispatch passed `SOTA_LIMIT=2000`
 * because a person copied the number, which is not the same thing as a refusal. The same shape has
 * already cost this repository twice — R67 read its arms from a menu default while its file said
 * something else, and `SOTA_MODEL`/`SOTA_SAMPLE_TEMPERATURE` were repository variables that one
 * dispatch inherited from another. A number that sizes an experiment is a claim about the
 * experiment, so a dispatch that draws a different one is not running the registration.
 *
 * `limit = 0` means "every usable question", which no registration has ever declared; it is refused
 * for the same reason rather than treated as "at least `sample`", because the extra questions change
 * the folds, and the folds are half of what a cross-fitted number means.
 */
export function populationAgainstRegistration(
  prereg: Pick<Prereg, 'sample' | 'offset' | 'split'> | undefined,
  limit: number,
  offset: number,
  split?: string,
): { readonly ok: boolean; readonly problems: readonly string[] } {
  if (prereg === undefined) return { ok: true, problems: [] };
  const problems: string[] = [];
  if (limit !== prereg.sample) {
    problems.push(
      limit === 0
        ? `this dispatch scores every usable question, but the registration fixes n=${prereg.sample}`
        : `this dispatch scores ${limit} questions, but the registration fixes n=${prereg.sample}`,
    );
  }
  const declaredOffset = prereg.offset ?? 0;
  if (offset !== declaredOffset) {
    problems.push(
      offset === 0
        ? `this dispatch starts at the first question, but the registration starts at ${declaredOffset}`
        : `this dispatch skips ${offset} questions, but the registration skips ${declaredOffset}`,
    );
  }
  // The split, checked only when both sides state one. A registration that names no split is checked
  // against nothing, and a dispatch that names none is left to the menu's default rather than being
  // refused for a field it never had — the same asymmetry the offset check uses.
  if (prereg.split !== undefined && split !== undefined && split !== prereg.split) {
    problems.push(
      `this dispatch scores the '${split}' split, but the registration scores '${prereg.split}'`,
    );
  }
  return { ok: problems.length === 0, problems };
}

/**
 * The sampled arms a header names that the lane cannot buy.
 *
 * Only `sample-` names are checked, and the restriction is the whole design. A registration's arm
 * header is read by three lanes with three vocabularies — this one's `sample-N-selector` family, the
 * tau-bench pair (`memory`/`reference`), and the BIRD arms that have been retired from the table but
 * are still described by the run that used them — so "every arm must exist" refuses files that are
 * correct. The `sample-` prefix is the one family whose names are *constructed* from a width and a
 * selector, and a constructed name can be parseable, plannable and absent from the list the lane
 * checks membership against: R67's dispatch died on `sample-5-exec` in two seconds for exactly that,
 * and R73's `sample-5-assert` was declared before the arm existed.
 *
 * The check lives here rather than in the lane because a registration is written days before it is
 * dispatched, and `pnpm check` runs on every push.
 */
/**
 * A model id as the client would send it, however it was spelled.
 *
 * A registration may name its model the way the dispatch names it — `zhipu:glm-4.7-flashx`, where the
 * prefix chooses a host and a key — or the way the client sends it, `deepseek/deepseek-flash`, where the
 * prefix is litellm's spelling of a provider inside the id. Both are the same claim about which model
 * runs, so the comparison is made on the id and not on the spelling; otherwise the check would refuse
 * the two conventions this repository actually uses.
 */
function sentModel(spelling: string): string {
  const trimmed = spelling.trim();
  const colon = trimmed.indexOf(':');
  return splitProvider(colon > 0 ? trimmed.slice(colon + 1) : trimmed).sent;
}

/**
 * Whether the model a dispatch would call is the model the registration fixed.
 *
 * R82 exists to move exactly one variable — the backbone — and a claim of that shape cannot be checked
 * from an artefact that does not know which model produced it. The lane reads `SOTA_MODEL` from the
 * dispatch; the registration states the model in its header; two representations of one fact is the
 * shape this repository has paid for before (R67 bought its arms from a menu default while its file
 * said something else), so the disagreement is a refusal rather than a note in a report.
 *
 * The comparison is on what the client **sends**, not on what was typed: a `provider/` prefix is
 * litellm's spelling of the same model and `splitProvider` is the one place that translation lives. A
 * check that compared the spellings would refuse the very lane convention it exists to protect.
 */
export function backboneProblem(
  configured: string,
  declared: string | undefined,
): string | undefined {
  if (declared === undefined) return undefined;
  const sent = sentModel(configured);
  const wants = sentModel(declared);
  if (sent === wants) return undefined;
  return (
    `this registration fixes the backbone at '${declared}' and this dispatch would call ` +
    `'${configured}', so the model is not the only variable that moved`
  );
}

/**
 * Refuse a dispatch whose thinking regime is not the one the registration fixed.
 *
 * `null` is the environment being unset, which is not a second opinion: an unset `SOTA_THINKING` and
 * `thinking: on` in the file is one regime, and treating silence as disagreement would make every
 * dispatch with no variable set refuse the very registration that states what it wants. A **stated**
 * disagreement is the case this exists for — the repository variable is global, so a setting left behind
 * by another experiment would otherwise apply to this one in silence, and the artefact would record a
 * regime the registration never declared as if the registration had.
 */
export function thinkingProblem(
  configured: 'on' | 'off' | null,
  declared: 'on' | 'off' | undefined,
): string | undefined {
  if (declared === undefined || configured === null) return undefined;
  if (configured === declared) return undefined;
  return (
    `this registration fixes the thinking regime at '${declared}' and this dispatch would run ` +
    `'${configured}', so the regime is not the only variable that moved`
  );
}

/**
 * A switch the registration overrides, as a notice rather than a refusal.
 *
 * Four functions used to refuse a dispatch whose repository variable disagreed with the registration,
 * and the rule they encoded was wrong in a way that cost a run. R58 fixes the trace ceiling at **3**,
 * `vars.TAU_TRACE_CLAIMS` held **6** from the round that asked whether the cap binds, and the check
 * refused the dispatch *before its first model call*:
 *
 *     [prereg-form] this registration fixes the trace ceiling at 3 claim(s) and this dispatch would
 *                   run '6', so the ceiling is not the only variable that moved
 *
 * Except the dispatch would **not** have run 6. The arm reads
 *
 *     TAU_TRACE_CLAIMS: ${{ steps.recall_floor.outputs.claims || vars.TAU_TRACE_CLAIMS }}
 *
 * and the step output carries the registration's 3, so the variable is a fallback that never fires while
 * a registration declares a value. A guard that refuses a harmless state is not a conservative guard: it
 * stops the experiment and leaves the defect it was aimed at untouched. The real protection is what
 * already holds — `sota-source.test.ts` asserts *every* assignment of each switch reads the registration,
 * and the arm records what it ran, which the readback grades.
 *
 * The case worth saying out loud is the other one: a registration that declares **nothing** while a
 * variable holds another experiment's value. Then the variable is exactly what runs, and the run cannot
 * describe its own treatment. That is the notice this returns, printed in the step summary and carried by
 * the readback — refusing it here would refuse every registration that predates the switch.
 *
 * Returns `<switch>: <notice>` or `undefined` when there is nothing to say.
 */
export function switchOverride(
  name: string,
  declared: string | number | undefined,
  configured: string | null,
): string | undefined {
  const stated = configured === null || configured.trim() === '' ? undefined : configured.trim();
  const fixed = declared === undefined ? undefined : String(declared);
  if (fixed === undefined) {
    if (stated === undefined) return undefined;
    return `${name}: the registration declares none and the variable holds '${stated}', which this dispatch will run`;
  }
  if (stated === undefined || stated === fixed) return undefined;
  return `${name}: the variable holds '${stated}', overridden by the registration's '${fixed}'`;
}

/**
 * Refuse a dispatch whose distiller form is not the one the registration fixed.
 *
 * Three ways the registration's switch can fail to be the one that ran, and each has its own sentence:
 * a stated disagreement with the variable, a variable that would run another form, and a trace dispatch
 * that replaces the form entirely. The third is the one no existing check could have caught: the driver
 * picks `trace` when the unit is a trace, so a registration that fixes `procedure` and a dispatch that
 * distils traces produces a run whose registered variable was inert — published as one experiment, with
 * a treatment that never fired.
 *
 * `null` and the empty string are the variable being unset, which is not a second opinion: the
 * registration decides, exactly as it does for the thinking regime.
 */
export function distillFormProblem(
  // Kept in the signature, and unused on purpose: the caller still has the variable to report through
  // `switchOverride`, and a parameter that disappears from a public signature is a change every call
  // site has to be told about. An underscore says "accepted and deliberately not compared".
  _configured: string | null,
  declared: string | undefined,
  unit: string,
): string | undefined {
  if (declared === undefined) return undefined;
  if (unit === 'trace' && declared !== 'trace') {
    return (
      `this registration fixes the distiller's form at '${declared}' and this dispatch distils ` +
      `'trace', which replaces the form, so the registered switch cannot take effect`
    );
  }
  // R85: a raw unit writes the episode verbatim and calls no model, so a declared form describes a
  // prompt nothing sends. The two switches are not in tension — one of them has no object — and a
  // registration that declared both would publish a store as `raw` while claiming a form that was
  // never asked for, which is an inconsistency inside the registration and therefore still a refusal.
  if (unit === 'raw') {
    return (
      `this registration fixes the distiller's form at '${declared}' and this dispatch distils ` +
      `'raw', which writes the episode verbatim and asks no model: there is no prompt for a form ` +
      'to describe'
    );
  }
  // No longer compares `configured` with `declared`: see `switchOverride`. The arm reads the
  // registration's value, so a stale variable is overridden rather than run, and refusing it refused a
  // dispatch that would have executed exactly what its registration fixed.
  return undefined;
}




/**
 * Refuse a registration that claims evidence its lane cannot supply.
 *
 * S2c's partition (2026-11-08) is the rule: **τ² same-domain is product evidence, τ² cross-domain is a
 * transfer reading, BIRD is the hostile case** — quotable for its negative delta and its exchange-rate
 * arithmetic and for nothing else. The rule was written down and then violated in prose three days
 * later, which is the failure a written rule is supposed to prevent; this is the check that could have
 * objected. It cannot police what a report says, but it can refuse the registration that licensed it,
 * and a registration is where every readout starts.
 *
 * The one hard case is the BIRD test: `split` alone is ambiguous, because the τ² driver also names its
 * splits `train` and `test`. A declared τ² domain resolves it — a registration that says which domain
 * it runs is on that lane whatever its split is called — and the check deliberately does not go further
 * and police the τ² roles, which are legible from the domains themselves.
 */
export function laneRoleProblem(
  declared: string | undefined,
  context: { readonly split?: string; readonly tau2Domain?: string },
): string | undefined {
  if (declared === undefined) return undefined;
  if (!HEADER_LANES.has(declared)) {
    return `header 'lane': '${declared}' is not ${LANE_LIST}`;
  }
  const hostileSplit = context.split !== undefined && HEADER_SPLITS.has(context.split);
  if (!hostileSplit || context.tau2Domain !== undefined) return undefined;
  if (declared === 'hostile') return undefined;
  return (
    `this registration claims '${declared}' evidence on the '${context.split}' split, and that split ` +
    'is the hostile case: its questions never recur, so a lift measured there is not a lift from ' +
    'experience'
  );
}

export function unknownSampleArms(arms: Iterable<string>, known: Iterable<string>): readonly string[] {
  const table = new Set(known);
  return [...new Set(arms)]
    .filter((arm) => arm.startsWith('sample-') && !table.has(arm))
    .sort();
}

/**
 * The arms a header names, minus the two the lane always measures.
 *
 * Exported because the dispatch has to *fall back* to this list when no arm menu entry was given:
 * an empty `SOTA_ARMS` used to fall back to a hard-coded `gated,oracle`, which is a different
 * experiment from the one most registrations describe. The registration is the commitment, so it is
 * also the default, and this is the one place that decides what "declared" means.
 */
export function essentialArms(arms: Iterable<string>): readonly string[] {
  return [...new Set(arms)].filter((arm) => arm !== 'none' && arm !== 'full').sort();
}


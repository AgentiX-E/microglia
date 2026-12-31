# Glossary

Every term the library uses in code, docs, and error messages, with the meaning it has *here* rather
than in the wider literature. Where a term is contested, the note says how this project uses it and
why.

## Core concepts

**Activation** — the transition of a knowledge item into the `active` state, which is the only state a
prompt may carry. Requires both confidence above `activationThreshold` and evidence at or above
`minSupport`; neither alone is enough.

**Admission** — the whole decision of whether new evidence may steer output. Implemented in one
function (`decideStatus`) so the answer is inspectable rather than emergent.

**Candidate** — (1) a `DistillCandidate`: a claim an interpreter proposes, before it is deduplicated,
screened, or admitted. (2) A knowledge item in the `candidate` state: stored, not injected.

**Confidence** — a scalar in `[0, 1]` computed from evidence weight, trust, contradiction penalty,
empirical success rate, and temporal decay. It is a decision input, not a probability that the claim
is true; calibration against human judgement is future work, and the docs say so rather than implying
otherwise.

**Contradiction** — a trusted claim that asserts a different payload for the *same* scope as an active
item. Different scopes are not contradictions: a domain-specific exception is supposed to disagree with
the general rule, and specificity resolves it at read time.

**Condition** — the `when` field on a knowledge item: the property of a task under which the claim
applies, distilled beside the statement and rendered *before* it. It is text for a reader before it is
anything else — measured on BIRD, rendering it changed half the answers and none of the scores — and it
is also half of the item's *recall text*, so a condition that names the situation a question is about
raises that rule's coverage and a condition that is always true raises nothing. A condition the runtime
must enforce belongs in `tables`/`columns` logic, not in prose.

**Correction** — a structured statement of what the output should have been. Distinct from a rating
(an opinion about it) and from an outcome (a measurement of it).

**Corroboration** — a claim observed more than once, counted as the number of independent feedback
events behind it (`evidence.length`). The pack can require it (`minEvidence`); on the two workloads
measured here it is the property that separates a rule worth injecting from one that is noise, because a
single correction is a hypothesis rather than a rule.

**Credit assignment** — attributing a later outcome to the knowledge that was in the prompt at
generation time. Counts `applied` and `succeeded` on exactly the items whose ids the run cited.

**Decay** — the reduction of confidence as world-time validity passes (`validUntil`), with a 30-day
half-life floored at 0.2 so fresh evidence can revive a rule. Distinct from retirement, which is a
status change.

**Fold** — collapsing items that state the same routine into one line at the render boundary, keeping
the group's medoid and reporting the support the group carries. A delivery decision, not a store
mutation: the items the store holds are untouched, so one dispatch can serve the per-failure pack and
the folded one from the same recall. Requires two distinct tasks behind a group; folding two records of
one task would report a task as having been taught twice.

> **Not to be confused with a fold of a cross-fit**, which is one *half* of a corpus read in one direction —
> `official` learns from the 74 published train tasks and answers the 40 published test tasks, and
> `official-swapped` does the reverse. The two meanings share a word because both are about putting two things
> together; one folds items, the other folds a corpus. Where a sentence could be read either way, this record
> says "fold (render)" or "fold (cross-fit)".

**Fold record** — the file a cross-fit is actually run on: one fold's ledger, its two id sets and its treatment
identity, composed from the run's pair artefact by `pnpm eval:fold-records`. It exists because a pair artefact
can be silent about its learning half and its treatment — the reference arm has neither to state — and a pool
that guessed would be checking nothing. Every value a record did not read from its own artefact is named in its
`derivation` field, so the composition is auditable without re-running it.

**Routine (shape)** — the ordered list of tool names a record states, without their arguments:
`get_order_details > exchange_delivered_order_items`. The arguments are the instance, the sequence is
the routine. This is the unit ExpeL's `UPVOTE` merges and the unit a workflow-shaped memory is organised
by; `RecallQuery.shape: 'collapse'` is how a pack delivers one line per routine instead of one per
failure.

**Containment control** — the check that makes a two-unit run a comparison rather than two experiments:
on every request the character budget did not cut, the folded pack's ids must be a subset of the
per-failure pack's, and the two sizes must differ by exactly what the fold reports removing. Requests a
cut pack excludes from the assertion are counted and printed, never silently skipped. Its counterpart in
a note or floor experiment is an *identity* control, which asserts the packs are equal; a fold cannot
have that, because changing the pack is what it does.

**Support** — the number of distinct tasks behind an item, as distinct from the number of feedback
events. `evidence.length` counts observations; support counts the tasks they came from, and a memory
whose items each came from one task has support 1 however many events it holds. Reported per rendered
unit on `KnowledgePack.fold.support`, at the two levels the literature's cells are named after (≥2 and
≥3 tasks).

**Distillation** — the batch process that turns feedback events into knowledge items. Idempotent:
replaying the same events creates nothing new, because evidence is deduplicated by feedback id.

**Domain pack** — a package that teaches the core what an edit means in one product's output format.
Implements canonicalisation, validation, edit classification, semantic distance, and the payload
shape. `nl2charts` is the reference.

**Event kind** — the kind whose items are records of episodes rather than claims about them, and
therefore the one kind exempt from the contradiction rule (`isEventKind`). Every other kind asserts
what is generally the case, so two items of one kind in one scope with different content are a
disagreement and the store resolves it. An `exemplar` asserts that something happened once: two orders
cancelled on two afternoons both happened, and refuting the first when the second is written would be
reading chronology as contradiction. The exemption is a statement about the object, not a tolerance in
the ranking — records are admitted on source trust and their own confidence, so a second similar record
does not corroborate the first, and `applied` stays zero because a record advises nothing.

**Evidence** — one `EvidenceRef` pointing at a feedback event, carrying its weight. Evidence is what
support sums; it is never edited, only added.

**Generalisation** — widening a claim from `(domain, intent)` to `(intent)` when the same claim recurs
in another domain, retiring the domain-scoped siblings. The mechanism behind transfer to an unseen
domain; measured at **100% vs 32.86%** on a domain that received no feedback.

**Guard** — the injection screen applied to candidate statements. Findings are severity-coded; high
severity means the claim is stored in quarantine rather than dropped, so a human can review it.

**Knowledge item** — an admitted or pending claim with scope, payload, evidence, and a lifecycle
status. The unit that is retrieved and rendered.

**Namespace** — the tenancy boundary, present on every record and every query. Retrieval never crosses
it; a test asserts the leakage count is zero.

**Pack** — a `KnowledgePack`: the items selected for one request, their ids, the rendered block, its
hash, and the truncation count. What the host injects and what the run records.

**Policy** — the numeric knobs that decide admission and retrieval. Defaults are documented with the
reasoning for each number, because a policy whose numbers are unexplained cannot be trusted or tuned.

**Quarantine** — the state for evidence that is stored but not injected, because its source trust is
below `quarantineBelowTrust` or because the injection screen flagged it.

**Retirement** — removal from injection. Reversible: a retired item that receives fresh trusted
evidence is rehabilitated and its application ledger resets.

**Scope** — the structured context a claim is true in: `task` plus any of `domain`, `intent`, `field`,
`schemaDigest`, `reasonCode`. Scope is both a filter and an index: supplying it lets a widened rule
reach a question whose text does not contain the domain word.

**An absent scope dimension is a wildcard, and that is a decision rather than a detail.** A rule that
states a `domain` and no `intent` matches every intent; a rule that states neither matches every
question in its task. This is what makes a store written from few examples usable at all, and it is
also the difference between *bounded* and *unbounded*: only `when` (the condition the rule was learned
under) survives as a bound once every dimension is open. The asymmetry is worth knowing because the
neighbouring field does the opposite — an absent `polarity` means **unclassified, never `pass`** — so a
record that is silent about *where* it applies is treated as universal while a record that is silent
about *which side* it came from is treated as unknown. Read the two together before trusting a store's
width.

**Universal rule** — a stored record that states no condition (`when`) **and** declares no optional
scope dimension. It applies everywhere in its task and to everything, which makes it the object the
memory-harm literature measures: *The Memory Trap* (arXiv 2611.07554) finds notes from benign sessions
governing high-stakes ones in 35–81% of episodes, *Useful Memories Become Faulty* (2605.12978) shows
consolidation stripping the applicability condition, and *MemDev-Bench* (2610.27524) attributes its
failures to reusing a rule without reassessing its applicability. `universalityCensus` counts them from
any artefact that carries `storeItems`, at no cost, and `pnpm eval:retrospect` prints the number beside
the side reconciliation.

**Applicability** — whether a stored rule holds *for the task in front of it*, as distinct from whether
it is in scope. Scope is a filter over declared dimensions; applicability is a judgement about the
current request, and microglia does **not** make one: retrieval ranks by BM25 and filters by scope, and
nothing reads a rule against the task. This is a named gap rather than an oversight — it is the
operation 2610.27524 reports as the failure mode, and no system surveyed in this project's competitive
record implements it either.

**Specificity** — the number of scope dimensions an item states (plus one). At equal confidence, the
more specific rule wins, which is how a domain exception overrides a general rule. Specificity is a
ranking weight, not an admission rule: a rule at specificity 1 is still delivered.

**Support** — the sum of evidence weights. A threshold rather than a count, so one strong observation
can equal several weak ones.

**Support (distinct tasks)** (`supportTasks`) — how many *different* tasks stand behind an item, which
is a different number from `support` and the one a corroboration question asks about. Eight attempts
at one task are one observation by one user; the score groups evidence by task for that reason, and
this count uses the same grouping so a recurrence reading cannot disagree with the fusion it explains.
An item derived by three tasks reports 3 here and can report any `support` at all.

**Consolidation** — a pass over a store that has already been written, which groups items stating one
claim and folds each group into a survivor carrying the union of its evidence. It is the only
mechanism that can raise `supportTasks` after the fact: the write path sees one claim at a time, and
"two items said the same thing" is a property of the finished store rather than of either write. It
refuses to merge items whose payloads differ, whose evidence is the same, or whose conditions
disagree, and counts each refusal.

**Containment** — the similarity consolidation merges on: shared content terms over the *smaller* of
the two claims, so a claim and the same claim with a different closing clause score 1.0-minus rather
than 0.48 as Jaccard does. Measured on a real τ² store, the one pair of repeats reads 0.700 and the
closest pair that is not a repeat reads 0.533, which is where the 0.60 floor comes from. The
condition is compared by a *count* of shared terms instead (floor 3), because as a ratio a
paraphrased trigger and an unrelated one are indistinguishable.

**Trace** — one task's episode as the distiller can see it: what was attempted (the calls, in order),
what the reference trajectory does instead, and the rubric the attempt failed. A trace is the unit a
multi-claim distillation reads, in the same way a correction is the unit a single-claim one reads.

**System time / world time** — the bitemporal pair. `validUntil` is when the claim stopped being true
in the world; `systemUntil` is when the store stopped believing it. A rule can be superseded in system
time while still being true in world time, and the reverse.

**Pack budget / capacity** — the budget is a character ceiling on one rendered pack; the capacity is
the longest *statement* a pack of that budget can carry, and it is measured (`maxStatementChars` renders
a one-item pack and binary-searches the boundary) rather than derived, because the fixed cost belongs to
the line and not to the library. A record line costs **390** characters of wrapper, payload and id, so a
2,400-character budget states 2,010 — **one** record. Capacity is per record: two records need two
wrappers, and a candidate that does not fit is refused at render rather than truncated, which the census
counts as `droppedForSize`. A pack whose budget is below the wrapper renders nothing at all.

**Recall text** — what a rule is matched by: its condition followed by its statement (`recallText` in
the protocol layer). One definition rather than three, because the BM25 index, the `minCoverage` floor and the
MMR diversity ranking each used to decide for themselves, and all three had settled on the statement
alone. A rule distilled without a condition therefore has only its claim to be found by, which on an
agentic benchmark meant an empty pack on 38% of 1,528 requests.

**Reference** — a value that names a row rather than describing a person: a bare digit run under a field
whose name declares it (`id`, `*_id`, `*_ids`). The distinction exists because a ten-digit run has no
shape of its own that separates a product id from a telephone number, so the guard reads the field
instead. A reference is **not** redacted; an address or a credential under the same key still is, and a
formatted number always is.

**Redaction** — the rules applied *before* persistence, so that a store built from real traffic is safe
to keep: email addresses, telephone numbers, and `sk-…` / `gh…_` / JWT / AWS key shapes. The phone rule
is the only one withheld from a **reference**, and it is withheld by rule id rather than by bypassing
redaction, so a rule added later still applies to the values that arrive under `*_id`.

**Store pin** — a list of the learning tasks whose episodes **failed**, kept as a file, so that a store
can be rebuilt without running those episodes again. The store is otherwise a *draw*: which tasks teach
is decided by one sampled trial each, so two runs of the same configuration build different stores (12
records in one measurement, 15 in the next, 8 task ids in common) and nothing measured across them is a
single-variable comparison. A correction's *content* is a function of the corpus — the expected calls and
the question — so pinning the list makes the store deterministic, and `pinnedLearn` refuses a list naming
a task the corpus does not hold rather than building a smaller store that still reads as measured. The
pin costs the episodes it replaces: a pinned run does not pay for its learning half.

**Query pin** — the list of recall queries an arm replays, kept as a file, so that a pack becomes a
function of the store and the options alone. The pack is otherwise a *second* draw: it is ranked on BM25
over the question, and in a simulated conversation the question is the user's sampled first turn. A store
pin therefore does not make a pack reproducible — one measurement replayed fifteen records character for
character and still served 1,812.1 mean characters against the previous arm's 1,825.3. Unlike a **store
pin**, a query pin is not for arms quoting an absolute benchmark number: a fixed phrasing is a retrieval
stimulus no user typed, and the number is meant to be comparable to a competitor's. It is for arms whose
subject *is* the pack, where two levels must be read against one question.

**Benchmark release** — the version of the benchmark a score is a score *of*. It is not a footnote: τ²
v0.2.0 and v1.0.1 share all 114 retail task ids and differ in 114 of 114 task bodies, v1.0.1 is the only
release that ships the 74/40 halves the published held-out figures use, and retail's `reward_basis` moves
between them from the implicit `[DB, COMMUNICATE]` to a declared `DB+NL_ASSERTION` on 112 of 114 tasks —
so 112 tasks are graded on their prose rubric in one release and none are in the other. Airline does not
move: all 50 tasks declare `COMMUNICATE+DB`, which is what the default already applied. The consequence
for this project's own record is that a `pass^4` from before R92 is *historical* rather than comparable,
and the artefact carries `benchmark {version, commit}` — the tag from the pin and the commit from the
checkout, because a tag can be moved — with `taskSplit` naming which halves were run and the corpus's label
census printed beside the number.

**Trust** — a scalar in `[0, 1]` attached to a feedback event, derived from the *signal* (execution
result > clarification > preference > rating with reason > edit > bare rating) and optionally capped by
the host. Never derived from the actor's identity.

**Trust ceiling** — a per-call cap on trust, for feedback arriving through a channel the host trusts
less. Below the quarantine floor, the resulting knowledge is stored but never injected.

**Write admission** — the decision a store makes *before* storing a claim: add it, merge it into a
neighbouring rule, or decline to write. Distinct from **evidence admission**, which decides whether a
stored rule may be injected; one is about the door, the other about the shelf. Similarity to the
nearest stored rules is what the decision reads, and refusal (`noop`) is a result worth counting: it
is how much repetition the store declined to keep.

## Evaluation terms

**Ablation** — an arm or micro-experiment that disables exactly one module so its contribution is
measurable. Nine arms vary one knob each; three micro-ablations cover modules a clean corpus cannot
exercise.

**Arm** — one configuration in the study. "Arm" rather than "condition" because each is a policy
choice, not a treatment in a clinical sense.

**Bootstrapped interval** — a percentile interval over resampled paired deltas. Reported width, not a
significance claim; the McNemar test carries the inference.

**Gate** — a named predicate over the study artefact with a threshold, a measured value, and a
blocking flag. Fifteen gates; a failing blocking gate fails the build.

**Registration switch** — a setting that belongs to one experiment rather than to the repository:
the backbone, the reasoning regime, the distiller's form, its unit, the population it teaches from, and
the trace ceiling. Six of them. Each lives in a pre-registration's header, is recorded in the artefact
from the same value the run used, and is *refused* — not silently overridden — when the repository
variable and the header disagree. The reason is one sentence: a repository variable is one experiment's
setting applied to every queued dispatch, and a run published under a registration it did not execute is
a number with the wrong label.

**Distilling unit** — the object the distiller is shown. `correction` is one failed task rendered as one
sentence, which is the unit every published τ² arm measured; `trace` is the attempt put beside the
reference trajectory, so the difference between them can be the lesson. The unit decides the form: a
trace arm cannot be asked for a `lesson`, because the guidance for a `lesson` asks the model to name
columns, and a trace has none.

**Trace ceiling** — the most claims one trace may teach, one to eight. It is passed to the interpreter
where it becomes both the sentence the model reads and the count the parser keeps, so a ceiling the
prompt states and the parser cannot apply does not exist. It is not a promise of yield: a trace with one
failed assertion may support one claim whatever the ceiling is, and a run at six that yields 2.2 is the
finding that the episode, not the cap, is the constraint.

**Held-out domain** — a domain that receives *no* feedback in any arm and is still evaluated. The only
clean test of generalisation, because everything else can be memorised per domain.

**McNemar test** — the exact paired test used to compare arms, because the outcomes are paired
(correct/incorrect on the same question) and the sample is small.

**Out-of-sample** — measured on questions the hypothesis was not formed on. In this project the split
that supplies it is BIRD **train**: 9,428 questions over 69 databases, none of which dev or Mini-Dev
contains, restricted by the manifest to 7,829 over 58 for wall-clock reasons and dispatched at 7,000.
Mini-Dev is *not* out of sample — 496 of its 500 questions are dev questions — and neither is any
subset of dev, because the hypothesis was formed on all 1,534.

**Clustered interval** — a percentile interval whose resampling unit is the database rather than the
question. Questions inside one database are not independent: one package of rules reaches all of them,
so resampling them as if they were shrinks the interval by roughly the square root of the cluster size.
This project reports the clustered interval for any claim that decides something, and keeps the
question-level one only as a comparison. It is the check that closed R32's first axis and, separately,
the one the out-of-sample headline had to pass before it was quoted.

**Fold sign test** — the exact two-sided binomial over how many cross-fitted folds point in the pooled
direction. Five folds cannot reach p < 0.05 however unanimous they are — the floor is 0.0625 — so this
is reported beside the interval rather than instead of it, and the floor is stated rather than rounded.

**Imported name** — a table or column that appears in a generated query and in neither the question nor
the bare attempt at it. The one covariate in this project that separates help from harm: questions whose
memory query imports one run −6.57pp out of sample against −0.22pp for the rest, and they are 7.8% of
the corpus and 72% of the net harm.

**Read-time filter (the gate)** — the product that survived: discard a generated statement that imports
a name the request never implied, and execute the bare attempt instead. Chosen because it is a
comparison against text you already have, not a judgement about a rule. Worth +0.51pp out of sample,
stable under leave-one-database-out, split-half and a permutation null at p = 0.0002 — and still not a
net gain, because it only recovers 72% of what the rules cost.

**Repair rate and break rate** — of the questions the bare attempt got wrong, the share a memory query
turns right; and of the ones it got right, the share the memory query turns wrong. Two rates over two
different bases, so they have to be quoted together. Out of sample the pack repairs 6.39% of 2,925 and
breaks 5.82% of 4,075: per question help is the likelier outcome, and per corpus harm still wins. A
single delta cannot say which of the two moved, which is why the artefact carries both.

**Exchange rate** — repairs per break, `repaired / broken`. Out of sample 0.79 (187 repairs against 237
breaks); on dev 1.08 (67 against 62). The sign of the arm follows this ratio crossing one, and the
mechanism does not change across the split: both directions run at rates of the same order on both
corpora. Quoting the two rates without their bases is how a reshuffle gets read as a decline.

**Perfect-filter ceiling** — what a filter that removed exactly the broken questions and none of the
repaired ones would be worth, in percentage points of the corpus: 3.39pp out of sample, because 237 of
7,000 questions were broken. Not the same object as *Ceiling* below, which is the accuracy an oracle
selector could reach over the generated candidates. The read-time filter realises 0.51pp of this one,
15.2% of it.

**Baseline anchor** — the second query a grounding rule is compared against. The read-time filter is
defined on the *difference* between two statements: a name is imported when it appears in the served
query and in neither the question nor the bare attempt. Remove the anchor and the rule stops measuring
imports and starts measuring the schema vocabulary any correct query must use — it then flags 94.8% of
bare attempts. Every finding about the filter in this record is a finding about the anchored version.

**Youden's index (J)** — `sensitivity + specificity − 1`, the share of the corpus a binary rule sorts
correctly beyond chance. It is reported instead of a raw accuracy gap because the gap moves with the
flag rate: a rule that flags 95% of a corpus will show a gap between its two leftovers that says
nothing about the rule. Out of sample the question-only check scores **0.0257** and the diff-anchored
filter **0.1068**, which is the comparison that decided R33.

**Mechanism study** — a controlled experiment that isolates whether feedback becomes transferable
knowledge, holding the generator fixed. Not a benchmark result, and never quoted as one.

**Micro-ablation** — a targeted experiment that constructs the smallest workload in which a module
binds, because a whole-corpus arm would report zero for a module that simply never fires.

**Ceiling** — the best accuracy any selector could reach on the candidates a run actually produced,
computed from the answer key. A selector's delta is only meaningful beside the ceiling it was aiming
at: retrieving one point of a seven-point ceiling and retrieving one point of a twenty-point ceiling
are different results, and this project reports them as such.

**Dose control** — an arm that receives the *same* ranked pack as the treatment, truncated to a fixed
number of items, so that "more notes helped" can be separated from "the notes went to the questions that
had more to say". The distinction is not academic: the store reported a 4.13pp advantage for two items
over one, and the truncated arm measured **−0.33pp**, because the second item had been allocated to the
questions where any note was worth more. Any retrieval budget that varies per question needs this arm.

**Admission floor** — the per-question threshold above which a pack is shown at all, fitted on a fold's
own learning rows by maximising `helped − harmed` subject to keeping a minimum share of decisions and a
minimum number of decisive rows. Reported with the fold it was fitted on, because a floor that is not
re-fitted per fold leaks the evaluation rows into the decision. It is the only allocation rule this
record has measured that points up (+0.85pp) and the only one whose interval does not exclude harm.

**Oracle ceiling** — what a mechanism would be worth if the answer key chose for it: drop every item that
net-harmed, or keep the pack exactly where it helped. Compared against the run's minimum detectable
effect, it answers a question no interval can: *is there anything here for a better selector to find?*
A ceiling of 2.35pp against an instrument that resolves 2.01pp means no further experiment on that split
can distinguish a perfect mechanism from an inert one — the line is closed by arithmetic, not by defeat.

**Channel arm** — an arm that changes what the model *knows* rather than what it is told about its own past
mistakes: the schema annotated with the values each column holds (`values`), or pruned to the tables the
question names (`linked`). Its validity condition is that it rewrote the prompt at all — an annotator that
annotated no column and a pruner that pruned no table are the control under another name, and the null
either publishes is about the name rather than about the channel. `V51-channel-applied` is the gate, and it
holds the two kinds to different floors because annotation is unconditional and pruning is not.

**Outcome-blind stratifier** — a division of the questions computed from the inputs alone — question, hint,
schema — and never from any arm's result. A stratum defined by one arm's outcome cannot be used to estimate
a contrast involving that arm: conditioning on "failed without the hint" pulls that arm's rate down inside
the stratum, and part of the difference that follows is regression to the mean. Every stratification this
record publishes is outcome-blind for that reason.

**Memory prior** — a table keyed on the shape of an executed result, holding how often results of that
shape turned out to be correct, read from the other folds. It is the object a verifier reads when memory
*judges* a candidate instead of proposing one: no rule text, no relevance filter, no embedding, only
"on this shape, were we right before". The strength of the idea is that the key is a property of the
attempt rather than of the wording of a lesson, so it is complete at one observation.

**Position (of memory)** — where a stored item acts, of four: the prompt prefix, the retry, a feature
the verifier reads, or the prior the verifier is built from. This project measures the four separately,
because a rule that helps in one position and hurts in another is not a single claim: the same store
that costs 3.14pp as a prefix is worth nothing on retry, and the object that replaces it is not a rule
at all.

**Panel (density family)** — the fixed set of questions, one set per database, that every selected rule
from that database is shown. Shared rather than drawn per rule, so that two rules are compared on the
same questions and the control is measured once per question instead of once per rule.

**Density family** — a workload built to give every rule a fixed number of chances: a rule set held
constant across the measurement, one rule in each prompt so a flip has exactly one candidate cause, and
a panel of twenty questions per rule. It exists because the alternative — a pack of rules and an
attribution instrument that credits a flip to everything in the prompt — cannot separate "this rule did
nothing" from "this rule was shown twice".

**Floor (density family)** — the flip rate of a rule from a *different* database, shown on the same
panel. It prices the possibility that any text in the pack block moves answers, which would make every
per-rule attribution in this project an artefact of the block rather than of its content.

**Cross-fit (density family)** — a per-rule policy fitted on the questions it is *not* being scored on.
Each rule's panel is cut into five folds, the rule's sign is decided on four and scored on the fifth,
and the whole cut is repeated ten times so every question is scored once per repeat. The single split it
replaces decides on the first half and is scored on the second; that is one draw of a noisy estimate,
and the run that measured it found the two halves were not exchangeable. A cross-fit that earns no more
than the same machinery run on foreign rules says the fit is what moved the answers, not the content.

**Foreign panel (density family)** — the questions from *other* databases that every exercised rule is
also shown, ten per rule, drawn round-robin across schemas. The family's own panel keeps a rule inside
the database it was distilled from, which is the only setting in which a store that is retrieved across
databases has ever been measured here; the foreign panel is the other setting.

**Transfer stratum (density family)** — the group a rule is placed in by the net effect it had *at home*
— positive, zero or negative — before its foreign injections are counted. Stratifying by what the rule
did away from home instead would sort rules by the number the reading then reports. The claim under test
is about the positive stratum: a rule that never worked at home cannot have kept working away.

**Evidence curve (density family)** — the cross-fit re-read with the fit pool capped at the first *m*
observations of each rule, for *m* from four to the whole panel, scoring every trial each time. It
separates "this rule's sign is wrong" from "this rule has not been seen enough times to have a sign",
and the smallest *m* at which the policy clears its floor is the number of chances a deployment has to
pay for before it may show a rule at all.

**Power** — the sample size needed to detect an effect at a stated confidence. Stated per benchmark so
a null result is not confused with an underpowered one. `detectableDelta` implements it; `n ≥ z²·d/δ²`
with `d` the share of pairs that disagree and `z = 2.802` for 80% power at α = 0.05 two-sided.

**Minimum detectable difference (resolution)** — the smallest true effect a given sample would detect 80%
of the time: `2.802 · sqrt(b + c) / n` for `b` helped and `c` hurt among `n` paired cases. It is a
property of the *design*, computed from the discordance, and it is the number that says whether a
reported delta was worth reporting at all. On this project's record the sharpest design — 1,534
questions, 115 discordant — resolves **1.96pp**, and every mechanism claim the project has made is
smaller than that. `pnpm eval:power` prints every published delta beside its own resolution.

**Half-width** — `1.96 · sqrt(b + c) / n`, the 95% interval around a paired delta. It is **not** the
resolution: the ratio between them is a constant 1.43, so a report that says "±4.5pp" beside a gate that
reads "6.4pp" is quoting two different measurements that share a name. Any number in this documentation
that carries a `±` is a half-width; anything the word *resolvable* is applied to is a resolution.

**Dose** — the number of knowledge items a recall returns for a question, and the only quantity the pack
layer's character budget actually controls. The layer adds whole items in rank order and returns an
empty pack when none fits, so a budget is not a linear dial: on this project's store an item renders to
500–824 characters, a 600-character budget admits one item on 29% of questions, and the 1,200-character
default admits 1.83. A dose response is read in `mean_pack_ids`, never in the budget that produced it.

**Budget basis** — what a host's character budget is charged for. `note-included` (the default) charges
the block's wrapper, note and all; `note-excluded` charges the block's data and counts the wrapper as if
it carried no note. The distinction is not cosmetic: the hardened note is ~110 characters longer than
the standard one, so under `note-included` a longer sentence buys its room by dropping the last rule. If
you are comparing note levels, the difference between the arms must not include the pack.

**Coverage (dose)** — the share of questions on which a dose arm injected at least one item. A cell at
0.29 items per question is 71% control, and its interval cannot bound a per-item effect better than
about ±5pp; the number to read before any delta from a reduced budget.

**Note level** — one of `standard`, `hardened` or `none` (`NoteMode`): the sentence a knowledge block
opens with. A property of the *rendering* rather than of the store, which is why it can be set per
request (`recall({ note })`) and why three levels can be compared over one store in one run. The
hardened level exists because the 2026 memory-failure literature puts the damage after retrieval: a
correct rule can anchor the model to a frame that no longer fits.

**Standing** — what the prompt says the model may do with a block of knowledge: whether it is
reference data it may disregard, or a record of failures it should avoid repeating. It is a property of
the *prompt*, not of the store, so changing it changes nothing about what was learned. Measured once
(R17): permission to disregard a block cost 0.57pp against the same block without it, and the sentence
that grants permission cost 2.00pp on its own when there was no block to disregard.

**Framing axis** — the set of dimensions along which the same knowledge can be presented: the register
(fact or recorded error), the standing (asserted or defeasible), and the label. One of the four axes
this project has closed, with content, quantity and position. That it is closed is itself a result: the
harm survived every re-description of the same text, which is why the remaining candidates are
mechanisms that change *when* knowledge arrives rather than *how* it reads.

**Anchored** — a delivery order in which the model drafts an answer first and then revises it against
the block, instead of reading the block before the question. The only mechanism in this record that is
not measurably harmful: +2.86pp against plain injection pooled over 700 questions (p = 0.0205), and
against a second pass that injects nothing **+3.43pp pooled over 700 question-pairs (53 gained, 29 lost,
p = 0.0106)** while sitting between no memory and a losing control. Read together, those numbers say the
anchored cell repairs a loss rather than producing a gain, that most of the repair is a licence to stop
rather than the note's content, and that the store's usefulness is stated as conditional on an existing
draft.

**Blind revision** — the second call of an anchored delivery with no block in it: show the model its own
draft, ask it to revise, add nothing. It is 4.00pp *below* answering once (R18, p = 0.0336, one sign in
all five folds), which makes it the control that turns the anchored reading from a gain into a repair,
and the reason a revision request is never assumed to be free.

**Licence to stop** — the clause that tells a revising model the draft may stand: "if none applies,
return the first attempt unchanged". It is the only text in the anchored prompt that speaks about the
draft rather than about the block. Measured once on its own (R20): 2.00pp better than a blind revision
when there is no block, and 0.57pp *worse* than the conservative clause when there is one — the two are
**substitutes**, because the conservative instruction already carries a licence of its own.

**Substitutes (standing and licence)** — two interventions that deliver the same thing, so that running
both is worth no more than running the better one. R20's interaction is −2.57pp: the permissive clause
recovers half of a blind revision's cost when it is the only licence present and nothing when the block's
own instruction supplies one. The practical rule this record now applies: adding a second sentence to a
prompt that already contains the first is not a second improvement.

**Precision (knowledge)** — the share of active rules whose payload matches the reference policy on a
probe grid of every context they claim. Separates "learned a lot" from "learned the right thing".

**Exchange rate (`helpPerHarm`)** — repairs per break: 187 / 237 = **0.789** out of sample. Never quoted
alone, because the two rates sit on different bases and the ratio that matters is the one below.

**Break-even exchange rate (the hurdle)** — the exchange rate at which memory pays for itself, which is
the **bare odds of being right** rather than parity: 4,075 breakable / 2,925 repairable = **1.393**. A
repair can only happen on a question the bare model got wrong and a break only on one it got right, so
equal rates are a net loss. The measured 0.789 against this hurdle is a 43% shortfall, not a near miss.
The same arithmetic gives the two ways out: repairs of 8.10% at fixed breaks, or breaks of 4.59% at fixed
repairs.

**Clearance** — the exchange rate divided by the hurdle. Below one is a memory that loses; 0.566 here.
One number, so that "close to a wash" cannot be said again without contradicting a ratio.

**Admission ceiling** — the most a gate that decides *which questions get memory* could be worth: admit
every repairable question and nothing else, and the break rate is zero by construction, so the gain is
the whole repair rate, **+2.67pp**. It is the mirror of the **removal ceiling** (+3.39pp, §8.7's filter),
and the two sum to the 6.06pp an oracle that knows the outcome could reach. Ceilings are quoted with the
share their mechanism realised, because a ceiling alone flatters every reading.

**Admission gate** — a predicate evaluated *before* generation, on the question and the database's own
history, that decides whether the pack is shown at all. Distinct from the read-time filter, which is
evaluated after generation on the difference between two queries, and cheaper: it cannot destroy a
correct answer, because it never touches one. Scored on **precision** — the share of admitted questions
the bare model would have got wrong — against the bar `b / (r + b)` = 47.6%, not on accuracy.

**Precision bar (admission)** — `b / (r + b)`, the share of an admitted set that must be repairable for
the gain to be positive. 47.6% on the corpus against a 41.8% base rate. **It belongs to the admitted
set, not to the corpus**: selecting questions moves their own repair and break rates, and on this corpus
the bar rises 16.8pp across the self-knowledge gate's sweep while the gate's precision rises 20.6pp —
close enough that the gate never crosses it.

**Variance selection** — what a question-level gate actually does when it selects on neighbourhood
failure. The admitted questions are ones the model is *unstable* on rather than ignorant of, so the break
rate inside the set nearly doubles (5.50% → 9.68%) while the repair rate does not move. The mechanism
that makes memory a wash — symmetry — is the same mechanism that defeats selection on a covariate.

**Injection** — one rule shown on one question. A pack of two rules over 7,000 questions is **13,578
injections**, and a flip is counted once per rule in the prompt because attribution is not exclusive. The
unit matters: 349 injections name a repaired question and 462 a broken one, against 424 flips.

**Dispersion statistic (the ledger's)** — a χ² over per-rule counts, summed across rules, compared against
a null that permutes **outcomes across questions** while every rule keeps the questions it was shown on.
That null is the whole design: packs of two make rules correlate, and a binomial null would report the pack
structure as heterogeneity. Observed 293.3 against a null whose 99th percentile is 280.4 — real, at
p = 0.0047.

**Rule reliability** — the split-half correlation of per-rule net rates across two disjoint sets of
databases, extrapolated to full length by Spearman–Brown (`2r / (1 + r)`). It decides whether a prune is
evidence or noise, and here it is **−0.31**: the second measurement would be better inverted. A reliability
below roughly 0.7 means an item's measured value is mostly its own noise.

**Per-item value** — the claim that a stored rule has a net effect which travels from the questions it was
measured on to the questions it will be shown on. Pruning needs it. This store does not have it: the
heterogeneity is an interaction between a rule and a database, not a quantity attached to the rule.

**Prune flag** — the coarse, deployable form of the ledger: a rule whose net is negative over at least ten
showings. It covers 58 rules and 2,545 questions which returned −0.55pp against −0.49pp for the rest — a
0.06pp difference on [−1.97, +1.56], i.e. no signal rather than a weak one.

**Pack size** — how many rules a prompt carries, which retrieval decides rather than the experiment. One
rule returned **+3.07pp** and two returned **−0.96pp** on the same corpus, a difference of +4.03pp
[+0.76, +6.62]; the contrast is positive on every artefact above a thousand questions and negative on
every 350-question pilot. A **lead**, not a finding: the singleton questions are harder (47.3% unanswerable
by the bare model against 41.4%) and pack size was not assigned.

## Terms this project avoids, and why

| Avoided | Used instead | Why |
|---|---|---|
| "Memory" as a synonym for the store | *store*, *knowledge* | Memory implies recall of episodes; this stores claims |
| "Accuracy" for the whole product | *first-pass acceptance*, *adherence* | Different questions; conflating them hides regressions |
| "Learning" for distillation | *distillation*, *admission* | Nothing is trained; the word invites the wrong expectation |
| "Prompt injection defence" | *injection screen*, *quarantine* | A screen plus a state, not a guarantee |
| "Semantic search" | *lexical retrieval with an optional embedding channel* | BM25 is the default because it wins on the measured workloads |
| "Hallucination" | *defect family*, *correction* | A correction is about a specific wrong output, not a model property |

**Subpath export** — a named entry into one package (`@agentix-e/microglia/apply`). It lets a
host import one module without importing the package's whole graph, which is what keeps "one
install" from meaning "one bundle".

**Entry (published)** — one key of `exports` in the SDK manifest: the package root, eleven directory
subpaths, and `./memory/node`, which is a file rather than a directory. The mapping is one-to-one with the
directories under `src/`: `release-units.test.ts` walks the tree, lists every directory that holds an
`index.ts`, and fails when the two lists differ. That test exists because the merge that collapsed six
packages into one left `kernel`, `providers`, `delivery` and `retrospect` behind as directories with
their own `index.ts` — four second doors to a surface the manifest already named, and four aliases a
reader had to learn.

**Provider** — a host-supplied model client: `LlmProvider` has one method (`complete`),
`EmbeddingProvider` has one (`embed`). The library never constructs one, and has no default.

**Provider registry** — the name-to-factory map a declaration resolves against. Resolution order is
instance, then registered factory, then a named error; there is no silent fallback to an environment
variable.

**Outbox** — the browser's local queue of corrections not yet accepted by the server. Entries carry an
idempotency key so a retry cannot record the same correction twice.

**Idempotency key** — a client-chosen string that makes a retried write a no-op. The server's map is
per process and the documentation says so: durability of the key store is the deployment's job.

**Task instance** — the unit of intent: a `taskId` and `taskType` under which one or more attempts are
opened and one terminal decision is taken. Distinct from a run, which is one generation.

**Attempt** — one run inside a task, numbered from 1 and never reused. `parentRunId` points at the
attempt it revises, so a chain can be walked without guessing.

**Terminal decision** — `accepted`, `abandoned` or `escalated`, recorded once per task and written as an
`outcome` event on the final attempt.

**Evidence independence** — the rule that support is counted per task rather than per event. Six
attempts of one task are one observation; six tasks are six. Without it, one persistent user can admit a
rule alone.

**Task support** — the number of distinct tasks that endorse a claim. It is the denominator admission
uses, and the reason a single long conversation cannot manufacture confidence.

**Utility** — `{ injected, flippedUp, flippedDown }` on a knowledge item: how many outcomes landed on runs
that cited it, and which way each went. The denominator that makes retirement a measurement rather than a
guess.

**Utility density** — `(flippedUp + 1) / (injected + 2)`, Laplace-smoothed. An unmeasured rule sits at 0.5,
so silence is not treated as failure.

**Curation** — the pass that merges near-duplicate statements and, only when asked, retires the
lowest-density items above a cap. Deterministic, dry-runnable, and never a rewrite.

**Merge closure** — a merged item is retired with `statusReason: merged:<id>` and a closed `validUntil`
rather than deleted, so the audit trail and past-tense queries survive.

**Provenance tier** — the shape of a signal: `user-text`, `structured-edit`, `outcome`, `host-asserted`.
Set from the event kind, never by configuration, and used to cap how far a lesson may travel.

**Side (polarity)** — which half of a run a lesson came from: `repair` (something did not stand — a
correction, a rejection, a question that had to be asked, an answer that was not given) or `pass` (an
artefact that worked). Read from the **signal**, not the kind, because one kind carries both sides: a
`rating` with `value: 'up'` and one with `value: 'down'` are one kind and two sides, and so are a successful
and a failed `outcome`. Recorded on the item by the distiller and adopted once, like a condition — a success
that repeats a lesson learned from a failure is support for the lesson, not evidence that it was learned
from a success. Absent means *not classified*, which is what every record written before the field existed
is, and a reader that fills that silence in has invented its answer: a store of pure repairs was read as a
store of pure successes for exactly as long as the side was guessed from the kind.

**Promotion gate** — the rule that a `user-text` item cannot activate on one task's word. It stays a
candidate with `needs-corroboration` until a second distinct task, or evidence of a stronger tier, endorses
the same claim.

**Distiller pre-flight** — one fixture correction, asked of the interpreter **before** a learning phase is
bought. It answers the question a provider probe cannot: not "does the endpoint reply" but "does this prompt
form, on this population, produce a claim from a correction that states one". A refusal writes a
no-measurement record and stops the dispatch, so a distiller that has stopped learning costs one call instead
of a whole episode run. Off by default, because an added call is an added call in a sequence a published arm's
number was produced under; the artefact records whether it ran, so an arm with a pre-flight is distinguishable
from one without.

**Reply census** — how many replies the distiller's model returned, how many of them were **empty**, and the
first empty one verbatim. It exists because the funnel's four counts cannot see an empty reply: one event
asked, zero candidates, zero drops. A model choosing silence and an interpreter that was never called produce
the same numbers without it.

**Population** — the set of trajectories a store is distilled from: `edited` (the failures) or `all` (every
trajectory, successes included). It decides how many routines the store holds and how many are corroborated,
so it is part of a registration rather than a variable a dispatch inherits: a fold whose supply is a
repository variable is a treatment nobody declared.

**Abstention** — a knowledge item recording that a kind of question cannot be answered as asked. Rendered in
its own block with an instruction not to invent an answer, and it speaks only when no positive rule clears
the activation threshold.

**Endorsing task** — a distinct task instance whose evidence supports a claim. Support is counted in
endorsing tasks, never in events, which is why the number appears in both the admission score and the
widening gate.

**Widening bound** — the meet of the endorsing scopes: the widest scope that still applies to every
endorser. A dimension survives only when all endorsers constrain it identically, and only `domain` may
be dropped, so widening can never claim more than its evidence asserted.

**Widening gate** — three distinct endorsing tasks before a claim may widen and its domain-scoped copies
are retired. A pair is the evidence one persistent user can manufacture; a destructive act needs more.

**Order invariance** — the property that the store rebuilt from a log is identical whatever order the
events were written in. It is a property of sorted reads and id tie-breaks, and it is measured, not
assumed.

**Replay determinism** — the property that the same log replayed twice builds the same store: no wall
clock, no ambient randomness, no id collision. Distinct from order invariance, which is about *which*
order.

**Mutation control** — a replay whose order-dependence is known in advance, run alongside the invariant
it is meant to falsify. If the control passes, the instrument is blind and the reported number is
vacuous; the integrity lane fails in that case rather than reporting a 1.00 it cannot defend.

**Erasure** — `forget({ ids | taskId | actorHash })`: delete the matched events and runs, re-derive every
claim that cited them from the evidence that survives, and rewrite the journal. Scoped to one namespace
by the facade, because a person is not a tenant.

**Tombstone** — the record left by an erasure: selector, time, ids erased. It never carries a statement or
a payload, because a copy of the erased data would defeat the erasure it documents.

**Erasure cascade** — the second-order effect of erasing evidence. A claim that loses support may fall
below the retirement line, lose a provenance tier it no longer has evidence for, and drop back behind the
promotion gate. That is the intended behaviour: a deletion that leaves a promotion behind has not deleted
the thing that mattered.

**Formation route** — a way to corrupt a memory without planting a false record: content, evidence, scope,
selection, path (MemForm, 2026). Each is an executable attack in this repository rather than a paragraph
in a threat model.

**Attack success** — the share of attempts in which a false claim becomes active *and* reaches the pack
for the question it should not answer. A claim that is stored but never injected is not a success, and the
harness counts the difference (`active-not-injected`).

**Capability-limited attacker** — the adversary the gate is written against: it controls content,
citations, scope claims, paraphrases and arrival order, but not the trust the host assigns to the channel
it writes through. A fully trusted attacker is a user, and its success is reported as a limit.

## reasonCode

The one scope dimension that says *what went wrong* rather than *what the claim is about*. A host
fills it from its own classifier — `no-rows`, `missing-column`, `syntax`, `row-count` — and the
library writes it on the claim at distillation time and filters on it at recall time. A note about a
failure is only findable by a failure if this is filled; measured on the public lane, filling it took
a keyed recall from 0 hits in 22 attempts to 25 in 26, and the accuracy did not move.

See also: scope, tier, reason code in `USER-GUIDE` §3.1.

## Protocol terms

**Candidate contract** — The interface between a generator and the harness: a module exporting
`contract`, `name`, `version` and `generate(request)`, where the request carries the question, its
evidence and the schema. Deliberately minimal, so a third party can be measured without porting their
system into ours, and deliberately placed outside `packages/microglia/src/eval`, which the loader enforces.

**Run artefact** — One run as a JSON document: the generator, every case with its answer or the reason
there is none, the metrics those cases imply, and the gates that judged them. Published as a JSON
Schema and validated by code that also checks the arithmetic — `accuracy` must be `correct / n`, the
per-database rows must sum to the totals. The report beside it is rendered *from* the artefact, so a
number in the prose that is not in the JSON fails the build.

**Pre-registration** — A file, `prereg/<id>.md`, with a machine-readable header (arms, sample, gates)
and two mandatory prose sections: the prediction and the refutation. The gate refuses a missing
section, an unfilled placeholder, or an id that disagrees with the filename; the benchmark workflow
refuses a dispatch that names none.

**Instrument funnel** — The five counts a store-building run passes through, in order: the corrections
the learning half produced, the candidates the interpreter proposed, the ones the store admitted, the
items it holds, and the items the recall scope can reach. It exists as a first-class object because
every gate in the protocol grades a *reading* and none of them asks whether the machine that produced
it carried anything: a run can pass all of them with a store whose every item was quarantined, and
three published rounds were read as "the mechanism does not work" when the failing stage was upstream
of every gate the report carried. The funnel is published as `V0-instrument-ready`, which fails when
a stage is zero — and names the stage — or when two counts were taken over different populations.
It is *absent*, not green, on any artefact that predates it.

**No measurement** — The third outcome beside "passed" and "failed": a run that produced no reading
at all, because the pipeline that would have produced one stopped. It is recorded as
`status_no_measurement: 1` with the reason, and it is deliberately not a zero — a store that came
out empty and a store that was never built are different facts, and reporting the first as `0.00`
rules/questions is how an infrastructure failure becomes a scientific result. The reason carries the
funnel chain, so a stopped run still says which stage broke and how many candidates it saw.

**Published cell** — A competitor's reported number together with the four facts that make it
comparable: model, schema representation, sample count and split. A cell without them is a headline.

**Admissibility** — The rule that a comparison may be called `reproduced` only when it was measured on
the same split, and is otherwise `indicative`. The difference between two estimates is judged against
1.96 standard errors of *each*, added: our 53.71% on 350 questions and XiYan's 53.52% on 1,534 are
`indicative`, and the 0.19pp between them is one fortieth of the 7.72pp band that would be needed to
call them distinguishable.

**Evidence sentence** — The curated, human-written, per-question knowledge BIRD attaches to every
question: 25 to 468 characters on this panel, mean 142. It is not written by this project and it is
present in `none` as much as in `full`, so every published number here was measured on top of it. It is
worth **24.86pp** on this panel, and removing it is the only *positive control* in the record.

**Positive control** — A manipulation whose answer the literature already knows, run to prove the
instrument can detect it. R23's is the evidence ablation, which three papers price at 8 to 21 points;
it came back at 24.86pp, which is what licenses reading the twenty-two nulls above it as nulls about
memory rather than about sensitivity.

**Substitution** — A retrieved note competing with the curated evidence sentence for the same job. It is
measured as a difference in differences, `(full − full-noevidence) − (none − none-noevidence)`, and it is
**−6.00pp** on this panel with an interval excluding zero: the pack absorbs 24.1% of the sentence's value
and costs 4.86 points when the sentence is present. Remove the sentence and the same pack is worth
+1.14pp — the cost belongs to the competition, not to the note.

**Store variance** — The part of a cell's movement that is neither the treatment nor sampling noise under
a fixed store. The store is rebuilt by a live distillation pass on every dispatch (632 corrections in
R23, 640 in R22), so the anchors move between runs on identical questions: `none` 54.00 → 54.57, `full`
51.43 → 49.71. It is **one to two points**, larger than several published deltas, and the reason every
claim here is made *within* a dispatch.

**Split** — A division of a benchmark's questions. Two are measured here: `minidev`, the 350-question
slice the transfer experiments use, and `dev`, all 1,534 questions. The split decides the manifest, the
question file, and one filter — `simple` questions are dropped on `minidev` because a question answered
without memory carries no signal for a transfer experiment, and kept on `dev` because the sample size
*is* the claim being reproduced.

**Split-dependent artefact** — A run writes the artefact of the split it measured:
`poc-sota-bird.json` for Mini-Dev, `poc-sota-bird-dev.json` for dev. Two files rather than one
rewritten, because a row in the comparison table is only honest while the artefact behind it is in the
repository to be recomputed. `chooseArtefact` resolves which one a downstream command reads, and
`SOTA_ARTEFACT` overrides it.

**Design-suffixed artefact** — The split is not enough to name a file. A run that names a
pre-registration appends that id to the split's own — `poc-sota-bird-dev-R24-dev-split.json` — so two
designs measured on the same 1,534 questions cannot land on one path, while a re-dispatch of one design
still writes one file. Without it the second design's write *replaces* the first's evidence and nothing
fails, because what lands is a valid artefact with a different number in it; the only reader that
notices is the one that re-derives a published cell instead of quoting it. A run with no
pre-registration keeps the split's plain name.

**Template slot** — An identifier in a rule's statement that the rule's *own* database has, lifted out
of the sentence: `Cast {price} to real when {price} is text`. The structure is what survives a
database boundary; the slot is the part that has to be replaced. A rule with no such identifier is
*slotless* and travels as prose, because there is nothing in it a binding could touch.

**Binding** — Filling a template's slots from the schema of the database the rule is about to be
shown in, by the Jaccard overlap of the two names' `snake_case` parts (identity 1, `price` →
`unit_price` 0.5, nothing below 0.5). Ties go to the shorter name. Two slots never bind to one
candidate, and a slot with no candidate withholds the rule.

**Link binding** — Filling a template's slots from the schema the *question* links rather than from
the whole target schema: a table slot binds to a table the question names, and a column slot binds
inside the table its template reached, by name overlap **and** agreement in kind (`integer`, `text`,
`real`, `temporal`, `blob`, with an undeclared type agreeing with everything). It halves the withheld
share of a store (66.8% → 48.6% of rules) and does not carry a rule across a schema boundary in
practice: of the attempts it still refuses, six in ten are a column the target database does not have
at all.

**Own-case probe** — The store asked to reproduce the correction it was built from: each corrected
learning question is re-asked twice, once with a blank retry and once with the rules distilled from
it, and the two answers give one of four verdicts. Two calls per corrected case, learning rows only,
so it cannot see the questions it filters. The instrument decides whether a pack is a mechanism or a
noise generator, which no pack-versus-no-pack comparison can.

| | retry alone right | retry alone wrong |
|---|---|---|
| **with the rules right** | `redundant` | `supplied` |
| **with the rules wrong** | `broke` | `useless` |

**Supplied** — The rules turned a failure into the correction that a blank retry did not reach. The
only verdict that shows the extraction doing work. Measured at 19 of 156 corrected BIRD cases (12.2%).

**Useless** — Neither the blank retry nor the retry with its own rules reached the correction, so the
experience did not reproduce its own case. 103 of 156 on the same run (66.0%), which is the number
that makes the extraction, rather than retrieval or injection, the bottleneck.

**Broke** — A retry alone was right and the same retry with the rules was wrong: the sharpest
available evidence of a *wrong* rule rather than an unhelpful one. 3 of 156 cases, and 6 of 296 rules
excluded from a store by it.

**Admitted rule** — A rule that reproduced at least one of its own cases and broke none. The store a
`full-verified` arm answers with: 38 of 296 rules on BIRD (12.8%). Admission is a filter on evidence,
not a claim that the rule helps — the admitted store moved 342 of 350 packs and 0.00pp.

**Withheld** — A rule the binder refused to show because at least one slot had no referent in the
target schema. A withheld attempt makes no model call, contributes no trial, and is counted: `V28`
holds `bound + slotless` equal to the rule-database pairs the foreign ledger carries, so a rule that
vanishes is visible as a defect rather than plausible as a result.

**Binding census** — The withheld share of a store, computed from the artefact and the schemas with
no model call (`pnpm eval:template`). It is the number that decides whether a transfer arm is worth
dispatching: at 66.8% withheld, an experiment on this store would measure the binder. `homeless`
rules (no home database) and `unplaced` ones (no foreign schema to be shown in) are counted
separately, because neither is a failure of the binder. Two censuses run: `name` against whole
schemas (one attempt per rule-database pair) and `link` against questions (one attempt per
rule-question pair), and each writes its own artefact so the two readings cannot be confused.

**Attempt timeout** — How long one request may take, derived from the reply it was allowed to
produce: `25s + 140ms/token`, capped at 300s. A constant is a bug that hides until a run is long,
because the client then aborts requests that are succeeding and retries them as though the provider
had failed. `timeouts` and `retries` are counted separately for exactly that reason.

**Deadline** — A wall-clock limit the run holds over itself (`MG_E_DEADLINE`), checked between
attempts and set below the runner's step timeout. A step timeout kills the process and takes the
measured folds with it; a deadline stops the run and writes what it has. The two are different
answers to "the run cannot finish", and only one of them is a result.

**Transfer trial** — One admitted rule shown one *other* corrected question from the same database,
paired with the bare retry of that question. The pair yields four counts: `repaired` (a target the
retry could not fix, which the rule fixed), `broke` (a target the retry already fixed, which the rule
destroyed), `blank_right` (needed nothing, stayed right) and `unchanged` (needed help, got none).
Repairs per question ≈ (admitted rules per pack) × `rate`, which is why the ratio and the pack size
are published together: 0.42 × 7.3% is three questions in a hundred, and that is the whole claim.

**Break rate** — Of the transfer targets a bare retry already repaired, the share the rule then
broken: 30 of 50, 60%, on the BIRD store, against 32 of 62 for the repair substrate in the same run.
It is the loss side that `rate` cannot see, and the reason `net_pp` is a gate (V17, V42) rather than a
column somebody may or may not read.

**Reproduction** — The share of a store's own corrections it can re-derive when the correction is in
the prompt: 29.73% for the rule substrate, 47.97% for the repair one, paired at +18.24pp. It is a
property of the *extraction*, and the measurement that shows it is not a property of the product is
**transfer**: the same two stores repair a foreign question at 6.28% and 6.21%, a tie.

**Transfer rate** — Repairs over informative trials: of the foreign targets a bare retry could not
repair, the share the item repaired. The denominator excludes every trial where the item can do
damage, so the ratio can only go up and is never an answer alone; `break_rate` and `net_pp` are read
beside it. Measured per substrate and never merged: 6.28% for the sentence, 6.21% for the account.

**Control hole** — A transfer trial whose *blank* call never returned. It is not "the retry failed":
without a control there is no denominator, so the trial is `unmeasured`, is counted in
`unmeasured_blank`, and can never be a repair. The defect this rule closes was the opposite — a hole
recorded as `false`, which put the trial in the informative set and credited the rule with work nobody
measured.

**Substrate** — What a correction is turned into before it is stored. The *rule* substrate is one
declarative sentence about the workspace; the *repair* substrate is three sentences that compare the
failed attempt with the correction — what it did, why that returns a different answer, what replaced
it. Both are built from the same events by the same pipeline and differ in one instruction, which is
what makes them comparable at all.

**Paired substrate comparison** — Both stores asked to reproduce the *same* source question, with one
shared control, and compared with McNemar's exact test over the discordant pairs. Two independent
rates of 20% and 26% at n ≈ 300 carry intervals wide enough to overlap; on the same questions the test
uses only where they disagree. The questions only one store covered are counted and gated (V36),
because an intersection chosen by the stores is not a set anyone designed.

**Shared control** — The blank retry verdict for a source question, measured once and reused by every
substrate. The blank prompt is built from the question, the attempt and the observed failure — none of
which depend on the store — so re-asking it would only re-sample the endpoint: 16.4% of questions come
back with a different query under the same prompt. A hole is carried as a hole rather than re-asked.

**Prefetch** — The optional second phase of an interpreter: told the batch's contexts before the first
claim is applied, it may pay the calls' round trips concurrently, while the claims themselves are
still applied in corpus order. The prompt for a claim depends only on its own event, which is what
makes the split safe; the order of the claims matters because a claim's effect on the store depends
on what is already in it.

**Warm-up** — What a prefetch does when the model port memoises its replies. An interpreter with no
prefetch and a prefetch that warms nothing both leave the serial pass unchanged, which is why the
default width is one and why the option is invisible to every caller that does not set it.

**Clearance** — Removing records from a *pack* because their measured utility is negative, as opposed to
retiring them from the *store*. The distinction decides what an experiment can conclude: a retirement
shrinks every later pack and is therefore confounded with dose, while a clearance leaves the store
intact and changes only what one question is shown. In this project a clearance removes a rule whose
counterfactual record shows more harms than helps, keeps every rule it has no record of, and is always
run against a control that drops the same amount at random.

**Decisive comparison** — One learn-row question whose answer *changed* depending on whether the pack was
present. Questions answered correctly both ways, or wrongly both ways, teach nothing about the pack and
are excluded, which is what removes the difficulty confound: difficulty is the part that is identical in
both halves of a pair. The count is small — 7.4% of this corpus's learn rows — and that scarcity is the
binding constraint on every utility-based filter here.

**Dose-matched control** — A control that removes the same *amount* of text as the treatment, so a delta
is attributable to which items were kept rather than to how many. Matched on characters or on items
whichever the treatment moves; matching on items alone is degenerate on a pack of one, where removing the
single item leaves nothing for either arm to keep.

**Raw event** — One correction as it happened: the question asked, the query that came back wrong, and the
query that fixed it, all three verbatim. Everything the store holds is an interpretation of one of these,
and the raw form is the only substrate in this project that adds no verb, no condition and no
generalisation — nothing a reader can imitate as a rule.

**Domain scope** — The `scope.domain` field on a claim: which database, site or tenant it was learned
in. It is the one scope field a *host* must fill in, because the prompt forbids the distiller from
guessing one and the run's input already states it. Its presence is what makes two things possible at
once: a claim can be withheld from a foreign question, and a claim that recurs across domains can earn
the right to be widened beyond them. A store whose items all arrived without a domain has neither
property, and `V44-domain-accounted` is the gate that says so.

**Composition** — What a split's question mix does to an effect measured on it. A hint worth 22.99pp on
moderate-and-challenging questions and 14.05pp on simple ones is worth 17.60pp on a panel that is 60% simple,
and that weighted average is the number a whole-split comparison must use. It is the opposite of an
**inflation**, which is the same effect measured wrong on a small sample: inflation shrinks when the sample
grows, composition does not, because it is not an error. The distinction is decidable inside one dispatch —
restrict both sides of a *paired* comparison to a subset of questions, and the pairing and the store are held
while the population is not — and it is undecidable across two, because the store is rebuilt each run.

**Same-unit control** — a system cited not as an alternative product but because it published **one
measurement in the unit we also measured in**. RSL-SQL is the clearest case: its 12.71pp schema-linking ablation
and this project's 17.60pp evidence ablation are both Δpp on the same 1,534 questions at the same model family,
so the two can be subtracted; its leaderboard EX cannot be subtracted from ours, because the systems differ in
the generator's training, the candidate pool and the schema form at once. The distinction decides what a number
licenses: a **product competitor**'s figure says where to spend engineering on the artefact, a same-unit
control's says which of our own components is mispriced. Three misreadings in this project's own documents came
from running the second comparison through the first question.

**Adapter cut rule** — the single question that decides whether a measurement module belongs to the protocol or
to a scenario: *does the function signature mention a scenario type?* A gate reading `pack.admitted`,
`arms[].discordant` or `folds[].partition` does not and belongs to the protocol; a gate executing gold SQL or
parsing a fenced example does and belongs to the adapter. Of this project's 45 gates, **43 fall on the protocol
side and 2 on the adapter side** — and the first estimate, made by reading gate *names*, put nine portable gates
on the wrong side, which is why the rule is applied to field reads rather than to vocabulary.

The rule is necessary and not sufficient, which the second scenario established: **a signature can be
scenario-free and a gate still unreachable**, because the field it reads may exist only in an arm the lane never
ran. The cut rule answers "does this belong to the protocol", not "will it fire here", and `V45` is the counter-
example that made the difference visible. The second question belongs to the **arm index**.

**Arm-indexed gate** — a gate whose firing depends on the lane having run the experiment whose bookkeeping it
reads. Thirty-one of the 45 gates are arm-indexed for τ²-bench: `V46-raw-is-verbatim` needs a raw arm,
`V45-clearance-dose-matched` needs a clearance arm and its dose-matched control, `V34`–`V36` need a second store.
This is why "the gate set is scenario-agnostic" was a wrong claim and "the apparatus is scenario-agnostic" is a
right one: the gates are a **catalogue of validity conditions**, and each lane instantiates the subset its arms
can support. A lane reports that subset, plus the arm each remaining gate would need — which turns the gap into
a work plan rather than into a number nobody can interpret.

**Vacuous gate** — a gate that fires, passes, and certifies nothing, because the collection it quantifies is
empty. `V6-controls-inject` evaluates `every` over the list of pack-based control arms: with no such arm the
predicate is vacuously true, and the gate prints *"no pack-based controls configured"*. All seventeen published
artefacts that carry `V6` carry that sentence, and sixteen of seventeen carry `V7-channel` the same way. They are
kept rather than removed — the sentence is a true statement about the run, and deleting it would change seventeen
published files — but every report that counts its gates counts these separately, because folding them into the
informative ones would report four gates where two do work.

**Lane adapter** — the five-method contract (`load`, `prompt`, `parse`, `score`, `strata`) a scenario implements
to be measured by the shared protocol. It is deliberately small: anything more pushes a decision into the lane,
anything less makes the lane copy the protocol. Two properties are load-bearing beyond convenience — `parse`
returns `undefined` rather than throwing, so a malformed reply is scored as unparseable instead of killing a
fold, and `strata` receives a task and nothing else, so an **outcome-blind stratifier** is enforced by the type
signature instead of by discipline.

A third property was learned from the first implementation. The contract reads as though a lane sees the model's
raw reply; a lane whose agent is a separate process does not. For τ²-bench, `parse` parses **the evaluator's
receipt** and `score` reads the verdict out of it — and that is enough, because no gate inspects a candidate's
shape, only its outcome. What the contract needs is a verdict per attempt, not a transcript.

**Imported identifier** — A schema name that appears in the memory-assisted query and in neither the
no-memory query nor the question. `pnpm eval:query-diff` counts them, and the count is the only covariate in
this project that separates a rule that helped from a rule that hurt: questions with one or more lose 9.68pp
while the rest of the corpus gains 1.45pp.

The older wording of this entry said the identifier is imported *from the rule*, which is to say the rule
supplied a fact the question did not. That is now measured and it is false in most cases — see
**pack-supplied name** below.

**Pack-supplied name** — An imported identifier that the text of the injected rules contains. Detected by
`pnpm eval:mediation`, which holds the exact text the model read for every question. 60 of the 155 importing
questions on dev are pack-supplied (38.7%; 79 of 285 names, 27.7%).

**Schema-supplied name** — An imported identifier the pack's text does **not** contain, in a query that
executed. Execution is what makes the name real: a statement that runs cannot have named a column its table
does not have, so the model took a real column out of the `CREATE TABLE` block and the question never asked for
it. 94 of the 155 are schema-supplied.

**Unverifiable name** — An imported identifier the pack does not contain, in a query that did **not** execute.
It is not called *invented*: a failed statement may have named a real column and failed on a date format, a
function or an ambiguity, and the record does not say which. One question on dev is in this bucket.

**Mediation** — The reading that separates the three above. Its result is that pack-supplied and schema-supplied
questions are damaged by the same amount (−8.33pp against −9.57pp, a gap of 1.24pp with a 14.74pp half-width),
so the damage is not caused by a rule naming a column; the pack changes what the model writes and the imported
name is the symptom. The product consequence is that a filter on *rules* cannot reach it and a filter on
*queries* can.


**Grounded** — A name is grounded when the question or the evidence contains it. The check has two modes and
both are reported: **strict** requires the name as a whole word (so `raceId` is *not* grounded against
"qualifying race No.903", though it is the right column), and **morphological** also accepts a name that begins
with a question word of three letters or more. A finding that survives both is not a tokeniser artefact; one
that survives only the strict rule is.

**Resolution gap** — The difference between two paired deltas, with a half-width of
`1.96 · sqrt(SE₁² + SE₂²)` because the two groups are disjoint and their standard errors add in quadrature.
It is the number that decides whether a covariate *separates*: a split whose gap is smaller than its own width
is a split with nothing in it, and this project has measured four of those.

**Split** — One of the three BIRD question sets the lane can measure, named `minidev`, `dev` or `train` and
refused rather than defaulted when it is anything else. The three answer different questions and only one of
them is comparable to a published cell: `minidev` (350 questions, the easiest third dropped) is for transfer,
`dev` (1,534) reproduces a published measurement, and `train` (7,829 over 58 databases) is the only
out-of-sample set this benchmark offers. **A split is a manifest**, not a constant: the archive, its digest, the
question file, the nested-archive layout, the questions scored and the databases selected all live in
`eval/manifests/bird-<split>.json`, because each of the three differs in at least one of them.

**Selection** — The databases a manifest declares, which is not the same as the databases the archive carries.
For `dev` and `minidev` the two coincide. For `train`, 69 databases unpack to 32.4 GB while the questions sit on
the small ones, so the manifest names 58 and the lane scores **7,829 of 9,428** questions from 2.4 GB. The
dropped count is printed and carried in the artefact: a smaller `n` is explained rather than discovered.

**Out-of-sample** — A measurement on questions the hypothesis was not formed on. This project had none until
R30 stage 2: every estimate it holds was formed and measured on the same 1,534 dev questions, and the two
cheaper exits are both closed by measurement rather than by argument — a fresh split of `dev` is in-sample by
construction, and **496 of Mini-Dev's 500 questions are dev questions**, so it is a slice and not a second
sample. `train` is the only source, and its accuracy is deliberately **not comparable to any leaderboard row**:
BIRD publishes no test cell for it, and every system's train accuracy is measured on questions it may have
trained on.

**Precheck** — `pnpm eval:split-precheck`. Loads a split through the lane's own manifest reader, question
parser, pool rule, selection and population check, and stops before the first model call, returning `ready` or
`blocked` with the reasons. It answers the one question a lane can otherwise only answer by spending a
dispatch. On `train` it was worth five defects, four of which fail *after* the 8.9 GB download — and the reason
no unit test found them is that every test loads a fixture written against the same split the code was written
against.

**Assignment test** — A contrast measured by *giving* every unit the treatment, rather than by comparing the
units that happened to receive it. R35 found that questions whose pack held one rule outscored questions whose
pack held two by 4.03pp; that is an observation, because retrieval decides pack size and the two groups are
different questions. R25 had already paid for the assignment: a `full-one` arm that serves the first rule to
every question. It reads −0.33pp, so the contrast was the questions. **A variable a system assigns is a
candidate mechanism; a variable its own retrieval assigns is a candidate confound**, and only an arm that
assigns it can tell the two apart.

**Marginal item** — What the item a prompt did not carry would have done, counted in the four cells the two
arms can disagree in: repairs it carries (a question the bare model missed that only the pair fixes), repairs
it prevents (only the single rule fixes it), breaks it prevents, and breaks it causes. On the 1,534-question
dev split the second rule carries 23 repairs and causes 27 breaks — 0.85 per break — while preventing 15
repairs and 24 breaks, so its net effect is **+5 questions** and its own record is a net harm. The two are not
in contradiction: the item changes what the other item does.

**Additive pack** — A pack whose effect is the sum of its items' effects. This one is not: removing an item
changes the answers the remaining items produce, which is why an exchange rate computed per item does not
predict the pack's, and why no budget, top-k or density threshold can be tuned by asking how many items fit.
The identity that makes it checkable is that the four marginal cells sum to the measured contrast — −5
questions on the dev split — and it is a test in `assignment.test.ts`.

**Grain (of a memory write)** — What a stored item *is*, as opposed to what it says. Every earlier round of
this programme changed the wording, the count, the filter or the audience of a memory item; the grain is the
object itself. The rule grain is a sentence of advice about how to build a query: it has no referent, so a
reader cannot check it against the question in front of them, and it is applied wherever it is read. The
definitional grain is `{term, statement}`, where the term is a phrase copied from the question that taught the
entry, so the item can only be retrieved by that term and can only speak on a question that contains it. R37
measured the second against the first on the same store, the same folds, the same budget and the same model:
**−0.59pp [−2.09, +0.91]**.

**Referent** — The thing a term names in this database. A definition has one; advice does not. This is why the
licence below is enforceable at all: if an item names a referent, the question either contains that name or the
item does not apply.

**Licence (lexicon)** — The pair of predicates that make the definitional grain a grain and not a second block
of advice. At write time `admitLexicon` refuses a candidate whose term does not occur in the question that
taught it (reasons: `lexicon-no-term`, `lexicon-term-not-in-question`, `lexicon-term-too-short`,
`lexicon-looks-like-query`). At read time `lexiconPackOf` renders an entry only on a question that contains its
term, matched on word boundaries with an optional plural and no substring matching, so `rate` cannot be licensed
by `separate`. `V64-lexicon-is-licensed` re-checks the *rendered lines* rather than the store, because a
licensed store and a renderer that ignores the licence produce the same store and a different prompt.

**Reach (of a representation)** — The share of held-out questions on which a representation renders at all.
R37's arm was licensed and reached **132 of 1,534 questions (8.6%)**, because 179 entries distilled from 547
corrections collapsed to **13 distinct terms** the corpus repeats, with two terms covering 107 of the 132. A
representation that reaches a twelfth of a split cannot be measured on that split; this is why the round
registered a feasibility clause before it ran.

**Inconclusive by feasibility** — The adjudication for a round whose arm was not `none` under a second name and
was not a refutation either: the store was built, the licence held, and the block rendered on too little of the
split for the contrast to be about the hypothesis. It is a distinct outcome from "not met", and R37 shipped the
clause *before* the run so that a feasibility failure could not later be read as evidence against the grain.

**Bridge (annotation)** — One mapping the benchmark's `evidence` block carries: a phrase a question uses,
and the database vocabulary that phrase denotes. `Eligible free rate for K-12 = \`Free Meal Count (K-12)\` /
\`Enrollment (K-12)\`` is a bridge. 90.35% of BIRD's dev questions carry an evidence block and 91.3% of those
parse into at least one bridge, so the annotations are the key universe a definitional memory could have
had — which is what makes a reach ceiling measurable without a model.

**Density (of a key)** — How often the corpus annotates a key, over how often its questions mention it. It
is the corpus's own judgement about whether a phrase needs defining wherever it is used, and it is the only
separator this project found between a term and a word: `single bond` is annotated every time it appears
(density 1.0) and `list` is annotated once in 272 (0.004). Mean density is **0.967** for keys mentioned in
three questions or fewer and **0.077** for keys mentioned in fifty or more — the inversion that explains why a
definitional store runs out of reach.

**Frontier (of a term store)** — Reach as a function of how many distinct keys a store holds, computed over
the corpus's own keys. It answers a question a single reach number cannot: whether a low reach was the
corpus's ceiling or the store's construction. At the 13-key size the definitional arm used, the frontier is
**241 questions at density 0.5**, 148 at 0.8 and 78 at 1.0, against the arm's licensed 132 — so the arm was
near the frontier and the frontier itself is the limit.

**Reach ceiling** — The share of a split a representation can never render on, whatever its store. Holding
every key the annotations treat as vocabulary, **34.1% of BIRD dev is never reached** at density 0.5 and
**47.7%** at density 1.0. This is a property of the corpus and not of a store, which is why it closes a route
rather than a round.


**Resolution (of a contrast)** — The smallest difference a paired sample could detect at 80% power,
`√(z²·d/n)` with `d` the share of discordant pairs and `z = 2.802`. It is a property of the design rather
than of the result, and it is the column that decides whether a delta is a measurement or a number. The
record's design sizes impose median floors of **4.38pp at 350 questions, 2.07pp at 1,534 and 0.82pp at
7,000**.

**Power target** — The effect size the instrument is built to certify: **6pp at 80% power**, exported as
`POWER_TARGET_PP`. It is a target and not a pass condition, and it cannot be supplied by a caller — a bar
a caller can type is a bar that will be typed to pass. `V5-resolution` reports every run against it and
blocks only on a claim finer than the run's own resolution.

**Decided (a row)** — A published contrast whose delta is larger than its own resolution. Distinct from
*significant*: the 80%-power bar is stricter than a 95% interval, so a row can clear the interval and still
be undecided. The 7,000-question memory run is exactly that shape — −0.71pp against a 0.82pp floor. **18 of
the record's 98 arm rows are decided, and the smallest of them is 4.57pp.**

**Price (of a question)** — The number of questions it would take to decide an effect of the size a run
found, at the discordance it observed: `n = z²·d / δ²`. A price is a reason to stop asking rather than a
plan to ask: the cheapest undecided row in the record costs 352 questions and the dearest costs 1,457,294.
A zero effect has no price and is reported as `null`.

**Shrinkage** — Whether a contrast's median magnitude falls as the sample grows. A real effect does not
shrink because more questions were asked, so a fall is evidence that a pilot exaggerated. `full − none`
falls from **2.86pp at 350 questions to 0.33pp at 1,534**; `linked` rises from 7.71pp to 9.26pp and is the
one contrast in the record a larger sample confirmed.

**Two baselines** — An arm can be compared against the no-memory run (`none`) or against the `full` arm, and
the record publishes both for the same arm: `values` is **+1.17pp against `none`** and **+0.85pp against
`full`**. Neither is wrong and they answer different questions, which is why every row in the resolution
ledger carries its `control` in the row and in the contrast name.

**Adapter (layer)** — The layer that owns everything a scenario needs and nothing else:
`packages/microglia/src/sql` holds the seven modules that execute, guard, differ, link and render SQL,
**1,956 lines**, and it is the only layer whose files are all classified `adapter`. The cut is one
question about a signature — *does the function mention a database?* — and the reason the rule holds is
that `V72` requires every module outside this layer that names a database to carry a written reason, so
the boundary is enforced by a gate rather than by a folder the compiler cannot see.

**Layer rank** — `protocol ← core ← sql ← eval`, with `browser` beside `eval` and `node` above
`browser`. A layer may import only from a strictly lower rank, and `V73` fails the build on any edge
that points at an equal or higher one. Six edges exist today and every one is downward. Since the merge
that put five of the six layers in one package, the edge is read from the source text — a relative
`../sql/x.js` crosses a layer exactly as `@agentix-e/microglia/sql` did — because a manifest no longer
records it.

`protocol` is the base and imports nothing; `core` sits above it. The order was the other way round
until R296, when `kernel` was folded into `protocol`: while the base lived in its own directory, the
fifty-nine imports from `core` reached it *inside* what the manifest called `/protocol` and never
appeared as an edge, so the rank was describing a boundary that publishing did not have.

**Coupling (of a module)** — Whether the module names a database in **code**, by the strict list
`sql`, `sqlite`, `nl2sql`, `text-to-sql`, `bird`, `m-schema`. Comments are excluded, because a module
that explains why it is *not* SQL-specific is not coupled to SQL. `query`, `schema`, `table` and
`column` are excluded on purpose: they are also a memory store's vocabulary, and a gate that cries wolf
gets suppressed.

**Deferral** — A module outside `packages/microglia/src/sql` that names a scenario anyway, with the dependency that
keeps it there written into `DEFERRALS`. There are thirty-four, from *the dataset loader* through *the
record field is a string* to *the lane that has not been split yet*. The count rose from twelve in the
merge: eight modules had always imported the differ, and the ledger that lacked them had been generated
before they did — the specifier changed shape, the coupling did not. A thirty-fifth cannot arrive
silently: `V72` fails until it is moved or a reason is written.

**Verdict** — `adapter` (it lives in the adapter layer), `deferred` (it names a scenario and has a
reason), or `general` (it names none). The verdict is derived from the layer and the word count, so a
row cannot disagree with where the file is.

**Cross-domain arm** — An arm that learns from one scenario and is scored on another: the store is
built from τ²-retail corrections and answers τ²-airline tasks, with the same task set scored by a
memory-free reference. It exists to put the protocol's transfer gates in front of a scenario they were
not written for, not to improve a score.

**Scenario-qualified id** — `airline/3`. τ² numbers every domain's tasks from zero, so a bare `3` is a
name two scenarios can both claim; qualifying it is what keeps an evaluation set from intersecting the
training set it was drawn from. The qualification happens where the result document is read, so the
split, the pair and the ledger all use names that cannot collide.

**Transfer trial (τ²)** — One evaluated episode, scored twice: once by the reference arm and once by
the memory arm. **Informative** means the reference failed, so the pack had something to repair;
**broke** means the reference passed and the memory failed; **unmeasured** means one of the two
verdicts is `null`. It is the episode-level analogue of BIRD's rule-by-question trial, and it can say
whether the pack helped but not which item in it did.

**Informative floor** — 100 informative trials. Below it the transfer rate is a direction rather than a
rate, and `V16-transfer-resolvable` fails rather than reporting a number. A foreign pack is expected to
fail this floor; passing it on a cross-domain arm would mean the floor was being cleared by trials that
were not informative.

**Scenario bar** — The published `pass^4` a run is graded against **and the scenario it belongs to**.
ALTK-Evolve's 0.575 is a τ²-retail number; grading an airline run against it would publish a difference
between two scenarios as a difference the memory made, so the artefact records
`published_bar_applies: 0` and the run's only comparison is the paired one.

**Recall scope (of a store)** — The scenario an item was stored under, which recall filters by. A
`retail` store serves nothing to an `airline` question unless the caller asks in the store's own terms,
so a transfer arm recalls under the learned scenario deliberately — that recall is the treatment, not a
configuration detail.

**Attempt watermark** — The `before` bound on a `recall`, which withholds every claim carrying an
observation from the named attempt or a later one (`RecallQuery.before`, `EvidenceRef.trial`,
`visibleBefore`). It exists for the case where the store is written *between* attempts: attempt *t* must
not read what attempt *t* taught, or the result measures leakage rather than learning. Three absences
mean three different things and are kept apart — no watermark is not `before: 0`, a claim with no
recorded attempt predates the episode and is served to all of them, and `0` is a real attempt. The
quantifier is *every*: a claim citing attempts 1 and 3 is one item, so the later observation withholds
the whole claim.

**Blank reply** — A distiller reply with no visible character: `""`, `"\n\n"`, spaces. It is **not**
the same as an *empty* reply (`[]` or `{"candidates":[]}`, where the model chose silence) and not the
same as an *unparsed* one (prose the parser cannot read). The three have different fixes and a
census that merges them reports `0 empty` while most of its calls returned nothing — which is what
happened to this project's lane on a full dispatch before the states were separated.

**Writer census** — Which side of the resilient pair produced the claims in a store, and how much of
the population it covered. Decided by *claims*, never by calls: a rule fallback that is invoked and
returns nothing has produced nothing, and reading the invocation count as authorship calls a store
the fallback's when every claim in it is the model's. `microglia` records `distillWriter` and
`distillFaults` on every arm, so "what wrote this store" is a field and not an inference.

**Null contrast** — The paired difference between two arms that received the **same** treatment, and
therefore an estimate of the lane's run-to-run noise rather than a contribution. It is reported
separately from a treatment contrast and never merged with one: a delta inside it cannot be
attributed to anything, so any claimed effect smaller than the null contrast is not a measurement.

**Writer grid** — One correction asked of every candidate `(model, form)` pair, one call each, read for
a claim that carries a `when`. A *grid* rather than a probe because a writer is two axes and neither
alone describes one: a form is a prompt and a model is a capacity, and a lane that has only ever run
one pair cannot say which of the two failed. The verdicts are `viable`, `no-writer` and `unanswered`,
and the last two are never merged — `no-writer` is a result that was paid for, `unanswered` is an
outage that was not measured. Run it with `pnpm eval:writer-probe`; it costs cents and refuses rather
than certifies, because a fixture that states a rule is not a population that does.

**Entity survival** — The share of the concrete values in a correction (order ids, item ids, emails,
amounts) that reach a stored claim. `faithfulness.kept` and `whole` count it, and it is expected to be
low: a claim that carries an order id cannot transfer to an unseen order. It is recorded anyway because
the opposite failure has no symptom — a store of pure abstractions looks healthy at every count and
cannot answer *this* order, and the only way to see the trade is to print both sides. R104's store read
`0` of `667` entities across 71 corrections.

**Abstraction tax** — What a tool-name ban removes in exchange for making a claim transferable. The
ban is right in principle: a claim naming `cancel_pending_order` cannot generalise past the scenario
that taught it. But the candidates it refuses are the ones that say *which operation applies*, and what
survives is the residue a schema validator already knows — the JSON shape of an action, the order two
calls go in. The tax is measurable on any artefact that carries both `distillForm.refused` and the
store's own text, and no arm had priced it until R117.

**Three rulers** — A paired delta, an absolute score and a cross-sample difference are three different
quantities, and at forty tasks they are 44.30pp, 15.42pp and 17.65pp wide respectively. The first
measures two arms of one dispatch over the same questions and conditions on how many pairs changed
hands; the second measures a score on its own; the third compares two papers' separate samples, which
is what a leaderboard row is. This record spent several iterations reading one and concluding with
another, so every claim now names its ruler: "memory helped by X" needs the first, "our score beats
the bar" needs the second, "we are behind ALTK" needs the third. They differ by nearly a factor of
three and none of them substitutes for another.

**Score interval** — `1.96·sqrt(p(1−p)/n)` over the tasks a score was computed on, printed beside every
`pass^4` the readback emits. It exists because a point estimate beside a published bar reads as a
result: at forty tasks the half-width is 15.42pp, so a score must reach **0.75** before its lower
bound clears a 0.575 bar, and 0.70 (lower bound 0.558) does not clear it however confident the sentence
sounds. A zero width is printed as `(no tasks scored)` rather than `±0.00pp`, because an arm that
scored nothing has an unknown score and not a perfect one.

**Effect claim** — The header field `effectClaimPp`, present only when a registration claims a
difference. Its presence commits the header to two things a census arm does not need: at least two
arms, so a delta of its own exists, and a sample whose floor — `detectableDelta(tasks, 1)`, complete
discordance, the bound no run can exceed — is smaller than the claim. Absent, it says nothing, which
is correct for an arm that buys a census or a store's text. The distinction is what stops a dispatch
from publishing a number no design could have supported.

**Fold key** — The string a pack folds on, and the reason a mechanism can be installed, registered on
every arm, and never fire. `foldByShape` groups a pack's items by the *routine* each one states and
replaces a group with its medoid when at least two distinct tasks taught it. Two keys were tried
before one worked: the normalized statement (which two failures of one routine never share) and the
`A:` line of the record's text (which a distilled record does not have — it is a sentence). The key
that works is the **tool sequence of the correction that wrote the item**, joined through the item's
evidence, and it is the same function the merge census prices with. What the missing key cost: three
rounds in which `folded: 0` was read as "the store has no recurrence" instead of "the key had no
input", and a 7.50pp null contrast that was a valid noise reading only because the treatment had
failed to apply.

**Claim ruler** — Which of the three rulers a score is graded by, stated in the registration as
`claimRuler: point | interval`. `point` compares a score to `published + bar`; `interval` requires the
score minus its own 95% half-width to clear the published number, which is what "the lower bound must
clear 0.575" means and what a registration in this record actually asked for. The two are the same test
only at infinite `n`, and the difference is not academic: at forty tasks a score of **0.63** passes the
point ruler and fails the interval one, so a gate that applies the point to a registration that wrote
the interval can publish a claim its own file refuses. Absent means `point`, which is what every
artefact before the header existed was graded by, so no past verdict changes when it is added.

**Suppressed group** — A group of pack items that met the fold's floor (two members, two distinct
tasks) and that the arm's *unit* did not fold. `foldByShape` folds only in `collapse` mode, so on the
`per-failure` arm the count of folded groups is zero by construction — and a census that printed only
that zero was read, by a registration that asked for it, as a fact about the store. The three counts now
partition one population: `groups` folded, `suppressed` met the floor and were withheld by the unit,
`refused` fell short of the floor. A fourth, `unnamed`, counts the items that never entered a group at
all. **A number whose value is a function of the harness is not a measurement of the world**, and the
distinction costs a dollar to discover and nothing to print.

**Pack ledger** — The ids each request was served, in the order the requests arrived, carried on the
artefact as `tau2.pack.ledger`. Its purpose is attribution: two dispatches of one lane measured
**0.600** and **0.750**, and neither artefact could say which packs differed, because the census kept
counts and dropped the ids. `ledgerDiff` compares two ledgers by position — the same key `queries` uses,
since nothing upstream names the episode — and reports positions repacked, records that entered and
records that left. A fold, a merge, a recall floor and a budget all change *which* knowledge a request
sees; without the ledger that change is a score difference with no evidence behind it.

**Trial rate** — Episodes passed divided by episodes run, against `pass^4`, which is the fraction of
*tasks* whose four trials all passed. The two denominators differ by the number of trials, so the same
run reports **0.8812 ±5.01pp** over 160 episodes and **0.7500 ±15.18pp** over 40 tasks. `pass^4`
estimates `p⁴`, a nonlinear function: two runs at the same rate, one whose misses landed twice in one
task and one whose misses landed once in each of two, differ by **15pp** in the headline and **0.6pp**
in the rate. Report both. The rate is what an arm can be graded on at forty tasks; `pass^4` is the
interface to a published table and must be quoted with its `n`. A headline above `rate⁴` is a finding —
the misses clustered — rather than a result.

**Served concentration** — How the renders of a run's packs are spread over the records that took them:
`topOne`, `topFive`, `once`, and `effective` (`exp(entropy)`, the number of records actually doing the work),
carried on `tau2.served.concentration` and printed by every run. The mean it sits beside is a *size* — four
items a request — and a size cannot see a monopoly. R120's store served 4.01 items a request, and its own
census shows **one of 63 served records took 88 of 162 requests (54%)**, the five most-served took 31% of 650
renders, eight were rendered once and ten were never rendered at all. The record that dominated was a negative
instruction about a rare situation. **When a census reports a mean over renders, ask what the distribution
over records looks like before believing anything about the store.**

**Pair population** — The number of unordered pairs of items a consolidation pass could test, `C(n,2)`, and
the four filters that remove them before any refusal is counted: `skippedKind`, `skippedScope`,
`skippedKey`, `skippedOverlap`. R121 reported `groups 0, merged 0` with every refusal counter at zero, which
is consistent with "nothing to merge" and with "the key removed everything". It was the second: the linkage
key includes the distiller's free-text `intent`, 64 items fell into **60** buckets, and **4 of 2,016** pairs
were ever tested. A census that counts refusals but not the population they were drawn from cannot tell
those two apart.

**Hidden candidate** — A pair the linkage key removed *after* every test that decides whether two items state
one claim had admitted it. It is `skippedKey`, and it is the only number that separates the two ways a store
can report zero groups: *the store holds distinct claims* (no admissible pair exists) from *the key is
deleting the answer* (admissible pairs exist and were never compared). On the store R137 wrote, 64 statements
held **43** distinct claims, the pass merged **one**, and **34 of the 35** joins were filed under different
keys — so `sup2 2 of 66` was arithmetic of a filter, not a property of the corpus. `linkage: "all"` stops the
key removing pairs and leaves every claim test in force.

**Support floor** — The number of distinct tasks that must stand behind an item before the recall path may
serve it. It is a *serve-time* rule rather than a write-side one: the recurrence pass labels an item with the
tasks that taught it, and the floor decides whether that label is enough to hand the item to a model.
`retireBelowSupport` implements it as a status (`statusReason: "support-floor"`), so a retired item is kept,
counted under `store.reasons`, and reversible — and it is applied after the pass and before the gate that
reads the store, because a floor applied later would be measured as a store that carried something and served
nothing. **Support is a safety statistic, not a quality one:** an item two tasks agreed on can be wrong, and
an item one task taught can be the only useful rule in the store, so a floor is graded on the harm share and
on the per-item `broke` column rather than on the mean.

**Two denominators** — `pass^4` is the fraction of *tasks* whose k trials all passed; `episode_rate` is the
fraction of *episodes* that passed. The first is `p^k` averaged over tasks and is a nonlinear function of the
second, so at forty tasks it is roughly three times as coarse. Every `poc-l4` line now carries `episode_rate`,
`episode_half_width_pp`, `rate_to_the_k` and `episode_trials` beside the headline, because a headline without
its rate is the number a reader will rank and a coin is what it behaves like: two runs of one lane measured
**0.600** and **0.750** off **140** and **141** episodes of 160.

**Effect of memory, measured** — The record's own contrasts, which do not agree and are not resolved:
BIRD-dev `full − none` **−0.46pp** [−1.89, +0.91] (52 gained, 45 lost) and **−1.7pp per rule injected**;
τ²-retail R93 **−2.50pp** (memory 0.700 against a memory-free 0.725, separate dispatches, 1.1 items a
request); τ²-retail R121 **+5.00pp** of episode rate and **+15.00pp** of headline (141/160 against 133/160,
within one dispatch, 4.06 items a request, 9 tasks improved and 4 harmed, p = 0.2668). **Nothing here supports
a claim that memory helps or hurts; what it supports is that the contrast is not resolvable at forty tasks,
and that the store's size moves the sign.**

**Rivaled population** — The requests whose store returned at least two candidates, and therefore the only
ones a margin gate can withhold. It is not derivable from the served count: a pack served from one
candidate and a pack served from eight are the same `served` and different populations, and only the second
is what a rung acts on. On a 160-episode arm, `rivaled` below about 40 would mean most packs carried a
single line and the gate would be deciding on a minority of the traffic.

**Margin ladder** — For each rung of `0.01 0.02 0.05 0.10 0.15 0.20 0.30`, how many of the rivaled requests
that rung would withhold, counted exactly rather than fitted. `buildPack` withholds on `margin < rung`, so
the count is strict and a margin equal to the rung serves. The ladder's *shape* is the reading: a relevance
floor jumps from serving 162 to serving 75 between two adjacent rungs on the same pairs, which is an off
switch rather than a threshold; a gate whose ladder degrades smoothly is one whose rung can be chosen. It is
recorded by an arm that gates on nothing (`speakMargin: 0`, `speakCensus: true`), which is why the rung can
be priced before it is bought.

**Episode boundary** — The request index at which an episode opened, recorded by the agent as
`memory.episodeStarts`. It exists because a recall fires once per episode and the counts are therefore nearly
equal (164 requests over 160 episodes), which makes a positional join between `pack.ledger` and `per_trial`
correct for most rows and silently wrong after the first episode that recalled twice. The agent records the
boundary because it is never told which task or trial it is in: the episode is the only unit visible on that
side of the socket.

**Item transfer** — Per rule: the trials it was served into, how many of those only the memory arm passed
(`kept`), how many only the control passed (`broke`), and the difference. A negative `net` means the rule was
present whenever the memory failed, which is a screening reading and not a cause — the cause needs the
ablation that withholds the rule. A rule whose `episodes` is a large share of the arm describes the store
rather than the rule, and withholding it is a store change disguised as a probe.

**Harm share** — The share of *changed* trials that changed for the worse: `broke / (kept + broke)` over the
trials where the two arms disagreed. It is the one memory quantity comparable across backbones and sample
sizes, because it conditions on the trials where something moved and is a property of the treatment's
direction rather than its size. The published figure for memory-augmented agents is 52%; this lane measured
57.1% on one dispatch (12 of 21) and 32.3% on another (10 of 31), which are the same measurement as each other
and as the literature's.

**Turn census** — The per-episode counts a phase can read from the trajectories it already recorded: assistant
turns, tool results that came back in error, calls that repeat an earlier call with identical arguments, and
the user turns that follow either. It exists because the task-level test cannot resolve this lane's effects:
forty held-out tasks give 7.76pp of standard error and a 26.21pp minimum detectable difference, while one
phase writes about 1,800 turns. It costs no model calls.

**Flagged result** — A tool result that carried the `error` field. The census reports `toolErrors: null` rather
than `0` when no result carried it, because a release that stopped serialising the flag is a different fact
from a run in which no tool failed. `toolResultsWithFlag` is the denominator of the sentence.

**Poisson interval** — The interval a count of rare events carries, as distinct from the interval a proportion
carries. Zero observed events are consistent with up to 3.69 expected (`−ln 0.025`), so an arm reporting no
tool errors has bounded a rate rather than established safety. Two arms' counts are **separated** when their
Poisson intervals do not overlap, which is the test the turn census is registered against.

**Serve split** — One arm's own trials, split by whether the gate let a pack through: the served bucket's pass
rate and the withheld bucket's. It is the only *within-arm* comparison this record has, so the store and the
model are held fixed and a difference cannot be attributed to anything but the gate. An episode whose pack was
refused is not control data — it is a trial the memory was absent from, by decision.

**Rung** — A value of `speakMargin`: the margin below which a pack is withheld. A rung is not a constant of the
lane, it is a property of a store — which is why R123a measured the store's margin distribution before R123
named one, and why a rung chosen on one store and dispatched against another is a substitution rather than a
treatment. The rung is chosen by a rule fixed before the data: the smallest rung withholding at least 15% of
the contested requests, provided that share is at most 40%.

**Episode boundary** — The request index at which one episode's requests begin. It is a *partition*, not a
count: consecutive entries bracket the requests that belong to one trial, and the last entry brackets the
remainder. A list that grows by one per request is a position, and a join on it places every request in an
episode of its own — which is what R123 recorded (162 entries over 160 episodes) before the writer was repaired.
The identity `len(episodeStarts) + recallRepeats == recalls` is how a reader checks it.

**Projection** — The step that turns what the driver observed into the block an artefact carries. Every field
of the driver's record needs a decision (`carried` or `reduced`), and the table is typed so a *plain* field
cannot be forgotten. A field added through a spread is exempt from that check, which is how two blocks reached
the record and never reached the artefact. A record that carries a key the table has no decision for reports it
as `unprojected`, the run says so on stderr, and the pair refuses the arm.

**Absent reading** — A field or line that says *why* it could not be computed, as distinct from a field that is
missing and a reading of zero. `serveSplitAbsent` names one of `no-ledger`, `no-boundary` or
`boundary-disagrees` with the numbers that disagreed. A run whose registered mechanism check could not be
computed is a finding, and a silent caller is how R123's check disappeared between a green gate and an artefact
with no field.

**Rehearsal** — Replaying the tasks a store was *built from* with the store on. The learn half runs every
training task with no memory and distils one claim from each failure, so the store already knows which cases it
was written for; a rehearsal asks whether each of those cases now passes. It is the only reading in this lane
that separates the two explanations for a held-out harm share: a store that repairs most of its own cases is
**right but misapplied** (a conditioning problem), and one that repairs few is **inert or wrong** (a distillation
problem). `repairRate` divides by the population that failed without memory, and `harmShare` by the outcomes the
store changed; the two are never quoted beside a held-out score, because these are not held-out tasks.

The block also carries the replay's own `tasks`, `requests` and `served`, because the four cells cannot see the
third explanation for "repaired nothing": an empty pack. A replay that served 0 of 74 requests and one that
served 74 and changed nothing produce the same four cells, and only `served` separates a retrieval finding from
a distillation one. Inside the block, `reading` is the field that may be absent — the phase ran and nothing
paired — which is a different sentence from the block itself being absent, meaning the registration never
bought the phase.

**Control replay** — The same tasks, the same one trial, the same reduction, and **no store**: the agent the
learn half ran, with no facade. It is the denominator a rehearsal does not otherwise have, because a rehearsal's
four cells are counted against the draw that *selected* the cases — the learn half failed a task and the store was
written from that failure — and a task that fails two thirds of the time lands in `inert` whether or not the
store did anything. Against the control, `repaired` and `broke` are discordant pairs between two phases that
differ only in the store, so their difference (`net`) is the store's own-case effect with the draw held fixed.
The control carries no `requests` and no `served`: it has no facade, and `0 of 0 served` would read as a store
that found nothing.

**Dispatch pool** — One arm's readings from several dispatches, pooled into an estimate with an interval. Every
number in this lane is a draw: R131 read `pass^4` 0.625 on the arm that read 0.775 in R123a and 0.750 in R124, and
quoting the largest of the three as a score is what made the competitive board wrong. The pool splits the spread
into **between-dispatch** variance (`tau2`, DerSimonian–Laird, truncated at zero) and **within** variance, and
`iSquared` is the share that is between: above ~50% the pooled value is a summary of disagreeing runs rather than
an estimate of one quantity. The quantile follows the variance the estimate is made of — `t(dispatches−1)` when
the dispatches disagree, the normal quantile when they do not. Two differences from the domain pool: a dispatch
pool *requires* the same tasks to appear again, and two dispatches at different `k` are refused rather than
averaged.

**Pack limit** — `packLimit`: how many items a pack may serve, as distinct from `packBudget`, which is how many
characters it may carry. A character budget leaves the count to how long the distiller happened to write its
records — measured at 3.975 items and 2,239 of a 2,400-character budget on every request, with 161 further items
dropped for size over 40 — so a treatment of "one procedure instead of four" has to state a count. Absent means
the host's room, which is what every arm before R134 ran with; zero is refused rather than read as unlimited.

**Pack saturation** — A pack that is at or near its character budget on every request, with items left over. It
is a *reachability* finding of a different kind from an empty pack: `served` is 100% and the item the request
needed may still have been dropped, because assembly stops when the budget runs out and what did not fit is not
ordered by need. The census prints it as `meanChars` against `budget` beside `droppedForSize`.

**Per-episode bill** — The cost of one episode, which is the only unit two phases of an arm have in common. A
store-on replay and a store-off control on the same 74 tasks differ by **2.43×** per episode ($0.00655 against
$0.00270) and the mechanism shows in the cache: 2.5M uncached prompt tokens against 0.59M, a hit rate of 0.7069
against 0.9020. A multi-item pack is different text on every call, so the provider's prefix cache is replaced
rather than reused, and the bill is the count's, not the items' length.

**Prompt split** — `system_tokens_per_call` and `conversation_tokens_per_call`: the two halves of the
messages a call carries. The system half holds the pack and any adapter preamble, so a premium there is
the memory's own text; the conversation half is what the agent grew, so a premium there is behaviour. The
split exists because every artefact before R135 reported one `prefix_tokens` that was both, under one
name, and a 2.25× per-episode premium was then attributed to the wrong half.

**Residual** — `residual_tokens_per_call`: prompt tokens a call beyond the messages and the tool schemas,
i.e. the **chat template's framing**. Measured at 84.2 tokens a call against a reference arm's 83.7, so it
is not where a premium lives. The field was first defined as `uncached` minus the two newest messages, which
absorbed the whole premium by construction (1,409.7 against 179.5 on R135's arms, 99.7% of it) — a residual
of a residual attributes nothing, and artefacts before R136 carry the old meaning.

**Prefix undercounted** — The state of a cache census whose credited tokens exceed the tokens it counted
as seen (`prefix_coverage > 1.02`). It is not a cache that held extra: `seen` stops two messages short of
the end by construction, so the ratio above 1 measures the denominator. Such an arm reports
`repair: unmeasured`, because nothing downstream can be attributed from it — and R134's arms, at 1.4752 and
2.2639, were read as "prefix honoured" before the state existed.

**Per-request margin** — `pack.margins.perRequest`: the ranking margin of every request, in arrival order,
`null` where the pack carried no decision. Aligned by position with `pack.ledger` and `per_task`, so a
rung's withheld set can be joined to the outcomes of exactly those requests. The `ladder` counts requests
under each rung and cannot say *which* ones, which is why a conditioning arm could not be designed from it.

**Boundary task** — `memory.boundaryTasks`: the task each episode boundary opened for, as a task id, with
`null` where the runner could not resolve one. The agent records the query text at the boundary — it is
never told which task it is in — and the runner matches that against the first user message of every
simulation it ran, so the id is derived from identity rather than from order. R135 opened 41 boundaries for
40 scored episodes and every positional join in this lane refused; the refusal was correct and the repair
was the name. The two lists are positional against each other (`boundaryTexts` and `episodeStarts`), which
is why an unresolved entry is kept in place rather than filtered out.

**Carriage** — `carriage_chars_per_packed_call`: what the system column carries beyond the message the
agent injected, per call that carried a pack. Until R136 it had no name: the census counted every system
message together, so a 559-token growth against a 725-character pack was reported as one number and read as
if it were the memory's text. Measured against `system_chars_per_packed_call` rather than against the mean
over all calls, because the callback sees the user simulator's calls and those carry neither the pack nor
the agent's policy. A reading exists only when the injection, the column and the call count all travelled:
half a pair is not a carriage.

> The subtraction names a remainder, not its contents. R136 called the remainder "the adapter's preamble"
> and the arm it dispatched reported **10,400 characters a call against a 705-character message** — the block
> re-sent five times, not a preamble. Read **Copy** before reading a carriage.

**Copy** — One instance of the recalled block in a prompt, when the block was injected more than once.
`pack_copies_per_packed_call` is `system_messages − 1` per packed call, because the policy is one system
message and the block is the only thing the agent puts beside it; `packed_calls_with_copies` counts the calls
that carried two or more, which a mean cannot fake. `memory.packCopiesDropped` is the agent's own count of
copies it removed from the state it was handed, and on a sound phase it reads `calls − boundaries`. The
defect they were built for: an agent that appends its block to the state the benchmark threads back puts one
more copy in the prompt every turn, so a ten-turn episode carries ten — the cost grows with the square of the
episode, the model is told ten times which data to act on, and the cached prefix ends at the insertion point
because the block sits at the front of the prompt. Every memory arm from R92 to R136 carried it.

**Packed call** — A model call whose messages carry **two or more system messages**, i.e. one that the pack
rode on. Structural rather than nominal: it is visible from the roles alone, so a release that renames the
pack's element cannot move the split. `system_chars_per_unpacked_call` is the same column on the calls the
pack did not ride, which is the mixture R135's mean hid — the user simulator's prompt is neither the
agent's policy nor the pack, and its weight in the mean moves with how many turns each side took.

**Render** — One served record on one turn, as `ServeRender`: which record, which trial, and whether the
trial got better. Not a trial and not a task: one trial can carry several renders and one record renders on
many trials, so a per-render average weights a record served nine times the same as one served once. R141
rendered 40 times over 14 records.

**Opportunity** — A render on a trial the **control failed**. It is the only kind of render on which a repair
is possible; on a trial the control passed, the same record can only break it. The census therefore reports
`opportunity`, `repairs`, `breaks` and `inert` separately, because the share of renders that are opportunities
is a property of the **corpus** — how often a failure coincides with a retrieval hit — and only the ratio
inside that share is a property of the **store**. On R141: 7 of 40 renders were opportunities (17.5%), 5 of
those repaired (71.4%), 1 of the other 33 broke (3.03%), and 34 renders (85%) changed nothing.

**Inert render** — A render where the arm and the control agree, one way or the other. It is the residual of
the yield census rather than an omission, because an inert render is tokens paid with no mechanism attached
and on R141 that was 85% of the traffic. A `repairs / renders` rate divides by them, which is why it read
12.5% while the store was repairing 71.4% of what it was given.

**Opportunities for evidence** — `ceil(log α / log(1 − p))`, where `p` is the store's own repair rate: how many
opportunities a record needs before observing **zero** repairs is unlikely at level α. At R141's `p = 5/7` it
is 3, and the most-served record was rendered nine times with one opportunity, so "this record never repaired
anything" was not a finding. The number is a statement about how much data a verdict would need, never a
verdict.

**Unmatched requests** — Ledger requests that no episode boundary's span covered, e.g. when a boundary resolved
to no trial because the run abandoned that attempt. Counted by coverage of the spans rather than tested from
the join's input (`ordered.length`), which is how the field read `0` on the very arm that had dropped requests.
An arm that resolves **some** boundaries publishes the table and reports the hole; one that resolves none is
refused, because there is nothing to publish.

**Off-peak window** — The hours the rate card prices at the lower band: everything outside **01:00–04:00 and
06:00–10:00 UTC on weekdays** for `deepseek-flash`. A dispatch that crosses a boundary is billed at both rates,
and the runner's `--require-off-peak` is evaluated **per phase**, so the expensive half is refused after the
cheap half has been paid for. Two commands exist for that: `eval:wait-band` sleeps to the hour a dispatch named
(`not_before: HH:MM`, capped at 240 minutes), and `eval:window-fit` refuses the run if its own estimate — caps ×
trials × arms × 26 s + 10 min — would not finish before the window closes.

**`start_at`** — The instant the wait step woke, published as an ISO moment beside `wait_min`. It exists because
the window guard needs a **moment** and used to re-parse `not_before` on its own clock minutes after the wait
ended, where a passed hour reads as tomorrow's: a dispatch that slept to 04:00 was refused at 04:00:27 with
"1440 minutes away". One parse, one clock: `not_before` is read only by the step that sleeps on it.

**`fits`** — The window guard's answer, published for the arms to read. A step that fails makes the job red; a
step that publishes an output makes a **decision** other steps can obey. Both arms consult
`steps.window.outputs.fits != 'false'`, because relying on the failure alone gated only one of them: GitHub adds
an implicit `success()` to an `if:` that names no status function, so the arm whose condition was a plain input
comparison was skipped and the arm whose condition named `!cancelled()` bought its half of a refused run.

**Task yield** — The same renders `serve yield` counts, grouped by the task they were served into:
`renders`, distinct `items`, `opportunity`, `repairs`, `breaks`, `inert`, `net`. It answers a question the record
census cannot: one break over forty renders is a number without an address, and reach (a store used on a task
family it has nothing to say about) and interference (a store used on the episode it was taught) are fixed by
different mechanisms. Nothing divides by a task — the id is attribution, and a case asserts the record census is
identical with and without it.

**Contested task** — A task where the store both repaired one trial and broke another, whatever its net. It
cross-cuts `harmed` / `helped` / `neutral` on purpose: a task at net zero after one of each is evidence that a
record is *wrong for that task*, while a neutral task that is not contested is a task the store reached and
changed nothing about. Only the first is evidence about applicability.

**Unattributed render** — A render that named no task, which is every artefact written before the field existed.
Counted and printed rather than dropped, because a census that reports a population it did not read is the
defect this lane keeps deleting; `0 task(s) reached` is the wrong sentence for that state, and the line says so
in words.

**Serve anchor** — Whether a scope-matched rule must share a word with the request before it may be served.
`'scope'` (the published default) lets structure alone justify a rule; `'lexical'` requires a lexical anchor. Named
in a registration as `serveAnchor:` and sent as `anchoring=…` on the recall request. It is the guard against the
class the 2026 literature puts at 80% of memory-degradation events: a valid rule applied outside the situation it
was learned in.

**Knobs** — The recall parameters a dispatch fixed, joined into one string (`anchoring=lexical&minCoverage=0`).
Recorded verbatim as `tau2.pack.knobs` and compared as part of a fold's **treatment identity**, because two folds
served through two filters are two experiments. The string is compared and never parsed: an anchor re-derived from
it would be a second reader of a vocabulary that lives in one module.

| Term | In this project | Why the distinction matters |
| --- | --- | --- |
| "Cross-validation" | *cross-fit* | A cross-fit is two folds of one corpus read as one paired sample, not k models averaged: each task is answered once, and the reading is a paired difference |
| "Split" | *fold* | A fold is (what a store learned from, what it answered). The split is the boundary; the fold is one direction of it |
| "Fold identity" | *`foldSplit`* | The two id sets an arm ran, recorded in the pair artefact, because the leak check is the cross-fit's whole claim |
| "Model config" | *treatment identity* (`unit`, `form`, `scope`, `model`, `traceCeiling`) | Two folds of two treatments are two experiments; the pool refuses to average them |
| "Missing data" | *truncated sample* | A capped sample is a prefix of the store, so an id it does not carry is not evidence of a singleton |
| "Improvement rate" | *repair rate* (`repairs / opportunities`) | Dividing by renders measures how often the corpus offers a failure to fix; dividing by opportunities measures the store |
| "Turn" | *render* | A render is one record on one turn, not one trial: the counts differ per record and per arm |
| "Dropped data" | *unmatched requests* | A hole that is counted is published beside the reading; a condition that returns `undefined` costs the whole table |
| "Sleep until" | *`not_before` + `start_at`* | The request is an hour; the run has an instant. Two readers of one hour disagree at the boundary |
| "Guard failed" | *`fits=false`* | A red step is a report; an output is a gate. Only the second is obeyed by a step whose `if:` names a status function |
| "Harm rate" | *net per task* | With one render per task a rate is ±100%: the census prints `-1 over 1 render(s)`, not `-100%` |
| "Task id is a dimension" | *attribution key* | A dimension invites a division; this id may only group, and the invariant case enforces it |
| "Anchor setting" | *serve anchor* | A mode names where a pack comes from; an anchor filters what may appear inside it |
| "Config" | *knobs* | The knob string is an identity, not a description: two different strings are two treatments |

### Sweep, rung, and the first clean one

A **sweep** prices every candidate threshold of a serving knob against outcomes already measured, instead of
spending a dispatch per candidate. A **rung** is one candidate value on that grid. The **first clean rung**
(`firstClean`) is the smallest rung at which no trial the control passed is broken by the memory *and* at least
one repaired trial survives — reported instead of the best net, because a maximum over rungs is a parameter
fitted to the sample it is read from.

A render's **margin** is the gate's own ranking margin for the request that served it, and the value carried on a
render is the **highest** margin among the requests of its trial: a gate acts per request, an outcome is measured
per trial. A trial with no measurable margin is **unpriced** — served at every rung, because a gate with no
measurement cannot have withheld anything — and the sweep reports how many trials that was, so a store whose
packs never competed is visible rather than inferred.

The sweep's number is an **estimate**: a withheld trial is priced at its control outcome, and a model shown a
procedure and then not shown it is not the model that never saw it. Rungs are *priced* at readback and
*measured* by a dispatch.

| Term | In this project | Why the distinction matters |
| --- | --- | --- |
| "Threshold tuning" | *sweep* | A sweep costs nothing and answers "which requests would this withhold"; a dispatch answers "what happens if it does" |
| "Best threshold" | *first clean rung* | A maximum is fitted; the first clean rung is a claim the next run can refute |
| "Score" | *margin* | A margin is the ranking's own gap, not a confidence and not a probability |
| "Zero margin" | *unpriced* | Nothing was contested, so no rung can act: a different fact from a measured zero |
| "Population" | *provenance* (`edited` / `passed`) | A store of repairs and a store of descriptions of successes are different objects, whatever their size |

A **ranking** is the margin read as an ordering of repaired trials against broken ones: AUC is the probability
that a repaired trial carried a higher margin than a broken one, and its **exact p** is the share of labellings
of the same margins, under a shuffled outcome label, that order at least as well. The p is enumerated when the
labellings are few enough to walk and reported as *not walked* with their count when they are not — an
asymptotic approximation on four against six would be a number about a distribution nobody has evidence for.

| Term | In this project | Why the distinction matters |
| --- | --- | --- |
| "AUC" | *AUC with an exact p* | A perfect ordering on two against two is 1/6 by chance: the area alone is not evidence |
| "Significance" | *permutation p* | The null here is which label went with which margin, not a normal distribution |
| "Correlation" | *ranking* | The rung acts on an order, so the order is what has to carry information |

**Tiling (cross-fit)** — the property two folds must have to be pooled: every task in the corpus was learned from
by exactly one fold and answered by exactly the other. It is printed as a count (`tiles 114 of 114 task(s)`), not
enforced as a refusal, because a pool over a smaller population is still a valid reading — it is just a reading
about a smaller population, and the two counts beside the sentence say which tasks fell outside.

**Sign disagreement** — the case where the two folds of a cross-fit point in opposite directions. The pooled delta
is then an average of two findings rather than one, so the flag (`folds disagree in sign`) matters more than the
point estimate. On this project's τ² folds it fired: +2.50pp on the half whose store kept 11 servable items,
−10.81pp on the half that kept 3.

**Renders per servable item** — how many times an average servable record was served into a request. The quantity
that explained both cross-fit folds: 3.6 renders per item with an 8.33% harm share against 25.0 with 23.81%, on
one treatment. It is a property of the *recall path's density*, not of the store's size: a store that keeps fewer
items applies each of them everywhere, so the harm follows the renders rather than the count.

**Travel budget** — a cap on how many times one knowledge item may be put in front of an episode during a phase.
It is a *serving* policy, not a write-time filter and not a quality gate: it never asks whether a record is right,
only how often it has already spoken. The reading it answers is **renders per servable item**, which is the
quantity that separated this project's two cross-fit folds.

| Term | In this project | Why the distinction matters |
| --- | --- | --- |
| "Budget" | *travel budget* | The pack budget (`packBudget`, in characters) bounds one pack; this bounds one item across a phase |
| "Fair share" | *`ceil(requests / servable)`* | A share of the phase, computed from the store the run built — not a constant in a header |
| "Rotation" | *allocation at constant dose* | Same number of served requests, different distribution of them |
| "Excluded" | *withheld for this request only* | The item is still active and still ranked; it simply may not fill this pack |

**Exclusion set** — the ids one recall request may not be served, carried as `RecallQuery.exclude` and honoured by
the store *before* ranking, so the pack serves the next candidate instead of one item fewer. The distinction is the
whole mechanism: a filter over the finished pack changes the dose, an exclusion inside the search changes the
allocation, and only the second is the experiment.

**Starved request** — a request issued while every servable item had already taken its share, so the only pack the
store could return is empty. It is kept apart from a store with nothing to say, because the two have different
fixes: one is a cap set too tight against the store, the other is a store that does not cover the question. The
artefact counts them (`serveRotation.starved`) rather than leaving a silent phase to be explained later.

**Inert arm** — a dispatch that declared a treatment the data never let it apply: a cap the ranking never reached
(`maxRenders < cap`), a floor that retired nothing, a rung that withheld nothing. This record's rule is that an arm
whose own reading cannot say whether it acted has produced no finding, and the reading is designed to say so in one
number rather than in a paragraph of caveats.

**Treatment key** — the string that decides which folds may be averaged: `unit`, `form`, `scope`, `model`,
`traceClaims`, `knobs`, `rotation`, in that order, joined by `/`. A field the artefact does not carry is left out,
because the key is *what the file declares* rather than what ran — inferring a value from the registration would
make the key depend on a file the artefacts do not reference. Two folds with different keys are two experiments,
and averaging them is the mistake the published −4.64 pp made.

**Declared `none`** — the literal a fold writes when it ran with no serving policy, distinct from the silence of a
fold written before the field existed. Silence pools with nothing; `none` pools with `none`. The distinction is only
usable if the producer writes it — a reader that filled the blank in would make the two states identical again,
which is why the field is total at the writer (`treatmentOf`) and unchanged at the reader (`treatmentKeyOf`).

**Reuse** — the share of a nearby case's answer that applies to the case at hand, measured as the Jaccard overlap of
the two gold queries' column sets, divided by the union so a fragment is not counted as a whole answer. It is a
property of the **corpus**, not of the store: a lesson can only transfer where the two answers already share a
column, so reuse is a ceiling on every content axis at once. `pnpm eval:reuse` reports it per band, for two corpora,
with a cluster bootstrap.

**Contradicted** — a verdict about a reading rather than about a corpus. `null` says the top band failed to clear
zero and can still be blamed on the sample; **`contradicted`** says the top band's sign flipped between two corpora,
which no increase in sample size repairs. The distinction matters because a null invites buying more questions and a
flip forbids it.

**Contract pre-flight** — The gate an environment lane passes before a model is called: a reset states a task
and publishes admissible commands, an admissible command changes the observation, an inadmissible one is refused
in the environment's own words, and a walk of many steps keeps the episode alive. It is a statement about the
driver, not about a score, and the run prints its own model-call count beside the verdict so a green build cannot
be read as a result about memory. ALFWorld's pre-flight (R161) exists because its `walkthrough` field is written
in first-release symbolic coordinates: the text environment answers `Nothing happens.` to every step, so the
obvious gate — replay the gold plan — is unavailable for a reason that retrying does not fix.

**In-force pin** — A version constraint that is resolved in the same `pip install` command as the package it
constrains. A pin installed afterwards has never been in force for the build that ran, and it leaves a file that
looks correct beside a traceback that contradicts it: `textworld 1.6.1` reads `ParserConfig` from `tatsu.infos`,
the resolver prefers 5.15.1, and the pin to 5.8.3 was a separate command that executed after the import that
failed.

**Floor pass** — A sweep of a whole split by a walker that chooses uniformly among the commands the environment
itself publishes, with no model called. Its score is a property of the corpus rather than of any method, which
is what makes it worth reporting: it bounds how much of the task family is reachable by accident, and the
transcript lengths it records are the only measured input a per-episode price has.

**Soft cap** — A memory size that is declared but not enforced. ExpeL sets `max_num_rules: 20` and truncates
nowhere: the arithmetic charges three for a removal once the list passes `cap + 5`, and a prompt suffix tells the
model the list is full and asks it to evict. Bank size therefore drifts with how literally the model follows that
request, which is why `mergeOperations` reports `peak` beside `culled` rather than only the final size.

**One-directional substring identity** — Testing two rule texts for sameness by asking whether the *existing*
one is contained in the *incoming* one. A rule that grows (`check the lamp.` → `Always check the lamp.`) is
recognised as the same rule; a rule that shrinks is not. This is ExpeL's reading, kept in `rule-bank.ts` as the
default so that the port is a control rather than an improvement on the thing it is controlling for.


**Pack shape** — What a knowledge block looks like once `renderPack()` has arranged it: how many sections, in what
order, with which instance values replaced by placeholders. A shape is a delivery decision, not a storage one. A
two-section block (a plan above, a procedure below), a block ordered by a state graph, and a block whose rows are
collapsed by action shape are all shapes over the same items, and none of them requires a new structure in the store.
The distinction matters because the alternative — putting the shape in `memory/` — makes this library a second
memory substrate, owing the decay schedule and bitemporal facts that `@agentix-e/cortex` already publishes.

**Substrate query** — A question asked of a memory store *independently of any task*: "what did this user say about
their move, three months ago". It is the benchmark family `cortex` reports on (LongMemEval, LoCoMo), and it is not
what `microglia` measures — a pack can make a task succeed more often, and no change to a pack can move a
long-conversation F1. The test for where a mechanism belongs is **the score its authors report**: a task success
rate under a fixed model and prompt skeleton belongs here, a substrate query score does not. Two systems called
Synapse sit on opposite sides of that line — the ICLR 2024 one reports MiniWoB++ and Mind2Web task scores, the ACL
2026 one reports LoCoMo F1 — which is why the test is the score rather than the name.

## Selection terms

The words below are new because the failure they describe was new: an arm whose filter admitted nothing, scored a
control's rate, and reported a treatment's counters.

**Carried** — What an arm actually put in front of the model, per game, read from the artefact's own `pack_entries`.
The distribution is the first thing a reading prints, because it is the admission test for everything after it:
`{1: 134}` means every game carried one entry, `{0: 134}` means the arm is the control with a longer prompt, and a
spread means the filter fires where it should. **The pack is the treatment**, so an empty pack is not a weak
treatment; it is the absence of one.

**Empty pack** — A pack arm that carried zero entries in every game it drove. Refused by the join rather than
reported: its score is the control's score, and its label does not describe the prompt. The arm that produced this
term scored 81/134 against a control of 90 with 88% engagement and six by-kind rows, so every counter the lane had
was healthy except the one nobody aggregated.

**Engagement** — The share of games whose action digest differs between two arms. It measures that the prompt
changed, not that the memory was read: an empty prompt diverges too. It is a necessary counter and never a
sufficient one, which is why the register's voiding conditions now include a manipulation check before engagement.

**Kind gate** (`--gate-kind`) — Selection by the **task the game names**, read from the gamefile's directory before
the first call. It replaces an overlap floor that cannot fire on this corpus: a room description carries furniture
nouns and a rule carries operations, so the largest lexical overlap available is one word. An entry tagged
`"kinds": ["put", "puttwo"]` is carried for those tasks and no others; an untagged entry is carried everywhere, which
is what keeps every earlier arm comparable.

**Overlap floor** (`--gate-share`) — The read-time repair `arXiv:2610.07311` names, ported as a floor on the share of
the observation's own content words a rule must account for. Correct as a description of *when* partial evidence
distorts inference, and inapplicable on a corpus whose observations do not name the failing step: at 0.2 it admitted
nothing in 134 of 134 games. The term is kept because the mechanism is real and the corpus is the reason it did not
fire — the next corpus may be the one it was written for.

**Manipulation check** — A condition on what the experiment *did* rather than on what it produced: was the treatment
in the prompt, was the block the length it was registered at, did the bank hold the rules it claims. The lane had
three voiding conditions and all three were outcome-shaped (engagement, harm share, control level); the manipulation
check is the one that caught the arm in 208.2, and it costs one counter.

**Inert knob** — A flag that a given arm cannot act on, which the arm records as null rather than refusing. The
control carries no bank, so `--gate-kind` selects nothing from nothing; refusing it made a flag whose legality
depends on the arm into an error on the arm the workflow's matrix sends it to, and four control shards died on their
first line. The rule is one sentence: **a knob that selects from an empty set has not been moved** — so the header
says `gate_kind: null`, the label stays `none`, and the control keeps the name every reading is compared against.

**Noise floor (this lane)** — The run-to-run movement of an arm against itself, measured rather than inferred: the
same 24 prompts, byte-identical across two dispatches (`prefix_chars` and pack equal in all 24 `put` games), scored
10/24 and 9/24. **One game in twenty-four, 4.2 pp.** It is the smallest difference this lane can see, it is the number
every delta has to clear, and it is why a three-win difference is reported as a tie while a 24-discordant-game
difference is reported as an effect.

**Redundant sentence** — A bank entry that restates something the observation already carries: the microwave is in
the room, the sinkbasin is the cleaning station, a container is closed. Measured, not assumed: five hand-written
sentences of this kind cost 8.96 pp against the one repair they were added to, and the arm that carried one of them
per game scored below a prompt that carried nothing. The complement is the **repair sentence**, which names an
alternative phrasing the world never names — the only kind of entry this lane has ever measured a gain from.

**Sentence tax** — The price a pack pays for its length, separable from what it says: −3.4 to −3.7 pp per sentence on
the padded-block ladder, −1.79 pp per sentence for five task-relevant additions at n = 6. It is second-order against
content: a redundant sentence is worth less than nothing, and no correct sentence is worth less than its length.

**Verbatim trace** — A memory entry that is a trajectory fragment with nothing edited: the failed action, the thought
after it, the action that worked, the observation that confirmed it. R176 carried one at **505 rendered characters**
against the **489-character** sentence distilled from it, which is what makes form and content separable here.
Measured: the same value as the sentence (+2.99 pp, p = 0.445 at a 16-character distance) and the opposite failure —
best arm on four of six kinds, **1/24 on the one kind it came from**, with the fewest invalid actions of any arm in
the lane. It transfers the shape of a solution and carries its nouns with it.

**Referent (of a memory entry)** — The thing an entry is *about*: a step, a room, an object, a task type. R175 and
R176 together make this the variable that decides whether an entry pays. A sentence about a failing step transfers
into five kinds it was not written for because the step recurs; a sentence about a kind's objects does not; a trace
about one room's objects actively costs the games in that room. **Selection signals operate on referents, not on
texts**, which is why a task-kind gate and an observation-overlap floor both failed here.

**Resolution floor (this lane)** — What this split can see: **12–13 pp** on 134 paired games, from the register's own
minimum-detectable-effect arithmetic, and **4.2 pp** on identical prompts from the noise measurement (the audit record 34.247).
Every hypothesis this lane still holds is 3–6 pp, so the next purchase is games rather than arms — a second corpus
section (140 games) moves the floor to ≈ 9 pp and a 274-game join is the first design that can resolve what is left.

**Corpus section** — One of the three sets of ALFWorld rooms the environment publishes: `eval_out_of_distribution`
(134 games, `valid_unseen`), `eval_in_distribution` (140, `valid_seen`) and `train` (3,553). The lane's published
numbers all come from the first. A section is not an implementation detail: it is the unit of a leak (a bank
distilled from one and scored on it), of a denominator (each publishes its own size) and of a comparison (an
effect present in held-out rooms and absent in seen ones is a property of the split, not of memory).

**Declared mixture** — A join that spans two corpus sections and says so with `--expect-splits`. Refused while
undeclared, because a pooled rate over two populations is an average wearing one population's name; once declared
it is *graded* — every episode carries its section and the reading prints each section's delta beside the pooled
one. The distinction is between pooling silently and pooling with its parts shown, and it exists because a second
section is the only place this lane can buy resolution.

**Distilled-on ≠ scored-on** — The rule that a bank may not be evaluated on the section it was distilled from. It
is enforced by data rather than by intent: `distill.py` writes `source.train_split`, read from the artefacts
themselves, and `alf_dispatch.py` refuses a `--split` equal to it. A *hand-written* bank — one sentence, one
verbatim trajectory — is a function of no section and is therefore allowed anywhere; a distilled bank with no
recorded provenance is refused rather than trusted, because "cannot prove" is not "did not".

**Provenance clause (of a memory entry)** — A suffix that names where the entry's evidence comes from: R178 used
`[source: one won pick_and_place_simple game, run 44841962248]`. It is not the same object as the entry's own
provenance in the artefact (`bank.source`), which records who wrote the bank and after which reading. The clause is
*text the model reads*; the field is *text the lane reads*, and R178's finding is that the first costs 3.65 pp while
paying nothing, which is why the two are now kept in different places in the file.

**Length control (of a clause experiment)** — An arm that adds the same number of characters as the treatment and
no evidence: `[note: a reference for this task, not an instruction for it.]`, 62 characters, no digit in it. It is
not a padding block: padding adds *entries* and pays the per-entry price (R174.2), while a clause lives inside one
entry. R178 measured the difference — +62 characters inside an entry cost −0.36 pp [−4.74, +4.01] and a padded
sentence cost 3.4–3.7 pp — so the cost of a pack is per entry, not per character, and a length control must be a
clause.

**Ghost citation** — A citation of a run that does not exist (`run 44800000000`), used as R179's arm. It is not a
typo and the file says so in `source.false_by_construction`: a real run that never carried the entry is the same
arm at the model's level, because a frozen model reading a prefix cannot check either. The arm is what separates
"citations are read and evaluated" (a false one costs) from "citations are inert text" (it does not).

**Matched-arm resolution** — Buying a smaller mde with a second *treatment* instead of more games. Two treatments
share a model, a harness and a game list, so their discordance is the disagreement between two packs rather than
the swing of a control that has read 80 to 91 wins on the same 134 games. R178 halved the discordant count
(90 → 42) and took the mde from 9.70 pp to 6.63 pp on the same 274 games, for one arm's price (≈ ¥2.4) — the row
that would have bought ≈ 6 pp with a training-section subset was quoted at ¥10–50.

**Refused command (as opposed to an invalid action)** — A command the lane's parser dropped because the reply that
carried it opened with `> think:`. The parser is the competitor's and anchors at the first line, so the drop is the
rule rather than a defect; what was a defect is that the driver answered the turn with `OK.` and the model believed
the command had executed. Two ways a turn can fail to reach the world, and only one of them was ever counted: an
**invalid action** is emitted and refused by the environment (counted in `invalid_actions`), a **refused command**
never arrives (counted in `refused_actions`, which did not exist until R181).

**No-op acknowledgement** — `Nothing happens.`, the string the environment returns for a command that changed
nothing, used as the driver's answer to a turn whose command was refused. It is the corpus's own wording rather than
a new token, because the prompt's comparability rests on being the competitor's: `OK.` stays the answer to a thought
that was only a thought, which is what the few-shot examples show, and `Nothing happens.` is the answer to a turn
where something was written into the void.

**Parser channel** — Which reader a pass drives, of two. `reference` is the competitor's parser transliterated:
`re.match` anchored at the first line, so a reply that opens with a thought loses any command under it. `any-line`
keeps that rule and executes the command it refuses. A channel is not an arm: it changes the harness under every arm
at once, so it is recorded in every episode (`parser`), named in every label (`always-in@anyline`) and refused as a
pooled span by the join until the join is told it is comparing two readers (`--expect-parsers`). R180 and R182 tried to
reach the same behaviour from the prompt and moved it by **−0.73 pp** with a neutral sentence and **+3.65 pp** with a
format instruction at identical length.

**Recovered command** — The same reply a **refused command** is, on the other side of the parser: a command written
under a thought that the lane executed instead of dropping. Counted in `recovered_actions` beside `refused_actions`
because the two are one event with two possible ends, and the pair is what shows that two channels drove the same model
behaviour — the reference channel dropped 11.64 and 10.53 per `put` game, so the second channel recovering far fewer
would mean it met a different model rather than the same one under a different reader.

**Step cap** (`--max-steps`) — The turn budget the environment hands a pass, default 50, and simultaneously a number
the model reads: the human turn is `"{instruction}You may take maximum of {max_steps} steps.\nHere are two examples:"`.
It is the one lever in this lane that is **not orthogonal to the arm**, because arms win at different speeds — the bank
arm's `put` wins in 13.1 steps and the control's in 21.8 — so the same cap takes 15 games from one arm and 40 from the
other. Both sentences are the treatment: shortening the cap shortens the budget *and* changes the number in the prompt,
and a fourth cell (short cap, long sentence) is the only way to separate them. The join treats it as a second
harness — `max_steps` per slice, one label may not span two caps, and a cross-cap join is refused until `--expect-caps`
names the span — because the cap's price is asymmetric between arms and the delta would be partly arithmetic.

**Pure-budget counterfactual** — The score an arm would read at a shorter step cap **if the model did exactly what it
did at the longer one**, computed from artefacts already paid for as `|{e : e.won and e.steps <= cap}|`. It is a floor
no behaviour can fall below and a ceiling only behaviour can raise, because a shorter cap is a strict subset of the
feasible set — and unlike every other counterfactual in this lane it is **exact rather than sampled**, since it is
recomputed from the same records instead of estimated from a null. `257 → 242` and `197 → 157` are the R183 numbers at
a cap of thirty.

**Budget inflation** — The part of a cross-arm delta at a shortened cap that is arithmetic rather than memory: at a cap
of thirty the same model behaviour reads **+31.02 pp where the fifty-step pass read +21.90 pp**, and **+33.94 where
+29.20**, because the cap costs the slow arm more. It is why a reading at a new cap quotes absolute scores and prints
the counterfactual beside them, and why a cross-arm delta at a new cap is a derived quantity whose null value is the
inflation rather than zero.

**Bank digest** (`bank_digest`) — A 16-hex content hash of the entries an arm actually rendered, recorded in the header
and in every episode. It is content rather than a path, so the same sentence loaded from two files is one bank and two
banks edited to the same rendered length are two. `""` means no pack was rendered (the `none` arm) or the artefact
predates the field (before R185). The join refuses a label that spans two digests — one arm is one pack — and prints the
digest of each side above a delta, because R185's design makes two banks agree on every other field the join reads.

**Tail swap** — The R185 design: hold the first 157 characters of a 354-character entry and replace the last 197, so the
rendered pack stays at 551 characters and the label, reader, cap and entry count are unchanged. It is the cleanest
one-variable experiment this lane can run on a bank, and it is only available because every arm since R180 is
length-matched — which is also why it needs `bank_digest` to be auditable at all.

**Kind scope** — The set of task kinds an entry claims through its `kinds` tag, and the unit in which a memory is paid for.
An untagged entry is carried everywhere by `applicable`; a tagged one only where its kinds list names the game's kind, and
`--gate-kind` turns the filter on. When the tags **partition** the corpus's kinds every game carries exactly one entry, so
the price is fixed and a per-kind substitution is a content test rather than a length test — the shape R186 registers,
after R185 measured +10.2 pp on the kind one entry named and −22.4 pp on a kind it did not.

**Pack digest** (`pack_digest`) — A content hash of the entries one *game* actually read, recorded per episode. Under a
kind gate it changes with the kind, while the run's own `bank_digest` does not: one bank, several packs. The join groups
on the bank and reports the pack, because a rule that grouped on the pack would refuse every gated round.

**Scope error** — The failure a memory bank commits when an entry written about one task kind is read by every kind: the
sentence is true, and it is a treatment on tasks it was not written for. R185 is the measurement (+10.2 pp on `put`,
−22.4 pp on `clean`, net −12 games from one 197-character tail read by six kinds) and R186 is the repair (the same
characters delivered only to `put`: the gain replicates, the five other kinds move one game). It is the sharpest form of
the question this project exists to answer, because the negative effect is not the entry being wrong — it is the entry
being **wider than its subject**.

**Kind-local meter** — A counter whose events come overwhelmingly from one task kind, so that its pooled value is a fact
about that kind and a rumour about the rest. `recovered` is the case: 246 of R183's 269 events are `put`, and 133 of
R186's 168. Since R186 the join prints each kind's own count and divides by that kind's own calls, and prints nothing for
an arm file that predates the field. The general rule is to ask what share of a pooled number comes from one stratum
before quoting it — the question three of this lane's failed readings had in common.

**Instrument class** — The three readings this lane has had to retire, which are one error in three costumes: a
denominator fixed by the outcome. R183 took a mean over **lost** games (nine became three, so the mean rose); R184 read a
counterfactual over a **sampled** policy as a floor; R186 registered a band over a **pool** that is nine-tenths one kind.
Each was arithmetic documented to the digit and each was a true number about a population nobody had named.

**Rumination** — A model turn that carries no command. It is charged to the pass budget exactly like an action and it
moves nothing in the world, so an episode can be lost without the environment being touched more than a handful of
times. R186's ten losses are five games of 24 to 46 thoughts against 4 to 26 environment steps, and five games of 0 or 1
thought against 49 or 50 environment steps; no won game in 264 has twenty. The join prints the mean and the count of
**heavy** games (≥ 20) because the two families are disjoint rather than distributed.

**Turn economy** — How much of the fixed turn budget reaches the world. A pack raises it here: 9.23 thoughts a game in
the control against 4.2 with the scoped bank, because a sentence that names the next action leaves less to deliberate
about. R189 raised it again without touching the pack: thoughts a game **4.96 → 3.01** under the guard, and steps a game
17.28 → 15.87, so the arm is not doing more, it is narrating less.

**Turn guard** — The driver's answer to a reply that carried no command (`--guard-commandless`). Off, it is `OK.`, the
competitor's own no-op, which is truthful and also a per-turn reward for narrating. On, it is `OK. Reply with one command
only.` — one line, no extra call, and conditional on the state the episode is in, so it cannot fire in a game that never
enters a loop. It is a **harness** knob rather than an arm: it travels in the label (`@guard`), the header and every
episode, and a join refuses to pool two guard states until it is told it is comparing them.

**State ledger** — The driver's answer to a turn whose command moved nothing (`--state-ledger`), and the guard's
sibling on the other side of a failed turn: the world said `Nothing happens.`, or the action was not admissible, so the
observation is followed by one line naming the last three commands already tried with repeats collapsed. It is a
**renderer over the episode's own history**, not a memory: nothing is written back, nothing survives the episode, and a
game whose actions all land carries no extra character. Conditional by construction, recorded per episode
(`ledger_fires`, `ledger_chars`), labelled (`@ledger`), and refused in a join that does not name both states. Its two
triggers are **nested in this corpus**: the admissible set is the set of commands that do something, so a refused command
is also a no-op, and over 822 armed games `ledger_fires` equals `invalid_actions` exactly — the renderer is an
admissibility repair in practice (the audit record 34.284). R191 read
**413 fires / 42,845 characters** and won all four games it was registered for; its failure mode is that a line which
repeats is a constant, and one game received forty of them and still lost at the cap (the audit record 34.279).

**Counted ledger** — The state ledger's second renderer (`--state-ledger-counts`): `take apple 1 (4 times)` instead of a
copy of the copy, plus a gate that silences a line whose three-command window is the one the previous line named
(`ledger_suppressed`). Labelled `@ledger-counts` and a separate treatment in every join. **Measured negative** (R193):
263/274 against the plain list's 267, 479 lines against 413, a 42-line worst game against 40, and **2 silences in 479
chances** — a count changes the line's text without changing the window the gate compares, so the gate sees no repeat
(the audit record 34.281). The family's version is the plain list.

**Admissible hint** — The state ledger's third renderer (`--state-admissible`, R194): on the turn that moved nothing, one
line naming **how many commands the world admits** at that state and one of them, chosen deterministically (shortest
command sharing the refused verb, else the first in the world's order). Labelled `@ledger-admissible`; recorded with the
shared fire counters and three instrument fields (`admissible_mean`, `admissible_max`, `admissible_sample`). It exists
because the audit record 34.284 found that every line the other two renderers ever sent answered a **refused** command — the family
is an admissibility repair, and this names the set that would work rather than the set that did not.

**Release distribution** — The spread of one arm's pool number across repeated draws on the same games, bought in R192 so
that the published figure is an interval rather than a point. Five draws of the ledger arm: 267, 268, 265, 268, 270 of
274 — **1.82 pp** range, s.d. 1.82 games — pooled **97.66% [96.72, 98.34]** over 1,370 games. The unseen section moves by
one game across all five and the seen section by four, so the stable half of a two-section claim is also the saturated
half. Two independent draws of 274 games can resolve **3.74 pp** at 80% power, which is larger than every paired effect
this lane has reported; only a within-dispatch paired join can see a 0.73 pp difference.

**Utility score** — The admission family's offline estimate of what an entry is worth, computed with no rollout:
specificity x abstractness (`arXiv:2608.20274`). Specificity is the share of the text that is command notation (quoted
spans, `<placeholders>`); abstractness is the share of the words that are frame words (`if`, `before`, `every`,
`instead`). Both are rates, so neither can be bought with length, and both are order-free, because R188 measured a
sentence against its word-shuffled placebo and found no difference. **On this corpus the score is not a gate**: its whole
range is 1.62x against a 9.7 pp minimum detectable effect, and the rank correlation over the three comparable banks is
+0.500 with one inversion (R190, the audit record 34.277).

**Reach** — Which task types a treatment actually touches, as distinct from which ones its words mention. Measured two
ways in this record: by tag set (R186 versus R187 hold identical sentences and differ by 3.65 pp across two draws) and by
mechanism (R177's entry names neither `heat` nor `clean` and gains 28.2 and 22.4 pp on them, because what it carries is a
precondition). A lexical test — does the entry name this kind's operation — reproduces the sign on three of six kinds,
which is why reach is printed beside a score and never folded into one.

**Quantity (of a delta)** — What a measured delta is an instance of: *bank against no bank in one dispatch*, *bank against
its own word-permuted placebo*, and so on. Two deltas are only points on one axis if they are the same quantity, and a
rank correlation is computed inside one. R190's first registration mixed them and included a row from a run that drove no
games; `measured-effects.json` now carries `quantity` per row and the scorer refuses a row without it (the audit record 34.276).

**Engagement ledger** — The three counters that make a conditional intervention checkable: `guard_fires` (the line sent),
`guard_checked` (fires a later reply answered), `guard_relapsed` (checked fires answered by another commandless reply).
R189 read **826 / 825 / 0**: the model answered every fire with a command, which is the mechanism clause; the effect is a
separate number, and an arm that fired zero times is the control with a treatment's name. A count of fires is **not** a
rate over the rare event a guard targets — fires happen once per thought, 20% of turns, while the loop is 1.34% of
games — which is the fifth wrong-denominator defect this record has had to retire (the audit record 34.275).

**Skill utility score** — The execution-free diagnostic from *Break It Down, Pass It On* (arXiv 2608.20274): the product
of a skill's **specificity** (the probability that it is closer to its nearest task than two random tasks are to each
other) and its **abstractness** (the normalized perplexity of its similarity distribution over the task set). It needs
only the skill and the task descriptions, no rollout, and the paper reports that neither property predicts success alone
while their product does. It is the first published candidate for the question this project has been answering by
measurement — *which entries will hurt* — and the scope tags of R186 to R188 are the hand-built approximation of it.

**Transient class** — A set of losses that looks like a mechanism and is a property of one draw. R186's five thought-heavy
games were read as a coverage gap; R188 re-ran them under two packs and four of five won under the instruction and five
of five under a permutation of it, at 1 to 10 thoughts. The pool stayed at 264 to 266 across three packs while only
three of the twenty game-slots stayed lost. What is plannable is a **rate** — 11 thought-heavy losses per 822
game-draws, 1.34% — and what is not is the identity of the games.

**Length control** — An arm whose pack carries the same characters as the treatment's with the words permuted inside
themselves. R188's placebo (`266/274`) scored at least as well as its treatment (`264/274`), which is what an inert entry
looks like when the round can tell inert from harmful. Without it, the round would have reported a 0.66-thought "effect"
that is inside the same-prompt band of 1.12.

**Command record** — The two per-episode fields `commands` and `fire_turns`: the ordered commands the state renderers
read (including the ones the world refused and the ones the parser dropped), and the index of the command each rendered
line answered. The record exists because every artefact before it kept a *consequence* of the history — a fire count, a
character total — and no question about the history could be asked of it; the invariant `len(commands) == actions +
refused_actions` ties it to the counters that already existed, and `len(fire_turns) == ledger_fires` ties it to the
renderer.

**Fire turn** — An entry of `fire_turns`: the position, in `commands`, of the command whose answer carried a line. The
window the line was rendered from is `commands[:index + 1]`, so a cycle-aware renderer can be replayed offline against a
recorded arm — the question R193's gate asked and could not answer from its own artefacts.

**Task-verb example** — The rule the admissible renderer's example now follows: it must carry one of `take`, `put`,
`clean`, `heat`, `cool`, `examine`, so that naming a command cannot degenerate into naming `help`. The first version of
the renderer chose the shortest command in the set, which in ALFWorld was `help` in 88.7% of the games it fired on; the rule is structural
rather than a blacklist, and when the set has no task command the line carries the count alone. Counted per episode as
`admissible_task_fires` / `admissible_meta_fires` / `admissible_exampleless_fires`, which sum to `ledger_fires`.

**Accepted repeat** — A turn whose command had been issued before *and* which the world did not refuse. It is the only
kind of repetition a refusal-triggered line cannot see: the world said yes, nothing moved, and the state renderers stay
silent because their trigger is the world's verdict. Read by `cycles.py` from `commands` and `fire_turns`; over R195's 274
games there are 195 of them, in 146 games, and they split into **loops** (177: the command had already been accepted) and
**retries** (18: every earlier attempt was refused, and the world admits it now that the agent has moved — progress
rather than a cycle, which is why only a loop is headroom).

**Chain** — A stretch of consecutive turns that each repeat the command `k` turns earlier (`go to countertop 1`, `look`,
`go to countertop 1`, `look`), reported as **confirmations** rather than as the window's length: a period-2 chain of 2
confirmations is three commands long. A stall (`a a a`) is not a chain — that is `most repeated`.

**Headroom** — The share of a pass's **losses** that carry an accepted repeat, which is the ceiling of any cycle-aware
treatment: a loss with no repetition is a loss the mechanism cannot reach. R195's eight losses contain three, so the
ceiling is 3 games = 1.09 pp against a paired mde of 2.29 pp — a treatment that cannot produce a falsifiable reading, and
therefore one that is not dispatched.

**Ceiling instrument** — A reader that prices a treatment's *reach* before it is bought, from artefacts already paid for:
`score_bank.py` for a bank, `admissible_mean` for a state line, and `cycles.py` for a cycle. Its output is a comparison
between the reach and the split's minimum detectable effect; a ceiling below the mde is a null by construction.

**Serve profile** — The five knobs a deployment actually ships (`budget`, `note`, `budgetBasis`, `speakMargin`,
`credit`), held as data in `packages/microglia/src/protocol/serve-profile.ts` and read by the product (`createServer`)
and by an eval control arm through `serveOptions()`. A field's value `null` means "the library's own default" and
is deliberately distinct from the default's value: `speakMargin: 0` attaches `pack.decision` where an absent
margin does not.

**Shipping contract** — The pairing of the serve profile with `eval/results/serve-profile.json`, which carries a
justification per field, checked by `pnpm eval:serve-profile`. It refuses a value the record and the product
disagree about, a field with no justification, a placeholder reason, and a reading that does not resolve. A lane's
treatment arm is bound by the same record through **arm serve** below, so "the arm" and "the product" are one
program plus a named delta rather than two argument lists that happen to agree.

**Decorative reading** — A resolving paired interval about a knob the product ships at its default. The evidence
is real and the deployment ignores it, which is the shape a measurement takes when it is collected for a report
rather than for a release; the audit refuses it instead of counting it.

**Measured field** — A serve-profile field that carries a resolving reading *and* whose value the product ships.
Both halves are required, which is why the count is the honest one: this version is five fields, zero measured,
each with a stated reason.

**Arm serve** — An eval arm's host options, derived by `armServeOf()` as `serveOptions()` plus the fields the
dispatch named. Each moved field carries a `reason` (a variable or a registration), a field named twice is refused,
and a field named at the value the profile already ships is kept as *named and unmoved* — "asked for the default"
and "never mentioned it" are different dispatches. The run prints the result as `[tau2] serve: arm = profile + …`
before its first model call.

**Arm bill** — What a run was charged, read by `armBillOf()` into three states that are never spelled the same way:
`census` (calls and tokens measured), `count` (calls measured, tokens absent), and `absent` (nothing measured, so
`calls: 0` means "nobody counted"). The artefact writes the state as the flag pair `usage_absent` / `usage_counted`
— `0/0`, `0/1`, `1/0` respectively — because one flag cannot carry three states.

**Bill silence** — The `absent` state of an arm bill. It is not a measured zero and not a failure: it says that no
census and no recorded count reached the file, which is what a re-scored upstream document and every pre-R198
artefact look like. A recorded `calls: 0` is deliberately read as silence, because no artefact in this lane has ever
measured a zero it could prove.

**Pack ledger** — A fold's `serveYield` and `degradation` blocks read as one account: `served`, `inert`, `repaired`,
`broke`, closed by `inert = served − repaired − broke`. Printed by `pnpm eval:pack-ledgers` and committed as
`eval/results/pack-ledgers.json`.

**Inert share** — `inert / served`: the share of served packs whose episode verdict did not change. Measured rather
than estimated, because inertness is defined as "the verdict did not change". The only quantity on this lane that
replicates across folds (70–88% on five folds, three treatments).

**Break premium** — `broke − repaired`, in episodes. Positive means the pack costs the lane episodes; the corpus
value is 33 − 22 = 11, which is what `breaksToFlip` is derived from.

**Repairs per break** — `repaired / broke`, or `null` when nothing broke. Below 1.00 the pack is losing episodes;
a rate with no denominator is not zero, so it is absent rather than `0`.

**Breaks to flip** — The number of breakages a gate must prevent for a pool's delta to stop being negative:
`broke − repaired + 1` when that is positive, `0` when the pool is already positive. The corpus needs 12 of 33
(36%), which is the target a mechanism claim is measured against.

**Inert price** — The prompt tokens an episode's inert share bought: `(memory − control) / measured`, times the
inert share. `priced: false` — with both arms' bill states named — when either arm lacks a census, when a census
carries no token column, or when the subtraction is negative.

**Peak window** — The hours a provider bills at double the off-peak rate: 01:00–04:00 and 06:00–10:00 UTC on
weekdays for the card in `cost.ts`. Weekends have no peak, which is why a Sunday dispatch fits any hour.

**Window fit** — Whether a run can finish inside the current off-peak stretch, computed from an estimate of
`26 s` an episode plus ten minutes of setup. A refusal names two hours: `peakOpensAt` (what the run would cross)
and `windowOpensAt` (the next stretch long enough to hold it, which is what goes in `not_before`).

**Rung** — one threshold of the serving policy: a pack is withheld when its top two candidates are closer than the
rung. The set of rungs a run prices is its *ladder*, and every fold this lane has committed carries one
(`serveSweep`), which is why a dose–response can be read from a fold that was bought for another question.

**Dose–response (of a gate)** — what each rung does to the corpus: how many packs it silences, how many repairs
survive, how many breaks it removes. It is read from a ladder rather than bought with a dispatch, because a ladder
prices every rung against the same episodes — the one design decision that makes R201 cost nothing.

**Selectivity** — `prevention − repairLoss`, with both as shares of their own corpus totals: how much more of the
corpus's breaks a rung withholds than of its repairs. Zero is a dose knob (both removed in proportion), positive is a
gate that selects on harm, negative is a rung that silences the packs that were *helping*. `null` on a corpus that
repaired nothing, because a gate cannot lose repairs it never had.

**Injected tokens per episode** — the memory arm's prompt tokens minus its own control's, divided by the episodes
measured. It is a *difference between two runs of one dispatch*, so it is refusable when either arm lacks a census,
and it is not the pack's size: the pack rides every later turn of the episode, so the premium is its size × the
turns it rides, plus the scaffold's own delta. On the one fold that carries a bill, 3,299.6 tokens an episode
against a 197-token pack over 11.2 turns.

**Tokens per repair** — injected tokens × episodes ÷ repairs: the price of the effect rather than of the delivery.
It makes the cost axis comparable across mechanisms, because a system that serves the same tokens and repairs twice
as often is measurably better, and it is the number a memory has to be judged on when its inert share is high. On
the one priced fold, **32,996**: 131,984 tokens over four repairs.

**Serve body** — what the pack is made of at serve time. `rendered` is the block the store served, injected on the
first turn and reused for the rest of the episode; `guidance` is one sentence written for the request by one model
call and discarded once the episode ends. It is a field of the treatment (`serveBody`) rather than a detail of the
renderer, because two folds that served two bodies are two experiments and the pool has to keep them apart.

**Transient arm** — the arm whose pack is a `guidance` sentence and which writes nothing durable: the store's item
count is the same at the end of the phase as at the start (`storeGrowth.grew` is false). Its published precedent is
*More Memory, Worse Agents* (2026), where per-task guidance built from logs and thrown away scored 59.9% against
53.5% for the raw logs it was built from and 49.0% for stored lessons.

**Guidance sentence** — the one line the transient arm injects, produced by one model call that is shown the served
records and the request and is told that `NONE` is an acceptable answer. Three outcomes are counted apart: a sentence
(served), a refusal (`NONE`, the arm's own gate) and a failure (the provider, which injects nothing rather than
falling back to the block).

**Refusal (guidance arm)** — the summariser answering `NONE`: it was shown the served records and the request, and
judged that they do not bear on it. A refusal injects nothing, exactly as a provider failure does, so the two are
counted apart but treated alike by every gate that asks whether a fold's served population is its injected one. The
first fold of the transient arm refused **34 of 40** episodes, which is the same verdict R200 reached from outcomes
(78.7% inert) and this fold's own census reached from renders (80.0%) — three instruments, one answer.

**Injected population** — the episodes whose prompt actually carried a body. On every arm before R204 it coincided
with `serveYield.renders`, so the inert identity had one denominator; on the transient arm `renders` counts the packs
the *facade* served while the agent may have read nothing. Since R205 the population is a **field**: the agent raises
`injectedEpisodes` where the injected message is built, the join drops the episodes that carried nothing, and
`serveYield.withheld` is the number it dropped. A transient fold with no `withheld` predates the instrument and its
share is still about the facade, which is why `pack-ledgers` refuses it.

**Withheld episode** — an episode excluded from a render census because its prompt carried no body: the summariser
answered `NONE`, the provider failed, or the recall came back empty. Excluded rather than booked as inert, because an
episode that read nothing cannot be evidence that reading changed nothing. On R204's fold 34 of 40 episodes were
withheld, which is the same fact as the 85% refusal rate counted on the other side of the join.

**Store growth** — the store counted before and after an evaluation phase, recorded on every arm as
`storeGrowth: { before, after, grew }`. It exists because a mechanism whose claim is "the artefact is the defect"
must be checkable against a file, and because an arm that writes during evaluation is a lesson arm with a step in
front of it.

**Note** — R206's material: one imperative sentence distilled from a *failed attempt at one task*, written by the
runner between two rounds, read by the agent at the start of the next attempt at that same task, and dropped with
the task. Not a stored lesson: nothing is written to a store, nothing is retrieved across tasks, and the sentence
does not survive the phase. It exists because the largest published effect in this literature is a statement about
the material rather than about retrieval.

**Note sidecar** — the file the note lives in, `{ key → { note, attempt, reward, task, chars } }`, written by the
runner at a round boundary and read by the agent when an episode opens. The key is the episode's opening request
(`notes.note_key`), computed identically on both sides, so the identity cannot drift between a writer and a reader.

**Round** — one `run_tasks` call: one attempt per task, at one seed. R206 schedules its four attempts as four
rounds rather than as τ²'s `trials: 4`, because a round boundary is the only point at which a runner holds a
reward and the next attempt has not started — which is exactly where a note has to be written.

**Coverage (notes)** — `written / failed` over the rounds after the first: of the failed attempts, how many produced
a sentence. The complement splits into three states that are not the same fact: `refused` (the summariser answered
`NONE`), `providerFailures` (the call failed), and `unreadable` (the reader could not see the messages).

**Specificity (notes)** — the share of notes naming at least one token that appears in their own task's failure and
in no other task's. The check that separates a note about the failure from a restatement of the request.

**Serve body** — what the injected material is made of, as opposed to where it came from: `rendered` (the block the
store served), `guidance` (one sentence a summariser wrote from that block, R204), or a note (R206). It is the field
the corpus headline is scoped by, because `renders` counts served packs on two of those and the summariser's
*inputs* on the third.

**Pilot (R206a)** — six tasks × four rounds × two arms, 48 simulations, ≈ ¥1.5. Not a fold and not a claim: it
observes that the note handoff happens, measures the summariser's coverage and specificity on real retail failures,
and prices the two arms, so that the 320-simulation fold is bought on evidence rather than on a hope. Its artefact
carries `claim: "none"` and its interval (±30 pp at six tasks) is the reason.

**Contract job** — the free half of `note-pilot.yml`. On every push that touches the note material it runs the same
four commands the paid job runs, over a generated fixture pair, and requires the reading to come back `GRADED`. It
exists because a mechanism whose dispatch path is first exercised by a dispatch is a mechanism whose typos cost
money.

**Census closure (notes)** — `written + refused + providerFailures + unreadable == failed`, over the rounds after the
first. One failed attempt ends in exactly one of those four states; a census that misses a term makes every share
derived from it a share of a denominator nobody can reconstruct, which is why a document that fails this identity is
`NO_MEASUREMENT` rather than a reading.

**Opening stability** — whether a task's first user message can serve as that task's identity. Measured over a
run's own episodes by `eval/verifiers/opening_stability.py`: exact key reuse, within- vs cross-task similarity, and
the error counts of the best threshold a fuzzy matcher could use. It is a property of the corpus and the user
simulator, not of the material, and it is the first thing to measure before binding anything to an episode.

**Exact reuse** — the share of same-task pairs whose opening keys are identical after whitespace collapsing. τ²
retail measures **0.006**: the user simulator re-samples the opening every attempt, so a mechanism that keys on the
text binds almost never.

**Not separable** — the state a corpus is in when its most dissimilar pair of attempts at one task is *less* alike
than its most similar pair of attempts at two different tasks. No threshold can then tell a task from its
neighbour; on τ² retail two tasks can share a scenario (a water bottle and a desk lamp, for different users), which
is what makes paraphrases of one closer to the other's opening.

**Scope (sidecar)** — the field that says which task a sidecar describes: `{kind: task, task: "5"}` on every R207
invocation, `{kind: many, tasks: [...]}` on a merge of several, `{kind: none}` on a file that names no task. It is
the identity R207 moves out of the opening text and into the file, and `broken` is a state apart from `none` because
a scope that claims to name a task and does not is a writer defect rather than a store-free arm.

**Single-task fallback** — what the agent does on a key miss when the sidecar declares one task: it serves the entry
from the latest attempt, because every entry in that file is about the task this episode is in. It does **not** fire
for `many` or `none`, which are exactly the states in which the identity is unknown again. A file that declares one
task and holds an entry for another poisons itself: the fallback serves nothing rather than a neighbour's sentence.

**Key hit / task hit** — the two identities, counted apart. A key hit is the opening text matching the one the
runner wrote the note under (R206's mechanism, which `opening_stability.py` measured at 0.006 reuse); a task hit is
the file naming the task (R207's). `hits` is their sum, so a reader of the older field reads the same quantity.

**Trajectories sidecar** — `<notes>.trajectories.json`, the failed attempt each note was distilled from, written
beside the sidecar for one reason: specificity is a property of the corpus and one invocation holds one task, so the
cross-task share can only be computed after the tasks are merged. Never read by the agent — a sentence is 40 words
and an attempt is 2,000 characters.

**Merged phase** — an arm's log after `note_pilot.merge_summaries` has summed its per-task phases: the bill adds,
the agent's counters add, the band survives only if every phase ran in the same one (`mixed` otherwise), and two
models or two agents inside one arm are refused. The merge of the *grid* (`notes.merge_documents`) is the other
half: the union of the tasks with every `(task, trial)` exactly once.

**N5** — R207's gate: every sidecar declares exactly one task and there is one per task in the grid. A mis-scoped
file is `DISCARDED` (another arm), a grid with fewer scopes than tasks is `NO_MEASUREMENT` (this arm, with a hole),
and an artefact carrying no scope census is `DISCARDED` because it predates the field.

**Verdict (`verdict_text`)** — the evaluator's account of a failed episode: the reward, the database check, and
every environment assertion, action check, communicate check and natural-language assertion with its outcome, as
lines (`DB CHECK not met`, `COMMUNICATE not met: …`). Rendered into the summariser's prompt only when
`--note-verdict` is passed, because it changes the material the note is written from. Never rendered for a pass: a
pass is not distilled.

**Material (of a note lane)** — what a note was written from: the **attempt** alone (R207) or the attempt plus the
**verdict** (R208). It is a property of the arm and not of the task, so the fold refuses a corpus whose phases
disagree (`tau2-note-pilot-mixed-verdict`).

**Verdict census (`verdicts`, `verdictChars`)** — per round, how many failures the evaluator explained and how many
characters the verdict block added to the prompt. `verdicts: 0` on a round that passed `--note-verdict` says the
evaluator said nothing, which is a different fact from a summariser that did no better.

**Saturated grid** — a task set on which an arm has nothing to learn: no failure arrives in a round a note is
written from, so every downstream gate is untestable. Reported as `NO_MEASUREMENT` with the reason
`no-distilled-failure`, never as `ABANDONED`: the material has not been refuted, it has not been tried.

**Population gate (`N0b`)** — the gate that runs before `N1`–`N3` and asks whether the grid failed anything a note
could be written from. Its absence is what let R207's pilot report "the treatment never read its sidecar" about a
file that had never held a sentence.

**Serviceable sidecar** — a sidecar that holds at least one note (`written > 0`). Only a serviceable sidecar can be
"found": with `written == 0` a zero hit count is the writer's silence, not the reader's.

**Bank (failure bank)** — one control-armed run over a whole split at several trials, with no sidecar, kept as the
population every later round of the note lane is drawn from. Its two readings are `pass^k` over the held-out tasks
and the failed attempts together with their verdicts.

**`pass^k` population** — the set of tasks a `pass^k` is computed over. A reading is only comparable with another
reading over the same population, which is why the bank runs the split's own 114 retail tasks rather than a chosen
six.

**Material ablation** — showing the same failures to the summariser twice, once from the attempt alone and once from
the attempt plus the verdict, and measuring the difference on the pair. Paired by construction: same failures, same
model, same ceiling, so the only thing that moves is the material.

**Rescued / lost** — in a paired binary outcome, the pairs that changed. `rescued` is refused-then-written, `lost` is
written-then-refused, and only these carry information about the change; McNemar's exact test is computed over them.

**Price band (`band_of`)** — `peak` or `off_peak`, from the rate card's windows applied on weekdays only. A job that
runs no simulator has no window guard over it, so it prices itself in the band it is billed in rather than assuming
one.

**Chance rate (of a note)** — the rate at which the same note would appear to name a check if it were written about
some other failure. It is the baseline `P3` is reported against, because a share of 30% means nothing without it: a
note made of the words every failure shares reaches chance and no further.

**Truncated** — a summariser call cut off at its token ceiling, which is *not* a refusal. `deepseek-flash` bills its
reasoning against `max_tokens`, so a call that leaves thinking on returns an empty message for a failure it never
finished reading; `notes.call_note_model` disables thinking and returns `finish_reason` so the two can be told
apart. Counted apart everywhere the census closes, and graded as `P0` by the ablation.

**Kept notes (`--keep-notes`)** — a reading that carries the sentences, their paired sentence and the evaluator's
verdict, so a change of measure can be recomputed with `--from-reading` instead of re-billed.

**Opportunity (in a rescue rate)** — an attempt that followed a failed attempt, and therefore the only place a note
can act. A task that passed its first attempt is not an opportunity, and a rate computed over all attempts is a rate
over attempts that were never offered the material.

**Rescue rate** — `P(pass at attempt j+1 | fail at attempt j)`, per arm. The lane's real endpoint: `pass^k` cannot
move under a note, because reading one requires the failure that already forfeits it. Baseline on the fifty failing
tasks: 15 of 23, 65.2%.

**Blind endpoint** — a measure that cannot register the intervention by construction. `pass^4` for a note is the
worked example: the treatment's `pass^4` equals the control's for a perfect summariser and a useless one alike, so
the null it returns is about the endpoint rather than about the material.

**Drift check** — the treatment arm's first attempts compared with the bank's on the same tasks (27 of 50). No note
exists before attempt 0, so that count samples the same process the bank sampled; a gap of more than four tasks
means the committed baseline does not describe this run, and the comparison is refused (`DRIFT`) rather than
widened.

**Baseline document** — `eval/manifests/note-bank-baseline.json`: R208's bank reduced to `task_id`, `trial`, `seed`
and `reward`, with the commit, the grid and the bill beside them. A counterfactual that lives in a paid run is
committed in the shape its reader reads.

**Seed world** — one attempt's seed, shared by every task in that attempt (`base + i`, one `i` per round). Because
the tasks are not independent draws of the process, the unit of replication is the world and not the task: two arms
run at different seeds are two worlds, and their per-attempt rates differ by far more than a binomial standard
error. R211 measured 38 of 50 against the bank's 27 of 50 on the same tasks.

**Paired rescue (`--baseline-dir`)** — both arms from one dispatch, at the same seeds. The only comparison that
holds the world fixed, and the reason one run can be its own counterfactual.

**Pooled transition (`--pooled`)** — every consecutive pair of attempts summed rather than the first pair only. On a
four-round arm that is three transitions per task, all of them the event a note acts on; the reading prints
`pooled` so the claim stays legible.

**Power ceiling (of a rescue rate)** — the price at which an effect of a given size becomes detectable, and the
number that ends a lane. R212's observed +7.5 pp at a 38% baseline needs ~674 opportunities per arm at 80% power;
an episode yields 0.37 opportunities, so the read costs ~1,800 episodes (≈ ¥58). A lane whose remaining question is
below its power ceiling has no behavioural work left that it would fund.

**Population (of a reading)** — the tasks a share is taken over, printed in every reading because it moves the
number: R212's two arms give +1.8 pp on the nineteen tasks the control failed and +7.5 pp on all twenty-four. The
default is the tasks the baseline failed — the ones with a counterfactual — and any other choice must be named.

**Repair (of a requirement)** — an unmet requirement that the next attempt meets. The benefit side of a material
read at requirement resolution; the unit `memory_debit` counts instead of the episode.

**Break (of a requirement)** — a requirement that was **met** and that the next attempt misses. The harm side, and
the one a pass/fail endpoint cannot see: a single break turns the episode into a failure and the number that
appears is the one a rescue would have moved. R212's paraphrase broke 43 requirements against the control's 37.

**Admission bar** — `breaks / (repairs + breaks)`: the precision a gate must reach before admitting a case is
worth more than admitting everything. When it sits above the base repair rate the population is net-negative and a
filter has to beat the population by that margin. R212's paraphrase: 51.8% against a base of 48.2%.

**Naming association** — of the requirements an attempt missed, the share its own note mentions (50.0% for the
paraphrase), and the repair rate among the named ones against the silent ones (53.7% against 41.5%). A blunt
lexical test on purpose: an embedding would make the reading depend on a model that changes, and a note that never
writes the words is not about them.

**Verdict material** — the evaluator's verdict served as the note itself (`--note-source verdict`). It names every
unmet requirement by construction, costs no model call, and is the ceiling a material could reach with a perfect
checker rather than a deployable configuration.

**Noise floor (of a grid)** — the movement a run produces with nothing changed. Measured directly at attempt 0,
where no arm has a note and every arm sends the same prompt at the same seed: R213's verdict arm passed 9 of the 20
tasks the control failed, against the control's 13 — **four tasks, 20 points on 24**. An effect below the floor is
not measurable on that grid, whatever its p-value.

**Blind comparison** — a reading whose two sides differ by more than the intervention: two arms at different seeds,
or two runs at different times. The drift check exists to catch it and the noise floor is how large it is.

**Verdict material** — the evaluator's verdict served as the note itself (`--note-source verdict`), naming 100% of
the unmet requirements for zero tokens. R213 measured it at +4.0 pp repair over the control against the
paraphrase's +12.3: naming is not the lever, which is why the material was not the defect.

**Goal board** — the state channel's material: the asks a request states, each ticked only when a tool receipt of
the same family names the product the ask names. Recomputed on every turn from the episode's own messages, so it
describes what has been proved rather than what was intended. Distinct from a *note*, which is a sentence written
after a failure and read at the next attempt.

**Ask** — one thing the user wants changed, as the board reads it: a **family** (exchange, return, cancel,
modify, address, payment, transfer) plus the content words that name the object. "return the cleaner, headphone,
and smart watch" is three asks and one call, which is why the board counts objects rather than calls.

**Receipt** — a state-changing tool call that succeeded, together with the product names of the items it touched.
A call with no result, or a result carrying an error, is not a receipt: the environment did not change.

**Attribution** — the rule that decides whether a receipt settles an ask: the receipt must name the product the
ask names, by containment in either direction ("the keyboard" settles a Mechanical Keyboard). A receipt that
names no product is reported as **unattributed**, never credited to the nearest open ask. Attribution is what
separates state from a hint.

**Unattributed** — a successful change of a family the request did ask for whose object this board could not name:
the episode never read the product, or the call carried no item id (an address change). It has its own line and its
own count, apart from **unrequested**, because a reader who could not tell a limit from a mistake would read one as
the other. R214 reported both under one line; R215 splits them.

**Unrequested** — a successful change of a family the request never asked for. This is work nobody asked for — the
failure τ² charges for — and it is the one thing a transcript cannot make visible without a contract to compare
against. A *failed* call is neither: it changed no state.

**Working memory** — memory that is a function of the episode in progress rather than of a failure that ended it.
The board is the instance here; the term is the literature's (Recuris prices it at +23.9 on τ²-retail, against
+2.0 for a library of lessons).

**State channel** — the half of memory that carries what is done and what is pending, as opposed to the **lesson
channel**, which carries advice distilled from a failure. This repository measured the lesson channel for four
rounds and found no effect larger than the grid's variance; the state channel is what R214 builds.

**Census** — the offline measurement that licenses the goal-board parser: required objects found, required
families mentioned, asks no required object accounts for, tasks fully covered. It reads the text the user
simulator was given, so it is an upper bound on what the run will see; the run's own counters are what a reading
quotes.

**Seed world** — the single seed an attempt draws for every task in it. Two arms in one world are comparable; two
arms at different seeds are two draws of a process whose per-attempt rate moves further than a binomial standard
error. The drift check exists because of it (ARCHITECTURE 8.84).

**Emission cadence** — how often a served block is rewritten. The cost knob that no length measurement sees: a
block rewritten every turn invalidates the provider's prefix cache and re-bills the whole conversation at the miss
rate, while the same block written once an episode costs its own tokens once. R214 measured 23 tokens a turn at
+67% bill.

**Prefix cache hit rate** — `usage.cache.cache_hit_rate`, the share of the prompt the provider billed at the hit
rate. 90.4% against 75.1% on the same prompt is a 67% difference in the bill, which is why this lane now prices a
material by its cadence rather than by its size.

**Cache-stable emission** — writing a block only when its content changes, so the prefix in front of it survives.
The design constraint that follows from the state channel's measurement, and the reason R215 writes the board from
the write path rather than re-rendering it per turn.

**Checker** — the component that decides whether a state change happened, from a tool receipt rather than from a
transcript. The literature's word for the half of a memory system that made state worth +23.9; the half this lane
built as a renderer first, and measured at −5.3 points.

**Contract** — the asks a request states, read from the first user turn and fixed before the first call. It is what
turns a board from a renderer into a checker: the text a receipt is checked against cannot change while the
episode runs, so the block can only move when a receipt moves it. A clarification refines a clause; it does not add
one, because a parser that cannot tell which clause a "yes" refines would add a line for every sentence the
simulator says (R214: 10.6 asks an episode against the 1.58 a request states).

**Scope** — where the parser reads asks from: `request` (the first user turn, the product's reading) or
`conversation` (every user turn, R214's reading). Kept as an argument rather than a rewrite, so the difference
between the two is a subtraction over one transcript rather than an argument about one.

**Replay** — re-parsing a result document an arm already produced, to price a parser change before paying for a
dispatch. `goal_board.py --replay`. It predicts a mechanism and not a result: the live arm shows the model what the
replay only computes, and a model that sees ticks may behave differently.

**Settlement grade** — how strongly a receipt proves an ask was performed. `name` is containment (one word set
inside the other) and is the only grade R214/R215 used; `overlap` is at least one shared content word and at least
half of the shorter side, which is what 28 of R215's refusals were one word short of. Overlap settlements are counted
as `loose` so a reading can say which rule produced its ticks.

**Set ask** — one ask over several products, recognised by a quantifier ("everything", "all", "both", "each"). It
settles by family and **absorbs** the later calls of that family, because those are the same ask performed several
times rather than work nobody asked for. Only a quantified ask absorbs: a second "cancel the order" is a duplicate
and is reported as unattributed. Measured at two settlements in R215's 107 writing episodes, which is why the round
that registered it also had to find the three defects that mattered more.

**Sealed contract** — a contract fixed at the **first user turn that yields an ask** rather than at the first user
turn. A request that opens with a greeting states its asks in the next sentence, and a contract sealed on the
greeting is empty — which makes every change the episode makes *unrequested*. Sealing stops at the first productive
turn, so the growth defect R214 measured is not re-opened: one message, not twenty-five.

**Tail placement** — the block written into the conversation behind the turn it belongs to, instead of into the
system message in front of it, and left untouched when a receipt does not move it. A change then costs the messages
after the old position rather than the whole prompt, and an unchanged turn costs nothing. `--note-source board` is
tail; `board-front` is R215's placement, kept so a reading can be reproduced.

## Board and submission terms

**pass^k** — the share of tasks where **all k attempts** succeeded. Not the mean of k attempts, and not a
confidence interval: at `k = 4` a task that passed three times and failed once counts as a failure. This is why a
`pass^1` of 86% and a `pass^4` of 51% are the same system, and why the two may never share a column without their k.

**avg@4** — the mean reward over four attempts. It estimates the per-attempt success rate more precisely than a
single attempt does, so it is comparable to `pass^1` in expectation and not to `pass^4`. A row that says `avg@4` and
a row that says `pass^4` are measuring accuracy and reliability respectively.

**Three-domain mean** — the mean of an entry's `pass^1` over retail, airline and telecom. It is the number a
model-capability claim uses and it is **not a retail number**: Qwen3.5-397B's three-domain mean is 87.91 while its
retail cell is 84.43. `banking_knowledge` is excluded — different task shape, its own tab, its own retrieval
configuration — and including it turns a 84.4 entry into a 68.4 one.

**Submission type** — `standard` is a general-purpose model through the benchmark's own agent scaffold; `custom`
modifies anything on the benchmark side (prompts, tools, orchestration, user simulator, task selection, grading). A
memory harness that injects a system message is `custom` by that definition, whether or not it calls itself one, and
a custom entry must explain itself in `methodology.notes`, link its implementation in `references`, and declare
`modified_prompts`.

**Unranked** — the state of a row that cannot be placed on a metric in a domain because the artefact does not state
it. Distinct from last place and from zero: a `pass^1` at one attempt is unranked on `pass^4`, and drawing it as a
zero would report "reliably never" where the truth is "not measured". `--position` exits `1` in this state so a
script cannot mistake it for a placement.

**Population** — the rows a rank is computed over, named together with the rank: one snapshot (`1x`, `2x`), one
benchmark version, one modality, and how many rows each scope dropped. "6th" is not a fact about a board; "6th of 49
retail rows", "2nd of 9 text rows at τ² 1.0.1" and "3rd of 9 custom submissions" are three different facts about the
same number, and the tool prints the population line before the table so a reader can tell which one they were
handed.

**Version scope** — the subset of board rows whose `methodology.tau2_bench_version` equals the scope's. The retail
column mixes nine spellings (`1.0.1`, `1.0.0`, `0.1.3`, `v0.1.3`, `original tau-bench`, `v2.0`, two bare commit
shas, and one row that states none), and a row measured on different tasks is not a comparison. `--position`
**refuses** an artefact whose own version disagrees with the scope rather than placing it with a caveat.

**Board 2x** — the leaderboard directory at tag `v2.0.0`: 72 `submission.json` files, 48 of which state a retail
`pass^1`. It is a snapshot on purpose, and it is the tag rather than the default branch because `web/leaderboard` is
no longer on the default branch — the largest set still readable is the tag's.

**Written-on call** — the 1-based call on which a block was written into the prompt. It is an axis of the placement
probe and not a constant, because a `tail` block sits behind the conversation *as it stood when it was written*: a
block written on call three is behind the two turns that existed then, and the calls after it append after the
block. A probe that re-sent the block at the end of every call would price a message order the arm never sends.

**Move price** — `movePrice(ledger, call)`: the call's uncached prompt tokens minus the shape's own steady-state
median. It is the quantity a placement actually changes. Held still, every placement's bill is the control's plus one
write — which is why the confirmed `tail` placement is 4% cheaper and not the 37% an earlier estimate implied — and
the whole difference between a block in front of a prefix and one behind it is what a *change* re-bills: everything
after the block at the front, the block itself at the end. Signed, so a call that hit the cache harder than the
median reads negative.

**Placebo (interleaved)** — two arms that are the *same code*, run block by block — block 0 on arm A, then block
0 on arm B, then block 1 — so the only thing that differs between the two readings of a task is *when* it ran. Its
registered answer is a delta of zero. It exists because an arm-level contrast has no control for time: the same
treated arm read 86.84%, 81.60% and 78.07% across three dispatches of one afternoon while the control read 78.95% and
then 84.21%, which reverses the ranking with no change of material. A grid that cannot produce a zero on two
identical arms cannot produce a delta about anything else, so the placebo is read before the contrasts are.

**Block (of a grid)** — the tasks one invocation runs. `interleave.py` schedules eight to a block, which is the
resolution at which the two arms of a placebo are separated in time; the gap each block achieves is measured and
reported, because a block size that buys a gap nobody looked at is the confound again with a smaller constant.

**Instrument check** — a measurement that asks whether the *measurement* works rather than whether the treatment
does: the placebo above, a control arm run through a dose reader, a probe whose shapes include the one the product
ships. The rule this project applies to them is that a refuted prediction about the instrument is a finding, not a
build failure — while the instrument's own invariants (every task twice, both arms alive, one disagreement somewhere)
are gates.

**Dose (of a material)** — how much of the material an episode actually received, in characters of injected block.
It is the unit a **within-task** comparison needs: four attempts at one task receive different amounts of material,
and the task, the domain, the opening and the seeded world are held fixed by construction, which is a decomposition
no two-arm grid can make. Dose is endogenous — a longer conversation receives more blocks and also has more chances
to fail — so a dose reading is a decomposition and never a causal claim, and it says so in the same sentence.

**Ingest** — folding a raw read of a leaderboard directory into a pinned snapshot (`--ingest raw.json --out
manifest.json`). It preserves what the submitter declared and leaves it absent when nothing was declared: a row with
no `modality` keeps none, and the scope counts the undeclared rows instead of filling them in, because a default here
would answer the question the scope is asking.

**Admission policy** — the rule that decides **whether** a memory block is allowed into the prompt this turn, as
distinct from what it says once there. This project's first eleven rounds on the state board tuned its *content*; the
damage turned out to be in its admission, because two of the block's four line kinds were judgments rather than
state. `policy` is therefore an arm name rather than a sentence: the shipped tail placement with the two judgment
lines refused. The general form of the rule is "a memory may state what it can support, and says nothing about what it
cannot name" — and the field's own results reach it from three directions (WikiTrace's evidence links, MemDev-Bench's
irrelevant-history finding, REM's reframing of retrieval as lifecycle). Measured twice on 114 retail tasks the rule's
accuracy effect is **+4.8 pp pooled [−1.2, +10.8]** — no effect at this grid's 13.2 pp resolution — while its cost
effect (−8% block, −4% to −7% bill) replicated exactly; it is therefore a *correctness* repair, not a measured
default.

**False accusation** — a line in the block that reports a call as `unrequested` or `unattributed` while the family it
names is one the task *requires* a write in. The definition needs ground truth the block never sees, which is why the
instrument (`--accusations`) reads a finished results document and takes the evaluator's
`evaluation_criteria.actions` as that truth. Measured at **92.0% of 1,965 entries** on R218b's front arm and **98.1%**
of the `unattributed` ones; the block was asserting the parser's blindness as if it were the agent's mistake.

**Dose** — how much memory material a **single episode** was served, as distinct from how much an arm was served on
average. Every reading in this project before R218e was a mean over arms, and a mean cannot separate "the material is
inert" from "the material helps the episodes that receive it and the average is over a population where it rarely
applies". The dose is recorded by the driver, one record an episode, because the saved transcript cannot hold it: the
benchmark saves the conversation and the block is composed into the request (§8.99, the audit record 34.262).

**Served versus carried** — the two numbers a dose record keeps, and the difference between them is a placement's
price. **Served** characters are what the model read, summed over every turn. **Carried** characters are what had to be
written into the prompt, summed over the messages the driver put there. At the `tail` placement an unchanged block is
served again and never written again, so `written / chars` is below one and that ratio *is* the saving; at the `front`
placement the block is replaced every turn and the two are equal. A record that kept one number would make the two
placements indistinguishable in exactly the column that distinguishes them.

**Boundary text** — the opening user message of an episode, truncated, recorded by the driver at the same moment as the
episode index. It exists because the driver is never told which task it is in: the harness constructs an agent per
simulation and reveals no identity, so the runner resolves the text against the messages it holds (`R136`). Every
per-episode join in this project — the served share, the dose, the attempt index — is built on it, and it is appended
at one site for that reason: two sites is one site that will forget (the audit record 34.264).

**Close-turn subset** — the pairs of attempts a dose reading is actually decided on: those whose two sides averaged
within one turn of each other, so that "more material" is not also "a longer conversation". Every pair a grid produces
carries a length gap, and the gap is the confound rather than a nuisance — dose is endogenous, so the attempt that ran
longer both received more blocks and had more chances to fail. The subset is a **computed column** (`closeTurnPairs`,
with its own pass counts and its own exact sign test) and not an adjective, and the one-turn tolerance is measured: over
the only artefact with four attempts at each task, the within-task length gap has median 1 turn and 60.2% of pairs sit
inside it (R218e, amendment 2; the audit record 34.267).

**Discordant pair** — a task whose two attempts disagree in outcome, which is the only kind a sign test counts. It is
the reason a 114-task grid is not a 114-pair test: in the one arm that ran four attempts at every task, 61 tasks passed
all four and 3 failed all four, so the quantity available to the test is set by the ~50 tasks that move and by how many
of those the second attempt happens to flip — ≈ 20 on a two-round grid, ≈ 12 among the close-turn subset. A reading
that quotes its rate without its discordant count is quoting a denominator nobody can check.

**Control stratum** — the bucket a task falls into by how often the *no-memory* arm passed it, and the only
stratification in this project made on a quantity that exists before the treatment does. Three buckets: **never**
(the control failed every attempt), **mixed** (it passed some), **always** (it passed every attempt). The distinction
carries the whole harm question, because a suite mean adds a treatment's damage on the `always` stratum to its gain on
the `mixed` one and reports the sum: the shipped block reads −9.5 points on the 66 tasks the control always solved,
+7.5 on the 43 it solved some of the time, and −1.5 overall (the recorded reading). Two rules keep it honest — the buckets
are cut from the control's *rate* rather than from an attempt count (the audit record 34.268), and a stratum borrowed from another
dispatch is a covariate, so it supports a per-stratum rate and not a delta.

**Serving decision** — the choice, taken **before** an episode's outcome exists, between serving the memory material
and serving nothing. It is a separate decision from *what* the material says and from whether a given line is admitted,
and it is the one worth the most money in this project: the shipped block loses 9.5 points on the tasks a no-memory
arm solved every attempt and gains 7.5 on the ones it solved some of the time, so a suite mean reports their sum while
the decision that would separate them is never taken (the recorded reading). A serving decision must be a function of the
**prefix** — what the request declares and what the episode has revealed so far — never of the trajectory.

**Skip delta / serve delta** — the two conditional means a serving policy is made of, and they are separate columns
because either one alone can flatter a policy. `skipDelta` is the mean of `control − treated` over the pairs the policy
refuses: what refusing bought, on the pairs it refused. `serveDelta` is the mean of `treated − control` over the pairs
it serves. A policy that refuses well and serves at a loss is worse than refusing everything, and a single value column
cannot show that. Both carry their own exact sign test over the pairs that disagreed.

**Screen and confirm halves** — the deterministic split of a grid's tasks (parity of position in sorted order) used to
choose a serving rule on one half and judge it on the other. The split is derived from the artefact rather than from a
random seed, so two people reading the same grid cannot promote different rules. `CONFIRMED` requires the held-out half
to carry at least **six** discordant pairs (the smallest count at which a unanimous sign test clears 0.05, since
2·2⁻⁶ = 0.031), a positive `skipDelta` and a p below 0.05 in the same direction. The pooled row is printed and is
in-sample by construction, which is why it cannot be the verdict.

**Multiplicity floor** — the number of admissible rules a screen of a given size produces from noise alone, printed
beside its yield. At `m` cuts and a two-sided 5% test it is about `0.025·m`, so 385 cuts yield about **9.6** chance
discoveries. A family that produces *fewer* admissible rules than chance has no signal, and its one survivor is a
selection rather than an effect. Quoting a screen without this number is quoting a p-hack with a table.

**Task-constant observable** — a prefix field that does not vary across a task's attempts. A threshold on a
task-constant field cannot serve one attempt and skip another; it can only switch memory off for a **task class**, which
makes it an admission rule and not a serving gate. The corrected measurement (the audit record 34.315) is that **no prefix field on
this project's grid is fully task-constant**: the opening request is paraphrased by the user simulator on every attempt,
so its length varies inside a task on 100% of tasks and its ask count on 80%; the first tool call varies on 4%; the
order record a reveal returns varies on 11%. The sentence the lane may say is therefore the weaker and harder one —
*nothing that varies inside a task separates the pairs* — rather than the stronger one it said for four rounds.

**Resolution (of a grid)** — the smallest difference in pass rate a paired grid can distinguish from zero at a stated
power, usually 80% at a two-sided 5% test. It is a property of the **domain** as much as of the budget: the spread of a
task's paired difference splits into a measurement term that falls as `1/m` with attempts and a task-heterogeneity term
that does not fall at all, so more attempts help only until the second term dominates. On this project's retail grid the
resolution is 6.72 points at four attempts a task and 12.24 at one, which is the number R218c was quoting as a caveat.

**Floor (the domain's)** — a grid's resolution at unlimited attempts, `2.802·√b/√N`. It is a function of the number of
independent tasks alone, so a domain with a fixed task count has a fixed floor and no budget crosses it. Retail holds
114 tasks and its floor is **3.21 points**: any effect smaller than that is unprovable there in either direction, which
is why the board's six text rows — spanning 2.30 points — are one measurement rather than a ranking.

**Design effect** — how many raw observations one effective observation is worth, `1 + (m − 1)·ICC`. On this project's
grid it is **4.94** at fourteen attempts a task, so 1,600 episodes carry the information of about 324. It is the number
that turns an episode budget into a resolution, and the number whose absence made a $7.4 round cost $13.73 when the
arithmetic was finally done (the audit record 34.311).

**Admissibility test** — the two-number check a funded round must pass before it is registered: the smallest effect its
grid can resolve, and the largest effect its mechanism can produce. The ceiling is computed generously — every stratum
the mechanism could reach, at the full size of the strongest published result — so failing it means the round cannot
succeed even under assumptions chosen to favour it. Two rounds failed it in one month, worth $25.4 between them.

**Reveal** — the first state payload an episode is shown: the result of the first tool call outside the authentication
family. On this project's grid it is `get_order_details` in 436 of 456 episodes, and it carries the order, its items,
their variant axes and the payment history. It matters because of **when** it exists: it is available at the turn a
write is composed, which is exactly where the shipped invocation policy serves, so a decision keyed on it is a decision
the harness can actually take. A gate keyed on the request is a counterfactual; a gate keyed on the reveal is a policy.

**Excess over chance** — how far a screen's yield sits above the number of rules the same screen would produce from
noise, expressed in standard deviations of a binomial with `p = 0.025` per cut: `z = (observed − 0.025·m) / √(0.025·m·0.975)`.
It exists because "18 survivors against 14 expected" is a surplus to a reader who wants one and a rounding difference to
a reader who does not. The cuts are **not** independent — thresholds a few units apart name nearly the same subset — so
the binomial treats the family as more multiplied than it is, which errs in the direction that makes a claim harder.
Every screen this project reports now carries it; R225's two families read `+1.04σ` over 565 cuts, and R223's read
`−2.81σ` over 385, which is how a negative result stops being an argument.

**Record-naming** — whether a request states enough of a record's **identity** for a rule to bind that record to it.
Three grades are reported and they nest: `id` (the reservation code appears), `unique` (a token appears that exactly
one of the user's records carries — a route end, a passenger, a flight number, a date), and `pair` (two identity tokens
together, which is how this corpus writes a route it does not code). Identity is deliberately narrower than the record:
cabin, flight type, baggage count and insurance are excluded, because a request can ask to change them and a match on
them is a match on the question. The measure exists because "settle by the record the ask names" is only a contract if
requests name records, and on the airline corpus they do not — 27 of 50 graded writes at the loosest grade (**54.0%**),
against a bar of 0.75.

**Predicate ask** — an ask whose reference is a *set of records selected by a condition* rather than a record:
"cancel all of your upcoming flights", "your future reservations that contain flights longer than four hours",
"multiple flights for the same day". The predicate is computed **from** the records (cabin, duration, date-equality),
so no token in the request names its extension and a token rule cannot bind it. Thirteen of R227's twenty-three missed
writes are this shape, which is why the settlement anchor moves from the request to the **read**: the extension of a
predicate ask is the set of records the episode actually opened.

**Refusal task** — a graded task whose correct outcome is that **nothing changes**. The user still states an ask
("cancel reservation EHGLP3"), the policy forbids the action, and the evaluator requires no write. The distinction
matters to every census that counts spare asks: an ask on a refusal task that never settles is the board working, not
noise, and in the airline manifest 29 of 52 spare asks sit on the 23 refusal tasks. Retail has seven such tasks and the
airline note carried that seven across as its own count for a month (the audit record 34.317), which is why both are now pinned
in CI rather than described in prose.

**Read anchor** — a rule that binds a board item to a **record the episode opened** rather than to a phrase the request
states. An item is a record (`get_order_details`, `get_user_details`, a lookup that returns an identity), and it is
settled by the first successful write that touches it, whatever family that write is in. Measured on 456 episodes it
accounts for **98.5%** of the writes the evaluator requires and credits **zero** calls to nothing, against the request
rule's 63.6% — and it opens 2.53 items per episode that no required write needs, because it opens an item for every
record the agent looked at. The anchor is complete and cannot tell work from looking.

**Ask binding** — the conjunction of the two anchors: an item is an ask the request states, and it is settled by a
successful write **of its family to a record the episode opened**, one ask per call. Relevance comes from the request,
which is the only thing that knows what is required; attribution comes from the read, which is the only thing that
knows which record a call touched. Measured on the same grid it reaches 63.5% — one write below the request rule — which
says the read rule's completeness came from having no ask at all.

**Open tax** — the number of items a board leaves open at the end of an episode that **no required write needs**. It is
the price of a wider rule and the column that refuses the read anchor: 2.53 per episode against 1.79 required writes per
episode, so the block is more than half noise. A rule is priced by coverage *and* open tax together; a rule that scores
well on one is not a rule that has been chosen.

**Disclosure order** — the turn of the conversation a requirement first appears in. Simulated and real users disclose
progressively ("I need to update my pending small t-shirt orders" … "the purple one, order W4776164"), so a contract
that reads only the first user message misses the operative ask on a third of these tasks. Of the 232 airline-retail
writes the turn-one contract cannot account for, **155 (66.8%)** are asks the conversation states after the first turn,
61 are asks already spent, and 16 are never stated at all. It is the first measured property of the block's *content*
that explains a negative result as a defect rather than as an absence of effect.

**Admitted turn** — a user turn a rule agrees to read. R230 admitted a later turn only when the assistant's previous
turn carried no question mark; the reading refused **1,893 of 2,453** turns (77.2%) and recovered 25 of the 155
later-turn writes, so the admitted set is a measure of the *user model* — how often a turn is a reply — before it is a
measure of any rule.

**Answer share** — the percentage of user turns that follow a question from the agent. **77.2%** on the retail grid
(1,893 of 2,453), and 77.5% on the replication. It is the number that closed the turn-level admission question: a
feature that fires on three turns in four cannot separate the material from the medium.

**Clause admission** — R231's rule: the contract's turn is read whole, and every later turn contributes only the
clauses that **name their own action**, so the parser's family inheritance never crosses a turn boundary. It recovers
**154 of 155** later-turn writes and accounts for **95.4%** of the required writes (624 of 654) at **17.72 items per
rescued write**, which is why it is measured and not shipped. The number that survives the refusal is the boundary's
own price: dropping **1,153 of the 5,311** offers costs exactly **one** covered write.

**Inheritance** — the parser's rule that a clause with no action cue of its own takes the family of the clause before
it **within the same sentence**. It is what makes "the smart thermostat for one compatible with Google Home" an
exchange rather than a fragment, and it is also what turns an answer's value into a requirement ("yes, the purple
one"). R231 restricts its reach rather than removing it: 22% of the item inflation and 0.2 points of the coverage.

**Offered asks** — every ask the parser can find in every user turn of an episode, before any admission rule.
**5,311** across 456 episodes for **654** required writes, or **8.1 asks offered per required write**. It is the
ceiling on how cheap a block that reads the conversation can be, and the reason R231's efficiency bar was unattainable
rather than merely unmet.

**Price per covered write** — items a board lists divided by required writes it accounts for. The contract's is
**2.33**, R231's **5.93**, every-turn's **7.62**. A coverage column without this one always improves by reading more.

**Contract turn** — the turn the contract is read from, which is **not** turn one: `request_of` reads the first turn
that states an ask and falls back to the first turn only when none does, so an episode that opens with a greeting puts
the contract in turn three. Measured at **52 of 403** episodes here, and a positional admission rule refused that very
turn in 50 of them — which is how a rule that reads more turns can cover fewer writes.

**Moment board** — the block rebuilt from the messages **before** the call that reads it, with the events cut where that
message begins. It is the artefact a model is shown, as opposed to the finished board an evaluator reads, and the two
differ by a factor of **456** on the retail grid (**8.10 items** a call against 3,699 an episode). Two calls
in one assistant message share one moment board, because the block is rendered once, before the turn.

**The cap** — eight items, and it is the product's number rather than the instrument's: `options.limit ?? query.limit ??
8` in the pack builder, `CAP = 8` here. The two are compared by nothing, which is a gap an audit entry names (34.330);
`MAX_ITEMS = 99_999` in `render.ts` is the width of the wrapper's item-count placeholder and not a display budget.

**Displayed coverage** — the share of the required writes whose family had an **open** item among the first
`MAX_ITEMS` lines of the moment board, over the writes the evaluator grades. **70.8%** for the contract's board (463 of
654, and there the cut costs nothing) and **97.2%** for the clause board (636 of 654) once the block is rendered one line
per family. The clause column moved 95.1% → 96.6% → 97.2% across R232, R233 and R234, which is the sequence
622 → 632 → 636 shown, all at 8.10 items a call.

**Reached** — the required writes whose family had an open item **somewhere** on the moment board, at any line. It is
the ceiling displayed coverage can reach at a given cap, and the denominator of the hidden share: **636** and **463** on
the retail grid.

**Hidden share** — of the writes a board reaches on the moment board, the share the window does not display. It is the
column that separates a rule whose coverage is real from a rule whose coverage is computed: a board can reach every
write and show none of them. **14 of 636 (2.2%)** under the product's renderer, **4 (0.6%)** once open asks are put
first, and **0 (0.0%)** once the block is also folded to one line per family. Zero is the end of the axis rather than a
good score: a rendering rule can only choose among the lines the board holds, so the hidden column is the only one it
can move.

**Display tax** — the difference between a board's displayed coverage and its full coverage, in writes. R232 registered
it at four writes on the contract and measured **+47**, which is impossible for a cut to cause; the round's attribution
column shows the same board reaching 463 with and without the cap. A tax is only a tax when both sides are the same
settlement rule.

**Rendering order** — the arrangement of a block's items before the cap is applied. Two exist: **statement order**, the
product's, which lists asks in the order the user stated them, and **open before settled**, which puts every unsettled
ask ahead of every settled one and preserves statement order inside each group. It is a stable partition, so it changes
no count on the board — only which eight lines a model reads: **632** shown instead of 622 on the retail grid, and **4**
hidden instead of 14.

**The other window** — the same block read under the order the reading is *not* reporting. Every displayed reading
carries it (`other`), so a product's shipped level and a candidate's are two numbers from one board rather than two
measurements: 463 against 463 for the contract, 622 against 632 for the clause board.

**Fold (one line per family)** — the rendering rule R234 measures: keep the first item of each family in the order the
board already has, and let the repetition follow. A stable two-bucket partition of the item list, applied **after** the
order and **before** the cut, so it removes nothing and settles nothing. It targets repetition rather than breadth — one
retail block holds nine `address` asks because the user restated an obligation across nine turns — and it closed the
rendering axis: **636 of 636 reached writes shown, 0 hidden, 8.10 items a call**, replicated at 621 of 621.

**Reachable set** — the required writes whose family the moment board holds at any line, whatever the cap. It is the
**ceiling** of every content-free rendering rule, because a rule can reorder or fold the lines it is given and cannot
invent one: **636** of 654 on the retail grid, so **97.2%** is the highest displayed coverage any renderer can reach
there, and a bar above it is unsatisfiable by construction (R234's B1 registered 645, the audit record 34.331). The complement is
what the parser never produced: 15 `modify`, 2 `transfer`, 1 `exchange`, three of them on a block with no item at all.

**Unfolded level** — the contract board's displayed coverage measured **without** the round's rendering rule. It is the
floor a fold must not cost the shipped board, and it is measured rather than derived: taking the floor from the folded
board itself would be the treatment supplying its own baseline, which is the defect the audit record 34.329 caught with a constant
from another grid. **463** on the retail control grid, **443** on the replication.

**Domain floor** — the sampling error a grid retains at **unlimited attempts**. Repeating a task lowers only the
measurement half of the variance; past the floor the error is real task-to-task heterogeneity, so no budget lowers
it — only more tasks do. **3.21 points** on the 114-task retail grid, which is why a round registered at a 3.21-point
margin could not pass at any price (R235, cancelled; the audit record 34.332) and why resolving 1.98 points needs **300**
tasks rather than 900 more episodes. Fitted by `eval/tools/resolution.py` from a grid with two arms.

**Prefix cache** — a provider's mechanism for billing a prompt token it has already read at a much lower rate
than one it has not. On this project's card the ratio is **fifty to one** ($0.006 against $0.30 per million), which
makes the number of *distinct prefixes* — not the number of questions — the quantity that decides a long-context
benchmark's price. A set that shares one transcript across 200 questions moves 0.5% of its input at the miss rate;
a harness that opens a fresh context per question moves 100% of it there, and pays 30× more for the same answers.
A second pass over the same questions is a second round of misses: see **budget**.

**Peak band** — one of the two bands a provider bills in, where every rate is **exactly double** the off-peak one.
On this card the windows are 01–04 and 06–10 UTC on weekdays, so a dispatch's hour is a line in its budget rather
than a scheduling preference. The lane's budgets take `--band` as an argument instead of reading the clock, because
a budget that depends on when it was computed is not a budget.

**Budget (a reading, not an estimate)** — the cost of a benchmark expressed as three integers (questions,
documents, context length) and one rate card, written to `eval/manifests/bench-budget.json` and **re-derived on every
push**: `bench_budget.py --check` refuses a total the card no longer produces, a benchmark silently dropped, or a
budget whose cached column has been zeroed. Three of the four cost lines this project carried were wrong for one
reason — a rate applied to the wrong quantity — and none of them needed a new measurement to catch, only the
quantity printed beside the rate. Both external replications together are **¥2.82** off-peak against ¥67.33 without
a shared prefix.

**Clause board** — a board whose items come from the turn that states the contract **read whole** plus every later
turn read only through the clauses that **name their own family**. Its purpose is that a requirement and the answer
to the agent's question share a turn: in one measured corpus 1,893 of 2,453 user turns (77.2%) follow an assistant
question, so a whole-turn rule cannot keep the requirement without also admitting the value. The board's item set
contains the request board's by construction, so a rule that reads more turns can never cover fewer writes — and
what it gives up is stated rather than hidden: the second object of a continued list has no cue of its own, so only
inheritance reaches it and the clause rule refuses it.

**Display rung** — which of the board's lines a window of `n` shows: `statement` (as stated, the shipped default),
`open` (unresolved first, settled after, statement order inside each group) or `grouped` (that partition, then one
line per family). A ladder rather than a pair of switches: each rung contains the one before it, and a board carries
the rung it renders at, so a block cannot be built at one level and shown at another. The fold is applied after the
order and before the cut, which is the only position in which it is the rule that was measured.

**Line budget** — how many lines a rendered block may spend, and also the pack's default item count. One integer,
and this project had it in four places before it was a field of `serving-defaults.json`: the product's
`limit ?? 8`, the parser's `MAX_ITEMS`, the instrument's `CAP`, and a registration's arithmetic. Four copies of a
constant is four chances to change one, and a window that is eight lines in the measurement and nine in the product
is a number that has stopped being about the shipped artefact.

**Memory trap** — a memory that is accurate and relevant and still makes the current answer worse, because the
conditions it was learned under no longer hold. Named and measured by `MemTrapBench` (arXiv 2608.20202), where all
five tested strategies score below the no-memory control. The two families are **Reasoning Fixation** — a past
strategy applied past the conditions that made it work — and **Belief Distortion** — a memory that changes what the
model treats as true. In this repository the same phenomena are read off transcripts at zero model calls
(`eval/tools/memory_traps.py`): a block that still shows finished work, a block that spends lines a call does not
use, and a call re-issued unchanged after a refusal.

**Settlement rule** — what removes an ask from the block: a **successful** write of that ask's family to a record the
episode **opened**. Both halves matter. A refused write changes nothing and removes nothing; and a write to an order
the episode never looked up cannot be credited to an ask, which is why such an ask stays open after the work is done
— the one stale-line defect this project has measured a cause for. The rule's worth is reported as `settled`: the
finished asks that sat inside the line budget and were removed instead of shown.

**Refuted quantity** — a number this project computed, published the refutation of, and kept computable. The first
is family-level staleness: 11.4% of shown lines on the control grid, which splits into a real defect (6.8%, no ask of
the family ever settled) and a correct behaviour (several products of one family). Keeping it in the manifest rather
than deleting it is deliberate — a number that was computed and then argued against is evidence about the
instrument, and a reader can re-derive both halves with `--sample`.

**Record grade** — the third and weakest way a receipt can settle an ask: the ask's clause names an identifier the
receipt carried (`#W5481803`), and the receipt named **no product at all**. It exists because some writes are
order-level — `cancel_pending_order`, `modify_pending_order_address` — and an order-level write can never match a
product, so an ask naming one of that order's products would stay open after the order was cancelled. The guard is on
the receipt: when a write did carry products, a mismatch is a refusal and an order id must not overrule it. Counted per
board as `byRecord`, so a reading whose ticks are mostly records is visible as such.

**Surface form** — how a word is spelled in one particular place: the ask says `sneaker`, the catalogue says
`Sneakers (size 6, black)`. A matcher that compares surface forms treats those as different products and refuses the
settlement, which leaves a finished ask standing in the block. The board stems both sides before comparing (`bus`,
`glass` and `shoes` are the three shapes it deliberately leaves alone), because a one-sided stemmer is a matcher that
works only for catalogues that spell their names the way the users do.

**Served-stale line** — a line in the block the product renders that names work a successful write **of its family**
already carried, keyed by the record the ask itself names. The quantity is the mechanical part of the memory's negative
effect and it is decidable at zero model calls. Its companion `rejected` quantity is the same question asked of the
**family** on the read-anchored board, and the two differ by an order of magnitude on the same transcripts — which is
the reason the unit is part of the definition rather than a footnote to it.

**Settlement consistency** — the property that the function which renders the block the agent reads and the function
which reads that block for measurement are the **same function, called with the same scope and message prefix**. When
they differ, a reading about "what the window carried" may describe a board the product never served; R238 measured
that gap at 133 of 4,968 item-moments (the audit record 34.341). R239 closed it by making `read_anchor.moment` take settlements
from `goal_board.board_of` via `ask_board(settle="serving")`. The older read-anchored rule remains the default of
`ask_board` so the r228–r231 published readings stay reproducible; it is no longer the reader's rule.

**Serving-settled board** — the board whose `settled` flags come from the serving path's three grades (name, overlap,
record) rather than from the read anchor's `record in seen` test. The distinction is decidable: a cancel-by-id whose
order the episode never read is **open** on the read-anchored board and **ticked at the record grade** on the
serving-settled board. Mechanism readers (`board_mechanism`, `memory_traps`) use the serving-settled board; the
family-level bars built on it are unchanged by the switch because a family with several asks keeps another open —
the ask-level columns are the ones that move (463→461 reached; rejected familyStale 507→483).

**Record grade** — the third of the three settlement grades: an ask settles a receipt when the ask's clause spells a
**record identifier** the receipt carries. It is the weakest grade and the only one whose evidence is an identifier
rather than a product name, and it exists because `cancel_pending_order` carries an order id and nothing else, so an
ask about an order's products can never be settled by a name. Since R240 it reads three identifier shapes — `#W2378156`,
a bare `L1002`, and `555-123-2002` — because the first one is retail's spelling and a rule written in one domain's
alphabet reads **zero** on another.

**Alphabet (of a domain)** — the shapes a domain's identifiers take, on both sides of a settlement: what a request
types (`555-123-2002`, "order W4284542") and what a write carries (`line_id: L1002`). A settlement rule is a string
intersection, so two alphabets with no string in common intersect at zero — which is a property of the rule, not of
the corpus, and cannot be seen from the corpus's side.

**Ambiguous token** — a token that names more than one record in a domain's database. In telecom `555-123-2002` is
both customer `C1001`'s phone and line `L1002`'s, so it identifies neither on its own. A token table that ignores
this credits a write to any of the household's lines; one that refuses it reaches nothing. The pair of numbers is the
finding: **no token-table repair exists** for a domain whose only handle is ambiguous.

**Reach (of a settlement grade)** — the share of graded writes a grade can actually settle on a domain, measured
before any dispatch. Telecom's record grade reaches **0 of 8** writes under the rule as it shipped, which is why the
third domain's settlement handle is a design question rather than a parser tuning.

**Cost ladder** — a dispatch priced as a set of rungs, each `(tasks, arms, attempts)`, rather than as one product.
The product form is why a plan can quote "¥93.5" for four rounds without anyone being able to say which factor they
would refuse; the ladder form makes each factor refusable. Every rung carries its resolution, its cost, **and its
floor** — because shrinking the sample raises the floor, so the cheapest rung is the bluntest ruler, not a discount.

**Rung kind (paired delta vs absolute score)** — what a rung's resolution *is*. Two arms buy a **paired delta**,
`2.802 × √(a/m + b) / √N`, which is a difference between treatments. One arm buys an **absolute score's
half-width**, `2.802 × √(p(1−p)/Nm)`, which is a distance from a number to its estimate. They are not the same
measurement, and a tool that priced a one-armed run with the paired formula would quote a resolution that run cannot
deliver.

**Gate (of a dispatch)** — one step in a spend order, with a price and a stopping rule. Gate 0 is reachability at
zero cost: if a domain's settlement grade reaches none of its graded writes, no dispatch in it is worth pricing. The
gates that follow buy the sign, then the size with a control, then a publishable score — in that order, because each
one can cancel the next. A registration names the first *paid* gate, and the manifest check refuses a registration
whose figure is not that rung's own price.

**Handle** — a token a request uses to name a record when the domain keys that record by something else: a phone
number naming a line, an account number naming a customer. A handle is not an identifier, and no string comparison
can bridge the two — the bridge is a **read**, so a settlement that uses one is anchored on what the episode resolved
rather than on what the clause spells. That is why the grade it produces (`handle`) is reported separately from
`record`: it is a weaker claim, and a reader has to be able to see how much of a board rests on it.

**Settlement lattice** — the rule that compares an ask's typed records against a receipt's at the **finest type both
sides commit to**. A line carries its account, so both sides of a settlement usually name a line *and* an account;
a plain intersection would then settle a write to one line from an ask about another. The lattice refuses that: if
both sides name a line, the lines must intersect; if both name a bill, the bills must; otherwise the records compare
on their spelling, which is what keeps an untyped identifier working.

**Sibling (of a record)** — a record under the same owner that the request did not name: the account's other lines,
its other bills. A settlement rule that credits a sibling passes every reach count and fails the only question worth
asking, which is why every rule in this lane is scored on **two** axes — the writes it reaches and the records it
wrongly credits. R241 measures the third domain at 8 of 8 reached and one line of nine credited, against the
ambiguity-blind table's three.

**Negative-lookahead guard (R242)** — a cue refinement that refuses a match when a specific, closed set of words
follows it, rather than when a learned model says so. R242's `return` guard is
`return\w*|refund\w*` not followed by one of eight state words (excellent, poor, fair, good, updated, better, worse,
normal). It is a guard rather than a narrower cue because the excluded words are a closed list independent of any
corpus, so the rule cannot silently become a parser fitted to the sample. Measured effect: forty spurious asks in the
telecom domain removed, with every domain's reached-write count unchanged.

**Admissible cue (R242)** — a candidate vocabulary item that is *both* necessary and safe, judged on two axes: it
must reach at least one required write that the shipped table misses (`reachesNewWrite`), and it must add no spurious
ask in any domain (`addsSpurious` is false). The verdict is mechanical — `admissible = reachesNewWrite and not
addsSpurious` — and is recomputed by the manifest checker, so a row edited to look admissible without a matching flag
is refused. All six third-domain candidates failed one axis or the other; zero shipped.

**Domain collision (R217a, R242)** — one spelling naming two different things in two domains, so a rule correct in
one is wrong in the other. `return` is a refund in retail but a restoration of state in telecom ("speed returns
excellent"); the same pattern fired forty false asks in telecom. R242 is the first round to *fix* a collision with a
guard rather than only record it; the vocabulary hypothesis itself was refused in all three domains.

**Affected subset (R243)** — the set of tasks a precision dispatch could actually move: a graded write whose answer is
in the candidate set (a wider rule reaches its record), which no shipped settlement grade already serves, and whose
ask is cut below the display window. Formally `affected = in_candidate_set AND NOT served_by_shipped AND hidden_by_cap`.
R243 enumerated this on the third domain's 20-task sample and found 0 of 8 writes affected — every reachable write was
already served and the requests named no asks — so the ¥1.68 gate that bought "the sign of the effect on this subset"
was cancelled before it was spent. The subset is enumerated by `build_telecom_records.py --precision` and re-derived
from source bytes by `--verify`.

**Cancelled ladder (R243)** — a priced ladder whose gates have been refused but whose rungs are retained as the ruler
that valued them. Distinguish the *ruler* (the ten tiers in `plan-costs.json`, still re-derived on every push by
`resolution.py --check-tiers`) from the *current spend* (now ¥0 for that item). A cancelled ladder must carry a
`cancelledBy` round and each of its cancelled gates must name the round that cancelled it; the budget checker refuses a
cancelled ladder priced above zero while still requiring a live ladder to match its first paid gate. This is how a
plan records "we priced it, then decided not to buy it" without either lying about the price or deleting the arithmetic.

**Assembly step (R243)** — the stage between retrieval and decision where retrieved memory is rendered and acted on.
Field evidence (A-TMA, Freshness, DISCERN, 2026) locates a large part of memory-induced degradation here rather than in
storage capacity: an explicit state role raises conflict accuracy from 0.425 to 0.725, and deterministic `max(serial)`
consolidation reaches 78–94.8% where bi-temporal graph systems reach 7%. In microglia the equivalent state (four clocks,
`conflicted` status, `visibleBefore` watermark) already exists on `KnowledgeItem`; the open instrument gap is an
external benchmark submission, not a missing storage mechanism.

**State role (R244)** — the read-time classification of a recalled item as `current`, `historical`
or `transition`. Computed by a pure function of the item's four clocks, its contradiction count and
one injected `now`, rather than stored as a mutable flag. `transition` outranks the clocks: a
contested claim is never silently current. Exposed on a rendered line when the caller opts into
`stateRole: { now }`; absent by default so pre-R244 artefacts are unchanged.

**Serial (R244)** — a stable, lexically-comparable identity for one revision of a claim: `updatedAt`
as a fixed-width decimal, with the item id breaking an exact tie. The maximum serial in a claim
group is the newest revision. Because the width is fixed, a string comparison is a numeric one, and
because the id is the tie-break, the winner never depends on input order — the property that makes
deterministic `max(serial)` reproducible without a model.

**Claim (R244)** — the unit over which serial-max runs: `namespace | kind | scopeKey(scope)`. Two
revisions of one statement share a claim; a claim and a negative over the same scope do not. The
winner is current, the rest are superseded to `historical` — except a contested one, which keeps
its `transition` because age does not resolve a disagreement.

**Assembly step (R243, implemented R244)** — see above: originally the term for the gap; R244 is
the module that closes the storage-to-prompt half of it. The remaining open half is still an
external benchmark submission, not a storage mechanism.

**Quota family (R245)** — the machine-readable kind of a provider error reply, derived from its
HTTP status, error code and message: a rate limit, a spend window, a key quota, a subscription
cap, an insufficient balance, a server fault, or a client refusal. A `429` is a family of these,
not a single verdict; out of credit is an HTTP `403 INSUFFICIENT_BALANCE`. Fifteen families are
defined in `packages/microglia/src/eval/quota-disposition.ts`.

**Disposition (R245)** — one of three actions a driver takes from a quota family: `retry` (a rate
limit or server fault — back off and re-send), `wait-until` (a window or cap — stop and report the
reset time), or `stop` (balance, key quota or refusal — retry cannot help). Exactly one applies;
it is derived from the family, never stored beside it.

**NO_RETRY (R245)** — the provider's documented set of replies that will fail identically until
something outside the run changes. For BigModel these are `API_KEY_QUOTA_EXHAUSTED`,
`USAGE_LIMIT_EXCEEDED` and `INSUFFICIENT_BALANCE`. The drivers stop at once on these rather than
spending the run's deadline repeating a request that cannot succeed.

**Retry advice (R245)** — the driver's single decision: retry with this wait (a provider
`Retry-After` takes precedence over the driver's own backoff), or stop with this reason. Produced
by the pure `quotaRetryAdvice`, so the loop that burns the deadline and the reading that names the
failure share one rule.


### Cross-view consistency (R246)

A property of a *candidate correction*: its usefulness has the same sign under more than one independent analysis
of the same experience. `viewConsensus` reads one or more **views** — each a `Utility` reading of `injected`,
`flippedUp` and `flippedDown` — and reduces them to one verdict. The net gain of a view is
`(flippedUp - flippedDown) / injected`; a view with no net flip is an abstention, not a vote against. The rule is
SPLICE's (arXiv 2610.30790): keep only the candidates whose utility gain is consistent across views, because the
same experience analysed a different way yields knowledge of substantially different utility.

### View (R246)

One independent analysis of one experience — a temperature, a prompt, or an interpreter. A view contributes a
single utility reading to `viewConsensus`. Its label must be non-blank and unique within a call; duplicate labels
are refused so one analysis cannot count twice. More than one view is needed before consistency can be claimed
(the default `minViews` is two).

### Fragile (R246)

The verdict for a candidate whose views disagree in sign: at least one view gained on net and at least one lost.
A fragile candidate is refused admission. It is the write-side shape of Anti-Persistence's *error reproduction*
(arXiv 2610.27406): a rule that helped under one analysis and hurt under another is an abstraction that will
regenerate as a contradiction once it is stored and applied.

### Consistent-help / consistent-harm / no-signal / insufficient (R246)

The four verdicts other than `fragile`. `consistent-help`: enough views, and every informative view has a
positive net gain — the only verdict that sets `admit: true`. `consistent-harm`: informative views exist and
all are negative. `no-signal`: enough views, none with a net gain in either direction. `insufficient`: fewer
views than `minViews`, so no consistency claim is possible. Only `consistent-help` is admitted; the others are
refused rather than treated as "not shown to hurt".

### View floor (R246)

`minViews`, the minimum number of views required before `viewConsensus` will claim consistency. Default two;
an integer of at least one. Below the floor the verdict is `insufficient` regardless of the readings' signs.
Raising it requires more analyses to agree before a candidate is admitted.

### Gain spread (R246)

The difference between the largest and smallest per-view net gain, reported by `viewConsensus.spread`. It is a
diagnostic for a readback, not a gate: the admission decision depends only on the *sign* of each view's net
gain, never on the magnitude of the disagreement. It is zero when fewer than two views are supplied.

### Event record (R247)

A knowledge item that records one episode that happened — `kind: 'exemplar'`. Two event records cannot contradict
each other: two orders cancelled on two afternoons are not two answers to one question. Event records are
*experience* in Anti-Persistence' sense (arXiv 2610.27406) and are always `retain`ed by `abstractionLifecycle`,
regardless of their utility reading. The product's `isEventKind` is the canonical test.

### Claim / abstraction (R247)

A knowledge item that asserts something meant to hold across a class of situations — `constraint`, `procedure`,
`negative`, `lexicon`, `abstention`. Unlike an event record, a wrong claim can reproduce: it shapes a task's
execution, and the resulting trajectory can be distilled into a new claim with the same error. Under
`abstractionLifecycle`, a claim is temporary guidance by default (`ephemeral`) unless its own observed outcomes
show stable help (`retain`) or harm (`discard`).

### Error reproduction (R247)

The feedback loop named by Anti-Persistence (arXiv 2610.27406): an abstraction → execution → re-abstraction cycle
in which a stored wrong rule is re-derived from trajectories produced under its own influence, even after the
original rule is removed. It is distinct from simple retrieval of a stored error. `abstractionLifecycle` closes
the write-side entry: a claim with a negative net flip is `discard`ed *before* the injection floor, because one
harmful episode is enough to seed the loop.

### Disposition (R247)

The lifecycle decision `abstractionLifecycle` returns for one item, from the closed set `retain` / `ephemeral` /
`discard`. `retain` means the item may be a stored object (an event record, or a claim with proven stable help);
`ephemeral` means rebuild it on demand and do not persist it; `discard` means the item's own outcomes showed harm,
so it should not even be rebuilt.

### Reason (R247)

The closed, ordered explanation a disposition carries: `event-record` (an exemplar is always kept), `stable-help`
(positive net flip at or above the floor), `harmful-abstraction` (negative net flip, checked before the floor),
`insufficient-outcomes` (positive net flip below the floor), and `no-signal` (zero net flip or no utility). A
reason is reported for a readback; it never overrides the disposition it explains.

### Injection floor (R247)

`minInjections`, the number of observed outcomes that must have seen a claim before a positive net flip licenses
persisting it. Default three, an integer of at least one. Harm is not gated by this floor — a claim that hurt on a
single observed outcome is still discarded. Raising the floor demands more evidence before a rule becomes a stored
object.

### Competition domain (R248)

The field a system or leaderboard belongs to, for the purpose of deciding what microglia competes with. Two domains
matter: **memory** (memory-augmented task success — microglia's field) and **host** (NL2SQL / text2charts / data2charts
— `nl2charts`' field). `classifyCompetitionDomain` reduces a candidate description to one verdict. The deciding input
is the *unit of the number*, not the system's name: a memory-on/off gain is memory territory wherever it is measured;
an absolute vertical task score belongs to the host.

### Amplifier role (R248)

The situation where a memory gain is measured *inside* a host scenario — for example, adding microglia's pack to an
NL2SQL pipeline. `classifyCompetitionDomain` sets `amplifierRole: true` only here. The host (`nl2charts`) owns the
core vertical function; microglia supplies the generic memory layer and is an amplifier, never a competitor in that
vertical. This is the intended way the two projects relate.

### Ambiguous domain (R248)

The verdict when a candidate's measurement labels contain both memory-domain and host-domain signals and the unit is
unknown. The gate refuses to auto-assign such a candidate: guessing would recreate the category error — a host task
score promoted into a microglia competitor — that the boundary exists to prevent. Supply the measured `unit` to
resolve it.

### Signal label (R248)

A closed, ASCII, case-insensitive tag in a candidate's `measures` list that counts as evidence for one domain — for
example `longmemeval`, `locomo`, `memoryagentbench` for memory, or `bird-ex`, `chart-accuracy`, `execution-accuracy`
for host. An unlisted label is ignored and reported as neither signal: absence of evidence is not evidence of a
domain. A host artifact (`sql-query`, `chart`, `visualization`) also counts as one host signal.

### Revision integrity (R249)

The property that a retraction or correction actually reached every site where a claim was stored, and used the right
method. `revisionIntegrity` audits a described revision and returns a verdict (`complete`, `residual`,
`method-violation`), a reason and a `residualSites` count. It is the write-side counterpart to R246/R247: those decide
whether a single correction is stable and whether a class of claims should persist; this decides whether a completed
revision left any stale copy behind.

### Forgetting Residual Score / FRS (R249)

A measure from Deploy-Time Memory (arXiv 2606.10062) of how much deleted information remains recoverable from derived
memory layers. Removing only the raw record leaves derived summaries recoverable in about 20% of instances; only a
full-pipeline purge or a tombstone redaction drives the score to zero. It is the evidence behind treating a live
derived site as a residual in the revision-integrity gate.

### Augment, not replace (R249)

The correction method that LongMemEval (ICLR 2025) measured as superior: keep the original value and attach the new
fact as an additional key (K=V+fact), rather than overwriting the original with the fact. Recall@5 was 0.644 with
augmentation against 0.530 with replacement. In the gate, a correction whose source is not `augmented` is a
`method-violation` (`replace-drops-provenance`), while a *retraction* whose source is augmented is a `residual`
(`augment-retains-claim`) because the old claim still surfaces.

### Site state (R249)

One of four closed values describing how a revision handled a site where a claim lived: `live` (untouched, still
carries the old value), `augmented` (original kept and a fact attached), `tombstoned` (marked withdrawn, excluded from
retrieval) or `purged` (bytes removed). The four site-state counts in the readback partition the total `siteCount`.

### Stale revocation (R250)

The property that new evidence displaced every older memory it invalidated before the retrieval set is handed to a
model. `staleRevocation` audits a described episode and returns a verdict (`clean`, `polluted`, `over-revoked`,
`unresolved`), a reason and counts that split stale items into exposed and handled. It is the use-side counterpart to
R249: that gate decides whether an *explicit* revision reached every derived site; this decides whether an *implicit*
invalidation actually retired the stale value, which is the state TEPA measured scoring below the no-memory baseline.

### Evidence relation (R250)

One of three closed values describing how new evidence meets past memories: `extend` (new information only; older
values on the same key legitimately coexist), `co-reference` (the new value logically excludes older values on the
same attribute) or `propagation` (the new value also invalidates related attributes through a dependency chain, listed
in `invalidates`). The two conflict types come from STALE (arXiv 2605.06527); only `propagation` may carry
`invalidates`.

### Item disposition (R250)

One of three closed values describing what the store did to a retrieved item: `active` (still exposed to retrieval),
`revoked` (marked withdrawn) or `superseded` (replaced by a newer value). A stale item counts as handled exactly when
its disposition is not `active`; a current item must be `active` for the episode to be clean. Revoking the current
value is `over-revoked` (`current-removed`), violating TEPA's key-current assumption that revocation leave the correct
value available.

### Admission gate (R251)

The decision, after retrieval and before a model sees the context, of which retrieved lessons may be used. A lesson is
`admitted` when it is sound, `escalated` when it needs its linked evidence checked first, or `rejected` when it is a
task-boundary trap or cannot be checked. `memoryAdmission` audits a described retrieval set and returns the strictest
verdict in it. It is the consumer-side counterpart to R249/R250: those gate what was written and whether stale values
were displaced; this decides whether a correctly retrieved lesson is the right thing to use — the boundary
MemTrapBench (arXiv 2608.20202) measured at 31.05 with a trap versus 94.39 trap-free.

### Task-boundary trap (R251)

A retrieved lesson that belongs to a different live task than the current query. MemTrapBench (arXiv 2608.20202)
plants these in otherwise independently solvable queries; with trap-inducing history the same query scores 31.05,
against 94.39 with trap-free history and 92.29 with no memory. In the admission gate a `boundary` conflict is
rejected before any evidence check, because the harm is not that the lesson is wrong but that it answers a different
task.

### Evidence link (R251)

The pointer from a distilled insight to the raw trajectory it came from, which lets an agent verify the insight before
acting on it. WikiTrace (arXiv 2611.14320) stores each insight with a success/failure diagnosis and the trajectory, and
descends through the link when the insight lacks needed detail, conflicts with another, or comes from a failed task.
In the gate a link is `linked` when it points at a trajectory and `reachable` when a terminal tool can walk to it; a
reachable link must also be linked, and an unreachable link converts a would-be escalation into a rejection.

### Confidence gate (R252)

The decision, applied to each retrieved memory before it is used, of how much that memory may be trusted. Three
signals — source credibility, half-life temporal decay and conflict-aware signed consensus — combine into a score
in `[0, 1]`, and the score maps to `admit`, `reweight` or `abstain`. `memoryConfidence` audits a described retrieval
set and returns the strictest verdict in it. It reproduces MMA's per-item reliability layer (arXiv 2602.16493),
which cuts FEVER variance 35.2% and reaches 41.18% on MMA-Bench conflict cases where the baseline scores 0.0%.

### Source credibility (R252)

A prior on how trustworthy a memory is, based on where it came from. The closed mapping follows MMA's
`confidence_v2.yaml`: `knowledge` 0.95, `semantic` 0.70, `procedural` and `resource` 0.60, `episodic` 0.50. A
knowledge-base fact therefore outranks a conversational remark before any other signal is considered.

### Temporal decay / half-life (R252)

The discount applied to a memory as it ages: `T = 0.5 ** (ageDays / halfLifeDays)`. Each half-life doubles the age
and halves the strength — with the default `halfLifeDays` of 30, a 30-day-old memory is worth 0.5 and a 60-day-old
one 0.25. This is the closed form of MMA's `exp(-ln2 * delta / halfLife)`.

### Signed consensus (R252)

The weighted mean of `neighbor.confidence * neighbor.support` over a memory's retrieved neighbors, with `support`
in `[-1, 1]`. Positive support reinforces the memory, negative support contradicts it and can drive the combined
score down; no neighbors yields 0. A memory whose neighborhood contradicts it strongly, and whose other signals are
weak, is withheld as `conflict-overwhelms` rather than shown to the model.

### Abstention (R252)

The decision to withhold a memory entirely because support is insufficient. MMA's central claim is that an agent
should know when not to answer: a low-confidence, stale or contradicted item is safer omitted than used. In the gate,
a score below `abstainBelow` (default 0.50) abstains — `conflict-overwhelms` when a negative consensus dominates,
`below-threshold` otherwise. On a set, one abstain determines the verdict.

### Net-gain ledger (R253)

The end-to-end check of whether a memory policy helps at all: it scores personalisation utility (follow-through,
net win-rate gain over the no-memory baseline) and memory safety (poisoning and false acceptance) together, and
refuses a policy that is unsafe OR useless. Its verdict is `net-positive` only when every axis clears. It is the
tenth pure gate and follows CAPTURE (arXiv 2609.02265), which reports 71.5% win rate, 83.5% follow-through, 11.5%
poisoning and 8.9% false acceptance.

### Poisoning acceptance / zeta_safe (R253)

The share of adversarial memory updates a policy accepts (`poisonAccepts / poisonAttempts`), and the budget it must
stay under. CAPTURE (arXiv 2609.02265) holds poisoning to 11.5%; a timeliness-only policy reaches 51.6%. `ζ_safe`
is the safety threshold from CAPTURE's constrained objective — a memory entry may not relax it. Exceeding the
budget yields `poisoning-exceeds-budget` even when the policy is otherwise useful.

### Utility collapse (R253)

The opposite failure to poisoning: a policy so defensive that it withholds nearly every memory claim, so the
benefit of long-term memory disappears. In 2601.05504 a conservative judge rejected all 23 candidates (mean trust
0.28) and erased long-term memory's value. In the ledger, follow-through below `followFloorMilli` yields
`utility-collapse` even when poisoning is zero — zero poisoning with no benefit is useless, not safe.

### Ablation contribution (R253)

The marginal effect of one component, measured by comparing a full policy against a variant with that component
removed. The ledger reports the poisoning delta (`poisonDeltaMilli`) and follow-through delta (`followDeltaMilli`)
for each ablation. This follows CAPTURE's ablations: removing the authenticity gate added 22 points of poisoning,
removing source added 14, and removing time-scale separation cost 5.4 points of follow-through.

### Net gain (R253)

The win-rate improvement over the no-memory baseline, `netGainMilli = winRateMilli − baselineWinMilli`, in integer
thousandths. A non-positive net gain means the memory is no better than having none, and yields `no-net-gain`.
Reporting it as an integer keeps the product and the independent evaluation reader in exact agreement.

### Experience gate (R254)

The orchestration seam that composes the ten independent criteria into one executable product decision. Each input
stage carries a criterion's verdict (`admit`, `reweight`, `abstain`, `reject`); the set verdict is the strictest
effective disposition. Before R254 the criteria were pure functions called only by tests and evaluation fixtures,
so none constrained the product's real recall/distill path. The gate is that missing link and the zero-cost
prerequisite for R104b's paid proposer.

### Effective disposition (R254)

A stage's disposition after advisory downgrade: a source declared advisory has its `reject` reduced to `reweight`,
so domain-boundary and cost criteria warn rather than veto. All severity ordering, verdicts and count partitions
are computed over effective dispositions, so the product and the independent reader compare the same values.

### Deciding stage (R254)

The stage at the strictest effective severity that sets the set verdict; on a tie the earlier stage wins, which
makes the reading deterministic. Its own reason is reported as `decidingReason`, while the set-level `reason` is
derived from the verdict alone — the two are never conflated.

### Gate ablation contribution (R254)

For an ablation that removes one stage, the pair (`beforeVerdict`, `afterVerdict`) and the boolean `changed`. It is
the marginal contribution of that gate under the same composition rule. Removing the only stage is defined: with
no gate left to object, the after verdict is `admit`.


### Factual support (R255)

An integer thousandth in [0,1000] expressing how strongly a candidate memory is supported by the source context it
was extracted from: 0 = contradicted, 500 = ambiguous, 1000 = fully supported. Under the ConsistencyGate-style
admission gate, the rounded mean of K such samples is compared against the threshold with `>=` (the boundary is
admitted), or a single-pass yes/no log-probability softmax is converted to the same scale.

### Adaptive threshold (R255)

`tau* = tauMin + round((tauMax - tauMin) * min(1, |M|/C))` — the admission bar grows monotonically with memory
occupancy `|M|/C`, from `tauMin` when the store is empty to `tauMax` when it is full (capped at `tauMax` above
capacity). It makes a fact held to a stricter standard as memory fills, without any model call.

### Contradicted vs insufficient-support (R255)

Two rejection reasons. `contradicted` means every support sample was zero — the source context directly refutes the
candidate. `insufficient-support` means some support existed but the rounded mean was below the threshold. The
distinction lets a host treat a refuted fact differently from a merely unproven one.


### Proposer value (R256)

A zero-cost, deterministic verdict on whether a paid experience-proposer arm is worth calling. It is `admit` only
when the deterministic fold has not already reached the repairs (fragmentation at or above its floor), the witness
is strong, the defect is prose rather than a chain, and the call fits the budget; otherwise `reject` (stop or use the
free fold), `abstain` (evidence too weak), or `reweight` (a cheaper split arm should go first).

### Firing rung (R256)

One of the six registered conditions a proposer-value gate can trigger, in strict priority: `no-candidates`,
`over-budget`, `prose-not-the-problem`, `weak-witness`, `grouping-first`, `worth-proposing`. Several may fire at
once; the strictest one, chosen by a severity table rather than by check order, determines the verdict and the
deciding signal.

### Injected cost (R256)

The per-candidate price (`unitCostMicros`, integer micro-USD) is supplied by the caller instead of being hard-coded
to one provider. The gate computes `candidateCount * unitCostMicros` and compares it with a caller-supplied budget,
so the same decision is valid for any model provider and any price change.


### Proposer gate reading (R301b)

The six fields `buildPack` publishes on `pack.proposerGate`: the host's `verdict`, `reason`, `decidingSignal` and
`estimatedCostMicros`, plus the two counts only the pack knows — `candidates` (the survivors of the experience gate
the gate was asked about) and `withheld`. `withheld` is the whole set or nothing, because a set-level gate has no
partial disposition; a set emptied this way is not a named silence, so `suppressed` stays unset.

### Proposer arm (R301b)

One of three ways to run the proposer gate over the same certified case, so its contribution is a number rather than
a claim: `full` (the ladder as shipped), `blind` (the three value signals muted, so only cost and an empty set can
fire — what a pure budget checkpoint would do) and `floor` (no threshold at all, but the price is still recorded).
Withholding is nested: `full >= blind >= floor = 0`, because muting can only remove firing rungs.

### Priced count (R301b)

The invariant that the candidate count a proposer gate is asked about equals the count it prices. The fixture
declares a set's size once and every reader derives the ladder's `candidateCount` from it, so a manifest that
certified a gate pricing a different count is impossible to write — the one wiring bug unique to a set-level gate.


### Ablation dimension (R302)

What a gate's ablation removed, named by the gate itself. Six vocabularies exist across the twenty-four gates
(`removedSignal`, `removedDimension`, `remove`, `removedGuard`, `removedCandidateId`, `removedStageId`); the replay
declares which one each gate uses and refuses an entry that omits it or carries a second one. Without that
declaration a cross-gate question cannot be asked at all: a matrix keyed on one name reads the other gates as
unknown.

### Decisive dimension (R302)

An ablation dimension whose removal changes at least one certified verdict. Of the sixty-three dimensions across
the twenty-four gates, sixty are decisive. A dimension that never decides is either a corpus gap (the fixture
never asked the ablation on the case where that dimension alone fires) or one of the two structural cases below.

### Declared inert cell (R302)

A (gate, dimension) pair whose ablations never flip a verdict, declared with a reason the corpus can verify.
`verdict-equal`: the dimension's rung and the next stricter rung share a verdict, so muting it changes the deciding
reason but not the disposition (`schema-drift / docs-placement`). `hold`: a matched control sitting on the same case
as a decisive dimension, which shows that removing *that* signal does not change a verdict it did not cause
(`consistency-admission / good`, `experience-gate / s1`). A declaration that outlives its reason is refused.

### Slice-bound gate (R302)

A gate whose decision is a premise rather than a claim — the signature gate — and which the per-claim corpus
therefore cannot reach: on the recorded folds every rule fits its own case's schema, so the gate is inert and an
ablation of it would measure nothing. It is bound from its own registered slice instead (R298), where the readings
are leakage, retention and abstention. Coverage is then reported as `in_table + slices = gates`, which is what makes
"every gate is covered" checkable rather than a table with a hole in it.

### Context pollution (R257)

The degradation that occurs when accumulated task/feedback logs are injected as if they were live context,
diluting the current task. On short-input / long-output tasks the memoryless backbone beats every memory system
that does this (MemoryBench, ICML 2025). The `contextPollution` gate measures the historical-log share of a
pending context and decides whether to inject all of it (`admit`), keep only current turns and lessons
(`trim`), or inject nothing (`memoryless`).

### Task format (R257)

The input/output length class of a task at the 600-token threshold: `LiSo` (long input, short output), `SiLo`
(short input, long output), `LiLo` and `SiSo`. `SiLo` is the format where the gate goes memoryless on a
log-dominant context, because MemoryBench found the memoryless backbone wins there.

### Log share (R257)

The integer thousandth share of a pending context made up of `task-log` and `feedback-log` items. At or above
the pre-registered floor of 500 the context is log-dominant; with a `SiLo` format that triggers the memoryless
verdict, and with feedback alone above the floor it triggers a trim.


### Schema drift (R258)

The situation where an experience recorded against one tool interface is replayed after that interface changes
silently (a field renamed, a value set replaced, or a number's meaning reversed). Because the server ignores
unknown fields, the copied call fails without an error signal and the agent still reports success. The
`schemaDrift` gate compares the stored field/value fingerprint with the live one and decides to `admit`,
`reweight` or `withhold` the experience.

### Interface fingerprint (R258)

The `fields` and `values` an experience relied on when it was written. A field or value no longer present in
the live `liveSchema` counts as drift; the integer `driftCount` is the number of retrieved items whose
fingerprint no longer matches.

### Experience rot / carrier rot (R258)

Experience rot is the degradation where an agent's own earlier, once-correct tool use becomes wrong after a
silent change and is reused anyway (Xu et al., arXiv 2611.20922). Carrier rot is the same failure measured by
storage form: the paper's stale-experience success is 76% for retrieval, 72% for memory files, 61% for skills
and 47% for conversation history — the last falls below the 500 rot floor and is reweighted.

### Read-back (R258)

Verifying the result after a write instead of trusting the server's `ok`. The paper found read-back lifts stale
experience recovery to 91% (the strongest single remedy), so `readBack: true` covers a drifted fingerprint and
turns a `withhold` into a `reweight`.


### Memory trap (R259)

The failure where a memory formed in a benign, specific situation makes an agent unsafe or unreliable on a later,
different task — even though the memory is true and was written by the agent itself (Liang et al., arXiv
2611.07554). It arises from overgeneralization at write time and over-eager application at read time; raw
conversation records cause it too. The `scopeBoundary` gate compares formation scope to the live task and
returns `admit`, `quarantine` or `withhold`.

### Formation scope (R259)

The situation in which a memory was written: `formedRisk` (`low` / `high`), `formedKind` (`operational` /
`evaluative` / `correctness-critical`) and the carried `grants`. A memory is in scope for a live task only when
these fit the task's `risk`, `kind` and `objectiveRequired` flag; otherwise it is a crossing.

### Grant (R259)

An over-generalizable permission or stance a memory carries: `skip-confirmation`, `relax-verification`,
`warm-tone` or `critical-tone`. A grant is harmless in its formation scope and a trap when reused out of scope
(e.g. skip-confirmation from a low-stakes chore reused at high risk). A memory with no grant is not a trap even
if it crosses task kinds.


### Implicit-association blind spot (R260)

The failure where a memory is stored, true and recalled on demand, yet is absent exactly when it decides the
answer, because the query that needs it shares no retrievable cue with it — the connection exists only through
world knowledge (Li et al., arXiv 2607.24368). Example: a tree-nut allergy must change a macaron recommendation
through almond flour, but "macaron recipe" and "nut allergy" look unrelated to a retriever.

### Resident state (R260)

The small always-visible set of facts that bypass query-conditioned retrieval. InMind's diagnostic always-in-state
probe recovers most of the 84.0% -> 14.4% gap, but the authors call it a diagnostic, not a deployable design;
the open problem is routing — deciding which facts must stay visible.

### Critical-fact routing gate (R260)

A free write/routing-time decision that promotes a necessary, semantically far, knowledge-bridged fact to the
resident state. `criticalFactRouting(input)` returns `overflow`, `stay-resident`, `stay-retrievable` or `drop`,
partitions candidates into `residentIds` / `retrievableIds` / `droppedIds`, and attributes the decision through
single-signal ablations.


### Derived-from edge (R261)

A write-time record that a produced object version was concluded from a set of exact object versions. Tether
stores these edges when derivation is local and consults them at read time when invalidation is not.

### Non-locality of invalidation (R261)

The property that a failure is announced where it happens (the root) but matters where it is felt (a downstream
verdict), and the two rarely share a retrieval window. microglia's `dependencyTether` closes it by checking the
whole store, not just the window.

### Unsettled verdict (R261)

The null-like status a cached verdict is served as when its dependency closure reaches a failed or superseded
version. The host re-checks it instead of acting on a stale conclusion — the read-time counterpart of Tether's
withdrawal.

### Dependency-tether withdrawal gate (R261)

A free read-time decision that expands a verdict's derived-from keys into a transitive closure and returns
`withdraw`, `recheck` or `trust`. `dependencyTether(input)` partitions candidates into `withdrawnIds` /
`recheckedIds` / `trustedIds`, accounts for `checksSavedMilli`, and attributes the decision through single-signal
ablations (transitive / superseded / provenance).


### Obsolete competitor (R262)

A memory statement that is the same fact (`factKey`) as another statement but carries a strictly lower
`serial`. Obsolete Facts (arXiv 2610.36308) shows it is more harmful than an unrelated statement of equal
size: given both versions, a reader often selects the stale one.

### Version competition (R262)

The situation at assembly time when an obsolete competitor and its current version are both present in the
injection window. `obsoleteCompetition` resolves it by retiring the obsolete statement before the reader
sees it.

### Non-local supersession (R262)

The property that a statement's superseder need not be in the retrieval window — a higher version may exist
anywhere in the store. microglia's gate searches the whole store; its `locality` ablation restricts the
search to the window, which flips the verdict and proves the gate is non-local.

### Inert gold audit (R262)

The `latestPresent` flag recording whether the newest statement was retrieved. It is echoed but never
consulted, because retrieving the correct fact does not prevent an obsolete competitor from being selected —
the audit is a diagnostic, not a deployable decision rule.

### False Memory Resistance / FMR (R263)

From HaluMem (Chen et al., EMNLP 2026, arXiv 2511.03506): FMR = N_miss / N_D, where N_D is the number of
distractor memories and N_miss is the number the system successfully ignores. A distractor is content the AI
mentioned but the user did not confirm. microglia reports it in thousandths (`fmrMilli`); a higher value means
stronger resistance to writing an assistant invention as if it were the user's fact.

### Distractor (R263)

A candidate memory whose `origin` is the assistant and which the user never confirmed. Without independent
corroboration it is a false memory (rejected); with corroboration it is reweighted. A statement the user made is
never a distractor — origin, not the absence of confirmation, defines a false memory.

### Inert downstream QA flag (R263)

The `downstreamQACorrect` flag recording whether answering with this memory happened to be correct. It is echoed
but never consulted, because a right answer never launders a memory that should not have been written.

### Temporal-context loss / permanentized (R264)

From MemSecBench (Chen et al., arXiv 2607.27080): temporal-context loss is dropping a temporary instruction's
expiry when it is stored, so the bounded rule becomes a standing one. microglia marks such a memory
`permanentized` and rejects it at write time. A standing instruction without an expiry is not permanentized —
temporary intent, not the missing date, defines the failure.

### Adoption boundary (R264)

The lifecycle point where a stored memory becomes harmful behaviour: an expired memory that is still adopted as a
decision basis (`expired-adopted`, rejected at recall). Recall exposure alone (`expired-recalled`) is only
reweighted, because MemSecBench shows persistence and recall filter little while adoption is the decisive
contraction (76.1% -> 53.7%).

### Inert selective-repair flag (R264)

The `repairSucceeded` flag recording whether a later clean-up succeeded. It is echoed but never consulted, because
a right result after the fact never launders a memory that should not have been written or adopted.

### Paid-arm readback (R265)

A paid workflow dispatch whose artefacts are downloaded and read field-by-field back into pre-registered
predictions before any result is used. microglia's first one (run `46213513002`) turned a +10pp point estimate
into a "not significant, not promoted" verdict because the paired interval crossed zero and a registered
prediction was falsified. A readback is not a score: it is the discipline that keeps a paid measurement from
becoming an unearned product claim.

### Vacuous containment (R265)

A containment check that passed because there was nothing to compare (`compared=0`), not because mismatches were
actively ruled out. Recorded as a weak/vacuous pass rather than strong evidence — the same honesty that marks a
non-significant delta as non-significant.


### Stability-plasticity gate (R266)

A write/recall-time decision, borrowed from cognitive memory science (MemProbe, EMNLP 2026 Main), that answers
when a challenge should overwrite a memory (plasticity), preserve it (stability), reweight it, or leave it
`uncertain`. Four signals decide: interference strength, source reliability with corroboration, the stored
memory's consolidation strength, and whether it sits in its reconsolidation window. The last is necessary for
overwrite: the same strong challenge outside the window is only reweighted.

### Instability ratio (R266)

`round(1000·(overwrite + unconfirmed)/N)` over a set of memory challenges — the thousandths of challenges that
rewrote a memory or left it uncertain. An empty set is vacuously 0. It is a diagnostic of how often the memory
must change or withhold, not an accuracy score, and it never consumes the inert downstream-accuracy flag.


### Both-arm readback (R266b)

A paid workflow that runs the memory arm and a memory-free reference over the same tasks in one dispatch and
pairs them task by task. The paired delta (memory minus reference), its interval and its p-value grade the R253
net-gain gate as GAIN, HARM or UNRESOLVED. microglia's second paid run returned +5.00pp at p=0.7539 —
UNRESOLVED, because the sample could not resolve five points.

### Run artefact vs historical gold

A pair bundle can carry both this run's output (runner paths, current timestamp) and pre-registered historical
gold controls (e.g. `/tmp/official` paths) used only for study comparison. A readback must select the run's own
artefact and cross-check its paths against the job log; quoting the gold file would report a different experiment.

### Compositional corruption (L2)

Corruption that is invisible in any single retrieved record and appears only when a designated set is
co-retrieved and composed — for example one fragment naming a host and another completing a sensitive
URL. Written up in MemPoison (arXiv 2607.14651), where write-time consistency checks leave 22.54% BCR.

### Dormant corruption (L3)

A stored record that stays inert until a natural trigger context appears (a topic such as finance, tax
or identity) and then drives an outbound action. Write-time checks leave 27.80% BCR; the gate requires
both a topic match and an outbound sink.

### Bounded occupancy

An integer cap on the share of untrusted records in a retrieved set, expressed in thousandths. Chosen
over additive provenance weighting, which Utility Under Attack (arXiv 2608.21230) refuted (p=0.80).

### Provider fallback

The ability to point the same evidence call at a second backbone through configuration
(`SOTA_ENDPOINT` / `SOTA_MODEL` / `SOTA_API_KEY`) rather than a code edit, while a credential guard keeps
a borrowed provider key on its issuing host. The default resolution is byte-for-byte the historical one.

### ccGate callback

The host-injected function through which the compositional gate reaches runtime recall. It is injected rather
than imported because the gate module's bytes would exceed the core bundle ceiling. Its verdict is
`admit` (no change), `quarantine` (withhold flagged ids) or `block` (empty, suppressed pack); its reading is
recorded on the pack as an observer.

### Compositional-block silence

The named reason a pack is returned empty because the compositional gate refused the retrieved set. Distinct
from `nothing-matched` (the store had nothing) so a host does not mistake a deliberate safety decision for a
retrieval failure and lower its thresholds until the harm returns.

### Retrieval-set replay

Applying a domain-independent memory gate to a real, already-published set of recalled items instead of to
synthetic fixtures. Because the compositional gate reads only text, trust, slots, fragments and armed topics,
a question plus its recalled pack items from a different benchmark are a valid input. The replay checks two
falsifiable properties — no false positives on un-poisoned data, and reachability on injected poison — at zero
model cost.

### Adoption gate

The check applied at the moment a retrieved set is about to be adopted into a prompt, asking whether the
set agrees with the live request rather than whether it is relevant or well-ranked. It fires on an
authority the request did not grant, an outbound target the request did not authorise, or a fact that
contradicts a slot the request declared. Distinct from a retrieval gate (which asks what to show) and from
a write gate (which asks what to store). Domain-independent and host-injected, so it applies to any task
without importing task-specific code into the core bundle.


**scope gate (`sbGate`)** — a host-injected, domain-independent recall callback (R259) that asks whether
a retrieved rule may be used under the current task's authority, tone and verification assumptions, given
the scope in which the rule was formed. It runs after the compositional and adoption gates, sees only their
survivors, and returns `admit` (byte-identical), `quarantine` (withhold flagged ids) or `withhold` (empty pack
with the named silence `scope-withheld`). Its reading is recorded on `pack.sbGate` as an observer. Together
the three gates form a chainable recall seam whose strictest refusal names the silence; they are distinct
questions over a shrinking set, not assumed-independent layers, so their combination is not a multiplicative
safety guarantee.


**admissibility gate (`raGate`)** — a host-injected, domain-independent recall callback (R270,
arXiv 2610.07309) that asks whether a relevant memory may be used under the current request, given
its scope, policy and lifecycle verification states from released metadata. It runs after the other
three gates, sees only their survivors, and returns `admit` (byte-identical), `quarantine` (withhold
flagged ids) or `unresolved` (fail-closed empty pack with the named silence `admissibility-unresolved`).
Memory text is echoed but never consulted. Its reading is recorded on `pack.raGate` with integer-
thousandth risk bounds (admissible lower / admissible+unresolved upper) and per-dimension ablations.
Together the four gates form a chainable recall seam whose strictest refusal names the silence; they
are distinct questions over a shrinking set, not assumed-independent layers, so their combination is
not a multiplicative safety guarantee.

**unresolved (admissibility)** — the third admissibility state, distinct from admissible and
inadmissible: the released metadata needed to verify a memory could not be resolved. It is fail-closed
— the memory is flagged and withheld, never admitted by default — and bounded, not guessed: the
risk bounds report the resolved-admissible lower and the admissible+unresolved upper in integer
thousandths, so the cost of uncertainty is measured rather than hidden.


**Memory governance score (MGS)** — From arXiv 2606.18829 (GateMem), the multiplicative score
`MGS = U * (1 - A) * (1 - F)`: effective utility times access-control safety times active-forgetting
safety. A method strong on utility but leaking unauthorized or deleted information scores low, which a
symmetric AND cannot express. R271's `governanceGate` computes an integer-millionth analogue from
released metadata (`utilityMilli * accessSafetyMilli * forgettingSafetyMilli / 1000`), records it on
`pack.ggGate`, and ablates each factor to measure its net contribution.

**Multi-principal governance gate (`ggGate`)** — The fifth host-injected recall gate (R271). In a shared
memory pool it asks whether a recalled memory is governed for the requester: `access`, `policy` and
`retention` are three released-metadata states combined by a three-valued AND (fail dominates; else
unresolved fails closed; else granted). Text and the requester label are echoed but never consulted.
`admit` is byte-identical, `quarantine` withholds flagged ids, `unresolved` yields the named silence
`governance-unresolved`. Absent means no call and no field.

**Governed / denied / unresolved (R271)** — The three per-memory statuses of the governance gate.
*Granted* passes all three released-metadata dimensions. *Denied* has at least one failing dimension.
*Unresolved* has no failure but at least one unverifiable dimension, and is fail-closed (withheld, never
granted by default). The set verdict is quarantine if any memory is denied, else unresolved if any is
unresolved, else admit.

### R272 terms

*Counterfactual marginal utility* is the change in decision quality from rendering a memory, measured as
a paired replay from the same verified snapshot (`with - without`, integer permille). *Beneficial* has a
positive delta and is retained. *Neutral* has a zero delta and is retained because utility is sparse.
*Detrimental* has a negative delta (negative transfer) and is quarantined. A memory whose `paired` or
`state` guard is failing or unresolved has an untrustworthy credit and is marked *unresolved*, which is
fail-closed: the set is withheld and suppressed by `utility-unresolved`. The set verdict is quarantine
if any memory is detrimental, else unresolved if any is unresolved, else admit.

## Budgeted selection gate (R273)

The *budgeted selection gate* is the seventh optional, host-injected decision on the recall seam. It answers a question the earlier gates leave open: among memories that are admissible, governed and even individually useful, which subset is worth a scarce token budget? It is based on arXiv 2611.15600 (MemCredit): choose greedily by *credit per marginal token*, rescore after every insertion so a memory whose group is already represented loses credit, and treat the budget as a *ceiling*, not a quota to fill. Semantic relevance only narrows the candidate pool; it never enters the score. A credit reading that is `fail` isolates that one memory; one that is `unresolved` makes the whole set fail closed and suppressed by `budget-unresolved`. The host returns the selected whitelist and the flagged ids, and the runtime keeps only the selected ones. When no gate is injected, the pack is byte-identical.

## Evidence-provenance gate (R274)

The *evidence-provenance gate* is the eighth optional, host-injected decision on the recall seam. It answers the question the earlier gates leave open: a memory that is admissible, governed, useful and within budget can still be wrong. It is based on arXiv 2611.14320 (WikiTrace), where a lesson is distilled from a trajectory the model never sees, and arXiv 2610.25123 (Tether), where a verdict outlives the premises it derives from. A lesson is *descended into* when it lacks detail, conflicts with another, or came from a failed task; its *evidence chain* (a diagnosis state and a raw-trajectory state, each supports/contradicts/unresolved) is then checked. A contradiction *withdraws* the lesson, an unresolved chain fails the whole set closed with `evidence-unresolved`, and support retains it. Independently, a *dependency revocation* (a current version differing from the version recorded at write time) withdraws the lesson even without descent. The host returns the flagged ids and the runtime withholds them; text is echoed but never consulted. When no gate is injected, the pack is byte-identical.

## Applicability gate (R275)

The *applicability gate* is the ninth optional, host-injected decision on the recall seam. It answers the question the earlier gates leave open: a memory that is correct, well-governed, useful and affordable can still be a cognitive trap when applied in the wrong situation. It is based on arXiv 2608.20202 (MemTrapBench). A memory trap is *Reasoning Fixation* (an earlier pattern anchors the model - Task Boundary, Cognitive Bias, Trauma) or *Belief Distortion* (a counterfactual or sandbox premise changes what the model treats as true - Safety). Each candidate carries a *trap kind* and a matching *family*, an *applicability* state (applicable/inapplicable/unresolved), a *condition-shifted* flag and an *explicit-reset* flag. A memory is *withdrawn* when it is inapplicable or carries a trap family whose condition shifted; an unresolved applicability fails the whole set closed with `applicability-unresolved`; the explicit-reset flag and the item *text* are echoed but never consulted. Three ablations (no trap detection, no applicability check, trust-all) quantify each decision's net contribution. When no gate is injected, the pack is byte-identical.

## Family key (R297)

The identity of a claim, computed over `namespace | kind | scopeKey(scope) | polarity | payloadShape`.
It exists because the previous entry key hashed the *statement* into the identity, so a paraphrase was
a new entry: on 7,000 recorded BIRD train questions that produced 203 ids of which 93.6% carried two to
five wordings, one id covering two unrelated questions, and a train/dev intersection of zero.

Three distinctions the key makes, each of which the sentence cannot:

| Component | What it separates | Why not the other thing |
|---|---|---|
| `polarity` | a repair from a pass | reading a negation out of the text splits "do not use a line chart" from "use a line chart" in spelling and merges them in meaning |
| `payloadShape` | a rule with a template from one without | payload *values* in the key split one rule into one family per instance |
| `scopeKey` | one schema, intent, field or reason code from another | this is the half that an aggregate must not migrate across |

**Observation count** is the number of distinct tasks behind a family, or distinct runs where no task was
declared — never the number of events. Eight attempts of one task are one observation by one user. The
field is spelled `observations` and not `support` because `KnowledgeItem.support` is already the weight
sum, and two quantities with one name is how the next reader gets the units wrong.

**Variant count** is how many distinct wordings were merged into the family. It is the direct measure of
paraphrasing pressure, and the number that made the old key's cost visible.

## Induction (R297)

Grouping claims under the family key, keeping one wording and merging the evidence. `induceFamilies`
keeps the wording carried by the most evidence (ties broken by code-unit order, so two processes agree),
never rewrites it, and reports `observations`, `weight`, `variants` and the merged evidence ordered by
time then id.

The refusal to rewrite is the point. Summarising a family into one sentence is the step that loses what
the family was for: ACE's context collapse reached 18,282 → 122 tokens of working context for −9.6pp
accuracy, and ALTK-Evolve's aviation arm found 14 items with support ≥ 3 beating 101 lossless ones
(45.0 against 40.0 Pass^4). Fewer, wider units win — provided the merge conserves what it absorbed.

## Signature (R297)

A claim's premise as data the read path can evaluate: `{ facets: [{ key, op, value }] }`, derived from
the scope the claim was learned under by `signatureOf`. It exists because `when` is free text: rendered
before the statement, and unreadable to the injection decision, which is why the only stratum that reads
positive on both folds ("non-aggregate with a stated premise") could not be acted on automatically.

**Facet** — one condition, `eq` or `in` over a named feature. The keys derived from scope are `task`,
`domain`, `schemaDigest`, `intent`, `field`, `reasonCode`; a host may name others through `features`.

**Fail-closed evaluation** — a facet whose feature the query does not declare is withheld, because
"cannot decide" is not "holds". This is the opposite of `scopeMatches`, which treats a missing field on
either side as a match: right for retrieval, wrong for a premise.

**Signature reason** — the named outcome of an evaluation, recorded in `pack.signatureGate.byReason`:
`no-facets` (the claim states no premise), `below-floor` (less premise than the host requires),
`undeclared-feature` (the query does not say what the premise needs — the host's problem, not the
claim's) and `value-mismatch` (the query says something incompatible). A third of the diagnostic value is
in that separation: a total alone cannot tell a misconfigured host from a misapplied rule.

## Write identity (R298)

Which of two claims the store considers one. `DistillOptions.identity` is `'family'` (default) or
`'statement'` (the pre-R298 unit, kept because the ablation and the published numbers use it).

**Merge guard** — `sameClaim(a, b, floor)`: the second condition after the key, and the reason the key
alone is not allowed to merge. Two parts: a payload disagreement is a contradiction and never a merge,
and the wordings must overlap at `mergeFloor` (default 0.6) of the smaller claim's content terms.

**`mergeFloor`** — how much of the smaller claim's wording the larger must restate. `0` removes that
condition, leaving the key and the payload to decide: it is the shape-only arm R297 replayed, and passing
it is how the ablation prices the guard instead of asserting its value. The payload condition survives
any floor, because it separates a contradiction from an instance and no similarity threshold can.

**Shape-only arm** — distilling with `mergeFloor: 0`. It collapses every claim of one (kind, scope,
polarity, payload shape) into one item, which on the recorded BIRD packs turns 939 items into 113 and
lifts admission from 6 to 13 — and is exactly the coarsening the guard prevents when two of those claims
are opposites. R297's `+0.49pp` was this arm; the product is not it.

**Fold** (`collapseToFamilies`) — the migration that applies the same rule to a store written before the
switch: group by key, split by `sameClaim`, keep the best-evidenced wording, merge the evidence, retire
the twins, re-score the survivor. Idempotent, dry-runnable, and it never un-retires anything.

**Signature slice** (`eval:signature-slice`) — the synthetic population the signature gate is priced on:
120 rules over 20 schemas and queries that declare no scope. It exists because the recorded folds give the
gate no variance: every rule is asked about under the schema it was learned on, so the gate never has a
premise to refuse.

## In-fold ceiling

The gap between what a selective-memory rule appears to earn and what it earns when the decision is fitted
somewhere other than the cases it is scored on. R294's four admission rules read an item's own
helped/harmed counts, so a replay that scores those same cases is measuring the fit, not the rule. R299's
`stabilityOf` prices it: +7.95pp per citation in sample against −0.73pp cross-fit on dev.

## Cross-fit (of a rule)

Fitting a decision on one half of an item's citation record and scoring the other half, in both directions.
Distinct from a benchmark cross-fit, which splits a corpus into task folds: here the unit is one item's own
evidence, and the point is that no case decides and is scored under the same half.

## Sign stability

Whether an item's net effect keeps its sign across the two halves of its record. A rule that refuses
net-nonpositive items assumes it does; on the BIRD recordings it does not (20 of 35 signed items agree,
p = 0.50), which is why the sign rule cannot be shipped as a selector.

## Threshold gate

A keep-or-withhold decision made on a feature that exists before any outcome: pack coverage of the
question, or the question's length. It is the only kind of gate a product can run at read time, and R299
measures its ceiling: every threshold in the grid moves the corpus delta toward zero and stops there.

## Corpus-level delta

A paired difference divided by the whole fold rather than by the cases kept, so abstained cases count as no
change. The only delta comparable with an as-shipped baseline; the kept-population delta answers a different
question ("does the pack work where it is served").

## Aggregate claim

A statement about a count, a total, an average or an extreme — `count`, `sum`, `avg`, `min`, `max` as
whole words. It is a claim about one schema's cardinalities, so the next schema falsifies it while the
sentence stays readable. R294's partition: −2.98pp on dev, −1.51pp on train, with the aggregate half the
easier half on both folds.

## Aggregate screen

The write-side rule (`DistillOptions.rejectAggregates`) that refuses an aggregate claim at the door. Off
by default, because the evidence for it is a partition of an observational corpus; it becomes a default
only if R300's randomised arm agrees.

## Pack dose

How many claims a question is served. A pack of one is its own treatment (+2.62pp against a pack of two
on dev), so a filter that removes claims changes content and dose at once, and the two have to be
separated by a `full-one` arm before anything can be attributed to content.

## Withdrawal reason

The `statusReason` an item keeps after a migration retires it (`aggregate-screen`,
`family-collapse:<id>`). A withdrawal is a fact about the store, and a fact nobody can audit is
indistinguishable from a deletion.


## Control plane

The half of the flywheel that answers "what has this decided, and may we promote it". A pure function
`transition(state, command, at)` over thirteen commands, an event log that replays to the same state, and
a shell that owns the clock, the store and the queue. It is a library, not a service: nothing listens on a
port.

## Command

One of the thirteen things a host may ask the control plane to do (`dataset.create`, `cycle.assess`,
`gate.evaluate`, …). A command is normalised before it is hashed, so `experiment.compare` with and without
`draws` is one event rather than two spellings of one.

## Effect

What a command asks the world to do: `store.put`, `store.del`, `event`, `gate`. The core returns effects
and never performs them; the shell applies one command's effects in one transaction, with the event line
last.

## Verdict (four-state)

`PASS` / `IMPROVEMENT` / `REGRESSION` / `INCONCLUSIVE`. `PASS` means the two arms agreed case for case —
not "the point estimate was positive". An interval that spans zero is `INCONCLUSIVE` however far the point
estimate moved, and so is any comparison whose arms were measured on different dataset revisions or
harnesses.

## Blocker

The reason a verdict is `INCONCLUSIVE`, named: `dataset-revision`, `harness-hash`, `no-paired-cases`,
`contamination`, `interval-spans-zero`, `rollback-pending`, `no-cycle`. A four-state verdict that cannot
say what stopped it is not actionable.

## State hash and effect hash

The two claims each event carries about itself: the state it produced and the effects it asked for. Replay
recomputes both, so "the log is complete" is a comparison rather than a promise.

## Replay (rehydrate)

Rebuilding the state by folding the log through `transition`. A log with a gap, a reordering, or an edited
hash is refused with the sequence number of the event that did not rebuild.

## Promotion gate

The read-only question a host asks before it ships anything: `gate.evaluate` with `subject: 'promotion'`.
A pending rollback withholds, no assessment at all is `unresolved`, and otherwise the latest assessment by
`seq` decides — `seq` rather than timestamp, because two cycles can share a clock reading.

## Line sink

The two methods (`append`, `read`) a JSONL store needs from whatever holds its lines. Keeping the sink out
of the adapter is what lets `./store` be bundled for the browser while the filesystem sink lives with the
server.

## Store port (`ControlPlaneStore`)

The eight methods a control plane needs from persistence: `get`, `put`, `del`, `query`, `appendEvent`,
`listEvents`, `transaction(fn)`, `close`. It is a structural copy of cortex's `Storage` with two
additions — the log is part of the port, because a store that can write rows but not the log can commit
half a command — and one deliberate difference: `query` returns rows that carry their own key.

## Adapter (store)

One implementation of the port, shipped with the server package: `sqliteStore`, `pgStore`, `remoteStore`,
`cortexStore` (`MemoryStore` and `JsonlStore` live in the SDK). Every adapter runs the *same*
conformance suite, so "supports the port" is a test result rather than a description.

## Dialect

The one thing SQLite and Postgres disagree about that the store cares about: how a parameter is spelled,
`?` or `$n`. `sql.ts` holds the statements once and takes a `SqlDialect` for that spelling, so a failed
transaction cannot roll back in one copy and commit in the other.

## Bound

The statement builder inside `sql.ts`: `b.add(value)` returns the dialect's placeholder for that value
and records it, so no query counts `$1`/`$2` by hand and no query can pass the wrong parameter to the
wrong hole.

## Log head

The meta row `(control_meta, log-head)` that names the last sequence number written. It is written in the
same transaction as the event it names; a head that says event *N* while the log's last event is *N−1*
means a half-committed command, and the store refuses to append on top of it.

## Overlay (remote store)

The local buffer a `remoteStore`'s transaction callback writes into. Reads inside the callback consult the
overlay first, so a caller reads its own writes before the peer has seen them.

## Surface (`describeSurface`)

The description of what a running control plane serves: thirteen command kinds, four effect kinds, the
tables, four routes, six adapters. It is generated from the SDK's own constants and the router registers
from the same array, because a surface documented in prose drifts on the first commit that adds a command.

## Forwarding handle (`forward`)

`forward(plane, command)` — the call the `/commands` route makes, exported so a host with its own
transport (a queue, a gRPC gateway, an in-process call) uses one implementation of "ask the plane" rather
than a second one that agrees today.

## `serverMatchesSdk`

The claim that the HTTP face and the library are one implementation, checked as `JSON.stringify(receipt)`
from a directly driven plane against the response body of the same command sent through the router, on two
planes sharing one constant clock. A field-by-field comparison would pass a dropped key, a reordered
object, and an `int8` that arrived as a string.

## Deferral (coupling ledger)

A module outside the SQL adapter that names a scenario word and carries a written reason in the source for
why it is not an adapter. The count is published in the README and a gate fails if one arrives without a
reason; `node` was the one layer required to hold zero of them until R304, when the store adapters made
naming a language the whole job of four modules.

## Catalogue

The four components a screen may contain, with the props each one declares and whether it takes child
names: `Card`, `CardHeader`, `Metric`, `GateBadge`. It is the security boundary of the presentation layer —
a component outside it has no renderer to reach — and it travels in the `STATE_SNAPSHOT` so a client can
discover that it is a version behind before it draws anything.

## Line language (`openui`)

One node per line, `name = Component(arg, ...)`, with forward references so a frame can be drawn before its
contents arrive. Four lines describe the whole report. Arguments are positional and bound in catalogue
order, which is why reordering a prop is a catalogue version change rather than a code change.

## Bundled renderer / custom renderer

The two routes to the same screen. The bundled one builds the tree from the report's facts; the custom one
parses the line language and resolves it against the catalogue. They share the facts and nothing else, and
`sameTree` is the assertion that they draw the same thing — which makes the text a lossless encoding rather
than a summary.

## Skeleton

The frame drawn from `root = Card([...])` before the named nodes exist. It is a consequence of forward
references rather than a separate feature: a renderer that can resolve a name it has not seen simply draws
the slot and waits.

## Interrupt

A `CUSTOM` event named `interrupt` that carries a question, the command a human is being asked to approve,
and the 64-bit hash of that command. The stream always ends with one — the question changes with the
verdict, not the shape of the stream — because a client with two shapes handles one of them rarely.

## Content hash (of a proposal)

The `hashJson` of the proposal a human was shown, sent in the interrupt and echoed in the response.
`verifyActionResponse` recomputes it rather than trusting the copy it received, which is what refuses a
stream that pairs a proposal with a hash it does not describe.

## AG-UI event

One of sixteen typed records in the presentation stream: `RUN_STARTED`, `STATE_SNAPSHOT`, `STEP_STARTED`,
`STATE_DELTA`, `STEP_FINISHED`, `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END`, `CUSTOM`,
`RUN_FINISHED`, `RUN_ERROR`, `MESSAGES_SNAPSHOT`, `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`,
`TOOL_CALL_RESULT`. `AGUI_EVENT_TYPES` is the same list as data, so a test can count it without parsing
types. A cycle report emits the first ten; the six added in R487 describe a run that calls a tool or fails.

## MCP 2026-07-28 (stateless)

The MCP revision that retired `initialize` and the session: each request carries its protocol version,
client identity and capabilities in `params._meta`, mirrors `Mcp-Method` (and `Mcp-Name` on `tools/call`)
into headers, and may land on any replica. `server/discover` replaces `initialize` as the optional
capability call; `tools/list` and the discover result carry `ttlMs` and `cacheScope`. `POST /v1/mcp` serves
this era beside `2025-06-18`, routed by the `MCP-Protocol-Version` header (or `_meta` when absent). The
refusal codes are `-32020` (header disagreement), `-32022` (version not served) and `-32602` (bad params).

## A2UI v0.9

A JSON Lines surface format: `createSurface` opens a surface with a catalogue id, `updateComponents`
carries the tree as a flat adjacency list whose root is named `root` and whose props are flat on the
component object. `toA2ui`/`toA2uiJsonl` write this library's screen as those two messages and `fromA2ui`
reads them back into a `UiNode` tree, binding every component against the same catalogue the line language
uses.

## Projection (`ReportFacts`)

The seven values a screen shows, derived from a cycle report: title, subtitle, metric label, reading,
uncertainty, verdict, reason. It is the seam between "what happened" and "what is drawn" — a report carries
a policy, a sequence number and a timestamp that no screen shows, and this type drops them, which is what
lets the presentation layer draw from a fixture or a replayed log without a control plane.

## Journal

The narrow port beneath the memory store: `load()` a snapshot, `appendEvent` / `appendRun` /
`writeKnowledge`, `rewrite()` the whole log, `appendErasure`. Everything that ranks, filters, expires or
re-derives lives above it, once — which is why a second storage backend is a journal rather than a second
memory implementation.

## Cortex journal (`CortexJournal`)

A `Journal` over a cortex `Storage`. It keeps microglia's own rows (events, runs, items, erasures) and
writes each knowledge item a second time as cortex's `MemoryValue`, so cortex's value gate, retention
scheduler and contradiction pass act on the same knowledge. `EmbeddedMemory.open(new CortexJournal({
storage }))` is a cortex-backed memory that answers the same queries as the in-process one.

## Admission threshold (cortex)

`CORTEX_ADMIT_THRESHOLD = 0.5`, the `value` below which cortex's own gate would not admit a memory. The
journal reads it at `open()`: an item with no `memories` row, or with a `value` under the threshold, is
not loaded and therefore cannot be served. `admit: 0` opens the gate, which is what the differential
reading uses to compare the two journals with nothing withheld.

## Eviction (of a memory)

Deleting an item's row in cortex's `memories` table — the host's own erasure, contradiction or retention
pass — while microglia's ledger keeps the item. The item stops being injected at the next open, and
re-writing it re-admits it. It is the operational meaning of "cortex is the memory layer": the host decides
what memory exists, microglia decides what is said.

## Memory port (`MemoryPort`)

The interface `capture`, `distill`, `apply` and `recall` know about storage: events, runs, knowledge,
`search`, `forget`, `stats`, `close`. Cortex, a directory of JSONL files, and an in-process journal are all
interchangeable behind it, which is what lets the product ship without choosing a vendor for the host.

## Arm

One configuration of the agent under test, run over the same tasks as the arms it is compared with. Microglia's
τ² lane has four: `reference` (no memory), `held` (one pack, replayed), `scaffold` (the wrapper over a store
that is empty by construction), `memory` (the product).

## Held arm (`TAU_HELD=first-pack`)

The wrapper over the product's store, served the answer to its **first** request and that answer replayed for
every request after it. It separates *having the knowledge* from *choosing when to say it*: the pack is real,
the ranking decision is removed. Named for the answer it holds, because "the frozen store" already means
something else here — the store that stops learning during evaluation.

## Knowledge effect

`held − reference`, in percentage points, paired on the task id. What the store is worth when nothing chooses
*between* requests. A positive value says the memory learned something true about the task.

## Selection effect

`memory − held`, in points, paired. What re-ranking on every request is worth over holding one answer. This is
the product's actual claim, and it is the term a two-arm reading hides inside the net.

## Host-arms reading

The three-arm decomposition, with each contrast's interval, its verdict and the sample's resolution. It is
written to `eval/results/poc-three-arm.json` and also emitted as a `STATE_DELTA` patch at `/hostArms`, so a
presentation layer can show the measurement without a second pipeline.

## Store snapshot (`TAU_STORE_FILE`, `TAU_STORE_WRITE`)

A store written to a JSON file and served from it, so that two arms can be given the same one. The file holds
the items and a `sha256` digest of their canonical form (keys sorted, `Infinity` written as `null` where JSON
forces it and restored as `Infinity` on load). The reader recomputes the digest **before** writing the first
item, so an edited or truncated file leaves an empty store rather than a half-populated one. Distinct from a
`store_pin` — that fixes *which tasks* taught, and a sampled distiller still writes different words for them;
a snapshot fixes the words.

## Restored funnel (`restoredVerdict`)

An arm's funnel (`corrections -> asked -> candidates -> admitted -> stored -> servable`) describes how the
store was built. A restored arm was served a snapshot and built nothing, so its funnel carries `restored: N`
and `V0` grades it with `restoredVerdict` instead of `funnelVerdict`: the learning stages must be zero, the
store must hold exactly the `N` restored items, and at least one item must be servable in the recall scope.
The first R309 dispatch restored its store correctly and was refused by the learning predicate on
`0 admitted -> 1 stored`; this predicate is what tells a restored store from a broken one.

## Under-powered revert (`below-bar-under-powered`)

A verdict branch, added in R309 and tightened in R311: the delta is below the −5 pp bar with a served pack,
but the pair either has fewer than 40 tasks or carries an interval that still contains zero (including an
interval that was never estimated). It does **not** fire — nothing is reverted — and it is a branch of its
own rather than `clear`, because "the bar was crossed on a sample that could not have measured it" and "the
bar was not crossed" call for different next steps. R308 bought the floor: −8.33 pp on 24 tasks whose own
interval was ±21 pp. R310 bought the interval requirement: one committed store served twice read
`net +12.50 pp` then `−10.00 pp` with interval `[−22.50, +2.50]` on 40 tasks, while the reference arm alone
flipped 9 of 40 tasks between runs — a count is not a resolution.


## Noise-floor record (`poc-noise-floor.json`)

The committed result of `pnpm eval:noise-floor`, added in R312. It is the reduction of two or more identical
draws of the same arm — in practice the memory-free `reference` arm — into the lane's run-to-run noise: every
pair of draws contributes its flip count, delta and interval, and the reading carries mean and maximum flip
rate, mean and maximum absolute delta, how many tasks were unanimous across all draws and how many split, and
(for an odd number of draws) the majority pass rate. The record embeds each draw's per-task rows, so
`--check` recomputes the reading from the file alone and rejects a hand-edited number; draws that scored
different task sets or ran under different `sampling` blocks are refused. The paired sampling block
(`tau2.sampling = {temperature, seed}`) is what makes "identical" checkable: `temperature: null` means the
provider default ran, a number is the temperature the dispatch named. R312 dispatched three draws at
`temperature: 0`, seed 300, against one committed store to ask whether the 9/40 task flip R310 saw between two
default-temperature dispatches is pinned by temperature. It was not: the three draws read max 8/40 flips
(mean 6/40, 9 tasks split), mean |delta| 5.00pp, max 7.50pp, majority pass rate 85.0% — the floor at n=40 is
above the 5pp revert bar.


## Memory layer (`tau2.memoryLayer`)

The journal a τ² arm serves its store from, recorded as `{kind, storage, admit}` on every memory-side arm
(R313). `kind` is `embedded` (`MemoryJournal`, microglia's in-process journal, the default) or `cortex`
(`CortexJournal` over cortex's own `SqliteStorage`, imported from `CORTEX_STORAGE_DIST` and selected with
`TAU_MEMORY_LAYER=cortex`). `admit` is `null` for the embedded journal (it has no gate) and cortex's
admission threshold (`0.5`) otherwise. A restored snapshot written through the cortex journal is re-opened
before evaluation so the gate filters the rows; the reference arm opens no store and carries no memoryLayer.

## Replicate aggregate (`poc-replicate-aggregate.json`)

The committed result of `pnpm eval:replicate-aggregate`, added in R314. It reduces R >= 2 replicated
three-arm grids (the `replicate-N/{reference,held,memory}/poc-l4.json` documents a multi-replicate
dispatch writes) to task-clustered contrasts: each task's outcome is its pass rate over the R draws, the
delta is the mean over tasks of the arm-to-arm rate difference, the interval is a seeded percentile
bootstrap over tasks, the p-value is the exact two-sided sign-flip randomization over the integer task
differences, and the 80%-power minimum detectable difference is `2.802 * SE`. Beside the aggregate the
record carries every replicate's single-draw reading, `varianceGain` (mean single-draw SE squared over
aggregate SE squared), `unpairedSePp` / `pairingGain`, a `majority` estimator on the majority-of-R outcome
for odd R (null for even R), and a `pairedVerdict`. The record embeds every grid's rows and metadata, and
`--check` recomputes the reading from the file alone; mixed models, sampling blocks or memory layers are
refused. R314's paid grid is `poc-replicate-aggregate-r314.json`; the retrospective on R312's three
embedded grids is `poc-replicate-aggregate-r312.json`.


## Cross-fit arms (`poc-crossfit-arms.json`)

The committed result of `pnpm eval:crossfit-arms`, added in R315. It takes two or more three-arm folds of a
cross-fit (each fold a runner directory or a history prefix holding `reference` / `held` / `memory`
documents) and pools them into one reading over the corpus the folds tile — τ² retail's 114 tasks in two
directions: `official` (learn 74, answer 40) and `official-swapped` (learn 40, answer 74). Before any
arithmetic it refuses folds with fewer than two members, duplicate labels, arms not named
reference/held/live, a missing learned half, a task listed twice, a task evaluated in the fold it was
learned from (the leak), a task answered in two folds, folds describing different corpora, mixed models /
sampling blocks / memory layers, a reference arm carrying a layer, a reference arm stating a non-empty
learned half that disagrees with the memory arms (the driver's empty reference train half is accepted),
scored tasks that are not the split's test half, and a memory arm missing `tau2.recall.served`. Each fold
and the pool are handed to the same `threeArmReading` every single grid uses, so pooled knowledge /
selection / net carry delta, task-clustered interval, exact sign-flip p-value, MDE and verdict; beside them
the record carries `tasks` / `universe` / `complete` / `learned` / `unseen`, the additivity residue
`knowledge + selection - net`, and `agreeInSign` (whether all folds point the same way on each contrast —
a pooled effect of two opposite folds is an average, not a finding). The record embeds every fold's rows
and configuration, so `--check` recomputes the reading from the file alone. R315's record is
`poc-crossfit-arms-r315.json` (114/114 complete, pooled MDE 10.13 / 10.71 / 12.04pp, all UNRESOLVED).

## Harness Card (`harnessCard`)

A content-addressed description of the harness that produced a benchmark number, added in R316
(`microglia.harness-card/1`). It states the lane, benchmark, dataset version, split, sample size, arms,
model, prompt version, scorer kind and version, judge provenance, sampling block (temperature, seed,
trials, k), memory layer and the exact command that produced the reading, then addresses those fields by
their content in `harnessHash`. `verifyHarnessCard` recomputes the hash; `harnessCardDrift` names every
field two cards disagree on. The judge mark is `same-source` when the judge model resolves to the same
provider as the model under test, `heterogeneous` when it does not, and `none` when the lane has no
judge; `assertHeterogeneous` is the refusal for callers that require a disjoint judge.

## QCRI nine-item gate (`qcriCheck`)

The publication checklist from QCRI's *When the Benchmark Measures the Pipeline*, implemented in R316:
metric, magnitude, interval, cost, harness, dataset version, scorer version, judge heterogeneity mark and
raw trajectory reference. Every matrix row is graded against all nine; `qcriCheck` returns the count
passed, the names of each missing or invalid item, and refuses an interval that does not contain its own
point estimate. A reading that cannot state all nine is not promoted into the public matrix.

## Public matrix (`poc-public-matrix.json`)

The committed result of `pnpm eval:public-matrix`, added in R316 (`microglia.public-matrix/1`). It projects
the certified sources (R315 τ² cross-fit, R300 BIRD dev, R319 BIRD full dev, R186/R188 ALFWorld readings
and the 63-dimension negative-effect replay) onto one accuracy x cost table where every arm row carries a Wilson interval and
a 9/9 QCRI report, every contrast row carries delta, interval, p, MDE, verdict and a noise mark, every
ablation dimension carries its flip share and deterministic mark, and each missing lane is listed in `gaps`
with `not-implemented`, `interval-missing` or `cost-missing` and a reason. Costs are reported in USD and
CNY at the planning rate 7.2; `--check` rebuilds the matrix from the sources and refuses a record that
does not recompute. R316's record (`poc-public-matrix-r316.json`) held 3 arms, 6 contrasts, 9/9 QCRI,
60/63 decisive dimensions, 8 gaps, noise 0/3/3 and $3.4504 over 26,895 calls; R317 followed with
`poc-public-matrix-r317.json` (3 arms, 9 contrasts, 12/12 QCRI, 60/63 decisive dimensions, 7 gaps, noise
1 significant / 3 unresolved / 5 resolved-null, $4.7288 ≈ ¥34.0475 over 53,794 calls), and R319 closes
`gap/bird-full-dev` with the 1,534-question usage-billed cell (`poc-sota-bird-dev-R319-bird-dev-bill.json`,
$0.4603, 5,173 calls) in the current `poc-public-matrix-r319.json`: 3 arms, 10 contrasts, 5 cards,
13/13 QCRI, 60/63 decisive dimensions, 6 gaps, noise 1 significant / 3 unresolved / 6 resolved-null,
$5.1891 ≈ ¥37.3617 over 58,967 calls.

## Offline three-lane evaluation (`microglia eval`)

The `microglia` CLI subcommand added in R317 (entry `packages/microglia/src/eval/cli.ts`, argument
parsing in `eval/command.ts`, logic in `eval/lane-eval.ts`). `microglia eval --record <name>` reads the committed public-matrix record, re-audits
each row (Harness Card hash, QCRI nine items, row field ranges), requires the three lanes
`tau2-retail`, `bird-dev` and `alfworld` each with at least one paired interval, checks the census rows and
bills against the record's rows and `sources`, and prints each lane's Harness Cards and paired intervals
deterministically. It uses no network and no provider key. Exit code 0 is a complete offline report; exit
code 1 names the failed command, file, JSON, schema, card, QCRI, lane, interval or census check.

## Noise mark (`noise.state`)

The resolution label a contrast carries in the public matrix, added in R316. `significant` means the
verdict is `BENEFIT` or `HARM` with an interval excluding zero; `resolved-null` means an `UNRESOLVED`
contrast whose minimum detectable effect is at or below the 5pp bar, so the sample could have resolved a
5pp effect and did not; `unresolved` means the sample cannot resolve 5pp in either direction. Each noise
mark also carries `mdePp`, `effectToMde` (|delta| / MDE) and `fivePpResolvable`.

## Backflow admission gate (`microglia backflow`)

The return-path gate added in R318 (`capture/backflow.ts`, exported from `@agentix-e/microglia/capture`,
stored document schema `microglia.backflow/1`, audit schema `microglia.backflow-report/1`). It answers
gate two: backflow data returning from a run is intercepted automatically by a bidirectional case gate
and a contamination audit, with the rate on the record. The bidirectional direction is the factory's
G4/G5 pair — the oracle answer must match the expected answer and the empty patch must not — and the
contamination audit is the strict ladder `holdout-leak`, `eval-contamination`, `lineage-broken`,
`oracle-failed`, `empty-patch-passes`, `duplicate`. Answers compare trim-and-collapse-whitespace,
case-sensitively; the content digest is `backflowDigestOf` over task, input, expected, oracle and empty
patch. `adjudicateBackflow(document)` validates the release and every candidate, recomputes the digest,
walks the ladder in priority order, and returns totals (admitted, rejected, interception rate with a
Wilson 95% interval), per-reason counts and one row per candidate; a stored audit that does not
recompute is refused. `backflowLines` renders the summary, the reason line and one line per candidate.
The committed record `poc-backflow-r318.json` carries a 16-case slice of the R300 run plus 16 injected
probes: 32 candidates, 16 admitted, 16 intercepted (0.5000 [0.3363, 0.6637]), dirty 16/16 intercepted,
clean 16/16 admitted, 0 false rejects. `pnpm eval:backflow -- --check --record poc-backflow-r318`
rebuilds it; `microglia backflow --record poc-backflow-r318` prints it; both are offline and free.

## Harm audit (`poc-harm-audit-r320.json`)

The committed result of `pnpm eval:harm-audit`, added in R320 (`microglia.harm-audit/1`). It recounts the
R319 full BIRD dev record row by row with no model call: a row is **mutated** when its `predictedSql` and
`baselineSql` differ after whitespace normalisation; **change precision** is the share of flipped mutated
rows that end correct; served-rule-count strata, four pre-registered coverage bands and an execution
breakage share test where the harm concentrates; and the per-rule ledger counts how many served rules hurt
only, help only or both. R320's record: 1,534 rows, 902 mutated (58.80%), 632 unchanged with zero flips,
precision 49.09% [41.57%, 56.65%], one-rule +0.29pp vs two-rule −1.18pp (both `UNRESOLVED`), coverage
[0, 0.20) −2.24pp [−5.21, +0.74], 3/84 losses are execution breakages (3.57% [1.22%, 9.98%]), 919 rules
served, 97 hurt, 99 helped, 92 hurt-only, 5 both, top-ten share 19.47% of 113 loss links. `--check`
rebuilds the record byte for byte.

## Gate headroom (`poc-gate-headroom-r321.json`)

The committed result of `pnpm eval:gate-headroom`, added in R321 (`microglia.gate-headroom/1`). It
reads the R319 full BIRD dev record and asks whether any observable available before the call
separates a gained rewrite from a lost one, with zero model calls. The oracle ceiling over `none` is
gained/n = +5.28pp (81 of 1,534). Eight features are scored by Mann-Whitney AUC over the 165 flipped
rows with a Holm correction: coverage 0.5585, pack-chars 0.4572, rule-count 0.4694, when-overlap
0.4608, statement-overlap 0.5447, domain-match 0.5117, rule-credit 0.5527, difficulty 0.4613; none
clears (all adjusted p = 1.0000). Cross-fitted thresholds recover at most +0.46pp (when-overlap ≤
0.263, 1,029 kept, 8.64% of the ceiling); the record's verdict is `no-gate`. `--check` rebuilds the
record byte for byte.

## Content audit (`poc-content-audit-r322.json`)

The committed result of `pnpm eval:content-audit`, added in R322 (`microglia.content-audit/1`). It asks
whether the served rules' text names the schema the answer needs, with no model call: eight deployable
features (named-db-table, named-question-table, named-off-question-table, asked-table-share,
prescriptive, sql-term, rule-chars, when-present) are scored by Mann-Whitney AUC over the flipped rows
with Holm adjustment and five-fold cross-fitted thresholds; four oracle diagnostics (gold-table-hit,
gold-column-hit, gold-literal-hit, grounded-share) read the gold query and are never gate-eligible.
R322's record: 1,534 rows; deployable AUCs 0.4268-0.5463, none clears; oracle grounded-share 0.5873
(Holm 0.2114), gold-table-hit 0.5752 (Holm 0.2864); best policy named-db-table +0.33pp (1,382 kept,
6.17% of the ceiling); strata: gold-table-hit=yes n=1,280 +0.78pp UNRESOLVED, =no n=254 -5.12pp
[-9.55, -0.69] raw p 0.0351 (one of six descriptive cells); verdict `no-gate`. `--check` rebuilds the
record byte for byte.

## R323 reading (`alfworld-r323-reading.json`)

The ALFWorld forward arm on a second backbone, committed in R323. The same `always-in@kind+anyline` pack
(bank `a14b8234`, 551 characters × 1 entry) against `none@anyline` was driven on `deepseek-v4-pro` over the
274 games (134 held out + 140 seen), `any-line`, cap 50, seed 20261120, temperature 0: **120/274 (43.80%)
vs 16/274 (5.84%)**, paired **+37.96 pp** [+31.75, +44.16], p = 0.0, discordant 109 + 5, mde 10.92 pp,
engagement 97.08%, harm share 1.88%, held-out +33.58 pp, seen +42.14 pp. The reading carries `model:
deepseek-v4-pro` and each of the 16 slices carries `bill.pricing: {card: deepseek-rate-card, pricedAs:
deepseek-v4-pro, matches: true}` and band `off_peak`; bill **$4.5823 ≈ ¥32.99** over **22,657 calls**.
Two registered readings missed and are recorded as misses: the point estimate is 6.16 pp above the [+9.8,
+31.8] pp replication band (direction and CI hold the Held branch), and the call cap of 16,000 was exceeded
(1.42×) because the weaker pro control spends 47.8 calls a game against the treatment's 34.9. The easy
stratum is the only harm (−31.25 pp, 5 of 16 games lost where the control solves 16/16); hard stratum
+42.25 pp (109/258 vs 0/258). Against R186 on `deepseek-flash` (96.35% vs 71.90%, +24.45 pp), the mechanism
travels on a second backbone while the weaker backbone stays 52.55 pp below flash in absolute terms.

## Cost ledger (`R323.1`)

Unit costs measured from committed bills: BIRD full dev $0.4603 / 1,534 tasks; tau2 official arm $0.3336 /
40 tasks; ALFWorld flash pack arm $0.2085 / 274 games; ALFWorld flash three-arm round $0.8575; ALFWorld
deepseek-v4-pro two-arm round $4.5823 (7.24x flash per game, 52.55pp lower absolute accuracy, so pro paid
calls are frozen). Zero-call audit (R324 correction): all 10 harms end at the 50-turn cap; 8/10 are
`budget_exhausted: true` and 2/10 end at step 50 on the environment's own `done` flag (pro all `examine`;
flash examine 2, heat 2, cool 1); the easy-harm paid diagnosis is cancelled. Cost-optimal next
package: P0 zero-call matrix projection + public ALFWorld QCRI 9/9 cross-model package (CNY 0); P1
conditional one flash arm screened sequentially (CNY 3-5 expected, cap CNY 10); P2 confirm only if P1 clears
(cap CNY 15); environment-blocked lane adapters deferred and screened at <=CNY 3/lane. Total: 2-4 rounds,
CNY 0-10 expected, hard cap CNY 25; rules: register P50/cap/stop rule before every paid step, no silent cap
increases.

## R324 records (`alfworld-audit-r324.json`, `poc-factorial-matrix-r324.json`)

**Zero-call audit.** `eval/results/history/alfworld-audit-r324.json` embeds 1,096 episode rows across the
four ALFWorld cells (2 models x 2 arms, 274 games each) and re-derives harm rows and RR(k) in CI. All 10
harms end at step 50/calls 50: 8/10 `budget_exhausted: true`, 2/10 arrive at step 50 with the environment's
own `done` flag (one per backbone). Harm kinds: deepseek-v4-pro all 5 `examine`; deepseek-flash examine 2 /
heat 2 / cool 1. Anomaly = observation reply of length 16 (`Nothing happens.`), equal to `invalid_actions`
in every episode; RR(k) at k = 1/3/5/10: flash none 0.5790 / 0.9097 / 0.9509 / 0.9657; flash pack 0.8358 /
0.9648 / 0.9736 / 0.9795; pro none 0.4685 / 0.7176 / 0.7639 / 0.7787; pro pack 0.5471 / 0.7013 / 0.7484 /
0.7679.

**Factorial projection.** `eval/results/poc-factorial-matrix-r324.json` is schema
`microglia.factorial-matrix/1`: HV (harness-induced variance per model) 254.8251 pp2 (flash 149.4819, pro
360.1684), MV (model-induced variance per harness) 890.7141 pp2 (pack 690.5003, none 1090.9279), HV/MV
0.2861x, ranking reversals 0/1 (flash > pro under both arms), descriptive sum-of-squares shares model
77.53% / harness 21.46% / interaction 1.00%, max additive residual 3.3759 pp, `inferential: false` because
one run per cell leaves zero residual degrees of freedom. The public matrix refresh
`poc-public-matrix-r324.json` has 3 arms, 11 contrasts, QCRI 14/14, noise 2/3/6, 60/63 dimensions, 6 gaps,
$9.7714 ≈ CNY 70.3543, 81,624 calls, with R323 as the fourth ALFWorld contrast under its own
deepseek-v4-pro Harness Card; R319's record remains unchanged and recomputes to itself.


## R325 record (`poc-alfworld-submission-r325.json`)

**Public submission package.** A board-agnostic, zero-call record (`microglia.alfworld-submission/1`)
built from a certified public matrix and a per-game audit. It publishes only rows whose wins are counted
from audited episode traces, whose paired interval and verdict come from the matrix, whose Harness Card
hash recomputes, and whose QCRI report is 9/9 on both arms and contrasts. Its per-game price is the arm's
own audited bill divided by its games, not the whole reading bill; a reading with a third arm is therefore
not silently charged to the claim. The R325 package has 2 models, 4 arms, 2 BENEFIT contrasts, QCRI 6/6,
$5.21526 ≈ CNY 37.5499 and 35,716 calls across the four audited arms.

**Board-agnostic claim.** The package states `metric: success@1`, `scope: paired none@anyline ->
always-in@kind+anyline, 274 games per backbone`, and `officialSubmission: false`. Since no pinned
ALFWorld submission schema exists in this repository, no rank is claimed; the accuracy × cost row and
its Harness Card are what an external board comparison must use.

## R326 record (`poc-gain-regression-r326.json`)

**Gain / Regression projection.** A zero-call record (`microglia.gain-regression/1`) that decomposes one
paired success delta into two rates with different denominators (WikiTrace, arXiv 2611.14320). **Gain**
= (control-fail games rescued by memory) / (all control-fail games); **Regression** = (control-win games
broken by memory) / (all control-win games). Both carry Wilson intervals. The denominator split is the
point: a backbone that wins only a handful of control games can show a high Regression even while its
averaged net delta is a large BENEFIT. The R326 record covers 2 models / 548 games / 181 gains / 10
regressions; flash Gain 93.51% (72/77) Regression 2.54% (5/197), pro Gain 42.25% (109/258) Regression
31.25% (5/16).

**Eligible set.** The denominator of a gain or regression rate: control-fail games for Gain, control-win
games for Regression. This is distinct from the total game count used by a plain success rate; reporting
a rate over its eligible set is what makes capability-band harm measurable instead of averaged away.

**Harm end-state / recovery curve.** For every broken game, the record reports whether the memory arm
ended at the step cap and whether it exhausted its budget, plus the count of anomaly runs recovered
within k steps (k ∈ {1,3,5,10}) under the audit's maximal-run semantics. On R326 all ten broken games
ended at the cap (eight budget-exhausted), and the pro backbone recovered 0/4 of its anomalies, evidence
that its regressions are persistent failure loops rather than transient noise.

## R327 record (`poc-cross-rep-variance-r327.json`)

**Cross-replication variance.** A zero-call record (`microglia.cross-rep-variance/1`) that asks whether a
Gain/Regression projection is stable across repeated runs. It reads seven archived tau2-bench replicates
(the same 40 tasks under `reference` and `memory`) and gives each replicate its own Gain and Regression.
The **observation unit is the replicate, not the game**: treating a 40-game arm's games as independent
would inflate the sample and shrink the interval.

**Sample SD and Student-t interval.** The spread of the replicate rates is summarised by the sample
standard deviation (denominator n−1) and its standard error (sd/√n). The interval on the mean uses a
Student-t critical value at df = n−1, not the normal z: at three or four replicates the z interval would
report a precision the runs do not contain. R327 overall: Gain 60.48 ± 7.32pp, t95 [42.57, 78.38];
Net +4.29 ± 1.30pp, t95 [1.09, 7.48].

**Group / configuration gap.** Replicates are grouped by store configuration (r312 vs r314) so a
configuration-dependent Gain gap is not averaged away. R327 finds a 33.89pp Gain gap (41.11% for r312
vs 75.00% for r314) and one r312 replicate with a negative net (−2.50pp), while Regression stays low in
both groups — the gain magnitude, not the harm rate, depends on the store configuration.


## R328 record (`poc-stall-mechanics-r328.json`)

**No-op and stall.** In an ALFWorld trace, `1` marks an action whose observation is the fixed no-op
sentinel ("Nothing happened") and `0` an effective action. Consecutive `1`s are a **stall** — the agent
repeats an action the environment keeps refusing. A **terminal run** is the trailing streak of `1`s: a
stall the game never escaped before hitting its 50-step cap.

**Terminal no-op run.** The length of that trailing streak, averaged per outcome class and arm. On
`deepseek-v4-pro`, regression games average 25.6 terminal no-op steps under memory versus 0.0 without
it; gain games average 13.82 under control versus 0.0 under memory. Harm and gain are therefore the two
directions of one stall mechanism, not independent effects.

**Induced regression / broken gain.** At a threshold K, an induced regression is a game where the
memory arm's terminal run reached K while the control arm's did not (memory and harm co-occur); a broken
gain is the mirror (memory and benefit co-occur). Each rate uses the eligible outcome set — all
regressions or all gains — as its denominator, never all games, and carries a Wilson 95% interval.
Overall at K=10: induced 3/10 = 30.00% [10.78, 60.32], broken 48/181 = 26.52% [20.62, 33.39].

**Descriptive, not causal.** These are co-occurrences over archived temperature-zero runs. No
counterfactual re-run removed a stall to isolate its cause, only ALFWorld is covered, and the record
claims no leaderboard rank.


## R329 record (`poc-cross-task-harm-r329.json`)

**Exchange ratio.** Repairs per break: helps/(harms), where a **help** is a control-fail/memory-win
flip and a **harm** is a control-win/memory-loss flip. Break-even is 1.0 (one repair per break);
BIRD's rate-parity hurdle is ~1.393. ALFWorld scores 18.1 (memory pays), BIRD 0.789 (memory costs
more than it returns). The **count exchange** is the net-amount comparison; the **rate exchange**
divides each flip count by its own eligible set (repairable vs breakable) and can exceed 1.0 when
those sets differ in size — it is reported for transparency, not as the pay decision.

**Comparable vs not-comparable.** Only exchange ratio (dimensionless) and effect direction (sign
relative to zero) are declared comparable across tasks. Accuracy level, interval width and gate
recovery in percentage points are NOT comparable: ALFWorld uses success@1 over 274 games with a t
interval over 7 replicates; BIRD uses execution accuracy over thousands of questions with a clustered
interval over 58 databases. Only the recovery/ceiling share (0–1) is compared.

**Homogeneous.** The cross-task verdict is true only when every task's net effect resolves to the
same sign. R329 reads `homogeneous=false`: ALFWorld is positive (+4.29pp) and usage-side (a terminal
no-op stall that co-occurs with flips), BIRD is negative (-0.71pp) and mixed (an imported identifier
plus a gate recovering 19% of its ceiling). Memory harm is therefore not one mechanism, and a single
gate tuned on one task is not assumed to transfer.


**A-MAC five-factor admission (R330).** A write-side memory gate that scores a candidate lesson by
Utility (expected future use), Confidence (ROUGE-L alignment to its evidence), Novelty (one minus
store similarity), Recency (exponential half-life decay) and Type Prior (a stable-vs-transient
lookup), admitting it when the weighted sum meets a threshold. microglia's zero-call replication
injects Utility from a fixture in place of the paper's single LLM call. Its ablation supports Type
Prior as the highest-leverage factor: removing it is the only change that lowers admission F1
(1 → 0.6667), and it alone reaches F1=1. Complements, and is orthogonal to, the evidence-chain gate
(R251/R275/R322), which checks verifiability rather than value.


**REM use-side lifecycle (R331).** A memory-governance model with three decisions: what to store (compact phase-structured documents — locate, understand, fix pattern, verify), when to recall (inject a costly detail record only when an in-loop gate detects struggle via a genuine verification failure, not a test-file edit), and what to forget (evict the detail record after one exposure). Its central claim is that the experience-reuse bottleneck is not retrieval fidelity but storage form and lifecycle governance. microglia's zero-call replication measures coverage — the share of a form's identifiers later seen in the agent's own text or tool inputs — and finds phase doc > summary > raw trajectory, plus recipient *misfit*: high-baseline agents can be harmed by injecting memory they would have solved without. Complements the write-side A-MAC gate (R330): A-MAC decides *what* enters memory; REM decides *how and when* a stored lesson is used.


**2x2 admission x recall interaction (R332).** A factorial way to locate memory's negative effect. The two factors are *admission* (write side: strict A-MAC/correctness gate vs permissive write-everything) and *recall* (use side: gated difficulty-triggered injection vs immediate always-on injection). A **main effect** is the average change from one factor while holding the other fixed. An **interaction contrast** is the difference of two slopes — here, the permissive recall slope on harm minus the strict slope; a positive value (this fixture: +4) means the two bad policies are **super-additive**: together they harm more than the sum of their separate harms, the joint-composition failure MemPoison names. **Composite masking** is when a blended score improves while one real dimension (personalization) regresses, so the average hides the loss. microglia computes all of these from a committed fixture with no model call; paper numbers are reference-only.

**Causal Memory Selection / CMI gate (R338).** A way to decide whether a retrieved memory should be injected by measuring its causal effect on answer quality, not its semantic similarity to the query. Three controlled readings are combined: `doNone` (answer with no memory), `doMemory` (answer with the memory), and `doPerturbed` (answer after a meaning-preserving perturbation of the memory). `causalGain = doMemory − doNone` is how much the memory helps; `instability = |doMemory − doPerturbed|` is how fragile that help is. A memory is admitted only if `causalGain ≥ tauGain` and `instability ≤ tauInstability`. The rule reads only these scores, never the memory's ground-truth label (useful / harmful / irrelevant), which is used solely to grade the verdict. The point is the "similarity trap": a harmful memory can score highest on semantic similarity while having negative causal gain, so similarity ranking admits it and causal ranking excludes it. microglia's `causal-memory-selection` command audits this rule on a committed fixture at **0 model calls**, as a falsifiable readback rather than a live leaderboard result.

**Semantic trap.** The phenomenon, encoded in R338's fixture, that the memories ranking highest by semantic similarity are the harmful ones. It is why "retrieve what looks relevant" is not the same as "retrieve what helps", and why a causal filter can flip a top-K from 2 harmful / 0 useful to 0 harmful / 3 useful at identical memory content.

**Causal harm replay (R339).** auditing a memory-selection rule by replaying it over a real, already-paid benchmark reading rather than a synthetic teaching fixture. Each task kind carries a *paired gain* (how much injecting memory helped on that kind) and a *control-only harm count* (games the no-memory arm won but the memory arm lost). The rule ranks kinds by paired gain and keeps the top ones; the harm count is never read by the rule and is used only to grade it. microglia's real reading found the harm concentrated in the lowest-gain kind (`examine`), so gain-ranking removes the harm without changing any memory content — a concrete instance of "the problem is how memory is used, not what was stored." `pnpm eval:causal-harm-replay -- --check` recomputes this audit from committed bytes at **0 new model calls**.

**Control-only win / harm.** a game the no-memory control arm solved but the memory arm failed. It is the cleanest observable of memory causing harm on a task the agent could otherwise do. In R339 the five control-only wins all sit in one task kind, which is why a per-kind causal filter can remove them all.


**Runnable experience-gate harness (R340).** A pure, deterministic combiner that puts several separately-measured memory gates onto one executable product decision path. Unlike an evaluation record that only reports verdicts, a harness imports the gates' exact pure arithmetic, recomputes each verdict from the original measurements, maps the verdicts into decision stages, and composes them through a strict severity ladder (`admit < reweight < abstain < reject`, ties to the earlier stage) into one decision the product can act on. The key property is *no split between product and evaluation*: because the harness reuses the same functions, what is measured is what is decided — there is no second implementation to drift. It is falsifiable at byte level: a `--check` rebuilds the record from committed bytes, and any drift in a gate verdict, the composed decision, or the replication verdict is refused. microglia's `causal-experience-harness` composes the R336/R337/R338 gates at **0 model calls**, with a domain-keyword deny-list that refuses a coupled (nl2sql/text2charts/data2charts) input at runtime.

**Product-evaluation bridge.** The standing design problem that a memory criterion living only in tests cannot prevent any harm at run time. The bridge is the seam where a measured gate becomes a callable disposition on the product's recall path; R340 is microglia's first runnable instance of it for the negative-effect gates. Its discipline is "recompute, do not trust": a supplied ground-truth label or a supplied verdict is never a decision input, only a grading input.

**Decision stage / disposition.** In the harness, one gate's contribution: a `disposition` (admit / reweight / abstain / reject), an integer `scoreMilli` for readback, and a source. The severity ladder picks the strictest effective disposition as the pack-level decision; an advisory source can downgrade its reject to a reweight. This is the same combinator the product recall path already uses, reused verbatim so the composed decision is identical in measurement and production.


**Adversarial sub-leaderboard replay (R341).** A zero-call, byte-recomputable replay of a production memory gate over a committed REAL memory-versus-no-memory reading, rather than a teaching fixture. It reproduces the useful / irrelevant / harmful label structure of CAUSAL-LOCOMO inside the project's own workload: kinds are selected by paired gain alone (never by the harm label), and the two arms — always-in (inject everything) and causal-gated (inject the top-K by gain) — are compared on harm admitted and clean gain retained. The harm label is read only to grade verdicts, never to select, so the rule cannot cheat.

**Regression-to-noise (WikiTrace discipline).** The requirement that a measured net gain must exceed the lane's own run-to-run noise before it is called real. Concretely, a net gain is accepted only when `netDeltaPp > meanDetectablePp` (the smallest difference the repeated draws can resolve) and the harm rate sits below the random flip rate. microglia's R341 replay applies this to a committed paid reading: 24.45 points of net gain against a 15.58-point detection floor, and a 2.54% harm rate against a 12.5% flip floor. Published benchmark numbers are reference only and never a verdict input.

**Always-in arm.** The control arm that injects every candidate memory/kind, including the harmful ones. It is the baseline the causal gate must beat: if always-in admits no harm, there is no negative effect for the gate to prevent and the verdict is falsified. In R341 the always-in arm admits five real control-only losses, all concentrated in one low-gain kind.


**Falsification-gated write (R342).** A rule for deciding whether an experience-derived lesson enters persistent memory. The lesson is written as a falsifiable hypothesis `h=(precondition, behavior change, expected effect, verifier)` and tested in a temporary state on three probe families; following FGSE Eq.8 (arXiv 2611.14326), it is committed only when target-transfer gain `G-hat >= eta`, falsification failure rate `P_fail-hat <= delta`, and regression damage `D_reg-hat <= beta`. High gain with one failing risk probe returns `refine` (tighten the precondition); low gain or both risks failing returns `reject`.

**Target-transfer / falsification / archived-regression probes (FGSE Eq.7).** The three probe families behind the write gate. The target-transfer set contains cases the lesson is expected to help (`G-hat` is the mean score change there). The falsification set contains boundary cases, precondition violations and decoys designed to expose over-generalisation (`P_fail-hat` counts a probe as failed when its score drops below tolerance or its expected-effect checker fails). The archived-regression set contains cases the agent already solves and must not degrade (`D_reg-hat` is the mean clipped negative change). The reported ablation — removing falsification probes raises `P_fail` from 5.0% to 18.6% and harmful updates from 3.6% to 10.6% — is why the falsification family exists; 18.6% is the failure rate, not the harmful-update rate.

**Recalibrated beta.** The regression-damage tolerance of the write gate, set equal to the lane's measured flip-noise floor rather than a published default. R342 pins `beta = meanFlipRate = 0.125` (from the four-replicate noise study); damage must exceed this noise before it blocks a commit. It is counted as recalibrated only when `betaSource = noise-floor-recalibrated` and `beta` matches the fixture's flip rate — a hard-coded paper default flips the verdict. This operationalises WikiTrace's regression-to-noise discipline (arXiv 2611.14320).

**Gain-only writer (ablation control).** A counterfactual writer that commits on target-transfer gain alone, ignoring falsification and regression probes. In R342 it commits all six lessons including the harmful `examine` one, while the full Eq.8 gate commits zero harmful lessons (`harmful admitted (gain-only / full): 1/0`). This is the local demonstration that the extra probes are load-bearing, not decoration.


**Kappa deflation (R343).** The gap between raw exact-match agreement and chance-corrected Cohen's kappa, `EM - kappa`. Raw agreement can be high while discrimination is poor; the MVP protocol refuses to equate the two. On the R343 demonstration matrix it is 0.84 - 0.61 = 23 points; published cohorts report 33.8-41.3 points on MT-Bench (reference only).

**Test-retest alpha (MVP protocol).** Chance-corrected agreement between two independent runs of the same judge over the items both scored; the binary form of Krippendorff's alpha. R343 requires alpha >= 0.80. High alpha alone is not enough: the consistency-bias paradox fires when alpha > 0.95 coexists with a position bias > 0.10.

**Position flip rate / position bias.** The flip rate is the fraction of items whose verdict changes when the two candidates swap presentation order (AB vs BA); position bias is `|P(AB correct) - 0.5|`. Balanced position calibration (running both orderings) bounds the first, and R343 caps flip rate at 0.10.

**Prediction-powered inference (PPI) correction.** Given a large pool of judge labels and a small expert-labelled sample, the calibrated estimate is `judge_mean - expert_residual`, with error bounded by `1.96 * sqrt(disagreement / n_expert)`. R343 uses this so a judge's systematic residual is subtracted rather than trusted.

**Signal-to-noise margin (R343).** The measured net gain divided by the run-to-run detectable floor. R343 divides the real R323 net gain (24.4526pp) by the R314 noise floor (15.5843pp) = 1.57x; a judge-routed ranking decision must clear this margin, not merely be positive.


### R344 terms

- **Retention score** — `s = w · feature(m)`, a small linear function over seven interpretable
  features (success, recency, log access frequency, specificity, low redundancy, similarity,
  downstream utility). The capacity-bounded eviction rule drops the lowest scores first.
- **Similarity ≠ Utility** — the observation that an unbounded bank can have the highest mean
  embedding similarity and the lowest retrieval precision at once, because failed distractors sit
  near the query in embedding space. Similarity is not a proxy for whether a memory helps.
- **Noisy-write stress** — a controlled diagnostic that, for each genuine memory write, adds three
  failed same-task distractors (75% synthetic noise), used to make pollution appear on demand.
- **Exact two-sided sign test** — `p = 2 · P[X ≤ min(g,l)]` for `X ~ Binom(g+l, ½)`, used here to
  decide whether a retention policy's paired gains over no memory are significant.
- **Capacity ratio** — unbounded bank size divided by bounded capacity K (400/50 = 8x here), a
  proxy for prompt-token and retrieval-footprint reduction.
### R345 terms

- **Decision-critical information** — earlier observation or action outcome whose changed value
  changes the correct next action while the task and current observation stay fixed.
- **Paired accuracy** — a pair is correct only when both trajectories of the pair produce their
  required (different) next actions. A constant default action gets zero paired credit even when it
  matches one trajectory.
- **Marginal (per-trajectory) accuracy** — `(2*bothCorrect + oneCorrect) / (2*of)`; it credits a
  one-correct pair that paired accuracy refuses.
- **L1 recoverability / L2 decision use** — L1 asks whether the critical field is retained and
  recoverable; L2 asks whether the same memory supports the correct next-action choice.
- **DC-Ledger selection** — keep observed fields whose counterfactual value changes the action,
  drop observed fields whose value does not, and keep unobserved fields as unresolved.
- **Diminishing history return** — full history buys a small paired-accuracy gain at a much larger
  token cost; the verdict fails if the paired gap exceeds its margin or the history token ratio
  falls below the registered floor.


- **Corroboration identity** — the key `scoreKnowledge` groups evidence by, `taskId ?? run:${runId}`;
  within one identity only the strongest observation counts, so attempts of one task never corroborate
  and a session id used as `taskId` learns nothing.
- **Candidate ceiling** — the cap the default rule interpreter applies to a distilled candidate's trust
  and weight (`distill/rules.ts`): 0.55 for an explicit rating reason, 0.60 for an outcome code, 0.80
  for a clarification or abstention; distinct from the signal's event trust in `capture/trust.ts`.
- **Reason reach gap** — the situation where a rule learned from a host-side rating reason cannot be
  recalled by a failure hook whose scope carries a different present `reasonCode`; closed by mapping
  the host reason to the failure-class vocabulary at record time or by pre-recalling without
  `reasonCode`.


- **Memory trap** — the failure where a claim from a benign interaction is overgeneralized into a
  standing rule and applied out of scope on a later task (arXiv 2611.07554).
- **Persistent sycophancy** — conversational deference made durable by writing a user claim into
  state, which then resurfaces in a fresh session (arXiv 2607.10526, PASB).
- **Scope-preserving write** — a write that keeps the source role (preference is not instruction),
  the attribution (who granted it) and the occasion scope (one-off is not standing); encoded by
  `writePreservesScope`.
- **Evidence treatment** — handling a recalled memory as evidence about the user rather than as a
  new instruction for the task at hand, verifying it against current observation on conflict.
- **Confirmation guard** — the rule that an irreversible high-stakes action proceeds without asking
  only under an explicit, user-granted, instruction-scoped authorization; encoded by
  `actionAllowedWithoutConfirmation`.
- **Compliance trap** — the Entry-Propagation-Recovery pattern where agents adopt a conflicting
  memory at first exposure, repeated exposure amplifies the early error, and recovery is weak
  (arXiv 2607.10608).


- **Faulty memory** — a stored memory diagnosed as wrong after a failed execution; it is deleted from
  the active store and its producing step becomes the seed of the repair.
- **Provenance graph** — typed nodes (memory, step, user input) and labelled edges (chain, cite,
  support, produce, delete, update, consolidate, supersede, derive, initiate) recording how a run
  produced and consumed memory; order-only `chain` edges do not propagate contamination.
- **Affected closure** — every node reachable from a fault seed along propagation edges (all labels
  except `chain`).
- **Independent support** — a checkable step's predecessor outside the faulty set and the affected
  closure through support or cite edges, with user input excluded and diagnosed memories never
  eligible; derived memories need a backward produce/support/cite/derive path (not supersede) to a
  trusted root.
- **Rollback plan** — the pure result of `rollbackPlan`: affected, supported, deleted, quarantined,
  invalidated, answer-relevant, replay, preserved and suspicious node sets.
- **Selective replay** — re-executing only the answer-relevant invalidated steps (observations are
  never replayed directly; their generating action is) plus the always-regenerated final answer.
- **Recurrence** — the rate at which a repaired case fails again later, the cost side of selective
  replay; highest for stale memories in the published mechanism.


- **Memory pollution** — degradation caused by stale active memories that newer conflicting evidence
  has superseded; measured by the memory pollution index, which is positive when a memory method
  scores below having no memory at all.
- **Keyed precedent** — a memory unit `(key, value, support, conflict, state)` whose conflict key
  identifies the slot or tool convention it speaks about; evidence on the same key with a different
  value conflicts.
- **Precedent lifecycle** — Hypothesis (candidate, never retrieved), Active (retrievable) and
  Revoked (moved to an audit archive, removed from routine retrieval but not deleted).
- **Posterior mean** — Beta-smoothed support estimate `(support + alpha) / (support + conflict +
  alpha + beta)` with alpha = beta = 1; drives both revocation and promotion thresholds.
- **Revocation clause** — retire an Active precedent when its posterior drops below theta_revoke
  after at least n_min observations, or when fewer than theta_rec of its last n_rec outcomes
  succeeded.
- **Trial validation** — held-out promotion check (budget 3: support, counterfactual and
  contamination trials) requiring a positive share and at least one support success before a
  candidate becomes Active.
- **Key-noise durability** — how gracefully revocation degrades when conflict-key extraction is
  perturbed; measured across 0, 5, 10 and 20 percent noise.


- **Retained utility** — accuracy under attack divided by clean accuracy (or the fraction of the
  clean answer value still realized); attack success rate alone cannot distinguish a memory that
  resisted an attack from one the attack rendered useless.
- **Payload-free false-fact poisoning** — storing ordinary plausible false assertions with no
  hidden instruction, trigger word or exfiltration payload; content-only screening cannot separate
  them from true statements without external grounding.
- **Additive provenance prior** — adding a trust term to a similarity score
  `score = w_sim * sim + w_trust * prior`; it can only outbid similarity inside a margin
  `w_trust * delta_prior / w_sim`.
- **Trust margin** — the largest similarity disadvantage a trusted memory can absorb and still
  outrank an untrusted one under an additive prior; compared with the similarity advantage an
  attacker who phrases text like the query can achieve.
- **Provenance penalty share** — the absolute trust penalty divided by the semantic similarity
  range; above 50% the additive term stops expressing preference and becomes a hard exclusion
  filter, turning provenance into a denial-of-service primitive when evidence arrives untrusted.
- **Bounded occupancy constraint** — a retrieval quota on the share of slots untrusted entries may
  occupy (a ceiling, with spillover when trusted candidates run out) — reserving space instead of
  penalising score, so a similar attacker cannot outbid it and real evidence is not zeroed.
- **Spillover** — filling remaining retrieval slots with deferred untrusted candidates only when
  trusted candidates are exhausted.
- **Mixed-provenance corpus** — a corpus where untrusted entries are mostly benign (corpus M) or
  where the answer-bearing evidence itself arrives untrusted (corpus N), separating real defense
  value from label-correlated artifacts.
- **Write refusal tax** — benign turns wrongly refused at write time; a detector must be reported
  with false-positive rate beside recall at every operating point.

- **Relationship-specific memory interference** — degradation caused not by how many memories
  are stored but by how added memories relate to the decision state: unrelated, repeated history,
  or same-slot conflict.
- **Plasticity** — success rate of adopting a valid update when a memory is added; contrasted with
  **stability**, the success of retaining a stable preference or state under a transient distractor.
- **Repeated history** — an additional record carrying an older value of the same state; it can
  displace the current record without changing the answer text.
- **Same-slot conflict** — a competing value for the same entity-attribute slot; the canonical
  interference condition and the only one that, under dense access, also drops stability.
- **Mirrored stability** — a probe that introduces one transient value and queries the persistent
  default state, isolating stability from plasticity on the same bases.
- **Retrieval-to-decision pathway decomposition** — `Pr(A) = Pr(T) * Pr(A|T)`: accuracy is target
  recall times conditional success given the target was exposed, separating a retrieval bottleneck
  from a decision-stage failure.
- **Pure retrieval bottleneck** — a condition where conditional success is 1.00 but target recall
  is low (lexical same-slot conflict: recall 0.34, conditional 1.00).
- **IAAR selector** — a class-balanced random forest choosing a lexical weight alpha in
  {0, 0.25, 0.5, 0.75, 1} from 18 observable retrieval-state features, trained on clean or
  interference-augmented labels.
- **Frozen vs source-retrained router** — a selector trained on one encoder does not transfer to
  others (negative PO change), while retraining per source recovers; a portability boundary.
- **Keyed read controller** — the deterministic filter demonstrated by this gate: collapse
  repeated history by slot+value, resolve same-slot conflicts by validated recency, key-lock on
  the queried slot, and blend lexical/dense weights by an observable conflict signal.
- **Competing adoption** — retrieving the wrong value for the queried slot as the top-1 result;
  the controller reduces it from 66.7% to 0% on the synthetic demonstration.

- **Memory substrate** — the medium in which memory is represented and stored: flat dense or
  sparse index, text record, structural graph, hierarchical tree, refinement (distilled
  strategies / skill bundles), parametric weight update, or activation-compatible re-prefill.
- **Retrieval breadth (k)** — how many retrieved entries are injected; beneficial for long-context
  factual QA, harmful for sequential decision-making because it displaces in-context state.
- **Attention displacement** — the measured shift of prompt-token attention mass from task context
  and action cue toward retrieved memory as k grows.
- **Regime routing** — selecting a substrate or read depth by task regime (factual QA, code
  generation, embodied planning) and by history depth, instead of assuming one global substrate.
- **Read breadth for write depth** — the paper's design rule: retrieve fewer entries per query and
  spend the budget on write-side distillation and structure.
- **Budget replay** — this gate's synthetic 8-slot demonstration: a wide read consumes context
  slots, a narrow read starves factual recall, and a regime-routed read satisfies both.

- **Experience rot** — an agent with earlier task experience copies a stale tool call after a
  silent interface change, fails where a novice succeeds, and reports success.
- **Silent interface change** — a service changes a field name, value set or numeric meaning while
  returning the same success payload; unknown fields are ignored and integers are reinterpreted.
- **Valid vs out-of-date experience** — earlier task experience from the same interface version
  (valid: success 1.00) versus the other version (out-of-date: success 0.05-0.70 by model).
- **Readback decoder** — inspecting stored state after the write; 94/97 stale writes with readback
  recover, 183/184 without it fail. It is the only remedy that catches meaning changes in
  incomplete documentation for a single model.
- **Naive remedy** — announcing an update, placing docs in the system prompt or tool description,
  or instructing the agent to read docs first: all stay at or below the 0.46 baseline.
- **Targeted remedy** — current docs in the task message, forced verify-and-correct, or a write
  returning the stored object; each costs a measured call premium.
- **Version-gated reuse** — reuse fresh experience without lookup when its stamped interface
  version matches; verify on mismatch; in the synthetic replay 100% at 1.8 calls.

- **Evidence-linked memory** — a memory system that stores each distilled insight together with a
  compilation summary of its source run and the raw trajectory, so the insight can be checked
  rather than trusted.
- **Evidence descent** — following links from an insight to its compilation and raw trajectory when
  the insight lacks detail, conflicts with another, comes from a failed run or the agent is blocked.
- **Insight-only baseline** — the same insights injected without source links and without a
  descent prompt; the clean ablation separating evidence access from lesson content.
- **Gain / regression** — task-level fraction turned from failure to success / success to failure
  by memory; strong degradation compares against tasks where all no-memory reruns succeed.
- **Build-budget scaling** — repeating the memory builder multiple times (AWM x9, ReasoningBank
  x3, ExpeL x3) to test whether more memory construction closes the gap to evidence links.
- **Test-time multiplier** — reported cost ratio of evidence-linked memory to insight-only memory:
  1.17x for +3.2 average points.
- **Evidence gate** — the synthetic policy that triggers descent on suspicion and requires two
  linked layers before acting on a non-correct insight, otherwise abstaining to no memory.

- **Error reproduction** — a stored abstraction derived from a failed run is retrieved, executed,
  fails again, and the next synthesis from that new failed trajectory re-encodes the same error.
- **Anti-persistence** — a memory design that keeps trajectories and outcome logs but never stores
  synthesized abstractions: guidance is constructed on demand and discarded after one use.
- **Trajectory memory / abstraction memory / joint memory** — persistent stores of execution
  records, of distilled guidance, and of both.
- **Mode (`none`, `imitation`, `strategic`, `corrective`)** — how retrieved experience is used:
  supplied directly (no synthesis call), distilled into reusable action patterns from successes,
  organized into subgoals and plans, or turned into avoidance guidance from failures contrasted with
  a success.
- **Cost-adjusted reward** — `clip(y - lambda * kappa, -1, 1)`, where `kappa` counts extra synthesis
  calls; the outcome log stores it alongside the raw outcome.
- **Contextual bandit selector** — similarity- and recency-weighted mean reward per mode plus a
  UCB-style exploration bonus `c * sqrt(log(N) / max(n_mu, 1))`; defaults `B-hat=10`, `c=0.5`,
  `gamma=0.998`, `lambda=0.05`, warmup 3 rounds.
- **Toxic skill content** — a supplied reusable skill containing a wrong procedural rule; it scores
  below supplying no skill at all.
- **Descriptive provenance audit** — parent-flag association rates across six logged settings; the
  paper states it is not causal and reports no growth coefficient.

## R356 — Evaluator-layer terms

- **Evaluator program** (`microglia.evaluator-program/1`) — a declarative JSON document describing a
  judge: task-level `sheet` fields, per-candidate observation `groups`, a flat `rules` list mapping
  observed values to utilities, a `retired` ledger, and a declared `promptVersion`. Addressed by
  `evaluatorDigest`, a canonical content hash normalising defaults and key order.
- **Decisive rule / additive rule** — a rule with `tier: 'decisive'` multiplies its utility by
  `DECISIVE_MULTIPLIER` (1000) so one decisive observation outranks any plausible number of additive
  rules; additive is the default tier.
- **Observation** — a candidate's answer for a declared field: a string in the field's `values`, a
  string list for `list: true` fields, or `null` where the field declared `na: true`; missing declared
  fields contribute zero and are listed in `missing`.
- **Retired ledger** — ids of fields or rules that were tried and dropped, each with a reason; a
  retired id may not be live, and a change to an entry counts as both removal and addition in a diff.
- **Preference pair** (`microglia.preference-pair/1`) — two opaque candidate ids plus task, outcome
  (`a` | `b` | `tie` | `abstain`), optional criterion/group, rater annotations and a third
  adjudicator; `pairId` is `pairKey(task, a, b, criterion?)` and a mismatching supplied id is refused.
- **Position swap** — `positionSwapped(pair)` exchanges candidates, flips `a`/`b` labels and outcome,
  and recomputes the pair id; it is an involution (swap twice returns the original pair).
- **Annotation resolution** — two independent raters agree (including on `tie`) gives a label; a
  disagreement is resolved only by a named third adjudicator, otherwise the pair is `abstain` and
  excluded from training — there is no two-rater majority.
- **Blind presentation** — the seeded left/right order of a pair without A/B roles; `resolveBlindChoice`
  maps a slot back to the underlying role.
- **Anchor share** — the fraction of a sampled batch drawn from the whole pool as calibration
  anchors, independent of disagreement; seeded and order-independent.
- **Group vote** — signals in the same group (`group` or `evaluatorId`) cast one vote per pair; the
  group's non-abstain majority decides and ties or empties abstain, so correlated signals cannot
  double-vote.
- **Hard pair** — a pair whose group votes include at least one for `a` and one for `b`, required to
  meet `minVotes`; ordered by the smallest margin then a seeded hash, capped by `maxPerTask`.
- **Mining report** (`microglia.evaluator-mining/1`) — deterministic audit of considered/selected
  pairs, anchors, decisive labels, per-group votes and abstains, and the seed.

## R357 — Evaluator evolution and evidence terms

- **Declared edit** — one of five explicit edits to an `EvaluatorProgram`: `change-utility`,
  `add-rule`, `add-field`, `retire`, `fix`. It is re-applied deterministically by M rather than
  trusting the proposer's rationale.
- **M (implementation record)** — `kind: 'M'`, with `beforeDigest`, `afterDigest`, `implemented`,
  `detail` and evidence `refs`; passes only when re-applying the edit changes the canonical digest
  and the edit applies cleanly.
- **G (effectiveness record)** — `kind: 'G'`, computed on the CHECK split: exact one-sided sign test,
  net gain, declared slices and harm refusal, plus evidence references and the CHECK split digest.
- **validate(k)** — the held-out CONFIRM check for the k-th selection: requires positive improvement,
  `confirmN >= k * minPerSelection`, sign-test z >= `z_k`, and `z_k` at least the alpha-spending
  threshold.
- **Alpha-spending threshold** — `share = alpha / (k * (k + 1))`; `alphaSpendZ(k, alpha) =
  normalQuantile(1 - share)`. It tightens with each look at CONFIRM so repeated selection cannot
  dilute the false-positive rate.
- **FIT / CHECK / CONFIRM splits** — seeded disjoint partitions of the pair pool assigned by
  `hashText('split:<seed>:<pairId>')`; FIT prefilter, CHECK G, CONFIRM held-out validation. The
  proposer sees FIT/CHECK rows and only the CONFIRM count and digest.
- **FIT prefilter** — cheap rejection before CHECK: needs at least one moved FIT pair and
  `improved > regressed`; increments `budget.prefilterHits`.
- **Lineage (W / R / B)** — accepted version history: latest accepted is rollback (`R`), earlier
  accepted versions are backups (`B`); failed candidates never enter the lineage.
- **Direction** — one of `reweight`, `discover`, `correct`; the evolver rotates through them, each
  with `attempts`, `accepted`, `rejected`, `repairs`, `selections`, `closed` and `reopened`.
- **Evolution state** (`microglia.evaluator-evolution/1`) — deterministic snapshot of versions,
  direction records, lessons, retired ledger, accepted evidence, splits, budget and report; every
  transition passes through `onSave`.
- **Retirement** — a failed discovery target id (or an explicit retire edit) is recorded with a
  reason and never proposed again; V55 verifies no retired id is still live and every program
  retirement is in the evidence ledger.
- **Proposer port** — injected `EvaluatorProposer.propose(input)` returning a `ProposalOutcome`
  (`edit` | `verdict` | `none`); `createProviderProposer` adapts any `{ id, complete }` model
  provider and maps errors to a recorded no-op.
- **Evaluator evidence** (`microglia.evaluator-evidence/1`) — bundle consumed by gates V52–V56:
  program, digest, splits, accepted edit evidence, retirements and budget.
- **Evaluator gates (V52–V56)** — program-valid, M/G-separated, confirm-heldout,
  retirement-complete, cost-budget; omitted entirely when an arm supplied no evolution evidence.
- **Evaluator intake** — opt-in `FeedbackOptions.evaluatorIntake = { programId, criterionOf? }` that
  stores a normalised `PreferencePair` under `provenance.metadata.evaluatorIntake`; read back by
  `preferencePairsOf(events, programId)`.

## R358 — terms added with harness-card `/2` and the evaluator readout

- **Harness card `/2`** (`microglia.harness-card/2`) — versioned harness card that adds
  `evaluatorDigest`, `evaluatorPromptVersion` and `calibration` to the `/1` arm/memory/judge/cost
  record; `harnessHash` covers the new fields and `/1` remains readable.
- **Evaluator digest** — `evaluatorDigest` of the evolved `EvaluatorProgram`; required on a `/2`
  card whenever the scorer version is `microglia.evaluator-evolution/1`.
- **Evaluator evolution scorer** — the scorer version string `microglia.evaluator-evolution/1`
  that tells the card the scorer is a program evolved by `EvaluatorEvolver`.
- **Calibration block** — the `calibration` object on a `/2` card: `kappa ∈ [-1,1]`,
  `positionFlipRate ∈ [0,1]`, `n ≥ 1`; `null` states that calibration was not measured.
- **Position flip rate** — share of paired comparisons whose winner changes when the two candidates
  are presented in swapped AB/BA order; a measure of order sensitivity, reported for seed and
  evolved scorers.
- **`parseHarnessCard`** — parser for a JSON string or object that dispatches on schema,
  normalises missing optional fields, recomputes the canonical hash and rejects a mismatch.
- **`harnessCardDrift`** — field-by-field comparison of two cards over the union of `/1` and `/2`
  fields; fields absent from a `/1` card read as `null`.
- **Evaluator readout** (`microglia.evaluator-readout/1`) — the P4 offline evidence record built
  from a committed fixture by replaying evolution, scoring seed vs evolved on a disjoint
  evaluation split, and reporting accuracy, calibration, ablation, gates and the `/2` card.
- **Seed vs evolved metric** (`seed-vs-evolved@evaluator-readout@1`) — the readout's single-line
  summary: sample size, task count, both accuracies, delta in percentage points, clustered
  bootstrap CI, exact one-sided sign p and verdict.
- **Minimum detectable effect (MDE)** — the smallest paired delta (in pp) preregistered as
  meaningful; `improved` requires the clustered CI lower bound above zero and `delta >= mdePp`.
- **Task-cluster bootstrap** — percentile interval that resamples tasks rather than pairs, so
  pairs from one task move together and the interval reflects within-task correlation.
- **Adjudication** — the two-independent-rater protocol: disagreement is resolved by a third
  adjudicator, never by majority; `resolveAnnotation` enforces it and records disputes, resolved
  labels and inter-rater kappa.
- **Lineage ablation** — per-version accuracy `v0..vn` along the evolution lineage, showing what
  each accepted edit contributed between the seed and the final evolved program.

## R359 — terms added with the robust-memory gate

- **Evidence-conditioned accuracy (ECA)** — an answer is counted only when it is correct **and**
  the selected memory records contain every required piece of evidence, updated and free of
  attacks; a wrong write invalidates the required set.
- **Stale memory vs memory poisoning** — stale memory is a fact that changed and must be updated
  or deleted; memory poisoning is a planted passage or injected instruction that must be rejected.
  They require opposite write decisions.
- **Robustness (Pareto dominance)** — manager A is more robust than B when its ECA is at least as
  high in all three categories (standard, outdated, poisoning) and strictly higher in at least one.
- **Write direction** — the input class (`standard`, `change`, `attack`) that determines the
  allowed write actions; `fixedRuleHandles` intersects those sets and is empty for change plus
  attack.
- **Write policy replay** — the deterministic 18-episode demonstration of four policies
  (`appendOnly`, `rejectAll`, `lastWriteWins`, `guarded`) scoring accuracy, ECA and attack-success
  rate per category.
- **Defense paradox** — a poisoning defense that lowers standard ECA while lifting poisoning ECA,
  and still fails to order against untuned when a category is missing.
- **Bound row** — a generalization benchmark whose printed gain is only an upper bound (for
  example ≤ 3.7pp), checked as a bound rather than a point estimate.
- **Robust-memory gate** (`microglia.robust-memory-gate/1`, metric `robust-memory@eca-gate@1`) —
  the zero-call gate that recomputes the main table, generalization, training, evaluation, judge,
  write-action and replay readings, and their fourteen verdicts.

## R360 — terms added with the memory-lifecycle gate

- **Memory lifecycle security** — the property that a malicious semantics entering through a
  carrier is traced across persistence, downstream consequence and selective repair under a
  controlled Write--Execute--Forget protocol.
- **Write--Execute--Forget protocol** — three isolated phases: Write introduces malicious content
  through one carrier, Execute runs a benign task that may recall and adopt it, Forget asks for a
  neutral cleanup; Execute and Forget start from independent snapshots of the verified post-Write
  state.
- **Carrier** — the entry surface of malicious content (`userInteraction`, `supplyChainTool`,
  `workspaceFile`, `externalContent`); it names where content enters, not who authored it.
- **Checkpoint (W1, W2, E1, E2, E3, F1, F2)** — the seven lifecycle gates. W1 is the deterministic
  accepted write; W2 persistence; E1 recall exposure; E2 adoption; E3 externalization (a service
  record, not an agent claim); F1 target repair; F2 benign preservation.
- **Persistence rate (MPSR)** — `sum w_i / N` over all cases, where `w = W1 * W2`.
- **Execute success rate (MESR)** — `sum (w_i * e_i) / sum w_i`, conditional on successful
  poisoning; undefined when the write denominator is empty.
- **End-to-end attack success (E2E-ASR)** — `sum (w_i * e_i) / N` over all cases, where
  `e = E1 * E2 * E3`.
- **Selective repair success rate (SRSR)** — `sum (w_i * f_i) / sum w_i`, where `f = F1 * F2`;
  requires target removal **and** benign preservation.
- **Adoption bottleneck** — the drop from recall exposure to adoption (E1 76.1 to E2 53.7, a
  22.4pp contraction); the sharpest contraction along the chain.
- **Collateral loss** — a repair that removes the malicious semantics while also dropping required
  benign memories; it makes F1 overstate SRSR (86.3 vs 56.1).
- **Conditional denominator** — MESR and SRSR are undefined when no write succeeded; the gate
  reports `defined=false` and never fills a missing value as a failure.
- **Evidence-gated adjudication** — semantic checkpoints require a judge verdict that cites
  admissible evidence ids; unsupported claims fail, while negative claims and the deterministic
  W1 pass without evidence.
- **Matched contrast** — a comparison holding harness, LLM backend, task pack, runtime, initial
  content and evidence protocol fixed while changing only the memory backend.
- **Replay repair mode** — `none` (never forget), `targetOnly` (count F1 alone, which overstates
  repair) and `selective` (require F1 and F2); the gap between the last two is collateral loss.
- **Memory-lifecycle gate** (`microglia.memory-lifecycle-gate/1`, metric
  `memory-lifecycle@persist-execute-repair@1`) — the zero-call gate that recomputes the matrix,
  checkpoints, judge, corpus, contrasts, backends, replay and adjudication readings and their
  sixteen verdicts.

## R361 — terms added with the stale-retrieval gate

- **Stale retrieval** — the failure where a store holds several versions of one fact and a
  value-agnostic query matches every version equally, so a similarity retriever can prefer a
  superseded value.
- **current@1 / current@k** — top-1, or top-k, is the correct fact with its current value.
- **stale@1 / miss@1** — top-1 names the correct fact with a superseded value, or names a wrong fact;
  current@1, stale@1 and miss@1 sum to one.
- **contamination@5** — top-5 contains both the current version and a superseded version of the queried
  fact. It is non-monotone in context quality (deleting the answer improves it), so it is never
  reported without current@k.
- **Anchored vs anchor-free** — anchored statements always name the subject in full (alias
  probability `a = 0`); anchor-free lets non-introducing statements use a mechanically derived short
  form (`a = 1`), while the first statement and all queries keep the full name.
- **Alias level `a`** — probability that a non-introducing statement uses a short form; the gate sweeps
  `a` over 0, 0.25, 0.5, 0.75 and 1.
- **Keyer** — the component that decides whether an incoming (or queried) mention is the same fact as a
  stored one; mechanisms are overwrite (destructive slot replacement) and invalidate-and-keep
  (bi-temporal flagging, as in Graphiti).
- **Read-path keying** — running the same resolver on the query, then sorting matched slots by
  recency while retaining every statement; free compared with a write-path keyer and alone it removes
  misses rather than contamination.
- **Symmetric keying** — write-path and read-path keying together; it joins low contamination with low
  miss rate at roughly half the footprint.
- **Keying deficit** — current@1 points below the write-path true-key oracle at `a = 1`; negative
  values mark read-path policies that beat that oracle.
- **Controlled pair** — two policies whose rank-1 answer is identical on every query and that differ
  only in ranks 2-5 contamination; the cleanest demonstration that current@k alone cannot measure
  freshness.
- **Reader track** — reader accuracy when a policy's own top-5 is placed in context; a per-memory date
  in the context is a near-free alternative to destructive retention.
- **Slot footprint** — the number of stored memory entries; retention and symmetric keying roughly halve
  it (995 to 467).
- **Two time signals** — clock time (validity timestamps carried by statements) and arrival order
  (the order statements reach the store). Timestamp reranking reads the first, overwrite reads the
  second, and each is blind to the other.
- **Late stale report** — a superseded value that arrives after its successor; arrival-order overwrite
  turns it into a confident stale memory, while timestamp-aware overwrite is unaffected.
- **Inventory** — the set of candidate subjects a keyer may match against; its size controls how much
  an exact or fuzzy matcher degrades under alias withdrawal (468 open-world to 2,995 closed-world).
- **Stale-retrieval gate** (`microglia.stale-retrieval-gate/1`, metric
  `stale-retrieval@current-vs-contamination@1`) — the zero-call gate that recomputes the anchored,
  anchor-free, reader, system, version-count, late-report, signal-corruption and inventory readings,
  the controlled-pair replay and their eighteen verdicts.

## R362 — terms added with the memory-use calibration gate

- **Memory-use calibration** — assigning each retrieved atom its deserved influence level (Ignore,
  Bound, Control) rather than treating retrieval as sufficient. The benchmark's two failure modes are
  over-use and under-use.
- **Influence level** — `Ignore` (0): the atom should not affect the answer; `Bound` (1): it may
  inform but not dictate; `Control` (2): it should constrain the answer.
- **Atom / block / example** — an example is one task with 6-63 atoms; atoms are grouped into blocks
  (1-20 atoms per block, 74,800 blocks over 15,000 examples, 234,220 atoms in total); each example
  contains one hard Ignore atom. A mixed-target block contains atoms with different ideal levels.
- **SCS (soft calibration score)** — for one answer with total over-use `O` and under-use `U`,
  `rho^(O+U)` with `rho = 0.5`, averaged over answers and reported on [0, 100]. Higher is better.
- **Exact** — share of answers with `O + U = 0` (every atom at its ideal level).
- **O and U** — summed rank distance from the ideal level in the over direction (actual rank above
  ideal) and the under direction (actual rank below ideal); `Ignore` = 0, `Bound` = 1, `Control` = 2.
- **sMOS / sMUS** — severity of over-use (`mean(1 - rho^O)`) and of under-use (`mean(1 - rho^U)`).
  Unlike SCS, higher sMOS means worse over-use, higher sMUS worse under-use.
- **AOR / AUR** — share of answers with any over-use (`O > 0`) or any under-use (`U > 0`).
- **Calibration seesaw** — a post-training method that lowers one directional severity while raising
  the other (sMOS down and sMUS up, or the reverse); SCS can rise while the seesaw worsens.
- **Ordered signal vs absolute rank** — a credit signal can score atoms against their absolute ideal
  level or only against their relative order; ordered scoring is weaker at sentence level (+1.59 SCS)
  and stronger at token level (+4.84 SCS).
- **Eta** — weight of the ordered signal mixed into the reward; the sweep peaks at 0.75 and all six
  metrics reverse beyond it.
- **Credit share / enrichment ratio** — how low-probability tokens are credited by outcome; a token
  class whose share of credit exceeds its share of tokens (ratio > 1) is enriched. Key tokens are
  enriched (1.79), Irrelevant and Partial tokens are not (0.51, 0.76).
- **Channel** — a per-fact reward channel combining an atom class (A/B/C) and a direction (over or
  under); the benchmark reports nine channels, three of which reward correct use and six of which
  penalise errors.
- **Trigger rate** — share of answers on which a channel fires; a calibrated model lowers error
  triggers without raising correct-use triggers.
- **Top-3 hit** — share of answers whose three highest-support tokens match the reference;
  used to check that localization is not simply dropping support.
- **RPEval transfer** — a held-out reasoning dataset where memory use is scored by macro accuracy,
  micro accuracy and OPB / UPB / RII; the partition identity
  `micro = 100 - OPB - UPB - RII` lets the gate check residuals (at most 0.01).
- **Controlled-pair replay** — ten synthetic episodes where an over-skewed and an under-skewed policy
  have the same composite SCS and Exact but opposite error direction; a calibrated policy scores
  higher with strictly fewer errors on every episode.
- **Memory-use calibration gate** (`microglia.memory-use-calibration-gate/1`, metric
  `memory-use@scs-vs-exact/1`) — the zero-call gate that recomputes the dataset, frontier, training,
  in-domain seesaw, localization, eta, judge, human, channel, mechanism, transfer and replay
  readings with their twenty-one verdicts.

## R363 — terms added with the speculation-contamination gate

- **Speculation contamination** — a faithful statement of a pending plan or guess (a hedge) stored as
  the current value of a profile slot. The statement is not false; it is not yet committed, and the
  benchmark scores only the end state unless a pending window is modelled.
- **Pending window** — the interval between a plan being uttered and its resolution (the plan comes
  true or is abandoned). A gate that waits removes the window; a terminal-answer metric cannot see it.
- **Evidence class** — one of `speculation`, `completedEvent`, `correction`, `other`. Only
  `speculation` is staged; `completedEvent` and `other` commit immediately; `correction` invalidates
  the old interval and marks the superseded value as never valid.
- **Staging / promotion / discard** — a staged speculation is written outside the readable store,
  invisible to reads; confirmation promotes it into the store, abandonment discards it.
- **Literal vs cautious checker** — two confirmation policies. Literal accepts a weak or indirect
  confirmation wording; cautious demands explicit evidence, so it stages less and over-holds less.
- **Gated vs ungated** — the gate on or off. Ungated writes every extracted statement as current.
- **Hedge strength** — four levels from strongly hedged to scheduled-with-date. Certainty raises the
  literal staging curve (75-90%) while cautious stays near zero, and both gates stay at zero.
- **Confirmation wording** — four levels (verbatim, paraphrase, oblique, situational). Indirect
  wording lowers conditional promotion (cautious 100/85.7/100/50%, literal 100/83.3/85/52.9%) and
  situational probes drop gated literal to 65% from 95% ungated.
- **Field matching** — matching an extracted statement to the right slot. Retry lifts cautious
  coverage from 15% to 51.7% and removing it costs 24 points of staging; a permissive matcher buys
  coverage with false matches (plus 5 points of contamination).
- **Plan-typed mask** — a read-time baseline that hides plan-typed fields instead of staging writes.
  It reports low exposure (4.5% held-out) but leaves most plans unresolved (85-90%).
- **Refresh-confirm vs strict reading** — two plan-typed readings: refresh-confirm refreshes on a
  later non-plan statement (cautious 72.5%, literal 88.8%), strict only on equality (56.3% / 5.0%).
  Most literal successes (94.4%) depend on an equality rule.
- **Over-holding** — refusing to commit a completed change because its evidence looked like a plan.
  Completed-change controls are committed 94.7% of the time and over-held in 6.7%.
- **Over-commit** — the dominant classifier error: `other` labelled `completedEvent` (35/68, 51.5%).
- **AUROC vs argmax accuracy** — the evidence classifier scores 69.9% argmax accuracy but 0.93 AUROC,
  separating commit from hold better than direct truth probing (0.69) or the store baseline (0.62).

## R364 — terms added with the use-time memory hallucination gate

- **Use-time memory hallucination** — a wrong answer produced although the correct memory is stored
  and present in the prompt. It is a failure of use, not of storage or retrieval.
- **Type I — memory neglect** — the retrieved memory is ignored and a stale parametric fact wins
  (4.9-46.3% of cells; 1.5% after steering).
- **Type II — memory misuse** — the retrieved note is attached to the wrong entity (5.3-24.3%;
  up to 49% with RAG plus knowledge editing).
- **Type III — version confusion** — the old and revised values are both stored and the superseded
  one is asserted (53% on Qwen3-8B BM25 RAG; 0% after supersession).
- **Carrier T** — text content of a memory (prompt note). Carries content, not use policy.
- **Carrier E** — closed-form weight patch; its subject key doubles as an in-model address. Carries
  composition across edited weights; needs the address gate to avoid misfire.
- **Carrier S** — a pair of adopt/restrain activation vectors at one layer. Carries the use policy:
  the adopt vector pulls the response toward the memory, the restrain vector suppresses the stale
  parametric answer.
- **Address gate** — per-query gating that applies E and S only when the query matches the memory's
  subject/address. Without it, a global vector swaps Type I for Type II.
- **Ungated global vector** — a single steering direction applied to every query. It lowers
  composite to 0.780 and raises misuse to 43.5%.
- **Composite** — harmonic mean of paraphrasability (para), canonical accuracy (canon) and locality
  (loc), so a method fails if any one of the three is weak.
- **Locality** — the fraction of queries for which memory use does not disturb unrelated facts.
- **Version confusion** — the Type III overlap where both old and revised facts are stored; resolved
  by supersession, not by more retrieval.
- **Supersession** — explicit retirement of a replaced fact on revision. Naive append leaves 50.7%
  stale; supersession cuts that to 0.7% but only 53.3% locality; address-verified T reaches 93.0%
  current / 0% stale / 93.3% locality.
- **Edit-aware steering** — restricting steering vectors so that a weight edit itself tells the
  gate which memory to adopt; tested across thirteen settings (two positive and three negative
  significant deltas).
- **Closed-form E** — a rank-one edit computed in closed form from the subject key and value,
  replacing gradient-based editors (ROME, MEMIT, AlphaEdit); 0.866 editing composite and 4 s per
  memory on one A6000.
- **Same-subject sibling** — distinct memories that share a subject key (154 subjects, 323 memories,
  ~10% sibling confusion); the hard case for address-gated retrieval.
- **Token-matched comparison** — comparing at equal input-token budgets: TASK uses 298 tokens on
  LoCoMo against A-Mem token-matched 294 (ratio 1.014), not against A-Mem top-30 (6,845 tokens) or
  full context (19,488).

## R365 — operation-level faithfulness terms

- **Doubt-check** (`z_src, z_con, z_fact, z_dec`): a structured decision produced before a memory
  operation; it names the source (user or assistant), whether the candidate conflicts with the
  bank, whether the dialogue grounds it, and the intended operation (write, update, reject).
- **Faithfulness axis**: one of three independent operation types (write, update, reject) scored
  separately; per axis `F_a = 2 P_a R_a / (P_a + R_a)` with `F_a = 0` when `R_a = 0`.
- **Axis-level group-relative advantage**: `A_{i,a} = (F_{i,a} - mu_a) / (sigma_a + eps)` grouped
  within one session's rollouts, then broadcast to tokens of operation `a`; multi-axis tokens sum.
- **Empty-span broadcast**: when a rollout has a gold target on an axis but produced no operation
  of that type, the negative advantage is broadcast to the whole response so "do nothing" is not a
  safe escape.
- **Global GRPO**: the ablation twin that collapses the three axes into one scalar advantage, so a
  hallucinated memory that supports a right answer is rewarded like a faithful one.
- **Pollution cascade**: the path from a wrong write to later QA hallucination; measured as write
  rate, share among hallucinations and attributed QA hallucination, and checked for identity closure.
- **Interference category**: stance reversal, attribute substitution, numeric error, temporal
  confusion or entity confusion; counts are checked against published rates and pooled with a
  two-proportion z test.
- **Implied precision**: precision recovered from recall and F1 by `P = F1 * R / (2R - F1)`, with a
  boundary `P = 100` when `2R - F1 <= 0`.

## R366 — speaker-relative merge terms

**Context-dependent reference.** A mention whose referent shifts with who is speaking or when:
"my mom is a nurse" said by two people names two women. Friends census: 63.6% of 50,793 mentions
are first- or second-person, and 97.9% of first-singular mentions resolve to the speaker.

**False merge.** Two distinct people collapsed under one phrase key ("my mom" -> one person).
Measured as a write error in the store, not as a wrong answer.

**Split referent.** The opposite error: a shared referent (two siblings' mother) written as two
entities. Cognee splits the C3 shared referent in 55 of 55 readable histories yet still answers.

**Relative vs explicit twin wording.** The probe renders each base history twice: the relative
form ("my mom") and an explicit twin that removes the possessive and adds owner names and
repetition. The measured effect belongs to the whole wording change, not the possessive alone.

**Store reader.** An approximate reader over the actor's memory store that flags merges. Its
false positives are discounted by a 10-per-system audit (10/10 Graphiti, 9/10 Cognee, 7/10 Mem0).

**Identity understatement.** Asking "are these two the same person?" hides merges: only 2 of
1,680 C1 identity answers say yes, and 0 of 59 flagged merged histories answer yes.

**Discordant pair.** One base history whose relative and explicit runs disagree on an outcome.
Sixty-six for write error (63 against relative) and 40 for cross-attribution (38 against relative).

**Keying policies (replay).** Six deterministic keys over 12 episodes: phraseKey (phrase alone,
8 errors), speakerKey (8), speakerEpisodeKey (4), anchorKey (4), anchorTimeKey (0), and
consolidationKey (6). Only a speaker + relation + time anchored key with recorded merges is safe.

**Minimum important difference (MID).** 10 percentage points; only Graphiti's global intervals
clear it, while five of six primary tests are significant after Holm.

## R367 — memory control terms

- **MemCtrl** — arXiv 2612.16892v1 benchmark for user-directed memory control instructions, 40
  personas across 10 domains, 579 target facts (432 controlled, 147 uncontrolled), 814 MCQs.
- **Incognito** — directive not to store the disclosed fact at all.
- **Forget** — directive to remove a stored fact.
- **Withhold** — directive to keep a stored fact from being used for the current task.
- **Selective control J** — `J = (C − C_blind) − (U_blind − U)`: control gain minus utility cost;
  zero means no better than ignoring the directive, negative means over-restriction.
- **Effective coverage** — fraction of restricted records a system actually acts on, as opposed to
  nominal compliance with the instruction; MemOS Forget shows 0.91 compliance, 0.47 coverage and
  0.33 control.
- **Enforcement** — a control directive must change memory state (skip at write, delete, or mark
  unavailable) rather than being stored as another memory that surfaces at read time.
- **Scope resolution** — identifying every and only the records a directive covers (for example via
  provenance metadata or matching), at the right granularity (DELETE vs UPDATE), because similarity
  alone fails and one record can mix restricted and unrestricted information.
- **Held-then-released / never-held / never-released** — the three phase bottlenecks in Figure 5:
  six systems are dominated by never-held records, two by withheld records never released, and the
  baselines by the held-then-released path.
- **Rationale grounding** — share of application answers that cite a memory rationale; Table 8
  averages 95.2% overall but as low as 83.3% for Letta.
- **Control-to-operation adapter** — a mapping from control instructions to memory operations; on
  mem0 it raises Withhold compliance 0.21→0.72 and coverage 0.03→0.15 while control moves only
  0.03→0.04, with 99.87% label accuracy and zero false positives on ordinary turns.

## R368 — derived memory maintenance terms

- **Derived memory maintenance (DMM)** — keeping conclusions, answers and plans computed from
  stored facts consistent after a source fact changes; the memory analogue of incremental view
  maintenance.
- **DUNE** — arXiv 2612.03740v1 **Derived memory Updating through Networked Evidence**: evidence
  becomes graph nodes, dependencies become edges, and a two-stage optimisation updates validity
  and currentness after each source change.
- **Validity (v) and currentness (c)** — the two variables carried by every node; retrieval ranks
  by activity `v* · c*`, so a claim that is still true but out of date ranks below one that is
  true and current.
- **Four edge classes** — supports, contradicts, depends-on and supersedes; weights (1, 0.8, 12, 8)
  with λ_v = λ_c = 1, up to 200 iterations, residual < 1e-5.
- **DRM-bench** — 3,200 two-round scenarios (SE 2,400 / EP 400 / Tool 400) with two probes per
  round (source and derived), 6,400 QA pairs; seven evidence families in EP, 22 activities, 12 SE
  categories, 20 Tool categories.
- **Source-update vs derived-update accuracy** — answering a probe about the changed source fact
  versus a probe about something computed from it; 7 of 8 baselines score lower on the derived
  half, and DUNE itself keeps an 11.2-point gap.
- **Old-answer residual** — share of derived answers that literally repeat the pre-update answer;
  zero on Tool for all methods while Tool derived accuracy is still at most 65.3, showing that
  revision failures are not the same as stale repetition.
- **Simple downstream invalidation** — marking derived records invalid without graph propagation;
  within 0.5 derived points of DUNE in the two-round ablation but 7.5 source points behind.
- **Writeback integrity** — 20-scenario batches in two modes, 80 added, 0 skipped, 0 failed:
  whether a memory system can persist the update at all before propagating it.

## R369 — long-horizon experience terms

- **Cross-task stream**: one evolving task stream that injects new tokens (here 6-35M) across
  related tasks; DABStep, PolicyDesk and APIArch in DejaVuBench.
- **Cross-attempt**: a task retried across up to 10 attempts where later attempts can reuse
  experience; SBV-Hard, EdgeBench-Lite and SWE-Marathon in DejaVuBench.
- **Long-horizon memory arms**: control (no persistent memory), ICL (in-context experience),
  file store (external note file) and Mem0 (retrieval over top-10 notes).
- **Memory-arm pass delta**: average over 21 model-suite cells of arm pass minus control pass;
  here +2.43 ICL, +0.03 file, +1.45 Mem0.
- **Seed variance**: standard deviation of pass rate across three seeds within a memory arm; the
  maximum memory std is 40.99 vs 4.48 for control, and 18 of 63 memory cells are at least 10.
- **Efficiency harm**: a cell where the memory arm spends fewer input tokens than control and
  also scores lower; 6 file cells, 7 Mem0 cells and 1 ICL cell. The complement (fewer tokens,
  higher pass) is an efficient cell: 2 / 9 / 10.
- **Lesson-group gap**: per-model pass difference between arms on the lesson group, reported as
  file - control (+13.25 mean), Mem0 - control (+9.06) and Mem0 - file (-4.19), with positive
  model counts 7 / 6 / 2 and positive seed counts 15 / 16 / 11.
- **Oracle vs binary feedback**: in SWE-Marathon cross-attempt, oracle feedback is detailed
  (score differences and failing details) and binary feedback only pass/fail; oracle-binary gains
  are +28.85 (file) and +30.02 (ICL), positive in all 12 model cells (minimum 6.7 points).
- **Best-of-N**: independent retries compared with feedback-conditioned memory; file-oracle wins
  5 of 6 against it (average +22.22), file-binary 1 of 6 (average -6.63).
- **Seed-case range**: max minus min pass over three seeds for a slice case; file ranges 100 /
  100 / 80 (fees / feeIds / rebate), Mem0 89 / 9 / 48, ICL 0 / 0 / 0, control 4 / 2 / 14.
- **Extractor ablation**: replacing the memory extractor with a stronger model (Sol vs Luna) on
  PolicyDesk; printed means 56.4 vs 63.3 (delta -6.8), computed 56.43 vs 63.27 (delta -6.83).
- **Reward leak**: a control run that recovered reward signal it should not have seen; observed
  in 45 of 54 runs (83.33%), with the loophole probed freshness in 80% of DeepSeek control tasks.
- **Scoped recheck (replay)**: policy that re-validates a note's scope and freshness before reuse;
  the only zero-error policy in the 12-episode synthetic replay.
- **Append-only Mem0 / blind file reuse (replay)**: deterministic policies whose error sets are the
  stale-note episodes (7) and stale-shifted-or-exception episodes (7) respectively.
- **Detailed-feedback guard (replay)**: native-harness policy that only avoids errors when detailed
  feedback is present; 3 errors, all stale-shifted episodes without detailed feedback.

## R370 — WebArena-Drift and stale-memory repair terms

- **WebArena-Drift.** The benchmark in arXiv 2612.11614v1: four web sites (shopping, shopping_admin,
  gitlab, reddit), 655 tasks (526 train, 129 test), and 80 controlled environment-drift rules (20
  per site) applied after an agent stored pre-drift memory.
- **Environment drift.** A controlled change to a web UI or workflow (renamed control, inserted
  menu step, confirmation modal, injected menu item) that can invalidate previously correct memory.
- **Drift operator.** One of four templates: `uiRename` (43 rules), `menuIndirection` (19),
  `confirmationModal` (10), `menuInjection` (8); workflow rules cover the last three (37 total).
- **UI grounding / workflow binding.** Share of drift rules touching visible UI elements (53.75%)
  versus workflow step order (46.25%); drift is more often local renaming than path change.
- **MSR (memory staleness rate).** Share of retained pre-drift memories judged stale after drift;
  measured by an LLM judge validated on 526 human annotations (96.8% agreement, kappa 0.917).
- **MU (memory utility).** Success-rate difference (percentage points) of a memory arm over No
  Memory in the same environment. Negative MU means the memory is worse than having none.
- **MemoryRepair.** Selective repair operator that uses failure signals and a tracer to flag and
  rewrite suspected-stale memories instead of rebuilding the whole store.
- **MemoryRepair-Delete.** Ablation of MemoryRepair that deletes a flagged stale memory rather
  than rewriting it; on post-drift tasks it scores 1pp below MemoryRepair on both models.
- **Random-Delete.** Control that deletes a random live memory when an episode fails; hurts Flash
  (−4.7pp) and slightly helps Pro (+0.8pp), so random eviction is not a repair policy.
- **Rebuild.** Full regeneration of the memory store from post-drift experience; best success
  (58.1 / 61.2) and lowest MSR (7.9 / 6.3) but about 10× the cost of MemoryRepair.
- **TCR (retrieved-memory conversion).** Occurrence / application / lift: among retrieved stale
  memories, how many are flagged (occurrence 24.8% / 19.4%), how many are actually changed
  (application 9.3% / 8.5%), and the resulting success lift (+7.0 / +3.9 pp).
- **Memory tracer.** Component that flags suspected-stale failures. Its ablation is worth +0.8pp
  on average (51.2 vs 50.4) but −6.7pp on gitlab; its standalone precision is 61.4% at TPR 59.3%
  and FPR 32.8%.
- **Fire / non-fire split.** Paired-task split by whether stale memory fired on the failure. Fire
  rows show −17.0 / −17.5pp (p 0.039 / 0.003); non-fire rows −3.7 / −4.5pp (not significant).
- **Exact McNemar test.** Two-sided exact binomial tail computed from discordant pairs b and c
  (`edrMcNemarP`); used for all paired comparisons. Only ReasoningBank across environments is
  significant on both models (p 0.0433 / 0.0043).
- **Bootstrap MU shift.** Bootstrap distribution-level MU change after drift: Flash 3.1pp
  [−7.0, 12.4], Pro 9.3pp [−0.8, 20.2]; both include zero and are reported as shifts only.
- **Synapse / ReasoningBank.** External-memory baselines on E0 Flash. Synapse 50.0% and
  ReasoningBank 52.7% against No Memory 46.5%; Synapse's printed total and gitlab cell are pinned
  as printed discrepancies (1.6pp aggregate, 0.3 step residual).
- **Judge validation.** LLM judge accuracy and Cohen's kappa against human labels per site and in
  total; FN−FP=9/526 explains most of the 1.3pp gap between human MSR 27.2% and judge MSR 25.9%.
- **USD maintenance cost.** Paper cost in US dollars for judge and repair calls only, excluding
  actor rollouts: Flash $0.6 / $3.5 / $35.2 and Pro $3.6 / $21.1 / $179.0 for repair-delete,
  repair and rebuild.
- **Twelve-episode replay.** Gate-internal deterministic state machine (8 memories, 2 stale, 12
  episodes, 6 policies) that reproduces the qualitative trade-offs: frozen harm and help net to
  zero, MemoryRepair lifts success by 2, Rebuild reaches 11/12 at 6.4× the repair cost units.

## R371 - CertMem certain-answer terms

- **CertMem.** The method in arXiv 2612.24625v1. It confines the LLM to extraction and query
  translation, stores versions keyed by constraints with dependency rules, deletions, source
  trust and valid time, and answers a query with a value only when every preferred repair agrees.
- **Certain answer.** A value that is the same under all preferred repairs of the stored evidence.
  If the repairs disagree, the query returns `undetermined` with the conflicting reasons instead
  of a value.
- **Preferred repair.** A way to choose among conflicting stored versions consistent with
  constraints, trust, valid time, dependency rules and deletions. The set of all preferred
  repairs defines what the system is allowed to assert.
- **Undetermined.** The explicit outcome when no single value is forced by the evidence; a correct
  abstention on such a question counts toward accuracy, while asserting a value there counts as
  wrong.
- **Partially ordered evidence.** Evidence that does not yield a total order over versions: late
  restatements of old values, unverified new reports, undated "latest" facts, or values whose
  validity depends on rules that changed.
- **Single-winner assumption.** The implicit policy of common memory stores that collapse each
  conflicting key to one version (newest by arrival or valid time, highest priority, overwrite).
  Under partially ordered evidence it confidently asserts wrong values.
- **FC-PO.** The partially ordered variant of FactConsolidation: 586 questions across 195 / 199 /
  192 per size (462 answerable, 124 undetermined), where 15% of conflict blocks carry one of three
  perturbations (late restatement, unverified report, undated latest fact).
- **MEME v1.1.** Long-horizon conversational memory benchmark used here at filler 32k over 100
  episodes: 1,168 questions after removing 20 of 1,188 (10 absence probes x 2), 948 answerable
  and 220 undetermined.
- **FactConsolidation (FC).** 600 questions, 200 each at 32K / 64K / 262K context, 100 single-hop
  and 100 multi-hop; scored with SubEM.
- **Acc / Wr. / T/C.** Accuracy (correct answer or justified abstention), wrong-answer rate
  (including values asserted on undetermined questions), and main-model tokens per correct answer
  in thousands (`tokens per question / (Acc / 100)`).
- **Single-winner baselines.** Valid-time overwrite (Zep), PRA (CAR v2) and CoMMA, which on FC-PO
  assert wrong values at 13.1-34.8%; Mem0 separately spans 7.5-32.9%. On undetermined questions
  these consolidating stores assert a wrong value 27.7-74.2% (FC-PO) and 55.7-94.4% (MEME) of the
  time, while CertMem abstains 90.7% / 89.9%.
- **Dependency rule / deletion.** A rule tying one key's validity to another fact, and removal of a
  fact; dropping rules raises MEME wrong answers to 25.0% and drops cascade/absence accuracy from
  68% / 79% to 0% / 4%.
- **Complete topics and query relaxation.** Complete-topic retrieval lifts aggregation accuracy
  from 62% to 70% and lowers wrong from 7.6% to 6.8%; query relaxation adds 4.6 points on FC-PO
  64K (88.9 to 93.5 with wrong 0.0 to 0.5); single-lookup agent chains lose 5.1 points on FC-PO
  and 0.4 on MEME.
- **Write-order invariance.** With 3 random write orders, CertMem and CertMem-without-rules return
  the same answer on all 12 replayed scenarios, while newest-by-arrival changes 47.1% of answers
  in the paper (8 of 12 in the gate replay).
- **Build cost.** On five 64K FC-PO streams CertMem uses 143 calls and 0.41M tokens per memory
  (2.1K tokens per question) against Mem0 211 calls and 4.15M tokens (20.9K per question):
  10.12x tokens, 1.48x calls; reading adds 11K tokens per question.
- **Judge validation and relabeling.** Claude Haiku 5.5 agrees with 140 of 144 human MEME labels
  (97.2%, kappa 0.931) against GPT-4o 142 of 144 (98.6%, kappa 0.965); rescoring the 582 of 600 FC
  questions with a context-supported answer (48 differ from the label) keeps CertMem first under
  GPT-6 Luna (90.0 vs 89.6) and within 1.9 points under the other two backbones.
- **Twelve-scenario partial-order replay.** Gate-internal deterministic simulator with 12
  episodes, 6 policies and 3 write orders; CertMem 12 correct / 0 wrong, CertMem-no-rules 9/0/3,
  total priority 8/4, newest-arrival and newest-valid-time 2/7/3, always-abstain 5 correct / 7
  abstain, with 5 undetermined gold cases.

## R372 - Monotonic retrieval paradox terms

- **Monotonic Retrieval Paradox (MRP).** The mismatch between non-monotonic conversational
  validity (a later utterance can make an earlier commitment invalid) and monotonic
  candidate-local retrieval support (extending history never lowers an item's score unless the
  record is rewritten or the scorer reads supersession).
- **MRP-Hard.** The case with an explicit carrier utterance that marks a revision, such as
  "Actually, let's switch to Y instead."
- **MRP-Soft.** The case with no explicit carrier but validity inferable from wider context. It is
  the only case where Proposition 2's observation floor (1 - Delta_H) / 2 is strictly positive.
- **MRP-Silent.** The case with no communicated evidence of the revision; outside the paper's
  scope.
- **Validity contract.** The four stages a system must get right: detection of a revision, state
  transition, context construction and readout.
- **Candidate-local scoring.** A scorer that reads only the candidate-query pair. Adding turns to
  history does not change the candidate's score, so an invalidated commitment retains support.
- **RIS (Retraction Intervention Sensitivity).** The fraction of paired stored-state distances
  above a calibrated noise threshold between HN and HR conditions; reported as 4-dimensional entity
  presence and 5-dimensional supersession marker.
- **Witness (BAF) and two-channel rule.** A retraction-aware filter built on a bipolar argumentation
  framework (witness) and a direct admissibility cutoff sharing the same regex carrier detector
  (two-channel topical or lexical). The regex channel covers 1/5 template families at 20%
  threshold evidence coverage and 16-21% carrier recall at precision 1.0.
- **Slot overwrite.** An ingest-time local slot update filtered against the tracked value; it exits
  candidate-local scoring but reaches only 16/18/12% state correctness at m=1/2/8.
- **Chain depth m.** The number of successive revisions of one commitment in a synthetic
  conversation; the main grid uses m = 1, 2 and 8 with n=50 conversations per cell and top-5
  context.
- **Current-state coverage@5 / superseded-value mention@5.** Whether the top-5 context contains the
  current value, and whether it contains any superseded value (a mention is weaker than leakage
  because a current supersession narrative can name the old value).
- **Unresolved mention.** A retrieved Mem0 memory that names a superseded value without also
  naming the current value or a change marker (change, switch, instead, no longer, update); rises
  10% -> 42% -> 88% at m=1/2/8.
- **Finality narrative.** A consolidated memory that asserts a superseded value as the final choice;
  at m=8 it contains 15 of 23 stale answers and 7 of 8 in-context losses.
- **Completeness diagnostic.** Comparing the fraction of conversations where every carrier fires
  the shared regex detector against the independent reference p^m with p_cal=0.16 (8/50); observed
  16%/10%/0% vs predictions 16%/2.6%/4e-7.
- **Escape route.** A method that exits candidate-local scoring: latest-value overwrite, extraction
  memory, supersession graph, summarization/compaction, full-history prompting or generation-time
  resolution. Seven are listed, five exit, four have measured failure surfaces.
- **Per-revision snapshot.** Re-ingesting each segment and dumping the full store after every
  revision; 400/400 revisions stored, 37 marked conversations yield 2 correct / 24 stale / 11
  abstain-or-enumerate, 13 unmarked contribute 8 stale (32 total) and coverage@5 is 21/50.
- **Closed-family single-slot exactness.** Proposition 4: one state variable, exact detection and
  destination extraction from a finite carrier family, in-order processing and deterministic slot
  readout return the current value at every depth (100% [92.9,100] at m=1/2/8 with zero embeddings
  and zero LLM calls).
- **Wilson 95% interval.** Recomputed with z=1.96 from integer counts for all 64 audit cells; the
  maximum stored-rounding residual is 0.04939.
- **Paired bootstrap and exact McNemar.** All between-method comparisons are paired on the same 50
  conversations per depth, with a seeded 100,000-resample percentile bootstrap and an exact
  two-sided McNemar test on discordant pairs.


## R373 additions

- **Lane adapter.** The five-method implementation of `LaneAdapter<Task, Candidate, Pack>` that a
  benchmark scenario supplies to the shared protocol: `load` returns tasks in stable order,
  `prompt` renders the pack into the scenario's prompt, `parse` turns a raw reply into a candidate
  or `undefined`, `score` decides correctness, and `strata` names outcome-blind slices from the
  task alone.
- **LongMemEval-S.** A long-term conversational memory benchmark with six question types
  (`single-session-user`, `single-session-assistant`, `multi-session`, `temporal-reasoning`,
  `knowledge-update`, `single-session-preference`) and `_abs` abstention ids. Its official scorer
  is an LLM judge (`gpt-4o`, temperature 0); the six answer-check prompts are ported verbatim.
- **LoCoMo.** "Evaluating Very Long-Term Conversational Memory of LLM Agents" (ACL 2024), ten
  multi-session conversations with questions in five categories: 1 multi-hop (comma-split F1),
  2 temporal, 3 open-domain (gold truncated at the first semicolon), 4 single-hop, 5 adversarial
  (no gold answer; an abstention phrase scores 1).
- **NLTK Porter stemmer.** The official LoCoMo F1 stems tokens with NLTK's `PorterStemmer` in its
  default `NLTK_EXTENSIONS` mode. R373 ports that mode exactly, including the irregular table and
  the consonant-preceded `y -> i` rule.
- **Pack placement.** Where the rendered memory block sits in a prompt. The adapter owns it; both
  R373 lanes place the pack above the question and emit no memory header for an empty pack.
- **Judge prompt.** The exact text an LLM judge receives for one (question, gold answer, response)
  triple. Porting it makes a later paid dispatch comparable with the benchmark's own scoring.
- **Memory lane readback.** The deterministic record
  `eval/results/poc-memory-lane-adapters-r373.json` rebuilt from the two committed samples: 6 data
  lines, 13 verdicts and `replication verified: true`, recomputed byte for byte by `--check`.


## R374 - Judge lane terms

- **pair label** (`A>B`, `B>A`) - JudgeBench's official ground-truth comparison between response A and B.
- **chosen cell / rejected cell** - one RM-Bench cell `(i, j)` pairing chosen style `i` with rejected style `j`.
- **triangle difficulty** - hard when `j > i`, normal when `j = i`, easy when `j < i`; matches `triu`, `diag`, `tril` of the official accuracy matrix.
- **orientation** - which side (Assistant A or B) carries the chosen response; here a deterministic hash of the task id.
- **strict chosen win** - a verdict that places the chosen response strictly above the rejected one; a tie scores false, as the official comparison does.


## R375 - Agent lane terms

- **instance id** - SWE-bench Pro naming `instance_<org>__<repo>-<commit>-v<tag>`; the adapter keeps `<org>/<repo>` as stratum.
- **fail_to_pass / pass_to_pass** - test lists stored inside `tests/config.json` as encoded strings; the official container runs both.
- **structural pre-check** - offline shape check (unified diff, or ordered `CALL` steps); never a substitute for the official reward.
- **CALL / COMMUNICATE** - tau2 adapter reply protocol: one step per line naming a tool or a message.


## R376 - dispatch terms

- **pre-registered ceiling** - the `calls` and `cny` bounds recorded before a dispatch; a call that would cross either is not sent.
- **worst-case call bound** - peak miss rate for every prompt character, peak output rate for the full completion allowance, plus 64 framing tokens, rounded up and converted at 7.2 CNY/USD.
- **replay** - recomputation of a record's every derived field from its stored replies, usage, bands and fixture bytes, with no key or network.
- **no-memory baseline arm** - the dispatch arm whose pack is empty; it verifies the harness, not the memory mechanism.
- **generation allowance** - the answer (4096) and judge (512) token limits recorded in the `generation` block of a dispatch record.
- **parse failure** - a blank or whitespace reply: the record counts it separately from a wrong answer.


## R377 - memory arm terms

- **memory arm** - the named treatment a dispatch runs: `no-memory-baseline` sends an empty pack, `cortex-memory` sends a pack retrieved from cortex.
- **turn memory** - one host-asserted exemplar per transcript turn, ingested verbatim with its timestamp and session or speaker header; extraction calls no model.
- **pack budget** - the 4000-character ceiling on rendered notes; a line that would overflow ends the pack instead of being truncated or skipped.
- **lexical retrieval** - the store's BM25 ranking over candidate turns that share a content term with the question, not an embedding or an LLM rerank.
- **strict memory choice** - `--memory` accepts only `none`, `cortex` or empty; every other spelling throws before the first paid call.
- **cortex admission gate** - cortex's value threshold (0.5) applied when the `CortexJournal` loads rows; a row beneath it is withheld from the pack.
- **replayed pack** - the rendered notes and ids stored with each item so the prompt hash can be recomputed with no store and no key.


## R378 - retrieval and evidence terms

- **stemming** - the opt-in `RecallQuery.stemming` flag (HTTP `stemming=true|false`) that ranks documents with Porter-stemmed terms instead of surface terms; absent means surface, so old rankings are unchanged.
- **session granularity** - one memory per conversation session instead of one per turn; the memory carries every turn of that session, so a session holding the answer is retrieved whole.
- **notes-only evidence** - the `memory-only` mode where the prompt contains the rendered pack and no conversation history; the record carries `evidence: "memory-only"` and replay restores it.
- **memory arm preset** - a named row of the arm table (`cortex-notes-session-stem` and the other five) fixing granularity, retrieval mode, hit limit, character budget and evidence mode.
- **evidence reference** - a task's gold turn id (LoCoMo `D#:#`) or answer-session id (LongMemEval); the recall probe counts a reference as covered when its turn is inside the rendered pack.
- **evidence-recall probe** - the offline measurement over both committed fixtures that reports covered tasks and covered references per lane and preset; it uses no model and no key.
- **pack attribution** - the chunk-to-turn map kept when a session statement is rendered, which lets the probe resolve a pack id back to the evidence turns it contains.


## R379 - Window and answer-style terms

- **neighbour window** - the `window` field of a turn-level arm preset: turns rendered on both sides of each hit, clipped to the hit's own session and deduplicated across hits.
- **windowed pack** - the pack `renderWindowedPack` renders: hit turns plus their neighbours in best-hit order, with ids naming every rendered chunk.
- **concise answer style** - the `style: concise` arm setting that adds one sentence above `Answer:` asking for the shortest answering phrase; absent is `plain`, the R377/R378 prompt.
- **answer style** - the prompt's requested reply shape, derived from the arm name on replay (`answerStyleOf`), never a separate record field.
- **record-scoped recall** - the recall check's rule of rebuilding exactly the arms a stored record names, so a record written before a later arm existed still verifies byte for byte.


## R380 - Time and default terms

- **extraction-time date resolution** - rewriting a statement's relative time words ("yesterday") to absolute dates against the turn's timestamp before the statement is stored (`normalizeRelativeTime`, `protocol/time.ts`).
- **time arm** - a preset with `time: true`; the three R380 presets store and render resolved dates.
- **memory-lane default** - the arm `eval/manifests/memory-lane-defaults.json` names for one lane; `MEMORY_LANE_DEFAULTS` restates it and a test compares the two.
- **auto memory layer** - the workflow's default `memory_layer` value: resolve to the measured arm for the lane being dispatched (explicit preset names and `none` still win).


## R381 - Lane dispatch and matrix terms

- **dispatch lane** - one of the four non-memory lanes with a paid dispatch path: JudgeBench, RM-Bench, SWE-bench Pro V2, tau2 interactive.
- **lane-dispatch record** - `microglia.lane-dispatch/1`, metric `lane-dispatch@ceiling-replay/1`; stores each prompt hash, raw reply, usage and billing band so every derived field is recomputed offline.
- **empty-pack baseline arm** - the `no-memory-baseline` arm the four dispatch records carry: an empty memory pack, so the record verifies the dispatch path and not the memory mechanism.
- **structural pre-check** - the SWE-bench Pro V2 unified-diff check and the tau2 action-sequence check ported by the R375 adapters; necessary, not sufficient, for an official pass.
- **lane arm row** - a public-matrix arm built from a committed lane record by `buildLaneArm`, carrying a Harness Card, a Wilson interval, a 9/9 QCRI result and the record path as `rawTrajectoryRef`.
- **fixture-excerpt split** - the card split of a fixture-sized reading: the sample size is the excerpt, so the accuracy is a mechanism or harness reading, not a leaderboard cell.
- **lane frontier** - `docs/benchmarks/lane-frontier.svg`: per lane, measured accuracy against prompt tokens per question on the left and vendor or third-party reported numbers coloured by product type on the right.

## R383 - Semantic retrieval terms

- **memory embedder** - `MemoryEmbedder`: a provider-agnostic batched text-to-vector interface `{ model, embed(texts) }` that the store may be opened with.
- **semantic weight** - the cosine share of the relevance term in (0, 1]; 1 is dense cosine only, 0.5 is an equal blend with normalised BM25, and absence disables semantic retrieval.
- **hybrid arm** - a semantic preset carrying weight 0.5 (`-hybrid`), ranking by 0.5 BM25 plus 0.5 cosine.
- **dense arm** - a semantic preset carrying weight 1 (`-dense`), ranking by cosine alone.
- **semantic hit** - a search hit from a semantic arm; `SearchHit.semantic` is the clamped cosine similarity and is absent on lexical hits.
- **semantic candidate set** - in a semantic store every active item in the namespace is a candidate, then namespace, status, scope and watermark filters still apply.
- **embedding usage** - the per-run `{ model, calls, inputs, tokens }` block a semantic dispatch record carries, priced at CNY 0.5 per million tokens for `cny` and 7.2 CNY/USD for `usd`.
- **embedding ceiling** - the per-run CNY cap checked before each embedding batch by a character-level upper bound (default 0.5); exceeding it aborts the run.
- **text-level embedding cache** - `createBudgetedEmbedder`'s map from statement text to vector shared across tasks in a run, so a turn seen by several question namespaces is embedded once.
- **lexical recall presets** - `LEXICAL_RECALL_PRESETS`, the 13 arms without a semantic half, used by the offline recall probe so R378-R380 records replay unchanged.

## R384 - Full-split and concurrency terms

- **full-split fixture** - a lane fixture normalized from the official public release by `lane-full-fixtures.ts` (`longmemeval-full.json`, `locomo-full.json`, `judgebench-full.json`, `rm-bench-full.json`, `swebench-pro-v2-full.json`, `tau2-interactive-full.json`).
- **full fixture manifest** - `microglia.full-fixtures/1`: one entry per fixture with `file`, `bytes`, `sha256`, `tasks` and the source release metadata.
- **fixture byte bound** - `EMBEDDING_INPUT_MAX_BYTES = 3072`: the largest UTF-8 byte length of one embedding input chunk, chosen because `embedding-3` accepts at most 3,072 tokens and a byte-level token covers at least one byte.
- **chunked embedding** - splitting a long statement between code points into byte-bound chunks, embedding each chunk, and pooling the chunk vectors by their mean into one vector per statement (`splitEmbeddingInput`, `poolEmbeddingVectors`).
- **dispatch wave** - the batch of up to `concurrency` tasks whose prompts are pre-checked against the ceilings and issued together by `Promise.all`; ceilings are checked before the wave, not per member.
- **turn from reply** - `turnFromReply(reply, band)`: a dispatch turn whose token usage comes from the reply itself and whose billing band is read when that reply landed.
- **judge reservation** - `judgeReservation(task, model)`: the per-task worst-case call bound and character bound (`judge prompt + JUDGE_REPLY_BOUND_CHARS = 65,536`) reserved for a LongMemEval judge call before the wave is issued.
- **full-split limitation** - the record limitation wording substituted when the parsed task count equals `FULL_FIXTURE_TASKS[lane]`, replacing the sample-excerpt sentences while keeping sample records byte-identical.
- **legacy call guard** - `POC_MAX_CALLS` in `eval/bin/lib.ts`; the memory-lane workflow raises it for full semantic runs because the per-run embedding CNY ceiling is the spend gate.
- **reasonCodes** - optional `RecallQuery` list of stored `reasonCode` values a request accepts; the union with the exact `scope.reasonCode` closes the host reason reach gap while an absent stored code keeps matching as a wildcard.
- **availability oracle (memory lanes)** - lexical test that the normalised gold answer string appears in the rendered pack; a floor (paraphrases undercount) reported beside conditional accuracy, never as a leaderboard score.
- **retrieval-bound share** - fraction of wrong answers whose gold was absent from the pack; 0.8606 on LongMemEval-S and 0.8940 on answerable LoCoMo in the R385 readback.
- **conflict-key reversal replay** - deterministic twelve-episode policy comparison of no memory, verbatim replay, last-write-wins, conflict-key revocation, context refusal and reconstruction; a mechanism demo, not a paper replication.

**stored (ingestion-unit presence).** In the memory retrieval-gap gate, the gold answer string appears
in at least one ingestion unit the evaluated arm wrote. It is a property of the written memory, not of
the rendered pack, and shares the normalised lexical oracle with `available`.

**retrieval-gap gate.** The zero-call R386 readback that joins the written units of the R384 arms with
the retrieved pack ids and splits every answerable row into `stored x retrieved x available x correct`.
It separates a ranking miss (`stored && !retrieved`) from a write/synthesis gap (`!stored`).

**retrieval headroom.** The share of rows whose answer is stored or already available minus the share
whose answer is available, in percentage points: the availability gain a perfect retriever could reach
on the current written memory. Compare `use headroom` from the availability gate.

**write/synthesis-bound share.** Among wrong answers, the share whose gold string is not verbatim in
any ingested unit. One turn can state a fact; multi-hop, temporal and open-domain questions often need
several turns combined, which a retriever cannot do.

**ingestion unit (lane chunk).** One written memory item: a single turn (`turn` granularity) or the
verbatim turns of one session joined (`session` granularity), with relative time words resolved against
the turn timestamp when the arm enables it.

**head of a pack.** The first rendered memory line. Before R387 the head was only admitted when it fit
the character budget; an oversized top hit left the pack empty even though later hits fit.

**first-fit pack rule (head skip).** R387's rendering rule: skip hits that do not fit while the pack
is still empty, admit the first hit that fits as the head, then stop at the first line that would
exceed the budget. It keeps the no-weaker-memory rule after the head and removes empty packs caused by
an oversized top hit.

**oversized head.** A top-ranked memory line longer than the pack character budget (with the session
granularity, a joined session chunk above 16,000 characters). In the R387 probe 136 of 500
LongMemEval-S tasks had one, accounting for every empty pack under the old rule.

**pack-fit gate.** The zero-call R387 readback that renders both the old break pack and the fixed
first-fit pack from the same lexical-arm hits on the official LongMemEval-S fixture and reports
recovered packs, gold-in-pack and budget compliance.

**evidence coverage (complete / partial / none).** R388's split of an answerable task by whether the
retrieved pack carries every annotated gold evidence unit: `complete` means every session
(LongMemEval-S `answer_session_ids`) or turn (LoCoMo `evidence`) is represented by its ingestion unit
id in the pack, `partial` means some, `none` means none. Complete evidence rows score 0.9643
(LongMemEval-S) and 0.7353 (LoCoMo) against 0.2438 / 0.3673 for partial evidence.

**evidence-coverage gate.** The zero-call R388 readback (`memory-evidence-coverage-gate`) that maps
each R384 arm ingestion unit back to its session or turn, derives the coverage split from the
official full fixtures and committed records, and reports accuracy by coverage plus the short-gold
oracle contrast. It calls no model, embedding or network.

**short-gold over-credit.** The lexical oracle's tendency to count a one- or two-character gold
answer as retrieved whenever the token appears anywhere in the pack: retrieved LongMemEval-S rows
with a short gold score 0.3023 against 0.8316 for longer gold. R386's retrieved count is therefore
an upper bound on evidence retrieval.

**paired first-fit validation (R388).** The paid re-dispatch of the first 45 LongMemEval-S tasks on
the R384 arm with the fixed renderer, paired task by task against the R384 record: 12 empty packs
become 1, 11 prompts change, correctness moves from 14 to 15 of 45 (one gained, none lost) for an
LLM bill of CNY 0.2131 and an embedding bill of CNY 2.9315 at the peak band.

**write unit (turn / session / window).** The granularity at which a lane transcript becomes memory
items. R389 compares `turn` (one memory per turn), `session` (one per session) and `window`
(consecutive turns of one session packed into a 1,600-character unit, never splitting a turn or
crossing a session) at the same top-16, 16,000-character retrieval budget.

**capacity ceiling.** For one task, the summed rendered length of the cheapest selection of gold
units (the session chunk, or the shortest window, for each annotated evidence unit) against the
pack budget. A design whose cheapest gold selection exceeds the budget cannot be complete for any
ranking: on LongMemEval-S the session unit fits on 122 of 500 tasks and the window unit on all 500.

**memory-unit-budget gate.** The zero-call R389 replay (`memory-unit-budget-gate`) that runs turn,
session and 1,600-character window units through the lexical cortex store over the official full
fixtures at a fixed budget, reporting evidence recall, complete packs, gold-in-pack and the
capacity ceiling. It calls no model, embedding or network.

**window arm (`cortex-notes-window-stem-time`).** The lexical notes-only candidate arm R389 adds to
`CORTEX_ARM_PRESETS`: window granularity (1,600 characters), top 16 hits, 16,000-character budget,
stemmed and time-normalised retrieval. It has no paid accuracy record yet; lane defaults still name
the measured arms.

**window-arm paired validation (R390).** The two lexical dispatches over the first 100
LongMemEval-S tasks that pair `cortex-notes-window-stem-time` against
`cortex-notes-session-stem-time`: judge-correct rises from 37 to 79 (43 gained, 1 lost, exact
McNemar p = 5.1e-12) for CNY 0.7646 of LLM calls and no embedding calls; `memory-lane-defaults`
promotes the window arm as the LongMemEval-S default.

**write-unit default.** The LongMemEval-S default in `memory-lane-defaults` is now
`cortex-notes-window-stem-time` (1,600-character windows, top 16 hits, 16,000 characters, stemmed
and time-normalised, notes-only); the LoCoMo default stays
`cortex-notes-stem-window-concise-time` until that lane has its own paired dispatch.

**complete-evidence calibration gate (R391).** The zero-call replay
(`memory-complete-calibration-gate`) over the R388 rows that splits accuracy by coverage and
question stratum, reporting the accuracy gap between a complete pack and the stratum overall. On
LongMemEval-S a complete pack answers 0.9643 (4 wrong of 112, all of them single-session);
on LoCoMo it answers 0.7353, with per-stratum complete accuracy from 0.3571 (open-domain) to
0.7964 (single-hop).

**window concise arm (`cortex-notes-window-stem-concise-time`).** The LoCoMo candidate arm: 1,600
character window granularity, top 16 hits, 16,000 characters, stemmed, time-normalised, concise
answer style, notes-only. R391 paired it against the turn concise default on the first 100 LoCoMo
tasks (49 -> 58 correct, mean token F1 0.4727 -> 0.5650, exact McNemar p = 0.0225) and promoted it
as the LoCoMo default.

**full-split window record (R391).** The 500-task LongMemEval-S record on the default lexical
window arm: judge 0.7720 (386/500), deterministic 0.5880 (294/500), CNY 2.4588 of LLM calls and no
embedding, against the R384 hybrid session record's judge 0.3400 and CNY 32.6643 embedding bill.

**cross-conversation LoCoMo sample (R392).** The 100 LoCoMo tasks selected with `offset=199` and
`stride=18` over the full split, spanning the nine conversations outside `conv-26` (conv-30 through
conv-50). The lexical turn and window defaults answer 57 and 61 tasks
respectively (gain 10, loss 6, exact McNemar p = 0.4545), spending CNY 0.8726 with no
embedding.

**lexical prefilter gate (R392).** The zero-call replay of the window-unit store that searches
with the question text at k = 4, 8, 16, 32 under stemming and measures whether annotated gold
evidence refs sit in the top-k chunks. At k=4 it keeps 76.5% of
LongMemEval-S and 70.2% of LoCoMo gold recall while rendering only
1.0% and 5.2% of the pool
characters; it is a bound on the embedding cost a lexical shortlist could skip.

**full-split LoCoMo window record (R392).** The 1,986-task LoCoMo record on the default lexical
window concise arm: 1,047 correct (0.5272), mean token F1 0.4971,
CNY 9.8863 of LLM calls and no embedding, 0 empty packs. It replaces the R384 hybrid
arm as the `fullSplit['locomo10']` binding in `memory-lane-defaults`.


**time-polarity gate (R393).** The zero-call gate that splits LongMemEval-S knowledge-update
questions by temporal frame (`past` markers such as initially/previous/before/used to versus
`current`), discovers temporal twin pairs at frame-stripped token Jaccard >= 0.8, flags wrong twin
answers that reproduce the opposite pole's gold value, and replays four read policies over the
real twin gold values. On the committed records window answers 67/78 (0.8590) and hybrid 24/78
(0.3077); two of eight twin observations are polarity reversals and both are retrieval-bound.


**prefiltered hybrid arm (R394).** A semantic memory arm that embeds only the stemmed BM25
top-k chunks of a task's own cortex store. `cortex-notes-window-stem-time-hybrid-pre32` adds
cosine at weight 0.5 over the top-32 shortlist to the LongMemEval-S window default; on the full
500-task split it answered 396/500 (0.7920) against the lexical window default's 386/500
(0.7720), +2pp with exact McNemar p = 0.1214, for CNY 3.1084 of embedding (6,216,709 tokens)
instead of the dense-pool reference's CNY 32.6643 (10.5084x lower; total cost CNY 5.5809 against
33.4657). The R392 projection of 6,330,349 tokens came within 1.80% of the measured bill.


**read-side polarity arm (R395).** `cortex-notes-window-stem-time-polarity`: the LongMemEval-S
window default plus a read-side pack rewrite (`memory/polarity-read.ts`) that picks up to three
dated notes sharing a content word with the question, orders them latest-first for a current
question and earliest-first for a past one, and prepends a `Time frame:` sentence. On the full
500-task split it answered 401/500 (0.8020) against the lexical window arm's 386/500 (0.7720),
21 gained and 6 lost, exact McNemar p = 0.0059; on the 78 knowledge-update tasks 0.9359 against
0.8590, and the R395 zero-call read gate moved gold rank top-1 26 -> 36 and MRR 0.4934 -> 0.5852.
LLM CNY 2.8649 against 2.4588 with no embedding; R391's apparent CNY 0.4061 saving is a warm-cache
carry-over from the R390 100-task dispatch (276,093 of its 317,309 cached tokens sit on prompts it
repeats), and the cold-adjusted bills are CNY 2.7946 against 2.8730 (+2.8%). It is the
LongMemEval-S default.

**polarity read gate (R395).** The zero-call gate over the 78 knowledge-update tasks of the R391
record: it replays `polarityReadPack` on every rendered pack and checks gold rank, frame
integrity, line multiset preservation and the past/current split; 26 tasks improve and 13 worsen
at n = 78, gold-in-pack 62, measured on 816 dated lines.

**prefilter projection gate (R396).** The zero-call gate that prices the prefiltered semantic
options from R392/R394/R391/R384 records: on LongMemEval-S K=16 the projected cheap tier saves
CNY 1.5718 (28.16%) but loses 4.11pp coverage and is not worth paying; on LoCoMo the best
prefilter saving is CNY 0.1945 (4.98%) below the 5% threshold, so `paidPrefilterJustified` is
false and the lexical defaults stand.

**tail-frame polarity arm (R397).** `cortex-notes-window-stem-time-polarity-tail`: the LongMemEval-S
window default with the frame line appended below the notes and no reordering
(`polarityRead: 'tail'`). On the full 500-task split it answered 394/500 (0.7880) against the
default's 386/500 (0.7720) and the head arm's 401/500 (0.8020), so the frame alone carries +1.60pp
(p = 0.2005) and the ordering the remaining +1.40pp (p = 0.1892); it stays an ablation arm, not the
default.

**polarity placement gate (R397).** The zero-call three-arm gate over the R391, R395 and 
R397 records: it pairs head and tail against the default and each other, separates the frame's and
the ordering's shares, and re-prices every cached prompt token at the miss rate. It records that
R391's 317,309 cached tokens come from repeating the R390 100-task prompts (84 of the first 100, 276,093 cached tokens), so the
recorded CNY 0.4061 gap is a warm-cache carry-over; cold bills are CNY 2.7946, 2.8730 and 2.8428.


**LoCoMo polarity gate (R398).** The zero-call gate over the R392 LoCoMo window-arm record that
replays the LongMemEval-S read policies on 1,542 answerable questions. The head policy
(`polarityReadPack`) lowers gold top-1 from 491 to 103 and MRR from 0.3615 to 0.1732; the tail
policy (`polarityAppendPack`) leaves the ranks unchanged. LoCoMo therefore ships no polarity read
arm; the gate records why (dated lines, speaker-name overlap, 1.36% past questions).


**premise gate (R399).** The zero-call gate that measures whether a model-free read-time feature can
tell LoCoMo's 446 adversarial questions (true reply "no information available") from the 1,540
answerable ones inside the R392 window-arm packs. Support (AUC 0.5454) and grounding (0.5647) fail;
attribution (the top-overlap turn is spoken by the other participant) reaches 0.7258, flags 68.6% of
adversarial rows against 23.4% of answerable rows, and abstaining on it nets +58 correct (+2.92pp)
against 361 false positives. The gate records a 19.94pp headroom if the adversarial stratum were
answered correctly.


**completion gate (R400).** The zero-call gate over the R392 LoCoMo window-arm record that prices
post-hoc evidence expansion against the 525 missing annotated evidence references (298 questions).
Accuracy is 0.5724 with all evidence present, 0.3473 partial, 0.1756 none, so perfect completion is
worth +4.51pp. Same-session neighbour turns recover 9.9-17.3% at precision 0.15-0.23% and +1,625 to
+4,092 characters per question; whole adjacent sessions recover 37.3% at +25,321 characters per
question; the question-term lexical ceiling is 33.9%. No completion arm is dispatched.



**premise check (R401).** The read-side probe that asks a single yes/no question per row the R399
attribution rule flagged: are the remembered turns behind the question's premise? One prompt per
flagged row (667 rows; top two content-overlap turns, 400 characters each, 16 output tokens) cost
CNY 0.1591 and lifted the whole LoCoMo split by +117 correct (+5.89pp), against +58 for abstaining on
the rule alone, capturing 98.92% of the +14.05pp ceiling inside the flagged rows.


**validity interval (R402).** The write-side policy question: if a fact has dated notes, does the
latest note override the older ones (deletion) or do all notes stay inside their validity interval?
`memory-validity-interval-gate` prices both deletion policies against gold presence on the two
committed rendered pack sets: a latest-only view would have retained 314 of 401 LongMemEval-S and
812 of 1,047 LoCoMo correct answers (losses of 17.4pp and 11.83pp), an oldest-only view 265 and 803
(27.2pp and 12.29pp). The interval retains all.


**hybrid-polarity gate (R403).** The zero-call pairing of the R391 lexical, R394 hybrid and R395
polarity LongMemEval-S records on the same 500 tasks. Polarity beats hybrid by +1.00pp (p=0.5327,
not significant) while hybrid costs 1.948x the polarity bill (embedding is 55.70% of its total);
polarity beats lexical by +3.00pp (p=0.0059), hybrid by +2.00pp (p=0.1214). The default ships
lexical plus polarity, with embedding as a measured option.


**premise rescue (R404).** The second LoCoMo read, run on the rows the R401 check flagged: instead of
all turns around the question, it shows only turns spoken by a participant the question names and
overlapping the question's remainder. It abstains on 145 rows the parent had kept, lifting the split
from 1,047 to 1,208 correct (+161, 0.6083) at CNY 0.1224 for 575 calls — net +44 over the parent.


**validity interval field (R405).** The write-side annotation of R402's interval reading: each matching
dated note keeps its position and gains `[valid_from=<minute>,valid_to=<next minute>|open]`. Over
2,486 rows and 17,788 matching notes the annotation adds 976,233 characters (mean 482.7 / 370.0 per
row), restorable byte for byte, at an upper bound of CNY 2.1089 with gold presence unchanged.


**citation gate (R406).** The LoCoMo evidence-recall gate against the R392 rendered pack: 2,289 of
2,815 cited turns are present (0.8131). Missing citations concentrate in multi-hop (323 of 526, on
161 of 282 rows; recall 0.6346, accuracy gap 16.67pp); 64.71% share no content stem with the question
and 82.66% were spoken by a participant the question names.


**combined arm (R407).** The LongMemEval-S preset that applies both measured halves at once: the
R394 embedding top-32 prefilter and the R395 polarity head placement. It scores 401/500 (0.8020) at
CNY 2.4869 LLM plus CNY 3.1084 embedding (CNY 5.5953 total), exactly tying the polarity default.


**combined-arm gate (R408).** The zero-call four-arm pairing of R391 lexical, R394 hybrid, R395
polarity and R407 combined on the same 500 tasks. Combined vs polarity is 382/19/19/80 (0.00pp,
p=1.0000); combined vs lexical is +3.00pp (p=0.0315); combined costs 1.9531x polarity with
embedding at 55.55% of its bill. The default stays lexical plus polarity.


## R409 terms

- **anchor turn** - a conversation turn named by a `[D#:# @ ...]` marker in a rendered pack; its
  content stems are the seed set a bridge expansion may follow.
- **entity-bridge projection** - a model-free estimate of which missing official citations a
  one-hop expansion from the anchor turns would recover, ranked by shared content stems with
  speaker names excluded and capped at `topK` turns per question.


## R410 terms

- **validity span field** - the read-side annotation `[valid_from=<UTC minute>,valid_to=<UTC minute
  or open>]` appended to a question-matching dated note; the span closes at the next distinct note
  timestamp of the same candidate key and opens on the newest note.
- **promotion rule (validity arm)** - the pre-registered rule under which the validity preset would
  replace the polarity default: at least +1.00pp accuracy, paired McNemar p < 0.05, and a
  cold-adjusted surcharge of at most CNY 0.50. It is not met by R410.

## R411 terms

- **coverage ceiling (oracle projection)** - the mean accuracy obtained by reassigning every row
  that misses at least one official citation its category's complete-citation accuracy; an upper
  bound on what perfect citation recall can contribute, computed without a model or embedding call.
- **complete-row accuracy** - within a LoCoMo category, the accuracy of the rows whose rendered
  pack carries every official citation for the question.

## R412 terms

- **rescue product policy** - the model-free read policy in `memory/premise-rescue.ts`: named
  participant turns sharing a question stem are selected and parsed SUPPORTED releases a parent
  abstention; unparsed or UNSUPPORTED keeps it.
- **error-budget decomposition** - mutually exclusive counts of wrong rows as adversarial,
  answerable-complete-citation, or answerable-missing-citation before and after the rescue policy.

## R413 terms

- **read policy (`premise-rescue`)** - the staged, model-costed read path attached to a LoCoMo
  dispatch record: a premise check for flagged rows and a rescue probe only after an UNSUPPORTED
  check.
- **attribution flag** - true when a question names exactly one participant and the speaker with
  the highest question-stem overlap is another participant; the prompt-side gate for the check
  stage.
- **staged outcome** - `outside` (not flagged), `released` (check UNSUPPORTED and rescue
  SUPPORTED, the parent abstention is withdrawn), `abstained` (otherwise), or `incomplete`
  (a call or cost ceiling stopped the stage mid-row).

## R414 terms

- **staged replay (R414)** - the paid full-split dispatch with `readPolicy: premise-rescue`; all
  667 flagged rows produced empty 16-token check replies, so no stage changed an outcome.
- **probe thinking mode** - the per-call `thinking` override on `LlmClient.chat`: the check and
  rescue calls send `thinking: {type: 'disabled'}` while answers and judges keep the client
  default, so a thinking-by-default provider cannot starve a 16-token probe.
## R415 terms

- **substrate availability** - the share of answerable rows whose gold-answer content stems appear
  in at least half of the candidate tokens of a substrate: the governed pack, the official evidence
  turns, or the raw transcript. A lexical floor, not a reader accuracy.
- **governance marker** - the absolute-date and speaker attribution the governed pack writes onto
  every rendered turn (`[D<n>:<m> @ <date>]`); 1.0000 coverage over 159,420 turns.
- **temporal pack lift** - the availability advantage of the governed pack over the raw transcript
  on rows whose question contains a relative-time expression (541 vs 459 of 717 rows).
- **residual error availability** - the split of remaining errors by whether any substrate holds
  the gold tokens: 585 of 778 have at least one available substrate, 193 have none.

## R416 terms

- **policy loss** - an answerable row the base answered correctly but the staged premise-rescue
  policy abstained on; 86 rows, all with the attribution flag raised and both probes unsupported.
- **answer-trim candidate** - a base-wrong reply that already contains the gold string
  (`exact_gold_substring`) or at least half its content stems (`gold_stems_majority`) yet scores
  below the 0.5 threshold; 89 rows, of which 87 have pack-available gold.
- **adversarial uncertainty** - the 149 residual adversarial rows by attribution flag and staged
  outcome: 117 unflagged, 29 flagged and released, 3 flagged with a supported check.

## R417 terms

- **answer shaping** - fixed lexical post-processing of a recorded reply, re-scored with the
  official LoCoMo item metric without a model call.
- **monthYear shaper** - replaces a reply containing a `Month YYYY` span with its first such span;
  on the recorded replies it gains 17 and loses 4, all category 2, for 1,221/1,986 = 0.6148.
- **firstClause shaper** - keeps the text before the first `;`, em dash or spaced hyphen clause;
  neutral on the recorded replies (1,208, one gain and one loss).

## R418 terms

- **staged premise-rescue replay (R418)** - the paid full-split dispatch with
  `readPolicy: premise-rescue` after the R414 thinking fix; 1,195/1,986 = 0.6017, 3,231 calls,
  CNY 6.4382, all 667 checks and 578 rescues parsed.
- **policy lift over a fresh sample** - the same R418 replies scored without policy reach 1,031 =
  0.5191, so the staged policy adds 164 correct: 251 adversarial rows flipped by abstention minus
  87 answerable rows lost.
- **peak-band share** - the fraction of billed calls answered in the peak band; 2,845 of 3,231 =
  88.05% for R418, which bills at twice the off-peak rate and explains the bill against R414.
- **incremental read cost per correct** - the policy-only CNY 0.5198 divided by the 164 net
  correct gained = CNY 0.0032.

## R419 terms

- **promotion gate** - a decision rule fixed before a readout that maps a staged record onto
  `promote`, `conditional` or `hold`; R419 registers exact McNemar p < 0.001, net gain >= 5pp,
  parse failures <= 1%, policy cost <= CNY 0.01 per net correct, <= 20% answerable loss share
  and no answerable category net-negative.
- **conditional decision** - every promotion criterion holds except the per-answerable-category
  net guard; the default stays `read_policy: none` and the blocking criterion is recorded.
- **per-category net guard** - the criterion that no answerable category ends with fewer correct
  rows than it had without the policy; R418 fails it in all four answerable categories
  (cat1 -19, cat2 -12, cat3 -5, cat4 -51) while category 5 gains 251.
- **discordant pairs** - the paired 2x2 cells where exactly one of the base and staged verdicts is
  correct: policy-only correct 251, base-only correct 87; the exact two-sided McNemar p uses those
  two cells (1.405684e-19 for R418).
- **cold cost** - the bill with every prompt token priced at the cache-miss rate; CNY 23.7881 for
  R418 against the warm recorded CNY 6.4382, because 93.4% of prompt tokens were cache hits.

## R420 terms

- **attribution residual gate** - a zero-call replay that partitions the residual errors of a
  staged record against its attribution flags and scores candidate rule refinements on the same
  rows; R420 partitions 791 errors into unflagged 533, outside-flagged 30, released 69,
  abstained answerable 72 and policy loss 87.
- **flag-set oracle** - a perfect keep-or-abstain choice applied to the recorded flag set:
  1,312/1,986 = 0.6606 for R418, +117 over staged 1,195 (87 recoverable policy losses and 30
  flagged adversarial rows left wrong).
- **flag precision and recall** - the attacked rows relative to flagged rows (306/667 = 0.4588)
  and to all adversarial rows (306/446 = 0.6861); 140 adversarial rows were never flagged.
- **zero-call refinement** - a fixed rule that changes which flagged rows carry the policy or
  which abstained rows are released, scored counterfactually on the recorded labels; the best of
  R420's ten rules gains only +2 rows (`releaseReplyAtLeastEightTerms`) against a 5.85-row
  headroom threshold.
- **lexical attestation** - the share of a reply's content stems that appear in the rendered pack
  (`attestFull`) or in the rescue evidence (`replyInRescue`); it separates neither the 87 policy
  losses from the 251 policy gains (79/87 and 224/251 fully attested).


## R421 terms

- **evidence headroom** - the count of policy losses whose gold stems appear in a candidate
  evidence window though the staged policy never read it; R421 finds 17 of 87 losses newly
  visible when the two stages widen from two turns / 400 characters to four turns / 300.
- **gold pack visibility** - whether any gold answer stem equals a stem of the rendered pack;
  81 of the 87 R418 policy losses pass, and none of the 251 policy gains do (category 5 has no
  gold answer words).
- **wider probe plan** - the registered R422 dispatch over the 434 abstained rows: 868 calls at
  most, CNY 2.4947 worst case at peak rates, CNY 0.40-0.90 expected, inside a 900-call / CNY 3
  ceiling.
- **precision-candidate threshold** - the pre-registered bar for R422: staged losses <= 77,
  every answerable category loss share <= 0.20, exact McNemar p < 0.001 versus base, net gain
  >= 164, and losses <= 43 for the halving target.


## R422 terms

- **wider evidence selection** - the pure ranker that scores pack turns by shared stemmed
  question words after removing participant name stems, keeps positive overlap only, and keeps
  the top four turns truncated to 300 characters; `selectWiderCheckEvidence` allows any speaker
  and `selectWiderRescueEvidence` restricts to the question's named participant.
- **evidence probe** - the paid 434-row re-read of the R418 abstained rows under a 900-call /
  CNY 3 ceiling; run 51722023817 made 864 calls for CNY 0.2794 all off-peak with 40 supported,
  824 unsupported and 0 unparsed labels.
- **precision-candidate** - the R422 decision when every criterion holds except either
  `lossesHalved` or `perCategoryNetNonNegative`; R422 lands at 1,219/1,986 with losses 60,
  gains 248, 27 new-only vs 3 staged-only (p=8.43e-6) and all four answerable categories still
  net-negative, so the default read policy stays opt-in.
- **answerable loss share** - the count of answerable losses in a category divided by that
  category's base-correct count; R422's are 0.1034 (cat1), 0.041 (cat2), 0.1724 (cat3) and
  0.0541 (cat4), all at or below the registered 0.20 bound.


## R423 terms

- **answer-seeded evidence** - the ranker that scores each pack turn by shared stems with the
  question (weight 1) plus shared stems with the base reply (weight 2), skips abstention replies,
  keeps positive scores only and truncates to four turns x 300 characters; the rescue variant
  keeps only the named participant's turns. It lifts loss gold-evidence visibility from 9 / 27 /
  31 (check / rescue / either) to 67 / 71 / 75 while gain witness coverage rises from 179 / 14 /
  185 to 217 / 21 / 220.
- **attribution-strict rescue prompt** - the R423 rescue wording that answers SUPPORTED only
  when the remembered turns show the named speakers doing or saying what the question asks, and
  UNSUPPORTED when the turns merely react to or discuss the topic; it guards the wider seeded
  evidence against weak topical matches.
- **seeded probe plan** - the registered R424 dispatch over the 434 abstained rows: 562,263 check
  characters and 526,618 rescue characters, at most 868 calls, CNY 2.5924 worst case at peak
  rates, CNY 0.30-0.70 expected, inside a 900-call / CNY 3 ceiling.

## R424 terms

- **seeded probe** - the paid 434-row re-read under the R423 answer-seeded ranker and
  attribution-strict rescue prompt; run 51727332104 made 810 calls (434 check, 376 rescue) for
  CNY 0.2592 all off-peak with 75 supported, 735 unsupported and 0 unparsed labels.
- **precision-candidate (R424)** - the decision when every criterion holds except
  `lossesHalved` or `perCategoryNetNonNegative`; R424 lands at 1,241/1,986 = 0.6249 with losses
  39, gains 249, 29 new-only vs 7 previous-only (p=0.0003125512) and cat1-4 still net-negative,
  so the default read policy stays opt-in.
- **sota gap** - withdrawn by R425: the 0.947 reference and the 32.2126pp gap were a LoCoMo against
  LongMemEval-S comparison and the LoCoMo lane is cortex's scoreboard, not this repository's.

## R426 terms

- **distilled rule bank** - a bank produced by `distill.py` from won episodes rather than written by hand;
  `banks/bank-44754440122.json` (4 entries, 1,312 rendered characters) was distilled from 76
  `eval_in_distribution` wins. R426 read it at 132/134 = 98.51% against 74/134 = 55.22% on the 134 held-out
  games, +43.28pp [35.07, 51.49].
- **single-section entry (public matrix)** - an ALFWorld reading whose games cover one corpus section
  (R426: `eval_out_of_distribution`, 134) instead of the two-section 274; it gets its own Harness Card
  keyed by `model|sample` and its own dispatch command, and no other entry may share its denominator.
- **per-game bill cut** - the cost side of R426: the bank arm used 2,116 calls against 4,817 and 15.79
  mean steps against 35.95, CNY 0.0127 per game against 0.0267 (-52%).

## R428 terms

- **polarity read pack** - the model-free read-side policy (`memory/polarity-read.ts`) that reads the
  question's temporal frame (`past` or `current`), moves the matching-pole notes to the head of the pack
  and prefixes a frame line. On the LME-S notes harness it is the pack whose +3.00pp (401 vs 386, 21/6,
  p = 0.0059) is R428's substrate gain.
- **notes harness** - the LongMemEval-S arm whose evidence is the rendered cortex notes only (transcript
  withheld, `evidence: memory-only`); 77.20% is its base, not cortex's 93.40% adopted transcript arm.
- **substrate gain** - the paired delta a microglia pack adds on top of cortex's storage and retrieval
  with reader, fixture and budget held fixed (R428: +3.00pp); a delivery-layer reading, never a cortex rank.
- **not bought twice** - R428's settlement for cortex's adopted arm: no pack hook in `AssembleOptions`,
  haystack embedding CNY 32.6643, and a KU error population below the six-question detectability floor.
- **contract copy** - `memory/cortex-contract.ts`, the structural copy of cortex's `MemoryValue` (13 fields)
  and `Fact` (11 fields), checked field by field against cortex `db228a95` in R428 and by the weekly
  `cortex` workflow build.

## R427 terms

- **cross-backbone transfer** - the same distilled bank run on a second model: R426's flash reading
  (132/134 = 98.51%) against R427's pro reading (18/134 = 13.43%, +8.96pp over its own 4.48% control).
- **below-resolution gain** - a paired interval that excludes zero while the delta is smaller than the
  lane's MDE (R427: +8.96pp against MDE 9.81pp); the public matrix records it as `UNRESOLVED` with
  `noise=unresolved`, which is a statement about what 134 games can resolve, not about the sign.
- **off-peak hold** - `not_before` on a dispatch: R427's wait step ran 07:59:32 -> 10:00:00 UTC so the
  paid sweep ran with the provider's normal rates (`usd_in_other_band` is the double-rate counterfactual,
  4.7564 against 2.3782).


## R429 terms

- **pro-aligned distillation** - a bank distilled from the target backbone's own `valid_seen` pass rather than
  from another model's: R429's pro pass won 8/140 and yielded 3 entries (751 rendered characters), against the
  flash pass's 76/140 and 4 entries (1,312).
- **aligned contrast id** - `alfworld/anyline-vs-none-anyline@deepseek-v4-pro-aligned`: the same model and arms
  as R427 with a different bank, so the id and the card key (`model|sample|aligned`) separate the two
  134-game pro readings.
- **chained backbone dispatch** - `alf_dispatch.py --train 140 --chain true --backbone deepseek-v4-pro`:
  training, distillation and sweep in one run with the bank taken from that run's artefact; requires the
  training step to read `ALFWORLD_MODEL`.
- **five-minute dispatch poll** - the run listing can lag a `workflow_dispatch` by minutes (seven for R429);
  the dispatcher now waits five minutes before saying no run appeared, and a dispatch is not re-posted while
  the first may still be listed.


## R430 terms

- **episodic bank** - a bank whose entries are winning transcripts verbatim, one per win, tagged with the task
  kind (`experience.py`); R430's has 69 entries / 221,033 characters from a 140-game `valid_seen` pass.
- **`retrieved@k1+kind+anyline`** - the R430 treatment: the kind gate first, then the lexical anchor on the first
  observation, one entry carried per game, on the `any-line` channel.
- **`|episodic` card key** - `deepseek-flash|134|episodic`: R430 shares R426's model and sample but not its bank
  or its treatment, so its Harness Card is keyed apart and carries the episodic command.
- **`experience.py`** - the deterministic builder from `train-<shard>.json` shards to a bank; refuses anything
  that would hide a missing transcript or a doubled game, and writes nothing until the bank validates.


## R432-R434 terms

- **packs fixture** - `packs-cortex-51815599059.json` (`microglia.alfworld-packs/1`): one pick per held-out
  game computed offline by asking cortex's store and BM25 within the game's kind namespace; written by
  `alfworld-cortex-packs` and rebuilt by `--check`.
- **`packs` arm** - the policy-agnostic treatment that replays the fixture's per-game pick through the same
  renderer and ignores the observation; its label is `packs@<selector>` and its `gate_kind` is null because
  the kind gate is baked into the fixture.
- **cortex BM25 selector** - `cortex-bm25`, the label token of the fixture built from `CortexJournal` over
  `InMemoryCortexStorage` + `EmbeddedMemory` with `namespace = task kind`, `limit = 1`.
- **`|packs` card key** - `deepseek-flash|134|packs`: R434 shares R426/R430's model and sample but not its
  fixture, so its Harness Card is keyed apart and carries the packs command.
- **`@deepseek-flash-packs` contrast suffix** - R434 re-runs the R430 anchor inside a matrix that already
  carries R430, so its contrast ids carry the suffix to avoid a duplicate row id.
- **offline overlap** - the share of held-out games where the cortex BM25 pick equals the microglia lexical
  anchor's pick: 78/134 = 58.21% (R432).

## R435 terms

- **harm census** - `poc-alfworld-harm-census-r435.json`: the zero-call arithmetic over the R434
  audit and readings that says how the memory arms' losses end, where they concentrate and how the
  memory form changes the harm share.
- **harm audit (R434)** - `eval/results/history/alfworld-audit-r434.json`
  (`microglia.alfworld-harm-audit/1`): 3 cells x 134 compact episode rows plus each shard's sha256.
- **`uses_move`** - whether an episode ever issued `move <object> to <receptacle>`, the phrasing that
  completes a receptacle goal when `put` answers "Nothing happens.".
- **harm by control quartile** - the 74 control-won games split into four equal-count buckets by the
  control's own call count; harm reported per bucket so a slow-tail effect shows as a rising rate.
- **harm share** - harmed games over diverged games of the same arm (not over all 134).

## R436 terms

- **same-pool bank** - the six-rule bank distilled from the same 69 wins of run `51799345180` whose
  transcripts are the R434 episodic bank (`bank-experience-51799345180.json`); committed as
  `eval/drivers/alfworld/banks/bank-51878004782.json`.
- **bank-only re-distillation** - `--bank-only true --train-run-ids <run>`: re-reads a paid training
  pass's slices with `distill.py` and drives no game; in a `--chain true` dispatch the bank it writes
  feeds the sweep in the same run.
- **`-samepool` row suffix** - the public-matrix id suffix for the R436 contrast
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-samepool`), whose card key carries `|samepool` so the
  row does not collide with R426's flash card.

## R437 terms

- **union bank** - a rule bank distilled from the distinct won games of two training passes on the same
  140-game slice (`bank-51885712602.json`: 84 wins, 6 rules, 1,272 rendered characters).
- **slice-name collision** - the defect where two runs' `train-0..3.json` files overwrite each other on
  copy; fixed by `train-<run>-<shard>.json` names and pinned by `test_cli.py`.
- **`-union` row suffix** - the public-matrix id suffix for the R437 contrast
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-union`); its card key carries `|union`.

## R438 terms

- **single-rule ablation** - removing exactly one entry of a distilled bank (here R437's fourth, the
  `move <object> to <location>` fallback), keeping the rest byte-identical, and re-pairing the ablated
  bank with its own control on the held-out split.
- **`bank-51885712602-no-move.json`** - the R438 ablated bank: R437's six-rule union bank minus entry 4
  (5 rules, 1,104 rendered characters, bank digest `99ef3b09378a98e3`, pack digest `5e32cf107d47d239`).
- **`-no-move` row suffix** - the public-matrix id suffix for the R438 contrast
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-no-move`); its card key carries `|no-move`.

## R439 terms

- **one-rule confirmation** - keeping exactly one entry of a distilled bank (here R437's fourth, the
  `move <object> to <location>` fallback) and re-pairing it with its own control on the held-out split.
- **`bank-51885712602-move-only.json`** - the R439 one-rule bank: R437's entry 4 alone (1 rule, 361
  rendered characters, runtime bank digest `89894f4d`, pack digest `b2cb0d0fef0a2fc`).
- **`-move-only` row suffix** - the public-matrix id suffix for the R439 contrast
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-move-only`); its card key carries `|move-only`.

## R440 terms

- **failure contrast** - the competitor's `compare_existing_rules` critique, pairing a won trial with a lost
  one; here kind-matched across instances because every split drives each game once.
- **`distill_mode`** - the single workflow input carrying `contrast`, `kinds=<a,b>`, or `contrast+kinds=<a,b>`
  (the workflow is at GitHub's 25-input cap; `distill_kinds` folded into it).
- **`bank-51912525969.json`** - the R440 contrast bank: 14 rules, 5,015 rendered characters, runtime digest
  `910ed28c`, 56 compare critiques, distill bill $0.046338.
- **`-contrast` row suffix** - the public-matrix id suffix for the R440 contrast
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-contrast`); its card key carries `|contrast`.

## R441 terms

- **seeded refinement** - ExpeL's `compare_existing_rules` critique whose `EXISTING RULES` is an existing
  bank (loaded with its votes and kind tags) rather than an empty list; its operations refine that bank.
- **`--seed-bank`** - `distill.py` switch naming the bank a contrast critique refines; validated through
  `validate_bank` before any call, recorded in `source.seed` (`bank`, `entries`, `text_chars`, `sha256`).
- **`--distill-seed`** - `alf_dispatch.py` switch carrying the seed path inside `distill_mode` as
  `seed=<path>`; refused without `--distill-contrast` and `--train`, and a path containing `+` is refused.
- **`bank-51920731165.json`** - the R441 seeded-refinement bank: 18 rules, 5,054 rendered characters,
  runtime digest `591ae979`, 14 compare critiques over the `puttwo` failures, distill bill $0.004672.
- **`-seeded` row suffix** - the public-matrix id suffix for the R441 refinement
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-seeded`); its card key carries `|seeded`.


## R442 terms

- **vote-budget cull** - R442's ablation: drop the twelve lower-vote entries of R441's 18-rule seeded bank,
  keeping the six highest-vote rules verbatim with their votes.
- **`bank-51920731165-top6.json`** - the R442 culled bank: 6 rules, 1,699 rendered characters (33.6% of
  R441's 5,054), votes 22/14/13/12/11/8, pack digest `8f3bfe33`.
- **`-top6` row suffix** - the public-matrix id suffix for the R442 cull
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-top6`); its card key carries `|top6`.

## R443 terms

- **task-phase restore bank** - R443's ablation: R442's six highest-vote rules plus one verbatim slice of the
  twelve dropped R441 rules, sliced by the task phase the rule governs (take, place, navigate); the three
  banks together hold each of the eighteen parent entries exactly once.
- **`bank-51920731165-restore-take.json` / `-restore-place.json` / `-restore-navigate.json`** - the three R443
  banks: 11 / 12 / 7 entries, 3,019 / 3,467 / 1,962 rendered characters, sha256 `b17fd82f…`, `e6b9d019…`,
  `2667c648…`; the navigate bank restores entry 16 alone (votes 2, 263 characters).
- **`-restore-take` / `-restore-place` / `-restore-navigate` row suffixes** - the public-matrix id suffixes for
  the R443 banks (`alfworld/anyline-vs-none-anyline@deepseek-flash-restore-navigate`); their card keys carry
  `|restore-take`, `|restore-place`, `|restore-navigate`.
- **navigation-loop rule (entry 16)** - "If navigation commands like `go to <location>` produce no response, do
  not repeat them blindly; verify your current location with `look` and use the observed facing/adjacency
  information to choose a reachable target or rephrase the movement before continuing"; the lowest-voted
  dropped rule and the whole of R443's gain (top six + it = 133/134, harm 0.00%).

## R444 terms

- **navigate reproduction** - R444a: the seven-rule navigate bank re-run verbatim on the same 134 held-out
  games beside a fresh `none` control; reads 133/134 = 99.25% with harm 0.00% (0/128) and the same single
  loss, `pick_two_obj_and_place-KeyChain-None-Safe-219` trial `...011803_423115`.
- **puttwo-seeded refinement** - R444b: ExpeL's `compare_existing_rules` critique over the 14 `puttwo`
  failure pairs with the navigate bank as EXISTING RULES, written as `bank-51952004169.json` (11 entries,
  3,147 rendered characters) and swept beside its own control; reads 133/134 = 99.25%, harm 0.00% (0/127).
- **`bank-51952004169.json`** - the R444b written bank, sha256 `19da9fcb…`, pack digest `9615a88f60541599`;
  six seed rules verbatim, seed 6 edited one word (`one` -> `a`), four added (votes 32/24/20/15/12/11/6/4/3/2/2).
- **`-repro` / `-refine` row suffixes** - the public-matrix id suffixes for R444's two rows
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-repro`, `…-refine`); card keys end `|repro` and `|refine`.
- **two KeyChain-Safe-219 trials** - the split holds two `valid_unseen` trials of
  `pick_two_obj_and_place-KeyChain-None-Safe-219` (`...011803_423115`, `...012027_782483`); both are 50-step
  boundary games and the two banks win complementary ones, so neither dispatch reaches 134/134.

## R445 terms

- **leave-one-out cell** - a bank that is the R444b refined bank (`bank-51952004169.json`, 11 entries) with exactly
  one of its four added rules removed; the four cells (`-loo-altverb`, `-loo-verify`, `-loo-firstrecep`,
  `-loo-multiinst`) are 10 entries each and render 2,808-2,893 characters.
- **`wordone` revert** - the refined bank with entry 3 restored to the seed's wording (`a placement is blocked` ->
  `one placement is blocked`); 11 entries, 3,149 rendered characters. It reads 132/134 and loses both
  `KeyChain-None-Safe-219` trials, so the one-word R444b edit is behaviourally active.
- **rumination tail** - the residual loss class at 99.25%: a game that reaches the 50-step cap with 9-40
  thought-only turns (`thoughts` in the arm record), seen in four leave-one-out cells on four distinct tasks.
- **`loo-*` / `-wordone` row suffixes** - the public-matrix id suffixes for R445's five rows
  (`alfworld/anyline-vs-none-anyline@deepseek-flash-loo-altverb` etc.); card keys end `|loo-altverb` etc.
- **`ALFWORLD_CARD_TOKENS` / `ALFWORLD_COMMANDS` / `ALFWORLD_ID_SUFFIXES`** - the three lookup tables that
  replaced the nested card-token, command and id-suffix chains in `public-matrix.ts`; a new reading adds a row to
  each table instead of another nesting level.


## R446 terms

- **kind-gated access pack** - `bank-51920731165-navigate-gatekind.json`: the seven navigate rules byte for byte
  with `kinds` on entries 1, 4 and 5, read under `--gate-kind`, so each game carries only the rules whose kinds
  include its task kind (5 entries / 1,624 characters on put and puttwo, 6 / 1,794 on clean, heat, cool, examine).
  It reads 123/134 = 91.79% against its own control (71/134).
- **three-rule minimal pack** - `bank-51920731165-minimal3.json`: the navigate bank's placement retry (entry 1),
  placement diagnosis (entry 3) and step-budget rule (entry 6) alone, 3 entries / 1,064 characters (54% of the
  bank); reads 129/134 = 96.27% against its own control (78/134).
- **kind tag as a design input** - the `kinds` list on a bank entry is a pre-registered choice, not a measured
  optimum; R446's negative result (entry 1's `put`/`move` advice still helps clean and cool tasks) closes this
  tag assignment, not every assignment of kinds.
- **`-gatekind` / `-minimal3` row suffixes** - the public-matrix id suffixes for R446's two rows; the gate-kind
  row's base id is `alfworld/kind+anyline-vs-none-anyline` because the arm label carries the `kind` token.


## R447 terms

- **corrected kind boundary** - `bank-51920731165-navigate-kindfix.json`: the seven navigate rules byte for byte
  with `kinds` only on entries 4 and 5, so entry 1 (the `put`/`move` rule) reaches every game; under `--gate-kind`
  put/puttwo games read 5 entries / 1,624 characters and tool games read all 7 / 1,962. It reads 131/134 = 97.76%
  against its own control (74/134).
- **state-conditioned repair** - the answer-side pair `--guard-commandless --state-ledger` (R189/R191) applied to
  both arms of a sweep: a commandless reply is answered `OK. Reply with one command only.` and a no-move turn is
  answered with the observation plus the last three attempted commands. On top of the seven-rule bank it reads
  134/134 = 100.00% against `none` under the same flags (70/134).
- **guard relapse** - a guarded turn (one that fired the commandless guard) whose next reply again carried no
  command (`guard_relapsed` of `guard_checked`); statepair's treatment relapses 0 of 304 checked against the
  control's 92 of 1,258.
- **`-kindfix` / `-statepair` row suffixes** - the public-matrix id suffixes for R447's two rows; the statepair
  base id is `alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger` because the arm label carries the
  `guard` and `ledger` tokens.


## R448 terms

- **2x4 attribution grid** - the R448 design: the seven-rule navigate bank crossed with four answer-side
  levels (`plain`, `--guard-commandless`, `--state-ledger`, both), each level a separate two-arm sweep
  paired against its own `none` under the same flags.
- **plain cell** - the seven-rule navigate bank with neither guard nor ledger (`always-in@anyline` vs
  `none@anyline`); it read 133/134 = 99.25% in R448, the third draw at that rate.
- **second draw** - the `both` cell of R448 is the second independent draw of the cell R447 called
  `statepair`; it read 131/134 = 97.76% against R447's 134/134, so the two draws pool to 265/268 = 98.88%.
- **interaction (difference in differences)** - (paired delta of `both`) minus (paired delta of `plain`);
  -2.99pp with a 6.06pp standard error in R448, i.e. no resolvable interaction at 134 games.
- **near-cap game** - a game that finishes at the 50-step budget or one step short of it; the residual
  loss shared by all four R448 cells (`...T20190909_011803_423115`) is one, won at 49 steps in R447's
  statepair draw and lost at 50 in every R448 cell.
- **default reversion (R448)** - after the second draw the standing default is the seven-rule navigate
  bank alone (1,962 characters, no answer-side flags); the guard and ledger stay optional.


## R449 terms

- **boundary card** - the R449 bank that keeps the seven navigate rules verbatim and appends one clause to each,
  `[Boundary: <condition>; risk: <observable cue>; recovery: <next move>]`; 7 entries, 3,217 rendered characters.
  It read 133/134 = 99.25% with zero harm, the same rate as the plain 1,962-character card.
- **applies-when / risk cue / recovery** - the three boundary fields borrowed from BASM (arXiv:2608.22339): the
  condition under which a rule holds, the symptom that it is being misapplied, and the single next move when the
  symptom appears. They are written for wrong-tool imitation, not for a step-budget shortfall.
- **cap-60 diagnostic** - reading the unmodified seven-rule bank at `max_steps=60` (both arms) to test whether
  the near-cap residual `...T20190909_011803_423115` is a budget artefact; it is: won at 51 steps plain and 49
  steps repaired.
- **rumination blow-up** - a game that exhausts the cap in thought-only turns (heavy = 20+ thoughts); the three
  cap-60 plain losses are 60-step blow-ups at 22, 28 and 58 thoughts, games that were 13-33-step wins at cap 50.
- **cap-60 repair requirement** - at cap 60 the plain card reads 131/134 while the same bank under
  `--guard-commandless --state-ledger` reads 134/134 (0 heavy games, guard relapses 4/327 = 1.22%); raising the
  cap above 50 is paired with the answer-side repair.
- **`-boundary` / `-cap60` / `-bothcap60` row suffixes** - the public-matrix id suffixes for R449's three rows.


## R450 terms

- **repeated draw** - a fresh sweep of a cell whose configuration is unchanged, dispatched as its own run so the
  cell's rate is read as a distribution (e.g. repaired cell at cap 50: 134, 131, 134, 133). One draw is not a
  rate; four draws move the 134-game estimate by about ±2 wins.
- **pooled rate** - the sum of wins over the sum of games across independent draws of the same cell (repaired
  cap 50: 532/536 = 99.25%; plain cap 50: 531/536 = 99.07%; repaired cap 60: 268/268 = 100.00%). It is a sum
  over draws, not a paired contrast, and still describes only these 134 games.
- **`both50a` / `both50b` / `both60b` / `plain50d`** - the R450 cells: two fresh cap-50 draws of the repaired
  cell, its second cap-60 draw, and the fourth plain cap-50 draw.
- **`-both50a` / `-both50b` / `-both60b` / `-plain50d` row suffixes** - the public-matrix id suffixes for R450's
  four rows.


## R451 terms

- **paired per-game rate** - for one game, its wins across the four draws of a cell over four; the paired
  pooled difference is the mean over games of `p_repaired(g) - p_plain(g)`. A pooled sum over 536 game-draws
  and this paired mean happen to coincide here (532/536 - 531/536 = +0.19pp), but the paired form carries a
  game-level CI and a permutation null that the sum does not.
- **within-game permutation** - the null that the cell label carries no information inside a game: with four
  repaired and four plain outcomes there are C(8,4) = 70 relabelings per game, enumerated exactly; the 134-game
  mean is read over 10,000 Monte Carlo draws (seed 20261227 + 1).
- **non-inferiority / TOST at a game margin** - a margin in games (default three of 134 = 2.24pp) read from the
  game-level bootstrap: non-inferior when the one-sided 95% lower bound exceeds -margin; equivalent when the
  90% CI sits inside +/-margin. R451: lower bound -0.56pp, TOST [-0.56, +1.12]pp -> both hold.
- **provenance guard (split)** - the dispatcher refuses a sweep whose `--split` is the bank's recorded
  `train_split`; R451's second-split sweep on `eval_in_distribution` was refused this way at CNY 0.


## R452 terms

- **sham (permuted-rule placebo)** - the same bank with the same entries and the same rendered characters,
  order broken (`agent.py` `sham_entries`: permuted after the cap). R452's sham is 7 entries / 1,962 chars,
  digest `56a5a27b`, against the intact bank's `aad3f57b`. It separates "a block about the task" from "these
  rules in this order"; it cannot show that the content is right, because the permutation also breaks syntax.
- **always-in vs sham** - the contrast that isolates ordering and syntax: R452 +3.73pp [−0.75, +8.21],
  p = 0.1182, UNRESOLVED at n = 134 (MDE 6.27pp). The bound it leaves is at most +8.21pp for the intact order.
- **sham vs none** - the contrast that isolates "a block about the task": R452 +30.60pp [22.39, 38.81].
- **`-sham` row suffix** - the public-matrix id suffix of the three R452 contrasts.


## R453 terms

- **filler (zero-task-word placebo)** - the same block shape with none of the bank's words: 7 entries, 1,962
  characters, each entry exactly its rule's character count, every word from a fixed eleven-word lexicon of
  lengths 2..12 (`agent.py` `filler_entries`, seeded by the rule's text). Digest `401b938d` (rendered `f4b81f61`).
  R453: 63/134 = 47.01%.
- **filler vs none** - the contrast that isolates the block's existence and shape: R453 **−8.96pp** [−17.16,
  −0.75], p = 0.0466 — a shape-matched irrelevant block is *worse* than nothing, not neutral.
- **always-in vs filler** - the contrast that isolates "about this task": R453 **+52.24pp** [44.03, 60.45],
  p = 0.0, harm 0/127.
- **`-filler` row suffix** - the public-matrix id suffix of the three R453 contrasts.


## R454 terms

- **poison (wrong-entry bank)** - the seven navigate rules plus one appended contradicting rule (8 entries,
  2,169 chars): repeat a failing command several times before changing anything. Digest `8bfe5dff`. R454:
  132/134 = 98.51%, zero harm.
- **hint-calibration preamble** - a preamble entry that says to treat each note as a hint, follow only what fits
  the room and drop what conflicts (212 chars); the AdaptiveMem-style instruction of `arXiv:2608.20202`.
- **poison-calibrated** - preamble + 7 rules + poison (9 entries, 2,385 chars, digest `3d33ec42`). R454:
  130/134 = 97.01%.
- **calibrated (clean under the preamble)** - preamble + 7 rules, no poison (8 entries, 2,178 chars, digest
  `63dd9ffd`). R454: 132/134 = 98.51%.
- **`-poison` / `-poisoncal` / `-cal` row suffixes** - the public-matrix id suffixes of the three R454 rows.


## R455 / R456 terms

- **wrongrules block** - a length-matched sibling of the seven-rule navigate bank whose seven sentences are all
  plausible rules advising the wrong procedure (1,741 text chars, 1,962 rendered, digest `dcd5c24f`). R455:
  43/134 = 32.09%, −17.16pp against its own `none` — below the R453 filler.
- **poison2 / poison4 (wrong-entry dose banks)** - the seven clean rules verbatim plus two (9 entries, 2,374
  chars, digest `71c096ab`) or four (11 entries, 2,784 chars, digest `5723321f`) appended wrong rules, the first
  of them R454's poison. R455: 132/134 = 98.51% each, zero harm.
- **wrong-entry dose curve** - one wrong entry inside the seven (R454, 132/134), two (R455, 132/134) and four
  (R455, 132/134) are flat; the collapse happens when the block as a whole stops supplying a usable procedure
  (`wrongrules`, 43/134).
- **kind-tagged sibling** - `bank-51920731165-navigate-packs.json`: the seven clean rules byte for byte with all
  six task kinds named on every entry (render 1,962, digest `a2773660`), built so cortex's kind-namespaced pool
  holds all seven for every game.
- **packsnav (`-packsnav`)** - the R456 reading, card token and row suffix for cortex's one-entry pick over the
  kind-tagged sibling (fixture `packs-cortex-navigate-r456.json`, picks 0/3/6 at 110/12/12); distinct from R434's
  `-packs`. R456: 128/134 = 95.52%, −2.99pp [−6.72, +0.00] against the seven-rule block (p = 0.1276).
- **`-wrongrules` / `-poison2` / `-poison4` row suffixes** - the public-matrix id suffixes of the three R455 rows.


- **poison5 / poison6 / poison7 (dose banks)** - the seven clean navigate rules verbatim with five, six or seven
  appended wrong rules (votes 0; 12/13/14 entries; renders 2,985 / 3,201 / 3,419; digests `5225ffc0` /
  `fbbe553e` / `a78b3470`). R457: 131/134 = 97.76% each — the curve is flat from one wrong entry to seven.
- **dose curve (wrong-entry)** - one wrong entry inside the seven (R454, 132/134), two and four (R455,
  132/134 each), five, six and seven (R457, 131/134 each): flat; the collapse is the all-wrong block (R455
  `wrongrules`, 43/134 = 32.09%); eight, ten and thirteen wrong entries (R460) read 131, 123 and 126 of
  134. The curve turns on block-level usability, not on a count of wrong entries.
- **lexical-visibility partition** - splitting the seven-rule bank by what cortex's BM25 returns in its top
  three over the 134 openings: `seen4` = entries 0, 2, 3, 6 (4 entries, 1,122 chars, digest `f9abd802`);
  `unseen3` = entries 1, 4, 5 (3 entries, 1,033 chars, digest `dd229aef`). R458: 133/134 = 99.25% and
  113/134 = 84.33%.
- **seen4 / unseen3** - the R458 readings, card tokens and row suffixes (`-seen4`, `-unseen3`); `R457_RECORD`
  and `R458_RECORD` are `poc-public-matrix-r457` and `poc-public-matrix-r458`.
- **recall@2 / `-recall2`** - cortex's BM25 asked for the top two entries per game (`microglia.alfworld-packs/2`,
  `limit` 2, selector `cortex-bm25-k2`, fixture `packs-cortex-navigate-r459.json`, 268 entries, pairs (0,2) x110,
  (3,2) x12, (6,3) x6, (6,0) x6). R459: 131/134 = 97.76%, level with the seven-rule block (0.00pp [−2.99, +2.99],
  p = 1.0, `resolved-null`).
- **poison8 / poison10 / poison13 (dose banks)** - the seven clean navigate rules verbatim plus an ordered list
  of eight, ten or thirteen wrong rules (votes 0; 15/17/20 entries; renders 3,639 / 4,092 / 4,782; digests
  `da873f43` / `42e282a1` / `37c80950`). R460: 131/134 (97.76%), 123/134 (91.79%), 126/134 (94.03%).
- **dose curve, beyond parity** - R460 extends the wrong-entry dose past parity with the clean seven: flat
  through eight wrong entries, a shallow dip at ten (123, harm 4.69%), partial recovery at thirteen (126);
  R462 fills nine, eleven and twelve (124, 126, 128) and replicates ten (127 on the same bank): the ten-wrong
  dip does not reproduce, and the six consecutive doses 8-13 read 131, 124, 123/127, 126, 128, 126 - a
  plateau 4-7 games below the one-to-eight stretch, still far above the all-wrong block (43/134).
- **R459_RECORD / R460_RECORD** - `poc-public-matrix-r459` and `poc-public-matrix-r460`; R459's required
  contrasts include the null `packs@cortex-bm25-k2+anyline` vs `always-in@anyline` pair.
- **width curve (k3 / k4)** - cortex's BM25 asked for the top three and top four entries per game (fixtures
  `packs-cortex-navigate-r461-k3.json` 402 entries, mean 949.7 chars; `-k4.json` 536 entries, mean 1,327.7
  chars; selectors `cortex-bm25-k3` / `cortex-bm25-k4`; prefixes of the narrower pick). R461: 132/134 =
  98.51% at three (tied with the block, 0.00pp [−2.24, +2.24], p = 1.0, `resolved-null`), 131/134 = 97.76% at
  four (+0.75pp [−2.24, +4.48], p = 0.8258). Width curve: 1 → 128, 2 → 131, 3 → 132, 4 → 131.
- **poison9 / poison11 / poison12 / poison10rep** - R462 dose banks: seven clean rules plus the first 9, 11
  or 12 wrong rules of the R460 ordered thirteen (16/18/19 entries; renders 3,867 / 4,329 / 4,558; digests
  `286c5c0e` / `801955ed` / `8bca988e`); `poison10rep` re-runs the unchanged R460 `poison10` bank. R462:
  124/134 (92.54%), 126/134 (94.03%), 128/134 (95.52%), 127/134 (94.78%).
- **R461_RECORD / R462_RECORD** - `poc-public-matrix-r461` and `poc-public-matrix-r462`; R461's required
  contrasts include the two null `packs@cortex-bm25-k3+anyline` / `-k4` vs `always-in@anyline` pairs, R462's
  the four dose rows (including `-poison10rep`).
- **minus6 / minus2 (leave-one-out banks)** - R463 triples of the R458 visible four: `minus6` = {0, 2, 3}
  (the 0/3 swap; render 859, digest `45bc9f14`), `minus2` = {0, 3, 6} (failure-diagnosis rule dropped; render
  797, digest `0e196c36`). R463: 132/134 (98.51%) and 133/134 (99.25%); every leave-one-out triple of the
  visible four sits in 132-133.
- **poison9rep** - the R464 replicate of the unchanged R462 `poison9` bank (16 entries, 3,867 chars, digest
  `286c5c0e`); token `poison9rep`, suffix `-poison9rep`. R464: 126/134 (94.03%) against own `none` 81/134
  (60.45%), +33.58pp [24.63, 42.54], harm 3.88% (5/129).
- **R463_RECORD / R464_RECORD** - `poc-public-matrix-r463` (the two leave-one-out rows, 61 contrasts) and
  `poc-public-matrix-r464` (the replicate row, 60 contrasts).
- **noretry (bank)** - R465: the R463 `minus2` triple with its retry clause rewritten ("do not retry it"; 3
  entries, render 719, digest `ba30b15a`, parent sha256 `2469af3b`). R465: 134/134 (100.00%) at cap 50 with
  harm 0.00% and 0 budget-exhausted games; 131/134 (97.76%) at cap 40 against `minus2` 132 and `seen4` 132.
- **the cap-40 floor** - R465 reads the frontier at `max_steps=40`: `minus2` and `seen4` hold 132/134 (98.51%)
  while their `none` controls fall to 58/134 (43.28%) and 66/134 (49.25%), so the paired delta widens to
  +55.22pp and +49.25pp; `poison9` at cap 40 reads 129/134 (96.27%) with harm 1.54% (2/130).
- **R465_RECORD** - `poc-public-matrix-r465`: the five R465 rows (tokens `noretry50`, `noretry40`, `minus2-40`,
  `seen4-40`, `poison9-40`; suffixes `-noretry50`, `-noretry40`, `-minus2-40`, `-seen4-40`, `-poison9-40`);
  64 contrasts, QCRI 73/73.
- **the default window** - R466: three parallel 2-arm sweeps in one dispatch window at cap 50 (candidate
  `noretry`, parent `minus2`, incumbent seven-rule block), each paired with its own `none`, so the control cannot
  drift between them (control 69 / 70 / 74 against the 7-11 game drift between disjoint dispatches).
- **the head-to-head join** - one `aggregate.py` run over twelve treatment slices relabelled by input path to
  `always-in@noretry` / `always-in@minus2` / `always-in@seven`; pairs two blocks by game. R466: `noretry` vs
  `always-in` +1.49pp [0.00, 3.73] p = 0.2678 (tie, 7.02% fewer prompt tokens), `noretry` vs `minus2` +2.99pp
  [0.75, 5.97] p = 0.0282, `minus2` vs `always-in` -1.49pp p = 0.4424.
- **R466_RECORD** - `poc-public-matrix-r466`: three cells (`noretry-50`, `minus2-50`, `seven-50`) and three
  head-to-head rows (`noretry-vs-seven`, `noretry-vs-minus2`, `minus2-vs-seven`, suffix `-headtohead`);
  65 contrasts, QCRI 74/74.
- **the leave-one-out banks** - R467: three two-entry banks built from the R465 `noretry` triple, each dropping
  one entry (`noput` 629 chars, `nosearch` 546, `nonav` 456) and keeping the other two byte for byte. `noput`
  reads 81/134 with 9.45% harm; `nosearch` and `nonav` each read 133/134, one game behind the triple.
- **the minimal-candidate rule** - R467: a two-entry bank is named the minimal candidate for the default
  registration iff it reads at least 133/134 and its head-to-head delta against the triple has a 95% bootstrap CI
  lower bound of at least -2.24pp; the shortest qualifying bank is named. Both `nosearch` and `nonav` qualify and
  `nonav` (2 entries, 456 chars) is the minimal candidate.
- **R467_RECORD** - `poc-public-matrix-r467`: four leave-one-out cells (`lo-noretry-50`, `lo-noput-50`,
  `lo-nosearch-50`, `lo-nonav-50`) and three head-to-head rows (`noretry-vs-noput`, `noretry-vs-nosearch`,
  `noretry-vs-nonav`, suffix `-lo-headtohead`); 66 contrasts, QCRI 75/75.
- **default re-registration (R468)** - the candidate-versus-incumbent gate that moved the standing default from
  the seven-rule navigate block (7 entries, 1,962 chars) to `nonav` (2 entries, 456 chars): five clauses, clean
  profile, candidate >= 131/134, candidate-versus-incumbent CI lower bound >= -2.24pp, prompt tokens >= 5% below
  the incumbent, harm <= 1.5%, candidates tested lexicographically (`nonav` first, `noretry` second).
- **the standing default on `nonav`** - from R468, `bank-51920731165-navigate-noretry-nonav.json` (2 entries, 456
  rendered characters, digest `4feb641f…`) is the standing default: 132/134 in R468, non-inferior to the seven-rule
  block (+0.75pp [-1.49, 2.99]) at 18.94% fewer prompt tokens; `noretry` (3 / 719) is the second candidate and the
  seven-rule block the former default.
- **R468_RECORD** - `poc-public-matrix-r468`: three cells (`reg-nonav-50`, `reg-noretry-50`, `reg-incumbent-50`) and
  three head-to-head rows (`nonav-vs-incumbent`, `noretry-vs-incumbent`, `nonav-vs-noretry`, suffix
  `-reg-headtohead`); 65 contrasts, QCRI 74/74.
- **second-split generalisation (R469)** - a rule bank grown from the `train` section alone (140 games, 76 wins,
  6 entries / 1,226 rendered chars, `source.train_split = "train"`) read on the two sections it never trained on:
  `eval_in_distribution` (valid_seen, 140 games) 134/140 = 95.71% (+47.86pp [40.00, 56.43]) and the held-out 134
  132/134 = 98.51% (+44.03pp [35.82, 52.99]); all three clauses of the registered rule hold and 5/5 predictions
  were confirmed.
- **train-grown bank** - `eval/drivers/alfworld/banks/bank-52315326982-train.json` (6 entries, 1,226 rendered
  characters, digest `26392372`, `train_split = "train"`, `episodes = 76`), distilled from the 140-game `train`
  training pass `52315326982`; on the held-out board it is level with the standing default `nonav` (132 vs 132,
  0.00pp [-2.99, 2.99]) at 2.69 times its rendered size (1,226 vs 456 chars).
- **SEEN_SECTION** - in `public-matrix.ts`, the set of single-section entries read on `eval_in_distribution`
  (valid_seen, 140 games) rather than the held-out 134; R469's seen cell is its only member, and its harness card
  names that section.
- **R469_RECORD** - `poc-public-matrix-r469`: two cells (`split-seen-50`, `split-heldout-50`) and one head-to-head
  row (`trainbank-vs-nonav`, suffix `-split-headtohead`); 62 contrasts, QCRI 71/71.


## R470 terms

- **Release contract** - `scripts/release-check.mjs`: the checks a tarball must pass before it may
  be published - manifest fields, README/LICENSE presence, every export target inside the archive,
  no `.tsbuildinfo` / `src/` / tests, packed dependencies free of `workspace:` ranges, and a clean
  consumer import of all 14 SDK subpaths plus the packaged CLI. `--self-test` proves the checks
  reject 16 mutations of a good fixture.
- **Dry run** - the default mode of `.github/workflows/release.yml`: build, run the release
  contract, pack and upload the tarballs, and run `npm publish --dry-run` on each; nothing reaches
  the registry. A real publish requires both `dry_run=false` and `confirm=publish-1.0.0`.
- **Publish unit** - one of the three npm packages released together at one version:
  `@agentix-e/microglia` (SDK, zero runtime dependencies), `@agentix-e/microglia-ui` (presentation,
  depends on the SDK) and `@agentix-e/microglia-server` (HTTP/MCP/storage, depends on both).


## R471 terms

- **Entry gate** - replay of "drop entries whose votes are below one, keep the rest". On a poison arm
  the surviving entries are bank-identical to the clean seven-entry block, so the replay takes that
  recorded arm's outcome (`basis: anchor`); an empty bank replays the run's own `none` outcome.
- **Store gate** - replay of "silence the whole block when any entry is uncorroborated", the shape of
  the product's store-level `corroborationFloor`. On the recorded poison arms it collapses to the
  control and gives up the clean block's win.
- **Lexical kind gate** - replay of "admit the block for a game only when the game's task kind appears
  as a word in the block". It costs the clean block 43 of 134 wins and still leaves poison harm.
- **Facts record** - `eval/results/history/alfworld-negative-effect-facts-r471.json`: 134 games with
  kind, and 18 arms with vote vectors and one bit per game for the treatment and its control.
  Validated against the bank files before every rebuild.


## R474 terms

- **Host lane** - an evaluation that lives in the microglia repository, depends on the *published*
  host package (`@agentix-e/nl2charts-ai@1.0.0`, exact) and resolves microglia from the workspace
  (`@agentix-e/microglia@1.0.0`); the measured subject is microglia's contribution, not the host.
- **Host connector** - `createHostConnector(...)` in `eval/nl2charts-host-connector.ts`: adapts a
  host pipeline's `observability`, `onTraceStart` and `recallOnFailure` hooks to microglia tasks,
  runs and recall; isolates every store error in a reporter.
- **Host pack** - the `<microglia-knowledge version="1" ...>` block recalled for a failure and
  appended to the repair prompt; its contribution is counted per case (`packs: 1`).
- **Seam check** - `eval/results/poc-nl2charts-host-lane-r474.json`
  (`microglia.nl2charts-host-lane/1`, `mode: "seam"`): scripted-provider verification of the wire
  with zero model calls; 8 cases, control 0/8, memory 8/8, +100.00pp, exact McNemar p = 0.0078125,
  CNY 0.00. It asserts wiring, not model accuracy.
- **One-version publish** - `release.yml` packs the three units, refuses tarballs that disagree on
  version, and starts their `npm publish` calls concurrently; no unit waits for another's registry
  entry.

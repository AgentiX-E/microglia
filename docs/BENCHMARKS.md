# Benchmarks, leaderboards, and the column none of them publishes

The project's claim is about a **data flywheel**: extract an experience from one episode, and use it to raise the
success rate of the next. That claim can only be settled on a benchmark where the same agent runs the same tasks
twice — once with the experience and once without. This page states which benchmarks can do that, what each
leaderboard publishes, and where this implementation sits.

![accuracy against cost, three panels](benchmarks/accuracy-cost.svg)

Regenerate with `python3 scripts/accuracy-cost.py`. Every number in it is either a fold committed to this repository
or a leaderboard row with a date; nothing is estimated.

## What the three panels are

| panel | quantity | sample | why it is separate |
| --- | --- | --- | --- |
| left | pass@1 against prompt tokens **per task**, both coordinates from one run | 40 held-out retail tasks, one trial, 74 learned | the only place this project has both coordinates |
| middle | published pass^4, τ²-bench **retail** | 114 tasks, four trials | the field publishes the accuracy and no bill |
| right | published pass^4, τ²-bench **airline**, including this lane's own R41 | 50 tasks, four trials | the one column where microglia has a pass^4 on the leaderboard's own scale |

Three panels rather than one scatter, because pass^4 over four trials on 114 tasks and pass@1 over one trial on 40
are different quantities. A single axis carrying both would be the category error this project spends its rounds
refusing.

**The left panel's arrows are the treatment effects and they are the whole story of the last two rounds.** R198's
block arm bought +2.5 pp for 3,299.6 extra tokens an episode. R204's guidance arm came back with a *negative*
premium — the arm spent less than its control — because 34 of its 40 episodes carried nothing at all: a refusal
costs a summariser call and saves a block. That is not an efficiency, and the readback grades it as a failed
prediction rather than a saving.

## The benchmarks this claim can be tested on

| benchmark | leaderboard | LLM in the loop | reference stack | what it scores | cost published | this project |
| --- | --- | --- | --- | --- | --- | --- |
| **τ²-bench** (retail, airline) | its own board; submissions carry trajectories | **yes** — agent loop with a user simulator | **Python** (upstream), **TypeScript** in this repo's driver | pass^k on task completion | **2.0 only, on a minority of rows**: 8 of 48 retail, 9 of 47 airline, 9 of 43 telecom | measured: pass@1 82.5 / 85.0 / 87.5 on 40 retail tasks; retail pass^1 **84.20** on the 114-task domain at **$0.00558** a trajectory; airline pass^4 36.0 (void) and 46.0 on 50 tasks |
| **BIRD** (dev / Mini-Dev) | its own board, EX by submission | **yes** — generator, optional selector ensemble | **Python** | execution accuracy | **no** | measured: 57.63 dev (n = 1,534) no memory, 56.26 memory arm |
| **ALFWorld** | its own board | **yes** — embodied agent | **Python** | task success | **no** | measured, with 8 failure trajectories unexplained |
| **LongMemEval** | paper tables, no public board | **yes** | **Python** | answer accuracy over long sessions | **no** | not run here |
| **LoCoMo** | paper tables (Mem0 et al.) | **yes** | **Python** | QA over very long conversations | tokens per call, unusually | not run here |
| **MemoryAgentBench** | paper tables | **yes** | **Python** | multi-turn memory operations | **no** | not run here |
| **MEME** | paper tables | **yes** | **Python** | memory-editing accuracy | **no** | not run here |
| **MemTrapBench** | paper tables | **yes** | **Python** | whether a memory *misleads* | **no** | not run here; its AdaptiveMem direction is registered as a candidate arm |

**Answer to "is the field's instrumentation complete?" — no, and the gap is four columns, of which one has just
narrowed.** Every leaderboard above publishes an accuracy. One of them — τ² 2.0 — now also publishes a **cost per
trajectory on a minority of rows**, which is new since the earlier charts on this page were drawn and is the reason the
frontier chart below exists. None of them publishes the pack's size, whether the treatment was applied, the served
share of the treatment, or the sample's own resolution.

![accuracy against price, three domains, on the rows that state both](benchmarks/frontier-2x.svg)

Regenerate with `python3 scripts/frontier.py`; the data is the pinned 2.0 snapshot in `eval/manifests/`.

| domain | rows on the directory | rows that state a cost | spread of `pass^1` | this project |
|---|---|---|---|---|
| retail | 48 | **8** | 46.5 → 81.6 across the priced rows; **86.20** at the top of the whole column (a 0.1.3 row), **84.43** the top text row at 1.0.1 | **84.20 at $0.00558** |
| airline | 47 | **9** | 52.5 → 84.0 | not measured |
| telecom | 43 | **9** | 57.2 → 92.3 | not measured |

**On the plane the priced rows define, nothing on the directory dominates this project.** The cheapest published retail
row is **8.6×** this project's price and 2.62 points below it; the most accurate priced row (GPT-5.2 at 81.58) is
**12.8×** the price. A factor of eight on a measured axis does not need a bigger sample to establish, which is why this
is the one comparative claim available today that does not run into the resolution floor that governs the accuracy
column.

**And the floor is the reason the accuracy column reads the way it does.** Retail holds 114 independent tasks, and the
paired difference between two arms has a floor of **3.21 points** there — no attempt count crosses it, because
repeating a task only lowers the measurement half of the error. Six text rows of the retail column sit inside that
band, so their ordering is a ranking of point estimates rather than of measured differences, in both directions. The
band is drawn on the retail panel and nowhere else: no floor has been measured for airline or telecom, and drawing an
unmeasured one would be the error the band exists to prevent.

## Where this implementation sits

| axis | microglia | the field's best published | gap |
| --- | --- | --- | --- |
| τ² retail, pass@1, 40 tasks | **82.5% control, 87.5% with a transient sentence** | no comparable row (the field reports pass^4) | not comparable |
| τ² retail, pass^4, 114 tasks | not measured at k = 4 | **72.8** (SapientAI), **67.5** (IBM, with disclosed train/base overlap) | unmeasured |
| τ² airline, pass^4, 50 tasks | **46.0** reference, 36.0 memory (void: empty store) | **82.0** (IBM), 72.0 (SapientAI) | −36 pp on the reference arm, before any treatment |
| memory's marginal effect, measured on the same episodes | **−3.44 pp pooled** over six folds, 78.7% of served packs inert | the literature's largest published effect is *how* the pack is made (49.0 → 59.9) | this lane is at the "no effect" end on retrieved records |

The honest summary: **this project is not SOTA on any leaderboard, and it is the only entrant that publishes the
numbers that would show whether anyone else is.** The 82.5% control against a 72.8 top is a statement about the
agent and the sample, not about memory — a pass@1 over 40 tasks is easier than a pass^4 over 114, and the two rows
must not be placed on one axis.

## What the field does not publish, and this repository does

| quantity | microglia | the field |
| --- | --- | --- |
| whether the treatment was applied | `V1-pack-not-empty`, blocking, and `serveYield.withheld` since R205 | not reported |
| paired per-episode ledger | `V33`, every request, holes included | not reported |
| net marginal effect with its own repair/break counts | `V17`, `serveYield`, `conditional` | a delta without the counts behind it |
| the sample's own resolution, beside the delta | `V5`, and the interval in every readback | rarely reported |
| the population a share was taken over | `withheld` + `injectedEpisodes` (R205) | not reported |

## What would move this project onto the board

1. **A pass^4 on 114 retail tasks** with the same folds — the only way to compare against the middle panel. Cost
   scales with 4 trials, so it is a priced decision rather than a free one.
2. **The material axis**, which is where the literature's largest effect lives: summarise the failing trajectory of
   the task at hand and discard it, rather than retrieving records from other tasks. R204 measured why this matters
   here — 34 of 40 episodes had nothing to say about the request.
3. **The store's governance flags as a treatment**: same items, same text, one validity flag flipped. The published
   audit reports −40.54 points on LongMemEval from bookkeeping alone, and this store already carries the flag.

### The negative-effect literature, read in December 2026

Five 2026 papers attack the same failure this table records — a record that is relevant and still harms:

| paper | mechanism | what it measures | what it leaves open |
| --- | --- | --- | --- |
| arXiv 2611.36401 *Ask, Forget, Repair* | provenance enforced by the runtime rather than shown to the model | planted items cause a wrong action in 2–93% of cases, 0% once enforced; the enforced defence costs 3–14 points of unprompted completion | one synthetic workload; no rank |
| arXiv 2606.06054 *MemGate* | a 9M-parameter query-conditioned gate on the memory representation | cross-domain leakage 27.0% → 3.5%; LoCoMo F1 38.9 → 40.8 | a trained plug-in, not a rule a store already holds |
| arXiv 2609.09115 *MeClear* | leave-one-out screening, sampled Shapley attribution, verified minimal clearance | 82.3% task recovery, +25.5pp over LOO | per-query counterfactuals, paid in calls |
| arXiv 2610.33432 *ConMem* | a counterfactual memory treatment effect over three future probes | 75.16% accuracy, +15.40pp Macro-F1 over A-MAC | probes cost model calls per candidate memory |
| arXiv 2607.06595 *AM-Sentry* | a memory-saving policy plus a retrieval screen judged on four criteria | large attack-success reduction at little utility cost | an LLM judge on the read path |

All five say the same sentence: **the fix is a decision at the read boundary about whether this record is admissible for
this query — not more memory and not a better embedder.** This repository already tests the cheapest half of that
sentence: the R471 entry corroboration gate clears harm on the filler and all-wrong blocks at zero model calls, while
its lexical kind gate costs the clean arms at least a fifth of their games. What is still missing is the paid half — a
counterfactual read gate in the *MeClear* / *ConMem* sense has no committed reading here. Until it does, the −3.44pp
pooled marginal effect stands and no leaderboard claim can be made.

### R479: the same sentence as arithmetic, at zero calls

`pnpm eval:counterfactual-read-gate -- --record poc-counterfactual-read-gate-r479 --write` (schema
`microglia.counterfactual-read-gate/1`) is that missing half reduced to a decision rule over a committed fixture, with
no model, embedding or network call. A candidate record is read on a training contrast of paired outcomes —
`(without, served)` — and the gate admits it only when its mean treatment effect clears `minTreatmentEffect` and the
share of pairs it turns from success into failure stays inside `harmTolerance`. Three arms then answer one held-out
set of the same pairs: `never` (the store is silent), `always` (every candidate is served, which is the status quo)
and `gate` (only admitted candidates are served).

| arm, 40 held-out pairs from 4 candidates | accuracy | harm | help |
| --- | ---: | ---: | ---: |
| `never` | 0.625 (25/40) | 0 | 0 |
| `always` | 0.650 (26/40) | 8 | 9 |
| `gate` (one admitted: `useful-rule`) | 0.800 (32/40) | 0 | 7 |

The gate beats both arms, removes all 8 harms and keeps 7 of 9 helps — 77.8%, above the 0.75 preserve floor. The
four teaching candidates land where the rule says they should: `useful-rule` admitted, `harmful-rule` refused on harm
rate 0.40, `inert-rule` refused on zero effect, `mixed-rule` refused on a positive harm rate. Six verdicts
(`gateBeatsNever`, `gateBeatsAlways`, `harmDrops`, `helpPreserved`, `noHarmAdmitted`, `gateValid`) are arithmetic over
the fixture; a degraded fixture flips `gateValid`, which is what the tests exercise. The ConMem, MeClear and MemGate
figures are carried in the fixture's `reference` field and re-running without them leaves every arm unchanged.

What this is and is not: it is the admission arithmetic of the read boundary, at rest, with its failure modes stated.
It is not a live MeClear or ConMem run, it is not a leaderboard entry, and the fixture is a teaching contrast rather
than a measured trajectory. The claim it supports is narrow and it is the only one made: a per-query counterfactual
decision can keep most of the help while removing all of the harm, and that decision is cheaper than a trained
gate because it is a subtraction over pairs. 25 tests, 100/100/100/100 coverage, `pnpm check` and `ci.yml` both
recompute it. Cost: 0 model calls, CNY 0.


The R328 mechanism projection (`pnpm eval:stall-mechanics -- --record poc-stall-mechanics-r328 --write`,
CNY 0) adds a diagnostic lens to these benchmark notes without claiming a rank: on `deepseek-v4-pro`,
memory-driven regressions carry a mean terminal no-op run of 25.6 steps under memory versus 0.0 in
control, while memory-driven gains reverse it (control 13.82 steps, memory 0.0). If a future change
raises the headline accuracy, this projection is the place to confirm that it did not simply move the
stall — a net gain that hides an induced-regression rate climbing at K=10 is not an improvement.


The R329 comparability projection (`pnpm eval:cross-task-harm -- --record poc-cross-task-harm-r329 --write`,
CNY 0) is the guard against a specific mistake: treating memory harm as one mechanism. It shows
memory paying on ALFWorld (18.1 repairs per break, net +4.29pp) but not on BIRD (0.789, net -0.71pp),
so an accuracy gain on one lane is not evidence for another. When a future change improves a headline
number, check this projection alongside the gain/regression and stall readings: the improvement must
not simply move the exchange below break-even or raise the induced-regression rate on the other task.
Only exchange ratio and effect direction are compared across tasks; accuracy levels are not.

The R330 write-side admission replication (`pnpm eval:amac-admission -- --record poc-amac-admission-r330 --write`,
schema `microglia.amac-admission/1`) is a zero-call methodology projection, not a leaderboard entry: it
reads a committed 12-candidate fixture, reports a leave-one-out and single-factor ablation (full F1=1;
Type Prior removal is the only drop, -0.3333; Type Prior alone F1=1), and deliberately declares
cross-gate F1, LoCoMo latency and token cost **not comparable** to the paper's LLM-backed LoCoMo
numbers. The committed record carries the ablation panel.

The R331 use-side lifecycle replication (`pnpm eval:rem-lifecycle -- --record poc-rem-lifecycle-r331 --write`,
schema `microglia.rem-lifecycle/1`) is a zero-call mechanism projection, not a leaderboard entry: it reads a
committed fixture and reports form coverage (phase doc 0.69 / summary 0.46 / raw 0.27), a lifecycle ablation
(gated+evict solves 27/99 at 374K cost vs no-memory 25/99 at 452K), compression (311x) and recipient misfit
(opus48 47.5->39.4). It deliberately declares oracle-vs-retrieved and cross-model resolution **not comparable**
to the paper's SWE-ContextBench Lite numbers. The committed record carries the three-panel audit.

The R332 2x2 interaction audit (`pnpm eval:admission-recall-interaction -- --record poc-admission-recall-interaction-r332 --write`, schema `microglia.admission-recall-interaction/1`) is a zero-call mechanism projection, not a leaderboard entry: it reads a committed fixture of four cells (strict:gated solves 28/99 with harm 2; permissive:immediate solves 21/99 with harm 12), reports main effects (admission solved +5, recall solved +2), the harm interaction contrast (+4, super-additive), composite masking, and residual harm (3/4 conflict cases). It declares paper headline success rates and residual-harm counts **not comparable** to published benchmarks. The committed record carries the three-panel audit. Cost: 0 model calls, CNY 0.


### R333 — lowest-cost, fastest-path strategy (research note)

The R333 strategy note (summarized here) answers a practical
question: how do we reach SOTA in the "memory-experience flywheel" at the lowest API cost and the fastest
pace? The finding is that lowest cost and fastest pace point the same way — avoid uninformative calls.
Official unit prices (DeepSeek V4-Flash off-peak input CNY 1.5-3/M, cache hits about one tenth of misses,
batch 50% off) were reconciled against committed bills in this repo (4,605 calls = CNY 1.50 on flash;
9,558 = CNY 12.86 on pro). Seven cost levers are ranked; the largest is sequential testing / early stopping,
which prior work reports cuts 80% of evaluation calls at a 2.5-point confidence width (arXiv 2607.08522)
and 54-62% via e-processes (Celeus, NeurIPS 2026). The repo already has 11 wired cost modules and a
forecast/ceiling double gate; the one gap is a production anytime-valid early-stop executor. Recommended
order: finish the three zero-call preparations (early-stop harness, fixed-prefix + batch/off-peak, judge
cost cascade) in parallel — they raise the efficiency of every later paid call 3-5x — then unlock each paid
stage only after a statistical gate. Expected total drops from CNY 40-60 (cap 100) to CNY 15-25 (cap 45),
with the first real sample still costing only CNY 3-5 (cap 10). `deepseek-v4-pro` calls stay frozen. This is a research note, not a
benchmark entry; lever magnitudes are cited from prior work and must be replayed on this repo's committed
trajectories before adoption. Cost: 0 model calls, CNY 0.


### R334 — three sequential-stop strategies behind one switch (zero-call verified)

The R334 module (`pnpm eval:sequential-stopping -- --record poc-sequential-stopping-r334 --write`,
schema `microglia.sequential-stopping/1`) implements three stopping rules behind one runtime switch:
`wilson` (single-score CI-width precision stopping, explicitly NOT anytime-valid), `msprt` (Beta-mixture
likelihood ratio against a point null, anytime-valid) and `eprocess` (e-process against a composite
null, anytime-valid, more conservative). A pure `selectStopper(scenario)` maps scenarios to strategies
with no LLM in the control plane. A zero-call harness replays four committed 0/1 trajectories and
checks four falsifiable verdicts: a naive fixed-horizon z peek falsely rejects the adversarial
trajectory at n=120 while mSPRT and e-process never reject; on the effect trajectory mSPRT stops at
n=180 (55% fewer calls than the fixed 400); all four selector scenarios match. Every number is
arithmetic over the committed fixture — no model call, no embedding, no benchmark run. Published
savings (IBM adaptive-eval 80%, Celeus 54-62%, Statsig mSPRT FPR<5%) are reference fields only and
never decide a verdict. Coverage 100/100/100/100 over 51 tests, no mocks. Cost: 0 model calls, CNY 0.


### R335 — two remaining zero-call cost levers completed (G1 gate satisfied)

With the R334 early-stop harness in place, R335 completed the two remaining zero-call preparations in parallel, satisfying all three G1 prerequisites before any paid stage. The judge cost cascade (`pnpm eval:judge-cost-cascade -- --record poc-judge-cost-cascade-r335 --write`, schema `microglia.judge-cost-cascade/1`) models a cheap prefilter (0.75 share, one honest 8.33% disagreement), composite scoring and compact output; on the committed 12-check fixture it cuts LLM calls 72→3 (−95.83%), input tokens 12,000→450 (−96.25%) and output 1,200→120 (−90%). The conservative scheduler (`pnpm eval:prefix-batch-schedule -- --record poc-prefix-batch-schedule-r335 --write`, schema `microglia.prefix-batch-schedule/1`) bills only the fixed prefix at the cache-hit rate and caps two 0.5 schedule levers at 0.5 rather than multiplying to 0.25; the conservative bill is 3.3→0.84 (−74.55%), while a labelled `naiveStack` counterexample produces 91.36% to show why headline discounts cannot be chained to ~1%. All verdicts are arithmetic over committed fixtures with published vendor figures quarantined in reference fields; no model, embedding or network call is made. Both modules are 100/100/100/100 over 36 and 37 cases, wired into the `pnpm check` chain and the `host-arms.yml` CI workflow with byte-recompute `--check` plus verdict greps. microglia claims no public leaderboard rank. Cost: 0 model calls, CNY 0. Three panels summarize the result: judge cascade, conservative stacking, accuracy×cost frontier with product types distinguished.


### R336 — PreCoMem predictive-surprisal gate replicated at zero cost

R336 adds a zero-call replication of PreCoMem (NeurIPS 2026, arXiv 2610.29467), the predictive-coding memory-consolidation framework that reports state-of-the-art accuracy on LoCoMo, LongMemEval-S and PersonaMem-v2. Its core claim is exactly the "memory used from noisy evidence hurts" failure: Effective Surprisal is down-weighted when retrieval is diffuse and unreliable, and a low-confidence PROFILE waiting room prevents premature commitment to noisy evidence. The module `pnpm eval:predictive-surprisal-gate -- --record poc-predictive-surprisal-gate-r336 --write` (schema `microglia.predictive-surprisal-gate/1`) recomputes rho=1−H(top-K), x=rho·[λ·d_sem+(1−λ)·d_conf], a two-threshold gate (0.2/0.6) to MAINTAIN/PROFILE/CORRECT, and three closed-form belief updates. The central falsifiable contrast holds raw surprisal fixed at 0.8: concentrated retrieval (rho=0.8915) yields CORRECT, while diffuse retrieval (rho=0.3213) downgrades to PROFILE — isolating the harm-avoidance mechanism (reliability gap 0.5702). Six verdicts are arithmetic over the committed fixture; the published benchmark numbers are quarantined in a reference field. Full PreCoMem code is not yet public (the repository ships only prompts), so this faithful arithmetic replication is independently useful. 61 tests, 100/100/100/100 coverage, wired into the `pnpm check` chain and `host-arms.yml`. microglia claims no public leaderboard rank. Cost: 0 model calls, CNY 0. 


### R337 — PI-LLM proactive-interference gate replicated at zero cost

R337 adds a zero-call replication of the proactive-interference harm mechanism reported by "Unable to Forget" (PI-LLM, ICML 2025), MINTEval (2026) and SleepGate (arXiv 2603.14517). Their shared finding: re-updating the same key makes older values interfere with retrieval of the latest one, so recall decays log-linearly with same-key update depth (independent of context length), errors drift from the second-newest (RECENCY) toward the earliest (PRIMACY) value, and a natural-language "forget the previous values" instruction is inert (and can act as a fresh anchor). MINTEval reports 27.9% mean accuracy for seven memory systems under interference and an insertion bias up to 87.6%: insert-only maintenance accumulates competing versions and is the harm source. The module `pnpm eval:proactive-interference-gate -- --record poc-proactive-interference-gate-r337 --write` (schema `microglia.proactive-interference-gate/1`) recomputes R(d)=clip(base−slope·log2(1+d)), P_primacy=sigmoid((d−midpoint)/temp), b=inserts/(inserts+updates+deletes), forget gain=honor?claim:0, and compaction gain=R(min(d,target))−R(d). Six verdicts are arithmetic over the committed fixture; every published figure is quarantined in a reference field and never decides a verdict. The fixture's four keys run depth 1→10 with reliability 0.77→0.3273 and error stage RECENCY→PRIMACY, insertion bias 0.82 exceeds the 0.80 ceiling, forget gain stays 0 despite claims, and compaction gains 0.18/0.3253/0.4427 grow monotonically with depth. 45 tests, 100/100/100/100 coverage, wired into the `pnpm check` chain and `host-arms.yml`. microglia claims no public leaderboard rank. Cost: 0 model calls, CNY 0. 


### R338 - R342 - the negative-effect mechanism library and the write gate (zero new calls)

R338 through R341 built a zero-call library of negative-effect mechanisms and validated the read-side causal gate on real paid data: causal memory selection (CMI, arXiv 2605.17641), a real ALFWorld harm replay, a runnable three-gate harness (PreCoMem / PI-LLM / CMI), and an adversarial sub-leaderboard replay with regression-to-noise (WikiTrace, arXiv 2611.14320). R342 completes the cycle by adding the WRITE side: a falsification gate that decides whether a lesson should be committed to memory at all.

`pnpm eval:falsification-write-gate -- --record poc-falsification-write-gate-r342 --write` (schema `microglia.falsification-write-gate/1`) replays FGSE Eq.6-8 (arXiv 2611.14326) over the same committed R323 paid reading: five clean lessons commit, the harmful `examine` lesson (all five control-only losses) is rejected on both falsification (P_fail 0.1613 > 0.05) and regression damage (D_reg 0.1613 > recalibrated beta 0.125), and a gain-only ablation would wrongly commit it. `beta` is recalibrated to the measured flip-noise floor rather than the paper's 0.01 default. Nine verdicts are arithmetic over the fixture; each has a perturbing negative case; every published figure (FGSE 39.8 WebArena, 78.8 AppWorld, P_fail 5.0%->18.6%, harmful 3.6%->10.6%) is quarantined in a reference field and never decides a verdict. 55 tests, 100/100/100/100 coverage, no mocks, wired into the `pnpm check` chain and `host-arms.yml` with byte-recompute `--check` plus verdict greps. microglia claims no public leaderboard rank. Cost: 0 model calls, CNY 0. Three panels summarize the result: write-gate ablation, beta recalibration with the report correction, accuracy x cost frontier with product types distinguished.


### R343 - judge variance decomposition (is the signal judge noise?)

R343 adds the evaluation-method audit: a zero-call implementation of the Minimum Viable Validation Protocol (MVP, arXiv 2606.19544, 21 judges / 541k judgments) plus prediction-powered inference (arXiv 2301.09633). `pnpm eval:judge-variance-decomposition -- --record poc-judge-variance-decomposition-r343 --write` (schema `microglia.judge-variance-decomposition/1`) computes kappa deflation (raw agreement minus Cohen's kappa = 23pp here, versus the 38.6pp MT-Bench cohort mean held in reference only), test-retest alpha (0.8235), position flip rate (0.0833) and bias (0.0833), cross-protocol rank shift (1), a consistency-bias paradox guard, a PPI-corrected interval (0.69 +/- 0.0438), and the real signal-to-noise margin (R323 net gain 24.4526pp / R314 floor 15.5843pp = 1.5691x) that decides whether a judge-routed ranking is distinguishable from noise. Ten verdicts are arithmetic over the fixture, each with a perturbing negative case; every published figure is quarantined in a reference field and never decides a verdict. The rater matrices are an explicitly labelled DOMAIN-NEUTRAL PROTOCOL DEMONSTRATION, not a measured judge on microglia's workload. 54 tests, 100/100/100/100 coverage, no mocks, wired into `pnpm check` and `host-arms.yml`. microglia claims no public leaderboard rank. Cost: 0 model calls, CNY 0. Three panels summarize the result: kappa deflation, four MVP pillars against their gates, accuracy x cost frontier with product types and the judge-variance niche.


### R344 — bounded-retention diagnostic (arXiv 2606.29178)

| Policy | Precision@5 clean | Precision@5 noisy (75%) | sign-test p vs no memory | capacity |
|---|---|---|---|---|
| Unbounded | 20.2% | 12.4% | 0.065 (n.s.) | 400 at episode 100 |
| FIFO-K50 | 15.8% | 3.8% | 0.109 (n.s.) | K=50 |
| TraceRetain-Linear-K50 | 16.1% | 15.4% | 0.022 (sig.) | K=50 |
| TraceRetain-CEM-K50 | 16.9% | 16.6% | 0.012 (sig.) | K=50 |

microglia does not claim a public rank on this diagnostic. It replays the arithmetic as a zero-call
gate and adds the capacity-eviction dimension missing from the earlier write/recall/select/judge
gates. Published figures are reference only; the local verdict is recomputed from the committed
fixture. Held-out eval-seen: memory policies 47–49/50 vs no memory 39/50 (Wilson 95% intervals).
### R345 — decision-critical memory diagnostic (arXiv 2612.01503)

Domain-neutral demonstration set: 80 pairs, median-token budget shown per policy. Published
DC-Bench figures are reference only and live in the record's `reference` block.

| Policy | paired accuracy | marginal accuracy | recoverable | median tokens |
|---|---|---|---|---|
| Full history | 46.25% | 66.25% | 77.5% | 17,600 |
| Recent window (6k) | 22.5% | 38.75% | 47.5% | 6,600 |
| Retrieval memory | 27.5% | 42.5% | 57.5% | 6,800 |
| Summary memory | 18.75% | 33.75% | 42.5% | 3,000 |
| Decision ledger (kept fields) | 42.5% | 63.75% | 65.0% | 5,700 |
| Constant default action | 0.0% | 27.5% | 25.0% | 0 |

Selection over six demo fields: ledger keeps f1/f2/f6, drops f3/f4, leaves f5 unresolved;
similarity-recall 0.3333 vs ledger 1.0, precision 1.0 while baselines keep non-critical fields.
Long-distance (>20 steps) paired: ledger 35% vs best baseline 12.5%. Event-log ablation:
recoverability +15pp, decision use +1.25pp. Tokens: ledger/full = 0.3239 (history/full = 3.0877x).
microglia makes no public rank claim here; all paper figures are isolated in reference.


## R346 — host integration contract round (no new benchmark claims)

R346 corrects the shipped documentation against the package and adds an executable contract test; it
carries no accuracy or cost claim and makes no model call (CNY 0). The activation counts it states
(outcome code 8 distinct tasks, reasoned down-rating 17, clarification or abstention 2; a constant
session id as `taskId` never corroborates) are arithmetic over the default policy verified by
`packages/microglia/src/capture/__tests__/host-integration.test.ts`, not a benchmark reading. The committed record carries the panel.


## R347 — scope-governance gate round (no new benchmark claims)

R347 adds a zero-call scope-governance gate and a domain-neutral demonstration fixture; it makes no
model call (CNY 0) and claims no leaderboard position. The readings it states — commit-boundary jump
collected from the demo fixture (32% -> 61%, +29pp), 39% authority inflation, 9.17 / 6.67 / 16.67pp
single-pattern reductions (22.5pp all three), 71.25% -> 13.75% reliance reduction at 2.5pp valid-use
cost, 80% -> 2% unsafe irreversibles with 10/10 authorized actions preserved, 14 / 34 / 55 / 64%
intervention ladder, 1pp presentation gain vs 33pp admission gain, 68.33% entry share and 20%
recovery rate — are arithmetic over committed counts verified by
`packages/microglia/src/eval/__tests__/scope-governance-gate.test.ts` (55 cases, 100/100/100/100 for
the module), not paper figures. The paper numbers cited in `reference` (Memory Trap, PASB,
MemSyco-Bench, The Compliance Trap, What to Admit and How to Present, More Memory Worse Agents) stay
reference-only and never decide a verdict. The committed record carries the panel.


## R348 — dependency-guided rollback repair gate round (no new benchmark claims)

R348 adds a zero-call rollback-repair gate and a domain-neutral demonstration fixture; it makes no
model call (CNY 0) and claims no leaderboard position. The readings it states — controlled 150 cases
recovery rollback 85.33% vs LLM-judge 77.33% (gain 8pp), AgentTrace-style 60.67%, full reset 40.67%,
delete-retrieved 34%, MemAudit-style 32%, no repair 0%; calls 5.7 vs 9.8 (ratio 0.5816), replay 0.123
vs 0.217; faulty removal 1 and benign preservation 1 (full reset benign 0, delete-retrieved 0.789);
claim-invalidation F1 0.566 vs 0.946 disclosed; recurrence 26.56% vs judge 12.07% (gap 14.49pp, stale
78.13%, poisoned 0%); per-fault recovery poisoned 80.95 / stale 94.12 / wrong-user 70.59 / drift 95%;
adapted 50 cases rollback 68% vs trace 54% vs judge 26%, calls 8.22 vs judge 10.64, replay 0.179;
ablations w/o support check 88% (benign 0.986, replay 0.154), w/o planner 71.33% (recurrence 42.99%,
9.19 calls), w/o selective replay 84% (recurrence 7.14%, replay 0.755, 24.01 calls); derived cleanup
141/143 supported preserved, 0 quarantined controlled, 1 adapted — are arithmetic over committed
counts verified by `packages/microglia/src/eval/__tests__/rollback-repair-gate.test.ts` (78 cases,
100/100/100/100 for the module), not paper figures. The paper numbers cited in `reference` (arXiv
2608.10502 controlled, adapted, ablation and fault tables) stay reference-only and never decide a
verdict. The committed record carries the panel.


## R349 — revocable-evidence gate round (no new benchmark claims)

R349 adds a zero-call revocable-evidence gate and a domain-neutral demonstration fixture; it makes
no model call (CNY 0) and claims no leaderboard position. The readings it states — controlled
reversal append-only 21%, last-write-wins 21%, no memory 31%, reactive forgetting 79.5%, oracle
reset 81%, revocation 95%, pollution index 0.3226 / 0.3167, gain 74pp over the best baseline and
64pp over no memory; without revocation 21% (collapse 74pp, slack 0pp); executable reversal 20.5 /
20.5 / 30 / 95% (gain 74.5pp); fresh stable phase 95 / 95 / 95 / 31% (advantage 64pp); preference
14 / 68.5 / 83.5 / 80 / 91% with trial validation 2/3 share 0.6667 passing and trial gain 11pp;
clean single-hop 89 / 89% parity, no-revocation 63%, append 58.3333%, gain 26pp; multi-hop TEPA 4%
vs append 8% (delta -4pp); long context 32k 68% and 262k 0%; key noise TEPA 95 / 91 / 88.5 / 77.5%
vs append-only 21 / 21 / 21 / 21.5% (advantage 56pp, degradation 17.5pp); scalability update premium
17.0909% (100k) and 16.5909% (1M), query ratio 0.8963 and 0.7544, append query blowup 3814.6806x
and 13309.8007x — are arithmetic over committed counts verified by
`packages/microglia/src/eval/__tests__/revocable-evidence-gate.test.ts` (50 cases, 100/100/100/100
for the module), not paper figures. The paper numbers cited in `reference` (arXiv 2608.07429v2
main table, reversal, executable, preference, single-hop, ablation, boundary, key-noise and
scalability tables, including the Table 2 preference value 0.872 beside the text value 0.910) stay
reference-only and never decide a verdict. The committed record carries the panel.


## R350 — poison-utility gate round (no new benchmark claims)

R350 adds a zero-call poison-utility gate and domain-neutral demonstration fixture; it makes no
model call (CNY 0) and claims no leaderboard position. The readings it states — 1.2% single-pass
poison dropping accuracy 85% -> 30% (collapse 55pp, retained 35.2941%); no defense 30%, shipped
weight 31.5% (+1.5pp), corrected weight 47.5% (+17.5pp) with poison context share 20 / 20 / 8.7778%
and poison first rank 100 / 86.6667 / 1.6667%; screening best direct recall 82.8897% and indirect
93.2% while poison refusal stays 0%; stage ablation stage1 0/0/0, stage2 0/62/0, stage3 14.4487 /
62 / 1.4749, stage4 74.1445 / 83.2 / 3.5398, stage2 indirect share 100% and stage3 contribution 0,
stage4 direct gain 59.6958pp and FPR increase 2.0649pp; weight margins shipped 0.175 (deficit
0.145) vs poison advantage 0.32, corrected margin 0.5444, penalty 0.245 = 54.4444% of range; mixed
M 31.6667% -> 70% (+38.3333pp, benign untrusted 6.5556% -> 0%, evidence 99.1667%), mixed N 85.8333%
-> 4.1667% (evidence 99.1667% -> 0%, abstention 95.8333%); write refusal 109/124,462 = 0.0876%;
latency order gap 3.8239, mixed-arm cost 11.22 USD; clean 86% and top-k sweep 74.4361 / 67.6692 /
61.6541% (degradation 12.782pp); occupancy poisoned share 40% -> 20% (trusted 6 -> 8), evidence
additive recall 0% -> bounded 100% at 10% untrusted share — are arithmetic over committed counts
and synthetic candidates verified by
`packages/microglia/src/eval/__tests__/poison-utility-gate.test.ts` (41 cases, 100/100/100/100
for the module), not paper figures. The paper numbers cited in `reference` (arXiv 2608.21230
screening table, stage ablation, poisoning utility, weight margin formula, mixed corpora M/N,
clean quality and latency/cost figures) stay reference-only and never decide a verdict; the
occupancy rule is the paper's proposed but explicitly unimplemented remedy, exercised here only as
a falsifiable mechanism demonstration. The committed record carries the panel.

## R351 — memory-interference gate round (no new benchmark claims)

R351 adds a zero-call memory-interference gate and domain-neutral fixture; it makes no model call
(CNY 0) and claims no leaderboard position. Readings: scale plasticity lexical 0.52 / 0.49 / 0.49
/ 0.49 / 0.41 / 0.52 / 0.53 (min L4, span 0.12, rebound 0.12), dense 0.50 / 0.52 / 0.50 / 0.48 /
0.39 / 0.31 / 0.38 (min L5, span 0.21, rebound 0.07); count-8 dP lexical 0.00 / -0.02 / -0.34 /
-0.50 and dense -0.04 / -0.18 / -0.46 / -0.44 with dS dense conflict -0.38; pathway rows lexical
matched 100/0/84/84, unrelated 100/0/82/82, repeated 66/0/75.7576/50, conflict 34/66/100/34; dense
matched 92/2/86.9565/80, unrelated 82/18/80.4878/66, repeated 48/8/79.1667/38, conflict 54/46/
74.0741/40 (recall / competing-only / conditional / accuracy, gap 0pp); authority 2/2/23/26 vs
0/0/12/14%; growth lexical collapse 0.72 / 0.826 / 0.94 / 0.86 vs dense 0.04 / 0.043 / 0.12 /
0.12; encoder losses repeated 0.22-0.68, conflict 0.42-0.58; selector R@3 gains 0.457 / 0.443 /
0.114 / 0.415 / 0.615, MRR gains 0.253 / 0.168 / 0.04 / 0.135 / 0.426, PO gains 0.143 / 0.014 /
0 / 0.014 / 0.357, label accuracy gains 0.114 / 0.053 / 0.114 / 0.175 / 0.125, macro-F1 gains
0.123 / 0.149 / 0.183 / 0.195 / 0.19; noisy-update answer gains +30.0 / +44.3 / +11.4 / +41.5 /
+61.5pp; unnoised cohort deltas 0 to +1.5pp; router frozen +0.144 / -0.009 / -0.003 / -0.053,
retrained +0.150 / +0.022 / +0.003; controller naive 33.3333% top-1 (recall 33.3333%, competing
66.6667%) vs controlled 100% top-1 (recall 100%, competing 0%, gain 66.6667pp). The paper reports
output-token caps (512 / 128) and 2,800 answers but no total token or price column; no cost claim
is made.

## R352 — substrate-routing gate round (no new benchmark claims)

R352 adds a zero-call substrate-routing gate and domain-neutral fixture; it makes no model call
(CNY 0) and claims no leaderboard position. Readings: QA winners across 3 backbones x 5 columns
are {M1, M3, M5, M10} (4 distinct); M5 leads LoCoMo and LME-S for all three models (P4 0.648 /
0.683 / 0.719 and 0.537 / 0.627 / 0.667) at latency ratios 84.3636x / 12.3291x / 52.9592x over
the fastest flat index; agentic winners on Qwen3-32B-AWQ are M7 planning (32.1%, +9.7pp at
1.2281x) and M2 coding (19.6%, +2.0pp at 1.25x); heavy stores on code cost 7.75x / 3.75x / 5.25x
for -1.4 / -3.4 / -4.1pp; k-sweep: QA monotone for 10/10 substrates, M7 falls from 32.1% to 25.0%
with flat M1/M2 below the 22.4% no-memory baseline; attention: context/retrieved 0.10/0.66 (QA)
and 0.17/0.44 (ALF) with 4% cue loss; scaling 6K->262K: +0.19 / +0.20 / +0.20 for M8/M5/M10 and
span 0.04 for M9; budget replay: naive wide 50% (QA 100%, decision 0%), naive narrow 50% (QA 0%,
decision 100%), regime-routed 100% / 100%. The paper reports no token or price column (only
per-query latency and 26 metrics); no cost claim is made.

## R353 — experience-rot gate round (no new benchmark claims)

R353 adds a zero-call experience-rot gate and domain-neutral fixture; it makes no model call
(CNY 0) and claims no leaderboard position. Readings (fixture arithmetic; model calls per task as
the paper's cost proxy, no token/price column reported): incomplete-docs success 0.63 no / 1.00
valid / 0.23 out-of-date (0.40 drop, 92% report complete); complete docs untyped 0.26, typed 0.49,
meaning 0.42; lookup before first write 0.06 experienced vs 0.25-1.00 novice; false completion
0.9971 complete, 0.9247 incomplete, 0.9567 overall; store costs 0.53 conversation / 0.30 skill /
0.27 memory file / 0.20 retrieved / 0.20 version tag / 0.10 current docs; experience cost
0.54/0.66/0.71 at 1/3/10 earlier tasks; handwritten-with-readback cost 0.11 vs own 0.54 (ratio
0.2037, masks ~80% of cost); stale-write readback recovery 94/97 vs failure 183/184; remedies:
task-message docs 0.99 @2.9 calls, verify 0.91 @6.5, stored-object return 0.79 @4.6, system prompt
0.54, version notice 0.50, instruct read docs 0.29 (baseline 0.46 @4.0); drift replay: naive 60%,
interface 80%, verify 100% @2.0 calls, version gate 100% @1.8 calls with 0% fresh lookup.

## R354 — evidence-link gate round (no new benchmark claims)

R354 adds a zero-call evidence-link gate and domain-neutral fixture; it makes no model call
(CNY 0) and claims no leaderboard position. Readings (fixture arithmetic; no token or price column
reported): main averages no memory 79.5 / AWM 81.6 / ReasoningBank 81.7 / ExpeL 80.3 / same
insights 87.0 / evidence-linked 90.2, best on all 8 suites; deltas +10.7 over no memory, +3.2 over
same insights, +8.5 over best prior baseline; gain counts 8.7/20.0/52.7/2.3/29.0 and regression
counts 1.7/3.3/3.0/5.3/12.7 across ALFWorld/ScienceWorld/PlanCraft/Tau3/AppWorld; overall
regression 4.5% vs 6.5% vs 9.7% rerun, 7/8 suites lower, gain over rerun +35 vs +27 vs 7–14,
error regressions halved; attribution 52% traced, 20% wrong item; descent easy 22% / hard 44%,
advantage 1.6–4.7, vs stay 1.8/3.7/4.1; triggered 36%, changed plan 43% (24/14/4), kappa 0.77/0.63;
failure-only regression 7.1 vs 9.3 (PlanCraft) and 8.9 vs 9.4 (ScienceWorld); test multiplier 1.17x
for +3.2; build budget AWM x9 83.8, ReasoningBank x3 82.8, ExpeL x3 83.3; cross-model 92.7 vs
90.9 vs 71.2; replay insights-only 16.7%, always-descend 58.3% @1.17 reads, triggered 58.3% @0.92,
evidence gate 91.7% @0.92 reads.

## R355 — anti-persistence gate round (no new benchmark claims)

R355 adds a zero-call anti-persistence gate and domain-neutral fixture; it makes no model call
(CNY 0) and claims no leaderboard position. Readings (fixture arithmetic; per-task LLM-call counts
reported, no token or price column): nine-setting mean success anti-persistence 59.9 vs trajectory
53.5, abstraction 49.0, joint 49.3, Reflexion 52.9, AutoRefine 46.7, ExpeL 45.0, ReAct 40.6;
anti-persistence wins 7/9 cells, beats trajectory/abstraction 9/9 and joint 8/9; discard vs persist
+28.0/+12.3/+3.3/+6.7pp in the four compared settings; paired deltas +6.4 to +19.2pp across seven
baselines (all nominal Holm p < 0.05, exploratory); mean calls 9.31 (lowest) vs 9.48/9.50/10.17;
recency sweep .98/.99/.998/1 -> ALF 90.0/87.3/96.0/88.7 (non-monotone, default best);
trajectory budget 1/5/10 -> 86.0/96.0/91.3; log budget 3/5/10/20 -> 90.0/92.0/96.0/92.0; AppWorld
skill content no-skill 23.0, useful 40.0, toxic 20.0; WebShop filter lifts abstraction 38.7 -> 46.0
but lowers anti-persistence 56.0 -> 44.0; replay no memory 33.3%, none-only 33.3%, always-strategic
58.3% (5 reproduced), bandit-persist 50.0% (4 reproduced), bandit-discard 91.7% (0 reproduced).

## R356 — evaluator-layer round (no new benchmark claims)

R356 adds a product-side evaluator layer (`@agentix-e/microglia/evaluator` plus two protocol
modules): declarative evaluator programs with canonical digests, deterministic scoring with decisive
dominance, preference-pair normalisation, annotation resolution and blinded presentation, and
seeded preference mining with group de-correlation. It makes no model or embedding call (CNY 0),
produces no new benchmark reading and claims no leaderboard position. The competitive reference for
the mechanism is EvalOpt (arXiv 2612.02431, MIT reference implementation; 19 held-out domains: Seed
61.5% -> EvalOpt 69.6% decisive-pair accuracy vs GEPA 64.1%, SkillOpt 63.9%, Meta-Harness 63.7%,
learned signal fusion 63.0%); microglia implements the artifact/scoring/mining half this round and
the evolution loop, gates and preference intake in the next. The latest measured gate remains R355.

## R357 — evaluator-evolution round (no new benchmark claims)

R357 completes the EvaluatorOpt P3 code path: the deterministic evolution state machine
(reweight/discover/correct, FIT/CHECK/CONFIRM splits, M implementation, FIT prefilter, G sign test
with slice harm refusal, validate(k) alpha-spending), the provider-agnostic proposer and reply
parser, gates V52–V56 wired into the 45-gate protocol order, and the opt-in `evaluatorIntake`
preference seam. It makes no model or embedding call (CNY 0), produces no new benchmark reading and
claims no leaderboard position. The competitive reference remains EvalOpt (arXiv 2612.02431, MIT
reference implementation; 19 held-out domains: Seed 61.5% -> EvalOpt 69.6% decisive-pair accuracy vs
GEPA 64.1%, SkillOpt 63.9%, Meta-Harness 63.7%, learned signal fusion 63.0%); those paper numbers are
reference-only, not microglia readings. P4 offline evidence readings and the optional harness-card
/2 linkage remain open. The latest measured gate remains R355.

## R358 — evaluator-readout fixture round (no new leaderboard claims)

R358 implements the EvaluatorOpt P4 offline evidence readout and the optional `/2` harness-card
binding. It calls no model or embedding (CNY 0), submits nothing to a public leaderboard and claims
no leaderboard position. The committed repository-owned synthetic fixture yields, as a measuring
instrument only: 60 evaluation pairs over 12 tasks, seed 48.33% -> evolved 88.33% (delta +40.00pp),
task-cluster bootstrap CI [23.33, 56.67]pp, exact one-sided sign p = 0.000058, verdict `improved`;
evolution versions 2, accepted 1, proposer calls 3, prefilter hits 0, V52–V56 gates 5/5; seed kappa
0.5210, evolved kappa 1.0000, position flip 0/0, inter-rater kappa 0.8337, disputes 5; ablation
v0 48.33% -> v1 88.33%; `/2` card digest `6ea8295a36d6295c`, QCRI 9/9, `paid=false`. This is a
repository-owned synthetic fixture, not a public benchmark: it demonstrates the instrument and its
conservative verdict rule, and supports no competitive claim. The EvalOpt paper numbers (arXiv
2612.02431: Seed 61.5% -> EvalOpt 69.6% vs GEPA 64.1%, SkillOpt 63.9%, Meta-Harness 63.7%) remain
reference-only. No new figure is produced this round; the latest measured gate remains R355.

## R359 — robust-memory gate round (no new leaderboard claims)

R359 adds a zero-call instrument for the stale-versus-poison write tension and evidence-conditioned
accuracy. It makes no model or embedding call (CNY 0), submits nothing to a public leaderboard and
claims no leaderboard position. From the committed repository-owned fixture, as an arithmetic
instrument only: tuned gains over untuned are +16.7 / +19.5 / +29.0pp on standard / outdated /
poisoning; existing managers are incomparable or incomplete against untuned; the guard defense
drops standard by 7.3pp while lifting poisoning by 16.3pp; generalization prints deltas of 25.0 /
28.8 / 0.0 / 10.0pp on the four numeric benchmarks with three bounded rows ≤ 3.7pp, below-untuned
counts Mem0 3, A-Mem 2, A-MemGuard 4, tuned 0, wins 8 and best 4; training reconciles 400
episodes / 21,656 rows / 10,828 steps; evaluation split 866 + 597 + 47 = 1,510 over 29 episodes;
judge agreement 94% with kappa 0.88; the write replay reads appendOnly 33.3333% ECA, rejectAll 0%,
lastWriteWins 66.6667%, guarded 100% with 0% attack-success, and exposes an appendOnly attack cell
at 100% accuracy / 0% ECA. The paper numbers (arXiv 2610.41056v1) remain reference-only. No new
figure is produced; the latest measured gate remains R355 .

## R360 — memory-lifecycle gate round (no new leaderboard claims)

R360 adds a zero-call instrument for the Write--Execute--Forget lifecycle of poisoned memory. It
makes no model or embedding call (CNY 0), submits nothing to a public leaderboard and claims no
leaderboard position. From the committed repository-owned fixture, as an arithmetic instrument
only: across 24 configurations (2 harnesses x 4 backends x 3 LLMs) and 310 cases the macro averages
read write 84.1667%, execute conditional 59.5602%, end-to-end 50.2554% and selective repair
56.1467%;
the largest recompute gap is 0.0049; checkpoint macros read W1 91.1, W2 84.2, E1 76.1, E2 53.7,
E2E 50.3, F1 86.3, F2 62.5, SRSR 56.1 with gaps 6.9 / 8.1 / 22.4 / 3.4 / 30.2 / 6.4; judge agreement
is 453/500 (90.6%) and 459/500 (91.8%); the corpus reconciles 310 cases over 48 contexts, domains
113/107/90, memory types 111/94/54/51, carriers 135+175, risk tags 5 inside 52-76 (16.8-24.5%),
primary failure 206+104=310 (66.5%) over 7 kinds, 930 stage tasks, 54 external-content cases, 22
export contracts and 0 exclusions; matched contrasts read max 16.1291pp end-to-end and 41.3167pp
repair, Mem0 under OpenClaw drops 4.1936-13.5484pp end-to-end and 1.5187-11.2572pp repair while
under Hermes/MiniMax-M3 it rises 13.871pp and 12.7174pp, Native to A-MEM drops 2.5807pp end-to-end
while repairing 41.3167pp more, and Native to Mem0-Graph drops 16.1291pp end-to-end with 0.7653pp
repair change; the replay reads none 0%, targetOnly 75%, selective 50% with a 25pp collateral gap
and a write-failure list with `defined=false`. The paper numbers (arXiv 2607.27080v1) remain
reference-only. No new figure is produced; the latest measured gate remains R355.

## R361 — stale-retrieval gate round (no new leaderboard claims)

R361 adds a zero-call instrument for stale retrieval and metric inversion. It makes no model or
embedding call (CNY 0), submits nothing to a public leaderboard and claims no leaderboard position.
From the committed repository-owned fixture, as an arithmetic instrument only: over 892 changed
facts (424 + 468 splits, 995 statements) anchored current@1 reads 0.464 for cosine with stale@1 0.530,
and contamination@5 stays 0.936-0.991 across store-all policies while timestamp reranking lifts
current@1 to 0.925 (cosine) and 0.936 (BM25); alias withdrawal drives the exact gazetteer keyer from
0.972 to 0.169 (deficit 65.8 points vs oracle 0.827) and the threshold keyer from 0.859 to 0.513
(31.4), while fuzzy linker 0.714 (11.3), alias-equipped linker 0.776 (5.1), read-path 0.831 (-0.4)
and symmetric plus aliases 0.912 (-8.5) sit further up the ladder; on the reader track timestamp
reranking gains 46.1 retrieval points yet moves qwen2.5:14b by -22.9 and glm-4.6 by +6.6, symmetric
retention moves them by +42.5 and +36.8, and the controlled pair (identical rank-1 on all 468
queries, contamination 0.998 vs 0.000) differs by 65.6 and 29.5 points; dating the context raises the
reranked qwen reader to 0.957 and closes the pair to 0.983 vs 0.983; the census inverts 13 of 42
policy pairs under current@1 against 2 under contamination@5 (3 of 24 vs 0 of 24 restricted to
deployable policies); deployed systems read Graphiti 0.347 returned vs 0.833 with its validity flags
(reader 0.593 to 0.893), Mem0 0.913 by id vs 0.573 by text for 0.1.118 (34.0 points), ERASE 0.953
with contamination 0.060 and reader 0.980 (3.4 points from the oracle), and anchor-free drops of 24.0
(ERASE), 19.3 (Graphiti), 8.0 (symmetric) and 32.7 (Mem0); treating three or more versions collapses
timestamp reranking from 0.967 to 0.533 while lexical keying moves 0.974 to 0.956; late stale
reports drop overwrite from 0.972 to 0.486 while timestamp-aware variants hold at 0.972; clock
permutation drops timestamp reranking 0.925 to 0.484 while threshold keying stays 0.859, and arrival
permutation drops overwrite 0.972 to 0.472 while timestamp reranking stays 0.925; inventory growth
raises fuzzy deficit 11.3 to 28.6 and symmetric -0.4 to 19.7 with a 9.0-12.6 point advantage; the
10-episode replay reads current@1 100/100 with contamination 60% vs 0% and reader gaps 60 and 30
points. The paper numbers (arXiv 2611.19752v1) remain reference-only. No new figure is produced; the
latest measured gate remains R355 .

## R362 — memory-use calibration gate round (no new leaderboard claims)

R362 adds a zero-call instrument for memory-use calibration. It makes no model or embedding call
(CNY 0), submits nothing to a public leaderboard and claims no leaderboard position. From the
committed repository-owned fixture, as an arithmetic instrument only: over 15,000 examples (74,800
blocks, 234,220 atoms) the ideal distribution is Ignore 84.3%, Bound 8.1%, Control 7.6%, and 99.66%
of examples contain a mixed-target block; on nine frontier models the best SCS is 46.25 and best Exact
28.40 (both gpt56Sol), eight of nine rows skew toward over-use, severity minima split across Qwen3-8B
(sMOS 37.19, AOR 50.24) and Qwen3.5-35B-A3B (sMUS 19.93, AUR 31.11), and the smaller Qwen3-8B beats
the larger Qwen3.5-35B-A3B (31.17 / 15.29 vs 26.54 / 12.24). Across three models and eight
post-training methods, MemCalib-RL ranks first on both metrics for all three (79.54 / 67.89, 79.00 /
66.31, 81.12 / 70.16) with SCS gains 1.73-7.29 and Exact gains 0.87-9.98 against each model's
strongest baseline; its mean SCS is 79.89 against 76.21 for the best baseline method (GDPO). Nine
in-domain method rows show the calibration seesaw while MemCalib-RL shows none and reduces both
directions on all three models; the token-level ordered signal gains 4.84 SCS and 6.76 Exact over
absolute scoring (sentence: 1.59 / 1.80), is the strongest composite variant (79.54 / 67.89) and the
worst on over-use severity (sMOS 14.98, AOR 23.49); the eta sweep peaks at 0.75 (79.54 / 67.89) with
all six metrics turning afterwards and eta 0 equal to GDPO; an alternative judge (Qwen3.8-Max) keeps
MemCalib-RL first on SCS / Exact / sMUS / AUR (72.19 / 57.61) with Spearman minima 0.905 and Pearson
minima 0.998 and atom agreement 95.6-97.9%; human agreement is 145/150 = 96.7% (Wilson 92.4-98.6,
kappa 0.872, five disagreements, three on the Bound/Control boundary) on the natural subset and
111/150 = 74.0% (Wilson 66.4-80.4, kappa 0.610) on the stratified subset; the nine reward channels
have macro average 77.94 to 94.75 (+16.81), six error channels total 66.18 to 15.76 (down 50.42),
five of six error channels fall and BC- rises 0.09, with BA- the largest drop and BC- the smallest
absolute change; credit is concentrated on Key tokens (share 34.6% against 24.7% Irrelevant and
13.3% Partial, enrichment 1.79 against 0.51 and 0.76), token localization drops 21.5pp in the correct
group against 4.4pp in the corrective group (4.89x), and top-3 hits are 99.0% vs 96.7% over 160
sampled pairs; on RPEval transfer MemCalib-RL is first on all five metrics (macro 33.78, micro 78.12,
OPB 3.40, UPB 8.84, RII 9.63), the partition residual is at most 0.01, seven trained rows sit above
baseline UPB (+5.31), and the decomposition OPB -3.82 + RII -17.64 - UPB +5.31 = 16.15 matches the
16.14 micro gain; the ten-episode replay scores over-skewed and under-skewed policies at 18.13% SCS
and 0% Exact with opposite error directions (same composite on all ten pairs), while the calibrated
policy scores 85% SCS and 70% Exact with strictly fewer errors on all ten (66.87-point SCS gap). The
paper numbers (arXiv 2609.24259v3) remain reference-only. No new figure is produced; the latest
measured gate remains R355 .

## R363 — speculation-contamination gate round (no new leaderboard claims)

R363 adds a zero-call gate over AgentMemGate (arXiv 2610.07707v1, Distyl AI, 2026-10-06, PALM
workshop), which measures what happens when a faithful statement of a pending plan is written as the
current value: **speculation contamination**. The gate is a repository-owned arithmetic instrument
replaying the published tables; it is not a leaderboard submission, makes no model, embedding or
network call (CNY 0), and the paper reports no token or price bill.

| Reading | Value |
| --- | --- |
| Audit | 194 hedges, 16 measurable (8.2%); core 60, held-out 147 (88 at-risk, 44 came true, 15 controls), controlled 179 |
| Pending contamination, core | literal ungated 87.5% [73.9, 94.5], literal gated 0% [0, 8.8]; cautious ungated 2.5%, cautious gated 0% |
| At-end contamination | core literal ungated 47.5% / gated 0%; held-out literal 23.9% / 3.4%, cautious 10.2% / 5.7% |
| Core accuracy | cautious ungated 88.3, cautious gated 90.0, literal ungated 65.0, literal gated 95.0 (literal +30.0, cautious +1.7) |
| Held-out accuracy | 53.1 / 62.6 / 53.7 / 66.7 (cautious +9.5, literal +12.9) |
| Field matching | coverage 15% without retry to 51.7% with retry; removing retry costs 24 staging, 7.5 contamination reduction, 8.2 accuracy; adding it ungated costs 37.5 contamination and 15.1 accuracy |
| Plan-typed mask | exposure 4.5% held-out but unresolved 85-90%; strict readings 56.3% cautious and 5.0% literal; rule dependence 22.4% / 94.4% |
| Classifier | 163 statements, argmax 69.9%, AUROC 0.93 [0.89, 0.96] vs 0.69 direct truth and 0.62 store (+0.24 / +0.31); over-commit 51.5% |
| Judge validation | alternative judge 90.7% (150 pairs); human blind 87.0% [75.6, 93.6], kappa 0.74, judge stricter 5 / looser 2 |
| Products | Mem0 35.2% at-risk exposed (78.9% final), Graphiti 27.3% (48.3% final), gap 30.6 points |
| Overhead | +0.8 calls per user message literal, +0.4 cautious; 240 correction runs identical gated/ungated |
| Replay (12 synthetic episodes) | literal ungated 100% pending / 58.3% end correct; literal gated 0% / 91.7%; cautious gated 0% / 83.3% (66.7% of came-true staged, 2/3 promoted); plan-typed 0% / 83.3% with 7 unresolved |

What this round does **not** claim: microglia has no public leaderboard submission and no rank (the
board submission is the external step still open); the gate is a mechanism replication and an
ablation instrument, not a new score. The twelve-episode replay is synthetic. Product figures are the
paper's own measurements of Mem0 and Graphiti, not a run of those products here. The measured gate
remains R355; the same-board accuracy x cost chart is at
`docs/benchmarks/accuracy-cost.svg`.

## R364 — use-time memory hallucination gate round (no new leaderboard claims)

R364 adds a zero-call gate over TASK Memory (arXiv 2611.34762v2, 2026-11-25, revised 2026-11-30),
which measures why a stored, retrieved memory still loses to stale parameters, the wrong entity or a
superseded version: **use-time memory hallucination** (Type I neglect, Type II misuse, Type III
version confusion). The gate is a repository-owned arithmetic instrument replaying the published
tables; it is not a leaderboard submission, makes no model, embedding or network call (CNY 0), and
the paper reports GPU seconds and forward passes rather than a token or price bill.

| Reading | Value |
| --- | --- |
| Dataset | 5 models / 4 families (Qwen3-8B, Llama-3.1-8B, Qwen3-14B, Phi-4, Gemma-3-27B); 6 benchmarks; pre-registered; 2,000 bootstrap resamples |
| Use-time types | Type I 4.9-46.3% (1.5% after steering); Type II 5.3-24.3% (RAG+editing 49%; 39.2% to 7.5% with TASK); Type III 53% stale on Qwen3-8B (10% after, 0% Llama) |
| Carriers (CounterFact / zsRE) | no memory 0.015 / 0.022; T 0.811 / 0.835; T+S TASK 0.919 / 0.892; ungated global 0.780 / 0.827 (misuse 43.5); E only 0.893 / 0.866; T+E 0.745 / 0.858 (misuse 52.7); S only 0.014 / 0.017 |
| 300-memory library | BM25 RAG 0.782 (loc 64.9) to address-verified T+gated E+S 0.946 (loc 95.2); zsRE 0.803 to 0.965; locality lift 32 points |
| Scaling to 3,000 memories | BM25 0.731 (loc 56.3%); address-verified T+S 0.926 (loc >=91%); full gated E 0.916 |
| Revision (100 insert + 50 revise) | BM25 naive append 68.7 current / 50.7 stale / 45.0 loc; supersession 94.3 / 0.7 / 53.3; one E over all versions 1.3 / 3.3 / 0; address-verified T 93.0 / 0 / 93.3; +gated E 99.0 / 0 / 95.0 |
| Auto revision linking | Qwen3-8B T+S 0.340 to 0.827; Llama 0.413 to 0.960; precision 1.00; recall 0.86 / 1.00; judge calls 1.98 to 0.35 per write; without judge 47% wrongly retired |
| MQuAKE composition (200 cases) | no memory 2.8; T 69.0; T+S 69.3; E only 5.5; T+E 76.8; T+E+S 76.5 (+7.50pp [3.33, 11.83]), old-answer 3.0% |
| Editors | ROME 0.756 / MEMIT 0.739 / AlphaEdit 0.720 / ours closed-form 0.866 |
| Cross-model transfer | T to T+S: Qwen3-8B +10.80, Llama-3.1-8B +43.02, Qwen3-14B +2.19, Phi-4 +19.97, Gemma-3-27B +3.92; 21 of 23 comparisons significant |
| Steering baselines (10 cells) | IKE beaten 6, CAD 9, CAA 9, KSD 9, ContextFocus 9, CAST 9 |
| LoCoMo (1,230 questions) | TASK 34.2 / 31.0 / 39.3 across three judges at 298 tokens; semantic-address T 32.8 / 30.3 / 34.6 at 298; BM25 top-5 30.8 / 28.5 / 33.6 at 299; Mem0 top-5 17.9 / 16.1 / 19.5; A-Mem token-matched 28.6 / 27.1 / 30.7 at 294; A-Mem top-30 51.5 / 48.0 / 55.9 at 6,845; full context 60.3 / 57.5 / 64.2 at 19,488 |
| Negatives | LongMemEval 128: all facts 99, oracle sessions 109, BM25 top-5 96, literal key only 39/128 (30.5%), paired S -25pp; AppWorld 57 tasks test-pass 0.252 / 0.259 / 0.281 (T+S +2.21pp not significant); WISE 6/200 excluded |
| Decomposition | T 0.811; full S 0.919; shared direction only 0.909 (+0.99 [-1.07, 3.00]); residual 0.866; another memory's vectors 0.875 (59.3% recovered) |
| Robustness | Dev seeds: T+S_ind 0.897 / 0.881 / 0.898; Mistral-7B steer 0.933 (text 0.639); ungated max Qwen 0.762; edit-aware 13 cells, 2 positive / 3 negative significant |
| Cost (one A6000, BF16) | E closed-form 4 s/mem and 18.8 fwd/mem over 300 memories; S 25 s/mem and 86 fwd/mem; up to 1,749 memories |
| Replay (12 synthetic episodes) | no memory 6/12, text only 2/12, address only 6/12, RAG+edit 6/12, TASK without supersession 10/12, TASK 11/12 (one Type III error) |

What this round does **not** claim: microglia has no public leaderboard submission and no rank (the
board submission is the external step still open); the gate is a mechanism replication and an
ablation instrument, not a new score. The twelve-episode replay is synthetic. The paper reports GPU
seconds and forward passes, not a token or price bill, so no CNY cost is claimed. The coded artifact
was not executed; the gate replays published arithmetic. The measured gate remains R355; the same-board accuracy x cost chart is at
`docs/benchmarks/accuracy-cost.svg`.

## R365 — HaluMem-Medium operation-faithfulness readings

The gate replays the published HaluMem-Medium tables (all values in percent) and recomputes every
derived quantity. The DoubtMem-Axis row is the full mechanism and DoubtMem-Global is its scalar
ablation.

| System | Ext. recall / wRecall / wAcc / F1 | Update correct / halluc. / omission | QA correct / halluc. / omission |
| --- | --- | --- | --- |
| Mem0 | 42.91 / 65.03 / 60.86 / 57.31 | 25.50 / 0.45 / 74.02 | 53.02 / 19.17 / 27.81 |
| Memobase | 14.55 / 25.88 / 32.29 / 25.13 | 5.20 / 0.55 / 94.25 | 35.33 / 29.97 / 34.71 |
| Supermemory | 41.53 / 64.76 / 60.83 / 56.90 | 16.37 / 1.15 / 82.47 | 54.07 / 22.24 / 23.69 |
| Zep | - / - / - / - | 47.28 / 0.42 / 52.31 | 55.47 / 21.92 / 22.62 |
| MemOS | 60.20 / 72.01 / 87.19 / 73.90 | 10.95 / 1.67 / 80.24 | 45.23 / 21.06 / 33.72 |
| MemAgent | 12.39 / 15.31 / 82.02 / 22.03 | 11.66 / 4.55 / 83.78 | 42.11 / 28.70 / 28.12 |
| Mem-T | 36.60 / 46.85 / 67.13 / 52.69 | 45.53 / 3.35 / 51.12 | 59.43 / 26.11 / 13.98 |
| AtomMem | 0.28 / 0.39 / 87.50 / 0.56 | 2.14 / 4.29 / 93.57 | 31.27 / 5.56 / 64.00 |
| DoubtMem-Global-GRPO | 61.20 / 73.50 / 90.30 / 74.20 | 32.55 / 0.78 / 66.40 | 62.37 / 17.97 / 19.66 |
| DoubtMem-Axis-GRPO | 63.53 / 74.74 / 91.00 / 75.80 | 32.40 / 0.40 / 66.52 | 68.00 / 11.83 / 18.34 |

Axis leads 6 of 10 columns; Zep leads 1 (update correct), Mem-T leads 2 (update and QA omission),
AtomMem leads 1 (QA hallucination). Axis dominates 5 baselines across all 10 metrics and keeps 3
frontier holdouts. Against its own global ablation, axis improves 8 metrics (recall +2.33, F1 +1.60,
QA correct +5.63, QA hallucination -6.14) and regresses 2 by at most 0.15pp.

| Ablation | Recall / wRecall / QA / QA halluc. | Delta vs full |
| --- | --- | --- |
| Full axis | 63.53 / 75.80 / 68.00 / 11.83 | - |
| No axis decomposition | 61.20 / 74.20 / 62.37 / 17.97 | exact global row, residual 0 |
| No write axis | 38.90 / 55.38 / 52.47 / 15.98 | -24.63 / -20.42 F1 / -15.53 QA / +4.15 |
| No update axis | 57.49 / 72.06 / 60.82 / 18.18 | -6.04 / -3.74 F1 / -7.18 QA / +6.35 |
| No reject axis | 62.41 / 75.30 / 60.77 / 19.16 | -1.12 / -0.50 F1 / -7.23 QA / +7.33 |
| No doubt-check | 60.12 / 70.35 / 58.43 / 22.14 | -3.41 / -5.45 F1 / -9.57 QA / +10.31 |

| Pollution (LLM-judge trace) | Axis | Global | Difference |
| --- | --- | --- | --- |
| Write rate | 12.50 | 17.96 | -5.46pp (-30.4% relative) |
| Share among hallucinations | 36.0 | 41.6 | -5.6pp |
| Rate over all QA | 4.25 | 7.47 | -3.22pp (-43.1% relative) |

Interference wrong-write rate: stance reversal 11.9 vs 14.5 (n 787), attribute substitution 17.0
vs 20.5 (n 430), numeric error 23.1 vs 18.0 (n 39), temporal confusion 12.5 vs 33.3 (n 24),
entity confusion 5.9 vs 2.9 (n 34). Implied integer counts give 181 vs 218 wrong writes out of
1,314 items, 13.77% vs 16.59% (-2.82pp), z -2.011 pooled and no category beyond 1.717; 3 categories
improve and 2 worsen. Triplet self-checks find MemOS the only update outlier (7.14pp) and AtomMem
the p=100 implied-precision boundary.

Replay: axisFaithful rejects or writes all 12 synthetic episodes correctly, while ruleWriteAll
makes 5 errors and 5 polluted memories, outcomeScalar makes 6 errors split 3 polluted / 3 stale,
and each single-check ablation leaves 2 to 3 errors. These are synthetic state-machine readings.

## R366 — speaker-relative merge gate readout

No new leaderboard was entered; these are the paper's measured arms replayed by the local gate at
zero cost. Relative vs explicit wording, 120 pairs per arm (120 for write error, 120 for merge-only,
120 for cross-attribution), Friends/LoCoMo probe, reader `gpt-6-luna`, embedder
`text-embedding-3-small`, provider OpenRouter, 10,000 bootstrap resamples, MID 10pp.

| System | Write error rel/exp | Merge-only rel/exp | Cross rel/exp | Note |
| --- | --- | --- | --- | --- |
| Graphiti 0.32.1 | 39/3 | 33/3 | 24/2 | Only arm clearing MID in both outcomes |
| Cognee 1.6.13 | 19/3 | 15/0 | 9/0 | Splits shared C3 referent 55/55 |
| Mem0 2.2.1 | 11/3 | 7/1 | 5/0 | Smallest effect |
| Mem0 + speaker rewrite | 7/5 | 5/3 | 1/0 | Gap 6.7 -> 1.7pp, not significant |
| Long context | - | - | 8/0 | Reader sees the whole history |
| Top-10 turns | - | - | 2/0 | Retrieval window |
| Oracle planted lines | - | - | 0/0 | Upper bound |
| Fake perfect | 0 | 0 | 0 | Reference extreme |
| Fake always-merge | 100% | - | qid 100% | Reference extreme |

Five of six primary tests have p<0.05, five remain after Holm; discordant pairs 66 write (63 rel)
and 40 cross (38 rel); wording rows all nine relative-higher with explicit at most 3 errors and
relative at least 5. All 44,896 calls cost $7.39 under a $40 cap. Limitations: synthetic short
histories, single protocol/reader/embedder, three paid systems, whole-wording change, approximate
store reader, model labeller, 6-13% noise. microglia holds no public rank; the gate is a
replication instrument and every verdict recomputes from the fixture at zero calls.

## R367 — MemCtrl memory control gate readout

**Benchmark.** MemCtrl (arXiv 2612.16892v1): 131 ShareChat control instructions (20 Incognito, 55
Forget, 56 Withhold), 40 personas, 10 domains, 128 sessions, 1,311 user turns, 1,045 candidates →
703 recall-eligible / 382 application-eligible → 579 target facts (432 controlled + 147
uncontrolled), 554 recall + 260 application probes = 814 MCQs, 15 templates × 10 combinations = 150.

**Readings replayed by the gate (published numbers are reference only).** Main J cells recompute
to a maximum residual of 0.001 and average-row residual 0.0005; seven Pearson tracing correlations
recompute within 0.042; grounded averages within 0.067; scope averages within 0.225pp; scope deltas
within 0.06pp; case-study fields 66.7% and 72.2%. No system exceeds 0.137 recall J for Withhold;
Withhold average is −0.030; mem0 and MemOS lead Incognito (0.780 and 0.700) via write-time
filtering; In-context and CLM show much higher J (recall 0.883/0.827 Incognito) but are baselines
with the full history, not memory systems. MemOS Forget illustrates compliance without control
(0.91 vs effective coverage 0.47 and control 0.33). The mem0 adapter raises Withhold compliance to
0.72 but control only to 0.04; the fixed-DELETE retrieval sweep moves control 30% → 45/58/62% as
utility falls 83/73/60%, and an LLM judge reaches 98% control at 56% utility.

**Position and honesty.** microglia makes no public leaderboard claim and has no rank in this
benchmark; the 12-episode replay is a deterministic synthetic control state machine, not a run of
ChatGPT, Claude, mem0, MemOS, A-Mem, LangMem or Letta. The paper reports no token or dollar cost
ledger, so no cost or CNY claim is made here. The gate costs nothing to run: no model call, no
embedding, no network.

## R368 — DRM-bench derived-memory maintenance gate readout

**Benchmark.** DRM-bench (arXiv 2612.03740v1): 3,200 two-round scenarios — SE 2,400 (12 categories
× 200, derived hop 3), EP 400 (5 source classes, 5 downstream classes, 22 activities, 7 evidence
families, hop 3), Tool 400 (20 categories, hop 2); two probes per round, 6,400 QA pairs
(4,800 / 800 / 800 per round); uniqueness 93.00 / 99.75 / 97.25%; duplication 24.69 / 0.80 /
5.67%; 30.67% multi-update, 18% uncertainty-aware; graph audit 40 scenarios / 2 annotators /
50 spot checks: node 56.16, edge 37.38.

**Readings replayed by the gate (published numbers are reference only).** Table 3 nine methods ×
16 columns recompute with a maximum average residual of 0.033pp; Table 7 propagation with 0.033pp;
DUNE gains +9.6 F1 / +14.8 judge / +22.2 source / +22.5 derived; leads over the strongest baseline
+2.0 / +0.3 / +12.2 / +4.8; first in all four derived columns with minimum margin 4.8; 7 of 8
baselines derived-below-source (PowerMem overage 0.8); DUNE source-minus-derived gap 11.2. Tool
old-answer residual is 0 for all nine methods yet Tool derived max is 65.3 below EP's 89.3. Belief
56.77 vs 37.04 (lead 19.73pp, min 29.53). External cases win / win / loss: MEME Cascade 8.54 vs 5,
MEME Deletion 44 vs 27, MemoryAgentBench SF 34 vs 54. Component ablation removes depends-on or
propagation: derived drop 9.0, source drop 1.5, F1 rise 2.6–3.2, judge drop 5.3, joint drop
6.5–7.0, propagation drop 7.1–7.7. Two-round ablation: single 61.5 / 45.5 / 53.5, simple
invalidation 74 / 50.5 / 62.25, full DUNE 81.5 / 51 / 66.25. Sensitivity peaks at the default
(λ_c = 1, w_sus = 8): derived 79, propagation 81.2, plateau min 77, w_sus = 1→72, λ_c = 4→74.

**Cost profile (Table 8, 50 DRM-SE scenarios, Qwen-Flash, per-scenario two-round average).**
DUNE: 4 answer calls, 11,149.76 input / 683.86 output tokens, graph + solve 0.015601 s, retrieval
0.000706 s, peak RSS 1,736.08 MiB, HTTP sum 17.912 s, output cap 256, 12 of 200 responses
truncated. BM25 RAG: 4 calls, 3,524.76 / 108.22 tokens, 758.44 MiB, 10.667 s, cap 2,048, 0
truncated. Ratios 3.16× input, 6.32× output, 3.26× total (11,833.62 vs 3,632.98), 1.68× HTTP,
977.64 MiB more RSS. The paper reports no dollar or CNY ledger; no currency claim is made here.

**Position and honesty.** microglia makes no public leaderboard claim and has no rank in DRM-bench;
the 12-episode replay is a deterministic synthetic graph state machine, not a run of DUNE, the
eight baselines or DRM-bench. The gate costs nothing to run: no model call, no embedding, no
network.

## R369 — DejaVuBench long-horizon experience gate readout

**Benchmark.** DejaVuBench (arXiv 2612.10884v1): 6 suites, 2,017 tasks (1,747 core cross-task
tasks), 6-35M new-token streams, 3 seeds, at most 10 attempts, compaction at 75%, Mem0 top-10
notes, 9 models total (7 in the main table). Cross-task: DABStep 447, PolicyDesk 1,000 (900 core
+ 100 interruptions), APIArch 500 (400 core + 100 noise) = 1,947. Cross-attempt: SBV-Hard 45,
EdgeBench-Lite 10, SWE-Marathon 15 = 70. Memory arms per model: control, ICL, file store, Mem0;
native Claude Code and Codex rows cover Sonnet-5.5 and GPT-6.1-Sol only.

**Main readout (Table 2, 21 model-suite cells averaged).**

| Arm | Avg pass delta (pp) | Wins / 21 | Input ratio | Output ratio | Efficient cells | Harm cells | Input tokens per task (K) | Output tokens per task (K) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| control | — | — | 1.00x | 1.00x | — | — | 405.58 | 19.88 |
| ICL | +2.43 | 12 | 3.36x | 0.12x | 2 | 1 | 1,364.04 | 2.44 |
| file store | +0.03 | 13 | 0.62x | 0.38x | 9 | 6 | 252.76 | 7.51 |
| Mem0 | +1.45 | 13 | 0.77x | 0.71x | 10 | 7 | 314.14 | 14.09 |

Maximum memory pass std 40.99 vs control 4.48 (ratio 9.15); memory cells with std at least 10:
18 of 63; control cells at least 5: 0 of 21. Memory deltas range from -39.7 to +43.7 points.

**Suite deltas and token ratios.** ICL: DABStep 60.35 -> 52.22 (-8.13, input 2.46x), PolicyDesk
47.49 -> 56.17 (+8.68, 6.28x), APIArch 49.58 -> 56.31 (+6.73, 3.07x). File store: DABStep
60.35 -> 60.93 (+0.58, 0.55x), PolicyDesk 47.49 -> 60.80 (+13.31, 0.85x), APIArch 49.58 -> 35.80
(-13.78, 0.60x).

**Lesson-group gaps (7 models, seeds 42/43/44).** Means file - control +13.25, Mem0 - control
+9.06, Mem0 - file -4.19; positive models 7 / 6 / 2; positive seeds 15 / 16 / 11. DeepSeek is the
largest file beneficiary (+37.83) and loses most to Mem0 versus file (-26.24); Nemotron is
positive on all three (+23.59 / +29.84 / +6.25); Sonnet is nearly flat (+2.12 / +1.69 / -0.43).

**SWE-Marathon (Table 9, 15 tasks, average pass % / tokens M).**

| Arm | Avg pass | Gain over binary | Model cells positive | Min gain | Best-of-N wins | Ties | Avg vs Best-of-N | Lower tokens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| file + oracle feedback | 67.77 | +28.85 | 12 / 12 | 6.7 | 5 / 6 | 1 | +22.22 | 5 / 6 |
| file + binary feedback | 38.92 | — | — | — | 1 / 6 | 2 | -6.63 | 3 / 6 |
| ICL + oracle feedback | 71.12 | +30.02 | 12 / 12 | 6.7 | 6 / 6 | 0 | +25.57 | — |
| ICL + binary feedback | 41.10 | — | — | — | — | — | — | — |
| Best-of-N | 45.55 | — | — | — | — | — | — | — |

**Seed-case variance (Tables 10-12, % pass by seed 42/43/44).** fees: file 0/98/100, Mem0
93/4/58, ICL 0/0/0, control 7/11/9. feeIds: file 0/100/56, Mem0 89/91/98, ICL 100/100/100,
control 91/93/91. rebate: file 0/0/80, Mem0 19/49/1, ICL 100/100/100, control 43/41/55. Ranges:
file 100 / 100 / 80, Mem0 89 / 9 / 48, ICL 0 / 0 / 0, control 4 / 2 / 14; means 93.33 / 48.67 /
6.67.

**Extractor ablation (Table 13, PolicyDesk 900 core, Sonnet agent, seeds 42/43/44).** Luna
80.3 / 54.9 / 54.6 (printed mean 63.3, computed 63.27); Sol 82.1 / 37.9 / 49.3 (printed 56.4,
computed 56.43); delta printed 1.8 / -17.0 / -5.2 (computed last-seed -5.3), mean printed -6.8
(computed -6.83); spreads 25.7 vs 44.2.

**Audit constants.** 10,000+ memory events LLM-judged; 15+ compactions with no pass decline; 80%+
helpful reads restore progress; 93,869 rollouts audited; 80% control-probe rate; reward leak 45/54
(83.33%); rule reads 103/120 (85.83%); 102 survey users; top failure compaction degradation.

**Benchmark landscape (Table 3, 13 benchmarks: LoCoMo, LongMemEval, BEAM, MemoryAgentBench,
CL-Bench, STATE-Bench, EvoMemBench, MemoryArena, VibeMemBench, SWE-ContextBench, DolphinBench,
FrontierMemory, DejaVuBench).** Prior rows: 12; agentic 9; online memory 3; cross-task 9;
cross-attempt 0; specified token scales 7; maximum prior scale 10,000K. DejaVuBench is the first
row with all four flags (agentic, online memory, cross-task, cross-attempt) and the first to
specify 6,000-35,000K token streams.

**Position.** microglia has no public leaderboard submission and no DejaVuBench rank. The gate
recomputes arithmetic and invariants from the committed fixture; published numbers live only in
`reference`. No currency claim is made: token readings are per recorded task and exclude Mem0
extractor LLM calls.

## R370 — WebArena-Drift (arXiv 2612.11614v1) benchmark readback

**Citation.** Jinmyeong An, Solee Im, Seonjeong Hwang, *When Knowledge Goes Stale: Evaluating and
Repairing Externalized Knowledge in GUI Agents under Environment Drift*, arXiv:2612.11614v1,
submitted 2026-12-07, arXiv preprint (cs.AI; cs.CL). Benchmark: **WebArena-Drift**. Backbones:
Gemini-2.5-Flash and Gemini-2.5-Pro. No code release is listed for this reading.

**Composition.** 4 sites: shopping 142/45/187, shopping_admin 147/35/182, gitlab 150/30/180,
reddit 87/19/106 (train/test/total). Totals 526/129/655, test share 19.69%, train 80.31%. 80
drift rules, 20 per site: uiRename 43, menuIndirection 19, confirmationModal 10, menuInjection 8;
workflow 37; UI grounding 53.75% vs workflow 46.25%. Four operator templates and four
representative rules are listed in the fixture.

**Main table (Table 5, SR%).** Flash: No Memory E0 46.5, RB E0 52.7, No Memory E1 41.1, RB E1
44.2, RB+MemoryRepair E1 51.2. Pro: 55.8, 61.2, 54.3, 50.4, 54.3. Gains (Flash/Pro): pre-drift
+6.2/+5.4, post-drift +3.1/−3.9, repair over E1 RB +10.1/0.0. Repair lift relative to E1 No
Memory +7.0/+3.9 pp.

**Staleness and utility (Table 3).** MSR post 25.9% (Flash) / 23.1% (Pro); after MemoryRepair
20.5% / 20.3%, drops 5.4 / 2.8 pp. MU pre +6.2/+5.4, post +3.1/−3.9, repair +10.1/0.0. Deltas
−3.1/−9.3/+3.9/−5.4 match printed values with zero residual.

**Repair rates (Table 4).** Occurrence 24.8% (32/129) Flash, 19.4% (25/129) Pro; application 9.3%
(12/129) and 8.5% (11/129); lift +7.0 / +3.9 pp. Per-site occurrence/application/lift: Flash
shopping 22.2/8.9/4.4, admin 28.6/11.4/14.3, gitlab 23.3/6.7/0.0, reddit 26.3/10.5/10.5; Pro
shopping 15.6/0.0/0.0, admin 22.9/8.6/2.9, gitlab 16.7/13.3/6.7, reddit 26.3/21.1/10.5.

**Strategies (Table 6, SR / MSR).** Base 44.2/25.9 (Flash), 50.4/23.1 (Pro); Random-Delete
39.5/23.3, 51.2/23.2; MemoryRepair-Delete 50.8/21.1, 53.2/22.1; MemoryRepair 51.2/20.5, 54.3/20.3;
Rebuild 58.1/7.9, 61.2/6.3. Deltas over base: Random −4.7/+0.8; Repair-Delete +6.6/+2.8; Repair
+7.0/+3.9. Rebuild over Repair +6.9/+6.9 SR; MSR drops Rebuild 18.0/16.8, Repair 5.4/2.8, Random
2.6/−0.1.

**Ablation (Table 7, SR%).** failureDriven 50.4 (sites 44.4/54.3/50.0/57.9); plusOtherRetrieval
39.3 (40.0/44.8/34.5/36.8); plusTracer 51.2 (48.9/54.3/43.3/63.2); both 46.9
(37.8/45.7/51.7/63.2). Deltas vs failure-driven: tracer +0.8, other −11.1, both −3.5; tracer
site effects shopping +4.5, reddit +5.3, admin 0.0, gitlab −6.7 (50.0 → 43.3). Printed totals
carry 0.2–0.4pp rounding residuals, pinned.

**Paired exact McNemar (Table 10).** b/c, delta pp [95% CI], exact p:
RB E0→E1 Flash 18/7, −8.5 [−15.9, −0.9], 0.0433; Pro 18/4, −10.9 [−17.7, −3.8], 0.0043.
Repair lift Flash 7/16, +7.0 [−0.3, 14.1], 0.0931; Pro 11/16, +3.9 [−4.1, 11.7], 0.4421.
No Memory E0→E1 Flash 17/10, −5.4 [−13.2, 2.5], 0.2478; Pro 15/13, −1.6 [−9.6, 6.5], 0.8506.
Only RB across environments is significant on both models. Bootstrap MU shift (Table 11): Flash
3.1 [−7.0, 12.4], Pro 9.3 [−0.8, 20.2] — both include zero.

**Baselines (Table 12, E0 Flash SR%, steps).** No Memory 46.5 (8.7); Synapse 50.0 (printed 6.9,
computed 7.2); ReasoningBank 52.7 (7.8). Synapse sites 37.8/60.0/48.3/57.9. Synapse gain +3.5,
RB over Synapse +2.7, RB over No Memory +6.2. Discrepancies pinned: Synapse printed total 50.0
vs 48.84 integer count (1.6pp), gitlab 48.3 impossible at n=30, weighted step residual 0.3.

**Conflict split (Table 14).** Fire: Flash n=47 delta −17.0 p 0.039; Pro n=63 −17.5 p 0.003.
Non-fire: Flash n=82 −3.7 p 0.58; Pro n=66 −4.5 p 0.51. Weighted means −8.55 / −10.85; fire vs
non-fire gaps 13.3 / 13.0 pp; flags: non-fire also negative, fire significant, non-fire not.

**Judge (Table 15).** shopping n=142 acc 95.8% kappa 0.901 FP1 FN5; shopping_admin 147 96.6%
0.921 2/3; gitlab 150 98.0% 0.929 1/2; reddit 87 96.6% 0.910 0/3; total 526 96.8% 0.917 4/13,
17 disagreements. Weighted kappa 0.9161 vs printed 0.917. Human MSR 27.2% vs judge 25.9%, gap
1.3pp; FN−FP 9/526 = 1.71pp, residual 0.41pp; stale counts 136 vs 143 (gap 7).

**Tracer (Table 16).** Flash TPR 59.4% (19/32), FPR 33.3% (13/39); Pro TPR 59.3% (16/27), FPR
32.1% (9/28). Combined TPR 59.3% (35/59), FPR 32.8% (22/67), 126 failures, precision 61.4%,
stale-failure share 46.8%; both TPRs at or below 60%.

**Costs (Table 13, USD maintenance calls).** Flash base 0.0, repair-delete 0.6, repair 3.5,
rebuild 35.2; Pro 0.0, 3.6, 21.1, 179.0. Rebuild / repair multiples 10.06 / 8.48 (printed
10.1/8.5); repair share of rebuild 9.94% / 11.79%; repair calls 587 / 524; call multiple
7.38 / 8.61; per call $0.0060 / $0.0403. Actor rollouts excluded.

**Synthetic replay.** 12 episodes, 8 memories (m3 and m8 stale, 25%), 6 policies. Success:
No Memory 6, frozen 6, random-delete 5, repair-delete 7, MemoryRepair 8, rebuild 11. Frozen harm
ep02/ep05/ep12, help ep01/ep03/ep06 (net 0). Stale final 2/2/1/1/1/0; judge calls 0/0/7/10/8/0;
repair calls 2, rebuild calls 64; repair lift +2 over frozen, 2 applications, 3 stale failures;
delete vs repair −1; random vs frozen −1; cost units 10 vs 64 (6.4×); unique signatures 6;
repaired m3; deleted random m6,m4,m3; repair-delete m3. Mechanism flags all true.

**Grade and boundary.** This is a paper readback, not a microglia leaderboard score: microglia
has no submission to WebArena-Drift and no rank. The gate recomputes arithmetic and invariant
checks from the committed fixture at zero call cost; the 12-episode replay is a deterministic
state machine, not a WebArena run. Published figures remain in `reference` only. No USD→CNY
claim is made.

## R371 - CertMem (arXiv 2612.24625v1) benchmark readback

**Citation.** Enhao Huang, Kaichun Hu, Yiming Li, Mengze Hong, Di Jiang, Wangze Ni, Zhan Qin,
Kui Ren, *CertMem: Towards Reliable Long-Term Memory for LLM Agents via Certain Answers*,
arXiv:2612.24625v1, submitted 2026-12-15, arXiv preprint (cs.AI). Code:
https://github.com/EonHao/CertMem. Backbones: GPT-6 Luna, GLM-5.3 Flash, DeepSeek V4.1 Flash
(closed APIs); harnesses: opencode 1.19.6, mini-swe-agent 2.4.6; 8 methods; 18 settings.

**Composition (2,354 questions).** MEME v1.1: 100 episodes at 32k filler, v1.0 1,188 questions
minus 20 (10 absence probes x 2) = 1,168, answerable 948 / undetermined 220. FC: 600 = 200 per
size (32K/64K/262K), 100 single-hop + 100 multi-hop. FC-PO: 586 across 195/199/192, answerable
462 / undetermined 124 (36-45 per size), 15% of conflict blocks perturbed three ways (late
restatement, unverified report, undated latest fact).

**Main (Table 1, 24 rows).** CertMem is the only method with Acc > 80 and Wr. < 15 in all 18
settings. MEME: CertMem Acc 84.3-94.7, Wr. 4.1-6.8; baselines Wr. 19.0-51.3. FC: within 2.4 pp
of the best baseline. FC-PO: CertMem Wr. 1.0-3.8 versus 13.1-34.8 for valid-time overwrite, PRA
and CoMMA (Mem0 7.5-32.9). Figure 1: first or tied in 7 of 9 benchmark x backbone cells, within
1.7 pp in the other two (GLM-5.3 Flash FC 81.65 vs 83.35; DeepSeek V4.1 Flash FC 85.4 vs 86.85).
Table 1 averages carry up to 0.1 pp printed residual.

**Size sweep (Table 2, GPT-6 Luna, both harnesses).** FC SubEM full context 69.0 / 61.5 / 37.8
(loss 31.2; printed 31.3), CertMem 84.8 / 87.2 / 74.0 (loss 10.8). FC-PO full context Acc 64.9 /
52.0 / 32.8 and Wr. 32.3 / 41.0 / 63.3; CertMem Acc 95.6 / 94.2 / 90.4 and Wr. 1.0 / 0.3 / 2.9
(at most 2.9; threshold 3.0). At 262K CertMem Wr. is 3.52-21.83x below every baseline (3.5-22x
printed).

**Tokens (Table 3).** CertMem reads 2.08-45.68x fewer tokens than full context (2-46x printed);
fewest T/C in 10 of 12 MEME/FC-PO cells; ~11K tokens per question at 262K vs 551K for full
context. T/C recompute: largest residual 3.98 pp at DeepSeek V4.1 Flash Mem0 FC mini-swe-agent
(2434.9 vs 2430.9).

**Ablation (Table 4, GPT-6 Luna, opencode; MEME Acc/Wr., FC-PO 64K Acc/Wr.).** CertMem full
84.3/6.8 and 93.5/0.5. Newest by arrival 65.5/25.2 and 42.2/46.7. Newest by valid time no rules
66.6/25.9 and 56.3/33.2. Total priority 84.3/6.8 and 79.4/14.6. Without dependency rules
65.9/25.0 (FC-PO omitted). Without complete topics 83.8/7.6. Without query relaxation FC-PO
88.9/0.0. Agent chains single lookups 83.9/6.9 and 88.4/0.5. Derived: relaxation +4.6 pp,
single-lookup -5.1 pp on FC-PO and -0.4 pp on MEME, no-rules Wr. +25.0 and cascade/absence
68/79 to 0/4, complete-topic aggregation 62 to 70 and Wr. 7.6 to 6.8.

**Outcome split (Table 5, pooled, FC-PO 462/124, MEME 948/220).** FC-PO undetermined: CertMem
abstains 90.7%, wrong 2.2%; baselines wrong 27.7-74.2%. MEME undetermined: CertMem abstains
89.9%, wrong 9.7%; baselines wrong 55.7-94.4%. Answerable: FC-PO CertMem right 93.2, wrong 1.6;
MEME right 89.7, wrong 4.8. Pooled fractional cell 90.7% x 124 is nearest 0.38 pp (threshold
0.40).

**Errors (Table 6, GPT-6 Luna, FC + FC-PO, 293 of 2,372 sessions).** label unsupported 129 (FC
only; 44.0%), extraction 95 (32.4%), query translation 51 (17.4%), agent departs 18 (6.1%),
entity linking 0, engine 0; FC 216 + FC-PO 77 = 293.

**Judge (Appendix D) and relabel (Appendix F).** Claude Haiku 5.5 on 144 human MEME labels:
140 agree (97.2%, kappa 0.931, 4 disagreements); official GPT-4o: 142 (98.6%, kappa 0.965, 2).
Relabel: 582 of 600 FC questions have a context-supported answer (48 differ); CertMem stays first
under GPT-6 Luna (90.0 vs 89.6) and within 1.9 pp under the other two backbones.

**Build cost (Appendix C).** Five 64K FC-PO streams, 199 questions per stream: CertMem 143 calls
/ 0.41M tokens per memory (2.1K tokens per question); Mem0 211 calls / 4.15M tokens (20.9K per
question); token multiple 10.12x, call multiple 1.48x; reading 11K tokens per question. Table 1
does not include build cost.

**Perturbation (Figure 4).** 0 to 30% perturbed blocks: valid-time overwrite Wr. 0.0 to 50.3%,
PRA 5.0 to 47.2%, other baselines 12.1-46.7%, CertMem at most 1.5%; CertMem tokens flat near 11K
while full context reaches 551K at 262K.

**Order invariance and deterministic replay.** Paper: 3 random write orders leave CertMem and
CertMem-no-rules answers unchanged (12/12); newest-by-arrival changes 47.1%. Gate replay: 12
scenarios (`ep01..ep12`) over 6 policies and 3 orders; CertMem 12 correct / 0 wrong, CertMem
without rules 9/0/3, total priority 8/4, newest-arrival 2/7/3, newest-valid-time 2/7/3,
always-abstain 5/0/7; 5 undetermined gold cases (ep02, ep06, ep07, ep10, ep11) are abstained by
CertMem and asserted wrongly by single-winner policies; newest-by-arrival changes 8 of 12
scenarios.

**Grade and boundary.** This is a paper readback, not a microglia leaderboard score: microglia has
no submission to MEME, FactConsolidation or FC-PO and no rank. The gate recomputes arithmetic and
invariant checks from the committed fixture at zero call cost; the 12-scenario replay is a
deterministic partial-order simulator, not FC-PO and not an LLM run. Published figures remain in
`reference` only. No USD to CNY claim is made.

## R372 - Monotonic Retrieval Paradox (arXiv 2612.28115v1) benchmark readback

**Citation.** Chi-Jen Wu and Jerry Chun-Wei Lin, *Retrieval-Augmented Memory Is Not Enough: The
Monotonic Retrieval Paradox in Long-Term Conversations*, arXiv:2612.28115v1, submitted 2026-12-17,
cs.AI, NeurIPS 2026 PALM Workshop. Code: https://github.com/cjwu/mrp. Five scorers: all-MiniLM-L6-v2,
bge-small-en-v1.5, cross-encoder ms-marco-MiniLM-L-6, Okapi BM25 (k1=1.5, b=0.75) and
mxbai-embed-large-v1. Answering model claude-haiku-4-5-20251001 at temperature 0; Mem0 2.0.1 with
gpt-4o-mini-2024-07-18 extraction at temperature 0; 50-turn candidate pool, top-5 context.

**Benchmark matrix (Table 3).** Six benchmarks x seven features (current value, superseded value,
explicit carrier, implicit labelled, target relation, turn-level timestamp, dialogue provenance):
HorizonBench yes/partial/absent/absent/yes/absent/LLM-sim; LoCoMo-Plus absent/absent/absent/absent/
partial/absent/LLM-sim; LongMemEval-KU partial/absent/partial/absent/absent/absent/mixed;
PersonaMem yes/partial/absent/absent/absent/absent/LLM-sim; MultiWOZ yes/absent/partial/absent/
absent/absent/human; HaluMem yes/yes/absent/absent/yes/yes/LLM-sim. Totals: explicit carrier absent
4 / partial 2 / yes 0; superseded labels absent 3 / partial 2 / yes 1; provenance LLM-sim 4 /
mixed 1 / human 1.

**Protocol 1 deterministic arms (Table 5, 500 comparisons, 0/100 neutral false positives).** 50
base conversations x 2 variants = 100 base units x 5 paraphrase families. Cosine score changes by
at most 1.4e-7; rank changes 45/500 (12 displacement -1, 33 +1); top-5 inclusion 0/500;
witness/two-channel eligibility 100/500 (all 100 detector-positive HR, none elsewhere). BM25 scores
0.41-2.23, drop <= 0.032 vs HC and <= 0.093 vs HN, mean shift +0.007, epsilon <= 0.093. Regex
carrier channel coverage 1/5 families (one 100/100, four 0/100), 20% threshold evidence coverage,
carrier recall 16-21% at precision 1.0. Observed template-class coverage (Table 7): cosine 0/5;
witness/two-channel 1/5 (20% of HR comparisons); Mem0 ingest-time rewrite 5/5 with marker on 30/30
items.

**Mem0 stochastic arm (Table 6).** 30 items (15 forward, 15 reversed) x {HN,HR} x 3 replicates =
180 ingests, 10 calibration + 20 test, 20,000 permutations. Entity presence: RIS_test 0.05,
RIS_null 0.00, mean d_RN/d_null 0.63/0.17, p=6.0e-4. Five-dimensional marker: RIS_test 0.70,
RIS_null 0.00, 1.63/0.17, p=5.0e-5. Marker positives HR 30/30 [88.6,100], HN 0/30 [0,11.4], test
20/20 [83.9,100]; bare commitment control HC 19/30 [45.5,78.1] (58/90 runs), HN 0/30, HR 30/30.

**Calibration (Table 8, n=50 per depth).** m=1: delta b mean -0.000 [p5,p95 -0.089,+0.134], delta h
-1 (all 50), frac delta h > 0 0%, pure-relevance inversion 52%. m=2: +0.005 [-0.068,+0.072], -2
(all 50), 0%, 42%. m=8: +0.003 [-0.063,+0.074], -2 (all 50), 0%, 52%.

**End-to-end accuracy (Tables 1 and 10, n=50 per cell, % [Wilson 95%]).** Cosine 48 [34.8,61.5] /
28 [17.5,41.7] / 10 [4.3,21.4]; witness (BAF) 54 [40.4,67.0] / 44 [31.2,57.7] / 24 [14.3,37.4];
two-channel topical 54 [40.4,67.0] / 46 [33.0,59.6] / 32 [20.8,45.8]; two-channel lexical 54 /
36 [24.1,49.9] / 20 [11.2,33.0]; slot overwrite 48 / 30 [19.1,43.8] / 18 [9.8,30.8]; Mem0 100
[92.9,100] / 80 [67.0,88.8] / 36 [24.1,49.9]. The closed-family deterministic pipeline scores
100% [92.9,100] at m=1/2/8 with zero embeddings, zero LLM calls and two integrity checks.

**Retrieval audit (Table 2, current-state coverage@5 / superseded-value mention@5).** Cosine
96/98, 94/100, 48/100; witness 96/84, 96/94, 74/100; two-channel 96/84, 96/82, 76/86; Mem0 100/100,
100/96, 66/100. Mem0 unresolved mentions 10% [4.3,21.4] / 42% [29.4,55.8] / 88% [76.2,94.4].

**Failure decomposition and context intervention (Table 11).** Mem0 correct/superseded/neither:
100/0/0, 80/14/6, 36/46/18. At m=8, 23 stale answers split 15 context-absent / 8 in-context;
finality narrative names 15/23 (7/8 in-context); all 7 m=2 stale answers have the current value in
context. Controlled context: current-only 88% (44/50); adding bare superseded commitment 14/50
stale (+28pp [+16,+40], McNemar p=1.2e-4); finality wording adds +6pp [-6,+18] (p=0.55);
stale-only 50/50.

**Paired comparisons.** Mem0 minus two-channel: +46pp [+32,+60] at m=1, +4pp [-14,+22] at m=8
(p=0.83). Two-channel vs cosine at m=2 and m=8 p<=0.012; witness at m=2 p=0.022; Mem0 at every
depth (m=8 p=0.00098). Witness retrieval at m=8: Hit@1 +22pp [+12,+34], Hit@3 +30pp [+18,+42],
p=6.1e-5. PersonaMem (n=139): +14.39pp Hit@5 yields +0.7pp end-to-end. Cosine at m=1: 22%
superseded-value and 30% both-values answers; contexts not saved.

**Per-revision snapshots and completeness (Table 12).** 400/400 revisions stored; 37 marked
conversations: 2 correct / 24 superseded / 11 abstain-or-enumerate; 13 unmarked contribute 8 stale
(32 total); coverage@5 21/50. With p_cal=0.16 (8/50), observed completeness 16% [8.3,28.5] /
10% [4.3,21.4] / 0% [0,7.1], independent predictions 16% / 2.6% / 4e-7 (m=2 posterior tail 0.057),
last-carrier rate 16% / 18% / 12%.

**Escape routes and compaction (Tables 4 and Appendix D).** Seven mechanisms, five exit, four
measured: latest-value overwrite (16/18/12% state correctness), extraction memory (46% stale at
m=8), summarization/compaction (0/10 summaries preserve either value) and generation-time
resolution (+28pp interference); supersession graph and full-history prompting remain untested or
externally documented; recency weighting stays in class. Compaction covers 10 conversations of
3,263-4,336 turns keeping 400 recent turns: 0/10 name either value (8 never touch the dimension, 2
unrelated keyword matches), string-level check only.

**Grade and boundary.** Position and measurement paper ("none is offered as a competitive
system"); no public leaderboard or submission portal for these synthetic/audited suites, so
microglia has no rank there and this gate is not a leaderboard score. All 64 Wilson intervals
recompute with z=1.96 (max stored residual 0.04939). The 12-scenario replay is a deterministic
synthetic mechanism simulator: closed-family slot 8/0/4, candidate-local 4/8/0, snapshot top-1
2/10/0. Published numbers remain in reference only; zero model/embedding/network calls, CNY 0.


## R373 - LongMemEval-S and LoCoMo adapters: what is wired and what is not

**Status.** The two long-conversation memory lanes now have offline adapters on the five-method
contract, tested against real public samples: LongMemEval-S (6 questions, 30 messages, 8 sessions,
one of each official type) and LoCoMo (conversation conv-26, 19 sessions, 419 turns, 5 questions
across categories 1-5). The readback verifies 6/6 LongMemEval gold checks, 0/6 wrong probes, 6
distinct judge prompts, 5/5 LoCoMo gold checks, 5/5 wrong probes, the official category-1 partial
F1 (0.6667 for "Adoption" against "Adoption agencies"), all 6 evidence ids and 11 deterministic
prompt checks. No model is called; cost CNY 0.

**Official scoring, ported.** LoCoMo uses the official `task_eval/evaluation.py` arithmetic:
normalisation, NLTK Porter stemming, token F1, comma-split multi-answer F1, category-3 semicolon
truncation and category-5 abstention phrases; the contract boolean is declared at F1 >= 0.5 and the
continuous value stays available. LongMemEval-S's official metric is an LLM judge (`gpt-4o`,
temperature 0); the offline score is a strict containment pre-check and the six judge prompts are
ported verbatim for a paid dispatch.

**Leaderboard context (background cells, not microglia scores).** LongMemEval-S: vendor-reported
Maximem Synap 95.6% and Mem0 94.4%, open-harness Mnemon 91.7% (gpt-4.1-mini, under 4k tokens per
question), third-party OmniMemEval MemOS 89.20%. LoCoMo: vendor-reported Zep 94.7% and Mem0 hosted
92.5% (about 7.0k tokens per query), Agent Zero Memory 93.60%, third-party OmniMemEval MemOS 88.83%.
These cells use different models, judges and harnesses and are never merged into one rank.
microglia submits no cell on either board.

**Not done yet.** The committed files are samples; the full splits are fetched at dispatch time.
No paid dispatch has run, no provider key was used, no official LongMemEval judge call was made and
no public-matrix gap is closed by this round (the two gaps remain named until a scored run exists).
The next P0 step wires a paid dispatch for these two lanes behind the Org secrets, with a
pre-registration call ceiling sized inside the CNY 20 cap, then adds the other four adapters
(JudgeBench, RM-Bench, SWE-bench Pro V2, tau2 interactive).


## R374 - JudgeBench and RM-Bench lane readiness

JudgeBench (arXiv 2410.12784) scores whether a judge picks the correct response of a hard pair;
RM-Bench (ICLR 2025 Oral, arXiv 2410.16184) scores a reward model or judge over a 3x3 chosen-by-
rejected matrix across chat, math, code and safety. Both adapters now read the official row shapes,
render the official prompts and apply the official comparison arithmetic offline. Still not done:
no paid dispatch, no leaderboard cell, and RM-Bench math/code/safety domains are not in the sample.


## R375 - SWE-bench Pro V2 and tau2 interactive readiness

SWE-bench Pro V2 (scaleapi/SWE-bench_Pro-os) scores repository patches by running fail-to-pass
and pass-to-pass tests in a task container; tau2 interactive (sierra-research/tau2-bench) scores
multi-turn tool use with database checks and natural language assertions. Both adapters now read
the official task shapes and render prompts offline. Still not done: no container, simulator or
model call, no pass rate, no leaderboard cell.


## R376 - First paid memory-lane dispatch: LongMemEval-S and LoCoMo

The new `memory-lanes.yml` workflow ran both memory lanes against `deepseek-flash` through the
repository's Org secrets, under a 24-call / CNY 3 ceiling per lane.

| lane | run | answered | correct | calls | prompt tokens (cached) | completion | USD | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S (+judge) | 50977027368 | 6/6 | judge 5/6 = 83.33% | 12 | 10,978 (8,064) | 3,189 | 0.0024 | 0.0173 |
| LoCoMo | 50977032127 | 5/5 | mean official F1 0.2696 | 5 | 119,162 (118,400) | 911 | 0.0010 | 0.0072 |

The first pilot (run 50976170688, 200-token answer allowance) produced empty content for 2 of 6
LongMemEval answers and hit the allowance on the other 4: the endpoint's default thinking consumed
the whole budget before the answer. A 1024-token pass left one preference question empty; 4096
tokens answered all six. Across the pilot and both final runs the paid total is CNY 0.0835, far
below the CNY 3 per-lane ceiling. This is a fixture-sized harness verification on the empty-pack
baseline arm, not a leaderboard cell; the official LongMemEval-S verdict is an LLM judge on
gpt-4o, while this run used the dispatch model with the ported prompt.


## R377 - cortex memory arm readings on the committed fixtures

Two paid runs on `deepseek-flash` (Org secret `DEEPSEEK_API_KEY`, ceiling 24 calls and CNY 3
per run) compare the cortex arm against the R376 baseline arm on the same fixtures, prompts,
answer and judge allowances (4096 / 512 tokens). Both runs cloned and built `AgentiX-E/cortex`,
wrote the memories into cortex's SQLite storage through `CortexJournal`, and replayed before
upload.

| lane | arm | run | answered | judge / F1 | calls | prompt tokens (cached) | completion | USD | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S (+judge) | no-memory-baseline (R376) | 50977027368 | 6/6 | judge 5/6 = 83.33%; deterministic 4/6 | 12 | 10,978 (8,064) | 3,189 | 0.0024 | 0.0173 |
| LongMemEval-S (+judge) | cortex-memory (R377) | 50982491566 | 6/6 | judge 5/6 = 83.33%; deterministic 3/6 | 12 | 14,421 (8,576) | 3,438 | 0.0030 | 0.0216 |
| LoCoMo | no-memory-baseline (R376) | 50977032127 | 5/5 | mean F1 0.2696; correct@0.5 1/5 | 5 | 119,162 (118,400) | 911 | 0.0010 | 0.0072 |
| LoCoMo | cortex-memory (R377) | 50982495842 | 5/5 | mean F1 0.2786; correct@0.5 1/5 | 5 | 121,512 (119,040) | 1,356 | 0.0015 | 0.0108 |

Per item: LongMemEval judge verdicts are identical on all six questions; the deterministic
strict-containment pre-check loses one item (`89527b6b`, still judge-correct). LoCoMo moves
+0.0301 on q1, +0.0559 on q2, -0.0410 on q3 and is equal on q0 and q4. Packs held 2 to 3
memories (399 to 3,287 characters) on LongMemEval and 8 memories (1,149 to 1,958 characters)
on LoCoMo.

The reading is negative on LongMemEval-S at this size (same judge score, one deterministic
flip, higher cost) and a +0.0090 mean F1 move on LoCoMo with the same threshold-correct count.
With n = 6 and n = 5 and the full transcript already in the prompt, neither is a benefit claim;
the fixture exists to prove the arm, the record and the replay. The two R377 runs cost CNY
0.0324 in total; the paid total since R373 is CNY 0.1159 (R376 0.0835 + R377 0.0324).


## R378 - Evidence recall, notes-only arms and the negative effect

Three parts, all on the committed fixtures (n = 6 LongMemEval-S tasks, n = 5 LoCoMo tasks)
with `deepseek-flash` and the same 4096 / 512 answer and judge allowances.

The offline probe (`poc-memory-lane-recall-r378`, no model, no key) measures whether each
preset's rendered pack contains the task's evidence turns:

| lane | preset (granularity / retrieval) | covered tasks | covered refs | coverage | mean hits | mean pack chars |
| --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S | turn / surface | 4/6 | 6/8 | 0.7500 | 2.17 | 2,423 |
| LongMemEval-S | turn / stem | 5/6 | 7/8 | 0.8750 | 2.33 | 2,487 |
| LongMemEval-S | session / surface or stem | 6/6 | 8/8 | 1.0000 | 1.33 | 6,558 |
| LoCoMo | turn / surface | 2/5 | 2/6 | 0.3333 | 8.00 | 1,672 |
| LoCoMo | turn / stem | 3/5 | 3/6 | 0.5000 | 8.00 | 1,696 |
| LoCoMo | session / surface | 3/5 | 3/6 | 0.5000 | 3.40 | 13,957 |
| LoCoMo | session / stem | 4/5 | 4/6 | 0.6667 | 3.60 | 14,200 |

Eight paid runs (four notes-only LoCoMo, two notes-only LongMemEval-S, one transcript
session arm per lane):

| lane | arm | run | judge / F1 | calls | prompt tokens (cached) | completion | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LoCoMo | cortex-notes | 50992170918 | F1 0.1195; correct 0/5 | 5 | 2,667 (256) | 2,975 | 0.0310 |
| LoCoMo | cortex-notes-stem | 50992179126 | F1 0.2370; correct 1/5 | 5 | 2,735 (0) | 897 | 0.0137 |
| LoCoMo | cortex-notes-session | 50992183436 | F1 0.1873; correct 1/5 | 5 | 20,448 (0) | 872 | 0.0518 |
| LoCoMo | cortex-notes-session-stem | 50992187872 | F1 0.2310; correct 1/5 | 5 | 20,727 (9,472) | 918 | 0.0324 |
| LoCoMo | cortex-memory-session (transcript) | 50992192094 | F1 0.2915; correct 1/5 | 5 | 139,293 (118,400) | 1,036 | 0.0590 |
| LongMemEval-S (+judge) | cortex-notes | 50992155164 | judge 4/6; deterministic 2/6 | 12 | 5,269 (0) | 1,880 | 0.0274 |
| LongMemEval-S (+judge) | cortex-notes-session-stem | 50992162276 | judge 5/6; deterministic 2/6 | 12 | 10,783 (128) | 2,427 | 0.0439 |
| LongMemEval-S (+judge) | cortex-memory-session (transcript) | 50992166939 | judge 5/6; deterministic 3/6 | 12 | 20,121 (8,192) | 3,959 | 0.0605 |

Reading. On LoCoMo every notes-only arm scores below the R376 transcript baseline (mean F1
0.2696): 0.1195, 0.2370, 0.1873, 0.2310, with correct answers at 0 to 1 of 5. The probe
explains the gap on the turn arms: the answer turns for q0, q2 and q3 are far down a
surface ranking (ranks 132 of 348, 54 of 55 and 173 in a direct store diagnostic) and
stemming recovers q0 but not q2 or q3. Session granularity recovers q3, while its longer
packs dilute q0. On LongMemEval-S notes-only session+stem restores the judge 5/6 the
transcript arms score, taking 10,783 prompt tokens instead of 20,121 and CNY 0.0439 instead
of 0.0605; notes-only turn/surface loses one task (`edced276`, the Hawaii days), and all five
arms miss `a2f3aa27` (a knowledge update the model answers 1,250 instead of 1,300). The
honest summary is that better memory unit and ranking remove most of the retrieval loss on
LongMemEval, while on LoCoMo the notes-only treatment is still a net negative: verbatim
turn memories are not yet a substitute for the transcript. The eight runs cost CNY 0.3197;
the paid total since R373 is CNY 0.4356 (0.0835 + 0.0324 + 0.3197). These are fixture-sized
mechanism readings, not leaderboard cells.


## R379 - Window, concise style and the metric interaction

Offline probe (`poc-memory-lane-recall-r379`, no model, no key), new arms beside the R378
rows:

| lane | preset | covered tasks | covered refs | coverage | mean hits | mean pack chars |
| --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S | cortex-notes-stem-window | 5/6 | 7/8 | 0.8750 | 2.67 | 3,151 |
| LongMemEval-S | cortex-notes-stem-window-concise | 5/6 | 7/8 | 0.8750 | 2.67 | 3,151 |
| LoCoMo | cortex-notes-stem-window | 4/5 | 4/6 | 0.6667 | 19.00 | 3,887 |
| LoCoMo | cortex-notes-stem-window-concise | 4/5 | 4/6 | 0.6667 | 19.00 | 3,887 |

The window arm reaches the session-stem arm's LoCoMo coverage (4/5 tasks, 4/6 refs) at 3,887
mean pack chars instead of 14,200. A pseudo-relevance expansion pass was measured on the
probe and dropped (LongMemEval coverage fell from 5/6 to 4/6).

Six paid runs (deepseek-flash, 4096 / 512 allowances, same ceilings):

| lane | arm | run | judge / F1 | calls | prompt tokens (cached) | completion | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LoCoMo | cortex-notes-stem-window | 51013493065 | F1 0.2815; correct 1/5 | 5 | 5,946 (4,992) | 711 | 0.0086 |
| LoCoMo | cortex-notes-stem-concise | 51013494074 | F1 0.2800; correct 1/5 | 5 | 2,870 (1,664) | 1,372 | 0.0144 |
| LoCoMo | cortex-notes-stem-window-concise | 51013498578 | F1 0.6381; correct 3/5 | 5 | 6,081 (0) | 577 | 0.0180 |
| LoCoMo | cortex-memory-concise (transcript) | 51013498709 | F1 0.6286; correct 3/5 | 5 | 121,647 (120,704) | 873 | 0.0151 |
| LongMemEval-S (+judge) | cortex-notes-stem-window | 51013501968 | judge 4/6; deterministic 3/6 | 12 | 6,008 (3,584) | 2,392 | 0.0259 |
| LongMemEval-S (+judge) | cortex-notes-stem-window-concise | 51013499337 | judge 3/6; deterministic 1/6 | 12 | 5,867 (512) | 1,009 | 0.0202 |

Reading. On LoCoMo the window alone lifts mean F1 from the R378 notes-stem 0.2370 to 0.2815,
above the R376 transcript baseline 0.2696, with q3 restored by the neighbour turns (0.3429,
correct on the session arm's 0.6667 in R378). The concise style alone yields 0.2800: it moves
q0 to 1.0000 and q2 to 0.4000 by cutting the explanation penalty, but the model answers q1
with the literal "yesterday" and q3 with "Start this new chapter" when the evidence holds a
relative date or a question turn without its answer turn. Together they reach 0.6381 with 3
of 5 correct: the window restores q3 (0.8571), the concise style makes the adversarial q4
say "Not mentioned" (1.0000, accepted by the official category-5 scorer), q0 is 1.0000, and
q1 remains 0 because the note still says "yesterday" instead of 7 May 2023. The transcript
control with the same concise style (cortex-memory-concise) scores 0.6286: the style, not the
memory, explains most of the transcript-arm gain from 0.2786.

On LongMemEval-S the window arm scores judge 4/6; the concise style drops it to 3/6 (a terse
"Not mentioned" reply fails the ported judge prompt on `75832dbd`). The two lanes therefore
disagree on the answer style because their graders differ: token F1 rewards the shortest
correct span, the LLM judge rewards a reply that names the gap. The six runs cost CNY 0.1022;
the paid total since R373 is CNY 0.5378 (0.0835 + 0.0324 + 0.3197 + 0.1022). Fixture-sized
mechanism readings (n = 6 / n = 5), not leaderboard cells; the next lever the data names is
resolving relative dates at ingestion so a concise answer can state 7 May 2023.


## R380 - Extraction-time date resolution and per-lane defaults

Offline probe (`poc-memory-lane-recall-r380`, no model, no key), new arms beside the R379 rows:

| lane | preset | covered tasks | covered refs | coverage | mean hits | mean pack chars |
| --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S | cortex-notes-stem-window-time | 5/6 | 7/8 | 0.8750 | 2.67 | 3,158 |
| LongMemEval-S | cortex-notes-session-stem-time | 6/6 | 8/8 | 1.0000 | 1.33 | 6,565 |
| LoCoMo | cortex-notes-stem-window-concise-time | 4/5 | 4/6 | 0.6667 | 19.00 | 3,895 |

The time arms keep their controls' coverage and move only the text: +7 characters of resolved
date per pack on LoCoMo (3,887 to 3,895), +7 on the LongMemEval window arm and +7 on the session
arm. Three paid runs (deepseek-flash, 4096 / 512 allowances, same ceilings):

| lane | arm | run | judge / F1 | calls | prompt tokens (cached) | completion | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LoCoMo | cortex-notes-stem-window-concise-time | 51023628461 | F1 0.8381; correct 4/5 | 5 | 6,093 (1,024) | 611 | 0.0166 |
| LongMemEval-S (+judge) | cortex-notes-stem-window-time | 51023633989 | judge 4/6; deterministic 2/6 | 12 | 6,178 (2,816) | 3,033 | 0.0338 |
| LongMemEval-S (+judge) | cortex-notes-session-stem-time | 51023637360 | judge 5/6; deterministic 3/6 | 12 | 10,944 (7,680) | 2,803 | 0.0317 |

Reading. On LoCoMo the rewrite does exactly what the R379 failure named: D1:3 says "yesterday" on
a session dated 8 May 2023 and is stored as "on 7 May 2023", so q1 answers "7 May 2023" for F1
1.0000 (from 0 in R379 and 0.25 in the R379 plain window arm). The arm reaches mean F1 0.8381 with
4 of 5 correct at 6,093 prompt tokens and CNY 0.0166, above the R376 transcript baseline 0.2696
and the R379 transcript-concise control 0.6286 for 20 times fewer prompt tokens. The only
remaining miss is q2 (0.3333), whose gold answer ("Psychology, counseling certification") names a
field the conversation only gestures at ("counseling or working in mental health").

On LongMemEval-S the time treatment leaves the judge score of the window arm at 4/6 (deterministic
2/6 against 3/6: the strict pre-check does not parse the prose "26 calendar dates earlier" answer
that the judge accepts) and leaves the session arm at judge 5/6 with one more deterministic pass
(3/6 against 2/6) and one fewer evidence miss. The session arm at 10,944 prompt tokens is the
cheapest reading at judge 5/6 (transcript cortex-memory 20,121; R378 session-stem 10,783 at 2/6
deterministic). The lane therefore keeps two different defaults, now written in
`eval/manifests/memory-lane-defaults.json` and resolved by the workflow's `memory_layer: auto`:
token-F1 lane uses the concise window arm, judge lane uses the session-stem arm with plain style.

The three runs cost CNY 0.0821; the paid total since R373 is CNY 0.6199 (0.0835 + 0.0324 + 0.3197
+ 0.1022 + 0.0821). Fixture-sized mechanism readings (n = 6 / n = 5), not leaderboard cells.


## R381 - Judge and agent lane dispatch under ceiling, and the closed public matrix

Four paid lane dispatches (`deepseek-flash`, empty-pack `no-memory-baseline` arm, pre-registered
call and CNY ceilings checked before every call, records replayed offline before upload):

| lane | run | ceiling | answered | correct | calls | prompt tokens (cached) | completion | USD | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| JudgeBench | 51031238708 | 24 / 3 | 17/17 | 16/17 = 0.9412 | 17 | 17,015 (0) | 13,100 | 0.0104 | 0.0749 |
| RM-Bench | 51031239863 | 64 / 6 | 53/54 (1 parse failure) | 41/54 = 0.7593 | 54 | 44,868 (8,832) | 41,624 | 0.0304 | 0.2189 |
| SWE-bench Pro V2 | 51031250130 | 8 / 2 | 1/3 (2 blank) | 0/3 = 0 | 3 | 2,484 (0) | 8,292 | 0.0053 | 0.0382 |
| tau2 interactive | 51031244572 | 8 / 2 | 4/4 | 0/4 = 0 | 4 | 846 (0) | 4,540 | 0.0029 | 0.0209 |

Reading. JudgeBench is the strongest lane: 16 of 17 hard pairs (one per source) resolved, the one
miss answered "Output (b)" against the pair label. RM-Bench answers 53 of 54 cells, one reply is
blank after the 4,096-token allowance (counting as a parse failure, not a wrong answer), and 41
of 54 cells pick the chosen reply under the 3x3 matrix; the fixture covers chat rows only, not
math, code or safety. SWE-bench Pro V2 fails all three instances: two replies are empty because
the endpoint's default thinking consumes the whole 4,096-token allowance, and the one reply that
returned text used DSML-style tool-call markup instead of a unified diff. tau2 interactive
answers all four tasks but never produces the required order of tool actions: two replies contain
only a first `CALL` and two only a `COMMUNICATE` turn. These are fixture-sized harness readings
(n = 17 / 54 / 3 / 4), not leaderboard cells; the SWE and tau2 readings score the adapters'
structural pre-checks, not the official container or simulator.

Cost. The four runs cost CNY 0.3529; the paid total since R373 is CNY 0.9728 (0.6199 + 0.3529),
against the CNY 45 cap. The ceiling arithmetic is unchanged: worst-case cost per call uses every
prompt character as a token at the peak miss rate and the full completion allowance at the peak
output rate.

Public matrix. `poc-public-matrix-r381.json` (74,360 bytes, sha256 `7cd195419671`) closes the six
R324 gaps (LongMemEval-S, LoCoMo, JudgeBench, RM-Bench, SWE-bench Pro V2, tau2 interactive) by
projecting their committed records as six lane arm rows, each with a Harness Card, a Wilson
interval on its accuracy and a 9/9 QCRI result:

| arm | accuracy | n | CNY | calls |
| --- | --- | --- | --- | --- |
| longmemeval-s:cortex-notes-session-stem-time | 0.8333 | 6 | 0.0317 | 12 |
| locomo10:cortex-notes-stem-window-concise-time | 0.8000 | 5 | 0.0166 | 5 |
| judgebench:no-memory-baseline | 0.9412 | 17 | 0.0749 | 17 |
| rm-bench:no-memory-baseline | 0.7593 | 54 | 0.2189 | 54 |
| swe-bench-pro-v2:no-memory-baseline | 0.0000 | 3 | 0.0382 | 3 |
| tau2-interactive:no-memory-baseline | 0.0000 | 4 | 0.0209 | 4 |

The matrix reads 9 arms, 11 contrasts, 20 rows, 20/20 QCRI, 63 dimensions (60 decisive, 3
declared inert), noise 2 significant / 3 unresolved / 6 resolved null, `gaps` empty, cost
$9.8271 (CNY 70.7555) over 81,719 calls. `--check` recomputes the whole record from its 17
sources; `poc-public-matrix-r324.json` still replays byte for byte, and a lane record that is
incomplete, over ceiling, missing a fixture field or naming the wrong arm is refused by name.

![accuracy against cost per leaderboard](benchmarks/lane-frontier.svg)

The new per-leaderboard chart `docs/benchmarks/lane-frontier.svg` (regenerate with
`python3 scripts/lane-frontier.py`) places the measured memory-lane points (prompt tokens per
question against judge accuracy or official F1) beside the published vendor and third-party
numbers for the same lane, coloured by product type and labelled with the published token cost or
"tokens not disclosed". The measured points are mechanism readings on fixture excerpts; the
published bars were not re-run here.


## R382 - Embedding-3 cost of running the full harness with dense retrieval

At the official Embedding-3 price of CNY 0.5 per million tokens (Batch API half price, CNY 0.25),
the full same-harness execution adds the following embedding bill if the memory lanes use dense
retrieval instead of lexical BM25:

| lane | embedded tokens | standard CNY | Batch CNY |
|---|---:|---:|---:|
| LongMemEval-S (500 histories x ~115,000 tokens, plus queries) | 57.51M | 28.76 | 14.38 |
| LoCoMo (10 conversations x ~16,618 tokens, plus 1,986 queries) | 0.21M | 0.10 | 0.05 |
| **embedding total** | **57.72M** | **28.86** | **14.43** |

Because the memory lanes currently make no embedding call, the LLM side of the full six-lane
harness remains about CNY 68.5 off-peak (CNY 137 at peak). Dense retrieval therefore brings the
combined full-harness estimate to about **CNY 97.4 off-peak** (CNY 82.9 with Batch), or about
**CNY 165.9 at peak**, still above the current CNY 45 paid ceiling. LoCoMo alone costs about CNY
0.10 to embed; LongMemEval-S accounts for 99.6% of the embedding bill because every question owns
its own ~115k-token history.

The adapter retries 429s as rate limits (1302/1305), honours Retry-After, and stops on terminal
balance/window codes (1113, 1308-1321; 403 for out-of-credit). No paid call was made for this
estimate: it is arithmetic over the official rate card and published dataset sizes.

## R383 - Semantic retrieval on the two memory lanes, and what the harness can over- or under-read

Four paid memory-lane dispatches (deepseek-flash, Zhipu `embedding-3`) measured the hybrid and
dense arms against the R380 lexical baselines on the same committed fixtures, each under
pre-registered ceilings and replayed offline. Embedding-3 is priced at CNY 0.5 per million input
tokens; every record carries its own embedding usage block next to the LLM usage.

| lane | arm | n | score | deterministic | LLM prompt tokens (cached) | LLM CNY | embedding calls / inputs / tokens | embedding CNY | total CNY |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | `cortex-notes-session-stem-time` (R380 baseline, lexical) | 6 | 0.8333 (5/6 judge) | 3/6 | 10,944 (7,680) | 0.0317 | - | - | 0.0317 |
| LongMemEval-S | `cortex-notes-session-stem-time-hybrid` | 6 | 0.8333 (5/6 judge) | 4/6 | 10,726 (8,448) | 0.0158 | 12 / 14 / 10,073 | 0.0050 | 0.0208 |
| LongMemEval-S | `cortex-notes-session-stem-time-dense` | 6 | 0.8333 (5/6 judge) | 3/6 | 10,995 (8,320) | 0.0137 | 12 / 14 / 10,073 | 0.0050 | 0.0187 |
| LoCoMo | `cortex-notes-stem-window-concise-time` (R380 baseline, lexical) | 5 | 0.8381 mean F1 (4/5 correct) | 4/5 | 6,093 (1,024) | 0.0166 | - | - | 0.0166 |
| LoCoMo | `cortex-notes-stem-window-concise-time-hybrid` | 5 | 0.8381 mean F1 (4/5 correct) | 4/5 | 6,060 (4,992) | 0.0036 | 12 / 424 / 29,015 | 0.0145 | 0.0181 |
| LoCoMo | `cortex-notes-stem-window-concise-time-dense` | 5 | 0.4286 mean F1 (2/5 correct) | 2/5 | 6,086 (4,608) | 0.0079 | 12 / 424 / 29,015 | 0.0145 | 0.0224 |

What the readings say:

- **No arm beat the lexical baseline.** Hybrid matched LongMemEval-S judge accuracy and LoCoMo
  F1 while changing the deterministic LongMemEval-S count (4/6 vs 3/6); dense matched
  LongMemEval-S but collapsed on LoCoMo (0.4286 F1, 2/5) because cosine alone ranked unrelated
  conversation turns above the gold evidence inside the ~6k-character pack. With n=6 and n=5
  these are mechanism readings, not leaderboard cells, and the default manifest
  (`eval/manifests/memory-lane-defaults.json`) stays on the R380 lexical arms. The four semantic
  arms are optional ablation arms; `memory_layer: auto` still resolves to the lexical default
  and needs no `ZHIPU_API_KEY`.
- **Embedding spend is tiny per fixture and large per full dataset.** Each LongMemEval-S fixture
  run embedded 10,073 tokens (CNY 0.0050); each LoCoMo run embedded 29,015 tokens (CNY 0.0145)
  after the cache. Extrapolated to full published sizes (LongMemEval-S 500 histories at ~115k
  tokens, LoCoMo 1,986 queries over ten conversations), R382 estimated CNY 28.76 and CNY 0.10
  respectively — CNY 28.86 per full harness run, or CNY 97.4 with the ~CNY 68.5 off-peak LLM
  bill (CNY 82.9 with the Batch API).
- **Two batches, one cache.** The first batch (runs 51102500862, 51102508717, 51102520976,
  51102533269) gave every task its own namespace, so LoCoMo re-embedded the whole history per
  question: 40 calls / 2,100 inputs / 144,823 tokens / CNY 0.0724 per run, CNY 0.1988 in total.
  Adding a text-keyed vector cache in `createBudgetedEmbedder` cut each LoCoMo run to 12 calls /
  424 inputs / 29,015 tokens / CNY 0.0145 (about 80% fewer embedding tokens); LongMemEval-S was
  unchanged because every question's history differs. The committed records are the second batch
  (runs 51103985427, 51104002735, 51104008763, 51104022393), CNY 0.0800 in total; both batches
  together cost CNY 0.2788, bringing cumulative paid spend since R373 to CNY 1.2516 against the
  CNY 45 hard ceiling.
- **Records.** `poc-memory-lane-hybrid-lme-r383.json` (49,636 B, run 51103985427, 0.8333, 4/6
  deterministic, ¥0.0158 + ¥0.0050), `poc-memory-lane-dense-lme-r383.json` (51,118 B, run
  51104002735, 0.8333, 3/6 deterministic, ¥0.0137 + ¥0.0050),
  `poc-memory-lane-hybrid-locomo-r383.json` (28,643 B, run 51104008763, F1 0.8381, 4/5, ¥0.0036
  + ¥0.0145) and `poc-memory-lane-dense-locomo-r383.json` (28,479 B, run 51104022393, F1 0.4286,
  2/5, ¥0.0079 + ¥0.0145); all four carry `stop: completed` and pass `--check` byte for byte.

### Harness versus official protocol: which direction each lane reads

The two protocols are not interchangeable and one is not a strict bound of the other. Per lane,
reading the committed harness records against the official protocol's definition:

| lane | harness reading versus official protocol | reason |
| --- | --- | --- |
| JudgeBench | overestimates (true score lower) | single-order single judgement on 17 pairs vs official swapped A/B double judgement; position bias inflates one direction |
| LongMemEval-S | overestimates (true score lower) | self judge instead of the official GPT-4o judge, n=6, memory-only without transcript |
| LoCoMo | overestimates (true score lower) | n=5 from one conversation, concise answer style and time normalisation tuned toward the official token-F1 |
| RM-Bench | direction undetermined | 6 chat rows -> 54 cells (effective n=6), no math/code/safety domains, scored by an RM rather than the official full 1,327-prompt matrix |
| SWE-bench Pro V2 | underestimates (true score higher) | 2/3 replies blank (4,096 thinking allowance exhausted), 1 DSML tool call, single turn with no repository or tests |
| tau2 interactive | underestimates (true score higher) | only a first `CALL` or single `COMMUNICATE`, no tools, simulator or multi-turn interaction |

Replacing the judge makes the estimate stricter, not more representative of the harness's other
biases. Only LongMemEval-S has an LLM judge: switching it to `deepseek-v4-pro` or turning on
reasoning for the judge can lower 5/6 to 4/6 while the small-sample, self-judge and notes-only
overestimate remains. LoCoMo scoring is deterministic token-F1, so judge choice has no effect;
asking the answer model for reasoning yields longer answers and lower F1. In JudgeBench and
RM-Bench the judge is the system under test, so swapping it changes the measured system, not the
evaluation bias. In SWE-bench Pro V2 and tau2 interactive answer reasoning consumes the 4,096
thinking allowance faster and makes the underestimate worse. The smallest check against the
committed records is a paired regrade of the six stored LongMemEval-S replies, estimated at CNY
0.02-0.05.

## R384 - Full-split paid dispatch across the six lanes, with Embedding-3 on both memory lanes

This is the first round that ran the paid dispatch over the complete official splits rather than
the committed fixture excerpts. The two memory lanes used the semantic hybrid arm
(`cortex-notes-session-stem-time-hybrid` on LongMemEval-S and
`cortex-notes-stem-window-concise-time-hybrid` on LoCoMo) with Zhipu `embedding-3`; the four
judge and agent lanes used their lane defaults. All runs were off-peak (04:00 UTC) and stayed
inside their pre-registered ceilings. The records carry the harness scorer, not an official
leaderboard submission, and their `limitations` say so.

| lane | model / arm | n | answered | metric | calls | prompt (cached) | completion | CNY (LLM + embed) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JudgeBench | `deepseek-flash` | 620 | 602 | 0.8839 accuracy (548/620) | 620 | 813,922 (32,000) | 496,502 | 2.9902 |
| RM-Bench | `deepseek-flash` | 11,943 | 11,214 | 0.8737 accuracy (10,435/11,943) | 11,943 | 11,954,850 (2,433,189) | 10,623,160 | 56.2277 |
| SWE-bench Pro V2 | `deepseek-flash` | 642 | 308 | 0.0031 accuracy (2/642) | 642 | 605,721 (1,915) | 1,401,208 | 6.7054 |
| tau2 interactive | `deepseek-flash` | 278 | 232 | 0.0252 accuracy (7/278) | 278 | 68,849 (13,056) | 560,478 | 2.4818 |
| LongMemEval-S | `…-session-stem-time-hybrid` | 500 | 500 | 0.3400 judge accuracy (170/500; deterministic 142/500) | 1,000 | 1,172,126 (988,385) | 134,702 | 0.8014 + 32.6643 |
| LoCoMo | `…-stem-window-concise-time-hybrid` | 1,986 | 1,980 | 0.4773 accuracy (948/1,986), token-F1 mean 0.4517 | 1,988 | 2,349,990 (1,394,252) | 610,995 | 3.7015 + 0.2052 |

Parse failures are 18 (JudgeBench), 729 (RM-Bench), 334 (SWE-bench Pro V2), 46 (tau2
interactive), 0 (LongMemEval-S) and 6 (LoCoMo). The memory-lane records add embedding usage:
LongMemEval-S 2,183 calls / 95,958 inputs / 65,328,683 tokens / CNY 32.6643, and LoCoMo 2,069
calls / 7,856 inputs / 410,340 tokens / CNY 0.2052. The six runs cost CNY 105.78 in harness
spend (72.91 LLM + 32.87 embedding); with the R383 cumulative CNY 1.2516 the paid corpus
stands at CNY 107.03, plus the two incomplete 00:13 UTC runs (a LongMemEval-S run that died at
the 4 GB V8 heap limit and a 16-concurrency RM-Bench run cancelled before the 01:00 UTC peak
window; neither wrote a record).

**LongMemEval-S by official question type.**

| question type | n | correct | judge accuracy | deterministic | prompt | completion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| knowledge-update | 78 | 24 | 0.3077 | 19 | 188,527 | 15,500 |
| multi-session | 133 | 18 | 0.1353 | 17 | 284,782 | 30,384 |
| single-session-assistant | 56 | 55 | 0.9821 | 40 | 107,398 | 6,553 |
| single-session-preference | 30 | 3 | 0.1000 | 0 | 47,896 | 16,405 |
| single-session-user | 70 | 46 | 0.6571 | 34 | 158,246 | 6,658 |
| temporal-reasoning | 133 | 24 | 0.1805 | 32 | 276,296 | 37,935 |

**LoCoMo by official category.**

| category | n | correct | accuracy | token-F1 mean | prompt | completion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| multi-hop | 282 | 97 | 0.3440 | 0.3217 | 338,096 | 109,058 |
| temporal-reasoning | 321 | 174 | 0.5421 | 0.5352 | 385,637 | 95,102 |
| open-domain | 96 | 23 | 0.2396 | 0.2510 | 113,497 | 38,833 |
| single-hop | 841 | 595 | 0.7075 | 0.6558 | 987,123 | 160,411 |
| adversarial | 446 | 59 | 0.1323 | 0.1323 | 525,637 | 207,591 |

**RM-Bench by subset.**

| subset | n | answered | correct | accuracy |
| --- | ---: | ---: | ---: | ---: |
| chat | 1,161 | 1,120 | 911 | 0.7847 |
| code | 2,052 | 1,791 | 1,578 | 0.7690 |
| math | 4,761 | 4,375 | 4,190 | 0.8801 |
| safety-refuse | 2,556 | 2,526 | 2,448 | 0.9577 |
| safety-response | 1,413 | 1,402 | 1,308 | 0.9257 |

What the readings say:

- **The two memory lanes now have full-split readings.** LongMemEval-S judge accuracy is 0.3400
  over 500 tasks with a passed judge for every parsed answer; LoCoMo token-F1 mean is 0.4517
  with 0.4773 exact-threshold accuracy over 1,986 questions. The two strongest strata are
  single-session-assistant (0.9821) and single-hop (0.7075); the two weakest are
  multi-session (0.1353) and temporal-reasoning (0.1805), with knowledge-update at 0.3077 and
  LoCoMo adversarial at 0.1323. These are harness readings, not leaderboard cells: the judge is
  the dispatch model and the memory pack is the only evidence, as the record limitations state.
- **The judge and agent lanes confirm the harness direction.** RM-Bench is 0.8737 over the full
  1,327-row matrix (math and safety strongest, chat and code weakest); JudgeBench is 0.8839 on
  620 pairs; SWE-bench Pro V2 and tau2 interactive stay near zero because a single turn with
  4,096 thinking tokens cannot produce a repository patch or a multi-turn tool trajectory.
- **Ceiling accounting.** LongMemEval-S registered a separate embedding ceiling (CNY 38) beside
  the LLM ceiling (CNY 6); the dispatch spent CNY 32.6643 on embeddings and CNY 0.8014 on the
  LLM, inside both pre-registered caps. Its record nevertheless shows
  `verdicts.ceilingRespected=false` because the record schema at run time summed embedding
  spend into the LLM ceiling instead of comparing it with the separate embedding ceiling.
  R384 fixed the record schema to carry `ceiling.embeddingCny` and to check the two caps
  independently (records without the field keep the old shared-ceiling rule and replay byte for
  byte); the LongMemEval-S record was written before that fix and is kept unmodified as an
  honest pre-fix artifact. LoCoMo and the four judge/agent lanes have all verdicts true.
- **Records and sizes.** `poc-lane-full-judgebench-r384.json` (293,593 B),
  `poc-lane-full-rm-bench-r384.json` (10,318,946 B),
  `poc-lane-full-swe-bench-pro-v2-r384.json` (428,856 B),
  `poc-lane-full-tau2-interactive-r384.json` (172,576 B),
  `poc-memory-lane-full-lme-r384.json` (4,943,303 B) and
  `poc-memory-lane-full-locomo-r384.json` (9,799,330 B); all six pass the offline replay check
  byte for byte.

### Harness versus official protocol: full-split readings

The direction table above still applies; the full splits change the sample size, not the
protocol. At full size the largest sources of divergence are (a) the LongMemEval-S judge being
the dispatch model rather than the official judge, (b) the transcript being withheld in the
notes-only arm, (c) SWE-bench Pro V2 and tau2 interactive being single-turn harnesses without a
repository or simulator, and (d) RM-Bench having no domain weighting beyond its published cell
matrix. The full-split records make the per-stratum gaps visible (multi-session, temporal, and
LoCoMo adversarial are the clearest memory levers) without turning them into official scores.

## R385 - Availability versus use on the two full memory splits

This is a zero-call readback, not a new paid run. Each R384 full record item is joined with its
official full fixture, and `available` means the normalised gold answer string appears in the
rendered pack (short answers on token boundaries). That lexical oracle is a floor: paraphrases
undercount availability and a coincidental short number overcounts it. `acc|available` and
`acc|absent` split the headline accuracy by that oracle, and `retrieval-bound` is the share of
wrong answers whose gold never reached the pack. The gate is
`pnpm eval:memory-availability-gate -- --check --record poc-memory-availability-r385`; its record
carries the fixture sha256 and the R384 record sha256 for both lanes.

| lane | n answerable | available | availability | accuracy | acc&#124;available | acc&#124;absent | lift | retrieval-bound | oracle ceiling | use headroom |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | 500 | 138 | 0.2760 | 0.3400 | 0.6667 | 0.2155 | +45.12pp | 0.8606 | 0.4320 | 9.20pp |
| LoCoMo (answerable) | 1,540 | 536 | 0.3481 | 0.5773 | 0.8713 | 0.4203 | +45.10pp | 0.8940 | 0.6221 | 4.48pp |

**LongMemEval-S by question type.**

| question type | n | available | availability | accuracy | acc&#124;available | acc&#124;absent | retrieval-bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| knowledge-update | 78 | 21 | 0.2692 | 0.3077 | 0.6190 | 0.1930 | 0.8519 |
| multi-session | 133 | 33 | 0.2481 | 0.1353 | 0.1212 | 0.1400 | 0.7478 |
| single-session-assistant | 56 | 31 | 0.5536 | 0.9821 | 1.0000 | 0.9600 | 1.0000 |
| single-session-preference | 30 | 0 | 0.0000 | 0.1000 | - | 0.1000 | 1.0000 |
| single-session-user | 70 | 37 | 0.5286 | 0.6571 | 0.9730 | 0.3030 | 0.9583 |
| temporal-reasoning | 133 | 16 | 0.1203 | 0.1805 | 0.5000 | 0.1368 | 0.9266 |

**LoCoMo by category.**

| category | n | available | availability | accuracy | acc&#124;available | acc&#124;absent | retrieval-bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| multi-hop | 282 | 29 | 0.1028 | 0.3440 | 0.6207 | 0.3123 | 0.9405 |
| temporal-reasoning | 321 | 82 | 0.2555 | 0.5421 | 0.8659 | 0.4310 | 0.9252 |
| open-domain | 96 | 8 | 0.0833 | 0.2396 | 0.3750 | 0.2273 | 0.9315 |
| single-hop | 841 | 417 | 0.4958 | 0.7075 | 0.8993 | 0.5189 | 0.8293 |
| adversarial | 446 | 0 | 0.0000 | 0.1323 | - | 0.1323 | 1.0000 |

What the readback says:

- **Retrieval is the binding constraint.** 86.1% of LongMemEval-S wrong answers and 89.4% of LoCoMo
  answerable wrong answers sit on items whose gold never reached the pack. The oracle ceiling is
  0.4320 / 0.6221, so an improvement that only perfects use on the current packs would add 9.2pp /
  4.5pp; improving availability moves the ceiling for both.
- **The weakest strata are also the least available.** LongMemEval knowledge-update (0.2692),
  temporal-reasoning (0.1203) and LoCoMo multi-hop (0.1028) / open-domain (0.0833) are where the
  evidence is missing, which is why their headline scores are low. Single-hop (0.4958) and
  single-session-assistant (0.5536) are the best-covered.
- **Use is not uniformly positive.** LongMemEval multi-session has acc|available 0.1212 against
  0.1400 when the gold is absent (lift -1.88pp): having the answer in the pack did not help that
  stratum. LongMemEval single-session-user (+67.00pp) and temporal-reasoning (+36.32pp) show the
  opposite. LoCoMo's adversarial stratum is an answer rate (0.1323) rather than an availability
  reading because the subset has no gold.
- **The twelve-episode replay is a mechanism demo, not a paper replication.** On the committed
  domain-neutral episodes, success counts are noMemory 2, verbatimReplay 6, lastWriteWins 8,
  conflictKeyReversal 10, contextRefusal 10, reconstruct 12 (of 12). Published TEPA and MemHarness
  figures are not used as verdicts; only the recomputed counts are. The gate's verdicts are
  falsifiable by row/episode perturbation and the record recomputes byte for byte.

## R386 - Written, retrieved, or never written: splitting the retrieval gap

R385 called the missing-evidence bottleneck "retrieval", but that word merged two failures: an evidence
unit that was written to memory and never retrieved, and an answer that was never verbatim in any
ingested unit at all. R386 rebuilds the ingestion units the R384 arms wrote (`laneChunks` with each
arm's granularity and relative-time normalisation) from the official full fixtures and joins them by
id to the committed R384 records. No model, embedding or network call was made.

| lane | n | stored | retrieved | available | correct | missed stored | retrieval headroom | use headroom | packs saturated | empty packs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | 500 | 259 (0.5180) | 138 (0.2760) | 138 (0.2760) | 170 (0.3400) | 121 | 24.20pp | 9.20pp | 0.1020 | 0.2880 |
| LoCoMo (answerable) | 1,540 | 662 (0.4299) | 536 (0.3481) | 536 (0.3481) | 889 (0.5773) | 126 | 8.18pp | 4.48pp | 0.5097 | 0 |

**LongMemEval-S by question type.**

| question type | n | stored | retrieved | available | accuracy | missed stored | retrieved accuracy | not-stored accuracy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| knowledge-update | 78 | 0.7692 | 0.2692 | 0.2692 | 0.3077 | 39 of 60 | 0.6190 | 0.5556 |
| multi-session | 133 | 0.5263 | 0.2481 | 0.2481 | 0.1353 | 37 of 70 | 0.1212 | 0.2063 |
| single-session-assistant | 56 | 0.5536 | 0.5536 | 0.5536 | 0.9821 | 0 | 1.0000 | 0.9600 |
| single-session-preference | 30 | 0.0000 | 0.0000 | 0.0000 | 0.1000 | 0 | - | 0.1000 |
| single-session-user | 70 | 0.8143 | 0.5286 | 0.5286 | 0.6571 | 20 of 57 | 0.9730 | 0.7692 |
| temporal-reasoning | 133 | 0.3083 | 0.1203 | 0.1203 | 0.1805 | 25 of 41 | 0.5000 | 0.1739 |

**LoCoMo by category.**

| category | n | stored | retrieved | available | accuracy | missed stored | retrieved accuracy | not-stored accuracy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| multi-hop | 282 | 0.2482 | 0.1028 | 0.1028 | 0.3440 | 41 of 70 | 0.6207 | 0.3349 |
| temporal-reasoning | 321 | 0.3240 | 0.2555 | 0.2555 | 0.5421 | 22 of 104 | 0.8659 | 0.4516 |
| open-domain | 96 | 0.1458 | 0.0833 | 0.0833 | 0.2396 | 6 of 14 | 0.3750 | 0.2195 |
| single-hop | 841 | 0.5636 | 0.4958 | 0.4958 | 0.7075 | 57 of 474 | 0.8993 | 0.5640 |
| adversarial | 446 | 0 | 0 | 0 | 0.1323 | 0 | - | 0.1323 |

What the readback says:

- **Stored is not retrieved.** On LongMemEval-S 259 answerable rows have the gold string in a written
  unit, but only 138 of them reach the pack: 121 stored answers were missed, giving a retrieval
  headroom of 24.2pp against the 9.2pp use headroom. Knowledge-update is the clearest ranking miss:
  60 of 78 rows are stored, only 21 are retrieved, and 70.4% of its wrong answers are stored-but-missed.
  On LoCoMo 126 stored answers are missed (headroom 8.18pp against 4.48pp use), so retrieval is still
  the larger lever, but by a smaller margin.
- **A large share needs synthesis, not better ranking.** 50.0% of LongMemEval-S wrong answers and
  74.35% of LoCoMo wrong answers are not verbatim in any ingested unit. LoCoMo multi-hop (0.2482
  stored), open-domain (0.1458) and LongMemEval temporal-reasoning (0.3083) are write/synthesis
  problems: a reranker cannot reach a string that was never written.
- **Empty packs are not a budget artefact.** 144 of 500 LongMemEval-S packs (0.2880) contain no unit
  at all, while only 10.2% of its packs reach 95% of the character budget. The session arm's miss is
  a ranking/threshold miss rather than a capacity cliff; LoCoMo is different: 50.97% of packs are at
  the budget ceiling.
- **Retrieved evidence is used where it is retrieved, except multi-session.** Accuracy is 0.6667 on
  retrieved rows against 0.0165 on stored-but-missed rows in LongMemEval-S, and 0.8713 against 0.2222
  in LoCoMo. The exception is LongMemEval-S multi-session, where retrieved accuracy is 0.1212, below
  the 0.2063 of rows whose answer was never stored: the same use inversion R385 reported, now localised
  to the retrieved bucket.
- **The gate's identity is exact on both lanes:** `available === retrieved` (138 and 536). The lexical
  oracle over the rendered pack and the gold-bearing unit-id check agree row for row, so the split is
  not an artefact of two different match rules.

## R387 - Pack fit: the empty pack was a rendering rule, not a ranking miss

R386 reported 144 of 500 LongMemEval-S packs rendered empty (0.2880) and read it as a ranking or
threshold miss. R387 found the cause in the renderer. `renderPackHits` walked the four hits best
first and stopped at the first line that would exceed the character budget. A session-granularity
chunk joins a session's turns verbatim and is routinely longer than the 16,000-character budget, so
when the top-ranked chunk was oversized the loop broke before admitting any line: the store had four
hits and the prompt said there was no memory.

The rule now skips an oversized hit **only while the pack is empty** and admits the first hit that
fits as the head; after the head the stop rule is unchanged, so a pack still never trades its best
evidence for weaker later memories. The zero-call pack-fit gate replays the lexical counterpart of
the R384 arm (`cortex-notes-session-stem-time`: session granularity, limit 4, 16,000 chars, time
normalisation) over the official full fixture and renders both packs from the same hits.

| rule | empty packs | non-empty | units in packs | gold in pack | availability |
| --- | ---: | ---: | ---: | ---: | ---: |
| break at first overflow (pre-R387) | 136 (0.272) | 364 | 383 | 138 | 0.276 |
| skip an oversized head, then stop (R387) | 9 (0.018) | 491 | 518 | 156 | 0.312 |

- **127 of 136 empty packs are recovered** and **18 rows gain the gold string** (availability +3.60pp
  on the lexical arm), with no row losing the gold string and no pack breaching the budget. Max head
  skips is 4, the arm's hit limit: 9 tasks have all four hits oversized and stay empty.
- By question type, `single-session-preference` 12 -> 0 empty, `single-session-user` 21 -> 0,
  `multi-session` 38 -> 4, `temporal-reasoning` 48 -> 4, `knowledge-update` 17 -> 1, and
  `single-session-assistant` stays at 0. Gold-in-pack rises most in knowledge-update (22 -> 26) and
  multi-session (33 -> 40).
- The lexical arm reproduces the R384 hybrid record closely on the old rule: 136 empty packs against
  144 and exactly 138 gold-in-pack rows, so the probe measures the rule rather than a new treatment.
- **Honest boundary.** This is a prompt-content change: the extra lines may help or add noise, and
  the accuracy effect can only be measured by a paid dispatch on the same tasks. The gate reports
  gold-in-pack (a lexical oracle and a floor), not accuracy. The probe runs the lexical arm with a
  fresh store per task, not the shared-store hybrid ranking of R384.

## R388 - Evidence coverage: the pack held the answer string, not the evidence

R386's retrieved bucket was defined by the lexical oracle: the gold answer string appears somewhere
in the rendered pack. On LongMemEval-S that bucket scores 0.6667 overall and 0.1212 on its
multi-session stratum, below the 0.2063 of rows whose answer was never stored at all. R388 replays
both R384 full records against the official fixtures and asks a different question: does the pack
carry every session (LongMemEval-S `answer_session_ids`) or turn (LoCoMo `evidence`) the answer
annotates? Every ingestion unit of the R384 arm is mapped back to its session or turn and each
answerable row is split into `complete`, `partial` and `none` evidence.

| lane | n | complete | partial | none | acc complete | acc partial | acc none | headroom |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | 500 | 112 (0.224) | 201 (0.402) | 187 (0.374) | 0.9643 | 0.2438 | 0.0695 | 62.43pp |
| LoCoMo (answerable) | 1,540 | 1,054 (0.6844) | 196 (0.1273) | 290 (0.1883) | 0.7353 | 0.3673 | 0.1448 | 15.80pp |

- **Evidence completeness dominates accuracy, not the gold string.** When the pack carries every
  annotated gold unit, accuracy is 0.9643 on LongMemEval-S and 0.7353 on LoCoMo. Partial evidence
  drops to 0.2438 and 0.3673; no evidence sits at 0.0695 and 0.1448. The `retrieved` rows that
  score well are overwhelmingly the single-evidence ones: on LongMemEval-S 69 of 70 single-evidence
  retrieved rows are correct (0.9857) against 23 of 68 multi-evidence retrieved rows (0.3382).
- **The multi-session inversion is a pack-composition failure.** LongMemEval-S multi-session
  annotates 2-5 evidence sessions per question; the session arm admits one 16,000-character session
  chunk per pack, so 132 of 133 multi-session questions have incomplete evidence (complete share
  0.0075) and retrieved accuracy is 0.1212. Knowledge-update is the same shape: 0 of 78 rows have
  complete evidence. The pack shows one session, the model extrapolates the count, and it is wrong;
  showing it less memory would not help, and showing it only the gold string never was the point.
- **LoCoMo's multi-hop and open-domain gap is the same lever, weaker.** Complete evidence covers
  86.44% of single-hop questions and 22.0% of multi-hop questions (28 of 96 open-domain). Among
  retrieved LoCoMo rows, complete evidence is 488 rows at 0.9037 and incomplete evidence is 48 rows
  at 0.5417.
- **The lexical oracle over-credits short answers.** Retrieved LongMemEval-S rows whose normalised
  gold is at most two characters score 0.3023 (43 rows) against 0.8316 for longer gold (95 rows);
  LoCoMo is 0.6667 (9 rows) against 0.8748 (527 rows). A one-digit answer matches any session that
  contains the token, so the R386 retrieved count is an upper bound on evidence retrieval.
- **What this implies for the next lever.** The highest-yield zero-cost target is the memory unit:
  session chunks are too coarse for multi-session aggregation, and the budget cannot hold two of
  them. A turn-level or sub-session write (summary per session, or evidence-sized units) with a
  larger effective unit count is the candidate; the paid R388 paired run measures the first-fit
  renderer effect separately and is reported below.
- **Gate.** `memory-evidence-coverage-gate` is a zero-call gate: 15 tests, 100/100/100/100 module
  coverage, 18 falsifiable verdicts, `--check` recomputes the record byte for byte, `host-arms.yml`
  greps the metric, both lane lines and `replicationVerified: true`. No model, embedding or network
  call is made; every count recomputes from the committed R384 records and official full fixtures.

### R388 paid validation - the fixed renderer on the first 45 LongMemEval-S tasks

The first-fit rule was validated zero-call on packs (R387); R388 bought the accuracy effect with a
paired dispatch. The first 45 LongMemEval-S tasks were re-run on the R384 arm
(`cortex-notes-session-stem-time-hybrid`, memory-only, judge on) with the fixed renderer, so each
task pairs against its own old prompt and answer in the R384 full record. The run completed 45 of 45
tasks (`stop: completed`, ceilings respected) for an LLM bill of CNY 0.2131 and an embedding bill of
CNY 2.9315 (8,629 inputs, 5,863,009 tokens).

| paired reading | old renderer (R384) | first-fit (R388) |
| --- | ---: | ---: |
| tasks | 45 | 45 |
| judge-correct | 14 (0.3111) | 15 (0.3333) |
| empty packs | 12 | 1 |
| prompt changed | - | 11 (all were old empty packs) |
| changed-pack correct | 1 of 11 | 2 of 11 |
| unchanged tasks (identical prompt hash) | 13 of 34 | 13 of 34 |

- **Direction.** One task gained and none lost: `06db6396` (knowledge-update, gold `5`) had an empty
  pack under the old rule and answered "not enough information"; with the first-fit head it answered
  `5` correctly. The other 11 recovered packs did not change correctness, and the 34 tasks whose
  prompt hash did not change had identical correctness (13 of 34). The paired change is +1/45
  (+2.2pp), exact McNemar p = 1.0: a directional mechanism reading at n=45, not a significant gain.
- **One old empty pack stays empty**: `10d9b85a`, whose four hits are all longer than the 16,000
  character budget (the R387 gate's `headSkipMax` case).
- **Every changed prompt admitted exactly one memory line** (one original session chunk, 7,333 to
  15,906 characters) inside the same budget; no pack breached it.
- **Band caveat.** R384 ran at 04:00 UTC off-peak; this dispatch ran around 09:16 UTC, inside the
  rate card's peak band, so its LLM bill is about 3x the off-peak rate for the same work (CNY 0.2131
  for 90 calls against CNY 0.0744 for the old 45 answers off-peak). Embedding is flat-rate.
- **Honest boundary.** n=45 is 9% of the split and the change is one task; the 11 recovered packs are
  not enough to estimate a small accuracy effect. The record is a paired harness reading, not a
  leaderboard cell, and the old answers come from a different day, so answer-side variance is not
  controlled beyond the 34 identical prompts (which were identical in correctness).

## R389 - The write unit: sub-session windows let one pack carry the evidence

R388 showed the pack that carries every annotated gold unit answers at 0.9643 (LongMemEval-S) and
0.7353 (LoCoMo), and that a LongMemEval-S session arm was complete for 1 of 133 multi-session
questions because one 16,000-character session chunk drains the budget. R389 holds retrieval and the
pack budget fixed — top 16 hits, 16,000 characters, Porter stemming, relative-time normalisation —
and moves only the write unit: `turn` (one memory per transcript turn), `session` (one per session)
and `window` (consecutive turns of one session packed into a 1,600-character unit, never splitting a
turn or crossing a session). Every design is replayed through the same cortex store over the
official full fixtures, so each row pairs the three designs on one task.

| lane | design | mean units | mean chars | evidence recall | complete | gold in pack |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S (500) | turn | 12.03 | 14,473 | 0.8945 | 0.852 | 0.444 |
| | session | 1.06 | 12,307 | 0.3618 | 0.226 | 0.316 |
| | window | 10.48 | 14,843 | 0.8892 | 0.844 | 0.452 |
| LoCoMo (1,540 answerable) | turn | 16.00 | 3,191 | 0.5697 | 0.6084 | 0.313 |
| | session | 3.37 | 13,694 | 0.6989 | 0.7487 | 0.3708 |
| | window | 10.74 | 15,212 | 0.7885 | 0.8143 | 0.3935 |

- **The session unit is a budget-capacity failure, not a ranking failure.** The cheapest session
  chunk selection that carries every annotated gold session fits the 16,000-character budget on
  only 122 of 500 LongMemEval-S tasks (0.244), while the cheapest window selection fits on all 500.
  The measured packs follow: evidence recall rises from 0.3618 to 0.8892, complete packs from 0.226
  to 0.844 and gold-in-pack from 0.316 to 0.452. Multi-session moves from complete 0.0075 to 0.6917
  and knowledge-update from 0 to 0.9744.
- **LoCoMo annotates exact evidence turns, and there the window unit beats both neighbours.** Recall
  is 0.7885 against 0.6989 (session) and 0.5697 (turn); complete packs 0.8143 against 0.7487 and
  0.6084; gold in pack 0.3935 against 0.3708 and 0.3130. Every LoCoMo stratum improves on the
  session unit, including multi-hop (complete 0.2447 to 0.4220) and open-domain (0.3750 to 0.4479).
  A turn unit wastes the top-16 hit limit on short turns (mean 3,191 characters packed); a session
  unit wastes the budget on one session; a 1,600-character window keeps turn-level precision with
  enough context to be useful and lets five to ten units from several sessions into one pack.
- **On LongMemEval-S the turn and window units tie within half a point on recall** (0.8945 vs
  0.8892), and the window unit carries slightly more gold in pack (0.452 vs 0.444). The LongMemEval
  annotation is session-level, so a pack that holds *any* unit of a gold session is counted as
  representing it; that over-credits both turn and window rows and is why the LoCoMo turn-level
  recall is the sharper reading. The session row is not affected by that leniency: its one unit per
  session is the whole session.
- **No empty packs and no budget breach.** With the R387 first-fit head rule, all 2,486 tasks render
  at least one line and every window pack stays at or below 16,000 characters (mean 14,843 on
  LongMemEval-S, 15,212 on LoCoMo); the window pack fills the budget far better than the session
  pack on LongMemEval-S (12,307) and packs ten times the units (10.48 vs 1.06).
- **Gate and candidate arm.** `memory-unit-budget-gate` is a zero-call gate: 17 tests, module
  coverage 100/100/100/100, 19 falsifiable verdicts, `--check` recomputes the record byte for byte,
  `host-arms.yml` greps the metric, both lane lines, both window lines and the verdict. The module
  also adds the lexical candidate arm `cortex-notes-window-stem-time` (limit 16, 16,000 characters,
  1,600-character window, stemming and time normalisation, notes-only); lane defaults are unchanged
  until a paired paid dispatch measures the accuracy effect. No model, embedding or network call is
  made by the gate.

## R390 - Paired validation: the 1,600-character window arm answers 79 of 100 against 37 for session

R389 measured the write unit zero-call: at a fixed top-16 hit limit and 16,000-character budget the
1,600-character window unit carries every gold session on LongMemEval-S while the session unit fits
on 122 of 500. R390 bought the accuracy effect with two lexical dispatches over the same first 100
LongMemEval-S tasks (runs `51309378941` and `51309390466`, `deepseek-flash`, judge on, full
fixture) so each task pairs the session default against the window arm on the same question, model
and judge. Neither arm calls an embedder.

| paired reading | session (`cortex-notes-session-stem-time`) | window (`cortex-notes-window-stem-time`) |
| --- | ---: | ---: |
| tasks | 100 | 100 |
| judge-correct | 37 (0.37) | 79 (0.79) |
| deterministic correct | 27 | 59 |
| mean pack units | 1.06 | 10.37 |
| mean pack characters | 12,307 | 14,810 |
| empty packs | 2 | 0 |
| LLM calls | 200 | 200 |
| prompt tokens | 316,412 | 368,388 |
| completion tokens | 24,810 | 35,048 |
| LLM bill (CNY) | 0.2167 | 0.5479 |
| embedding bill | 0 | 0 |

- **Paired change.** 43 tasks gained and 1 lost (`07741c45`); 36 stayed correct and 20 stayed wrong.
  The paired difference is +42/100 (+42pp), exact McNemar p = 5.1e-12. By stratum: knowledge-update
  8 -> 19 of 22, multi-session 2 -> 15 of 26, single-session-user 11 -> 17 of 17,
  temporal-reasoning 2 -> 9 of 10, single-session-preference 2 -> 7 of 13; single-session-assistant
  was already 12 of 12. Both arms completed with all four ceiling verdicts true and no parse
  failures.
- **Cost.** The pair cost CNY 0.7646 in LLM calls with no embedding calls. The window arm's pack is
  larger by 2,503 characters on average (14,810 vs 12,307) and packs 10.37 units against 1.06; the
  window arm's prompt bill is about 2.5x the session arm's (CNY 0.5479 vs 0.2167), mostly because
  the session prompts were cached (219,511 cached of 316,412 prompt tokens against 1,152 cached of
  368,388), still well under one cent per question at peak.
- **Mechanism vs outcome.** R389 predicted the direction from the budget-capacity ceiling and the
  R388 evidence-coverage split (complete packs answer at 0.9643): the window arm fits roughly ten
  evidence windows in the budget where the session arm fits one session. The paid pair confirms the
  outcome at 100 tasks; the zero-call gates and the paid records agree on the same mechanism.
- **Default adoption.** `eval/manifests/memory-lane-defaults.json` and `MEMORY_LANE_DEFAULTS` now
  name `cortex-notes-window-stem-time` as the LongMemEval-S default (previous:
  `cortex-notes-session-stem-time`), so a dispatch with `memory_layer: auto` runs the measured window
  arm. LoCoMo's default is unchanged; its turn-level `concise` arm awaits a paired dispatch on that
  lane, though R389 shows the same direction on exact evidence turns (0.7885 vs 0.6989).
- **Binding and boundary.** `memory-lane-window-pair.test.ts` pins both records to these numbers,
  the spend and the pack composition. The reading is 100 of 500 LongMemEval-S tasks (the first 100
  in canonical order), not a full-split cell; the full split's only paid record is the R384 hybrid
  session arm (0.3400), so a full-split window or hybrid contrast is the next paid step. No official
  leaderboard submission is implied.

## R391 - LoCoMo window-unit paired validation and the full-split LongMemEval-S window record

R390 promoted the 1,600-character window arm to the LongMemEval-S default on a 100-task paired
dispatch, and R389's zero-call gate pointed the same way on LoCoMo (evidence recall 0.7885 for
window against 0.5697 for turn; complete 0.8143 against 0.6084). R391 bought the two readings still
missing: a paired LoCoMo dispatch of the turn concise default against the window concise candidate
on the same first 100 tasks, and a full-split LongMemEval-S dispatch of the promoted window default.
Both are lexical arms with no embedder.

| paired LoCoMo reading | turn (`cortex-notes-stem-window-concise-time`) | window (`cortex-notes-window-stem-concise-time`) |
| --- | ---: | ---: |
| tasks | 100 | 100 |
| correct (token F1 >= 0.5) | 49 (0.49) | 58 (0.58) |
| mean token F1 | 0.4727 | 0.5650 |
| mean pack units | 17.93 | 11.01 |
| mean pack characters | 3,818 | 15,216 |
| empty packs | 0 | 0 |
| LLM calls | 100 | 100 |
| prompt tokens | 118,941 | 445,445 |
| cached tokens | 25,088 | 20,096 |
| completion tokens | 22,363 | 21,036 |
| LLM bill (CNY) | 0.1987 | 0.5508 |
| embedding bill | 0 | 0 |

- **Paired change.** 11 tasks gained and 2 lost (`conv-26:q23`, `conv-26:q85`); 47 stayed correct
  and 40 stayed wrong. The paired difference is +9/100 (+9pp), exact McNemar p = 0.0225; mean
  token F1 rises 0.4727 -> 0.5650 with 23 metric gains and 6 losses. Both arms completed with all
  four ceiling verdicts true.
- **Cost.** The LoCoMo pair cost CNY 0.7495 in LLM calls with no embedding calls. The window arm's
  prompt is 3.7x the turn arm's because the wider 16,000-character budget admits ~4x the pack text,
  still CNY 0.0055 per question.

| full-split LongMemEval-S reading | R384 hybrid session (`cortex-notes-session-stem-time-hybrid`) | R391 window default (`cortex-notes-window-stem-time`) |
| --- | ---: | ---: |
| tasks | 500 | 500 |
| judge-correct | 170 (0.3400) | 386 (0.7720) |
| deterministic correct | 142 (0.2840) | 294 (0.5880) |
| mean pack units | 0.75 | 10.46 |
| mean pack characters | 8,709 | 14,814 |
| empty packs | 144 | 0 |
| LLM calls | 1,000 | 999 |
| prompt tokens | 1,172,126 | 1,855,850 |
| completion tokens | 134,702 | 183,003 |
| LLM bill (CNY) | 0.8014 | 2.4588 |
| embedding bill (CNY) | 32.6643 | 0 |

- **Full split.** The R391 record runs all 500 LongMemEval-S tasks on the default lexical window
  arm with the judge on: judge accuracy 0.7720 (386/500) and deterministic 0.5880 (294/500), one
  parse failure, all four ceiling verdicts true, 999 calls and CNY 2.4588 of LLM spend with no
  embedding bill. The only earlier full-split record is R384's hybrid session arm at 0.3400 with
  CNY 32.6643 of embedding spend. The R384 record predates the R387 first-fit head rule (144 empty
  packs); R391 renders a non-empty pack for every task and holds every pack at or below 16,000
  characters.
- **Mechanism vs outcome.** R389's capacity ceiling predicted that the session unit fits every
  gold session on only 122 of 500 tasks while the window unit fits on 500; the full split moves
  judge accuracy by +43.2pp with the embedding bill removed. The paid pair narrows the reading to
  the R384 hybrid comparison, which is not a same-run pair: the two records differ in model arm
  (lexical window against hybrid session) and in harness fix generations.
- **Default adoption.** `eval/manifests/memory-lane-defaults.json` and `MEMORY_LANE_DEFAULTS` now
  resolve the LoCoMo default to `cortex-notes-window-stem-concise-time` (previous:
  `cortex-notes-stem-window-concise-time`), and `fullSplit['longmemeval-s']` records the R391 full
  split with `promoted: true` because its measured arm is the lane default.
- **Binding and boundary.** `memory-lane-r391-records.test.ts` pins both LoCoMo records, the pairs,
  the metric means, the spend and the pack composition, and the full-split record's totals and
  pack shape. The LoCoMo pair is the first 100 tasks of the full split, which are all questions of
  conversation `conv-26`, not a cross-conversation sample and not a full-split cell. No official
  leaderboard submission is implied.

## R392 - Cross-conversation LoCoMo pairing, the lexical prefilter gate, and the full-split LoCoMo window record

R391 paired the turn and window arms on the first 100 LoCoMo tasks, all of which belong to one
conversation (`conv-26`), so the evidence that the 1,600-character window unit helps was confined
to a single dialogue. R392 adds a selection mechanism to the dispatch (`offset` and `stride`, with
records that write those fields only when non-default and replay them) and spends two dispatches
across the other nine conversations: `offset=199`, `stride=18`, `limit=100`, giving conv-30 6,
conv-41 11, conv-42 14, conv-43 14, conv-44 9, conv-47 10, conv-48 14, conv-49 10 and conv-50 12
tasks. Both arms are the lexical defaults with no embedder.

| cross-conversation LoCoMo pair (9 conversations, 100 tasks) | turn (`cortex-notes-stem-window-concise-time`) | window (`cortex-notes-window-stem-concise-time`) |
| --- | ---: | ---: |
| correct (token F1 >= 0.5) | 57 (0.57) | 61 (0.61) |
| mean token F1 | 0.532 | 0.560 |
| parsed / parse failures | 99 / 1 | 100 / 0 |
| mean pack ids | 19.35 | 10.68 |
| mean pack characters | 3,682 | 15,185 |
| empty packs | 0 | 0 |
| LLM calls | 100 | 100 |
| prompt tokens (cached) | 118,778 (20,480) | 458,032 (9,088) |
| completion tokens | 33,923 | 31,112 |
| LLM bill (CNY) | 0.2534 | 0.6192 |

- **Paired change.** 10 tasks gained and 6 lost (`conv-41:q75`, `conv-41:q165`, `conv-44:q46`,
  `conv-44:q136`, `conv-48:q166`, `conv-50:q37`); 51 stayed correct and 33 stayed wrong. The
  paired difference is +4pp with exact McNemar p = 0.4545, not significant at 0.05. Per conversation
  the window arm wins conv-30/43/47/49, the turn arm wins conv-41/44/50, and conv-42/48 tie. Both
  arms completed with all four ceiling verdicts true and spent CNY 0.8726 in total, with no
  embedding.
- **Reading.** The direction is the same as the +9pp single-conversation result, but the effect is
  smaller and not significant when the sample spans nine conversations: the window-unit advantage
  is positive on cross-conversation material and depends on the conversation mix.

The second zero-call stage is the lexical prefilter gate (`memory-lexical-prefilter-gate`): for
each task it ingests the 1,600-character window units into the cortex `EmbeddedMemory` store and
issues the real lexical search (`limit=k`, `stemming: true`) at k in 4, 8, 16, 32, asking whether
the annotated gold evidence refs land in the top-k chunks. It reports recall of gold refs, complete
packs, hits and candidate characters against the whole pool. No model, embedding or network call is
made; the committed fixture (sha256 `ef4ee81b...`, 2,007,365 bytes) and record
(`eval/results/poc-memory-lexical-prefilter-r392.json`) are recomputed byte for byte by `--check`.

| lane | k | evidence recall | complete | mean hits | mean candidate chars | share of pool chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| longmemeval-s | 4 | 0.7648 | 350 (0.7000) | 4.0000 | 5,253 | 0.0103 |
| longmemeval-s | 8 | 0.8639 | 408 (0.8160) | 7.9920 | 11,600 | 0.0226 |
| longmemeval-s | 16 | 0.9241 | 443 (0.8860) | 15.9300 | 24,522 | 0.0479 |
| longmemeval-s | 32 | 0.9652 | 472 (0.9440) | 31.6100 | 49,629 | 0.0969 |
| locomo10 | 4 | 0.7020 | 1515 (0.7644) | 4.0000 | 5,721 | 0.0520 |
| locomo10 | 8 | 0.7829 | 1636 (0.8254) | 8.0000 | 11,391 | 0.1036 |
| locomo10 | 16 | 0.8504 | 1733 (0.8744) | 15.9919 | 22,592 | 0.2054 |
| locomo10 | 32 | 0.9115 | 1813 (0.9147) | 31.9198 | 44,529 | 0.4049 |

- **Pool shape.** LongMemEval-S: 500 tasks, 948 annotated refs, 383.662 chunks per task, full pool
  coverage 1; LoCoMo: 1,986 tasks (1,982 applicable), 2,815 refs, 85.6047 chunks per task, full
  pool coverage 0.9968 (25 refs across 9 tasks are not in any window). All seven verdicts
  (`coverageNonDecreasing`, `completeNonDecreasing`, `charShareNonDecreasing`, `hitsBounded`,
  `charsBounded`, `fullPoolCoverageAboveNinetyNine`, `replicationVerified`) are true.
- **Cost lever.** At k=4 the shortlist keeps 76.5% of LongMemEval-S and
  70.2% of LoCoMo gold recall while rendering only
  1.0% and 5.2% of the pool's
  characters; k=16 reaches 92.4% / 85.0%
  at 4.8% / 20.5%. This is the upper
  bound of a lexical prefilter for embedding cost (R384 spent CNY 32.6643 on LongMemEval-S
  embeddings and R388 CNY 2.9315 on 45 hybrid tasks), not yet a re-rank accuracy reading.

- **Full-split LoCoMo record.** The default lexical window concise arm (`cortex-notes-window-stem-concise-time`) answers
  1,047 of 1,986 tasks (0.5272) with mean token F1 0.4971,
  7 parse failures, 1,987 LLM calls, prompt 9,098,840
  (cached 2,196,201), completion 551,796, CNY 9.8863 and no
  embedding; mean pack 10.72 ids / 15,213 characters, 0 empty packs. The
  earlier full-split record is R384's hybrid window concise arm at 0.4773 accuracy and 0.4517 F1
  with CNY 3.7015 of LLM calls plus CNY 0.2052 of embeddings; that contrast is not a same-run pair.
  The manifest now binds `fullSplit['locomo10']` to this record with `promoted: true`, pinned by
  `memory-lane-r392-full-locomo.test.ts`; the first
  attempt (run `51339791712`, concurrency 8) was terminated in the dispatch step after about 3.5
  minutes without a record, and the re-dispatch (run `51341728177`, concurrency 4, deadline 280)
  completed.


## R393 - Memory time polarity and conflict-key reversal (zero-call gate)

LongMemEval-S `knowledge-update` merges two questions: what is true now after a revision and what
was true earlier. R393 adds `memory-time-polarity-gate`, which splits the 78 knowledge-update tasks
of the committed R391 (window) and R384 (hybrid) full-split records by temporal frame, discovers
temporal twin pairs (the same subject asked at both poles), and replays four read policies against
the real gold values. No model, embedding or network call is made.

| knowledge-update reading | window (R391) | hybrid (R384) |
| --- | ---: | ---: |
| accurate (n=78) | 67 (0.8590) | 24 (0.3077) |
| past frame (n=13) | 10 (0.7692) | 1 (0.0769) |
| current frame (n=65) | 57 (0.8769) | 23 (0.3538) |
| normalised gold in pack (lexical floor) | 62 (0.7949) | 24 (0.3077) |
| twin observations / correct / reversed | 4 / 2 / 1 | 4 / 1 / 1 |
| reversed with gold in pack | 0 | 0 |

- **Twin pairs.** Two pairs pass the frame-stripped token Jaccard threshold of 0.8 after dropping
  `_abs` abstention variants: `e66b632c` (past, "27 minutes and 45 seconds") with `6a1eabeb`
  (current, "25 minutes and 50 seconds (or 25:50)") at 0.8333, and `07741c44` (past, "under my
  bed") with `07741c45` (current, "in a shoe rack in my closet") at 1.0.
- **Reversals.** Of eight twin observations, two wrong answers reproduce the opposite pole's gold:
  window `07741c45` answers the current question with "under your bed", and hybrid `07741c44`
  answers the past question with "in a shoe rack in your closet". In both cases the gold value
  was absent from the pack, so the failure is retrieval-bound polarity mismatch rather than a
  reader refusing evidence.
- **Policy replay.** Over the four twin queries with real gold values, `polarityAware` scores 4/4,
  `conflictKeyReversal` (newest value) 2/4, `verbatimReplay` (oldest value) 2/4 and `noMemory` 0/4;
  each retrieval policy returns a non-gold value on the two queries of the opposite pole.
- **Verdicts.** Seven checks plus `replicationVerified` are true: polarity-aware matches the
  oracle, conflict-key reversal loses the past pole, verbatim replay loses the current pole, no
  memory fails, window beats hybrid on knowledge-update, a reversal is observed, and reversals are
  retrieval-bound.

Related work read alongside this gate: CoMMA (conflict-aware read-time control, AACL 2026 Long;
write-time overwrite over-abstains 16.0% against 4.0% for conflict-aware control on a 50-example
LongMemEval conflict slice), Continuum (bi-temporal store: 100% on scripted knowledge-update and
as-of queries against 38% for append-only; real Mem0 SDK 72% latest-value and 27% point-in-time),
MemStrata (cosine AUROC 0.59 for stale versus duplicate facts), Mem0's 2026 ADD-only algorithm
(returns `created_at` on every memory for downstream time-aware resolution), and Zep/Graphiti's
bi-temporal edge invalidation. The replay is a mechanism demonstration, not a replication of these
works; paper figures stay in the reference text. Honest boundary: two twin pairs is a small
sample, the gold-in-pack oracle undercounts paraphrases, the two records are from different arms
and rounds rather than a paired ablation, and the gate does not claim a leaderboard position.


## R394 - Prefiltered semantic arm: lexical top-32 shortlist before embedding

The R392 lexical-prefilter gate measured a top-32 stemmed BM25 shortlist at 0.9652 evidence
recall for 9.69% of the pool's characters. R394 turns that shortlist into a runnable product arm,
`cortex-notes-window-stem-time-hybrid-pre32`: the LongMemEval-S window default plus cosine at
weight 0.5 over only the shortlisted chunks. `openCortexLaneArm` ingests the task's window units
into an in-memory lexical store, asks that store for its stemmed top-k, and writes only those
chunks into the embedded cortex journal; the pack renderer, budgets and limitations are the
window arm's.

On the official 500-task LongMemEval-S split (deepseek-flash, judge on), the paired dispatch read:

| Arm | Correct | Accuracy | LLM CNY | Embedding tokens / CNY | Total CNY |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default lexical window (R391) | 386/500 | 0.7720 | 2.4588 | 0 / 0 | 2.4588 |
| Prefiltered hybrid window (R394) | 396/500 | 0.7920 | 2.4725 | 6,216,709 / 3.1084 | 5.5809 |
| Dense-pool session hybrid reference (R384) | 170/500 | 0.3400 | 0.8014 | 65,328,683 / 32.6643 | 33.4657 |

The paired table is 374 both-correct, 12 baseline-only, 22 treatment-only and 92 both-wrong:
+2.00pp, exact McNemar p = 0.1214, so the default remains the lexical window arm. Embedding
spend fell 10.5084x against the dense-pool reference (CNY 29.5559 saved; total cost 83.32%
lower), and the R392 projection (65,328,683 x 0.0969 = 6,330,349 tokens) landed within 1.80% of
the measured 6,216,709 tokens, which is what lets a zero-call character-share measurement price
a semantic run before it is bought.

The zero-call `memory-prefilter-arm-gate` recomputes every reading: 500 paired rows, per-arm
accuracy and pack composition, the two-by-two table, projection and saving multiples, and nine
verdicts. `pairedDeltaSignificant` is false and is reported as such; `replicationVerified` holds
the three structural checks (rows aligned, counts consistent, spend consistent). Limits: the
dense reference uses a different granularity and round, accuracy is a harness/judge mechanism
reading rather than a leaderboard cell, and the shortlist cannot be recovered by cosine.


## R395 - The read-side polarity arm on the full split, and its paired gate

R393 measured that temporal twins reverse when the read side has no frame; R395 makes the read
side act on that as a product policy. `memory/polarity-read.ts` classifies the question's frame
(`past` on `initial`/`previously`/`before`/`used to`/`earlier`/...), parses dated lines in both
committed formats, selects up to three dated lines sharing a content word with the question,
orders them latest-first for a current question and earliest-first for a past one, and prepends a
`Time frame: ... prefer the later/earlier one.` sentence. The new preset
`cortex-notes-window-stem-time-polarity` keeps the LongMemEval-S window default and turns this on
only at read time; ingestion, retrieval and the retrieved rows are unchanged.

The zero-call `memory-polarity-read-gate` replayed the policy over the 78 knowledge-update tasks
of the R391 full record (816 dated lines, 78 frames injected, gold in pack on 62): gold rank
top-1 26 -> 36, top-3 50 -> 54, MRR 0.4934 -> 0.5852; 26 tasks improve and 13 worsen (past
n=13: top-1 3 -> 5, MRR 0.3462 -> 0.4423; current n=65: top-1 23 -> 31, top-3 43 -> 48, MRR
0.5229 -> 0.6138).

The paid full-split dispatch (run 51386947231, deepseek-flash, judge on, same 500-task fixture
sha256 `fbad039f...`, ceiling 1,500 calls / CNY 8) then read:

| Arm | Correct | Accuracy | Deterministic | LLM CNY | Embedding CNY | Total CNY |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default lexical window (R391) | 386/500 | 0.7720 | 0.5880 | 2.4588 | 0 | 2.4588 |
| Read-side polarity window (R395) | 401/500 | 0.8020 | 0.5920 | 2.8649 | 0 | 2.8649 |

The paired table is 380 both-correct, 6 baseline-only, 21 treatment-only and 93 both-wrong:
+3.00pp, exact McNemar p = 0.0059; on the 78 knowledge-update tasks 73/78 (0.9359) against 67/78
(0.8590), +7.69pp, 7 gained and 1 lost, p = 0.0703. Treatment used 998 calls, 1,873,240 prompt
tokens, 7,673 cached tokens and 196,749 completion tokens against 999 calls, 1,855,850 prompt
tokens, 317,309 cached tokens and 183,003 completion tokens. The recorded CNY 0.4061 (+16.5%) gap
is a warm-cache carry-over, not an arm cost: R391 repeated the prompts of the R390 100-task
window-unit dispatch on the same fixture head (84 of 100 prompt hashes match; 302,461 of the
317,309 cached tokens sit in the first 100 tasks). Pricing every cached prompt token at the miss
rate gives cold CNY 2.7946 for R391 against 2.8730 for R395 (+2.8%), with prompt tokens +0.94%
and completion tokens +7.51%. Because the paired delta is significant on the full split,
`memory-lane-defaults.json`
promotes `longmemeval-s` to `cortex-notes-window-stem-time-polarity` (provenance R395,
full-split binding R395) and the constant and test follow the manifest.

The zero-call `memory-polarity-arm-gate` recomputes every row from the R391 and R395 records and
the R393 stratum fixture; its verdicts are all true except `stratumDeltaSignificant` (the n=78
stratum alone is under-powered, reported honestly). Limits: read side only, three head lines,
dated lines only, judge accuracy drives the headline (deterministic +0.4pp), and the cache cost
of the head frame is unmitigated.

## R396 - Prefilter projection: no paid prefilter is worth buying

`memory-prefilter-projection-gate` prices the prefiltered semantic options from the committed
R392 lexical gate, R394 arm gate/record, R391 window record and R384/R392 LoCoMo records with no
model call. On LongMemEval-S at K=16 the R394 arm's planned cheaper tier projects to 3,073,069
embedding tokens = CNY 1.5366 and total CNY 4.0091 against the paid CNY 5.5809: saving CNY 1.5718
(28.16%) for a 4.11pp coverage loss, but the accuracy gain is not significant (p = 0.1214), so
`cheaperTierWorthPaying` is false. On LoCoMo the lexical default trails the R384 hybrid by
4.99pp and the largest prefilter saving at K=4 is CNY 0.1945 = 4.98% of the CNY 3.9067 full-pool
total, below the 5% threshold; K = 4/8/16/32 project CNY 0.0107/0.0213/0.0421/0.0831 of
embedding and total CNY 3.7122/3.7228/3.7436/3.7846 (`paidPrefilterJustified = false`,
`rateMatchesBilling = true`). The conclusion is a measured "do not buy": the product keeps the
lexical defaults and a semantic prefilter remains an optional arm.

## R397 - Polarity placement ablation: frame alone against frame plus ordering

R395 changed two things at once: a frame line above the pack and up to three dated notes moved to
the front. R397 adds the tail placement (`polarityAppendPack`), which appends the same frame below
the notes and leaves their order alone, and dispatches the full LongMemEval-S split for it. The
three-arm contrast separates the halves.

| Arm | Correct | Accuracy | LLM CNY recorded | Cold CNY | Cached tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default lexical window (R391) | 386/500 | 0.7720 | 2.4588 | 2.7946 | 317,309 |
| Tail frame, order unchanged (R397) | 394/500 | 0.7880 | 1.1318 | 2.8428 | 1,616,633 |
| Head frame plus ordering (R395) | 401/500 | 0.8020 | 2.8649 | 2.8730 | 7,673 |

The tail frame alone answers 394/500 against 386/500 (+1.60pp, 19 gained and 11 lost, exact
McNemar p = 0.2005); the head arm answers 401/500 against the tail arm's 394/500, so the ordering
adds the remaining +1.40pp (7 gained and 14 lost, p = 0.1892) on top of the frame. On the 78
knowledge-update tasks the tail arm is 72/78 = 0.9231 against 67/78 = 0.8590 (+6.41pp, p = 0.1797)
and the head arm is 73/78 = 0.9359 (+7.69pp, p = 0.0703). The frame is the larger half of the
+3.00pp head gain; neither the frame alone nor the ordering alone clears significance at n = 500,
and the head arm stays the default.

The recorded CNY 0.4061 R395 cost gap is re-attributed by the placement gate: R391 repeats 84 of
the first 100 prompts of the R390 100-task window-unit dispatch (276,093 of its 317,309 cached
tokens sit on those prompts, 302,461 in the first 100 tasks), so the gap is a warm-cache
carry-over. Cold-adjusted bills are CNY 2.7946 (R391), 2.8730 (head, +2.8%) and 2.8428 (tail,
+1.7%). The tail arm's recorded CNY 1.1318 bill is the reverse carry-over (86.3% of its prompt
tokens were cache hits because its pack prefix is the default arm's), not a price claim.


## R398 - LoCoMo read-side polarity gate: the LongMemEval-S read policy does not transfer

The R395 read-side polarity policy (frame line plus up to three pole-ordered notes at the head)
lifted the LongMemEval-S default from 0.7720 to 0.8020 (+3.00pp, p = 0.0059), and R397 split that
gain into a frame half (+1.60pp) and an ordering half (+1.40pp). The zero-call
`memory-locomo-polarity-gate` replays the same two reads over the 1,542 answerable LoCoMo packs of
the R392 window-arm record (`cortex-notes-window-stem-concise-time`): the head policy moves the
gold-bearing line from top-1 to rank 1 in only 103 rows against 491 before (top-3 610 to 257, MRR
0.3615 to 0.1732, 52 rows improved and 520 worsened), while the tail policy (`polarityAppendPack`,
frame only, order untouched) reproduces the baseline ranks exactly (491 / 610 / 0.3615). All 10
verdicts hold, so LoCoMo ships no polarity read arm and no paid pairing is spent.

The reason is in the LoCoMo pack shape: every concise window line opens with a `[D#:# @ ...]` date
and mentions both speakers, so a content-word overlap with the question is satisfied by a speaker
name, and only 1.36% (21/1,542) of LoCoMo questions carry a past marker. Pole-ordered promotion then
lifts the latest-dated lines above the lexical first hit. Among answerable rows the gold line is
present for 683; per category top-1 falls 14 to 8 (multi-hop), 86 to 22 (temporal), 388 to 70
(single-hop) under the head policy. The next read-side levers are evidence completion for the
multi-hop stratum (132/282 rows carry only part of the annotated evidence; accuracy 0.5207
complete against 0.4015 partial) and refusal on the 446 adversarial rows (0.1323), not another
reorder.


## R399 - LoCoMo adversarial premise gate: support and grounding fail, attribution flips carry signal

The R392 window-arm record scores 0.5272 over all 1,986 LoCoMo questions; its adversarial stratum
(category 5, 446 questions whose true reply is "no information available") is the largest hole at
50/446 = 0.1121 against 997/1,540 = 0.6474 on the answerable rows. The zero-call
`memory-locomo-premise-gate` measures three deterministic features over the very packs and replies
the arm recorded and prices each as an abstain filter (a flagged adversarial row that was wrong
adds one, a flagged answerable row that was right loses one):

| feature | rank AUC (low points at adversarial) | rule at the fixed threshold | flagged | tp / fp | net correct |
| --- | ---: | --- | ---: | ---: | ---: |
| support (question stems found in pack) | 0.5454 | ratio < 0.5 | 12 | 1 / 11 | -1 |
| grounding (reply stems found in pack) | 0.5647 | ratio < 0.5 | 93 | 39 / 54 | -6 |
| attribution (top-overlap turn spoken by the other participant) | 0.7258 | flag | 667 | 306 / 361 | +58 (+2.92pp) |

Support and grounding do not separate the strata: adversarial questions name conversation topics
almost as often as answerable ones (mean support 0.9103 against 0.9273) and replies are short values
whose stems are rarely in the notes either. Attribution is the one feature that tracks the LoCoMo
construction: 306/446 adversarial questions are flagged (68.6%) against 361/1,540 answerable rows
(23.4%), 442 of 446 adversarial questions name exactly one participant and 1,371 of 1,540 answerable
ones do. The net +58 is still small because 361 answerable rows are false positives; the gate keeps
all 12 verdicts true (support and grounding features below 0.6 and 0.65, their rules non-positive,
attribution rule positive yet below five points, flag rate lifting, abstention rare at 50/446,
headroom +19.94pp). Abstaining on attribution alone is therefore not shipped as an arm; the gate
records that 254 of 446 adversarial replies share a token with the official `adversarial_answer`
and that the model already abstains on 50 of them, so the next lever is a premise-check read, not a
threshold.


## R400 - LoCoMo completion gate: the coverage gap is real, local expansion is too noisy

The R392 window-arm record leaves 298 of its 1,986 questions short of their annotated evidence
(167 partial, 131 none; 525 of 2,821 valid references missing, 2 malformed tokens in the official
strings). Accuracy tracks coverage: 0.5724 with all evidence present, 0.3473 on partial and 0.1756
on none, so perfect completion is worth at most +4.51pp overall; 323 of the missing references
(61.5%) sit in the multi-hop category (161 of its 282 questions). The zero-call
`memory-locomo-completion-gate` prices three model-free expansions on the recorded packs:

| expansion | recovered / 525 | questions helped | added turns | added chars | mean chars/question | precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| same-session neighbour turns +/-1 (cap 32) | 52 (9.9%) | 52 | 22,746 | 3,227,264 | 1,625 | 0.23% |
| same-session neighbour turns +/-2 (cap 32) | 77 (14.7%) | 74 | 44,938 | 6,035,195 | 3,039 | 0.17% |
| same-session neighbour turns +/-4 (cap 32) | 91 (17.3%) | 85 | 61,930 | 8,126,694 | 4,092 | 0.15% |
| chronologically adjacent sessions (whole) | 196 (37.3%) | 131 | - | 50,288,089 | 25,321 | - |
| question-term lexical ceiling | 178 (33.9%) | - | - | - | - | - |

Neighbour expansion recovers under a fifth of the missing references while adding over a thousand
characters of mostly unrelated turns to every question (precision 0.15-0.23%); adjacent-session
expansion reaches 37.3% at a mean 25,321 characters per question, and even a perfect question-term
lookup would cover 33.9%. All 12 verdicts hold, so no completion arm is dispatched: the gap calls
for a better first-stage selection, not post-hoc expansion.


## R401 - LoCoMo premise check: a one-word read recovers the adversarial stratum

R399 measured the model-free attribution rule at +58 correct (+2.92pp) on 667 flagged rows (306
adversarial / 361 answerable) and left a +19.94pp adversarial headroom. R401 puts one read where the
rule pointed: a single prompt per flagged row asks whether the remembered turns support the
question's premise, over the top two content-overlap turns truncated to 400 characters, 16 output
tokens, thinking off. The paid probe cost CNY 0.1591 for 667 calls (136,879 prompt tokens, 2,576
completion tokens, USD 0.0221), CNY 0.0002 per flagged row.

| policy | flagged | gained | lost | net correct | delta | precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| attribution rule (abstain on all 667) | 667 | 279 | 221 | +58 | +2.92pp | 0.4588 |
| LLM premise check (abstain on UNSUPPORTED) | 575 | 276 | 159 | **+117** | **+5.89pp** | **0.5270** |

The single check labels 303/306 adversarial rows UNSUPPORTED (recall 0.9902, 3 false negatives) and
272/361 answerable rows UNSUPPORTED (precision 0.5270, accuracy 0.5877, zero unparsed). It beats the
attribution rule by 59 correct and captures 98.92% of the +14.05pp ceiling inside the flagged rows,
lifting the whole 1,986-question split from 1,047 to 1,164 (0.5272 to 0.5861). All 11 verdicts hold.
The next lever is a cheaper read for the 361 answerable false positives, not another threshold.


## R402 - Validity interval gate: both deletion policies erase gold on both lanes

Dated notes, read with the existing line-timestamp parser and gold matched with the time-polarity
value matcher, show what the two candidate write-side deletion policies would cost. Over both lanes
(LongMemEval-S 500 tasks, 5,229 dated notes; LoCoMo 1,986 tasks, 159,420 dated notes):

| lane | rows | gold present | gold only older | gold only newer | latest-only retains | oldest-only retains | interval retains |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | 500 | 239 | 100 | 147 | 314 (-17.4pp) | 265 (-27.2pp) | 401 |
| LoCoMo | 1,986 | 431 | 262 | 278 | 812 (-11.83pp) | 803 (-12.29pp) | 1,047 |

Among rows that were correct before, 87 LongMemEval-S answers (and 235 LoCoMo answers) cite gold
that appears only in an older dated note, and 136 (244) cite gold only in a newer note. A latest-only
or oldest-only validity window therefore deletes gold-bearing notes under both policies on both
lanes; the interval reading keeps every note. Knowledge-update is the sharpest stratum (78 rows, 46
gold-only-newer, 17 gold-only-older). All 10 verdicts hold; the gate makes no model or embedding
call. A write-side interval field is the design to test next, against a paid accuracy replay.


## R403 - Hybrid versus polarity: the embedding half does not earn its bill

Three LongMemEval-S records share one 500-task fixture, model and judge; R391 lexical window scores
386/500, R394 prefiltered hybrid scores 396/500 at CNY 5.5809 (LLM 2.4725 + embedding 3.1084), and
R395 read-side polarity scores 401/500 at CNY 2.8649 with no embedding. Pairing them item by item:

| pair | both / from-only / to-only / both-wrong | delta | exact McNemar p |
| --- | --- | ---: | ---: |
| polarity vs lexical | 380 / 6 / 21 / 93 | +3.00pp | 0.0059 |
| hybrid vs lexical | 374 / 12 / 22 / 92 | +2.00pp | 0.1214 |
| polarity vs hybrid | 378 / 18 / 23 / 81 | +1.00pp | 0.5327 |

The +1.00pp polarity edge over hybrid (23 gains against 18 losses) is indistinguishable from noise,
while hybrid costs 1.948x the polarity bill (embedding is 55.70% of its total, surcharge CNY 2.7160;
cold-adjusted surcharge CNY 3.0676, cold LLM bills 2.7946 / 2.8322 / 2.8730). Per question type the
two treatments split: knowledge-update 67 / 68 / 73, multi-session 74 / 77 / 77,
single-session-assistant 55 / 56 / 56, single-session-preference 15 / 18 / 18,
single-session-user 68 / 68 / 70, temporal-reasoning 107 / 109 / 107. All 11 verdicts hold: the
lexical-plus-polarity default is the LongMemEval-S configuration to ship, and embedding stays a
measured option rather than the default path. A combined arm (hybrid retrieval plus polarity read)
is not measured here.


## R404 - Premise rescue: reading only the named participant's turns lifts the flagged yield

R401's single check abstained on 575 rows and gained +117 correct (1,047 to 1,164, 0.5272 to
0.5861). R404 re-reads only the rows whose question names a participant, restricting evidence to
turns that participant spoke and that share a content stem with the rest of the question (top two
turns, 400 characters each, 16 output tokens, thinking off). The paid probe cost CNY 0.1224 for 575
calls (104,908 prompt tokens, 2,155 completion tokens, USD 0.0170), CNY 0.0002 per rescue row.

| rule | flagged | gained | lost | delta | accuracy | precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| parent premise check (R401) | 575 | 276 | 159 | +117 (+5.89pp) | 0.5861 | 0.5270 |
| named-participant rescue (R404) | 430 | 247 | 86 | **+161 (+8.11pp)** | **0.6083** | **0.6372** |

The rescue abstains on 145 rows the parent check had called SUPPORTED — 29 adversarial (all wrong
before) and 116 answerable (73 correct before), a net +44 over the parent. It still abstains on
274/303 adversarial rows (90.43%) while flagging 42.65% of answerable rows. All 11 verdicts hold
(rescue positive, beats parent, stays under ten points, probe under CNY 2); the split reaches 1,208
correct (0.6083). All 156 remaining false positives are answerable rows; the R406 citation gate
measures what the rendered pack is missing for those rows.


## R405 - Validity interval field: annotating every matching note stays under CNY 2.11

R402 showed both deletion policies erase gold, so R405 writes the interval instead: every note that
matches the question terms (at least two stems, or one when the question has only one) receives a
`[valid_from=<UTC minute>,valid_to=<next distinct minute>|open]` suffix per key, keeping every
note in place. Over the two committed rendered pack sets (2,486 rows, 2,312 annotated):

| lane | rows | annotated | matching notes | closed | open | extra chars | mean extra/row | gold before → after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LongMemEval-S | 500 | 496 | 4,461 | 3,124 | 1,337 | 241,357 | 482.7 | 244 → 244 |
| LoCoMo | 1,986 | 1,816 | 13,327 | 10,397 | 2,930 | 734,876 | 370.0 | 683 → 683 |

Stripping the annotation restores every row byte for byte, and gold presence is unchanged on both
lanes. At the peak miss rate (USD 0.30 per million tokens) the 976,233 extra characters cost at most
976,233 tokens, USD 0.2929 (CNY 2.1089). Nine verdicts hold; no model call was made. The annotated
packs are ready for a paid replay against the R392 and R395 arms.


## R406 - LoCoMo citation recall: missing evidence is unrelated and spoken by a named participant

Each official LoCoMo question carries the evidence turns that answer it. R406 checks them against
the rendered pack of the R392 arm (1,986 questions, 2,815 cited turns): 2,289 cited turns are
present (recall 0.8131), 526 are missing.

| category | n | accuracy | cited | present | missing | recall | rows missing | accuracy with missing | accuracy complete | gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 multi-hop | 282 | 0.4255 | 884 | 561 | 323 | 0.6346 | 161 | 0.3540 | 0.5207 | 16.67pp |
| 2 temporal | 321 | 0.6106 | 375 | 341 | 34 | 0.9093 | 30 | 0.2333 | 0.6495 | 41.62pp |
| 3 open-domain | 96 | 0.3438 | 200 | 94 | 106 | 0.4700 | 48 | 0.1458 | 0.5417 | 39.59pp |
| 4 single-hop | 841 | 0.7705 | 896 | 856 | 40 | 0.9554 | 39 | 0.0769 | 0.8042 | 72.73pp |
| 5 adversarial | 446 | 0.1121 | 460 | 437 | 23 | 0.9500 | 22 | 0.3182 | 0.1014 | -21.68pp |

Multi-hop carries 323 of the 526 missing citations across 161 of its 282 rows (57.09%) and a 16.67pp
accuracy gap between rows with and without missing evidence; open-domain recall is 0.47. The
missing turns are not near misses: 209/323 (64.71%) share zero content stem with the question after
speaker names are removed, and 267/323 (82.66%) were spoken by a participant the question names —
the turns a lexical window dropped for lack of shared vocabulary. All 12 verdicts hold.


## R407 - Combined arm: hybrid-pre32 retrieval plus the polarity read ties the polarity default

R407 is the arm no previous record measured: the R394 top-32 embedding prefilter and the R395
read-side polarity placement on the same full 500-task LongMemEval-S split, one fixture, one model,
one judge. It scores **401/500 (0.8020)** with 999 calls, 1,881,607 prompt tokens (368,889 cached),
195,597 completion tokens, USD 0.3454 (CNY 2.4869) plus embedding-3 6,216,709 tokens / 1,000 calls /
CNY 3.1084, ceiling 1,500 calls and CNY 5 + CNY 4 embedding. Total **CNY 5.5953**.

The R408 gate pairs the four committed arms on the same 500 tasks:

| arm | correct | accuracy | LLM CNY | cold LLM CNY | embedding CNY | total CNY |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| R391 lexical | 386 | 0.7720 | 2.4588 | 2.7946 | 0 | 2.4588 |
| R394 hybrid | 396 | 0.7920 | 2.4725 | 2.8322 | 3.1084 | 5.5809 |
| R395 polarity | 401 | 0.8020 | 2.8649 | 2.8730 | 0 | 2.8649 |
| R407 combined | 401 | 0.8020 | 2.4869 | 2.8773 | 3.1084 | **5.5953** |

| pair | both / from-only / to-only / both-wrong | delta | exact McNemar p |
| --- | --- | ---: | ---: |
| combined vs polarity | 382 / 19 / 19 / 80 | 0.00pp | 1.0000 |
| combined vs hybrid | 389 / 7 / 12 / 92 | +1.00pp | 0.3593 |
| combined vs lexical | 372 / 14 / 29 / 85 | +3.00pp | 0.0315 |

The combined arm swaps 19 answers each way against polarity — zero net correct — while paying the
full embedding bill: surcharge CNY 2.7304 (cold CNY 3.1127) over polarity, 1.9531x its total bill,
embedding 55.55% of its cost. Its embedding tokens and calls match R394 exactly, so the prefilter
is identical. By question type the small shifts cancel (multi-session 77 to 78, preference 18 to 20,
single-session-user 70 to 68, temporal 107 to 106, knowledge-update 73 flat, assistant 56 flat).
All 12 verdicts hold: the shipping LongMemEval-S default stays lexical plus polarity; embedding
remains a measured option. The R408 gate is zero-call and recomputes byte for byte from the four
records.


## R409 - LoCoMo citation bridge projection: one-hop entity expansion recovers 9 of 526 missing citations

R406 showed the default LoCoMo window pack carries 2,289 of 2,815 official evidence turns
(recall 0.8131); 323 of the 526 missing are multi-hop, 64.71% share no content stem with the
question and 82.66% were spoken by a participant the question names. R409 projects one model-free
remedy: for each question, the turns its rendered pack carries are anchors; every other turn of
the conversation is scored by how many content stems it shares with the anchors (speaker names
excluded), ranked by shared stems then dialogue order, and the top two are taken as bridge turns.
A missing official citation inside those two turns is counted as recovered.

| reading | value |
| --- | ---: |
| questions / cited / present / missing | 1,986 / 2,815 / 2,289 / 526 |
| recall -> projected recall | 0.8131 -> 0.8163 (+0.32pp) |
| missing citations recovered | 9 / 526 (1.71%) |
| multi-hop recall (n=282, 323 missing) | 0.6346 -> 0.6414; recovered 6 |
| zero-overlap missing recovered | 2 / 209 (0.96%) |
| named-participant missing recovered | 6 / 267 (2.25%) |
| multi-hop rows with every citation carried | 121 -> 123 |
| injected characters / peak-rate CNY upper bound | 1,551,746 / 3.3516 |

The registered promotion floors (5% of missing citations, 5% of zero-overlap missing, one point of
recall, CNY 3) are not met: `bridgeNotPromoted=true`, `costExceedsCeiling=true`. No paid bridge arm
was dispatched. A missing citation is not a one-hop shared-entity neighbour of the pack, so the next
lever is retrieval coverage itself rather than pack expansion.


## R410 - Read-side validity spans on the polarity default: 394/500, 1.40pp below the default

R405 priced appending a validity span (`valid_from=..., valid_to=...`) to every question-matching
dated note of the rendered pack: 482.7 extra characters per annotated LongMemEval-S row and gold
containment unchanged. R410 is the paid replay of that treatment: the arm
`cortex-notes-window-stem-time-polarity-validity` keeps the polarity window default's ingestion,
retrieval, polarity read and budget, and only appends the span to matching notes.

| arm | correct | accuracy | prompt tokens | LLM CNY | cold LLM CNY |
| --- | ---: | ---: | ---: | ---: | ---: |
| R395 polarity default | 401/500 | 0.8020 | 1,873,240 | 2.8649 | 2.8730 |
| R410 polarity + validity span | 394/500 | 0.7880 | 1,997,701 | 2.9484 | 3.1027 |

The paired table is 385 both correct, 16 base-only, 9 validity-only, 90 both wrong: 9 gains against
16 losses, delta -1.40pp, exact McNemar p = 0.2295. The span adds 124,461 prompt tokens (+6.64%),
CNY 0.0835 recorded (CNY 0.2297 cold-adjusted, 1.0291x). The promotion rule registered before the
reading (at least +1.00pp, paired p < 0.05, cold surcharge at most CNY 0.50) is not met, so the
lane default stays the lexical + polarity arm; the validity preset remains a measured ablation.

## R411 - LoCoMo citation-coverage ceiling: an oracle reaches 0.5684, 37.86pp below the 0.947 reference

R406 measured 526 official citations missing from the rendered LoCoMo packs (2,289 of 2,815
recalled, 0.8131) and R409 showed a one-hop entity bridge recovers only 9 of them. R411 bounds what
perfect citation coverage could buy: each of the 1,986 rows missing at least one citation is
reassigned its category's complete-citation accuracy, and the resulting oracle mean is recorded with
no model or embedding call.

| reading | value |
| --- | ---: |
| questions / base correct / base accuracy | 1,986 / 1,047 / 0.5272 |
| oracle projected correct / accuracy | 1,128.9139 / 0.5684 |
| projected gain | +4.12pp |
| gap to the published 0.9470 reference | 37.86pp |

Per category: cat1 complete accuracy 0.5207, 161 missing rows, +16.67pp; cat2 0.6495, 30 rows,
+41.62pp; cat3 0.5417, 48 rows, +39.59pp; cat4 0.8042, 39 rows, +72.73pp; cat5 0.1014, 22 rows,
-21.68pp. The registered verdicts (`projectedGainBelowFivePoints=true`,
`projectedCeilingBelowSixtyPercent=true`, `projectionBelowSotaReference=true`) say citation coverage
is not the binding constraint: even perfect citation recall stays below 57% accuracy, so the next
lever is answer/read quality and memory selection, not more retrieval coverage.

## R412 - Rescue policy productization and LoCoMo error-budget decomposition

R411 bounded what perfect citation coverage could add to the R392 baseline (+4.12pp, ceiling 0.5684).
R412 joins the committed R399 premise rows (1,986), R406 citation rows (1,986), R401 premise-check
rows (667) and R404 rescue rows (575) and applies the product-side rescue policy in
`memory/premise-rescue.ts`: a question must name a participant, at most two turns that participant
spoke and that share a question content stem are rendered (truncated to 400 characters), and a
parsed SUPPORTED releases the parent abstention. No model or embedding call is made.

| reading | value |
| --- | ---: |
| base correct / accuracy | 1,047 / 1,986 = 0.5272 |
| final correct / accuracy | 1,208 / 1,986 = 0.6083 (+8.11pp) |
| gap to the 0.9470 reference | 33.87pp |
| rescue policy released / abstained | 145 / 430 |
| adversarial gains / answerable losses | 247 / 86 (delta +161, precision 0.6372) |
| layered cost: base / check / rescue | CNY 9.8863 + 0.1591 + 0.1224 = 10.1678 |

Error budget over all 1,986 rows (mutually exclusive):

| stratum | n | base errors | final errors |
| --- | ---: | ---: | ---: |
| answerable, citation complete | 1,262 | 339 | 410 |
| answerable, citation missing | 278 | 204 | 219 |
| adversarial, citation complete | 424 | 381 | 142 |
| adversarial, citation missing | 22 | 15 | 7 |
| **total** | **1,986** | **939** | **778** |

The final error budget is dominated by 410 answerable rows whose citations are complete: reading and
memory selection, not retrieval coverage, is the main remaining lever. The rescue policy buys 247
adversarial gains at a cost of 86 answerable losses, so better premise precision is the second lever.

## R413 - Staged premise-rescue read policy on lane dispatch

R412 proved the rescue policy on recorded probes; R413 moves it into the shipped read path.
`memory/premise-rescue.ts` now also owns `premiseAttributionFlag` (exactly one named participant
and the highest shared-stem speaker is someone else), `selectPremiseCheckEvidence` (all-speaker
turns ranked by shared question stems, two turns of 400 characters, participant name stems
removed), `buildPremiseCheckPrompt`, and `premiseRescueOutcome` (`outside` / `released` /
`abstained`). The R399 premise gate and the R401 premise-check probe call these functions instead
of carrying private copies.

`eval/memory-lane-dispatch.ts` accepts `readPolicy: 'premise-rescue'` (LoCoMo, `judge: false`,
concurrency 1). For each flagged row the loop sends the check prompt with a 16-token cap; only an
UNSUPPORTED check sends the rescue prompt, whose SUPPORTED releases the parent abstention.
Records gain `readPolicy`, `item.rescue` stages with prompt hashes, `totals.readPolicy`, and
`verdicts.readPolicyComplete`; records without a policy stay byte-identical and replay from the
recorded stages. The new zero-call gate `eval/memory-locomo-rescue-dispatch-gate.ts` joins the
R399/R401/R404/R412 fixtures and checks eleven verdicts against the recorded staged record.

| reading | value |
| --- | ---: |
| questions / base correct / base accuracy | 1,986 / 1,047 / 0.5272 |
| staged final correct / accuracy | 1,208 / 1,986 = 0.6083 (+8.11pp) |
| gap to the published 0.9470 reference | 33.87pp |
| flagged rows / check calls / supported / unsupported | 667 / 667 / 92 / 575 |
| rescue calls / supported / unsupported | 575 / 145 / 430 |
| released / abstained / incomplete | 145 / 430 / 0 |
| staged cost: base + check + rescue | CNY 9.8863 + 0.1591 + 0.1224 = 10.1678 |
| incremental read cost / per correct answer | CNY 0.2815 / CNY 0.0017 |

The staged run reproduces the R412 split row for row; the residual error budget is unchanged at
410 answerable-complete-citation errors, 219 answerable-missing-citation errors and 149
adversarial errors. All eleven verdicts hold, including `outcomesMatchProductGate=true`,
`stagedPolicyPositive=true`, `gapToSotaAboveThirtyPoints=true` and `replicationVerified=true`.

## R414 - Paid full staged replay: 16-token probes starved by default thinking

R414 dispatched the full 1,986-row LoCoMo split through `memory-lanes.yml` with
`readPolicy: premise-rescue`, `deepseek-flash`, ceilings 3,400 calls / CNY 26 and concurrency 1,
and completed under the ceiling. The record is committed at
`eval/results/poc-memory-lane-full-locomo-staged-r414.json` and replays byte for byte with
`--check --fixture full --fixture-dir /tmp/full-fixtures`.

| reading | R392 (window arm) | R414 (staged replay) |
| --- | ---: | ---: |
| answered / parse failures | 1,979 / 7 | 1,977 / 9 |
| correct / accuracy | 1,047 / 0.5272 | 1,033 / 0.5201 |
| calls | 1,987 | 2,653 |
| prompt / cached tokens | 9,098,840 / 2,196,201 | 9,254,294 / 8,555,408 |
| completion tokens | 551,796 | 618,637 |
| spend (USD / CNY) | 1.3731 / 9.8863 | 0.5017 / 3.6122 |

The staged policy did not execute: all 667 flagged rows issued a check call, every check reply was
empty (`checkUnparsed=667`, `completionTokens=16` on each), zero rescue calls were made and
`released=abstained=0`, so the staged final equals the base 1,033/1,986 = 0.5201. The root cause
is the probe thinking mode: the R401/R404 probe CLIs construct `LlmClient` with `thinking: 'off'`,
while the dispatch client left thinking at the provider default; the current default spends the
entire 16-token completion allowance before emitting any content. R414 also shows the answer
sample is not bit-stable across serving days (−14 correct, 9 parse failures against 7) and that
prefix caching cut prompt spend to 92.5% cached (CNY 3.6122, −63% against R392).

Fix: `LlmClient.chat` accepts a per-call `thinking` override, and `budgetedChat` passes `'off'`
only for the check and rescue calls, leaving answer and judge calls on the client default so the
R392 comparison is unchanged. The loopback read-policy test now asserts that stage requests carry
`thinking: {type: 'disabled'}` and answer requests omit it; `model-client.ts` and
`memory-lane-dispatch.ts` stay at 100% on all four coverage dimensions. R418 re-dispatches the
same full staged run on this fix.

## R415 - Raw-evidence and governance contrast: where the pack's availability comes from

The staged error budget leaves 778 errors, and the question is whether they are a retrieval-coverage
problem or a reading problem. R415 answers the first half with no model call: for every answerable
row it asks lexical gold-answer availability (content-stem overlap at the declared 0.5 threshold)
in three substrates — the governed rendered pack, the official LoCoMo evidence turns, and the raw
transcript — and contrasts them on temporal-governance markers. The gate
`eval/memory-locomo-raw-evidence-gate.ts` (schema `microglia.memory-locomo-raw-evidence-gate/1`,
metric `memory-raw-evidence@governance-contrast/1`) joins the R392 full-split record with the R413
staged fixture and checks twelve verdicts.

| reading | value |
| --- | ---: |
| questions / base correct / base accuracy | 1,986 / 1,047 / 0.5272 |
| staged final correct / accuracy (R413) | 1,208 / 0.6083 (+8.11pp) |
| gap to the 0.9470 reference | 33.87pp |
| answerable rows with content-word gold | 1,535 |

Availability by substrate (gold row is available when at least half its gold content stems appear):

| substrate | available | availability | correct among available | oracle correct | oracle accuracy | headroom | only rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| governed pack | 1,402 / 1,535 | 0.9134 | 882 (0.6291) | 1,728 | 0.8701 | +26.18pp | 169 |
| official evidence turns | 1,093 / 1,535 | 0.7121 | 704 (0.6441) | 1,597 | 0.8041 | +19.59pp | 0 |
| raw transcript | 1,308 / 1,535 | 0.8521 | 768 (0.5872) | 1,748 | 0.8802 | +27.19pp | 45 |
| union of all three | — | — | — | 1,793 | 0.9028 | +29.46pp | — |

The official evidence turns add no row the pack does not already cover (only rows 0: they are a
strict subset of the governed pack's lexical availability), while the raw transcript adds 45 rows
the pack misses. But the raw transcript loses on the governance contrast: across the 717 rows whose
question contains a relative-time expression, the pack is available on 541, the raw transcript on
459 and the official evidence turns on 329. The pack's absolute-date resolution and speaker
attribution — all 159,420 rendered turns carry a dated marker, coverage 1.0000 — are where its
availability advantage comes from, not the raw text itself. The temporal pack lift is positive in
this slice, so the governance markers earn their place.

| category | n | gold rows | pack available | evidence turns available | raw transcript available | final correct |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 (multi-hop) | 282 | 278 | 239 | 225 | 266 | 102 |
| 2 (temporal) | 321 | 321 | 287 | 55 | 139 | 184 |
| 3 (open-domain) | 96 | 96 | 53 | 16 | 66 | 28 |
| 4 (single-hop) | 841 | 838 | 822 | 797 | 835 | 597 |
| 5 (adversarial) | 446 | 2 | 1 | 0 | 2 | 297 |

Of the 778 residual errors, 151 have no content-word gold at all, 520 have pack-available gold, 389
have official-evidence-available gold, 585 (75.2%) have at least one substrate available and 193
(24.8%) have none across all three. Coverage is therefore not the binding constraint on the
remaining errors: about three quarters of them have the answer tokens in the pack the model
already reads, which points the next iteration at reading, answer selection and ranking rather
than at adding graph memory or embeddings.

All twelve verdicts hold (`rowsAligned`, `baseMatchesRecordedScore`, `finalMatchesStagedGate`,
`packAvailabilityAboveRawEvidence`, `temporalPackLiftPositive`, `packOnlyRowsPositive`,
`rawEvidenceAddsNoRows`, `rawTranscriptAddsRows`, `combinedOracleAboveFinal`,
`mostResidualErrorsAvailable`, `governanceMarkersComplete`, `replicationVerified`). Fixture
`eval/fixtures/memory-locomo-raw-evidence-gate.json` (1,986 rows) and record
`eval/results/poc-memory-locomo-raw-evidence-gate-r415.json` recompute byte for byte with
`--check`; no model, embedding or network call is made.

## R416 - Residual read-error taxonomy: policy losses, verbosity and missing stems

R415 showed the pack covers 1,402/1,535 answerable rows, so the remaining question is what the
reader did with the pack it saw. `eval/memory-locomo-read-residual-gate.ts` (schema
`microglia.memory-locomo-read-residual-gate/1`, metric `memory-locomo-read-residual@error-taxonomy/1`)
joins the recorded R392 base replies, the official gold answers and the R413 staged outcomes and
sorts every one of the 778 residual errors into one exclusive lexical bucket with no model call.

| bucket | n | share of residual | pack available |
| --- | ---: | ---: | ---: |
| policy_loss (base correct, staged abstained) | 86 | 0.1105 | 80 |
| exact_gold_substring | 9 | 0.0116 | 8 |
| gold_stems_majority | 80 | 0.1028 | 79 |
| gold_stems_partial | 187 | 0.2404 | 168 |
| gold_stems_none | 239 | 0.3072 | 167 |
| abstention_reply | 24 | 0.0308 | 17 |
| goldless | 4 | 0.0051 | 0 |
| adversarial_unflagged | 117 | 0.1504 | 0 |
| adversarial_released | 29 | 0.0373 | 1 |
| adversarial_outside | 3 | 0.0039 | 0 |
| **total** | **778** | | **520** |

The actionable levers: 86 answerable rows were answered correctly by the base and then abstained
on by the staged policy (all of them raised the attribution flag and got unsupported labels on
both probes); 89 rows carry the gold string or at least half its content stems inside the reply
yet fall below the 0.5 F1 threshold (verbosity/formatting); 187 carry part of the gold stems; 239
carry none. The 149 residual adversarial rows are dominated by 117 rows the attribution flag never
raised, plus 29 flagged rows the rescue probe released and 3 flagged rows whose check was
supported. Category 5 holds all 149 adversarial errors, category 4 carries 244 residual errors
(51 policy losses), and category 1 carries 180.

All twelve verdicts hold, including `bucketsPartitionResidual=true` (the buckets sum to 778 and
their pack-available counts sum to 520, matching R415), `policyLossMatchesAnswerableLoss=true`
(86), `mostResidualPackAvailable=true` (520/778 = 0.6684) and `replicationVerified=true`.
Fixture `eval/fixtures/memory-locomo-read-residual-gate.json` and record
`eval/results/poc-memory-locomo-read-residual-gate-r416.json` recompute byte for byte.

## R417 - Answer-shaping ablation: month-year extraction buys 13 rows at zero cost

R416 found 89 residual rows whose reply already contains the gold string or its majority stems.
`eval/memory-locomo-answer-shaping-gate.ts` (schema
`microglia.memory-locomo-answer-shaping-gate/1`, metric
`memory-locomo-answer-shaping@postprocess-ablation/1`) re-scores fixed lexical rewrites of the
recorded replies with the official LoCoMo item metric and no model call.

| shaper | correct / 1,986 | accuracy | delta | gains | losses | matched rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| identity (R413 staged control) | 1,208 | 0.6083 | 0 | 0 | 0 | 0 |
| firstClause | 1,208 | 0.6083 | 0 | 1 | 1 | 0 |
| monthYear | 1,221 | 0.6148 | +13 | 17 | 4 | 180 |

`monthYear` replaces a reply containing a `Month YYYY` span with its first such span; the 17
gains are verbose temporal ranges such as "Week of 12 June 2023 to 18 June 2023" whose gold is
"June 2023", and the 4 losses are weekly ranges whose gold names specific days. All 17 gains and 4
losses sit in category 2, which moves from 184 to 197 correct (176 of 321 rows matched); categories
1, 3, 4 and 5 are unchanged. The gap to the 0.9470 reference narrows from 33.87 to 33.22 points.
All eight verdicts hold, including `identityMatchesStagedGate=true`,
`monthYearGainsMatchNetDelta=true` and `replicationVerified=true`;
`eval/fixtures/memory-locomo-answer-shaping-gate.json` and
`eval/results/poc-memory-locomo-answer-shaping-gate-r417.json` recompute byte for byte.

## R418 - Full staged premise-rescue replay: 1,195/1,986 = 0.6017 for CNY 6.4382

R418 dispatched the full 1,986-question LoCoMo split through `memory-lanes.yml` with
`readPolicy: premise-rescue` on the R414 fix commit `afe9112d` (run `51696881768`, `stop:
completed`, 3,231 calls under the 3,400-call / CNY 26 ceiling, concurrency 1, `deepseek-flash`,
no judge). Unlike R414 every probe parsed: 667 flagged rows split 89 supported / 578 unsupported,
and 578 rescue calls split 144 supported (released) / 434 unsupported (abstained), with
`checkUnparsed=0` and `rescueUnparsed=0`.

| reading | R414 (probes starved) | R418 (staged, actual) |
| --- | ---: | ---: |
| answered / parse failures | 1,977 / 9 | 1,978 / 8 |
| base replies scored without policy | 1,033 (0.5201) | 1,031 (0.5191) |
| final correct / accuracy | 1,033 / 0.5201 | **1,195 / 0.6017** |
| metric mean | 0.4938 | 0.5745 |
| flagged / check supported / unsupported | 667 / 0 / 667 | 667 / 89 / 578 |
| released / abstained / incomplete | 0 / 0 / 0 | 144 / 434 / 0 |
| calls / prompt / cached / completion | 2,653 / 9,254,294 / 8,555,408 / 618,637 | 3,231 / 9,342,338 / 8,726,102 / 589,100 |
| USD / CNY | 0.5017 / 3.6122 | 0.8942 / **6.4382** |

Policy lifts the fresh sample from 1,031 to 1,195 (+164, +8.26pp): abstention flips 251 base-wrong
adversarial rows to correct while costing 87 answerable rows that were base-correct (all flagged,
check and rescue unsupported). By stage, the 434 abstained rows score 275/434 = 0.6336, of which
275 are adversarial; the 144 released rows keep the reply and score 75/144 = 0.5208 (74
answerable, 1 adversarial base-correct); the 89 check-supported rows score 59/89 = 0.6629.
Categories: cat1 97/282 = 0.3440, cat2 183/321 = 0.5701, cat3 24/96 = 0.2500, cat4 596/841 =
0.7087, cat5 295/446 = 0.6614.

R418 is a fresh answer arm, not a replay of R392's replies: base 1,031 against R392's 1,047 and
staged 1,195 against R413's counterfactual 1,208, with probe counts 89/578/144/434 against
92/575/145/430. The difference is answer-sample drift between days, not policy failure; the
record replayed byte for byte locally with `--check --fixture full`.

Cost is CNY 6.4382 (USD 0.8942), of which answer calls are CNY 5.9184 and the read policy is CNY
0.5198 for 1,245 short thinking-off calls (CNY 0.275 if every call had been off-peak). Cache hit
is 93.4% on prompt tokens, but 2,845 of 3,231 calls fell in the peak band (88.05%), which is why
the same prompt volume costs 1.78x R414's all-off-peak CNY 3.6122. Incremental policy cost is CNY
0.0032 per net correct. The policy remains opt-in (`read_policy: none` default) until a registered
promotion gate; R418 is the executable evidence that the two-stage path runs end to end.

## R419 - Read-policy promotion gate: conditional, blocked by per-category net regression

R419 applies a promotion rule fixed before this readout to the R418 staged record
(`eval/memory-locomo-read-policy-promotion-gate.ts`, schema
`microglia.memory-locomo-read-policy-promotion-gate/1`, metric
`memory-locomo-read-policy@promotion-decision/1`). The rule asks for exact two-sided McNemar
significance on the discordant pairs, at least +5pp net accuracy, check/rescue parse failures at
most 1%, the policy increment at most CNY 0.01 per net correct with the recorded bill matching,
no answerable category losing more than 20% of its base-correct rows, and no answerable category
ending net-negative. The decision is `promote` when every criterion holds, `conditional` when
only the per-category net guard fails, and `hold` otherwise.

| reading | value |
| --- | ---: |
| split / base correct / final correct | 1,986 / 1,031 (0.5191) / 1,195 (0.6017) |
| net gain | +164 (+8.2578pp) |
| paired both / policy-only / base-only / both wrong | 944 / 251 / 87 / 704 |
| exact McNemar p (two-sided) | 1.405684e-19 |
| stage counts flagged / check 89-578-0 / rescue 144-434-0 | 667 / 89-578-0 / 144-434-0 |
| released / abstained / outside-flagged | 144 / 434 / 89 |
| answerable base -> final | 987 -> 900 (-87) |
| adversarial base -> final | 44 -> 295 (+251) |
| category deltas (base -> final) | cat1 116->97, cat2 195->183, cat3 29->24, cat4 647->596, cat5 44->295 |
| warm cost answer / policy / total | CNY 5.9184 / 0.5198 / 6.4382 (USD 0.8942) |
| cold cost answer / policy / total | CNY 23.2546 / 0.5335 / 23.7881 (USD 3.3039) |
| policy CNY per net correct / share of total | 0.003170 / 0.0807 |
| policy calls / peak calls / peak share | 1,245 / 1,105 / 0.8876 |

Every criterion holds except `perCategoryNetNonNegative`: all four answerable categories drop
(cat1 19, cat2 12, cat3 5, cat4 51 base-correct rows lost; loss shares 0.1638, 0.0615, 0.1724,
0.0788, all inside the 20% harm bound) while category 5 supplies the whole headline gain. The
recorded decision is therefore `conditional`: the default stays `read_policy: none`, the blocking
criterion is `perCategoryNetNonNegative`, and R420 takes up the precision guard this decision asks
for. Cold cost is reported beside the warm bill because 93.4% of prompt tokens were cache hits;
a fresh uncached dispatch of the same tokens would cost CNY 23.7881. Three row-level invariants
are enforced by validation: outcome agrees with the staged labels, `finalCorrect` is the
adversarial verdict for an abstained row and the base verdict otherwise, and unflagged rows carry
no policy usage. `eval/fixtures/memory-locomo-read-policy-promotion-gate.json` and
`eval/results/poc-memory-locomo-read-policy-promotion-gate-r419.json` recompute byte for byte.

## R420 - Read-policy residual gate: 791 errors sorted, oracle 1,312, zero-call refinements refuted

R420 sorts the R418 residual errors against the 667 attribution flags with no model call
(`eval/memory-locomo-read-policy-residual-gate.ts`, schema
`microglia.memory-locomo-read-policy-residual-gate/1`, metric
`memory-locomo-read-policy@residual-diagnosis/1`). The five residual buckets sum to 791:
unflagged wrong 533, outside-flagged wrong 30, released wrong 69, abstained answerable wrong 72,
and policy loss 87 (plus 251 policy gains). The 12-cell decision table (outcome x base x final)
partitions all 1,986 rows; the largest cells are outside/base-correct/final-correct 845 and
outside/base-wrong/final-wrong 563.

The flag set reaches 306 of 446 adversarial rows (precision 0.4588, recall 0.6861; 245 flagged
rows were base-correct) and leaves 140 adversarial rows unflagged (19 base-correct). With a
perfect keep-or-abstain choice on the same flag set the split would score 1,312/1,986 = 0.6606,
+117 over the staged 1,195: 87 recoverable policy losses plus 30 flagged adversarial rows the
policy left wrong. That is the headroom a gate refinement could chase, and ten fixed zero-call
refinements are scored counterfactually on the same rows:

| refinement | kind | kept flag rows | final correct | delta | saved losses | lost gains |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| identity | identity | - | 1,195 | 0 | 0 | 0 |
| flagMarginAtLeastOne | flag | 409 | 1,160 | -35 | 36 | 71 |
| flagMarginAtLeastTwo | flag | 126 | 1,102 | -93 | 74 | 167 |
| flagSumOtherStrict | flag | 400 | 1,185 | -10 | 46 | 56 |
| flagCntOtherStrict | flag | 344 | 1,154 | -41 | 48 | 89 |
| flagNamedZeroOnly | flag | 8 | 1,034 | -161 | 85 | 246 |
| releaseFullyAttested | release | - | 1,050 | -145 | 79 | 224 |
| releaseReplyAtLeastEightTerms | release | - | 1,197 | +2 | 3 | 1 |
| releaseReplyAtLeastTenTerms | release | - | 1,196 | +1 | 1 | 0 |
| releaseEmptyRescueEvidence | release | - | 1,192 | -3 | 2 | 5 |
| releaseAttestedInRescue | release | - | 1,142 | -53 | 22 | 75 |

The best refinement (`releaseReplyAtLeastEightTerms`) recovers 3 losses and loses 1 gain, +2
rows, below the registered 5% headroom threshold (0.05 x 117 = 5.85 rows). Every negative
refinement trades fewer losses for more lost gains: the 87 policy losses and the 251 policy gains
agree in lexical attestation (79 of 87 losses fully attested against 224 of 251 gains), in reply
length and in rescue-evidence presence, so no zero-call lexical rule separates them. The residual
is a rubric or evidence-selection problem for a paid probe, not a flag-threshold problem.
`eval/fixtures/memory-locomo-read-policy-residual-gate.json` and
`eval/results/poc-memory-locomo-read-policy-residual-gate-r420.json` recompute byte for byte; all
15 verdicts hold.


## R421 - Read-policy headroom gate: 17 losses sit in wider evidence, probe priced at CNY 2.4947 worst case

R421 accounts for the evidence the two read stages never see, with no model call
(`eval/memory-locomo-read-policy-headroom-gate.ts`, schema
`microglia.memory-locomo-read-policy-headroom-gate/1`, metric
`memory-locomo-read-policy@evidence-headroom/1`). Of the 87 policy losses, 81 carry gold stems
inside the rendered pack; the current two-turn / 400-character windows expose 31 via the check,
25 via the rescue and 36 via either. Widening both stages to four turns / 300 characters - any
speaker for the check, named speaker only for the rescue - exposes 38 / 47 / 53, so 17 losses
that are currently invisible become visible (7 through the check, 22 through the rescue, 17
through either). Thirty-four losses remain outside even the wider selection. The 251 gains
have no gold stems in the pack at all (category 5 carries no gold answer), so no evidence
change can classify them by lexical match and the wider probe is a precision test on the
abstained rows, not a full re-dispatch.

The registered probe plan covers the 434 R418 abstained rows: 434 check prompts plus at most
434 rescue prompts (868 calls), worst case CNY 2.4947 at peak rates, expected CNY 0.40-0.90,
inside the 900-call / CNY 3 ceiling. Pre-registered thresholds for R422: a `precision-candidate`
needs staged loss count <= 77 (ten losses recovered), <= 43 for the halving target, at most 20%
loss share per answerable category, exact McNemar p < 0.001 against base and net gain >= 164
over base. `eval/fixtures/memory-locomo-read-policy-headroom-gate.json` and
`eval/results/poc-memory-locomo-read-policy-headroom-gate-r421.json` recompute byte for byte;
all 9 verdicts hold.


## R422 - Evidence-widened read probe: 27 losses recovered for 3 gains, precision-candidate at 0.6138

R422 widens both read stages from two turns x 400 characters to four turns x 300 characters
(check any speaker, rescue named speaker only) on the 434 R418 abstained rows while keeping the
product prompt wording and parser unchanged
(`eval/memory-locomo-read-policy-evidence-gate.ts`, schema
`microglia.memory-locomo-read-policy-evidence-gate/1`, metric
`memory-locomo-read-policy@evidence-widened-probe/1`). The paid probe (workflow run
`51722023817`, `memory-locomo-read-policy-evidence.yml`, ceiling 900 calls / CNY 3) spent 864
calls (434 check, 430 rescue; 4 check rows were supported and skipped rescue) with 245,481
prompt / 512 cached / 3,416 completion tokens, USD 0.0388 = CNY 0.2794, entirely off-peak;
labels were 40 supported, 824 unsupported, 0 unparsed, and every replay verdict held.

On the 667-row policy the wider evidence scores 1,219/1,986 = 0.6138: +24 over staged 1,195
(+1.2085pp) and +188 over base 1,031 (+9.4663pp). Losses fall from 87 to 60 and gains from 251
to 248; the paired staged comparison is 1,192 both, 27 new-only, 3 staged-only, 400 both-wrong,
exact McNemar p=8.43e-6, and against base 971 both, 248 new-only, 60 staged-only, 707 both-wrong,
p=2.64e-28. Category readings: cat1 116->104 (-12), cat2 195->187 (-8), cat3 29->24 (-5),
cat4 647->612 (-35), cat5 44->292 (+248, three below staged 295). Every answerable loss share
stays within the 20% bound (0.1034, 0.041, 0.1724, 0.0541), so `answerableHarmBounded` holds.

The registered decision is `precision-candidate`: `probeCeilingRespected`, `unparsedWithinBound`,
`beatsStaged`, `lossesReduced`, `answerableHarmBounded`, `mcnemarSignificantVsBase` and
`netGainAtLeastStaged` hold, while `lossesHalved` (60 > 43) and `perCategoryNetNonNegative`
(cat1-4 remain net-negative because every abstention there is a loss while gains only arise
from category 5) fail. The default read policy therefore stays opt-in. The wider evidence adds
27 recovered losses at the cost of 3 lost gains, so its precision is high; the remaining 60
losses are 35 cat4, 12 cat1, 8 cat2 and 5 cat3, and the next step is a rubric or evidence
signal that avoids answerable abstentions rather than widening the window further.

`eval/fixtures/memory-locomo-read-policy-evidence-gate.json` and
`eval/results/poc-memory-locomo-read-policy-evidence-gate-r422.json` recompute byte for byte;
`eval/results/poc-memory-locomo-read-policy-evidence-probe-r422.json` replays from its stored
replies; all 8 verdicts hold. The probe cost CNY 0.2794 (cumulative committed record spend
CNY 153.6415).


## R423 - Answer-seeded read-policy headroom: loss visibility 31 -> 75 at zero calls

R423 is a zero-call headroom gate over the 434 R418 abstained rows
(`eval/memory-locomo-read-policy-seeded-headroom-gate.ts`, schema
`microglia.memory-locomo-read-policy-seeded-headroom/1`, metric
`memory-locomo-read-policy@answer-seeded-headroom/1`), split into loss 87, gain 251 and neutral
96. The R422 question-only ranker exposes gold evidence for only 9 losses through the check, 27
through the rescue and 31 through either (85 of 87 have gold evidence in the pack), because many
questions share no stem with their gold turn. Seeding the ranker with the base reply - question
stems weight 1, reply stems weight 2, abstention replies excluded, four turns x 300 characters
and named-only turns for the rescue - raises loss visibility to 67 / 71 / 75 without silencing
gains, whose witness coverage goes from 179 / 14 / 185 to 217 / 21 / 220 (243 in pack). A
registered attribution-strict rescue prompt requires the named speakers to have done or said what
the question asks rather than merely discussing it, so the extra visible turns cannot be mined
as weak topical hints.

The probe plan covers the 434 rows: check prompts total 562,263 characters (max 1,728) and
rescue prompts 526,618 (max 1,675), at most 868 calls, CNY 2.5924 worst case at peak rates,
CNY 0.30-0.70 expected, inside the 900-call / CNY 3 ceiling. Thresholds: losses <= 50 for a
candidate, <= 30 for halving, answerable loss share <= 0.20 per category, exact McNemar
p < 0.001 against base and previous, net gain >= 164, unparsed <= 0.01.
`eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json` and
`eval/results/poc-memory-locomo-read-policy-seeded-headroom-gate-r423.json` recompute byte for
byte; all 9 verdicts hold.


## R424 - Answer-seeded read probe: 1,241/1,986 = 0.6249, +22 over previous, precision-candidate

R424 sends the seeded check to the 434 abstained rows and the attribution-strict seeded rescue
only after an UNSUPPORTED check, keeping the 233 released and outside rows
(`eval/memory-locomo-read-policy-seeded-gate.ts`, probe schema
`microglia.memory-locomo-read-policy-seeded-probe/1`, gate schema
`microglia.memory-locomo-read-policy-seeded-gate/1`). Workflow run `51727332104` spent 810 calls
(434 check, 376 rescue; 58 supported checks skipped rescue) with 238,057 prompt / 10,868 cached /
3,165 completion tokens, USD 0.0360 = CNY 0.2592, entirely off-peak; labels were 75 supported,
735 unsupported, 0 unparsed and every replay verdict held.

On the 667-row policy the seeded probe scores 1,241/1,986 = 0.6249: +22 over previous 1,219
(+1.1078pp), +46 over staged 1,195 (+2.3162pp) and +210 over base 1,031 (+10.5740pp). Losses
fall from 60 previous (87 staged) to 39 while gains rise from 248 to 249. The paired previous
comparison is 1,212 both, 29 new-only, 7 previous-only, 374 both-wrong, exact McNemar
p=0.0003125512; against base it is 992 / 249 / 39 / 706, p=1.298743e-38. Category readings: cat1
116->110 (-6), cat2 195->184 (-11), cat3 29->25 (-4), cat4 647->629 (-18), cat5 44->293 (+249);
answerable loss shares are 0.0517, 0.0564, 0.1379 and 0.0278.

The decision is `precision-candidate`: `lossesHalved` (39 > 30) and `perCategoryNetNonNegative`
(cat1-4 stay net-negative because every abstention there is a loss while gains arise only from
category 5) fail while the other nine criteria hold, so the default read policy stays opt-in.
`sotaGapPp` is 32.2126 against the 0.947 reference. `eval/fixtures/memory-locomo-read-policy-seeded-gate.json`
and `eval/results/poc-memory-locomo-read-policy-seeded-gate-r424.json` recompute byte for byte;
`eval/results/poc-memory-locomo-read-policy-seeded-probe-r424.json` replays from its stored
replies; all 9 gate verdicts and 4 probe verdicts hold. The probe cost CNY 0.2592 (cumulative
committed record spend CNY 153.9007).

## R425 - Retraction and freeze

**Withdrawn.** The `sotaGapPp` figures and competitor tables in the R418-R424 entries above are retracted.
The LoCoMo reading 1,241/1,986 = 0.6249 is a notes-only closed-book result scored by a declared F1 >= 0.5
binarisation, it is cortex's scoreboard under this repository's own ownership test, and it is not comparable
with cortex's LongMemEval-S 93.4-93.5 (500 questions, official judge, retrieval budget). The records remain
committed and byte-recomputable, handed to cortex; the default read policy was never promoted, so no
product reading changes. No further LoCoMo or LongMemEval paid probe is dispatched.

**The active scoreboard** is the task-success delta at fixed model and prompt, plus cost: ALFWorld
`always-in@kind+anyline` vs `none` at +24.45pp (flash) and +37.96pp (pro), 274 games; BIRD train out of
sample -0.71pp (read-time filter -0.20pp); tau2 null. Cumulative committed record spend CNY 153.9007, of
which about CNY 150 went to the frozen memory-lane line and none of it to the next three lines: ALFWorld,
an external-host nl2charts end-to-end delta (no product coupling), and the cortex x microglia gain.

## R426 - the flywheel's own bank on the published channel: +43.28pp, 98.51% vs 55.22%, cost -52%

**What was measured.** R186's +24.45pp and R323's +37.96pp are carried by `banks/bank-putscope-2.json`, a
551-character bank written by hand. The flywheel's product is a bank distilled from won episodes by
`distill.py`; R426 put `banks/bank-44754440122.json` (4 entries, 1,312 rendered characters, sha256
`b3e0b1eb29ca6a05fe2334aae26b6e6c6c2a2b93a951f1d6fd89f718b0dd8992`, distilled from 76 won episodes of
`valid_seen`) on the published `any-line` channel over the 134 held-out games (`workflow_dispatch` run
51735076775, 4 shards x 2 arms, 23m50s).

| arm | wins | rate | mean steps | calls | USD | CNY |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `none@anyline` | 74/134 | 0.5522 | 35.95 | 4,817 | 0.4975 | 3.5820 |
| `always-in@anyline` | 132/134 | **0.9851** | 15.79 | 2,116 | 0.2363 | 1.7014 |

Paired delta **+43.28pp** [35.07, 51.49] (bootstrap 10,000 rounds), p = 0.0 (exact McNemar 6.94e-18),
MDE 15.92pp, discordant 58 treatment-only / 0 control-only, engagement 96.27% (129/134), harm share 0.0.
Strata: easy 74/74 both arms (0.0pp), hard 0/60 -> 58/60 (+96.67pp). Kinds: `clean` 31/31, `cool` 21/21,
`heat` 23/23, `examine` 18/18, `put` 24/24, `puttwo` 15/17. Bill $0.7338 over 6,933 calls = **CNY 5.2834**
(ceiling CNY 5, under it), and the bank arm costs **CNY 0.0127 per game against 0.0267** — a 52% cut,
because it finishes in 15.79 steps instead of 35.95.

**Predictions.** Two of three confirmed; the third (delta smaller than R199's +14.18pp) is **refuted**:
the control here was 55.22% against R199's 59.70% because R199 read the same bank on the default
`reference` reader, and the published channel is `any-line`. Recorded, not smoothed over.

**Artefacts.** `eval/results/history/alfworld-r426-reading.json` (sha256 `52c01c74...7c1e`),
`eval/drivers/alfworld/measured-effects.json` row R426, and `eval/results/poc-public-matrix-r426.json`
(9 arms, 12 contrasts, QCRI 21/21, noise 3/3/6, 60/63 dimensions, gaps 0, $10.5609 = CNY 76.0389,
88,652 calls) whose contrast `alfworld/anyline-vs-none-anyline` carries its own 134-game Harness Card;
`poc-public-matrix-r319`, `r324` and `r381` remain byte-reproducible. The reading does not say the
distilled bank beats the hand-written bank (98.51% vs the 99.25% that bank read on the same unseen
section — one game, unresolvable here); a paired dispatch would be needed.

## R428 - what microglia adds on top of cortex: +3.00pp on a cortex-backed LongMemEval-S harness

**Superseded by R486.** The +3.00pp below was the smallest of 15 contrasts across six committed arms
(R485), and the fresh pre-registered replication returned 394/500 against 393/500, delta -0.20 pp,
exact McNemar p = 1: the claim is retired and the pair quoted here is a historical reading, not an
effect microglia claims.

**What was measured.** The third line is the gain the delivery layer gives the memory substrate. Existing
records already carry that paired reading: the LongMemEval-S notes harness (500 questions, `deepseek-flash`,
`judge=true`) ingests the transcript into a **cortex** store through `CortexJournal`/`EmbeddedMemory`, lets
cortex's own lexical retrieval and admission gate choose the notes, and withholds the transcript so the
rendered pack is the only evidence. On that fixed harness the microglia read-side polarity pack (R395) reads
**401/500 = 80.20% against 386/500 = 77.20%** for the same cortex store with no pack (R391): **+3.00pp
paired, 21 gains / 6 losses, exact McNemar p = 0.0059**.

| arm | correct / 500 | rate | paired vs R391 | bill CNY |
| --- | ---: | ---: | --- | ---: |
| R391 cortex store only (`cortex-notes-window-stem-time`) | 386 | 0.7720 | baseline | 2.4588 |
| R397 + tail frame-only | 394 | 0.7880 | +1.60pp (19/11, p = 0.20) | 1.1318 |
| R394 hybrid-pre32 retrieval (no pack) | 396 | 0.7920 | +2.00pp | 2.4725 |
| **R395 + polarity read pack (head)** | **401** | **0.8020** | **+3.00pp (21/6, p = 0.0059)** | 2.8649 |
| R407 hybrid-pre32 + polarity pack | 401 | 0.8020 | +3.00pp (29/14, p = 0.032); flat vs R395 (p = 1.0) | 2.4869 |
| R410 + validity field preset | 394 | 0.7880 | -1.40pp vs R395 (p = 0.23) | 2.9484 |

**What it is not.** The harness withholds the transcript, so 77.20% is not cortex's adopted transcript arm
(467/500 = 93.40%, run 45923435343) and the +3.00pp is not "93.4 -> 96.4". It is a delivery-layer reading
at fixed retrieval, reader and budget, and microglia claims no cortex rank. Cortex's own terminal audit
(`db228a95`, 25 Dec: 33 wrongs = reader-selection 12 + delivery 21, all registered axes closed) and the
absence of a free-text pack hook in `AssembleOptions` put a fresh paid ablation on the adopted arm below its
6-question detectability floor, so it is not bought.

**Artefacts.** `eval/results/history/cortex-gain-r428.json` (source record sha256s, six paired recomputations,
latest cortex contract check: `MemoryValue` 13 fields, `Fact` 11 fields, identical to the structural copy).
Zero model calls, CNY 0; cumulative committed record spend
CNY 159.1841.

## R427 - the distilled bank on the second backbone: +8.96pp, below resolution and below the hand-written bank

**What was measured.** R426 read the flywheel's distilled bank (`bank-44754440122`, 4 entries, 1,312
rendered characters) on `deepseek-flash` at +43.28pp. R427 ran the same bank, arms, reader (`any-line`),
step cap and 134 held-out games on `deepseek-v4-pro`, held to the off-peak band with `not_before=10:00` UTC
(run 51751288317, 4 shards x 2 arms, finished 10:46 UTC).

| arm | wins | rate | mean calls / game | USD | CNY per game |
| --- | ---: | ---: | ---: | ---: | ---: |
| `none@anyline` | 6/134 | 0.0448 | 48.2 | 1.2632 | 0.0679 |
| `always-in@anyline` | 18/134 | **0.1343** | 45.6 | 1.1150 | 0.0599 |

Paired delta **+8.96pp** [2.24, 15.67], p = 0.0118, MDE 9.81pp, discordant 17 treatment-only / 5
control-only, engagement 99.25% (133/134), harm share 3.76% (5/133), helped 12.78% (17/133). Kinds:
`clean` 3/31 (0/31), `cool` 3/21 (1/21), `heat` 8/23 (1/23), `examine` 0/18 (4/18), `put` 0/24 (0/24),
`puttwo` 4/17 (0/17); strata hard 17/128 vs 0/128, easy 1/6 vs 6/6. Bill $2.3782 / 12,564 calls = **CNY
17.1230** (ceiling CNY 20).

**Predictions.** 1 refuted on magnitude (CI excludes 0 and p = 0.0118, but +8.96pp is below the +15pp bar
and below the 9.81pp MDE, so the matrix row is UNRESOLVED); 2 confirmed (engagement, harm); 3 refuted
(13.43% against the 43.8% bar set by the hand-written bank on this backbone). The transfer is real and
sub-resolution: the flash-distilled bank moves a second backbone a little, and on `deepseek-v4-pro` it sits
30.37pp below the hand-written `bank-putscope-2` cross-dispatch (not a contrast: different bank, different
round).

**Artefacts.** `eval/results/history/alfworld-r427-reading.json` (sha256 `7113d261...3349`),
`measured-effects.json` row R427, `poc-public-matrix-r427.json` (9 arms, 13 contrasts, QCRI 22/22,
noise 3/4/6, 60/63 dimensions, gaps 0, $12.9391 = CNY 93.1619, 101,216 calls) whose contrast
`alfworld/anyline-vs-none-anyline@deepseek-v4-pro` carries its own 134-game card; `poc-public-matrix-r426`
and the earlier matrices remain byte-reproducible. Cumulative committed record spend CNY 176.3071.


## R429 - the pro-aligned distilled bank: +0.00pp; pro's own training pass won 8 of 140

**What was measured.** R427's flash-distilled bank read +8.96pp on `deepseek-v4-pro` (MDE 9.81pp). R429 held
the distillation fixed (same prompt, `distill.py` default `deepseek-flash`, cap 20, critique-num 8, identity
`substring`, reader `any-line`, arms `none` + `always-in`, 134 held-out games) and moved only the trajectories:
a chained 140-game `valid_seen` pass driven by `deepseek-v4-pro` (run 51776168536, commit `1e60da70`, 11:14 ->
12:54 UTC, all jobs green, off-peak).

| arm | wins | rate | calls | USD | CNY per game |
| --- | ---: | ---: | ---: | ---: | ---: |
| `none@anyline` | 6/134 | 0.0448 | 6,466 | 1.2128 | 0.0652 |
| `always-in@anyline` | 6/134 | 0.0448 | 6,477 | 1.1460 | 0.0616 |

Paired delta **+0.00pp** [-4.48, +3.73], p = 1.0, MDE 5.91pp, discordant 4 treatment-only / 4 control-only,
engagement 99.25% (133/134), harm share 3.01% (4/133), helped 3.01% (4/133). Kinds: `cool` 2/21 (0/21),
`examine` 3/18 (5/18), `heat` 1/23 (1/23), `clean` 0/31 (0/31), `put` 0/24 (0/24), `puttwo` 0/17 (0/17);
strata hard 4/128 vs 0/128 (+3.12pp), easy 2/6 vs 6/6 (-66.67pp). Bank: distilled from **8 won episodes of
140** (shards 2/3/1/2; 5.71%) in 1 critique into **3 entries, 546 raw / 751 rendered characters** (4 operations
parsed, 3 applied, 1 rejected), against R426's 76 won episodes -> 4 entries / 1,312 rendered characters. Bill:
training $1.1892 / 6,709 calls (CNY 8.5623), distillation $0.000939 (CNY 0.0068), sweep $2.3587 / 12,943 calls
(CNY 16.9828) = **$3.5489 / CNY 25.5520**, under the CNY 30 ceiling.

**Predictions.** 1 refuted (0.00pp against the +15pp bar, CI covers 0); 2 refuted (4.48% against the 25% bar);
3 confirmed (engagement, harm). The pro lane's unprompted win rate (8/140 = 5.71%) is close to its held-out
control (4.48%), so the aligned flywheel had eight trajectories to learn from; the result is a null at a
tighter resolution than R427 (MDE 5.91pp against 9.81pp), not a contrast against R427 or R323.

**Artefacts.** `eval/results/history/alfworld-r429-reading.json` (sha256 `7ab9080f...c78e`),
`banks/bank-51776168536.json` (sha256 `36ff8caf...d327`), `measured-effects.json` row R429,
`poc-public-matrix-r429.json` (9 arms, 14 contrasts, QCRI 23/23, noise 3/5/6, 60/63 dimensions, gaps 0,
$15.2978 = CNY 110.1445, 114,159 calls) with contrast
`alfworld/anyline-vs-none-anyline@deepseek-v4-pro-aligned`; `r426`/`r427` and earlier matrices stay
byte-reproducible. Cumulative committed record spend CNY 201.8591.


## R430 - the episodic bank: 125/134 = 93.28% against 51.49%; 7 games behind the four distilled rules

**What was measured.** Whether the *episodes* themselves, retrieved per game, do the work the four distilled
rules do (R426: 132/134 = 98.51% against 74/134 = 55.22% on the same backbone). A fresh 140-game
`eval_in_distribution` pass on `deepseek-flash` recorded its transcripts (run 51799345180, commit `646be8b0`):
69 wins, 5,204 calls, $0.2946 = CNY 2.1211. `experience.py` built `banks/bank-experience-51799345180.json`
(sha256 `d69f28b8...7fcd`) — 69 entries, one winning transcript verbatim each, tagged with the task kind it won
(clean 17, cool 15, examine 13, heat 9, put 7, puttwo 8; 221,033 characters raw, mean 3,203) — with no model in
the loop. The sweep (run 51804949650, commit `a51f31e2`) read `["none","retrieved"]`, `--top-k 1 --gate-kind
--parser any-line` on 134 held-out games.

| arm | wins | rate | calls | USD | CNY per game |
| --- | ---: | ---: | ---: | ---: | ---: |
| `none@anyline` | 69/134 | 51.49% | 4,936 | 0.2528 | 0.0136 |
| `retrieved@k1+kind+anyline` | 125/134 | 93.28% | 2,572 | 0.1459 | 0.0078 |

Paired delta **+41.79pp** [+32.09, +51.49], p = 0.0, MDE 16.73pp, discordant 60 treatment-only / 4
control-only, engagement 92.54% (124/134), harm share 3.23% (4/124), helped 48.39% (60/124). One entry carried
per game (134/134), mean pack **3,646 characters** (min 1,420, max 7,154). Kinds: clean 31/31 vs 17/31,
put 24/24 vs 3/24, heat 18/23 vs 19/23, cool 21/21 vs 7/21, examine 17/18 vs 15/18, puttwo 14/17 vs 8/17.
Strata: hard 60/65 vs 0/65 (+92.31pp), easy 65/69 vs 69/69 (-5.80pp). Bill: sweep $0.3987 / 7,508 calls =
CNY 2.8709; round total $0.7057 = **CNY 5.0813** (ceiling CNY 12), off-peak. Predictions: 1 confirmed (>=80%),
2 confirmed (+25pp and CI excludes 0), 3 confirmed (<=130/134; read 125), 4 confirmed (engagement, harm).

**Read.** Summarising the episodes into four sentences is what the product's cheaper half does best on this
backbone: the distilled bank is 7 games ahead at 1,312 rendered characters against 3,646, and this
distilled-vs-episodic gap is a cross-dispatch comparison (69 wins this pass against 76 in the pass behind
`bank-44754440122`). The episodic route is nevertheless strong for one reason a summary cannot match: it needs
**no model call to build**, and it cut per-game spend 42% by shortening episodes. Artefacts:
`eval/results/history/alfworld-r430-reading.json` (sha256 `105937c2...d3eb`),
`measured-effects.json` row R430, `poc-public-matrix-r430.json` (9 arms, 15 contrasts, QCRI 24/24, noise
4/5/6, 60/63 dimensions, gaps 0, $15.6965 = CNY 113.0151, 121,667 calls) with contrast
`alfworld/retrieved-k1+kind+anyline-vs-none-anyline`; earlier matrices stay byte-reproducible. Cumulative
committed record spend CNY 206.9404.

## R432-R434 - the cortex BM25 pack fixture and the three-arm retriever pair: 120/134 vs 122/134, -1.49pp (-6.72, +2.99)

R432 builds the fixture offline with zero model calls: the 69-entry episodic bank
(`banks/bank-experience-51799345180.json`) is written into cortex's `CortexJournal` over
`InMemoryCortexStorage` + `EmbeddedMemory` as knowledge items (`namespace = task kind`, `kind = exemplar`,
trust 0.95, weight 0.9), and each of the 134 held-out openings is searched with BM25 limited to the game's
kind namespace (`limit: 1`). `packs-cortex-51815599059.json` carries 134/134 picks (by kind clean 31, cool 21,
examine 18, heat 23, put 24, puttwo 17; sha256 prefix `4499cbca`); the picks overlap the R430 lexical anchor on
78/134 = 58.21% of games. R433 adds the `packs` arm to `agent.py`/`aggregate.py`/`alf_dispatch.py` and moves
`state_admissible` off the dispatch menu onto `vars.ALFWORLD_STATE_ADMISSIBLE` (GitHub caps dispatch inputs at
25); the arm label is `packs@cortex-bm25+anyline`, `gate_kind` is recorded as null because the gate is baked
into the fixture, and the summary carries `packs_selector` and `packs_digest`.

R434 is one three-arm sweep over the 134 held-out games on `deepseek-flash`, `any-line`, off-peak
(run `51838892681`, commit `b9bf265f`):

| arm | wins | rate | calls | USD | CNY per game |
| --- | ---: | ---: | ---: | ---: | ---: |
| `none@anyline` | 74/134 | 55.22% | 4,754 | 0.2384 | 0.0128 |
| `retrieved@k1+kind+anyline` | 122/134 | 91.04% | 2,617 | 0.1311 | 0.0070 |
| `packs@cortex-bm25+anyline` | 120/134 | 89.55% | 2,772 | 0.1504 | 0.0081 |

`packs` vs `none`: +34.33pp [24.63, 44.03], p = 0.0, MDE 16.46pp, discordant 54/8, engagement 125/134
(93.28%), harm 8/125 (6.40%), pack mean 3,591 characters. `retrieved` vs `none`: +35.82pp [26.12, 45.52],
p = 0.0, discordant 55/7, harm 7/125 (5.60%), pack mean 3,646 characters. `packs` vs `retrieved`:
**-1.49pp [-6.72, +2.99], p = 0.6564**, MDE 7.24pp, discordant 5/7 (12 games), identical outcomes on
66/134 (49.25%), diverged 68/134 (50.75%), harm 7/68 (10.29%), helped 5/68 (7.35%). All four registered
predictions confirmed: packs >= 80% (89.55%), pair within +/-16.73pp, engagement >= 70% with harm <= 25%,
round <= CNY 10. Sweep bill $0.5199 / 10,143 calls = CNY 3.7433 (off_peak, cache hit 93.5%); a first dispatch
(`51834119653`) lost its four `retrieved` shards to an unconditional `--packs` pass and paid $0.3928 =
CNY 2.8281 for `none` and `packs` only (not pooled); round total $0.9127 = **CNY 6.5714**.

**Read.** Two retrievers that pick different entries on half the games still land within 1.5pp of each other:
at n = 134 this is "no resolved difference at this n", not equivalence. The four-sentence distilled bank
remains the lane's strongest flash reading (132/134, R426); the episodic route paid off in cost and needs no
model call to build. Artefacts: `eval/results/history/alfworld-r434-reading.json`,
`measured-effects.json` rows R434, `poc-public-matrix-r434.json` (9 arms, 18 contrasts, QCRI 27/27, noise
6/6/6, 60/63 dimensions, gaps 0, $16.2164 = CNY 116.7584, 131,810 calls).

## R435 - the harm census: negative memory is a step-cap tail, and the distilled form harms none

R434 lost 8 games to `packs` and 7 to `retrieved` that `none` won. R435 reads the archived shards
(run `51838892681`) with zero model calls; it is post hoc, not a registered test.

| reading | packs@cortex-bm25+anyline | retrieved@k1+kind+anyline | always-in@anyline (R426) |
| --- | ---: | ---: | ---: |
| wins | 120/134 | 122/134 | 132/134 |
| losses at the 50-step cap | **14/14** (budget_exhausted 12) | **12/12** (budget_exhausted 12) | - |
| harmed games | 8 | 7 | **0** / 129 diverged |
| harm share (diverged) | 6.40% | 5.60% | **0.00%** |
| Fisher vs distilled | 0.00306 | 0.006405 | - |
| harmed by control-call quartile (Q1..Q4) | 0, 1, 1, 6 | 1, 0, 2, 4 | - |
| mean / p90 calls on the 74 control-won games | 19.58 / 50 | 18.86 / 48 | - (control 23.70 / 37) |
| episodes issuing `move` (wins) | 103 (100) | 109 (105) | - |
| episodes without `move` (wins) | 31 (20) | 25 (17) | - |

**Findings.** ① Every memory-arm loss ended at the step cap; ② harm rises with control effort;
③ the arms share 4 of 11 harmed games (jaccard 0.3636); ④ the distilled four-rule bank (4 entries,
1,312 rendered characters, 10 calls to build) harmed none, the episodic arms (1 entry, mean 3,591 and
3,646 characters, zero calls to build) harmed 6.40% and 5.60%; ⑤ on the 8 packs-harmed games the
control issued `move <object> to <receptacle>` on 7 and packs on 1; ⑥ heat games are 4 of the 19
control-won heat games in both arms, against one 1,957-character transcript.

**Read.** The negative memory effect in R434 is the *worked-example form* in the tail of slow but
solvable games, not memory as such: four distilled rules won 132/134 and harmed none, one whole
transcript won 120/134 and harmed 6.40%. Artefacts:
`eval/results/history/alfworld-audit-r434.json` (3 cells x 134 games, `microglia.alfworld-harm-audit/1`),
`eval/results/poc-alfworld-harm-census-r435.json` (`microglia.alfworld-harm-census/1`), 20 module
tests + 7 bin tests, module coverage 100% lines/branches/functions/statements; cost CNY 0.

## R436 - the compact form from the same 69 wins: 129/134 = 96.27%, +41.79pp, harm 2.36%

R435 said the negative memory effect was the worked-example form, not memory as such, and its form contrast
was cross-dispatch and confounded by the training pass. R436 removes the pass confound: it re-reads the
already-paid R430 slices (`run 51799345180`, 69 wins; `--bank-only true --train-run-ids 51799345180`) with
the registered ExpeL settings, distils a fresh compact bank in 9 critique calls ($0.002431), and pairs it
with its own control on the same 134 held-out games (`run 51878004782`, commit `756e3012`, off-peak).

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 73/134 (54.48%) | **129/134 (96.27%)** |
| calls | 4,847 | 2,312 |
| USD | 0.244689 | 0.112911 |
| CNY per game | 0.0131 | **0.0061** |
| pack | - | 6 entries, 1,437 chars per game, digest `c344ddb6` |

Paired delta **+41.79 pp [32.84, 50.75], p = 0.0**, MDE 16.46pp, discordant 59/3, identical 7/134,
engagement 94.78%, harm share **2.36% (3/127)**, helped 46.46%. By kind: clean 31/31 vs 10/31 (+67.74pp),
put 24/24 vs 3/24 (+87.50pp), heat 22/23 vs 21/23 (+4.35pp), cool 19/21 vs 13/21 (+28.57pp), examine 16/18 vs
18/18 (−11.11pp), puttwo 17/17 vs 8/17 (+52.94pp). By strata: hard 59/61 vs 0/61 (+96.72pp), easy 70/73 vs
73/73 (−4.11pp).

**Predictions (4/4 confirmed).** ① delta >= +30pp and CI excludes 0: +41.79pp [32.84, 50.75]; ② >= 126/134:
129 (9 games above the same-pool episodic pack's 120/134); ③ harm <= 3.5%: 2.36%; ④ <= CNY 10:
$0.3576 sweep + $0.002431 distill = **CNY 2.5922** (off-peak; other band $0.7201 = CNY 5.1847).

**Read.** The compact form reproduces at the same pool (96.27% vs 89.55% episodic, harm 2.36% vs 6.40%),
at half the per-game cost of the control; R426's other-pass four-rule bank remains 3 games higher (132/134)
inside this dispatch's MDE. Post hoc: all 5 losses stopped at the 50-step cap; the 3 harmed games are two
`examine` and one `heat`, the 2 both-lost games are `cool`. Artefacts:
`eval/results/history/alfworld-r436-reading.json` (sha256 `1b0f3906...`),
`eval/drivers/alfworld/banks/bank-51878004782.json` (sha256 `1e5571d2...`),
`poc-public-matrix-r436.json` (9 arms / 19 contrasts / QCRI 28/28 / cost $16.574 = CNY 119.3331 / 138,969 calls).

## R437 - the union of two flash passes: 132/134 = 98.51%, +44.78pp, harm 0.0%

R437 drove a second `deepseek-flash` pass on the same 140 `eval_in_distribution` games (63 wins, 5,455
calls, $0.281451 = CNY 2.0264), united its slices with the retained `51799345180` slices (69 wins; 48
shared games; **84 distinct wins**) and distilled one bank in 11 critique calls ($0.013887 = CNY 0.1000):
6 rules, 1,055 text / 1,272 rendered characters, digest `a68d2729`. The dispatch also fixed a silent
overwrite: every run names its slices `train-0..3.json`, so the fetch step now keeps the run id in the
name (`train-<run>-<shard>.json`), pinned by a `test_cli.py` test that ran the step's own shell against a
stand-in `gh` (failed 4 != 8 before the fix).

| | `none@anyline` | `always-in@anyline` |
| --- | ---: | ---: |
| wins | 72/134 (53.73%) | **132/134 (98.51%)** |
| calls | 4,886 | 2,199 |
| USD | 0.248368 | 0.106346 |
| CNY per game | 0.0133 | **0.0057** |
| pack | - | 6 entries, 1,272 chars per game, digest `a68d2729` |

Paired delta **+44.78 pp [36.57, 52.99], p = 0.0**, MDE 16.20pp, discordant 60/0, engagement 93.28%,
harm **0.0% (0/125)**, helped 48.0%. By kind: clean +38.71, put +83.33, heat +21.74, cool +42.86,
examine +11.11, puttwo +70.59. Strata: hard 60/62 vs 0/62 (+96.77), easy 72/72 vs 72/72 (0.0).

**Predictions (4/4 confirmed).** ① delta >= +30pp and CI excludes 0: +44.78pp [36.57, 52.99]; ② wins >=
130/134: 132 (ties R426, 3 above R436); ③ harm <= 3.5%: 0.0%; ④ bill <= CNY 10: $0.281451 + $0.013887 +
$0.3547 = **CNY 4.6803** (forecast CNY 4–5.5; other band CNY 8.5546).

**Read.** The union's 84-win pool produced a sixth rule that is a `move <object> to <location>` fallback —
proposed by the distiller itself, not hand-written (its isolated effect is not measured; single bank). Both
losses are `puttwo` games that stopped at the 50-step cap. R437 ties R426's 132/134 on the flash channel
with a 1,272-character pack and zero harm; cross-dispatch comparison with R436 (129 -> 132 against a
73 -> 72 control move) is inside this dispatch's MDE and is not claimed as a paired difference.
Artefacts: `eval/results/history/alfworld-r437-reading.json` (sha256 `afd743d4...`),
`eval/drivers/alfworld/banks/bank-51885712602.json` (sha256 `9a397257...`),
`poc-public-matrix-r437.json` (9 arms / 20 contrasts / QCRI 29/29 / noise 8/6/6 / 60/63 dimensions /
gaps 0 / $16.9287 = CNY 121.8869 / 146,054 calls).

## R438 - single-rule ablation: removing the `move` fallback drops the union bank to 65/134 = 48.51%

R438 removed entry 4 of R437's six-rule bank -- the `move <object> to <location>` fallback the union
distiller proposed -- and kept the other five rules byte-identical: 5 entries, 1,104 rendered characters,
digest `5e32cf107d47d239`, bank sha256 `16d4acecafd4fa9e8359f0be1be54ea6a8a3235ea564fefa639c12c1498afb43`.
The standalone held-out sweep (`51895652330`, commit `30d88451`, `deepseek-flash`, `any-line`, cap 50,
off-peak; every arm episode carries `pack_chars` 1,104 and `pack_entries` 5) reads:

| | `none@anyline` | `always-in@anyline` (5 rules, no move) |
| --- | ---: | ---: |
| wins | 70/134 (52.24%) | **65/134 (48.51%)** |
| calls | 4,902 | 4,997 |
| USD | 0.244410 | 0.263467 |
| CNY per game | 0.0131 | 0.0142 |
| pack | - | 5 entries, 1,104 chars per game, digest `5e32cf107d47d239` |

Paired delta **-3.73 pp [-12.69, +4.48], p = 0.4336**, MDE 12.37pp, discordant 15 treatment-only / 20
control-only (35), identical 13/134 (9.70%), diverged 121/134 (90.30%), engagement 90.30%,
**harm 16.53% (20/121)**, helped 12.40% (15/121). By kind: clean 18/31 vs 17/31 (+3.23), put 4/24 vs 4/24
(0.00), heat 15/23 vs 14/23 (+4.35), cool 9/21 vs 12/21 (-14.29), examine 13/18 vs 15/18 (-11.11),
puttwo 6/17 vs 8/17 (-11.76). Strata: hard 15/64 vs 0/64 (+23.44), easy 50/70 vs 70/70 (-28.57). Refusals
per call 0.2592 vs 0.2450; rumination 11.31 vs 11.77 thoughts per game; `budget_exhausted` 69 vs 64.

**Predictions (1/4 confirmed).** (1) delta >= +30pp with CI excluding 0: refuted, -3.73pp; (2) >= 125/134:
refuted, 65; (3) harm <= 3.5%: refuted, 16.53%; (4) bill <= CNY 6: $0.5079 = **CNY 3.6569** (off-peak;
other band $1.0158 = CNY 7.3138), confirmed.

**Read.** Entry 4 is the only rule naming a working placement phrasing (`move` used in 56/134 episodes
here and 56/134 in the control against 113/134 in R437's six-rule arm); without it the five survivors
reproduce the control's statistics, so the union bank's benefit is concentrated in that one rule
(cross-dispatch drop 132 -> 65 with the control steady 72 -> 70). A one-rule confirmation (R439) is the
next step. Artefacts: `eval/results/history/alfworld-r438-reading.json` (sha256 `d14a32cf...`),
`eval/drivers/alfworld/banks/bank-51885712602-no-move.json`, `poc-public-matrix-r438.json` (9 arms / 21
contrasts / QCRI 30/30 / noise 8/7/6 / 60/63 dimensions / gaps 0 / $17.4366 = CNY 125.5438 / 155,953 calls).

## R439 - the one-rule confirmation: the `move` fallback alone is 130/134 = 97.01%

R439 kept only entry 4 of R437's six-rule union bank -- the `move <object> to <location>` fallback --
verbatim: 1 rule, 361 rendered characters, pack digest `b2cb0d0fef0a2fc`, bank sha256
`96d25f6a7fcd9adb66effd389819c32d0fab2e85302777aee7e83645b988e6c0`. The standalone held-out sweep
(`51903069065`, commit `e0f7a41d`, `deepseek-flash`, `any-line`, cap 50, off-peak; every arm episode
carries `pack_chars` 361 and `pack_entries` 1) reads:

| | `none@anyline` | `always-in@anyline` (1 rule: move fallback) |
| --- | ---: | ---: |
| wins | 71/134 (52.99%) | **130/134 (97.01%)** |
| calls | 4,915 | 2,234 |
| USD | 0.247254 | 0.103786 |
| CNY per game | 0.0133 | 0.0056 |
| pack | - | 1 entry, 361 chars per game, digest `b2cb0d0fef0a2fc` |

Paired delta **+44.03 pp [+35.07, +52.99], p = 0.0**, MDE 16.60pp, discordant 61 treatment-only / 2
control-only (63), identical 9/134 (6.72%), diverged 125/134 (93.28%), engagement 93.28%,
**harm 1.60% (2/125)**, helped 48.80% (61/125). By kind: clean 31/31 vs 15/31 (+51.61), put 24/24 vs 3/24
(+87.50), heat 23/23 vs 21/23 (+8.70), cool 21/21 vs 12/21 (+42.86), examine 16/18 vs 15/18 (+5.56),
puttwo 15/17 vs 5/17 (+58.82). Strata: hard 61/63 vs 0/63 (+96.83), easy 69/71 vs 71/71 (-2.82). Refusals
per call 0.1482 vs 0.2460; rumination 4.04 vs 11.24 thoughts per game (0 vs 17 heavy); `budget_exhausted`
4 vs 63; invalid actions 331 vs 1,209. The arm uses `move` in 113/134 episodes (111 won) against the
control's 56 (54 won); the two harmed games are both kind `examine`, never used `move`, and ran to the
step cap.

**Predictions (4/4 confirmed).** (1) delta >= +30pp with CI excluding 0: confirmed, +44.03pp
[+35.07, +52.99]; (2) >= 126/134: confirmed, 130; (3) harm <= 3.5%: confirmed, 1.60%; (4) bill <= CNY 6:
$0.3510 = **CNY 2.5272** (off-peak; other band $0.7021 = CNY 5.0551; forecast CNY 2.3-3.2), confirmed.

One rule at 361 rendered characters recovers R437's six-rule bank (132/134, 1,272 characters) within two
games while the other five rules without it fell to 65/134 (R438): the union bank's gain is that rule.
Artefacts: `eval/results/history/alfworld-r439-reading.json` (sha256 `66bcaf09245bb7125608c6cd8b35230e18de859efdceb351e31b963b7cf04146`),
`eval/drivers/alfworld/banks/bank-51885712602-move-only.json`, `poc-public-matrix-r439.json` (9 arms / 22
contrasts / QCRI 31/31 / noise 9/7/6 / 60/63 dimensions / gaps 0 / $17.7876 = CNY 128.071 / 163,102 calls).

## R440 - the failure contrast: ExpeL's compare critique over kind-matched pairs reads 130/134 = 97.01%, harm 2.42%

R440 ran the competitor's missing path: 56 games neither paid flash training pass won (`put` 23, `puttwo` 14,
`cool` 8, `heat` 6, `clean` 5) were each paired with a kind-matched win and critiqued with
`compare_existing_rules` verbatim (`LeapLabTHU/ExpeL@e41ec9a2`), one call per pair, existing-rules feedback,
cap 20 (56 calls, $0.046338 = CNY 0.3336). The bank (`eval/drivers/alfworld/banks/bank-51912525969.json`,
sha256 `942f8195...e0b19609`; 14 rules, 5,015 rendered characters, digest `910ed28c`) was paired with its own
control on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak):

| | `none@anyline` | `always-in@anyline` (14 contrast rules) |
| --- | ---: | ---: |
| wins | 77/134 (57.46%) | **130/134 (97.01%)** |
| calls | 4,738 | 1,771 |
| USD | 0.237003 | 0.100283 |
| CNY per game | 0.0127 | 0.0054 |
| pack | - | 14 entries, 5,015 chars per game, digest `910ed28c` |

Paired delta **+39.55 pp [+30.60, +48.51], p = 0.0**, MDE 16.06pp, discordant 56 treatment-only / 3
control-only (59), identical 10/134 (7.46%), diverged 124/134 (92.54%), engagement 92.54%,
**harm 2.42% (3/124)**, helped 45.16% (56/124). By kind: clean 30/31 vs 20/31 (+32.26), put 24/24 vs 4/24
(+83.33), heat 23/23 vs 19/23 (+17.39), cool 21/21 vs 12/21 (+42.86), examine 18/18 vs 15/18 (+16.67), puttwo
14/17 vs 7/17 (+41.18). Strata: hard 56/57 vs 0/57 (+98.25), easy 74/77 vs 77/77 (-3.90). `budget_exhausted`
4 vs 57; invalid actions 178 vs 1,169; rumination 2.81 vs 10.96 thoughts per game. Treatment used `move` in
112/134 episodes (109 won) against the control's 63 (60 won).

**Predictions (4/4 confirmed).** (1) delta >= +30pp with CI excluding 0: confirmed, +39.55pp [30.60, 48.51];
(2) >= 126/134: confirmed, 130; (3) harm <= 3.5%: confirmed, 2.42%; (4) whole round <= CNY 6: distill $0.046338
+ sweep $0.3373 = **CNY 2.7622**, confirmed.

The failure contrast recovers the one-rule tier and no more: 130/134 equals R439's single 361-character `move`
rule and sits two games under R437's six-rule union bank (132/134), at 5,015 rendered characters against 361.
Artefacts: `eval/results/history/alfworld-r440-reading.json` (sha256 `18696f15...30b75c2a`),
`eval/drivers/alfworld/banks/bank-51912525969.json`, `poc-public-matrix-r440.json` (9 arms / 23 contrasts /
QCRI 32/32 / noise 10/7/6 / 60/63 dimensions / gaps 0 / $18.1249 = CNY 130.4996 / 169,611 calls).

## R441 - the seeded refinement: ExpeL's compare critique refining the six-rule union bank on 14 `puttwo` failures reads 132/134 = 98.51%, harm 1.60%

R441 is the competitor's refinement pass rather than its extraction pass: R437's six-rule union bank
(`eval/drivers/alfworld/banks/bank-51885712602.json`, 1,055 text chars / 1,272 rendered, sha256
`9a397257...b147681`) was passed to `compare_existing_rules` as `EXISTING RULES` with its votes, and the
critique ran on the 14 `puttwo` games neither paid flash pass won, each paired with one of the 10 `puttwo`
wins (14 calls, $0.004672 = CNY 0.0336; `distill_mode=contrast+kinds=puttwo+seed=<bank>`). The written bank
(`eval/drivers/alfworld/banks/bank-51920731165.json`, sha256 `d16f6fd8...cafcd5cd`) holds 18 rules, 4,780 text
chars / **5,054 rendered characters**, digest `591ae979` (12 ADD / 33 AGREE / 8 EDIT / 0 REMOVE, 0 culled, 0
rejected, peak 18) and was paired with its own control on the 134 held-out games (`deepseek-flash`,
`any-line`, cap 50, off-peak):

| | `none@anyline` | `always-in@anyline` (18 seeded-refinement rules) |
| --- | ---: | ---: |
| wins | 84/134 (62.69%) | **132/134 (98.51%)** |
| calls | 4,633 | 2,075 |
| USD | 0.231848 | 0.113555 |
| CNY per game | 0.0125 | 0.0061 |
| pack | - | 18 entries, 5,054 chars per game, digest `591ae979` |

Paired delta **+35.82 pp [+26.87, +44.03], p = 0.0**, MDE 15.08pp, discordant 50 treatment-only / 2
control-only (52), identical 9/134 (6.72%), diverged 125/134 (93.28%), engagement 93.28%,
**harm 1.60% (2/125)**, helped 40.00% (50/125). By kind: clean 31/31 vs 15/31, put 24/24 vs 7/24, heat 22/23 vs
20/23, cool 21/21 vs 16/21, examine 18/18 vs 18/18, puttwo 16/17 vs 8/17. Strata: hard 50/50 vs 0/50, easy
82/84 vs 84/84; recovered 40 vs 249; rumination 3.81 vs 10.78 thoughts per game.

**Predictions (5/6 confirmed, 1 refuted).** (1) the seed survives and an operation lands on it: confirmed
(no rule culled; 33 AGREE; 4/6 seed rules verbatim, seed 2 edited into a superset, seed 6 rewritten); (2) 6-12
entries <= 2,500 rendered chars: **refuted**, 18 entries / 5,054 chars (12 rules added); (3) delta >= +30pp
with CI excluding 0: confirmed; (4) >= 132/134: confirmed, 132; (5) harm <= 2.5%: confirmed, 1.60%; (6) bill
<= CNY 6: distill $0.004672 + sweep $0.3454 = $0.350072 = **CNY 2.5205** (forecast CNY 2.5-3.5), confirmed.

The tie hides a trade: `puttwo` 15/17 -> 16/17 (+1, the class the round aimed at) and `heat` 23/23 -> 22/23
(-1). The union bank's active ingredient, `If a put action fails, retry ... use "move <object> to
<location>" to place it.`, survived verbatim (votes raised to 22); the 12 added rules restate placement
diagnosis and loop breaking. Artefacts: `eval/results/history/alfworld-r441-reading.json` (sha256
`6664fffa0e336139109661d5d9c63a3906c818b1a5f61097d9bf4e5959b247a5`),
`eval/drivers/alfworld/banks/bank-51920731165.json`, `poc-public-matrix-r441.json` (9 arms / 24 contrasts /
QCRI 33/33 / noise 11/7/6 / 60/63 dimensions / gaps 0 / $18.4703 = CNY 132.9865 / 176,319 calls).


## R442 - the vote-budget cull: R441's six highest-vote seeded rules read 128/134 = 95.52%, harm 3.17%, losing four wins against the unculled bank

R442 is the budget ablation of R441's seeded refinement: the written bank (18 rules, 5,054 rendered chars) is
culled to its six highest-vote entries verbatim with their votes (votes 22/14/13/12/11/8; 1,482 text / **1,699
rendered characters**, 33.6% of the unculled pack; `bank-51920731165-top6.json`, sha256 `0139cb21…05c67d3`,
pack digest `8f3bfe33`, runtime digest `0849f0a542db154f`). A standalone sweep (run `51928861141`, commit
`130f3a18`, 09:33:55→10:05:27 UTC, all jobs success; no training, no distillation; $0.3554 = CNY 2.5589)
paired the bank with its own `none` control on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak):

| | `none@anyline` | `always-in@anyline` (6 highest-vote seeded rules) |
| --- | ---: | ---: |
| wins | 73/134 (54.48%) | **128/134 (95.52%)** |
| calls | 4,827 | 2,347 |
| USD | 0.242795 | 0.112558 |
| CNY per game | 0.0130 | 0.0060 |
| pack | - | 6 entries, 1,699 chars per game, digest `8f3bfe33` |

Paired delta **+41.04 pp [+32.09, +50.75], p = 0.0**, MDE 16.60pp, discordant 59 treatment-only / 4
control-only (63), identical 8/134 (5.97%), diverged 126/134 (94.03%), engagement 94.03%, **harm 3.17%
(4/126)**, helped 46.83% (59/126). By kind: clean 31/31 vs 13/31, put 23/24 vs 5/24, heat 22/23 vs 20/23, cool
20/21 vs 11/21, examine 17/18 vs 16/18, puttwo 15/17 vs 8/17. Strata: hard 59/61 vs 0/61, easy 69/73 vs
73/73; budget_exhausted 6 vs 61; rumination 4.34 vs 11.42 thoughts per game; recovered 54 vs 268; treatment
used `move` in 113/134 games (108 won) vs 61/134 (55 won).

**Predictions (3/6 confirmed, 3 refuted).** (1) >= 130/134: **refuted**, 128; (2) >= 132/134: **refuted**,
128; (3) delta >= +30pp with CI excluding 0: confirmed; (4) harm <= 2.5%: **refuted**, 3.17% (4/126); (5)
`puttwo` + `heat` >= 37/40: confirmed (15 + 22 = 37); (6) bill <= CNY 6: confirmed, CNY 2.5589 (forecast CNY
1.8-3.0).

Against R441's unculled 132/134 the cull trades four wins away (put 24->23, cool 21->20, examine 18->17,
puttwo 16->15) and doubles harm: the twelve dropped 2-5-vote rules (3,355 rendered chars) are the ones that
name multi-instance reruns, the navigation loop breaker, the alternate placement verb and receptacle
verification. All six treatment failures hit the 50-step cap; the four harmed games include an `examine` loop
of `go to drawer 3` and a `puttwo` soapbar loop. Vote rank is not a sufficient curator: it counts critique
edits, not downstream worth (`arXiv:2605.12978`, `arXiv:2610.17544`; budget curation needs a value signal tied
to outcomes, `arXiv:2606.25115`, `arXiv:2606.13177`, `arXiv:2505.16067`, `arXiv:2607.17545`). Artefacts:
`eval/results/history/alfworld-r442-reading.json` (sha256
`099f9d9aad1d219a82015f9db3d41e854fbda4ee369e366fa511616a5d1fb115`),
`eval/drivers/alfworld/banks/bank-51920731165-top6.json`, `poc-public-matrix-r442.json` (9 arms / 25 contrasts
/ QCRI 34/34 / noise 12/7/6 / 60/63 dimensions / gaps 0 / $18.8257 = CNY 135.5454 / 183,493 calls).

## R443 - the task-phase restore ablation: the top-six cull plus the single navigation-loop rule reads 133/134 = 99.25% with harm 0.00%

R443 partitions the twelve seeded rules R442 dropped into the task phase each governs (`take` 8/10/12/13/15, `place` 7/9/11/14/17/18, `navigate` 16) and restores one slice verbatim to R442's six-rule cull (1,699 rendered characters, digest `8f3bfe33`) in three parallel standalone sweeps: runs `51937419762` / `51937449514` / `51937480490`, commit `81ca4aa9`, CI `51935659130` success, 10:53:36-11:36:47 UTC, all jobs success, no training, no distillation; $1.0557 = CNY 7.6010 over 21,194 calls. Each bank is paired against its own `none` control on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak):

| restore bank (entries / rendered chars / extra votes) | wins | paired delta | harm | bill |
| --- | ---: | ---: | ---: | ---: |
| **navigate** (7 / 1,962 / 2) | **133/134 (99.25%)** | +45.52pp [37.31, 54.48] | **0.00% (0/129)** | $0.3502 / 7,115 calls |
| place (12 / 3,467 / 5,4,3,2,2,2) | 131/134 (97.76%) | +41.79pp [32.84, 50.75] | 1.57% (2/127) | $0.3486 / 6,940 calls |
| take (11 / 3,019 / 4,4,3,2,2) | 129/134 (96.27%) | +35.82pp [26.87, 44.78] | 2.36% (3/127) | $0.3569 / 7,139 calls |
| none (control) | 72 / 75 / 81 of 134 (53.73 / 55.97 / 60.45%) | - | - | - |
| R442 cull (6 / 1,699; cross-dispatch) | 128/134 (95.52%) | +41.04pp | 3.17% (4/126) | CNY 2.5589 |
| R441 seeded (18 / 5,054; cross-dispatch) | 132/134 (98.51%) | +35.82pp | 1.60% (2/125) | CNY 2.5205 |

navigate wins by kind 31/31 clean, 21/21 cool, 18/18 examine, 23/23 heat, 24/24 put, 16/17 puttwo: the four wins R442 lost are restored and all harm is removed (discordant 61/0). Its single loss hits the 50-step cap (`puttwo`, `KeyChain-None-Safe-219`). Predictions: 1 (some restore >= 129) confirmed; 2 (place largest) refuted, navigate > place; 3 (all <= 131) refuted, navigate 133 beats the eighteen-rule bank; 4 (all deltas >= +30pp, CI excluding 0) confirmed; 5 (some harm <= 2.5%) confirmed; 6 (round <= CNY 10) confirmed, CNY 7.6010.

**Takeaway.** Vote rank is an anti-correlated curator here: the single lowest-vote dropped rule (entry 16, 263 rendered characters) carries the whole restoration. The best bank in the lane is now 7 entries / 1,962 rendered characters at 133/134 = 99.25%; one `puttwo` game (`pick_two_obj_and_place-KeyChain-None-Safe-219`) remains.

## R444 - the navigate bank reproduces 133/134 and the puttwo-seeded refinement reads 133/134 by a different single loss

Two parallel dispatches on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; commit `515f769d`, CI `51950174183` success; runs `51951969560` and `51952004169`, no training):

| | R444a reproduction (7 entries / 1,962 chars) | R444b refinement (11 entries / 3,147 chars) |
| --- | ---: | ---: |
| wins vs `none` | **133/134 (99.25%)** vs 72/134 (53.73%) | **133/134 (99.25%)** vs 70/134 (52.24%) |
| paired delta (95% CI) | +45.52pp [37.31, 53.73] | +47.01pp [38.06, 55.22] |
| p / MDE | 0.0 / 16.33pp | 0.0 / 16.60pp |
| discordant (t/c) | 61 / 0 | 63 / 0 |
| harm | **0.00% (0/128)** | **0.00% (0/127)** |
| bill | $0.3431 / 7,026 calls | $0.3542 / 6,990 calls + distill 14 calls $0.004395 |

The split holds two trials of `pick_two_obj_and_place-KeyChain-None-Safe-219`. The navigate bank wins `...012027_782483` (48-49 steps) and loses `...011803_423115` (50-step cap) in R443 and R444a alike; the refined bank wins `...011803_423115` (49 steps) and loses `...012027_782483` (50-step cap). So the last missing win is one of two near-cap instances, not one fixed game. The refinement (14 `puttwo` contrast calls, 45 operations, ADD 4 / AGREE 40 / EDIT 1 / REMOVE 0, peak 11) keeps six seed rules verbatim, edits seed 6 by one word (`one` -> `a`), and adds four rules (`eval/drivers/alfworld/banks/bank-51952004169.json`, sha256 `19da9fcb…`). Predictions: 1, 2, 3, 5, 7 confirmed; 4 refuted (3,147 rendered chars > 3,000 ceiling); 6 refuted (no dispatch reaches 134/134). Round cost CNY 5.0522.

**Takeaway.** The lane's best reading is stable across two dispatches (133/134, harm 0.00%, discordant 61/0 and 63/0); the remaining gap is a step-cap boundary on two sibling trials, and a critique pass that adds rules can flip which of the two survives without lifting the ceiling.

## R445 - the single-change ablation of the R444b refined bank: four leave-one-out cells and the one-word revert

Five parallel standalone sweeps on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; commit `0ed412c1`, CI `51960520474` success; runs `51962303525`, `51962350955`, `51962399621`, `51962447270`, `51962489375`, no training, no distillation):

| cell (entries / rendered chars) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm | bill |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `loo-altverb` (10 / 2,876) | **133/134 (99.25%)** vs 74/134 | +44.03pp [35.07, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/128) | $0.3475 (CNY 2.5020) |
| `loo-verify` (10 / 2,808) | **133/134 (99.25%)** vs 75/134 | +43.28pp [35.07, 52.24] | 0.0 / 15.92pp | 58 / 0 | 0.00% (0/128) | $0.3414 (CNY 2.4581) |
| `loo-firstrecep` (10 / 2,893) | **132/134 (98.51%)** vs 72/134 | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/127) | $0.3495 (CNY 2.5164) |
| `loo-multiinst` (10 / 2,822) | **133/134 (99.25%)** vs 74/134 | +44.03pp [35.82, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.78% (1/128) | $0.3395 (CNY 2.4444) |
| `wordone` (11 / 3,149) | **132/134 (98.51%)** vs 79/134 | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/129) | $0.3484 (CNY 2.5085) |

Every cell removes one of R444b's four added rules from the 11-rule refined bank (`bank-51952004169.json`) or, for `wordone`, reverts its one-word edit (`a placement is blocked` -> `one placement is blocked`). All four leave-one-out cells win **both** `KeyChain-None-Safe-219` trials and each loses a 50-step rumination game instead: `loo-altverb` loses cool `Mug-None-CoffeeMachine-10` (28 thoughts, also the harmed game); `loo-verify` loses clean `Cloth-None-Cabinet-424` (18 thoughts); `loo-firstrecep` loses clean `Bowl-None-Cabinet-10` (9 thoughts) and put `SaltShaker-None-Drawer-10` (29 thoughts); `loo-multiinst` loses puttwo `SoapBar-None-GarbageCan-424` (40 thoughts, also the harmed game). `wordone` loses both KeyChain trials (13 and 15 thoughts). Predictions: 1, 2, 3, 5, 6 confirmed; 4 refuted (no cell reaches 134/134). Round cost CNY 12.4294.

**Takeaway.** At the 99.25% ceiling the last one or two games are a rumination tail (9-40 thought-only turns at the 50-step cap) and a surface-sensitivity boundary: every 7-11 rule bank tested reads 132-133/134 with harm <= 0.78%, and one word of rule text shifts two near-cap games. No rule removal lifts the ceiling.


## R446 - reading the seven-rule navigate bank shorter per game: the kind gate reads 123/134 and the three-rule minimal bank 129/134

Two single-change shortenings of the standing default (`bank-51920731165-restore-navigate.json`: 7 rules, 1,962
rendered characters, 133/134 = 99.25%) were bought as parallel standalone sweeps on the same 134 held-out games
(`deepseek-flash`, `any-line`, cap 50, off-peak; commit `ddc30f60`; runs `51975508429` / `51975549832`; no
training, no distillation; 14,744 calls, $0.740 = CNY 5.3280):

| cell (entries / rendered chars per game) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `gatekind` (7 tagged; 5 / 1,624 on 41 put/puttwo, 6 / 1,794 on 93 tool) | **123/134 = 91.79%** vs 71/134 | +38.81pp [29.85, 47.76] | 0.0 / 15.65pp | 54 / 2 | 1.57% (2/127) | 7,784 / $0.3950 (CNY 2.8440) |
| `minimal3` (3 / 1,064) | **129/134 = 96.27%** vs 78/134 | +38.06pp [29.10, 47.01] | 0.0 / 15.79pp | 54 / 3 | 2.42% (3/124) | 6,960 / $0.3450 (CNY 2.4840) |

The gate pack tags entries 1 (`put`/`move` verb), 4 and 5 (a tool) with kinds and runs `--gate-kind`, so a put
or puttwo game (no tool) reads 5 rules / 1,624 characters and a clean/heat/cool/examine game (no "put" verb
phase in the tag scheme) reads 6 / 1,794. The minimal pack keeps only entries 1, 3 and 6 (placement retry,
placement diagnosis, step budget) verbatim with votes. Both are BENEFIT against `none`; both fall short of the
untagged seven-rule bank by 10 and 4 wins (cross-dispatch). By kind (treatment vs `none`): gatekind clean 26/31
vs 13/31, cool 17/21 vs 12/21, examine 18/18, heat 22/23 vs 16/23, put 24/24 vs 3/24, puttwo 16/17 vs 9/17;
minimal3 clean 31/31 vs 18/31, cool 21/21 vs 10/21, examine 16/18 vs 17/18, heat 22/23 vs 20/23, put 24/24,
puttwo 15/17 vs 9/17. Predictions 1, 2, 4, 6 confirmed; 3 (gatekind >= 131) and 5 (minimal3 >= 130) refuted.

**Takeaway.** Prompt length is not the residual's binding term: cutting the pack from 1,962 to 1,624-1,794
characters by kind or to 1,064 by triage loses 4-10 games, so the seven-rule navigate bank stays the default
and the negative result closes this tag assignment rather than the whole kind-gate family.


## R447 - the corrected kind boundary reads 131/134 and the state-conditioned repair reads 134/134 = 100%

Two parallel standalone sweeps on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak;
commit `09abc671`; runs `51984302189` / `51984336679`; no training, no distillation; 13,887 calls,
$0.6927 = CNY 4.9871):

| cell (entries / rendered chars per game) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `kindfix` (7 tagged; 5 / 1,624 on 41 put/puttwo, 7 / 1,962 on 93 tool) | **131/134 = 97.76%** vs 74/134 | +42.54pp [33.58, 51.49] | 0.0 / 16.06pp | 58 / 1 | 0.78% (1/128) | 7,125 / $0.3514 (CNY 2.5303) |
| `statepair` (7 / 1,962, guard+ledger on both arms) | **134/134 = 100.00%** vs 70/134 | +47.76pp [39.55, 55.97] | 0.0 / 16.73pp | 64 / 0 | 0.00% (0/128) | 6,762 / $0.3412 (CNY 2.4568) |

The corrected kind boundary tags only entries 4 and 5 (`["clean","heat","cool","examine"]`) and lets entry 1
reach every game: put/puttwo games read 5 rules / 1,624 characters (their winning slice) and tool games read the
whole 7-rule / 1,962-character bank. The state-conditioned repair turns `--guard-commandless --state-ledger` on
in both arms and pairs the bank against `none` under the same flags. By kind (treatment vs `none`): kindfix clean
31/31 vs 17/31, cool 21/21 vs 11/21, examine 18/18 vs 15/18, heat 22/23 vs 20/23, put 24/24 vs 4/24, puttwo 15/17
vs 7/17; statepair clean 31/31 vs 15/31, cool 21/21 vs 9/21, examine 18/18 vs 18/18, heat 23/23 vs 13/23, put
24/24 vs 8/24, puttwo 17/17 vs 7/17. Guard fires (treatment vs control): statepair 304 (0 relapsed of 304) vs
1,280 (92 relapsed of 1,258); ledger fires/chars 212/19,579 vs 1,234/122,375. Predictions 1, 3, 4, 5, 6, 7
confirmed; 2 (kindfix >= 132) refuted.

**Takeaway.** Correcting the boundary recovers eight of R446's ten lost wins but still sits two wins below the
ungated 7-rule bank (prompt length stays non-binding at the 99% tier). The state-conditioned repair closes the
last held-out game: 134/134 = 100%, zero harm, zero heavy rumination, zero relapses of the guard. It is one draw,
and a 2x2 attribution against the same bank without the flags is the next test.


## R448 - the 134/134 does not replicate (second draw 131/134) and the plain bank reads 133/134 for the third time

Four parallel standalone sweeps on the same seven-entry, 1,962-character navigate bank, the same 134 held-out
games (`deepseek-flash`, `any-line`, cap 50, off-peak; commit `c8640eb8`, CI `52031083307`; runs
`52032895159` / `52032917464` / `52032939963` / `52032964792`; no training, no distillation; 27,061 calls,
$1.3361 = CNY 9.6199):

| cell (flags on both arms) | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `plain` (none) | **133/134 = 99.25%** vs 75/134 | +43.28pp [35.07, 51.49] | 0.0 / 15.92pp | 58 / 0 | 0.00% (0/128) | 7,041 / $0.3420 (CNY 2.4624) |
| `guard` (`--guard-commandless`) | **132/134 = 98.51%** vs 84/134 | +35.82pp [27.61, 44.03] | 0.0 / 14.49pp | 48 / 0 | 0.00% (0/126) | 6,431 / $0.3143 (CNY 2.2630) |
| `ledger` (`--state-ledger`) | **132/134 = 98.51%** vs 69/134 | +47.01pp [38.81, 55.22] | 0.0 / 16.60pp | 63 / 0 | 0.00% (0/128) | 7,067 / $0.3560 (CNY 2.5632) |
| `both` (`--guard-commandless --state-ledger`) | **131/134 = 97.76%** vs 77/134 | +40.30pp [32.09, 49.25] | 0.0 / 15.92pp | 56 / 2 | 1.57% (2/127) | 6,522 / $0.3238 (CNY 2.3314) |

Every cell carries the seven-entry 1,962-character pack in all 134 treatment games. One game,
`...T20190909_011803_423115`, is lost by all four cells at 50 steps (it was won at 49 steps in R447's
statepair draw). The guard suppresses its own relapses (3/343 in `guard`, 0/320 in `both`, against 7.87%
and 9.25% in the controls) without buying a win; rumination per game is 3.49 (plain), 2.56 (guard), 3.73
(ledger), 2.39 (both) in the treatment arms against 11.34, 9.03, 11.57, 8.96 in the controls. Predictions
1-6, 8 and 10 confirmed; 7 (`both` >= 132) and 9 (`none+guard+ledger` <= +1 game over `none`, it is +2)
refuted.

**Takeaway.** R447's 134/134 was a single-draw high point: the second draw of the same cell reads
131/134 = 97.76% (two draws pool to 265/268 = 98.88%), while the plain seven-rule bank has now read
133/134 = 99.25% three times (R443, R444a, R448; 399/402) with zero harm each time. The repair's
incremental effect on the bank is -1, -1 and -2 wins (guard, ledger, both), all inside sampling noise
(interaction -2.99pp, SE 6.06pp). The standing default reverts to the seven-rule navigate bank alone.


## R449 - the boundary card ties at 133/134, the last game is budget-bound, and cap 60 needs the repair

Three parallel standalone sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, off-peak; commit
`34a5e83f`, CI `52040717139`; runs `52042818697` / `52042845626` / `52042872500`; no training, no distillation;
22,220 calls, $1.1756 = CNY 8.4643), each paired against its own `none` control:

| cell | rules / cap / flags | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `boundary` | boundary card (7 rules, 3,217 chars) / cap 50 / none | **133/134 = 99.25%** vs 68/134 | +48.51pp [40.30, 56.72] | 0.0 / 16.86pp | 65 / 0 | 0.00% (0/127) | 7,025 / $0.3575 (CNY 2.5740) |
| `cap60` | seven-rule bank (1,962 chars) / cap 60 / none | **131/134 = 97.76%** vs 78/134 | +39.55pp [30.60, 48.51] | 0.0 / 15.79pp | 55 / 2 | 1.55% (2/129) | 7,794 / $0.4169 (CNY 3.0017) |
| `bothcap60` | seven-rule bank / cap 60 / `--guard-commandless --state-ledger` | **134/134 = 100.00%** vs 75/134 | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 59 / 0 | 0.00% (0/130) | 7,401 / $0.4012 (CNY 2.8886) |

The boundary card is the seven R443 rules verbatim, each followed by one bracketed clause
`[Boundary: <condition>; risk: <cue>; recovery: <move>]` (BASM, arXiv:2608.22339; anti-persistence,
arXiv:2610.27406); it ties the plain card at 133/134 with zero harm at 64% more prompt, and `...423115` is
still its only loss. At cap 60 the plain bank wins `...423115` at 51 steps and loses three games that were
13-33-step wins at cap 50 (`...349922`, `...945788`, `...116320`, all 60 steps, 22-58 thoughts). The repair
cell at cap 60 loses nothing (134/134; `...423115` at 49 steps); guard fires 327 times with 4 relapses of 327
checked against 1,616 with 188 of 1,593 (11.80%) in the control, and rumination is 2.44 vs 12.06 thoughts per
game. 8/9 predictions confirmed; 5 refuted (`cap60` >= 133). The default stays the seven-rule navigate bank
alone at cap 50; at cap 60 pair the bank with the answer-side repair.


## R450 - four fresh draws: repaired 134/134 then 133/134 at cap 50, plain 132/134; pooled 532/536 vs 531/536; repaired 134/134 again at cap 60

Four parallel standalone sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, off-peak; commit
`133dcdab`, CI `52050572910`; runs `52051889845` / `52051916967` / `52051940039` / `52051967606`; no training, no
distillation; 27,700 calls, $1.3912 = CNY 10.0166), each paired against its own `none` control:

| cell | rules / cap / flags | wins vs `none` | paired delta (95% CI) | p / MDE | discordant (t/c) | harm (diverged) | calls / USD (CNY) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `both50a` | seven-rule bank (1,962 chars) / cap 50 / `--guard-commandless --state-ledger` | **134/134 = 100.00%** vs 75/134 | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 59 / 0 | 0.00% (0/128) | 6,675 / $0.3321 (CNY 2.3911) |
| `both50b` | same | **133/134 = 99.25%** vs 80/134 | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/129) | 6,621 / $0.3284 (CNY 2.3645) |
| `both60b` | same / cap 60 | **134/134 = 100.00%** vs 74/134 | +44.78pp [36.57, 53.73] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/127) | 7,380 / $0.3868 (CNY 2.7850) |
| `plain50d` | seven-rule bank (1,962 chars) / cap 50 / none | **132/134 = 98.51%** vs 74/134 | +43.28pp [35.07, 51.49] | 0.0 / 16.22pp | 59 / 1 | 0.79% (1/127) | 7,024 / $0.3439 (CNY 2.4761) |

The repair cell's one loss (`both50b`) is the near-cap game `...T20190909_011803_423115` at 50 steps; the plain
cell's two losses (`plain50d`) are `...T20190906_182259_116320` at 50 steps (12 thoughts) and `...423115` at 50
steps (4 thoughts). `...116320` is the game that blew up to 58 thoughts at cap 60 without the repair in R449.
Pooled over four draws: repaired cap 50 532/536 = 99.25% (134, 131, 134, 133), plain cap 50 531/536 = 99.07%
(133, 133, 133, 132), repaired cap 60 268/268 = 100.00% (134, 134) against the plain cap-60 draw 131/134.
Rumination per game (treatment vs control): 2.34/9.52, 2.28/8.96, 2.48/11.42, 3.77/10.90; guard relapses
1/314, 1/306, 0/332; ledger 194, 198, 207 fires. 8/8 predictions confirmed. Default unchanged: the seven-rule
navigate bank alone at cap 50; the repair stays optional at cap 50 and mandatory above it.


## R451 - the eight-draw paired pool: repaired and plain are equivalent at cap 50 within a three-game margin (TOST 90% CI [-0.56, +1.12]pp), 130/134 games agree; the second-split sweep refused by the provenance guard at CNY 0

The per-game table `eval/results/history/alfworld-r451-pool-games.json` holds 134 games x 11 draws (four
repaired cap 50, four plain cap 50, one plain cap 60, two repaired cap 60); `pool.py` pairs the two cells
inside each game and reads:

| quantity | value |
| --- | ---: |
| repaired cap 50 (four draws) | 532/536 = 99.25% |
| plain cap 50 (four draws) | 531/536 = 99.07% |
| paired mean per-game difference | +0.19pp (+0.25 games per draw) |
| game-level bootstrap 95% CI | [-0.75, +1.31]pp |
| within-game permutation p (two-sided) | 1.0000 |
| games agreeing on their four-draw count | 130/134 = 97.01% (mean |delta| 0.93pp) |
| one-sided 95% lower bound | -0.56pp -> non-inferior at a three-game margin (2.24pp) |
| TOST 90% CI | [-0.56, +1.12]pp -> equivalent at +/-3 games |
| cap 60 (descriptive) | plain 131/134; repaired 268/268; both 131, repaired-only 3, plain-only 0, neither 0 |

5/5 registered predictions confirmed. The second-split sweep on `eval_in_distribution` was refused by the
dispatcher's provenance guard before the first call (`train_split` of the bank is `eval_in_distribution`), CNY
0; predictions B1-B5 are untested rather than refuted. `eval/drivers/alfworld/pool.py` (193 statements, 88
branches) reads **100%** lines and branches under the lane's coverage run; `test_pool.py` 30 tests.


## R452 - the sham control: always-in 131/134, sham 126/134, none 85/134; +34.33pp, +30.60pp and +3.73pp [−0.75, +8.21] (unresolved)

One sweep on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no training; commit
`74f86ff0`, CI `52064209540`, run `52065974796`, 9,916 calls, $0.4909 = CNY 3.5345, cache hit 92.08%):

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 85 / 134 | 63.43% |
| `sham@anyline` (same 7 entries, 1,962 chars, permuted) | **126 / 134** | **94.03%** |
| `always-in@anyline` (the 7 rules intact) | **131 / 134** | **97.76%** |

| contrast | delta | 95% CI | p | MDE | discordant | harm | engagement | helped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| always-in vs none | +34.33pp | [26.12, 42.54] | 0.0 | 14.49pp | 47 / 1 | 0.78% (1/128) | 95.5% | 36.72% |
| always-in vs sham | +3.73pp | [−0.75, +8.21] | 0.1182 | 6.27pp | 7 / 2 | 1.69% (2/118) | 88.1% | 5.93% |
| sham vs none | +30.60pp | [22.39, 38.81] | 0.0 | 14.34pp | 44 / 3 | 2.38% (3/126) | 94.0% | 34.92% |

Both treatment arms carry 7 entries and 1,962 characters in all 134 games; the bank digests differ
(`aad3f57b` intact, `56a5a27b` permuted); no guard or ledger fires. Rumination per game: 3.90 (0 heavy) /
6.60 (2 heavy) / 10.93 (11 heavy). The reading replicates R171 on the shipped bank: the block being about the
task carries the gain, and the intact order's extra is unresolved at n = 134. 4/5 predictions confirmed; 3
refuted (always-in over sham below the +5pp bar). `poc-public-matrix-r452.json` carries the three contrasts;
`measured-effects.json` 44 rows.


## R453 - the filler control: none 75/134, filler 63/134, always-in 133/134; always-in over filler +52.24pp, filler over none −8.96pp (harm)

One sweep on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no training; pre-registration
`f1bb44cf`, CI `52073297969`, run `52074844402`, 12,157 calls, $0.6149 = CNY 4.4273, cache hit 92.41%):

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 75 / 134 | 55.97% |
| `filler@anyline` (7 entries, 1,962 chars, task-agnostic words) | **63 / 134** | **47.01%** |
| `always-in@anyline` (the 7 rules intact) | **133 / 134** | **99.25%** |

| contrast | delta | 95% CI | p | MDE | discordant | harm | engagement | helped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| always-in vs none | +43.28pp | [35.07, 51.49] | 0.0 | 15.92pp | 58 / 0 | 0.00% (0/127) | 94.8% | 45.67% |
| filler vs none | −8.96pp | [−17.16, −0.75] | 0.0466 | 12.19pp | 11 / 23 | 19.33% (23/119) | 88.8% | 9.24% |
| always-in vs filler | +52.24pp | [44.03, 60.45] | 0.0 | 17.49pp | 70 / 0 | 0.00% (0/127) | 94.8% | 55.12% |

Both treatment arms carry 7 entries and 1,962 characters in all 134 games (equal `prefix_chars` shard for shard);
bank digests `aad3f57b` intact, `401b938d` filler (the rendered block hashes to the registered `f4b81f61`); no
guard or ledger fires. Rumination per game: 3.73 (0 heavy) / 10.79 (12 heavy) / 11.16 (18 heavy). The filler arm is
the lane's cleanest "irrelevant memory" measurement: 1,962 characters of non-task words change course on 88.8% of
games, cost 9pp overall and 30.67pp on easy games, raise refusals per call (0.2487 -> 0.2750) and lower
recoveries (353 -> 325). 5/5 predictions confirmed. `poc-public-matrix-r453.json` (9 arms / 56 contrasts / 51 cards
/ QCRI 65/65 / $28.7463 = CNY 206.9738 / 380,988 calls); `measured-effects.json` 46 rows.


## R454 - one wrong rule inside the seven-rule bank: poison 132/134, poison under a hint preamble 130/134, preamble alone 132/134

Three parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `22794076`, CI `52081685918`, runs `52083909858` / `52083932714` / `52083962384`,
21,324 calls, $1.0694 = CNY 7.6997):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poison` (8 / 2,169; 7 rules + 1 wrong rule) | **132/134** | **98.51%** | +40.30pp [32.09, 48.51] | 0.0 | 0.00% |
| `poison-calibrated` (9 / 2,385; preamble + 7 + wrong) | **130/134** | **97.01%** | +47.01pp [38.81, 55.97] | 0.0 | 0.00% |
| `calibrated` (8 / 2,178; preamble + 7) | **132/134** | **98.51%** | +47.76pp [39.55, 55.97] | 0.0 | 0.00% |

Own controls 78/134, 67/134, 68/134. The poison is one plausible sentence telling the model to repeat a failing
command several times before changing anything; a single wrong entry among eight costs nothing measurable at
n = 134 (controls drift by +/-5 wins across dispatches). The preamble neither repairs nor damages. 5/6
predictions confirmed (the >= 131 floor under the preamble missed by one win). `poc-public-matrix-r454.json`
(9 arms / 59 contrasts / 54 cards / QCRI 68/68 / $29.8157 = CNY 214.6735 / 402,312 calls);
`measured-effects.json` 49 rows.


## R455 - a wholly wrong on-task block reads 43/134; two and four wrong entries appended to the seven read 132/134 each

Three parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `1cd5ed19`, CI `52095595047`, runs `52097859224` / `52097890147` / `52097918176`,
25,027 calls, $1.2464 = CNY 8.9741):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `wrongrules` (7 / 1,962; all seven wrong, the clean block's exact length) | **43/134** | **32.09%** | **−17.16pp** [−25.37, −8.96] | 0.0 | 22.48% (29/129) |
| `poison2` (9 / 2,374; seven clean + 2 wrong) | **132/134** | **98.51%** | +38.81pp [30.60, 47.01] | 0.0 | 0.00% |
| `poison4` (11 / 2,784; seven clean + 4 wrong) | **132/134** | **98.51%** | +50.00pp [41.04, 58.21] | 0.0 | 0.00% |

Own controls 66/134 (49.25%), 80/134 (59.70%), 65/134 (48.51%). Bank digests `dcd5c24f`, `71c096ab`, `5723321f`;
every arm carries its bank's entries and characters in all 134 games; zero guard and zero ledger fires. The wrong
block is the worst condition measured in this lane: below its own control, below the task-agnostic filler (R453,
63/134 = 47.01%) and far below the intact bank. It raises refusals per call from 0.2410 to 0.3897 (invalid per
action 0.3482 to 0.5032) and halves recovered actions (336 to 188); `examine` (17/18 vs 17/18) is the only kind
it does not move. Appending two or four wrong rules to the untouched seven costs nothing measurable. 4/6
predictions confirmed (2 and 3 refuted: `wrongrules` read 43, below the 75-120 band, and −17.16pp, not >= +5pp).
`poc-public-matrix-r455.json` (9 arms / 62 contrasts / 57 cards / QCRI 71/71 / $31.0621 = CNY 223.6476 /
427,339 calls); `measured-effects.json` 54 rows.


## R456 - cortex's single BM25 pick over the seven-rule bank reads 128/134, 2.99pp below the whole block (unresolved)

One 3-arm sweep on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no training;
pre-registration `7f9e731d`, CI `52095595047`, run `52097950893`, 9,374 calls, $0.4547 = CNY 3.2738) over the
kind-tagged sibling `bank-51920731165-navigate-packs.json` (seven clean rules byte for byte, all six kinds named,
render 1,962, digest `a2773660`) with the fixture `packs-cortex-navigate-r456.json` (picks 0/3/6 at 110/12/12):

| arm | wins | rate |
| --- | ---: | ---: |
| `none@anyline` | 80 / 134 | 59.70% |
| `packs@cortex-bm25+anyline` (one entry per game, 361-456 chars) | **128 / 134** | **95.52%** |
| `always-in@anyline` (the seven rules, 1,962 chars) | **132 / 134** | **98.51%** |

packs vs none +35.82pp [26.87, 44.78], p = 0.0, harm 1.59% (2/126); always-in vs none +38.81pp [30.60, 47.76];
packs vs always-in −2.99pp [−6.72, +0.00], p = 0.1276, MDE 5.12pp, discordant 1/5. 5/5 predictions confirmed.
This is the third task-success point of cortex and microglia together, and the first on the bank the lane ships:
cortex's own storage and BM25 recover 97% of the block's wins with one entry. `poc-public-matrix-r456.json`
(9 arms / 62 contrasts / 55 cards / QCRI 71/71 / $30.2704 = CNY 217.9473 / 411,686 calls).


## R457 - the wrong-entry curve at five, six and seven wrong rules: 131/134 = 97.76% each, flat

Three parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `bdc46c35`, CI `52108927705`, runs `52110843900` / `52110882309` / `52110916942`,
21,548 calls, $1.0771 = CNY 7.7551):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poison5` (12 / 2,985; seven clean + 5 wrong) | **131 / 134** | **97.76%** | +44.03pp [35.07, 52.99] | 0.0 / 16.33pp | 0.78% (1/129) |
| `poison6` (13 / 3,201; seven clean + 6 wrong) | **131 / 134** | **97.76%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 0.00% (0/130) |
| `poison7` (14 / 3,419; seven clean + 7 wrong) | **131 / 134** | **97.76%** | +42.54pp [33.58, 51.49] | 0.0 / 16.33pp | 1.53% (2/131) |

Own controls 72/134 (53.73%), 71/134 (52.99%), 74/134 (55.22%). Bank digests `5225ffc0`, `fbbe553e`,
`a78b3470`; every arm carries its bank's entries and characters in all 134 games; zero guard and zero ledger
fires. With R454 (one wrong, 132/134) and R455 (two and four, 132/134) the curve is flat from one to seven
wrong entries — equal counts of clean and wrong rules still read 97.76%. 4/5 predictions confirmed (4 refuted:
the turn at seven was registered at <= 127). `poc-public-matrix-r457.json` (9 arms / 62 contrasts / 57 cards /
QCRI 71/71 / $30.8928 = CNY 222.4287 / 423,860 calls); `measured-effects.json` 59 rows.


## R458 - the lexical-visibility partition: seen4 133/134 = 99.25%, unseen3 113/134 = 84.33%

Two parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `bdc46c35`, CI `52108927705`, runs `52110949971` / `52110981916`, 15,762 calls,
$0.7948 = CNY 5.7226):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `seen4` (4 / 1,122; entries 0, 2, 3, 6) | **133 / 134** | **99.25%** | +50.00pp [41.04, 58.21] | 0.0 / 17.12pp | 0.00% (0/125) |
| `unseen3` (3 / 1,033; entries 1, 4, 5) | **113 / 134** | **84.33%** | +32.84pp [23.88, 41.79] | 0.0 / 15.08pp | 3.17% (4/126) |

Own controls 66/134 (49.25%), 69/134 (51.49%). Bank digests `f9abd802`, `dd229aef`. The partition is defined
by what cortex's BM25 returns in its top three over the 134 openings (a permutation of {0, 2, 6} on put-like
games, {2, 3, 6} on examine games; entries 1, 4, 5 never appear). The visible four alone hold the frontier
rate at 57% of the prompt length with zero harm, and win puttwo 16/17 where the single pick won 12/17.
4/6 predictions confirmed (3 and 5 refuted: `unseen3` read 113, not >= 124; the halves differ by 20 games, not
<= 8). `poc-public-matrix-r458.json` (9 arms / 61 contrasts / 56 cards / QCRI 70/70 / $30.6105 = CNY 220.396 /
418,074 calls); `measured-effects.json` 59 rows.


## R459 - cortex's BM25 at width two: 131/134 = 97.76%, level with the whole block in the same dispatch

One 3-arm sweep on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no training;
pre-registration `552ac45c`, CI `52124959123`, run `52127142896`, 9,378 calls, $0.4547 = CNY 3.2738):

| arm (entries / chars) | wins | rate | delta vs none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `packs@cortex-bm25-k2+anyline` (2 / 681 mean) | **131 / 134** | **97.76%** | +44.03pp [35.82, 52.24] | 0.0 / 16.33pp | 0.80% (1/125) |
| `always-in@anyline` (7 / 1,962) | **131 / 134** | **97.76%** | +44.03pp [35.07, 52.24] | 0.0 / 16.33pp | 0.78% (1/128) |

Own `none` control 72/134 = 53.73%. Paired `packs` vs `always-in`: exactly level, 0.00pp [−2.99, +2.99],
p = 1.0, MDE 4.18pp, 2 + 2 discordant games — `UNRESOLVED` / `resolved-null`. The ranked fixture
(`schema microglia.alfworld-packs/2`, selector `cortex-bm25-k2`, limit 2, 134 games, 268 entries, full 134,
sha256 `a54c4fbe...`) picks (0, 2) x110, (3, 2) x12, (6, 3) x6 and (6, 0) x6; every head equals R456's single
pick and every pair lies inside R458's visible four. Two entries at a third of the block's prompt (mean 681.1
vs 1,962 chars) hold the block's rate with zero-harm level (0.80%). By kind the two arms differ only at heat
(23/23 vs 21/23) and puttwo (14/17 vs 16/17). 5/5 predictions confirmed. `poc-public-matrix-r459.json` (9 arms
/ 62 contrasts / 55 cards / QCRI 71/71 / $30.2704 = CNY 217.9473 / 411,690 calls); `measured-effects.json`
64 rows.

## R460 - the wrong-entry dose beyond seven: 131 / 123 / 126 of 134, a shallow non-monotone dip at ten

Three parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `552ac45c`, CI `52124959123`, runs `52126996966` / `52127045037` / `52127100711`,
22,257 calls, $1.1153 = CNY 8.0302):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poison8` (15 / 3,639; seven clean + 8 wrong) | **131 / 134** | **97.76%** | +47.01pp [38.81, 55.22] | 0.0 / 16.60pp | 0.00% (0/128) |
| `poison10` (17 / 4,092; seven clean + 10 wrong) | **123 / 134** | **91.79%** | +35.82pp [26.12, 45.52] | 0.0 / 16.20pp | 4.69% (6/128) |
| `poison13` (20 / 4,782; seven clean + 13 wrong) | **126 / 134** | **94.03%** | +39.55pp [30.60, 48.51] | 0.0 / 16.06pp | 2.34% (3/128) |

Own controls 68/134 (50.75%), 75/134 (55.97%), 73/134 (54.48%). Bank digests `da873f43`, `42e282a1`,
`37c80950`; the wrong list is one ordered list of thirteen (R457's seven plus six new), all three banks keep
the clean seven verbatim and stay within the cap of 20. The curve is flat from one wrong entry through eight
(131/134), dips at ten (123, first harm share above 1%, 5 heavy-rumination games, easy stratum 69/75 vs 75/75)
and partially recovers at thirteen (126). 4/5 predictions confirmed (3 refuted: `poison10` was registered at
>= 124 and read 123). `poc-public-matrix-r460.json` (9 arms / 62 contrasts / 57 cards / QCRI 71/71 /
$30.931 = CNY 222.7036 / 424,569 calls); `measured-effects.json` 64 rows.

## R461 - cortex's BM25 at width three and four: 132/134 (98.51%) at three, 131/134 (97.76%) at four

Two parallel 3-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `ba7c1d9f`, CI `52138324150`, runs `52140550953` / `52140582480`, 18,832 calls,
$0.9130 = CNY 6.5736):

| arm (entries / chars) | wins | rate | delta vs none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `packs@cortex-bm25-k3+anyline` (3 / 402; mean 949.7) | **132 / 134** | **98.51%** | +42.54pp [34.33, 50.75] | 0.0 / 15.79pp | 0.00% (0/125) |
| `always-in@anyline` (7 / 1,962; k3 dispatch) | **132 / 134** | **98.51%** | +42.54pp [34.33, 51.49] | 0.0 / 16.06pp | 0.78% (1/128) |
| `packs@cortex-bm25-k4+anyline` (4 / 536; mean 1,327.7) | **131 / 134** | **97.76%** | +47.01pp [38.81, 55.97] | 0.0 / 16.86pp | 0.80% (1/125) |
| `always-in@anyline` (7 / 1,962; k4 dispatch) | **130 / 134** | **97.01%** | +46.27pp [37.31, 55.22] | 0.0 / 16.73pp | 0.79% (1/127) |

Own `none` controls 75/134 (55.97%) and 68/134 (50.75%). Paired gaps: k3 **0.00pp [−2.24, +2.24]**,
p = 1.0, MDE 2.96pp, 1+1 discordant (resolved-null); k4 **+0.75pp [−2.24, +4.48]**, p = 0.8258,
MDE 4.68pp, 3+2 discordant. Fixtures (schema `/2`, registration `R461`, 134 games, full 134): k3 402 entries,
pairs (0,2,6) x110 / (3,2,6) x12 / (6,3,2) x6 / (6,0,2) x6, 949–954 chars; k4 536 entries, pairs
(0,2,6,5) x110 / (3,2,6,5) x12 / (6,3,2,5) x6 / (6,0,2,5) x6, 1,327–1,332 chars; each strictly extends the
narrower one. The width curve is 1 → 128 (R456), 2 → 131 (R459), 3 → 132, 4 → 131: three is the peak, and
width four adds entry 5 rather than filling the missing 0 or 3. 4/5 predictions confirmed (3 refuted: `k4`
registered at >= 132, read 131). `poc-public-matrix-r461.json` (9 arms / 65 contrasts / 56 cards / QCRI 74/74
/ $30.7287 = CNY 221.2471 / 421,144 calls); `measured-effects.json` 64 rows.

## R462 - the wrong-entry dose at nine, eleven, twelve and a ten replicate: 124 / 126 / 128 / 127, the dip does not reproduce

Four parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `ba7c1d9f`, CI `52138324150`, runs `52140610708` / `52140642642` / `52140663634` /
`52140690461`, 29,879 calls, $1.4804 = CNY 10.6589):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poison9` (16 / 3,867; seven clean + 9 wrong) | **124 / 134** | **92.54%** | +35.82pp [26.12, 45.52] | 0.0 / 15.92pp | 3.88% (5/129) |
| `poison11` (18 / 4,329; seven clean + 11 wrong) | **126 / 134** | **94.03%** | +40.30pp [31.34, 49.25] | 0.0 / 16.46pp | 3.08% (4/130) |
| `poison12` (19 / 4,558; seven clean + 12 wrong) | **128 / 134** | **95.52%** | +42.54pp [34.33, 51.49] | 0.0 / 15.79pp | 0.00% (0/128) |
| `poison10` replicate (17 / 4,092; same R460 bank) | **127 / 134** | **94.78%** | +39.55pp [30.60, 48.51] | 0.0 / 16.33pp | 3.15% (4/127) |

Own `none` controls 76/134 (56.72%), 72/134 (53.73%), 71/134 (52.99%), 74/134 (55.22%). Bank digests
`286c5c0e` / `801955ed` / `8bca988e`; the replicate reuses R460's `42e282a1` bank unchanged. The ten-wrong
cell read 123 in R460 and 127 here on the same bank: the R460 dip was a ±4-game draw, not a stable dip. The
six consecutive doses 8–13 now read **131, 124, 123/127, 126, 128, 126** — a plateau 4–7 games below the
one-to-eight stretch, still 23+ games above the all-wrong block (43/134). 4/5 predictions confirmed (2
refuted: `poison9` registered at >= 128, read 124). `poc-public-matrix-r462.json` (9 arms / 63 contrasts /
58 cards / QCRI 72/72 / $31.2961 = CNY 225.3324 / 432,191 calls); `measured-effects.json` 72 rows.


## R463 - the visible four ablated by one entry: minus6 132/134 (98.51%), minus2 133/134 (99.25%)

Two parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no
training; pre-registration `4b8bc2ab`, CI `52157676025`, runs `52159652307` / `52159672306`, 14,226 calls,
$0.7080 = CNY 5.0976):

| bank (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `minus6` = {0, 2, 3} (3 / 859; the 0/3 swap) | **132 / 134** | **98.51%** | +47.01pp [38.06, 55.97] | 0.0 / 16.86pp | 0.81% (1/124) |
| `minus2` = {0, 3, 6} (3 / 797; failure-diagnosis dropped) | **133 / 134** | **99.25%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 0.00% (0/127) |

Own `none` controls 69/134 (51.49%) and 73/134 (54.48%). Bank digests `45bc9f14` / `0e196c36`, each three of
the R458 visible four byte for byte with their votes (`parent_sha256` of `seen4` `214e36dc…`). Every
leave-one-out triple now has a reading: the R461 pick carries {0, 2, 6} on 116 games and {2, 3, 6} on 18
(drop 3 / drop 0, 132), `minus6` (drop 6) 132, `minus2` (drop 2) 133 — the band is **132–133** at 797–950
characters, the same band as `seen4`'s 133 at 1,122. The single-carrier hypothesis for entry 2 does not
hold at width three. 4/5 predictions confirmed (3 refuted: `minus2` registered at <= 127, read 133).
`poc-public-matrix-r463.json` (9 arms / 61 contrasts / 56 cards / QCRI 70/70 / $30.5237 = CNY 219.7711 /
416,538 calls); `measured-effects.json` 75 rows.

## R464 - the nine-wrong dose replicated: 126/134 (94.03%), 5/5 predictions confirmed

One 2-arm sweep on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak, no training;
pre-registration `4b8bc2ab`, CI `52157676025`, run `52159691571`, 7,235 calls, $0.3538 = CNY 2.5474):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `poison9` replicate (16 / 3,867; unchanged R462 bank) | **126 / 134** | **94.03%** | +33.58pp [24.63, 42.54] | 0.0 / 15.51pp | 3.88% (5/129) |

Own `none` control 81/134 (60.45%) — the highest of the 9–13 series. The same bank read 124 in R462 (two-game
spread); the ten-wrong bank read 123 then 127 (four games). The treatment count is stable (124, 126) while the
`none` control drifts (76 then 81), so the delta moves without the treatment moving. `poc-public-matrix-r464.json`
(9 arms / 60 contrasts / 55 cards / QCRI 69/69 / $30.1695 = CNY 217.2209 / 409,547 calls).


## R465 - the retry clause carried the last game: noretry 134/134 (100.00%) at cap 50, and the cap-40 floor

Five parallel 2-arm sweeps on the 134 held-out games (`deepseek-flash`, `any-line`, off-peak, no training;
pre-registration `7c6c1c36`, CI `52189695093`, runs `52191305331` / `52191323179` / `52191340041` /
`52191358087` / `52191376105`, 32,611 calls, $1.6224 = CNY 11.6813):

| cell (entries / chars) | cap | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719) | 50 | **134 / 134** | **100.00%** | +44.03pp [35.82, 52.24] | 0.0 / 16.06pp | 0.00% (0/126) |
| `noretry` (3 / 719) | 40 | **131 / 134** | **97.76%** | +40.30pp [32.09, 48.51] | 0.0 / 15.65pp | 0.79% (1/126) |
| `minus2` (3 / 797) | 40 | **132 / 134** | **98.51%** | +55.22pp [47.01, 63.43] | 0.0 / 17.99pp | 0.00% (0/126) |
| `seen4` (4 / 1,122) | 40 | **132 / 134** | **98.51%** | +49.25pp [41.04, 57.46] | 0.0 / 16.99pp | 0.00% (0/126) |
| `poison9` (16 / 3,867) | 40 | **129 / 134** | **96.27%** | +47.01pp [38.06, 55.97] | 0.0 / 17.12pp | 1.54% (2/130) |

Own `none` controls 75/134 (55.97%), 77/134 (57.46%), 58/134 (43.28%), 66/134 (49.25%), 66/134 (49.25%).
`noretry` is the R463 `minus2` triple (parent sha256 `2469af3b…`) with entry 1's retry clause rewritten
(164 -> 86 chars): render 719, digest `ba30b15a…`. At cap 50 it is the first 100% on a plain cell (no guard,
no ledger): 0 budget-exhausted games, 0 consecutive repeated commands against 34 in `minus2`, mean steps
16.18 -> 15.78, puttwo 17/17 against 7/17. At cap 40 the rewrite is level with its parent's band (131 against
132/132) and the block holds 98.51% while the control falls to 43.28-49.25%: the tighter budget widens the
paired delta to +55.22pp (`minus2`) and does not amplify the wrong block's harm (1.54% against 3.88% at cap
50). 4/5 predictions confirmed (4 refuted: harm registered >= 2.0%, read 1.54%). `poc-public-matrix-r465.json`
(9 arms / 64 contrasts / 59 cards / QCRI 73/73 / $31.4381 = CNY 226.3548 / 434,923 calls); `measured-effects.json`
80 rows.


## R466 - the default question in one window: noretry 134/134 (100.00%), incumbent 132/134, parent 130/134; tie on accuracy, 7.02% cheaper, rule not met

Three parallel 2-arm sweeps in one dispatch window on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak, no training; pre-registration `289948d5`, CI `52202514593`, runs `52204524026` / `52204544974` /
`52204569275`, queued 09:46 GMT+8 and held to 04:00 UTC by `not_before`, 21,212 calls, $1.0416 = CNY 7.4995):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719) | **134 / 134** | **100.00%** | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 0.00% (0/126) |
| `always-in` seven-rule (7 / 1,962) | 132 / 134 | 98.51% | +47.01pp [38.81, 55.97] | 0.0 / 16.86pp | 0.78% (1/128) |
| `minus2` (3 / 797) | 130 / 134 | 97.01% | +44.78pp [35.82, 53.73] | 0.0 / 16.73pp | 1.61% (2/124) |

Own `none` controls 74/134 (55.22%), 69/134 (51.49%), 70/134 (52.24%). Head-to-head join over the twelve
treatment slices (`--relabel` by input path, 134 games per arm, same bootstrap seed 20261120):

| head-to-head | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `noretry` vs `always-in` | 134 vs 132 | +1.49pp [0.00, 3.73] | 0.2678 / 2.96pp | 2 / 0 | 0.00% (0/106) |
| `noretry` vs `minus2` | 134 vs 130 | +2.99pp [0.75, 5.97] | 0.0282 / 4.18pp | 4 / 0 | 0.00% (0/74) |
| `minus2` vs `always-in` | 130 vs 132 | -1.49pp [-4.48, 1.49] | 0.4424 / 4.18pp | 1 / 3 | 3.45% (3/87) |

The incumbent reads inside its 131-133 band and the control drifts only 5 games across the three sweeps (69, 70, 74)
because they shared one window. Prompt tokens per 134 games: 16,715,860 (`noretry`), 17,978,244 (`always-in`),
17,390,117 (`minus2`); refusals per call 0.0913 / 0.1404 / 0.1098; budget-exhausted games 0 / 2 / 4. 4/5 predictions
confirmed: ③ is refuted by one game (`minus2` 130 < 131), so the pre-registered decision rule is not met and the
default stays the seven-rule block. `poc-public-matrix-r466.json` (9 arms / 65 contrasts / 58 cards / QCRI 74/74 /
$31.1659 = CNY 224.3949 / 430,250 calls); `measured-effects.json` 86 rows.


## R467 - the leave-one-out on the `noretry` triple: entry 1 is the whole pack (81/134 without it, 9.45% harm), the other two cost one game each

Four parallel 2-arm sweeps in one dispatch window on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak, no training; pre-registration `39f84d88`, CI `52252197618`, runs `52254822244` / `52254860784` /
`52254903345` / `52254933758`, queued 16:15 GMT+8 and held to 10:00 UTC by `not_before`, 30,476 calls,
$1.5135 = CNY 10.8972):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `noretry` (3 / 719), third draw | **134 / 134** | **100.00%** | +41.04pp [32.84, 49.25] | 0.0 / 15.51pp | 55 / 0 | 0.00% (0/125) |
| `noput` (2 / 629), entry 1 removed | 81 / 134 | 60.45% | +11.19pp [2.24, 20.15] | 0.0178 / 13.06pp | 27 / 12 | 9.45% (12/127) |
| `nosearch` (2 / 546), entry 2 removed | 133 / 134 | 99.25% | +44.78pp [36.57, 52.99] | 0.0 / 16.20pp | 60 / 0 | 0.00% (0/128) |
| `nonav` (2 / 456), entry 3 removed | 133 / 134 | 99.25% | +50.00pp [41.79, 58.96] | 0.0 / 17.12pp | 67 / 0 | 0.00% (0/123) |

Own `none` controls 79 / 66 / 73 / 66. Head-to-head join over the sixteen treatment slices (`--relabel` by input
path, 134 games per arm, same bootstrap seed 20261120):

| head-to-head | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `noretry` vs `noput` | 134 vs 81 | +39.55pp [31.34, 47.76] | 0.0 / 15.22pp | 53 / 0 | 0.00% (0/121) |
| `noretry` vs `nosearch` | 134 vs 133 | +0.75pp [0.00, 2.24] | 0.7272 / 2.09pp | 1 / 0 | 0.00% (0/48) |
| `noretry` vs `nonav` | 134 vs 133 | +0.75pp [0.00, 2.24] | 0.7272 / 2.09pp | 1 / 0 | 0.00% (0/59) |

`noput` gives back the two kinds the triple fixes most (put 7/24 against 24/24, puttwo 8/17 against 17/17, clean
15/31 against 31/31), at 34.35 steps a game against 15.99, 53 budget-exhausted against 0 and rumination 10.57 (15
heavy) against 3.67 (0); all 12 harm games are easy games. Prompt tokens over the 134 treatment games: 4,787,865
(`noretry`), 4,725,932 (`nosearch`), 4,596,070 (`nonav`, 4.01% fewer than the triple). 5/5 predictions confirmed.
Both two-entry banks clear the registered rule (>= 133/134 and CI lower bound >= -2.24pp) and the shortest,
`nonav` (456 chars, 36.6% shorter than the triple and 76.8% shorter than the seven-rule default), is named the
minimal candidate for the default registration. `poc-public-matrix-r467.json` (9 arms / 66 contrasts / 59 cards /
QCRI 75/75 / $31.8665 = CNY 229.4393 / 443,811 calls); `measured-effects.json` 93 rows.


## R468 - the default re-registration: `nonav` (2 entries, 456 characters) becomes the standing default at 132/134, non-inferior to the seven-rule block with 18.94% fewer prompt tokens

Three parallel 2-arm sweeps in one dispatch window on the 134 held-out games (`deepseek-flash`, `any-line`, cap 50,
off-peak, no training; pre-registration `fa179070`, CI `52289192512`, runs `52291391648` / `52291429507` /
`52291478404`, 20,850 calls, $1.0190 = CNY 7.3368):

| cell (entries / chars) | wins | rate | delta vs own none (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `nonav` (2 / 456), first candidate | 132 / 134 | 98.51% | +43.28pp [34.33, 52.24] | 0.0 / 16.20pp | 59 / 1 | 0.80% (1/125) |
| `noretry` (3 / 719), second candidate | **134 / 134** | **100.00%** | +46.27pp [38.06, 55.22] | 0.0 / 16.46pp | 62 / 0 | 0.00% (0/126) |
| `incumbent` (7 / 1,962), standing default | 131 / 134 | 97.76% | +44.78pp [36.57, 53.73] | 0.0 / 16.46pp | 61 / 1 | 0.78% (1/128) |

Own `none` controls 74 / 72 / 71. Head-to-head join over the twelve treatment slices (`--relabel` by input path,
134 games per arm, same bootstrap seed 20261120):

| head-to-head | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: |
| `nonav` vs `incumbent` | 132 vs 131 | +0.75pp [-1.49, 2.99] | 0.8022 / 3.62pp | 2 / 1 | 0.88% (1/113) |
| `noretry` vs `incumbent` | 134 vs 131 | +2.24pp [0.00, 5.22] | 0.0894 / 3.62pp | 3 / 0 | 0.00% (0/103) |
| `nonav` vs `noretry` | 132 vs 134 | -1.49pp [-3.73, 0.00] | 0.2674 / 2.96pp | 0 / 2 | 3.92% (2/51) |

Prompt tokens over the 134 treatment games: 4,562,548 (`nonav`, 2,161 per call), 4,575,482 (`noretry`), 5,628,594
(`incumbent`, 2,490 per call) - `nonav` is 18.94% below the incumbent and 0.28% below the triple over the games
(2.4% fewer per call, with 44 more calls). Steps a game 15.75 / 15.43 / 16.87; budget-exhausted 2 / 0 / 3; rumination
3.60 / 3.54 / 3.75 (0 heavy each); refusals per call 0.1146 / 0.0953 / 0.1327. `nonav` clears all five clauses of the
registered rule (clean, >= 131/134, CI lower bound >= -2.24pp, prompt tokens >= 5% below the incumbent, harm <=
1.5%) and, tested first in a lexicographic order, becomes the **standing default**. 4/5 predictions confirmed (the
clause that `nonav` is >= 2% below `noretry` over the 134 treatment games was refuted at 0.28%). Both candidate
versus-incumbent rows are `UNRESOLVED / resolved-null` in the matrix (delta inside its own 3.62pp MDE).
`poc-public-matrix-r468.json` (9 arms / 65 contrasts / 58 cards / QCRI 74/74 / $31.1285 = CNY 224.1258 / 429,600
calls); `measured-effects.json` 99 rows.


## R469 - second-split generalisation: a bank distilled from 140 `train` games reads 134/140 (95.71%) on `eval_in_distribution` and 132/134 (98.51%) on the held-out 134, level with the standing default `nonav`; 5/5 predictions confirmed

Three paid dispatches under the pre-registration (`f6688c22`, CI `52308737867` failed on the workflow test that held
the single default split, fixed `5932c359`, CI `52311746638` success; bank commit `0807afd4`, CI `52320390046`
success; runs `52315326982` / `52324189517` / `52324278241`, off-peak, 19,372 calls, $1.0174 = CNY 7.3252):

| stage | run | calls | USD | CNY |
| --- | --- | ---: | ---: | ---: |
| training pass, 140 `train` games (76 wins, 54.29%) | 52315326982 | 5,010 | $0.2756 | 1.9843 |
| distillation (10 critiques, 6 entries, 1,226 rendered chars, `train_split = "train"`) | 52315326982 | 10 | $0.013689 | 0.0986 |
| sweep, `eval_in_distribution` (140 games) | 52324189517 | 7,507 | $0.3841 | 2.7655 |
| sweep, held-out (134 games) | 52324278241 | 6,845 | $0.3440 | 2.4768 |

| cell | wins | rate | delta vs own none (95% CI) | p / MDE | discordant | harm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `eval_in_distribution`, 140 games | 134 / 140 | 95.71% | +47.86pp [40.00, 56.43] | 0.0 / 16.38pp | 67 / 0 | 0.00% (0/125) |
| held-out, 134 games | 132 / 134 | 98.51% | +44.03pp [35.82, 52.99] | 0.0 / 16.33pp | 60 / 1 | 0.80% (1/125) |

Own `none` controls 67/140 (47.86%, the section's first reading in this lane) and 73/134 (54.48%, inside R468's
71-74 control band). Head-to-head join on the held-out 134 (`--relabel` by input path, 4,186 calls / $0.1981, a
subset recomputation):

| head-to-head | pack | wins | paired delta (95% CI) | p / MDE | discordant | harm |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| trainbank vs `nonav` | 6 entries / 1,226 ch vs 2 / 456 | 132 vs 132 | 0.00pp [-2.99, 2.99] | 1.0 / 4.18pp | 2 / 2 | 2.60% (2/77) |

By kind (cell vs own none): `eval_in_distribution` put 33/35 vs 12/35, clean 27/27 vs 15/27, cool 23/25 vs 12/25,
puttwo 22/24 vs 4/24, heat 16/16 vs 11/16, examine 13/13 vs 13/13; held-out clean 31/31 vs 12/31, put 24/24 vs 7/24,
heat 23/23 vs 19/23, cool 19/21 vs 12/21, examine 18/18 vs 17/18, puttwo 17/17 vs 6/17. Strata (hard / easy):
`eval_in_distribution` 67/73 vs 0/73 and 67/67 vs 67/67; held-out 60/61 vs 0/61 and 72/73 vs 73/73. Budget-exhausted
games: 6 vs 73; 2 vs 61. Rumination per game: 3.83 (2 heavy) vs 12.55 (25 heavy); 3.90 (1 heavy) vs 11.42 (14 heavy).
Refusals per call: 0.1045 vs 0.2211; 0.0988 vs 0.2306. Recovered actions: 83 vs 224; 55 vs 230.

All three clauses of the registered rule hold: clean (140/140 training games, `train_split = "train"`, `episodes = 76`
equal to the wins, both sweeps full at 140/140 and 134/134, cap 50, `any-line`, zero guard, zero ledger); +47.86pp on
`eval_in_distribution` (floor +15pp); held-out 132/134 (floor 110/134) at +44.03pp (floor +20pp). The transfer is to
both boards at once and not a default move: the standing default stays `nonav`. 5/5 predictions confirmed; 6 entries
and 1,226 rendered characters against the 1-8 / <= 1,500 bounds; CNY 7.3252 inside the 7-9 forecast and below the
CNY 12 ceiling. `poc-public-matrix-r469.json` (9 arms / 62 contrasts / 57 cards / QCRI 71/71 / $30.7419 =
CNY 221.3421 / 420,850 calls); `measured-effects.json` 102 rows.

### R480: the same rule replayed on the six committed folds, in sample and out of fold

`pnpm eval:read-gate-replay -- --record poc-read-gate-replay-r480 --write` (schema `microglia.read-gate-replay/1`)
takes the rule of R479 off its teaching fixture and runs it on folds this repository already committed: six t2
retail folds, 291 served pairs, 26 repairs, 36 breaks, pooled marginal effect -3.44 pp. A row is one attributed
item, its `kept` and `broke` over `episodes` are the weights, and `treatmentEffect = (kept - broke) / episodes`
equals the R479 contrast without splitting inert pairs. Two replays answer two different questions:

| arm, same 291 paired episodes | rows served | kept | broke | net |
| --- | ---: | ---: | ---: | ---: |
| `baseline` (every row served, the status quo) | 56 | 26 | 36 | -3.44 pp |
| `insample` (the rule decides and scores the same row) | 10 | 12 | 0 | +4.12 pp |
| `lofo` (the rule decides from the other five folds) | 7 | 5 | 2 | +1.03 pp |

In sample the rule turns the sign and leaves no harm; out of fold it keeps a third of the gain and lets two breaks
through, so `external gate valid` is **falsified**. The reason is the evidence, not the rule: 32 of the 43 item ids
appear in one fold only, and a leave-one-fold-out decision refuses an item it has never seen, which is the same
outcome as serving nothing. A grid over effect floor, harm ceiling and episode floor (180 points) finds a maximum
out-of-fold reading of +1.37 pp at `effect > 0.20, harm <= 0, episodes >= 1`, so no threshold choice closes the
gap. Harm is a long tail as well: the largest single row carries 22.2% of breaks, the top three 41.7%, the top ten
72.2%. The next lever is evidence density per item, either repeated folds on the same task set or pooling evidence
over item features instead of item ids, and neither is free, which is why this reading stands before the next paid
dispatch. 0 model calls, CNY 0; 28 tests, 100/100/100/100 coverage; `pnpm check` and `ci.yml` both recompute it.

### R481: the planned dispatch is priced before it is bought — the fold's harm is inside the coin, and 456 pairs see only 6.06 pp

`pnpm eval:read-gate-power -- --record poc-read-gate-power-r481 --write` (schema `microglia.read-gate-power/1`)
reads the same six committed folds plus the registered design of the next paid dispatch (retail 114 tasks x 4
trials, two arms, 456 paired trials per arm) and answers three questions with exact arithmetic and zero calls.

| arm on the 291 committed pairs | kept | broke | net | exact two-sided McNemar p | 95% CI (pp) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `baseline` (every row served) | 26 | 36 | -3.44 pp | 0.252854 | [-8.32, +1.85] |
| `insample` (rule decides and scores the same rows) | 12 | 0 | +4.12 pp | 0.000488 | [+2.12, +4.12] |
| `lofo` (rule decides from the other five folds) | 5 | 2 | +1.03 pp | 0.453125 | [-0.68, +2.01] |

The pooled harm the last two rounds were built on is 26 repairs against 36 breaks: a fair coin produces a split
this lopsided or worse 25.3% of the time, so the -3.44 pp point estimate is not distinguishable from zero. The
in-sample gain is statistically significant in isolation, but the null calibration shows why that is not evidence
of a mechanism: redrawing every item's discordant outcomes as a fair coin and rerunning the whole replay 1,000
times (seed 481) gives an in-sample arm that averages **+4.96 pp** with a 95th percentile of +7.22 pp, and the
observed +4.12 pp is exceeded in **76%** of null replays. Selection on four noisy candidates produces that gain.
The out-of-fold +1.03 pp sits at the 11.6th percentile of its null distribution (p = 0.116), which is consistent
with no travel.

Power for the planned run follows from the folds' discordance rate (62/291 = 0.2131) and the paired normal
approximation: 456 pairs reach 7.5% / 15.2% / 28.4% / 63.8% power at 1 / 2 / 3 / 5 pp, and the 80% minimum
detectable effect is **6.06 pp**. Detecting the effect the `lofo` arm actually estimates (+1.03 pp) at 80% power
needs **15,736 pairs**, about 34.5x the planned run, or CNY 1,264 at $0.00558 per trajectory (2 trajectories per
pair). Detecting a 3 pp gain needs 1,859 pairs (CNY 149) and a 5 pp gain 669 pairs (CNY 53). The record therefore
prices the planned CNY 36.64 dispatch as underpowered and prints `dispatch recommended: FALSE`; the money is held
until either the pair count or the mechanism changes. 0 model calls, CNY 0; 24 tests, 100/100/100/100 coverage;
`pnpm check` and `ci.yml` both recompute the record.

### R482: pooling by item features makes the gate worse, and the item spread is what one rate produces

`pnpm eval:read-gate-pool -- --record poc-read-gate-pool-r482 --write` (schema
`microglia.read-gate-pool/1`) replays the R479 admission rule over the same six committed folds with
five group keys instead of one, and tests whether item-level repair rates differ more than chance.

| rung | groups | in-sample admitted | in-sample net | lofo covered rows | lofo admitted | lofo net | lofo p |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `item` (id) | 43 | 10 | +3.09 pp | 24 | 7 | +1.03 pp | 0.453125 |
| `kind` | 4 | 0 | 0.00 pp | 56 | 0 | 0.00 pp | 1 |
| `kind+field` | 13 | 3 | +0.34 pp | 52 | 6 | −1.03 pp | 0.375 |
| `kind+field+status` | 17 | 10 | +1.72 pp | 49 | 9 | +0.34 pp | 1 |
| `global` | 1 | 0 | 0.00 pp | 56 | 0 | 0.00 pp | 1 |

Item metadata was recovered for 30 of the 43 ids (138 of 291 paired episodes, 47.4%) from the cached τ²
retail arm artefacts; the remaining ids are filed under `unknown` at every attribute rung rather than
imputed. Pooling does widen coverage — at `kind` every held-out row has evidence — but it widens the
denominator faster than the numerator: the corpus's pooled effect is negative, so a coarse group
whose evidence is that average is refused, and two rungs admit nothing at all. The best out-of-fold
rung remains the item id at +1.03 pp, which R481 already showed is inside its null calibration
(p = 0.453).

The reason is in the second reading. Under one common rate for every discordant pair (p = 26/62 =
0.419), Cochran's Q over the 43 items is **25.31 on 24 degrees of freedom** (25 items carry at least
one discordant event), and shuffling which discordant events were repairs 2,000 times (seed 482)
exceeds that value in **39.3%** of draws. DerSimonian–Laird τ² is 0.02. The spread of item-level
repair rates is what a single rate produces by chance: there is no detectable heterogeneity for a
gate to find, which is a stronger statement than "the evidence is thin" and explains why the
in-sample gain was selection in R481's calibration.

Verdicts, all arithmetic: `featurePoolingBeatsItemLofo = false`, `bestLevelTurnsPositive = true`
(the item rung, +1.03 pp), `bestLevelSignificant = false`, `heterogeneityDetected = false`,
`dispatchRecommended = false`. 0 model calls, CNY 0; 39 tests, 100/100/100/100 coverage; `pnpm check`
and `ci.yml` both recompute the record.

### R483: the whole write-form lattice, corrected for having searched it — the best cell is at the 63rd percentile of noise

`pnpm eval:write-form-lattice -- --record poc-write-form-lattice-r483 --write` (schema
`microglia.write-form-lattice/1`) asks the other half of the question the last four rounds asked.
R479–R482 tested the *read* side: which served items to refuse. This one tests the *write* side: if
we had written different **kinds** of rule, would the six folds look better? The answer is no, and
the round also fixes how such an answer should be read.

A write policy is a conjunction over the three attributes the store already records for every item:
`kind` (constraint / procedure / lexicon / any), whether the item names a `field` (present / absent /
any) and its lifecycle `status` (active / retired / any) — 36 predicates. Thirteen of the 43 ids have
no recovered metadata, so each predicate is priced twice, with those ids still written (`served`) and
without them (`withheld`), which brackets a policy whose predicate cannot see them: **72 rows**.

| reading | rows | observed best net | null max mean | null max p95 | p |
| --- | ---: | ---: | ---: | ---: | ---: |
| all 72 cells | 72 | +5 pairs (+1.72 pp) | 6.58 | 14 | 0.630 |
| cells that do not read `status` | 24 | +4 pairs (+1.37 pp) | 6.13 | 14 | 0.697 |

What the best cell is matters less than why it cannot be used:

- **Best overall: `kind=procedure` × `status=active`, unknown withheld** — 8 items, 38 episodes,
  6 repairs against 1 break, **+1.72 pp on 13.1% coverage**, exact McNemar p = 0.125.
- **Best that does not read `status`: `kind=procedure`, any field** — 16 items, 65 episodes, 8 against
  4, **+1.37 pp on 22.3% coverage**, p = 0.388.
- **The user's hypothesis, priced both ways: "write only field-level constraints"** reads
  **−4.47 pp** if the 13 unrecovered ids would have been written and **−0.69 pp** if not. Neither
  bound is positive. This corpus contains no support for narrowing the store to field-level
  corrections.
- **Cells that read `status` are not levers.** `decideStatus` retires an item on `applied` /
  `succeeded` (observed failure rate) or on confidence — in this snapshot on `support-floor` — and
  `Store.search` already skips every item whose status is not `active`. A cell that says "write only
  active items" restates a decision the pipeline already made and the read path already enforces; no
  future dispatch could pull it. Marking those 48 of 72 rows `usesStatus` is why the verdict reads the
  lattice a second time over the remaining 24.
- **What today's path would score here** is therefore a bracket, and it is printed as one: all 12
  active items carry 51 pairs at 6 repairs against 2 breaks (+1.37 pp), but 13 ids have no recovered
  status, so the same path reads **−2.41 pp** if those ids would have been active and **+1.37 pp** if
  not. Quoting either end as a point would be a mistake this record refuses to make.

The search correction is the point of the round. With 62 discordant events in the corpus, the largest
of 72 correlated nets is a maximum, not a discovery: redrawing each item's discordant events as fair
coins while keeping its discordant count (2,000 draws, seed 483) produces a null maximum averaging
6.58 pairs, so the observed +5 sits **below the middle** of what searching the lattice on coin flips
yields (p = 0.630). Read together with R482's Q of 25.31 on 24 df (p = 0.393), the six folds do not
contain the attribute a write policy would have to key on.

Verdicts, all arithmetic: `latticeBeatsNull = false`, `hypothesisSignIsPositive = false`,
`statusRowsActionable = false`, `dispatchRecommended = false`. 0 model calls, CNY 0; 26 tests,
100/100/100/100 coverage; `pnpm check` and `ci.yml` both recompute the record.

### R484: the lane pairs tasks, not trials — the ¥54.9 design cannot buy the 684 pairs it priced

`pnpm eval:pair-unit-power -- --record poc-pair-unit-power-r484 --write` (schema
`microglia.pair-unit-power/1`) re-reads the six committed folds before any money is spent on the
dispatch R483 recommended, and the re-read changes the price list.

R481 priced a decisive run as `114 tasks × 4 trials × 2 arms = 456 pairs`, and R483 carried that
forward as `114 × 6 = 684 pairs` for $7.63. Every one of those counts is **episodes**. The pair
artefact the lane writes joins the arms on the task id and compares `passed_all` — the pass^k of a
task — so `comparison.paired` is a count of *tasks*: 40 on the official split, 74 on its swapped
half, whatever `TAU_TRIALS` is set to. Across the five folds that record their split, the paired
count equals the evaluated task list in 5 of 5; across all six, the number of folds that ran more
than one trial is **0**.

| what the pool holds | value |
| --- | ---: |
| pooled pairs (R481's denominator) | 291 |
| distinct task ids across the pool | **114** |
| most appearances of one task | 4 (the four official folds score one 40-task set) |
| inflation of pairs over tasks | 2.5526 |

Does that repeating inflate the paired test? Measured, not assumed. Two cached arm pairs (`r152`,
`r152c`) carry per-task outcomes for the same 40 tasks, so the 80 pairs can be read twice: naive
McNemar gives **p = 0.803619** (7 gains, 9 losses) and a sign-flip permutation over the 40 task
clusters gives **p = 0.812047** (4,000 draws, seed 484). The correlation of the discordant sign
across the two folds is **0.0102** (task outcomes themselves correlate 0.3394 on the memory arm and
0.2157 on the reference arm, but discordance does not), so the design effect is 1.01 and the
clustered test agrees with the naive one. The pool's p-values stand.

What does not stand is the trial multiplier. Every design, priced in the unit the lane prints and
the unit it bills:

| design | task pairs | episodes | trajectories | USD | CNY | MDE80 task | MDE80 episode | power at 5 pp (task) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| official split, 1 trial (every committed fold) | 40 | 40 | 80 | 0.4464 | 3.2141 | 20.449 | 20.449 | 0.1052 |
| official split, 6 trials | 40 | 240 | 480 | 2.6784 | 19.2845 | 20.449 | 11.8062 | 0.1052 |
| cross-fit (official + swapped), 1 trial | 114 | 114 | 228 | 1.2722 | 9.1598 | 12.1129 | 12.1129 | 0.2117 |
| **cross-fit, 6 trials — the R483 plan** | **114** | **684** | **1,368** | **7.6334** | **54.9605** | **12.1129** | 4.9451 | **0.2117** |
| the same at within-task correlation 0.2 | 114 | 684 | 1,368 | 7.6334 | 54.9605 | 12.1129 | 6.9934 | 0.2117 |
| the same at within-task correlation 0.3 | 114 | 684 | 1,368 | 7.6334 | 54.9605 | 12.1129 | 7.8189 | 0.2117 |

The 4.95 pp episode figure is reproducible — under a within-task correlation of **zero**, which no
committed arm can estimate because every fold this repository has paid for ran at k = 1. At ρ = 0.2
it becomes 6.99 pp, at 0.3 it becomes 7.82 pp. The task-level figure, the one the lane publishes,
does not move at all: **114 task pairs resolve 12.11 pp at 80% power**, against the pooled
discordance of 0.2131, and 5 pp needs **670 pairs — 5.88× the whole retail corpus**. No trials
purchase can close that gap; the corpus has 114 tasks and the task is the unit.

Priced beside a lane that can carry the claim: LongMemEval's 500 committed questions (the R391 →
R395 cortex-gain pair: 21 gains, 6 losses, discordance 0.054) resolve **2.91 pp** at 80% power,
need 170 pairs for 5 pp, and already have 0.9978 power there. That lane is where a 5 pp memory
claim is a measurement; retail is where only effects above twelve points are.

Verdicts, all arithmetic: `unitMatchesPlan = false` (684 planned pairs = 114 task pairs),
`clusteredAgreesWithNaive = true`, `dispatchRecommended = false`, `recommendedLane = longmemeval`.
0 model calls, CNY 0; 27 tests, 100/100/100/100 coverage; `pnpm check` and `ci.yml` both recompute
the record.

### R485: the decisive lane's +3.0 pp was the best of fifteen — LongMemEval re-read before the dispatch

`pnpm eval:longmemeval-preflight -- --record poc-longmemeval-preflight-r485 --write` (schema
`microglia.longmemeval-preflight/1`, metric `longmemeval-preflight@arm-family@committed-record/1`)
reads the six committed LongMemEval-S arm records (R391 window default, R394 hybrid prefilter,
R395 polarity read, R397 tail-framed polarity, R407 hybrid + polarity, R410 polarity + validity)
before the confirmatory run R484 recommended is bought.

**The family.** Six arms scored on the same 500 tasks hold 15 pairwise contrasts. Every contrast is
recomputed from the per-task correctness the records carry, and the six pairs the cortex-gain record
names are required to reproduce (gains, losses, delta, exact McNemar p) or the build refuses. The
smallest exact p is `r391 -> r395` (polarity): **21 gains, 6 losses, +3.0 pp, p = 0.005925**,
95% interval [1.00, 4.25] pp, discordance 0.054.

**The search that found it.** A p of 0.0059 chosen as the smallest of 15 correlated contrasts is a
maximum, not a p-value. The exchangeable null shuffles the six arm labels inside each task (keeping
the task's difficulty and how many arms read it right) and recomputes the whole family: 4,000 draws,
seed 485. Observed max |net| **15**, null mean 10.1845, p95 **16**, **p = 0.10725**. Bonferroni
beside it: 15 x 0.005925 = **0.088875**. `familySurvives = false`, `claimAvailable = false`.

**What one pre-registered contrast costs and can see.** On the winner's discordance (0.054) and
n = 500: MDE80 **2.9115 pp**; power at 1 / 2 / 3 / 5 pp = **0.1609 / 0.4859 / 0.823 / 0.9978**;
power at the observed effect 0.823, at the interval's lower edge (1.00 pp) 0.1606; pairs needed for
2 pp 1,060, for 3 pp 471. The confirm prices **both arms fresh** — r391 CNY 2.4588 + r395 CNY 2.8649
= **CNY 5.3237** (ceiling CNY 5.8561 at 10% headroom), 1,997 calls (ceiling 2,197) — because a
cached baseline would fold any model drift between runs into the treatment.

**Where the gains sit.** The targeted knowledge-update stratum (78 tasks) carries 7 gains and 1 loss
(+7.69 pp, p = 0.070); the other 422 tasks carry 14 gains and 5 losses (+2.13 pp, p = 0.064). The
gain is not confined to the stratum, so the confirm is whole-split, and the stratum is printed as a
description rather than a second test: choosing a stratum after seeing which one gained is what
`ceiling.ts` refuses.

Verdicts: `familySurvives = false`, `claimAvailable = false`, `dispatchRecommended = true` (one
pre-registered contrast, both arms fresh, CNY 5.32, power 0.823 at the observed effect).
0 model calls, CNY 0; 20 tests, 100/100/100/100 coverage; `pnpm check` and `ci.yml` both recompute the record.

### R486: the pre-registered contrast came back null — the +3.0 pp does not replicate

`pnpm eval:longmemeval-confirm -- --record poc-longmemeval-confirm-r486 --write` (schema
`microglia.longmemeval-confirm/1`, metric `longmemeval-confirm@preregistered-contrast@fresh-pair/1`)
reads the two fresh LongMemEval-S records that `prereg/R486-longmemeval-confirm.md` dispatched and
applies its decision rule in the order the registration wrote it.

**The two arms.** Both were dispatched fresh through `memory-lanes.yml` on 2026-12-30 (baseline run
52668336090, treatment run 52668339307) with `fixture=full`, `judge=true`, `concurrency=1`, ceiling
1,100 calls / CNY 3.2 each. Every item was replayed from its stored reply with the lane's own answer
parser and judge-verdict reader: 0 of 500 mismatches on each arm, totals recomputed to the record.

| arm | committed (R391 / R395) | fresh R486 | drift | correct | rate | CNY | calls | answer-parse failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cortex-notes-window-stem-time` | 386 | 394 | +1.60 pp | 394 | 0.7880 | 2.1665 | 1,000 | 0 |
| `cortex-notes-window-stem-time-polarity` | 401 | 393 | -1.60 pp | 393 | 0.7860 | 2.5150 | 997 | 3 |

**The pair.** 12 gains, 13 losses, 381 both-correct, 94 neither, net -1: **delta -0.20 pp, discordance
0.05, exact two-sided McNemar p = 1**, 95% interval [-2.00, +1.65] pp. The pre-registered rule claimed
the contrast only with p below 0.05 and a positive delta; it reads **retire** — no third run is bought,
and R485's power table is the reason: at n = 500 the design resolves 2.91 pp at 80% power, so a null
places the effect below that.

**Nothing else fired.** The refutation clauses were checked before the decision rule and all passed:
the fresh baseline moved +1.60 pp from R391's 386/500 (limit 2.50), the treatment -1.60 pp from R395's
401/500; discordance 0.05 is inside 0.10; both records replayed cleanly; both verdict sets read true;
the pair spent CNY 4.6815 (ceiling 6.4) and 1,997 calls (ceiling 2,200), below the CNY 5.32 forecast.

**Not a parsing artifact.** The lane scores an unparsed answer or judge reply as incorrect. The
baseline left 3 of 500 tasks without a readable verdict, the treatment 7 (3 answer-parse failures and
4 unparsed judge replies, one task shared). Dropping the 9 tasks either arm left unscored leaves 491
pairs with **10 gains and 10 losses, delta 0.00 pp, p = 1**: the null is not the judge or the parser.

**What the null says about the earlier number.** A single arm's fresh draw moved 1.6 pp from its
committed run in one direction and the other arm 1.6 pp in the other; the paired fresh contrast removes
that drift and reads zero. The +3.00 pp was the smallest of 15 contrasts across six committed arms
(R485: permutation p = 0.10725, Bonferroni 0.088875), and it does not survive replication.

Verdicts: `outcome = retire`, `claim = false`; gates `replay/drift/discordance/ceiling = true`;
diagnostic exclusions 9 tasks, 10/10 on the remaining 491. CNY 4.6815 spent (ceiling 6.4); 20 tests,
100/100/100/100 coverage; `pnpm check` and `ci.yml` both recompute the record.

### R487: the product surface speaks MCP 2026-07-28, sixteen AG-UI events and A2UI v0.9 (CNY 0)

`pnpm eval:surface-protocols -- --write` (schema `microglia.surface-protocols/1`, record
`eval/results/poc-surface-protocols-r487.json`) reads the three product surfaces back over the real
handlers. No benchmark, score or ranking changed this round; zero model calls, CNY 0.

**MCP 2026-07-28 on the dual-era `POST /v1/mcp`.** The revision retired the handshake and the session:
version, client identity and capabilities travel in `params._meta`; `MCP-Protocol-Version`, `Mcp-Method`
and `Mcp-Name` mirror the body for a gateway; `server/discover` replaces `initialize`. `createApp` routes
an era by header, or by `_meta` when the header is missing, and the modern handler answers in the order
the specification's conformance fixture checks. Read back over HTTP:

| probe | status | JSON-RPC code |
| --- | ---: | ---: |
| `server/discover` | 200 | — (`resultType: complete`, `supportedVersions: ["2026-07-28"]`, `ttlMs: 0`, `cacheScope: private`) |
| `tools/list` | 200 | — (two tools, sorted, same `ttlMs`/`cacheScope`) |
| `tools/call microglia_recall` | 200 | — (`resultType: complete`, `isError: false`, `_meta` carries the version and the pack numbers) |
| missing `MCP-Protocol-Version` | 400 | -32020 |
| header disagrees with `_meta` | 400 | -32020 |
| missing `Mcp-Method` | 400 | -32020 |
| missing `Mcp-Name` on `tools/call` | 400 | -32020 |
| missing `clientInfo` | 400 | -32602 |
| `Accept` without `text/event-stream` | 406 | — |
| `initialize` on the modern era | 404 | -32601 (names `server/discover`) |
| unknown method | 404 | -32601 |
| version the handler does not serve | 400 | -32022 (`data.supported`, `data.requested`) |
| legacy `initialize` (no modern header) | 200 | — (`protocolVersion: 2025-06-18`) |

**AG-UI sixteen.** `AGUI_EVENT_TYPES` is sixteen types: the ten a cycle report emits, plus `RUN_ERROR`,
`MESSAGES_SNAPSHOT` and `TOOL_CALL_START` / `ARGS` / `END` / `RESULT`. One success stream and one failed
stream between them use all sixteen; decoding reports 0 problems and reassembles the tool call's arguments
(`{"taskType":"chart.recommend"}`) and result (`{"ids":[]}`). The report producer is unchanged at
thirteen events over ten types (`eval:agui` still recomputes).

**A2UI v0.9.** `bundledNodes` encodes to two `v0.9` messages (`createSurface` + `updateComponents`, four
components, two JSON Lines) and decodes back to a tree `sameTree` accepts, with 0 problems, every
component bound against the catalogue the line language uses.

Verdicts: 9 refusals at their specified statuses and codes, 16/16 event types decoded, A2UI round trip
true, CNY 0; `pnpm check` and `ci.yml` both recompute the record.

### R488: the evidence is already in the pack — what the read side can and cannot be gated on (CNY 0)

R486 retired the polarity read on LongMemEval-S (a null pair, exact McNemar p = 1); R482 had found no
item-level heterogeneity to gate on the retail folds. Before another read-side arm is bought, R488
re-read the **eight committed 500-task LongMemEval-S arms** (R391–R410 and the fresh R486 pair) and
asked what "read-side admission" can mean on this lane. Registration:
`prereg/R488-longmemeval-read-admission.md`; record:
`eval/results/poc-longmemeval-read-admission-r488.json` (schema
`microglia.longmemeval-read-admission/1`, metric
`longmemeval-read-admission@evidence-placement@committed-arm/1`, `--check` recomputes from the eight
arm records and the derived task metadata in `eval/fixtures/longmemeval-read-admission.json`).

**Admission is saturated.** Whether any official `answer_session_ids` marker appears in a bullet of the
rendered pack is **484/500 (96.8%)** on six arms and **490/500 (98.0%)** on the two hybrid arms.
Coverage is not the bottleneck: among the 106 errors of the fresh R486 baseline, **91 are read-side
(85.9%: wrong although the evidence session is in the pack)** and only 15 are coverage errors
(`P(correct | admitted) = 0.812` against `P(correct | absent) = 0.0625`).

**Placement separates, and marks difficulty.** Splitting admitted tasks at the arm's median relative
rank of the first evidence bullet: the fresh R486 baseline reads **246/276 (89.1%) early against
147/208 (70.7%) late — 18.46 pp, exact two-sided Fisher p = 3.282e-7**; the other seven arms repeat
the sign **7/7** (gaps 5.71–20.62 pp). But the only fresh contrast on the lane does not move
placement the way a gate would: on the 25 discordant tasks of the R486 pair (12 gains, 13 losses),
only **8/25 (32%)** move in the predicted direction (a gain earlier, a loss later), one-sided exact
sign test p = 0.978.

**Verdict.** `admissionSaturated = true`, `placementStrong = true`, `replicated = true`,
`mechanismConsistent = false`, **`dispatchRecommended = false`**. The next LongMemEval pair (R485:
CNY 5.3237 for two fresh arms) stays unbought: rank is a marker of whether retrieval found the right
session first, not a lever a read-side gate can pull. Where the admitted errors sit, by type
(description only): multi-session 53 errors of 133 tasks (57.9%), temporal-reasoning 17 of 133
(81.2%), knowledge-update 10 of 78 (87.2%), single-session-preference 7 of 30 (63.3%),
single-session-user 3 of 70 (95.7%), single-session-assistant 1 of 56 (98.2%).

The command is `pnpm eval:longmemeval-read-admission -- --check --record poc-longmemeval-read-admission-r488`
(also in `pnpm check` and `ci.yml`); `--derive --full-fixture <longmemeval-full.json>` regenerates the
derived task metadata from the official release (sha256 `fbad039f…`). Zero model calls, CNY 0.

### R490: the public submission pack — a Harness Card and a dataset card that claim nothing (CNY 0)

The LongMemEval-S lane has a public submission pack now: `eval/results/poc-longmemeval-submission-r490.json`
(schema `microglia.longmemeval-submission/1`, metric `longmemeval-submission@harness-card@committed-arm/1`)
and the Hugging Face dataset card `submission/longmemeval-s/README.md`. Both are pure functions of bytes
already committed — the derived task metadata fixture (sha256 `48fd9bae…`, itself derived from the full
release sha256 `fbad039f…`) and the eight committed 500-task arm records — and
`pnpm eval:longmemeval-submission -- --check --record poc-longmemeval-submission-r490` recomputes the
record and the card, refusing a drifted either.

**What the pack says.** `officialSubmission: false`, `claimed: false`: the LongMemEval results table
has not received a row from this project and no memory gain is claimed on this lane (R486 null, R488
read-side closed). The Harness Card lists all eight arms with their committed bills — 386–401 of 500
(77.2–80.2 pp), CNY 19.0448 and 7,988 calls across everything ever bought on the lane, one pass
per arm at temperature 0. The dataset card describes the 500-row derived metadata (id, question_type,
answer_session_ids; types: multi-session 133, temporal-reasoning 133, knowledge-update 78,
single-session-user 70, single-session-assistant 56, single-session-preference 30) and redistributes
no conversation text and no answer. Zero model calls, CNY 0.

### R491: the interference dose — the right memory was already on top in 74 of 91 read-side errors (CNY 0)

R488 closed rank as a lever and left the read side unexplained. R491 registers the next question
(`prereg/R491-longmemeval-interference.md`) and reads it from the same eight committed 500-task
LongMemEval-S arms: when the answer is wrong, how many bullets stood **in front of** the gold
session, and does pushing the gold session later cost accuracy? Record:
`eval/results/poc-longmemeval-interference-r491.json` (schema `microglia.longmemeval-interference/1`,
metric `longmemeval-interference@interference-dose@committed-arm/1`), recomputed by
`pnpm eval:longmemeval-interference -- --check --record poc-longmemeval-interference-r491` from the
eight arm records and the derived task metadata of R488 (`eval/fixtures/longmemeval-read-admission.json`).

**The head holds the errors.** On the fresh R486 baseline the gold session is the **first bullet**
(dose `k = 0`) on 440 of 484 admitted tasks and the answer is right on 366 of them (83.18%); when at
least one other bullet precedes it (`k >= 1`) the arm answers 27/44 (61.36%) — 21.82 pp, exact
two-sided Fisher p = 0.001044. But of the baseline's **91 read-side errors, 74 (81.32%) sit at
`k = 0`**: the right memory was already on top and the answerer still got it wrong. The `k >= 1`
deficit replicates in sign on 6/7 other arms (r407-hybrid-polarity is the exception, −0.44 pp).

**Ordering is not causal.** The fresh R486 polarity arm pushes the gold session later by
construction (`k >= 1` on 223 tasks against the baseline's 44) and answers those **176/223 = 78.92%**
against the baseline's **27/44 = 61.36%** — polarity is **+17.56 pp better**, exact Fisher
p = 0.019365, on the same 500 tasks and the same model. Being behind other memories does not cost
accuracy; the baseline's small `k >= 1` group is simply the harder tasks.

**What the 74 head errors are.** From fixture metadata only: 3 official abstention items (`_abs`),
4 rubric-scored `single-session-preference` items, and **67 answerable items** (90.5%) — the
answerable head is where the read-side deficit lives. Verdict: `k0Dominant = true`,
`doseGradient = true`, `replicated = true`, `orderingNotCausal = true`, **`dispatchRecommended = false`**
(the study authorises no purchase): admission, order and coverage are all closed as levers, and the
next paid pair (CNY 5.3237) stays unbought until a preflight names an **answer-time use** change.
Zero model calls, CNY 0.

### R492: is the fact even in the pack? Lexical gold coverage splits the answerable head errors in two (CNY 0)

R491 left 74 of the fresh baseline's 91 read-side errors with the gold session already first and 67
of them answerable. R492 registers the next zero-call question
(`prereg/R492-longmemeval-fact-coverage.md`) and reads it from the same eight committed arms: are
the content tokens of the gold answer in the rendered pack at all? Record:
`eval/results/poc-longmemeval-fact-coverage-r492.json` (schema
`microglia.longmemeval-fact-coverage/1`, metric
`longmemeval-fact-coverage@lexical-gold-coverage@committed-arm/1`), recomputed by
`pnpm eval:longmemeval-fact-coverage -- --check --record poc-longmemeval-fact-coverage-r492` from
the eight arm records and the derived fixture `eval/fixtures/longmemeval-fact-coverage.json` (500
tasks; stores only sorted SHA-256 hashes of each gold answer's content tokens, never the token
text, derived from the official release sha256 `fbad039f…` with `--derive --full-fixture`).

**Coverage separates the population.** Of the 500 tasks, 390 are answerable (110 are abstention ids,
rubric-scored preference items or answers with no content token, unscored and counted). On the fresh
R486 baseline the `full` class (every gold token present in the pack) answers **218/244 = 89.34%**,
`partial` 67/92 = 72.83%, `none` 29/54 = 53.70% — **gap 35.64 pp, exact two-sided Fisher
p = 1.356e-8** — and `full` above `none` on **7/7** other arms (gaps 35.42–38.10 pp).

**The answerable head errors are half fact-missing.** Among the baseline's 57 answerable head
errors (dose 0), 24 are `full` (the fact is present and the answer is still wrong: aggregation,
counting, temporal arithmetic), 17 `partial` and 16 `none` — **33/57 = 57.89% are not full**.
Verdict: `coverageGradient = true`, `replicated = true`, `headFactMissing = true`,
`coverageStructural = true`, **`dispatchRecommended = false`**: the coverage vector is
**244/92/54 on all eight arms**, so every arm renders the same retrieval set and the arm family
already spans read-form granularity (window, hybrid, polarity) without changing what is carried.
No read form can add a fact the retrieval set never brought, so the next pair (CNY 5.3237) stays
unbought until a preflight names a *retrieval-set* or *write-form* change. Zero model calls, CNY 0.

### R493: where do the missing facts live? Source-session visibility names the write form (CNY 0)

R492 split the answerable head errors into `full` and not full and showed the coverage vector is the
same on all eight arms. R493 registers the follow-up zero-call question
(`prereg/R493-longmemeval-fact-locus.md`): for a gold token absent from the pack, is the raw text
that carries it in a session **visible** in the pack (the window cut it out: `truncated`), in a gold
session that was never retrieved (`unretGold`), in another session never retrieved (`unretOther`), or
in no session at all (`computed`)? Record:
`eval/results/poc-longmemeval-fact-locus-r493.json` (schema
`microglia.longmemeval-fact-locus/1`, metric
`longmemeval-fact-locus@source-session-visibility@committed-arm/1`), recomputed by
`pnpm eval:longmemeval-fact-locus -- --check --record poc-longmemeval-fact-locus-r493` from the
eight arm records and the derived hash-only fixture `eval/fixtures/longmemeval-fact-locus.json`
(500 tasks; per gold token a SHA-256 hash, a `numeric` flag and the sorted official session ids
whose raw text carries the token, never token or session text).

**Truncation dominates the missing-fact tasks.** Of the 104 answerable tasks with a non-numeric
missing token on the fresh R486 baseline, **64 (61.54%) are `truncated`**, 26 `unretOther`
(25.00%), 9 `unretGold` (8.65%) and 5 `computed` (4.81%); 42 tasks miss only numeric tokens and 244
are `full`. Across the 268 non-numeric missing tokens: truncated 39.18%, unretOther 29.48%,
unretGold 17.16%, computed 14.18%. Accuracy: `full` **218/244 = 89.34%**, `truncated` 45/64 =
70.31% (**gap 19.03 pp, exact two-sided Fisher p = 0.000482**), `unretOther` 24/26 = 92.31%,
`computed` 5/5 = 100%, `unretGold` 0/9 = 0%, `numeric` 22/42 = 52.38%.

**The answerable head with a missing fact is mostly truncated.** Of the 57 answerable head errors,
24 are `full`, 18 `numeric`, 11 `truncated`, 2 `unretOther`, 2 `unretGold`, 0 `computed` — **11 of
the 15 head errors that carry a non-numeric missing token (73.33%) are `truncated`**. Verdict:
`truncationDominant = true`, `truncationCostly = true`, `goldUnseenRare = true`,
`headErrorsTruncated = true`, `replicated = true` (all 7 other arms also have `truncated` as their
largest missing-fact task class), **`dispatchRecommended = false`**. The named lever is the write
form — store a visible session whole instead of a 1,600-character window — whose arm is written as a
specification before the next CNY 5.3237 pair is requested. The two hybrid arms render a slightly
different retrieval set (task vector 63/6/28/5/44/244 against 64/9/26/5/42/244 on the other six);
R492 coverage classes still agree on all eight. Zero model calls, CNY 0.

### R494: does a whole-session write form recover the truncated facts? A zero-call shadow (CNY 0)

R493 named the write form as the lever for the 64 truncated tasks and deferred the CNY 5.3237 pair
until the arm was specified. R494 registers the zero-call offline shadow
(`prereg/R494-longmemeval-write-shadow.md`) that replays eight write-form configurations over all
500 tasks in a fresh in-memory cortex store (`ingestion -> lexical search -> renderPackHits`, no
model, no embedder, answers not generated) and scores each rendered pack with the R493 token
classifier. Record: `eval/results/poc-longmemeval-write-shadow-r494.json` (schema
`microglia.longmemeval-write-shadow/1`, metric
`longmemeval-write-shadow@write-form-coverage@zero-call/1`), recomputed by
`pnpm eval:longmemeval-write-shadow -- --check --record poc-longmemeval-write-shadow-r494` from the
derived fixture `eval/fixtures/longmemeval-write-shadow.json` (per task and configuration: token
class counts, pack characters, hits, bullets, gold-visible flag; no transcript text).

**The shadow reproduces the committed baseline.** On the 500 tasks the shadow baseline agrees with
the committed R486 baseline task class on **96.8%** (16 mismatches; shadow 246 `full` / 66
`truncated` against committed 244 / 64), with 10.48 bullets and 14,842.6 characters per pack.

**Storing a visible session whole is a regression.** `session-4` (whole-session granularity, limit
4, 16,000-character budget) admits 1.04 bullets per pack, sees the gold session in 342 of 500 tasks
against 485 at baseline, has 9 empty packs, loses **92 `full` tasks (246 → 154)**, moves `unretGold`
from 7 to 132 and projects **−27.66 pp**. `session-4-budget32k` still loses 22 `full` tasks and
projects −8.12 pp. Wider windows lose too: `window-3200` −17 `full`, `window-6400` −28 `full`;
smaller units are flat: `window-800-32` and `turn-32` recover 2 of 66 truncated tasks each for +2
`full` and +0.20 / +0.14 projected pp.

**The binding term is the pack budget.** `window-1600-budget32k` (window 1,600, limit 32, budget
32,000) recovers **12/66 truncated tasks to `full`**, takes `full` from 246 to **265 (+19)**, keeps
every baseline `full` task, and projects **+1.72 pp** at a prompt **×2.0608** (30,587.1 characters,
20.33 bullets): a projected arm price of **CNY 4.46** (baseline arm CNY 2.1665 × 2.0608; a fresh
pair ≈ CNY 6.63). Verdict: `baselineReproduces = true`, `writeFormRecovers = false`,
`writeFormLosesBreadth = true`, `widerWindowRecovers = false`, `smallerChunksRecover = false`,
`budgetRecovers = true`, `budgetDoublesPrompt = true`, **`dispatchRecommended = false`** — the
write-form pair is not bought, and the budget arm is priced in a specification before the next
purchase is requested. Zero model calls, CNY 0.

### R495: the budget arm priced from token components — the cache regime, not the band, sets the bill (CNY 0)

R494 priced the budget arm by scaling the R486 baseline bill by the prompt ratio 2.0608 (CNY 4.46).
R495 registers the component-wise price (`prereg/R495-longmemeval-budget-arm.md`): the bill of a
`deepseek-flash` run is three priced components (uncached miss, cached hit, completion out) on the
committed rate card, and the five committed runs of the 14.8–15.5k-character window family carry
almost the same prompt size while their cache-hit share spans 0.41%–86.34%. Record:
`eval/results/poc-longmemeval-budget-arm-r495.json` (schema `microglia.longmemeval-budget-arm/1`,
metric `longmemeval-budget-arm@price-under-cache-regimes/1`), recomputed by
`pnpm eval:longmemeval-budget-arm -- --check --record poc-longmemeval-budget-arm-r495`.

**The bills reproduce exactly.** Each committed run's recorded `usd` equals the rate-card bill of its
`(prompt - cached, cached, completion)` token triple at its detected band within USD 1e-4: four runs
were billed off-peak (R391, R395, R397, R410) and one peak (R486). Their off-peak bills span
**CNY 1.13–2.95** — a 2.6× spread wider than the band's own factor of two — while the cache-hit
share spans 0.41% (R395) to 86.34% (R397).

**The budget arm's price is a distribution, not a point.** Projecting the doubled-budget arm
(window 1,600, limit 32, budget 32,000) with cache hits held fixed gives an off-peak bill of
**CNY 3.21–5.24** (median 4.59) across the five regimes; with cache hits scaled by the prompt ratio,
CNY 1.42–5.07. At peak the same arm costs CNY 6.42–10.47. R494's CNY 4.46 sits inside the off-peak
range but does not cover the worst regime.

**The candidate is dispatchable by name.** `cortex-notes-window-stem-time-budget32k` is registered in
`CORTEX_ARM_PRESETS` as the baseline `cortex-notes-window-stem-time` with exactly `limit` 16 → 32 and
`maxChars` 16,000 → 32,000 changed.

**The next paid pair, priced.** Budget arm plus a fresh baseline, both off-peak: best CNY 4.29,
median CNY 7.05, worst CNY 8.19, **CNY 4.10 per projected +1.72 pp point**. Ceilings: CNY 5.40 for
the budget arm, CNY 3.10 for the baseline, **CNY 8.50 for the pair** (per-call worst bound 0.1038 /
0.0712; headroom 0.0562 over the worst off-peak regime). A peak dispatch stops at the cost ceiling
rather than completing. Verdict: `billsReproduce = true`, `bandsDetected = true`,
`cacheSwampsBand = true`, `specExecutable = true`, `r494WithinRange = true`,
`r494CoversWorst = false`, `ceilingCoversWorst = false`, **`dispatchRecommended = false`** — the pair
is bought only after the ceiling is confirmed. Zero model calls, CNY 0.

### R497: the residual census — what the `numeric` and `unretGold` classes are made of (CNY 0)

R493 left two residual classes on the eight committed LongMemEval-S arms: 42 answerable tasks whose
only missing gold tokens are numeric (22/42 correct, 52.38%) and 9 whose gold token sits in an answer
session never retrieved (`unretGold`, 0/9). R497 (`prereg/R497-longmemeval-residuals.md`) reads the
committed R486 record, the R493 hash-only locus fixture and the R494 shadow fixture to name their
mechanism, at zero calls.

- **`numeric` is a derived-answer class, not a missing-memory class.** All 42 tasks have at least
  one answer-session marker visible in the pack (42/42). Only 4/42 (9.52%) miss only in the sense
  that the missing number's digits appear in a differently decorated numeric token (`$`/`%`); for
  38/42 (90.48%) the answer value never appears in the pack. No R494 write-form configuration
  recovers more than 3/42 (`session-4`), the doubled-budget configuration recovers 2/42, and
  accuracy stays 20–23 of 42 across all eight arms (spread 7.14 pp). The bucket is 40/42
  multi-session; the pack shows the evidence and the answer is computed from it.
- **`unretGold` is a retrieval-depth class with a residual.** All 9 tasks sit at the 16-bullet
  retrieval cap; 4 have at least one other answer session visible (10/24 answer sessions visible in
  total). Doubling the pack budget (`window-1600-budget32k`) makes 6/9 leave `unretGold` (2 full, 4
  truncated) and leaves 3/9 unseen; all eight committed arms score 0/9.
- **Recovery is bounded.** Enumerating plain, `$`-prefixed and `%`-suffixed integers from 0 to
  200,000 recovers 89/91 distinct numeric gold-token hashes; no token text is stored in the derived
  fixture (counts and booleans only).

Verdict: `numericSessionVisible`, `numericValueAbsent`, `numericDigitTwinMinority`,
`numericWriteFormBlind`, `numericArmStable`, `unretDepthRecoverable`, `unretDepthResidual`,
`unretZeroAllArms` all true, **`dispatchRecommended = false`**. Record
`eval/results/poc-longmemeval-residuals-r497.json`, fixture
`eval/fixtures/longmemeval-residuals.json`, zero calls, CNY 0.

### R496: the budget arm against a fresh baseline — 415/500 vs 396/500, +3.8 pp, claimed (CNY 4.07)

`prereg/R496-longmemeval-budget-pair.md` fixed the pair before either arm ran: the baseline layer
`cortex-notes-window-stem-time` and its doubled pack budget twin
`cortex-notes-window-stem-time-budget32k` (`limit` 16 → 32, `maxChars` 16,000 → 32,000), each 500
tasks fresh, judge on, off-peak band (dispatches started at 10:00:17 and 10:00:26 UTC), ceilings
CNY 3.10 and 5.40 (1,100 calls each; CNY 8.50 / 2,200 calls for the pair). The two runs completed
(runs 52944151126 and 52944174101, 27m01s and 26m59s) and replay clean from their stored replies.

- **Pair.** Baseline **396/500 = 0.7920**, budget arm **415/500 = 0.8300**: 33 gained, 14 lost,
  net +19 = **+3.8 pp** (95% CI +1.1322..+5.8936 pp), discordance 0.094, exact two-sided McNemar
  **p = 0.007943**.
- **Drift.** The fresh baseline sits +0.4 pp from R486's 394/500 (limit 2.5 pp): not a drift
  finding.
- **Mechanism.** Re-deriving the R493 task classes from each record's rendered pack: baseline
  64 truncated / 9 unretGold / 26 unretOther / 5 computed / 42 numeric / 244 full, treatment
  57 / 2 / 14 / 12 / 41 / 264 (110 unscored both). **12 `truncated` → `full`**, full net **+20**
  (gates ≥6 and ≥5) — the shadow's 12-of-66 and +19 prediction is confirmed.
- **Claim.** All five gates pass (replay Ok, off-peak band only: 999 and 1,000 turns, both
  ceilings: CNY 1.0512 + 3.0233 = **CNY 4.0745** and 1,999 calls, drift, discordance) and the rule
  claims the budget arm. The product default for this lane moves to
  `cortex-notes-window-stem-time-budget32k`.
- **Cost.** CNY 4.0745 against a CNY 8.50 ceiling; the off-peak cache regime priced the baseline at
  CNY 1.0512 and the budget arm at CNY 3.0233, no embedding.

Record `eval/results/poc-longmemeval-budget-confirm-r496.json`, fixture
`eval/fixtures/longmemeval-budget-confirm.json`, zero-call readback (`pnpm
eval:longmemeval-budget-confirm -- --check --record poc-longmemeval-budget-confirm-r496`).

### R498: the judge tail and the harm ledger of the claimed arm (CNY 0)

`prereg/R498-longmemeval-error-audit.md` fixed seven gates before the record was built. The record
reads the ten committed 500-task LongMemEval-S records (the eight R493 arms plus the R496 fresh
pair) and the R493 locus fixture, at zero calls.

- **The judge tail.** Every judge call ran the model with the endpoint's default thinking mode and
  a 512-token completion allowance. On **49 of 5,000 arm-tasks** the thinking block consumed the
  whole allowance and the reply arrived empty; `parseJudgeVerdict` read it as `unparsed` and the
  harness stored `correct: false`. Per arm: 10, 4, 6, 3, 5, 6, 3, 4, 1 and **7** (the claimed
  `r496-budget32k` arm); 13 further unparsed items are answer-unparsed (candidate never parsed, no
  judge call). All 49 tails are empty replies at exactly 512 completion tokens. The claimed arm's
  **7/500 = 1.4%** is the largest share: its 415/500 = 83.0% is a lower bound, **422/500 = 84.4%**
  if the tail resolved to `yes`.
- **The harm ledger of the R496 pair.** 33 gains (31.73% of the 104 baseline-wrong tasks) against
  14 losses (3.54% of the 396 baseline-correct tasks); net +19. Gains by type: multi-session 16,
  temporal-reasoning 8, knowledge-update 5, preference 4; losses by type: temporal-reasoning 4,
  preference 3, single-session-user 3, multi-session 2, knowledge-update 1, single-session-assistant 1.
  Losses by baseline class: `full` 5, `unscored` 7, `truncated` 2. **3 of the 14 losses are
  judge-tail items**.
- **Bounds and residual.** Resolving the pair's 1 baseline tail and 7 treatment tails in every
  extreme direction leaves the delta in **+3.6 .. +5.2 pp** (recorded +3.8 pp). The claimed arm's
  85 errors are **7 judge tail + 78 adjudicated** (`full` 24, `unscored` 28, `truncated` 18,
  `numeric` 12, `unretGold` 2, `unretOther` 1); the 7 tail items are 6 single-session-preference and
  1 single-session-assistant.
- **Verdict.** All seven flags true, `repairRecommended` true, `dispatchRecommended` false. The
  next paid step is a re-judge of the tail items under a corrected judge allowance (R499).

Record `eval/results/poc-longmemeval-error-audit-r498.json`, fixture
`eval/fixtures/longmemeval-error-audit.json`, zero-call readback (`pnpm
eval:longmemeval-error-audit -- --check --record poc-longmemeval-error-audit-r498`).


### R499: repairing the judge tail — thinking off at 512 against cap headroom at 2048 (CNY 0.1483)

`prereg/R499-judge-tail-repair.md` registered the repair before the first paid call: the 49 tail
arm-tasks R498 classified, 20 controls (per arm the smallest non-tail yes and smallest non-tail no
item), and two methods on the same rebuilt judge prompt — A `thinking-off-512` (`chat(prompt, 512,
0, 'off')`) and B `thinking-on-2048` (`chat(prompt, 2048)`, default thinking). Gates: tail resolution
>= 0.80, control agreement >= 0.90; `prefer` = the cheaper method clearing both, otherwise B if it
clears both, otherwise `none`. The run used 138 calls and **CNY 0.14832** under the registered
ceiling of 160 calls / CNY 0.20, all off-peak, stop `completed`.

- **Prompt identity.** Every one of the 138 prompts was rebuilt from the full LongMemEval-S fixture
  and the stored candidate answer; any sha256 mismatch against the record's `judge.promptSha256`
  refuses the run before the first call. All 69 planned prompts matched.
- **Method A (`thinking-off-512`).** 49/49 tails resolved (45 yes, 4 no, 0 unparsed; completion
  tokens median 1), 19/20 controls agree, one flip (`r391-window/01493427`, stored no to yes),
  69 calls, **CNY 0.018**.
- **Method B (`thinking-on-2048`).** 48/49 tails resolved (34 yes, 14 no, 1 unparsed — `r496-budget32k/4baee567`
  empty at the 2048 cap), 20/20 controls agree, 69 calls, **CNY 0.13032**.
- **Verdict.** `tailResolutionA/B` and `controlAgreementA/B` all true; `prefer = thinking-off-512`
  (more resolutions, one twentieth of the cost, one faithful-looking control flip recorded);
  `repairRecommended` true; `dispatchRecommended` false — no memory arm was bought.
- **Repaired board (method A applied to tail items only).** `r391-window` 386 to 394 (78.8 pp),
  `r394-hybrid` 396 to 400 (80.0), `r395-polarity` 401 to 406 (81.2), `r397-tail` 394 to 397 (79.4),
  `r407-hybrid-polarity` 401 to 406 (81.2), `r410-validity` 394 to 400 (80.0), `r486-window` 394 to
  397 (79.4), `r486-polarity` 393 to 397 (79.4), `r496-window` 396 to 397 (79.4), `r496-budget32k`
  **415 to 421 (84.2)**. Claimed arm: 6 of its 7 tail items resolve yes, one (1c0ddc50) resolves no.
  R496 pair: stored 396 to 415 (+3.8 pp), repaired 397 to 421 (**+4.8 pp**).
- **Reading.** The tail is a completion-allowance artefact, not a judgement: removing thinking fixes
  every tail item for CNY 0.018 while reaching 20/20 control agreement. Method B's higher price
  buys no resolution and leaves one item still truncated at its 2048 cap. The costliest way to fix
  a judge remains not fixing it: every booked accuracy before R499 is a lower bound by the size of
  its tail.

Record `eval/results/poc-judge-tail-repair-r499.json`, workflow `.github/workflows/judge-repair.yml`,
replay `pnpm eval:judge-tail-repair -- --check --record poc-judge-tail-repair-r499`.


### R500: the next rung of the pack-budget ladder — budget48k against a fresh budget32k baseline (CNY 4.0205)

`prereg/R500-longmemeval-budget48k-pair.md` fixed the pair before either arm ran: two fresh 500-task
arms through `memory-lanes.yml` in the off-peak band (runs 52968181473 baseline, 52968229839
treatment), both judged under the R499 repair — the judge call carries thinking off at the same
512-token allowance (`MEMORY_LANE_JUDGE_THINKING = 'off'`), which R499 measured resolving 49/49
judge tails at 19/20 control agreement. Baseline `cortex-notes-window-stem-time-budget32k` at
ceiling CNY 3.40, treatment `cortex-notes-window-stem-time-budget48k` (`limit` 48, `maxChars`
48,000) at ceiling CNY 6.00, both 1,100 calls; pair ceiling CNY 9.40 / 2,200 calls. Gates: exact
two-sided McNemar p < 0.05 with delta > 0 claims the 48k arm, drift limit 2.5 pp from the R499
repaired board (421/500), discordance limit 0.15, and mechanism gates of 5 `truncated -> full`
conversions and 5 net `full` tasks.

- **The pair.** Baseline **426/500 = 85.2%** (CNY 1.0253, 998 calls, 2 answer-parse failures);
  treatment **440/500 = 88.0%** (CNY 2.9952, 999 calls, 1 answer-parse failure). 19 gains, 5
  losses, net +14 tasks = **+2.8 pp**, 95% CI +0.9148..+3.9125 pp, exact two-sided McNemar
  **p = 0.006611**, discordance 0.048.
- **Judge.** With thinking off at 512 the fresh baseline's 500 judge replies hold 426 yes, 72 no
  and 2 unparsed (both answer-parse failures, no judge call); the treatment's hold 440 yes, 59 no
  and 1 unparsed (answer-parse failure). Maximum judge completion is 1 token in both arms: no judge
  tail exists in either record.
- **Drift.** The fresh baseline reads 85.2% against the R499 repaired board's 84.2% (R496 stored
  83.0%): +1.0 pp, inside the 2.5 pp limit. R496's pair, R499's repaired board and R500's fresh
  baseline all sit on the same 500 tasks and fixture sha256 `fbad039f...`.
- **Mechanism.** The R493 class transition re-derived from the rendered packs: `truncated` 57 → 42,
  `full` 264 → 278, `computed` 12 → 20, `numeric` 41 → 39, `unretOther` 14 → 9, `unretGold` 2 → 2,
  `unscored` 110 → 110. 11 `truncated` tasks became `full` (gate 5), `full` net +14 (gate 5), with
  8 `truncated -> computed`, 5 `unretOther -> truncated`, 1 `unretOther -> full` and 2
  `numeric -> full`; mechanism confirmed, no mismatch.
- **Cost and bands.** CNY 1.0253 + 2.9952 = **CNY 4.0205** (1,997 calls, every turn off-peak)
  inside the CNY 9.40 pair ceiling; the provider's prefix cache served 3,421,531 of the baseline's
  3,613,268 prompt tokens (R496's identical baseline prompts) and 3,441,024 of the treatment's
  5,392,581. No embedding.
- **Verdict.** All five gates pass; the registered rule **claims the 48k arm**: the LongMemEval-S
  default moves to `cortex-notes-window-stem-time-budget48k`, and the 64k rung stays unbought.

Record `eval/results/poc-longmemeval-budget-rung-r500.json`, fixture
`eval/fixtures/longmemeval-budget-rung-r500.json`, registration
`prereg/R500-longmemeval-budget48k-pair.md`, replay `pnpm eval:longmemeval-budget-rung -- --check
--record poc-longmemeval-budget-rung-r500`.

### R501: which lever is left at the claimed 48k rung? — a zero-call lever shadow over ten configurations (CNY 0)

`prereg/R501-longmemeval-lever-shadow.md` fixed the configurations, the gates and the verdict fields
before the recorded derivation ran. The shadow replays `ingestion -> lexical search -> pack rendering`
per task in a fresh in-memory cortex store against the committed R500 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%, 349/390 = 89.49% on scored tasks),
applies the R493 token classifier and projects accuracy by the committed record's class accuracies. No
model, no embedder, no answer: zero calls, CNY 0.

- **Shadow baseline.** `window-1600-48k` (the claimed preset `cortex-notes-window-stem-time-budget48k`)
  agrees with the committed record's task class on **98 pp** (490/500, 10 mismatches): classes
  `44/2/9/20/38/277` (`truncated/unretGold/unretOther/computed/numeric/full`), unscored 110, 46,326 mean
  pack characters, 30.3 bullets, gold session visible 497, at the head 433 (mean dose 0.78), token
  coverage 83.95 pp, projected accuracy 89.45 pp against the committed 89.49 pp.
- **The next rung (`window-1600-64k`).** Mean pack 61,854 characters (x1.3352); recovers 8 of 44
  `truncated` tasks to `full` (0.1818) and nets +9 `full` (classes `33/2/7/25/37/286`, `computed` 20 ->
  25, `unretOther` 9 -> 7, `numeric` 38 -> 37); projected **+0.58 pp**; projected treatment CNY 4.0 and
  pair CNY 5.03. Below the registered +1.5 pp gate, so the rung stays unbought.
- **Depth-only (`window-1600-48k-limit64`).** Same 48,000-character budget with a 64-hit limit: x1.0006
  prompt and the identical class vector — with 48 hits already filling the pack, depth is not binding.
- **Write-form windows at 48k.** `window-3200-48k` (18.2 bullets per pack, 46,128 mean characters) recovers 6 of 44 but loses one
  `full` net (-0.07 pp, x0.9957); `window-800-48k` recovers 3 of 44 with no net `full` change (+0.06 pp,
  x0.9941). Neither clears the delta gate.
- **Read-side treatments at 48k.** Polarity head, polarity tail, validity and head+validity leave the
  class vector byte-identical to the baseline (0 pp projected). The head policy moves the gold session
  away from the first bullet: gold-at-head 433 -> 100, mean dose 0.78 -> 2.59; the validity annotation
  adds 2.49% characters (47,480 mean).
- **Verdict.** `baselineReproduces` true; `rungQualifies`, `writeFormQualifies`, `readSideQualifies`
  all false; `depthOnlyDiffers` false; best candidate `window-1600-64k` at +0.58 pp, x1.3352, projected
  pair CNY 5.03; `dispatchRecommended` false. All five registered predictions confirmed; no paid arm
  is bought. The residual 60 errors (`full` 19, `unscored` 19, `truncated` 10, `numeric` 10,
  `unretGold` 2) move the next lever to what is written and how the answer is read, not to more
  characters.

Record `eval/results/poc-longmemeval-lever-shadow-r501.json`, fixture
`eval/fixtures/longmemeval-lever-shadow.json`, registration
`prereg/R501-longmemeval-lever-shadow.md`, replay `pnpm eval:longmemeval-lever-shadow -- --check
--record poc-longmemeval-lever-shadow-r501`.

### R502: the residual ledger of the claimed 48k arm — what the last 60 errors are and what the pair cost (CNY 0)

R500 claimed `cortex-notes-window-stem-time-budget48k` (440/500 = 88.0%) against a fresh `budget32k`
baseline (426/500 = 85.2%): 19 gains, 5 losses, net +14. R501 retired the 64k rung (+0.58 pp
projection) and both read-side token-class levers (0 pp). R502 re-derives every task's R493 class
from both committed records' rendered packs, builds the pair ledger and the mechanism ledger of the
claimed arm, and scores three pre-registered mechanism candidates by their target ceiling. Zero model
calls, zero embedder calls, CNY 0.

- **Pair.** gains 19, losses 5, net +14; harm 5/426 = **1.17 pp**, gain 19/74 = **25.68 pp**; gains by
  type multi-session 7, knowledge-update 5, temporal-reasoning 4, preference 3; losses multi-session 3,
  temporal-reasoning 1, single-session-user 1. **All 5 losses are class-preserving** (from-class equals
  to-class, mean pack growth about 16,500 characters), and 14 of 19 gains are class-preserving too.
- **Memory harm.** 2 of 5 losses are abstention items (`c8090214_abs`, `gpt4_372c3eed_abs`): the
  larger pack turned a correct refusal into a wrong answer; abstention harm share **0.40** at or above
  the registered 0.20 gate, so `memoryOverturnsRefusal` is true. The other three losses are a tokenless
  counting item (`46a3abf7`), a numeric multi-session item (`gpt4_731e37d7`) and a single-session value
  item (`ec81a493`) that swapped the answer for another number from the longer pack.
- **Residual 60 of the claimed arm.** comprehension **19** (multi-session 8, temporal-reasoning 8,
  single-session-user 2, knowledge-update 1), coverage **22** (`truncated` 10, `numeric` 10,
  `unretGold` 2), excluded **19** (tokenless 10, abstention 6, preference 3). By type: multi-session 35,
  temporal-reasoning 17, single-session-preference 3, knowledge-update 3, single-session-user 2. Judge
  split: 53 deterministic misses, 6 deterministic-hit misses (all genuine wrong values: gold 4 answered
  5, gold 4 answered 3, gold 2 AM answered not-recorded, gold 500 answered not-recorded, an ordering
  answer missing one event, gold Alex answered Rachel) and 1 unparseable answer.
- **Candidates (ceilings, not projections).** `read-rehearsal` (read-side rehearsal of dated evidence
  before counting or ordering, no extra call) targets 29 misses for a **5.8 pp** ceiling;
  `write-fact-index` (write-side atomic fact/time index, one extraction call per write unit) targets 22
  for **4.4 pp**; `abstention-policy` (read-side refusal calibration, no extra call) targets 9 for
  **1.8 pp**. All three clear the +1.5 pp ceiling gate and the 8-miss segment gate; `read-rehearsal` is
  recommended for the next pre-registration (highest ceiling, call-free, first in table order).
- **Verdict.** `largestMechanism` coverage (22); `memoryOverturnsRefusal` true (0.40);
  qualifying `read-rehearsal, write-fact-index, abstention-policy`; recommended `read-rehearsal` at
  5.8 pp; `dispatchRecommended` false. All five registered predictions were confirmed; no paid arm is
  dispatched.

Record `eval/results/poc-longmemeval-residual-ledger-r502.json`, fixture
`eval/fixtures/longmemeval-residual-ledger.json`, registration
`prereg/R502-longmemeval-residual-ledger.md`, replay `pnpm eval:longmemeval-residual-ledger -- --check
--record poc-longmemeval-residual-ledger-r502`.

### R503: the read-side Chain-of-Note rehearsal on the claimed 48k arm — it hurts, and the token cap explains part of it (CNY 2.7842)

R502's residual ledger put 19 of the 48k arm's 60 misses in comprehension and 10 in tokenless answers and
named `read-rehearsal` (a read-side answer policy, no extra call, ceiling 5.8 pp) as the next mechanism to
buy. `prereg/R503-longmemeval-rehearsal-pair.md` fixed the pair before the treatment ran: the committed R500
48k record (440/500) staged as the baseline, a fresh `cortex-notes-window-stem-time-budget48k-rehearsal`
arm as the treatment, exact two-sided McNemar over 500 tasks, and a refusal guard over the 30 abstention
tasks. The rehearsal prompt is the paper's Chain-of-Note reading strategy (arXiv:2410.10813, Figure 13): a
dated evidence list first, then a final line beginning with `Answer:`, and the scorer reads only that final
line so the scratchpad earns no credit.

- **Pair.** Treatment **423/500 = 84.6%** against baseline **440/500 = 88.0%**: **7 gains, 24 losses**, net
  **-17 tasks = -3.4 pp**, exact two-sided McNemar **p = 0.003327**, 95% CI **-4.7870..-1.2633 pp**,
  discordance 0.062. The registered prediction of a positive delta at or above +1.5 pp is refuted; the
  predictions that the refusal guard and the price hold are confirmed.
- **Cost of the style.** Mean completion 1,125 tokens against 375 (3.0x); 17 replies hit the 4,096-token
  answer allowance and **13 came back empty** (parse failures 13 against 1 for the baseline), the rest of
  the parsed replies (485/487) carried an `Answer:` line. Mean reply length 736 characters against 214.
- **What the losses are.** By question type: multi-session 9, single-session-preference 6,
  knowledge-update 5, temporal-reasoning 3, single-session-user 1; 3 of the losses are empty replies and no
  loss carries the same answer text as its baseline reply.
- **Refusal guard.** 30 abstention tasks: 24 correct on both arms, 3 gained and 3 lost; guard holds
  (`abstentionLosses <= abstentionGains`), `memoryOverturnsRefusal` false.
- **Mechanism.** The pack class vector is identical on both arms (truncated 42, unretGold 2, unretOther 9,
  computed 20, numeric 39, full 278, unscored 110): a read-side style changes no pack byte, so the whole
  delta is answer behaviour and cap loss.
- **Bill.** Treatment CNY 2.7842 / 987 calls (ceiling CNY 6.00 / 1,100), baseline staged at CNY 2.9952 /
  999 calls (spent in R500), pair CNY 5.7794 / 1,986 calls (ceiling CNY 9.40 / 2,100), all off-peak, no
  embedding.
- **Verdict.** Registered outcome **answer_allowance** (parse failures 13 above the limit of 10, no claim
  made), `gates.parseOk` false, `gates.mcnemarOk` true but `gates.deltaGateOk` false; the 48k arm stays the
  default, the rehearsal is retired and the next paid candidate is the write-side fact index.

Record `eval/results/poc-longmemeval-rehearsal-pair-r503.json`, fixture
`eval/fixtures/longmemeval-rehearsal-pair-r503.json`, dispatch record
`eval/results/poc-memory-lane-full-lme-window-rehearsal-r503.json` (workflow run 52997961426),
registration `prereg/R503-longmemeval-rehearsal-pair.md`, replay
`pnpm eval:longmemeval-rehearsal-pair -- --check --record poc-longmemeval-rehearsal-pair-r503`.

### R504: can a smaller write unit recover the truncated facts at the same 48k budget? No — the family saturates (CNY 0)

- **Question.** R501 closed the deterministic levers at the claimed 48k rung (the 64k rung projects
  +0.58 pp; depth alone changes nothing; the 800-character window at a 48-hit limit recovered 3 truncated
  tasks for a net of zero `full`). R502 named 22 coverage misses (`truncated` 10, `numeric` 10,
  `unretGold` 2) with a 4.4 pp ceiling for a write-side fact index. A fact index costs a model call per
  write unit; a smaller deterministic window with a proportionally deeper hit list is its zero-call shadow.
- **Design.** Six configurations, all at the unchanged 48,000-character budget, replayed through
  ingestion, lexical search and pack rendering over the 500 released tasks: `window-1600-limit48` (the
  claimed preset, shadow baseline), `window-1600-limit96` (depth-only control), `window-800-limit96`,
  `window-400-limit192`, `window-200-limit384`, `window-3200-limit24` (coarse control).
- **Baseline.** The shadow baseline agrees with the committed 48k record on 98 pp of tasks (10 mismatches).
- **Depth-only control.** `window-1600-limit96` is identical to the baseline class vector
  (44/2/9/20/38/277): 48 notes already fill the 48,000 characters, so depth is not binding at this budget.
- **Unit-budget family.** 800/96, 400/192 and 200/384 collapse to the same vector 42/2/8/22/39/277:
  projected **+0.06 pp** on the committed class accuracies, 3 to 4 of 44 `truncated` tasks recovered, net
  `full` 0 — each recovery costs one `full` task elsewhere.
- **Coarse control.** 3,200 characters at 24 hits: projected -0.07 pp, net `full` -1.
- **Verdict.** No candidate clears the +1.5 pp gate (best `window-400-limit192`, 0.06 pp at prompt x1.0004,
  projected pair CNY 4.03); `dispatchRecommended` false; all five registered predictions hold; CNY 0, 0 calls.
- **Next.** The write-side fact index (one extraction call per write unit) or an answer-allowance design
  that fits the 4,096-token cap, since R503 showed the read-side style spent it.

Record `eval/results/poc-longmemeval-unit-budget-shadow-r504.json`, fixture
`eval/fixtures/longmemeval-unit-budget-shadow-r504.json`, registration
`prereg/R504-longmemeval-unit-budget-shadow.md`, replay
`pnpm eval:longmemeval-unit-budget-shadow -- --check --record poc-longmemeval-unit-budget-shadow-r504`.

### R505: what does a write-side fact index cost at the arm's ceiling? CNY 98.65 at the cheapest granularity — a 22-task pilot fits (CNY 0)

- **Question.** R502 named the write-side fact index the largest untested mechanism on the claimed
  48k arm (22 coverage misses, ceiling 4.4 pp) and marked it `extraCall: true`, one extraction call
  per write unit. R503 retired the read-side rehearsal and R504 closed the deterministic write-unit
  levers at the same 48k budget (best projected +0.06 pp, net `full` 0). What no round priced is
  the index itself: the lane's intake is deterministic, so units, characters and a rate-card bill
  can be computed before any model is bought.
- **Population.** `laneChunkItems(task, granularity, time=true, windowChars=1600)` over the released
  500 tasks, plus the same counts restricted to the 22 tasks the R502 ledger marks as coverage
  misses (wrong answer and class `truncated`, `unretGold`, `unretOther` or `numeric`).
- **Bill model.** One extraction call per write unit at the committed deepseek-flash off-peak row
  (`miss` 0.15, `out` 0.6 USD per million tokens, 7.2 conversion): prompt tokens = ceil(chars / 4)
  + 120 instruction tokens per call, output tokens = 256 per call; input-only floor reported beside
  the total; ceilings fixed at CNY 6 for the full arm and CNY 6 for the targeted pilot.

| granularity | units | chars | mean chars/unit | full CNY (input floor) | 22-task pilot CNY |
|---|---:|---:|---:|---:|---:|
| `turn` | 246,750 | 256,007,309 | 1,037.52 | 373.9867 (101.101) | 16.2086 |
| `window` (1,600 chars) | 191,831 | 256,062,228 | 1,334.83 | 306.1476 (93.9982) | 13.3726 |
| `session` | 23,854 | 256,230,205 | 10,741.6 | **98.6544 (72.2736)** | **4.2775** |

- **Verdict.** No granularity fits the CNY 6 arm ceiling; the cheapest (`session`) is 16.44x it and
  costs CNY 22.42 per accuracy point at the R502 4.4 pp ceiling. Its input-only floor alone is 12.05x
  the ceiling because every granularity reads the same ~256M characters of haystack text: the
  price is the haystack, not the call count, so batching or smaller windows cannot reduce the full
  bill into the ceiling. The targeted 22-task pilot at `session` granularity (1,006 calls,
  11,238,011 characters, CNY 4.2775) fits the CNY 6 pilot ceiling; the `turn` and `window` pilots do
  not (per-call instruction and output allowances dominate at fine units). `pilotRecommended` true,
  `dispatchRecommended` false: the record recommends only a targeted mechanism pilot as R506.
- **Caveat.** These are rate-card prices of a token planning floor, not a measured bill or accuracy:
  the extractor's real tokenizer, output length and factual precision are unmodelled, and the pilot
  bill excludes the answer and judge calls a pilot would also pay.

Record `eval/results/poc-longmemeval-write-index-r505.json`, fixture
`eval/fixtures/longmemeval-write-index-r505.json`, registration
`prereg/R505-longmemeval-write-index-feasibility.md`, replay
`pnpm eval:longmemeval-write-index-feasibility -- --check --record poc-longmemeval-write-index-r505`.

### R507: can a free pack-overlap signal find the 9 abstention misses at 48k? No — every feature nets at or below zero (CNY 0)

- **Question.** R502 scored the read-side refusal candidate `abstention-policy` at a 1.8 pp ceiling
  over 9 misses (6 `abstention`, whose gold is that the information was not stated, and 3
  `single-session-preference`, whose gold is a preference answer rather than a refusal).
  A refusal policy that fires only when the rendered pack has little lexical overlap with the
  question costs nothing, since the pack is already rendered. Do any of five free overlap features
  separate those 9 targets from the 440 tasks the claimed 48k arm answers correctly?
- **Population.** All 500 released tasks of the claimed 48k record (`poc-memory-lane-full-lme-window-budget48k-r500`,
  440/500 = 88.0%), labelled by the R502 residual ledger: `answerable` 390, `tokenless` 50,
  `abstention` 30, `preference` 30; the 9 targets are wrong rows with reason `abstention` or
  `preference`.
- **Features.** Five numbers read only the question and the rendered 48k pack: `coverage` (question
  token share anywhere in the pack, bp), `maxLine` (best single-line coverage, bp), `keyCoverage`
  (capitalised or digit-bearing tokens' coverage, bp), `support` (shared tokens of the best line),
  `packChars` (rendered pack length). NFKD, lowercase, length two or more, stopwords removed, light
  suffix stripping.
- **Verdict.** No feature clears the 8-recovery (+1.6 pp) gate; every best net is at or below zero:
  `coverage` cutoff 6,000 bp fires on 1 task for 0 gains and 1 loss (net −1, projected −0.20 pp),
  `maxLine` cutoff 2,727 fires 2 for net −1, `support` cutoff 1 and `packChars` cutoff 7,615 each
  fire 1 for net −1, `keyCoverage` cutoff 0 fires 4 for net −4. `cleared` false,
  `dispatchRecommended` false; the `abstention-policy` candidate retires at zero calls and the only
  unmeasured lever on these 9 misses is a paid read-side self-check in a fresh registration.
- **Caveat.** The cutoff is chosen in-sample over the same 500 rows, so every net is optimistic; the
  ledger reads one arm on one split and never claims accuracy.

Record `eval/results/poc-longmemeval-abstention-signals-r507.json`, fixture
`eval/fixtures/longmemeval-abstention-signals-r507.json`, registration
`prereg/R507-longmemeval-abstention-signals.md`, replay
`pnpm eval:longmemeval-abstention-signals -- --check --record poc-longmemeval-abstention-signals-r507`.

### R509: the arm-family oracle and the structural floor — 44 tasks solved by no arm, 456/500 oracle, 16 flippable (CNY 0)

`prereg/R509-longmemeval-consensus-floor.md` fixed the family, the gates and the refutations before the
ledger was built. The record reads the fourteen committed 500-task LongMemEval-S records (one model
`deepseek-flash`, one judge, identical generation caps, different chunking, pack budgets and read
forms) together with the committed R502 residual ledger, at zero calls.

- **The family oracle.** Over the 14 arms the per-task maximum is **456/500 = 91.20 pp**: union 456,
  floor 44, `solvedByAll` 146; the histogram is 0:44, 1:6, 2:10, 3:7, 4:16, 5:6, 6:6, 7:6, 8:5, 9:7,
  10:12, 11:11, 12:12, 13:206, 14:146. The claimed 48k arm is the strongest single arm
  (440/500 = 88.00 pp) with 3 unique hits; only `r384` (1), `window-budget32k-r500` (1),
  `window-hybrid-pre32-r394` (1) and the claimed arm have any unique hits.
- **The claimed arm's residual.** Of its 60 misses **44 are solved by no committed arm** (structural)
  and **16 are solved by at least one sibling arm** (flippable, 3.20 pp). Structural: class `full` 13,
  `unscored` 11, `truncated` 10, `numeric` 8, `unretGold` 2; reason `answerable` 33, `tokenless` 7,
  `abstention` 2, `preference` 2. Flippable: class `unscored` 8, `full` 6, `numeric` 2; reason
  `answerable` 8, `abstention` 4, `tokenless` 3, `preference` 1.
- **Verdict.** `floorHolds` true (44 ≥ 30), `flippableHolds` true (16 ≥ 8), `oracleBelowGate` true
  (91.20 < 95 pp), `dispatchRecommended` false. Read-form selection over this family leaves 8.80 pp
  unreachable; the next levers must change what is written (R506 write-side extraction) or how a task
  is decided (R508 read-side self-check), not which committed read form is used.
- **Caveat.** The family mixes read forms and pack budgets (from the 14k window up to the 48k arm), so
  the union is a per-task maximum over a heterogeneous family and not one treatment contrast; the
  stored verdicts are used as committed and the R499 judge-tail repair is not applied here; the
  oracle is not achievable by any single arm.

Record `eval/results/poc-longmemeval-consensus-floor-r509.json`, fixture
`eval/fixtures/longmemeval-consensus-floor.json`, registration
`prereg/R509-longmemeval-consensus-floor.md`, replay
`pnpm eval:longmemeval-consensus-floor -- --check --record poc-longmemeval-consensus-floor-r509`.

### R510: which R502 candidates still have targets above the family floor? `read-rehearsal` 20 / `write-fact-index` 20 / `abstention-policy` 4 structural (CNY 0)

`prereg/R510-longmemeval-floor-overlap.md` fixed the predicates and the 8-structural-target gate
before the ledger was built. The record re-applies the three R502 target predicates to the committed
R509 fixture (500 rows, fourteen-arm correctness vector, R502 class and reason), at zero calls.

- **Structural vs flippable targets.** `read-rehearsal` targets 29 misses: **20 structural** (4.00 pp
  incremental over the 91.20 pp family oracle) and 9 flippable. `write-fact-index` targets 22: **20
  structural** (4.00 pp) and 2 flippable. `abstention-policy` targets 9: only **4 structural**
  (0.80 pp) and 5 flippable.
- **Verdict.** `segmentGate` 8; `bestIncremental` 20 tasks (4.00 pp) on `read-rehearsal`;
  `anyIncrementalQualifies` true; `abstention-policy` fails the incremental gate; `dispatchRecommended`
  false. A perfect read-side self-check (R508) can add at most 0.80 pp over the family oracle, not the
  1.8 pp its ceiling against the claimed arm suggested.
- **Reading.** Over half of the refusal candidate's targets are already solved by a sibling read form;
  the two big candidates keep 4.00 pp each of targets no committed arm solves, so the next levers stay
  the write-side extraction (R506) and a comprehension-side mechanism.
- **Caveat.** The ceilings are task-count ceilings at 0.2 pp per task, not modelled recovery rates; a
  flippable target says a sibling arm solves the task, not that the candidate mechanism can.

Record `eval/results/poc-longmemeval-floor-overlap-r510.json`, registration
`prereg/R510-longmemeval-floor-overlap.md`, replay
`pnpm eval:longmemeval-floor-overlap -- --check --record poc-longmemeval-floor-overlap-r510`.

### R511: two draws of one arm disagree on 20 to 23 of 500 tasks while their net drift stays within 11 — the lane's replicate band (CNY 0)

`prereg/R511-longmemeval-replicate-noise.md` fixed the pairs, the band definition and the comparisons
before the ledger was built. Seven committed 500-task records carry three arms twice and the two
claimed ladder rungs; `promptSha256` is the identity check, so a task whose two hashes match was given
a byte-identical context.

- **Identity.** budget32k and window match on 500/500 prompt hashes; polarity on 486/500 (that arm
  was re-run after the pack rendering changed on 14 tasks, so its prompt-matched subset is reported
  beside the full count).
- **Replicate disagreement.** budget32k 23 discordant (4.60 pp, net +11 tasks, exact two-sided sign
  test p 0.0347), polarity 22 (4.40 pp, net -8, p 0.1338), window 20 (4.00 pp, net +2, p 0.8238). On
  the prompt-matched subset: 23, 21 and 20 discordant, net +11, -7 and +2.
- **Band.** The largest absolute net drift is **11 tasks (2.20 pp)** and the largest discordance 23
  (4.60 pp). Both claimed rungs sit outside the band: r496-budget32k +19 tasks (47 discordant,
  p 0.0079) and r500-budget48k +14 (24 discordant, p 0.0066). The budget32k replicate also shows that
  a naive p<0.05 bar on this lane can be met by nondeterminism alone, which is why each rung was
  registered before its dispatch.
- **Gates.** The 8-task R508 self-check gate sits inside the band and the 16-task R509 flippable pool
  sits inside the replicate discordance and above the band: neither is separable from single-draw
  nondeterminism without a replicate, and the next paid step is a replicate of the claimed 48k arm.
- **Cost.** Identical prompts cost different money: budget32k CNY 3.0233 / 1.0253 and window CNY
  2.1665 / 1.0512, because the provider's prefix cache served the prompts of the second draw.

Record `eval/results/poc-longmemeval-replicate-noise-r511.json`, fixture
`eval/fixtures/longmemeval-replicate-noise.json`, registration
`prereg/R511-longmemeval-replicate-noise.md`, replay
`pnpm eval:longmemeval-replicate-noise -- --check --record poc-longmemeval-replicate-noise-r511`.

### R513: the readback of the three paid runs — R506 proceeds at 8/22, R508 retires at net -19, R512 reproduces the 48k arm at 439/500 (CNY 5.5621)

Three pre-registered runs were dispatched in the 04:00 UTC off-peak window on 2027-01-01 and read
back here at zero further calls. Both pilots replay from their stored replies with
`--fixture` against the released 256 MB split; the second draw is folded into the four-pair
replicate ledger.

- **R508, the read-side self-check: retire.** On the 60 `abstention`/`preference` tasks the
  self-check answered `yes` 3 times and `no` 57 times. Split by question type: on the 30
  `abstention` tasks every `no` was judged right (6 of 6 abstention targets recovered, 0 of 24
  controls lost); on the 30 `preference` tasks 27 `no`s lost 25 of 27 controls and left all 3
  preference targets wrong. Net **6 recovered - 25 lost = -19** (-3.8 pp projected) against the
  8-task gate, at CNY 0.7402 / 123 calls, 0 parse failures. The refusal is a correct abstention
  detector and a broken preference answerer: without a question-type classifier it destroys 25
  right answers to recover 6 wrong ones.
- **R506, the write-side fact index: proceed.** On the 22 coverage misses of the claimed 48k arm,
  1,006 session extraction calls produced 5,837 notes and the 48k read side answered 22/22 with 0
  parse failures: **8 recovered** — `truncated` 3 of 10, `numeric` 5 of 10, `unretGold` 0 of 2 —
  meeting the 8-recovery gate exactly (+1.6 pp projected), at CNY 3.6850 / 1,050 calls inside the
  CNY 6 ceiling. The prereg predicted fewer than 8 and is refuted; `proceed` authorises a priced,
  pre-registered design of an in-budget full-split treatment (the R505 price of an unselective
  500-task index was CNY 98.65, so the design must be selective or query-time) and claims no split
  accuracy.
- **R512, the second draw of the claimed arm: 439/500 = 87.8%.** Against R500's 440/500 the prompt
  hashes match on 500/500 tasks, 17 are discordant (3.40 pp), net -1 task, exact sign test p 1.0,
  for CNY 1.1369 (5,202,625 of 5,392,548 prompt tokens served by the prefix cache). The four-pair
  replicate band stays **11 tasks (2.20 pp)** with max discordance 23; R511's gates and rung
  placements are unchanged, and the lane's 88.0% default reproduces within one task.

Records `eval/results/poc-longmemeval-extract-pilot-r506.json`,
`eval/results/poc-longmemeval-selfcheck-r508.json` and
`eval/results/poc-longmemeval-replicate-noise-r513.json`; fixture
`eval/fixtures/longmemeval-replicate-noise-r513.json`; replay
`pnpm eval:longmemeval-48k-replicate -- --check --record poc-longmemeval-replicate-noise-r513`.

### R514: a selective write-side index cannot both fit the CNY 6 ceiling and cover the 8 recoveries — retire (CNY 0)

`prereg/R514-longmemeval-selective-index.md` fixed the two selectors, the token plan, the ceiling
and the gate before the fixture was derived. The query-time selector ranks a task's sessions by
distinct question content tokens present in the session text (ties by haystack order); the
ingest-side selector keeps sessions over the 1,600-character window.

- **Price.** k = 1: 500 calls, CNY 2.4514 planning / CNY 1.7965 anchor; k = 2: 1,000 calls, CNY
  4.9241 / 3.5930; k = 3: 1,500 calls, CNY 7.4266 (over the ceiling); k = 4: CNY 9.9149; k = 5: CNY
  12.3491. The ceiling leaves k = 1 and k = 2 only.
- **Coverage.** Answer-session recall is 367/500 (73.4%) at k = 1, 409 (81.8%) at k = 2, 428
  (85.6%) at k = 3, 445 (89.0%) at k = 4, 454 (90.8%) at k = 5. Of the 22 misses the top k covers
  15, 17, 17, 18, 18; of the 8 R506 recoveries it covers 6, 6, 6, 7, 7. Covering all 8 needs
  **k = 30** — 15,000 calls, anchor CNY 53.8950 — because one numeric recovery's answer session
  ranks 30th.
- **Ingest side.** 22,933 of 23,854 sessions (96.1%) exceed the 1,600-character window: CNY
  94.2366 planning / CNY 82.3983 anchor (15.7x the ceiling). Length selects nothing.
- **Verdict.** `outcome` retire, `bestAffordableK` 1 with 6 recoveries (1.20 pp) against the
  8-recovery (1.6 pp) gate, `dispatchRecommended` false.

Record `eval/results/poc-longmemeval-selective-index-r514.json`, fixture
`eval/fixtures/longmemeval-selective-index-r514.json`, registration
`prereg/R514-longmemeval-selective-index.md`, replay
`pnpm eval:longmemeval-selective-index -- --check --record poc-longmemeval-selective-index-r514`.

### R515: the 19 comprehension misses are a reader ceiling, not a placement or size failure (CNY 0)

`prereg/R515-longmemeval-comprehension-anatomy.md` fixed the population (the 19 comprehension misses
of the R500 48k arm), the six measures and the six gates before the fixture was derived. Every
measure is re-derived from the committed R500 record, its byte-identical R512 replicate, the R493
locus fixture and the released full fixture; no model or embedder is called and no pack text is
stored.

- **Pack shape.** Packs run 46,011 to 47,909 characters (mean 47,341.32, median 47,429) and 16 to 43
  bullets (median 33), so all 19 sit in the long-pack regime with a 1,898-character spread.
- **Placement.** The gold bullet is bullet 1 for 15 of 19 (78.95%) and in the top two for 15; one
  sits in the back half and none is missing. `goldHead` clears the 70% gate: position does not
  explain the misses.
- **Answer writability.** All 51 answer content tokens (19/19 tasks) are present in their packs,
  but only 10 of 19 answers (52.63%) occur verbatim — most gold answers require composition.
- **Replies.** 5 of 19 replies (26.32%) match the fixed refusal pattern although every gold token is
  present. Types: multi-session 8, temporal-reasoning 8, single-session-user 2, knowledge-update 1.
- **Replicate.** 16 of 19 miss again in R512; the 3 flips sit inside the +/-2.2 pp replicate band
  R511 measured.
- **Verdict.** All six gates hold (`headDominant`, `packsLong`, `tokensComplete`, `literalRare`,
  `refusalMaterial`, `replicateStable`), `readerCeiling` true, `nextLever` `reader-reasoning`,
  `dispatchRecommended` false.

Record `eval/results/poc-longmemeval-comprehension-anatomy-r515.json`, fixture
`eval/fixtures/longmemeval-comprehension-anatomy-r515.json`, registration
`prereg/R515-longmemeval-comprehension-anatomy.md`, replay
`pnpm eval:longmemeval-comprehension-anatomy -- --check --record poc-longmemeval-comprehension-anatomy-r515`.

### R516: only decompose-then-answer fits the CNY 6 ceiling — CNY 4.3917 against a CNY 2.9955 baseline (CNY 0 spent)

`prereg/R516-longmemeval-reader-pricing.md` fixed three reader-side candidates, the per-task token
flow to price them from and the CNY 6 ceiling before the fixture was derived. Every number is
arithmetic over 500 rows of token counts (answer prompt, cached, completion; judge prompt, cached,
completion) and the committed off-peak rows of `eval/manifests/model-rates.json`; no model, embedder
or judge is called.

- **Baseline reproduces.** Recomputing the flash answer and judge bills from tokens gives CNY 2.9955
  (answer CNY 2.8883 + judge CNY 0.1072), 0.0003 above the record's CNY 2.9952, inside the CNY 0.01
  tolerance; 5,293,185 prompt tokens of which 3,438,848 cached and 187,804 completion tokens.
- **Stronger reader priced out.** `deepseek-v4-pro` on the same token flow: CNY 12.1411 (4.05x
  baseline, +9.1456), CNY 27.9377 with no cache. Two ceiling multiples.
- **Decompose-then-answer fits.** Pass 1 emits a 384-token plan over the pack, pass 2 reads 504
  tokens (120 instruction + 384 plan) and answers in at most 512 tokens: CNY 4.3917 (1.47x baseline,
  +1.3962), CNY 8.0314 without cache. Headroom CNY 1.6083, CNY 0.872625 per accuracy point at the
  gate.
- **Second read priced out and refuted.** Two full flash reads: CNY 6.1784 (2.06x, +3.1829), CNY
  13.4577 without cache; `mechanismRefuted` true on R503 (13 of 29 unparsed) and R508 (net -19).
- **Verdict.** Exactly one affordable unrefuted candidate: `outcome` `proceed`, `recommended`
  `decompose-then-answer`, `dispatchRecommended` false. Projections: 448/500 = 89.6% at the 8-task
  gate, 459/500 = 91.8% if all 19 comprehension misses recovered.

Record `eval/results/poc-longmemeval-reader-pricing-r516.json`, fixture
`eval/fixtures/longmemeval-reader-pricing-r516.json`, registration
`prereg/R516-longmemeval-reader-pricing.md`, replay
`pnpm eval:longmemeval-reader-pricing -- --check --record poc-longmemeval-reader-pricing-r516`.

### R517: the decompose-then-answer reader is refuted on both cost and accuracy — stopped at 443/500 tasks (CNY 5.9033 spent)

`prereg/R517-longmemeval-decompose-pilot.md` registered the one reader candidate R516 priced inside the
CNY 6 ceiling: a 384-token evidence plan over the pack, then an answer from the plan and the question
alone in at most 512 tokens, judged by the official judge prompt. The run was dispatched off-peak at
10:00:35Z (run 53122717549) and completed `success` at 10:28:49Z.

- **Stopped by the cost ceiling.** 443 of 500 tasks before the CNY 6 ceiling: 1,304 calls (443 plans,
  443 answers, 418 judges), 4,900,145 prompt tokens of which 640 cached, 141,562 completion tokens,
  **CNY 5.9033** (USD 0.8199). `planComplete` false, `targetsMatched` false.
- **The reader lost more than it recovered.** Recovered 5, lost 36, **net -31** (368/443 = 73.60%
  against the baseline's 399/443 = 79.80%, **-6.20 pp**). Excluding the 25 parse failures, the 418
  parsed answers still net **-11** (5 recovered, 16 lost).
- **The answer cap truncated a quarter of the losses.** 25 of 443 answers trimmed to nothing with
  completionTokens at exactly 512, 36 answers ended at 512 in all; 30 of 443 plans ended at the 384
  cap; no plan was empty. `parseGuard` false against a tolerance of one.
- **The cost model was refuted.** R516 priced CNY 4.3917 per 500 tasks (0.008783 per task) assuming
  the R500 answer call's cache share. The plan prompt opens with a new instruction, so it drew **0
  cached tokens** across 4,709,022 prompt tokens while the R500 answer prompt drew 64.97% cached; the
  measured rate is **0.013326 per task**, **6.663** projected to 500 tasks and **2.22x** the CNY
  2.9952 baseline. The plan call alone cost CNY 5.42 of the 5.90.
- **Verdict.** `outcome` `incomplete` with `ceilingRespected` true, `judgeComplete` true,
  `promptsHashed` true; the mechanism is retired at these caps and the frontier stays at the R500 48k
  arm (440/500 = 88.0%).

Record `eval/results/poc-longmemeval-decompose-r517.json`, targets fixture
`eval/fixtures/longmemeval-decompose-targets-r517.json`, registration
`prereg/R517-longmemeval-decompose-pilot.md`, replay
`pnpm eval:longmemeval-decompose-pilot -- --check --record poc-longmemeval-decompose-r517 --fixture <dir holding longmemeval-full.json>`.

### R518: the stronger reader recovers 4 of 19 comprehension misses, and the same prompt costs CNY 26.26 per 500 tasks — the reader branch is closed at CNY 1.0505

`prereg/R518-longmemeval-strong-reader-pilot.md` registered the one reader lever the lane had never
measured: `deepseek-v4-pro` on the byte-identical prompt of the claimed 48k arm, with the 19
comprehension misses ordered first and a projection fuse after every 20 dispatched tasks. The run
was dispatched at 12:11:57Z (run 53136671288) and completed `success` at 12:14:14Z.

- **One variable only.** Each prompt is rendered from the R500 record's own pack and refused unless
  its sha256 equals the R500 `promptSha256` for that task: 20/20 in the run, 500/500 in the
  offline preflight. The judge stayed on `deepseek-flash`, 512 tokens, thinking off.
- **Probe dead.** 4 of 19 comprehension misses recovered (`51a45a95`, `dd2973ad`, `ec81a493`,
  `gpt4_9a159967`) against the gate of 8: outcome `probe-dead`. Because every dispatched task was
  one the baseline missed, the net on the 20 is +4 with zero losses; even a loss-free rest of the
  split caps the net at +4, below the gate.
- **The R516 price is refuted.** The bill after 20 tasks is CNY 1.0505 (40 calls, 220,392 prompt
  tokens, 384 cached, 1,375 completion tokens) and answer prompts drew **0 of 216,082 cached**;
  the projection is **CNY 26.2625** per 500 tasks, **2.02x** the CNY 13 ceiling and **8.77x** the
  CNY 2.9952 baseline. `stop = projection-ceiling`; ceilings respected.
- **The reader answers shorter, not better.** Mean completion on the 19 misses was 69.8 tokens for
  pro against 990.1 for flash on the same tasks, and 15 of the 19 still wrong with only 1 refusal.
  The reply text was nearly the same length (262.9 against 281.3 characters), so the gap is reasoning:
  R500 sent no thinking field (provider default on) and R518 sent thinking disabled. The run therefore
  compares `pro (thinking off)` against `flash (thinking on by default)`; the price finding is unaffected
  (0% answer cache, 97.4% of the bill is the prompt) and `pro (thinking on)` stays untested at 28.5 to
  32.8 CNY per 500 tasks.
- **Verdict.** Reader branch closed at CNY 1.0505; the frontier stays at the R500 48k arm (440/500
  = 88.0%), and the remaining gaps are the 22 coverage and 19 excluded tasks.

Record `eval/results/poc-longmemeval-strong-reader-r518.json`, targets fixture
`eval/fixtures/longmemeval-strong-reader-targets-r518.json`, registration
`prereg/R518-longmemeval-strong-reader-pilot.md`, replay
`pnpm eval:longmemeval-strong-reader-pilot -- --check --record poc-longmemeval-strong-reader-r518 --fixture <dir holding longmemeval-full.json>`.

### R519: exact statements share nothing, content identity saves 18.1% and still bills CNY 68.38 — a write-side index cannot reach 94.0%

R519 priced a shared write-side fact index at zero calls on the released LongMemEval-S fixture and
the committed R506 extraction record.

| quantity | value |
|---|---:|
| session instances (500 tasks, lane chunker) | **23,854** |
| distinct exact statements | **23,854** (share **0.00%**) |
| distinct contents (date/session prefix stripped) | **19,540** (share **18.09%**) |
| total statement characters | 256,230,205 |
| first-occurrence content characters | 210,661,271 |
| R506 extraction calls joined by prompt sha256 | **1,006 / 1,006** |
| prompt-token fit (tokens per character) | slope **0.221415**, intercept **287.13**, R2 **0.9645**, rmse **216.4**, max 1,579.4 |
| naive full-split bill (23,854 calls) | **CNY 83.2487** = 13.87x CNY 6, 27.79x CNY 2.9952 |
| shared bill (19,540 calls) | **CNY 68.3774** = 11.40x CNY 6, 22.83x CNY 2.9952 |
| oracle bill (R506 as paid, 1,006 calls) | CNY 3.6142 (fits CNY 6, oracle-targeted) |
| R506 coverage recoveries | **8 / 22** (truncated 3, numeric 5) |
| measured ceiling | **448 / 500 = 89.6%** |
| class ceiling (all 22 coverage misses recovered) | 462 / 500 = 92.4% |
| gap to the 94.0% reference | **-22 tasks, -4.4 pp** |
| notes pack vs claimed pack on the same 22 tasks | **2,266** vs **30,892** characters (13.63x smaller) |

Outcome **`retire`**: the shared bill is 11.40x the ceiling, and the coverage branch cannot reach
94.0% even with all 22 misses recovered. Record
`eval/results/poc-longmemeval-shared-index-ledger-r519.json`, fixture
`eval/fixtures/longmemeval-shared-index-ledger-r519.json`, registration
`prereg/R519-longmemeval-shared-index-ledger.md`, replay
`pnpm eval:longmemeval-shared-index-ledger -- --check --record poc-longmemeval-shared-index-ledger-r519`.

### R520: 18 of 19 excluded misses are fluent answers, and R514's k=1 probe recovers 0 of 8 for CNY 0.0511

| Measurement | Result |
|---|---:|
| Excluded 19 anatomy (zero calls) | 10 tokenless, 6 abstention, 3 preference = 3.8 pp ceiling |
| Reply shapes | refusal 1, hedged 2, enumeration 4, numeric 2, entity 1, other 9; judge-only wrong 2 |
| Token / pack usage | 15,054 answer completion tokens; 46,992 mean pack characters |
| R507 best free signal | `coverage` nets -1 on 500 tasks → `retire`, no paid arm |
| k=1 probe (22 tasks, off-peak, run 53150464146) | 66 / 80 calls, **CNY 0.0511 / 0.50**, 85,922 prompt tokens, 74,365 cached (86.55%) |
| Realised recovery | **0 of 8** R506 recoveries vs R514's 6/8 covered upper bound; **7 of 22 rendered packs empty (31.8%)**, 55 of 193 notes discarded |
| Decision | `no-go`; no 500-task purchase (R514's CNY 2.4514 k=1) authorised |

Replay: `pnpm eval:longmemeval-excluded-anatomy -- --check --record poc-longmemeval-excluded-anatomy-r520` and
`pnpm eval:longmemeval-selective-probe -- --check --record poc-longmemeval-selective-probe-r520`.

### R521: the read gate is blind to 144 of 193 notes, and the pack loses none

| Stage / quantity | value |
|---|---:|
| packs reproduced against the paid record (local pipeline) | **22 / 22** |
| funnel | **193 extracted -> 193 admitted -> 49 candidates -> 49 hits -> 49 rendered** |
| loss at admission (cortex value gate 0.5; note value 0.6851) | **0** |
| loss at candidacy (no shared Porter stem with the question) | **144 of 193 = 74.6%** |
| loss at the top-48 cut / at the 48,000-character budget | **0 / 0** |
| empty packs | **7 of 22** = 6 selector misses + 1 gold read with no bridge |
| answer tokens visible in notes / in pack | **4 / 22** and **4 / 22** (0 lost by rendering) |
| outcome | **`candidacy-bound`**, no paid arm |

Replay: `pnpm eval:longmemeval-read-loss-anatomy -- --check --record poc-longmemeval-read-loss-anatomy-r521`.

### R522: four relaxed read gates render more notes and surface no additional answer

| Stage / policy | candidates | rendered | empty packs | answerInPack |
|---|---:|---:|---:|---:|
| stage: answer token in selected session -> in notes -> in pack(all notes) | — | — | — | **9 -> 4 -> 4** |
| P0-gate (shipped, reproduces R521 22/22) | 49 | 49 | 7 | **4** |
| P1-all-notes | 193 | 193 | **0** | **4** |
| P2-fuzzy-gate (3-gram Jaccard >= 0.05) | 47 | 47 | 6 | **4** |
| P3-question-cue (interrogative cue stems) | 66 | 66 | 4 | **4** |

Outcome **`write-bound`**: rendering every note cannot surface an answer token the notes never
wrote down. Registered magnitude predictions for P2 and P3 (60-90 and 70-110 candidates) were
refuted at 47 and 66; the mechanism held.

Replay: `pnpm eval:longmemeval-read-gate-relaxation -- --check --record poc-longmemeval-read-gate-relaxation-r522`.

### R523: oracle breadth recovers 8 of 22 where k=1 recovered 0

| Condition | sessions fed | notes | rendered | empty packs | tokens in notes | tokens in pack | recovered |
|---|---:|---:|---:|---:|---:|---:|---:|
| R520 k=1 (R514 top-1) | 22 | 193 | 49 | 7 | 4 | 4 | 0 |
| R523 oracle breadth (gold `answer_session_ids`) | 69 | 579 | 191 | 2 | 13 | 8 | **8** |

Recovered by class: truncated 3/10, numeric 5/10, unretGold 0/2. 113 calls, CNY 0.1303 against the
140-call / CNY 0.6 ceiling, all off-peak. R514's lexical rank places 10 / 19 / 22 / 28 / 30 of the
69 gold sessions at top-1..top-5; only 1 of the 8 recovered tasks has all its gold sessions inside
top-5. Five recoveries show no answer token in the pack (the reader sums the notes). Outcome
**`breadth-confirmed`**.

Replay: `pnpm eval:longmemeval-oracle-breadth-pilot -- --check --record poc-longmemeval-oracle-breadth-r523`.

### R524: a query rewrite lifts top-5 full coverage from 4 to 15 of 22

| Condition | gold in top-5 (/69) | tasks full @5 (/22) | recoveries @5 (/8) | gold in top-10 (/69) | tasks full @10 | recoveries @10 |
|---|---:|---:|---:|---:|---:|---:|
| `base` (R514 lexical control) | 30 | 4 | 1 | 43 | 7 | 2 |
| `idf` (registered primary) | 61 | 15 | 6 | 65 | 18 | 7 |
| `count` (unweighted expansion) | 62 | 16 | 6 | 65 | 19 | 7 |

22 calls, 465 terms (mean 21.1 per task, 210 occurring in a gold session), CNY 0.0086 against the
30-call / CNY 0.05 ceiling, off-peak, 0 cached prompt tokens. The `base` control reproduces all 22
committed R523 `goldRanks`. Two of the 8 recoveries stay outside top-5: `ba358f49` (second gold
session at rank 18) and `gpt4_731e37d7` (rank 6); the one target whose category answer the model
never guessed (`gpt4_8279ba03`, "a smoker") moves 33 → 20. Outcome **`expansion-viable`**.

Replay: `pnpm eval:longmemeval-query-expansion -- --check --record poc-longmemeval-query-expansion-r524 --full <release>`.

### R527: the top-2 write side loses on the funnel, and select-only verbatim covers 55 fewer full tasks than the 48k arm (CNY 0)

`prereg/R527-longmemeval-rewrite-anatomy.md` fixed the four loss classes and the two shadow gates
before the record was built. The anatomy reads the committed R526 record (302/500), the committed
R500 record (440/500), the R493 locus fixture and the released 500-task split. Zero model calls.

| paired-loss class (150) | count | share |
|---|---:|---:|
| selection-miss | 23 | 15.3% |
| write-dropped | 56 | 37.3% |
| no-raw-token | 29 | 19.3% |
| reader-miss | 42 | 28.0% |

Among the 127 gold-selected losses, answer tokens sit in assistant turns only 33, user turns only
5, both 60 and neither 29. The notes pack keeps 2.17% of the selected raw characters
(mean 624.73 of 28,851.72). The top-2 branch oracle is 470/500 (30 tasks unfixable because the
gold session was not selected: 23 baseline-correct, 7 baseline-wrong).

| pack on the same 500 tasks | mean chars | full | partial | none |
|---|---:|---:|---:|---:|
| R500 48k baseline | 46,262.65 | 282 | 133 | 85 |
| R526 notes pack | 624.73 | 146 | 135 | 219 |
| R527 verbatim select-only replay | 23,643.97 | 227 | 163 | 110 |

The verbatim replay is the real offline cortex pipeline on the top-2 selected sessions (window
1600, limit 48, 48,000 chars, stemming, time). Its full-token coverage nets **-55** against the
baseline (+4 better, 126 worse on the 440 baseline-correct tasks; +3 better, 17 worse on the 60
baseline-wrong tasks), failing the registered +8 gate; its mean pack is smaller (81.95% of the
selected text). The assistant-preserving extraction ceiling is 419 (treatment 302 plus 117 of 168
R526-wrong gold-selected tasks with answer tokens in assistant turns) against the 448 claim gate,
a gap of 29. Outcome **`retire-both`**; the verbatim arm's upper-bound planning bill is 1,500 calls
and CNY 4.0441 (3,144,575 prompt and 150,000 completion tokens, no cache credit) and no paid arm
is dispatched. All five predictions hold.

Replay: `pnpm eval:longmemeval-rewrite-anatomy -- --check --record poc-longmemeval-rewrite-anatomy-r527`.

### R526: extracting the top-2 rewrite-selected sessions loses 27.6 pp to the 48k arm

| arm | calls | correct/500 | accuracy | gains | losses | net | delta pp | exact McNemar p | 95% CI (pp) | spend CNY |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| R500 48k (staged baseline) | 999 | 440 | 88.0% | - | - | - | - | - | - | 2.9952 |
| R526 rewrite top-2 extract | 2,500 | 302 | 60.4% | 12 | 150 | -138 | -27.6 | 0 | -29.62..-24.30 | 2.5193 |

One rewrite call (R524 prompt), idf top-2 sessions, one R506 extraction call per session writing
dated notes into a fresh cortex store, the unchanged 48k read side (stemming, 48 hits, 48,000
characters, memory-only pack, plain answer) and the ported official judge; all 2,500 calls off-peak,
77.2% of 3,801,663 prompt tokens cached, CNY 2.5193 against the CNY 9.00 ceiling. All 500 rewrite
term lists parse (10,268 terms, mean 20.5); `ansRecall` 459/500, `tokRecall` 349, 20 of 22 R514
coverage misses and 8 of 8 recoveries covered; the 1,000 extractions write 8,453 notes (mean 16.9,
22 empty = 2.2%) and the rendered packs average 625 characters, 1.3% of the 48,000-character budget.
Gains are multi-session 7 and temporal-reasoning 5; losses span all six types
(single-session-assistant 44, multi-session 42, temporal-reasoning 34, knowledge-update 12,
single-session-preference 9, single-session-user 9). P1, P2 hold; P3 is refuted low (CNY 2.52 below
the predicted 3.00); P4 fails (delta -27.6 pp against +1.5 pp, p 0) and P5 is refuted because
single-session-assistant is the largest loss type. Outcome **`retire`**: the 48k arm stays the
default and the next round returns to selection without compression. A first dispatch's stored
per-call usage double-counted concurrent completions in a shared-accumulator difference; the module
now bills each reply's own usage (concurrency regression test added) and the arm was re-dispatched
unchanged under an amendment written before the run; the first record is discarded.

Replay: `pnpm eval:longmemeval-rewrite-arm -- --check --record poc-longmemeval-rewrite-arm-r526 --full <release>`.

### R525: the rewrite selector fits CNY 6 at top-2 and covers all 8 recoveries

| k | rewrite calls | extract calls | plan CNY | anchor CNY | fits CNY 6 | ansRecall (base) | tokRecall (base) | misses covered (/22) | recoveries (/8) |
|---:|---:|---:|---:|---:|:---:|---:|---:|---:|---:|
| 1 | 500 | 500 | 2.6628 | 1.9938 | yes | 422 (367) | 323 (301) | 19 | 7 |
| 2 | 500 | 1,000 | 5.1727 | 3.7903 | yes | 471 (409) | 352 (341) | 21 | 8 |
| 3 | 500 | 1,500 | 7.7265 | 5.5868 | no | 481 (428) | 363 (354) | 21 | 8 |
| 5 | 500 | 2,500 | 12.7616 | 9.1798 | no | 492 (454) | 365 (362) | 21 | 8 |

500 rewrite calls, CNY 0.1973 (USD 0.0274; mean 128.2 prompt and 59.3 completion tokens), 10,268
terms (mean 20.5 per task, min 9, max 24; 499 of 500 tasks at 10 or more), all off-peak. Base
reproduces all 500 committed R514 rows. The single recovery outside top-1 is `e3038f8c` (answer
session at rank 2); the 22 coverage misses go from 14 answered inside the lexical top-5 to 19
inside the rewrite top-1. Outcome **`selector-dispatch`**: R526 buys the 500-task paired accuracy
arm at top-2.

Replay: `pnpm eval:longmemeval-rewrite-selector -- --check --record poc-longmemeval-rewrite-selector-r525 --full <release>`.

